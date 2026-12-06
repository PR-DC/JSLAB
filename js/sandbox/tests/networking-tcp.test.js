/**
 * @file JSLAB networking TCP submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

/**
 * Runs a Command Window scenario against the tester's real loopback echo peer.
 * @param {string} name Scenario name.
 * @param {Function} fun Workspace assertions receiving the peer port.
 * @param {RegExp[]} expected_command_errors Deliberate callback errors.
 */
function addTcpLoopbackTest(name, fun, expected_command_errors = []) {
  tests.add(name, async function(assert, fixtures) {
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name, fun }, assert, fixtures['tcp-loopback'].port);
  }, { tags: ['gui', 'runtime-networking-loopback', 'networking', 'tcp'],
    gui_requires: ['native-tcp'], gui_overrides: ['tcp-loopback'], expected_command_errors });
}

addTcpLoopbackTest('TCP client buffers incoming data and supports callback mode', async function(assert, port) {
  const { once } = require('node:events');
  let connected = 0;
  const client = tcp('127.0.0.1', port, () => { connected++; });
  try {
    await once(client.com, 'connect', { signal: AbortSignal.timeout(3000) });
    assert.equal(client.com.timeout, 0);
    assert.equal(client.active, true);
    assert.equal(connected, 1);
    client.write(Buffer.of(10, 20, 30));
    await assert.waitFor(() => client.availableBytes() === 3, 'Echo bytes available');
    assert.deepEqual(client.read(2), [10, 20]);
    assert.deepEqual(client.read(), [30]);
    const received = [];
    client.setOnData(data => received.push(...data));
    client.write(Buffer.of(1, 2));
    await assert.waitFor(() => received.length === 2, 'Echo callback receives both bytes');
    assert.deepEqual(received, [1, 2]);
    assert.equal(client.availableBytes(), 0);
  } finally {
    client.close();
  }
});

addTcpLoopbackTest('buffered TCP reads preserve order across compaction and keep exposed buffers live', async function(assert, port) {
  const { once } = require('node:events');
  const client = tcp('127.0.0.1', port);
  try {
    await once(client.com, 'connect', { signal: AbortSignal.timeout(3000) });
    const bytes = Buffer.from(Array.from({ length: 4096 }, (_, index) => index % 251));
    for(let offset = 0; offset < bytes.length; offset += 64) {
      client.write(bytes.subarray(offset, offset + 64));
      await assert.waitFor(() => client.availableBytes() === offset + 64, 'Echo chunk fully received');
    }
    const initial = client._read_chunks;
    assert.ok(initial.length >= 64);
    for(let offset = 0; offset < 2048; offset += 32) {
      assert.deepEqual(client.read(32), [...bytes.subarray(offset, offset + 32)]);
    }
    assert.equal(initial[0], undefined);
    assert.ok(client._read_chunks.length < initial.length);
    const live = client.buffer;
    assert.deepEqual(live, [...bytes.subarray(2048)]);
    assert.equal(client._read_chunks.length, 0);
    client.write(Buffer.of(22));
    await assert.waitFor(() => live.length === 2049, 'Echo updates the exposed buffer');
    assert.equal(live.at(-1), 22);
    assert.deepEqual(client.read(1.9), [bytes[2048]]);
    assert.equal(client.buffer, live);
    assert.equal(live[0], bytes[2049]);
    client.buffer = [11, 12];
    assert.deepEqual(client.read(-1), []);
    assert.deepEqual(client.read(NaN), []);
    assert.deepEqual(client.read(), [11, 12]);
    assert.equal(client.availableBytes(), 0);
  } finally {
    client.close();
  }
});

addTcpLoopbackTest('buffered TCP keeps decoded text and earlier bytes in ordered chunks', async function(assert, port) {
  const { once } = require('node:events');
  const client = tcp('127.0.0.1', port);
  try {
    await once(client.com, 'connect', { signal: AbortSignal.timeout(3000) });
    client.write(Buffer.of(42));
    await assert.waitFor(() => client.availableBytes() === 1, 'Echo delivers the binary byte');
    client.com.setEncoding('utf8');
    client.write('a\u00e9\u{1f642}');
    await assert.waitFor(() => client.availableBytes() === 4, 'Echo delivers decoded code points');
    client.write('b');
    await assert.waitFor(() => client.availableBytes() === 5, 'Echo delivers the final character');
    assert.equal(client._read_buffer_shared, false);
    assert.deepEqual(client.read(3), [42, 'a', '\u00e9']);
    assert.deepEqual(client.read(), ['\u{1f642}', 'b']);
  } finally {
    client.close();
  }
});

