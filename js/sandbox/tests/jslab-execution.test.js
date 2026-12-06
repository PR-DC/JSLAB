/**
 * @file JSLAB execution cancellation and cleanup tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS, PRDC_TEST_ASSERT } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();


/** Runs a Command Window scenario with a fixture observing real host operations. */
function addExecutionObservationTest(name, fun, options = {}, ...args) {
  const { detached, ...settings } = options;
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun, detached, workspace_fixture: fixtures['workspace-observation'], timeout_ms: 20000
  }, assert, ...args), { tags: ['gui', 'runtime-execution'], gui_overrides: ['workspace-observation'],
    timeout_ms: 25000, ...settings });
}

tests.add('Command Window interruption releases a pending await and preserves the workspace', async function(assert) {
  const { main } = gui_test_app;
  try {
    await PRDC_JSLAB_GUI_TESTER.submitCommand(main, [
      'var gui_interrupted_saved = 42;',
      'globalThis.gui_interrupted_signal = jsl.inter.execution.signal();',
      'globalThis.gui_interrupted_cleanups = 0;',
      'jsl.addForCleanup({}, () => { gui_interrupted_cleanups++; });',
      'disp("gui-await-is-pending");',
      'await jsl.awaitResource(new jsl._Promise(() => {}));',
      'throw Error("An interrupted command resumed");'
    ].join('\n'));
    await PRDC_JSLAB_GUI_TESTER.interruptAtOutput(main, 'gui-await-is-pending');
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'workspace after interrupt', fun: async function(assert) {
      assert.equal(gui_interrupted_saved, 42);
      assert.equal(gui_interrupted_signal.aborted, true);
      assert.equal(gui_interrupted_cleanups, 1);
      assert.equal(jsl.inter.execution.signal().aborted, false);
      assert.equal(await jsl.awaitResource(jsl._Promise.resolve(43)), 43);
    } }, assert);
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) {
      await main.press('c', 2);
      await main.waitFor(() => !win_main.evaluating, 'interrupted test command exits');
    }
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'delete globalThis.gui_interrupted_saved;',
      'delete globalThis.gui_interrupted_signal;',
      'delete globalThis.gui_interrupted_cleanups;'
    ].join('\n'), 'gui-interrupt-state-removed');
  }
}, { tags: ['gui', 'runtime-execution'], timeout_ms: 30000 });

tests.add('Repeated Ctrl+C releases starting commands, saved waits and paused loops', async function(assert) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  try {
    await main.click('#command-window-input-container .CodeMirror');
    await main.press('Escape');
    for(let attempt = 1; attempt <= 3; attempt++) {
      await command.submitCommand(main, 'while(true) {}');
      await main.waitFor(() => win_main.evaluating, 'the Command Window dispatches the loop');
      await main.press('c', 2);
      await main.press('c', 2);
      await command.runCommand(main, 'if(6 * 7 !== 42) throw Error("Unexpected workspace result");', 'gui-repeated-interrupt-' + attempt);
    }

    await command.runCommand(main, [
      'var gui_idle_wait = waitSeconds(60);',
      'var gui_idle_wait_continued = false;',
      'void (async () => { try { await gui_idle_wait; } catch(error) {} gui_idle_wait_continued = true; })();',
      'var gui_idle_loop_iterations = [];',
      'var gui_idle_loop_release;',
      '{ const held = new jsl._Promise(resolve => { gui_idle_loop_release = resolve; });',
      '  await new jsl._Promise(ready => nbwhile(() => { gui_idle_loop_iterations.push("retired"); ready(); return held; })); }'
    ].join('\n'), 'gui-idle-wait-registered');
    await main.press('c', 2);
    await command.runWorkspaceTest({ name: 'read the saved wait after idle interruption', fun: async function(assert) {
      await assert.rejects(gui_idle_wait, error => error.name === 'AbortError');
      assert.equal(gui_idle_wait_continued, false);
      await new jsl._Promise(done => {
        nbwhile(async () => {
          gui_idle_loop_iterations.push('replacement');
          if(gui_idle_loop_iterations.length === 2) {
            gui_idle_loop_release(false);
            return false;
          }
          done();
          return true;
        });
      });
      await new jsl._Promise(resolve => jsl._setImmediate(resolve));
      assert.deepEqual(gui_idle_loop_iterations, ['retired', 'replacement', 'replacement']);
      assert.equal(jsl.started_immediates.size, 0);
    } }, assert);
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) await main.press('c', 2);
    await command.runCommand(main, [
      'globalThis.gui_idle_loop_release?.(true);',
      'delete globalThis.gui_idle_wait;',
      'delete globalThis.gui_idle_wait_continued;',
      'delete globalThis.gui_idle_loop_iterations;',
      'delete globalThis.gui_idle_loop_release;'
    ].join('\n'), 'gui-idle-wait-cleaned');
  }
}, { tags: ['gui', 'runtime-execution', 'repeated-interruption'], timeout_ms: 35000 });

