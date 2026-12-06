/**
 * @file Plot viewer animation update regression tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS, PRDC_TEST_ASSERT } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { exercisePlotRenderer } = require('../../../tester/fixtures/plot-renderer');
var tests = new PRDC_JSLAB_TESTS();

/**
 * Registers a shared test for the real plot renderer.
 * @param {string} name Scenario name.
 * @param {Function} scenario Assertions executed inside the figure.
 * @param {string} [tag='runtime-plot-batching'] Selection tag.
 */
function addPlotRendererTest(name, scenario, tag = 'runtime-plot-batching') {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name,
    fun: exercisePlotRenderer,
    timeout_ms: 25000
  }, assert, scenario.toString(), fixtures['plot-renderer'], PRDC_TEST_ASSERT.toString()), {
    tags: ['gui', 'windows', 'plot', tag], timeout_ms: 30000, gui_overrides: ['plot-renderer']
  });
}

addPlotRendererTest('plot updates preserve typed coordinate buffers and coalesce changes until the current draw finishes', async function(assert, viewer, observe) {
  await viewer.newPlot({}, [{ id: 'body', x: [0, 1, 2], y: [0, 1, 2] }, { id: 'joint', x: [0, 1, 2], y: [0, 1, 2] }], {});
  const coordinates = new Float32Array([1, 2, 3]);
  const draws = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const restore = observe('restyle', async (render, _container, properties, indices) => {
    const draw = draws.push({ properties, indices });
    const result = await render();
    if(draw === 1) await gate;
    if(draw === 3) throw Error('Plot draw delivery failed');
    return result;
  });
  try {
    viewer.updateDataById({ id: 'body', x: coordinates, lighting: { specular: 0.3 } });
    viewer.updateData({ y: coordinates }, 1);
    await assert.waitFor(() => draws.length === 1, 'The first real animation-frame draw begins');
    assert.equal(draws[0].properties.x[0], coordinates);
    assert.equal(draws[0].properties.y[1], coordinates);
    assert.equal(draws[0].properties['lighting.specular'][0], 0.3);
    assert.equal(Object.keys(draws[0].properties).some(key => /^x\.\d/.test(key)), false);
    viewer.updateDataById({ id: 'body', x: new Float32Array([4, 5, 6]) });
    viewer.updateDataById({ id: 'body', x: new Float32Array([7, 8, 9]) });
    assert.equal(viewer.update_frame, undefined);
    assert.equal(draws.length, 1);
    release();
    await viewer.flushUpdates();
    assert.equal(draws.length, 2);
    assert.deepEqual(Array.from(draws[1].properties.x[0]), [7, 8, 9]);
    assert.deepEqual(draws[1].indices, [0]);
    viewer.updateDataById({ id: 'body', x: coordinates });
    await assert.rejects(viewer._flushUpdates(), /Plot draw delivery failed/);
    await assert.waitFor(() => !viewer.drawing, 'The failed draw retires');
    viewer.updateDataById({ id: 'body', x: new Float32Array([10, 11, 12]) });
    await viewer.flushUpdates();
    assert.deepEqual(Array.from(viewer.plot_cont.data[0].x), [10, 11, 12]);
    assert.equal(viewer.update_queue.size, 0);
  } finally {
    release();
    restore();
  }
}, 'runtime-plot-draw');

addPlotRendererTest('flushing plot updates waits for the active draw and applies the latest queued values', async function(assert, viewer, observe) {
  await viewer.newPlot({}, [{ id: 'body', x: [0], y: [0] }], {});
  const draws = [];
  let release_first, release_final;
  const first = new Promise(resolve => { release_first = resolve; });
  const final = new Promise(resolve => { release_final = resolve; });
  const restore = observe('restyle', async (render, _container, properties) => {
    const result = await render();
    const count = draws.push(properties.y[0][0]);
    await (count === 1 ? first : final);
    return result;
  });
  try {
    viewer.updateDataById({ id: 'body', y: [1] });
    await assert.waitFor(() => draws.length === 1, 'Plotly has drawn the first value');
    viewer.updateDataById({ id: 'body', y: [2] });
    viewer.updateDataById({ id: 'body', y: [3] });
    let settled = false;
    const flushed = Promise.resolve(viewer.flushUpdates()).then(() => { settled = true; });
    assert.deepEqual(draws, [1]);
    assert.equal(settled, false);
    release_first();
    await assert.waitFor(() => draws.length === 2, 'The final real restyle completes');
    assert.deepEqual(draws, [1, 3]);
    assert.equal(settled, false);
    release_final();
    await flushed;
    assert.equal(viewer.plot_cont.data[0].y[0], 3);
    assert.equal(viewer.update_queue.size, 0);
  } finally {
    release_first();
    release_final();
    restore();
  }
}, 'runtime-plot-draw');

addPlotRendererTest('a plot export flush waits for the initial draw and settles if the figure closes', async function(assert, viewer, observe) {
  const draws = [];
  const releases = [];
  const restore = observe('newPlot', async render => {
    let release;
    const ready = new Promise(resolve => { release = resolve; });
    releases.push(release);
    const result = await render();
    draws.push(result.data[0].x[0]);
    await ready;
    return result;
  });
  try {
    let settled = false;
    const first = viewer.newPlot({}, [{ x: [1], y: [1] }], {});
    const flushed = Promise.resolve(viewer.flushUpdates()).then(() => { settled = true; });
    await assert.waitFor(() => draws.length === 1, 'The first real Plotly build completes');
    assert.equal(settled, false);
    releases[0]();
    await flushed;
    assert.equal(await first, viewer.plot_cont);
    const next = viewer.fromJSON({ data: [{ x: [2], y: [2] }] });
    settled = false;
    const canceled = Promise.resolve(viewer.flushUpdates()).then(() => { settled = true; });
    await assert.waitFor(() => draws.length === 2, 'The imported plot completes its real draw');
    assert.equal(settled, false);
    viewer._close();
    await canceled;
    assert.equal(await next, undefined);
    assert.equal(viewer.closed, true);
    assert.equal(document.querySelector('#figure-content .plot-cont'), null);
  } finally {
    releases.forEach(release => release());
    restore();
  }
}, 'runtime-plot-draw');

