/**
 * @file JSLAB library networking video call submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_LIB_DEVICE } = require('./device');
const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');
const { PRDC_JSLAB_NETWORKING_ENDPOINT } = require('./networking-endpoint');

/**
 * Class representing a video call.
 */
class PRDC_JSLAB_VIDEOCALL {

  static _max_signaling_units = 8 * 1024 * 1024;
  static _max_signaling_frames = 4096;
  static _max_early_candidates = 512;

  /**
   * Creates a new video call instance.
   * @param {string} type - The call type ('server' or 'client').
   * @param {string} video_source_type - The video source type ('webcam' or 'desktop').
   * @param {string} video_id - The video device or source ID.
   * @param {string} mic_id - The microphone device ID.
   * @param {string} tcp_host - The TCP host address.
   * @param {number} tcp_port - The TCP port number.
   * @param {object} opts - Additional configuration options.
   * @param {Object} jsl Owning JSLAB runtime.
   */
  constructor(jsl, type, video_source_type, video_id, mic_id, tcp_host, tcp_port, opts) {
    this.jsl = jsl;
    this.type = type;
    this.video_source_type = video_source_type;
    this.video_id = video_id;
    this.mic_id = mic_id;
    this.host = tcp_host;
    this.port = tcp_port;
    this.opts = opts || {};
    this.timeout = this.opts.timeout || 15000;

    this.is_initiator = (this.type == 'server');
    this.peer_connection;
    this.local_stream;
    this.remote_stream;
    this._resetSignaling();

    this._unregister_cleanup = this.jsl.addForCleanup(this, () => this.endCall());

    this._init().catch(error => {
      if(!this._ended) {
        this.endCall();
        void this._reportSignalingError(error);
      }
    });
  }

  /**
   * Attempt to connect the client socket
   * @returns {void}
   */
  _connectClient() {
    this._resetSignaling();
    if(this.tcp_client) this._createPeerConnection();
    const client = this.jsl.inter.networking.tcp(this.host, this.port, () => {
      if(!this._ended && this.tcp_client === client) this._setupClientHandlers();
    });
    this.tcp_client = client;
    this._startConnectionTimeout();
  }

  /**
   * Bounds the wait for a connection or its signaling response.
   * @returns {void}
   */
  _startConnectionTimeout() {
    this.jsl.inter.clearTimeoutIf(this.connection_timeout);
    const client = this.tcp_client;
    const timeout = this.jsl.inter.setTimeout(() => {
      if(this.tcp_client === client && this.connection_timeout === timeout) {
        this.connection_timeout = undefined;
        this._reconnectClient();
      }
    }, this.timeout);
    this.connection_timeout = timeout;
  }

  /**
   * Attempt to reconnect the client by closing the current connection and starting a new one.
   * @returns {void}
   */
  _reconnectClient() {
    if(this._ended) {
      return;
    }
    if(this.tcp_client) {
      try {
        this.tcp_client.close();
      } catch{ }
    }
    try {
      this._connectClient();
    } catch(error) {
      this.endCall();
      void this.jsl.inter.eval?.reportAsyncError(error);
    }
  }

