/**
 * @file JSLAB windows submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { addWindowRendererTest } = require('../../../tester/fixtures/plot-renderer');
const { addFilePickerTest, filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { addDeviceMediaTest } = require('../../../tester/fixtures/video-call-media');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('window controls resize, move and print the selected managed window', async function(assert) {
  const first = openWindow('blank.html');
  const second = openWindow('blank.html');
  try {
    const win = getWindow(first);
    const other = getWindow(second);
    await win.ready;
    await other.ready;
    const other_size = await getWindowSize(second);
    const other_position = await getWindowPos(second);
    await setWindowSize(first, 520, 350);
    assert.equal((await getWindowSize(first))[0], 520);
    assert.ok((await getWindowSize(first))[1] >= 350);
    await setWindowPos(first, 45, 58);
    assert.deepEqual(await getWindowPos(first), [45, 58]);
    assert.deepEqual(await getWindowSize(second), other_size);
    assert.deepEqual(await getWindowPos(second), other_position);
    await setWindowResizable(first, false);
    await setWindowMovable(first, false);
    await setWindowOpacity(first, 0.8);
    await hideWindow(first);
    await showWindow(first);
    await focusWindow(first);
    await moveTopWindow(first);
    win.dom.body.textContent = 'Managed window PDF test';
    const pdf = await printWindowToPdf(first, { pageSize: 'A4' });
    assert.ok(pdf.length > 100);
    assert.equal(String.fromCharCode(...pdf.slice(0, 5)), '%PDF-');
  } finally {
    await closeWindow(first);
    await closeWindow(second);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'], timeout_ms: 30000 });

tests.add('Managed windows preserve DOM references, structured values and event registrations', async function(assert) {
  const id = openWindow('blank.html');
  try {
    const win = getWindow(id);
    assert.equal(await win.ready, true);
    const { context, dom } = win;
    const button = dom.createElement('button');
    button.id = 'gui-bridge-probe';
    dom.body.appendChild(button);
    assert.equal(dom.getElementById(button.id), button);
    assert.equal(button.ownerDocument, dom);

    const text = '\u20ac'.repeat(40000);
    button.textContent = text;
    assert.equal(dom.querySelector('#gui-bridge-probe').textContent, text);
    const value = { bytes: new Float64Array([1, 2]), missing: undefined, number: NaN, integer: 42n };
    value.self = value;
    const event = new context.CustomEvent('gui-bridge-value', { detail: value });
    const detail = event.detail;
    assert.equal(event.detail, detail);
    assert.equal(detail.self, detail);
    assert.equal(detail.bytes[1], 2);
    assert.equal(detail.integer, 42n);
    assert.ok(Number.isNaN(detail.number));
    assert.ok(Object.keys(detail).includes('missing'));
    assert.equal(detail.missing, undefined);
    assert.equal(delete detail.missing, true);
    assert.equal('missing' in detail, false);
    assert.throws(() => dom.querySelector('['), /selector/i);
    assert.equal(await context.Promise.resolve(42), 42);

    const calls = [];
    function listener(event) { calls.push(this === button && event.detail === detail ? 'listener' : 'wrong receiver'); }
    const independent = () => calls.push('independent');
    button.addEventListener(event.type, listener);
    button.addEventListener(event.type, listener);
    button.addEventListener(event.type, independent);
    button.dispatchEvent(event);
    await assert.waitFor(() => calls.length >= 2, 'both real event registrations fire');
    assert.deepEqual(calls, ['listener', 'independent']);

    button.removeEventListener(event.type, listener);
    button.dispatchEvent(event);
    await assert.waitFor(() => calls.length >= 3, 'the surviving event registration fires');
    assert.deepEqual(calls, ['listener', 'independent', 'independent']);
  } finally {
    await closeWindow(id);
  }
}, { tags: ['command-window', 'windows', 'managed-window-dom'], timeout_ms: 25000 });

tests.add('Managed windows deliver real frame and timer callbacks and retire them on close', async function(assert) {
  const firstId = openWindow('blank.html');
  const secondId = openWindow('blank.html');
  try {
    const first = getWindow(firstId);
    const second = getWindow(secondId);
    await first.ready;
    await second.ready;
    const a = first.context;
    const b = second.context;
    first.dom.body.textContent = 'Managed timer source';
    second.dom.body.textContent = 'Independent timer source';

    const token = { name: 'managed timer argument' };
    const frames = [];
    const timeoutReceivers = [];
    const requestFrame = a.requestAnimationFrame;
    assert.equal(a.requestAnimationFrame, requestFrame);
    const draw = requestFrame.bind(a);
    for(let index = 0; index < 12; index++) {
      draw(timestamp => frames.push([index, timestamp]));
      a.setTimeout(function(value) { timeoutReceivers.push(this === a && value === token); }, 0, token);
    }
    await assert.waitFor(() => frames.length === 12 && timeoutReceivers.length === 12, 'both sets of browser callbacks finish');
    assert.deepEqual(frames.map(([index]) => index), Array.from({ length: 12 }, (_, index) => index));
    assert.ok(frames.every(([, timestamp]) => Number.isFinite(timestamp)));
    assert.ok(timeoutReceivers.every(Boolean));

    let canceled = 0;
    let retired = 0;
    let neighbor = 0;
    const canceledTimeout = a.setTimeout(() => { canceled++; }, 1);
    a.clearInterval(canceledTimeout);
    const canceledInterval = a.setInterval(() => { canceled++; }, 1);
    a.clearTimeout(canceledInterval);
    a.setInterval(() => { retired++; }, 10);
    const keep = b.setInterval(() => { neighbor++; }, 10);
    await assert.waitFor(() => retired > 0 && neighbor > 0, 'both real windows deliver interval callbacks');
    assert.equal(await closeWindow(firstId), true);
    const stopped = retired;
    const progress = neighbor;
    await assert.waitFor(() => neighbor >= progress + 3, 'the second window continues to deliver callbacks');
    b.clearInterval(keep);
    assert.equal(retired, stopped);
    assert.equal(canceled, 0);
  } finally {
    if(getWindow(firstId)) await closeWindow(firstId);
    if(getWindow(secondId)) await closeWindow(secondId);
  }
}, { tags: ['command-window', 'windows', 'managed-window-timers'], timeout_ms: 35000 });

tests.add('window helpers return false for unknown IDs', function(assert) {
  const { windows } = jsl.inter;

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
}, { tags: ['command-window', 'windows', 'managed-windows'] });

tests.add('active window helpers follow the most recently opened surviving window', async function(assert) {
  const { windows } = jsl.inter;
  const first = windows.openWindow('blank.html');
  const second = windows.openWindow('blank.html');
  try {
    await windows.getWindow(first).ready;
    await windows.getWindow(second).ready;
    assert.equal(windows.getCurrentWindow().wid, second);
    assert.equal(windows.gcw().wid, second);
    windows.closeWindows(second);
    await assert.waitFor(() => !windows.getWindow(second), 'second window closes');
    assert.equal(windows.getCurrentWindow().wid, first);
  } finally {
    await windows.closeWindow(second);
    await windows.closeWindow(first);
  }
}, { tags: ['command-window', 'windows', 'managed-windows'] });

tests.add('window language updates and active-window fallback apply to real documents', async function(assert) {
  const { windows, lang } = jsl.inter;
  const language_before = lang.lang;
  const next_language = language_before === 'rs' ? 'en' : 'rs';
  const first = openWindow('blank.html');
  const second = openWindow('blank.html');
  try {
    const first_win = getWindow(first);
    const second_win = getWindow(second);
    await first_win.ready;
    await second_win.ready;
    assert.equal(windows.gcw().wid, second);
    lang.lang = next_language;
    windows._updateLanguage();
    for(const win of [first_win, second_win]) {
      assert.equal(win.lang_styles.cssRules[1].selectorText, 'lang.' + next_language);
    }
    let closed = 0;
    second_win.onClosed = () => { closed++; };
    assert.equal(await closeWindow(second), true);
    assert.equal(closed, 1);
    assert.equal(windows.gcw().wid, first);
  } finally {
    await closeWindow(first);
    await closeWindow(second);
    lang.lang = language_before;
    windows._updateLanguage();
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'] });

tests.add('Canvas startup retires a closed view and a new canvas can load', async function(assert) {
  const { windows, lang } = jsl.inter;
  const baseline = new Set(jsl.cleanup_registry);
  const pending = openCanvas().then(() => null, error => error.message);
  const retired = windows.gcw();
  try {
    assert.equal(await closeWindow(retired.wid), true);
    assert.equal(await pending, lang.string(785));
    assert.equal(getWindow(retired.wid), false);
    assert.equal(retired.dom, undefined);
    assert.deepEqual(jsl.cleanup_registry.filter(entry => !baseline.has(entry)), []);
    const canvas = await openCanvas();
    assert.equal(canvas.svg.id, 'd3-svg');
    assert.equal(canvas.canvas.id, 'd3-canvas');
    assert.equal(typeof canvas.d3.select, 'function');
  } finally {
    const current = windows.gcw();
    if(current && current.wid !== retired.wid) await closeWindow(current.wid);
    await closeWindow(retired.wid);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'], timeout_ms: 25000 });

addWindowRendererTest(tests, 'documentation startup reports a window title failure to its caller', async function(assert, observe) {
  const { windows, lang } = jsl.inter;
  const opening = openDocumentation('file-system');
  const failure = assert.rejects(opening, /JSLAB test documentation title delivery failed/);
  const window = windows.gcw();
  let title;
  try {
    observe.figure(window, {
      async setTitle(proceed, value) {
        await proceed();
        title = value;
        throw Error('JSLAB test documentation title delivery failed');
      }
    });
    await failure;
    assert.equal(title, lang.currentString(533));
    assert.equal(window.context.location.hash, '#file-system');
  } finally {
    await window.close();
  }
}, { tags: ['windows', 'window-startup'] });

addWindowRendererTest(tests, 'Discourse sets its managed title before the blank page navigates away', async function(assert, observe) {
  const { windows, lang } = jsl.inter;
  const opening = openDiscourse();
  const window = windows.gcw();
  const actions = [];
  try {
    observe.figure(window, {
      async setTitle(proceed, title) {
        const result = await proceed();
        actions.push(title);
        return result;
      }
    });
    observe.contextRead(window, {
      location(read) {
        const location = read();
        return new Proxy(Object.create(null), {
          set(_target, member, value) {
            if(member === 'href') {
              actions.push(value);
              return Reflect.set(location, 'hash', '#jslab-discourse-navigation');
            }
            return Reflect.set(location, member, value);
          }
        });
      }
    });
    await opening;
    assert.deepEqual(actions, [lang.currentString(534), 'https://discourse.jsl.pr-dc.com/']);
    assert.ok(window.dom);
  } finally {
    await window.close();
  }
}, { tags: ['windows', 'window-startup'] });

tests.add('webpage setup refuses navigation after its blank window is retired', async function(assert) {
  const { windows, lang } = jsl.inter;
  const opening = openWebpage('about:blank#retired-navigation').then(() => null, error => error.message);
  const win = windows.gcw();
  try {
    assert.equal(await closeWindow(win.wid), true);
    assert.equal(await opening, lang.string(785));
    assert.equal(getWindow(win.wid), false);
    assert.equal(win.dom, undefined);
  } finally {
    await closeWindow(win.wid);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'] });

tests.add('workspace clear closes unfinished auxiliary documents without initializing them', async function(assert) {
  const { execution, windows } = jsl.inter;
  for(const [method, args] of [
    ['openCanvas', []], ['openPlotlyjs', []], ['openWindowBlank', []],
    ['openDocumentation', []], ['openWindow3D', []],
    ['showMermaidGraph', ['graph TD; A --> B']]
  ]) {
    const opening = windows[method](...args).then(() => 'opened', error => error.name);
    const win = windows.gcw();
    assert.ok(win, method + ' creates a window');
    try {
      execution.clearWorkspaceResources();
      assert.equal(await opening, 'JslabInterrupted', method);
      assert.equal(windows.getWindow(win.wid), false, method);
      assert.equal(win._closedSignal().aborted, true, method);
      assert.equal(win.dom, undefined, method + ' does not initialize the retired document');
    } finally {
      await windows.closeWindow(win.wid);
    }
  }
}, { tags: ['command-window', 'windows', 'managed-windows'], timeout_ms: 30000 });

tests.add('window dependency polling stops on timeout and window closure', async function(assert) {
  const { windows, lang } = jsl.inter;
  const wid = windows.openWindow('blank.html');
  try {
    await windows.getWindow(wid).ready;
    let checks = 0;
    const condition = () => { checks++; return false; };
    const timed_out = await windows._waitForWindowCondition(wid, condition, 35)
      .then(() => null, error => error.message);
    assert.equal(timed_out, lang.string(787));
    assert.ok(checks > 1);
    const pending = windows._waitForWindowCondition(wid, condition)
      .then(() => null, error => error.message);
    await windows.closeWindow(wid);
    assert.equal(await pending, lang.string(785));
    const final_checks = checks;
    await new Promise(resolve => setTimeout(resolve, 75));
    assert.equal(checks, final_checks);
  } finally {
    await windows.closeWindow(wid);
  }
}, { tags: ['command-window', 'windows', 'managed-windows'] });

tests.add('a ready window closes through the environment window API', async function(assert) {
  const { windows } = jsl.inter;
  const wid = windows.openWindow('blank.html');
  const win = windows.getWindow(wid);
  try {
    assert.equal(await win.ready, true);
    assert.ok(win.dom.body);
    let closes = 0;
    win.onClosed = () => { closes++; };
    assert.equal(await win.close(), true);
    assert.equal(windows.getWindow(wid), false);
    assert.equal(closes, 1);
    assert.equal(await win.close(), false);
    assert.equal(await win.getSize(), false);
  } finally {
    await windows.closeWindow(wid);
  }
}, { tags: ['command-window', 'windows', 'managed-windows'] });

tests.add('a loading window closes without waiting for document readiness', async function(assert) {
  const { windows, lang } = jsl.inter;
  const wid = windows.openWindow('blank.html');
  const win = windows.getWindow(wid);
  const closed = win.ready.then(() => null, error => error.message);
  try {
    assert.equal(await win.close(), true);
    assert.equal(await closed, lang.string(785));
    assert.equal(windows.getWindow(wid), false);
    assert.equal(win._closedSignal().aborted, true);
  } finally {
    await windows.closeWindow(wid);
  }
}, { tags: ['command-window', 'windows', 'managed-windows'] });

tests.add('window readiness survives the internal module view wrapping registry instances', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = jsl.inter.windows.open_windows[wid];
    assert.equal(await win.ready, true);
    assert.ok(win.dom.body);
    assert.equal(win.wid, getWindow(wid).wid);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'windows', 'managed-windows'] });

tests.add('Closing a loading window retires it before calling its close handler', async function(assert) {
  const { windows, lang } = jsl.inter;
  const survivor = windows.openWindow('blank.html');
  const id = windows.openWindow('blank.html');
  const win = windows.getWindow(id);
  let closed;
  const focus = win.focus().then(() => null, error => error.message);
  win.onClosed = () => {
    closed = [win._closedSignal().aborted, windows.getWindow(id), windows.gcw().wid];
    throw new Error('close callback failed');
  };
  try {
    assert.equal(await win.close().then(() => null, error => error.message), 'close callback failed');
    assert.equal(await focus, lang.string(785));
    assert.deepEqual(closed, [true, false, survivor]);
    assert.equal(await windows.getWindow(survivor).ready, true);
  } finally {
    await windows.closeWindow(id);
    await windows.closeWindow(survivor);
  }
}, { tags: ['command-window', 'windows', 'managed-windows'] });

tests.add('Closing all windows finishes the original snapshot and preserves newly opened windows', async function(assert) {
  const { windows } = jsl.inter;
  const first = openWindow('blank.html');
  const second = openWindow('blank.html');
  let replacement;
  try {
    await getWindow(first).ready;
    await getWindow(second).ready;
    const handled = [];
    getWindow(first).onClosed = () => {
      handled.push(first);
      replacement = openWindow('blank.html');
      throw Error('close callback failed');
    };
    getWindow(second).onClosed = () => { handled.push(second); };
    assert.throws(() => windows._closeAllWindows(), /close callback failed/);
    assert.deepEqual(handled, [first, second]);
    assert.equal(getWindow(first), false);
    assert.equal(getWindow(second), false);
    assert.equal(await getWindow(replacement).ready, true);
  } finally {
    await closeWindow(first);
    await closeWindow(second);
    if(replacement) await closeWindow(replacement);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'], timeout_ms: 20000 });

tests.add('Managed windows reopen repeatedly while earlier renderers finish closing', async function(assert) {
  const { windows } = jsl.inter;
  const original = Object.keys(windows.open_windows);
  const owned = [];
  const closing = [];
  try {
    for(let round = 0; round < 4; round++) {
      const pair = [openWindow('blank.html'), openWindow('blank.html')];
      owned.push(...pair);
      await jsl._Promise.all(pair.map(async id => {
        const owner = getWindow(id);
        await owner.ready;
        assert.ok(owner.dom.body);
        assert.equal(getWindow(id), owner);
      }));
      closing.push(...pair.map(id => closeWindow(id)));
    }
    const results = await jsl._Promise.all(closing);
    assert.equal(results.length, owned.length);
    assert.ok(results.every(result => result === true));
    assert.deepEqual(Object.keys(windows.open_windows), original);
  } finally {
    await jsl._Promise.allSettled([...closing, ...owned.map(id => closeWindow(id))]);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'], timeout_ms: 25000 });

tests.add('A rejecting async window close callback is reported once and leaves other windows free to close', async function(assert) {
  const { windows } = jsl.inter;
  const first = windows.openWindow('blank.html');
  const second = windows.openWindow('blank.html');
  const win = windows.getWindow(first);
  const survivor = windows.getWindow(second);
  try {
    await win.ready;
    await survivor.ready;
    let reject_cleanup;
    let reads = 0;
    let close_calls = 0;
    win.onClosed = () => {
      close_calls++;
      return {
        get then() {
          if(++reads > 1) throw Error('then read twice');
          return (_resolve, reject) => { reject_cleanup = reject; };
        }
      };
    };
    assert.equal(await win.close(), true);
    assert.equal(await survivor.close(), true);
    assert.equal(await win.close(), false);
    assert.equal(close_calls, 1);
    assert.equal(reads, 1);
    reject_cleanup(Error('async window cleanup failed'));
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
  } finally {
    await windows.closeWindow(first);
    await windows.closeWindow(second);
  }
}, { tags: ['command-window', 'windows', 'managed-windows'],
  expected_command_errors: [/^Error: (?:Error: )?async window cleanup failed(?:\n|$)/] });

tests.add('Retired window handles refuse operations while live windows retain their documents', async function(assert) {
  const first = openWindow('blank.html');
  const second = openWindow('blank.html');
  try {
    const retired = getWindow(first);
    const survivor = getWindow(second);
    await retired.ready;
    await survivor.ready;
    const retired_assets = retired.dom.head.children.length;
    const active_assets = survivor.dom.head.children.length;
    const closing = closeWindow(first);
    assert.equal(await closing, true);
    assert.equal(await retired.setTitle('Retired window'), false);
    assert.equal(await retired.close(), false);
    assert.equal(await retired.startVideoRecording(), false);
    retired.addScript('retired.js');
    retired.addLinkStylesheet('retired.css');
    assert.equal(retired.dom.head.children.length, retired_assets);
    assert.equal(survivor.dom.head.children.length, active_assets);
    await survivor.setTitle('Still open');
    const frame = survivor.context.frameElement;
    const caption = frame?.closest('[data-window-id]')?.querySelector('.web-window-title');
    assert.equal(caption?.textContent ?? survivor.dom.title, 'Still open');
    assert.equal(getWindow(second).wid, second);
  } finally {
    await closeWindow(first);
    await closeWindow(second);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'], timeout_ms: 25000 });

tests.add('Closing a window settles an in-flight PDF export', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    win.dom.body.innerHTML = '<p>Managed window print content</p>'.repeat(400);
    const pending = win.printToPdf({ pageSize: 'A4', printBackground: true });
    await jsl._Promise.resolve();
    assert.equal(await closeWindow(wid), true);
    assert.equal(await pending, false);
    assert.equal(await win.printToPdf({}), false);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'], timeout_ms: 20000 });

addDeviceMediaTest(tests, 'Closing a recording source window cancels startup and stops a late media stream', async function(assert, media) {
  const { windows } = jsl.inter;
  const cleanup_count = jsl.cleanup_registry.length;
  const id = openWindow('blank.html');
  const window = getWindow(id);
  let settled = false;
  try {
    await window.ready;
    await window.setTitle('JSLAB recording source ' + Date.now());
    await window.show();
    const opening = windows.startWindowVideoRecording(id, { mimeType: 'video/webm' }).then(result => {
      settled = true;
      return result;
    });
    const request = await media.requested(0);
    assert.ok(request.video.mandatory.chromeMediaSourceId.startsWith('window:'));
    await window.close();
    await assert.waitFor(() => settled, 'the closed source to release its pending recording before media arrives');
    assert.equal(await opening, false);
    assert.equal(jsl.cleanup_registry.length, cleanup_count);
    media.deliver();
    const status = await media.waitForTracks(['ended']);
    assert.equal(status.recorder_starts, 0);
  } finally {
    await window.close();
  }
}, { tags: ['windows', 'window-startup'], gui_requires: ['native-figure-media'] });

tests.add('Closing Plotly during document readiness leaves subsequent plots usable', async function(assert) {
  const { windows, lang } = jsl.inter;
  const opening = openPlotlyjs().then(() => null, error => error.message);
  const retired = windows.gcw();
  let live;
  try {
    assert.equal(await closeWindow(retired.wid), true);
    assert.equal(await opening, lang.string(785));
    assert.equal(retired.dom, undefined);
    const next = openPlotlyjs();
    live = windows.gcw();
    const context = await next;
    assert.ok(live.wid !== retired.wid);
    assert.ok(typeof context.Plotly.newPlot === 'function');
    assert.equal(context.plot_cont.id, 'plot-cont');
    assert.equal(await retired.close(), false);
    assert.equal(getWindow(live.wid).wid, live.wid);
  } finally {
    await closeWindow(retired.wid);
    if(live) await closeWindow(live.wid);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'], timeout_ms: 25000 });

tests.add('Mermaid initialization closes its window when the graph viewer is unavailable', async function(assert) {
  const { windows, lang } = jsl.inter;
  const survivor = openWindow('blank.html');
  const opening = showMermaidGraph('graph TD; A --> B;').then(() => null, error => error.message);
  const graph_window = windows.gcw();
  try {
    await graph_window.ready;
    graph_window.dom.getElementById('graph').remove();
    assert.equal(await opening, lang.string(787));
    assert.equal(getWindow(graph_window.wid), false);
    assert.equal(graph_window._closedSignal().aborted, true);
    assert.equal(await getWindow(survivor).ready, true);
  } finally {
    await closeWindow(graph_window.wid);
    await closeWindow(survivor);
  }
}, { tags: ['command-window', 'windows', 'window-startup'], timeout_ms: 35000 });

tests.add('Closing a Mermaid window releases a pending render without a late error or DOM write', async function(assert) {
  const { windows } = jsl.inter;
  const startup = showMermaidGraph('graph TD; A[Initial graph] --> B[End];');
  const wid = windows.gcw().wid;
  try {
    const context = await startup;
    const graph = context.document.getElementById('graph');
    const initial = graph.innerHTML;
    const chain = Array.from({ length: 40 }, (_, index) => 'N' + index).join(' --> ');
    const pending = context.showGraph('graph TD; ' + chain + ';');
    await jsl._Promise.resolve();
    assert.equal(await closeWindow(wid), true);
    await pending;
    assert.equal(getWindow(wid), false);
    assert.equal(graph.innerHTML, initial);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'], timeout_ms: 25000 });

tests.add('The latest Mermaid update owns the rendered diagram', async function(assert) {
  const { windows } = jsl.inter;
  const startup = showMermaidGraph('graph TD; A[Initial node] --> B[End];');
  const wid = windows.gcw().wid;
  try {
    const context = await startup;
    const graph = context.document.getElementById('graph');
    const initial = graph.querySelector('svg');
    assert.ok(initial.textContent.includes('Initial node'));
    await context.showGraph('graph TD; A[Replacement node] --> B[End];');
    const replacement = graph.querySelector('svg');
    assert.ok(replacement.textContent.includes('Replacement node'));
    assert.ok(initial.id && replacement.id);
    assert.notEqual(replacement.id, initial.id);
    const updates = Array.from({ length: 12 }, (_, index) =>
      context.showGraph('graph TD; A[Revision ' + index + '] --> B[End];'));
    await jsl._Promise.all(updates);
    const svg = graph.querySelector('svg');
    assert.ok(svg.textContent.includes('Revision 11'));
    assert.equal(graph.querySelectorAll('svg').length, 1);
    assert.equal(graph.style.display, 'block');
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'], timeout_ms: 25000 });

tests.add('workspace clear cancels a Mermaid update and retains the completed diagram', async function(assert) {
  const { execution, windows } = jsl.inter;
  const startup = showMermaidGraph('graph TD; A[Completed diagram] --> B[End];');
  const wid = windows.gcw().wid;
  try {
    const context = await startup;
    const graph = context.document.getElementById('graph');
    const pending = context.showGraph('graph TD; A[Retired diagram] --> B[End];');
    await jsl._Promise.resolve();
    execution.clearWorkspaceResources();
    await pending;
    assert.ok(graph.querySelector('svg').textContent.includes('Completed diagram'));
    await context.showGraph('graph TD; A[Current diagram] --> B[End];');
    assert.ok(graph.querySelector('svg').textContent.includes('Current diagram'));
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'], timeout_ms: 25000 });

addWindowRendererTest(tests, 'A host window load failure rejects the public readiness promise', async function(assert, observe) {
  const wid = openWindow('blank.html');
  const window = getWindow(wid);
  const failure = Error('JSLAB test host document load failed');
  let loaded = false, closes = 0;
  try {
    window.onClosed = () => { closes++; };
    observe.contextRead(window, {
      document(read) {
        loaded = !!read();
        throw failure;
      }
    });
    assert.equal(await window.ready.catch(error => error), failure);
    assert.equal(loaded, true);
    assert.equal(getWindow(wid), false);
    assert.equal(window._closedSignal().aborted, true);
    assert.equal(closes, 1);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['windows', 'window-startup'] });

tests.add('Closing a loading window through its host rejects readiness', async function(assert) {
  const { lang } = jsl.inter;
  const wid = openWindow('blank.html');
  const win = getWindow(wid);
  const ready = win.ready.then(() => null, error => error.message);
  let notification, replacement;
  win.onClosed = () => { notification = [win._closedSignal().aborted, getWindow(wid)]; };
  try {
    const frame = win.context.frameElement;
    if(frame) {
      const close = frame.closest('[data-window-id]').querySelector('.web-window-action.close');
      assert.ok(close);
      close.click();
    } else {
      win.context.close();
    }
    replacement = openWindow('blank.html');
    assert.equal(await ready, lang.string(785));
    await assert.waitFor(() => notification, 'host close notification');
    assert.deepEqual(notification, [true, false]);
    assert.equal(getWindow(wid), false);
    const current = getWindow(replacement);
    await current.ready;
    assert.ok(current.dom.body);
    assert.equal(getWindow(replacement), current);
  } finally {
    await closeWindow(wid);
    if(replacement) await closeWindow(replacement);
  }
}, { tags: ['command-window', 'windows', 'window-startup'], timeout_ms: 20000 });

tests.add('Electron retires windows with a blocked resource or a file removed during navigation', async function(assert, fixtures) {
  const command = PRDC_JSLAB_GUI_TESTER;
  const peer = fixtures['tcp-silent-peer'];
  try {
    await command.withWorkspaceDirectory({
      name: 'Open a native window whose page is waiting for a real HTTP response',
      fun: function(assert, directory, port) {
        const slow = pathJoin(directory, 'slow-window.html');
        const missing = pathJoin(directory, 'removed-during-navigation.html');
        assert.equal(writeFile(slow, '<script src="http://127.0.0.1:' + port + '/hold.js"></script>'), true);
        assert.equal(writeFile(missing, '<p>File present at the start of navigation</p>'), true);
        const wid = openWindow(slow);
        const owner = getWindow(wid);
        globalThis.gui_native_loading_window = { owner, ready: owner.ready.then(() => null, error => error.message) };
        return missing;
      },
      workspace_directory: {
        args: [peer.port],
        async verify(assert, missing) {
          await assert.waitFor(() => peer.requests().some(({ bytes }) => bytes.toString().startsWith('GET /hold.js ')),
            'the loading document asks its real server for a script');
          await command.runWorkspaceTest({
            name: 'Close a loading document while opening a new window and losing another file',
            workspace_fixture: fixtures['workspace-observation'],
            fun: async function(assert, observe, missing) {
              const { owner, ready } = globalThis.gui_native_loading_window;
              let replacement, failed;
              try {
                owner.context.close();
                replacement = openWindow('blank.html');
                assert.equal(await ready, jsl.inter.lang.string(785));
                assert.equal(getWindow(owner.wid), false);
                const live = getWindow(replacement);
                assert.equal(await live.ready, true);
                assert.ok(live.dom.body);

                observe(jsl.context, 'open', (open, file) => {
                  if(file === missing) assert.equal(deleteFile(missing), true);
                  return open();
                });
                failed = openWindow(missing);
                await assert.rejects(getWindow(failed).ready, /^@openWindow: /);
                await assert.waitFor(() => !getWindow(failed), 'the native window with a missing file retires');
                assert.equal(getWindow(replacement), live);
              } finally {
                if(failed) await closeWindow(failed);
                if(replacement) await closeWindow(replacement);
              }
            }
          }, assert, missing);
        }
      }
    }, assert);
  } finally {
    await command.runWorkspaceTest({
      name: 'Close the pending native window and clear its workspace reference',
      fun: async function() {
        const state = globalThis.gui_native_loading_window;
        if(state) await closeWindow(state.owner.wid);
        delete globalThis.gui_native_loading_window;
      }
    }, assert);
  }
}, { tags: ['gui', 'windows', 'window-startup'], gui_requires: ['native-tcp'],
  gui_overrides: ['tcp-silent-peer', 'workspace-observation'], timeout_ms: 45000,
  expected_runtime_errors: [/^\(node:\d+\) electron: Failed to load URL: file:\/\/\/.*\/gui-directory-[\da-f-]+\/removed-during-navigation\.html with error: ERR_FILE_NOT_FOUND$/] });

tests.add('Language changes skip loading windows and apply the latest language when they become ready', async function(assert) {
  const { windows, lang } = jsl.inter;
  const previous = lang.lang;
  const next = previous === 'rs' ? 'en' : 'rs';
  const wid = openWindow('blank.html');
  const win = getWindow(wid);
  try {
    assert.equal(win.dom, undefined);
    lang.lang = next;
    windows._updateLanguage();
    assert.equal(win.lang_styles, undefined);
    assert.equal(await win.ready, true);
    assert.equal(win.lang_styles.cssRules[1].selectorText, 'lang.' + next);
    assert.equal(await closeWindow(wid), true);
    win._updateLanguage();
  } finally {
    await closeWindow(wid);
    lang.lang = previous;
    windows._updateLanguage();
  }
}, { tags: ['command-window', 'windows', 'managed-window-lifecycle'] });

tests.add('an invalid Three.js import is rejected before opening a view', async function(assert) {
  const { windows, lang } = jsl.inter;
  const before = Object.keys(windows.open_windows);
  const error = await openWindow3D([{ import: '*', from: 'three' }])
    .then(() => null, error => error);
  assert.ok(String(error).includes(lang.string(200)));
  assert.deepEqual(Object.keys(windows.open_windows), before);
}, { tags: ['command-window', 'windows', 'managed-windows'] });

tests.add('A missing Three.js export closes only the unfinished view', async function(assert) {
  const { windows, lang } = jsl.inter;
  const survivor = openWindow('blank.html');
  const opening = openWindow3D([{ import: 'JslabWindowTestMissingExport', from: 'three' }])
    .then(() => null, error => error.message);
  const failed = windows.gcw();
  try {
    const error = await opening;
    assert.ok(error.startsWith(lang.string(787)));
    assert.ok(error.includes(lang.string(805)));
    assert.ok(error.includes('JslabWindowTestMissingExport'));
    assert.equal(failed._closedSignal().aborted, true);
    assert.equal(getWindow(failed.wid), false);
    assert.equal(await getWindow(survivor).ready, true);
    assert.equal(failed.context.sceneToJSON, undefined);
  } finally {
    await closeWindow(failed.wid);
    await closeWindow(survivor);
  }
}, { tags: ['command-window', 'windows', 'window-startup'], timeout_ms: 30000 });


tests.add('A real 3D scene round-trips through the workspace and retired handles cannot write', async function(assert, directory) {
  const { windows } = jsl.inter;
  const opening = openWindow3D([
    { import: ['Object3D', 'Vector3'], from: 'three' },
    { import: '*', as: 'ThreeBundle', from: 'three' }
  ]);
  const wid = windows.gcw().wid;
  const file = pathJoin(directory, 'scene.json');
  const retired_file = pathJoin(directory, 'retired.json');
  try {
    const context = await opening;
    assert.equal(typeof context.Vector3, 'function');
    assert.equal(context.ThreeBundle.REVISION, context.THREE.REVISION);
    const Scene = context.THREE.Scene;
    const Object3D = context.Object3D;
    const scene = new Scene();
    scene.name = 'GUI scene';
    const child = new Object3D();
    child.name = 'saved child';
    child.position.set(1, 2, 3);
    scene.add(child);
    scene.updateMatrixWorld(true);
    await context.sceneToJSON(file, scene);
    const saved = JSON.parse(readFile(file, 'utf8'));
    assert.equal(saved.object.type, 'Scene');
    assert.equal(saved.object.children[0].name, 'saved child');
    const restored = await context.sceneFromJSON(file);
    assert.equal(restored.name, 'GUI scene');
    const restored_child = restored.getObjectByName('saved child');
    assert.deepEqual([restored_child.position.x, restored_child.position.y, restored_child.position.z], [1, 2, 3]);
    const save = context.sceneToJSON;
    const load = context.sceneFromJSON;
    assert.equal(await closeWindow(wid), true);
    assert.equal(await save(retired_file, scene), false);
    assert.equal(await load(file), false);
    assert.equal(existFile(retired_file), false);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'windows', 'window-startup'], workspace_directory: {}, timeout_ms: 25000 });

addFilePickerTest(tests, '3D scene dialogs discard late selections after workspace clear or window close', async function(assert, picker) {
  const { windows, lang } = jsl.inter;
  const opening = openWindow3D();
  const window = windows.gcw();
  try {
    const context = await opening;
    const scene = new context.THREE.Scene();
    scene.name = 'Selected 3D scene';
    const save = context.sceneToJSON;
    const load = context.sceneFromJSON;
    const save_title = lang.currentString(144);
    const open_title = lang.currentString(247);
    await picker.call('prepare', 'save', 'select', save_title);
    await picker.call('prepare', 'open', 'select', open_title);
    await picker.call('seed', JSON.stringify(scene.toJSON()));
    await save(undefined, scene);
    const saved = await picker.call('read-save');
    assert.equal(JSON.parse(saved).object.name, 'Selected 3D scene');
    assert.equal((await load()).name, 'Selected 3D scene');
    await picker.call('prepare', 'open', 'cancel', open_title);
    assert.equal(await load(), false);
    scene.name = 'Retired 3D scene';
    for(const action of ['clear', 'close']) {
      await picker.call('prepare', 'save', 'defer', save_title);
      await picker.call('prepare', 'open', 'defer', open_title);
      const first = (await picker.call('requests')).length;
      let settled = false;
      const pending = jsl._Promise.all([save(undefined, scene), load()]).then(result => {
        settled = true;
        return result;
      });
      try {
        await assert.waitFor(async () => {
          const requests = (await picker.call('requests')).slice(first);
          return requests.some(request => request.kind === 'save') && requests.some(request => request.kind === 'open');
        }, 'both 3D scene dialogs to reach their host');
        if(action === 'clear') {
          void clear;
          assert.equal(window._closedSignal().aborted, false);
        } else {
          assert.equal(await window.close(), true);
        }
        await assert.waitFor(() => settled, 'the retired scene dialogs to settle before selection');
        assert.deepEqual(await pending, [false, false]);
      } finally {
        await picker.call('release', 'save');
        await picker.call('release', 'open');
      }
      assert.equal(await picker.call('read-save'), saved);
    }
    assert.equal(await save(undefined, scene), false);
    assert.equal(await load(), false);
  } finally {
    await window.close();
    if(!picker.electron) {
      const path = '/workspace/' + picker.key + '-first.txt';
      if(existFile(path)) deleteFile(path);
    }
  }
}, { tags: ['windows', 'window-startup'] });

tests.add('workspace clear releases an open 3D scene file writer and ignores its late rejection', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: '3D scene export to a real browser file handle',
    fun: async function(assert, name) {
      const { windows } = jsl.inter;
      const channel = new BroadcastChannel(name);
      const events = [];
      channel.onmessage = ({ data }) => events.push(data);
      const opening = openWindow3D();
      const window = windows.gcw();
      let saving;
      try {
        const context = await opening;
        const scene = new context.THREE.Scene();
        saving = context.sceneToJSON(undefined, scene);
        let settled = false;
        const pending = saving.then(value => { settled = true; return value; });
        await assert.waitFor(() => events.includes('opened'), 'the browser to open a real scene file writer');
        void clear;
        await assert.waitFor(() => settled, 'the retired scene write to settle before the writer responds');
        assert.equal(await pending, false);
        assert.equal(window._closedSignal().aborted, false);
        channel.postMessage('fail');
        await assert.waitFor(() => events.includes('failed'), 'the late scene writer to abort');
        const root = await navigator.storage.getDirectory();
        const handle = await root.getFileHandle(name);
        assert.equal((await handle.getFile()).size, 0);
        assert.equal(events.includes('download'), false);
      } finally {
        channel.postMessage('fail');
        await window.close();
        await Promise.allSettled([saving]);
        channel.close();
      }
    }
  }, assert, fixtures['figure-save-stream']);
}, { tags: ['gui', 'windows', 'window-startup'], gui_requires: ['browser-figure-save-picker'],
  gui_overrides: ['figure-save-stream'], timeout_ms: 25000 });

tests.add('Closing the Web 3D window cancels its pending import and aborts a late real file writer', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const tester = PRDC_JSLAB_GUI_TESTER;
  const save = fixtures['browser-save-open-gate'];
  const picker = (action, ...args) => filePickerHostCommand(main, fixtures['file-picker'], action, ...args);
  let wid;
  try {
    await picker('prepare', 'open', 'defer');
    await picker('hold-io', 'open');
    wid = await tester.runWorkspaceTest({
      name: 'start import and export in a visible 3D scene', return_value: true,
      fun: async function() {
        const opening = openWindow3D();
        const owner = jsl.inter.windows.gcw();
        try {
          const view = await opening;
          const pending = jsl._Promise.all([view.sceneFromJSON(), view.sceneToJSON(undefined, new view.THREE.Scene())]);
          pending.catch(() => {});
          globalThis.gui_pending_scene_files = pending;
          return owner.wid;
        } catch(error) {
          await owner.close();
          throw error;
        }
      }
    }, assert);
    await assert.waitFor(async () => (await picker('requests')).some(request => request.kind === 'open'),
      'the scene import reaches the file picker');
    await save.wait('opened');
    const window = '[data-window-id=' + JSON.stringify(String(wid)) + ']';
    await main.click(window + ' .web-window-system-action.close');
    await main.waitVisible(window, false);
    const [imported] = (await picker('paths')).open;
    await tester.runWorkspaceTest({
      name: 'verify both operations settle when the scene closes',
      fun: async function(assert, wid, imported) {
        assert.deepEqual(await gui_pending_scene_files, [false, false]);
        assert.equal(getWindow(wid), false);
        assert.equal(checkFile(imported), false);
      }
    }, assert, wid, imported);
    await picker('release', 'open');
    await save.release();
    await save.wait('aborted');
    await assert.waitFor(async () => (await picker('requests')).some(request => request.kind === 'open' && request.delivered),
      'the late picker returns the real file handle');
    assert.equal((await picker('io-state')).reads, 0);
    assert.deepEqual(await save.events(), ['opened', 'aborted']);
    assert.equal(await save.read(), '');
  } finally {
    await picker('release', 'open');
    await picker('release-io');
    await save.release();
    if(wid !== undefined) await tester.runWorkspaceTest({
      name: 'release the 3D scene and its pending file promises',
      fun: async function(assert, wid) {
        delete globalThis.gui_pending_scene_files;
        if(getWindow(wid)) await closeWindow(wid);
      }
    }, assert, wid);
  }
}, { tags: ['gui', 'windows', 'window-startup'], gui_requires: ['browser-figure-save-picker'],
  gui_overrides: ['file-picker', 'browser-save-open-gate'], timeout_ms: 40000 });

exports.MODULE_TESTS = tests;
