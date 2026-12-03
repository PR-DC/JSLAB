/**
 * @file JSLAB GUI submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for gui test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER {

  /**
   * Creates element.
   * @param {*} initial_value Initial value.
   * @param {Object} options Options.
   * @returns {Object}
   */
  static createElement(initial_value, options) {
    var opts = options || {};
    var attrs = {};
    var classes = new Set();
    return {
      nodeType: 1,
      value: initial_value,
      textContent: initial_value,
      ownerDocument: opts.ownerDocument || null,
      matches: function(selector) {
        if(selector === '[contenteditable]') {
          return !!opts.contenteditable;
        }
        return selector === opts.selector;
      },
      setAttribute: function(key, value) {
        attrs[key] = String(value);
      },
      getAttribute: function(key) {
        if(Object.prototype.hasOwnProperty.call(attrs, key)) {
          return attrs[key];
        }
        return null;
      },
      classList: {
        add: function(cls) {
          classes.add(cls);
        },
        remove: function(cls) {
          classes.delete(cls);
        },
        toggle: function(cls, state) {
          if(state) {
            classes.add(cls);
          } else {
            classes.delete(cls);
          }
        },
        contains: function(cls) {
          return classes.has(cls);
        }
      },
      focus: function() {
        this.focused = true;
      }
    };
  }

  /**
   * Creates gui harness.
   * @returns {PRDC_JSLAB_LIB_GUI}
   */
  static createGuiHarness() {
    var jsl = {
      inter: {
        format: {
          escapeHTML: function(value) {
            return 'ESC(' + value + ')';
          }
        }
      }
    };
    return new PRDC_JSLAB_LIB_GUI(jsl);
  }
}


const { PRDC_JSLAB_LIB_GUI } = require('../gui');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('value helpers convert escaped or numeric values for element inputs', function(assert) {
  var gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  var element = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createElement('42');
  assert.equal(gui.getElVal(element), 'ESC(42)');
  assert.equal(gui.getElValNum(element), 42);
}, { tags: ['unit', 'gui'] });

tests.add('single-element value helpers request only the first matching selector', function(assert) {
  const helper = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER;
  const gui = helper.createGuiHarness();
  const first = helper.createElement('42');
  const second = helper.createElement('99');
  const doc = globalThis.document || {};
  const use_fixture = !globalThis.document;
  const saved_one = Object.getOwnPropertyDescriptor(doc, 'querySelector');
  const saved_all = Object.getOwnPropertyDescriptor(doc, 'querySelectorAll');
  let single = 0, all = 0;
  if(use_fixture) globalThis.document = doc;
  try {
    doc.querySelector = selector => { single++; return selector === '.reading' ? first : null; };
    doc.querySelectorAll = selector => { all++; return selector === '.reading' ? [first, second] : []; };
    assert.equal(gui.getElVal('.reading'), 'ESC(42)');
    assert.equal(gui.getElValNum('.reading'), 42);
    assert.equal(gui.getElVal('.missing'), '');
    assert.equal(gui.getElVal(''), '');
    assert.deepEqual([single, all], [3, 0]);
  } finally {
    if(saved_one) Object.defineProperty(doc, 'querySelector', saved_one);
    else delete doc.querySelector;
    if(saved_all) Object.defineProperty(doc, 'querySelectorAll', saved_all);
    else delete doc.querySelectorAll;
    if(use_fixture) delete globalThis.document;
  }
}, { tags: ['unit', 'gui'] });

tests.add('input state helpers update, reset and validate values', function(assert) {
  var gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  var element = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createElement('1');
  gui.addClassMs = function(node, cls) {
    node.classList.add(cls);
  };

  gui.setInputValue(element, 10);
  assert.equal(element.value, 10);
  assert.equal(element.getAttribute('set-val'), '10');

  gui.updateInputValue(element, 11);
  assert.equal(element.value, 11);
  element.value = 12;
  gui.showInputChanged(element);
  assert.equal(element.classList.contains('changed'), true);

  gui.resetInputValue(element);
  assert.equal(element.value, '11');

  var invalid = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createElement('abc');
  var out = gui.validateInputNumber(invalid);
  assert.equal(out[1], false);
  assert.equal(invalid.focused, true);
  assert.equal(invalid.classList.contains('error'), true);
}, { tags: ['unit', 'gui'] });

