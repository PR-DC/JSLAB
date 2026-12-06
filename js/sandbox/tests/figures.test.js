/**
 * @file JSLAB figures submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { addDeviceMediaTest } = require('../../../tester/fixtures/video-call-media');
var tests = new PRDC_JSLAB_TESTS();

/**
 * Runs a figure scenario while observing its real renderer.
 * @param {string} name Scenario name.
 * @param {Function} fun Workspace scenario.
 * @param {Object} [options] Additional scenario settings.
 */
function addFigureRendererTest(name, fun, options = {}) {
  const { args = [], ...settings } = options;
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name, fun, timeout_ms: 25000, workspace_directory: { args },
    workspace_fixture: fixtures['figure-renderer-calls']
  }, assert), {
    tags: ['gui', 'figures', 'runtime-figure-renderer'], timeout_ms: 35000,
    gui_overrides: ['figure-renderer-calls'], ...settings
  });
}

tests.add('PDF exports register and select the bundled Roboto style variants', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  try {
    await plot({ x: [0, 1], y: [0, 1] }).ready;
    const svg = '<svg width="500" height="400">' +
      '<text x="20" y="40" font-family="Roboto">Regular</text>' +
      '<text x="20" y="70" font-family="Roboto" font-weight="bold">Bold</text>' +
      '<text x="20" y="100" font-family="Roboto" font-style="italic">Italic</text>' +
      '<text x="20" y="130" font-family="Unavailable, Roboto, sans-serif" font-weight="bold" font-style="italic">Both</text>' +
      '<text x="20" y="160" font-family="serif, Roboto" font-style="italic">Serif</text>' +
      '<text x="20" y="190" font-family="LatinModernMath, serif">Math</text></svg>';
    const file = pathJoin(directory, 'font-styles.pdf');
    assert.ok(writeFile(file, await figures._svg2pdf(id, svg)) !== false);
    const pdf = new TextDecoder('latin1').decode(readFile(file));
    assert.deepEqual(Object.keys(figures._fonts), ['Roboto', 'Roboto-Bold', 'Roboto-Italic', 'Roboto-BoldItalic', 'LatinModern']);
    for(const font of ['Roboto-Regular', 'Roboto-Bold', 'Roboto-Italic', 'Roboto-BoldItalic', 'Times-Italic', 'LatinModern']) {
      assert.ok(pdf.includes(font), 'Missing PDF font ' + font);
    }
    const regular = figures._fonts.Roboto;
    await figures._registerFonts();
    assert.equal(figures._fonts.Roboto, regular);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000, workspace_directory: {} });

tests.add('Figure handles update the rendered axes and standalone SVG exports embed their fonts', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  try {
    const graph = plot({ x: [0, 1], y: [0, 1] });
    assert.equal(graph.fid, id);
    assert.equal(getFigure(id).plot, graph);
    assert.equal(getPlot(id), graph);
    assert.equal(await graph.ready, true);
    await title('LatinModern');
    await graph.xlabel('Sample index');
    await ylabel('Measured voltage');
    const file = pathJoin(directory, 'standalone.svg');
    await saveFigure(id, file);
    const svg = readFile(file, 'utf8');
    assert.ok(svg.includes('@font-face{font-family:Roboto;'));
    assert.ok(svg.includes('data:font/woff2;base64,'));
    assert.ok(svg.includes('>LatinModern</text>'));
    assert.ok(svg.includes('>Sample index</text>'));
    assert.ok(svg.includes('>Measured voltage</text>'));
    const without_bundle = '<svg><text font-family="serif">ok</text></svg>';
    assert.equal(await figures._embedSvgFonts(without_bundle), without_bundle);

    const snapshot = pathJoin(directory, 'snapshot.html');
    await saveFigure(id, snapshot);
    const page = readFile(snapshot, 'utf8');
    const image = page.match(/<img id="figure" src="(data:image\/svg\+xml[^"\r\n]+)"/)?.[1];
    assert.ok(image, 'The static HTML export includes its rendered SVG image.');
    const rendered = decodeURIComponent(image.slice(image.indexOf(',') + 1));
    assert.ok(rendered.includes('>Measured voltage</text>'));

    for(const [extension, usesCdn] of [['i.html', true], ['io.html', false]]) {
      const target = pathJoin(directory, 'interactive.' + extension);
      await saveFigure(id, target);
      const html = readFile(target, 'utf8');
      assert.equal(/<script src="https:\/\/cdn\.plot\.ly\/plotly-[^"]+\.js"/.test(html), usesCdn);
      assert.equal(/plotly\.js v\d+/i.test(html), !usesCdn);
      assert.ok(html.includes("Plotly.newPlot('plot-cont', figure);"));
      const data = JSON.parse(html.match(/^\s*var figure = (.*);\s*$/m)?.[1] || 'null');
      assert.deepEqual(data?.data[0].y, [0, 1]);
      assert.equal(data?.layout.yaxis.title.text, 'Measured voltage');
    }
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000, workspace_directory: {} });

tests.add('Figure commands and plot handles configure and export the same rendered 3D plot', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure(71);
  assert.equal(id, 71);
  try {
    const trace = name => ({ name, type: 'scatter3d', mode: 'markers', x: [0, 1], y: [1, 2], z: [0, 1] });
    const graph = plot([trace('first'), trace('second')]);
    assert.equal(graph.fid, id);
    assert.equal(getPlot(id), graph);
    assert.equal(getFigure(id).plot, graph);
    assert.equal(await graph.ready, true);
    assert.equal(getFigure(9999), false);

    legend('on');
    title('From the active figure');
    xlabel('Active X');
    ylabel('Active Y');
    zlabel('Active Z');
    xlim([-1, 1]);
    ylim([-2, 2]);
    zlim([-3, 3]);
    axis('normal');
    view(0, 0);
    zoom(1.25);
    updatePlot({ y: [2, 3] }, 0);
    const activePrint = pathJoin(directory, 'active');
    await figures.printFigure(activePrint, { type: 'json' });
    const active = JSON.parse(readFile(activePrint + '.json', 'utf8'));
    assert.equal(active.layout.showlegend, true);
    assert.equal(active.layout.title.text, 'From the active figure');
    assert.deepEqual(active.data.map(trace => trace.y), [[2, 3], [1, 2]]);
    assert.deepEqual(active.layout.scene.camera.eye, { x: 3, y: 0, z: 0 });
    assert.deepEqual(active.layout.scene.aspectratio, { x: 1.25, y: 1.25, z: 1.25 });
    for(const [name, label, bounds] of [['xaxis', 'Active X', [-1, 1]], ['yaxis', 'Active Y', [-2, 2]], ['zaxis', 'Active Z', [-3, 3]]]) {
      assert.equal(active.layout.scene[name].title.text, label);
      assert.deepEqual(active.layout.scene[name].range, bounds);
    }

    graph.legend('off');
    graph.title('From the plot handle');
    graph.xlabel('Plot X');
    graph.ylabel('Plot Y');
    graph.zlabel('Plot Z');
    graph.xlim([-2, 2]);
    graph.ylim([-1, 1]);
    graph.zlim([-3, 3]);
    graph.axis('equal');
    graph.view(90, 0);
    graph.zoom(1.5);
    await graph.update({ y: [-1, 1] }, 1);
    const plotPrint = pathJoin(directory, 'handle');
    await graph.print(plotPrint, { type: 'json' });
    const savedPath = pathJoin(directory, 'saved.json');
    await saveFigure(id, savedPath);
    const exported = JSON.parse(readFile(plotPrint + '.json', 'utf8'));
    assert.deepEqual(JSON.parse(readFile(savedPath, 'utf8')), exported);
    assert.equal(exported.layout.showlegend, false);
    assert.equal(exported.layout.title.text, 'From the plot handle');
    assert.deepEqual(exported.data.map(trace => trace.y), [[2, 3], [-1, 1]]);
    const scene = exported.layout.scene;
    assert.approx(scene.camera.eye.x, 0, 1e-12);
    assert.approx(scene.camera.eye.y, 3, 1e-12);
    assert.approx(scene.camera.eye.z, 0, 1e-12);
    assert.deepEqual(scene.aspectratio, { x: 1, y: 0.5, z: 1.5 });
    for(const [name, label, bounds] of [['xaxis', 'Plot X', [-2, 2]], ['yaxis', 'Plot Y', [-1, 1]], ['zaxis', 'Plot Z', [-3, 3]]]) {
      assert.equal(scene[name].title.text, label);
      assert.deepEqual(scene[name].range, bounds);
    }
    graph.remove();
    assert.equal(await graph.update({ y: [9] }, 1), false);
    await close(id);
    assert.equal(getFigure(id), false);
  } finally {
    if(getFigure(id)) await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 45000, workspace_directory: {} });

