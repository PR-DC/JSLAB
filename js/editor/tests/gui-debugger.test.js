/**
 * @file Debugger editor interaction regression tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  tests.add('Editor breakpoint gutter edits, disables and removes a live source breakpoint', async function(assert) {
    const { main } = gui_test_app;
    const source = 'var gui_gutter_value = 1;\ngui_gutter_value++;\nfunction guiGutterFold() {\n  return 1;\n}';
    const condition = '.jslab-breakpoint-dialog';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-breakpoint-gutter', source, async (editor, filename, surface) => {
      const active = surface + ' ';
      const line = active + '.CodeMirror-linenumber';
      const marker = active + '.jslab-breakpoint-marker';
      const findNumber = () => editor.waitFor(active => {
        const nodes = [...document.querySelectorAll(active + '.CodeMirror-linenumber')];
        const number = nodes.find(node => node.textContent === '2');
        if(!number) return;
        number.dataset.guiBreakpointLine = '2';
        return active + '[data-gui-breakpoint-line="2"]';
      }, 'line two of the real Editor document', 10000, active);
      const width = () => editor.evaluate(active =>
        document.querySelector(active + '.CodeMirror-gutters').getBoundingClientRect().width, active);
      const original = await width();
      try {
        await editor.click(active + '.CodeMirror-foldgutter-open');
        await editor.waitVisible(active + '.CodeMirror-foldgutter-folded');
        await editor.waitVisible(marker, false);
        await editor.click(active + '.CodeMirror-foldgutter-folded');
        await editor.waitVisible(active + '.jslab-breakpoints', false);
        await editor.click(await findNumber());
        await editor.waitVisible(marker);
        const expanded = await width();
        assert.ok(expanded > original && expanded <= original + 15);
        assert.ok(await editor.evaluate((marker, line) => {
          const dot = document.querySelector(marker);
          return !dot.textContent && dot.getBoundingClientRect().left < document.querySelector(line).getBoundingClientRect().left;
        }, marker, line));

        await editor.click('#run-menu');
        await PRDC_JSLAB_GUI_TESTER.confirmScriptDirectory(main);
        await main.waitFor(filename => {
          const { state, frame_index } = win_main.debugger;
          const frame = state.frames?.[frame_index];
          return win_main.debug_paused && frame?.path === filename && frame.line === 2;
        }, 'the first run pauses at the original script line', 10000, filename);
        await editor.click(marker);
        await editor.waitVisible(marker, false);
        await editor.click('#run-menu');
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'execution finishes after removing the live breakpoint');
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(gui_gutter_value !== 2) throw Error("The script did not finish after the breakpoint was removed");',
          'gui-breakpoint-first-run-finished');
        await editor.click(await findNumber());
        await editor.waitVisible(marker);

        await editor.shiftClick(marker);
        await editor.fill(condition + ' input[type="text"]', 'invalid +');
        await editor.click(condition + ' button:first-of-type');
        await main.waitFor(() => [...document.querySelectorAll('#command-window-messages .system-in')]
          .some(message => message.textContent.includes('Unexpected token (1:9)')), 'the real Editor reports the invalid breakpoint condition');
        await editor.waitVisible(condition);
        assert.equal(await editor.evaluate(marker => document.querySelector(marker).title.includes('invalid +'), marker), false);
        await editor.click(condition + ' button:last-child');
        await editor.waitVisible(condition, false);

        for(const save of [false, true]) {
          await editor.shiftClick(marker);
          await editor.fill(condition + ' input[type="text"]', 'gui_gutter_value === 1');
          await editor.click(condition + ' input[type="checkbox"]');
          await editor.click(condition + (save ? ' button:first-of-type' : ' button:last-child'));
          await editor.waitVisible(condition, false);
          if(save) await editor.waitVisible(marker + '.disabled');
          else assert.equal(await editor.evaluate(marker => document.querySelector(marker).classList.contains('disabled'), marker), false);
        }
        assert.ok(await editor.evaluate(marker => document.querySelector(marker).title.includes('gui_gutter_value === 1'), marker));
        await editor.click('#run-menu');
        await PRDC_JSLAB_GUI_TESTER.confirmScriptDirectory(main);
        await main.waitFor(() => !win_main.evaluating && document.querySelector('#workspace [variable="gui_gutter_value"]'),
          'the disabled breakpoint lets the script finish');
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(gui_gutter_value !== 2) throw Error("The disabled breakpoint prevented the script from finishing"); delete globalThis.gui_gutter_value;',
          'gui-breakpoint-disabled');

        await editor.shiftClick(marker);
        await editor.click(condition + ' input[type="checkbox"]');
        await editor.click(condition + ' button:first-of-type');
        await editor.waitVisible(marker + '.disabled', false);
        await editor.click('#run-menu');
        await PRDC_JSLAB_GUI_TESTER.confirmScriptDirectory(main);
        await editor.waitVisible(active + '.jslab-debug-line');
        await editor.waitFor(() => win_editor.debugger_toolbar.state.state === 'paused' && !win_editor.debugger_toolbar.busy,
          'the conditional breakpoint pauses execution');
        await editor.click('#run-menu');
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the conditional breakpoint resumes');
      } finally {
        if(await main.evaluate(() => win_main.evaluating)) {
          await main.evaluate(() => { win_main.platform.host.send('SandboxWindow', 'interrupt-execution', true); });
          await main.waitFor(() => !win_main.evaluating, 'breakpoint scenario is idle');
        }
        if(await editor.evaluate(condition => !!document.querySelector(condition), condition)) {
          await editor.click(condition + ' button:last-child');
        }
        if(await editor.evaluate(marker => !!document.querySelector(marker), marker)) {
          await editor.click(marker);
          await editor.waitVisible(active + '.jslab-breakpoints', false);
          assert.equal(await width(), original);
        }
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'delete globalThis.gui_gutter_value; delete globalThis.guiGutterFold;', 'gui-breakpoint-cleaned');
      }
    });
  }, { tags: ['gui', 'debugger-editor-actions'], timeout_ms: 45000 });

  tests.add('Editor explains why an untitled native tab needs saving before a breakpoint', async function() {
    const { main, editor } = gui_test_app;
    await main.click('#editor-menu');
    const before = await editor.evaluate(() => win_editor.script_manager.scripts.length);
    await editor.hover('#new-tab');
    await editor.click('#new-tab');
    const gutter = await editor.waitFor(before => {
      const manager = win_editor.script_manager;
      const [script] = manager.getScriptByTab(manager.active_tab);
      if(manager.scripts.length <= before || !script || script.path !== undefined) return;
      script.code_editor.getWrapperElement().dataset.guiUntitledBreakpoint = '';
      return '[data-gui-untitled-breakpoint]';
    }, 'a new untitled tab is active', 5000, before);
    try {
      await editor.click(gutter + ' .CodeMirror-code');
      await editor.type('// unsaved script\nvoid 0;');
      await editor.waitFor(gutter => document.querySelector(gutter).CodeMirror.lineCount() === 2,
        'the untitled tab contains an unsaved line', 5000, gutter);
      const line = await editor.evaluate(gutter => {
        const number = [...document.querySelectorAll(gutter + ' .CodeMirror-linenumber')].find(node => node.textContent === '2');
        number.dataset.guiBreakpointLine = '2';
        return gutter + ' [data-gui-breakpoint-line="2"]';
      }, gutter);
      await editor.click(line);
      await main.waitFor(() => document.querySelector('#command-window-messages').textContent.includes(language.currentString(585)),
        'the Command Window explains why a breakpoint cannot be set on an untitled tab');
      await editor.waitVisible(gutter + ' .jslab-breakpoint-marker', false);
    } finally {
      await editor.click('.tab[active] .tab-close');
      if(await editor.evaluate(() => !document.getElementById('close-dialog-cont').hidden)) {
        await editor.click('#close-dialog-discard');
      }
      await editor.waitFor(before => win_editor.script_manager.scripts.length === before, 'the untitled tab closes', 5000, before);
    }
  }, { tags: ['gui', 'debugger-editor-actions'], gui_requires: ['native-untitled-editor'], timeout_ms: 20000 });

  tests.add('Editor execution controls step by button or shortcut and pause, resume and stop a live workspace', async function(assert) {
    const { main } = gui_test_app;
    const source = 'function guiStepChild() {\n  let local = 2;\n  return local;\n}\n' +
      'function guiStepParent() {\n  debugger;\n  const numeric = isNumber(2);\n  const answer = guiStepChild();\n  return answer + Number(numeric);\n}\n' +
      'var gui_editor_step_result = [guiStepParent(), guiStepParent()];';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-editor-step', source, async (editor, filename) => {
      const pane = '#editor-debugger-pane';
      const controls = '#editor-debugger-actions';
      const waitState = state => editor.waitFor(state => win_editor.debugger_toolbar.state.state === state &&
        !win_editor.debugger_toolbar.busy, 'Editor debugger is ' + state, 10000, state);
      const waitIdle = () => main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'workspace is idle');
      const openPane = async () => {
        await editor.click('#editor-more-icon');
        await editor.click('#editor-debugger-open');
        await editor.waitVisible(pane);
      };
      const originallyOpen = await editor.evaluate(pane => !document.querySelector(pane).hidden, pane);
      try {
        if(!originallyOpen) await openPane();
        await editor.click('#run-menu');
        await PRDC_JSLAB_GUI_TESTER.confirmScriptDirectory(main);
        await waitState('paused');
        for(const keyboard of [false, true]) {
          for(const [action, key, modifier, scope] of [
            ['stepOver', 'F10', 0, 'guiStepParent'], ['stepInto', 'F11', 0, 'guiStepParent'],
            ['stepInto', 'F11', 0, 'guiStepChild'], ['stepOut', 'F11', 8, 'guiStepParent']
          ]) {
            const revision = await editor.evaluate(() => win_editor.debugger_toolbar.state.revision);
            if(keyboard) {
              const fullscreen = await editor.evaluate(() => win_editor.editor.fullscreen);
              await editor.click('.CodeMirror:not([style*="display: none"]) .CodeMirror-code');
              await editor.press(key, modifier);
              if(key === 'F11') assert.equal(await editor.evaluate(() => win_editor.editor.fullscreen), fullscreen);
            } else {
              const button = '[data-editor-debug-action="' + action + '"]';
              await editor.hover(button);
              await editor.click(button);
            }
            const frame = await editor.waitFor(revision => {
              const toolbar = win_editor.debugger_toolbar;
              if(toolbar.state.state !== 'paused' || toolbar.state.revision === revision || toolbar.busy) return;
              const frame = toolbar.state.frames[toolbar.state.frame_index ?? 0];
              return frame && { name: frame.name, path: frame.path, line: frame.line };
            }, 'Editor completes ' + action + (keyboard ? ' from the keyboard' : ' from its button'), 10000, revision);
            assert.equal(frame.name, scope, JSON.stringify(frame));
            assert.equal(frame.path, filename);
            if(!keyboard && scope === 'guiStepChild') {
              const frames = '#debugger-frames';
              const [child, caller] = await editor.evaluate(frames => {
                const select = document.querySelector(frames);
                return [select.value, [...select.options].find(option => option.textContent.includes('guiStepParent'))?.value];
              }, frames);
              assert.ok(caller !== undefined && caller !== child);
              await editor.selectOption(frames, caller);
              await main.waitFor(caller => win_main.debug_paused && String(win_main.debugger.frame_index) === caller,
                'the caller is the selected paused frame', 10000, caller);
              const sourceHeight = () => editor.evaluate(() => document.getElementById('code').getBoundingClientRect().height);
              const splitHeight = await sourceHeight();
              await editor.click('#editor-debugger-close');
              await editor.waitVisible(pane, false);
              assert.equal(await main.evaluate(() => win_main.debug_paused), true);
              assert.ok(await sourceHeight() > splitHeight, 'Closing the debugger returns space to the source');
              await openPane();
              assert.ok(Math.abs(await sourceHeight() - splitHeight) < 2, 'Reopening the debugger restores the split');
              assert.equal(await editor.evaluate(frames => document.querySelector(frames).value, frames), caller);
              await editor.selectOption(frames, child);
              await main.waitFor(child => String(win_main.debugger.frame_index) === child, 'the child frame is selected again', 10000, child);
            }
          }
          const revision = await editor.evaluate(() => win_editor.debugger_toolbar.state.revision);
          await editor.click('#run-menu');
          if(!keyboard) {
            await editor.waitFor(revision => {
              const toolbar = win_editor.debugger_toolbar;
              return !toolbar.busy && toolbar.state.state === 'paused' && toolbar.state.revision !== revision;
            }, 'the second call reaches its debugger statement', 10000, revision);
          }
        }
        await waitIdle();
        await waitState('idle');
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(String(gui_editor_step_result) !== "3,3") throw Error("Incorrect debugger result"); delete globalThis.gui_editor_step_result;',
          'gui-editor-step-result');
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'disp("gui-debugger-loop-started"); while(true) {}');
        await waitState('running');
        await editor.click('#run-menu');
        await waitState('paused');
        await editor.click('[data-editor-debug-action="stop"]');
        await waitIdle();
        await waitState('idle');
        await editor.waitVisible(controls, false);
      } finally {
        if(await main.evaluate(() => win_main.evaluating)) {
          await main.evaluate(() => { win_main.platform.host.send('SandboxWindow', 'interrupt-execution', true); });
          await waitIdle();
        }
        if(!originallyOpen && await editor.evaluate(pane => !document.querySelector(pane).hidden, pane)) {
          await editor.click('#editor-debugger-close');
          await editor.waitVisible(pane, false);
        }
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'delete globalThis.guiStepChild; delete globalThis.guiStepParent; delete globalThis.gui_editor_step_result;',
          'gui-editor-step-cleaned');
      }
    });
  }, { tags: ['gui', 'debugger-editor-actions'], timeout_ms: 60000 });
}
