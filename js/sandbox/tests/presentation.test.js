/**
 * @file JSLAB presentation submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { presentationVideoSource } = require('../../../tester/fixtures/presentation-video');
var tests = new PRDC_JSLAB_TESTS();


tests.add('Opening an empty Presentation project reports the missing index', async function(assert, directory) {
  await assert.rejects(() => openPresentation(directory), /@openPresentation:/);
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('a closed presentation window cannot start a new loopback server', async function(assert, directory) {
  const { presentation } = jsl.inter;
  const controller = new AbortController();
  controller.abort(Error('Presentation server startup cancelled.'));
  try {
    await assert.rejects(() => presentation._startPresentation(directory, controller.signal),
      /Presentation server startup cancelled/);
    assert.equal(presentation._host.presentation_servers.has(directory), false);
  } finally {
    presentation._stopPresentationServer(directory);
  }
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {}, gui_requires: ['native-tcp'] });

tests.add('stopping a starting presentation server cannot revive it or replace the next server', async function(assert, directory) {
  const { once } = require('node:events');
  const { presentation } = jsl.inter;
  const servers = presentation._host.presentation_servers;
  const first = presentation._startPresentation(directory);
  const original = servers.get(directory).server;
  const signal = AbortSignal.timeout(4000);
  const original_closed = once(original, 'close', { signal });
  const stopped = jsl._Promise.allSettled([first]);
  try {
    presentation._stopPresentationServer(directory);
    const [outcome] = await stopped;
    assert.equal(outcome.status, 'rejected');
    assert.equal(outcome.reason.name, 'AbortError');
    assert.equal(servers.has(directory), false);
    const fresh = presentation._startPresentation(directory);
    assert.equal(presentation._startPresentation(directory), fresh);
    const url = await fresh;
    await original_closed;
    assert.equal(original.listening, false);
    assert.equal(await presentation._startPresentation(directory), url);
  } finally {
    const server = servers.get(directory)?.server;
    const closed = server?.listening && once(server, 'close', { signal });
    presentation._stopPresentationServer(directory);
    await closed;
  }
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {}, gui_requires: ['native-tcp'] });

/**
 * Cancels HTTP requests before and during a real file transfer.
 * @param {Object} assert Workspace assertions.
 * @param {Function} observeAsset Observes the native file stream and file metadata callback.
 * @param {string} directory Isolated project root.
 */
async function exercisePresentationStream(assert, observeAsset, directory) {
  const http = require('node:http');
  const fs = require('node:fs');
  const presentation = jsl.inter.presentation;
  const asset = pathJoin(directory, 'asset.bin');
  fs.writeFileSync(asset, Buffer.alloc(16 * 1024 * 1024, 73));
  const streams = [];
  let delay_stat = false, deliver, retired, request;
  observeAsset(asset, stream => streams.push(stream), callback => {
    if(delay_stat) deliver = callback;
    else callback();
  });
  const url = await presentation._startPresentation(directory);
  const server = presentation._host.presentation_servers.get(directory).server;
  const request_asset = on_response => {
    const outgoing = http.get(url + 'asset.bin', { agent: false }, on_response);
    outgoing.on('error', () => {});
    return outgoing;
  };

  try {
    let incoming;
    request = request_asset(response => { incoming = response; });
    await assert.waitFor(() => incoming, 'Client receives the real asset response');
    assert.equal(incoming.statusCode, 200);
    assert.equal(streams.length, 1);
    assert.equal(streams[0].destroyed, false);
    request.destroy();
    await assert.waitFor(() => streams[0].closed, 'Client cancellation closes the real file stream');

    delay_stat = true;
    server.once('request', (_request, response) => { retired = response; });
    request = request_asset();
    await assert.waitFor(() => deliver && retired, 'Server reads metadata before the client disconnects');
    request.destroy();
    await assert.waitFor(() => retired.destroyed, 'Server observes the disconnected client');
    deliver();
    deliver = undefined;
    assert.equal(streams.length, 1);
  } finally {
    request?.destroy();
    deliver?.();
    const closed = server.listening && new jsl._Promise(resolve => server.once('close', resolve));
    presentation._host._stopPresentationServer(directory);
    await closed;
  }
}

tests.add('closing a presentation response releases the paused asset stream', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'closing a presentation response releases the paused asset stream',
    fun: exercisePresentationStream,
    timeout_ms: 15000,
    workspace_directory: {},
    workspace_fixture: fixtures['presentation-stream']
  }, assert);
}, { tags: ['gui', 'presentation', 'runtime-presentation-stream'], gui_requires: ['native-tcp'],
  gui_overrides: ['presentation-stream'], timeout_ms: 20000 });