addPlotRendererTest('a plot export flush waits for prior restyles and font preparation', async function(assert, viewer, observe) {
  const calls = [];
  let release_style, release_fonts;
  const styled = new Promise(resolve => { release_style = resolve; });
  const fonts_ready = new Promise(resolve => { release_fonts = resolve; });
  const restore = observe('restyle', async render => {
    const result = await render();
    calls.push('restyle');
    await styled;
    return result;
  });
  const load = document.fonts.load;
  document.fonts.load = async function(spec, ...params) {
    const fonts = await load.call(this, spec, ...params);
    if(spec.includes('LatinModern')) {
      calls.push('font loaded');
      await fonts_ready;
    }
    return fonts;
  };
  try {
    const style = viewer.restyle({ 'line.color': ['red'] }, 0);
    const layout = viewer.relayout({ font: { family: 'LatinModern', size: 18 } });
    const flushed = Promise.resolve(viewer.flushUpdates()).then(() => calls.push('export'));
    await assert.waitFor(() => calls.includes('restyle') && calls.includes('font loaded'),
      'The real restyle and web font are ready to be delivered');
    assert.equal(calls.includes('export'), false);
    release_style();
    await style;
    assert.equal(calls.includes('export'), false);
    assert.ok(viewer.plot_cont.layout.font?.family !== 'LatinModern');
    release_fonts();
    await Promise.all([layout, flushed]);
    assert.equal(calls.at(-1), 'export');
    assert.equal(viewer.plot_cont.layout.font.family, 'LatinModern');
    assert.equal(viewer.plot_cont.data[0].line.color, 'red');
  } finally {
    release_style();
    release_fonts();
    delete document.fonts.load;
    restore();
  }
}, 'runtime-plot-draw');

addPlotRendererTest('queued plot updates ignore missing traces and merge trace IDs with indices', async function(assert, viewer, observe) {
  const initial = [{ id: 'body', x: [0], y: [0], mode: 'markers' }, { id: 'wing', x: [0], y: [0], mode: 'markers' }];
  await viewer.newPlot({}, initial, {});
  const calls = [];
  const restore = observe('restyle', (render, _container, props, indices) => {
    calls.push({ props, indices });
    return render();
  });
  try {
    viewer.updateDataById({ id: 'missing', y: [0] });
    assert.equal(viewer.update_queue.size, 0);
    for(let i = 0; i < 500; i++) {
      viewer.updateDataById({ id: 'missing-' + i, x: [i] });
      viewer.updateData({ y: [i] }, i + 2);
    }
    viewer.updateDataById({ id: 'body', y: [1], marker: { size: 4 } });
    viewer.updateData({ y: [2], marker: { opacity: 0.5 } }, 0);
    viewer.updateDataById({ id: 'body', y: [3] });
    viewer.updateDataById({ id: 'wing', y: [4] });
    assert.equal(viewer.update_queue.size, 2);
    await viewer.flushUpdates();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].indices, [0, 1]);
    assert.deepEqual(viewer.plot_cont.data.map(trace => trace.y[0]), [3, 4]);
    assert.equal(calls[0].props['marker.size'][0], 4);
    assert.equal(calls[0].props['marker.opacity'][0], 0.5);
    assert.equal(calls[0].props['marker.size'].length, 2);
    assert.equal(calls[0].props['marker.size'][1], undefined);
    assert.equal(calls[0].props['marker.opacity'][1], undefined);
    assert.equal(viewer.plot_cont.data[0].marker.opacity, 0.5);
  } finally {
    restore();
  }
});

addPlotRendererTest('queued plot updates follow moved traces and discard removed traces', async function(assert, viewer, observe) {
  await viewer.newPlot({}, ['first', 'second', 'removed'].map(id => ({ id, x: [0], y: [0] })), {});
  const container = viewer.plot_cont;
  viewer.updateDataById([{ id: 'first', x: [1] }, { id: 'removed', x: [3] }]);
  viewer.updateData({ y: [2] }, 1);
  const deleted = Plotly.deleteTraces(container, [2]);
  const moved = Plotly.moveTraces(container, [0], [1]);
  viewer.updateDataById({ id: 'first', x: [4] });
  await Promise.all([deleted, moved, viewer.flushUpdates()]);
  assert.deepEqual(container.data.map(trace => [trace.id, trace.x[0], trace.y[0]]), [
    ['second', 0, 2], ['first', 4, 0]
  ]);
});

addPlotRendererTest('numeric trace IDs take precedence over positions in updates addressed by ID', async function(assert, viewer, observe) {
  await viewer.newPlot({}, [{ id: 'reference', x: [0], y: [0] }, { id: 0, x: [0], y: [0] }], {});
  const container = viewer.plot_cont;
  viewer.updateDataById({ id: 0, y: [12] });
  viewer.updateData({ y: [24] }, 0);
  await Promise.all([Plotly.moveTraces(container, [1], [0]), viewer.flushUpdates()]);
  assert.deepEqual(container.data.map(trace => [trace.id, trace.y[0]]), [[0, 12], ['reference', 24]]);
});

addPlotRendererTest('stale and numeric trace IDs share one lookup per update batch', async function(assert, viewer, observe) {
  const traces = Array.from({ length: 500 }, (_, index) => ({ id: 'trace' + index, x: [0], y: [0], visible: false }));
  await viewer.newPlot({}, traces, { showlegend: false });
  const data = viewer.plot_cont.data;
  viewer.updateDataById({ id: 'trace0' });
  data[499].id = 'renamed';
  let scans = 0;
  for(const name of ['findIndex', 'forEach']) {
    const iterate = data[name];
    data[name] = function(...args) {
      scans++;
      return iterate.apply(this, args);
    };
  }
  const updates = Array.from({ length: 500 }, (_, index) => ({ id: index + 500, y: [index] }));
  updates.push({ id: 'renamed', y: [12] });
  try {
    viewer.updateDataById(updates);
    assert.equal(scans, 1);
  } finally {
    delete data.findIndex;
    delete data.forEach;
  }
  await viewer.flushUpdates();
  assert.equal(viewer.plot_cont.data[499].y[0], 12);
  assert.equal(viewer.plot_cont.data[0].y[0], 0);
});

addPlotRendererTest('bulk trace updates resolve cloned traces once and skip ambiguous IDs', async function(assert, viewer, observe) {
  const traces = Array.from({ length: 100 }, (_, index) => ({ id: 'trace' + index, x: [0], y: [-1], visible: false }));
  await viewer.newPlot({}, [...traces, { id: 'spare', x: [0], y: [-1], visible: false }], { showlegend: false });
  const container = viewer.plot_cont;
  viewer.updateDataById(traces.map(({ id }, index) => ({ id, y: [index] })));
  viewer.updateDataById({ id: 0, y: [100] });
  const cloned = container.data.slice(0, -1).map(trace => ({ ...trace })).reverse();
  cloned.push({ id: 'trace1', x: [0], y: [-1], visible: false });
  // Keep the queued updates pending while Plotly builds its replacement trace state.
  cancelAnimationFrame(viewer.update_frame);
  viewer.update_frame = undefined;
  await Plotly.react(container, cloned, container.layout);
  let scans = 0, scans_before_render;
  const calls = [];
  const restore = observe('restyle', (render, _container, props, indices) => {
    scans_before_render = scans;
    calls.push({ props, indices });
    return render();
  });
  cloned.indexOf = function(...args) {
    scans++;
    return Array.prototype.indexOf.apply(this, args);
  };
  try {
    await viewer.flushUpdates();
    assert.equal(scans_before_render, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].indices.length, 99);
    assert.equal(calls[0].indices[0], 99);
    assert.equal(calls[0].indices.includes(98), false);
    assert.deepEqual(calls[0].props.y[0], [100]);
    assert.deepEqual(calls[0].props.y[98], [99]);
    assert.equal(container.data[99].y[0], 100);
    assert.equal(container.data[98].y[0], -1);
  } finally {
    delete cloned.indexOf;
    restore();
  }
});

