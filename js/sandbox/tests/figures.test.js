/**
 * @file JSLAB figures submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for figures test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER {

  /**
   * Creates figures harness.
   * @returns {Object}
   */
  static createFiguresHarness() {
    var file_reads = [];
    var jsl = {
      app_path: '/app',
      no_ans: false,
      ignore_output: false,
      inter: {
        env: {
          readFileSync: function(file_path) {
            file_reads.push(file_path);
            return Buffer.from('<html></html>');
          },
          error: function() {}
        }
      }
    };
    jsl.inter.file_system = {
      _writeSaveTarget: async function(target, data) {
        var file_path = typeof target == 'object' ? target.filePath : target;
        return jsl.inter.env.writeFileSync(file_path, data);
      }
    };
    var figures = new PRDC_JSLAB_LIB_FIGURES(jsl);
    return { figures, jsl, file_reads };
  }

  /**
   * Provides window readiness and a separate internal close signal.
   * @param {Promise} [ready] Window readiness.
   * @returns {Object} Window fixture.
   */
  static createWindow(ready = new Promise(() => {})) {
    const closed = new AbortController();
    return { ready, _closedSignal: () => closed.signal, _rejectClosed: () => closed.abort() };
  }
}


const { PRDC_JSLAB_LIB_FIGURES } = require('../figures');
const { PRDC_JSLAB_LIB_DEVICE } = require('../device');
const { PRDC_JSLAB_LIB_GUI } = require('../gui');
const { PRDC_JSLAB_LIB_WINDOWS } = require('../windows');
const { PRDC_JSLAB_PLOTTER } = require('../jslab-plotter-plotly');
const { createWindow } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER;
const { PassThrough } = require('node:stream');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_SVG_TO_PDF } = require('../../other-shared/svg-to-pdf');
var tests = new PRDC_JSLAB_TESTS();

tests.add('PDF exports register and select the bundled Roboto style variants', async function(assert) {
  var { figures, jsl, file_reads } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  figures._registerFonts();
  assert.deepEqual(Object.keys(figures._fonts), [
    'Roboto', 'Roboto-Bold', 'Roboto-Italic', 'Roboto-BoldItalic', 'LatinModern'
  ]);
  assert.ok(file_reads.some(file => file.endsWith('-700italic.ttf')));
  figures._registerFonts();
  assert.equal(file_reads.length, 5);
  figures.open_figures[1] = { dom: { querySelector: () => ({ clientWidth: 500, clientHeight: 400 }) } };
  var events = {};

  /**
   * Simulates the PDF document used by the figure converter.
   */
  class PDFDocument {

    /**
     * Accepts a font registration.
     * @returns {void}
     */
    registerFont() {}

    /**
     * Stores a PDF stream event callback for the test double.
     * @param {string} name Event name.
     * @param {Function} callback Event handler.
     * @returns {void}
     */
    on(name, callback) { events[name] = callback; }

    /**
     * Completes the simulated PDF stream.
     * @returns {void}
     */
    end() { events.end(); }
  }
  var SVGtoPDF = function(doc, data, x, y, options) {
    var choose = options.fontCallback;
    assert.equal(choose('Unavailable, "Roboto", sans-serif', true, true, {}), 'Roboto-BoldItalic');
    assert.equal(choose('serif, Roboto', false, true, {}), 'Times-Italic');
    var font_options = {};
    assert.equal(choose('LatinModern, serif', true, false, font_options), 'LatinModern');
    assert.equal(choose('LatinModernMath, serif', false, false, {}), 'LatinModern');
    assert.equal(font_options.fauxBold, true);
  };
  jsl.inter.env.svgToPdf = (data, width, height, fonts) =>
    PRDC_JSLAB_SVG_TO_PDF.convert(PDFDocument, SVGtoPDF, data, width, height, fonts);
  await figures._svg2pdf(1, '<svg width="500" height="400"/>');
}, { tags: ['unit', 'sandbox', 'figures'] });

tests.add('standalone SVG exports embed their bundled figure fonts', function(assert) {
  var { figures, file_reads } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  var input = '<svg xmlns="http://www.w3.org/2000/svg"><text style="font-family:&quot;Roboto&quot;, serif">' +
    'LatinModern</text></svg>';
  var embedded = figures._embedSvgFonts(input);
  assert.ok(embedded.includes('@font-face{font-family:Roboto;'));
  assert.ok(embedded.includes('data:font/woff2;base64,'));
  assert.ok(embedded.includes('>LatinModern</text>'));
  assert.equal(file_reads.length, 4);
  assert.equal(figures._embedSvgFonts('<svg><text font-family="serif">ok</text></svg>'),
    '<svg><text font-family="serif">ok</text></svg>');
  assert.equal(file_reads.length, 4);
}, { tags: ['unit', 'sandbox', 'figures'] });

