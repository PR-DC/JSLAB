/**
 * @file JSLAB Electron windows services
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_WINDOW_MANAGER } = require('../windows/window-manager');
const { BrowserWindow, screen } = require('electron');
const MAX_PENDING_TERMINAL_COMMANDS = 1024;
const MAX_PENDING_TERMINAL_INPUT = 1024 * 1024;

/**
 * Stores the recent Terminal transcript without copying it when new output arrives.
 */
class PRDC_JSLAB_ELECTRON_TERMINAL_OUTPUT {

  static #limit = 1024 * 1024;
  static #block_size = 4096;

  /**
   * Starts an empty transcript and read cursor.
   */
  constructor() {
    this.clear();
  }

  /**
   * Appends output and discards characters outside the retained transcript.
   * @param {string} chunk New terminal output.
   * @returns {void}
   */
  append(chunk) {
    if(!chunk.length) return;
    const limit = PRDC_JSLAB_ELECTRON_TERMINAL_OUTPUT.#limit;
    if(chunk.length >= limit) {
      this.clear();
      this._chunks.push(chunk.slice(-limit));
      this.length = limit;
      return;
    }

    const last = this._chunks.length - 1;
    if(last >= 0 && this._chunks[last].length + chunk.length <= PRDC_JSLAB_ELECTRON_TERMINAL_OUTPUT.#block_size) {
      this._chunks[last] += chunk;
    } else {
      this._chunks.push(chunk);
    }
    this.length += chunk.length;
    let removed = this.length - limit;
    if(removed <= 0) return;
    this.length = limit;
    this._read_offset = Math.max(0, this._read_offset - removed);
    while(removed >= this._chunks[0].length) {
      removed -= this._chunks.shift().length;
    }
    if(removed) this._chunks[0] = this._chunks[0].slice(removed);
  }

  /**
   * Reads the retained transcript from the supplied offset.
   * @param {number} [offset=0] Characters already read.
   * @returns {string} Output in its original order.
   */
  read(offset = 0) {
    let remaining = this.length - offset;
    const chunks = [];
    for(let index = this._chunks.length - 1; remaining > 0; index--) {
      const chunk = this._chunks[index];
      chunks.push(chunk.length <= remaining ? chunk : chunk.slice(-remaining));
      remaining -= chunk.length;
    }
    return chunks.reverse().join('');
  }

  /**
   * Reads only output added since the previous incremental read.
   * @returns {string} Unread output still retained by the terminal.
   */
  readNew() {
    const output = this.read(this._read_offset);
    this._read_offset = this.length;
    return output;
  }

  /**
   * Clears the transcript and its read cursor.
   * @returns {void}
   */
  clear() {
    this._chunks = [];
    this._read_offset = 0;
    this.length = 0;
  }
}

/**
 * Implements windows services for the application host.
 */
class PRDC_JSLAB_ELECTRON_WINDOW_MANAGER extends PRDC_JSLAB_WINDOW_MANAGER {

  /**
   * Connects host services to the owning application.
   * @param {Object} application Application host controller.
   */
  constructor(application) {
    super(application, id => application.currentString(id));
  }

  /**
   * Opens the local LaTeX Editor on demand.
   * @param {string} [file] Project folder or TeX source path.
   * @param {string} [main] Main source file under the project folder.
   * @returns {void}
   */
  showLatex(file, main) {
    if(!this.latex_window) {
      const { PRDC_JSLAB_LATEX_EDITOR_WINDOW } = require('./latex-editor-window');
      this.latex_window = new PRDC_JSLAB_LATEX_EDITOR_WINDOW(this.application);
    }
    this.latex_window.show(file, main);
  }

