/**
 * @file Browser media reader lifecycle tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_WEB_MEDIA } = require('../media');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();

tests.add('browser waveform rendering signals an ended stream without reading the analyser', function(assert) {
  const media = new PRDC_JSLAB_WEB_MEDIA();
  const analyser = { getByteTimeDomainData() { assert.fail('Read audio after the stream ended'); } };
  assert.equal(media.drawWaveform(analyser, {}, 100, 50, { active: false }), false);
});

tests.add('closing a browser video reader settles startup before playback finishes', async function(assert) {
  const globals = { document: globalThis.document, MediaStream: globalThis.MediaStream };
  let finish_playback;
  const video = { play: () => new Promise(resolve => { finish_playback = resolve; }) };
  globalThis.document = { createElement: () => video };
  globalThis.MediaStream = Array;
  const media = new PRDC_JSLAB_WEB_MEDIA();
  let stops = 0;
  const track = { stop() { stops++; } };
  try {
    const opened = media.openVideoReader(track);
    await Promise.resolve();
    assert.equal(typeof opened.id, 'number');
    assert.equal(typeof finish_playback, 'function');
    media.closeVideoReader(opened.id);
    assert.equal(await opened.ready, false);
    assert.equal(media.readers.size, 0);
    assert.equal(stops, 1);
    assert.equal(video.srcObject, null);
    finish_playback();
    await Promise.resolve();
    assert.deepEqual(media.readVideoFrame(opened.id), { done: true });
    video.play = async () => { throw Error('playback failed'); };
    const failed = media.openVideoReader(track);
    await assert.rejects(failed.ready, /playback failed/);
    assert.equal(media.readers.size, 0);
    assert.equal(stops, 2);
  } finally {
    media.dispose();
    finish_playback?.();
    for(const [key, value] of Object.entries(globals)) {
      if(value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
}, { tags: ['unit', 'web', 'media'] });

tests.add('overlapping video reads preserve the original wait and closing settles it', async function(assert) {
  const media = new PRDC_JSLAB_WEB_MEDIA();
  let stopped = 0;
  const reader = {
    video: { srcObject: {} },
    track: {
      readyState: 'live',
      getSettings: () => ({ frameRate: 1 }),
      stop() { stopped++; }
    }
  };
  media.readers.set(1, reader);
  const first = media.readVideoFrame(1);
  try {
    await assert.rejects(media.readVideoFrame(1), /already pending/);
  } finally {
    media.closeVideoReader(1);
  }
  assert.deepEqual(await first, { done: true });
  assert.deepEqual(media.readVideoFrame(1), { done: true });
  assert.equal(stopped, 1);
  assert.equal(media.readers.size, 0);
  assert.equal(reader.video.srcObject, null);
}, { tags: ['unit', 'web', 'media'] });

tests.add('closing a browser video reader settles its read even if listener removal fails', async function(assert) {
  const media = new PRDC_JSLAB_WEB_MEDIA();
  let stops = 0;
  const reader = {
    video: { srcObject: {} },
    track: {
      readyState: 'live',
      getSettings: () => ({ frameRate: 1 }),
      removeEventListener() { throw Error('Object has been destroyed'); },
      stop() { stops++; }
    }
  };
  media.readers.set(1, reader);
  const pending = media.readVideoFrame(1);
  try {
    assert.throws(() => media.closeVideoReader(1), /Object has been destroyed/);
    const nextTurn = require('node:timers/promises').setImmediate;
    assert.deepEqual(await Promise.race([pending, nextTurn('pending')]), { done: true });
    assert.equal(reader.video.srcObject, null);
    assert.equal(stops, 1);
    assert.equal(media.readers.size, 0);
  } finally {
    clearTimeout(reader.timer);
  }
}, { tags: ['unit', 'web', 'media'] });

tests.add('browser frame pacing counts conversion time toward the camera period', async function(assert) {
  const delays = [];
  let now = 0, tick, finish;
  const original_clock = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  const original_timer = globalThis.setTimeout;
  const original_clear_timer = globalThis.clearTimeout;
  const original_bitmap = globalThis.createImageBitmap;
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => now } });
  globalThis.setTimeout = (callback, delay) => { delays.push(delay); tick = callback; return 1; };
  globalThis.clearTimeout = () => {};
  globalThis.createImageBitmap = () => new Promise(resolve => { finish = resolve; });
  const media = new PRDC_JSLAB_WEB_MEDIA();
  media.readers.set(1, {
    video: { srcObject: {} },
    track: { readyState: 'live', getSettings: () => ({ frameRate: 10 }), stop() {} }
  });
  const frame = { close() {} };
  try {
    const first = media.readVideoFrame(1);
    now = 100;
    void tick();
    now = 170;
    finish(frame);
    assert.equal((await first).value, frame);

    const second = media.readVideoFrame(1);
    now = 200;
    void tick();
    now = 350;
    finish(frame);
    assert.equal((await second).value, frame);

    const third = media.readVideoFrame(1);
    media.closeVideoReader(1);
    assert.deepEqual(await third, { done: true });
    assert.deepEqual(delays, [100, 30, 0]);
  } finally {
    media.dispose();
    if(original_clock) Object.defineProperty(globalThis, 'performance', original_clock);
    else delete globalThis.performance;
    globalThis.setTimeout = original_timer;
    globalThis.clearTimeout = original_clear_timer;
    if(original_bitmap === undefined) delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap = original_bitmap;
  }
}, { tags: ['unit', 'web', 'media'] });

tests.add('an ended browser camera releases its pending read and discards a late bitmap', async function(assert) {
  const globals = { document: globalThis.document, MediaStream: globalThis.MediaStream,
    createImageBitmap: globalThis.createImageBitmap };
  const video = { play: async () => {} };
  let start_bitmap, finish_bitmap, closed = 0;
  const started = new Promise(resolve => { start_bitmap = resolve; });
  globalThis.document = { createElement: () => video };
  globalThis.MediaStream = Array;
  globalThis.createImageBitmap = () => new Promise(resolve => { finish_bitmap = resolve; start_bitmap(); });
  const track = Object.assign(new EventTarget(), { readyState: 'live', getSettings: () => ({ frameRate: 1000 }),
    stop: () => assert.fail('Already ended track was stopped again') });
  const media = new PRDC_JSLAB_WEB_MEDIA();
  try {
    const { id, ready } = media.openVideoReader(track);
    assert.equal(await ready, true);
    const pending = media.readVideoFrame(id);
    await started;
    track.readyState = 'ended';
    track.dispatchEvent(new Event('ended'));
    const retired = await Promise.race([pending, new Promise(setImmediate)]);
    finish_bitmap({ close: () => { closed++; } });
    await pending;
    assert.deepEqual(retired, { done: true });
    assert.equal(closed, 1);
    assert.equal(media.readers.size, 0);
    assert.equal(video.srcObject, null);
  } finally {
    media.dispose();
    for(const [key, value] of Object.entries(globals)) {
      if(value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
}, { tags: ['unit', 'web', 'media'] });

tests.add('browser recorder stop settles after failed startup, recorder error and discard', async function(assert) {
  const original = globalThis.MediaRecorder;
  globalThis.MediaRecorder =

    /**
     * Models the native recorder events used by the browser media adapter.
     */
    class extends EventTarget {
    state = 'inactive';

    /**
     * Starts the simulated recording and makes it active.
     * @returns {void}
     */
    start() {
      if(this.fail_start) throw new Error('start failed');
      this.state = 'recording';
    }

    /**
     * Emits the simulated data and stop events.
     * @returns {void}
     */
    stop() { this.state = 'inactive'; }
  };
  const media = new PRDC_JSLAB_WEB_MEDIA();
  try {
    const stopped_tracks = [];
    const stream = { getTracks: () => [
      { stop: () => stopped_tracks.push('video') },
      { stop: () => stopped_tracks.push('audio') }
    ] };
    const recorder = media.createRecorder(stream, {});
    const id = recorder.jslab_recording_id;
    recorder.fail_start = true;
    assert.throws(() => media.startRecorder(id, 1000), /start failed/);
    assert.equal(await media.stopRecorder(id), false);
    recorder.fail_start = false;
    assert.equal(media.startRecorder(id, 1000), true);
    const chunk = new Event('dataavailable');
    chunk.data = new Blob(['recorded']);
    recorder.dispatchEvent(chunk);
    assert.equal(media.recordings.get(id).chunks.length, 1);
    const stopping = assert.rejects(media.stopRecorder(id), /recorder failed/);
    const event = new Event('error');
    event.error = new Error('recorder failed');
    recorder.dispatchEvent(event);
    await stopping;
    assert.deepEqual(stopped_tracks, ['video', 'audio']);
    recorder.dispatchEvent(chunk);
    assert.equal(media.recordings.get(id).chunks.length, 0);
    await assert.rejects(media.stopRecorder(id), /recorder failed/);
    media.discardRecording(id);

    const pending = media.createRecorder({}, {}).jslab_recording_id;
    media.startRecorder(pending, 1000);
    const stop = media.stopRecorder(pending);
    media.discardRecording(pending);
    assert.equal(await stop, false);
    assert.equal(media.recordings.size, 0);
  } finally {
    media.dispose();
    if(original === undefined) delete globalThis.MediaRecorder;
    else globalThis.MediaRecorder = original;
  }
}, { tags: ['unit', 'web', 'media'] });

