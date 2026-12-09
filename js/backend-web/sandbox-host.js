/**
 * @file JSLAB browser runtime services
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_WEB_BROWSER } = require('./browser');

const { PRDC_JSLAB_DEBUGGER_DISPATCHER } = require("../other-shared/debugger-dispatcher");
const { isInternalDebugFrame } = require('../other-shared/debugger-frames');
var { PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT } = require('./worker-debugger-client');

/**
 * Implements runtime services for the application host.
 */
class PRDC_JSLAB_WEB_SANDBOX_HOST {

  /**
   * Connects host services to the owning application.
   * @param {Object} application Application host controller.
   */
  constructor(application) {
    this.application = application;
    this.latex_lifetime = new AbortController();
    this._debugger_commands = new PRDC_JSLAB_DEBUGGER_DISPATCHER({
      getDebugger: () => application.worker_debugger.selectedClient(),
      getRootDebugger: () => application.worker_debugger,
      getState: () => this._workerDebugState(),
      selectFrame: args => this._selectDebugFrame(args),
      selectTarget: id => {
        application.worker_debugger.selectTarget(id);
        this._updateWorkerEditor();
        return this._workerDebugState();
      },
      reset: async () => {
        await this._resetSandbox(true);
        return this._workerDebugState();
      }
    });
  }

  /**
   * Handles a reset request from the owning sandbox.
   * @param {string} action Requested scope.
   * @returns {void}
   */
  requestReset(action) {
    const reset = action === 'sandbox' ? this._resetSandbox(true) :
      action === 'app' ? this._resetApp() : null;
    reset?.catch(error => this.application.main.command_window.error(error.message));
  }

  /**
   * Replaces the sandbox worker and its children while preserving the application.
   * @param {boolean} [requested=false] Whether an explicit request should retire the active evaluation without a reset error.
   * @returns {Promise<void>}
   */
  _resetSandbox(requested = false) {
    this._sandbox_reset ??= Promise.resolve().then(async () => {
      const app = this.application;
      this.latex_lifetime.abort();
      this.latex_lifetime = new AbortController();
      app.ui_sandbox_api?.stopAnimations();
      app.worker_debugger?.dispose(requested);
      app.windows.closeSandboxWindows();
      if(this._canUseWorker()) await this._startWorkerDebugger();
      else await this._startSandbox();
      app.main.onSandboxReset();
    }).finally(() => {
      this._sandbox_reset = undefined;
    });
    return this._sandbox_reset;
  }

  /**
   * Reloads the application after open editors resolve unsaved changes.
   * @returns {Promise<void>}
   */
  async _resetApp() {
    if(this.resetting_app) return;
    this.resetting_app = true;
    try {
      const app = this.application;
      await app.window_manager.confirmReload(async () => {
        await app.fs.flushWrites();
        app.main.command_history.saveHistory();
        window.location.reload();
      });
    } finally {
      this.resetting_app = false;
    }
  }

