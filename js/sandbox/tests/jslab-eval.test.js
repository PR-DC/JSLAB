/**
 * @file JSLAB eval submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();


tests.add('the live evaluator reports both detached errors and rejections', async function(assert) {
  const token = jsl.inter.execution.current;
  setTimeout(() => { throw Error('GUI detached throw'); }, 0);
  await assert.waitFor(() => jsl.last_error_details?.message === 'GUI detached throw', 'uncaught timer error reported');
  void jsl._Promise.reject(Error('GUI detached rejection'));
  await assert.waitFor(() => jsl.last_error_details?.message === 'GUI detached rejection', 'detached rejection reported');
  assert.equal(jsl.inter.execution.current, token);
}, { tags: ['command-window', 'runtime-evaluator'], expected_command_errors: [
  /^Error: GUI detached throw(?:\n|$)/, /^Error: GUI detached rejection(?:\n|$)/
] });

if(globalThis.gui_test_app) tests.add('a detached timer thenable preserves its script line and reads the getter once', async function(assert) {
  const command = PRDC_JSLAB_GUI_TESTER;
  const { main } = gui_test_app;
  const filename = gui_test_app.scriptPath('gui-detached-thenable.jsl');
  const file = JSON.stringify(filename);
  const source = `var gui_detached_then_reads = 0;
var gui_detached_timer_release;
var gui_detached_timer_gate = new Promise(resolve => { gui_detached_timer_release = resolve; });
setTimeout(async () => {
  await gui_detached_timer_gate;
  return { get then() {
    if(++gui_detached_then_reads > 1) throw Error('GUI detached then getter read twice');
    return (_resolve, reject) => reject(Error('GUI detached timer thenable'));
  } };
}, 0);`;
  try {
    await command.runCommand(main, `writeFile(${file}, ${JSON.stringify(source)}); await run(${file}, undefined, true, true);`,
      'gui-detached-thenable-scheduled');
    await command.runWorkspaceTest({
      name: 'release the earlier timer while a new Command Window evaluation is active',
      fun: async function(assert, filename) {
        const execution = jsl.inter.execution.current;
        gui_detached_timer_release();
        const report = await assert.waitFor(() => {
          const details = jsl.last_error_details;
          return details?.message === 'GUI detached timer thenable' && details;
        }, 'the thenable rejection reaches the Command Window');
        assert.equal(report.location.path, filename);
        assert.equal(report.location.line, 8);
        assert.equal(gui_detached_then_reads, 1);
        assert.equal(jsl.inter.execution.current, execution);
      }
    }, assert, filename);
  } finally {
    await command.runCommand(main, `globalThis.gui_detached_timer_release?.(); deleteFile(${file}); delete globalThis.gui_detached_timer_release;
      delete globalThis.gui_detached_timer_gate; delete globalThis.gui_detached_then_reads;`, 'gui-detached-thenable-cleaned');
  }
}, { tags: ['gui', 'runtime-evaluator', 'detached-timer-thenable'],
  expected_command_errors: [/^Error: GUI detached timer thenable(?:\n|$)/] });


tests.add('workspace expressions resolve while idle without starting a command lifecycle', async function(assert) {
  const { eval: evaluator, execution } = jsl.inter;
  const previous_ans = jsl.context.ans;
  const sequence = execution.sequence;
  assert.equal(execution.current, null);
  assert.equal(await evaluator.evalString('(3 + 4)'), 7);
  assert.equal(jsl.context.ans, previous_ans);
  assert.equal(execution.current, null);
  assert.equal(execution.sequence, sequence);
  assert.equal(evaluator.source_codes.at(-1), '(3 + 4)');
}, { tags: ['command-window', 'runtime-evaluator'], detached: true });

tests.add('detached rejections report falsy reasons without finishing the Command Window evaluation', async function(assert) {
  const token = jsl.inter.execution.current;
  for(const reason of [undefined, null, 0, false, 'GUI detached falsy test']) {
    void jsl._Promise.reject(reason);
    await assert.waitFor(() => jsl.last_error_details?.message === String(reason), 'detached reason ' + String(reason));
    assert.equal(jsl.inter.execution.current, token);
  }
}, { tags: ['command-window', 'runtime-evaluator'], expected_command_errors: [
  /^ThrownValue: undefined(?:\n|$)/, /^ThrownValue: null(?:\n|$)/, /^ThrownValue: 0(?:\n|$)/,
  /^ThrownValue: false(?:\n|$)/, /^ThrownValue: GUI detached falsy test(?:\n|$)/
] });


tests.add('detached errors stop reporting when the live workspace clears during formatting', async function(assert) {
  const { execution, eval: evaluator } = jsl.inter;
  const previous = jsl.last_error_details;
  const generation = execution.generation;
  const failure = Error('Retired callback failed during formatting');
  let reads = 0;
  Object.defineProperty(failure, 'stack', { get() {
    if(++reads === 1) execution.clearWorkspaceResources();
    return 'Error: Retired callback failed during formatting';
  } });
  assert.equal(await evaluator.reportAsyncError(failure), undefined);
  assert.ok(reads > 0);
  assert.ok(execution.generation > generation);
  assert.equal(jsl.last_error_details, previous);

  const details = await evaluator.reportAsyncError(Error('GUI reporting after workspace clear'));
  assert.equal(details.message, 'GUI reporting after workspace clear');
  assert.equal(jsl.last_error_details.message, details.message);
}, { tags: ['command-window', 'runtime-evaluator-races'],
  expected_command_errors: [/^Error: GUI reporting after workspace clear(?:\n|$)/] });


tests.add('a detached error reporter failure cannot create another unhandled rejection', function(assert, fixtures) {
  return PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'a detached error reporter failure cannot create another unhandled rejection',
    workspace_fixture: fixtures['workspace-observation'],
    fun: async function(assert, observe) {
      const { execution, env } = jsl.inter;
      const token = execution.current;
      const diagnostics = [];
      const former_details = jsl.last_error_details;
      const formatting_error = Error('GUI detached stack split failed');
      const publish_error = Error('GUI detached delivery failed');
      const raw = 'GUI stack processing fault';
      const rejection = Error('GUI detached formatting probe');
      Object.defineProperty(rejection, 'stack', { value: raw });
      observe(String.prototype, 'split', function(proceed) {
        if(String(this) === raw) throw formatting_error;
        return proceed();
      });
      observe(jsl._console, 'error', (proceed, ...args) => {
        diagnostics.push(args);
        return proceed();
      });

      void jsl._Promise.reject(rejection);
      await assert.waitFor(() => diagnostics.length === 1, 'the fallback diagnostic for stack formatting');
      assert.equal(diagnostics[0][0], rejection);
      assert.equal(diagnostics[0][1], formatting_error);
      assert.equal(jsl.last_error_details, former_details);

      const thrown = Error('GUI detached publishing probe');
      if(typeof jsl.emitRuntimeMessage === 'function') {
        observe(jsl, 'emitRuntimeMessage', (proceed, message, level) => {
          if(level === 'error' && message.startsWith('Error: GUI detached publishing probe')) throw publish_error;
          return proceed();
        });
      } else {
        const { ipcRenderer } = require('electron');
        observe(ipcRenderer, 'send', (proceed, channel, action, message) => {
          if(channel === 'MainWindow' && action === 'error' && String(message).includes('GUI detached publishing probe')) {
            throw publish_error;
          }
          return proceed();
        });
      }
      setTimeout(() => { throw thrown; }, 0);
      await assert.waitFor(() => diagnostics.length === 2, 'the fallback diagnostic for failed delivery');
      assert.equal(diagnostics[1][0], thrown);
      assert.equal(diagnostics[1][1], publish_error);
      assert.equal(env._formatting_error, false);
      assert.equal(env._detached_error, false);
      assert.equal(execution.current, token);
      const details = await jsl.inter.eval.reportAsyncError(Error('GUI detached reporter recovered'));
      assert.equal(details.message, 'GUI detached reporter recovered');
      assert.equal(diagnostics.length, 2);
    }
  }, assert);
}, { tags: ['gui', 'runtime-evaluator'], gui_overrides: ['workspace-observation'],
  expected_command_errors: [/^Error: GUI detached reporter recovered(?:\n|$)/] });

tests.add('the evaluator rejects the runtime identifier in a nested declaration pattern', function(assert) {
  const { eval: evaluator } = jsl.inter;
  const identifier = jsl.internal_jsl_identifier || 'jsl';
  const code = 'const { values: [safe_value, ' + identifier + '] } = { values: [1, 2] };';
  assert.throws(() => evaluator.rewriteCode(code, false),
    error => error.name === 'JslabError' && error.message.includes(identifier));
  assert.equal(Object.hasOwn(jsl.context, 'safe_value'), false);
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('transformPatternToContext maps identifiers to the live runtime context', function(assert) {
  const { eval: evaluator, env } = jsl.inter;
  const identifier = jsl.internal_jsl_identifier || 'jsl';
  const builders = env.recast.types.builders;
  const out = evaluator.transformPatternToContext(builders.identifier('alpha'), builders, identifier);
  assert.equal(out.type, 'MemberExpression');
  assert.equal(out.object.type, 'MemberExpression');
  assert.equal(out.object.object.name, identifier);
  assert.equal(out.object.property.name, 'context');
  assert.equal(out.property.name, 'alpha');
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('rewriteMemberExpressionRoot preserves nested property names', function(assert) {
  const { eval: evaluator, env } = jsl.inter;
  const ast = env.recast.parse('obj.deep.value = 1;');
  const left = ast.program.body[0].expression.left;
  const identifier = env.recast.types.builders.identifier;
  evaluator.rewriteMemberExpressionRoot(left, node => identifier('ctx_' + node.name));
  assert.equal(left.object.object.name, 'ctx_obj');
  assert.equal(left.object.property.name, 'deep');
  assert.equal(left.property.name, 'value');
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('getFunctionBody extracts a function entered in the Command Window', function(assert) {
  const { eval: evaluator } = jsl.inter;
  function sampleFunction() {
    const x = 4;
    return x + 2;
  }

  const body = evaluator.getFunctionBody(sampleFunction);
  assert.ok(typeof body === 'string' && /return\s+x\s*\+\s*2/.test(body));
  assert.equal(evaluator.getFunctionBody(42), undefined);
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('top-level declarations assigned by the live evaluator persist in the workspace', async function(assert) {
  const { eval: evaluator } = jsl.inter;
  try {
    const code = 'var gui_eval_alpha = 5; gui_eval_alpha;';
    const compiled = evaluator.rewriteCode(code, false);
    assert.ok(/\.context\.gui_eval_alpha\s*=\s*5/.test(compiled.code));
    assert.ok(/return\s+gui_eval_alpha/.test(compiled.code));
    assert.equal(await evaluator.evalString(code), 5);
    assert.equal(jsl.context.gui_eval_alpha, 5);
  } finally {
    delete jsl.context.gui_eval_alpha;
  }
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('live source records keep mappings and inline source text', function(assert) {
  const { eval: evaluator } = jsl.inter;
  const code = 'var gui_mapped_value = 17;\ngui_mapped_value;';
  const compiled = evaluator.rewriteCode(code);
  const encoded = compiled.code.split('sourceMappingURL=data:application/json;base64,')[1];
  const inline = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), char => char.charCodeAt(0))));
  assert.deepEqual(inline.sourcesContent.map(text => text.replace(/\r\n/g, '\n')), [code]);
  const { map, url } = compiled.debug_source;
  assert.equal(map.sourcesContent, undefined);
  assert.equal(map.mappings, inline.mappings);
  assert.deepEqual(map.sources, inline.sources);
  assert.equal(evaluator.debug_sources.get(url).map, map);
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('live edit previews produce source maps without retaining drafts', function(assert) {
  const { eval: evaluator } = jsl.inter;
  const code = 'var gui_source_draft = 1;';
  const original = evaluator.rewriteCode(code).debug_source;
  const records = [...evaluator.debug_sources.keys()];
  const paths = evaluator.source_urls.size;
  for(let draft = 2; draft < 12; draft++) {
    const preview = evaluator.rewriteCode('var gui_source_draft = ' + draft + ';', false);
    assert.ok(preview.debug_source.map.mappings.length);
    assert.ok(preview.code.includes('//# sourceURL=' + preview.debug_source.url));
  }
  assert.deepEqual([...evaluator.debug_sources.keys()], records);
  assert.equal(evaluator.source_urls.size, paths);
  assert.equal(evaluator.rewriteCode(code).debug_source.url, original.url);
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('Workspace evaluation preserves synchronous calls, generators, classes and labeled control flow', function(assert) {
  function twice(value) { return value * 2; }
  function* values() { yield 2; yield 3; }
  function branch(value) {
    if(value) return 7;
    else return 9;
  }

  class Counter {
    static factor = 2;
    #value = 1;

    increment(amount) { return this.#value += amount; }
    get value() { return this.#value; }
    static double(value) { return value * this.factor; }
  }

  let total = 0;
  outer: for(let row = 0; row < 4; row++) {
    for(let column = 0; column < 4; column++) {
      if(column === 2) continue outer;
      total++;
    }
  }
  assert.equal(total, 8);
  assert.equal(twice.length, 1);
  assert.equal(twice(4), 8);
  assert.deepEqual([1, 2].map(twice), [2, 4]);
  assert.deepEqual(Array.from(values()), [2, 3]);
  assert.deepEqual([branch(true), branch(false)], [7, 9]);
  const counter = new Counter();
  assert.deepEqual([counter.increment(3), counter.value, Counter.double(4)], [4, 4, 8]);
}, { tags: ['command-window', 'runtime-evaluator'] });

tests.add('block-scoped updates stay local in the live evaluator', async function(assert) {
  const { eval: evaluator } = jsl.inter;
  const code = 'if(true){ let gui_eval_local = 0, positives = 0; gui_eval_local++; positives++; }';
  const compiled = evaluator.rewriteCode(code, false);
  assert.ok(/let gui_eval_local = 0, positives = 0/.test(compiled.code));
  assert.ok(!/\.context\.gui_eval_local\+\+/.test(compiled.code));
  assert.ok(/gui_eval_local\+\+/.test(compiled.code));
  await evaluator.evalString(code);
  assert.equal(Object.hasOwn(jsl.context, 'gui_eval_local'), false);
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('the live evaluator rewrites top-level imports into workspace assignments', function(assert) {
  const { eval: evaluator } = jsl.inter;
  const compiled = evaluator.rewriteCode('import { join as gui_join } from "path"; gui_join("a", "b");', false);
  assert.ok(/\.context\.gui_join\s*=/.test(compiled.code));
  assert.ok(/require\((['"])path\1\)\.join/.test(compiled.code));
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('the live evaluator rejects declarations of its runtime identifier', function(assert) {
  const { eval: evaluator } = jsl.inter;
  const identifier = jsl.internal_jsl_identifier || 'jsl';
  assert.throws(() => evaluator.rewriteCode('let ' + identifier + ' = 1;', false),
    error => error.name === 'JslabError' && error.message.includes(identifier));
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('The Command Window reports an error and preserves the workspace for the next command', async function(assert) {
  const command = PRDC_JSLAB_GUI_TESTER;
  const { main } = gui_test_app;
  const row = '#workspace .row[variable="gui_eval_saved_after_error"]';
  try {
    await command.runCommand(main, 'var gui_eval_saved_after_error = 42;', 'gui-evaluator-value-ready');
    await main.waitVisible(row);
    await main.evaluate(row => { document.querySelector(row).dataset.guiEvalSaved = 'true'; }, row);
    await command.submitCommand(main,
      'throw Object.assign(new Error("GUI evaluator custom error"), { name: "JslabError" });');
    await main.waitFor(() => !win_main.evaluating && [...document.querySelectorAll('#command-window-messages .error')]
      .some(node => node.textContent.includes('GUI evaluator custom error')), 'rendered evaluator error');
    assert.equal(await main.evaluate(row => document.querySelector(row)?.dataset.guiEvalSaved, row), 'true');
    await command.runWorkspaceTest({ name: 'read the saved value in the next command', fun: function(assert) {
      assert.equal(gui_eval_saved_after_error, 42);
    } }, assert);
  } finally {
    await command.runCommand(main, 'delete globalThis.gui_eval_saved_after_error;', 'gui-evaluator-value-cleaned');
  }
}, { tags: ['gui', 'runtime-evaluator'], expected_command_errors: [/^(?:JslabError: )?GUI evaluator custom error(?:\n|$)/] });


tests.add('the live source-map consumer recovers the original line', async function(assert) {
  const { eval: evaluator } = jsl.inter;
  const compiled = evaluator.rewriteCode('let probe = 1;\nprobe += 41;', false);
  const generated = compiled.code.split('\n');
  const index = generated.findIndex(row => row.includes('probe += 41'));
  assert.ok(index > 0);
  const point = await evaluator.getOriginalPosition(compiled.debug_source.map, index + 1, generated[index].indexOf('41'));
  assert.equal(point.line, 2);
  assert.equal(point.column, 9);
  assert.equal(point.source, compiled.debug_source.map.sources[0]);
}, { tags: ['command-window', 'runtime-evaluator'] });


tests.add('running a selected line restores the live script context', async function(assert, directory) {
  const { eval: evaluator } = jsl.inter;
  const file = pathJoin(directory, 'selected-line.jsl');
  const previous = [jsl.current_script, jsl.jsl_file_name];
  assert.ok(writeFile(file, [
    'throw Error("First script line ran");',
    'globalThis.gui_eval_script_name = jsl.jsl_file_name; 42;',
    'throw Error("Last script line ran");'
  ].join('\n')) !== false);
  try {
    assert.equal(await evaluator.runScript(file, 2), 42);
    assert.equal(jsl.context.gui_eval_script_name, 'selected-line.jsl');
    assert.deepEqual([jsl.current_script, jsl.jsl_file_name], previous);
  } finally {
    delete jsl.context.gui_eval_script_name;
  }
}, { tags: ['command-window', 'runtime-evaluator'], workspace_directory: {} });


tests.add('a late script cannot restore its file name over the next Command Window evaluation', async function(assert) {
  const { main, scriptPath } = gui_test_app;
  const retired = scriptPath('gui-evaluator-retired.jsl');
  const current = scriptPath('gui-evaluator-current.jsl');
  const retired_source = 'await new jsl._Promise(resolve => { globalThis.gui_retired_script_release = resolve; });\n41;';
  const current_source = [
    'gui_retired_script_release();',
    'const retired_value = await gui_retired_script_result;',
    '[jslFileName(), retired_value];'
  ].join('\n');
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(writeFile(' + JSON.stringify(retired) + ', ' + JSON.stringify(retired_source) + ') === false || ' +
      'writeFile(' + JSON.stringify(current) + ', ' + JSON.stringify(current_source) + ') === false) ' +
      'throw Error("Could not create evaluator scripts");', 'gui-evaluator-scripts-written');
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'start a real deferred script', fun: async function(assert, file) {
      globalThis.gui_retired_script_result = jsl.inter.eval.runScript(file);
      await assert.waitFor(() => typeof globalThis.gui_retired_script_release === 'function', 'retired script is awaiting release');
      assert.equal(jslFileName(), 'gui-evaluator-retired.jsl');
    } }, assert, retired);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'complete retired script while evaluating a new file', fun: async function(assert, file) {
      const previous = jsl.current_script;
      assert.deepEqual(await jsl.inter.eval.runScript(file), ['gui-evaluator-current.jsl', 41]);
      assert.equal(jsl.current_script, previous);
    } }, assert, current);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'globalThis.gui_retired_script_release?.();',
      'delete globalThis.gui_retired_script_release; delete globalThis.gui_retired_script_result;',
      'for(const file of ' + JSON.stringify([retired, current]) + ') if(existFile(file)) deleteFile(file);'
    ].join('\n'), 'gui-evaluator-scripts-removed');
  }
}, { tags: ['gui', 'runtime-evaluator-races'], timeout_ms: 30000 });


tests.add('source preparation stops before rewriting a replaced command', async function(assert) {
  const { execution, eval: evaluator } = jsl.inter;
  const sequence = evaluator.debug_script_sequence;
  const sources = evaluator.source_codes.length;
  const old = evaluator.evalString('40 + 2');
  const replacement = execution.begin();
  try {
    await assert.rejects(old, /Execution interrupted/);
    assert.equal(evaluator.source_codes.length, sources);
    assert.equal(evaluator.debug_script_sequence, sequence);
    assert.equal(execution.current.id, replacement.id);
  } finally {
    execution.finish(replacement);
  }
}, { tags: ['command-window', 'runtime-evaluator'], detached: true, gui_requires: ['asynchronous-source-preparation'] });

tests.add('invalid script selections report the range and preserve script context', async function(assert, directory) {
  const { eval: evaluator } = jsl.inter;
  const file = pathJoin(directory, 'invalid-range.jsl');
  const previous = [jsl.current_script, jsl.jsl_file_name];
  assert.ok(writeFile(file, 'throw Error("An invalid script selection executed");\n42;') !== false);
  await assert.rejects(evaluator.runScript(file, [2, 5]), /@runScript:/);
  assert.deepEqual([jsl.current_script, jsl.jsl_file_name], previous);
  assert.equal(await evaluator.runScript(file, 5), false);
  assert.deepEqual([jsl.current_script, jsl.jsl_file_name], previous);
}, { tags: ['command-window', 'runtime-evaluator'], workspace_directory: {}, expected_command_errors: [/^Error: @runScript:/] });


tests.add('evalCodeFromMain returns structured values and failures for automation', async function(assert) {
  const { eval: evaluator } = jsl.inter;
  const value = await evaluator.evalCodeFromMain('6 * 7', false);
  assert.deepEqual(value, { success: true, value: 42 });
  assert.equal(jsl.context.ans, 42);

  const result = await evaluator.evalCodeFromMain('throw Error("GUI evaluator structured failure");', false);
  assert.equal(result.success, false);
  assert.ok(result.error.startsWith('Error: GUI evaluator structured failure'));
  assert.equal(result.error_details.message, 'GUI evaluator structured failure');
  assert.deepEqual(result.error_details.cleanup_errors, []);
}, { tags: ['command-window', 'runtime-evaluator', 'automation'], detached: true,
  expected_command_errors: [/^Error: GUI evaluator structured failure(?:\n|$)/] });

tests.add('formatting a failed command cannot cancel a newer evaluation', async function(assert) {
  const { execution, eval: evaluator } = jsl.inter;
  const previous_error = jsl.last_error_details;
  const startFailure = top_level => {
    let format;
    const formatting = new jsl._Promise(resolve => { format = resolve; });
    const error = Error('GUI retired command failure');
    Object.defineProperty(error, 'stack', { get() {
      format();
      return 'Error: GUI retired command failure\n    at fixture (evaluator-race.jsl:1:1)';
    } });
    globalThis.gui_retired_eval_error = error;
    const code = 'throw gui_retired_eval_error;';
    const result = top_level ? evaluator.evalCodeFromMain(code, false) : jsl._Promise.resolve().then(async () => {
      const token = execution.begin();
      try {
        await evaluator.evalString(code);
      } catch(error) {
        return evaluator.onEvalError(error, token);
      } finally {
        execution.finish(token);
      }
    });
    return { formatting, result };
  };

  try {
    const previous = startFailure(false);
    await previous.formatting;
    let complete_replacement;
    globalThis.gui_replacement_eval_gate = new jsl._Promise(resolve => { complete_replacement = resolve; });
    const replacement = evaluator.evalCodeFromMain('await gui_replacement_eval_gate;', false);
    const replacement_id = execution.current.id;
    try {
      assert.equal(await previous.result, undefined);
      assert.equal(execution.current.id, replacement_id);
      assert.equal(execution.valid(execution.current), true);
      assert.equal(jsl.last_error_details, previous_error);
    } finally {
      complete_replacement(42);
      assert.deepEqual(await replacement, { success: true, value: 42 });
    }

    const stopped = startFailure(true);
    await stopped.formatting;
    assert.equal((await execution.interrupt(execution.current.id)).success, true);
    assert.equal((await stopped.result).interrupted, true);
    assert.equal(jsl.last_error_details, previous_error);

    let cleanups = 0;
    jsl.addForCleanup({}, () => { cleanups++; });
    const current = await evaluator.evalCodeFromMain('throw Error("GUI current command failure");', false);
    assert.equal(current.success, false);
    assert.equal(current.error_details.message, 'GUI current command failure');
    assert.deepEqual(current.error_details.cleanup_errors, []);
    assert.equal(cleanups, 1);
    assert.equal(execution.current, null);
  } finally {
    if(execution.current) await execution.interrupt(execution.current.id);
    delete globalThis.gui_retired_eval_error;
    delete globalThis.gui_replacement_eval_gate;
  }
}, { tags: ['command-window', 'runtime-evaluator-races'], detached: true,
  expected_command_errors: [/^Error: GUI current command failure(?:\n|$)/] });

tests.add('evalCodeFromMain reports syntax errors before returning a failed result', async function(assert) {
  const { eval: evaluator } = jsl.inter;
  const result = await evaluator.evalCodeFromMain('var = ;', false, 'gui-evaluator-syntax.jsl');
  assert.equal(result.success, false);
  assert.ok(result.error.includes('Unexpected token'));
  assert.equal(result.error_details.kind, 'syntax');
  assert.equal(result.error_details.location.path, 'gui-evaluator-syntax.jsl');
}, { tags: ['command-window', 'runtime-evaluator', 'automation'], detached: true,
  expected_command_errors: [/^SyntaxError:.*Unexpected token[^\n]*\n[\s\S]*gui-evaluator-syntax\.jsl/] });

exports.MODULE_TESTS = tests;
