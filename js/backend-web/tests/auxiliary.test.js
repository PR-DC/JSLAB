/**
 * @file Real browser figure and serial window component startup
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { addFigureScriptTest } = require('../../../tester/fixtures/plot-renderer');
const { webTest, webTestWithTimeout } = require('./browser-test-utils');
var tests = new PRDC_JSLAB_TESTS();

if(globalThis.gui_test_app) {
  tests.add('The standalone Web figure page renders its plot and toggles the figure menu', async function(assert) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const url = new URL('html/figure.html', gui_base).href;
    const wid = await command.runWorkspaceTest({
      name: 'navigate an actual managed window to the shipped Web figure page',
      return_value: true,
      fun: async function(assert, url) {
        await openWebpage(url);
        const window = getCurrentWindow();
        assert.ok(window?.wid);
        return window.wid;
      }
    }, assert, url);
    try {
      await command.withManagedWindow(wid, 'Standalone Web figure', async surface => {
        await surface.waitFor(() => typeof plot !== 'undefined' && plot.plot_cont?.data?.[0]?.x?.length === 6,
          'the Web figure page draws its chart', 15000);
        assert.deepEqual(await surface.evaluate(() => plot.plot_cont.data[0].y), [0, 1.5, 1, 2.75, 2.1, 3.5]);
        const toggle = '#figure-menu-button';
        const menu = '#figure-menu-container';
        await surface.click(toggle);
        await surface.waitFor((toggle, menu) => document.querySelector(toggle).classList.contains('active') &&
          document.querySelector(menu).getBoundingClientRect().height > 20, 'the menu expands visibly', 5000, toggle, menu);
        await surface.click(toggle);
        await surface.waitFor((toggle, menu) => !document.querySelector(toggle).classList.contains('active') &&
          document.querySelector(menu).getBoundingClientRect().height <= 5, 'the menu collapses again', 5000, toggle, menu);
      });
    } finally {
      await command.runCommand(main, 'if(getWindow(' + wid + ')) await closeWindow(' + wid + ');', 'standalone-web-figure-closed');
    }
  }, { tags: ['gui', 'plot', 'standalone-web-figure'], gui_requires: ['web-standalone-figure-page'], timeout_ms: 50000 });

  addFigureScriptTest(tests, 'Uneven lit surface grid shares a vector clip', async function(assert, viewer, _observe, images) {
    const axis = { range: [-1, 1], visible: false };
    const grid = Array.from({ length: 18 }, (_, i) => i < 9 ? -.98 + i * .07 : .42 + (i - 9) * .07);
    await viewer.newPlot({}, [{
      type: 'surface', x: grid, y: grid, z: grid.map(() => grid.map(() => 0)),
      surfacecolor: grid.map(() => grid), colorscale: 'Viridis', showscale: false,
      lightposition: { x: -.1978708, y: -.2112437, z: .3333467 },
      lighting: { ambient: .25, diffuse: .85, specular: 0 }
    }], { width: 500, height: 400, scene: { aspectmode: 'cube',
      camera: { eye: { x: 0, y: 0, z: .028 }, up: { x: 0, y: 1, z: 0 } },
      xaxis: axis, yaxis: axis, zaxis: axis
    } });
    const svg = await images.comparePlotExports(window, 'Uneven lit surface grid with shared clipping', 500, 400, .27, .0015, 5);
    const doc = new DOMParser().parseFromString(decodeURIComponent(svg.slice(svg.indexOf(',') + 1)), 'image/svg+xml');
    const clips = [...doc.querySelectorAll('clipPath[id*="-mesh-"]')];
    const references = new Set([...doc.querySelectorAll('[clip-path]')].map(node => node.getAttribute('clip-path')));
    assert.equal(clips.length, 1);
    assert.ok(references.has('url(#' + clips[0].id + ')'), 'The shared clip is referenced by the exported surface');
    await viewer.restyle({
      surfacecolor: [grid.map(y => grid.map(x => x + .7 * y))],
      lighting: { ambient: 1, diffuse: 0, specular: 0 }
    });
    await viewer.relayout({ 'scene.camera.eye': { x: .012, y: 0, z: .065 } });
    const close = await images.comparePlotExports(window, 'Camera-clipped colorscale surface', 500, 400, .15);
    assert.ok(close.length < 150000, 'Gradient subdivision is limited to faces near the viewport');
  }, { tags: ['gui', 'plot', 'plot-vector-visual-parity'] });

  addFigureScriptTest(tests, 'mixed Plotly figures retain vector traces when resized', async function(assert, viewer, _observe, images) {
    const readSvg = async () => {
      const url = await viewer.toImage('svg', [500, 400]);
      return new DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml');
    };
    await viewer.newPlot({}, [
      { type: 'scatter3d', mode: 'lines+markers', x: [0, 1], y: [0, 1], z: [0, 1] },
      { type: 'mesh3d', x: [0, 1, 0], y: [0, 0, 1], z: [0, 0, 0], i: [0], j: [1], k: [2], scene: 'scene2' },
      { x: [0, 1], y: [0, 1], mode: 'lines', type: 'scattergl', line: { width: 4 } },
      { theta: [5, 80, 200], r: [.65, .7, .55], mode: 'markers', type: 'scatterpolargl' }
    ], {
      width: 500, height: 400, scene: { domain: { x: [0, .48], y: [.5, 1] } },
      scene2: { domain: { x: [.52, 1], y: [.5, 1] } },
      xaxis: { domain: [0, .48] }, yaxis: { domain: [0, .4] },
      polar: { domain: { x: [.52, 1], y: [0, .4] } }
    });
    const container = viewer.plot_cont;
    const mixed = await readSvg();
    assert.equal(mixed.querySelectorAll('[data-jslab-vector-3d]').length, 2);
    assert.ok(mixed.querySelector('.scatterlayer path'), 'The mixed figure retains its 2D trace');
    const line = mixed.querySelector('.scatterlayer path.js-line').getAttribute('d');
    const [line_x, line_y] = line.match(/^M([^,]+),([^L]+)/).slice(1).map(Number);
    const { xaxis, yaxis } = container._fullLayout;
    assert.ok(Math.abs(Math.hypot(line_x - xaxis.d2p(0), line_y - yaxis.d2p(0)) - 2) < .02,
      'The solid WebGL line retains its endpoint cap');
    assert.ok(mixed.querySelector('.polarlayer .scatterlayer path'), 'The mixed figure retains its polar trace');
    assert.equal(mixed.querySelector('image, foreignObject, parsererror'), null);
    const scatter = container._fullLayout.scene._scene.traces[container._fullData[0].uid].scatterPlot;
    scatter.highlightScale = 2.4;
    scatter.highlight({ index: 1 });
    const resizedUri = await images.comparePlotExports(window, 'Resized mixed figure with a highlighted 3D marker', 640, 520, .9, .02);
    const resized = new DOMParser().parseFromString(decodeURIComponent(resizedUri.slice(resizedUri.indexOf(',') + 1)), 'image/svg+xml');
    assert.equal(resized.documentElement.getAttribute('viewBox'), '0 0 640 520');
    assert.equal(resized.querySelectorAll('[data-jslab-vector-3d]').length, 2);
    assert.equal(resized.querySelector('image, foreignObject, parsererror'), null);
    await viewer.restyle({ visible: 'legendonly' }, [1]);
    const hidden = await readSvg();
    const viewports = hidden.querySelectorAll('[data-jslab-vector-3d]');
    assert.equal(viewports.length, 2);
    assert.equal(viewports[1].querySelector('[data-jslab-geometry]').childElementCount, 0);
    assert.equal(container._fullLayout.width, 500);
    assert.equal(container._fullLayout.height, 400);
    assert.equal(container.data[2].type, 'scattergl');
    assert.equal(container.data[3].type, 'scatterpolargl');
  }, { tags: ['gui', 'plot', 'plot-vector-visual-parity'], timeout_ms: 120000 });
}

/** Runs the export assertions in a real figure opened through the Command Window. */
function addVectorFigureTest(name, scenario) {
  if(!globalThis.gui_test_app) return;
  addFigureScriptTest(tests, name, scenario, {
    tags: ['gui', 'plot', 'plot-vector-visual-parity'], timeout_ms: 120000
  });
}

addVectorFigureTest('Plotly legend fits Latin Modern text at different font sizes', async function(assert, viewer) {
  const label = 'Aerodynamic moment coefficient WMWMWM';
  const sizes = [12, 18, 28, 40];

  await viewer.newPlot({}, [
    { x: [0, 1], y: [0, 1], name: label, mode: 'lines' },
    { x: [0, 1], y: [1, 0], name: 'Reference response', mode: 'lines' }
  ], {
    width: 720,
    height: 420,
    showlegend: true,
    font: { family: 'LatinModern', size: sizes[0] },
    legend: {
      font: { family: 'LatinModern', size: sizes[0] },
      borderwidth: 1,
      borderpad: 4
    }
  }, { staticPlot: true });

  await document.fonts.ready;
  const container = viewer.plot_cont;

  for(const size of sizes) {
    await viewer.relayout({
      'font.family': 'LatinModern',
      'font.size': size,
      'legend.font.family': 'LatinModern',
      'legend.font.size': size
    });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const background = container.querySelector('g.legend rect.bg');
    const texts = Array.from(container.querySelectorAll('g.legend text.legendtext'));
    assert.ok(background && texts.length, 'Legend geometry exists at ' + size + 'px');
    const backgroundBox = background.getBBox();
    const textRight = Math.max(...texts.map(text => {
      const box = text.getBBox();
      return box.x + box.width;
    }));
    const backgroundRight = backgroundBox.x + backgroundBox.width;
    assert.ok(textRight <= backgroundRight + 0.5,
      'Latin Modern legend text is cropped at ' + size + 'px. Text right ' +
      textRight + ', background right ' + backgroundRight);
  }
});

