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
    const reply = await client.callTool({ name: name, arguments: args });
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
    const deadline = Date.now() + timeout_ms;
    while(Date.now() < deadline) {
      const result = await predicate();
      if(result) {
        return result;
      }
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    throw new Error(message);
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
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;
// The dedicated runner supplies an explicitly owned session through MCP.
if(!global.__JSLAB_DEBUGGER_TEST__) {
  return;
}
const { client, folder } = global.__JSLAB_DEBUGGER_TEST__;
const add = tests.add.bind(tests);
tests.add = (name, fun, options) => add(name, async assert => {
  try {
    await fun(assert);
  } finally {
    const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
    if(state.state === 'paused' || state.state === 'running') {
      await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('interrupt_execution');
      await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'idle', 'Test cleanup did not finish.');
    }
  }
}, options);


tests.add('conditional breakpoints, disabled points and script debugger functions share settings', async function(assert) {
  const script = path.join(folder, 'conditional breakpoints.jsl');
  fs.writeFileSync(script, 'function conditionalLoop() {\n  let sum = 0;\n  for(let index = 0; index < 5; index++) {\n    sum += index;\n  }\n  return sum;\n}\nconditionalLoop();');
  try {
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_breakpoint', { path: script, line: 4, condition: 'index === 3' });
    const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: script, wait_ms: 0 });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', 'Conditional breakpoint did not pause.');
    const local = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'index' });
    assert.equal(local.value.value, 3);
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_breakpoint', { path: script, line: 4, condition: 'true', enabled: false });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
    const done = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(() => PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.completedExecution(job), 'Conditional script did not finish.');
    assert.equal(done.result.success, true);
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).breakpoints[0].enabled, false);
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('await dbclear(); await dbstop(' + JSON.stringify(script) + ', 4, "index === 4", false);');
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).breakpoints[0].condition, 'index === 4');
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('(await dbstatus()).breakpoints.length')).value.preview, '1');
  } finally {
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('clear_breakpoints');
  }
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

tests.add('relative breakpoint names resolve against the persistent working directory and can be cleared', async function(assert) {
  const script = path.join(folder, 'relative breakpoint.jsl');
  fs.writeFileSync(script, 'var relative_point = 9;\nrelative_point;');
  const info = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_runtime_info');
  const cwd = info.result.value.cwd;
  let job;
  try {
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'void 0', cwd: folder });
    const point = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_breakpoint', { path: 'relative breakpoint.jsl', line: 1 });
    assert.equal(point.id, script + ':1');
    job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: script, wait_ms: 0 });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', 'Relative breakpoint did not pause.');
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('remove_breakpoint', { id: 'relative breakpoint.jsl:1' });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_execution', { execution_id: job.execution_id, wait_ms: 0 })).status === 'completed', 'Relative script did not finish.');
  } finally {
    if((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused' && job) {
      await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
    }
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('clear_breakpoints');
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'void 0', cwd });
  }
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('native live editing validates syntax, patches future calls and keeps paused locals', async function(assert) {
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
    const dry = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('update_debug_script', { path: script, code: edited, dry_run: true });
    assert.equal(dry.status, 'Validated');
    assert.equal(await readSourceCounts(), sources_before);
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'liveEdited(1)', allow_side_effects: true })).value.value, 2);
    const applied = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('update_debug_script', { path: script, code: edited });
    assert.equal(applied.applied, true, JSON.stringify(applied));
    assert.equal(await readSourceCounts(), sources_before);
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'preserved' })).value.value, 42);
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
    const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(() => PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.completedExecution(job, 0), 'Edited code did not finish.');
    assert.equal(result.result.value.preview, '62');
  } finally {
    if((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused') {
      await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
    }
  }
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('native async ancestry exposes callback scheduling locations without inventing historical scopes', async function(assert) {
  const script = path.join(folder, 'async ancestry.jsl');
  fs.writeFileSync(script, 'await new Promise(resolve => {\n  setTimeout(function scheduledCallback() { let callback_local = 7; debugger; resolve(callback_local); }, 10);\n});');
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: script, wait_ms: 0 });
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', 'Async callback did not pause.');
  const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
  assert.ok(state.async_stack.some(entry => entry.frames.some(frame => frame.path === script)), JSON.stringify(state.async_stack));
  assert.equal(state.async_stack.every(entry => entry.frames.every(frame => frame.inspectable === false)), true);
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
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
}, { tags: ['integration', 'native'], timeout_ms: 90000 });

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