addTcpLoopbackTest('TCP client pauses for async receive callbacks and retires queued input on close', async function(assert, port) {
  const { once } = require('node:events');
  const client = tcp('127.0.0.1', port);
  const received = [];
  let release;
  try {
    await once(client.com, 'connect', { signal: AbortSignal.timeout(3000) });
    client.setOnData(data => {
      received.push(...data);
      if(data[0] !== 2) return new jsl._Promise((_resolve, reject) => { release = reject; });
    });
    client.write(Buffer.of(1));
    await assert.waitFor(() => client.com.isPaused(), 'First callback pauses the TCP stream');
    client.write(Buffer.of(2));
    assert.deepEqual(received, [1]);
    release(Error('active callback failed'));
    await assert.waitFor(() => received.length === 2 && !client.com.isPaused(), 'TCP stream recovered');
    client.write(Buffer.of(3));
    await assert.waitFor(() => client.com.isPaused(), 'Second callback pauses the TCP stream');
    client.write(Buffer.of(4));
    await assert.waitFor(() => client.com.readableLength === 1, 'Final byte reaches the paused stream');
    const closed = once(client.com, 'close', { signal: AbortSignal.timeout(3000) });
    client.close();
    await closed;
    release(Error('late callback'));
    await new jsl._Promise(setImmediate);
    assert.deepEqual(received, [1, 2, 3]);
  } finally {
    client.close();
    release?.(Error('cleanup'));
  }
}, [/^Error: active callback failed(?:\n|$)/]);

tests.add('TCP discards pending receives when the socket is closed without a close event', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'TCP discards pending receives when the socket is closed without a close event',
    workspace_fixture: fixtures['native-socket-faults'],
    fun: async function(assert, faults) {
      const { once } = require('node:events');
      const signal = AbortSignal.timeout(5000);
      for(const server_side of [false, true]) {
        const listener = tcpServer('127.0.0.1', 0);
        let client, finish;
        try {
          await once(listener.server, 'listening', { signal });
          const connected = once(listener.server, 'connection', { signal });
          client = tcp('127.0.0.1', listener.server.address().port);
          const [peer] = await connected;
          await assert.waitFor(() => client.active, 'TCP client connects');
          const endpoint = server_side ? listener : client;
          const socket = server_side ? peer : client.com;
          const received = [];
          let disconnected = 0;
          listener.setOnDisconnect(() => { disconnected++; });
          endpoint.setOnData((...args) => {
            received.push(...args.at(-1));
            return new jsl._Promise(resolve => { finish = resolve; });
          });
          const sender = server_side ? client.com : peer;
          sender.write(Buffer.of(1));
          await assert.waitFor(() => socket.isPaused(), 'First byte pauses the TCP stream');
          sender.write(Buffer.of(2));
          await assert.waitFor(() => socket.readableLength === 1, 'Second byte reaches the paused stream');
          faults.hideClose(socket, server_side ? listener._peer_events.get(peer).close : client._socket_events.close);
          const closed = once(socket, 'close', { signal });
          socket.destroy();
          await closed;
          await assert.waitFor(() => server_side ? !Object.hasOwn(listener.sockets, peer.sid) : !client.active,
            'The receiver retires the native socket without its close notification');
          if(server_side) assert.equal(disconnected, 1);
          finish();
          await new jsl._Promise(setImmediate);
          assert.deepEqual(received, [1]);
        } finally {
          listener.close();
          client?.close();
          finish?.();
        }
      }
    }
  }, assert);
}, { tags: ['gui', 'runtime-networking-loopback', 'runtime-native-socket-faults', 'networking', 'tcp'],
  gui_requires: ['native-tcp'], gui_overrides: ['native-socket-faults'] });

addTcpLoopbackTest('TCP keeps draining receive callbacks when a socket pause listener throws', async function(assert, port) {
  const { once } = require('node:events');
  const client = tcp('127.0.0.1', port);
  const received = [];
  let finish;
  try {
    await once(client.com, 'connect', { signal: AbortSignal.timeout(3000) });
    client.com.once('pause', () => { throw Error('Socket pause listener failed'); });
    client.setOnData(data => {
      received.push(...data);
      if(data[0] === 1) return new jsl._Promise(resolve => { finish = resolve; });
    });
    client.write(Buffer.of(1));
    await assert.waitFor(() => client.com.isPaused(), 'Callback pauses the real TCP stream');
    client.write(Buffer.of(2));
    assert.deepEqual(received, [1]);
    finish();
    await assert.waitFor(() => received.length === 2, 'TCP stream resumes after callback');
    assert.deepEqual(received, [1, 2]);
    assert.equal(client.com.isPaused(), false);
  } finally {
    finish?.();
    client.close();
  }
}, [/^Error: Socket pause listener failed(?:\n|$)/]);

