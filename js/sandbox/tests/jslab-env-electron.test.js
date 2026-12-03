/**
 * @file JSLAB electron environment tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for jslab env electron test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER {

  /**
   * Supplies the renderer's captured timers for window readiness checks.
   * @param {Object} records Records of polls and canceled timers.
   * @returns {Object} Timer methods for the test sandbox.
   */
  static windowTimers(records) {
    return {
      _setInterval(callback) {
        records.poll_ready = callback;
        records.interval_id = (records.interval_id || 0) + 1;
        return records.interval_id;
      },
      _clearInterval(id) {
        records.cleared_interval = id;
        records.cleared_intervals = (records.cleared_intervals || []).concat(id);
      }
    };
  }

  /**
   * Loads env class.
   * @param {*} runtime_scope Runtime scope.
   * @param {Object} [records] Records.
   * @returns {*}
   */
  static loadEnvClass(runtime_scope, records = {}) {
    var source = fs.readFileSync(path.join(__dirname, '..', 'jslab-env-electron.js'), 'utf8');
    var context = {
      module: { exports: {} },
      exports: null,
      self: runtime_scope,
      globalThis: runtime_scope,
      process: records.real_process ? process : { pid: 321 },
      AbortController,
      AbortSignal,
      console: console,
      SpeechSynthesisUtterance:

        /**
         * Provides the speech-utterance constructor for the renderer fixture.
         */
        class {},
      speechSynthesis: { getVoices: function() {
        return [];
      } },
      navigator: { hardwareConcurrency: 1, onLine: true },
      setInterval: () => {
        throw Error('Window readiness must not use workspace timers.');
      },
      Cesium: {},
      require: function(module_path) {
        if(records.block_loads) {
          throw new Error('Unexpected runtime module load: ' + module_path);
        }
        if(module_path === '../backend-electron/presentation-transport') {
          return require('../../backend-electron/presentation-transport');
        }
        if(module_path === './jslab-wasm-native') {
          return { createNativeModule: function() {
            return { wasm: true };
          } };
        }
        if(module_path === './jslab-wasm-alpha-shape') {
          return { createAlphaShape3DClass: function() {

            /**
             * Provides a placeholder AlphaShape constructor without loading WASM.
             */
            return class {};
          } };
        }
        if(module_path === './jslab-wasm-loader') {
          return { getWasmModules: function() {
            return { native: {}, alpha: {} };
          } };
        }
        if(module_path === '../backend-electron/simulate-assets') {
          return require('../../backend-electron/simulate-assets');
        }
        if(module_path === '../simulate/compiler') {
          return require('../../simulate/compiler');
        }
        if(module_path === './jslab-simulate') {
          return require('../jslab-simulate');
        }
        if(module_path === './jslab-execution') {
          return require('../jslab-execution');
        }
        if(module_path === "../other-shared/svg-to-pdf") {
          return require("../../other-shared/svg-to-pdf");
        }
        if(module_path === '../backend-electron/freecad-link') {
          return { PRDC_JSLAB_FREECAD_LINK:

            /**
             * Captures creation of a FreeCAD integration service.
             */
            class {

/**
 * Initializes the instance.
 * @param {*} jsl Jsl.
 */
            constructor(jsl) {
              this.jsl = jsl;
            }
          } };
        }
        if(module_path === '../backend-electron/openmodelica-link') {
          return { PRDC_JSLAB_OPENMODELICA_LINK:

            /**
             * Captures creation of an OpenModelica integration service.
             */
            class {

/**
 * Initializes the instance.
 * @param {*} jsl Jsl.
 */
            constructor(jsl) {
              this.jsl = jsl;
            }
          } };
        }
        if(module_path === '../backend-electron/excel-link') {
          return { PRDC_JSLAB_EXCEL_LINK:

            /**
             * Captures creation of an Excel integration service.
             */
            class {

/**
 * Initializes the instance.
 * @param {*} jsl Jsl.
 */
            constructor(jsl) {
              this.jsl = jsl;
            }
          } };
        }
        if(module_path === '../backend-electron/calc-link') {
          return { PRDC_JSLAB_CALC_LINK:

            /**
             * Captures creation of a LibreOffice integration service.
             */
            class {

/**
 * Initializes the instance.
 * @param {*} jsl Jsl.
 */
            constructor(jsl) {
              this.jsl = jsl;
            }
          } };
        }
        if(module_path === '../backend-electron/sandbox-automation') {
          records.automation_loads = (records.automation_loads || 0) + 1;
          return { PRDC_JSLAB_SANDBOX_AUTOMATION:

            /**
             * Records loading the sandbox automation service.
             */
            class {

            /**
             * Initializes the instance.
             * @param {*} jsl Jsl.
             */
            constructor(jsl) {
              this.jsl = jsl;
              records.automation_instances = (records.automation_instances || 0) + 1;
            }

            /**
             * Executes.
             * @param {string} method Method.
             * @param {*} args Args.
             * @returns {Promise<Object>}
             */
            async execute(method, args) {
              records.requests.push({ method: method, args: args });
              return { success: true };
            }
          } };
        }
        if(module_path === 'fs') {
          return records.fs || require('fs');
        }
        if(module_path === 'os') {
          return require('os');
        }
        if(module_path === 'net') {
          return {};
        }
        if(module_path === 'dgram') {
          return {};
        }
        if(module_path === 'node:events' || module_path === 'node:util') {
          return require(module_path);
        }
        if(module_path === 'child_process') {
          return records.child_process || (records.real_process ? require('child_process') : {});
        }
        if(module_path === 'path') {
          return require('path');
        }
        if(module_path === 'tcp-port-used') {
          return {};
        }
        if(module_path === 'path-equal') {
          return { pathEqual: function(a, b) {
            return a === b;
          } };
        }
        if(module_path === 'stream') {
          return { Readable:

            /**
             * Supplies stream constructors without creating native streams.
             */
            class {}, Writable:

            /**
             * Supplies stream constructors without creating native streams.
             */
            class {} };
        }
        if(module_path === 'node-7z') {
          return { extractFull: function() {} };
        }
        if(module_path === 'seedrandom') {
          return function() {};
        }
        if(module_path === '7zip-bin') {
          return { path7za: '7za' };
        }
        if(module_path === 'pdfkit') {

          /**
           * Supplies the PDF document constructor for the native loader fixture.
           */
          return class {};
        }
        if(module_path === 'svg-to-pdfkit') {
          return function() {};
        }
        if(module_path === 'ml-regression-polynomial') {
          return { PolynomialRegression:

            /**
             * Supplies a regression-model constructor without installing the optional library.
             */
            class {} };
        }
        if(module_path === 'recast') {
          return {};
        }
        if(module_path === '@babel/parser') {
          return {};
        }
        if(module_path === 'source-map') {
          return { SourceMapConsumer: {} };
        }
        if(module_path === 'serialport') {
          return { SerialPort:

            /**
             * Supplies the serial port constructor without accessing a device.
             */
            class {} };
        }
        if(module_path === 'jsdoc-api') {
          return {};
        }
        if(module_path === 'egm96-universal') {
          return {};
        }
        if(module_path === 'url') {
          return require('node:url');
        }
        if(module_path === './sym-math') {
          return require('../sym-math');
        }
        if(module_path === '../../config/giac.json') {
          return require('../../../config/giac.json');
        }
        if(module_path === 'electron') {
          return {
            ipcRenderer: {
              sendSync: function(_channel, action, data) {
                return action === 'terminal-window' && data.action === 'is-open' ? true : null;
              },
              on: function(channel, callback) {
                if(records.handlers) {
                  records.handlers[channel] = callback;
                }
              },
              send: function(channel, data) {
                if(records.replies) {
                  records.replies.push({ channel: channel, data: data });
                }
              },
              invoke: function(channel, data, ...args) {
                if(records.invoke) return records.invoke(channel, data, ...args);
                if(records.invocations) {
                  records.invocations.push({ channel: channel, data: data });
                }
                return Promise.resolve({ success: true });
              }
            }
          };
        }
        throw new Error('Unexpected require path: ' + module_path);
      }
    };

    context.exports = context.module.exports;
    vm.runInNewContext(source, context, { filename: 'jslab-env-electron.js' });
    return context.module.exports.PRDC_JSLAB_ENV;
  }
}


