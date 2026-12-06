/**
 * @file JSLAB networking submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('MAVLink log reads and filters timestamped v1 and v2 packets', async function(assert, directory) {
  const codec = jsl.inter.env._mavlinkCodec();
  const start = 1700000000000;
  const packets = [new codec.MavLinkProtocolV1(3, 1), new codec.MavLinkProtocolV2(5, 1)].map((protocol, index) => {
    const record = Buffer.alloc(8);
    record.writeBigUInt64BE(BigInt(start + index * 1250) * 1000n);
    const heartbeat = new codec.minimal.Heartbeat();
    heartbeat.customMode = index + 4;
    return Buffer.concat([record, protocol.serialize(heartbeat, index)]);
  });
  const filename = pathJoin(directory, 'recorded.tlog');
  writeFile(filename, Buffer.concat(packets));
  const dialect = mavlinkdialect();
  assert.equal(createmsg(dialect, 'heartbeat').MsgID, 0);
  assert.ok(dialect.msginfo(0).Fields.some(field => field.Name === 'custom_mode'));
  assert.throws(() => mavlinkdialect('unavailable.xml'), RangeError);
  const log = await mavlinktlog(filename, dialect);
  assert.equal(log.NumMessages, 2);
  assert.equal(log.StartTime.getTime(), start);
  assert.equal(log.EndTime.getTime(), start + 1250);
  assert.deepEqual(log.readmsg({ MessageName: 'HEARTBEAT' }).getVariable('Version'), [1, 2]);
  const result = readmsg(log, 'SystemID', 5, 'Time', [1, 2]);
  const [message] = result.getVariable('Messages');
  assert.deepEqual(message.getVariable('custom_mode'), [5]);
  assert.deepEqual(result.getVariable('SystemID'), [5]);
  assert.deepEqual(log.readmsg({ MessageID: 33 }).getVariable('SystemID'), []);
}, { tags: ['command-window', 'runtime-networking', 'matlab-mavlink'],
  gui_requires: ['native-mavlink'], workspace_directory: {} });

tests.add('MAVLink exchanges heartbeat packets over UDP loopback and closes both connections', async function(assert) {
  const receiver = mavlinkio('common.xml', 'SystemID', 10);
  const sender = mavlinkio('common.xml', 'SystemID', 20);
  const legacy_sender = mavlinkio('common.xml', 1, 'SystemID', 30);
  try {
    const endpoint = await connect(receiver, 'UDP', 'LocalHost', '127.0.0.1', 'LocalPort', 0);
    const subscription = mavlinksub(receiver, mavlinkclient(receiver, 20, 1), 'HEARTBEAT', 'BufferSize', 2);
    await sender.connect('UDP', { LocalHost: '127.0.0.1', LocalPort: 0, RemotePort: endpoint.LocalPort });
    const message = createmsg(sender.Dialect, 'HEARTBEAT');
    for(const custom of [1, 2, 3]) {
      message.Payload.custom_mode = custom;
      await sender.sendmsg(message);
    }
    await assert.waitFor(() => latestmsgs(subscription, 1)[0]?.Payload.custom_mode === 3, 'Third loopback packet');
    assert.deepEqual(latestmsgs(subscription).map(packet => packet.Payload.custom_mode), [3, 2]);
    assert.equal(listTopics(receiver).getVariable('MessageName')[0], 'HEARTBEAT');
    assert.equal(listClients(receiver).getVariable('SystemID')[0], 20);
    assert.ok((await tzlookup(47.4979, 19.0402)).includes('Europe/Budapest'));
    const legacy_subscription = mavlinksub(receiver, mavlinkclient(receiver, 30, 1), 'GPS_RAW_INT');
    await legacy_sender.connect('UDP', { LocalHost: '127.0.0.1', LocalPort: 0, RemotePort: endpoint.LocalPort });
    await legacy_sender.sendmsg(createmsg(legacy_sender.Dialect, 'GPS_RAW_INT'));
    await assert.waitFor(() => latestmsgs(legacy_subscription, 1).length === 1, 'MAVLink v1 GPS packet');
    assert.equal(latestmsgs(legacy_subscription, 1)[0].Version, 1);
    await receiver.disconnect(endpoint);
    assert.equal(receiver.listConnections().height(), 0);
    assert.equal(receiver.listClients().height(), 0);
  } finally {
    await jsl._Promise.all([disconnect(legacy_sender), disconnect(sender), disconnect(receiver)]);
  }
}, { tags: ['command-window', 'runtime-networking', 'desktop-matlab-mavlink'],
  gui_requires: ['native-udp', 'native-mavlink'], timeout_ms: 20000 });

tests.add('crc16xmodem matches known vector for "123456789"', function(assert) {
  assert.equal(crc16xmodem(new TextEncoder().encode('123456789')), 0x31C3);
}, { tags: ['command-window', 'runtime-networking', 'networking'] });

tests.add('ip2dec converts IPv4 to decimal integer', function(assert) {
  assert.equal(ip2dec('192.168.0.1'), 3232235521);
  assert.equal(ip2dec('10.0.0.1'), 167772161);
}, { tags: ['command-window', 'runtime-networking', 'networking'] });

tests.add('isOnline reports the current browser or desktop network state', async function(assert) {
  const online = await gui_test_app.main.evaluate(() => navigator.onLine);
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'Browser and desktop network state',
    fun: function(assert, expected) {
      assert.equal(isOnline(), expected);
    }
  }, assert, online);
}, { tags: ['gui', 'runtime-networking', 'networking'] });

tests.add('getIP reports the first non-internal IPv4 address on the desktop', async function(assert) {
  const { networkInterfaces } = require('node:os');
  const addresses = Object.values(networkInterfaces()).flat();
  const expected = addresses.find(address => address.family === 'IPv4' && !address.internal)?.address || '';
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'Desktop IPv4 address',
    fun: function(assert, expected) {
      assert.equal(getIP(), expected);
    }
  }, assert, expected);
}, { tags: ['gui', 'runtime-networking', 'networking'], gui_requires: ['native-tcp'] });

tests.add('ICMP reachability rejects a malformed hostname in both modes', async function(assert) {
  const host = '127.0.0.1 invalid';
  assert.equal(pingAddressSync(host, 200), false);
  assert.equal(await pingAddress(host, 200), false);
}, { tags: ['command-window', 'runtime-networking', 'networking'], gui_requires: ['windows-processes'] });

tests.add('ICMP reachability recognizes IPv4 and IPv6 loopback echo replies', async function(assert) {
  for(const host of ['127.0.0.1', '::1']) {
    assert.equal(pingAddressSync(host, 200), true, host);
    assert.equal(await pingAddress(host, 200), true, host);
  }
}, { tags: ['command-window', 'runtime-networking', 'networking'], gui_requires: ['windows-processes'] });

tests.add('ICMP reachability settles when the workspace retires the subprocess callback', async function(assert) {
  const pending = pingAddress('127.0.0.1', 200);
  jsl.inter.execution.clearWorkspaceResources();
  assert.equal(await pending, false);
  assert.equal(await pingAddress('127.0.0.1', 200), true);
}, { tags: ['command-window', 'runtime-networking', 'networking'], gui_requires: ['windows-processes'] });

tests.add('TCP reachability probes settle on success and on early close', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'Loopback TCP success and early close',
    fun: async function(assert, port) {
      const previous = new Set(jsl.cleanup_registry);
      assert.equal(await pingAddressTCP('127.0.0.1', port), true);
      const pending = pingAddressTCP('127.0.0.1', port);
      const owners = jsl.cleanup_registry.filter(entry => !previous.has(entry));
      assert.equal(owners.length, 1);
      assert.ok(owners[0].obj.timeout > 0, 'Loopback reachability probe has a socket deadline');
      owners[0].obj.destroy();
      assert.equal(await pending, false);
      assert.deepEqual(jsl.cleanup_registry.filter(entry => !previous.has(entry)), []);
    }
  }, assert, fixtures['tcp-loopback'].port);
}, { tags: ['gui', 'runtime-networking', 'networking'], gui_requires: ['native-tcp'], gui_overrides: ['tcp-loopback'] });

tests.add('Workspace cleanup settles an active TCP probe and port search', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'Loopback TCP workspace cleanup',
    fun: async function(assert, port) {
      const ping = pingAddressTCP('127.0.0.1', port, 0);
      const search = findFirstUnusedPort(port, port, port);
      const sockets = jsl.cleanup_registry.map(entry => entry.obj).filter(resource => resource instanceof jsl.inter.env.net.Socket);
      assert.equal(sockets.length, 2);
      assert.equal(sockets[0].timeout, 0);
      assert.ok(sockets[1].timeout > 0, 'Loopback port search has a socket deadline');
      jsl.inter.execution.clearWorkspaceResources();
      assert.deepEqual(await jsl._Promise.all([ping, search]), [false, false]);
      assert.ok(sockets.every(socket => socket.destroyed));
      assert.ok(jsl.cleanup_registry.every(entry => !sockets.includes(entry.obj)));
    }
  }, assert, fixtures['tcp-loopback'].port);
}, { tags: ['gui', 'runtime-networking', 'networking'], gui_requires: ['native-tcp'], gui_overrides: ['tcp-loopback'] });

tests.add('Port search wraps to a free loopback port and detects an exhausted range', async function(assert) {
  const { createServer } = require('node:net');
  const { once } = require('node:events');
  const lower = createServer(socket => socket.destroy());
  const upper = createServer(socket => socket.destroy());
  const listen = async (server, port) => {
    const listening = once(server, 'listening', { signal: AbortSignal.timeout(5000) });
    server.listen(port, '127.0.0.1');
    await listening;
  };
  const close = server => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
  try {
    for(let attempt = 0; attempt < 20 && !upper.listening; attempt++) {
      await listen(lower, 0);
      const port = lower.address().port;
      try {
        if(port < 65535) await listen(upper, port + 1);
      } catch(error) {
        if(error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error;
      }
      if(!upper.listening) await close(lower);
    }
    assert.ok(upper.listening, 'Could not reserve adjacent loopback ports');
    const upper_port = upper.address().port;
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'Exhausted loopback port range',
      fun: async function(assert, port) {
        assert.equal(await findFirstUnusedPort(port, port - 1, port), false);
      }
    }, assert, upper_port);
    await close(lower);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'Wrap to free loopback port',
      fun: async function(assert, port) {
        assert.equal(await findFirstUnusedPort(port, port - 1, port), port - 1);
      }
    }, assert, upper_port);
  } finally {
    for(const server of [lower, upper]) {
      if(server.listening) await close(server);
    }
  }
}, { tags: ['gui', 'runtime-networking', 'networking'], gui_requires: ['native-tcp'] });

tests.add('Native TCP probes distinguish a listening loopback port from a refused connection', async function(assert, fixtures) {
  const loopback = fixtures['tcp-loopback'];
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'Listening endpoint',
    fun: async function(assert, port) {
      assert.equal(await pingAddressTCP('127.0.0.1', port), true);
      assert.equal(await findFirstUnusedPort(port, port, port), false);
    }
  }, assert, loopback.port);
  await loopback.close();
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'Refused endpoint',
    fun: async function(assert, port) {
      assert.equal(await pingAddressTCP('127.0.0.1', port), false);
      assert.equal(await findFirstUnusedPort(port, port, port), port);
    }
  }, assert, loopback.port);
}, { tags: ['gui', 'runtime-networking', 'networking'], gui_requires: ['native-tcp'], gui_overrides: ['tcp-loopback'] });

tests.add('desktop sendmail delivers recipients, text and attachments and reuses an encrypted profile', async function(assert) {
  const fs = require('node:fs/promises');
  const { once } = require('node:events');
  const { createServer } = require('node:net');
  let password;
  const deliveries = [];
  const sockets = new Set();
  const socket_errors = [];
  const server = createServer(socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.on('error', error => socket_errors.push(error));
    socket.setEncoding('utf8');
    socket.write('220 localhost JSLAB test SMTP\r\n');
    let buffer = '';
    let recipients = [];
    let lines;
    let authenticated = false;
    socket.on('data', data => {
      buffer += data;
      for(let newline; (newline = buffer.indexOf('\r\n')) >= 0;) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        if(lines) {
          if(line === '.') {
            deliveries.push({ recipients, lines, authenticated });
            lines = undefined;
            socket.write('250 queued\r\n');
          } else {
            lines.push(line);
          }
        } else if(line.startsWith('EHLO ')) {
          socket.write('250-localhost\r\n250 AUTH PLAIN\r\n');
        } else if(line.startsWith('AUTH PLAIN ')) {
          const [authorization, user, supplied] = Buffer.from(line.slice(11), 'base64').toString().split('\0');
          if(!authorization && user === 'jslab-user' && supplied?.startsWith('jslab-loopback-test-')) {
            password ??= supplied;
            authenticated = supplied === password;
          }
          socket.write(authenticated ? '235 authenticated\r\n' : '535 invalid credentials\r\n');
        } else if(line.startsWith('MAIL FROM:') && authenticated) {
          recipients = [];
          socket.write('250 sender ok\r\n');
        } else if(line.startsWith('RCPT TO:') && authenticated) {
          recipients.push(line);
          socket.write('250 recipient ok\r\n');
        } else if(line === 'DATA' && authenticated) {
          lines = [];
          socket.write('354 send message\r\n');
        } else if(line === 'QUIT') {
          socket.end('221 bye\r\n');
        } else {
          socket.write('503 unexpected command\r\n');
        }
      }
    });
  });
  try {
    const listening = once(server, 'listening', { signal: AbortSignal.timeout(5000) });
    server.listen(0, '127.0.0.1');
    await listening;
    const options = { host: '127.0.0.1', port: server.address().port, from: 'sender@example.test',
      requireTLS: false, user: 'jslab-user', saveProfile: 'loopback' };
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name: 'Send attachments and reuse the SMTP profile',
      workspace_directory: { args: [options] },
      fun: async function(assert, directory, options) {
        const password = 'jslab-loopback-test-' + Math.random().toString(36).slice(2);
        const attachment = pathJoin(directory, 'samples.csv');
        writeFile(attachment, 'x,y\n1,2\n');
        const first = await sendmail(['one@example.test', 'two@example.test'], 'Measurements',
          ['First line', 'Second line'], attachment, { ...options, password });
        const second = await sendmail('next@example.test', 'Profile reuse', 'Stored settings', { profile: 'loopback' });
        assert.equal(first.accepted.length, 2);
        assert.equal(second.accepted.length, 1);
      }
    }, assert);
    assert.equal(socket_errors.length, 0);
    assert.equal(deliveries.length, 2);
    assert.deepEqual(deliveries[0].recipients, ['RCPT TO:<one@example.test>', 'RCPT TO:<two@example.test>']);
    assert.equal(deliveries.every(delivery => delivery.authenticated), true);
    assert.ok(deliveries[0].lines.includes('Subject: Measurements'));
    assert.ok(deliveries[0].lines.includes('First line'));
    assert.ok(deliveries[0].lines.includes('Second line'));
    assert.ok(deliveries[0].lines.includes(Buffer.from('x,y\n1,2\n').toString('base64')));
    assert.ok(deliveries[0].lines.some(line => line.includes('filename=samples.csv')));
    const settings = await fs.readFile(gui_test_app.scriptPath('config.json'), 'utf8');
    assert.ok(JSON.parse(settings)['smtp-profile-loopback-encrypted']);
    assert.ok(password, 'SMTP peer received the generated credential');
    assert.equal(settings.includes(password), false);
  } finally {
    for(const socket of sockets) socket.destroy();
    if(server.listening) {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
  }
}, { tags: ['gui', 'runtime-networking', 'matlab-parity-smtp'], gui_requires: ['native-tcp'], timeout_ms: 45000 });

tests.add('Interrupting sendmail closes an outstanding SMTP connection', async function(assert) {
  const { once } = require('node:events');
  const { createServer } = require('node:net');
  const { main } = gui_test_app;
  const server = createServer();
  let socket;
  try {
    const listening = once(server, 'listening', { signal: AbortSignal.timeout(5000) });
    server.listen(0, '127.0.0.1');
    await listening;
    const connecting = once(server, 'connection', { signal: AbortSignal.timeout(5000) });
    const options = { host: '127.0.0.1', port: server.address().port, from: 'sender@example.test', timeout: 15000 };
    await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'await sendmail("one@example.test", "Test", "", ' +
      JSON.stringify(options) + ');');
    [socket] = await connecting;
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(5000) });
    await main.press('c', 2);
    await closed;
    await main.waitFor(() => !win_main.evaluating, 'Command Window idle after interrupting sendmail');
    assert.ok(socket.destroyed);
  } finally {
    socket?.destroy();
    if(server.listening) {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
  }
}, { tags: ['gui', 'runtime-networking', 'matlab-parity-smtp'], gui_requires: ['native-tcp'] });

tests.add('JSLAB Web reports the desktop requirement for MAVLink and SMTP', async function(assert) {
  assert.throws(() => mavlinkdialect(), /desktop workspace/i);
  await assert.rejects(() => sendmail('one@example.test', 'Test'), /desktop/i);
}, { tags: ['command-window', 'runtime-networking', 'networking'], gui_requires: ['browser-runtime'] });

exports.MODULE_TESTS = tests;
