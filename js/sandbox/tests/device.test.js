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
   * Creates device harness.
   * @returns {Object}
   */
  static createDeviceHarness() {
    var listeners = {};
    var removed = [];
    var cleanup_callbacks = [];
    var warnings = [];
    var displays = [];
    var errors = [];
    var exec_result = '';
    var gamepads = [];

    var jsl = {
      debug: false,
      inter: {
        isNull: function(value) {
          return value === null || typeof value === 'undefined';
        },
        env: {
          execSync: function() {
            if(exec_result instanceof Error) throw exec_result;
            return exec_result;
          },
          warn: function(message) {
            warnings.push(message);
          },
          disp: function(message) {
            displays.push(message);
          },
          error: function(message) {
            errors.push(message);
          },
          navigator: {
            getGamepads: function() {
              return gamepads;
            }
          },
          context: {
            addEventListener: function(name, handler) {
              listeners[name] = handler;
            },
            removeEventListener: function(name, handler) {
              removed.push([name, handler]);
            }
          }
        },
        format: {
          replaceEditorLinks: function(text) {
            return 'REPLACED:' + text;
          }
        },
        lang: {
          string: function(id) {
            return 'LANG_' + id;
          },
          currentString: function(id) {
            return 'LANG_' + id;
          }
        },
        windows: {
          openWindow: () => 1,
          _prepareCanvas: async function() {
            return false;
          }
        }
      },
      addForCleanup: function(_target, callback) {
        cleanup_callbacks.push(callback);
        return () => {
          const index = cleanup_callbacks.indexOf(callback);
          if(index >= 0) {
            cleanup_callbacks.splice(index, 1);
          }
        };
      }
    };

    var device = new PRDC_JSLAB_LIB_DEVICE(jsl);
    return {
      device,
      listeners,
      removed,
      cleanup_callbacks,
      warnings,
      displays,
      errors,
      setExecResult: function(next_result) {
        exec_result = next_result;
      },
      setGamepads: function(next_gamepads) {
        gamepads = next_gamepads;
      }
    };
  }

  /**
   * Creates a preview that closes its own lifetime before notifying the caller.
   * @param {Object} [context] Preview document and controls.
   * @returns {Object} Preview fixture.
   */
  static createPreview(context) {
    const closed = new AbortController();
    return {
      context,
      async setTitle() {},
      _closedSignal: () => closed.signal,
      close() {
        if(closed.signal.aborted) return;
        closed.abort();
        this.onClosed?.();
      }
    };
  }
}


const { PRDC_JSLAB_LIB_DEVICE } = require('../device');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');

/**
 * Supplies one-pixel frame data for capture lifecycle tests.
 */
class PRDC_JSLAB_CAPTURE_TEST_CANVAS {

  /**
   * Provides the drawing and pixel-reading calls used by capture.
   * @returns {Object} Fixture canvas context.
   */
  getContext() {
    return { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }) };
  }
}
var tests = new PRDC_JSLAB_TESTS();


tests.add('desktop source previews stop waiting when the workspace clears', async function(assert) {
  const { device, displays } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { env } = device.jsl.inter;
  let fail;
  let workspace = new AbortController();
  const tick = require('node:timers/promises').setImmediate;
  env.getDesktopSources = asynchronous => {
    assert.equal(asynchronous, true);
    return new Promise((_resolve, reject) => { fail = reject; });
  };
  device.jsl.inter.execution = { generation: 1, signal: () => workspace.signal };
  const pending = device.showDesktopSources();
  try {
    workspace.abort();
    device.jsl.inter.execution.generation++;
    workspace = new AbortController();
    assert.equal(await Promise.race([pending.then(() => 'settled'), tick('still waiting')]), 'settled');
  } finally {
    fail(Error('Desktop source enumeration failed after clear'));
    await pending;
  }
  assert.deepEqual(displays, []);
  env.getDesktopSources = () => false;
  await device.showDesktopSources();
  assert.deepEqual(displays, []);
  env.getDesktopSources = () => Promise.resolve([{ name: 'Screen 1', id: 'screen:0:0', display_id: '1',
    thumbnail: { getSize: () => ({ width: 64, height: 32 }), toDataURL: () => 'data:image/png;base64,AA==' } }]);
  await device.showDesktopSources();
  assert.ok(displays[0].includes('Screen 1'));
}, { tags: ['unit', 'device'] });

tests.add('checkDriver parses driverquery output for single and multi-driver checks', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  harness.setExecResult('"FTDIBUS","USB Bus","Kernel",""\r\n' +
    '"FTSER2K","USB Serial","Kernel",""\r\n' +
    '"SILABSER","Serial, USB","Kernel",""\r\n');

  assert.equal(harness.device.checkDriver('FTDIBUS'), true);
  assert.equal(harness.device.checkDriver(['FTDIBUS', 'FTSER2K']), true);
  assert.equal(harness.device.checkDriver('MISSING_DRIVER'), false);
  assert.equal(harness.device.checkDriver('FTDI'), false);
  assert.equal(harness.device.checkDriverFTDI(), true);
  assert.equal(harness.device.checkDriverCP210x(), true);
  assert.equal(harness.device.checkDriverCH340(), false);
}, { tags: ['unit', 'device'] });

