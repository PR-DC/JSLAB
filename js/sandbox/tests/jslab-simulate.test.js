/**
 * @file Simulate animation lifecycle tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  const { simulateMechanism, withSimulateAnimation, withSimulateProject } = require('../../../tester/fixtures/simulate');
  tests.add('Web Ctrl+C retires Simulate value loading before sending options or evaluating a binding', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const values = fixtures['simulate-value-delivery'];
    const requests = fixtures['simulate-request-observation'];
    const model = 'CancelledValueLoading';
    const source = [
      'model ' + model, '  parameter Real gain = 1;', '  Real x(start=1, fixed=true);',
      'equation', '  der(x)=-gain*x;', 'end ' + model + ';'
    ].join('\n');
    const minimize = async () => {
      if(!await main.evaluate(() => jslab_web.window_manager.windows.get('simulate-window')?.minimized)) {
        await main.click('[data-window-id="simulate-window"] .web-window-system-action[title-str="603"]');
      }
    };
    await withSimulateProject(assert, model, source, open => open(async editor => {
      try {
        await minimize();
        const options = 'gui-simulate-options-converter-held';
        await values.hold(options);
        await tester.submitCommand(main, 'await simulate(undefined, { run: true, parameters: { gain: 3 } });');
        await tester.interruptAtOutput(main, options);
        await values.release('The retired GUI option conversion rejected');
        assert.deepEqual(await requests.status(), { open: [], cancel: [] });
        assert.equal(await editor.evaluate(() => Boolean(win_simulate.compiler.worker || win_simulate.result)), false);

        const binding = 'gui-simulate-binding-converter-held';
        await values.hold(binding);
        await tester.submitCommand(main, 'await simulate(undefined, { run: true });');
        const opening = await assert.waitFor(async () => (await requests.status()).open[0],
          'the real Simulate request reaches its host before binding conversion');
        await editor.waitFor(() => win_simulate.automation_request?.compiling && !win_simulate.compiler.worker,
          'the real Simulate request is waiting for the workspace binding');
        await minimize();
        await tester.interruptAtOutput(main, binding);
        await values.release(null);
        const cancelled = await assert.waitFor(async () => {
          const state = await requests.status();
          return state.open[0]?.result === false && state.cancel[0]?.result === true ? state : false;
        }, 'the host settles the interrupted request and accepts its cancellation');
        assert.deepEqual(cancelled, { open: [{ id: opening.id, result: false }], cancel: [{ id: opening.id, result: true }] });
        const replay = await editor.evaluate(id => {
          const { host } = win_simulate.platform;
          return host.invoke('JSLAB_SIMULATE_ANIMATION', { request_id: id });
        }, opening.id);
        assert.equal(replay, false);

        await tester.runWorkspaceTest({
          name: 'retry the real solve and evaluate only the current binding',
          timeout_ms: 70000,
          fun: async function(assert, model) {
            assert.equal(globalThis.gui_simulate_binding_reads, undefined);
            assert.equal((await simulate(undefined, { run: true })).success, true);
            assert.equal(gui_simulate_binding_reads, 1);
            assert.equal(simulation.model, model);
            assert.approx(simulation.get('x').at(-1), Math.exp(-2), 1e-5);
          }
        }, assert, model);
      } finally {
        if(await main.evaluate(() => win_main.evaluating)) {
          await minimize();
          await main.evaluate(() => win_main.command_window.code_input.focus());
          await main.press('c', 2);
          await main.waitFor(() => !win_main.evaluating, 'the unfinished Simulate command is interrupted');
        }
        await values.release(null);
        await tester.runCommand(main, 'delete globalThis.gui_simulate_binding_reads;', 'gui-simulate-value-loading-cleaned');
        if(await main.evaluate(() => jslab_web.window_manager.windows.get('simulate-window')?.minimized)) {
          await main.click('#simulate-menu');
        }
      }
    }), { start_time: 0, stop_time: 1, intervals: 20, tolerance: 1e-7 }, {
      parameter_bindings: [['gain', '(globalThis.gui_simulate_binding_reads = (globalThis.gui_simulate_binding_reads || 0) + 1, 2)']]
    });
  }, { tags: ['gui', 'simulate', 'simulate-value-cancellation'], gui_requires: ['simulate-async-values'],
    gui_overrides: ['simulate-request-observation', 'simulate-value-delivery'], timeout_ms: 120000 });

  tests.add('Closing a Simulate figure during plot setup releases its scene and preserves an unrelated figure', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const survivor = 812;
    const native = Boolean(globalThis.gui_desktop);
    const window = wid => '[data-window-id=' + JSON.stringify(String(wid)) + ']';
    const model = 'AnimationPendingPlot';
    await withSimulateProject(assert, model, simulateMechanism(model), open => open(async editor => {
      const independent = await tester.runWorkspaceTest({
        name: 'open a real independent figure before playback',
        web_ui_workspace: !native,
        return_value: true,
        fun: async function(assert, fid) {
          jsl.inter.figures.figure(fid);
          const figure = jsl.inter.figures.getFigure(fid);
          await figure.ready;
          return figure.wid;
        }
      }, assert, survivor);
      try {
        if(!native) await main.click(window(independent) + ' .web-window-system-action[title-str="603"]');
        await editor.click('#simulate-simulate');
        await editor.waitVisible('#simulate-animation[aria-disabled="false"]');
        await fixtures['simulate-scene-delivery'](async scene => {
          const original = (await scene.status()).figures;
          assert.ok(original.includes(String(survivor)));
          await editor.click('#simulate-animation');
          const pending = await assert.waitFor(async () => (await scene.status()).plot,
            'the real animation figure renders while its playback setup waits', 30000);
          assert.equal((await scene.status()).disposed, false);
          await editor.waitFor(() => win_simulate._animation_openings.size === 1,
            'Simulate is waiting for the animation figure to finish opening');
          if(native) {
            await tester.runCommand(main, 'await close(' + pending.fid + ');', 'gui-simulate-pending-figure-closed');
          } else {
            await main.click(window(pending.wid) + ' .web-window-system-action.close');
          }
          await assert.waitFor(async () => (await scene.status()).disposed, 'closing the figure disposes its live scene');
          await editor.waitFor(() => win_simulate._animation_openings.size === 0,
            'closing the figure settles its pending animation setup');
          assert.deepEqual((await scene.status()).figures, original);
          await scene.release();
          assert.deepEqual((await scene.status()).figures, original);
        }, { holdPlot: true });
      } finally {
        await tester.runWorkspaceTest({
          name: 'close the independent figure',
          web_ui_workspace: !native,
          fun: async function(assert, fid) { await close(fid); }
        }, assert, survivor);
      }
    }), { stop_time: 0.4, intervals: 20 });
  }, { tags: ['gui', 'simulate', 'simulate-animation-cancellation'], gui_overrides: ['simulate-scene-delivery'], timeout_ms: 130000 });

  tests.add('Ctrl+C disposes a late scene from a cancelled Simulate script and rejects another animation for it', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const requests = fixtures['simulate-request-observation'];
    const name = 'AnimationCancelledScript';
    const marker = 'gui-simulate-script-scene-pending';
    const native = Boolean(globalThis.gui_desktop);
    const focusCommandWindow = async () => {
      if(native) {
        await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
        await main.waitFor(() => document.hasFocus(), 'the Command Window receives interruption');
      } else if(!await main.evaluate(() => jslab_web.window_manager.windows.get('simulate-window')?.minimized)) {
        await main.click('[data-window-id="simulate-window"] .web-window-system-action[title-str="603"]');
      }
    };
    await withSimulateProject(assert, name, simulateMechanism(name), open => open(async editor => {
      try {
        await fixtures['simulate-scene-delivery'](async scene => {
          const before = (await scene.status()).figures;
          try {
            await tester.submitCommand(main, 'disp(' + JSON.stringify(marker) + '); ' +
              'await simulate(undefined, { run: true, animation: { play: false } });');
            const request = await assert.waitFor(async () => (await requests.status()).open[0],
              'the script owns a Simulate request');
            await assert.waitFor(async () => (await scene.status()).ready, 'the compiled script loads its real animation scene', 90000);
            const pending = await scene.status();
            assert.equal(pending.aborted, false);
            assert.deepEqual(pending.figures, before);
            await focusCommandWindow();
            await tester.interruptAtOutput(main, marker);
            let cancellation;
            try {
              await assert.waitFor(async () => {
                const status = await requests.status();
                cancellation = {
                  scene: await scene.status(),
                  cancel: status.cancel.find(item => item.id === request.id),
                  open: status.open.find(item => item.id === request.id)
                };
                return cancellation.scene.aborted && cancellation.open?.result === false;
              }, 'the host and pending scene settle the interrupted request');
            } catch(error) {
              throw new Error(error.message + '\n' + JSON.stringify(cancellation), { cause: error });
            }
            const replay = await editor.evaluate(id => win_simulate.platform.host.invoke(
              'JSLAB_SIMULATE_ANIMATION', { request_id: id }), request.id);
            assert.equal(replay, false);
            assert.equal((await scene.status()).requests, 1);
            await scene.release();
            await assert.waitFor(async () => (await scene.status()).disposed, 'the late scene releases its native resources');
            assert.deepEqual((await scene.status()).figures, before);
            await tester.runCommand(main, '', 'gui-simulate-cancelled-script-finished');
          } finally {
            if(await main.evaluate(() => win_main.evaluating)) {
              await focusCommandWindow();
              await tester.interruptAtOutput(main, marker);
            }
          }
        });
      } finally {
        if(!native && await main.evaluate(() => jslab_web.window_manager.windows.get('simulate-window')?.minimized)) {
          await main.click('#simulate-menu');
        }
      }
    }), { stop_time: 0.4, intervals: 20 });
  }, { tags: ['gui', 'simulate', 'simulate-animation-cancellation'],
    gui_overrides: ['simulate-scene-delivery', 'simulate-request-observation'], timeout_ms: 130000 });
  tests.add('A retained Simulate export snapshot releases its meshes when the figure closes', async function(assert, fixtures) {
    const name = 'AnimationExportCleanup';
    await withSimulateProject(assert, name, simulateMechanism(name), open => open(async editor => {
      await editor.click('#simulate-simulate');
      await editor.waitVisible('#simulate-animation[aria-disabled="false"]');
      await fixtures['simulate-scene-delivery'](async scene => {
        const { figures } = await scene.status();
        await editor.click('#simulate-animation');
        await assert.waitFor(async () => (await scene.status()).ready, 'the compiled model creates its real rigid scene');
        await scene.release();
        await withSimulateAnimation(assert, name + '.jslmo', async (_surface, animation) => {
          const meshes = await scene.retainSnapshot(animation.wid);
          assert.ok(meshes.length > 0);
          assert.ok(meshes.every(mesh => mesh.id && mesh.vertices > 0));
          assert.equal((await scene.status()).disposed, false);
        });
        await assert.waitFor(async () => (await scene.status()).disposed, 'closing the figure disposes its rigid scene');
        assert.deepEqual(await scene.readRetainedSnapshot(), []);
        assert.deepEqual((await scene.status()).figures, figures);
      });
    }), { stop_time: 0.4, intervals: 20 });
  }, { tags: ['gui', 'simulate', 'simulate-animation-cancellation'], gui_overrides: ['simulate-scene-delivery'], timeout_ms: 130000 });
  tests.add('Simulate coalesces camera drags and retires playback when the figure closes', async function(assert, fixtures) {
    const name = 'AnimationCameraCleanup';
    const plot = '#figure-content .plot-cont';
    const shift = { modifiers: 8 };
    await withSimulateProject(assert, name, simulateMechanism(name), open => open(async editor => {
      await editor.click('#simulate-simulate');
      await editor.waitVisible('#simulate-animation[aria-disabled="false"]');
      const metadata = await editor.evaluate(() => ({ names: win_simulate.result.columns, units: win_simulate.result.units || {} }));
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the compiled mechanism publishes its workspace variables and animation scene',
        fun: function(assert, name, metadata) {
          assert.equal(simulation.model, name);
          assert.ok(simulation.names.includes('time'));
          assert.ok(simulation.names.length > 7);
          assert.deepEqual(simulation.names, metadata.names);
          assert.equal(simulation.get('time'), simulation.time);
          assert.deepEqual(simulation.units, metadata.units);
          assert.ok(simulation.time.every(Number.isFinite));
          assert.approx(simulation.time.at(-1), 0.4, 1e-6);
          assert.ok(/<shape\b/.test(simulation.scene.xml));
          const animation = jsl.inter.env._simulateAnimationData({});
          assert.equal(animation.xml, simulation.scene.xml);
          assert.equal(animation.variables, simulation.variables);
          assert.equal(animation.length, simulation.time.length);
          const scene = simulation.scene;
          try {
            simulation.scene = null;
            assert.equal(jsl.inter.env._simulateAnimationData({}), null);
          } finally {
            simulation.scene = scene;
          }
        }
      }, assert, name, metadata);
      await fixtures['simulate-scene-delivery'](async scene => {
        const { figures } = await scene.status();
        await editor.click('#simulate-animation');
        await assert.waitFor(async () => (await scene.status()).ready, 'the real scene is ready for playback');
        await scene.release();
        await withSimulateAnimation(assert, name + '.jslmo', async (surface, animation) => {
          await surface.waitFor(() => window.plot?.plot_cont?._fullLayout?.scene?.aspectmode === 'manual',
            'the 3D camera completes its initial layout');
          const before = await scene.watchCamera(animation.wid);
          const axes = ['x', 'y', 'z'];
          await scene.includeManagedCameraState();
          await surface.withPointerDrag(plot, async move => {
            assert.deepEqual(await scene.moveCameraInOneFrame([5, 10, 20]), before);
            const after = await assert.waitFor(async () => {
              const current = await scene.cameraPosition();
              return axes.some(axis => current.center[axis] !== before.center[axis]) && current;
            }, 'the scheduled frame changes the camera');
            const radius = Math.hypot(...axes.map(axis => before.eye[axis] - before.center[axis]));
            const distance = Math.hypot(...axes.map(axis => after.center[axis] - before.center[axis]));
            assert.approx(distance, 40 * radius / before.height, 1e-8);

            await scene.deliverLostCameraCapture();
            await move(30, 0);
            await surface.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            assert.deepEqual(await scene.cameraPosition(), after);
          }, shift);
          await scene.removeManagedCameraState();

          const layout = () => surface.evaluate(() => {
            const { aspectratio, camera } = window.plot.plot_cont._fullLayout.scene;
            return { scale: aspectratio.x, projection: camera.projection.type };
          });
          const initial = await layout();
          assert.equal(initial.projection, 'orthographic');
          await surface.scroll(plot, -480);
          const zoomed = await assert.waitFor(async () => {
            const current = await layout();
            return current.scale > initial.scale && current;
          }, 'wheel zoom increases the orthographic layout scale');
          assert.approx(zoomed.scale / initial.scale, Math.exp(0.18), 1e-5);
          await surface.scroll(plot, 480);
          await assert.waitFor(async () => Math.abs((await layout()).scale - initial.scale) < 1e-6,
            'opposite wheel input restores the displayed scale');

          await surface.selectOption('.ui-animation-speed', '0.25');
          if(!(await scene.cameraStatus()).playing) await surface.click('.ui-animation-play');
          assert.equal((await scene.cameraStatus()).playing, true);
        });
        await assert.waitFor(async () => (await scene.status()).disposed, 'closing the playing figure disposes the scene');
        const closed = await scene.cameraStatus();
        assert.deepEqual(closed, { playing: false, disposed: true });
        assert.deepEqual(await scene.deliverLatePlayback(), closed);
        assert.deepEqual((await scene.status()).figures, figures);
      });
    }), { stop_time: 0.4, intervals: 20 });
  }, { tags: ['gui', 'simulate', 'simulate-animation-cancellation'], gui_overrides: ['simulate-scene-delivery'], timeout_ms: 130000 });
  tests.add('Unloading a Simulate figure renderer releases its camera listener and scene', async function(assert, fixtures) {
    const name = 'AnimationRendererCleanup';
    await withSimulateProject(assert, name, simulateMechanism(name), open => open(async editor => {
      await editor.click('#simulate-simulate');
      await editor.waitVisible('#simulate-animation[aria-disabled="false"]');
      await fixtures['simulate-scene-delivery'](async scene => {
        const { figures } = await scene.status();
        await editor.click('#simulate-animation');
        await assert.waitFor(async () => (await scene.status()).ready, 'the real animation scene is ready');
        await scene.release();
        await withSimulateAnimation(assert, name + '.jslmo', async (surface, animation) => {
          await scene.watchCamera(animation.wid);
          const listeners = await scene.cameraRelayoutListeners();
          assert.ok(listeners > 0);
          await surface.evaluate(() => {
            dispatchEvent(new Event('resize'));
            location.replace('about:blank');
          });
          await surface.waitFor(() => location.href === 'about:blank', 'the displayed figure document is unloaded');
          await assert.waitFor(async () => (await scene.status()).disposed, 'unloading the figure document releases the scene');
          assert.ok(await scene.cameraRelayoutListeners() < listeners);
          const closed = await scene.cameraStatus();
          assert.deepEqual(closed, { playing: false, disposed: true });
          assert.deepEqual(await scene.deliverLatePlayback(), closed);
        });
        assert.deepEqual((await scene.status()).figures, figures);
      });
    }), { stop_time: 0.4, intervals: 20 });
  }, { tags: ['gui', 'simulate', 'simulate-animation-cancellation'], gui_overrides: ['simulate-scene-delivery'], timeout_ms: 130000 });
}