tests.add('PDF export preserves literal text that matches a font family', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  try {
    await plot({ x: [0, 1], y: [1, 2] }).ready;
    title('LatinModern');
    const file = pathJoin(directory, 'literal.pdf');
    await saveFigure(id, file, [500, 400]);
    const bytes = readFile(file);
    assert.ok(new TextDecoder().decode(bytes.slice(0, 4)) === '%PDF');
    return figures._encodeBase64(bytes);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000, workspace_directory: { async verify(assert, encoded) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const path = require('node:path');
  const standardFontDataUrl = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + path.sep;
  const data = Uint8Array.from(Buffer.from(encoded, 'base64'));
  const loading = pdfjs.getDocument({ data, standardFontDataUrl, disableFontFace: true, isEvalSupported: false });
  try {
    const pdf = await loading.promise;
    const page = await pdf.getPage(1);
    const text = await page.getTextContent();
    assert.ok(text.items.some(item => item.str === 'LatinModern'));
  } finally {
    await loading.destroy();
  }
} } });

tests.add('PDF page dimensions follow the rendered SVG viewport', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  try {
    await plot({ x: [0, 1], y: [0, 1] }).ready;
    const svg = '<svg width="500" height="400"><path d="M0 0L1 1"/></svg>';
    const original = pathJoin(directory, 'original.pdf');
    const resized = pathJoin(directory, 'resized.pdf');
    writeFile(original, await figures._svg2pdf(id, svg));
    writeFile(resized, await figures._svg2pdf(id, svg, [700, 480]));
    const actual = new TextDecoder('latin1').decode(readFile(original));
    const custom = new TextDecoder('latin1').decode(readFile(resized));
    assert.ok(/\/MediaBox\s*\[0 0 500 400\]/.test(actual));
    assert.ok(/\/MediaBox\s*\[0 0 700 480\]/.test(custom));
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000, workspace_directory: {} });

tests.add('PDF export preserves a vector gradient opacity mask', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  const svg = `<svg width="500" height="400"><defs>
      <linearGradient id="opacity"><stop offset="0" stop-color="#1a1a1a"/><stop offset="1" stop-color="#e6e6e6"/></linearGradient>
      <mask id="surface-opacity" x="0" y="0" width="500" height="400" maskUnits="userSpaceOnUse">
        <rect width="500" height="400" fill="url(#opacity)"/>
      </mask></defs>
      <g mask="url(#surface-opacity)"><path d="M0,0H500V400Z" fill="#478aa6"/></g></svg>`;
  try {
    await plot({ x: [0, 1], y: [0, 1] }).ready;
    const file = pathJoin(directory, 'opacity.pdf');
    writeFile(file, await figures._svg2pdf(id, svg));
    const pdf = new TextDecoder('latin1').decode(readFile(file));
    assert.ok(/\/SMask\s*<</.test(pdf), 'the gradient uses a PDF soft mask');
    assert.ok(!/\/Subtype\s*\/Image\b/.test(pdf), 'the masked surface contains no raster image objects');
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000, workspace_directory: {} });

tests.add('updatePlot keeps the requested trace selection', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  try {
    await plot([0, 1, 2, 3].map(value => ({ x: [0], y: [value] }))).ready;
    updatePlot([{ y: [101] }, { y: [303] }], [1, 3]);
    const file = pathJoin(directory, 'updated-traces.json');
    await saveFigure(id, file);
    assert.deepEqual(JSON.parse(readFile(file, 'utf8')).data.map(trace => trace.y), [[0], [101], [2], [303]]);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000, workspace_directory: {} });

/**
 * Starts a real figure print that outlives the Command Window request which launched it.
 * @param {Object} assert Workspace assertions.
 * @param {Function} observe Figure renderer observer.
 * @param {string} directory Isolated output directory.
 * @param {string} key Test state key shared by the two commands.
 */
async function prepareDeferredFigurePrint(assert, observe, directory, key) {
  const { figures } = jsl.inter;
  const id = figure();
  const output = pathJoin(directory, 'deferred-figure');
  const state = { id, output };
  const delivery = new jsl._Promise(resolve => { state.release = resolve; });
  globalThis[key] = state;
  await plot({ x: [0, 1], y: [0, 1] }).ready;
  let captured = false;
  observe(figures.getFigure(id), {
    async toImage(render) {
      const image = await render();
      assert.ok(image.startsWith('data:image/png;base64,'));
      captured = true;
      await delivery;
      return image;
    }
  });
  state.printing = figures.printFigure(output, { size: [320, 240] });
  void state.printing.catch(() => {});
  await assert.waitFor(() => captured, 'The figure has rendered the real print image');
}

/**
 * Releases a real print result during a newer command or after a workspace clear.
 * @param {Object} assert Workspace assertions.
 * @param {string} key Test state key shared by the two commands.
 * @param {boolean} clear Whether to clear workspace resources first.
 */
async function finishDeferredFigurePrint(assert, key, clear) {
  const state = globalThis[key];
  assert.equal(jsl.no_ans, false);
  assert.equal(jsl.ignore_output, false);
  if(clear) jsl.inter.execution.clearWorkspaceResources();
  state.release();
  await state.printing;
  assert.equal(jsl.no_ans, false);
  assert.equal(jsl.ignore_output, false);
  assert.equal(existFile(state.output + '.png'), !clear);
}

