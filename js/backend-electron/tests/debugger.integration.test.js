/**
 * @file JSLAB real Electron debugger integration tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for debugger integration test fixtures.
 */
class PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER {

  /**
   * Calls the requested host operation.
   * @param {string} name Name.
   * @param {*} [args] Args.
   * @returns {Promise<*>}
   */
  static async call(name, args = {}) {
    const reply = await client.callTool({ name, arguments: args });
    const text = reply.content.find(content => content.type === 'text').text;
    let result;
    try {
      result = JSON.parse(text);
    } catch(error) {
      throw new Error(text);
    }
    return result;
  }

  /**
   * Waits until the supplied condition becomes true.
   * @param {Function} predicate Predicate.
   * @param {Object} message Message.
   * @param {*} [timeout_ms] Timeout ms.
   * @returns {Promise<*>}
   */
  static async until(predicate, message, timeout_ms = 10000) {
    return PRDC_TEST_ASSERT.waitFor(predicate, message, timeout_ms);
  }

  /**
   * Returns the completed evaluation result.
   * @param {string} code Code.
   * @returns {Promise<*>}
   */
  static async evaluated(code) {
    let job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: code });
    if(job.status === 'running') {
      job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(() => PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.completedExecution(job, 0), 'Evaluation did not finish.', 180000);
    }
    if(!job.result?.success) {
      throw new Error(JSON.stringify(job));
    }
    return job.result;
  }

  /**
   * Stops.
   * @param {*} job Job.
   * @returns {Promise<*>}
   */
  static async stop(job) {
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('interrupt_execution');
    return PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(() => PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.completedExecution(job, 0), 'Interrupted execution did not complete.');
  }

  /**
   * Returns a completed execution or a false polling result.
   * @param {Object} job Execution descriptor.
   * @param {number} [wait_ms] Optional server wait duration.
   * @returns {Promise<Object|boolean>} Completed execution when available.
   */
  static async completedExecution(job, wait_ms) {
    const args = { execution_id: job.execution_id };
    if(wait_ms !== undefined) {
      args.wait_ms = wait_ms;
    }
    const result = await this.call('get_execution', args);
    return result.status === 'completed' && result;
  }

}


const fs = require('fs');
const path = require('path');
const { PRDC_TEST_ASSERT, PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;
if(!globalThis.gui_desktop || !globalThis.gui_test_app) return;

let client, folder;
const add = tests.add.bind(tests);
tests.add = (name, fun, options) => add(name, async (assert, fixtures) => {
  ({ client, folder } = fixtures['native-mcp-debugger']);
  try {
    await fun(assert);
  } finally {
    const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
    try {
      const { state } = await helper.call('get_debug_state');
      if(state === 'paused' || state === 'running') {
        await helper.call('interrupt_execution');
        await helper.until(async () => (await helper.call('get_debug_state')).state === 'idle', 'the debugger is idle after cleanup');
      }
    } finally {
      client = folder = undefined;
    }
  }
}, { ...options, tags: ['gui', ...options.tags], gui_overrides: ['native-mcp-debugger'] });


tests.add('exception stops retain locals before unwinding and distinguish user catches', async function(assert) {
  const script = path.join(folder, 'exception pause.jsl');
  fs.writeFileSync(script, 'function failingCalculation() {\n  let preserved_local = 17;\n  return null.missing;\n}\nfailingCalculation();');
  try {
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_exception_pause', { state: 'uncaught' });
    const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: script, wait_ms: 0 });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', 'Error did not pause before unwinding.');
    const local = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'preserved_local' });
    assert.equal(local.value.value, 17);
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_execution', { execution_id: job.execution_id })).status === 'completed', 'Error evaluation did not complete.');
    const caught = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('try { throw new Error("caught sentinel"); } catch(error) { var caught_result = true; } caught_result;');
    assert.equal(caught.value.preview, 'true');
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_exception_pause', { state: 'all' });
    const caught_job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'try { throw new Error("pause caught"); } catch(error) { var caught_again = true; }', wait_ms: 0 });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', 'Caught exception did not pause.');
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_exception_pause', { state: 'none' });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_execution', { execution_id: caught_job.execution_id })).status === 'completed', 'Caught evaluation did not finish.');
  } finally {
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_exception_pause', { state: 'none' });
  }
}, { tags: ['integration', 'debugger'], timeout_ms: 30000,
  expected_command_errors: [/^TypeError: Cannot read properties of null \(reading 'missing'\)\n  at failingCalculation .*exception pause\.jsl:3:/] });

