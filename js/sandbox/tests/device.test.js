/**
 * @file JSLAB device submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for device test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER {

  /**
   * Checks the exact read and notification values for one BLE test service.
   * @param {Object} connection Connected workspace device.
   * @param {Function} openCharacteristic Workspace characteristic lookup.
   * @param {Object} fixture Service, characteristic, and byte expectations.
   * @returns {Promise<void>} Completion of the checked exchange.
   */
  static async verifyBluetoothExchange(connection, openCharacteristic, fixture) {
    const matches = (actual, expected) => actual.length === expected.length &&
      Array.from(actual).every((byte, index) => byte === expected[index]);
    let notification, timer;
    try {
      if(!connection.Connected || !connection.Services.some(entry => entry.UUID.toLowerCase() === fixture.Service)) {
        throw new Error('The designated BLE service was not discovered.');
      }
      const reader = await openCharacteristic(connection, fixture.Service, fixture.ReadCharacteristic);
      if(!matches(await reader.read(), fixture.ExpectedRead)) throw new Error('Unexpected BLE read value.');
      const writer = await openCharacteristic(connection, fixture.Service, fixture.WriteCharacteristic);
      notification = await openCharacteristic(connection, fixture.Service, fixture.NotifyCharacteristic);
      let received;
      let accept_notification = false;
      const response = new Promise(resolve => { received = resolve; });
      await notification.subscribe(value => {
        if(accept_notification && matches(value, fixture.ExpectedNotification)) received();
      });
      accept_notification = true;
      await writer.write(fixture.WriteBytes, fixture.WriteMode);
      await Promise.race([response, new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('The designated BLE notification did not arrive.')), 15000);
      })]);
    } finally {
      clearTimeout(timer);
      try {
        await notification?.unsubscribe();
      } finally {
        connection.disconnect();
      }
    }
  }
}


const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { addGamepadHardwareTest } = require('../../../tester/fixtures/gamepad-hardware');
const { addDeviceMediaTest, withDeviceMedia } = require('../../../tester/fixtures/video-call-media');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

var tests = new PRDC_JSLAB_TESTS();


tests.add('desktop source previews stop waiting when the workspace clears', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const desktop = Boolean(globalThis.gui_desktop);
  const preview_count = () => document.querySelectorAll('#command-window-messages .data-in img[src^="data:image/"]').length;
  const before = await main.evaluate(preview_count);
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'clear while a desktop source request is pending',
    workspace_fixture: fixtures['workspace-observation'],
    fun: async function(assert, observe, desktop) {
      if(!desktop) {
        assert.equal(getDesktopSources(), false);
        await showDesktopSources();
        return;
      }

      const { ipcRenderer } = require('electron');
      let request, reject;
      observe(ipcRenderer, 'invoke', (proceed, channel) => {
        if(channel !== 'get-desktop-sources' || request) return proceed();
        request = proceed();
        return new jsl._Promise((_resolve, fail) => { reject = fail; });
      });
      const pending = showDesktopSources();
      let settled = false;
      try {
        assert.ok(reject, 'Electron started native asynchronous source enumeration');
        pending.then(() => { settled = true; }, () => {});
        void clear;
        await assert.waitFor(() => settled, 'the cleared workspace to stop waiting for native sources');
      } finally {
        reject?.(Error('JSLAB test desktop enumeration failed after clear'));
        if(request) assert.ok((await request).length, 'Electron enumerated native desktop sources');
        await pending;
      }
    }
  }, assert, desktop);
  assert.equal(await main.evaluate(preview_count), before);
  if(desktop) {
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'render the isolated application preview',
      workspace_fixture: fixtures['workspace-observation'],
      fun: async function(assert, observe) {
        const { ipcRenderer } = require('electron');
        const title = 'JSLAB isolated desktop source ' + Date.now();
        const preview = getWindow(openWindow('d3.html'));
        try {
          await preview.ready;
          await preview.setTitle(title);
          await preview.show();
          observe(ipcRenderer, 'invoke', (proceed, channel) => {
            if(channel !== 'get-desktop-sources') return proceed();
            return proceed().then(sources => {
              const selected = sources.filter(source => source.id.startsWith('window:') && source.name === title);
              assert.equal(selected.length, 1, 'Electron enumerated the named test window');
              return selected;
            });
          });
          await showDesktopSources();
        } finally {
          await preview.close();
        }
      }
    }, assert);
    assert.ok(await main.evaluate(preview_count) > before, 'the Command Window rendered a native desktop thumbnail');
  }
}, { tags: ['gui', 'device', 'device-tools'], gui_overrides: ['workspace-observation'], timeout_ms: 30000 });

tests.add('checkDriver parses live driverquery output for single and multi-driver checks', function(assert) {
  const csv = jsl.inter.env.execSync('driverquery /fo csv /nh', { encoding: 'utf8', stdio: 'pipe' });
  const drivers = [...csv.matchAll(/^"([^"\r\n]+)",/gm)].map(match => match[1].toLowerCase());
  const [first, second] = drivers;
  assert.ok(first && second, 'Windows reports at least two installed drivers');
  assert.equal(checkDriver(first.toUpperCase()), true);
  assert.equal(checkDriver([first, second]), true);
  assert.equal(checkDriver([first, 'JSLAB_TEST_MISSING_DRIVER']), false);
  const partial = drivers.find(name => name.length > 3 && !drivers.includes(name.slice(0, -1)));
  assert.ok(partial, 'Windows reports a driver with a unique partial name');
  assert.equal(checkDriver(partial.slice(0, -1)), false);
  assert.equal(checkDriverFTDI(), drivers.includes('ftdibus') && drivers.includes('ftser2k'));
  assert.equal(checkDriverCP210x(), drivers.includes('silabser'));
  assert.equal(checkDriverCH340(), drivers.includes('ch341ser_a64'));
}, { tags: ['command-window', 'device', 'device-tools'], gui_requires: ['windows-processes'] });

tests.add('checkDriver returns false when its Windows process fails', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'checkDriver handles a failed driverquery invocation',
    workspace_fixture: fixtures['workspace-observation'],
    fun: function(assert, observe) {
      const child_process = require('node:child_process');
      const { execSync } = child_process;
      let failed;
      observe(child_process, 'execSync', (proceed, command, options) => {
        if(command !== 'driverquery /fo csv /nh') return proceed();
        try {
          return execSync('driverquery /jslab_test_invalid_option', options);
        } catch(error) {
          failed = error;
          throw error;
        }
      });
      assert.equal(checkDriver('FTDIBUS'), false);
      assert.ok(failed, 'Windows returned a real process error');
    }
  }, assert);
}, { tags: ['gui', 'device', 'device-tools'], gui_requires: ['windows-processes'],
  gui_overrides: ['workspace-observation'] });