const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('module exports PRDC_JSLAB_ENV class in worker context', function(assert) {
  var runtime_scope = {
    is_worker: true,
    debug: true,
    version: '1.2.3',
    platform: 'win32',
    math: {},
    fmin: {},
    setImmediate: setImmediate,
    clearImmediate: clearImmediate
  };
  var EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass(runtime_scope);
  assert.equal(typeof EnvClass, 'function');
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('constructor initializes worker-side fields and shared context links', function(assert) {
  var runtime_scope = {
    is_worker: true,
    debug: false,
    version: '9.9.9',
    platform: 'linux',
    math: { id: 'math' },
    fmin: { id: 'fmin' },
    setImmediate: setImmediate,
    clearImmediate: clearImmediate
  };
  var EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass(runtime_scope);
  var jsl = { app_path: '/app', inter: {} };
  var env = new EnvClass(jsl);

  assert.equal(env.is_worker, true);
  assert.equal(env._automation, null);
  assert.equal(env.version, '9.9.9');
  assert.equal(env.platform, 'linux');
  assert.equal(env.process_pid, 321);
  assert.ok(runtime_scope.freecad_link);
  assert.ok(runtime_scope.om_link);
  assert.ok(runtime_scope.excel_link);
  assert.ok(runtime_scope.calc_link);
  assert.deepEqual(env.exports, ['debug', 'version', 'platform', 'buildShareLink', 'loadPyodide']);
  assert.equal(typeof env.loadPyodide, 'function');
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('desktop LaTeX requests cancel and release ownership when the workspace clears', async function(assert) {
  const calls = [];
  let finish, cleanup;
  const completed = new Promise(resolve => { finish = resolve; });
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({
    crypto: require('node:crypto').webcrypto
  }, {
    invoke(channel, ...args) {
      calls.push([channel, ...args]);
      if(args[0] === 'compile') return completed;
      finish({ ok: false, cancelled: true });
      return Promise.resolve(true);
    }
  });
  const env = Object.create(EnvClass.prototype);
  const directory = path.resolve(__dirname, '..');
  env.jsl = {
    current_path: directory,
    addForCleanup(_owner, cancel) {
      cleanup = cancel;
      return () => { cleanup = undefined; };
    }
  };
  const build = env.compileLatex('main.tex');
  try {
    assert.ok(cleanup);
    const id = calls[0][3];
    assert.ok(typeof id === 'string' && id.length > 0);
    assert.equal(calls[0][2], path.resolve(directory, 'main.tex'));
    assert.equal(await cleanup(), true);
    assert.deepEqual(calls[1], ['JSLAB_LATEX_SCRIPT', 'cancel-compile', id]);
    assert.deepEqual(await build, { ok: false, cancelled: true });
    assert.equal(cleanup, undefined);
  } finally {
    finish(false);
    await build.catch(() => {});
  }
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('bound environment output methods capture automation messages', function(assert) {
  var EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true });
  var records = [];
  var env = { is_worker: true };
  var display = EnvClass.prototype.disp.bind(env);
  var warning = EnvClass.prototype.warn.bind(env);
  var error = EnvClass.prototype.error.bind(env);
  env._automation_output = function(type, values) {
    records.push({ type: type, values: values });
  };
  display('display');
  warning('warning');
  error('failure', false);
  assert.deepEqual(records.map(function(entry) {
    return entry.type;
  }), ['disp', 'warn', 'error']);
  assert.equal(records[2].values[0], 'failure');
}, { tags: ['unit', 'jslab-env-electron', 'automation'] });

tests.add('desktop automation loads before runtime overrides and reuses its private instance', async function(assert) {
  var records = { handlers: {}, requests: [], replies: [] };
  var runtime_scope = { addEventListener: function() {},
    setImmediate: setImmediate, clearImmediate: clearImmediate };
  var EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass(runtime_scope, records);
  assert.equal(records.automation_loads, 1);
  var env = new EnvClass({ app_path: '/app', inter: {} });
  assert.ok(env._automation);
  assert.equal(records.automation_instances, 1);
  assert.equal(env.exports.includes('_automation'), false);
  records.block_loads = true;
  records.handlers.SandboxWindow({}, 'automation-request', {
    id: 'first', method: 'list_workspace', args: {}
  });
  records.handlers.SandboxWindow({}, 'automation-request', {
    id: 'second', method: 'get_help', args: { name: 'plot' }
  });
  await Promise.resolve();
  assert.equal(records.automation_instances, 1);
  assert.equal(records.requests.length, 2);
  assert.equal(records.replies[0].data.id, 'first');
  assert.equal(records.replies[1].data.result.success, true);
}, { tags: ['unit', 'jslab-env-electron', 'automation'] });

tests.add('Simulate resolver transfers record data and reports cyclic values without a clone failure', async function(assert) {
  var records = { handlers: {}, requests: [], replies: [] };
  var runtime_scope = { addEventListener: function() {}, setImmediate: setImmediate, clearImmediate: clearImmediate };
  var EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass(runtime_scope, records);
  var value = { rate: 9, samples: new Float64Array([1, 2]) };
  var expressions = [];
  new EnvClass({ app_path: '/app', inter: { eval: { evalString: async function(expression) {
    expressions.push(expression);
    return value;
  } } } });
  records.block_loads = true;
  await records.handlers.SandboxWindow({}, 'simulate-resolve', { id: 1, expression: 'settings' });
  assert.equal(records.replies[0].data.success, true);
  assert.equal(JSON.stringify(records.replies[0].data.js_value), '{"rate":9,"samples":[1,2]}');
  assert.equal(expressions[0], '(settings)');
  value.self = value;
  await records.handlers.SandboxWindow({}, 'simulate-resolve', { id: 2, expression: 'settings' });
  assert.equal(records.replies[1].data.success, false);
  assert.equal(records.replies[1].data.value_code, 'cycle');
  assert.equal(records.replies[1].data.value_path, 'value.self');
}, { tags: ['unit', 'jslab-env-electron', 'modelica'] });

tests.add('desktop Simulate cancellation aborts only the identified renderer request', async function(assert) {
  const records = { handlers: {}, replies: [] };
  const Env = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ addEventListener() {} }, records);
  const env = new Env({ app_path: '/app', inter: {} });
  const signals = new Map();
  env._openSimulateAnimation = (data, signal) => {
    signals.set(data.value, signal);
    if(data.value === 1) return new Promise(resolve => signal.addEventListener('abort', () => resolve(false), { once: true }));
    return data.value;
  };
  const dispatch = records.handlers.SandboxWindow;
  dispatch({}, 'simulate-animation', { id: 1, data: { value: 1 } });
  dispatch({}, 'simulate-animation', { id: 2, data: { value: 2 } });
  await new Promise(resolve => setImmediate(resolve));
  dispatch({}, 'simulate-animation-cancel', { id: 1 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(signals.get(1).aborted, true);
  assert.equal(signals.get(2).aborted, false);
  assert.equal(env._simulate_animation_requests.size, 0);
  assert.deepEqual(records.replies.map(reply => [reply.data.id, reply.data.success, reply.data.value]), [[2, true, 2]]);
}, { tags: ['unit', 'jslab-env-electron', 'simulate'] });

tests.add('a Simulate request queued before workspace clear cannot start an animation afterward', async function(assert) {
  const records = { handlers: {}, replies: [] };
  const Env = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ addEventListener() {} }, records);
  const execution = { generation: 0 };
  const env = new Env({ app_path: '/app', inter: { execution } });
  let starts = 0;
  env._openSimulateAnimation = () => ++starts;
  records.handlers.SandboxWindow({}, 'simulate-animation', { id: 1, data: {} });
  execution.generation++;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(starts, 0);
  assert.equal(env._simulate_animation_requests.size, 0);
  assert.deepEqual(records.replies.map(reply => [reply.data.id, reply.data.success, reply.data.value]), [[1, true, false]]);
}, { tags: ['unit', 'jslab-env-electron', 'simulate'] });

tests.add('desktop environment tracks only subprocesses it launches and forgets exits', function(assert) {
  const { EventEmitter } = require('events');
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true });
  const env = Object.create(EnvClass.prototype);
  env.process_pid = 321;
  env._subprocesses = new Set();
  const child = new EventEmitter();
  child.pid = 123;
  child.exitCode = null;
  env._trackSubprocess(child);
  assert.deepEqual(env.listSubprocesses(), [123]);
  assert.throws(() => env.listSubprocesses(-1), /positive process ID/);
  assert.throws(() => env.listSubprocesses(987), /owned/);
  child.emit('exit', 0);
  assert.deepEqual(env.listSubprocesses(), []);
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('desktop subprocess startup reports unhandled failures only in the owning workspace', async function(assert) {
  const { spawn } = require('node:child_process');
  const execution = { generation: 0 };
  const reported = [], handled = [];
  const jsl = { inter: { execution, eval: { reportAsyncError: error => reported.push(error.code) } } };
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true }, {
    child_process: { spawn }
  });
  const env = Object.assign(Object.create(EnvClass.prototype), { jsl, _subprocesses: new Set() });
  const missing = path.join(__dirname, 'missing-jslab-test-executable', 'fixture');
  const unhandled = env.spawn(missing);
  const observed = env.spawn(missing);
  observed.prependOnceListener('error', error => handled.push(error.code));
  await Promise.all([unhandled, observed].map(child => new Promise(resolve => child.once('close', resolve))));
  assert.deepEqual(reported, ['ENOENT']);
  assert.deepEqual(handled, ['ENOENT']);
  assert.equal(env._subprocesses.size, 0);

  const retired = env.spawn(missing);
  execution.generation++;
  await new Promise(resolve => retired.once('close', resolve));
  assert.deepEqual(reported, ['ENOENT']);
  assert.equal(env._subprocesses.size, 0);
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('terminal window data failures are ignored after a listener is removed', async function(assert) {
  const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const failures = [], reports = [];
  const jsl = { cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { eval: { reportAsyncError: error => reports.push(error.message) } } };
  jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: false });
  const env = Object.assign(Object.create(EnvClass.prototype), { jsl, _terminal_listeners: new Map() });
  const callback = () => ({ then: (_resolve, reject) => failures.push(reject) });
  const data = env.terminalOn(1, 'data', callback);
  const exit = env.terminalOn(1, 'exit', callback);
  data('output');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(failures.length, 1);
  env.terminalOff(1, 'data', data);
  env._terminal_listeners.get(1).release();
  exit({ closed: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(failures.length, 2);
  failures[0](Error('Retired terminal data failed'));
  failures[1](Error('Exit notification failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reports, ['Exit notification failed']);
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('async subprocess callbacks preserve their receiver and ignore retired failures', async function(assert) {
  const { EventEmitter } = require('node:events');
  const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
  const callbacks = [], failures = [], reports = [];
  let samples = 0;
  const jsl = { ready: true, _scheduleActivityWorkspaceRefresh: () => samples++,
    inter: { eval: { reportAsyncError: error => reports.push(error.message) } } };
  const execution = jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true }, {
    child_process: { exec(_command, callback) {
      callbacks.push(callback);
      return new EventEmitter();
    } }
  });
  const env = Object.assign(Object.create(EnvClass.prototype), { jsl, _subprocesses: new Set() });
  const handler = function(_error, stdout) {
    assert.equal(env._subprocesses.has(this), true);
    assert.equal(stdout, 'output');
    return { then: (_resolve, reject) => failures.push(reject) };
  };
  for(let i = 0; i < 2; i++) {
    const child = env.exec('test fixture', handler);
    callbacks[i].call(child, null, 'output');
    child.emit('exit');
  }
  assert.equal(samples, 2);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(failures.length, 2);
  failures[0](Error('Live subprocess callback failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(samples, 3);
  execution.generation++;
  failures[1](Error('Retired subprocess callback failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(samples, 3);
  assert.deepEqual(reports, ['Live subprocess callback failed']);
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('native subprocess and terminal callbacks contain synchronous failures', function(assert) {
  const { EventEmitter } = require('node:events');
  const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const reports = [];
  const records = { handlers: {}, child_process: {
    exec(_command, callback) {
      const child = new EventEmitter();
      child.complete = callback;
      return child;
    }
  } };
  const Env = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({
    addEventListener() {}, setImmediate, clearImmediate
  }, records);
  const jsl = { app_path: '/app', cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { eval: { reportAsyncError: error => reports.push(error.message) } } };
  jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
  const env = new Env(jsl);
  const child = env.exec('fixture', () => { throw Error('Subprocess completion failed'); });
  try {
    child.complete(null, 'output');
  } finally {
    child.emit('exit');
  }

  const data = env.terminalOn(1, 'data', () => { throw Error('Terminal callback failed'); });
  const removed = env.terminalOn(1, 'data', () => {
    env.terminalOff(1, 'data', removed);
    throw Error('Removed terminal callback failed');
  });
  const received = [];
  const other = env.terminalOn(1, 'data', value => received.push(value));
  try {
    records.handlers.TerminalWindowEvent({}, { id: 1, type: 'data', data: 'output' });
    assert.deepEqual(received, ['output']);
    assert.deepEqual(reports, ['Subprocess completion failed', 'Terminal callback failed']);
  } finally {
    env.terminalOff(1, 'data', data);
    env.terminalOff(1, 'data', removed);
    env.terminalOff(1, 'data', other);
  }
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('terminal listeners added while handling output start with the next event', function(assert) {
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const records = { handlers: {} };
  const Env = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({
    addEventListener() {}, setImmediate, clearImmediate
  }, records);
  const jsl = { app_path: '/app', cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup, inter: {} };
  const env = new Env(jsl);
  const seen = [];
  let subscriptions = 0;
  let wrapped;
  const repeat = value => {
    seen.push('repeat ' + value);
    if(subscriptions < 3) {
      env.terminalOff(1, 'data', wrapped);
      wrapped = env.terminalOn(1, 'data', repeat);
      subscriptions++;
    }
  };
  wrapped = env.terminalOn(1, 'data', repeat);
  const other = env.terminalOn(1, 'data', value => seen.push('other ' + value));
  try {
    records.handlers.TerminalWindowEvent({}, { id: 1, type: 'data', data: 'first' });
    assert.deepEqual(seen, ['repeat first', 'other first']);
    records.handlers.TerminalWindowEvent({}, { id: 1, type: 'data', data: 'second' });
    assert.deepEqual(seen, ['repeat first', 'other first', 'other second', 'repeat second']);
  } finally {
    env.terminalOff(1, 'data', wrapped);
    env.terminalOff(1, 'data', other);
  }
  env.terminal = () => false;
  assert.equal(env.terminalOn(1, 'exit', repeat), false);
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('child processes returned during workspace retirement enter owned shutdown', async function(assert) {
  const { EventEmitter } = require('node:events');
  const execution = { generation: 0, wrap: callback => callback };
  const children = [];
  const start = () => {
    execution.generation++;
    const child = Object.assign(new EventEmitter(), { pid: 123 + children.length, exitCode: null, signalCode: null });
    children.push(child);
    return child;
  };
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true }, {
    child_process: { exec: start, spawn: start }
  });
  const env = Object.assign(Object.create(EnvClass.prototype), { jsl: { inter: { execution } }, _subprocesses: new Set() });
  const stopped = [];
  env._stopOwnedSubprocess = async child => {
    assert.equal(env._subprocesses.has(child), true);
    stopped.push(child.pid);
    child.emit('exit');
  };
  assert.equal(env.spawn('probe'), children[0]);
  assert.equal(env.exec('probe'), children[1]);
  await Promise.resolve();
  assert.deepEqual(stopped, [123, 124]);
  assert.equal(env._subprocesses.size, 0);
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('Overlapping subprocess stops wait for exit despite a concurrent abort error', async function(assert) {
  const { EventEmitter } = require('node:events');
  let requests = 0;
  let complete;
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true }, {
    real_process: true,
    child_process: {
      execFile(_file, args, _options, callback) {
        assert.equal(args[1], '123');
        requests++;
        complete = callback;
      }
    }
  });
  const env = Object.create(EnvClass.prototype);
  env._subprocesses = new Set();
  env._subprocess_stops = new WeakMap();
  const child = Object.assign(new EventEmitter(), {
    pid: 123, exitCode: null, signalCode: null,
    kill() {
      requests++;
      return true;
    }
  });
  env._trackSubprocess(child);
  const stop = env._stopOwnedSubprocess(child);
  const batch = env.stopSubprocesses();
  const outcome = Promise.all([stop, batch]).then(() => 'stopped', error => error.message);
  assert.equal(env._stopOwnedSubprocess(child), stop);
  await Promise.resolve();
  assert.equal(requests, 1);
  complete?.();
  const nextTurn = require('node:timers/promises').setImmediate;
  await nextTurn();
  child.emit('error', Object.assign(Error('Launch signal aborted'), { name: 'AbortError', code: 'ABORT_ERR' }));
  const before_exit = await Promise.race([outcome, nextTurn('still stopping')]);
  child.exitCode = 0;
  child.emit('exit', 0);
  assert.equal(before_exit, 'still stopping');
  assert.equal(await outcome, 'stopped');
  assert.equal(env._subprocesses.size, 0);
  assert.equal(child.listenerCount('exit'), 0);
});

tests.add('all owned subprocesses start shutdown before any one child exits', async function(assert) {
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true });
  const env = Object.create(EnvClass.prototype);
  const children = [{ pid: 123 }, { pid: 456 }, { pid: 789 }];
  env._subprocesses = new Set(children);
  const attempts = [];
  let finish_first;
  env._stopOwnedSubprocess = child => {
    attempts.push(child.pid);
    if(child === children[0]) return new Promise(resolve => { finish_first = resolve; });
    if(child === children[1]) throw Error('second process failed to stop');
  };
  const stopping = env.stopSubprocesses();
  const failed = assert.rejects(stopping, /second process failed to stop/);
  try {
    await Promise.resolve();
    assert.deepEqual(attempts, [123, 456, 789]);
  } finally {
    finish_first();
    await failed;
  }
}, { tags: ['unit', 'jslab-env-electron'] });

tests.add('public file commands use workspace cwd and report successful writes and deletions', function(assert) {
  const os = require('os');
  const { pathToFileURL } = require('url');
  const { PRDC_JSLAB_LIB_FILE_SYSTEM } = require('../file-system');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jslab-file-cwd-'));
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true });
  const env = Object.create(EnvClass.prototype);
  env.jsl = { current_path: folder, _console: { log: error => {
    throw error;
  } } };
  const files = new PRDC_JSLAB_LIB_FILE_SYSTEM({ inter: { env } });
  const output = path.join(folder, 'output.txt');
  const empty = path.join(folder, 'empty');
  const original_cwd = process.cwd();
  try {
    fs.writeFileSync(path.join(folder, 'input.txt'), 'workspace data');
    assert.equal(env.readFileSync('input.txt', 'utf8'), 'workspace data');
    assert.equal(files.writeFile('output.txt', 'relative output'), true);
    assert.equal(fs.readFileSync(output, 'utf8'), 'relative output');
    assert.equal(files.deleteFile('output.txt'), true);
    assert.equal(fs.existsSync(output), false);
    fs.mkdirSync(empty);
    assert.equal(files.deleteDir('empty'), true);
    assert.equal(fs.existsSync(empty), false);
    assert.equal(env.readFileSync(pathToFileURL(path.join(folder, 'input.txt')), 'utf8'), 'workspace data');
    const descriptor = fs.openSync(path.join(folder, 'input.txt'), 'r');
    try {
      assert.equal(env.readFileSync(descriptor, 'utf8'), 'workspace data');
    } finally {
      fs.closeSync(descriptor);
    }
    assert.equal(process.cwd(), original_cwd);
  } finally {
    fs.unlinkSync(path.join(folder, 'input.txt'));
    if(fs.existsSync(output)) fs.unlinkSync(output);
    if(fs.existsSync(empty)) fs.rmdirSync(empty);
    fs.rmdirSync(folder);
  }
}, { tags: ['unit', 'jslab-env-electron', 'filesystem'] });

tests.add('directory copy rejects an uncreated destination linked inside the source', function(assert) {
  const os = require('os');
  const { PRDC_JSLAB_LIB_FILE_SYSTEM } = require('../file-system');
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true });
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'jslab-copy-link-'));
  const source = path.join(workspace, 'source');
  const link = path.join(workspace, 'alias');
  const env = Object.create(EnvClass.prototype);
  const errors = [];
  const jsl = { current_path: workspace, inter: { env, lang: { string: id => String(id) } } };
  env.jsl = jsl;
  env.error = message => errors.push(message);
  env.readDir = () => assert.fail('Directory copy began traversal before checking the destination');
  try {
    fs.mkdirSync(source);
    fs.symlinkSync(source, link, process.platform === 'win32' ? 'junction' : 'dir');
    const file_system = new PRDC_JSLAB_LIB_FILE_SYSTEM(jsl);
    assert.equal(file_system.copyDir('source', path.join('alias', 'nested', 'copy')), false);
    assert.deepEqual(errors, ['@copyDir: 789']);
    assert.deepEqual(fs.readdirSync(source), []);
  } finally {
    if(fs.existsSync(link)) fs.unlinkSync(link);
    if(fs.existsSync(source)) fs.rmdirSync(source);
    fs.rmdirSync(workspace);
  }
}, { tags: ['unit', 'jslab-env-electron', 'filesystem'] });

tests.add('desktop window-close notifications use the private windows module', function(assert) {
  const records = { handlers: {}, requests: [], replies: [] };
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: false, addEventListener: function() {} }, records);
  const closed = [];
  new EnvClass({ app_path: '/app', inter: { windows: {
    _closedWindow: wid => closed.push(wid)
  } } });
  records.handlers.SandboxWindow({}, 'window-closed', 42);
  assert.deepEqual(closed, [42]);
}, { tags: ['unit', 'jslab-env-electron', 'windows'] });

tests.add('desktop host window-close notifications report callback errors without throwing from IPC', function(assert) {
  const records = { handlers: {}, requests: [], replies: [] };
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: false, addEventListener() {} }, records);
  const failure = Error('close callback failed');
  const closed = [];
  const reports = [];
  new EnvClass({ app_path: '/app', inter: {
    windows: {
      _closedWindow(wid) {
        closed.push(wid);
        if(wid === 42) throw failure;
      }
    },
    eval: { reportAsyncError: error => reports.push(error) }
  } });
  records.handlers.SandboxWindow({}, 'window-closed', 42);
  records.handlers.SandboxWindow({}, 'window-closed', 43);
  assert.deepEqual(closed, [42, 43]);
  assert.equal(reports.length, 1);
  assert.equal(reports[0], failure);
}, { tags: ['unit', 'jslab-env-electron', 'windows'] });

