/**
 * @file Presentation navigation and stopwatch interaction tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for gui presentation viewer test fixtures.
 */
class PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER {

  /**
   * Substitutes the same presentation config placeholder used by the builder.
   * @param {Object} f Fixture.
   * @param {boolean} [embedded]
   * @returns {Object} Presentation controller.
   */
  static setup(f, embedded = true) {
    f.window.__JSLAB_PRESENTATION_EMBEDDED__ = embedded;
    f.query('#slides-cont').setAttribute('transition', 'none');
    var config = { slide_width: 1280, slide_height: 720, presentation_mode: 'offline' };
    f.load(path.join(root, 'js/windows/presentation-content.js'));
    var exports = f.load(path.join(root, 'js/windows/presentation-viewer.js'), ['presentation', 'PRDC_JSLAB_PRESENTATION_VIEWER_HELPER'],
      source => source.replace('%presentation_config%', JSON.stringify(config))
        // The file-backed fixture emulates an HTTP standalone viewer's hash support.
        .replace("window.location.protocol != 'file:' && !is_embedded_web", embedded ? 'false' : 'true'));
    var controller = exports.presentation;
    f.window.loadFileBuf = exports.PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.loadFileBuf;
    f.window.presentation = controller;
    return controller;
  }
}

const path = require('path');
const { pathToFileURL } = require('node:url');
const PDFDocument = require('pdfkit');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { guiTest } = require('../../dev/component-test-utils');
const { root } = require('../../dev/gui-test-fixture');
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.__JSLAB_GUI_COMPONENT__) {
  exports.MODULE_TESTS = tests;
  return;
}


for(const [selector, start, expected] of [
  ['#first-slide', 1, 0], ['#prev-slide', 1, 0], ['#next-slide', 0, 1], ['#last-slide', 0, 2]
]) {
  guiTest(tests, 'presentation', 'viewer ' + selector + ' changes slide', [selector], async function(assert, f) {
    var c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
    await c.setSlide(start);
    f.click(selector);
    await f.tick();
    assert.equal(c.current_slide, expected);
  });
}
guiTest(tests, 'presentation', 'viewer slide input ignores out-of-range values', ['#set-slide'], async function(assert, f) {
  var c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  f.input('#set-slide', '2', 'change');
  await f.tick();
  assert.equal(c.current_slide, 1);
  f.input('#set-slide', '999', 'change');
  await f.tick();
  assert.equal(c.current_slide, 1);
  f.input('#set-slide', '-10', 'change');
  await f.tick();
  assert.equal(c.current_slide, 1);
});
for(const [key, start, expected] of [['ArrowRight', 0, 1], ['ArrowLeft', 1, 0], ['PageDown', 0, 1], ['PageUp', 1, 0]]) {
  guiTest(tests, 'presentation', 'viewer keyboard navigation ' + key, [], async function(assert, f) {
    var c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
    await c.setSlide(start);
    f.key(null, key);
    await f.tick();
    assert.equal(c.current_slide, expected);
  });
}
guiTest(tests, 'presentation', 'viewer discards animation listeners when jumping during a transition', [], function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  c.setSlide(0);
  c.setTransition('slide');
  c.showSlide(1);
  assert.equal(c._animating, true);

  c.setSlide(1);
  assert.equal(c.slides[0].style.display, 'none');
  assert.equal(c.slides[0].classList.contains('slide-out'), false);
  c.setSlide(0);
  c.slides[0].dispatchEvent(new f.window.Event('animationend'));
  assert.equal(c.slides[0].style.display, 'block');
  assert.equal(c.current_slide, 0);

  c.showSlide(1);
  const child = c.slides[1].appendChild(f.document.createElement('span'));
  child.dispatchEvent(new f.window.Event('animationend', { bubbles: true }));
  assert.equal(c._animating, true);
  c.slides[1].dispatchEvent(new f.window.Event('animationend'));
  c.slides[0].dispatchEvent(new f.window.Event('animationend'));
  assert.equal(c._animating, false);
  assert.equal(c._slide_transition, undefined);
});

guiTest(tests, 'presentation', 'viewer Ctrl+S toggles navigation and F9 toggles stopwatch', [], function(assert, f) {
  var c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f), original = c.slide_nav.hidden;
  f.key(null, 's', { ctrlKey: true });
  assert.equal(c.slide_nav.hidden, !original);
  assert.equal(c.stopwatch.el.hidden, true);
  f.key(null, 'F9');
  assert.equal(c.stopwatch.el.hidden, false);
  f.key(null, 'F9');
  assert.equal(c.stopwatch.el.hidden, true);
});