tests.add('PDF export preserves literal text that matches a font family', async function(assert) {
  var { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  var svg = '<svg><text font-family="LatinModern, serif">LatinModern</text></svg>';
  figures.open_figures[1] = { context: { plot: {
    toImage: async () => 'data:image/svg+xml,' + encodeURIComponent(svg)
  } } };
  figures._svg2pdf = async (fid, source) => {
    assert.equal(source, svg);
    return Buffer.from('%PDF');
  };
  jsl.inter.env.writeFileSync = (file, data) => {
    assert.equal(file, 'figure.pdf');
    assert.equal(data.toString(), '%PDF');
  };
  await figures.saveFigure(1, 'figure.pdf');
}, { tags: ['unit', 'sandbox', 'figures'] });

tests.add('PDF page dimensions follow the rendered SVG viewport', async function(assert) {
  var { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  figures.open_figures[1] = { dom: { querySelector: () => ({ clientWidth: 800, clientHeight: 600 }) } };
  jsl.inter.env.svgToPdf = async (source, width, height) => [width, height];
  var svg = '<svg width="500" height="400"><path d="M0 0L1 1"/></svg>';
  assert.deepEqual(await figures._svg2pdf(1, svg), [500, 400]);
  assert.deepEqual(await figures._svg2pdf(1, svg, [700, 480]), [700, 480]);
}, { tags: ['unit', 'sandbox', 'figures'] });

tests.add('PDF export preserves a vector gradient opacity mask', async function(assert) {
  var { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  figures.open_figures[1] = { dom: { querySelector: () => ({ clientWidth: 500, clientHeight: 400 }) } };
  figures._registerFonts = () => {};
  figures._fonts = {};
  jsl.inter.env.svgToPdf = (data, width, height, fonts) => PRDC_JSLAB_SVG_TO_PDF.convert(
    require('pdfkit'), require('svg-to-pdfkit'), data, width, height, fonts);
  var svg = `<svg width="500" height="400">
    <defs>
      <linearGradient id="opacity">
        <stop offset="0" stop-color="#1a1a1a"/>
        <stop offset="1" stop-color="#e6e6e6"/>
      </linearGradient>
      <mask id="surface-opacity" x="0" y="0" width="500" height="400" maskUnits="userSpaceOnUse">
        <rect width="500" height="400" fill="url(#opacity)"/>
      </mask>
    </defs>
    <g mask="url(#surface-opacity)"><path d="M0,0H500V400Z" fill="#478aa6"/></g>
  </svg>`;
  var pdf = (await figures._svg2pdf(1, svg)).toString('latin1');
  assert.ok(/\/SMask\s*<</.test(pdf), 'the gradient uses a PDF soft mask');
  assert.ok(!/\/Subtype\s*\/Image\b/.test(pdf), 'the masked surface contains no raster image objects');
}, { tags: ['unit', 'sandbox', 'figures'] });

tests.add('constructor records lazy figure template paths and initializes default state', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  assert.equal(harness.file_reads.length, 0);
  assert.ok(harness.figures._html_figure_path.endsWith('/html/html_figure.html'));
  assert.ok(harness.figures._i_html_figure_path.endsWith('/html/i_html_figure.html'));
  assert.ok(harness.figures._io_html_figure_path.endsWith('/html/io_html_figure.html'));
  assert.equal(harness.figures.active_figure, -1);
  assert.deepEqual(harness.figures.open_figures, {});
}, { tags: ['unit', 'figures'] });

tests.add('updatePlot keeps the requested trace selection', function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  const updates = [];
  figures.active_figure = 1;
  figures.open_figures[1] = { plot: { update: (...args) => updates.push(args) } };
  const traces = [{ x: [1] }];
  figures.updatePlot(traces, [1, 3]);
  assert.deepEqual(updates, [[traces, [1, 3]]]);
  assert.equal(jsl.no_ans, true);
  assert.equal(jsl.ignore_output, true);
}, { tags: ['unit', 'figures'] });

tests.add('a pending figure print cannot suppress output in a newer command or workspace', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  const workspace = new AbortController();
  const execution = jsl.inter.execution = { current: {}, signal: () => workspace.signal };
  let finish;
  figures.active_figure = 1;
  figures.open_figures[1] = { plot: { print: () => new Promise(resolve => { finish = resolve; }) } };
  const background = figures.printFigure('figure');
  execution.current = {};
  finish();
  await background;
  assert.equal(jsl.no_ans, false);
  assert.equal(jsl.ignore_output, false);

  const clearing = figures.printFigure('figure');
  workspace.abort();
  finish();
  await clearing;
  assert.equal(jsl.no_ans, false);
  assert.equal(jsl.ignore_output, false);
}, { tags: ['unit', 'figures'] });

tests.add('figure getters and active/close bookkeeping operate on stored entries', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  harness.figures.open_figures = {
    '1': { win: 'window-1', plot: { id: 'plot-1' } },
    '2': { win: 'window-2' }
  };

  harness.figures._setActiveFigure('1');
  assert.equal(harness.figures.active_figure, '1');
  assert.equal(harness.figures.getFigure('1').win, 'window-1');
  assert.equal(harness.figures.getFigureWindow('2'), 'window-2');
  assert.equal(harness.figures.getFigure('9'), false);
  assert.equal(harness.figures.getPlot('2'), false);
  assert.equal(harness.figures.getAxes('1').id, 'plot-1');
  assert.equal(harness.figures.gcf().win, 'window-1');
  assert.equal(harness.figures.gcp().id, 'plot-1');
  assert.equal(harness.figures.gca().id, 'plot-1');

  harness.figures._setActiveFigure('2');
  harness.figures._closedFigure('2');
  assert.equal(harness.figures.active_figure, '1');
  assert.equal(harness.figures.getFigure('2'), false);
}, { tags: ['unit', 'figures'] });