tests.add('Modelica results publish complete workspace data and retain compiler scene references', function(assert) {
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true });
  const env = Object.create(EnvClass.prototype);
  env.jsl = { inter: {} };
  env.context = {};
  env.setWorkspace = function() {
    env.workspace_updated = true;
  };
  env._publishSimulateResult({ model_name: 'Mechanism', result: {
    columns: ['time', 'a.frame_a.r_0[1]', 'a.frame_a.r_0[2]', 'a.frame_a.r_0[3]',
      'b.frame_b.r_0[1]', 'b.frame_b.r_0[2]', 'b.frame_b.r_0[3]'],
    rows: [[0, 0, 0, 0, 1, 0, 0], [1, 0, 1, 0, 1, 1, 0]], units: { time: 's' },
    scene: { xml: '<visualization><shape></shape></visualization>' }
  }, components: [], connections: [{ from: 'a.frame_a', to: 'b.frame_b' }],
  visualization: { joint: { color: [255, 0, 0] } } });
  assert.equal(env.workspace_updated, true);
  assert.equal(env.context.simulation.model, 'Mechanism');
  assert.deepEqual(env.context.simulation.get('a.frame_a.r_0[2]'), [0, 1]);
  assert.equal(env.context.simulation.names.length, 7);
  var animation = env._simulateAnimationData({ components: [],
    connections: [{ from: 'a.frame_a', to: 'b.frame_b' }],
    visualization: env._getSimulate()._simulate_diagram.visualization });
  assert.equal(animation.length, 2);
  assert.equal(animation.xml, env.context.simulation.scene.xml);
  assert.equal(animation.variables, env.context.simulation.variables);
  delete env.context.simulation.scene;
  assert.equal(env._simulateAnimationData({}), null);
}, { tags: ['unit', 'jslab-env-electron', 'figures', 'modelica'] });

