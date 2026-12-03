/**
 * @file Editor toolbar, context menu, clipboard, shortcuts and file dialogs
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */


/**
 * Class for gui editor controls test fixtures.
 */
class PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER {

  /**
   * Returns the active script.
   * @param {*} c C.
   * @returns {*}
   */
  static active(c) {
    return c.script_manager.getScriptByTab(c.script_manager.active_tab)[0];
  }
}

const path = require('path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { guiTest, sent, shortcut } = require('../../dev/component-test-utils');
const { root } = require('../../dev/gui-test-fixture');
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.__JSLAB_GUI_COMPONENT__) {
  exports.MODULE_TESTS = tests;
  return;
}


for(const selector of ['#new-tab', '#new-script']) {
  guiTest(tests, 'editor', selector + ' creates an active editor tab', [selector], async function(assert, f, c) {
    var previous = PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c);
    previous.code_editor.setValue('previous tab');
    f.click(selector);
    await f.tick();
    assert.equal(c.script_manager.scripts.length, 2);
    assert.ok(PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c) !== previous);
    assert.equal(previous.code, 'previous tab');
    assert.equal(PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).code_editor.getValue(), '');
  });
}
for(const selector of ['#save-menu', '#save-as-menu']) {
  guiTest(tests, 'editor', selector + ' writes the active document and clears dirty state', [selector], async function(assert, f, c) {
    var file = path.join(root, 'gui-fixture-save.jsl');
    var script = PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c);
    script.code_editor.setValue('saved content');
    f.setSyncResult('showSaveDialogSync', file);
    f.click(selector);
    await f.tick();
    assert.equal(f.files.get(file), 'saved content');
    assert.equal(script.path, file);
    assert.equal(script.tab.classList.contains('changed'), false);
  });
}
guiTest(tests, 'editor', 'canceling Save As preserves the unsaved document', ['#save-as-menu'], async function(assert, f, c) {
  PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).code_editor.setValue('keep changes');
  f.click('#save-as-menu');
  await f.tick();
  assert.equal(PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).path, undefined);
  assert.equal(PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).code_editor.getValue(), 'keep changes');
  assert.equal(f.files.size, 0);
});

guiTest(tests, 'editor', 'Save As keeps edits made during the write marked as unsaved', [], async function(assert, f, c) {
  const script = PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c);
  const destination = path.join(root, 'gui-delayed-save.jsl');
  let select, finish, sent;
  c.platform.chooseSaveTarget = () => new Promise(resolve => { select = resolve; });
  c.platform.writeSaveTarget = (_target, code) => {
    sent = code;
    return new Promise(resolve => { finish = resolve; });
  };
  script.code_editor.setValue('before picker');
  const saved = script.saveAs();
  script.code_editor.setValue('during picker');
  select({ path: destination });
  await f.tick();
  assert.equal(sent, 'during picker');
  script.code_editor.setValue('during write');
  finish();
  assert.equal(await saved, true);
  assert.equal(script.path, destination);
  assert.equal(script.saved_code, 'during picker');
  assert.equal(script.code_editor.getValue(), 'during write');
  assert.equal(script.tab.classList.contains('changed'), true);
});

guiTest(tests, 'editor', 'a closed editor tab discards a late Save As selection', [], async function(assert, f, c) {
  const script = PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c);
  let select, writes = 0;
  c.platform.chooseSaveTarget = () => new Promise(resolve => { select = resolve; });
  c.platform.writeSaveTarget = () => { writes++; };
  const saved = script.saveAs();
  c.script_manager.removeScriptByTab(script.tab);
  assert.equal(script.tab.isConnected, false);
  select({ path: path.join(root, 'gui-closed-save.jsl') });
  assert.equal(await saved, false);
  assert.equal(writes, 0);
});

guiTest(tests, 'editor', 'open menu loads a file and reopening activates the existing tab', ['#open-menu'], async function(assert, f, c) {
  var file = path.join(root, 'gui-open.jsl');
  f.files.set(file, 'opened content');
  f.setDialogResult({ canceled: false, filePaths: [file] });
  f.click('#open-menu');
  await f.tick();
  await f.tick();
  assert.equal(PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).code_editor.getValue(), 'opened content');
  assert.equal(c.script_manager.scripts.length, 2);
  f.click('#open-menu');
  await f.tick();
  await f.tick();
  assert.equal(c.script_manager.scripts.length, 2);
  assert.equal(PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).path, file);
});
guiTest(tests, 'editor', 'canceling Open leaves tabs unchanged', ['#open-menu'], async function(assert, f, c) {
  f.click('#open-menu');
  await f.tick();
  await f.tick();
  assert.equal(c.script_manager.scripts.length, 1);
});