guiTest(tests, 'presentation', 'viewer keeps only one keepalive request in flight', [], async function(assert, f) {
  const w = f.window;
  const requests = [];
  let tick, cleared;
  w.setInterval = (callback, delay) => {
    assert.equal(delay, 10_000);
    tick = callback;
    return 73;
  };
  w.clearInterval = id => { cleared = id; };
  w.fetch = (url, options) => {
    assert.equal(url, '/keepalive');
    assert.equal(options.method, 'HEAD');
    return new Promise((resolve, reject) => {
      requests.push({ signal: options.signal, resolve });
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    });
  };
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f, false);
  try {
    for(let i = 0; i < 50; i++) tick();
    assert.equal(requests.length, 1);
    requests[0].resolve();
    await f.tick();
    tick();
    assert.equal(requests.length, 2);
  } finally {
    c._close();
  }
  await f.tick();
  tick();
  assert.equal(cleared, 73);
  assert.equal(requests[1].signal.aborted, true);
  assert.equal(requests.length, 2);
});

guiTest(tests, 'presentation', 'stopwatch context menu starts, stops and resets elapsed time',
  ['#presentation-stopwatch-menu [data-action="start"]', '#presentation-stopwatch-menu [data-action="stop"]', '#presentation-stopwatch-menu [data-action="reset"]'], function(assert, f) {
    var c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f), watch = c.stopwatch;
    watch.show();
    f.mouse(watch.el, 'contextmenu', 30, 30);
    assert.equal(watch.menu.hidden, false);
    f.click('#presentation-stopwatch-menu [data-action="start"]');
    assert.ok(watch.interval);
    f.click('#presentation-stopwatch-menu [data-action="stop"]');
    assert.equal(watch.interval, null);
    watch.elapsed_ms = 123000;
    f.click('#presentation-stopwatch-menu [data-action="reset"]');
    assert.equal(watch.elapsed_ms, 0);
    assert.equal(watch.time_el.textContent, '00:00');
  });
guiTest(tests, 'presentation', 'stopwatch can be dragged and every resize corner enforces minimum size', ['#presentation-stopwatch'], function(assert, f) {
  var watch = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f).stopwatch;
  watch.show();
  var original = watch.el.getBoundingClientRect();
  f.pointer(watch.el, 'pointerdown', original.left + 10, original.top + 10);
  f.pointer(f.document, 'pointermove', original.left + 80, original.top + 60);
  f.pointer(f.document, 'pointerup', original.left + 80, original.top + 60);
  var moved = watch.el.getBoundingClientRect();
  assert.ok(moved.left !== original.left || moved.top !== original.top);
  for(const handle of watch.el.querySelectorAll('.resize-handle')) {
    var rect = handle.getBoundingClientRect();
    f.pointer(handle, 'pointerdown', rect.left, rect.top);
    f.pointer(f.document, 'pointermove', rect.left + 20, rect.top + 20);
    f.pointer(f.document, 'pointerup', rect.left + 20, rect.top + 20);
    var resized = watch.el.getBoundingClientRect();
    assert.ok(resized.width >= watch.min_width);
    assert.ok(resized.height >= watch.min_height);
  }
});

guiTest(tests, 'presentation', 'viewer waits for MathJax startup before typesetting with one then lookup per wait', [], async function(assert, f) {
  const controller = Object.create(PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f));
  controller._hasPresentationResource = () => true;
  const root = f.document.querySelector('slide');
  let reads = 0, ready = false, finish, typeset = 0;
  f.window.MathJax = {
    startup: { promise: {
      get then() {
        if(++reads > 1) throw Error('then read twice');
        return resolve => { finish = () => { ready = true; resolve(); }; };
      }
    } },
    typesetPromise(nodes) {
      assert.equal(ready, true);
      assert.equal(nodes[0], root);
      typeset++;
    }
  };
  for(const run of [() => controller.ensureMathJax(), () => controller._typesetMath(root)]) {
    reads = 0;
    ready = false;
    finish = undefined;
    const pending = run();
    void pending.catch(() => {});
    await Promise.resolve();
    assert.equal(reads, 1);
    assert.equal(typeset, 0);
    finish();
    await pending;
  }
  assert.equal(typeset, 1);
});

