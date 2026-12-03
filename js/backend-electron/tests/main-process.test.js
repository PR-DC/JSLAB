/**
 * @file JSLAB backend main-process tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for main test fixtures.
 */
class PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER {

  /**
   * Loads main class.
   * @param {*} screen_area Screen area.
   * @param {*} out Out.
   * @param {string} [module_name]
   * @param {*} shared_electron
   * @returns {*}
   */
  static loadMainClass(screen_area, out, module_name = 'main-process', shared_electron) {
    var source = fs.readFileSync(path.join(__dirname, '..', module_name + '.js'), 'utf8');
    var electron_stub = shared_electron || {
      app: {},
      BrowserWindow: out?.BrowserWindow || function() {},
      ipcMain: { on: function() {}, handle: function() {} },
      dialog: {},
      powerSaveBlocker: {},
      shell: {},
      MenuItem: function() {},
      desktopCapturer: {},
      screen: {
        getDisplayMatching: function() {
          return { workArea: screen_area || { x: 0, y: 0, width: 1920, height: 1080 } };
        }
      },
      webContents: {}
    };
    if(out) {
      out.electron = electron_stub;
    }
    var context = {
      module: { exports: {}, parent: {} },
      exports: null,
      process: process,
      Buffer: Buffer,
      config: {},
      app_path: process.cwd(),
      __dirname: path.resolve(__dirname, '..'),
      setTimeout: out?.set_timeout || (out?.native_timers ? setTimeout : function(cb) {
        cb();
        return 1;
      }),
      clearTimeout: out?.clear_timeout || (out?.native_timers ? clearTimeout : function() {}),
      require: function(module_path) {
        if(out) {
          (out.requires || (out.requires = [])).push(module_path);
        }
        if(module_path === '../other-shared/init-config') {
          context.config = { TEST: !!out.test_mode };
          return {};
        }
        if(module_path === './latex-assets') {
          return { PRDC_JSLAB_ELECTRON_LATEX_ASSETS: { register() {} } };
        }
        if(module_path === '../dev/run-app-tests') {
          return { PRDC_JSLAB_DEV_APP_TEST_RUNNER:

            /**
             * Records startup requests made to the application test runner.
             */
            class {

            /**
             * Records test coordination started through the application entry.
             * @returns {void}
             */
            start() {
              out.test_runner_starts = (out.test_runner_starts || 0) + 1;
            }
          } };
        }
        if(module_path === '../simulate/compiler') {
          return { PRDC_JSLAB_SIMULATE_COMPILER: {
            configure(adapter) {
              out.simulate_adapter = adapter;
            }
          } };
        }
        if(['./files', './window-manager', './sandbox-host'].includes(module_path)) {
          const name = module_path.slice(2);
          return { ['PRDC_JSLAB_ELECTRON_' + name.toUpperCase().replaceAll('-', '_')]:
            PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass(screen_area, out, name, electron_stub) };
        }
        if(module_path === './isolated-tasks') {
          return { PRDC_JSLAB_ISOLATED_TASKS:

            /**
             * Provides an inert isolated-task service for the main-process fixture.
             */
            class {} };
        }
        if(module_path === './chromium-debugger' && out?.Debugger) {
          return { PRDC_JSLAB_ELECTRON_CHROMIUM_DEBUGGER: out.Debugger };
        }
        if(module_path === '../cli/session' && out?.Session) {
          return { PRDC_JSLAB_CLI_SESSION: out.Session };
        }
        if(module_path === './debugger') {
          return require('../chromium-debugger');
        }
        if(module_path === 'electron') {
          return electron_stub;
        }
        if(module_path === 'electron-context-menu') {
          return function() {};
        }
        if(module_path === 'fs') {
          return require('fs');
        }
        if(module_path === 'os') {
          return require('os');
        }
        if(module_path === 'path') {
          return require('path');
        }
        if(module_path === './storage') {
          return { PRDC_JSLAB_ELECTRON_STORAGE:

            /**
             * Provides the storage interface expected by the native controller fixture.
             */
            class {

            /**
             * Returns the current value.
             * @returns {void}
             */
            get() {
              return undefined;
            }

            /**
             * Updates the current value.
             * @returns {void}
             */
            set() {}
          } };
        }
        if(module_path === '../../lib/PRDC_APP_LOGGER/PRDC_APP_LOGGER') {
          return { PRDC_APP_LOGGER:

            /**
             * Provides a logger constructor without creating a native log file.
             */
            class {} };
        }
        if(module_path === './pty.js') {
          return { PRDC_JSLAB_PTY:

            /**
             * Provides a PTY service without starting a terminal process.
             */
            class {} };
        }
        if(module_path === './instance-router') {
          return { PRDC_JSLAB_INSTANCE_ROUTER:

            /**
             * Provides an instance router without opening a native listener.
             */
            class {} };
        }
        if(module_path === './automation') {
          return { PRDC_JSLAB_AUTOMATION:

            /**
             * Provides the automation constructor without starting a session.
             */
            class {} };
        }
        if(module_path === '../simulate/project') {
          return { PRDC_JSLAB_SIMULATE_PROJECT:

            /**
             * Records the options used to build a deferred Simulate project service.
             */
            class {

            /**
             * Records the adapters passed to the deferred project workflow.
             * @param {Object} options Project services.
             */
            constructor(options) {
              this.options = options;
            }
          } };
        }
        if(module_path === '@bugsnag/electron') {
          return { start: function() {} };
        }
        if(module_path.startsWith('.')) {
          return require(path.resolve(__dirname, '..', module_path));
        }
        return require(module_path);
      }
    };
    context.exports = context.module.exports;
    context.global = context;
    vm.runInNewContext(source, context, { filename: 'main.js' });
    return Object.values(context.module.exports).find(value => typeof value === 'function');
  }

  /**
 * Creates application services against the same mocked Electron transport.
 * @param {*} screen_area
 * @param {Object} [out]
 * @returns {*}
 */
  static createMain(screen_area, out = {}) {
    const Main = this.loadMainClass(screen_area, out, 'main-process', out.electron);
    const main = Object.create(Main.prototype);
    main.language = new (require('../../other-shared/language').PRDC_JSLAB_LANGUAGE)({ get: () => 0 });
    for(const [name, module_name] of [['files', 'files'], ['windows', 'window-manager'], ['runtime', 'sandbox-host']]) {
      const Service = this.loadMainClass(screen_area, out, module_name, out.electron);
      main[name] = new Service(main);
    }
    return main;
  }
}


/**
 * @file JSLAB backend script opener tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for script opener test fixtures.
 */
class PRDC_JSLAB_BACKEND_TESTS_SCRIPT_OPENER_TEST_HELPER {

  /**
   * Creates temp scripts.
   * @returns {Object}
   */
  static createTempScripts() {
    var base = fs.mkdtempSync(path.join(os.tmpdir(), 'jslab-script-opener-'));
    var valid = path.join(base, 'a.jsl');
    var invalid = path.join(base, 'a.txt');
    fs.writeFileSync(valid, '// ok');
    fs.writeFileSync(invalid, 'no');
    return { base, valid, invalid };
  }

  /**
   * Creates main harness.
   * @param {*} loading Loading.
   * @returns {Object}
   */
  static createMainHarness(loading) {
    var records = {
      editor_messages: [],
      main_messages: [],
      show_editor_calls: 0,
      mark_calls: 0
    };
    var main = {
      showEditor: function() {
        records.show_editor_calls += 1;
      },
      win_editor: {
        isDestroyed: function() {
          return false;
        },
        webContents: {
          isLoading: function() {
            return !!loading;
          },
          send: function(channel, action, data) {
            records.editor_messages.push({ channel, action, data });
          }
        },
        send: function(channel, action, data) {
          records.editor_messages.push({ channel, action, data });
        }
      },
      win_main: {
        isDestroyed: function() {
          return false;
        },
        send: function(channel, action, data) {
          records.main_messages.push({ channel, action, data });
        },
        webContents: {
          send: function(channel, action, data) {
            records.main_messages.push({ channel, action, data });
          }
        }
      },
      instance_router: {
        markAsLastActive: function() {
          records.mark_calls += 1;
        }
      }
    };
    return { main, records };
  }
}

const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('application startup initializes process configuration without renderer or test dependencies', function(assert) {
  const records = {};
  const Main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass(undefined, records);
  records.electron.app.getAppPath = () => path.join(process.cwd(), 'js');
  let constructions = 0;
  const StartupMain =

    /**
     * Tracks constructor calls made through the application startup entry.
     */
    class {

    /**
     * Counts construction after the static entry point initializes configuration.
     */
    constructor() {
      constructions++;
    }
  };
  const instance = Main.start.call(StartupMain);
  assert.ok(instance instanceof StartupMain);
  assert.equal(constructions, 1);
  assert.ok(records.requires.includes('../other-shared/init-config'));
  assert.equal(records.requires.includes('../dev/run-app-tests'), false);
  assert.equal(records.requires.some(name => /renderer-startup|simulate\/(compiler|project)/.test(name)), false);
}, { tags: ['unit', 'backend', 'startup'] });

