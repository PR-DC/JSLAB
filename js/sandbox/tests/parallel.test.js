/**
 * @file JSLAB parallel submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for parallel test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER {

  /**
   * Creates parallel.
   * @param {*} processors_number Processors number.
   * @returns {PRDC_JSLAB_PARALLEL}
   */
  static createParallel(processors_number) {
    return new PRDC_JSLAB_PARALLEL({
      getWorkerInit: function() {
        return '// worker init';
      },
      inter: {
        env: {
          processors_number: processors_number,
          babel_parser: require('@babel/parser')
        },
        config: {
          DEBUG_PARALLEL_WORKER_SETUP_FUN: false,
          DEBUG_PARALLEL_WORKER_WORK_FUN: false
        },
        execution: { trackWorker() {} },
        eval: {
          rewriteCode: function(code) {
            return { code: code };
          },
          getFunctionBody: function(fun) {
            return fun ? fun.toString() : '';
          }
        }
      },
      _console: {
        log: function() {}
      }
    });
  }

  /**
   * Installs simulated workers for testing scheduling and transport failures.
   * @param {number} [processors_number=1] Worker capacity reported by the fixture.
   * @returns {Object} Worker instances, the pool, and a function to restore the native Worker.
   */
  static createWorkerPool(processors_number = 1) {
    const original = globalThis.Worker;
    const workers = [];

    /**
     * Records structured job arguments without starting a native worker.
     */
    globalThis.Worker = class {

      /**
       * Registers this worker in the fixture's worker list.
       */
      constructor() {
        this.jobs = [];
        this.task_ids = [];
        workers.push(this);
      }

      /**
       * Stores the arguments using the same structured-clone rules as a native worker.
       * @param {Object} job Worker request with an argument array.
       * @returns {void}
       */
      postMessage(job) {
        this.jobs.push(structuredClone(job.args));
        this.task_ids.push(job.id);
      }

      /**
       * Records that the pool asked this worker to terminate.
       * @returns {void}
       */
      terminate() {
        this.terminated = true;
      }
    };
    return {
      parallel: this.createParallel(processors_number),
      workers,
      restore() {
        if(original === undefined) {
          delete globalThis.Worker;
        } else {
          globalThis.Worker = original;
        }
      }
    };
  }
}


const { PRDC_JSLAB_PARALLEL } = require('../parallel');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('getProcessorsNum returns configured processor count', function(assert) {
  var parallel = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createParallel(12);
  assert.equal(parallel.getProcessorsNum(), 12);
}, { tags: ['unit', 'parallel'] });

tests.add('getProcessorsNum falls back to 4 when unavailable', function(assert) {
  var parallel = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createParallel(undefined);
  assert.equal(parallel.getProcessorsNum(), 4);
}, { tags: ['unit', 'parallel'] });

tests.add('workerFunction contains context and ready signal', function(assert) {
  var parallel = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createParallel(4);
  var script = parallel.workerFunction({ alpha: 3 }, 'null');
  assert.ok(script.includes('Object.assign(parallel_worker'));
  assert.ok(script.includes('"alpha":3'));
  assert.ok(script.includes("send_parallel_message({ type: 'ready' })"));
}, { tags: ['unit', 'parallel'] });

tests.add('Parallel worker replies survive shadowed globals and uninspectable errors', async function(assert) {
  const parallel = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createParallel(1);
  const replies = [];
  let on_message;
  const self = {
    addEventListener: (type, callback) => { on_message = callback; },
    postMessage: message => replies.push(message),
    close: () => {}
  };
  const source = parallel.workerFunction({ postMessage: null }, 'function() { this.factor = 2; }');
  await new Function('self', 'return (async () => {' + source + '})()')(self);
  await on_message({ data: { type: 'execute', id: 1, args: [21, self.factor], work_fun_str: '(value, factor) => value * factor' } });
  await on_message({ data: { type: 'execute', id: 2, args: [],
    work_fun_str: '() => { throw { get stack() { throw Error("stack unavailable"); }, toString() { throw Error("not printable"); } }; }' } });
  await on_message({ data: { type: 'execute', id: 3, args: [], work_fun_str: '() => 3' } });
  assert.deepEqual(replies, [
    { type: 'ready' },
    { type: 'result', id: 1, result: 42 },
    { type: 'error', id: 2, error: 'An uninspectable value was thrown.' },
    { type: 'result', id: 3, result: 3 }
  ]);
}, { tags: ['unit', 'parallel'] });

