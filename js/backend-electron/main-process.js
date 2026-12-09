/**
 * @file JSLAB Electron main services
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_ELECTRON_FILES } = require('./files');
const { PRDC_JSLAB_ELECTRON_WINDOW_MANAGER } = require('./window-manager');
const { PRDC_JSLAB_ELECTRON_SANDBOX_HOST } = require('./sandbox-host');

const { app, BrowserWindow, ipcMain, dialog, powerSaveBlocker, shell, Menu, MenuItem, desktopCapturer, clipboard } = require('electron');

const contextMenu = require('electron-context-menu');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PRDC_JSLAB_ELECTRON_STORAGE: Store } = require('./storage');

const { PRDC_APP_LOGGER } = require('../../lib/PRDC_APP_LOGGER/PRDC_APP_LOGGER');

const { PRDC_JSLAB_PTY } = require('./pty.js');
const { PRDC_JSLAB_INSTANCE_ROUTER } = require('./instance-router');
const { PRDC_JSLAB_DEBUGGER_DISPATCHER } = require("../other-shared/debugger-dispatcher");
const { PRDC_JSLAB_LANGUAGE } = require('../other-shared/language');
const { PRDC_JSLAB_ASSISTANT } = require('../windows/assistant');
const { PRDC_JSLAB_AUTOMATION } = require('./automation');

/**
 * Class for Electron main-process services and desktop windows.
 */
class PRDC_JSLAB_ELECTRON_MAIN_PROCESS {

  /**
   * Initializes process configuration and starts the Electron application.
   * @returns {PRDC_JSLAB_ELECTRON_MAIN_PROCESS} Application services.
   */
  static start() {
    require('./latex-assets').PRDC_JSLAB_ELECTRON_LATEX_ASSETS.register();
    global.app_path = app.getAppPath().replace(/\\js\\?$/, '');
    global.process_arguments = process.argv.slice();
    require('../other-shared/init-config');
    if(config.TEST) {
      const { PRDC_JSLAB_DEV_APP_TEST_RUNNER } = require('../dev/run-app-tests');
      new PRDC_JSLAB_DEV_APP_TEST_RUNNER(app, ipcMain, app_path, process_arguments).start();
    }
    return new this();
  }

  /**
   * Creates native services and registers the application lifecycle handlers.
   */
  constructor() {
    const store = new Store();

    var obj = this;

    this.store = store;
    this.assistant = new PRDC_JSLAB_ASSISTANT({ storage: store, host: this });
    this.runtime = new PRDC_JSLAB_ELECTRON_SANDBOX_HOST(this);
    this.windows = new PRDC_JSLAB_ELECTRON_WINDOW_MANAGER(this);
    this.files = new PRDC_JSLAB_ELECTRON_FILES(this);
    this.language = new PRDC_JSLAB_LANGUAGE(this.store, {}, { langs: config.langs });
    this.debounce_save_win_time = config.WIN_SAVE_DEBOUNCE_TIME;
    this.debounce_save_win_bounds = [];

    this.heartbeat_interval;
    this.win_main;
    this.win_editor;
    this.win_assistant;
    this.win_simulate;
    this.terminal_windows = new Map();
    this.terminal_window_id = 0;
    this.win_sandbox;
    this.win_opacity = 0;
    this.editor_close_ready = false;
    this.attention_flash_active = false;
    this.pending_open_scripts = [];
    this.instance_router = new PRDC_JSLAB_INSTANCE_ROUTER({
      on_open_scripts: function(script_paths) {
        obj.files.openScriptsInEditor(script_paths);
        const project = script_paths.find(file => obj.files.isSimulateProjectPath(file));
        if(project) void obj.windows.showSimulate(project).catch(console.error);
      },
      is_script_path: function(script_path) {
        return obj.files.isJslScriptPath(script_path) || obj.files.isSimulateProjectPath(script_path);
      }
    });
    this.startup_file_paths = this.instance_router.getStartupScriptPaths(process.argv)
      .map(file => this.files.isSimulateProjectPath(file) ? path.resolve(file) : file);
    this.cli_mode = process.argv.includes('--cli-runtime');
    this.automation_external = process.argv.includes('--mcp') || this.cli_mode;
    this.automation = new PRDC_JSLAB_AUTOMATION(this);
    this.automation_version = app.getVersion();
    this.simulate = null;

    this.app_icon = app_path + '/icons/icon.ico'; // png to ico https://icoconvert.com/
    this.is_app_quitting = false;
    this.known_paths = ['home', 'appData', 'userDat', 'sessionData',
      'temp', 'exe', 'module', 'desktop', 'documents', 'downloads',
      'music', 'pictures', 'videos', 'recent', 'logs', 'crashDumps'];

    if(os.platform() == 'linux') {
      this.app_icon = app_path + '/icons/icon.png';
    }

    this.pty = new PRDC_JSLAB_PTY();

    // Create folder for app
    this.app_folder = this.cli_mode ? app.getPath('userData') : app.getPath('documents') + '\\' + app.getName();
    if(!fs.existsSync(this.app_folder)) {
      fs.mkdirSync(this.app_folder);
    }

    // Start log
    this.log_file = config.TEST
      ? path.join(app.getPath('temp'), app.getName() + '-test-' + process.pid + '.log')
      : this.app_folder + '\\' + app.getName() + '.log';
    this.app_logger = new PRDC_APP_LOGGER(this.log_file);

    if(config.REPORT_CRASH) {
      const Bugsnag = require('@bugsnag/electron');
      Bugsnag.start({ apiKey: config.BUGSNAG_API_KEY });
    }

    // Context menu
    contextMenu({
      append: function(default_actions, p, win) {
        return [
          new MenuItem({
            label: obj.currentString(320),
            click: function() {
              obj._liveContents(win)?.send('EditorWindow', 'toggle-comment');
            },
            visible: p.formControlType == 'text-area' &&
              p.pageURL.endsWith('/editor.html')
          }),
          new MenuItem({
            label: obj.currentString(321),
            click: function() {
              obj._liveContents(win)?.send('PresentationEditorWindow', 'go-to-code');
            },
            visible: p.pageURL.endsWith('/presentation-editor.html') &&
              p.frameURL != p.pageURL
          }),
          new MenuItem({
            label: obj.currentString(322),
            click: function() {
              obj._liveContents(win)?.send('PresentationEditorWindow', 'go-to-slide');
            },
            visible: p.formControlType == 'text-area' &&
              p.titleText == 'html' &&
              p.pageURL.endsWith('/presentation-editor.html')
          }),
          new MenuItem({
            label: obj.currentString(536),
            click: function() {
              obj._liveContents(win)?.send('PresentationEditorWindow', 'insert-slide-after',
                { source: 'code' });
            },
            visible: p.formControlType == 'text-area' &&
              p.titleText == 'html' &&
              p.pageURL.endsWith('/presentation-editor.html')
          }),
          new MenuItem({
            label: obj.currentString(537),
            click: function() {
              obj._liveContents(win)?.send('PresentationEditorWindow', 'duplicate-slide',
                { source: 'code' });
            },
            visible: p.formControlType == 'text-area' &&
              p.titleText == 'html' &&
              p.pageURL.endsWith('/presentation-editor.html')
          }),
          new MenuItem({
            label: obj.currentString(387),
            click: function() {
              obj._liveContents(win)?.send('PresentationEditorWindow', 'delete-slide',
                { source: 'code' });
            },
            visible: p.formControlType == 'text-area' &&
              p.titleText == 'html' &&
              p.pageURL.endsWith('/presentation-editor.html')
          }),
          new MenuItem({
            role: 'selectAll',
            label: obj.currentString(323),
            visible: p.editFlags.canSelectAll
          }),
          new MenuItem({
            role: 'delete',
            label: obj.currentString(387),
            visible: p.editFlags.canDelete
          })
        ];
      },
      showLookUpSelection: false,
      showSearchWithGoogle: false,
      showCopyImage: false,
      showInspectElement: false
    });

    // Comand line switches
    app.commandLine.appendSwitch('disable-renderer-backgrounding');
    app.commandLine.appendSwitch('disable-background-timer-throttling');
    app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
    app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer,SharedArrayBufferOnDesktop');
    app.commandLine.appendSwitch("disable-http-cache");
    app.commandLine.appendSwitch('enable-gpu-rasterization');
    app.commandLine.appendSwitch('enable-zero-copy');
    app.commandLine.appendSwitch('ignore-gpu-blocklist');
    app.commandLine.appendSwitch('max-active-webgl-contexts', config.MAX_ACTIVE_WEBGL_CONTEXTS);

    // Prevent sleep
    powerSaveBlocker.start('prevent-app-suspension');

    // This method will be called when Electron has finished
    // initialization and is ready to create browser windows.
    // Some APIs can only be used after this event occurs.
    app.whenReady().then(async function() {
      if(!obj.cli_mode && obj.startup_file_paths.length > 0) {
        var forwarded = await obj.instance_router.forwardScriptsToLastActive(
          obj.startup_file_paths
        );
        if(forwarded) {
          app.quit();
          return;
        }
      }
      obj.windows.createWindows();
      if(!obj.cli_mode) {
        const project = obj.startup_file_paths.find(file => obj.files.isSimulateProjectPath(file));
        if(project) void obj.windows.showSimulate(path.resolve(project)).catch(console.error);
      }

      app.on('activate', function() {
        // On macOS it's common to re-create a window in the app when the
        // dock icon is clicked and there are no other windows open.
        if(BrowserWindow.getAllWindows().length === 0) {
          obj.windows.createWindows();
        }
      });
    });

    app.on('before-quit', function(event) {
      const main = obj._liveContents(obj.win_main);
      if(!obj.cli_mode && main && !obj.app_shutdown_finished) {
        event.preventDefault();
        if(!obj.app_close_pending && !obj.app_shutdown) {
          void main.executeJavaScript('win_main.close();').catch(console.error);
        }
        return;
      }
      obj.is_app_quitting = true;
      obj.instance_router.stop();
      if(obj.assistant) {
        obj.assistant.cancel();
      }
      if(obj.automation) {
        obj.automation.stop();
      }
    });
    if(this.cli_mode) {
      var parent_arg = process.argv.find(function(arg) {
        return arg.startsWith('--cli-parent-pid=');
      });
      var parent_pid = Number(parent_arg && parent_arg.split('=')[1]);
      if(!Number.isInteger(parent_pid) || parent_pid <= 0) {
        throw new Error('CLI runtime requires an owning process.');
      }
      this.cli_parent_timer = setInterval(function() {
        try {
          process.kill(parent_pid, 0);
        } catch(err) {
          obj.closeCLI();
        }
      }, 1000);
      this.cli_parent_timer.unref();
    }

    // Quit when all windows are closed, except on macOS. There, it's common
    // for applications and their menu bar to stay active until the user quits
    // explicitly with Cmd + Q.
    app.on('window-all-closed', function() {
      if(process.platform !== 'darwin') {
        app.quit();
      }
    });
    app.allowRendererProcessReuse = false;
  }

