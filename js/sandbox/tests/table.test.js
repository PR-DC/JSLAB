/**
 * @file JSLAB table submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for table test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_TABLE_TEST_HELPER {

  /**
   * Creates sample table.
   * @returns {*}
   */
  static makeSampleTable() {
    return jsl.table.table(
      [1, 2, 3],
      ['c', 'a', 'b'],
      { VariableNames: ['id', 'label'] }
    );
  }
}


const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_LIB_INSPECTOR } = require('../inspector');
const { PRDC_JSLAB_LIB_TABLE } = require('../table');
var tests = new PRDC_JSLAB_TESTS();


tests.add('table constructor creates correct shape and names', function(assert) {
  var T = PRDC_JSLAB_SANDBOX_TESTS_TABLE_TEST_HELPER.makeSampleTable();
  assert.equal(T.height(), 3);
  assert.equal(T.width(), 2);
  assert.deepEqual(T.VariableNames, ['id', 'label']);
  assert.deepEqual(T.getVariable('id'), [1, 2, 3]);
}, { tags: ['unit', 'table'] });

tests.add('table and timetable previews build only visible rows and report the full height', function(assert) {
  const { table, format, lang } = jsl.inter;
  const values = Array.from({ length: 256 }, (_, index) => index);
  const input = [table.table({ reading: values }), table.timetable(values, { reading: values })];
  let model;
  const runtime = { context: {}, formatLang: jsl.formatLang.bind(jsl),
    inter: { format, lang, env: { showInspector(value) { model = value; } } } };
  const inspector = new PRDC_JSLAB_LIB_INSPECTOR(runtime);
  for(const value of input) {
    let reads = 0;
    Object.defineProperty(value._columns.reading, '255', { get() { reads++; return 9999; } });
    runtime.context.displayed = value;
    inspector.inspectVariable('displayed', { max_rows: 2 });
    assert.equal(reads, 0);
    assert.equal(model.content.rows.length, 2);
    assert.ok(model.meta_parts.some(part => part.endsWith('256 x 1')));
    inspector.inspectVariable('displayed', { max_rows: 2, filter: '9999' });
    assert.equal(model.content.rows.length, 1);
    assert.equal(model.content.rows[0].cells[0].preview_text, '255');
    assert.equal(value.getInspectorRows().length, 256);
  }
}, { tags: ['unit', 'table'] });

tests.add('table and timetable previews skip hidden columns until a filter needs them', function(assert) {
  const { table, format, lang } = jsl.inter;
  const columns = { shown: [1, 2], hidden: [3, 4] };
  const tables = [table.table(columns, { RowNames: ['A', 'B'] }),
    table.timetable([10, 20], columns, { RowNames: ['A', 'B'] })];
  let model;
  const runtime = { context: {}, formatLang: (_id, parts) => JSON.stringify(parts),
    inter: { format, lang, env: { showInspector(value) { model = value; } } } };
  const inspector = new PRDC_JSLAB_LIB_INSPECTOR(runtime);
  for(const [index, value] of tables.entries()) {
    let reads = 0;
    Object.defineProperty(value._columns.hidden, '1', { get() { reads++; return 9999; } });
    runtime.context.displayed = value;
    const max_cols = 3 + index;
    inspector.inspectVariable('displayed', { max_rows: 2, max_cols });
    assert.equal(reads, 0);
    assert.equal(model.content.columns.length, max_cols);
    assert.deepEqual(model.content.rows[1].cells.at(-1).path, [1, 'shown']);
    assert.ok(model.note_parts.includes(JSON.stringify({ shown: max_cols, total: max_cols + 1 })));
    inspector.inspectVariable('displayed', { max_rows: 2, max_cols, filter: '9999' });
    assert.equal(model.content.rows.length, 1);
    assert.equal(model.content.rows[0].cells[0].preview_text, '1');
    assert.ok(reads > 0);
  }
}, { tags: ['unit', 'table'] });