tests.add('Parallel pool dispatches only one task at readiness and settles every task on termination', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool();
  try {
    const first = parallel.run({}, null, ['first'], () => {});
    const running = parallel.run({}, null, ['running'], () => {}).catch(error => error);
    const queued = parallel.run({}, null, ['queued'], () => {}).catch(error => error);
    const [worker] = workers;
    assert.deepEqual(worker.jobs, []);
    worker.onmessage({ data: { type: 'ready' } });
    assert.deepEqual(worker.jobs, [['first']]);
    worker.onmessage({ data: { type: 'result', id: worker.task_ids[0], result: 42 } });
    assert.equal(await first, 42);
    assert.deepEqual(worker.jobs, [['first'], ['running']]);
    parallel.terminate();
    assert.equal((await running).message, 'Parallel worker pool terminated.');
    assert.equal((await queued).message, 'Parallel worker pool terminated.');
    assert.equal(worker.terminated, true);
    assert.equal(worker.onmessage, null);
    assert.deepEqual(parallel.worker_pool, []);
    assert.deepEqual(parallel.task_queue, []);
    assert.equal(parallel.is_initialized, false);
  } finally {
    parallel.terminate();
    restore();
  }
}, { tags: ['unit', 'parallel'] });

tests.add('Parallel dispatch preserves FIFO across queue compaction, termination and restart', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool();
  const work = value => value;
  try {
    const submitted = Array.from({ length: 2200 }, (_, value) =>
      parallel.run({}, null, [value], work).catch(error => error.message));
    const [worker] = workers;
    worker.onmessage({ data: { type: 'ready' } });
    const completed = 1200;
    for(let index = 0; index < completed; index++) {
      const [value] = worker.jobs[index];
      worker.onmessage({ data: { type: 'result', id: worker.task_ids[index], result: value } });
    }
    parallel.terminate();
    const results = await Promise.all(submitted);
    assert.deepEqual(results.slice(0, completed), Array.from({ length: completed }, (_, value) => value));
    assert.ok(results.slice(completed).every(value => value === 'Parallel worker pool terminated.'));

    const restarted = parallel.run({}, null, [42], work);
    const replacement = workers[1];
    replacement.onmessage({ data: { type: 'ready' } });
    assert.deepEqual(replacement.jobs, [[42]]);
    replacement.onmessage({ data: { type: 'result', id: replacement.task_ids[0], result: 42 } });
    assert.equal(await restarted, 42);
  } finally {
    parallel.terminate();
    restore();
  }
}, { tags: ['unit', 'parallel'] });

tests.add('Parallel termination settles all jobs when a retired worker cannot detach a handler', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool(2);
  const errors = [];
  parallel.jsl._console.log = error => errors.push(error.message);
  try {
    const first = parallel.run({}, null, [], () => 1);
    workers[0].onmessage({ data: { type: 'ready' } });
    const second = parallel.run({}, null, [], () => 2);
    workers[1].onmessage({ data: { type: 'ready' } });
    const first_stopped = assert.rejects(first, /pool terminated/);
    const second_stopped = assert.rejects(second, /pool terminated/);
    const broken = workers[0];
    Object.defineProperty(broken, 'onmessageerror', {
      set() { throw Error('Worker handler is unavailable'); }
    });
    parallel.terminate();
    await Promise.all([first_stopped, second_stopped]);
    assert.deepEqual(errors, ['Worker handler is unavailable']);
    assert.equal(broken.onclose, null);
    assert.equal(workers.every(worker => worker.terminated), true);
  } finally {
    parallel.terminate();
    restore();
  }
}, { tags: ['unit', 'parallel'] });

