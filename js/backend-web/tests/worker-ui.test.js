/**
 * @file Numerical worker bridge and debugger descriptor tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_WEB_WORKER_UI, FIGURE_COMMANDS, PLOT_COMMANDS } = require("../worker-ui");
const { PRDC_JSLAB_WEB_DEBUGGER_RUNTIME } = require("../worker-debugger-runtime");
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

tests.add('worker figure facades preserve synchronous handles and dispatch every supported method', async assert => {
  const sent = [];
  const jsl = { _Promise: Promise, context: {}, inter: { figures: {} } };
  let ui;
  ui = new PRDC_JSLAB_WEB_WORKER_UI(jsl, new Map(), message => {
    sent.push(message);
    queueMicrotask(() => ui.response({ id: message.id, value: true }));
  });
  ui.install();
  assert.equal(jsl.context.figure(3), 3);
  const plot = jsl.context.plot([{ y: [1, 2] }]);
  assert.equal(plot.fid, 3);
  assert.equal(await plot.ready, true);
  assert.equal(jsl.context.getFigure(3).plot, plot);
  assert.equal(jsl.context.getPlot(3), plot);
  assert.equal(jsl.context.getFigure(999), false);
  for(const method of FIGURE_COMMANDS) {
    await jsl.context[method]('argument');
  }
  for(const method of PLOT_COMMANDS) {
    await plot[method]('argument');
  }
  assert.equal(sent.filter(message => message.operation.kind === 'figure-method').length, FIGURE_COMMANDS.length);
  assert.equal(sent.filter(message => message.operation.kind === 'plot-method').length, PLOT_COMMANDS.length);
  assert.throws(() => jsl.context.close(3, 'window'));
  await jsl.context.close(3);
  assert.equal(jsl.context.getFigure(3), false);
  jsl.context.figure();
  await jsl.context.close('all');
  assert.equal(ui.figures.size, 0);
  await ui.flush();
  assert.equal(ui.pending.size, 0);
  assert.equal(ui.tasks.size, 0);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('worker bridge reports asynchronous UI failures through flush and ignores expired responses', async assert => {
  const jsl = { _Promise: Promise, context: {}, inter: { figures: {} } };
  let ui;
  ui = new PRDC_JSLAB_WEB_WORKER_UI(jsl, new Map(), message => queueMicrotask(() => ui.response({ id: message.id, error: 'render failed' })));
  const pending = ui.request({ kind: 'plot' });
  await assert.rejects(pending, /render failed/);
  await assert.rejects(ui.flush(), /render failed/);
  assert.equal(ui.pending.size, 0);
  ui.response({ id: 'expired', value: true });
  await ui.flush();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('settled browser UI requests release their results without waiting for the next evaluation', async assert => {
  const jsl = { _Promise: Promise };
  const ui = new PRDC_JSLAB_WEB_WORKER_UI(jsl, new Map(), () => {});
  const completed = Array.from({ length: 500 }, () => ui.request({ kind: 'figure-method' }));
  for(const id of ui.pending.keys()) {
    ui.response({ id, value: new Uint8Array(16) });
  }
  await Promise.all(completed);
  assert.equal(ui.tasks.size, 0);
  assert.equal(ui.pending.size, 0);

  const earlier = ui.request({ kind: 'plot' }).catch(error => error);
  const earlier_id = ui.sequence;
  const later = ui.request({ kind: 'plot' }).catch(error => error);
  ui.response({ id: ui.sequence, error: 'later failure' });
  await later;
  const flushing = assert.rejects(ui.flush(), /earlier failure/);
  ui.response({ id: earlier_id, error: 'earlier failure' });
  await earlier;
  await flushing;
  assert.equal(ui.tasks.size, 0);
  assert.equal(ui.first_task_failure, undefined);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('worker debugger reuses source map decoding across scheduled callbacks', assert => {
  const url = 'jslab://test/worker.js';
  let mapping_reads = 0;
  const source = {
    path: '/workspace/worker.jsl',
    map: {
      version: 3,
      sources: ['worker.jsl'],
      names: [],
      get mappings() { mapping_reads++; return 'AAMG'; }
    }
  };
  const debug_sources = new Map([[url, source]]);
  const source_errors = { parseFrame: () => ({ path: url, line: 1, column: 1, function_name: 'schedule' }) };
  const jsl = { inter: { execution: {}, eval: { source_errors, debug_sources } } };
  const runtime = new PRDC_JSLAB_WEB_DEBUGGER_RUNTIME(jsl, new SharedArrayBuffer(65536));
  for(let index = 0; index < 100; index++) {
    const [frame] = runtime._frames('source frame');
    assert.equal(frame.path, source.path);
    assert.equal(frame.line, 7);
    assert.equal(frame.column, 4);
  }
  assert.equal(mapping_reads, 1);

  debug_sources.set(url, { path: source.path, map: { version: 3, sources: ['worker.jsl'], names: [], mappings: 'AASA' } });
  assert.equal(runtime._frames('source frame')[0].line, 10);
  debug_sources.delete(url);
  assert.deepEqual(runtime._frames('source frame'), []);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('worker debugger releases old checkpoint metadata between evaluations', assert => {
  const jsl = { inter: { execution: {} } };
  const runtime = new PRDC_JSLAB_WEB_DEBUGGER_RUNTIME(jsl, new SharedArrayBuffer(65536));
  const evaluate = () => undefined;
  const background = JSON.stringify({ path: '/workspace/timer.jsl', line: 2, column: 1 });
  const checkpoint = JSON.stringify({ path: '/workspace/timer.jsl', line: 3, column: 1 });
  for(let run = 0; run < 100; run++) {
    runtime.begin();
    const location = JSON.stringify({ path: '/workspace/editor.jsl', line: run + 1, column: 1 });
    runtime.checkpoint(location, evaluate);
    assert.equal(runtime.last_point.location.line, run + 1);
    const frame = runtime.enter(background, evaluate);
    runtime.checkpoint(checkpoint, evaluate, frame);
    assert.equal(runtime.live.get(frame).last.location.path, '/workspace/timer.jsl');
    assert.equal(runtime.live.get(frame).last.location.line, 3);
    runtime.leave(frame);
    assert.equal(runtime.metadata.size, 3);
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('worker object descriptors do not invoke getters and bound large arrays', assert => {
  const runtime = new PRDC_JSLAB_WEB_DEBUGGER_RUNTIME({ inter: { execution: {} } }, new SharedArrayBuffer(65536));
  let calls = 0;
  const object = { answer: 42, get unsafe() {
    calls++;
    return 9;
  } };
  const value = runtime._value(object);
  const result = runtime.properties(value.object_id);
  assert.equal(result.properties.find(property => property.name === 'unsafe').accessor, true);
  assert.equal(calls, 0);
  const array = runtime._value(new Array(1000000).fill(1));
  const expanded = runtime.properties(array.object_id);
  assert.equal(expanded.truncated, true);
  assert.equal(expanded.properties.length, 1000);
  runtime.handles.clear();
  assert.throws(() => runtime.properties(value.object_id), /expired/);
  runtime.configure({ breakpoints: [{ path: 'file.jsl', line: 2, condition: 'x > 1' }], pause_on_exceptions: 'all' });
  assert.equal(runtime.breakpoints.get('file.jsl:2').condition, 'x > 1');
  const id = runtime.enter(JSON.stringify({ path: 'file.jsl', line: 1 }), () => 42);
  assert.equal(runtime.live.has(id), true);
  runtime.leave(id);
  assert.equal(runtime.live.has(id), false);
  runtime.pause();
  assert.equal(Atomics.load(runtime.control, 0), 1);
  runtime.interrupt();
  assert.equal(Atomics.load(runtime.control, 0), 4);
  runtime.resetControl();
  assert.equal(Atomics.load(runtime.control, 0), 0);
  runtime.begin();
  assert.equal(runtime.breakpoints.size, 0);
  assert.equal(runtime.pause_on_exceptions, 'none');
}, { tags: ['unit', 'web', 'debugger'] });
