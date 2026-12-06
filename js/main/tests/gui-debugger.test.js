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
  /** Starts the real Editor script and waits for a pause shared with the Command Window. */
  async function runToPause(main, editor) {
    await editor.click('#run-menu');
    await PRDC_JSLAB_GUI_TESTER.confirmScriptDirectory(main, { expectPause: true });
    await main.waitFor(() => win_main.debug_paused, 'the Command Window sees the pause');
  }

  /** Retires an unfinished execution before the scenario closes its source tab. */
  async function stopIfPaused(main) {
    if(await main.evaluate(() => win_main.evaluating || win_main.debug_paused)) {
      await main.evaluate(() => { win_main.platform.host.send('SandboxWindow', 'interrupt-execution', true); });
      await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the test execution stops');
    }
  }

  tests.add('Command Window debugger commands navigate and edit real paused frames', async function(assert) {
    const { main } = gui_test_app;
    const markup = '<img alt=workspace-preview>';
    const source = 'function guiConsoleChild() {\n  let gui_child_local = 1;\n  const gui_local_text = ' + JSON.stringify(markup) + ';\n' +
      '  debugger;\n  gui_child_local += 2;\n  return gui_child_local + 3;\n}\n' +
      'function guiConsoleCaller() {\n  let gui_caller_local = 10;\n  const fromChild = guiConsoleChild();\n  return gui_caller_local + fromChild;\n}\n' +
      'var gui_console_debug_result = guiConsoleCaller();';
    const frames = '#debugger-frames';
    const input = { paused: true };
    const waitFrame = name => main.waitFor(name => win_main.debug_paused &&
      win_main.debugger.state.frames[win_main.debugger.frame_index]?.name === name, 'selected frame ' + name, 10000, name);
    const output = async (source, matches) => {
      const lines = await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async lines => {
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, source, input);
        await assert.waitFor(() => lines.some(matches), 'Command Window reports the result of ' + source, 10000);
      });
      return lines.find(matches);
    };
    const originalPreference = await main.evaluate(() => win_main.debugger.state.pause_on_exceptions || 'none');
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-console-debugger', source, async editor => {
      try {
        if(!globalThis.gui_desktop) {
          const rejected = await main.evaluate(async () => {
            const { worker_debugger: worker } = jslab_web;
            const message = promise => promise.catch(error => error.message);
            let mode;
            try { worker.setExceptionPause('invalid'); } catch(error) { mode = error.message; }
            return [mode, await message(worker.selectFrame(0)), await message(worker.inspectObject('expired'))];
          });
          assert.deepEqual(rejected, ['Invalid exception pause mode.', 'Worker debugger is not paused.', 'Worker debugger is not paused.']);
        }
        await runToPause(main, editor);
        await waitFrame('guiConsoleChild');
        if(!globalThis.gui_desktop) {
          const rejected = await main.evaluate(async () => {
            const { worker_debugger: worker } = jslab_web;
            const pending = worker.pending.size;
            let resume;
            try { worker.resume('invalid'); } catch(error) { resume = error.message; }
            const expression = JSON.stringify('λ'.repeat(Math.floor(worker.payload.length / 2) + 1));
            const oversized = await worker.evaluatePaused(expression).catch(error => error.message);
            return { resume, oversized, recovered: worker.state === 'paused' && !worker.debug_pending && worker.pending.size === pending };
          });
          assert.deepEqual(rejected, { resume: 'Unknown debugger action.', oversized: 'Debugger command is too large.', recovered: true });
        }
        assert.equal(await main.evaluate(() => document.querySelector('#debugger-toggle, #debugger-panel')), null);
        const row = await main.waitFor(markup => {
          const row = document.querySelector('#workspace [variable="gui_local_text"]');
          if(!row?.textContent.includes(markup)) return;
          return { text: row.lastElementChild.textContent, img: !!row.querySelector('img') };
        }, 'paused local appears as literal workspace text', 10000, markup);
        assert.ok(row.text.includes(markup));
        assert.equal(row.img, false);

        const stack = await output('dbstack', line => line.startsWith('[') && line.includes('"name":"guiConsoleCaller"'));
        const pausedFrames = JSON.parse(stack);
        assert.deepEqual(pausedFrames.slice(0, 2).map(frame => frame.name), ['guiConsoleChild', 'guiConsoleCaller']);
        let caller;
        try {
          caller = await editor.waitFor(frames => [...document.querySelector(frames).options]
            .find(option => option.textContent.includes('guiConsoleCaller'))?.value, 'caller appears in the Editor stack', 10000, frames);
        } catch(error) {
          const editorStack = await editor.evaluate(frames => {
            const state = win_editor.debugger_pane.view.state;
            return { state: state.state, revision: state.revision, target: state.selected_target,
              frames: state.frames?.map(frame => frame.name),
              options: [...document.querySelector(frames).options].map(option => option.textContent) };
          }, frames);
          const mainRevision = await main.evaluate(() => win_main.debugger.state.revision);
          throw new Error(`${error.message}\nEditor stack ${JSON.stringify(editorStack)}\nCommand Window pause revision ${mainRevision}`,
            { cause: error });
        }
        await editor.selectOption(frames, caller);
        await waitFrame('guiConsoleCaller');
        await main.waitVisible('#workspace [variable="gui_caller_local"]');
        await output('gui_caller_local + " Ω ž"', line => line.includes('10 Ω ž'));
        await output('gui_caller_local = 40', line => line === '40');
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'dbdown', input);
        await waitFrame('guiConsoleChild');
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'dbup', input);
        await waitFrame('guiConsoleCaller');
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'dbdown', input);
        await waitFrame('guiConsoleChild');

        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'dbstop if error', input);
        await editor.waitFor(() => win_editor.debugger_pane.view.state.pause_on_exceptions === 'uncaught', 'exception preference is applied');
        const status = await output('dbstatus', line => line.startsWith('{"breakpoints":'));
        assert.equal(JSON.parse(status).pause_on_exceptions, 'uncaught');
        const revision = await main.evaluate(() => win_main.debugger.state.revision);
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'dbstep in', input);
        await main.waitFor(revision => win_main.debug_paused && win_main.debugger.state.revision > revision,
          'the Command Window advances to a new pause', 10000, revision);
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'dbcont', input);
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the edited script finishes');
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(gui_console_debug_result !== 46) throw Error("The edited caller value did not reach the result");', 'gui-console-debug-result');
      } finally {
        await stopIfPaused(main);
        const restore = { all: 'dbstop if caught error', uncaught: 'dbstop if error', none: 'dbclear if error' };
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, restore[originalPreference]);
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'delete globalThis.guiConsoleChild; delete globalThis.guiConsoleCaller; delete globalThis.gui_console_debug_result;',
          'gui-console-debug-cleaned');
      }
    });
  }, { tags: ['gui', 'debugger-console-migration'], timeout_ms: 55000 });

  tests.add('Paused Command Window expressions see changing local values without a global eval binding', async function(assert) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const paused = { paused: true };
    const restoreEval = `if(globalThis.gui_eval_binding_descriptor) {
      Object.defineProperty(globalThis, 'eval', globalThis.gui_eval_binding_descriptor);
      delete globalThis.gui_eval_binding_descriptor;
    }`;
    const source = `globalThis.gui_eval_binding_descriptor = Object.getOwnPropertyDescriptor(globalThis, 'eval');
      try {
        if(!Reflect.deleteProperty(globalThis, 'eval')) throw Error('Cannot remove the global eval binding for this scenario');
        globalThis.gui_eval_binding_result = (function guiDebugDouble(input) {
          let gui_double_local = input + 1;
          debugger;
          gui_double_local *= 2;
          debugger;
          return gui_double_local;
        })(3);
      } finally { ${restoreEval} }`;

    try {
      let revision = await main.evaluate(() => win_main.debugger.state.revision);
      await command.submitCommand(main, source);
      for(const expected of [4, 8]) {
        revision = await main.waitFor(revision => win_main.debug_paused && win_main.debugger.state.revision > revision &&
          win_main.debugger.state.frames[0]?.name === 'guiDebugDouble' && win_main.debugger.state.revision,
        'the calculation pauses with the local value ' + expected, 10000, revision);
        await main.waitVisible('#workspace [variable="gui_double_local"]');
        await command.captureCommandOutput(async lines => {
          await command.submitCommand(main, 'typeof globalThis.eval + ":" + gui_double_local', paused);
          await assert.waitFor(() => lines.some(line => line.includes('undefined:' + expected)),
            'the paused expression reads the actual local value without eval');
        });
        await command.submitCommand(main, 'dbcont', paused);
      }
      await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the debugged calculation finishes');
      await command.runCommand(main, 'if(gui_eval_binding_result !== 8) throw Error("The debugged calculation changed after resuming");',
        'gui-debug-eval-result');
    } finally {
      await stopIfPaused(main);
      await command.runCommand(main, restoreEval + '\ndelete globalThis.gui_eval_binding_result;', 'gui-debug-eval-restored');
    }
  }, { tags: ['gui', 'debugger-lexical-scope'], timeout_ms: 50000 });

  tests.add('Command Window pause aliases expose the live scope and stoppoint aborts the command', async function(assert) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const variable = 'gui_pause_alias_value';
    try {
      for(const alias of ['pause', 'breakpoint', 'debug']) {
        await command.submitCommand(main, `var gui_pause_alias_result = (function guiPauseAlias() {
          let ${variable} = 1; ${alias}; ${variable} = 2; return ${variable};
        })();`);
        await main.waitFor(() => win_main.debug_paused, alias + ' pauses the Command Window');
        await main.waitVisible('#workspace [variable="' + variable + '"]');
        await command.captureCommandOutput(async lines => {
          await command.submitCommand(main, variable + ' + 100', { paused: true });
          await assert.waitFor(() => lines.includes('101'), alias + ' exposes the paused scope to the Command Window');
        });
        await command.submitCommand(main, 'dbcont', { paused: true });
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, alias + ' resumes execution');
        await command.runCommand(main, 'if(gui_pause_alias_result !== 2) throw Error("Pause alias did not continue");',
          'gui-alias-resumed-' + alias);
      }
      await command.captureCommandOutput(async lines => {
        await command.submitCommand(main,
          'gui_pause_alias_result = 3; disp("gui-stoppoint-reached"); stoppoint; gui_pause_alias_result = 4;');
        await assert.waitFor(() => lines.includes('gui-stoppoint-reached'), 'the Command Window reaches stoppoint');
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'stoppoint ends the evaluation');
      });
      await command.runCommand(main, 'if(gui_pause_alias_result !== 3) throw Error("Stoppoint ran the remaining statements");',
        'gui-stoppoint-verified');
    } finally {
      await stopIfPaused(main);
      await command.runCommand(main, 'delete globalThis.gui_pause_alias_result;', 'gui-pause-aliases-cleaned');
    }
  }, { tags: ['gui', 'debugger-console-migration', 'debugger-command-aliases'], timeout_ms: 45000 });

  tests.add('Native scope requests and replies that cross resume cannot replace the Workspace', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const delayed = fixtures['paused-scope-delay'];
    const reply = fixtures['native-scope-reply'];
    const source = 'function guiDelayedScope() {\n  let gui_stale_local = 7;\n  debugger;\n  return gui_stale_local;\n}\n' +
      'var gui_scope_global = guiDelayedScope();';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-expired-scope', source, async editor => {
      try {
        await runToPause(main, editor);
        await delayed.wait();
        const objectId = await main.evaluate(() => win_main.debugger.state.frames[0].scopes.find(scope => scope.type === 'local')?.object_id);
        assert.ok(objectId);
        await reply.arm(objectId);
        await main.evaluate(objectId => {
          globalThis.guiHeldNativeScope = win_main.platform.host.invoke('JSLAB_DEBUGGER', 'inspect_debug_object', { object_id: objectId });
        }, objectId);
        const properties = await assert.waitFor(reply.status, 'Chromium obtains the real properties before resume');
        assert.ok(properties.includes('gui_stale_local'));
        await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'dbcont', { paused: true });
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused &&
          !!document.querySelector('#workspace [variable="gui_scope_global"]'), 'the global Workspace returns after resume');
        const result = await delayed.release();
        assert.equal(result.success, false);
        assert.ok(/paused|expired/i.test(result.error), result.error);
        await reply.release();
        const expired = await main.evaluate(() => globalThis.guiHeldNativeScope);
        assert.equal(expired.success, false);
        assert.ok(/paused|expired/i.test(expired.error), expired.error);
        await main.waitVisible('#workspace [variable="gui_stale_local"]', false);
        await main.waitVisible('#workspace [variable="gui_scope_global"]');
      } finally {
        await reply.release();
        await main.evaluate(() => { delete globalThis.guiHeldNativeScope; });
        await stopIfPaused(main);
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'delete globalThis.guiDelayedScope; delete globalThis.gui_scope_global;', 'gui-expired-scope-cleaned');
      }
    });
  }, { tags: ['gui', 'debugger-console-migration'], gui_requires: ['native-debugger-scope-reads'],
    gui_overrides: ['paused-scope-delay', 'native-scope-reply'], timeout_ms: 45000 });
}
