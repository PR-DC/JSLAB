/**
 * @file Faults at the native socket boundary of a GUI workspace scenario
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/**
 * Registers a recovery command before the workspace fixture changes a socket.
 * @param {Object} app The isolated GUI app.
 * @param {Function} restore Registers fixture cleanup.
 * @returns {Object} Workspace fixture and its arguments.
 */
function installNativeSocketFaults(app, restore) {
  const key = 'jslab-test-native-sockets-' + randomUUID();
  restore(() => PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
    'globalThis[' + JSON.stringify(key) + ']?.();', key + '-restored'));
  return { run: withNativeSocketFaults, args: [key] };
}

/**
 * Runs a scenario with surgical faults on real Node sockets. This function is
 * serialized into the isolated workspace and restores each affected operation.
 * @param {Object} assert Scenario assertions.
 * @param {Function} run Scenario receiving the native fault operations.
 * @param {string} key Unique key for recovery after interruption.
 * @param {...*} args Scenario arguments.
 * @returns {Promise<void>}
 */
const withNativeSocketFaults = async function(assert, run, key, ...args) {
  const restore = [];
  const cleanup = () => {
    while(restore.length) restore.pop()();
    delete globalThis[key];
  };
  globalThis[key] = cleanup;
  const replace = (object, name, implementation) => {
    const previous = Object.getOwnPropertyDescriptor(object, name);
    Object.defineProperty(object, name, { configurable: true, writable: true, value: implementation });
    let active = true;
    const reset = () => {
      if(!active) return;
      active = false;
      if(previous) Object.defineProperty(object, name, previous);
      else delete object[name];
    };
    restore.push(reset);
    return reset;
  };
  const faults = {
    error(socket, error) {
      socket.emit('error', error);
    },
    hideClose(socket, listener) {
      socket.removeListener('close', listener);
      restore.push(() => { if(!socket.destroyed) socket.on('close', listener); });
    },
    failDestroyOnce(socket, error) {
      const reset = replace(socket, 'destroy', function() {
        reset();
        throw error;
      });
    },
    connectFromOccupiedPort(port, start) {
      const { Socket } = require('node:dgram');
      const bind = Socket.prototype.bind;
      let attempted = false;
      const reset = replace(Socket.prototype, 'bind', function(options, callback) {
        reset();
        attempted = true;
        return bind.call(this, { ...options, port, address: '127.0.0.1' }, callback);
      });
      try {
        const client = start();
        assert.ok(attempted, 'The native UDP client attempted to bind to the occupied endpoint');
        return client;
      } finally {
        reset();
      }
    }
  };
  try {
    return await run(assert, faults, ...args);
  } finally {
    cleanup();
  }
};

exports.installNativeSocketFaults = installNativeSocketFaults;