tests.add('Modelica animation camera snapshot ignores Plotly managed object state', function(assert) {
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true });
  const env = Object.create(EnvClass.prototype);
  env.jsl = { inter: {} };
  var camera = {
    eye: { x: 2.2, y: -1.1, z: .7 },
    up: { x: 0, y: 0, z: 1 },
    center: { x: 0, y: 0, z: 0 },
    projection: { type: 'orthographic' },
    managed: function() {}
  };
  camera.cycle = camera;
  assert.deepEqual(env._simulateCameraSnapshot(camera), {
    eye: { x: 2.2, y: -1.1, z: .7 },
    up: { x: 0, y: 0, z: 1 },
    center: { x: 0, y: 0, z: 0 },
    projection: { type: 'orthographic' }
  });
}, { tags: ['unit', 'jslab-env-electron', 'figures', 'modelica'] });

tests.add('Modelica animation wheel zoom changes orthographic scale without fixed limits', function(assert) {
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true });
  const env = Object.create(EnvClass.prototype);
  env.jsl = { inter: {} };
  assert.ok(env._simulateZoomScale(1, -120) > 1);
  assert.ok(env._simulateZoomScale(1, 120) < 1);
  assert.ok(env._simulateZoomScale(100, -240) > 100);
  assert.ok(env._simulateZoomScale(0.01, 240) < 0.01);
  assert.equal(env._simulateZoomScale(0, 120), null);
}, { tags: ['unit', 'jslab-env-electron', 'figures', 'modelica'] });