tests.add('Parallel startup failure rejects queued work and allows a fresh pool', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool();
  try {
    const failed = parallel.run({}, null, [], () => {}).catch(error => error);
    workers[0].onmessage({ data: { type: 'error', error: 'setup failed' } });
    assert.equal((await failed).message, 'setup failed');
    assert.equal(workers[0].terminated, true);
    const invalid = parallel.run({}, null, [() => {}], () => {}).catch(error => error);
    const valid = parallel.run({}, null, ['valid'], () => {});
    workers[1].onmessage({ data: { type: 'ready' } });
    assert.equal((await invalid).name, 'DataCloneError');
    assert.deepEqual(workers[1].jobs, [['valid']]);
    workers[1].onmessage({ data: { type: 'result', id: workers[1].task_ids[0], result: 'ok' } });
    assert.equal(await valid, 'ok');
  } finally {
    parallel.terminate();
    restore();
  }
}, { tags: ['unit', 'parallel'] });

tests.add('Parallel ranges use the default worker count and support descending and single-value ranges', async function(assert) {
  const parallel = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createParallel(2);
  let workers;
  parallel._preparePool = count => {
    workers = count;
    parallel.is_initialized = true;
  };
  parallel._run = (_context, _setup, args, source) => new Function('return ' + source)()(...args);
  const identity = value => value;
  assert.deepEqual(await parallel.parfor(0, 5, 2, undefined, {}, null, identity), [0, 2, 4]);
  assert.equal(workers, 2);
  assert.deepEqual(await parallel.parfor(5, 0, -2, 2, {}, null, identity), [5, 3, 1]);
  assert.deepEqual(await parallel.parfor(5, 5, 1, 2, {}, null, identity), [5]);
  assert.deepEqual(await parallel.parfor(0, 0.3, 0.1, 2, {}, null, identity), [0, 0.1, 0.2, 0.3]);
  const errors = [];
  parallel.jsl.inter.env.error = message => errors.push(message);
  parallel.jsl.inter.lang = { string: id => String(id) };
  assert.deepEqual(await parallel.parfor(1n, 3n, 1, 2, {}, null, identity), []);
  const first = 2 ** 53;
  assert.deepEqual(await parallel.parfor(first, first + 4, 1, 2, {}, null, identity), []);
  assert.deepEqual(await parallel.parfor(first, first + 4, 2, 2, {}, null, identity), [first, first + 2, first + 4]);
  assert.deepEqual(errors, ['@parfor: 198', '@parfor: 198']);
}, { tags: ['unit', 'parallel'] });

tests.add('parallel ranges too large to return as an array never start workers', async function(assert) {
  const parallel = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createParallel(2);
  const errors = [];
  parallel.jsl.inter.env.error = message => errors.push(message);
  parallel.jsl.inter.lang = { string: id => String(id) };
  parallel._preparePool = () => assert.fail('Parallel workers started for an unrepresentable result');

  assert.deepEqual(await parallel.parfor(0, 0xffffffff, 1, 2, {}, null, value => value), []);
  assert.deepEqual(errors, ['@parfor: 198']);
}, { tags: ['unit', 'parallel'] });

tests.add('Failed parallel ranges cancel unfinished chunks and preserve unrelated jobs', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool(2);
  try {
    parallel.init(2);
    const [first, stalled] = workers;
    for(const worker of workers) worker.onmessage({ data: { type: 'ready' } });
    const batch = assert.rejects(parallel.parfor(0, 7, 1, 4, {}, null, value => value), /chunk failed/);
    const unrelated = parallel.run({}, null, ['unrelated'], value => value);
    void unrelated.catch(() => {});
    const late = stalled.onmessage;
    const old_id = stalled.task_ids[0];
    first.onmessage({ data: { type: 'error', id: first.task_ids[0], error: 'chunk failed' } });
    await batch;
    assert.equal(stalled.terminated, true);
    assert.deepEqual(first.jobs.slice(1), [['unrelated']]);
    assert.equal(parallel.task_queue.length, 0);
    late({ data: { type: 'result', id: old_id, result: ['old'] } });
    first.onmessage({ data: { type: 'result', id: first.task_ids[1], result: 'unrelated' } });
    assert.equal(await unrelated, 'unrelated');
    assert.deepEqual(parallel.worker_pool, [first]);
  } finally {
    parallel.terminate();
    restore();
  }
}, { tags: ['unit', 'parallel'] });

