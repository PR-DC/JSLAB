/**
 * @file Reusable animation controls on ordinary browser figures
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();
if(!globalThis.gui_browser) {
  exports.MODULE_TESTS = tests;
  return;
}

tests.add('Web animation controls render and configure a normal 3D figure without Simulate', async function(assert) {
  await gui_browser.evaluate(() => {
    globalThis.reusable_animation_test = { pending: true };
    jslab_web.sandbox_api.evaluate(`
      var reusable_plot = plot([
        { id: "reference", type: "scatter3d", mode: "markers", x: [0], y: [0], z: [0] },
        { id: 0, type: "scatter3d", mode: "markers", x: [0], y: [0], z: [0] }
      ]);
      await reusable_plot.ready;
      var reusable_controls = await animationControls(reusable_plot.fid, {
        time: [0, .25, .5, 1], loop: true, speeds: [.5, 1, 2, 3],
        onFrame: function(index, time) {
          reusable_plot.updateById([
            { id: "removed-marker", x: [99] },
            { id: 0, x: [time], y: [time * time], z: [index] }
          ]);
        }
      });
      reusable_controls.seek(2).setSpeed(3);
    `)
      .then(result => { reusable_animation_test = { pending: false, result }; },
        error => { reusable_animation_test = { pending: false, error: String(error) }; });
  });
  await gui_browser.waitFor(() => !reusable_animation_test.pending, 'generic playback creation', 30000);
  var result = await gui_browser.evaluate(() => reusable_animation_test);
  assert.equal(result.error, undefined);
  assert.equal(result.result.ok, true, JSON.stringify(result));
  var configured = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('JSON.stringify({index:reusable_controls.index,speed:reusable_controls.speed,loop:reusable_controls.loop,playing:reusable_controls.playing});'));
  assert.equal(configured.ok, true, JSON.stringify(configured));
  assert.deepEqual(JSON.parse(configured.value), { index: 2, speed: 3, loop: true, playing: false });
  await gui_browser.waitFor(() => Array.from(jslab_web.window_manager.windows.values()).some(win => {
    var frame = win.iframe.contentWindow;
    const traces = frame.plot?.plot_cont?.data;
    return frame.document.querySelector('.ui-animation') && traces?.[0]?.x?.[0] === 0 &&
      traces?.[1]?.x?.[0] === .5;
  }), 'ordinary figure frame update');
  var state = await gui_browser.evaluate(async () => {
    var managed = Array.from(jslab_web.window_manager.windows.values()).find(win => win.iframe.contentDocument?.querySelector('.ui-animation'));
    var frame = managed.iframe.contentWindow;
    var play = frame.document.querySelector('.ui-animation-play');
    play.click();
    await new Promise(resolve => setTimeout(resolve, 80));
    var advanced = Number(frame.document.querySelector('.ui-animation-slider').value);
    frame.document.querySelector('.ui-animation-play').click();
    var stopped = Number(frame.document.querySelector('.ui-animation-slider').value);
    await new Promise(resolve => setTimeout(resolve, 80));
    var result = { advanced, stopped,
      after: Number(frame.document.querySelector('.ui-animation-slider').value),
      title: frame.document.querySelector('.ui-animation-speed').title,
      simulate: jslab_web.window_manager.windows.has('simulate-window'), id: managed.id };
    return result;
  });
  assert.equal(state.stopped, state.after);
  assert.ok(state.title.trim());
  assert.equal(state.simulate, false);
  assert.equal(gui_requests.some(url => /OpenModelicaCompiler_bg\.wasm/.test(url)), false);
  await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('reusable_controls.play();'));
  const closed = await gui_browser.evaluate(id => jslab_web.window_manager.close(id), state.id);
  assert.equal(closed, true);
  const retired = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('reusable_controls.playing;'));
  assert.equal(retired.value, false);
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 45000 });

tests.add('Browser animation bookkeeping does not register workspace promises', async function(assert) {
  const response = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(`
    await (async () => {
      const fid = figure();
      let finish;
      try {
        const frame = new jsl._Promise(resolve => { finish = resolve; });
        const controls = await animationControls(fid, {
          time: [0, 1],
          onFrame(index) { if(index === 1) return frame; }
        });
        const baseline = jsl.promises_number;
        controls.seek(1);
        return jsl.promises_number - baseline;
      } finally {
        finish?.();
        await jsl.inter.figures.closeFigure(fid);
      }
    })();
  `));
  assert.equal(response.ok, true, JSON.stringify(response));
  assert.equal(response.value, 0);
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 30000 });

tests.add('Browser figure tracks a real viewport resize without Plotly’s native handler', async function(assert) {
  const started = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(
    'figure(); var resize_plot = plot([{id:"resize-test-figure",x:[0,1],y:[0,1]}]); await resize_plot.ready;'));
  assert.equal(started.ok, true, JSON.stringify(started));
  const size = await gui_browser.evaluate(async () => {
    const managed = Array.from(jslab_web.window_manager.windows.values()).find(win =>
      win.iframe.contentWindow.plot?.plot_cont?.data?.[0]?.id === 'resize-test-figure');
    const frame = managed.iframe.contentWindow;
    const container = frame.plot.plot_cont;
    try {
      await frame.plot.resize();
      const before = container._fullLayout.width;
      const target = Math.max(240, before - 80);
      managed.iframe.style.setProperty('width', target + 'px', 'important');
      for(let i = 0; i < 100; i++) frame.dispatchEvent(new frame.Event('resize'));
      const pending = frame.plot._queued_resize?.promise;
      await pending;
      return { before, target, after: container._fullLayout.width, queued: Boolean(pending),
        native: Boolean(container._responsiveChartHandler) };
    } finally {
      await jslab_web.window_manager.close(managed.id);
    }
  });
  assert.equal(size.native, false);
  assert.equal(size.queued, true);
  assert.ok(size.before !== size.target);
  assert.equal(size.after, size.target);
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 45000 });

tests.add('Browser figures merge batched trace updates against the live Plotly graph', async function(assert) {
  const started = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(
    'figure(); var batch_plot = plot([{id:"batch-plot-body",x:[0,1],y:[0,1],marker:{size:3}},' +
    '{id:"batch-plot-wing",x:[0,1],y:[1,2],marker:{size:5}}]); await batch_plot.ready;'));
  assert.equal(started.ok, true, JSON.stringify(started));
  const id = await gui_browser.evaluate(() => Array.from(jslab_web.window_manager.windows.values()).find(win =>
    win.iframe.contentWindow.plot?.plot_cont?.data?.[0]?.id === 'batch-plot-body').id);
  try {
    const updated = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(
      'await Promise.all([' +
      'batch_plot.updateById({id:"batch-plot-body",y:[2,3],marker:{size:7}}),' +
      'batch_plot.update({y:[3,4],marker:{opacity:0.5}},0),' +
      'batch_plot.updateById({id:"batch-plot-body",y:[4,5]}),' +
      'updatePlotById({id:"batch-plot-wing",y:[6,7]})]);'));
    assert.equal(updated.ok, true, JSON.stringify(updated));
    await gui_browser.waitFor(id => {
      const plot = jslab_web.window_manager.windows.get(id)?.iframe.contentWindow.plot?.plot_cont;
      const [body, wing] = plot?.data || [];
      return body?.y[0] === 4 && body.marker?.size === 7 && body.marker?.opacity === 0.5 &&
        wing?.y[0] === 6 && wing.marker?.size === 5 && wing.marker?.opacity === undefined;
    }, 'batched updates applied to both Plotly traces', 5000, id);
  } catch(error) {
    const state = await gui_browser.evaluate(id => {
      const viewer = jslab_web.window_manager.windows.get(id)?.iframe.contentWindow.plot;
      return viewer?.plot_cont?.data?.map(({ id, y, marker }) => ({ id, y, marker }));
    }, id);
    throw new Error(error.message + '\n' + JSON.stringify(state));
  } finally {
    await gui_browser.evaluate(id => jslab_web.window_manager.close(id), id);
  }
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 45000 });

tests.add('Web runs the reusable animation example and configures its controller from code', async function(assert) {
  const fs = require('fs'), path = require('path');
  const source = fs.readFileSync(path.join(app_path, 'examples/animation-controls.jsl'), 'utf8');
  await gui_browser.evaluate(source => {
    globalThis.reusable_example_test = { pending: true };
    jslab_web.sandbox_api.evaluate(source).then(result => {
      reusable_example_test = { pending: false, result };
    }, error => { reusable_example_test = { pending: false, error: String(error) }; });
  }, source);
  await gui_browser.waitFor(() => !reusable_example_test.pending, 'animation example', 30000);
  var result = await gui_browser.evaluate(() => reusable_example_test);
  assert.equal(result.error, undefined);
  assert.equal(result.result.ok, true, JSON.stringify(result));
  await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('playback.pause().seek(120).setSpeed(2).setLoop(false);'));
  var configured = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('JSON.stringify({index:playback.index,speed:playback.speed,loop:playback.loop,playing:playback.playing});'));
  assert.deepEqual(JSON.parse(configured.value), { index: 120, speed: 2, loop: false, playing: false });
  await gui_browser.waitFor(() => Array.from(jslab_web.window_manager.windows.values()).some(win => {
    var frame = win.iframe.contentWindow;
    return frame.document.querySelector('.ui-animation') && frame.plot?.plot_cont?.data?.[0]?.x?.[0] == -1;
  }), 'example frame on standard plot');
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 45000 });

tests.add('Web interruption pauses reusable playback and allows it to resume', async function(assert) {
  const source = require('fs').readFileSync(require('path').join(app_path, 'examples/animation-controls.jsl'), 'utf8');
  await gui_browser.evaluate(code => jslab_web.sandbox_api.evaluate(code), source);
  await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('playback.setLoop(true).play();'));
  await gui_browser.waitFor(() => Array.from(jslab_web.window_manager.windows.values()).some(win =>
    win.iframe.contentDocument?.querySelector('.ui-animation-play')?.textContent == '\u275a\u275a'), 'generic playback started');
  await gui_browser.evaluate(() => jslab_web.worker_debugger.interrupt());
  await gui_browser.waitFor(() => Array.from(jslab_web.window_manager.windows.values()).some(win =>
    win.iframe.contentDocument?.querySelector('.ui-animation-play')?.textContent == '\u25b6'), 'generic playback interrupted');
  await gui_browser.waitFor(() => jslab_web.worker_debugger.state == 'idle', 'worker interruption complete', 15000);
  var state = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('JSON.stringify({playing:playback.playing,index:playback.index});'));
  assert.equal(state.ok, true, JSON.stringify(state));
  assert.equal(JSON.parse(state.value).playing, false);
  await gui_browser.evaluate(() => {
    var managed = Array.from(jslab_web.window_manager.windows.values()).find(win =>
      win.iframe.contentDocument?.querySelector('.ui-animation'));
    managed.iframe.contentDocument.querySelector('.ui-animation-play').click();
  });
  await gui_browser.waitFor(() => Array.from(jslab_web.window_manager.windows.values()).some(win =>
    win.iframe.contentDocument?.querySelector('.ui-animation-play')?.textContent == '\u275a\u275a'), 'play button after interruption');
  var resumed = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('playback.playing;'));
  assert.equal(resumed.value, true);
  await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('playback.pause();'));
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 45000 });

tests.add('Closing a browser figure releases a pending worker draw acknowledgement', async function(assert) {
  const state = await gui_browser.evaluate(async () => {
    const api = jslab_web.ui_sandbox_api;
    const figures = api.jsl.inter.figures;
    const fid = Math.max(0, ...Object.keys(figures.open_figures).map(Number)) + 1;
    const handle = 'close-during-worker-draw';
    await api.workerUI({ kind: 'plot', fid, handle, args: [{ x: [0], y: [0] }] });
    const figure = figures.getFigure(fid);
    const view = figure.context;
    const frameCallbacks = [];
    const original = view.requestAnimationFrame;
    view.requestAnimationFrame = callback => frameCallbacks.push(callback);
    try {
      const pending = api.workerUI({ kind: 'plot-method', handle, method: 'update', args: [{ y: [1] }] });
      await Promise.resolve();
      const queued = frameCallbacks.length;
      const removed = jslab_web.window_manager.close(String(figure.wid));
      const settled = await Promise.race([pending, new Promise(resolve => setTimeout(() => resolve(false), 2000))]);
      const late = await api.workerUI({ kind: 'plot-method', handle, method: 'update', args: [{ y: [2] }] });
      return { queued, removed, settled, gone: figures.getFigure(fid) === false, late };
    } finally {
      if(figures.getFigure(fid) === figure) {
        view.requestAnimationFrame = original;
        await figure.close();
      }
    }
  });
  assert.ok(state.queued > 0);
  assert.equal(state.removed, true);
  assert.equal(state.settled, true);
  assert.equal(state.gone, true);
  assert.equal(state.late, false);
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 30000 });

tests.add('Closing a browser figure aborts a save stream that opens late', async function(assert) {
  const actions = await gui_browser.evaluate(async () => {
    const app = jslab_web;
    const api = app.ui_sandbox_api;
    const { figures, env } = api.jsl.inter;
    const fid = Math.max(0, ...Object.keys(figures.open_figures).map(Number)) + 1;
    await api.workerUI({ kind: 'plot', fid, handle: 'close-during-file-export', args: [{ x: [0, 1], y: [1, 2] }] });
    const figure = figures.getFigure(fid);
    const originalPicker = globalThis.showSaveFilePicker;
    const originalSupport = app.runtime_info.supports_save_picker;
    const actions = [];
    let begin, finish, settled;
    const opening = new Promise(resolve => { begin = resolve; });
    const outcome = new Promise(resolve => { settled = resolve; });
    try {
      app.runtime_info.supports_save_picker = true;
      globalThis.showSaveFilePicker = async () => ({
        name: 'closing-figure.json',
        createWritable() {
          return new Promise(resolve => {
            finish = () => resolve({
              async write() { actions.push('write'); },
              async close() { actions.push('close'); settled(); },
              async abort() { actions.push('abort'); settled(); }
            });
            begin();
          });
        }
      });
      const target = await env.showSaveDialog({ defaultPath: 'closing-figure.json' });
      const exported = figures.saveFigure(fid, target);
      await Promise.race([opening, exported.then(() => { throw Error('Export finished before opening a save stream.'); })]);
      app.window_manager.close(String(figure.wid));
      await exported;
      finish();
      await outcome;
      return actions;
    } finally {
      finish?.();
      if(figures.getFigure(fid) === figure) await figure.close();
      globalThis.showSaveFilePicker = originalPicker;
      app.runtime_info.supports_save_picker = originalSupport;
    }
  });
  assert.deepEqual(actions, ['abort']);
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 30000 });

tests.add('Closing a browser figure destroys its pending PDF conversion', async function(assert) {
  const destroyed = await gui_browser.evaluate(async () => {
    const app = jslab_web;
    const api = app.ui_sandbox_api;
    const { figures } = api.jsl.inter;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"></svg>';
    const pdf = await app.files._svgToPdf(svg, 40, 20);
    if(!pdf?.byteLength) throw Error('Could not initialize browser PDF export.');
    const fid = Math.max(0, ...Object.keys(figures.open_figures).map(Number)) + 1;
    await api.workerUI({ kind: 'plot', fid, handle: 'close-during-pdf-export', args: [{ x: [0, 1], y: [0, 1] }] });
    const figure = figures.getFigure(fid);
    const OriginalDocument = globalThis.PDFDocument;
    let started, pending;
    const converting = new Promise(resolve => { started = resolve; });

    /**
     * Holds a real PDF stream open until the figure closes.
     */
    class PRDC_JSLAB_WEB_TEST_PDF_DOCUMENT extends OriginalDocument {

      /**
       * Reports that PDF output is pending.
       * @returns {void}
       */
      end() {
        pending = this;
        started();
      }
    }
    try {
      globalThis.PDFDocument = PRDC_JSLAB_WEB_TEST_PDF_DOCUMENT;
      const exported = figures.saveFigure(fid, 'closing-figure.pdf');
      await Promise.race([converting, exported.then(() => { throw Error('Export finished before starting PDF conversion.'); })]);
      app.window_manager.close(String(figure.wid));
      await exported;
      return pending.destroyed;
    } finally {
      globalThis.PDFDocument = OriginalDocument;
      if(pending && !pending.destroyed) OriginalDocument.prototype.end.call(pending);
      if(figures.getFigure(fid) === figure) await figure.close();
    }
  });
  assert.equal(destroyed, true);
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 30000 });

