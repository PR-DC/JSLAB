/**
 * @file Browser debugger transport and lifecycle unit tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT } = require('../worker-debugger-client');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('web debugger requires isolated hosting and rejects execution before startup', async function(assert) {
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT();
  await assert.rejects(client.evaluate('1'), /not started/);
  if(!globalThis.crossOriginIsolated) {
    await assert.rejects(client.start(), /Cross-Origin-Opener-Policy/);
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('shared control encodes Unicode commands, rejects oversized payloads and validates breakpoints', function(assert) {
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT();
  const buffer = new SharedArrayBuffer(256);
  client.control = new Int32Array(buffer, 0, 8);
  client.payload = new Uint8Array(buffer, 32);
  client._write(5, { expression: 'č + λ' });
  assert.equal(Atomics.load(client.control, 0), 5);
  const value = JSON.parse(new TextDecoder().decode(client.payload.slice(0, Atomics.load(client.control, 1))));
  assert.equal(value.expression, 'č + λ');
  assert.throws(() => client._write(5, { expression: 'x'.repeat(1000) }), /too large/);
  assert.throws(() => client.setBreakpoint('file.jsl', 0), /positive/);
  client.setBreakpoint('file.jsl', 2);
  client.removeBreakpoint('file.jsl', 2);
  assert.equal(client.breakpoints.size, 0);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('reset rejects pending requests and ignores late responses from the terminated worker', async function(assert) {
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT();
  let terminated = false;
  client.worker = { terminate() {
    terminated = true;
  }, postMessage() {} };
  client.control = new Int32Array(new SharedArrayBuffer(32));
  const pending = client.evaluate('await pending_work');
  const rejected = assert.rejects(pending, /discarded/);
  client.dispose();
  await rejected;
  assert.equal(terminated, true);
  client._message({ type: 'ready' });
  assert.equal(client.state, 'closed');
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('discarded child messages release their transferred ports', function(assert) {
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT();
  const check = () => {
    const { port1, port2 } = new MessageChannel();
    let closed = 0;
    const close = port2.close.bind(port2);
    port2.close = () => { closed++; close(); };
    try {
      client._message({ type: 'target-post', id: 'retired-child', data: { port: port2 }, transfer: [port2] });
      assert.equal(closed, 1);
    } finally {
      port1.close();
      close();
    }
  };
  check();
  client.targets.set('retired-child', {
    worker: { postMessage() { throw Error('Child transport failed.'); } },
    dispose() {}
  });
  check();
  assert.equal(client.targets.size, 0);
  client.dispose();
  check();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('an unknown evaluation result cannot change the active workspace or unlock evaluation', async function(assert) {
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT();
  let request;
  client.worker = { postMessage(message) { request = message; }, terminate() {} };
  client.control = new Int32Array(new SharedArrayBuffer(32));
  const pending = client.evaluate('42', { files: {}, workspace_snapshot: true, workspace_revision: 5 });
  assert.equal(request.workspace_revision, 5);
  client._message(null);
  client._message({ type: 'evaluated', id: request.id + 1, workspace_revision: 2, result: { workspace: ['stale'] } });
  assert.equal(client.state, 'running');
  assert.equal(client.pending.size, 1);
  assert.equal(client.last_result, undefined);
  assert.equal(client.workspace_revision, undefined);
  await assert.rejects(client.evaluate('43'), /running/);
  const result = { success: true, workspace: ['current'] };
  client._message({ type: 'evaluated', id: request.id, workspace_revision: 5, result });
  assert.equal(await pending, result);
  assert.equal(client.workspace_revision, 5);
  assert.equal(client.state, 'idle');
  client.dispose();
  assert.equal(client.workspace_revision, undefined);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('worker evaluation replies reuse the most recent workspace notification', async function(assert) {
  const updates = [];
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({ workspace: rows => updates.push(rows) });
  let request;
  client.worker = { postMessage(message) { request = message; }, terminate() {} };
  client.control = new Int32Array(new SharedArrayBuffer(32));
  const rows = [['value', 'number', 'Number']];
  try {
    const initial = client.evaluate('var value = 42');
    client._message({ type: 'workspace', workspace: rows });
    client._message({ type: 'evaluated', id: request.id, workspace_current: true, result: { success: true } });
    assert.equal((await initial).workspace, rows);

    const failed = client.evaluate('throw Error("fixture")');
    client._message({ type: 'evaluated', id: request.id, workspace_current: true, result: { success: false, error: 'fixture' } });
    assert.equal((await failed).workspace, rows);
    assert.equal(client.workspace, rows);
    assert.deepEqual(updates, [rows]);
  } finally {
    client.dispose();
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('a browser debugger frame reply publishes its selection and locals together', async function(assert) {
  const snapshots = [];
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({ variables: locals => {
    snapshots.push({ frame: client.frame_index, locals });
  } });
  const buffer = new SharedArrayBuffer(256);
  client.control = new Int32Array(buffer, 0, 8);
  client.payload = new Uint8Array(buffer, 32);
  client.state = 'paused';
  client.frames = [{ name: 'current' }, { name: 'caller' }];
  const locals = [{ name: 'caller_value' }];
  try {
    const selected = client.selectFrame(1);
    client._message({ type: 'debug-result', id: client.sequence, result: { success: true }, frame_index: 1, variables: locals });
    assert.deepEqual(snapshots, [{ frame: 1, locals }]);
    assert.equal((await selected).success, true);
  } finally {
    client.dispose();
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('worker transport failure settles all requests even if resource cleanup throws', async function(assert) {
  const released = [];
  const logs = [];
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({ log: entry => logs.push(entry.message) });
  client.worker = { postMessage() {}, terminate() { released.push('worker'); } };
  client.control = new Int32Array(new SharedArrayBuffer(32));
  client.media = { dispose() { throw Error('Could not release media'); } };
  client.remote = { dispose() { released.push('remote'); } };
  const evaluation = assert.rejects(client.evaluate('42'), /request decoding failed/);
  const operation = assert.rejects(client.operation('read'), /request decoding failed/);
  client._message({ type: 'transport-error', error: 'request decoding failed' });
  await Promise.all([evaluation, operation]);
  assert.deepEqual(released, ['remote', 'worker']);
  assert.deepEqual(logs, ['Could not release media']);
  assert.equal(client.state, 'unavailable');
  assert.equal(client.pending.size, 0);
  assert.equal(client.worker, undefined);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('uncloneable worker requests reject, release their slots and preserve evaluation availability', async function(assert) {
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT();
  client.control = new Int32Array(new SharedArrayBuffer(32));
  client.worker = {
    postMessage(message) {
      structuredClone(message);
      queueMicrotask(() => client._message({ type: 'evaluated', id: message.id, result: { success: true } }));
    }
  };
  await assert.rejects(client.evaluate('1', { files: { bad: () => {} } }), /could not be cloned/i);
  assert.equal(client.state, 'idle');
  assert.equal(client.pending.size, 0);
  await assert.rejects(client.operation('read', { bad: () => {} }), /could not be cloned/i);
  assert.equal(client.pending.size, 0);
  assert.equal((await client.evaluate('1')).success, true);
  assert.equal(client.state, 'idle');
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('worker startup failure settles readiness and a retired worker releases late ports after restart', async function(assert) {
  const replacements = {
    crossOriginIsolated: true,
    document: { baseURI: 'http://localhost/' }
  };
  let terminations = 0;
  replacements.Worker =

    /**
     * Models browser structured-clone failures without launching a worker.
     */
    class extends EventTarget {

    /**
     * Runs the native structured-clone check on an outgoing debugger message.
     * @param {*} message Value posted to the worker.
     * @returns {void}
     */
    postMessage(message) { structuredClone(message); }

    /**
     * Records that the debugger asked to terminate the worker.
     * @returns {void}
     */
    terminate() { terminations++; }
  };
  const originals = new Map();
  try {
    for(const [key, value] of Object.entries(replacements)) {
      originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, { configurable: true, value });
    }
    const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT();
    await assert.rejects(client.start({ invalid: () => {} }), /could not be cloned/i);
    assert.equal(client.state, 'unavailable');
    assert.equal(client.worker, undefined);
    assert.equal(client.ready_reject, undefined);
    assert.equal(terminations, 1);
    const starting = assert.rejects(client.start(), /initialization request could not be decoded/);
    const retired_worker = client.worker;
    client._message({ type: 'transport-error', error: 'initialization request could not be decoded' });
    await starting;
    assert.equal(client.state, 'unavailable');
    assert.equal(client.worker, undefined);
    assert.equal(client.ready_reject, undefined);
    assert.equal(terminations, 2);

    const restarting = client.start();
    client.worker.dispatchEvent(new MessageEvent('message', { data: { type: 'ready' } }));
    await restarting;
    const { port1, port2 } = new MessageChannel();
    const close = port2.close.bind(port2);
    let closed = 0;
    let delivered = 0;
    port2.close = () => { closed++; close(); };
    client.callbacks.userMessage = () => { delivered++; };
    try {
      retired_worker.dispatchEvent(new MessageEvent('message', {
        data: { type: 'target-user-message', data: { port: port2 }, transfer: [port2] }, ports: [port2]
      }));
      assert.equal(delivered, 0);
      assert.equal(closed, 1);
      assert.equal(client.state, 'idle');
    } finally {
      client.dispose();
      port1.close();
      close();
    }
  } finally {
    for(const [key, descriptor] of originals) {
      if(descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('pending video frames do not block ordered UI requests and are released after worker disposal', async function(assert) {
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({ ui: operation => operation.kind });
  let frame_ready, read_started;
  const started = new Promise(resolve => { read_started = resolve; });
  const replies = [];
  client.worker = { terminate() {}, postMessage(message) { replies.push(message); } };
  client.media = {
    readVideoFrame() {
      read_started();
      return new Promise(resolve => { frame_ready = resolve; });
    },
    dispose() {}
  };
  client._message({ type: 'ui-request', id: 1, operation: { kind: 'media-frame', reader: 1 } });
  await started;
  try {
    client._message({ type: 'ui-request', id: 2, operation: { kind: 'close' } });
    await Promise.race([client.ui_queue, new Promise(resolve => setTimeout(resolve, 0))]);
    assert.deepEqual(replies, [{ type: 'ui-response', id: 2, value: 'close' }]);
    client.dispose();
    client.worker = { terminate() {}, postMessage(message) { replies.push(message); } };
    client.state = 'idle';
    client._message({ type: 'ui-request', id: 3, operation: { kind: 'read-text' } });
    await Promise.race([client.ui_queue, new Promise(resolve => setTimeout(resolve, 0))]);
    assert.deepEqual(replies.at(-1), { type: 'ui-response', id: 3, value: 'read-text' });
  } finally {
    client.dispose();
    let closed_frames = 0;
    frame_ready({ value: { close() { closed_frames++; } } });
    await require('node:timers/promises').setImmediate();
    assert.equal(closed_frames, 1);
  }
  assert.deepEqual(replies.map(reply => reply.id), [2, 3]);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('deferred plot acknowledgement lets subsequent worker UI requests run in order', async function(assert) {
  let finish;
  const frame = new Promise(resolve => { finish = resolve; });
  const replies = [], submissions = [];
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({ ui: (operation, defer_frame) => {
    submissions.push([operation.kind, defer_frame]);
    return defer_frame ? { frame } : 'next';
  } });
  client.worker = { postMessage: reply => replies.push(reply) };
  client._message({ type: 'ui-request', id: 1, operation: { kind: 'plot-method', method: 'update' } });
  client._message({ type: 'ui-request', id: 2, operation: { kind: 'close' } });
  await client.ui_queue;
  assert.deepEqual(submissions, [['plot-method', true], ['close', false]]);
  assert.deepEqual(replies.map(reply => [reply.id, reply.value]), [[2, 'next']]);
  finish(false);
  await require('node:timers/promises').setImmediate();
  assert.deepEqual(replies.map(reply => [reply.id, reply.value]), [[2, 'next'], [1, true]]);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('a pending worker PDF capture does not hold file writes in the UI queue', async function(assert) {
  const replies = [];
  const started = [];
  const bytes = Uint8Array.of(37, 80, 68, 70);
  let finish;
  const printing = new Promise(resolve => { finish = resolve; });
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({ ui(operation) {
    started.push(operation.kind);
    return operation.kind === 'print-window-pdf' ? printing : true;
  } });
  client.worker = { postMessage: message => replies.push(message) };
  const tick = require('node:timers/promises').setImmediate;
  try {
    client._message({ type: 'ui-request', id: 1, operation: { kind: 'print-window-pdf', wid: 1 } });
    client._message({ type: 'ui-request', id: 2, operation: { kind: 'write-text', path: '/workspace/report.txt' } });
    await tick();
    assert.deepEqual(started, ['print-window-pdf', 'write-text']);
    assert.deepEqual(replies.map(reply => [reply.id, reply.value]), [[2, true]]);
  } finally {
    finish(bytes);
    await client.ui_queue;
    await tick();
  }
  assert.deepEqual(replies.map(reply => [reply.id, reply.value]), [[2, true], [1, bytes]]);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('rejected file writes invalidate the worker snapshot and any acknowledgment in flight', async function(assert) {
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({ ui() { throw Error('Write rejected'); } });
  const messages = [];
  client.worker = { postMessage: message => messages.push(message), terminate() {} };
  client.control = new Int32Array(new SharedArrayBuffer(32));
  client.workspace_revision = 4;
  try {
    const pending = client.evaluate('writeFile()', { files: {}, workspace_snapshot: true, workspace_revision: 5 });
    const request = messages[0];
    client._message({ type: 'ui-request', id: 1, operation: { kind: 'write-text' } });
    await client.ui_queue;
    assert.equal(client.workspace_revision, undefined);
    assert.equal(messages.at(-1).error, 'Write rejected');

    const result = { success: false, error: 'Write rejected' };
    client._message({ type: 'evaluated', id: request.id, workspace_revision: 5, result });
    assert.equal(await pending, result);
    assert.equal(client.workspace_revision, undefined);

    client.workspace_revision = 5;
    client._message({ type: 'ui-request', id: 2, operation: { kind: 'write-bytes' } });
    await client.ui_queue;
    assert.equal(client.workspace_revision, undefined);
  } finally {
    client.dispose();
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('failure to send both a UI reply and its error retires the worker', async function(assert) {
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({ ui: () => 'reply' });
  let terminated = false;
  client.control = new Int32Array(new SharedArrayBuffer(32));
  client.worker = {
    postMessage(message) {
      if(message.type === 'ui-response') throw Error('Could not send UI response');
    },
    terminate() { terminated = true; }
  };
  const pending = assert.rejects(client.evaluate('await ui_request'), /Could not send UI response/);
  client._message({ type: 'ui-request', id: 1, operation: { kind: 'read-text' } });
  await pending;
  assert.equal(terminated, true);
  assert.equal(client.state, 'unavailable');
  assert.equal(client.pending.size, 0);
}, { tags: ['unit', 'web', 'debugger'] });
tests.add('debugger client validates conditions, exception modes, frame access and oversized expression recovery', async assert => {
  const client = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT();
  assert.throws(() => client.setBreakpoint('a', 1, 'invalid +'));
  assert.throws(() => client.setExceptionPause('invalid'));
  client.setBreakpoint('a', 1, 'true', false);
  assert.equal(client.settings().breakpoints[0].enabled, false);
  await client.setExceptionPause('all');
  assert.equal(client.settings().pause_on_exceptions, 'all');
  await client.clearBreakpoints();
  assert.equal(client.settings().breakpoints.length, 0);
  await assert.rejects(client.selectFrame(0), /not paused/);
  await assert.rejects(client.inspectObject('old'), /not paused/);
  client.state = 'paused';
  client.control = new Int32Array(new SharedArrayBuffer(256));
  client.payload = new Uint8Array(32);
  await assert.rejects(client.evaluatePaused('x'.repeat(1000)), /too large/);
  assert.equal(client.debug_pending, false);
  assert.equal(client.pending.size, 0);
  assert.throws(() => client.resume('invalid'));
}, { tags: ['unit', 'web', 'debugger'] });
exports.MODULE_TESTS = tests;

tests.add('worker settings propagate to existing children and async errors retain structured details', async assert => {
  let received;
  const root = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT({ userError: details => {
    received = details;
  } });
  const child = new PRDC_JSLAB_WEB_WORKER_DEBUGGER_CLIENT();
  root.targets.set('child', child);
  root.setBreakpoint('task.jsl', 4, 'x > 2');
  await root.setExceptionPause('all');
  assert.equal(child.settings().breakpoints[0].line, 4);
  assert.equal(child.pause_on_exceptions, 'all');
  await root.clearBreakpoints();
  assert.equal(child.breakpoints.size, 0);
  const details = { name: 'Error', message: 'callback failed', location: { path: 'child.jsl', line: 2, column: 3 } };
  root._message({ type: 'target-user-error', details });
  assert.equal(received, details);
}, { tags: ['unit', 'web', 'debugger'] });
