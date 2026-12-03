/**
 * @file JSLAB windows submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for windows test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER {

  /**
   * Creates window stub.
   * @param {*} id Id.
   * @param {*} log Log.
   * @returns {Object}
   */
  static createWindowStub(id, log) {
    return {
      openDevTools: function() {
        return 'devtools-' + id;
      },
      getMediaSourceId: function() {
        return 'media-' + id;
      },
      startVideoRecording: function(opts) {
        return { id: id, opts: opts };
      },
      close: function() {
        return 'close-' + id;
      },
      show: function() {
        return 'show-' + id;
      },
      hide: function() {
        return 'hide-' + id;
      },
      focus: function() {
        return 'focus-' + id;
      },
      minimize: function() {
        return 'minimize-' + id;
      },
      center: function() {
        return 'center-' + id;
      },
      moveTop: function() {
        return 'movetop-' + id;
      },
      setSize: function(w, h) {
        return [w, h];
      },
      setPos: function(x, y) {
        return [x, y];
      },
      setResizable: function(state) {
        return state;
      },
      setMovable: function(state) {
        return state;
      },
      setAspectRatio: function(value) {
        return value;
      },
      setOpacity: function(value) {
        return value;
      },
      setFullscreen: function(state) {
        return state;
      },
      setTitle: function(title) {
        return title;
      },
      getSize: function() {
        return [800, 600];
      },
      getPos: function() {
        return [10, 20];
      },
      printToPdf: function(options) {
        return { pdf: id, options: options };
      },
      _updateLanguage: function(flag) {
        log.push(['lang', id, flag]);
      },
      onClosed: function() {
        log.push(['closed', id]);
      }
    };
  }

  /**
   * Creates windows harness.
   * @returns {Object}
   */
  static createWindowsHarness() {
    var close_window_calls = [];
    var log = [];
    var jsl = {
      no_ans: false,
      ignore_output: false,
      inter: {
        env: {
          closeWindow: function(wid) {
            close_window_calls.push(wid);
          }
        },
        windows: null
      }
    };

    var windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
    jsl.inter.windows = windows;
    windows.open_windows = {
      1: PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowStub(1, log),
      2: PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowStub(2, log)
    };
    windows.active_window = 1;

    return { windows, jsl, close_window_calls, log };
  }
}


const { PRDC_JSLAB_LIB_WINDOWS } = require('../windows');
const { PRDC_JSLAB_LIB_DEVICE } = require('../device');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('window proxy methods delegate to targeted window objects', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  var windows = harness.windows;

  assert.equal(windows.openWindowDevTools(1), 'devtools-1');
  assert.equal(windows.getWindowMediaSourceId(1), 'media-1');
  assert.deepEqual(windows.startWindowVideoRecording(1, { fps: 30 }), { id: 1, opts: { fps: 30 } });
  assert.equal(windows.showWindow(1), 'show-1');
  assert.equal(windows.hideWindow(1), 'hide-1');
  assert.equal(windows.focusWindow(1), 'focus-1');
  assert.equal(windows.minimizeWindow(1), 'minimize-1');
  assert.equal(windows.centerWindow(1), 'center-1');
  assert.equal(windows.moveTopWindow(1), 'movetop-1');
  assert.deepEqual(windows.setWindowSize(1, 1024, 768), [1024, 768]);
  assert.deepEqual(windows.setWindowPos(1, 50, 60), [50, 60]);
  assert.equal(windows.setWindowResizable(1, true), true);
  assert.equal(windows.setWindowMovable(1, false), false);
  assert.equal(windows.setWindowAspectRatio(1, 1.6), 1.6);
  assert.equal(windows.setWindowOpacity(1, 0.8), 0.8);
  assert.equal(windows.setWindowFullscreen(1, true), true);
  assert.equal(windows.setWindowTitle(1, 'Title'), 'Title');
  assert.deepEqual(windows.getWindowSize(1), [800, 600]);
  assert.deepEqual(windows.getWindowPos(1), [10, 20]);
  assert.deepEqual(windows.printWindowToPdf(1, { pageSize: 'A4' }), { pdf: 1, options: { pageSize: 'A4' } });
  assert.equal(windows.closeWindow(1), 'close-1');
}, { tags: ['unit', 'windows'] });

