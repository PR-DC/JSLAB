/**
 * @file Native loopback peer for visible video call scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/**
 * Registers fallback release of real loopback sockets and the preview window.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers cleanup.
 * @returns {Object} Workspace fixture.
 */
function installVideoCallLoopback(app, restore) {
  const key = 'jslab-test-video-loopback-' + randomUUID();
  restore(() => PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
    'await globalThis[' + JSON.stringify(key) + ']?.();', key + '-released'));
  return { run: withVideoCallLoopback, args: [key] };
}

/**
 * Starts the actual video call server and connects a native TCP peer on loopback.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario using the call and peer.
 * @param {string} key Unique fixture cleanup key.
 * @returns {Promise<void>} Scenario completion.
 */
const withVideoCallLoopback = async function(assert, run, key) {
  const { net } = jsl.inter.env;
  let call;
  const sockets = new Set(), restore = [];
  const cleanup = async () => {
    for(const socket of sockets) socket.destroy();
    try {
      await call?.endCall();
    } finally {
      while(restore.length) restore.pop()();
      delete globalThis[key];
    }
  };
  const observe = (target, name, report) => {
    const original = Object.getOwnPropertyDescriptor(target, name);
    const operation = target[name];
    restore.push(() => original ? Object.defineProperty(target, name, original) : Reflect.deleteProperty(target, name));
    Object.defineProperty(target, name, {
      ...(original || { configurable: true, writable: true }),
      value: function(...args) {
        return report.call(this, () => Reflect.apply(operation, this, args), ...args);
      }
    });
  };
  const connectPeer = async () => {
    const previous = call.server_socket;
    const peer = net.createConnection({ host: '127.0.0.1', port: call.tcp_server.server.address().port });
    sockets.add(peer);
    const frames = [];
    const decoder = new TextDecoder();
    let partial = '', error;
    peer.on('error', failure => { error = failure; });
    peer.on('data', bytes => {
      const parts = (partial + decoder.decode(bytes, { stream: true })).split('\0');
      partial = parts.pop();
      for(const frame of parts) if(frame.length) frames.push(JSON.parse(frame));
    });
    await assert.waitFor(() => (call.server_socket && call.server_socket !== previous) || error,
      'the video call to accept its loopback peer');
    if(error) throw error;
    const write = data => new jsl._Promise((resolve, reject) => peer.write(data, error => error ? reject(error) : resolve()));
    const message = value => write(JSON.stringify({ type: 'message', data: value }) + '\0');
    return { peer, write, message, frames };
  };
  globalThis[key] = cleanup;
  try {
    call = videoCall('server', null, null, null, '127.0.0.1', 0);
    const preview = call._preview;
    await assert.waitFor(() => call.tcp_server?.active, 'the video call to open its native loopback listener');
    const connection = await connectPeer();
    await run(assert, { call, ...connection, preview, connectPeer, observe });
  } finally {
    await cleanup();
  }
};

exports.installVideoCallLoopback = installVideoCallLoopback;
