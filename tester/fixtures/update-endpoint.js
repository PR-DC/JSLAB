/**
 * @file Local HTTP release endpoint for workspace update checks
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { createServer } = require('node:http');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/**
 * Starts an isolated endpoint that records HTTP requests and disconnects.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers fixture cleanup.
 * @returns {Promise<Object>} Workspace fixture.
 */
async function installUpdateEndpoint(app, restore) {
  const key = 'jslab-test-update-endpoint-' + randomUUID();
  const requests = [];
  let latest = 0;
  const server = createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    if(request.method === 'OPTIONS') {
      response.setHeader('Access-Control-Allow-Headers', 'accept');
      response.writeHead(204).end();
    } else if(request.url === '/status') {
      response.end(JSON.stringify(requests));
    } else {
      const entry = { url: request.url, disconnected: false };
      requests.push(entry);
      response.on('close', () => { entry.disconnected = !response.writableFinished; });
      if(request.url === '/releases/latest') {
        latest++;
        if(latest === 2) response.writeHead(404).end('{}');
        if(latest === 3) response.end(JSON.stringify({ tag_name: 'v999.0.0' }));
      } else if(request.url !== '/tags?per_page=1') {
        response.writeHead(404).end('{}');
      }
    }
  });
  restore(async () => {
    try {
      await PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
        'globalThis[Symbol.for(' + JSON.stringify(key) + ')]?.();', key + '-restored');
    } finally {
      server.closeAllConnections();
      if(server.listening) await new Promise(resolve => server.close(resolve));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { run: withUpdateEndpoint, args: [key, 'http://127.0.0.1:' + server.address().port] };
}

/**
 * Routes only the release API through the real fetch implementation on loopback.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario using the endpoint.
 * @param {string} key Cleanup identifier.
 * @param {string} base Endpoint URL.
 * @param {...*} args Scenario arguments.
 * @returns {Promise<void>} Scenario completion.
 */
const withUpdateEndpoint = async function(assert, run, key, base, ...args) {
  const target = 'https://api.github.com/repos/PR-DC/JSLAB/';
  const original = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const fetchRequest = globalThis.fetch.bind(globalThis);
  const cleanup = Symbol.for(key);
  globalThis[cleanup] = () => {
    if(original) Object.defineProperty(globalThis, 'fetch', original);
    else Reflect.deleteProperty(globalThis, 'fetch');
    Reflect.deleteProperty(globalThis, cleanup);
  };
  try {
    const signals = [];
    const value = (url, options) => {
      if(typeof url !== 'string' || !url.startsWith(target)) return fetchRequest(url, options);
      signals.push(options.signal);
      return fetchRequest(base + url.slice(target.length - 1), options);
    };
    const check = () => {
      // Workspace clear may restore the original fetch binding.
      Object.defineProperty(globalThis, 'fetch', {
        configurable: true, writable: true, enumerable: original?.enumerable ?? false, value
      });
      return checkForUpdate();
    };
    const status = async () => (await fetchRequest(base + '/status')).json();
    return await run(assert, { check, status, signals }, ...args);
  } finally {
    globalThis[cleanup]?.();
  }
};

exports.installUpdateEndpoint = installUpdateEndpoint;