tests.add('automatically numbered figures preserve explicitly numbered figures for close all', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: id => 'message-' + id };
  let next_window = 0;
  const windows = jsl.inter.windows = {
    open_windows: {},
    openWindow() {
      const wid = ++next_window;
      let reject_ready;
      const win = {
        ...createWindow(new Promise((_resolve, reject) => { reject_ready = reject; })),
        close() {
          delete windows.open_windows[wid];
          win._rejectClosed();
          reject_ready(Error('Window closed'));
          return true;
        }
      };
      windows.open_windows[wid] = win;
      return wid;
    }
  };
  const explicit_id = figures.figure(1);
  const explicit = figures.getFigure(explicit_id);
  try {
    assert.equal(figures.figure(), 2);
    assert.equal(figures.getFigure(explicit_id), explicit);
    await figures.close('all');
    assert.deepEqual(figures.open_figures, {});
    assert.deepEqual(windows.open_windows, {});
    assert.equal(figures.figure(), 1);
  } finally {
    for(const win of Object.values(windows.open_windows)) win.close();
  }
}, { tags: ['unit', 'figures'] });

tests.add('figure menu actions ignore closed figures and reset safely when no plot exists', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  const saves = [];
  const views = [];
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: String };
  jsl.inter.plotter = { updatePlotLayout() { throw Error('Blank figure requested a plot reset'); } };
  figures.saveFigureDialog = id => saves.push(id);
  jsl.inter.windows = { open_windows: {}, openWindow() {
    const clicks = new Map();
    const document = {
      addEventListener() {},
      getElementById: name => ({ addEventListener: (type, callback) => {
        if(type === 'click') clicks.set(name, callback);
      } }),
      querySelector: () => { throw Error('Closed figure menu read its document'); }
    };
    const win = { ...createWindow(Promise.resolve()), context: { document } };
    views.push({ win, clicks });
    const id = views.length;
    this.open_windows[id] = win;
    return id;
  } };

  const id = figures.figure(7);
  const first = figures.getFigure(id);
  await first.ready;
  const [old] = views;
  await old.clicks.get('reset-menu')();
  old.win._rejectClosed();
  assert.equal(first.context, undefined);
  assert.equal(first.dom, undefined);
  assert.equal(first.win, undefined);

  figures.figure(id);
  await figures.getFigure(id).ready;
  await old.clicks.get('save-as-menu')();
  await old.clicks.get('zoom-menu')();
  assert.deepEqual(saves, []);
  await views[1].clicks.get('save-as-menu')();
  assert.deepEqual(saves, [id]);
  views[1].win._rejectClosed();
}, { tags: ['unit', 'figures'] });

tests.add('closing all figures returns a promise for every pending close', async function(assert) {
  const { figures } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  let release;
  let closed = false;
  figures.open_figures = { 1: { close: () => new Promise(resolve => {
    release = resolve;
  }) } };
  const pending = figures.close('all').then(() => {
    closed = true;
  });
  await Promise.resolve();
  assert.equal(closed, false);
  release(true);
  await pending;
  assert.equal(closed, true);
}, { tags: ['unit', 'figures'] });

tests.add('figure recording cancels when its window closes during media acquisition', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  const cleanups = new Set();
  const sources = [];
  let enter, grant, stopped = 0, recorders = 0;
  const acquiring = new Promise(resolve => { enter = resolve; });
  const document = { addEventListener() {}, getElementById: () => ({ addEventListener() {} }) };
  jsl.awaitResource = promise => promise;
  jsl.addForCleanup = (_resource, cleanup) => {
    cleanups.add(cleanup);
    return () => cleanups.delete(cleanup);
  };
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: String };
  jsl.inter.device = new PRDC_JSLAB_LIB_DEVICE(jsl);
  const windows = jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  Object.assign(jsl.inter.env, {
    pathIsAbsolute: () => true,
    checkFile: () => true,
    openWindow: () => [{ document }, Promise.resolve()],
    getWindowMediaSourceId: wid => { sources.push(wid); return 'window:' + wid; },
    isRecordingTypeSupported: () => true,
    createMediaRecorder() { recorders++; throw Error('Recorder created after its figure closed'); },
    navigator: { mediaDevices: { getUserMedia() {
      return new Promise(resolve => { grant = resolve; enter(); });
    } } }
  });

  const id = figures.figure(7);
  const figure = figures.getFigure(id);
  const win = windows.getWindow(figure.wid);
  win._onReady = () => win._readyResolve(true);
  const recording = figures.startFigureVideoRecording(id);
  const tick = require('node:timers/promises').setImmediate;
  try {
    assert.equal(await Promise.race([acquiring.then(() => true), tick(false)]), true);
    windows._closedWindow(win.wid);
    figures.figure(id);
    const replacement = figures.getFigure(id);
    const replacement_win = windows.getWindow(replacement.wid);
    replacement_win._onReady = () => replacement_win._readyResolve(true);
    await replacement.ready;
    assert.equal(await Promise.race([recording, tick('still acquiring media')]), false);
    assert.equal(await figure.startVideoRecording(), false);
    assert.deepEqual(sources, [win.wid]);
    assert.equal(cleanups.size, 0);
    windows._closedWindow(replacement.wid);
  } finally {
    for(const wid of Object.keys(windows.open_windows)) windows._closedWindow(wid);
    grant?.({ getTracks: () => [{ stop() { stopped++; } }] });
  }
  await tick();
  assert.equal(recorders, 0);
  assert.equal(stopped, 1);
}, { tags: ['unit', 'figures'] });

