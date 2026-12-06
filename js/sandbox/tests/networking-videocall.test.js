/**
 * @file JSLAB networking videocall submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();


/**
 * Exercises a real video preview and native signaling over a local TCP peer.
 * @param {string} name Scenario name.
 * @param {Function} fun Scenario body submitted through the Command Window.
 * @param {Object} [options] Expected diagnostics and additional test options.
 * @returns {void}
 */
function videoLoopbackTest(name, fun, options = {}) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun, workspace_fixture: fixtures['video-call-loopback'], timeout_ms: 20000
  }, assert), { tags: ['gui', 'networking', 'videocall'], gui_requires: ['native-tcp'],
    gui_overrides: ['video-call-loopback'], timeout_ms: 25000, ...options });
}

videoLoopbackTest('video signaling preserves UTF-8 and parses JSON frames across TCP chunks', async function(assert, fixture) {
  const { call, write } = fixture;
  const messages = [];
  call.setOnMessage(value => messages.push(value));
  const frame = Buffer.from(JSON.stringify({ type: 'message', data: 'A\u00e9\u{1f642}' }) + '\0');
  const split = frame.indexOf(Buffer.from('\u00e9')) + 1;
  await write(frame.subarray(0, split));
  await assert.waitFor(() => call._signaling.buffer.endsWith('"A'), 'the incomplete UTF-8 character to remain buffered');
  assert.deepEqual(messages, []);
  await write(Buffer.concat([frame.subarray(split), Buffer.from('{"type":"message","data":')]));
  await assert.waitFor(() => messages.length === 1 && call._signaling.buffer.endsWith('"data":'),
    'the first frame to arrive while the second stays incomplete');
  await write('7}\0');
  await assert.waitFor(() => messages.length === 2, 'the next TCP chunk to complete the second frame');
  assert.deepEqual(messages, ['A\u00e9\u{1f642}', 7]);
  assert.equal(call._signaling.buffer, '');
});

videoLoopbackTest('video signaling shares one drain and pauses reads while an async message is pending', async function(assert, fixture) {
  const { call, write, message } = fixture;
  const received = [];
  let release;
  const hold = new jsl._Promise(resolve => { release = resolve; });
  call.setOnMessage(async value => {
    received.push(value);
    if(value === 0) await hold;
  });
  const frames = Array.from({ length: 51 }, (_, index) => JSON.stringify({ type: 'message', data: index }) + '\0');
  try {
    await write(frames.join(''));
    await assert.waitFor(() => received.length === 1 && call.server_socket.isPaused(), 'the handler to pause TCP delivery');
    const draining = call._signaling.queue;
    const buffered = call._signaling.frames.length;
    assert.ok(buffered > 0);
    await message(51);
    assert.equal(call._signaling.queue, draining);
    assert.deepEqual(received, [0]);
    release();
    await draining;
    await assert.waitFor(() => received.length === 52 && !call.server_socket.isPaused(), 'both sets of frames to drain in order');
    assert.deepEqual(received, Array.from({ length: 52 }, (_, index) => index));
  } finally {
    release();
  }
});

videoLoopbackTest('video messages refresh the workspace before and after awaiting a live handler', async function(assert, fixture) {
  const { call, message, connectPeer, observe } = fixture;
  const samples = [];
  let value, release, finished;
  observe(jsl, '_scheduleActivityWorkspaceRefresh', proceed => {
    if(value !== undefined && samples.at(-1) !== value) samples.push(value);
    return proceed();
  });
  call.setOnMessage(async input => {
    value = input;
    await new jsl._Promise(resolve => { release = resolve; });
    value = input + ' finished';
    finished = true;
  });

  try {
    await message('live');
    await assert.waitFor(() => samples.includes('live') && release, 'the pending handler to schedule a workspace refresh');
    assert.deepEqual(samples, ['live']);
    release();
    await assert.waitFor(() => samples.includes('live finished'), 'the completed handler to schedule a workspace refresh');

    finished = false;
    await message('retired');
    await assert.waitFor(() => samples.includes('retired'), 'the next pending handler to schedule a refresh');
    const old_drain = call._signaling.queue;
    await connectPeer();
    await old_drain;
    release();
    await assert.waitFor(() => finished, 'the retired user handler to settle');
    assert.deepEqual(samples, ['live', 'live finished', 'retired']);
  } finally {
    release?.();
  }
});

