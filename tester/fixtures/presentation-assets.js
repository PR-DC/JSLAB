/**
 * @file Supplies real PDF and Plotly assets for the shared Presentation Viewer tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const path = require('node:path');
const fs = require('node:fs/promises');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const PDFDocument = require('pdfkit');
const { startBrowser } = require('../gui/gui-test-browser');

/** Creates a real one-page PDF with a color identifiable from rendered pixels. */
function solidPdf(color) {
  const pdf = new PDFDocument({ size: [48, 48], margin: 0 });
  return new Promise((resolve, reject) => {
    const chunks = [];
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    pdf.rect(0, 0, 48, 48).fill(color);
    pdf.end();
  });
}

/** Serves only the sample project's assets on a test-owned loopback port. */
async function installPresentationAssets(restore, logRuntime) {
  const library = path.join(__dirname, '..', '..', 'lib');
  const mathjax_root = path.join(library, 'MathJax-3.2.0');
  const three_path = 'three.js-r162/build/three.module.js';
  const controls_path = 'three.js-r162/examples/jsm/controls/OrbitControls.js';
  const publishedModules = new Map([
    ['three', { url: '/presentation/res/' + three_path, source: () => fs.readFile(path.join(library, three_path)) }],
    ['orbit', { url: '/presentation/res/' + controls_path.replace(/\.js$/, '.standalone.js'), source: async () => {
      const result = await require('esbuild').build({
        entryPoints: [path.join(library, controls_path)], bundle: true, write: false, format: 'iife',
        alias: { three: path.join(library, three_path) }, globalName: 'testOrbitControls',
        footer: { js: `window.__standalone_modules[${JSON.stringify('./res/' + controls_path)}] = testOrbitControls;` }
      });
      return result.outputFiles[0].contents;
    } }]
  ]);
  const sendModule = (response, { source }) => source().then(content => {
    response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(content);
  }, error => response.writeHead(500).end(error.message));
  const invalidPdfFile = 'res/invalid.pdf';
  const [pdf, worker, plotly, red, blue] = await Promise.all([
    fs.readFile(path.join(library, 'pdfjs-dist-3.11.174', 'pdf.min.js')),
    fs.readFile(path.join(library, 'pdfjs-dist-3.11.174', 'pdf.worker.min.js')),
    fs.readFile(path.join(library, 'plotly-3.3.0', 'plotly-3.3.0.min.js')),
    solidPdf('#ff0000'), solidPdf('#0000ff')
  ]);
  const assets = new Map([
    ['res/pdf.min.js', pdf], ['res/pdf.worker.min.js', worker], ['res/plotly-3.3.0.min.js', plotly],
    ['res/red.pdf', red], ['res/blue.pdf', blue], [invalidPdfFile, 'Invalid PDF fixture bytes'],
    ['res/first.json', JSON.stringify({ data: [{ x: [1, 2], y: [2, 4] }] })],
    ['res/second.json', JSON.stringify({ data: [{ x: [1, 2], y: [3, 9] }] })]
  ]);
  const delayedBuffers = new Map([
    ['/delayed.json', { bytes: Buffer.from(JSON.stringify({ data: [{ x: [1, 2], y: [30, 81] }] })), requests: 0 }],
    ['/delayed.pdf', { bytes: red, requests: 0 }]
  ]);
  const invalidMedia = new Map([['/invalid-image.png', 'image/png'], ['/invalid-video.webm', 'video/webm']]);
  const requestedMedia = new Map();
  const thumbnailRequests = [];
  const scriptRequests = new Map([['/missing-library.js', 0], ['/viewer-library.js', 0]]);
  const heldScripts = new Map(['/held-viewer-module.js', '/held-viewer-primary.js', '/held-viewer-fallback.js']
    .map(url => [url, undefined]));
  const exportPaths = ['index.html', 'main.css', 'main.js', 'res/internal/globals.js',
    'res/internal/presentation.css', 'res/internal/presentation.js'];
  const published = new Map(exportPaths.map(file => ['/presentation/' + file, undefined]));
  const keepalive = [];
  let mathStartup;
  const mathDependencies = [];
  const releasePath = '/released-viewer-media';
  let missingRequested = false;
  let releasedMedia;
  const server = createServer((request, response) => {
    const pathname = request.url.split('?', 1)[0];
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.setHeader('Cache-Control', 'no-store');
    if(request.method === 'HEAD' && request.url === '/keepalive') {
      const entry = { response, aborted: false };
      keepalive.push(entry);
      response.once('close', () => { entry.aborted = !response.writableEnded; });
      return;
    }
    if(request.method === 'GET' && pathname === '/pending-thumbnail.svg') {
      const entry = { response, aborted: false };
      thumbnailRequests.push(entry);
      response.once('close', () => { entry.aborted = !response.writableEnded; });
      return;
    }
    if(request.method === 'GET' && request.url === '/presentation/closed.html') {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Presentation closed</title>');
      return;
    }
    const module = request.method === 'GET' && [...publishedModules.values()].find(asset => request.url === asset.url);
    if(module) {
      if(module.turn) module.turn.response = response;
      else void sendModule(response, module);
      return;
    }
    if(request.method === 'GET' && request.url === '/presentation/res/scene.json') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        metadata: { version: 4.6, type: 'Object', generator: 'Object3D.toJSON' },
        object: { uuid: 'a2c4ab3b-e298-4bf7-a569-881866ba6297', type: 'Scene' }
      }));
      return;
    }
    if(request.method === 'GET' && request.url === '/presentation/res/mathjax-startup') {
      mathStartup = response;
      return;
    }
    if(request.method === 'GET' && request.url === '/presentation/res/mathjax-equation.json') {
      mathDependencies.push(response);
      return;
    }
    if(request.method === 'GET' && request.url === '/presentation/res/mathjax-config.js') {
      const config = path.join(library, '..', 'js', 'windows', 'mathjax-config.js');
      void fs.readFile(config, 'utf8').then(source => {
        response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(source + `
          MathJax.startup.pageReady = async () => {
            await fetch('./res/mathjax-startup');
            return MathJax.startup.defaultPageReady();
          };
          MathJax.options = { renderActions: {
            equationAsset: [5, mathDocument => {
              const equation = mathDocument.options.elements?.map(element => element.querySelector?.('[data-equation-asset]')).find(Boolean);
              if(!equation || equation.dataset.equationAsset === 'ready') return false;
              MathJax._.util.Retries.retryAfter(fetch('./res/mathjax-equation.json').then(async response => {
                const asset = await response.json();
                if(asset.error) throw new Error(asset.error);
                equation.textContent = asset.tex;
                equation.dataset.equationAsset = 'ready';
              }));
            }, '']
          } };`);
      }, () => response.writeHead(404).end());
      return;
    }
    const mathAsset = /^\/presentation\/res\/MathJax-3\.2\.0\/(tex-mml-chtml\.js|output\/chtml\/fonts\/woff-v2\/[\w-]+\.woff)$/.exec(request.url);
    if(request.method === 'GET' && mathAsset) {
      void fs.readFile(path.join(mathjax_root, mathAsset[1])).then(content => {
        response.writeHead(200, { 'Content-Type': mathAsset[1].endsWith('.woff') ? 'font/woff' : 'text/javascript' }).end(content);
      }, () => response.writeHead(404).end());
      return;
    }
    if(request.method === 'POST' && (published.has(request.url) || request.url === releasePath)) {
      const chunks = [];
      let bytes = 0;
      request.on('data', chunk => {
        bytes += chunk.length;
        if(bytes <= 1024 * 1024) chunks.push(chunk);
      });
      request.on('end', () => {
        if(bytes > 1024 * 1024) return response.writeHead(413).end();
        const body = Buffer.concat(chunks);
        if(request.url === releasePath) releasedMedia = body.toString();
        else published.set(request.url, body);
        response.writeHead(204).end();
      });
      return;
    }
    if(request.method === 'GET' && published.has(pathname)) {
      const content = published.get(pathname);
      const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
      response.writeHead(content ? 200 : 404, { 'Content-Type': mime[path.extname(pathname)] }).end(content);
      return;
    }
    if(request.method === 'GET' && request.url === '/unavailable.pdf.buf.js') {
      missingRequested = true;
    }
    if(request.method === 'GET' && request.url.endsWith('.buf.js')) {
      const pending = delayedBuffers.get(request.url.slice(0, -'.buf.js'.length));
      if(pending) {
        pending.requests++;
        pending.response = response;
        return;
      }
    }
    if(request.method === 'GET' && invalidMedia.has(request.url)) {
      requestedMedia.set(request.url, response);
      return;
    }
    if(request.method === 'GET' && heldScripts.has(request.url)) {
      heldScripts.set(request.url, response);
      return;
    }
    if(request.method === 'GET' && scriptRequests.has(request.url)) {
      scriptRequests.set(request.url, scriptRequests.get(request.url) + 1);
      if(request.url === '/viewer-library.js') {
        response.writeHead(200, { 'Content-Type': 'text/javascript' })
          .end("document.querySelector('#script-state').dataset.executed = 'true';");
      } else {
        response.writeHead(404).end();
      }
      return;
    }
    const asset = assets.get(request.url.slice(1));
    const status = request.method === 'GET' && asset !== undefined ? 200 : 404;
    response.writeHead(status).end(status === 200 ? asset : undefined);
  });
  restore(async () => {
    if(!server.listening) return;
    const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    server.closeAllConnections();
    await closed;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const delayedAsset = path => {
    const url = base + path;
    const pending = delayedBuffers.get(path);
    return {
      url,
      requested: () => pending.requests > 0,
      requestCount: () => pending.requests,
      release: () => {
        pending.response.writeHead(200, { 'Content-Type': 'text/javascript' });
        pending.response.end('registerFile(' + JSON.stringify(encodeURIComponent(url)) + ', ' +
          JSON.stringify(pending.bytes.toString('base64')) + ');');
      }
    };
  };
  return {
    base, files: [...assets.keys()].filter(file => file !== invalidPdfFile), invalidPdfFile, exportPaths, delayedAsset,
    holdPublishedModule(name) {
      const module = publishedModules.get(name);
      const turn = module.turn = {};
      return {
        requested: () => Boolean(turn.response),
        release: () => {
          module.turn = undefined;
          return sendModule(turn.response, module);
        }
      };
    },
    invalidMedia: {
      requested: name => requestedMedia.has('/invalid-' + name),
      release: name => {
        const url = '/invalid-' + name;
        requestedMedia.get(url).writeHead(200, { 'Content-Type': invalidMedia.get(url) }).end('invalid media bytes');
      }
    },
    scriptRequests: () => Object.fromEntries(scriptRequests),
    thumbnailImage: {
      url: base + '/pending-thumbnail.svg',
      requested: () => thumbnailRequests.length > 0,
      pending: () => thumbnailRequests.some(entry => !entry.response.destroyed),
      aborted: () => thumbnailRequests.filter(entry => entry.aborted).length
    },
    heldScriptRequested: url => Boolean(heldScripts.get(url)),
    keepalive: {
      count: () => keepalive.length,
      complete: index => keepalive[index].response.writeHead(204).end(),
      wasAborted: index => keepalive[index]?.aborted
    },
    mathStartup: {
      requested: () => Boolean(mathStartup),
      release: () => mathStartup.writeHead(204).end()
    },
    mathDependencies: {
      count: () => mathDependencies.length,
      release: (index, asset) => mathDependencies[index].writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify(asset))
    },
    releaseUrl: base + releasePath,
    async observeRelease(surface) {
      const binding = '__jslabTestViewerRelease' + randomUUID().replaceAll('-', '');
      await surface.watchBinding(binding, payload => { releasedMedia = payload; }, restore);
      return binding;
    },
    releasedMedia: () => releasedMedia && JSON.parse(releasedMedia),
    openPublishedViewer: async (hash, action) => {
      const session = await startBrowser({ base }, logRuntime);
      try {
        await session.browser.navigate(base + '/presentation/index.html' + hash);
        await action(session.browser);
      } finally {
        await session.cleanup();
        gui_test_app.main.errors.push(...session.browser.errors);
      }
    },
    missingRequested: () => missingRequested
  };
}

exports.installPresentationAssets = installPresentationAssets;
