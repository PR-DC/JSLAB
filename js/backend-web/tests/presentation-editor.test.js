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

webTest(tests, 'web presentation source tabs and notes update the correct document', async function() {
  var t = GUI, w = await t.presentation(), doc = w.document, c = w.presentation_editor;
  for(var tab of [c.js_editor, c.css_editor, c.html_editor]) {
    tab.show();
    t.eq(c.active_tab, tab.tab);
    t.eq(w.getComputedStyle(tab.code_editor.getWrapperElement()).display, 'block');
  }
  c.html_editor.code_editor.setCursor(0, 40);
  t.input('#slide-notes-body', 'Changed notes', doc);
  t.ok(c.html_editor.code_editor.getValue().includes('Changed notes'));
  t.click('#tab-save', doc);
  t.ok(t.app.fs.readTextFileSync('/workspace/gui-presentation/index.html').includes('Changed notes'));
  c.js_editor.show();
  const source = c.js_editor.code_editor;
  source.setValue('document.lector');
  source.setCursor(0, 'document.lector'.length);
  const suggestions = await w.CodeMirror.hint.javascript(source, source.getOption('hintOptions'));
  t.ok(suggestions?.list.includes('querySelector'), JSON.stringify(suggestions));
  w.CodeMirror.commands.autocomplete(source, null, { completeSingle: false });
  await t.wait(() => [...doc.querySelectorAll('.CodeMirror-hint')]
    .some(hint => hint.textContent === 'querySelector'), 'fuzzy property autocomplete');
});

webTest(tests, 'web presentation first/previous/next/last/number and thumbnail controls navigate', async function() {
  var t = GUI, w = await t.presentation(), doc = w.document, c = w.presentation_editor;
  t.click('#last-slide', doc);
  t.eq(c.current_slide, 1);
  t.click('#prev-slide', doc);
  t.eq(c.current_slide, 0);
  t.click('#next-slide', doc);
  t.eq(c.current_slide, 1);
  t.click('#first-slide', doc);
  t.eq(c.current_slide, 0);
  t.input('#set-slide', '2', doc, 'change');
  t.eq(c.current_slide, 1);
  t.click('.slide-thumb', doc);
  t.eq(c.current_slide, 0);
  await t.wait(() => !doc.querySelector('.slide-thumb.loading'), 'real thumbnail iframe load');
});

for(const [action, expected] of [['insert-after', 3], ['duplicate', 3], ['delete', 1], ['move-up', 2], ['move-down', 2], ['go-to-code', 2]]) {
  webTest(tests, 'web presentation thumbnail menu ' + action + ' edits or selects source', async function(action, expected) {
    var t = GUI, w = await t.presentation(), doc = w.document, c = w.presentation_editor;
    var thumb = doc.querySelector('.slide-thumb:last-child');
    thumb.dispatchEvent(new w.MouseEvent('contextmenu', { clientX: 30, clientY: 30, bubbles: true, cancelable: true }));
    t.eq(c.slide_context_menu.style.display, 'block');
    c.slide_context_menu.querySelector('[data-action="' + action + '"]').click();
    t.eq(c.slide_entries.length, expected);
    t.eq(c.slide_context_menu.style.display, 'none');
    if(action === 'go-to-code') {
      const html = c.html_editor;
      const source = html.code_editor;
      t.ok(html.slide_highlight_lines.length > 0);
      source.setCursor(source.posFromIndex(c.slide_entries.at(-1).end));
      t.eq(html.slide_highlight_lines.length, 0);
    }
  }, action, expected);
}

webTest(tests, 'web presentation drag/drop reorders slides and cleans visual state', async function() {
  var t = GUI, w = await t.presentation(), doc = w.document, c = w.presentation_editor;
  var thumb = doc.querySelector('.slide-thumb'), transfer = new w.DataTransfer();
  thumb.dispatchEvent(new w.DragEvent('dragstart', { dataTransfer: transfer, bubbles: true }));
  t.eq(c.drag_slide_index, 0);
  c.slide_thumbnails.dispatchEvent(new w.DragEvent('dragover', { dataTransfer: transfer, clientY: 10000, bubbles: true, cancelable: true }));
  c.slide_thumbnails.dispatchEvent(new w.DragEvent('drop', { dataTransfer: transfer, clientY: 10000, bubbles: true, cancelable: true }));
  thumb.dispatchEvent(new w.DragEvent('dragend', { bubbles: true }));
  c.slide_thumbnails.dispatchEvent(new w.DragEvent('dragend', { bubbles: true }));
  t.eq(c.drag_slide_index, undefined);
  t.ok(c.html_editor.code_editor.getValue().indexOf('Second') < c.html_editor.code_editor.getValue().indexOf('First'));
});

for(const choice of ['cancel', 'discard', 'save']) {
  webTest(tests, 'web presentation dirty close ' + choice + ' preserves the expected stored source', async function(choice) {
    var t = GUI, w = await t.presentation(), doc = w.document, c = w.presentation_editor;
    c.js_editor.code_editor.setValue('// dirty ' + choice);
    t.eq(c.beforeClose(), false);
    t.eq(t.visible('#close-dialog-cont', doc), true);
    t.click('#close-dialog-' + choice, doc);
    await new Promise(resolve => setTimeout(resolve, 30));
    if(choice === 'cancel') {
      t.eq(t.app.window_manager.windows.has('gui-presentation'), true);
    } else {
      await t.wait(() => !t.app.window_manager.windows.has('gui-presentation'));
    }
    t.eq(t.app.fs.readTextFileSync('/workspace/gui-presentation/main.js'), choice === 'save' ? '// dirty save' : '');
  }, choice);
}

webTest(tests, 'web presentation keyboard save, close cancellation and outside menu dismissal work', async function() {
  var t = GUI, w = await t.presentation(), doc = w.document, c = w.presentation_editor;
  c.js_editor.code_editor.setValue('// keyboard save');
  t.key(doc, 's', { ctrlKey: true });
  t.eq(t.app.fs.readTextFileSync('/workspace/gui-presentation/main.js'), '// keyboard save');
  c.js_editor.code_editor.setValue('// dirty');
  c.beforeClose();
  t.key(doc, 'Escape');
  t.eq(c.close_requested, false);
  c._openSlideContextMenu(0, 10, 10);
  doc.body.click();
  t.eq(c.slide_context_menu.style.display, 'none');
  c._openSlideContextMenu(0, 10, 10);
  t.key(doc, 'Escape');
  t.eq(c.slide_context_menu.style.display, 'none');
  w.CodeMirror.signal(c.html_editor.code_editor, 'keypress', c.html_editor.code_editor, new w.KeyboardEvent('keypress', { key: ';' }));
});
exports.MODULE_TESTS = tests;
