/**
 * @file JSLAB shared WebAssembly initialization tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('node:fs');
const path = require('node:path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();

/**
 * Loads the production loader with the constructor used before workspace overrides.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario using the isolated loader and real factories.
 * @param {string} directory Disposable workspace directory.
 * @param {string} source Production loader source.
 * @returns {Promise<void>} Scenario completion.
 */
async function withCompiledWasm(assert, run, directory, source) {
  const filename = pathJoin(directory, 'wasm-loader.cjs');
  const wrapper = 'module.exports = (function(Promise) {\nconst exports = {};\n' + source +
    '\nreturn exports;\n})(jsl._Promise);';
  assert.ok(writeFile(filename, wrapper) !== false);
  const prepare = jsl.inter.env._prepareSource;
  if(prepare) await prepare('roots([1, 2]); boundary3D([]);');
  const nativeFactory = globalThis.PRDC_JSLAB_NATIVE_MODULE_FACTORY ||
    require(pathJoin(jsl.app_path, 'build', 'wasm', 'native', 'native_module.js'));
  const alphaFactory = globalThis.PRDC_JSLAB_ALPHA_SHAPE_3D_FACTORY ||
    require(pathJoin(jsl.app_path, 'build', 'wasm', 'native', 'alpha_shape_3d.js'));
  const load = () => {
    unrequire(filename);
    return require(filename);
  };
  try {
    await run(assert, load, nativeFactory, alphaFactory);
  } finally {
    unrequire(filename);
  }
}

/** Runs a loader scenario through Command Window with the generated WASM modules. */
function addWasmLoaderTest(name, fun) {
  tests.add(name, assert => PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name, fun,
    workspace_fixture: { run: withCompiledWasm },
    workspace_directory: { args: () => [fs.readFileSync(path.resolve(__dirname, '../jslab-wasm-loader.js'), 'utf8')] },
    timeout_ms: 30000
  }, assert), { tags: ['gui', 'wasm'], timeout_ms: 45000 });
}

addWasmLoaderTest('WASM initialization waits for both backends and shares concurrent requests', async function(assert, load, nativeFactory, alphaFactory) {
  const loader = load();
  const native = await nativeFactory();
  const alpha = await alphaFactory();
  let release;
  const gate = new jsl._Promise(resolve => { release = resolve; });
  let calls = 0;
  assert.throws(() => loader.getWasmModules(), /Initialize WebAssembly/);
  const pending = loader.initializeWasm(async () => {
    calls++;
    await gate;
    return native;
  }, () => {
    calls++;
    return alpha;
  });
  try {
    const second = loader.initializeWasm(nativeFactory, alphaFactory);
    assert.equal(pending, second);
    await assert.waitFor(() => calls === 2, 'both real module factories to be requested');
    assert.throws(() => loader.getWasmModules(), /Initialize WebAssembly/);
  } finally {
    release();
  }
  const initialized = await pending;
  assert.equal(initialized.native, native);
  assert.equal(initialized.alpha, alpha);
  assert.equal(loader.getWasmModules(), initialized);
});

addWasmLoaderTest('WASM initialization reports missing bundles and permits retry after failure', async function(assert, load, nativeFactory, alphaFactory) {
  const loader = load();
  await assert.rejects(loader.initializeWasm(null, null), /bundles are missing/);
  await assert.rejects(loader.initializeWasm(
    () => WebAssembly.compile(new Uint8Array([0, 1, 2])), alphaFactory), WebAssembly.CompileError);
  assert.throws(() => loader.getWasmModules(), /Initialize WebAssembly/);
  const initialized = await loader.initializeWasm(nativeFactory, alphaFactory);
  assert.equal(loader.getWasmModules(), initialized);
  assert.equal(typeof initialized.native._nm_roots, 'function');
  assert.equal(typeof initialized.alpha.AlphaShape3D, 'function');
});

addWasmLoaderTest('configured WASM factories initialize each backend only before matching code runs', async function(assert, load, nativeFactory, alphaFactory) {
  const loader = load();
  const calls = [];
  loader.configureWasm(() => {
    calls.push('native');
    return nativeFactory();
  }, () => {
    calls.push('alpha');
    return alphaFactory();
  });
  assert.deepEqual(calls, []);
  assert.throws(() => loader.getWasmModule('native'), /Prepare the native/);
  await loader.prepareWasmForCode('roots([1, 2]);');
  assert.ok(loader.getWasmModule('native').HEAPF64);
  assert.deepEqual(calls, ['native']);
  await loader.prepareWasmForCode('boundary3D(points);');
  assert.equal(typeof loader.getWasmModule('alpha').AlphaShape3D, 'function');
  assert.deepEqual(calls, ['native', 'alpha']);
  assert.throws(() => loader.getWasmModule('other'), /Unknown WebAssembly/);
});

addWasmLoaderTest('a deferred WASM load completes after the workspace retires its callbacks', async function(assert, load, nativeFactory, alphaFactory) {
  const loader = load();
  let start, release;
  const started = new jsl._Promise(resolve => { start = resolve; });
  const gate = new jsl._Promise(resolve => { release = resolve; });
  loader.configureWasm(async () => {
    start();
    await gate;
    return nativeFactory();
  }, alphaFactory);

  const previous_signal = jsl.inter.execution.signal();
  let ran = false;
  const callback = jsl.inter.execution.wrap(() => { ran = true; });
  const pending = loader.prepareWasmModule('native');
  void pending.then(callback);
  try {
    await started;
    void clear;
    assert.equal(previous_signal.aborted, true);
  } finally {
    release();
  }
  const backend = await pending;
  assert.ok(backend.HEAPF64);
  assert.equal(ran, false);
  assert.equal(loader.getWasmModule('native'), backend);
  assert.equal(await loader.prepareWasmModule('native'), backend);
});

addWasmLoaderTest('standalone control commands prepare native WASM on first use', async function(assert, load, nativeFactory, alphaFactory) {
  const native = await nativeFactory();
  let alpha_used = false;
  for(const command of ['lsim', 'step', 'lsimplot', 'stepplot', 'c2d', 'ss2tf', 'tfest', 'series',
    'parallelConnect', 'feedback', 'freqresp', 'bode', 'bodeplot', 'nyquist', 'nyquistplot', 'pole', 'zero',
    'dcgain', 'isstable', 'pzmap', 'pzplot', 'initial', 'impulse', 'ctrb', 'obsv', 'isctrb', 'isobsv',
    'margin', 'rlocus', 'rlocusplot', 'place', 'lqr']) {
    const loader = load();
    loader.configureWasm(() => native, () => {
      alpha_used = true;
      return alphaFactory();
    });
    await loader.prepareWasmForCode(command + '(model)');
    assert.equal(loader.getWasmModule('native'), native);
  }
  assert.equal(alpha_used, false);
});

exports.MODULE_TESTS = tests;