tests.add('closing all figures waits for the full snapshot before reporting failures', async function(assert) {
  const { figures } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  const first = Error('First figure close failed');
  const second = Error('Second figure close failed');
  let release, settled = false;
  const delayed = new Promise(resolve => { release = resolve; });
  figures.open_figures = {
    1: { close() { throw first; } },
    2: { async close() { throw second; } },
    3: { close: () => delayed }
  };
  const closing = (async () => figures.close('all'))().then(() => { settled = true; }, error => {
    settled = true;
    return error;
  });
  try {
    await new Promise(setImmediate);
    assert.equal(settled, false);
  } finally {
    release(true);
  }
  const failure = await closing;
  assert.ok(failure instanceof AggregateError);
  assert.deepEqual(failure.errors, [first, second]);
}, { tags: ['unit', 'figures'] });

tests.add('Closing a loading figure cancels queued printing and rejects readiness', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.awaitResource = async promise => promise;
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: id => 'message-' + id };
  let reject_window;
  const win = createWindow(new Promise((_resolve, reject) => { reject_window = reject; }));
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: win } };
  jsl.inter.plotter = new PRDC_JSLAB_PLOTTER(jsl);
  const plot = figures.plot({ id: 'telemetry', y: [0] });
  const id = figures.active_figure;
  const figure = figures.getFigure(id);
  const figure_failure = assert.rejects(figure.ready, /message-785/);
  const plot_failure = assert.rejects(plot.ready, /message-785/);
  const wait_for_draw = figure._waitForDrawReady();
  figures.saveFigure = () => assert.fail('Saved a figure after it closed');
  const printing = figures.printFigure('unused');
  try {
    figures.updatePlot({ y: [1] }, 0);
    figures.updatePlotById({ id: 'telemetry', y: [2] });
  } finally {
    reject_window(new Error('window closed'));
    win._rejectClosed();
    await Promise.all([figure_failure, plot_failure, printing]);
  }
  assert.equal(figures.getFigure(id), false);
  assert.equal(await wait_for_draw, false);
  assert.equal(plot.update({ y: [3] }, 0), false);
  assert.equal(plot.updateById({ id: 'telemetry', y: [4] }), false);
}, { tags: ['unit', 'figures'] });

tests.add('figure window operations cannot reach a replacement window after awaiting readiness', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: id => 'message-' + id };
  let release;
  jsl.awaitResource = () => new Promise(resolve => { release = resolve; });
  const win = createWindow();
  const windows = jsl.inter.windows = {
    openWindow: () => 1,
    open_windows: { 1: win },
    _isWindowCurrent(wid, target) { return this.open_windows[wid] === target; }
  };
  const figure = figures.getFigure(figures.figure());
  const pending = figure.setSize(300, 200);
  win._rejectClosed();
  let replacement_calls = 0;
  windows.open_windows[1] = { setSize: () => { replacement_calls++; } };
  release();
  assert.equal(await pending, false);
  assert.equal(await figure.focus(), false);
  assert.equal(replacement_calls, 0);
}, { tags: ['unit', 'figures'] });

tests.add('focus failures report for a live figure and are ignored after it closes', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  const errors = [];
  let fail_focus;
  jsl.inter.eval = { reportAsyncError: error => errors.push(error.message) };
  figures.open_figures[1] = { focus: () => new Promise((_resolve, reject) => { fail_focus = reject; }) };
  assert.equal(figures.figure(1), 1);
  fail_focus(Error('Live figure could not focus'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(figures.figure(1), 1);
  delete figures.open_figures[1];
  fail_focus(Error('Figure closed during focus'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(errors, ['Live figure could not focus']);
}, { tags: ['unit', 'figures'] });

tests.add('selecting the same figure shares its pending focus request', async function(assert) {
  const { figures } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  const requests = [];
  for(const id of [1, 2]) {
    figures.open_figures[id] = {
      focus: () => new Promise(resolve => { requests.push({ id, resolve }); })
    };
  }

  for(let i = 0; i < 128; i++) assert.equal(figures.figure(1), 1);
  assert.deepEqual(requests.map(request => request.id), [1]);

  figures.figure(2);
  figures.figure(1);
  assert.deepEqual(requests.map(request => request.id), [1, 2, 1]);

  for(const request of requests) request.resolve(true);
  await new Promise(setImmediate);
  figures.figure(1);
  assert.deepEqual(requests.map(request => request.id), [1, 2, 1, 1]);
  requests.at(-1).resolve(true);
}, { tags: ['unit', 'figures'] });

tests.add('an awaited figure operation settles quietly if the figure closes after dispatch', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: String };
  jsl.awaitResource = async () => {};
  let fail_resize;
  const win = createWindow();
  win.setSize = () => new Promise((_resolve, reject) => { fail_resize = reject; });
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: win }, _isWindowCurrent: (_id, owner) => owner === win };
  const figure = figures.getFigure(figures.figure());
  const resized = figure.setSize(300, 200);
  await Promise.resolve();
  win._rejectClosed();
  fail_resize(Error('Native window destroyed'));
  assert.equal(await resized, false);
}, { tags: ['unit', 'figures'] });