for(const [name, clear] of [
  ['a pending figure print cannot suppress output in a newer command', false],
  ['a pending figure print cannot suppress output after workspace clear', true]
]) {
  tests.add(name, async function(assert, fixtures) {
    const fixture = fixtures['figure-renderer-calls'];
    const key = fixture.args[0] + '-printed';
    try {
      await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
        name, fun: prepareDeferredFigurePrint, timeout_ms: 15000, workspace_fixture: fixture,
        workspace_directory: {
          args: [key],
          async verify(assert) {
            await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name, fun: finishDeferredFigurePrint }, assert, key, clear);
          }
        }
      }, assert);
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runCommand(gui_test_app.main,
        'const state = globalThis[' + JSON.stringify(key) + ']; if(state) { state.release(); ' +
        'await jsl.inter.figures.closeFigure(state.id); await Promise.allSettled([state.printing]); ' +
        'delete globalThis[' + JSON.stringify(key) + ']; }', key + '-removed');
    }
  }, { tags: ['gui', 'figures', 'runtime-figure-print'], timeout_ms: 35000, gui_overrides: ['figure-renderer-calls'] });
}


tests.add('figure getters and active/close bookkeeping operate on stored entries', async function(assert) {
  const { figures } = jsl.inter;
  const first = figure(1);
  try {
    const graph = plot({ x: [1, 2], y: [3, 4] });
    await graph.ready;
    const one = figures.getFigure(first);
    const second = figure(2);
    const two = figures.getFigure(second);
    await two.ready;
    assert.equal(figures.getFigureWindow(second), two.win);
    assert.equal(figures.getFigure(9), false);
    assert.equal(figures.getPlot(second), false);
    figure(first);
    assert.equal(figures.gcf(), one);
    assert.equal(figures.getAxes(first), figures.gcp());
    assert.equal(figures.gca().id, graph.id);
    figure(second);
    await two.close();
    assert.equal(Number(figures.active_figure), first);
    assert.equal(figures.getFigure(second), false);
    assert.equal(await two.setSize(300, 200), false);
    assert.equal(await two.focus(), false);
  } finally {
    await figures.close('all');
  }
}, { tags: ['command-window', 'figures', 'retired-figure-handle'], timeout_ms: 30000 });

