/**
 * @file Search across tabs and CodeMirror find and replace controls
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const term = 'jslabsearchalpha';
const upper = term.toUpperCase();
const originals = [upper + ' ' + term + '\nsecond ' + term, term + ' elsewhere'];
const panel = '#editor-search-all-panel';
const controls = part => '#editor-search-all-' + part;
const options = { tags: ['gui', 'editor-search'], timeout_ms: 40000 };

/** Opens the requested search mode from the Editor menu. */
async function openSearch(editor, mode) {
  await editor.click('#editor-more-icon');
  await editor.click(mode === 'all' ? '#search-all-menu' : '#search-dialog-menu');
  if(mode === 'document') {
    await editor.waitFor(() => {
      const dialog = $('.CodeMirror-search-dialog:visible');
      return dialog.length === 1 && !dialog.is(':animated');
    }, 'the document search panel has finished opening');
  }
}

/** Supplies two real documents and preserves the panel's previous search options. */
async function withSearchTabs(scenario, action) {
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-search-' + scenario + '-first', originals[0], async (_editor, first) => {
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-search-' + scenario + '-second', originals[1], async (editor, second) => {
      await openSearch(editor, 'all');
      const buttons = ['case-btn', 'regex-btn'].map(controls);
      const active = selector => editor.evaluate(selector => document.querySelector(selector).classList.contains('active'), selector);
      const previous = [];
      for(const button of buttons) previous.push(await active(button));
      try {
        for(const [index, button] of buttons.entries()) {
          if(previous[index]) await editor.click(button);
        }
        await action(editor, [first, second]);
      } finally {
        for(const [index, button] of buttons.entries()) {
          if(await active(button) !== previous[index]) await editor.click(button);
        }
        await editor.click(controls('close'));
        await editor.waitVisible(panel, false);
      }
    });
  });
}

tests.add('Search across open tabs groups matches, applies options and navigates results', async function(assert) {
  await withSearchTabs('matches', async (editor, files) => {
    const summary = async () => editor.evaluate(() => document.getElementById('editor-search-all-summary').textContent);
    await editor.fill(controls('input'), term);
    await editor.click(controls('run'));
    assert.equal(await summary(), '4 / 2');
    assert.equal(await editor.evaluate(() => document.querySelectorAll('.editor-search-all-item').length), 3);
    await editor.click(controls('case-btn'));
    assert.equal(await summary(), '3 / 2');
    await editor.fill(controls('input'), upper);
    await editor.press('Enter');
    assert.equal(await summary(), '1 / 1');
    await editor.click(controls('case-btn'));
    await editor.fill(controls('input'), 'jslabsearchalph[a]');
    await editor.click(controls('regex-btn'));
    assert.equal(await summary(), '4 / 2');
    await editor.fill(controls('input'), '[');
    await editor.click(controls('run'));
    assert.ok(/regular expression/i.test(await summary()));
    assert.equal(await editor.evaluate(() => document.querySelectorAll('.editor-search-all-item').length), 0);
    await editor.fill(controls('input'), term);
    await editor.press('Enter');
    const snapshot = () => editor.evaluate(() => {
      const manager = win_editor.script_manager;
      const [script] = manager.getScriptByTab(manager.active_tab);
      return { path: script.path, line: script.code_editor.getCursor().line };
    });
    const [first, second] = await editor.evaluate(([first, second]) => [
      '.editor-search-all-item[data-script-path=' + CSS.escape(first) + '][data-line="2"]',
      '.editor-search-all-item[data-script-path=' + CSS.escape(second) + ']'
    ], files);
    await editor.click(first);
    await editor.waitVisible(first + '.active');
    assert.deepEqual(await snapshot(), { path: files[0], line: 1 });
    await editor.evaluate(selector => document.querySelector(selector).focus(), second);
    await editor.press('Enter');
    await editor.waitVisible(second + '.active');
    assert.deepEqual(await snapshot(), { path: files[1], line: 0 });
  });
}, options);

tests.add('Replace in open tabs updates one match or every match through buttons and shortcuts', async function(assert) {
  await withSearchTabs('replace', async (editor, files) => {
    for(const keyboard of [false, true]) {
      for(const all of [false, true]) {
        const untouchedDirty = await editor.evaluate((files, values) => {
          for(const [index, filename] of files.entries()) {
            win_editor.script_manager.getScriptByPath(filename)[0].code_editor.setValue(values[index]);
          }
          return win_editor.script_manager.getScriptByPath(files[1])[0].tab.classList.contains('changed');
        }, files, originals);
        await editor.fill(controls('input'), term);
        await editor.fill(controls('replace-input'), 'changed');
        if(keyboard) await editor.press('Enter', all ? 8 : 0);
        else await editor.click(controls(all ? 'replace-all-btn' : 'replace-btn'));
        const state = await editor.evaluate(files => files.map(filename => {
          const [script] = win_editor.script_manager.getScriptByPath(filename);
          return { text: script.code_editor.getValue(), dirty: script.tab.classList.contains('changed') };
        }), files);
        assert.deepEqual(state, all ? [
          { text: 'changed changed\nsecond changed', dirty: true },
          { text: 'changed elsewhere', dirty: true }
        ] : [
          { text: 'changed ' + term + '\nsecond ' + term, dirty: true },
          { text: originals[1], dirty: untouchedDirty }
        ]);
      }
    }
  });
}, options);