tests.add('A browser worker cancels its pending PDF conversion on the host', async function(assert) {
  const result = await gui_browser.evaluate(async () => {
    const app = jslab_web;
    await app.runtime._startWorkerDebugger();
    const client = app.worker_debugger;
    const convert = app.files._svgToPdf;
    let cancelled = false;
    try {
      app.files._svgToPdf = (_svg, _width, _height, _fonts, signal) => new Promise(resolve => {
        signal.addEventListener('abort', () => {
          cancelled = true;
          resolve(false);
        }, { once: true });
      });
      const evaluation = await client.evaluate(`
        const controller = new AbortController();
        const conversion = jsl.inter.env.svgToPdf('<svg/>', 40, 20, [], controller.signal);
        controller.abort();
        (await conversion) === false;
      `);
      return { success: evaluation.success, error: evaluation.error, value: evaluation.value, cancelled };
    } finally {
      app.files._svgToPdf = convert;
      client.dispose();
      if(app.worker_debugger === client) app.worker_debugger = null;
    }
  });
  assert.equal(result.success, true, JSON.stringify(result.error));
  assert.equal(result.value, true);
  assert.equal(result.cancelled, true);
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 30000 });

tests.add('Browser worker updates share an acknowledgement and retired handles stay closed', async function(assert) {
  const state = await gui_browser.evaluate(async () => {
    const api = jslab_web.ui_sandbox_api;
    const figures = api.jsl.inter.figures;
    const fid = Math.max(0, ...Object.keys(figures.open_figures).map(Number)) + 1;
    const handle = 'browser-shared-draw';
    await api.workerUI({ kind: 'plot', fid, handle, args: [{ x: [0], y: [0] }] });
    const figure = figures.getFigure(fid);
    const view = figure.context;
    const original = view.requestAnimationFrame;
    const callbacks = [];
    view.requestAnimationFrame = callback => callbacks.push(callback);
    try {
      const update = { kind: 'plot-method', handle, method: 'update', args: [{ y: [1] }] };
      const first = await api.workerUI(update, true);
      const queued = callbacks.length;
      const second = await api.workerUI(update, true);
      const shared = Boolean(first.frame && first.frame === second.frame && callbacks.length === queued);
      const exporting = api.workerUI({ kind: 'plot-method', handle, method: 'print', args: ['closed-before-print'] });
      jslab_web.window_manager.close(String(figure.wid));
      const settled = await first.frame;
      const exported = await exporting;
      const late = await api.workerUI(update);
      const reopened = await api.workerUI({ kind: 'figure-method', fid, method: 'xlabel', args: ['late'] });
      return { shared, queued: queued > 0, settled, exported, late, reopened, stillClosed: figures.getFigure(fid) === false };
    } finally {
      if(figures.getFigure(fid) === figure) {
        view.requestAnimationFrame = original;
        await figure.close();
      }
    }
  });
  assert.deepEqual(state, { shared: true, queued: true, settled: false, exported: false, late: false, reopened: false, stillClosed: true });
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 30000 });