tests.add('window helpers return false for unknown IDs', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  var windows = harness.windows;

  assert.equal(windows.openWindowDevTools(99), false);
  assert.equal(windows.getWindowMediaSourceId(99), false);
  assert.equal(windows.startWindowVideoRecording(99), false);
  assert.equal(windows.closeWindow(99), false);
  assert.equal(windows.getWindow(99), false);
  assert.equal(windows.showWindow(99), false);
  assert.equal(windows.hideWindow(99), false);
  assert.equal(windows.focusWindow(99), false);
  assert.equal(windows.minimizeWindow(99), false);
  assert.equal(windows.centerWindow(99), false);
  assert.equal(windows.moveTopWindow(99), false);
  assert.equal(windows.setWindowSize(99, 1, 2), false);
  assert.equal(windows.setWindowPos(99, 1, 2), false);
  assert.equal(windows.setWindowResizable(99, true), false);
  assert.equal(windows.setWindowMovable(99, true), false);
  assert.equal(windows.setWindowAspectRatio(99, 2), false);
  assert.equal(windows.setWindowOpacity(99, 0.5), false);
  assert.equal(windows.setWindowFullscreen(99, true), false);
  assert.equal(windows.setWindowTitle(99, 'x'), false);
  assert.equal(windows.getWindowSize(99), false);
  assert.equal(windows.getWindowPos(99), false);
  assert.equal(windows.printWindowToPdf(99, {}), false);
}, { tags: ['unit', 'windows'] });

tests.add('active window helpers and closeWindows side effects work', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  var windows = harness.windows;

  assert.equal(windows.getWindow(1), windows.open_windows[1]);
  assert.equal(windows.getCurrentWindow(), windows.open_windows[1]);
  assert.equal(windows.gcw(), windows.open_windows[1]);

  windows.closeWindows(2);
  assert.deepEqual(harness.close_window_calls, [2]);
  assert.equal(harness.jsl.no_ans, true);
  assert.equal(harness.jsl.ignore_output, true);
}, { tags: ['unit', 'windows'] });

tests.add('internal active-window bookkeeping updates language and closed windows', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  var windows = harness.windows;

  windows._setActiveWindow(2);
  assert.equal(windows.active_window, 2);
  windows._setActiveWindow(99);
  assert.equal(windows.active_window, -1);

  windows._updateLanguage();
  assert.ok(harness.log.some(function(entry) {
    return entry[0] === 'lang' && entry[1] === 1 && entry[2] === false;
  }));
  assert.ok(harness.log.some(function(entry) {
    return entry[0] === 'lang' && entry[1] === 2 && entry[2] === false;
  }));

  windows.active_window = 1;
  windows._closedWindow(1);
  assert.equal(windows.getWindow(1), false);
  assert.ok(harness.log.some(function(entry) {
    return entry[0] === 'closed' && entry[1] === 1;
  }));
}, { tags: ['unit', 'windows'] });

tests.add('openCanvas readiness wait propagates execution cancellation without polling', async function(assert) {
  let timers = 0;
  let clears = 0;
  let registrations = 0;
  let waits = 0;
  let closes = 0;
  const closed = new AbortController();
  const jsl = {
    inter: { env: {} },
    _setTimeout() { timers++; return 1; },
    _clearTimeout() { clears++; },
    addForCleanup() { registrations++; return () => { registrations--; }; },
    async awaitResource(pending) {
      if(++waits === 1) return pending;
      throw new Error('Execution interrupted.');
    }
  };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  windows.openWindow = () => 1;
  windows.open_windows[1] = {
    ready: Promise.resolve(), context: {},
    _closedSignal: () => closed.signal,
    close() { closes++; }
  };
  await assert.rejects(windows.openCanvas(), /interrupted/);
  assert.equal(timers, 1);
  assert.equal(clears, 1);
  assert.equal(registrations, 0);
  assert.equal(closes, 1);
}, { tags: ['unit', 'windows', 'async'] });

tests.add('documentation startup reports a window title failure to its caller', async function(assert) {
  const { windows, jsl } = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  const win = windows.open_windows[1];
  const title_failure = Error('Documentation title failed');
  const rejected_title = Promise.reject(title_failure);
  rejected_title.catch(() => {});
  windows.openWindow = () => 1;
  windows._prepareWindow = async () => win;
  jsl.inter.lang = { currentString: () => 'Documentation' };
  win.context = { location: {} };
  win.setTitle = () => rejected_title;

  await assert.rejects(windows.openDocumentation('sample'), /Documentation title failed/);
});

tests.add('Discourse sets its managed title before the blank page navigates away', async function(assert) {
  const { windows, jsl } = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  const actions = [];
  const win = windows.open_windows[1];
  win.wid = 1;
  windows.openWindow = () => 1;
  windows._prepareWindow = async () => win;
  jsl.inter.lang = { currentString: () => 'Discourse' };
  win.setTitle = title => actions.push(title);
  win.context = {
    document: { getElementById: () => ({}) },
    location: { set href(url) { actions.push(url); } },
    get wid() {
      if(actions.length) assert.fail('Navigation made the blank context inaccessible');
      return 1;
    }
  };

  await windows.openDiscourse();
  assert.deepEqual(actions, ['Discourse', 'https://discourse.jsl.pr-dc.com/']);
}, { tags: ['unit', 'windows', 'async'] });

