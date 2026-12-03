/**
 * @file JSLAB FreeCAD link tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for freecad link test fixtures.
 */
class PRDC_JSLAB_ELECTRON_TESTS_FREECAD_LINK_HELPER {

  /**
   * Creates freecad harness.
   * @returns {Object}
   */
  static createFreecadHarness() {
    var calls = {
      disp: [],
      env_disp: []
    };
    var jsl = {
      inter: {
        disp: function(message) {
          calls.disp.push(message);
        },
        env: {
          disp: function(message) {
            calls.env_disp.push(message);
          }
        },
        lang: {
          string: function(id) {
            return 'LANG_' + id;
          }
        },
        exist: function() {
          return true;
        }
      }
    };
    var link = new PRDC_JSLAB_FREECAD_LINK(jsl);
    return { link, calls };
  }
}


const { PRDC_JSLAB_FREECAD_LINK } = require("../freecad-link");
const { PRDC_JSLAB_TESTS } = require("../../other-shared/tester");
var tests = new PRDC_JSLAB_TESTS();


tests.add('inputParser and showMessage parse protocol tags and report messages', function(assert) {
  var harness = PRDC_JSLAB_ELECTRON_TESTS_FREECAD_LINK_HELPER.createFreecadHarness();
  var err = harness.link.inputParser('ERR|boom');
  assert.deepEqual(err, ['ERR', 'boom']);
  assert.ok(harness.calls.disp[0].includes('LANG_356'));

  harness.link.showMessage('MSG|hello');
  assert.ok(harness.calls.env_disp[0].includes('LANG_357'));
}, { tags: ['unit', 'freecad-link'] });

tests.add('commands short-circuit with LANG_182 while link is not loaded', async function(assert) {
  var harness = PRDC_JSLAB_ELECTRON_TESTS_FREECAD_LINK_HELPER.createFreecadHarness();
  var open_out = await harness.link.open('model.fcstd', 1000);
  var quit_out = await harness.link.quit();
  assert.equal(open_out, false);
  assert.equal(quit_out, false);
  assert.ok(harness.calls.env_disp.some(function(msg) {
    return String(msg).includes('LANG_182');
  }));
}, { tags: ['unit', 'freecad-link'] });

tests.add('FreeCAD requests keep independent sockets and settle on workspace cleanup', async function(assert) {
  const { EventEmitter } = require('node:events');
  const { link } = PRDC_JSLAB_ELECTRON_TESTS_FREECAD_LINK_HELPER.createFreecadHarness();
  const sockets = [];
  let cleanup;
  link.jsl.addForCleanup = (_owner, callback) => {
    cleanup = callback;
    return () => { cleanup = undefined; };
  };
  link.jsl.inter.networking = {
    tcp(_host, _port, connect) {
      const socket = {
        com: new EventEmitter(), connect, writes: [], closed: false,
        setOnData(callback) { this.receive = callback; },
        setOnError(callback) { this.fail = callback; },
        write(data) { this.writes.push(data); },
        close() { this.closed = true; }
      };
      sockets.push(socket);
      return socket;
    }
  };
  const starting = link.start(undefined);
  sockets[0].connect();
  sockets[0].receive(Buffer.from([0, 4, 80, 79, 78, 71]));
  await starting;
  assert.ok(link.loaded);
  const first = link.send('é');
  const second = link.send('other');
  sockets[2].connect();
  sockets[1].connect();
  assert.equal(sockets[1].writes[0].readUInt16BE(0), 2);
  assert.equal(sockets[1].writes[0].subarray(2).toString(), 'é');
  sockets[1].receive(Buffer.from([0]));
  sockets[2].receive(Buffer.from([0, 0]));
  sockets[1].receive(Buffer.from([2, 0xC3]));
  sockets[1].receive(Buffer.from([0xA9, 0x42]));
  assert.equal(await first, 'é');
  assert.equal(await second, '');
  const waiting = link.send('will close');
  cleanup();
  assert.equal(await waiting, false);
  assert.ok(!link.loaded && sockets.every(socket => socket.closed));
  assert.equal(cleanup, undefined);
  assert.deepEqual(link.inputParser(false), []);
});

tests.add('FreeCAD settles a truncated response on graceful TCP close and accepts the next request', async function(assert) {
  const net = require('node:net');
  const { once } = require('node:events');
  const { setTimeout: wait } = require('node:timers/promises');
  const { PRDC_JSLAB_TCP_CLIENT } = require('../../sandbox/networking-tcp');
  const { PRDC_JSLAB_LIB } = require('../../sandbox/jslab');
  const { link } = PRDC_JSLAB_ELECTRON_TESTS_FREECAD_LINK_HELPER.createFreecadHarness();
  const { jsl } = link;
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  jsl.inter.env.net = net;
  jsl.inter.format = { isFunction: value => typeof value === 'function' };
  jsl.inter.networking = { tcp: (...args) => new PRDC_JSLAB_TCP_CLIENT(jsl, ...args) };

  const responses = [Buffer.from('\0\u0004PONG'), Buffer.from('\0\u0004x'), Buffer.from('\0\u0002OK')];
  const peers = new Set();
  const server = net.createServer(peer => {
    peers.add(peer);
    peer.once('close', () => peers.delete(peer));
    peer.once('data', () => peer.end(responses.shift()));
  });
  const deadline = new AbortController();
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal: AbortSignal.timeout(3000) });
    await link.start(undefined, { host: '127.0.0.1', port: server.address().port });
    assert.equal(link.loaded, true);
    const result = await Promise.race([
      link.send('truncated', 30000),
      wait(3000, 'request still pending', { signal: deadline.signal })
    ]);
    assert.equal(result, false);
    assert.equal(jsl.cleanup_registry.length, 1);
    assert.equal(await link.send('complete'), 'OK');
    assert.equal(jsl.cleanup_registry.length, 1);
  } finally {
    deadline.abort();
    link._disconnect(link._session);
    for(const peer of peers) peer.destroy();
    await new Promise(resolve => server.close(resolve));
  }
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'freecad-link'] });

exports.MODULE_TESTS = tests;
