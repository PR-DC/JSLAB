/**
 * @file JSLAB runtime publication and submodule export tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for jslab startup test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER {

  /**
   * Runs the real core and override constructors with isolated host dependencies.
   * @param {boolean} web Whether to select the browser loading path.
   * @param {number} count Number of configured builtin fixture modules.
   * @param {boolean} refresh_during_startup Refresh workspace before submodule initialization finishes.
   * @param {Function} [preserve_global] Optional host check for reserved globals.
   * @returns {Object} Runtime and captured global publication events.
   */
  static createStartupHarness(web, count, refresh_during_startup = false, preserve_global) {
    var timers = [];
    var startup_workspaces = [];
    var publications = [];
    var constructor_runtimes = [];
    var context = new Proxy({
      console: {}, eval: function() {}, Promise: globalThis.jsl?._Promise || Promise,
      requestAnimationFrame: function() {}, cancelAnimationFrame: function() {},
      requestIdleCallback: function() {}, cancelIdleCallback: function() {}
    }, {
      set(target, prop, value) {
        if(prop === 'jsl') {
          publications.push(value);
        }
        return Reflect.set(target, prop, value);
      }
    });

    /**
     * Class for fixture module.
     */
    class FixtureModule {

      /**
       * Initializes fixture module.
       * @param {*} jsl Jsl.
       */
      constructor(jsl) {
        this.jsl = jsl;
        this._private_value = 1;
        this.public_value = 2;
        constructor_runtimes.push(context.jsl);
        if(refresh_during_startup) jsl.onStatsChange();
      }

      /**
       * Handles public method.
       * @returns {*}
       */
      publicMethod() {
        return this.jsl;
      }

      /**
       * Handles private method.
       * @returns {number}
       */
      _privateMethod() {
        return 7;
      }
    }

    /**
     * Class for fixture env.
     */
    class FixtureEnv {

      /**
       * Initializes fixture env.
       * @param {*} jsl Jsl.
       */
      constructor(jsl) {
        this.jsl = jsl;
        this.context = context;
        this.exports = [];
        this.math = { parser: function parser() {} };
        this.is_worker = web;
        if(!web) this._isWorkspaceProxy = require('node:util').types.isProxy;
        if(preserve_global) this._preserveContextGlobal = preserve_global;
      }

      /**
       * Returns default path.
       * @returns {string}
       */
      getDefaultPath() {
        return '/includes/';
      }

      /**
       * Sets workspace.
       * @returns {void}
       */
      setWorkspace() {
        startup_workspaces.push(this.jsl.getWorkspace());
      }

      /**
       * Sets stats.
       * @returns {void}
       */
      setStats() {}

          /**
       * Supplies the fixture's module runtime through the environment contract.
       * @returns {Function} CommonJS module constructor.
       */
      _getModuleRuntime() {
        return FixtureNodeModule;
      }

      /**
       * Resolves configured fixture submodules.
       * @returns {Function} Fixture constructor.
       */
      _getSubmoduleConstructor() {
        return FixtureModule;
      }

      /**
       * Leaves the fixture's in-memory require implementation installed.
       * @returns {void}
       */
      _configureModuleRequire() {}

}
    function FixtureNodeModule() {}
    FixtureNodeModule.prototype.require = function() {};
    var config = {
      PLOTTER: 'plotly',
      MATHJS_PREVENT_OVERRIDE: [],
      SUBMODULES: {
        builtin: Array.from({ length: count }, (_, i) => ({
          name: 'fixture' + i, file: 'fixture', class_name: 'FixtureModule'
        })),
        lib: []
      }
    };
    var scope = {
      global: { config: config, language: {} },
      __JSLAB_RUNTIME__: web ? 'web' : undefined,
      setTimeout: function(callback) {
        timers.push(callback);
      }, clearTimeout: function() {},
      setInterval: function() {}, clearInterval: function() {}
    };
    var modules = {


      './jslab-execution': require('../jslab-execution'),
      './jslab-eval': { PRDC_JSLAB_EVAL:

/**
 * Class for anonymous fixture.
 */
class {} },
      './jslab-plotter-plotly': { PRDC_JSLAB_PLOTTER:

/**
 * Class for anonymous fixture.
 */
class {} },
      './jslab-internal-protected-modules': require('../jslab-internal-protected-modules'),

      './fixture': { FixtureModule: FixtureModule },
      module: FixtureNodeModule
    };
    scope.require = function(name) {
      if(!Object.prototype.hasOwnProperty.call(modules, name)) {
        throw new Error('Unexpected fixture dependency: ' + name);
      }
      return modules[name];
    };
    // Electron disallows string compilation in some synthetic VM contexts.
    // Startup uses eval only to hide the host require from browser bundlers.
    scope.eval = function(expression) {
      if(expression === 'require') {
        return scope.require;
      }
      throw new Error('Unexpected fixture evaluation: ' + expression);
    };
    vm.createContext(scope, { codeGeneration: { strings: true, wasm: true } });
    function load(name) {
      var source = fs.readFileSync(path.join(__dirname, '..', name + '.js'), 'utf8');
      return vm.runInContext('(function() { var exports = {};\n' + source +
        '\nreturn exports; })()', scope, { filename: name + '.js' });
    }
    modules['./jslab-override'] = load('jslab-override');
    var { PRDC_JSLAB_LIB } = load('jslab');
    var jsl = new PRDC_JSLAB_LIB('/fixture', false, FixtureEnv);
    return { jsl, context, publications, constructor_runtimes, timers, startup_workspaces };
  }
}


