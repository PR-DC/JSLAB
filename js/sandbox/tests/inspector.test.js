/**
 * @file JSLAB inspector submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');


/** Drives real Inspector output and dialog actions in the shared GUI. */
class InspectorGui {
  /** Runs a Command Window command and waits for its completion. */
  static run(code) {
    return PRDC_JSLAB_GUI_TESTER.runCommand(gui_test_app.main, code, 'inspector-test-' + randomUUID());
  }

  /** Runs a scenario with entries in the real workspace and removes them afterward. */
  static async withValues(code, names, action) {
    try {
      await this.run(code);
      await action();
    } finally {
      await this.run(names.map(name => 'delete globalThis[' + JSON.stringify(name) + '];').join('\n'));
    }
  }

  /** Runs assertions against values in the active workspace. */
  static check(assert, fun) {
    return PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'Inspector workspace state', fun }, assert);
  }

  /** Returns the latest rendered panel and a selector for its controls. */
  static async show(name, options = {}, observe) {
    const { main } = gui_test_app;
    const count = await main.evaluate(() => document.querySelectorAll('.jslab-inspector').length);
    if(observe) await observe();
    else await this.run('inspectVariable(' + JSON.stringify(name) + ', ' + JSON.stringify(options) + ');');
    const id = randomUUID();
    const panel = await main.waitFor((count, name, id) => {
      const root = [...document.querySelectorAll('.jslab-inspector')].slice(count).find(
        node => node.querySelector('.jslab-inspector-title code')?.textContent === name);
      if(!root) return false;
      root.dataset.testInspector = id;
      const toolbar = root.querySelector('.jslab-inspector-action');
      return {
        columns: [...root.querySelectorAll('thead th')].map(th => th.textContent.trim()),
        rows: [...root.querySelectorAll('tbody tr')].map(row => [...row.cells].map(cell => ({
          text: cell.textContent,
          editable: cell.classList.contains('jslab-inspector-cell-editable'),
          path: cell.dataset.path ? JSON.parse(cell.dataset.path) : null,
          default_expr: cell.dataset.default
        }))),
        note: root.querySelector('.jslab-inspector-note')?.textContent || '',
        view: toolbar?.dataset.view,
        sort: toolbar?.dataset.stateSortBy
      };
    }, 'new Inspector panel for ' + name, 10000, count, name, id);
    return { ...panel, selector: '.jslab-inspector[data-test-inspector="' + id + '"]' };
  }

  /** Renders an Inspector panel while collecting instrumentation in the real workspace. */
  static showObserved(assert, name, options, workspace_fixture, fun, ...args) {
    return this.show(name, options, () => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'Observe Inspector preview for ' + name, fun, workspace_fixture
    }, assert, name, options, ...args));
  }

  /** Opens an Inspector dialog and submits the supplied values. */
  static async submit(panel, control, values, double_click = false) {
    const { main } = gui_test_app;
    const selector = panel.selector + ' ' + control;
    if(double_click) await main.doubleClick(selector);
    else await main.click(selector);
    await main.waitVisible('#inspector-input-container');
    for(const [index, value] of values.entries()) {
      await main.fill('#inspector-input-field-' + (index + 1), value);
    }
    await main.click('#inspector-input-submit');
    await main.waitVisible('#inspector-input-container', false);
    await main.waitFor(() => !win_main.evaluating, 'Inspector edit to finish');
  }
}

var tests = new PRDC_JSLAB_TESTS();


tests.add('inspector previews do not evict Command Window object handles', async function(assert) {
  const setup = 'globalThis.guiInspectorRows = { first: { reading: 1 }, second: { reading: 2 }, third: { reading: 3 } };' +
    'globalThis.guiInspectorLogged = { still_available: 42 }; disp(guiInspectorLogged);' +
    'globalThis.guiInspectorHandleCount = jsl.inter.format._console_objects.size;';
  await InspectorGui.withValues(setup, ['guiInspectorRows', 'guiInspectorLogged', 'guiInspectorHandleCount'], async () => {
    const panel = await InspectorGui.show('guiInspectorRows');
    assert.ok(panel.rows[0][2].text.includes('reading: 1'));
    await InspectorGui.check(assert, function(assert) {
      const format = jsl.inter.format;
      assert.equal(format._console_objects.size, guiInspectorHandleCount);
      const id = format._console_object_ids.get(guiInspectorLogged);
      assert.equal(format._consoleProperties(id).success, true);
    });
  });
}, { tags: ['gui', 'inspector'], timeout_ms: 30000 });

