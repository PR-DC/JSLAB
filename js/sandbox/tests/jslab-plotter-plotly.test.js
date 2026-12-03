/**
 * @file JSLAB plotly plotter tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for jslab plotter plotly test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_JSLAB_PLOTTER_PLOTLY_TEST_HELPER {

  /**
   * Creates plotter harness.
   * @returns {Object}
   */
  static createPlotterHarness() {
    var errors = [];
    var jsl = {
      inter: {
        figures: {
          open_figures: {}
        },
        env: {
          error: function(message) {
            errors.push(message);
          }
        },
        lang: {
          string: function(id) {
            return 'LANG_' + id;
          }
        }
      }
    };
    return { plotter: new PRDC_JSLAB_PLOTTER(jsl), errors: errors };
  }
}


const { PRDC_JSLAB_PLOTTER } = require('../jslab-plotter-plotly');
const { PRDC_JSLAB_LIB_COLOR } = require('../color');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('plot reports missing figure id and does not throw', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_PLOTTER_PLOTLY_TEST_HELPER.createPlotterHarness();
  await harness.plotter.plot(123);
  assert.ok(harness.errors[0].includes('LANG_172'));
}, { tags: ['unit', 'plotter'] });

tests.add('automatic trace colors repeat the configured palette and preserve explicit colors', async function(assert) {
  const { plotter } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_PLOTTER_PLOTLY_TEST_HELPER.createPlotterHarness();
  const { jsl } = plotter;
  const color = jsl.inter.color = new PRDC_JSLAB_LIB_COLOR(jsl);
  color.colororder = ['#112233', '#445566'];
  const colors = [];
  const container = {};
  jsl.inter.figures.open_figures[1] = {
    plot: { traces: [{}, { line: { color: '#FFFFFF' } }, {}, {}, {}] },
    dom: { querySelector: () => container, getElementById: () => ({ style: {} }) },
    context: { plot: { plot_cont: container, newPlot(_plot, traces) {
      colors.push(...traces.map(trace => trace.line.color));
      return container;
    } } }
  };

  await plotter.plot(1);
  assert.deepEqual(colors, ['#112233', '#FFFFFF', '#445566', '#112233', '#445566']);
}, { tags: ['unit', 'plotter'] });

tests.add('_is3DFigure detects 3D traces or scene layout keys', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_PLOTTER_PLOTLY_TEST_HELPER.createPlotterHarness();
  assert.equal(
    harness.plotter._is3DFigure({ data: [{ type: 'scatter' }], layout: {} }),
    false
  );
  assert.equal(
    harness.plotter._is3DFigure({ data: [{ type: 'surface' }], layout: {} }),
    true
  );
  assert.equal(
    harness.plotter._is3DFigure({ data: [{ type: 'scatter' }], layout: { scene: {} } }),
    true
  );
}, { tags: ['unit', 'plotter'] });

tests.add('updatePlotLayout waits for font-aware relayout before resizing', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_PLOTTER_PLOTLY_TEST_HELPER.createPlotterHarness();
  var events = [];
  var applied_layout;
  harness.plotter.jsl.inter.color = { colororder: ['#000'] };
  harness.plotter.jsl.inter.figures.open_figures[1] = {
    layout_3d: false,
    plot: {
      traces: [{ x: [0, 1], y: [0, 1] }, { x: [0, 1], y: [1, 0] }],
      options: {
        font: { family: 'LatinModern', size: 28 },
        legend: { font: { family: 'LatinModern', size: 28 } }
      },
      axis_style_val: 'normal',
      lim_update: false
    },
    context: {
      plot: {
        plot_cont: {},
        relayout: async function(layout) {
          events.push('relayout-start');
          await Promise.resolve();
          applied_layout = layout;
          events.push('relayout-end');
        },
        resize: function() {
          events.push('resize');
        }
      }
    }
  };

  await harness.plotter.updatePlotLayout(1);
  assert.deepEqual(events, ['relayout-start', 'relayout-end', 'resize']);
  assert.equal(applied_layout.font.family, 'LatinModern');
  assert.equal(applied_layout.font.size, 28);
  assert.equal(applied_layout.legend.font.family, 'LatinModern');
}, { tags: ['unit', 'plotter'] });

