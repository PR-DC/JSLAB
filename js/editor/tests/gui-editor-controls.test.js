/**
 * @file Editor toolbar, context menu, clipboard, shortcuts and file dialogs
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const path = require('path');
const fs = require('node:fs/promises');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const fileDialog = { tags: ['gui', 'editor-controls', 'editor-file-dialogs'], gui_overrides: ['file-picker'], timeout_ms: 45000 };
  const windowOptions = { tags: ['gui', 'editor-controls', 'editor-windows'], timeout_ms: 45000 };

  tests.add('Editor window controls resize, minimize and reopen a saved document', async function(assert) {
    const { main } = gui_test_app;
    const native = Boolean(globalThis.gui_desktop);
    const windowSelector = '[data-window-id="jslab-web-editor"]';
    const titleBar = windowSelector + ' .web-window-actions ';
    const source = '// verify that reopening preserves this file';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-window-controls', source, async (editor, filename) => {
      const state = native ? action => PRDC_JSLAB_GUI_TESTER.nativeWindowState(editor, action) : () => main.evaluate(() => {
        const win = jslab_web.window_manager.windows.get(jslab_web.editor_window_id);
        return { visible: !!win && !win.minimized, minimized: !!win?.minimized, maximized: !!win?.maximized, title: win?.title };
      });
      const waitState = (key, expected) => assert.waitFor(async () => (await state())[key] === expected,
        'Editor window ' + key + ' changes to ' + expected);
      const waitMaximized = async expected => {
        await waitState('maximized', expected);
        if(native) {
          await editor.waitFor(expected => win_editor.editor.maximized === expected &&
            document.querySelector('#win-restore img').src.endsWith(expected ? '/win-restore.svg' : '/win-maximize.svg'),
          'the native Editor title bar reflects its resized window', 5000, expected);
        }
      };
      const maximize = () => native ? editor.click('#win-restore') : main.click(titleBar + 'button:nth-child(2)');
      const initial = await state();
      try {
        await waitState('visible', true);
        await maximize();
        await waitMaximized(!initial.maximized);
        await maximize();
        await waitMaximized(initial.maximized);
        if(native) {
          await editor.click('#win-minimize');
          await waitState('minimized', true);
          await state('restore');
        } else {
          await main.click(titleBar + 'button[title-str="603"]');
          await waitState('minimized', true);
          const task = await main.evaluate(title => {
            const items = [...document.querySelectorAll('#taskbar .taskbar-item')];
            return '#taskbar .taskbar-item:nth-child(' + (items.findIndex(button => button.textContent === title) + 1) + ')';
          }, initial.title);
          await main.click(task);
        }
        await waitState('visible', true);
        if(native) await editor.click('#win-close');
        else await main.click(titleBar + '.close');
        await waitState('visible', false);
        if(!native) await main.waitVisible(windowSelector, false);
        await PRDC_JSLAB_GUI_TESTER.openEditorScript(filename);
        await waitState('visible', true);
        const text = await editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue(), filename);
        assert.equal(text, source);
      } finally {
        const current = await state();
        if(native && current.minimized) await state('restore');
        if(!current.visible || current.minimized) await PRDC_JSLAB_GUI_TESTER.openEditorScript(filename);
        if((await state()).maximized !== initial.maximized) await maximize();
      }
    });
  }, windowOptions);

  tests.add('Electron Editor F11 toggles fullscreen and F12 opens Developer Tools', async function(assert) {
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-window-shortcuts', '// inspect the editor window', async editor => {
      const state = action => PRDC_JSLAB_GUI_TESTER.nativeWindowState(editor, action);
      const initial = await state();
      try {
        await editor.click('.CodeMirror:not([style*="display: none"]) .CodeMirror-code');
        await editor.press('F11');
        await assert.waitFor(async () => (await state()).fullscreen, 'Editor enters fullscreen');
        await editor.press('F11');
        await assert.waitFor(async () => !(await state()).fullscreen, 'Editor exits fullscreen');
        await editor.press('F12');
        await assert.waitFor(async () => (await state()).devtools, 'Editor opens its Developer Tools');
      } finally {
        await state('close-devtools');
        if((await state()).fullscreen) await state('leave-fullscreen');
        if((await state()).maximized !== initial.maximized) await state(initial.maximized ? 'maximize' : 'unmaximize');
      }
    });
  }, { ...windowOptions, gui_requires: ['native-main-window-controls'] });

  tests.add('Editor Ctrl+C interrupts a running workspace command with no text selected', async function() {
    const { main } = gui_test_app;
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-interrupt-shortcut', '// keep this buffer open', async editor => {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var gui_editor_interrupt_value = 17;', 'editor-interrupt-value-created');
      try {
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'disp("editor-interrupt-active"); while(true) {}');
        await main.waitFor(() => win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
          .some(row => row.textContent.includes('editor-interrupt-active')), 'the live workspace is running');
        await editor.click('.CodeMirror:not([style*="display: none"]) .CodeMirror-code');
        await editor.press('c', 2);
        await main.waitFor(() => !win_main.evaluating, 'Editor Ctrl+C stops the active workspace');
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(gui_editor_interrupt_value !== 17) throw Error("The interrupted workspace lost its value");', 'editor-interrupt-verified');
      } finally {
        if(await main.evaluate(() => win_main.evaluating)) await main.press('c', 2);
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_editor_interrupt_value;', 'editor-interrupt-value-removed');
      }
    });
  }, windowOptions);

  tests.add('Dropping a file opens its script and keeps the Editor document in place', async function(assert) {
    const { main, scriptPath } = gui_test_app;
    const native = Boolean(globalThis.gui_desktop);
    const source = '// selected by dragging the script';
    const folder = await fs.mkdtemp(path.join(app_path, 'temp', 'gui-editor-drop-'));
    const filename = path.join(folder, 'gui-editor-drop.jsl');
    const expectedPath = native ? filename : scriptPath(path.basename(filename));
    const workspacePath = JSON.stringify(expectedPath);
    try {
      await fs.writeFile(filename, source);
      if(!native) {
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'writeFile(' + workspacePath + ', ' + JSON.stringify(source) + ');',
          'editor-drop-file-in-workspace');
      }
      await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-drop-original', '// previously active', async editor => {
        const tab = await editor.evaluate(filename => '.tab[title=' + CSS.escape(filename) + ']', expectedPath);
        const before = await editor.evaluate(() => location.href);
        try {
          await editor.dropFiles('.CodeMirror:not([style*="display: none"]) .CodeMirror-code', [filename]);
          await editor.waitVisible(tab + '[active]');
          assert.equal(await editor.evaluate(() => location.href), before);
          assert.equal(await editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue(),
            expectedPath), source);
        } finally {
          if(await editor.evaluate(tab => !!document.querySelector(tab), tab)) await editor.click(tab + ' .tab-close');
        }
      });
    } finally {
      try {
        if(!native) {
          await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'if(existFile(' + workspacePath + ')) deleteFile(' + workspacePath + ');',
            'editor-drop-workspace-file-removed');
        }
      } finally {
        await fs.rm(filename, { force: true });
        await fs.rmdir(folder);
      }
    }
  }, { ...windowOptions, tags: [...windowOptions.tags, 'editor-input-migration'] });

  tests.add('Arduino Editor menus report a missing sketch configuration and keep the document open', async function(assert) {
    const { main, scriptPath } = gui_test_app;
    const folder = 'gui-editor-arduino-unconfigured';
    const directory = JSON.stringify(scriptPath(folder));
    const source = 'void setup() {}\nvoid loop() {}';
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'mkdir(' + directory + ');', 'editor-arduino-folder-created');
    try {
      await PRDC_JSLAB_GUI_TESTER.withEditorScript(folder + '/Sketch', source, async (editor, filename) => {
        const reopened = await editor.evaluate(async () => {
          const trigger = document.getElementById('editor-more-icon');
          const popup = document.getElementById('editor-more-popup');
          trigger.click();
          document.body.click();
          trigger.click();
          await new Promise(resolve => requestAnimationFrame(resolve));
          const shown = popup.getClientRects().length > 0;
          document.body.click();
          return shown;
        });
        assert.equal(reopened, true);
        await editor.waitVisible('#editor-more-popup', false);
        for(const [action, operation] of [['compile', 'compileArduino'], ['upload', 'uploadArduino']]) {
          const previous = main.command_window_errors.length;
          await editor.click('#editor-more-icon');
          await editor.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
          await editor.waitVisible('#editor-more-popup');
          await editor.click('#' + action + '-dialog-menu');
          await assert.waitFor(() => main.command_window_errors.slice(previous).some(error => error.includes('@' + operation + ':')),
            'the Command Window reports missing configuration for ' + operation);
          await main.waitFor(() => !win_main.evaluating, 'the Arduino command finishes');
        }
        const active = await editor.evaluate(filename => {
          const manager = win_editor.script_manager;
          const [script] = manager.getScriptByPath(filename);
          return { current: manager.active_tab === script.tab, text: script.code_editor.getValue() };
        }, filename);
        assert.deepEqual(active, { current: true, text: source });
      }, '.ino');
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'if(existDirectory(' + directory + ')) deleteDir(' + directory + ');',
        'editor-arduino-folder-removed');
    }
  }, { tags: ['gui', 'editor-controls', 'arduino', 'editor-arduino-menu'], timeout_ms: 35000, expected_command_errors: [
    /^Error: @compileArduino: (?:<lang class="en">)?Configuration file for arduino-cli not found\.(?:<\/lang>[^\n]*)?\n  at eval \(jslcmdwindow:1:1\)/,
    /^Error: @uploadArduino: (?:<lang class="en">)?Configuration file for arduino-cli not found\.(?:<\/lang>[^\n]*)?\n  at eval \(jslcmdwindow:1:1\)/
  ] });

  tests.add('Editor New controls create a blank tab and leave the previous document intact', async function(assert) {
    const { main } = gui_test_app;
    const original = '// keep this document';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-new-tab-controls', original, async (editor, filename) => {
      const count = await editor.evaluate(() => win_editor.script_manager.scripts.length);
      const created = [];
      try {
        for(const create of [
          () => editor.click('#new-tab'),
          async () => {
            await editor.click('#new-script');
            await editor.click('#new-regular-script');
          },
          () => editor.press('n', 2),
          () => editor.doubleClick('.tabs', { background: true })
        ]) {
          await create();
          await editor.waitFor(count => win_editor.script_manager.scripts.length === count + 1, 'one new Editor tab', 5000, count);
          const current = await editor.evaluate(filename => {
            const manager = win_editor.script_manager;
            const [active] = manager.getScriptByTab(manager.active_tab);
            const [previous] = manager.getScriptByPath(filename);
            return { path: active.path, activeIsNew: active !== previous, text: active.code_editor.getValue(),
              previous: previous.code_editor.getValue(), tabCount: manager.tabs.tabEls.length };
          }, filename);
          if(current.path && current.activeIsNew) created.push(current.path);
          assert.equal(current.activeIsNew, true);
          assert.equal(current.text, '');
          assert.equal(current.previous, original);
          assert.equal(current.tabCount, count + 1);
          await editor.press('F4', 2);
          await editor.waitFor(count => win_editor.script_manager.scripts.length === count, 'Ctrl+F4 closes the blank tab', 5000, count);
        }
      } finally {
        if(created.length) {
          await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'for(const file of ' + JSON.stringify(created) +
            ') if(existFile(file)) deleteFile(file);', 'editor-new-tab-files-removed');
        }
      }
    });
  }, { tags: ['gui', 'editor-controls', 'editor-control-migration', 'main-handler-errors'], timeout_ms: 30000 });

  tests.add('Editor context and More menus dismiss on Escape, outside click and document scrolling', async function(assert) {
    const source = ['Math.s', ...Array.from({ length: 100 }, (_, index) => '// line ' + index)].join('\n');
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-menu-dismissal', source, async (editor, filename, active) => {
      const context = '#editor-context-menu';
      const word = active + ' .CodeMirror-code .CodeMirror-line > span';
      const outside = '.tab[active] .tab-drag-handle';
      const scrollTop = () => editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getScrollInfo().top,
        filename);
      await editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.scrollTo(0, 0), filename);
      await editor.waitFor(word => document.querySelector(word)?.textContent === 'Math.s',
        'the first line of the active script is rendered', 5000, word);
      await editor.click(word);
      await editor.press('Home');
      await editor.waitFor(filename => {
        const code = win_editor.script_manager.getScriptByPath(filename)[0].code_editor;
        return code.hasFocus() && code.getCursor().line === 0 && code.getScrollInfo().top === 0;
      }, 'the Editor caret and scroll position are settled on the first line', 5000, filename);
      for(const dismiss of [() => editor.press('Escape'), () => editor.click(outside), async () => {
        const before = await scrollTop();
        await editor.scroll(active + ' .CodeMirror-scroll', 360);
        await assert.waitFor(async () => await scrollTop() > before, 'the Editor actually scrolls');
      }]) {
        await editor.rightClick(word);
        await editor.waitVisible(context);
        assert.ok(await editor.evaluate(context => {
          const { top, left, right, bottom } = document.querySelector(context).getBoundingClientRect();
          return top >= 0 && left >= 0 && right <= innerWidth + 1 && bottom <= innerHeight + 1;
        }, context));
        await dismiss();
        await editor.waitVisible(context, false);
      }
      await editor.click('#editor-more-icon');
      await editor.waitVisible('#editor-more-popup');
      await editor.click(outside);
      await editor.waitVisible('#editor-more-popup', false);
      await editor.scroll(active + ' .CodeMirror-scroll', -5000);
      await assert.waitFor(async () => await scrollTop() === 0, 'the first line comes back into view');
      await editor.click(word);
      await editor.press('Home');
      await editor.press('End', 8);
      await editor.type('Math.sqrt(4);');
      await editor.waitVisible('.CodeMirror-hints', false);
      await editor.press('Home');
      await editor.press('End', 8);
      await editor.type('Math.s');
      await editor.waitFor(() => [...document.querySelectorAll('.CodeMirror-hint')].some(item => item.textContent === 'sqrt'),
        'typing a property name opens the live Editor autocomplete');
      await editor.press('Escape');
    });
  }, { tags: ['gui', 'editor-controls', 'editor-control-migration', 'editor-input-migration'], timeout_ms: 30000 });

  tests.add('Editor Open selects a real file, reuses its tab, and preserves the selection on cancel', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = fixtures['file-picker'];
    const control = (...args) => filePickerHostCommand(main, picker, ...args);
    const { open: [filename] } = await control('paths');
    const source = '// source selected in the Open dialog';
    await control('seed', source);
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-open-previous', '// previous script', async (editor, previous) => {
      const title = await editor.evaluate(() => language.currentString(146));
      const tab = await editor.evaluate(filename => '.tab[title=' + CSS.escape(filename) + ']', filename);
      const other = await editor.evaluate(filename => '.tab[title=' + CSS.escape(filename) + ']', previous);
      const snapshot = () => editor.evaluate(filename => {
        const manager = win_editor.script_manager;
        const [script] = manager.getScriptByPath(filename);
        return { code: script?.code_editor.getValue(), tabs: manager.scripts.length };
      }, filename);
      try {
        const before = (await snapshot()).tabs;
        await control('prepare', 'open', 'select', title);
        for(let attempt = 0; attempt < 2; attempt++) {
          await editor.click(other + ' .tab-drag-handle');
          await editor.click('#open-menu');
          await editor.waitVisible(tab + '[active]');
          assert.deepEqual(await snapshot(), { code: source, tabs: before + 1 });
        }
        await control('prepare', 'open', 'cancel', title);
        await editor.click('#open-menu');
        await main.waitFor(() => [...document.querySelectorAll('#command-window-messages .system-in')]
          .some(row => row.textContent.includes('@editor/openScriptFile:')), 'Editor reports the canceled file selection');
        await editor.waitVisible(tab + '[active]');
        assert.deepEqual(await snapshot(), { code: source, tabs: before + 1 });
      } finally {
        if(await editor.evaluate(tab => !!document.querySelector(tab), tab)) {
          await editor.click(tab + ' .tab-close');
          await editor.waitVisible(tab, false);
        }
        if(!picker.electron) {
          await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'if(existFile(' + JSON.stringify(filename) + ')) deleteFile(' +
            JSON.stringify(filename) + ');', 'editor-open-import-removed');
        }
      }
    });
  }, fileDialog);

  tests.add('Editor Save writes the current document and Save As supports cancel and a selected destination', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = fixtures['file-picker'];
    const control = (...args) => filePickerHostCommand(main, picker, ...args);
    const exported = '// export a different version';
    const saved = '// saved in the original file';
    const editorCode = '.CodeMirror:not([style*="display: none"]) .CodeMirror-code';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-save-as', '// original', async (editor, filename) => {
      const { save: destination } = await control('paths');
      const title = await editor.evaluate(() => language.currentString(144));
      const readActive = () => editor.evaluate(() => {
        const manager = win_editor.script_manager;
        const [script] = manager.getScriptByTab(manager.active_tab);
        return { path: script.path, text: script.code_editor.getValue(), dirty: script.tab.classList.contains('changed') };
      });
      const edit = async text => {
        await editor.click(editorCode);
        await editor.press('a', 2);
        await editor.type(text);
      };
      try {
        await edit(saved);
        await editor.click('#save-menu');
        await assert.waitFor(async () => !(await readActive()).dirty, 'Save clears the dirty tab marker');
        await edit(exported);
        await control('prepare', 'save', 'cancel', title);
        await editor.click('#save-as-menu');
        await assert.waitFor(async () => (await control('requests')).length === 1, 'the canceled Save As selection');
        assert.equal(await control('read-save', 'allow-missing'), picker.electron ? null : '');
        assert.deepEqual(await readActive(), { path: filename, text: exported, dirty: true });

        await control('prepare', 'save', 'select', title);
        await editor.click('#save-as-menu');
        await assert.waitFor(async () => (await control('read-save', 'allow-missing')) === exported,
          'Save As writes the current buffer to the selected destination');
        if(destination) {
          await editor.waitFor(destination => win_editor.script_manager.getScriptByPath(destination)[0]?.saved_code !== undefined,
            'the destination becomes the native Editor tab path', 5000, destination);
        }
        assert.deepEqual(await readActive(), { path: destination || filename, text: exported, dirty: !picker.electron });
        await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'Save As preserves the original contents saved earlier',
          fun: function(assert, filename, saved) { assert.equal(readFile(filename, 'utf8'), saved); }
        }, assert, filename, saved);
        if(!picker.electron) {
          const writes = await control('save-writes');
          await edit('// a late selection must not export this');
          await editor.click('#save-menu');
          await assert.waitFor(async () => !(await readActive()).dirty, 'the Web document can close without unsaved edits');
          await control('prepare', 'save', 'defer', title);
          await editor.click('#save-as-menu');
          await assert.waitFor(async () => (await control('requests')).length === 3, 'the browser leaves the new Save As picker pending');
          const tab = await editor.evaluate(filename => '.tab[title=' + CSS.escape(filename) + ']', filename);
          await editor.click(tab + ' .tab-close');
          await editor.waitVisible(tab, false);
          await control('release', 'save');
          await main.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          assert.equal(await control('save-writes'), writes);
          assert.equal(await control('read-save'), exported);
        }
      } finally {
        if(destination) {
          const renamed = await editor.evaluate(destination => '.tab[title=' + CSS.escape(destination) + ']', destination);
          if(await editor.evaluate(tab => !!document.querySelector(tab), renamed)) {
            await editor.click(renamed + ' .tab-close');
            await editor.waitVisible(renamed, false);
          }
        }
      }
    });
  }, fileDialog);

  tests.add('Electron ignores late Open selections and errors after the Editor closes its session', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = fixtures['file-picker'];
    const shutdown = fixtures['editor-shutdown'];
    const control = (...args) => filePickerHostCommand(main, picker, ...args);
    const { open: [filename] } = await control('paths');
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-open-during-shutdown', '// recover this tab', async editor => {
      const title = await editor.evaluate(() => language.currentString(146));
      await control('prepare', 'open', 'defer', title);
      for(const [index, failure] of [null, 'fail'].entries()) {
        await editor.click('#open-menu');
        await assert.waitFor(async () => (await control('requests')).length === index + 1, 'the native Open picker is waiting');
        await shutdown.close();
        await control('release', 'open', failure);
        await editor.evaluate(() => new Promise(resolve => setTimeout(resolve, 0)));
        assert.equal(await editor.evaluate(() => win_editor.script_manager.scripts.length), 0);
        await shutdown.reload();
        assert.equal(await editor.evaluate(filename => !!win_editor.script_manager.getScriptByPath(filename)[0], filename), false);
      }
    });
  }, { ...fileDialog, gui_requires: ['native-editor-shutdown'], gui_overrides: ['file-picker', 'editor-shutdown'],
    expected_runtime_errors: [/^Error occurred in handler for 'dialog': Error: The selected file became unavailable\.$/] });
}