const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { PRDC_JSLAB_TESTER, PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('path resolution checks each candidate once and reports only distinct matches', function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const source = '/workspace/model.jsl';
  const alternative = '/saved/model.jsl';
  const available = new Set([source]);
  const checks = [], reports = [];
  jsl.current_path = '/workspace/';
  jsl.includes_path = '/workspace/./';
  jsl.saved_paths = ['/workspace', '/saved/', '/saved/.'];
  jsl.env.pathJoin = path.posix.join;
  jsl.env.pathIsAbsolute = path.posix.isAbsolute;
  jsl.env.checkFile = candidate => { checks.push(candidate); return available.has(candidate); };
  jsl.env.disp = message => reports.push(message);
  jsl.lang.string = id => String(id);

  assert.equal(jsl.pathResolve('model.jsl'), source);
  assert.deepEqual(checks.splice(0), [source, alternative]);
  assert.deepEqual(reports, []);
  available.add(alternative);
  assert.equal(jsl.pathResolve('model.jsl'), source);
  assert.deepEqual(checks, [source, alternative]);
  assert.equal(reports.length, 1);
  assert.ok(reports[0].includes(alternative));
}, { tags: ['unit', 'core'] });

tests.add('Promise traffic batches counters independently of background workspace scans', function(assert) {
  const { jsl, context } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const updates = [];
  const workspace_updates = [];
  const timers = new Map();
  jsl._setTimeout = (callback, delay) => {
    assert.ok(!timers.has(delay));
    timers.set(delay, callback);
  };
  jsl.env.setWorkspace = () => workspace_updates.push(jsl.getWorkspaceProperties());
  jsl.env.setStats = stats => updates.push(stats.promises);
  for(let batch = 0; batch < 5; batch++) {
    const settle = [];
    for(let index = 0; index < 100; index++) {
      new jsl.override.Promise(resolve => { settle.push(resolve); });
    }
    assert.equal(jsl.promises_number, 100);
    settle.forEach(resolve => resolve());
    assert.equal(jsl.promises_number, 0);
    assert.equal(timers.size, 2);
    const publish_stats = timers.get(100);
    timers.delete(100);
    publish_stats();
    assert.equal(workspace_updates.length, 0);
  }
  assert.deepEqual(updates, [0]);
  let finish;
  new jsl.override.Promise(resolve => { finish = resolve; });
  const publish_pending = timers.get(100);
  timers.delete(100);
  publish_pending();
  assert.deepEqual(updates, [0, 1]);
  finish();
  timers.get(100)();
  assert.deepEqual(updates, [0, 1, 0]);
  context.background_value = 42;
  timers.get(500)();
  assert.equal(workspace_updates.length, 1);
  assert.ok(workspace_updates[0].includes('background_value'));
}, { tags: ['unit', 'core'] });