  /**
   * Closes the runtime owned by a terminal session.
   * @returns {void}
   */
  closeCLI() {
    if(!this.cli_mode) {
      return;
    }
    clearInterval(this.cli_parent_timer);
    if(!this.app_shutdown) {
      void this._stopApplicationWork().then(() => app.exit(0), error => {
        console.error(error);
        app.exit(0);
      });
    }
  }

  /**
   * Handle IPC messages
   * @returns {void}
   */
  handleMessages() {
    this.files.bindFileRequests();
    var obj = this;

    this._bindConsoleRequests();

    ipcMain.handle('JSLAB_LIVE_SECTION', async (event, request) => {
      const owner = obj._liveContents(obj.win_editor);
      if(!owner || event.sender !== owner || event.senderFrame !== owner.mainFrame ||
          obj.is_app_quitting) return { success: false };
      if(request?.release === true && typeof request.id === 'string') {
        obj._liveContents(obj.win_sandbox)?.send('SandboxWindow', 'release-live-section', request.id);
        return { success: true };
      }
      if(typeof request?.code !== 'string' || typeof request.filename !== 'string') return { success: false };
      try {
        const job = obj.automation.dispatch('run_live_section', request, true);
        while(job.status === 'running') {
          await new Promise(resolve => setTimeout(resolve, 25));
        }
        return job.result;
      } catch(error) {
        return { success: false, error: error.message };
      }
    });

    const getDesktopSources = () => desktopCapturer.getSources({ types: ['screen', 'window'] });
    ipcMain.handle('get-desktop-sources', getDesktopSources);
    ipcMain.on('get-desktop-sources', async function(e) {
      const sender = e.sender;
      try {
        const sources = await getDesktopSources();
        if(!sender.isDestroyed()) e.returnValue = sources;
      } catch(error) {
        if(sender.isDestroyed()) return;
        e.returnValue = false;
        console.error(error);
      }
    });

    ipcMain.handle('JSLAB_LATEX_SCRIPT', async function(event, action, file, main) {
      const sender = event.sender;
      if(sender !== obj._liveContents(obj.win_sandbox) || event.senderFrame !== sender.mainFrame) return false;
      if(action === 'cancel-compile') {
        const request = obj.workspace_latex_builds?.get(file);
        if(!request || request.owner !== sender) return false;
        request.controller.abort();
        await request.build;
        return true;
      }
      if(obj.is_app_quitting) return false;
      if(action === 'edit' && file == null && !obj.cli_mode) {
        obj.windows.showLatex();
        return true;
      }
      if(typeof file !== 'string' || !path.isAbsolute(file)) return false;
      if(action === 'compile') return obj._compileWorkspaceLatex(sender, file, main);
      const stat = await fs.promises.stat(file).catch(() => null);
      if(obj.is_app_quitting || sender !== obj._liveContents(obj.win_sandbox)) return false;
      const source = stat?.isFile() && /\.tex$/i.test(file);
      if(action === 'edit' && !obj.cli_mode && (stat?.isDirectory() || source)) {
        if(main !== undefined && (!stat.isDirectory() || typeof main !== 'string' || !/\.tex$/i.test(main))) return false;
        obj.windows.showLatex(file, main);
        return true;
      }
      return false;
    });

    ipcMain.handle('JSLAB_CLIPBOARD_WRITE', async (event, text) => {
      const owner = event.sender;
      if(owner !== obj._liveContents(obj.win_sandbox) || event.senderFrame !== owner.mainFrame || typeof text !== 'string') {
        throw new Error(/* lang-fixed */ 'Invalid workspace clipboard request.');
      }
      try {
        await clipboard.writeText(text);
        return { success: true };
      } catch(error) {
        return { success: false, error: String(error?.message || error) };
      }
    });

    ipcMain.on('JSLAB_WINDOW_CLIPBOARD', (event, action, text) => {
      const owner = event.sender;
      const valid_window = owner === obj._liveContents(obj.win_editor) ||
        [...obj.terminal_windows.values()].some(record => owner === obj._liveContents(record.win));
      if(obj.is_app_quitting || !valid_window || event.senderFrame !== owner.mainFrame ||
          (action !== 'read' && !(action === 'write' && typeof text === 'string'))) {
        event.returnValue = { error: /* lang-fixed */ 'Invalid window clipboard request.' };
        return;
      }
      try {
        event.returnValue = { value: action === 'read' ? clipboard.readText() : clipboard.writeText(text) };
      } catch(error) {
        event.returnValue = { error: String(error?.message || error) };
      }
    });

    ipcMain.handle('JSLAB_BLUETOOTH', async (event, action, request) => {
      const owner = event.sender;
      if(owner !== obj._liveContents(obj.win_sandbox) || event.senderFrame !== owner.mainFrame) {
        throw new Error(/* lang-fixed */ 'Bluetooth is only available to the desktop workspace.');
      }
      if(action === 'cancel') return obj.runtime.cancelBluetooth(owner, request?.key);
      if(action !== 'request' || obj.is_app_quitting) throw new Error(/* lang-fixed */ 'Invalid Bluetooth request.');
      return obj.runtime.requestBluetooth(owner, request);
    });

    const mail_requests = new Map();
    ipcMain.handle('JSLAB_SMTP', async (event, action, id, request) => {
      const owner = event.sender;
      if(owner !== obj._liveContents(obj.win_sandbox) || event.senderFrame !== owner.mainFrame ||
          typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) {
        throw new Error(obj.currentString(798));
      }
      if(action === 'cancel') {
        const pending = mail_requests.get(id);
        if(pending?.owner === owner) pending.controller.abort();
        return;
      }
      if(action !== 'send' || obj.is_app_quitting || mail_requests.has(id)) {
        throw new Error(obj.currentString(798));
      }
      const controller = new AbortController();
      const unwatch = obj._watchRendererRetirement(owner, () => controller.abort());
      mail_requests.set(id, { owner, controller });
      try {
        const { PRDC_JSLAB_ELECTRON_MAIL } = require('./mail');
        return await PRDC_JSLAB_ELECTRON_MAIL.send(request, obj.store, number => obj.currentString(number),
          controller.signal);
      } catch(error) {
        if(controller.signal.aborted && (error?.name === 'AbortError' || error?.code === 'EABORT')) {
          return { canceled: true };
        }
        throw error;
      } finally {
        mail_requests.delete(id);
        unwatch();
      }
    });

    ipcMain.handle('JSLAB_ASSISTANT_SETTINGS_GET', function() {
      return obj.assistant.request('JSLAB_ASSISTANT_SETTINGS_GET');
    });
    ipcMain.handle('JSLAB_MCP_SHARING', async (event, enable) => {
      if(event.sender !== obj._liveContents(obj.win_main) || event.senderFrame !== event.sender.mainFrame) {
        throw new Error('Expected the main window.');
      }
      if(obj.is_app_quitting || obj.cli_mode) return false;
      if(enable === true) {
        await obj.automation.start();
        if(obj.automation.server?.listening) obj.automation_external = true;
      } else if(enable === false) {
        obj.automation_external = false;
        obj.automation.stopSharing();
      } else {
        await obj.automation.starting?.catch(() => {});
      }
      return obj.automation_external && !!obj.automation.server?.listening;
    });
    ipcMain.handle('JSLAB_ASSISTANT_SETTINGS_SET', function(event, settings) {
      if(event.sender !== obj._liveContents(obj.win_main)) {
        throw new Error('Expected the main window.');
      }
      return obj.assistant.request('JSLAB_ASSISTANT_SETTINGS_SET', settings);
    });
    ipcMain.handle('JSLAB_ASSISTANT_CHAT', async function(event, message) {
      if(event.sender !== obj.win_assistant.webContents) {
        throw new Error('Expected the Assistant window.');
      }
      return obj.assistant.request('JSLAB_ASSISTANT_CHAT', message);
    });
    ipcMain.on('JSLAB_ASSISTANT_CANCEL', function(event) {
      if(event.sender === obj.win_assistant.webContents) {
        obj.assistant.request('JSLAB_ASSISTANT_CANCEL');
      }
    });
    ipcMain.on('JSLAB_ASSISTANT_RESET', function(event) {
      if(event.sender === obj.win_assistant.webContents) {
        obj.assistant.request('JSLAB_ASSISTANT_RESET');
      }
    });

    ipcMain.handle('JSLAB_SIMULATE_PARSE', function(event, source) {
      if(event.sender !== obj.win_simulate?.webContents) {
        throw new Error('Expected the Simulate window.');
      }
      return obj._getSimulateProject().parse(source);
    });
    ipcMain.handle('JSLAB_SIMULATE_OPEN', async function(event, file_path) {
      if(event.sender !== obj.win_simulate?.webContents) {
        throw new Error('Expected the Simulate window.');
      }
      return obj._getSimulateProject().openFile(file_path);
    });
    ipcMain.handle('JSLAB_SIMULATE_SAVE', async function(event, request) {
      if(event.sender !== obj.win_simulate?.webContents) {
        throw new Error('Expected the Simulate window.');
      }
      return obj._getSimulateProject().saveFile(request);
    });
    const simulate_workspace_pending = new Map();
    let simulate_workspace_id = 0;
    const requestSimulateWorkspace = (event, action, data, timeout) => {
      const sender = obj._liveContents(obj.win_simulate);
      if(!sender || event.sender !== sender) {
        throw new Error('Expected the Simulate window.');
      }
      const contents = obj._liveContents(obj.win_sandbox);
      if(!contents) {
        throw new Error(obj.currentString(778));
      }
      const id = ++simulate_workspace_id;
      const owners = new Set([sender, contents]);
      return new Promise((resolve, reject) => {
        const release = () => {
          clearTimeout(timer);
          for(const releaseOwner of release_owners) releaseOwner();
          simulate_workspace_pending.delete(id);
        };
        const finish = response => {
          release();
          resolve(response);
        };
        const retire = (message, callerClosed = false) => {
          if(!simulate_workspace_pending.has(id)) return;
          const cancelled = callerClosed && action === 'simulate-animation';
          finish(cancelled ? { success: true, value: false } : { success: false, error: obj.currentString(message) });
          if(action === 'simulate-animation' && obj._liveContents(obj.win_sandbox) === contents) {
            try { contents.send('SandboxWindow', 'simulate-animation-cancel', { id }); } catch {}
          }
        };
        const timer = setTimeout(() => retire(779), timeout);
        const release_owners = Array.from(owners, owner => obj._watchRendererRetirement(owner, () => retire(778, owner === sender)));
        simulate_workspace_pending.set(id, { contents, finish });
        try {
          contents.send('SandboxWindow', action, { id, ...data });
        } catch(error) {
          const callerClosed = obj._liveContents(obj.win_simulate) !== sender;
          if(callerClosed || obj._liveContents(obj.win_sandbox) !== contents) {
            retire(778, callerClosed);
          } else {
            release();
            reject(error);
          }
        }
      });
    };

    ipcMain.handle('JSLAB_SIMULATE_RESOLVE', (event, request) => {
      const expression = typeof request === 'string' ? request : request?.expression;
      return requestSimulateWorkspace(event, 'simulate-resolve', { expression: String(expression || ''), request_id: request?.request_id }, 10000);
    });
    for(const [channel, action] of [
      ['JSLAB_SIMULATE_RESULT', 'simulate-result'],
      ['JSLAB_SIMULATE_ANIMATION', 'simulate-animation']
    ]) {
      ipcMain.handle(channel, async (event, data) => {
        const response = await requestSimulateWorkspace(event, action, { data }, 60000);
        if(!response.success) throw new Error(response.error);
        return response.value;
      });
    }
    ipcMain.on('JSLAB_SIMULATE_WORKSPACE_RESULT', (event, response) => {
      const pending = simulate_workspace_pending.get(response?.id);
      if(pending && event.sender === pending.contents) {
        pending.finish(response);
      }
    });
    obj.simulate_automation_pending = new Map();
    obj.simulate_automation_id = 0;
    let simulate_requests;
    ipcMain.handle('JSLAB_SIMULATE_AUTOMATION', async function(event, request) {
      const sender = obj._liveContents(obj.win_sandbox);
      if(!sender || event.sender !== sender) {
        throw new Error('Expected the JSLAB sandbox.');
      }
      if(!simulate_requests) {
        const { PRDC_JSLAB_SIMULATE_AUTOMATION } = require('../simulate/automation');
        simulate_requests = new PRDC_JSLAB_SIMULATE_AUTOMATION();
      }
      const unavailable = () => ({ success: false, error: obj.currentString(675) });
      return simulate_requests.run(request?.request_id, sender, async operation => {
        const active = () => !operation.cancelled && !obj.is_app_quitting &&
          obj._liveContents(obj.win_sandbox) === sender;
        const current = obj.win_simulate;
        const project = await obj.files.resolveSimulateProject(request?.filepath,
          { allow_modelica: true, reuse: Boolean(current && !current.isDestroyed()) });
        if(!active()) return unavailable();
        if(!project.success) return project;
        const win = await obj.windows.getSimulateWindow();
        const contents = obj._liveContents(win);
        if(!active() || !contents || !obj.windows.focusFeatureWindow(win)) return unavailable();
        const id = ++obj.simulate_automation_id;
        return new Promise((resolve, reject) => {
          const finish = (response, error) => {
            if(!obj.simulate_automation_pending.delete(id)) return;
            win.removeListener('closed', closed);
            release_simulate();
            release_sandbox();
            operation.stop = undefined;
            if(error) reject(error);
            else resolve(response);
          };
          const closed = () => finish(unavailable());
          const cancelInRenderer = () => {
            if(obj._liveContents(obj.win_simulate) !== contents) return false;
            try {
              contents.send('SimulateWindow', 'automation-cancel', { id });
              return true;
            } catch {
              return false;
            }
          };
          const release_simulate = obj._watchRendererRetirement(contents, closed);
          const release_sandbox = obj._watchRendererRetirement(sender, () => {
            cancelInRenderer();
            closed();
          });
          win.once('closed', closed);
          obj.simulate_automation_pending.set(id, { contents, finish });
          operation.stop = () => {
            if(!cancelInRenderer()) closed();
          };
          try {
            contents.send('SimulateWindow', 'automation', {
              id, request_id: request?.request_id, filepath: project.file, options: request?.options || {}
            });
          } catch(error) {
            if(!active() || obj._liveContents(obj.win_simulate) !== contents) closed();
            else finish(undefined, error);
          }
        });
      });
    });
    ipcMain.handle('JSLAB_SIMULATE_AUTOMATION_CANCEL', (event, id) =>
      event.sender === obj._liveContents(obj.win_sandbox) && Boolean(simulate_requests?.cancel(id, event.sender)));
    ipcMain.on('JSLAB_SIMULATE_AUTOMATION_RESULT', function(event, response) {
      const pending = response && obj.simulate_automation_pending.get(Number(response.id));
      if(pending && pending.contents === event.sender && obj._liveContents(obj.win_simulate) === event.sender) {
        pending.finish(response);
      }
    });

    ipcMain.on('sync-message', function(e, action, data) {
      var retval;
      switch(action) {
        case 'get-app':
          retval = {'name': app.getName(), 'version': app.getVersion(), 'path': app_path, 'exe_path': app.getPath('exe')};
          break;
        case 'get-app-name':
          retval = app.getName();
          break;
        case 'get-app-path':
          retval = app_path;
          break;
        case 'get-app-version':
          retval = app.getVersion();
          break;
        case 'get-platform':
          retval = os.platform();
          break;
        case 'get-debug-flag':
          retval = config.DEBUG;
          break;
        case 'get-path':
          if(obj.known_paths.includes(data)) {
            retval = app.getPath(data);
          } else if(data == 'root') {
            retval = app_path;
          } else if(data == 'includes') {
            retval = app_path + '\\includes';
          } else {
            retval = true;
          }
          break;
        case 'get-log-file':
          retval = obj.log_file;
          break;
        case 'is-maximized-win':
          retval = BrowserWindow.fromWebContents(e.sender)?.isMaximized() ?? false;
          break;
        case 'execution-started':
          try {
            obj.debugger.begin(data);
            retval = true;
          } catch(error) {
            retval = { error: error.message };
          }
          break;
        case 'get-process-arguments':
          retval = process.argv;
          break;
        case 'close-sub-window': {
          retval = false;
          if(e.sender !== obj._liveContents(obj.win_sandbox)) break;
          const target = obj.sandbox_sub_wins?.[data];
          if(Object.hasOwn(obj.sandbox_sub_wins || {}, data) && !target.isDestroyed() && !target.forClose) {
            target.close();
            retval = target.isDestroyed() || !!target.forClose;
          } else {
            retval = true;
          }
          break;
        }
        case 'call-sub-win-method': {
          var [id, method, ...args] = data;
          const target = obj.sandbox_sub_wins[id];
          retval = target && !target.forClose && obj._liveContents(target) ? target[method](...args) : false;
          break;
        }
        case 'open-sub-win-devtools': {
          const target = obj.sandbox_sub_wins[data];
          if(target && !target.forClose && obj._liveContents(target)) {
            obj.windows.openDevTools(target);
            retval = true;
          } else {
            retval = false;
          }
          break;
        }
        case 'get-sub-win-source-id': {
          const target = obj.sandbox_sub_wins[data];
          retval = target && !target.forClose && obj._liveContents(target) ? target.getMediaSourceId() : false;
          break;
        }
        case 'reset-app':
          if(e.sender === obj._liveContents(obj.win_sandbox)) void obj._restartApplication();
          break;
        case 'reset-sandbox':
          retval = obj.runtime.requestSandboxReset(e.sender);
          break;
        case 'pty':
          retval = obj.is_app_quitting && data?.action === 'create' ? false : obj.pty.dispatch(e, data);
          break;
        case 'terminal-window':
          retval = obj.windows.controlTerminalWindow(data.action, data.data);
          break;
        default:
          retval = true;
          break;
      }
      e.returnValue = retval;
    });

    ipcMain.on('MainProcess', async function(e, action, data) {
      if(obj.is_app_quitting && action !== 'close-editor' && action !== 'close-log') {
        return;
      }
      switch(action) {
        case 'show-dev-tools':
          // Show DevTools
          obj.windows.openDevTools(BrowserWindow.fromWebContents(e.sender));
          break;
        case 'show-sandbox-dev-tools':
          // Show Sandbox DevTools
          obj.windows.openDevTools(obj.win_sandbox);
          break;
        case 'open-dir':
        case 'open-folder':
        case 'show-dir':
        case 'show-folder':
          shell.openPath(data);
          break;
        case 'show-file-in-folder':
        case 'show-file-in-dir':
          shell.showItemInFolder(data);
          break;
        case 'focus-win':
          obj.windows.focusFeatureWindow(BrowserWindow.fromWebContents(e.sender));
          break;
        case 'fade-in-win':
          obj.windows.fadeWindowIn(BrowserWindow.fromWebContents(e.sender), 0.1, 10);
          break;
        case 'fade-out-win':
          obj.windows.fadeWindowIn(BrowserWindow.fromWebContents(e.sender), 0.1, 10);
          break;
        case 'close-win':
          BrowserWindow.fromWebContents(e.sender)?.close();
          break;
        case 'close-app': {
          if(!await obj._confirmApplicationClose()) {
            const contents = obj._liveContents(obj.win_main);
            if(!obj.is_app_quitting && contents && contents === e.sender) {
              contents.send('MainWindow', 'app-close-canceled');
            }
            break;
          }
          try {
            await obj._stopApplicationWork();
          } catch(error) {
            console.error(error);
          }
          const editor_closes = await Promise.allSettled([
            (async () => obj.windows.latex_window?.close?.())(),
            (async () => obj.runtime.closePresentationEditors())()
          ]);
          for(const close of editor_closes) {
            if(close.status === 'rejected') console.error(close.reason);
          }
          if(obj.win_main !== undefined && !obj.win_main.isDestroyed()) {
            obj.win_main.destroy();
          }
          const editor = obj.win_editor;
          if(editor && !editor.isDestroyed()) {
            const contents = obj._liveContents(editor);
            if(contents) contents.send('EditorWindow', 'close-all');
            else editor.destroy();
          }
          if(obj.win_assistant !== undefined && !obj.win_assistant.isDestroyed()) {
            obj.win_assistant.destroy();
          }
          if(obj.win_simulate !== undefined && !obj.win_simulate.isDestroyed()) {
            obj.win_simulate.close();
          }
          for(const record of obj.terminal_windows.values()) {
            if(!record.win.isDestroyed()) {
              record.win.destroy();
            }
          }
          obj.terminal_windows.clear();
          if(obj.win_sandbox !== undefined && !obj.win_sandbox.isDestroyed()) {
            obj.win_sandbox.destroy();
          }
          break;
        }
        case 'set-fullscreen':
          BrowserWindow.fromWebContents(e.sender).setFullScreen(data);
          break;
        case 'maximize-win':
          BrowserWindow.fromWebContents(e.sender).maximize();
          break;
        case 'restore-win': {
          const win = BrowserWindow.fromWebContents(e.sender);
          if(win.isMinimized()) win.restore();
          else win.unmaximize();
          break;
        }
        case 'minimize-win':
          BrowserWindow.fromWebContents(e.sender).minimize();
          break;
        case 'toggle-maximize-win': {
          var target_win = BrowserWindow.fromWebContents(e.sender);
          if(target_win.isMaximized()) {
            target_win.restore();
          } else {
            target_win.maximize();
          }
          break;
        }
        case 'show-editor':
          // Show editor
          obj.windows.showEditor();
          break;
        case 'show-assistant':
          obj.windows.showAssistant();
          break;
        case 'show-simulate':
          void obj.windows.showSimulate(data).catch(console.error);
          break;
        case 'close-simulate':
          if(e.sender === obj.win_simulate?.webContents) {
            obj.win_simulate.close();
          }
          break;
        case 'hide-assistant':
          if(obj.win_assistant && !obj.win_assistant.isDestroyed()) {
            obj.win_assistant.hide();
          }
          break;
        case 'show-terminal':
          obj.windows.showTerminal();
          break;
        case 'hide-terminal':
          var terminal_win = BrowserWindow.fromWebContents(e.sender);
          if(terminal_win) {
            terminal_win.close();
          }
          break;
        case 'close-editor':
          // Close editor
          obj.editor_close_ready = true;
          if(obj._liveContents(obj.win_editor)) obj.win_editor.close();
          break;
        case 'close-presentation-editor':
          var sub_win = BrowserWindow.fromWebContents(e.sender);
          if(sub_win) {
            sub_win.presentation_editor_close_ready = true;
            sub_win.close();
          }
          break;
        case 'keep-presentation-editor-open': {
          const sub_win = BrowserWindow.fromWebContents(e.sender);
          sub_win?.emit('presentation-close-cancelled');
          break;
        }
        case 'show-presentation-editor-slide-context-menu':
          var sub_win = BrowserWindow.fromWebContents(e.sender);
          if(sub_win) {
            Menu.buildFromTemplate([
              {
                label: obj.currentString(321),
                click: function() {
                  if(!sub_win.forClose) obj._liveContents(sub_win)?.send('PresentationEditorWindow',
                    'go-to-code', { source: 'thumbnail', index: data.index });
                }
              },
              {
                label: obj.currentString(536),
                click: function() {
                  if(!sub_win.forClose) obj._liveContents(sub_win)?.send('PresentationEditorWindow',
                    'insert-slide-after', { source: 'thumbnail', index: data.index });
                }
              },
              {
                label: obj.currentString(537),
                click: function() {
                  if(!sub_win.forClose) obj._liveContents(sub_win)?.send('PresentationEditorWindow',
                    'duplicate-slide', { source: 'thumbnail', index: data.index });
                }
              },
              {
                label: obj.currentString(387),
                click: function() {
                  if(!sub_win.forClose) obj._liveContents(sub_win)?.send('PresentationEditorWindow',
                    'delete-slide', { source: 'thumbnail', index: data.index });
                }
              }
            ]).popup({
              window: sub_win,
              x: Number.isFinite(data && data.x) ? data.x : undefined,
              y: Number.isFinite(data && data.y) ? data.y : undefined
            });
          }
          break;
        case 'capture-page':
          await obj._captureMainPage(function(contents, img) {
            var size = img.getSize();
            contents.send('streamer', 'captured-page', {buffer: img.toBitmap().buffer, width: size.width, height: size.height});
          });
          break;
        case 'take-screenshot':
          await obj._captureMainPage(function(contents, img) {
            if(data) {
              img = img.crop(data);
            }
            contents.send('gui', 'screenshot', {buffer: img.toPNG()});
          });
          break;
        case 'close-log':
          obj.app_logger.closeLog();
          break;
        case 'code-evaluated':
          if(e.sender !== obj._liveContents(obj.win_sandbox)) return;
          if(data && data.top_level_script_finished) {
            obj.windows.requestScriptFinishedAttention();
          }
          break;
        case 'set-win-size':
          obj.win_main.setSize(data[0], data[1]);
          break;
        case 'app-relaunch':
          void obj._restartApplication();
          break;
      }
    });

    // For MainWindow
    ipcMain.on('MainWindow', function(e, action, data) {
      const sandbox = obj._liveContents(obj.win_sandbox);
      switch(action) {
        case 'update-workspace':
        case 'set-workspace':
        case 'set-stats':
        case 'set-status':
        case 'code-evaluating':
        case 'code-evaluated':
        case 'show-ans':
        case 'disp':
        case 'disp-latex':
        case 'disp-monospaced':
          if(!sandbox || e.sender !== sandbox) return;
          break;
      }
      if(sandbox && e.sender === sandbox && action === 'code-evaluated') {
        if(obj.debugger.finish(data?.execution_id ?? null) === false) return;
      }
      if(sandbox && obj.automation && e.sender === sandbox) {
        if(action === 'code-evaluating') {
          obj.automation.busy = true;
        }
        if(action === 'code-evaluated' && obj.automation.active_id) {
          return;
        }
        if(action === 'code-evaluated' && !obj.automation.active_id) {
          obj.automation.busy = false;
        }
      }
      if(obj._liveContents(obj.win_main)) {
        switch(action) {
          default:
            obj.win_main.send('MainWindow', action, data);
            break;
        }
      }
    });

    // For EditorWindow
    ipcMain.on('EditorWindow', function(e, action, data) {
      const contents = obj._liveContents(obj.win_editor);
      if(!contents || obj.is_app_quitting) return;
      if(action === 'open-script' || (action === 'debug-location' && data?.path && fs.existsSync(data.path))) {
        obj.windows.showEditor();
      }
      if(obj._liveContents(obj.win_editor) === contents) {
        contents.send('EditorWindow', action, data);
      }
    });

    ipcMain.on('AssistantWindow', function(e, action, data) {
      if(obj.is_app_quitting) return;
      if(action === 'show') {
        obj.windows.showAssistant();
      } else {
        obj._liveContents(obj.win_assistant)?.send('AssistantWindow', action, data);
      }
    });

    ipcMain.on('SimulateWindow', function(e, action, data) {
      if(obj.is_app_quitting) return;
      if(action === 'show') {
        void obj.windows.showSimulate(data).catch(console.error);
      } else {
        obj._liveContents(obj.win_simulate)?.send('SimulateWindow', action, data);
      }
    });

    ipcMain.on('TerminalWindow', function(e, action, data) {
      if(obj.is_app_quitting) return;
      if(action === 'show') {
        obj.windows.showTerminal();
      } else {
        for(const record of obj.terminal_windows.values()) {
          obj.windows._sendTerminalCommand(record, action, data);
        }
      }
    });

    ipcMain.on('TerminalWindowEvent', function(e, data) {
      var record = data && obj.terminal_windows.get(Number(data.id));
      if(obj.is_app_quitting || !record?.ready || e.sender !== obj._liveContents(record.win)) {
        return;
      }
      var event_data = { id: record.id, type: data.type };
      if(data.type === 'data') {
        var chunk = String(data.data || '');
        record.output.append(chunk);
        event_data.data = chunk;
      } else if(data.type === 'started') {
        record.running = true;
        record.exit_code = null;
        record.signal = null;
      } else if(data.type === 'exit') {
        record.running = false;
        record.exit_code = typeof data.exitCode === 'number' ? data.exitCode : null;
        record.signal = data.signal;
        event_data.exitCode = record.exit_code;
        event_data.signal = record.signal;
      } else {
        return;
      }
      obj.windows._sendTerminalEvent(event_data);
    });

    // For SandboxWindow
    ipcMain.on('SandboxWindow', function(e, action, data) {
      if(obj.is_app_quitting || !obj._liveContents(obj.win_sandbox)) {
        return;
      }
      if((action === 'eval-code' || action === 'run-last-script') && obj.debugger.state !== 'idle') {
        obj.win_main.send('MainWindow', 'warn', 'Sandbox execution is ' + obj.debugger.state + '.');
        if(obj.debugger.state === 'unavailable') {
          obj.win_main.send('MainWindow', 'code-evaluated', {});
        }
        return;
      }
      if(obj.automation && (obj.automation_external || obj.automation.active_id) &&
          (action === 'eval-code' || action === 'run-last-script')) {
        if(obj.automation.busy || obj.automation.active_id) {
          obj.win_main.send('MainWindow', 'code-evaluating');
          obj.win_main.send('MainWindow', 'warn', 'JSLAB is busy. Wait for the active execution to finish.');
          return;
        }
        obj.automation.busy = true;
      }
      if(action === 'interrupt-execution') {
        obj.debugger.interrupt().catch(() => {});
        return;
      }
      if(obj.debugger.state === 'stopping') {
        return;
      }
      if(action === 'eval-code' || action === 'run-last-script') {
        obj.debugger.reserve();
      }
      switch(action) {
        default:
          obj.win_sandbox.send('SandboxWindow', action, data);
          break;
      }
    });
    ipcMain.handle('JSLAB_DEBUG_SOURCE', async (event, source) => {
      if(event.sender !== obj._liveContents(obj.win_sandbox)) {
        throw new Error('Expected sandbox source registration.');
      }
      await obj.debugger.registerSource(source);
      return true;
    });
    ipcMain.handle('JSLAB_MODULE_POSITION', async (event, frame) => {
      if(event.sender !== obj._liveContents(obj.win_sandbox)) {
        throw Error('Expected sandbox module location.');
      }
      return obj.debugger.originalModulePosition(frame);
    });
    ipcMain.handle('JSLAB_TASK_START', async (event, request) => {
      if(obj.is_app_quitting || event.sender !== obj._liveContents(obj.win_sandbox)) {
        throw Error('Expected the scientific sandbox.');
      }
      return obj.runtime.runTask(event.sender, request);
    });
    ipcMain.handle('JSLAB_TASK_CANCEL', async (event, id) => obj.runtime.cancelTask(event.sender.id, id));

    ipcMain.handle('JSLAB_DEBUGGER_OPEN', async event => {
      if(![obj._liveContents(obj.win_main), obj._liveContents(obj.win_editor)].includes(event.sender)) {
        throw Error('Expected an application editor or main window.');
      }
      return obj.windows.openEditorDebugger();
    });
    ipcMain.handle('JSLAB_DEBUGGER_VIEW_STATE', async event => {
      if(event.sender !== obj._liveContents(obj.win_editor)) {
        throw Error('Expected the Editor window.');
      }
      return obj.debugger_view_state || { ...obj.debugger.status(), frame_index: 0 };
    });
    ipcMain.on('DebuggerPane', (event, action, data) => {
      if(event.sender !== obj._liveContents(obj.win_main) || data?.revision < obj.debugger_view_state?.revision) {
        return;
      }
      if(action === 'state') {
        obj.debugger_view_state = data;
        obj._liveContents(obj.win_editor)?.send('EditorWindow', 'debugger-view-state', data);
      }
    });
    ipcMain.handle('JSLAB_DEBUGGER', async (_event, method, args = {}) => {
      return PRDC_JSLAB_DEBUGGER_DISPATCHER.request(() => obj.runtime.debugCommand(method, args));
    });
    ipcMain.on('JSLAB_AUTOMATION_RESULT', function(e, data) {
      if(obj.automation && e.sender === obj._liveContents(obj.win_sandbox) && obj.debugger.state !== 'stopping') {
        obj.automation.complete(data);
      }
    });
    ipcMain.on('JSLAB_SANDBOX_READY', function(e) {
      if(e.sender === obj._liveContents(obj.win_sandbox) && obj._on_sandbox_ready) {
        obj._on_sandbox_ready().catch(error => {
          if(!obj.is_app_quitting && e.sender === obj._liveContents(obj.win_sandbox)) {
            obj._liveContents(obj.win_main)?.send("MainWindow", "error", error.message);
          }
        });
      }
    });
    ipcMain.on('JSLAB_SANDBOX_FAILED', function(e, error) {
      if(!obj.is_app_quitting && e.sender === obj._liveContents(obj.win_sandbox)) {
        if(obj.automation) {
          obj.automation.reset();
        }
        if(obj.cli_mode) {
          console.error('[sandbox] ' + error);
        }
        obj._liveContents(obj.win_main)?.send('MainWindow', 'error', error);
      }
    });
  }