tests.add('checkDriver returns false when command execution fails', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  harness.setExecResult(Error('driverquery failed'));
  assert.equal(harness.device.checkDriver('FTDIBUS'), false);
}, { tags: ['unit', 'device'] });

tests.add('parseArduinoOutput returns parsed payload and reports compiler errors', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  var ok = harness.device.parseArduinoOutput({
    stdout: JSON.stringify({ success: true, message: 'ok' })
  });
  assert.deepEqual(ok, { success: true, message: 'ok' });

  var fail = harness.device.parseArduinoOutput({
    stdout: JSON.stringify({ success: false, compiler_err: 'line 1 error' })
  });
  assert.equal(fail.success, false);
  assert.ok(harness.warnings.length > 0);
  assert.ok(harness.displays.some(function(message) {
    return String(message).includes('REPLACED:line 1 error');
  }));
}, { tags: ['unit', 'device'] });

tests.add('getGamepads filters null entries and serializes gamepads', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  harness.setGamepads([
    null,
    {
      toJSON: function() {
        return { id: 'A' };
      }
    },
    {
      toJSON: function() {
        return { id: 'B' };
      }
    }
  ]);

  assert.deepEqual(harness.device.getGamepads(), [{ id: 'A' }, { id: 'B' }]);
}, { tags: ['unit', 'device'] });

tests.add('gamepad connect/disconnect listeners are wired and cleaned up', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  var seen_connected = null;
  var seen_disconnected = null;

  harness.device.onGamepadConnected(function(event) {
    seen_connected = event;
  });
  harness.device.onGamepadDisconnected(function(event) {
    seen_disconnected = event;
  });

  assert.equal(typeof harness.listeners.gamepadconnected, 'function');
  assert.equal(typeof harness.listeners.gamepaddisconnected, 'function');
  assert.equal(harness.cleanup_callbacks.length, 2);

  harness.listeners.gamepadconnected({
    gamepad: [
      {
        toJSON: function() {
          return { id: 'g1' };
        }
      }
    ]
  });
  harness.listeners.gamepaddisconnected({
    gamepad: [
      {
        toJSON: function() {
          return { id: 'g2' };
        }
      }
    ]
  });

  assert.deepEqual(seen_connected.gamepad, [{ id: 'g1' }]);
  assert.deepEqual(seen_disconnected.gamepad, [{ id: 'g2' }]);

  harness.cleanup_callbacks[0]();
  harness.cleanup_callbacks[1]();
  assert.equal(harness.removed.length, 2);
}, { tags: ['unit', 'device'] });