guiTest(tests, 'presentation', 'viewer skips delayed typesetting after close and lets a live slide retry a failure', [], async function(assert, f) {
  const controller = Object.create(PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f));
  controller._lifetime = new AbortController();
  controller._hasPresentationResource = () => true;
  const root = f.document.createElement('slide');
  f.query('#slides-cont').appendChild(root);
  const log = f.window.console.error;
  const errors = [];
  let typeset = 0;
  try {
    f.window.console.error = error => errors.push(error.message);
    f.window.MathJax = {
      async typesetPromise() {
        if(++typeset === 1) throw Error('MathJax typesetting failed');
      }
    };
    await controller._ensureSlideMath(root);
    assert.ok(!root._math_typeset);
    assert.deepEqual(errors, ['MathJax typesetting failed']);
    await controller._ensureSlideMath(root);
    assert.equal(root._math_typeset, true);

    let finish_startup;
    f.window.MathJax.startup = { promise: new Promise(resolve => { finish_startup = resolve; }) };
    const pending = controller._typesetMath(root);
    controller._lifetime.abort();
    finish_startup();
    assert.equal(await pending, false);
    assert.equal(typeset, 2);
  } finally {
    f.window.console.error = log;
  }
});

guiTest(tests, 'presentation', 'closing the viewer releases MathJax startup and rendering waits', [], async function(assert, f) {
  const controller = Object.create(PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f));
  controller._lifetime = new AbortController();
  controller._hasPresentationResource = () => true;
  const slide = f.document.createElement('slide');
  let started, fail_render, fail_startup;
  const rendering = new Promise(resolve => { started = resolve; });
  f.window.MathJax = { typesetPromise() {
    started();
    return new Promise((_resolve, reject) => { fail_render = reject; });
  } };
  const slide_ready = controller._ensureSlideMath(slide);
  await rendering;
  f.window.MathJax.startup = { promise: new Promise((_resolve, reject) => { fail_startup = reject; }) };
  const startup = controller.ensureMathJax();
  try {
    controller._lifetime.abort();
    const result = await Promise.race([Promise.all([slide_ready, startup]), f.tick().then(() => 'pending')]);
    assert.deepEqual(result, [undefined, false]);
    assert.equal(slide._math_typeset_promise, null);
    assert.ok(!slide._math_typeset);
  } finally {
    void startup.catch(() => {});
    fail_startup(Error('Startup finished after close'));
    fail_render(Error('Render finished after close'));
    await f.tick();
  }
});

guiTest(tests, 'presentation', 'viewer removes stalled asset listeners after every timeout', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const listeners = new Map();
  const video = {
    readyState: 0,
    addEventListener(event, callback) { listeners.set(event, callback); },
    removeEventListener(event, callback) {
      assert.equal(listeners.get(event), callback);
      listeners.delete(event);
    }
  };
  const slide = { querySelectorAll: kind => kind === 'video' ? [video] : [] };
  c._isInsideSlideNotes = () => false;
  for(let i = 0; i < 3; i++) {
    const wait = c._waitForSlideAssets(slide, 5);
    assert.equal(listeners.size, 2);
    await wait;
    assert.equal(listeners.size, 0);
  }
  const wait = c._waitForSlideAssets(slide, 1000);
  listeners.get('error')();
  await wait;
  assert.equal(listeners.size, 0);
});

guiTest(tests, 'presentation', 'slide preloading preserves buffered video frames', [], function(assert, f) {
  const viewer = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const slide = f.document.createElement('slide');
  slide.innerHTML = '<video preload="none"></video><video preload="none"></video>';
  const [buffered, unloaded] = slide.querySelectorAll('video');
  Object.defineProperty(buffered, 'readyState', { value: buffered.HAVE_CURRENT_DATA });
  let buffered_loads = 0, unloaded_loads = 0;
  buffered.load = () => { buffered_loads++; };
  unloaded.load = () => { unloaded_loads++; };

  viewer._primeSlideAssets(slide);

  assert.equal(buffered_loads, 0);
  assert.equal(buffered.preload, 'none');
  assert.equal(unloaded_loads, 1);
  assert.equal(unloaded.preload, 'auto');
});