tests.add('delegate helper triggers handler only for matching targets', function(assert) {
  var gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  var called = 0;
  var listener = null;
  var doc = {
    addEventListener: function(type, fn) {
      if(type === 'input') {
        listener = fn;
      }
    }
  };

  gui._delegate(doc, 'input', '.match', function() {
    return true;
  }, function() {
    called += 1;
  });

  listener({
    target: {
      matches: function(selector) {
        return selector === '.match';
      }
    }
  });
  listener({
    target: {
      matches: function() {
        return false;
      }
    }
  });

  assert.equal(called, 1);
}, { tags: ['unit', 'gui'] });

tests.add('input validators gate blur and Enter for direct and delegated listeners', function(assert) {
  const helper = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER;
  for(const delegated of [false, true]) {
    const gui = helper.createGuiHarness();
    const listeners = new Map();
    const node = helper.createElement('invalid', { selector: '.probe' });
    const addEventListener = (name, listener) => listeners.set(name, listener);
    node.addEventListener = addEventListener;
    gui._resolveDoc = () => ({ addEventListener });
    const accepted = [], validations = [];
    const validate = function(input, event) {
      validations.push([this, input, event.type]);
      return input.value === 'valid';
    };
    gui.onInput(delegated ? '.probe' : node, function(event) {
      accepted.push([this, event.type]);
    }, validate);
    const leave = delegated ? 'focusout' : 'blur';
    listeners.get(leave)({ type: leave, target: node });
    listeners.get('keyup')({ type: 'keyup', key: 'Escape', target: node });
    assert.deepEqual(accepted, []);
    node.value = 'valid';
    listeners.get('keyup')({ type: 'keyup', key: 'Enter', target: node });
    assert.deepEqual(validations, [[gui, node, leave], [gui, node, 'keyup']]);
    assert.deepEqual(accepted, [[node, 'keyup']]);
  }
}, { tags: ['unit', 'gui'] });

tests.add('Enter commits changed input values once in both change helpers', function(assert) {
  const helper = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER;
  for(const method of ['onInputChange', 'onActiveInputChange']) {
    const gui = helper.createGuiHarness();
    const node = helper.createElement('original');
    const listeners = new Map();
    node.addEventListener = (name, listener) => listeners.set(name, listener);
    let count = 0;
    gui[method](node, () => { count++; });
    node.value = 'edited';
    listeners.get('keyup')({ key: 'Escape' });
    assert.equal(count, 0);
    listeners.get('keyup')({ key: 'Enter' });
    listeners.get('keyup')({ key: 'Enter' });
    assert.equal(count, 1);
  }
}, { tags: ['unit', 'gui'] });

tests.add('input change validation preserves literal text and programmatic baselines', function(assert) {
  const helper = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER;
  const original = '<axis> & "label"';
  for(const contenteditable of [false, true]) {
    const gui = helper.createGuiHarness();
    gui.addClassMs = (node, cls) => node.classList.add(cls);
    const property = contenteditable ? 'textContent' : 'value';
    const node = helper.createElement(original, { contenteditable });
    const events = new Map();
    node.addEventListener = (name, listener) => events.set(name, listener);
    let accepted = 0, rejected = 0;
    gui.onInputChange(node, () => { accepted++; }, input => {
      if(input[property] === 'invalid') {
        rejected++;
        return false;
      }
      return true;
    });
    const change = events.get('change');
    node[property] = 'invalid';
    change({ target: node });
    assert.equal(node[property], original);
    assert.equal(node.classList.contains('error'), true);
    change({ target: node });
    assert.equal(rejected, 1);
    assert.equal(accepted, 0);
    if(!contenteditable) {
      gui.setInputValue(node, '<new> & value');
      change({ target: node });
      assert.equal(accepted, 0);
    }
  }
}, { tags: ['unit', 'gui'] });

