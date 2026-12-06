/**
 * @file Browser file-service asset loading tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();

if(globalThis.gui_browser) {
  const { webTest } = require('./browser-test-utils');
  webTest(tests, 'web recursive file listing returns the same ordered names in managed windows and workers', async function() {
    const app = GUI.app;
    const root = '/workspace/recursive-listing-fixture';
    try {
      app.fs.makeDirectorySync(root + '/nested');
      app.fs.writeTextFileSync(root + '/first.txt', '');
      app.fs.writeTextFileSync(root + '/nested/child.txt', '');
      app.fs.writeTextFileSync(root + '/tail.txt', '');
      const code = 'JSON.stringify(allFilesInFolder(' + JSON.stringify(root) + '));';
      const expected = '["first.txt","child.txt","tail.txt"]';
      GUI.eq((await app.ui_sandbox_api.evaluate(code)).value, expected);
      const result = await app.sandbox_api.evaluate(code);
      GUI.eq(result.success, true, JSON.stringify(result));
      GUI.eq(result.value, expected);
    } finally {
      if(app.fs.existsDirectorySync(root)) app.fs.removeSync(root);
      await app.fs.flushWrites();
    }
  });

  webTest(tests, 'web file assets load successfully and allow failed requests to be retried', async function() {
    const Files = GUI.app.files.constructor;
    const script = URL.createObjectURL(new Blob(['globalThis.__JSLAB_TEST_ASSET_LOADED__ = true;'], { type: 'text/javascript' }));
    const dependent = URL.createObjectURL(new Blob(['globalThis.__JSLAB_TEST_DEPENDENT_LOADED__ = globalThis.__JSLAB_TEST_ASSET_LOADED__;'],
      { type: 'text/javascript' }));
    const source = new URL('./lib/missing-file-service-asset.js', document.baseURI).href;
    try {
      const loaded = await Files.loadScripts([
        { source: script, available: () => globalThis.__JSLAB_TEST_ASSET_LOADED__ === true },
        { source: dependent, available: () => globalThis.__JSLAB_TEST_DEPENDENT_LOADED__ === true }
      ]);
      GUI.eq(loaded.length, 2);
      GUI.eq(loaded[0], script);
      GUI.eq(loaded[1], dependent);
      GUI.eq(await Files.loadScript(source, () => globalThis.__JSLAB_TEST_DEPENDENT_LOADED__ === true), source);
      GUI.eq(Files._asset_requests.has(source), false);
    } finally {
      delete globalThis.__JSLAB_TEST_ASSET_LOADED__;
      delete globalThis.__JSLAB_TEST_DEPENDENT_LOADED__;
      URL.revokeObjectURL(script);
      URL.revokeObjectURL(dependent);
    }
    for(let attempt = 0; attempt < 2; attempt++) {
      let failure;
      try {
        await Files.loadScript(source);
      } catch(error) {
        failure = error;
      }
      GUI.ok(failure && failure.message.includes('Unable to load web asset'));
      GUI.eq(Files._asset_requests.has(source), false);
    }
  });
}

exports.MODULE_TESTS = tests;
