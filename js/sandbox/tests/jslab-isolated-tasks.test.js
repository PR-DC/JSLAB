/**
 * @file Isolated scientific task lifecycle tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for jslab isolated tasks test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER {

  /**
   * Creates an isolated test harness.
   * @returns {Object}
   */
  static harness() {
    const calls = [];

    /**
     * Makes native await read the task promise's guarded then method.
     */
    class FixturePromise extends Promise {}

    const jsl = { _Promise: Promise, cleanup_registry: [], inter: { Promise: FixturePromise, execution: {},
      setTimeout, clearTimeout, env: {
        babel_parser: require('@babel/parser'),
        runInterruptibleTask(id, source, args) {
          calls.push({ id, source, args });
          return new Promise(resolve => {
            calls.resolve = resolve;
          });
        },
        async cancelInterruptibleTask(id) {
          calls.push({ cancelled: id });
        }
    } }, addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup };
    return { jsl, calls, lib: new PRDC_JSLAB_LIB_NON_BLOCKING(jsl) };
  }
}

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_LIB_NON_BLOCKING } = require('../non-blocking');
const { PRDC_JSLAB_LIB } = require('../jslab');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;


tests.add('isolated tasks return copied results structured errors and release cleanup registrations', async assert => {
  const h = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER.harness();
  let pending = h.lib.runInterruptible(x => x + 1, [41]);
  assert.equal(h.calls[0].args[0], 41);
  assert.equal(h.jsl.cleanup_registry.length, 1);
  h.calls.resolve({ success: true, value: 42 });
  assert.equal(await pending, 42);
  assert.equal(h.jsl.cleanup_registry.length, 0);
  pending = h.lib.runInterruptible(() => {});
  const failure = assert.rejects(pending, /task error/);
  h.calls.resolve({ success: false, error: 'task error', error_details: { path: 'child.jsl', line: 3 } });
  await failure;
  assert.equal(h.jsl.cleanup_registry.length, 0);
  assert.throws(() => h.lib.runInterruptible(null), /function/);
  assert.throws(() => h.lib.runInterruptible(() => {}, [], { timeout_ms: -1 }), /positive/);
  h.jsl.inter.env.runInterruptibleTask = () => {
    throw Error('transport unavailable');
  };
  await assert.rejects(h.lib.runInterruptible(() => {}), /transport unavailable/);
  assert.equal(h.jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'execution'] });

tests.add('isolated transport failures release the task even when the error cannot be inspected', async assert => {
  const { jsl, lib } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER.harness();
  const failure = { get message() { throw Error('Cannot read message'); } };
  jsl.inter.env.runInterruptibleTask = () => { throw failure; };
  await assert.rejects(lib.runInterruptible(() => {}), /Isolated task failed/);
  assert.equal(jsl.cleanup_registry.length, 0);
  jsl.inter.env.runInterruptibleTask = () => Promise.reject(failure);
  await assert.rejects(lib.runInterruptible(() => {}), /Isolated task failed/);
  assert.equal(jsl.cleanup_registry.length, 0);
  assert.equal(lib._isolated_observers.size, 0);
}, { tags: ['unit', 'execution'] });

tests.add('isolated task timeout and AbortSignal stop the owned job before rejecting', async assert => {
  const h = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER.harness();
  const controller = new AbortController();
  const pending = h.lib.runInterruptible(() => {}, [], { signal: controller.signal });
  const rejected = assert.rejects(pending, /aborted/);
  controller.abort();
  await rejected;
  assert.equal(h.calls[1].cancelled, h.calls[0].id);
  h.calls.resolve({ success: true, value: 'late result' });
  assert.equal(h.jsl.cleanup_registry.length, 0);
  await assert.rejects(h.lib.runInterruptible(() => {}, [], { timeout_ms: 10 }), /timed out/);
  assert.equal(h.calls[3].cancelled, h.calls[2].id);
  assert.equal(h.jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'execution'] });

tests.add('isolated task rejects an overflowing timeout before creating a timer or starting work', async function(assert) {
  const { jsl, lib, calls } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER.harness();
  const timers = [];
  jsl.inter.setTimeout = (_callback, ms) => timers.push(ms);
  let task;
  try {
    assert.throws(() => {
      task = lib.runInterruptible(() => {}, [], { timeout_ms: 0x80000000 });
    }, RangeError);
    assert.deepEqual(timers, []);
    assert.equal(calls.length, 0);
    assert.equal(jsl.cleanup_registry.length, 0);
  } finally {
    calls.resolve?.({ success: true });
    await task?.catch(() => {});
  }
}, { tags: ['unit', 'execution'] });