tests.add('plot layout bursts share one pending draw and apply the latest state', async function(assert) {
  const { plotter } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_PLOTTER_PLOTLY_TEST_HELPER.createPlotterHarness();
  const figures = plotter.jsl.inter.figures.open_figures;
  const titles = [];
  let finish;
  const plot = { traces: [], options: {}, title_val: 'first' };
  figures[1] = {
    plot,
    context: { plot: {
      plot_cont: {},
      relayout(layout) {
        titles.push(layout.title.text);
        if(titles.length === 1) return new Promise(resolve => { finish = resolve; });
      },
      resize() {}
    } }
  };
  const pending = plotter.updatePlotLayout(1);
  await Promise.resolve();
  plot.title_val = 'queued';
  const queued = plotter.updatePlotLayout(1);
  assert.ok(queued !== pending);
  try {
    for(let index = 0; index < 100; index++) {
      plot.title_val = 'title ' + index;
      assert.ok(plotter.updatePlotLayout(1) === queued, 'The burst must share the queued promise');
    }
    assert.deepEqual(titles, ['first']);
  } finally {
    finish();
    await pending;
    await queued;
  }
  assert.deepEqual(titles, ['first', 'title 99']);
  plot.title_val = 'next batch';
  await plotter.updatePlotLayout(1);
  assert.deepEqual(titles, ['first', 'title 99', 'next batch']);
}, { tags: ['unit', 'plotter'] });

tests.add('closing a figure during relayout retires late updates and errors', async function(assert) {
  const { plotter } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_PLOTTER_PLOTLY_TEST_HELPER.createPlotterHarness();
  const figures = plotter.jsl.inter.figures.open_figures;
  for(const reject of [false, true]) {
    let finish, resizeCalls = 0;
    const figure = figures[1] = {
      plot: { traces: [], options: {}, lim_update: true },
      context: { plot: {
        plot_cont: {},
        relayout: () => new Promise((resolve, fail) => { finish = reject ? fail : resolve; }),
        resize: () => { resizeCalls++; }
      } }
    };
    const pending = plotter.updatePlotLayout(1);
    await Promise.resolve();
    assert.equal(typeof finish, 'function');
    let replacementDraws = 0;
    const replacement = {
      plot: { traces: [], options: {} },
      context: { plot: {
        plot_cont: {},
        relayout() { replacementDraws++; },
        resize() {}
      } }
    };
    plotter.updatePlotLayout(1);
    figures[1] = replacement;
    await plotter.updatePlotLayout(1);
    assert.equal(replacementDraws, 1);
    finish(Error('figure closed'));
    await pending;
    assert.equal(resizeCalls, 0);
    assert.equal(figure.plot.lim_update, true);
    if(reject) {
      figures[1] = figure;
      const active = assert.rejects(plotter.updatePlotLayout(1), /layout failed/);
      await Promise.resolve();
      finish(Error('layout failed'));
      await active;
    }
  }
}, { tags: ['unit', 'plotter'] });

tests.add('axis limit updates preserve input ranges and combine 3D limits with the camera update', async function(assert) {
  const { plotter } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_PLOTTER_PLOTLY_TEST_HELPER.createPlotterHarness();
  const axes = { xaxis: { range: [-1, 1] }, yaxis: { range: [-2, 2] }, zaxis: { range: [-3, 3] } };
  const bounds = Object.freeze(['auto', 4]);
  for(const layout_3d of [false, true]) {
    const layouts = [];
    plotter.jsl.inter.figures.open_figures[1] = {
      layout_3d,
      plot: { traces: [], options: {}, view_val: [45, 30], xlim_val: bounds, lim_update: true },
      context: { plot: {
        plot_cont: { _fullLayout: layout_3d ? { scene: axes } : axes },
        relayout: layout => layouts.push(layout),
        resize() {}
      } }
    };
    await plotter.updatePlotLayout(1);
    assert.equal(layouts.length, 2);
    const key = layout_3d ? 'scene.xaxis.range' : 'xaxis.range';
    assert.deepEqual(layouts[1][key], [-1, 4]);
    if(layout_3d) assert.ok(layouts[1]['scene.camera.eye']);
    assert.deepEqual(bounds, ['auto', 4]);
  }
}, { tags: ['unit', 'plotter'] });

