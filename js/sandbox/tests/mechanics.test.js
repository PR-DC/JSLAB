/**
 * @file JSLAB mechanics submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for mechanics test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_MECHANICS_TEST_HELPER {

  /**
   * Handles linspace.
   * @param {*} start Start.
   * @param {*} end End.
   * @param {*} n N.
   * @returns {*}
   */
  static linspace(start, end, n) {
    if(n <= 1) {
      return [start];
    }
    var out = [];
    var step = (end - start) / (n - 1);
    for(var i = 0; i < n; i++) {
      out.push(start + step * i);
    }
    return out;
  }

  /**
   * Handles interp linear.
   * @param {*} x X.
   * @param {*} y Y.
   * @param {*} xq Xq.
   * @returns {*}
   */
  static interpLinear(x, y, xq) {
    return xq.map(function(q) {
      if(q <= x[0]) {
        return y[0];
      }
      if(q >= x[x.length - 1]) {
        return y[y.length - 1];
      }
      for(var i = 0; i < x.length - 1; i++) {
        if(q >= x[i] && q <= x[i + 1]) {
          var t = (q - x[i]) / (x[i + 1] - x[i]);
          return y[i] * (1 - t) + y[i + 1] * t;
        }
      }
      return y[y.length - 1];
    });
  }

  /**
   * Creates mechanics harness.
   * @returns {Object}
   */
  static createMechanicsHarness() {
    var plot_calls = [];
    var title_calls = [];

    var context = {
      Plotly: {
        Icons: {
          camera: {}
        },
        downloadImage: function() {},
        newPlot: function(container, traces, layout, config) {
          plot_calls.push({
            container: container,
            traces: traces,
            layout: layout,
            config: config
          });
        }
      },
      plot_cont: { id: 'plot' },
      setTitle: function(title) {
        title_calls.push(title);
      }
    };

    var jsl = {
      awaitResource: promise => promise,
      inter: {
        lang: {
          string: id => String(id),
          currentString: function(id) {
            return 'LANG_' + id;
          }
        },
        array: {
          maxi: function(values) {
            var max_value = values[0];
            var max_index = 0;
            for(var i = 1; i < values.length; i++) {
              if(values[i] > max_value) {
                max_value = values[i];
                max_index = i;
              }
            }
            return [max_value, max_index];
          },
          linspace: PRDC_JSLAB_SANDBOX_TESTS_MECHANICS_TEST_HELPER.linspace,
          end: function(values) {
            return values[values.length - 1];
          }
        },
        math: {
          interp: PRDC_JSLAB_SANDBOX_TESTS_MECHANICS_TEST_HELPER.interpLinear
        }
      }
    };

    const controller = new AbortController();
    const windows = jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
    const win = { wid: 1, context, _closedSignal: () => controller.signal,
      _rejectClosed: () => controller.abort(), onClosed() {}, close: () => windows._closedWindow(1) };
    windows.open_windows[1] = win;
    windows._openPlotlyWindow = async () => win;
    var mechanics = new PRDC_JSLAB_LIB_MECHANICS(jsl);
    return { mechanics, context, plot_calls, title_calls, windows, controller };
  }
}


const { PRDC_JSLAB_LIB_MECHANICS } = require('../mechanics');
const { PRDC_JSLAB_LIB_WINDOWS } = require('../windows');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('plotBeamDiagrams creates traces, layout and extremum summaries', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_MECHANICS_TEST_HELPER.createMechanicsHarness();
  var data = [{
    x: [0, 1, 2],
    y: [0, 5, 2],
    title: 'Shear',
    xlabel: ['x', 'm'],
    ylabel: ['V', 'kN']
  }];

  var out = await harness.mechanics.plotBeamDiagrams(data, {
    n: 5,
    digits: 1
  });

  assert.equal(out.extrems.length, 1);
  assert.ok(out.extrems[0].includes('Shear'));
  assert.ok(out.extrems[0].includes('V_max = 5.0'));
  assert.equal(out.context, harness.context);

  assert.equal(harness.plot_calls.length, 1);
  assert.equal(harness.plot_calls[0].traces.length, 2);
  assert.equal(harness.plot_calls[0].layout.grid.rows, 1);
  assert.equal(harness.plot_calls[0].config.responsive, true);
  assert.equal(harness.title_calls[0], "LANG_531");
}, { tags: ['unit', 'mechanics'] });