tests.add('parseArduinoOutput returns the payload and displays compiler diagnostics', async function(assert) {
  const { main } = gui_test_app;
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'parse Arduino compiler output in the workspace',
    fun: function(assert) {
      const ok = { success: true, message: 'ok' };
      assert.deepEqual(parseArduinoOutput({ stdout: JSON.stringify(ok) }), ok);
      const failed = { success: false, compiler_err: 'JSLAB test Arduino compilation failed on line 1' };
      assert.deepEqual(parseArduinoOutput({ stderr: JSON.stringify(failed) }), failed);
    }
  }, assert);
  await main.waitFor(() => {
    const messages = [...document.querySelectorAll('#command-window-messages .data-in')];
    const warning = messages.some(entry => entry.querySelector('.warn')?.textContent.includes('@parseArduinoOutput:'));
    const diagnostic = messages.some(entry => entry.textContent.includes('@parseArduinoOutput: Compiler error:') &&
      entry.textContent.includes('JSLAB test Arduino compilation failed on line 1'));
    return warning && diagnostic;
  }, 'Arduino compiler warning and diagnostic in the Command Window');
}, { tags: ['gui', 'device', 'device-tools'] });

addGamepadHardwareTest(tests, 'getGamepads filters empty slots and serializes the live host devices', async function(assert, hardware) {
  await hardware.publish([null, { id: 'A', connected: true, index: 1, axes: [0.5] },
    null, { id: 'B', connected: true, index: 3, axes: [-1, 0] }]);
  const devices = getGamepads();
  assert.deepEqual(devices.map(({ id, index, axes }) => ({ id, index, axes })), [
    { id: 'A', index: 1, axes: [0.5] },
    { id: 'B', index: 3, axes: [-1, 0] }
  ]);
});

addGamepadHardwareTest(tests, 'gamepad connect and disconnect listeners release their actual workspace registrations', async function(assert, hardware) {
  const baseline = jsl.cleanup_registry.length;
  const events = [];
  onGamepadConnected(event => events.push([event.type, event.gamepad.id]));
  onGamepadDisconnected(event => events.push([event.type, event.gamepad.id]));
  assert.equal(jsl.cleanup_registry.length, baseline + 2);
  try {
    await hardware.publish([{ id: 'g1', connected: true }], 'gamepadconnected');
    await hardware.publish([{ id: 'g2', connected: false }], 'gamepaddisconnected');
    await assert.waitFor(() => events.length === 2, 'both Chromium gamepad events to reach the workspace');
    assert.deepEqual(events, [['gamepadconnected', 'g1'], ['gamepaddisconnected', 'g2']]);
    void clear;
    assert.equal(jsl.cleanup_registry.length, 0);
    await hardware.publish([{ id: 'g3', connected: true }], 'gamepadconnected');
    await hardware.publish([{ id: 'g3', connected: false }], 'gamepaddisconnected');
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 45));
    assert.equal(events.length, 2);
  } finally {
    await jsl.doCleanup();
  }
});

addGamepadHardwareTest(tests, 'gamepad event listener failures report only while their workspace owns the listener', async function(assert, hardware) {
  let reject_live, reject_late, entered_live = false, entered_late = false;
  const live = new jsl._Promise((_resolve, reject) => { reject_live = reject; });
  const late = new jsl._Promise((_resolve, reject) => { reject_late = reject; });
  live.catch(() => {});
  late.catch(() => {});
  const stages = [];
  let current;
  hardware.observe(jsl, '_scheduleActivityWorkspaceRefresh', proceed => {
    if(current) stages.push(current);
    return proceed();
  });
  onGamepadConnected(() => {
    current = 'live';
    entered_live = true;
    return live;
  });
  onGamepadDisconnected(() => {
    current = 'late';
    entered_late = true;
    return late;
  });
  try {
    await hardware.publish([{ id: 'fixture', connected: true }], 'gamepadconnected');
    await assert.waitFor(() => entered_live && stages.includes('live'), 'the live callback to schedule a refresh');
    const live_samples = stages.length;
    reject_live(Error('Live gamepad event callback failed'));
    await assert.waitFor(() => stages.length > live_samples, 'the live rejection to schedule another refresh');
    await hardware.publish([{ id: 'fixture', connected: false }], 'gamepaddisconnected');
    await assert.waitFor(() => entered_late && stages.includes('late'), 'the disconnect callback to start');
    void clear;
    current = 'retired';
    reject_late(Error('Retired gamepad event callback failed'));
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 45));
    assert.equal(stages.includes('retired'), false);
  } finally {
    reject_live(Error('Gamepad event fixture completed'));
    reject_late(Error('Gamepad event fixture completed'));
    await jsl.doCleanup();
  }
}, { expected_command_errors: [/Live gamepad event callback failed/] });

addGamepadHardwareTest(tests, 'gamepad listeners receive the single read-only gamepad from a Chromium event', async function(assert, hardware) {
  const seen = [];
  const record = event => seen.push({
    type: event.type, id: event.gamepad.id, connected: event.gamepad.connected,
    array: Array.isArray(event.gamepad)
  });
  onGamepadConnected(record);
  onGamepadDisconnected(record);
  try {
    await hardware.publish([{ id: 'chromium-pad', connected: true }], 'gamepadconnected');
    await hardware.publish([{ id: 'chromium-pad', connected: false }], 'gamepaddisconnected');
    await assert.waitFor(() => seen.length === 2, 'both events with a single gamepad to arrive');
    assert.deepEqual(seen, [
      { type: 'gamepadconnected', id: 'chromium-pad', connected: true, array: false },
      { type: 'gamepaddisconnected', id: 'chromium-pad', connected: false, array: false }
    ]);
  } finally {
    await jsl.doCleanup();
  }
});

addDeviceMediaTest(tests, 'showAudioWaveform returns false when its loading canvas window closes', async function(assert, media) {
  const starting = showAudioWaveform('test-mic');
  const preview = gcw();
  try {
    assert.equal(await preview.close(), true);
    assert.equal(await starting, false);
    assert.equal(getWindow(preview.wid), false);
    assert.equal(media.requests.length, 0);
  } finally {
    await preview.close();
  }
});