tests.add('_fileToBuffer writes JS wrapper with encoded path and base64 payload', async function(assert, directory) {
  const relative = pathJoin('assets', 'sample.bin');
  const file = pathJoin(directory, relative);
  mkdir(pathJoin(directory, 'assets'));
  writeFile(file, Uint8Array.of(1, 2, 3, 4));
  jsl.inter.presentation._fileToBuffer(directory, relative);
  const wrapper = readFile(file + '.buf.js', 'utf8');
  assert.equal(wrapper, 'registerFile("assets%2Fsample.bin", "AQIDBA==");');
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('createPresentation writes globals.js with language provider for window scripts', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const source = readFile(pathJoin(directory, 'res', 'internal', 'globals.js'), 'utf8');
  assert.ok(new Function(source));
  assert.equal(jsl.inter.presentation._readPresentationResourceFlags(directory).mathjax, false);
  assert.ok(source.includes('window.__importPresentationModule = async function'));
  assert.ok(source.includes('window.__getPresentationStandaloneModulePath = function'));
  const strings = JSON.parse(/var strings = (\{[^\n]+\});/.exec(source)[1]);
  assert.ok(source.includes('Invalid presentation script path'));
  assert.ok(source.includes('Refusing to load presentation page as script'));
  for(const id of [315, 316, 317, 318, 363, 541]) {
    assert.equal(strings[id], jsl.inter.lang.currentString(id));
  }
  const config = JSON.parse(readFile(pathJoin(directory, 'res', 'internal', 'config.json'), 'utf8'));
  assert.equal(config.presentation_mode, 'online');
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('createPresentation writes presentation resource flags from modules', async function(assert, directory) {
  assert.equal(await createPresentation(directory, { modules: ['latex', 'plot-json', 'ui'] }, false), true);
  assert.deepEqual(jsl.inter.presentation._readPresentationResourceFlags(directory),
    { pdfjs: false, plotly: true, mathjax: true, three: false, ui: true });
  for(const resource of ['plotly-3.3.0.min.js', 'MathJax-3.2.0/tex-mml-chtml.js', 'ui.css', 'ui.js']) {
    assert.ok(existFile(pathJoin(directory, 'res', resource)), resource);
  }
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {}, gui_requires: ['native-presentation-resources'], timeout_ms: 40000 });

tests.add('_writePresentationGlobals detects legacy embedded module resources', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const resources = pathJoin(directory, 'res');
  const mathjax = pathJoin(resources, 'tex-mml-chtml-3.2.0');
  mkdir(mathjax);
  writeFile(pathJoin(resources, 'plotly-2.24.2.min.js'), '// legacy module');
  writeFile(pathJoin(resources, 'mathjax-config.js'), '// legacy configuration');
  writeFile(pathJoin(mathjax, 'tex-mml-chtml-3.2.0.js'), '// legacy module');
  const { presentation } = jsl.inter;
  presentation._writePresentationGlobals(directory);
  assert.deepEqual(presentation._readPresentationResourceFlags(directory),
    { pdfjs: false, plotly: true, mathjax: true, three: false, ui: false });
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('_refreshPresentationHtmlIncludes rewrites generated includes for lean startup', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  writeFile(pathJoin(directory, 'res', 'ui.css'), 'slide { color: blue; }');
  writeFile(pathJoin(directory, 'res', 'ui.js'), '// authored presentation controls');
  const file = pathJoin(directory, 'index.html');
  const original = readFile(file, 'utf8');
  const retired = ['pdf.min.js', 'plotly-3.3.0.min.js', 'mathjax-config.js', 'MathJax-3.2.0/tex-mml-chtml.js'];
  const includes = retired.map(name => '<script src="./res/' + name + '"></script>').join('\n');
  writeFile(file, original.replace('<!-- JS files end -->', includes + '\n<!-- JS files end -->'));
  jsl.inter.presentation._refreshPresentationHtmlIncludes(directory);
  const updated = readFile(file, 'utf8');
  for(const name of retired) assert.ok(!updated.includes('./res/' + name), name);
  for(const resource of ['./res/ui.css', './res/ui.js']) assert.ok(updated.includes(resource), resource);
  assert.ok(updated.includes('<slide>'));
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('_updatePresentationBackend refreshes generated backend files', async function(assert, directory) {
  assert.equal(await createPresentation(directory, { slide_width: 800, slide_height: 600, custom: true }, false), true);
  const config_path = pathJoin(directory, 'res', 'internal', 'config.json');
  const runtime_path = pathJoin(directory, 'res', 'internal', 'presentation.js');
  const globals_path = pathJoin(directory, 'res', 'internal', 'globals.js');
  const config = JSON.parse(readFile(config_path, 'utf8'));
  writeFile(config_path, JSON.stringify({ ...config, jslab_version: 'old-version' }));
  for(const file of [runtime_path, globals_path, pathJoin(directory, 'res', 'internal', 'presentation.css')]) {
    writeFile(file, 'outdated');
  }
  await updatePresentation(directory);
  assert.deepEqual(JSON.parse(readFile(config_path, 'utf8')), config);
  const runtime = readFile(runtime_path, 'utf8');
  assert.ok(runtime.includes('"slide_width": 800') && !runtime.includes('%presentation_config%'));
  assert.ok(readFile(globals_path, 'utf8').includes('window.language'));
  assert.ok(readFile(pathJoin(directory, 'res', 'internal', 'presentation.css'), 'utf8').length > 100);
  assert.equal(existFile(pathJoin(directory, pathBaseName(directory) + '.exe')), false);
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('_updatePresentationBackend skips MathJax folder copy when legacy version matches', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const resources = pathJoin(directory, 'res');
  const legacy = pathJoin(resources, 'tex-mml-chtml-3.2.0');
  const config = pathJoin(resources, 'mathjax-config.js');
  mkdir(legacy);
  writeFile(pathJoin(legacy, 'tex-mml-chtml-3.2.0.js'), '// legacy mathjax');
  writeFile(config, '// outdated config');
  await updatePresentation(directory);
  assert.ok(readFile(config, 'utf8').length > '// outdated config'.length);
  assert.equal(existDirectory(pathJoin(resources, 'MathJax-3.2.0')), false);
  assert.equal(readFile(pathJoin(legacy, 'tex-mml-chtml-3.2.0.js'), 'utf8'), '// legacy mathjax');
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('_updatePresentationBackend copies current Plotly when only legacy version exists', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const old_file = pathJoin(directory, 'res', 'plotly-2.24.2.min.js');
  const new_file = pathJoin(directory, 'res', 'plotly-3.3.0.min.js');
  writeFile(old_file, '// legacy plotly');
  await updatePresentation(directory);
  assert.ok(readFile(new_file, 'utf8').startsWith('/**'));
  assert.ok(readFile(new_file, 'utf8').includes('plotly.js v3.3.0'));
  assert.equal(readFile(old_file, 'utf8'), '// legacy plotly');
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {}, gui_requires: ['native-presentation-resources'] });

tests.add('_bundleStandaloneModuleResources bundles exported module graphs for standalone mode', async function(assert, directory) {
  const relative = './res/three.js-r162/build/three.module.js';
  const modules = pathJoin(directory, 'res', 'three.js-r162', 'build');
  const addons = pathJoin(directory, 'res', 'three.js-r162', 'examples', 'jsm', 'libs');
  mkdir(modules);
  mkdir(addons);
  writeFile(pathJoin(directory, 'main.js'), 'window.__importPresentationModule("' + relative + '");');
  writeFile(pathJoin(modules, 'dep.js'), 'export const ANSWER = 42;');
  writeFile(pathJoin(directory, relative), "import { ANSWER } from './dep.js';\nexport const value = ANSWER + 1;");
  writeFile(pathJoin(addons, 'unused.module.js'), 'export const UNUSED = true;');
  jsl.inter.presentation._bundleStandaloneModuleResources(directory);
  const source = readFile(pathJoin(modules, 'three.standalone.js'), 'utf8');
  const scope = {};
  new Function('window', source)(scope);
  assert.equal(scope.__standalone_modules[relative].value, 43);
  assert.equal(existFile(pathJoin(addons, 'unused.standalone.js')), false);
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {}, gui_requires: ['native-presentation-resources'] });

tests.add('_getStandaloneModuleEntries discovers only referenced module entries', async function(assert, directory) {
  const resources = pathJoin(directory, 'res');
  mkdir(pathJoin(resources, 'internal'));
  mkdir(pathJoin(resources, 'mods'));
  writeFile(pathJoin(directory, 'main.js'), 'async function loadA() { return await import("./res/mods/a.module.js"); }');
  writeFile(pathJoin(resources, 'internal', 'presentation.js'),
    'async function loadB() { return this._importResourceModule("./res/mods/b.js"); }');
  for(const file of ['a.module.js', 'b.js', 'unused.module.js']) {
    writeFile(pathJoin(resources, 'mods', file), 'export const value = 42;');
  }
  assert.deepEqual(jsl.inter.presentation._getStandaloneModuleEntries(directory),
    ['./res/mods/a.module.js', './res/mods/b.js']);
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {} });

tests.add('_getStandaloneModuleEntries parses generated runtime numeric separators', async function(assert, directory) {
  const relative = './res/three.js-r162/build/three.module.js';
  const runtime = pathJoin(directory, 'res', 'internal');
  mkdir(runtime);
  mkdir(pathJoin(directory, 'res', 'three.js-r162', 'build'));
  writeFile(pathJoin(runtime, 'presentation.js'), [
    'function pingLater() { setInterval(function() {}, 10_000); }',
    'async function loadThree() { return this._importResourceModule("' + relative + '"); }'
  ].join('\n'));
  writeFile(pathJoin(directory, relative), 'export const THREE_OK = true;');
  assert.deepEqual(jsl.inter.presentation._getStandaloneModuleEntries(directory), [relative]);
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {} });

tests.add('_getStandaloneModuleEntries discovers inline auto-loaded three globals', async function(assert, directory) {
  const root = pathJoin(directory, 'res', 'three.js-r162', 'examples', 'jsm', 'controls');
  mkdir(root);
  writeFile(pathJoin(directory, 'index.html'), [
    '<scene-3d-json src="./res/mehanizam-3d.json">',
    '<script type="x-scene-setup">',
    "await presentation.waitForGlobal('OrbitControls');",
    'var controls = new OrbitControls(this.camera, this.renderer.domElement);',
    '</script>',
    '</scene-3d-json>'
  ].join('\n'));
  writeFile(pathJoin(root, 'OrbitControls.js'), 'export class OrbitControls {}\nexport class MapControls {}');
  const expected = ['./res/three.js-r162/examples/jsm/controls/OrbitControls.js'];
  assert.deepEqual(jsl.inter.presentation._getAutoGlobalModuleEntries(directory), expected);
  assert.deepEqual(jsl.inter.presentation._getStandaloneModuleEntries(directory), expected);
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {} });

tests.add('_bundleStandaloneModuleResources resolves bare three imports for addon globals', async function(assert, directory) {
  const base = './res/three.js-r162/build/three.module.js';
  const addon = './res/three.js-r162/examples/jsm/controls/OrbitControls.js';
  const three = pathJoin(jsl.app_path, 'lib', 'three.js-r162');
  mkdir(pathJoin(directory, 'res', 'three.js-r162', 'build'));
  mkdir(pathJoin(directory, 'res', 'three.js-r162', 'examples', 'jsm', 'controls'));
  copyFile(pathJoin(three, 'build', 'three.module.js'), pathJoin(directory, base));
  copyFile(pathJoin(three, 'examples', 'jsm', 'controls', 'OrbitControls.js'), pathJoin(directory, addon));
  const { presentation } = jsl.inter;
  presentation._bundleStandaloneModuleResources(directory, [base, addon]);
  const load = (name, scope) => {
    const file = pathJoin(directory, presentation._getStandaloneBundlePath(name));
    const code = readFile(file, 'utf8');
    new Function('window', 'globalThis', code)(scope, scope);
    return code;
  };
  const scope = {};
  load(base, scope);
  scope.THREE = scope.__standalone_modules[base];
  const addon_source = load(addon, scope);
  assert.equal(addon_source.includes('Multiple instances of Three.js being imported.'), false);
  const { OrbitControls } = scope.__standalone_modules[addon];
  assert.equal(typeof OrbitControls, 'function');
  assert.equal(Object.getPrototypeOf(OrbitControls.prototype).constructor, scope.THREE.EventDispatcher);
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {}, gui_requires: ['native-presentation-resources'], timeout_ms: 30000 });

tests.add('_collectStandaloneBufferedAssets finds only standalone-buffered asset refs', async function(assert, directory) {
  const file = pathJoin(directory, 'index.html');
  writeFile(file, [
    '<img-pdf src="./doc.pdf"></img-pdf>',
    '<plot-json src="./plot.json"></plot-json>',
    '<scene-3d-json src="./scene.json"></scene-3d-json>',
    '<img src="./plain.png">'
  ].join('\n'));
  const assets = jsl.inter.presentation._collectStandaloneBufferedAssets(readFile(file, 'utf8'));
  assert.deepEqual(Array.from(assets).sort(), ['./doc.pdf', './plot.json', './scene.json']);
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {} });

tests.add('_rewriteStandaloneImports rewrites dynamic imports to standalone helper', async function(assert, directory) {
  const main = pathJoin(directory, 'main.js');
  writeFile(main, 'async function loadThing(path) {\n  return await import(path);\n}');
  jsl.inter.presentation._rewriteStandaloneImports(directory);
  const result = readFile(main, 'utf8');
  assert.ok(result.includes('window.__importPresentationModule(path)'));
  assert.ok(!result.includes('import(path)'));
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {} });

tests.add('_rewriteStandaloneImports keeps generated globals fallback import intact', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const globals = pathJoin(directory, 'res', 'internal', 'globals.js');
  const original = readFile(globals, 'utf8');
  assert.ok(original.includes('return import(new URL(module_path, window.location.href).href);'));
  jsl.inter.presentation._rewriteStandaloneImports(directory);
  assert.equal(readFile(globals, 'utf8'), original);
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {} });

tests.add('_syncStandaloneBufferedAssets regenerates current buffers and removes stale ones', async function(assert, directory) {
  const asset = pathJoin(directory, 'scene.json');
  const old = pathJoin(directory, 'old.json');
  writeFile(asset, '{"ok":true}');
  writeFile(old, '{"old":true}');
  writeFile(old + '.buf.js', 'registerFile("old.json", "eyJvbGQiOmZhbHNlfQ==");');
  jsl.inter.presentation._syncStandaloneBufferedAssets(directory, ['./scene.json']);
  assert.equal(readFile(asset + '.buf.js', 'utf8'), 'registerFile(".%2Fscene.json", "eyJvayI6dHJ1ZX0=");');
  assert.equal(existFile(asset), false);
  assert.equal(existFile(old + '.buf.js'), false);
  assert.equal(readFile(old, 'utf8'), '{"old":true}');
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {} });

tests.add('standalone conversion keeps the raw asset if writing its buffer fails', async function(assert, directory) {
  const asset = pathJoin(directory, 'scene.json');
  const destination = asset + '.buf.js';
  const data = '{"asset":true}';
  writeFile(asset, data);
  mkdir(destination);
  assert.throws(() => jsl.inter.presentation._syncStandaloneBufferedAssets(directory, ['scene.json']),
    /scene\.json\.buf\.js/);
  assert.equal(readFile(asset, 'utf8'), data);
  assert.equal(existDirectory(destination), true);
  assert.equal(existFile(destination), false);
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {} });

tests.add('removing a stale standalone buffer keeps the original asset', async function(assert, directory) {
  const asset = pathJoin(directory, 'scene.json');
  const buffer = asset + '.buf.js';
  const contents = '{"asset":true}';
  const wrapper = 'registerFile("scene.json", "' + btoa(contents) + '");';
  writeFile(buffer, wrapper);
  const { presentation } = jsl.inter;
  presentation._syncStandaloneBufferedAssets(directory, []);
  assert.equal(existFile(buffer), false);
  assert.equal(readFile(asset, 'utf8'), contents);
  writeFile(asset, '{"edited":true}');
  writeFile(buffer, wrapper);
  presentation._syncStandaloneBufferedAssets(directory, []);
  assert.equal(existFile(buffer), false);
  assert.equal(readFile(asset, 'utf8'), '{"edited":true}');
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {} });

tests.add('_removePresentationServerExecutable removes stale portable server exe', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const exe = pathJoin(directory, pathBaseName(directory) + '.exe');
  writeFile(exe, 'stale placeholder');
  assert.equal(existFile(exe), true);
  await updatePresentation(directory);
  assert.equal(existFile(exe), false);
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('_getPresentationMode prefers config marker and falls back to artifacts', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const config = pathJoin(directory, 'res', 'internal', 'config.json');
  const asset = pathJoin(directory, 'res', 'doc.pdf.buf.js');
  const { presentation } = jsl.inter;
  writeFile(asset, 'registerFile("doc.pdf", "AQID");');
  assert.equal(presentation._getPresentationMode(directory), 'online');
  writeFile(config, '{"presentation_mode":"standalone"}');
  assert.equal(presentation._getPresentationMode(directory), 'standalone');
  deleteFile(config);
  assert.equal(presentation._getPresentationMode(directory), 'standalone');
  deleteFile(asset);
  assert.equal(presentation._getPresentationMode(directory), 'online');
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('_setPresentationMode persists mode in config.json', async function(assert, directory) {
  assert.equal(await createPresentation(directory, { slide_width: 800 }, false), true);
  const config = pathJoin(directory, 'res', 'internal', 'config.json');
  await makeStandalonePresentation(directory);
  assert.equal(JSON.parse(readFile(config, 'utf8')).presentation_mode, 'standalone');
  await makeOnlinePresentation(directory);
  const online = JSON.parse(readFile(config, 'utf8'));
  assert.equal(online.presentation_mode, 'online');
  assert.equal(online.slide_width, 800);
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('_readPresentationResourceFlags parses persisted globals resources', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const file = pathJoin(directory, 'res', 'internal', 'globals.js');
  const flags = { pdfjs: true, plotly: false, mathjax: true, three: false, ui: true };
  writeFile(file, 'window.presentation_resources = ' + JSON.stringify(flags) + ';');
  assert.deepEqual(jsl.inter.presentation._readPresentationResourceFlags(directory), flags);
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('_restoreStandaloneBufferedAssets recreates raw files from .buf.js wrappers', async function(assert, directory) {
  writeFile(pathJoin(directory, 'doc.pdf.buf.js'), 'registerFile("doc.pdf", "AQID");');
  jsl.inter.presentation._restoreStandaloneBufferedAssets(directory);
  assert.deepEqual(Array.from(readFile(pathJoin(directory, 'doc.pdf'))), [1, 2, 3]);
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('_restorePresentationModuleResources copies resources from persisted flags', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const flags = { pdfjs: true, plotly: true, mathjax: true, three: true, ui: true };
  const globals = pathJoin(directory, 'res', 'internal', 'globals.js');
  writeFile(globals, 'window.presentation_resources = ' + JSON.stringify(flags) + ';');
  await makeOnlinePresentation(directory);
  for(const relative of ['pdf.min.js', 'pdf.worker.min.js', 'plotly-3.3.0.min.js',
    'mathjax-config.js', 'ui.css', 'ui.js', 'MathJax-3.2.0/tex-mml-chtml.js', 'three.js-r162/build/three.module.js']) {
    assert.ok(existFile(pathJoin(directory, 'res', relative)), relative);
  }
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {}, gui_requires: ['native-presentation-resources'], timeout_ms: 40000 });

tests.add('_removeStandaloneGeneratedArtifacts removes standalone-only outputs', async function(assert, directory) {
  const assets = pathJoin(directory, 'res');
  mkdir(assets);
  const wrapper = pathJoin(directory, 'doc.pdf.buf.js');
  const bundle = pathJoin(assets, 'mod.standalone.js');
  const original = pathJoin(directory, 'doc.pdf');
  writeFile(wrapper, 'registerFile("doc.pdf", "AQID");');
  writeFile(bundle, '// bundle');
  writeFile(original, Uint8Array.of(1, 2, 3));
  jsl.inter.presentation._removeStandaloneGeneratedArtifacts(directory);
  assert.equal(existFile(wrapper), false);
  assert.equal(existFile(bundle), false);
  assert.deepEqual(Array.from(readFile(original)), [1, 2, 3]);
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('makeStandalonePresentation bundles resource modules automatically', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const main = pathJoin(directory, 'main.js');
  const html = pathJoin(directory, 'index.html');
  const module = pathJoin(directory, 'res', 'value.mjs');
  const asset = pathJoin(directory, 'scene.json');
  const bundled = pathJoin(directory, 'res', 'value.standalone.mjs');
  writeFile(module, 'export const guiFixtureValue = 42;');
  writeFile(main, 'window.loadGuiFixture = () => import("./res/value.mjs");');
  writeFile(asset, '{"scene":[]}');
  writeFile(html, readFile(html, 'utf8').replace('</slide>', '<scene-3d-json src="./scene.json"></scene-3d-json></slide>'));
  const exe = pathJoin(directory, pathBaseName(directory) + '.exe');
  writeFile(exe, 'stale placeholder');
  await makeStandalonePresentation(directory);
  const config = JSON.parse(readFile(pathJoin(directory, 'res', 'internal', 'config.json'), 'utf8'));
  assert.equal(config.presentation_mode, 'standalone');
  assert.ok(existFile(bundled));
  assert.ok(readFile(bundled, 'utf8').includes('guiFixtureValue'));
  assert.ok(readFile(main, 'utf8').includes('__importPresentationModule'));
  const wrapper = readFile(asset + '.buf.js', 'utf8');
  assert.equal(decodeURIComponent(/registerFile\("([^"]+)"/.exec(wrapper)[1]), './scene.json');
  assert.equal(existFile(exe), false);
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {}, gui_requires: ['native-presentation-resources'], timeout_ms: 40000 });

tests.add('makeOnlinePresentation restores online resources and removes standalone artifacts', async function(assert, directory) {
  assert.equal(await createPresentation(directory, { presentation_mode: 'standalone' }, false), true);
  const root = pathJoin(directory, 'res');
  const config = pathJoin(root, 'internal', 'config.json');
  const transferred = pathJoin(directory, 'doc.pdf');
  const bundle = pathJoin(root, 'mod.standalone.js');
  writeFile(pathJoin(root, 'internal', 'globals.js'),
    'window.presentation_resources = {"pdfjs":true,"plotly":false,"mathjax":false,"three":true,"ui":false};');
  writeFile(transferred + '.buf.js', 'registerFile("doc.pdf", "AQID");');
  writeFile(bundle, '// stale bundle');
  await makeOnlinePresentation(directory);
  assert.equal(JSON.parse(readFile(config, 'utf8')).presentation_mode, 'online');
  assert.deepEqual(Array.from(readFile(transferred)), [1, 2, 3]);
  assert.equal(existFile(transferred + '.buf.js'), false);
  assert.equal(existFile(bundle), false);
  assert.ok(existFile(pathJoin(root, 'pdf.min.js')));
  assert.ok(existFile(pathJoin(root, 'three.js-r162', 'build', 'three.module.js')));
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {}, gui_requires: ['native-presentation-resources'], timeout_ms: 40000 });

tests.add('updatePresentation refreshes backend and reapplies standalone mode', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  await makeStandalonePresentation(directory);
  const runtime = pathJoin(directory, 'res', 'internal', 'presentation.js');
  const config = pathJoin(directory, 'res', 'internal', 'config.json');
  const main = pathJoin(directory, 'main.js');
  writeFile(runtime, 'outdated');
  writeFile(main, '// authored source');
  await updatePresentation(directory);
  assert.equal(JSON.parse(readFile(config, 'utf8')).presentation_mode, 'standalone');
  assert.ok(readFile(runtime, 'utf8').includes('PRDC_JSLAB_PRESENTATION_ELEMENT'));
  assert.equal(readFile(main, 'utf8'), '// authored source');
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('updatePresentation refreshes backend and reapplies online mode', async function(assert, directory) {
  assert.equal(await createPresentation(directory, {}, false), true);
  const runtime = pathJoin(directory, 'res', 'internal', 'presentation.js');
  const config = pathJoin(directory, 'res', 'internal', 'config.json');
  const main = pathJoin(directory, 'main.css');
  writeFile(runtime, 'outdated');
  writeFile(main, 'slide { color: red; }');
  await updatePresentation(directory);
  assert.equal(JSON.parse(readFile(config, 'utf8')).presentation_mode, 'online');
  assert.ok(readFile(runtime, 'utf8').includes('PRDC_JSLAB_PRESENTATION_ELEMENT'));
  assert.equal(readFile(main, 'utf8'), 'slide { color: red; }');
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

tests.add('Presentation consumes an asynchronous path once and discards it after workspace clear', async function(assert, directory) {
  const project = pathJoin(directory, 'async-path');
  assert.equal(await createPresentation(project, {}, false), true);
  const runtime = pathJoin(project, 'res', 'internal', 'presentation.js');
  writeFile(runtime, 'outdated');
  let reads = 0;
  const supplied = {
    get then() {
      if(++reads > 1) throw Error('then read twice');
      return resolve => resolve(project);
    }
  };
  await updatePresentation(supplied);
  assert.equal(reads, 1);
  assert.ok(readFile(runtime, 'utf8').includes('PRDC_JSLAB_PRESENTATION_ELEMENT'));
  let resolve_path;
  const path = new jsl._Promise(resolve => { resolve_path = resolve; });
  const packing = packPresentation(path);
  try {
    jsl.inter.execution.clearWorkspaceResources();
    assert.equal(await jsl._Promise.race([packing, new jsl._Promise(resolve => jsl._setTimeout(() => resolve('pending'), 100))]), false);
  } finally {
    resolve_path(project);
    await packing;
  }
  const archive = pathJoin(directory, 'async-path.zip');
  assert.equal(existFile(archive), false);
}, { tags: ['command-window', 'presentation', 'runtime-presentation'], workspace_directory: {} });

/**
 * Cancels a real browser picker request before its directory handle arrives.
 * @param {Object} assert Workspace assertions.
 * @param {string} name Fixture channel and selected directory name.
 */
async function exercisePresentationPicker(assert, name) {
  const { execution, lang, windows } = jsl.inter;
  const before = Object.keys(windows.open_windows);
  await assert.rejects(openPresentation(), lang.string(119));
  const channel = new BroadcastChannel(name);
  let state;
  channel.onmessage = event => { state = event.data; };
  const choosing = updatePresentation();
  try {
    await assert.waitFor(() => state === 'requested', 'Browser receives the folder picker request');
    execution.clearWorkspaceResources();
    assert.equal(await choosing, false);
    channel.postMessage('release');
    await assert.waitFor(() => state === 'released', 'The picker returns a real directory handle after cancellation');
    assert.equal(existDirectory('/workspace/' + name), false);
    assert.deepEqual(Object.keys(windows.open_windows), before);
  } finally {
    channel.postMessage('release');
    channel.close();
  }
}

tests.add('Presentation reports a canceled folder selection and discards a late one', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'Presentation reports a canceled folder selection and discards a late one',
    fun: exercisePresentationPicker,
    timeout_ms: 15000
  }, assert, fixtures['presentation-picker']);
}, { tags: ['gui', 'presentation', 'runtime-presentation-picker'], timeout_ms: 20000,
  gui_requires: ['browser-presentation-picker'], gui_overrides: ['presentation-picker'] });

/**
 * Clears the workspace after the real native editor server provides its location.
 * @param {Object} assert Workspace assertions.
 * @param {Function} observeLocation Observes delivery of the loopback URL.
 * @param {string} directory Isolated project root.
 */
async function exercisePresentationEditorLocation(assert, observeLocation, directory) {
  assert.equal(await createPresentation(directory, { presentation_mode: 'online' }, false), true);
  const { execution, presentation, windows } = jsl.inter;
  const host = Object.getOwnPropertyDescriptor(presentation, '_host').value;
  const before = new Set(Object.keys(windows.open_windows));
  let release, location, delivered = false;
  const delivery = new jsl._Promise(resolve => { release = resolve; });
  observeLocation(host, async result => {
    location = result;
    await delivery;
    delivered = true;
    return result;
  });
  const opening = editPresentation(directory);
  try {
    await assert.waitFor(() => location, 'The native editor starts its real loopback server');
    assert.ok(location.startsWith('http://127.0.0.1:'));
    const server = host.presentation_servers.get(directory).server;
    assert.equal(server.listening, true);
    const closed = new jsl._Promise(resolve => server.once('close', resolve));
    execution.clearWorkspaceResources();
    assert.equal(await opening, false);
    await closed;
    release();
    await assert.waitFor(() => delivered, 'The retired editor receives the late loopback URL');
    assert.deepEqual(Object.keys(windows.open_windows), [...before]);
    assert.equal(host.presentation_servers.has(directory), false);
  } finally {
    release();
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.has(id)) await windows.closeWindow(Number(id));
    }
    await Promise.allSettled([opening]);
  }
}

tests.add('workspace clear discards the native Presentation editor location', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'workspace clear discards the native Presentation editor location',
    fun: exercisePresentationEditorLocation,
    timeout_ms: 15000,
    workspace_directory: {},
    workspace_fixture: fixtures['presentation-editor-location']
  }, assert);
}, { tags: ['gui', 'presentation', 'runtime-presentation-picker'], timeout_ms: 20000,
  gui_requires: ['native-presentation-editor-location'], gui_overrides: ['presentation-editor-location'] });

/**
 * Clears the workspace while a real Presentation window is completing startup.
 * @param {Object} assert Workspace assertions.
 * @param {Function} observeTitle Observes delivery of the title operation result.
 * @param {string} directory Isolated project root.
 * @param {boolean} editing Whether to open the editor.
 */
async function exercisePresentationStartupCancellation(assert, observeTitle, directory, editing) {
  assert.equal(await createPresentation(directory, { presentation_mode: 'standalone' }, false), true);
  const { execution, windows } = jsl.inter;
  const before = new Set(Object.keys(windows.open_windows));
  let release, titled_window;
  const delivery = new jsl._Promise(resolve => { release = resolve; });
  observeTitle(windows, async (result, id, title) => {
    if(!before.has(String(id)) && title.includes(pathBaseName(directory))) {
      titled_window = id;
      await delivery;
    }
    return result;
  });
  let settled = false;
  const opening = editing ? editPresentation(directory) : openPresentation(directory);
  void opening.then(() => { settled = true; }, () => { settled = true; });
  try {
    await assert.waitFor(() => titled_window, 'The real window sets its startup title');
    assert.equal(settled, false);
    execution.clearWorkspaceResources();
    assert.equal(await opening, false);
    await assert.waitFor(() => !windows.open_windows[titled_window], 'Cancelled presentation releases its window');
  } finally {
    release();
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.has(id)) await windows.closeWindow(Number(id));
    }
    await Promise.allSettled([opening]);
  }
}

for(const editing of [false, true]) {
  const name = 'workspace clear closes a Presentation ' + (editing ? 'editor' : 'preview') + ' that is still loading';
  tests.add(name, async function(assert, fixtures) {
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name,
      fun: exercisePresentationStartupCancellation,
      timeout_ms: 15000,
      workspace_directory: { args: [editing] },
      workspace_fixture: fixtures['presentation-title']
    }, assert);
  }, { tags: ['gui', 'presentation', 'runtime-presentation-project', 'runtime-presentation-startup'], timeout_ms: 20000,
    gui_overrides: ['presentation-title'] });
}

/**
 * Opens a real presentation window and exercises the generated viewer or editor.
 * @param {Object} assert Test assertions.
 * @param {string} directory Isolated project root.
 * @param {boolean} editing Whether to open the editor.
 * @param {string} mode Project presentation mode.
 */
async function exercisePresentationWindow(assert, directory, editing, mode) {
  assert.equal(await createPresentation(directory, { presentation_mode: mode }, false), true);
  const config_path = pathJoin(directory, 'res', 'internal', 'config.json');
  const config = { ...JSON.parse(readFile(config_path, 'utf8')), jslab_version: 'preview-fixture-version' };
  const saved = JSON.stringify(config);
  writeFile(config_path, saved);
  const { env, windows } = jsl.inter;
  const before = new Set(Object.keys(windows.open_windows));
  const web = env.platform === 'web';
  const standalone = mode === 'standalone';
  const nativeOnlineViewer = !web && !standalone && !editing;
  const javascript = '// Presentation preview source';
  let previewScript;
  if(web && !editing) writeFile(pathJoin(directory, 'main.js'), javascript);
  if(nativeOnlineViewer) writeFile(pathJoin(directory, 'empty.js'), '');
  try {
    const context = editing ? await editPresentation(directory) : await openPresentation(directory);
    assert.ok(context, 'Presentation window opened');
    const document = context.document;
    if(editing) {
      await assert.waitFor(() => document.getElementById('total-slides')?.textContent.trim() === '/ 3', 'Editor renders three slides', 12000);
      const embedded = web ? document.getElementById('preview') : context.presentation_editor.webview;
      if(web) {
        await assert.waitFor(() => String(embedded.srcdoc).includes('var standalone_mode = ' + standalone),
          'Editor uses the saved presentation mode');
      } else {
        const target = String(embedded.src);
        assert.equal(standalone ? /^(?:file:|[A-Za-z]:)/.test(target) : /^http:\/\/127\.0\.0\.1:/.test(target), true, target);
        await assert.waitFor(() => embedded.executeJavaScript(
          'typeof presentation !== "undefined" && !presentation._animating'), 'Editor preview finishes rendering');
      }
      document.getElementById('next-slide').click();
      await assert.waitFor(() => Number(document.getElementById('set-slide')?.value) === 2, 'Next slide is selected');
      if(!web) {
        await assert.waitFor(() => embedded.executeJavaScript(
          'typeof presentation !== "undefined" && presentation.current_slide === 1 && !presentation._animating'),
        'Editor preview finishes navigating');
        const editor = context.presentation_editor;
        await assert.waitFor(() => !editor.thumb_render_in_flight && !editor.thumb_render_timer,
          'Editor thumbnail rendering settles before closing', 12000);
      }
    } else if(web) {
      const iframe = document.querySelector('iframe');
      assert.ok(iframe);
      assert.ok(String(iframe.srcdoc).includes('var standalone_mode = ' + standalone));
      await assert.waitFor(() => iframe.contentDocument?.querySelector('.slide-number')?.textContent.trim() === '1 / 3',
        'Browser preview displays the first rendered slide', 10000);
      const resources = /__JSLAB_PRESENTATION_RESOURCE_MAP__ = (\{[^\n]+\});/.exec(iframe.srcdoc);
      assert.ok(resources, 'The rendered presentation includes its workspace resource map');
      previewScript = JSON.parse(resources[1])['main.js'];
      assert.ok(previewScript?.startsWith('blob:'), 'The preview owns a blob URL for the workspace script');
      assert.equal(await (await fetch(previewScript)).text(), javascript);
    } else if(standalone) {
      assert.equal(document.querySelectorAll('slide').length, 3);
      await assert.waitFor(() => document.querySelector('.slide-number')?.textContent.trim() === '1 / 3',
        'Standalone viewer displays the first rendered slide');
    } else {
      const view = document.getElementById('webview');
      assert.ok(/^http:\/\/127\.0\.0\.1:/.test(view.src), view.src);
      await assert.waitFor(async () => {
        try {
          return await view.executeJavaScript('document.querySelector(".slide-number")?.textContent.trim() === "1 / 3"');
        } catch(error) {
          if(!/dom-ready event/.test(error.message)) throw error;
          return false;
        }
      }, 'Native loopback preview displays the first rendered slide', 10000);
      const emptyUrl = new URL('empty.js', view.src);
      for(const method of ['GET', 'HEAD']) {
        const response = await fetch(emptyUrl, { method, signal: AbortSignal.timeout(4000) });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-length'), '0');
        assert.equal(await response.text(), '');
      }
      const range = await fetch(emptyUrl, { headers: { Range: 'bytes=0-1' }, signal: AbortSignal.timeout(4000) });
      assert.equal(range.status, 416);
      assert.equal(range.headers.get('content-range'), 'bytes */0');
    }
    assert.equal(readFile(config_path, 'utf8'), saved);
  } finally {
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.has(id)) await windows.closeWindow(Number(id));
    }
  }
  if(previewScript) await assert.rejects(fetch(previewScript), /fetch/i, 'Closing the preview revokes its script URL');
}

for(const [name, editing, mode] of [
  ['editPresentation starts preview server without updating backend', true, 'online'],
  ['openPresentation starts presentation server without updating backend', false, 'online'],
  ['openPresentation infers standalone mode from presentation config', false, 'standalone'],
  ['editPresentation infers standalone mode from presentation config', true, 'standalone']
]) {
  tests.add(name, exercisePresentationWindow, { tags: ['command-window', 'presentation', 'runtime-presentation'],
    workspace_directory: { args: [editing, mode] }, timeout_ms: 35000 });
}

tests.add('Presentation PDF export reports success only after a successful write', async function(assert, directory) {
  assert.equal(await createPresentation(directory, { slide_width: 480, slide_height: 270 }, false), true);
  const { windows } = jsl.inter;
  const before = Object.keys(windows.open_windows);
  const destination = pathJoin(directory, pathBaseName(directory) + '.pdf');
  assert.equal(existFile(destination), false);
  await presentationToPdf(directory);
  const contents = readFile(destination, 'utf8');
  assert.ok(typeof contents === 'string' && contents.startsWith('%PDF-'), 'Export creates a PDF file');
  assert.equal((contents.match(/\/Type\s*\/Page\b/g) || []).length, 3);
  assert.ok(contents.trimEnd().endsWith('%%EOF'));
  const media = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(contents);
  assert.ok(media, 'PDF declares its slide page size');
  assert.approx(Number(media[1]), 360, 1);
  assert.approx(Number(media[2]), 202.5, 1);
  assert.deepEqual(Object.keys(windows.open_windows), before);
  return destination;
}, { tags: ['command-window', 'presentation', 'runtime-presentation-pdf'], timeout_ms: 50000, workspace_directory: {
  async verify(assert, destination) {
    assert.ok(destination);
    await gui_test_app.main.waitFor(destination => [...document.querySelectorAll('#command-window-messages .data-in')]
      .some(entry => entry.textContent.includes('@presentationToPdf:') && entry.textContent.includes(destination)),
    'Presentation PDF confirmation for the generated file', 5000, destination);
  }
} });

/**
 * Checks that a failure reported by a real window's title operation retires it.
 * @param {Object} assert Workspace assertions.
 * @param {Function} observeTitle Observes delivery of the title operation result.
 * @param {string} directory Isolated project root.
 * @param {boolean} editing Whether to open the editor.
 */
async function exercisePresentationTitleFailure(assert, observeTitle, directory, editing) {
  assert.equal(await createPresentation(directory, { presentation_mode: 'standalone' }, false), true);
  const { windows } = jsl.inter;
  const before = new Set(Object.keys(windows.open_windows));
  let title, titled_window;
  observeTitle(windows, (result, id, requested_title) => {
    if(before.has(String(id)) || !requested_title.includes(pathBaseName(directory))) return result;
    titled_window = id;
    title = requested_title;
    throw Error('Presentation title delivery failed');
  });
  const opening = editing ? editPresentation(directory) : openPresentation(directory);
  const rejected = assert.rejects(opening, /Presentation title delivery failed/);
  void rejected.catch(() => {});
  try {
    await rejected;
    assert.ok(title.includes(pathBaseName(directory)), title);
    await assert.waitFor(() => !windows.open_windows[titled_window], 'Failed title delivery closes the window');
  } finally {
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.has(id)) await windows.closeWindow(Number(id));
    }
    await Promise.allSettled([rejected]);
  }
}

for(const editing of [false, true]) {
  const name = 'Presentation ' + (editing ? 'editor' : 'preview') + ' closes when setting the startup title fails';
  tests.add(name, async function(assert, fixtures) {
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name,
      fun: exercisePresentationTitleFailure,
      timeout_ms: 15000,
      workspace_directory: { args: [editing] },
      workspace_fixture: fixtures['presentation-title']
    }, assert);
  }, { tags: ['gui', 'presentation', 'runtime-presentation-title'], timeout_ms: 20000,
    gui_overrides: ['presentation-title'] });
}