addTcpLoopbackTest('TCP receive thenable is read once and holds back subsequent packets', async function(assert, port) {
  const { once } = require('node:events');
  const client = tcp('127.0.0.1', port);
  const received = [];
  let reads = 0, release;
  const pending = {
    get then() {
      if(++reads > 1) throw Error('then read twice');
      return function(resolve) {
        if(this !== pending) throw Error('incorrect then receiver');
        release = resolve;
      };
    }
  };
  try {
    await once(client.com, 'connect', { signal: AbortSignal.timeout(3000) });
    client.setOnData(data => {
      received.push(...data);
      if(data[0] === 1) return pending;
    });
    client.write(Buffer.of(1));
    await assert.waitFor(() => release && client.com.isPaused(), 'Async callback holds the TCP stream');
    client.write(Buffer.of(2));
    assert.deepEqual(received, [1]);
    release();
    await assert.waitFor(() => received.length === 2, 'TCP stream delivers the next byte');
    assert.deepEqual(received, [1, 2]);
    assert.equal(reads, 1);
  } finally {
    release?.();
    client.close();
  }
});

tests.add('TCP client delegates socket options, errors, writes and close', async function(assert) {
  const { once } = require('node:events');
  const { createServer } = require('node:net');
  const signal = AbortSignal.timeout(3000);
  const listener = createServer();
  let client, peer;
  try {
    const listening = once(listener, 'listening', { signal });
    listener.listen(0, '127.0.0.1');
    await listening;
    const accepted = once(listener, 'connection', { signal });
    client = tcp('127.0.0.1', listener.address().port);
    const connected = once(client.com, 'connect', { signal });
    const queued = new jsl._Promise((resolve, reject) => {
      assert.equal(client.write('queued', error => error ? reject(error) : resolve()), true);
    });
    [peer] = await accepted;
    await connected;
    client.setKeepAlive(true, 1000);
    client.setNoDelay(true);
    client.setTimeout(250);
    assert.equal(client.com.timeout, 250);
    const sent = [];
    peer.on('data', data => sent.push(...data));
    await queued;
    await new jsl._Promise((resolve, reject) => {
      assert.equal(client.write('hello', error => error ? reject(error) : resolve()), true);
    });
    await assert.waitFor(() => Buffer.from(sent).toString() === 'queuedhello', 'TCP peer received queued and active writes');
    const reported = new jsl._Promise(resolve => client.setOnError(resolve));
    const closed = new jsl._Promise(resolve => client.com.once('close', resolve));
    peer.resetAndDestroy();
    const error = await reported;
    assert.equal(error.code, 'ECONNRESET');
    await closed;
    assert.equal(client.active, false);
    client.close();
    assert.equal(client.com.destroyed, true);
  } finally {
    client?.close();
    peer?.destroy();
    if(listener.listening) await new jsl._Promise(resolve => listener.close(resolve));
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'tcp'],
  gui_requires: ['native-tcp'] });

addTcpLoopbackTest('TCP client cleanup retains only open connections during retries', async function(assert, port) {
  const { once } = require('node:events');
  const { createServer } = require('node:net');
  const signal = AbortSignal.timeout(5000);
  const before = jsl.cleanup_registry.length;
  const client = tcp('127.0.0.1', port);
  const reserved = createServer();
  let retry;
  try {
    await once(client.com, 'connect', { signal });
    const listening = once(reserved, 'listening', { signal });
    reserved.listen(0, '127.0.0.1');
    await listening;
    const refused_port = reserved.address().port;
    await new jsl._Promise(resolve => reserved.close(resolve));
    assert.equal(jsl.cleanup_registry.length, before + 1);
    for(let attempt = 0; attempt < 100; attempt++) {
      const refused = attempt % 2 === 0;
      retry = tcp('127.0.0.1', refused ? refused_port : port);
      assert.equal(jsl.cleanup_registry.length, before + 2);
      const closed = new jsl._Promise(resolve => retry.com.once('close', resolve));
      if(refused) {
        const error = await new jsl._Promise(resolve => retry.setOnError(resolve));
        assert.equal(error.code, 'ECONNREFUSED');
      } else {
        await once(retry.com, 'connect', { signal });
        retry.close();
      }
      await closed;
      assert.equal(jsl.cleanup_registry.length, before + 1);
    }
    await jsl.doCleanup();
    assert.equal(client.active, false);
    assert.equal(client.com.destroyed, true);
    assert.equal(jsl.cleanup_registry.length, before);
  } finally {
    if(reserved.listening) reserved.close();
    retry?.close();
    client.close();
  }
});