tests.add('A silent parallel worker times out and late messages cannot affect the replacement pool', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool();
  let expire;
  const cleared = [];
  parallel.jsl._setTimeout = (callback, delay) => {
    assert.equal(delay, 30000);
    expire = callback;
    return 1;
  };
  parallel.jsl._clearTimeout = id => cleared.push(id);
  try {
    const failed = assert.rejects(parallel.run({}, null, [], () => true), /initialization timed out/);
    const old_message = workers[0].onmessage;
    expire();
    await failed;
    assert.equal(workers[0].terminated, true);
    assert.equal(parallel._worker_source_url, undefined);
    const next = parallel.run({}, null, [], () => true);
    old_message({ data: { type: 'ready' } });
    assert.equal(workers[1].jobs.length, 0);
    workers[1].onmessage({ data: { type: 'ready' } });
    workers[1].onmessage({ data: { type: 'result', id: workers[1].task_ids[0], result: 'recovered' } });
    assert.equal(await next, 'recovered');
    assert.deepEqual(cleared, [1]);
  } finally {
    parallel.terminate();
    restore();
  }
});

tests.add('Implicit pools start one worker for one job and grow without replacing their setup', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool(128);
  try {
    const first = parallel.run({ generation: 1 }, null, [], () => 1);
    const source = parallel._worker_source;
    assert.equal(workers.length, 1);
    workers[0].onmessage({ data: { type: 'ready' } });
    assert.equal(parallel._worker_source_url, undefined);
    const second = parallel.run({ generation: 2 }, null, [], () => 2);
    assert.equal(workers.length, 2);
    assert.equal(parallel._worker_source, source);
    workers[1].onmessage({ data: { type: 'ready' } });
    for(const [index, worker] of workers.entries()) {
      worker.onmessage({ data: { type: 'result', id: worker.task_ids[0], result: index + 1 } });
    }
    assert.deepEqual(await Promise.all([first, second]), [1, 2]);
    const reused = parallel.run({}, null, [], () => 3);
    assert.equal(workers.length, 2);
    workers[0].onmessage({ data: { type: 'result', id: workers[0].task_ids.at(-1), result: 3 } });
    assert.equal(await reused, 3);
    parallel.terminate();
    assert.equal(parallel._worker_source, undefined);
    parallel.init(3);
    assert.equal(workers.length, 5);
  } finally {
    parallel.terminate();
    restore();
  }
});

tests.add('A failed pool expansion leaves the busy worker available for reuse', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool(2);
  try {
    const first = parallel.run({}, null, [], () => 1);
    const worker = workers[0];
    worker.onmessage({ data: { type: 'ready' } });
    const trackWorker = parallel.jsl.inter.execution.trackWorker;
    parallel.jsl.inter.execution.trackWorker = () => {
      throw Error('Could not register worker.');
    };
    await assert.rejects(parallel.run({}, null, [], () => 2), /Could not register worker/);
    parallel.jsl.inter.execution.trackWorker = trackWorker;

    assert.equal(workers[1].terminated, true);
    assert.deepEqual(parallel.worker_pool, [worker]);
    assert.equal(parallel._worker_source_url, undefined);
    worker.onmessage({ data: { type: 'result', id: worker.task_ids.at(-1), result: 1 } });
    assert.equal(await first, 1);

    const next = parallel.run({}, null, [], () => 3);
    worker.onmessage({ data: { type: 'result', id: worker.task_ids.at(-1), result: 3 } });
    assert.equal(await next, 3);
    assert.equal(workers.length, 2);
  } finally {
    parallel.terminate();
    restore();
  }
});