tests.add('desktop frame restart re-enters the selected function and reports invalid requests', async function(assert) {
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('var restart_entries = 0;');
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'function restartable() { restart_entries++; debugger; return restart_entries; } restartable();', wait_ms: 0 });
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', 'Restart test did not pause.');
  const response = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('restart_debug_frame', { frame_index: 0 });
  assert.ok(response.success !== false, JSON.stringify(response));
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', 'Restart did not pause at function entry.');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', 'Restarted function did not reach its debugger statement.');
  const inspected = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'restart_entries', frame_index: 0 });
  assert.equal(inspected.value.value, 2);
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('Ctrl+C interrupts an uninstrumented loop, bypasses catch and preserves workspace', async function(assert) {
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('var interrupt_value = 42; var interrupt_caught = false;');
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'try { while(true) {} } catch(e) { interrupt_caught = true; }', wait_ms: 0 });
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'running', 'Loop did not start.');
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
  assert.equal(result.result.interrupted, true);
  assert.equal(result.result.success, false);
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('interrupt_value')).value.preview, '42');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('interrupt_caught')).value.preview, 'false');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state, 'idle');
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

tests.add('original .jsl line breakpoints bind before first execution', async function(assert) {
  const filename = path.join(folder, 'debug-breakpoint.jsl');
  fs.writeFileSync(filename, 'var file_value = 10;\nfile_value += 5;\nfile_value *= 2;\n');
  const breakpoint = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('set_breakpoint', { path: filename, line: 2 });
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: filename, wait_ms: 0 });
  const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => {
    const state = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state');
    return state.state === 'paused' && state;
  }, 'File breakpoint was not hit.');
  assert.equal(state.frames[0].path, filename);
  assert.equal(state.frames[0].line, 2, JSON.stringify(state.frames[0]));
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('remove_breakpoint', { id: breakpoint.id });
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_execution', { execution_id: job.execution_id, wait_ms: 0 })).status === 'completed', 'File did not continue.');
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('file_value')).value.preview, '30');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('legacy pause aliases use debugger scopes and stoppoint aborts remaining statements', async function(assert) {
  for(const alias of ['pause', 'breakpoint', 'debug']) {
    const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'var alias_value = 1; ' + alias + '; alias_value = 2;', wait_ms: 0 });
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'paused', alias + ' did not pause.');
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_debug_expression', { expression: 'alias_value' })).value.value, 1);
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('resume_execution');
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_execution', { execution_id: job.execution_id, wait_ms: 0 })).status === 'completed', alias + ' did not continue.');
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('alias_value')).value.preview, '2');
  }
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'var stopped_value = 1; stoppoint; stopped_value = 2;', wait_ms: 0 });
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(() => PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.completedExecution(job, 0), 'stoppoint did not interrupt.');
  assert.equal(result.result.interrupted, true);
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('stopped_value')).value.preview, '1');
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
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`
    const execution = jsl.inter.execution;
    const previous = execution.onAsyncError;
    let deadline;
    const report = new jsl._Promise(resolve => {
      execution.onAsyncError = details => resolve(details.message);
      deadline = jsl._setTimeout(() => resolve('No callback report'), 5000);
    });
    let message;
    try {
      exec('"' + process.execPath + '" --version', {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true
      }, async (error, stdout) => {
        if(error) throw error;
        if(!stdout.trim()) throw Error('Missing executable version');
        throw Error('Async subprocess completion failed');
      });
      message = await report;
    } finally {
      jsl._clearTimeout(deadline);
      execution.onAsyncError = previous;
    }
    message;
  `);
  assert.equal(result.value.preview, "'Async subprocess completion failed'");
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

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

