/**
 * @file JSLAB FreeCAD link tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

  tests.add('Workspace clear cancels an in-flight FreeCAD connection through its real TCP peer', async function(assert, fixtures) {
    const peer = fixtures['tcp-silent-peer'];
    try {
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'Start the FreeCAD connection',
        fun: async function(assert, port) {
          const link = jsl.context.freecad_link;
          globalThis.gui_freecad_starting = link.start(null, { host: '127.0.0.1', port, startup_timeout: 15000 });
          assert.ok(link._session);
        }
      }, assert, peer.port);
      const request = await assert.waitFor(() => peer.requests().find(({ bytes }) => bytes.length >= 7),
        'FreeCAD sends a ping to the TCP peer');
      assert.deepEqual(request.bytes, Buffer.from([0, 5, 80, 73, 78, 71, 124]));

      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'Clear the workspace during FreeCAD startup',
        fun: async function(assert) {
          const pending = globalThis.gui_freecad_starting;
          const link = jsl.context.freecad_link;
          const session = link._session;
          assert.ok(session && !session.controller.signal.aborted);
          jsl.clear();
          await pending;
          assert.equal(session.controller.signal.aborted, true);
          assert.equal(link.loaded, false);
          assert.equal(link._session, undefined);
        }
      }, assert);
      await assert.waitFor(() => peer.connected() === 0, 'the TCP peer sees FreeCAD disconnect');
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'Release the FreeCAD test session',
        fun: async function() {
          const link = jsl.context.freecad_link;
          link._disconnect(link._session);
          delete globalThis.gui_freecad_starting;
        }
      }, assert);
    }
  }, { tags: ['gui', 'freecad-link'], gui_requires: ['native-tcp'],
    gui_overrides: ['tcp-silent-peer'], timeout_ms: 25000 });

  tests.add('FreeCAD isolates concurrent TCP replies and recovers after a truncated response', async function(assert, fixtures) {
    const peer = fixtures['tcp-silent-peer'];
    const frame = message => {
      const payload = Buffer.from(message);
      const data = Buffer.alloc(2 + payload.length);
      data.writeUInt16BE(payload.length);
      payload.copy(data, 2);
      return data;
    };
    const request = message => {
      const data = frame(message);
      return assert.waitFor(() => peer.requests().find(({ bytes }) => bytes.equals(data)), 'FreeCAD sends ' + message);
    };
    const reply = async (message, response) => (await request(message)).socket.write(frame(response));
    const messages = ['FreeCAD test error response', 'FreeCAD test message response'];
    const workspace = PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'Run concurrent FreeCAD protocol requests',
      timeout_ms: 18000,
      fun: async function(assert, port, messages) {
        const link = jsl.context.freecad_link;
        try {
          assert.equal(await link.open('not-connected.fcstd'), false);
          assert.equal(await link.quit(), false);
          assert.deepEqual(link.inputParser(false), []);
          await link.start(null, { host: '127.0.0.1', port, timeout: 6000 });
          assert.equal(link.loaded, true);
          const unicode = link.send('\u00e9');
          const empty = link.send('empty');
          const truncated = link.send('truncated');
          assert.deepEqual(await jsl._Promise.all([unicode, empty, truncated]), ['\u00e9', '', false]);
          assert.equal(await link.send('complete'), 'OK');
          assert.deepEqual(link.inputParser(await link.send('report error')), ['ERR', messages[0]]);
          link.showMessage(await link.send('report message'));
        } finally {
          link._disconnect(link._session);
        }
      }
    }, assert, peer.port, messages);
    const exchange = async () => {
      await reply('PING|', 'PONG');
      const [unicode, empty, truncated] = await Promise.all([request('\u00e9'), request('empty'), request('truncated')]);
      assert.equal(new Set([unicode.socket, empty.socket, truncated.socket]).size, 3);
      unicode.socket.setNoDelay(true);
      unicode.socket.write(Buffer.of(0));
      empty.socket.write(Buffer.of(0, 0));
      truncated.socket.end(Buffer.from('\0\u0004x'));
      const { setTimeout: delay } = require('node:timers/promises');
      await delay(25);
      unicode.socket.write(Buffer.of(2, 0xC3));
      await delay(25);
      unicode.socket.write(Buffer.of(0xA9));
      await reply('complete', 'OK');
      await reply('report error', 'ERR|' + messages[0]);
      await reply('report message', 'MSG|' + messages[1]);
    };
    const outcomes = await Promise.allSettled([workspace, exchange().catch(async error => {
      await peer.close();
      throw error;
    })]);
    for(const outcome of outcomes) {
      if(outcome.status === 'rejected') throw outcome.reason;
    }
    await assert.waitFor(() => peer.connected() === 0, 'the real FreeCAD sockets close');
    await gui_test_app.main.waitFor(messages => {
      const rows = [...document.querySelectorAll('#command-window-messages .data-in')];
      return messages.every(message => rows.some(row => row.textContent.includes(message)));
    }, 'the Command Window shows both real FreeCAD messages', 5000, messages);
  }, { tags: ['gui', 'freecad-link'], gui_requires: ['native-tcp'],
    gui_overrides: ['tcp-silent-peer'], timeout_ms: 23000 });
}