tests.add('synchronous interval ticks refresh workspace metadata without publishing activity counters', function(assert) {
  const { jsl, context } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const timers = new Map();
  const snapshots = [];
  let tick;
  let stats_updates = 0;
  jsl._setInterval = callback => { tick = callback; return 1; };
  jsl._setTimeout = (callback, delay) => { timers.set(delay, callback); return delay; };
  jsl._clearTimeout = id => timers.delete(id);
  jsl.env.setWorkspace = () => snapshots.push(jsl.getWorkspaceProperties());
  jsl.env.setStats = () => { stats_updates++; };
  jsl.env.codeEvaluated = () => {};
  jsl.env.setStatus = () => {};
  jsl.lang.string = id => String(id);
  let calls = 0;
  jsl.override.setInterval(() => { context.interval_value = ++calls; }, 10);
  jsl.onEvaluated();
  timers.get(100)();
  timers.delete(100);

  tick();
  const publish = timers.get(500);
  tick();
  assert.ok(publish);
  assert.equal(timers.get(500), publish);
  assert.equal(timers.size, 1);
  timers.delete(500);
  publish();
  assert.equal(calls, 2);
  assert.equal(stats_updates, 1);
  assert.equal(snapshots.length, 2);
  assert.ok(!snapshots[0].includes('interval_value'));
  assert.ok(snapshots[1].includes('interval_value'));

  jsl.inter.execution.generation++;
  tick();
  assert.equal(calls, 2);
  assert.equal(timers.size, 0);
}, { tags: ['unit', 'core'] });

for(const method of ['setTimeout', 'setInterval']) {
  tests.add(method + ' samples workspace changes after its async callback settles', async function(assert) {
    const { jsl, context } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
    const timers = new Map();
    const snapshots = [];
    let complete;
    jsl._setTimeout = jsl._setInterval = (callback, delay) => { timers.set(delay, callback); return delay; };
    jsl._clearInterval = id => timers.delete(id);
    jsl.env.setWorkspace = () => snapshots.push(jsl.getWorkspaceProperties());
    jsl.override[method](async () => {
      await new jsl._Promise(resolve => { complete = resolve; });
      context.async_timer_result = 42;
    }, 15);
    const tick = timers.get(15);
    tick();
    const first_sample = timers.get(500);
    timers.delete(500);
    first_sample();
    assert.ok(!snapshots[0].includes('async_timer_result'));
    complete();
    await new Promise(setImmediate);
    const completion_sample = timers.get(500);
    assert.ok(completion_sample, 'Settled timer did not schedule a workspace refresh');
    timers.delete(500);
    completion_sample();
    assert.ok(snapshots[1].includes('async_timer_result'));
    if(method === 'setInterval') {
      tick();
      const sample = timers.get(500);
      timers.delete(500);
      sample();
      jsl.inter.execution.generation++;
      complete();
      await new Promise(setImmediate);
      assert.equal(timers.has(500), false);
      jsl.override.clearInterval(15);
    }
  }, { tags: ['unit', 'core'] });
}

tests.add('command completion replaces a queued workspace sample and stale generations cannot publish', function(assert) {
  const { jsl, context } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const snapshots = [];
  const timers = new Map();
  let next_timer = 0;
  jsl._setTimeout = callback => { timers.set(++next_timer, callback); return next_timer; };
  jsl._clearTimeout = id => timers.delete(id);
  jsl.env.setWorkspace = () => snapshots.push(jsl.getWorkspaceProperties());
  jsl.env.codeEvaluated = () => {};
  jsl.env.setStatus = () => {};
  jsl.lang.string = id => String(id);

  jsl._scheduleActivityWorkspaceRefresh();
  const before_command = timers.get(next_timer);
  context.complete_value = 42;
  jsl.onEvaluated();
  assert.equal(timers.size, 0);
  before_command();
  assert.equal(snapshots.length, 1);
  assert.ok(snapshots[0].includes('complete_value'));

  jsl._scheduleActivityWorkspaceRefresh();
  const retired = timers.get(next_timer);
  jsl.inter.execution.generation++;
  jsl._scheduleActivityWorkspaceRefresh();
  assert.equal(timers.size, 1);
  retired();
  assert.equal(snapshots.length, 1);
  const current = timers.get(next_timer);
  timers.delete(next_timer);
  context.background_value = 50;
  current();
  assert.equal(snapshots.length, 2);
  assert.ok(snapshots[1].includes('background_value'));
}, { tags: ['unit', 'core'] });

