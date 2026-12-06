/**
 * @file Arduino diagnostics and code help in the JSLAB editor GUI
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  tests.add('Arduino Editor shows language-server diagnostics, hover and completion and closes the child on reload', async function(assert, fixtures) {
    const { editor } = gui_test_app;
    const peer = fixtures['arduino-language-peer'];
    await PRDC_JSLAB_GUI_TESTER.openEditorScript(peer.sketch);
    const active = await PRDC_JSLAB_GUI_TESTER.activateEditorScript(editor, peer.sketch);
    const tab = await editor.evaluate(path => '.tab[title=' + CSS.escape(path) + ']', peer.sketch);
    try {
      await editor.waitVisible(active + ' .CodeMirror-lint-marker-error');
      assert.equal(await editor.evaluate(path => win_editor.script_manager.getScriptByPath(path)[0].code_editor.getOption('mode'),
        peer.sketch), 'text/x-c++src');
      await editor.hover(active + ' .CodeMirror-code .cm-variable');
      await editor.waitVisible('.jslab-doc-hover-tooltip');
      assert.ok(await editor.evaluate(() => document.querySelector('.jslab-doc-hover-tooltip').textContent.includes('void pinMode')));
      await editor.click(active + ' .CodeMirror-code .cm-variable');
      await editor.press('End');
      await editor.waitFor(path => {
        const editor = win_editor.script_manager.getScriptByPath(path)[0].code_editor;
        return editor.getCursor().ch === editor.getLine(0).length;
      }, 'the caret is at the end of the Arduino identifier', 5000, peer.sketch);
      await editor.press(' ', 2);
      await editor.waitVisible('.CodeMirror-hint');
      assert.equal(await editor.evaluate(() => document.querySelector('.CodeMirror-hint').textContent), 'pinMode');
      await editor.press('Enter');
      await editor.waitVisible(active + ' .CodeMirror-lint-marker-error', false);
      const change = await assert.waitFor(async () => (await peer.messages()).find(event => event.method === 'textDocument/didChange'),
        'the external language server receives the edit');
      assert.equal(change.params.contentChanges[0].text, 'Mode');

      const replaceSketch = async text => {
        await editor.click(active + ' .CodeMirror-lines');
        await editor.press('a', 2);
        await editor.type(text);
      };
      const first = String.fromCodePoint(0x1f600);
      const second = String.fromCodePoint(0x1f601);
      await replaceSketch('//' + first);
      const inserted = await assert.waitFor(async () => (await peer.messages()).find(event => event.method === 'textDocument/didChange' &&
        event.params.contentChanges[0].text === '//' + first), 'the server receives the Unicode sketch line');
      await replaceSketch('//' + second);
      const changed = await assert.waitFor(async () => (await peer.messages()).find(event => event.method === 'textDocument/didChange' &&
        event.params.textDocument.version > inserted.params.textDocument.version), 'the server receives the incremental Unicode edit');
      assert.deepEqual(changed.params.contentChanges, [{
        range: { start: { line: 0, character: 2 }, end: { line: 0, character: 4 } },
        text: second
      }]);

      await editor.send('Page.reload');
      const exited = await assert.waitFor(async () => (await peer.messages()).find(event => event.method === 'process-exited'),
        'the external language server exits after Editor reload');
      assert.ok(exited.pid > 0);
      assert.ok((await peer.messages()).some(event => event.method === 'exit'));
      await assert.waitFor(() => peer.exited(exited.pid), 'the operating system releases the language-server child');
      await editor.waitFor(() => !!globalThis.win_editor?.script_manager, 'the Editor reopens after reload');
    } finally {
      if(await editor.evaluate(tab => !!document.querySelector(tab), tab)) {
        await editor.evaluate(path => win_editor.script_manager.getScriptByPath(path)[0].code_editor.setValue('pin'), peer.sketch);
        await editor.click(tab + ' .tab-close');
        await editor.waitVisible(tab, false);
      }
    }
  }, { tags: ['gui', 'editor-controls', 'arduino', 'editor-arduino-language'], timeout_ms: 30000,
    gui_requires: ['native-arduino-language'], gui_overrides: ['arduino-language-peer'] });
}
