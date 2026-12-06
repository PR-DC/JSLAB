/**
 * @file JSLAB debugger controller tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_desktop) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  tests.add('Electron steps past runtime helpers and ignores an internal pause after completion', async function(assert, fixtures) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    const { isInternalDebugFrame } = require('../../other-shared/debugger-frames');
    await fixtures['native-app-shutdown'](async ({ main, nativeStep }) => {
      const status = () => nativeStep('status');
      const ready = () => main.evaluate(() => !win_main.evaluating && !win_main.debug_paused &&
        win_main.debugger.state.state === 'idle');
      const nextPause = revision => main.waitFor(revision => win_main.debug_paused &&
        win_main.debugger.state.revision > revision, 'the next visible pause stays in user code', 10000, revision);
      await nativeStep('arm');
      try {
        await tester.submitCommand(main, [
          'debugger;',
          'disp("gui-native-runtime-step");',
          'var guiNativeStepResult = 42;'
        ].join('\n'));
        await nextPause(-1);
        for(let i = 0; i < 2; i++) {
          const revision = await main.evaluate(() => win_main.debugger.state.revision);
          await tester.submitCommand(main, 'dbstep in', { paused: true });
          await nextPause(revision);
        }
        const stepping = (await status()).events;
        const helper = stepping.findIndex(event => event.frames?.[0]?.path.replaceAll('\\', '/').endsWith('/js/sandbox/basic.js'));
        assert.ok(helper >= 0, JSON.stringify(stepping));
        assert.ok(stepping[helper].frames.some(frame => !isInternalDebugFrame(frame)));
        assert.equal(stepping[helper + 1]?.method, 'Debugger.stepOut');
        const visible = await main.evaluate(() => win_main.debugger.state.frames[0]);
        assert.equal(isInternalDebugFrame(visible), false);
        await tester.submitCommand(main, 'dbstep in', { paused: true });
        await assert.waitFor(ready, 'stepping past the last user line finishes the command');
        const tail = (await status()).events.slice(stepping.length);
        const internallyPaused = tail.findIndex(event => event.frames?.length && event.frames.every(isInternalDebugFrame));
        assert.ok(internallyPaused >= 0, JSON.stringify(tail));
        assert.equal(tail[internallyPaused + 1]?.method, 'Debugger.resume');
        await tester.runCommand(main, 'if(guiNativeStepResult !== 42) throw Error("Step skipped the result");',
          'gui-native-step-completed');

        const earlier = (await status()).events.length;
        await nativeStep('pauseIdle');
        const retired = await assert.waitFor(async () => {
          const state = await status();
          return state.events.slice(earlier).some(event => event.method === 'Debugger.resumed') && state;
        }, 'Chromium resumes the internal pause after the previous command completed');
        const events = retired.events.slice(earlier);
        assert.deepEqual(events.map(event => event.method), ['Debugger.paused', 'Debugger.resume', 'Debugger.resumed']);
        assert.ok(events[0].frames.length > 0 && events[0].frames.every(isInternalDebugFrame));
        assert.equal(retired.state, 'idle');
        assert.equal(retired.frames, 0);
        assert.equal(retired.step, null);
        assert.equal(await ready(), true);
      } finally {
        await nativeStep('restore');
        if(await main.evaluate(() => win_main.debug_paused)) await tester.submitCommand(main, 'dbcont', { paused: true });
      }
    });
  }, { tags: ['gui', 'debugger', 'native-stepping'], gui_overrides: ['native-app-shutdown'], timeout_ms: 50000 });

  tests.add('Electron Ctrl+C waits for real pause and cleanup acknowledgements and stops paused execution', async function(assert, fixtures) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    await fixtures['native-app-shutdown'](async ({ main, nativeInterrupt, closeApplication, exited }) => {
      const debug = (method, args) => main.evaluate((method, args) => win_main.platform.host.invoke('JSLAB_DEBUGGER', method, args), method, args);
      const stop = () => main.press('c', 2);
      const state = () => nativeInterrupt('status');
      const ready = () => main.waitFor(() => !win_main.evaluating && !win_main.debug_paused &&
        win_main.debugger.state.state === 'idle', 'the Command Window is ready');
      await tester.runCommand(main, 'var guiNativeInterruptCleanups = 0; addForCleanup({}, () => guiNativeInterruptCleanups++);',
        'gui-native-idle-interrupt-ready');
      await nativeInterrupt('arm', 'hold');
      try {
        await stop();
        await assert.waitFor(async () => (await state()).pauseHeld, 'Chromium acknowledges the actual pause');
        await stop();
        await assert.waitFor(async () => (await state()).calls === 2, 'both real Ctrl+C requests reach the debugger');
        assert.equal((await state()).commands.includes('wake'), false);
        await nativeInterrupt('releasePause');
        const pending = await assert.waitFor(async () => {
          const snapshot = await state();
          return snapshot.cleanupHeld && snapshot;
        }, 'the actual sandbox cleanup completes while its acknowledgement is held');
        assert.equal(pending.state, 'stopping');
        assert.equal(pending.commands.filter(command => command === 'terminate').length, 1);
        assert.equal(pending.commands.filter(command => command === 'cleanup').length, 1);
        await nativeInterrupt('releaseCleanup');
        await ready();
        await tester.runCommand(main, 'if(guiNativeInterruptCleanups !== 1) throw Error("Idle cleanup did not run once");',
          'gui-native-interrupt-idle-verified');
      } finally {
        await nativeInterrupt('restore');
      }

      await tester.submitCommand(main, 'var guiPausedStop = 42; debugger; guiPausedStop = 99;');
      await main.waitFor(() => win_main.debug_paused, 'the live native command pauses');
      const value = await debug('evaluate_debug_expression', { expression: 'guiPausedStop' });
      assert.equal(value.value.value.value, 42);
      const mutation = await debug('evaluate_debug_expression', { expression: 'guiPausedStop = 77' });
      assert.ok(/side.effect/i.test(mutation.value.error), mutation.value.error);
      await nativeInterrupt('arm', 'observe');
      try {
        await stop();
        await ready();
        const stopped = await state();
        assert.deepEqual(stopped.commands, ['terminate', 'cleanup']);
        const expired = await debug('evaluate_debug_expression', { expression: 'guiPausedStop' });
        assert.deepEqual(expired, { success: false, error: 'Debugger is not paused.' });
        await tester.runCommand(main, 'if(guiPausedStop !== 42) throw Error("The stopped command resumed");',
          'gui-native-paused-stop-verified');
      } finally {
        await nativeInterrupt('restore');
      }
      await closeApplication();
      assert.deepEqual(await assert.waitFor(exited, 'the isolated application closes normally', 15000), { code: 0, signal: null });
    });
  }, { tags: ['gui', 'debugger', 'native-interrupt-acknowledgement'], gui_overrides: ['native-app-shutdown'], timeout_ms: 55000 });

  tests.add('Electron keeps a command stopped until recovery after real interruption cleanup fails', async function(assert, fixtures) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    await fixtures['native-app-shutdown'](async ({ main, nativeInterrupt, closeApplication, exited }) => {
      await nativeInterrupt('arm', 'fail');
      try {
        await tester.submitCommand(main, 'debugger;');
        await main.waitFor(() => win_main.debug_paused, 'the native command is paused');
        const paused = await nativeInterrupt('status');
        assert.ok(paused.execution);
        await main.press('c', 2);
        await main.waitFor(() => document.getElementById('command-window-messages').textContent.includes('GUI interruption cleanup failed'),
          'the real cleanup error reaches the Command Window');
        const stopped = await nativeInterrupt('status');
        assert.equal(stopped.state, 'stopping');
        assert.equal(stopped.execution, paused.execution);
        await main.evaluate(() => win_main.platform.host.send('SandboxWindow', 'eval-code', ['guiUnexpectedWhileStopping = true;']));
        await main.waitFor(() => document.getElementById('command-window-messages').textContent.includes('Sandbox execution is stopping.'),
          'the host rejects a new command while cleanup is incomplete');
        assert.equal(await nativeInterrupt('reset'), true);
        await assert.waitFor(async () => {
          const current = await nativeInterrupt('status');
          return current.replaced && !current.resetting;
        }, 'the replacement debugger becomes available', 15000);
        await main.waitFor(() => !win_main.evaluating && win_main.debugger.state.state === 'idle', 'the replacement workspace is ready');
        await tester.runCommand(main, 'if(6 * 7 !== 42) throw Error("The restored workspace is unavailable");', 'gui-failed-interrupt-recovered');
      } finally {
        await nativeInterrupt('restore');
      }
      await closeApplication();
      assert.deepEqual(await assert.waitFor(exited, 'the isolated application closes normally', 15000), { code: 0, signal: null });
    });
  }, { tags: ['gui', 'debugger', 'native-interrupt-acknowledgement'], gui_overrides: ['native-app-shutdown'], timeout_ms: 55000,
    expected_command_errors: [/^Error: GUI interruption cleanup failed(?:\r?\n|$)/] });

  for(const [name, liveEdit] of [
    ['Electron releases a pending source map when its workspace resets', false],
    ['Electron releases a live-edit source map when its workspace resets', true]
  ]) {
    tests.add(name, async function(assert, fixtures) {
      const fs = require('node:fs');
      const path = require('node:path');
      const tester = PRDC_JSLAB_GUI_TESTER;
      await fixtures['native-app-shutdown'](async ({ main, profile, nativeSourceMap, closeApplication, exited }) => {
        const file = path.join(profile, 'pending-source-map.jsl');
        fs.writeFileSync(file, 'function guiPendingSourceMap(value) { return value + 1; }');
        const run = 'await run(' + JSON.stringify(file) + ', undefined, true, true);';
        if(liveEdit) {
          await tester.runCommand(main, run, 'gui-source-map-script-loaded');
          await tester.submitCommand(main, 'debugger;');
          await main.waitFor(() => win_main.debug_paused, 'the native debugger pauses for the edit');
        }
        await nativeSourceMap('arm', file);
        try {
          if(liveEdit) {
            await main.evaluate(file => {
              globalThis.guiSourceMapEdit = { outcome: null };
              void win_main.platform.host.invoke('JSLAB_DEBUGGER', 'update_debug_script', {
                path: file, code: 'function guiPendingSourceMap(value) { return value + 2; }'
              }).then(outcome => { globalThis.guiSourceMapEdit.outcome = outcome; });
            }, file);
          } else {
            await tester.submitCommand(main, run);
          }
          await assert.waitFor(async () => {
            const status = await nativeSourceMap('status');
            if(status.holding) return true;
            if(!liveEdit) return false;
            const outcome = await main.evaluate(() => globalThis.guiSourceMapEdit.outcome);
            if(!outcome) return false;
            if(outcome.error === 'setScriptSource functionality no longer available') {
              assert.skip('This Electron build does not support Chromium live editing');
            }
            throw Error('Live edit did not reach source-map loading: ' + JSON.stringify(outcome));
          }, 'the real source-map consumer awaits delivery', 10000);
          assert.equal((await nativeSourceMap('status')).destroyed, 0);
          assert.equal(await nativeSourceMap('reset'), true);
          await assert.waitFor(async () => {
            const status = await nativeSourceMap('status');
            return status.closed && status.replaced && !status.resetting;
          }, 'the original debugger retires before the map arrives', 15000);
          await nativeSourceMap('release');
          await assert.waitFor(async () => (await nativeSourceMap('status')).destroyed === 1, 'the late consumer is destroyed exactly once');
          const retired = await nativeSourceMap('status');
          assert.equal(retired.sources, 0);
          assert.equal(retired.registrations, 0);
          if(liveEdit) {
            const outcome = await main.waitFor(() => globalThis.guiSourceMapEdit.outcome, 'the old live edit settles');
            assert.deepEqual(outcome, { success: false, error: 'Sandbox is closed.' });
          }
          await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the replacement Command Window is ready');
          await tester.runCommand(main, run + ' if(guiPendingSourceMap(41) !== 42) throw Error("The source cannot run after reset");',
            'gui-source-map-replacement-verified');
        } finally {
          await nativeSourceMap('restore');
          if(await main.evaluate(() => win_main.debug_paused)) await tester.submitCommand(main, 'dbcont', { paused: true });
        }
        await closeApplication();
        assert.deepEqual(await assert.waitFor(exited, 'the isolated application closes normally', 15000), { code: 0, signal: null });
      });
    }, { tags: ['gui', 'debugger', 'native-source-map-retirement'], gui_overrides: ['native-app-shutdown'], timeout_ms: 60000 });
  }

  tests.add('Concurrent source registration waits for one real Electron breakpoint binding', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const binding = fixtures['native-breakpoint-binding'];
    const source = 'var gui_binding_probe = 40;\ngui_binding_probe += 2;';
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-source-registration', source, async (editor, filename, surface) => {
      const marker = surface + ' .jslab-breakpoint-marker';
      const line = await editor.waitFor(surface => {
        const node = [...document.querySelectorAll(surface + ' .CodeMirror-linenumber')]
          .find(number => number.textContent === '2');
        if(!node) return;
        node.dataset.guiBindingLine = '2';
        return surface + ' [data-gui-binding-line="2"]';
      }, 'the breakpoint line is visible in the real Editor', 10000, surface);
      await editor.click(line);
      await editor.waitVisible(marker);
      await binding.arm(filename);
      try {
        await editor.click('#run-menu');
        await PRDC_JSLAB_GUI_TESTER.confirmScriptDirectory(main);
        const native = await assert.waitFor(async () => (await binding.status()).requests[0],
          'Chromium returns an actual breakpoint binding');
        assert.ok(native.id);
        await binding.duplicate();
        assert.deepEqual(await binding.status(), { requests: [native], duplicate_done: false });
        assert.equal(await main.evaluate(() => win_main.debug_paused), false);
        await binding.release();
        await assert.waitFor(async () => (await binding.status()).duplicate_done,
          'the second source registration completes with the first binding');
        await main.waitFor(filename => win_main.debug_paused &&
          win_main.debugger.state.frames[0]?.path === filename && win_main.debugger.state.frames[0]?.line === 2,
        'execution stops on the original line after binding', 10000, filename);
        assert.deepEqual((await binding.status()).requests, [native]);
        await editor.click(marker);
        await editor.waitVisible(marker, false);
        await editor.waitFor(() => !win_editor.debugger_toolbar.busy, 'the Editor finishes updating the breakpoint');
        await editor.click('#run-menu');
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the original script finishes');
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(gui_binding_probe !== 42) throw Error("The shared binding changed script execution");', 'gui-binding-probe-finished');
      } finally {
        await binding.release();
        if(await editor.evaluate(marker => Boolean(document.querySelector(marker)), marker)) await editor.click(marker);
        if(await main.evaluate(() => win_main.evaluating)) {
          await main.evaluate(() => { win_main.platform.host.send('SandboxWindow', 'interrupt-execution', true); });
          await main.waitFor(() => !win_main.evaluating, 'the debugger scenario leaves the workspace idle');
        }
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_binding_probe;', 'gui-binding-probe-cleared');
      }
    });
  }, { tags: ['gui', 'native-breakpoint-binding'], gui_overrides: ['native-breakpoint-binding'], timeout_ms: 40000 });

  tests.add('A real completion from an earlier Electron command cannot release a running command', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const { sandbox } = gui_desktop;
    const completion = fixtures['native-command-completion'];
    await completion.watch();
    try {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, '1 + 1;', 'gui-completion-first-command');
      const previous = await assert.waitFor(() => completion.captured(), 'the first command finishes with a native execution ID');
      assert.ok(previous.execution_id);
      await PRDC_JSLAB_GUI_TESTER.submitCommand(main,
        'await new Promise(resolve => { globalThis.gui_completion_release = resolve; });\ndisp("gui-completion-current-command");');
      await sandbox.waitFor(() => typeof jsl.context.gui_completion_release === 'function', 'the next real command is waiting');
      const current = await main.waitFor(() => win_main.evaluating && win_main.debugger.state.execution_id,
        'the Main Window tracks the running command');
      assert.notEqual(current, previous.execution_id);
      await completion.replay();
      const status = await main.evaluate(() => ({ evaluating: win_main.evaluating, execution_id: win_main.debugger.state.execution_id }));
      assert.deepEqual(status, { evaluating: true, execution_id: current });
    } finally {
      await sandbox.evaluate(() => { jsl.context.gui_completion_release?.(); });
      await main.waitFor(() => !win_main.evaluating && win_main.debugger.state.state === 'idle', 'native command processing is idle');
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_completion_release;', 'gui-completion-probe-cleared');
    }
  }, { tags: ['gui', 'native-command-completion'], gui_overrides: ['native-command-completion'], timeout_ms: 35000 });
}