tests.add('Standalone presentation startup closes its window when initialization times out', async function(assert, directory) {
  assert.equal(await createPresentation(directory, { presentation_mode: 'standalone' }, false), true);
  writeFile(pathJoin(directory, 'index.html'), '<!doctype html><title>Preview without a viewer</title>');
  const { lang, windows } = jsl.inter;
  const before = new Set(Object.keys(windows.open_windows));
  const opening = openPresentation(directory);
  const rejected = assert.rejects(opening, new RegExp(lang.string(787).replace(/\.$/, '')));
  try {
    const id = await assert.waitFor(() => Object.keys(windows.open_windows).find(id => !before.has(id)),
      'Incomplete standalone page opens in a real window');
    await rejected;
    await assert.waitFor(() => !windows.open_windows[id], 'Timeout releases the standalone window');
  } finally {
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.has(id)) await windows.closeWindow(Number(id));
    }
    await Promise.allSettled([rejected]);
  }
}, { tags: ['command-window', 'presentation', 'runtime-presentation-project'], workspace_directory: {},
  gui_requires: ['native-presentation-standalone-window'], timeout_ms: 35000 });

/**
 * Exercises failure or retirement after the real renderer has printed.
 * @param {Object} assert Workspace assertions.
 * @param {Function} observePrint Controls delivery of the PDF result.
 * @param {string} directory Isolated project root.
 * @param {boolean} closed Whether the result belongs to a closed preview.
 */