  /**
   * Create all windows
   * @returns {void}
   */
  createWindows() {
    // Create the main  window
    this.creatMainWindow();

    // Create the sandbox window
    this.application.runtime.createSandboxWindow();

    // Create the editor window
    this.createEditorWindow();

    // Create the Assistant window
    this.createAssistantWindow();

    // Start inter-instance bridge
    if(!this.application.cli_mode) {
      this.application.instance_router.start();
      this.application.instance_router.markAsLastActive();
    }

    // Set handlers
    this.setHandlers();

    // Handle IPC messages
    this.application.handleMessages();
    if(this.application.automation_external && this.application.automation && !this.application.automation.server) {
      this.application.automation.start().catch(function(err) {
        console.error('[automation] ' + err.message);
      });
    }
  }

  /**
   * Create main window
   * @returns {void}
   */
  creatMainWindow() {
    var obj = this;
    var options = {
      title: this.application.currentString(511),
      minWidth: 720,
      minHeight: 500,
      icon: this.application.app_icon, // png to ico https://icoconvert.com/
      show: false,
      frame: false,
      backgroundColor: '#ffffff',
      opacity: this.application.win_opacity,
      webPreferences: {
        nodeIntegration: true,
        nodeIntegrationInWorker: true,
        contextIsolation: false,
        backgroundThrottling: false
      }
    };
    options = this.getWindowBounds('mainWinBounds', options);
    this.application.win_main = new BrowserWindow(options);
    this.bindAttentionReset(this.application.win_main);

    // Hide menu
    this.application.win_main.setMenu(null);

    // Maximize
    if(options.maximize) {
      this.application.win_main.maximize();
    }

    // and load the main.html of the app
    this.application.win_main.loadFile(app_path + '/html/main.html');

    // Events
    this.application.win_main.on("resize", function() {
      obj.saveWindowBounds(obj.application.win_main, 'mainWinBounds');
    });
    this.application.win_main.on("move", function() {
      obj.saveWindowBounds(obj.application.win_main, 'mainWinBounds');
    });
    this.application.win_main.on("maximize", function() {
      obj.saveWindowBounds(obj.application.win_main, 'mainWinBounds');
    });
    this.application.win_main.on("unmaximize", function() {
      obj.saveWindowBounds(obj.application.win_main, 'mainWinBounds');
    });
    if(!this.application.cli_mode) {
      this.application.instance_router.trackWindowActivity(this.application.win_main);
    }

    // Show window when ready
    this.application.win_main.once('ready-to-show', function() {
      if(!obj.application.cli_mode) {
        obj.application.win_main.show();
      }
      if(config.DEBUG) {
        obj.openDevTools(obj.application.win_main);
      }
    });

    this.application.win_main.webContents.on('render-process-gone', function(event, details) {
      if(obj.application.is_app_quitting) return;
      obj.application.app_logger.logMessage(config.DEBUG_RENDER_GONE_ERROR, config.LOG_RENDER_GONE_ERROR, config.LOG_CODES['render-gone-error'], 'Render gone error', 'Main window render gone error:' + JSON.stringify(event) + ' ' + JSON.stringify(details));
      void obj.application._recoverFromRendererCrash();
    });

    // Close all windows
    const main = this.application.win_main;
    main.on('close', function(e) {
      e.preventDefault();
      if(obj.application.is_app_quitting || obj.application.app_close_pending || main.isDestroyed()) return;
      const contents = obj.application._liveContents(main);
      if(!contents) return;
      void contents.executeJavaScript('win_main.close();').catch(error => {
        if(!obj.application.is_app_quitting && obj.application._liveContents(main) === contents) console.error(error);
      });
    });
  }

  /**
   * Opens debugging in the existing Editor, preserving the selected frame.
   * @returns {boolean}
   */
  openEditorDebugger() {
    this.showEditor();
    this.application.win_editor.send('EditorWindow', 'open-debugger', this.application.debugger_view_state || {...this.application.debugger.status(), frame_index: 0});
    return true;
  }