tests.add('TCP connection callbacks refresh workspace before and after awaiting work', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const port = fixtures['tcp-loopback'].port;
  const type = '#workspace [variable="gui_tcp_callback_value"] .col-2';
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'jsl._setTimeout(() => {',
      '  globalThis.gui_tcp_callback_client = tcp("127.0.0.1", ' + port + ', async () => {',
      '    globalThis.gui_tcp_callback_value = 1;',
      '    await new jsl._Promise(resolve => { globalThis.gui_tcp_callback_release = resolve; });',
      '    gui_tcp_callback_value = "connected";',
      '  });',
      '}, 150);'
    ].join('\n'), 'gui-tcp-callback-scheduled');
    await main.waitFor(selector => document.querySelector(selector)?.textContent === 'number',
      'TCP connect callback publishes its first workspace value', 10000, type);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'jsl._setTimeout(gui_tcp_callback_release, 150);', 'gui-tcp-callback-release');
    await main.waitFor(selector => document.querySelector(selector)?.textContent === 'string',
      'TCP connect callback publishes its final workspace value', 10000, type);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'globalThis.gui_tcp_callback_client?.close(); globalThis.gui_tcp_callback_release?.();',
      'delete globalThis.gui_tcp_callback_client; delete globalThis.gui_tcp_callback_release;',
      'delete globalThis.gui_tcp_callback_value;'
    ].join('\n'), 'gui-tcp-callback-removed');
  }
}, { tags: ['gui', 'runtime-networking-loopback', 'networking', 'tcp'],
  gui_requires: ['native-tcp'], gui_overrides: ['tcp-loopback'] });

addTcpLoopbackTest('renewing a TCP timeout keeps one listener for the same callback', async function(assert, port) {
  const { once } = require('node:events');
  const client = tcp('127.0.0.1', port);
  let fired = 0;
  const onTimeout = () => { fired++; };
  try {
    await once(client.com, 'connect', { signal: AbortSignal.timeout(3000) });
    for(let attempt = 0; attempt < 128; attempt++) {
      client.setTimeout(50 + attempt, onTimeout);
      assert.equal(client.com.listenerCount('timeout'), 1);
    }
    assert.equal(client.com.timeout, 177);
    await once(client.com, 'timeout', { signal: AbortSignal.timeout(3000) });
    assert.equal(fired, 1);
    assert.equal(client.com.listenerCount('timeout'), 0);
    client.setTimeout(50, onTimeout);
    await once(client.com, 'timeout', { signal: AbortSignal.timeout(3000) });
    assert.equal(fired, 2);
  } finally {
    client.close();
  }
});

addTcpLoopbackTest('TCP client retires native timeout callbacks on disable and close', async function(assert, port) {
  const { once } = require('node:events');
  const client = tcp('127.0.0.1', port);
  const socket = client.com;
  const events = [];
  const external = () => events.push('external');
  socket.on('timeout', external);
  try {
    await once(socket, 'connect', { signal: AbortSignal.timeout(3000) });
    for(let attempt = 0; attempt < 100; attempt++) {
      client.setTimeout(60, () => events.push('canceled'));
      assert.equal(socket.listenerCount('timeout'), 2);
      client.setTimeout(0);
      assert.deepEqual(socket.listeners('timeout'), [external]);
    }
    client.setTimeout(60, function() {
      assert.equal(this, socket);
      events.push('fired');
    });
    client.setTimeout(60, () => events.push('also fired'));
    await once(socket, 'timeout', { signal: AbortSignal.timeout(3000) });
    assert.deepEqual(events, ['external', 'fired', 'also fired']);
    assert.deepEqual(socket.listeners('timeout'), [external]);
    client.setTimeout(60, () => events.push('closed'));
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(3000) });
    client.close();
    await closed;
    client.setTimeout(60, () => events.push('too late'));
    assert.deepEqual(socket.listeners('timeout'), [external]);
  } finally {
    client.close();
  }
});

addTcpLoopbackTest('TCP timeout failures report while the connection owns the callback', async function(assert, port) {
  const { once } = require('node:events');
  const client = tcp('127.0.0.1', port);
  let fail_late;
  const pending = new jsl._Promise((_resolve, reject) => { fail_late = reject; });
  pending.catch(() => {});
  try {
    await once(client.com, 'connect', { signal: AbortSignal.timeout(3000) });
    client.setTimeout(50, () => { throw Error('Live timeout failed'); });
    await once(client.com, 'timeout', { signal: AbortSignal.timeout(3000) });
    client.setTimeout(50, () => pending);
    await once(client.com, 'timeout', { signal: AbortSignal.timeout(3000) });
    client.close();
    fail_late(Error('Closed timeout failed'));
    await new jsl._Promise(setImmediate);
  } finally {
    client.close();
  }
}, [/^Error: Live timeout failed(?:\n|$)/]);

