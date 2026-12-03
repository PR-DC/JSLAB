/**
 * @file Editor tab selection, dragging, dirty state and close lifecycle
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const path = require('path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { guiTest, sent } = require('../../dev/component-test-utils');
const { root } = require('../../dev/gui-test-fixture');
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.__JSLAB_GUI_COMPONENT__) {
  exports.MODULE_TESTS = tests;
  return;
}

guiTest(tests, 'editor', 'switching tabs preserves each document and shows only the active editor', ['.tab-drag-handle'], async function(assert, f, c) {
  var m = c.script_manager, first = m.scripts[0];
  first.code_editor.setValue('first document');
  f.click('#new-tab');
  await f.tick();
  var second = m.scripts[1];
  second.code_editor.setValue('second document');
  var rect = first.tab.getBoundingClientRect();
  f.pointer(first.tab.querySelector('.tab-drag-handle'), 'pointerdown', rect.left + 10, rect.top + 10);
  f.pointer(f.document, 'pointerup', rect.left + 10, rect.top + 10);
  assert.equal(m.active_tab, first.tab);
  assert.equal(first.code_editor.getValue(), 'first document');
  assert.equal(second.code, 'second document');
  assert.equal(f.window.$(first.code_editor.getWrapperElement()).is(':visible'), true);
  assert.equal(f.window.$(second.code_editor.getWrapperElement()).is(':visible'), false);
});

guiTest(tests, 'editor', 'dragging an editor tab reorders it and preserves its document', ['.tab-drag-handle'], async function(assert, f, c) {
  var m = c.script_manager;
  f.click('#new-tab');
  await f.tick();
  f.click('#new-tab');
  await f.tick();
  var first = m.scripts[0];
  first.code_editor.setValue('dragged document');
  var handle = first.tab.querySelector('.tab-drag-handle'), rect = handle.getBoundingClientRect();
  var x = rect.left + 10, y = rect.top + 10;
  f.pointer(handle, 'pointerdown', x, y);
  f.pointer(f.document, 'pointermove', x + 20, y);
  f.pointer(f.document, 'pointermove', x + 500, y);
  await f.frames();
  f.pointer(f.document, 'pointerup', x + 500, y);
  await f.frames(5);
  assert.equal(m.tabs.tabEls.at(-1), first.tab);
  assert.equal(m.active_tab, first.tab);
  assert.equal(first.code_editor.getValue(), 'dragged document');
  assert.equal(m.tabs.isDragging, false);
  assert.equal(f.query('.tabs').classList.contains('tabs-is-sorting'), false);
});

for(const mode of ['close-button', 'middle-button', 'shortcut']) {
  guiTest(tests, 'editor', 'clean tab closes via ' + mode, ['.tab-close'], async function(assert, f, c) {
    f.click('#new-tab');
    await f.tick();
    var m = c.script_manager, tab = m.active_tab;
    if(mode === 'close-button') {
      tab.querySelector('.tab-close').click();
    } else if(mode === 'middle-button') {
      f.mouse(tab, 'mousedown', 0, 0, { button: 1, buttons: 4 });
    } else {
      f.key(null, 'F4', { ctrlKey: true });
    }
    assert.equal(m.scripts.length, 1);
    assert.equal(tab.isConnected, false);
  });
}

guiTest(tests, 'editor', 'closing the final clean tab creates a usable replacement', ['.tab-close'], async function(assert, f, c) {
  var previous = c.script_manager.active_tab;
  previous.querySelector('.tab-close').click();
  assert.equal(c.script_manager.scripts.length, 1);
  assert.ok(c.script_manager.active_tab !== previous);
  assert.equal(c.script_manager.active_tab.isConnected, true);
});

for(const choice of ['save', 'discard', 'cancel']) {
  guiTest(tests, 'editor', 'dirty tab close dialog ' + choice + ' preserves the expected document state',
    ['#close-dialog-' + choice], async function(assert, f, c) {
      var m = c.script_manager, script = m.scripts[0];
      var file = path.join(root, 'gui-close.jsl');
      script.path = file;
      script.code_editor.setValue('unsaved changes');
      assert.equal(script.tab.classList.contains('changed'), true);
      script.tab.querySelector('.tab-close').click();
      assert.equal(f.visible('#close-dialog-cont'), true);
      sent(assert, f, 'MainProcess', 'focus-win');
      assert.equal(script.tab.isConnected, true);
      f.click('#close-dialog-' + choice);
      await f.tick();
      if(choice === 'cancel') {
        assert.equal(script.tab.isConnected, true);
        assert.equal(script.closing, false);
        assert.equal(script.code_editor.getValue(), 'unsaved changes');
      } else {
        assert.equal(script.tab.isConnected, false);
        assert.equal(f.files.has(file), choice === 'save');
        if(choice === 'save') {
          assert.equal(f.files.get(file), 'unsaved changes');
        }
      }
      assert.equal(f.visible('#close-dialog-cont'), false);
    });
}

guiTest(tests, 'editor', 'Save and Close closes its original tab after another tab is removed', [], async function(assert, f, c) {
  const manager = c.script_manager;
  const first = manager.scripts[0];
  manager.createScript();
  const saving = manager.scripts.at(-1);
  manager.createScript();
  const remaining = manager.scripts.at(-1);
  let finish;
  saving.save = () => new Promise(resolve => { finish = resolve; });
  saving.activate();
  saving.code_editor.setValue('unsaved');
  saving.tab.querySelector('.tab-close').click();
  const closing = manager.closingDialogButton('save');
  manager.removeScriptByTab(first.tab);
  finish(true);
  await closing;
  assert.equal(saving.tab.isConnected, false);
  assert.equal(remaining.tab.isConnected, true);
  assert.equal(manager.scripts.length, 1);
  assert.equal(manager.scripts[0], remaining);
});

guiTest(tests, 'editor', 'Save and Close leaves a tab open when the user edits it during the write', [], async function(assert, f, c) {
  const manager = c.script_manager;
  const script = manager.scripts[0];
  let finish;
  c.platform.chooseSaveTarget = () => ({ path: path.join(root, 'gui-close-during-save.jsl') });
  c.platform.writeSaveTarget = () => new Promise(resolve => { finish = resolve; });
  script.code_editor.setValue('saved version');
  script.tab.querySelector('.tab-close').click();
  const closing = manager.closingDialogButton('save');
  await f.tick();
  script.code_editor.setValue('new edits');
  finish();
  await closing;
  assert.equal(script.tab.isConnected, true);
  assert.equal(script.saved_code, 'saved version');
  assert.equal(script.code_editor.getValue(), 'new edits');
  assert.equal(script.tab.classList.contains('changed'), true);
  assert.equal(f.visible('#close-dialog-cont'), true);
});

guiTest(tests, 'editor', 'close-all persists tabs and closes without creating a replacement', [], async function(assert, f, c) {
  f.click('#new-tab');
  await f.tick();
  f.emit('EditorWindow', 'close-all');
  assert.equal(c.script_manager.scripts.length, 0);
  assert.equal(f.document.querySelectorAll('.tab').length, 0);
  sent(assert, f, 'MainProcess', 'close-editor');
  assert.ok(Array.isArray(f.data.get('last_script_paths')));
});

exports.MODULE_TESTS = tests;