  /**
   * Creates the existing Editor window.
   * @returns {void}
   */
  createEditorWindow() {
    var obj = this;
    const editor = this._createNativeFeatureWindow('editor');

    // Hide window when ready
    this.application.win_editor.hide();

    this.application.win_editor.webContents.on('did-stop-loading', function() {
      obj.application.files.flushPendingOpenScripts();
    });

    this.application.win_editor.on('close', function(e) {
      clearInterval(obj.editor_hide_fade);
      clearTimeout(obj.editor_hide_timer);
      if(!obj.application.is_app_quitting) {
        e.preventDefault();
        const editor = obj.application.win_editor;
        obj.editor_hide_fade = obj.fadeWindowOut(editor, 0.1, 10);
        obj.editor_hide_timer = setTimeout(function() {
          if(!obj.application.is_app_quitting && !editor.isDestroyed()) editor.hide();
        }, 100);
      } else if(!obj.application.editor_close_ready) {
        e.preventDefault();
      }
    });

    editor.webContents.on('render-process-gone', function(event, details) {
      if(obj.application.is_app_quitting) {
        if(!editor.isDestroyed()) editor.destroy();
        return;
      }
      obj.application.app_logger.logMessage(config.DEBUG_RENDER_GONE_ERROR, config.LOG_RENDER_GONE_ERROR, config.LOG_CODES['render-gone-error'], 'Render gone error', 'Editor window render gone error:' + JSON.stringify(event) + ' ' + JSON.stringify(details));
    });
  }

  /**
   * Creates the Assistant chat window.
   * @returns {*}
   */
  createAssistantWindow() {
    return this._createNativeFeatureWindow('assistant');
  }

  /**
   * Loads the modeling window on the first request for a project.
   * @returns {Promise<Object>} Loaded native window.
   */
  async getSimulateWindow() {
    const current = this.application.win_simulate;
    const win = current && !current.isDestroyed() ? current : this._createNativeFeatureWindow('simulate');
    return win.simulate_ready;
  }

  /**
   * Waits for the current Simulate window's answer to a close request.
   * @param {BrowserWindow} win Simulate window.
   * @returns {Promise<boolean>} Whether the window may close.
   */
  confirmSimulateClose(win) {
    if(!this.application._liveContents(win)) return Promise.resolve(true);
    win.simulate_close_confirmation ??= this.application._waitForWindowConfirmation(win, async (contents, isCurrent) => {
      await win.simulate_ready;
      return !isCurrent() || contents.executeJavaScript('win_simulate.confirmProjectClose()');
    }).finally(() => {
      win.simulate_close_confirmation = null;
    });
    return win.simulate_close_confirmation;
  }

