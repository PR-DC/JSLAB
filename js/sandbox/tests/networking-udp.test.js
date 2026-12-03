/**
 * @file JSLAB networking UDP submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for networking udp test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER {

  /**
   * Creates mock udp socket.
   * @param {*} [auto_connect_error] Auto connect error.
   * @returns {Object}
   */
  static createMockUdpSocket(auto_connect_error = null) {
    var handlers = {};
    return {
      handlers: handlers,
      write_calls: [],
      bind_calls: [],
      connect_args: null,
      closed: false,

      on: function(name, handler) {
        handlers[name] = handler;
        return this;
      },
      removeListener: function(name, handler) {
        if(handlers[name] === handler) delete handlers[name];
        return this;
      },
      connect: function(port, host, callback) {
        this.connect_args = [port, host];
        if(typeof callback === 'function') {
          callback(auto_connect_error);
        }
      },
      bind: function(port) {
        this.bind_calls.push(port);
      },
      send: function(data, callback) {
        this.write_calls.push(data);
        callback?.(null);
      },
      close: function(callback) {
        this.closed = true;
        if(typeof callback === 'function') {
          callback();
        }
      },
      emitMessage: function(data) {
        if(typeof handlers.message === 'function') {
          handlers.message(data);
        }
      }
    };
  }

  /**
   * Creates udp client harness.
   * @param {*} [connect_error] Connect error.
   * @returns {Object}
   */
  static createUdpClientHarness(connect_error = null) {
    var socket = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createMockUdpSocket(connect_error);
    var jsl = {
      addForCleanup: () => () => {},
      inter: {
        env: {
          udp: {
            createSocket: function() {
              return socket;
            }
          }
        }
      }
    };

    jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
    var client = new PRDC_JSLAB_UDP(jsl, '127.0.0.1', 9200);
    return { client, socket };
  }

  /**
   * Creates udp server harness.
   * @returns {Object}
   */
  static createUdpServerHarness() {
    var cleanup_callbacks = [];
    var socket = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createMockUdpSocket(null);
    var jsl = {
      inter: {
        format: {
          isFunction: function(value) {
            return typeof value === 'function';
          }
        },
        env: {
          udp: {
            createSocket: function() {
              return socket;
            }
          }
        }
      },
      addForCleanup: function(_target, callback) {
        cleanup_callbacks.push(callback);
        return () => cleanup_callbacks.pop();
      }
    };

    var server = new PRDC_JSLAB_UDP_SERVER(jsl, 9300);
    return { server, socket, cleanup_callbacks };
  }
}


const { PRDC_JSLAB_UDP, PRDC_JSLAB_UDP_SERVER } = require('../networking-udp');
const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('UDP client toggles active state based on connect result', function(assert) {
  var ok_harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpClientHarness(null);
  assert.equal(ok_harness.client.active, true);
  assert.deepEqual(ok_harness.socket.connect_args, [9200, '127.0.0.1']);

  var err_harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpClientHarness(new Error('connect failed'));
  assert.equal(err_harness.client.active, false);
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP client writes only when active and deletes socket on close', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpClientHarness(null);

  let write_completed = false;
  harness.client.write('abc', err => { write_completed = err === null; });
  assert.equal(write_completed, true);
  assert.deepEqual(harness.socket.write_calls, ['abc']);

  harness.client.active = false;
  harness.client.write('ignored');
  assert.deepEqual(harness.socket.write_calls, ['abc']);

  harness.client.close();
  assert.equal(harness.client.active, false);
  assert.equal(typeof harness.client.com, 'undefined');
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP write completions belong to the workspace that issued the write', function(assert) {
  const { client, socket } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpClientHarness();
  const callbacks = [];
  const results = [];
  client.jsl._setTimeout = callback => callbacks.push(callback);
  socket.send = (_data, callback) => { callbacks.push(() => callback.call(socket, null, 1)); };
  client.write('x', function(error, bytes) { results.push([this === socket, error, bytes]); });
  callbacks.shift()();
  client.write('old', () => results.push('old datagram'));
  client.setOnError(() => results.push('old socket error'));
  client.jsl.inter.execution.cancel(null);
  socket.handlers.error(Error('late socket error'));
  client.write('fresh', error => results.push(error.message));
  client.close();
  for(const complete of callbacks) complete();
  assert.deepEqual(results, [[true, null, 1], 'UDP connection is not active.']);
}, { tags: ['unit', 'udp'] });