  /**
   * Starts the shared sandbox inside a hidden same-origin iframe.
   * @returns {Promise<void>}
   */
  async _startSandbox() {
    var obj = this;
    this.application._setStatus('busy', 'Starting sandbox...');

    if(this.application.sandbox_frame) {
      this.application.sandbox_frame.remove();
      this.application.sandbox_frame = null;
      this.application.sandbox_api = null;
      this.application.ui_sandbox_api = null;
    }
    this.application.sandbox_frame_url = null;

    var frame = document.getElementById('sandbox-frame');
    if(!frame) {
      frame = document.createElement('iframe');
      frame.id = 'sandbox-frame';
      frame.className = 'web-hidden-frame';
      document.body.appendChild(frame);
    }

    await new Promise(function(resolve, reject) {
      var attempts = 0;
      frame.removeAttribute('src');
      frame.srcdoc = obj._createSandboxHtml();
      (function waitForSandboxApi() {
        attempts += 1;
        try {
          obj.application.sandbox_api = frame.contentWindow && frame.contentWindow.__JSLAB_WEB_SANDBOX__;
        } catch(err) {
          if(attempts >= 80) {
            reject(err);
            return;
          }
          setTimeout(waitForSandboxApi, 25);
          return;
        }
        try {
          if(frame.contentWindow &&
              frame.contentWindow.__JSLAB_WEB_SANDBOX_BOOT_ERROR__) {
            reject(new Error(String(frame.contentWindow.__JSLAB_WEB_SANDBOX_BOOT_ERROR__)));
            return;
          }
        } catch(err) {
          if(attempts >= 80) {
            reject(err);
            return;
          }
        }
        if(obj.application.sandbox_api) {
          resolve();
          return;
        }
        if(attempts >= 80) {
          reject(new Error('Sandbox frame API is not available.'));
          return;
        }
        setTimeout(waitForSandboxApi, 25);
      })();
    });

    this.application.sandbox_frame = frame;
    if(document && document.body) {
      document.body.dataset.jslabWebSandboxReady = 'true';
      delete document.body.dataset.jslabWebSandboxError;
    }

    this.application.ui_sandbox_api = this.application.sandbox_api;
    if(this._canUseWorker()) {
      await this._startWorkerDebugger();
      const shell = this;
      this.application.sandbox_api = {
        handshake: () => ({ ...shell.application.ui_sandbox_api.handshake(), runtime: 'sandbox-worker', workspace: shell.application.worker_debugger?.workspace || [] }),
        evaluate: async code => {
          await shell._startWorkerDebugger();
          const result = await shell.application.worker_debugger.evaluate(String(code), shell._workerEvaluationOptions());
          if(!result.success) {
            throw Object.assign(Error(result.error), { error_details: result.error_details, interrupted: result.interrupted });
          }
          return { ...result, ok: true };
        },
        getCompletions: async data => {
          await shell._startWorkerDebugger();
          return shell.application.worker_debugger.operation('completions', { data });
        },
        getConsoleProperties: async request => {
          await shell._startWorkerDebugger();
          return shell.application.worker_debugger.operation('console-properties', request);
        },
        getConsoleAccessor: async request => {
          await shell._startWorkerDebugger();
          return shell.application.worker_debugger.operation('console-accessor', request);
        },
        getConsolePreview: async expression => {
          const worker = await shell._startWorkerDebugger();
          if(worker.state !== 'idle') return { success: false };
          return worker.operation('console-preview', { expression });
        },
        // Parse input in the UI sandbox so a paused worker can still accept expressions.
        isConsoleExpressionComplete: code => shell.application.ui_sandbox_api.isConsoleExpressionComplete(code),
        clearWorkspace: async () => {
          await shell._startWorkerDebugger();
          return shell.application.worker_debugger.operation('clear');
        },
        setLanguage: lang => shell.application.worker_debugger?.operation('language', { lang }),
        notifyWindowClosed: wid => shell._notifyWindowClosed(wid),
        resolveSimulateValue: (expression, request_id) => shell.application.worker_debugger.operation('simulate-resolve', { expression, request_id }),
        publishSimulation: data => shell.application.worker_debugger.operation('simulate-result', { data }),
        workerUI: (operation, defer_frame) => shell.application.ui_sandbox_api.workerUI(operation, defer_frame)
      };
    }
    var handshake = this.application.sandbox_api.handshake();
    this.application._setStatus('ready', '', 87);
    this.application._renderWorkspaceVariables(handshake.workspace || []);
  }

  /** Reports whether the current host can use the shared-memory debugger worker. */
  _canUseWorker() {
    return globalThis.crossOriginIsolated && typeof SharedArrayBuffer === 'function';
  }

  /**
   * Releases the browser UI sandbox window and notifies the worker when it is available.
   * @param {number|string} wid Window identifier.
   * @returns {Promise<boolean>} Whether the worker received the notification.
   */
  async _notifyWindowClosed(wid) {
    try {
      this.application.ui_sandbox_api?.notifyWindowClosed(wid);
    } catch(error) {
      console.error(error);
    }
    const worker = this.application.worker_debugger;
    if(!worker || ['starting', 'closed', 'unavailable'].includes(worker.state)) return false;
    try {
      await worker.operation('window-closed', { wid });
      return true;
    } catch(error) {
      if(worker !== this.application.worker_debugger || ['closed', 'unavailable'].includes(worker.state)) return false;
      throw error;
    }
  }

  /**
   * Runs the current command input in the worker.
   * @param {*} force
   * @returns {Promise<*>}
   */
  async _runCommand(force) {
    var code = this.application.code_input ? this.application.code_input.getValue() : '';
    if(!force && code.trim() && !await this.application.bridge.isConsoleExpressionComplete(code)) {
      this.application.code_input.replaceSelection('\n', 'end', '+input');
      this.application.code_input.execCommand('indentAuto');
      return;
    }
    return this._evaluateCommand(code);
  }

