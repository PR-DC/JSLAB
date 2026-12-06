/**
 * @file Simulate compilation controller tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { simulateMechanism, withSimulateAnimation, withSimulateProject } = require('../../../tester/fixtures/simulate');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  tests.add('Closing Simulate settles its real pending workspace request', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const requests = fixtures['simulate-request-observation'];
    const source = 'model ClosePendingBinding\n  parameter Real gain = 1;\n  Real x(start=1, fixed=true);\nequation\n  der(x)=-gain*x;\nend ClosePendingBinding;';
    const marker = 'simulate-test-closing-binding-pending';
    const expression = 'new Promise(resolve => { globalThis.gui_release_closing_binding = resolve; disp(' + JSON.stringify(marker) + '); })';
    const hostKey = 'jslab.gui.closedSimulateHost';
    await withSimulateProject(assert, 'ClosePendingBinding', source, open => open((editor, controls) => tester.captureCommandOutput(async lines => {
      const command = tester.runWorkspaceTest({
        name: 'closing the editor rejects the owning script and retires its binding',
        timeout_ms: 30000,
        fun: async function(assert) {
          try {
            const cancelled = jsl.inter.lang.currentString(675);
            await assert.rejects(() => simulate(undefined, { run: true }), error => error.message === cancelled);
          } finally {
            globalThis.gui_release_closing_binding?.(2);
            delete globalThis.gui_release_closing_binding;
          }
        }
      }, assert).then(() => null, error => error);
      try {
        const request = await assert.waitFor(async () => (await requests.status()).open[0],
          'the script is waiting for its real Simulate request');
        await assert.waitFor(() => lines.includes(marker), 'the live workspace binding starts and stays pending', 7000);
        await editor.waitFor(() => win_simulate.busy && win_simulate.automation_request?.compiling &&
          !win_simulate.compiler.worker, 'the pending request reaches binding resolution before compiler start');
        const unrelated = await editor.evaluate(async id => {
          const { host } = win_simulate.platform;
          const binding = await host.invoke('JSLAB_SIMULATE_RESOLVE', {
            request_id: id, expression: 'globalThis.gui_unrelated_binding_was_read = true'
          });
          const published = await host.invoke('JSLAB_SIMULATE_RESULT', {
            request_id: id, model_name: 'Unrelated request', result: { columns: ['time'], rows: [[0], [1]] }
          });
          return { binding: binding.success, published, active: win_simulate.automation_request?.compiling };
        }, request.id + '-unrelated');
        assert.deepEqual(unrelated, { binding: false, published: false, active: true });
        if(!globalThis.gui_desktop) {
          const listening = await main.evaluate(key => {
            const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
            const host = globalThis[Symbol.for(key)] = frame.win_simulate.platform.host;
            return { listeners: host._listeners.size, request: host._automation?.request_id };
          }, hostKey);
          assert.ok(listening.listeners > 0);
          assert.equal(listening.request, request.id);
        }
        await controls.requestClose();
        await controls.waitClosed();
        const error = await command;
        if(error) throw error;
        assert.equal((await requests.status()).open[0].result, false);
        if(!globalThis.gui_desktop) {
          const retired = await main.evaluate(key => {
            const host = globalThis[Symbol.for(key)];
            return { listeners: host._listeners.size, request: host._automation };
          }, hostKey);
          assert.deepEqual(retired, { listeners: 0, request: null });
        }
      } finally {
        if(!globalThis.gui_desktop) await main.evaluate(key => delete globalThis[Symbol.for(key)], hostKey);
      }
      await tester.runCommand(main, 'if(typeof gui_unrelated_binding_was_read !== "undefined") throw Error("The unrelated binding reached the workspace");',
        'simulate-close-command-window-ready');
    }, main)), {}, { parameter_bindings: [['gain', expression]] });
  }, { tags: ['gui', 'simulate', 'simulate-compiler-cancellation'], timeout_ms: 65000,
    gui_overrides: ['simulate-request-observation'] });

  tests.add('Ctrl+C cancels a pending workspace binding before the Simulate solver starts', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const requests = fixtures['simulate-request-observation'];
    const marker = 'simulate-test-workspace-binding-pending';
    const source = `model CancelledBinding
  parameter Real gain = 1;
  Real x(start=1, fixed=true);
equation
  der(x) = -gain*x;
end CancelledBinding;`;
    const expression = 'new Promise(() => disp(' + JSON.stringify(marker) + '))';
    await withSimulateProject(assert, 'CancelledBinding', source, open => open(async editor => {
      assert.equal(await editor.evaluate(() => Boolean(win_simulate.compiler.worker)), false);
      await tester.submitCommand(main, 'await simulate(undefined, {run:true});');
      const opening = await assert.waitFor(async () => (await requests.status()).open[0], 'the script requests a simulation');
      await editor.waitFor(() => win_simulate.busy && win_simulate.automation_request?.compiling,
        'the scripted simulation is preparing its compiler input');
      assert.equal(await editor.evaluate(() => Boolean(win_simulate.compiler.worker)), false);
      if(globalThis.gui_desktop) {
        await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
        await main.waitFor(() => document.hasFocus(), 'the Command Window has keyboard focus');
      } else {
        await main.click('[data-window-id="simulate-window"] .web-window-system-action[title-str="603"]');
      }
      try {
        await tester.interruptAtOutput(main, marker);
        await assert.waitFor(async () => {
          const state = await requests.status();
          return state.cancel.some(request => request.id === opening.id && request.result === true) &&
            state.open.some(request => request.id === opening.id && request.result === false);
        }, 'the interrupted workspace cancels its pending compilation request and the host settles it');
        await editor.waitFor(() => !win_simulate.busy && !win_simulate.automation_request,
          'the Simulate editor settles the cancelled compilation');
        const outcome = await editor.evaluate(() => ({
          cancelled: win_simulate.output.textContent.includes(language.currentString(675)),
          hasResult: Boolean(win_simulate.result),
          hasCompiler: Boolean(win_simulate.compiler.worker)
        }));
        assert.deepEqual(outcome, { cancelled: true, hasResult: false, hasCompiler: false });
        await tester.runCommand(main, '', 'simulate-test-command-window-ready');
      } finally {
        if(!globalThis.gui_desktop) await main.click('#simulate-menu');
      }
    }), {}, { parameter_bindings: [['gain', expression]] });
  }, { tags: ['gui', 'simulate', 'simulate-compiler-cancellation'], timeout_ms: 70000,
    gui_overrides: ['simulate-request-observation'] });

  tests.add('Simulate shares duplicate pending animation opens and can retry after a failure', async function(assert, fixtures) {
    const name = 'AnimationRetry';
    const button = '#simulate-animation';
    const error = 'Simulate test scene delivery failed';
    const { main } = gui_test_app;
    const retiredFrame = 'jslab.gui.retiredAnimationFrame';
    try {
      await withSimulateProject(assert, name, simulateMechanism(name), async open => {
        await open(async (editor, controls) => {
          await editor.click('#simulate-simulate');
          await editor.waitVisible(button + '[aria-disabled="false"]');
          let figuresBefore;
          await fixtures['simulate-scene-delivery'](async scene => {
            figuresBefore = (await scene.status()).figures;
            await editor.click(button);
            await assert.waitFor(async () => (await scene.status()).ready, 'the real scene is ready for delivery');
            await editor.click(button);
            assert.equal((await scene.status()).requests, 1);
            await scene.fail(error);
            await editor.waitFor(error => !win_simulate._animation_openings.size &&
              [...document.querySelectorAll('#simulate-output .error')].some(row => row.textContent.includes(error)),
            'the scene failure reaches the Simulate messages and releases the request', 10000, error);
            const failed = await scene.status();
            assert.equal(failed.requests, 1);
            assert.equal(failed.disposed, true);
            assert.deepEqual(failed.figures, figuresBefore);
          });

          await editor.click('#simulate-output-clear');
          await editor.click(button);
          await withSimulateAnimation(assert, name + '.jslmo', async animation => {
            const frames = await animation.evaluate(() => Number(document.querySelector('.ui-animation-slider').max));
            assert.ok(frames > 0);
          });
          await editor.waitFor(() => !win_simulate._animation_openings.size, 'the successful animation finishes opening');
          if(!globalThis.gui_desktop) {
            await main.evaluate(key => {
              globalThis[Symbol.for(key)] = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
            }, retiredFrame);
          }
          await fixtures['simulate-scene-delivery'](async scene => {
            await assert.waitFor(async () => {
              const { figures } = await scene.status();
              return figures.length === figuresBefore.length && figures.every((figure, index) => figure === figuresBefore[index]);
            }, 'closing the playback restores the original figure list');
            await editor.click(button);
            await assert.waitFor(async () => (await scene.status()).ready, 'the real animation scene is pending at close');
            assert.equal((await scene.status()).aborted, false);
            await controls.requestClose();
            await controls.waitClosed();
            await assert.waitFor(async () => (await scene.status()).aborted, 'closing Simulate aborts its pending animation');
            await scene.release();
            await assert.waitFor(async () => (await scene.status()).disposed, 'the late scene is released');
            assert.deepEqual((await scene.status()).figures, figuresBefore);
          });
        });
        if(!globalThis.gui_desktop) {
          await open(async () => {
            const replay = await main.evaluate(async key => {
              const frame = globalThis[Symbol.for(key)];
              const current = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
              return { replaced: frame !== current, published: Boolean(jslab_web._simulation_result),
                retiredRequest: await jslab_web.bridge.openSimulationAnimation({}, frame) };
            }, retiredFrame);
            assert.deepEqual(replay, { replaced: true, published: true, retiredRequest: false });
          });
        }
      }, { stop_time: 0.4, intervals: 20 });
    } finally {
      if(!globalThis.gui_desktop) await main.evaluate(key => delete globalThis[Symbol.for(key)], retiredFrame);
    }
  }, { tags: ['gui', 'simulate', 'simulate-animation-retry'], timeout_ms: 160000,
    gui_overrides: ['simulate-scene-delivery'], expected_runtime_errors: globalThis.gui_desktop ? [
      /^Error occurred in handler for 'JSLAB_SIMULATE_ANIMATION': Error: Simulate test scene delivery failed$/
    ] : [] });
}