addDeviceMediaTest(tests, 'Capture samples workspace changes on both sides of asynchronous frame callbacks', async function(assert, media) {
  const samples = [];
  let phase, capture;
  media.observe(jsl, '_scheduleActivityWorkspaceRefresh', proceed => {
    if(phase && phase !== samples.at(-1)) samples.push(phase);
    return proceed();
  });
  const update = label => async () => {
    phase = label;
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 5));
    phase = label + ' finished';
  };
  const opening = webcamCapture({ id: 'test-camera' }, update('delivery'), update('edit'));
  try {
    await media.requested(0);
    media.deliver();
    capture = await opening;
    assert.ok(capture);
    await assert.waitFor(() => samples.length >= 4, 'the live frame callbacks to refresh the workspace');
    assert.deepEqual(samples.slice(0, 4), ['edit', 'edit finished', 'delivery', 'delivery finished']);
  } finally {
    capture?.stop();
  }
});

addDeviceMediaTest(tests, 'Capture releases its frame, reader and tracks when an asynchronous callback fails', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  let frame, capture;
  const opening = webcamCapture({ id: 'test-camera' }, async (bytes, width, height, value) => {
    assert.equal(bytes.byteLength, width * height * 4);
    frame = value;
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 5));
    throw Error('JSLAB test live capture callback failed');
  });
  try {
    await media.requested(0);
    media.deliver();
    capture = await opening;
    assert.ok(capture);
    await media.waitForTracks(['ended'], 0);
    await assert.waitFor(() => frame && (frame.displayWidth ?? frame.width) === 0 &&
      jsl.cleanup_registry.length === cleanup_count, 'the failed callback to release its frame and cleanup registration');
    if(capture.trackProcessor) assert.equal(capture.trackProcessor.readable.locked, false);
  } finally {
    capture?.stop();
  }
}, { expected_command_errors: [/JSLAB test live capture callback failed/] });

for(const stage of ['edit', 'delivery', 'disconnect']) {
  const name = stage === 'disconnect' ? 'camera disconnect releases the live frame while its callback is stalled' :
    'Capture cleanup releases resources while a frame ' + stage + ' callback is stalled';
  addDeviceMediaTest(tests, name, async function(assert, media, stage) {
    const cleanup_count = jsl.cleanup_registry.length;
    let frame, capture, reject_callback;
    let delivered = 0, settled = false;
    const stall = async value => {
      frame = value;
      try {
        await new jsl._Promise((_resolve, reject) => { reject_callback = reject; });
      } finally {
        settled = true;
      }
    };
    const opening = webcamCapture({ id: 'test-camera' }, (_bytes, _width, _height, value) => {
      delivered++;
      if(stage !== 'edit') return stall(value);
    }, stage === 'edit' ? stall : undefined);
    try {
      await media.requested(0);
      media.deliver();
      capture = await opening;
      assert.ok(capture);
      await assert.waitFor(() => !!reject_callback, 'the callback to receive a real frame');
      assert.ok((frame.displayWidth ?? frame.width) > 0);
      if(stage === 'disconnect') media.disconnect();
      else void clear;
      await media.waitForTracks(['ended'], 0);
      await assert.waitFor(() => (frame.displayWidth ?? frame.width) === 0 &&
        jsl.cleanup_registry.length <= cleanup_count, 'the workspace to release the frame and its cleanup registration');
      if(capture.trackProcessor) assert.equal(capture.trackProcessor.readable.locked, false);
      assert.equal(settled, false);
      assert.equal(delivered, stage === 'edit' ? 0 : 1);
    } finally {
      capture?.stop();
      reject_callback?.(Error('JSLAB test capture callback retired'));
    }
    await assert.waitFor(() => settled, 'the retired callback to finish');
  }, {}, stage);
}

addDeviceMediaTest(tests, 'workspace writes finish before stopping a capture with a delayed frame', async function(assert, media, directory) {
  const cleanup_count = jsl.cleanup_registry.length;
  let delivered = 0, capture;
  const opening = webcamCapture({ id: 'test-camera' }, () => { delivered++; });
  await media.requested(0);
  media.deliver({ hold_frame: true });
  try {
    capture = await opening;
    await media.waitForStatus(status => status.held_frame_width > 0, 'Chromium to supply a real frame to the pending reader');
    if(!capture.trackProcessor) {
      await assert.rejects(capture.reader.read(), /A video frame read is already pending/);
      const held = await media.waitForStatus(status => status.readers === 1, 'the original browser reader stays open');
      assert.equal(held.states[0], 'live');
    }
    const filename = pathJoin(directory, 'capture-write.txt');
    assert.ok(writeFile(filename, 'saved during capture') !== false);
    assert.equal(readFile(filename, 'utf8'), 'saved during capture');
    assert.equal(delivered, 0);
    if(capture.trackProcessor) capture.stop();
    else media.disconnect();
    await media.waitForTracks(['ended'], 0);
    if(capture.trackProcessor) assert.equal(capture.trackProcessor.readable.locked, false);
    else {
      await media.waitForStatus(status => status.readers === 0, 'disconnecting the camera releases its browser reader');
      assert.deepEqual(await capture.reader.read(), { done: true });
    }
  } finally {
    capture?.stop();
    media.finishFrame();
  }
  await media.waitForStatus(status => status.held_frame_width === 0, 'the late frame to be closed');
  assert.equal(delivered, 0);
  assert.equal(jsl.cleanup_registry.length, cleanup_count);
}, { tags: ['held-frame-workspace-write'], workspace_directory: {}, timeout_ms: 35000 });

for(const kind of ['desktop', 'webcam']) {
  addDeviceMediaTest(tests, kind + ' capture preserves options and forwards real frames', async function(assert, media, kind) {
    const options = Object.freeze({ id: 'selected-source', width: 640 });
    let controls;
    const callbacks = [];
    const captureSource = kind === 'desktop' ? desktopCapture : webcamCapture;
    const opening = captureSource(options, bytes => {
      if(bytes.byteLength) callbacks.push('data');
    }, frame => {
      if((frame.displayWidth ?? frame.width) > 0) callbacks.push('edit');
    });
    try {
      const request = await media.requested(0);
      if(kind === 'desktop') {
        assert.deepEqual(request.video.mandatory,
          { chromeMediaSource: 'desktop', chromeMediaSourceId: 'selected-source', width: 640 });
      } else {
        assert.deepEqual(request.video, { deviceId: { exact: 'selected-source' }, width: 640 });
      }
      assert.equal(request.audio, false);
      assert.deepEqual(options, { id: 'selected-source', width: 640 });
      media.deliver();
      controls = await opening;
      assert.ok(controls.reader && controls.videoTrack);
      await assert.waitFor(() => callbacks.length >= 2, 'both frame callbacks to receive live frame data');
      assert.deepEqual(callbacks.slice(0, 2), ['edit', 'data']);
    } finally {
      controls?.stop();
    }
    await media.waitForTracks(['ended'], 0);
  }, {}, kind);
}