  /**
   * Initializes the video call by opening a window, setting up the UI, obtaining media, and creating the peer connection.
   * @returns {Promise<void>}
   */
  async _init() {
    var obj = this;

    const windows = this.jsl.inter.windows;
    const preview = this._preview = windows.getWindow(windows.openWindow('blank.html'));
    const opening = this._media_wait = PRDC_JSLAB_LIB_DEVICE._createMediaWait(this.jsl);
    PRDC_JSLAB_LIB_DEVICE._bindMediaPreviewClose(this.jsl, preview, () => {
      this._preview = undefined;
      this.win = undefined;
      this.dom = undefined;
      return this.endCall();
    });
    try {
      await opening.wait(preview.ready);
    } finally {
      this._media_wait = undefined;
    }
    if(this._ended) return;
    await preview.setTitle(this.jsl.inter.lang.currentString(532));
    if(this._ended) return;
    this.win = preview.context;
    this.win.document.body.innerHTML += '<video id="video"></video>';
    this.dom = this.win.document.getElementById('video');
    Object.assign(this.dom.style, {
      position: 'absolute',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      width: '100%',
      height: '100%',
      objectFit: 'contain',
      background: 'url("../img/no-video.svg") center / 30% no-repeat',
    });
    await this._getLocalMedia();
    if(this._ended) {
      const stream = this.local_stream;
      this.local_stream = undefined;
      await this._releaseLateMedia(stream);
      return;
    }
    this._createPeerConnection();

    if(this.is_initiator) {
      const server = this.tcp_server = this.jsl.inter.networking.tcpServer(this.host, this.port, function(socket) {
        obj._setupServerSocketHandlers(socket);
      });
      server.setOnError((socket, error) => {
        if(socket || this._ended || this.tcp_server !== server) return;
        // TCP retires a listener that failed to bind before delivering its error.
        if(!server.active) this.endCall();
        return this._reportSignalingError(error);
      });
    } else {
      this._connectClient();
    }
  }

  /**
   * Sets up handlers for the server-side socket once a client connects.
   * @param {Object} socket - The connected socket.
   * @returns {void}
   */
  _setupServerSocketHandlers(socket) {
    const previous = this.server_socket;
    this.server_socket = socket;
    this._resetSignaling();
    this._watchSignalingSocket(socket);
    if(previous && previous !== socket) {
      previous.destroy();
      this._createPeerConnection();
    }
    this.tcp_server.setOnData((source, data) => {
      if(!this._ended && source === this.server_socket) this._processIncomingData(data, source);
    });
  }

  /**
   * Set up handlers for the client side once connected to server.
   * @returns {void}
   */
  _setupClientHandlers() {
    const client = this.tcp_client;
    this._watchSignalingSocket(client.com);
    client.setOnData(data => {
      if(!this._ended && this.tcp_client === client) this._processIncomingData(data, client.com);
    });

    this._sendSignalingMessage({ type: 'request-offer' });
    this._startConnectionTimeout();
  }

  /**
   * Starts fresh framing, candidate storage and request ordering for a TCP connection.
   * @returns {void}
   */
  _resetSignaling() {
    this._retireSignaling();
    this._signaling = { decoder: new TextDecoder(), buffer: '', frames: [], candidates: [],
      frame_units: 0, candidate_units: 0 };
  }

  /**
   * Releases signaling work on socket close and schedules a client retry if needed.
   * @param {Object} socket Native socket carrying the signaling stream.
   * @returns {void}
   */
  _watchSignalingSocket(socket) {
    if(typeof socket?.once !== 'function') return;
    const signaling = this._signaling;
    const closed = () => {
      if(!this._ownsSignaling(signaling)) return;
      this._retireSignaling();
      if(!this.is_initiator && this.tcp_client?.com === socket && !this.connection_timeout) {
        this._startConnectionTimeout();
      }
    };
    socket.once('close', closed);
    signaling.detach_socket = () => socket.removeListener('close', closed);
    signaling.watch_socket = () => PRDC_JSLAB_NETWORKING_ENDPOINT.watchDeliverySocket(this.jsl, socket, closed);
  }

  /**
   * Releases queued frames and completion waits for the retiring transport.
   * @returns {void}
   */
  _retireSignaling() {
    const signaling = this._signaling;
    this._signaling = undefined;
    if(!signaling) return;
    signaling.detach_socket?.();
    signaling.detach_socket = undefined;
    signaling.watch_socket = undefined;
    signaling.message_observer = undefined;
    signaling.buffer = '';
    signaling.frames.length = 0;
    signaling.candidates.length = 0;
    signaling.frame_units = 0;
    signaling.candidate_units = 0;
    signaling.finish_delivery?.();
    signaling.finish_delivery = undefined;
    signaling.finish?.();
    signaling.finish = undefined;
    signaling.queue = undefined;
  }