addVectorFigureTest('Plotly meshes, scatter and field traces export vector geometry', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var cont = viewer.plot_cont;
  var x = [0,0,0,0,1,1,1,1], y = [0,0,1,1,0,0,1,1], z = [0,1,0,1,0,1,0,1];
  var directions = { x, y, z, u: x.map(() => 1), v: y.map(() => 0), w: z.map(() => 0) };
  var field = { x, y, z, value: x.map((value, i) => value + y[i] + z[i]), isomin: .5, isomax: 2.5 };
  var cases = [
    [{ type: 'scatter3d', x, y, z, mode: 'lines+markers+text',
      text: x.map(String), textposition: 'top center',
      textfont: { color: 'rgba(35,82,160,.35)' },
      line: { dash: 'longdashdot', width: 6, color: z.map((value, i) => value + .1 * i) },
      marker: { line: { color: '#083875', width: 10 } },
      projection: { x: { show: true, scale: 1.4, opacity: .65 } },
      error_x: { type: 'constant', value: .15, visible: true },
      error_y: { type: 'constant', value: .1, visible: true, color: 'rgba(35,82,160,.35)' },
      error_z: { type: 'constant', value: .2, visible: true } }, 'path'],
    [{ type: 'mesh3d', x, y, z, i: [0], j: [1], k: [2] }, 'polygon'],
    [{ type: 'cone', ...directions, u: x.map((_, i) => i + 1), cmin: 1, cmax: 5,
      colorscale: [[0, '#123456'], [1, '#e51738']], lighting: { ambient: 1, diffuse: 0, specular: 0 } }, 'polygon'],
    [{ type: 'streamtube', ...directions }, 'polygon'],
    [{ type: 'isosurface', ...field }, 'polygon'],
    [{ type: 'volume', ...field, surface: { count: 3 }, opacityscale: [[0, 0], [.5, .25], [1, 1]] }, 'polygon']
  ];
  var readSvg = async (size = [500, 400]) => {
    var url = await viewer.toImage('svg', size);
    return new w.DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml');
  };
  for(const [trace, tag] of cases) {
    await w.Plotly.newPlot(cont, [trace], { width: 500, height: 400,
      scene: { xaxis: { ticks: 'outside', showline: true, zeroline: true } } });
    var svg = await readSvg();
    assert.ok(!svg.querySelector('image, foreignObject, parsererror'), trace.type + ' emits a raster-free SVG');
    var geometry = svg.querySelector('[data-jslab-geometry]');
    assert.ok(geometry.querySelector(tag) || tag == 'polygon' && geometry.querySelector('[data-jslab-solid-faces]'),
      trace.type + ' emits vector geometry');
    assert.ok(svg.querySelector('[data-jslab-axis-text] path'), trace.type + ' exports the live axis glyphs');
    assert.ok(svg.querySelector('[data-jslab-axis-lines] path'), trace.type + ' exports the live axis lines');
    if(trace.type == 'cone') {
      assert.ok(geometry.querySelector('[fill="rgb(229,23,56)"]'),
        'cone color reaches the upper bound on the unnormalized magnitude scale');
    }
    if(trace.type == 'volume') {
      assert.ok(svg.querySelector('[data-jslab-vector-3d] linearGradient stop'),
        trace.type + ' interpolates its color scale as a vector gradient');
      assert.ok(svg.querySelector('[data-jslab-vector-3d] linearGradient stop[stop-opacity]'),
        trace.type + ' retains its opacity scale in the vector gradient');
    }
    if(['mesh3d', 'cone', 'streamtube'].includes(trace.type)) {
      var paint = '[data-jslab-geometry] polygon, [data-jslab-geometry] [data-jslab-solid-faces]';
      var attribute = 'fill';
      var beforeLight = svg.querySelector(paint).getAttribute(attribute);
      await w.Plotly.restyle(cont, { 'lighting.ambient': 0, 'lighting.diffuse': 0, 'lighting.specular': 0 });
      svg = await readSvg();
      assert.ok(['rgb(0,0,0)', '#000000'].includes(svg.querySelector(paint).getAttribute(attribute)));
      assert.ok(beforeLight != 'rgb(0,0,0)', trace.type + ' export reflects the live lighting settings');
    }
    if(trace.type == 'scatter3d') {
      assert.ok(svg.querySelector('[data-jslab-scatter-glyph="scatterPlot"]'), 'scatter markers use Plotly glyphs');
      var marker = cont._fullLayout.scene._scene.traces[cont._fullData[0].uid].scatterPlot;
      var [minWidth, maxWidth] = marker.gl.getParameter(marker.gl.ALIASED_LINE_WIDTH_RANGE);
      var outline = svg.querySelector('[data-jslab-scatter-glyph="scatterPlot"][stroke-width]');
      assert.equal(Number(outline.getAttribute('stroke-width')),
        Math.min(maxWidth, Math.max(minWidth, marker.lineWidth * marker.pixelRatio)) / marker.pixelRatio);
      assert.ok(svg.querySelector('[data-jslab-scatter-glyph="textMarkers"][fill="rgb(100,234,255)"]'),
        'scatter labels use Plotly glyphs and preserve their translucent color');
      assert.ok(svg.querySelector('[data-jslab-scatter-projection]'), 'scatter exports wall projections');
      assert.ok(svg.querySelector('[data-jslab-scatter-line]:is([stroke^="url("], [fill^="url("])'),
        'scatter emits colored dash segments with vector gradients');
      for(const axis of 'xyz') {
        assert.ok(svg.querySelector('[data-jslab-error-bar="' + axis + '"]'), 'scatter exports ' + axis + ' error bars');
      }
      assert.ok(svg.querySelector('[data-jslab-error-bar="y"]:is([stroke="rgb(100,234,255)"], [fill="rgb(100,234,255)"])'),
        'translucent error bars preserve their premultiplied framebuffer color');
      var before = svg.querySelector('[data-jslab-geometry] path').getAttribute('d');
      await w.Plotly.relayout(cont, { 'scene.camera.eye': { x: -1.5, y: 1, z: .8 } });
      svg = await readSvg();
      assert.ok(svg.querySelector('[data-jslab-geometry] path').getAttribute('d') != before,
        'vector geometry follows the live camera');
    }
    w.Plotly.purge(cont);
  }
  await w.Plotly.newPlot(cont, [{
    type: 'mesh3d', x: [-.9, .9, 0], y: [-.6, -.6, .9], z: [0, .2, .65],
    i: [0], j: [1], k: [2], vertexcolor: ['#e71722', 'rgb(40,240,55)', [0, 0, 255]],
    lighting: { ambient: 1, diffuse: 0, specular: 0 }
  }], { width: 500, height: 400, scene: { aspectmode: 'cube' } });
  var colored = await readSvg();
  var colors = [...colored.querySelectorAll('[data-jslab-geometry] polygon')].map(node => node.getAttribute('fill'));
  assert.ok(new Set(colors).size > 10, 'mesh interpolates independent vertex colors');
  assert.ok(!colored.querySelector('image, foreignObject, parsererror'), 'vertex colors remain raster-free');
  await w.Plotly.restyle(cont, {
    x: [[-.9, .9, 0]], y: [[-.7, -.7, .85]], z: [[0, .4, .2]],
    vertexcolor: [[[231, 0, 34], [11, 80, 254], [121, 40, 144]]]
  });
  var axis = { range: [-1, 1], visible: false };
  await w.Plotly.relayout(cont, { 'scene.xaxis': axis, 'scene.yaxis': axis, 'scene.zaxis': axis,
    'scene.camera': { eye: { x: 1.2, y: 0, z: 1.55 }, up: { x: 0, y: 1, z: 0 } } });
  var perspectiveUri = await images.comparePlotExports(w, 'Perspective mesh vertex ramp', 500, 400, .06, .002, 3);
  var perspectiveColors = new w.DOMParser().parseFromString(
    decodeURIComponent(perspectiveUri.slice(perspectiveUri.indexOf(',') + 1)), 'image/svg+xml');
  assert.ok(perspectiveColors.querySelector('[data-jslab-geometry] polygon[fill^="url("]'),
    'perspective vertex ramps use vector gradients');
  await w.Plotly.relayout(cont, { 'scene.camera.projection.type': 'orthographic' });
  var rampColors = await readSvg();
  assert.equal(rampColors.querySelectorAll('[data-jslab-geometry] polygon[fill^="url("]').length, 1);
  await w.Plotly.newPlot(cont, [
    { type: 'mesh3d', x: [-.82, .82, 0], y: [-.65, -.65, .72], z: [-.95, .95, 0],
      i: [0], j: [1], k: [2], color: '#067037' },
    { type: 'scatter3d', mode: 'markers+text', x: [.28, -.25], y: [-.3, -.55], z: [.28, -.3],
      text: ['A', 'B'], textposition: 'top center', marker: { size: 25 } }
  ], { width: 500, height: 400, scene: { aspectmode: 'cube',
    camera: { projection: { type: 'orthographic' }, eye: { x: .1, y: .15, z: 2.75 },
      up: { x: 0, y: 1, z: 0 } }, xaxis: { range: [-1, 1] },
    yaxis: { range: [-1, 1] }, zaxis: { range: [-1, 1] } } });
  var clipped = await readSvg();
  assert.ok(clipped.querySelector('[data-jslab-scatter-glyph][clip-path*="glyph-face-"]'),
    'opaque mesh clips overlapping marker and text outlines');
  await w.Plotly.restyle(cont, { opacity: .8, 'marker.opacity': .55 }, [1]);
  var clippedTranslucent = await readSvg();
  assert.ok(clippedTranslucent.querySelector('[data-jslab-scatter-glyph][clip-path*="glyph-face-"]'),
    'opaque mesh also clips translucent markers and text');
  await w.Plotly.restyle(cont, { opacity: 1, 'marker.opacity': 1 }, [1]);
  await w.Plotly.restyle(cont, { opacity: .65 }, [0]);
  var translucentMesh = await readSvg();
  var mixedDepth = translucentMesh.querySelector('[data-jslab-geometry]');
  assert.ok(mixedDepth.firstElementChild.matches('[data-jslab-scatter-glyph]'));
  assert.equal(mixedDepth.lastElementChild.getAttribute('opacity'), '0.65');
  var clippedMesh = mixedDepth.lastElementChild;
  assert.ok((clippedMesh.getAttribute('d') || clippedMesh.querySelector('path')?.getAttribute('d'))?.includes('Z'),
    'mesh is clipped by opaque glyph triangles before blending');
  await w.Plotly.relayout(cont, {
    'scene.bgcolor': 'rgba(27,49,88,.72)',
    'scene.xaxis.showbackground': true,
    'scene.xaxis.backgroundcolor': 'rgba(205,247,188,.45)',
    'scene.xaxis.showgrid': true,
    'scene.xaxis.gridcolor': 'rgba(35,82,160,.35)',
    'scene.xaxis.showticklabels': true,
    'scene.xaxis.tickfont.color': 'rgba(35,82,160,.35)',
    'scene.yaxis.showticklabels': true,
    'scene.yaxis.tickfont.color': 'rgba(90,39,24,.55)'
  });
  var background = await readSvg();
  assert.equal(background.querySelector('[data-jslab-scene-background]').getAttribute('fill-opacity'), '0.72');
  assert.ok(background.querySelector('[data-jslab-axis-background][fill-opacity="0.45"]'),
    'scene walls preserve their framebuffer opacity in SVG');
  assert.ok(background.querySelector('[data-jslab-axis-lines] [fill="rgb(100,234,255)"]'),
    'translucent grid lines preserve their premultiplied framebuffer color');
  assert.ok(background.querySelector('mask[id$="-axis-wall-mask"] path') &&
    background.querySelector('g[mask] [data-jslab-axis-background]'),
    'translucent grid lines replace the covered wall pixels');
  assert.ok(background.querySelector('[data-jslab-axis-lines] g[mask*="axis-line-mask-"] path'),
    'later translucent grid lines replace covered portions of earlier axis lines');
  assert.ok(background.querySelector('[data-jslab-axis-lines][mask*="axis-label-mask"]') &&
    background.querySelector('[data-jslab-axis-text] g[mask*="axis-glyph-mask-"] path'),
    'translucent axis text replaces covered grid lines and earlier glyphs');
  var translucentLabel = background.querySelector('[data-jslab-axis-text] [fill="rgb(100,234,255)"]');
  assert.ok(translucentLabel,
    'translucent axis glyphs preserve their premultiplied framebuffer color');
  assert.ok([...background.querySelectorAll('mask[id$="-axis-wall-mask"] path')].some(path =>
    path.getAttribute('d') === translucentLabel.getAttribute('d')),
  'the wall mask follows the translucent label outline');
  await w.Plotly.newPlot(cont, [{
    type: 'scatter3d', mode: 'lines', x: [-.9, -.7, -.3, null, 0, .25, .53],
    y: [-.6, .5, -.3, null, -.58, .55, -.3], z: [-.4, -.2, 0, null, .2, .4, -.3],
    connectgaps: true, line: { color: '#115781', width: 26 }
  }], { width: 500, height: 400, scene: { aspectmode: 'cube' } });
  var thick = await readSvg();
  var strip = thick.querySelector('[data-jslab-scatter-line][data-jslab-solid-faces]');
  assert.ok(strip && strip.getAttribute('fill') == 'rgb(17,87,129)', 'opaque line joins use the native triangle strip');
  await w.Plotly.newPlot(cont, [
    { type: 'scatter3d', mode: 'markers', x: [-.04], y: [0], z: [.45],
      marker: { size: 55, color: '#e62f50', opacity: .5 } },
    { type: 'scatter3d', mode: 'markers', x: [.04], y: [0], z: [-.45],
      marker: { size: 55, color: '#206aab', opacity: .55 } }
  ], { width: 500, height: 400, showlegend: false, scene: { aspectmode: 'cube',
    camera: { projection: { type: 'orthographic' }, eye: { x: .01, y: .01, z: 2.75 },
      up: { x: 0, y: 1, z: 0 } } } });
  var translucent = await readSvg();
  var markers = [...translucent.querySelectorAll('[data-jslab-scatter-glyph="scatterPlot"]')];
  assert.equal(markers.length, 2);
  assert.equal(markers[0].getAttribute('fill'), 'rgb(230,47,80)');
  assert.equal(markers[1].getAttribute('fill'), 'rgb(32,106,171)');
  await w.Plotly.newPlot(cont, [{
    type: 'mesh3d', x: [-.95, .95, .95, -.95], y: [-.95, -.95, .95, .95], z: [0, 0, 0, 0],
    i: [0, 2], j: [1, 3], k: [2, 0], intensity: [0, 1, 1, 0], coloraxis: 'coloraxis2',
    lighting: { ambient: 1, diffuse: 0, specular: 0 }
  }], { width: 500, height: 400, coloraxis2: {
    cmin: .1, cmax: .9, reversescale: true,
    colorscale: [[0, '#02438c'], [.45, '#02438c'], [.45, '#ec501e'], [1, '#ec501e']]
  }, scene: { aspectmode: 'cube',
    camera: { projection: { type: 'orthographic' }, eye: { x: .13, y: .24, z: 2.75 },
      up: { x: 0, y: 1, z: 0 } },
    xaxis: { range: [-1, 1] }, yaxis: { range: [-1, 1] }, zaxis: { range: [-1, 1] } } });
  var stepped = await readSvg();
  var stops = [...stepped.querySelectorAll('linearGradient[id^="jslab-vector-"] > stop')];
  assert.equal(stops[0].getAttribute('stop-color'), 'rgb(236,80,30)');
  var transition = stops.filter(stop => Math.abs(Number(stop.getAttribute('offset')) - .54) < .02);
  assert.ok(transition.length >= 2 &&
    transition.every((stop, i) => i == 0 || Number(stop.getAttribute('offset')) >
      Number(transition[i - 1].getAttribute('offset'))),
  'mesh gradient reproduces the narrow texture filtering across a stepped scale boundary');
  assert.ok(stepped.querySelector('[data-jslab-solid-faces][fill^="url(#jslab-vector-"]'),
    'coplanar mesh faces share one gradient path even with different starting vertices');
});