tests.add('workspace publication skips identical rows and keeps type changes and deletions', function(assert) {
  const { jsl, context } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const updates = [];
  const publish = () => jsl._publishWorkspaceSnapshot(jsl.getWorkspace(), rows => updates.push(rows));
  publish();
  context.telemetry_reading = 10;
  publish();
  for(let sample = 11; sample < 20; sample++) {
    context.telemetry_reading = sample;
    publish();
  }
  context.telemetry_reading = 'ready';
  publish();
  delete context.telemetry_reading;
  publish();
  assert.deepEqual(updates.map(rows => rows.find(row => row[0] === 'telemetry_reading')?.[1]),
    [undefined, 'number', 'string', undefined]);
}, { tags: ['unit', 'core'] });

tests.add('throwing Promise executors release their accounting and invalid executors throw synchronously', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const TrackedPromise = jsl.override.Promise;
  assert.throws(() => new TrackedPromise(null), /resolver must be a function/);
  const rejected = [];
  for(let index = 0; index < 50; index++) {
    const error = Error('executor failed');
    const promise = new TrackedPromise(() => { throw error; });
    rejected.push(promise.catch(caught => assert.equal(caught, error)));
  }
  await Promise.all(rejected);
  assert.equal(jsl.promises_number, 0);
  assert.deepEqual(Object.keys(jsl.started_promises), []);
}, { tags: ['unit', 'core'] });

tests.add('repeated interval ticks share one observer for an in-flight workspace Promise', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const reports = [];
  let tick, fail;
  jsl.no_stats = true;
  jsl.eval.reportAsyncError = error => reports.push(error.message);
  jsl._setInterval = callback => { tick = callback; return 1; };
  jsl._clearInterval = () => {};
  const pending = new jsl.override.Promise((_resolve, reject) => { fail = reject; });
  const id = jsl.override.setInterval(() => pending, 10);
  try {
    for(let index = 0; index < 100; index++) tick();
    const afterTurn = require('node:timers/promises').setImmediate;
    await afterTurn();
    const peak = jsl.promises_number;
    fail(Error('Shared workspace request failed'));
    await afterTurn();
    assert.ok(peak <= 2, `Tracked ${peak} promises for one request.`);
    assert.deepEqual(reports, ['Shared workspace request failed']);
    assert.equal(jsl.promises_number, 0);
  } finally {
    jsl.override.clearInterval(id);
  }
}, { tags: ['unit', 'core'] });

tests.add('workspace promises remain counted while they adopt pending workspace promises', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const TrackedPromise = jsl.override.Promise;
  let finish;
  const source = new TrackedPromise(resolve => { finish = resolve; });
  const adopted = new TrackedPromise((resolve, reject) => {
    resolve(source);
    reject(Error('later rejection'));
    throw Error('later throw');
  });
  const chained = new TrackedPromise(resolve => resolve(adopted));
  assert.equal(jsl.promises_number, 3);
  finish(42);
  assert.equal(jsl.promises_number, 0);
  assert.equal(await chained, 42);
  assert.deepEqual(Object.keys(jsl.started_promises), []);
}, { tags: ['unit', 'core'] });

