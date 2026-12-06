/**
 * @file Editor workflows shared by the real Electron and Web interfaces
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('GUI Editor saves and runs the document, current line and section', async function(assert) {
  const { main } = gui_test_app;
  const content = '/// section\nvar gui_editor_source = jsl.current_script;\nvar gui_editor_reading = 47;';
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-shared-editor', '', async (editor, filename) => {
    const file = JSON.stringify(filename);
    const setSource = source => editor.evaluate((filename, source) => {
      const [script] = win_editor.script_manager.getScriptByPath(filename);
      script.code_editor.setValue(source);
    }, filename, source);
    await setSource(content);
    await editor.waitVisible('#save-menu');
    await editor.click('#save-menu');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(readFile(' + file + ', "utf8") !== ' + JSON.stringify(content) + ') throw Error("Editor save mismatch");',
      'gui-editor-save-verified');
    const revised = content + ' // changed before running';
    await setSource(revised);
    for(const [control, selection] of [['#run-menu', ''], ['#editor-context-run-line', ', 3'],
      ['#editor-context-run-section', ', [2,3]']]) {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_editor_reading;',
        'gui-editor-reset-' + control);
      if(selection) {
        await editor.rightClick('.CodeMirror:not([style*="display: none"]) .CodeMirror-code > div:nth-child(3) pre');
      }
      await editor.waitVisible(control);
      await editor.click(control);
      if(selection) await editor.waitVisible('#editor-context-menu', false);
      const command = 'run(' + file + selection + ')';
      await main.waitFor(command => win_main.command_history.history.includes(command), 'submitted ' + command, 10000, command);
      await PRDC_JSLAB_GUI_TESTER.confirmScriptDirectory(main);
      await main.waitFor(() => !win_main.evaluating &&
        document.querySelector('#workspace [variable="gui_editor_reading"]'), 'Editor script result');
      if(!selection) {
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(readFile(' + file + ', "utf8") !== ' + JSON.stringify(revised) + ') throw Error("Run did not save the edits");',
          'gui-editor-run-saved-edits');
      }
    }
    assert.equal(await main.evaluate(command => win_main.command_history.history.includes(command),
      'run(' + file + ', [2,3])'), true);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(gui_editor_source !== ' + file + ') throw Error("Editor ran a different script");',
      'gui-editor-source-verified');
  });
  await PRDC_JSLAB_GUI_TESTER.runCommand(main,
    'delete globalThis.gui_editor_reading; delete globalThis.gui_editor_source;', 'gui-editor-workspace-cleaned');
}, { tags: ['gui', 'integration', 'editor-run-actions'], timeout_ms: 60000 });