tests.add('A parallel range stops making new workers after a synchronous startup failure', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool(6);
  let attempts = 0;
  parallel.jsl.inter.execution.trackWorker = () => {
    if(++attempts > 1) throw Error('Worker registration failed');
  };
  try {
    await assert.rejects(parallel.parfor(0, 11, 1, 6, {}, null, value => value), /Worker registration failed/);
    assert.equal(attempts, 2);
    assert.equal(workers[1].terminated, true);
    assert.equal(parallel.task_queue.length, 0);
    const next = parallel.run({}, null, [2], value => value);
    workers[0].onmessage({ data: { type: 'ready' } });
    workers[0].onmessage({ data: { type: 'result', id: workers[0].task_ids[0], result: 2 } });
    assert.equal(await next, 2);
  } finally {
    parallel.terminate();
    restore();
  }
}, { tags: ['unit', 'parallel'] });

tests.add('Parallel transport failure retires only that worker and preserves queued jobs', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool(2);
  try {
    parallel.init(2);
    const [failed, healthy] = workers;
    failed.onmessage({ data: { type: 'ready' } });
    const running = parallel.run({}, null, [], () => 1);
    const interrupted = parallel.run({}, null, [], () => 2).catch(error => error.message);
    const queued = parallel.run({}, null, [], () => 3).catch(error => error.message);
    failed.postMessage = () => { throw Error('Child worker has been terminated.'); };
    failed.onmessage({ data: { type: 'result', id: failed.task_ids[0], result: 1 } });
    assert.equal(await running, 1);
    assert.equal(await interrupted, 'Child worker has been terminated.');
    healthy.onmessage({ data: { type: 'ready' } });
    healthy.onmessage({ data: { type: 'result', id: healthy.task_ids[0], result: 3 } });
    assert.equal(await queued, 3);
    assert.equal(failed.terminated, true);
    assert.deepEqual(parallel.worker_pool, [healthy]);
  } finally {
    parallel.terminate();
    restore();
  }
});

tests.add('parallel worker failure frees capacity for queued work while another worker remains busy', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool(2);
  try {
    parallel.init(2);
    const [failed, busy] = workers;
    for(const worker of workers) worker.onmessage({ data: { type: 'ready' } });
    const interrupted = assert.rejects(parallel.run({}, null, [], () => 1), /Worker stopped/);
    const running = parallel.run({}, null, [], () => 2);
    const queued = parallel.run({}, null, [], () => 3);
    void running.catch(() => {});
    void queued.catch(() => {});
    failed.onerror({ message: 'Worker stopped' });
    await interrupted;
    assert.equal(workers.length, 3);
    const replacement = workers[2];
    replacement.onmessage({ data: { type: 'ready' } });
    assert.equal(replacement.task_ids.length, 1);
    replacement.onmessage({ data: { type: 'result', id: replacement.task_ids[0], result: 3 } });
    assert.equal(await queued, 3);
    busy.onmessage({ data: { type: 'result', id: busy.task_ids[0], result: 2 } });
    assert.equal(await running, 2);
  } finally {
    parallel.terminate();
    restore();
  }
}, { tags: ['unit', 'parallel'] });

tests.add('a cleared workspace cannot start a parallel worker after preparing inputs', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool();
  const execution = parallel.jsl.inter.execution;
  execution.generation = 0;
  const clear = () => { execution.generation++; parallel.terminate(); };
  const argument = { get value() { clear(); return 7; } };
  const context = { toJSON() { clear(); return {}; } };
  try {
    const aborted_argument = parallel.run({}, null, [argument], value => value.value).catch(error => error.name);
    const aborted_context = parallel.run(context, null, [], () => 0).catch(error => error.name);
    assert.equal(workers.length, 0);
    assert.deepEqual(await Promise.all([aborted_argument, aborted_context]), ['JslabInterrupted', 'JslabInterrupted']);
    const current = parallel.run({}, null, [7], value => value);
    assert.equal(workers.length, 1);
    const worker = workers[0];
    worker.onmessage({ data: { type: 'ready' } });
    worker.onmessage({ data: { type: 'result', id: worker.task_ids[0], result: 7 } });
    assert.equal(await current, 7);
  } finally {
    parallel.terminate();
    restore();
  }
}, { tags: ['unit', 'parallel'] });