guiTest(tests, 'editor', 'editor shutdown ignores pending Open selections and failures', ['#open-menu'], async function(assert, f, c) {
  const file = path.join(root, 'gui-late-open.jsl');
  const pending = [], errors = [];
  f.files.set(file, 'opened too late');
  c.platform.host.invoke = () => new Promise((resolve, reject) => pending.push({ resolve, reject }));
  c.editor.errorInternal = error => errors.push(error);
  f.click('#open-menu');
  f.click('#open-menu');
  assert.equal(pending.length, 2);
  const manager = c.script_manager;
  manager.closeAllScripts();
  sent(assert, f, 'MainProcess', 'close-editor');
  pending[0].resolve({ canceled: false, filePaths: [file] });
  pending[1].reject(Error('Late open picker failure'));
  await f.tick();
  manager.openScript([file, 1]);
  manager.createScript();
  assert.equal(manager.scripts.length, 0);
  assert.deepEqual(errors, []);
  f.click('#open-menu');
  assert.equal(pending.length, 2);
});

guiTest(tests, 'editor', 'run toolbar saves the script and requests execution', ['#run-menu'], async function(assert, f, c) {
  var file = path.join(root, 'gui-run.jsl');
  PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).code_editor.setValue('run this');
  f.setSyncResult('showSaveDialogSync', file);
  f.click('#run-menu');
  await f.tick();
  assert.equal(f.files.get(file), 'run this');
  assert.equal(sent(assert, f, 'MainWindow', 'run')[0], file);
});

for(const [selector, command] of [
  ['#editor-context-run-line', 'line'], ['#editor-context-run-section', 'section']
]) {
  guiTest(tests, 'editor', selector + ' requests the selected code', [selector], async function(assert, f, c) {
    PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).code_editor.setValue('/// first\nfirst();\n/// second\nsecond();');
    PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).code_editor.setCursor(3, 0);
    f.setSyncResult('showSaveDialogSync', path.join(root, 'gui-selection.jsl'));
    c.editor.openContextMenu(20, 20);
    f.click(selector);
    await f.tick();
    var payload = sent(assert, f, 'MainWindow', 'run');
    assert.equal(payload[0], path.join(root, 'gui-selection.jsl'));
    if(command === 'line') {
      assert.equal(payload[1], 4);
    } else {
      assert.deepEqual(Array.from(payload[1]), [4, 4]);
    }
    assert.equal(f.visible('#editor-context-menu'), false);
  });
}
guiTest(tests, 'editor', 'context comment button toggles comments in the active script', ['#editor-context-toggle-comment'], async function(assert, f, c) {
  var cm = PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).code_editor;
  cm.setValue('value = 1;');
  f.click('#editor-context-toggle-comment');
  await f.tick();
  assert.ok(cm.getValue().includes('//'));
  f.click('#editor-context-toggle-comment');
  await f.tick();
  assert.equal(cm.getValue(), 'value = 1;');
});

for(const action of ['cut', 'copy', 'paste', 'select-all', 'undo', 'redo']) {
  guiTest(tests, 'editor', 'context ' + action + ' updates the real CodeMirror document', ['#editor-context-' + action], async function(assert, f, c) {
    var cm = PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).code_editor;
    cm.setValue('alpha beta');
    cm.clearHistory();
    cm.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 5 });
    f.setClipboard('PASTED');
    if(action === 'undo' || action === 'redo') {
      cm.replaceSelection('changed', 'end', '+input');
      if(action === 'redo') {
        cm.undo();
      }
    }
    f.click('#editor-context-' + action);
    await f.tick();
    if(action === 'cut') {
      assert.equal(cm.getValue(), ' beta');
      assert.equal(f.getClipboard(), 'alpha');
    }
    if(action === 'copy') {
      assert.equal(cm.getValue(), 'alpha beta');
      assert.equal(f.getClipboard(), 'alpha');
    }
    if(action === 'paste') {
      assert.equal(cm.getValue(), 'PASTED beta');
    }
    if(action === 'select-all') {
      assert.equal(cm.getSelection(), 'alpha beta');
    }
    if(action === 'undo') {
      assert.equal(cm.getValue(), 'alpha beta');
    }
    if(action === 'redo') {
      assert.equal(cm.getValue(), 'changed beta');
    }
  });
}