tests.add('closing a figure settles queued window operations and animation setup quietly', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: id => 'message-' + id };
  jsl.awaitResource = value => value;
  const win = createWindow();
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: win } };
  const figure = figures.getFigure(figures.figure());
  const gui = new PRDC_JSLAB_LIB_GUI(jsl);
  const pending = Promise.all([figure.setSize(300, 200), gui.animationControls(figure.fid)]);
  win._rejectClosed();
  assert.deepEqual(await pending, [false, false]);
}, { tags: ['unit', 'figures'] });

tests.add('animation controls requested for a loading plot cannot attach to its replacement', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: id => String(id) };
  jsl.awaitResource = promise => promise;
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: createWindow() } };
  const figure = figures.getFigure(figures.figure());
  figure._newPlot(1, [], {});
  const gui = new PRDC_JSLAB_LIB_GUI(jsl);
  const pending = gui.animationControls(figure.fid);
  figure._readyResolve(true);
  const { setImmediate: afterTurn } = require('node:timers/promises');
  const settled = pending.then(() => true, () => true);
  assert.equal(await Promise.race([settled, afterTurn(false)]), false);
  figure._newPlot(2, [], {});
  assert.equal(await pending, false);
  assert.equal(figure._animation_controls, undefined);
}, { tags: ['unit', 'figures'] });

tests.add('closing a figure settles all worker draw acknowledgements without a browser frame', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: id => 'message-' + id };
  const win = createWindow();
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: win } };
  const figure = figures.getFigure(figures.figure());
  const frames = [], cancelled = [];
  let expire;
  jsl._setTimeout = (callback, delay) => {
    assert.equal(delay, 100);
    expire = callback;
    return 1;
  };
  jsl._clearTimeout = () => { expire = undefined; };
  figure.context = {
    requestAnimationFrame: callback => frames.push(callback),
    cancelAnimationFrame(id) {
      cancelled.push(id);
      throw Error('browsing context detached');
    }
  };
  const rendered = figure._waitForFrame();
  frames[0]();
  assert.equal(await rendered, true);
  assert.equal(expire, undefined);
  const stalled = figure._waitForFrame();
  expire();
  assert.equal(await stalled, false);
  assert.deepEqual(cancelled, [2]);
  const next = figure._waitForFrame();
  const shared = figure._waitForFrame();
  assert.equal(shared, next);
  assert.equal(frames.length, 3);
  const pending = Promise.all([next, shared]);
  win._rejectClosed();
  assert.deepEqual(await pending, [false, false]);
  assert.deepEqual(cancelled, [2, 3]);
  frames[1]();
  assert.equal(await figure._waitForFrame(), false);
}, { tags: ['unit', 'figures'] });

tests.add('Replacing and failing plots settle readiness without late updates from removed plots', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.awaitResource = async promise => promise;
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: id => 'message-' + id };
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: createWindow() } };
  const figure = figures.getFigure(figures.figure());
  figure.fig_ready = true;
  figure._readyResolve(true);
  let finish_first;
  let plot_calls = 0;
  let layout_calls = 0;
  let removals = 0;
  const failure = new Error('render failed');
  jsl.inter.plotter = {
    plot() {
      plot_calls++;
      return plot_calls === 1 ? new Promise(resolve => { finish_first = resolve; }) : Promise.reject(failure);
    },
    updatePlotLayout() { layout_calls++; },
    remove() { removals++; }
  };
  figure._newPlot(1, [], {});
  const first = figure.plot;
  const removed = assert.rejects(first.ready, /message-786/);
  const failed_draw = assert.rejects(figure._waitForDrawReady(), /render failed/);
  figures.saveFigure = () => assert.fail('Saved the replacement while printing the old plot');
  const printing = figures.printFigure('unused');
  await Promise.resolve();
  const released = [];
  figure._animation_controls = { dispose: () => released.push('controls') };
  figure._disposeAnimation = () => released.push('scene');
  figure._newPlot(2, [], {});
  assert.deepEqual(released, ['controls', 'scene']);
  assert.equal(figure._animation_controls, undefined);
  assert.equal(figure._disposeAnimation, undefined);
  finish_first();
  await Promise.all([removed, printing, failed_draw]);
  assert.equal(await figure.plot.ready.catch(error => error), failure);
  assert.equal(layout_calls, 0);
  assert.equal(removals, 1);
  assert.equal(first.plot_ready, false);
  assert.equal(first.update({ y: [1] }), false);
  assert.equal(first.updateById({ id: 'stale' }), false);
  figures._closedFigure(figure.fid);
  assert.deepEqual(released, ['controls', 'scene']);
}, { tags: ['unit', 'figures'] });