tests.add('UDP write completion failures are reported only in the owning workspace', async function(assert) {
  const { client } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpClientHarness();
  const NativePromise = typeof jsl === 'undefined' ? Promise : jsl._Promise;
  client.jsl._Promise = NativePromise;
  const reports = [];
  client.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  const current = NativePromise.reject(new Error('Current write callback failed'));
  const stale = NativePromise.reject(new Error('Old write callback failed'));
  // Keep the deliberately rejected promises observable when testing an unguarded implementation.
  current.catch(() => {});
  stale.catch(() => {});
  try {
    let completed = 0;
    const complete = () => { completed++; return current; };
    for(let i = 0; i < 100; i++) client.write('current', complete);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(completed, 100);
    client.write('old', () => stale);
    client.jsl.inter.execution.cancel(null);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, ['Current write callback failed']);
  } finally {
    client.close();
  }
}, { tags: ['unit', 'udp'] });

tests.add('UDP server buffers messages and supports callback mode', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpServerHarness();
  var server = harness.server;
  var socket = harness.socket;

  assert.deepEqual(socket.bind_calls, [9300]);

  socket.emitMessage(Buffer.from([1, 2, 3]));
  assert.equal(server.availableBytes(), 3);
  assert.deepEqual(server.read(2), [1, 2]);
  socket.emitMessage(Buffer.from([4, 5]));
  assert.equal(server.availableBytes(), 3);
  assert.deepEqual(server.read(), [3, 4, 5]);

  var callback_data = null;
  server.setOnData(function(data) {
    callback_data = Array.from(data);
  });
  socket.emitMessage(Buffer.from([9, 8]));
  assert.deepEqual(callback_data, [9, 8]);
  assert.equal(server.availableBytes(), 0);
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP async delivery bounds pending datagrams and reports one overflow per backlog', async function(assert) {
  const { server, socket } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpServerHarness();
  const received = [];
  const errors = [];
  let finish;
  server.jsl.inter.eval = { reportAsyncError: error => errors.push(error.message) };
  server.setOnData(async data => {
    const value = data.readUInt16LE();
    received.push(value);
    if(value === 0 || value === 400) await new Promise(resolve => { finish = resolve; });
  });
  const datagram = value => {
    const data = Buffer.alloc(2);
    data.writeUInt16LE(value);
    socket.emitMessage(data);
  };
  for(let i = 0; i <= 300; i++) datagram(i);
  assert.deepEqual(received, [0]);
  assert.equal(errors.length, 1);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(received, Array.from({ length: 257 }, (_, index) => index));
  datagram(400);
  datagram(401);
  const receiver = server._data_receiver;
  server.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(receiver.busy, false);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(received.at(-1), 400);
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP socket errors observe a shared callback failure once per endpoint', async function(assert) {
  const helper = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER;
  const { client, socket: client_socket } = helper.createUdpClientHarness();
  const { server, socket: server_socket } = helper.createUdpServerHarness();
  server_socket.handlers.listening();
  const NativePromise = typeof jsl === 'undefined' ? Promise : jsl._Promise;
  const reports = [], callbacks = [];
  for(const endpoint of [client, server]) {
    endpoint.jsl._Promise = NativePromise;
    endpoint.jsl.inter.eval = { reportAsyncError: error => reports.push([endpoint, error.message]) };
  }
  let reject;
  const pending = new NativePromise((_resolve, fail) => { reject = fail; });
  const handler = function() { callbacks.push(this); return pending; };
  client.setOnError(handler);
  server.setOnError(handler);
  try {
    for(let index = 0; index < 64; index++) {
      client_socket.handlers.error(Error('client error'));
      server_socket.handlers.error(Error('server error'));
    }
    assert.equal(callbacks.filter(endpoint => endpoint === client).length, 64);
    assert.equal(callbacks.filter(endpoint => endpoint === server).length, 64);
    reject(Error('shared socket error handler failure'));
    await new NativePromise(resolve => setImmediate(resolve));
    assert.equal(reports.length, 2);
    assert.equal(reports[0][0], client);
    assert.equal(reports[1][0], server);
    assert.deepEqual(reports.map(report => report[1]), Array(2).fill('shared socket error handler failure'));
  } finally {
    client.close();
    server.close();
  }
}, { tags: ['unit', 'udp'] });

tests.add('UDP receive delivery reports a shared failure once and drains datagrams in order', async function(assert) {
  const { server, socket } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpServerHarness();
  const NativePromise = typeof jsl === 'undefined' ? Promise : jsl._Promise;
  server.jsl._Promise = NativePromise;
  const received = [], reports = [];
  server.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  let reject;
  const pending = new NativePromise((_resolve, fail) => { reject = fail; });
  server.setOnData(data => { received.push(data[0]); return pending; });
  try {
    for(let i = 0; i < 100; i++) socket.emitMessage(Buffer.from([i]));
    assert.deepEqual(received, [0]);
    reject(Error('shared receive failure'));
    await new NativePromise(resolve => setImmediate(resolve));
    assert.deepEqual(received, Array.from({ length: 100 }, (_value, index) => index));
    assert.deepEqual(reports, ['shared receive failure']);

    server.setOnData(() => pending);
    socket.emitMessage(Buffer.from([100]));
    await new NativePromise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, ['shared receive failure', 'shared receive failure']);
  } finally {
    server.close();
  }
}, { tags: ['unit', 'udp'] });

