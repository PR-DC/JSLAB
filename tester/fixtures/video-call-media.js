/**
 * @file Controlled delivery of Chromium media tracks to GUI media scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/**
 * Limits media discovery and delivery to an isolated test renderer.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers cleanup.
 * @param {boolean} [device] Whether to drive device capture frames and accept track options.
 * @returns {Promise<string>} Channel for controlling media delivery.
 */
async function installVideoCallMedia(app, restore, device = false) {
  const renderer = globalThis.gui_desktop?.sandbox || app.main;
  const key = 'jslab-test-video-media-' + randomUUID();
  restore(async () => {
    try {
      if(device) await PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
        'globalThis[' + JSON.stringify(key + '-workspace') + ']?.();', key + '-restored');
    } finally {
      await renderer.evaluate(key => globalThis[key]?.(), key);
    }
  });
  await renderer.evaluate((key, device) => {
    const host_navigator = globalThis.navigator || Object.getOwnPropertyDescriptor(jsl.inter.env, 'navigator').value;
    const Stream = globalThis.MediaStream || jsl.inter.MediaStream;
    const Audio = globalThis.AudioContext || globalThis.jsl?.inter.AudioContext;
    const NativePromise = globalThis.jsl?._Promise || globalThis.Promise;
    const original = Object.getOwnPropertyDescriptor(host_navigator, 'mediaDevices');
    const original_devices = host_navigator.mediaDevices;
    const channel = new BroadcastChannel(key);
    const setTimer = globalThis.jsl?._setInterval || globalThis.setInterval.bind(globalThis);
    const clearTimer = globalThis.jsl?._clearInterval || globalThis.clearInterval.bind(globalThis);
    let release, release_playback, release_frame, release_recording, held_frame, held_since, audio, timer;
    let frame = 0;
    let waveform_reads = 0;
    let recorder_starts = 0;
    let recorder_start_fault = false;
    let recorder_stop_fault = false;
    let recorder_faults = 0;
    let playback_requests = 0;
    let recording_replies = 0;
    const frame_delays = [];
    const tracks = [];
    const canvases = [];
    const analysers = new Set();
    const restore_methods = [];
    if(device) {
      const Recorder = globalThis.MediaRecorder || globalThis.jsl?.inter.MediaRecorder;
      const startRecorder = Recorder.prototype.start;
      Recorder.prototype.start = function(...args) {
        recorder_starts++;
        if(recorder_start_fault) {
          recorder_start_fault = false;
          throw new DOMException('JSLAB test native recorder startup failed', 'InvalidStateError');
        }
        return Reflect.apply(startRecorder, this, args);
      };
      restore_methods.push(() => { Recorder.prototype.start = startRecorder; });
      const stopRecorder = Recorder.prototype.stop;
      Recorder.prototype.stop = function(...args) {
        const result = Reflect.apply(stopRecorder, this, args);
        if(recorder_stop_fault) {
          recorder_stop_fault = false;
          recorder_faults++;
          const error = new DOMException('JSLAB test browser recorder failed while stopping', 'OperationError');
          this.dispatchEvent(new ErrorEvent('error', { error, message: error.message }));
        }
        return result;
      };
      restore_methods.push(() => { Recorder.prototype.stop = stopRecorder; });
      const makeAnalyser = Audio.prototype.createAnalyser;
      Audio.prototype.createAnalyser = function(...args) {
        const analyser = Reflect.apply(makeAnalyser, this, args);
        analysers.add(this);
        const sample = analyser.getByteTimeDomainData;
        analyser.getByteTimeDomainData = function(...args) {
          waveform_reads++;
          return Reflect.apply(sample, this, args);
        };
        return analyser;
      };
      restore_methods.push(() => { Audio.prototype.createAnalyser = makeAnalyser; });
    }
    const failOnceAfterRelease = (target, method, boundary) => {
      const descriptor = Object.getOwnPropertyDescriptor(target, method);
      const operation = target[method];
      const restore = () => descriptor ? Object.defineProperty(target, method, descriptor) : delete target[method];
      restore_methods.push(restore);
      Object.defineProperty(target, method, { configurable: true, writable: true, value: function(...args) {
        restore();
        operation.apply(this, args);
        channel.postMessage({ type: 'fault', boundary });
        throw Error('Video test ' + boundary + ' release failed');
      } });
    };
    globalThis[key] = async () => {
      release?.('reject');
      release_playback?.();
      release_frame?.();
      release_recording?.();
      if(timer !== undefined) clearTimer(timer);
      while(restore_methods.length) restore_methods.pop()();
      for(const track of tracks) track.stop();
      canvases.length = 0;
      for(const context of analysers) if(context.state !== 'closed') await context.close();
      if(audio && audio.state !== 'closed') await audio.close();
      if(original) Object.defineProperty(host_navigator, 'mediaDevices', original);
      else delete host_navigator.mediaDevices;
      channel.close();
      delete globalThis[key];
    };
    channel.onmessage = ({ data }) => {
      if(data === 'states' || data?.type === 'states') channel.postMessage({ type: 'states', id: data?.id,
        states: tracks.map(track => track.readyState),
        readers: globalThis.jslab_web?.worker_debugger?.media?.readers.size,
        recordings: globalThis.jslab_web?.worker_debugger?.media?.recordings.size, recording_replies,
        analysers: [...analysers].map(context => context.state), waveform_reads, recorder_starts, recorder_faults, playback_requests,
        held_frame_width: held_frame?.displayWidth ?? held_frame?.width,
        held_frame_ms: held_since === undefined ? undefined : performance.now() - held_since, frame_delays });
      else if(device && data?.type === 'finish-playback') release_playback?.(data.fail);
      else if(device && data === 'finish-frame') release_frame?.();
      else if(device && data === 'finish-recording-reply') release_recording?.();
      else if(device && data === 'disconnect') {
        for(const track of tracks.filter(track => track.readyState === 'live')) {
          track.stop();
          track.dispatchEvent(new Event('ended'));
        }
      } else release?.(data);
    };
    Object.defineProperty(host_navigator, 'mediaDevices', { configurable: true, value: {
      enumerateDevices: () => original_devices.enumerateDevices(),
      async getUserMedia(constraints) {
        const response = await new NativePromise(resolve => {
          release = resolve;
          channel.postMessage({ type: 'requested', constraints });
        });
        if(response === 'reject') {
          if(device) channel.postMessage({ type: 'denied' });
          throw new DOMException('Video test media request was denied', 'NotAllowedError');
        }
        const count = device ? (constraints.video ? response.tracks ?? 1 : 0) : 2;
        const returned_tracks = [];
        for(let i = 0; i < count; i++) {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 20;
          const context = canvas.getContext('2d');
          const stream = response.frame_rate ? canvas.captureStream(response.frame_rate) : canvas.captureStream();
          const track = stream.getVideoTracks()[0];
          const draw = () => {
            context.fillStyle = `rgb(${++frame % 255}, 40, 200)`;
            context.fillRect(0, 0, 20, 20);
            track.requestFrame();
          };
          draw();
          canvases.push({ canvas, track, draw });
          returned_tracks.push(track);
        }
        if(device && timer === undefined && canvases.length) {
          timer = setTimer(() => {
            for(const { track, draw } of canvases) if(track.readyState === 'live') draw();
          }, 40);
        }
        if(constraints.audio) {
          audio ??= new Audio();
          const audio_count = device ? response.audio_tracks ?? 1 : 1;
          for(let i = 0; i < audio_count; i++) returned_tracks.push(audio.createMediaStreamDestination().stream.getAudioTracks()[0]);
        }
        if(response === 'fault') {
          const Peer = globalThis.RTCPeerConnection || jsl.inter.RTCPeerConnection;
          failOnceAfterRelease(Peer.prototype, 'close', 'peer');
          failOnceAfterRelease(returned_tracks[0], 'stop', 'track');
        } else if(response.track_fault) {
          failOnceAfterRelease(returned_tracks[0], 'stop', 'track');
        }
        if(response.recorder_start_fault) recorder_start_fault = true;
        if(response.recorder_stop_fault) recorder_stop_fault = true;
        if(response.reader_listener_fault) {
          failOnceAfterRelease(returned_tracks[0], 'removeEventListener', 'reader listener');
        }
        if(response.hold_recording_reply) {
          const media = globalThis.jslab_web.worker_debugger.media;
          const method = response.hold_recording_reply === 'start' ? 'startRecorder' : 'stopRecorder';
          const operation = media[method];
          media[method] = function(...args) {
            return NativePromise.resolve(Reflect.apply(operation, this, args)).then(result => {
              if(!result) return result;
              recording_replies++;
              return new NativePromise((_resolve, reject) => {
                release_recording = () => reject(new DOMException('JSLAB test recording reply arrived after cleanup', 'AbortError'));
              });
            });
          };
          restore_methods.push(() => { delete media[method]; });
        }
        if(response.hold_playback) {
          const prototype = globalThis.HTMLMediaElement.prototype;
          const play = prototype.play;
          prototype.play = function(...args) {
            const playing = Reflect.apply(play, this, args);
            if(!this.srcObject?.getVideoTracks().some(track => returned_tracks.includes(track))) return playing;
            playback_requests++;
            // Chromium may reject the original play promise when the real reader detaches its stream.
            void playing.catch(() => {});
            return new NativePromise((_resolve, reject) => {
              release_playback = fail => {
                release_playback = undefined;
                reject(fail ? new DOMException('JSLAB test native playback failed', 'NotSupportedError') :
                  new DOMException('JSLAB test playback ended after cleanup', 'AbortError'));
              };
            });
          };
          restore_methods.push(() => { prototype.play = play; });
        }
        if(response.hold_frame) {
          const hold = (value, frame) => {
            if(!frame || held_frame) return value;
            held_frame = frame;
            held_since = performance.now();
            return new NativePromise(resolve => { release_frame = () => resolve(value); });
          };
          if(globalThis.jslab_web) {
            const bitmap = globalThis.createImageBitmap;
            globalThis.createImageBitmap = function(source, ...args) {
              const creating = Reflect.apply(bitmap, globalThis, [source, ...args]);
              if(!source?.srcObject?.getVideoTracks().some(track => returned_tracks.includes(track))) return creating;
              return creating.then(frame => hold(frame, frame));
            };
            restore_methods.push(() => { globalThis.createImageBitmap = bitmap; });
          } else {
            const prototype = globalThis.ReadableStreamDefaultReader.prototype;
            const read = prototype.read;
            prototype.read = function(...args) {
              return Reflect.apply(read, this, args).then(result => hold(result, result.value));
            };
            restore_methods.push(() => { prototype.read = read; });
          }
        }
        if(response.observe_frame_pacing) {
          const media = globalThis.jslab_web.worker_debugger.media;
          const read = media.readVideoFrame;
          const descriptor = Object.getOwnPropertyDescriptor(media, 'readVideoFrame');
          media.readVideoFrame = function(...args) {
            const schedule = globalThis.setTimeout;
            globalThis.setTimeout = function(callback, delay, ...args) {
              frame_delays.push(delay);
              return Reflect.apply(schedule, this, [callback, delay, ...args]);
            };
            try {
              return Reflect.apply(read, this, args);
            } finally {
              globalThis.setTimeout = schedule;
            }
          };
          restore_methods.push(() => {
            if(descriptor) Object.defineProperty(media, 'readVideoFrame', descriptor);
            else delete media.readVideoFrame;
          });
        }
        tracks.push(...returned_tracks);
        channel.postMessage({ type: 'delivered', states: returned_tracks.map(track => track.readyState) });
        return new Stream(returned_tracks);
      }
    } });
  }, key, device);
  return key;
}