tests.add('A failed initial layout clears plot readiness and gates subsequent layout updates', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.awaitResource = async promise => promise;
  jsl.inter.figures = figures;
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: createWindow() } };
  const figure = figures.getFigure(figures.figure());
  figure.fig_ready = true;
  let layouts = 0;
  jsl.inter.plotter = {
    plot: async () => {},
    updatePlotLayout: async () => {
      layouts++;
      throw Error('Initial layout failed');
    }
  };
  figure._newPlot(1, [], {});
  const plot = figure.plot;
  await assert.rejects(plot.ready, /Initial layout failed/);
  await assert.rejects(figures.printFigure('unused'), /Initial layout failed/);
  assert.equal(plot.plot_ready, false);
  plot.xlabel('x');
  assert.equal(layouts, 1);
}, { tags: ['unit', 'figures'] });

tests.add('Loading JSON into a live plot targets its figure and disposes playback', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: id => String(id) };
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: createWindow() } };
  const figure = figures.getFigure(figures.figure());
  figure._newPlot(1, [], {});
  figure.plot.plot_ready = true;
  const released = [];
  figure._animation_controls = { dispose: () => released.push('controls') };
  figure._disposeAnimation = () => released.push('scene');
  jsl.inter.plotter = { fromJSON: async (fid, data) => { released.push([fid, data]); } };
  const data = { data: [{ x: [1], y: [2] }] };
  await figure.plot.fromJSON(data);
  assert.deepEqual(released, ['controls', 'scene', [figure.fid, data]]);
}, { tags: ['unit', 'figures'] });

tests.add('JSON reload replaces a stalled first plot draw and owns readiness', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: id => String(id) };
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: createWindow() } };
  const figure = figures.getFigure(figures.figure());
  figure.fig_ready = true;
  let fail_initial, finish_json;
  let layout_calls = 0;
  const imports = [];
  jsl.inter.plotter = {
    plot: () => new Promise((_resolve, reject) => { fail_initial = reject; }),
    fromJSON: (_fid, data) => new Promise(resolve => { imports.push(data); finish_json = resolve; }),
    updatePlotLayout() { layout_calls++; }
  };
  figure._newPlot(1, [], {});
  const plot = figure.plot;
  const data = { data: [{ x: [1], y: [2] }] };
  const reload = plot.fromJSON(data);
  try {
    assert.deepEqual(imports, [data]);
    assert.equal(plot.plot_ready, false);
    fail_initial(Error('Retired initial draw failed'));
    await new Promise(setImmediate);
    assert.equal(plot.plot_ready, false);
    finish_json();
    await reload;
    assert.equal(await plot.ready, true);
    assert.equal(layout_calls, 0);
  } finally {
    finish_json?.();
  }
}, { tags: ['unit', 'figures'] });

tests.add('creating a JSON plot reports replacement setup failures to the caller', function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: createWindow() } };
  const figure = figures.getFigure(figures.figure());
  figure.focus = () => {};
  figure.plot = { remove() { throw Error('Figure cleanup failed'); } };
  assert.throws(() => figures._plotJson({ data: [] }, figure.fid), /Figure cleanup failed/);
}, { tags: ['unit', 'figures'] });

tests.add('Figure export waits for the latest queued layout', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.figures = figures;
  const plotter = jsl.inter.plotter = new PRDC_JSLAB_PLOTTER(jsl);
  const writes = [];
  jsl.inter.env.writeFileSync = (...args) => writes.push(args);
  let finish, title;
  const plot = { traces: [], options: {}, title_val: 'initial' };
  figures.open_figures[1] = { plot, context: { plot: {
    plot_cont: {},
    async relayout(layout) {
      if(layout.title.text === 'initial') await new Promise(resolve => { finish = resolve; });
      title = layout.title.text;
    },
    resize() {},
    toJSON: () => JSON.stringify({ title })
  } } };
  plotter.updatePlotLayout(1);
  await Promise.resolve();
  plot.title_val = 'latest';
  plotter.updatePlotLayout(1);
  const saving = figures.saveFigure(1, '/latest.json');
  try {
    assert.deepEqual(writes, []);
  } finally {
    finish();
    await saving;
  }
  assert.deepEqual(writes, [['/latest.json', '{"title":"latest"}']]);
}, { tags: ['unit', 'figures'] });

tests.add('Figure export discards an old save prompt and an image produced after replacement', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.lang = { currentString: id => String(id) };
  const writes = [];
  let resolve_prompt, resolve_image;
  jsl.inter.env.writeFileSync = (...args) => writes.push(args);
  jsl.inter.env.showSaveDialog = () => new Promise(resolve => { resolve_prompt = resolve; });
  const plot = { toImage: () => new Promise(resolve => { resolve_image = resolve; }) };
  figures.open_figures[1] = { context: { plot }, dom: { title: 'Original' } };
  const image = figures.saveFigure(1, '/old.svg');
  const prompt = figures.saveFigureDialog(1);
  figures.open_figures[1] = { context: { plot: {
    toJSON: () => '{"title":"Replacement"}'
  } } };
  resolve_image('data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E');
  resolve_prompt({ canceled: false, filePath: '/old.json' });
  await Promise.all([image, prompt]);
  assert.deepEqual(writes, []);
  await figures.saveFigure(1, '/new.json');
  assert.deepEqual(writes, [['/new.json', '{"title":"Replacement"}']]);

  const surviving = figures.open_figures[1];
  surviving.context.plot.toImage = plot.toImage;
  const old_image = figures.saveFigure(1, '/old-plot.svg');
  const old_prompt = figures.saveFigureDialog(1);
  surviving.plot = { id: 2 };
  resolve_image('data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E');
  resolve_prompt({ canceled: false, filePath: '/old-plot.json' });
  await Promise.all([old_image, old_prompt]);
  assert.deepEqual(writes, [['/new.json', '{"title":"Replacement"}']]);
});

