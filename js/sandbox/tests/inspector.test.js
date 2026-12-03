/**
 * @file JSLAB inspector submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for inspector test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER {

  /**
   * Creates inspector harness.
   * @returns {Object}
   */
  static createInspectorHarness() {
    var errors = [];
    var warns = [];
    var monospace = [];
    var workspace_sets = 0;

    var jsl = {
      context: {},
      no_ans: false,
      ignore_output: false,
      _eval: function(expression) {
        return Function('"use strict"; return (' + expression + ');')();
      },
      formatLang: function(_id, data) {
        return JSON.stringify(data || {});
      },
      inter: {
        lang: {
          string: function(id) {
            return 'LANG_' + id;
          }
        },
        format: {
          isTypedArray: function(value) {
            return ArrayBuffer.isView(value) && !(value instanceof DataView);
          }
        },
        env: {
          error: function(message) {
            errors.push(message);
          },
          warn: function(message) {
            warns.push(message);
          },
          dispMonospaced: function(message) {
            monospace.push(message);
          },
          setWorkspace: function() {
            workspace_sets += 1;
          },
          showInspector: function() {}
        },
        table: {
          table2csv: function() {
            return 'a,b\n1,2';
          }
        }
      }
    };

    var inspector = new PRDC_JSLAB_LIB_INSPECTOR(jsl);

    return {
      inspector,
      jsl,
      errors,
      warns,
      monospace,
      workspace_sets_ref: function() {
        return workspace_sets;
      }
    };
  }
}


const { PRDC_JSLAB_LIB_INSPECTOR } = require('../inspector');
const { PRDC_JSLAB_LIB_FORMAT } = require('../format');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');

var tests = new PRDC_JSLAB_TESTS();


tests.add('inspector previews do not evict Command Window object handles', function(assert) {
  const { inspector, jsl } = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  const format = jsl.inter.format = new PRDC_JSLAB_LIB_FORMAT(jsl);
  format._console_object_limit = 2;
  const logged = format._consoleValue({ still_available: 42 });
  jsl.context.rows = { first: { reading: 1 }, second: { reading: 2 }, third: { reading: 3 } };
  let model;
  jsl.inter.env.showInspector = rendered => { model = rendered; };

  assert.equal(inspector.inspectVariable('rows'), true);
  assert.ok(model.content.rows[0].cells[2].preview_text.includes('reading: 1'));
  assert.equal(format._console_objects.size, 1);
  assert.equal(format._consoleProperties(logged.object_id).success, true);
}, { tags: ['unit', 'inspector'] });

tests.add('Inspector shows object accessors without invoking or offering to edit them', function(assert) {
  const { inspector, jsl } = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  jsl.inter.format = new PRDC_JSLAB_LIB_FORMAT(jsl);
  let reads = 0, model;
  const get = () => { reads++; throw Error('Inspector invoked an accessor'); };
  const sample = Object.defineProperties({ reading: 4 }, {
    reading_error: { get, enumerable: true },
    constructor: { get },
    toArray: { get },
    getInspectorColumns: { get }
  });
  jsl.context.sample = sample;
  jsl.context.records = [sample, { reading: 8, reading_error: 'ok' }];
  jsl.inter.env.showInspector = rendered => { model = rendered; };

  assert.equal(inspector.inspectVariable('sample'), true);
  const [value, accessor] = model.content.rows.map(row => row.cells[2]);
  assert.equal(value.preview_text, '4');
  assert.equal(value.editable, true);
  assert.equal(accessor.preview_text, 'LANG_593');
  assert.equal(accessor.editable, false);

  assert.equal(inspector.inspectVariable('records'), true);
  const [first, second] = model.content.rows.map(row => row.cells[2]);
  assert.equal(first.preview_text, 'LANG_593');
  assert.equal(first.editable, false);
  assert.equal(second.default_expr, '"ok"');
  assert.equal(second.editable, true);
  assert.equal(reads, 0);
}, { tags: ['unit', 'inspector'] });

tests.add('Inspector previews show array accessors without running them', function(assert) {
  const { inspector, jsl } = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  const vector = [1, 2];
  const matrix = [[1, 2], [3, 4]];
  const rows = [[1], [2]];
  let reads = 0, model;
  const define = (target, key, value) => Object.defineProperty(target, key, {
    enumerable: true, get() { reads++; return value; }
  });
  define(vector, '1', 2);
  define(matrix[1], '0', 3);
  define(rows, '1', [2]);
  Object.assign(jsl.context, { vector, matrix, rows });
  jsl.inter.env.showInspector = rendered => { model = rendered; };

  for(const name of ['vector', 'matrix', 'rows']) {
    assert.equal(inspector.inspectVariable(name), true);
    assert.equal(reads, 0);
    assert.deepEqual(model.content.rows[1].cells[1], { preview_text: 'LANG_593', editable: false });
  }
  assert.equal(inspector.inspectVariable('matrix', { filter: '3' }), true);
  assert.ok(reads > 0);
  assert.equal(model.content.rows[0].cells[1].preview_text, '3');
}, { tags: ['unit', 'inspector'] });

