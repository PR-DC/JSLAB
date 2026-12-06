/**
 * @file Shared presentation content policy tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('presentation resource MIME types are shared by native and browser transports', async function(assert, directory) {
  assert.equal(await createPresentation(directory, { presentation_mode: 'online' }, false), true);
  const files = [
    ['slides/theme.CSS', 'text/css; charset=utf-8'],
    ['figures/result.webp', 'image/webp'],
    ['runtime/module.wasm', 'application/wasm'],
    ['unknown.data', 'application/octet-stream']
  ];
  for(const [filename] of files) {
    const parent = filename.split('/').slice(0, -1);
    if(parent.length) mkdir(pathJoin(directory, ...parent));
    writeFile(pathJoin(directory, filename), filename);
  }

  const { presentation, windows } = jsl.inter;
  const before = new Set(Object.keys(windows.open_windows));
  try {
    const context = await openPresentation(directory);
    if(presentation._host.embedded_preview) {
      const view = await presentation._host.getCaptureContext(context, context.getWindow().wid);
      for(const [filename, type] of files) {
        const response = await view.fetch(filename);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-type'), type);
        assert.equal(await response.text(), filename);
      }
    } else {
      const embedded = context.document.getElementById('webview');
      await assert.waitFor(async () => {
        try {
          return await embedded.executeJavaScript('typeof presentation !== "undefined"');
        } catch(error) {
          if(!/dom-ready event/.test(error.message)) throw error;
          return false;
        }
      }, 'Native presentation viewer is ready');
      const requests = ['slides/theme.CSS?version=1', ...files.slice(1).map(([filename]) => filename)];
      const responses = await embedded.executeJavaScript(`Promise.all(${JSON.stringify(requests)}.map(async url => {
        const response = await fetch(url);
        return [response.status, response.headers.get('content-type'), await response.text()];
      }))`);
      assert.deepEqual(responses, files.map(([filename, type]) => [200, type, filename]));
    }
  } finally {
    for(const id of Object.keys(windows.open_windows)) {
      if(!before.has(id)) await windows.closeWindow(Number(id));
    }
  }
}, { tags: ['command-window', 'windows', 'presentation', 'runtime-presentation-mime'], workspace_directory: {} });

exports.MODULE_TESTS = tests;