tests.add('error stops distinguish CommonJS catches and expose module locals by default', async function(assert) {
  const module_path = path.join(folder, 'debug exception module.js');
  fs.writeFileSync(module_path, 'exports.caught = function() { try { null.missing; } catch(error) { return true; } };\nexports.fail = function() { let module_local = 31; return null.missing; };');
  try {
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_exception_pause', { state: 'uncaught' });
    const caught_job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'require(' + JSON.stringify(module_path) + ').caught();', wait_ms: 0 });
    const caught = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(() => PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.completedExecution(caught_job, 0), 'Caught module command did not finish.');
    assert.equal(caught.result.value.preview, 'true');
    const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'require(' + JSON.stringify(module_path) + ').fail();', wait_ms: 0 });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', 'Module exception did not pause.');
    const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
    assert.equal(state.frames[0].path, module_path);
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'module_local' })).value.value, 31);
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_exception_pause', { state: 'none' });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_execution', { execution_id: job.execution_id })).status === 'completed', 'Module exception did not finish.');
  } finally {
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_exception_pause', { state: 'none' });
  }
}, { tags: ['integration', 'debugger'], timeout_ms: 30000,
  expected_command_errors: [/^TypeError: Cannot read properties of null \(reading 'missing'\)[\s\S]*debug exception module\.js:2:/] });

tests.add('first-line CommonJS runtime error columns exclude Electron wrapper source', async function(assert) {
  const module_path = path.join(folder, 'first line runtime.js');
  const source = 'module.exports = function firstLineFailure() { return null.missing; };';
  fs.writeFileSync(module_path, source);
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'require(' + JSON.stringify(module_path) + ')();' });
  assert.equal(result.result.success, false);
  assert.equal(result.result.error_details.location.path, module_path);
  assert.equal(result.result.error_details.location.line, 1);
  assert.equal(result.result.error_details.location.column, source.indexOf('missing') + 1);
  const retained = path.join(folder, 'retained edited module.js');
  fs.writeFileSync(retained, source);
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('var retained_module_function = require(' + JSON.stringify(retained) + ');');
  fs.writeFileSync(retained, '// file changed after loading\nmodule.exports = () => 42;');
  const older = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'retained_module_function();' });
  assert.equal(older.result.error_details.location.path, retained);
  assert.equal(older.result.error_details.location.column, source.indexOf('missing') + 1);
}, { tags: ['integration', 'errors'], timeout_ms: 30000,
  expected_command_errors: [/^TypeError: Cannot read properties of null \(reading 'missing'\)[\s\S]*first line runtime\.js:1:/, /^TypeError: Cannot read properties of null \(reading 'missing'\)[\s\S]*retained edited module\.js:1:/] });

tests.add('native live editing preserves paused locals and reports engine restrictions', async function(assert) {
  const script = path.join(folder, 'live edit source.jsl');
  const original = 'function liveEdited(value) { return value + 1; }';
  const edited = 'function liveEdited(value) { return value + 20; }';
  fs.writeFileSync(script, original);
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: script });
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'function holdEdit() { let preserved = 42; debugger; return liveEdited(preserved); } holdEdit();', wait_ms: 0 });
  try {
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', 'Live edit test did not pause.');
    const invalid = await client.callTool({ name: 'update_debug_script', arguments: { path: script, code: 'function invalid(' } });
    assert.equal(invalid.isError, true);
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'preserved' })).value.value, 42);
    const readSourceCounts = async () => {
      const expression = 'globalThis.__jsl_internal__.inter.eval.debug_sources.size + ":" + globalThis.__jsl_internal__.inter.eval.source_urls.size';
      const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression, allow_side_effects: true });
      assert.ok(!result.error, result.error);
      assert.equal(typeof result.value.value, 'string');
      return result.value.value;
    };
    const sources_before = await readSourceCounts();
    const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
    let dry;
    try {
      dry = await helper.call('update_debug_script', { path: script, code: edited, dry_run: true });
    } catch(error) {
      assert.equal(error.message, 'setScriptSource functionality no longer available');
      await assert.rejects(helper.call('update_debug_script', { path: script, code: edited }),
        /^setScriptSource functionality no longer available$/);
    }
    assert.equal(await readSourceCounts(), sources_before);
    assert.equal((await helper.call('evaluate_debug_expression', { expression: 'liveEdited(1)', allow_side_effects: true })).value.value, 2);
    if(dry) {
      assert.equal(dry.status, 'Validated');
      const applied = await helper.call('update_debug_script', { path: script, code: edited });
      assert.equal(applied.applied, true, JSON.stringify(applied));
      assert.equal(await readSourceCounts(), sources_before);
    }
    assert.equal((await helper.call('evaluate_debug_expression', { expression: 'preserved' })).value.value, 42);
    await helper.call('resume_execution');
    const result = await helper.until(() => helper.completedExecution(job, 0), 'execution finishes after the live-edit request');
    assert.equal(result.result.value.preview, dry ? '62' : '43');
  } finally {
    if((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused') {
      await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
    }
  }
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('isolated native tasks copy results and can be killed without clearing parent variables', async function(assert) {
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`
    var native_parent_value = 42;
    class Work {
      static twice(values) { return new Float64Array(Array.from(values, value => value * 2)); }
    }
    await runInterruptible(Work.twice, [new Float64Array([1, 2, 3])]);
  `);
  assert.ok(result.value.preview.includes('6'), JSON.stringify(result));
  const error = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'await runInterruptible(() => { throw new TypeError("isolated task failure"); });' });
  assert.equal(error.result.success, false);
  assert.ok(error.result.error.includes('isolated task failure'));
  const bytes = [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 7, 8, 1, 4, 115, 112, 105, 110, 0, 0, 10, 9, 1, 7, 0, 3, 64, 12, 0, 11, 11];
  const started = path.join(folder, 'native-task-started');
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'await runInterruptible((bytes, started) => { const spin = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(bytes))).exports.spin; require("fs").writeFileSync(started, "ready"); spin(); }, [' + JSON.stringify(bytes) + ',' + JSON.stringify(started) + ']);', wait_ms: 0 });
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(() => fs.existsSync(started), 'Isolated runtime did not enter native work.', 30000);
  const interrupted = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
  assert.equal(interrupted.result.interrupted, true);
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('native_parent_value')).value.preview, '42');
}, { tags: ['integration', 'native'], timeout_ms: 90000,
  expected_command_errors: [/^TypeError: isolated task failure(?:\r?\n|$)/] });