  /**
   * Detects the current browser runtime mode and capabilities.
   * @returns {Object}
   */
  _detectRuntimeInfo() {
    return PRDC_JSLAB_WEB_BROWSER.runtimeInfo();
  }

  /**
   * Refreshes runtime info with current storage/backend state.
   * @returns {void}
   */
  _refreshRuntimeInfo() {
    this.application.runtime_info = Object.assign({}, this.application.runtime_info, {
      workspace_storage_mode: this.application.fs && this.application.fs.mode ? this.application.fs.mode : 'memory',
      workspace_storage_label: this.application.fs && typeof this.application.fs.getModeLabel == 'function'
        ? this.application.fs.getModeLabel()
        : 'Ephemeral memory storage'
    });
  }

  /**
   * Returns a copy of the current runtime descriptor.
   * @returns {Object}
   */
  getRuntimeInfo() {
    return Object.assign({}, this.application.runtime_info);
  }

  /**
   * Returns one runtime capability flag.
   * @param {string} name
   * @returns {*}
   */
  getRuntimeCapability(name) {
    if(typeof name == 'string' && Object.prototype.hasOwnProperty.call(this.application.runtime_info, name)) {
      return this.application.runtime_info[name];
    }
  }

  /**
   * Starts the existing scientific runtime and publishes state to its tool window.
   * @returns {Promise<*>}
   */
  async _startWorkerDebugger() {
    const existing = this.application.worker_debugger;
    if(existing && !['closed', 'unavailable'].includes(existing.state)) {
      await this.application.worker_debugger_start;
      return existing;
    }
    this.application.debug_inspection_epoch = (this.application.debug_inspection_epoch || 0) + 1;
    const isCurrent = () => this.application.worker_debugger === client;
    const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({
      state: state => {
        if(!isCurrent()) return;
        this.application.worker_debug_state = state;
        if(state.state == 'stopping') {
          this.application.ui_sandbox_api?.stopAnimations();
        }
        if(state.state === 'paused') {
          this.application._setStatus('busy', '', 582);
        } else if(state.state === 'idle') {
          this.application._setStatus('ready', '', 87);
        }
        this._updateWorkerEditor();
      },
      targets: () => { if(isCurrent()) this._updateWorkerEditor(); },
      resetRuntime: action => { if(isCurrent()) this.requestReset(action); },
      remoteRoots: () => ({ window: globalThis, document, bridge: this.application.bridge }),
      ui: (operation, defer_frame) => {
        if(operation.kind === 'print-window-pdf') {
          return this.application.bridge.printWindowToPdf(operation.wid, operation.options);
        }
        if(operation.kind === 'read-workspace-selection') {
          return this._workerDebugFiles(operation.paths);
        }
        if(operation.kind === 'write-bytes') {
          return this.application.bridge.writeWorkspaceBytesSync(operation.path, operation.bytes);
        }
        if(operation.kind === 'read-file-snapshot') {
          return this.application.bridge.readWorkspaceFileSnapshot(operation.path);
        }
        if(operation.kind === 'open-file-blob') {
          return this.application.bridge.openWorkspaceFileBlob(operation.path);
        }
        if(operation.kind === 'patch-file-ranges') {
          return this.application.bridge.patchWorkspaceFile(operation.path, operation.change);
        }
        if(operation.kind === 'read-file-range') {
          return this.application.bridge.readWorkspaceFileRange(operation.path, operation.offset, operation.count);
        }
        if(operation.kind === 'replace-file-snapshot') {
          return this.application.bridge.replaceWorkspaceFileSnapshot(operation.path, operation.bytes, operation.expected);
        }
        if(operation.kind === 'write-text') {
          return this.application.bridge.writeWorkspaceTextSync(operation.path, operation.text);
        }
        if(operation.kind === 'clipboard-write') {
          return this.application.files._copyText(operation.text);
        }
        return this.application.sandbox_api.workerUI(operation, defer_frame);
      },
      settings: settings => {
        if(!isCurrent()) return;
        try {
          this.application.storage.set('jslab.web.debugger-settings', settings);
        } catch(error) {}
        this._updateWorkerEditor();
      },
      log: message => { if(isCurrent()) this.application.handleSandboxRuntimeLog(message.message, message.level); },
      workspaceStats: stats => { if(isCurrent()) this.application.handleSandboxStatsUpdated(stats); },
      workspaceCleared: () => { if(isCurrent()) this.application.ui_sandbox_api?.stopAnimations(); },
      workspace: workspace => {
        if(!isCurrent()) return;
        if(this._activeWorkerDebugger()?.state === 'paused') {
          this.application.main.debugger.global_workspace = workspace;
        } else {
          this.application._renderWorkspaceVariables(workspace);
        }
      },
      variables: variables => {
        if(!isCurrent()) return;
        if(this.application.worker_debug_state) {
          this.application.worker_debug_state.variables = variables;
        }
        if(this._activeWorkerDebugger()?.state === 'paused') {
          this._updateWorkerEditor();
        }
      }
    });
    this.application.worker_debugger = client;
    try {
      const settings = this.application.storage.get('jslab.web.debugger-settings', {});
      for(const point of settings.breakpoints || []) {
        client.breakpoints.set(point.path + ':' + point.line, point);
      }
      client.pause_on_exceptions = settings.pause_on_exceptions || 'none';
    } catch(error) {}
    try {
      this.application.worker_debugger_start = client.start({ lang: this.application.language.lang });
      await this.application.worker_debugger_start;
    } catch(error) {
      client.dispose();
      if(isCurrent()) {
        this.application.worker_debugger = null;
        this.application.worker_debug_state = { state: 'unavailable', frames: [], error: this.application.language.currentString(580) };
        this._updateWorkerEditor();
      }
      throw error;
    }
    return client;
  }

