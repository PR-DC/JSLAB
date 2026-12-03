/**
 * @file Reusable UI playback timing regression tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_UI_ANIMATION } = require('../ui');
const tests = new PRDC_JSLAB_TESTS();

tests.add('UI playback follows timestamps and catches up after delayed rendering', function(assert) {
  const time = [5, 5.01, 5.01, 5.08, 5.5, 6];
  assert.deepEqual(PRDC_JSLAB_UI_ANIMATION.frameAt(time, 5, 10, false), { index: 2, finished: false });
  assert.deepEqual(PRDC_JSLAB_UI_ANIMATION.frameAt(time, 5, 520, false), { index: 4, finished: false });
  assert.deepEqual(PRDC_JSLAB_UI_ANIMATION.frameAt(time, 5, 1500, false), { index: 5, finished: true });
}, { tags: ['unit', 'simulate', 'playback'] });

tests.add('UI playback loops by duration and resumes from the selected timestamp', function(assert) {
  const time = [5, 5.25, 5.5, 5.75, 6];
  assert.deepEqual(PRDC_JSLAB_UI_ANIMATION.frameAt(time, 5, 2250, true), { index: 1, finished: false });
  assert.deepEqual(PRDC_JSLAB_UI_ANIMATION.frameAt(time, 5.5, 250, false), { index: 3, finished: false });
  assert.deepEqual(PRDC_JSLAB_UI_ANIMATION.frameAt([5, 5], 5, 40, true), { index: 1, finished: true });
}, { tags: ['unit', 'simulate', 'playback'] });

tests.add('UI loads in an Electron window with module but without an exports global', function(assert) {
  const fs = require('fs'), path = require('path'), vm = require('node:vm');
  var context = { module: { exports: {} }, document: { querySelector: () => null } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../ui.js'), 'utf8'), context);
  assert.equal(typeof context.ui.animation, 'function');
  assert.equal(typeof context.module.exports.PRDC_JSLAB_UI_ANIMATION, 'function');
  assert.equal(context.exports, undefined);
}, { tags: ['unit', 'ui', 'electron'] });

tests.add('UI playback observes an error handler thenable once', async function(assert) {
  const reports = [];
  const failure = Error('Playback error handler failed');
  let reads = 0, pauses = 0;
  const animation = {
    _render_epoch: 0,
    pause: () => { pauses++; },
    _view: { console: { error: error => reports.push(error) } },
    _options: { onError: () => ({
      get then() {
        if(++reads > 1) throw Error('then read twice');
        return (_resolve, reject) => reject(failure);
      }
    }) }
  };
  PRDC_JSLAB_UI_ANIMATION.prototype._error.call(animation, Error('Render failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(pauses, 1);
  assert.equal(reads, 1);
  assert.deepEqual(reports, [failure]);
}, { tags: ['unit', 'simulate', 'playback'] });

tests.add('UI playback waits for one frame thenable and renders only the latest queued frame', async function(assert) {
  const frames = [], failures = [];
  let reads = 0, finish;
  const animation = Object.create(PRDC_JSLAB_UI_ANIMATION.prototype);
  Object.assign(animation, {
    _render_epoch: 0,
    _pending_index: null,
    _slider: {},
    _label: {},
    _time: [0, 1, 2],
    _error: error => failures.push(error),
    _options: { onFrame(index) {
      frames.push(index);
      if(index === 0) return {
        get then() {
          if(++reads > 1) throw Error('then read twice');
          return resolve => { finish = resolve; };
        }
      };
    } }
  });
  animation._render(0);
  animation._render(1);
  animation._render(2);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1);
  assert.deepEqual(frames, [0]);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(frames, [0, 2]);
  assert.deepEqual(failures, []);
}, { tags: ['unit', 'simulate', 'playback'] });

tests.add('an interrupted frame queued behind an async draw does not reject outside playback', async function(assert) {
  const frames = [], unhandled = [];
  const interrupted = Object.assign(Error('Workspace cleared'), { name: 'JslabInterrupted' });
  let finish;
  const animation = Object.create(PRDC_JSLAB_UI_ANIMATION.prototype);
  Object.assign(animation, {
    _render_epoch: 0,
    _pending_index: null,
    _slider: {},
    _label: {},
    _time: [0, 1, 2],
    _options: { onFrame(index) {
      frames.push(index);
      if(index === 0) return new Promise(resolve => { finish = resolve; });
      if(index === 1) throw interrupted;
    } }
  });
  const observe = error => unhandled.push(error);
  process.on('unhandledRejection', observe);
  try {
    animation._render(0);
    animation._render(1);
    finish();
    await new Promise(setImmediate);
    animation._render(2);
    assert.deepEqual(frames, [0, 1, 2]);
    assert.deepEqual(unhandled, []);
  } finally {
    process.removeListener('unhandledRejection', observe);
  }
}, { tags: ['unit', 'simulate', 'playback'] });

exports.MODULE_TESTS = tests;
