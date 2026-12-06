/**
 * @file Editor startup in the visible Electron and Web applications
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('The Editor starts with translated controls and renders a real workspace script', async function(assert) {
  const { main } = gui_test_app;
  const source = 'disp("gui-editor-startup");';
  const locale = await main.evaluate(() => language.lang);
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-startup-editor', source, async (editor, filename, surface) => {
    await editor.waitVisible(surface);
    await editor.waitVisible('#save-menu');
    const state = await editor.evaluate(filename => {
      const label = document.querySelector('#save-menu str');
      return { locale: language.lang,
        label: (label.querySelector('lang.' + language.lang) || label).textContent.trim(),
        expected: language.currentString(12), source: win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue() };
    }, filename);
    assert.equal(state.locale, locale);
    assert.equal(state.source, source);
    assert.equal(state.label, state.expected);
    assert.ok(state.label);
    if(globalThis.gui_desktop) {
      assert.ok(await editor.evaluate(() => !config.TEST &&
        app_logger.file === require('electron').ipcRenderer.sendSync('sync-message', 'get-log-file')));
    }
  });
}, { tags: ['gui', 'renderer-startup'], timeout_ms: 30000 });