tests.add('Command Window Ctrl+C interrupts a running WebAssembly loop and preserves workspace values', async function(assert) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  // (module (func (export "spin") (loop br 0)))
  const program = [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0,
    7, 8, 1, 4, 115, 112, 105, 110, 0, 0, 10, 9, 1, 7, 0, 3, 64, 12, 0, 11, 11];
  try {
    await command.submitCommand(main, [
      'var gui_interrupted_wasm_value = 42;',
      '{ const module = new WebAssembly.Module(new Uint8Array(' + JSON.stringify(program) + '));',
      '  const instance = new WebAssembly.Instance(module);',
      '  disp("gui-wasm-loop-starting");',
      '  instance.exports.spin();',
      '  gui_interrupted_wasm_value = 0; }'
    ].join('\n'));
    await command.interruptAtOutput(main, 'gui-wasm-loop-starting');
    await command.runWorkspaceTest({ name: 'check the workspace after WebAssembly stops', fun: function(assert) {
      assert.equal(gui_interrupted_wasm_value, 42);
    } }, assert);
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) await main.press('c', 2);
    await command.runCommand(main, 'delete globalThis.gui_interrupted_wasm_value;', 'gui-wasm-loop-cleaned');
  }
}, { tags: ['gui', 'runtime-execution', 'wasm-interruption-migration'], gui_requires: ['native-wasm-interrupt'], timeout_ms: 30000 });


tests.add('settled resource waits release their interruption handlers during a long evaluation', async function(assert) {
  const { main } = gui_test_app;
  const marker = 'JSLAB resource waits ready for interruption';
  const prepare = async function(assert, marker) {
    const { execution } = jsl.inter;
    const token = execution.current;
    await jsl._Promise.resolve();
    const baseline = token.pending_waits.size;
    let reject_source;
    const source = new jsl._Promise((_resolve, reject) => { reject_source = reject; });
    const waiting = execution.wait(source);
    const observed = waiting.then(() => null, error => error.message);
    globalThis.gui_resource_wait = { token, reject_source, observed };
    for(let value = 0; value < 200; value++) {
      assert.equal(await execution.wait(jsl._Promise.resolve(value)), value);
    }
    await assert.rejects(execution.wait(jsl._Promise.reject(Error('Test resource failed'))), /Test resource failed/);
    const unreadable = jsl._Promise.resolve();
    Object.defineProperty(unreadable, 'then', { get() { throw Error('Cannot read test resource'); } });
    await assert.rejects(execution.wait(unreadable), /Cannot read test resource/);
    assert.equal(token.pending_waits.size, baseline + 1);
    disp(marker);
    await waiting;
  };
  try {
    await PRDC_JSLAB_GUI_TESTER.submitCommand(main,
      'await (' + prepare.toString() + ')(' + PRDC_TEST_ASSERT.toString() + ',' + JSON.stringify(marker) + ');');
    await PRDC_JSLAB_GUI_TESTER.interruptAtOutput(main, marker);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'interruption drains only the suspended resource handlers',
      fun: async function(assert) {
        const { execution } = jsl.inter;
        const { token, reject_source, observed } = globalThis.gui_resource_wait;
        assert.equal(await observed, 'Execution interrupted.');
        assert.equal(token.pending_waits.size, 0);
        reject_source(Error('Retired test resource failed'));
        await assert.rejects(execution.wait(jsl._Promise.reject(Error('Already cancelled')), token), /Execution interrupted/);
        assert.equal(token.pending_waits.size, 0);
      }
    }, assert);
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) {
      await main.press('c', 2);
      await main.waitFor(() => !win_main.evaluating, 'resource cleanup can use the Command Window');
    }
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_resource_wait;', 'Cleared the test resource wait');
  }
}, { tags: ['gui', 'runtime-execution'], timeout_ms: 35000 });