tests.add('isolated tasks settle on cancellation and completion despite a timer cleanup failure', async assert => {
  const { jsl, lib, calls } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER.harness();
  const released = [];
  jsl.inter.setTimeout = () => 1;
  jsl.inter.clearTimeout = () => { throw Error('Timer cleanup failed'); };
  const signal = {
    addEventListener() {},
    removeEventListener(type) { released.push(type); }
  };
  const pending = lib.runInterruptible(() => {}, [], { timeout_ms: 500, signal });
  await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  const error = await pending.catch(error => error);
  assert.equal(error.name, 'AbortError');
  assert.equal(error.cause.message, 'Timer cleanup failed');
  assert.deepEqual(released, ['abort']);
  assert.equal(calls[1].cancelled, calls[0].id);
  assert.equal(lib._isolated_observers.size, 0);

  const finishing = lib.runInterruptible(() => 42, [], { timeout_ms: 500 });
  const failed = assert.rejects(finishing, /Timer cleanup failed/);
  calls.resolve({ success: true, value: 42 });
  await failed;
  assert.equal(jsl.cleanup_registry.length, 0);
  assert.equal(lib._isolated_observers.size, 0);
}, { tags: ['unit', 'execution'] });

tests.add('isolated worker accepts one readiness message and drops messages after cancellation', async assert => {
  const { jsl, lib } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER.harness();
  delete jsl.inter.env.runInterruptibleTask;
  let expireStartup;
  jsl._setTimeout = (callback, delay) => {
    assert.equal(delay, 30000);
    expireStartup = callback;
    return 1;
  };
  jsl._clearTimeout = () => { expireStartup = undefined; };
  const previous = globalThis.Worker;
  let worker;

  /**
   * Captures worker messages without starting a scientific runtime.
   */
  globalThis.Worker = class {

    /**
     * Captures the isolated task identity and its outbound messages.
     * @param {string} _url Worker script URL.
     * @param {Object} options Worker options containing the job name.
     */
    constructor(_url, options) {
      this.name = options.name;
      this.messages = [];
      worker = this;
    }

    /**
     * Records a task dispatched from the parent.
     * @param {Object} message Parent task request.
     * @returns {void}
     */
    postMessage(message) { this.messages.push(message); }

    /**
     * Marks the worker retired.
     * @returns {void}
     */
    terminate() { this.terminated = true; }
  };
  const controller = new AbortController();
  try {
    const task = lib.runInterruptible(x => x, [4], { signal: controller.signal });
    const failed = assert.rejects(task, /aborted/);
    const deliver = worker.onmessage;
    deliver({ data: { type: 'task-ready', id: worker.name } });
    deliver({ data: { type: 'task-ready', id: worker.name } });
    assert.equal(worker.messages.length, 1);
    assert.equal(expireStartup, undefined);
    let portsClosed = 0;
    deliver({ data: { type: 'unrelated' }, ports: [{ close() { portsClosed++; } }] });
    assert.equal(portsClosed, 1);
    controller.abort();
    await failed;
    deliver({ data: { type: 'task-ready', id: worker.name } });
    assert.equal(worker.messages.length, 1);
    assert.equal(worker.terminated, true);
    assert.equal(jsl.cleanup_registry.length, 0);

    const loading = lib.runInterruptible(x => x);
    const timedOut = assert.rejects(loading, /initialization timed out/);
    expireStartup();
    await timedOut;
    assert.equal(expireStartup, undefined);
    assert.equal(worker.terminated, true);
    assert.equal(jsl.cleanup_registry.length, 0);
  } finally {
    controller.abort();
    globalThis.Worker = previous;
  }
}, { tags: ['unit', 'execution'] });