tests.add('table CSV resolves columns once and preserves timetable metadata and escaping', function(assert) {
  const { table } = jsl.inter;
  const value = table.timetable([1, 2], [10, 20], ['a|b', 'say "hi"'], {
    VariableNames: ['10', '2'], RowNames: ['row 1', 'row 2'], RowTimesName: 'Time'
  });
  const hasVariable = value.hasVariable.bind(value);
  let lookups = 0;
  value.hasVariable = name => { lookups++; return hasVariable(name); };
  const csv = table.table2csv(value, { Delimiter: '|', WriteRowNames: true });
  assert.equal(csv, ['Time|' + jsl.currentString(502) + '|10|2', '1|row 1|10|"a|b"',
    '2|row 2|20|"say ""hi"""'].join('\n'));
  assert.equal(lookups, value.width());

  const getCell = value.getCell.bind(value);
  value.getCell = (row, name) => row === 0 && name === '10' ? 'custom' : getCell(row, name);
  assert.equal(table.table2csv(value, { Delimiter: '|', WriteRowNames: true }),
    csv.replace('row 1|10|', 'row 1|custom|'));
}, { tags: ['unit', 'table'] });

tests.add('writetable reports a failed host write without rejecting native success', function(assert) {
  let write_result = false;
  const env = { pathExtName: jsl.inter.env.pathExtName, writeFileSync: () => write_result };
  const runtime = { app_path: jsl.app_path, registerClassDefinition() {},
    currentString: jsl.currentString.bind(jsl), inter: { env, format: jsl.inter.format } };
  const table = new PRDC_JSLAB_LIB_TABLE(runtime);
  const value = PRDC_JSLAB_SANDBOX_TESTS_TABLE_TEST_HELPER.makeSampleTable();
  assert.equal(table.writetable(value, 'ignored.csv'), false);
  write_result = undefined;
  assert.equal(table.writetable(value, 'ignored.csv'), true);
}, { tags: ['unit', 'table'] });

tests.add('setVariable and hasVariable update table columns', function(assert) {
  var T = PRDC_JSLAB_SANDBOX_TESTS_TABLE_TEST_HELPER.makeSampleTable();
  T.setVariable('score', [10, 20, 30]);
  assert.equal(T.hasVariable('score'), true);
  assert.deepEqual(T.getVariable('score'), [10, 20, 30]);
}, { tags: ['unit', 'table'] });

tests.add('selectvars and removevars return projected tables', function(assert) {
  var T = PRDC_JSLAB_SANDBOX_TESTS_TABLE_TEST_HELPER.makeSampleTable();
  var selected = T.selectvars(['label']);
  assert.deepEqual(selected.VariableNames, ['label']);
  assert.equal(selected.width(), 1);

  var removed = T.removevars(['label']);
  assert.deepEqual(removed.VariableNames, ['id']);
  assert.equal(removed.width(), 1);
}, { tags: ['unit', 'table'] });

tests.add('table projections with no columns preserve row count and names across subsets and saves', async function(assert) {
  const table = PRDC_JSLAB_SANDBOX_TESTS_TABLE_TEST_HELPER.makeSampleTable();
  const named = jsl.table.table({ reading: [12, 13, 14] }, { RowNames: ['a', 'b', 'c'] });
  const removed = table.removevars(table.VariableNames);
  const selected = named.selectvars([]);
  assert.deepEqual(removed.size(), [3, 0]);
  assert.deepEqual(removed.ismissing().size(), [3, 0]);
  assert.deepEqual(removed.subsetRows([1, 2]).size(), [2, 0]);
  assert.deepEqual(selected.size(), [3, 0]);
  assert.deepEqual(selected.subsetRows([2, 0]).RowNames, ['c', 'a']);

  const serializer = jsl.inter.basic._workspace_serializer;
  const timetable = jsl.table.timetable([10, 20], { reading: [1, 2] }, { RowTimesName: 'SampleTime' });
  for(const value of [removed, selected, timetable]) {
    const payload = serializer.serializeObject(value);
    const node = payload.nodes[payload.root.$ref];
    assert.equal(Object.hasOwn(node.properties, 'jsl'), false);
    assert.equal(Object.hasOwn(node.properties, '_jsl'), false);
    Object.assign(node.properties, { jsl: null, _jsl: null });
    const { value: restored } = await serializer.deserializeObject(payload);
    assert.deepEqual(restored.toJSON(), value.toJSON());
    assert.equal(restored.jsl, jsl);
    assert.equal(restored._jsl, jsl);
  }
}, { tags: ['unit', 'table'] });