tests.add('A real Web worker closes another figure while a plot update waits for its draw', async function(assert, fixtures) {
  const { main, scriptPath } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const fid = 8721;
  const other = 8722;
  const file = JSON.stringify(scriptPath('gui-worker-draw.json'));
  try {
    const [wid, otherWid] = await command.runWorkspaceTest({
      name: 'open two plots in the live worker workspace and identify their windows',
      return_value: true,
      fun: async function(assert, fid, other) {
        const first = plot({ x: [0, 1], y: [0, 1] }, { fid });
        const second = plot({ x: [0, 1], y: [3, 4] }, { fid: other });
        await Promise.all([first.ready, second.ready]);
        const ids = [getFigure(fid).wid, getFigure(other).wid];
        assert.ok(ids.every(Number.isInteger) && ids[0] !== ids[1], JSON.stringify(ids));
        return ids;
      }
    }, assert, fid, other);
    await command.withManagedWindow(wid, '', async surface => {
      const gate = await fixtures['figure-restyle-gate'](surface);
      try {
        await command.captureCommandOutput(async lines => {
          await command.submitCommand(main, `getPlot(${fid}).update({ y: [1, 2] });
            const exporting = saveFigure(${fid}, ${file});
            await close(${other});
            if(getFigure(${other})) throw Error('The second figure did not close');
            disp('gui-worker-other-closed');
            await exporting;
            if(JSON.parse(readFile(${file}, 'utf8')).data[0].y.join(',') !== '1,2') throw Error('The export omitted the updated data');
            disp('gui-worker-draw-finished');`);
          await assert.waitFor(async () => (await gate.status()).drewLate, 'Plotly draws the first update and holds its result');
          await assert.waitFor(() => lines.includes('gui-worker-other-closed'), 'the other figure closes before the draw returns');
          assert.equal(lines.includes('gui-worker-draw-finished'), false);
          await main.waitVisible('[data-window-id=' + JSON.stringify(String(otherWid)) + ']', false);
          await gate.release();
          await assert.waitFor(() => lines.includes('gui-worker-draw-finished'), 'the worker gets the released draw acknowledgement');
        });
        assert.deepEqual(await surface.evaluate(() => [...plot.plot_cont.data[0].y]), [1, 2]);
      } finally {
        await gate.restore();
      }
    });
  } finally {
    await command.runCommand(main, `if(getFigure(${fid})) await close(${fid});
      if(getFigure(${other})) await close(${other}); if(existFile(${file})) deleteFile(${file});`, 'gui-worker-figures-cleaned');
  }
}, { tags: ['gui', 'web', 'animation'], gui_overrides: ['figure-restyle-gate'], timeout_ms: 45000 });