tests.add('Inspector shows object accessors without invoking or offering to edit them', async function(assert) {
  const setup = 'globalThis.guiInspectorReads = 0;' +
    'globalThis.guiInspectorSample = (() => { const get = () => { guiInspectorReads++; throw Error("Inspector invoked an accessor"); };' +
    'return Object.defineProperties({ reading: 4 }, { reading_error: { get, enumerable: true },' +
    'constructor: { get }, toArray: { get }, getInspectorColumns: { get } }); })();' +
    'globalThis.guiInspectorRecords = [guiInspectorSample, { reading: 8, reading_error: "ok" }];';
  await InspectorGui.withValues(setup, ['guiInspectorReads', 'guiInspectorSample', 'guiInspectorRecords'], async () => {
    const object = await InspectorGui.show('guiInspectorSample');
    const [value, accessor] = object.rows.map(row => row[2]);
    assert.equal(value.text, '4');
    assert.equal(value.editable, true);
    assert.equal(accessor.text, '[accessor]');
    assert.equal(accessor.editable, false);
    const records = await InspectorGui.show('guiInspectorRecords');
    const [first, second] = records.rows.map(row => row[2]);
    assert.equal(first.text, '[accessor]');
    assert.equal(first.editable, false);
    assert.equal(second.default_expr, '"ok"');
    assert.equal(second.editable, true);
    await InspectorGui.check(assert, function(assert) { assert.equal(guiInspectorReads, 0); });
  });
}, { tags: ['gui', 'inspector'], timeout_ms: 30000 });

tests.add('Inspector previews show array accessors without running them', async function(assert) {
  const setup = 'globalThis.guiInspectorReads = 0; globalThis.guiInspectorVector = [1, 2];' +
    'globalThis.guiInspectorMatrix = [[1, 2], [3, 4]]; globalThis.guiInspectorRows = [[1], [2]];' +
    'Object.defineProperty(guiInspectorVector, "1", { enumerable: true, get() { guiInspectorReads++; return 2; } });' +
    'Object.defineProperty(guiInspectorMatrix[1], "0", { enumerable: true, get() { guiInspectorReads++; return 3; } });' +
    'Object.defineProperty(guiInspectorRows, "1", { enumerable: true, get() { guiInspectorReads++; return [2]; } });';
  await InspectorGui.withValues(setup,
    ['guiInspectorReads', 'guiInspectorVector', 'guiInspectorMatrix', 'guiInspectorRows'], async () => {
      for(const name of ['guiInspectorVector', 'guiInspectorMatrix', 'guiInspectorRows']) {
        const { rows } = await InspectorGui.show(name);
        assert.equal(rows[1][1].text, '[accessor]');
        assert.equal(rows[1][1].editable, false);
      }
      await InspectorGui.check(assert, function(assert) { assert.equal(guiInspectorReads, 0); });
      const filtered = await InspectorGui.show('guiInspectorMatrix', { filter: '3' });
      assert.equal(filtered.rows[0][1].text, '3');
      await InspectorGui.check(assert, function(assert) { assert.ok(guiInspectorReads > 0); });
    });
}, { tags: ['gui', 'inspector'], timeout_ms: 30000 });

tests.add('Inspector edit defaults avoid serializing large or active values during preview', async function(assert) {
  const setup = 'globalThis.guiInspectorReads = 0;' +
    'globalThis.guiInspectorSamples = (() => { const large = "reading".repeat(10000); return {' +
    'normal: { reading: [1, "ok"] }, getter: { get value() { guiInspectorReads++; return 7; } },' +
    'hook: { toJSON() { guiInspectorReads++; return { value: 7 }; } }, large, nested: [large] }; })();';
  await InspectorGui.withValues(setup, ['guiInspectorReads', 'guiInspectorSamples'], async () => {
    const { rows } = await InspectorGui.show('guiInspectorSamples');
    const cells = rows.map(row => row[2]);
    assert.equal(cells[0].default_expr, '{"reading":[1,"ok"]}');
    assert.ok(cells.every(cell => cell.editable));
    assert.deepEqual(cells.slice(1).map(cell => cell.default_expr), ['', '', '', '']);
    await InspectorGui.check(assert, function(assert) { assert.equal(guiInspectorReads, 0); });
  });
}, { tags: ['gui', 'inspector'], timeout_ms: 30000 });