  /**
   * Creates the PTY-backed system Terminal window.
   * @param {Object} [params]
   * @returns {Object}
   */
  createTerminalWindow(params = {}) {
    var obj = this;
    var id = ++this.application.terminal_window_id;
    var name = typeof params.name === 'string' && params.name.trim().length ?
      params.name.trim().slice(0, 200) : this.application.currentString(666);
    var terminal_options = params.options && typeof params.options === 'object' ? params.options : {};
    var options = {
      title: name,
      width: 900,
      height: 620,
      minWidth: 520,
      minHeight: 320,
      icon: this.application.app_icon,
      show: false,
      backgroundColor: '#0c0c0c',
      opacity: this.application.win_opacity,
      webPreferences: {
        nodeIntegration: true,
        contextIsolation: false,
        backgroundThrottling: false,
        additionalArguments: [
          '--terminal-window-id=' + id,
          '--terminal-window-options=' + Buffer.from(JSON.stringify({
            name: name,
            shell: terminal_options.shell,
            args: terminal_options.args,
            cwd: terminal_options.cwd,
            env: terminal_options.env
          }), 'utf8').toString('base64')
        ]
      }
    };
    options = this.getWindowBounds('terminalWinBounds', options);
    if(Number.isFinite(options.x)) {
      options.x += (id - 1) % 8 * 24;
    }
    if(Number.isFinite(options.y)) {
      options.y += (id - 1) % 8 * 24;
    }
    var win = new BrowserWindow(options);
    var record = {
      id: id,
      name: name,
      win: win,
      ready: false,
      pending: [],
      pending_size: 0,
      output: new PRDC_JSLAB_ELECTRON_TERMINAL_OUTPUT(),
      running: true,
      exit_code: null,
      signal: null
    };
    this.application.terminal_windows.set(id, record);
    this.bindAttentionReset(win);
    win.setMenu(null);
    if(options.maximize) {
      win.maximize();
    }
    ['resize', 'move', 'maximize', 'unmaximize'].forEach(function(event_name) {
      win.on(event_name, function() {
        obj.saveWindowBounds(win, 'terminalWinBounds');
      });
    });
    const contents = win.webContents;
    contents.on('did-start-navigation', details => {
      if(record.ready && details.isMainFrame && !details.isSameDocument) obj._retireTerminalRenderer(record);
    });
    contents.on('render-process-gone', () => obj._retireTerminalRenderer(record));
    contents.on('did-finish-load', function() {
      if(obj.application.is_app_quitting || obj.application._liveContents(win) !== contents ||
        obj.application.terminal_windows.get(id) !== record) return;
      record.ready = true;
      win.setTitle(record.name);
      win.show();
      win.focus();
      obj.fadeWindowIn(win, 0.1, 10);
      obj._sendTerminalCommand(record, 'set-name', record.name);
      obj._sendTerminalCommand(record, 'focus');
      while(record.pending.length) {
        const entry = record.pending[0];
        if(!obj._sendTerminalCommand(record, entry.action, entry.data)) break;
        if(record.pending[0] === entry) {
          record.pending.shift();
          record.pending_size -= entry.action === 'write' ? Buffer.byteLength(entry.data) : 0;
        }
      }
    });
    if(!this.application.cli_mode) {
      this.application.instance_router.trackWindowActivity(win);
    }
    win.on('closed', () => obj._retireTerminalRenderer(record, true));
    win.loadFile(app_path + '/html/terminal.html');
    return { id: id, name: name };
  }

  /**
   * Delivers a command only to the currently loaded Terminal document.
   * @param {Object} record Native Terminal record.
   * @param {string} action Terminal command.
   * @param {*} data Command argument.
   * @returns {boolean} Whether it was sent.
   */
  _sendTerminalCommand(record, action, data) {
    const app = this.application;
    if(!record.ready || app.is_app_quitting) return false;
    const contents = app._liveContents(record.win);
    if(contents) {
      try {
        contents.send('TerminalWindow', action, data);
        return true;
      } catch(error) {
        if(record.ready && !app.is_app_quitting && app._liveContents(record.win) === contents) throw error;
      }
    }
    this._retireTerminalRenderer(record);
    return false;
  }

  /**
   * Delivers a Terminal event while its sandbox renderer is available.
   * @param {Object} data Terminal output or lifecycle event.
   * @returns {void}
   */
  _sendTerminalEvent(data) {
    const app = this.application;
    if(app.is_app_quitting) return;
    const sandbox = app.win_sandbox;
    const contents = app._liveContents(sandbox);
    if(!contents) return;
    try {
      contents.send('TerminalWindowEvent', data);
    } catch(error) {
      if(!app.is_app_quitting && app.win_sandbox === sandbox && app._liveContents(sandbox) === contents) throw error;
    }
  }

  /**
   * Settles the old shell when its document is replaced, crashes or closes.
   * @param {Object} record Native Terminal record.
   * @param {boolean} [closed=false] Whether the window itself closed.
   * @returns {void}
   */
  _retireTerminalRenderer(record, closed = false) {
    const app = this.application;
    if(app.terminal_windows.get(record.id) !== record) return;
    record.ready = false;
    const was_running = record.running;
    record.running = false;
    if(was_running) record.exit_code = record.signal = null;
    if(closed) {
      record.pending.length = 0;
      record.pending_size = 0;
      app.terminal_windows.delete(record.id);
    }
    if(was_running || closed) {
      const data = { id: record.id, type: was_running ? 'exit' : 'closed', closed,
        exitCode: record.exit_code, signal: record.signal };
      this._sendTerminalEvent(data);
    }
  }

