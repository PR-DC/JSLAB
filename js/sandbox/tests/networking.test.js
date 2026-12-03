/**
 * @file JSLAB networking submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for networking test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER {

  /**
   * Creates networking.
   * @returns {PRDC_JSLAB_LIB_NETWORKING}
   */
  static createNetworking() {
    const cleanup = new Set();
    var mock_jsl = {
      cleanup,
      addForCleanup(_resource, callback) {
        cleanup.add(callback);
        return () => cleanup.delete(callback);
      },
      inter: {
        env: {
          online: true,
          os: {
            networkInterfaces: function() {
              return {
                Ethernet: [
                  { family: 'IPv4', internal: false, address: '192.168.1.10' },
                  { family: 'IPv6', internal: false, address: 'fe80::1' }
                ]
              };
            }
          },
          net: {
            createConnection: function() {
              return {
                setTimeout: function() {},
                on: function() {},
                end: function() {},
                destroy: function() {}
              };
            }
          }
        }
      }
    };
    return new PRDC_JSLAB_LIB_NETWORKING(mock_jsl);
  }
}


const { PRDC_JSLAB_LIB_NETWORKING } = require('../networking');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('crc16xmodem matches known vector for "123456789"', function(assert) {
  var net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  var bytes = Uint8Array.from(Buffer.from('123456789', 'ascii'));
  assert.equal(net.crc16xmodem(bytes), 0x31C3);
}, { tags: ['unit', 'networking'] });

tests.add('ip2dec converts IPv4 to decimal integer', function(assert) {
  var net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  assert.equal(net.ip2dec('192.168.0.1'), 3232235521);
  assert.equal(net.ip2dec('10.0.0.1'), 167772161);
}, { tags: ['unit', 'networking'] });

tests.add('isOnline and getIP use environment values', function(assert) {
  var net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  assert.equal(net.isOnline(), true);
  assert.equal(net.getIP(), '192.168.1.10');
}, { tags: ['unit', 'networking'] });

tests.add('ICMP reachability passes the hostname as a single argument in both modes', async function(assert) {
  const net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  const host = 'test host';
  const args = ['-n', '1', '-w', '200', host];
  const calls = [];
  net.jsl.inter.env.spawnSync = (file, args) => {
    calls.push([file, args]);
    return { status: 0, stdout: Buffer.from('Reply from 127.0.0.1: bytes=32 time<1ms TTL=128') };
  };
  net.jsl.inter.env._execFile = (file, args, callback) => {
    calls.push([file, args]);
    callback(null, 'Reply from 127.0.0.1: bytes=32 time<1ms TTL=128', '');
    return {};
  };
  assert.equal(net.pingAddressSync(host, 200), true);
  assert.equal(await net.pingAddress(host, 200), true);
  assert.deepEqual(calls, [['ping.exe', args], ['ping.exe', args]]);
}, { tags: ['unit', 'networking'] });

tests.add('ICMP reachability distinguishes echo replies from unreachable diagnostics', async function(assert) {
  const net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  const cases = [
    ['Reply from 192.0.2.1: Destination host unreachable.\r\n', false],
    ['Request timed out.\r\n', false],
    ['Reply from 127.0.0.1: bytes=32 time<1ms TTL=128\r\n', true],
    ['Reply from ::1: time<1ms \r\n', true],
  ];
  for(const [stdout, reachable] of cases) {
    net.jsl.inter.env.spawnSync = () => ({ status: 0, stdout: Buffer.from(stdout) });
    net.jsl.inter.env._execFile = (_file, _args, callback) => {
      callback(null, stdout, '');
      return {};
    };
    assert.equal(net.pingAddressSync('localhost', 200), reachable, stdout);
    assert.equal(await net.pingAddress('localhost', 200), reachable, stdout);
  }
}, { tags: ['unit', 'networking'] });

tests.add('ICMP reachability settles when the workspace retires the subprocess callback', async function(assert) {
  const net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  let controller = new AbortController();
  net.jsl.inter.execution = { signal: () => controller.signal };
  let complete;
  net.jsl.inter.env._execFile = (_file, _args, callback) => { complete = callback; return {}; };
  const canceled = net.pingAddress('127.0.0.1', 200);
  controller.abort();
  assert.equal(await canceled, false);
  complete(null, 'Reply from 127.0.0.1: bytes=32 time<1ms TTL=128', '');
  const previous = complete;
  assert.equal(await net.pingAddress('127.0.0.1', 200), false);
  assert.equal(complete, previous);

  controller = new AbortController();
  const current = net.pingAddress('127.0.0.1', 200);
  complete(null, 'Reply from 127.0.0.1: bytes=32 time<1ms TTL=128', '');
  assert.equal(await current, true);
  net.jsl.inter.env._execFile = () => false;
  assert.equal(await net.pingAddress('127.0.0.1', 200), false);
}, { tags: ['unit', 'networking'], timeout_ms: 2000 });

