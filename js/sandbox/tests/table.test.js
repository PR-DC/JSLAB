/**
 * @file JSLAB table submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();


tests.add('table constructor creates correct shape and names', function(assert) {
  var T = jsl.table.table({ id: [1, 2, 3], label: ['c', 'a', 'b'] });
  assert.equal(T.height(), 3);
  assert.equal(T.width(), 2);
  assert.deepEqual(T.VariableNames, ['id', 'label']);
  assert.deepEqual(T.getVariable('id'), [1, 2, 3]);
}, { tags: ['table', 'command-window'] });

/**
 * Checks the inspector's rendered table for a real workspace variable.
 * @param {Object} assert Runner assertion service.
 * @param {string} setup Command defining the test variable and tracked sample.
 * @param {Object} options Inspector options.
 * @param {Object} expected Expected visible row and column details.
 * @returns {Promise<void>}
 */
async function checkTablePreview(assert, setup, options, expected) {
  const { main } = gui_test_app;
  const inspect = async (parameters, marker) => {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'inspectVariable("gui_preview_value", ' + JSON.stringify(parameters) + ');', marker);
    return main.evaluate(() => {
      const inspector = [...document.querySelectorAll('#command-window-messages .jslab-inspector')].at(-1);
      const rows = Array.from(inspector.querySelectorAll('tbody tr'));
      return {
        meta: inspector.querySelector('.jslab-inspector-meta')?.textContent,
        note: inspector.querySelector('.jslab-inspector-note')?.textContent,
        columns: inspector.querySelectorAll('thead th').length,
        rows: rows.map(row => Array.from(row.cells, cell => cell.textContent)),
        last_path: rows.at(-1)?.lastElementChild?.dataset.path
      };
    });
  };
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, setup, 'table-preview-ready');
    const preview = await inspect(options, 'table-preview-rendered');
    assert.equal(preview.rows.length, 2);
    if(expected.columns) {
      assert.equal(preview.columns, expected.columns);
      assert.deepEqual(JSON.parse(preview.last_path), [1, 'shown']);
      assert.ok(preview.note.includes(String(expected.columns + 1)));
    } else {
      assert.ok(preview.meta.split(' | ').some(part => part.endsWith('256 x 1')), preview.meta);
    }
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'Inspector preview leaves hidden samples unread',
      fun: function(assert) { assert.equal(globalThis.gui_preview_reads, 0); }
    }, assert);
    const filtered = await inspect({ ...options, filter: '9999' }, 'table-preview-filtered');
    assert.equal(filtered.rows.length, 1);
    assert.equal(filtered.rows[0][0], expected.filtered_row);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'Inspector filtering reads the matching sample',
      fun: function(assert, total) {
        assert.ok(globalThis.gui_preview_reads > 0);
        assert.equal(globalThis.gui_preview_value.getInspectorRows().length, total);
      }
    }, assert, expected.total);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'delete globalThis.gui_preview_value; delete globalThis.gui_preview_reads;', 'table-preview-removed');
  }
}

if(globalThis.gui_test_app) {
  tests.add('table and timetable previews build only visible rows and report the full height', async function(assert) {
    for(const constructor of ['table', 'timetable']) {
      const row_times = constructor === 'timetable' ? 'samples, ' : '';
      await checkTablePreview(assert, `{
        const samples = Array.from({ length: 256 }, (_, index) => index);
        globalThis.gui_preview_reads = 0;
        globalThis.gui_preview_value = ${constructor}(${row_times}{ reading: samples });
        Object.defineProperty(gui_preview_value._columns.reading, '255', {
          get() { globalThis.gui_preview_reads++; return 9999; }
        });
      }`, { max_rows: 2 }, { filtered_row: '255', total: 256 });
    }
  }, { tags: ['gui', 'table'], timeout_ms: 45000 });

  tests.add('table and timetable previews skip hidden columns until a filter needs them', async function(assert) {
    for(const [index, constructor] of ['table', 'timetable'].entries()) {
      const row_times = constructor === 'timetable' ? '[10, 20], ' : '';
      await checkTablePreview(assert, `{
        globalThis.gui_preview_reads = 0;
        globalThis.gui_preview_value = ${constructor}(${row_times}{ shown: [1, 2], hidden: [3, 4] },
          { RowNames: ['A', 'B'] });
        Object.defineProperty(gui_preview_value._columns.hidden, '1', {
          get() { globalThis.gui_preview_reads++; return 9999; }
        });
      }`, { max_rows: 2, max_cols: 3 + index }, { columns: 3 + index, filtered_row: '1', total: 2 });
    }
  }, { tags: ['gui', 'table'], timeout_ms: 45000 });
}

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('writetable rejects invalid destinations and writes a valid CSV file', function(assert, directory) {
  const { table } = jsl.inter;
  const input = table.table({ id: [1, 2, 3], label: ['c', 'a', 'b'] });
  assert.throws(() => table.writetable(input, ''), jsl.currentString(461));
  const folder = pathJoin(directory, 'existing.csv');
  assert.equal(mkdir(folder), true);
  assert.throws(() => table.writetable(input, folder), /@writeFileSync:/);
  assert.equal(existDirectory(folder), true);
  assert.equal(existFile(folder), false);
  const file = pathJoin(directory, 'table.csv');
  assert.equal(table.writetable(input, file), true);
  assert.deepEqual(table.readtable(file).toArray(), input.toArray());
}, { tags: ['table', 'command-window'], workspace_directory: {} });