addDeviceMediaTest(tests, 'A browser reader releases its pending frame when removing its listener fails', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  let delivered = 0, capture;
  const opening = webcamCapture({ id: 'test-camera' }, () => { delivered++; });
  await media.requested(0);
  media.deliver({ hold_frame: true, reader_listener_fault: true });
  try {
    capture = await opening;
    await media.waitForStatus(status => status.held_frame_width > 0 && status.readers === 1,
      'the actual browser video reader to hold a frame');
    await assert.rejects(() => capture.reader.cancel(), /Video test reader listener release failed/);
    await media.waitForTracks(['ended'], 0);
    assert.deepEqual(await capture.reader.read(), { done: true });
    assert.equal(delivered, 0);
  } finally {
    capture?.stop();
    media.finishFrame();
  }
  await media.waitForStatus(status => status.held_frame_width === 0, 'the retired native frame to close');
  await assert.waitFor(() => jsl.cleanup_registry.length === cleanup_count, 'the camera cleanup to unregister');
  assert.equal(delivered, 0);
}, { gui_requires: ['browser-video-playback'] });

addDeviceMediaTest(tests, 'Browser capture accounts for a delayed native frame before scheduling the next read', async function(assert, media) {
  let capture, delivered = 0;
  const opening = webcamCapture({ id: 'test-camera' }, () => { delivered++; });
  await media.requested(0);
  media.deliver({ frame_rate: 5, hold_frame: true, observe_frame_pacing: true });
  try {
    capture = await opening;
    const first = await media.waitForStatus(status => status.held_frame_width > 0 && status.frame_delays.length,
      'the first real camera frame reaches the delivery gate');
    const [period] = first.frame_delays;
    assert.ok(period > 0);
    await media.waitForStatus(status => status.held_frame_ms > period, 'frame delivery takes longer than one capture period');
    media.finishFrame();
    const next = await media.waitForStatus(status => status.frame_delays.length >= 2, 'the next camera read is scheduled');
    assert.equal(next.frame_delays[1], 0);
    await assert.waitFor(() => delivered > 0, 'the real decoded frame reaches the workspace');
  } finally {
    capture?.stop();
    media.finishFrame();
  }
  await media.waitForTracks(['ended'], 0);
}, { gui_requires: ['browser-video-playback'] });

addDeviceMediaTest(tests, 'Capture can stop an allocated reader while playback is still starting', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  let delivered = 0;
  const retire = [() => { void clear; }, () => jsl.doCleanup()];
  for(const [index, cleanup] of retire.entries()) {
    const capture = webcamCapture({ id: 'test-camera' }, () => { delivered++; });
    await media.requested(index);
    media.deliver({ hold_playback: true });
    try {
      const opened = await media.waitForStatus(status => status.readers === 1 && status.playback_requests === index + 1,
        'the browser reader to open and call native playback');
      assert.equal(opened.states.at(-1), 'live');
      await cleanup();
      assert.equal(await capture, false);
      await media.waitForTracks(Array(index + 1).fill('ended'), 0);
      assert.ok(jsl.cleanup_registry.length <= cleanup_count);
    } finally {
      media.finishPlayback();
    }
  }
  const rejected = assert.rejects(webcamCapture({ id: 'test-camera' }, () => { delivered++; }),
    /JSLAB test native playback failed/);
  void rejected.catch(() => {});
  await media.requested(retire.length);
  media.deliver({ hold_playback: true });
  try {
    await media.waitForStatus(status => status.readers === 1 && status.playback_requests === retire.length + 1,
      'the browser requests playback on the next camera track');
    media.finishPlayback(true);
    await rejected;
    await media.waitForTracks(Array(retire.length + 1).fill('ended'), 0);
    assert.ok(jsl.cleanup_registry.length <= cleanup_count);
  } finally {
    media.finishPlayback();
  }
  assert.equal(delivered, 0);
}, { tags: ['playback-cleanup-migration'], gui_requires: ['browser-video-playback'] });

for(const permission of ['grant', 'denial']) {
  addDeviceMediaTest(tests, 'Capture cleanup settles before a pending camera permission ' + permission, async function(assert, media, permission) {
    const cleanup_count = jsl.cleanup_registry.length;
    let settled = false;
    const capture = webcamCapture({ id: 'test-camera' }, () => assert.fail('A cleared capture delivered a frame')).then(result => {
      settled = true;
      return result;
    });
    const request = await media.requested(0);
    assert.equal(request.video.deviceId.exact, 'test-camera');
    void clear;
    try {
      await assert.waitFor(() => settled, 'capture to return before the camera permission settles');
      assert.equal(await capture, false);
      assert.ok(jsl.cleanup_registry.length <= cleanup_count);
    } finally {
      if(permission === 'grant') media.deliver();
      else await media.deny();
    }
    if(permission === 'grant') await media.waitForTracks(['ended'], 0);
    assert.equal(await capture, false);
  }, {}, permission);
}

addDeviceMediaTest(tests, 'Capture cleanup releases a reader that arrives after asynchronous creation stops', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  let pending_reader, publish_reader, reads = 0, releases = 0, settled = false;
  media.observe(ReadableStream.prototype, 'getReader', proceed => {
    const reader = proceed();
    if(pending_reader) return reader;
    pending_reader = reader;
    media.observe(reader, 'releaseLock', release => {
      releases++;
      return release();
    });
    return {
      get then() {
        reads++;
        return resolve => { publish_reader = () => resolve(reader); };
      }
    };
  });
  const capture = webcamCapture({ id: 'test-camera' }, () => assert.fail('A cleared capture delivered a frame')).then(result => {
    settled = true;
    return result;
  });
  try {
    await media.requested(0);
    media.deliver();
    await assert.waitFor(() => publish_reader, 'the camera reader to be allocated');
    assert.equal(reads, 1);
    void clear;
    await assert.waitFor(() => settled, 'capture to stop while the reader is pending');
    assert.equal(await capture, false);
    await media.waitForTracks(['ended']);
    assert.ok(jsl.cleanup_registry.length <= cleanup_count);
    assert.equal(releases, 0);
    publish_reader();
    await assert.waitFor(() => releases === 1, 'the late reader lock to be released');
  } finally {
    if(releases === 0) {
      try {
        await jsl.doCleanup();
      } finally {
        publish_reader?.();
      }
    }
  }
}, { gui_requires: ['native-video-reader'] });

