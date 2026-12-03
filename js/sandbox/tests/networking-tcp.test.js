/**
 * @file JSLAB networking TCP submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for networking tcp test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER {

  /**
   * Creates mock socket.
   * @returns {Object}
   */
  static createMockSocket() {
    var handlers = {};
    return {
      handlers: handlers,
      write_calls: [],
      set_timeout_calls: [],
      keep_alive_calls: [],
      no_delay_calls: [],
      destroyed: false,
      sid: undefined,

      on: function(name, handler) {
        handlers[name] = handler;
        return this;
      },
      removeListener: function(name, handler) {
        if(handlers[name] === handler) delete handlers[name];
        return this;
      },
      emit: function(name, value) {
        if(name === 'close') this.destroyed = true;
        if(typeof handlers[name] === 'function') {
          handlers[name](value);
        }
      },
      write: function(value, callback) {
        this.write_calls.push(value);
        callback?.();
        return true;
      },
      setTimeout: function(_timeout, handler) {
        this.set_timeout_calls.push(Array.from(arguments));
        if(typeof handler === 'function') handlers.timeout = handler;
      },
      setKeepAlive: function() {
        this.keep_alive_calls.push(Array.from(arguments));
      },
      setNoDelay: function() {
        this.no_delay_calls.push(Array.from(arguments));
      },
      destroy: function() {
        this.destroyed = true;
      }
    };
  }

  /**
   * Creates client harness.
   * @param {Object} [socket] Socket supplied by the test.
   * @returns {Object}
   */
  static createClientHarness(socket = this.createMockSocket()) {
    var jsl = {
      cleanup_registry: [],
      inter: {
        format: {
          isFunction: function(value) {
            return typeof value === 'function';
          }
        },
        env: {
          net: {
            createConnection: function() {
              return socket;
            }
          }
        }
      },
      addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup
    };

    jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
    var connect_events = 0;
    var client = new PRDC_JSLAB_TCP_CLIENT(jsl, '127.0.0.1', 9000, function() {
      connect_events += 1;
    });

    return { client, socket, jsl, connect_events_ref: function() {
      return connect_events;
    } };
  }

  /**
   * Creates server harness.
   * @returns {Object}
   */
  static createServerHarness() {
    var cleanup_callbacks = [];
    var connection_handler = null;
    const handlers = {};
    var server_object = {
      close_called: false,
      listen_args: null,
      on: function(event, listener) { handlers[event] = listener; return this; },
      removeListener: function(event, listener) {
        if(handlers[event] === listener) delete handlers[event];
        return this;
      },
      listen: function(port, host) {
        this.listen_args = [port, host];
        handlers.listening?.();
      },
      close: function() {
        this.close_called = true;
      }
    };

    var jsl = {
      inter: {
        format: {
          isFunction: function(value) {
            return typeof value === 'function';
          }
        },
        env: {
          net: {
            createServer: function(handler) {
              connection_handler = handler;
              return server_object;
            }
          }
        }
      },
      addForCleanup: function(_target, callback) {
        cleanup_callbacks.push(callback);
        return () => cleanup_callbacks.pop();
      }
    };

    jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
    var connected_sockets = [];
    var server = new PRDC_JSLAB_TCP_SERVER(jsl, '127.0.0.1', 9100, function(socket) {
      connected_sockets.push(socket);
    });

    return { server, connection_handler_ref: function() {
      return connection_handler;
    }, server_object, cleanup_callbacks, connected_sockets };
  }
}


