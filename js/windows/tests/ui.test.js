/**
 * @file Reusable UI playback timing regression tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { addFigureScriptTest } = require('../../../tester/fixtures/plot-renderer');
const tests = new PRDC_JSLAB_TESTS();

/**
 * Runs a playback scenario against real controls in a figure window.
 * @param {string} name Scenario name.
 * @param {Function} scenario Renderer assertions.
 * @param {Object} [options] Optional capability requirements.
 */
function addPlaybackTest(name, scenario, options = {}) {
  addFigureScriptTest(tests, name, scenario, { tags: ['gui', 'ui', 'playback', 'runtime-ui-playback'], ...options });
}

addPlaybackTest('UI playback follows timestamps and catches up after delayed rendering', function(assert) {
  let now = 0;
  const frames = [];
  const animation = window.ui.animation({
    time: [5, 5.01, 5.01, 5.08, 5.5, 6],
    clock: { now: () => now }, interval_ms: 10000,
    onFrame(index) { frames.push(index); }
  });
  const slider = animation.element.querySelector('.ui-animation-slider');
  try {
    animation.element.querySelector('.ui-animation-play').click();
    assert.equal(animation.playing, true);
    now = 10;
    animation._tick();
    assert.equal(slider.value, '2');
    now = 520;
    animation._tick();
    assert.equal(slider.value, '4');
    now = 1500;
    animation._tick();
    assert.equal(slider.value, '5');
    assert.equal(animation.playing, false);
    assert.deepEqual(frames, [0, 2, 4, 5]);
  } finally {
    animation.dispose();
  }
});

addPlaybackTest('UI playback loops by duration and resumes from the selected timestamp', function(assert) {
  let now = 0;
  const clock = { now: () => now };
  const animation = window.ui.animation({ time: [5, 5.25, 5.5, 5.75, 6], loop: true, clock, interval_ms: 10000 });
  const degenerate = window.ui.animation({ time: [5, 5], loop: true, clock, interval_ms: 10000 });
  try {
    const play = animation.element.querySelector('.ui-animation-play');
    const slider = animation.element.querySelector('.ui-animation-slider');
    play.click();
    now = 2250;
    animation._tick();
    assert.equal(slider.value, '1');
    assert.equal(animation.playing, true);
    play.click();
    animation.setLoop(false);
    slider.value = '2';
    slider.dispatchEvent(new Event('input'));
    play.click();
    now += 250;
    animation._tick();
    assert.equal(slider.value, '3');
    assert.equal(animation.playing, true);

    degenerate.element.querySelector('.ui-animation-play').click();
    now += 40;
    degenerate._tick();
    assert.equal(degenerate.index, 1);
    assert.equal(degenerate.playing, false);
  } finally {
    animation.dispose();
    degenerate.dispose();
  }
});

addPlaybackTest('the UI script exposes its window controls and CommonJS exports in Electron', function(assert) {
  assert.equal(typeof window.ui.animation, 'function');
  assert.equal(typeof window.module.exports.PRDC_JSLAB_UI_ANIMATION, 'function');
  assert.equal(typeof window.exports, 'undefined');
}, { gui_requires: ['native-window-commonjs'] });

addPlaybackTest('UI playback observes an error handler thenable once', async function(assert) {
  const reports = [];
  const failure = Error('Playback error handler failed');
  let reads = 0, handled = 0;
  const logger = console.error;
  console.error = function(error, ...args) {
    reports.push(error);
    return logger.call(this, error, ...args);
  };
  const animation = window.ui.animation({
    time: [0, 1], interval_ms: 10000,
    onFrame(index) { if(index === 1) throw Error('Playback frame failed'); },
    onError(error) {
      assert.equal(error.message, 'Playback frame failed');
      handled++;
      return {
        get then() {
          if(++reads > 1) throw Error('then read twice');
          return (_resolve, reject) => reject(failure);
        }
      };
    }
  });
  try {
    animation.element.querySelector('.ui-animation-play').click();
    const slider = animation.element.querySelector('.ui-animation-slider');
    slider.value = '1';
    slider.dispatchEvent(new Event('input'));
    await assert.waitFor(() => reports.length > 0, 'The live error handler reports its failed delivery');
    assert.equal(animation.playing, false);
    assert.equal(reads, 1);
    assert.equal(handled, 1);
    assert.deepEqual(reports, [failure]);
  } finally {
    animation.dispose();
    console.error = logger;
  }
});

addPlaybackTest('UI playback waits for one frame thenable and renders only the latest queued frame', async function(assert) {
  const frames = [], failures = [];
  let reads = 0, release;
  const animation = window.ui.animation({
    time: [0, 1, 2],
    onError: error => failures.push(error),
    onFrame(index) {
      frames.push(index);
      if(index === 0) return {
        get then() {
          if(++reads > 1) throw Error('then read twice');
          return resolve => { release = resolve; };
        }
      };
    }
  });
  try {
    const slider = animation.element.querySelector('.ui-animation-slider');
    for(const index of [1, 2]) {
      slider.value = String(index);
      slider.dispatchEvent(new Event('input'));
    }
    await assert.waitFor(() => release, 'The in-flight frame exposes its completion');
    assert.equal(reads, 1);
    assert.deepEqual(frames, [0]);
    assert.equal(slider.value, '2');
    release();
    await assert.waitFor(() => frames.length === 2, 'The real controller draws the latest queued frame');
    assert.deepEqual(frames, [0, 2]);
    assert.deepEqual(failures, []);
  } finally {
    release?.();
    animation.dispose();
  }
});

addPlaybackTest('an interrupted frame queued behind an async draw does not reject outside playback', async function(assert) {
  const frames = [], unhandled = [];
  const interrupted = Object.assign(Error('Workspace cleared'), { name: 'JslabInterrupted' });
  let release;
  const onRejection = event => unhandled.push(event.reason);
  window.addEventListener('unhandledrejection', onRejection);
  const animation = window.ui.animation({
    time: [0, 1, 2],
    onFrame(index) {
      frames.push(index);
      if(index === 0) return new Promise(resolve => { release = resolve; });
      if(index === 1) throw interrupted;
    }
  });
  try {
    const slider = animation.element.querySelector('.ui-animation-slider');
    slider.value = '1';
    slider.dispatchEvent(new Event('input'));
    release();
    await assert.waitFor(() => frames.length === 2, 'The interrupted frame reaches the real renderer');
    slider.value = '2';
    slider.dispatchEvent(new Event('input'));
    await new Promise(requestAnimationFrame);
    assert.deepEqual(frames, [0, 1, 2]);
    assert.deepEqual(unhandled, []);
  } finally {
    release();
    animation.dispose();
    window.removeEventListener('unhandledrejection', onRejection);
  }
});

exports.MODULE_TESTS = tests;
