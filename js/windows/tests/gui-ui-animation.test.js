/**
 * @file Reusable animation UI interaction and asynchronous rendering tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const path = require('path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { guiTest } = require('../../dev/component-test-utils');
const { root } = require('../../dev/gui-test-fixture');
var tests = new PRDC_JSLAB_TESTS();
if(!globalThis.__JSLAB_GUI_COMPONENT__) {
  exports.MODULE_TESTS = tests;
  return;
}

guiTest(tests, 'blank', 'Reusable animation controls follow time, seek, change speed, loop and dispose', [], function(assert, fixture) {
  var { PRDC_JSLAB_UI } = fixture.load(path.join(root, 'js/windows/ui.js'));
  var ui = new PRDC_JSLAB_UI(fixture.document);
  var now = 0, running = false, tick, frames = [];
  var timer = { start: () => { running = true; return true; }, stop: () => { running = false; }, isRunning: () => running };
  var controls = ui.animation({ time: [5, 5.1, 5.4, 6], clock: { now: () => now },
    createTimer: callback => { tick = callback; return timer; },
    onFrame: (index, time) => frames.push([index, time]), language: { currentString: id => String(id) } });
  assert.equal(controls.index, 0);
  controls.play();
  now = 520;
  tick();
  assert.equal(controls.index, 2);
  controls.setSpeed(2);
  now = 820;
  tick();
  assert.equal(controls.index, 3);
  assert.equal(controls.playing, false);
  controls.setLoop(true).play();
  assert.equal(controls.index, 0);
  now = 2070;
  tick();
  assert.equal(controls.index, 2);
  controls.pause().seek(1).setSpeed(3);
  assert.equal(controls.index, 1);
  assert.equal(controls.speed, 3);
  assert.equal(controls.playing, false);
  var slider = fixture.query('.ui-animation-slider');
  slider.value = '2';
  slider.dispatchEvent(new fixture.window.Event('input'));
  assert.equal(controls.index, 2);
  var speed = fixture.query('.ui-animation-speed');
  speed.value = '0.5';
  speed.dispatchEvent(new fixture.window.Event('change'));
  assert.equal(controls.speed, .5);
  fixture.query('.ui-animation-play').click();
  assert.equal(controls.playing, true);
  fixture.query('.ui-animation-play').click();
  assert.equal(controls.playing, false);
  assert.ok(frames.length >= 5);
  controls.dispose();
  assert.equal(fixture.document.querySelector('.ui-animation'), null);
  controls.play();
  assert.equal(controls.playing, false);
});

guiTest(tests, 'blank', 'Window animation timers ignore ticks from a paused or restarted run', [], function(assert, fixture) {
  const { PRDC_JSLAB_UI } = fixture.load(path.join(root, 'js/windows/ui.js'));
  const ui = new PRDC_JSLAB_UI(fixture.document);
  const callbacks = [], cleared = [], frames = [];
  const { window } = fixture;
  const { setInterval, clearInterval } = window;
  let now = 0, controls;
  window.setInterval = callback => callbacks.push(callback) - 1;
  window.clearInterval = id => cleared.push(id);
  try {
    controls = ui.animation({ time: [0, 1, 2, 3], clock: { now: () => now }, onFrame: index => frames.push(index) });
    controls.play().pause();
    now = 1100;
    callbacks[0]();
    assert.deepEqual(frames, [0]);
    controls.play();
    now = 2200;
    callbacks[0]();
    assert.equal(controls.playing, true);
    assert.deepEqual(frames, [0]);
    callbacks[1]();
    assert.deepEqual(frames, [0, 1]);
    controls.dispose();
    assert.deepEqual(cleared, [0, 1]);
  } finally {
    controls?.dispose();
    window.setInterval = setInterval;
    window.clearInterval = clearInterval;
  }
});

guiTest(tests, 'blank', 'Playback clamps overflowing intervals on both timer paths', [], function(assert, fixture) {
  const { PRDC_JSLAB_UI } = fixture.load(path.join(root, 'js/windows/ui.js'));
  const ui = new PRDC_JSLAB_UI(fixture.document);
  const { window } = fixture;
  const { setInterval, clearInterval } = window;
  const delays = [];
  const options = { time: [0, 1], interval_ms: 0x80000000, play: true };
  window.setInterval = (_callback, delay) => { delays.push(delay); return 1; };
  window.clearInterval = () => {};
  try {
    ui.animation(options).dispose();
    ui.animation({ ...options, interval_ms: Infinity, createTimer: (_callback, delay) => {
      delays.push(delay);
      return { start: () => true, stop() {}, isRunning: () => false };
    } }).dispose();
  } finally {
    window.setInterval = setInterval;
    window.clearInterval = clearInterval;
  }
  assert.deepEqual(delays, [0x7fffffff, 0x7fffffff]);
});

guiTest(tests, 'blank', 'Animation callbacks serialize asynchronous frames and keep the latest seek', [], async function(assert, fixture) {
  var { PRDC_JSLAB_UI } = fixture.load(path.join(root, 'js/windows/ui.js'));
  var ui = new PRDC_JSLAB_UI(fixture.document);
  var release, frames = [];
  var controls = ui.animation({ time: [0, 1, 2, 3], onFrame: index => {
    frames.push(index);
    if(index === 0) {
      return new Promise(resolve => { release = resolve; });
    }
  } });
  controls.seek(1);
  controls.seek(3);
  assert.deepEqual(frames, [0]);
  release();
  await fixture.waitFor(() => frames.length == 2, 'latest queued frame');
  assert.deepEqual(frames, [0, 3]);
  controls.dispose();
  assert.throws(() => ui.animation({ time: [1, 0] }));
  assert.throws(() => ui.animation({ time: [0, 1], speed: 0 }));
  assert.equal(fixture.document.querySelector('.ui-animation'), null);
});

guiTest(tests, 'blank', 'Reentrant seeks keep only the latest frame while the invoking frame is active', [], async function(assert, fixture) {
  const { PRDC_JSLAB_UI } = fixture.load(path.join(root, 'js/windows/ui.js'));
  const ui = new PRDC_JSLAB_UI(fixture.document);
  const frames = [];
  let finish;
  const first = new Promise(resolve => { finish = resolve; });
  const controls = ui.animation({ time: [0, 1, 2], onFrame(index, _time, owner) {
    frames.push(index);
    if(index === 0) {
      owner.seek(1).seek(2);
      return first;
    }
  } });
  try {
    assert.deepEqual(frames, [0]);
    assert.equal(controls.index, 2);
    finish();
    await fixture.waitFor(() => frames.length === 2, 'latest reentrant frame');
    assert.deepEqual(frames, [0, 2]);
  } finally {
    controls.dispose();
  }
});

guiTest(tests, 'blank', 'An animation frame that disposes itself cannot report a late error', [], async function(assert, fixture) {
  const { PRDC_JSLAB_UI } = fixture.load(path.join(root, 'js/windows/ui.js'));
  const ui = new PRDC_JSLAB_UI(fixture.document);
  const errors = [];
  const controls = ui.animation({ time: [0, 1], onError: error => errors.push(error), onFrame(_index, _time, owner) {
    owner.dispose();
    return Promise.reject(Error('Frame completed after disposal'));
  } });
  await new Promise(resolve => fixture.window.setTimeout(resolve, 0));
  assert.deepEqual(errors, []);
  assert.equal(controls.playing, false);
  assert.equal(fixture.document.querySelector('.ui-animation'), null);
});

guiTest(tests, 'blank', 'Disposing animation retires queued playback and late frame errors', [], async function(assert, fixture) {
  const { PRDC_JSLAB_UI } = fixture.load(path.join(root, 'js/windows/ui.js'));
  const ui = new PRDC_JSLAB_UI(fixture.document);
  const frames = [], errors = [];
  let rejectFrame, tick, now = 0;
  const timer = { start() {}, stop() {}, isRunning: () => false };
  const controls = ui.animation({
    time: [0, 1, 2], clock: { now: () => now },
    createTimer: callback => { tick = callback; return timer; },
    onFrame: index => {
      frames.push(index);
      return new Promise((_resolve, reject) => { rejectFrame = reject; });
    },
    onError: error => errors.push(String(error))
  });
  controls.seek(1);
  controls.dispose();
  controls.setSpeed(2);
  now = 2000;
  tick();
  rejectFrame(Error('renderer closed during frame'));
  await new Promise(resolve => fixture.window.setTimeout(resolve, 0));
  assert.deepEqual(frames, [0]);
  assert.deepEqual(errors, []);
  assert.equal(controls.index, 1);
  assert.equal(controls.speed, 1);
});

guiTest(tests, 'blank', 'A failed animation time formatter pauses playback and reports the failure', [], function(assert, fixture) {
  const { PRDC_JSLAB_UI } = fixture.load(path.join(root, 'js/windows/ui.js'));
  const ui = new PRDC_JSLAB_UI(fixture.document);
  const errors = [], frames = [];
  const controls = ui.animation({ time: [0, 1], play: true,
    formatTime(time) {
      if(time === 1) throw Error('Time label failed');
      return String(time);
    },
    onFrame: index => frames.push(index), onError: error => errors.push(error.message)
  });
  try {
    controls.seek(1);
    assert.equal(controls.playing, false);
    assert.deepEqual(errors, ['Time label failed']);
    assert.deepEqual(frames, [0]);
    controls.seek(0);
    assert.deepEqual(frames, [0, 0]);
  } finally {
    controls.dispose();
  }
});

guiTest(tests, 'blank', 'An animation error handler rejection is observed without reporting it recursively', [], async function(assert, fixture) {
  const { PRDC_JSLAB_UI } = fixture.load(path.join(root, 'js/windows/ui.js'));
  const ui = new PRDC_JSLAB_UI(fixture.document);
  const console = fixture.window.console;
  const original_error = console.error;
  const failures = [], reports = [];
  const rejected = Promise.reject(Error('Error handler failed'));
  rejected.catch(() => {});
  let controls;
  console.error = error => failures.push(error.message);
  try {
    controls = ui.animation({ time: [0, 1], play: true,
      onFrame(index) { if(index) return Promise.reject(Error('Frame failed')); },
      onError(error) { reports.push(error.message); return rejected; }
    });
    controls.seek(1);
    await new Promise(resolve => fixture.window.setTimeout(resolve, 0));
    assert.equal(controls.playing, false);
    assert.deepEqual(reports, ['Frame failed']);
    assert.deepEqual(failures, ['Error handler failed']);
  } finally {
    controls?.dispose();
    console.error = original_error;
  }
});

guiTest(tests, 'blank', 'An interrupted frame leaves playback available for the shutdown callback', [], function(assert, fixture) {
  const { PRDC_JSLAB_UI } = fixture.load(path.join(root, 'js/windows/ui.js'));
  const ui = new PRDC_JSLAB_UI(fixture.document);
  const errors = [];
  let cleanup, running = false;
  const timer = {
    start() { running = true; },
    stop() { running = false; },
    isRunning: () => running
  };
  const controls = ui.animation({
    time: [0, 1], play: true, onError: error => errors.push(error),
    createTimer(_tick, _delay, onCleanup) {
      cleanup = onCleanup;
      return timer;
    },
    onFrame(index) {
      if(index === 1) throw Object.assign(Error('Execution interrupted.'), { name: 'JslabInterrupted' });
    }
  });
  assert.throws(() => controls.seek(1), /Execution interrupted/);
  assert.equal(controls.playing, true);
  timer.stop();
  cleanup();
  assert.equal(controls.playing, false);
  assert.equal(fixture.query('.ui-animation-play').textContent, '\u25b6');
  assert.deepEqual(errors, []);
  controls.dispose();
});

exports.MODULE_TESTS = tests;