tests.add('updatePlotLayout preserves the 3D camera revision and applies a finite eye in normal axis mode', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_PLOTTER_PLOTLY_TEST_HELPER.createPlotterHarness();
  var applied_layout, applied_eye, applied_aspect;
  const figure = harness.plotter.jsl.inter.figures.open_figures[1] = {
    layout_3d: true,
    plot: {
      traces: [{ type: 'mesh3d', x: [0], y: [0], z: [0] }],
      options: { uirevision: 'animation-camera' },
      axis_style_val: 'normal',
      view_val: [45, 30],
      lim_update: false
    },
    context: {
      plot: {
        plot_cont: {
          _fullLayout: {
            scene: {
              xaxis: { range: [-1, 1] },
              yaxis: { range: [-1, 1] },
              zaxis: { range: [-1, 1] }
            }
          }
        },
        relayout: async function(layout) {
          if(layout.uirevision) {
            applied_layout = layout;
          }
          if(layout['scene.camera.eye']) {
            applied_eye = layout['scene.camera.eye'];
            applied_aspect = layout['scene.aspectratio'];
          }
        },
        resize: function() {}
      }
    }
  };

  await harness.plotter.updatePlotLayout(1);
  assert.equal(applied_layout.uirevision, 'animation-camera');
  assert.equal(applied_layout.scene.uirevision, 'animation-camera');
  assert.ok(Math.abs(applied_eye.x - Math.sqrt(3 / 8)) < 1e-12);
  assert.ok(Math.abs(applied_eye.y - Math.sqrt(3 / 8)) < 1e-12);
  assert.ok(Math.abs(applied_eye.z - .5) < 1e-12);

  const initial_eye = applied_eye;
  figure.plot.axis_style_val = 'equal';
  const scene = figure.context.plot.plot_cont._fullLayout.scene;
  for(const axis of [scene.xaxis, scene.yaxis, scene.zaxis]) axis.range = [0, 0];
  await harness.plotter.updatePlotLayout(1);
  assert.deepEqual(applied_eye, initial_eye);
  assert.deepEqual(applied_aspect, { x: 1, y: 1, z: 1 });
}, { tags: ['unit', 'plotter'] });

tests.add('native numeric mesh vectors stay one-dimensional when creating a plot', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_PLOTTER_PLOTLY_TEST_HELPER.createPlotterHarness();
  var rendered;
  harness.plotter.jsl.inter.color = { colororder: ['#000'] };
  harness.plotter.jsl.inter.figures.open_figures[1] = {
    plot: { traces: [{ type: 'mesh3d', x: new Float32Array([0, 1, 0]),
      y: new Float64Array([0, 0, 1]), z: new Float32Array([0, 0, 0]),
      i: new Uint32Array([0]), j: new Uint32Array([1]), k: new Uint32Array([2]) }] },
    dom: { querySelector: function() {
      return {};
    }, getElementById: function() {
      return { style: {} };
    } },
    context: { plot: { newPlot: async function(_plot, traces) {
      rendered = traces[0];
    } } }
  };
  await harness.plotter.plot(1);
  assert.equal(rendered.x instanceof Float32Array, true);
  assert.equal(rendered.y instanceof Float64Array, true);
  assert.equal(rendered.x.length, 3);
  assert.deepEqual(Array.from(rendered.x), [0, 1, 0]);
  assert.deepEqual(Array.from(rendered.i), [0]);
}, { tags: ['unit', 'plotter', 'simulate'] });

exports.MODULE_TESTS = tests;