tests.add('workspace interruption releases pending figure exports and permits another export on the same figure', async function(assert, fixtures) {
  const { main, scriptPath } = gui_test_app;
  const marker = 'JSLAB real figure image is waiting for export delivery';
  const paths = [scriptPath('gui-interrupt-retired.svg'), scriptPath('gui-interrupt-current.json')];
  const fixture = fixtures['figure-renderer-calls'];
  const begin = async function(assert, observe, marker, retired) {
    const { figures } = jsl.inter;
    const id = figure();
    const owner = figures.getFigure(id);
    const state = globalThis.gui_interrupted_export = { id, owner };
    await plot({ x: [0, 1], y: [1, 2] }).ready;
    observe(owner, {
      async toImage(proceed) {
        const image = await proceed();
        assert.ok(image.startsWith('data:image/svg+xml'));
        await new jsl._Promise(resolve => {
          state.release = resolve;
          disp(marker);
        });
        return image;
      }
    });
    await figures.saveFigure(id, retired);
  };
  try {
    const args = [marker, paths[0]].map(value => ',' + JSON.stringify(value)).join('');
    await PRDC_JSLAB_GUI_TESTER.submitCommand(main,
      'await (' + fixture.run.toString() + ')(' + PRDC_TEST_ASSERT.toString() + ',(' + begin.toString() + '),' +
      JSON.stringify(fixture.args[0]) + args + ');');
    await PRDC_JSLAB_GUI_TESTER.interruptAtOutput(main, marker);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'save a second file after interrupting the first export',
      fun: async function(assert, retired, current) {
        const { figures } = jsl.inter;
        const { id, owner, release } = globalThis.gui_interrupted_export;
        assert.equal(figures.getFigure(id), owner);
        await figures.saveFigure(id, current);
        assert.deepEqual(JSON.parse(readFile(current, 'utf8')).data[0].y, [1, 2]);
        release();
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 35));
        assert.equal(existFile(retired), false);
      }
    }, assert, ...paths);
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) {
      await main.press('c', 2);
      await main.waitFor(() => !win_main.evaluating, 'figure cleanup can use the Command Window');
    }
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'globalThis.gui_interrupted_export?.release?.();',
      'if(globalThis.gui_interrupted_export) await jsl.inter.figures.closeFigure(gui_interrupted_export.id);',
      'delete globalThis.gui_interrupted_export;',
      'for(const file of ' + JSON.stringify(paths) + ') if(existFile(file)) deleteFile(file);'
    ].join('\n'), 'Cleaned the interrupted figure export');
  }
}, { tags: ['gui', 'runtime-execution', 'figures'], gui_overrides: ['figure-renderer-calls'], timeout_ms: 35000 });

addExecutionObservationTest('cleanup failures are collected while every other resource still gets released', async function(assert, observe) {
  const { execution } = jsl.inter;
  let completed = false;
  const previous = execution.signal();
  const interval = setInterval(() => {}, 15000);
  const timeout = setTimeout(() => {}, 15000);
  jsl.addForCleanup({}, async () => {
    await jsl._Promise.resolve();
    completed = true;
  });
  observe(jsl, 'clearIntervals', proceed => {
    proceed();
    throw Error('JSLAB test interval cleanup failed');
  });
  observe(jsl, 'clearIdleCallbacks', proceed => {
    proceed();
    throw null;
  });

  const errors = await execution.cleanupResources();
  assert.deepEqual(errors, ['JSLAB test interval cleanup failed', 'null']);
  assert.equal(previous.aborted, true);
  assert.equal(execution.signal().aborted, false);
  assert.equal(completed, true);
  assert.equal(jsl.started_intervals.has(interval), false);
  assert.equal(jsl.started_timeouts.has(timeout), false);
});