videoLoopbackTest('video messages report a shared rejected promise once per connection', async function(assert, fixture) {
  const { call, write } = fixture;
  let reject;
  const shared = new jsl._Promise((_resolve, fail) => { reject = fail; });
  const received = [];
  call.setOnMessage(value => {
    received.push(value);
    if(value < 2) return shared;
  });
  const frames = [0, 1, 2].map(data => JSON.stringify({ type: 'message', data }) + '\0');
  try {
    await write(frames.join(''));
    await assert.waitFor(() => received.length === 1, 'the first message to await the shared promise');
    reject(Error('Video call test shared message failure'));
    await assert.waitFor(() => received.length === 3, 'the connection to continue after the shared failure');
    assert.deepEqual(received, [0, 1, 2]);
  } finally {
    reject(Error('Video call test shared message failure'));
    await shared.catch(() => {});
  }
}, { expected_command_errors: [/Video call test shared message failure/] });

videoLoopbackTest('video signaling keeps draining when a real socket pause listener throws', async function(assert, fixture) {
  const { call, message } = fixture;
  const socket = call.server_socket;
  const messages = [];
  call.setOnMessage(value => messages.push(value));
  socket.once('pause', () => { throw Error('Signaling pause listener failed'); });
  // Deliver a single decoded chunk to isolate the video drain from the TCP receiver's own pause.
  call._processIncomingData('{"type":"message","data":1}\0', socket);
  const drain = call._signaling.queue;
  call._processIncomingData('{"type":"message","data":2}\0', socket);
  await drain;
  assert.deepEqual(messages, [1, 2]);
  assert.equal(socket.isPaused(), false);
  await message(3);
  await assert.waitFor(() => messages.length === 3, 'the real socket to deliver another message');
  assert.deepEqual(messages, [1, 2, 3]);
}, { expected_command_errors: [/Signaling pause listener failed/] });

videoLoopbackTest('ending a video call releases its active drain and drops messages queued behind it', async function(assert, fixture) {
  const { call, peer, preview, write } = fixture;
  const received = [];
  let release;
  const hold = new jsl._Promise(resolve => { release = resolve; });
  call.setOnMessage(value => { received.push(value); return hold; });
  try {
    await write(['active', 'queued'].map(data => JSON.stringify({ type: 'message', data }) + '\0').join(''));
    await assert.waitFor(() => received.length === 1 && call._signaling.frames.length === 1,
      'one video message to block the queued message');
    const draining = call._signaling.queue;
    await call.endCall();
    await draining;
    assert.deepEqual(received, ['active']);
    assert.equal(call._signaling, undefined);
    assert.equal(preview._closedSignal().aborted, true);
    await assert.waitFor(() => peer.destroyed, 'the native peer to close');
  } finally {
    release();
  }
});

videoLoopbackTest('video signaling releases a closed socket while its callback is pending even if close is not emitted', async function(assert, fixture) {
  const { call, write, observe, connectPeer } = fixture;
  const socket = call.server_socket;
  const seen = [];
  let reject_message, suppressed = 0;
  call.setOnMessage(value => {
    seen.push(value);
    return new jsl._Promise((_resolve, reject) => { reject_message = reject; });
  });
  observe(socket, 'emit', (proceed, event) => {
    if(event !== 'close') return proceed();
    suppressed++;
    return false;
  });
  try {
    await write(['first', 'queued'].map(data => JSON.stringify({ type: 'message', data }) + '\0').join(''));
    await assert.waitFor(() => reject_message && call._signaling.frames.length === 1, 'the first callback to block TCP delivery');
    const pending = call._signaling.queue;
    socket.destroy();
    await assert.waitFor(() => suppressed === 1 && !call._signaling, 'the real socket to retire without a close callback');
    await pending;
    assert.ok(!call._ended);
    assert.deepEqual(seen, ['first']);
    reject_message(Error('Retired video message callback failed'));
    const next = await connectPeer();
    call.setOnMessage(value => seen.push(value));
    await next.message('replacement');
    await assert.waitFor(() => seen.length === 2, 'the replacement peer to deliver a message');
    assert.deepEqual(seen, ['first', 'replacement']);
  } finally {
    reject_message?.(Error('Retired video message callback failed'));
  }
});