tests.add('array and record conversion keep rows when there are no variables', function(assert) {
  const { table } = jsl;
  for(const convert of [
    options => table.array2table([[], []], options),
    options => table.struct2table([{}, {}], options)
  ]) {
    const unnamed = convert();
    assert.deepEqual(unnamed.size(), [2, 0]);
    const named = convert({ RowNames: ['first', 'second'] });
    assert.deepEqual(named.size(), [2, 0]);
    assert.deepEqual(named.RowNames, ['first', 'second']);
    assert.deepEqual(named.toArray(), [[], []]);
  }
}, { tags: ['unit', 'table'] });

tests.add('column transformations keep row counts and labels on a zero-column table', function(assert) {
  const named = jsl.table.table({ reading: [12, 13] }, { RowNames: ['first', 'second'] }).selectvars([]);
  const unnamed = jsl.table.table({ reading: [12, 13] }).selectvars([]);
  for(const input of [named, unnamed]) {
    for(const transform of [
      table => table.fillmissing('constant', 0),
      table => table.renamevars([], []),
      table => table.addvars()
    ]) {
      const result = transform(input);
      assert.deepEqual(result.size(), [2, 0]);
      assert.deepEqual(result.RowNames, input.RowNames);
    }
  }
}, { tags: ['unit', 'table'] });

tests.add('timetables with row times and names can have no data variables', function(assert) {
  const value = jsl.table.timetable([10, 20], { RowTimesName: 'Sample', RowNames: ['a', 'b'] });
  const subset = value.subsetRows([1]);
  assert.deepEqual(value.size(), [2, 0]);
  assert.deepEqual(subset.size(), [1, 0]);
  assert.deepEqual(subset.RowTimes, [20]);
  assert.deepEqual(subset.RowNames, ['b']);
  assert.equal(subset.RowTimesName, 'Sample');
}, { tags: ['unit', 'table'] });

tests.add('timetable cell writes distinguish numeric indices from numeric column names', function(assert) {
  const value = jsl.table.timetable([10, 20], [1, 2], [3, 4], { VariableNames: ['reading', '0'], RowTimesName: 'Sample' });
  value.setCell(0, 0, 11);
  value.setCell(1, '0', 12);
  value.setCell(0, 'Sample', 30);
  assert.equal(value.getCell(0, 0), 11);
  assert.deepEqual(value.getVariable('0'), [3, 12]);
  assert.deepEqual(value.RowTimes, [30, 20]);
}, { tags: ['unit', 'table'] });

tests.add('renamevars renames columns', function(assert) {
  var T = PRDC_JSLAB_SANDBOX_TESTS_TABLE_TEST_HELPER.makeSampleTable();
  var R = T.renamevars(['label'], ['name']);
  assert.equal(R.hasVariable('name'), true);
  assert.equal(R.hasVariable('label'), false);
}, { tags: ['unit', 'table'] });

tests.add('sortrows sorts by selected variable', function(assert) {
  var T = PRDC_JSLAB_SANDBOX_TESTS_TABLE_TEST_HELPER.makeSampleTable();
  var S = T.sortrows('label', 'asc');
  assert.deepEqual(S.getVariable('label'), ['a', 'b', 'c']);
  assert.deepEqual(S.getVariable('id'), [2, 3, 1]);
}, { tags: ['unit', 'table'] });