addVectorFigureTest('Field trace colors and volume opacity retain filtered steps in SVG', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var field = {
    x: [0, 1, 0, 1, 0, 1, 0, 1], y: [0, 0, 1, 1, 0, 0, 1, 1], z: [0, 0, 0, 0, 1, 1, 1, 1],
    value: [0, 1, 1, 2, 1, 2, 2, 3], cmin: 0, cmax: 3, showscale: false
  };
  var layout = { width: 500, height: 400 };
  await w.Plotly.newPlot(viewer.plot_cont, [{ ...field, type: 'volume', isomin: .5, isomax: 2.5,
    surface: { count: 3 }, opacity: .9, opacityscale: [[0, .02], [.5, .02], [.5, .95], [1, .95]]
  }], layout);
  var svg = await images.comparePlotExports(w, 'Volume at a sharp opacity transition', 500, 400, 1.4, .045);
  var doc = new w.DOMParser().parseFromString(decodeURIComponent(svg.slice(svg.indexOf(',') + 1)), 'image/svg+xml');
  assert.ok(!doc.querySelector('image, foreignObject, parsererror'), 'the volume opacity transition remains vector');
  var colorscale = [[0, '#0033ff'], [.5, '#0033ff'], [.5, '#ff6600'], [1, '#ff6600']];
  await w.Plotly.restyle(viewer.plot_cont, { colorscale: [colorscale], opacityscale: [[[0, .25], [1, .85]]] });
  var colorSvg = await images.comparePlotExports(w, 'Volume at a sharp colorscale transition', 500, 400, .4, .004);
  var colorDoc = new w.DOMParser().parseFromString(decodeURIComponent(colorSvg.slice(colorSvg.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(colorDoc.querySelector('linearGradient stop[stop-opacity]') && !colorDoc.querySelector('image'),
    'the volume keeps vector opacity stops alongside the filtered colors');
  await w.Plotly.newPlot(viewer.plot_cont, [{ ...field, type: 'isosurface', isomin: 1.5, isomax: 1.5,
    surface: { count: 1 }, caps: { x: { show: false }, y: { show: false }, z: { show: false } },
    colorscale,
    lighting: { ambient: 1, diffuse: 0, specular: 0 }
  }], layout);
  var isoSvg = await images.comparePlotExports(w, 'Isosurface at a sharp colorscale transition', 500, 400, .3, .004);
  var isoDoc = new w.DOMParser().parseFromString(decodeURIComponent(isoSvg.slice(isoSvg.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(!isoDoc.querySelector('image, foreignObject, parsererror'), 'the isosurface stays raster-free');
  await w.Plotly.restyle(viewer.plot_cont, { colorscale: [[[0, '#0033ff'], [.5006, '#0033ff'],
    [.501, '#ff6600'], [1, '#ff6600']]] });
  await images.comparePlotExports(w, 'Isosurface at a sub-texel colorscale ramp', 500, 400, .3, .004);
  var directions = { x: field.x, y: field.y, z: field.z, u: field.x.map(() => 1),
    v: field.y.map(() => 0), w: field.z.map(() => 0), cmin: 0, cmax: 2, colorscale, showscale: false,
    lighting: { ambient: 1, diffuse: 0, specular: 0 } };
  await w.Plotly.newPlot(viewer.plot_cont, [{ ...directions, type: 'cone', sizemode: 'absolute', sizeref: .5 }], layout);
  await images.comparePlotExports(w, 'Cones at a sharp colorscale transition', 500, 400, .3, .006);
  await w.Plotly.newPlot(viewer.plot_cont, [{ ...directions, type: 'streamtube', sizeref: .4,
    starts: { x: [0], y: [.5], z: [.5] }
  }], layout);
  await images.comparePlotExports(w, 'Streamtube at a sharp colorscale transition', 500, 400, .3, .006);
});

addVectorFigureTest('Subdivided vertex colors share a mesh silhouette', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var grid = [-.95, -.3, .3, .95];
  var colors = ['#dc4420', '#0cbf22', '#2952f8'];
  var mesh = { type: 'mesh3d', x: [], y: [], z: [], i: [], j: [], k: [], vertexcolor: [],
    lighting: { ambient: 1, diffuse: 0, specular: 0 } };
  for(let row = 0; row < grid.length; row++) {
    for(let col = 0; col < grid.length; col++) {
      mesh.x.push(grid[col]);
      mesh.y.push(grid[row]);
      mesh.z.push(0);
      mesh.vertexcolor.push(colors[(row + 2 * col) % colors.length]);
      if(row < grid.length - 1 && col < grid.length - 1) {
        var index = row * grid.length + col;
        var next_row = index + grid.length;
        mesh.i.push(index, next_row + 1);
        mesh.j.push(next_row, index + 1);
        mesh.k.push(index + 1, next_row);
      }
    }
  }
  var axis = { range: [-1, 1], visible: false };
  await w.Plotly.newPlot(viewer.plot_cont, [mesh], { width: 500, height: 400, scene: { aspectmode: 'cube',
    camera: { eye: { x: 0, y: 0, z: .35 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: axis, yaxis: axis, zaxis: axis
  } });
  var svg = await images.comparePlotExports(w, 'Subdivided vertex-colored faces', 500, 400, .37, .002);
  var doc = new w.DOMParser().parseFromString(decodeURIComponent(svg.slice(svg.indexOf(',') + 1)), 'image/svg+xml');
  var groups = doc.querySelectorAll('[data-jslab-geometry] g[clip-path*="-mesh-"]');
  assert.equal(groups.length, 1);
  assert.equal(groups[0].getAttribute('stroke-width'), '1.5');
  assert.ok(groups[0].querySelector('polygon[stroke^="#"]:not([stroke-width])'),
    'subdivided faces inherit the silhouette stroke width');
  assert.ok(!doc.querySelector('clipPath[id*="-vertex-face-"], image'), 'the mesh uses only the shared vector silhouette');
  await w.Plotly.restyle(viewer.plot_cont, { opacity: .55 });
  var translucent = await images.comparePlotExports(w, 'Translucent subdivided vertex-colored faces', 500, 400, .4, .001);
  var translucentDoc = new w.DOMParser().parseFromString(
    decodeURIComponent(translucent.slice(translucent.indexOf(',') + 1)), 'image/svg+xml');
  assert.equal(translucentDoc.querySelectorAll('[data-jslab-geometry] g[opacity="0.55"][clip-path]').length, 1);
  var rgba = ['rgba(220,68,32,.55)', 'rgba(12,191,34,.55)', 'rgba(41,82,248,.55)'];
  var uniformRgba = mesh.vertexcolor.map(color => rgba[colors.indexOf(color)]);
  var varyingRgba = uniformRgba.map((color, i) => color.replace('.55)', (.5 + .32 * mesh.x[i]) + ')'));
  await w.Plotly.restyle(viewer.plot_cont, { opacity: 1, vertexcolor: [uniformRgba] });
  var vertexAlphaSvg = await images.comparePlotExports(w, 'Mesh with uniform vertex alpha', 500, 400, .4, .001);
  var vertexAlphaDoc = new w.DOMParser().parseFromString(
    decodeURIComponent(vertexAlphaSvg.slice(vertexAlphaSvg.indexOf(',') + 1)), 'image/svg+xml');
  assert.equal(vertexAlphaDoc.querySelectorAll('[data-jslab-geometry] g[opacity="0.55"][clip-path]').length, 1);
  await w.Plotly.restyle(viewer.plot_cont, { vertexcolor: [varyingRgba] });
  var varyingAlphaSvg = await images.comparePlotExports(w, 'Mesh with varying vertex alpha', 500, 400, .6, .001, 5);
  var varyingAlphaDoc = new w.DOMParser().parseFromString(
    decodeURIComponent(varyingAlphaSvg.slice(varyingAlphaSvg.indexOf(',') + 1)), 'image/svg+xml');
  assert.equal(varyingAlphaDoc.querySelectorAll('[data-jslab-geometry] g[mask*="surface-opacity-"]').length, 1);
  await w.Plotly.restyle(viewer.plot_cont, { z: [mesh.y.map(y => .18 * y)] });
  await w.Plotly.relayout(viewer.plot_cont, { 'scene.camera.eye.z': .55 });
  var perspectiveAlphaSvg = await images.comparePlotExports(w, 'Perspective mesh with varying vertex alpha',
    500, 400, .55, .003);
  var perspectiveAlphaDoc = new w.DOMParser().parseFromString(
    decodeURIComponent(perspectiveAlphaSvg.slice(perspectiveAlphaSvg.indexOf(',') + 1)), 'image/svg+xml');
  assert.ok(perspectiveAlphaDoc.querySelector('mask[id*="surface-opacity-"] polygon[fill^="url("]'),
    'independent depth and alpha use a mask made of vector gradients');
  assert.equal(perspectiveAlphaDoc.querySelectorAll('[data-jslab-geometry] g[mask*="surface-opacity-"]').length, 1);
  await w.Plotly.restyle(viewer.plot_cont, {
    opacity: .55, z: [mesh.x.map(x => .18 * x)], intensity: [mesh.x.map((x, i) => (x + 1.5 + .5 * mesh.y[i]) / 3)],
    colorscale: 'Viridis', cmin: 0, cmax: 1, showscale: false
  });
  await w.Plotly.relayout(viewer.plot_cont, { 'scene.camera.eye': { x: .1, y: 0, z: .55 } });
  var intensitySvg = await images.comparePlotExports(w, 'Nonoverlapping translucent intensity mesh', 500, 400, .25, .001);
  var intensityDoc = new w.DOMParser().parseFromString(
    decodeURIComponent(intensitySvg.slice(intensitySvg.indexOf(',') + 1)), 'image/svg+xml');
  var intensityGroups = intensityDoc.querySelectorAll('[data-jslab-geometry] g[opacity="0.55"][clip-path]');
  assert.equal(intensityGroups.length, 1);
  assert.ok(intensityGroups[0].querySelector('[fill^="url("]'), 'the shared opacity group retains vector gradients');
  await w.Plotly.restyle(viewer.plot_cont, { z: [mesh.z], vertexcolor: null, intensity: null, color: '#dc4420' });
  await w.Plotly.relayout(viewer.plot_cont, { 'scene.camera.eye': { x: 0, y: 0, z: .35 } });
  var solidSvg = await images.comparePlotExports(w, 'Solid translucent mesh', 500, 400, .2, .001);
  var solidDoc = new w.DOMParser().parseFromString(decodeURIComponent(solidSvg.slice(solidSvg.indexOf(',') + 1)),
    'image/svg+xml');
  assert.equal(solidDoc.querySelectorAll('[data-jslab-geometry] g[opacity="0.55"] path[data-jslab-solid-faces]').length, 1);
});

addVectorFigureTest('Plotly surfaces export the refined grid with vector lighting and opacity', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var cont = viewer.plot_cont;
  var readSvg = async () => {
    var url = await viewer.toImage('svg', [500, 400]);
    return new w.DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml');
  };
  await w.Plotly.newPlot(cont, [{ type: 'surface', z: [[1, 10], [100, 20]],
    opacityscale: [[0, 0], [.5, .25], [1, 1]] }],
  { width: 500, height: 400, scene: { zaxis: { type: 'log' } } });
  var svg = await readSvg();
  assert.ok(!svg.querySelector('image, foreignObject, parsererror'));
  assert.ok(svg.querySelectorAll('[data-jslab-geometry] polygon').length > 2);
  assert.ok(svg.querySelector('linearGradient[id^="jslab-vector-"] stop[stop-opacity]'));
  var selector = 'linearGradient[id^="jslab-vector-"] stop';
  assert.ok(svg.querySelector(selector).getAttribute('stop-color') !== 'rgb(0,0,0)');
  await w.Plotly.restyle(cont, { 'lighting.ambient': 0, 'lighting.diffuse': 0, 'lighting.specular': 0 });
  svg = await readSvg();
  assert.equal(svg.querySelector(selector).getAttribute('stop-color'), 'rgb(0,0,0)');
  await w.Plotly.newPlot(cont, [{
    type: 'surface', z: [[0, 1, 2, 3], [1, null, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]]
  }], { width: 500, height: 400 });
  var open = await readSvg();
  await w.Plotly.restyle(cont, { connectgaps: true });
  var filled = await readSvg();
  assert.ok(filled.querySelectorAll('[data-jslab-geometry] polygon').length >
    open.querySelectorAll('[data-jslab-geometry] polygon').length, 'surface gap interpolation exports additional faces');
  assert.ok(!filled.querySelector('image, foreignObject, parsererror'), 'interpolated surfaces remain raster-free');
  await w.Plotly.newPlot(cont, [{ type: 'surface', z: [[.95, -.95], [-.95, .95]],
    hidesurface: true, contours: { z: { show: true, highlight: false, start: -.8, end: .8, size: .4,
      color: 'rgba(35,82,160,.35)', project: { z: true } } } }],
  { width: 500, height: 400, hovermode: false });
  const settleContourDraw = () => new Promise(resolve => w.requestAnimationFrame(() => w.requestAnimationFrame(resolve)));
  await settleContourDraw();
  var projected = await readSvg();
  await w.Plotly.restyle(cont, { 'contours.z.project.z': false });
  await settleContourDraw();
  var unprojected = await readSvg();
  const contourLength = svg => [...svg.querySelectorAll('[data-jslab-surface-contour]')]
    .reduce((total, path) => total + path.getTotalLength(), 0);
  const projectedLength = contourLength(projected);
  const unprojectedLength = contourLength(unprojected);
  assert.ok(unprojectedLength > 0 && projectedLength > unprojectedLength,
    `Projected contours should add visible line length (${projectedLength} with projection, ${unprojectedLength} without).`);
  await w.Plotly.newPlot(cont, [{ type: 'surface', z: [[0, 0], [0, 0]],
    surfacecolor: [[0, 1], [0, 1]],
    colorscale: [[0, '#02438c'], [.45, '#02438c'], [.45, '#ec501e'], [1, '#ec501e']],
    lighting: { ambient: 1, diffuse: 0, specular: 0 } }],
  { width: 500, height: 400, scene: { camera: { projection: { type: 'orthographic' } } } });
  var stepped = await readSvg();
  var gradient = 'linearGradient[id^="jslab-vector-"]';
  assert.equal(stepped.querySelectorAll(gradient).length, 1);
  assert.ok(stepped.querySelector(gradient + ' [stop-color="rgb(2,67,140)"]'));
  assert.ok(stepped.querySelector('[data-jslab-geometry] [data-jslab-solid-faces][fill^="url(#jslab-vector-"]'),
    'surface steps share the filtered gradient across the refined grid');
  await w.Plotly.restyle(cont, { colorscale: 'Viridis' });
  var continuous = await readSvg();
  assert.equal(continuous.querySelectorAll(gradient).length, 1);
  assert.ok(continuous.querySelectorAll(gradient + ' > stop').length > 10,
    'continuous surfaces preserve the texture samples in one shared gradient');
  var continuousPath = continuous.querySelector('[data-jslab-geometry] [data-jslab-solid-faces]');
  assert.ok(!continuousPath.parentElement.hasAttribute('clip-path'),
    'a merged surface outline does not also clip its own edge');
  await w.Plotly.restyle(cont, { opacityscale: [[[0, .1], [.45, .2], [.55, .92], [1, .98]]] });
  var translucent = await readSvg();
  assert.equal(translucent.querySelectorAll(gradient).length, 1);
  assert.ok(translucent.querySelector(gradient + ' > stop[stop-opacity]'));
  assert.ok(translucent.querySelector('[data-jslab-geometry] [data-jslab-solid-faces][fill^="url(#jslab-vector-"]'),
    'a nonoverlapping translucent grid shares a sampled opacity gradient');
  await w.Plotly.relayout(cont, { 'scene.camera': {
    projection: { type: 'perspective' }, eye: { x: 1.4, y: 0, z: 2.1 }, up: { x: 0, y: 1, z: 0 }
  } });
  var perspective = await readSvg();
  assert.equal(perspective.querySelectorAll(gradient).length, 1);
  assert.ok(perspective.querySelector(gradient + ' > stop[stop-opacity]'),
    'a perspective grid with depth aligned to the colorscale shares opacity stops');
  var outline = perspective.querySelector('[data-jslab-geometry] [data-jslab-solid-faces]');
  assert.equal(outline.getAttribute('d').match(/M/g).length, 1, 'the shared gradient uses only the outside boundary');
  await w.Plotly.newPlot(cont, [{ type: 'surface', z: [[0, 0], [0, 0]],
    surfacecolor: [[0, 1], [0, 1]],
    colorscale: [[0, '#02438c'], [.35, '#02438c'], [.35, '#ec501e'],
      [.65, '#ec501e'], [.65, '#02438c'], [1, '#02438c']],
    lighting: { ambient: 1, diffuse: 0, specular: 0 } }],
  { width: 500, height: 400 });
  var cyclic = await readSvg();
  assert.ok(cyclic.querySelector('[data-jslab-geometry] :is([fill="rgb(2,67,140)"], [fill="#02438c"])'));
  assert.ok(cyclic.querySelector('[data-jslab-geometry] :is([fill="rgb(236,80,30)"], [fill="#ec501e"])'));
  assert.ok(!cyclic.querySelector('image, foreignObject, parsererror'));
});

addVectorFigureTest('3D surface, contour and projected scatter SVGs stay close to the Plotly PNG', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var cont = viewer.plot_cont;
  var pixels = (url, width, height) => images.plotImagePixels(w, url, width, height);
  var compare = (label, width, height, limit) => images.comparePlotExports(w, label, width, height, limit);
  await w.Plotly.newPlot(cont, [{ type: 'surface', x: [-1, 1], y: [-1, 1], z: [[0, 0], [0, 0]],
    surfacecolor: [[0, 1], [0, 1]], colorscale: 'Viridis',
    opacityscale: [[0, .1], [.45, .2], [.55, .92], [1, .98]],
    lighting: { ambient: 1, diffuse: 0, specular: 0 }, showscale: false
  }], { width: 500, height: 400, scene: { aspectmode: 'cube',
    camera: { eye: { x: 1.4, y: 0, z: 2.1 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: { range: [-1, 1] }, yaxis: { range: [-1, 1] }, zaxis: { range: [-1, 1] }
  } });
  await compare('Resized surface', 650, 510);
  var oldWidth = cont.style.width;
  cont.style.width = '620px';
  assert.equal(cont.clientWidth, 620);
  const exports = [];
  for(const format of ['png', 'svg']) {
    var original = new w.Image();
    const uri = await viewer.toImage(format);
    exports.push(uri);
    original.src = uri;
    await original.decode();
    assert.equal(original.naturalWidth, 500);
    assert.equal(original.naturalHeight, 400);
  }
  await images.comparePlotImages(w, 'Default-size surface under a wider layout', 500, 400, ...exports);
  cont.style.width = oldWidth;
  var axis = { visible: false, range: [-1, 1] };
  await w.Plotly.newPlot(cont, [{ type: 'scatter3d', mode: 'markers',
    x: [-.8, .6, .1], y: [-.5, .3, .6], z: [-.85, .8, .3],
    marker: { size: 26, color: ['#0039ce', '#ef1000', '#05a524'], line: { width: 2, color: '#202020' } },
    projection: { x: { show: true, opacity: .85, scale: 5 }, y: { show: true, opacity: .65, scale: 5 } }
  }], { width: 500, height: 400, scene: { aspectmode: 'cube',
    camera: { eye: { x: -.35, y: -.4, z: 1.45 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: axis, yaxis: axis, zaxis: axis
  } });
  var projectedUrl = await compare('Projected scatter', 500, 400);
  var projectedDoc = new w.DOMParser().parseFromString(decodeURIComponent(projectedUrl.slice(projectedUrl.indexOf(',') + 1)),
    'image/svg+xml');
  var projectedStroke = projectedDoc.querySelector('[data-jslab-scatter-projection][stroke-width]');
  var wallClipId = projectedStroke?.getAttribute('clip-path')?.match(/^url\(#(.+)\)$/)?.[1];
  assert.ok(wallClipId && projectedDoc.getElementById(wallClipId)?.querySelector('polygon'),
    'projected marker outlines are clipped to the axis wall');
  var glyphRenderer = cont._fullLayout.scene._scene.traces[cont._fullData[0].uid].scatterPlot;
  var drawTransparent = glyphRenderer.drawTransparent;
  var ownDraw = Object.hasOwn(glyphRenderer, 'drawTransparent');
  try {
    glyphRenderer.drawTransparent = function(...args) {
      this.clipBounds = [[-.3, -.4, -.5], [.4, .65, .5]];
      return drawTransparent.apply(this, args);
    };
    var limitedUrl = await viewer.toImage('svg', [500, 400]);
    var limitedDoc = new w.DOMParser().parseFromString(decodeURIComponent(limitedUrl.slice(limitedUrl.indexOf(',') + 1)),
      'image/svg+xml');
    var projectionSelector = '[data-jslab-scatter-projection]';
    assert.ok(limitedDoc.querySelectorAll(projectionSelector).length < projectedDoc.querySelectorAll(projectionSelector).length,
      'wall markers follow the projection shader bounds');
  } finally {
    if(ownDraw) {
      glyphRenderer.drawTransparent = drawTransparent;
    } else {
      delete glyphRenderer.drawTransparent;
    }
  }
  await w.Plotly.newPlot(cont, [{ type: 'surface', x: [-1, 1], y: [-1, 1],
    z: [[.95, -.95], [-.95, .95]], hidesurface: true, opacity: .25,
    surfacecolor: [[0, 1], [0, 1]],
    opacityscale: [[0, .1], [.36, .15], [.38, 1], [1, 1]],
    colorscale: [[0, '#02438c'], [.37, '#02438c'], [.37, '#ec501e'], [1, '#ec501e']],
    lighting: { ambient: .3, diffuse: 0, specular: 0 },
    contours: { z: { show: true, color: '#1b348a', highlightcolor: '#ed0934',
      start: -.8, end: .8, size: .4, width: 12,
      project: { z: true } } }
  }], { width: 500, height: 400, scene: { aspectmode: 'cube', camera: { eye: { x: 1.25, y: 1.05, z: .85 } } } });
  var svgUrl = await compare('Contours on a translucent surface', 500, 400, .5);
  var svgDoc = new w.DOMParser().parseFromString(decodeURIComponent(svgUrl.slice(svgUrl.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(svgDoc.querySelector('[data-jslab-surface-contour][opacity="1"]'),
    'fixed contour paint retains its own opacity');
  var unhighlighted = await pixels(await viewer.toImage('png', [650, 510]), 650, 510);
  var scene = cont._fullLayout.scene._scene;
  var surface = scene.traces[cont._fullData[0].uid].surface;
  surface.highlight({ level: [-1, -1, 1], position: [0, 0, .13], dataCoordinate: [0, 0, .13] });
  var viewport = cont._fullLayout._size;
  var live = await pixels(scene.toImage('png'), viewport.w, viewport.h);
  var directPng = await pixels(await viewer.toImage('png', [500, 400]), 500, 400);
  var delta = live.reduce((sum, value, index) => {
    var x = index % (viewport.w * 4);
    var y = Math.floor(index / (viewport.w * 4));
    return sum + Math.abs(value - directPng[((viewport.t + y) * 500 + viewport.l) * 4 + x]);
  }, 0) / live.length;
  assert.ok(delta < .5, 'PNG at the original size reproduces the live highlighted viewport, mean error ' + delta);
  var highlightedSvg = await compare('Highlighted contours', 650, 510);
  var highlightedPng = await pixels(await viewer.toImage('png', [650, 510]), 650, 510);
  var countRed = data => {
    var count = 0;
    for(let i = 0; i < data.length; i += 4) {
      count += Number(data[i] > 180 && data[i + 1] < 100 && data[i + 2] < 130);
    }
    return count;
  };
  assert.ok(countRed(highlightedPng) > countRed(unhighlighted), 'PNG preserves the live highlight after resizing');
  assert.ok(countRed(await pixels(highlightedSvg, 650, 510)) > countRed(unhighlighted),
    'SVG preserves the live highlight after resizing');
  await w.Plotly.addTraces(cont, { type: 'scattergl', x: [0, 1], y: [0, 1], mode: 'markers',
    marker: { color: '#00df00', size: 15 }, showlegend: false });
  await w.Plotly.relayout(cont, { 'scene.domain.x': [.52, 1], 'xaxis.domain': [0, .38] });
  surface = cont._fullLayout.scene._scene.traces[cont._fullData[0].uid].surface;
  surface.highlight({ level: [-1, -1, 1], position: [0, 0, .13], dataCoordinate: [0, 0, .13] });
  var mixedPng = await pixels(await viewer.toImage('png', [500, 400]), 500, 400);
  assert.ok(countRed(mixedPng) > 0, 'mixed PNG retains the highlighted surface');
  assert.ok(mixedPng.some((value, i) => i % 4 === 1 && value > 190 && mixedPng[i - 1] < 20 && mixedPng[i + 1] < 20),
    'mixed PNG retains the 2D WebGL markers');
  var mixedSvg = await viewer.toImage('svg', [500, 400]);
  assert.ok(countRed(await pixels(mixedSvg, 500, 400)) > 0, 'mixed SVG retains the highlighted surface');
});

addVectorFigureTest('3D meshes and surfaces retain spatially varying light in SVG', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var cont = viewer.plot_cont;
  var axis = { range: [-1, 1], visible: false };
  var mesh = { type: 'mesh3d', x: [-.95, .95, -.95], y: [-.85, -.85, .9], z: [0, 0, 0],
    i: [0], j: [1], k: [2], color: '#d5aa86', flatshading: true,
    lightposition: { x: -.3995588, y: -.39375, z: -.9921699 },
    lighting: { ambient: .2, diffuse: 1, specular: 0 }
  };
  var layout = { width: 500, height: 400, scene: { aspectmode: 'cube',
    camera: { projection: { type: 'orthographic' }, eye: { x: 0, y: 0, z: 2.75 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: axis, yaxis: axis, zaxis: axis
  } };
  await w.Plotly.newPlot(cont, [mesh], layout);
  await images.comparePlotExports(w, 'Mesh lit by a nearby point light', 500, 400, .15, .008);
  var smoothMesh = { ...mesh, flatshading: false,
    x: [-.95, .95, -.95, .95], y: [-.85, -.85, .9, .9], z: [0, 0, 0, .9],
    i: [0, 1], j: [1, 3], k: [2, 2]
  };
  await w.Plotly.newPlot(cont, [smoothMesh], layout);
  await images.comparePlotExports(w, 'Smooth normals across adjacent faces', 500, 400, .25);
  await w.Plotly.newPlot(cont, [{ ...smoothMesh, opacity: .55 }, { type: 'mesh3d',
    x: [-.2, .75, .3], y: [-.7, -.5, .5], z: [.35, .35, .35], i: [0], j: [1], k: [2],
    color: '#145193', lighting: { ambient: 1, diffuse: 0, specular: 0 }
  }], { ...layout, showlegend: false });
  var translucent = await images.comparePlotExports(w, 'Lit translucent mesh behind an opaque face', 500, 400, .19);
  var translucentDoc = new w.DOMParser().parseFromString(decodeURIComponent(translucent.slice(translucent.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(translucentDoc.querySelector('[data-jslab-geometry] g[opacity="0.55"][clip-path]'),
    'lighting facets share the opacity of their original face');
  await w.Plotly.newPlot(cont, [{ ...smoothMesh, intensity: [0, .55, .3, 1], colorscale: 'Viridis',
    cmin: 0, cmax: 1, showscale: false
  }], layout);
  await images.comparePlotExports(w, 'Lit mesh with an intensity scale', 500, 400, .3);
  await w.Plotly.restyle(cont, { opacity: .55 });
  var alphaScaleSvg = await images.comparePlotExports(w, 'Lit translucent mesh with an intensity scale', 500, 400, .2);
  var alphaScaleDoc = new w.DOMParser().parseFromString(decodeURIComponent(alphaScaleSvg.slice(alphaScaleSvg.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(alphaScaleDoc.querySelector('[data-jslab-geometry] g[opacity="0.55"] [fill^="url("]'),
    'the translucent face retains its vector gradient');
  await w.Plotly.newPlot(cont, [{ ...smoothMesh, color: undefined,
    vertexcolor: ['#642ca9', '#157aaf', '#217c68', '#dae55d']
  }], layout);
  await images.comparePlotExports(w, 'Lit mesh with vertex colors', 500, 400, .56, .014);
  var specularLayout = { ...layout, scene: { ...layout.scene,
    camera: { ...layout.scene.camera, projection: { type: 'perspective' } }
  } };
  await w.Plotly.newPlot(cont, [{ ...mesh, lightposition: { x: 0, y: -.276241744, z: .994891744 },
    lighting: { ambient: .12, diffuse: 0, specular: 1, roughness: .12, fresnel: 0 }
  }], specularLayout);
  await images.comparePlotExports(w, 'Narrow specular highlight near a mesh edge', 500, 400, .2);
  await w.Plotly.newPlot(cont, [{ ...mesh, lightposition: { x: -.133791128, y: -.182265386, z: .994891744 },
    lighting: { ambient: .12, diffuse: 0, specular: 1, roughness: .045, fresnel: 0 }
  }], specularLayout);
  await images.comparePlotExports(w, 'Narrow specular highlight inside a mesh face', 500, 400, .16);
  var surface = { type: 'surface', x: [-.95, .95], y: [-.85, .9], z: [[0, 0], [0, 0]],
    surfacecolor: [[0, 0], [0, 0]], colorscale: [[0, '#d5aa86'], [1, '#d5aa86']],
    showscale: false, cmin: 0, cmax: 1, lightposition: { x: -.1978708, y: -.2112437, z: .3333467 },
    lighting: { ambient: .2, diffuse: .85, specular: 0 } };
  var surfaceLayout = { width: 500, height: 400, scene: { aspectmode: 'cube',
    camera: { eye: { x: 0, y: 0, z: .025 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: axis, yaxis: axis, zaxis: axis
  } };
  await w.Plotly.newPlot(cont, [surface], surfaceLayout);
  await images.comparePlotExports(w, 'Close-up surface with a nearby light', 500, 400, .9);
  await w.Plotly.newPlot(cont, [{ ...surface, surfacecolor: [[0, 1], [0, 1]],
    colorscale: [[0, '#d5aa86'], [1, '#478aa6']]
  }], surfaceLayout);
  await images.comparePlotExports(w, 'Close-up colorscale surface with a nearby light', 500, 400, .9);
});

addVectorFigureTest('Constant 3D faces at a colorscale step match their sampled texture', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var axis = { range: [-1, 1], visible: false };
  var colorscale = [[0, '#0033ff'], [.5, '#0033ff'], [.5, '#ff6600'], [1, '#ff6600']];
  var lighting = { ambient: 1, diffuse: 0, specular: 0 };
  var layout = { width: 500, height: 400, scene: { aspectmode: 'cube',
    camera: { eye: { x: .55, y: 0, z: 1.5 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: axis, yaxis: axis, zaxis: axis
  } };
  const compareStep = async label => {
    const width = 500;
    const height = 400;
    const png = await viewer.toImage('png', [width, height]);
    const svg = await viewer.toImage('svg', [width, height]);
    const [reference, vector] = await Promise.all([
      images.plotImagePixels(w, png, width, height), images.plotImagePixels(w, svg, width, height)
    ]);
    // Native and software rendering differ at raster edges and in 8-bit color rounding.
    images.comparePlotPixels(label, width, height, reference, vector, .60, .0035, 7);
    let interior = 0;
    let mismatches = 0;
    const offsets = [-8, 8, -width * 8, width * 8];
    for(let y = 2; y < height - 2; y++) {
      for(let x = 2; x < width - 2; x++) {
        const i = (y * width + x) * 4;
        const red = reference[i], green = reference[i + 1], blue = reference[i + 2];
        if(Math.max(red, green, blue) - Math.min(red, green, blue) < 32) continue;
        if(offsets.some(offset => Math.max(Math.abs(red - reference[i + offset]),
          Math.abs(green - reference[i + offset + 1]), Math.abs(blue - reference[i + offset + 2])) > 1)) continue;
        interior++;
        if(Math.max(Math.abs(red - vector[i]), Math.abs(green - vector[i + 1]), Math.abs(blue - vector[i + 2])) > 3) mismatches++;
      }
    }
    assert.ok(interior >= 1000 && mismatches / interior < .001,
      `${label} should retain the sampled step color across the face (${mismatches}/${interior} interior pixels differ).`);
  };
  await w.Plotly.newPlot(viewer.plot_cont, [{ type: 'surface', x: [-.98, .98], y: [-.98, .98],
    z: [[0, 0], [0, 0]], surfacecolor: [[.5, .5], [.5, .5]], cmin: 0, cmax: 1,
    colorscale, lighting, showscale: false
  }], layout);
  await compareStep('Constant surface at a colorscale step');
  await w.Plotly.restyle(viewer.plot_cont, {
    opacityscale: [[[0, .2], [.48, .2], [.52, .9], [1, .9]]],
    lighting: { ambient: .2, diffuse: .85, specular: 0 },
    lightposition: { x: -.1978708, y: -.2112437, z: .3333467 }
  });
  const compareOpacity = label => images.comparePlotExports(w, label, 500, 400, .60, .001, 4);
  await w.Plotly.relayout(viewer.plot_cont, { 'scene.camera.eye': { x: 0, y: 0, z: .025 } });
  var alphaSvg = await compareOpacity('Lit surface at a constant sampled opacity');
  var alphaDoc = new w.DOMParser().parseFromString(decodeURIComponent(alphaSvg.slice(alphaSvg.indexOf(',') + 1)),
    'image/svg+xml');
  assert.equal(alphaDoc.querySelectorAll('[data-jslab-geometry] g[opacity][clip-path]').length, 1);
  await w.Plotly.relayout(viewer.plot_cont, { 'scene.camera.eye.x': .001 });
  var tiltedAlphaSvg = await compareOpacity('Tilted lit surface at constant opacity');
  var tiltedAlphaDoc = new w.DOMParser().parseFromString(
    decodeURIComponent(tiltedAlphaSvg.slice(tiltedAlphaSvg.indexOf(',') + 1)), 'image/svg+xml');
  assert.equal(tiltedAlphaDoc.querySelectorAll('[data-jslab-geometry] g[opacity][clip-path]').length, 1);
  await w.Plotly.restyle(viewer.plot_cont, { opacityscale: null, opacity: .55 });
  var traceAlphaSvg = await compareOpacity('Tilted lit surface with trace opacity');
  var traceAlphaDoc = new w.DOMParser().parseFromString(
    decodeURIComponent(traceAlphaSvg.slice(traceAlphaSvg.indexOf(',') + 1)), 'image/svg+xml');
  assert.equal(traceAlphaDoc.querySelectorAll('[data-jslab-geometry] g[opacity="0.55"][clip-path]').length, 1);
  var mesh = { type: 'mesh3d', x: [-.98, .98, .98, -.98], y: [-.98, -.98, .98, .98], z: [0, 0, 0, 0],
    i: [0, 0], j: [1, 2], k: [2, 3], cmin: 0, cmax: 1, colorscale, lighting, showscale: false };
  await w.Plotly.newPlot(viewer.plot_cont, [{ ...mesh, intensity: [.5, .5, .5, .5] }], layout);
  await compareStep('Constant vertex intensity at a colorscale step');
  await w.Plotly.newPlot(viewer.plot_cont, [{ ...mesh, intensity: [.5, .5], intensitymode: 'cell' }], layout);
  await compareStep('Constant cell intensity at a colorscale step');
});

addVectorFigureTest('occluded translucent surfaces retain seamless SVG gradients', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var cont = viewer.plot_cont;
  var axis = { range: [-1, 1], visible: false };
  var coordinates = Array.from({ length: 13 }, (_, i) => -1 + i / 6);
  var lighting = { ambient: 1, diffuse: 0, specular: 0 };
  await w.Plotly.newPlot(cont, [{ type: 'surface', x: coordinates, y: coordinates,
    z: coordinates.map(() => coordinates.map(() => 0)), surfacecolor: coordinates.map(() => coordinates),
    colorscale: 'Viridis', opacity: .62, showscale: false, lighting
  }, { type: 'mesh3d', x: [-.5, .85, -.1], y: [-.65, -.55, .7], z: [.3, .3, .3],
    i: [0], j: [1], k: [2], color: '#c52940', lighting
  }], { width: 500, height: 400, showlegend: false, scene: { aspectmode: 'cube',
    camera: { projection: { type: 'orthographic' }, eye: { x: 0, y: 0, z: 2.75 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: axis, yaxis: axis, zaxis: axis
  } });
  var svg = await images.comparePlotExports(w, 'Occluded translucent surface', 500, 400, .2);
  var doc = new w.DOMParser().parseFromString(decodeURIComponent(svg.slice(svg.indexOf(',') + 1)), 'image/svg+xml');
  assert.ok(doc.querySelector('path[data-jslab-solid-faces][opacity="0.62"][fill^="url("]'),
    'the visible translucent cells share one vector paint');
  await w.Plotly.newPlot(cont, [{ type: 'surface', x: [-.95, .95], y: [-.85, .9], z: [[0, 0], [0, 0]],
    surfacecolor: [[0, 1], [0, 1]], colorscale: [[0, '#d5aa86'], [1, '#478aa6']], opacity: .55,
    showscale: false, cmin: 0, cmax: 1, lightposition: { x: -.1978708, y: -.2112437, z: .3333467 },
    lighting: { ambient: .2, diffuse: .85, specular: 0 }
  }], { width: 500, height: 400, scene: { aspectmode: 'cube',
    camera: { eye: { x: 0, y: 0, z: .025 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: axis, yaxis: axis, zaxis: axis
  } });
  var litSvg = await images.comparePlotExports(w, 'Close-up lit translucent surface', 500, 400, .5, .002);
  var litDoc = new w.DOMParser().parseFromString(decodeURIComponent(litSvg.slice(litSvg.indexOf(',') + 1)), 'image/svg+xml');
  var litGroups = litDoc.querySelectorAll('[data-jslab-geometry] g[opacity="0.55"][clip-path]');
  assert.equal(litGroups.length, 1);
  assert.ok(litGroups[0].querySelector('[fill^="url("]'), 'the shared opacity group retains its vector gradients');
  await w.Plotly.restyle(cont, { opacity: 1, surfacecolor: [[[0, .4], [0, .4]]],
    opacityscale: [[[0, .55], [.6, .55], [.8, .9], [1, .9]]] });
  var plateauSvg = await images.comparePlotExports(w, 'Lit surface on an opacity plateau', 500, 400, .4, .002);
  var plateauDoc = new w.DOMParser().parseFromString(
    decodeURIComponent(plateauSvg.slice(plateauSvg.indexOf(',') + 1)), 'image/svg+xml');
  assert.equal(plateauDoc.querySelectorAll('[data-jslab-geometry] g[opacity][clip-path]').length, 1);
  await w.Plotly.restyle(cont, { surfacecolor: [[[0, 1], [0, 1]]],
    opacityscale: [[[0, .08], [.48, .12], [.52, .88], [1, .99]]] });
  var rampSvg = await images.comparePlotExports(w, 'Close-up lit surface with an opacity scale', 500, 400, .5);
  var rampDoc = new w.DOMParser().parseFromString(decodeURIComponent(rampSvg.slice(rampSvg.indexOf(',') + 1)), 'image/svg+xml');
  var maskPaint = rampDoc.querySelector('mask[id*="surface-opacity-"] rect').getAttribute('fill');
  var maskStops = [...rampDoc.querySelector(maskPaint.slice(4, -1)).querySelectorAll('stop')];
  assert.ok(new Set(maskStops.map(stop => stop.getAttribute('stop-color'))).size > 1,
    'the surface mask retains varying luminance stops');
  assert.equal(rampDoc.querySelectorAll('[data-jslab-geometry] g[mask*="surface-opacity-"]').length, 1);
  await w.Plotly.restyle(cont, { z: [[[-.012, .012], [-.012, .012]]],
    lightposition: { x: -.2363107, y: -.2522815, z: .2038337 } });
  var tiltedSvg = await images.comparePlotExports(w, 'Tilted lit surface with an opacity scale', 500, 400, .4);
  var tiltedDoc = new w.DOMParser().parseFromString(decodeURIComponent(tiltedSvg.slice(tiltedSvg.indexOf(',') + 1)), 'image/svg+xml');
  assert.ok(tiltedDoc.querySelector('[data-jslab-geometry] g[mask*="surface-opacity-"]'),
    'the tilted surface uses a vector opacity mask in perspective');
  await w.Plotly.relayout(cont, { paper_bgcolor: 'rgba(0,0,0,0)' });
  var transparentPng = await viewer.toImage('png', [500, 400]);
  var transparentSvg = await viewer.toImage('svg', [500, 400]);
  var [pngPixels, svgPixels] = await Promise.all([transparentPng, transparentSvg]
    .map(url => images.plotImagePixels(w, url, 500, 400, null)));
  assert.equal(pngPixels[3], 0);
  assert.equal(svgPixels[3], 0);
  var alphaDifferences = [100, 175, 250, 325, 400].map(x => {
    var index = 4 * (200 * 500 + x) + 3;
    assert.ok(pngPixels[index] > 0 && pngPixels[index] < 255, 'the PNG samples lie inside the opacity ramp');
    return Math.abs(pngPixels[index] - svgPixels[index]);
  });
  assert.ok(Math.max(...alphaDifferences) <= 3,
    'PNG and SVG alpha differences are ' + alphaDifferences.join(', ') + ' across ' +
    tiltedDoc.querySelectorAll('[data-jslab-geometry] g[mask*="surface-opacity-"]').length + ' masked groups');
  await w.Plotly.relayout(cont, { paper_bgcolor: '#fff' });
  await w.Plotly.restyle(cont, {
    z: [[[-.012, -.012], [.012, .012]]], surfacecolor: [[[0, .7], [.3, 1]]],
    opacityscale: [[[0, .08], [.498, .12], [.502, .88], [1, .99]]],
    lightposition: { x: -.1978708, y: -.2112437, z: .3333467 }
  });
  var crossSvg = await images.comparePlotExports(w, 'Lit surface with independent depth and opacity', 500, 400, .4, .002);
  var crossDoc = new w.DOMParser().parseFromString(decodeURIComponent(crossSvg.slice(crossSvg.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(crossDoc.querySelector('mask[id*="surface-opacity-"] polygon[fill^="url("]'),
    'independent surface depth and opacity use subdivided vector masks');
  assert.equal(crossDoc.querySelectorAll('[data-jslab-geometry] g[mask*="surface-opacity-"]').length, 1);
});

addVectorFigureTest('3D axis walls survive camera clipping in SVG export', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var cont = viewer.plot_cont;
  var wall = backgroundcolor => ({ range: [-1, 1], showbackground: true, backgroundcolor });
  await w.Plotly.newPlot(cont, [{ type: 'mesh3d', x: [-.56, .56, 0], y: [-.42, -.42, .6], z: [-.65, -.4, .92],
    i: [0], j: [1], k: [2], color: '#116b76', lighting: { ambient: 1, diffuse: 0, specular: 0 }
  }, { type: 'scatter3d', mode: 'lines', x: [-.3, .4, -.1], y: [-.1, -.15, .2], z: [-.7, -.5, .95],
    line: { width: 9, color: '#da233d' }
  }], { width: 500, height: 400, scene: { aspectmode: 'cube', camera: {
    eye: { x: .06, y: .14, z: .24 }, center: { x: .2, y: .2, z: .2 }, up: { x: 0, y: 1, z: 0 }
  }, xaxis: wall('#efaaaa'), yaxis: wall('#aaddef'), zaxis: wall('#ddeebb') } });
  var svg = await images.comparePlotExports(w, 'Clipped axis walls', 500, 400);
  var doc = new w.DOMParser().parseFromString(decodeURIComponent(svg.slice(svg.indexOf(',') + 1)), 'image/svg+xml');
  assert.ok(doc.querySelector('[data-jslab-axis-background]'), 'visible wall is retained as a polygon');
  var clearGrid = { showbackground: true, backgroundcolor: '#32acdb', showgrid: true,
    gridwidth: 6, gridcolor: 'rgba(0,0,0,0)', zeroline: false };
  await w.Plotly.newPlot(cont, [{ type: 'scatter3d', mode: 'markers',
    x: [0, 1, 0], y: [0, 1, 1], z: [0, 1, 1], marker: { size: 0 }
  }], { width: 500, height: 400, paper_bgcolor: '#eee', scene: {
    bgcolor: '#556677', xaxis: clearGrid, yaxis: clearGrid, zaxis: clearGrid
  } });
  var gridUrl = await images.comparePlotExports(w, 'Transparent grid strokes', 500, 400, 1.25, .025);
  var gridDoc = new w.DOMParser().parseFromString(decodeURIComponent(gridUrl.slice(gridUrl.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(gridDoc.querySelector('[data-jslab-axis-lines] path[fill-opacity="0"]'),
    'zero-alpha grid strokes are retained for the wall mask');
  await w.Plotly.newPlot(cont, [{ type: 'scatter3d', mode: 'markers',
    x: [0, 1, 0], y: [0, 1, 1], z: [0, 1, 1], marker: { color: '#e84963', size: 8 }
  }], { width: 500, height: 400, paper_bgcolor: '#dde9c8', scene: {
    bgcolor: 'rgba(27,49,88,.72)',
    xaxis: { showbackground: true, backgroundcolor: 'rgba(205,247,188,.45)' },
    yaxis: { showbackground: true, backgroundcolor: 'rgba(156,84,240,.55)' },
    zaxis: { showbackground: true, backgroundcolor: 'rgba(243,184,51,.62)' }
  } });
  var backgroundUri = await images.comparePlotExports(w, 'Translucent scene and walls over colored paper',
    500, 400, .6, .013, 15);
  var backgroundDoc = new w.DOMParser().parseFromString(
    decodeURIComponent(backgroundUri.slice(backgroundUri.indexOf(',') + 1)), 'image/svg+xml');
  assert.ok(backgroundDoc.querySelector('[data-jslab-scene-background][fill-opacity="0.72"]'),
    'the scene background uses the WebGL clear alpha');
  assert.equal(backgroundDoc.querySelectorAll('[data-jslab-axis-background]').length, 3);
  assert.ok(!backgroundDoc.querySelector('image'), 'the scene and its walls remain vector geometry');
  var nearAxis = { range: [-1, 1] };
  await w.Plotly.newPlot(cont, [{ type: 'mesh3d', x: [-.56, .56, 0], y: [-.42, -.42, .6], z: [-.65, -.4, .92],
    i: [0], j: [1], k: [2], color: '#116b76', lighting: { ambient: .22, diffuse: 0, specular: 0 }
  }, { type: 'scatter3d', mode: 'lines', x: [-.3, .4, -.1], y: [-.1, -.15, .2], z: [-.7, -.5, .95],
    line: { width: 9, color: '#da233d' }
  }], { width: 500, height: 400, scene: { aspectmode: 'cube',
    camera: { eye: { x: .02, y: .02, z: .36 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: nearAxis, yaxis: nearAxis, zaxis: nearAxis
  } });
  await images.comparePlotExports(w, 'Lighting on a camera-clipped mesh', 500, 400, .4);
});

addVectorFigureTest('3D marker highlights and perspective scaling survive PNG and SVG export', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var cont = viewer.plot_cont;
  var red = async (url, width, height) => {
    var data = await images.plotImagePixels(w, url, width, height);
    var count = 0;
    for(let i = 0; i < data.length; i += 4) {
      count += Number(data[i] > 200 && data[i + 1] < 40 && data[i + 2] < 40);
    }
    return count;
  };
  var axis = { visible: false, range: [-1, 1] };
  await w.Plotly.newPlot(cont, [{ type: 'scatter3d', mode: 'markers',
    x: [-.45, .34], y: [-.4, .5], z: [-.3, .25], marker: { size: 18, color: ['#0000ff', '#ff0000'] }
  }], { width: 500, height: 400, scene: { xaxis: axis, yaxis: axis, zaxis: axis } });
  var marker = cont._fullLayout.scene._scene.traces[cont._fullData[0].uid].scatterPlot;
  marker.highlightScale = 2.4;
  for(const [width, height] of [[500, 400], [650, 510]]) {
    marker.highlight(null);
    var baseline = await red(await viewer.toImage('png', [width, height]), width, height);
    marker.highlight({ index: 1 });
    var svg = await images.comparePlotExports(w, 'Highlighted marker', width, height, .1);
    assert.ok(await red(svg, width, height) > 2 * baseline, 'SVG includes the enlarged marker');
  }
  await w.Plotly.restyle(cont, { 'marker.size': .3 });
  marker = cont._fullLayout.scene._scene.traces[cont._fullData[0].uid].scatterPlot;
  marker.highlight(null);
  marker.useOrtho = false;
  for(const [width, height] of [[500, 400], [650, 510]]) {
    var perspectiveSvg = await images.comparePlotExports(w, 'Depth-scaled marker', width, height, .1);
    assert.ok(await red(perspectiveSvg, width, height) > 1000, 'SVG includes the depth-scaled marker');
  }
  await w.Plotly.newPlot(cont, [{ type: 'mesh3d', x: [-.9, .9, 0], y: [-.8, -.8, .9], z: [0, 0, 0],
    i: [0], j: [1], k: [2], color: '#15629a', lighting: { ambient: 1, diffuse: 0, specular: 0 }
  }, { type: 'scatter3d', mode: 'markers', x: [0], y: [0], z: [0], marker: { size: 25, color: '#ee240c' }
  }], { width: 500, height: 400, showlegend: false, scene: { aspectmode: 'cube',
    camera: { projection: { type: 'orthographic' }, eye: { x: 0, y: 0, z: 2.75 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: axis, yaxis: axis, zaxis: axis
  } });
  var coplanarSvg = await images.comparePlotExports(w, 'Coplanar opaque marker', 500, 400, .2);
  assert.ok(await red(coplanarSvg, 500, 400) > 1000, 'later opaque marker remains visible at the same depth');
  var tiltedMesh = (x, y, color) => ({ type: 'mesh3d', x, y, z: x.map(value => value * -.5),
    i: [0], j: [1], k: [2], color, lighting: { ambient: 1, diffuse: 0, specular: 0 } });
  await w.Plotly.newPlot(cont, [
    tiltedMesh([-.875, .875, -.875], [-.875, -.875, .875], '#15629a'),
    tiltedMesh([-.25, .875, -.25], [-.875, -.875, .25], '#ee240c')
  ], { width: 500, height: 400, showlegend: false, scene: { aspectmode: 'cube',
    camera: { projection: { type: 'orthographic' }, eye: { x: 0, y: 0, z: 2.75 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: axis, yaxis: axis, zaxis: axis
  } });
  await images.comparePlotExports(w, 'Coplanar tilted meshes', 500, 400, .2);
  var lighting = { ambient: 1, diffuse: 0, specular: 0 };
  var patches = { type: 'mesh3d', x: [], y: [], z: [], i: [], j: [], k: [], color: '#454545', lighting };
  for(let i = 0; i < 180; i++) {
    var x = -.95 + i * .01;
    var z = .35 * x * x;
    patches.x.push(x, x + .003, x);
    patches.y.push(-.78, -.78, -.74);
    patches.z.push(z, z + .0021 * x, z);
    patches.i.push(3 * i);
    patches.j.push(3 * i + 1);
    patches.k.push(3 * i + 2);
  }
  var plane = { type: 'mesh3d', x: [-.75, .8, -.75], y: [-.25, -.25, .85], z: [.2, .2, .2],
    i: [0], j: [1], k: [2], color: '#15629a', lighting };
  await w.Plotly.newPlot(cont, [patches, plane, { ...plane, z: [-.8, .8, -.8], color: '#ee240c' }],
    { width: 500, height: 400, showlegend: false, scene: { aspectmode: 'cube',
      camera: { projection: { type: 'orthographic' }, eye: { x: 0, y: 0, z: 2.75 }, up: { x: 0, y: 1, z: 0 } },
      xaxis: axis, yaxis: axis, zaxis: axis
    } });
  await images.comparePlotExports(w, 'Intersecting meshes with an unbalanced plane tree', 500, 400, .12);
});

addVectorFigureTest('clipped solid and dashed 3D lines preserve their SVG geometry', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var cont = viewer.plot_cont;
  var compare = (label, width, height, limit) => images.comparePlotExports(w, label, width, height, limit);
  await w.Plotly.newPlot(cont, [{ type: 'scatter3d', mode: 'lines', connectgaps: true,
    x: [-2.9, -.7, -.3, -.5, null, 0, .25, .53, .7, .9],
    y: [-.6, .5, -.3, .8, null, -.58, .55, -.3, .8, -.55],
    z: [-.4, -.2, 0, .3, null, .2, .4, -.3, .05, .6], line: { color: '#115781', width: 26 }
  }], { width: 500, height: 400, scene: { aspectmode: 'cube',
    xaxis: { range: [-1, 1] }, yaxis: { range: [-1, 1] }, zaxis: { range: [-1, 1] }
  } });
  var stripUrl = await compare('Clipped thick line', 500, 400);
  var stripDoc = new w.DOMParser().parseFromString(decodeURIComponent(stripUrl.slice(stripUrl.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(stripDoc.querySelector('[data-jslab-solid-faces][data-jslab-scatter-line]'),
    'clipped line keeps the projected strip geometry and joins');
  await w.Plotly.newPlot(cont, [{ type: 'scatter3d', mode: 'lines',
    x: [-2.9, -.55, -.3, .1, .4, .8], y: [-.7, .65, -.4, .6, -.55, .65], z: [-.4, .5, .3, -.7, .5, .1],
    line: { width: 28, color: [0, .4, .1, .8, .5, 1], coloraxis: 'coloraxis' }
  }], { width: 500, height: 400, coloraxis: { colorscale: 'Portland', reversescale: true, showscale: false },
    scene: { aspectmode: 'cube', camera: { eye: { x: .3, y: .4, z: 2.2 }, up: { x: 0, y: 1, z: 0 } },
      xaxis: { range: [-1, 1] }, yaxis: { range: [-1, 1] }, zaxis: { range: [-1, 1] } }
  });
  var coloredUrl = await compare('Clipped thick line with per-point colors', 500, 400);
  var coloredDoc = new w.DOMParser().parseFromString(decodeURIComponent(coloredUrl.slice(coloredUrl.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(coloredDoc.querySelector('[data-jslab-scatter-line][fill^="url("]'),
    'per-point color gradients fill the clipped line geometry');
  await w.Plotly.restyle(cont, { 'line.dash': 'longdashdot' });
  var dashedUrl = await compare('Clipped dashed line with per-point colors', 500, 400);
  var dashedDoc = new w.DOMParser().parseFromString(decodeURIComponent(dashedUrl.slice(dashedUrl.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(dashedDoc.querySelector('[data-jslab-scatter-line][fill^="url("]'),
    'dash intervals retain the clipped strip geometry and its color gradients');
  await w.Plotly.restyle(cont, { opacity: .4 });
  var alphaUrl = await compare('Clipped translucent dashed line with per-point colors', 500, 400);
  var alphaDoc = new w.DOMParser().parseFromString(decodeURIComponent(alphaUrl.slice(alphaUrl.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(alphaDoc.querySelector('[data-jslab-scatter-line][fill^="url("][opacity="0.4"]'),
    'the clipped strip retains both color gradients and trace opacity');
  await w.Plotly.restyle(cont, { opacity: 1, 'line.color': 'rgba(35,82,160,.35)', 'line.width': 40 });
  var translucentUrl = await compare('Clipped translucent dashed line', 500, 400);
  var translucentDoc = new w.DOMParser().parseFromString(
    decodeURIComponent(translucentUrl.slice(translucentUrl.indexOf(',') + 1)), 'image/svg+xml');
  assert.ok(translucentDoc.querySelector('polygon[data-jslab-scatter-line][fill="rgb(100,234,255)"]'),
    'translucent dashes retain the projected strip geometry and framebuffer color');
  await w.Plotly.newPlot(cont, [{ type: 'scatter3d', mode: 'lines', x: [-.95, .95], y: [-.15, .25], z: [-.3, .2],
    line: { width: 55, color: ['rgba(0,0,0,0)', 'rgba(40,110,162,.8)'] }
  }], { width: 500, height: 400, scene: { aspectmode: 'cube',
    camera: { eye: { x: .3, y: .4, z: 2.2 }, up: { x: 0, y: 1, z: 0 } },
    xaxis: { range: [-1, 1] }, yaxis: { range: [-1, 1] }, zaxis: { range: [-1, 1] }
  } });
  var fadeUrl = await compare('Line with a fully transparent endpoint', 500, 400);
  var fadeDoc = new w.DOMParser().parseFromString(decodeURIComponent(fadeUrl.slice(fadeUrl.indexOf(',') + 1)),
    'image/svg+xml');
  assert.ok(fadeDoc.querySelector('linearGradient stop[stop-opacity="0"][stop-color^="rgb("]'),
    'fully transparent endpoint uses a valid color on the gradient');
  await w.Plotly.newPlot(cont, [{ type: 'scatter3d', mode: 'markers', x: [-.6, .5], y: [.35, .7], z: [.3, .6],
    error_x: { type: 'data', array: [.45, .3], arrayminus: [.2, .4], symmetric: false,
      color: '#d11b42', width: 12, copy_zstyle: false },
    error_y: { type: 'constant', value: .25, color: '#ab6600', width: 10, copy_zstyle: false },
    error_z: { type: 'constant', value: .2, color: '#007a55', width: 12 }
  }], { width: 500, height: 400, scene: { aspectmode: 'cube',
    xaxis: { range: [-1, 1] }, yaxis: { range: [0, 1] }, zaxis: { range: [0, 1] }
  } });
  await images.comparePlotExports(w, 'Asymmetric 3D error bars and caps', 500, 400);
});

addVectorFigureTest('Mixed 3D figures preserve WebGL dash lengths in SVG', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var data = [{ type: 'scatter3d', mode: 'markers', x: [0, 1], y: [0, 1], z: [0, 1] }];
  for(const [index, dash] of ['dot', 'dash', 'dashdot', 'longdash'].entries()) {
    data.push({ type: 'scattergl', mode: 'lines', x: [0, 1], y: [index, index],
      line: { color: '#ff0000', width: 4, dash } });
  }
  await w.Plotly.newPlot(viewer.plot_cont, data, { width: 680, height: 480,
    margin: { t: 40, b: 40, l: 30, r: 30 }, showlegend: false,
    scene: { domain: { x: [0, .25], y: [0, 1] } },
    xaxis: { domain: [.3, 1], range: [-.1, 1.1], visible: false },
    yaxis: { range: [-.5, 3.5], visible: false }
  });
  var svg = await images.comparePlotExports(w, 'Mixed figure with horizontal WebGL dashes', 680, 480, .35, .008);
  var doc = new w.DOMParser().parseFromString(decodeURIComponent(svg.slice(svg.indexOf(',') + 1)), 'image/svg+xml');
  var patterns = [...doc.querySelectorAll('path.js-line')].map(path => path.style.strokeDasharray.match(/[\d.]+/g).join(','));
  assert.equal(patterns.join('|'), '4,4|16,4|16,4,4,4|32,4');
  assert.ok([...doc.querySelectorAll('path.js-line')].every(path => path.style.strokeDashoffset),
    'each straight line retains its screen-space dash phase');
  var start = Number(doc.querySelector('path.js-line').getAttribute('d').match(/^M([^,]+),/)[1]);
  var x_axis = viewer.plot_cont._fullLayout.xaxis;
  assert.ok(Math.abs(start - (x_axis.d2p(0) - 2)) < .02, 'the export preserves the WebGL half-width endpoint cap');
  await w.Plotly.restyle(viewer.plot_cont, {
    x: [[0, 1], [1, 0], [0, 1], [1, 0]], y: [[-.2, .2], [.8, 1.2], [1.8, 2.2], [2.8, 3.2]]
  }, [1, 2, 3, 4]);
  await images.comparePlotExports(w, 'Mixed figure with diagonal WebGL dashes', 680, 480, .45, .01);
  await w.Plotly.restyle(viewer.plot_cont, {
    x: [[0, .5, 1], [1, .5, 0], [0, .5, 1], [1, .5, 0]],
    y: [0, 1, 2, 3].map(index => [index - .2, index + .22, index - .08])
  }, [1, 2, 3, 4]);
  var bentSvg = await images.comparePlotExports(w, 'Mixed figure with bent WebGL dashes', 680, 480, .45, .01);
  var bentDoc = new w.DOMParser().parseFromString(decodeURIComponent(bentSvg.slice(bentSvg.indexOf(',') + 1)),
    'image/svg+xml');
  assert.equal(bentDoc.querySelectorAll('path.js-line').length, 8);
  await w.Plotly.restyle(viewer.plot_cont, { 'line.shape': ['hv', 'vh', 'hvh', 'vhv'] }, [1, 2, 3, 4]);
  var stepSvg = await images.comparePlotExports(w, 'Mixed figure with stepped WebGL dashes', 680, 480, .4, .01);
  var stepDoc = new w.DOMParser().parseFromString(decodeURIComponent(stepSvg.slice(stepSvg.indexOf(',') + 1)),
    'image/svg+xml');
  assert.equal(stepDoc.querySelectorAll('path.js-line').length, 19);
  var polar = ['dot', 'dash', 'dashdot', 'longdash'].map((dash, index) => ({
    type: 'scatterpolargl', mode: 'lines', theta: [45, 70, 95],
    r: [.9 - index * .15, .85 - index * .15, .9 - index * .15],
    line: { color: '#ff0000', width: 4, dash }
  }));
  await w.Plotly.newPlot(viewer.plot_cont, [data[0], ...polar], { width: 680, height: 480,
    margin: { t: 40, b: 40, l: 30, r: 30 }, showlegend: false,
    scene: { domain: { x: [0, .25], y: [0, 1] } },
    polar: { domain: { x: [.3, 1], y: [0, 1] }, radialaxis: { range: [0, 1], visible: false },
      angularaxis: { visible: false } }
  });
  var polarSvg = await images.comparePlotExports(w, 'Mixed figure with polar WebGL dashes', 680, 480, .4, .01);
  var polarDoc = new w.DOMParser().parseFromString(decodeURIComponent(polarSvg.slice(polarSvg.indexOf(',') + 1)),
    'image/svg+xml');
  assert.equal(polarDoc.querySelectorAll('.polarlayer path.js-line').length, 8);
});

addVectorFigureTest('Mixed 3D figures retain dotted WebGL markers in SVG', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  await w.Plotly.newPlot(viewer.plot_cont, [
    { type: 'scatter3d', mode: 'markers', x: [0, 1], y: [0, 1], z: [0, 1] },
    { type: 'scattergl', mode: 'markers', x: [0, 1], y: [0, 0], marker: {
      symbol: ['circle-dot', 'circle-open-dot'], color: '#d13b56', size: 31, line: { color: '#192c90', width: 3 }
    } }
  ], { width: 680, height: 480, showlegend: false, scene: { domain: { x: [0, .25], y: [0, 1] } },
    xaxis: { domain: [.3, 1], range: [-.3, 1.3] }, yaxis: { range: [-.5, .5] }
  });
  var svg = await images.comparePlotExports(w, 'Mixed figure with dotted WebGL markers', 680, 480, .4, .006);
  var doc = new w.DOMParser().parseFromString(decodeURIComponent(svg.slice(svg.indexOf(',') + 1)), 'image/svg+xml');
  var markers = [...doc.querySelectorAll('g.points path.point')];
  assert.equal(markers.length, 2);
  assert.ok(markers.every(marker => marker.getAttribute('d').startsWith('M17.05,0A') &&
    marker.getAttribute('d').includes('M0.775,0A')), 'both markers use the WebGL outer and inner radii');
  await w.Plotly.restyle(viewer.plot_cont, { 'marker.symbol': [['square-dot', 'diamond-open-dot']] }, [1]);
  var polygons = await images.comparePlotExports(w, 'Mixed figure with dotted WebGL polygons', 680, 480, .4, .006);
  var polygonDoc = new w.DOMParser().parseFromString(decodeURIComponent(polygons.slice(polygons.indexOf(',') + 1)),
    'image/svg+xml');
  var paths = [...polygonDoc.querySelectorAll('g.points path.point')].map(marker => marker.getAttribute('d'));
  assert.equal(paths.length, 2);
  assert.ok(paths[0].startsWith('M17.05,17.05H') && paths[1].startsWith('M22.165,0L') &&
    paths.every(path => path.includes('M0.775,0A')), 'polygon markers use the enlarged outline and circular center');
  await w.Plotly.restyle(viewer.plot_cont, { 'marker.size': [[14, 46]] }, [1]);
  var sizes = await images.comparePlotExports(w, 'Mixed figure with variable-sized dotted markers', 680, 480, .4, .006);
  var sizesDoc = new w.DOMParser().parseFromString(decodeURIComponent(sizes.slice(sizes.indexOf(',') + 1)),
    'image/svg+xml');
  var sizedPaths = [...sizesDoc.querySelectorAll('g.points path.point')].map(marker => marker.getAttribute('d'));
  assert.equal(sizedPaths.length, 2);
  assert.ok(sizedPaths[0].includes('M0.35,0A') && sizedPaths[1].includes('M1.15,0A'),
    'each circular dot scales with its own marker');
  await w.Plotly.restyle(viewer.plot_cont, { 'marker.size': [[100, 900]],
    'marker.sizemode': 'area', 'marker.sizeref': 1, 'marker.sizemin': 15 }, [1]);
  var bubbles = await images.comparePlotExports(w, 'Mixed figure with area-scaled WebGL bubbles', 680, 480, .4, .006);
  var bubblesDoc = new w.DOMParser().parseFromString(decodeURIComponent(bubbles.slice(bubbles.indexOf(',') + 1)),
    'image/svg+xml');
  var bubblePaths = [...bubblesDoc.querySelectorAll('g.points path.point')].map(marker => marker.getAttribute('d'));
  assert.equal(bubblePaths.length, 2);
  assert.ok(bubblePaths[0].includes('M0.375,0A') && bubblePaths[1].includes('M0.75,0A'),
    'bubble diameters preserve both the WebGL area conversion and the minimum size');
  await w.Plotly.restyle(viewer.plot_cont, { 'marker.size': [[9, 49]], 'marker.sizemin': 0 }, [1]);
  await w.Plotly.relayout(viewer.plot_cont, { showlegend: true });
  var legend = [...viewer.plot_cont.querySelectorAll('.legend path.scatterpts')]
    .find(marker => marker.__data__?.trace?.index === 1);
  var legendSvg = await images.comparePlotExports(w, 'Mixed figure with small bubbles and a legend', 680, 480, .4, .006);
  var legendDoc = new w.DOMParser().parseFromString(decodeURIComponent(legendSvg.slice(legendSvg.indexOf(',') + 1)),
    'image/svg+xml');
  assert.equal([...legendDoc.querySelectorAll('.legend path.scatterpts')].at(-1).getAttribute('d'), legend.getAttribute('d'));
});

addVectorFigureTest('overlapping Plotly 3D scenes use separate vector gradients', async function(assert, viewer, _observe, images) {
  const w = window;
  viewer.setCont();
  var cont = viewer.plot_cont;
  var gradientMesh = {
    type: 'mesh3d', i: [0], j: [1], k: [2], x: [-1, 1, 0], y: [-1, -1, 1], z: [0, 0, 0],
    intensity: [0, 1, .5], colorscale: [[0, '#18447a'], [1, '#3aa9f2']]
  };
  await w.Plotly.newPlot(cont, [gradientMesh, { ...gradientMesh, scene: 'scene2',
    colorscale: [[0, '#a82513'], [1, '#f9be56']] }], {
    width: 500, height: 400,
    scene: { domain: { x: [0, 1], y: [0, 1] } },
    scene2: { domain: { x: [0, .5], y: [.5, 1] } }
  });
  var url = await viewer.toImage('svg', [500, 400]);
  var overlapping = new w.DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml');
  var sceneGradients = [...overlapping.querySelectorAll('[data-jslab-vector-3d] linearGradient[id]')];
  var gradientIds = sceneGradients.map(gradient => gradient.id);
  assert.ok(gradientIds.some(id => id.startsWith('jslab-vector-scene-')));
  assert.ok(gradientIds.some(id => id.startsWith('jslab-vector-scene2-')));
  assert.equal(new Set(gradientIds).size, gradientIds.length, 'overlapping scenes have independent gradient references');
  var scene = cont._fullLayout.scene2._scene;
  scene.setViewport({ camera: { ...scene.getCamera(), eye: { x: 2, y: .4, z: 1 } },
    aspectratio: scene.glplot.getAspectratio() });
  var scene_layout = { ...cont.layout.scene2, camera: scene.getCamera() };
  assert.ok(cont.layout.scene2.camera?.eye?.x !== scene_layout.camera.eye.x);
  var png = await viewer.toImage('png', [640, 520]);
  var expected = await w.Plotly.toImage({ data: cont.data, config: cont._context,
    layout: { ...cont.layout, scene: { ...cont.layout.scene, camera: cont._fullLayout.scene._scene.getCamera() },
      scene2: scene_layout } }, { format: 'png', width: 640, height: 520 });
  assert.ok(png === expected, 'resized PNG captures the live camera before Plotly writes it to the input layout');
  var resizedBefore = await viewer.toImage('svg', [640, 520]);
  var before = await viewer.toImage('svg', [500, 400]);
  var resizedAfter = await viewer.toImage('svg', [640, 520]);
  var nativeToImage = w.Plotly.toImage;
  var during;
  try {
    w.Plotly.toImage = async (...args) => {
      var svg = await nativeToImage(...args);
      scene.setViewport({ camera: { ...scene.getCamera(), eye: { x: .2, y: 2, z: 1 } },
        aspectratio: scene.glplot.getAspectratio() });
      scene.glplot.redraw();
      return svg;
    };
    during = await viewer.toImage('svg', [500, 400]);
  } finally {
    w.Plotly.toImage = nativeToImage;
  }
  var geometry = url => {
    var svg = new w.DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml');
    return svg.querySelector('[data-jslab-vector-3d] + [data-jslab-vector-3d]').outerHTML;
  };
  assert.ok(geometry(resizedBefore) === geometry(resizedAfter),
    'resized exports use the same projected camera after exporting another size');
  assert.ok(geometry(during) === geometry(before), 'SVG geometry is captured before the asynchronous native snapshot');
  var liveWidth = cont._fullLayout._size.w;
  cont.layout.margin = { l: 130, r: 105, t: 142, b: 85 };
  var remargined = await viewer.toImage('svg', [500, 400]);
  var remarginedSvg = new w.DOMParser().parseFromString(
    decodeURIComponent(remargined.slice(remargined.indexOf(',') + 1)), 'image/svg+xml');
  var viewport = remarginedSvg.querySelector('[data-jslab-vector-3d]');
  assert.ok(Number(viewport.getAttribute('width')) < liveWidth && !viewport.hasAttribute('viewBox'),
    'changed export margins reproject the scene at the allocated dimensions');
  assert.equal(cont._fullLayout._size.w, liveWidth);
});

tests.add('Closing a managed window releases a pending PDF rasterization without holding worker writes', async function(assert, fixtures) {
  const { main, scriptPath } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const filename = scriptPath('gui-pdf-capture-write.txt');
  const file = JSON.stringify(filename);
  for(const cancel of [false, true]) {
    const wid = await command.runWorkspaceTest({ name: 'open a printable window', return_value: true, fun: async function() {
      const id = openWindow('blank.html');
      const win = getWindow(id);
      await win.ready;
      win.dom.body.textContent = 'Managed window PDF capture';
      return id;
    } }, assert);
    let gate;
    try {
      gate = await fixtures['window-rasterization'](String(wid));
      const complete = cancel ? 'gui-cancelled-window-print' : 'gui-completed-window-print';
      await command.submitCommand(main, [
        '{ const pending = printWindowToPdf(' + JSON.stringify(wid) + ', { pageSize: "A4" });',
        'writeFile(' + file + ', "write while rasterizing");',
        'const result = await pending;',
        'if(' + (cancel ? 'result !== false' : 'String.fromCharCode(...result.slice(0, 5)) !== "%PDF-"') +
          ') throw Error("Unexpected PDF capture result");',
        'disp(' + JSON.stringify(complete) + '); }'
      ].join('\n'));
      await gate.waitCaptured();
      const saved = await main.waitFor(file => jslab_web.fs.existsFileSync(file) && jslab_web.fs.readTextFileSync(file),
        'the worker writes before PDF rasterization completes', 5000, filename);
      assert.equal(saved, 'write while rasterizing');
      assert.equal(await gate.encoded(), 0);
      if(cancel) await main.click('[data-window-id=' + JSON.stringify(String(wid)) + '] .web-window-actions .close');
      else await gate.release();
      await main.waitFor(marker => !win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(element => element.textContent.includes(marker)), 'the PDF capture completes', 10000, complete);
      if(cancel) await gate.release();
      assert.equal(await gate.encoded(), cancel ? 0 : 1);
    } finally {
      await gate?.restore();
      await command.runCommand(main, 'await closeWindow(' + JSON.stringify(wid) + '); if(existFile(' + file + ')) deleteFile(' + file + ');',
        'gui-window-pdf-fixture-removed-' + cancel);
    }
  }
}, { tags: ['gui', 'web', 'web-pdf-rasterization-migration'], gui_requires: ['web-window-rasterization'],
  gui_overrides: ['window-rasterization'], timeout_ms: 45000 });

webTestWithTimeout(tests, 'Web sandbox uses the browser microphone and camera', 45000, async () => {
  const app = GUI.app;
  const source = `var camera = (await getWebcams())[0]; var microphone = (await getMicrophones())[0];
    var preview = await webcam(camera.deviceId); await showAudioWaveform(microphone.deviceId, 512);
    var waveform_window_id = getCurrentWindow().wid;
    var sample = await new Promise(async resolve => {
      var capture = await webcamCapture({ id: camera.deviceId }, (bytes, width, height) => {
        resolve(bytes.byteLength === width * height * 4);
        capture.stop();
      });
    });
    JSON.stringify([camera.kind, microphone.kind, preview.dom.readyState >= 2, sample]);`;
  const output = await app.sandbox_api.evaluate(source);
  GUI.eq(output.value, '["videoinput","audioinput",true,true]');
  const client = app.worker_debugger;
  const tracks = [...client.media.streams].flatMap(stream => stream.getTracks());
  const audio = tracks.filter(track => track.kind === 'audio');
  const audio_contexts = [...client.media.contexts];
  GUI.ok(tracks.some(track => track.kind === 'video' && track.readyState === 'live'));
  GUI.ok(audio.some(track => track.readyState === 'live'));
  GUI.ok(audio_contexts.some(context => context.state !== 'closed'));
  const choose = app.files._showSaveDialog;
  const save = app.files._saveLocalFile;
  let recording;
  try {
    app.files._showSaveDialog = async () => ({ filePath: 'capture.webm' });
    app.files._saveLocalFile = async (_target, blob) => {
      recording = new Uint8Array(await blob.arrayBuffer());
      return true;
    };
    const started = await app.sandbox_api.evaluate(`var recording_test = await startVideoRecording(camera.deviceId,
      { type: 'webcam', mimeType: 'video/webm' }); recording_test.state;`);
    GUI.eq(started.value, 'recording');
    await GUI.wait(() => [...client.media.recordings.values()].some(item => item.chunks.some(chunk => chunk.size > 0)),
      'the camera recorder produces video', 15000);
    const stopped = await app.sandbox_api.evaluate('await recording_test.stopRecording(); recording_test.state;');
    GUI.eq(stopped.value, 'inactive');
    GUI.ok(recording?.length > 4, 'the saved recording contains video');
    GUI.eq(Array.from(recording.slice(0, 4)).join(','), '26,69,223,163');
  } finally {
    app.files._showSaveDialog = choose;
    app.files._saveLocalFile = save;
  }
  const waveform = await app.sandbox_api.evaluate('waveform_window_id;');
  GUI.eq(app.window_manager.close(String(waveform.value)), true);
  await GUI.wait(() => audio.every(track => track.readyState === 'ended') &&
    audio_contexts.every(context => context.state === 'closed'), 'waveform close releases its microphone and audio contexts');
  GUI.ok(tracks.some(track => track.kind === 'video' && track.readyState === 'live'), 'camera survives waveform close');
  await app.sandbox_api.evaluate('resetSandbox();');
  GUI.ok(tracks.every(track => track.readyState === 'ended'));
});

webTest(tests, 'Web capture cleanup releases a live track while frame delivery is stalled', async () => {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  try {
    const started = await client.evaluate(`
      const camera = (await getWebcams())[0];
      var capture_audit_calls = 0;
      var capture_audit_reject;
      let signal_frame;
      const frame_started = new jsl._Promise(resolve => { signal_frame = resolve; });
      await webcamCapture({ id: camera.deviceId }, () => {
        capture_audit_calls++;
        signal_frame();
        return new jsl._Promise((_resolve, reject) => { capture_audit_reject = reject; });
      });
      await frame_started;
      capture_audit_calls;
    `);
    GUI.eq(started.success, true, started.error);
    GUI.eq(started.value, 1);
    const reader = [...client.media.readers.values()][0];
    GUI.ok(reader);
    GUI.eq(reader.track.readyState, 'live');
    const cleaned = await client.evaluate('await jsl.doCleanup(); capture_audit_calls;');
    GUI.eq(cleaned.success, true, cleaned.error);
    GUI.eq(cleaned.value, 1);
    await GUI.wait(() => !client.media.readers.size && reader.track.readyState === 'ended',
      'capture reader and track release');
    const late = await client.evaluate(`
      capture_audit_reject(Error('late frame callback'));
      await new jsl._Promise(resolve => setTimeout(resolve, 20));
      capture_audit_calls;
    `);
    GUI.eq(late.success, true, late.error);
    GUI.eq(late.value, 1);
  } finally {
    client.dispose();
    app.worker_debugger = null;
  }
});

webTest(tests, 'Web capture releases a stalled callback frame after camera disconnect', async function() {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  try {
    const started = await client.evaluate(`
      const camera = (await getWebcams())[0];
      var disconnect_frame, finish_disconnect_callback;
      let frame_started;
      const arrived = new jsl._Promise(resolve => { frame_started = resolve; });
      await webcamCapture({ id: camera.deviceId }, (_bytes, _width, _height, frame) => {
        disconnect_frame = frame;
        frame_started();
        return new jsl._Promise(resolve => { finish_disconnect_callback = resolve; });
      });
      await arrived;
      disconnect_frame.width > 0;
    `);
    GUI.eq(started.success, true, started.error);
    GUI.eq(started.value, true);

    const { track } = [...client.media.readers.values()][0];
    track.stop();
    track.dispatchEvent(new Event('ended'));
    const released = await client.evaluate(`
      const deadline = Date.now() + 2000;
      while(disconnect_frame.width > 0 && Date.now() < deadline) await jsl.inter.waitMSeconds(20);
      const retired_width = disconnect_frame.width;
      finish_disconnect_callback();
      retired_width;
    `);
    GUI.eq(released.success, true, released.error);
    GUI.eq(released.value, 0);
    GUI.eq(client.media.readers.size, 0);
  } finally {
    client.dispose();
    app.worker_debugger = null;
  }
});

webTest(tests, 'Web recording stop settles on cleanup while its save dialog is pending', async () => {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  const original_dialog = app.files._showSaveDialog;
  const original_save = app.files._saveLocalFile;
  let choose, writes = 0;
  try {
    app.files._showSaveDialog = () => new Promise(resolve => { choose = resolve; });
    app.files._saveLocalFile = async () => { writes++; return true; };
    const started = await client.evaluate(`
      const camera = (await getWebcams())[0];
      const recorder = await startVideoRecording(camera.deviceId, { type: 'webcam', mimeType: 'video/webm' });
      var recording_save_audit = recorder.stopRecording();
      true;
    `);
    GUI.eq(started.success, true, started.error);
    await GUI.wait(() => choose, 'pending recording save dialog');
    const stopped = await client.evaluate('await jsl.doCleanup(); await recording_save_audit; true;');
    GUI.eq(stopped.success, true, stopped.error);
    GUI.eq(stopped.value, true);
    GUI.eq(client.media.recordings.size, 0);
    choose({ filePath: 'late-recording.webm' });
    const late = await client.evaluate('await new jsl._Promise(resolve => setTimeout(resolve, 20)); true;');
    GUI.eq(late.success, true, late.error);
    GUI.eq(writes, 0);
  } finally {
    app.files._showSaveDialog = original_dialog;
    app.files._saveLocalFile = original_save;
    choose?.(false);
    client.dispose();
    app.worker_debugger = null;
  }
});

webTest(tests, 'Web recording save aborts a file stream that opens after cleanup', async function() {
  const app = GUI.app;
  const client = await app.runtime._startWorkerDebugger();
  const picker = globalThis.showSaveFilePicker;
  const supported = app.runtime_info.supports_save_picker;
  const actions = [];
  let finish;
  try {
    app.runtime_info.supports_save_picker = true;
    globalThis.showSaveFilePicker = async () => ({
      name: 'retired-recording.webm',
      createWritable() {
        return new Promise(resolve => {
          finish = () => resolve({
            async write() { actions.push('write'); },
            async close() { actions.push('close'); },
            async abort() { actions.push('abort'); }
          });
        });
      }
    });
    const started = await client.evaluate(`
      const camera = (await getWebcams())[0];
      const recorder = await startVideoRecording(camera.deviceId, { type: 'webcam', mimeType: 'video/webm' });
      var retired_recording_save = recorder.stopRecording();
      true;
    `);
    GUI.eq(started.success, true, started.error);
    await GUI.wait(() => finish, 'recording save opening its file');
    const cleaned = await client.evaluate('await jsl.doCleanup(); await retired_recording_save; true;');
    GUI.eq(cleaned.success, true, cleaned.error);
    GUI.eq(client.media.recordings.size, 0);
    finish();
    await GUI.wait(() => actions.length, 'retired recording file settled');
    GUI.eq(actions.join(','), 'abort');
  } finally {
    finish?.();
    client.dispose();
    if(app.worker_debugger === client) app.worker_debugger = null;
    globalThis.showSaveFilePicker = picker;
    app.runtime_info.supports_save_picker = supported;
  }
});

exports.MODULE_TESTS = tests;