tests.add('settling a long adoption chain clears every workspace promise without recursive overflow', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const TrackedPromise = jsl.override.Promise;
  const depth = 12000;
  let finish;
  let tail = new TrackedPromise(resolve => { finish = resolve; });
  for(let index = 0; index < depth; index++) {
    tail = new TrackedPromise(resolve => resolve(tail));
  }
  assert.equal(jsl.promises_number, depth + 1);
  finish(42);
  assert.equal(jsl.promises_number, 0);
  assert.equal(await tail, 42);
  assert.deepEqual(Object.keys(jsl.started_promises), []);
}, { tags: ['unit', 'core'] });

tests.add('Promise accounting lets abandoned pending promises be collected', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const TrackedPromise = jsl.override.Promise;
  let finish;
  const retained = new TrackedPromise(resolve => { finish = resolve; });
  try {
    for(let index = 0; index < 200; index++) {
      new TrackedPromise(() => {});
    }
    assert.equal(jsl.promises_number, 201);
    assert.ok(Object.values(jsl.started_promises).every(entry => !(entry instanceof TrackedPromise)));

    if(typeof global.gc === 'function') {
      for(let attempt = 0; attempt < 40 && jsl.promises_number > 1; attempt++) {
        await new Promise(resolve => setImmediate(resolve));
        global.gc();
      }
      assert.equal(jsl.promises_number, 1);
    }
    const before_settlement = jsl.promises_number;
    finish(42);
    assert.equal(jsl.promises_number, before_settlement - 1);
    assert.equal(await retained, 42);
  } finally {
    jsl.stopPromises();
  }
}, { tags: ['unit', 'core'] });

tests.add('Promise adoption preserves custom then access and late settlement cannot decrement new work', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const TrackedPromise = jsl.override.Promise;
  let finish_old, finish_current;
  const old = new TrackedPromise(resolve => { finish_old = resolve; });
  jsl.stopPromises();
  const current = new TrackedPromise(resolve => { finish_current = resolve; });
  let accesses = 0;
  Object.defineProperty(old, 'then', { get() {
    accesses++;
    return function(resolve) {
      assert.equal(this, old);
      resolve('custom');
    };
  } });
  const customized = new TrackedPromise(resolve => resolve(old));
  assert.equal(await customized, 'custom');
  assert.equal(accesses, 1);
  finish_old('old');
  jsl.clearPromise(-1);
  assert.equal(jsl.promises_number, 1);
  finish_current(7);
  assert.equal(await current, 7);
  assert.equal(jsl.promises_number, 0);
}, { tags: ['unit', 'core'] });

tests.add('a Promise executor that clears its workspace cannot register a retired pending promise', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const execution = jsl.inter.execution;
  const TrackedPromise = jsl.override.Promise;
  const token = execution.begin();
  let finish_old, finish_current;
  const old = new TrackedPromise(resolve => {
    finish_old = resolve;
    execution.cancel(token.id);
    jsl.stopPromises();
  });
  assert.equal(jsl.promises_number, 0);
  assert.deepEqual(Object.keys(jsl.started_promises), []);
  execution.finish(token);
  const next = execution.begin();
  try {
    const current = new TrackedPromise(resolve => { finish_current = resolve; });
    const adopted = old.then(value => value + 1);
    assert.equal(jsl.promises_number, 2);
    finish_old(41);
    assert.equal(await adopted, 42);
    assert.equal(jsl.promises_number, 1);
    finish_current(7);
    assert.equal(await current, 7);
    assert.equal(jsl.promises_number, 0);
  } finally {
    execution.finish(next);
  }
}, { tags: ['unit', 'core'] });

tests.add('clearing Promise accounting releases old adoption links before late settlement', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const TrackedPromise = jsl.override.Promise;
  let finish_source, finish_old, finish_current;
  const source = new TrackedPromise(resolve => { finish_source = resolve; });
  const source_state = jsl.started_promises[jsl.last_promise_id];
  const followers = Array.from({ length: 100 }, () => new TrackedPromise(resolve => resolve(source)));
  const old = new TrackedPromise(resolve => { finish_old = resolve; });
  assert.equal(source_state.followers.length, followers.length);

  jsl.stopPromises();
  const current = new TrackedPromise(resolve => { finish_current = resolve; });
  const current_state = jsl.started_promises[jsl.last_promise_id];
  const retired_links = source_state.followers?.length ?? 0;
  finish_old(current);
  const new_links = current_state.followers?.length ?? 0;
  finish_source(41);
  assert.equal(jsl.promises_number, 1);
  finish_current(42);
  assert.equal(await old, 42);
  assert.equal(await followers.at(-1), 41);
  assert.equal(jsl.promises_number, 0);
  assert.equal(retired_links, 0);
  assert.equal(new_links, 0);
}, { tags: ['unit', 'core'] });