tests.add('aborting while a task snapshots arguments or creates its worker releases startup resources', async assert => {
  const { jsl, lib, calls } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER.harness();
  delete jsl.inter.env.runInterruptibleTask;
  const previous = globalThis.Worker;
  const snapshot = new AbortController(), startup = new AbortController();
  let created = 0, terminated = 0;

  /** Simulates an abort during native worker construction. */
  globalThis.Worker = class {

    /** Creates a worker whose startup synchronously cancels the task. */
    constructor() { created++; startup.abort(); }

    /**
     * Releases the worker.
     * @returns {void}
     */
    terminate() { terminated++; }
  };
  jsl._setTimeout = () => { throw Error('Cancelled worker scheduled a startup timer'); };
  try {
    const args = [{ get item() { snapshot.abort(); return 1; } }];
    await assert.rejects(lib.runInterruptible(value => value, args, { signal: snapshot.signal }), /aborted/);
    assert.equal(created, 0);
    assert.equal(calls.length, 0);
    await assert.rejects(lib.runInterruptible(() => {}, [], { signal: startup.signal }), /aborted/);
    assert.equal(created, 1);
    assert.equal(terminated, 1);
    assert.equal(calls.length, 0);
    assert.equal(jsl.cleanup_registry.length, 0);
    assert.equal(lib._isolated_observers.size, 0);
  } finally {
    globalThis.Worker = previous;
  }
}, { tags: ['unit', 'execution'] });

tests.add('isolated tasks serialize methods with computed names and reject native functions before starting', async assert => {
  const { jsl, calls, lib } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER.harness();
  const name = Symbol('parent key');
  const operations = {
    async [name]({ value = 1 } = {}, ...extra) {
      return value + extra.length;
    }
  };
  assert.throws(() => lib.runInterruptible(Math.max), /Cannot serialize this worker function/);
  assert.equal(calls.length, 0);
  assert.equal(jsl.cleanup_registry.length, 0);
  const pending = lib.runInterruptible(operations[name], [{}, 'extra']);
  const { source, args } = calls[0];
  const operation = new Function('return (' + source + ')')();
  calls.resolve({ success: true, value: await operation(...args) });
  assert.equal(await pending, 2);
}, { tags: ['unit', 'execution'] });

tests.add('workspace cleanup cancels an isolated task once and settles it even when cancellation fails', async assert => {
  const { jsl, calls, lib } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER.harness();
  const controller = new AbortController();
  const failure = new Error('Cancellation transport unavailable');
  let stop_count = 0;
  jsl.inter.env.cancelInterruptibleTask = async () => {
    stop_count++;
    controller.abort();
    throw failure;
  };
  const result = lib.runInterruptible(() => {}, [], { signal: controller.signal });
  let stale = false;
  void (async () => {
    try { await result; } catch(error) {}
    stale = true;
  })();
  await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  const error = await result.catch(error => error);
  assert.equal(error.name, 'AbortError');
  assert.equal(error.cause, failure);
  assert.equal(stale, false);
  assert.equal(stop_count, 1);
  assert.equal(jsl.cleanup_registry.length, 0);
  calls.resolve({ success: true, value: 'late result' });
  await assert.rejects(lib.runInterruptible(() => {}, [], { signal: controller.signal }), /aborted/);
  assert.equal(calls.length, 1);
  assert.equal(stop_count, 1);
}, { tags: ['unit', 'execution'] });

tests.add('workspace cleanup waits for a previously requested isolated stop and only admits new observers', async assert => {
  const { jsl, calls, lib } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_ISOLATED_TASKS_TEST_HELPER.harness();
  const controller = new AbortController();
  let finish_stop, stop_count = 0;
  jsl.inter.env.cancelInterruptibleTask = () => {
    stop_count++;
    return new Promise(resolve => { finish_stop = resolve; });
  };
  const pending = lib.runInterruptible(() => {}, [], { signal: controller.signal });
  let stale = false;
  void (async () => {
    try { await pending; } catch(error) {}
    stale = true;
  })();
  controller.abort();
  assert.equal(jsl.cleanup_registry.length, 1);
  lib._retireIsolatedTaskObservers();
  const observed = pending.catch(error => error);
  const cleanup = PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  let cleaned = false;
  void cleanup.then(() => { cleaned = true; });
  await Promise.resolve();
  assert.equal(cleaned, false);
  assert.equal(stop_count, 1);
  finish_stop();
  await cleanup;
  assert.equal((await observed).name, 'AbortError');
  assert.equal(stale, false);
  assert.equal(jsl.cleanup_registry.length, 0);
  calls.resolve({ success: true, value: 'late' });
}, { tags: ['unit', 'execution'] });