tests.add('read-only Inspector previews serialize only the visible prefix of large strings', async function(assert, fixtures) {
  const sample = 'Reading "sample"\n';
  const value = sample.repeat(10000);
  const setup = 'globalThis.guiInspectorLongSamples = new Map([["sample", ' + JSON.stringify(sample) + '.repeat(10000)]]);';
  await InspectorGui.withValues(setup, ['guiInspectorLongSamples'], async () => {
    const panel = await InspectorGui.showObserved(assert, 'guiInspectorLongSamples', { max_chars: 32 },
      fixtures['workspace-observation'], function(assert, observe, name, options) {
        const lengths = [];
        observe(JSON, 'stringify', (serialize, item) => {
          if(typeof item === 'string' && item.startsWith('Reading ')) lengths.push(item.length);
          return serialize();
        });
        inspectVariable(name, options);
        assert.ok(lengths.length > 0, 'The real Inspector serializes the sample prefix');
        assert.ok(lengths.every(length => length <= options.max_chars), 'Serialized string lengths: ' + lengths.join(', '));
      });
    assert.equal(panel.rows[0][2].text, JSON.stringify(value).slice(0, 29) + '...');
    assert.equal(panel.rows[0][2].editable, false);
  });
}, { tags: ['gui', 'inspector', 'runtime-inspector-observed'], timeout_ms: 30000, gui_overrides: ['workspace-observation'] });

tests.add('matrix previews read only visible cells, except where a filter or sort needs more', async function(assert) {
  const setup = 'globalThis.guiInspectorHidden = 0; globalThis.guiInspectorUnrelated = 0;' +
    'globalThis.guiInspectorMatrix = [new Float64Array([1, 2, 3]), [4, 5, 6], [7, 8, 9]];' +
    'Object.defineProperty(guiInspectorMatrix[0], "length", { get() { throw Error("Custom row length was read"); } });' +
    'Object.defineProperty(guiInspectorMatrix[2], "2", { get() { guiInspectorHidden++; return 99; } });';
  await InspectorGui.withValues(setup, ['guiInspectorHidden', 'guiInspectorUnrelated', 'guiInspectorMatrix'], async () => {
    for(const limit of [2, 2.5]) {
      const panel = await InspectorGui.show('guiInspectorMatrix', { max_rows: limit, max_cols: limit });
      assert.equal(panel.rows.length, 2);
      assert.equal(panel.columns.length, 2);
      assert.ok(panel.note.includes('showing 2 of 3 rows'));
      assert.ok(panel.note.includes('showing 2 of 4 columns'));
    }
    await InspectorGui.check(assert, function(assert) { assert.equal(guiInspectorHidden, 0); });
    const filtered = await InspectorGui.show('guiInspectorMatrix', { max_rows: 1, max_cols: 2, filter: '99' });
    assert.equal(filtered.rows[0][0].text, '2');
    await InspectorGui.run('Object.defineProperty(guiInspectorMatrix[1], "1", { get() { guiInspectorUnrelated++; return 5; } });');
    const sorted = await InspectorGui.show('guiInspectorMatrix', { max_rows: 1, max_cols: 2, sort_by: 'c2', sort_dir: 'desc' });
    assert.equal(sorted.rows[0][0].text, '2');
    assert.deepEqual(sorted.rows[0][1].path, [2, 0]);
    assert.equal(sorted.sort, 'c2');
    assert.ok(sorted.note.includes('showing 1 of 3 rows'));
    const descending = await InspectorGui.show('guiInspectorMatrix', { max_rows: 2, max_cols: 2, sort_by: '__row', sort_dir: 'desc' });
    assert.deepEqual(descending.rows.map(row => row[0].text), ['2', '1']);
    await InspectorGui.check(assert, function(assert) { assert.equal(guiInspectorUnrelated, 0); });
  });
}, { tags: ['gui', 'inspector'], timeout_ms: 30000 });