tests.add('saved Promise observers belong to the new live evaluation after cancellation', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const execution = jsl.inter.execution;
  const TrackedPromise = jsl.override.Promise;
  const previous = execution.begin();
  let release;
  let stale_callbacks = 0;
  const saved = new TrackedPromise(resolve => { release = resolve; });
  saved.then(() => stale_callbacks++);
  void (async () => { await saved; stale_callbacks++; })();
  execution.cancel(previous.id);
  saved.then(() => stale_callbacks++);
  execution.finish(previous);
  jsl.stopPromises();

  const next = execution.begin();
  try {
    await jsl._Promise.resolve();
    assert.equal(jsl.promises_number, 0);
    const observed = saved.then(value => value + 1);
    release(41);
    assert.equal(await observed, 42);
    assert.equal(stale_callbacks, 0);
    assert.equal(jsl.promises_number, 0);
  } finally {
    execution.finish(next);
  }
}, { tags: ['unit', 'core'] });

tests.add('workspace Promise.then can observe native promises outside an evaluation', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  const NativePromise = jsl._Promise;
  const TrackedPromise = jsl.override.Promise;
  const afterTurn = require('node:timers/promises').setImmediate;
  const then = TrackedPromise.prototype.then;
  const result = then.call(NativePromise.resolve(41), value => value + 1);
  assert.equal(await NativePromise.race([result, afterTurn('pending')]), 42);
  assert.equal(jsl.promises_number, 0);

  let release;
  let calls = 0;
  const source = new NativePromise(resolve => { release = resolve; });
  const retired = then.call(source, () => ++calls);
  jsl.inter.execution.cancel(null);
  release(7);
  assert.equal(await NativePromise.race([retired, afterTurn('pending')]), 'pending');
  assert.equal(calls, 0);
  assert.equal(jsl.promises_number, 0);
}, { tags: ['unit', 'core'] });


for(const web of [false, true]) {
  tests.add('Workspace refresh is safe during ' + (web ? 'web' : 'desktop') + ' startup', function(assert) {
    var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(web, 1, true);
    assert.equal(harness.jsl.ready, true);
    assert.ok(harness.startup_workspaces.length > 0);
    assert.ok(harness.startup_workspaces.every(rows => rows.length === 0));
    harness.context.parser = { messages: {} };
    assert.ok(harness.jsl.getWorkspaceProperties().includes('parser'));
  }, { tags: ['unit', 'core'] });

  tests.add('runtime is published once before submodules in ' + (web ? 'web' : 'desktop') + ' mode', function(assert) {
    var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(web, 2);
    assert.equal(harness.jsl.ready, true);
    assert.equal(harness.context.jsl, harness.jsl);
    assert.equal(harness.publications.length, 1);
    assert.ok(harness.constructor_runtimes.every(runtime => runtime === harness.jsl));
    assert.ok(harness.jsl.initial_workspace.includes('jsl'));
    assert.equal(harness.context.public_value, 2);
    assert.equal(harness.context.publicMethod(), harness.jsl);
    assert.equal(Object.hasOwn(harness.context, '_private_value'), false);
    assert.equal(Object.hasOwn(harness.context, '_privateMethod'), false);
    assert.equal(Object.hasOwn(harness.context, '_constructSubmodule'), false);
    assert.equal(harness.jsl.inter.fixture0._privateMethod(), 7);
    assert.equal(harness.jsl.fixture0._private_value, 1);
  }, { tags: ['unit', 'core'] });
}