tests.add('Modelica property bindings serialize only safe workspace values', function(assert) {
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true });
  const env = Object.create(EnvClass.prototype);
  assert.equal(env._modelicaLiteral(2.5), '2.5');
  assert.equal(env._modelicaLiteral(true), 'true');
  assert.equal(env._modelicaLiteral('a"b'), '"a\\"b"');
  assert.equal(env._modelicaLiteral([1, new Float64Array([2, 3])]), '{1, {2, 3}}');
  assert.throws(function() {
    env._modelicaLiteral(Infinity);
  });
  assert.throws(function() {
    env._modelicaLiteral({ value: 1 });
  });
}, { tags: ['unit', 'jslab-env-electron', 'modelica'] });

tests.add('Modelica automation copies evaluated record and array parameters without reevaluation', async function(assert) {
  const records = { invocations: [] };
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: false }, records);
  const env = Object.create(EnvClass.prototype);
  env.is_worker = false;
  const { PRDC_JSLAB_LIB } = require('../jslab');
  env.jsl = { cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup };
  await env.simulate('mechanism.jslmo', { run: true,
    parameters: { mass: 200, vector: new Float64Array([1, 2, 3]), settings: { rate: 9 } } });
  assert.equal(records.invocations.length, 1);
  assert.equal(records.invocations[0].channel, 'JSLAB_SIMULATE_AUTOMATION');
  assert.ok(records.invocations[0].data.request_id);
  assert.equal(env.jsl.cleanup_registry.length, 0);
  assert.equal(JSON.stringify(records.invocations[0].data.options.parameters),
    JSON.stringify({ mass: 200, vector: [1, 2, 3], settings: { rate: 9 } }));
}, { tags: ['unit', 'jslab-env-electron', 'modelica', 'automation'] });

