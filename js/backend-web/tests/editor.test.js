/**
 * @file Real browser editor frame document and control scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;
if(!globalThis.gui_test_app) return;

tests.add('GUI Editor Ctrl+Space offers a single completion without inserting it', async function(assert) {
  const prefix = 'num2st';
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-completion', prefix, async (editor, filename) => {
    await editor.evaluate(filename => {
      const [script] = win_editor.script_manager.getScriptByPath(filename);
      const cm = script.code_editor;
      cm.setCursor(0, cm.getLine(0).length);
      cm.focus();
    }, filename);
    await editor.press(' ', 2);
    await editor.waitFor(() => {
      const items = document.querySelectorAll('.CodeMirror-hint');
      return items.length === 1 && items[0].textContent.includes('num2str');
    }, 'single num2str completion');
    const readText = filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue();
    assert.equal(await editor.evaluate(readText, filename), prefix);
    await editor.press('Enter');
    await editor.waitFor(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor
      .getValue().startsWith('num2str'), 'accepted num2str completion', 5000, filename);
  });
}, { tags: ['gui', 'integration'], timeout_ms: 30000 });

tests.add('GUI Editor inserts a symbol into the active document', async function(assert) {
  const source = 'guiSymbolFixture';
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-symbol', source, async (editor, filename) => {
    await editor.click('.CodeMirror:not([style*="display: none"]) .CodeMirror-lines');
    await editor.press('Home');
    await editor.press('ArrowRight');
    await editor.waitFor(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getCursor().ch === 1,
      'the insertion point is in the document', 5000, filename);
    await editor.click('#editor-more-icon');
    await editor.click('#symbol-input-menu');
    const symbol = await editor.evaluate(() => document.querySelector('.editor-symbol-key').dataset.symbol);
    await editor.click('.editor-symbol-key');
    const result = await editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue(), filename);
    assert.equal(result, source[0] + symbol + source.slice(1));
  });
}, { tags: ['gui', 'integration', 'editor-symbol-insertion'], timeout_ms: 30000 });

tests.add('GUI Editor context menu comments, undoes, redoes and selects text', async function(assert) {
  const source = 'value = 1;' + '\n// Editor scroll fixture'.repeat(150);
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-context', source, async (editor, filename, surface) => {
    const line = surface + ' .CodeMirror-code .CodeMirror-line > span';
    const readText = filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue();
    const openMenu = async () => {
      await editor.evaluate(filename => {
        const cm = win_editor.script_manager.getScriptByPath(filename)[0].code_editor;
        cm.scrollTo(null, 0);
      }, filename);
      await editor.waitFor(line => document.querySelector(line)?.textContent.includes('value = 1;'),
        'the first source line is rendered', 5000, line);
      await editor.rightClick(line, { horizontal: 0.2 });
      await editor.waitVisible('#editor-context-menu');
    };
    for(const [action, expected] of [['toggle-comment', '// ' + source], ['undo', source],
      ['redo', '// ' + source], ['toggle-comment', source], ['select-all', source]]) {
      await openMenu();
      await editor.click('#editor-context-' + action);
      if(action === 'select-all') {
        assert.equal(await editor.evaluate(filename => win_editor.script_manager
          .getScriptByPath(filename)[0].code_editor.getSelection(), filename), expected);
      } else {
        assert.equal(await editor.evaluate(readText, filename), expected);
      }
    }
    await openMenu();
    await editor.evaluate(filename => {
      win_editor.script_manager.getScriptByPath(filename)[0].code_editor.scrollTo(null, 800);
    }, filename);
    await editor.waitVisible('#editor-context-menu', false);
  });
}, { tags: ['gui', 'integration'], timeout_ms: 30000 });

tests.add('GUI Editor context menu copies, cuts and pastes at the active selection', async function(assert, fixtures) {
  const clipboard = fixtures['isolated-clipboard'];
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-clipboard', 'alpha beta', async (editor, filename, surface) => {
    const line = surface + ' .CodeMirror-code .CodeMirror-line > span';
    const pointer = { horizontal: 0.2 };
    const getState = filename => {
      const cm = win_editor.script_manager.getScriptByPath(filename)[0].code_editor;
      return { text: cm.getValue(), selection: cm.getSelection() };
    };
    try {
      const tab = await editor.evaluate(filename => '.tabs-content .tab[title=' + CSS.escape(filename) + '] .tab-drag-handle', filename);
      await editor.click(tab);
      await editor.waitFor(filename => {
        const script = win_editor.script_manager.getScriptByPath(filename)[0];
        return script?.code_editor.getValue() === 'alpha beta' && script.code_editor.getWrapperElement().getClientRects().length;
      }, 'the clipboard fixture is visible in the Editor', 5000, filename);
    } catch(error) {
      const state = await editor.evaluate(filename => {
        const manager = win_editor.script_manager;
        const script = manager.getScriptByPath(filename)[0];
        const wrapper = script?.code_editor.getWrapperElement();
        return { contents: script?.code_editor.getValue(), active: manager.active_tab?.getAttribute('title'),
          opened: manager.scripts.map(script => script.path), display: wrapper && getComputedStyle(wrapper).display,
          visible: wrapper?.getClientRects().length, documentVisible: document.visibilityState,
          stored: win_editor.platform.fs.readFileSync(filename, 'utf8') };
      }, filename);
      throw Error(error.message + '\nEditor state ' + JSON.stringify(state), { cause: error });
    }
    const contextAction = async action => {
      if(action !== 'paste' && (await editor.evaluate(getState, filename)).selection !== 'alpha') {
        await editor.doubleClick(line, pointer);
        await assert.waitFor(async () => (await editor.evaluate(getState, filename)).selection === 'alpha', 'the Editor selects alpha');
      }
      await editor.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await editor.rightClick(line, pointer);
      await editor.waitVisible('#editor-context-menu');
      if(action === 'paste') {
        await editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.setCursor(0, 0), filename);
      } else {
        assert.equal((await editor.evaluate(getState, filename)).selection, 'alpha');
      }
      await editor.click('#editor-context-' + action);
    };
    await contextAction('copy');
    await assert.waitFor(async () => await clipboard.readText() === 'alpha', 'copy writes the selected text');
    assert.deepEqual(await editor.evaluate(getState, filename), { text: 'alpha beta', selection: 'alpha' });
    await clipboard.writeText('');
    await contextAction('cut');
    await assert.waitFor(async () => (await editor.evaluate(getState, filename)).text === ' beta', 'cut removes the selection');
    assert.equal(await clipboard.readText(), 'alpha');
    await clipboard.writeText('pasted');
    await contextAction('paste');
    await assert.waitFor(async () => (await editor.evaluate(getState, filename)).text === 'pasted beta', 'paste inserts the clipboard text');
  });
}, { tags: ['gui', 'editor-clipboard'], gui_overrides: ['isolated-clipboard'], timeout_ms: 30000 });

tests.add('Command Window and Editor show the same live lint warnings and clear them after an edit', async function(assert) {
  const { main } = gui_test_app;
  const prompt = '#command-window-input-container .CodeMirror';
  const active = '.CodeMirror:not([style*="display: none"])';
  const marker = ' .CodeMirror-lint-marker-warning';
  const tooltip = '.CodeMirror-lint-tooltip';
  const invalid = 'var guiLintUnused = 1';
  const readWarnings = async (surface, selector) => {
    await surface.waitVisible(selector + marker);
    await surface.hover(selector + marker);
    await surface.waitVisible(tooltip);
    return surface.evaluate(tooltip => [...document.querySelectorAll(tooltip + ' .CodeMirror-lint-message-warning')]
      .map(message => message.textContent.trim()), tooltip);
  };
  const replace = async (surface, selector, text) => {
    await surface.click(selector + ' .CodeMirror-lines');
    await surface.press('a', 2);
    await surface.type(text);
  };

  let mainWarnings;
  try {
    await replace(main, prompt, invalid);
    mainWarnings = await readWarnings(main, prompt);
    assert.equal(mainWarnings.length, 2);
    assert.ok(mainWarnings.some(message => /guiLintUnused.*never used/i.test(message)));
    assert.ok(mainWarnings.some(message => /missing semicolon/i.test(message)));
    await replace(main, prompt, 'void 1;');
    await main.waitVisible(prompt + marker, false);
  } finally {
    await main.press('Escape');
  }

  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-lint', invalid, async editor => {
    assert.deepEqual(await readWarnings(editor, active), mainWarnings);
    await replace(editor, active, 'void 1;');
    await editor.waitVisible(active + marker, false);
  });
}, { tags: ['gui', 'editor-lint'], timeout_ms: 30000 });

tests.add('Web Editor cancels and reopens its fallback chooser to import a real local script', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const filename = 'gui-editor-file-input.jsl';
  const workspacePath = '/workspace/' + filename;
  const source = 'var gui_file_input_value = 7;';
  const local = await fixtures['file-input-sources'].write(filename, source);
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-fallback-open', '// current document', async editor => {
    const tab = await editor.evaluate(path => '.tab[title=' + CSS.escape(path) + ']', workspacePath);
    const getTabs = () => editor.evaluate(() => win_editor.script_manager.scripts.map(script => script.path));
    const before = await getTabs();
    try {
      await editor.chooseFiles('#open-menu', []);
      await main.waitFor(() => [...document.querySelectorAll('#command-window-messages .system-in')]
        .some(row => row.textContent.includes('@editor/openScriptFile:')), 'the Editor reports a canceled selection');
      await main.waitFor(() => !document.querySelector('#file-picker + input[type=file]:not([id])'),
        'the canceled chooser releases its file input');
      assert.deepEqual(await getTabs(), before);
      await editor.chooseFiles('#open-menu', [local]);
      await editor.waitVisible(tab + '[active]');
      assert.equal(await editor.evaluate(path =>
        win_editor.script_manager.getScriptByPath(path)[0].code_editor.getValue(), workspacePath), source);
    } finally {
      if((await getTabs()).includes(workspacePath)) await editor.click(tab + ' .tab-close');
      const file = JSON.stringify(workspacePath);
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'if(existFile(' + file + ')) deleteFile(' + file + ');', 'gui-editor-file-input-removed');
    }
  });
}, { tags: ['gui', 'editor-file-input'], gui_requires: ['browser-file-input-fallback'],
  gui_overrides: ['browser-file-input-fallback', 'file-input-sources'], timeout_ms: 40000 });