tests.add('TCP server handles connection lifecycle and socket routing', async function(assert) {
  const { once } = require('node:events');
  const { createConnection } = require('node:net');
  const signal = AbortSignal.timeout(3000);
  const before = jsl.cleanup_registry.length;
  const connected = [], disconnected = [], errors = [], received = [];
  const listener = tcpServer('127.0.0.1', 0, peer => connected.push(peer.sid));
  const clients = [];
  try {
    await once(listener.server, 'listening', { signal });
    const address = listener.server.address();
    assert.equal(address.address, '127.0.0.1');
    listener.setOnData((peer, data) => received.push([peer.sid, ...data]));
    listener.setOnError((peer, error) => errors.push([peer.sid, error.code]));
    listener.setOnDisconnect(peer => disconnected.push(peer.sid));
    const connect = async () => {
      const accepted = once(listener.server, 'connection', { signal });
      const socket = createConnection(address.port, address.address);
      clients.push(socket);
      const [[peer]] = await jsl._Promise.all([accepted, once(socket, 'connect', { signal })]);
      return { peer, socket };
    };
    const { peer, socket } = await connect();
    assert.equal(peer.sid, 1);
    socket.write(Buffer.of(7, 8));
    await assert.waitFor(() => received.length > 0, 'TCP server receives peer bytes');
    assert.deepEqual(received, [[1, 7, 8]]);
    const incoming = once(socket, 'data', { signal });
    await new jsl._Promise((resolve, reject) => {
      assert.equal(listener.write(peer, 'payload', error => error ? reject(error) : resolve()), true);
    });
    assert.equal((await incoming)[0].toString(), 'payload');
    socket.end();
    await assert.waitFor(() => !Object.hasOwn(listener.sockets, 1), 'Graceful peer disconnects');
    const reset = await connect();
    reset.socket.resetAndDestroy();
    await assert.waitFor(() => !Object.hasOwn(listener.sockets, 2), 'Reset peer disconnects');
    assert.deepEqual(errors, [[2, 'ECONNRESET']]);
    assert.deepEqual(disconnected, [1, 2]);
    const remaining = await connect();
    listener.close();
    assert.equal(remaining.peer.destroyed, true);
    assert.deepEqual(connected, [1, 2, 3]);
    assert.deepEqual(listener.sockets, {});
    assert.equal(jsl.cleanup_registry.length, before);
  } finally {
    listener.close();
    for(const socket of clients) socket.destroy();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'tcp'],
  gui_requires: ['native-tcp'] });

addTcpLoopbackTest('TCP client suppresses late events after close and rejects new writes', async function(assert, port) {
  const { once } = require('node:events');
  const events = [];
  const client = tcp('127.0.0.1', port, () => events.push('connect'));
  try {
    client.setOnData(() => events.push('data'));
    client.setOnError(() => events.push('error'));
    client.setTimeout(1, () => events.push('timeout'));
    const closed = once(client.com, 'close', { signal: AbortSignal.timeout(3000) });
    const queued = new jsl._Promise(resolve => assert.equal(client.write('queued', resolve), true));
    client.close();
    assert.ok((await queued)?.code);
    await closed;
    const failure = await new jsl._Promise(resolve => assert.equal(client.write('closed', resolve), false));
    assert.equal(failure.message, 'TCP connection is not active.');
    assert.deepEqual(events, []);
    assert.equal(client.active, false);
    assert.ok(!jsl.cleanup_registry.some(entry => entry.obj === client));
  } finally {
    client.close();
  }
});

tests.add('TCP server observes lifecycle callback failures and drops failures from a retired peer', async function(assert) {
  const { once } = require('node:events');
  const { createConnection } = require('node:net');
  const signal = AbortSignal.timeout(3000);
  const listener = tcpServer('127.0.0.1', 0, async () => { throw Error('Connect callback failed'); });
  let client, fail_peer;
  listener.setOnError(() => new jsl._Promise((_resolve, reject) => { fail_peer = reject; }));
  listener.setOnDisconnect(() => { throw Error('Disconnect callback failed'); });
  try {
    await once(listener.server, 'listening', { signal });
    const accepted = once(listener.server, 'connection', { signal });
    client = createConnection(listener.server.address().port, '127.0.0.1');
    const [[peer]] = await jsl._Promise.all([accepted, once(client, 'connect', { signal })]);
    client.resetAndDestroy();
    await assert.waitFor(() => !Object.hasOwn(listener.sockets, peer.sid), 'Reset retires the peer');
    assert.equal(typeof fail_peer, 'function');
    fail_peer(Error('Retired error callback failed'));
    await new jsl._Promise(setImmediate);
  } finally {
    client?.destroy();
    listener.close();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'tcp'],
  gui_requires: ['native-tcp'], expected_command_errors: [/^Error: Connect callback failed(?:\n|$)/, /^Error: Disconnect callback failed(?:\n|$)/] });

