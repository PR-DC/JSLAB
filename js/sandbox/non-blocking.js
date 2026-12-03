/**
 * @file JSLAB library non blocking functions submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_WORKER_FUNCTION } = require('./jslab-worker-function');
const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

// Host timers can fire immediately instead of waiting beyond this limit.
const MAX_TIMER_DELAY_MS = 0x7fffffff;

/**
 * Class for JSLAB non blocking functions submodule.
 */
class PRDC_JSLAB_LIB_NON_BLOCKING {

  /**
   * Initializes a new instance of the non-blocking functions submodule.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    this.jsl = jsl;
    this._isolated_observers = new Set();
  }

  /**
   * Runs scientific/native work outside the persistent workspace so it can be stopped safely.
   * The function receives copied arguments and must not depend on caller closures.
   * @param {Function} work_function Function to execute in an isolated scientific runtime.
   * @param {Array} [args=[]] Structured-cloneable arguments.
   * @param {Object} [options={}] Optional timeout_ms and AbortSignal signal.
   * @returns {Promise<*>} Copied result; parent variables survive task interruption.
   */
  runInterruptible(work_function, args = [], options = {}) {
    if(typeof work_function !== 'function' || !Array.isArray(args)) {
      throw Error('Expected a function and an argument array.');
    }
    if(options.timeout_ms !== undefined && (!Number.isFinite(options.timeout_ms) || options.timeout_ms <= 0)) {
      throw Error('Expected a positive timeout_ms.');
    }
    if(options.timeout_ms > MAX_TIMER_DELAY_MS) {
      throw new RangeError('Isolated task timeout exceeds 2147483647 milliseconds.');
    }
    const source = PRDC_JSLAB_WORKER_FUNCTION.serialize(this.jsl, work_function);
    const signal = options.signal;
    const execution = this.jsl.inter.execution;
    const generation = execution.generation;
    const NativePromise = this.jsl._Promise || Promise;
    const id = 'native-task-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    let worker, worker_url, timer, startup_timer, reject_task, unregister, stopping, finish_observers;
    let settled = false, workspace_cancelled = false, sent = false;
    const releaseWorkerSource = () => {
      if(worker_url) {
        const url = worker_url;
        worker_url = undefined;
        URL.revokeObjectURL(url);
      }
    };
    const clearStartup = () => {
      if(startup_timer === undefined) return;
      const id = startup_timer;
      startup_timer = undefined;
      (this.jsl._clearTimeout || this.jsl.inter.clearTimeout)(id);
    };
    const release = (action, errors) => {
      try {
        action();
      } catch(error) {
        errors.push(error);
      }
    };
    const cleanup = () => {
      const errors = [];
      if(timer !== undefined) {
        const id = timer;
        timer = undefined;
        release(() => this.jsl.inter.clearTimeout(id), errors);
      }
      release(clearStartup, errors);
      release(releaseWorkerSource, errors);
      if(worker) {
        for(const handler of ['onmessage', 'onerror', 'onmessageerror', 'onclose']) {
          release(() => { worker[handler] = null; }, errors);
        }
      }
      release(() => signal?.removeEventListener('abort', abort), errors);
      return errors;
    };
    const cleanupError = errors => errors.length === 1 ? errors[0] :
      new AggregateError(errors, 'Isolated task cleanup failed.');
    const releaseTask = () => {
      this._isolated_observers.delete(retire);
      unregister?.();
    };
    const stop = async () => {
      if(worker) {
        worker.terminate();
      } else if(sent && this.jsl.inter.env.cancelInterruptibleTask) {
        await this.jsl.inter.env.cancelInterruptibleTask(id);
      }
    };
    const cancel = reason => {
      if(settled) {
        return stopping;
      }
      settled = true;
      // Startup may still be returning a worker or a timer when it triggers cancellation.
      stopping = NativePromise.resolve().then(async () => {
        const errors = cleanup();
        try {
          await stop();
        } catch(error) {
          errors.push(error);
        }
        if(execution.generation !== generation) retire();
        finish_observers?.();
        releaseTask();
        if(errors.length) reason.cause = cleanupError(errors);
        reject_task(reason);
      });
      return stopping;
    };
    const retire = () => {
      workspace_cancelled = true;
      finish_observers?.(true);
    };
    const abortReason = () => Object.assign(Error('Isolated task aborted.'), { name: 'AbortError' });
    const cancelWorkspace = () => {
      retire();
      return cancel(abortReason());
    };
    const abort = () => execution.generation !== generation ? cancelWorkspace() : cancel(abortReason());
    const token = {};
    const promise = new this.jsl.inter.Promise((resolve, reject) => {
      reject_task = reject;
      const finish = result => {
        if(settled) {
          return;
        }
        if(workspace_cancelled || execution.generation !== generation) {
          void cancelWorkspace();
          return;
        }
        settled = true;
        const errors = cleanup();
        finish_observers?.();
        releaseTask();
        release(() => worker?.terminate(), errors);
        if(result.success) {
          if(errors.length) reject(cleanupError(errors));
          else resolve(result.value);
        } else {
          const failure = Error(result.error || 'Isolated task failed.');
          if(errors.length) failure.cause = cleanupError(errors);
          reject(Object.assign(failure, { jslab_error_details: result.error_details }));
        }
      };
      const fail = error => {
        let message;
        try {
          message = String(error?.message ?? error);
        } catch{}
        finish({ success: false, error: message || 'Isolated task failed.' });
      };
      if(signal?.aborted) {
        settled = true;
        reject(abortReason());
        return;
      }
      try {
        signal?.addEventListener('abort', abort, { once: true });
        if(settled) return;
        unregister = this.jsl.addForCleanup(token, cancelWorkspace);
        if(settled) return;
        this._isolated_observers.add(retire);
        if(options.timeout_ms) {
          timer = this.jsl.inter.setTimeout(() => {
            if(execution.generation !== generation) return cancelWorkspace();
            return cancel(Object.assign(Error('Isolated task timed out.'), { name: 'TimeoutError' }));
          }, options.timeout_ms);
        }
        if(settled) return;
        if(typeof this.jsl.inter.env.runInterruptibleTask === 'function') {
          sent = true;
          const response = this.jsl.inter.env.runInterruptibleTask(id, source, args);
          void NativePromise.resolve(response).then(finish, fail);
        } else {
          const input = structuredClone(args);
          if(settled) return;
          const body = `
            (() => {
              const isolated_task_id = ${JSON.stringify(id)};
              const post_isolated_message = self.postMessage.bind(self);
              const send_isolated_message = message => post_isolated_message({ ...message, id: isolated_task_id });
              const source_errors = jsl.inter.eval.source_errors;
              const start_isolated_task = async event => {
                if(event.data?.type !== 'task-start' || event.data.id !== isolated_task_id) return;
                self.removeEventListener('message', start_isolated_task);
                try {
                  const value = await (${source}
                  )(...event.data.args);
                  send_isolated_message({ type: 'task-result', success: true, value });
                } catch(error) {
                  let details;
                  try {
                    details = await source_errors.describe(error);
                  } catch(read_error) {}
                  send_isolated_message({ type: 'task-result', success: false,
                    error: details?.message ?? 'An uninspectable value was thrown.', error_details: details });
                }
              };
              self.addEventListener('message', start_isolated_task);
              send_isolated_message({ type: 'task-ready' });
            })();
          `;
          worker_url = URL.createObjectURL(new Blob([body], { type: 'application/javascript' }));
          if(settled) return;
          worker = new Worker(worker_url, { name: options.name || id });
          if(settled) return;
          let started = false;
          if(!options.timeout_ms || options.timeout_ms > 30000) {
            startup_timer = (this.jsl._setTimeout || this.jsl.inter.setTimeout)(() => {
              if(execution.generation !== generation) return cancelWorkspace();
              return cancel(Object.assign(Error('Isolated worker initialization timed out.'), { name: 'TimeoutError' }));
            }, 30000);
          }
          if(settled) return;
          worker.onmessage = event => {
            for(const port of event.ports || []) port.close();
            if(settled || event.data?.id !== id) return;
            if(workspace_cancelled || execution.generation !== generation) {
              void cancelWorkspace();
              return;
            }
            if(!started && event.data.type === 'task-ready') {
              started = true;
              try {
                clearStartup();
                releaseWorkerSource();
                worker.postMessage({ type: 'task-start', id, args: input });
              } catch(error) {
                fail(error);
              }
            } else if(started && event.data.type === 'task-result') {
              finish(event.data);
            }
          };
          worker.onerror = event => finish({ success: false, error: event.message });
          worker.onmessageerror = () => finish({ success: false, error: 'Could not deserialize isolated worker response.' });
          worker.onclose = () => finish({ success: false, error: 'Isolated worker closed before completing its task.' });
        }
      } catch(error) {
        fail(error);
      }
    });
    if(!settled || stopping) {
      finish_observers = this._guardOperationObservers(promise);
      if(workspace_cancelled) finish_observers(true);
    }
    return promise;
  }