tests.add('Inspector edit defaults avoid serializing large or active values during preview', function(assert) {
  const { inspector, jsl } = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  jsl.inter.format = new PRDC_JSLAB_LIB_FORMAT(jsl);
  let calls = 0, model;
  const getter = { get value() { calls++; return 7; } };
  const hook = { toJSON() { calls++; return { value: 7 }; } };
  const large = 'reading'.repeat(10000);
  jsl.context.samples = { normal: { reading: [1, 'ok'] }, getter, hook, large, nested: [large] };
  jsl.inter.env.showInspector = rendered => { model = rendered; };

  assert.equal(inspector.inspectVariable('samples'), true);
  assert.equal(calls, 0);
  const cells = model.content.rows.map(row => row.cells[2]);
  assert.equal(cells[0].default_expr, '{"reading":[1,"ok"]}');
  assert.ok(cells.every(cell => cell.editable));
  assert.deepEqual(cells.slice(1).map(cell => cell.default_expr), ['', '', '', '']);
}, { tags: ['unit', 'inspector'] });

tests.add('read-only Inspector previews serialize only the visible prefix of large strings', function(assert) {
  const { inspector, jsl } = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  jsl.inter.format = new PRDC_JSLAB_LIB_FORMAT(jsl);
  const value = 'Reading "sample"\n'.repeat(10000);
  jsl.context.samples = new Map([['sample', value]]);
  const stringify = JSON.stringify;
  const lengths = [];
  let model;
  jsl.inter.env.showInspector = current => { model = current; };
  JSON.stringify = function(item, ...args) {
    if(typeof item === 'string') lengths.push(item.length);
    return stringify(item, ...args);
  };
  try {
    inspector.inspectVariable('samples', { max_chars: 32 });
  } finally {
    JSON.stringify = stringify;
  }

  assert.ok(lengths.every(length => length <= 32), 'Serialized string lengths: ' + lengths.join(', '));
  assert.equal(model.content.rows[0].cells[2].preview_text, stringify(value).slice(0, 29) + '...');
}, { tags: ['unit', 'inspector'] });

tests.add('matrix previews read only visible cells, except where a filter or sort needs more', function(assert) {
  const { inspector, jsl } = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  const matrix = [new Float64Array([1, 2, 3]), [4, 5, 6], [7, 8, 9]];
  let hidden_reads = 0, model;
  Object.defineProperty(matrix[0], 'length', { get() { assert.fail('Inspector read a custom matrix row length'); } });
  Object.defineProperty(matrix[2], '2', { get() { hidden_reads++; return 99; } });
  jsl.context.matrix = matrix;
  jsl.inter.env.showInspector = rendered => { model = rendered; };

  inspector.inspectVariable('matrix', { max_rows: 2, max_cols: 2 });
  assert.equal(hidden_reads, 0);
  assert.equal(model.content.rows.length, 2);
  assert.equal(model.content.columns.length, 2);
  assert.deepEqual(model.note_parts, ['{"shown":2,"total":3}', '{"shown":2,"total":4}']);

  inspector.inspectVariable('matrix', { max_rows: 2.5, max_cols: 2.5 });
  assert.equal(model.content.rows.length, 2);
  assert.equal(model.content.columns.length, 2);
  assert.equal(hidden_reads, 0);

  inspector.inspectVariable('matrix', { max_rows: 1, max_cols: 2, filter: '99' });
  assert.equal(model.content.rows[0].cells[0].preview_text, '2');
  let unrelated_reads = 0;
  Object.defineProperty(matrix[1], '1', { get() { unrelated_reads++; return 5; } });
  inspector.inspectVariable('matrix', { max_rows: 1, max_cols: 2, sort_by: 'c2', sort_dir: 'desc' });
  assert.equal(model.content.rows[0].cells[0].preview_text, '2');
  assert.deepEqual(model.content.rows[0].cells[1].path, [2, 0]);
  assert.equal(model.content.state_sort_by, 'c2');
  assert.equal(unrelated_reads, 0);
  assert.deepEqual(model.note_parts, ['{"shown":1,"total":3}', '{"shown":2,"total":4}']);

  inspector.inspectVariable('matrix', { max_rows: 2, max_cols: 2, sort_by: '__row', sort_dir: 'desc' });
  assert.deepEqual(model.content.rows.map(row => row.cells[0].preview_text), ['2', '1']);
  assert.equal(unrelated_reads, 0);
}, { tags: ['unit', 'inspector'] });

