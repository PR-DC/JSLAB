/**
 * @file JSLAB plotly plotter tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

/**
 * Registers a layout test that renders in a real figure.
 * @param {string} name Scenario name.
 * @param {Function} fun Workspace scenario.
 * @param {...*} args Scenario arguments.
 */
function addPlotLayoutTest(name, fun, ...args) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name, fun, timeout_ms: 30000, workspace_directory: { args },
    workspace_fixture: fixtures['figure-renderer-calls']
  }, assert), { tags: ['gui', 'plotter', 'runtime-plotter-layout'], timeout_ms: 40000,
    gui_overrides: ['figure-renderer-calls'] });
}

tests.add('plot reports a missing figure id in the workspace', async function(assert) {
  const { plotter } = jsl.inter;
  await assert.rejects(plotter.plot(92929), /@plotter\/plot:/);
}, { tags: ['command-window', 'plotter'], timeout_ms: 30000 });

tests.add('automatic trace colors repeat the configured palette and preserve explicit colors', async function(assert, directory) {
  const { figures, color } = jsl.inter;
  const palette = color.colororder.slice();
  const id = figure();
  try {
    const traces = Array.from({ length: palette.length + 2 }, (_, index) => ({
      x: [0, 1], y: [index, index + 1], ...(index === 1 ? { line: { color: '#FFFFFF' } } : {})
    }));
    await plot(traces).ready;
    const file = pathJoin(directory, 'palette.json');
    await saveFigure(id, file);
    const colors = JSON.parse(readFile(file, 'utf8')).data.map(trace => trace.line.color);
    const expected = traces.map((_trace, index) => index === 1 ? '#FFFFFF' : palette[(index > 1 ? index - 1 : index) % palette.length]);
    assert.deepEqual(colors, expected);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'plotter'], timeout_ms: 30000, workspace_directory: {} });

tests.add('_is3DFigure detects 3D traces or scene layout keys', async function(assert) {
  const { plotter, figures } = jsl.inter;
  const id = figure();
  try {
    await plot({ type: 'scatter', x: [0, 1], y: [1, 2] }).ready;
    assert.equal(figures.getFigure(id).layout_3d, false);
    await plot({ type: 'surface', z: [[0, 1], [1, 2]] }).ready;
    assert.equal(figures.getFigure(id).layout_3d, true);
    assert.equal(plotter._is3DFigure({ data: [{ type: 'scatter' }], layout: { scene: {} } }), true);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'plotter'], timeout_ms: 30000 });

addPlotLayoutTest('updatePlotLayout waits for font-aware relayout before resizing', async function(assert, observe, directory) {
  const { figures, plotter } = jsl.inter;
  const id = figure();
  let release, pending;
  const delivery = new jsl._Promise(resolve => { release = resolve; });
  try {
    const graph = plot([{ x: [0, 1], y: [0, 1], name: 'First' }, { x: [0, 1], y: [1, 0], name: 'Second' }]);
    await graph.ready;
    const owner = figures.getFigure(id);
    const viewer = owner.context.plot;
    let applied;
    const calls = [];
    observe(owner, {
      async relayout(render, layout) {
        calls.push('relayout started');
        const result = await render();
        applied = layout;
        await delivery;
        calls.push('relayout completed');
        return result;
      },
      resize(render) {
        calls.push('resize');
        return render();
      }
    });
    graph.options.font = { family: 'LatinModern', size: 28 };
    graph.options.legend = { font: { family: 'LatinModern', size: 28 } };
    pending = plotter.updatePlotLayout(id, false);
    await assert.waitFor(() => applied, 'The real figure applies the requested fonts');
    assert.deepEqual(calls, ['relayout started']);
    assert.equal(applied.font.family, 'LatinModern');
    assert.equal(applied.font.size, 28);
    assert.equal(applied.legend.font.family, 'LatinModern');
    assert.equal(viewer.plot_cont._fullLayout.font.family, 'LatinModern');
    assert.equal(viewer.plot_cont._fullLayout.legend.font.size, 28);
    release();
    await pending;
    assert.deepEqual(calls, ['relayout started', 'relayout completed', 'resize']);
    const file = pathJoin(directory, 'font-layout.json');
    await saveFigure(id, file);
    const { layout } = JSON.parse(readFile(file, 'utf8'));
    assert.equal(layout.font.family, 'LatinModern');
    assert.equal(layout.legend.font.family, 'LatinModern');
  } finally {
    release();
    await Promise.allSettled([pending]);
    await figures.closeFigure(id);
  }
});

