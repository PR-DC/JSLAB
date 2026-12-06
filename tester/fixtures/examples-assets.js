/**
 * @file Holds the live Web examples manifest response
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');

/**
 * Schedules delivery of the real manifest independently of the workspace.
 * @param {Object} app Visible browser application.
 * @param {Function} restore Registers fixture cleanup.
 * @returns {Promise<Object>} Manifest checkpoint and delivery action.
 */
async function installExamplesAssets({ main }, restore) {
  const key = 'jslab-test-examples-assets-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[Symbol.for(key)]?.cleanup(), key));
  await main.evaluate(key => {
    const slot = Symbol.for(key);
    const original = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
    const fetchRequest = globalThis.fetch.bind(globalThis);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const fixture = {
      received: false, release,
      cleanup() {
        release();
        Object.defineProperty(globalThis, 'fetch', original);
        Reflect.deleteProperty(globalThis, slot);
      }
    };
    globalThis[slot] = fixture;
    Object.defineProperty(globalThis, 'fetch', {
      ...original,
      async value(input, options) {
        const response = await fetchRequest(input, options);
        const url = new URL(response.url || location.href);
        if(url.pathname.endsWith('/examples/manifest.json')) {
          fixture.received = true;
          await gate;
        }
        return response;
      }
    });
  }, key);
  return {
    waitForManifest: () => main.waitFor(key => globalThis[Symbol.for(key)]?.received,
      'the browser to fetch its real examples manifest', 10000, key),
    release: () => main.evaluate(key => { globalThis[Symbol.for(key)]?.release(); }, key)
  };
}

exports.installExamplesAssets = installExamplesAssets;