tests.add('automatically numbered figures preserve explicitly numbered figures for close all', async function(assert) {
  const { figures, windows } = jsl.inter;
  const prior = new Set(Object.keys(windows.open_windows));
  const explicit_id = figure(1);
  const explicit = figures.getFigure(explicit_id);
  try {
    assert.equal(figure(), 2);
    assert.equal(figures.getFigure(explicit_id), explicit);
    await figures.close('all');
    assert.deepEqual(figures.open_figures, {});
    assert.deepEqual(Object.keys(windows.open_windows).sort(), [...prior].sort());
    assert.equal(figure(), 1);
  } finally {
    await figures.close('all');
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000 });

addFigureRendererTest('figure menu actions ignore closed figures and reset safely when no plot exists',
  async function(assert, observe) {
    const { figures, plotter } = jsl.inter;
    const id = 7;
    const handlers = new Map();
    observe.menu(figures, id, ['save-as-menu', 'zoom-menu', 'reset-menu'],
      (name, handler) => handlers.set(name, handler));
    try {
      figure(id);
      const first = figures.getFigure(id);
      await first.ready;
      assert.equal(handlers.size, 3);
      first.dom.getElementById('figure-menu-button').click();
      first.dom.getElementById('reset-menu').click();
      assert.equal(figures.getPlot(id), false);
      assert.equal(plotter.getPendingPlotLayout(first), undefined);

      await figures.closeFigure(id);
      assert.equal(first.context, undefined);
      assert.equal(first.dom, undefined);
      assert.equal(first.win, undefined);

      figure(id);
      await plot({ x: [0, 1], y: [1, 2] }).ready;
      const replacement = figures.getFigure(id);
      const viewer = replacement.context.plot;
      await viewer.relayout({ dragmode: 'pan' });
      await handlers.get('save-as-menu')();
      handlers.get('zoom-menu')();
      handlers.get('reset-menu')();
      assert.equal(plotter.getPendingPlotLayout(replacement), undefined);
      assert.equal(viewer.plot_cont.layout.dragmode, 'pan');

      replacement.dom.getElementById('figure-menu-button').click();
      replacement.dom.getElementById('zoom-menu').click();
      await assert.waitFor(() => viewer.plot_cont.layout.dragmode === 'zoom', 'The replacement figure menu controls its live plot');
    } finally {
      await figures.closeFigure(id);
    }
  }, { tags: ['gui', 'figures', 'runtime-figure-menu'] });

addFigureRendererTest('Closing all figures settles every pending close across workspace clear', async function(assert, observe) {
  const { figures, windows } = jsl.inter;
  const ids = [figure(1), figure(2)];
  let release, pending, closed = false, settled = false;
  const delivery = new jsl._Promise(resolve => { release = resolve; });
  try {
    const current = ids.map(id => figures.getFigure(id));
    await Promise.all(current.map(value => value.ready));
    const wids = current.map(value => value.wid);
    observe.figure(current[0], {
      async close(closeWindow) {
        const result = await closeWindow();
        closed = true;
        await delivery;
        return result;
      }
    });
    const marker = 'gui_figure_close_before_clear';
    globalThis[marker] = true;
    pending = close('all');
    assert.equal(typeof pending.then, 'function');
    jsl._Promise.resolve(pending).then(() => { settled = true; }, () => { settled = true; });
    await assert.waitFor(() => closed, 'the actual figure window closes before its result is delivered');
    assert.equal(settled, false);
    jsl.clear();
    assert.equal(Object.hasOwn(globalThis, marker), false);
    release();
    assert.deepEqual(await pending, [true, true]);
    assert.ok(ids.every(id => figures.getFigure(id) === false));
    assert.ok(wids.every(id => windows.getWindow(id) === false));
  } finally {
    release();
    delete globalThis.gui_figure_close_before_clear;
    await jsl._Promise.allSettled([pending, figures.close('all')]);
  }
});

addDeviceMediaTest(tests, 'figure recording cancels when its window closes during media acquisition',
  async function(assert, media) {
    const { env, figures } = jsl.inter;
    const id = figure();
    let recording, requested, delivered;
    try {
      await plot({ x: [0, 1], y: [1, 2] }).ready;
      const owner = figures.getFigure(id);
      const source = env.getWindowMediaSourceId(owner.wid);
      assert.ok(typeof source === 'string' && source.startsWith('window:'));

      recording = figures.startFigureVideoRecording(id);
      void recording.catch(() => {});
      const constraints = await media.requested(0);
      requested = true;
      assert.equal(constraints.video.mandatory.chromeMediaSourceId, source);
      assert.equal(constraints.audio, false);

      await figures.closeFigure(id);
      figure(id);
      await figures.getFigure(id).ready;
      assert.equal(await recording, false);
      assert.equal(await owner.startVideoRecording(), false);

      media.deliver();
      delivered = true;
      await media.waitForTracks(['ended']);
    } finally {
      if(requested && !delivered) media.deliver();
      await figures.closeFigure(id);
      await jsl._Promise.allSettled([recording]);
    }
  }, { tags: ['figures', 'runtime-figure-media'], gui_requires: ['native-figure-media'] });

addFigureRendererTest('closing all figures waits for the full snapshot before reporting failures',
  async function(assert, observe) {
    const { figures } = jsl.inter;
    const ids = [figure(), figure(), figure()];
    const owners = ids.map(id => figures.getFigure(id));
    const failures = [Error('First figure close failed'), Error('Second figure close failed')];
    let release, closing, settled = false, completed = 0;
    const delivery = new jsl._Promise(resolve => { release = resolve; });
    try {
      await Promise.all(owners.map(owner => owner.ready));
      owners.forEach((owner, index) => observe.figure(owner, {
        async close(close) {
          const value = await close();
          completed++;
          if(index < failures.length) throw failures[index];
          await delivery;
          return value;
        }
      }));
      closing = figures.close('all').then(() => { settled = true; }, error => {
        settled = true;
        return error;
      });
      await assert.waitFor(() => completed === ids.length, 'All three native or browser figure windows have closed');
      assert.equal(settled, false);
      assert.ok(ids.every(id => !figures.getFigure(id)));
      release();
      const failure = await closing;
      assert.ok(failure instanceof AggregateError);
      assert.deepEqual(failure.errors, failures);
    } finally {
      release();
      await Promise.allSettled([closing, ...ids.map(id => figures.closeFigure(id))]);
    }
  });

tests.add('Closing a loading figure cancels queued printing and rejects readiness', async function(assert, directory) {
  const { figures } = jsl.inter;
  const graph = plot({ id: 'telemetry', y: [0] });
  const id = graph.fid;
  const owner = figures.getFigure(id);
  const expected = error => error.message === jsl.inter.lang.string(785);
  const figure_failure = assert.rejects(owner.ready, expected);
  const plot_failure = assert.rejects(graph.ready, expected);
  const wait_for_draw = owner._waitForDrawReady();
  const path = pathJoin(directory, 'cancelled');
  try {
    const printing = figures.printFigure(path);
    updatePlot({ y: [1] }, 0);
    updatePlotById({ id: 'telemetry', y: [2] });
    await figures.closeFigure(id);
    await Promise.all([figure_failure, plot_failure, printing]);
    assert.equal(await wait_for_draw, false);
    assert.equal(existFile(path + '.png'), false);
    assert.equal(figures.getFigure(id), false);
    assert.equal(graph.update({ y: [3] }, 0), false);
    assert.equal(graph.updateById({ id: 'telemetry', y: [4] }), false);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000, workspace_directory: {} });

tests.add('figure window operations cannot reach a replacement window after awaiting readiness', async function(assert) {
  const { figures } = jsl.inter;
  const id = figure();
  const original = figures.getFigure(id);
  try {
    const resizing = original.setSize(300, 200);
    await figures.closeFigure(id);
    figure(id);
    const replacement = figures.getFigure(id);
    await replacement.ready;
    assert.notEqual(replacement, original);
    assert.equal(await resizing, false);
    assert.equal(await original.focus(), false);
    assert.equal(figures.getFigure(id), replacement);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000 });

addFigureRendererTest('focus failures report for a live figure and are ignored after it closes',
  async function(assert, observe) {
    const { figures } = jsl.inter;
    const id = figure();
    const requests = [];
    try {
      const owner = figures.getFigure(id);
      await owner.ready;
      observe.figure(owner, {
        async focus(focus) {
          await focus();
          const message = await new jsl._Promise(resolve => { requests.push(resolve); });
          if(message) throw Error(message);
        }
      });
      figure(id);
      await assert.waitFor(() => requests.length === 1, 'The live figure receives focus');
      requests[0]('Live figure focus delivery failed');
      await assert.waitFor(() => !figures._pending_focus, 'The live focus result settles');
      figure(id);
      await assert.waitFor(() => requests.length === 2, 'The second real focus call completes');
      await figures.closeFigure(id);
      requests[1]('Retired figure focus delivery failed');
      await assert.waitFor(() => !figures._pending_focus, 'The retired focus result settles');
      assert.equal(figures.getFigure(id), false);
    } finally {
      requests.forEach(release => release());
      await figures.closeFigure(id);
    }
  }, { expected_command_errors: [/^Error: (?:Error: )?Live figure focus delivery failed(?:\n|$)/] });

addFigureRendererTest('selecting the same figure shares its pending focus request',
  async function(assert, observe) {
    const { figures } = jsl.inter;
    const ids = [figure(), figure()];
    const requests = [], releases = [];
    try {
      for(const id of ids) {
        const owner = figures.getFigure(id);
        await owner.ready;
        observe.figure(owner, {
          async focus(focus) {
            const result = focus();
            requests.push(id);
            const delivery = new jsl._Promise(resolve => { releases.push(resolve); });
            await result;
            await delivery;
            return result;
          }
        });
      }
      const [first, second] = ids;
      for(let i = 0; i < 128; i++) assert.equal(figure(first), first);
      assert.deepEqual(requests, [first]);
      figure(second);
      figure(first);
      assert.deepEqual(requests, [first, second, first]);
      releases.forEach(release => release());
      await assert.waitFor(() => !figures._pending_focus, 'The focus requests have settled');
      figure(first);
      assert.deepEqual(requests, [first, second, first, first]);
    } finally {
      releases.forEach(release => release());
      await Promise.allSettled(ids.map(id => figures.closeFigure(id)));
    }
  });

addFigureRendererTest('an awaited figure operation settles quietly if the figure closes after dispatch', async function(assert, observe, directory) {
  const { figures, windows } = jsl.inter;
  const id = figure();
  const owner = figures.getFigure(id);
  let release, resized, applied = false;
  const delivery = new jsl._Promise(resolve => { release = resolve; });
  try {
    await owner.ready;
    observe.window(windows, owner.wid, {
      async setSize(resize) {
        await resize();
        applied = true;
        await delivery;
        throw Error('Retired figure resize delivery failed');
      }
    });
    resized = owner.setSize(540, 420);
    void resized.catch(() => {});
    await assert.waitFor(() => applied, 'The actual figure window finishes resizing');
    await figures.closeFigure(id);
    assert.equal(figures.getFigure(id), false);
    release();
    assert.equal(await resized, false);
  } finally {
    release();
    await figures.closeFigure(id);
    await Promise.allSettled([resized]);
  }
});

tests.add('closing a figure settles queued window operations and animation setup quietly', async function(assert) {
  const { figures, gui } = jsl.inter;
  const id = figure();
  try {
    plot({ x: [0, 1], y: [1, 2] });
    const owner = figures.getFigure(id);
    const pending = Promise.all([owner.setSize(300, 200), gui.animationControls(id, { time: [0, 1] })]);
    await figures.closeFigure(id);
    assert.deepEqual(await pending, [false, false]);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000 });

tests.add('animation controls requested for a loading plot cannot attach to its replacement', async function(assert) {
  const { figures, gui } = jsl.inter;
  const id = figure();
  try {
    const initial = plot({ x: [0, 1], y: [1, 2] });
    const controls = gui.animationControls(id, { time: [0, 1] });
    const replacement = plot({ x: [0, 1], y: [3, 4] });
    assert.notEqual(replacement.id, initial.id);
    assert.equal(await controls, false);
    await replacement.ready;
    assert.equal(figures.getFigure(id)._animation_controls, undefined);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000 });

addFigureRendererTest('closing a figure settles all worker draw acknowledgements without a browser frame', async function(assert, observe, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  const owner = figures.getFigure(id);
  const frames = [], canceled = [];
  let delay = false;
  try {
    await owner.ready;
    observe.context(owner, {
      requestAnimationFrame(request, callback) {
        if(!delay) return request();
        const frame = { callback };
        frame.id = request(time => { frame.time = time; });
        frames.push(frame);
        return frame.id;
      },
      cancelAnimationFrame(cancel, frame_id) {
        canceled.push(frame_id);
        return cancel();
      }
    });
    assert.equal(await owner._waitForFrame(), true);
    delay = true;
    const stalled = owner._waitForFrame();
    assert.equal(await stalled, false);
    assert.equal(owner._pendingFrame(), undefined);
    assert.deepEqual(canceled, [frames[0].id]);

    const next = owner._waitForFrame();
    assert.equal(owner._waitForFrame(), next);
    assert.equal(frames.length, 2);
    await figures.closeFigure(id);
    assert.deepEqual(await Promise.all([next, next]), [false, false]);
    assert.deepEqual(canceled, frames.map(frame => frame.id));
    frames[0].callback(frames[0].time);
    assert.equal(await owner._waitForFrame(), false);
  } finally {
    await figures.closeFigure(id);
  }
});

addFigureRendererTest('Replacing and failing plots settle readiness without late updates from removed plots', async function(assert, observe, directory) {
  const { figures, gui, lang } = jsl.inter;
  const id = figure();
  let release_old, release_current, old_ready, failed_draw, printing;
  const old_delivery = new jsl._Promise(resolve => { release_old = resolve; });
  const current_delivery = new jsl._Promise(resolve => { release_current = resolve; });
  try {
    await plot({ x: [0, 1], y: [0, 1] }).ready;
    const owner = figures.getFigure(id);
    await gui.animationControls(id, { time: [0, 1] });
    assert.ok(owner._animation_controls);
    let draws = 0, relayouts = 0;
    observe(owner, {
      async newPlot(render) {
        const rendered = await render();
        if(++draws === 1) {
          await old_delivery;
          return rendered;
        }
        await current_delivery;
        throw Error('Replacement plot render delivery failed');
      },
      relayout(render) {
        relayouts++;
        return render();
      }
    });
    const first = plot({ x: [0, 1], y: [2, 3] });
    old_ready = assert.rejects(first.ready, lang.string(786));
    void old_ready.catch(() => {});
    await assert.waitFor(() => draws === 1, 'The original renderer completes its real draw');
    assert.equal(owner._animation_controls, undefined);
    const target = pathJoin(directory, 'retired-print');
    printing = figures.printFigure(target);
    failed_draw = assert.rejects(owner._waitForDrawReady(), /Replacement plot render delivery failed/);
    void failed_draw.catch(() => {});

    const replacement = plot({ x: [0, 1], y: [5, 8] });
    await assert.waitFor(() => draws === 2, 'The replacement renderer draws independently');
    release_old();
    release_current();
    await Promise.all([old_ready, printing, failed_draw]);
    await assert.rejects(replacement.ready, /Replacement plot render delivery failed/);
    assert.equal(existFile(target + '.png'), false);
    assert.equal(relayouts, 0);
    assert.equal(first.plot_ready, false);
    assert.equal(first.update({ y: [0, 0] }), false);
    assert.equal(first.updateById({ id: 'stale' }), false);
  } finally {
    release_old();
    release_current();
    await figures.closeFigure(id);
    await Promise.allSettled([old_ready, failed_draw, printing]);
  }
}, { expected_command_errors: [/^Error: (?:Error: )?Replacement plot render delivery failed(?:\n|$)/] });

tests.add('Replacing a plot retires playback and renders while its old restyle result is held', async function(assert, fixtures) {
  const command = PRDC_JSLAB_GUI_TESTER;
  const title = 'JSLAB figure restyle test';
  try {
    const wid = await command.runWorkspaceTest({
      name: 'Start playback on the real plot', return_value: true,
      fun: async function(assert, title) {
        const graph = plot({ id: 'body', x: [0, 1], y: [0, 1] });
        const state = globalThis.gui_figure_restyle = { graph };
        const owner = getFigure(graph.fid);
        const first_frame = [];
        state.controls = await animationControls(graph.fid, {
          time: [0, 1],
          onFrame() { first_frame.push(owner.context.plot.plot_cont?.data?.[0]?.id); }
        });
        await assert.waitFor(() => first_frame.length, 'the first playback callback runs');
        assert.equal(first_frame[0], 'body');
        owner.dom.title = title;
        await owner.win.setTitle(title);
        return owner.wid;
      }
    }, assert, title);
    await command.withManagedWindow(wid, title, async surface => {
      const gate = await fixtures['figure-restyle-gate'](surface, true);
      try {
        await command.runWorkspaceTest({
          name: 'Apply a restyle to the original plot',
          fun: function() { globalThis.gui_figure_restyle.graph.updateById({ id: 'body', y: [1, 2] }); }
        }, assert);
        await assert.waitFor(async () => (await gate.status()).drewLate, 'the real Plotly restyle completes and waits for delivery');
        await command.runWorkspaceTest({
          name: 'Replace the plot in the same figure',
          fun: async function(assert) {
            const { graph, controls } = globalThis.gui_figure_restyle;
            const replacement = plot({ id: 'body', x: [0, 1], y: [10, 20] }, { fid: graph.fid });
            await replacement.ready;
            assert.equal(replacement.fid, graph.fid);
            assert.equal(controls._disposed, true);
            assert.equal(getFigure(graph.fid)._animation_controls, undefined);
            replacement.updateById({ id: 'body', y: [30, 40] });
          }
        }, assert);
        await surface.waitFor(() => plot.plot_cont.data[0].y[1] === 40, 'the replacement renders before the retired result arrives');
        await gate.release();
        await assert.waitFor(async () => (await gate.status()).delivered, 'the retired restyle returns its error');
        assert.equal((await gate.status()).clean, true);
        assert.equal(await surface.evaluate(() => plot.plot_cont.data[0].y[1]), 40);
      } finally {
        await gate.restore();
      }
    });
  } finally {
    await command.runWorkspaceTest({
      name: 'Close the figure restyle fixture',
      fun: async function() {
        const state = globalThis.gui_figure_restyle;
        if(state) await close(state.graph.fid);
        delete globalThis.gui_figure_restyle;
      }
    }, assert);
  }
}, { tags: ['gui', 'figures', 'runtime-figure-renderer'], gui_overrides: ['figure-restyle-gate'], timeout_ms: 50000 });

addFigureRendererTest('A failed initial layout clears plot readiness and gates subsequent layout updates',
  async function(assert, observe, directory) {
    const { figures, plotter } = jsl.inter;
    const id = figure();
    const owner = figures.getFigure(id);
    try {
      await owner.ready;
      let layouts = 0;
      observe(owner, {
        async relayout(render) {
          await render();
          if(++layouts === 1) throw Error('Initial layout delivery failed');
        }
      });
      const graph = plot({ x: [0, 1], y: [1, 2] });
      const output = pathJoin(directory, 'unready-figure');
      await assert.rejects(graph.ready, /Initial layout delivery failed/);
      await assert.rejects(figures.printFigure(output), /Initial layout delivery failed/);
      assert.equal(graph.plot_ready, false);
      graph.xlabel('x');
      assert.equal(plotter.getPendingPlotLayout(owner), undefined);
      assert.equal(layouts, 1);
      assert.equal(existFile(output + '.png'), false);

      const replacement = plot({ x: [0, 1], y: [5, 8] });
      assert.equal(await replacement.ready, true);
      const recovered = pathJoin(directory, 'recovered-figure.json');
      await saveFigure(id, recovered);
      assert.deepEqual(JSON.parse(readFile(recovered, 'utf8')).data[0].y, [5, 8]);
    } finally {
      await figures.closeFigure(id);
    }
  }, { expected_command_errors: [/^Error: (?:Error: )?Initial layout delivery failed(?:\n|$)/] });

tests.add('Loading JSON into a live plot targets its figure and disposes playback', async function(assert, directory) {
  const { figures, gui } = jsl.inter;
  const id = figure();
  try {
    const graph = plot({ x: [0, 1], y: [1, 2] });
    await graph.ready;
    const owner = figures.getFigure(id);
    await gui.animationControls(id, { time: [0, 1] });
    assert.ok(owner._animation_controls);
    const file = pathJoin(directory, 'reloaded.json');
    const loading = graph.fromJSON({ data: [{ x: [1], y: [2] }], layout: { title: { text: 'Reloaded' } } });
    await jsl._Promise.all([loading, saveFigure(id, file)]);
    assert.equal(owner._animation_controls, undefined);
    const reloaded = JSON.parse(readFile(file, 'utf8'));
    assert.deepEqual(reloaded.data[0].y, [2]);
    assert.equal(reloaded.layout.title.text, 'Reloaded');
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000, workspace_directory: {} });

tests.add('JSON reload replaces a stalled first plot draw and owns readiness', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  try {
    const graph = plot({ x: [0], y: [0] });
    assert.equal(graph.plot_ready, false);
    const data = { data: [{ x: [1, 2], y: [7, 9] }], layout: {} };
    graph.fromJSON(data);
    assert.equal(await graph.ready, true);
    const file = pathJoin(directory, 'early-reload.json');
    await saveFigure(id, file);
    assert.deepEqual(JSON.parse(readFile(file, 'utf8')).data[0].y, [7, 9]);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000, workspace_directory: {} });

addFigureRendererTest('creating a JSON plot reports replacement setup failures to the caller',
  async function(assert, observe, directory) {
    const { figures } = jsl.inter;
    const id = figure();
    let fail = true;
    try {
      const graph = plot({ x: [0, 1], y: [1, 2] });
      await graph.ready;
      observe.figure(graph, {
        remove(remove) {
          const result = remove();
          if(fail) throw Error('Figure cleanup delivery failed');
          return result;
        }
      });
      const input = pathJoin(directory, 'import.json');
      writeFile(input, JSON.stringify({ data: [{ x: [0, 1], y: [5, 8] }] }));
      await assert.rejects(figures.loadJsonFigure(id, input), /Figure cleanup delivery failed/);
      assert.equal(figures.getFigure(id).plot, graph);

      fail = false;
      assert.equal(await figures.loadJsonFigure(id, input), id);
      await figures.getFigure(id).plot.ready;
      const output = pathJoin(directory, 'recovered-import.json');
      await saveFigure(id, output);
      assert.deepEqual(JSON.parse(readFile(output, 'utf8')).data[0].y, [5, 8]);
    } finally {
      fail = false;
      await figures.closeFigure(id);
    }
  });

tests.add('Figure export waits for the latest queued layout', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  try {
    const graph = plot({ id: 'export', x: [1, 2], y: [3, 4] });
    await graph.ready;
    graph.updateById({ id: 'export', y: [5, 8] });
    title('initial');
    title('latest');
    const file = pathJoin(directory, 'latest.json');
    await saveFigure(id, file);
    const exported = JSON.parse(readFile(file, 'utf8'));
    assert.equal(exported.layout.title.text, 'latest');
    assert.deepEqual(exported.data[0].y, [5, 8]);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'figures'], timeout_ms: 30000, workspace_directory: {} });

/**
 * Retires a real renderer image when its plot or window is replaced.
 * @param {Object} assert Workspace assertions.
 * @param {Function} observe Observes calls to the real figure renderer.
 * @param {string} directory Isolated output directory.
 * @param {boolean} replace Whether to replace the plot in the existing window.
 */
async function exerciseRetiredFigureImage(assert, observe, directory, replace) {
  const { figures } = jsl.inter;
  const id = figure();
  let release, exporting;
  const delivery = new jsl._Promise(resolve => { release = resolve; });
  try {
    await plot({ x: [0, 1], y: [1, 2] }).ready;
    const owner = figures.getFigure(id);
    let close_notifications = 0;
    getWindow(owner.wid).onClosed = () => { close_notifications++; };
    let image_ready = false, delivered = false;
    observe(owner, {
      async toImage(render) {
        const png = await render();
        assert.ok(png.startsWith('data:image/png;base64,'));
        image_ready = true;
        await delivery;
        delivered = true;
        return png;
      }
    });
    const stale = pathJoin(directory, 'stale.png');
    exporting = saveFigure(id, stale, [320, 240]);
    await assert.waitFor(() => image_ready, 'The real figure renderer produces a PNG');
    if(!replace) {
      await figures.closeFigure(id);
      assert.equal(close_notifications, 1);
      assert.equal(figures.getFigure(id), false);
      figure(id);
    }
    const replacement = plot({ x: [0, 1], y: [5, 8] });
    await exporting;
    release();
    await assert.waitFor(() => delivered, 'The late PNG reaches the retired export');
    assert.equal(existFile(stale), false);
    await replacement.ready;
    const exported = pathJoin(directory, 'replacement.json');
    await saveFigure(id, exported);
    assert.deepEqual(JSON.parse(readFile(exported, 'utf8')).data[0].y, [5, 8]);
    if(!replace) {
      const image = pathJoin(directory, 'replacement.png');
      await saveFigure(id, image, [320, 240]);
      assert.deepEqual(Array.from(readFile(image).slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
    }
  } finally {
    release();
    await figures.closeFigure(id);
    await Promise.allSettled([exporting]);
  }
}

addFigureRendererTest('replacing a plot discards the image produced by its previous renderer',
  exerciseRetiredFigureImage, { args: [true] });
addFigureRendererTest('closing a figure releases its pending image export',
  exerciseRetiredFigureImage, { args: [false] });

/**
 * Retires a real browser file picker result and verifies the next save succeeds.
 * @param {Object} assert Workspace assertions.
 * @param {string} name Fixture channel and handle name.
 * @param {boolean} replace Whether to replace the plot in the existing window.
 */
async function exerciseRetiredFigurePicker(assert, name, replace) {
  const { figures } = jsl.inter;
  const id = figure();
  const channel = new BroadcastChannel(name);
  let state, choosing;
  channel.onmessage = event => { state = event.data; };
  try {
    await plot({ x: [0, 1], y: [1, 2] }).ready;
    choosing = figures.saveFigureDialog(id);
    await assert.waitFor(() => state === 'requested', 'The real figure save flow reaches the browser picker');
    if(!replace) {
      await figures.closeFigure(id);
      figure(id);
    }
    const replacement = plot({ x: [0, 1], y: [5, 8] });
    await choosing;
    channel.postMessage('release');
    await assert.waitFor(() => state === 'released', 'The browser supplies the real file handle after retirement');
    const root = await navigator.storage.getDirectory();
    const file = await root.getFileHandle(name);
    assert.equal((await file.getFile()).size, 0);
    await replacement.ready;
    await figures.saveFigureDialog(id);
    const saved = JSON.parse(await (await file.getFile()).text());
    assert.deepEqual(saved.data[0].y, [5, 8]);
  } finally {
    channel.postMessage('release');
    channel.close();
    await figures.closeFigure(id);
    await Promise.allSettled([choosing]);
  }
}

for(const [name, replace] of [
  ['replacing a plot discards its pending browser save picker result', true],
  ['closing a figure discards its pending browser save picker result', false]
]) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun: exerciseRetiredFigurePicker, timeout_ms: 25000
  }, assert, fixtures['figure-save-picker'], replace), {
    tags: ['gui', 'figures', 'runtime-figure-save-picker'], timeout_ms: 35000,
    gui_requires: ['browser-figure-save-picker'], gui_overrides: ['figure-save-picker']
  });
}

/**
 * Exercises close and failure paths while a real PDF export is ready to finalize.
 * @param {Object} assert Workspace assertions.
 * @param {Function} observe Receives the real PDFKit stream before finalization.
 * @param {string} directory Isolated output directory.
 * @param {boolean} fail Whether the live stream should fail.
 */
async function exerciseFigurePdfStream(assert, observe, directory, fail) {
  const { figures } = jsl.inter;
  const id = figure();
  const target = pathJoin(directory, 'incomplete.pdf');
  let stream, exporting;
  try {
    await plot({ x: [0, 1], y: [0, 1] }).ready;
    observe(document => { stream = document; });
    exporting = saveFigure(id, target, [320, 240]);
    const result = fail ? assert.rejects(exporting, /Figure PDF stream failed/) : exporting;
    void result.catch(() => {});
    await assert.waitFor(() => stream, 'The real PDFKit document reaches finalization');
    assert.equal(stream.destroyed, false);
    if(fail) {
      stream.destroy(Error('Figure PDF stream failed'));
    } else {
      await figures.closeFigure(id);
    }
    await result;
    await assert.waitFor(() => stream.closed, 'The real PDFKit stream closes');
    assert.equal(existFile(target), false);

    if(!fail) {
      figure(id);
      await plot({ x: [0, 1], y: [2, 3] }).ready;
    }
    const replacement = pathJoin(directory, 'complete.pdf');
    await saveFigure(id, replacement, [320, 240]);
    assert.equal(new TextDecoder().decode(readFile(replacement).slice(0, 5)), '%PDF-');
  } finally {
    stream?.destroy();
    await figures.closeFigure(id);
    await Promise.allSettled([exporting]);
  }
}

for(const [name, fail] of [
  ['closing a figure destroys the native PDF stream while conversion is pending', false],
  ['a live PDF stream failure rejects the figure export', true]
]) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name, fun: exerciseFigurePdfStream, timeout_ms: 25000, workspace_directory: { args: [fail] },
    workspace_fixture: fixtures['figure-pdf-stream']
  }, assert), {
    tags: ['gui', 'figures', 'runtime-figure-pdf-stream'], timeout_ms: 35000,
    gui_requires: ['native-figure-pdf-stream'], gui_overrides: ['figure-pdf-stream']
  });
}

