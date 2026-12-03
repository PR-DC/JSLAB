/**
 * @file JSLAB init-sandbox smoke tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for init sandbox test fixtures.
 */
class PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER {

  /**
   * Waits for tick.
   * @returns {Promise}
   */
  static waitTick() {
    return new Promise(function(resolve) {
      setTimeout(resolve, 0);
    });
  }

  /**
   * Executes init sandbox.
   * @param {Object} [options] Options.
   * @returns {Object}
   */
  static executeInitSandbox(options = {}) {
    var source = fs.readFileSync(path.join(__dirname, '..', 'init-sandbox.js'), 'utf8');
    var records = {
      language_ctor_arg: null,
      jsl_ctor_args: null,
      tester_ctor_arg: null,
      tester_runs: 0,
      console_errors: [],
      suite_reports: [],
      startup_events: [],
      replayed_messages: []
    };

    var context = {
      config: { TEST: !!options.test_mode },
      console: {
        error: function(err) {
          records.console_errors.push(err);
        }
      },
      process: {
        argv: [
          'node',
          'sandbox',
          '--app-path=C:\\Electron\\JSLAB\\js',
          '--packed=' + (options.packed === false ? 'false' : 'true')
        ]
      },
      require: function(module_path) {
        if(module_path === 'electron') {
          return {
            ipcRenderer: {
              on: function(channel, listener) {
                records.message_listener = listener;
              },
              removeListener: function(channel, listener) {
                if(records.message_listener === listener) {
                  records.message_listener = null;
                }
              },
              emit: function(...args) {
                records.replayed_messages.push(args);
              },
              send: function(channel, payload) {
                if(channel.startsWith('JSLAB_SANDBOX_')) {
                  records.startup_events.push({ channel, payload });
                }
                if(channel !== 'JSLAB_TEST_RESULT') {
                  return;
                }
                records.suite_reports.push({
                  channel: channel,
                  payload: payload
                });
              }
            }
          };
        }
        if(module_path === '../js/backend-electron/renderer-startup.js') {
          return { PRDC_JSLAB_ELECTRON_RENDERER_STARTUP: { filterElectronWarnings() {} } };
        }
        if(module_path === '../js/other-shared/init-config.js') {
          return {};
        }
        if(module_path === '../js/backend-electron/storage') {
          return { PRDC_JSLAB_ELECTRON_STORAGE: Map };
        }
        if(module_path === '../js/other-shared/language') {
          return {
            PRDC_JSLAB_LANGUAGE:

/**
 * Class for anonymous fixture.
 */
class {

  /**
   * Initializes the instance.
   * @param {Object} store Application storage.
   */
  constructor(store) {
    records.language_ctor_arg = store;
  }
}
          };
        }
        if(module_path === '../js/sandbox/jslab-env-electron') {
          return { PRDC_JSLAB_ENV:

            /**
             * Substitutes the native environment during renderer startup.
             */
            class {} };
        }
        if(module_path === '../js/sandbox/jslab') {
          return {
            PRDC_JSLAB_LIB:

/**
 * Class for anonymous fixture.
 */
class {

  /**
   * Initializes the instance.
   * @param {*} app_path App path.
   * @param {*} packed Packed.
   */
  constructor(app_path, packed) {
    records.jsl_ctor_args = [app_path, packed];
    this.config = { TEST: !!options.test_mode };
    this.context = { console: {} };
    this._console = {
      error: function(err) {
        records.console_errors.push(err);
      }
    };
  }
}
          };
        }
        if(module_path === '../js/sandbox/jslab-wasm-loader') {
          return { initializeWasm: options.initialize_wasm || function() {
            return Promise.resolve();
          } };
        }
        if(module_path.endsWith('/build/wasm/native/native_module.js') ||
            module_path.endsWith('/build/wasm/native/alpha_shape_3d.js')) {
          return function() {};
        }
        if(module_path === '../js/other-shared/tester.js' ||
            /[\\/]js[\\/]other-shared[\\/]tester\.js$/i.test(module_path)) {
          return {
            PRDC_JSLAB_TESTER:

/**
 * Class for anonymous fixture.
 */
class {

  /**
   * Initializes the instance.
   * @param {*} folder Folder.
   */
  constructor(folder) {
    records.tester_ctor_arg = folder;
  }

  /**
   * Runs tests.
   * @returns {*}
   */
  runTests() {
    records.tester_runs += 1;
    if(options.reject_tests) {
      return Promise.reject(new Error('test failure'));
    }
    return Promise.resolve({ passed: 1 });
  }
}
          };
        }
        throw new Error('Unexpected require path: ' + module_path);
      }
    };
    context.globalThis = context;

    vm.runInNewContext(source, context, { filename: 'init-sandbox.js' });
    return { context, records };
  }
}