tests.add('TCP reachability probes settle on success and on early close', async function(assert) {
  const net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  const { EventEmitter } = require('node:events');
  for(const [event, expected] of [['connect', true], ['close', false]]) {
    const socket = new EventEmitter();
    let destroyed = 0;
    socket.setTimeout = () => {};
    socket.destroy = () => { destroyed++; socket.emit('close'); };
    net.jsl.inter.env.net.createConnection = () => socket;
    const result = net.pingAddressTCP('127.0.0.1', 9000);
    socket.emit(event);
    assert.equal(await result, expected);
    assert.equal(destroyed, 1);
    assert.equal(net.jsl.cleanup.size, 0);
  }
}, { tags: ['unit', 'networking'] });

tests.add('workspace cleanup settles a TCP probe and prevents a port search from opening more sockets', async function(assert) {
  const net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  const { EventEmitter } = require('node:events');
  let attempts = 0, destroys = 0;
  const sockets = [];
  net.jsl.inter.env.net.createConnection = () => {
    attempts++;
    const socket = new EventEmitter();
    socket.setTimeout = () => {};
    socket.destroy = () => { destroys++; };
    sockets.push(socket);
    return socket;
  };
  const ping = net.pingAddressTCP('127.0.0.1', 9000, 0);
  const scan = net.findFirstUnusedPort(9001, 9000, 9002);
  assert.equal(net.jsl.cleanup.size, 2);
  for(const cancel of net.jsl.cleanup) cancel();
  assert.deepEqual(await Promise.race([Promise.all([ping, scan]), new Promise(setImmediate)]), [false, false]);
  assert.equal(destroys, 2);
  for(const socket of sockets) {
    socket.emit('error', Error('Late socket error'));
    socket.emit('close');
    assert.equal(socket.eventNames().length, 0);
  }
  assert.equal(attempts, 2);
  assert.equal(net.jsl.cleanup.size, 0);
}, { tags: ['unit', 'networking'] });

tests.add('Port search checks every candidate once, wraps, and settles when exhausted', async function(assert) {
  const net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  const { EventEmitter } = require('node:events');
  const checked = [];
  let free = 9000;
  net.jsl.inter.env.net.createConnection = port => {
    checked.push(port);
    assert.ok(checked.length <= 3);
    const socket = new EventEmitter();
    socket.setTimeout = () => {};
    socket.destroy = () => socket.emit('close');
    queueMicrotask(() => {
      if(port === free) socket.emit('error', Object.assign(Error('Connection refused'), { code: 'ECONNREFUSED' }));
      else socket.emit('connect');
    });
    return socket;
  };
  assert.equal(await net.findFirstUnusedPort(9001, 9000, 9002), 9000);
  assert.deepEqual(checked.splice(0), [9001, 9002, 9000]);
  free = undefined;
  assert.equal(await net.findFirstUnusedPort(9001, 9000, 9002), false);
  assert.deepEqual(checked, [9001, 9002, 9000]);
}, { tags: ['unit', 'networking'] });

tests.add('a stalled local port probe has a deadline and does not mark the port as free', async function(assert) {
  const net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  const { EventEmitter } = require('node:events');
  const timeouts = [], ports = [];
  let destroyed = 0;
  net.jsl.inter.env.net.createConnection = port => {
    ports.push(port);
    const socket = new EventEmitter();
    socket.setTimeout = timeout => { timeouts.push(timeout); };
    socket.destroy = () => { destroyed++; socket.emit('close'); };
    queueMicrotask(() => socket.emit('timeout'));
    return socket;
  };
  assert.equal(await net.findFirstUnusedPort(9001, 9000, 9002), false);
  assert.deepEqual(ports, [9001]);
  assert.ok(timeouts[0] > 0, 'Loopback probe had no timeout');
  assert.equal(destroyed, 1);
  assert.equal(net.jsl.cleanup.size, 0);
}, { tags: ['unit', 'networking'] });

tests.add('Native TCP probes distinguish a listening loopback port from a refused connection', async function(assert) {
  const net = PRDC_JSLAB_SANDBOX_TESTS_NETWORKING_TEST_HELPER.createNetworking();
  const native_net = require('node:net');
  const { once } = require('node:events');
  const probe_events = [];
  net.jsl.inter.env.net = {
    createConnection(...args) {
      const socket = native_net.createConnection(...args);
      socket.once('connect', () => probe_events.push('connect'));
      socket.once('timeout', () => probe_events.push('timeout'));
      socket.once('error', error => probe_events.push(error.code || error.message));
      socket.once('close', had_error => probe_events.push(had_error ? 'close after error' : 'close'));
      return socket;
    }
  };
  const server = native_net.createServer(socket => socket.destroy());
  let port;
  try {
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    port = server.address().port;
    const start = performance.now();
    const listening_probe = await net.pingAddressTCP('127.0.0.1', port);
    assert.equal(listening_probe, true, 'Loopback port ' + port + ' after ' +
      Math.round(performance.now() - start) + ' ms. Socket events ' + probe_events.join(', '));
    assert.equal(await net.findFirstUnusedPort(port, port, port), false);
  } finally {
    if(server.listening) {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
  }
  assert.equal(await net.pingAddressTCP('127.0.0.1', port), false);
  assert.equal(await net.findFirstUnusedPort(port, port, port), port);
  assert.equal(net.jsl.cleanup.size, 0);
}, { tags: ['unit', 'networking'] });

exports.MODULE_TESTS = tests;