tests.add('interrupted saved isolated jobs settle without resuming earlier desktop observers', async function(assert) {
  const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
  const started = path.join(folder, 'saved-native-task-started');
  await helper.evaluated(`
    var saved_native_job = runInterruptible(filename => {
      require('node:fs').writeFileSync(filename, 'ready');
      return new Promise(() => {});
    }, [${JSON.stringify(started)}]);
    var earlier_native_observer_ran = false;
    void (async () => {
      try { await saved_native_job; } catch(error) {}
      earlier_native_observer_ran = true;
    })();
    void 0;
  `);
  await helper.until(() => fs.existsSync(started), 'Saved isolated job did not start.', 30000);
  await helper.call('interrupt_execution');
  await helper.until(async () => (await helper.call('get_debug_state')).state === 'idle', 'Saved isolated job cleanup did not finish.');
  const result = await helper.evaluated(`
    const native_job_status = await jsl._Promise.race([
      saved_native_job.then(() => 'fulfilled', error => error.name),
      new jsl._Promise(resolve => jsl._setTimeout(() => resolve('timeout'), 1000))
    ]);
    native_job_status === 'AbortError' && !earlier_native_observer_ran;
  `);
  assert.equal(result.value.preview, 'true');
}, { tags: ['integration', 'native'], timeout_ms: 60000 });

