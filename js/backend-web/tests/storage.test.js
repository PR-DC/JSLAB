/**
 * @file Browser application storage tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;
if(!globalThis.gui_test_app) return;

tests.add('Browser storage migrates existing settings and keeps secrets out of persistent storage', async function(assert) {
  const result = await gui_test_app.main.evaluate(() => {
    const Storage = jslab_web.storage.constructor;
    const namespace = 'jslab-gui-storage-' + crypto.randomUUID();
    const first = new Storage(namespace);
    const second = new Storage(namespace + '-neighbor');
    const backing = first.storage;
    const search = namespace + '-legacy-search';
    const panel = namespace + '-legacy-panel';
    const legacyOnly = namespace + '-legacy-only';
    try {
      first.set('language', 'en');
      first.setSecret('openai-api-key', 'test-only-credential');
      const reloaded = new Storage(namespace);
      const saved = {
        language: reloaded.get('language'), secret: first.getSecret('openai-api-key'),
        reloadedSecret: reloaded.getSecret('openai-api-key'), secretPresent: first.hasSecret('openai-api-key'),
        persistedKeys: reloaded._keys()
      };
      first.deleteSecret('openai-api-key');
      const secretDeleted = !first.hasSecret('openai-api-key');
      first.delete('language');

      backing.setItem(search, JSON.stringify(['old search']));
      backing.setItem(panel, '35');
      const migrated = [first.get(search), first.get(panel), backing.getItem(search)];
      backing.setItem(search, JSON.stringify(['stale search']));
      const precedence = first.get(search);
      second.set('language', 'rs');
      first.setSecret('secret', 'temporary');
      first.clear();
      backing.setItem(legacyOnly, JSON.stringify('old value'));
      first.delete(legacyOnly);
      return {
        saved, secretDeleted, migrated, precedence, languageAfterDelete: reloaded.get('language', 'rs'),
        cleared: [first.has(panel), first.has(search), first.hasSecret('secret'), first.has(legacyOnly)],
        neighbor: second.get('language')
      };
    } finally {
      first.clear();
      second.clear();
      for(const key of [search, panel, legacyOnly]) backing.removeItem(key);
    }
  });
  assert.deepEqual(result, {
    saved: { language: 'en', secret: 'test-only-credential', reloadedSecret: '', secretPresent: true, persistedKeys: ['language'] },
    secretDeleted: true,
    migrated: [['old search'], 35, null], precedence: ['old search'], languageAfterDelete: 'rs',
    cleared: [false, false, false, false], neighbor: 'rs'
  });
}, { tags: ['gui', 'web', 'storage'] });