tests.add('gamepad event listener failures report only while their workspace owns the listener', async function(assert) {
  const { device, listeners, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const execution = device.jsl.inter.execution = { generation: 0, wrap: callback => callback };
  const errors = [];
  let samples = 0;
  device.jsl.ready = true;
  device.jsl._scheduleActivityWorkspaceRefresh = () => samples++;
  device.jsl.inter.eval = { reportAsyncError: error => errors.push(error.message) };
  let reject_late;
  const late = new Promise((_resolve, reject) => { reject_late = reject; });
  const live = Promise.reject(Error('Live gamepad callback failed'));
  void late.catch(() => {});
  void live.catch(() => {});
  const afterTurn = require('node:timers/promises').setImmediate;
  device.onGamepadConnected(() => live);
  device.onGamepadDisconnected(() => late);
  try {
    const event = { gamepad: { id: 'test-pad' } };
    listeners.gamepadconnected(event);
    assert.equal(samples, 1);
    await afterTurn();
    assert.equal(samples, 2);
    assert.deepEqual(errors, ['Live gamepad callback failed']);
    listeners.gamepaddisconnected(event);
    execution.generation++;
    reject_late(Error('Retired gamepad callback failed'));
    await afterTurn();
    assert.equal(samples, 3);
    assert.deepEqual(errors, ['Live gamepad callback failed']);
  } finally {
    for(const cleanup of cleanup_callbacks) cleanup();
  }
}, { tags: ['unit', 'device'] });

tests.add('gamepad listeners forward a single read-only gamepad via the browser event source', function(assert) {
  const { device, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const native_listeners = new Map();
  const received = [];
  device.jsl.inter.env.onGamepadEvent = (type, callback) => {
    native_listeners.set(type, callback);
    return () => native_listeners.delete(type);
  };
  device.onGamepadConnected(event => received.push(event));
  device.onGamepadDisconnected(event => received.push(event));
  const event = Object.freeze({ gamepad: { id: 'browser-pad' } });
  assert.equal(native_listeners.size, 2);
  native_listeners.get('gamepadconnected')(event);
  native_listeners.get('gamepaddisconnected')(event);
  assert.equal(received[0], event);
  assert.equal(received[1], event);
  for(const cleanup of cleanup_callbacks) cleanup();
  assert.equal(native_listeners.size, 0);
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('showAudioWaveform returns false when canvas window init is interrupted', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  var out = await harness.device.showAudioWaveform('mic-id');
  assert.equal(out, false);
}, { tags: ['unit', 'device', 'async'] });

tests.add('Capture samples workspace changes on both sides of asynchronous frame callbacks', async function(assert) {
  const { device } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { inter } = device.jsl;
  const samples = [];
  let value, finish, read = false;
  const released = new Promise(resolve => { finish = resolve; });
  const track = { getSettings: () => ({}), stop() {} };
  device.jsl.ready = true;
  device.jsl._scheduleActivityWorkspaceRefresh = () => samples.push(value);
  inter.isEmptyString = () => false;
  inter.OffscreenCanvas = PRDC_JSLAB_CAPTURE_TEST_CANVAS;
  inter.env.navigator.mediaDevices = {
    getUserMedia: async () => ({ getVideoTracks: () => [track], getTracks: () => [track] })
  };
  inter.env.createVideoReader = async () => ({
    async read() {
      if(read) return { done: true };
      read = true;
      return { done: false, value: { close() {} } };
    },
    releaseLock: finish
  });
  const update = phase => async () => {
    value = phase;
    await new Promise(setImmediate);
    value += ' finished';
  };
  await device.capture({ id: 'camera', type: 'webcam' }, update('delivery'), update('edit'));
  await released;
  assert.deepEqual(samples, ['edit', 'edit finished', 'delivery', 'delivery finished']);
}, { tags: ['unit', 'device'] });

tests.add('Capture releases its frame, reader and tracks when an asynchronous callback fails', async function(assert) {
  const { device, cleanup_callbacks, errors } =
    PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { inter } = device.jsl;
  const events = [];
  let signal_release;
  const released = new Promise(resolve => { signal_release = resolve; });
  const frame = { close() { events.push('frame'); } };
  const track = {
    getSettings: () => ({ width: 1, height: 1 }),
    stop() { events.push('track'); }
  };
  inter.isEmptyString = () => false;
  inter.env.navigator.mediaDevices = {
    getUserMedia: async () => ({ getVideoTracks: () => [track], getTracks: () => [track] })
  };
  inter.env.createVideoReader = async () => ({
    read: async () => ({ value: frame, done: false }),
    releaseLock() {
      events.push('reader');
      signal_release();
    }
  });
  inter.OffscreenCanvas = PRDC_JSLAB_CAPTURE_TEST_CANVAS;
  await device.capture({ id: 'camera', type: 'webcam' }, async () => { throw new Error('frame callback failed'); });
  await released;
  await Promise.resolve();
  assert.deepEqual(events, ['frame', 'track', 'reader']);
  assert.equal(cleanup_callbacks.length, 0);
  assert.ok(errors[0].includes('frame callback failed'));
}, { tags: ['unit', 'device'] });

for(const stage of ['edit', 'delivery']) {
  tests.add('Capture cleanup releases resources while a frame ' + stage + ' callback is stalled', async function(assert) {
    const { device, cleanup_callbacks, errors } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
    const { inter } = device.jsl;
    const events = [];
    let enter, finish_reader, reject_callback;
    const entered = new Promise(resolve => { enter = resolve; });
    const reader_released = new Promise(resolve => { finish_reader = resolve; });
    const stall = () => new Promise((_resolve, reject) => {
      reject_callback = reject;
      enter();
    });
    const track = { getSettings: () => ({}), stop() { events.push('track'); } };
    const frame = { close() { events.push('frame'); } };
    let reads = 0, deliveries = 0, samples = 0;
    device.jsl.ready = true;
    device.jsl._scheduleActivityWorkspaceRefresh = () => { samples++; };
    inter.isEmptyString = () => false;
    inter.OffscreenCanvas = PRDC_JSLAB_CAPTURE_TEST_CANVAS;
    inter.env.navigator.mediaDevices = {
      getUserMedia: async () => ({ getVideoTracks: () => [track], getTracks: () => [track] })
    };
    inter.env.createVideoReader = async () => ({
      async read() {
        reads++;
        return { value: frame, done: false };
      },
      cancel() { events.push('cancel'); },
      releaseLock() {
        events.push('release');
        finish_reader();
      }
    });
    const capture = await device.capture({ id: 'camera', type: 'webcam' }, () => {
      deliveries++;
      if(stage === 'delivery') return stall();
    }, stage === 'edit' ? stall : undefined);
    await entered;
    try {
      cleanup_callbacks[0]();
      capture.stop();
      assert.deepEqual(events.slice(0, 2), ['track', 'cancel']);
      assert.equal(cleanup_callbacks.length, 0);
      await reader_released;
      assert.deepEqual(events, ['track', 'cancel', 'frame', 'release']);
    } finally {
      reject_callback(Error('callback completed after stop'));
    }
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(reads, 1);
    assert.equal(deliveries, stage === 'delivery' ? 1 : 0);
    assert.equal(samples, 1);
    assert.deepEqual(errors, []);
  }, { tags: ['unit', 'device'] });
}

tests.add('camera disconnect releases the live frame while its callback is stalled', async function(assert) {
  const { device, cleanup_callbacks, errors } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { inter } = device.jsl;
  const events = [];
  let entered, finish_callback;
  const started = new Promise(resolve => { entered = resolve; });
  const callback = new Promise(resolve => { finish_callback = resolve; });
  const track = Object.assign(new EventTarget(), {
    readyState: 'live',
    getSettings: () => ({}),
    stop() { events.push('track'); }
  });
  const frame = { close() { events.push('frame'); } };
  inter.isEmptyString = () => false;
  inter.OffscreenCanvas = PRDC_JSLAB_CAPTURE_TEST_CANVAS;
  inter.env.navigator.mediaDevices = {
    getUserMedia: async () => ({ getVideoTracks: () => [track], getTracks: () => [track] })
  };
  inter.env.createVideoReader = () => ({
    read() { events.push('read'); return Promise.resolve({ value: frame, done: false }); },
    cancel() { events.push('cancel'); },
    releaseLock() { events.push('release'); }
  });
  const capture = await device.capture({ id: 'camera', type: 'webcam' }, () => {
    entered();
    return callback;
  });
  try {
    await started;
    track.readyState = 'ended';
    track.dispatchEvent(new Event('ended'));
    await new Promise(setImmediate);
    assert.deepEqual(events, ['read', 'track', 'cancel', 'frame', 'release']);
    assert.equal(cleanup_callbacks.length, 0);
    assert.deepEqual(errors, []);
  } finally {
    capture.stop();
    finish_callback();
  }
}, { tags: ['unit', 'device'] });

tests.add('stopping capture releases a stalled reader and closes any late frame', async function(assert) {
  const { device, cleanup_callbacks, errors } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { inter } = device.jsl;
  const calls = [];
  let finish_read;
  const track = { getSettings: () => ({}), stop: () => calls.push('track') };
  inter.isEmptyString = () => false;
  inter.OffscreenCanvas = PRDC_JSLAB_CAPTURE_TEST_CANVAS;
  inter.env.navigator.mediaDevices = {
    getUserMedia: async () => ({ getVideoTracks: () => [track], getTracks: () => [track] })
  };
  inter.env.createVideoReader = () => ({
    read: () => new Promise(resolve => { finish_read = resolve; }),
    cancel: async () => { throw Error('Reader cancellation failed'); },
    releaseLock: () => calls.push('release')
  });
  const capture = await device.capture({ id: 'camera', type: 'webcam' }, () => calls.push('delivery'));
  capture.stop();
  await new Promise(setImmediate);
  const released_before_frame = calls.slice();
  finish_read({ done: false, value: { close: () => calls.push('frame') } });
  await new Promise(setImmediate);
  assert.deepEqual(released_before_frame, ['track', 'release']);
  assert.deepEqual(calls, ['track', 'release', 'frame']);
  assert.equal(cleanup_callbacks.length, 0);
  assert.deepEqual(errors, []);
}, { tags: ['unit', 'device'] });

tests.add('capture helpers return the capture operation without changing caller options', async function(assert) {
  const { device } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const controls = { stop() {} };
  const options = Object.freeze({ id: 'selected-source', width: 640 });
  const frame = () => {};
  const edit = () => {};
  const calls = [];
  const pending = Promise.resolve(controls);
  device.capture = (...args) => { calls.push(args); return pending; };
  assert.equal(device.desktopCapture(options, frame, edit), pending);
  assert.equal(device.webcamCapture(options, frame, edit), pending);
  assert.equal(await pending, controls);
  assert.deepEqual(calls, [
    [{ id: 'selected-source', width: 640, type: 'desktop' }, frame, edit],
    [{ id: 'selected-source', width: 640, type: 'webcam' }, frame, edit]
  ]);
}, { tags: ['unit', 'device'] });

tests.add('Capture can stop an allocated reader while playback is still starting', async function(assert) {
  const { device, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { inter } = device.jsl;
  const events = [];
  let opened, settle;
  const opening = new Promise(resolve => { opened = resolve; });
  const ready = new Promise(resolve => { settle = resolve; });
  const track = { getSettings: () => ({}), stop() { events.push('track'); } };
  inter.isEmptyString = () => false;
  inter.OffscreenCanvas = PRDC_JSLAB_CAPTURE_TEST_CANVAS;
  inter.env.navigator.mediaDevices = {
    getUserMedia: async () => ({ getVideoTracks: () => [track], getTracks: () => [track] })
  };
  inter.env.createVideoReader = () => {
    opened();
    return {
      ready, read() { events.push('read'); return { done: true }; },
      cancel() { events.push('cancel'); settle(false); },
      releaseLock() { events.push('release'); }
    };
  };
  const capture = device.capture({ id: 'camera', type: 'webcam' }, () => events.push('frame'));
  await opening;
  cleanup_callbacks[0]();
  assert.equal(await capture, false);
  assert.deepEqual(events, ['track', 'cancel', 'release']);
  assert.equal(cleanup_callbacks.length, 0);
}, { tags: ['unit', 'device'] });

for(const permission of ['grant', 'denial']) {
  tests.add('Capture cleanup settles before a pending camera permission ' + permission, async function(assert) {
    const { device, cleanup_callbacks, errors } =
      PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
    let finish_permission, stop_count = 0, settled = false;
    device.jsl.inter.isEmptyString = () => false;
    device.jsl.inter.env.navigator.mediaDevices = {
      getUserMedia: () => new Promise((resolve, reject) => {
        finish_permission = permission === 'grant' ?
          () => resolve({ getTracks: () => [{ stop() { stop_count++; } }] }) :
          () => reject(Error('Camera permission denied'));
      })
    };
    const capture = device.capture({ id: 'camera', type: 'webcam' }).then(value => {
      settled = true;
      return value;
    });
    cleanup_callbacks[0]();
    try {
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(settled, true);
      assert.equal(cleanup_callbacks.length, 0);
    } finally {
      finish_permission();
    }
    assert.equal(await capture, false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(stop_count, permission === 'grant' ? 1 : 0);
    assert.deepEqual(errors, []);
  }, { tags: ['unit', 'device'] });
}

tests.add('Capture cleanup releases a reader that arrives after asynchronous creation stops', async function(assert) {
  const { device, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { inter } = device.jsl;
  let start_opening, provide_reader, settled = false, stops = 0, releases = 0, reads = 0;
  const opening = new Promise(resolve => { start_opening = resolve; });
  const track = { getSettings: () => ({}), stop() { stops++; } };
  inter.isEmptyString = () => false;
  inter.OffscreenCanvas = PRDC_JSLAB_CAPTURE_TEST_CANVAS;
  inter.env.navigator.mediaDevices = {
    getUserMedia: async () => ({ getVideoTracks: () => [track], getTracks: () => [track] })
  };
  inter.env.createVideoReader = () => {
    start_opening();
    return {
      get then() {
        if(++reads > 1) throw Error('then read twice');
        return resolve => { provide_reader = resolve; };
      }
    };
  };
  const capture = device.capture({ id: 'camera', type: 'webcam' }).then(value => {
    settled = true;
    return value;
  });
  void capture.catch(() => {});
  await opening;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1);
  cleanup_callbacks[0]();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, true);
    assert.equal(stops, 1);
    assert.equal(cleanup_callbacks.length, 0);
  } finally {
    provide_reader({ releaseLock() { releases++; } });
  }
  assert.equal(await capture, false);
  assert.equal(releases, 1);
}, { tags: ['unit', 'device'] });

for(const kind of ['webcam', 'waveform']) {
  tests.add('Closing the ' + kind + ' preview releases media acquired later', async function(assert) {
    const { device, cleanup_callbacks } =
      PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
    const { inter } = device.jsl;
    let media_requested, provide_media;
    const request = new Promise(resolve => { media_requested = resolve; });
    let stopped_tracks = 0;
    let closed_contexts = 0;
    let play_calls = 0;
    const video = { style: {}, play: async () => { play_calls++; } };
    const context = {
      document: { body: { innerHTML: '' }, getElementById: () => video },
      canvas: { style: {}, getContext: () => ({ clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} }) }
    };
    const preview = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createPreview(context);
    inter.windows.getWindow = () => preview;
    inter.windows._prepareCanvas = async () => context;
    inter.windows.setWindowTitle = async () => {};
    inter.env.createAudioContext = () => ({
      createAnalyser: () => ({ frequencyBinCount: 32 }),
      async close() { closed_contexts++; }
    });
    inter.env.navigator.mediaDevices = {
      getUserMedia() {
        media_requested();
        return new Promise(resolve => { provide_media = resolve; });
      }
    };
    let settled = false;
    const pending = (kind === 'webcam' ? device.webcam('camera') : device.showAudioWaveform('mic')).then(result => {
      settled = true;
      return result;
    });
    await request;
    let close_notifications = 0;
    preview.onClosed = () => { close_notifications++; };
    preview.close();
    try {
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(settled, true);
      assert.equal(cleanup_callbacks.length, 0);
    } finally {
      if(!settled) await cleanup_callbacks[0]?.();
      provide_media({ getTracks: () => [{ stop() { stopped_tracks++; } }] });
      await pending;
    }
    assert.equal(await pending, false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(stopped_tracks, 1);
    assert.equal(play_calls, 0);
    assert.equal(closed_contexts, kind === 'waveform' ? 1 : 0);
    assert.equal(close_notifications, 1);
  }, { tags: ['unit', 'device'] });
}

tests.add('Closing a webcam preview releases every track without touching its detached video', async function(assert) {
  const { device, cleanup_callbacks, errors } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { inter } = device.jsl;
  const stopped = [];
  let closed = false, detached_writes = 0;
  const stream = { getTracks: () => [
    { stop() { stopped.push('first'); if(stopped.length === 1) throw Error('track failed'); } },
    { stop() { stopped.push('second'); } }
  ] };
  const video = { style: {}, play: async () => {}, set srcObject(value) {
    if(closed) detached_writes++;
  } };
  const context = { document: { body: { innerHTML: '' }, getElementById: () => video } };
  const preview = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createPreview(context);
  inter.windows.getWindow = () => preview;
  inter.env.navigator.mediaDevices = { getUserMedia: async () => stream };

  assert.equal((await device.webcam('camera')).stream, stream);
  closed = true;
  preview.close();
  preview.close();
  assert.deepEqual(errors, ['Error: track failed']);
  assert.deepEqual(stopped, ['first', 'second']);
  assert.equal(detached_writes, 0);
  assert.equal(cleanup_callbacks.length, 0);
}, { tags: ['unit', 'device'] });

tests.add('Camera resolution probing stops requesting the camera after workspace cleanup', async function(assert) {
  const { device, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  let provide, probing;
  const requested = new Promise(resolve => { probing = resolve; });
  let requests = 0;
  let stopped_tracks = 0;
  const stream = { getTracks: () => [{ stop() { stopped_tracks++; } }] };
  device.jsl.inter.env.navigator.mediaDevices = {
    getUserMedia() {
      requests++;
      if(requests === 2) {
        probing();
        return new Promise(resolve => { provide = resolve; });
      }
      return Promise.resolve(stream);
    }
  };
  const resolutions = device.getCameraResolutions('camera');
  await requested;
  assert.equal(cleanup_callbacks.length, 1);
  cleanup_callbacks[0]();
  assert.deepEqual(await Promise.race([resolutions, new Promise(setImmediate)]), [device._camera_resolutions[0]]);
  assert.equal(cleanup_callbacks.length, 0);
  provide(stream);
  await new Promise(setImmediate);
  assert.equal(requests, 2);
  assert.equal(stopped_tracks, 2);
}, { tags: ['unit', 'device'] });

tests.add('waveform animation uses native frames and stops drawing when the microphone ends', async function(assert) {
  const { device, cleanup_callbacks, errors } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { inter } = device.jsl;
  const frames = new Map();
  let next_frame = 0, draws = 0, closes = 0;
  let release;
  const native_close = new Promise(resolve => { release = resolve; });
  const stream = { active: true, getTracks: () => [] };
  const canvas = { style: {}, getContext: () => ({ clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} }) };
  inter.windows._prepareCanvas = async () => ({ canvas });
  const preview = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createPreview();
  inter.windows.getWindow = () => preview;
  inter.windows.setWindowTitle = async () => {};
  inter.env.navigator.mediaDevices = { getUserMedia: async () => stream };
  inter.env.createAudioContext = () => ({ createAnalyser: () => ({ frequencyBinCount: 32, getByteTimeDomainData() { draws++; } }),
    createMediaStreamSource: () => ({ connect() {} }), close() { closes++; return native_close; } });
  device.jsl.context = {
    requestAnimationFrame() { throw Error('Waveform used a tracked workspace frame'); },
    cancelAnimationFrame() { throw Error('Waveform used workspace frame cancellation'); }
  };
  device.jsl._requestAnimationFrame = callback => { frames.set(++next_frame, callback); return next_frame; };
  device.jsl._cancelAnimationFrame = id => frames.delete(id);
  const controls = await device.showAudioWaveform('mic');
  stream.active = false;
  const callback = frames.get(1);
  frames.delete(1);
  try {
    callback();
    assert.equal(draws, 1);
    assert.equal(frames.size, 0);
    assert.equal(closes, 1);
    assert.equal(cleanup_callbacks.length, 1);
    let finished = false;
    const cleanup = cleanup_callbacks[0]().then(() => { finished = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(finished, false);
    release();
    await cleanup;
    assert.equal(closes, 1);
    assert.equal(cleanup_callbacks.length, 0);
    assert.deepEqual(errors, []);
  } finally {
    release();
    await controls.stop();
  }
}, { tags: ['unit', 'device'] });

tests.add('Waveform cleanup closes the audio context after frame and track failures', async function(assert) {
  const { device, cleanup_callbacks, errors } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { inter } = device.jsl;
  const releases = [];
  let queued;
  let canvas_closed = false;
  const canvas = { style: {}, getContext: () => ({
    clearRect() { if(canvas_closed) throw Error('Canvas has been destroyed'); },
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}
  }) };
  const preview = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createPreview();
  inter.windows._prepareCanvas = async () => ({ canvas });
  inter.windows.getWindow = () => preview;
  inter.windows.setWindowTitle = async () => {};
  inter.env.drawAudioWaveform = () => {};
  inter.env.createAudioContext = () => ({
    createAnalyser: () => ({ frequencyBinCount: 32 }),
    createMediaStreamSource: () => ({ connect() {} }),
    async close() { releases.push('audio context'); }
  });
  inter.env.navigator.mediaDevices = {
    async getUserMedia() {
      return { getTracks: () => [{ stop() { throw Error('track failed'); } },
        { stop() { releases.push('second track'); } }] };
    }
  };
  device.jsl._requestAnimationFrame = callback => { queued = callback; return 1; };
  device.jsl._cancelAnimationFrame = () => { throw Error('frame cancellation failed'); };
  const controls = await device.showAudioWaveform('mic');
  canvas_closed = true;
  preview.close();
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes('track failed'));
  assert.deepEqual(releases, ['second track', 'audio context']);
  await new Promise(setImmediate);
  assert.equal(cleanup_callbacks.length, 0);
  queued();
  preview.close();
  controls.stop();
  controls.reset();
  assert.deepEqual(releases, ['second track', 'audio context']);
}, { tags: ['unit', 'device'] });

tests.add('Recording cleanup settles before media arrives and stops a late stream', async function(assert) {
  const { device, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const env = device.jsl.inter.env;
  let grant, settled = false, stopped = 0, recorders = 0;
  env.isRecordingTypeSupported = () => true;
  env.createMediaRecorder = () => { recorders++; };
  env.navigator.mediaDevices = { getUserMedia: () => new Promise(resolve => { grant = resolve; }) };
  const recording = device.startVideoRecording('camera', { type: 'webcam' }).then(result => {
    settled = true;
    return result;
  });
  try {
    await cleanup_callbacks[0]();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, true);
    assert.equal(cleanup_callbacks.length, 0);
  } finally {
    grant({ getTracks: () => [{ stop() { stopped++; } }] });
  }
  assert.equal(await recording, false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stopped, 1);
  assert.equal(recorders, 0);
}, { tags: ['unit', 'device'] });

tests.add('recording startup failure stops the stream and removes its cleanup entry', async function(assert) {
  const { device, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  let stops = 0;
  const env = device.jsl.inter.env;
  env.isRecordingTypeSupported = () => true;
  env.createMediaRecorder = () => ({
    state: 'inactive',
    start() { throw new Error('start failed'); }
  });
  const source = { captureStream: () => ({ getTracks: () => [{ stop() { stops++; } }] }) };
  await assert.rejects(device.startVideoRecording(source, { type: 'canvas' }), /start failed/);
  assert.equal(stops, 1);
  assert.equal(cleanup_callbacks.length, 0);
}, { tags: ['unit', 'device'] });

tests.add('workspace clear releases a pending browser recording startup', async function(assert) {
  const { device, cleanup_callbacks, errors } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { env } = device.jsl.inter;
  let reject_start, discards = 0, stops = 0;
  env.isRecordingTypeSupported = () => true;
  env.createMediaRecorder = () => ({});
  env.startMediaRecorder = () => new Promise((_resolve, reject) => { reject_start = reject; });
  env.stopMediaRecorder = () => assert.fail('A retired recorder should not be stopped or saved');
  env.discardMediaRecording = () => { discards++; };
  const source = { captureStream: () => ({ getTracks: () => [{ stop() { stops++; } }] }) };
  const starting = device.startVideoRecording(source, { type: 'canvas' });
  await cleanup_callbacks[0]();
  const result = await Promise.race([starting, new Promise(setImmediate)]);
  reject_start(Error('Late recording startup failed'));
  await starting.catch(() => {});
  assert.equal(result, false);
  assert.equal(discards, 1);
  assert.equal(stops, 1);
  assert.equal(cleanup_callbacks.length, 0);
  assert.deepEqual(errors, []);
}, { tags: ['unit', 'device'] });

tests.add('closing a recording source discards a browser recorder that is still starting', async function(assert) {
  const { device, cleanup_callbacks, errors } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { env } = device.jsl.inter;
  const source = new AbortController();
  const recorder = {};
  let enter, reject_start, discards = 0, stopped = 0;
  const entered = new Promise(resolve => { enter = resolve; });
  env.isRecordingTypeSupported = () => true;
  env.navigator = { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() { stopped++; } }] }) } };
  env.createMediaRecorder = () => recorder;
  env.startMediaRecorder = () => new Promise((_resolve, reject) => { reject_start = reject; enter(); });
  env.stopMediaRecorder = () => assert.fail('A cancelled recorder should not be saved');
  env.discardMediaRecording = retired => {
    assert.equal(retired, recorder);
    discards++;
  };
  const starting = device.startVideoRecording('window:test', {}, source.signal);
  await entered;
  source.abort();
  const tick = require('node:timers/promises').setImmediate;
  try {
    assert.equal(await Promise.race([starting, tick('still starting')]), false);
    assert.equal(discards, 1);
    assert.equal(stopped, 1);
    assert.equal(cleanup_callbacks.length, 0);
  } finally {
    reject_start(Error('Late recorder startup failure'));
    await starting.catch(() => {});
  }
  await tick();
  assert.deepEqual(errors, []);
}, { tags: ['unit', 'device'] });