  /**
   * Tests whether a signaling operation still belongs to the active connection.
   * @param {Object} signaling Signaling state captured at dispatch.
   * @returns {boolean} Whether the call still owns the state.
   */
  _ownsSignaling(signaling) {
    return !this._ended && !!signaling && this._signaling === signaling;
  }

  /**
   * Reassembles UTF-8 frames and applies signaling operations in arrival order.
   * @param {Buffer|string} data Incoming TCP bytes.
   * @param {Object} [socket] Source stream used to pause and resume reads.
   * @returns {void}
   */
  _processIncomingData(data, socket) {
    const signaling = this._signaling;
    if(!this._ownsSignaling(signaling)) return;
    const text = typeof data === 'string' ? data : signaling.decoder.decode(data, { stream: true });
    if(signaling.buffer.length + text.length + signaling.frame_units + signaling.candidate_units >
        PRDC_JSLAB_VIDEOCALL._max_signaling_units) {
      this._failSignaling();
      return;
    }
    let prefix = signaling.buffer;
    let offset = 0;
    for(let end = text.indexOf('\0'); end !== -1; end = text.indexOf('\0', offset)) {
      const length = prefix.length + end - offset;
      if(length) {
        if(signaling.frames.length >= PRDC_JSLAB_VIDEOCALL._max_signaling_frames) {
          this._failSignaling();
          return;
        }
        signaling.frames.push(prefix + text.slice(offset, end));
        signaling.frame_units += length;
      }
      prefix = '';
      offset = end + 1;
    }
    signaling.buffer = prefix + text.slice(offset);
    if(signaling.queue || !signaling.frames.length) return;
    const NativePromise = this.jsl._Promise || Promise;
    signaling.queue = new NativePromise(resolve => { signaling.finish = resolve; });
    const paused_socket = socket?.pause && !socket.isPaused?.() ? socket : undefined;
    try {
      paused_socket?.pause();
    } catch(error) {
      if(this._ownsSignaling(signaling)) void this._reportSignalingError(error);
    }
    void this._drainSignaling(signaling, paused_socket);
  }

  /**
   * Delivers pending frames with one consumer and resumes the still-current stream.
   * @param {Object} signaling Owning connection state.
   * @param {Object} [paused_socket] Stream paused by this drain.
   * @returns {Promise<void>} Internal drain completion.
   */
  async _drainSignaling(signaling, paused_socket) {
    const wait = pending => PRDC_JSLAB_NETWORKING_ENDPOINT.waitForDelivery(this.jsl, pending, finish => {
      if(this._ownsSignaling(signaling)) signaling.finish_delivery = finish;
      else finish();
    });
    let stop_close_watch;
    try {
      stop_close_watch = signaling.watch_socket?.();
      while(this._ownsSignaling(signaling) && signaling.frames.length) {
        const line = signaling.frames.shift();
        signaling.frame_units -= line.length;
        let message;
        try {
          message = JSON.parse(line);
        } catch(error) {
          continue;
        }
        if(!message || typeof message.type !== 'string') continue;
        try {
          await wait(this._handleSignalingMessage(message, signaling, line.length));
        } catch(error) {
          if(this._ownsSignaling(signaling)) await wait(this._reportSignalingError(error));
        }
      }
    } finally {
      stop_close_watch?.();
      signaling.finish_delivery = undefined;
      if(this._ownsSignaling(signaling)) {
        signaling.finish();
        signaling.finish = undefined;
        signaling.queue = undefined;
        if(!paused_socket?.destroyed) paused_socket?.resume?.();
      }
    }
  }

  /**
   * Ends a call that has exceeded the space reserved for signaling.
   * @returns {void}
   */
  _failSignaling() {
    this.endCall();
    void this._reportSignalingError(new RangeError('Video call signaling buffer limit exceeded.'));
  }

