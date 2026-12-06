/**
 * @file Shared settings migration failure and recovery tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

tests.add('Editor search history survives a failed migration and is available on the next search', async function(assert, fixtures) {
  const command = PRDC_JSLAB_GUI_TESTER;
  const fault = fixtures['editor-storage-write-fault'];
  const key = 'editor_search_history';
  const search = 'guiLegacySearch';
  const source = 'void "' + search + '";';
  const recall = async (editor, surface) => {
    const input = surface + ' .CodeMirror-search-find';
    await editor.click('#editor-more-icon');
    await editor.click('#search-dialog-menu');
    await editor.waitVisible(input);
    await editor.fill(input, '');
    await editor.press('ArrowUp', 1);
    return editor.evaluate(input => document.querySelector(input).value, input);
  };
  const read = editor => editor.evaluate(key => {
    const store = win_editor.platform.store;
    return { saved: store._read(key) ?? null, legacy: store._legacy.getItem(key) };
  }, key);
  await command.withEditorScript('gui-search-migration-owner', '', async () => {
    try {
      await fault.seed(key, [search]);
      await command.withEditorScript('gui-search-migration-failure', source, async (editor, _filename, surface) => {
        assert.equal(await recall(editor, surface), '');
        assert.equal(await fault.failures(), 1);
        assert.deepEqual(await read(editor), { saved: null, legacy: JSON.stringify([search]) });
      });

      await fault.release();
      await command.withEditorScript('gui-search-migration-retry', source, async (retryEditor, _filename, retrySurface) => {
        assert.equal(await recall(retryEditor, retrySurface), search);
        assert.deepEqual(await read(retryEditor), { saved: [search], legacy: null });
      });
    } finally {
      await fault.restore();
    }
  });
}, { tags: ['gui', 'storage'], gui_overrides: ['editor-storage-write-fault'], timeout_ms: 45000 });
