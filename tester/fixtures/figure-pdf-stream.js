/**
 * @file Controls finalization of a real PDFKit figure stream
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/**
 * Registers cleanup for the isolated native PDF stream observation.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers cleanup for an interrupted test.
 * @returns {Object} Workspace fixture and cleanup key.
 */
function installFigurePdfStream(app, restore) {
  const key = 'jslab-test-figure-pdf-' + randomUUID();
  restore(() => PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
    'await globalThis[' + JSON.stringify(key) + ']?.();', key + '-restored'));
  return { run: withFigurePdfStream, args: [key] };
}

/**
 * Holds a real generated PDF just before PDFKit finalizes the readable stream.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario body.
 * @param {string} key Workspace cleanup key.
 * @param {...*} args Scenario arguments.
 * @returns {Promise<*>}
 */
const withFigurePdfStream = async function(assert, run, key, ...args) {
  const prototype = require('pdfkit').prototype;
  const original = prototype.end;
  let stream, notify;
  const cleanup = () => {
    prototype.end = original;
    stream?.destroy();
    delete globalThis[key];
  };
  globalThis[key] = cleanup;
  prototype.end = function(...params) {
    if(!notify) return original.apply(this, params);
    stream = this;
    const report = notify;
    notify = undefined;
    report(stream);
  };
  try {
    return await run(assert, callback => { notify = callback; }, ...args);
  } finally {
    cleanup();
  }
};

exports.installFigurePdfStream = installFigurePdfStream;