/**
 * Closes a figure while the browser holds a real writable file stream.
 * @param {Object} assert Workspace assertions.
 * @param {string} name Picker channel and output filename.
 * @param {boolean} fail Whether stream delivery rejects after the figure closes.
 */
async function exerciseFigureSaveStream(assert, name, fail) {
  const { figures } = jsl.inter;
  const id = figure();
  const channel = new BroadcastChannel(name);
  const events = [];
  channel.onmessage = event => events.push(event.data);
  let saving;
  try {
    await plot({ x: [0, 1], y: [1, 2] }).ready;
    saving = figures.saveFigureDialog(id);
    await assert.waitFor(() => events.includes('opened'), 'The browser opens a real writable stream');
    await figures.closeFigure(id);
    await saving;
    channel.postMessage(fail ? 'fail' : 'release');
    await assert.waitFor(() => events.includes(fail ? 'failed' : 'aborted'),
      'The browser releases the retired file stream');
    const root = await navigator.storage.getDirectory();
    const file = await root.getFileHandle(name);
    assert.equal((await file.getFile()).size, 0);
    assert.equal(existFile('/workspace/' + name), false);
    assert.equal(events.includes('download'), false);

    figure(id);
    await plot({ x: [0, 1], y: [5, 8] }).ready;
    await figures.saveFigureDialog(id);
    const saved = JSON.parse(await (await file.getFile()).text());
    assert.deepEqual(saved.data[0].y, [5, 8]);
    assert.equal(events.includes('download'), false);
  } finally {
    channel.postMessage('release');
    channel.close();
    await figures.closeFigure(id);
    await Promise.allSettled([saving]);
  }
}