  /**
   * Controls one of the independently owned system Terminal windows.
   * @param {*} action
   * @param {Object} [data]
   * @returns {*}
   */
  controlTerminalWindow(action, data = {}) {
    if(this.application.is_app_quitting) return false;
    if(action === 'create') {
      return this.createTerminalWindow(data);
    }
    if(action === 'list') {
      return Array.from(this.application.terminal_windows.values()).map(function(record) {
        return { id: record.id, name: record.name };
      });
    }
    var id = Number(data.id);
    var record = this.application.terminal_windows.get(id);
    if(!record || record.win.isDestroyed()) {
      return false;
    }
    if(action === 'is-open') {
      return true;
    }
    if(action === 'read') {
      return record.output.read();
    }
    if(action === 'read-new') {
      return record.output.readNew();
    }
    if(action === 'status') {
      return {
        id: record.id,
        name: record.name,
        open: true,
        running: record.running,
        exitCode: record.exit_code,
        signal: record.signal,
        outputLength: record.output.length
      };
    }
    if(action === 'clear-output') {
      record.output.clear();
      return true;
    }
    if(action === 'set-name') {
      var name = String(data.name || '').trim().slice(0, 200);
      if(!name.length) {
        return false;
      }
      record.name = name;
      record.win.setTitle(name);
      this._sendTerminalCommand(record, 'set-name', name);
      return true;
    }
    if(action === 'close') {
      record.win.destroy();
      return true;
    }
    if(action === 'focus') {
      record.win.show();
      record.win.focus();
    }
    if(action === 'hide') {
      record.win.hide();
      return true;
    }
    if(!['write', 'clear', 'restart', 'focus'].includes(action)) {
      return false;
    }
    const value = action === 'write' ? String(data.value ?? '') : undefined;
    if(record.pending.length || !this._sendTerminalCommand(record, action, value)) {
      if(this.application.is_app_quitting || this.application.terminal_windows.get(id) !== record || record.win.isDestroyed()) return false;
      const size = (record.pending_size ?? 0) + (action === 'write' ? Buffer.byteLength(value) : 0);
      if(record.pending.length >= MAX_PENDING_TERMINAL_COMMANDS || size > MAX_PENDING_TERMINAL_INPUT) return false;
      record.pending.push({ action, data: value });
      record.pending_size = size;
    }
    if(action === 'clear') {
      record.output.clear();
    }
    return true;
  }

  /**
   * Show editor window
   * @returns {void}
   */
  showEditor() {
    if(!this.focusFeatureWindow(this.application.win_editor)) {
      return;
    }

    if(config.DEBUG) {
      const devtools = this.application.win_editor.devtools_win;
      if(!devtools || devtools.isDestroyed() || !devtools.isVisible()) {
        this.openDevTools(this.application.win_editor);
      }
    }
  }

  /**
   * Shows and focuses the Assistant window.
   * @returns {boolean}
   */
  showAssistant() {
    if(!this.focusFeatureWindow(this.application.win_assistant)) {
      return false;
    }
    this.application.win_assistant.send('AssistantWindow', 'focus-input');
    return true;
  }

  /**
   * Opens a new Simulate window or loads an explicitly selected project.
   * @param {string} [file_path] Explicit project path.
   * @returns {Promise<boolean>} Whether the Simulate window was shown.
   */
  async showSimulate(file_path) {
    if(this.application.cli_mode) return false;
    if(file_path === undefined) {
      const win = await this.getSimulateWindow();
      return this.focusFeatureWindow(win);
    }
    const project = await this.application.files.resolveSimulateProject(file_path);
    if(!project.success || this.application.is_app_quitting) return false;
    const win = await this.getSimulateWindow();
    const contents = this.application._liveContents(win);
    if(this.application.is_app_quitting || !contents || !this.focusFeatureWindow(win)) return false;
    contents.send('SimulateWindow', 'open-file', project.file);
    return true;
  }