  /**
   * Stops already registered callbacks before an asynchronous workspace clear.
   * @returns {void}
   */
  _retireIsolatedTaskObservers() {
    for(const retire of this._isolated_observers) retire();
  }

  /**
   * Executes a given function in a non-blocking while loop.
   * @param {Function} fn Iteration callback. A truthy result stops the loop. A Promise is awaited before deciding.
   * @returns {void}
   */
  nbwhile(fn) {
    const { execution, setImmediate } = this.jsl.inter;
    const generation = execution?.generation;
    const NativePromise = this.jsl._Promise || Promise;
    const isCurrent = () => generation === execution?.generation;
    const advance = stop => {
      if(!stop && isCurrent()) schedule();
    };
    const schedule = () => setImmediate(() => {
      if(!isCurrent()) return;
      const result = fn();
      const completion = PRDC_JSLAB_EXECUTION.callbackCompletion(result, NativePromise);
      if(completion) return completion.then(advance);
      advance(result);
    });
    schedule();
  }

  /**
   * Handles nbrun.
   * @param {Function} fn Function to schedule once.
   * @returns {*}
   */
  nbrun(fn) {
    return this.jsl.inter.setImmediate(fn);
  }

  /**
   * Handles nbnext.
   * @param {Function} fn Next callback.
   * @returns {*}
   */
  nbnext(fn) {
    return this.jsl.inter.setImmediate(fn);
  }

