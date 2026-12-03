/**
 * @file JSLAB docs submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for docs test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER {

  /**
   * Creates docs harness.
   * @returns {Object}
   */
  static createDocsHarness() {
    var errors = [];
    var editor_calls = [];
    var disp_calls = [];
    var disp_monospaced_calls = [];
    var docs_payload = {
      global: {
        basic: {
          disp: {
            kind: 'function',
            source_filename: 'basic.js',
            source_lineno: 10,
            description: 'display'
          }
        }
      },
      lib: {
        path: {
          pathJoin: {
            kind: 'function',
            source_filename: 'path.js',
            source_lineno: 20,
            description: 'join path'
          }
        }
      }
    };

    var jsl = {
      app_path: path.join('C:', 'Electron', 'JSLAB'),
      no_ans: false,
      ignore_output: false,
      setDepthSafeStringify: function(value) {
        return JSON.stringify(value);
      },
      inter: {
        lang: {
          string: function(id) {
            return 'LANG_' + id + ': ';
          }
        },
        env: {
          readFileSync: function() {
            return JSON.stringify(docs_payload);
          },
          error: function(msg) {
            errors.push(msg);
          },
          disp: function(msg) {
            disp_calls.push(msg);
          },
          dispMonospaced: function(msg) {
            disp_monospaced_calls.push(msg);
          },
          editor: function(file_path, line_no) {
            editor_calls.push([file_path, line_no]);
          }
        }
      }
    };

    var docs = new PRDC_JSLAB_LIB_DOCS(jsl);
    jsl.inter.gui = new (require('../gui').PRDC_JSLAB_LIB_GUI)(jsl);
    return {
      docs,
      errors,
      editor_calls,
      disp_calls,
      disp_monospaced_calls,
      jsl
    };
  }
}


const path = require('path');
const { PRDC_JSLAB_LIB_DOCS } = require('../docs');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');

var tests = new PRDC_JSLAB_TESTS();


tests.add('helpToJSON returns full docs payload for empty name', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER.createDocsHarness();
  var out = harness.docs.helpToJSON();
  var parsed = JSON.parse(out);
  assert.ok(parsed.global.basic.disp);
  assert.ok(parsed.lib.path.pathJoin);
}, { tags: ['unit', 'docs'] });

tests.add('help/doc aliases resolve global and library members', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER.createDocsHarness();

  var global_out = JSON.parse(harness.docs.help('disp'));
  assert.equal(global_out.type, 'global');
  assert.equal(global_out.category, 'basic');

  var lib_out = JSON.parse(harness.docs.doc('path.pathJoin'));
  assert.equal(lib_out.type, 'lib');
  assert.equal(lib_out.category, 'path');
}, { tags: ['unit', 'docs'] });

tests.add('documentationSearch filters by query text', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER.createDocsHarness();
  var out = harness.docs.documentationSearch('join path');
  assert.ok(out.hasOwnProperty('pathJoin'));
}, { tags: ['unit', 'docs'] });

tests.add('Unknown documentation libraries use the usual error path and lookups leave the index intact', async function(assert) {
  const { docs, errors } = PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER.createDocsHarness();
  const original = docs.helpToJSON();
  docs.help('path.pathJoin');
  docs.helpSearch('display');
  assert.equal(docs.helpToJSON(), original);
  assert.equal(docs.help('unknown.fn'), undefined);
  docs.source('unknown.fn');
  await docs.docGraph('unknown.fn');
  assert.equal(errors.length, 3);
});