tests.add('parallel workers release ports from unexpected messages without rescanning the pool', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool();
  const closed_ports = [];
  try {
    const pending = parallel.run({}, null, [], () => 42);
    const queued = parallel.run({}, null, [], () => 43);
    const worker = workers[0];
    worker.onmessage({ data: { type: 'ready' } });
    const id = worker.task_ids[0];
    const slice = parallel.worker_pool.slice;
    let scans = 0;
    parallel.worker_pool.slice = function() { scans++; return slice.call(this); };
    worker.onmessage({ data: { type: 'progress' }, ports: [
      { close() { closed_ports.push('first'); } },
      { close() { closed_ports.push('second'); } }
    ] });
    worker.onmessage({ data: { type: 'result', id, result: 42 } });
    worker.onmessage({ data: { type: 'result', id: worker.task_ids[1], result: 43 } });
    assert.deepEqual(await Promise.all([pending, queued]), [42, 43]);
    assert.equal(scans, 1);
    assert.deepEqual(closed_ports, ['first', 'second']);
  } finally {
    parallel.terminate();
    restore();
  }
}, { tags: ['unit', 'parallel'] });

tests.add('Parallel submissions snapshot queued arguments and ignore replies from an earlier task', async function(assert) {
  const { parallel, workers, restore } = PRDC_JSLAB_SANDBOX_TESTS_PARALLEL_TEST_HELPER.createWorkerPool();
  try {
    await assert.rejects(parallel.run({}, null, [() => {}], () => 1), /clone/);
    await assert.rejects(parallel.run({}, null, [], null), /Expected a worker function/);
    await assert.rejects(parallel.run({}, null, [], Math.max), /Cannot serialize this worker function/);
    assert.equal(workers.length, 0);
    const payload = { value: 3 };
    const first = parallel.run({}, null, [payload], () => 1);
    payload.value = 4;
    const second = parallel.run({}, null, [], () => 2);
    const worker = workers[0];
    worker.onmessage({ data: { type: 'ready' } });
    assert.deepEqual(worker.jobs[0], [{ value: 3 }]);
    worker.onmessage({ data: { type: 'result', id: worker.task_ids[0], result: 1 } });
    worker.onmessage({ data: { type: 'result', id: worker.task_ids[0], result: 999 } });
    worker.onmessage({ data: { type: 'result', id: worker.task_ids[1], result: 2 } });
    assert.deepEqual(await Promise.all([first, second]), [1, 2]);
  } finally {
    parallel.terminate();
    restore();
  }
});

if(globalThis.jsl && typeof process === 'object' && process.versions?.electron) {
  tests.add('Electron scientific workers initialize, execute and report failed setup', async function(assert) {
    const parallel = new PRDC_JSLAB_PARALLEL(globalThis.jsl);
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
  }, { tags: ['integration', 'parallel'], timeout_ms: 20000 });

  tests.add('Electron runs complete setup functions before dispatching parallel work', async function(assert) {
    const parallel = new PRDC_JSLAB_PARALLEL(globalThis.jsl);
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
  }, { tags: ['integration', 'parallel'], timeout_ms: 20000 });

  tests.add('Electron parallel jobs settle after a worker closes itself and a new pool can start', async function(assert) {
    const parallel = new PRDC_JSLAB_PARALLEL(globalThis.jsl);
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
  }, { tags: ['integration', 'parallel'], timeout_ms: 20000 });

  tests.add('Electron failed parallel range retires a worker with a stalled chunk', async function(assert) {
    const parallel = new PRDC_JSLAB_PARALLEL(globalThis.jsl);
    try {
      parallel.init(2);
      const deadline = Date.now() + 10000;
      while(parallel.worker_pool.some(worker => !worker.pool_ready) && Date.now() < deadline) {
        await new Promise(resolve => globalThis.jsl._setTimeout(resolve, 10));
      }
      assert.equal(parallel.worker_pool.filter(worker => worker.pool_ready).length, 2);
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
  }, { tags: ['integration', 'parallel'], timeout_ms: 20000 });

  tests.add('Electron parallel workers keep reporting after setup shadows the messaging global', async function(assert) {
    const parallel = new PRDC_JSLAB_PARALLEL(globalThis.jsl);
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
  }, { tags: ['integration', 'parallel'], timeout_ms: 20000 });
}

exports.MODULE_TESTS = tests;
