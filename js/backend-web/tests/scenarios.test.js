/**
 * @file Browser keyboard, import/export, failure and delegated control scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { webTest } = require('./browser-test-utils');
var tests = new PRDC_JSLAB_TESTS();
if(!globalThis.gui_test_app) {
  exports.MODULE_TESTS = tests;
  return;
}

if(!globalThis.gui_desktop) {
  tests.add('Closing a managed Web window settles a pending GUI evaluation from its old context', async function(assert) {
    const { main } = gui_test_app;
    const id = await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'open the real managed window',
      return_value: true,
      fun: async function(assert) {
        const wid = openWindow('blank.html');
        assert.equal(await getWindow(wid).ready, true);
        return wid;
      }
    }, assert);
    const window = '[data-window-id="' + id + '"]';
    try {
      await PRDC_JSLAB_GUI_TESTER.withManagedWindow(id, undefined, async surface => {
        let outcome;
        void surface.evaluate(() => {
          globalThis.guiRetiringEvaluation = new Promise(() => {});
          return globalThis.guiRetiringEvaluation;
        }).then(() => { outcome = { resolved: true }; }, error => { outcome = error; });
        await surface.waitFor(() => Boolean(globalThis.guiRetiringEvaluation), 'the old frame has a pending evaluation');
        await main.click(window + ' .web-window-system-action.close');
        await main.waitVisible(window, false);
        const result = await assert.waitFor(() => outcome, 'the retired browser context settles its pending evaluation');
        assert.equal(result.code, 'CDP_CONTEXT_CLOSED');
      });
    } finally {
      if(await main.evaluate(selector => Boolean(document.querySelector(selector)), window)) {
        await main.click(window + ' .web-window-system-action.close');
      }
    }
  }, { tags: ['gui', 'web', 'managed-windows'], timeout_ms: 20000 });
}

tests.add('GUI Command Window history supports selection, navigation, execution and clearing', async function(assert) {
  const { main } = gui_test_app;
  const dialog = '#command-window-history';
  const history = '#command-history > div:last-child';
  const latest = 'var gui_history_new = (globalThis.gui_history_new || 0) + 1; disp("gui-history-execution-" + gui_history_new);';
  const readInput = () => win_main.command_window.code_input.getValue();
  const waitValue = value => main.waitFor(value => !win_main.evaluating &&
    [...document.querySelectorAll('#command-window-messages .data-in')]
      .some(row => row.textContent.includes('gui-history-execution-' + value)), 'history execution result ' + value, 5000, value);
  const setInput = value => main.evaluate(value => {
    const input = win_main.command_window.code_input;
    input.setValue(value);
    input.setCursor(0, value.length);
    input.focus();
  }, value);
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var gui_history_old = 1;', 'gui-history-old-ready');
    await PRDC_JSLAB_GUI_TESTER.submitCommand(main, latest);
    await waitValue('1');
    await main.click(history);
    assert.equal(await main.evaluate(readInput), latest);
    await main.doubleClick(history);
    await waitValue('2');

    await setInput('draft');
    for(const [previous, next, modifiers] of [['ArrowUp', 'ArrowDown', 0], ['p', 'n', 2]]) {
      await main.press(previous, modifiers);
      assert.equal(await main.evaluate(readInput), latest);
      await main.press(next, modifiers);
      assert.equal(await main.evaluate(readInput), 'draft');
    }
    await main.press('PageUp');
    assert.equal(await main.evaluate(readInput), await main.evaluate(() => win_main.command_history.history.at(-1)));
    await main.press('PageDown');
    assert.equal(await main.evaluate(readInput), latest);
    await main.press('Escape');
    assert.equal(await main.evaluate(readInput), '');
    await setInput('var gui_history_old');
    await main.press('F8');
    assert.equal((await main.evaluate(readInput)).startsWith('var gui_history_old = 1;'), true);

    await main.press('F7');
    await main.waitFocused(dialog);
    await main.click(dialog + ' li:first-child');
    for(const key of ['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp']) await main.press(key);
    await main.press('Enter');
    await main.waitVisible(dialog, false);
    await waitValue('3');

    for(const close of ['button', 'Escape']) {
      await main.press('F7');
      await main.waitFocused(dialog);
      if(close === 'button') await main.click(dialog + ' .history-close');
      else await main.press('Escape');
      await main.waitVisible(dialog, false);
    }
  } finally {
    if(await main.evaluate(dialog => $(dialog).is(':visible'), dialog)) await main.click(dialog + ' .history-close');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_history_old; delete globalThis.gui_history_new;',
      'gui-history-cleaned');
    await main.click('#command-history-options .clear');
  }
  assert.deepEqual(await main.evaluate(() => ({
    visible: document.querySelector('#command-history').childElementCount,
    commands: win_main.command_history.history.length,
    saved: win_main.platform.store.get('full_history')
  })), { visible: 0, commands: 0, saved: [] });
}, { tags: ['gui', 'integration'], timeout_ms: 45000 });

tests.add('GUI Command Window finds real output by text, case and regular expression', async function(assert) {
  const { main } = gui_test_app;
  const search = '.jslab-console-tools';
  const input = search + ' input';
  const filter = '#command-window-options .console-filter';
  const result = () => main.evaluate(() => {
    const panel = document.querySelector('.jslab-console-tools');
    return ['current-match', 'total-matchs'].map(name =>
      Number(panel.querySelector('.CodeMirror-search-' + name).textContent));
  });
  const shown = () => main.evaluate(() => [...document.querySelectorAll('#command-window-messages .data-in')]
    .filter(row => row.textContent.includes('consoleSearchProbe') && row.style.display !== 'none').length);

  await PRDC_JSLAB_GUI_TESTER.runCommand(main,
    "disp('consoleSearch' + 'Probe one'); disp('consoleSearch' + 'Probe two');", 'gui-search-output-ready');
  try {
    await main.waitVisible(search, false);
    await main.click(filter);
    await main.waitFocused(input);
    const shortcuts = await main.evaluate(() => {
      const keys = ['Ctrl + F', 'Ctrl + L / Ctrl + K', 'Ctrl + Shift + L'];
      return Array.from(document.querySelectorAll('#help-container tr'))
        .filter(row => keys.includes(row.cells[0]?.textContent.trim()))
        .map(row => (row.cells[1].querySelector('lang.' + language.lang) || row.cells[1]).textContent.trim());
    });
    assert.deepEqual(shortcuts, ['Search console', 'Clear console output', 'Open log save dialog']);
    assert.equal(await main.evaluate(input => document.querySelector(input).placeholder, input),
      await main.evaluate(() => language.currentString(336)));
    assert.equal(await main.evaluate(search => document.querySelectorAll(search + ' select,' + search + ' button').length, search), 0);
    await main.fill(input, 'missingConsoleSearchProbe');
    assert.deepEqual(await result(), [0, 0]);
    assert.equal(await shown(), 0);
    await main.fill(input, 'consoleSearchProbe');
    assert.deepEqual(await result(), [1, 2]);
    assert.equal(await shown(), 2);
    await main.click(search + ' .CodeMirror-search-find-next-btn');
    assert.deepEqual(await result(), [2, 2]);
    await main.click(search + ' .CodeMirror-search-find-prev-btn');
    assert.deepEqual(await result(), [1, 2]);
    await main.fill(input, 'CONSOLESEARCHPROBE');
    await main.click(search + ' .CodeMirror-search-case-btn');
    assert.deepEqual(await result(), [0, 0]);
    await main.click(search + ' .CodeMirror-search-case-btn');
    await main.fill(input, 'consoleSearchPro[b]e');
    await main.click(search + ' .CodeMirror-search-regex-btn');
    assert.deepEqual(await result(), [1, 2]);
    await main.click(search + ' .CodeMirror-search-regex-btn');
    await main.fill(input, '');
    await main.click(search + ' .CodeMirror-search-close-btn');
    await main.waitVisible(search, false);
    await main.press('f', 2);
    await main.waitFocused(input);
    await main.press('Escape');
    await main.waitVisible(search, false);
    await main.click(filter);
    await main.click('#right-panel .panel-title');
    await main.waitVisible(search, false);
  } finally {
    if(await main.evaluate(search => !document.querySelector(search).hidden, search)) {
      for(const option of ['case', 'regex']) {
        const button = search + ' .CodeMirror-search-' + option + '-btn';
        if(await main.evaluate(button => document.querySelector(button).classList.contains('active'), button)) {
          await main.click(button);
        }
      }
      await main.fill(input, '');
      await main.click(search + ' .CodeMirror-search-close-btn');
    }
  }
}, { tags: ['gui', 'integration', 'console-rendering'], timeout_ms: 30000 });

tests.add('GUI Command Window clears a preview and discards an in-flight sandbox reply', async function(assert) {
  const { main } = gui_test_app;
  const preview = '.jslab-console-eager-preview';
  const waitPreview = value => main.waitFor((preview, value) =>
    document.querySelector(preview).textContent.trim() === value, 'Command Window preview ' + value, 5000, preview, value);
  await main.evaluate(() => win_main.command_window.code_input.focus());
  await main.press('Escape');
  try {
    await main.type('20 + 22');
    await waitPreview('42');
    await main.press('Escape');
    await waitPreview('');

    const race = await main.evaluate(async () => {
      const command = win_main.command_window;
      // Start the real transport request and clear the input in the same renderer task.
      command.code_input.setValue('6 * 7');
      const reply = command._updateConsolePreview(command.console_preview_request_id);
      const pending = command._console_preview_running;
      command.code_input.setValue('');
      const cleared = command.console_preview.childElementCount === 0;
      await reply;
      return { pending, cleared, rendered: command.console_preview.childElementCount };
    });
    assert.deepEqual(race, { pending: true, cleared: true, rendered: 0 });
    await main.type('30 + 29');
    await waitPreview('59');
  } finally {
    await main.press('Escape');
    await waitPreview('');
  }
}, { tags: ['gui', 'integration', 'console-rendering'], timeout_ms: 30000 });

webTest(tests, 'web file/workspace/import menus close on Escape, outside click and scrolling', async function() {
  var t = GUI;
  t.app.code_input.setValue('unfinished draft');
  for(var event of ['escape', 'scroll', 'outside']) {
    t.app._openWorkspaceContextMenu('gui_history_new', 10, 10);
    if(event === 'escape') {
      t.key(document, 'Escape');
    } else if(event === 'scroll') {
      t.q('#workspace').dispatchEvent(new Event('scroll'));
    } else {
      document.body.click();
    }
    t.eq(t.visible('#workspace-context-menu'), false);
    t.app._openFileBrowserContextMenu('/workspace/untested-file.txt', 'file', 10, 10);
    if(event === 'escape') {
      t.key(document, 'Escape');
    } else if(event === 'scroll') {
      t.q('#file-browser').dispatchEvent(new Event('scroll'));
    } else {
      document.body.click();
    }
    t.eq(t.visible('#file-browser-context-menu'), false);
    t.click('#file-browser-import-button');
    if(event === 'escape') {
      t.key(document, 'Escape');
    } else if(event === 'scroll') {
      t.q('#file-browser').dispatchEvent(new Event('scroll'));
    } else {
      document.body.click();
    }
    t.eq(t.visible('#file-browser-import-menu'), false);
  }
  t.eq(t.app.code_input.getValue(), 'unfinished draft');
});

webTest(tests, 'web import-menu file and folder actions activate the corresponding inputs', async function() {
  var t = GUI, counts = { file: 0, folder: 0 };
  var open = t.app.runtime_info.supports_open_picker, directory = t.app.runtime_info.supports_directory_picker;
  t.app.runtime_info.supports_open_picker = false;
  t.app.runtime_info.supports_directory_picker = false;
  var file = event => {
      event.preventDefault();
      counts.file++;
    }, folder = event => {
      event.preventDefault();
      counts.folder++;
    };
  t.app.file_picker.addEventListener('click', file);
  t.app.folder_picker.addEventListener('click', folder);
  try {
    t.click('#file-browser-import-files-action');
    t.click('#file-browser-import-folder-action');
    t.eq(counts.file, 1);
    t.eq(counts.folder, 1);
  } finally {
    t.app.file_picker.removeEventListener('click', file);
    t.app.folder_picker.removeEventListener('click', folder);
    t.app.runtime_info.supports_open_picker = open;
    t.app.runtime_info.supports_directory_picker = directory;
  }
});

webTest(tests, 'web URL import handles cancellation and imports a real HTTP resource', async function() {
  var t = GUI;
  t.click('#file-browser-import-url-button');
  t.click('#inspector-input-close');
  t.click('#file-browser-import-url-button');
  t.input('#inspector-input-field-1', location.origin + '/js/windows/mathjax-config.js');
  t.click('#inspector-input-submit');
  await t.wait(() => t.app.fs.existsFileSync('/workspace/mathjax-config.js'), 'HTTP import');
  t.ok(t.app.fs.readTextFileSync('/workspace/mathjax-config.js').includes('MathJax'));
});

webTest(tests, 'web log save handles native picker success and cancellation', async function() {
  var t = GUI, original = window.showSaveFilePicker, saved = '';
  try {
    window.showSaveFilePicker = async () => ({ name: 'test.log', async createWritable() {
      return { async write(blob) {
        saved = typeof blob === 'string' ? blob : await blob.text();
      }, async close() {} };
    } });
    t.app.handleSandboxRuntimeLog('GUI log exported', 'info');
    t.click('#command-window-save-log');
    await t.wait(() => saved.includes('GUI log exported'));
    saved = '';
    window.showSaveFilePicker = async () => {
      throw new DOMException('Canceled', 'AbortError');
    };
    t.click('#command-window-save-log');
    await new Promise(resolve => setTimeout(resolve, 30));
    t.eq(saved, '');
  } finally {
    window.showSaveFilePicker = original;
  }
});

webTest(tests, 'web inspector delegated table and editable-cell actions use their inputs', async function() {
  var t = GUI;
  // Cancel paths exercise all generated prompts without mutating arbitrary user values.
  var state = { variable: 'gui_history_new', view: 'table' };
  for(var action of ['filter', 'table-filter-expr', 'table-addvar', 'table-renamevar', 'table-removevar']) {
    var button = document.createElement('button');
    button.className = 'jslab-inspector-action';
    button.dataset.variable = state.variable;
    button.dataset.action = action;
    t.q('#command-window-messages').appendChild(button);
    button.click();
    t.eq(t.visible('#inspector-input-container'), true);
    t.click('#inspector-input-cancel');
    button.remove();
  }
  var cell = document.createElement('span');
  cell.className = 'jslab-inspector-cell-editable';
  cell.dataset.variable = 'gui_history_new';
  cell.dataset.path = '[]';
  t.q('#command-window-messages').appendChild(cell);
  cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  t.eq(t.visible('#inspector-input-container'), true);
  t.click('#inspector-input-cancel');
  cell.remove();
});

exports.MODULE_TESTS = tests;