guiTest(tests, 'presentation', 'revisiting a slide does not attach more observers to a stalled render', [], async function(assert, f) {
  const viewer = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  viewer.setSlide(0);
  viewer._cancelScheduledPreloadJob();
  viewer._scheduleNextSlidePreload = () => {};
  const slide = viewer.slides[1];
  slide.insertAdjacentHTML('beforeend', '<plot-json></plot-json>');
  const plot = slide.querySelector('plot-json');
  const listeners = [];
  let renders = 0, capture;
  plot._render = () => {
    renders++;
    return plot._render_promise = { then: resolve => listeners.push(resolve) };
  };
  try {
    for(let visit = 0; visit < 32; visit++) {
      viewer.setSlide(1);
      viewer.setSlide(0);
    }
    await f.tick();
    assert.equal(renders, 1);
    assert.equal(listeners.length, 1);
    capture = viewer._lazyRender(slide);
    await f.tick();
    assert.equal(listeners.length, 2);
  } finally {
    for(const resolve of listeners) resolve(true);
    await capture;
    plot._render_promise = null;
  }
});

guiTest(tests, 'presentation', 'viewer releases a paint request when animation frames stall', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const request = f.window.requestAnimationFrame;
  const cancel = f.window.cancelAnimationFrame;
  const cancelled = [];
  f.window.requestAnimationFrame = () => 42;
  f.window.cancelAnimationFrame = id => cancelled.push(id);
  try {
    assert.equal(await c._waitForPaint(5), false);
    assert.deepEqual(cancelled, [42]);
  } finally {
    f.window.requestAnimationFrame = request;
    f.window.cancelAnimationFrame = cancel;
  }
});

guiTest(tests, 'presentation', 'viewer runs a preloaded scene only on its active slide and releases it before close', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  w._standalone = true;
  w.file_buffers['fixture.json'] = '{}';
  const loops = [];
  let renders = 0, disposals = 0;
  w.THREE = {
    ObjectLoader: function() { this.parse = () => ({}); },
    PerspectiveCamera: function() {},
    WebGLRenderer: function() {
      return {
        setSize() {},
        setAnimationLoop(callback) { loops.push(callback); },
        render() { renders++; },
        dispose() { disposals++; }
      };
    }
  };
  c.ensureThree = async () => true;
  c.setSlide(0);
  c._cancelScheduledPreloadJob();
  c.slides[1].insertAdjacentHTML('beforeend', '<scene-3d-json src="fixture.json"></scene-3d-json>');
  const element = c.slides[1].querySelector('scene-3d-json');
  await element._render();
  assert.equal(renders, 1);
  assert.deepEqual(loops, []);
  c.setSlide(1);
  const first = loops[0];
  first();
  assert.equal(renders, 2);
  c.showSlide(0);
  assert.equal(loops.at(-1), null);
  first();
  assert.equal(renders, 2);
  c.setSlide(1);
  const active = loops.at(-1);
  first();
  active();
  assert.equal(renders, 3);
  const samples = [];
  element.renderer.setAnimationLoop(sample => samples.push(sample));
  const custom = loops.at(-1);
  c.setSlide(0);
  custom('hidden');
  c.setSlide(1);
  loops.at(-1)('visible');
  assert.deepEqual(samples, ['visible']);
  element.remove();
  assert.equal(disposals, 1);
  c.slides[1].appendChild(element);
  await element._render();
  const reconnected = loops.at(-1);
  assert.equal(typeof reconnected, 'function');
  w.__JSLAB_RENDERER_CLOSE__();
  active();
  reconnected();
  element.remove();
  assert.equal(renders, 4);
  assert.equal(disposals, 2);
});

guiTest(tests, 'presentation', 'viewer close cancels paint and prevents late 3D allocation', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  w._standalone = true;
  w.file_buffers['fixture.json'] = '{}';
  const cancelled = [];
  let allocations = 0, resolveThree, startThree, queuedFrame;
  const started = new Promise(resolve => { startThree = resolve; });
  c.ensureThree = () => {
    startThree();
    return new Promise(resolve => { resolveThree = resolve; });
  };
  w.THREE = {
    ObjectLoader: function() { this.parse = () => ({}); },
    PerspectiveCamera: function() {},
    WebGLRenderer: function() { allocations++; }
  };
  const request = w.requestAnimationFrame, cancel = w.cancelAnimationFrame;
  w.requestAnimationFrame = callback => { queuedFrame = callback; return 42; };
  w.cancelAnimationFrame = id => cancelled.push(id);
  try {
    c.setSlide(0);
    c._cancelScheduledPreloadJob();
    c.slides[1].insertAdjacentHTML('beforeend', '<scene-3d-json src="fixture.json"></scene-3d-json>');
    const render = c.slides[1].querySelector('scene-3d-json')._render();
    await started;
    const paint = c._waitForPaint(5000);
    w.__JSLAB_RENDERER_CLOSE__();
    queuedFrame();
    assert.equal(await paint, false);
    assert.deepEqual(cancelled, [42]);
    assert.equal(await render, false);
    resolveThree(true);
    await f.tick();
    assert.equal(allocations, 0);
  } finally {
    w.requestAnimationFrame = request;
    w.cancelAnimationFrame = cancel;
  }
});