tests.add('UDP refreshes workspace metadata after a receive callback settles while its socket is current', async function(assert) {
  const { server, socket } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpServerHarness();
  let finish, refreshes = 0;
  server.jsl.ready = true;
  server.jsl._scheduleActivityWorkspaceRefresh = () => { refreshes++; };
  server.setOnData(() => new Promise(resolve => { finish = resolve; }));
  try {
    socket.emitMessage(Buffer.from([1]));
    assert.equal(refreshes, 1);
    finish();
    await new Promise(setImmediate);
    assert.equal(refreshes, 2);
    socket.emitMessage(Buffer.from([2]));
    assert.equal(refreshes, 3);
    server.close();
    finish();
    await new Promise(setImmediate);
    assert.equal(refreshes, 3);
  } finally {
    finish?.();
    server.close();
  }
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP server close releases socket and cleanup callback is registered', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpServerHarness();
  var server = harness.server;
  var socket = harness.socket;

  assert.equal(harness.cleanup_callbacks.length, 1);
  harness.cleanup_callbacks[0]();
  server.close();
  assert.equal(harness.cleanup_callbacks.length, 0);
  assert.equal(socket.closed, true);
  assert.equal(typeof server.com, 'undefined');
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP delivers a datagram through the native connected socket', async function(assert) {
  const { once } = require('node:events');
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const jsl = {
    cleanup_registry: [],
    addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { udp: require('node:dgram') } }
  };
  const signal = AbortSignal.timeout(3000);
  const server = new PRDC_JSLAB_UDP_SERVER(jsl, 0);
  let client;
  try {
    await once(server.com, 'listening', { signal });
    client = new PRDC_JSLAB_UDP(jsl, '127.0.0.1', server.com.address().port);
    await once(client.com, 'connect', { signal });
    const received = once(server.com, 'message', { signal });
    const payload = Buffer.from('loopback');
    await new Promise((resolve, reject) => {
      client.write(payload, (err, bytes) => err ? reject(err) : resolve(bytes));
    });
    const [message] = await received;
    assert.deepEqual(message, payload);
    assert.deepEqual(server.read(), [...payload]);
  } finally {
    client?.close();
    server.close();
  }
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('closed UDP sockets release JSLAB listeners and preserve caller listeners', async function(assert) {
  const { once } = require('node:events');
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const jsl = {
    cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { udp: require('node:dgram') } }
  };
  const signal = AbortSignal.timeout(3000);
  const server = new PRDC_JSLAB_UDP_SERVER(jsl, 0);
  const socket = server.com;
  try {
    await once(socket, 'listening', { signal });
    const caller = () => {};
    socket.on('message', caller);
    const closed = once(socket, 'close', { signal });
    server.close();
    await closed;
    assert.equal(socket.listenerCount('message'), 1);
    assert.equal(socket.listeners('message')[0], caller);
    assert.equal(socket.listenerCount('close'), 0);
    socket.emit('error', Error('late close notification'));
  } finally {
    server.close();
  }
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP writes settle when the native socket closes before its close notification', async function(assert) {
  const { once } = require('node:events');
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const jsl = {
    cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup, _setTimeout: setTimeout,
    inter: { env: { udp: require('node:dgram') } }
  };
  const signal = AbortSignal.timeout(3000);
  const client = new PRDC_JSLAB_UDP(jsl, '127.0.0.1', 9);
  const socket = client.com;
  try {
    await once(socket, 'connect', { signal });
    const closed = once(socket, 'close', { signal });
    socket.close();
    assert.equal(client.active, true);
    const failure = await new Promise(resolve => client.write(Buffer.from('closed'), resolve));
    assert.equal(failure.message, 'UDP connection is not active.');
    await closed;
    assert.equal(client.active, false);
    assert.equal(client.com, undefined);
    assert.equal(jsl.cleanup_registry.length, 0);
  } finally {
    client.close();
  }
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP bind conflicts report once and release the failed socket registration', async function(assert) {
  const { once } = require('node:events');
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const udp = require('node:dgram');
  const reports = [];
  const jsl = {
    cleanup_registry: [],
    addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { udp }, eval: { reportAsyncError: error => reports.push(error) } }
  };
  const signal = AbortSignal.timeout(3000);
  const original = new PRDC_JSLAB_UDP_SERVER(jsl, 0);
  let failed;
  try {
    await once(original.com, 'listening', { signal });
    const port = original.com.address().port;
    failed = new PRDC_JSLAB_UDP_SERVER(jsl, port);
    const rejected = failed.com;
    const [error] = await once(rejected, 'error', { signal });
    assert.equal(error.code, 'EADDRINUSE');
    assert.deepEqual(reports, [error]);
    assert.equal(failed.active, false);
    assert.equal(failed.com, undefined);
    assert.equal(jsl.cleanup_registry.length, 1);
    failed.close();

    const received = once(original.com, 'message', { signal });
    const sender = udp.createSocket('udp4');
    try {
      await new Promise((resolve, reject) => {
        sender.send('still listening', port, '127.0.0.1', error => error ? reject(error) : resolve());
      });
      assert.equal((await received)[0].toString(), 'still listening');
    } finally {
      sender.close();
    }
  } finally {
    failed?.close();
    original.close();
  }
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP reports active socket errors to the caller without losing the connection', function(assert) {
  const { client, socket } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpClientHarness();
  const fault = Error('temporary send failure');
  const reports = [];
  client.setOnError(error => reports.push(error));
  socket.handlers.error(fault);
  assert.deepEqual(reports, [fault]);
  assert.equal(client.active, true);
  assert.equal(client.com, socket);
  socket.handlers.close();
  socket.handlers.error(fault);
  assert.deepEqual(reports, [fault]);
  assert.equal(client.active, false);
  assert.equal(client.com, undefined);
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP routes error callback failures and ignores a rejection after socket close', async function(assert) {
  const { client, socket } = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_UDP_TEST_HELPER.createUdpClientHarness();
  const reports = [];
  const calls = [];
  client.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  const fault = Error('Native socket failure');
  let fail_late;
  const pending = new Promise((_resolve, reject) => { fail_late = reject; });
  pending.catch(() => {});
  try {
    client.setOnError(function(error) {
      calls.push([this, error]);
      throw Error('Current error callback failed');
    });
    socket.handlers.error(fault);
    client.setOnError(() => pending);
    socket.handlers.error(fault);
    socket.handlers.close();
    fail_late(Error('Retired error callback failed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, [[client, fault]]);
    assert.deepEqual(reports, ['Current error callback failed']);
  } finally {
    client.close();
  }
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP releases ownership on invalid startup and close during native connect or bind', async function(assert) {
  const { once } = require('node:events');
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const jsl = {
    cleanup_registry: [],
    addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { env: { udp: require('node:dgram') } }
  };
  assert.throws(() => new PRDC_JSLAB_UDP(jsl, '127.0.0.1', 65536), /port/i);
  assert.equal(jsl.cleanup_registry.length, 0);

  for(const start of [() => new PRDC_JSLAB_UDP(jsl, '127.0.0.1', 9), () => new PRDC_JSLAB_UDP_SERVER(jsl, 0)]) {
    const opening = start();
    const done = once(opening.com, 'close', { signal: AbortSignal.timeout(3000) });
    opening.close();
    opening.close();
    await done;
    assert.equal(opening.active, false);
    assert.equal(opening.com, undefined);
    assert.equal(jsl.cleanup_registry.length, 0);
  }
}, { tags: ['unit', 'networking', 'udp'] });

tests.add('UDP closes a connecting socket when a bind failure discards its queued close', async function(assert) {
  const { once } = require('node:events');
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const udp = require('node:dgram');
  const occupied = udp.createSocket('udp4');
  const signal = AbortSignal.timeout(3000);
  const reports = [];
  let client, socket, deadline, socket_closed;
  try {
    const listening = once(occupied, 'listening', { signal });
    occupied.bind(0, '127.0.0.1');
    await listening;
    const port = occupied.address().port;
    const jsl = {
      cleanup_registry: [],
      addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
      inter: {
        env: { udp: {
          createSocket(type) {
            socket = udp.createSocket(type);
            const bind = socket.bind.bind(socket);
            socket.bind = options => bind({ ...options, port, address: '127.0.0.1' });
            return socket;
          }
        } },
        eval: { reportAsyncError: error => reports.push(error) }
      }
    };
    client = new PRDC_JSLAB_UDP(jsl, '127.0.0.1', port);
    const closed = new Promise((resolve, reject) => {
      socket.once('close', () => {
        socket_closed = true;
        resolve();
      });
      deadline = setTimeout(() => reject(Error('UDP socket did not close after bind failure')), 3000);
    });
    client.close();
    await closed;
    assert.equal(client.active, false);
    assert.equal(client.com, undefined);
    assert.equal(jsl.cleanup_registry.length, 0);
    assert.deepEqual(reports, []);
  } finally {
    clearTimeout(deadline);
    client?.close();
    try {
      if(socket && !socket_closed) socket.close();
    } finally {
      occupied.close();
    }
  }
}, { tags: ['unit', 'networking', 'udp'] });

exports.MODULE_TESTS = tests;