const { PRDC_JSLAB_TCP_CLIENT, PRDC_JSLAB_TCP_SERVER } = require('../networking-tcp');
const { PRDC_JSLAB_LIB } = require('../jslab');
const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('TCP client buffers incoming data and supports callback mode', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  var client = harness.client;
  var socket = harness.socket;

  assert.equal(socket.set_timeout_calls.length, 1);
  assert.equal(socket.set_timeout_calls[0][0], 0);

  socket.emit('connect');
  assert.equal(client.active, true);
  assert.equal(harness.connect_events_ref(), 1);

  socket.emit('data', Buffer.from([10, 20, 30]));
  assert.equal(client.availableBytes(), 3);
  assert.deepEqual(client.read(2), [10, 20]);
  assert.deepEqual(client.read(), [30]);

  var callback_data = null;
  client.setOnData(function(data) {
    callback_data = Array.from(data);
  });
  socket.emit('data', Buffer.from([1, 2]));
  assert.deepEqual(callback_data, [1, 2]);
  assert.equal(client.availableBytes(), 0);
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('buffered TCP reads preserve order across compaction and keep exposed buffers live', function(assert) {
  const { client, socket } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  try {
    const bytes = Buffer.from(Array.from({ length: 10000 }, (_, index) => index % 251));
    for(let index = 0; index < bytes.length; index += 64) {
      const chunk = Buffer.from(bytes.subarray(index, index + 64));
      socket.emit('data', chunk);
      chunk.fill(0);
    }
    const initial = client._read_chunks;
    assert.equal(initial.length, Math.ceil(bytes.length / 64));
    assert.ok(initial.every(Buffer.isBuffer));
    for(let index = 0; index < 160; index++) {
      assert.deepEqual(client.read(32), Array.from(bytes.subarray(index * 32, (index + 1) * 32)));
    }
    assert.equal(client.availableBytes(), 4880);
    assert.equal(initial[0], undefined);
    assert.ok(client._read_chunks.length < initial.length);
    const live = client.buffer;
    assert.deepEqual(live, Array.from(bytes.subarray(5120)));
    assert.equal(client._read_chunks.length, 0);
    socket.emit('data', Buffer.from([22]));
    assert.equal(live.at(-1), 22);
    assert.deepEqual(client.read(1.9), [bytes[5120]]);
    assert.equal(client.buffer, live);
    assert.equal(live[0], bytes[5121]);
    client.buffer = [11, 12];
    assert.deepEqual(client.read(-1), []);
    assert.deepEqual(client.read(NaN), []);
    assert.deepEqual(client.read(), [11, 12]);
    assert.equal(client.availableBytes(), 0);
  } finally {
    client.close();
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('buffered TCP keeps decoded text and earlier bytes in ordered chunks', function(assert) {
  const { client, socket } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  try {
    socket.emit('data', Buffer.from([42]));
    socket.emit('data', 'a\u00e9\u{1f642}');
    socket.emit('data', 'b');
    assert.equal(client.availableBytes(), 5);
    assert.equal(client._read_chunks.length, 3);
    assert.equal(client._read_buffer_shared, false);
    assert.deepEqual(client.read(3), [42, 'a', '\u00e9']);
    assert.deepEqual(client.read(), ['\u{1f642}', 'b']);
  } finally {
    client.close();
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP client pauses for async receive callbacks and retires queued input on close', async function(assert) {
  const { client, socket, jsl } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  let pauses = 0, resumes = 0, release;
  socket.pause = () => { pauses++; };
  socket.resume = () => { resumes++; };
  const received = [];
  const errors = [];
  jsl.inter.eval = { reportAsyncError: error => errors.push(error.message) };
  client.setOnData(async data => {
    received.push(data[0]);
    if(data[0] !== 2) await new Promise((_resolve, reject) => { release = reject; });
  });
  socket.emit('data', Buffer.from([1]));
  socket.emit('data', Buffer.from([2]));
  assert.deepEqual(received, [1]);
  assert.equal(pauses, 1);
  release(Error('active callback failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(received, [1, 2]);
  assert.equal(resumes, 1);
  const receiver = client._data_receiver;
  const drain_receive = receiver._drain.bind(receiver);
  let drain;
  receiver._drain = (...args) => { drain = drain_receive(...args); return drain; };
  socket.emit('data', Buffer.from([3]));
  socket.emit('data', Buffer.from([4]));
  client.close();
  assert.equal(await Promise.race([drain.then(() => true), new Promise(resolve => setImmediate(() => resolve(false)))]), true);
  release(Error('late callback'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(received, [1, 2, 3]);
  assert.deepEqual(errors, ['active callback failed']);
  assert.equal(resumes, 1);
}, { tags: ['unit', 'tcp'] });

tests.add('TCP discards pending receives when the socket is closed without a close event', async function(assert) {
  const helper = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER;
  for(const server_side of [false, true]) {
    const fixture = server_side ? helper.createServerHarness() : helper.createClientHarness();
    const endpoint = fixture.server || fixture.client;
    const socket = fixture.socket || helper.createMockSocket();
    socket.closed = false;
    socket.pause = () => {};
    socket.resume = () => assert.fail('Resumed a closed TCP socket');
    let check_closed, cleared = 0, finish;
    endpoint.jsl._setInterval = check => { check_closed = check; return 1; };
    endpoint.jsl._clearInterval = () => { cleared++; };
    const received = [];
    let disconnected = 0;
    if(server_side) {
      endpoint.setOnDisconnect(() => { disconnected++; });
      fixture.connection_handler_ref()(socket);
      endpoint.setOnData((_peer, data) => {
        received.push(data[0]);
        return new Promise(resolve => { finish = resolve; });
      });
    } else {
      socket.emit('connect');
      endpoint.setOnData(data => {
        received.push(data[0]);
        return new Promise(resolve => { finish = resolve; });
      });
    }
    try {
      socket.emit('data', Buffer.of(1));
      socket.emit('data', Buffer.of(2));
      assert.deepEqual(received, [1]);
      socket.closed = true;
      check_closed();
      await new Promise(resolve => setImmediate(resolve));
      if(server_side) {
        assert.equal(Object.hasOwn(endpoint.sockets, socket.sid), false);
        assert.equal(disconnected, 1);
      } else {
        assert.equal(endpoint.active, false);
      }
      socket.emit('close');
      finish();
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(received, [1]);
      assert.equal(cleared, 1);
      assert.equal(disconnected, server_side ? 1 : 0);
    } finally {
      endpoint.close();
      finish?.();
    }
  }
}, { tags: ['unit', 'tcp'] });

tests.add('TCP keeps draining receive callbacks when a socket pause listener throws', async function(assert) {
  const { Socket } = require('node:net');
  const socket = new Socket();
  const { client, jsl } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness(socket);
  const received = [], errors = [];
  let finish;
  jsl.inter.eval = { reportAsyncError: error => errors.push(error.message) };
  socket.once('pause', () => { throw Error('Socket pause listener failed'); });
  client.setOnData(data => {
    received.push(data[0]);
    if(data[0] === 1) return new Promise(resolve => { finish = resolve; });
  });
  try {
    socket.emit('data', Buffer.from([1]));
    assert.equal(socket.isPaused(), true);
    socket.emit('data', Buffer.from([2]));
    assert.deepEqual(received, [1]);
    finish();
    await new Promise(setImmediate);
    assert.deepEqual(received, [1, 2]);
    assert.equal(socket.isPaused(), false);
    assert.deepEqual(errors, ['Socket pause listener failed']);
  } finally {
    finish?.();
    client.close();
  }
}, { tags: ['unit', 'tcp'] });

tests.add('TCP receive thenable is read once and holds back subsequent packets', async function(assert) {
  const { client, socket, jsl } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  let reads = 0, release;
  const received = [];
  const errors = [];
  jsl.inter.eval = { reportAsyncError: error => errors.push(error.message) };
  const pending = {
    get then() {
      if(++reads > 1) throw Error('then read twice');
      return function(resolve) {
        if(this !== pending) throw Error('incorrect then receiver');
        release = resolve;
      };
    }
  };
  client.setOnData(data => {
    received.push(data[0]);
    if(data[0] === 1) return pending;
  });
  socket.emit('data', Buffer.from([1]));
  socket.emit('data', Buffer.from([2]));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1);
  assert.deepEqual(received, [1]);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(received, [1, 2]);
  assert.deepEqual(errors, []);
  client.close();
}, { tags: ['unit', 'tcp'] });

tests.add('TCP client delegates socket options, errors, writes and close', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  var client = harness.client;
  var socket = harness.socket;

  var captured_error = null;
  client.setOnError(function(err) {
    captured_error = err;
  });

  socket.emit('connect');
  client.setKeepAlive(true, 1000);
  client.setNoDelay(true);
  client.setTimeout(250);
  var write_completed = false;
  assert.equal(client.write('hello', () => { write_completed = true; }), true);
  assert.equal(write_completed, true);
  client.active = false;
  socket.connecting = true;
  assert.equal(client.write('queued', () => {}), true);
  socket.connecting = false;

  assert.equal(socket.keep_alive_calls.length, 1);
  assert.equal(socket.no_delay_calls.length, 1);
  assert.equal(socket.set_timeout_calls.length, 2);
  assert.deepEqual(socket.write_calls, ['hello', 'queued']);

  var err = new Error('tcp error');
  socket.emit('error', err);
  socket.emit('close', true);
  assert.equal(client.active, false);
  assert.equal(captured_error, err);

  client.close();
  assert.equal(socket.destroyed, true);

}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP client cleanup retains only open connections during retries', async function(assert) {
  const { client, socket, jsl } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  assert.equal(jsl.cleanup_registry.length, 1);
  for(let attempt = 0; attempt < 100; attempt++) {
    const retry_socket = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createMockSocket();
    jsl.inter.env.net.createConnection = () => retry_socket;
    const retry = new PRDC_JSLAB_TCP_CLIENT(jsl, '127.0.0.1', 9000);
    assert.equal(jsl.cleanup_registry.length, 2);
    if(attempt % 2) {
      retry.close();
    } else {
      retry_socket.emit('error', new Error('Connection refused'));
      retry_socket.emit('close', true);
    }
    assert.equal(jsl.cleanup_registry.length, 1);
  }
  await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  assert.equal(client.active, false);
  assert.equal(socket.destroyed, true);
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP connection callbacks refresh workspace before and after awaiting work', async function(assert) {
  const { client, socket, jsl } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  const sampled = [];
  let value;
  jsl.ready = true;
  jsl._scheduleActivityWorkspaceRefresh = () => sampled.push(value);
  let finish;
  try {
    client.onConnectCallback = async () => {
      value = 'connecting';
      await new Promise(resolve => { finish = resolve; });
      value = 'connected';
    };
    socket.emit('connect');
    assert.deepEqual(sampled, ['connecting']);
    finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(sampled, ['connecting', 'connected']);

    client.setOnError(async () => {
      value = 'error received';
      await new Promise(resolve => { finish = resolve; });
      value = 'too late';
    });
    socket.emit('error', Error('peer reset'));
    client.close();
    finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(sampled, ['connecting', 'connected', 'error received']);
  } finally {
    finish?.();
    client.close();
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('renewing a TCP timeout keeps one listener for the same callback', async function(assert) {
  const { Socket } = require('node:net');
  const { once } = require('node:events');
  const socket = new Socket();
  const { client } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness(socket);
  const closed = once(socket, 'close');
  let fired = 0;
  const onTimeout = () => { fired++; };
  try {
    for(let attempt = 0; attempt < 128; attempt++) {
      client.setTimeout(1000 + attempt, onTimeout);
      assert.equal(socket.listenerCount('timeout'), 1);
    }
    assert.equal(socket.timeout, 1127);
    socket.emit('timeout');
    assert.equal(fired, 1);
    assert.equal(socket.listenerCount('timeout'), 0);

    client.setTimeout(2000, onTimeout);
    socket.emit('timeout');
    assert.equal(fired, 2);
  } finally {
    client.close();
    await closed;
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP client retires native timeout callbacks on disable and close', async function(assert) {
  const { Socket } = require('node:net');
  const { once } = require('node:events');
  const socket = new Socket();
  const { client } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness(socket);
  const closed = once(socket, 'close');
  const events = [];
  const external = () => events.push('external');
  socket.on('timeout', external);
  try {
    for(let attempt = 0; attempt < 100; attempt++) {
      client.setTimeout(60000, () => events.push('canceled'));
      assert.equal(socket.listenerCount('timeout'), 2);
      client.setTimeout(0);
      assert.deepEqual(socket.listeners('timeout'), [external]);
    }
    client.setTimeout(60000, function() {
      assert.equal(this, socket);
      events.push('fired');
    });
    client.setTimeout(60000, () => events.push('also fired'));
    socket.emit('timeout');
    assert.deepEqual(events, ['external', 'fired', 'also fired']);
    assert.deepEqual(socket.listeners('timeout'), [external]);

    client.setTimeout(60000, () => events.push('closed'));
    client.close();
    await closed;
    client.setTimeout(60000, () => events.push('too late'));
    assert.deepEqual(socket.listeners('timeout'), [external]);
  } finally {
    client.close();
    await closed;
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP timeout failures report while the connection owns the callback', async function(assert) {
  const { Socket } = require('node:net');
  const socket = new Socket();
  const { client, jsl } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness(socket);
  const reports = [];
  jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  let fail_late;
  const pending = new Promise((_resolve, reject) => { fail_late = reject; });
  pending.catch(() => {});
  try {
    client.setTimeout(60000, () => { throw Error('Live timeout failed'); });
    socket.emit('timeout');
    client.setTimeout(60000, () => pending);
    socket.emit('timeout');
    client.close();
    fail_late(Error('Closed timeout failed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, ['Live timeout failed']);
  } finally {
    client.close();
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP server handles connection lifecycle and socket routing', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createServerHarness();
  var server = harness.server;
  var connection_handler = harness.connection_handler_ref();
  var socket = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createMockSocket();

  assert.ok(typeof connection_handler === 'function');
  assert.equal(server.active, true);
  assert.deepEqual(harness.server_object.listen_args, [9100, '127.0.0.1']);

  var seen_data = null;
  var seen_error = null;
  var seen_disconnect = null;
  server.setOnData(function(sock, data) {
    seen_data = { sid: sock.sid, data: Array.from(data) };
  });
  server.setOnError(function(sock, err) {
    seen_error = { sid: sock.sid, message: err.message };
  });
  server.setOnDisconnect(function(sock) {
    seen_disconnect = sock.sid;
  });

  connection_handler(socket);
  assert.equal(socket.sid, 1);
  assert.equal(harness.connected_sockets.length, 1);

  socket.emit('data', Buffer.from([7, 8]));
  socket.emit('error', new Error('server socket err'));
  socket.emit('end');

  assert.deepEqual(seen_data, { sid: 1, data: [7, 8] });
  assert.deepEqual(seen_error, { sid: 1, message: 'server socket err' });
  assert.equal(seen_disconnect, 1);

  let write_completed = false;
  assert.equal(server.write(socket, 'payload', () => { write_completed = true; }), true);
  assert.equal(write_completed, true);
  assert.deepEqual(socket.write_calls, ['payload']);

  socket.emit('close');
  assert.deepEqual(server.sockets, {});
  const reset = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createMockSocket();
  connection_handler(reset);
  reset.emit('close', true);
  assert.equal(seen_disconnect, 2);
  assert.deepEqual(server.sockets, {});
  const remaining = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createMockSocket();
  connection_handler(remaining);
  server.close();
  assert.equal(harness.server_object.close_called, true);
  assert.equal(remaining.destroyed, true);
  assert.deepEqual(server.sockets, {});

  assert.equal(harness.cleanup_callbacks.length, 0);
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP client suppresses late events after close and rejects new writes', async function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  const { client, socket, jsl } = harness;
  jsl._setTimeout = callback => queueMicrotask(callback);
  const events = [];
  client.setOnData(data => events.push(data));
  client.setOnError(error => events.push(error));
  client.setTimeout(1, () => events.push('timeout'));
  const delayed_timeout = socket.set_timeout_calls.at(-1)[1];
  let finish_write;
  socket.write = (data, callback) => {
    socket.write_calls.push(data);
    finish_write = callback;
    return true;
  };
  socket.connecting = true;
  const queued_write = new Promise(resolve => {
    assert.equal(client.write('queued', resolve), true);
  });

  client.close();
  const interrupted_write = Error('socket was closed');
  finish_write(interrupted_write);
  socket.emit('connect');
  socket.emit('data', Buffer.from('late'));
  socket.emit('error', Error('late'));
  delayed_timeout();
  socket.emit('close');
  client.close();
  const failure = await new Promise(resolve => {
    assert.equal(client.write('closed', resolve), false);
  });
  assert.equal(await queued_write, interrupted_write);
  assert.equal(failure.message, 'TCP connection is not active.');
  assert.equal(harness.connect_events_ref(), 0);
  assert.deepEqual(events, []);
  assert.deepEqual(socket.write_calls, ['queued']);
  assert.equal(client.active, false);
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP server observes lifecycle callback failures and drops failures from a retired peer', async function(assert) {
  const { server, connection_handler_ref } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createServerHarness();
  const socket = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createMockSocket();
  const reports = [];
  server.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  let fail_peer;
  const pending = new Promise((_resolve, reject) => { fail_peer = reject; });
  pending.catch(() => {});
  server.onConnectCallback = async () => { throw Error('Connect callback failed'); };
  server.setOnError(() => pending);
  server.setOnDisconnect(() => { throw Error('Disconnect callback failed'); });
  try {
    connection_handler_ref()(socket);
    await new Promise(resolve => setImmediate(resolve));
    socket.emit('error', Error('Native peer failure'));
    socket.emit('close');
    fail_peer(Error('Retired error callback failed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, ['Connect callback failed', 'Disconnect callback failed']);
    assert.deepEqual(server.sockets, {});
  } finally {
    server.close();
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP listener reports live errors and suppresses callback failures after close', async function(assert) {
  const { server } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createServerHarness();
  const reports = [];
  server.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  let reject_callback;
  const afterTurn = require('node:timers/promises').setImmediate;
  server.setOnError((socket, error) => {
    assert.equal(socket, null);
    if(error.message === 'live') throw Error('Live listener callback failed');
    return new Promise((_resolve, reject) => { reject_callback = reject; });
  });
  try {
    const emitError = server._server_events.error;
    emitError(Error('live'));
    emitError(Error('closing'));
    assert.equal(typeof reject_callback, 'function');
    server.close();
    reject_callback(Error('Retired listener callback failed'));
    await afterTurn();
    assert.deepEqual(reports, ['Live listener callback failed']);
  } finally {
    server.close();
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP reports a synchronous write callback failure without throwing into the socket', function(assert) {
  const { client, socket, jsl } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  const reports = [];
  jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  try {
    socket.emit('connect');
    client.write('data', () => { throw Error('Write callback failed'); });
    assert.deepEqual(reports, ['Write callback failed']);
  } finally {
    client.close();
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP write completions observe a shared callback promise once per workspace', async function(assert) {
  const { client, socket, jsl: runtime } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  const NativePromise = typeof jsl === 'undefined' ? Promise : jsl._Promise;
  runtime._Promise = NativePromise;
  const reports = [];
  runtime.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  let reject, completed = 0;
  const pending = new NativePromise((_resolve, fail) => { reject = fail; });
  const complete = () => { completed++; return pending; };
  try {
    socket.emit('connect');
    for(let i = 0; i < 100; i++) client.write('data', complete);
    assert.equal(completed, 100);
    reject(Error('shared TCP write failure'));
    await new NativePromise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, ['shared TCP write failure']);

    runtime.inter.execution.cancel(null);
    runtime._setTimeout = callback => callback();
    client.write('closed', complete);
    await new NativePromise(resolve => setImmediate(resolve));
    assert.equal(completed, 101);
    assert.deepEqual(reports, ['shared TCP write failure', 'shared TCP write failure']);
  } finally {
    client.close();
  }
}, { tags: ['unit', 'tcp'] });

tests.add('a burst of inactive TCP writes queues bounded batches of asynchronous completions', function(assert) {
  const { client } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  const timers = [], completed = [];
  client.jsl._setTimeout = callback => timers.push(callback);
  client.close();
  const count = 1024;
  for(let index = 0; index < count; index++) {
    assert.equal(client.write('data', error => completed.push([index, error.message])), false);
  }
  assert.equal(completed.length, 0);
  assert.equal(timers.length, 1);
  timers[0]();
  assert.ok(completed.length > 0 && completed.length < count);
  for(let index = 1; index < timers.length; index++) timers[index]();
  assert.ok(timers.length <= 32);
  assert.deepEqual(completed, Array.from({ length: count }, (_, index) => [index, 'TCP connection is not active.']));
}, { tags: ['unit', 'tcp'] });

tests.add('clearing the workspace cancels inactive write batches without delaying new writes', function(assert) {
  for(const during_batch of [false, true]) {
    const { client, jsl } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
    const execution = jsl.inter.execution;
    const pending = new Set();
    const completed = [];
    jsl._setTimeout = callback => { pending.add(callback); return callback; };
    jsl._clearTimeout = callback => pending.delete(callback);
    const clear = () => {
      execution.cancel(null);
      execution._abortResources();
      client.write('new workspace', () => completed.push('new'));
    };
    client.close();
    for(let i = 0; i < 1024; i++) {
      client.write('old workspace', () => {
        completed.push(i);
        if(during_batch && i === 0) clear();
      });
    }
    const [old_timer] = pending;
    if(during_batch) {
      pending.delete(old_timer);
      old_timer();
    } else {
      clear();
    }

    assert.equal(pending.size, 1);
    assert.equal(pending.has(old_timer), false);
    const [new_timer] = pending;
    old_timer();
    assert.deepEqual(completed, during_batch ? [0] : []);
    pending.delete(new_timer);
    new_timer();
    assert.deepEqual(completed, during_batch ? [0, 'new'] : ['new']);
    assert.equal(pending.size, 0);
  }
}, { tags: ['unit', 'tcp'] });

tests.add('TCP events and completions stop as soon as their workspace is invalidated', function(assert) {
  const client_harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createClientHarness();
  const { server, connection_handler_ref } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createServerHarness();
  const { client, socket } = client_harness;
  const peer = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createMockSocket();
  const callbacks = [];
  const results = [];
  for(const jsl of [client.jsl, server.jsl]) {
    jsl._setTimeout = callback => callbacks.push(callback);
  }
  client.write('inactive', error => results.push(error.message));
  socket.emit('connect');
  connection_handler_ref()(peer);
  for(const target of [socket, peer]) {
    target.write = (_data, encoding, callback) => {
      assert.equal(encoding, 'utf8');
      callbacks.push(() => callback.call(target, null));
    };
  }
  client.write('active', 'utf8', () => results.push('old client'));
  server.write(peer, 'active', 'utf8', () => results.push('old server'));
  client.setOnData(() => results.push('old client data'));
  server.setOnData(() => results.push('old server data'));
  client.jsl.inter.execution.cancel(null);
  server.jsl.inter.execution.cancel(null);
  socket.emit('data', Buffer.from('late'));
  peer.emit('data', Buffer.from('late'));
  const late_peer = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createMockSocket();
  connection_handler_ref()(late_peer);
  assert.equal(late_peer.destroyed, true);
  assert.equal(client.write('during cleanup', error => results.push(error.message)), false);
  assert.equal(server.write(peer, 'during cleanup', error => results.push(error.message)), false);
  client.close();
  server.close();
  client.write('fresh', error => results.push(error.message));
  for(const complete of callbacks) complete();
  assert.deepEqual(results, Array(3).fill('TCP connection is not active.'));
}, { tags: ['unit', 'tcp'] });

tests.add('TCP server stops delivering events from retired peers and rejects late connections', function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createServerHarness();
  const { server, connected_sockets } = harness;
  const makeSocket = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER.createMockSocket;
  const peer = makeSocket();
  const received = [];
  server.setOnData(() => received.push('data'));
  server.setOnError(() => received.push('error'));
  server.setOnDisconnect(() => received.push('disconnect'));
  harness.connection_handler_ref()(peer);
  server.close();
  peer.emit('data', Buffer.from('late'));
  peer.emit('error', Error('late'));
  peer.emit('end');
  peer.emit('close');
  const late_peer = makeSocket();
  harness.connection_handler_ref()(late_peer);
  assert.deepEqual(received, []);
  assert.deepEqual(connected_sockets, [peer]);
  assert.equal(peer.destroyed, true);
  assert.equal(late_peer.destroyed, true);
  assert.deepEqual(server.sockets, {});
  assert.equal(harness.cleanup_callbacks.length, 0);
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('native TCP peers pause independently while their async handlers run', async function(assert) {
  const { EventEmitter, once } = require('node:events');
  const net = require('node:net');
  const jsl = {
    cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { net }, format: { isFunction: value => typeof value === 'function' } }
  };
  const signal = AbortSignal.timeout(3000);
  const server = new PRDC_JSLAB_TCP_SERVER(jsl, '127.0.0.1', 0);
  let first, second, held, release;
  const received = [];
  const events = new EventEmitter();
  try {
    await once(server.server, 'listening', { signal });
    const port = server.server.address().port;
    first = net.createConnection(port, '127.0.0.1');
    second = net.createConnection(port, '127.0.0.1');
    await Promise.all([once(first, 'connect', { signal }), once(second, 'connect', { signal })]);
    server.setOnData(async (socket, data) => {
      const value = data.toString();
      received.push(value);
      if(value === 'first') {
        held = socket;
        await new Promise(resolve => { release = resolve; events.emit('received'); });
      } else {
        events.emit('received');
      }
    });
    const first_received = once(events, 'received', { signal });
    first.write('first');
    await first_received;
    assert.equal(held.isPaused(), true);
    first.write('queued');
    const second_received = once(events, 'received', { signal });
    second.write('other peer');
    await second_received;
    assert.deepEqual(received, ['first', 'other peer']);
    const queued_received = once(events, 'received', { signal });
    release();
    await queued_received;
    assert.deepEqual(received, ['first', 'other peer', 'queued']);
  } finally {
    release?.();
    first?.destroy();
    second?.destroy();
    server.close();
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('a native TCP reset retires a paused peer while the server keeps accepting data', async function(assert) {
  const { EventEmitter, once } = require('node:events');
  const { setImmediate } = require('node:timers/promises');
  const net = require('node:net');
  const reports = [];
  const jsl = {
    cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: {
      env: { net }, format: { isFunction: value => typeof value === 'function' },
      eval: { reportAsyncError: error => reports.push(error.message) }
    }
  };
  const events = new EventEmitter();
  const signal = AbortSignal.timeout(3000);
  const server = new PRDC_JSLAB_TCP_SERVER(jsl, '127.0.0.1', 0);
  let first, replacement, reject_receive;
  server.setOnDisconnect(socket => events.emit('disconnect', socket));
  server.setOnData((socket, data) => {
    const value = data.toString();
    const completion = value === 'hold' ? new Promise((_resolve, reject) => {
      reject_receive = reject;
    }) : undefined;
    events.emit('received', socket, value);
    return completion;
  });
  try {
    await once(server.server, 'listening', { signal });
    const port = server.server.address().port;
    first = net.createConnection(port, '127.0.0.1');
    await once(first, 'connect', { signal });
    const held = once(events, 'received', { signal });
    first.write('hold');
    const [peer] = await held;
    assert.equal(peer.isPaused(), true);

    const disconnected = once(events, 'disconnect', { signal });
    first.resetAndDestroy();
    assert.equal((await disconnected)[0], peer);
    assert.deepEqual(server.sockets, {});

    replacement = net.createConnection(port, '127.0.0.1');
    await once(replacement, 'connect', { signal });
    const received = once(events, 'received', { signal });
    reject_receive(Error('retired receive callback'));
    replacement.write('replacement');
    const [current_peer, data] = await received;
    assert.equal(data, 'replacement');
    assert.equal(server.sockets[current_peer.sid], current_peer);
    await setImmediate();
    assert.deepEqual(reports, []);
  } finally {
    first?.destroy();
    replacement?.destroy();
    server.close();
    reject_receive?.(Error('test cleanup'));
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('closed TCP sockets release JSLAB listeners and preserve caller listeners', async function(assert) {
  const { once } = require('node:events');
  const net = require('node:net');
  const jsl = {
    cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { net }, format: { isFunction: value => typeof value === 'function' } }
  };
  const signal = AbortSignal.timeout(3000);
  const server = new PRDC_JSLAB_TCP_SERVER(jsl, '127.0.0.1', 0);
  let client;
  try {
    await once(server.server, 'listening', { signal });
    const incoming = once(server.server, 'connection', { signal });
    client = new PRDC_JSLAB_TCP_CLIENT(jsl, '127.0.0.1', server.server.address().port);
    const [[peer]] = await Promise.all([incoming, once(client.com, 'connect', { signal })]);
    const caller = () => {};
    for(const socket of [client.com, peer]) socket.on('data', caller);
    server.server.on('connection', caller);
    const closed = [client.com, peer, server.server].map(socket => once(socket, 'close', { signal }));
    client.close();
    server.close();
    await Promise.all(closed);
    for(const socket of [client.com, peer]) {
      assert.equal(socket.listenerCount('data'), 1);
      assert.equal(socket.listeners('data')[0], caller);
      socket.emit('error', Error('late close notification'));
    }
    assert.equal(server.server.listenerCount('connection'), 1);
    assert.equal(server.server.listeners('connection')[0], caller);
  } finally {
    client?.close();
    server.close();
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('closing a native TCP connection still settles a pending write exactly once', async function(assert) {
  const net = require('node:net');
  const { once } = require('node:events');
  const jsl = {
    cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { net }, format: { isFunction: value => typeof value === 'function' } }
  };
  const signal = AbortSignal.timeout(3000);
  const server = new PRDC_JSLAB_TCP_SERVER(jsl, '127.0.0.1', 0, socket => socket.pause());
  let client, timeout;
  try {
    await once(server.server, 'listening', { signal });
    client = new PRDC_JSLAB_TCP_CLIENT(jsl, '127.0.0.1', server.server.address().port);
    await once(client.com, 'connect', { signal });
    const closed = once(client.com, 'close', { signal });
    let calls = 0;
    const completion = new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(Error('TCP write did not settle after close')), 1500);
      client.write(Buffer.alloc(4 * 1024 * 1024), error => {
        calls++;
        resolve(error);
      });
    });
    client.close();
    await Promise.all([completion, closed]);
    assert.equal(calls, 1);
  } finally {
    clearTimeout(timeout);
    client?.close();
    server.close();
  }
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP client rejects writes after a local shutdown while still receiving data', async function(assert) {
  const net = require('node:net');
  const { once } = require('node:events');
  const jsl = {
    _setTimeout: setTimeout,
    cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { net }, format: { isFunction: value => typeof value === 'function' } }
  };
  const signal = AbortSignal.timeout(3000);
  const server = net.createServer({ allowHalfOpen: true });
  let client, peer;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal });
    const accepted = once(server, 'connection', { signal });
    client = new PRDC_JSLAB_TCP_CLIENT(jsl, '127.0.0.1', server.address().port);
    [[peer]] = await Promise.all([accepted, once(client.com, 'connect', { signal })]);
    const received_end = once(peer, 'end', { signal });
    peer.resume();
    client.com.end();
    await received_end;

    const errors = [];
    client.setOnError(error => errors.push(error));
    client.write('too late without callback');
    const failure = await new Promise(resolve => {
      assert.equal(client.write('too late', resolve), false);
    });
    assert.equal(failure.message, 'TCP connection is not active.');

    const received = once(client.com, 'data', { signal });
    peer.end('reply');
    assert.equal((await received)[0].toString(), 'reply');
    assert.deepEqual(errors, []);
  } finally {
    client?.close();
    peer?.destroy();
    await new Promise(resolve => server.close(resolve));
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('remote TCP shutdown signals end and settles a late write without emitting a socket error', async function(assert) {
  const net = require('node:net');
  const { once } = require('node:events');
  const jsl = {
    _setTimeout: setTimeout,
    cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { net }, format: { isFunction: value => typeof value === 'function' } }
  };
  const signal = AbortSignal.timeout(3000);
  const server = net.createServer();
  let client, peer;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal });
    const accepted = once(server, 'connection', { signal });
    client = new PRDC_JSLAB_TCP_CLIENT(jsl, '127.0.0.1', server.address().port);
    [[peer]] = await Promise.all([accepted, once(client.com, 'connect', { signal })]);
    const errors = [];
    client.setOnError(error => errors.push(error));
    client.setOnData(() => {});
    let calls = 0;
    const completion = once(client.com, 'end', { signal }).then(() => {
      assert.equal(client.active, false);
      return new Promise(resolve => {
        const accepted = client.write(Buffer.from('late command'), error => {
          calls++;
          resolve(error);
        });
        assert.equal(accepted, false);
      });
    });
    const closed = once(client.com, 'close', { signal });
    peer.end();
    const [failure] = await Promise.all([completion, closed]);
    assert.equal(failure.message, 'TCP connection is not active.');
    assert.equal(calls, 1);
    assert.deepEqual(errors, []);
    assert.equal(jsl.cleanup_registry.length, 0);
  } finally {
    client?.close();
    peer?.destroy();
    await new Promise(resolve => server.close(resolve));
  }
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP listener reports native bind conflicts and releases failed startup without affecting its peer', async function(assert) {
  const net = require('node:net');
  const { once } = require('node:events');
  const jsl = {
    cleanup_registry: [],
    addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { net }, format: { isFunction: value => typeof value === 'function' } }
  };
  const signal = AbortSignal.timeout(3000);
  const original = new PRDC_JSLAB_TCP_SERVER(jsl, '127.0.0.1', 0);
  let conflict, socket;
  try {
    await once(original.server, 'listening', { signal });
    const port = original.server.address().port;
    conflict = new PRDC_JSLAB_TCP_SERVER(jsl, '127.0.0.1', port);
    const reports = [];
    conflict.setOnError((source, error) => reports.push([source, error]));
    const [failure] = await once(conflict.server, 'error', { signal });
    assert.equal(failure.code, 'EADDRINUSE');
    assert.deepEqual(reports, [[null, failure]]);
    assert.equal(conflict.active, false);
    assert.equal(jsl.cleanup_registry.length, 1);
    conflict.close();

    const connected = once(original.server, 'connection', { signal });
    socket = net.createConnection(port, '127.0.0.1');
    await once(socket, 'connect', { signal });
    await connected;
    assert.equal(original.active, true);
  } finally {
    socket?.destroy();
    conflict?.close();
    original.close();
  }
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP server closes each peer when another peer fails to close', function(assert) {
  const helper = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TCP_TEST_HELPER;
  const { server, server_object, connection_handler_ref, cleanup_callbacks } = helper.createServerHarness();
  const first = helper.createMockSocket();
  const second = helper.createMockSocket();
  connection_handler_ref()(first);
  connection_handler_ref()(second);
  const destroy = first.destroy;
  let attempts = 0;
  first.destroy = function() {
    if(++attempts === 1) throw Error('first TCP peer could not close');
    destroy.call(this);
  };
  assert.throws(() => server.close(), /first TCP peer could not close/);
  assert.equal(server_object.close_called, true);
  assert.equal(second.destroyed, true);
  assert.equal(server.active, false);
  assert.deepEqual(server.sockets, {});
  assert.equal(cleanup_callbacks.length, 1);
  server.close();
  assert.equal(first.destroyed, true);
  assert.equal(attempts, 2);
  assert.deepEqual(cleanup_callbacks, []);
  server.close();
}, { tags: ['unit', 'networking', 'tcp'] });

tests.add('TCP listener stays retired when closed during native startup', async function(assert) {
  const { once } = require('node:events');
  const jsl = {
    cleanup_registry: [],
    addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { net: require('node:net') }, format: { isFunction: value => typeof value === 'function' } }
  };
  assert.throws(() => new PRDC_JSLAB_TCP_SERVER(jsl, '127.0.0.1', 65536), /port/i);
  assert.equal(jsl.cleanup_registry.length, 0);
  const listener = new PRDC_JSLAB_TCP_SERVER(jsl, 'localhost', 0);
  const closed = once(listener.server, 'close', { signal: AbortSignal.timeout(3000) });
  listener.close();
  await closed;
  assert.equal(listener.active, false);
  assert.equal(listener.server.listening, false);
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'networking', 'tcp'] });

exports.MODULE_TESTS = tests;