guiTest(tests, 'presentation', 'late preload callbacks preserve cancellation of the current preload', [], function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  c.setSlide(0);
  c._cancelScheduledPreloadJob();
  const callbacks = [];
  const cancelled = [];
  const request = w.requestIdleCallback, cancel = w.cancelIdleCallback;
  w.requestIdleCallback = callback => callbacks.push(callback);
  w.cancelIdleCallback = id => cancelled.push(id);
  try {
    c._scheduleNextSlidePreload();
    c._scheduleNextSlidePreload();
    callbacks[0]();
    w.__JSLAB_RENDERER_CLOSE__();
    assert.deepEqual(cancelled, [1, 2]);
  } finally {
    w.requestIdleCallback = request;
    w.cancelIdleCallback = cancel;
  }
});

guiTest(tests, 'presentation', 'closing the viewer releases 3D imports without publishing late globals', [], async function(assert, f) {
  const controller = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  controller._hasPresentationResource = () => true;
  let finish_three, finish_controls, starting_controls;
  const controls_started = new Promise(resolve => { starting_controls = resolve; });
  w.__importPresentationModule = () => new Promise(resolve => { finish_three = resolve; });
  w.__loadPresentationScript = () => new Promise(resolve => {
    finish_controls = resolve;
    starting_controls();
  });
  delete w.THREE;
  const three = controller.ensureThree();
  w.THREE = {};
  const controls = controller._ensureKnownGlobal('OrbitControls');
  await controls_started;
  delete w.THREE;
  w.__JSLAB_RENDERER_CLOSE__();
  try {
    const result = await Promise.race([Promise.all([three, controls]), f.tick().then(() => 'pending')]);
    assert.deepEqual(result, [false, false]);
  } finally {
    finish_three({ WebGLRenderer: true });
    w.__standalone_modules['./res/three.js-r162/examples/jsm/controls/OrbitControls.js'] = { OrbitControls: true };
    finish_controls();
    await f.tick();
  }
  assert.equal(w.THREE, undefined);
  assert.equal(w.OrbitControls, undefined);
});

guiTest(tests, 'presentation', 'viewer disposes a real Three.js renderer on close', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  const url = pathToFileURL(path.join(root, 'lib/three.js-r162/build/three.module.js')).href;
  const script = f.document.createElement('script');
  script.type = 'module';
  script.textContent = 'import * as three from ' + JSON.stringify(url) + '; window.THREE = three;';
  f.document.head.appendChild(script);
  await f.waitFor(() => !!w.THREE, 'bundled Three.js');
  w._standalone = true;
  const scene = new w.THREE.Scene();
  w.file_buffers['fixture.json'] = JSON.stringify(scene.toJSON());
  c.setSlide(0);
  c.slides[0].insertAdjacentHTML('beforeend', '<scene-3d-json src="fixture.json"></scene-3d-json>');
  const element = c.slides[0].querySelector('scene-3d-json');
  await element._render();
  const renderer = element.renderer;
  assert.ok(renderer?.isWebGLRenderer);
  assert.ok(renderer.info.render.frame > 0);
  let disposed = 0;
  const dispose = renderer.dispose.bind(renderer);
  renderer.dispose = () => { dispose(); disposed++; };
  w.__JSLAB_RENDERER_CLOSE__();
  assert.equal(disposed, 1);
  assert.equal(element.renderer, undefined);
});

