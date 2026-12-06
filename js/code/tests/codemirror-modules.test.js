/**
 * @file JSLAB code CodeMirror integration tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  tests.add('The real Editor completes Workspace symbols and suppresses numeric and no-op suggestions', async function(assert) {
    const { main } = gui_test_app;
    const symbol = 'guiCodeMirrorExactAq9';
    const longer = symbol + 'Suffix';
    try {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'globalThis.' + symbol + ' = 42;', 'gui-codemirror-workspace-symbol-ready');
      await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-codemirror-completion', '', async (editor, filename, surface) => {
        const hints = '.CodeMirror-hints';
        const read = () => editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue(),
          filename);
        const complete = () => editor.evaluate(async filename => {
          const code = win_editor.script_manager.getScriptByPath(filename)[0].code_editor;
          const response = CodeMirror.hint.javascript(code, null, {});
          if(response === undefined) return null;
          const { list, from, to } = await response;
          return { list, from, to };
        }, filename);
        await editor.click(surface + ' .CodeMirror-lines');
        await editor.type(symbol.slice(0, -2));
        const item = await editor.waitFor(symbol => {
          const hints = [...document.querySelectorAll('.CodeMirror-hints li')];
          const index = hints.findIndex(hint => hint.textContent === symbol);
          return index >= 0 && '.CodeMirror-hints li:nth-child(' + (index + 1) + ')';
        }, 'the actual Workspace symbol appears in the Editor completion list', 8000, symbol);
        await editor.click(item);
        await editor.waitVisible(hints, false);
        assert.equal(await read(), symbol);
        assert.deepEqual(await complete(), {
          list: [], from: { line: 0, ch: 0, sticky: null }, to: { line: 0, ch: symbol.length, sticky: null }
        });

        await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'globalThis.' + longer + ' = 43;', 'gui-codemirror-longer-workspace-symbol-ready');
        const { list } = await complete();
        assert.deepEqual(list.slice(0, 2), [symbol, longer]);
        await editor.click(surface + ' .CodeMirror-lines');
        await editor.press('a', 2);
        await editor.type('12');
        assert.equal(await read(), '12');
        assert.equal(await complete(), null);
        await editor.waitVisible(hints, false);
      });
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.' + symbol + '; delete globalThis.' + longer + ';',
        'gui-codemirror-workspace-symbols-cleared');
    }
  }, { tags: ['gui', 'codemirror-modules'], timeout_ms: 45000 });
}
