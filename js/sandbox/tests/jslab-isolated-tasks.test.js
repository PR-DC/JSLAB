/**
 * @file Isolated scientific task lifecycle tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;


tests.add('isolated tasks copy inputs and results, preserve structured errors and release cleanup', async function(assert) {
  const { non_blocking } = jsl.inter;
  const before = jsl.cleanup_registry.length;
  const input = { values: new Float64Array([20, 22]) };
  const pending = runInterruptible(data => {
    const sum = data.values[0] + data.values[1];
    data.values[0] = -10;
    return { sum, values: data.values };
  }, [input]);
  assert.equal(jsl.cleanup_registry.length, before + 1);
  assert.equal(non_blocking._isolated_observers.size, 1);
  input.values[1] = 99;
  const result = await pending;
  assert.equal(result.sum, 42);
  assert.deepEqual(Array.from(result.values), [-10, 22]);
  assert.deepEqual(Array.from(input.values), [20, 99]);
  assert.equal(jsl.cleanup_registry.length, before);
  const failure = await runInterruptible(() => { throw new TypeError('isolated scientific test error'); })
    .then(() => null, error => error);
  assert.ok(failure instanceof Error);
  assert.equal(failure.jslab_error_details.name, 'TypeError');
  assert.equal(failure.jslab_error_details.message, 'isolated scientific test error');
  assert.equal(jsl.cleanup_registry.length, before);
  assert.equal(non_blocking._isolated_observers.size, 0);
  assert.throws(() => runInterruptible(null), /function/);
  assert.throws(() => runInterruptible(() => {}, [], { timeout_ms: -1 }), /positive/);
}, { tags: ['command-window', 'isolated-tasks'], timeout_ms: 25000 });

tests.add('isolated workers retire after uninspectable errors or uncloneable results', async function(assert) {
  const { non_blocking } = jsl.inter;
  const before = jsl.cleanup_registry.length;
  const failure = await runInterruptible(() => {
    throw new Proxy({}, {
      get() { throw Error('Unreadable error field'); },
      ownKeys() { throw Error('Unreadable error keys'); }
    });
  }).then(() => null, error => error);
  assert.ok(failure instanceof Error);
  assert.ok(failure.message.length > 0);
  assert.equal(jsl.cleanup_registry.length, before);
  await assert.rejects(runInterruptible(() => () => 1), /clone|serializ/i);
  assert.equal(jsl.cleanup_registry.length, before);
  assert.equal(non_blocking._isolated_observers.size, 0);
  assert.equal(await runInterruptible(() => 42), 42);
}, { tags: ['command-window', 'isolated-tasks'], timeout_ms: 25000 });

tests.add('isolated task timeout and AbortSignal stop the owned job before rejecting', async function(assert) {
  const { non_blocking } = jsl.inter;
  const before = jsl.cleanup_registry.length;
  const controller = new AbortController();
  const pending = runInterruptible(async () => {
    await waitMSeconds(15000);
    return 'late result';
  }, [], { signal: controller.signal });
  const rejected = assert.rejects(pending, error => error.name === 'AbortError');
  assert.equal(non_blocking._isolated_observers.size, 1);
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 150));
  controller.abort();
  await rejected;
  assert.equal(jsl.cleanup_registry.length, before);
  assert.equal(non_blocking._isolated_observers.size, 0);
  const delayed = runInterruptible(async () => {
    await waitMSeconds(15000);
    return 'late result';
  }, [], { timeout_ms: 150 });
  await assert.rejects(delayed, error => error.name === 'TimeoutError');
  assert.equal(jsl.cleanup_registry.length, before);
  assert.equal(non_blocking._isolated_observers.size, 0);
  assert.equal(await runInterruptible(() => 19), 19);
}, { tags: ['command-window', 'isolated-tasks'], timeout_ms: 25000 });

tests.add('A native isolated task releases its process and profile before cancellation returns', async function(assert) {
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'cancel the same native task twice from the Command Window', timeout_ms: 20000,
    fun: async function(assert, directory) {
      const marker = pathJoin(directory, 'started.json');
      const { env } = jsl.inter;
      const id = require('node:crypto').randomUUID();
      const source = filename => {
        const fs = require('node:fs');
        const log = require('electron').ipcRenderer.sendSync('sync-message', 'get-log-file');
        const profile = require('node:path').dirname(log);
        fs.writeFileSync(filename + '.tmp', JSON.stringify({ pid: process.pid, profile }));
        fs.renameSync(filename + '.tmp', filename);
        return new Promise(() => {});
      };
      const pending = env.runInterruptibleTask(id, source.toString(), [marker]);
      void pending.catch(() => {});
      try {
        await assert.waitFor(() => existFile(marker), 'the real isolated child records its PID and profile', 10000);
        const child = JSON.parse(readFile(marker, 'utf8'));
        assert.ok(Number.isInteger(child.pid) && child.pid > 0 && existDirectory(child.profile));
        const cancel = async () => {
          assert.deepEqual(await env.cancelInterruptibleTask(id), { stopped: true });
          assert.equal(existDirectory(child.profile), false);
        };
        await Promise.all([cancel(), cancel()]);
        assert.deepEqual(await pending, { success: false, error: 'Isolated task interrupted.', interrupted: true });
        assert.deepEqual(await env.cancelInterruptibleTask(id), { stopped: false });
        assert.equal(await runInterruptible(() => 42), 42);
        return child;
      } finally {
        await env.cancelInterruptibleTask(id);
        await pending;
      }
    },
    workspace_directory: {
      verify(assert, { pid, profile }) {
        assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
        assert.equal(fs.existsSync(profile), false);
      }
    }
  }, assert);
}, { tags: ['gui', 'isolated-tasks'], gui_requires: ['native-isolated-process'], timeout_ms: 35000 });

tests.add('The desktop app releases a native isolated task when the workspace renderer crashes and relaunches', async function(assert, fixtures) {
  const command = PRDC_JSLAB_GUI_TESTER;
  await fixtures['native-app-shutdown'](async ({ main, pid, exited, withRelaunchedWindow, cleanupTaskProfile, startShutdownTask, taskProfiles }) => {
    let task;
    let cleaned = false;
    try {
      task = await startShutdownTask();
      assert.ok(Number.isInteger(task.pid) && task.pid > 0 && task.pid !== pid);
      assert.equal(path.dirname(task.profile), path.resolve(os.tmpdir()));
      assert.ok(path.basename(task.profile).startsWith('jslab-cli-'));
      assert.equal(process.kill(task.pid, 0), true);
      await taskProfiles('holdProfile', task.profile);
      try {
        await command.duringManagedClose(main, main, () => command.submitCommand(main, 'process.crash();'));
        await assert.waitFor(async () => (await taskProfiles('state')).held, 'crash recovery reaches native profile removal');
        await require('node:timers/promises').setTimeout(3100);
        assert.equal(exited(), false, 'the renderer cleanup deadline cannot release an isolated task profile');
        assert.equal(fs.existsSync(task.profile), true);
      } finally {
        if(!exited()) await command.duringManagedClose(main, main, () => taskProfiles('release'));
      }
      assert.deepEqual(await assert.waitFor(exited, 'the desktop app finishes crash cleanup before exiting', 20000),
        { code: 1, signal: null });
      assert.throws(() => process.kill(task.pid, 0), error => error.code === 'ESRCH');
      assert.equal(fs.existsSync(task.profile), false);
      cleaned = true;
      await withRelaunchedWindow(window => command.runCommand(window,
        'if(6 * 7 !== 42) throw Error("The replacement workspace could not evaluate a command");',
        'the-relaunched-workspace-responds'));
    } finally {
      if(task && !cleaned) await cleanupTaskProfile(task.profile);
    }
  });
}, { tags: ['gui', 'isolated-tasks'], gui_requires: ['native-isolated-process'],
  gui_overrides: ['native-app-shutdown'], timeout_ms: 90000,
  expected_runtime_errors: [/^\[CODE-1\] Render gone error: Sandbox window render gone error:\{\} \{"reason":"crashed","exitCode":-?\d+\}$/] });

tests.add('isolated task rejects an overflowing timeout before creating a timer or starting work', async function(assert) {
  const { non_blocking } = jsl.inter;
  const before = jsl.cleanup_registry.length;
  const timers = new Set(jsl.started_timeouts);
  let reads = 0;
  const input = { get value() { reads++; return 1; } };
  assert.throws(() => runInterruptible(item => item.value, [input], { timeout_ms: 0x80000000 }), RangeError);
  assert.equal(reads, 0);
  assert.deepEqual([...jsl.started_timeouts], [...timers]);
  assert.equal(jsl.cleanup_registry.length, before);
  assert.equal(non_blocking._isolated_observers.size, 0);
}, { tags: ['command-window', 'isolated-tasks'], timeout_ms: 25000 });

tests.add('isolated tasks release registrations even if the caller abort listener removal fails', async function(assert) {
  const { non_blocking } = jsl.inter;
  const before = jsl.cleanup_registry.length;
  const controllers = [new AbortController(), new AbortController()];
  const removed = [];
  for(const controller of controllers) {
    const signal = controller.signal;
    const remove = signal.removeEventListener.bind(signal);
    Object.defineProperty(signal, 'removeEventListener', {
      value(type, listener) {
        remove(type, listener);
        removed.push(type);
        throw Error('Abort listener removal failed');
      }
    });
  }
  const pending = runInterruptible(async () => { await waitMSeconds(15000); }, [],
    { signal: controllers[0].signal });
  const outcome = pending.then(() => null, error => error);
  controllers[0].abort();
  const failure = await outcome;
  assert.equal(failure.name, 'AbortError');
  assert.equal(failure.cause.message, 'Abort listener removal failed');
  assert.equal(non_blocking._isolated_observers.size, 0);
  const completing = runInterruptible(() => 42, [], { signal: controllers[1].signal });
  await assert.rejects(completing, /Abort listener removal failed/);
  assert.deepEqual(removed, ['abort', 'abort']);
  assert.equal(jsl.cleanup_registry.length, before);
  assert.equal(non_blocking._isolated_observers.size, 0);
}, { tags: ['command-window', 'isolated-tasks'], timeout_ms: 25000 });

tests.add('isolated workers dispatch one task and release it after cancellation', async function(assert) {
  const { non_blocking } = jsl.inter;
  const before = jsl.cleanup_registry.length;
  const result = await runInterruptible(async () => {
    globalThis.gui_isolated_runs = (globalThis.gui_isolated_runs || 0) + 1;
    if(typeof WorkerGlobalScope === 'function' && self instanceof WorkerGlobalScope) {
      self.postMessage({ type: 'task-ready', id: self.name });
      self.postMessage({ type: 'task-result', id: 'unrelated-job', success: true, value: 999 });
    }
    await waitMSeconds(20);
    return globalThis.gui_isolated_runs;
  });
  assert.equal(result, 1);
  const controller = new AbortController();
  const pending = runInterruptible(async () => {
    await waitMSeconds(15000);
    return 999;
  }, [], { signal: controller.signal });
  const failure = assert.rejects(pending, error => error.name === 'AbortError');
  controller.abort();
  await failure;
  assert.equal(non_blocking._isolated_observers.size, 0);
  assert.equal(jsl.cleanup_registry.length, before);
  assert.equal(await runInterruptible(() => 21), 21);
}, { tags: ['command-window', 'isolated-tasks'], timeout_ms: 25000 });

tests.add('aborting during argument copying and early startup releases isolated tasks', async function(assert) {
  const { non_blocking } = jsl.inter;
  const before = jsl.cleanup_registry.length;
  const copying = new AbortController();
  let reads = 0;
  const input = { get value() { reads++; copying.abort(); return 1; } };
  const snapshot = runInterruptible(item => item.value, [input], { signal: copying.signal });
  await assert.rejects(snapshot, error => error.name === 'AbortError');
  assert.equal(reads, 1);
  assert.equal(non_blocking._isolated_observers.size, 0);
  const startup = new AbortController();
  const pending = runInterruptible(async () => { await waitMSeconds(15000); }, [], { signal: startup.signal });
  const cancelled = assert.rejects(pending, error => error.name === 'AbortError');
  startup.abort();
  await cancelled;
  assert.equal(jsl.cleanup_registry.length, before);
  assert.equal(non_blocking._isolated_observers.size, 0);
}, { tags: ['command-window', 'isolated-tasks'], timeout_ms: 25000 });

tests.add('isolated tasks serialize computed and nested methods and reject native functions before starting', async function(assert) {
  const { non_blocking } = jsl.inter;
  const before = jsl.cleanup_registry.length;
  const name = Symbol('parent key');
  const operations = {
    async [name]({ value = 1 } = {}, ...extra) {
      return value + extra.length;
    }
  };
  class Operations {
    static calculate(input) {
      const nested = { run() { /* keep nested source */ return 2; } };
      return { value: nested.run() + input, source: Function.prototype.toString.call(nested.run) };
    }
  }
  assert.throws(() => runInterruptible(Math.max), /Cannot serialize this worker function/);
  assert.equal(jsl.cleanup_registry.length, before);
  assert.equal(non_blocking._isolated_observers.size, 0);
  assert.equal(await runInterruptible(operations[name], [{}, 'extra']), 2);
  const nested = await runInterruptible(Operations.calculate, [3]);
  assert.equal(nested.value, 5);
  assert.ok(nested.source.includes('/* keep nested source */'));
  assert.equal(jsl.cleanup_registry.length, before);
}, { tags: ['command-window', 'isolated-tasks'], timeout_ms: 25000 });