videoLoopbackTest('video signaling rejects an incomplete frame above its buffer limit', async function(assert, fixture) {
  const { call, write } = fixture;
  const signaling = call._signaling;
  const limit = call.constructor._max_signaling_units;
  await write('x'.repeat(limit));
  await assert.waitFor(() => signaling.buffer.length === limit, 'the incomplete frame to reach the limit');
  assert.ok(!call._ended);
  await write('x');
  await assert.waitFor(() => call._ended, 'the extra byte to retire the video call');
  await call.endCall();
  assert.equal(signaling.buffer, '');
  assert.equal(signaling.frames.length, 0);
}, { expected_command_errors: [/Video call signaling buffer limit exceeded/] });

videoLoopbackTest('video signaling bounds the number of pending frames in one received chunk', async function(assert, fixture) {
  const { call } = fixture;
  const signaling = call._signaling;
  // TCP may split a write. Supply one chunk explicitly to cover the frame count boundary.
  call._processIncomingData('0\0'.repeat(call.constructor._max_signaling_frames + 1), call.server_socket);
  assert.equal(call._ended, true);
  await call.endCall();
  assert.equal(signaling.frames.length, 0);
  assert.equal(signaling.frame_units, 0);
}, { expected_command_errors: [/Video call signaling buffer limit exceeded/] });

videoLoopbackTest('video signaling bounds early candidates received on a real socket', async function(assert, fixture) {
  const { call, write } = fixture;
  const signaling = call._signaling;
  const limit = call.constructor._max_early_candidates;
  const candidate = '{"type":"candidate","candidate":{}}\0';
  await write(candidate.repeat(limit));
  await assert.waitFor(() => signaling.candidates.length === limit, 'the early candidate buffer to fill');
  assert.ok(!call.peer_connection.remoteDescription);
  await write(candidate);
  await assert.waitFor(() => call._ended, 'an extra candidate to retire the video call');
  await call.endCall();
  assert.equal(signaling.candidates.length, 0);
  assert.equal(signaling.candidate_units, 0);
}, { expected_command_errors: [/Video call signaling buffer limit exceeded/] });

videoLoopbackTest('video signaling bounds writes when a native TCP peer stops reading', async function(assert, fixture) {
  const { call, peer } = fixture;
  const sender = call.server_socket;
  const limit = call.constructor._max_signaling_units;
  const text = '\u00e9'.repeat(512 * 1024);
  peer.pause();
  sender.cork();
  let queued = 0;
  for(let index = 0; index < 9 && !call._ended; index++) {
    call.sendMessage(text);
    queued = Math.max(queued, sender.writableLength);
  }
  assert.ok(queued > 0 && queued <= limit, 'Buffered ' + queued + ' bytes');
  assert.equal(call._ended, true);
  await call.endCall();
  assert.equal(sender.destroyed, true);
}, { expected_command_errors: [/Video call signaling buffer limit exceeded/] });