  /**
   * Shows and focuses the system Terminal window.
   * @param {*} name
   * @param {Object} options Options for the operation.
   * @returns {*}
   */
  showTerminal(name, options) {
    if(this.application.cli_mode) {
      return false;
    }
    return this.createTerminalWindow({ name: name, options: options });
  }

  /**
   * Get window bounds
   * @param {string} store_key - key used for storage.
   * @param {object} options - options for window.
   * @returns {object} window bounds.
   */
  getWindowBounds(store_key, options) {
    var stored_options = this.application.store.get(store_key);
    if(stored_options) {
      var bounds = stored_options.bounds;
      var area = screen.getDisplayMatching(bounds).workArea;
      options.maximize = stored_options.maximize;
      if(
        bounds.x >= area.x &&
        bounds.y >= area.y &&
        bounds.x + bounds.width <= area.x + area.width &&
        bounds.y + bounds.height <= area.y + area.height
      ) {
        options.x = bounds.x;
        options.y = bounds.y;
      }
      if(bounds.width <= area.width || bounds.height <= area.height) {
        options.width = bounds.width;
        options.height = bounds.height;
      }
    }

    return options;
  }

  /**
   * Save window bounds
   * @param {BrowserWindow} win - browser window.
   * @param {string} store_key - key used for storage.
   * @returns {void}
   */
  saveWindowBounds(win, store_key) {
    if(!win || win.isDestroyed()) return;
    var obj = this;
    const options = { bounds: win.getNormalBounds(), maximize: win.isMaximized() };
    if(this.application.debounce_save_win_bounds[store_key]) {
      clearTimeout(this.application.debounce_save_win_bounds[store_key]);
    }
    this.application.debounce_save_win_bounds[store_key] = setTimeout(function() {
      obj.application.debounce_save_win_bounds[store_key] = undefined;
      obj.application.store.set(store_key, options);
    }, this.application.debounce_save_win_time);
  }

  /**
   * Configures session-wide handlers for certificate verification, permission checks,
   * device permission handling, and USB protected classes handling. These handlers ensure
   * the application's security and user privacy.
   * @returns {void}
   */
  setHandlers() {
    this.application.win_main.webContents.session.setCertificateVerifyProc(function(request, callback) {
      callback(0);
    });

    this.application.win_main.webContents.session.setPermissionCheckHandler(function() {
      return true;
    });

    this.application.win_main.webContents.session.setDevicePermissionHandler(function() {
      return true;
    });

    this.application.win_main.webContents.session.setUSBProtectedClassesHandler(function() {
      return [];
    });
  }

  /**
   * Clears any active taskbar attention flash when a tracked window regains focus.
   * @param {BrowserWindow} win - Window that should clear the flash on focus.
   * @returns {void}
   */
  bindAttentionReset(win) {
    if(win && typeof win.on === 'function') {
      win.on('focus', this.clearAttentionFlash.bind(this));
    }
  }

  /**
   * Returns all currently tracked application windows.
   * @returns {BrowserWindow[]} Active application windows.
   */
  getAppWindows() {
    var sub_windows = Object.values(this.application.sandbox_sub_wins || {});
    var terminal_windows = Array.from((this.application.terminal_windows || new Map()).values()).map(function(record) {
      return record.win;
    });
    return [this.application.win_main, this.application.win_editor, this.application.win_assistant, this.application.win_simulate, this.application.win_sandbox]
      .concat(terminal_windows, sub_windows)
      .filter(function(win) {
        return win && typeof win.isDestroyed === 'function' && !win.isDestroyed();
      });
  }

  /**
   * Reports whether any visible application window currently has focus.
   * @returns {boolean} True when any application window is focused.
   */
  isAnyAppWindowFocused() {
    return this.getAppWindows().some(function(win) {
      return typeof win.isFocused === 'function' && win.isFocused();
    });
  }