tests.add('plot layout bursts share one pending draw and apply the latest state', async function(assert, directory) {
  const { figures, plotter } = jsl.inter;
  const id = figure();
  try {
    await plot({ x: [1, 2], y: [2, 3] }).ready;
    const owner = figures.getFigure(id);
    title('first');
    const pending = plotter.getPendingPlotLayout(owner);
    assert.ok(pending);
    title('second');
    title('third');
    assert.equal(plotter.getPendingPlotLayout(owner), pending);
    await pending;
    const file = pathJoin(directory, 'burst.json');
    await saveFigure(id, file);
    assert.equal(JSON.parse(readFile(file, 'utf8')).layout.title.text, 'third');
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'plotter'], timeout_ms: 30000, workspace_directory: {} });

/**
 * Closes a figure while a completed renderer operation is still awaiting delivery.
 * @param {Object} assert Workspace assertions.
 * @param {Function} observe Observes calls to the real figure renderer.
 * @param {string} directory Isolated output directory.
 * @param {boolean} reject Whether the retired result is a failure.
 */
async function exerciseRetiredLayout(assert, observe, directory, reject) {
  const { figures, plotter } = jsl.inter;
  const id = figure();
  let release, pending, queued;
  const delivery = new jsl._Promise(resolve => { release = resolve; });
  try {
    const graph = plot({ x: [0, 1], y: [0, 1] });
    await graph.ready;
    const owner = figures.getFigure(id);
    const old_window = owner.wid;
    let applied = false, relayouts = 0, resizes = 0;
    observe(owner, {
      async relayout(render) {
        relayouts++;
        const result = await render();
        applied = true;
        await delivery;
        if(reject) throw Error('Retired plot layout failed');
        return result;
      },
      resize(render) {
        resizes++;
        return render();
      }
    });
    graph.lim_update = true;
    graph.title_val = 'Old renderer';
    pending = plotter.updatePlotLayout(id);
    await assert.waitFor(() => applied, 'The old figure completes its real layout');
    graph.title_val = 'Discarded layout';
    queued = plotter.updatePlotLayout(id);
    await figures.closeFigure(id);
    assert.equal(figures.getFigure(id), false);

    figure(id);
    const replacement = plot({ x: [0, 1], y: [5, 8] });
    await replacement.ready;
    assert.ok(figures.getFigure(id).wid !== old_window);
    replacement.title('Replacement renderer');
    await plotter.getPendingPlotLayout(figures.getFigure(id));
    assert.equal(relayouts, 1);
    assert.equal(resizes, 0);

    release();
    await Promise.all([pending, queued]);
    assert.equal(plotter.getPendingPlotLayout(owner), undefined);
    assert.equal(relayouts, 1);
    assert.equal(resizes, 0);
    assert.equal(graph.lim_update, true);
    const file = pathJoin(directory, 'replacement-layout.json');
    await saveFigure(id, file);
    const saved = JSON.parse(readFile(file, 'utf8'));
    assert.equal(saved.layout.title.text, 'Replacement renderer');
    assert.deepEqual(saved.data[0].y, [5, 8]);
  } finally {
    release();
    await Promise.allSettled([pending, queued]);
    await figures.closeFigure(id);
  }
}

addPlotLayoutTest('closing a figure during relayout retires a late result', exerciseRetiredLayout, false);
addPlotLayoutTest('closing a figure during relayout suppresses a late renderer failure', exerciseRetiredLayout, true);

addPlotLayoutTest('an active layout failure reaches the caller and the figure can redraw', async function(assert, observe, directory) {
  const { figures, plotter } = jsl.inter;
  const id = figure();
  try {
    const graph = plot({ x: [0, 1], y: [1, 2] });
    await graph.ready;
    const owner = figures.getFigure(id);
    let fail = true, resizes = 0;
    observe(owner, {
      async relayout(render) {
        const result = await render();
        if(fail) throw Error('Active plot layout delivery failed');
        return result;
      },
      resize(render) {
        resizes++;
        return render();
      }
    });
    graph.title_val = 'Failed delivery';
    await assert.rejects(plotter.updatePlotLayout(id, false), /Active plot layout delivery failed/);
    assert.equal(resizes, 0);
    assert.equal(plotter.getPendingPlotLayout(owner), undefined);
    fail = false;
    graph.title_val = 'Recovered layout';
    await plotter.updatePlotLayout(id, false);
    assert.equal(resizes, 1);
    const file = pathJoin(directory, 'recovered-layout.json');
    await saveFigure(id, file);
    assert.equal(JSON.parse(readFile(file, 'utf8')).layout.title.text, 'Recovered layout');
  } finally {
    await figures.closeFigure(id);
  }
});