addExecutionObservationTest('workspace clear releases standalone workers and retires callbacks even when another cleanup fails', async function(assert, observe) {
  const { execution } = jsl.inter;
  const workers = Object.getOwnPropertyDescriptor(execution, 'workers').value;
  const url = URL.createObjectURL(new Blob(['self.onmessage = ({ data }) => self.postMessage(data);'], { type: 'text/javascript' }));
  const worker = new Worker(url);
  const reports = [];
  let reads = 0, independent_cleanup = false, callbacks = 0;
  try {
    const response = new jsl._Promise(resolve => { worker.onmessage = event => resolve(event.data); });
    worker.postMessage('ready');
    assert.equal(await response, 'ready');
    assert.equal(workers.has(worker), true);
    observe(jsl._console, 'error', (proceed, error) => {
      reports.push(error.message);
      return proceed();
    });
    observe(jsl, 'clearIntervals', proceed => {
      proceed();
      throw Error('JSLAB test clear interval release failed');
    });
    const symbolic_lifetime = jsl.inter.sym._runtime.lifetime.signal;
    jsl.addForCleanup({}, () => ({
      get then() {
        reads++;
        return (_resolve, reject) => reject(Error('JSLAB test clear registered release failed'));
      }
    }));
    jsl.addForCleanup({}, () => { independent_cleanup = true; });
    const token = execution.current;
    const signal = execution.signal();
    const stale = execution.wrap(() => { callbacks++; });
    globalThis.gui_clear_owned_value = 42;
    void clear;
    assert.ok(token);
    assert.equal(execution.valid(token), true);
    assert.equal(signal.aborted, true);
    assert.equal(execution.signal().aborted, false);
    assert.equal(Object.hasOwn(globalThis, 'gui_clear_owned_value'), false);
    assert.equal(workers.has(worker), false);
    assert.equal(symbolic_lifetime.aborted, true);
    assert.equal(independent_cleanup, true);
    stale();
    assert.equal(callbacks, 0);
    execution.wrap(() => { callbacks++; })();
    assert.equal(callbacks, 1);
    await assert.waitFor(() => reports.length === 2, 'both workspace clear errors to be reported');
    assert.deepEqual(reports, ['JSLAB test clear interval release failed', 'JSLAB test clear registered release failed']);
    assert.equal(reads, 1);
  } finally {
    if(workers.has(worker)) worker.terminate();
    URL.revokeObjectURL(url);
  }
});

addExecutionObservationTest('concurrent interruption requests await the same resource cleanup', async function(assert) {
  const { execution } = jsl.inter;
  let release, cleanups = 0, settled = false;
  const gate = new jsl._Promise(resolve => { release = resolve; });
  const generation = execution.generation;
  jsl.addForCleanup({}, () => {
    cleanups++;
    return gate;
  });
  const first = execution.interrupt(null);
  const second = execution.interrupt(null);
  try {
    assert.equal(first, second);
    assert.equal(cleanups, 1);
    void first.then(() => { settled = true; });
    await jsl._Promise.resolve();
    assert.equal(settled, false);
  } finally {
    release();
  }
  assert.deepEqual(await first, { success: true, interrupted: true, cleanup_errors: [] });
  await second;
  assert.equal(settled, true);
  assert.equal(cleanups, 1);
  assert.equal(execution.generation, generation + 1);
}, { detached: true });

addExecutionObservationTest('interrupt starts registered cleanup while a subprocess is still exiting', async function(assert, observe, node) {
  const { execution, env } = jsl.inter;
  const child_process = require('node:child_process');
  const child = env.spawn(node, ['-e', 'process.stdout.write("ready"); setInterval(() => {}, 1000);'],
    { windowsHide: true });
  const exits = new jsl._Promise(resolve => child.once('exit', resolve));
  let ready = false, sendStop, callbacks_started = false, stopping;
  child.stdout.on('data', () => { ready = true; });
  try {
    await assert.waitFor(() => ready, 'the real Node subprocess to start');
    observe(child_process, 'execFile', (proceed, file, args) => {
      if(file.toLowerCase() === 'taskkill.exe' && args?.[1] === String(child.pid)) {
        sendStop = proceed;
        return;
      }
      return proceed();
    });
    jsl.addForCleanup({}, () => { callbacks_started = true; });
    stopping = execution.interrupt(null);
    await assert.waitFor(() => sendStop, 'the application to request termination of its subprocess');
    assert.equal(callbacks_started, true);
    assert.equal(child.exitCode, null);
    assert.equal(child.signalCode, null);
  } finally {
    if(sendStop) sendStop();
    else if(child.pid && child.exitCode === null && child.signalCode === null) child.kill();
    if(stopping) await stopping;
    if(child.pid) await exits;
  }
  assert.deepEqual(await stopping, { success: true, interrupted: true, cleanup_errors: [] });
}, { detached: true, gui_requires: ['windows-processes'] }, process.execPath);