nativeVideoTest('video call retries an unanswered native TCP connection', async function(assert) {
  const { net } = jsl.inter.env;
  const attempts = [];
  const listener = net.createServer(socket => {
    const attempt = { socket, data: '' };
    attempts.push(attempt);
    socket.on('data', chunk => { attempt.data += String(chunk); });
    socket.on('error', () => {});
  });
  let client;
  try {
    await new jsl._Promise((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', resolve);
    });
    client = videoCall('client', null, null, null, '127.0.0.1', listener.address().port, { timeout: 600 });
    await assert.waitFor(() => attempts[0]?.data.includes('request-offer'), 'the first signaling request');
    const first_connection = client.tcp_client;
    const first_peer = client.peer_connection;
    await assert.waitFor(() => attempts[1]?.data.includes('request-offer'), 'a second request on a new native socket');
    assert.ok(client.tcp_client !== first_connection);
    assert.equal(first_peer.signalingState, 'closed');
    await assert.waitFor(() => attempts[0].socket.destroyed, 'the first peer to observe the retired socket');
    assert.equal(attempts[1].socket.destroyed, false);
    const received = [];
    client.setOnMessage(value => received.push(value));
    attempts[1].socket.write(JSON.stringify({ type: 'message', data: 'replacement' }) + '\0');
    await assert.waitFor(() => received.length > 0, 'a message on the replacement connection');
    assert.deepEqual(received, ['replacement']);
  } finally {
    await client?.endCall();
    for(const { socket } of attempts) socket.destroy();
    if(listener.listening) await new jsl._Promise(resolve => listener.close(resolve));
  }
});

videoLoopbackTest('video server sends a JSON frame to its native peer and ignores writes after disconnect', async function(assert, fixture) {
  const { call, frames, peer, connectPeer } = fixture;
  const payload = { text: 'synchronis?', sequence: 1 };
  call.sendMessage(payload);
  await assert.waitFor(() => frames.length === 1, 'the native peer to receive a complete signaling frame');
  assert.deepEqual(frames[0], { type: 'message', data: payload });
  peer.destroy();
  await assert.waitFor(() => !call._signaling, 'the first peer to retire');
  call.sendMessage('no destination');
  const next = await connectPeer();
  call.sendMessage('next');
  await assert.waitFor(() => next.frames.length === 1, 'the replacement peer to receive its frame');
  assert.deepEqual(next.frames, [{ type: 'message', data: 'next' }]);
});

nativeVideoTest('video client shows unhandled messages and clears the retry timer only after answering', async function(assert) {
  const { net } = jsl.inter.env;
  const listener = net.createServer();
  const remote_peer = new jsl.inter.RTCPeerConnection({});
  const frames = [];
  let socket, client, ice, partial = '', sent = 0;
  const send = frame => {
    const data = JSON.stringify(frame) + '\0';
    sent += Buffer.byteLength(data);
    return new jsl._Promise((resolve, reject) => socket.write(data, error => error ? reject(error) : resolve()));
  };
  remote_peer.onicecandidate = event => { ice ??= event.candidate; };
  remote_peer.createDataChannel('gui-signaling');
  listener.on('connection', connected => {
    socket = connected;
    socket.on('error', () => {});
    socket.on('data', chunk => {
      const parts = (partial + String(chunk)).split('\0');
      partial = parts.pop();
      for(const part of parts) frames.push(JSON.parse(part));
    });
  });
  try {
    await new jsl._Promise((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', resolve);
    });
    client = videoCall('client', null, null, null, '127.0.0.1', listener.address().port);
    await assert.waitFor(() => frames.some(frame => frame.type === 'request-offer'), 'the client to ask for an SDP offer');
    const timeout = client.connection_timeout;
    assert.ok(timeout !== undefined);
    const before_offer = { type: 'message', data: 'GUI video display before offer' };
    await send(before_offer);
    await assert.waitFor(() => client.tcp_client.com.bytesRead >= sent &&
      !client._signaling.queue, 'the message before the offer to drain');
    assert.equal(client.connection_timeout, timeout);

    await remote_peer.setLocalDescription(await remote_peer.createOffer());
    await send({ type: 'offer', sdp: remote_peer.localDescription });
    const answer = await assert.waitFor(() => frames.find(frame => frame.type === 'answer'), 'the live client to send its answer');
    await remote_peer.setRemoteDescription(answer.sdp);
    await assert.waitFor(() => client.connection_timeout === false, 'answering to clear the connection timeout');
    assert.equal(client.peer_connection.signalingState, 'stable');
    assert.equal(remote_peer.signalingState, 'stable');

    const valid_candidate = await assert.waitFor(() => ice, 'Chromium to gather a real local ICE candidate');
    await send({ type: 'candidate', candidate: valid_candidate });
    await send({ type: 'message', data: 'GUI video display after answer' });
    const received = [];
    await assert.waitFor(() => !client._signaling.queue && client.tcp_client.com.bytesRead >= sent,
      'the post-answer signaling frames to drain');
    client.setOnMessage(value => received.push(value));
    await send({ type: 'message', data: 'callback' });
    await assert.waitFor(() => received.includes('callback'), 'the caller callback to receive the next message');
  } finally {
    remote_peer.close();
    await client?.endCall();
    socket?.destroy();
    if(listener.listening) await new jsl._Promise(resolve => listener.close(resolve));
  }
}, { visible_messages: ['GUI video display before offer', 'GUI video display after answer'] });