tests.add('sortrows preserves equal row order when sorting in descending order', function(assert) {
  const columns = { value: [2, null, 1, undefined, 2], id: [1, 2, 3, 4, 5] };
  const sorted = jsl.table.table(columns).sortrows('value', 'desc');
  assert.deepEqual(sorted.getVariable('id'), [1, 5, 3, 2, 4]);
}, { tags: ['unit', 'table'] });

tests.add('filter and rows return subsets', function(assert) {
  var T = PRDC_JSLAB_SANDBOX_TESTS_TABLE_TEST_HELPER.makeSampleTable();
  var F = T.filter(function(row) {
    return row.id >= 2;
  });
  assert.equal(F.height(), 2);
  assert.deepEqual(F.getVariable('id'), [2, 3]);

  var R = T.rows([0, 2]);
  assert.equal(R.height(), 2);
  assert.deepEqual(R.getVariable('id'), [1, 3]);
}, { tags: ['unit', 'table'] });

tests.add('table2array and array2table are consistent', function(assert) {
  var T = PRDC_JSLAB_SANDBOX_TESTS_TABLE_TEST_HELPER.makeSampleTable();
  var A = jsl.table.table2array(T);
  var T2 = jsl.table.array2table(A, { VariableNames: ['id', 'label'] });
  assert.deepEqual(T2.toArray(), T.toArray());
}, { tags: ['unit', 'table'] });

tests.add('groupsummary aggregates grouped values', function(assert) {
  var T = jsl.table.table(
    ['A', 'A', 'B', 'B'],
    [1, 2, 10, 20],
    { VariableNames: ['grp', 'val'] }
  );
  var G = T.groupsummary(['grp'], 'sum', ['val']);
  assert.equal(G.height(), 2);
  assert.ok(G.getVariable('val_sum').includes(3));
  assert.ok(G.getVariable('val_sum').includes(30));
}, { tags: ['unit', 'table'] });

tests.add('groupsummary keeps grouping variables when generated column names collide', function(assert) {
  const { table } = jsl;
  const input = table.table({ GroupCount: [10, 20, 20], value_mean: ['a', 'b', 'b'], value: [1, 2, 3] });
  const result = table.groupsummary(input, ['GroupCount', 'value_mean'], 'mean', 'value');
  assert.deepEqual(result.VariableNames, ['GroupCount', 'value_mean', 'GroupCount_2', 'value_mean_2']);
  assert.deepEqual(result.toColumns(), {
    GroupCount: [10, 20],
    value_mean: ['a', 'b'],
    GroupCount_2: [1, 2],
    value_mean_2: [1, 2.5]
  });
}, { tags: ['unit', 'table'] });

tests.add('varfun scans a large column without copying it for built-in aggregates', function(assert) {
  const samples = new Float64Array(200000).fill(2);
  samples[1] = NaN;
  samples[2] = Infinity;
  const T = jsl.table.table({ samples });
  const column = T.getVariable('samples');
  column.slice = () => { throw Error('Built-in aggregation copied the input column'); };
  try {
    assert.deepEqual(T.varfun('count').getVariable('count_samples'), [199999]);
    assert.deepEqual(T.varfun('max').getVariable('max_samples'), [Infinity]);
    assert.deepEqual(T.varfun('min').getVariable('min_samples'), [2]);
  } finally {
    delete column.slice;
  }
  const result = T.varfun(values => { values[0] = 123; return values[0]; }, { OutputPrefix: 'custom_' });
  assert.deepEqual(result.getVariable('custom_samples'), [123]);
  assert.equal(T.getVariable('samples')[0], 2);
  assert.deepEqual(jsl.table.ismissing(new Float64Array([0, NaN, Infinity])), [false, true, false]);
}, { tags: ['unit', 'table'] });

tests.add('fillmissing handles scalar arrays and table columns', function(assert) {
  var scalar = jsl.table.fillmissing([1, null, 3], 'constant', 0);
  assert.deepEqual(scalar, [1, 0, 3]);

  var T = jsl.table.table([1, null, 3], { VariableNames: ['v'] });
  var F = T.fillmissing('constant', 0);
  assert.deepEqual(F.getVariable('v'), [1, 0, 3]);
}, { tags: ['unit', 'table'] });