tests.add('webpage setup refuses navigation after its blank window is retired', async function(assert) {
  const { windows, jsl } = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  const win = windows.open_windows[1];
  win.wid = 1;
  windows.openWindow = () => 1;
  windows._prepareWindow = async () => win;
  jsl.inter.lang = { string: String };
  win.context = {
    document: { getElementById: () => ({}) },
    location: { set href(_url) { assert.fail('Navigated a retired window'); } }
  };

  const opening = windows.openWebpage('about:blank');
  queueMicrotask(() => { delete windows.open_windows[1]; });
  await assert.rejects(opening, /785/);
}, { tags: ['unit', 'windows', 'async'] });

tests.add('workspace clear closes unfinished auxiliary documents without initializing them', async function(assert) {
  for(const method of ['openCanvas', 'openPlotlyjs', 'openWindowBlank', 'openDocumentation', 'openWindow3D', 'showMermaidGraph']) {
    const workspace = new AbortController();
    const closed = new AbortController();
    const jsl = {
      awaitResource: promise => promise,
      inter: { lang: { string: String }, execution: { signal: () => workspace.signal } }
    };
    const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
    windows.openWindow = () => 1;
    let finish_load;
    let closes = 0;
    windows.open_windows[1] = {
      wid: 1,
      ready: new Promise(resolve => { finish_load = resolve; }),
      _closedSignal: () => closed.signal,
      _rejectClosed: () => closed.abort(),
      onClosed() {},
      close() { closes++; windows._closedWindow(1); },
      get context() { assert.fail('Read the context of a retired window'); }
    };
    const opening = windows[method]().then(() => 'opened', error => error.name);
    const afterTurn = require('node:timers/promises').setImmediate;
    try {
      workspace.abort();
      assert.equal(await Promise.race([opening, afterTurn('pending')]), 'JslabInterrupted', method);
      assert.equal(closes, 1);
      assert.equal(windows.getWindow(1), false);
    } finally {
      finish_load();
      await opening;
    }
  }
}, { tags: ['unit', 'windows', 'async'] });

tests.add('window dependency waiting clears its poll on timeout or tab close', async function(assert) {
  const callbacks = new Map();
  let next_timer = 0;
  const jsl = {
    inter: { env: {}, lang: { string: id => 'message-' + id } },
    _setTimeout(callback, interval) {
      assert.ok(interval <= 25);
      callbacks.set(++next_timer, callback);
      return next_timer;
    },
    _clearTimeout(id) { callbacks.delete(id); },
    addForCleanup() { return () => {}; },
    awaitResource: promise => promise
  };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  const close = new AbortController();
  windows.open_windows[1] = {
    _lifecycle_token: Symbol(),
    _closedSignal: () => close.signal,
    _rejectClosed: () => close.abort(),
    onClosed() {}
  };
  await assert.rejects(windows._waitForWindowCondition(1, () => false, 0), /message-787/);
  const pending = assert.rejects(windows._waitForWindowCondition(1, () => false), /message-785/);
  windows._closedWindow(1);
  const callbacks_after_close = callbacks.size;
  callbacks.get(1)?.();
  await pending;
  assert.equal(callbacks_after_close, 0);
  assert.equal(callbacks.size, 0);
  assert.equal(next_timer, 1);
}, { tags: ['unit', 'windows', 'async'] });