tests.add('registered cleanup starts every owner before awaiting earlier asynchronous releases', async function(assert) {
  const calls = [];
  const baseline = jsl.cleanup_registry.length;
  for(let index = 0; index < 100; index++) {
    const unregister = addForCleanup({}, () => { calls.push('retired'); });
    unregister();
    unregister();
  }
  assert.equal(jsl.cleanup_registry.length, baseline);
  let release;
  const pending = new jsl._Promise(resolve => { release = resolve; });
  jsl.addForCleanup({}, async () => {
    calls.push('first');
    await pending;
    throw Error('first failed');
  });
  jsl.addForCleanup({ _jslabCleanup() { calls.push('second'); throw Error('second failed'); } });
  const unregister = jsl.addForCleanup({}, () => { calls.push('third'); });
  const stopping = jsl.doCleanup();
  const rejected = assert.rejects(stopping, /first failed; second failed/);
  try {
    assert.deepEqual(calls, ['first', 'second', 'third']);
    assert.equal(jsl.cleanup_registry.length, 0);
  } finally {
    release();
    await rejected;
    unregister();
  }
}, { tags: ['command-window', 'runtime-execution', 'registered-cleanup-migration'] });


tests.add('callbacks from a retired workspace cannot write after workspace clear', function(assert) {
  const { execution } = jsl.inter;
  let value = 0;
  const callback = execution.wrap(function(delta) {
    value += delta + this.offset;
  });
  callback.call({ offset: 2 }, 3);
  assert.equal(value, 5);
  const previous_generation = execution.generation;
  execution.clearWorkspaceResources();
  assert.ok(execution.generation > previous_generation);
  callback.call({ offset: 2 }, 100);
  assert.equal(value, 5);
  const fresh = execution.wrap(() => { value++; });
  fresh();
  assert.equal(value, 6);
}, { tags: ['command-window', 'runtime-execution'] });


tests.add('stale cancellation cannot cancel a newer execution', async function(assert) {
  const { main } = gui_test_app;
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'globalThis.gui_retired_execution = jsl.inter.execution.current;',
      'Stored a real Command Window execution');
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'stale interruption against a newer Command Window command',
      fun: async function(assert) {
        const { execution } = jsl.inter;
        const old = globalThis.gui_retired_execution;
        const current = execution.current;
        assert.ok(old.id !== current.id);
        await assert.rejects(execution.interrupt(old.id), /Stale interruption request/);
        execution.finish(old);
        assert.equal(execution.current, current);
        assert.equal(execution.valid(current), true);
      }
    }, assert);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_retired_execution;', 'Removed the retired execution');
  }
}, { tags: ['gui', 'runtime-execution'], timeout_ms: 25000 });

addExecutionObservationTest('tracked timeout callback is guarded even if it was already queued when cancelled', async function(assert, observe) {
  const delay = 120031;
  let queued, calls = 0;
  observe(jsl, '_setTimeout', (proceed, callback, timeout) => {
    if(timeout === delay) queued = callback;
    return proceed();
  });
  const timer = setTimeout(() => { calls++; }, delay);
  try {
    assert.ok(queued);
    assert.equal(jsl.started_timeouts.has(timer), true);
    void clear;
    assert.equal(jsl.started_timeouts.has(timer), false);
    queued();
    assert.equal(calls, 0);
  } finally {
    clearTimeout(timer);
  }
});