tests.add('retime infers the earliest bucket from a large unsorted timetable', function(assert) {
  const row_count = 150000;
  const row_times = Array.from({ length: row_count }, (_, index) => row_count - index);
  const readings = Array(row_count).fill(1);
  const input = jsl.table.timetable(row_times, { reading: readings });
  const output = input.retime(100000, 'sum');
  assert.deepEqual(output.RowTimes.map(time => time.getTime()), [1, 100001]);
  assert.deepEqual(output.getVariable('sum_reading'), [100000, 50000]);
}, { tags: ['unit', 'table'] });

tests.add('retime rejects invalid timestamps and zero-duration buckets before aggregating', function(assert) {
  const invalid = jsl.table.timetable([0, new Date(NaN)], { reading: [1, 2] });
  assert.throws(() => invalid.retime('1 s', 'sum'), jsl.currentString(462));
  const range = jsl.table.timetable([0, 1e16], { reading: [1, 2] });
  assert.throws(() => range.retime('1 s', 'sum'), jsl.currentString(462));

  const mixed = jsl.table.timetable([new Date(1000), '1970-01-01T00:00:02.000Z', 3000], { reading: [1, 2, 3] });
  assert.throws(() => mixed.retime('0 ms', 'sum'), jsl.formatLang(451, { step: '0 ms' }));
  const output = mixed.retime('2 s', 'sum');
  assert.deepEqual(output.RowTimes.map(time => time.getTime()), [1000, 3000]);
  assert.deepEqual(output.getVariable('sum_reading'), [3, 3]);
}, { tags: ['unit', 'table'] });

tests.add('join merges two tables on common key', function(assert) {
  var L = jsl.table.table([1, 2], ['a', 'b'], { VariableNames: ['id', 'left'] });
  var R = jsl.table.table([2, 1], ['B', 'A'], { VariableNames: ['id', 'right'] });
  var J = jsl.table.innerjoin(L, R, { Keys: ['id'] });
  assert.equal(J.height(), 2);
  assert.equal(J.hasVariable('left'), true);
  assert.equal(J.hasVariable('right'), true);
}, { tags: ['unit', 'table'] });

tests.add('outerjoin builds columns directly and preserves duplicate matches and unmatched row order', function(assert) {
  const { table } = jsl;
  const left = table.table({ id: ['a', 'a', 'b'], L: [1, 2, 3] });
  const right = table.table({ key: ['a', 'a', 'c'], R: [4, 5, 6] });
  let height_reads = 0;
  for(const input of [left, right]) {
    const height = input.height.bind(input);
    input.height = () => { height_reads++; return height(); };
  }

  const joined = table.outerjoin(left, right, { LeftKeys: 'id', RightKeys: 'key' });
  assert.deepEqual(joined.VariableNames, ['id', 'L', 'R']);
  assert.deepEqual(joined.getVariable('id'), ['a', 'a', 'a', 'a', 'b', 'c']);
  assert.deepEqual(joined.getVariable('L'), [1, 1, 2, 2, 3, null]);
  assert.deepEqual(joined.getVariable('R'), [4, 5, 4, 5, null, 6]);
  assert.equal(height_reads, 2);
}, { tags: ['unit', 'table'] });

tests.add('joins respect custom cell access for both keys and output values', function(assert) {
  const { table } = jsl;
  const left = table.table({ id: ['a'], L: [1] });
  const right = table.table({ id: ['A'], R: [2] });
  right.getCell = (_row, name) => name === 'id' ? 'a' : 20;
  assert.deepEqual(table.innerjoin(left, right, { Keys: 'id' }).toArray(), [[ 'a', 1, 20 ]]);
}, { tags: ['unit', 'table'] });