tests.add('axis limit updates preserve input ranges and combine 3D limits with the camera update', async function(assert, directory) {
  const { figures } = jsl.inter;
  for(const three_dimensional of [false, true]) {
    const id = figure();
    try {
      const trace = { type: three_dimensional ? 'scatter3d' : 'scatter', x: [-1, 1], y: [-2, 2] };
      if(three_dimensional) trace.z = [-3, 3];
      const graph = plot(trace);
      await graph.ready;
      const bounds = Object.freeze(['auto', 4]);
      if(three_dimensional) graph.view(45, 30);
      graph.xlim(bounds);
      const file = pathJoin(directory, 'limits.json');
      await saveFigure(id, file);
      const { layout } = JSON.parse(readFile(file, 'utf8'));
      const axis = three_dimensional ? layout.scene.xaxis : layout.xaxis;
      assert.ok(axis.range[0] <= -1);
      assert.equal(axis.range[1], 4);
      if(three_dimensional) assert.ok(Number.isFinite(layout.scene.camera.eye.z));
      assert.deepEqual(bounds, ['auto', 4]);
    } finally {
      await figures.closeFigure(id);
    }
  }
}, { tags: ['command-window', 'plotter'], timeout_ms: 30000, workspace_directory: {} });

tests.add('updatePlotLayout preserves the 3D camera revision and applies a finite eye in normal axis mode', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  try {
    const graph = plot({ type: 'mesh3d', x: [0, 1, 0], y: [0, 0, 1], z: [0, 0, 0], i: [0], j: [1], k: [2] },
      { uirevision: 'animation-camera' });
    await graph.ready;
    graph.axis('normal');
    graph.view(45, 30);
    graph.xlim([-1, 1]);
    graph.ylim([-1, 1]);
    graph.zlim([-1, 1]);
    const file = pathJoin(directory, 'camera.json');
    await saveFigure(id, file);
    const { layout } = JSON.parse(readFile(file, 'utf8'));
    assert.equal(layout.uirevision, 'animation-camera');
    assert.equal(layout.scene.uirevision, 'animation-camera');
    const eye = layout.scene.camera.eye;
    assert.approx(eye.x, Math.sqrt(3 / 8), 1e-12);
    assert.approx(eye.y, Math.sqrt(3 / 8), 1e-12);
    assert.approx(eye.z, 0.5, 1e-12);
    graph.axis('equal');
    graph.xlim([0, 2]);
    graph.ylim([0, 2]);
    graph.zlim([0, 2]);
    await saveFigure(id, file);
    const scene = JSON.parse(readFile(file, 'utf8')).layout.scene;
    assert.deepEqual(scene.camera.eye, eye);
    assert.deepEqual(scene.aspectratio, { x: 1, y: 1, z: 1 });
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'plotter'], timeout_ms: 30000, workspace_directory: {} });

tests.add('native numeric mesh vectors stay one-dimensional when creating a plot', async function(assert, directory) {
  const { figures } = jsl.inter;
  const id = figure();
  try {
    await plot({ type: 'mesh3d', x: new Float32Array([0, 1, 0]),
      y: new Float64Array([0, 0, 1]), z: new Float32Array([0, 0, 0]),
      i: new Uint32Array([0]), j: new Uint32Array([1]), k: new Uint32Array([2]) }).ready;
    const file = pathJoin(directory, 'mesh.json');
    await saveFigure(id, file);
    const [rendered] = JSON.parse(readFile(file, 'utf8')).data;
    assert.deepEqual(rendered.x, [0, 1, 0]);
    assert.deepEqual(rendered.y, [0, 0, 1]);
    assert.deepEqual(rendered.i, [0]);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['command-window', 'plotter'], timeout_ms: 30000, workspace_directory: {} });

exports.MODULE_TESTS = tests;