videoLoopbackTest('video signaling waits for real remote SDP and reports an invalid candidate without losing later frames', async function(assert, fixture) {
  const { call, write, frames } = fixture;
  const remote_peer = new jsl.inter.RTCPeerConnection({});
  const seen = [];
  call.setOnMessage(value => seen.push(value));
  try {
    const candidate = { candidate: 'candidate:invalid', sdpMid: '0', sdpMLineIndex: 0 };
    await write(JSON.stringify({ type: 'candidate', candidate }) + '\0');
    await assert.waitFor(() => call._signaling.candidates.length === 1, 'an early candidate to wait for an SDP answer');
    assert.equal(call.peer_connection.remoteDescription, null);
    await write('{"type":"request-offer"}\0');
    const offer = await assert.waitFor(() => frames.find(frame => frame.type === 'offer'), 'a real WebRTC offer');
    await remote_peer.setRemoteDescription(offer.sdp);
    await remote_peer.setLocalDescription(await remote_peer.createAnswer());
    await write(JSON.stringify({ type: 'answer', sdp: remote_peer.localDescription }) + '\0' +
      '{"type":"message","data":"after-invalid-candidate"}\0');
    await assert.waitFor(() => seen.length === 1, 'the later message to arrive after applying SDP');
    assert.deepEqual(seen, ['after-invalid-candidate']);
    assert.equal(call.peer_connection.remoteDescription.type, 'answer');
    assert.equal(call._signaling.candidates.length, 0);
  } finally {
    remote_peer.close();
  }
}, { expected_command_errors: [/addIceCandidate/] });

videoLoopbackTest('a delayed real WebRTC offer cannot reach a replacement TCP peer', async function(assert, fixture) {
  const { call, write, frames, connectPeer, observe } = fixture;
  const original_peer = call.peer_connection;
  let release, created = false, delivered = false;
  const hold = new jsl._Promise(resolve => { release = resolve; });
  observe(original_peer, 'createOffer', async proceed => {
    const offer = await proceed();
    created = true;
    await hold;
    delivered = true;
    return offer;
  });
  try {
    await write('{"type":"request-offer"}\0');
    await assert.waitFor(() => created, 'Chromium to create the first real offer before it is delivered');
    const next = await connectPeer();
    assert.ok(call.peer_connection !== original_peer);
    assert.equal(original_peer.signalingState, 'closed');
    release();
    await assert.waitFor(() => delivered, 'the previously created offer to be delivered to the retired invocation');
    const received = [];
    call.setOnMessage(value => received.push(value));
    await next.message('new socket');
    await assert.waitFor(() => received.length === 1, 'the replacement socket to become active');
    assert.equal(frames.some(frame => frame.type === 'offer'), false);
    assert.equal(next.frames.some(frame => frame.type === 'offer'), false);
    await next.write('{"type":"request-offer"}\0');
    await assert.waitFor(() => next.frames.some(frame => frame.type === 'offer'), 'a fresh offer from the replacement peer');
  } finally {
    release();
  }
});