/** Adds one failure at each real browser media shutdown boundary after the resources are ready. */
function installMediaShutdownFaults({ main }, restore) {
  const key = 'jslab-test-media-shutdown-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    arm: () => main.evaluate(key => {
      const worker = jslab_web.worker_debugger;
      const media = worker.media;
      const [reader] = media.readers.values();
      const [recording] = media.recordings.values();
      const contexts = [...media.contexts];
      const tracks = [...media.streams].flatMap(stream => stream.getTracks());
      const resets = [];
      globalThis[key] = {
        worker, media, reader, recording, contexts, tracks,
        restore() {
          while(resets.length) resets.pop()();
          delete globalThis[key];
        }
      };
      const fail = (target, method, message) => {
        const descriptor = Object.getOwnPropertyDescriptor(target, method);
        const operation = target[method];
        const reset = () => {
          if(descriptor) Object.defineProperty(target, method, descriptor);
          else delete target[method];
        };
        resets.push(reset);
        target[method] = function(...args) {
          reset();
          const result = Reflect.apply(operation, this, args);
          void Promise.resolve(result).catch(() => {});
          throw Error(message);
        };
      };
      fail(reader.track, 'removeEventListener', 'Video shutdown reader listener failed');
      fail(recording.recorder, 'stop', 'Video shutdown recorder stop failed');
      fail(recording.recorder.stream.getVideoTracks()[0], 'stop', 'Video shutdown track stop failed');
      fail(contexts[0], 'close', 'Video shutdown audio close failed');
      return { readers: media.readers.size, recordings: media.recordings.size, contexts: contexts.length, tracks: tracks.length };
    }, key),
    waitForShutdown: () => main.waitFor(key => {
      const { worker, media, reader, recording, contexts, tracks } = globalThis[key];
      return worker.state === 'closed' && jslab_web.worker_debugger !== worker &&
        jslab_web.worker_debugger?.state === 'idle' && !jslab_web.runtime._sandbox_reset &&
        media.closed && [media.streams, media.contexts, media.readers, media.recordings].every(items => items.size === 0) &&
        reader.video.srcObject === null && recording.recorder.state === 'inactive' && recording.chunks.length === 0 &&
        contexts.every(context => context.state === 'closed') && tracks.every(track => track.readyState === 'ended');
    }, 'the Web sandbox releases every old media resource despite the native errors', 15000, key)
  };
}