for(const [name, fail] of [
  ['closing a figure aborts a browser writable stream delivered late', false],
  ['closing a figure ignores a late browser stream error without a fallback download', true]
]) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun: exerciseFigureSaveStream, timeout_ms: 25000
  }, assert, fixtures['figure-save-stream'], fail), {
    tags: ['gui', 'figures', 'runtime-figure-save-stream'], timeout_ms: 35000,
    gui_requires: ['browser-figure-save-picker'], gui_overrides: ['figure-save-stream']
  });
}

for(const [name, canceled] of [
  ['Browser figure save aborts a failed local write before downloading the same data', false],
  ['Closing a figure aborts a pending local write without downloading the retired save', true]
]) {
  tests.add(name, async (assert, fixtures) => {
    const fixture = fixtures['figure-save-write'];
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name,
      timeout_ms: 25000,
      fun: async function(assert, filename, canceled) {
        const { figures } = jsl.inter;
        const id = figure();
        const channel = new BroadcastChannel(filename);
        const events = [];
        channel.onmessage = event => events.push(event.data);
        let saving;
        try {
          await plot({ x: [0, 1], y: [4, 9] }).ready;
          saving = figures.saveFigureDialog(id);
          await assert.waitFor(() => events.includes('writing'), 'the real file writer receives figure data');
          if(canceled) {
            await figures.closeFigure(id);
            await saving;
            await assert.waitFor(() => events.includes('aborted'), 'the stream aborts while its write is pending');
            channel.postMessage('release');
            await assert.waitFor(() => events.includes('write-settled'), 'the retired write finishes');
            assert.deepEqual(events, ['writing', 'aborted', 'write-settled']);
          } else {
            channel.postMessage('fail');
            await saving;
            await assert.waitFor(() => events.includes('download'), 'the browser offers the figure as a download');
            assert.deepEqual(events, ['writing', 'write-settled', 'aborted', 'download']);
          }
          const root = await navigator.storage.getDirectory();
          const handle = await root.getFileHandle(filename);
          assert.equal((await handle.getFile()).size, 0);
        } finally {
          channel.postMessage('release');
          channel.close();
          await figures.closeFigure(id);
          await Promise.allSettled([saving]);
        }
      }
    }, assert, fixture.name, canceled);
    if(canceled) assert.deepEqual(await fixture.downloads(), []);
    else assert.deepEqual(JSON.parse(await fixture.readDownload(assert)).data[0].y, [4, 9]);
  }, { tags: ['gui', 'figures', 'runtime-figure-save-stream'], timeout_ms: 45000,
    gui_requires: ['browser-figure-save-picker'], gui_overrides: ['figure-save-write'] });
}