for(const host of ['browser', 'desktop']) {
  tests.add(host + ' recording cleanup settles before a pending save dialog', async function(assert) {
    const { device, cleanup_callbacks, errors } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
    const { env } = device.jsl.inter;
    let signal_dialog, choose, picker_signal, writes = 0, stopped = 0, settled = false;
    const dialog = new Promise(resolve => { signal_dialog = resolve; });
    const recorder = {
      state: 'inactive',
      start() { this.state = 'recording'; },
      stop() { this.state = 'inactive'; this.onstop?.(); }
    };
    env.isRecordingTypeSupported = () => true;
    env.createMediaRecorder = () => recorder;
    env.writeFileSync = () => writes++;
    if(host === 'browser') {
      env.startMediaRecorder = () => { recorder.start(); return true; };
      env.stopMediaRecorder = () => { recorder.stop(); return true; };
      env.discardMediaRecording = () => {};
      env.saveMediaRecording = () => writes++;
    }
    device.jsl.inter.file_system = {
      _chooseSaveTarget(_options, signal) {
        picker_signal = signal;
        return new Promise(resolve => { choose = resolve; signal_dialog(); });
      }
    };
    const source = { captureStream: () => ({ getTracks: () => [{ stop() { stopped++; } }] }) };
    await device.startVideoRecording(source, { type: 'canvas' });
    const stop = recorder.stopRecording();
    const completion = stop.then(() => { settled = true; });
    assert.equal(recorder.stopRecording(), stop);
    await dialog;
    try {
      await cleanup_callbacks[0]();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(settled, true);
      assert.equal(picker_signal.aborted, true);
      assert.equal(cleanup_callbacks.length, 0);
    } finally {
      choose('late-recording.mp4');
    }
    await completion;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(writes, 0);
    assert.equal(stopped, 1);
    assert.deepEqual(errors, []);
  }, { tags: ['unit', 'device'] });
}