for(const kind of ['webcam', 'waveform']) {
  addDeviceMediaTest(tests, 'Closing the ' + kind + ' preview releases media acquired later', async function(assert, media, kind) {
    const cleanup_count = jsl.cleanup_registry.length;
    const input = kind === 'webcam' ? 'test-camera' : 'test-mic';
    let settled = false;
    const pending = (kind === 'webcam' ? webcam(input) : showAudioWaveform(input)).then(result => {
      settled = true;
      return result;
    });
    const preview = gcw();
    let closed = 0;
    try {
      const request = await media.requested(0);
      const constraint = kind === 'webcam' ? request.video : request.audio;
      assert.equal(constraint.deviceId.exact, input);
      preview.onClosed = () => { closed++; };
      assert.equal(await preview.close(), true);
      await assert.waitFor(() => settled, 'the preview to finish before its media arrives');
      assert.equal(await pending, false);
      assert.equal(getWindow(preview.wid), false);
    } finally {
      await preview.close();
      media.deliver();
    }
    await media.waitForTracks(['ended']);
    if(kind === 'waveform') await media.waitForStatus(status => status.analysers.length === 1 &&
      status.analysers[0] === 'closed' && status.waveform_reads === 0, 'the unopened waveform audio context to close');
    assert.equal(closed, 1);
    assert.equal(jsl.cleanup_registry.length, cleanup_count);
  }, {}, kind);
}

addDeviceMediaTest(tests, 'Closing a webcam preview releases every track even when one stop fails', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  const opening = webcam('test-camera');
  const preview = gcw();
  try {
    const request = await media.requested(0);
    assert.equal(request.video.deviceId.exact, 'test-camera');
    media.deliver({ tracks: 2, track_fault: true });
    const output = await opening;
    assert.ok(output && output.dom.srcObject);
    assert.equal(output.stream.getVideoTracks().length, 2);
    await media.waitForTracks(['live', 'live']);
    assert.equal(await preview.close(), true);
    await media.waitForTracks(['ended', 'ended']);
    assert.equal(preview._closedSignal().aborted, true);
    assert.equal(getWindow(preview.wid), false);
    assert.equal(jsl.cleanup_registry.length, cleanup_count);
  } finally {
    await preview.close();
  }
}, { expected_command_errors: [/Video test track release failed/] });

addDeviceMediaTest(tests, 'Camera resolution probing stops requesting the camera after workspace cleanup', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  const scanning = getCameraResolutions('test-camera');
  const first = await media.requested(0);
  assert.equal(first.video.deviceId.exact, 'test-camera');
  media.deliver();
  const second = await media.requested(1);
  assert.ok(second.video.width.exact !== first.video.width.exact ||
    second.video.height.exact !== first.video.height.exact);
  assert.equal(jsl.cleanup_registry.length, cleanup_count + 1);
  void clear;
  const resolutions = await scanning;
  assert.deepEqual(resolutions.map(({ width, height }) => ({ width, height })),
    [{ width: first.video.width.exact, height: first.video.height.exact }]);
  assert.ok(jsl.cleanup_registry.length <= cleanup_count);
  media.deliver();
  await media.waitForTracks(['ended', 'ended']);
  assert.equal(media.requests.length, 2);
});

addDeviceMediaTest(tests, 'waveform animation uses native frames and stops drawing when the microphone ends', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  let waveform;
  const opening = showAudioWaveform('test-mic');
  const preview = gcw();
  try {
    const request = await media.requested(0);
    assert.equal(request.audio.deviceId.exact, 'test-mic');
    media.deliver();
    waveform = await opening;
    assert.ok(waveform && preview.dom.getElementById('d3-canvas'));
    await media.waitForStatus(status => status.waveform_reads >= 2, 'native animation to sample the microphone');
    media.disconnect();
    await media.waitForTracks(['ended']);
    const stopped = await media.waitForStatus(status => status.analysers[0] === 'closed', 'the native audio context to close');
    await assert.waitFor(() => jsl.cleanup_registry.length === cleanup_count, 'waveform cleanup to finish');
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 80));
    await media.waitForStatus(status => status.waveform_reads === stopped.waveform_reads, 'waveform sampling to remain stopped');
  } finally {
    await waveform?.stop();
    await preview.close();
  }
});

addDeviceMediaTest(tests, 'Waveform cleanup closes the audio context after frame and track failures', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  let waveform, cancellations = 0;
  const opening = showAudioWaveform('test-mic');
  const preview = gcw();
  try {
    await media.requested(0);
    media.deliver({ audio_tracks: 2, track_fault: true });
    waveform = await opening;
    assert.ok(waveform);
    await media.waitForStatus(status => status.waveform_reads > 0, 'the real waveform to sample audio');
    media.observe(jsl, '_cancelAnimationFrame', proceed => {
      proceed();
      if(++cancellations === 1) throw Error('JSLAB test waveform frame cancellation failed');
    });
    assert.equal(await preview.close(), true);
    await media.waitForTracks(['ended', 'ended']);
    await media.waitForStatus(status => status.analysers[0] === 'closed', 'the audio context to close despite release errors');
    await assert.waitFor(() => jsl.cleanup_registry.length === cleanup_count, 'the failed cleanup to unregister');
    await waveform.stop();
    waveform.reset();
    assert.equal(cancellations, 1);
  } finally {
    await preview.close();
    await waveform?.stop();
  }
}, { expected_command_errors: [/JSLAB test waveform frame cancellation failed|Video test track release failed/] });

addDeviceMediaTest(tests, 'Recording cleanup settles before media arrives and stops a late stream', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  let settled = false;
  const pending = startVideoRecording('test-camera', { type: 'webcam' }).then(result => {
    settled = true;
    return result;
  });
  const request = await media.requested(0);
  assert.equal(request.video.deviceId.exact, 'test-camera');
  try {
    void clear;
    await assert.waitFor(() => settled, 'recording to stop before permission finishes');
    assert.equal(await pending, false);
    assert.ok(jsl.cleanup_registry.length <= cleanup_count);
  } finally {
    media.deliver();
  }
  const result = await media.waitForTracks(['ended']);
  assert.equal(result.recorder_starts, 0);
});