  /**
   * Waits for a sandbox automation job used by Assistant tools.
   * @param {string} method
   * @param {*} args
   * @returns {Promise<*>}
   */
  async runAssistantAutomation(method, args) {
    var job = await this.automation.dispatch(method, args || {});
    if(!job || job.status !== 'running') {
      return job;
    }
    this.assistant_execution_id = job.execution_id;
    try {
      var deadline = Date.now() + 120000;
      while(job.status === 'running' && Date.now() < deadline) {
        await new Promise(function(resolve) {
          setTimeout(resolve, 25);
        });
      }
      if(job.status === 'running') {
        this.debugger.interrupt().catch(function() {});
        throw new Error('JSLAB operation timed out.');
      }
      if(!job.result || job.result.success === false) {
        throw new Error(job.result && job.result.error || 'JSLAB operation failed.');
      }
      return job.result;
    } finally {
      if(this.assistant_execution_id === job.execution_id) {
        this.assistant_execution_id = null;
      }
    }
  }

  /**
   * Reads main-window context through the native renderer transport.
   * @returns {Promise<Object|null>} Current context, if the renderer is available.
   */
  _readMainAssistantContext() {
    return this._readAssistantRendererContext('win_main');
  }

  /**
   * Returns a context snapshot only while the original renderer still owns it.
   * @param {string} window_key Main-process field holding the window.
   * @returns {Promise<Object|null>} Current context, if the renderer is available.
   */
  async _readAssistantRendererContext(window_key) {
    const contents = this._liveContents(this[window_key]);
    if(!contents || this.is_app_quitting) return null;
    const retired = Promise.withResolvers();
    let retired_document = false;
    let unwatch;
    const isCurrent = () => !retired_document && !this.is_app_quitting && this._liveContents(this[window_key]) === contents;
    try {
      unwatch = this._watchRendererRetirement(contents, () => {
        retired_document = true;
        retired.resolve(null);
      }, true);
      const context = await Promise.race([contents.executeJavaScript(window_key + '.getAssistantContext()'), retired.promise]);
      return isCurrent() ? context : null;
    } catch(error) {
      if(isCurrent() && error?.message !== 'Render frame was disposed before the request completed') throw error;
      return null;
    } finally {
      unwatch?.();
    }
  }