  /**
   * Starts flashing the main taskbar button on Windows to indicate script completion.
   * @returns {boolean} True when flashing was started.
   */
  requestScriptFinishedAttention() {
    if(process.platform !== 'win32' || this.isAnyAppWindowFocused()) {
      return false;
    }
    if(!this.application.win_main ||
        typeof this.application.win_main.isDestroyed !== 'function' ||
        this.application.win_main.isDestroyed() ||
        typeof this.application.win_main.flashFrame !== 'function') {
      return false;
    }
    this.application.attention_flash_active = true;
    this.application.win_main.flashFrame(true);
    return true;
  }

  /**
   * Stops any active taskbar attention flash.
   * @returns {boolean} True when flashing was cleared.
   */
  clearAttentionFlash() {
    if(!this.application.attention_flash_active) {
      return false;
    }
    this.application.attention_flash_active = false;
    if(this.application.win_main &&
        typeof this.application.win_main.isDestroyed === 'function' &&
        !this.application.win_main.isDestroyed() &&
        typeof this.application.win_main.flashFrame === 'function') {
      this.application.win_main.flashFrame(false);
    }
    return true;
  }

  /**
   * Opens the Developer Tools for the specified Electron BrowserWindow in a detached window.
   * @param {BrowserWindow} win - The Electron `BrowserWindow` instance for which to open the Developer Tools.
   * @returns {void}
   */
  openDevTools(win) {
    const app = this.application;
    const contents = app._liveContents(win);
    const isCurrent = () => !app.is_app_quitting && app._liveContents(win) === contents;
    if(!contents || !isCurrent()) return;
    if(contents.isDevToolsOpened()) {
      contents.closeDevTools();
      if(!isCurrent()) return;
    }
    const controller = app.debugger;
    if(win === app.win_sandbox && controller) {
      if(controller.state !== 'idle' && controller.state !== 'unavailable') {
        app._liveContents(app.win_main)?.send('MainWindow', 'warn', 'Stop execution before opening sandbox DevTools.');
        return;
      }
      const isCurrentSandbox = () => isCurrent() && app.win_sandbox === win && app.debugger === controller;
      contents.once('devtools-closed', () => {
        if(!isCurrentSandbox()) return;
        controller.ready = controller.attach();
        controller.ready.catch(error => {
          if(isCurrentSandbox()) console.error('[debugger] ' + error.message);
        });
      });
    }
    contents.once('devtools-opened', () => {
      if(!isCurrent()) return;
      const tools = contents.devToolsWebContents;
      if(tools && !tools.isDestroyed()) tools.focus();
    });
    contents.openDevTools({mode: 'undocked'});
  }

  /**
   * Gradually increases the opacity of a given window until it is fully opaque.
   * @param {BrowserWindow} win - The browser window to fade in.
   * @param {number} step - The incremental step of opacity change. Default is 0.1.
   * @param {number} dt - The time interval in milliseconds between opacity changes. Default is 10.
   * @returns {number} The interval identifier for the fade-in operation.
   */
  fadeWindowIn(win, step = 0.1, dt = 10) {
    if(win && !win.isDestroyed()) {
      // Get the opacity of the window.
      var opacity = win.getOpacity();
      var interval = [];

      if(opacity != 1) {
        // Increase the opacity of the window by `step` every `dt` ms
        interval = setInterval(function() {
          if(win.isDestroyed()) {
            clearInterval(interval);
            return;
          }
          // Stop fading if window's opacity is 1 or greater.
          if(opacity >= 1) {
            clearInterval(interval);
            opacity = 1;
          }
          win.setOpacity(opacity);
          opacity += step;
        }, dt);
      }

      // Return the interval. Useful if we want to stop fading at will.
      return interval;
    }
    return false;
  }