/**
 * Submits a shared device scenario with controlled camera or microphone delivery.
 * @param {Object} tests Suite receiving the scenario.
 * @param {string} name Scenario name.
 * @param {Function} fun Workspace assertions.
 * @param {Object} [options] Scenario options and expected diagnostics.
 * @param {...*} args Scenario arguments.
 */
function addDeviceMediaTest(tests, name, fun, options = {}, ...args) {
  const { gui_overrides = [], tags = [], workspace_directory, verify, ...settings } = options;
  tests.add(name, async (assert, fixtures) => {
    const scenario = { name, fun, workspace_fixture: { run: withDeviceMedia, args: [fixtures['device-media']] }, timeout_ms: 20000 };
    const fixture_args = [...gui_overrides.map(key => fixtures[key]), ...args];
    if(workspace_directory) {
      scenario.workspace_directory = { ...workspace_directory, args: fixture_args };
      await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory(scenario, assert);
    } else {
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest(scenario, assert, ...fixture_args);
    }
    await verify?.(assert, fixtures);
  }, {
    tags: ['gui', 'device', 'device-media', ...tags], gui_overrides: ['device-media', ...gui_overrides], timeout_ms: 25000, ...settings
  });
}

/**
 * Exchanges requests for live Chromium tracks from an isolated workspace.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario body.
 * @param {string} key Isolated fixture channel.
 * @param {...*} args Scenario arguments.
 */
