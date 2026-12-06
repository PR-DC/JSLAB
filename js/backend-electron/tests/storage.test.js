/**
 * @file Application storage migration through the live window adapters
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('The application storage migrates legacy values through the live Main window adapter', async function(assert) {
  const key = 'gui-storage-migration-' + randomUUID();
  const result = await gui_test_app.main.evaluate(key => {
    const store = win_main.platform.store;
    const legacy = store._legacy;
    try {
      const fallback = store.get(key, 'missing');
      legacy.setItem(key, 'false');
      const present = store.has(key);
      const migrated = store.get(key, 'missing');
      const removed = legacy.getItem(key) === null;
      legacy.setItem(key, '"stale"');
      const preferred = store.get(key, 'missing');
      store.delete(key);
      return { fallback, present, migrated, removed, preferred,
        existsAfterDelete: store.has(key), legacyAfterDelete: legacy.getItem(key) };
    } finally {
      store.delete(key);
    }
  }, key);
  assert.deepEqual(result, { fallback: 'missing', present: true, migrated: false, removed: true,
    preferred: false, existsAfterDelete: false, legacyAfterDelete: null });
}, { tags: ['gui', 'storage'] });