tests.add('inspector limits vector and object previews while retaining full filter access', async function(assert) {
  const setup = 'globalThis.guiInspectorHidden = 0;' +
    'globalThis.guiInspectorVector = [1, 2, 3]; globalThis.guiInspectorObject = { first: 1, second: 2 };' +
    'globalThis.guiInspectorRecords = [{ shown: 1 }, { shown: 2 }, { shown: 3 }];' +
    'for(const [target, key] of [[guiInspectorVector, "2"], [guiInspectorObject, "last"], [guiInspectorRecords[2], "shown"]]) {' +
    'Object.defineProperty(target, key, { enumerable: true, get() { guiInspectorHidden++; return 9999; } }); }';
  const names = ['guiInspectorVector', 'guiInspectorObject', 'guiInspectorRecords'];
  await InspectorGui.withValues(setup, ['guiInspectorHidden', ...names], async () => {
    for(const name of names) {
      const panel = await InspectorGui.show(name, { max_rows: 2 });
      assert.equal(panel.rows.length, 2);
      assert.ok(panel.note.includes('showing 2 of 3 rows'));
    }
    await InspectorGui.check(assert, function(assert) { assert.equal(guiInspectorHidden, 0); });
    for(const name of names) {
      const panel = await InspectorGui.show(name, { max_rows: 1, filter: '9999' });
      assert.ok(panel.rows[0].some(cell => cell.text === '9999'));
    }
    await InspectorGui.check(assert, function(assert) { assert.equal(guiInspectorHidden, 3); });
  });
}, { tags: ['gui', 'inspector'], timeout_ms: 30000 });

tests.add('inspector keeps missing matrix and record rows visible without cell editors', async function(assert) {
  const setup = 'globalThis.guiInspectorMatrix = Array(2); guiInspectorMatrix[1] = [7];' +
    'globalThis.guiInspectorRecords = Array(2); guiInspectorRecords[1] = { value: 7 };';
  await InspectorGui.withValues(setup, ['guiInspectorMatrix', 'guiInspectorRecords'], async () => {
    for(const [name, view, key] of [['guiInspectorRecords', 'objectRows', 'value'], ['guiInspectorMatrix', 'matrix', 0]]) {
      const panel = await InspectorGui.show(name, { max_rows: 2 });
      assert.equal(panel.view, view);
      assert.equal(panel.rows[0][1].text, 'undefined');
      assert.equal(panel.rows[0][1].editable, false);
      assert.equal(panel.rows[1][1].text, '7');
      assert.deepEqual(panel.rows[1][1].path, [1, key]);
    }
  });
}, { tags: ['gui', 'inspector'], timeout_ms: 30000 });

tests.add('inspector limits Map and Set iteration and reads typed arrays by cell index', async function(assert, fixtures) {
  const setup = `
    globalThis.guiInspectorTyped = new Float64Array([1, 2, 9999]);
    globalThis.guiInspectorMap = new Map([['a', 1], ['b', 2], ['last', 9999]]);
    globalThis.guiInspectorSet = new Set([1, 2, 9999]);
    globalThis.guiInspectorOverrides = 0;
    for(const value of [guiInspectorTyped, guiInspectorSet, guiInspectorMap]) {
      Object.defineProperty(value, ArrayBuffer.isView(value) ? 'length' : 'size', {
        get() { guiInspectorOverrides++; throw Error('Inspector called a custom length or size getter'); }
      });
      value[Symbol.iterator] = () => { guiInspectorOverrides++; throw Error('Inspector called a custom iterator'); };
    }
  `;
  const names = ['guiInspectorTyped', 'guiInspectorMap', 'guiInspectorSet'];
  await InspectorGui.withValues(setup, [...names, 'guiInspectorOverrides'], async () => {
    for(const sorted of [false, true]) {
      const options = sorted ? { max_rows: 1, sort_by: 'value', sort_dir: 'desc' } : { max_rows: 2 };
      for(const name of names) {
        const panel = await InspectorGui.showObserved(assert, name, options, fixtures['workspace-observation'],
          function(assert, observe, name, options) {
            const collection = globalThis[name];
            let seen = 0;
            if(collection instanceof Map || collection instanceof Set) {
              const prototype = collection instanceof Map ? Map.prototype : Set.prototype;
              observe(prototype, collection instanceof Map ? 'entries' : 'values', function*(iterate) {
                for(const entry of iterate()) {
                  if(this === collection) seen++;
                  yield entry;
                }
              });
            }
            inspectVariable(name, options);
            assert.equal(seen, ArrayBuffer.isView(collection) ? 0 : options.sort_by ? 3 : 2);
            assert.equal(guiInspectorOverrides, 0);
          });
        assert.equal(panel.rows.length, options.max_rows);
        assert.ok(panel.note.includes('showing ' + options.max_rows + ' of 3 rows'));
        assert.equal(panel.rows[0].at(-1).text, sorted ? '9999' : '1');
      }
    }
  });
}, { tags: ['gui', 'inspector', 'runtime-inspector-observed'], timeout_ms: 35000, gui_overrides: ['workspace-observation'] });