tests.add('Ctrl+C interrupts an uninstrumented loop, bypasses catch and preserves workspace', async function(assert) {
  const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
  const { main } = gui_test_app;
  await helper.evaluated('var interrupt_value = 42; var interrupt_caught = false;');
  const job = await helper.call('evaluate_code', { code: 'try { while(true) {} } catch(e) { interrupt_caught = true; }', wait_ms: 0 });
  await main.waitFor(() => win_main.evaluating, 'the Command Window shows the running loop');
  await main.click('#command-window-input-container .CodeMirror');
  await main.press('c', 2);
  const result = await helper.until(() => helper.completedExecution(job, 0), 'Ctrl+C finishes the interrupted MCP execution');
  assert.equal(result.result.interrupted, true);
  assert.equal(result.result.success, false);
  assert.equal((await helper.evaluated('interrupt_value')).value.preview, '42');
  assert.equal((await helper.evaluated('interrupt_caught')).value.preview, 'false');
  assert.equal((await helper.call('get_debug_state')).state, 'idle');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('pause inspects live function locals, expands objects and blocks inspection side effects', async function(assert) {
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: `function debuggerLoop() {
    let counter = 0;
    let live = { value: 7, get bad() { throw Error('Getter must not run'); } };
    while(true) { counter++; live.value = counter; }
  }
  debuggerLoop();`, wait_ms: 0 });
  await new Promise(resolve => setTimeout(resolve, 150));
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('pause_execution');
  const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => {
    const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
    return state.state === 'paused' && state;
  }, 'Loop did not pause.');
  const index = state.frames.findIndex(frame => frame.name === 'debuggerLoop');
  assert.ok(index >= 0, JSON.stringify(state.frames));
  const value = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'counter', frame_index: index });
  assert.ok(value.value.value > 0);
  const denied = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'counter = 0', frame_index: index });
  assert.ok(denied.error);
  const scope = state.frames[index].scopes.find(scope => scope.type === 'local');
  const properties = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('inspect_debug_object', { object_id: scope.object_id });
  const live = properties.properties.find(property => property.name === 'live');
  assert.ok(live.value.object_id);
  const nested = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('inspect_debug_object', { object_id: live.value.object_id });
  assert.equal(nested.properties.find(property => property.name === 'bad').accessor, true);
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('2 + 3')).value.preview, '5');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('debugger statement supports modification, stepping and continuation', async function(assert) {
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'var step_value = 1;\ndebugger;\nstep_value += 2;\nstep_value *= 3;', wait_ms: 0 });
  const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => {
    const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
    return state.state === 'paused' && state;
  }, 'Debugger statement did not pause.');
  const changed = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'step_value = 5', allow_side_effects: true });
  assert.equal(changed.error, null);
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution', { action: 'stepOver' });
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => {
    const next = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
    return next.state === 'paused' && next.revision !== state.revision;
  }, 'Step did not pause again.');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_execution', { execution_id: job.execution_id, wait_ms: 0 })).status === 'completed', 'Continue did not finish.');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('step_value')).value.preview, '21');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('interrupt awaited work cancels timers, prevents late writes and runs all registered cleanup once', async function(assert) {
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: `var cleanup_count = 0; var late_write = false;
    jsl.addForCleanup({}, async () => { await jsl._Promise.resolve(); cleanup_count++; });
    jsl.addForCleanup({}, () => { throw Error('Expected cleanup error'); });
    jsl.addForCleanup({}, () => { cleanup_count++; });
    setTimeout(() => { late_write = true; }, 300);
    jsl._console.log('test-await-ready');
    await waitSeconds(60);
    late_write = true;`, wait_ms: 0 });
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => {
    const current = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_execution', { execution_id: job.execution_id, wait_ms: 0 });
    return current.console_output?.some(entry => entry.text.includes('test-await-ready'));
  }, 'Await did not start.');
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
  assert.equal(result.result.cleanup_errors.length, 1, JSON.stringify(result.result.cleanup_errors));
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('cleanup_count')).value.preview, '2');
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('late_write')).value.preview, 'false');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('interrupt_execution');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'idle', 'Idle cleanup failed.');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('cleanup_count')).value.preview, '2');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('MCP reports stoppoint interruption in the evaluation result', async function(assert) {
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'var stopped_value = 1; stoppoint; stopped_value = 2;', wait_ms: 0 });
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(() => PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.completedExecution(job, 0), 'stoppoint did not interrupt.');
  assert.equal(result.result.interrupted, true);
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('interruption terminates owned subprocesses without scanning OS processes', async function(assert) {
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`var owned_processes = Array.from({ length: 2 }, () =>
    spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, windowsHide: true, stdio: "ignore" }));`);
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(
    'owned_processes.every(child => child.pid > 0)')).value.preview, 'true');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('interrupt_execution');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'idle', 'Process cleanup did not finish.');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('jsl.listSubprocesses().length')).value.preview, '0');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(
    'owned_processes.every(child => child.exitCode !== null || child.signalCode !== null)')).value.preview, 'true');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('an owned subprocess started during workspace clear exits without another cleanup', async function(assert) {
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`
    const NativePromise = jsl._Promise;
    let retired = false;
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      get env() {
        if(!retired) {
          retired = true;
          jsl.inter.execution.clearWorkspaceResources();
        }
        return { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
      },
      windowsHide: true,
      stdio: 'ignore'
    });
    let deadline;
    const exit = new NativePromise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', () => resolve(true));
      deadline = jsl._setTimeout(() => resolve(false), 5000);
    });
    let stopped;
    try { stopped = await exit; } finally { jsl._clearTimeout(deadline); }
    retired && stopped && !jsl.listSubprocesses().includes(child.pid);
  `);
  assert.equal(result.value.preview, 'true');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('an owned subprocess reports a rejected async completion callback in the workspace', async function(assert) {
  const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
  await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async lines => {
    await helper.evaluated(`
      exec('"' + process.execPath + '" --version', {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true
      }, async (error, stdout) => {
        if(error) throw error;
        if(!stdout.trim()) throw Error('Missing executable version');
        throw Error('Async subprocess completion failed');
      });
      void 0;
    `);
    await assert.waitFor(() => lines.some(line => line.startsWith('Error: Async subprocess completion failed')),
      'the Command Window reports the real subprocess callback failure');
  });
  const result = await helper.evaluated('jsl.last_error_details.message');
  assert.equal(result.value.preview, "'Async subprocess completion failed'");
}, { tags: ['integration', 'debugger'], timeout_ms: 30000,
  expected_command_errors: [/^Error: Async subprocess completion failed(?:\r?\n|$)/] });

