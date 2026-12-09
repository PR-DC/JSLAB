/**
 * @file JSLAB execution lifetime and interruption cleanup
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Keeps application cancellation separate from V8 stack termination.
 * No loop instrumentation or polling is needed to interrupt JavaScript.
 */
class PRDC_JSLAB_EXECUTION {

  /**
   * Initializes the execution instance.
   * @param {Object} jsl Persistent runtime.
   */
  constructor(jsl) {
    this.jsl = jsl;
    this.generation = 0;
    this.sequence = 0;
    this.workers = new Set();
    this.current = null;
    this.abort_controller = new AbortController();
  }

  /**
   * Handles begin.
   * @returns {Object} Identity and cancellation promise for one evaluation.
   */
  begin() {
    const token = { id: String(++this.sequence), generation: this.generation, cancelled: false, pending_waits: new Set() };
    this.current = token;
    return token;
  }

  /**
   * Handles valid.
   * @param {Object} token Execution identity.
   * @returns {boolean} Still valid.
   */
  valid(token) {
    return !token || (!token.cancelled && token.generation === this.generation);
  }

  /**
   * Waits for a resource and removes its interruption handler when the wait settles.
   * @param {Promise} promise Resource completion.
   * @param {Object} [token=this.current] Evaluation that owns the wait.
   * @returns {Promise} Resource result or interruption failure.
   */
  wait(promise, token = this.current) {
    if(!token) {
      return promise;
    }
    const NativePromise = this.jsl._Promise || Promise;
    return new NativePromise((resolve, reject) => {
      const finish = (callback, value) => {
        if(token.pending_waits.delete(cancel)) callback(value);
      };
      const cancel = () => finish(reject, Object.assign(new Error('Execution interrupted.'), { name: 'JslabInterrupted' }));
      token.pending_waits.add(cancel);
      // Observe the producer even if interruption has already settled the wait.
      if(token.cancelled) cancel();
      try {
        void NativePromise.resolve(promise).then(value => finish(resolve, value), error => finish(reject, error));
      } catch(error) {
        finish(reject, error);
      }
    });
  }