tests.add('setVariable and hasVariable update table columns', function(assert) {
  var T = jsl.table.table({ id: [1, 2, 3], label: ['c', 'a', 'b'] });
  T.setVariable('score', [10, 20, 30]);
  assert.equal(T.hasVariable('score'), true);
  assert.deepEqual(T.getVariable('score'), [10, 20, 30]);
}, { tags: ['table', 'command-window'] });

tests.add('selectvars and removevars return projected tables', function(assert) {
  var T = jsl.table.table({ id: [1, 2, 3], label: ['c', 'a', 'b'] });
  var selected = T.selectvars(['label']);
  assert.deepEqual(selected.VariableNames, ['label']);
  assert.equal(selected.width(), 1);

  var removed = T.removevars(['label']);
  assert.deepEqual(removed.VariableNames, ['id']);
  assert.equal(removed.width(), 1);
}, { tags: ['table', 'command-window'] });

tests.add('table projections with no columns preserve row count and names across subsets and saves', async function(assert, directory) {
  const table = jsl.table.table({ id: [1, 2, 3], label: ['c', 'a', 'b'] });
  const named = jsl.table.table({ reading: [12, 13, 14] }, { RowNames: ['a', 'b', 'c'] });
  const removed = table.removevars(table.VariableNames);
  const selected = named.selectvars([]);
  assert.deepEqual(removed.size(), [3, 0]);
  assert.deepEqual(removed.ismissing().size(), [3, 0]);
  assert.deepEqual(removed.subsetRows([1, 2]).size(), [2, 0]);
  assert.deepEqual(selected.size(), [3, 0]);
  assert.deepEqual(selected.subsetRows([2, 0]).RowNames, ['c', 'a']);

  const timetable = jsl.table.timetable([10, 20], { reading: [1, 2] }, { RowTimesName: 'SampleTime' });
  const values = [removed, selected, timetable];
  const file = pathJoin(directory, 'tables.json');
  globalThis.gui_saved_tables = values;
  try {
    save(file, 'gui_saved_tables');
    const payload = JSON.parse(readFile(file, 'utf8'));
    const table_nodes = Object.values(payload.nodes).filter(node =>
      ['PRDC_JSLAB_TABLE', 'PRDC_JSLAB_TIMETABLE'].includes(node.class_name));
    assert.equal(table_nodes.length, values.length);
    for(const node of table_nodes) {
      assert.equal(Object.hasOwn(node.properties, 'jsl'), false);
      assert.equal(Object.hasOwn(node.properties, '_jsl'), false);
      Object.assign(node.properties, { jsl: null, _jsl: null });
    }
    assert.ok(writeFile(file, JSON.stringify(payload)) !== false);
    const scope = {};
    assert.ok(await load(scope, file));
    for(const [index, value] of scope.gui_saved_tables.entries()) {
      assert.deepEqual(value.toJSON(), values[index].toJSON());
      assert.equal(value.jsl, jsl);
      assert.equal(value._jsl, jsl);
    }
  } finally {
    delete globalThis.gui_saved_tables;
  }
}, { tags: ['table', 'command-window'], workspace_directory: {} });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('timetables with row times and names can have no data variables', function(assert) {
  const value = jsl.table.timetable([10, 20], { RowTimesName: 'Sample', RowNames: ['a', 'b'] });
  const subset = value.subsetRows([1]);
  assert.deepEqual(value.size(), [2, 0]);
  assert.deepEqual(subset.size(), [1, 0]);
  assert.deepEqual(subset.RowTimes, [20]);
  assert.deepEqual(subset.RowNames, ['b']);
  assert.equal(subset.RowTimesName, 'Sample');
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('timetable cell writes distinguish numeric indices from numeric column names', function(assert) {
  const value = jsl.table.timetable([10, 20], [1, 2], [3, 4], { VariableNames: ['reading', '0'], RowTimesName: 'Sample' });
  value.setCell(0, 0, 11);
  value.setCell(1, '0', 12);
  value.setCell(0, 'Sample', 30);
  assert.equal(value.getCell(0, 0), 11);
  assert.deepEqual(value.getVariable('0'), [3, 12]);
  assert.deepEqual(value.RowTimes, [30, 20]);
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('renamevars renames columns', function(assert) {
  var T = jsl.table.table({ id: [1, 2, 3], label: ['c', 'a', 'b'] });
  var R = T.renamevars(['label'], ['name']);
  assert.equal(R.hasVariable('name'), true);
  assert.equal(R.hasVariable('label'), false);
}, { tags: ['table', 'command-window'] });

tests.add('sortrows sorts by selected variable', function(assert) {
  var T = jsl.table.table({ id: [1, 2, 3], label: ['c', 'a', 'b'] });
  var S = T.sortrows('label', 'asc');
  assert.deepEqual(S.getVariable('label'), ['a', 'b', 'c']);
  assert.deepEqual(S.getVariable('id'), [2, 3, 1]);
}, { tags: ['table', 'command-window'] });

tests.add('sortrows preserves equal row order when sorting in descending order', function(assert) {
  const columns = { value: [2, null, 1, undefined, 2], id: [1, 2, 3, 4, 5] };
  const sorted = jsl.table.table(columns).sortrows('value', 'desc');
  assert.deepEqual(sorted.getVariable('id'), [1, 5, 3, 2, 4]);
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('filter and rows return subsets', function(assert) {
  var T = jsl.table.table({ id: [1, 2, 3], label: ['c', 'a', 'b'] });
  var F = T.filter(function(row) {
    return row.id >= 2;
  });
  assert.equal(F.height(), 2);
  assert.deepEqual(F.getVariable('id'), [2, 3]);

  var R = T.rows([0, 2]);
  assert.equal(R.height(), 2);
  assert.deepEqual(R.getVariable('id'), [1, 3]);
}, { tags: ['table', 'command-window'] });

tests.add('table2array and array2table are consistent', function(assert) {
  var T = jsl.table.table({ id: [1, 2, 3], label: ['c', 'a', 'b'] });
  var A = jsl.table.table2array(T);
  var T2 = jsl.table.array2table(A, { VariableNames: ['id', 'label'] });
  assert.deepEqual(T2.toArray(), T.toArray());
}, { tags: ['table', 'command-window'] });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('fillmissing handles scalar arrays and table columns', function(assert) {
  var scalar = jsl.table.fillmissing([1, null, 3], 'constant', 0);
  assert.deepEqual(scalar, [1, 0, 3]);

  var T = jsl.table.table([1, null, 3], { VariableNames: ['v'] });
  var F = T.fillmissing('constant', 0);
  assert.deepEqual(F.getVariable('v'), [1, 0, 3]);
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('retime infers the earliest bucket from a large unsorted timetable', function(assert) {
  const row_count = 150000;
  const row_times = Array.from({ length: row_count }, (_, index) => row_count - index);
  const readings = Array(row_count).fill(1);
  const input = jsl.table.timetable(row_times, { reading: readings });
  const output = input.retime(100000, 'sum');
  assert.deepEqual(output.RowTimes.map(time => time.getTime()), [1, 100001]);
  assert.deepEqual(output.getVariable('sum_reading'), [100000, 50000]);
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('join merges two tables on common key', function(assert) {
  var L = jsl.table.table([1, 2], ['a', 'b'], { VariableNames: ['id', 'left'] });
  var R = jsl.table.table([2, 1], ['B', 'A'], { VariableNames: ['id', 'right'] });
  var J = jsl.table.innerjoin(L, R, { Keys: ['id'] });
  assert.equal(J.height(), 2);
  assert.equal(J.hasVariable('left'), true);
  assert.equal(J.hasVariable('right'), true);
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('joins respect custom cell access for both keys and output values', function(assert) {
  const { table } = jsl;
  const left = table.table({ id: ['a'], L: [1] });
  const right = table.table({ id: ['A'], R: [2] });
  right.getCell = (_row, name) => name === 'id' ? 'a' : 20;
  assert.deepEqual(table.innerjoin(left, right, { Keys: 'id' }).toArray(), [[ 'a', 1, 20 ]]);
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('joins preserve values for numeric-looking column names', function(assert) {
  const left = jsl.table.table({ id: [1], label: ['left'] });
  const right = jsl.table.table({ id: [1], '2': ['right'] });
  const joined = left.join(right, { Keys: ['id'] });
  assert.deepEqual(joined.VariableNames, ['id', 'label', '2']);
  assert.deepEqual(joined.toArray(), [[1, 'left', 'right']]);
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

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
}, { tags: ['table', 'command-window', 'runtime-workspace-data'] });

tests.add('one-column CSV round trips preserve rows with missing cells', function(assert, directory) {
  const { table } = jsl.inter;
  const input = table.table({ reading: [null, 2, ' ', null] });
  for(const headers of [true, false]) {
    const file = pathJoin(directory, headers ? 'named.csv' : 'unnamed.csv');
    assert.equal(table.writetable(input, file, { WriteVariableNames: headers }), true);
    const output = table.readtable(file, { ReadVariableNames: headers });
    assert.deepEqual(output.getVariable(output.VariableNames[0]), [null, 2, null, null]);
  }
}, { tags: ['table', 'command-window'], workspace_directory: {} });

tests.add('readtable and readtimetable preserve numeric CSV headers in file order', function(assert, directory) {
  const { table } = jsl.inter;
  const file = pathJoin(directory, 'fixture.csv');
  assert.ok(writeFile(file, 'time,label,2\n1000,A,3\n2000,B,4\n') !== false);
  const rows = table.readtable(file);
  assert.deepEqual(rows.VariableNames, ['time', 'label', '2']);
  assert.deepEqual(rows.toArray(), [[1000, 'A', 3], [2000, 'B', 4]]);
  const timed = table.readtimetable(file);
  assert.deepEqual(timed.RowTimes.map(time => time.getTime()), [1000, 2000]);
  assert.deepEqual(timed.VariableNames, ['label', '2']);
  assert.deepEqual(timed.toArray(), [['A', 3], ['B', 4]]);
}, { tags: ['table', 'command-window'], workspace_directory: {} });

tests.add('CSV headers and record fields keep their values when they match object properties', function(assert, directory) {
  const { table } = jsl.inter;
  const file = pathJoin(directory, 'fixture.csv');
  assert.ok(writeFile(file, 'time,__proto__,constructor,toString\n1000,A,B,C\n2000,D,E,F\n') !== false);
  const rows = table.readtable(file);
  assert.deepEqual(rows.VariableNames, ['time', '__proto__', 'constructor', 'toString']);
  assert.deepEqual(rows.getVariable('__proto__'), ['A', 'D']);
  assert.deepEqual(rows.rows(row => row.__proto__ === 'D').toArray(), [[2000, 'D', 'E', 'F']]);
  const record = rows.toObjectRows()[0];
  assert.equal(Object.hasOwn(record, '__proto__'), true);
  assert.equal(Object.getPrototypeOf(record), Object.prototype);
  assert.deepEqual(rows.toColumns().__proto__, ['A', 'D']);
  assert.deepEqual(rows.selectvars('constructor').addvars({ ['__proto__']: [1, 2] }).toArray(),
    [['B', 1], ['E', 2]]);
  const timed = table.readtimetable(file);
  assert.deepEqual(timed.toArray(), [['A', 'B', 'C'], ['D', 'E', 'F']]);
  assert.equal(timed.toObjectRows()[0].__proto__, 'A');

  const mixed = table.struct2table([{ constructor: 'B', toString: 'C' }, {}]);
  assert.deepEqual(mixed.toArray(), [['B', 'C'], [undefined, undefined]]);
}, { tags: ['table', 'command-window'], workspace_directory: {} });

exports.MODULE_TESTS = tests;