tests.add('TCP listener reports live errors and suppresses callback failures after close', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'TCP listener reports live errors and suppresses callback failures after close',
    workspace_fixture: fixtures['native-socket-faults'],
    fun: async function(assert, faults) {
      const { once } = require('node:events');
      const listener = tcpServer('127.0.0.1', 0);
      let reject_callback;
      try {
        await once(listener.server, 'listening', { signal: AbortSignal.timeout(3000) });
        listener.setOnError((peer, error) => {
          assert.equal(peer, null);
          if(error.message === 'live') throw Error('Live listener callback failed');
          return new jsl._Promise((_resolve, reject) => { reject_callback = reject; });
        });
        faults.error(listener.server, Error('live'));
        faults.error(listener.server, Error('closing'));
        assert.equal(typeof reject_callback, 'function');
        listener.close();
        reject_callback(Error('Retired listener callback failed'));
        await new jsl._Promise(setImmediate);
      } finally {
        listener.close();
      }
    }
  }, assert);
}, { tags: ['gui', 'runtime-networking-loopback', 'runtime-native-socket-faults', 'networking', 'tcp'],
  gui_requires: ['native-tcp'], gui_overrides: ['native-socket-faults'], expected_command_errors: [/^Error: Live listener callback failed(?:\n|$)/] });

addTcpLoopbackTest('TCP reports a synchronous write callback failure without throwing into the socket', async function(assert, port) {
  const { once } = require('node:events');
  const client = tcp('127.0.0.1', port);
  let completed = false;
  try {
    await once(client.com, 'connect', { signal: AbortSignal.timeout(3000) });
    client.write('data', () => {
      completed = true;
      throw Error('Write callback failed');
    });
    await assert.waitFor(() => completed && client.availableBytes() === 4, 'Write callback and echo completed');
    assert.equal(client.active, true);
  } finally {
    client.close();
  }
}, [/^Error: Write callback failed(?:\n|$)/]);

addTcpLoopbackTest('TCP write completions observe a shared callback promise once per workspace', async function(assert, port) {
  const { once } = require('node:events');
  const client = tcp('127.0.0.1', port);
  let reject, completed = 0;
  const pending = new jsl._Promise((_resolve, fail) => { reject = fail; });
  const complete = () => { completed++; return pending; };
  try {
    await once(client.com, 'connect', { signal: AbortSignal.timeout(3000) });
    for(let index = 0; index < 100; index++) client.write('data', complete);
    await assert.waitFor(() => completed === 100, 'All active writes complete');
    await assert.waitFor(() => client.availableBytes() === 400, 'The real echo peer finishes sending before workspace cleanup');
    reject(Error('shared TCP write failure'));
    await new jsl._Promise(setImmediate);
    jsl.inter.execution.clearWorkspaceResources();
    assert.equal(client.write('closed', complete), false);
    await assert.waitFor(() => completed === 101, 'Inactive write completes in the new workspace');
    await new jsl._Promise(setImmediate);
  } finally {
    client.close();
  }
}, [/^Error: shared TCP write failure(?:\n|$)/, /^Error: shared TCP write failure(?:\n|$)/]);

addTcpLoopbackTest('a burst of inactive TCP writes queues bounded batches of asynchronous completions', async function(assert, port) {
  const client = tcp('127.0.0.1', port);
  client.close();
  const count = 1024;
  const completed = [];
  let after_first_batch;
  for(let index = 0; index < count; index++) {
    assert.equal(client.write('data', error => {
      completed.push([index, error.message]);
      if(index === 0) jsl._setTimeout(() => { after_first_batch = completed.length; }, 0);
    }), false);
  }
  assert.equal(completed.length, 0);
  await assert.waitFor(() => completed.length === count, 'Inactive writes finish in native timer turns');
  assert.ok(after_first_batch > 0 && after_first_batch < count);
  assert.deepEqual(completed, Array.from({ length: count }, (_, index) => [index, 'TCP connection is not active.']));
});

addTcpLoopbackTest('clearing the workspace cancels inactive write batches without delaying new writes', async function(assert, port) {
  for(const during_batch of [false, true]) {
    const client = tcp('127.0.0.1', port);
    const completed = [];
    const clear = () => {
      jsl.inter.execution.clearWorkspaceResources();
      client.write('new workspace', () => completed.push('new'));
    };
    client.close();
    for(let index = 0; index < 1024; index++) {
      client.write('old workspace', () => {
        completed.push(index);
        if(during_batch && index === 0) clear();
      });
    }
    if(!during_batch) clear();
    await assert.waitFor(() => completed.includes('new'), 'New workspace write completes');
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
    assert.deepEqual(completed, during_batch ? [0, 'new'] : ['new']);
  }
});