tests.add('rapid repeated Ctrl+C does not strand startup or cancel a subsequent command', async function(assert) {
  for(let index = 0; index < 5; index++) {
    const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'while(true) {}', wait_ms: 0 });
    await Promise.all([PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('interrupt_execution'), PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('interrupt_execution')]);
    await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () => (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_execution', { execution_id: job.execution_id, wait_ms: 0 })).status === 'completed', 'Rapid interruption stranded execution.');
    assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('6 * 7')).value.preview, '42');
  }
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('interrupted waits settle for new evaluations without continuing cancelled code', async function(assert) {
  const run = code => PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(code);
  await run(`
    var saved_wait = waitSeconds(60);
    var cancelled_wait_continued = false;
    void (async () => {
      try { await saved_wait; } catch(error) {}
      cancelled_wait_continued = true;
    })();
    void 0;
  `);
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('interrupt_execution');
  await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.until(async () =>
    (await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('get_debug_state')).state === 'idle',
  'Wait cleanup did not finish.');
  const result = await run(`
    const wait_status = await jsl._Promise.race([
      saved_wait.then(() => 'fulfilled', error => error.name),
      new jsl._Promise(resolve => jsl._setTimeout(() => resolve('timeout'), 1000))
    ]);
    wait_status === 'AbortError' && !cancelled_wait_continued;
  `);
  assert.equal(result.value.preview, 'true');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('clearing a desktop workspace releases a burst of non-blocking waits and lets new waits complete', async function(assert) {
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`
    await (async () => {
      const { _Promise: NativePromise, inter: { non_blocking } } = jsl;
      const cleanup_before = jsl.cleanup_registry.length;
      const paused = Array.from({ length: 64 }, () => waitSeconds(60));
      const registrations = jsl.cleanup_registry.length - cleanup_before;
      const pending = non_blocking._wait_batch.pending.size;
      let stale = 0;
      for(const wait of paused) {
        void (async () => {
          try { await wait; } catch(error) {}
          stale++;
        })();
      }
      jsl.clear();
      const cancelled = (await NativePromise.allSettled(paused))
        .filter(outcome => outcome.status === 'rejected' && outcome.reason.name === 'AbortError').length;
      await NativePromise.all(Array.from({ length: 64 }, () => waitMSeconds(2)));
      return JSON.stringify([registrations, pending, cancelled, stale, jsl.started_timeouts.size,
        jsl.promises_number, Object.keys(jsl.started_promises).length, non_blocking._wait_batch === undefined]);
    })();
  `);
  assert.equal(result.value.preview, "'[1,64,64,0,0,0,0,true]'");
  assert.equal(result.output.some(entry => entry.type === 'error'), false);
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('workspace cleanup registrations can be released when their resources close', async function(assert) {
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`
    await (async () => {
      const before = jsl.cleanup_registry.length;
      let closed = 0;
      let active = 0;
      const release_active = addForCleanup({}, () => { active++; });
      for(let i = 0; i < 100; i++) {
        const release_closed = addForCleanup({}, () => { closed++; });
        release_closed();
        release_closed();
      }
      const retained = jsl.cleanup_registry.length - before;
      await jsl.doCleanup();
      release_active();
      return JSON.stringify([retained, closed, active, jsl.cleanup_registry.length]);
    })();
  `);
  assert.equal(result.value.preview, "'[1,0,1,0]'");
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('non-blocking immediates retain their order and retire on workspace clear', async function(assert) {
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`await (async () => {
    const runtime = jsl;
    const events = [];
    const active_interval = setInterval(() => events.push('old interval'), 5);
    const interval_cleared = clearIntervalIf(active_interval) === false &&
      !runtime.started_intervals.has(active_interval);
    const canceled = nbrun(() => events.push('canceled'));
    clearImmediate(canceled);
    await new runtime._Promise(resolve => nbrun(() => {
      events.push('first');
      nbnext(() => { events.push('next'); resolve(); });
    }));
    nbrun(() => events.push('old first'));
    nbnext(() => events.push('old next'));
    const scheduled = runtime.started_immediates.size;
    runtime.clear();
    const cleared = runtime.started_immediates.size;
    await new runtime._Promise(resolve => nbnext(() => { events.push('new next'); resolve(); }));
    return JSON.stringify([interval_cleared, scheduled, cleared, runtime.started_immediates.size, events]);
  })();`);
  assert.equal(result.value.preview, "'[true,2,0,0,[\"first\",\"next\",\"new next\"]]'");
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('interrupting an async nbwhile releases its scheduler and lets a new loop run', async function(assert) {
  const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
  const started = await helper.evaluated(`
    var loop_iterations = [];
    var resume_retired_loop;
    const first = new jsl._Promise(resolve => { resume_retired_loop = resolve; });
    await new jsl._Promise(notify => {
      nbwhile(() => {
        loop_iterations.push('retired');
        notify();
        return first;
      });
    });
    loop_iterations.length;
  `);
  assert.equal(started.value.preview, '1');
  await helper.call('interrupt_execution');
  await helper.until(async () => (await helper.call('get_debug_state')).state === 'idle', 'Loop cleanup did not finish.');
  const result = await helper.evaluated(`await (async () => {
    try {
      const iterations = loop_iterations;
      const resume = resume_retired_loop;
      await new jsl._Promise(done => {
        nbwhile(async () => {
          iterations.push('replacement');
          if(iterations.length === 2) {
            resume(false);
            return false;
          }
          done();
          return true;
        });
      });
      await new jsl._Promise(resolve => jsl._setImmediate(resolve));
      return JSON.stringify([iterations, jsl.started_immediates.size]);
    } finally {
      delete jsl.context.loop_iterations;
      delete jsl.context.resume_retired_loop;
    }
  })();`);
  assert.equal(result.value.preview, "'[[\"retired\",\"replacement\",\"replacement\"],0]'");
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('WebAssembly CPU loops can be interrupted without losing the JavaScript workspace', async function(assert) {
  const bytes = [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 7, 8, 1, 4, 115, 112, 105, 110, 0, 0, 10, 9, 1, 7, 0, 3, 64, 12, 0, 11, 11];
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: 'var wasm_saved = 42; new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(' + JSON.stringify(bytes) + '))).exports.spin();', wait_ms: 0 });
  await new Promise(resolve => setTimeout(resolve, 150));
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.stop(job);
  assert.equal(result.result.interrupted, true);
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('wasm_saved')).value.preview, '42');
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('nested script failures report child and caller paths after script contexts unwind', async function(assert) {
  const parent = path.join(folder, 'error parent.jsl');
  const child = path.join(folder, 'error child.jsl');
  fs.writeFileSync(child, "function childFailure() {\n  throw new Error('nested script failure');\n}\nchildFailure();");
  fs.writeFileSync(parent, 'var parent_error_value = 1;\nawait run(' + JSON.stringify(child) + ', undefined, true, true);\nparent_error_value = 2;');
  const job = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: parent });
  const details = job.result.error_details;
  assert.equal(job.result.success, false);
  assert.equal(details.location.path, child);
  assert.equal(details.location.line, 2);
  assert.ok(details.frames.some(frame => frame.path === parent && frame.line === 2), JSON.stringify(details));
  assert.equal(job.result.error.includes('jslab://scripts/'), false);
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('parent_error_value')).value.preview, '1');
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

tests.add('errors survive a parent script calling a child script which awaits a failing module', async function(assert) {
  const parent = path.join(folder, 'async parent.jsl');
  const child = path.join(folder, 'async child.jsl');
  const module = path.join(folder, 'async module.js');
  fs.writeFileSync(module, "module.exports = async function asyncModuleFailure() {\n  await Promise.resolve();\n  throw new RangeError('async module failure');\n};");
  fs.writeFileSync(child, 'var async_invoke = require(' + JSON.stringify(module) + ');\nawait async_invoke();');
  fs.writeFileSync(parent, '\nawait run(' + JSON.stringify(child) + ', undefined, true, true);');
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('run_file', { path: parent });
  const details = result.result.error_details;
  assert.equal(details.name, 'RangeError');
  assert.equal(details.location.path, module);
  assert.equal(details.location.line, 3);
  assert.ok(details.frames.some(frame => frame.path === child && frame.line === 2), JSON.stringify(details));
  assert.ok(details.frames.some(frame => frame.path === parent && frame.line === 2), JSON.stringify(details));
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

tests.add('DevTools native REPL has await and persistent let, but its lexical bindings are not workspace properties', async function(assert) {
  const native = async source => {
    const code = 'await require("electron").ipcRenderer.invoke("JSLAB_TEST_NATIVE_REPL", ' + JSON.stringify(source) + ')';
    const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(code + ';');
    return result.value.preview;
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
  assert.ok((await native('let native_repl_probe = await Promise.resolve(41); native_repl_probe + 1')).includes('42'));
  assert.ok((await native('let native_repl_probe = 7; native_repl_probe')).includes('7'));
  assert.ok((await native('Object.hasOwn(globalThis, "native_repl_probe")')).includes('false'));
  assert.ok((await native('delete globalThis.native_repl_probe; native_repl_probe')).includes('7'));
}, { tags: ['integration', 'eval'], timeout_ms: 30000 });

tests.add('object literals and blocks preserve source columns and do not require artificial parentheses', async function(assert) {
  assert.ok((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('{ value: 42 }')).value.preview.includes('42'));
  assert.equal((await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated('{ let block_local = 7; } typeof block_local;')).value.preview, "'undefined'");
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.call('evaluate_code', { code: '{ value: missing_object_value }' });
  assert.equal(result.result.error_details.location.line, 1);
  assert.equal(result.result.error_details.location.column, 10);
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

tests.add('a detached timer thenable reports the original rejection without rereading its getter', async function(assert) {
  const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
  const first = await helper.call('evaluate_code', { code: '\nmissing_before_timer;' });
  assert.equal(first.result.error_details.location.line, 2);
  await helper.evaluated('jsl.clear(); true;');
  const script = path.join(folder, 'detached thenable.jsl');
  fs.writeFileSync(script, `var timer_then_reads = 0;
setTimeout(() => ({
  get then() {
    if(++timer_then_reads > 1) throw Error('then read twice');
    return (_resolve, reject) => reject(Error('timer thenable sentinel'));
  }
}), 25);`);
  const setup = await helper.call('run_file', { path: script });
  assert.equal(setup.result.success, true);
  await new Promise(resolve => setTimeout(resolve, 150));
  try {
    await helper.until(async () => {
      const result = await helper.evaluated('jsl.last_error_details?.location?.path === ' + JSON.stringify(script));
      return result.value.preview === 'true';
    }, 'Detached thenable error was not reported.');
  } catch(error) {
    const diagnostic = await helper.evaluated(`JSON.stringify({ reads: timer_then_reads,
      location: jsl.last_error_details?.location, message: jsl.last_error_details?.message,
      pending_timers: jsl.started_timeouts.size })`);
    throw new Error(error.message + ' ' + diagnostic.value.preview, { cause: error });
  }
  const checked = await helper.evaluated(`timer_then_reads === 1 && jsl.last_error_details.location.line === 5 &&
    jsl.last_error_details.message === 'timer thenable sentinel'`);
  assert.equal(checked.value.preview, 'true');
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'errors'], timeout_ms: 30000 });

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
}, { tags: ['integration', 'errors'], timeout_ms: 60000 });

tests.add('workspace clear settles saved waits in the same evaluation', async function(assert) {
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`
    await (async () => {
      const registrations = jsl.cleanup_registry.length;
      const saved = waitSeconds(60);
      waitSeconds(60);
      const one_registration = jsl.cleanup_registry.length === registrations + 1;
      let stale = false;
      void (async () => {
        try { await saved; } catch(error) {}
        stale = true;
      })();
      jsl.clear();
      let deadline;
      const timeout = new jsl._Promise(resolve => { deadline = jsl._setTimeout(() => resolve('timeout'), 1000); });
      const status = await jsl._Promise.race([saved.catch(error => error.name), timeout]);
      jsl._clearTimeout(deadline);
      await new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
      return one_registration && status === 'AbortError' && !stale;
    })();
  `);
  assert.equal(result.value.preview, 'true');
  assert.equal(result.output.some(item => item.type === 'error'), false);
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('workspace clear settles a pending parallel range and allows a new pool', async function(assert) {
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`await (async () => {
    const runtime = jsl;
    const NativePromise = runtime._Promise;
    const pool = runtime.inter.parallel;
    const range = pool.parfor(0, 3, 1, 2, {}, null, () => new Promise(() => {}));
    const outcome = range.then(() => false, error => error.message === 'Parallel worker pool terminated.');
    runtime.clear();
    let timer;
    try {
      const settled = await NativePromise.race([
        outcome, new NativePromise(resolve => { timer = runtime._setTimeout(() => resolve(false), 1000); })
      ]);
      return settled && await pool.run({}, null, [6], value => value * 7) === 42;
    } finally {
      runtime._clearTimeout(timer);
      pool.terminate();
    }
  })();`);
  assert.equal(result.value.preview, 'true');
}, { tags: ['integration', 'debugger', 'parallel'], timeout_ms: 30000 });

tests.add('workspace clear terminates the private space search pool during worker startup', async function(assert) {
  const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`await (async () => {
    const runtime = jsl;
    const search = spaceSearch();
    const workers = runtime.inter.execution.workers;
    const before = workers.size;
    const registrations = runtime.cleanup_registry.length;
    const pending = search.runParallel([[0, 4]], [[2]], {}, () => new Promise(() => {}), point => point[0] > 2);
    const started = workers.size > before && runtime.cleanup_registry.length === registrations + 1;
    const outcome = pending.then(() => false, error => error.message === 'Parallel worker pool terminated.');
    runtime.clear();
    let timer;
    try {
      const settled = await runtime._Promise.race([outcome,
        new runtime._Promise(resolve => { timer = runtime._setTimeout(() => resolve(false), 1000); })]);
      return started && settled && workers.size === 0 && runtime.cleanup_registry.length === 0;
    } finally {
      runtime._clearTimeout(timer);
    }
  })();`);
  assert.equal(result.value.preview, 'true');
}, { tags: ['integration', 'debugger', 'parallel'], timeout_ms: 30000 });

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

tests.add('saved render callbacks restart after workspace clear and Leaflet reuses its view', async function(assert) {
  const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
  const result = await helper.evaluated(`
    await (async () => {
      const calls = [];
      const update = debounceInOut(value => calls.push(value), 5);
      update('leading');
      update('obsolete');
      jsl.clear();
      update('new');
      update('latest');
      await waitMSeconds(20);
      const map = await webmap('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
      const wid = map.wid;
      try {
        const original = map.leaflet_obj;
        await Promise.all([map.createWindow(), map.createWindow()]);
        const marker = map.addMarker(44.8, 20.1);
        marker.setPosition(44.9, 20.2);
        return map.wid === wid && map.leaflet_obj === original && marker.lat === 44.9 &&
          calls.join('|') === 'leading|new|latest';
      } finally {
        await jsl.inter.windows.closeWindow(wid);
      }
    })();
  `);
  assert.equal(result.value.preview, 'true');
  assert.equal(result.output.some(item => item.type === 'error'), false);
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

tests.add('a saved figure does not operate on a closed window', async function(assert) {
  const helper = PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER;
  const result = await helper.evaluated(`
    await (async () => {
      figure();
      const saved_figure = gcf();
      await saved_figure.ready;
      await saved_figure.close();
      return await saved_figure.setSize(300, 200) === false && await saved_figure.focus() === false;
    })();
  `);
  assert.equal(result.value.preview, 'true');
  assert.equal(result.output.some(item => item.type === 'error'), false);
}, { tags: ['integration', 'debugger'], timeout_ms: 30000 });

if(global.__JSLAB_DEBUGGER_TEST__.sandbox_suite) {
  tests.add('existing sandbox suite passes inside the real JSLAB runtime', async function(assert) {
    const result = await PRDC_JSLAB_BACKEND_TESTS_DEBUGGER_INTEGRATION_TEST_HELPER.evaluated(`await (async () => {
      const previous = globalThis.process_arguments;
      globalThis.process_arguments = ['node', ${JSON.stringify('--test-report-dir=' + folder)}, '--test-report-history=false'];
      try {
        const { PRDC_JSLAB_TESTER } = jsl._require(jsl.app_path + '/js/other-shared/tester');
        const summary = await new PRDC_JSLAB_TESTER('sandbox').runTests();
        return [summary.passed, summary.failed, summary.total];
      } finally {
        globalThis.process_arguments = previous;
      }
    })();`);
    const [passed, failed, total] = JSON.parse(result.value.preview);
    if(failed) {
      const report = JSON.parse(fs.readFileSync(path.join(folder, 'test-report-sandbox.json'), 'utf8'));
      console.error(report.tests.filter(test => test.status === 'failed'));
    }
    assert.equal(failed, 0);
    assert.ok(total > 0, 'Sandbox runner did not execute any tests.');
    console.log('Sandbox suite:', { passed, failed, total });
  }, { tags: ['integration', 'debugger'], timeout_ms: 180000 });
}
