/**
 * @file JSLAB non-blocking submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

tests.add('Module worker configuration failure terminates the worker before returning', function(assert) {
  const { execution, non_blocking } = jsl.inter;
  const before = [...execution.workers];
  assert.throws(() => non_blocking.initWorker(() => {}), error => error.name === 'DataCloneError');
  assert.deepEqual([...execution.workers], before);
}, { tags: ['command-window', 'async', 'non-blocking'] });

tests.add('module worker startup cannot register with a workspace that replaced its caller', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'retire a workspace during module worker creation',
    workspace_fixture: fixtures['workspace-observation'],
    fun: function(assert, observe) {
      const { execution, non_blocking } = jsl.inter;
      let worker, terminated = 0, configured = 0;
      observe(jsl.context, 'Worker', proceed => {
        execution.clearWorkspaceResources();
        worker = proceed();
        observe(worker, 'postMessage', post => {
          configured++;
          return post();
        });
        observe(worker, 'terminate', terminate => {
          terminated++;
          return terminate();
        });
        return worker;
      });
      try {
        assert.throws(() => non_blocking.initWorker('/worker.js'), /Module worker initialization cancelled/);
        assert.ok(worker);
        assert.equal(terminated, 1);
        assert.equal(configured, 0);
        assert.equal(execution.workers.has(worker), false);
      } finally {
        if(worker && !terminated) worker.terminate();
      }
    }
  }, assert);
}, { tags: ['gui', 'async', 'non-blocking'], gui_overrides: ['workspace-observation'] });

tests.add('nbwhile waits for a thenable before scheduling another iteration', async function(assert) {
  let calls = 0, reads = 0, finish;
  nbwhile(() => {
    if(++calls > 1) return true;
    return {
      get then() {
        if(++reads > 1) throw Error('then read twice');
        return resolve => { finish = resolve; };
      }
    };
  });
  await assert.waitFor(() => finish, 'the loop to read its thenable');
  try {
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
    assert.equal(reads, 1);
    assert.equal(calls, 1);
  } finally {
    finish(false);
  }
  await assert.waitFor(() => calls === 2, 'the second iteration after releasing the thenable');
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
  assert.equal(calls, 2);
}, { tags: ['command-window', 'async', 'non-blocking'] });

tests.add('nbwhile cannot schedule a new iteration after its workspace is cleared', async function(assert) {
  const { execution } = jsl.inter;
  let sync_calls = 0;
  let ready;
  const cleared = new jsl._Promise(resolve => { ready = resolve; });
  nbwhile(() => {
    if(++sync_calls === 1) {
      execution.clearWorkspaceResources();
      ready();
    }
    return sync_calls > 1;
  });
  await cleared;
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
  assert.equal(sync_calls, 1);

  let finish, async_calls = 0;
  nbwhile(() => ++async_calls === 1 ? new jsl._Promise(resolve => { finish = resolve; }) : true);
  await assert.waitFor(() => finish, 'the first asynchronous iteration');
  execution.clearWorkspaceResources();
  finish(false);
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
  assert.equal(async_calls, 1);
}, { tags: ['command-window', 'async', 'non-blocking'] });

tests.add('a delay retired during timer registration rejects without retaining a cleanup entry', async function(assert) {
  const { execution, non_blocking } = jsl.inter;
  const delay = { valueOf() { execution.clearWorkspaceResources(); return 20; } };
  await assert.rejects(non_blocking.waitMSeconds(delay), error => error.name === 'AbortError');
  assert.equal(non_blocking._wait_batch, undefined);
  assert.equal(jsl.started_timeouts.size, 0);
}, { tags: ['command-window', 'async', 'non-blocking'] });

tests.add('wait helpers reject delays that would overflow into an immediate timeout', async function(assert) {
  const { non_blocking, execution } = jsl.inter;
  const before = [...jsl.started_timeouts];
  await assert.rejects(waitMSeconds(0x80000000), RangeError);
  await assert.rejects(waitSeconds(Infinity), RangeError);
  await assert.rejects(waitMinutes(36000), RangeError);
  assert.deepEqual([...jsl.started_timeouts], before);

  const max = waitMSeconds(0x7fffffff);
  assert.equal(non_blocking._wait_batch.pending.size, 1);
  assert.equal(jsl.started_timeouts.size, before.length + 1);
  execution.clearWorkspaceResources();
  await assert.rejects(max, error => error.name === 'AbortError');
  assert.equal(non_blocking._wait_batch, undefined);
}, { tags: ['command-window', 'async', 'non-blocking'] });

tests.add('resetTimeout does not install a replacement after clearing the old timer retires its workspace', async function(assert) {
  const { execution } = jsl.inter;
  let calls = 0;
  const old = setTimeout(() => { calls++; }, 10);
  const timer = { valueOf() { execution.clearWorkspaceResources(); return old; } };
  assert.equal(resetTimeout(timer, () => { calls++; }, 10), undefined);
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 25));
  assert.equal(calls, 0);
}, { tags: ['command-window', 'async', 'non-blocking'] });

tests.add('waitMSeconds resolves asynchronously', async function(assert) {
  var t0 = Date.now();
  await jsl.inter.non_blocking.waitMSeconds(15);
  var elapsed = Date.now() - t0;
  assert.ok(elapsed >= 10);
}, { tags: ['command-window', 'async', 'non-blocking'], timeout_ms: 5000 });

tests.add('non-blocking scheduling preserves order and retires callbacks on workspace clear', async function(assert) {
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

  const events = [];
  const interval = setInterval(() => events.push('retired interval'), 5);
  assert.equal(clearIntervalIf(interval), false);
  assert.equal(jsl.started_intervals.has(interval), false);
  clearImmediate(nbrun(() => events.push('cancelled')));
  await new NativePromise(resolve => nbrun(() => {
    events.push('first');
    nbnext(() => { events.push('next'); resolve(); });
  }));
  nbrun(() => events.push('retired first'));
  nbnext(() => events.push('retired next'));
  const scheduled = jsl.started_immediates.size;
  jsl.clear();
  assert.equal(scheduled, 2);
  assert.equal(jsl.started_immediates.size, 0);
  await new NativePromise(resolve => nbnext(() => { events.push('new next'); resolve(); }));
  assert.equal(jsl.started_immediates.size, 0);
  assert.deepEqual(events, ['first', 'next', 'new next']);
}, { tags: ['command-window', 'async', 'non-blocking', 'non-blocking-scheduling-migration'], timeout_ms: 10000 });

tests.add('waitSeconds delegates to millisecond wait', async function(assert) {
  var t0 = Date.now();
  await jsl.inter.non_blocking.waitSeconds(0.02);
  var elapsed = Date.now() - t0;
  assert.ok(elapsed >= 10);
}, { tags: ['command-window', 'async', 'non-blocking'], timeout_ms: 5000 });

tests.add('wait cleanup rejects for new observers and silences a deferred await from before cleanup', async function(assert) {
  const { execution, non_blocking } = jsl.inter;
  const previous = new Set(jsl.cleanup_registry);
  const waiting = waitMinutes(1);
  const pending = [waiting, ...Array.from({ length: 63 }, () => waitSeconds(60))];
  assert.equal(jsl.cleanup_registry.length, previous.size + 1);
  assert.equal(non_blocking._wait_batch.pending.size, pending.length);
  let continued = false;
  void (async () => {
    try { await waiting; } catch(error) {}
    continued = true;
  })();
  await jsl._Promise.resolve();
  const cleanup = jsl.cleanup_registry.find(entry => !previous.has(entry))?.fun;
  assert.equal(typeof cleanup, 'function');
  jsl.clear();
  cleanup();
  assert.equal(Object.hasOwn(waiting, 'then'), false);
  const cancelled = await jsl._Promise.allSettled(pending);
  assert.ok(cancelled.every(result => result.status === 'rejected' && result.reason.name === 'AbortError'));
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
  assert.equal(continued, false);
  assert.equal(non_blocking._wait_batch, undefined);

  const completed = waitMSeconds(5);
  cleanup();
  assert.equal(await completed, undefined);
  assert.equal(Object.hasOwn(completed, 'then'), false);
  await jsl._Promise.all(Array.from({ length: 64 }, () => waitMSeconds(2)));
  assert.equal(jsl.started_timeouts.size, 0);

  const frozen = Object.freeze(waitMSeconds(100));
  execution.clearWorkspaceResources();
  assert.equal(await frozen.catch(error => error.name), 'AbortError');
  assert.equal(non_blocking._wait_batch, undefined);
}, { tags: ['command-window', 'async', 'non-blocking', 'workspace-clear-migration'] });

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
}, { tags: ['command-window', 'async', 'non-blocking'], timeout_ms: 5000 });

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
}, { tags: ['command-window', 'async', 'non-blocking'], timeout_ms: 5000 });

exports.MODULE_TESTS = tests;