  /**
   * Waits for a timer and rejects with AbortError if the workspace cancels it.
   * @param {number} ms Delay in milliseconds.
   * @returns {Promise<void>} Resolves when the delay elapses.
   */
  waitMSeconds(ms) {
    const { inter } = this.jsl;
    const generation = inter.execution?.generation;
    let timeout, unregister, reject_delay, finish_observers;
    let finished = false;
    const delay = new inter.Promise((resolve, reject) => {
      reject_delay = reject;
      if(ms > MAX_TIMER_DELAY_MS) throw new RangeError('Wait delay exceeds 2147483647 milliseconds.');
      timeout = inter.setTimeout(() => {
        if(finished || generation !== inter.execution?.generation) return;
        finished = true;
        unregister?.();
        finish_observers?.();
        resolve();
      }, ms);
    });
    if(!finished && generation !== inter.execution?.generation) {
      finished = true;
      const error = Object.assign(Error('Wait cancelled.'), { name: 'AbortError' });
      try {
        if(timeout !== undefined) inter.clearTimeout(timeout);
      } catch(cause) {
        error.cause = cause;
      }
      reject_delay(error);
      return delay;
    }
    if(timeout === undefined || finished) return delay;

    finish_observers = this._guardOperationObservers(delay);
    unregister = this._trackWait(() => {
      if(finished) return;
      finished = true;
      finish_observers(true);
      try {
        inter.clearTimeout(timeout);
      } finally {
        reject_delay(Object.assign(Error('Wait cancelled.'), { name: 'AbortError' }));
      }
    });
    return delay;
  }

  /**
   * Lets later observers read cancellation without resuming an abandoned continuation.
   * @param {Promise} promise Promise settled by the owned operation.
   * @returns {Function} Releases the guard and optionally retires existing observers.
   */
  _guardOperationObservers(promise) {
    const NativePromise = this.jsl._Promise;
    const prototype = Object.getPrototypeOf(promise);
    let finished = false, cancelled = false, cancelled_continuation;
    const guard = (callback, rejected) => value => {
      if(cancelled) return cancelled_continuation ??= new NativePromise(() => {});
      if(typeof callback === 'function') return callback(value);
      if(rejected) throw value;
      return value;
    };
    const get_then = () => {
      const then = Reflect.get(prototype, 'then', promise);
      if(finished) return then;
      return function(on_fulfilled, on_rejected) {
        return then.call(this, guard(on_fulfilled, false), guard(on_rejected, true));
      };
    };
    Object.defineProperty(promise, 'then', {
      configurable: true,
      // Native await can read then before cleanup and invoke it afterwards.
      get: get_then,
      set(value) {
        Object.defineProperty(this, 'then', { value, configurable: true, writable: true, enumerable: true });
      }
    });
    return (retire = false) => {
      if(finished) return;
      finished = true;
      cancelled = retire;
      const descriptor = Object.getOwnPropertyDescriptor(promise, 'then');
      if(descriptor?.configurable && descriptor.get === get_then) delete promise.then;
      if(retire) {
        // Cancellation can be observed later without becoming a detached error now.
        NativePromise.prototype.then.call(promise, undefined, () => {});
      }
    };
  }

