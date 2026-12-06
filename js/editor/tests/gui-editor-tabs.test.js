/**
 * @file Editor tab selection, dragging, dirty state and close lifecycle
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

/** Finds the rendered tab for a test-owned script. */
function tabSelector(editor, filename) {
  return editor.evaluate(filename => '.tab[title=' + CSS.escape(filename) + ']', filename);
}

/** Reads document and selection state from the live Editor. */
function tabState(editor, filenames) {
  return editor.evaluate(filenames => {
    const manager = win_editor.script_manager;
    return filenames.map(filename => {
      const [script] = manager.getScriptByPath(filename);
      if(!script) return null;
      return {
        code: script.code_editor.getValue(),
        active: manager.active_tab === script.tab,
        visible: !!script.code_editor.getWrapperElement().getClientRects().length,
        changed: script.tab.classList.contains('changed'),
        closing: script.closing
      };
    });
  }, filenames);
}

/** Opens independently editable scripts in the same visible Editor. */
function withTwoTabs(action) {
  return PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-tabs-first', 'first document', (editor, first) =>
    PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-tabs-second', 'second document',
      (_editor, second) => action(editor, first, second)));
}

if(globalThis.gui_test_app) {
  tests.add('switching tabs preserves each document and shows only the active editor', async function(assert) {
    await withTwoTabs(async (editor, first, second) => {
      await editor.click(await tabSelector(editor, first) + ' .tab-drag-handle');
      const [selected, background] = await tabState(editor, [first, second]);
      assert.equal(selected.code, 'first document');
      assert.equal(selected.active && selected.visible, true);
      assert.equal(background.code, 'second document');
      assert.equal(background.active || background.visible, false);
    });
  }, { tags: ['gui', 'editor-tabs'], timeout_ms: 30000 });

  tests.add('dragging an editor tab reorders it and preserves its document', async function(assert) {
    await withTwoTabs(async (editor, first, second) => {
      const source = await tabSelector(editor, first);
      const target = await tabSelector(editor, second);
      const order = () => editor.evaluate((first, second) => {
        const manager = win_editor.script_manager;
        const tabs = manager.tabs.tabEls;
        return tabs.indexOf(manager.getScriptByPath(first)[0]?.tab) <
          tabs.indexOf(manager.getScriptByPath(second)[0]?.tab);
      }, first, second);
      assert.equal(await order(), true);
      await editor.dragAfter(source + ' .tab-drag-handle', target);
      await assert.waitFor(async () => !(await order()), 'the first tab to move after the second');
      assert.equal(await editor.evaluate(() => win_editor.script_manager.tabs.isDragging), false);
      const [moved, stationary] = await tabState(editor, [first, second]);
      assert.equal(moved.active, true);
      assert.equal(moved.code, 'first document');
      assert.equal(stationary.code, 'second document');
    });
  }, { tags: ['gui', 'editor-tabs'], timeout_ms: 30000 });

  tests.add('clean tab closes from its close button, a middle click and Ctrl+F4', async function(assert) {
    await withTwoTabs(async (editor, first, second) => {
      const target = await tabSelector(editor, second);
      for(const mode of ['close-button', 'middle-button', 'shortcut']) {
        if(mode !== 'close-button') await PRDC_JSLAB_GUI_TESTER.openEditorScript(second);
        if(mode === 'close-button') await editor.click(target + ' .tab-close');
        if(mode === 'middle-button') await editor.middleClick(target + ' .tab-drag-handle');
        if(mode === 'shortcut') {
          await editor.click(target + ' .tab-drag-handle');
          await editor.press('F4', 2);
        }
        await editor.waitVisible(target, false);
        const [remaining, closed] = await tabState(editor, [first, second]);
        assert.equal(remaining.active, true);
        assert.equal(remaining.code, 'first document');
        assert.equal(closed, null, mode);
      }
    });
  }, { tags: ['gui', 'editor-tabs'], timeout_ms: 30000 });

  tests.add('Cancel leaves the dirty tab open and Discard closes it without changing the file', async function(assert) {
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-tab-dirty', 'saved text', async (editor, filename) => {
      const target = await tabSelector(editor, filename);
      try {
        await editor.evaluate(filename => {
          const [script] = win_editor.script_manager.getScriptByPath(filename);
          script.code_editor.setValue('unsaved changes');
        }, filename);
        assert.equal((await tabState(editor, [filename]))[0].changed, true);
        await editor.click(target + ' .tab-close');
        await editor.waitVisible('#close-dialog-cont');
        await editor.click('#close-dialog-cancel');
        await editor.waitVisible('#close-dialog-cont', false);
        const [open] = await tabState(editor, [filename]);
        assert.equal(open.closing, false);
        assert.equal(open.code, 'unsaved changes');
        await editor.click(target + ' .tab-close');
        await editor.waitVisible('#close-dialog-cont');
        await editor.click('#close-dialog-discard');
        await editor.waitVisible(target, false);
        await editor.waitVisible('#close-dialog-cont', false);
        assert.equal((await tabState(editor, [filename]))[0], null);
        await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'inspect the actual document on disk after discarding a dirty tab',
          fun: function(assert, filename) {
            assert.equal(readFile(filename, 'utf8'), 'saved text');
          }
        }, assert, filename);
      } finally {
        if(await editor.evaluate(() => !document.getElementById('close-dialog-cont').hidden)) {
          await editor.click('#close-dialog-cancel');
        }
      }
    });
  }, { tags: ['gui', 'editor-tabs'], timeout_ms: 30000 });

  tests.add('Save and Close still saves the original tab after another tab closes', async function(assert) {
    await withTwoTabs(async (editor, first, second) => {
      const other = await tabSelector(editor, first);
      const saving = await tabSelector(editor, second);
      const text = '// save the original document';
      try {
        await editor.click(saving + ' .tab-drag-handle');
        await editor.click('.CodeMirror:not([style*="display: none"]) .CodeMirror-code');
        await editor.press('a', 2);
        await editor.type(text);
        await editor.click(saving + ' .tab-close');
        await editor.waitVisible('#close-dialog-cont');
        await editor.click(other + ' .tab-close');
        await editor.waitVisible(other, false);
        await editor.click(saving + ' .tab-drag-handle');
        await editor.waitVisible('#close-dialog-cont');
        await editor.click('#close-dialog-save');
        await editor.waitVisible(saving, false);
        await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'check both real files after closing their tabs',
          fun: function(assert, first, second, text) {
            assert.equal(readFile(first, 'utf8'), 'first document');
            assert.equal(readFile(second, 'utf8'), text);
          }
        }, assert, first, second, text);
      } finally {
        if(await editor.evaluate(() => !document.getElementById('close-dialog-cont').hidden)) {
          await editor.click('#close-dialog-cancel');
        }
      }
    });
  }, { tags: ['gui', 'editor-tabs', 'editor-tab-migration'], timeout_ms: 30000 });

  tests.add('closing the final clean tab creates a usable replacement', async function(assert) {
    const { main, editor } = gui_test_app;
    await main.click('#editor-menu');
    await editor.waitVisible('.tab[active]');
    const initial = await editor.evaluate(() => {
      const { active_tab, scripts } = win_editor.script_manager;
      return scripts.map(({ tab, path, code_editor, saved_code }) => ({
        path,
        active: tab === active_tab,
        changed: code_editor.getValue() !== saved_code
      }));
    });
    assert.ok(initial.length > 0 && initial.every(tab => !tab.changed));
    let replacement;
    try {
      for(let remaining = initial.length; remaining > 1; remaining--) {
        await editor.click('.tab[active] .tab-close');
        await editor.waitFor(remaining => win_editor.script_manager.scripts.length === remaining,
          'one fewer Editor tab', 5000, remaining - 1);
      }
      await editor.evaluate(() => win_editor.script_manager.active_tab.setAttribute('data-gui-final-tab', ''));
      await editor.click('[data-gui-final-tab] .tab-close');
      await editor.waitVisible('[data-gui-final-tab]', false);
      replacement = await editor.evaluate(() => {
        const { active_tab, scripts } = win_editor.script_manager;
        const [script] = scripts;
        return {
          count: scripts.length,
          selected: active_tab === script.tab && script.tab.isConnected,
          path: script.path,
          blank: script.code_editor.getValue() === ''
        };
      });
      assert.equal(replacement.count, 1);
      assert.equal(replacement.selected && replacement.blank, true);
    } finally {
      const unnamed = initial.filter(tab => tab.path === undefined).length;
      let unnamed_open = await editor.evaluate(() => win_editor.script_manager.scripts.filter(script => script.path === undefined).length);
      while(unnamed_open < unnamed) {
        await editor.click('#new-tab');
        unnamed_open++;
      }
      for(const { path } of initial) {
        if(path !== undefined) await PRDC_JSLAB_GUI_TESTER.openEditorScript(path);
      }
      if(replacement?.path !== undefined) {
        const selector = await tabSelector(editor, replacement.path);
        await editor.click(selector + ' .tab-close');
        await editor.waitVisible(selector, false);
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'deleteFile(' + JSON.stringify(replacement.path) + ');',
          'gui-final-tab-replacement-removed');
      } else if(replacement && !unnamed) {
        await editor.click('.tab[title="undefined"] .tab-close');
      }
      const active = initial.find(tab => tab.active);
      if(active?.path !== undefined) await editor.click(await tabSelector(editor, active.path) + ' .tab-drag-handle');
    }
  }, { tags: ['gui', 'editor-tabs'], timeout_ms: 30000 });

  tests.add('browser Save As keeps later edits in the correct tab while another tab closes', async function(assert, fixtures) {
    const writer = fixtures['editor-save-writer'];
    await withTwoTabs(async (editor, first, second) => {
      const other = await tabSelector(editor, first);
      const exported = await tabSelector(editor, second);
      const visibleEditor = '.CodeMirror:not([style*="display: none"]) .CodeMirror-code';
      const replaceText = async text => {
        await editor.click(visibleEditor);
        await editor.press('a', 2);
        await editor.type(text);
      };
      const snapshot = '// export this version';
      const latest = '// keep this later edit in the Editor';
      await editor.click(exported + ' .tab-drag-handle');
      await replaceText(snapshot);
      await editor.click('#save-as-menu');
      try {
        await writer.waitForWrite();
        await replaceText(latest);
        await editor.click(other + ' .tab-close');
        await editor.waitVisible(other, false);
      } finally {
        await writer.release();
      }
      await writer.waitForContents(snapshot);
      const [closed, changed] = await tabState(editor, [first, second]);
      assert.equal(closed, null);
      assert.equal(changed.code, latest);
      assert.equal(changed.changed, true);
    });
  }, { tags: ['gui', 'editor-tabs', 'editor-tab-migration'], gui_requires: ['browser-editor-save-writer'],
    gui_overrides: ['editor-save-writer'], timeout_ms: 35000 });

  tests.add('Editor shutdown closes all tabs and restores open documents and their original selection', async function(assert, fixtures) {
    const shutdown = fixtures['editor-shutdown'];
    await withTwoTabs(async (editor, first, second) => {
      const selected = await tabSelector(editor, first);
      await editor.click(selected + ' .tab-drag-handle');
      await shutdown.close();
      await shutdown.reload();
      await editor.waitVisible(selected);
      const [active, background] = await tabState(editor, [first, second]);
      assert.equal(active.code, 'first document');
      assert.equal(active.active && active.visible, true);
      assert.equal(background.code, 'second document');
      assert.equal(background.active || background.visible, false);
    });
  }, { tags: ['gui', 'editor-tabs', 'editor-tab-migration'], gui_requires: ['native-editor-shutdown'],
    gui_overrides: ['editor-shutdown'], timeout_ms: 35000 });
}