tests.add('Animation timer restarts reject retired ticks and cleanup without leaking entries', function(assert) {
  var callback, cleared = [], ticks = 0, notified = 0, next_id = 0;
  var jsl = { cleanup_registry: [], inter: { execution: { wrap: value => value } },
    addForCleanup: function(obj, fun) {
      const entry = { obj, fun };
      this.cleanup_registry.push(entry);
      return () => {
        const index = this.cleanup_registry.indexOf(entry);
        if(index >= 0) this.cleanup_registry.splice(index, 1);
      };
    } };
  var gui = new PRDC_JSLAB_LIB_GUI(jsl, { setInterval: fun => { callback = fun; return ++next_id; },
    clearInterval: id => cleared.push(id) });
  var timer = gui._createAnimationTimer(() => { ticks++; }, 16, () => { notified++; });
  assert.equal(timer.start(), true);
  assert.equal(timer.start(), false);
  const first_tick = callback;
  callback();
  assert.equal(ticks, 1);
  assert.equal(jsl.cleanup_registry.length, 1);
  var cleanup = jsl.cleanup_registry.splice(0)[0];
  cleanup.fun();
  assert.equal(timer.isRunning(), false);
  assert.equal(notified, 1);
  first_tick();
  assert.equal(ticks, 1);
  assert.equal(timer.start(), true);
  first_tick();
  cleanup.fun();
  assert.equal(timer.isRunning(), true);
  assert.equal(ticks, 1);
  assert.equal(notified, 1);
  callback();
  assert.equal(ticks, 2);
  timer.stop();
  assert.equal(jsl.cleanup_registry.length, 0);
  timer.start();
  gui._stopAnimations();
  assert.equal(timer.isRunning(), false);
  assert.equal(notified, 2);
  assert.equal(jsl.cleanup_registry.length, 0);
  assert.deepEqual(cleared, [1, 2, 3]);
}, { tags: ['unit', 'gui', 'animation'] });

tests.add('GUI animation cleanup stops every timer when one control fails to update', async function(assert) {
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const reports = [], cleared = [];
  let next_id = 0;
  gui.jsl.addForCleanup = () => () => {};
  gui.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  gui._timers = { setInterval: () => ++next_id, clearInterval: timer => cleared.push(timer) };
  const first = gui._createAnimationTimer(() => {}, 16, () => { throw Error('Playback controls closed'); });
  const second = gui._createAnimationTimer(() => {}, 16);
  first.start();
  second.start();
  gui._stopAnimations();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(cleared, [1, 2]);
  assert.deepEqual(reports, ['Playback controls closed']);
  assert.equal(first.isRunning(), false);
  assert.equal(second.isRunning(), false);
}, { tags: ['unit', 'gui', 'animation'] });

tests.add('GUI input listeners stop at workspace reset and managed window close', async function(assert) {
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const { jsl } = gui;
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  const execution = jsl.inter.execution = { generation: 0 };
  const lifetime = new AbortController();
  const node = new EventTarget();
  node.ownerDocument = { defaultView: { getWindow: () => ({ _closedSignal: () => lifetime.signal }) } };
  let external = 0;
  const delivered = [];
  node.addEventListener('input', () => { external++; });
  gui.onSliderInput(node, function(event) { delivered.push([this === node, event.type]); });
  node.dispatchEvent(new Event('input'));
  assert.equal(jsl.cleanup_registry.length, 2);
  execution.generation++;
  node.dispatchEvent(new Event('input'));
  await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  node.dispatchEvent(new Event('input'));
  assert.deepEqual(delivered, [[true, 'input']]);
  assert.equal(external, 3);

  gui.onSliderInput(node, event => delivered.push(event.type));
  node.dispatchEvent(new Event('change'));
  lifetime.abort();
  node.dispatchEvent(new Event('change'));
  assert.deepEqual(delivered, [[true, 'input'], 'change']);
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'gui'] });