tests.add('Search panel uses selected text and supports all dismissal controls', async function(assert) {
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-search-selection', 'selection', async (editor, filename) => {
    try {
      for(const control of ['close', 'input', 'replace-input', 'close-key']) {
        await editor.evaluate(filename => {
          const cm = win_editor.script_manager.getScriptByPath(filename)[0].code_editor;
          cm.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 9 });
          cm.focus();
        }, filename);
        await editor.press('f', 10);
        await editor.waitFocused(controls('input'));
        assert.equal(await editor.evaluate(() => document.getElementById('editor-search-all-input').value), 'selection');
        if(control === 'close') {
          await editor.click(controls('close'));
        } else if(control === 'close-key') {
          await editor.evaluate(() => document.getElementById('editor-search-all-close').focus());
          await editor.press('Enter');
        } else {
          await editor.fill(controls(control), 'selection');
          await editor.press('Escape');
        }
        await editor.waitVisible(panel, false);
      }
    } finally {
      if(await editor.evaluate(panel => !!document.querySelector(panel).getClientRects().length, panel)) {
        await editor.click(controls('close'));
      }
    }
  });
}, options);

tests.add('Document search wraps matches, replaces text and restores Editor focus', async function(assert) {
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-document-find', 'one two one', async (editor, filename) => {
    const dialog = '.CodeMirror:not([style*="display: none"]) .CodeMirror-search-';
    const state = () => editor.evaluate(filename => {
      const cm = win_editor.script_manager.getScriptByPath(filename)[0].code_editor;
      return { selection: cm.getSelection(), start: cm.getCursor('from').ch, text: cm.getValue(), focus: cm.hasFocus() };
    }, filename);
    await openSearch(editor, 'document');
    try {
      await editor.fill(dialog + 'find', 'one');
      for(const [direction, start] of [['next', 0], ['next', 8], ['next', 0], ['prev', 8], ['prev', 0]]) {
        await editor.click(dialog + 'find-' + direction + '-btn');
        const result = await state();
        assert.equal(result.selection, 'one', direction);
        assert.equal(result.start, start, direction);
      }
      const total = async () => editor.evaluate(selector => document.querySelector(selector).textContent.trim(), dialog + 'total-matchs');
      const findValue = () => editor.evaluate(selector => document.querySelector(selector).value, dialog + 'find');
      await editor.click(dialog + 'case-btn');
      await editor.waitVisible(dialog + 'case-btn.active');
      await editor.fill(dialog + 'find', 'ONE');
      assert.equal(await findValue(), 'ONE');
      await editor.press('End');
      await editor.press('Enter');
      assert.equal(await total(), '0');
      await editor.click(dialog + 'regex-btn');
      await editor.fill(dialog + 'find', '/on[e]/');
      await editor.press('Enter');
      assert.equal(await total(), '2');
      await editor.click(dialog + 'regex-btn');
      await editor.fill(dialog + 'find', 'one');
      await editor.press('Enter');
      await editor.fill(dialog + 'find', 'unsaved search');
      await editor.press('End');
      assert.equal(await total(), '0');
      await editor.press('ArrowUp', 1);
      assert.equal(await findValue(), 'one');
      assert.equal((await state()).selection, 'one');
      await editor.press('ArrowDown', 1);
      assert.equal(await findValue(), 'unsaved search');
      await editor.press('ArrowUp', 1);
      await editor.evaluate(filename => {
        const cm = win_editor.script_manager.getScriptByPath(filename)[0].code_editor;
        cm.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 3 });
      }, filename);
      await editor.fill(dialog + 'replace', 'new');
      await editor.press('Enter');
      assert.equal((await state()).text, 'one two new');
      await editor.click(dialog + 'replace-all-btn');
      assert.equal((await state()).text, 'new two new');
      await editor.fill(dialog + 'find', 'new');
      await editor.fill(dialog + 'replace', 'button');
      await editor.click(dialog + 'replace-btn');
      assert.deepEqual((await state()).text.split(' ').sort(), ['button', 'new', 'two']);
      await editor.click(dialog + 'close-btn');
      await editor.waitVisible(dialog + 'dialog', false);
      assert.equal((await state()).focus, true);
      await openSearch(editor, 'document');
      await editor.waitFocused(dialog + 'find');
      await editor.press('Escape');
      await editor.waitVisible(dialog + 'dialog', false);
      assert.equal((await state()).focus, true);
    } finally {
      if(await editor.evaluate(selector => !!document.querySelector(selector)?.getClientRects().length, dialog + 'dialog')) {
        await editor.click(dialog + 'close-btn');
      }
    }
  });
}, { ...options, tags: [...options.tags, 'editor-input-migration'] });