guiTest(tests, 'presentation', 'viewer close stops PDF page rendering and destroys its loading task', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  const released = [];
  let startRender, rejectRender;
  const started = new Promise(resolve => { startRender = resolve; });
  const page = {
    getViewport: () => ({ width: 100, height: 100 }),
    render() {
      startRender();
      return {
        promise: new Promise((_resolve, reject) => { rejectRender = reject; }),
        cancel() { released.push('page'); rejectRender(Error('cancelled')); }
      };
    }
  };
  c.ensurePdfJs = async () => true;
  w.pdfjsLib = { getDocument: () => ({
    promise: Promise.resolve({ getPage: async () => page }),
    async destroy() { released.push('document'); }
  }) };
  c.slides[1].insertAdjacentHTML('beforeend', '<img-pdf src="fixture.pdf"></img-pdf>');
  const element = c.slides[1].querySelector('img-pdf');
  const rendering = element._render();
  await started;
  w.dispatchEvent(new w.Event('beforeunload'));
  element.remove();
  assert.equal(await rendering, false);
  assert.deepEqual(released, ['page', 'document']);
  assert.equal(element.pdf, undefined);
});

guiTest(tests, 'presentation', 'closing the viewer settles a pending global lookup and cancels its frame', [], async function(assert, f) {
  const controller = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const raf = f.window.requestAnimationFrame;
  const cancel = f.window.cancelAnimationFrame;
  let requested;
  const scheduled = new Promise(resolve => { requested = resolve; });
  const cancelled = [];
  f.window.requestAnimationFrame = () => { requested(); return 17; };
  f.window.cancelAnimationFrame = id => { cancelled.push(id); };
  try {
    const pending = controller.waitForGlobal('pendingTestGlobal');
    await scheduled;
    f.window.dispatchEvent(new f.window.Event('beforeunload'));
    await pending;
    assert.ok(cancelled.includes(17));
  } finally {
    f.window.requestAnimationFrame = raf;
    f.window.cancelAnimationFrame = cancel;
  }
});

guiTest(tests, 'presentation', 'closing the viewer settles lazy script loads and skips fallback URLs', [], async function(assert, f) {
  const controller = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const head = f.document.head;
  const append = head.appendChild;
  const scripts = [];
  head.appendChild = function(element) {
    if(element instanceof f.window.HTMLScriptElement && element.src.includes('fixture-lazy-')) {
      element.type = 'application/x-jslab-test';
      scripts.push(element);
    }
    return append.call(this, element);
  };
  try {
    const retry = controller._loadScriptCandidatesOnce('retry', ['fixture-lazy-first.js', 'fixture-lazy-second.js']);
    scripts[0].dispatchEvent(new f.window.Event('error'));
    await f.tick();
    scripts[1].dispatchEvent(new f.window.Event('load'));
    assert.equal(await retry, true);
    assert.equal(scripts[0].isConnected, false);
    const single = controller._loadScriptOnce('single', 'fixture-lazy-single.js');
    const fallback = controller._loadScriptCandidatesOnce('fallback', ['fixture-lazy-active.js', 'fixture-lazy-skipped.js']);
    assert.equal(scripts.length, 4);
    f.window.dispatchEvent(new f.window.Event('beforeunload'));
    const pending = await Promise.race([Promise.all([single, fallback]), f.tick().then(() => 'pending')]);
    assert.deepEqual(pending, [false, false]);
    assert.equal(scripts[2].isConnected, false);
    assert.equal(scripts[3].isConnected, false);
    scripts[3].dispatchEvent(new f.window.Event('error'));
    await f.tick();
    assert.equal(scripts.length, 4);
  } finally {
    head.appendChild = append;
  }
});

guiTest(tests, 'presentation', 'changing the PDF source retires the previous loading task', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const requests = [], destroyed = [];
  c.ensurePdfJs = async () => true;
  f.window.pdfjsLib = { getDocument(source) {
    return {
      promise: new Promise(resolve => requests.push({ source, resolve })),
      async destroy() { destroyed.push(source); }
    };
  }};
  c.setSlide(0);
  c.slides[0].insertAdjacentHTML('beforeend', '<img-pdf src="first.pdf"></img-pdf>');
  const element = c.slides[0].querySelector('img-pdf');
  const first = element._render();
  await f.waitFor(() => requests.length === 1, 'initial PDF request');
  element.setAttribute('src', 'second.pdf');
  assert.equal(await first, false);
  await f.waitFor(() => requests.length === 2, 'replacement PDF request');
  let staleReads = 0, currentReads = 0;
  requests[0].resolve({ getPage() { staleReads++; } });
  requests[1].resolve({ async getPage() {
    currentReads++;
    return { getViewport: () => ({ width: 32, height: 32 }), render: () => ({ promise: Promise.resolve() }) };
  }});
  assert.equal(await element._render(), true);
  assert.equal(staleReads, 0);
  assert.equal(currentReads, 1);
  assert.equal(element.src, 'second.pdf');
  assert.deepEqual(destroyed, ['first.pdf']);
  f.window.__JSLAB_RENDERER_CLOSE__();
  assert.deepEqual(destroyed, ['first.pdf', 'second.pdf']);
});