addPlotRendererTest('overlapping Plotly attributes keep their update order without invalid batches', async function(assert, viewer, observe) {
  await viewer.newPlot({}, ['first', 'second'].map(id => ({ id, x: [0], y: [0], mode: 'markers' })), {});
  const calls = [];
  const restore = observe('restyle', (render, _container, properties, indices) => {
    calls.push([structuredClone(properties), indices.slice()]);
    return render();
  });
  try {
    viewer.updateDataById({ id: 'first', marker: { color: 'red' } });
    viewer.updateDataById({ id: 'first', marker: null });
    viewer.updateDataById({ id: 'first', marker: { color: 'blue' } });
    viewer.updateDataById({ id: 'second', marker: { color: 'green' } });
    await viewer.flushUpdates();
    assert.deepEqual(calls, [
      [{ marker: [null] }, [0]], [{ 'marker.color': ['blue', 'green'] }, [0, 1]]
    ]);
    assert.deepEqual(viewer.plot_cont.data.map(trace => trace.marker.color), ['blue', 'green']);
  } finally {
    restore();
  }
});

addPlotRendererTest('overlapping plot updates batch the same attribute across traces', async function(assert, viewer, observe) {
  const traces = Array.from({ length: 100 }, (_, index) => ({ id: 'trace' + index, x: [0], y: [0], visible: false }));
  await viewer.newPlot({}, traces, { showlegend: false });
  const calls = [];
  const restore = observe('restyle', (render, _container, properties, indices) => {
    calls.push([structuredClone(properties), indices.slice()]);
    return render();
  });
  try {
    viewer.updateDataById({ id: 'trace0', marker: null });
    viewer.updateDataById(traces.map(({ id }, index) => ({ id, marker: { size: index + 1 } })));
    await viewer.flushUpdates();
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], [{ marker: [null] }, [0]]);
    assert.deepEqual(calls[1][1], traces.map((_, index) => index));
    assert.deepEqual(calls[1][0]['marker.size'], traces.map((_, index) => index + 1));
    assert.equal(viewer.plot_cont.data[99].marker.size, 100);
  } finally {
    restore();
  }
});

addPlotRendererTest('closing a plot retires its pending draw and queued updates', async function(assert, viewer, observe) {
  await viewer.newPlot({}, [{ id: 'body', x: [0], y: [0] }], {});
  let release, drew = false, late = false, purged = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const restore_draw = observe('restyle', async render => {
    await render();
    drew = true;
    await gate;
    late = true;
    throw Error('Retired Plotly restyle failed');
  });
  const restore_purge = observe('purge', render => {
    purged++;
    return render();
  });
  try {
    const current = viewer.plot_cont;
    viewer.updateDataById({ id: 'body', x: [1] });
    await assert.waitFor(() => drew, 'Plotly has completed the first real restyle');
    assert.equal(current.data[0].x[0], 1);
    viewer.updateDataById({ id: 'body', x: [2] });
    assert.equal(viewer.update_queue.size, 1);
    viewer._close();
    viewer._close();
    viewer.updateDataById({ id: 'body', x: [3] });
    assert.equal(viewer.update_queue.size, 0);
    assert.equal(purged, 1);
    assert.equal(current.isConnected, false);
    release();
    await assert.waitFor(() => late, 'The draw reports its failure after retirement');
    assert.equal(viewer.drawing, false);
  } finally {
    release();
    restore_purge();
    restore_draw();
  }
}, 'runtime-plot-retirement');

addPlotRendererTest('replacement plot draws while the removed plot has an unfinished restyle', async function(assert, viewer, observe) {
  await viewer.newPlot({}, [{ id: 'trace', x: [0], y: [0] }], {});
  const old = viewer.plot_cont;
  const draws = [];
  let release_old, release_new;
  const retired = new Promise(resolve => { release_old = resolve; });
  const active = new Promise(resolve => { release_new = resolve; });
  const restore = observe('restyle', async (render, container, properties) => {
    const result = await render();
    draws.push(properties.x[0][0]);
    if(container === old) {
      await retired;
      throw Error('Retired restyle result failed');
    }
    if(properties.x[0][0] === 11) await active;
    return result;
  });
  try {
    viewer.updateDataById({ id: 'trace', x: [1] });
    await assert.waitFor(() => draws.length === 1, 'The old graph applies a real restyle');
    viewer.updateDataById({ id: 'trace', x: [2] });
    const current = await viewer.newPlot({}, [{ id: 'trace', x: [10], y: [0] }], {});
    assert.equal(old.isConnected, false);
    assert.equal(current.isConnected, true);
    viewer.updateDataById({ id: 'trace', x: [11] });
    await assert.waitFor(() => draws.length === 2, 'The replacement draws while the old result is held');
    assert.deepEqual(draws, [1, 11]);
    release_old();
    viewer.updateDataById({ id: 'trace', x: [12] });
    assert.equal(viewer.update_frame, undefined);
    release_new();
    await viewer.flushUpdates();
    assert.deepEqual(draws, [1, 11, 12]);
    assert.equal(current.data[0].x[0], 12);
  } finally {
    release_old();
    release_new();
    restore();
  }
}, 'runtime-plot-retirement');

addPlotRendererTest('plot resize bursts share a frame and close retires unfinished and queued resizes', async function(assert, viewer, observe) {
  await viewer.newPlot({}, [{ x: [0], y: [0] }], { autosize: true });
  const draws = [], releases = [], errors = [];
  const error = console.error;
  console.error = function(value, ...params) {
    errors.push(value?.message || String(value));
    return error.call(this, value, ...params);
  };
  const restore = observe('relayout', async (render, container, layout) => {
    if(!layout.autosize) return render();
    let release;
    const ready = new Promise(resolve => { release = resolve; });
    releases.push(release);
    const result = await render();
    draws.push(container);
    if(await ready) throw Error('Plot resize delivery failed');
    return result;
  });
  try {
    const container = viewer.plot_cont;
    const first = viewer.resize();
    const failed = assert.rejects(first, /Plot resize delivery failed/);
    for(let i = 0; i < 100; i++) {
      window.dispatchEvent(new Event('resize'));
      assert.equal(viewer.resize(), first);
    }
    await assert.waitFor(() => draws.length === 1, 'Plotly renders the first real autosize');
    assert.equal(draws[0], container);
    const queued = viewer.resize();
    assert.ok(queued !== first);
    for(let i = 0; i < 100; i++) assert.equal(viewer.resize(), queued);
    releases[0](true);
    await failed;
    await assert.waitFor(() => draws.length === 2, 'The queued autosize draws after the failed delivery');
    assert.deepEqual(errors, ['Plot resize delivery failed']);
    const canceled = viewer.resize();
    viewer.remove();
    await Promise.all([queued, canceled]);
    assert.equal(container.isConnected, false);
    viewer.setCont();
    await viewer.newPlot({}, [{ x: [0], y: [0] }], { autosize: true });
    const replacement = viewer.resize();
    viewer._close();
    await replacement;
    releases[1](true);
    assert.equal(viewer._queued_resize, undefined);
    assert.equal(viewer._active_resize, undefined);
    await new Promise(requestAnimationFrame);
    assert.equal(draws.length, 2);
    assert.deepEqual(errors, ['Plot resize delivery failed']);
  } finally {
    releases.forEach(release => release(false));
    console.error = error;
    restore();
  }
}, 'runtime-plot-resize');

