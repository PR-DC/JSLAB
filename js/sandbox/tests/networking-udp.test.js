/**
 * @file JSLAB networking UDP submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();

tests.add('UDP client toggles active state based on connect result', async function(assert) {
  const { once } = require('node:events');
  const server = udpServer(0);
  let connected, failed;
  try {
    await once(server.com, 'listening', { signal: AbortSignal.timeout(3000) });
    const port = server.com.address().port;
    connected = udp('127.0.0.1', port);
    assert.equal(connected.active, false);
    await once(connected.com, 'connect', { signal: AbortSignal.timeout(3000) });
    assert.equal(connected.active, true);
    assert.equal(connected.com.remoteAddress().port, port);
    assert.equal(connected.com.remoteAddress().address, '127.0.0.1');
    failed = udp('::1', port);
    let error;
    failed.setOnError(value => { error = value; });
    await assert.waitFor(() => error, 'IPv4 socket rejects IPv6 endpoint');
    assert.ok(error.code);
    assert.equal(failed.active, false);
    assert.equal(failed.com, undefined);
  } finally {
    failed?.close();
    connected?.close();
    server.close();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'udp'],
  gui_requires: ['native-udp'] });

tests.add('UDP client writes only when active and deletes socket on close', async function(assert) {
  const { once } = require('node:events');
  const server = udpServer(0);
  let client;
  try {
    const signal = AbortSignal.timeout(3000);
    await once(server.com, 'listening', { signal });
    client = udp('127.0.0.1', server.com.address().port);
    await once(client.com, 'connect', { signal });
    const incoming = once(server.com, 'message', { signal });
    const written = await new jsl._Promise((resolve, reject) => {
      client.write('abc', (error, bytes) => error ? reject(error) : resolve(bytes));
    });
    assert.equal(written, 3);
    assert.equal((await incoming)[0].toString(), 'abc');
    const closed = once(client.com, 'close', { signal });
    client.close();
    const failure = await new jsl._Promise(resolve => client.write('ignored', resolve));
    assert.equal(failure.message, 'UDP connection is not active.');
    await closed;
    assert.equal(client.active, false);
    assert.equal(client.com, undefined);
    assert.deepEqual(server.read(), [97, 98, 99]);
  } finally {
    client?.close();
    server.close();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'udp'],
  gui_requires: ['native-udp'] });

tests.add('UDP write completions belong to the workspace that issued the write', async function(assert) {
  const { once } = require('node:events');
  const server = udpServer(0);
  const results = [];
  let client;
  try {
    const signal = AbortSignal.timeout(3000);
    await once(server.com, 'listening', { signal });
    client = udp('127.0.0.1', server.com.address().port);
    const socket = client.com;
    await once(socket, 'connect', { signal });
    const receiver = await new jsl._Promise((resolve, reject) => {
      socket.send('reference', function(error) {
        if(error) reject(error);
        else resolve(this);
      });
    });
    client.write('x', function(error, bytes) { results.push([this === receiver, error, bytes]); });
    await assert.waitFor(() => results.length === 1, 'Current UDP write completes');
    client.write('old', () => results.push('old datagram'));
    client.setOnError(() => results.push('old socket error'));
    jsl.inter.execution.clearWorkspaceResources();
    client.write('fresh', error => results.push(error.message));
    await assert.waitFor(() => results.length >= 2, 'Inactive write completes in the current workspace');
    assert.deepEqual(results, [[true, null, 1], 'UDP connection is not active.']);
  } finally {
    client?.close();
    server.close();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'udp'],
  gui_requires: ['native-udp'] });

tests.add('UDP write completion failures are reported only in the owning workspace', async function(assert) {
  const { once } = require('node:events');
  const server = udpServer(0);
  let client;
  try {
    const signal = AbortSignal.timeout(5000);
    await once(server.com, 'listening', { signal });
    client = udp('127.0.0.1', server.com.address().port);
    await once(client.com, 'connect', { signal });
    let reject, completed = 0;
    const current = new jsl._Promise((_resolve, fail) => { reject = fail; });
    const complete = () => { completed++; return current; };
    for(let index = 0; index < 100; index++) client.write('current', complete);
    await assert.waitFor(() => completed === 100, 'UDP sends finish in the current workspace');
    reject(Error('Current write callback failed'));
    await new jsl._Promise(setImmediate);
    client.write('old', () => { throw Error('Old write callback failed'); });
    jsl.inter.execution.clearWorkspaceResources();
    await new jsl._Promise(setImmediate);
  } finally {
    client?.close();
    server.close();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'udp'],
  gui_requires: ['native-udp'], expected_command_errors: [/^Error: Current write callback failed(?:\n|$)/] });

tests.add('UDP server buffers messages and supports callback mode', async function(assert) {
  const { once } = require('node:events');
  const server = udpServer(0);
  let client;
  try {
    const signal = AbortSignal.timeout(3000);
    await once(server.com, 'listening', { signal });
    client = udp('127.0.0.1', server.com.address().port);
    await once(client.com, 'connect', { signal });
    const send = async data => {
      const incoming = once(server.com, 'message', { signal });
      client.write(Buffer.from(data));
      await incoming;
    };
    await send([1, 2, 3]);
    assert.equal(server.availableBytes(), 3);
    assert.deepEqual(server.read(2), [1, 2]);
    await send([4, 5]);
    assert.equal(server.availableBytes(), 3);
    assert.deepEqual(server.read(), [3, 4, 5]);
    const received = [];
    server.setOnData(data => received.push(...data));
    await send([9, 8]);
    assert.deepEqual(received, [9, 8]);
    assert.equal(server.availableBytes(), 0);
  } finally {
    client?.close();
    server.close();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'udp'],
  gui_requires: ['native-udp'] });

tests.add('UDP async delivery bounds pending datagrams and reports one overflow per backlog', async function(assert) {
  const { once } = require('node:events');
  const server = udpServer(0);
  const received = [];
  let client, finish;
  try {
    const signal = AbortSignal.timeout(5000);
    await once(server.com, 'listening', { signal });
    client = udp('127.0.0.1', server.com.address().port);
    await once(client.com, 'connect', { signal });
    server.setOnData(data => {
      const value = data.readUInt16LE();
      received.push(value);
      if(value === 0 || value === 400) return new jsl._Promise(resolve => { finish = resolve; });
    });
    const send = async value => {
      const datagram = Buffer.alloc(2);
      datagram.writeUInt16LE(value);
      const incoming = once(server.com, 'message', { signal });
      client.write(datagram);
      assert.equal((await incoming)[0].readUInt16LE(), value);
    };
    for(let value = 0; value <= 300; value++) await send(value);
    assert.deepEqual(received, [0]);
    finish();
    await assert.waitFor(() => received.length === 257, 'UDP drains the bounded queue');
    assert.deepEqual(received, Array.from({ length: 257 }, (_, index) => index));
    await send(400);
    await send(401);
    const receiver = server._data_receiver;
    const closed = once(server.com, 'close', { signal });
    server.close();
    await closed;
    await assert.waitFor(() => !receiver.busy, 'Closed receiver stops draining');
    finish();
    await new jsl._Promise(setImmediate);
    assert.equal(received.at(-1), 400);
  } finally {
    finish?.();
    client?.close();
    server.close();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'udp'],
  gui_requires: ['native-udp'], expected_command_errors: [/^RangeError: UDP receive queue is full\./] });

tests.add('UDP socket errors observe a shared callback failure once per endpoint', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'UDP socket errors observe a shared callback failure once per endpoint',
    workspace_fixture: fixtures['native-socket-faults'],
    fun: async function(assert, faults) {
      const { once } = require('node:events');
      const signal = AbortSignal.timeout(3000);
      const server = udpServer(0);
      const callbacks = [];
      let client, reject;
      const pending = new jsl._Promise((_resolve, fail) => { reject = fail; });
      const handler = function() { callbacks.push(this); return pending; };
      try {
        await once(server.com, 'listening', { signal });
        client = udp('127.0.0.1', server.com.address().port);
        await once(client.com, 'connect', { signal });
        client.setOnError(handler);
        server.setOnError(handler);
        for(let index = 0; index < 64; index++) {
          faults.error(client.com, Error('client error'));
          faults.error(server.com, Error('server error'));
        }
        assert.equal(callbacks.filter(endpoint => endpoint === client).length, 64);
        assert.equal(callbacks.filter(endpoint => endpoint === server).length, 64);
        reject(Error('shared socket error handler failure'));
        await new jsl._Promise(setImmediate);
      } finally {
        client?.close();
        server.close();
      }
    }
  }, assert);
}, { tags: ['gui', 'runtime-networking-loopback', 'runtime-native-socket-faults', 'networking', 'udp'],
  gui_requires: ['native-udp'], gui_overrides: ['native-socket-faults'], expected_command_errors: [/^Error: shared socket error handler failure(?:\n|$)/, /^Error: shared socket error handler failure(?:\n|$)/] });

tests.add('UDP receive delivery reports a shared failure once and drains datagrams in order', async function(assert) {
  const { once } = require('node:events');
  const server = udpServer(0);
  const received = [];
  let client, reject;
  const pending = new jsl._Promise((_resolve, fail) => { reject = fail; });
  try {
    const signal = AbortSignal.timeout(5000);
    await once(server.com, 'listening', { signal });
    client = udp('127.0.0.1', server.com.address().port);
    await once(client.com, 'connect', { signal });
    const send = async value => {
      const incoming = once(server.com, 'message', { signal });
      client.write(Buffer.of(value));
      assert.equal((await incoming)[0][0], value);
    };
    server.setOnData(data => { received.push(data[0]); return pending; });
    for(let value = 0; value < 100; value++) await send(value);
    assert.deepEqual(received, [0]);
    reject(Error('shared receive failure'));
    await assert.waitFor(() => received.length === 100 && !server._data_receiver.busy, 'All queued datagrams drain');
    assert.deepEqual(received, Array.from({ length: 100 }, (_, index) => index));
    server.setOnData(() => pending);
    await send(100);
    await assert.waitFor(() => !server._data_receiver.busy, 'New receive callback settles');
  } finally {
    client?.close();
    server.close();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'udp'],
  gui_requires: ['native-udp'], expected_command_errors: [/^Error: shared receive failure(?:\n|$)/, /^Error: shared receive failure(?:\n|$)/] });

tests.add('UDP refreshes workspace metadata after a receive callback settles while its socket is current', async function(assert) {
  const { main } = gui_test_app;
  const type = '#workspace [variable="gui_udp_callback_value"] .col-2';
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'globalThis.gui_udp_callback_server = udpServer(0);',
      'gui_udp_callback_server.setOnData(async () => {',
      '  globalThis.gui_udp_callback_value = 1;',
      '  await new jsl._Promise(resolve => { globalThis.gui_udp_callback_release = resolve; });',
      '  gui_udp_callback_value = "received";',
      '});',
      'await new jsl._Promise(resolve => gui_udp_callback_server.com.once("listening", resolve));',
      'globalThis.gui_udp_callback_client = udp("127.0.0.1", gui_udp_callback_server.com.address().port);',
      'await new jsl._Promise(resolve => gui_udp_callback_client.com.once("connect", resolve));',
      'jsl._setTimeout(() => gui_udp_callback_client.write("datagram"), 150);'
    ].join('\n'), 'gui-udp-callback-scheduled');
    await main.waitFor(selector => document.querySelector(selector)?.textContent === 'number',
      'UDP receive callback publishes its first workspace value', 10000, type);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'jsl._setTimeout(gui_udp_callback_release, 150);', 'gui-udp-callback-release');
    await main.waitFor(selector => document.querySelector(selector)?.textContent === 'string',
      'UDP receive callback publishes its final workspace value', 10000, type);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'globalThis.gui_udp_callback_client?.close(); globalThis.gui_udp_callback_server?.close();',
      'globalThis.gui_udp_callback_release?.(); delete globalThis.gui_udp_callback_release;',
      'delete globalThis.gui_udp_callback_client; delete globalThis.gui_udp_callback_server;',
      'delete globalThis.gui_udp_callback_value;'
    ].join('\n'), 'gui-udp-callback-removed');
  }
}, { tags: ['gui', 'runtime-networking-loopback', 'networking', 'udp'],
  gui_requires: ['native-udp'] });

tests.add('UDP server close releases socket and cleanup callback is registered', async function(assert) {
  const { once } = require('node:events');
  const before = new Set(jsl.cleanup_registry);
  const server = udpServer(0);
  try {
    const socket = server.com;
    const signal = AbortSignal.timeout(3000);
    await once(socket, 'listening', { signal });
    const registered = jsl.cleanup_registry.filter(entry => !before.has(entry));
    assert.equal(registered.length, 1);
    assert.equal(registered[0].obj, server);
    const closed = once(socket, 'close', { signal });
    jsl.inter.execution.clearWorkspaceResources();
    await closed;
    assert.equal(server.active, false);
    assert.equal(server.com, undefined);
    assert.ok(!jsl.cleanup_registry.includes(registered[0]));
  } finally {
    server.close();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'udp'],
  gui_requires: ['native-udp'] });

tests.add('UDP delivers a datagram through the native connected socket', async function(assert) {
  const { once } = require('node:events');
  const initial_cleanup = jsl.cleanup_registry.length;
  const signal = AbortSignal.timeout(3000);
  const server = udpServer(0);
  let client;
  try {
    await once(server.com, 'listening', { signal });
    client = udp('127.0.0.1', server.com.address().port);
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
  assert.equal(jsl.cleanup_registry.length, initial_cleanup);
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'udp'], gui_requires: ['native-udp'] });

tests.add('closed UDP sockets release JSLAB listeners and preserve caller listeners', async function(assert) {
  const { once } = require('node:events');
  const signal = AbortSignal.timeout(3000);
  const server = udpServer(0);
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
  } finally {
    server.close();
  }
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'udp'], gui_requires: ['native-udp'] });

tests.add('UDP writes settle when the native socket closes before its close notification', async function(assert) {
  const { once } = require('node:events');
  const initial_cleanup = jsl.cleanup_registry.length;
  const signal = AbortSignal.timeout(3000);
  const client = udp('127.0.0.1', 9);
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
    assert.equal(jsl.cleanup_registry.length, initial_cleanup);
  } finally {
    client.close();
  }
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'udp'], gui_requires: ['native-udp'] });

tests.add('UDP bind conflicts report once and release the failed socket registration', async function(assert) {
  const { once } = require('node:events');
  const dgram = require('node:dgram');
  const reports = [];
  const initial_cleanup = jsl.cleanup_registry.length;
  const signal = AbortSignal.timeout(3000);
  const original = udpServer(0);
  let failed;
  try {
    await once(original.com, 'listening', { signal });
    const port = original.com.address().port;
    failed = udpServer(port);
    failed.setOnError(error => reports.push(error));
    const rejected = failed.com;
    const [error] = await once(rejected, 'error', { signal });
    assert.equal(error.code, 'EADDRINUSE');
    assert.deepEqual(reports, [error]);
    assert.equal(failed.active, false);
    assert.equal(failed.com, undefined);
    assert.equal(jsl.cleanup_registry.length, initial_cleanup + 1);
    failed.close();

    const received = once(original.com, 'message', { signal });
    const sender = dgram.createSocket('udp4');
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
  assert.equal(jsl.cleanup_registry.length, initial_cleanup);
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'udp'], gui_requires: ['native-udp'] });

tests.add('UDP reports active socket errors to the caller without losing the connection', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'UDP reports active socket errors to the caller without losing the connection',
    workspace_fixture: fixtures['native-socket-faults'],
    fun: async function(assert, faults) {
      const { once } = require('node:events');
      const signal = AbortSignal.timeout(3000);
      const server = udpServer(0);
      const reports = [];
      let client;
      try {
        await once(server.com, 'listening', { signal });
        client = udp('127.0.0.1', server.com.address().port);
        const socket = client.com;
        await once(socket, 'connect', { signal });
        client.setOnError(error => reports.push(error));
        const fault = Error('temporary send failure');
        faults.error(socket, fault);
        assert.deepEqual(reports, [fault]);
        assert.equal(client.active, true);
        assert.equal(client.com, socket);
        const incoming = once(server.com, 'message', { signal });
        client.write('still connected');
        assert.equal((await incoming)[0].toString(), 'still connected');
        const closed = once(socket, 'close', { signal });
        socket.close();
        await closed;
        faults.error(socket, fault);
        assert.deepEqual(reports, [fault]);
        assert.equal(client.active, false);
        assert.equal(client.com, undefined);
      } finally {
        client?.close();
        server.close();
      }
    }
  }, assert);
}, { tags: ['gui', 'runtime-networking-loopback', 'runtime-native-socket-faults', 'networking', 'udp'],
  gui_requires: ['native-udp'], gui_overrides: ['native-socket-faults'] });

tests.add('UDP routes error callback failures and ignores a rejection after socket close', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'UDP routes error callback failures and ignores a rejection after socket close',
    workspace_fixture: fixtures['native-socket-faults'],
    fun: async function(assert, faults) {
      const { once } = require('node:events');
      const signal = AbortSignal.timeout(3000);
      const server = udpServer(0);
      const calls = [];
      let client, fail_late;
      const pending = new jsl._Promise((_resolve, reject) => { fail_late = reject; });
      try {
        await once(server.com, 'listening', { signal });
        client = udp('127.0.0.1', server.com.address().port);
        const socket = client.com;
        await once(socket, 'connect', { signal });
        const fault = Error('Native socket failure');
        client.setOnError(function(error) {
          calls.push([this, error]);
          throw Error('Current error callback failed');
        });
        faults.error(socket, fault);
        client.setOnError(() => pending);
        faults.error(socket, fault);
        const closed = once(socket, 'close', { signal });
        socket.close();
        await closed;
        fail_late(Error('Retired error callback failed'));
        await new jsl._Promise(setImmediate);
        assert.equal(calls.length, 1);
        assert.equal(calls[0][0], client);
        assert.equal(calls[0][1], fault);
      } finally {
        client?.close();
        server.close();
      }
    }
  }, assert);
}, { tags: ['gui', 'runtime-networking-loopback', 'runtime-native-socket-faults', 'networking', 'udp'],
  gui_requires: ['native-udp'], gui_overrides: ['native-socket-faults'], expected_command_errors: [/^Error: Current error callback failed(?:\n|$)/] });

tests.add('UDP releases ownership on invalid startup and close during native connect or bind', async function(assert) {
  const { once } = require('node:events');
  const initial_cleanup = jsl.cleanup_registry.length;
  assert.throws(() => udp('127.0.0.1', 65536), /port/i);
  assert.equal(jsl.cleanup_registry.length, initial_cleanup);

  for(const start of [() => udp('127.0.0.1', 9), () => udpServer(0)]) {
    const opening = start();
    const done = once(opening.com, 'close', { signal: AbortSignal.timeout(3000) });
    opening.close();
    opening.close();
    await done;
    assert.equal(opening.active, false);
    assert.equal(opening.com, undefined);
    assert.equal(jsl.cleanup_registry.length, initial_cleanup);
  }
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'udp'], gui_requires: ['native-udp'] });

tests.add('UDP closes a connecting socket when a bind failure discards its queued close', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'UDP closes a connecting socket when a bind failure discards its queued close',
    workspace_fixture: fixtures['native-socket-faults'],
    fun: async function(assert, faults) {
      const { once } = require('node:events');
      const signal = AbortSignal.timeout(3000);
      const { createSocket } = require('node:dgram');
      const before = jsl.cleanup_registry.length;
      const occupied = createSocket('udp4');
      let client, socket, closed = false;
      try {
        const listening = once(occupied, 'listening', { signal });
        occupied.bind(0, '127.0.0.1');
        await listening;
        const port = occupied.address().port;
        const errors = [], reports = [];
        client = faults.connectFromOccupiedPort(port, () => udp('127.0.0.1', port));
        socket = client.com;
        socket.once('close', () => { closed = true; });
        socket.once('error', error => errors.push(error.code));
        client.setOnError(error => reports.push(error));
        client.close();
        await assert.waitFor(() => closed, 'Native UDP socket closes after bind failure');
        assert.deepEqual(errors, ['EADDRINUSE']);
        assert.deepEqual(reports, []);
        assert.equal(client.active, false);
        assert.equal(client.com, undefined);
        assert.equal(jsl.cleanup_registry.length, before);
      } finally {
        client?.close();
        if(socket && !closed) {
          try { socket.close(); } catch(error) {
            if(error.code !== 'ERR_SOCKET_DGRAM_NOT_RUNNING') throw error;
          }
        }
        occupied.close();
      }
    }
  }, assert);
}, { tags: ['gui', 'runtime-networking-loopback', 'runtime-native-socket-faults', 'networking', 'udp'],
  gui_requires: ['native-udp'], gui_overrides: ['native-socket-faults'] });

exports.MODULE_TESTS = tests;