tests.add('closing a figure releases pending image exports, PDF conversion, and save prompts', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.lang = { currentString: id => String(id) };
  let finishImage, rejectPdf, finishPrompt;
  const writes = [];
  jsl.inter.env.writeFileSync = (...args) => writes.push(args);
  jsl.inter.env.showSaveDialog = () => new Promise(resolve => { finishPrompt = resolve; });
  figures._svg2pdf = () => new Promise((_resolve, reject) => { rejectPdf = reject; });
  const viewer = {
    toImage: ext => ext === 'png' ? new Promise(resolve => { finishImage = resolve; }) : 'data:image/svg+xml,%3Csvg%2F%3E',
    toJSON: () => '{}'
  };
  figures.open_figures[1] = { context: { plot: viewer }, dom: { title: 'Original' } };
  const pending = [figures.saveFigure(1, '/old.png'), figures.saveFigure(1, '/old.pdf'), figures.saveFigureDialog(1)];
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof rejectPdf, 'function');
  figures._closedFigure(1);
  await Promise.all(pending);
  figures.open_figures[1] = { context: { plot: viewer } };
  finishImage('data:image/png;base64,');
  rejectPdf(Error('old PDF failed'));
  finishPrompt({ filePath: '/old.json' });
  await figures.saveFigure(1, '/replacement.json');
  assert.deepEqual(writes, [['/replacement.json', '{}']]);
}, { tags: ['unit', 'figures'] });

tests.add('closing a figure destroys the native PDF stream while conversion is pending', async function(assert) {
  const { once } = require('node:events');
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  const stream = new PassThrough();
  const closed = once(stream, 'close');
  let conversion_started = false;
  const writes = [];
  stream.end = () => stream;
  figures._registerFonts = () => { figures._fonts = []; };
  jsl.inter.env.PDFDocument = function() { return stream; };
  jsl.inter.env.SVGtoPDF = () => { conversion_started = true; stream.write(Buffer.from('%PDF')); };
  jsl.inter.env.writeFileSync = (...args) => writes.push(args);
  figures.open_figures[1] = {
    dom: { querySelector: () => ({ clientWidth: 400, clientHeight: 300 }) },
    context: { plot: { toImage: () => 'data:image/svg+xml,%3Csvg%2F%3E' } }
  };
  const pending = figures.saveFigure(1, '/retired.pdf');
  try {
    await new Promise(setImmediate);
    assert.equal(conversion_started, true);
    figures._closedFigure(1);
    await pending;
    assert.equal(stream.destroyed, true);
    await closed;
    assert.deepEqual(writes, []);
  } finally {
    stream.destroy();
    await closed;
  }
}, { tags: ['unit', 'figures'] });

tests.add('closing a figure releases unsettled browser file saves without a late fallback or error', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  const started = [];
  const writes = [];
  jsl.inter.env.saveLocalFile = (target, _data, _options, signal) =>
    new Promise((resolve, reject) => started.push({ target, resolve, reject, signal }));
  jsl.inter.env.writeFileSync = (...args) => writes.push(args);
  figures.open_figures[1] = { context: { plot: {
    toJSON: () => '{}', toImage: () => 'data:image/png;base64,'
  } } };
  const pending = ['old.json', 'old.png'].map(filePath => figures.saveFigure(1, { filePath }));
  await new Promise(setImmediate);
  assert.deepEqual(started.map(entry => entry.target.filePath), ['old.json', 'old.png']);
  figures._closedFigure(1);
  const completion = await Promise.race([Promise.all(pending).then(() => true), new Promise(setImmediate)]);
  started[0].reject(Error('Retired file handle failed'));
  started[1].resolve(false);
  assert.equal(completion, true);
  assert.deepEqual(started.map(entry => entry.signal?.aborted), [true, true]);
  await new Promise(setImmediate);
  assert.deepEqual(writes, []);

  figures.open_figures[1] = { context: { plot: { toJSON: () => '{}' } } };
  const active = figures.saveFigure(1, { filePath: 'active.json' });
  assert.equal(started[2].signal?.aborted, false);
  started[2].resolve(false);
  await active;
  assert.deepEqual(writes, [['active.json', '{}']]);
}, { tags: ['unit', 'figures'] });

tests.add('reloading a plot retires an export before the replacement renderer is ready', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.figures = figures;
  jsl.inter.lang = { string: id => String(id) };
  jsl.inter.windows = { openWindow: () => 1, open_windows: { 1: createWindow() } };
  const figure = figures.getFigure(figures.figure());
  figure._newPlot(1, [], {});
  let finishImage, finishReload;
  const writes = [];
  jsl.inter.env.writeFileSync = (...args) => writes.push(args);
  jsl.inter.plotter = { fromJSON: () => new Promise(resolve => { finishReload = resolve; }) };
  figure.context = { plot: { toImage: () => new Promise(resolve => { finishImage = resolve; }) } };
  figure.plot.plot_ready = true;
  const oldExport = figures.saveFigure(figure.fid, '/old.svg');
  const reload = figure.plot.fromJSON({ data: [], layout: {} });
  await oldExport;
  finishImage('data:image/svg+xml,%3Csvg%2F%3E');
  finishReload();
  await reload;
  assert.deepEqual(writes, []);
}, { tags: ['unit', 'figures'] });