tests.add('TCP events and completions stop as soon as their workspace is invalidated', async function(assert) {
  const { once } = require('node:events');
  const signal = AbortSignal.timeout(3000);
  const server = tcpServer('127.0.0.1', 0);
  const results = [];
  let client;
  try {
    await once(server.server, 'listening', { signal });
    const accepted = once(server.server, 'connection', { signal });
    client = tcp('127.0.0.1', server.server.address().port);
    const [[peer]] = await jsl._Promise.all([accepted, once(client.com, 'connect', { signal })]);
    client.setOnData(() => results.push('old client data'));
    server.setOnData(() => results.push('old server data'));
    client.write('active', 'utf8', () => results.push('old client'));
    server.write(peer, 'active', 'utf8', () => results.push('old server'));
    const closed = [server.server, peer, client.com].map(socket =>
      new jsl._Promise(resolve => socket.once('close', resolve)));
    jsl.inter.execution.clearWorkspaceResources();
    assert.equal(client.write('during cleanup', error => results.push(error.message)), false);
    assert.equal(server.write(peer, 'during cleanup', error => results.push(error.message)), false);
    client.write('fresh', error => results.push(error.message));
    await jsl._Promise.all(closed);
    await assert.waitFor(() => results.length >= 3, 'Pending inactive writes settle in the new workspace');
    assert.deepEqual(results, Array(3).fill('TCP connection is not active.'));
  } finally {
    server.close();
    client?.close();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'tcp'],
  gui_requires: ['native-tcp'] });

tests.add('TCP server stops delivering events from retired peers and rejects late connections', async function(assert) {
  const { once } = require('node:events');
  const { createConnection } = require('node:net');
  const signal = AbortSignal.timeout(3000);
  const seen = [];
  const before = jsl.cleanup_registry.length;
  const server = tcpServer('127.0.0.1', 0, () => seen.push('connect'));
  let socket, late;
  try {
    await once(server.server, 'listening', { signal });
    const port = server.server.address().port;
    const accepted = once(server.server, 'connection', { signal });
    socket = createConnection(port, '127.0.0.1');
    const [[peer]] = await jsl._Promise.all([accepted, once(socket, 'connect', { signal })]);
    server.setOnData(() => seen.push('data'));
    server.setOnError(() => seen.push('error'));
    server.setOnDisconnect(() => seen.push('disconnect'));
    const closed = once(server.server, 'close', { signal });
    server.close();
    await closed;
    late = createConnection(port, '127.0.0.1');
    assert.equal((await once(late, 'error', { signal }))[0].code, 'ECONNREFUSED');
    assert.deepEqual(seen, ['connect']);
    assert.equal(peer.destroyed, true);
    assert.deepEqual(server.sockets, {});
    assert.equal(jsl.cleanup_registry.length, before);
  } finally {
    server.close();
    socket?.destroy();
    late?.destroy();
  }
}, { tags: ['command-window', 'runtime-networking-loopback', 'networking', 'tcp'],
  gui_requires: ['native-tcp'] });

tests.add('native TCP peers pause independently while their async handlers run', async function(assert) {
  const { EventEmitter, once } = require('node:events');
  const net = require('node:net');
  const signal = AbortSignal.timeout(3000);
  const server = tcpServer('127.0.0.1', 0);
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
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'tcp'], gui_requires: ['native-tcp'] });

tests.add('a native TCP reset retires a paused peer while the server keeps accepting data', async function(assert) {
  const { EventEmitter, once } = require('node:events');
  const { setImmediate } = require('node:timers/promises');
  const net = require('node:net');
  const events = new EventEmitter();
  const signal = AbortSignal.timeout(3000);
  const server = tcpServer('127.0.0.1', 0);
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
  } finally {
    first?.destroy();
    replacement?.destroy();
    server.close();
    reject_receive?.(Error('test cleanup'));
  }
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'tcp'], gui_requires: ['native-tcp'] });

tests.add('closed TCP sockets release JSLAB listeners and preserve caller listeners', async function(assert) {
  const { once } = require('node:events');
  const signal = AbortSignal.timeout(3000);
  const server = tcpServer('127.0.0.1', 0);
  let client;
  try {
    await once(server.server, 'listening', { signal });
    const incoming = once(server.server, 'connection', { signal });
    client = tcp('127.0.0.1', server.server.address().port);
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
    }
    assert.equal(server.server.listenerCount('connection'), 1);
    assert.equal(server.server.listeners('connection')[0], caller);
  } finally {
    client?.close();
    server.close();
  }
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'tcp'], gui_requires: ['native-tcp'] });

tests.add('closing a native TCP connection still settles a pending write exactly once', async function(assert) {
  const { once } = require('node:events');
  const initial_cleanup = jsl.cleanup_registry.length;
  const signal = AbortSignal.timeout(3000);
  const server = tcpServer('127.0.0.1', 0, socket => socket.pause());
  let client, timeout;
  try {
    await once(server.server, 'listening', { signal });
    client = tcp('127.0.0.1', server.server.address().port);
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
  assert.equal(jsl.cleanup_registry.length, initial_cleanup);
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'tcp'], gui_requires: ['native-tcp'] });