  /**
   * Runs document close confirmations before quitting or restarting.
   * @param {boolean} [restart=false] Whether to confirm script changes before relaunching.
   * @returns {Promise<boolean>} Whether the application can close.
   */
  async _confirmApplicationClose(restart = false) {
    if(this.is_app_quitting || this.app_close_pending) return false;
    this.app_close_pending = true;
    try {
      if(restart) {
        const approved = await this._waitForWindowConfirmation(this.win_editor, editor => editor.executeJavaScript(
          'win_editor.script_manager.confirmReload(() => win_editor.platform.host.send("MainProcess", "focus-win"))', true
        ));
        if(!approved) return false;
      }
      if(!await this.windows.confirmSimulateClose(this.win_simulate)) return false;
      const latex = this.windows.latex_window;
      if(latex && !await latex.confirmReload()) return false;
      if(!await this.runtime.confirmPresentationReload()) return false;
      this.is_app_quitting = true;
      return true;
    } catch(error) {
      console.error(error);
      return false;
    } finally {
      this.app_close_pending = false;
    }
  }

  /**
   * Relaunches Electron after the document confirmations succeed.
   * @returns {Promise<void>}
   */
  async _restartApplication() {
    if(!await this._confirmApplicationClose(true)) return;
    await this._stopApplicationWork();
    app.relaunch();
    app.exit();
  }