tests.add('a live PDF stream failure rejects the figure export', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();

  /** Supplies an asynchronous PDF stream that fails before producing output. */
  class PRDC_JSLAB_TEST_FAILED_PDF_DOCUMENT extends PassThrough {

    /**
     * Signals the stream failure after export has started.
     * @returns {void}
     */
    end() {
      setImmediate(() => this.destroy(Error('PDF stream failed')));
    }
  }

  jsl.inter.env.PDFDocument = PRDC_JSLAB_TEST_FAILED_PDF_DOCUMENT;
  jsl.inter.env.SVGtoPDF = () => {};
  figures._registerFonts = () => {};
  figures.open_figures[1] = { context: { plot: { toImage: () => 'data:image/svg+xml,%3Csvg%2F%3E' } },
    dom: { querySelector: () => ({ clientWidth: 320, clientHeight: 240 }) } };
  await assert.rejects(figures.saveFigure(1, '/failed.pdf'), /PDF stream failed/);
}, { tags: ['unit', 'figures'] });

tests.add('Figure import accepts a native selection and settles when its target closes', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  jsl.inter.lang = { currentString: id => String(id), string: id => String(id) };
  jsl.awaitResource = promise => promise;
  const windows = jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  const close = new AbortController();
  windows.open_windows[2] = {
    _closedSignal: () => close.signal,
    _rejectClosed: () => close.abort(),
    onClosed: () => figures._closedFigure(1)
  };
  jsl.inter.file_system = { existFile: path => path === '/figure.json' };
  jsl.inter.env.readFileSync = () => Buffer.from('{"data":[]}');
  jsl.inter.env.showOpenDialog = async () => ({ canceled: false, filePaths: ['/figure.json'] });
  figures._plotJson = (data, fid) => {
    assert.deepEqual(data, { data: [] });
    return { fid };
  };
  figures.open_figures[1] = { wid: 2 };
  assert.equal(await figures.loadJsonFigure(1), 1);
  assert.equal(await figures.loadJsonFigure(), -1);
  const prompts = [];
  jsl.inter.env.showOpenDialog = () => new Promise((resolve, reject) => { prompts.push({ resolve, reject }); });
  const loads = [figures.loadJsonFigure(1), figures.loadJsonFigure(1)];
  windows._closedWindow(2);
  const settled = await Promise.race([Promise.all(loads), new Promise(resolve => setImmediate(resolve))]);
  assert.deepEqual(settled, [false, false]);
  jsl.inter.env.readFileSync = () => assert.fail('Read a figure after its window closed');
  prompts[0].resolve({ canceled: false, filePaths: ['/figure.json'] });
  prompts[1].reject(new Error('Late picker failure'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(figures.open_figures[1], undefined);
});

tests.add('workspace clear retires figure import pickers with and without a target window', async function(assert) {
  const { figures, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FIGURES_TEST_HELPER.createFiguresHarness();
  const old_workspace = new AbortController();
  const figure_window = new AbortController();
  jsl.inter.execution = { signal: () => old_workspace.signal };
  jsl.awaitResource = promise => promise;
  jsl.inter.lang = { currentString: id => String(id), string: id => String(id) };
  jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  jsl.inter.windows.open_windows[2] = { _closedSignal: () => figure_window.signal };
  figures.open_figures[1] = { wid: 2 };
  const prompts = [], imports = [];
  jsl.inter.env.showOpenDialog = (_options, signal) =>
    new Promise((resolve, reject) => prompts.push({ resolve, reject, signal }));
  jsl.inter.file_system = { existFile: path => path === '/figure.json' };
  jsl.inter.env.readFileSync = () => Buffer.from('{"data":[]}');
  figures._plotJson = (_data, fid) => { imports.push(fid); return { fid }; };

  const loading = Promise.all([figures.loadJsonFigure(), figures.loadJsonFigure(1)]);
  old_workspace.abort();
  const released = await Promise.race([loading, new Promise(setImmediate)]);
  prompts[0].resolve({ filePaths: ['/figure.json'] });
  prompts[1].reject(Error('Retired import picker failed'));
  await loading.catch(() => {});
  assert.deepEqual(released, [false, false]);
  assert.deepEqual(prompts.map(prompt => prompt.signal?.aborted), [true, true]);
  assert.deepEqual(imports, []);
  assert.equal(figure_window.signal.aborted, false);

  const new_workspace = new AbortController();
  jsl.inter.execution.signal = () => new_workspace.signal;
  const current = figures.loadJsonFigure(1);
  prompts[2].resolve({ filePaths: ['/figure.json'] });
  assert.equal(await current, 1);
  assert.deepEqual(imports, [1]);
}, { tags: ['unit', 'figures'] });

exports.MODULE_TESTS = tests;