tests.add('inspector limits vector and object previews while retaining full filter access', function(assert) {
  const { inspector, jsl } = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  const vector = [1, 2, 3];
  const object = { first: 1, second: 2 };
  const records = [{ shown: 1 }, { shown: 2 }, { shown: 3 }];
  let hidden_reads = 0, model;
  for(const [target, key] of [[vector, '2'], [object, 'last'], [records[2], 'shown']]) {
    Object.defineProperty(target, key, { enumerable: true, get() { hidden_reads++; return 9999; } });
  }
  Object.assign(jsl.context, { vector, object, records });
  jsl.inter.env.showInspector = current => { model = current; };
  for(const name of ['vector', 'object', 'records']) {
    inspector.inspectVariable(name, { max_rows: 2 });
    assert.equal(model.content.rows.length, 2);
    assert.deepEqual(model.note_parts, ['{"shown":2,"total":3}']);
  }
  assert.equal(hidden_reads, 0);
  for(const name of ['vector', 'object', 'records']) {
    inspector.inspectVariable(name, { max_rows: 1, filter: '9999' });
    assert.ok(model.content.rows[0].cells.some(cell => cell.preview_text === '9999'));
  }
  assert.equal(hidden_reads, 3);
}, { tags: ['unit', 'inspector'] });

tests.add('inspector keeps missing matrix and record rows visible without cell editors', function(assert) {
  const { inspector, jsl } = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  jsl.context.matrix = Array(2);
  jsl.context.matrix[1] = [7];
  jsl.context.records = Array(2);
  jsl.context.records[1] = { value: 7 };
  let model;
  jsl.inter.env.showInspector = current => { model = current; };

  for(const [name, view, key] of [['records', 'objectRows', 'value'], ['matrix', 'matrix', 0]]) {
    inspector.inspectVariable(name, { max_rows: 2 });
    assert.equal(model.content.view, view);
    assert.deepEqual(model.content.rows[0].cells[1], { preview_text: 'undefined', editable: false });
    assert.equal(model.content.rows[1].cells[1].preview_text, '7');
    assert.deepEqual(model.content.rows[1].cells[1].path, [1, key]);
  }
}, { tags: ['unit', 'inspector'] });

tests.add('inspector limits Map and Set iteration and reads typed arrays by cell index', function(assert) {
  const { inspector, jsl } = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  const typed = new Float64Array([1, 2, 9999]);
  const map = new Map([['a', 1], ['b', 2], ['last', 9999]]);
  const set = new Set([1, 2, 9999]);
  let seen = 0, model;
  const collections = [[map, Map.prototype, 'entries', Map.prototype.entries],
    [set, Set.prototype, 'values', Set.prototype.values]];
  for(const [collection] of collections) {
    Object.defineProperty(collection, 'size', { get() { assert.fail('Inspector called a custom size getter'); } });
    collection[Symbol.iterator] = () => assert.fail('Inspector called a custom collection iterator');
  }
  typed[Symbol.iterator] = () => assert.fail('Inspector called a custom typed array iterator');
  Object.defineProperty(typed, 'length', { get() { assert.fail('Inspector read a custom typed array length'); } });
  jsl.inter.env.showInspector = current => { model = current; };
  Object.assign(jsl.context, { typed, map, set });
  try {
    for(const [collection, prototype, key, iterator] of collections) {
      prototype[key] = function*() {
        for(const entry of iterator.call(this)) {
          if(this === collection) seen++;
          yield entry;
        }
      };
    }
    for(const name of ['typed', 'map', 'set']) {
      inspector.inspectVariable(name, { max_rows: 2 });
      assert.equal(model.content.rows.length, 2);
      assert.deepEqual(model.note_parts, ['{"shown":2,"total":3}']);
    }
    assert.equal(seen, 4);
    for(const name of ['typed', 'map', 'set']) {
      inspector.inspectVariable(name, { max_rows: 1, sort_by: 'value', sort_dir: 'desc' });
      assert.equal(model.content.rows[0].cells.at(-1).preview_text, '9999');
    }
    assert.equal(seen, 10);
  } finally {
    for(const [, prototype, key, iterator] of collections) prototype[key] = iterator;
  }
}, { tags: ['unit', 'inspector'] });