  /**
   * Stops owned work before recovering from an unexpected renderer exit.
   * @param {number} [sandbox_owner_id] Last known ID when the sandbox renderer crashed.
   * @returns {Promise<void>} Recovery after cleanup or its deadline.
   */
  async _recoverFromRendererCrash(sandbox_owner_id) {
    if(this.is_app_quitting) return;
    try {
      await this._stopApplicationWork(sandbox_owner_id);
    } catch(error) {
      console.error(error);
    }
    if(!this.cli_mode) app.relaunch();
    app.exit(1);
  }

  /**
   * Retrieves renderer contents only while the owning native window is live.
   * @param {*} win
   * @returns {*}
   */
  _liveContents(win) {
    if(!win || win.isDestroyed?.()) return undefined;
    const contents = win.webContents;
    return contents?.isDestroyed?.() || contents?.isCrashed?.() ? undefined : contents;
  }

  /**
   * Observes loss of an IPC owner whether its native contents close or its renderer exits.
   * @param {Electron.WebContents} contents Native contents owning the request.
   * @param {Function} retire Callback settling the request.
   * @param {boolean} [watch_navigation=false] Also retires the request on main-frame navigation to another document.
   * @returns {Function} Releases the retirement listeners.
   */
  _watchRendererRetirement(contents, retire, watch_navigation = false) {
    const navigate = details => {
      if(details.isMainFrame && !details.isSameDocument) retire();
    };
    const unwatch = () => {
      contents.removeListener('destroyed', retire);
      contents.removeListener('render-process-gone', retire);
      if(watch_navigation) contents.removeListener('did-start-navigation', navigate);
    };
    contents.once('destroyed', retire);
    try {
      contents.once('render-process-gone', retire);
      if(watch_navigation) contents.on('did-start-navigation', navigate);
    } catch(error) {
      unwatch();
      throw error;
    }
    return unwatch;
  }

