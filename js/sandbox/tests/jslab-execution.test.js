/**
 * @file JSLAB execution cancellation and cleanup tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for jslab execution test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER {

  /**
   * Creates an isolated test harness.
   * @returns {Object}
   */
  static harness() {
    const calls = [];
    const jsl = { _Promise: Promise, context: { saved: 42 }, pending_top_level_script_finish: true,
      inter: { parallel: { terminate() {
        calls.push('workers');
      } }, system: { _clear() {
        calls.push('system');
      } },
      lang: { string() {
        return 'Ready';
      } }, env: {
        setWorkspace() {
          calls.push('workspace');
        }, codeEvaluated() {
          calls.push('completed');
        },
        setStatus() {
          calls.push('ready');
        }
      } }, onStatsChange() {
        calls.push('stats');
      } };
    for(const name of ['clearEventListeners', 'clearImmediates', 'clearAnimationFrames', 'clearIntervals',
      'clearTimeouts', 'clearIdleCallbacks', 'stopPromises', 'stopSubprocesses', 'doCleanup']) {
      jsl[name] = () => {
        calls.push(name);
      };
    }
    const execution = new PRDC_JSLAB_EXECUTION(jsl);
    jsl.inter.execution = execution;
    return { execution, jsl, calls };
  }
}


const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
const { PRDC_JSLAB_OVERRIDE } = require('../jslab-override');
const { PRDC_JSLAB_LIB } = require('../jslab');
const { PRDC_JSLAB_LIB_FIGURES } = require('../figures');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('interruption releases pending await, aborts resources and preserves workspace', async function(assert) {
  const h = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  const token = h.execution.begin();
  const signal = h.execution.signal();
  const pending = h.execution.wait(new Promise(() => {}), token);
  const rejected = assert.rejects(pending, /interrupted/);
  const result = await h.execution.interrupt(token.id);
  await rejected;
  assert.equal(result.success, true);
  assert.equal(h.execution.valid(token), false);
  assert.equal(signal.aborted, true);
  assert.equal(h.execution.signal().aborted, false);
  assert.equal(h.jsl.context.saved, 42);
  assert.equal(h.calls[h.calls.length - 1], 'ready');
}, { tags: ['unit', 'execution'] });

tests.add('settled resource waits release their interruption handlers during a long evaluation', async function(assert) {
  const { execution } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  const token = execution.begin();
  let reject_source;
  const source = new Promise((_resolve, reject) => { reject_source = reject; });
  const waiting = execution.wait(source);
  for(let value = 0; value < 200; value++) {
    assert.equal(await execution.wait(Promise.resolve(value)), value);
  }
  await assert.rejects(execution.wait(Promise.reject(Error('Resource failed'))), /Resource failed/);
  const unreadable = Promise.resolve();
  Object.defineProperty(unreadable, 'then', { get() { throw Error('Cannot read resource'); } });
  await assert.rejects(execution.wait(unreadable), /Cannot read resource/);
  assert.equal(token.pending_waits?.size, 1);
  execution.cancel(token.id);
  await assert.rejects(waiting, /Execution interrupted/);
  assert.equal(token.pending_waits?.size, 0);
  reject_source(Error('Retired producer failed'));
  await assert.rejects(execution.wait(Promise.reject(Error('Already cancelled'))), /Execution interrupted/);
  assert.equal(token.pending_waits?.size, 0);
  execution.finish(token);
}, { tags: ['unit', 'execution'] });