addExecutionObservationTest('A worker termination failure leaves other owned workers and cleanup steps able to finish', async function(assert, observe) {
  const { execution } = jsl.inter;
  const workers = Object.getOwnPropertyDescriptor(execution, 'workers').value;
  const url = URL.createObjectURL(new Blob(['self.onmessage = ({ data }) => self.postMessage(data);'], { type: 'text/javascript' }));
  const first = new Worker(url);
  const second = new Worker(url);
  let stopped_second = false, cleanup = false;
  try {
    const response = new jsl._Promise(resolve => { second.onmessage = event => resolve(event.data); });
    second.postMessage('real worker ready');
    assert.equal(await response, 'real worker ready');
    assert.equal(workers.has(first) && workers.has(second), true);
    observe(first, 'terminate', proceed => {
      proceed();
      throw Error('JSLAB test worker termination reply failed');
    });
    observe(second, 'terminate', proceed => {
      const result = proceed();
      stopped_second = true;
      return result;
    });
    jsl.addForCleanup({}, () => { cleanup = true; });
    assert.deepEqual(await execution.cleanupResources(), ['JSLAB test worker termination reply failed']);
    assert.equal(stopped_second, true);
    assert.equal(cleanup, true);
    assert.equal(workers.has(first) || workers.has(second), false);
  } finally {
    if(workers.has(first)) first.terminate();
    if(workers.has(second)) second.terminate();
    URL.revokeObjectURL(url);
  }
});

addExecutionObservationTest('Naturally closed workers leave the execution registry without terminating twice', async function(assert, observe) {
  const { execution } = jsl.inter;
  const workers = Object.getOwnPropertyDescriptor(execution, 'workers').value;
  const endpoints = [];
  let terminations = 0;
  const start = source => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    endpoints.push({ url, worker });
    observe(worker, 'terminate', proceed => {
      terminations++;
      return proceed();
    });
    return worker;
  };
  const errorEvent = worker => new jsl._Promise(resolve => {
    worker.addEventListener('error', event => resolve(event.message), { once: true });
  });
  try {
    const worker = start(`self.onmessage = ({ data }) => {
      if(data === 'error') throw Error('JSLAB test recoverable child callback failed');
      if(data === 'close') { self.postMessage('final message'); self.close(); }
      else self.postMessage(data);
    };`);
    const started = new jsl._Promise(resolve => { worker.onmessage = event => resolve(event.data); });
    worker.postMessage('owned browser worker ready');
    assert.equal(await started, 'owned browser worker ready');
    const recoverable = errorEvent(worker);
    worker.postMessage('error');
    assert.ok((await recoverable).includes('JSLAB test recoverable child callback failed'));
    assert.equal(workers.has(worker), true);
    const final = [];
    worker.onmessage = event => final.push(event.data);
    worker.addEventListener('close', () => final.push('closed'), { once: true });
    worker.postMessage('close');
    await assert.waitFor(() => !workers.has(worker), 'the actual browser worker closure to remove its registry entry');
    assert.deepEqual(final, ['final message', 'closed']);

    const failed = start('throw Error("JSLAB test child initialization failed");');
    assert.ok((await errorEvent(failed)).includes('JSLAB test child initialization failed'));
    assert.equal(workers.has(failed), false);
    execution.stopWorkers();
    assert.equal(terminations, 0);
  } finally {
    for(const { worker, url } of endpoints) {
      if(workers.has(worker)) worker.terminate();
      URL.revokeObjectURL(url);
    }
  }
}, { gui_requires: ['browser-worker-close'], expected_command_errors: [
  /^Error: JSLAB test recoverable child callback failed(?:\n|$)/,
  /^Error: JSLAB test child initialization failed(?:\n|$)/
] });

tests.add('Workspace workers transfer MessagePorts in both directions', async function(assert) {
  const source = `self.onmessage = event => {
    const input = event.ports[0];
    input.postMessage(event.data.value + 1);
    input.close();
    const output = new MessageChannel();
    output.port1.onmessage = reply => {
      output.port1.postMessage(reply.data * 2);
      output.port1.close();
    };
    self.postMessage({ port: output.port2 }, { transfer: [output.port2] });
  };`;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);
  const input = new MessageChannel();
  let returnedPort;
  try {
    const echoed = new jsl._Promise(resolve => { input.port1.onmessage = event => resolve(event.data); });
    const returned = new jsl._Promise((resolve, reject) => {
      worker.onerror = event => reject(Error(event.message));
      worker.onmessage = event => {
        returnedPort = event.ports[0];
        if(!returnedPort || returnedPort !== event.data.port) {
          reject(Error('The reply did not contain its transferred port.'));
          return;
        }
        returnedPort.onmessage = reply => resolve(reply.data);
        returnedPort.postMessage(21);
      };
    });
    assert.throws(() => worker.postMessage(() => {}), error => error.name === 'DataCloneError');
    const payload = { value: 7 };
    worker.postMessage(payload, { transfer: [input.port2] });
    payload.value = 99;
    assert.deepEqual(await Promise.all([echoed, returned]), [8, 42]);
  } finally {
    worker.terminate();
    input.port1.close();
    input.port2.close();
    returnedPort?.close();
    URL.revokeObjectURL(url);
  }
}, { tags: ['command-window', 'workers'], timeout_ms: 25000 });

