/**
 * @file Browser sandbox media acquisition and cleanup
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_LIB_DEVICE } = require('../sandbox/device');

/**
 * Owns browser media resources for one sandbox worker.
 */
class PRDC_JSLAB_WEB_MEDIA {

  /**
   * Creates a media service scoped to the current sandbox.
   * @param {Function} saveLocalFile Writes a finished recording to the workspace.
   */
  constructor(saveLocalFile) {
    this.saveLocalFile = saveLocalFile;
    this.streams = new Set();
    this.contexts = new Set();
    this.bluetooth_devices = new Map();
    this.samples = new WeakMap();
    this.readers = new Map();
    this.next_reader = 0;
    this.recordings = new Map();
    this.next_recording = 0;
    this.closed = false;
  }

  /**
   * Enumerates devices using the browser's permission and labels.
   * @returns {Promise<string>} Serializable device information.
   */
  async enumerateDevices() {
    return JSON.stringify(await navigator.mediaDevices.enumerateDevices());
  }

  /**
   * Lists granted Bluetooth devices without requiring a chooser.
   * @returns {Promise<string>} Serializable device names and IDs.
   */
  async listBluetooth() {
    if(typeof navigator.bluetooth?.getDevices !== 'function') {
      throw new Error(/* lang-fixed */ 'This browser does not expose its granted Bluetooth devices.');
    }
    const devices = await navigator.bluetooth.getDevices();
    return JSON.stringify(devices.map(device => ({ Id: device.id, Name: device.name ?? '' })));
  }

  /**
   * Resolves a granted device or opens the browser's native Bluetooth chooser.
   * @param {string|null} identifier Device ID or name, or null for the chooser.
   * @param {Object} options Web Bluetooth filters and permissions.
   * @returns {Promise<BluetoothDevice>} Browser device reference.
   */
  async selectBluetooth(identifier, options) {
    const bluetooth = navigator.bluetooth;
    if(!bluetooth) throw new Error(/* lang-fixed */ 'Web Bluetooth is unavailable in this browser.');
    let device;
    if(identifier !== null) {
      const grants = typeof bluetooth.getDevices === 'function' ? await bluetooth.getDevices() : [];
      device = grants.find(entry => entry.id === identifier);
      if(!device) {
        const matching_names = grants.filter(entry => entry.name === identifier);
        if(matching_names.length > 1) throw new Error(/* lang-fixed */ 'More than one Bluetooth device has that name. Use its Id.');
        device = matching_names[0] ?? await bluetooth.requestDevice({ ...options, acceptAllDevices: false,
          filters: [{ name: identifier }] });
      }
    } else {
      device = await bluetooth.requestDevice(options);
    }
    if(this.closed) throw new Error(/* lang-fixed */ 'The workspace closed before Bluetooth selection finished.');
    if(!this.bluetooth_devices.has(device)) {
      const release = () => {
        device.removeEventListener('gattserverdisconnected', release);
        this.bluetooth_devices.delete(device);
      };
      this.bluetooth_devices.set(device, release);
      device.addEventListener('gattserverdisconnected', release, { once: true });
    }
    return device;
  }

  /**
   * Reads authorized service IDs from a remote GATT server.
   * @param {BluetoothRemoteGATTServer} server Browser GATT server.
   * @returns {Promise<string>} Serializable service metadata.
   */
  async bluetoothServices(server) {
    return JSON.stringify((await server.getPrimaryServices()).map(service => ({ UUID: service.uuid })));
  }

