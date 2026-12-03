/**
 * @file JSLAB networking videocall submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for networking videocall test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER {

  /**
   * Creates videocall harness.
   * @returns {Object}
   */
  static createVideocallHarness() {
    var clear_timeout_calls = [];
    var disp_calls = [];

    var jsl = {
      inter: {
        clearTimeoutIf: function(value) {
          clear_timeout_calls.push(value);
          return undefined;
        },
        disp: function(message) {
          disp_calls.push(message);
        }
      }
    };

    var call = Object.create(PRDC_JSLAB_VIDEOCALL.prototype);
    call.jsl = jsl;
    call._resetSignaling();
    call.is_initiator = false;
    call.connection_timeout = 42;

    return { call, clear_timeout_calls, disp_calls };
  }

  /**
   * Waits for an asynchronous change in the native video call.
   * @param {Object} runtime Owning JSLAB runtime.
   * @param {Function} predicate Detects the expected change.
   * @param {string} failure Error if the change does not occur.
   * @returns {Promise<void>}
   */
  static async waitForNativeCall(runtime, predicate, failure) {
    const deadline = Date.now() + 7000;
    while(!predicate()) {
      if(Date.now() >= deadline) throw Error(failure);
      await new runtime._Promise(resolve => runtime._setTimeout(resolve, 20));
    }
  }
}