addExecutionObservationTest('Browser worker startup releases queued ports when the worker is terminated', async function(assert, observe) {
  const url = URL.createObjectURL(new Blob(['self.onmessage = () => {};'], { type: 'text/javascript' }));
  const channels = [];
  const workers = [];
  let closeFailedPort;
  const port = () => {
    const channel = new MessageChannel();
    channels.push(channel);
    const released = new jsl._Promise(resolve => {
      channel.port1.addEventListener('close', resolve, { once: true });
      channel.port1.start();
    });
    return { transfer: channel.port2, released };
  };
  const start = () => {
    const worker = new Worker(url);
    workers.push(worker);
    return worker;
  };
  try {
    const queued = start();
    const first = port(), second = port(), third = port();
    queued.postMessage({ port: first.transfer }, [first.transfer]);
    queued.postMessage([second.transfer, third.transfer], [second.transfer, third.transfer]);
    const [failedPort] = queued.queue[0].transfer;
    closeFailedPort = failedPort.close.bind(failedPort);
    let closeAttempts = 0;
    observe(failedPort, 'close', () => {
      closeAttempts++;
      throw Error('JSLAB test queued MessagePort close failed');
    });
    queued.terminate();
    queued.terminate();
    assert.throws(() => queued.postMessage(1), /Child worker has been terminated/);
    assert.equal(closeAttempts, 1);
    assert.deepEqual(queued.queue, []);

    const cloning = start();
    const fourth = port();
    cloning.postMessage({ get port() { cloning.terminate(); return fourth.transfer; } }, [fourth.transfer]);
    assert.throws(() => cloning.postMessage(1), /Child worker has been terminated/);

    await Promise.all([second.released, third.released, fourth.released]);
    closeFailedPort();
    await first.released;
  } finally {
    for(const worker of workers) worker.terminate();
    closeFailedPort?.();
    for(const { port1, port2 } of channels) {
      port1.close();
      port2.close();
    }
    URL.revokeObjectURL(url);
  }
}, { tags: ['gui', 'workers'], gui_requires: ['browser-worker-close'] });

addExecutionObservationTest('Browser worker startup keeps sent transfers separate when a later post fails', async function(assert, observe) {
  const url = URL.createObjectURL(new Blob(['self.onmessage = () => {};'], { type: 'text/javascript' }));
  const worker = new Worker(url);
  const channels = Array.from({ length: 3 }, () => new MessageChannel());
  const released = [];
  const sent = [];
  let callbackFailure;
  try {
    channels.forEach(({ port2 }, index) => worker.postMessage(index, [port2]));
    worker.queue.forEach(({ transfer: [port] }, index) => observe(port, 'close', proceed => {
      released.push(index);
      return proceed();
    }));
    observe(worker, 'postMessage', (proceed, index, transfer) => {
      if(index !== 1) {
        const result = proceed();
        sent.push(index);
        return result;
      }
      transfer.push(transfer[0]);
      try {
        return proceed();
      } finally {
        transfer.pop();
      }
    });
    observe(worker, '_event', (proceed, type) => {
      if(type !== 'ready') return proceed();
      try {
        return proceed();
      } catch(error) {
        callbackFailure = error.message;
      }
    });
    let transportError;
    worker.addEventListener('error', event => { transportError = event.message; }, { once: true });
    worker.onerror = () => { throw Error('JSLAB test child failure callback threw'); };
    await assert.waitFor(() => callbackFailure, 'the real startup delivery to report the throwing error callback');
    assert.equal(callbackFailure, 'JSLAB test child failure callback threw');
    assert.ok(/message port.*duplicate/i.test(transportError), transportError);
    assert.deepEqual(sent, [0]);
    assert.deepEqual(released, [1, 2]);
    assert.deepEqual(worker.queue, []);
    assert.throws(() => worker.postMessage(3), /Child worker has been terminated/);
  } finally {
    worker.terminate();
    for(const { port1, port2 } of channels) {
      port1.close();
      port2.close();
    }
    URL.revokeObjectURL(url);
  }
}, { tags: ['gui', 'workers'], gui_requires: ['browser-worker-close'] });