async function exercisePresentationPrintDelivery(assert, observePrint, directory, closed) {
  assert.equal(await createPresentation(directory, { slide_width: 480, slide_height: 270,
    presentation_mode: 'standalone' }, false), true);
  const { windows } = jsl.inter;
  const before = Object.keys(windows.open_windows);
  let release, received = false, finished = false, delivered = false;
  const delivery = new jsl._Promise(resolve => { release = resolve; });
  const exporting = presentationToPdf(directory, false);
  void exporting.then(() => { finished = true; }, () => { finished = true; });
  try {
    const id = await assert.waitFor(() => Object.keys(windows.open_windows).find(id => !before.includes(id)),
      'PDF export opens its preview window');
    const preview = windows.getWindow(Number(id));
    observePrint(preview, async bytes => {
      assert.deepEqual(Array.from(bytes.slice(0, 5)), [37, 80, 68, 70, 45]);
      received = true;
      if(!closed) throw Error('Presentation print delivery failed');
      await delivery;
      delivered = true;
      return bytes;
    });
    await assert.waitFor(() => received || finished, 'Real printer returns its PDF bytes', 12000);
    assert.equal(received, true);
    if(closed) {
      assert.equal(finished, false);
      await preview.close();
      await assert.waitFor(() => finished, 'Export settles before the retired result is released');
      release();
      await assert.waitFor(() => delivered, 'The real PDF bytes reach the retired operation');
      await exporting;
    } else {
      await assert.rejects(exporting, /Presentation print delivery failed/);
    }
    await assert.waitFor(() => Object.keys(windows.open_windows).every(id => before.includes(id)),
      'Failed or retired export releases its preview');
    assert.equal(existFile(pathJoin(directory, pathBaseName(directory) + '.pdf')), false);
  } finally {
    release();
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.includes(id)) await windows.closeWindow(Number(id));
    }
    await exporting.catch(() => {});
  }
}