tests.add('Documentation graph and source lookup use current method locations even when the index is stale', async function(assert) {
  const { docs, jsl, editor_calls } = PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER.createDocsHarness();
  const parser = require('@babel/parser');
  let parses = 0;
  jsl.inter.env.babel_parser = { parse(source, options) { parses++; return parser.parse(source, options); } };
  jsl.inter.env.recast = require('recast');
  jsl.inter.env.readFileSync = () => 'class Commands {\n\n  async disp() { await this.helper(); }\n}';
  let graph;
  jsl.inter.windows = { showMermaidGraph: async value => {
    graph = value;
    return { document: { custom_style: { textContent: '' }, addEventListener() {} } };
  } };
  docs.source('disp');
  assert.equal(editor_calls[0][1], 3);
  await docs.docGraph('disp');
  assert.ok(graph.includes('root --> id1["helper"]'));
  assert.equal(parses, 1);
  jsl.inter.env.readFileSync = () => '\nclass Commands {\n\n  async disp() { await this.updated(); }\n}';
  await docs.docGraph('disp');
  assert.ok(graph.includes('root --> id1["updated"]'));
  docs.source('disp');
  assert.equal(editor_calls[1][1], 4);
  assert.equal(parses, 2);
  jsl.inter.env.readFileSync = () => false;
  await docs.docGraph('disp');
  assert.equal(graph, 'graph TD\n  root["disp"]');
});

tests.add('source opens editor for known symbol and errors on missing symbol', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER.createDocsHarness();

  harness.docs.source('disp');
  assert.equal(harness.editor_calls.length, 1);
  assert.equal(
    path.normalize(harness.editor_calls[0][0]),
    path.normalize(path.join('C:', 'Electron', 'JSLAB', 'js', 'sandbox', 'basic.js'))
  );
  assert.equal(harness.editor_calls[0][1], 10);

  harness.docs.source('missing_fn_name');
  assert.equal(harness.errors.length, 1);
  assert.ok(harness.errors[0].includes('@source:'));
}, { tags: ['unit', 'docs'] });

tests.add('documentation graph skips styling and click registration after the window closes', async function(assert) {
  const { docs, jsl } = PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER.createDocsHarness();
  jsl.inter.env.readFileSync = () => false;
  let open_window;
  jsl.inter.windows = { showMermaidGraph: () => new Promise(resolve => { open_window = resolve; }) };
  const context = { closed: false, get document() {
    assert.fail('Documentation graph accessed a closed window');
  } };

  const opening = docs.docGraph('disp');
  open_window(context);
  context.closed = true;
  await opening;
}, { tags: ['unit', 'docs'] });

tests.add('workspace cleanup removes documentation graph navigation', async function(assert) {
  const { docs, jsl } = PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER.createDocsHarness();
  const rendered = [];
  let listener, cleanup;
  jsl.inter.env.readFileSync = () => false;
  jsl.addForCleanup = (_target, release) => { cleanup = release; };
  const document = {
    custom_style: { textContent: '' },
    addEventListener(_type, callback) { listener = callback; },
    removeEventListener(_type, callback) { if(listener === callback) listener = undefined; }
  };
  jsl.inter.windows = { showMermaidGraph: async () => ({ document, showGraph: graph => rendered.push(graph) }) };
  await docs.docGraph('disp');
  const click = { target: { closest: () => ({ querySelector: () => ({ textContent: 'path.pathJoin' }) }) } };
  const retired = listener;
  listener(click);
  assert.equal(rendered.length, 1);
  cleanup?.();
  assert.equal(typeof listener, 'undefined');
  retired(click);
  assert.equal(rendered.length, 1);
}, { tags: ['unit', 'docs'] });

tests.add('lookfor returns sorted display lines and updates output flags', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER.createDocsHarness();

  var out = harness.docs.lookfor('join');

  assert.deepEqual(out, ['pathJoin - join path']);
  assert.equal(harness.disp_monospaced_calls.length, 1);
  assert.ok(harness.disp_monospaced_calls[0].includes('pathJoin - join path'));
  assert.equal(harness.jsl.no_ans, true);
  assert.equal(harness.jsl.ignore_output, true);
}, { tags: ['unit', 'docs'] });

tests.add('lookfor validates empty query', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DOCS_TEST_HELPER.createDocsHarness();

  var out = harness.docs.lookfor('');

  assert.deepEqual(out, []);
  assert.equal(harness.errors.length, 1);
  assert.ok(harness.errors[0].includes('@lookfor:'));
}, { tags: ['unit', 'docs'] });

exports.MODULE_TESTS = tests;