tests.add('runtime is published without builtin submodules', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(true, 0);
  assert.equal(harness.context.jsl, harness.jsl);
  assert.equal(harness.publications.length, 1);
  assert.ok(harness.jsl.initial_workspace.includes('jsl'));
}, { tags: ['unit', 'core'] });

for(const web of [false, true]) {
  tests.add('Workspace detects shadowed functions in ' + (web ? 'web' : 'desktop'), function(assert) {
    var { jsl, context, timers } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(web, 1);
    var original = context.parser;
    assert.ok(!jsl.getWorkspaceProperties().includes('parser'));

    /**
     * Class for dataflash parser.
     */
    class DataflashParser {}
    context.parser = new DataflashParser();
    assert.ok(jsl.getWorkspaceProperties().includes('parser'));
    var row = jsl.getWorkspace().find(row => row[0] === 'parser');
    assert.equal(row[1], 'object');
    assert.equal(row[2], 'DataflashParser');
    assert.equal(jsl.inter.parser, original);
    for(const value of [() => 42, undefined, null, 0]) {
      context.parser = value;
      assert.ok(jsl.getWorkspaceProperties().includes('parser'));
    }
    Object.defineProperty(context, 'parser', {
      configurable: true, get() {
        throw Error('Workspace must not invoke getters.');
      }
    });
    assert.equal(jsl.getWorkspace().find(row => row[0] === 'parser')[1], 'accessor');
    Object.defineProperty(context, 'parser', jsl._initial_function_descriptors.get('parser'));
    assert.ok(!jsl.getWorkspaceProperties().includes('parser'));
    assert.equal(context.Promise, jsl.override.Promise);
    assert.equal(context.console, jsl.override.console);
    assert.ok(!jsl.getWorkspaceProperties().includes('Promise'));
    const shadow = () => 42;
    context.Promise = shadow;
    timers.forEach(callback => callback());
    assert.equal(context.Promise, shadow);
    assert.ok(jsl.getWorkspaceProperties().includes('Promise'));
  }, { tags: ['unit', 'core'] });
}

tests.add('workspace refresh checks host exclusions only for new or shadowed names', function(assert) {
  const checked = [];
  const { jsl, context } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(true, 1, false,
    name => { checked.push(name); return name === 'host_only'; });
  context.telemetry_value = 42;
  context.host_only = true;
  context.parser = () => {};
  checked.length = 0;

  const names = jsl.getWorkspaceProperties();
  assert.ok(names.includes('telemetry_value'));
  assert.ok(names.includes('parser'));
  assert.ok(!names.includes('host_only'));
  assert.deepEqual(checked.sort(), ['host_only', 'parser', 'telemetry_value']);
}, { tags: ['unit', 'core'] });

tests.add('Workspace snapshots use constructor names without running user getters', function(assert) {
  const { jsl, context } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  let reads = 0;

  /** Represents a workspace value with a custom constructor name. */
  class Sample {}
  Object.defineProperty(Sample, 'name', { get() { reads++; return 'Custom name'; } });
  context.sample = new Sample();
  context.plain_array = [1, 2];
  Object.defineProperty(context, 'empty_accessor', { get: undefined });
  for(let index = 0; index < 5; index++) {
    const rows = jsl.getWorkspace();
    assert.deepEqual(rows.find(row => row[0] === 'sample'), ['sample', 'object', '/']);
    assert.deepEqual(rows.find(row => row[0] === 'plain_array'), ['plain_array', 'object', 'Array']);
    assert.deepEqual(rows.find(row => row[0] === 'empty_accessor'), ['empty_accessor', 'accessor', '/']);
  }
  assert.equal(reads, 0);
}, { tags: ['unit', 'core'] });