tests.add('workers pause independently and interruption terminates the tracked worker', async function(assert) {
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`var worker_source = URL.createObjectURL(new Blob(['let count = 0; while(true) { count++; }'], { type: 'application/javascript' }));
    var debug_worker = new Worker(worker_source);`);
  const workers = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => {
    const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
    return state.workers.length && state.workers;
  }, 'Worker target was not attached.');
  assert.ok(workers.length > 0);
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'debugger; var worker_pause_result = 1;', wait_ms: 0 });
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => {
    const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
    return state.state === 'paused' && state.workers.every(worker => worker.paused);
  }, 'Worker did not acknowledge pause.');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).workers.length === 0, 'Worker was not terminated.');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('2 + 2')).value.preview, '4');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('paused worker selection inspects and edits worker locals and steps its actual target', async function(assert) {
  const code = 'self.onmessage = function workerCalculation() { let worker_local = 7; let payload = { answer: 42 }; debugger; worker_local++; self.postMessage(worker_local); };';
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('var selectable_worker = new Worker(URL.createObjectURL(new Blob([' + JSON.stringify(code) + '], { type: "application/javascript" })));');
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'var worker_result = await new Promise(resolve => { selectable_worker.onmessage = event => resolve(event.data); selectable_worker.postMessage(1); }); worker_result;', wait_ms: 0 });
  try {
    const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => {
      const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
      return state.state === 'paused' && state.workers.some(worker => worker.paused) && state;
    }, 'Worker did not pause.');
    const target = state.workers.find(worker => worker.paused).session_id;
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('select_debug_target', { session_id: target });
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'worker_local' })).value.value, 7);
    const payload = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'payload' });
    const properties = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('inspect_debug_object', { object_id: payload.value.object_id });
    assert.equal(properties.properties.find(property => property.name === 'answer').value.value, 42);
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'worker_local = 20', allow_side_effects: true });
    const before = (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).revision;
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution', { action: 'stepOver' });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => {
      const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
      return state.state === 'paused' && state.revision > before;
    }, 'Worker step did not pause.');
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
    const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(() => PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.completedExecution(job), 'Worker command did not finish.');
    assert.equal(result.result.value.preview, '21');
  } finally {
    const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
    if(state.state === 'paused' || state.state === 'running') {
      await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
    }
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('selectable_worker.terminate();');
  }
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('stale promise continuations cannot run after interruption and saved promises remain usable', async function(assert) {
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`var late_promise_write = false; var late_await_write = false; var resolve_old;
    var old_promise = new Promise(resolve => { resolve_old = resolve; });
    var resolve_saved_pending;
    var saved_pending_promise = new Promise(resolve => { resolve_saved_pending = resolve; });
    old_promise.then(() => { late_promise_write = true; });
    void (async () => { await old_promise; late_await_write = true; })();
    void 0;`);
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('interrupt_execution');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'idle', 'Promise cleanup did not finish.');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('resolve_old(1);');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('late_promise_write')).value.preview, 'false');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('late_await_write')).value.preview, 'false');
  const saved = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`
    const timeout = new jsl._Promise(resolve => jsl._setTimeout(() => resolve(-1), 1000));
    await jsl._Promise.race([(async () => await old_promise)(), timeout]);
  `);
  assert.equal(saved.value.preview, '1');
  const pending = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`
    const timeout = new jsl._Promise(resolve => jsl._setTimeout(() => resolve(-1), 1000));
    const observed = saved_pending_promise.then(value => value + 1);
    resolve_saved_pending(12);
    await jsl._Promise.race([observed, timeout]);
  `);
  assert.equal(pending.value.preview, '13');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('await Promise.all([Promise.resolve(2), Promise.resolve(3)]).then(values => values[0] + values[1])')).value.preview, '5');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('nested module failures preserve module and script caller locations', async function(assert) {
  const script = path.join(folder, 'module caller.jsl');
  const outer = path.join(folder, 'outer.js');
  const inner = path.join(folder, 'inner.js');
  fs.writeFileSync(inner, "module.exports = function moduleFailure() {\n  throw new TypeError('nested module failure');\n};");
  fs.writeFileSync(outer, "const fail = require('./inner.js');\nmodule.exports = () => fail();");
  fs.writeFileSync(script, 'var invoke_module = require(' + JSON.stringify(outer) + ');\ninvoke_module();');
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: script });
  const details = job.result.error_details;
  assert.equal(details.name, 'TypeError');
  assert.equal(details.message, 'nested module failure');
  assert.equal(details.location.path, inner);
  assert.equal(details.location.line, 2);
  assert.ok(details.frames.some(frame => frame.path === outer));
  assert.ok(details.frames.some(frame => frame.path === script && frame.line === 2), JSON.stringify(details));
}, { tags: ['integration', 'errors'], timeout_ms: 30000,
  expected_command_errors: [/^TypeError: nested module failure(?:\r?\n|$)/] });