tests.add('ending a video call closes its loading preview and releases initialization immediately', async function(assert) {
  const { windows } = jsl.inter;
  const call = videoCall('client', null, null, null, '127.0.0.1', 0);
  const preview = call._preview;
  try {
    assert.ok(preview);
    assert.equal(preview.dom, undefined);
    const closing = call.endCall();
    assert.equal(call.endCall(), closing);
    await closing;
    assert.equal(preview._closedSignal().aborted, true);
    assert.equal(windows.getWindow(preview.wid), false);
    assert.equal(jsl.cleanup_registry.some(entry => entry.obj === call), false);
    assert.equal(call.peer_connection, undefined);
    assert.equal(call.tcp_client, undefined);
  } finally {
    await call.endCall();
  }
}, { tags: ['command-window', 'networking', 'videocall'] });

tests.add('video call cleanup waits for an already closing preview', async function(assert) {
  const { windows } = jsl.inter;
  const call = videoCall('client', null, null, null, '127.0.0.1', 0);
  const preview = call._preview;
  let closes = 0;
  const report = preview.onClosed.bind(preview);
  preview.onClosed = () => {
    closes++;
    return report();
  };
  try {
    const closing = call.endCall();
    assert.ok(jsl.cleanup_registry.some(entry => entry.obj === call));
    assert.equal(call.endCall(), closing);
    await jsl.doCleanup();
    await closing;
    assert.equal(closes, 1);
    assert.equal(preview._closedSignal().aborted, true);
    assert.equal(windows.getWindow(preview.wid), false);
    assert.equal(jsl.cleanup_registry.some(entry => entry.obj === call), false);
  } finally {
    await call.endCall();
  }
}, { tags: ['command-window', 'networking', 'videocall'] });

for(const action of ['deny', 'close']) {
  const name = action === 'deny' ?
    'a denied video media request closes its loaded preview' :
    'closing a video preview before media arrives stops its late tracks and skips signaling';
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name,
    fun: async function(assert, fixture, action) {
      const { windows } = jsl.inter;
      const channel = new BroadcastChannel(fixture);
      const events = [];
      channel.onmessage = event => events.push(event.data);
      const call = videoCall('client', 'webcam', 'fixture-camera', null, '127.0.0.1', 0);
      const preview = call._preview;
      try {
        const request = await assert.waitFor(() => events.find(event => event.type === 'requested'),
          'the actual video preview to request media');
        assert.equal(request.constraints.video.deviceId.exact, 'fixture-camera');
        assert.ok(preview.dom.getElementById('video'));
        if(action === 'deny') channel.postMessage('reject');
        else await windows.closeWindow(preview.wid);
        await assert.waitFor(() => call._ended, 'the video call to retire');
        await call.endCall();
        assert.equal(preview._closedSignal().aborted, true);
        assert.equal(windows.getWindow(preview.wid), false);
        assert.equal(call.peer_connection, undefined);
        assert.equal(call.tcp_client, undefined);
        assert.equal(call.local_stream, undefined);
        assert.equal(jsl.cleanup_registry.some(entry => entry.obj === call), false);
        if(action === 'close') {
          channel.postMessage('deliver');
          const delivery = await assert.waitFor(() => events.find(event => event.type === 'delivered'),
            'real Chromium video tracks to arrive after closing');
          assert.deepEqual(delivery.states, ['live', 'live']);
          await assert.waitFor(() => {
            channel.postMessage('states');
            return events.some(event => event.type === 'states' && event.states.every(state => state === 'ended'));
          }, 'both late Chromium video tracks to stop');
        }
      } finally {
        await call.endCall();
        channel.close();
      }
    },
    timeout_ms: 15000
  }, assert, fixtures['video-call-media'], action), {
    tags: ['gui', 'networking', 'videocall'], gui_overrides: ['video-call-media'], timeout_ms: 22000,
    expected_command_errors: action === 'deny' ? [/@videocall:/] : []
  });
}