  /**
   * Returns the selected child or main scientific execution target.
   * @returns {*}
   */
  _activeWorkerDebugger() {
    return this.application.worker_debugger?.selectedClient();
  }

  /**
   * Returns the selected debugger's current stack and persisted breakpoints.
   * @returns {Object}
   */
  _workerDebugState() {
    const client = this._activeWorkerDebugger();
    return { ...this.application.worker_debug_state, ...client?.last_state, state: client?.state || this.application.worker_debug_state?.state || 'unavailable',
      frames: client?.frames || [], variables: client?.variables,
      ...client?.settings(), frame_index: client?.frame_index || 0,
      selected_target: this.application.worker_debugger?.selected_target,
      workers: Array.from(this.application.worker_debugger?.targets || [], ([id, target]) => ({ session_id: id, name: target.name || id, paused: target.state === 'paused' })) };
  }

  /**
   * Dispatches the same debugger operations used by desktop consoles/editors.
   * @param {string} method
   * @param {Object} [args]
   * @returns {Promise<*>}
   */
  async _debugCommand(method, args = {}) {
    if(!this.application.worker_debugger) {
      await this._startWorkerDebugger();
    }
    if(method === 'update_debug_script') {
      if(args.code == null) args = { ...args, code: this.application.fs.readTextFileSync(args.path) };
      const result = await this._debugger_commands.dispatch(method, args);
      if(result?.success === false) throw Error(result.error);
      return result;
    }
    return this._debugger_commands.dispatch(method, args);
  }

  /**
   * Opens the paused source and decorates its original line.
   * @param {*} frame
   * @returns {Promise<void>}
   */
  async _showWorkerDebugSource(frame) {
    if(isInternalDebugFrame(frame) || !this.application.fs.existsFileSync(frame.path)) {
      return;
    }
    await this.application.windows._openEditorWindow(frame.path, frame.line);
    this._updateWorkerEditor(frame);
  }

  /**
   * Updates existing browser editor gutters without moving the active tab.
   * @param {*} frame
   * @returns {void}
   */
  _updateWorkerEditor(frame) {
    const state = this._workerDebugState();
    this.application.main.evaluating = state.state === 'running' || state.state === 'stopping';
    this.application.main.debugger.frame_index = state.frame_index || 0;
    this.application.main.debugger.update(state);
    this._publishWorkerEditor(frame);
  }

  /**
   * Publishes worker state to the managed Editor surface.
   * @param {Object} [frame] Selected source frame.
   * @returns {void}
   */
  _publishWorkerEditor(frame) {
    const window = this.application.window_manager.windows.get(this.application.editor_window_id);
    window?.iframe?.contentWindow?.__JSLAB_WEB_EDITOR__?.updateDebugState?.(this._workerDebugState(), frame);
  }

  /**
   * Collects workspace files for the numerical worker.
   * @param {Array<string>} [paths] Files and directories to collect.
   * @returns {Object} File contents keyed by workspace path.
   */
  _workerDebugFiles(paths = ['/workspace/']) {
    const files = {};
    const fs = this.application.fs;
    const visit = path => {
      if(fs.existsDirectorySync(path)) {
        for(const name of fs.readDirSync(path)) visit(fs.join(path, name));
      } else if(fs.existsFileSync(path)) {
        files[path] = /\.(jsl|js|json|txt|csv)$/i.test(path) ? fs.readTextFileSync(path) : fs.readBytesSync(path);
      }
    };
    paths.forEach(visit);
    return files;
  }