addDeviceMediaTest(tests, 'recording startup failure stops the stream and removes its cleanup entry', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  const pending = startVideoRecording('test-camera', { type: 'webcam' });
  const failed = assert.rejects(pending, /JSLAB test native recorder startup failed/);
  await media.requested(0);
  media.deliver({ recorder_start_fault: true });
  await failed;
  const result = await media.waitForTracks(['ended']);
  assert.equal(result.recorder_starts, 1);
  assert.equal(jsl.cleanup_registry.length, cleanup_count);
});

addDeviceMediaTest(tests, 'A live browser recorder error rejects stop and releases the recording', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  const opening = startVideoRecording('test-camera', { type: 'webcam', mimeType: 'video/webm' });
  await media.requested(0);
  media.deliver({ tracks: 2, recorder_stop_fault: true });
  const recorder = await opening;
  try {
    assert.equal(recorder.state, 'recording');
    const stopping = recorder.stopRecording();
    await assert.rejects(stopping, /JSLAB test browser recorder failed while stopping/);
    assert.equal(recorder.stopRecording(), stopping);
    assert.equal(recorder.state, 'inactive');
    await media.waitForTracks(['ended', 'ended']);
    const status = await media.waitForStatus(status => status.recordings === 0, 'the failed browser recorder is discarded');
    assert.equal(status.recorder_faults, 1);
    assert.equal(jsl.cleanup_registry.length, cleanup_count);
  } finally {
    await jsl.doCleanup();
  }
}, { gui_requires: ['browser-recording-transport'] });

addDeviceMediaTest(tests, 'Web sandbox reset releases all browser media despite native shutdown errors', async function(assert, media, directory) {
  const opening = webcamCapture({ id: 'test-camera' }, () => {});
  await media.requested(0);
  media.deliver({ hold_frame: true });
  const capture = await opening;
  assert.ok(capture.reader);
  await media.waitForStatus(status => status.held_frame_width > 0, 'the real reader holds a decoded frame');
  const path = pathJoin(directory, 'media-ui-queue.txt');
  writeFile(path, 'available while the frame is held');
  const result = await jsl.inter.execution.web_ui.request({ kind: 'read-workspace-selection', paths: [path] });
  assert.equal(result[path], 'available while the frame is held');
  await media.waitForStatus(status => status.held_frame_width > 0, 'the queued browser operation does not wait for the held frame');

  const starting = startVideoRecording('test-camera', { type: 'webcam', mimeType: 'video/webm' });
  await media.requested(1);
  media.deliver({ tracks: 2 });
  const recorder = await starting;
  assert.equal(recorder.state, 'recording');
  const { env } = jsl.inter;
  assert.ok(env.createAudioContext());
  assert.ok(env.createAudioContext());
}, {
  gui_requires: ['browser-recording-transport'],
  gui_overrides: ['media-shutdown-faults'],
  workspace_directory: {},
  timeout_ms: 45000,
  expected_command_errors: [
    /Video shutdown reader listener failed[\s\S]*Video shutdown recorder stop failed[\s\S]*Video shutdown track stop failed[\s\S]*Video shutdown audio close failed/
  ],
  async verify(assert, fixtures) {
    const teardown = fixtures['media-shutdown-faults'];
    assert.deepEqual(await teardown.arm(), { readers: 1, recordings: 1, contexts: 2, tracks: 3 });
    await PRDC_JSLAB_GUI_TESTER.submitCommand(gui_test_app.main, 'resetSandbox();');
    await teardown.waitForShutdown();
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name: 'the replacement Web worker handles UI requests and the retired video frame is released',
      workspace_fixture: { run: withDeviceMedia, args: [fixtures['device-media']] },
      workspace_directory: {},
      fun: async function(assert, media, directory) {
        const path = pathJoin(directory, 'replacement-ui-queue.txt');
        writeFile(path, 'available after worker restart');
        const result = await jsl.inter.execution.web_ui.request({ kind: 'read-workspace-selection', paths: [path] });
        assert.equal(result[path], 'available after worker restart');
        const before = await media.waitForStatus(status => status.held_frame_width > 0,
          'the old frame remains held across the worker restart');
        assert.equal(before.readers, 0);
        media.finishFrame();
        await media.waitForStatus(status => status.held_frame_width === 0 && status.readers === 0,
          'releasing the delayed frame closes it without adding a reader to the replacement worker');
      }
    }, assert);
  }
});

for(const action of ['clear', 'close']) {
  const name = action === 'clear' ? 'workspace clear releases a pending browser recording startup' :
    'closing a recording source discards a browser recorder that is still starting';
  addDeviceMediaTest(tests, name, async function(assert, media, action) {
    const cleanup_count = jsl.cleanup_registry.length;
    const preview = action === 'close' ? getWindow(openWindow('blank.html')) : undefined;
    if(preview) await preview.ready;
    let settled = false;
    const starting = startVideoRecording('test-camera', { type: 'webcam' }, preview?._closedSignal()).then(result => {
      settled = true;
      return result;
    });
    await media.requested(0);
    media.deliver({ hold_recording_reply: 'start' });
    try {
      await media.waitForStatus(status => status.recording_replies === 1 && status.recordings === 1 &&
        status.recorder_starts === 1, 'Chromium to start real recording before acknowledging startup');
      if(preview) assert.equal(await preview.close(), true);
      else void clear;
      await assert.waitFor(() => settled, 'the workspace to finish before the recorder acknowledges startup');
      assert.equal(await starting, false);
      await media.waitForTracks(['ended']);
      await media.waitForStatus(status => status.recordings === 0, 'the browser media service to discard the recorder');
      assert.ok(jsl.cleanup_registry.length <= cleanup_count);
    } finally {
      media.finishRecordingReply();
      await preview?.close();
    }
  }, { gui_requires: ['browser-recording-transport'] }, action);
}