tests.add('browser recording cleanup releases pending stop and save operations', async function(assert) {
  for(const stage of ['stop', 'save']) {
    const { device, cleanup_callbacks, errors } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
    const { inter } = device.jsl;
    let entered, reject_late, stops = 0, discards = 0, saves = 0;
    const started = new Promise(resolve => { entered = resolve; });
    const hold = () => new Promise((_resolve, reject) => { reject_late = reject; entered(); });
    inter.env.isRecordingTypeSupported = () => true;
    inter.env.createMediaRecorder = () => ({});
    inter.env.startMediaRecorder = () => true;
    inter.env.stopMediaRecorder = () => stage === 'stop' ? hold() : true;
    inter.env.discardMediaRecording = () => { discards++; };
    inter.env.saveMediaRecording = () => { saves++; return hold(); };
    inter.file_system = { _chooseSaveTarget: () => 'recording.mp4' };
    const source = { captureStream: () => ({ getTracks: () => [{ stop() { stops++; } }] }) };
    const recorder = await device.startVideoRecording(source, { type: 'canvas' });
    const stopping = recorder.stopRecording();
    await started;
    await cleanup_callbacks[0]();
    const released = await Promise.race([stopping.then(() => true), new Promise(setImmediate)]);
    reject_late(Error('Late recording operation failed'));
    await stopping.catch(() => {});
    assert.equal(released, true, stage);
    assert.equal(stops, 1);
    assert.equal(discards, 1);
    assert.equal(saves, stage === 'save' ? 1 : 0);
    assert.equal(cleanup_callbacks.length, 0);
    assert.deepEqual(errors, []);
  }
}, { tags: ['unit', 'device'] });