  /**
   * Evaluates JSLAB code while optionally preserving current input.
   * @param {string} code
   * @param {Object} [options]
   * @returns {Promise<void>}
   */
  async _evaluateCommand(code, options = {}) {
    return options.preserve_input ? this.application.main.command_window.evalCommandPreserveInput(code) : this.application.main.eval.evalCommand(String(code || ''));
  }

  /**
   * Builds the hidden sandbox iframe source.
   * @returns {string}
   */
  _createSandboxHtml() {
    var sandbox_source = String(globalThis.__JSLAB_WEB_SANDBOX_FRAME_SOURCE__ || '')
      .replace(/<\/script/gi, '<\\/script');
    return `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="UTF-8">
          <meta http-equiv="Content-Security-Policy" content="script-src * 'self' 'unsafe-inline' 'unsafe-eval'; worker-src 'self' blob:;" />
        </head>
        <body>
          <script type="text/javascript">${sandbox_source}</script>
        </body>
      </html>
    `;
  }

  /**
   * Executes code in the browser worker and delivers lifecycle notifications.
   * @param {string} code User code.
   * @param {Object} [options] Source coordinates.
   * @returns {Promise<Object>} Worker result.
   */
  async _executeCode(code, options = {}) {
    const app = this.application;
    app.main.evaluating = true;
    app.main.command_window.invalidateConsolePreviews?.();
    app._setStatus('busy', '', 88);
    let client;
    try {
      if(!this._canUseWorker()) {
        await this._sandbox_reset;
        return await app.ui_sandbox_api.evaluateResult(code, options);
      }
      client = await this._startWorkerDebugger();
      const result = await client.evaluate(String(code), this._workerEvaluationOptions(options));
      if(app.worker_debugger !== client) return result;
      // The sandbox publishes formatted evaluation errors through its runtime log.
      if(!options.live && !result.success && !result.interrupted && !result.error_details) {
        app.main.command_window.error(result.error);
      }
      return result;
    } finally {
      if(!client || app.worker_debugger === client) {
        app.main.evaluating = false;
        app.main.command_window.scheduleConsolePreview?.();
        if(!client || this._activeWorkerDebugger()?.state === 'idle') {
          app._setStatus('ready', '', 87);
        }
      }
    }
  }

  /**
   * Supplies the current workspace state for worker execution.
   * @param {Object} [options] Evaluation options supplied by the caller.
   * @returns {Object} Worker evaluation options.
   */
  _workerEvaluationOptions(options = {}) {
    const revision = this.application.fs.workspace_revision;
    const current = Number.isInteger(revision) && this.application.worker_debugger?.workspace_revision === revision;
    const files = current ? undefined : this._workerDebugFiles();
    return { ...options, files, workspace_snapshot: !current, workspace_revision: revision, cwd: this.application.current_path,
      saved_paths: this.application.main.folder_navigation.saved_paths };
  }

  /**
   * Registers persistent caching for versioned browser libraries.
   * @returns {Promise<boolean>}
   */
  async _registerLibraryCache() {
    if(!globalThis.navigator || !globalThis.navigator.serviceWorker ||
        !globalThis.location || !/^https?:$/.test(globalThis.location.protocol)) {
      return false;
    }
    try {
      await globalThis.navigator.serviceWorker.register('./service-worker.js', { scope: './' });
      await globalThis.navigator.serviceWorker.ready;
      return true;
    } catch(error) {
      console.warn('Unable to enable the JSLAB web library cache.', error);
      return false;
    }
  }


  /**
 * Publishes a validated frame selection after the worker accepts it.
 * @param {*} args
 * @returns {Promise<*>}
 */
  async _selectDebugFrame(args) {
    const client = this.application.worker_debugger.selectedClient();
    const result = await client.selectFrame(args.frame_index);
    if(result.success === false) {
      throw Error(result.error);
    }
    this._showWorkerDebugSource(client.frames[args.frame_index]);
    this._updateWorkerEditor();
    return this._workerDebugState();
  }


}

exports.PRDC_JSLAB_WEB_SANDBOX_HOST = PRDC_JSLAB_WEB_SANDBOX_HOST;