tests.add('closing a beam diagram before Plotly loads resolves without a drawing or error', async function(assert) {
  const { mechanics, windows, plot_calls } = PRDC_JSLAB_SANDBOX_TESTS_MECHANICS_TEST_HELPER.createMechanicsHarness();
  delete windows._openPlotlyWindow;
  windows.openWindow = () => 1;
  let reject_ready;
  windows.getWindow(1).ready = new Promise((_resolve, reject) => { reject_ready = reject; });

  const drawing = mechanics.plotBeamDiagrams([]);
  await windows.closeWindow(1);
  reject_ready(Error('Page load failed after close'));
  assert.equal(await drawing, false);
  assert.equal(plot_calls.length, 0);
}, { tags: ['unit', 'mechanics'] });

tests.add('beam diagram readiness failures are reported while the window is open', async function(assert) {
  const { mechanics, windows, plot_calls } = PRDC_JSLAB_SANDBOX_TESTS_MECHANICS_TEST_HELPER.createMechanicsHarness();
  delete windows._openPlotlyWindow;
  windows.openWindow = () => 1;
  windows.getWindow(1).ready = Promise.reject(Error('Page load failed'));

  await assert.rejects(mechanics.plotBeamDiagrams([]), /Page load failed/);
  assert.equal(windows.getWindow(1), false);
  assert.equal(plot_calls.length, 0);
}, { tags: ['unit', 'mechanics'] });

tests.add('a beam diagram awaits rendering and closes its window on a plot failure', async function(assert) {
  const { mechanics, context, windows, controller } = PRDC_JSLAB_SANDBOX_TESTS_MECHANICS_TEST_HELPER.createMechanicsHarness();
  let fail_draw;
  context.Plotly.newPlot = () => new Promise((_resolve, reject) => { fail_draw = reject; });
  const drawing = mechanics.plotBeamDiagrams([]);
  await Promise.resolve();
  const rejected = assert.rejects(drawing, /Plotly could not draw/);
  fail_draw(Error('Plotly could not draw'));
  await rejected;
  assert.equal(windows.getWindow(1), false);
  assert.equal(controller.signal.aborted, true);
}, { tags: ['unit', 'mechanics'] });

tests.add('a beam diagram closes its unfinished window when preparation throws', async function(assert) {
  const { mechanics, windows, plot_calls } = PRDC_JSLAB_SANDBOX_TESTS_MECHANICS_TEST_HELPER.createMechanicsHarness();
  await assert.rejects(mechanics.plotBeamDiagrams([{ x: [], y: [] }]), TypeError);
  assert.equal(windows.getWindow(1), false);
  assert.equal(plot_calls.length, 0);
}, { tags: ['unit', 'mechanics'] });

tests.add('closing a beam diagram releases the pending draw and ignores a late renderer failure', async function(assert) {
  const { mechanics, context, windows, controller } = PRDC_JSLAB_SANDBOX_TESTS_MECHANICS_TEST_HELPER.createMechanicsHarness();
  let fail_draw;
  context.Plotly.newPlot = () => new Promise((_resolve, reject) => { fail_draw = reject; });
  const drawing = mechanics.plotBeamDiagrams([]);
  await Promise.resolve();
  delete windows.open_windows[1];
  controller.abort();
  assert.equal(await drawing, false);
  fail_draw(Error('The renderer was closed'));
  await new Promise(resolve => setImmediate(resolve));
}, { tags: ['unit', 'mechanics'] });

tests.add('beam diagram export reports live failures and ignores a late rejection after close', async function(assert) {
  const { mechanics, context, plot_calls, windows, controller } =
    PRDC_JSLAB_SANDBOX_TESTS_MECHANICS_TEST_HELPER.createMechanicsHarness();
  const reports = [];
  mechanics.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  let fail_download, downloads = 0;
  context.Plotly.downloadImage = () => {
    downloads++;
    const download = new Promise((_resolve, reject) => { fail_download = reject; });
    void download.catch(() => {});
    return download;
  };
  await mechanics.plotBeamDiagrams([]);
  const { click } = plot_calls[0].config.modeBarButtonsToAdd[0];
  click(context.plot_cont);
  fail_download(Error('Export failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reports, ['Export failed']);

  click(context.plot_cont);
  delete windows.open_windows[1];
  controller.abort();
  fail_download(Error('Export closed'));
  click(context.plot_cont);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(downloads, 2);
  assert.deepEqual(reports, ['Export failed']);
}, { tags: ['unit', 'mechanics'] });

exports.MODULE_TESTS = tests;