tests.add('table joins and summaries keep distinct missing and nonfinite keys separate', function(assert) {
  const keys = [null, undefined, NaN, Infinity, -Infinity, 1n, 1, '1'];
  const values = keys.map((_key, index) => index + 1);
  const table = jsl.table.table(keys, values, { VariableNames: ['key', 'value'] });
  const right = jsl.table.table(keys.slice().reverse(), values.slice().reverse(),
    { VariableNames: ['key', 'value'] });

  const joined = table.innerjoin(right, { Keys: ['key'] });
  assert.equal(joined.height(), keys.length);
  assert.deepEqual(joined.getVariable('value_right'), values);
  const grouped = table.groupsummary('key', 'sum', 'value');
  assert.equal(grouped.height(), keys.length);
  assert.deepEqual(grouped.getVariable('GroupCount'), keys.map(() => 1));
  assert.deepEqual(grouped.getVariable('value_sum'), values);
}, { tags: ['unit', 'table'] });

tests.add('joins keep conflicting column names and values distinct in matched and unmatched rows', function(assert) {
  const left = jsl.table.table({ id: [1, 2], value: ['left 1', 'left 2'], value_right: ['reserved 1', 'reserved 2'] });
  const right = jsl.table.table({ key: [1, 3], value: ['right 1', 'right 3'], value_right2: ['original 1', 'original 3'] });
  const options = { LeftKeys: ['id'], RightKeys: ['key'] };
  const outer = left.outerjoin(right, options);
  assert.deepEqual(outer.VariableNames, ['id', 'value', 'value_right', 'value_right3', 'value_right2']);
  assert.deepEqual(outer.toArray(), [
    [1, 'left 1', 'reserved 1', 'right 1', 'original 1'],
    [2, 'left 2', 'reserved 2', null, null],
    [3, null, null, 'right 3', 'original 3'],
  ]);
  const empty = left.innerjoin(right.rows([1]), options);
  assert.deepEqual(empty.VariableNames, outer.VariableNames);
  assert.equal(empty.height(), 0);
}, { tags: ['unit', 'table'] });

tests.add('table cell reads do not scan the variable names for existing columns', function(assert) {
  const names = Array.from({ length: 100 }, (_, index) => 'channel' + index);
  const columns = Object.fromEntries(names.map((name, index) => [name, [index, index + 1]]));
  const table = jsl.table.table(columns);
  const includes = table.VariableNames.includes;
  let scans = 0;
  table.VariableNames.includes = function(...args) {
    scans++;
    return Reflect.apply(includes, this, args);
  };

  assert.deepEqual(names.map(name => table.getCell(0, name)), names.map((_name, index) => index));
  assert.equal(scans, 0);
  assert.throws(() => table.getCell(0, 'absent'));
}, { tags: ['unit', 'table'] });

tests.add('joins preserve values for numeric-looking column names', function(assert) {
  const left = jsl.table.table({ id: [1], label: ['left'] });
  const right = jsl.table.table({ id: [1], '2': ['right'] });
  const joined = left.join(right, { Keys: ['id'] });
  assert.deepEqual(joined.VariableNames, ['id', 'label', '2']);
  assert.deepEqual(joined.toArray(), [[1, 'left', 'right']]);
}, { tags: ['unit', 'table'] });

tests.add('table construction and transformations keep numeric column names attached to their values', function(assert) {
  const options = { VariableNames: ['label', '2'] };
  const values = [['A', 3], ['B', null]];
  const input = jsl.table.table(['A', 'B'], [3, null], options);
  assert.deepEqual(input.toArray(), values);
  assert.deepEqual(jsl.table.array2table(values, options).toArray(), values);
  assert.deepEqual(jsl.table.struct2table([{ label: 'A', '2': 3 }, { label: 'B', '2': null }], options).toArray(), values);
  assert.deepEqual(input.rows([1]).toArray(), [['B', null]]);
  assert.deepEqual(input.selectvars(['2', 'label']).toArray(), [[3, 'A'], [null, 'B']]);
  assert.deepEqual(input.fillmissing('constant', 0).toArray(), [['A', 3], ['B', 0]]);
  assert.deepEqual(jsl.table.table({ A: [1], B: [2] }, { VariableNames: ['B', 'A'] }).toArray(), [[1, 2]]);
}, { tags: ['unit', 'table'] });