addDeviceMediaTest(tests, 'recording cleanup settles before a pending save dialog', async function(assert, media, picker_fixture) {
  const picker = media.recordingPicker(picker_fixture);
  const cleanup_count = jsl.cleanup_registry.length;
  const opening = startVideoRecording('test-camera', { type: 'webcam', mimeType: 'video/webm' });
  await media.requested(0);
  media.deliver();
  const recorder = await opening;
  let settled = false;
  try {
    assert.equal(recorder.state, 'recording');
    const stop = recorder.stopRecording();
    const completion = stop.then(() => { settled = true; });
    assert.equal(recorder.stopRecording(), stop);
    await picker.waitForRequest();
    assert.equal(settled, false);
    void clear;
    await assert.waitFor(() => settled, 'stopRecording to finish while the save picker is still open');
    await completion;
    await media.waitForTracks(['ended']);
    assert.equal(recorder.state, 'inactive');
    assert.ok(jsl.cleanup_registry.length <= cleanup_count);
    await picker.select();
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 60));
    assert.equal((await picker.read()).byteLength, 0);
  } finally {
    await jsl.doCleanup();
  }
}, { tags: ['recording-files'], gui_overrides: ['recording-save-picker'] });

addDeviceMediaTest(tests, 'browser recording cleanup releases a pending stop reply', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  const opening = startVideoRecording('test-camera', { type: 'webcam', mimeType: 'video/webm' });
  await media.requested(0);
  media.deliver({ hold_recording_reply: 'stop' });
  const recorder = await opening;
  let settled = false;
  try {
    const stopping = recorder.stopRecording().then(() => { settled = true; });
    await media.waitForStatus(status => status.recording_replies === 1 && status.recordings === 1,
      'the native recorder to stop while its reply is held');
    assert.equal(recorder.state, 'inactive');
    assert.equal(settled, false);
    void clear;
    await assert.waitFor(() => settled, 'stopRecording to finish before the native stop reply is released');
    await stopping;
    await media.waitForTracks(['ended']);
    await media.waitForStatus(status => status.recordings === 0, 'the browser to discard the stopped recorder');
    assert.ok(jsl.cleanup_registry.length <= cleanup_count);
  } finally {
    media.finishRecordingReply();
    await jsl.doCleanup();
  }
}, { tags: ['recording-files'], gui_requires: ['browser-recording-transport'] });

addDeviceMediaTest(tests, 'browser recording cleanup aborts a pending write to a real file', async function(assert, media, fixture) {
  const picker = media.recordingPicker(fixture);
  const cleanup_count = jsl.cleanup_registry.length;
  const opening = startVideoRecording('test-camera', { type: 'webcam', mimeType: 'video/webm' });
  await media.requested(0);
  media.deliver();
  const recorder = await opening;
  let settled = false;
  try {
    const stopping = recorder.stopRecording().then(() => { settled = true; });
    await picker.waitForWriter();
    assert.equal(settled, false);
    void clear;
    await assert.waitFor(() => settled, 'stopRecording to finish while delivery of the file writer is held');
    await stopping;
    await media.waitForTracks(['ended']);
    await media.waitForStatus(status => status.recordings === 0, 'the browser to discard the recording');
    assert.ok(jsl.cleanup_registry.length <= cleanup_count);
    await picker.failWriter();
    assert.equal((await picker.read()).byteLength, 0);
  } finally {
    await jsl.doCleanup();
  }
}, { tags: ['recording-files'], gui_requires: ['browser-recording-transport'],
  gui_overrides: ['recording-save-writer'] });

addDeviceMediaTest(tests, 'Recording cleanup stops the remaining tracks when one track fails', async function(assert, media) {
  const cleanup_count = jsl.cleanup_registry.length;
  const opening = startVideoRecording('test-camera', { type: 'webcam' });
  await media.requested(0);
  media.deliver({ tracks: 2, track_fault: true });
  const recorder = await opening;
  try {
    assert.equal(recorder.state, 'recording');
    await media.waitForTracks(['live', 'live']);
    await assert.rejects(jsl.doCleanup(), /Video test track release failed/);
    await media.waitForTracks(['ended', 'ended']);
    assert.equal(recorder.state, 'inactive');
    assert.ok(jsl.cleanup_registry.length <= cleanup_count);
  } finally {
    await jsl.doCleanup();
  }
});

addDeviceMediaTest(tests, 'stopRecording shares finalization and waits for a WebM file to be saved', async function(assert, media, picker_fixture) {
  const picker = media.recordingPicker(picker_fixture);
  const cleanup_count = jsl.cleanup_registry.length;
  const opening = startVideoRecording('test-camera', { type: 'webcam', mimeType: 'video/webm' });
  await media.requested(0);
  media.deliver();
  const recorder = await opening;
  let settled = false;
  try {
    assert.equal(recorder.state, 'recording');
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 220));
    const stop = recorder.stopRecording();
    const completion = stop.then(() => { settled = true; });
    assert.equal(recorder.stopRecording(), stop);
    await picker.waitForRequest();
    assert.equal(settled, false);
    assert.equal((await picker.read()).byteLength, 0);
    await picker.select();
    await completion;
    assert.equal(recorder.state, 'inactive');
    const recording = await picker.read();
    assert.ok(recording.byteLength > 100, 'JSLAB saved native recording data');
    assert.deepEqual(Array.from(recording.slice(0, 4)), [0x1a, 0x45, 0xdf, 0xa3]);
    await media.waitForTracks(['ended']);
    assert.equal(jsl.cleanup_registry.length, cleanup_count);
  } finally {
    await jsl.doCleanup();
  }
}, { tags: ['recording-files'], gui_overrides: ['recording-save-picker'] });

/** Runs the shared device API against a tester-owned peripheral. */
function addBluetoothTest(name, fun) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun, workspace_fixture: fixtures['bluetooth-hardware'], timeout_ms: 22000
  }, assert), { tags: ['gui', 'device', 'bluetooth'], gui_overrides: ['bluetooth-hardware'], timeout_ms: 28000 });
}

addBluetoothTest('blelist publishes granted devices and desktop advertisement data', async function(assert, hardware) {
  const devices = await blelist({ Timeout: 0.1, Services: ['180f'] });
  const names = ['Name', 'Id', 'RSSI'];
  if(hardware.desktop) names.push('Address', 'Advertisement');
  assert.deepEqual(devices.VariableNames, names);
  assert.deepEqual(devices.getVariable('Name'), [hardware.name, 'Other']);
  assert.deepEqual(devices.getVariable('Id'), [hardware.id, 'test-opaque-id']);
  if(hardware.desktop) {
    const { Address, RSSI, ...advertisement } = hardware.advertisement || {};
    assert.deepEqual(devices.getVariable('RSSI'), [RSSI ?? NaN, NaN]);
    assert.deepEqual(devices.getVariable('Address'), [hardware.address, '']);
    assert.deepEqual(devices.getVariable('Advertisement'), [Address ? advertisement : null, null]);
    assert.deepEqual((await hardware.status()).requests[0], { filters: [{ services: [0x180f] }], optionalServices: [0x180f] });
    assert.deepEqual(await hardware.nativeStatus(), { choosers: 1, selections: [''],
      scans: Address ? [{ aborted: true }] : [], listeners: 0 });
  } else {
    assert.deepEqual(devices.getVariable('RSSI'), [NaN, NaN]);
  }
});