tests.add('window readiness survives a missed DOMContentLoaded event after navigation', async function(assert) {
  const records = {};
  const EnvClass = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true }, records);
  const env = Object.create(EnvClass.prototype);
  const child = { closed: false, location: { href: 'about:blank' },
    document: { readyState: 'complete', addEventListener: function() {} },
    addEventListener: function() {} };
  env.is_worker = false;
  env.context = { open: () => child };
  const calls = [];
  const open_windows = { 1: {
    setAspectRatio: ratio => calls.push(['aspect', ratio]),
    setMovable: state => calls.push(['movable', state])
  } };
  const timers = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.windowTimers(records);
  env.jsl = { ...timers, inter: { windows: { open_windows } } };
  const [context, ready] = env.openWindow(1, '/figure.html');
  let resolved = false;
  ready.then(() => {
    resolved = true;
  });
  records.poll_ready();
  await Promise.resolve();
  assert.equal(resolved, false);
  // No DOMContentLoaded callback reaches the opener after the new document loads.
  child.location.href = 'file:///figure.html';
  records.poll_ready();
  assert.equal(await ready, child);
  assert.equal(context.wid, 1);
  assert.equal(records.cleared_interval, 1);
  await context.setAspectRatio(1.5);
  await context.setMovable(false);
  open_windows[1] = { setAspectRatio: () => assert.fail('Stale context reached replacement window') };
  assert.equal(await context.setAspectRatio(2), false);
  delete open_windows[1];
  assert.equal(await context.setMovable(true), false);
  assert.deepEqual(calls, [['aspect', 1.5], ['movable', false]]);
}, { tags: ['unit', 'jslab-env-electron', 'windows'] });