const { PRDC_JSLAB_VIDEOCALL } = require('../networking-videocall');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('video signaling preserves UTF-8 and parses JSON frames across chunks', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  var messages = [];
  harness.call._handleSignalingMessage = function(msg) {
    messages.push(msg);
  };

  const first = Buffer.from('{"type":"message","data":"Aé"}\0{"type":"candidate","candidate":');
  const split = first.indexOf(Buffer.from('é')) + 1;
  harness.call._processIncomingData(first.subarray(0, split));
  harness.call._processIncomingData(first.subarray(split));
  harness.call._processIncomingData(Buffer.from('7}\0'));
  await harness.call._signaling.queue;

  assert.equal(messages.length, 2);
  assert.equal(messages[0].type, 'message');
  assert.equal(messages[0].data, 'Aé');
  assert.equal(messages[1].type, 'candidate');
  assert.equal(messages[1].candidate, 7);
  assert.equal(harness.call._signaling.buffer, '');
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video signaling shares one drain and pauses reads while an async message is pending', async function(assert) {
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const messages = [];
  const errors = [];
  call.jsl.inter.eval = { reportAsyncError: error => errors.push(error.message) };
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  call.setOnMessage(async value => {
    messages.push(value);
    if(value === 0) await hold;
    if(value === 50) throw Error('message handler failed');
  });
  const socket = { pauses: 0, resumes: 0, pause() { this.pauses++; }, resume() { this.resumes++; } };
  call._processIncomingData('{"type":"message","data":0}\0', socket);
  const drain = call._signaling.queue;
  for(let i = 1; i <= 100; i++) {
    call._processIncomingData(JSON.stringify({ type: 'message', data: i }) + '\0', socket);
    assert.ok(call._signaling.queue === drain);
  }
  await Promise.resolve();
  assert.deepEqual(messages, [0]);
  assert.equal(call._signaling.frames.length, 100);
  assert.equal(socket.pauses, 1);
  release();
  await drain;
  assert.deepEqual(messages, Array.from({ length: 101 }, (_, i) => i));
  assert.equal(socket.resumes, 1);
  assert.deepEqual(errors, ['message handler failed']);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video messages refresh the workspace before and after awaiting a live handler', async function(assert) {
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const { jsl } = call;
  const samples = [];
  let value, release;
  jsl.ready = true;
  jsl._scheduleActivityWorkspaceRefresh = () => samples.push(value);
  call.setOnMessage(async input => {
    value = input;
    await new Promise(resolve => { release = resolve; });
    value = input + ' finished';
  });

  call._processIncomingData('{"type":"message","data":"live"}\0');
  const live = call._signaling.queue;
  try {
    assert.deepEqual(samples, ['live']);
  } finally {
    release();
    await live;
  }
  assert.deepEqual(samples, ['live', 'live finished']);

  call._processIncomingData('{"type":"message","data":"retired"}\0');
  const retired = call._signaling.queue;
  call._resetSignaling();
  release();
  await retired;
  await new Promise(setImmediate);
  assert.deepEqual(samples, ['live', 'live finished', 'retired']);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video messages report a shared rejected promise once per connection', async function(assert) {
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const reports = [];
  const received = [];
  const failure = new Error('Shared video message failure');
  const shared = Promise.reject(failure);
  shared.catch(() => {});
  call.jsl.inter.eval = { reportAsyncError: error => reports.push(error) };
  call.setOnMessage(message => {
    received.push(message);
    return shared;
  });

  const messages = Array.from({ length: 128 }, (_, index) => index);
  call._processIncomingData(messages.map(data => JSON.stringify({ type: 'message', data }) + '\0').join(''));
  await call._signaling.queue;
  assert.deepEqual(received, messages);
  assert.equal(reports.length, 1);
  assert.equal(reports[0], failure);

  call._resetSignaling();
  call._processIncomingData('{"type":"message","data":128}\0');
  await call._signaling.queue;
  assert.equal(received.at(-1), 128);
  assert.equal(reports.length, 2);
  assert.equal(reports[1], failure);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video signaling keeps draining when a socket pause listener throws', async function(assert) {
  const { Socket } = require('node:net');
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const errors = [], messages = [];
  call.jsl.inter.eval = { reportAsyncError: error => errors.push(error.message) };
  call.setOnMessage(value => messages.push(value));
  const socket = new Socket();
  socket.once('pause', () => { throw Error('Signaling pause listener failed'); });
  try {
    call._processIncomingData('{"type":"message","data":1}\0', socket);
    const drain = call._signaling.queue;
    call._processIncomingData('{"type":"message","data":2}\0', socket);
    await drain;
    assert.deepEqual(messages, [1, 2]);
    assert.deepEqual(errors, ['Signaling pause listener failed']);
    assert.equal(socket.isPaused(), false);
    socket.pause();
    call._processIncomingData('{"type":"message","data":3}\0', socket);
    await call._signaling.queue;
    assert.deepEqual(messages, [1, 2, 3]);
    assert.equal(socket.isPaused(), true);
  } finally {
    socket.destroy();
    call.endCall();
  }
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('ending a video call releases its active drain and drops messages queued behind it', async function(assert) {
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const messages = [];
  const errors = [];
  call.jsl.inter.eval = { reportAsyncError: error => errors.push(error.message) };
  let release, internal_drain;
  const original_drain = call._drainSignaling.bind(call);
  call._drainSignaling = (...args) => { internal_drain = original_drain(...args); return internal_drain; };
  call._handleSignalingMessage = message => {
    messages.push(message.type);
    return new Promise((_resolve, reject) => { release = reject; });
  };
  call._processIncomingData('{"type":"started"}\0{"type":"queued"}\0');
  const retiring = call._signaling;
  const drain = retiring.queue;
  await Promise.resolve();
  assert.deepEqual(messages, ['started']);
  call.endCall();
  await drain;
  assert.equal(retiring.frames.length, 0);
  const stopped = await Promise.race([
    internal_drain.then(() => true), new Promise(resolve => setImmediate(() => resolve(false)))
  ]);
  assert.equal(stopped, true);
  release(Error('Retired WebRTC operation failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(messages, ['started']);
  assert.deepEqual(errors, []);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video signaling releases a closed socket while its callback is pending, including without a close event', async function(assert) {
  const { EventEmitter } = require('node:events');
  const afterTurn = require('node:timers/promises').setImmediate;
  for(const initiator of [false, true]) {
    const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
    const socket = Object.assign(new EventEmitter(), { closed: false });
    const seen = [], reports = [];
    let reject_message, receive, check_closed, cleared = 0;
    call.jsl._setInterval = check => { check_closed = check; return 1; };
    call.jsl._clearInterval = () => { cleared++; };
    const transport = { com: socket, setOnData(callback) { receive = callback; }, write() {}, close() {} };
    call.is_initiator = initiator;
    call._startConnectionTimeout = () => {};
    call.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
    call.setOnMessage(message => {
      seen.push(message);
      return new Promise((_resolve, reject) => { reject_message = reject; });
    });
    if(initiator) {
      call.tcp_server = transport;
      call._setupServerSocketHandlers(socket);
    } else {
      call.tcp_client = transport;
      call._setupClientHandlers();
    }
    const frames = Buffer.from('{"type":"message","data":"first"}\0{"type":"message","data":"queued"}\0');
    if(initiator) receive(socket, frames);
    else receive(frames);
    const pending = call._signaling.queue;
    try {
      socket.closed = true;
      if(initiator) check_closed();
      else socket.emit('close');
      assert.equal(await Promise.race([pending.then(() => true), afterTurn(false)]), true);
      assert.equal(call._ended, undefined);
      assert.equal(call._signaling, undefined);
    } finally {
      call.endCall();
      reject_message(Error('Retired signaling callback failed'));
      await afterTurn();
    }
    assert.deepEqual(seen, ['first']);
    assert.deepEqual(reports, []);
    assert.equal(socket.listenerCount('close'), 0);
    assert.equal(cleared, 1);
  }
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video signaling limits incomplete frames, pending messages, and early candidates', async function(assert) {
  const message = '{"type":"message","data":0}\0';
  const candidate = '{"type":"candidate","candidate":{}}\0';
  const cases = [
    ['x'.repeat(PRDC_JSLAB_VIDEOCALL._max_signaling_units), 'x'],
    ['', message.repeat(PRDC_JSLAB_VIDEOCALL._max_signaling_frames + 1)],
    ['', candidate.repeat(PRDC_JSLAB_VIDEOCALL._max_early_candidates + 1)]
  ];
  for(const [prefix, overflow] of cases) {
    const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
    const errors = [];
    call.jsl.inter.eval = { reportAsyncError: error => errors.push(error) };
    call.peer_connection = { close() {} };
    const signaling = call._signaling;
    call._processIncomingData(prefix);
    assert.ok(!call._ended);
    call._processIncomingData(overflow);
    await signaling.queue;
    assert.equal(call._ended, true);
    assert.equal(signaling.buffer, '');
    assert.equal(signaling.frames.length, 0);
    assert.equal(signaling.candidates.length, 0);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].name, 'RangeError');
  }
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video signaling bounds writes when a TCP peer stops reading', async function(assert) {
  const net = require('node:net');
  const { once } = require('node:events');
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const server = net.createServer({ pauseOnConnect: true });
  const errors = [];
  const data = '\u00e9'.repeat(512 * 1024);
  let receiver, sender, largest_queue = 0;
  call.jsl.inter.eval = { reportAsyncError: error => errors.push(error) };
  try {
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    const accepted = once(server, 'connection');
    sender = net.createConnection(server.address().port, '127.0.0.1');
    const connected = once(sender, 'connect');
    [receiver] = await accepted;
    await connected;
    // Hold writes locally so the test does not depend on OS socket buffer sizes.
    sender.cork();
    call.tcp_client = {
      com: sender,
      write: payload => {
        sender.write(payload);
        largest_queue = Math.max(largest_queue, sender.writableLength);
      },
      close: () => sender.destroy()
    };
    for(let index = 0; index < 12; index++) call.sendMessage(data);

    assert.ok(largest_queue > 0 && largest_queue <= PRDC_JSLAB_VIDEOCALL._max_signaling_units,
      'Queued ' + largest_queue + ' bytes');
    assert.equal(call._ended, true);
    assert.equal(sender.destroyed, true);
    assert.deepEqual(errors.map(error => error.name), ['RangeError']);
  } finally {
    sender?.destroy();
    receiver?.destroy();
    if(server.listening) await new Promise(resolve => server.close(resolve));
  }
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video call retries an unanswered TCP connection and ignores callbacks from older attempts', async function(assert) {
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const clients = [];
  const timers = new Map();
  const messages = [];
  let sequence = 0;
  call.jsl.inter.setTimeout = callback => {
    timers.set(++sequence, callback);
    return sequence;
  };
  call.jsl.inter.clearTimeoutIf = id => { timers.delete(id); };
  call.jsl.inter.networking = {
    tcp(_host, _port, connect) {
      const client = {
        com: {}, connect, sent: [],
        setOnData(callback) { this.receive = callback; },
        write(data) { this.sent.push(data); },
        close() { this.closed = true; }
      };
      clients.push(client);
      return client;
    }
  };
  call._handleSignalingMessage = message => messages.push(message);
  call._createPeerConnection = () => {};

  call._connectClient();
  assert.equal(timers.size, 1);
  const expire = timers.get(call.connection_timeout);
  timers.delete(call.connection_timeout);
  expire();
  assert.equal(clients.length, 2);
  assert.equal(clients[0].closed, true);
  clients[0].connect();
  assert.equal(clients[0].sent.length, 0);
  clients[1].connect();
  assert.equal(clients[1].sent.length, 1);
  assert.equal(timers.size, 1);

  clients[1].receive(Buffer.from('{"type":"message","data":"partial'));
  const retry = timers.get(call.connection_timeout);
  timers.delete(call.connection_timeout);
  retry();
  assert.equal(clients[1].closed, true);
  clients[1].receive(Buffer.from('"}\0'));
  clients[2].connect();
  clients[2].receive(Buffer.from('{"type":"message","data":"current"}\0'));
  await call._signaling.queue;
  assert.deepEqual(messages, [{type: 'message', data: 'current'}]);

  const stopped_timer = timers.get(call.connection_timeout);
  call.endCall();
  stopped_timer();
  clients[2].receive(Buffer.from('{"type":"message","data":"late"}\0'));
  call.sendMessage('late');
  assert.equal(timers.size, 0);
  assert.equal(clients.length, 3);
  assert.equal(clients[2].closed, true);
  assert.equal(clients[2].sent.length, 1);
  assert.equal(messages.length, 1);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('an established video client retries when its signaling socket closes', async function(assert) {
  const { EventEmitter } = require('node:events');
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const timers = new Map();
  const clients = [];
  let sequence = 0;
  call.jsl.inter.setTimeout = fn => { timers.set(++sequence, fn); return sequence; };
  call.jsl.inter.clearTimeoutIf = id => { timers.delete(id); return false; };
  call.jsl.inter.networking = { tcp(_host, _port, connect) {
    const com = new EventEmitter();
    const client = { com, connect, write() {}, setOnData() {}, close: () => com.emit('close') };
    clients.push(client);
    return client;
  } };
  call._createPeerConnection = () => {};
  call._setRemoteDescription = async () => {};
  call._answerCall = async () => {};
  try {
    call._connectClient();
    clients[0].connect();
    await call._handleSignalingMessage({ type: 'offer' });
    assert.equal(timers.size, 0);
    clients[0].com.emit('close');
    assert.equal(timers.size, 1);
    const id = call.connection_timeout;
    const retry = timers.get(id);
    timers.delete(id);
    retry();
    assert.equal(clients.length, 2);
    assert.equal(timers.size, 1);
    clients[0].com.emit('close');
    assert.equal(timers.size, 1);
  } finally {
    await call.endCall();
  }
  assert.equal(timers.size, 0);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('_sendSignalingMessage routes signaling payload to server/client transport', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  var server_writes = [];
  var client_writes = [];

  harness.call.is_initiator = true;
  harness.call.server_socket = { sid: 1 };
  harness.call.tcp_server = {
    write: function(socket, payload) {
      server_writes.push([socket, payload]);
    }
  };
  harness.call._sendSignalingMessage({ type: 'ping' });
  assert.equal(server_writes.length, 1);
  assert.equal(server_writes[0][0].sid, 1);
  assert.ok(server_writes[0][1].toString().endsWith('\0'));

  harness.call.is_initiator = false;
  harness.call.tcp_client = {
    com: {},
    write: function(payload) {
      client_writes.push(payload);
    }
  };
  harness.call._sendSignalingMessage({ type: 'pong' });
  assert.equal(client_writes.length, 1);
  assert.ok(client_writes[0].toString().includes('"type":"pong"'));
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('_handleSignalingMessage executes expected signaling actions', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  var started = 0;
  var answered = 0;
  var remote_set = [];
  var candidates = [];
  var on_message = [];

  harness.call._startCall = async function() {
    started += 1;
  };
  harness.call._answerCall = async function() {
    answered += 1;
  };
  harness.call.peer_connection = {
    setRemoteDescription: async function(sdp) {
      this.remoteDescription = sdp;
      remote_set.push(sdp);
    },
    addIceCandidate: function(candidate) {
      candidates.push(candidate);
    }
  };

  harness.call.is_initiator = true;
  await harness.call._handleSignalingMessage({ type: 'request-offer' });
  assert.equal(started, 1);

  harness.call.is_initiator = false;
  harness.call.connection_timeout = 77;
  await harness.call._handleSignalingMessage({ type: 'message', data: 'before offer' });
  assert.equal(harness.call.connection_timeout, 77);
  assert.equal(harness.clear_timeout_calls.length, 0);
  await harness.call._handleSignalingMessage({ type: 'offer', sdp: { sdp: 'offer' } });
  assert.equal(answered, 1);
  assert.equal(remote_set.length, 1);
  assert.equal(harness.clear_timeout_calls.length > 0, true);

  harness.call.is_initiator = true;
  await harness.call._handleSignalingMessage({ type: 'answer', sdp: { sdp: 'answer' } });
  assert.equal(remote_set.length, 2);

  await harness.call._handleSignalingMessage({ type: 'candidate', candidate: { c: 1 } });
  assert.deepEqual(candidates, [{ c: 1 }]);

  harness.call._onMessage = function(data) {
    on_message.push(data);
  };
  await harness.call._handleSignalingMessage({ type: 'message', data: 'hello' });
  assert.deepEqual(on_message, ['hello']);

  delete harness.call._onMessage;
  await harness.call._handleSignalingMessage({ type: 'message', data: 'fallback' });
  assert.deepEqual(harness.disp_calls, ['before offer', 'fallback']);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video signaling waits for remote SDP and reports candidate failures without losing later frames', async function(assert) {
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const events = [];
  const errors = [];
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  const remote_ready = new Promise(resolve => { release = resolve; });
  call.jsl.inter.eval = { reportAsyncError: error => errors.push(error.message) };
  call.tcp_client = { com: {}, write: data => events.push(JSON.parse(data.slice(0, -1)).type) };
  call.peer_connection = {
    async setRemoteDescription(sdp) {
      events.push('remote SDP started');
      entered();
      await remote_ready;
      this.remoteDescription = sdp;
      events.push('remote SDP ready');
    },
    async addIceCandidate(name) {
      events.push(name);
      if(name === 'invalid candidate') throw Error(name);
    },
    async createAnswer() { return { type: 'answer' }; },
    async setLocalDescription(sdp) { this.localDescription = sdp; }
  };
  call._processIncomingData(Buffer.from('{"type":"candidate","candidate":"early"}\0{"type":"offer","sdp":{}}\0'));
  await started;
  call._processIncomingData(Buffer.from('{"type":"candidate","candidate":"invalid candidate"}\0{"type":"candidate","candidate":"late"}\0'));
  assert.deepEqual(events, ['remote SDP started']);
  release();
  await call._signaling.queue;
  assert.deepEqual(events, ['remote SDP started', 'remote SDP ready', 'early', 'answer', 'invalid candidate', 'late']);
  assert.deepEqual(errors, ['invalid candidate']);
  assert.equal(call.connection_timeout, undefined);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('a delayed WebRTC offer cannot reach a replacement TCP peer', async function(assert) {
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  call.is_initiator = true;
  let receive, release, entered;
  const writes = [];
  const started = new Promise(resolve => { entered = resolve; });
  const previous = {
    createOffer() {
      entered();
      return new Promise(resolve => { release = resolve; });
    },
    setLocalDescription() { throw Error('The old peer received a stale description'); },
    close() { this.closed = true; }
  };
  const replacement = {
    async createOffer() { return { sdp: 'replacement' }; },
    async setLocalDescription(sdp) { this.localDescription = sdp; }
  };
  const peers = [previous, replacement];
  call.jsl.inter.RTCPeerConnection = function() { return peers.shift(); };
  call.tcp_server = {
    setOnData(callback) { receive = callback; },
    write(socket, data) { writes.push([socket.name, JSON.parse(data.slice(0, -1))]); }
  };
  const first = { name: 'first', destroy() { this.destroyed = true; } };
  const second = { name: 'second' };
  call._createPeerConnection();
  call._setupServerSocketHandlers(first);
  receive(first, Buffer.from('{"type":"request-offer"}\0'));
  const pending = call._signaling.queue;
  await started;
  call._setupServerSocketHandlers(second);
  assert.equal(first.destroyed, true);
  assert.equal(previous.closed, true);
  await pending;
  receive(second, Buffer.from('{"type":"request-offer"}\0'));
  await call._signaling.queue;
  previous.onicecandidate({ candidate: 'stale' });
  release({ sdp: 'stale' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, [['second', { type: 'offer', sdp: { sdp: 'replacement' } }]]);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('toggleAudio/toggleVideo and endCall manage streams and transports', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  var audio_track = { enabled: true, stop_calls: 0, stop: function() {
    this.stop_calls += 1;
  } };
  var video_track = { enabled: true, stop_calls: 0, stop: function() {
    this.stop_calls += 1;
  } };
  var peer_closed = 0;
  var server_closed = 0;
  var client_closed = 0;

  harness.call.local_stream = {
    getAudioTracks: function() {
      return [audio_track];
    },
    getVideoTracks: function() {
      return [video_track];
    },
    getTracks: function() {
      return [audio_track, video_track];
    }
  };
  harness.call.remote_stream = {
    getTracks: function() {
      return [{ stop_calls: 0, stop: function() {
        this.stop_calls += 1;
      } }];
    }
  };
  harness.call.peer_connection = {
    close: function() {
      peer_closed += 1;
    }
  };
  harness.call.tcp_server = { close: function() {
    server_closed += 1;
  } };
  harness.call.tcp_client = { close: function() {
    client_closed += 1;
  } };

  harness.call.toggleAudio(true);
  assert.equal(audio_track.enabled, false);
  harness.call.toggleVideo(true);
  assert.equal(video_track.enabled, false);

  harness.call.is_initiator = false;
  harness.call.connection_timeout = 99;
  harness.call.endCall();
  assert.equal(peer_closed, 1);
  assert.equal(server_closed, 1);
  assert.equal(client_closed, 1);
  assert.ok(audio_track.stop_calls > 0);
  assert.ok(video_track.stop_calls > 0);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('ending a video call closes its loading preview and releases initialization immediately', async function(assert) {
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  let finish_ready, closes = 0;
  const lifetime = new AbortController();
  const preview = {
    _closedSignal: () => lifetime.signal,
    ready: new Promise(resolve => { finish_ready = resolve; }),
    close() { closes++; },
    get context() { assert.fail('A retired preview was initialized'); }
  };
  call.jsl.inter.windows = { openWindow: () => 1, getWindow: () => preview };
  const opening = call._init();
  call.endCall();
  const settled = await Promise.race([opening.then(() => true), new Promise(setImmediate)]);
  finish_ready();
  await opening;
  call.endCall();
  assert.equal(settled, true);
  assert.equal(closes, 1);
  assert.equal(call.peer_connection, undefined);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video call cleanup waits for an already closing preview', async function(assert) {
  const { call: fixture } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const { jsl } = fixture;
  const cleanups = new Set();
  let finish, closed = 0;
  const native_close = new Promise(resolve => { finish = resolve; });
  const lifetime = new AbortController();
  const preview = { ready: new Promise(() => {}), _closedSignal: () => lifetime.signal,
    close() { closed++; return native_close; } };
  jsl.addForCleanup = (_owner, callback) => {
    cleanups.add(callback);
    return () => cleanups.delete(callback);
  };
  jsl.inter.windows = { openWindow: () => 1, getWindow: () => preview };
  const call = new PRDC_JSLAB_VIDEOCALL(jsl, 'client', null, null, null, '127.0.0.1', 0);
  const closing = call.endCall();
  try {
    assert.equal(closed, 1);
    assert.equal(cleanups.size, 1);
    const [cleanup] = cleanups;
    let settled = false;
    const shutdown = Promise.resolve(cleanup()).then(() => { settled = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false);
    finish();
    await Promise.all([closing, shutdown]);
    assert.equal(closed, 1);
    assert.equal(cleanups.size, 0);
  } finally {
    finish();
    await closing;
  }
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('a video call that fails after its preview loads closes that preview', async function(assert) {
  const { call: fixture } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const { jsl } = fixture;
  const failure = Error('Peer connection could not start');
  const video = { style: {} };
  const released = [];
  const lifetime = new AbortController();
  const preview = {
    ready: Promise.resolve(),
    _closedSignal: () => lifetime.signal,
    context: { setTitle() {}, document: { body: { innerHTML: '' }, getElementById: () => video } },
    close() { released.push('preview'); lifetime.abort(); this.onClosed?.(); }
  };
  jsl.addForCleanup = () => () => released.push('cleanup');
  jsl.inter.windows = { openWindow: () => 1, getWindow: () => preview };
  jsl.inter.lang = { currentString: () => 'Video' };

  /** Represents a stream whose track must be stopped during failed startup. */
  class PRDC_JSLAB_TEST_VIDEO_MEDIA_STREAM {

    /**
     * Provides the track owned by the test stream.
     * @returns {Object[]} Media tracks.
     */
    getTracks() { return [{ stop() { released.push('track'); } }]; }
  }

  /** Simulates a failure after the preview and stream have been initialized. */
  class PRDC_JSLAB_TEST_FAILING_PEER_CONNECTION {

    /** Throws the injected startup error. */
    constructor() { throw failure; }
  }

  jsl.inter.MediaStream = PRDC_JSLAB_TEST_VIDEO_MEDIA_STREAM;
  jsl.inter.RTCPeerConnection = PRDC_JSLAB_TEST_FAILING_PEER_CONNECTION;
  const errors = [];
  jsl.inter.eval = { reportAsyncError: error => errors.push(error) };
  const call = new PRDC_JSLAB_VIDEOCALL(jsl, 'client', null, null, null, '127.0.0.1', 0);
  await new Promise(setImmediate);
  call.endCall();
  assert.deepEqual(released, ['track', 'preview', 'cleanup']);
  assert.deepEqual(errors, [failure]);
  assert.equal(video.srcObject, null);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('Closing a video call while media is pending stops late tracks and skips signaling', async function(assert) {
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const video = { style: {} };
  let stop_count = 0;
  const errors = [];
  let unregister_count = 0;
  let resolve_media;
  let media_requested;
  const requested = new Promise(resolve => { media_requested = resolve; });
  const lifetime = new AbortController();
  const preview = {
    ready: Promise.resolve(),
    _closedSignal: () => lifetime.signal,
    context: { setTitle() {}, document: { body: { innerHTML: '' }, getElementById: () => video } }
  };
  call.jsl.inter.windows = { openWindow: () => 1, getWindow: () => preview };
  call.jsl.inter.lang = { currentString: () => 'Video' };
  call.jsl.inter.eval = { reportAsyncError: error => errors.push(error) };
  call.jsl.inter.env = { navigator: { mediaDevices: {
    getUserMedia() {
      media_requested();
      return new Promise(resolve => { resolve_media = resolve; });
    }
  } } };
  call.opts = {};
  call.video_source_type = 'webcam';
  call.video_id = 'fixture-camera';
  call._unregister_cleanup = () => { unregister_count++; };
  const initialization = call._init();
  await requested;
  let close_notifications = 0;
  preview.onClosed = () => { close_notifications++; };
  lifetime.abort();
  preview.onClosed();
  const settled = await Promise.race([
    initialization.then(() => true),
    new Promise(resolve => setImmediate(() => resolve(false)))
  ]);
  if(!settled) call.endCall();
  const failure = Error('camera track failed to stop');
  resolve_media({ getTracks: () => [
    { stop() { throw failure; } },
    { stop() { stop_count++; } }
  ] });
  await initialization;
  assert.equal(close_notifications, 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, true);
  call.endCall();
  assert.equal(stop_count, 1);
  assert.deepEqual(errors, [failure]);
  assert.equal(call.local_stream, undefined);
  assert.equal(unregister_count, 1);
  assert.equal(call.peer_connection, undefined);
  assert.equal(call.tcp_client, undefined);
}, { tags: ['unit', 'networking', 'videocall'] });

tests.add('video call shutdown releases every resource when a cleanup step throws', function(assert) {
  const { call } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.createVideocallHarness();
  const failure = Error('peer was already closed');
  const trackFailure = Error('camera track failed to stop');
  const released = [];
  const errors = [];
  call.jsl.inter.eval = { reportAsyncError: error => errors.push(error) };
  call.tcp_client = { close() { released.push('client'); } };
  call.tcp_server = { close() { released.push('server'); } };
  call.peer_connection = { close() { throw failure; } };
  call.local_stream = { getTracks: () => [
    { stop() { throw trackFailure; } },
    { stop() { released.push('local track'); } }
  ] };
  call.remote_stream = { getTracks: () => [{ stop() { released.push('remote track'); } }] };
  const video = call.dom = { srcObject: call.remote_stream };
  call.endCall();
  call.endCall();
  assert.deepEqual(released, ['server', 'client', 'local track', 'remote track']);
  assert.equal(video.srcObject, null);
  assert.equal(errors.length, 1);
  assert.deepEqual(errors[0].errors, [failure, trackFailure]);
}, { tags: ['unit', 'networking', 'videocall'] });

if(globalThis.jsl && process.versions.electron) {
  tests.add('Electron video server releases its preview when the signaling port is occupied', async function(assert) {
    const runtime = globalThis.jsl;
    const { once } = require('node:events');
    const occupied = runtime.inter.env.net.createServer();
    const execution = runtime.inter.execution;
    const previous_reporter = execution.onAsyncError;
    const reports = [];
    let call;
    try {
      occupied.listen(0, '127.0.0.1');
      await once(occupied, 'listening');
      execution.onAsyncError = details => reports.push(details.message);
      call = runtime.inter.networking.videoCall('server', null, null, null, '127.0.0.1', occupied.address().port);
      const preview = call._preview;
      await PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.waitForNativeCall(runtime,
        () => reports.some(message => /EADDRINUSE/.test(message)), 'The signaling bind conflict was not reported.');
      assert.equal(call._ended, true);
      await call._closing;
      await PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.waitForNativeCall(runtime,
        () => !runtime.inter.windows._isWindowCurrent(preview.wid, preview), 'The failed preview stayed open.');
      assert.equal(call.peer_connection.signalingState, 'closed');
      assert.equal(call.local_stream, undefined);
      assert.equal(call.tcp_server.active, false);
      assert.equal(runtime.cleanup_registry.some(entry => entry.obj === call), false);
      assert.equal(occupied.listening, true);
      assert.equal(reports.length, 1);
    } finally {
      execution.onAsyncError = previous_reporter;
      await call?.endCall();
      if(occupied.listening) await new runtime._Promise(resolve => occupied.close(resolve));
    }
  }, { tags: ['integration', 'networking', 'videocall'], timeout_ms: 30000 });

  tests.add('Electron video calls negotiate real WebRTC peers and exchange a UTF-8 message on loopback', async function(assert) {
    const runtime = globalThis.jsl;
    const waitFor = (stage, predicate) => PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_VIDEOCALL_TEST_HELPER.waitForNativeCall(
      runtime, predicate, 'Timed out waiting for ' + stage + '.');
    const options = { timeout: 4000 };
    const server = runtime.inter.networking.videoCall('server', null, null, null, '127.0.0.1', 0, options);
    const received = [], reports = [];
    const execution = runtime.inter.execution;
    const previous_reporter = execution.onAsyncError;
    execution.onAsyncError = details => {
      reports.push(details.message);
      return previous_reporter?.(details);
    };
    let client, previews, closing_socket, destroyed_at;
    let first_message;
    const socket_events = [];
    const chunks = [], frames = [];
    const process_data = server._processIncomingData;
    server._processIncomingData = function(data, socket) {
      chunks.push(Buffer.byteLength(data));
      return process_data.call(this, data, socket);
    };
    const handle_message = server._handleSignalingMessage;
    server._handleSignalingMessage = function(message, ...args) {
      frames.push(message.type === 'message' ? message.data : message.type);
      return handle_message.call(this, message, ...args);
    };
    try {
      await waitFor('the loopback listener', () => server.tcp_server?.active);
      const { port } = server.tcp_server.server.address();
      client = runtime.inter.networking.videoCall('client', null, null, null, '127.0.0.1', port, options);
      await waitFor('the SDP exchange', () => server.peer_connection.remoteDescription?.type === 'answer' &&
        client.peer_connection?.localDescription?.type === 'answer');
      previews = [client._preview, server._preview];
      assert.equal(client.peer_connection.remoteDescription.type, 'offer');
      let release;
      const pending = new runtime._Promise(resolve => { release = resolve; });
      server.setOnMessage(async value => {
        received.push(value);
        if(received.length === 1) await pending;
      });
      const client_socket = client.tcp_client.com;
      const server_socket = server.server_socket;
      const before = client_socket.bytesWritten;
      first_message = { written_before: before, read_before: server_socket.bytesRead };
      client.sendMessage('caf\u00e9');
      first_message.written_after = client_socket.bytesWritten;
      assert.ok(first_message.written_after > before, 'The UTF-8 message was never handed to TCP.');
      await waitFor('the UTF-8 message', () => received.length === 1);
      assert.equal(server.server_socket.isPaused(), true);
      client.sendMessage('next');
      release();
      await waitFor('delivery to resume', () => received.length === 2 && !server.server_socket.isPaused());
      assert.deepEqual(received, ['caf\u00e9', 'next']);

      const blocked = new runtime._Promise(resolve => { release = resolve; });
      server.setOnMessage(value => { received.push(value); return blocked; });
      client.sendMessage('pending during close');
      await waitFor('the message whose callback remains pending at close', () => received.length === 3);
      const draining = server._signaling.queue;
      try {
        closing_socket = server.server_socket;
        for(const event of ['end', 'error', 'close']) {
          closing_socket.once(event, detail => socket_events.push([event, detail?.code ?? detail ?? null]));
        }
        destroyed_at = performance.now();
        closing_socket.destroy();
        await waitFor('the signaling socket to retire', () => !server._signaling);
        await draining;
        assert.ok(!server._ended);
      } finally {
        release();
      }
    } catch(error) {
      const socket = server.server_socket;
      throw Error(error.message + ' ' + JSON.stringify({
        received, reports, first_message, chunks, frames,
        bytes_read: socket?.bytesRead, bytes_written: client?.tcp_client?.com?.bytesWritten, flow: socket?.readableFlowing,
        paused: socket?.isPaused(), destroyed: socket?.destroyed,
        closed: closing_socket?.closed, socket_events,
        replaced_socket: closing_socket !== undefined && closing_socket !== socket,
        elapsed_since_destroy_ms: destroyed_at === undefined ? undefined : Math.round(performance.now() - destroyed_at),
        buffered_bytes: socket?.readableLength, queued_frames: server._signaling?.frames.length,
        pending_frame: server._signaling?.buffer.slice(-80),
        receiver_busy: server.tcp_server?._peer_receivers.get(socket)?.busy,
        draining: !!server._signaling?.queue, client_active: client?.tcp_client?.active,
        server_state: server.peer_connection?.signalingState, client_state: client?.peer_connection?.signalingState
      }), { cause: error });
    } finally {
      execution.onAsyncError = previous_reporter;
      await runtime._Promise.all([client?.endCall(), server.endCall()]);
    }
    assert.ok(previews.every(preview => preview.context.closed &&
      !runtime.inter.windows._isWindowCurrent(preview.wid, preview)));
    assert.equal(client.peer_connection.signalingState, 'closed');
    assert.equal(server.peer_connection.signalingState, 'closed');
    assert.equal(server.tcp_server.active, false);
  }, { tags: ['integration', 'networking', 'videocall'], timeout_ms: 30000 });
}

exports.MODULE_TESTS = tests;