addBluetoothTest('BLE workspace handles discover services, read and write bytes, and release notifications', async function(assert, hardware) {
  const baseline = jsl.cleanup_registry.length;
  const options = { Timeout: 1, Services: ['180f'] };
  let connection, reopened;
  try {
    connection = await ble(hardware.desktop ? hardware.id : undefined, options);
    assert.equal(connection.Connected, true);
    assert.deepEqual(connection.Services, [{ UUID: hardware.service_uuid }]);
    assert.deepEqual((await hardware.status()).requests[0], { acceptAllDevices: true, optionalServices: [0x180f] });
    assert.equal(await ble(hardware.name, options), connection);
    assert.equal((await hardware.status()).connects, 1);
    const handle = await characteristic(connection, '180F', '2a19');
    const bytes = await handle.read();
    bytes[0] = 1;
    assert.deepEqual(Array.from(await handle.read()), [5, 8]);
    await handle.write([7, 9]);
    await handle.write(new DataView(new Uint8Array([99, 5, 8, 12]).buffer, 1, 2), 'withoutresponse');
    await assert.rejects(() => handle.write([256]), TypeError);
    assert.deepEqual((await hardware.status()).writes, [['with', 7, 9], ['without', 5, 8]]);
    const description = await descriptor(handle, '2901');
    assert.equal(description.CharacteristicUUID, handle.UUID);
    assert.deepEqual(Array.from(await read(description)), [5, 8]);
    await write(description, [1, 2]);
    assert.deepEqual((await hardware.status()).writes.at(-1), ['descriptor', 1, 2]);
    await assert.rejects(() => description.write([256]), TypeError);
    await assert.rejects(() => descriptor(handle, '2902'), /denied by the peripheral/);

    const notifications = [];
    await handle.subscribe(() => notifications.push(['retired']));
    await handle.subscribe(value => notifications.push(Array.from(value)));
    await hardware.notify();
    await assert.waitFor(() => notifications.length, 'the current notification callback to receive peripheral bytes');
    assert.deepEqual(notifications, [[5, 8]]);
    assert.equal((await hardware.status()).starts, 1);
    await handle.unsubscribe();
    await hardware.notify();
    assert.equal((await hardware.status()).stops, 1);
    await handle.subscribe(value => notifications.push(Array.from(value)));
    await hardware.disconnect();
    await assert.waitFor(() => !connection.Connected && jsl.cleanup_registry.length === baseline, 'the device and cleanup to retire');
    assert.deepEqual(notifications, [[5, 8]]);
    await assert.rejects(() => handle.read(), /closed/);
    await assert.rejects(() => read(description), /closed/);

    reopened = await ble(hardware.id, options);
    assert.ok(reopened !== connection);
    const fresh = await characteristic(reopened, '180f', '2a19');
    await fresh.subscribe(value => notifications.push(Array.from(value)));
    await hardware.notify();
    await assert.waitFor(() => notifications.length === 2, 'the reconnected device to deliver a notification');
    assert.deepEqual(notifications, [[5, 8], [5, 8]]);
    void clear;
    await assert.waitFor(async () => !reopened.Connected && (await hardware.status()).disconnects === 1,
      'workspace clear to disconnect the reopened peripheral');
    reopened.disconnect();
    assert.equal((await hardware.status()).disconnects, 1);
    assert.ok(jsl.cleanup_registry.length <= baseline);
  } finally {
    connection?.disconnect();
    reopened?.disconnect();
  }
});

tests.add('packaged Windows uses the designated real BLE peripheral for a GATT exchange', async function(assert) {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { PRDC_JSLAB_CLI_SESSION } = require('../../cli/session');
  const packaged_executable = process.env.JSLAB_TEST_PACKAGED_EXECUTABLE;
  const fixture = JSON.parse(fs.readFileSync(process.env.JSLAB_TEST_BLE_FIXTURE, 'utf8'));
  const uuid_fields = ['Service', 'ReadCharacteristic', 'WriteCharacteristic', 'NotifyCharacteristic'];
  const bytes_fields = ['ExpectedRead', 'WriteBytes', 'ExpectedNotification'];
  if(!fixture || typeof fixture.Device !== 'string' || !fixture.Device.trim() ||
      uuid_fields.some(field => typeof fixture[field] !== 'string' ||
        !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(fixture[field])) ||
      bytes_fields.some(field => !Array.isArray(fixture[field]) ||
        fixture[field].some(byte => !Number.isInteger(byte) || byte < 0 || byte > 255)) ||
      !fixture.WriteBytes.length ||
      fixture.WriteMode !== undefined && !['withresponse', 'withoutresponse'].includes(fixture.WriteMode)) {
    throw new Error('Provide a BLE device ID or address, full UUIDs, and the exact read, write, and notification bytes.');
  }
  fixture.Service = fixture.Service.toLowerCase();
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: os.tmpdir(), headless: true, timeout: 35, packaged_executable });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const fixture = ${JSON.stringify(fixture)};
      const scan = await blelist({ Timeout: 5, Services: [fixture.Service] });
      const addresses = scan.getVariable('Address');
      const ids = scan.getVariable('Id');
      const address = value => value.replace(/[:-]/g, '').toLowerCase();
      const index = ids.findIndex((id, row) => id === fixture.Device ||
        addresses[row] && address(addresses[row]) === address(fixture.Device));
      if(index < 0) throw Error('The designated BLE peripheral was not visible in this scan.');
      const connection = await ble(ids[index], { Timeout: 5, Services: [fixture.Service] });
      await (${PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.verifyBluetoothExchange.toString().replace(/^async /, 'async function ')})(connection, characteristic, fixture);
      return !connection.Connected;
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, {
  tags: ['matlab-parity-bluetooth-physical'],
  gui_requires: ['packaged-bluetooth-peripheral'],
  timeout_ms: 90000,
  skip: process.platform !== 'win32' || !process.env.JSLAB_TEST_BLE_FIXTURE || !process.env.JSLAB_TEST_PACKAGED_EXECUTABLE,
  skip_reason: 'Needs a designated BLE fixture and a packaged Windows executable'
});

exports.MODULE_TESTS = tests;
