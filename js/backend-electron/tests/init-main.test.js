/**
 * @file Main Window startup in the visible Electron and Web applications
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('The Main Window starts with translated settings and a working Command Window', async function(assert) {
  const { main } = gui_test_app;
  await main.waitVisible('#settings-menu');
  const settings = await main.evaluate(() => {
    const label = document.querySelector('#settings-menu str');
    return { label: (label.querySelector('lang.' + language.lang) || label).textContent.trim(),
      expected: language.currentString(9) };
  });
  assert.ok(settings.label);
  assert.equal(settings.label, settings.expected);
  await main.click('#settings-menu');
  try {
    await main.waitFocused('#settings-container');
    assert.equal(await main.evaluate(() => document.querySelector('#settings-container .set-language').value),
      await main.evaluate(() => language.lang));
  } finally {
    await main.press('Escape');
    await main.waitVisible('#settings-container', false);
  }
  if(globalThis.gui_desktop) {
    assert.ok(await main.evaluate(() => !config.TEST &&
      app_logger.file === require('electron').ipcRenderer.sendSync('sync-message', 'get-log-file')));
  }
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'evaluate in the ready Command Window',
    fun: function(assert) { assert.equal(6 * 7, 42); }
  }, assert);
}, { tags: ['gui', 'renderer-startup'], timeout_ms: 30000 });
