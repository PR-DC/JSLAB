/**
 * @file JSLAB shared WebAssembly initialization tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for jslab wasm loader test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_JSLAB_WASM_LOADER_TEST_HELPER {

  /**
   * Creates an isolated loader with the same lifetime as one sandbox.
   * @param {Object} [context={}] Sandbox globals available to the loader.
   * @returns {Object} Loader exports.
   */
  static createLoader(context = {}) {
    context.exports = {};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'jslab-wasm-loader.js'), 'utf8'), context);
    return context.exports;
  }
}


const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('WASM initialization waits for both backends and shares concurrent requests', async function(assert) {
  var loader = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_WASM_LOADER_TEST_HELPER.createLoader();
  var resolve_native;
  var native = { name: 'numerical' };
  var alpha = { name: 'geometry' };
  var calls = 0;
  assert.throws(function() {
    loader.getWasmModules();
  }, /Initialize WebAssembly/);
  var pending = loader.initializeWasm(function() {
    calls++;
    return new Promise(function(resolve) {
      resolve_native = resolve;
    });
  }, function() {
    calls++;
    return Promise.resolve(alpha);
  });
  var second = loader.initializeWasm(function() {
    throw new Error('Duplicate initialization');
  }, function() {});
  assert.equal(pending, second);
  await Promise.resolve();
  assert.equal(calls, 2);
  assert.throws(function() {
    loader.getWasmModules();
  }, /Initialize WebAssembly/);
  resolve_native(native);
  var initialized = await pending;
  assert.equal(initialized.native, native);
  assert.equal(initialized.alpha, alpha);
  assert.equal(loader.getWasmModules(), initialized);
}, { tags: ['unit', 'wasm'] });

tests.add('WASM initialization reports missing bundles and permits retry after failure', async function(assert) {
  var loader = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_WASM_LOADER_TEST_HELPER.createLoader();
  var failure;
  try {
    await loader.initializeWasm(null, null);
  } catch(err) {
    failure = err;
  }
  assert.ok(/bundles are missing/.test(failure.message));
  failure = null;
  try {
    await loader.initializeWasm(function() {
      throw new Error('Compilation failed');
    }, function() {
      return {};
    });
  } catch(err) {
    failure = err;
  }
  assert.equal(failure.message, 'Compilation failed');
  assert.throws(function() {
    loader.getWasmModules();
  }, /Initialize WebAssembly/);
  var initialized = await loader.initializeWasm(function() {
    return {};
  }, function() {
    return {};
  });
  assert.equal(loader.getWasmModules(), initialized);
}, { tags: ['unit', 'wasm'] });

tests.add('configured WASM factories initialize each backend only before matching code runs', async function(assert) {
  var loader = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_WASM_LOADER_TEST_HELPER.createLoader();
  var native_calls = 0;
  var alpha_calls = 0;
  loader.configureWasm(function() {
    native_calls++;
    return { name: 'native' };
  }, function() {
    alpha_calls++;
    return { name: 'alpha' };
  });
  assert.equal(native_calls, 0);
  assert.equal(alpha_calls, 0);
  assert.throws(function() {
    loader.getWasmModule('native');
  }, /Prepare the native/);
  await loader.prepareWasmForCode('roots([1, 2]);');
  assert.equal(loader.getWasmModule('native').name, 'native');
  assert.equal(native_calls, 1);
  assert.equal(alpha_calls, 0);
  await loader.prepareWasmForCode('boundary3D(points);');
  assert.equal(loader.getWasmModule('alpha').name, 'alpha');
  assert.equal(alpha_calls, 1);
  assert.throws(function() {
    loader.getWasmModule('other');
  }, /Unknown WebAssembly/);
}, { tags: ['unit', 'wasm', 'lazy'] });

tests.add('a deferred WASM load completes after the workspace retires its callbacks', async function(assert) {
  const context = { Promise };
  const loader = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_WASM_LOADER_TEST_HELPER.createLoader(context);
  let generation = 0;

  /**
   * Mimics the sandbox Promise guard when a workspace generation ends.
   */
  class WorkspacePromise extends Promise {

    /**
     * Runs continuations only while the workspace that registered them is active.
     * @param {Function} fulfilled Fulfillment callback.
     * @param {Function} rejected Rejection callback.
     * @returns {Promise} Guarded continuation.
     */
    then(fulfilled, rejected) {
      const owner = generation;
      const guard = callback => value => owner === generation ? callback?.(value) : new Promise(() => {});
      return super.then(guard(fulfilled), guard(rejected));
    }
  }

  context.Promise = WorkspacePromise;
  let start, finish;
  const started = new Promise(resolve => { start = resolve; });
  const compilation = new Promise(resolve => { finish = resolve; });
  const backend = { name: 'native' };
  loader.configureWasm(() => { start(); return compilation; }, () => ({}));
  const pending = loader.prepareWasmModule('native');
  await started;
  generation++;
  finish(backend);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(loader.getWasmModule('native'), backend);
  assert.equal(await pending, backend);
  assert.equal(await loader.prepareWasmModule('native'), backend);
}, { tags: ['unit', 'wasm', 'lazy'] });

tests.add('standalone control commands prepare native WASM on first use', async function(assert) {
  for(const command of ['lsim', 'step', 'lsimplot', 'stepplot', 'c2d', 'ss2tf', 'tfest', 'series',
    'parallelConnect', 'feedback', 'freqresp', 'bode', 'bodeplot', 'nyquist', 'nyquistplot', 'pole', 'zero',
    'dcgain', 'isstable', 'pzmap', 'pzplot', 'initial', 'impulse', 'ctrb', 'obsv', 'isctrb', 'isobsv',
    'margin', 'rlocus', 'rlocusplot', 'place', 'lqr']) {
    const loader = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_WASM_LOADER_TEST_HELPER.createLoader();
    const native = {};
    loader.configureWasm(() => native, () => {
      throw new Error('Control command requested geometry WASM');
    });
    await loader.prepareWasmForCode(command + '(model)');
    assert.equal(loader.getWasmModule('native'), native);
  }
}, { tags: ['unit', 'wasm', 'control'] });

exports.MODULE_TESTS = tests;