tests.add('Electron window error events preserve the original error and ignore closed windows', async function(assert) {
  const records = {};
  const Env = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true }, records);
  const env = Object.create(Env.prototype);
  const listeners = new Map();
  const reports = [];
  const child = {
    closed: false,
    location: { href: 'file:///blank.html' },
    document: { readyState: 'complete', addEventListener() {} },
    addEventListener: (event, callback) => listeners.set(event, callback)
  };
  const open_windows = { 1: {} };
  env.context = { open: () => child };
  const timers = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.windowTimers(records);
  env.jsl = { ...timers, inter: { windows: { open_windows }, eval: {
    reportAsyncError: (error, source) => reports.push({ error, source })
  } } };
  const [, ready] = env.openWindow(1, '/blank.html');
  records.poll_ready();
  await ready;
  const failure = Error('Auxiliary draw failed');
  let prevented = 0;
  const event = Object.assign(Object.create({ error: failure }), {
    message: failure.message, filename: 'file:///blank.html', lineno: 12, colno: 3,
    preventDefault: () => { prevented++; }
  });
  const onError = listeners.get('error');
  await onError(event);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].error, failure);
  assert.equal(reports[0].source.path, event.filename);
  assert.equal(reports[0].source.line, event.lineno);
  assert.equal(reports[0].source.column, event.colno);
  assert.equal(prevented, 1);
  child.closed = true;
  await onError(event);
  assert.equal(prevented, 2);
  assert.equal(reports.length, 1);
}, { tags: ['unit', 'jslab-env-electron', 'windows'] });

