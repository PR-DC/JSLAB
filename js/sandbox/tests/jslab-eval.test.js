/**
 * @file JSLAB eval submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for jslab eval test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER {

  /**
   * Creates eval harness.
   * @param {Object} [options] Options.
   * @returns {Object}
   */
  static createEvalHarness(options = {}) {
    var event_handlers = {};
    var env_errors = [];
    var internal_errors = [];
    var logs = [];

    var jsl = {
      ready: options.ready !== false,
      context: {
        addEventListener: function(name, handler) {
          event_handlers[name] = handler;
        }
      },
      inter: {
        config: {
          DEBUG_PRE_TRANSFORMED_CODE: false,
          DEBUG_TRANSFORMED_CODE: false
        },
        lang: {
          string: function(id) {
            return 'LANG_' + id;
          }
        },
        env: {
          recast: recast,
          babel_parser: babel_parser,
          error: function(message) {
            env_errors.push(message);
          },
          errorInternal: function(message) {
            internal_errors.push(message);
          },
          showAns: function() {},
          pathBaseName: function(p) {
            return p.split(/[\\/]/).pop();
          },
          readFileSync: function() {
            return false;
          },
          SourceMapConsumer:

/**
 * Class for anonymous fixture.
 */
class {

  /**
   * Initializes the instance.
   * @param {*} map Map.
   */
  constructor(map) {
    this.map = map;
  }

  /**
   * Maps a generated source location to the original source.
   * @param {*} position Position.
   * @returns {Object}
   */
  originalPositionFor(position) {
    return {
      line: position.line - 1,
      column: position.column - 1,
    };
  }

  /**
   * Releases resources owned by the instance.
   * @returns {void}
   */
  destroy() {}
}
        },
        prettyPrint: function(value) {
          return String(value);
        }
      },
      _console: {
        log: function() {
          logs.push(Array.from(arguments));
        }
      },
      onEvaluating: function() {},
      onEvaluated: function() {},
      onStatsChange: function() {},
      savePreviousWorkspace: function() {},
      loadPreviousWorkspace: function() {},
      pathResolve: function(p) {
        return p;
      },
      _eval: async function(code) {
        return code;
      },
      current_script: 'script.jsl',
      jsl_file_name: 'script.jsl'
    };

    if(options.runtime_identifier) {
      jsl.internal_jsl_identifier = options.runtime_identifier;
    }

    var eval_module = new PRDC_JSLAB_EVAL(jsl);
    return { eval_module, jsl, event_handlers, env_errors, internal_errors, logs };
  }
}


const recast = require('recast');
const babel_parser = require('@babel/parser');
const { PRDC_JSLAB_EVAL } = require('../jslab-eval');
const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('constructor registers sandbox error event handlers', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  assert.ok(typeof harness.event_handlers.unhandledrejection === 'function');
  assert.ok(typeof harness.event_handlers.error === 'function');
}, { tags: ['unit', 'eval'] });

tests.add('workspace expressions resolve before the first command without starting a command lifecycle', async function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  let started = 0;
  let completed = 0;
  harness.jsl.context.ans = 17;
  harness.jsl.onEvaluating = () => {
    started++;
  };
  harness.jsl.onEvaluated = () => {
    completed++;
  };
  harness.jsl._eval = async function() {
    return 7;
  };
  assert.equal(await harness.eval_module.evalString('(3 + 4)'), 7);
  assert.equal(harness.jsl.context.ans, 17);
  assert.equal(started, 0);
  assert.equal(completed, 0);
  assert.deepEqual(harness.eval_module.source_codes, ['(3 + 4)']);
}, { tags: ['unit', 'eval'] });

tests.add('detached rejection reporting includes falsy reasons without finishing another evaluation', async function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  let completions = 0;
  harness.jsl.onEvaluated = () => {
    completions++;
  };
  for(const reason of [undefined, null, 0, false, 'detached failure']) {
    let prevented = false;
    const details = await harness.event_handlers.unhandledrejection({ reason,
      preventDefault() {
        prevented = true;
      } });
    assert.equal(prevented, true);
    assert.equal(details.message, String(reason));
  }
  assert.equal(completions, 0);
}, { tags: ['unit', 'eval', 'errors'] });

tests.add('detached errors stop reporting when their workspace changes during formatting', async function(assert) {
  const { eval_module, jsl, env_errors } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  const reported = [];
  const exceptions = [];
  const execution = jsl.inter.execution = {
    generation: 0,
    onAsyncError: details => reported.push(details.stack),
    debugger_runtime: { exception: error => exceptions.push(error.message) }
  };
  const current = jsl.last_error_details = { stack: 'Current workspace error' };
  let finish, started;
  const formatting = new Promise(resolve => { started = resolve; });
  eval_module.source_errors.describe = () => new Promise(resolve => { finish = resolve; started(); });
  const retired = eval_module.reportAsyncError(Error('Old callback failed'));
  await formatting;
  execution.generation++;
  finish({ stack: 'Retired callback stack' });
  assert.equal(await retired, undefined);
  assert.equal(jsl.last_error_details, current);
  assert.deepEqual(reported, []);
  assert.deepEqual(env_errors, []);
  assert.deepEqual(exceptions, ['Old callback failed']);

  let finish_interruption;
  jsl.inter.env._handleDetachedInterruption = () => new Promise(resolve => { finish_interruption = resolve; });
  eval_module.source_errors.describe = () => assert.fail('Retired callback entered the formatter');
  const interrupted = eval_module.reportAsyncError(Error('Callback retired before formatter'));
  execution.generation++;
  finish_interruption(false);
  assert.equal(await interrupted, undefined);
  assert.deepEqual(exceptions, ['Old callback failed']);

  delete jsl.inter.env._handleDetachedInterruption;
  let fail_format;
  const started_format = new Promise(resolve => { started = resolve; });
  eval_module.source_errors.describe = () => new Promise((_resolve, reject) => { fail_format = reject; started(); });
  const failed_format = eval_module.reportAsyncError(Error('Callback with retired formatting'));
  await started_format;
  execution.generation++;
  fail_format(Error('Retired formatter failed'));
  assert.equal(await failed_format, undefined);

  eval_module.source_errors.describe = async () => ({ stack: 'Current callback stack' });
  assert.deepEqual(await eval_module.reportAsyncError(Error('Current callback failed')), { stack: 'Current callback stack' });
  assert.deepEqual(reported, ['Current callback stack']);
  assert.deepEqual(env_errors, ['Current callback stack']);
}, { tags: ['unit', 'eval', 'errors'] });

tests.add('a detached error reporter failure cannot create another unhandled rejection', async function(assert) {
  const { eval_module, jsl, event_handlers } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  const diagnostics = [];
  jsl._console.error = (...args) => diagnostics.push(args);
  const formatting_error = Error('Source lookup failed');
  const publishing_error = Error('Error display closed');
  const rejection = Error('Timer callback failed');
  const thrown = Error('Window callback failed');

  eval_module.source_errors.describe = async () => { throw formatting_error; };
  assert.equal(await event_handlers.unhandledrejection({ reason: rejection }), undefined);
  eval_module.source_errors.describe = async () => ({ stack: 'Window callback stack' });
  jsl.inter.env.error = () => { throw publishing_error; };
  assert.equal(await event_handlers.error({ error: thrown }), undefined);

  assert.deepEqual(diagnostics, [[rejection, formatting_error], [thrown, publishing_error]]);
  assert.equal(jsl.inter.env._formatting_error, false);
  assert.equal(jsl.inter.env._detached_error, false);
}, { tags: ['unit', 'eval', 'errors'] });

tests.add('checkForbiddenPattern rejects forbidden identifiers in nested patterns', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  var pattern = {
    type: 'ObjectPattern',
    properties: [
      { type: 'Property', value: { type: 'Identifier', name: 'ok_name' } },
      {
        type: 'Property',
        value: {
          type: 'ArrayPattern',
          elements: [
            { type: 'Identifier', name: 'safe' },
            { type: 'Identifier', name: '__runtime' }
          ]
        }
      }
    ]
  };

  assert.throws(function() {
    harness.eval_module.checkForbiddenPattern(
      pattern,
      new Set(['__runtime']),
      harness.jsl.inter.lang
    );
  }, function(err) {
    return err && err.name === 'JslabError' && String(err.message).includes('__runtime');
  });
}, { tags: ['unit', 'eval'] });

tests.add('transformPatternToContext maps identifiers to jsl.context members', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness({ runtime_identifier: '__runtime' });
  var b = recast.types.builders;
  var out = harness.eval_module.transformPatternToContext(
    { type: 'Identifier', name: 'alpha' },
    b,
    '__runtime'
  );

  assert.equal(out.type, 'MemberExpression');
  assert.equal(out.object.type, 'MemberExpression');
  assert.equal(out.object.object.name, '__runtime');
  assert.equal(out.object.property.name, 'context');
  assert.equal(out.property.name, 'alpha');
}, { tags: ['unit', 'eval'] });

tests.add('rewriteMemberExpressionRoot rewrites only the root identifier', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  var ast = recast.parse('obj.deep.value = 1;');
  var left = ast.program.body[0].expression.left;

  harness.eval_module.rewriteMemberExpressionRoot(left, function(identifier) {
    return { type: 'Identifier', name: 'ctx_' + identifier.name };
  });

  assert.equal(left.object.object.name, 'ctx_obj');
  assert.equal(left.property.name, 'value');
}, { tags: ['unit', 'eval'] });

tests.add('getFunctionBody extracts function body text', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();

  function sampleFunction() {
    const x = 4;
    return x + 2;
  }

  var body = harness.eval_module.getFunctionBody(sampleFunction);
  assert.ok(typeof body === 'string' && body.includes('return x + 2;'));
  assert.equal(harness.eval_module.getFunctionBody(42), undefined);
}, { tags: ['unit', 'eval'] });

tests.add('rewriteCode rewrites top-level declarations into runtime context', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  var out = harness.eval_module.rewriteCode('var alpha = 5; alpha;');

  assert.ok(out && typeof out.code === 'string');
  assert.ok(out.code.startsWith('(async () => {'));
  assert.ok(/jsl\.context\.alpha\s*=\s*5/.test(out.code));
  assert.ok(/return\s+alpha/.test(out.code));
}, { tags: ['unit', 'eval'] });

tests.add('runtime source records keep mappings while the inline map keeps the source text', function(assert) {
  const { eval_module } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  const code = 'var mapped_value = 17;\nmapped_value;';
  const compiled = eval_module.rewriteCode(code);
  const encoded = compiled.code.split('sourceMappingURL=data:application/json;base64,')[1];
  const inline = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  assert.deepEqual(inline.sourcesContent.map(source => source.replace(/\r\n/g, '\n')), [code]);
  const { map, url } = compiled.debug_source;
  assert.equal(map.sourcesContent, undefined);
  assert.equal(map.mappings, inline.mappings);
  assert.deepEqual(map.sources, inline.sources);
  assert.equal(eval_module.debug_sources.get(url).map, map);
}, { tags: ['unit', 'eval'] });

tests.add('live edit previews produce source maps without retaining drafts', function(assert) {
  const { eval_module } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  const original = eval_module.rewriteCode('var value = 1;').debug_source;
  for(let draft = 2; draft < 12; draft++) {
    const preview = eval_module.rewriteCode('var value = ' + draft + ';', false);
    assert.ok(preview.debug_source.map.mappings.length);
    assert.ok(preview.code.includes('//# sourceURL=' + preview.debug_source.url));
  }
  assert.deepEqual([...eval_module.debug_sources.keys()], [original.url]);
  assert.equal(eval_module.source_urls.size, 1);
  assert.equal(eval_module.rewriteCode('var value = 1;').debug_source.url, original.url);
}, { tags: ['unit', 'eval'] });

tests.add('rewriteCode keeps block-scoped let updates local', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  var out = harness.eval_module.rewriteCode(
    'if(true){ let processed = 0, positives = 0; processed++; processed; }'
  );

  assert.ok(out && typeof out.code === 'string');
  assert.ok(/let processed = 0, positives = 0;/.test(out.code));
  assert.ok(!/jsl\.context\.processed\+\+/.test(out.code));
  assert.ok(/processed\+\+/.test(out.code));
}, { tags: ['unit', 'eval'] });

tests.add('rewriteCode rewrites top-level import into require assignments', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  var out = harness.eval_module.rewriteCode('import { join } from "path"; join("a", "b");');

  assert.ok(out && typeof out.code === 'string');
  assert.ok(/jsl\.context\.join\s*=/.test(out.code));
  assert.ok(/require\((['"])path\1\)\.join/.test(out.code));
}, { tags: ['unit', 'eval'] });

tests.add('rewriteCode rejects declarations of the runtime identifier', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness({ runtime_identifier: '__runtime' });
  assert.throws(function() {
    harness.eval_module.rewriteCode('let __runtime = 1;');
  }, function(err) {
    return err && err.name === 'JslabError' && String(err.message).includes('__runtime');
  });
}, { tags: ['unit', 'eval'] });

tests.add('onEvalError formats JslabError messages before completion', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  await harness.eval_module.onEvalError({ name: 'JslabError', message: 'custom error text' });
  assert.ok(harness.env_errors.some(function(message) {
    return String(message).includes('custom error text');
  }));
}, { tags: ['unit', 'eval'] });

tests.add('getOriginalPosition uses source-map consumer without execution polling', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  var result = await harness.eval_module.getOriginalPosition({}, 12, 8);

  assert.equal(result.line, 11);
  assert.equal(result.column, 7);
}, { tags: ['unit', 'eval'] });

tests.add('runScript executes selected line and restores previous script context', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  harness.jsl.current_script = 'prev-script.jsl';
  harness.jsl.jsl_file_name = 'prev-script.jsl';
  harness.jsl.inter.env.readFileSync = function() {
    return 'first line\nsecond line\nthird line';
  };
  var executed_code = '';
  harness.eval_module.evalString = async function(code) {
    executed_code = code;
    return code;
  };

  var result = await harness.eval_module.runScript('C:/tmp/example.jsl', 2);
  assert.equal(result, '\nsecond line');
  assert.equal(executed_code, '\nsecond line');
  assert.equal(harness.jsl.current_script, 'prev-script.jsl');
  assert.equal(harness.jsl.jsl_file_name, 'prev-script.jsl');
}, { tags: ['unit', 'eval'] });

tests.add('a late script cannot restore its file name over the next command', async function(assert) {
  const { jsl, eval_module } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  const execution = jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
  execution.begin();
  jsl.inter.env.readFileSync = () => '42';
  let finish;
  eval_module.evalString = () => new Promise(resolve => { finish = resolve; });
  const old = eval_module.runScript('C:/tmp/retired.jsl');
  execution.begin();
  jsl.current_script = 'C:/tmp/current.jsl';
  jsl.jsl_file_name = 'current.jsl';
  finish(42);
  await old;
  assert.equal(jsl.current_script, 'C:/tmp/current.jsl');
  assert.equal(jsl.jsl_file_name, 'current.jsl');
}, { tags: ['unit', 'eval'] });

tests.add('source preparation stops before rewriting a replaced command', async function(assert) {
  const { jsl, eval_module } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  const execution = jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
  execution.begin();
  let finish;
  jsl.inter.env._prepareSource = () => new Promise(resolve => { finish = resolve; });
  let rewrites = 0;
  eval_module.rewriteCode = () => { rewrites++; return false; };
  const old = assert.rejects(eval_module.evalString('42'), /Execution interrupted/);
  execution.begin();
  finish();
  await old;
  assert.equal(rewrites, 0);
}, { tags: ['unit', 'eval'] });

tests.add('runScript reports invalid line ranges and returns false', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  harness.jsl.inter.env.readFileSync = function() {
    return 'line1\nline2';
  };

  var result = await harness.eval_module.runScript('C:/tmp/example.jsl', [2, 5]);
  assert.equal(result, false);
  assert.ok(harness.env_errors.length > 0);
}, { tags: ['unit', 'eval'] });

tests.add('evalCodeFromMain returns structured values and failures for automation', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  harness.eval_module.evalString = async function() {
    return 42;
  };
  harness.jsl.no_ans = false;
  var result = await harness.eval_module.evalCodeFromMain('42', false);
  assert.equal(result.success, true);
  assert.equal(result.value, 42);
  assert.equal(harness.jsl.context.ans, 42);
  harness.eval_module.evalString = async function() {
    throw new Error('agent test failure');
  };
  result = await harness.eval_module.evalCodeFromMain('throw Error()', false);
  assert.equal(result.success, false);
  assert.ok(result.error.includes('agent test failure'));
}, { tags: ['unit', 'eval', 'automation'] });

tests.add('formatting a failed command cannot cancel a newer evaluation', async function(assert) {
  const { jsl, eval_module, env_errors } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  const execution = jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
  let cleanups = 0, completions = 0, start_format, finish_format;
  const formatting = new Promise(resolve => { start_format = resolve; });
  jsl.onEvaluating = () => execution.begin();
  jsl.onEvaluated = () => { completions++; };
  execution.cleanupResources = async () => { cleanups++; return []; };
  eval_module.evalString = async () => { throw Error('Old command failed'); };
  eval_module.source_errors.describe = () => new Promise(resolve => { finish_format = resolve; start_format(); });

  const previous = eval_module.evalCodeFromMain('old command');
  await formatting;
  const replacement = execution.begin();
  const last_details = jsl.last_error_details = { stack: 'replacement error' };
  finish_format({ stack: 'old command stack' });

  assert.equal((await previous).interrupted, true);
  assert.equal(execution.current, replacement);
  assert.equal(execution.valid(replacement), true);
  assert.equal(jsl.last_error_details, last_details);
  assert.equal(cleanups, 0);
  assert.equal(completions, 0);
  assert.deepEqual(env_errors, []);

  execution.finish(replacement);
  let fail_format;
  const formatting_again = new Promise(resolve => { start_format = resolve; });
  eval_module.source_errors.describe = () => new Promise((_resolve, reject) => { fail_format = reject; start_format(); });
  const stopped = eval_module.evalCodeFromMain('stopped command');
  await formatting_again;
  execution.cancel(execution.current.id);
  const stop_result = await Promise.race([stopped, new Promise(resolve => setImmediate(resolve))]);
  assert.equal(stop_result?.interrupted, true);
  fail_format(Error('Retired formatter failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completions, 0);
  assert.deepEqual(env_errors, []);

  jsl.onEvaluating = () => new Proxy(execution.begin(), {});
  eval_module.source_errors.describe = async () => ({ stack: 'Current command stack' });
  const current = await eval_module.evalCodeFromMain('current failed command');
  assert.deepEqual(current, { success: false, error: 'Current command stack',
    error_details: { stack: 'Current command stack', cleanup_errors: [] } });
  assert.equal(cleanups, 1);
  assert.equal(completions, 1);
  assert.equal(execution.current, null);
}, { tags: ['unit', 'eval', 'errors'] });

tests.add('evalCodeFromMain reports syntax errors before returning a failed result', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_EVAL_TEST_HELPER.createEvalHarness();
  var result = await harness.eval_module.evalCodeFromMain('var = ;', false, 'agent-test.jsl');
  assert.equal(result.success, false);
  assert.ok(result.error.includes('Unexpected token'));
  assert.ok(harness.env_errors.some(function(message) {
    return message.includes('agent-test.jsl');
  }));
}, { tags: ['unit', 'eval', 'automation'] });

exports.MODULE_TESTS = tests;