tests.add('a ready window closes through the environment window API', async function(assert) {
  const calls = [];
  const jsl = { awaitResource: promise => promise, inter: { env: {
    pathIsAbsolute: () => true,
    checkFile: () => true,
    openWindow: () => [{ document: {} }, Promise.resolve()],
    closeWindow: wid => {
      calls.push(wid);
      return true;
    }
  } } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  jsl.inter.windows = windows;
  const wid = windows.openWindow('/test.html');
  const win = windows.open_windows[wid];
  win._onReady = () => win._readyResolve(true);
  assert.equal(await win.close(), true);
  assert.deepEqual(calls, [wid]);
}, { tags: ['unit', 'windows'] });

tests.add('a loading window closes without waiting for document readiness', async function(assert) {
  const calls = [];
  const jsl = { awaitResource: promise => promise, inter: { env: {
    pathIsAbsolute: () => true,
    checkFile: () => true,
    openWindow: () => [{ document: {} }, new Promise(() => {})],
    closeWindow: wid => {
      calls.push(wid);
      return true;
    }
  } } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  jsl.inter.windows = windows;
  const wid = windows.openWindow('/loading.html');
  const result = await Promise.race([
    windows.open_windows[wid].close(),
    new Promise(resolve => setTimeout(() => resolve('blocked'), 100))
  ]);
  assert.equal(result, true);
  assert.deepEqual(calls, [wid]);
}, { tags: ['unit', 'windows'] });

tests.add('window readiness survives the internal module view wrapping registry instances', async function(assert) {
  const jsl = { inter: { env: { pathIsAbsolute: () => true, checkFile: () => true,
    openWindow: () => [{ document: {} }, Promise.resolve()] } } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  const views = new Map();
  jsl.inter.windows = new Proxy(windows, { get(target, key) {
    if(key !== 'open_windows') {
      return target[key];
    }
    return new Proxy(target.open_windows, { get(registry, id) {
      if(!registry[id]) {
        return undefined;
      }
      if(!views.has(registry[id])) {
        views.set(registry[id], new Proxy(registry[id], {}));
      }
      return views.get(registry[id]);
    } });
  } });
  const wid = windows.openWindow('/figure.html');
  const win = windows.open_windows[wid];
  win._onReady = () => win._readyResolve(true);
  assert.equal(await Promise.race([win.ready, new Promise(resolve => setTimeout(() => resolve(false), 100))]), true);
}, { tags: ['unit', 'windows'] });

tests.add('Closing a loading window settles readiness before running close callbacks', async function(assert) {
  const jsl = { awaitResource: promise => promise, inter: {
    lang: { string: () => 'The window closed before it was ready.' },
    env: {
      pathIsAbsolute: () => true,
      checkFile: () => true,
      openWindow: () => [{ document: {} }, new Promise(() => {})]
    }
  } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  jsl.inter.windows = windows;
  const survivor = windows.openWindow('/survivor.html');
  const id = windows.openWindow('/loading.html');
  const win = windows.getWindow(id);
  const focus = assert.rejects(win.focus(), /closed before it was ready/);
  win.onClosed = () => { throw new Error('close callback failed'); };
  assert.throws(() => windows._closedWindow(id), /close callback failed/);
  await focus;
  assert.equal(windows.getWindow(id), false);
  assert.equal(String(windows.active_window), String(survivor));
}, { tags: ['unit', 'windows', 'async'] });

tests.add('Closing all windows waits until every original window has been handled before surfacing errors', function(assert) {
  const { windows, jsl } = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  const closed = [];
  const replacement = { _lifecycle_token: Symbol() };
  windows.open_windows[1].onClosed = () => {
    windows.open_windows[3] = replacement;
    throw Error('close callback failed');
  };
  windows.open_windows[2].onClosed = () => closed.push(2);
  windows.open_windows[3] = { _lifecycle_token: Symbol(), onClosed() { assert.fail('Closed the replaced entry'); } };
  jsl.inter.env.closeWindow = id => windows._closedWindow(id);
  assert.throws(() => windows._closeAllWindows(), /close callback failed/);
  assert.deepEqual(closed, [2]);
  assert.equal(windows.getWindow(1), false);
  assert.equal(windows.getWindow(2), false);
  assert.equal(windows.getWindow(3), replacement);
});

tests.add('A rejecting async window close callback is reported once and leaves other windows free to close', async function(assert) {
  const { windows, jsl, log } = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  const reports = [];
  const failure = Error('async window cleanup failed');
  let rejectCleanup, reads = 0;
  const cleanup = {
    get then() {
      if(++reads > 1) throw Error('then read twice');
      return (_resolve, reject) => { rejectCleanup = reject; };
    }
  };
  let closeCalls = 0;
  windows.open_windows[1].onClosed = () => {
    closeCalls++;
    return cleanup;
  };
  jsl.inter.env.error = (message, throwFlag) => reports.push([message, throwFlag]);
  jsl.inter.env.closeWindow = id => windows._closedWindow(id);
  assert.equal(windows._closeAllWindows(), true);
  windows._closedWindow(1);
  assert.equal(closeCalls, 1);
  assert.deepEqual(log, [['closed', 2]]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1);
  rejectCleanup(failure);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reports, [['Error: async window cleanup failed', false]]);
}, { tags: ['unit', 'windows', 'async'] });

tests.add('A ready window handle refuses operations after its ID belongs to another window', async function(assert) {
  const calls = [];
  const added = [];
  const jsl = { awaitResource: promise => promise, inter: {
    lang: { string: id => 'message-' + id },
    env: {
      allocateWindowId: () => 1,
      pathIsAbsolute: () => true,
      checkFile: () => true,
      openWindow: () => [{ document: {
        createElement: tag => ({ tag }),
        head: { appendChild: element => added.push(element) }
      } }, Promise.resolve()],
      setWindowTitle: (wid, title) => calls.push([wid, title]),
      closeWindow: () => assert.fail('A stale handle closed a replacement window')
    }
  } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  jsl.inter.windows = windows;
  const open = async () => {
    const win = windows.getWindow(windows.openWindow('/test.html'));
    win._onReady = () => win._readyResolve(true);
    win.addUI();
    await win.ready;
    return win;
  };
  const first = await open();
  const rename = first.setTitle('stale');
  windows._closedWindow(first.wid);
  const replacement = await open();
  assert.equal(await rename, false);
  assert.equal(await first.close(), false);
  assert.equal(await first.startVideoRecording(), false);
  first.addScript('retired.js');
  first.addLinkStylesheet('retired.css');
  replacement.addUI();
  await replacement.setTitle('live');
  assert.deepEqual(calls, [[1, 'live']]);
  assert.deepEqual(added, [
    { tag: 'script', src: '../js/windows/ui.js' },
    { tag: 'link', rel: 'stylesheet', href: '../css/ui.css' }
  ]);
});

tests.add('Closing a window settles in-flight host operations without reporting late failures', async function(assert) {
  let fail_print;
  const printed = () => new Promise((_resolve, reject) => { fail_print = reject; });
  const jsl = { awaitResource: promise => promise, inter: {
    lang: { string: String },
    env: { pathIsAbsolute: () => true, checkFile: () => true,
      openWindow: () => [{ document: {} }, Promise.resolve()], printWindowToPdf: printed }
  } };
  const windows = jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  const win = windows.getWindow(windows.openWindow('/test.html'));
  win._onReady = () => win._readyResolve(true);
  await win.ready;

  const live_print = assert.rejects(win.printToPdf({}), /Live print failed/);
  await Promise.resolve();
  fail_print(Error('Live print failed'));
  await live_print;

  const pending = win.printToPdf({});
  await Promise.resolve();
  windows._closedWindow(win.wid);
  const tick = require('node:timers/promises').setImmediate;
  assert.equal(await Promise.race([pending, tick('still printing')]), false);
  fail_print(Error('Preview closed while printing'));
  await tick();
}, { tags: ['unit', 'windows', 'async'] });

tests.add('Closing a recording source window cancels startup and stops a late media stream', async function(assert) {
  const cleanups = new Set();
  let enter, grant, stopped = 0, recorders = 0;
  const acquiring = new Promise(resolve => { enter = resolve; });
  const jsl = { awaitResource: promise => promise, inter: {
    lang: { string: String },
    env: { pathIsAbsolute: () => true, checkFile: () => true,
      openWindow: () => [{ document: {} }, Promise.resolve()],
      getWindowMediaSourceId: () => 'window:test',
      isRecordingTypeSupported: () => true,
      createMediaRecorder() { recorders++; throw Error('Recorder created after window closed'); },
      navigator: { mediaDevices: { getUserMedia() {
        return new Promise(resolve => { grant = resolve; enter(); });
      } } }
    }
  }, addForCleanup(_resource, cleanup) {
    cleanups.add(cleanup);
    return () => cleanups.delete(cleanup);
  } };
  const windows = jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  jsl.inter.device = new PRDC_JSLAB_LIB_DEVICE(jsl);
  const id = windows.openWindow('/test.html');
  const win = windows.getWindow(id);
  win._onReady = () => win._readyResolve(true);
  await win.ready;

  const tick = require('node:timers/promises').setImmediate;
  const recording = windows.startWindowVideoRecording(id);
  try {
    await acquiring;
    windows._closedWindow(id);
    assert.equal(await Promise.race([recording, tick('still acquiring media')]), false);
    assert.equal(cleanups.size, 0);
  } finally {
    grant?.({ getTracks: () => [{ stop() { stopped++; } }] });
  }
  await tick();
  assert.equal(recorders, 0);
  assert.equal(stopped, 1);
}, { tags: ['unit', 'windows', 'async'] });

tests.add('Plotly initialization is cancelled if the window is replaced during document readiness', async function(assert) {
  const jsl = { awaitResource: promise => promise, inter: { lang: { string: id => 'message-' + id } } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  windows.openWindow = () => 1;
  let finish_load;
  const closed = new AbortController();
  windows.open_windows[1] = {
    ready: new Promise(resolve => { finish_load = resolve; }),
    _closedSignal: () => closed.signal
  };
  const plot = windows.openPlotlyjs();
  windows.open_windows[1] = { get context() { assert.fail('Read a replacement window context'); } };
  finish_load();
  await assert.rejects(plot, /message-785/);
});

tests.add('Mermaid initialization closes its window when the graph viewer fails to load', async function(assert) {
  const { windows } = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  const win = windows.open_windows[1];
  const other_window = windows.open_windows[2];
  windows.openWindow = () => 1;
  windows._prepareWindow = async () => win;
  windows._waitForWindowCondition = async () => { throw Error('Viewer timed out'); };
  win.context = { document: { getElementById: () => ({}) } };
  win.close = () => windows._closedWindow(1);

  await assert.rejects(windows.showMermaidGraph('graph TD; A --> B;'), /Viewer timed out/);
  assert.equal(windows.getWindow(1), false);
  assert.equal(windows.getWindow(2), other_window);
});

tests.add('Closing a Mermaid window releases a pending render without a late error or DOM write', async function(assert) {
  const jsl = {
    awaitResource: promise => promise,
    inter: { lang: { string: id => 'message-' + id }, error: () => assert.fail('Logged a cancelled render') }
  };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  windows.openWindow = () => 1;
  const controller = new AbortController();
  let start_render, fail_render;
  const render_started = new Promise(resolve => { start_render = resolve; });
  const graph = { svg_viewer: { attach() { assert.fail('Attached to a closed document'); } } };
  const context = {
    document: { getElementById: id => id === 'graph' ? graph : {} },
    mermaid: {
      parse: async () => true,
      render() {
        start_render();
        return new Promise((_resolve, reject) => { fail_render = reject; });
      }
    }
  };
  windows.open_windows[1] = { ready: Promise.resolve(), context, onClosed() {},
    _closedSignal: () => controller.signal, _rejectClosed: () => controller.abort() };
  const rendering = windows.showMermaidGraph('graph TD; A --> B;');
  const settled = assert.rejects(rendering, /message-785/);
  await render_started;
  windows._closedWindow(1);
  await settled;
  fail_render(Error('Mermaid renderer closed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(graph.innerHTML, undefined);
});

tests.add('The latest Mermaid request owns the diagram when renders finish out of order', async function(assert) {
  const jsl = { awaitResource: promise => promise, inter: { lang: { string: id => String(id) } } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  windows.openWindow = () => 1;
  const graph = { svg_viewer: { attach() {} }, style: {} };
  let complete_old, start_old;
  const started = new Promise(resolve => { start_old = resolve; });
  const render_ids = [];
  const parsed = [];
  const context = {
    document: { getElementById: id => id === 'graph' ? graph : {} },
    mermaid: {
      parse: async definition => { parsed.push(definition); return true; },
      render(id, definition) {
        render_ids.push(id);
        if(definition === 'older') {
          start_old();
          return new Promise(resolve => { complete_old = resolve; });
        }
        return Promise.resolve({ svg: definition });
      }
    }
  };
  const controller = new AbortController();
  windows.open_windows[1] = { ready: Promise.resolve(), context, _closedSignal: () => controller.signal };
  await windows.showMermaidGraph('initial');
  const old = context.showGraph('older');
  await started;
  await context.showGraph('newer');
  complete_old({ svg: 'older' });
  await old;
  assert.equal(graph.innerHTML, 'newer');
  assert.equal(new Set(render_ids).size, 3);

  parsed.length = 0;
  await Promise.all(Array.from({ length: 64 }, (_, index) => context.showGraph('update-' + index)));
  assert.deepEqual(parsed, ['update-63']);
  assert.equal(graph.innerHTML, 'update-63');
});

tests.add('workspace clear cancels a Mermaid render without writing its late result', async function(assert) {
  let workspace = new AbortController();
  const jsl = {
    awaitResource: promise => promise,
    inter: {
      lang: { string: String }, execution: { signal: () => workspace.signal },
      error: error => assert.fail(String(error))
    }
  };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  windows.openWindow = () => 1;
  let release, started;
  const rendering = new Promise(resolve => { started = resolve; });
  const graph = { svg_viewer: { attach() {} }, style: {} };
  const context = {
    document: { getElementById: id => id === 'graph' ? graph : {} },
    mermaid: {
      parse: async () => true,
      render(_id, definition) {
        if(definition !== 'old') return Promise.resolve({ svg: definition });
        started();
        return new Promise(resolve => { release = resolve; });
      }
    }
  };
  const closed = new AbortController();
  windows.open_windows[1] = { ready: Promise.resolve(), context, _closedSignal: () => closed.signal };
  await windows.showMermaidGraph('initial');
  const pending = context.showGraph('old');
  await rendering;
  const retired = workspace;
  workspace = new AbortController();
  retired.abort();
  try {
    await pending;
  } finally {
    release({ svg: 'old' });
    await require('node:timers/promises').setImmediate();
  }
  assert.equal(graph.innerHTML, 'initial');
  await context.showGraph('current');
  assert.equal(graph.innerHTML, 'current');
});

tests.add('A host window load failure rejects the public readiness promise', async function(assert) {
  const failure = new Error('host load failed');
  const closed = [];
  const jsl = { inter: { env: {
    pathIsAbsolute: () => true,
    checkFile: () => true,
    openWindow: () => [{ document: {} }, Promise.reject(failure)],
    closeWindow: wid => { closed.push(wid); }
  } } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  jsl.inter.windows = windows;
  const win = windows.getWindow(windows.openWindow('/loading.html'));
  assert.equal(await win.ready.catch(error => error), failure);
  assert.equal(windows.getWindow(win.wid), false);
  assert.deepEqual(closed, [win.wid]);
}, { tags: ['unit', 'windows', 'async'] });

tests.add('Host closure during loading rejects readiness before the close notification', async function(assert) {
  const closed = [];
  const context = {};
  Object.defineProperty(context, 'document', {
    get() { assert.fail('The closed window document was accessed'); }
  });
  const jsl = { inter: { lang: { string: () => 'Window closed' }, env: {
    pathIsAbsolute: () => true,
    checkFile: () => true,
    openWindow: () => [context, Promise.resolve(null)],
    closeWindow: wid => { closed.push(wid); return false; }
  } } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  jsl.inter.windows = windows;
  const win = windows.getWindow(windows.openWindow('/loading.html'));
  await assert.rejects(win.ready, /Window closed/);
  assert.equal(windows.getWindow(win.wid), false);
  assert.equal(win._closedSignal().aborted, true);
  assert.deepEqual(closed, [win.wid]);
}, { tags: ['unit', 'windows', 'async'] });

tests.add('Language changes skip loading windows and apply the latest language when they become ready', async function(assert) {
  let finishLoading;
  const loading = new Promise(resolve => { finishLoading = resolve; });
  const style = { cssRules: [], insertRule(rule, index) { this.cssRules.splice(index, 0, rule); } };
  const context = { document: {
    createElement: () => ({ sheet: style }),
    head: { appendChild() {} },
    querySelectorAll: () => []
  } };
  const jsl = { inter: { lang: { lang: 'en', string: String }, env: {
    pathIsAbsolute: () => true, checkFile: () => true,
    openWindow: () => [context, loading]
  } } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  jsl.inter.windows = windows;
  const win = windows.getWindow(windows.openWindow('/loading.html'));
  jsl.inter.lang.lang = 'rs';
  windows._updateLanguage();
  finishLoading();
  await win.ready;
  assert.equal(style.cssRules[1], 'lang.rs { display: initial }');
  windows._closedWindow(win.wid);
  context.document.querySelectorAll = () => assert.fail('Retired window was accessed');
  win._updateLanguage();
}, { tags: ['unit', 'windows', 'async'] });

tests.add('an invalid Three.js import is rejected before opening a view', async function(assert) {
  const { windows, jsl } = PRDC_JSLAB_SANDBOX_TESTS_WINDOWS_TEST_HELPER.createWindowsHarness();
  jsl.inter.lang = { string: id => 'message-' + id };
  jsl.inter.env.error = message => { throw Error(message); };
  windows.openWindow = () => assert.fail('Opened a view for an invalid import');

  await assert.rejects(windows.openWindow3D([{ import: '*', from: 'three' }]), /message-200/);
});

tests.add('a failed Three.js import closes only the unfinished view', async function(assert) {
  const jsl = { awaitResource: promise => promise, inter: { lang: { string: id => 'message-' + id } } };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  windows.openWindow = () => 1;
  const closed = new AbortController();
  const context = {
    document: {
      createElement: () => ({}),
      body: { appendChild(script) { script.onerror(); } }
    }
  };
  const existing = {};
  windows.open_windows[2] = existing;
  windows.open_windows[1] = {
    context, ready: Promise.resolve(),
    _closedSignal: () => closed.signal,
    _rejectClosed: () => closed.abort(),
    onClosed() {},
    close: () => windows._closedWindow(1)
  };
  await assert.rejects(windows.openWindow3D(), /message-787/);
  assert.equal(closed.signal.aborted, true);
  assert.equal(windows.getWindow(1), false);
  assert.equal(windows.getWindow(2), existing);
  assert.equal(context.sceneToJSON, undefined);
}, { tags: ['unit', 'windows', 'async'] });

tests.add('3D scene dialogs discard late selections after workspace clear or window close', async function(assert) {
  const output = [];
  const path = '/scene.json';
  const context = {
    document: {
      createElement: () => ({}),
      body: { appendChild() { context.imports_ready = true; } }
    },
    THREE: {

      /**
       * Simulates a loader associated with the 3D window.
       */
      ObjectLoader: class {

        /**
         * Returns the scene data unchanged for the test.
         * @param {Object} data Stored scene.
         * @returns {Object} Parsed scene.
         */
        parse(data) { return data; }
      }
    },
    scene: { toJSON: () => ({ name: 'scene' }) }
  };
  const jsl = {
    awaitResource: promise => promise,
    inter: {
      lang: { string: id => 'message-' + id, currentString: id => String(id) },
      env: {
        showSaveDialog: async () => ({ canceled: false, filePath: path }),
        showOpenDialog: async () => ({ canceled: false, filePaths: [path] }),
        checkFile: file => file === path,
        pathIsAbsolute: file => file.startsWith('/'),
        readFileSync: () => '{"name":"scene"}',
        writeFileSync: (file, data) => output.push([file, data]),
        error: error => assert.fail(error)
      }
    }
  };
  const windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  windows.openWindow = () => 1;
  const close = new AbortController();
  windows.open_windows[1] = {
    context,
    ready: Promise.resolve(),
    _closedSignal: () => close.signal,
    _rejectClosed: () => close.abort(),
    onClosed() {}
  };
  await windows.openWindow3D();
  await context.sceneToJSON();
  assert.deepEqual(output, [[path, '{"name":"scene"}']]);
  assert.deepEqual(await context.sceneFromJSON(), { name: 'scene' });
  jsl.inter.env.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
  assert.equal(await context.sceneFromJSON(), false);

  let workspace = new AbortController();
  jsl.inter.execution = { signal: () => workspace.signal };
  let finish_save, finish_open, picker_save_signal, picker_open_signal;
  jsl.inter.env.showSaveDialog = (_options, signal) =>
    new Promise((_resolve, reject) => { picker_save_signal = signal; finish_save = reject; });
  jsl.inter.env.showOpenDialog = (_options, signal) =>
    new Promise(resolve => { picker_open_signal = signal; finish_open = resolve; });
  const before_clear = Promise.allSettled([context.sceneToJSON(), context.sceneFromJSON()]);
  workspace.abort();
  const cleared = await Promise.race([before_clear, new Promise(setImmediate)]);
  finish_save(Error('Late workspace picker failure'));
  finish_open({ filePaths: [path] });
  await before_clear;
  assert.deepEqual(cleared, [{ status: 'fulfilled', value: false }, { status: 'fulfilled', value: false }]);
  assert.deepEqual([picker_save_signal?.aborted, picker_open_signal?.aborted], [true, true]);
  assert.deepEqual(output, [[path, '{"name":"scene"}']]);
  assert.equal(close.signal.aborted, false);
  workspace = new AbortController();

  let fail_write, write_signal;
  const pick_save = jsl.inter.env.showSaveDialog;
  jsl.inter.env.showSaveDialog = async () => ({ filePath: path });
  jsl.inter.env.saveLocalFile = (_target, _data, _options, signal) =>
    new Promise((_resolve, reject) => { write_signal = signal; fail_write = reject; });
  const write = context.sceneToJSON();
  await new Promise(setImmediate);
  workspace.abort();
  const write_released = await Promise.race([write, new Promise(setImmediate)]);
  fail_write(Error('Late browser write failure'));
  assert.equal(write_released, false);
  assert.equal(write_signal?.aborted, true);
  jsl.inter.env.showSaveDialog = pick_save;
  delete jsl.inter.env.saveLocalFile;
  workspace = new AbortController();

  const saving = context.sceneToJSON();
  const loading = context.sceneFromJSON();
  windows._closedWindow(1);
  jsl.inter.env.readFileSync = () => assert.fail('Read a scene after its window closed');
  context.scene.toJSON = () => assert.fail('Serialized a scene after its window closed');
  const settled = await Promise.race([
    Promise.all([saving, loading]),
    new Promise(resolve => setImmediate(resolve))
  ]);
  assert.deepEqual(settled, [false, false]);
  finish_save(new Error('Late picker failure'));
  finish_open({ canceled: false, filePaths: [path] });
  assert.deepEqual([picker_save_signal?.aborted, picker_open_signal?.aborted], [true, true]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await context.sceneToJSON(path), false);
  assert.equal(await context.sceneFromJSON(path), false);
  assert.equal(output.length, 1);
});

exports.MODULE_TESTS = tests;