for(const fault of [false, true]) {
  const name = fault ? 'video call releases its actual tracks and socket even when host cleanup throws' :
    'video call toggles real audio and video tracks and closes its native transport';
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name,
    fun: async function(assert, fixture, fault) {
      const { net } = jsl.inter.env;
      const channel = new BroadcastChannel(fixture);
      const events = [];
      channel.onmessage = event => events.push(event.data);
      const call = videoCall('server', 'webcam', 'fixture-camera', 'fixture-microphone', '127.0.0.1', 0);
      const preview = call._preview;
      let socket;
      try {
        const request = await assert.waitFor(() => events.find(event => event.type === 'requested'), 'the video call to request media');
        assert.equal(request.constraints.audio.deviceId.exact, 'fixture-microphone');
        channel.postMessage(fault ? 'fault' : 'deliver');
        await assert.waitFor(() => call.tcp_server?.active, 'the real media call to start its signaling server');
        socket = net.createConnection({ host: '127.0.0.1', port: call.tcp_server.server.address().port });
        socket.on('error', () => {});
        await assert.waitFor(() => call.server_socket, 'the native server to accept a real connection');
        const stream = call.local_stream;
        const audio = stream.getAudioTracks(), video = stream.getVideoTracks();
        assert.equal(audio.length, 1);
        assert.equal(video.length, 2);
        assert.ok(stream.active);
        call.toggleAudio(true);
        call.toggleVideo(true);
        assert.ok(audio.every(track => !track.enabled));
        assert.ok(video.every(track => !track.enabled));
        call.toggleAudio(false);
        call.toggleVideo(false);
        assert.ok(stream.getTracks().every(track => track.enabled));

        const closing = call.endCall();
        assert.equal(call.endCall(), closing);
        await closing;
        await assert.waitFor(() => socket.destroyed, 'the signaling connection to close');
        assert.equal(call.tcp_server.active, false);
        assert.equal(call.peer_connection.signalingState, 'closed');
        assert.equal(preview._closedSignal().aborted, true);
        assert.ok(stream.getTracks().every(track => track.readyState === 'ended'));
        assert.equal(jsl.cleanup_registry.some(entry => entry.obj === call), false);
        if(fault) {
          await assert.waitFor(() => events.filter(event => event.type === 'fault').length === 2,
            'both native cleanup faults to be exercised');
          assert.deepEqual(events.filter(event => event.type === 'fault').map(event => event.boundary), ['peer', 'track']);
        }
      } finally {
        socket?.destroy();
        await call.endCall();
        channel.close();
      }
    },
    timeout_ms: 15000
  }, assert, fixtures['video-call-media'], fault), {
    tags: ['gui', 'networking', 'videocall'], gui_overrides: ['video-call-media'], gui_requires: ['native-tcp'],
    timeout_ms: 22000, expected_command_errors: fault ? [/Video call cleanup failed/] : []
  });
}

/**
 * Adds a Command Window scenario requiring desktop TCP signaling.
 * @param {string} name Scenario name.
 * @param {Function} fun Scenario body.
 * @param {Object} [options] Expected diagnostics.
 * @returns {void}
 */
function nativeVideoTest(name, fun, { visible_messages = [], ...options } = {}) {
  tests.add(name, async assert => {
    const { main } = gui_test_app;
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name, fun, timeout_ms: 20000 }, assert);
    if(visible_messages.length) {
      await main.waitFor(expected => {
        const entries = [...document.querySelectorAll('#command-window-messages .data-in')];
        return expected.every(value => entries.some(entry => entry.textContent.includes(value)));
      }, 'the video messages to appear in the visible Command Window', 3000, visible_messages);
    }
  }, { tags: ['gui', 'networking', 'videocall'], gui_requires: ['native-tcp'], timeout_ms: 25000, ...options });
}