tests.add('application test startup invokes its development coordinator only in test mode', function(assert) {
  const records = { test_mode: true };
  const Main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass(undefined, records);
  records.electron.app.getAppPath = () => process.cwd();
  Main.start.call(

    /**
     * Supplies the constructor receiver for the application startup hook.
     */
    class {});
  assert.equal(records.test_runner_starts, 1);
}, { tags: ['unit', 'backend', 'startup'] });

tests.add('native Simulate project services load on first use and keep the same instance', function(assert) {
  const records = {};
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, records);
  assert.equal(records.requires.includes('../simulate/project'), false);
  assert.equal(records.requires.includes('../simulate/compiler'), false);
  const project = main._getSimulateProject();
  assert.ok(records.simulate_adapter);
  assert.equal(project.options.language, main.language);
  assert.equal(typeof project.options.files.read, 'function');
  assert.equal(main._getSimulateProject(), project);
  assert.equal(records.requires.filter(name => name === '../simulate/project').length, 1);
  assert.ok(records.requires.indexOf('../simulate/compiler') < records.requires.indexOf('../simulate/project'));
}, { tags: ['unit', 'backend', 'simulate'] });


tests.add('getWindowBounds applies stored bounds only when visible in work area', function(assert) {
  var PRDC_JSLAB_ELECTRON_MAIN_PROCESS = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass({ x: 0, y: 0, width: 1000, height: 800 });
  var main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  main.store = {
    get: function() {
      return {
        maximize: true,
        bounds: { x: 100, y: 120, width: 600, height: 500 }
      };
    }
  };

  var out = main.windows.getWindowBounds('window-main', { width: 300, height: 200 });
  assert.equal(out.maximize, true);
  assert.equal(out.x, 100);
  assert.equal(out.y, 120);
  assert.equal(out.width, 600);
  assert.equal(out.height, 500);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('saveWindowBounds debounces and writes bounds/maximize values to store', function(assert) {
  var PRDC_JSLAB_ELECTRON_MAIN_PROCESS = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass();
  var main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  var stored = null;
  main.debounce_save_win_time = 0;
  main.debounce_save_win_bounds = {};
  main.store = {
    set: function(key, value) {
      stored = { key: key, value: value };
    }
  };

  var win = {
    isDestroyed: () => false,
    getNormalBounds: function() {
      return { x: 5, y: 6, width: 700, height: 500 };
    },
    isMaximized: function() {
      return false;
    }
  };

  main.windows.saveWindowBounds(win, 'window-editor');
  assert.equal(stored.key, 'window-editor');
  assert.deepEqual(stored.value.bounds, { x: 5, y: 6, width: 700, height: 500 });
  assert.equal(stored.value.maximize, false);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('setHandlers configures permissive session callbacks', function(assert) {
  var PRDC_JSLAB_ELECTRON_MAIN_PROCESS = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass();
  var main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  var hooks = {};
  main.win_main = {
    webContents: {
      session: {
        setCertificateVerifyProc: function(fn) {
          hooks.cert = fn;
        },
        setPermissionCheckHandler: function(fn) {
          hooks.perm = fn;
        },
        setDevicePermissionHandler: function(fn) {
          hooks.dev = fn;
        },
        setUSBProtectedClassesHandler: function(fn) {
          hooks.usb = fn;
        }
      }
    }
  };

  main.windows.setHandlers();
  assert.equal(typeof hooks.cert, 'function');
  assert.equal(typeof hooks.perm, 'function');
  assert.equal(typeof hooks.dev, 'function');
  assert.equal(typeof hooks.usb, 'function');
}, { tags: ['unit', 'backend', 'main'] });

tests.add('handleMessages binds dialog handlers to sender BrowserWindow', function(assert) {
  var state = {};
  var PRDC_JSLAB_ELECTRON_MAIN_PROCESS = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass(undefined, state);
  var ipc_handlers = { handle: {}, on: {} };
  var sender_win = { id: 11 };
  var async_dialog_call = null;
  var sync_dialog_call = null;

  state.electron.ipcMain.handle = function(channel, fn) {
    ipc_handlers.handle[channel] = fn;
  };
  state.electron.ipcMain.on = function(channel, fn) {
    ipc_handlers.on[channel] = fn;
  };
  state.electron.BrowserWindow.fromWebContents = function(sender) {
    assert.equal(sender, 'sender-web-contents');
    return sender_win;
  };
  state.electron.dialog.showOpenDialog = function(win, params) {
    async_dialog_call = { win: win, params: params };
    return 'async-dialog-result';
  };
  state.electron.dialog.showOpenDialogSync = function(win, params) {
    sync_dialog_call = { win: win, params: params };
    return 'sync-dialog-result';
  };

  var main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, state);
  main.app_icon = 'app-icon.ico';
  main.win_sandbox = { webContents: {}, send: function() {} };
  main.sandbox_sub_wins = {};
  main.debugger = { state: 'idle', reserve: function() {}, finish: function() {} };
  main.pty = {};
  main.win_main = {
    isDestroyed: function() {
      return false;
    },
    send: function() {},
    webContents: {}
  };
  main.win_editor = { send: function() {} };

  main.handleMessages();

  var async_out = ipc_handlers.handle.dialog(
    { sender: 'sender-web-contents' },
    'showOpenDialog',
    { properties: ['openFile'] }
  );
  assert.equal(async_out, 'async-dialog-result');
  assert.equal(async_dialog_call.win, sender_win);
  assert.equal(async_dialog_call.params.icon, 'app-icon.ico');
  assert.equal(async_dialog_call.params.properties[0], 'openFile');

  var sync_event = { sender: 'sender-web-contents', returnValue: undefined };
  ipc_handlers.on.dialog(sync_event, 'showOpenDialogSync', { properties: ['openFile'] });
  assert.equal(sync_event.returnValue, 'sync-dialog-result');
  assert.equal(sync_dialog_call.win, sender_win);
  assert.equal(sync_dialog_call.params.icon, 'app-icon.ico');
  assert.equal(sync_dialog_call.params.properties[0], 'openFile');
}, { tags: ['unit', 'backend', 'main'] });

tests.add('handleMessages requests taskbar attention after top-level script completion', function(assert) {
  var state = {};
  var PRDC_JSLAB_ELECTRON_MAIN_PROCESS = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass(undefined, state);
  var ipc_handlers = { handle: {}, on: {} };
  var attention_requests = 0;

  state.electron.ipcMain.handle = function(channel, fn) {
    ipc_handlers.handle[channel] = fn;
  };
  state.electron.ipcMain.on = function(channel, fn) {
    ipc_handlers.on[channel] = fn;
  };

  var main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, state);
  main.app_icon = 'app-icon.ico';
  main.win_sandbox = { send: function() {} };
  main.sandbox_sub_wins = {};
  main.debugger = { state: 'idle', reserve: function() {}, finish: function() {} };
  main.pty = {};
  main.win_main = {
    isDestroyed: function() {
      return false;
    },
    send: function() {},
    webContents: {}
  };
  main.win_editor = { send: function() {} };
  main.windows.requestScriptFinishedAttention = function() {
    attention_requests += 1;
    return true;
  };

  main.handleMessages();

  ipc_handlers.on.MainProcess(
    { sender: main.win_sandbox.webContents, returnValue: undefined },
    'code-evaluated',
    { top_level_script_finished: true }
  );

  assert.equal(attention_requests, 1);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('presentation editor thumbnail context menu includes go-to-code action', function(assert) {
  var source = ['main-process', 'window-manager', 'sandbox-host'].map(name => fs.readFileSync(path.join(__dirname, '..', name + '.js'), 'utf8')).join('\n');

  assert.ok(source.includes("case 'show-presentation-editor-slide-context-menu':"));
  assert.ok(source.includes("'go-to-code', { source: 'thumbnail', index: data.index }"));
  assert.ok(source.includes("'delete-slide', { source: 'thumbnail', index: data.index }"));
  assert.ok(source.includes("'delete-slide', { source: 'preview' }"));
  assert.ok(source.includes("'delete-slide',"));
}, { tags: ['unit', 'backend', 'main'] });

tests.add('requestScriptFinishedAttention flashes main window only when app is unfocused on Windows', function(assert) {
  var PRDC_JSLAB_ELECTRON_MAIN_PROCESS = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass();
  var main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  var flash_calls = [];

  main.sandbox_sub_wins = {};
  main.win_main = {
    isDestroyed: function() {
      return false;
    },
    isFocused: function() {
      return false;
    },
    flashFrame: function(flag) {
      flash_calls.push(flag);
    }
  };
  main.win_editor = {
    isDestroyed: function() {
      return false;
    },
    isFocused: function() {
      return false;
    }
  };
  main.win_sandbox = {
    isDestroyed: function() {
      return false;
    },
    isFocused: function() {
      return false;
    }
  };

  var out = main.windows.requestScriptFinishedAttention();

  if(process.platform === 'win32') {
    assert.equal(out, true);
    assert.deepEqual(flash_calls, [true]);
    assert.equal(main.attention_flash_active, true);
  } else {
    assert.equal(out, false);
    assert.deepEqual(flash_calls, []);
  }
}, { tags: ['unit', 'backend', 'main'] });

tests.add('automation blocks overlapping GUI commands and accepts replies only from the sandbox', function(assert) {
  var state = {};
  var MainClass = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass(undefined, state);
  var handlers = {};
  state.electron.ipcMain.handle = function() {};
  state.electron.ipcMain.on = function(channel, callback) {
    handlers[channel] = callback;
  };
  var forwarded = [];
  var main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, state);
  main.win_sandbox = { webContents: {}, send: function(...args) {
    forwarded.push(args);
  } };
  main.win_main = { isDestroyed: function() {
    return false;
  }, send: function() {} };
  main.win_editor = { send: function() {} };
  main.debugger = { state: 'idle', reserve: function() {}, finish: function() {} };
  main.pty = {};
  main.sandbox_sub_wins = {};
  var replies = [];
  main.automation = { busy: true, active_id: 'agent', complete: function(data) {
    replies.push(data);
  } };
  main.automation_external = true;
  main.handleMessages();
  handlers.SandboxWindow({}, 'eval-code', ['1']);
  assert.equal(forwarded.length, 0);
  handlers.MainWindow({ sender: main.win_sandbox.webContents }, 'code-evaluated', {});
  assert.equal(main.automation.busy, true);
  handlers.JSLAB_AUTOMATION_RESULT({ sender: {} }, { id: 'agent' });
  assert.equal(replies.length, 0);
  handlers.JSLAB_AUTOMATION_RESULT({ sender: main.win_sandbox.webContents }, { id: 'agent' });
  assert.equal(replies.length, 1);
  main.automation.active_id = null;
  main.automation.busy = false;
  handlers.SandboxWindow({}, 'eval-code', ['2']);
  assert.equal(forwarded.length, 1);
  assert.equal(main.automation.busy, true);
}, { tags: ['unit', 'backend', 'automation'] });

tests.add('late desktop sandbox updates cannot replace the current workspace or evaluation state', async function(assert) {
  const state = {};
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, state);
  const handlers = {};
  state.electron.ipcMain.on = (channel, callback) => { handlers[channel] = callback; };
  const sent = [];
  const finished = [];
  const released = [];
  const previous = {}, current = {}, editor = {};
  main.win_main = { webContents: {}, send: (...args) => sent.push(args) };
  main.win_editor = { webContents: editor };
  main.win_sandbox = { webContents: previous };
  main.debugger = { finish: id => finished.push(id) };
  main.handleMessages();

  const updates = [
    ['update-workspace'], ['set-workspace', [['current', 'number', 'Number']]], ['set-stats', {}],
    ['set-status', ['ready', '']], ['code-evaluating'], ['show-ans', 42],
    ['code-evaluated', { execution_id: 'current' }]
  ];
  const receive = (sender, [action, data]) => handlers.MainWindow({ sender }, action, data);
  receive(previous, updates[0]);
  assert.deepEqual(sent.splice(0), [['MainWindow', 'update-workspace', undefined]]);
  main.win_sandbox = undefined;
  for(const update of updates) receive(previous, update);
  main.win_sandbox = { webContents: current };
  for(const update of updates) receive(previous, update);
  assert.deepEqual(sent, []);
  assert.deepEqual(finished, []);

  const closing = { forClose: true };
  main.sandbox_sub_wins = { 1: closing };
  main.runtime._destroyClosedSandboxWindow = (id, window) => released.push([id, window]);
  await handlers.MainProcess({ sender: previous }, 'code-evaluated', {});
  assert.deepEqual(released, []);

  for(const update of updates) receive(current, update);
  await handlers.MainProcess({ sender: current }, 'code-evaluated', {});
  receive(editor, ['run', ['example.jsl']]);
  assert.deepEqual(sent, [...updates.map(([action, data]) => ['MainWindow', action, data]),
    ['MainWindow', 'run', ['example.jsl']]]);
  assert.deepEqual(finished, ['current']);
  assert.deepEqual(released, [['1', closing]]);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('closed sandbox windows are released once without deleting replacements', function(assert) {
  const MainClass = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass();
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  let destroyed = false;
  let calls = 0;
  const old_window = { forClose: true, isDestroyed: () => destroyed,
    destroy: () => {
      destroyed = true;
      calls++;
    } };
  const replacement = {};
  main.sandbox_sub_wins = { 1: replacement };
  main.runtime._destroyClosedSandboxWindow(1, old_window);
  main.runtime._destroyClosedSandboxWindow(1, old_window);
  assert.equal(calls, 1);
  assert.equal(main.sandbox_sub_wins[1], replacement);
  main.sandbox_sub_wins[2] = old_window;
  main.runtime._destroyClosedSandboxWindow(2, old_window);
  assert.equal(main.sandbox_sub_wins[2], undefined);
}, { tags: ['unit', 'backend', 'windows'] });

tests.add('Terminal windows are independently named, controlled and closed', function(assert) {
  var MainClass = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass();
  var main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  var sent = [];
  var destroyed = false;
  var win = {
    isDestroyed: function() {
      return destroyed;
    },
    send: function() {
      sent.push(Array.from(arguments));
    },
    webContents: { send: (...args) => sent.push(args) },
    setTitle: function(name) {
      this.title = name;
    },
    show: function() {},
    focus: function() {},
    destroy: function() {
      destroyed = true;
    }
  };
  main.terminal_windows = new Map([[4, {
    id: 4, name: 'First', win: win, ready: true, pending: []
  }]]);
  assert.equal(main.windows.controlTerminalWindow('write', { id: 4, value: 'echo ok\r' }), true);
  assert.equal(main.windows.controlTerminalWindow('set-name', { id: 4, name: 'Build' }), true);
  assert.deepEqual(main.windows.controlTerminalWindow('list'), [{ id: 4, name: 'Build' }]);
  assert.deepEqual(sent, [
    ['TerminalWindow', 'write', 'echo ok\r'],
    ['TerminalWindow', 'set-name', 'Build']
  ]);
  win.webContents.isCrashed = () => true;
  assert.equal(main.windows.controlTerminalWindow('write', { id: 4, value: 'after reload' }), true);
  assert.equal(sent.length, 2);
  assert.deepEqual(main.terminal_windows.get(4).pending, [{ action: 'write', data: 'after reload' }]);
  assert.equal(win.title, 'Build');
  assert.equal(main.windows.controlTerminalWindow('is-open', { id: 4 }), true);
  assert.equal(main.windows.controlTerminalWindow('close', { id: 4 }), true);
  assert.equal(destroyed, true);
}, { tags: ['unit', 'backend', 'terminal'] });

tests.add('Terminal commands survive a renderer retiring during send and bound the reload backlog', function(assert) {
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  let crashed = false;
  const contents = {
    isCrashed: () => crashed,
    send() {
      crashed = true;
      throw Error('Object has been destroyed');
    }
  };
  const win = { isDestroyed: () => false, webContents: contents };
  const record = { id: 4, name: 'Terminal', win, ready: true, pending: [], pending_size: 0, running: true };
  main.terminal_windows = new Map([[4, record]]);
  const control = (action, value) => main.windows.controlTerminalWindow(action, { id: 4, value });
  assert.equal(control('write', 'queued'), true);
  assert.equal(record.ready, false);
  assert.equal(record.running, false);
  assert.deepEqual(record.pending, [{ action: 'write', data: 'queued' }]);
  assert.equal(control('write', 'č'.repeat(512 * 1024)), false);
  for(let i = 1; i < 1024; i++) assert.equal(control('restart'), true);
  assert.equal(control('restart'), false);
  assert.equal(record.pending.length, 1024);
  let sandbox_destroyed = false, deliveries = 0;
  main.win_sandbox = { webContents: {
    isDestroyed: () => sandbox_destroyed,
    send() {
      deliveries++;
      sandbox_destroyed = true;
      throw Error('Object has been destroyed');
    }
  } };
  main.windows._retireTerminalRenderer(record, true);
  assert.equal(deliveries, 1);
  assert.equal(record.pending.length, 0);
  assert.equal(record.pending_size, 0);
}, { tags: ['unit', 'backend', 'terminal'] });

tests.add('Editor call-stack selection validates pause revisions and updates the existing console frame', async function(assert) {
  const MainClass = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass();
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  const calls = [];
  let state = { state: 'paused', revision: 9, frames: [{ name: 'callee' }, { name: 'caller' }] };
  main.debugger = { status: () => state };
  main.win_main = { send: (...args) => calls.push(args) };
  main.win_editor = { isDestroyed: () => false, send: (...args) => calls.push(args) };
  const selected = await main.runtime.debugCommand('select_debug_frame', { frame_index: 1, revision: 9 });
  assert.equal(selected.frame_index, 1);
  assert.equal(calls[0][1], 'debugger-select-frame');
  assert.equal(calls[1][2].frame_index, 1);
  await assert.rejects(() => main.runtime.debugCommand('select_debug_frame', { frame_index: 0, revision: 8 }), /Expired/);
  await assert.rejects(() => main.runtime.debugCommand('select_debug_frame', { frame_index: 99 }), /Expired/);
  await assert.rejects(() => main.runtime.debugCommand('select_debug_frame', { frame_index: '1' }), /Expired/);
  state = { state: 'running', revision: 10, frames: [] };
  await assert.rejects(() => main.runtime.debugCommand('select_debug_frame', { frame_index: 1 }), /Expired/);
  assert.equal(calls.length, 2);
}, { tags: ['unit', 'backend', 'debugger'] });

tests.add('main currentString returns values from the configured catalog', function(assert) {
  var lang = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();

  var out = lang.currentString(87);
  assert.equal(typeof out, 'string');
  assert.ok(out.length > 0);
}, { tags: ['unit', 'backend', 'language'] });

tests.add('formatLang substitutes placeholders and falls back to currentString', function(assert) {
  var lang = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();

  lang.language.s = {
    1: { en: 'Hello {name} from {place}' }
  };

  assert.equal(lang.formatLang(1), 'Hello {name} from {place}');
  assert.equal(lang.formatLang(1, { name: 'A', place: 'B' }), 'Hello A from B');
  assert.equal(lang.currentString(99999), '');
}, { tags: ['unit', 'backend', 'language'] });


tests.add('isJslScriptPath accepts existing .jsl files only', function(assert) {
  var temp = PRDC_JSLAB_BACKEND_TESTS_SCRIPT_OPENER_TEST_HELPER.createTempScripts();
  try {
    var opener = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
    assert.equal(opener.files.isJslScriptPath(temp.valid), true);
    assert.equal(opener.files.isJslScriptPath(temp.invalid), false);
    assert.equal(opener.files.isJslScriptPath(path.join(temp.base, 'missing.jsl')), false);
    assert.equal(opener.files.isJslScriptPath(''), false);
  } finally {
    fs.rmSync(temp.base, { recursive: true, force: true });
  }
}, { tags: ['unit', 'backend', 'script-opener'] });

tests.add('openScriptsInEditor queues files when editor is unavailable and flush opens later', function(assert) {
  var temp = PRDC_JSLAB_BACKEND_TESTS_SCRIPT_OPENER_TEST_HELPER.createTempScripts();
  try {
    var queued = PRDC_JSLAB_BACKEND_TESTS_SCRIPT_OPENER_TEST_HELPER.createMainHarness(true);
    var opener = Object.assign(PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(), queued.main, { pending_open_scripts: [] });
    opener.windows.showEditor = queued.main.showEditor;

    assert.equal(opener.files.openScriptsInEditor([temp.valid, temp.invalid]), false);
    assert.deepEqual(opener.pending_open_scripts, [temp.valid]);
    assert.equal(opener.files.openScriptsInEditor([temp.valid]), false);
    assert.deepEqual(opener.pending_open_scripts, [temp.valid]);

    queued.main.win_editor.webContents.isLoading = function() {
      return false;
    };
    opener.files.flushPendingOpenScripts();

    assert.equal(opener.pending_open_scripts.length, 0);
    assert.equal(queued.records.show_editor_calls, 1);
    assert.equal(queued.records.editor_messages.length, 1);
    assert.equal(queued.records.editor_messages[0].action, 'open-script');
    assert.equal(queued.records.main_messages[0].action, 'set-current-path');
    assert.equal(queued.records.mark_calls, 1);
  } finally {
    fs.rmSync(temp.base, { recursive: true, force: true });
  }
}, { tags: ['unit', 'backend', 'script-opener'] });

tests.add('DevTools events focus live contents and leave a replacement sandbox debugger untouched', async function(assert) {
  const { EventEmitter } = require('node:events');
  const WindowManager = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass(null, {}, 'window-manager');
  let focused = 0, attached = 0;
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isDevToolsOpened: () => false,
    openDevTools() { this.emit('devtools-opened'); },
    devToolsWebContents: { isDestroyed: () => false, focus: () => focused++ }
  });
  let closed = false;
  const sandbox = { isDestroyed: () => closed, webContents: contents };
  const controller = { state: 'idle', async attach() { attached++; } };
  const application = {
    win_sandbox: sandbox,
    debugger: controller,
    _liveContents: win => win && !win.isDestroyed() ? win.webContents : null
  };
  const windows = new WindowManager(application);
  windows.openDevTools(sandbox);
  assert.equal(focused, 1);
  contents.emit('devtools-closed');
  await controller.ready;
  assert.equal(attached, 1);

  contents.openDevTools = () => {};
  windows.openDevTools(sandbox);
  application.win_sandbox = { isDestroyed: () => false };
  application.debugger = { async attach() { attached++; } };
  contents.emit('devtools-closed');
  closed = true;
  contents.emit('devtools-opened');
  assert.equal(focused, 1);
  assert.equal(attached, 1);
}, { tags: ['unit', 'electron', 'debugger'] });

tests.add('script opens wait for a live Editor and do not send to a replacement during focus', function(assert) {
  const temp = PRDC_JSLAB_BACKEND_TESTS_SCRIPT_OPENER_TEST_HELPER.createTempScripts();
  try {
    const fixture = PRDC_JSLAB_BACKEND_TESTS_SCRIPT_OPENER_TEST_HELPER.createMainHarness(false);
    const main = Object.assign(PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(), fixture.main, { pending_open_scripts: [] });
    const editor = main.win_editor;
    editor.webContents.isCrashed = () => true;
    main.windows.showEditor = () => assert.fail('A crashed Editor was focused.');
    assert.equal(main.files.openScriptsInEditor([temp.valid]), false);
    assert.deepEqual(main.pending_open_scripts, [temp.valid]);

    editor.webContents.isCrashed = () => false;
    main.windows.showEditor = () => { main.win_editor = undefined; };
    main.files.flushPendingOpenScripts();
    assert.deepEqual(main.pending_open_scripts, [temp.valid]);
    assert.deepEqual(fixture.records.editor_messages, []);

    main.win_editor = editor;
    main.windows.showEditor = fixture.main.showEditor;
    main.files.flushPendingOpenScripts();
    assert.equal(main.pending_open_scripts.length, 0);
    assert.deepEqual(fixture.records.editor_messages.map(message => message.data), [[temp.valid]]);
  } finally {
    fs.rmSync(temp.base, { recursive: true, force: true });
  }
});


tests.add('Electron restart waits for document approvals and honors cancellation', async function(assert) {
  const { EventEmitter } = require('node:events');
  const fixture = {};
  const instance = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const actions = [];
  let approve_editor = false;
  const contents = Object.assign(new EventEmitter(), { executeJavaScript: async source => {
    assert.ok(source.includes('confirmReload'));
    actions.push('editor');
    return approve_editor;
  } });
  instance.win_editor = { isDestroyed: () => false, webContents: contents };
  instance.windows = { confirmSimulateClose: async () => { actions.push('simulate'); return true; },
    latex_window: { confirmReload: async () => { actions.push('latex'); return true; } } };
  instance.runtime.confirmPresentationReload = async () => { actions.push('presentation'); return true; };
  fixture.electron.app.relaunch = () => actions.push('relaunch');
  fixture.electron.app.exit = () => actions.push('exit');
  await instance._restartApplication();
  assert.deepEqual(actions, ['editor']);
  approve_editor = true;
  await instance._restartApplication();
  assert.deepEqual(actions, ['editor', 'editor', 'simulate', 'latex', 'presentation', 'relaunch', 'exit']);
});

tests.add('restart continues when the script editor renderer exits without answering', async function(assert) {
  const { EventEmitter } = require('node:events');
  const fixture = {};
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const calls = [];
  let crashed = false, reject_late;
  const contents = Object.assign(new EventEmitter(), {
    isCrashed: () => crashed,
    executeJavaScript: () => new Promise((_resolve, reject) => { reject_late = reject; })
  });
  main.win_editor = { webContents: contents };
  main.windows.confirmSimulateClose = async () => true;
  main.runtime.confirmPresentationReload = async () => true;
  main._stopApplicationWork = async () => { calls.push('cleanup'); };
  fixture.electron.app.relaunch = () => calls.push('relaunch');
  fixture.electron.app.exit = () => calls.push('exit');

  const restart = main._restartApplication();
  crashed = true;
  contents.emit('render-process-gone');
  const finished = await Promise.race([restart.then(() => true), new Promise(setImmediate)]);
  reject_late(Error('Late script editor failure'));
  await restart;
  assert.equal(finished, true);
  assert.deepEqual(calls, ['cleanup', 'relaunch', 'exit']);
  assert.equal(contents.listenerCount('destroyed'), 0);
  assert.equal(contents.listenerCount('render-process-gone'), 0);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('a presentation veto leaves approved tool windows open until a later shutdown commits', async function(assert) {
  const fixture = {};
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const handlers = {}, calls = [];
  fixture.electron.ipcMain.handle = () => {};
  fixture.electron.ipcMain.on = (channel, callback) => { handlers[channel] = callback; };
  const contents = { send: (_channel, action) => calls.push(action) };
  main.win_main = { isDestroyed: () => false, webContents: contents, destroy: () => calls.push('destroy-main') };
  main.terminal_windows = new Map();
  main.windows.confirmSimulateClose = async () => true;
  main.windows.latex_window = {
    confirmReload: async () => { calls.push('approve-latex'); return true; },
    close: async () => { calls.push('close-latex'); return true; }
  };
  let allow_close = false;
  main.runtime.confirmPresentationReload = async () => { calls.push('approve-presentation'); return allow_close; };
  main.runtime.closePresentationEditors = async () => { calls.push('close-presentation'); return allow_close; };
  main._stopApplicationWork = async () => { calls.push('stop-work'); };
  main.handleMessages();

  await handlers.MainProcess({ sender: contents }, 'close-app');
  assert.deepEqual(calls, ['approve-latex', 'approve-presentation', 'app-close-canceled']);
  calls.length = 0;
  allow_close = true;
  await handlers.MainProcess({ sender: contents }, 'close-app');
  assert.deepEqual(calls, ['approve-latex', 'approve-presentation', 'stop-work', 'close-latex', 'close-presentation', 'destroy-main']);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('application shutdown still destroys windows when an editor close fails', async function(assert) {
  const fixture = {};
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const handlers = {}, calls = [];
  fixture.electron.ipcMain.on = (channel, callback) => { handlers[channel] = callback; };
  main._confirmApplicationClose = async () => true;
  main._stopApplicationWork = async () => { calls.push('stop-work'); };
  main.windows.latex_window = { close() { calls.push('close-latex'); throw Error('LaTeX window closed during shutdown'); } };
  main.runtime.closePresentationEditors = async () => { calls.push('close-presentations'); };
  main.terminal_windows = new Map();
  main.win_main = { isDestroyed: () => false, destroy: () => calls.push('destroy-main') };
  main.win_sandbox = { isDestroyed: () => false, destroy: () => calls.push('destroy-sandbox') };
  main.handleMessages();
  await handlers.MainProcess({}, 'close-app');
  assert.deepEqual(calls, ['stop-work', 'close-latex', 'close-presentations', 'destroy-main', 'destroy-sandbox']);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('application shutdown destroys an Editor whose renderer has crashed', async function(assert) {
  const fixture = {};
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const handlers = {};
  fixture.electron.ipcMain.on = (channel, callback) => { handlers[channel] = callback; };
  main._confirmApplicationClose = async () => true;
  main._stopApplicationWork = async () => {};
  main.runtime.closePresentationEditors = async () => {};
  main.terminal_windows = new Map();
  let editor_destroyed = false;
  main.win_editor = {
    isDestroyed: () => editor_destroyed,
    webContents: { isCrashed: () => true },
    send: () => {},
    destroy: () => { editor_destroyed = true; }
  };
  main.handleMessages();

  await handlers.MainProcess({}, 'close-app');
  assert.equal(editor_destroyed, true);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('Application shutdown waits for sandbox and isolated work before destroying windows', async function(assert) {
  const state = { native_timers: true };
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, state);
  const handlers = {};
  state.electron.ipcMain.handle = () => {};
  state.electron.ipcMain.on = (channel, callback) => { handlers[channel] = callback; };
  const calls = [];
  let finish_interrupt, signal_interrupt;
  let finish_latex;
  const stopped = new Promise(resolve => { finish_interrupt = resolve; });
  const started = new Promise(resolve => { signal_interrupt = resolve; });
  let sandbox_destroyed = false;
  main.win_sandbox = {
    isDestroyed: () => sandbox_destroyed,
    get webContents() {
      if(sandbox_destroyed) throw new Error('Object has been destroyed');
      return { id: 72 };
    },
    destroy() { calls.push('destroy-sandbox'); sandbox_destroyed = true; }
  };
  main.win_main = {
    isDestroyed: () => calls.includes('destroy-main'),
    destroy() { calls.push('destroy-main'); }
  };
  main.win_editor = undefined;
  main.terminal_windows = new Map();
  main._confirmApplicationClose = async () => true;
  main.debugger = { state: 'idle', interrupt() { calls.push('interrupt'); signal_interrupt(); return stopped; } };
  main.runtime.cancelOwnerTasks = id => { assert.equal(id, 72); calls.push('isolated'); };
  main.windows.latex_window = { stop() {
    calls.push('latex');
    return new Promise(resolve => { finish_latex = resolve; });
  } };
  main.pty = { killAll() { calls.push('pty'); } };
  main.handleMessages();
  const closing = handlers.MainProcess({}, 'close-app');
  await started;
  assert.deepEqual(calls, ['interrupt', 'isolated', 'latex']);
  const same_shutdown = main._stopApplicationWork();
  assert.equal(same_shutdown, main.app_shutdown);
  finish_interrupt();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['interrupt', 'isolated', 'latex']);
  finish_latex();
  await closing;
  assert.deepEqual(calls, ['interrupt', 'isolated', 'latex', 'pty', 'destroy-main', 'destroy-sandbox']);
  handlers.MainWindow({ sender: {} }, 'code-evaluated', {});
  handlers.SandboxWindow({}, 'eval-code', ['1']);
  assert.equal(main.app_shutdown_finished, true);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('a declined Electron close request tells the originating main window to resume', async function(assert) {
  const fixture = {};
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const handlers = {}, messages = [];
  fixture.electron.ipcMain.handle = () => {};
  fixture.electron.ipcMain.on = (channel, callback) => { handlers[channel] = callback; };
  const contents = { send: (...args) => messages.push(args) };
  main.win_main = { isDestroyed: () => false, webContents: contents };
  main.is_app_quitting = false;
  main.windows.confirmSimulateClose = async () => false;
  main._stopApplicationWork = () => assert.fail('Shutdown started after the document vetoed it');
  main.handleMessages();
  await handlers.MainProcess({ sender: contents }, 'close-app');
  assert.deepEqual(messages, [['MainWindow', 'app-close-canceled']]);
  assert.equal(main.app_close_pending, false);
  assert.equal(main.is_app_quitting, false);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('sandbox crash recovery waits for owned work before relaunching Electron', async function(assert) {
  let expireRenderer;
  const fixture = { set_timeout: callback => { expireRenderer = callback; } };
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const Main = main.constructor;
  const calls = [];
  let finishTasks;
  main.win_sandbox = { webContents: { isCrashed: () => true, executeJavaScript: () => assert.fail('A crashed sandbox was evaluated.') } };
  Object.assign(main.runtime, {
    cancelOwnerTasks: id => {
      calls.push(['tasks', id]);
      return new Promise(resolve => { finishTasks = resolve; });
    },
    releaseWindowRenderers: () => {
      calls.push('windows');
      return new Promise(() => {});
    }
  });
  main.pty = { killAll: () => calls.push('pty') };
  fixture.electron.app.relaunch = () => calls.push('relaunch');
  fixture.electron.app.exit = code => calls.push(['exit', code]);

  const recovering = main._recoverFromRendererCrash(42);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [['tasks', 42], 'windows']);
  expireRenderer();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, [['tasks', 42], 'windows']);
  } finally {
    finishTasks();
    await recovering;
  }
  assert.deepEqual(calls, [['tasks', 42], 'windows', 'pty', 'relaunch', ['exit', 1]]);

  const cli = Object.assign(Object.create(Main.prototype), { cli_mode: true });
  cli._stopApplicationWork = async () => {};
  await cli._recoverFromRendererCrash();
  assert.deepEqual(calls.slice(5), [['exit', 1]]);
});

tests.add('queued Editor, Assistant, and Simulate messages skip retired renderers', function(assert) {
  const fixture = {};
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const listeners = {};
  fixture.electron.ipcMain.on = (name, listener) => { listeners[name] = listener; };
  main.handleMessages();
  const received = [];
  let closed = false;
  const contents = { isCrashed: () => closed, send: (...args) => received.push(args) };
  const win = { isDestroyed: () => false, webContents: contents, send: contents.send };
  main.win_editor = main.win_assistant = main.win_simulate = win;
  for(const target of ['EditorWindow', 'AssistantWindow', 'SimulateWindow']) {
    listeners[target]({}, 'update', 1);
  }
  assert.equal(received.length, 3);
  closed = true;
  for(const target of ['EditorWindow', 'AssistantWindow', 'SimulateWindow']) {
    listeners[target]({}, 'update', 2);
  }
  assert.equal(received.length, 3);
  main.win_editor = undefined;
  listeners.EditorWindow({}, 'update', 3);
  assert.equal(received.length, 3);
});

tests.add('Assistant renderer context reads retire when their owning windows close', async function(assert) {
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  let rejectRead;
  const waiting = new Promise((_resolve, reject) => { rejectRead = reject; });
  const win = { webContents: { executeJavaScript: () => waiting } };
  main.win_main = win;
  main.win_editor = undefined;
  assert.equal(await main._readEditorAssistantContext(), null);
  const pending = main._readMainAssistantContext();
  main.win_main = undefined;
  rejectRead(Error('Object has been destroyed'));
  assert.equal(await pending, null);
});

tests.add('an Assistant confirmation cannot edit a replacement Editor renderer', async function(assert) {
  const fixture = {};
  const Main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass(undefined, fixture);
  const main = Object.create(Main.prototype);
  main.currentString = id => String(id);
  main.win_assistant = { webContents: {} };
  let confirm, edits = 0, focuses = 0;
  fixture.electron.dialog.showMessageBox = () => new Promise(resolve => { confirm = resolve; });
  const editor = () => ({ webContents: { async executeJavaScript() { edits++; } } });
  main.win_editor = editor();
  main.windows = { showEditor: () => { focuses++; } };
  const stale = main._replaceAssistantSelection('stale');
  main.win_editor = editor();
  confirm({ response: 0 });
  assert.equal((await stale).applied, false);
  assert.equal(edits, 0);
  assert.equal(focuses, 0);

  const current = main._replaceAssistantSelection('current');
  confirm({ response: 0 });
  assert.equal((await current).applied, true);
  assert.equal(edits, 1);
  assert.equal(focuses, 1);
});

tests.add('console requests release their renderer listeners on replies and sandbox replacement', async function(assert) {
  const { EventEmitter } = require('node:events');
  const deadlines = new Set();
  const fixture = {
    set_timeout: callback => { deadlines.add(callback); return callback; },
    clear_timeout: callback => deadlines.delete(callback)
  };
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const handlers = {};
  const ipc = fixture.electron.ipcMain;
  const bus = new EventEmitter();
  ipc.handle = (name, handler) => { handlers[name] = handler; };
  ipc.on = bus.on.bind(bus);
  ipc.once = bus.once.bind(bus);
  main.handleMessages();
  const sender = new EventEmitter();
  const requests = [];
  const sandbox = Object.assign(new EventEmitter(), {
    send(channel, action, data) { requests.push({ channel, action, data }); }
  });
  main.win_sandbox = { webContents: sandbox, send: sandbox.send };
  const preview = handlers['get-console-preview'];
  const calls = Array.from({ length: 20 }, () => preview({ sender }, 'sample'));
  assert.equal(requests.length, 20);
  assert.equal(sandbox.listenerCount('destroyed'), 1);
  assert.equal(sender.listenerCount('render-process-gone'), 1);
  const id = requests[0].data.request_id;
  bus.emit('JSLAB_CONSOLE_RESULT', { sender }, id, { success: true, value: 'wrong renderer' });
  bus.emit('JSLAB_CONSOLE_RESULT', { sender: sandbox }, id, { success: true, value: 42 });
  assert.deepEqual(await calls[0], { success: true, value: 42 });

  sandbox.emit('destroyed');
  for(const pending of calls.slice(1)) {
    assert.deepEqual(await Promise.race([pending, new Promise(setImmediate)]), { success: false });
  }
  assert.equal(sender.listenerCount('render-process-gone'), 0);
  assert.equal(sandbox.listenerCount('render-process-gone'), 0);
  assert.equal(deadlines.size, 0);
  assert.equal(bus.listenerCount('JSLAB_CONSOLE_RESULT'), 1);

  const replacement = Object.assign(new EventEmitter(), { send() {} });
  main.win_sandbox = { webContents: replacement };
  const completion = handlers['is-console-expression-complete']({ sender }, 'foo()');
  assert.equal(deadlines.size, 1);
  for(const expire of deadlines) expire();
  assert.equal(await completion, undefined);
  assert.equal(deadlines.size, 0);
  assert.equal(replacement.listenerCount('destroyed'), 0);
  assert.equal(sender.listenerCount('destroyed'), 0);

  const last = preview({ sender }, 'sample');
  sender.emit('render-process-gone');
  assert.deepEqual(await last, { success: false });
  assert.equal(deadlines.size, 0);
  assert.equal(replacement.listenerCount('destroyed'), 0);
});

tests.add('Simulate workspace requests settle when a renderer crashes or sending fails', async function(assert) {
  const { EventEmitter } = require('node:events');
  const fixture = { native_timers: true };
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const handlers = {};
  fixture.electron.ipcMain.handle = (name, handler) => { handlers[name] = handler; };
  main.handleMessages();
  const simulate = new EventEmitter();
  const sandbox = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    send() {}
  });
  main.win_simulate = { webContents: simulate };
  main.win_sandbox = { webContents: sandbox };
  const resolve = handlers.JSLAB_SIMULATE_RESOLVE;
  try {
    for(const renderer of [sandbox, simulate]) {
      const pending = resolve({ sender: simulate }, 'variable');
      renderer.emit('render-process-gone');
      const result = await Promise.race([pending, new Promise(setImmediate)]);
      assert.equal(result?.success, false);
      assert.equal(result.error, main.currentString(778));
      for(const owner of [sandbox, simulate]) {
        assert.equal(owner.listenerCount('render-process-gone'), 0);
        assert.equal(owner.listenerCount('destroyed'), 0);
      }
    }
    const messages = [];
    sandbox.send = (...args) => messages.push(args);
    const animation = handlers.JSLAB_SIMULATE_ANIMATION({ sender: simulate }, { model_name: 'Retired' });
    const rejected = assert.rejects(animation, new RegExp(main.currentString(778)));
    simulate.emit('destroyed');
    await rejected;
    const id = messages[0][2].id;
    assert.deepEqual(messages.map(args => [args[1], args[2].id]), [
      ['simulate-animation', id], ['simulate-animation-cancel', id]
    ]);
    const binding = resolve({ sender: simulate }, { expression: 'liveValue', request_id: 'owning-request' });
    assert.equal(messages.at(-1)[1], 'simulate-resolve');
    assert.equal(messages.at(-1)[2].expression, 'liveValue');
    assert.equal(messages.at(-1)[2].request_id, 'owning-request');
    simulate.emit('render-process-gone');
    assert.equal((await binding).success, false);
    sandbox.send = () => { throw Error('Transport failed'); };
    await assert.rejects(resolve({ sender: simulate }, 'variable'), /Transport failed/);
    assert.equal(sandbox.listenerCount('destroyed'), 0);
    assert.equal(simulate.listenerCount('destroyed'), 0);
  } finally {
    sandbox.emit('destroyed');
    simulate.emit('destroyed');
  }
});

tests.add('Simulate automation retires operations when either renderer exits', async function(assert) {
  const { EventEmitter } = require('node:events');
  const fixture = {};
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const handlers = {};
  const listeners = {};
  fixture.electron.ipcMain.handle = (name, handler) => { handlers[name] = handler; };
  fixture.electron.ipcMain.on = (name, listener) => { listeners[name] = listener; };
  main.handleMessages();
  const sandbox = new EventEmitter();
  const actions = [];
  let started;
  const simulate = Object.assign(new EventEmitter(), { send(_channel, action, data) {
    actions.push(action);
    if(action === 'automation') started(data.id);
  } });
  const win = Object.assign(new EventEmitter(), { webContents: simulate, send: simulate.send, isDestroyed: () => false });
  main.win_sandbox = { webContents: sandbox };
  main.win_simulate = win;
  main.files.resolveSimulateProject = async () => ({ success: true, file: 'Test.jslmo' });
  main.windows.getSimulateWindow = async () => win;
  main.windows.focusFeatureWindow = () => true;
  const run = handlers.JSLAB_SIMULATE_AUTOMATION;
  try {
    for(const renderer of [sandbox, simulate]) {
      actions.length = 0;
      const sent = new Promise(resolve => { started = resolve; });
      const pending = run({ sender: sandbox }, { request_id: 'request' });
      await Promise.race([sent, pending.then(() => assert.fail('Operation settled before it was sent'))]);
      renderer.emit('render-process-gone');
      const result = await Promise.race([pending, new Promise(setImmediate)]);
      assert.equal(result?.success, false);
      assert.equal(result.error, main.currentString(675));
      assert.deepEqual(actions, renderer === sandbox ? ['automation', 'automation-cancel'] : ['automation']);
      assert.equal(main.simulate_automation_pending.size, 0);
      assert.equal(sandbox.listenerCount('render-process-gone'), 0);
      assert.equal(simulate.listenerCount('render-process-gone'), 0);
    }

    const sent = new Promise(resolve => { started = resolve; });
    const pending = run({ sender: sandbox }, { request_id: 'request' });
    const id = await sent;
    const reply = listeners.JSLAB_SIMULATE_AUTOMATION_RESULT;
    reply({ sender: sandbox }, { id, success: true, value: 'foreign reply' });
    assert.equal(main.simulate_automation_pending.size, 1);
    reply({ sender: simulate }, { id, success: true, value: 'current reply' });
    assert.equal((await pending).value, 'current reply');
    assert.equal(main.simulate_automation_pending.size, 0);
    assert.equal(win.listenerCount('closed'), 0);
  } finally {
    win.emit('closed');
  }
});

tests.add('A capture finishing after its main window closes skips native delivery', async function(assert) {
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  let finish_capture;
  const capture = new Promise(resolve => { finish_capture = resolve; });
  let destroyed = false;
  main.win_main = {
    isDestroyed: () => destroyed,
    get webContents() {
      if(destroyed) throw new Error('Object has been destroyed');
      return { capturePage: () => capture };
    }
  };
  const pending = main._captureMainPage(() => assert.fail('Capture reached a closed renderer'));
  destroyed = true;
  finish_capture({});
  await pending;
}, { tags: ['unit', 'backend', 'main'] });

tests.add('Native printing distinguishes a closed renderer from a live print failure', async function(assert) {
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  let destroyed = false;
  let reject_print;
  const contents = {
    isDestroyed: () => destroyed,
    printToPDF: () => new Promise((_resolve, reject) => { reject_print = reject; })
  };
  const pending = main.files._printToPdf(contents, {});
  destroyed = true;
  reject_print(new Error('Object has been destroyed'));
  assert.equal(await pending, false);
  assert.equal(await main.files._printToPdf(contents, {}), false);
  destroyed = false;
  const failed = assert.rejects(main.files._printToPdf(contents, {}), /printer failed/);
  reject_print(new Error('printer failed'));
  await failed;
}, { tags: ['unit', 'backend', 'main'] });

tests.add('LaTeX close finishing after the editor is replaced only cleans up the original project', async function(assert) {
  const LatexWindow = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass(undefined, {}, 'latex-editor-window');
  const editor = Object.create(LatexWindow.prototype);
  const actions = [];
  let finish_cleanup;
  const cleanup = new Promise(resolve => { finish_cleanup = resolve; });
  editor.project = {
    async dispose() {
      actions.push('original cancel');
      await cleanup;
      actions.push('original preview');
    }
  };
  editor.window = { isDestroyed: () => true, close() { assert.fail('The original window was destroyed'); } };
  const closing = editor.request('close', []);
  editor.window = { close() { assert.fail('A stale request closed the replacement editor'); } };
  editor.project = { async dispose() { assert.fail('A stale request cleared the replacement project'); } };
  finish_cleanup();
  await closing;
  assert.deepEqual(actions, ['original cancel', 'original preview']);
  assert.equal(editor.allow_close, undefined);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('LaTeX closes once when its renderer crashes during a close prompt', async function(assert) {
  const { EventEmitter } = require('node:events');
  const prompts = [];
  const fixture = {
    BrowserWindow:

      /**
       * Models a native LaTeX window while its close prompt or load request is pending.
       */
      class extends EventEmitter {

      /**
       * Creates the renderer event source and starts in the live window state.
       */
      constructor() {
        super();
        this.destroyed = false;
        this.webContents = Object.assign(new EventEmitter(), {
          isDestroyed: () => this.destroyed,
          isCrashed: () => this.crashed,
          setWindowOpenHandler() {},
          send: channel => prompts.push(channel)
        });
      }

      /**
       * Accepts menu setup without displaying a native menu.
       * @returns {void}
       */
      setMenu() {}

      /**
       * Holds the document load open so the fixture can reject it after close.
       * @returns {Promise<void>}
       */
      loadFile() { return new Promise((_resolve, reject) => { this.reject_load = reject; }); }

      /**
       * Reports whether the window fixture has completed destruction.
       * @returns {boolean}
       */
      isDestroyed() { return this.destroyed; }

      /**
       * Emits the native close event and destroys the window when the event is accepted.
       * @returns {void}
       */
      close() {
        let prevented = false;
        this.emit('close', { preventDefault() { prevented = true; } });
        if(!prevented) this.destroy();
      }

      /**
       * Marks the window destroyed once and emits its closed event.
       * @returns {void}
       */
      destroy() {
        assert.equal(this.destroyed, false);
        this.destroyed = true;
        this.emit('closed');
      }
    }
  };
  const LatexWindow = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.loadMainClass(undefined, fixture, 'latex-editor-window');
  const editor = new LatexWindow({ store: {}, currentString: () => 'LaTeX Editor' });
  editor.show();
  await editor.request('ready', []);
  const win = editor.window;
  let finish_cleanup;
  const cleanup = new Promise(resolve => { finish_cleanup = resolve; });
  editor.project.dispose = () => cleanup;
  const closing = editor.close();
  assert.equal(editor.close(), closing);
  win.close();
  assert.deepEqual(prompts, ['JSLAB_LATEX_CLOSE']);
  win.crashed = true;
  win.webContents.emit('render-process-gone');
  let closed = false;
  void closing.then(() => { closed = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, false);
  finish_cleanup();
  assert.equal(await closing, true);
  assert.equal(editor.window, null);
  win.reject_load(Error('Window closed during load'));
  await new Promise(resolve => setImmediate(resolve));
}, { tags: ['unit', 'backend', 'main'] });

tests.add('Simulate and Presentation confirmations ignore a destroyed renderer and propagate live errors', async function(assert) {
  const { EventEmitter } = require('node:events');
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  for(const feature of ['simulate', 'presentation']) {
    let destroyed = false;
    let entered;
    const started = new Promise(resolve => { entered = resolve; });
    let reject_prompt;
    const contents = Object.assign(new EventEmitter(), {
      isDestroyed: () => destroyed,
      getURL: () => 'file:///presentation-editor.html',
      executeJavaScript: () => {
        entered();
        return new Promise((_resolve, reject) => { reject_prompt = reject; });
      }
    });
    const win = {
      isDestroyed: () => destroyed,
      get webContents() {
        if(destroyed) throw Error('Object has been destroyed');
        return contents;
      },
      simulate_ready: Promise.resolve()
    };
    main.sandbox_sub_wins = { presentation: win };
    const confirm = () => feature === 'simulate' ? main.windows.confirmSimulateClose(win) : main.runtime.confirmPresentationReload();
    const pending = confirm();
    await started;
    destroyed = true;
    reject_prompt(Error('Object has been destroyed'));
    assert.equal(await pending, true);

    destroyed = false;
    contents.executeJavaScript = async () => { throw Error('Live confirmation failed'); };
    await assert.rejects(confirm(), /Live confirmation failed/);
    contents.executeJavaScript = async () => false;
    assert.equal(await confirm(), false);
  }
}, { tags: ['unit', 'backend', 'main'] });

tests.add('Simulate shutdown confirmation releases a renderer that exits during startup or prompting', async function(assert) {
  const { EventEmitter } = require('node:events');
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  for(const during_startup of [true, false]) {
    let load, finish, entered;
    const prompting = new Promise(resolve => { entered = resolve; });
    let prompt_calls = 0;
    const contents = Object.assign(new EventEmitter(), { executeJavaScript() {
      prompt_calls++;
      entered();
      return new Promise(resolve => { finish = resolve; });
    } });
    const win = { webContents: contents, simulate_ready: new Promise(resolve => { load = resolve; }) };
    const pending = main.windows.confirmSimulateClose(win);
    assert.equal(main.windows.confirmSimulateClose(win), pending);
    if(!during_startup) {
      load();
      await prompting;
    }
    contents.emit('render-process-gone');
    const result = await Promise.race([pending, new Promise(setImmediate)]);
    load();
    await new Promise(setImmediate);
    finish?.(false);
    await pending;
    assert.equal(result, true);
    assert.equal(prompt_calls, during_startup ? 0 : 1);
    assert.equal(win.simulate_close_confirmation, null);
    assert.equal(contents.listenerCount('render-process-gone'), 0);
  }
}, { tags: ['unit', 'backend', 'main'] });

tests.add('Presentation confirmation advances when its renderer exits without answering', async function(assert) {
  const { EventEmitter } = require('node:events');
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  let reject_late;
  const contents = Object.assign(new EventEmitter(), {
    getURL: () => 'file:///presentation-editor.html',
    executeJavaScript: () => new Promise((_resolve, reject) => { reject_late = reject; })
  });
  const next = Object.assign(new EventEmitter(), {
    getURL: () => 'file:///presentation-editor.html', executeJavaScript: async () => false
  });
  main.sandbox_sub_wins = { first: { webContents: contents }, second: { webContents: next } };
  const confirmation = main.runtime.confirmPresentationReload();
  contents.emit('render-process-gone');
  const released = await Promise.race([confirmation, new Promise(setImmediate)]);
  contents.isCrashed = () => true;
  reject_late(Error('Late renderer shutdown error'));
  await confirmation;
  assert.equal(released, false);
  for(const renderer of [contents, next]) {
    assert.equal(renderer.listenerCount('destroyed'), 0);
    assert.equal(renderer.listenerCount('render-process-gone'), 0);
  }
}, { tags: ['unit', 'backend', 'main'] });

tests.add('Presentation close resolves when its renderer exits during confirmation', async function(assert) {
  const { EventEmitter } = require('node:events');
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain();
  for(const event of ['destroyed', 'render-process-gone']) {
    const contents = Object.assign(new EventEmitter(), {
      isDestroyed: () => false,
      getURL: () => 'file:///presentation-editor.html'
    });
    const win = Object.assign(new EventEmitter(), {
      webContents: contents,
      isDestroyed: () => false,
      close() { contents.emit(event); }
    });
    main.sandbox_sub_wins = { presentation: win };
    assert.equal(await main.runtime.closePresentationEditors(), true);
    assert.equal(win.listenerCount('closed'), 0);
    assert.equal(win.listenerCount('presentation-close-cancelled'), 0);
    assert.equal(contents.listenerCount('destroyed'), 0);
    assert.equal(contents.listenerCount('render-process-gone'), 0);
  }
}, { tags: ['unit', 'backend', 'main'] });

tests.add('Callbacks from a replaced sandbox cannot open windows or alter the new sandbox state', async function(assert) {
  const { EventEmitter } = require('node:events');
  const calls = [];
  const state = {
    Debugger:

      /**
       * Provides a debugger whose readiness can be completed after replacement.
       */
      class {

      /**
       * Captures debugger callbacks and holds startup ready until the test releases it.
       * @param {Object} _contents Renderer contents supplied by the host.
       * @param {Object} callbacks State and interruption callbacks.
       */
      constructor(_contents, callbacks) {
        this.callbacks = callbacks;
        this.ready = new Promise(resolve => { this.finish = resolve; });
      }

      /**
       * Records a restored breakpoint on the debugger instance.
       * @returns {Promise<void>}
       */
      async setBreakpoint() { calls.push('breakpoint'); }
    },
    BrowserWindow:

      /**
       * Models sandbox windows that can emit events after their replacement.
       */
      class extends EventEmitter {

      /**
       * Creates the renderer event source and captures its window-open handler.
       */
      constructor() {
        super();
        this.webContents = Object.assign(new EventEmitter(), {
          setWindowOpenHandler: handler => { this.window_open = handler; }
        });
      }

      /**
       * Keeps the fixture live so the test can isolate the ownership check.
       * @returns {boolean}
       */
      isDestroyed() { return false; }

      /**
       * Accepts sandbox menu setup without displaying a native menu.
       * @returns {void}
       */
      setMenu() {}

      /**
       * Accepts the renderer load request without launching Electron.
       * @returns {void}
       */
      loadFile() {}
    }
  };
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, state);
  main.cli_mode = true;
  main.windows.bindAttentionReset = () => {};
  main.store = { get: () => ({ breakpoints: [{ path: 'original.jsl' }] }) };
  main.automation = {
    ready: false,
    complete: () => calls.push('complete'),
    reset: () => calls.push('reset'),
    captureConsole: () => calls.push('console')
  };
  main.runtime.createSandboxWindow();
  const original = main.win_sandbox;
  const original_debugger = main.debugger;
  const ready = main._on_sandbox_ready();
  main.runtime.createSandboxWindow();

  const child = { isDestroyed: () => false, destroy: () => calls.push('destroy') };
  original.webContents.emit('did-create-window', child, { frameName: 'stale' });
  original.webContents.emit('destroyed');
  original.webContents.emit('did-start-loading');
  original.webContents.emit('console-message', { level: 'debug', message: 'stale' });
  main.automation.active_id = 'new-execution';
  original_debugger.callbacks.interrupted(null, {});
  original_debugger.finish();
  await ready;
  assert.deepEqual(calls, ['destroy']);
  assert.equal(main.automation.ready, false);
  assert.equal(original.window_open({}).action, 'deny');
  assert.equal(main.win_sandbox.window_open({}).action, 'allow');
  assert.equal(Object.hasOwn(main.sandbox_sub_wins, 'stale'), false);

  const notifications = [];
  const opener = main.win_sandbox.webContents;
  opener.send = (...message) => notifications.push(message);
  for(const action of ['closed', 'failed', 'crashed']) {
    const window = Object.assign(new EventEmitter(), {
      webContents: new EventEmitter(),
      isDestroyed() { return Boolean(this.destroyed); },
      setMenu() {},
      destroy() {
        assert.equal(this.isDestroyed(), false);
        this.destroyed = true;
        this.emit('closed');
      }
    });
    opener.emit('did-create-window', window, { frameName: action });
    window.webContents.emit('did-fail-load', {}, -3, 'aborted', '', true);
    window.webContents.emit('did-fail-load', {}, -6, 'missing subframe', '', false);
    assert.equal(window.isDestroyed(), false);
    if(action === 'closed') window.destroy();
    if(action === 'failed') window.webContents.emit('did-fail-load', {}, -6, 'missing main page', '', true);
    if(action === 'crashed') window.webContents.emit('render-process-gone');
    assert.equal(window.isDestroyed(), true);
    assert.equal(Object.hasOwn(main.sandbox_sub_wins, action), false);
  }
  assert.deepEqual(notifications, [
    ['SandboxWindow', 'window-closed', 'closed'],
    ['SandboxWindow', 'window-closed', { wid: 'failed', load_failed: true }],
    ['SandboxWindow', 'window-closed', 'crashed']
  ]);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('Isolated task cleanup uses the original owner ID and releases the task after a close failure', async function(assert) {
  const { EventEmitter } = require('node:events');
  let finish_start;
  let close_calls = 0;
  const fixture = {
    Session:

      /**
       * Models an isolated runtime with deferred startup and a failed first close.
       */
      class {

      /**
       * Holds startup until the test has delivered the owner destruction event.
       * @returns {Promise<void>}
       */
      start() { return new Promise(resolve => { finish_start = resolve; }); }

      /**
       * Records close attempts and simulates a failure on the first call.
       * @returns {Promise<void>}
       */
      async close() {
        if(++close_calls === 1) throw Error('Runtime close failed');
      }
    }
  };
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, fixture);
  const owner = new EventEmitter();
  let destroyed = false;
  Object.defineProperty(owner, 'id', {
    get() {
      if(destroyed) throw Error('Object has been destroyed');
      return 42;
    }
  });
  const request = { id: 'task', source: '() => 42', args: [] };
  const running = main.runtime.runTask(owner, request);
  const failed = assert.rejects(running, /Runtime close failed/);
  destroyed = true;
  owner.emit('destroyed');
  assert.equal(main.runtime.jobs.get('task').cancelled, true);
  finish_start();
  await failed;
  assert.equal(main.runtime.jobs.size, 0);

  const retry = main.runtime.runTask(Object.assign(new EventEmitter(), { id: 44 }), request);
  const stopped = main.runtime.cancelTask(44, 'task');
  finish_start();
  assert.equal((await stopped).stopped, true);
  assert.equal((await retry).interrupted, true);
  assert.equal(close_calls, 2);
  assert.equal(main.runtime.jobs.size, 0);

  const crashed = Object.assign(new EventEmitter(), { id: 45 });
  const abandoned = main.runtime.runTask(crashed, request);
  crashed.emit('render-process-gone');
  assert.equal(main.runtime.jobs.get('task').cancelled, true);
  assert.equal(crashed.listenerCount('destroyed'), 0);
  finish_start();
  assert.equal((await abandoned).interrupted, true);

  const reloaded = main.runtime.runTask(crashed, request);
  crashed.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
  crashed.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
  assert.equal(main.runtime.jobs.get('task').cancelled, false);
  crashed.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.equal(main.runtime.jobs.get('task').cancelled, true);
  assert.equal(crashed.listenerCount('did-start-navigation'), 0);
  finish_start();
  assert.equal((await reloaded).interrupted, true);
  assert.equal(main.runtime.jobs.size, 0);
}, { tags: ['unit', 'backend', 'main'] });

tests.add('a sandbox reset aborts its LaTeX builds and waits for cleanup before replacing the renderer', async function(assert) {
  const main = PRDC_JSLAB_ELECTRON_TESTS_MAIN_PROCESS_HELPER.createMain(undefined, { native_timers: true });
  const owner = { id: 21 };
  const sandbox = { webContents: owner, isDestroyed: () => false, destroy() { replaced = true; } };
  main.win_sandbox = sandbox;
  main.sandbox_sub_wins = {};
  main.sandbox_reload_active = true;
  main.runtime.cancelOwnerTasks = async () => {};
  main.runtime.interruptAndReleaseRenderers = async () => {};
  main.runtime.createSandboxWindow = () => {};
  const controller = new AbortController();
  const other = new AbortController();
  let finish, replaced = false;
  const build = new Promise(resolve => { finish = resolve; });
  main.workspace_latex_builds = new Map([
    ['owned', { owner, controller, build }],
    ['other', { owner: { id: 22 }, controller: other, build: Promise.resolve() }]
  ]);

  const reset = main.runtime._resetSandbox(sandbox, owner);
  try {
    assert.equal(controller.signal.aborted, true);
    assert.equal(other.signal.aborted, false);
    assert.equal(await main._compileWorkspaceLatex(owner, 'fixture.tex', 'late'), false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(replaced, false);
  } finally {
    finish();
    await reset;
  }
  assert.equal(replaced, true);
}, { tags: ['unit', 'electron'] });

exports.MODULE_TESTS = tests;
