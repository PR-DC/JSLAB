/**
 * @file Real browser figure and serial window component startup
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { webTest } = require('./browser-test-utils');
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.gui_browser) {
  exports.MODULE_TESTS = tests;
  return;
}
webTest(tests, 'Web worker awaits initial and replacement Mermaid diagrams', async function() {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  try {
    const rendered = await client.evaluate(`
      const view = await showMermaidGraph('graph TD; A --> B;');
      const graph = view.document.getElementById('graph');
      const first = graph.querySelector('svg')?.id;
      await view.showGraph('graph TD; C --> D;');
      const second = graph.querySelector('svg')?.id;
      Boolean(first && second && first !== second);
    `);
    GUI.eq(rendered.success, true, rendered.error);
    GUI.eq(rendered.value, true);
  } finally {
    client.dispose();
    app.worker_debugger = null;
  }
});

webTest(tests, 'web figure frame initializes Plotly and its menu toggles', async function() {
  var t = GUI, opened = t.app.windows.openManagedWindow('gui-figure', 'figure.html');
  await opened.ready;
  var w = opened.win.iframe.contentWindow, doc = w.document;
  await new Promise((resolve, reject) => {
    var script = doc.createElement('script');
    script.src = location.origin + '/js/init-figure.js';
    script.onload = resolve;
    script.onerror = reject;
    doc.head.appendChild(script);
  });
  doc.dispatchEvent(new w.Event('DOMContentLoaded'));
  await t.wait(() => !!doc.querySelector('.plot-cont.js-plotly-plot'), 'real Plotly plot; Plotly=' + typeof w.Plotly + '; plot=' + typeof w.plot + '; html=' + doc.getElementById('figure-content').innerHTML.slice(0, 100));
  var menu = doc.getElementById('figure-menu-container'), before = menu.classList.contains('collapsed');
  doc.getElementById('figure-menu-button').click();
  t.eq(menu.classList.contains('collapsed'), !before);
  t.app.window_manager.close('gui-figure');
});

tests.add('browser map shutdown removes an active Leaflet map before detaching the frame', async function(assert) {
  const result = await gui_browser.evaluate(async () => {
    const started = await jslab_web.sandbox_api.evaluate(
      'var map_close_probe = await webmap("data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=");' +
      'var map_close_marker = map_close_probe.addMarker(40, 20);' +
      'map_close_marker.setDivIcon({ html: "test" }); map_close_marker.setPosition(41, 21);' +
      'map_close_marker.setRotation(45); map_close_probe.setCenter(41, 21); map_close_probe.setZoom(10);' +
      'JSON.stringify({ id: map_close_probe.wid, marker: map_close_marker.leaflet_obj.getLatLng().lat, zoom: map_close_probe.zoom });');
    if(!started.ok) throw Error(JSON.stringify(started));
    const initial = JSON.parse(started.value);
    const id = String(initial.id);
    const frame = jslab_web.window_manager.windows.get(id).iframe;
    const mapPrototype = frame.contentWindow.L.Map.prototype;
    const remove = mapPrototype.remove;
    const calls = [];
    mapPrototype.remove = function() {
      calls.push(frame.isConnected);
      return remove.call(this);
    };
    frame.contentWindow.__JSLAB_RENDERER_CLOSE__();
    const late = await jslab_web.sandbox_api.evaluate(
      'map_close_probe.setCenter(42, 22); map_close_probe.setZoom(11);' +
      'map_close_marker.setPosition(42, 22); map_close_marker.setRotation(90);' +
      'map_close_marker.setDivIcon({ html: "late" });' +
      'JSON.stringify({ ready: map_close_probe.ready, declined: map_close_probe.addMarker(42, 22) === null,' +
      ' marker: map_close_marker.leaflet_obj.getLatLng().lat });');
    if(!late.ok) throw Error(JSON.stringify(late));
    const closed = jslab_web.window_manager.close(id);
    const state = await jslab_web.sandbox_api.evaluate('map_close_probe.ready;');
    return { initial: [initial.marker, initial.zoom], late: JSON.parse(late.value), closed, calls, ready: state.value };
  });
  assert.deepEqual(result, {
    initial: [41, 10], late: { ready: true, declined: true, marker: 41 }, closed: true, calls: [true], ready: false
  });
}, { tags: ['gui', 'web', 'integration'] });

for(const flight of ['queued', 'running']) {
  webTest(tests, 'browser globe shutdown cancels a ' + flight + ' Cesium flight and destroys the viewer', async function(flight) {
    const id = 'gui-figure-local-cesium';
    const opened = GUI.app.windows.openManagedWindow(id, 'cesium.html');
    await opened.ready;
    const frame = opened.win.iframe;
    const view = frame.contentWindow;
    const container = view.document.getElementById('map-3d-cont');
    container.style.cssText = 'width:100%;height:100%';
    const viewer = view.map_view.createCesium(container, {
      terrainProvider: new view.Cesium.EllipsoidTerrainProvider(),
      animation: false, timeline: false, sceneModePicker: false, baseLayerPicker: false,
      geocoder: false, infoBox: false, selectionIndicator: false, baseLayer: false, skyBox: false
    });
    await new Promise(resolve => view.requestAnimationFrame(resolve));
    GUI.eq(viewer.isDestroyed(), false);
    const map = view.map_view;
    map.setCesiumView(45, 20, 500, 0, -30);
    const target = map.addCesiumEntity({ position: view.Cesium.Cartesian3.fromDegrees(25, 50),
      point: { pixelSize: 8 } });
    GUI.eq(viewer.entities.contains(target), true);
    const fly_to_bounding_sphere = viewer.camera.flyToBoundingSphere.bind(viewer.camera);
    let started = false;
    viewer.camera.flyToBoundingSphere = (...args) => {
      started = true;
      return fly_to_bounding_sphere(...args);
    };
    let outcome;
    const fly_to = viewer.flyTo.bind(viewer);
    viewer.flyTo = (input, options) => {
      const flight = fly_to(input, { ...options, duration: 30 });
      void flight.then(completed => { outcome = completed; });
      return flight;
    };
    let release_target;
    const destination = flight === 'queued'
      ? new Promise(resolve => { release_target = () => resolve(target); }) : target;
    GUI.eq(map.flyToCesium(destination), undefined);
    if(flight === 'running') await GUI.wait(() => started, 'Cesium camera started its flight');
    GUI.eq(outcome, undefined);
    GUI.eq(GUI.app.window_manager.close(id), true);
    GUI.eq(frame.isConnected, false);
    GUI.eq(viewer.isDestroyed(), true);
    release_target?.();
    await GUI.wait(() => outcome === false, flight + ' Cesium flight canceled after frame removal');
    map.setCesiumView(45, 20, 500, 0, -30);
    GUI.eq(map.addCesiumEntity({}), null);
    map.removeAllCesiumEntities();
    GUI.eq(map.flyToCesium(target), undefined);
  }, flight);
}

webTest(tests, 'Plotly legend fits Latin Modern text at different font sizes', async function() {
  var t = GUI;
  var opened = t.app.windows.openManagedWindow('gui-figure-font', 'figure.html');
  await opened.ready;
  var w = opened.win.iframe.contentWindow;
  var doc = w.document;
  w.plot.setCont();
  var cont = w.plot.plot_cont;
  cont.style.cssText = 'width:720px;height:420px';
  var label = 'Aerodynamic moment coefficient WMWMWM';
  var sizes = [12, 18, 28, 40];

  await w.plot.newPlot({}, [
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

  if(doc.fonts && doc.fonts.ready) {
    await doc.fonts.ready;
  }

  for(var size of sizes) {
    await w.plot.relayout({
      'font.family': 'LatinModern',
      'font.size': size,
      'legend.font.family': 'LatinModern',
      'legend.font.size': size
    });
    await new Promise(resolve => w.requestAnimationFrame(() =>
      w.requestAnimationFrame(resolve)));
    var background = cont.querySelector('g.legend rect.bg');
    var texts = Array.from(cont.querySelectorAll('g.legend text.legendtext'));
    t.ok(background && texts.length, 'legend geometry exists at ' + size + 'px');
    var backgroundBox = background.getBBox();
    var textRight = Math.max(...texts.map(text => {
      var box = text.getBBox();
      return box.x + box.width;
    }));
    var backgroundRight = backgroundBox.x + backgroundBox.width;
    t.ok(textRight <= backgroundRight + 0.5,
      'Latin Modern legend text is cropped at ' + size + 'px: text right ' +
      textRight + ', background right ' + backgroundRight);
  }

  t.app.window_manager.close('gui-figure-font');
});

webTest(tests, 'web serial terminal dialogs, settings, toggles and generated UI tabs work', async function() {
  var t = GUI, opened = t.app.windows.openManagedWindow('gui-serial', 'serial_terminal.html');
  await opened.ready;
  var w = opened.win.iframe.contentWindow, doc = w.document;
  async function script(src) {
    await new Promise((resolve, reject) => {
      var el = doc.createElement('script');
      el.src = src;
      el.onload = resolve;
      el.onerror = reject;
      doc.head.appendChild(el);
    });
  }
  await script(location.origin + '/js/other-shared/terminal-buffer.js');
  await script(location.origin + '/js/windows/serial-terminal.js');
  var terminal = w.terminal;
  t.ok(terminal);
  for(var selector of ['#timestamp', '#autoscroll']) {
    var before = doc.querySelector(selector).className;
    t.click(selector, doc);
    t.ok(doc.querySelector(selector).className !== before);
  }
  for(var name of ['settings', 'log']) {
    t.click('#' + name, doc);
    t.eq(t.visible('#' + name + '-dialog', doc), true);
    t.click('#' + name + '-dialog .options-close', doc);
    t.eq(t.visible('#' + name + '-dialog', doc), false);
    t.click('#' + name, doc);
    t.key(doc.getElementById(name + '-dialog'), 'Escape');
    t.eq(t.visible('#' + name + '-dialog', doc), false);
  }
  t.input('#N-messages-max', '2', doc);
  t.click('#settings-dialog .change-settings', doc);
  t.eq(terminal.N_messages_max, 5);
  t.click('#write-timestamps', doc);
  t.eq(terminal.write_timestamps, false);
  terminal.addMessage('', 'temporary');
  t.click('#clear', doc);
  const messages = doc.getElementById('messages-container');
  t.eq(messages.textContent.includes('temporary'), false);
  terminal.autoscroll = true;
  const scroll = terminal.message_buffer.scrollToBottom;
  let tail_scrolls = 0;
  terminal.message_buffer.scrollToBottom = function(...args) {
    tail_scrolls++;
    return scroll.apply(this, args);
  };
  let retained_row;
  for(let index = 0; index < 30; index++) {
    const row = terminal.addMessage('', 'sample-' + index, undefined, false);
    if(index === 27) retained_row = row;
  }
  t.eq(messages.querySelectorAll('[data-log-index]').length, 5);
  t.eq(messages.querySelector('[data-log-index="27"]'), retained_row);
  t.eq(terminal.log.length, 30);
  t.eq(tail_scrolls, 0);
  await new Promise(resolve => w.requestAnimationFrame(resolve));
  t.eq(tail_scrolls, 1);
  t.click('#to-bottom', doc);
  t.eq(doc.activeElement, doc.getElementById('message-input'));
  t.key(doc.getElementById('message-input'), 'x');
  var group = doc.createElement('div');
  group.className = 'ui tabs-cont';
  group.innerHTML = '<button class="ui tab-name">One</button><button class="ui tab-name">Two</button><div class="ui tab">First</div><div class="ui tab">Second</div>';
  doc.body.appendChild(group);
  await script(location.origin + '/js/windows/ui.js');
  group.querySelectorAll('button')[1].click();
  t.eq(group.querySelectorAll('.tab')[1].style.display, 'block');
  t.app.window_manager.close('gui-serial');
});
webTest(tests, 'Web Serial workspace cleanup releases a stalled writer in the browser', async () => {
  const app = GUI.app;
  const runtime = app.ui_sandbox_api.jsl;
  const scope = app.sandbox_frame.contentWindow;
  const original = Object.getOwnPropertyDescriptor(scope, 'navigator');
  const calls = [];
  let finish;
  const writable = new WritableStream({
    write(_bytes, controller) {
      return new Promise((resolve, reject) => {
        finish = resolve;
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
      });
    },
    abort() { calls.push('abort'); }
  });
  const native = {
    writable, async open() {},
    async close() { GUI.eq(writable.locked, false); calls.push('close'); }
  };
  Object.defineProperty(scope, 'navigator', { configurable: true,
    value: { serial: { getPorts: async () => [native] } } });
  let port, pending;
  try {
    const [descriptor] = await runtime.inter.serial_device.listSerialPorts();
    port = runtime.inter.serial_device.connectSerialPorts(descriptor.path);
    pending = port.write('stalled');
    await GUI.wait(() => finish, 'serial write entered the native sink');
    const cleanup = runtime.doCleanup();
    await GUI.wait(() => calls.includes('close'), 'serial port closed');
    await cleanup;
    GUI.eq(await pending, false);
    GUI.eq(calls.join(','), 'abort,close');
  } finally {
    finish?.();
    await pending?.catch(() => {});
    await port?.close();
    if(original) Object.defineProperty(scope, 'navigator', original);
    else delete scope.navigator;
  }
});

webTest(tests, 'Web prints a managed window to real PDF bytes', async () => {
  const output = await GUI.app.sandbox_api.evaluate(`var print_window = openWindow('blank.html');
    await getWindow(print_window).ready;
    getWindow(print_window).context.document.body.innerHTML = '<h1>JSLAB window PDF</h1><p>Browser print integration</p>';
    var window_pdf = await printWindowToPdf(print_window, { pageSize: 'A4' });
    var signature = new TextDecoder().decode(window_pdf.slice(0, 5));
    closeWindow(print_window);
    signature;`);
  GUI.eq(output.value, '%PDF-');
});

webTest(tests, 'Closing a managed window releases a pending PDF rasterization without holding worker writes', async () => {
  const app = GUI.app;
  const opened = app.windows.openManagedWindow('gui-print-close', 'blank.html');
  const file = '/workspace/pdf-capture-write-fixture.txt';
  const rasterize = globalThis.html2canvas;
  let begin, finish, printing, deadline;
  let encoded = 0;
  const started = new Promise(resolve => { begin = resolve; });
  const tile = new Promise(resolve => { finish = resolve; });
  const release = () => finish({ toDataURL() { encoded++; throw Error('Closed window tile was encoded.'); } });
  try {
    await opened.ready;
    globalThis.html2canvas = () => { begin(); return tile; };
    printing = app.sandbox_api.evaluate(`await (async () => {
      const pending = jsl.inter.env.printWindowToPdf('gui-print-close', {});
      writeFile(${JSON.stringify(file)}, 'write while rasterizing');
      return (await pending) === false;
    })();`);
    await Promise.race([started, printing.then(() => { throw Error('Print finished before rasterization.'); })]);
    await GUI.wait(() => app.fs.existsFileSync(file), 'worker write before PDF rasterization completes');
    GUI.eq(app.fs.readTextFileSync(file), 'write while rasterizing');
    GUI.eq(app.window_manager.close('gui-print-close'), true);
    const result = await Promise.race([printing, new Promise(resolve => {
      deadline = setTimeout(() => resolve('pending'), 1000);
    })]);
    GUI.ok(result.success, result.error);
    GUI.eq(result.value, true);
  } finally {
    clearTimeout(deadline);
    app.window_manager.close('gui-print-close');
    release();
    await printing?.catch(() => {});
    globalThis.html2canvas = rasterize;
    app.fs.removeSync(file);
    await app.fs.flushWrites();
  }
  GUI.eq(encoded, 0);
});

webTest(tests, 'Web sandbox uses the browser microphone and camera', async () => {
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
      'the camera recorder produces video');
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

webTest(tests, 'Web workspace writes complete while a video frame is pending', async function() {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  const path = '/workspace/stalled-video-write.txt';
  let finish_frame;
  try {
    client.media.readVideoFrame = () => new Promise(resolve => { finish_frame = resolve; });
    const started = await client.evaluate(`
      var pending_video = jsl.inter.execution.web_ui.request({ kind: 'media-frame', reader: 1 }, false);
      true;
    `);
    GUI.eq(started.success, true, started.error);
    await GUI.wait(() => finish_frame, 'pending video frame');
    const pending_write = client.evaluate(`writeFile(${JSON.stringify(path)}, 'saved'); true;`);
    void pending_write.catch(() => {});
    await GUI.wait(() => app.fs.existsFileSync(path), 'workspace write while video frame is pending');
    const written = await pending_write;
    GUI.eq(written.success, true, written.error);
    GUI.eq(app.fs.readTextFileSync(path), 'saved');
    finish_frame({ done: true });
    const finished = await client.evaluate('(await pending_video).done;');
    GUI.eq(finished.value, true, finished.error);
  } finally {
    finish_frame?.({ done: true });
    client.dispose();
    app.worker_debugger = null;
    if(app.fs.existsFileSync(path)) app.fs.removeSync(path);
    await app.fs.flushWrites();
  }
});

webTest(tests, 'Web capture startup settles when cleanup happens before video playback', async () => {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  const prototype = HTMLVideoElement.prototype;
  const play = prototype.play;
  let finish_playback;
  prototype.play = () => new Promise(resolve => { finish_playback = resolve; });
  try {
    const started = await client.evaluate(`
      const camera = (await getWebcams())[0];
      var capture_startup_frames = 0;
      var capture_startup_pending = webcamCapture({ id: camera.deviceId }, () => capture_startup_frames++);
      true;
    `);
    GUI.eq(started.success, true, started.error);
    await GUI.wait(() => finish_playback && client.media.readers.size === 1, 'pending camera playback');
    const reader = [...client.media.readers.values()][0];
    GUI.eq(reader.track.readyState, 'live');
    const cleaned = await client.evaluate(`
      await jsl.doCleanup();
      JSON.stringify([await capture_startup_pending, capture_startup_frames]);
    `);
    GUI.eq(cleaned.success, true, cleaned.error);
    GUI.eq(cleaned.value, '[false,0]');
    GUI.eq(client.media.readers.size, 0);
    GUI.eq(reader.track.readyState, 'ended');
    finish_playback();
    const late = await client.evaluate('capture_startup_frames;');
    GUI.eq(late.success, true, late.error);
    GUI.eq(late.value, 0);
  } finally {
    prototype.play = play;
    finish_playback?.();
    client.dispose();
    app.worker_debugger = null;
  }
});

webTest(tests, 'Web capture cleanup settles before a pending camera request and stops its late stream', async () => {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  const devices = navigator.mediaDevices;
  const get_media = devices.getUserMedia;
  let stream, grant;
  try {
    stream = await get_media.call(devices, { video: true });
    devices.getUserMedia = () => new Promise(resolve => { grant = resolve; });
    const started = await client.evaluate(`
      var permission_audit_capture = webcamCapture({ id: 'camera-pending' }, () => {});
      true;
    `);
    GUI.eq(started.success, true, started.error);
    await GUI.wait(() => grant, 'pending camera request');
    const cleanup = await client.evaluate('await jsl.doCleanup(); (await permission_audit_capture) === false;');
    GUI.eq(cleanup.success, true, cleanup.error);
    GUI.eq(cleanup.value, true);
    GUI.eq(client.media.readers.size, 0);
    grant(stream);
    await GUI.wait(() => stream.getTracks().every(track => track.readyState === 'ended'), 'late stream release');
    GUI.eq(client.media.readers.size, 0);
  } finally {
    devices.getUserMedia = get_media;
    grant?.(stream);
    for(const track of stream?.getTracks() || []) track.stop();
    client.dispose();
    app.worker_debugger = null;
  }
});

webTest(tests, 'Closing a webcam preview settles startup before the browser grants camera access', async () => {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  const devices = navigator.mediaDevices;
  const get_media = devices.getUserMedia;
  let stream, grant;
  try {
    stream = await get_media.call(devices, { video: true });
    devices.getUserMedia = () => new Promise(resolve => { grant = resolve; });
    const started = await client.evaluate(`
      var preview_permission_audit = webcam('pending-preview');
      Object.keys(jsl.inter.windows.open_windows)[0];
    `);
    GUI.eq(started.success, true, started.error);
    await GUI.wait(() => grant, 'pending webcam preview permission');
    GUI.eq(app.window_manager.close(String(started.value)), true);
    const closed = await client.evaluate('(await preview_permission_audit) === false;');
    GUI.eq(closed.success, true, closed.error);
    GUI.eq(closed.value, true);
    grant(stream);
    await GUI.wait(() => stream.getTracks().every(track => track.readyState === 'ended'), 'late preview stream release');
  } finally {
    devices.getUserMedia = get_media;
    grant?.(stream);
    for(const track of stream?.getTracks() || []) track.stop();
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

webTest(tests, 'Closing a browser 3D window retires its pending scene import and save', async function() {
  const app = GUI.app;
  const windows = app.ui_sandbox_api.jsl.inter.windows;
  const view = await windows.openWindow3D();
  const managed = app.windows._findManagedWindowByContentWindow(view);
  GUI.ok(managed, '3D window is registered');
  const openPicker = globalThis.showOpenFilePicker;
  const savePicker = globalThis.showSaveFilePicker;
  const { supports_open_picker, supports_save_picker } = app.runtime_info;
  const name = 'retired-3d-scene.json';
  const path = '/workspace/' + name;
  const actions = [];
  let choose, finish, complete;
  const fileSettled = new Promise(resolve => { complete = resolve; });
  try {
    Object.assign(app.runtime_info, { supports_open_picker: true, supports_save_picker: true });
    globalThis.showOpenFilePicker = () => new Promise(resolve => { choose = resolve; });
    globalThis.showSaveFilePicker = async () => ({
      name,
      createWritable() {
        return new Promise(resolve => {
          finish = () => resolve({
            async write() { actions.push('write'); },
            async close() { actions.push('close'); complete(); },
            async abort() { actions.push('abort'); complete(); }
          });
        });
      }
    });
    const loading = view.sceneFromJSON();
    const saving = view.sceneToJSON(undefined, new view.THREE.Scene());
    await GUI.wait(() => choose && finish, 'scene picker and writable stream');
    GUI.eq(app.window_manager.close(managed.id), true);
    GUI.eq(await loading, false);
    GUI.eq(await saving, false);
    choose([{ name, kind: 'file', async getFile() {
      actions.push('read');
      return new File(['{}'], name);
    } }]);
    finish();
    await fileSettled;
    GUI.eq(actions.join(','), 'abort');
    GUI.eq(app.fs.existsFileSync(path), false);
  } finally {
    choose?.([]);
    finish?.();
    app.window_manager.close(managed.id);
    globalThis.showOpenFilePicker = openPicker;
    globalThis.showSaveFilePicker = savePicker;
    Object.assign(app.runtime_info, { supports_open_picker, supports_save_picker });
    if(app.fs.existsFileSync(path)) app.fs.removeSync(path);
    await app.fs.flushWrites();
  }
});

webTest(tests, 'Web sandbox retires a pending browser save when its worker closes', async function() {
  const app = GUI.app;
  const client = await app.runtime._startWorkerDebugger();
  const pick = globalThis.showSaveFilePicker;
  const supports_picker = app.runtime_info.supports_save_picker;
  const actions = [];
  let finish;
  try {
    app.runtime_info.supports_save_picker = true;
    globalThis.showSaveFilePicker = async () => ({
      name: 'retired-browser-save.txt',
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
    const pending = client.evaluate(`
      const target = await jsl.inter.env.showSaveDialog({ defaultPath: 'retired-browser-save.txt' });
      await jsl.inter.env.saveLocalFile(target, 'retired');
    `);
    void pending.catch(() => {});
    await GUI.wait(() => finish, 'save waiting for writable stream');
    client.dispose();
    finish();
    await GUI.wait(() => actions.length, 'retired save rolled back');
    GUI.eq(actions.join(','), 'abort');
  } finally {
    finish?.();
    client.dispose();
    if(app.worker_debugger === client) app.worker_debugger = null;
    globalThis.showSaveFilePicker = pick;
    app.runtime_info.supports_save_picker = supports_picker;
  }
});

webTest(tests, 'Web sandbox aborts an in-flight browser save on workspace clear', async function() {
  const app = GUI.app;
  const client = await app.runtime._startWorkerDebugger();
  const pick = globalThis.showSaveFilePicker;
  const supports_picker = app.runtime_info.supports_save_picker;
  const actions = [];
  let finish;
  try {
    app.runtime_info.supports_save_picker = true;
    globalThis.showSaveFilePicker = async () => ({
      name: 'cleared-browser-save.txt',
      async createWritable() {
        return {
          write() { return new Promise(resolve => { finish = resolve; }); },
          async close() { actions.push('close'); },
          async abort() { actions.push('abort'); finish(); }
        };
      }
    });
    const started = await client.evaluate(`
      void (async () => {
        const target = await jsl.inter.env.showSaveDialog({ defaultPath: 'cleared-browser-save.txt' });
        await jsl.inter.env.saveLocalFile(target, 'cleared');
      })();
      true;
    `);
    GUI.eq(started.success, true, started.error);
    await GUI.wait(() => finish, 'save stream writing');
    const cleared = await client.evaluate('jsl.clear(); true;');
    GUI.eq(cleared.success, true, cleared.error);
    await GUI.wait(() => actions.length, 'save stream aborted');
    GUI.eq(actions.join(','), 'abort');
    GUI.eq(app.worker_debugger, client);
  } finally {
    finish?.();
    client.dispose();
    if(app.worker_debugger === client) app.worker_debugger = null;
    globalThis.showSaveFilePicker = pick;
    app.runtime_info.supports_save_picker = supports_picker;
  }
});

webTest(tests, 'Web sandbox can reuse the same browser save target for multiple writes', async function() {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  const pick = globalThis.showSaveFilePicker;
  const supports_picker = app.runtime_info.supports_save_picker;
  const written = [];
  let closes = 0;
  try {
    app.runtime_info.supports_save_picker = true;
    globalThis.showSaveFilePicker = async () => ({
      name: 'worker-save.txt',
      async createWritable() {
        return {
          async write(blob) { written.push(await blob.text()); },
          async close() { closes++; }
        };
      }
    });
    const result = await client.evaluate(`
      const target = await jsl.inter.env.showSaveDialog({ defaultPath: 'worker-save.txt' });
      const first = await jsl.inter.env.saveLocalFile(target, 'first');
      const second = await jsl.inter.env.saveLocalFile(target, 'second');
      first === true && second === true;
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, true);
    GUI.eq(written.join(','), 'first,second');
    GUI.eq(closes, 2);
  } finally {
    globalThis.showSaveFilePicker = pick;
    app.runtime_info.supports_save_picker = supports_picker;
    client.dispose();
    app.worker_debugger = null;
  }
});

webTest(tests, 'a browser recorder error rejects the active stop wait before the final event', async () => {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  const media = client.media;
  let stream, id;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true });
    const recorder = media.createRecorder(stream, { mimeType: 'video/webm' });
    id = recorder.jslab_recording_id;
    GUI.eq(media.startRecorder(id), true);
    const stopping = media.stopRecorder(id).then(() => null, error => error.message);
    GUI.eq(stream.active, true);
    recorder.dispatchEvent(new ErrorEvent('error', { error: new Error('recorder failed during stop') }));
    GUI.eq(await stopping, 'recorder failed during stop');
    GUI.eq(stream.active, false);
  } finally {
    media.discardRecording(id);
    for(const track of stream?.getTracks() || []) track.stop();
    client.dispose();
    app.worker_debugger = null;
  }
});

exports.MODULE_TESTS = tests;