for(const [name, closed] of [
  ['Presentation PDF export closes its preview after a print failure', false],
  ['Presentation PDF export discards a print result when its preview closes', true]
]) {
  tests.add(name, async function(assert, fixtures) {
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name,
      fun: exercisePresentationPrintDelivery,
      timeout_ms: 30000,
      workspace_directory: { args: [closed] },
      workspace_fixture: fixtures['presentation-print']
    }, assert);
  }, { tags: ['gui', 'presentation', 'runtime-presentation-pdf'], timeout_ms: 50000,
    gui_overrides: ['presentation-print'] });
}

tests.add('Workspace cleanup closes a presentation preview that finishes opening late', async function(assert, directory) {
  assert.equal(await createPresentation(directory, { slide_width: 480, slide_height: 270, presentation_mode: 'standalone' }, false), true);
  const { execution, windows } = jsl.inter;
  const before = Object.keys(windows.open_windows);
  const export_pdf = presentationToPdf(directory, false);
  try {
    await assert.waitFor(() => Object.keys(windows.open_windows).length > before.length,
      'PDF export allocates its real preview window');
    execution.clearWorkspaceResources();
    await export_pdf;
    await assert.waitFor(() => Object.keys(windows.open_windows).every(id => before.includes(id)),
      'Cancelled PDF export releases its preview window');
    assert.equal(existFile(pathJoin(directory, pathBaseName(directory) + '.pdf')), false);
  } finally {
    await export_pdf;
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.includes(id)) await windows.closeWindow(Number(id));
    }
  }
}, { tags: ['command-window', 'presentation', 'runtime-presentation-pdf'], workspace_directory: {}, timeout_ms: 30000 });