addPlotRendererTest('a figure serializes Plotly draw types and releases queued layout work on close', async function(assert, viewer, observe) {
  await viewer.newPlot({}, [{ id: 'trace', x: [0], y: [0] }], {});
  const calls = [], releases = [];
  const record = async (render, name) => {
    let release;
    const ready = new Promise(resolve => { release = resolve; });
    releases.push(release);
    const result = await render();
    calls.push(name);
    await ready;
    return result;
  };
  const restore_style = observe('restyle', (render, _container, properties) =>
    record(render, properties.x ? 'data' : 'style'));
  const restore_layout = observe('relayout', (render, _container, layout) =>
    record(render, layout.autosize ? 'resize' : 'layout'));
  try {
    viewer.updateDataById({ id: 'trace', x: [1] });
    await assert.waitFor(() => calls.includes('data'), 'The data update is rendered');
    const layout = viewer.relayout({ title: 'new title' });
    const resize = viewer.resize();
    await assert.waitFor(() => viewer._active_resize, 'The resize joins the draw queue');
    const style = viewer.restyle({ opacity: 0.5 }, 0);
    assert.deepEqual(calls, ['data']);
    releases[0]();
    await assert.waitFor(() => calls.length === 2, 'The queued layout renders second');
    assert.deepEqual(calls, ['data', 'layout']);
    releases[1]();
    await layout;
    await assert.waitFor(() => calls.length === 3, 'The queued resize renders third');
    assert.deepEqual(calls, ['data', 'layout', 'resize']);
    const late_layout = viewer.relayout({ title: 'discarded' });
    viewer._close();
    await Promise.all([resize, style, late_layout]);
    releases[2]();
    assert.deepEqual(calls, ['data', 'layout', 'resize']);
  } finally {
    releases.forEach(release => release());
    restore_layout();
    restore_style();
  }
}, 'runtime-plot-resize');

addPlotRendererTest('initial plot draws and JSON imports settle when their container is retired', async function(assert, viewer, observe) {
  const draws = [];
  const releases = [];
  const restore = observe('newPlot', async (render, container) => {
    let release;
    const held = new Promise(resolve => { release = resolve; });
    releases.push(release);
    await render();
    draws.push(container);
    await held;
    if(container === draws[0]) throw Error('Retired initial draw failed');
    return container;
  });
  try {
    const original = viewer.newPlot({}, [{ x: [1], y: [1] }], {});
    await assert.waitFor(() => draws.length === 1, 'The original Plotly draw renders');
    const imported = viewer.fromJSON({ data: [{ x: [2], y: [2] }] });
    await assert.waitFor(() => draws.length === 2, 'JSON import draws in a new real container');
    assert.equal(draws[0].isConnected, false);
    assert.equal(draws[1].isConnected, true);
    assert.equal(draws[1].data[0].x[0], 2);
    viewer._close();
    assert.deepEqual(await Promise.all([original, imported]), [undefined, undefined]);
    assert.equal(draws[1].isConnected, false);
  } finally {
    releases.forEach(release => release());
    restore();
  }
}, 'runtime-plot-retirement');

addPlotRendererTest('camera relayouts skip font loading while explicit font changes still load', async function(assert, viewer, observe) {
  const loads = [], layouts = [];
  await viewer.newPlot({}, [{ x: [0], y: [0], z: [0], type: 'scatter3d', showlegend: true }], {
    showlegend: true, font: { family: 'Roboto', size: 12 }, legend: { font: { family: 'Arial', size: 10 } }
  });
  const restore = observe('relayout', (render, _container, layout) => {
    if(Object.hasOwn(layout, 'scene.aspectratio')) layouts.push(layout);
    return render();
  });
  const load = document.fonts.load;
  document.fonts.load = function(spec, ...params) {
    loads.push(spec);
    return load.call(this, spec, ...params);
  };
  try {
    for(let step = 1; step <= 10; step++) {
      await viewer.relayout({ 'scene.aspectratio': { x: step, y: step, z: step } });
    }
    assert.equal(layouts.length, 10);
    assert.equal(loads.length, 0);
    await viewer.relayout({ 'font.family': 'Verdana', 'legend.font.size': 14 });
    assert.deepEqual(loads, ['12px Verdana', '14px Arial']);
    assert.equal(viewer.plot_cont.layout.font.family, 'Verdana');
    assert.equal(viewer.plot_cont.layout.legend.font.size, 14);
  } finally {
    delete document.fonts.load;
    restore();
  }
}, 'runtime-plot-retirement');

addPlotRendererTest('Plotly layout changes apply in order even when their fonts settle out of order', async function(assert, viewer, observe) {
  const titles = [];
  const restore = observe('relayout', (render, _container, layout) => {
    if(Object.hasOwn(layout, 'title')) titles.push(layout.title.text);
    return render();
  });
  const load = document.fonts.load;
  let release, loaded = false, fail_font = false;
  const gate = new Promise(resolve => { release = resolve; });
  document.fonts.load = function(spec, ...params) {
    const ready = load.call(this, spec, ...params);
    if(!spec.includes('LatinModern')) return ready;
    if(fail_font) {
      void ready.catch(() => {});
      throw Error('Plot font setup failed');
    }
    return ready.then(async fonts => {
      loaded = true;
      await gate;
      return fonts;
    });
  };
  try {
    const older = viewer.relayout({ title: { text: 'older' }, font: { family: 'LatinModern' } });
    const newer = viewer.relayout({ title: { text: 'newer' } });
    await assert.waitFor(() => loaded, 'The older layout finishes its real font request');
    assert.deepEqual(titles, []);
    release();
    await Promise.all([older, newer]);
    assert.deepEqual(titles, ['older', 'newer']);
    assert.equal(viewer.plot_cont._fullLayout.title.text, 'newer');

    fail_font = true;
    const failed = assert.rejects(viewer.relayout({ title: { text: 'failed' }, font: { family: 'LatinModern' } }), /Plot font setup failed/);
    const retry = viewer.relayout({ title: { text: 'retry' } });
    await Promise.all([failed, retry]);
    assert.deepEqual(titles, ['older', 'newer', 'retry']);
    assert.equal(viewer.plot_cont._fullLayout.title.text, 'retry');
  } finally {
    release();
    delete document.fonts.load;
    restore();
  }
}, 'runtime-plot-retirement');