tests.add('TCP client rejects writes after a local shutdown while still receiving data', async function(assert) {
  const net = require('node:net');
  const { once } = require('node:events');
  const signal = AbortSignal.timeout(3000);
  const server = net.createServer({ allowHalfOpen: true });
  let client, peer;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal });
    const accepted = once(server, 'connection', { signal });
    client = tcp('127.0.0.1', server.address().port);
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
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'tcp'], gui_requires: ['native-tcp'] });

tests.add('remote TCP shutdown signals end and settles a late write without emitting a socket error', async function(assert) {
  const net = require('node:net');
  const { once } = require('node:events');
  const initial_cleanup = jsl.cleanup_registry.length;
  const signal = AbortSignal.timeout(3000);
  const server = net.createServer();
  let client, peer;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal });
    const accepted = once(server, 'connection', { signal });
    client = tcp('127.0.0.1', server.address().port);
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
    assert.equal(jsl.cleanup_registry.length, initial_cleanup);
  } finally {
    client?.close();
    peer?.destroy();
    await new Promise(resolve => server.close(resolve));
  }
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'tcp'], gui_requires: ['native-tcp'] });

tests.add('TCP listener reports native bind conflicts and releases failed startup without affecting its peer', async function(assert) {
  const net = require('node:net');
  const { once } = require('node:events');
  const initial_cleanup = jsl.cleanup_registry.length;
  const signal = AbortSignal.timeout(3000);
  const original = tcpServer('127.0.0.1', 0);
  let conflict, socket;
  try {
    await once(original.server, 'listening', { signal });
    const port = original.server.address().port;
    conflict = tcpServer('127.0.0.1', port);
    const reports = [];
    conflict.setOnError((source, error) => reports.push([source, error]));
    const [failure] = await once(conflict.server, 'error', { signal });
    assert.equal(failure.code, 'EADDRINUSE');
    assert.deepEqual(reports, [[null, failure]]);
    assert.equal(conflict.active, false);
    assert.equal(jsl.cleanup_registry.length, initial_cleanup + 1);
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
  assert.equal(jsl.cleanup_registry.length, initial_cleanup);
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'tcp'], gui_requires: ['native-tcp'] });

tests.add('TCP server closes each peer when another peer fails to close', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'TCP server closes each peer when another peer fails to close',
    workspace_fixture: fixtures['native-socket-faults'],
    fun: async function(assert, faults) {
      const { once } = require('node:events');
      const { createConnection } = require('node:net');
      const signal = AbortSignal.timeout(3000);
      const before = jsl.cleanup_registry.length;
      const server = tcpServer('127.0.0.1', 0);
      const clients = [];
      try {
        await once(server.server, 'listening', { signal });
        const connect = async () => {
          const accepted = once(server.server, 'connection', { signal });
          const socket = createConnection(server.server.address().port, '127.0.0.1');
          clients.push(socket);
          const [[peer]] = await jsl._Promise.all([accepted, once(socket, 'connect', { signal })]);
          return peer;
        };
        const first = await connect();
        const second = await connect();
        faults.failDestroyOnce(first, Error('first TCP peer could not close'));
        assert.throws(() => server.close(), /first TCP peer could not close/);
        assert.equal(server.server.listening, false);
        assert.equal(first.destroyed, false);
        assert.equal(second.destroyed, true);
        assert.equal(server.active, false);
        assert.deepEqual(server.sockets, {});
        assert.equal(jsl.cleanup_registry.length, before + 1);
        server.close();
        assert.equal(first.destroyed, true);
        assert.equal(jsl.cleanup_registry.length, before);
        server.close();
      } finally {
        server.close();
        for(const socket of clients) socket.destroy();
      }
    }
  }, assert);
}, { tags: ['gui', 'runtime-networking-loopback', 'runtime-native-socket-faults', 'networking', 'tcp'],
  gui_requires: ['native-tcp'], gui_overrides: ['native-socket-faults'] });

tests.add('TCP listener stays retired when closed during native startup', async function(assert) {
  const { once } = require('node:events');
  const initial_cleanup = jsl.cleanup_registry.length;
  assert.throws(() => tcpServer('127.0.0.1', 65536), /port/i);
  assert.equal(jsl.cleanup_registry.length, initial_cleanup);
  const listener = tcpServer('localhost', 0);
  const closed = once(listener.server, 'close', { signal: AbortSignal.timeout(3000) });
  listener.close();
  await closed;
  assert.equal(listener.active, false);
  assert.equal(listener.server.listening, false);
  assert.equal(jsl.cleanup_registry.length, initial_cleanup);
}, { tags: ['command-window', 'runtime-networking-endpoints', 'networking', 'tcp'], gui_requires: ['native-tcp'] });

exports.MODULE_TESTS = tests;