const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { PRDC_JSLAB_TESTS } = require("../../other-shared/tester");
var tests = new PRDC_JSLAB_TESTS();


tests.add('init-sandbox builds language and jsl with parsed app-path/packed args', async function(assert) {
  var run = PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.executeInitSandbox({ test_mode: false, packed: true });
  await PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.waitTick();

  assert.equal(typeof run.records.language_ctor_arg.get, 'function');
  assert.deepEqual(run.records.jsl_ctor_args, ['C:\\Electron\\JSLAB', true]);
  assert.equal(run.records.tester_runs, 0);
  assert.ok(run.context.language);
}, { tags: ['unit', 'init'] });

tests.add('init-sandbox launches tester when TEST mode is enabled', async function(assert) {
  var run = PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.executeInitSandbox({ test_mode: true, packed: false });
  await PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.waitTick();

  assert.equal(run.records.tester_ctor_arg, 'sandbox');
  assert.equal(run.records.tester_runs, 1);
  assert.deepEqual(run.records.jsl_ctor_args, ['C:\\Electron\\JSLAB', false]);
  assert.equal(run.records.suite_reports.length, 1);
  assert.equal(run.records.suite_reports[0].channel, 'JSLAB_TEST_RESULT');
  assert.equal(run.records.suite_reports[0].payload.folder, 'sandbox');
}, { tags: ['unit', 'init'] });

tests.add('init-sandbox reports tester failures through jsl console', async function(assert) {
  var run = PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.executeInitSandbox({ test_mode: true, reject_tests: true });
  await PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.waitTick();

  assert.equal(run.records.tester_runs, 1);
  assert.ok(run.records.console_errors.length > 0);
  assert.ok(String(run.records.console_errors[0]).toLowerCase().includes('test failure'));
  assert.equal(run.records.suite_reports.length, 1);
  assert.equal(run.records.suite_reports[0].payload.folder, 'sandbox');
  assert.ok(String(run.records.suite_reports[0].payload.error).toLowerCase().includes('test failure'));
}, { tags: ['unit', 'init'] });

tests.add('sandbox waits for WASM before constructing the runtime and replaying early IPC', async function(assert) {
  var resolve_wasm;
  var run = PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.executeInitSandbox({ initialize_wasm: function() {
    return new Promise(function(resolve) {
      resolve_wasm = resolve;
    });
  } });
  await PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.waitTick();
  assert.equal(run.records.jsl_ctor_args, null);
  assert.equal(run.records.startup_events.length, 0);
  run.records.message_listener({}, 'evaluate-code', '1 + 1');
  assert.equal(run.records.replayed_messages.length, 0);
  resolve_wasm();
  await PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.waitTick();
  assert.ok(run.records.jsl_ctor_args);
  assert.equal(run.records.replayed_messages[0][2], 'evaluate-code');
  assert.equal(run.records.replayed_messages[0][3], '1 + 1');
  assert.equal(run.records.startup_events[0].channel, 'JSLAB_SANDBOX_READY');
  assert.equal(run.records.message_listener, null);
}, { tags: ['unit', 'init', 'wasm'] });

tests.add('sandbox reports WASM failure without constructing a workspace', async function(assert) {
  var run = PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.executeInitSandbox({ initialize_wasm: function() {
    return Promise.reject(new Error('Required bundle failed'));
  } });
  await PRDC_JSLAB_ELECTRON_TESTS_INIT_SANDBOX_HELPER.waitTick();
  assert.equal(run.records.jsl_ctor_args, null);
  assert.equal(run.records.startup_events[0].channel, 'JSLAB_SANDBOX_FAILED');
  assert.ok(run.records.startup_events[0].payload.includes('Required bundle failed'));
  assert.equal(run.records.message_listener, null);
}, { tags: ['unit', 'init', 'wasm'] });

exports.MODULE_TESTS = tests;
