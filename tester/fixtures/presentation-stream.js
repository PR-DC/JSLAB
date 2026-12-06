/**
 * @file Observes real file streaming for the Presentation HTTP server test
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/**
 * Registers cleanup for the native file observation fixture.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers fallback cleanup.
 * @returns {Object} Workspace fixture and its arguments.
 */
function installPresentationStream(app, restore) {
  const key = 'jslab-test-presentation-stream-' + randomUUID();
  restore(() => PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
    'globalThis[' + JSON.stringify(key) + ']?.();', key + '-restored'));
  return { run: withPresentationStream, args: [key] };
}

/**
 * Observes real file metadata and streams for one test asset.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario body.
 * @param {string} key Cleanup key owned by the scenario.
 * @param {...*} args Scenario arguments.
 * @returns {Promise<*>}
 */
const withPresentationStream = async function(assert, run, key, ...args) {
  const fs = require('node:fs');
  const stat = fs.stat;
  const createReadStream = fs.createReadStream;
  const cleanup = () => {
    fs.stat = stat;
    fs.createReadStream = createReadStream;
    delete globalThis[key];
  };
  globalThis[key] = cleanup;

  const observeAsset = (asset, onStream, deliverStat) => {
    fs.createReadStream = function(file, ...options) {
      const stream = createReadStream.call(this, file, ...options);
      if(file === asset) onStream(stream);
      return stream;
    };
    fs.stat = function(file, callback, ...options) {
      if(file !== asset || typeof callback !== 'function') return stat.call(this, file, callback, ...options);
      return stat.call(this, file, (error, stats) => deliverStat(() => callback(error, stats)));
    };
  };
  try {
    return await run(assert, observeAsset, ...args);
  } finally {
    cleanup();
  }
};

exports.installPresentationStream = installPresentationStream;