tests.add('closing an Electron window cancels its own pending page readiness', async function(assert) {
  const records = {};
  const Env = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true }, records);
  const env = Object.create(Env.prototype);
  const listeners = new Map();
  let touches = 0;
  const child = {
    closed: false,
    get location() { touches++; return { href: 'about:blank' }; },
    addEventListener: (event, callback) => listeners.set(event, callback),
    removeEventListener: (event, callback) => {
      if(listeners.get(event) === callback) listeners.delete(event);
    }
  };
  let closeWindow;
  const windowReady = new Promise((_resolve, reject) => { closeWindow = reject; });
  const open_windows = { 1: { ready: windowReady } };
  env.context = { open: () => child };
  const timers = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.windowTimers(records);
  env.jsl = { ...timers, inter: { lang: { string: id => String(id) }, windows: { open_windows } } };
  const [, ready] = env.openWindow(1, '/loading.html');
  const delayedEvent = listeners.get('DOMContentLoaded');
  const delayedPoll = records.poll_ready;
  const rejected = assert.rejects(ready, /window closed/);
  open_windows[1] = {};
  closeWindow(Error('window closed'));
  await windowReady.catch(() => {});
  assert.deepEqual(records.cleared_intervals, [1]);
  assert.equal(listeners.has('DOMContentLoaded'), false);
  await rejected;
  delayedEvent();
  delayedPoll();
  assert.equal(touches, 0);
}, { tags: ['unit', 'jslab-env-electron', 'windows'] });

tests.add('an Electron page initialization failure rejects readiness and retires the window once', async function(assert) {
  const records = {};
  const Env = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true }, records);
  const env = Object.create(Env.prototype);
  const listeners = new Map();
  const closed = [];
  const child = {
    closed: false,
    get location() { throw Error('The renderer is inaccessible'); },
    addEventListener: (event, callback) => listeners.set(event, callback),
    removeEventListener: (event, callback) => {
      if(listeners.get(event) === callback) listeners.delete(event);
    },
    close() { this.closed = true; }
  };
  const open_windows = { 1: {} };
  env.context = { open: () => child };
  const timers = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.windowTimers(records);
  env.jsl = { ...timers, inter: { lang: { string: id => String(id) }, windows: {
    open_windows, _closedWindow: id => { closed.push(id); delete open_windows[id]; }
  } } };
  const [, ready] = env.openWindow(1, '/loading.html');
  const rejected = assert.rejects(ready, /@openWindow: 174/);
  const delayedEvent = listeners.get('DOMContentLoaded');
  delayedEvent();
  records.poll_ready();
  await rejected;
  assert.equal(listeners.has('DOMContentLoaded'), false);
  assert.equal(child.closed, true);
  assert.deepEqual(closed, [1]);
  assert.deepEqual(records.cleared_intervals, [1]);
}, { tags: ['unit', 'jslab-env-electron', 'windows'] });

tests.add('Native file deletion refuses an empty request and resolves explicit workspace paths', function(assert) {
  const removed = [];
  const Env = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ENV_ELECTRON_TEST_HELPER.loadEnvClass({ is_worker: true }, {
    fs: { rmSync(file) { removed.push(file); } }
  });
  const env = Object.create(Env.prototype);
  env.jsl = { current_path: path.resolve('workspace-fixture') };
  assert.equal(env.rmSync(''), false);
  assert.deepEqual(removed, []);
  env.rmSync('selected.txt');
  assert.deepEqual(removed, [path.join(env.jsl.current_path, 'selected.txt')]);
});

exports.MODULE_TESTS = tests;