addFigureRendererTest('reloading a plot retires an export before the replacement renderer is ready',
  async function(assert, observe, directory) {
    const { figures } = jsl.inter;
    const id = figure();
    let release_image, release_reload, exporting, reloading;
    const image_delivery = new jsl._Promise(resolve => { release_image = resolve; });
    const reload_delivery = new jsl._Promise(resolve => { release_reload = resolve; });
    try {
      const graph = plot({ x: [0, 1], y: [1, 2] });
      await graph.ready;
      let image_ready = false, reload_ready = false, reload_settled = false, image_delivered = false;
      observe(figures.getFigure(id), {
        async toImage(render) {
          const svg = await render();
          assert.ok(svg.startsWith('data:image/svg+xml,'));
          image_ready = true;
          await image_delivery;
          image_delivered = true;
          return svg;
        },
        async fromJSON(render) {
          const result = await render();
          reload_ready = true;
          await reload_delivery;
          return result;
        }
      });
      const stale = pathJoin(directory, 'stale.svg');
      exporting = saveFigure(id, stale);
      await assert.waitFor(() => image_ready, 'The original figure has produced a real SVG');
      reloading = graph.fromJSON({ data: [{ x: [0, 1], y: [5, 8] }], layout: { title: { text: 'Reloaded' } } });
      void reloading.then(() => { reload_settled = true; }, () => { reload_settled = true; });
      await exporting;
      await assert.waitFor(() => reload_ready, 'The replacement renderer has drawn the imported JSON');
      assert.equal(reload_settled, false);
      release_image();
      await assert.waitFor(() => image_delivered, 'The old SVG reaches the retired export');
      assert.equal(existFile(stale), false);
      release_reload();
      await reloading;
      const replacement = pathJoin(directory, 'replacement.json');
      await saveFigure(id, replacement);
      const saved = JSON.parse(readFile(replacement, 'utf8'));
      assert.equal(saved.layout.title.text, 'Reloaded');
      assert.deepEqual(saved.data[0].y, [5, 8]);
    } finally {
      release_image();
      release_reload();
      await Promise.allSettled([exporting, reloading]);
      await figures.closeFigure(id);
    }
  });