tests.add('GUI input releases a listener if its window closes during registration', function(assert) {
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const { jsl } = gui;
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  const lifetime = new AbortController();
  const node = { ownerDocument: { defaultView: { getWindow: () => ({ _closedSignal: () => lifetime.signal }) } } };
  let deliver, releases = 0, calls = 0;
  jsl.inter.env = {
    _bindUIEvent(_target, _type, listener) {
      deliver = listener;
      lifetime.abort();
      return () => { releases++; };
    }
  };
  gui.onSliderInput(node, () => { calls++; });
  deliver(new Event('input'));
  assert.equal(calls, 0);
  assert.equal(releases, 1);
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'gui'] });

tests.add('GUI input reports active asynchronous failures and ignores failures from closed windows', async function(assert) {
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const lifetime = new AbortController();
  const window = { getWindow: () => ({ _closedSignal: () => lifetime.signal }) };
  const document = new EventTarget();
  document.defaultView = window;
  const node = new EventTarget();
  node.ownerDocument = document;
  node.matches = selector => selector === '.slider';
  gui._resolveDoc = () => document;
  const reports = [], failures = [];
  let reads = 0;
  gui.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  const handler = function() {
    assert.equal(this, node);
    return {
      get then() {
        reads++;
        return (_resolve, reject) => failures.push(reject);
      }
    };
  };
  gui.onSliderInput(node, handler);
  gui.onSliderInput('.slider', handler);
  node.dispatchEvent(new Event('input'));
  const delegated_event = new Event('change');
  Object.defineProperty(delegated_event, 'target', { value: node });
  document.dispatchEvent(delegated_event);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 2);
  failures[0](Error('active input failed'));
  await new Promise(resolve => setImmediate(resolve));
  lifetime.abort();
  failures[1](Error('closed input failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reports, ['active input failed']);
}, { tags: ['unit', 'gui'] });

tests.add('temporary CSS classes use one current timer and release it on cleanup or close', async function(assert) {
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const { jsl } = gui;
  const lifetime = new AbortController();
  const element = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createElement('', {
    ownerDocument: { defaultView: { getWindow: () => ({ _closedSignal: () => lifetime.signal }) } }
  });
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  const active = new Map();
  const scheduled = [];
  gui._timers = {
    setTimeout(callback) {
      const id = scheduled.push(callback) - 1;
      active.set(id, callback);
      return id;
    },
    clearTimeout(id) { active.delete(id); }
  };

  gui.addClassMs(element, 'warning', 10);
  for(let attempt = 0; attempt < 100; attempt++) gui.addClassMs(element, 'warning', 10);
  assert.equal(active.size, 1);
  assert.equal(jsl.cleanup_registry.length, 1);
  scheduled[0]();
  assert.equal(element.classList.contains('warning'), true);
  scheduled.at(-1)();
  assert.equal(element.classList.contains('warning'), false);
  gui.addClassMs(element, 'warning', 10);
  await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  assert.equal(active.size, 0);
  assert.equal(element.classList.contains('warning'), false);

  gui.addClassMs(element, 'warning', 10);
  lifetime.abort();
  scheduled.at(-1)();
  assert.equal(active.size, 0);
  assert.equal(jsl.cleanup_registry.length, 0);
  assert.equal(element.classList.contains('warning'), true);
}, { tags: ['unit', 'gui'] });

tests.add('resize observers disconnect on window unload and workspace cleanup', async function(assert) {
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const { jsl } = gui;
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  jsl.inter.execution = { generation: 0 };
  let workspace_samples = 0;
  jsl.ready = true;
  jsl._scheduleActivityWorkspaceRefresh = () => { workspace_samples++; };
  const window = new EventTarget();
  const node = { nodeType: 1, ownerDocument: { defaultView: window } };
  const calls = [];

  /** Supplies native observer operations and exposes its delivery callback. */
  class PRDC_JSLAB_TEST_RESIZE_OBSERVER {

    /** Stores the observer callback.
     * @param {Function} callback Resize delivery.
     */
    constructor(callback) { this.deliver = callback; }

    /** Records an observed element.
     * @param {Object} element Observed element.
     * @returns {void}
     */
    observe(element) { calls.push(element); }

    /** Records native disconnection.
     * @returns {void}
     */
    disconnect() { calls.push('disconnect'); }
  }

  window.ResizeObserver = PRDC_JSLAB_TEST_RESIZE_OBSERVER;
  const sizes = [], reports = [], failures = [];
  jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  const notify = size => {
    sizes.push(size);
    return { then: (_resolve, reject) => failures.push(reject) };
  };
  const first = gui.onResize(node, notify);
  assert.ok(first instanceof PRDC_JSLAB_TEST_RESIZE_OBSERVER);
  assert.equal(jsl.cleanup_registry.length, 1);
  first.deliver([{ contentRect: 15 }]);
  window.dispatchEvent(new Event('unload'));
  first.deliver([{ contentRect: 20 }]);
  assert.equal(jsl.cleanup_registry.length, 0);
  assert.deepEqual(calls, [node, 'disconnect']);

  const second = gui.onResize(node, notify);
  const retired = jsl.cleanup_registry[0].fun;
  second.disconnect();
  assert.equal(jsl.cleanup_registry.length, 0);
  second.observe(node);
  retired();
  second.deliver([{ contentRect: 25 }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(failures.length, 2);
  failures[0](Error('closed resize failed'));
  failures[1](Error('active resize failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(workspace_samples, 3);
  assert.deepEqual(reports, ['active resize failed']);
  const throwing = gui.onResize(node, () => { throw Error('synchronous resize failed'); });
  throwing.deliver([{ contentRect: 26 }]);
  assert.deepEqual(reports, ['active resize failed', 'synchronous resize failed']);
  throwing.disconnect();
  jsl.inter.execution.generation++;
  second.deliver([{ contentRect: 30 }]);
  await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  assert.equal(jsl.cleanup_registry.length, 0);
  assert.deepEqual(sizes, [15, 25]);
  assert.deepEqual(calls, [node, 'disconnect', node, 'disconnect', node, node, 'disconnect', 'disconnect']);
}, { tags: ['unit', 'gui'] });

tests.add('GUI input warnings and resize registration skip elements in closed windows', function(assert) {
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const closed = new AbortController();
  closed.abort();
  const retired_view = {
    getWindow: () => ({ _closedSignal: () => closed.signal }),
    get ResizeObserver() { throw Error('ResizeObserver accessed a closed renderer'); }
  };
  const retired_node = {
    nodeType: 1,
    ownerDocument: { defaultView: retired_view },
    set value(_value) { throw Error('Input value written after its window closed'); }
  };
  assert.equal(gui.onResize(retired_node, () => {}), undefined);
  gui.setInputWithWarning(retired_node, 'late');

  const live_view = new EventTarget();
  const live_node = { nodeType: 1, ownerDocument: { defaultView: live_view } };
  const observed = [];
  live_view.ResizeObserver = function() {
    this.observe = target => { observed.push(target); };
    this.disconnect = () => {};
  };
  gui.jsl.addForCleanup = () => () => {};
  const observer = gui.onResize(live_node, () => {});
  try {
    observer.observe(retired_node);
    assert.deepEqual(observed, [live_node]);
  } finally {
    observer.disconnect();
  }
}, { tags: ['unit', 'gui'] });

tests.add('resize observers retain only the latest size while a callback is pending', async function(assert) {
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const window = new EventTarget();
  const node = { nodeType: 1, ownerDocument: { defaultView: window } };
  const { PRDC_JSLAB_LIB } = require('../jslab');
  gui.jsl.cleanup_registry = [];
  gui.jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  const sizes = [];
  let finish;

  /** Exposes resize delivery without relying on browser frame timing. */
  class PRDC_JSLAB_TEST_RESIZE_DELIVERY {

    /** Stores the resize callback.
     * @param {Function} callback Scheduled resize delivery.
     */
    constructor(callback) { this.deliver = callback; }

    /** Starts the fixture observer.
     * @returns {void}
     */
    observe() {}

    /** Stops the fixture observer.
     * @returns {void}
     */
    disconnect() {}
  }

  window.ResizeObserver = PRDC_JSLAB_TEST_RESIZE_DELIVERY;
  const observer = gui.onResize(node, size => {
    sizes.push(size);
    return new Promise(resolve => { finish = resolve; });
  });
  for(let width = 1; width <= 100; width++) observer.deliver([{ contentRect: width }]);
  assert.deepEqual(sizes, [1]);
  finish();
  await new Promise(setImmediate);
  assert.deepEqual(sizes, [1, 100]);
  observer.deliver([{ contentRect: 101 }]);
  window.dispatchEvent(new Event('unload'));
  finish();
  await new Promise(setImmediate);
  assert.deepEqual(sizes, [1, 100]);
  assert.equal(gui.jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'gui'] });

tests.add('GUI input observes a shared pending promise once for an event burst', async function(assert) {
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const input = new EventTarget();
  const reports = [];
  gui.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  const NativePromise = typeof jsl === 'undefined' ? Promise : jsl._Promise;
  gui.jsl._Promise = NativePromise;
  let reject, received = 0;
  const pending = new NativePromise((_resolve, fail) => { reject = fail; });
  gui.onSliderInput(input, () => { received++; return pending; });
  for(let i = 0; i < 100; i++) input.dispatchEvent(new Event('input'));
  reject(Error('shared input failure'));
  await new NativePromise(resolve => setImmediate(resolve));
  assert.equal(received, 100);
  assert.deepEqual(reports, ['shared input failure']);
}, { tags: ['unit', 'gui'] });

tests.add('GUI input catches synchronous callback errors only for the live window', function(assert) {
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const lifetime = new AbortController();
  const node = { ownerDocument: { defaultView: { getWindow: () => ({ _closedSignal: () => lifetime.signal }) } } };
  const reports = [];
  let deliver;
  gui.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  gui.jsl.inter.env = {
    _bindUIEvent(_target, type, listener) {
      if(type === 'input') deliver = listener;
      return () => {};
    }
  };
  gui.onSliderInput(node, () => { throw Error('synchronous input failed'); });
  deliver(new Event('input'));
  lifetime.abort();
  deliver(new Event('input'));
  assert.deepEqual(reports, ['synchronous input failed']);
}, { tags: ['unit', 'gui'] });

tests.add('a closed GUI window releases input, resize and class timer ownership after native removal fails', function(assert) {
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const gui = PRDC_JSLAB_SANDBOX_TESTS_GUI_TEST_HELPER.createGuiHarness();
  const { jsl } = gui;
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  const unload = [];
  let listener, resize, expire, disconnects = 0, deliveries = 0, cleared = 0;
  gui._timers = {
    setTimeout(callback) { expire = callback; return 1; },
    clearTimeout() { cleared++; }
  };

  /** Supplies an observer whose renderer can disappear before disconnection. */
  class PRDC_JSLAB_TEST_CLOSED_OBSERVER {

    /** Stores callback delivery for a stale native notification.
     * @param {Function} callback Resize delivery.
     */
    constructor(callback) { resize = callback; }

    /** Accepts a target.
     * @returns {void}
     */
    observe() {}

    /** Simulates a native release racing renderer destruction.
     * @returns {void}
     */
    disconnect() { disconnects++; throw Error('Object has been destroyed'); }
  }

  const view = {
    ResizeObserver: PRDC_JSLAB_TEST_CLOSED_OBSERVER,
    addEventListener(_type, callback) { unload.push(callback); },
    removeEventListener() { throw Error('Object has been destroyed'); }
  };
  const node = {
    nodeType: 1,
    ownerDocument: { defaultView: view },
    classList: { add() {}, remove() { throw Error('Object has been destroyed'); } },
    addEventListener(_type, callback) { listener = callback; },
    removeEventListener() { throw Error('Object has been destroyed'); }
  };
  gui._listenInput(node, 'input', () => deliveries++);
  gui.onResize(node, () => deliveries++);
  gui.addClassMs(node, 'warning', 100);
  assert.equal(jsl.cleanup_registry.length, 3);
  for(const close of unload) close();
  assert.equal(jsl.cleanup_registry.length, 0);
  listener(new Event('input'));
  resize([{ contentRect: {} }]);
  expire();
  assert.equal(deliveries, 0);
  assert.equal(disconnects, 1);
  assert.equal(cleared, 1);
}, { tags: ['unit', 'gui'] });

exports.MODULE_TESTS = tests;
