/**
 * @file JSLAB debugger GUI interaction tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const menu = '#debugger-menu';
  const pane = '#editor-debugger-pane';
  const frames = '#debugger-frames';

  /** Opens the live options popup through the Editor menus. */
  async function openOptions(editor) {
    if(await editor.evaluate(pane => document.querySelector(pane).hidden, pane)) {
      await editor.click('#editor-more-icon');
      await editor.click('#editor-debugger-open');
    }
    await editor.click('#debugger-menu-toggle');
    await editor.waitVisible(menu);
  }

  /** Runs the active script until the debugger pane sees a user stack. */
  async function runToPause(main, editor) {
    await editor.click('#run-menu');
    await PRDC_JSLAB_GUI_TESTER.confirmScriptDirectory(main);
    await editor.waitFor(frames => win_editor.debugger_pane.view.state.state === 'paused' &&
      document.querySelector(frames).options.length > 0, 'the Editor displays the paused user stack', 10000, frames);
  }

  /** Interrupts a test workspace that still has an execution in flight. */
  async function stopIfRunning(main) {
    if(await main.evaluate(() => win_main.evaluating || win_main.debug_paused)) {
      await main.evaluate(() => { win_main.platform.host.send('SandboxWindow', 'interrupt-execution', true); });
      await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the debugger fixture stops');
    }
  }

  tests.add('Debugger options stay above their button when async history expands and collapses', async function(assert) {
    const { main } = gui_test_app;
    const source = `await new Promise(resolve => {
  setTimeout(function guiPopupCallback() {
    debugger;
    resolve();
  }, 10);
});`;
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-debugger-popup-history', source, async (editor, filename) => {
      const history = '#debugger-history-details';
      const geometry = () => editor.evaluate(menu => {
        const popup = document.querySelector(menu).getBoundingClientRect();
        const button = document.querySelector('#debugger-menu-toggle').getBoundingClientRect();
        return { height: popup.height, top: popup.top, gap: button.top - popup.bottom };
      }, menu);
      try {
        await runToPause(main, editor);
        await openOptions(editor);
        await editor.waitVisible(history + ' summary');
        const collapsed = await geometry();
        assert.ok(Math.abs(collapsed.gap - 10) <= 1, JSON.stringify(collapsed));
        await editor.click(history + ' summary');
        await editor.waitVisible(history + '[open] #debugger-history');
        const schedule = await editor.evaluate(filename => {
          const frames = win_editor.debugger_pane.view.state.async_stack.flatMap(entry => entry.frames);
          return {
            sourceVisible: document.getElementById('debugger-history').textContent.includes(filename.split(/[\\/]/).at(-1) + ':2'),
            sourceMapped: frames.some(frame => frame.path === filename && frame.line === 2),
            readOnly: frames.every(frame => frame.inspectable === false)
          };
        }, filename);
        assert.deepEqual(schedule, { sourceVisible: true, sourceMapped: true, readOnly: true });
        const expanded = await geometry();
        assert.ok(expanded.height > collapsed.height && expanded.top < collapsed.top, JSON.stringify({ collapsed, expanded }));
        assert.ok(Math.abs(expanded.gap - collapsed.gap) <= 1, JSON.stringify(expanded));
        await editor.click(history + ' summary');
        await editor.waitFor(history => document.querySelector(history).open === false, 'async history closes', 5000, history);
        assert.deepEqual(await geometry(), collapsed);
        await editor.press('Escape');
        await editor.waitVisible(menu, false);
        await editor.click('#run-menu');
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the callback finishes');
      } finally {
        await stopIfRunning(main);
      }
    });
  }, { tags: ['gui', 'debugger-popup-anchor'], timeout_ms: 50000 });

  tests.add('Debugger options validate saved edits while keeping the active frame paused', async function(assert) {
    const { main } = gui_test_app;
    const source = 'function guiPaneValue(value) { return value + 1; }\n' +
      'function guiPaneHold() {\n  const gui_pane_local = 42;\n  debugger;\n  return guiPaneValue(gui_pane_local);\n}\n' +
      'var gui_pane_edit_result = guiPaneHold();';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-debugger-reload', source, async (editor, filename) => {
      const saveEdit = async edit => {
        await editor.evaluate((filename, edit) => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.setValue(edit), filename, edit);
        await editor.click('#save-menu');
        await editor.waitFor(filename => !win_editor.script_manager.getScriptByPath(filename)[0].tab.classList.contains('changed'),
          'the debugger source edit is saved', 10000, filename);
      };
      const apply = async () => {
        await openOptions(editor);
        await editor.click('[data-debug-action="apply"]');
        await editor.waitVisible(menu, false);
        await editor.waitFor(() => !win_editor.debugger_pane.view.busy, 'the source reload request settles');
      };
      try {
        await runToPause(main, editor);
        await saveEdit('function wrong(');
        await apply();
        const error = await editor.waitFor(() => document.getElementById('debugger-message').textContent,
          'the invalid edit displays a debugger error');
        assert.ok(/syntax|parse|unexpected|compile/i.test(error), error);
        assert.equal(await main.evaluate(() => win_main.debug_paused), true);
        await saveEdit(source.replace('value + 1', 'value + 20'));
        await apply();
        const message = await editor.evaluate(() => document.getElementById('debugger-message').textContent);
        const unsupported = globalThis.gui_desktop && message === 'setScriptSource functionality no longer available';
        if(!unsupported) assert.equal(message, '');
        assert.ok(await main.evaluate(() => win_main.debug_paused &&
          win_main.workspace.data.some(row => row[0] === 'gui_pane_local' && row[2] === '42')));
        await editor.click('#run-menu');
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the edited script finishes');
        const activeResult = unsupported || !globalThis.gui_desktop ? 43 : 62;
        const nextResult = unsupported ? 43 : 62;
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(gui_pane_edit_result !== ' + activeResult + ' || guiPaneValue(42) !== ' + nextResult +
          ') throw Error("The active frame or subsequent call returned the wrong result");',
          'debugger-edit-result');
      } finally {
        await stopIfRunning(main);
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'delete globalThis.guiPaneValue; delete globalThis.guiPaneHold; delete globalThis.gui_pane_edit_result;', 'debugger-edit-restored');
      }
    });
  }, { tags: ['gui', 'debugger-pane-actions'], timeout_ms: 50000 });

  tests.add('Debugger options restart the selected native frame from its entry', async function(assert) {
    const { main } = gui_test_app;
    const source = 'var gui_pane_restart_count = 0;\nfunction guiPaneRestart() {\n  gui_pane_restart_count++;\n' +
      '  debugger;\n  return gui_pane_restart_count;\n}\nvar gui_pane_restart_result = guiPaneRestart();';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-debugger-restart', source, async editor => {
      const waitForNewPause = revision => editor.waitFor(revision => {
        const view = win_editor.debugger_pane.view;
        return !view.busy && view.state.state === 'paused' && view.state.revision > revision && view.frames.options.length > 0;
      }, 'the function pauses again', 10000, revision);
      try {
        await runToPause(main, editor);
        const revision = await editor.evaluate(() => win_editor.debugger_pane.view.state.revision);
        await openOptions(editor);
        await editor.click('[data-debug-action="restart"]');
        await waitForNewPause(revision);
        const restarted = await editor.evaluate(() => ({
          revision: win_editor.debugger_pane.view.state.revision,
          frame: document.querySelector('#debugger-frames option:checked').textContent
        }));
        assert.ok(restarted.frame.includes('guiPaneRestart'));
        await editor.click('#run-menu');
        await waitForNewPause(restarted.revision);
        await editor.click('#run-menu');
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the restarted script finishes');
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(gui_pane_restart_result !== 2) throw Error("The restarted function did not enter twice");', 'debugger-frame-restarted');
      } finally {
        await stopIfRunning(main);
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_pane_restart_count; ' +
          'delete globalThis.gui_pane_restart_result; delete globalThis.guiPaneRestart;', 'debugger-restart-restored');
      }
    });
  }, { tags: ['gui', 'debugger-pane-actions'], gui_requires: ['native-debugger-frame-restart'], timeout_ms: 50000 });

  tests.add('Debugger options reset the Web workspace and preserve the open Editor file', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const retired = fixtures['retired-evaluation-gate'];
    const source = 'function guiPaneBeforeReset() {\n  const gui_pane_reset_local = 5;\n  debugger;\n  return gui_pane_reset_local;\n}\nguiPaneBeforeReset();';
    const oldGlobal = '#workspace [variable="gui_pane_reset_value"]';
    const oldLocal = '#workspace [variable="gui_pane_reset_local"]';
    const newGlobal = '#workspace [variable="gui_pane_after_reset"]';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-debugger-reset', source, async (editor, file) => {
      try {
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var gui_pane_reset_value = 23;', 'debugger-reset-seeded');
        await main.waitVisible(oldGlobal);
        await retired.holdNext();
        await runToPause(main, editor);
        await main.waitVisible(oldLocal);
        await openOptions(editor);
        await editor.click('[data-debug-action="reset"]');
        await main.waitFor(() => !jslab_web.runtime._sandbox_reset && !win_main.evaluating && !win_main.debug_paused &&
          win_main.debugger.global_workspace === null && win_main.debugger.state.state === 'idle', 'the replaced workspace is ready');
        await retired.waitForReply();
        await main.waitVisible(oldGlobal, false);
        await main.waitVisible(oldLocal, false);
        assert.ok(await editor.evaluate(file => !!win_editor.script_manager.getScriptByPath(file)[0], file));
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(typeof gui_pane_reset_value !== "undefined") throw Error("The previous workspace survived the reset");\n' +
          'var gui_pane_after_reset = 3;', 'debugger-reset-complete');
        await main.waitVisible(newGlobal);

        await PRDC_JSLAB_GUI_TESTER.submitCommand(main,
          'disp("debugger-replacement-running"); await new Promise(resolve => setTimeout(resolve, 4000));\n' +
          'disp("debugger-replacement-complete");');
        await main.waitFor(() => win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
          .some(row => row.textContent.includes('debugger-replacement-running')), 'the replacement worker starts its command');
        assert.equal(await retired.release(), true);
        assert.equal(await main.evaluate(() => win_main.evaluating && win_main.debugger.state.state === 'running'), true);
        await main.waitVisible(newGlobal);
        await main.waitFor(() => !win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
          .some(row => row.textContent.includes('debugger-replacement-complete')), 'the replacement command finishes normally');
      } finally {
        await retired.unblock();
        await stopIfRunning(main);
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_pane_after_reset;', 'debugger-reset-cleaned');
      }
    });
  }, { tags: ['gui', 'debugger-pane-actions', 'console-startup'], gui_requires: ['browser-debugger-reset'],
    gui_overrides: ['retired-evaluation-gate'], timeout_ms: 50000 });

  tests.add('Debugger exception preference pauses on a caught error and clears the stack after resuming', async function(assert) {
    const { main, editor } = gui_test_app;
    const exceptions = '#debugger-exceptions';
    await main.click('#editor-menu');
    const originallyOpen = await editor.evaluate(pane => !document.querySelector(pane).hidden, pane);
    await openOptions(editor);
    const original = await editor.evaluate(exceptions => document.querySelector(exceptions).value, exceptions);
    const selectPreference = async preference => {
      const options = ['none', 'uncaught', 'all'];
      const current = await editor.evaluate(exceptions => document.querySelector(exceptions).value, exceptions);
      const target = options.indexOf(preference);
      for(let index = options.indexOf(current); index !== target;) {
        index += Math.sign(target - index);
        await editor.selectOption(exceptions, options[index]);
        await editor.waitFor(preference => {
          const view = win_editor.debugger_pane.view;
          return !view.busy && view.state.pause_on_exceptions === preference;
        }, 'the debugger applies its exception preference', 10000, options[index]);
      }
    };
    try {
      await selectPreference('all');
      await editor.press('Escape');
      await editor.waitVisible(menu, false);
      await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'var gui_pane_caught = false; ' +
        'try { throw Error("caught debugger probe"); } catch(error) { gui_pane_caught = error.message === "caught debugger probe"; }');
      await editor.waitFor(() => win_editor.debugger_pane.view.state.state === 'paused', 'the caught exception pauses');
      await editor.waitVisible(frames);
      assert.ok(await editor.evaluate(frames => [...document.querySelector(frames).options].every(option =>
        !option.title.replaceAll('\\', '/').includes('/js/sandbox/')), frames));
      await editor.click('#run-menu');
      await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the caught exception completes');
      await editor.waitVisible(frames, false);
      await editor.waitVisible('#debugger-empty');
      assert.equal(await editor.evaluate(() => document.getElementById('debugger-history').textContent), '');
      await PRDC_JSLAB_GUI_TESTER.runCommand(main,
        'if(gui_pane_caught !== true) throw Error("The catch block did not complete");', 'debugger-exception-caught');
    } finally {
      await stopIfRunning(main);
      if(!await editor.evaluate(menu => !!document.querySelector(menu).getClientRects().length, menu)) await openOptions(editor);
      await selectPreference(original || 'none');
      await editor.press('Escape');
      await editor.waitVisible(menu, false);
      if(!originallyOpen) await editor.click('#editor-debugger-close');
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_pane_caught;', 'debugger-exception-restored');
    }
  }, { tags: ['gui', 'debugger-pane-actions'], timeout_ms: 45000 });

  tests.add('Debugger target selector switches between the workspace and a paused child worker', async function(assert) {
    const { main } = gui_test_app;
    const source = 'self.onmessage = function guiPaneWorker(event) {\n' +
      '  let gui_pane_worker_local = event.data;\n  debugger;\n  self.postMessage(gui_pane_worker_local * 2);\n};';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-debugger-worker', source, async (editor, file) => {
      const desktop = Boolean(globalThis.gui_desktop);
      const script = desktop ? 'URL.createObjectURL(new Blob([' + JSON.stringify(source) + '], {type:"application/javascript"}))' : JSON.stringify(file);
      const targets = '#debugger-targets';
      try {
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'var gui_pane_worker_source = ' + script + ';\n' +
          'var gui_pane_worker = new Worker(gui_pane_worker_source);\n' +
          'var gui_pane_worker_result = await new Promise((resolve, reject) => {\n' +
          '  gui_pane_worker.onmessage = event => resolve(event.data);\n' +
          '  gui_pane_worker.onerror = event => reject(Error(event.message));\n' +
          '  gui_pane_worker.postMessage(21);\n});');
        const worker = await editor.waitFor(() => win_editor.debugger_pane.view.state.workers?.find(worker => worker.paused)?.session_id,
          'the child worker is paused', 12000);
        await openOptions(editor);
        await editor.selectOption(targets, '');
        await editor.waitFor(() => !win_editor.debugger_pane.view.busy && !win_editor.debugger_pane.view.state.selected_target,
          'the root workspace is selected');
        await editor.selectOption(targets, worker);
        await editor.waitFor(worker => !win_editor.debugger_pane.view.busy && win_editor.debugger_pane.view.state.selected_target === worker,
          'the paused child is selected', 10000, worker);
        assert.ok(await editor.evaluate(frames => [...document.querySelector(frames).options]
          .some(option => option.textContent.includes('guiPaneWorker')), frames));
        await main.waitFor(() => win_main.workspace.data.some(row => row[0] === 'gui_pane_worker_local' && row[2] === '21'),
          'the Workspace shows the selected worker local');
        await editor.press('Escape');
        await editor.waitVisible(menu, false);
        await editor.click('#run-menu');
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the resumed child returns to its parent');
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(gui_pane_worker_result !== 42) throw Error("The child returned the wrong result");', 'debugger-worker-result');
      } finally {
        await stopIfRunning(main);
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'globalThis.gui_pane_worker?.terminate(); ' +
          (desktop ? 'if(globalThis.gui_pane_worker_source) URL.revokeObjectURL(gui_pane_worker_source); ' : '') +
          'delete globalThis.gui_pane_worker; delete globalThis.gui_pane_worker_source; delete globalThis.gui_pane_worker_result;',
          'debugger-worker-cleaned');
      }
    });
  }, { tags: ['gui', 'debugger-pane-actions'], timeout_ms: 55000 });
}