nativeVideoTest('video server releases its preview when its native signaling port is occupied', async function(assert) {
  const { net } = jsl.inter.env;
  const occupied = net.createServer();
  let call;
  try {
    await new jsl._Promise((resolve, reject) => {
      occupied.once('error', reject);
      occupied.listen(0, '127.0.0.1', resolve);
    });
    call = videoCall('server', null, null, null, '127.0.0.1', occupied.address().port);
    const preview = call._preview;
    await assert.waitFor(() => call._ended, 'the bind conflict to retire the video call');
    await call.endCall();
    assert.equal(preview._closedSignal().aborted, true);
    assert.equal(call.peer_connection.signalingState, 'closed');
    assert.equal(call.local_stream, undefined);
    assert.equal(call.tcp_server.active, false);
    assert.equal(jsl.cleanup_registry.some(entry => entry.obj === call), false);
    assert.equal(occupied.listening, true);
  } finally {
    await call?.endCall();
    if(occupied.listening) await new jsl._Promise(resolve => occupied.close(resolve));
  }
}, { expected_command_errors: [/EADDRINUSE/] });

nativeVideoTest('video calls negotiate with real WebRTC peers, exchange UTF-8, and reconnect on loopback', async function(assert) {
  const options = { timeout: 1600 };
  const server = videoCall('server', null, null, null, '127.0.0.1', 0, options);
  const server_preview = server._preview;
  let client, client_preview, release;
  try {
    await assert.waitFor(() => server.tcp_server?.active, 'the native signaling listener');
    const { port } = server.tcp_server.server.address();
    client = videoCall('client', null, null, null, '127.0.0.1', port, options);
    client_preview = client._preview;
    await assert.waitFor(() => server.peer_connection?.remoteDescription?.type === 'answer' &&
      client.peer_connection?.localDescription?.type === 'answer', 'both real WebRTC descriptions to be exchanged');
    assert.equal(client.peer_connection.remoteDescription.type, 'offer');
    const received = [];
    const hold = new jsl._Promise(resolve => { release = resolve; });
    server.setOnMessage(async value => {
      received.push(value);
      if(received.length === 1) await hold;
    });
    client.sendMessage('caf\u00e9');
    await assert.waitFor(() => received.length === 1 && server.server_socket.isPaused(), 'a client message to pause the real socket');
    client.sendMessage('next');
    release();
    await assert.waitFor(() => received.length === 2 && !server.server_socket.isPaused(), 'the peer to resume delivering messages');
    assert.deepEqual(received, ['caf\u00e9', 'next']);

    const reply = [];
    client.setOnMessage(value => reply.push(value));
    server.sendMessage('r\u00e9ponse');
    await assert.waitFor(() => reply.length === 1, 'the server reply to reach the real client');
    assert.deepEqual(reply, ['r\u00e9ponse']);

    const blocked = new jsl._Promise(resolve => { release = resolve; });
    server.setOnMessage(value => { received.push(value); return blocked; });
    client.sendMessage('pending during close');
    await assert.waitFor(() => received.length === 3, 'a message to hold the server drain open');
    const draining = server._signaling.queue;
    const previous_socket = server.server_socket;
    const previous_peer = client.peer_connection;
    previous_socket.destroy();
    await assert.waitFor(() => !server._signaling, 'the closed native socket to retire its signaling state');
    await draining;
    release();
    assert.deepEqual(received, ['caf\u00e9', 'next', 'pending during close']);
    assert.ok(!server._ended);
    await assert.waitFor(() => server.server_socket !== previous_socket &&
      client.peer_connection !== previous_peer && server.peer_connection.remoteDescription?.type === 'answer',
      'the established client to reconnect and negotiate fresh SDP', 8000);
    assert.equal(previous_peer.signalingState, 'closed');
    server.setOnMessage(value => received.push(value));
    client.sendMessage('reconnected');
    await assert.waitFor(() => received.at(-1) === 'reconnected', 'the reconnected client to deliver a message');
  } finally {
    release?.();
    await jsl._Promise.all([client?.endCall(), server.endCall()]);
  }
  assert.ok([client_preview, server_preview].every(preview => preview._closedSignal().aborted));
  assert.equal(client.peer_connection.signalingState, 'closed');
  assert.equal(server.peer_connection.signalingState, 'closed');
  assert.equal(server.tcp_server.active, false);
});

exports.MODULE_TESTS = tests;