tests.add('workspace snapshots reuse constructor metadata only within a refresh', function(assert) {
  const { jsl, context } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(true, 1);

  /** Represents many workspace values sharing the same constructor. */
  class Sample {}
  let lookups = 0;
  const prototype = new Proxy(Sample.prototype, {
    getOwnPropertyDescriptor(target, key) {
      if(key === 'constructor') lookups++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  for(let index = 0; index < 500; index++) context['sample_' + index] = Object.create(prototype);

  const labels = () => jsl.getWorkspace().filter(row => row[0].startsWith('sample_')).map(row => row[2]);
  const first = labels();
  assert.equal(first.length, 500);
  assert.ok(first.every(label => label === 'Sample'));
  assert.equal(lookups, 1);
  Object.defineProperty(Sample, 'name', { value: 'Renamed' });
  assert.ok(labels().every(label => label === 'Renamed'));
  assert.equal(lookups, 2);
}, { tags: ['unit', 'core'] });

tests.add('desktop workspace metadata does not invoke traps on proxied values or constructors', function(assert) {
  const { jsl, context } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  let traps = 0;
  const handler = {
    getPrototypeOf(target) { traps++; return Reflect.getPrototypeOf(target); },
    getOwnPropertyDescriptor(target, key) { traps++; return Reflect.getOwnPropertyDescriptor(target, key); }
  };
  context.proxy_value = new Proxy({}, handler);
  context.proxy_prototype = Object.create(new Proxy({}, handler));
  context.proxy_constructor = Object.create({ constructor: new Proxy(function() {}, handler) });
  const revoked = Proxy.revocable({}, handler);
  context.revoked_proxy = revoked.proxy;
  revoked.revoke();
  for(let index = 0; index < 5; index++) {
    const rows = new Map(jsl.getWorkspace().map(([name, ...metadata]) => [name, metadata]));
    assert.equal(traps, 0);
    assert.deepEqual(rows.get('proxy_value'), ['object', 'Proxy']);
    assert.deepEqual(rows.get('revoked_proxy'), ['object', 'Proxy']);
    assert.deepEqual(rows.get('proxy_prototype'), ['object', '/']);
    assert.deepEqual(rows.get('proxy_constructor'), ['object', '/']);
  }
}, { tags: ['unit', 'core'] });

tests.add('Clear restores shadowed functions and removes user variables', function(assert) {
  var { jsl, context } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_STARTUP_TEST_HELPER.createStartupHarness(false, 1);
  var original = context.parser;
  context.parser = { messages: {} };
  context.flight_data = [1, 2];
  // Isolate resource cleanup while exercising the real workspace clear logic.
  var workersStopped = false;
  var runtime = {
    context: context,
    inter: {
      parallel: { terminate() { workersStopped = true; } },
      system: { _clear() {} },
      sym: { clear() {} }
    },
    _initial_function_descriptors: jsl._initial_function_descriptors,
    getWorkspaceProperties: jsl.getWorkspaceProperties.bind(jsl),
    doCleanup: () => Promise.resolve()
  };
  const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
  runtime.inter.execution = new PRDC_JSLAB_EXECUTION(runtime);
  context.parallel = () => {};
  for(const name of ['clearEventListeners', 'clearImmediates', 'clearAnimationFrames',
    'clearIntervals', 'clearTimeouts', 'clearIdleCallbacks', 'stopPromises',
    'stopSubprocesses', 'unrequireAll', 'onStatsChange']) {
    runtime[name] = () => {};
  }
  jsl.clear.call(runtime);
  assert.ok(workersStopped);
  assert.equal(context.parser, original);
  assert.ok(!Object.hasOwn(context, 'flight_data'));
  assert.ok(!jsl.getWorkspaceProperties().includes('parser'));
}, { tags: ['unit', 'core'] });

if(globalThis.jsl && process.versions.electron) {
  tests.add('test deadlines stay outside the desktop workspace timer registry', async function(assert) {
    const runtime = globalThis.jsl;
    const tester = new PRDC_JSLAB_TESTER('sandbox', { module_filter: 'no module selected', write_report: false });
    const previous = runtime.started_timeouts.size;
    const pending = new runtime._Promise(() => {});
    const timeout = assert.rejects(tester._awaitWithTimeout(pending, 20), /Timeout after 20 ms/);
    assert.equal(runtime.started_timeouts.size, previous);
    await timeout;
  }, { tags: ['integration', 'core'] });
}

exports.MODULE_TESTS = tests;