tests.add('Browser worker close-all acknowledges old figures across UI workspace clear and preserves a new plot', async function(assert) {
  const state = await gui_browser.evaluate(async () => {
    const api = jslab_web.ui_sandbox_api;
    const runtime = api.jsl;
    const figures = runtime.inter.figures;
    const fid = Math.max(0, ...Object.keys(figures.open_figures).map(Number)) + 1;
    const handle = 'clear-during-worker-close';
    const replacement = { kind: 'plot', fid: fid + 1, handle: 'opened-during-worker-close', args: [{ x: [0], y: [0] }] };
    await api.workerUI({ kind: 'plot', fid, handle, args: [{ x: [0], y: [0] }] });
    const figure = figures.getFigure(fid);
    const original = figure.close;
    let finish, timer;
    const gate = new Promise(resolve => { finish = resolve; });
    figure.close = () => gate.then(() => original.call(figure));
    try {
      const closing = api.workerUI({ kind: 'close', fid: 'all' });
      runtime.clear();
      await api.workerUI(replacement);
      finish();
      const settled = await Promise.race([closing, new Promise(resolve => { timer = setTimeout(() => resolve(false), 1500); })]);
      const late = await api.workerUI({ kind: 'plot-method', handle, method: 'update', args: [{ y: [1] }] });
      const updated = await api.workerUI({ kind: 'plot-method', handle: replacement.handle, method: 'update', args: [{ y: [2] }] });
      return { settled, gone: !figures.getFigure(fid), late, updated };
    } finally {
      clearTimeout(timer);
      finish();
      figure.close = original;
      if(figures.getFigure(fid) === figure) await original.call(figure);
      await api.workerUI({ kind: 'close', fid: replacement.fid });
    }
  });
  assert.deepEqual(state, { settled: true, gone: true, late: false, updated: true });
}, { tags: ['gui', 'web', 'animation'], timeout_ms: 30000 });

exports.MODULE_TESTS = tests;