tests.add('inspectSetVariable updates root and nested values', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  harness.jsl.context.value = 1;
  harness.jsl.context.obj = { child: { x: 2 }, map: new Map([['k', 3]]) };

  assert.equal(harness.inspector.inspectSetVariable('value', [], '2 + 3'), true);
  assert.equal(harness.jsl.context.value, 5);

  assert.equal(harness.inspector.inspectSetVariable('obj', ['child', 'x'], '11'), true);
  assert.equal(harness.jsl.context.obj.child.x, 11);

  assert.equal(harness.inspector.inspectSetVariable('obj', ['map', 'k'], '99'), true);
  assert.equal(harness.jsl.context.obj.map.get('k'), 99);
  assert.ok(harness.workspace_sets_ref() >= 3);
}, { tags: ['unit', 'inspector'] });

tests.add('inspector edit expressions cannot restore variables or mutate a table after clear', function(assert) {
  const { inspector, jsl, workspace_sets_ref } =
    PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  const execution = jsl.inter.execution = { generation: 0 };
  const edits = [];
  jsl._eval = () => {
    execution.generation++;
    delete jsl.context.value;
    delete jsl.context.table;
    return 42;
  };
  jsl.context.value = 1;
  const edited = inspector.inspectSetVariable('value', [], 'clear(), 42');
  jsl.context.table = {
    VariableNames: ['sample'], getVariable: () => [1], setVariable: (...args) => edits.push(args)
  };
  const added = inspector.inspectTableAction('table', 'addvar', { name: 'newColumn', expression: 'clear(), 42' });
  assert.equal(edited, false);
  assert.equal(added, false);
  assert.deepEqual(jsl.context, {});
  assert.deepEqual(edits, []);
  assert.equal(workspace_sets_ref(), 0);
}, { tags: ['unit', 'inspector'] });

tests.add('inspectSetVariable supports custom setCell branch', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  var calls = [];
  harness.jsl.context.tbl = {
    setCell: function(row, col, value) {
      calls.push([row, col, value]);
    }
  };

  var ok = harness.inspector.inspectSetVariable('tbl', [2, 'name'], '"abc"');
  assert.equal(ok, true);
  assert.deepEqual(calls, [[2, 'name', 'abc']]);
}, { tags: ['unit', 'inspector'] });

tests.add('inspectTableAction handles add/rename/remove/copy actions', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  var added = null;
  var renamed_table = { marker: 'renamed' };
  var removed_table = { marker: 'removed' };

  harness.jsl.context.T = {
    VariableNames: ['a'],
    getVariable: function() {
      return [1, 2, 3];
    },
    height: function() {
      return 3;
    },
    setVariable: function(name, values) {
      added = [name, values];
    },
    renamevars: function() {
      return renamed_table;
    },
    removevars: function() {
      return removed_table;
    }
  };

  assert.equal(harness.inspector.inspectTableAction('T', 'addvar', {
    name: 'new_col',
    expression: '5'
  }), true);
  assert.deepEqual(added, ['new_col', [5, 5, 5]]);

  assert.equal(harness.inspector.inspectTableAction('T', 'renamevar', {
    old_name: 'a',
    new_name: 'b'
  }), true);
  assert.equal(harness.jsl.context.T, renamed_table);

  harness.jsl.context.T = {
    VariableNames: ['a'],
    getVariable: function() {
      return [1];
    },
    setVariable: function() {},
    removevars: function() {
      return removed_table;
    }
  };
  assert.equal(harness.inspector.inspectTableAction('T', 'removevar', {
    names: 'a'
  }), true);
  assert.equal(harness.jsl.context.T, removed_table);

  harness.jsl.context.T = {
    VariableNames: ['a'],
    getVariable: function() {
      return [1];
    },
    setVariable: function() {}
  };
  assert.equal(harness.inspector.inspectTableAction('T', 'copycsv'), true);
  assert.deepEqual(harness.monospace, ['a,b\n1,2']);
}, { tags: ['unit', 'inspector'] });

tests.add('inspectTableAction returns false on unsupported action', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_INSPECTOR_TEST_HELPER.createInspectorHarness();
  harness.jsl.context.T = {
    VariableNames: ['a'],
    getVariable: function() {
      return [1];
    },
    setVariable: function() {}
  };

  assert.equal(harness.inspector.inspectTableAction('T', 'unknown-action'), false);
  assert.ok(harness.errors.length > 0);
}, { tags: ['unit', 'inspector'] });

exports.MODULE_TESTS = tests;
