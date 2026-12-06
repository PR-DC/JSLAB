/**
 * @file In-page media fixture for Presentation GUI tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Installs real Chromium video elements with controllable canvas frames.
 */
function createPresentationVideo() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 48;
  const context = canvas.getContext('2d');
  const stream = canvas.captureStream(0);
  const [track] = stream.getVideoTracks();
  const frame_requests = new Set();
  let frame_timer, frame = 0, hold_frames = false;

  const makeVideo = () => {
    const video = document.createElement('video');
    video.width = canvas.width;
    video.height = canvas.height;
    video.muted = true;
    video.playsInline = true;
    document.querySelector('slide').appendChild(video);
    return video;
  };
  const watchLoad = video => {
    const listeners = new Map();
    const add = video.addEventListener.bind(video);
    const remove = video.removeEventListener.bind(video);
    video.addEventListener = function(name, listener, ...args) {
      add(name, listener, ...args);
      if(name === 'loadeddata' || name === 'error') listeners.set(name, listener);
    };
    video.removeEventListener = function(name, listener, ...args) {
      remove(name, listener, ...args);
      if(listeners.get(name) === listener) listeners.delete(name);
    };
    return listeners;
  };

  const video = makeVideo();
  const missing = makeVideo();
  const waiting = makeVideo();
  missing.preload = 'none';
  missing.src = 'data:video/webm;base64,AA==';
  const waiting_listeners = watchLoad(waiting);
  const missing_listeners = watchLoad(missing);
  const request = video.requestVideoFrameCallback.bind(video);
  const cancel = video.cancelVideoFrameCallback.bind(video);
  video.requestVideoFrameCallback = callback => {
    const id = request((...args) => {
      if(hold_frames) return;
      frame_requests.delete(id);
      callback(...args);
    });
    frame_requests.add(id);
    return id;
  };
  video.cancelVideoFrameCallback = id => {
    cancel(id);
    frame_requests.delete(id);
  };
  video.srcObject = stream;
  const paint = () => {
    context.fillStyle = ++frame % 2 ? '#2970c2' : '#bc413a';
    context.fillRect(0, 0, canvas.width, canvas.height);
    track.requestFrame();
  };
  const stopFrames = () => {
    clearInterval(frame_timer);
    frame_timer = undefined;
  };
  window.guiPresentationVideo = {
    video, missing, waiting,
    get waitingLoad() { return waiting_listeners.size; },
    get missingLoad() { return missing_listeners.size; },
    get pendingFrames() { return frame_requests.size; },
    startFrames() {
      if(frame_timer) return;
      paint();
      frame_timer = setInterval(paint, 40);
    },
    holdFrameCallbacks() {
      // A buffered frame may arrive even if canvas painting has already stopped.
      hold_frames = true;
    },
    dispose() {
      stopFrames();
      track.stop();
      video.srcObject = null;
    }
  };
}

exports.presentationVideoSource = '(' + createPresentationVideo.toString() + ')();';