tests.add('syntax failures in nested scripts, selected lines and modules retain original coordinates', async function(assert) {
  const child = path.join(folder, 'syntax child.jsl');
  const parent = path.join(folder, 'syntax parent.jsl');
  fs.writeFileSync(child, '// first\n// second\nvar broken = ;');
  fs.writeFileSync(parent, 'await run(' + JSON.stringify(child) + ', [3, 3], true, true);');
  let job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: parent });
  assert.equal(job.result.error_details.kind, 'syntax');
  assert.equal(job.result.error_details.location.path, child);
  assert.equal(job.result.error_details.location.line, 3);
  assert.equal(job.result.error_details.location.column, 14);
  const module = path.join(folder, 'syntax module.js');
  fs.writeFileSync(module, '// first\nmodule.exports = ;');
  job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'require(' + JSON.stringify(module) + ')' });
  assert.equal(job.result.error_details.name, 'SyntaxError');
  assert.equal(job.result.error_details.location.path, module);
  assert.equal(job.result.error_details.location.line, 2);
}, { tags: ['integration', 'errors'], timeout_ms: 30000,
  expected_command_errors: [/^SyntaxError: [^\n]+[\s\S]*syntax child\.jsl:3:/, /^SyntaxError: [^\n]+[\s\S]*syntax module\.js:2:/] });

tests.add('async rejection and primitive throws return structured original-source errors', async function(assert) {
  for(const value of ['undefined', 'null', '0', 'false', "'primitive failure'"]) {
    const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: '\nthrow ' + value + ';' });
    assert.equal(job.result.success, false);
    assert.equal(job.result.error_details.name, 'ThrownValue');
    assert.equal(job.result.error_details.location.line, 2);
    assert.equal(job.result.error_details.location.column, 1);
  }
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: '\nawait Promise.reject(new Error("async failure"));' });
  assert.equal(job.result.error_details.message, 'async failure');
  assert.equal(job.result.error_details.location.line, 2);
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('1 + 1')).value.preview, '2');
}, { tags: ['integration', 'errors'], timeout_ms: 30000,
  expected_command_errors: [...['undefined', 'null', '0', 'false', 'primitive failure']
    .map(value => new RegExp('^ThrownValue: ' + value + '(?:\\r?\\n|$)')), /^Error: async failure(?:\r?\n|$)/] });

tests.add('module initialization failures and missing modules identify the script call site', async function(assert) {
  const module = path.join(folder, 'initialization failure.js');
  fs.writeFileSync(module, "\nthrow new Error('module initialization failed');");
  let result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'require(' + JSON.stringify(module) + ');' });
  assert.equal(result.result.error_details.location.path, module);
  assert.equal(result.result.error_details.location.line, 2);
  result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: '\nrequire(' + JSON.stringify(path.join(folder, 'missing.js')) + ');' });
  assert.equal(result.result.success, false);
  assert.ok(result.result.error.includes('missing.js'));
  assert.equal(result.result.error_details.location.path, 'jslagent');
  assert.equal(result.result.error_details.location.line, 2);
}, { tags: ['integration', 'errors'], timeout_ms: 30000,
  expected_command_errors: [/^Error: module initialization failed(?:\r?\n|$)/, /^Error: Cannot find module [^\n]*missing\.js/] });

