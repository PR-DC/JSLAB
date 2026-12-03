/**
 * @file JSLAB non-blocking submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_LIB_NON_BLOCKING } = require('../non-blocking');
var tests = new PRDC_JSLAB_TESTS();

tests.add('Module worker configuration failure terminates the worker before returning', function(assert) {
  const calls = [];
  const worker = {
    postMessage() { throw Error('Invalid module request.'); },
    terminate() { calls.push('terminated'); }
  };
  const lib = new PRDC_JSLAB_LIB_NON_BLOCKING({ inter: {
    env: { _createModuleWorker: () => worker },
    execution: { trackWorker(target) { assert.equal(target, worker); calls.push('tracked'); } }
  } });
  assert.throws(() => lib.initWorker(() => {}), /Invalid module request/);
  assert.deepEqual(calls, ['tracked', 'terminated']);
}, { tags: ['unit', 'async', 'non-blocking'] });

tests.add('module worker startup cannot register with a workspace that replaced its caller', function(assert) {
  const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
  let terminated = 0, configured = 0;
  const worker = {
    postMessage() { configured++; },
    terminate() { terminated++; }
  };
  const jsl = { inter: { env: {} } };
  const execution = jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
  jsl.inter.env._createModuleWorker = () => {
    execution.cancel(null);
    return worker;
  };
  const lib = new PRDC_JSLAB_LIB_NON_BLOCKING(jsl);
  assert.throws(() => lib.initWorker('/worker.js'), /Module worker initialization cancelled/);
  assert.equal(terminated, 1);
  assert.equal(configured, 0);
  assert.equal(execution.workers.size, 0);
}, { tags: ['unit', 'async', 'non-blocking'] });

tests.add('nbwhile waits for a thenable before scheduling another iteration', async function(assert) {
  const pending = [];
  const lib = new PRDC_JSLAB_LIB_NON_BLOCKING({ inter: { setImmediate: callback => pending.push(callback) } });
  let calls = 0, reads = 0, finish;
  lib.nbwhile(() => {
    calls++;
    if(calls > 1) return true;
    return {
      get then() {
        if(++reads > 1) throw Error('then read twice');
        return resolve => { finish = resolve; };
      }
    };
  });
  const iteration = pending.shift()();
  await Promise.resolve();
  assert.equal(reads, 1);
  assert.equal(calls, 1);
  assert.equal(pending.length, 0);
  finish(false);
  await iteration;
  assert.equal(pending.length, 1);
  pending.shift()();
  assert.equal(calls, 2);
  assert.equal(pending.length, 0);
}, { tags: ['unit', 'async', 'non-blocking'] });

tests.add('nbwhile cannot schedule a new iteration after its workspace is cleared', async function(assert) {
  const pending = [];
  const execution = { generation: 0 };
  const lib = new PRDC_JSLAB_LIB_NON_BLOCKING({ inter: { execution, setImmediate: callback => pending.push(callback) } });
  lib.nbwhile(() => { execution.generation++; return false; });
  pending.shift()();
  assert.equal(pending.length, 0);

  let finish;
  lib.nbwhile(() => new Promise(resolve => { finish = resolve; }));
  const iteration = pending.shift()();
  execution.generation++;
  finish(false);
  await iteration;
  assert.equal(pending.length, 0);
}, { tags: ['unit', 'async', 'non-blocking'] });

tests.add('a delay retired during timer registration rejects without retaining a cleanup entry', async function(assert) {
  const execution = { generation: 0 };
  let cleared = 0, registrations = 0;
  const lib = new PRDC_JSLAB_LIB_NON_BLOCKING({ _Promise: Promise, inter: {
    Promise, execution,
    setTimeout() { execution.generation++; return 5; },
    clearTimeout(id) { assert.equal(id, 5); cleared++; }
  }, addForCleanup() { registrations++; return () => {}; } });
  const pending = lib.waitMSeconds(5).catch(error => error.name);
  assert.equal(await Promise.race([pending, new Promise(resolve => setImmediate(() => resolve('pending')))]), 'AbortError');
  assert.equal(cleared, 1);
  assert.equal(registrations, 0);
}, { tags: ['unit', 'async', 'non-blocking'] });

tests.add('wait helpers reject delays that would overflow into an immediate timeout', async function(assert) {
  const delays = [];
  const lib = new PRDC_JSLAB_LIB_NON_BLOCKING({ _Promise: Promise, inter: {
    Promise,
    setTimeout(callback, delay) {
      delays.push(delay);
      queueMicrotask(callback);
      return 1;
    }
  }, addForCleanup() { return () => {}; } });

  await assert.rejects(lib.waitMSeconds(0x80000000), RangeError);
  await assert.rejects(lib.waitSeconds(Infinity), RangeError);
  await assert.rejects(lib.waitMinutes(36000), RangeError);
  assert.deepEqual(delays, []);
  await lib.waitMSeconds(0x7fffffff);
  assert.deepEqual(delays, [0x7fffffff]);
}, { tags: ['unit', 'async', 'non-blocking'] });

tests.add('resetTimeout does not install a replacement after clearing the old timer retires its workspace', function(assert) {
  const execution = { generation: 0 };
  let scheduled = 0;
  const lib = new PRDC_JSLAB_LIB_NON_BLOCKING({ inter: { execution,
    clearTimeout() { execution.generation++; },
    setTimeout() { scheduled++; return 8; }
  } });
  assert.equal(lib.resetTimeout(1, () => {}, 10), undefined);
  assert.equal(scheduled, 0);
}, { tags: ['unit', 'async', 'non-blocking'] });

tests.add('waitMSeconds resolves asynchronously', async function(assert) {
  var t0 = Date.now();
  await jsl.inter.non_blocking.waitMSeconds(15);
  var elapsed = Date.now() - t0;
  assert.ok(elapsed >= 10);
}, { tags: ['unit', 'async', 'non-blocking'], timeout_ms: 5000 });

tests.add('JSLAB immediate scheduling runs asynchronous loop iterations in order', async function(assert) {
  const NativePromise = jsl._Promise;
  const steps = [];
  let finish, timer;
  const done = new NativePromise(resolve => { finish = resolve; });
  const fallback = new NativePromise(resolve => { timer = jsl._setTimeout(() => resolve(false), 250); });
  try {
    jsl.inter.non_blocking.nbwhile(async () => {
      steps.push('enter');
      await NativePromise.resolve();
      steps.push('leave');
      if(steps.length === 4) {
        finish(true);
        return true;
      }
      return false;
    });
    assert.equal(await NativePromise.race([done, fallback]), true);
    assert.deepEqual(steps, ['enter', 'leave', 'enter', 'leave']);
  } finally {
    jsl._clearTimeout(timer);
  }
}, { tags: ['unit', 'async', 'non-blocking'], timeout_ms: 5000 });

tests.add('waitSeconds delegates to millisecond wait', async function(assert) {
  var t0 = Date.now();
  await jsl.inter.non_blocking.waitSeconds(0.02);
  var elapsed = Date.now() - t0;
  assert.ok(elapsed >= 10);
}, { tags: ['unit', 'async', 'non-blocking'], timeout_ms: 5000 });

tests.add('wait cleanup rejects for new observers and silences a deferred await from before cleanup', async function(assert) {
  let scheduled, cleanup;
  let cleared = 0, released = 0;
  const native = jsl._Promise;
  const lib = new PRDC_JSLAB_LIB_NON_BLOCKING({
    _Promise: native,
    inter: {
      Promise: jsl.inter.Promise,
      setTimeout(callback) { scheduled = callback; return 1; },
      clearTimeout(id) { assert.equal(id, 1); cleared++; }
    },
    addForCleanup(_delay, callback) {
      cleanup = callback;
      return () => released++;
    }
  });
  const waiting = lib.waitMinutes(1);
  let continued = false;
  void (async () => {
    try { await waiting; } catch(error) {}
    continued = true;
  })();
  cleanup();
  cleanup();
  scheduled();
  assert.equal(Object.hasOwn(waiting, 'then'), false);
  assert.equal(await waiting.catch(error => error.name), 'AbortError');
  await new native(resolve => jsl._setTimeout(resolve, 0));
  assert.equal(continued, false);
  assert.equal(cleared, 1);
  assert.equal(released, 1);

  const retired_cleanup = cleanup;
  const completed = lib.waitMSeconds(5);
  retired_cleanup();
  scheduled();
  cleanup();
  assert.equal(Object.hasOwn(completed, 'then'), false);
  assert.equal(await completed, undefined);
  assert.equal(released, 2);
  assert.equal(cleared, 1);

  const frozen = Object.freeze(lib.waitMSeconds(5));
  cleanup();
  assert.equal(await frozen.catch(error => error.name), 'AbortError');
  assert.equal(cleared, 2);
}, { tags: ['unit', 'async', 'non-blocking'], timeout_ms: 5000 });

tests.add('clearTimeoutIf cancels timeout when provided', async function(assert) {
  var triggered = false;
  var id = setTimeout(function() {
    triggered = true;
  }, 25);
  var ret = jsl.inter.non_blocking.clearTimeoutIf(id);
  assert.equal(ret, false);
  await new Promise(function(resolve) {
    setTimeout(resolve, 40);
  });
  assert.equal(triggered, false);
}, { tags: ['unit', 'async', 'non-blocking'], timeout_ms: 5000 });

tests.add('resetTimeout re-schedules callback', async function(assert) {
  var counter = 0;
  var id = undefined;
  id = jsl.inter.non_blocking.resetTimeout(id, function() {
    counter += 1;
  }, 50);
  id = jsl.inter.non_blocking.resetTimeout(id, function() {
    counter += 1;
  }, 15);
  await new Promise(function(resolve) {
    setTimeout(resolve, 40);
  });
  assert.equal(counter, 1);
}, { tags: ['unit', 'async', 'non-blocking'], timeout_ms: 5000 });

exports.MODULE_TESTS = tests;
