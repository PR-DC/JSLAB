/**
 * @file Live paused Workspace and Inspector workflows
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('Paused Inspector reads descriptors, edits real values and drops results from an old frame', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const replies = fixtures['console-reply-gate'];
  const object = 'gui_inspect_object';
  const caller = 'gui_inspect_caller';
  const dialog = '#inspector-input-container';
  const input = '#inspector-input-field-1';
  const marker = '[data-gui-paused-inspector]';
  const native = Boolean(globalThis.gui_desktop);
  const source = [
    'var gui_inspect_getter_calls = 0;',
    'function guiInspectParent() {',
    '  let ' + caller + ' = 12;',
    '  return guiInspectChild() + ' + caller + ';',
    '}',
    'function guiInspectChild() {',
    '  let gui_inspect_markup = "<img alt=paused-inspector>";',
    '  let ' + object + ' = { answer: 42, get unsafe() { gui_inspect_getter_calls++; return 9; } };',
    '  Object.defineProperty(' + object + ', "constant", { value: 7, enumerable: true });',
    '  debugger;',
    '  return ' + object + '.answer;',
    '}',
    'var gui_inspect_result = guiInspectParent();'
  ].join('\n');
  const paused = { paused: true };
  const submit = source => command.submitCommand(main, source, paused);
  const error = text => main.waitFor(text => [...document.querySelectorAll('#command-window-messages .error')]
    .some(row => row.textContent.includes(text)), 'the Command Window reports ' + text, 10000, text);
  const markTable = (variable, expected) => main.waitFor((marker, variable, expected) => {
    const view = [...document.querySelectorAll('.jslab-inspector[data-debug-context]')].findLast(view =>
      view.querySelector('.jslab-inspector-title code')?.textContent === variable);
    const rows = [...(view?.querySelectorAll('tbody tr') || [])].map(row => ({
      key: row.cells[0].textContent.trim(), value: row.cells[1].textContent.trim(),
      editable: row.cells[1].classList.contains('jslab-inspector-cell-editable')
    }));
    if(JSON.stringify(rows.map(row => row.key)) !== JSON.stringify(expected)) return;
    document.querySelector(marker)?.removeAttribute('data-gui-paused-inspector');
    view.setAttribute('data-gui-paused-inspector', '');
    return rows;
  }, 'the paused Inspector displays ' + expected.join(', '), 10000, marker, variable, expected);

  await command.withEditorScript('gui-paused-inspector', source, async editor => {
    let minimized = false;
    try {
      await editor.click('#run-menu');
      await command.confirmScriptDirectory(main);
      await main.waitFor(() => win_main.debug_paused && win_main.debugger.state.frames[0]?.name === 'guiInspectChild',
        'the Editor pauses inside the child function');
      const row = '#workspace [variable="' + object + '"]';
      await main.waitVisible(row);
      assert.deepEqual(await main.waitFor(() => {
        const cell = document.querySelector('#workspace [variable="gui_inspect_markup"]')?.lastElementChild;
        if(!cell) return;
        return { text: cell.textContent, images: cell.querySelectorAll('img').length };
      }, 'the paused Workspace displays the local string'), { text: '"<img alt=paused-inspector>"', images: 0 });
      if(native) await editor.click('#win-minimize');
      else await main.click('[data-window-id="jslab-web-editor"] .web-window-system-action[title-str="603"]');
      minimized = true;
      const variable = JSON.stringify(object);
      await submit('inspectVariable(' + variable + ', null);');
      const initial = await markTable(object, ['answer', 'unsafe', 'constant']);
      assert.deepEqual(initial, [
        { key: 'answer', value: '42', editable: true },
        { key: 'unsafe', value: await main.evaluate(() => language.currentString(593)), editable: false },
        { key: 'constant', value: '7', editable: false }
      ]);
      await command.captureCommandOutput(async lines => {
        await submit('gui_inspect_getter_calls');
        await assert.waitFor(() => lines.includes('0'), 'reading descriptors does not run the getter');
      });

      const cell = marker + ' .jslab-inspector-cell-editable[data-default="42"]';
      await main.doubleClick(cell);
      await main.waitVisible(dialog);
      assert.equal(await main.evaluate(input => document.querySelector(input).value, input), '42');
      await main.fill(input, '43');
      await main.click('#inspector-input-submit');
      await main.waitVisible(dialog, false);
      await main.waitVisible('.jslab-inspector-cell-editable[data-variable="' + object + '"][data-default="43"]');
      await submit('inspectVariable(' + variable + ', {sort_by:"key",sort_dir:"desc",max_rows:2});');
      assert.deepEqual((await markTable(object, ['unsafe', 'constant'])).map(row => row.editable), [false, false]);
      await main.click(marker + ' [data-action="filter"]');
      await main.waitVisible(dialog);
      await main.fill(input, 'answer');
      await main.click('#inspector-input-submit');
      assert.deepEqual(await markTable(object, ['answer']), [{ key: 'answer', value: '43', editable: true }]);
      await submit('inspectSetVariable(' + variable + ', ["answer"], "1; gui_inspect_getter_calls++");');
      await error('first expression is followed by the unexpected character');
      await submit('inspectVariable("gui_inspect_missing_value");');
      await error('gui_inspect_missing_value is not defined');

      const stale = await main.evaluate(() => language.currentString(619));
      await replies.hold('evaluate_debug_expression', object);
      await submit('inspectVariable(' + variable + ');');
      assert.equal((await replies.wait()).success, true);
      const views = await main.evaluate(() => document.querySelectorAll('.jslab-inspector').length);
      await submit('dbup');
      await main.waitVisible('#workspace [variable="' + caller + '"]');
      await replies.release();
      await error(stale);
      assert.equal(await main.evaluate(() => document.querySelectorAll('.jslab-inspector').length), views);
      await main.doubleClick(marker + ' .jslab-inspector-cell-editable');
      await error('@inspector/edit: Error: ' + stale);
      await main.waitVisible(dialog, false);
      await submit('inspectVariable(' + JSON.stringify(caller) + ');');
      await main.waitFor(() => [...document.querySelectorAll('.jslab-inspector-scalar')].at(-1)?.textContent.trim() === '12',
        'the Inspector reads a scalar from the newly selected caller');
      await submit('dbcont');
      await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the paused Inspector script finishes');
      await main.waitVisible(row, false);
      await command.runCommand(main, 'if(gui_inspect_result !== 55 || gui_inspect_getter_calls !== 0) throw Error("Paused inspection changed unexpected values");',
        'gui-paused-inspector-verified');
    } finally {
      await replies.release();
      if(await main.evaluate(dialog => !!document.querySelector(dialog).getClientRects().length, dialog)) {
        await main.click('#inspector-input-cancel');
      }
      if(await main.evaluate(() => win_main.evaluating || win_main.debug_paused)) {
        await main.evaluate(() => win_main.platform.host.send('SandboxWindow', 'interrupt-execution', true));
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the Inspector scenario is idle');
      }
      await command.runCommand(main, 'delete globalThis.guiInspectParent; delete globalThis.guiInspectChild; ' +
        'delete globalThis.gui_inspect_result; delete globalThis.gui_inspect_getter_calls;', 'gui-paused-inspector-cleaned');
      if(minimized) {
        if(native) await command.nativeWindowState(editor, 'restore');
        else await main.click('#editor-menu');
      }
    }
  });
}, { tags: ['gui', 'debugger', 'inspector-controls'], gui_overrides: ['console-reply-gate'], timeout_ms: 55000,
  expected_command_errors: [/first expression is followed by the unexpected character/, /gui_inspect_missing_value is not defined/,
    /^This paused frame is no longer available\.$/, /^@inspector\/edit: Error: This paused frame is no longer available\./] });