tests.add('Workspace clear stops PDF export while its real preview waits for video', async function(assert, directory, source) {
  assert.equal(await createPresentation(directory, { slide_width: 480, slide_height: 270, presentation_mode: 'standalone' }, false), true);
  writeFile(pathJoin(directory, 'main.js'), source);
  const { presentation, windows } = jsl.inter;
  const before = new Set(Object.keys(windows.open_windows));
  const destination = pathJoin(directory, pathBaseName(directory) + '.pdf');
  let finished = false;
  const exporting = presentationToPdf(directory, false);
  void jsl._Promise.resolve(exporting).then(() => { finished = true; }, () => { finished = true; });
  try {
    const id = await assert.waitFor(() => Object.keys(windows.open_windows).find(id => !before.has(id)),
      'PDF export opens its live preview');
    const preview = getWindow(id);
    await preview.ready;
    if(presentation._host.embedded_preview) {
      await windows._waitForWindowCondition(preview.wid, () => !!preview.context.document.querySelector('iframe'));
    }
    const view = presentation._host.embedded_preview ?
      await presentation._host.getCaptureContext(preview.context, preview.wid) : preview.context;
    await assert.waitFor(() => view.guiPresentationVideo?.waitingLoad === 2, 'the export waits for a real Chromium video');
    assert.equal(finished, false);
    jsl.clear();
    await exporting;
    assert.equal(getWindow(id), false);
    assert.equal(existFile(destination), false);
  } finally {
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.has(id)) await windows.closeWindow(Number(id));
    }
    await jsl._Promise.allSettled([exporting]);
  }
}, { tags: ['command-window', 'presentation', 'runtime-presentation-pdf'],
  workspace_directory: { args: [presentationVideoSource] }, timeout_ms: 35000 });

