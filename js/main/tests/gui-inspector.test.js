/**
 * @file Inspector input and table actions through the Command Window
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const dialog = '#inspector-input-container';
const field = index => '#inspector-input-field-' + index;
const variable = 'gui_inspector_value';
const draft = 'gui_inspector_draft;';
const options = { tags: ['gui', 'inspector-controls'], timeout_ms: 45000 };

/** Locates the current rendered Inspector action for the test variable. */
async function inspectorAction(main, action, column) {
  const selector = '.jslab-inspector-action[data-variable="' + variable + '"][data-action="' + action + '"]' +
    (column ? '[data-next-sort-by="' + column + '"]' : '');
  const button = await main.waitFor(selector => {
    const buttons = document.querySelectorAll(selector);
    const button = buttons[buttons.length - 1];
    if(!button) return;
    for(const marked of document.querySelectorAll('[data-gui-inspector-action]')) marked.removeAttribute('data-gui-inspector-action');
    button.setAttribute('data-gui-inspector-action', '');
    return '[data-gui-inspector-action]';
  }, 'Inspector ' + action, 5000, selector);
  await main.click(button);
}

/** Reads rendered cells or headings from the most recent view of the test variable. */
function waitForInspectorValues(main, part, text) {
  return main.waitFor((variable, part, text) => {
    const blocks = [...document.querySelectorAll('.jslab-inspector')];
    const model = blocks.findLast(element => [...element.querySelectorAll('.jslab-inspector-action')]
      .some(button => button.dataset.variable === variable));
    const values = Array.from(model?.querySelectorAll(part) || [], node => node.textContent.trim());
    if(JSON.stringify(values) === JSON.stringify(text)) return true;
  }, 'Inspector displays ' + text.join(', '), 7000, variable, part, text);
}

/** Opens a real Inspector for a disposable workspace value. */
async function withInspector(source, action) {
  const { main } = gui_test_app;
  const input = await main.evaluate(() => {
    const command_window = win_main.command_window;
    const input = command_window.code_input.getValue();
    command_window.clear();
    return input;
  });
  await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var ' + variable + ' = ' + source + '; inspectVariable("' + variable + '");',
    'gui-inspector-value-created');
  try {
    await main.evaluate(draft => win_main.command_window.code_input.setValue(draft), draft);
    await action(main);
  } finally {
    if(await main.evaluate(dialog => !!document.querySelector(dialog).getClientRects().length, dialog)) {
      await main.click('#inspector-input-cancel');
    }
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.' + variable + ';', 'gui-inspector-value-removed');
    await main.evaluate(input => win_main.command_window.code_input.setValue(input), input);
  }
}

/** Enters one or two fields using the visible Inspector modal. */
async function submitFields(main, values, keyboard = false) {
  await main.waitVisible(dialog);
  await main.waitVisible('#inspector-input-row-2', values.length === 2);
  for(const [index, value] of values.entries()) await main.fill(field(index + 1), value);
  if(keyboard) await main.press('Enter');
  else await main.click('#inspector-input-submit');
  await main.waitVisible(dialog, false);
}

const source = "table({ label: ['twenty', 'ten', 'thirty'], reading: [20, 10, 30] })";
const readings = 'tbody tr td:nth-child(3)';

tests.add('Inspector filters, sorts and refreshes real table rows while preserving the draft', async function(assert) {
  await withInspector(source, async main => {
    await waitForInspectorValues(main, readings, ['20', '10', '30']);
    await inspectorAction(main, 'filter');
    await submitFields(main, ['twenty'], true);
    await waitForInspectorValues(main, readings, ['20']);
    await inspectorAction(main, 'clear-filter');
    await waitForInspectorValues(main, readings, ['20', '10', '30']);
    await inspectorAction(main, 'table-filter-expr');
    await submitFields(main, ['row.reading > 20']);
    await waitForInspectorValues(main, readings, ['30']);
    await inspectorAction(main, 'table-clear-filter-expr');
    await waitForInspectorValues(main, readings, ['20', '10', '30']);
    await inspectorAction(main, 'sort', 'reading');
    await waitForInspectorValues(main, readings, ['10', '20', '30']);
    await inspectorAction(main, 'sort', 'reading');
    await waitForInspectorValues(main, readings, ['30', '20', '10']);
    const output = await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async () => {
      await inspectorAction(main, 'refresh');
      await main.waitFor(() => !win_main.evaluating, 'Inspector refresh completes');
    });
    assert.ok(output.length > 0, 'Refresh displays a fresh Inspector');
    await waitForInspectorValues(main, readings, ['30', '20', '10']);
    assert.equal(await main.evaluate(() => win_main.command_window.code_input.getValue()), draft);
  });
}, options);