for(const [selector, action] of [['#win-close', 'close-editor'], ['#win-minimize', 'minimize-win']]) {
  guiTest(tests, 'editor', selector + ' requests ' + action, [selector], async function(assert, f) {
    f.click(selector);
    await f.tick();
    sent(assert, f, 'MainProcess', action);
  });
}
guiTest(tests, 'editor', 'editor restore button toggles maximize and restore', ['#win-restore'], async function(assert, f) {
  f.click('#win-restore');
  await f.tick();
  sent(assert, f, 'MainProcess', 'maximize-win');
  f.click('#win-restore');
  await f.tick();
  sent(assert, f, 'MainProcess', 'restore-win');
});

guiTest(tests, 'editor', 'more menu opens and closes on an outside click', ['#editor-more-icon'], async function(assert, f) {
  f.click('#editor-more-icon');
  await f.tick();
  await f.tick();
  assert.equal(f.visible('#editor-more-popup'), true);
  f.document.body.click();
  await f.tick();
  assert.equal(f.visible('#editor-more-popup'), false);
});
guiTest(tests, 'editor', 'symbol keyboard inserts every rendered key at the active cursor', ['#symbol-input-menu', '.editor-symbol-key'], async function(assert, f, c) {
  f.click('#symbol-input-menu');
  await f.tick();
  await f.tick();
  assert.equal(f.visible('#editor-symbol-popup'), true);
  var cm = PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).code_editor;
  var expected = '';
  for(const key of f.document.querySelectorAll('.editor-symbol-key')) {
    f.mouse(key, 'mousedown', 0, 0);
    key.click();
    expected += key.getAttribute('data-symbol');
    assert.equal(cm.getValue(), expected);
  }
});

for(const [selector, action] of [['#compile-dialog-menu', 'compile'], ['#upload-dialog-menu', 'upload']]) {
  guiTest(tests, 'editor', action + ' menu dispatches the Arduino action', [selector], async function(assert, f, c) {
    PRDC_JSLAB_EDITOR_TESTS_GUI_EDITOR_CONTROLS_TEST_HELPER.active(c).path = path.join(root, 'fixture.ino');
    f.click(selector);
    await f.tick();
    var calls = f.calls.filter(call => call[0] === 'MainWindow');
    assert.ok(calls.some(call => JSON.stringify(call).includes(action)), 'Expected Arduino ' + action + ' request');
  });
}

for(const [key, options, action] of [
  ['F11', {}, 'set-fullscreen'], ['F12', {}, 'show-dev-tools'], ['c', { ctrlKey: true }, 'interrupt-execution']
]) {
  guiTest(tests, 'editor', 'editor shortcut ' + key + ' sends ' + action, [], async function(assert, f) {
    shortcut(assert, f, key, options, action);
  });
}
guiTest(tests, 'editor', 'Ctrl+N creates a tab and Ctrl+F4 closes it', [], async function(assert, f, c) {
  f.key(null, 'n', { ctrlKey: true });
  assert.equal(c.script_manager.scripts.length, 2);
  f.key(null, 'F4', { ctrlKey: true });
  assert.equal(c.script_manager.scripts.length, 1);
});
guiTest(tests, 'editor', 'Escape and outside clicks dismiss the context menu', [], async function(assert, f, c) {
  c.editor.openContextMenu(9999, 9999);
  var rect = f.query('#editor-context-menu').getBoundingClientRect();
  assert.ok(rect.right <= f.window.innerWidth);
  assert.ok(rect.bottom <= f.window.innerHeight);
  f.key(null, 'Escape');
  assert.equal(f.visible('#editor-context-menu'), false);
  c.editor.openContextMenu(10, 10);
  f.document.body.click();
  assert.equal(f.visible('#editor-context-menu'), false);
});

guiTest(tests, 'editor', 'Editor prevents browser file navigation during dragover', [], function(assert, f) {
  const event = new f.window.Event('dragover', { bubbles: true, cancelable: true });
  f.document.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
});

exports.MODULE_TESTS = tests;
