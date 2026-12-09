/**
 * @file JSLAB browser debugger services
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_DEBUGGER_STATE } = require("../other-shared/debugger-state");
const { PRDC_JSLAB_REMOTE_UI_HOST } = require("./remote-ui");
const { PRDC_JSLAB_WEB_MEDIA } = require('./media');
const { releaseMessagePorts } = require('./worker-children');

/**
 * Communicates with a paused worker without depending on its event loop.
 */
class PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT extends PRDC_JSLAB_DEBUGGER_STATE {

  /**
   * Initializes the web worker debugger client instance.
   * @param {Object} [callbacks={}] State, workspace and log notifications.
   */
  constructor(callbacks = {}) {
    super(callbacks);
    this.pending = new Map();
    this.sequence = 0;
    this.frame_index = 0;
    this.targets = new Map();
  }

  /**
   * Starts the sandbox worker with shared memory on an isolated host.
   * @param {Object} [options] Options for the operation.
   * @returns {Promise<this>}
   */
  async start(options = {}) {
    if(this.ready_reject || this.state === 'starting' || this.worker) {
      throw new Error('The worker debugger is already active.');
    }
    if(!globalThis.crossOriginIsolated || typeof SharedArrayBuffer !== 'function') {
      throw new Error('The worker debugger requires HTTPS (or localhost) with Cross-Origin-Opener-Policy: same-origin and Cross-Origin-Embedder-Policy: require-corp.');
    }
    this._state('starting');
    this.buffer = new SharedArrayBuffer(1024 * 1024 + 32);
    this.control = new Int32Array(this.buffer, 0, 8);
    this.payload = new Uint8Array(this.buffer, 32);
    const ready = new Promise((resolve, reject) => {
      this.ready_resolve = resolve;
      this.ready_reject = reject;
    });
    void ready.catch(() => {});
    const timeout = setTimeout(() => this.ready_reject?.(new Error('Worker debugger initialization timed out.')), 30000);
    try {
      const worker = this.worker = new Worker(new URL('js/debug-worker.js', document.baseURI),
        { name: options.name || 'JSLAB workspace' });
      worker.addEventListener('message', event => {
        if(this.worker === worker) {
          this._message(event.data);
        } else {
          releaseMessagePorts(event.ports);
        }
      });
      const fail = event => {
        if(this.worker === worker) {
          this.dispose(false, new Error(event.message || 'Worker debugger failed.'));
        }
      };
      worker.addEventListener('error', fail);
      worker.addEventListener('messageerror', fail);
      if(this.callbacks.remoteRoots) {
        const roots = this.callbacks.remoteRoots();
        const lifetime = this._host_lifetime = new AbortController();
        const ownerSignal = signal => signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
        const bridge = Object.create(roots.bridge, {
          showOpenDialog: { value: (options, signal) => roots.bridge.showOpenDialog(options, ownerSignal(signal)) },
          showSaveDialog: { value: (options, signal) => roots.bridge.showSaveDialog(options, ownerSignal(signal)) },
          saveLocalFile: { value: (target, data, options, signal) =>
            roots.bridge.saveLocalFile(target, data, options, ownerSignal(signal)) },
          compileLatex: { value: (file, signal) => roots.bridge.compileLatex(file, ownerSignal(signal)) },
          svgToPdf: { value: (data, width, height, fonts, signal) =>
            roots.bridge.svgToPdf(data, width, height, fonts, ownerSignal(signal)) }
        });
        this.media = new PRDC_JSLAB_WEB_MEDIA(bridge.saveLocalFile);
        this.remote = new PRDC_JSLAB_REMOTE_UI_HOST({ ...roots, bridge, media: this.media },
          message => worker.postMessage(message));
      }
      worker.postMessage({ type: 'initialize', buffer: this.buffer, ...options, remote_ui: !!this.remote });
      await ready;
      return this;
    } catch(error) {
      if(this.state !== 'closed' && this.state !== 'unavailable') {
        this.dispose(false, error);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      this.ready_resolve = this.ready_reject = undefined;
    }
  }

  /**
   * Handles evaluate.
   * @param {string} code Source.
   * @param {Object} [options={}] Path and files.
   * @returns {*}
   */
  evaluate(code, options = {}) {
    if(!this.worker) {
      return Promise.reject(new Error('Worker debugger has not started.'));
    }
    if(this.state !== 'idle') {
      return Promise.reject(new Error('Worker debugger is ' + this.state + '.'));
    }
    this.selected_target = null;
    Atomics.store(this.control, 0, 0);
    this._state('running');
    return this._postRequest({ type: 'evaluate', code, path: options.path,
      files: options.files, workspace_snapshot: options.workspace_snapshot, workspace_revision: options.workspace_revision,
      cwd: options.cwd, saved_paths: options.saved_paths,
      run_last: options.run_last, show_output: options.show_output, live: options.live,
      breakpoints: Array.from(this.breakpoints.values()), pause_on_exceptions: this.pause_on_exceptions }, true);
  }

  /**
   * Returns the selected execution target without moving its live variables.
   * @returns {*}
   */
  selectedClient() {
    return this.selected_target ? this.targets.get(this.selected_target) || this : this;
  }

  /**
   * Selects a root or child worker for pause/step/scope operations.
   * @param {*} [id]
   * @returns {*}
   */
  selectTarget(id = null) {
    if(id && !this.targets.has(id)) {
      throw Error('Unknown child worker.');
    }
    this.selected_target = id;
    this._publishTargets();
    return this.selectedClient();
  }

  /**
   * Publishes child state separately from the parent evaluation's completion.
   * @returns {void}
   */
  _publishTargets() {
    const targets = Array.from(this.targets, ([id, target]) => ({ id, name: target.name || id, state: target.state }));
    this.callbacks.targets?.(targets, this.selected_target);
    const selected = this.selectedClient();
    this.callbacks.state?.({ ...(selected.last_state || { state: selected.state }), target_id: this.selected_target, targets });
  }

  /**
   * Starts a fully initialized, independently interruptible scientific child runtime.
   * @param {*} message
   * @returns {Promise<void>}
   */
  async _spawnTarget(message) {
    if(this.targets.has(message.id)) {
      throw Error('Duplicate child worker identity.');
    }
    const parent = this.worker;
    const isCurrent = () => this.worker === parent && this.targets.get(message.id) === target;
    const deliver = (event, data, transfer = []) => {
      if(!isCurrent()) {
        releaseMessagePorts(transfer);
        return;
      }
      try {
        parent.postMessage({ type: 'target-event', id: message.id, event, data }, transfer);
      } catch(error) {
        releaseMessagePorts(transfer);
        this._retireTarget(message.id, target, error);
      }
    };
    const target = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({
      remoteRoots: this.callbacks.remoteRoots,
      log: this.callbacks.log,
      ui: (operation, defer_frame) => {
        if(['open-file-blob', 'patch-file-ranges', 'read-file-snapshot', 'replace-file-snapshot'].includes(operation.kind) &&
            this.callbacks.ui) {
          return this.callbacks.ui(operation, defer_frame);
        }
        throw new Error(/* lang-fixed */ 'This operation is unavailable in a child worker');
      },
      state: state => {
        if(!isCurrent()) return;
        if(state.state === 'unavailable') {
          this._retireTarget(message.id, target, target.failure);
          return;
        }
        if(state.state === 'paused') {
          this.selected_target = message.id;
        }
        this._publishTargets();
      },
      variables: variables => {
        if(isCurrent() && this.selected_target === message.id) {
          this.callbacks.variables?.(variables);
        }
      },
      userMessage: (data, transfer) => deliver('message', data, transfer),
      userError: details => deliver('error', details),
      userClose: () => {
        if(!isCurrent()) return;
        try {
          deliver('close');
        } finally {
          this._retireTarget(message.id, target);
        }
      }
    });
    target.name = message.name;
    target.breakpoints = new Map(this.breakpoints);
    target.pause_on_exceptions = this.pause_on_exceptions;
    this.targets.set(message.id, target);
    this._publishTargets();
    try {
      await target.start({ child_source: message.source, path: message.path, files: message.files, cwd: message.cwd,
        name: message.name, breakpoints: Array.from(this.breakpoints.values()), pause_on_exceptions: this.pause_on_exceptions });
      deliver('ready');
    } catch(error) {
      if(isCurrent()) this._retireTarget(message.id, target, error);
    }
  }

  /**
   * Retires the current child and reports fatal transport failures to its endpoint.
   * @param {string} id Child identity.
   * @param {Object} target Child debugger client.
   * @param {Error} [error] Reason for unexpected retirement.
   * @returns {void}
   */
  _retireTarget(id, target, error) {
    if(!target || this.targets.get(id) !== target) return;
    this.targets.delete(id);
    if(this.selected_target === id) this.selected_target = null;
    if(target.state !== 'unavailable') target.dispose();
    if(error) {
      try {
        this.worker?.postMessage({ type: 'target-event', id, event: 'error',
          data: { message: error.message, fatal: true } });
      } catch(post_error) {
        this.dispose(false, post_error);
        return;
      }
    }
    this._publishTargets();
  }

  /**
   * Continues all suspended targets; stepping applies only to the selected target.
   * @param {string} [action]
   * @returns {*}
   */
  resumeTargets(action = 'continue') {
    if(action !== 'continue') {
      return this.selectedClient().resume(action);
    }
    for(const target of [this, ...this.targets.values()]) {
      if(target.state === 'paused') {
        target.resume();
      } else if(target.control && Atomics.load(target.control, 0) === 1) {
        Atomics.store(target.control, 0, 0);
      }
    }
  }

  /**
   * Runs a runtime service without evaluating another user program.
   * @param {string} method
   * @param {Object} [args]
   * @returns {*}
   */
  operation(method, args = {}) {
    if(this.state === 'closed' || this.state === 'unavailable') {
      return Promise.reject(Error('Sandbox worker is unavailable.'));
    }
    return this._postRequest({ type: 'operation', method, args });
  }

  /**
   * Registers and dispatches an operation, rolling back if serialization or posting fails.
   * @param {*} message
   * @param {boolean} [evaluation]
   * @returns {Promise}
   */
  _postRequest(message, evaluation = false) {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, evaluation });
      try {
        this.worker.postMessage({ ...message, id });
      } catch(error) {
        this.pending.delete(id);
        if(evaluation) {
          this._state('idle');
        }
        reject(error);
      }
    });
  }

  /**
   * Requests a pause at the next automatically inserted source checkpoint.
   * @returns {void}
   */
  pause() {
    this._write(1);
    for(const target of this.targets.values()) {
      target.pause();
    }
  }

  /**
   * Handles resume.
   * @param {string} [action='continue'] Continue or step action.
   * @returns {*}
   */
  resume(action = 'continue') {
    this._requirePaused();
    this._validateResumeAction(action);
    if(this.settings_queue) {
      return this.settings_queue.then(() => this.resume(action));
    }
    if(this.debug_request) {
      return this.debug_request.then(() => this._write(3, { action }));
    }
    this._write(3, { action });
  }

  /**
   * Cancels instrumented JavaScript while preserving this worker's workspace.
   * @returns {void}
   */
  interrupt() {
    if(this.state === 'closed' || this.state === 'unavailable') {
      return;
    }
    for(const target of this.targets.values()) {
      target.interrupt();
    }
    this._write(4);
    this.worker?.postMessage({ type: 'interrupt-background' });
    this._state('stopping');
  }

  /**
   * Handles evaluate paused.
   * @param {string} expression Deliberate debug expression in the current frame.
   * @param {*} [frame_index]
   * @returns {*}
   */
  evaluatePaused(expression, frame_index = this.frame_index) {
    return this._request({ expression, frame_index });
  }

  /**
   * Applies validated function-only browser edits while keeping current frame scopes alive.
   * @param {*} path
   * @param {*} code
   * @param {Object} [options] Options for the operation.
   * @returns {*}
   */
  updateScript(path, code, options = {}) {
    return this._request({ kind: 'edit', path, code, dry_run: options.dry_run === true });
  }

  /**
   * Selects any retained synchronous/async caller scope in the current pause.
   * @param {*} frame_index
   * @returns {Promise<*>}
   */
  selectFrame(frame_index) {
    return this._request({ kind: 'frame', frame_index });
  }

  /**
   * Expands an object using bounded own descriptors without invoking getters.
   * @param {*} object_id
   * @returns {*}
   */
  inspectObject(object_id) {
    return this._request({ kind: 'properties', object_id });
  }

  /**
   * Configures a conditional, enabled or disabled original-source breakpoint.
   * @param {*} path
   * @param {*} line
   * @param {string} [condition]
   * @param {boolean} [enabled]
   * @returns {Object}
   */
  setBreakpoint(path, line, condition = '', enabled = true) {
    this._validateBreakpoint(path, line, condition, enabled);
    if(!path.startsWith('/')) {
      path = '/workspace/' + path.replace(/^\.\//, '');
    }
    const id = path + ':' + line;
    this.breakpoints.set(id, { id, path, line, condition, enabled });
    this._settingsChanged();
    return { id };
  }

  /**
   * Removes a logical source breakpoint.
   * @param {*} path
   * @param {*} line
   * @returns {*}
   */
  removeBreakpoint(path, line) {
    let id = line === undefined ? path : path + ':' + line;
    if(!id.startsWith('/')) {
      id = '/workspace/' + id.replace(/^\.\//, '');
    }
    this.breakpoints.delete(id);
    return this._settingsChanged();
  }

  /**
   * Sets none, uncaught-by-user, or all exception stops.
   * @param {*} state
   * @returns {*}
   */
  setExceptionPause(state) {
    this._validateExceptionPause(state);
    this.pause_on_exceptions = state;
    return this._settingsChanged();
  }

  /**
   * Removes all line and exception breakpoints.
   * @returns {*}
   */
  clearBreakpoints() {
    this.breakpoints.clear();
    this.pause_on_exceptions = 'none';
    return this._settingsChanged();
  }


  /**
   * Handles settings changed.
   * @private
   * @returns {*}
   */
  _settingsChanged() {
    const settings = this.settings();
    const children = Array.from(this.targets.values(), target => {
      target.breakpoints = new Map(this.breakpoints);
      target.pause_on_exceptions = this.pause_on_exceptions;
      return target._settingsChanged();
    });
    this.callbacks.settings?.(settings);
    if(this.state === 'paused' || this.state === 'running') {
      const previous = this.settings_queue || this.debug_request || Promise.resolve();
      const update = previous.then(() => {
        if(this.state === 'paused') {
          return this._request({ kind: 'settings', settings });
        }
        if(this.state === 'running') {
          return this._request({ kind: 'settings', settings }, 6);
        }
        return { success: true };
      });
      const queued = update.finally(() => {
        if(this.settings_queue === queued) {
          this.settings_queue = null;
        }
      });
      this.settings_queue = queued;
      queued.catch(() => {});
      return Promise.all([queued, ...children]).then(results => results[0]);
    }
    if(this.state === 'idle' && this.worker) {
      return Promise.all([this.operation('debug-settings', settings), ...children]).then(() => ({ success: true }));
    }
    return Promise.all(children).then(() => ({ success: true }));
  }

  /**
   * Handles request.
   * @private
   * @param {*} command
   * @param {number} [action]
   * @returns {*}
   */
  _request(command, action = 5) {
    if(action === 5 && this.state !== 'paused') {
      return Promise.reject(new Error('Worker debugger is not paused.'));
    }
    if(this.debug_pending) {
      return Promise.reject(new Error('A debugger command is already running.'));
    }
    const id = ++this.sequence;
    this.debug_pending = true;
    const result = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this._write(action, { ...command, id });
      } catch(error) {
        this.pending.delete(id);
        reject(error);
      }
    });
    this.debug_request = result.finally(() => {
      this.debug_pending = false;
      this.debug_request = null;
    });
    return this.debug_request;
  }

  /**
   * Hard stop for native blocking calls; this deliberately discards the worker workspace.
   * @param {boolean} [requested=false] Whether the sandbox requested its own reset.
   * @param {Error} [failure] Worker failure that caused disposal.
   * @returns {void}
   */
  dispose(requested = false, failure) {
    this.ready_reject?.(failure || new Error('Worker reset before initialization completed.'));
    const { worker, media, remote } = this;
    const lifetime = this._host_lifetime;
    const targets = [...this.targets.values()];
    this.worker = this.media = this.remote = this._host_lifetime = undefined;
    this.workspace_revision = undefined;
    this.ui_queue = undefined;
    this.targets.clear();
    this.selected_target = null;
    this.failure = failure;
    const reset_error = failure || new Error('Worker reset; its live workspace was discarded.');
    for(const pending of this.pending.values()) {
      if(requested && pending.evaluation) {
        pending.resolve({ success: true, workspace: [] });
      } else {
        pending.reject(reset_error);
      }
    }
    this.pending.clear();
    const cleanup_errors = [];
    for(const release of [() => lifetime?.abort(), ...targets.map(target => () => target.dispose()), () => media?.dispose(),
      () => remote?.dispose(), () => worker?.terminate()]) {
      try {
        release();
      } catch(error) {
        cleanup_errors.push(error);
      }
    }
    this._state(failure ? 'unavailable' : 'closed');
    for(const error of cleanup_errors) {
      this.callbacks.log?.({ level: 'error', message: String(error?.message || error) });
    }
  }

  /**
   * Handles write.
   * @private
   * @param {*} action
   * @param {*} value
   * @returns {void}
   */
  _write(action, value) {
    if(value) {
      const encoded = new TextEncoder().encode(JSON.stringify(value));
      if(encoded.length > this.payload.length) {
        throw Error('Debugger command is too large.');
      }
      this.payload.set(encoded);
      Atomics.store(this.control, 1, encoded.length);
    }
    Atomics.store(this.control, 0, action);
    Atomics.notify(this.control, 0);
  }

  /**
   * Handles message.
   * @private
   * @param {*} message
   * @returns {void}
   */
  _message(message) {
    if(!message || typeof message !== 'object' || this.state === 'closed' || this.state === 'unavailable') {
      releaseMessagePorts(message?.transfer);
      return;
    }
    if(message.type === 'transport-error') {
      this.dispose(false, new Error(message.error));
      return;
    }
    if(message?.type === 'target-create') {
      this._spawnTarget(message).catch(error => this.callbacks.log?.({ level: 'error', message: error.message }));
      return;
    }
    if(message?.type === 'runtime-reset') {
      this.callbacks.resetRuntime?.(message.action);
      return;
    }
    if(message?.type === 'target-post') {
      const target = this.targets.get(message.id);
      if(target?.worker) {
        try {
          target.worker.postMessage({ type: 'target-user-post', data: message.data }, message.transfer || []);
        } catch(error) {
          releaseMessagePorts(message.transfer);
          this._retireTarget(message.id, target, error);
        }
      } else {
        releaseMessagePorts(message.transfer);
      }
      return;
    }
    if(message?.type === 'target-terminate') {
      this._retireTarget(message.id, this.targets.get(message.id));
      return;
    }
    if(message?.type === 'target-user-message') {
      if(this.callbacks.userMessage) this.callbacks.userMessage(message.data, message.transfer);
      else releaseMessagePorts(message.transfer);
      return;
    }
    if(message?.type === 'target-user-error') {
      this.callbacks.userError?.(message.details);
      return;
    }
    if(message?.type === 'target-user-close') {
      this.callbacks.userClose?.();
      return;
    }
    if(message?.type === 'remote-request') {
      this.remote?.handle(message);
      return;
    }
    if(message?.type === 'remote-release-references') {
      this.remote?.releaseReferences(message.references);
      return;
    }
    if(message.type === 'remote-release-string') {
      this.remote?.releaseString(message.id);
      return;
    }
    if(message.type === 'ready') {
      this._state('idle');
      this.ready_resolve?.();
    } else if(message.type === 'boot-error') {
      this.ready_reject?.(new Error(message.error));
    } else if(message.type === 'debug-paused') {
      this.frame_index = 0;
      this.frames = message.frames;
      this.variables = message.variables || [];
      this._state('paused', message);
    } else if(message.type === 'debug-state') {
      this._state(message.state, message);
    } else if(message.type === 'runtime-log') {
      this.callbacks.log?.(message);
    } else if(message.type === 'debug-settings') {
      this.breakpoints = new Map(message.settings.breakpoints.map(point => [point.path + ':' + point.line, point]));
      this.pause_on_exceptions = message.settings.pause_on_exceptions;
      this.callbacks.settings?.(this.settings());
    } else if(message.type === 'ui-request') {
      const worker = this.worker;
      const { kind, reader, method } = message.operation;
      const dispatch = async () => {
        if(!worker || this.worker !== worker) return;
        let transfer = [];
        const respond = value => {
          if(this.worker !== worker) return;
          worker.postMessage({ type: 'ui-response', id: message.id, value }, transfer);
          transfer = [];
        };
        const fail = error => {
          if(this.worker !== worker) return;
          if(kind === 'write-text' || kind === 'write-bytes') {
            // A rejected write may already have changed the worker's local copy.
            this.workspace_revision = undefined;
            for(const request of this.pending.values()) {
              if(request.evaluation) request.workspace_files_stale = true;
            }
          }
          try {
            worker.postMessage({ type: 'ui-response', id: message.id, error: String(error?.message || error) });
          } catch(post_error) {
            this.dispose(false, post_error);
          }
        };
        try {
          if(!this.callbacks.ui && kind !== 'media-frame') {
            throw Error('Browser UI bridge is not connected.');
          }
          const defer_frame = kind === 'plot-method' && method === 'update';
          const completion = kind === 'media-frame' ? this.media.readVideoFrame(reader) :
            this.callbacks.ui(message.operation, defer_frame);
          if(kind === 'print-window-pdf') {
            // Start in request order and let later operations run while the PDF renders.
            void Promise.resolve(completion).then(respond).catch(fail);
            return;
          }
          const value = await completion;
          if(defer_frame && value?.frame) {
            void value.frame.then(() => respond(true)).catch(fail);
            return;
          }
          transfer = kind === 'media-frame' && value.value ? [value.value] : [];
          respond(value);
        } catch(error) {
          fail(error);
        } finally {
          for(const frame of transfer) frame.close();
        }
      };
      const report = error => this.callbacks.log?.({ level: 'error', message: error.message });
      if(kind === 'media-frame') {
        void dispatch().catch(report);
      } else {
        this.ui_queue = (this.ui_queue || Promise.resolve()).then(dispatch).catch(report);
      }
    } else if(message.type === 'workspace') {
      this.workspace = message.workspace;
      this.callbacks.workspace?.(message.workspace);
    } else if(message.type === 'workspace-stats') {
      this.callbacks.workspaceStats?.(message.stats);
    } else if(message.type === 'workspace-cleared') {
      this.callbacks.workspaceCleared?.();
    } else if(message.type === 'operation-result') {
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      if(message.error) {
        pending?.reject(Object.assign(Error(message.error), { error_details: message.error_details }));
      } else {
        pending?.resolve(message.result);
      }
    } else if(message.type === 'evaluated' || message.type === 'debug-result') {
      const pending = this.pending.get(message.id);
      if(!pending) return;
      this.pending.delete(message.id);
      const result = message.type === 'evaluated' && message.workspace_current ?
        { ...message.result, workspace: this.workspace || [] } : message.result;
      pending.resolve(result);
      if(message.type === 'evaluated') {
        if(!pending.workspace_files_stale && message.workspace_revision !== undefined) {
          this.workspace_revision = message.workspace_revision;
        }
        if(Array.isArray(result.workspace)) this.workspace = result.workspace;
        this.last_result = result;
        this._state('idle');
      } else if(this.state === 'paused' && Number.isInteger(message.frame_index)) {
        this.frame_index = message.frame_index;
        this.variables = message.variables;
        this.callbacks.variables?.(message.variables);
      }
    }
  }

  /**
   * Handles state.
   * @private
   * @param {*} state
   * @param {Object} [details]
   * @returns {void}
   */
  _state(state, details = {}) {
    this.state = state;
    this.last_state = Object.assign({ state }, details);
    if(this.selected_target) {
      this._publishTargets();
    } else {
      this.callbacks.state?.(Object.assign({ state, targets: Array.from(this.targets, ([id, target]) => ({ id, name: target.name || id, state: target.state })) }, details));
    }
  }
}
exports.PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT = PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT;