tests.add('Inspector adds, renames and removes table columns and prints current CSV', async function(assert) {
  await withInspector(source, async main => {
    await inspectorAction(main, 'table-addvar');
    await submitFields(main, ['offset', '[21, 11, 31]']);
    await waitForInspectorValues(main, 'tbody tr td:nth-child(4)', ['21', '11', '31']);
    await inspectorAction(main, 'table-addvar');
    await submitFields(main, ['constant', '5']);
    await waitForInspectorValues(main, 'tbody tr td:nth-child(5)', ['5', '5', '5']);
    await inspectorAction(main, 'table-renamevar');
    await submitFields(main, ['offset', 'corrected'], true);
    await main.waitFor(variable => [...document.querySelectorAll('.jslab-inspector-action[data-next-sort-by="corrected"]')]
      .some(button => button.dataset.variable === variable), 'renamed column appears', 5000, variable);
    const csv = ['label,reading,corrected,constant', 'twenty,20,21,5', 'ten,10,11,5', 'thirty,30,31,5'];
    await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async output => {
      await inspectorAction(main, 'table-copy-csv');
      const printed = await assert.waitFor(() => output.find(text => text.startsWith(csv[0])),
        'the Inspector prints the current table CSV');
      assert.deepEqual(printed.trim().split(/\r?\n/), csv);
    });
    await inspectorAction(main, 'table-removevar');
    await submitFields(main, ['corrected']);
    await main.waitFor(() => !win_main.evaluating, 'Inspector removes the selected column');
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'verify Inspector mutations reached the workspace table',
      fun: function(assert, variable) {
        assert.deepEqual(jsl.context[variable].VariableNames, ['label', 'reading', 'constant']);
        assert.deepEqual(jsl.context[variable].getVariable('constant'), [5, 5, 5]);
      }
    }, assert, variable);
  });
}, options);

tests.add('Inspector scalar edits submit expressions and all cancel controls preserve the value', async function(assert) {
  await withInspector('1', async main => {
    for(const method of ['close', 'cancel', 'escape']) {
      await inspectorAction(main, 'edit');
      await main.waitVisible(dialog);
      assert.equal(await main.evaluate(selector => document.querySelector(selector).value, field(1)), '1');
      await main.fill(field(1), '9');
      if(method === 'escape') await main.press('Escape');
      else await main.click('#inspector-input-' + method);
      await main.waitVisible(dialog, false);
    }
    await inspectorAction(main, 'edit');
    await submitFields(main, ['2 + 3'], true);
    await main.waitFor(variable => [...document.querySelectorAll('.jslab-inspector')]
      .findLast(element => element.querySelector('[data-variable="' + variable + '"]'))?.querySelector('.jslab-inspector-scalar')?.textContent.trim() === '5',
    'Inspector displays evaluated value', 5000, variable);
    assert.equal(await main.evaluate(() => win_main.command_window.code_input.getValue()), draft);
  });
}, options);

tests.add('Double-clicking a real Inspector table cell opens the editable value and Cancel leaves it intact', async function(assert) {
  await withInspector(source, async main => {
    const cell = '.jslab-inspector-cell-editable[data-variable="' + variable + '"][data-default="20"]';
    await main.waitVisible(cell);
    await main.doubleClick(cell);
    await main.waitVisible(dialog);
    assert.equal(await main.evaluate(selector => document.querySelector(selector).value, field(1)), '20');
    await main.fill(field(1), '99');
    await main.click('#inspector-input-cancel');
    await main.waitVisible(dialog, false);
    await waitForInspectorValues(main, readings, ['20', '10', '30']);
  });
}, { ...options, tags: [...options.tags, 'main-handler-migration'] });

tests.add('Sandbox reset retires an open Inspector edit before a new workspace starts', async function(assert) {
  await withInspector('1', async main => {
    await inspectorAction(main, 'edit');
    await main.waitVisible(dialog);
    await main.fill(field(1), '2 + 3');
    await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'resetSandbox();');
    await main.waitVisible(dialog, false, null, 20000);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'the pending edit cannot recreate the old variable in the replacement workspace',
      fun: function(assert, variable) {
        assert.equal(typeof jsl.context[variable], 'undefined');
      }
    }, assert, variable);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var ' + variable + ' = 7; inspectVariable("' + variable + '");',
      'gui-inspector-value-replaced');
    await waitForInspectorValues(main, '.jslab-inspector-scalar', ['7']);
  });
}, { ...options, timeout_ms: 60000 });
