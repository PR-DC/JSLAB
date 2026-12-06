/**
 * @file Real web presentation editor and generated preview interactions
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { webTest } = require('./browser-test-utils');
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.gui_browser) {
  exports.MODULE_TESTS = tests;
  return;
}

webTest(tests, 'shared presentation commands create update and preview browser workspace projects', async function() {
  const root = '/workspace/shared-presentation-api';
  const evaluate = code => GUI.app.sandbox_api.evaluate(code);
  GUI.eq((await evaluate('await createPresentation(' + JSON.stringify(root) + ', {}, false);')).value, true);
  const read = name => GUI.app.fs.readTextFileSync(root + '/' + name);
  GUI.ok(read('index.html').includes('res/internal/presentation.js'));
  GUI.ok(read('res/internal/presentation.js').includes('PRDC_JSLAB_PRESENTATION_ELEMENT'));
  GUI.ok(read('res/internal/presentation.css').length > 100);
  GUI.app.fs.writeTextFileSync(root + '/main.js', '// preserved presentation source');
  await evaluate('await updatePresentation(' + JSON.stringify(root) + ');');
  GUI.eq(read('main.js'), '// preserved presentation source');
  await evaluate('await makeStandalonePresentation(' + JSON.stringify(root) + ');');
  GUI.eq(JSON.parse(read('res/internal/config.json')).presentation_mode, 'standalone');
  await evaluate('await makeOnlinePresentation(' + JSON.stringify(root) + ');');
  GUI.eq(JSON.parse(read('res/internal/config.json')).presentation_mode, 'online');
  const previous = new Set(GUI.app.window_manager.windows.keys());
  try {
    for(const api of [GUI.app.sandbox_api, GUI.app.ui_sandbox_api]) {
      await api.evaluate('await openPresentation(' + JSON.stringify(root) + '); true;');
      const preview = [...GUI.app.window_manager.windows.values()].find(win => !previous.has(win.id));
      GUI.ok(preview, 'managed presentation preview');
      await GUI.wait(() => preview.iframe.contentDocument.querySelector('iframe'), 'embedded presentation');
      const source = preview.iframe.contentDocument.querySelector('iframe').srcdoc;
      const resource_map = /__JSLAB_PRESENTATION_RESOURCE_MAP__ = (\{[^\n]+\});/.exec(source);
      GUI.ok(resource_map, 'embedded resource map');
      const url = JSON.parse(resource_map[1])['main.js'];
      GUI.eq(await (await fetch(url)).text(), '// preserved presentation source');
      GUI.eq(GUI.app.window_manager.close(preview.id), true);
      const revoked = await fetch(url).then(() => false, () => true);
      GUI.eq(revoked, true, 'closed preview releases its resource URLs');
    }
  } finally {
    for(const id of GUI.app.window_manager.windows.keys()) {
      if(!previous.has(id)) {
        GUI.app.window_manager.close(id);
      }
    }
    GUI.app.fs.removeSync(root);
    await GUI.app.fs.flushWrites();
  }
  return true;
});

webTest(tests, 'failed browser presentation preview closes its window and releases its assets', async function() {
  const root = '/workspace/failing-presentation-preview';
  const api = GUI.app.ui_sandbox_api;
  const build = api.buildPresentationDocument;
  const windows = GUI.app.window_manager;
  const previous = [...windows.windows.keys()];
  let asset_url;
  try {
    const created = await api.evaluate('await createPresentation(' + JSON.stringify(root) + ', {}, false);');
    GUI.eq(created.value, true);
    api.buildPresentationDocument = (project, signal) => {
      const source = build(project, signal);
      const resources = /__JSLAB_PRESENTATION_RESOURCE_MAP__ = (\{[^\n]+\});/.exec(source);
      asset_url = JSON.parse(resources[1])['main.js'];
      throw Error('Preview initialization failed after allocating its assets.');
    };
    const opening = await api.evaluate('await openPresentation(' + JSON.stringify(root) +
      ').then(() => false, error => error.message);');
    GUI.eq(opening.value, 'Preview initialization failed after allocating its assets.');
    GUI.ok(asset_url, 'failed preview allocated an asset URL');
    GUI.eq([...windows.windows.keys()].filter(id => !previous.includes(id)).length, 0, 'failed preview closed its window');
    GUI.eq(await fetch(asset_url).then(() => false, () => true), true, 'failed preview released its asset');
  } finally {
    api.buildPresentationDocument = build;
    for(const id of windows.windows.keys()) {
      if(!previous.includes(id)) windows.close(id);
    }
    GUI.app.fs.removeSync(root);
    await GUI.app.fs.flushWrites();
  }
});

exports.MODULE_TESTS = tests;