tests.add('runtime failures clean resources and return one parsed error without contaminating the next result', async function(assert) {
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: `var error_cleanup_count = 0; var error_late_write = false;
    jsl.addForCleanup({}, () => { error_cleanup_count++; });
    setTimeout(() => { error_late_write = true; }, 200);
    throw new Error('one parsed failure');` });
  assert.equal(result.result.error_details.message, 'one parsed failure');
  assert.equal(result.result.output.filter(entry => entry.type === 'error').length, 1);
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('error_cleanup_count')).value.preview, '1');
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('error_late_write')).value.preview, 'false');
  const next = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('console.log("new output"); 42;');
  assert.equal(next.output.some(entry => entry.type === 'error'), false);
  assert.equal(next.value.preview, '42');
  const reported = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'jsl.inter.env.error("reported failure", false);' });
  assert.equal(reported.result.error_details.message, 'reported failure');
  assert.equal(reported.result.output.filter(entry => entry.type === 'error').length, 1);
}, { tags: ['integration', 'errors'], timeout_ms: 30000,
  expected_command_errors: [/^Error: one parsed failure(?:\r?\n|$)/, /^Error: reported failure(?:\r?\n|$)/] });

tests.add('DevTools native REPL has await and persistent let, but its lexical bindings are not workspace properties', async function(assert) {
  const native = async source => {
    const { result, exceptionDetails } = await gui_desktop.sandbox.send('Runtime.evaluate', {
      expression: source, replMode: true, awaitPromise: true, returnByValue: true
    });
    assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description);
    return result.value;
  };
  const workspace_script = path.join(folder, 'workspace cache probe.js');
  fs.writeFileSync(workspace_script, 'module.exports = {};');
  const cache = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`(() => {
    const host = require('electron');
    const workspace = require(${JSON.stringify(workspace_script)});
    unrequire('electron');
    const same_host = require('electron') === host;
    jsl.clear();
    return same_host && require('electron') === host && require(${JSON.stringify(workspace_script)}) !== workspace;
  })();`);
  assert.equal(cache.value.preview, 'true');
  assert.equal(await native('let native_repl_probe = await Promise.resolve(41); native_repl_probe + 1'), 42);
  assert.equal(await native('let native_repl_probe = 7; native_repl_probe'), 7);
  assert.equal(await native('Object.hasOwn(globalThis, "native_repl_probe")'), false);
  assert.equal(await native('delete globalThis.native_repl_probe; native_repl_probe'), 7);
}, { tags: ['integration', 'eval'], timeout_ms: 30000 });

tests.add('object literals and blocks preserve source columns and do not require artificial parentheses', async function(assert) {
  assert.ok((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('{ value: 42 }')).value.preview.includes('42'));
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('{ let block_local = 7; } typeof block_local;')).value.preview, "'undefined'");
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: '{ value: missing_object_value }' });
  assert.equal(result.result.error_details.location.line, 1);
  assert.equal(result.result.error_details.location.column, 10);
}, { tags: ['integration', 'errors'], timeout_ms: 30000,
  expected_command_errors: [/^ReferenceError: missing_object_value is not defined(?:\r?\n|$)/] });

tests.add('first-line module syntax, unsupported script syntax and primitive rejections retain original coordinates', async function(assert) {
  const module = path.join(folder, 'first line syntax.js');
  fs.writeFileSync(module, 'module.exports = ;');
  let result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'require(' + JSON.stringify(module) + ');' });
  assert.equal(result.result.error_details.location.path, module);
  assert.equal(result.result.error_details.location.line, 1);
  assert.equal(result.result.error_details.location.column, 18);
  for(const code of ['\nconst typed: number = 1;', '\nexport const x = 1;', '\nconst node = <div/>;']) {
    result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code });
    assert.equal(result.result.error_details.kind, 'syntax');
    assert.equal(result.result.error_details.location.line, 2);
  }
  result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: '\nawait Promise.reject(0);' });
  assert.equal(result.result.error_details.message, '0');
  assert.equal(result.result.error_details.location.line, 2);
  assert.equal(result.result.error_details.location.column, 7);
}, { tags: ['integration', 'errors'], timeout_ms: 30000,
  expected_command_errors: [/^SyntaxError: [^\n]+[\s\S]*first line syntax\.js:1:/,
    /^SyntaxError: Unsupported JavaScript syntax: TSTypeAnnotation\r?\n  at \(jslagent:2:12\)/,
    /^SyntaxError: Unsupported JavaScript syntax: ExportNamedDeclaration\r?\n  at \(jslagent:2:1\)/,
    /^SyntaxError: Unsupported JavaScript syntax: JSXElement\r?\n  at \(jslagent:2:14\)/,
    /^ThrownValue: 0(?:\r?\n|$)/] });

