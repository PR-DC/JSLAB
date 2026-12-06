/**
 * @file JSLAB compile submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');

var tests = new PRDC_JSLAB_TESTS();

tests.add('The workspace compiler validates source paths and preserves existing native outputs', function(assert, directory) {
  const original = jsl.current_path;
  const lang = jsl.inter.lang;
  try {
    cd(directory);
    mkdir('sources');
    writeFile('sources/readme.txt', 'This is not a compiler input.');
    assert.throws(() => compileWasm('sources/readme.txt'), '@compileWasm: ' + lang.string(258));
    assert.throws(() => compileWasm('sources'), '@compileWasm: ' + lang.string(259));
    assert.throws(() => compileWasm('missing-source'), /@pathResolve: .*missing-source/);

    if(jsl.inter.env.getCapabilities?.()?.child_process === false) {
      assert.throws(() => compileNapi('sources'), /Child process execution is not available in web mode/);
      return;
    }
    mkdir('addon');
    mkdir('addon/build');
    mkdir('addon/build/Release');
    const artifact = 'addon/build/Release/retained.node';
    writeFile(artifact, 'keep this artifact');
    assert.throws(() => compileNapi('addon'), '@compileNapi: ' + lang.string(123));
    for(const [manifest, message] of [['not JSON', 120], ['null', 120], ['{"targets":[{}]}', 120], ['{"targets":[]}', 122]]) {
      writeFile('addon/binding.gyp', manifest);
      assert.throws(() => compileNapi('addon'), '@compileNapi: ' + lang.string(message));
      assert.equal(readFile(artifact, 'utf8'), 'keep this artifact');
    }
  } finally {
    cd(original);
  }
}, { tags: ['command-window', 'compile-workspace'], workspace_directory: {} });

tests.add('compileWasm builds a real C project and returns valid WebAssembly', async function(assert, directory) {
  const { env } = jsl.inter;
  if(env.getCapabilities?.()?.child_process === false) assert.skip('Web does not run the external Emscripten compiler');
  const probe = env.spawnEmscripten(['--version'], { cwd: directory, timeout: 10000 });
  if(probe.error?.code === 'ENOENT') assert.skip('The Emscripten compiler is unavailable through EMSDK or the application PATH');
  assert.equal(probe.status, 0, String(probe.error || probe.stderr));
  const original = jsl.current_path;
  try {
    cd(directory);
    mkdir('project');
    writeFile('project/main.c', '#include <emscripten/emscripten.h>\nEMSCRIPTEN_KEEPALIVE int answer(void) { return 42; }\nint main(void) { return 0; }\n');
    const [success, output] = compileWasm('project');
    assert.equal(success, true);
    assert.equal(output, pathJoin(directory, 'project', 'main.c.wasm'));
    const module = await WebAssembly.compile(readFile(output));
    assert.ok(WebAssembly.Module.exports(module).some(entry => entry.kind === 'function'));
  } finally {
    cd(original);
  }
}, { tags: ['command-window', 'compile-workspace'], workspace_directory: {}, timeout_ms: 90000 });

tests.add('compileWasm locates the Rust crate above a nested source and builds it with wasm-pack', async function(assert, directory) {
  const { env } = jsl.inter;
  if(env.getCapabilities?.()?.child_process === false) assert.skip('Web does not run the external Rust compiler');
  const probe = env.spawnSync('wasm-pack', ['--version'], { cwd: directory, timeout: 10000 });
  if(probe.error?.code === 'ENOENT') assert.skip('wasm-pack is not on the Electron application PATH');
  assert.equal(probe.status, 0, String(probe.error || probe.stderr));
  mkdir(pathJoin(directory, 'src'));
  mkdir(pathJoin(directory, '.cargo'));
  writeFile(pathJoin(directory, '.cargo', 'config.toml'), '[net]\noffline = true\n');
  writeFile(pathJoin(directory, 'Cargo.toml'), '[package]\nname = "jslab_gui_compile"\nversion = "0.1.0"\nedition = "2021"\n' +
    '[lib]\ncrate-type = ["cdylib"]\n[dependencies]\nwasm-bindgen = "=0.2.129"\n' +
    '[package.metadata.wasm-pack.profile.release]\nwasm-opt = false\n');
  const source = pathJoin(directory, 'src', 'lib.rs');
  writeFile(source, 'use wasm_bindgen::prelude::*;\n#[wasm_bindgen]\npub fn answer() -> i32 { 42 }\n');

  const dependencies = env.spawnSync('cargo', ['metadata', '--offline', '--format-version', '1'], { cwd: directory, timeout: 10000 });
  if(dependencies.error?.code === 'ENOENT' || /no matching package named|failed to download/i.test(String(dependencies.stderr))) {
    assert.skip('The Rust compiler or its cached fixture dependencies are unavailable');
  }
  assert.equal(dependencies.status, 0, String(dependencies.error || dependencies.stderr));
  const [success, output] = compileWasm(source);
  assert.equal(success, true);
  assert.equal(output, pathJoin(directory, 'pkg', 'jslab_gui_compile_bg.wasm'));
  const module = await WebAssembly.compile(readFile(output));
  assert.ok(WebAssembly.Module.exports(module).some(entry => entry.name === 'answer' && entry.kind === 'function'));
}, { tags: ['command-window', 'compile-workspace'], workspace_directory: {}, timeout_ms: 120000 });

tests.add('compileNapi builds an isolated addon and loads its exported function', function(assert, directory) {
  const { env } = jsl.inter;
  if(env.getCapabilities?.()?.child_process === false) assert.skip('Web does not load native Node addons');
  if(process.platform !== 'win32') assert.skip('This fixture uses Windows C++ Build Tools');
  const programFiles = process.env['ProgramFiles(x86)'];
  const finder = programFiles && pathJoin(programFiles, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if(!finder || !existFile(finder)) assert.skip('Visual Studio C++ Build Tools are unavailable');
  const tools = env.spawnSync(finder, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
    '-property', 'installationPath'], { cwd: directory, timeout: 10000 });
  if(tools.status !== 0 || !String(tools.stdout).trim()) assert.skip('Visual Studio C++ Build Tools are unavailable');
  const headers = process.env.JSLAB_GUI_NAPI_HEADERS ||
    (process.env.LOCALAPPDATA && pathJoin(process.env.LOCALAPPDATA, 'node-gyp', 'Cache', process.versions.node));
  if(!headers || !existFile(pathJoin(headers, 'include', 'node', 'node_api.h'))) {
    assert.skip('No cached headers for this Electron Node version or configured JSLAB_GUI_NAPI_HEADERS');
  }
  const nodeImportLibrary = [pathJoin(headers, 'Release', 'node.lib'), pathJoin(headers, process.arch, 'node.lib')].find(existFile);
  if(!nodeImportLibrary) assert.skip('The installed Node headers have no import library for this CPU architecture');
  const compilerHeaders = pathJoin(directory, 'headers');
  mkdir(compilerHeaders);
  mkdir(pathJoin(compilerHeaders, 'Release'));
  assert.ok(copyDir(pathJoin(headers, 'include'), pathJoin(compilerHeaders, 'include')) !== false);
  assert.ok(copyFile(nodeImportLibrary, pathJoin(compilerHeaders, 'Release', 'node.lib')) !== false);

  const project = pathJoin(directory, 'addon');
  mkdir(project);
  writeFile(pathJoin(project, 'package.json'), JSON.stringify({ name: 'jslab-gui-native-compile', version: '1.0.0', private: true }));
  writeFile(pathJoin(project, 'binding.gyp'), JSON.stringify({ targets: [{ target_name: 'answer', sources: ['answer.c'] }] }));
  writeFile(pathJoin(project, 'answer.c'), '#include <node_api.h>\n' +
    'static napi_value answer(napi_env env, napi_callback_info info) {\n' +
    '  napi_value value;\n  napi_create_int32(env, 42, &value);\n  return value;\n}\n' +
    'NAPI_MODULE_INIT() {\n  napi_value fn;\n' +
    '  napi_create_function(env, "answer", NAPI_AUTO_LENGTH, answer, NULL, &fn);\n' +
    '  napi_set_named_property(env, exports, "answer", fn);\n  return exports;\n}\n');
  const settings = {
    npm_config_cache: pathJoin(directory, 'npm-cache'),
    npm_config_nodedir: compilerHeaders,
    npm_config_offline: 'true',
    npm_config_ignore_scripts: 'true'
  };
  const saved = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  const original = jsl.current_path;
  try {
    cd(directory);
    Object.assign(process.env, settings);
    const [success, targets] = compileNapi('addon');
    assert.equal(success, true);
    assert.equal(targets.length, 1);
    assert.ok(existFile(targets[0]));
    const loaded = env.spawnSync(process.execPath, ['-e', 'process.stdout.write(String(require(process.argv[1]).answer()))', targets[0]],
      { cwd: project, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, timeout: 10000 });
    assert.equal(loaded.status, 0, String(loaded.error || loaded.stderr));
    assert.equal(String(loaded.stdout), '42');
    writeFile(pathJoin(project, 'answer.c'), '#error GUI fixture compiler failure\n');
    assert.throws(() => compileNapi('addon'), '@compileNapi: ' + jsl.inter.lang.string(170));
    assert.equal(existFile(targets[0]), false);
  } finally {
    for(const [key, value] of Object.entries(saved)) {
      if(value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    cd(original);
  }
}, { tags: ['command-window', 'compile-workspace'], workspace_directory: {}, timeout_ms: 120000 });

exports.MODULE_TESTS = tests;