tests.add('Recording cleanup stops the remaining tracks when one track fails', async function(assert) {
  const { device, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const env = device.jsl.inter.env;
  const fault = Error('track stop failed');
  let stopped = 0;
  env.isRecordingTypeSupported = () => true;
  env.createMediaRecorder = () => ({ state: 'inactive', start() {} });
  const tracks = [{ stop() { throw fault; } }, { stop() { stopped++; } }];
  await device.startVideoRecording({ captureStream: () => ({ getTracks: () => tracks }) }, { type: 'canvas' });
  await assert.rejects(cleanup_callbacks[0](), /track stop failed/);
  assert.equal(stopped, 1);
  assert.equal(cleanup_callbacks.length, 0);
}, { tags: ['unit', 'device'] });

tests.add('desktop stopRecording shares finalization and waits for the save to finish', async function(assert) {
  const { device, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_TEST_HELPER.createDeviceHarness();
  const { inter } = device.jsl;
  let release_save, save_started;
  const started = new Promise(resolve => { save_started = resolve; });
  const file_saved = new Promise(resolve => { release_save = resolve; });
  let stops = 0;
  let saves = 0;
  let writes = 0;
  const source = { captureStream: () => ({ getTracks: () => [{ stop() { stops++; } }] }) };
  const recorder = {
    state: 'inactive',
    start() { this.state = 'recording'; },
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        this.ondataavailable({ data: 'frame' });
        this.onstop();
      });
    }
  };
  inter.env.isRecordingTypeSupported = () => true;
  inter.env.createMediaRecorder = () => recorder;
  inter.file_system = { async _chooseSaveTarget() { saves++; return { filePath: 'recording.mp4' }; } };
  inter.env.saveLocalFile = async () => { writes++; save_started(); await file_saved; };
  await device.startVideoRecording(source, { type: 'canvas' });
  const first = recorder.stopRecording();
  assert.equal(recorder.stopRecording(), first);
  let settled = false;
  first.then(() => { settled = true; });
  await started;
  assert.equal(settled, false);
  release_save();
  await first;
  assert.equal(stops, 1);
  assert.equal(saves, 1);
  assert.equal(writes, 1);
  assert.equal(cleanup_callbacks.length, 0);
}, { tags: ['unit', 'device'] });

exports.MODULE_TESTS = tests;