/**
 * Exercises capture failure and renderer closure with a real Plotly image export.
 * @param {Object} assert Workspace assertions.
 * @param {Function} observeImage Observes delivery of the generated PNG.
 * @param {string} directory Isolated project root.
 */
async function exercisePresentationPlotCapture(assert, observeImage, directory) {
  assert.equal(await createPresentation(directory, {
    presentation_mode: 'standalone', slide_width: 480, slide_height: 270
  }, false), true);
  const { env, presentation, windows } = jsl.inter;
  const before = new Set(Object.keys(windows.open_windows));
  const plotly_file = 'lib/plotly-3.3.0/plotly-3.3.0.min.js';
  if(env.platform !== 'web') copyFile(pathJoin(jsl.app_path, plotly_file), pathJoin(directory, 'plotly.js'));
  let release;
  const delivery = new jsl._Promise(resolve => { release = resolve; });
  try {
    const context = await openPresentation(directory);
    const preview = context.getWindow();
    const signal = preview._closedSignal();
    const view = presentation._host.embedded_preview ?
      await presentation._host.getCaptureContext(context, preview.wid) : context;
    const document = view.document;
    const script = document.createElement('script');
    script.src = env.platform === 'web' ? new URL('/' + plotly_file, globalThis.location.href).href :
      new URL('plotly.js', document.baseURI).href;
    await new jsl._Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = () => reject(Error('Could not load the bundled Plotly script'));
      document.head.appendChild(script);
    });
    const slide = view.presentation.slides[view.presentation.current_slide];
    const plot = document.createElement('div');
    plot.setAttribute('data-gui-plot', 'capture');
    plot.style.width = '240px';
    plot.style.height = '160px';
    slide.appendChild(plot);
    const options = { width: 240, height: 160 };
    await view.Plotly.newPlot(plot, [{ x: [0, 1, 2], y: [1, 3, 2], type: 'scatter' }], options);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('data-gui-canvas', 'capture');
    const image = new view.Image();
    image.src = await view.Plotly.toImage(plot, { ...options, format: 'png' });
    await image.decode();
    canvas.width = options.width;
    canvas.height = options.height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    plot.appendChild(canvas);
    assert.ok(plot.matches('.js-plotly-plot'));
    assert.ok(plot.clientWidth > 0 && plot.clientHeight > 0, 'The current slide lays out its Plotly graph');
    const rendered = await view.Plotly.toImage(plot, {
      format: 'png', width: plot.clientWidth * view.devicePixelRatio, height: plot.clientHeight * view.devicePixelRatio
    });
    assert.ok(rendered.startsWith('data:image/png;base64,'));

    let received = 0, settled = false, delivered = false;
    const observed = observeImage(view, async png => {
      assert.ok(png.startsWith('data:image/png;base64,'));
      received += 1;
      if(received === 1) throw Error('Presentation image delivery failed');
      await delivery;
      delivered = true;
      return png;
    });
    assert.equal(slide.querySelector('.js-plotly-plot')?.getAttribute('data-gui-plot'), 'capture');
    assert.equal(plot.querySelector('canvas[data-gui-canvas]')?.getAttribute('data-gui-canvas'), 'capture');
    assert.equal(plot.closest('notes'), null);
    assert.equal(signal.aborted, false);
    const capture = () => presentation._replaceCanvases(observed, slide, () => !signal.aborted, signal);
    await capture();
    assert.equal(received, 1);
    assert.ok(slide.querySelector('[data-gui-plot] canvas[data-gui-canvas]'));

    const capturing = capture().then(() => { settled = true; });
    await assert.waitFor(() => received === 2, 'Plotly completes the second real PNG export');
    assert.equal(settled, false);
    assert.ok(slide.querySelector('[data-gui-plot] canvas[data-gui-canvas]'));
    await preview.close();
    await assert.waitFor(() => settled, 'Capture retires when the real preview closes');
    await capturing;
    release();
    await assert.waitFor(() => delivered, 'The late PNG reaches the retired operation');
  } finally {
    release();
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.has(id)) await windows.closeWindow(Number(id));
    }
  }
}

tests.add('Presentation capture keeps a plot in place when conversion fails or the window closes', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'Presentation capture keeps a plot in place when conversion fails or the window closes',
    fun: exercisePresentationPlotCapture,
    timeout_ms: 30000,
    workspace_directory: {},
    workspace_fixture: fixtures['presentation-image']
  }, assert);
}, { tags: ['gui', 'presentation', 'runtime-presentation-canvas'], timeout_ms: 45000,
  gui_overrides: ['presentation-image'] });

/**
 * Checks loading and frame capture against actual video in a managed viewer.
 * @param {Object} assert Workspace assertions.
 * @param {string} directory Presentation project path.
 * @param {string} source Script that produces the test media.
 * @param {boolean} closing Whether to cancel by closing the renderer.
 */
async function exercisePresentationVideo(assert, directory, source, closing) {
  assert.equal(await createPresentation(directory, { slide_width: 480, slide_height: 270,
    presentation_mode: 'standalone' }, false), true);
  writeFile(pathJoin(directory, 'main.js'), source);
  const { presentation, windows } = jsl.inter;
  const before = Object.keys(windows.open_windows);
  const controller = new AbortController();
  let preview, media;
  try {
    const context = await openPresentation(directory);
    preview = context.getWindow();
    const lifetime = preview._closedSignal();
    const signal = AbortSignal.any([controller.signal, lifetime]);
    const view = presentation._host.embedded_preview ?
      await presentation._host.getCaptureContext(context, preview.wid) : context;
    media = await assert.waitFor(() => view.guiPresentationVideo, 'Viewer creates real media elements');
    const capture = (video, timeout = 10000) => presentation._waitForVideo(video, timeout, () => !signal.aborted, signal);
    if(closing) {
      let settled = false;
      const loading = capture(media.waiting).then(() => { settled = true; });
      await assert.waitFor(() => media.waitingLoad === 2, 'Video has pending load listeners');
      assert.equal(settled, false);
      await preview.close();
      await assert.waitFor(() => settled, 'Capture settles when the actual renderer closes');
      await loading;
      assert.ok(lifetime.aborted);
      assert.equal(Object.hasOwn(windows.open_windows, preview.wid), false);
      return;
    }

    await capture(media.missing);
    assert.equal(media.missing.preload, 'auto');
    assert.ok(media.missing.error, 'Chromium reports invalid media');
    assert.equal(media.missingLoad, 0);

    media.startFrames();
    await assert.waitFor(() => media.video.readyState >= media.video.HAVE_CURRENT_DATA, 'Canvas stream supplies decoded video');
    media.video.controls = true;
    await capture(media.video, 5000);
    assert.equal(media.video.controls, false);
    assert.equal(media.video.paused, true);
    assert.equal(media.pendingFrames, 0);

    media.holdFrameCallbacks();
    const next_frame = capture(media.video);
    await assert.waitFor(() => media.pendingFrames === 1, 'Capture has registered a frame callback');
    const waiting = capture(media.waiting);
    assert.equal(media.waitingLoad, 2);
    controller.abort();
    await jsl._Promise.all([next_frame, waiting]);
    assert.equal(media.pendingFrames, 0);
    assert.equal(media.waitingLoad, 0);
  } finally {
    controller.abort();
    if(media && !preview?._closedSignal().aborted) media.dispose();
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.includes(id)) await windows.closeWindow(Number(id));
    }
  }
}

for(const [name, closing] of [
  ['Presentation video capture releases listeners and pending frame requests', false],
  ['Presentation video capture settles when a closed renderer rejects callback removal', true]
]) {
  tests.add(name, exercisePresentationVideo, { tags: ['command-window', 'presentation', 'runtime-presentation-video'],
    workspace_directory: { args: [presentationVideoSource, closing] }, timeout_ms: 30000 });
}

exports.MODULE_TESTS = tests;