  /**
   * Copies GATT bytes for transfer to the workspace.
   * @param {DataView} value GATT characteristic value.
   * @returns {string} Serializable bytes.
   */
  bluetoothBytes(value) {
    return JSON.stringify(Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)));
  }

  /**
   * Acquires a real browser media stream for the sandbox.
   * @param {MediaStreamConstraints} constraints Browser capture constraints.
   * @returns {Promise<MediaStream>} Live media stream reference.
   */
  async getUserMedia(constraints) {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    if(this.closed) {
      for(const track of stream.getTracks()) track.stop();
      throw Error('The sandbox was closed before media capture started.');
    }
    for(const previous of this.streams) {
      if(!previous.active) this.streams.delete(previous);
    }
    this.streams.add(stream);
    return stream;
  }

  /**
   * Creates an audio context in the same realm as the captured stream.
   * @returns {AudioContext} Browser audio context.
   */
  createAudioContext() {
    for(const previous of this.contexts) {
      if(previous.state === 'closed') this.contexts.delete(previous);
    }
    const context = new AudioContext();
    this.contexts.add(context);
    return context;
  }

  /**
   * Samples and draws the waveform with a single worker request.
   * @param {*} analyser
   * @param {*} context
   * @param {number} width
   * @param {number} height
   * @param {MediaStream} stream Stream supplying the waveform data.
   * @returns {false|undefined} False when the input stream ended.
   */
  drawWaveform(analyser, context, width, height, stream) {
    if(stream.active === false) return false;
    let data = this.samples.get(analyser);
    if(!data || data.length !== analyser.frequencyBinCount) {
      data = new Uint8Array(analyser.frequencyBinCount);
      this.samples.set(analyser, data);
    }
    PRDC_JSLAB_LIB_DEVICE.drawAudioWaveform(analyser, data, context, width, height);
  }

  /**
   * Starts a video element backed by the selected track for frame capture.
   * @param {MediaStreamTrack} track Live camera track.
   * @returns {{id: number, ready: Promise<boolean>}} Reader handle and playback readiness.
   */
  openVideoReader(track) {
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = new MediaStream([track]);
    const id = ++this.next_reader;
    const onEnded = () => this.closeVideoReader(id);
    const reader = { video, track, onEnded };
    this.readers.set(id, reader);
    const ready = new Promise((resolve, reject) => {
      reader.finish_open = resolve;
      void Promise.resolve().then(() => this.readers.has(id) && video.play()).then(() => resolve(true), error => {
        reject(error);
        try {
          this.closeVideoReader(id);
        } catch{
          // Preserve the playback failure reported to the caller.
        }
      });
    });
    // Playback can fail before the worker requests the readiness promise.
    void ready.catch(() => {});
    track.addEventListener?.('ended', onEnded, { once: true });
    if(track.readyState === 'ended') onEnded();
    return { id, ready };
  }

  /**
   * Returns the next decoded camera frame for worker-side processing.
   * @param {number} id Frame reader handle.
   * @returns {*}
   */
  readVideoFrame(id) {
    const reader = this.readers.get(id);
    if(!reader) return { done: true };
    if(reader.track.readyState === 'ended') {
      this.closeVideoReader(id);
      return { done: true };
    }
    if(reader.resolve) {
      return Promise.reject(new Error('A video frame read is already pending.'));
    }
    const period = 1000 / (reader.track.getSettings().frameRate || 30);
    const delay = reader.last_capture === undefined ? period :
      Math.max(0, period - (performance.now() - reader.last_capture));
    return new Promise((resolve, reject) => {
      reader.resolve = resolve;
      reader.timer = setTimeout(async () => {
        try {
          if(reader.track.readyState === 'ended') {
            this.closeVideoReader(id);
            return;
          }
          reader.last_capture = performance.now();
          const frame = await createImageBitmap(reader.video);
          if(reader.track.readyState === 'ended') this.closeVideoReader(id);
          if(this.readers.has(id)) resolve({ value: frame, done: false });
          else frame.close();
        } catch(error) {
          if(reader.track.readyState === 'ended') this.closeVideoReader(id);
          else reject(error);
        } finally {
          reader.resolve = undefined;
          reader.timer = undefined;
        }
      }, delay);
    });
  }

  /**
   * Stops a frame reader and settles any request that was waiting for video.
   * @param {number} id Frame reader handle.
   * @returns {void}
   */
  closeVideoReader(id) {
    const reader = this.readers.get(id);
    if(!reader) return;
    this.readers.delete(id);
    reader.finish_open?.(false);
    reader.finish_open = undefined;
    clearTimeout(reader.timer);
    const resolve = reader.resolve;
    reader.resolve = undefined;
    reader.timer = undefined;
    resolve?.({ done: true });
    try {
      reader.track.removeEventListener?.('ended', reader.onEnded);
    } finally {
      try {
        reader.video.srcObject = null;
      } finally {
        if(reader.track.readyState !== 'ended') reader.track.stop();
      }
    }
  }

  /**
   * Checks a recording format in the realm that owns the media recorder.
   * @param {*} type
   * @returns {*}
   */
  isRecordingTypeSupported(type) {
    return MediaRecorder.isTypeSupported(type);
  }

  /**
   * Creates a recorder and keeps its captured data on the browser thread.
   * @param {*} stream
   * @param {Object} options Options for the operation.
   * @returns {*}
   */
  createRecorder(stream, options) {
    const recorder = new MediaRecorder(stream, options);
    const recording = { recorder, chunks: [], events: new AbortController() };
    recorder.jslab_recording_id = ++this.next_recording;
    this.recordings.set(recorder.jslab_recording_id, recording);
    const signal = recording.events.signal;
    recorder.addEventListener('dataavailable', event => recording.chunks.push(event.data), { signal });
    recording.stopped = new Promise(resolve => { recording.finish = resolve; });
    recorder.addEventListener('stop', () => recording.finish({ stopped: true }), { once: true, signal });
    recorder.addEventListener('error', event => {
      recording.finish({ error: event.error || new Error('Media recording failed.') });
      recording.events.abort();
      recording.chunks.length = 0;
      try {
        PRDC_JSLAB_LIB_DEVICE._stopMediaStream(stream);
      } catch(error) {
        console.error(error);
      }
    }, { once: true, signal });
    return recorder;
  }

  /**
   * Starts capture and marks the recording as eligible for stop-event waits.
   * @param {*} id
   * @param {*} timeslice
   * @returns {boolean}
   */
  startRecorder(id, timeslice) {
    const recording = this.recordings.get(id);
    if(!recording) return false;
    recording.recorder.start(timeslice);
    recording.started = true;
    return true;
  }

  /**
   * Stops capture and waits for the browser to emit its final chunk.
   * @param {*} id
   * @returns {Promise<*>}
   */
  async stopRecorder(id) {
    const recording = this.recordings.get(id);
    if(!recording?.started) return false;
    if(recording.recorder.state !== 'inactive') recording.recorder.stop();
    const result = await recording.stopped;
    if(result.error) throw result.error;
    return result.stopped;
  }

  /**
   * Discards captured data and settles a pending stop even during teardown.
   * @param {*} id
   * @returns {void}
   */
  discardRecording(id) {
    const recording = this.recordings.get(id);
    if(!recording) return;
    this.recordings.delete(id);
    recording.finish({ stopped: false });
    recording.events.abort();
    recording.save?.abort();
    recording.chunks.length = 0;
    if(recording.recorder.state !== 'inactive') recording.recorder.stop();
  }

  /**
   * Saves the recording while retaining ownership until the browser write finishes.
   * @param {*} id
   * @param {*} target
   * @param {Object} options Options for the operation.
   * @returns {Promise<*>}
   */
  async saveRecording(id, target, options) {
    const recording = this.recordings.get(id);
    if(!recording || recording.save) throw Error('The recording is no longer available.');
    const save = recording.save = new AbortController();
    recording.events.abort();
    try {
      if(!target) return false;
      const blob = new Blob(recording.chunks, { type: options.mimeType });
      recording.chunks.length = 0;
      return await this.saveLocalFile(target, blob, options, save.signal);
    } finally {
      this.recordings.delete(id);
    }
  }

  /**
   * Releases resources even when a sandbox worker was hard-stopped.
   * @returns {void}
   */
  dispose() {
    this.closed = true;
    const failures = [];
    const release = action => {
      try {
        return action();
      } catch(error) {
        failures.push(error);
      }
    };
    for(const id of this.readers.keys()) {
      release(() => this.closeVideoReader(id));
    }
    for(const id of this.recordings.keys()) {
      release(() => this.discardRecording(id));
    }
    for(const stream of this.streams) {
      for(const track of release(() => stream.getTracks()) || []) {
        release(() => track.stop());
      }
    }
    this.streams.clear();
    for(const [device, remove] of this.bluetooth_devices) {
      release(remove);
      release(() => device.gatt?.disconnect());
    }
    this.bluetooth_devices.clear();
    for(const context of this.contexts) {
      release(() => {
        if(context.state !== 'closed') void context.close().catch(() => {});
      });
    }
    this.contexts.clear();
    if(failures.length === 1) throw failures[0];
    if(failures.length > 1) throw new AggregateError(failures, failures.map(String).join('\n'));
  }
}

exports.PRDC_JSLAB_WEB_MEDIA = PRDC_JSLAB_WEB_MEDIA;