tests.add('inspectSetVariable updates root and nested values', async function(assert) {
  const setup = 'globalThis.guiInspectorValue = 1;' +
    'globalThis.guiInspectorObject = { child: { x: 2 }, map: new Map([["k", 3]]) };';
  await InspectorGui.withValues(setup, ['guiInspectorValue', 'guiInspectorObject'], async () => {
    const panel = await InspectorGui.show('guiInspectorValue');
    await InspectorGui.submit(panel, '[data-action="edit"]', ['2 + 3']);
    await InspectorGui.check(assert, function(assert) {
      assert.equal(guiInspectorValue, 5);
      assert.equal(inspectSetVariable('guiInspectorObject', ['child', 'x'], '11'), true);
      assert.equal(inspectSetVariable('guiInspectorObject', ['map', 'k'], '99'), true);
      assert.equal(guiInspectorObject.child.x, 11);
      assert.equal(guiInspectorObject.map.get('k'), 99);
    });
    assert.ok(await gui_test_app.main.evaluate(() => !!document.querySelector('#workspace [variable="guiInspectorValue"]')));
  });
}, { tags: ['gui', 'inspector'], timeout_ms: 30000 });

tests.add('inspector edit expressions cannot restore variables or mutate a table after clear', function(assert) {
  const inspector = jsl.inter.inspector;
  jsl.context.guiInspectorValue = 1;
  try {
    assert.equal(inspector.inspectSetVariable('guiInspectorValue', [], 'jsl.clear(), 42'), false);
    assert.equal(Object.hasOwn(jsl.context, 'guiInspectorValue'), false);
    const original = table({ sample: [1] });
    jsl.context.guiInspectorTable = original;
    assert.equal(inspector.inspectTableAction('guiInspectorTable', 'addvar',
      { name: 'newColumn', expression: 'jsl.clear(), 42' }), false);
    assert.equal(Object.hasOwn(jsl.context, 'guiInspectorTable'), false);
    assert.deepEqual(original.VariableNames, ['sample']);
    assert.deepEqual(original.getVariable('sample'), [1]);
  } finally {
    delete jsl.context.guiInspectorValue;
    delete jsl.context.guiInspectorTable;
  }
}, { tags: ['command-window', 'inspector'], timeout_ms: 30000 });

tests.add('inspectSetVariable supports custom setCell branch', async function(assert) {
  const setup = 'globalThis.guiInspectorTable = table({ name: ["one", "two", "three"] });';
  await InspectorGui.withValues(setup, ['guiInspectorTable'], async () => {
    const panel = await InspectorGui.show('guiInspectorTable');
    await InspectorGui.submit(panel, 'tbody tr:nth-child(3) .jslab-inspector-cell-editable', ['"abc"'], true);
    await InspectorGui.check(assert, function(assert) {
      assert.deepEqual(guiInspectorTable.getVariable('name'), ['one', 'two', 'abc']);
    });
  });
}, { tags: ['gui', 'inspector'], timeout_ms: 30000 });

tests.add('inspectTableAction returns false on unsupported action', function(assert) {
  jsl.context.guiInspectorTable = table({ a: [1] });
  try {
    assert.throws(() => jsl.inter.inspector.inspectTableAction('guiInspectorTable', 'unknown-action'),
      error => error.message.includes('@inspectTableAction:') && error.message.includes('unknown-action'));
  } finally {
    delete jsl.context.guiInspectorTable;
  }
}, { tags: ['command-window', 'inspector'], timeout_ms: 30000 });

exports.MODULE_TESTS = tests;