tests.add('Figure import opens an actual JSON file in a new or existing figure', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  const imported = [];
  try {
    await figures.getFigure(id).ready;
    const source = pathJoin(directory, 'source-figure.json');
    writeFile(source, JSON.stringify({ data: [{ x: [0, 1], y: [7, 9] }], layout: { title: { text: 'Loaded file' } } }));
    assert.equal(await figures.loadJsonFigure(id, source), id);
    const new_id = await figures.loadJsonFigure(undefined, source);
    assert.ok(new_id !== id);
    imported.push(new_id);
    for(const target of [id, new_id]) {
      await figures.getFigure(target).plot.ready;
      const saved = pathJoin(directory, 'loaded-' + target + '.json');
      await saveFigure(target, saved);
      const data = JSON.parse(readFile(saved, 'utf8'));
      assert.equal(data.layout.title.text, 'Loaded file');
      assert.deepEqual(data.data[0].y, [7, 9]);
    }
  } finally {
    await Promise.allSettled([id, ...imported].map(target => figures.closeFigure(target)));
  }
}, { tags: ['command-window', 'figures', 'runtime-figure-open-picker'], workspace_directory: {} });

/**
 * Retires real browser open picker requests and imports the next selection.
 * @param {Object} assert Workspace assertions.
 * @param {string} name Picker channel and imported filename.
 * @param {boolean} close Whether to close the figure or clear workspace resources.
 */
async function exerciseFigureOpenPicker(assert, name, close) {
  const { execution, figures, windows } = jsl.inter;
  const id = figure();
  const owner = figures.getFigure(id);
  const channel = new BroadcastChannel(name);
  const requests = [], delivered = [], imports = [];
  let pending = [];
  channel.onmessage = ({ data }) => {
    if(data.state === 'requested') requests.push(data.index);
    if(data.state === 'delivered') delivered.push(data.failed);
  };
  try {
    await owner.ready;
    const signal = windows.getWindow(owner.wid)._closedSignal();
    pending = [figures.loadJsonFigure(close ? id : undefined), figures.loadJsonFigure(id)];
    await assert.waitFor(() => requests.length === 2, 'The browser has received both figure picker requests');
    if(close) await figures.closeFigure(id);
    else execution.clearWorkspaceResources();
    assert.deepEqual(await Promise.all(pending), [false, false]);
    assert.equal(signal.aborted, close);
    assert.equal(figures.getFigure(id), close ? false : owner);
    channel.postMessage('release');
    await assert.waitFor(() => delivered.length === 2, 'Both retired picker results are delivered');
    assert.deepEqual(delivered.sort(), [false, true]);
    assert.equal(existFile('/workspace/' + name), false);

    if(close) figure(id);
    assert.equal(await figures.loadJsonFigure(id), id);
    const new_id = await figures.loadJsonFigure();
    assert.ok(new_id !== id);
    imports.push(new_id);
    for(const target of [id, new_id]) {
      const figure = figures.getFigure(target);
      await figure.plot.ready;
      const saved = JSON.parse(figure.context.plot.toJSON());
      assert.equal(saved.layout.title.text, 'Imported figure');
      assert.deepEqual(saved.data[0].y, [5, 8]);
    }
  } finally {
    channel.postMessage('release');
    channel.close();
    await Promise.allSettled([id, ...imports].map(target => figures.closeFigure(target)));
    await Promise.allSettled(pending);
    const path = '/workspace/' + name;
    if(existFile(path)) deleteFile(path);
  }
}

for(const [name, close] of [
  ['closing a figure retires its pending import picker requests', true],
  ['workspace clear retires figure import pickers with and without a target window', false]
]) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun: exerciseFigureOpenPicker, timeout_ms: 25000
  }, assert, fixtures['figure-open-picker'], close), {
    tags: ['gui', 'figures', 'runtime-figure-open-picker'], timeout_ms: 35000,
    gui_requires: ['browser-figure-open-picker'], gui_overrides: ['figure-open-picker']
  });
}

exports.MODULE_TESTS = tests;