guiTest(tests, 'presentation', 'late Plotly completion purges only its retired container after a reconnect', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  w._standalone = true;
  w.file_buffers['fixture.json'] = '{"data":[]}';
  c.ensurePlotly = async () => true;
  const draws = [], purged = [];
  w.Plotly = {
    newPlot(target) {
      target.data = [];
      return new Promise(resolve => draws.push({ target, resolve }));
    },
    purge(target) {
      delete target.data;
      purged.push(target);
    }
  };
  const slide = c.slides[1];
  slide.insertAdjacentHTML('beforeend', '<plot-json src="fixture.json"></plot-json>');
  const element = slide.querySelector('plot-json');
  const first = element._render();
  await f.waitFor(() => draws.length === 1, 'first draw started');
  const retired = draws[0].target;
  element.remove();
  assert.equal(await first, false);
  assert.equal(purged[0], retired);
  slide.appendChild(element);
  const second = element._render();
  await f.waitFor(() => draws.length === 2, 'replacement draw started');
  const current = draws[1].target;
  assert.ok(current !== retired);
  retired.data = [];
  draws[0].resolve();
  draws[1].resolve();
  assert.equal(await second, true);
  assert.deepEqual(purged, [retired, retired]);
  assert.ok(current.isConnected);
  w.__JSLAB_RENDERER_CLOSE__();
  assert.equal(purged.at(-1), current);
});

guiTest(tests, 'presentation', 'removing the source of a rendered plot releases it and permits a new draw', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  w._standalone = true;
  w.file_buffers['first.json'] = '{"data":[]}';
  w.file_buffers['second.json'] = '{"data":[{"y":[2]}]}';
  c.ensurePlotly = async () => true;
  const purged = [];
  w.Plotly = {
    newPlot(target, plot) { target.data = plot.data; },
    purge(target) { purged.push(target); }
  };
  const slide = c.slides[1];
  slide.insertAdjacentHTML('beforeend', '<plot-json src="first.json"></plot-json>');
  const element = slide.querySelector('plot-json');
  assert.equal(await element._render(), true);
  const retired = element._cont;

  element.removeAttribute('src');
  assert.deepEqual(purged, [retired]);
  assert.equal(retired.isConnected, false);

  element.setAttribute('src', 'second.json');
  assert.equal(await element._render(), true);
  assert.ok(element._cont !== retired);
  assert.equal(element._cont.data[0].y[0], 2);
});

guiTest(tests, 'presentation', 'cancelling a buffered resource removes the pending script', [], async function(assert, f) {
  PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  const head = f.document.head;
  const append = head.appendChild;
  let script;
  head.appendChild = function(node) {
    script = node;
    node.type = 'application/json';
    return append.call(this, node);
  };
  try {
    const controller = new w.AbortController();
    const waiting = w.loadFileBuf('delayed.pdf', controller.signal);
    assert.ok(script.isConnected);
    controller.abort();
    await assert.rejects(waiting, error => error.name === 'AbortError');
    assert.equal(script.isConnected, false);
    assert.equal(script.onload, null);
    assert.equal(script.onerror, null);
  } finally {
    head.appendChild = append;
  }
});