  /**
   * Awaits document confirmation while the renderer can still answer.
   * @param {BrowserWindow} win Window that owns the document.
   * @param {Function} request Starts the confirmation with the current contents and ownership check.
   * @returns {Promise<boolean>} Confirmation or permission to proceed after renderer retirement.
   */
  async _waitForWindowConfirmation(win, request) {
    const contents = this._liveContents(win);
    if(!contents) return true;
    let retired = false, unwatch;
    const isCurrent = () => !retired && this._liveContents(win) === contents;
    try {
      const approved = await new Promise((resolve, reject) => {
        unwatch = this._watchRendererRetirement(contents, () => {
          retired = true;
          resolve(true);
        });
        Promise.resolve(request(contents, isCurrent)).then(resolve, reject);
      });
      return !isCurrent() || approved;
    } catch(error) {
      // A disposed frame can reject executeJavaScript before render-process-gone arrives.
      if(isCurrent() && error?.message !== 'Render frame was disposed before the request completed') throw error;
      return true;
    } finally {
      unwatch?.();
    }
  }

  /**
   * Routes console requests and retires them when either renderer exits or the request expires.
   * @returns {void}
   */
  _bindConsoleRequests() {
    const pending = new Map();
    const owner_groups = new Map();
    let serial = 0;
    ipcMain.on('JSLAB_CONSOLE_RESULT', (event, id, result) => {
      const request = pending.get(id);
      if(request && event.sender === request.contents && this._liveContents(this.win_sandbox) === event.sender) {
        request.finish(result);
      }
    });
    const unavailable_object = () => ({ success: false, error: this.currentString(631) });
    for(const [action, payload, fallback] of [
      ['get-completions', data => ({ data }), () => []],
      ['get-console-properties', ({ object_id, offset, limit }) => ({ object_id, offset, limit }), unavailable_object],
      ['get-console-accessor', request => request, unavailable_object],
      ['get-console-preview', expression => ({ expression }), () => ({ success: false })],
      ['is-console-expression-complete', code => ({ code }), () => undefined]
    ]) {
      ipcMain.handle(action, (event, input) => {
        const contents = this._liveContents(this.win_sandbox);
        if(!contents || this.is_app_quitting) return fallback();
        const id = ++serial;
        return new Promise(resolve => {
          const groups = [];
          const finish = result => {
            if(!pending.delete(id)) return;
            clearTimeout(timer);
            for(const group of groups) {
              group.requests.delete(retire);
              if(!group.requests.size) group.release();
            }
            resolve(result);
          };
          const retire = () => finish(fallback());
          for(const owner of new Set([contents, event.sender])) {
            let group = owner_groups.get(owner);
            if(!group) {
              const requests = new Set();
              const unwatch = this._watchRendererRetirement(owner, () => {
                for(const release of requests) release();
              });
              group = {
                requests,
                release: () => {
                  unwatch();
                  owner_groups.delete(owner);
                }
              };
              owner_groups.set(owner, group);
            }
            group.requests.add(retire);
            groups.push(group);
          }
          const timer = setTimeout(retire, 5000);
          pending.set(id, { contents, finish });
          try {
            contents.send('SandboxWindow', action, { ...payload(input), request_id: id });
          } catch {
            retire();
          }
        });
      });
    }
  }

