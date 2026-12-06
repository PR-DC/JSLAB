/**
 * @file JSLAB shared language tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const strings = require('../../../config/lang.json');
const tests = new PRDC_JSLAB_TESTS();

/** Selects a language using the visible Settings dialog and restores the preference. */
async function withLanguageSelection(action) {
  const { main } = gui_test_app;
  const settings = '#settings-container';
  const original = await main.evaluate(() => language.lang);
  const select = async code => {
    await main.click('#settings-menu');
    try {
      await main.selectOption(settings + ' .set-language', code);
      await main.waitFor(code => language.lang === code, 'host language to switch', 5000, code);
      return await main.evaluate(settings => ({
        settings: document.querySelector(settings + ' .page-header str').innerText.trim(),
        close: document.querySelector('#settings-close').title
      }), settings);
    } finally {
      await main.press('Escape');
      await main.waitVisible(settings, false);
    }
  };
  try {
    await action(main, select);
  } finally {
    await select(original);
  }
}

tests.add('the Editor follows host language preferences across sequential changes', async function(assert) {
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-language-preference', 'let sample = 42;', async editor => {
    await withLanguageSelection(async (main, select) => {
      await select('rsc');
      for(const [code, index] of [['en', 0], ['rs', 1], ['rsc', 2]]) {
        const labels = await select(code);
        await editor.waitFor(code => language.lang === code, 'the Editor language to switch', 5000, code);
        assert.deepEqual(labels, { settings: strings[9][code], close: strings[24][code] });
        assert.equal(await main.evaluate(() => language.store.get('lang_index')), index);
        assert.equal(await editor.evaluate(() => language.lang_index), index);
        if(code === 'en') {
          await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
            name: 'format a real workspace message in the selected language',
            fun: async function(assert) {
              const { lang } = jsl.inter;
              await assert.waitFor(() => lang.lang === 'en', 'the Command Window language');
              assert.equal(lang.currentString(431), 'variable "{name}" not found in workspace.');
              assert.equal(lang.formatLang(431, { name: 'reading' }), 'variable "reading" not found in workspace.');
              assert.equal(lang.formatLang(431), lang.currentString(431));
            }
          }, assert);
        } else if(code === 'rs') {
          assert.equal(await main.evaluate(() => language.formatLang(431, { name: 'reading' })),
            'promenljiva "reading" nije pronadjena u radnom prostoru.');
        }
      }
      if(!globalThis.gui_desktop) {
        try {
          await editor.evaluate(() => language.set('en'));
          assert.equal(await main.evaluate(() => language.store.get('lang_index')), 2);
        } finally {
          await editor.evaluate(() => language.set('rsc'));
        }
      }
    });
  });
}, { tags: ['gui', 'shared', 'language', 'language-ui-migration'], timeout_ms: 45000 });

exports.MODULE_TESTS = tests;