tests.add('browser media shutdown attempts every release after individual failures', function(assert) {
  const media = new PRDC_JSLAB_WEB_MEDIA();
  const releases = [];
  const fail = name => {
    releases.push(name);
    throw Error(name);
  };
  media.readers.set(1, { video: {}, finish_open: () => releases.push('pending playback'),
    track: { stop: () => fail('reader stop failed') } });
  media.readers.set(2, { video: {}, resolve: () => releases.push('pending read'),
    track: { stop: () => releases.push('second reader') } });
  media.recordings.set(1, { finish: () => releases.push('pending recording'), events: new AbortController(),
    chunks: [1], recorder: { state: 'recording', stop: () => fail('recorder stop failed') } });
  media.streams.add({ getTracks() {
    return [{ stop: () => fail('stream track failed') }, { stop: () => releases.push('second track') }];
  } });
  media.contexts.add({ close: () => fail('context close failed') });
  media.contexts.add({ close() { releases.push('second context'); return Promise.resolve(); } });
  let failure;
  try {
    media.dispose();
  } catch(error) {
    failure = error;
  }
  assert.ok(failure instanceof AggregateError);
  assert.deepEqual(failure.errors.map(error => error.message),
    ['reader stop failed', 'recorder stop failed', 'stream track failed', 'context close failed']);
  assert.deepEqual(releases, ['pending playback', 'reader stop failed', 'pending read', 'second reader',
    'pending recording', 'recorder stop failed', 'stream track failed', 'second track', 'context close failed', 'second context']);
  assert.deepEqual([media.readers.size, media.recordings.size, media.streams.size, media.contexts.size], [0, 0, 0, 0]);
  media.dispose();
}, { tags: ['unit', 'web', 'media'] });

exports.MODULE_TESTS = tests;