tests.add('A message delivered after child worker termination releases its transferred port', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const gate = fixtures['child-message-gate'];
  const marker = 'gui-retired-worker-port';
  const source = `self.onmessage = event => {
    const port = event.ports[0];
    self.postMessage({ marker: event.data, port }, [port]);
  };`;
  await command.runCommand(main, 'void 0;', 'gui-retired-worker-parent-ready');
  await gate.hold(marker);
  try {
    await command.runWorkspaceTest({ name: 'send a real port through the child', fun: function(assert, source, marker) {
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      const worker = new Worker(url);
      const channel = new MessageChannel();
      const state = globalThis.gui_retired_child = { url, worker, channel, messages: 0, closes: 0 };
      worker.onmessage = () => { state.messages++; };
      channel.port1.addEventListener('close', () => { state.closes++; });
      channel.port1.start();
      worker.postMessage(marker, [channel.port2]);
    } }, assert, source, marker);
    await gate.waitForPort();
    await command.runWorkspaceTest({ name: 'retire the child before delivering its reply', fun: function(assert) {
      const state = globalThis.gui_retired_child;
      state.worker.terminate();
      assert.equal(state.messages, 0);
      assert.equal(state.closes, 0);
    } }, assert);
    await gate.release();
    await command.runWorkspaceTest({ name: 'observe closure of the retained peer port', fun: async function(assert) {
      const state = globalThis.gui_retired_child;
      await assert.waitFor(() => state.closes === 1, 'the undeliverable reply to close the peer port');
      assert.equal(state.messages, 0);
    } }, assert);
  } finally {
    await command.runCommand(main, `if(globalThis.gui_retired_child) {
      const { worker, channel, url } = globalThis.gui_retired_child;
      worker.terminate();
      channel.port1.close();
      channel.port2.close();
      URL.revokeObjectURL(url);
      delete globalThis.gui_retired_child;
    }`, 'gui-retired-worker-cleaned');
  }
}, { tags: ['gui', 'workers'], gui_requires: ['browser-worker-close'], gui_overrides: ['child-message-gate'], timeout_ms: 45000 });

addExecutionObservationTest('worker tracking rolls back failed registration and termination survives listener errors', async function(assert, observe) {
  const { execution } = jsl.inter;
  const workers = Object.getOwnPropertyDescriptor(execution, 'workers').value;
  const url = URL.createObjectURL(new Blob(['self.onmessage = ({ data }) => self.postMessage(data);'], { type: 'text/javascript' }));
  const HostWorker = Object.getPrototypeOf(Worker);
  const worker = new HostWorker(url);
  const attached = new Set(), reports = [];
  let fail_registration = true, terminated = 0;
  try {
    const response = new jsl._Promise(resolve => { worker.onmessage = event => resolve(event.data); });
    worker.postMessage('ready');
    assert.equal(await response, 'ready');
    observe(jsl._console, 'error', (proceed, error) => {
      reports.push(error.message);
      return proceed();
    });
    observe(worker, 'addEventListener', (proceed, type) => {
      if(fail_registration && type === 'error') throw Error('JSLAB test worker registration failed');
      proceed();
      attached.add(type);
    });
    observe(worker, 'removeEventListener', (proceed, type) => {
      proceed();
      attached.delete(type);
      if(!fail_registration && type === 'close') throw Error('JSLAB test worker listener release failed');
    });
    observe(worker, 'terminate', proceed => {
      terminated++;
      return proceed();
    });
    assert.throws(() => execution.trackWorker(worker), /JSLAB test worker registration failed/);
    assert.equal(workers.has(worker), false);
    assert.equal(attached.size, 0);
    fail_registration = false;
    execution.trackWorker(worker);
    assert.equal(workers.has(worker), true);
    assert.deepEqual([...attached], ['close', 'error']);
    execution.stopWorkers();
    assert.equal(workers.has(worker), false);
    assert.equal(attached.size, 0);
    assert.equal(terminated, 1);
    assert.deepEqual(reports, ['JSLAB test worker listener release failed']);
  } finally {
    if(!terminated) worker.terminate();
    URL.revokeObjectURL(url);
  }
});

exports.MODULE_TESTS = tests;
