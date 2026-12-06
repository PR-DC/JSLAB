/**
 * @file JSLAB parallel submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

/**
 * Runs a parallel scenario with a named observer at the native Worker boundary.
 * @param {string} name Scenario name.
 * @param {Function} fun Scenario body executed through the Command Window.
 * @returns {void}
 */
function addWorkerScenario(name, fun) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name,
    fun,
    timeout_ms: 20000,
    workspace_fixture: fixtures['workspace-observation']
  }, assert), { tags: ['gui', 'parallel'], gui_overrides: ['workspace-observation'], timeout_ms: 30000 });
}

tests.add('getProcessorsNum returns configured processor count', function(assert) {
  const configured = jsl.inter.env.processors_number;
  assert.ok(Number.isSafeInteger(configured) && configured > 0);
  assert.equal(parallel.getProcessorsNum(), configured);
}, { tags: ['parallel', 'command-window'] });

tests.add('getProcessorsNum uses the worker processor count or its fallback', async function(assert) {
  try {
    const count = await parallel.run({}, null, [], () => ({
      requested: parallel.getProcessorsNum(), available: jsl.inter.env.processors_number
    }));
    assert.equal(count.requested, count.available || 4);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 20000 });

tests.add('worker readiness exposes the supplied context to the first job', async function(assert) {
  try {
    parallel.init(1, { alpha: 3 });
    assert.equal(await parallel.run({}, null, [], () => self.alpha), 3);
    assert.equal(parallel.worker_pool[0].pool_ready, true);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 20000 });

tests.add('Parallel worker replies survive shadowed globals and uninspectable errors', async function(assert) {
  try {
    parallel.init(1, { postMessage: null }, function() { this.factor = 2; });
    assert.equal(await parallel.run({}, null, [21], value => value * self.factor), 42);
    await assert.rejects(parallel.run({}, null, [], () => {
      throw {
        get stack() { throw Error('stack unavailable'); },
        toString() { throw Error('not printable'); }
      };
    }), /An uninspectable value was thrown/);
    assert.equal(await parallel.run({}, null, [], () => 3), 3);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 20000 });

tests.add('Parallel pool dispatches only one task at readiness and settles every task on termination', async function(assert) {
  try {
    parallel.init(1);
    const [worker] = parallel.worker_pool;
    const first = parallel.run({}, null, ['first'], value => value);
    const running = assert.rejects(parallel.run({}, null, [], () => new Promise(() => {})), /pool terminated/);
    const queued = assert.rejects(parallel.run({}, null, [], () => 'must remain queued'), /pool terminated/);
    assert.equal(worker.task, undefined);
    assert.equal(parallel._queuedTaskCount(), 3);
    assert.equal(await first, 'first');
    assert.ok(worker.task);
    assert.equal(parallel._queuedTaskCount(), 1);
    parallel.terminate();
    await Promise.all([running, queued]);
    assert.equal(worker.onmessage, null);
    assert.equal(jsl.inter.execution.workers.has(worker), false);
    assert.deepEqual(parallel.worker_pool, []);
    assert.deepEqual(parallel.task_queue, []);
    assert.equal(parallel.is_initialized, false);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 60000 });

tests.add('Parallel dispatch preserves FIFO across queue compaction, termination and restart', async function(assert) {
  try {
    parallel.init(1);
    const completed = [];
    const work = value => value < 1200 ? value : new Promise(() => {});
    const submitted = Array.from({ length: 2200 }, (_, value) =>
      parallel.run({}, null, [value], work).then(result => {
        completed.push(result);
        return result;
      }, error => error.message));
    await submitted[1199];
    assert.deepEqual(completed, Array.from({ length: 1200 }, (_, value) => value));
    assert.ok(parallel._queue_head < 1200);
    parallel.terminate();
    const results = await Promise.all(submitted);
    assert.ok(results.slice(1200).every(value => value === 'Parallel worker pool terminated.'));
    assert.equal(await parallel.run({}, null, [42], work), 42);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 60000 });

addWorkerScenario('Parallel termination settles all jobs when a retired worker cannot detach a handler', async function(assert, observe) {
  const { execution } = jsl.inter;
  try {
    parallel.init(2);
    await assert.waitFor(() => parallel.worker_pool.every(worker => worker.pool_ready), 'both native workers to start');
    const workers = [...parallel.worker_pool];
    const [broken] = workers;
    let failures = 0;
    observe.setter(broken, 'onmessageerror', (detach, handler) => {
      if(handler !== null) return detach();
      failures++;
      throw Error('Worker handler is unavailable');
    });
    const first = assert.rejects(parallel.run({}, null, [], () => new Promise(() => {})), /pool terminated/);
    const second = assert.rejects(parallel.run({}, null, [], () => new Promise(() => {})), /pool terminated/);
    assert.ok(workers.every(worker => worker.task));
    parallel.terminate();
    await Promise.all([first, second]);
    assert.equal(failures, 1);
    assert.equal(broken.onclose, null);
    assert.ok(workers.every(worker => !execution.workers.has(worker)));
    assert.deepEqual(parallel.worker_pool, []);
  } finally {
    parallel.terminate();
  }
});

tests.add('Parallel startup failure rejects queued work and allows a fresh pool', async function(assert) {
  try {
    parallel.init(1, {}, () => { throw Error('setup failed'); });
    const [worker] = parallel.worker_pool;
    const first = assert.rejects(parallel.run({}, null, [], () => 1), /setup failed/);
    const second = assert.rejects(parallel.run({}, null, [], () => 2), /setup failed/);
    await Promise.all([first, second]);
    assert.equal(jsl.inter.execution.workers.has(worker), false);
    assert.deepEqual(parallel.worker_pool, []);
    assert.equal(parallel._queuedTaskCount(), 0);
    parallel.terminate();
    await assert.rejects(parallel.run({}, null, [() => {}], () => 1), /clone/);
    assert.equal(await parallel.run({}, null, ['valid'], value => value), 'valid');
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 60000 });

tests.add('Parallel ranges use the default worker count and support descending and single-value ranges', async function(assert) {
  try {
    const identity = value => value;
    assert.deepEqual(await parallel.parfor(0, 5, 2, undefined, {}, null, identity), [0, 2, 4]);
    assert.equal(parallel._worker_capacity, parallel.getProcessorsNum());
    const environment = jsl.inter.env;
    assert.deepEqual(await parallel.run({}, null, [], () => {
      const worker = jsl.inter.env;
      return { is_worker: worker.is_worker, platform: worker.platform, version: worker.version,
        total: worker.math.sum([2, 3]), buildShareLink: typeof buildShareLink, loadPyodide: typeof loadPyodide };
    }), { is_worker: true, platform: environment.platform, version: environment.version, total: 5,
      buildShareLink: 'function', loadPyodide: 'function' });
    assert.deepEqual(await parallel.parfor(5, 0, -2, 2, {}, null, identity), [5, 3, 1]);
    assert.deepEqual(await parallel.parfor(5, 5, 1, 2, {}, null, identity), [5]);
    assert.deepEqual(await parallel.parfor(0, 0.3, 0.1, 2, {}, null, identity), [0, 0.1, 0.2, 0.3]);
    const invalid = error => error.message === '@parfor: ' + jsl.inter.lang.string(198);
    await assert.rejects(parallel.parfor(1n, 3n, 1, 2, {}, null, identity), invalid);
    const first = 2 ** 53;
    await assert.rejects(parallel.parfor(first, first + 4, 1, 2, {}, null, identity), invalid);
    assert.deepEqual(await parallel.parfor(first, first + 4, 2, 2, {}, null, identity), [first, first + 2, first + 4]);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 60000 });

tests.add('parallel ranges too large to return as an array never start workers', async function(assert) {
  await assert.rejects(parallel.parfor(0, 0xffffffff, 1, 2, {}, null, value => value),
    error => error.message === '@parfor: ' + jsl.inter.lang.string(198));
  assert.deepEqual(parallel.worker_pool, []);
  assert.equal(parallel.is_initialized, false);
}, { tags: ['parallel', 'command-window'], timeout_ms: 60000 });

tests.add('Failed parallel ranges cancel unfinished chunks and preserve unrelated jobs', async function(assert) {
  try {
    parallel.init(2);
    await assert.waitFor(() => parallel.worker_pool.every(worker => worker.pool_ready),
      'both range workers to initialize', 10000);
    const [first, stalled] = parallel.worker_pool;
    const batch = assert.rejects(parallel.parfor(0, 7, 1, 4, {}, null, value => {
      if(value === 0) throw Error('chunk failed');
      return new Promise(() => {});
    }), /chunk failed/);
    const unrelated = parallel.run({}, null, ['unrelated'], value => value);
    assert.equal(parallel._queuedTaskCount(), 3);
    await batch;
    assert.equal(jsl.inter.execution.workers.has(stalled), false);
    assert.equal(parallel._queuedTaskCount(), 0);
    assert.equal(await unrelated, 'unrelated');
    assert.deepEqual(parallel.worker_pool, [first]);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 20000 });

addWorkerScenario('A silent parallel worker times out and the pool can restart', async function(assert, observe) {
  const schedule = jsl._setTimeout;
  let accelerating = true, startup_timers = 0;
  observe(jsl, '_setTimeout', (proceed, callback, delay, ...args) => {
    if(!accelerating || delay !== 30000) return proceed();
    startup_timers++;
    return schedule.call(jsl, callback, 1000, ...args);
  });
  try {
    parallel.init(1, {}, () => new Promise(() => {}));
    accelerating = false;
    assert.equal(startup_timers, 1);
    const [silent] = parallel.worker_pool;
    await assert.rejects(parallel.run({}, null, [], () => true), /initialization timed out/);
    assert.equal(jsl.inter.execution.workers.has(silent), false);
    assert.equal(parallel._worker_source_url, undefined);
    parallel.terminate();
    assert.equal(await parallel.run({}, null, [], () => 'recovered'), 'recovered');
  } finally {
    parallel.terminate();
  }
});

tests.add('Implicit pools start one worker for one job and grow without replacing their setup', async function(assert) {
  try {
    const readGeneration = async delay => {
      if(delay) await new Promise(resolve => setTimeout(resolve, delay));
      return self.fixture_generation;
    };
    const first = parallel.run({ fixture_generation: 1 }, null, [100], readGeneration);
    const source = parallel._worker_source;
    assert.equal(parallel.worker_pool.length, 1);
    const second = parallel.run({ fixture_generation: 2 }, null, [0], readGeneration);
    assert.equal(parallel.worker_pool.length, Math.min(2, parallel.getProcessorsNum()));
    assert.equal(parallel._worker_source, source);
    assert.deepEqual(await Promise.all([first, second]), [1, 1]);
    assert.equal(parallel._worker_source_url, undefined);
    assert.equal(await parallel.run({}, null, [0], readGeneration), 1);
    parallel.terminate();
    assert.equal(parallel._worker_source, undefined);
    parallel.init(3);
    assert.equal(parallel.worker_pool.length, 3);
    assert.equal(await parallel.run({}, null, [], () => 3), 3);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 60000 });

addWorkerScenario('A failed pool expansion leaves the busy worker available for reuse', async function(assert, observe) {
  const { execution } = jsl.inter;
  let post, rejected_worker, attempts = 0;
  observe(jsl.context, 'Worker', create => {
    const worker = create();
    attempts++;
    if(attempts === 1) {
      observe(worker, 'postMessage', (send, message) => {
        if(post || message.type !== 'execute') return send();
        post = send;
      });
    } else if(attempts === 2) {
      rejected_worker = worker;
      observe.setter(worker, 'onmessage', (assign, handler) => {
        if(handler === null) return assign();
        throw Error('Could not attach worker handler.');
      });
    }
    return worker;
  });
  try {
    const first = parallel.parfor(1, 1, 1, 2, {}, null, value => value);
    await assert.waitFor(() => post, 'the first job to reach the ready worker');
    const [busy] = parallel.worker_pool;
    await assert.rejects(parallel.run({}, null, [], () => 2), /Could not attach worker handler/);
    assert.ok(rejected_worker);
    assert.equal(execution.workers.has(rejected_worker), false);
    assert.deepEqual(parallel.worker_pool, [busy]);
    assert.equal(parallel._worker_source_url, undefined);

    post();
    assert.deepEqual(await first, [1]);
    assert.equal(await parallel.run({}, null, [], () => 3), 3);
    assert.equal(attempts, 2);
  } finally {
    parallel.terminate();
  }
});

addWorkerScenario('A parallel range stops making new workers after a synchronous startup failure', async function(assert, observe) {
  const { execution } = jsl.inter;
  const workers = [];
  observe(jsl.context, 'Worker', create => {
    const worker = create();
    workers.push(worker);
    if(workers.length === 2) {
      observe.setter(worker, 'onmessage', (assign, handler) => {
        if(handler === null) return assign();
        throw Error('Worker message handler registration failed');
      });
    }
    return worker;
  });
  try {
    await assert.rejects(parallel.parfor(0, 11, 1, 6, {}, null, value => value), /Worker message handler registration failed/);
    assert.equal(workers.length, 2);
    assert.equal(execution.workers.has(workers[1]), false);
    assert.equal(parallel.task_queue.length, 0);
    assert.equal(await parallel.run({}, null, [2], value => value), 2);
    assert.equal(workers.length, 2);
    assert.deepEqual(parallel.worker_pool, [workers[0]]);
  } finally {
    parallel.terminate();
  }
});

addWorkerScenario('Parallel transport failure retires only that worker and preserves queued jobs', async function(assert, observe) {
  const { execution } = jsl.inter;
  try {
    parallel.init(2);
    await assert.waitFor(() => parallel.worker_pool.length === 2 &&
      parallel.worker_pool.every(worker => worker.pool_ready && worker.ready !== false),
    'both workers and their transports to start');
    const [failed, healthy] = parallel.worker_pool;
    const running = parallel.run({}, null, [], () => 1);
    const busy = assert.rejects(parallel.run({}, null, [], () => new Promise(() => {})), /pool terminated/);
    let failures = 0;
    observe(failed, 'postMessage', () => {
      failures++;
      throw Error('Child worker has been terminated.');
    });
    const interrupted = assert.rejects(parallel.run({}, null, [], () => 2), /Child worker has been terminated/);
    const queued = parallel.run({}, null, [], () => 3);
    assert.equal(parallel._queuedTaskCount(), 2);
    assert.equal(await running, 1);
    await interrupted;
    assert.equal(await queued, 3);
    assert.equal(failures, 1);
    assert.equal(execution.workers.has(failed), false);
    assert.equal(execution.workers.has(healthy), true);
    assert.ok(parallel.worker_pool.includes(healthy));
    parallel.terminate();
    await busy;
  } finally {
    parallel.terminate();
  }
});

tests.add('parallel worker failure frees capacity for queued work while another worker remains busy', async function(assert) {
  try {
    parallel.init(2);
    await assert.waitFor(() => parallel.worker_pool.every(worker => worker.pool_ready),
      'both workers to initialize', 10000);
    const [failed, busy] = parallel.worker_pool;
    const interrupted = assert.rejects(parallel.run({}, null, [], () => self.close()), /closed before completing/);
    const running = parallel.run({}, null, [], async () => {
      await new Promise(resolve => setTimeout(resolve, 2000));
      return 2;
    });
    const queued = parallel.run({}, null, [], () => 3);
    assert.equal(parallel._queuedTaskCount(), 1);
    await interrupted;
    assert.equal(jsl.inter.execution.workers.has(failed), false);
    assert.ok(parallel.worker_pool.includes(busy));
    assert.equal(parallel.worker_pool.length, 2);
    assert.deepEqual(await Promise.all([queued, running]), [3, 2]);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 20000 });

tests.add('a cleared workspace cannot start a parallel worker after preparing inputs', async function(assert) {
  const clearResources = () => jsl.inter.execution.clearWorkspaceResources();
  const argument = { get value() { clearResources(); return 7; } };
  const context = { toJSON() { clearResources(); return {}; } };
  try {
    const interrupted = error => error.name === 'JslabInterrupted';
    await assert.rejects(parallel.run({}, null, [argument], value => value.value), interrupted);
    await assert.rejects(parallel.run(context, null, [], () => 0), interrupted);
    assert.deepEqual(parallel.worker_pool, []);
    assert.equal(parallel.is_initialized, false);
    assert.equal(await parallel.run({}, null, [7], value => value), 7);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 20000 });

tests.add('workspace clear cancels an active parallel range and allows a fresh worker pool', async function(assert) {
  const { execution } = jsl.inter;
  try {
    parallel.init(1);
    const [worker] = parallel.worker_pool;
    await assert.waitFor(() => worker.pool_ready, 'the worker is ready', 10000);
    const range = parallel.parfor(0, 3, 1, 2, {}, null, () => new Promise(() => {}));
    const cancelled = assert.rejects(range, /Parallel worker pool terminated/);
    assert.ok(worker.task);
    assert.ok(parallel._queuedTaskCount() > 0);
    jsl.clear();
    await cancelled;
    assert.equal(execution.workers.has(worker), false);
    assert.equal(parallel.worker_pool.length, 0);
    assert.equal(parallel._queuedTaskCount(), 0);
    assert.equal(await parallel.run({}, null, [6], value => value * 7), 42);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window', 'workspace-clear-migration'], timeout_ms: 25000 });

tests.add('parallel workers release ports from unexpected messages', async function(assert) {
  try {
    parallel.init(1);
    const pending = parallel.run({}, null, [], async () => {
      const { port1, port2 } = new MessageChannel();
      try {
        const released = new Promise(resolve => {
          port1.addEventListener('close', () => resolve(42), { once: true });
          port1.start();
        });
        self.postMessage({ type: 'progress', port: port2 }, [port2]);
        return await Promise.race([released, new Promise((resolve, reject) =>
          setTimeout(() => reject(Error('The transferred port remained open')), 3000))]);
      } finally {
        port1.close();
      }
    });
    const queued = parallel.run({}, null, [], () => 43);
    assert.deepEqual(await Promise.all([pending, queued]), [42, 43]);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 20000 });

tests.add('Parallel submissions snapshot queued arguments and ignore replies from an earlier task', async function(assert) {
  try {
    await assert.rejects(parallel.run({}, null, [() => {}], () => 1), /clone/);
    await assert.rejects(parallel.run({}, null, [], null), /Expected a worker function/);
    await assert.rejects(parallel.run({}, null, [], Math.max), /Cannot serialize this worker function/);
    assert.equal(parallel.worker_pool.length, 0);
    parallel.init(1);
    const payload = { value: 3 };
    const first = parallel.run({}, null, [payload], value => value.value);
    payload.value = 4;
    const first_id = parallel.task_sequence;
    const second = parallel.run({}, null, [first_id], stale_id => {
      self.postMessage({ type: 'result', id: stale_id, result: 999 });
      return 2;
    });
    assert.deepEqual(await Promise.all([first, second]), [3, 2]);
  } finally {
    parallel.terminate();
  }
}, { tags: ['parallel', 'command-window'], timeout_ms: 60000 });

tests.add('scientific workers initialize, execute and report failed setup', async function(assert) {
  try {
    const results = await parallel.parfor(5, 0, -2, 2, {}, null, value => value * 2);
    assert.deepEqual(results, [10, 6, 2]);
    await assert.rejects(parallel.run({}, '', [], () => { throw null; }), /null/);
    assert.equal(await parallel.run({}, '', [], () => 9), 9);
    parallel.terminate();
    parallel.init(1, {}, 'async () => { throw new Error("fixture setup failed"); }');
    await assert.rejects(parallel.run({}, '', [], () => true), /fixture setup failed/);
  } finally {
    parallel.terminate();
  }
}, { tags: ['integration', 'parallel', 'command-window'], timeout_ms: 20000 });

tests.add('runs complete setup functions before dispatching parallel work', async function(assert) {
  const setup = {
    async initialize() {
      await Promise.resolve();
      this.scale = 3;
      this.offset = 2;
    }
  };

  /**
   * Computes a result using values prepared in the worker's global scope.
   */
  class Work {

    /**
     * Scales an input and applies the worker's offset.
     * @param {number} number Input value.
     * @returns {number} Transformed value.
     */
    static transform(number) {
      return number * self.scale + self.offset;
    }
  }
  try {
    const results = await parallel.parfor(1, 2, 1, 128, {}, setup.initialize, Work.transform);
    assert.deepEqual(results, [5, 8]);
    assert.equal(parallel.worker_pool.length, 2);
    parallel.terminate();
    parallel.init(1, {}, setup.initialize);
    assert.equal(await parallel.run({}, null, [4], Work.transform), 14);
  } finally {
    parallel.terminate();
  }
}, { tags: ['integration', 'parallel', 'command-window'], timeout_ms: 20000 });

tests.add('parallel jobs settle after a worker closes itself and a new pool can start', async function(assert) {
  try {
    parallel.init(1);
    const [worker] = parallel.worker_pool;
    const closing = assert.rejects(parallel.run({}, '', [], () => self.close()), /closed before completing/);
    const queued = assert.rejects(parallel.run({}, '', [], () => 10), /closed before completing/);
    await Promise.all([closing, queued]);
    assert.equal(parallel.worker_pool.length, 0);
    assert.equal(parallel.task_queue.length, 0);
    assert.equal(globalThis.jsl.inter.execution.workers.has(worker), false);
    assert.equal(await parallel.run({}, '', [], () => 11), 11);
  } finally {
    parallel.terminate();
  }
}, { tags: ['integration', 'parallel', 'command-window'], timeout_ms: 20000 });

tests.add('failed parallel range retires a worker with a stalled chunk', async function(assert) {
  try {
    parallel.init(2);
    await assert.waitFor(() => parallel.worker_pool.every(worker => worker.pool_ready), 'both workers to initialize', 10000);
    const range = parallel.parfor(0, 1, 1, 2, {}, null, async value => {
      if(value === 0) throw Error('range fixture failure');
      return new Promise(() => {});
    });
    const unrelated = parallel.run({}, null, [6], value => value * 7);
    const [_, result] = await Promise.all([assert.rejects(range, /range fixture failure/), unrelated]);
    assert.equal(result, 42);
    assert.equal(parallel.worker_pool.length, 1);
    assert.equal(parallel.worker_pool[0].task, undefined);
  } finally {
    parallel.terminate();
  }
}, { tags: ['integration', 'parallel', 'command-window'], timeout_ms: 20000 });

tests.add('parallel workers keep reporting after setup shadows the messaging global', async function(assert) {
  try {
    parallel.init(1, { postMessage: null });
    assert.equal(await parallel.run({}, null, [20], value => value + 1), 21);
    await assert.rejects(parallel.run({}, null, [], () => {
      throw { get stack() { throw Error('cannot inspect stack'); } };
    }), /An uninspectable value was thrown/);
    assert.equal(await parallel.run({}, null, [], () => 42), 42);
    parallel.terminate();
    parallel.init(1, { postMessage: null }, () => { throw Error('fixture setup failed'); });
    await assert.rejects(parallel.run({}, null, [], () => 1), /fixture setup failed/);
  } finally {
    parallel.terminate();
  }
}, { tags: ['integration', 'parallel', 'command-window'], timeout_ms: 20000 });

exports.MODULE_TESTS = tests;
