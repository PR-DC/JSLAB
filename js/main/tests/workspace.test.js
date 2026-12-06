/**
 * @file Main window workspace scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const scenario = { tags: ['gui', 'integration'], timeout_ms: 45000 };

tests.add('GUI filters, selects and inspects a real workspace variable', async function(assert) {
  const { main } = gui_test_app;
  const row = '#workspace [variable="gui_shared_inspect"]';
  const collection = '#workspace [variable="gui_shared_collection"]';
  const search = '#workspace-search';
  const menu = '#workspace-context-menu';
  await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var gui_shared_inspect = 17, gui_shared_collection = new Set([1]);',
    'gui-shared-inspect-created');
  try {
    await main.fill(search, '  GUI_SHARED_INSPECT  ');
    await main.evaluate(row => { document.querySelector(row).dataset.testRow = 'retained'; }, row);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'gui_shared_inspect = "changed";', 'gui-shared-inspect-changed');
    await main.click(row + ' .col-1');
    await main.rightClick(row + ' .col-1');
    await main.waitVisible(menu);
    assert.deepEqual(await main.evaluate(menu => {
      const rows = document.querySelectorAll('#workspace .row[variable]');
      const row = rows[0];
      const bounds = row.getBoundingClientRect();
      const context = document.querySelector(menu).getBoundingClientRect();
      return {
        rows: rows.length,
        selected: win_main.command_window.code_input.getValue(),
        type: row.children[1].textContent,
        retained: row.dataset.testRow,
        context_variable: win_main.workspace.context_variable,
        anchored: context.left <= bounds.right && context.right >= bounds.left &&
          context.top <= bounds.bottom && context.bottom >= bounds.top
      };
    }, menu), {
      rows: 1, selected: 'gui_shared_inspect', type: 'string', retained: 'retained',
      context_variable: 'gui_shared_inspect', anchored: true
    });
    await main.click('#workspace-context-inspect');
    await main.waitVisible(menu, false);
    await main.waitFor(() => !win_main.evaluating &&
      document.querySelector('#command-window-messages .jslab-inspector'), 'workspace inspector');
    await main.click(search);
    await main.press('Escape');
    assert.equal(await main.evaluate(search => document.querySelector(search).value, search), '');
    await main.waitVisible(row);
    await main.waitVisible(collection);
    for(const term of ['object', 'Set']) {
      await main.fill(search, term);
      await main.waitVisible(row, false);
      await main.waitVisible(collection);
    }
    await main.fill(search, 'gui_shared_missing_variable');
    assert.equal(await main.evaluate(() => document.querySelectorAll('#workspace .row[variable]').length), 0);
    assert.equal(await main.evaluate(() => win_main.workspace.context_variable === undefined), true);
  } finally {
    await main.fill(search, '');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_shared_inspect; delete globalThis.gui_shared_collection;',
      'gui-shared-inspect-removed');
  }
}, { ...scenario, tags: [...scenario.tags, 'workspace-filter'] });