guiTest(tests, 'presentation', 'failed PDF and Plotly renders release partially created resources', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  const released = [], messages = [];
  w._standalone = true;
  w.file_buffers['failed.pdf'] = 'fixture';
  w.file_buffers['failed.json'] = '{"data":[]}';
  c.ensurePdfJs = async () => true;
  c.ensurePlotly = async () => true;
  w.pdfjsLib = { getDocument: () => ({
    promise: Promise.reject(Error('invalid PDF')),
    async destroy() { released.push('PDF'); }
  }) };
  w.Plotly = {
    async newPlot(target) {
      target.data = [];
      throw Error('invalid plot');
    },
    purge() { released.push('Plotly'); }
  };
  c.slides[1].insertAdjacentHTML('beforeend', '<img-pdf src="failed.pdf"></img-pdf>' +
    '<plot-json src="failed.json"></plot-json>');
  const image = c.slides[1].querySelector('img-pdf');
  const plot = c.slides[1].querySelector('plot-json');
  const klass = Object.getPrototypeOf(image.constructor);
  const report = klass.reportRenderError;
  klass.reportRenderError = (label, error) => messages.push(label + ' ' + error.message);
  try {
    await Promise.all([image._render(), plot._render()]);
  } finally {
    klass.reportRenderError = report;
  }
  assert.equal(image._render_failed, true);
  assert.equal(plot._render_failed, true);
  assert.deepEqual(messages.sort(), ['img-pdf: invalid PDF', 'plot-json: invalid plot']);
  assert.deepEqual(released.sort(), ['PDF', 'Plotly']);
  w.__JSLAB_RENDERER_CLOSE__();
  assert.equal(released.length, 2);
});

guiTest(tests, 'presentation', 'viewer renders and releases real PDF.js pages and Plotly graphs', [], async function(assert, f) {
  const c = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup(f);
  const w = f.window;
  const pdfDirectory = path.join(root, 'node_modules/pdfjs-dist/build');
  const pdfModule = pathToFileURL(path.join(pdfDirectory, 'pdf.mjs')).href;
  const worker = pathToFileURL(path.join(pdfDirectory, 'pdf.worker.mjs')).href;
  const resourceUrl = c._resourceUrl.bind(c);
  c._resourceUrl = resource => resource === './res/pdf.worker.min.js' ? worker : resourceUrl(resource);
  const pdfScript = f.document.createElement('script');
  pdfScript.type = 'module';
  pdfScript.textContent = 'import * as pdf from ' + JSON.stringify(pdfModule) +
    '; pdf.GlobalWorkerOptions.workerSrc = ' + JSON.stringify(worker) + '; window.pdfjsLib = pdf;';
  f.document.head.appendChild(pdfScript);
  const plotScript = f.document.createElement('script');
  plotScript.src = pathToFileURL(path.join(root, 'lib/plotly-3.3.0/plotly-3.3.0.min.js')).href;
  f.document.head.appendChild(plotScript);
  await f.waitFor(() => !!w.pdfjsLib && !!w.Plotly, 'bundled PDF.js and Plotly');

  const doc = new PDFDocument({ size: [32, 32], margin: 0 });
  const pdfBytes = await new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', bytes => chunks.push(bytes));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.rect(0, 0, 32, 32).fill('red');
    doc.end();
  });
  w._standalone = true;
  w.registerFile('fixture.pdf', pdfBytes.toString('base64'));
  w.file_buffers['fixture.json'] = JSON.stringify({ data: [{ x: [1, 2], y: [1, 2] }] });
  c.slides[1].insertAdjacentHTML('beforeend', '<img-pdf src="fixture.pdf"></img-pdf>' +
    '<plot-json src="fixture.json" width="240" height="140"></plot-json>');
  const image = c.slides[1].querySelector('img-pdf');
  const plot = c.slides[1].querySelector('plot-json');
  const messages = [];
  const klass = Object.getPrototypeOf(image.constructor);
  const report = klass.reportRenderError;
  klass.reportRenderError = (label, error) => messages.push(label + ' ' + error);
  try {
    await Promise.all([image._render(), plot._render()]);
  } finally {
    klass.reportRenderError = report;
  }
  assert.equal(image._render_failed, false, messages.join('\n'));
  assert.equal(plot._render_failed, false, messages.join('\n'));
  assert.deepEqual(Array.from(image._context.getImageData(1, 1, 1, 1).data), [255, 0, 0, 255]);
  const task = image._pdf_loading;
  const graph = plot._cont;
  assert.equal(graph.data[0].x[1], 2);

  let shutdown;
  const destroy = task.destroy.bind(task);
  task.destroy = () => (shutdown = destroy());
  w.__JSLAB_RENDERER_CLOSE__();
  assert.ok(shutdown);
  await shutdown;
  assert.equal(task.destroyed, true);
  assert.equal(graph.isConnected, false);
  assert.equal(graph._fullLayout, undefined);
});

exports.MODULE_TESTS = tests;
exports.setup = PRDC_JSLAB_WINDOWS_TESTS_GUI_PRESENTATION_VIEWER_TEST_HELPER.setup;