addPlotRendererTest('plot replacement discards stale font work and image exports', async function(assert, viewer, observe) {
  const layouts = [];
  let release_image, release_fonts, exported = false, loaded = false;
  const image_pending = new Promise(resolve => { release_image = resolve; });
  const fonts_pending = new Promise(resolve => { release_fonts = resolve; });
  const restore_image = observe('toImage', async render => {
    const png = await render();
    assert.ok(png.startsWith('data:image/png;base64,'));
    exported = true;
    await image_pending;
    return png;
  });
  const restore_layout = observe('relayout', (render, _container, layout) => {
    if(!layout.autosize) layouts.push(layout);
    return render();
  });
  const load = document.fonts.load;
  document.fonts.load = async function(spec, ...params) {
    const fonts = await load.call(this, spec, ...params);
    if(spec.includes('LatinModern')) {
      loaded = true;
      await fonts_pending;
    }
    return fonts;
  };
  try {
    const image = viewer.toImage('png', [240, 160]);
    const relayout = viewer.relayout({ font: { family: 'LatinModern' } });
    viewer.updateData({ x: [9, 10] }, 0);
    await assert.waitFor(() => exported && loaded && viewer.plot_cont.data[0].x[0] === 9,
      'The PNG and font are ready while the original figure still accepts updates');
    await viewer.newPlot({}, [{ x: [2], y: [2] }], {});
    assert.equal(await relayout, undefined);
    assert.equal(await image, undefined);
    release_fonts();
    release_image();
    assert.deepEqual(layouts, []);
    assert.equal(viewer.plot_cont.data[0].x[0], 2);
    viewer._close();
    assert.equal(await viewer.toImage('png'), undefined);
    assert.equal(viewer.toJSON(), undefined);
    viewer.updateMeshTransforms([]);
    assert.equal(viewer.plot_cont, undefined);
  } finally {
    release_image();
    release_fonts();
    delete document.fonts.load;
    restore_layout();
    restore_image();
  }
}, 'runtime-plot-resize');

addPlotRendererTest('rigid mesh playback retains buffers, composes normalized transforms and exports current world meshes', async function(assert, viewer) {
  const trace = { id: 'body', type: 'mesh3d', x: [0, 2, 0], y: [0, 0, 3], z: [0, 0, 1],
    i: [0], j: [1], k: [2], color: 'blue' };
  await viewer.newPlot({}, [trace], {
    scene: { xaxis: { range: [-2, 2] }, yaxis: { range: [-3, 3] }, zaxis: { range: [-4, 4] } }
  });
  const container = viewer.plot_cont;
  const scene = container._fullLayout.scene._scene;
  const mesh = scene.traces[container._fullData[0].uid].mesh;
  const methods = [mesh.draw, mesh.drawTransparent, mesh.drawPick];
  const buffer = container.data[0].x;
  const snapshot = { x: new Float32Array([5, 7, 5]), y: [6, 6, 9], z: [7, 7, 8] };
  assert.equal(viewer.initMeshAnimation(() => [snapshot]), true);
  const animation = viewer.mesh_animation;
  try {
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const rotation = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1];
    viewer.updateMeshTransforms([rotation]);
    const [x_scale, y_scale, z_scale] = scene.dataScale;
    const displayed = animation._drawParameters({ model: identity, view: identity }, animation.entries[0].matrix);
    assert.ok(Math.abs(displayed.model[1] - y_scale / x_scale) < 1e-6);
    assert.ok(Math.abs(displayed.model[4] + x_scale / y_scale) < 1e-6);
    [5 * x_scale, 6 * y_scale, 7 * z_scale, 1].forEach((value, i) => {
      assert.ok(Math.abs(displayed.model[12 + i] - value) < 1e-6);
    });
    assert.equal(displayed.view, identity);
    assert.equal(animation.entries[0].mesh, mesh);
    assert.ok([mesh.draw, mesh.drawTransparent, mesh.drawPick].every((method, i) => method !== methods[i]));
    assert.equal(container.data[0].x, buffer);
    assert.equal(buffer[0], 0);
    assert.equal(animation.exportData()[0].x[0], 5);
    assert.equal(animation.exportData()[0].color, 'blue');
    assert.throws(() => viewer.updateMeshTransforms([]), /mesh count/);
    await new Promise(requestAnimationFrame);
  } finally {
    viewer._disposeMeshAnimation();
  }
  assert.deepEqual([mesh.draw, mesh.drawTransparent, mesh.drawPick], methods);
}, 'runtime-plot-mesh');

addPlotRendererTest('animated plot exports use current world coordinates and release hooks when loading JSON', async function(assert, viewer) {
  await viewer.newPlot({}, [{ id: 'body', type: 'mesh3d', x: [0, 2, 0], y: [0, 0, 2], z: [0, 0, 1],
    i: [0], j: [1], k: [2], color: 'blue' }], {});
  const container = viewer.plot_cont;
  const scene = container._fullLayout.scene._scene;
  const mesh = scene.traces[container._fullData[0].uid].mesh;
  const draw = mesh.draw;
  assert.equal(viewer.initMeshAnimation(() => [{
    x: new Float32Array([5, 7, 5]), y: [6, 6, 8], z: [7, 7, 8]
  }]), true);
  viewer.updateMeshTransforms([[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1]]);
  const data = JSON.parse(viewer.toJSON()).data[0];
  assert.deepEqual(data.x, [5, 7, 5]);
  assert.deepEqual(data.y, [6, 6, 8]);
  assert.deepEqual(data.z, [7, 7, 8]);
  const image = await viewer.toImage('png', [240, 160]);
  const png = image.match(/^data:image\/png;base64,(.+)$/);
  assert.ok(png);
  assert.equal(atob(png[1].slice(0, 12)).slice(1, 4), 'PNG');
  assert.ok(mesh.draw !== draw);
  await viewer.fromJSON({ data: [{ x: [1], y: [2] }] });
  assert.equal(container.isConnected, false);
  assert.equal(viewer.mesh_animation, null);
  assert.equal(mesh.draw, draw);
  assert.deepEqual(JSON.parse(viewer.toJSON()).data[0].y, [2]);
}, 'runtime-plot-mesh');