const withDeviceMedia = async function(assert, run, key, ...args) {
  const channel = new BroadcastChannel(key);
  const requests = [];
  const restore = [];
  let status, status_request = 0, denied = false;
  const cleanup = () => {
    while(restore.length) restore.pop()();
    channel.close();
    delete globalThis[key + '-workspace'];
  };
  globalThis[key + '-workspace'] = cleanup;
  channel.onmessage = ({ data }) => {
    if(data.type === 'requested') requests.push(data.constraints);
    if(data.type === 'states') status = data;
    if(data.type === 'denied') denied = true;
  };
  const waitForStatus = (predicate, description) => {
    const id = ++status_request;
    return assert.waitFor(() => {
      channel.postMessage({ type: 'states', id });
      return status?.id === id && predicate(status) && status;
    }, description);
  };
  const recordingPicker = ({ host, name }) => {
    if(host === 'electron') {
      const { ipcRenderer } = require('electron');
      const fs = require('node:fs/promises');
      const invoke = action => ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_SAVE_PICKER', action, name);
      let filename;
      return {
        async waitForRequest() {
          const paths = await assert.waitFor(async () => {
            const paths = await invoke('paths');
            return paths.length && paths;
          }, 'the native recording save dialog to open');
          assert.equal(paths.length, 1);
          [filename] = paths;
        },
        select: () => invoke('select'),
        async read() {
          try {
            return await fs.readFile(filename);
          } catch(error) {
            if(error.code !== 'ENOENT') throw error;
            return new Uint8Array();
          }
        }
      };
    }

    const picker = new BroadcastChannel(name);
    const messages = [];
    picker.onmessage = ({ data }) => messages.push(data);
    restore.push(() => picker.close());
    return {
      waitForRequest: () => assert.waitFor(() => messages.includes('requested'), 'the browser recording save picker to open'),
      waitForWriter: () => assert.waitFor(() => messages.includes('opened'), 'the browser to open a real recording file writer'),
      async select() {
        picker.postMessage('release');
        await assert.waitFor(() => messages.includes('released'), 'the browser picker to return its handle');
      },
      async failWriter() {
        picker.postMessage('fail');
        await assert.waitFor(() => messages.includes('failed'), 'the recording file writer to abort');
      },
      async read() {
        const root = await navigator.storage.getDirectory();
        const handle = await root.getFileHandle(name);
        return new Uint8Array(await (await handle.getFile()).arrayBuffer());
      }
    };
  };
  try {
    await run(assert, {
      requests,
      requested: index => assert.waitFor(() => requests[index], 'Chromium media request ' + (index + 1)),
      deliver: (options = {}) => channel.postMessage(options),
      async deny() {
        channel.postMessage('reject');
        await assert.waitFor(() => denied, 'Chromium to deny the media request');
      },
      disconnect: () => channel.postMessage('disconnect'),
      finishPlayback: (fail = false) => channel.postMessage({ type: 'finish-playback', fail }),
      finishFrame: () => channel.postMessage('finish-frame'),
      finishRecordingReply: () => channel.postMessage('finish-recording-reply'),
      recordingPicker,
      observe: (target, name, report) => {
        const descriptor = Object.getOwnPropertyDescriptor(target, name);
        const operation = target[name];
        restore.push(() => descriptor ? Object.defineProperty(target, name, descriptor) : delete target[name]);
        target[name] = function(...args) {
          return report.call(this, () => Reflect.apply(operation, this, args), ...args);
        };
      },
      waitForStatus,
      waitForTracks: (states, readers) => waitForStatus(status => status.states.length === states.length &&
        status.states.every((state, i) => state === states[i]) &&
        (readers === undefined || status.readers === undefined || status.readers === readers),
      'Chromium tracks to reach ' + states.join(', '))
    }, ...args);
  } finally {
    cleanup();
  }
};

exports.installVideoCallMedia = installVideoCallMedia;
exports.installMediaShutdownFaults = installMediaShutdownFaults;
exports.addDeviceMediaTest = addDeviceMediaTest;
exports.withDeviceMedia = withDeviceMedia;