  /**
   * Delivers a capture to the same renderer that was active when it started.
   * @param {*} deliver
   * @returns {Promise<void>}
   */
  async _captureMainPage(deliver) {
    const contents = this._liveContents(this.win_main);
    if(!contents || this.is_app_quitting) return;
    const isLive = () => !this.is_app_quitting && this._liveContents(this.win_main) === contents;
    try {
      const image = await contents.capturePage(undefined, { stayHidden: true, stayAwake: true });
      if(isLive()) deliver(contents, image);
    } catch(error) {
      if(isLive()) console.error(error);
    }
  }

  /**
   * Owns a workspace LaTeX build before starting asynchronous file checks.
   * @param {WebContents} owner Sandbox that requested the build.
   * @param {string} file Absolute TeX source path.
   * @param {string} id Workspace request identifier.
   * @returns {Promise<Object|false>} Build result or false when the source is unavailable.
   */
  async _compileWorkspaceLatex(owner, file, id) {
    if(this.is_app_quitting || this.sandbox_reload_active) return false;
    const builds = this.workspace_latex_builds ??= new Map();
    if(typeof id !== 'string' || !id || builds.has(id)) return false;
    const controller = new AbortController();
    const build = (async () => {
      const stat = await fs.promises.stat(file).catch(() => null);
      if(controller.signal.aborted || this.is_app_quitting || owner !== this._liveContents(this.win_sandbox) ||
          !stat?.isFile() || !/\.tex$/i.test(file)) return false;
      const { PRDC_JSLAB_LATEX } = require('./latex');
      return PRDC_JSLAB_LATEX.compileFile(file, this.store.get('latex-toolchain-bin'), (project, main, signal) => {
        const { PRDC_JSLAB_ELECTRON_LATEX_COMPILER } = require('./latex-compiler');
        this.latex_compiler ||= new PRDC_JSLAB_ELECTRON_LATEX_COMPILER();
        return this.latex_compiler.compile(project, main, signal);
      }, controller.signal);
    })();
    builds.set(id, { owner, controller, build });
    try {
      return await build;
    } finally {
      builds.delete(id);
    }
  }