tests.add('workspace interruption releases pending figure exports and permits another export on the same figure', async function(assert) {
  const { execution, jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  const figures = jsl.inter.figures = new PRDC_JSLAB_LIB_FIGURES(jsl);
  const writes = [];
  jsl.inter.env.writeFileSync = (...args) => writes.push(args);
  let finish_capture;
  const figure = { context: { plot: {
    toImage: () => new Promise(resolve => { finish_capture = resolve; }), toJSON: () => '{}'
  } } };
  figures.open_figures[1] = figure;
  const pending = figures.saveFigure(1, '/retired.svg');
  const interrupted = await execution.interrupt(null);
  assert.deepEqual(interrupted.cleanup_errors, []);
  const completed = await Promise.race([pending.then(() => true), new Promise(setImmediate)]);
  assert.equal(figures.open_figures[1], figure);
  await figures.saveFigure(1, '/current.json');
  finish_capture('data:image/svg+xml,%3Csvg%2F%3E');
  await pending;
  assert.equal(completed, true);
  assert.deepEqual(writes, [['/current.json', '{}']]);
}, { tags: ['unit', 'execution', 'figures'] });

tests.add('cleanup failures are collected while every other resource still gets released', async function(assert) {
  const h = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  h.jsl.clearIntervals = () => {
    throw new Error('interval cleanup failed');
  };
  h.jsl.clearIdleCallbacks = () => { throw null; };
  let completed = false;
  h.jsl.doCleanup = async () => {
    await Promise.resolve();
    completed = true;
  };
  const result = await h.execution.interrupt(null);
  assert.deepEqual(result.cleanup_errors, ['interval cleanup failed', 'null']);
  assert.equal(completed, true);
  assert.ok(h.calls.includes('stopSubprocesses'));
  assert.ok(h.calls.includes('completed'));
}, { tags: ['unit', 'execution'] });

tests.add('workspace clear releases standalone workers and retires callbacks even when another cleanup fails', async function(assert) {
  const { execution, jsl, calls } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  jsl.inter.sym = { clear: () => calls.push('symbolic cleanup') };
  jsl.context.sym = { clear: () => calls.push('shadowed symbolic cleanup') };
  let reads = 0;
  jsl.doCleanup = () => {
    calls.push('registered cleanup');
    return {
      get then() {
        if(++reads > 1) throw Error('then read twice');
        return (_resolve, reject) => reject(Error('registered cleanup failed'));
      }
    };
  };
  jsl.getWorkspaceProperties = () => ['saved'];
  jsl.unrequireAll = () => calls.push('module cleanup');
  jsl._console = { error: error => calls.push(error.message) };
  const token = execution.begin();
  const signal = execution.signal();
  const stale = execution.wrap(() => calls.push('stale callback'));
  execution.trackWorker({ terminate: () => calls.push('standalone worker stopped') });
  jsl.inter.parallel.terminate = () => { throw Error('pool cleanup failed'); };

  PRDC_JSLAB_LIB.prototype.clear.call(jsl);
  stale();
  execution.wrap(() => calls.push('fresh callback'))();

  assert.equal(execution.valid(token), true);
  assert.equal(signal.aborted, true);
  assert.equal(execution.signal().aborted, false);
  assert.equal(execution.workers.size, 0);
  assert.equal(Object.hasOwn(jsl.context, 'saved'), false);
  assert.ok(calls.includes('pool cleanup failed'));
  assert.ok(calls.includes('stopSubprocesses'));
  assert.ok(calls.includes('registered cleanup'));
  assert.ok(calls.includes('symbolic cleanup'));
  assert.equal(calls.includes('shadowed symbolic cleanup'), false);
  assert.ok(calls.includes('standalone worker stopped'));
  assert.ok(calls.includes('module cleanup'));
  assert.ok(calls.includes('fresh callback'));
  assert.equal(calls.includes('stale callback'), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1);
  assert.ok(calls.includes('registered cleanup failed'));
}, { tags: ['unit', 'execution'] });

tests.add('concurrent interruption requests await the same resource cleanup', async function(assert) {
  const h = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  let release, cleanups = 0;
  h.jsl.doCleanup = () => {
    cleanups++;
    return new Promise(resolve => {
      release = resolve;
    });
  };
  const first = h.execution.interrupt(null);
  const second = h.execution.interrupt(null);
  while(!release) {
    await Promise.resolve();
  }
  assert.equal(cleanups, 1);
  release();
  await Promise.all([first, second]);
  assert.equal(h.calls.filter(call => call === 'completed').length, 1);
}, { tags: ['unit', 'execution'] });

tests.add('interrupt starts registered cleanup while a subprocess is still exiting', async function(assert) {
  const { execution, jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  let release;
  let callbacks_started = false;
  jsl.stopSubprocesses = () => new Promise(resolve => { release = resolve; });
  jsl.doCleanup = () => { callbacks_started = true; };
  const stopping = execution.interrupt(null);
  try {
    await new Promise(setImmediate);
    assert.equal(callbacks_started, true);
  } finally {
    release();
    await stopping;
  }
}, { tags: ['unit', 'execution'] });

tests.add('registered cleanup starts every owner before awaiting earlier asynchronous releases', async function(assert) {
  const calls = [];
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const jsl = { cleanup_registry: [] };
  const register = PRDC_JSLAB_LIB.prototype.addForCleanup.bind(jsl);
  register({}, async () => {
    calls.push('first');
    await pending;
    throw Error('first failed');
  });
  register({ _jslabCleanup() { calls.push('second'); throw Error('second failed'); } });
  register({}, () => { calls.push('third'); });
  const stopping = PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  const rejected = assert.rejects(stopping, /first failed; second failed/);
  try {
    assert.deepEqual(calls, ['first', 'second', 'third']);
    assert.equal(jsl.cleanup_registry.length, 0);
  } finally {
    release();
    await rejected;
  }
}, { tags: ['unit', 'execution'] });

tests.add('cancelled callbacks cannot write after a new evaluation starts', async function(assert) {
  const h = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  const old = h.execution.begin();
  let value = 0;
  const callback = h.execution.wrap(function(delta) {
    value += delta + this.offset;
  });
  callback.call({ offset: 2 }, 3);
  assert.equal(value, 5);
  await h.execution.interrupt(old.id);
  h.execution.begin();
  callback.call({ offset: 2 }, 100);
  assert.equal(value, 5);
  const fresh = h.execution.wrap(() => {
    value++;
  });
  fresh();
  assert.equal(value, 6);
}, { tags: ['unit', 'execution'] });

tests.add('stale cancellation cannot cancel a newer execution', async function(assert) {
  const h = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  const old = h.execution.begin();
  h.execution.finish(old);
  const current = h.execution.begin();
  await assert.rejects(h.execution.interrupt(old.id), /Stale/);
  h.execution.finish(old);
  assert.equal(h.execution.current, current);
  assert.equal(h.execution.valid(current), true);
}, { tags: ['unit', 'execution'] });

tests.add('tracked timeout callback is guarded even if it was already queued when cancelled', async function(assert) {
  const h = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  let queued;
  let writes = 0;
  h.jsl._setTimeout = callback => {
    queued = callback;
    return 1;
  };
  h.jsl.started_timeouts = new Set();
  h.jsl.inter.array = { removeElementByValue(array, value) {
    array.splice(array.indexOf(value), 1);
  } };
  const override = Object.create(PRDC_JSLAB_OVERRIDE.prototype);
  override.jsl = h.jsl;
  override.setTimeout(() => {
    writes++;
  }, 1);
  await h.execution.interrupt(null);
  queued();
  assert.equal(writes, 0);
}, { tags: ['unit', 'execution'] });

tests.add('A worker termination failure leaves other owned workers and cleanup steps able to finish', async function(assert) {
  const { execution, calls } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  execution.trackWorker({ terminate() { throw Error('Worker termination failed'); } });
  execution.trackWorker({ terminate() { calls.push('second worker'); } });
  const errors = await execution.cleanupResources();
  assert.deepEqual(errors, ['Worker termination failed']);
  assert.ok(calls.includes('second worker'));
  assert.ok(calls.includes('doCleanup'));
  assert.equal(execution.workers.size, 0);
});

tests.add('Naturally closed workers leave the execution registry without terminating twice', function(assert) {
  const { execution } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  let terminated = 0;
  const worker = Object.assign(new EventTarget(), { closed: false, terminate() { terminated++; } });
  execution.trackWorker(worker);
  worker.dispatchEvent(new Event('error'));
  assert.equal(execution.workers.size, 1);
  worker.closed = true;
  worker.dispatchEvent(new Event('close'));
  assert.equal(execution.workers.size, 0);
  const failed = Object.assign(new EventTarget(), { closed: false, terminate() { terminated++; } });
  execution.trackWorker(failed);
  failed.closed = true;
  failed.dispatchEvent(new Event('error'));
  assert.equal(execution.workers.size, 0);
  execution.stopWorkers();
  assert.equal(terminated, 0);
}, { tags: ['unit', 'execution'] });

tests.add('worker tracking rolls back failed registration and termination survives listener errors', function(assert) {
  const { execution, jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EXECUTION_TEST_HELPER.harness();
  const attached = new Map(), reports = [];
  jsl._console = { error: error => reports.push(error.message) };
  let fail_registration = true, terminated = 0;
  const worker = {
    addEventListener(type, listener) {
      if(fail_registration && type === 'error') throw Error('Worker registration failed');
      attached.set(type, listener);
    },
    removeEventListener(type) {
      attached.delete(type);
      if(!fail_registration && type === 'close') throw Error('Worker listener release failed');
    },
    terminate() { terminated++; }
  };
  assert.throws(() => execution.trackWorker(worker), /Worker registration failed/);
  assert.equal(execution.workers.size, 0);
  assert.equal(attached.size, 0);
  fail_registration = false;
  execution.trackWorker(worker);
  execution.stopWorkers();
  assert.equal(execution.workers.size, 0);
  assert.equal(attached.size, 0);
  assert.equal(terminated, 1);
  assert.deepEqual(reports, ['Worker listener release failed']);
}, { tags: ['unit', 'execution'] });

exports.MODULE_TESTS = tests;