  /**
   * Reports a signaling failure while keeping the drain usable if reporting fails.
   * @param {*} error Failure from a signaling operation.
   * @returns {Promise<void>} Error-reporting completion.
   */
  async _reportSignalingError(error) {
    try {
      await this.jsl.inter.eval?.reportAsyncError(error);
    } catch(report_error) {
      console.error(report_error);
    }
  }

  /**
   * Sends a signaling message as JSON via TCP, ending the call if its write queue exceeds the limit.
   * @param {Object} msg - The signaling message to send.
   * @returns {void}
   */
  _sendSignalingMessage(msg) {
    if(!this._ownsSignaling(this._signaling)) return;
    const socket = this.is_initiator ? this.server_socket : this.tcp_client?.com;
    if(!socket || socket.destroyed || socket.writableEnded) return;
    const json_str = JSON.stringify(msg) + '\0';
    if((socket.writableLength ?? 0) + Buffer.byteLength(json_str) > PRDC_JSLAB_VIDEOCALL._max_signaling_units) {
      this._failSignaling();
      return;
    }
    // Buffer writes keep writableLength in bytes, including multibyte text.
    const frame = Buffer.from(json_str);
    if(this.is_initiator) {
      this.tcp_server.write(socket, frame);
    } else {
      this.tcp_client.write(frame);
    }
  }

  /**
   * Creates the PeerConnection and sets up handlers.
   * @returns {void}
   */
  _createPeerConnection() {
    const previous = this.peer_connection;
    const peer = new this.jsl.inter.RTCPeerConnection({});
    this.peer_connection = peer;
    if(previous) {
      previous.close();
      const stream = this.remote_stream;
      this.remote_stream = undefined;
      PRDC_JSLAB_LIB_DEVICE._stopMediaStream(stream);
      if(this.dom) this.dom.srcObject = null;
    }
    if(this.local_stream) {
      this.local_stream.getTracks().forEach(track => peer.addTrack(track, this.local_stream));
    }

    peer.ontrack = event => {
      if(this._ended || this.peer_connection !== peer) return;
      this.remote_stream = event.streams[0];
      this.dom.srcObject = this.remote_stream;
      this.dom.play()?.catch(error => {
        if(!this._ended && this.peer_connection === peer) void this.jsl.inter.eval?.reportAsyncError(error);
      });
    };

    peer.onicecandidate = event => {
      if(event.candidate && !this._ended && this.peer_connection === peer) {
        this._sendSignalingMessage({ type: 'candidate', candidate: event.candidate });
      }
    };
  }

  /**
   * Obtains the local media stream (video/audio) based on the provided options.
   * @returns {Promise<void>}
   */
  async _getLocalMedia() {
    var video_opts = this.opts.video || {};
    var mic_opts = this.opts.mic || {};

    var constraints = {};

    if(!this.video_source_type || !this.video_id) {
      constraints.video = false;
    } else if(this.video_source_type === 'webcam') {
      constraints.video = {
        deviceId: { exact: this.video_id },
        ...video_opts
      };
    } else if(this.video_source_type === 'desktop') {
      constraints.video = {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: this.video_id,
          ...video_opts
        }
      };
    }

    if(!this.mic_id) {
      constraints.audio = false;
    } else {
      constraints.audio = {
        deviceId: { exact: this.mic_id },
        ...mic_opts
      };
    }