  /**
   * Aborts workspace LaTeX builds and waits for their process and file cleanup.
   * @param {WebContents} [owner] Sandbox whose builds should stop, or omit to stop all builds.
   * @returns {Promise<void>} Settlement of the cancelled builds.
   */
  async _cancelWorkspaceLatexBuilds(owner) {
    const pending = [];
    for(const request of this.workspace_latex_builds?.values() ?? []) {
      if(owner && request.owner !== owner) continue;
      request.controller.abort();
      pending.push(request.build);
    }
    await Promise.allSettled(pending);
  }

  /**
   * Stops background work before window destruction. Renderer cleanup has a
   * deadline, while owned tasks finish their bounded process and profile cleanup.
   * @param {number} [sandbox_owner_id] Last known sandbox owner for isolated jobs.
   * @returns {*}
   */
  _stopApplicationWork(sandbox_owner_id) {
    if(this.app_shutdown) return this.app_shutdown;
    this.is_app_quitting = true;
    this.instance_router?.stop();
    this.assistant?.cancel();
    this.automation?.stop();
    const contents = this._liveContents(this.win_sandbox);
    const owner = sandbox_owner_id ?? contents?.id;
    this.app_shutdown = (async () => {
      let timer;
      try {
        const latex = this._cancelWorkspaceLatexBuilds();
        const renderers = this.runtime.interruptAndReleaseRenderers(contents);
        const tasks = owner !== undefined && this.runtime.cancelOwnerTasks(owner);
        await Promise.allSettled([
          tasks,
          latex,
          Promise.race([
            Promise.allSettled([renderers, this.windows?.latex_window?.stop?.()]),
            new Promise(resolve => { timer = setTimeout(resolve, 3000); })
          ]).finally(() => clearTimeout(timer))
        ]);
      } finally {
        this.pty?.killAll?.();
      }
    })().finally(() => { this.app_shutdown_finished = true; });
    return this.app_shutdown;
  }

  /**
   * Stops work owned by the specified sandbox renderer.
   * @param {WebContents} [contents] Sandbox renderer to interrupt.
   * @returns {Promise<void>} Cleanup acknowledgement.
   */
  async _interruptSandbox(contents) {
    if(!contents) return;
    if(this.debugger && this.debugger.state !== 'unavailable') {
      try {
        await this.debugger.interrupt();
        return;
      } catch(error) {
        if(this._liveContents(this.win_sandbox) !== contents) return;
      }
    }
    await contents.executeJavaScript('jsl.inter.execution.interrupt(null)');
  }

  /**
   * Reads Editor context through the native renderer transport.
   * @returns {Promise<Object|null>} Current context, if the renderer is available.
   */
  _readEditorAssistantContext() {
    return this._readAssistantRendererContext('win_editor');
  }

  /**
 * Runs Assistant code through the existing isolated automation bridge.
 * @param {*} code
 * @returns {*}
 */
  _evaluateAssistantCode(code) {
    return this.runAssistantAutomation('evaluate_code', { code });
  }

  /**
 * Reads help through the same native automation bridge.
 * @param {string} query
 * @param {*} type
 * @returns {*}
 */
  async _readAssistantHelp(query, type) {
    const result = await this.runAssistantAutomation('get_help', { name: query, type });
    return result.value;
  }

  /**
 * Opens or focuses the native Editor and validates a requested local file.
 * @param {string} file_path
 * @returns {boolean}
 */
  _openAssistantEditor(file_path) {
    this.windows.showEditor();
    if(file_path) {
      if(typeof file_path !== 'string' || !fs.existsSync(file_path)) {
        throw Error('Editor file does not exist.');
      }
      this.win_editor.send('EditorWindow', 'open-script', [file_path]);
    }
    return true;
  }

  /**
   * Applies an approved selection edit to the same Editor renderer.
   * @param {string} text Replacement selection text.
   * @returns {Promise<Object>} Whether the edit was applied.
   */
  async _replaceAssistantSelection(text) {
    const assistant = this._liveContents(this.win_assistant);
    const editor = this._liveContents(this.win_editor);
    if(!assistant || !editor || this.is_app_quitting) return { applied: false };
    let retired = false;
    const retire = () => { retired = true; };
    const unwatch = [];
    const isCurrent = () => !retired && !this.is_app_quitting &&
      this._liveContents(this.win_assistant) === assistant && this._liveContents(this.win_editor) === editor;
    try {
      unwatch.push(this._watchRendererRetirement(assistant, retire, true));
      unwatch.push(this._watchRendererRetirement(editor, retire, true));
      const confirmation = await dialog.showMessageBox(this.win_assistant, {
        type: 'question', buttons: [this.currentString(661), this.currentString(52)],
        defaultId: 1, cancelId: 1, message: this.currentString(660)
      });
      if(confirmation.response !== 0 || !isCurrent()) return { applied: false };
      await editor.executeJavaScript('win_editor.replaceAssistantSelection(' + JSON.stringify(text) + ')');
      if(isCurrent()) this.windows.showEditor();
      return { applied: true };
    } catch(error) {
      if(isCurrent()) throw error;
      return { applied: false };
    } finally {
      for(const release of unwatch) release();
    }
  }

  /**
 * Interrupts only the native scientific execution owned by Assistant.
 * @returns {*}
 */
  _interruptAssistantExecution() {
    if(this.assistant_execution_id && this.automation.active_id === this.assistant_execution_id) {
      return this.debugger.interrupt().catch(() => false);
    }
    return false;
  }

  /**
   * Returns the current localized string from the language catalog.
   * @param {number|string} id The string ID.
   * @returns {string} The localized string.
   */
  currentString(id) {
    return this.language.currentString(id);
  }

  /**
   * Returns a localized string from the language catalog with placeholder formatting.
   * If called with one argument, this is equivalent to currentString(id).
   * @param {number|string} id The string ID.
   * @param {Object} [values={}] Placeholder values.
   * @returns {string} The localized string.
   */
  formatLang(id, values) {
    return this.language.formatLang(id, values);
  }

  /**
   * Loads native Simulate project services when a project operation first needs them.
   * @returns {Object} Cached project parser and file workflow.
   */
  _getSimulateProject() {
    if(!this.simulate) {
      const { PRDC_JSLAB_SIMULATE_COMPILER } = require('../simulate/compiler');
      const { PRDC_JSLAB_SIMULATE_ASSETS } = require('./simulate-assets');
      PRDC_JSLAB_SIMULATE_COMPILER.configure(PRDC_JSLAB_SIMULATE_ASSETS);
      const { PRDC_JSLAB_SIMULATE_PROJECT } = require('../simulate/project');
      this.simulate = new PRDC_JSLAB_SIMULATE_PROJECT({
        store: this.store,
        language: this.language,
        files: { path, normalizePath: file => path.resolve(String(file)), exists: file => this.files.isSimulateProjectPath(file, true),
          read: file => fs.readFileSync(file, 'utf8'), write: (file, text) => fs.writeFileSync(file, text, 'utf8'),
          showOpenDialog: options => dialog.showOpenDialog(this.win_simulate, options),
          showSaveDialog: options => dialog.showSaveDialog(this.win_simulate, options) }
      });

    }
    return this.simulate;
  }

}

exports.PRDC_JSLAB_ELECTRON_MAIN_PROCESS = PRDC_JSLAB_ELECTRON_MAIN_PROCESS;

// Electron loads its entry without assigning require.main or module.parent.
if(require.main === module || (!module.parent && process.type === 'browser')) {
  PRDC_JSLAB_ELECTRON_MAIN_PROCESS.start();
}