addPlotRendererTest('a live figure exports intersecting 3D mesh planes as SVG geometry', async function(assert, viewer) {
  const common = { type: 'mesh3d', i: [0], j: [1], k: [2], x: [-1, 1, 0], y: [-1, -1, 1],
    lighting: { ambient: 1, diffuse: 0, specular: 0 }, flatshading: true };
  await viewer.newPlot({}, [
    { ...common, z: [0, 0, 0], color: 'red' },
    { ...common, z: [-0.6, 0.6, 0.1], color: 'blue', opacity: 0.55 }
  ], {
    scene: {
      camera: { eye: { x: 0, y: 0, z: 2.2 }, up: { x: 0, y: 1, z: 0 }, projection: { type: 'orthographic' } },
      aspectmode: 'cube'
    }
  });
  const image = await viewer.toImage('svg', [320, 240]);
  assert.ok(image.startsWith('data:image/svg+xml,'));
  const svg = new DOMParser().parseFromString(decodeURIComponent(image.split(',').slice(1).join(',')), 'image/svg+xml');
  assert.equal(svg.querySelector('parsererror'), null);
  assert.equal(svg.documentElement.getAttribute('width'), '320');
  assert.equal(svg.documentElement.getAttribute('height'), '240');
  const geometry = svg.querySelector('[data-jslab-vector-3d] [data-jslab-geometry]');
  assert.ok(geometry, 'Live Plotly geometry appears in the vector viewport');
  const faces = [...geometry.querySelectorAll('path, polygon')];
  assert.ok(faces.length >= 2, 'Both meshes contribute vector faces');
  assert.equal(geometry.querySelector('image'), null);
}, 'runtime-plot-mesh');