    try {
      if(constraints.audio || constraints.video) {
        const media = this._media_wait = PRDC_JSLAB_LIB_DEVICE._createMediaWait(this.jsl);
        this.local_stream = await media.wait(this.jsl.inter.env.navigator.mediaDevices.getUserMedia(constraints),
          stream => this._releaseLateMedia(stream));
      } else {
        this.local_stream = new this.jsl.inter.MediaStream();
      }
    } catch{
      this.jsl.inter.env.error('@videocall: ' + this.jsl.inter.lang.string(222));
    } finally {
      this._media_wait = undefined;
    }
  }

  /**
   * Releases camera and microphone tracks granted after the call ended.
   * @param {MediaStream} [stream] Media granted by the host.
   * @returns {Promise<void>}
   */
  async _releaseLateMedia(stream) {
    try {
      PRDC_JSLAB_LIB_DEVICE._stopMediaStream(stream);
    } catch(error) {
      await this.jsl.inter.eval?.reportAsyncError(error);
    }
  }

  /**
   * Starts the call by creating and sending an offer if the instance is the initiator.
   * @param {Object} [signaling] State of the connection requesting the offer.
   * @returns {Promise<void>}
   */
  async _startCall(signaling = this._signaling) {
    if(!this.is_initiator || !this._ownsSignaling(signaling)) return;
    const peer = this.peer_connection;
    const offer = await peer.createOffer({offerToReceiveVideo: true, offerToReceiveAudio: true});
    if(!this._ownsSignaling(signaling)) return;
    await peer.setLocalDescription(offer);
    if(this._ownsSignaling(signaling)) {
      this._sendSignalingMessage({ type: 'offer', sdp: peer.localDescription });
    }
  }

  /**
   * Answers an incoming offer by creating and sending an answer if the instance is not the initiator.
   * @param {Object} [signaling] State of the connection that sent the offer.
   * @returns {Promise<void>}
   */
  async _answerCall(signaling = this._signaling) {
    if(!this._ownsSignaling(signaling)) return;
    const peer = this.peer_connection;
    const answer = await peer.createAnswer();
    if(!this._ownsSignaling(signaling)) return;
    await peer.setLocalDescription(answer);
    if(this._ownsSignaling(signaling)) {
      this._sendSignalingMessage({ type: 'answer', sdp: peer.localDescription });
    }
  }

  /**
   * Applies remote SDP before submitting candidates received ahead of it.
   * @param {Object} signaling Connection state owning queued candidates.
   * @param {Object} description Received SDP description.
   * @returns {Promise<void>}
   */
  async _setRemoteDescription(signaling, description) {
    const peer = this.peer_connection;
    await peer.setRemoteDescription(description);
    while(this._ownsSignaling(signaling) && signaling.candidates.length) {
      const candidate = signaling.candidates.shift();
      try {
        await peer.addIceCandidate(candidate);
      } catch(error) {
        if(this._ownsSignaling(signaling)) await this._reportSignalingError(error);
      }
    }
    signaling.candidate_units = 0;
  }

  /**
   * Handles incoming signaling messages based on their type.
   * @param {Object} message - The signaling message received.
   * @param {Object} [signaling] State of the connection that received the frame.
   * @param {number} [frame_units] Encoded length to retain for candidates that arrive early.
   * @returns {Promise<void>}
   */
  async _handleSignalingMessage(message, signaling = this._signaling, frame_units = 0) {
    if(!this._ownsSignaling(signaling)) return;
    switch(message.type) {
      case 'request-offer':
        if(this.is_initiator) {
          await this._startCall(signaling);
        }
        break;
      case 'offer':
        if(!this.is_initiator) {
          await this._setRemoteDescription(signaling, message.sdp);
          if(!this._ownsSignaling(signaling)) return;
          await this._answerCall(signaling);
          if(this._ownsSignaling(signaling)) {
            this.connection_timeout = this.jsl.inter.clearTimeoutIf(this.connection_timeout);
          }
        }
        break;
      case 'answer':
        if(this.is_initiator) {
          await this._setRemoteDescription(signaling, message.sdp);
        }
        break;
      case 'candidate':
        if(this.peer_connection.remoteDescription) {
          await this.peer_connection.addIceCandidate(message.candidate);
        } else if(signaling.candidates.length >= PRDC_JSLAB_VIDEOCALL._max_early_candidates) {
          this._failSignaling();
        } else {
          signaling.candidates.push(message.candidate);
          signaling.candidate_units += frame_units;
        }
        break;
      case 'message': {
        const callback = this._onMessage;
        if(typeof callback === 'function') {
          const { jsl } = this;
          const execution = jsl.inter.execution;
          const generation = execution?.generation;
          if(signaling.message_observer?.callback !== callback) {
            signaling.message_observer = { callback, observe: PRDC_JSLAB_EXECUTION.createCallbackPromiseObserver(jsl) };
          }
          const { observe } = signaling.message_observer;
          const refresh = () => {
            if(jsl.ready && !jsl.no_stats && this._ownsSignaling(signaling) && execution?.generation === generation) {
              jsl._scheduleActivityWorkspaceRefresh();
            }
          };
          try {
            const result = Reflect.apply(callback, this, [message.data]);
            const completion = PRDC_JSLAB_EXECUTION.callbackCompletion(result, jsl._Promise || Promise, observe);
            if(completion) {
              refresh();
              await completion;
            }
          } finally {
            refresh();
          }
        } else {
          this.jsl.inter.disp(message.data);
        }
        break;
      }
    }
  }

  /**
   * Sets a callback function to handle incoming messages.
   * @param {Function} callback Receives a message. Returned promises are awaited before delivering the next message.
   * @returns {void}
   */
  setOnMessage(callback) {
    if(typeof callback == 'function') {
      this._onMessage = callback;
    }
  }

  /**
   * Sends a message to the connected peer. A signaling write queue overflow ends the call.
   * @param {any} data - The data to send.
   * @returns {void}
   */
  sendMessage(data) {
    this._sendSignalingMessage({ type: 'message', data: data });
  }

  /**
   * Toggles the local audio track on or off.
   * @param {boolean} mute - If true, mutes the audio; otherwise, unmutes.
   * @returns {void}
   */
  toggleAudio(mute) {
    if(this.local_stream) {
      this.local_stream.getAudioTracks().forEach((track) => track.enabled = !mute);
    }
  }

  /**
   * Toggles the local video track on or off.
   * @param {boolean} disable - If true, disables the video; otherwise, enables it.
   * @returns {void}
   */
  toggleVideo(disable) {
    if(this.local_stream) {
      this.local_stream.getVideoTracks().forEach((track) => track.enabled = !disable);
    }
  }

  /**
   * Ends the call and releases its connections, media streams and preview window.
   * @returns {Promise<void>|undefined} Completion when closing the preview.
   */
  endCall() {
    if(this._ended) {
      return this._closing;
    }
    this._ended = true;
    this._retireSignaling();
    const local_stream = this.local_stream;
    const remote_stream = this.remote_stream;
    const preview = this._preview;
    const video = this.dom;
    this.local_stream = undefined;
    this.remote_stream = undefined;
    this._preview = undefined;
    this.dom = undefined;
    this.win = undefined;
    let preview_close;
    const releases = [
      () => this._media_wait?.cancel(),
      () => { this.connection_timeout = this.jsl.inter.clearTimeoutIf(this.connection_timeout); },
      () => this.tcp_server?.close(),
      () => this.tcp_client?.close(),
      () => this.peer_connection?.close(),
      () => PRDC_JSLAB_LIB_DEVICE._stopMediaStream(local_stream),
      () => PRDC_JSLAB_LIB_DEVICE._stopMediaStream(remote_stream),
      () => { if(video) video.srcObject = null; },
      () => {
        if(preview) preview_close = (this.jsl._Promise || Promise).resolve(preview.close());
      }
    ];
    const errors = [];
    for(const release of releases) {
      try {
        release();
      } catch(error) {
        errors.push(error);
      }
    }
    if(errors.length) {
      void this._reportSignalingError(new AggregateError(errors, 'Video call cleanup failed.'));
    }
    if(preview_close) {
      this._closing = preview_close.then(() => {}, error => { void this._reportSignalingError(error); })
        .finally(this._unregister_cleanup);
    } else {
      this._unregister_cleanup?.();
    }
    return this._closing;
  }
}

exports.PRDC_JSLAB_VIDEOCALL = PRDC_JSLAB_VIDEOCALL;