  /**
   * Gradually decreases the opacity of a given window until it is fully transparent.
   * @param {BrowserWindow} win - The browser window to fade out.
   * @param {number} step - The decremental step of opacity change. Default is 0.1.
   * @param {number} dt - The time interval in milliseconds between opacity changes. Default is 10.
   * @returns {number} The interval identifier for the fade-out operation.
   */
  fadeWindowOut(win, step = 0.1, dt = 10) {
    if(win && !win.isDestroyed()) {
      // Get the opacity of the window.
      var opacity = win.getOpacity();
      var interval = [];

      if(opacity != 0) {
        // Reduce the opacity of the window by `step` every `dt` ms
        interval = setInterval(function() {
          if(win.isDestroyed()) {
            clearInterval(interval);
            return;
          }
          // Stop fading if window's opacity is 0 or lesser.
          if(opacity <= 0) {
            clearInterval(interval);
            opacity = 0;
          }
          win.setOpacity(opacity);
          opacity -= step;
        }, dt);
      }

      // Return the interval. Useful if we want to stop fading at will.
      return interval;
    }
    return false;
  }

  /**
 * Creates a native surface using common feature metadata and Electron services.
 * @param {*} feature
 * @returns {*}
 */
  _createNativeFeatureWindow(feature) {
    const definition = this.getFeatureDefinition(feature);
    let options = {
      title: definition.title, width: definition.width, height: definition.height,
      minWidth: definition.minWidth, minHeight: definition.minHeight,
      icon: this.application.app_icon, show: false, backgroundColor: '#ffffff',
      opacity: this.application.win_opacity,
      webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false }
    };
    if(feature !== 'assistant') {
      options.frame = false;
    }
    if(feature === 'editor') {
      delete options.width;
      delete options.height;
      options.webPreferences.nodeIntegrationInWorker = true;
    }
    options = this.getWindowBounds(definition.bounds_key, options);
    const win = new BrowserWindow(options);
    this.application['win_' + feature] = win;
    this.bindAttentionReset(win);
    win.setMenu(null);
    const loading = win.loadFile(app_path + '/html/' + definition.file);
    if(feature === 'simulate') {
      win.simulate_ready = loading.then(() => win, error => {
        if(win.isDestroyed()) return win;
        win.destroy();
        throw error;
      });
      win.on('close', event => {
        if(win.simulate_close_approved || this.application.is_app_quitting) return;
        event.preventDefault();
        void this.confirmSimulateClose(win).then(approved => {
          if(approved && !win.isDestroyed()) {
            win.simulate_close_approved = true;
            win.close();
          }
        }).catch(console.error);
      });
    }
    if(options.maximize) {
      win.maximize();
    }
    for(const event of ['resize', 'move', 'maximize', 'unmaximize']) {
      win.on(event, () => this.saveWindowBounds(win, definition.bounds_key));
    }
    if(!this.application.cli_mode) {
      this.application.instance_router.trackWindowActivity(win);
    }
    if(feature === 'assistant') {
      win.on('close', event => {
        if(!this.application.is_app_quitting) {
          event.preventDefault();
          win.hide();
        }
      });
    }
    return win;
  }

  /**
 * Checks whether Electron has destroyed a feature's native window.
 * @param {*} win
 * @returns {*}
 */
  _isWindowClosed(win) {
    return win.isDestroyed();
  }

  /**
 * Shows and focuses a native window with the desktop fade behavior.
 * @param {*} win
 * @returns {void}
 */
  _showWindowSurface(win) {
    if(win === this.application.win_editor) {
      clearInterval(this.editor_hide_fade);
      clearTimeout(this.editor_hide_timer);
    }
    if(win.isMinimized()) {
      win.restore();
    }
    win.show();
    win.focus();
    this.fadeWindowIn(win, 0.1, 10);
  }
}

exports.PRDC_JSLAB_ELECTRON_WINDOW_MANAGER = PRDC_JSLAB_ELECTRON_WINDOW_MANAGER;