addPlotRendererTest('vector faces split across intersecting depth planes', async function(assert, viewer) {
  await viewer.newPlot({}, [{
    type: 'mesh3d', x: [0, 1, 0], y: [0, 0, 1], z: [0, 0, 1], i: [0], j: [1], k: [2]
  }], {});
  const scene = viewer.plot_cont._fullLayout.scene._scene;
  const viewport = { x: 0, y: 0, width: 100, height: 100 };
  const renderer = new PRDC_JSLAB_PLOT_3D_VECTOR_EXPORT(document, scene, viewport, [], false);
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const camera = { model: identity, view: identity, projection: identity, _ortho: true };
  const translucentPaint = renderer._scatterLinePaint([[0, 0], [1, 1]],
    [35 / 255, 82 / 255, 160 / 255, .35], [35 / 255, 82 / 255, 160 / 255, .35], 0, 1);
  assert.equal(translucentPaint.color, 'rgb(100,234,255)');
  assert.equal(translucentPaint.alpha, .35);
  const scale = { colorscale: [[0, '#143c96'], [1, 'rgba(220,70,20,.5)']] };
  assert.equal(renderer._color(scale, [0, 1], .5, '#000'), 'rgba(120,65,85,0.75)');
  renderer.translucent_gradients = new Set(['url(#translucent)']);
  renderer.primitives = [];
  const triangle = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
  for(const paint of ['rgba(220,70,20,.5)', 'url(#translucent)', '#143c96']) {
    renderer._triangle(triangle, paint, 1, null);
  }
  renderer._triangle([[0, 0, 0], [1, 1, .2], [2, 2, .4]], '#143c96', 1, null);
  assert.deepEqual(Array.from(renderer.primitives, face => face.attrs.stroke), [null, null, '#143c96']);
  const clippedFace = { ...renderer.primitives[2], mesh_clip: 'url(#shared-silhouette)' };
  const mergedFaces = renderer._mergeSolidFaces([clippedFace, clippedFace]);
  assert.equal(mergedFaces.length, 1);
  assert.equal(mergedFaces[0].tag, 'path');
  assert.equal(mergedFaces[0].attrs.stroke, '#143c96');
  assert.equal(mergedFaces[0].attrs['stroke-width'], .12);
  assert.equal(renderer._mergeSolidFaces([clippedFace,
    { ...clippedFace, attrs: { ...clippedFace.attrs, 'stroke-width': .5 } }]).length, 2);
  const opaqueColors = [[220, 68, 32, 255], [12, 191, 34, 255], [41, 82, 248, 255]];
  const colorPoints = [[0, 0, 0, .42], [4, 0, 0, .42], [0, 4, 0, .42]];
  renderer._vertexColorTriangle(colorPoints, opaqueColors, 1, null, null, 6);
  assert.equal(renderer.primitives.at(-1).attrs.opacity, 1);
  assert.ok(renderer.primitives.at(-1).attrs.stroke);
  const faceCount = renderer.primitives.length;
  renderer._vertexColorTriangle(colorPoints.map(([x, y, z, w]) => [x + 110, y, z, w]), opaqueColors, 1, null);
  assert.equal(renderer.primitives.length, faceCount);
  assert.equal(renderer._meshIsNonoverlapping([[0, 1, 2], [1, 3, 2]],
    [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]]), true);
  assert.equal(renderer._meshIsNonoverlapping([[0, 1, 2], [3, 4, 5]],
    [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, .1], [1, 0, .1], [0, 1, .1]]), false);
  const opacityRamp = renderer._vertexColorRamp([[20, 60, 150, 0], [20, 60, 150, 127.5], [20, 60, 150, 255]]);
  assert.deepEqual(Array.from(opacityRamp.values), [0, .5, 1]);
  assert.deepEqual(Array.from(opacityRamp.opacityscale, stop => stop[1]), [0, 1]);
  const rgbaRamp = renderer._vertexColorRamp([[20, 60, 150, 51], [120, 65, 85, 127.5], [220, 70, 20, 204]]);
  assert.deepEqual(Array.from(rgbaRamp.values), [0, .5, 1]);
  assert.deepEqual(Array.from(rgbaRamp.opacityscale, stop => stop[1]), [.2, .8]);
  assert.equal(renderer._vertexColorRamp([[20, 60, 150, 51], [120, 65, 85, 90], [220, 70, 20, 204]]), null);
  const depthColors = { values: [0, 0, 1], colorscale: scale.colorscale, opacityscale: [[0, 0], [1, 1]] };
  const depthRamp = renderer._perspectiveVertexRamp([[0, 0, 0, 1], [1, 0, 0, 1], [0, 1, 0, 2]], depthColors);
  assert.deepEqual(Array.from(depthRamp.opacityscale[8]), [.5, 2 / 3]);
  assert.equal(depthRamp.colorscale[8][1], renderer._color(scale, [0, 1], 2 / 3, '#000'));
  assert.equal(renderer._perspectiveVertexRamp([[0, 0, 0, 1], [1, 0, 0, 1.5], [0, 1, 0, 2]], depthColors), null);
  const threeDepths = renderer._perspectiveVertexRamp([[0, 0, 0, 1], [1, 0, 0, 4 / 3], [0, 1, 0, 2]],
    { ...depthColors, values: [0, .5, 1] });
  assert.deepEqual(Array.from(threeDepths.values), [0, 1 / 3, 1]);
  const maskRenderer = new PRDC_JSLAB_PLOT_3D_VECTOR_EXPORT(document, scene, viewport, [], false);
  let projectedMaskValues;
  const maskGradient = maskRenderer._triangleGradient;
  maskRenderer._triangleGradient = function(points, values, ...rest) {
    projectedMaskValues = Array.from(values);
    return maskGradient.call(this, points, values, ...rest);
  };
  assert.ok(maskRenderer._surfaceOpacityMask([[0, 0, 0, 1], [1, 0, 0, 4 / 3], [0, 1, 0, 2]],
    [0, .5, 1], [0, 1], value => value, [[0, 0], [1, 1]]).includes('surface-opacity-'));
  assert.deepEqual(projectedMaskValues, [0, 1 / 3, 1]);
  assert.ok(maskRenderer.definitions.querySelector('mask'));
  const fields = [(i, j) => i, (i, j) => j, (i, j) => 2 * i + 3 * j].map(get => ({ get }));
  assert.deepEqual(Array.from(renderer._surfaceNormal(fields, 2, 2)), [-2, -3, 1]);
  assert.equal(renderer._surfaceGridIsNonoverlapping([
    [[0, 0], [1, 0], [2, 0]], [[0, 1], [1, 1], [2, 1]]
  ]), true);
  assert.equal(renderer._surfaceGridIsNonoverlapping([
    [[0, 0], [2, 0], [1, 0]], [[0, 1], [2, 1], [1, 1]]
  ]), false);
  const projectiveGrid = [0, 1].map(v => [0, 1].map(u => {
    const inverseW = 1 / (1 + u);
    return [2 * u * inverseW, 3 * v * inverseW, 0, inverseW];
  }));
  assert.equal(renderer._surfaceGridIsNonoverlapping(projectiveGrid), false);
  assert.equal(renderer._surfaceGridIsNonoverlapping(projectiveGrid, true), true);
  projectiveGrid[1][1] = [.8, 1.2, 0, .4];
  assert.equal(renderer._surfaceGridIsNonoverlapping(projectiveGrid, true), false);
  renderer.primitives = [
    { tag: 'polygon', points: [[0, 0, .2], [100, 0, .2], [0, 100, .2]], attrs: { fill: 'red' } },
    { tag: 'polygon', points: [[0, 0, .1], [100, 0, .3], [0, 100, .1]], attrs: { fill: 'blue' } }
  ];
  const ordered = renderer._visibilityOrder();
  assert.equal(ordered.length, 3);
  assert.equal(ordered[0].attrs.fill, ordered[2].attrs.fill);
  assert.notEqual(ordered[0].attrs.fill, ordered[1].attrs.fill);
  assert.ok(ordered[0].attrs.points.includes('50.000'));
  assert.ok(ordered[2].attrs.points.includes('50.000'));
  const slopedA = { tag: 'polygon', depth: .2, points: [[0, 0, .1], [100, 0, .4], [0, 100, .1]],
    attrs: { fill: 'red' } };
  const slopedB = { tag: 'polygon', depth: .25, points: [[25, 0, .175], [100, 0, .4], [25, 75, .175]],
    attrs: { fill: 'blue' } };
  const sloped = renderer._depthOrder([slopedA, slopedB]);
  assert.equal(sloped[0].attrs.fill, 'red');
  assert.equal(sloped[1].attrs.fill, 'blue');
  const transparent_pass = {};
  renderer.primitives[0].transparent_pass = transparent_pass;
  renderer.primitives[1].transparent_pass = transparent_pass;
  assert.equal(renderer._visibilityOrder()[0], renderer.primitives[0]);
  const opaque = { tag: 'polygon', points: [[0, 0, .2], [100, 0, .2], [0, 100, .2]],
    depth: .2, attrs: { fill: 'red' } };
  const shallow = { ...opaque, points: [[0, 0, .199999], [100, 0, .200001], [0, 100, .199999]],
    attrs: { fill: 'blue' } };
  const crossingFaces = [opaque, shallow];
  const clippedFaces = renderer._visibleTransparentFaces(crossingFaces, crossingFaces, true);
  assert.equal(clippedFaces.length, 2);
  assert.ok(clippedFaces.every(face => face.attrs.d.includes('50.000,0.000')));
  const tiedFaces = [opaque, { ...opaque, attrs: { fill: 'blue' } }];
  assert.equal(renderer._visibleTransparentFaces(tiedFaces, tiedFaces, true)[0], tiedFaces[1]);
  const rear = { tag: 'polygon', points: opaque.points.map(([x, y]) => [x, y, .3]),
    depth: .3, attrs: { fill: 'green' }, transparent_pass };
  const front = { tag: 'polygon', points: opaque.points.map(([x, y]) => [x, y, .1]),
    depth: .1, attrs: { fill: 'blue' }, transparent_pass };
  renderer.primitives = [rear, front, opaque];
  const visible = renderer._visibilityOrder();
  assert.equal(visible.length, 2);
  assert.equal(visible[0].attrs.fill, 'red');
  assert.equal(visible[1].attrs.fill, 'blue');
  const coplanar = { tag: 'path', points: [[10, 10, .2], [40, 10, .2]], depth: .2,
    attrs: { stroke: 'purple', 'stroke-width': 2, 'data-jslab-error-bar': '' } };
  assert.equal(renderer._visibilityOrder([opaque, coplanar]).length, 2);
  assert.equal(renderer._visibilityOrder([coplanar, opaque]).length, 1);
  assert.equal(renderer._visibilityOrder([opaque, { ...coplanar, transparent_pass }]).length, 1);
  const horizontal = { ...coplanar, points: [[0, 50, .1], [100, 50, .3]] };
  const vertical = { ...coplanar, points: [[10, 0, .18], [10, 100, .18]], depth: .18,
    attrs: { ...coplanar.attrs, stroke: 'orange' } };
  const crossing = renderer._visibilityOrder([horizontal, vertical]);
  assert.equal(crossing[0], horizontal);
  assert.equal(crossing[1].attrs.fill, 'orange');
  assert.ok(crossing[1].attrs.d.includes('49.000'));
  assert.ok(crossing[1].attrs.d.includes('51.000'));
  // Overlapping screen bounds entirely behind the foreground must leave room for real depth tests.
  const foreground = Array.from({ length: 260 }, () => ({ ...front }));
  const background = Array.from({ length: 260 }, () => ({ ...opaque }));
  const hidden = renderer._visibleTransparentFaces([...foreground, rear], background);
  assert.equal(hidden.length, foreground.length);
  assert.ok(hidden.every(face => face.attrs.fill === 'blue'));
  const adjacent = { ...rear, points: [[100, 0, .3], [100, 100, .3], [0, 100, .3]] };
  const adjacentFaces = Array.from({ length: 260 }, () => ({ ...adjacent }));
  const edgeOnly = renderer._visibleTransparentFaces([...adjacentFaces, rear], background);
  assert.equal(edgeOnly.length, adjacentFaces.length);
  assert.ok(edgeOnly.every(face => face.points === adjacent.points));
  // These bounding boxes overlap, but only an edge of the transparent triangle separates the faces.
  const disjoint = { ...rear, points: [[130, 40, .3], [90, 70, .3], [120, -30, .3]] };
  const disjointFaces = Array.from({ length: 260 }, () => ({ ...disjoint }));
  const separated = renderer._visibleTransparentFaces([...disjointFaces, rear], background);
  assert.equal(separated.length, disjointFaces.length);
  assert.ok(separated.every(face => face.points === disjoint.points));
  const glyphRenderer = Object.create(renderer);
  glyphRenderer.camera = camera;
  const wallGlyph = [[0, 0, -2], [1, 0, 0], [0, 1, 0]];
  const wallFill = glyphRenderer._projectWallGeometry(wallGlyph, identity, false);
  assert.equal(wallFill.length, 4);
  assert.equal(wallFill.filter(point => point[2] === -1).length, 2);
  const wallOutline = glyphRenderer._projectWallGeometry(wallGlyph.slice(0, 2), identity, true);
  assert.equal(wallOutline.length, 2);
  assert.equal(wallOutline[0][2], -1);
  const wallBounds = [[0, 0, -1], [1, 1, 1]];
  const wideGlyph = [[-2, .25, 0], [.75, .25, 0], [.75, .75, 0]];
  const clippedGlyph = glyphRenderer._projectWallGeometry(wideGlyph, identity, false, wallBounds);
  assert.equal(clippedGlyph.length, 4);
  assert.equal(clippedGlyph.filter(point => point[0] === 50).length, 2);
  const clippedLine = glyphRenderer._projectDepthClippedPolygon([
    [0, 0, -2, 1], [2, 0, 0, 1], [2, 1, 0, 1], [0, 1, -2, 1]
  ]);
  assert.equal(clippedLine.length, 4);
  assert.ok(clippedLine.every(([x]) => x >= 100));
  assert.equal(clippedLine.filter(point => point[2] === -1).length, 2);
  glyphRenderer.camera = { ...camera, model: [...identity.slice(0, 12), .0001, -.0002, .00005, -.25] };
  assert.deepEqual(Array.from(glyphRenderer._axisClipCoordinates([0, 0, 0])), [1, -2, .5, 1]);
  for(const kind of ['data-jslab-scatter-line', 'data-jslab-surface-contour']) {
    renderer.primitives = [opaque, { tag: 'path', points: [[10, 10, .3], [60, 10, .1]],
      depth: .2, attrs: { stroke: 'purple', 'stroke-width': 2, [kind]: '' } }];
    const line = renderer._visibilityOrder()[1];
    assert.equal(line.attrs.fill, 'purple');
    assert.ok(line.attrs.d.includes('35.000'));
    assert.ok(!line.attrs.d.includes('10.000,9.000'));
  }
  const samePaint = Array.from({ length: 300 }, (_, i) => ({
    ...opaque, attrs: { fill: 'red', opacity: 1, points: i % 2 ? '0,0 1,1 1,0' : '0,0 1,0 1,1' }
  }));
  renderer.primitives = [...samePaint, renderer.primitives[1]];
  const dense = renderer._visibilityOrder();
  assert.equal(dense.at(-1).attrs.fill, 'purple');
  assert.ok(dense.at(-1).attrs.d.includes('35.000'));
  const merged = renderer._mergeSolidFaces(samePaint);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].tag, 'path');
  assert.equal(merged[0].attrs.stroke, null);
  const meshOutline = renderer._meshOutline([
    { points: [[0, 0], [4, 0], [4, 4]] },
    { points: [[0, 0], [0, 4], [4, 4]] }
  ]);
  assert.equal(meshOutline, 'M0.000,0.000L4.000,0.000L4.000,4.000L0.000,4.000Z');
  const outer = [[0, 0], [4, 0], [4, 4], [0, 4]];
  const inner = [[1, 1], [3, 1], [3, 3], [1, 3]];
  const ring = outer.flatMap((corner, i) => {
    const next = (i + 1) % outer.length;
    return [{ points: [corner, outer[next], inner[next]] },
      { points: [corner, inner[next], inner[i]] }];
  });
  assert.equal(renderer._meshOutline(ring),
    'M0.000,0.000L4.000,0.000L4.000,4.000L0.000,4.000Z' +
    'M3.000,1.000L1.000,1.000L1.000,3.000L3.000,3.000Z');
  const intersecting = { ...opaque, points: [[0, 0, .1], [100, 0, .3], [0, 100, .1]],
    attrs: { fill: 'blue', opacity: 1 } };
  renderer.primitives = [...samePaint, intersecting];
  const opaqueVisible = renderer._visibilityOrder();
  assert.equal(opaqueVisible.length, 2);
  assert.ok(opaqueVisible.every(face => face.attrs.d.includes('50.000')));
  const colors = [];
  const triangleGradient = renderer._triangleGradient;
  renderer._triangleGradient = function(points, values, ...rest) {
    colors.push(values);
    return triangleGradient.call(this, points, values, ...rest);
  };
  renderer._coloredTriangle([[0, 0, 0, 1], [100, 0, 0, .5], [0, 100, 0, .5]],
    [0, 1, 1], scale, [0, 1], '#000', .5, null, 5);
  assert.equal(colors.length, 2);
  assert.equal(colors[0][1], 1 / 3);
  assert.equal(colors[1][0], 1 / 3);
  renderer.camera = camera;
  const bounds = [[0, -1, -1], [1, 1, 1]];
  const world = [[-1, 0, 0], [.5, -.5, 0], [.5, .5, 0]];
  const triangles = renderer._clipTriangle(world, world.map(point => renderer._project(point)), [-1, .5, .5], bounds);
  assert.equal(triangles.length, 2);
  for(const [points, values] of triangles) {
    assert.ok(points.every((point, i) => point[0] >= 50 && Math.abs((point[0] - 50) / 50 - values[i]) < 1e-9));
  }
  const ends = renderer._clipSegment([2, 0, 0], [-2, 0, 0], bounds);
  assert.equal(ends[0][0], 100);
  assert.equal(ends[1][0], 50);
  const close = [[0, .5, -2], [-.5, 0, 0], [.5, 0, 0]];
  const near = renderer._clipTriangle(close, close, [-2, 0, 0], null);
  assert.equal(near.length, 2);
  assert.ok(near.flatMap(([points]) => points).every(point => point[2] >= -1));
  assert.equal(renderer._clipSegment([0, 0, -2], [0, 0, 0], null)[0][2], -1);
}, 'runtime-plot-mesh');

exports.MODULE_TESTS = tests;