  /**
   * Owns each delay until completion and registers one cleanup for outstanding waits.
   * @param {Function} cancel Rejects and clears one delay.
   * @returns {Function} Releases the delay's registration.
   */
  _trackWait(cancel) {
    let batch = this._wait_batch;
    if(!batch) {
      batch = this._wait_batch = { pending: new Set() };
      batch.unregister = this.jsl.addForCleanup(batch, () => {
        if(this._wait_batch === batch) this._cancelWaits();
      });
    }
    batch.pending.add(cancel);
    return () => {
      batch.pending.delete(cancel);
      if(!batch.pending.size && this._wait_batch === batch) {
        this._wait_batch = undefined;
        batch.unregister();
      }
    };
  }

  /**
   * Rejects outstanding waits and releases their timers.
   * @returns {void}
   */
  _cancelWaits() {
    const batch = this._wait_batch;
    if(!batch) return;
    this._wait_batch = undefined;
    batch.unregister();
    const errors = [];
    for(const cancel of batch.pending) {
      try {
        cancel();
      } catch(error) {
        errors.push(error);
      }
    }
    batch.pending.clear();
    if(errors.length) throw new AggregateError(errors, 'Wait cleanup failed.');
  }

  /**
   * Waits for a delay measured in seconds.
   * @param {number} seconds Delay.
   * @returns {Promise<void>} Resolves after the delay or rejects with AbortError on workspace cancellation.
   */
  waitSeconds(seconds) {
    return this.waitMSeconds(seconds * 1000);
  }

  /**
   * Waits for a delay measured in minutes.
   * @param {number} minutes Delay.
   * @returns {Promise<void>} Resolves after the delay or rejects with AbortError on workspace cancellation.
   */
  waitMinutes(minutes) {
    return this.waitMSeconds(minutes * 60000);
  }

  /**
   * Clears the specified interval if it exists.
   * @param {number|undefined} timeout - The interval ID to be cleared.
   * @returns {boolean} Always returns false.
   */
  clearIntervalIf(timeout) {
    if(timeout) {
      this.jsl.inter.clearInterval(timeout);
    }
    return false;
  }

  /**
   * Clears the specified timeout if it exists.
   * @param {number|undefined} timeout - The timeout ID to be cleared.
   * @returns {boolean} Always returns false.
   */
  clearTimeoutIf(timeout) {
    if(timeout) {
      this.jsl.inter.clearTimeout(timeout);
    }
    return false;
  }

  /**
   * Replaces a pending timeout with a new one in the current workspace.
   * @param {number|Object|undefined} id Existing timeout handle.
   * @param {Function} fun Callback to schedule.
   * @param {number} dt Delay in milliseconds.
   * @returns {number|Object|undefined} New handle if the workspace is still current.
   */
  resetTimeout(id, fun, dt) {
    const { inter } = this.jsl;
    const generation = inter.execution?.generation;
    if(id) {
      inter.clearTimeout(id);
    }
    if(generation !== inter.execution?.generation) return;
    return inter.setTimeout(fun, dt);
  }

  /**
   * Initializes a new worker with the specified module path.
   * @param {string} path - The path to the module to configure the worker.
   * @returns {Worker} The initialized Worker instance.
   */
  initWorker(path) {
    const { env, execution } = this.jsl.inter;
    const generation = execution.generation;
    const worker = env._createModuleWorker();
    try {
      if(generation !== execution.generation) {
        throw Object.assign(Error('Module worker initialization cancelled.'), { name: 'AbortError' });
      }
      execution.trackWorker(worker);
      const startup = new AbortController();
      const signal = startup.signal;
      const release = () => startup.abort();
      const terminate = worker.terminate.bind(worker);
      worker.terminate = () => {
        release();
        return terminate();
      };
      worker.addEventListener?.('close', release, { signal, once: true });
      worker.addEventListener?.('error', () => worker.terminate(), { signal, once: true });
      worker.addEventListener?.('message', event => {
        if(event.data?.type !== '__JSLAB_MODULE_WORKER_READY__') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        release();
      }, { signal, capture: true });
      worker.postMessage({ type: 'configureWorker', module_path: path });
      return worker;
    } catch(error) {
      try {
        worker.terminate();
      } catch(cleanup_error) {
        throw new AggregateError([error, cleanup_error], 'Module worker initialization failed.');
      }
      throw error;
    }
  }
}

exports.PRDC_JSLAB_LIB_NON_BLOCKING = PRDC_JSLAB_LIB_NON_BLOCKING;