tests.add('detached errors retain their original script without failing a different active request', async function(assert) {
  const script = path.join(folder, 'detached callback.jsl');
  fs.writeFileSync(script, 'setTimeout(function detachedFailure() {\n  throw new Error("detached sentinel");\n}, 500);');
  const setup = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: script });
  assert.equal(setup.result.success, true);
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('await waitSeconds(1); 42;');
  assert.equal(result.value.preview, '42');
  assert.equal(result.output.some(item => item.type === 'error'), false);
  const answer = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('ans');
  assert.equal(answer.value.preview, '42');
  const original = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('jsl.last_error_details.location.path === ' + JSON.stringify(script) +
    ' && jsl.last_error_details.location.line === 2 && jsl.last_error_details.message === "detached sentinel"');
  assert.equal(original.value.preview, 'true');
}, { tags: ['integration', 'errors'], timeout_ms: 30000,
  expected_command_errors: [/^Error: detached sentinel(?:\r?\n|$)/] });

tests.add('rewritten imports preserve nested module errors and import-site failures', async function(assert) {
  const script = path.join(folder, 'import caller.jsl');
  const module_path = path.join(folder, 'import module.js');
  fs.writeFileSync(module_path, "exports.fail = function importedFailure() {\n  throw new RangeError('imported failure');\n};");
  fs.writeFileSync(script, 'import { fail } from ' + JSON.stringify(module_path) + ';\nfail();');
  let job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: script });
  assert.equal(job.result.error_details.location.path, module_path);
  assert.equal(job.result.error_details.location.line, 2);
  assert.ok(job.result.error_details.frames.some(frame => frame.path === script && frame.line === 2));
  fs.writeFileSync(script, '// original first line\nimport { missing } from ' + JSON.stringify(path.join(folder, 'absent import.js')) + ';');
  job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: script });
  assert.equal(job.result.success, false);
  assert.equal(job.result.error_details.location.path, script);
  assert.equal(job.result.error_details.location.line, 2);
}, { tags: ['integration', 'errors'], timeout_ms: 30000,
  expected_command_errors: [/^RangeError: imported failure(?:\r?\n|$)/, /^Error: Cannot find module [^\n]*absent import\.js/] });

tests.add('functions defined in older scripts keep their source locations after more than 100 commands', async function(assert) {
  const file = path.join(folder, 'retained function.jsl');
  fs.writeFileSync(file, 'function retainedFailure() {\n  throw new Error("retained source");\n}');
  const defined = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: file });
  assert.equal(defined.result.success, true);
  for(let index = 0; index < 105; index++) {
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('void ' + index + ';');
  }
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'retainedFailure();' });
  assert.equal(result.result.error_details.location.path, file);
  assert.equal(result.result.error_details.location.line, 2);
}, { tags: ['integration', 'errors'], timeout_ms: 60000,
  expected_command_errors: [/^Error: retained source(?:\r?\n|$)/] });

tests.add('desktop workspace clear stops an attached worker and retires earlier callbacks', async function(assert) {
  const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
  await helper.evaluated(`
    var clear_worker_url = URL.createObjectURL(new Blob(['setInterval(() => {}, 1000);'], { type: 'application/javascript' }));
    var clear_worker = new Worker(clear_worker_url);
    void 0;
  `);
  await helper.until(async () => (await helper.call('get_debug_state')).workers.length > 0, 'Worker did not attach before clear.');
  const result = await helper.evaluated(`
    await (async () => {
      let release, stale = false;
      const saved = new Promise(resolve => { release = resolve; });
      saved.then(() => { stale = true; });
      void (async () => { await saved; stale = true; })();
      URL.revokeObjectURL(clear_worker_url);
      jsl.clear();
      release(42);
      await waitMSeconds(1);
      return !stale && await saved === 42 && typeof clear_worker === 'undefined';
    })();
  `);
  assert.equal(result.value.preview, 'true');
  assert.equal(result.output.some(item => item.type === 'error'), false);
  await helper.until(async () => (await helper.call('get_debug_state')).workers.length === 0, 'Worker remained attached after clear.');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('workspace clear retires pending native TCP and UDP write callbacks', async function(assert) {
  const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
  const result = await helper.evaluated(`
    await (async () => {
      const connections = [tcp('127.0.0.1', 9), udp('127.0.0.1', 9)];
      let stale_callbacks = 0;
      for(const connection of connections) {
        connection.close();
        connection.write('before clear', () => { stale_callbacks++; });
      }
      jsl.clear();
      const current_errors = await jsl._Promise.all(connections.map(connection => new jsl._Promise(resolve => {
        connection.write('after clear', error => resolve(error.message));
      })));
      return stale_callbacks === 0 && current_errors.join('|') ===
        'TCP connection is not active.|UDP connection is not active.';
    })();
  `);
  assert.equal(result.value.preview, 'true');
  assert.equal(result.output.some(item => item.type === 'error'), false);
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });
