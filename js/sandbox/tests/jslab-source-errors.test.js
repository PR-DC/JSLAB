/**
 * @file JSLAB source error parsing and mapping tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

if(globalThis.gui_test_app) tests.add('Command Window shows original source locations for nested script and async module errors', async function(assert) {
  const { main, scriptPath } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const parent = scriptPath('gui nested parent.jsl');
  const child = scriptPath('gui nested child.jsl');
  const module = scriptPath('gui nested module.js');
  const files = [parent, child, module];
  const write = (filename, source) => 'writeFile(' + JSON.stringify(filename) + ', ' + JSON.stringify(source) + ');';
  const scenarios = [
    { name: 'Error', message: 'GUI nested script error', path: child, line: 2,
      child_source: 'function guiNestedChild() {\n  throw new Error("GUI nested script error");\n}\nguiNestedChild();' },
    { name: 'RangeError', message: 'GUI nested module error', path: module, line: 3,
      child_source: 'const invoke = require(' + JSON.stringify(module) + ');\nawait invoke();' }
  ];
  try {
    await command.runCommand(main, write(parent, 'var gui_nested_parent_value = 1;\nawait run(' + JSON.stringify(child) +
      ', undefined, true, true);\ngui_nested_parent_value = 2;') + write(module,
      'module.exports = async () => {\n  await Promise.resolve();\n  throw new RangeError("GUI nested module error");\n};'),
    'gui-nested-error-fixtures-created');
    for(const [index, scenario] of scenarios.entries()) {
      await command.runCommand(main, write(child, scenario.child_source), 'gui-nested-error-child-' + index);
      await command.submitCommand(main, 'await run(' + JSON.stringify(parent) + ', undefined, true, true);');
      await main.waitFor(message => !win_main.evaluating && [...document.querySelectorAll('#command-window-messages .error')]
        .some(element => element.textContent.includes(message)), 'the Command Window shows ' + scenario.message, 10000, scenario.message);
      await command.runWorkspaceTest({ name: 'verify saved source details', fun: function(assert, expected, parent, child) {
        const report = jsl.last_error_details;
        assert.equal(report.name, expected.name);
        assert.equal(report.message, expected.message);
        assert.equal(report.location.path, expected.path);
        assert.equal(report.location.line, expected.line);
        assert.ok(report.frames.some(frame => frame.path === parent && frame.line === 2));
        if(expected.path !== child) assert.ok(report.frames.some(frame => frame.path === child && frame.line === 2));
        assert.equal(report.stack.includes('jslab://scripts/'), false);
        assert.equal(gui_nested_parent_value, 1);
      } }, assert, scenario, parent, child);
    }
  } finally {
    await command.runCommand(main, files.map(file => 'deleteFile(' + JSON.stringify(file) + ');').join('\n') +
      '\ndelete globalThis.gui_nested_parent_value;', 'gui-nested-error-fixtures-removed');
  }
}, { tags: ['gui', 'errors', 'nested-error-migration'], timeout_ms: 40000,
  expected_command_errors: [/^Error: GUI nested script error\n/, /^RangeError: GUI nested module error\n/] });


tests.add('errors copied from isolated runtimes retain their mapped source details', async function(assert) {
  const details = { name: 'TypeError', message: 'child failure', kind: 'runtime',
    location: { path: 'child.jsl', line: 8, column: 3 },
    frames: [{ path: 'child.jsl', line: 8, column: 3 }], stack: 'TypeError: child failure\n  at child.jsl:8:3' };
  const result = await jsl.inter.eval.source_errors.describe(Object.assign(Error('transport error'), { jslab_error_details: details }));
  assert.deepEqual(result, details);
}, { tags: ['command-window', 'errors'] });

tests.add('stack parser supports Windows, POSIX, file URLs, Firefox and async frames', function(assert) {
  const errors = jsl.inter.eval.source_errors;
  for(const [line, path, number, column] of [
    ['    at fail (C:\\folder with spaces\\test (copy).js:12:7)', 'C:\\folder with spaces\\test (copy).js', 12, 7],
    [' at async /tmp/test.js:4:9', '/tmp/test.js', 4, 9],
    [' at fail (file:///C:/test.js:2:3)', 'file:///C:/test.js', 2, 3],
    ['fail@https://example.org/test.js:20:5', 'https://example.org/test.js', 20, 5]
  ]) {
    const frame = errors.parseFrame(line);
    assert.equal(frame.path, path);
    assert.equal(frame.line, number);
    assert.equal(frame.column, column);
  }
  assert.equal(errors.parseFrame('unrelated message'), null);
}, { tags: ['command-window', 'errors'] });

tests.add('nested generated frames map to their own immutable source records', async function(assert) {
  const { source_errors: errors, debug_sources } = jsl.inter.eval;
  const parent_url = 'jslab://scripts/source-map-parent-fixture.js';
  const child_url = 'jslab://scripts/source-map-child-fixture.js';
  // The generated positions map from column 7 to column 3 in each source.
  for(const [url, path, mappings] of [[parent_url, 'parent.jsl', ';;MASE'], [child_url, 'child.jsl', ';;;;;;;MAGE']]) {
    debug_sources.set(url, { path, map: { version: 3, sources: [path], names: [], mappings } });
  }
  try {
    const details = await errors.describe({ name: 'Error', message: 'nested failure',
      stack: 'Error: nested failure\n at leaf (' + child_url + ':8:7)\n at async run (' + parent_url + ':3:7)' });
    assert.equal(details.location.path, 'child.jsl');
    assert.equal(details.location.line, 4);
    assert.equal(details.location.column, 3);
    assert.equal(details.frames[1].path, 'parent.jsl');
    assert.equal(details.frames[1].line, 10);
    assert.equal(details.stack.includes('jslab://'), false);
  } finally {
    debug_sources.delete(parent_url);
    debug_sources.delete(child_url);
  }
}, { tags: ['command-window', 'errors'] });

tests.add('one error report reuses and releases one consumer per source map', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'map a diagnostic with two real source-map consumers',
    workspace_fixture: fixtures['workspace-observation'],
    fun: async function(assert, observe) {
      const { source_errors: errors, debug_sources } = jsl.inter.eval;
      const shared = { version: 3, sources: ['source.jsl'], names: [], mappings: 'AAUA;;;MAGM' };
      const empty = { version: 3, sources: ['unmapped.jsl'], names: [], mappings: '' };
      const sample = await new jsl.inter.env.SourceMapConsumer(shared);
      const prototype = Object.getPrototypeOf(sample);
      sample.destroy();
      const lookups = new Map(), released = [];
      observe(prototype, 'originalPositionFor', function(map, position) {
        if(!lookups.has(position.line)) lookups.set(position.line, new Set());
        lookups.get(position.line).add(this);
        return map();
      });
      observe(prototype, 'destroy', function(destroy) {
        released.push(this);
        return destroy();
      });
      const shared_url = 'jslab://scripts/consumer-reuse-fixture.js';
      const empty_url = 'jslab://scripts/consumer-unmapped-fixture.js';
      debug_sources.set(shared_url, { path: 'source.jsl', map: shared });
      debug_sources.set(empty_url, { path: 'unmapped.jsl', map: empty });
      try {
        const details = await errors.describe({ message: 'Stack failure', stack:
          'at one (' + shared_url + ':1:1)\n at two (' + empty_url + ':2:3)\n at three (' + shared_url + ':4:7)' });
        assert.deepEqual(details.frames.map(frame => [frame.path, frame.line, frame.column]),
          [['source.jsl', 11, 1], ['unmapped.jsl', 2, 3], ['source.jsl', 14, 7]]);
        assert.equal(lookups.size, 3);
        assert.equal(released.length, 2);
        assert.ok(released[0] !== released[1]);
        for(const [line, index] of [[1, 0], [2, 1], [4, 0]]) {
          const consumers = lookups.get(line);
          assert.equal(consumers?.size, 1);
          assert.equal(consumers.has(released[index]), true);
        }
      } finally {
        debug_sources.delete(shared_url);
        debug_sources.delete(empty_url);
      }
    }
  }, assert);
}, { tags: ['gui', 'errors'], gui_overrides: ['workspace-observation'] });

tests.add('module syntax errors use the source header and caret instead of loader internals', async function(assert) {
  const details = await jsl.inter.eval.source_errors.describe({ name: 'SyntaxError', message: 'Unexpected token',
    stack: 'C:\\modules\\bad.js:3\nvar value = ;\n            ^\n\nSyntaxError: Unexpected token\n at node:internal/modules/cjs/loader:10:2' });
  assert.equal(details.kind, 'syntax');
  assert.equal(details.location.path, 'C:\\modules\\bad.js');
  assert.equal(details.location.line, 3);
  assert.equal(details.location.column, 13);
}, { tags: ['command-window', 'errors'] });

tests.add('frozen errors and primitive throws are reported without changing catch values', async function(assert) {
  const errors = jsl.inter.eval.source_errors;
  const frozen = Object.freeze(new Error('frozen'));
  assert.equal(errors.capture(frozen, { path: 'test.jsl', line: 4, column: 1 }), frozen);
  assert.equal((await errors.describe(frozen)).message, 'frozen');
  const previous = new Map(errors.primitives);
  try {
    for(const value of [undefined, null, 0, false, 'failure']) {
      assert.equal(errors.capture(value, { path: 'one.jsl', line: 3, column: 1 }), value);
      errors.capture(value, { path: 'two.jsl', line: 8, column: 1 });
      const details = await errors.describe(value);
      assert.equal(details.kind, 'runtime');
      assert.equal(details.location.path, 'two.jsl');
      assert.equal(details.location.line, 8);
    }
  } finally {
    errors.primitives.clear();
    for(const [value, location] of previous) errors.primitives.set(value, location);
  }
}, { tags: ['command-window', 'errors'] });

tests.add('a broken map never hides the exception being reported', async function(assert) {
  const { source_errors: errors, debug_sources } = jsl.inter.eval;
  const url = 'jslab://scripts/broken-map-fixture.js';
  debug_sources.set(url, { path: 'broken-map.jsl', map: { version: 999 } });
  try {
    const details = await errors.describe({ name: 'TypeError', message: 'actual failure',
      stack: 'TypeError: actual failure\n at leaf (' + url + ':9:2)' });
    assert.equal(details.message, 'actual failure');
    assert.equal(details.location.path, 'broken-map.jsl');
    assert.equal(details.location.line, 9);
  } finally {
    debug_sources.delete(url);
  }
}, { tags: ['command-window', 'errors'] });

tests.add('browser startup bundles stay out of scientific error frames', async function(assert) {
  const errors = jsl.inter.eval.source_errors;
  const result = await errors.describe({ name: 'Error', message: 'user failure', stack:
    'Error: user failure\n at task (http://localhost/workspace/task.jsl:7:2)\n' +
    ' at startup (http://localhost/js/sandbox-frame.js:40:3)\n' +
    ' at worker (http://localhost/js/debug-worker.js:60:4)' });
  assert.equal(result.frames.length, 1);
  assert.equal(result.location.path, 'http://localhost/workspace/task.jsl');
  assert.equal(result.location.line, 7);
}, { tags: ['command-window', 'errors'] });

exports.MODULE_TESTS = tests;