  /**
   * Stops waiting on an operation when its owner is retired.
   * @param {*} value Ongoing operation or completed value.
   * @param {AbortSignal|undefined} signal Operation owner's lifetime.
   * @param {Function} NativePromise Untracked Promise constructor.
   * @returns {*} Operation result or undefined on cancellation.
   */
  static waitForOperation(value, signal, NativePromise) {
    if(!signal) return value;
    return new NativePromise((resolve, reject) => {
      const abort = () => resolve();
      if(signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
      const settle = (callback, result) => {
        signal.removeEventListener('abort', abort);
        if(!signal.aborted) callback(result);
      };
      void NativePromise.resolve(value).then(result => settle(resolve, result), error => settle(reject, error));
    });
  }

  /**
   * Handles finish.
   * @param {Object} token Completed evaluation.
   * @returns {void}
   */
  finish(token) {
    if(this.current?.id === token?.id) {
      this.current = null;
    }
  }

  /**
   * Guards registered asynchronous callbacks against a cancelled generation.
   * @param {Function} callback Scheduled user callback.
   * @returns {Function} Callback preserving receiver and arguments.
   */
  wrap(callback) {
    const execution = this;
    const generation = this.generation;
    const debugger_runtime = this.jsl.inter.execution?.debugger_runtime;
    const history = debugger_runtime?.captureAsync();
    return function(...args) {
      if(generation !== execution.generation) {
        return;
      }
      if(debugger_runtime) {
        return debugger_runtime.withAsync(history, callback, this, args);
      }
      return callback.apply(this, args);
    };
  }

  /**
   * Observes failures of a scheduled callback's returned thenable.
   * @param {*} result Callback return value.
   * @param {Function} NativePromise Untracked Promise constructor.
   * @param {Function} report Reports an error in the callback's lifetime.
   * @returns {void}
   */
  static observeCallbackResult(result, NativePromise, report) {
    void PRDC_JSLAB_EXECUTION.callbackCompletion(result, NativePromise)?.catch(report);
  }

  /**
   * Runs a host callback and schedules coalesced workspace updates during its lifetime.
   * @param {Object} jsl Owning runtime.
   * @param {Function} callback User callback.
   * @param {*} receiver Callback receiver.
   * @param {Array} args Callback arguments.
   * @param {Function} isCurrent Checks whether the host subscription still owns delivery.
   * @param {Function} [alreadyObserved] Tracks repeated promises for this subscription.
   * @returns {void}
   */
  static invokeActivityCallback(jsl, callback, receiver, args, isCurrent, alreadyObserved) {
    if(!isCurrent()) return;
    const execution = jsl.inter.execution;
    const generation = execution?.generation;
    try {
      const result = callback.apply(receiver, args);
      const completion = this.callbackCompletion(result, jsl._Promise || Promise, alreadyObserved);
      if(completion) {
        const refresh = () => {
          if(isCurrent() && jsl.ready && !jsl.no_stats) jsl._scheduleActivityWorkspaceRefresh();
        };
        void completion.then(refresh, error => {
          refresh();
          void this.reportCallbackError(jsl, error, isCurrent);
        });
      }
    } catch(error) {
      void this.reportCallbackError(jsl, error, isCurrent);
    } finally {
      if(jsl.ready && !jsl.no_stats && execution?.generation === generation) {
        jsl._scheduleActivityWorkspaceRefresh();
      }
    }
  }

  /**
   * Observes each native or workspace promise once per recurring callback.
   * @param {Object} jsl Owning runtime.
   * @param {Object} [override] Runtime override that identifies workspace promise methods.
   * @returns {Function} Check that leaves custom thenables observable on every call.
   */
  static createCallbackPromiseObserver(jsl, override = jsl.override) {
    const native_then = (jsl._Promise || Promise).prototype.then;
    const observed = new WeakSet();
    return (result, then) => {
      if(then !== native_then && !override?._usesWorkspacePromiseThen?.(then)) return false;
      if(observed.has(result)) return true;
      observed.add(result);
      return false;
    };
  }

  /**
   * Reports a callback failure while its resource and workspace still own delivery.
   * @param {Object} jsl Scientific runtime.
   * @param {*} error Callback failure.
   * @param {Function} isCurrent Checks whether the callback still owns error reporting.
   * @returns {Promise<void>} Error reporting completion.
   */
  static async reportCallbackError(jsl, error, isCurrent) {
    if(!isCurrent()) return;
    const logger = jsl._console || console;
    try {
      if(jsl.inter.eval) await jsl.inter.eval.reportAsyncError(error);
      else logger.error(error);
    } catch(report_error) {
      logger.error(report_error);
    }
  }

  /**
   * Converts a callback's thenable to an untracked completion promise.
   * @param {*} result Callback return value.
   * @param {Function} NativePromise Untracked Promise constructor.
   * @param {Function} [alreadyObserved] Checks whether this result already has a completion observer.
   * @returns {Promise|undefined} Completion for a thenable or a failed then lookup.
   */
  static callbackCompletion(result, NativePromise, alreadyObserved) {
    if(!result || (typeof result !== 'object' && typeof result !== 'function')) return;
    let then;
    try {
      then = result.then;
    } catch(error) {
      return NativePromise.reject(error);
    }
    if(typeof then === 'function') {
      if(alreadyObserved?.(result, then)) return;
      // Assimilation calls the captured method asynchronously with its original receiver.
      return NativePromise.resolve({
        then: (resolve, reject) => Reflect.apply(then, result, [resolve, reject])
      });
    }
  }

  /**
   * Handles track worker.
   * @param {Worker} worker Worker owned by this runtime.
   * @returns {Worker} Worker.
   */
  trackWorker(worker) {
    if(this.workers.has(worker)) {
      return worker;
    }
    this.workers.add(worker);
    const release = () => {
      if(!this.workers.delete(worker)) return;
      for(const [type, listener] of [['close', release], ['error', releaseOnError]]) {
        try {
          worker.removeEventListener?.(type, listener);
        } catch(error) {
          this.jsl._console?.error?.(error);
        }
      }
    };
    const releaseOnError = () => {
      // Browser worker endpoints mark fatal errors as closed before dispatching them.
      if(worker.closed === true) release();
    };
    try {
      worker.addEventListener?.('close', release, { once: true });
      worker.addEventListener?.('error', releaseOnError);
      const terminate = worker.terminate.bind(worker);
      worker.terminate = () => {
        release();
        return terminate();
      };
    } catch(error) {
      release();
      throw error;
    }
    return worker;
  }

  /**
   * Stops explicitly registered workers, including workers outside the pool.
   * @returns {void}
   */
  stopWorkers() {
    const errors = [];
    for(const worker of Array.from(this.workers)) {
      try {
        worker.terminate();
      } catch(error) {
        errors.push(error);
      }
    }
    if(errors.length) throw new AggregateError(errors, errors.map(error => String(error?.message || error)).join('\n'));
  }

  /**
   * Handles signal.
   * @returns {AbortSignal} Signal for explicitly cancellable operations.
   */
  signal() {
    return this.abort_controller.signal;
  }

  /**
   * Invalidates continuations while V8 is paused, before its stack is discarded.
   * This synchronous barrier must not invoke user cleanup or abort listeners.
   * @param {string|null} id Expected execution identity.
   * @returns {void}
   */
  cancel(id) {
    const token = this.current;
    if(id !== null && token && id !== token.id) {
      throw new Error('Stale interruption request.');
    }
    if(token?.cancelled) {
      return;
    }
    this.generation++;
    if(token) {
      token.cancelled = true;
      for(const cancel of token.pending_waits) cancel();
    }
  }

  /**
   * Replaces the resource signal before notifying operations from the old workspace.
   * @returns {void}
   */
  _abortResources() {
    const controller = this.abort_controller;
    this.abort_controller = new AbortController();
    controller.abort();
  }

  /**
   * Lists resource shutdown operations shared by clear and interruption.
   * @returns {Array<Function>} Operations in shutdown order.
   */
  _resourceCleanupOperations() {
    return [
      () => this.jsl.inter.gui?._live_controls?.releaseAll(),
      () => this.jsl.inter.figures?._retireAllFigureExports?.(),
      () => this.jsl.inter.parallel.terminate(),
      () => this.stopWorkers(),
      () => this.jsl.inter.system._clear(),
      () => this.jsl.clearEventListeners(),
      () => this.jsl.clearImmediates(),
      () => this.jsl.clearAnimationFrames(),
      () => this.jsl.clearIntervals(),
      () => this.jsl.clearTimeouts(),
      () => this.jsl.clearIdleCallbacks(),
      () => this.jsl.stopPromises(),
      () => this.jsl.stopSubprocesses()
    ];
  }

  /**
   * Starts releasing old workspace resources without ending the command that called clear.
   * @returns {void}
   */
  clearWorkspaceResources() {
    const token = this.current;
    const keep_command = token && this.valid(token);
    this.generation++;
    if(keep_command) token.generation = this.generation;

    const NativePromise = this.jsl._Promise || Promise;
    const report = error => this.jsl._console.error(error);
    const operations = [
      () => this.jsl.inter.format?._clearConsoleObjects?.(),
      () => this.jsl.inter.non_blocking?._retireIsolatedTaskObservers(),
      () => this.jsl.inter.non_blocking?._cancelWaits(),
      () => this._abortResources(),
      () => this.onWorkspaceClear?.(),
      () => this.jsl.doCleanup(),
      () => this.jsl.inter.sym?.clear(),
      ...this._resourceCleanupOperations(),
      () => this.jsl.unrequireAll()
    ];
    for(const operation of operations) {
      try {
        const result = operation();
        PRDC_JSLAB_EXECUTION.observeCallbackResult(result, NativePromise, report);
      } catch(error) {
        report(error);
      }
    }
  }

  /**
   * Releases registered resources after an error or an explicit interruption.
   * @returns {Promise<Array<string>>} Descriptions of failed cleanup operations.
   */
  async cleanupResources() {
    this._abortResources();
    const NativePromise = this.jsl._Promise || Promise;
    const operations = [...this._resourceCleanupOperations(), () => this.jsl.doCleanup()];
    const results = await NativePromise.allSettled(operations.map(async operation => operation()));
    return results.filter(result => result.status === 'rejected')
      .map(({ reason }) => String(reason?.message || reason));
  }

  /**
   * Runs from a fresh CDP evaluation after the user stack has been terminated.
   * @param {string|null} id Expected execution; null also stops idle background work.
   * @returns {Promise<Object>} Cleanup result, without clearing workspace variables.
   */
  interrupt(id) {
    if(this._interruption) {
      return this._interruption;
    }
    this._interruption = this._interrupt(id).finally(() => {
      this._interruption = null;
    });
    return this._interruption;
  }

  /**
   * Handles interrupt.
   * @private Releases resources once even when multiple transports request a stop.
   * @param {*} id
   * @returns {Promise<Object>}
   */
  async _interrupt(id) {
    const token = this.current;
    if(id !== null && token && id !== token.id) {
      throw new Error('Stale interruption request.');
    }
    this.cancel(id);
    this.current = null;
    this.jsl.inter.gui?._live_controls?.interrupt();
    const errors = await this.cleanupResources();
    // Capturing evaluation promises may never run their finally blocks after V8 termination.
    this.jsl.inter.env._automation_output = null;
    this.jsl.inter.env._live_output = null;
    this.jsl.pending_top_level_script_finish = false;
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
    this.jsl.inter.env.setWorkspace();
    this.jsl.onStatsChange();
    this.jsl.inter.env.codeEvaluated({ execution_id: id, interrupted: true });
    this.jsl.inter.env.setStatus('ready', this.jsl.inter.lang.string(87));
    return { success: true, interrupted: true, cleanup_errors: errors };
  }

  /**
   * Dispatches module-worker configuration and method messages in either host.
   * @param {Object} context Worker context.
   * @param {Function} load Module loader.
   * @param {Object} [events=context] Worker event target.
   * @returns {void}
   */
  static initializeModuleWorker(context, load, events = context) {
    const postMessage = context.postMessage.bind(context);
    context.worker_module = undefined;
    events.addEventListener('message', event => {
      const data = event.data;
      if(data.type === 'configureWorker') {
        const { PRDC_WORKER } = load(data.module_path);
        context.worker_module = new PRDC_WORKER();
        postMessage({ type: '__JSLAB_MODULE_WORKER_READY__' });
      } else if(context.worker_module && Object.prototype.hasOwnProperty.call(data, 'method')) {
        context.worker_module[data.method](data);
      }
    });
  }

}

exports.PRDC_JSLAB_EXECUTION = PRDC_JSLAB_EXECUTION;