tests.add('workspace cleanup cancels an isolated task once and settles it even when cancellation fails', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'real isolated task cancellation with a failing host reply', timeout_ms: 25000,
    workspace_fixture: fixtures['workspace-observation'],
    fun: async function(assert, observe) {
      const controller = new AbortController();
      const cleanup_count = jsl.cleanup_registry.length;
      const failure = new Error('JSLAB test isolated cancellation reply failed');
      const native = typeof jsl.inter.env.runInterruptibleTask === 'function';
      const workers = !native && Object.getOwnPropertyDescriptor(jsl.inter.execution, 'workers').value;
      const existing_workers = workers && new Set(workers);
      let id, starts = 0, stops = 0;
      const failAfterStop = () => {
        stops++;
        controller.abort();
        throw failure;
      };
      if(native) {
        const { ipcRenderer } = require('electron');
        observe(ipcRenderer, 'invoke', (proceed, channel, args) => {
          if(channel === 'JSLAB_TASK_START') {
            id = args.id;
            starts++;
          }
          const result = proceed();
          if(channel === 'JSLAB_TASK_CANCEL' && args === id) return result.then(failAfterStop);
          return result;
        });
      }

      const pending = runInterruptible(async () => {
        await waitMSeconds(15000);
        return 'late result';
      }, [], { signal: controller.signal });
      let stale = false;
      void (async () => {
        try { await pending; } catch(error) {}
        stale = true;
      })();
      try {
        if(native) {
          await assert.waitFor(() => starts === 1, 'the native isolate to receive its task');
        } else {
          const worker = await assert.waitFor(() => [...workers].find(item => !existing_workers.has(item)),
            'the workspace to own the real browser worker');
          observe(worker, 'terminate', proceed => {
            proceed();
            failAfterStop();
          });
        }
        await jsl.doCleanup();
        const error = await pending.catch(error => error);
        assert.equal(error.name, 'AbortError');
        assert.equal(error.cause, failure);
        assert.equal(stale, false);
        assert.equal(stops, 1);
        assert.ok(jsl.cleanup_registry.length <= cleanup_count);
        assert.equal(jsl.inter.non_blocking._isolated_observers.size, 0);
        await assert.rejects(runInterruptible(() => 42, [], { signal: controller.signal }), /aborted/);
        if(native) assert.equal(starts, 1);
        assert.equal(stops, 1);
      } finally {
        await jsl.doCleanup();
      }
    }
  }, assert);
}, { tags: ['gui', 'execution', 'isolated-tasks'], gui_overrides: ['workspace-observation'], timeout_ms: 30000 });

tests.add('workspace cleanup joins an ongoing isolated stop and drops retired observers', async function(assert) {
  const { non_blocking, execution } = jsl.inter;
  const controller = new AbortController();
  const pending = runInterruptible(async () => { await waitMSeconds(15000); }, [], { signal: controller.signal });
  let stale = false;
  void (async () => {
    try { await pending; } catch(error) {}
    stale = true;
  })();
  await jsl._Promise.resolve();
  controller.abort();
  assert.equal(non_blocking._isolated_observers.size, 1);
  const entry = jsl.cleanup_registry.at(-1);
  execution.clearWorkspaceResources();
  const observed = pending.catch(error => error);
  await entry.fun();
  assert.equal((await observed).name, 'AbortError');
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
  assert.equal(stale, false);
  assert.equal(non_blocking._isolated_observers.size, 0);
  assert.equal(jsl.cleanup_registry.includes(entry), false);
  assert.equal(await runInterruptible(() => 31), 31);
}, { tags: ['command-window', 'isolated-tasks'], timeout_ms: 25000 });