tests.add('one-column CSV round trips preserve rows with missing cells', function(assert) {
  let csv;
  const env = { checkFile: () => true, readFileSync: () => csv };
  const runtime = { app_path: jsl.app_path, registerClassDefinition() {},
    currentString: jsl.currentString.bind(jsl), inter: { env, format: jsl.inter.format } };
  const table = new PRDC_JSLAB_LIB_TABLE(runtime);
  const input = table.table({ reading: [null, 2, ' ', null] });

  for(const headers of [true, false]) {
    csv = table.table2csv(input, { WriteVariableNames: headers });
    const output = table.readtable('fixture.csv', { ReadVariableNames: headers });
    assert.deepEqual(output.getVariable(output.VariableNames[0]), [null, 2, null, null]);
  }
}, { tags: ['unit', 'table'] });

tests.add('readtable and readtimetable preserve numeric CSV headers in file order', function(assert) {
  const env = { checkFile: () => true, readFileSync: () => 'time,label,2\n1000,A,3\n2000,B,4\n' };
  const runtime = { app_path: jsl.app_path, registerClassDefinition() {},
    currentString: jsl.currentString.bind(jsl), inter: { env, format: jsl.inter.format } };
  const table = new PRDC_JSLAB_LIB_TABLE(runtime);
  const rows = table.readtable('fixture.csv');
  assert.deepEqual(rows.VariableNames, ['time', 'label', '2']);
  assert.deepEqual(rows.toArray(), [[1000, 'A', 3], [2000, 'B', 4]]);
  const timed = table.readtimetable('fixture.csv');
  assert.deepEqual(timed.RowTimes.map(time => time.getTime()), [1000, 2000]);
  assert.deepEqual(timed.VariableNames, ['label', '2']);
  assert.deepEqual(timed.toArray(), [['A', 3], ['B', 4]]);
}, { tags: ['unit', 'table'] });

tests.add('CSV headers and record fields keep their values when they match object properties', function(assert) {
  const env = { checkFile: () => true,
    readFileSync: () => 'time,__proto__,constructor,toString\n1000,A,B,C\n2000,D,E,F\n' };
  const runtime = { app_path: jsl.app_path, registerClassDefinition() {},
    currentString: jsl.currentString.bind(jsl), inter: { env, format: jsl.inter.format } };
  const table = new PRDC_JSLAB_LIB_TABLE(runtime);
  const rows = table.readtable('fixture.csv');
  assert.deepEqual(rows.VariableNames, ['time', '__proto__', 'constructor', 'toString']);
  assert.deepEqual(rows.getVariable('__proto__'), ['A', 'D']);
  assert.deepEqual(rows.rows(row => row.__proto__ === 'D').toArray(), [[2000, 'D', 'E', 'F']]);
  const record = rows.toObjectRows()[0];
  assert.equal(Object.hasOwn(record, '__proto__'), true);
  assert.equal(Object.getPrototypeOf(record), Object.prototype);
  assert.deepEqual(rows.toColumns().__proto__, ['A', 'D']);
  assert.deepEqual(rows.selectvars('constructor').addvars({ ['__proto__']: [1, 2] }).toArray(),
    [['B', 1], ['E', 2]]);
  const timed = table.readtimetable('fixture.csv');
  assert.deepEqual(timed.toArray(), [['A', 'B', 'C'], ['D', 'E', 'F']]);
  assert.equal(timed.toObjectRows()[0].__proto__, 'A');

  const mixed = table.struct2table([{ constructor: 'B', toString: 'C' }, {}]);
  assert.deepEqual(mixed.toArray(), [['B', 'C'], [undefined, undefined]]);
}, { tags: ['unit', 'table'] });

exports.MODULE_TESTS = tests;
