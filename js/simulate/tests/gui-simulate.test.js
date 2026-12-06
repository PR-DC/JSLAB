/**
 * @file Simulate Modelica GUI interaction tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const fs = require('node:fs');
const path = require('node:path');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const { simulateMechanism, withSimulateAnimation, withSimulateEditor, withSimulateProject } = require('../../../tester/fixtures/simulate');
var tests = new PRDC_JSLAB_TESTS();

/** Selects the language through the visible Main window settings. */
async function selectMainLanguage(main, selected) {
  await main.click('#settings-menu');
  await main.selectOption('#settings-container .set-language', selected);
  await main.click('#settings-close');
  await main.waitVisible('#settings-container', false);
}

/** Applies the language through the main window while keeping the Simulate project open. */
async function setSimulateLanguage(editor, selected) {
  const { main } = gui_test_app;
  if(await main.evaluate(() => language.lang) === selected) return;
  if(globalThis.gui_desktop) {
    await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
  } else {
    await main.click('[data-window-id="simulate-window"] .web-window-system-action[title-str="603"]');
  }
  try {
    await selectMainLanguage(main, selected);
  } finally {
    await main.click('#simulate-menu');
  }
  await editor.waitFor(selected => language.lang === selected, 'Simulate receives the selected interface language', 10000, selected);
}

/** Builds a library folder for selection through the real file input. */
async function writeLibraryInputFolder(files, folder, assets) {
  await Promise.all(Object.entries(assets).map(([name, data]) => files.write(folder + '/' + name, data)));
  return files.directory(folder);
}

if(globalThis.gui_test_app) {
  tests.add('Closing Simulate during a workspace solve settles the pending command', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const name = 'RetiredWorkspaceSolve';
    const model = 'model ' + name + '\n  Real x(start=1, fixed=true);\nequation\n  der(x)=-x;\nend ' + name + ';';
    const requests = fixtures['simulate-request-observation'];
    const expected = await main.evaluate(() => language.currentString(675));
    await withSimulateProject(assert, name, model, async (open, file) => {
      await open(async (editor, { requestClose, waitClosed }) => {
        await editor.click('#simulate-check');
        await editor.waitFor(() => !win_simulate.busy && !!win_simulate.compiler.worker,
          'the real Simulate compiler is ready for workspace requests', 90000);
        await fixtures['simulate-worker-reply'](editor, { command: 'compile', request: { action: 'simulate' } }, async gate => {
          const running = tester.runWorkspaceTest({
            name: 'wait for a workspace solve whose editor closes', return_value: true, timeout_ms: 100000,
            fun: async function(assert) {
              try {
                await simulate(undefined, { run: true });
                return { success: true };
              } catch(error) {
                return { success: false, error: error.message };
              }
            }
          }, assert);
          void running.catch(() => {});
          try {
            const reply = await assert.waitFor(gate.ready, 'the real workspace solver reply is held', 90000);
            assert.equal(reply.success, true);
            const current = (await requests.status()).open.at(-1);
            assert.ok(current.id);
            if(globalThis.gui_desktop) {
              const id = await editor.evaluate(() => win_simulate.automation_request.id);
              await requests.sendForeignReply(id);
              assert.deepEqual((await requests.status()).open.at(-1), current);
              assert.equal(await main.evaluate(() => win_main.evaluating), true);
            }
            await requestClose();
            await waitClosed();
            const result = await running;
            assert.equal(result.success, false);
            assert.ok([expected, 'Solver stopped.'].includes(result.error), result.error);
            assert.deepEqual((await requests.status()).open.at(-1), { id: current.id, result: false });
          } finally {
            await gate.release();
            await running;
          }
        });
      });
      await withSimulateEditor(assert, async editor => {
        assert.equal(await editor.evaluate(() => win_simulate.model?.name), name);
      }, () => tester.runWorkspaceTest({
        name: 'the workspace opens a replacement Simulate editor after the cancelled solve', timeout_ms: 60000,
        fun: async function(assert, file, name) {
          const result = await simulate(file);
          assert.equal(result.success, true);
          assert.equal(result.model, name);
        }
      }, assert, file, name));
    }, { stop_time: 0.1, intervals: 5 });
  }, { tags: ['gui', 'simulate', 'simulate-workspace-retirement'],
    gui_overrides: ['simulate-worker-reply', 'simulate-request-observation'], timeout_ms: 225000 });

  if(globalThis.gui_desktop) {
    tests.add('Retiring the Electron workspace cancels its real pending Simulate solve before relaunch', async function(assert, fixtures) {
      const tester = PRDC_JSLAB_GUI_TESTER;
      await fixtures['native-app-shutdown'](async ({ main, profile, withWindow, watchSimulateRetirement, withRelaunchedWindow, exited }) => {
        const filename = path.join(profile, 'RetiredSolve.jslmo');
        const recordPath = path.join(profile, 'simulate-workspace-retirement.json');
        fs.writeFileSync(filename, JSON.stringify({ format: 'JSLAB Simulate', version: 1,
          source: 'model RetiredSolve\n  Real x(start=1, fixed=true);\nequation\n  der(x) = -x;\nend RetiredSolve;',
          simulation: { stop_time: 0.1, intervals: 5 } }));
        await tester.runCommand(main, `await simulate(${JSON.stringify(filename)});`, 'gui-native-retirement-model-opened');
        await withWindow('simulate', async editor => {
          await editor.waitFor(() => win_simulate.model?.name === 'RetiredSolve' && !win_simulate.busy,
            'the isolated Simulate window loads its real project');
          await editor.click('#simulate-check');
          await editor.waitFor(() => !win_simulate.busy && !!win_simulate.compiler.worker, 'the real compiler is ready', 90000);
          await fixtures['simulate-worker-reply'](editor, { command: 'compile', request: { action: 'simulate' } }, async gate => {
            await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
            await main.waitFor(() => document.hasFocus(), 'the isolated Command Window can start the solve');
            await tester.submitCommand(main, 'await simulate(undefined, { run: true });');
            const reply = await assert.waitFor(gate.ready, 'the workspace solve reaches the real solver reply boundary', 90000);
            assert.equal(reply.success, true);
            await watchSimulateRetirement();
            await withWindow('sandbox', sandbox => tester.duringManagedClose(sandbox, sandbox,
              () => sandbox.evaluate(() => { process.crash(); })));
            assert.deepEqual(await assert.waitFor(exited, 'the isolated app exits after the workspace renderer loss', 20000),
              { code: 1, signal: null });
          });
        });
        const { request, cancelled, pending } = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
        assert.ok(request > 0);
        assert.deepEqual(cancelled, [request]);
        assert.equal(pending, 0);
        await withRelaunchedWindow(main => tester.runCommand(main,
          'if(6 * 7 !== 42) throw Error("The replacement workspace could not evaluate");', 'gui-retired-solver-workspace-relaunched'));
      });
    }, { tags: ['gui', 'simulate', 'simulate-workspace-retirement'],
      gui_overrides: ['native-app-shutdown', 'simulate-worker-reply'], timeout_ms: 175000,
      expected_runtime_errors: [/^\[CODE-1\] Render gone error: Sandbox window render gone error:\{\} \{"reason":"crashed","exitCode":-?\d+\}$/] });
  }

  tests.add('Simulate shows a localized diagnostic from the real compiler', async function(assert) {
    const requestStart = globalThis.gui_requests?.length;
    const source = 'model CompilerDiagnostic\n  Real x;\nequation\n  x = missingValue;\nend CompilerDiagnostic;\n';
    await withSimulateProject(assert, 'CompilerDiagnostic', source, open => open(async editor => {
      const original = await editor.evaluate(() => language.lang);
      try {
        await setSimulateLanguage(editor, 'rsc');
        await editor.click('#simulate-check');
        const diagnostic = await editor.waitFor(() => {
          const output = document.querySelector('#simulate-output');
          const row = output.querySelector('.error .simulate-output-text');
          if(win_simulate.busy || !row) return false;
          return { message: row.textContent, messages: output.textContent,
            consoleOpen: !document.getElementById('simulate-console').classList.contains('collapsed'),
            statusActive: document.getElementById('simulate-compiler-status').classList.contains('active') };
        }, 'the genuine compiler diagnostic is visible after checking the model', 120000);
        assert.ok(diagnostic.message.includes('Грешка') && diagnostic.message.includes('missingValue'), diagnostic.message);
        assert.equal(diagnostic.consoleOpen, true);
        assert.equal(diagnostic.statusActive, false);
        assert.ok(!diagnostic.messages.includes('index.json'), diagnostic.messages);
      } finally {
        await setSimulateLanguage(editor, original);
      }
    }));
    if(requestStart !== undefined) {
      assert.deepEqual(gui_requests.slice(requestStart).filter(url => /\/packages\/[^/?]+\.zip/.test(url)), []);
    }
  }, { tags: ['gui', 'simulate', 'simulate-compiler-diagnostic'], timeout_ms: 150000 });

  tests.add('Simulate checks, builds, cancels and solves a mechanism with manual and scripted playback', async function(assert, fixtures) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    const { main } = gui_test_app;
    const name = 'GuiCompilerMechanism';
    const title = name + '.jslmo';
    const source = simulateMechanism(name);
    await withSimulateProject(assert, name, source, async open => {
      await open(async editor => {
        for(const action of ['check', 'build', 'simulate']) {
          if(action === 'simulate') {
            const sampleCount = () => editor.evaluate(() => win_simulate.result?.data?.time?.length ?? 0);
            const beforeCancel = await sampleCount();
            await fixtures['simulate-worker-reply'](editor, { command: 'compile', request: { action } }, async gate => {
              await editor.click('#simulate-simulate');
              await editor.waitVisible('#simulate-simulate.running');
              await assert.waitFor(gate.ready, 'the real solver replies before the user stops the operation', 100000);
              await editor.click('#simulate-simulate.running');
              await editor.waitFor(() => !win_simulate.busy && !win_simulate.compiler.worker,
                'Stop cancels the pending request and closes the compiler worker');
              assert.equal(await editor.evaluate(() => win_simulate.output.textContent.includes(language.currentString(675))), true);
              assert.equal(await sampleCount(), beforeCancel, 'cancelled solve does not replace the existing result');
            });
          }
          await editor.click('#simulate-' + action);
          await editor.waitFor(() => !win_simulate.busy && win_simulate.output.querySelector('.simulate-output-message'),
            'the real compiler finishes ' + action, 100000);
          const status = await editor.evaluate(() => ({
            text: win_simulate.output.textContent,
            error: Boolean(win_simulate.output.querySelector('.error')),
            consoleOpen: !document.querySelector('#simulate-console').classList.contains('collapsed'),
            active: document.querySelector('#simulate-compiler-status').classList.contains('active')
          }));
          assert.ok(status.text.trim() && status.consoleOpen && !status.error && !status.active, JSON.stringify(status));
        }
        await tester.runWorkspaceTest({
          name: 'verify the toolbar solver publishes motion to the Command Window workspace',
          fun: function(assert, name) {
            const angle = simulation.get('pivot.phi');
            assert.equal(simulation.model, name);
            assert.ok(angle.length > 1 && angle.every(Number.isFinite) && Math.abs(angle.at(-1) - angle[0]) > 1e-4);
          }
        }, assert, name);
        await editor.waitVisible('#simulate-animation[aria-disabled="false"]');
        await editor.click('#simulate-animation');
        await withSimulateAnimation(assert, title, async surface => {
          await surface.click('.ui-animation-slider');
          await surface.press('End');
          const position = await surface.evaluate(() => {
            const slider = document.querySelector('.ui-animation-slider');
            return { value: Number(slider.value), max: Number(slider.max) };
          });
          assert.ok(position.max > 0 && position.value === position.max, JSON.stringify(position));
        });
        await fixtures['simulate-scene-delivery'](async scene => {
          const before = (await scene.status()).figures;
          await editor.click('#simulate-animation');
          await assert.waitFor(async () => (await scene.status()).ready, 'the real scene waits before reaching the animation');
          const observation = 'jslab.gui.simulateAnimationReply';
          await editor.waitFor(key => {
            const opening = win_simulate._animation_openings.get(win_simulate.result)?.get(undefined);
            if(!opening) return false;
            const reply = globalThis[Symbol.for(key)] = {};
            opening.then(value => { reply.settled = { value }; }, error => { reply.settled = { error: String(error) }; });
            return true;
          }, 'the cancellation observer is attached to the pending animation', 5000, observation);
          try {
            await tester.runCommand(main, 'jsl.clear();', 'simulation-animation-workspace-cleared');
            const reply = await editor.waitFor(key => globalThis[Symbol.for(key)]?.settled,
              'the observed animation request settles upon workspace clear', 10000, observation);
            assert.deepEqual(reply, { value: false });
          } finally {
            await editor.evaluate(key => { delete globalThis[Symbol.for(key)]; }, observation);
          }
          await editor.waitFor(() => !win_simulate._animation_openings.size, 'Simulate receives the cancellation reply');
          assert.equal((await scene.status()).aborted, true);
          await scene.release();
          await assert.waitFor(async () => (await scene.status()).disposed, 'the delayed native scene is disposed');
          assert.deepEqual((await scene.status()).figures, before);
        });
        try {
          await tester.runWorkspaceTest({
            name: 'solve from a Command Window script with parameter overrides and looped animation',
            timeout_ms: 100000,
            fun: async function(assert, name) {
              const response = await simulate(undefined, {
                run: true, parameters: { beamWidth: 0.25, red: 77 },
                simulation: { stop_time: 0.4, intervals: 20 }, animation: { loop: true, interval_ms: 20 }
              });
              assert.equal(response.model, name);
              assert.ok(response.samples >= 21);
              assert.equal(simulation.time.at(-1), 0.4);
            }
          }, assert, name);
          await withSimulateAnimation(assert, title, async (surface, animation) => {
            assert.equal(animation.loop, true);
            assert.equal(animation.playing, true);
            const geometry = await surface.evaluate(() => {
              const traces = plot.plot_cont.data.filter(trace => trace.color === 'rgb(77,22,33)');
              return traces.some(trace => {
                for(let i = 0; i + 3 < trace.x.length; i++) {
                  const length = Math.hypot(...['x', 'y', 'z'].map(axis => trace[axis][i + 3] - trace[axis][i]));
                  if(Math.abs(length - 0.25) < 2e-6) return true;
                }
                return false;
              });
            });
            assert.equal(geometry, true, 'scripted width and color appear in the rendered mechanism');
            await surface.click('.ui-animation-play');
            await surface.waitFor(() => document.querySelector('.ui-animation-play').textContent === '\u25b6', 'looped playback pauses');
            await surface.click('.ui-animation-play');
            await surface.waitFor(() => document.querySelector('.ui-animation-play').textContent === '\u275a\u275a',
              'looped playback resumes before clearing the workspace');
            await tester.runCommand(main, 'clear;', 'simulate-playback-workspace-cleared');
            await surface.waitFor(() => document.querySelector('.ui-animation-play').textContent === '\u25b6',
              'clearing the workspace stops the real mechanism playback');
            await surface.waitVisible('.ui-animation-slider');
            const scale = await surface.waitFor(() => {
              const scene = plot.plot_cont?._fullLayout?.scene;
              return scene?.aspectmode === 'manual' && scene.aspectratio?.x > 0 && scene.aspectratio.x;
            }, 'the paused Simulate scene retains its camera scale');
            const size = await surface.evaluate(() => [innerWidth, innerHeight]);
            try {
              if(globalThis.gui_desktop) {
                await surface.resizeViewport(size[0] - 40, size[1] - 30);
              } else {
                const window = '[data-window-id=' + JSON.stringify(String(animation.wid)) + ']';
                await main.click(window + ' .web-window-system-action[title-str="604"]');
              }
              await surface.waitFor(size => innerWidth !== size[0] || innerHeight !== size[1],
                'the real stopped animation figure resizes', 5000, size);
              await surface.waitFor(scale => {
                const scene = plot.plot_cont?._fullLayout?.scene;
                return scene?.aspectmode === 'manual' && Math.abs(scene.aspectratio?.x - scale) < 1e-6;
              }, 'resizing retains the Simulate camera zoom after workspace clear', 5000, scale);
              await surface.scroll('#figure-content .plot-cont', -120);
              await surface.waitFor(scale => plot.plot_cont?._fullLayout?.scene?.aspectratio?.x > scale * 1.01,
                'the camera still zooms after workspace clear', 5000, scale);
            } finally {
              if(globalThis.gui_desktop) await surface.restoreViewport();
            }
          });
        } finally {
          await editor.waitFor(() => !win_simulate.automation_request, 'the script finishes its Simulate request', 10000);
        }
      });
    }, { stop_time: 1, intervals: 30 });
  }, { tags: ['gui', 'simulate', 'simulate-shared-compiler'],
    gui_overrides: ['simulate-worker-reply', 'simulate-scene-delivery'], timeout_ms: 450000 });

  tests.add('Simulate builds and solves a model from the library, diagram and property controls', async function(assert) {
    const source = 'model ExistingDiagram\nequation\nend ExistingDiagram;\n';
    await withSimulateProject(assert, 'ExistingDiagram', source, (open, file) => open(async editor => {
      assert.equal(await editor.evaluate(() => win_simulate.file_path), file);
      await editor.click('#simulate-new');
      await editor.waitFor(() => win_simulate.file_path === '' && win_simulate.model?.name === 'ModelName' &&
        win_simulate.model.components.length === 0, 'New opens an empty project with no saved path', 30000);
      await editor.waitVisible('#simulate-diagram-empty');
      for(const [type, name, value, offset] of [
        ['Modelica.Blocks.Sources.Constant', 'constant1', '3', -165],
        ['Modelica.Blocks.Math.Gain', 'gain', '2', 130]
      ]) {
        await editor.click('#simulate-library-open');
        await editor.fill('#simulate-library-search', type);
        await editor.click('[data-library-type="' + type + '"]');
        const component = '.simulate-component[data-component="' + name + '"]';
        const icon = component + ' .component-icon';
        const hit = component + ' .component-background';
        await editor.waitVisible(icon);
        assert.ok(await editor.evaluate(icon => document.querySelector(icon).getBoundingClientRect().width >= 60, icon));
        const before = await editor.evaluate(component => document.querySelector(component).getAttribute('transform'), component);
        await editor.withPointerDrag(hit, move => move(offset, 0));
        await editor.waitFor((selector, before) => document.querySelector(selector)?.getAttribute('transform') !== before,
          'dragging moves ' + name, 5000, component, before);
        await editor.doubleClick(hit);
        await editor.fill('[data-property="k"] input', value);
        await editor.click('#simulate-component-apply');
        await editor.waitVisible('#simulate-component-dialog', false);
      }
      await editor.waitFor(() => [...document.querySelectorAll('.simulate-component[data-component="gain"] .component-icon text')]
        .some(text => text.textContent === 'k=2'), 'the diagram reflects the applied gain', 30000);
      const captions = await editor.evaluate(() => {
        const block = document.querySelector('.simulate-component[data-component="gain"]');
        const label = block.querySelector('.component-name').getBoundingClientRect();
        return [...block.querySelectorAll('.component-icon text')].filter(text => text.textContent.trim()).map(text => {
          const bounds = text.getBoundingClientRect();
          return { text: text.textContent, overlaps: label.left < bounds.right && label.right > bounds.left &&
            label.top < bounds.bottom && label.bottom > bounds.top };
        });
      });
      assert.ok(captions.some(caption => caption.text === 'k=2') && captions.every(caption => !caption.overlaps), JSON.stringify(captions));
      await editor.dragTo('.simulate-port[data-reference="constant1.y"]', '.simulate-port[data-reference="gain.u"]');
      await editor.waitVisible('.simulate-connection');
      assert.ok(await editor.evaluate(() => win_simulate.editor.getValue().includes('connect(constant1.y, gain.u)')));

      await editor.click('#simulate-simulate');
      await editor.waitFor(() => !win_simulate.busy && (win_simulate.result || win_simulate.output.querySelector('.error')),
        'the Modelica solver finishes', 120000);
      const result = await editor.evaluate(() => ({
        values: Array.from(win_simulate.result?.data['gain.y'] || []),
        output: win_simulate.output.textContent
      }));
      assert.ok(result.values.length > 1 && result.values.every(value => value === 6), result.output);
      assert.ok(result.output.trim().length > 0);
      const collapsed = '#simulate-console.collapsed';
      await editor.waitVisible(collapsed, false);
      await editor.click('#simulate-output-toggle');
      await editor.waitVisible(collapsed);
      await editor.click('#simulate-output-toggle');
      await editor.waitVisible(collapsed, false);
      await editor.click('#simulate-output-clear');
      await editor.waitFor(() => !document.querySelector('#simulate-output').childElementCount,
        'clearing the Messages panel removes the compiler output');
    }));
  }, { tags: ['gui', 'simulate', 'simulate-shared-diagram'], timeout_ms: 210000 });

  tests.add('Simulate opens a workspace project and saves, cancels or discards edits on close', async function(assert) {
    const source = 'model CloseChoices\nequation\nend CloseChoices;\n';
    await withSimulateProject(assert, 'CloseChoices', source, async (open, file) => {
      const readStopTime = () => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'read the saved Simulate project', return_value: true,
        fun: function(assert, file) {
          const project = JSON.parse(readFile(file, 'utf8'));
          assert.ok(project.source.includes('model CloseChoices'));
          return String(project.simulation.stop_time);
        }
      }, assert, file);
      const changeStopTime = async (editor, requestClose, existing, replacement) => {
        await editor.click('#simulate-simulation-settings');
        assert.equal(await editor.evaluate(() => document.querySelector('#simulate-stop-time').value), existing);
        await editor.fill('#simulate-stop-time', replacement);
        await editor.click('#simulate-simulation-done');
        await requestClose();
        await editor.waitVisible('#close-dialog-cont');
      };
      await open(async (editor, { requestClose, confirmClose }) => {
        const params = '#simulate-parameters-dialog';
        const settings = '#simulate-simulation-dialog';
        await editor.click('#simulate-parameters-menu');
        await editor.waitVisible(params);
        await editor.click('#simulate-simulation-settings');
        await editor.waitVisible(params, false);
        await editor.waitVisible(settings);
        await editor.click('#simulate-simulation-close');
        await editor.waitVisible(settings, false);
        for(const button of ['#simulate-parameters-close', '#simulate-parameters-cancel']) {
          await editor.click('#simulate-parameters-menu');
          await editor.waitVisible(params);
          await editor.click(button);
          await editor.waitVisible(params, false);
        }
        await changeStopTime(editor, requestClose, '1', '42');
        await editor.click('#close-dialog-cancel');
        await editor.waitVisible('#close-dialog-cont', false);
        assert.equal(await readStopTime(), '1');
        await requestClose();
        await confirmClose('save');
      });
      assert.equal(await readStopTime(), '42');
      await open(async (editor, { requestClose, confirmClose }) => {
        await changeStopTime(editor, requestClose, '42', '77');
        await confirmClose('discard');
      });
      assert.equal(await readStopTime(), '42');
    }, { stop_time: '1' });
  }, { tags: ['gui', 'simulate', 'simulate-shared-project'], timeout_ms: 85000 });

  tests.add('Simulate edits one parameter binding and preserves the other Modelica declarations through save and solve', async function(assert) {
    const source = `model ParameterBindings
  parameter Real mass=150;
  parameter Real vector[2]={mass,mass^2};
  parameter Real weights[2]={i for i in 1:2};
  parameter String label="Keep {x}; deg2rad(30)";
  Real observed;
equation
  observed = vector[2] + weights[2];
end ParameterBindings;
`;
    await withSimulateProject(assert, 'ParameterBindings', source, async (open, file) => {
      await open(async editor => {
        const rows = '#simulate-parameters .simulate-parameter:not(.simulate-parameter-head)';
        const value = index => rows + ':nth-child(' + (index + 2) + ') [data-field="value"]';
        await editor.doubleClick('.simulate-tree-root');
        await editor.waitVisible('#simulate-parameters-dialog');
        const defaults = await editor.evaluate(rows => [...document.querySelectorAll(rows)].map(row => {
          const value = row.querySelector('[data-field="value"]');
          return [row.querySelector('[data-field="name"]').value, value.value, Boolean(value.placeholder)];
        }), rows);
        assert.deepEqual(defaults, [['mass', '150', true], ['vector', '[mass, (mass ** 2)]', true],
          ['weights', '', true], ['label', '"Keep {x}; deg2rad(30)"', true]]);
        await editor.fill(value(0), '200');

        await editor.click('#simulate-parameter-add');
        await editor.fill(rows + ':last-child [data-field="name"]', 'payload');
        await editor.selectOption(rows + ':last-child [data-field="type"]', 'Integer');
        await editor.fill(rows + ':last-child [data-field="value"]', '5');
        await editor.click('#simulate-parameter-add');
        await editor.waitFor(rows => document.querySelectorAll(rows).length === 6, 'the parameter dialog adds a draft row', 5000, rows);
        await editor.click(rows + ':last-child .simulate-parameter-remove');
        await editor.click('#simulate-parameters-apply');
        await editor.waitVisible('#simulate-parameters-dialog', false);
        await editor.waitFor(() => win_simulate.model.parameters.some(parameter => parameter.name === 'payload'),
          'the new declaration is parsed');
        await editor.click('#simulate-save');
        await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the project saves its updated bindings');
        await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'verify the saved parameter bindings and preserved Modelica declarations',
          fun: function(assert, file, original) {
            const project = JSON.parse(readFile(file, 'utf8'));
            assert.deepEqual(new Map(project.parameter_bindings), new Map([['mass', '200'], ['payload', '5']]));
            assert.equal(project.source, original.replace('model ParameterBindings\n', 'model ParameterBindings\n  parameter Integer payload = 0;\n'));
          }
        }, assert, file, source);

        await editor.click('#simulate-simulate');
        const result = await editor.waitFor(() => {
          if(!win_simulate.busy && (win_simulate.result || win_simulate.output.querySelector('.error'))) {
            return { observed: win_simulate.result?.data.observed?.at(-1), messages: win_simulate.output.textContent };
          }
        }, 'the solver applies the edited mass and preserves the vector expression', 120000);
        assert.equal(result.observed, 40002, result.messages);
      });
    }, { stop_time: '0.1', intervals: '2' });
  }, { tags: ['gui', 'simulate', 'simulate-parameter-bindings'], timeout_ms: 185000 });

  tests.add('Simulate protects inherited model elements and edits local declarations independently', async function(assert) {
    const source = `model InheritedFixture
  model Base
    parameter Real scale=2;
    Modelica.Blocks.Math.Gain inheritedGain(k=scale) annotation(Placement(transformation(extent={{-10,-10},{10,10}})));
    Modelica.Blocks.Math.Gain inheritedTarget annotation(Placement(transformation(extent={{50,-10},{70,10}})));
  equation
    connect(inheritedGain.y,inheritedTarget.u) annotation(Line(points={{10,0},{50,0}}));
  end Base;
  extends Base(scale=3);
  Modelica.Blocks.Math.Gain localFirst, localSecond;
  parameter Real a=1 "A", b=2 "B", c=3;
end InheritedFixture;
`;
    await withSimulateProject(assert, 'InheritedFixture', source, async open => {
      await open(async editor => {
        const tree = name => '.simulate-tree-item[data-component="' + name + '"]';
        const block = name => '.simulate-component[data-component="' + name + '"]';
        const sourceText = () => editor.evaluate(() => win_simulate.editor.getValue());
        await editor.waitFor(selector => document.querySelector(selector)?.getClientRects().length,
          'the inherited block is drawn', 35000, block('inheritedGain'));
        await editor.waitVisible('.simulate-connection');
        await editor.waitVisible(tree('localFirst'));
        await editor.waitVisible(tree('localSecond'));
        await editor.waitVisible(block('localSecond'), false);
        assert.equal(await editor.evaluate(() => document.querySelector('.simulate-tree-status')), null);
        const original = await sourceText();
        const inherited = await editor.evaluate(() => {
          const item = win_simulate.model.components.find(item => item.name === 'inheritedGain');
          return { inherited: item.inherited, type: item.type, x: item.placement.x };
        });
        assert.deepEqual(inherited, { inherited: true, type: 'Modelica.Blocks.Math.Gain', x: 0 });

        await editor.click('.simulate-connection-hit');
        await editor.press('Delete');
        await editor.waitVisible('.simulate-wire-segment', false);
        await editor.waitVisible('.simulate-connection');
        await editor.click(tree('inheritedGain'));
        await editor.press('Delete');
        assert.equal(await sourceText(), original);
        await editor.doubleClick(tree('inheritedGain'));
        await editor.waitVisible('#simulate-component-dialog');
        assert.equal(await editor.evaluate(() => ['simulate-component-name', 'simulate-component-apply']
          .every(id => document.getElementById(id).disabled)), true);
        await editor.click('#simulate-component-cancel');

        await editor.click(tree('localFirst'));
        await editor.press('Delete');
        await editor.waitVisible(tree('localFirst'), false);
        await editor.waitVisible(tree('localSecond'));
        await editor.click('#simulate-parameters-menu');
        const row = name => editor.evaluate(name => {
          const rows = Array.from(document.querySelector('#simulate-parameters').children);
          const index = rows.findIndex(row => row.querySelector('[data-field="name"]')?.value === name);
          if(index < 0) throw Error('Missing parameter ' + name);
          return '#simulate-parameters > :nth-child(' + (index + 1) + ') ';
        }, name);
        const scale = await row('scale');
        assert.deepEqual(await editor.evaluate(selector => {
          const value = document.querySelector(selector);
          return { value: value.value, disabled: value.disabled };
        }, scale + '[data-field="value"]'), { value: '3', disabled: true });
        const b = await row('b');
        await editor.selectOption(b + '[data-field="type"]', 'Integer');
        await editor.fill(b + '[data-field="description"]', 'Changed');
        await editor.click(await row('a') + '.simulate-parameter-remove');
        await editor.click('#simulate-parameters-apply');
        await editor.waitVisible('#simulate-parameters-dialog', false);
        await editor.waitFor(() => win_simulate.model.parameters.some(item => item.name === 'b' && item.type === 'Integer'),
          'the edited parameter is parsed', 15000);
        const model = await editor.evaluate(() => ({
          components: win_simulate.model.components.filter(item => !item.parameter).map(item => item.name).sort(),
          parameters: win_simulate.model.parameters.filter(item => !item.inherited)
            .map(({ name, type, value, description }) => ({ name, type, value, description }))
        }));
        assert.deepEqual(model.components, ['inheritedGain', 'inheritedTarget', 'localSecond']);
        assert.deepEqual(model.parameters.map(({ name, type, value }) => [name, type, value]), [['b', 'Integer', '2'], ['c', 'Real', '3']]);
        assert.equal(model.parameters[0].description, 'Changed');
        await editor.waitVisible('.simulate-connection');
      });
    });
  }, { tags: ['gui', 'simulate', 'simulate-shared-inheritance'], timeout_ms: 95000 });

  tests.add('Simulate keeps hidden visual components editable without drawing their blocks or wires', async function(assert) {
    const source = `model HiddenDiagram
  Modelica.Blocks.Sources.Constant source(k=2) annotation(Placement(transformation(extent={{-70,-10},{-50,10}})));
  Modelica.Blocks.Math.Gain hiddenGain(k=3) annotation(Placement(visible=false, transformation(extent={{-10,30},{10,50}})));
  Modelica.Blocks.Math.Gain shownGain(k=4) annotation(Placement(transformation(extent={{50,-10},{70,10}})));
equation
  connect(source.y, hiddenGain.u) annotation(Line(points={{-50,0},{-10,40}}));
  connect(source.y, shownGain.u) annotation(Line(points={{-50,0},{50,0}}));
end HiddenDiagram;
`;
    await withSimulateProject(assert, 'HiddenDiagram', source, async (open, file) => {
      await open(async editor => {
        const hidden = '.simulate-tree-item[data-component="hiddenGain"]';
        const gain = '[data-property="k"] input';
        const readDiagram = () => editor.evaluate(() => ({
          blocks: [...document.querySelectorAll('.simulate-component')].map(block => block.dataset.component).sort(),
          wires: document.querySelectorAll('.simulate-connection').length,
          connections: win_simulate.model.connections.length
        }));
        const expected = { blocks: ['shownGain', 'source'], wires: 1, connections: 2 };
        await editor.waitVisible(hidden);
        await editor.waitVisible('.simulate-connection');
        assert.deepEqual(await readDiagram(), expected);
        await editor.doubleClick(hidden);
        await editor.waitVisible(gain);
        assert.equal(await editor.evaluate(gain => document.querySelector(gain).value, gain), '3');
        await editor.fill(gain, '7');
        await editor.click('#simulate-component-apply');
        await editor.waitVisible('#simulate-component-dialog', false);
        await editor.click('#simulate-save');
        await editor.waitFor(() => !win_simulate.busy && !win_simulate.hasUnsavedProjectChanges(), 'the hidden block edit is saved');
        assert.deepEqual(await readDiagram(), expected);
      });
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'read the saved hidden block and its connections',
        fun: function(assert, file) {
          const project = JSON.parse(readFile(file, 'utf8'));
          assert.ok(project.source.includes('Placement(visible=false'));
          assert.ok(project.source.includes('connect(source.y, hiddenGain.u)'));
          assert.equal(new Map(project.component_bindings).get('hiddenGain\u0000k'), '7');
        }
      }, assert, file);
    });
  }, { tags: ['gui', 'simulate', 'simulate-hidden-component'], timeout_ms: 85000 });

  tests.add('Simulate pans, moves selected blocks, and keeps edited wire bends through save and reopen', async function(assert) {
    const source = `model RoutedDiagram
  parameter Real gain(min=0) = 2 "Gain";
  Modelica.Blocks.Math.Gain a(k=gain,origin={8,9}) annotation(Placement(transformation(origin={-40,0},extent={{-10,-10},{10,10}})));
  Modelica.Blocks.Math.Gain b annotation(Placement(transformation(origin={40,0},extent={{-10,-10},{10,10}})));
  Modelica.Blocks.Math.Gain obstacle annotation(Placement(transformation(origin={0,-20},extent={{-10,-10},{10,10}})));
equation
  connect(a.y,b.u) annotation(Line(points={{-28,0},{-20,0},{-20,-20},{20,-20},{20,0},{30,0}},color={0,0,127}), __Test=3);
end RoutedDiagram;
`;
    await withSimulateProject(assert, 'RoutedDiagram', source, async open => {
      const route = editor => editor.evaluate(() => {
        const wire = document.querySelector('.simulate-connection');
        const start = wire.getPointAtLength(0);
        const end = wire.getPointAtLength(wire.getTotalLength());
        return {
          source: win_simulate.editor.getValue(),
          points: win_simulate.model.connections[0].points,
          path: wire.getAttribute('d'),
          endpoints: [[start.x, start.y], [end.x, end.y]],
          color: getComputedStyle(wire).stroke
        };
      });
      let saved;
      await open(async (editor, { requestClose, waitClosed }) => {
        const svg = '#simulate-diagram-svg';
        const block = name => '.simulate-component[data-component="' + name + '"] .component-background';
        await editor.waitVisible('.simulate-connection');
        const before = await route(editor);
        assert.deepEqual(before.points, [[-28, 0], [-20, 0], [-20, -20], [20, -20], [20, 0], [30, 0]]);
        assert.deepEqual(before.endpoints, [[-28, 0], [30, 0]]);
        const declarations = await editor.evaluate(() => {
          const { name, parameters: [gain], components } = win_simulate.model;
          const block = components.find(item => item.name === 'a');
          const coefficient = block.modifiers.find(item => item.name === 'k');
          return { name, parameter: win_simulate.editor.getValue().slice(gain.source_start, gain.source_end),
            value: gain.value, description: gain.description, rotation: block.placement.rotation,
            coefficient: block.declaration.slice(coefficient.value_start, coefficient.value_end) };
        });
        assert.deepEqual(declarations, { name: 'RoutedDiagram', parameter: '  parameter Real gain(min=0) = 2 "Gain";',
          value: '2', description: 'Gain', rotation: 0, coefficient: 'gain' });
        const transform = () => editor.evaluate(() => document.querySelector('#simulate-diagram-layer').getAttribute('transform'));
        await editor.click('#simulate-diagram-fit');
        await editor.waitFocused('#simulate-diagram-fit');
        await editor.waitFor(() => win_simulate.diagram_fitted, 'the workspace displays the fitted diagram');
        const fitted = await transform();
        await editor.withKeyHeld(' ', async () => {
          await editor.waitFor(() => win_simulate.diagram_space_pressed, 'the focused diagram receives the pan shortcut');
          await editor.withPointerDrag(svg, async move => {
            await move(40, 30);
            await editor.waitVisible(svg + '.panning');
          }, { background: true });
          assert.notEqual(await transform(), fitted);
        });
        await editor.withPointerDrag(svg, async move => {
          await move(24, 24);
          await editor.waitVisible('.simulate-selection-box');
        }, { background: true });
        await editor.waitVisible('.simulate-selection-box', false);
        await editor.click('#simulate-diagram-zoom-in');
        assert.notEqual(await transform(), fitted);
        await editor.click('#simulate-diagram-zoom-out');
        await editor.doubleClick('#simulate-diagram-fit');
        await editor.waitFor(() => win_simulate.diagram_fitted, 'repeated fit restores the diagram viewport');
        assert.equal(await transform(), fitted);
        assert.deepEqual(await route(editor), before);

        await editor.withPointerDrag(block('a'), move => move(-35, -24));
        await editor.waitFor(previous => !win_simulate.busy &&
          win_simulate.editor.getValue() !== previous,
        'moving the block updates its connected route', 15000, before.source);
        const moved = await route(editor);
        assert.notEqual(moved.path, before.path);
        assert.ok(moved.source.includes('a(k=gain,origin={8,9})'), moved.source);
        assert.deepEqual(moved.points.slice(2), before.points.slice(2));

        await editor.click(block('a'));
        await editor.shiftClick(block('b'));
        const placement = () => editor.evaluate(() => [...document.querySelectorAll('.simulate-component.selected')]
          .map(component => [component.dataset.component, component.getAttribute('transform')]));
        const selected = await placement();
        assert.deepEqual(selected.map(([name]) => name), ['a', 'b']);
        await editor.withPointerDrag(block('a'), move => move(30, 18));
        await assert.waitFor(async () => {
          const next = await placement();
          return next.length === 2 && next.every(([, transform], index) => transform !== selected[index][1]);
        }, 'the grouped drag moves both selected blocks');
        await editor.waitFor(previous => win_simulate.editor.getValue() !== previous && !win_simulate.busy,
          'the grouped move updates the project source', 15000, moved.source);

        const grouped = await route(editor);
        await editor.click('.simulate-connection-hit');
        const segment = await editor.evaluate(() => {
          const segments = [...document.querySelectorAll('.simulate-wire-segment')];
          const horizontal = segments.filter(element => element.classList.contains('horizontal'))
            .sort((first, second) => second.getTotalLength() - first.getTotalLength())[0];
          return '.simulate-wire-segment:nth-of-type(' + (segments.indexOf(horizontal) + 1) + ')';
        });
        await editor.withPointerDrag(segment, move => move(0, 42));
        await editor.waitFor(previous => win_simulate.editor.getValue() !== previous && !win_simulate.busy,
          'dragging the selected wire segment updates the source', 15000, grouped.source);
        await editor.waitFor(() => win_simulate.parsed_model_source === win_simulate.editor.getValue(),
          'the parser accepts the wire edit', 10000);
        saved = await route(editor);
        assert.notEqual(saved.path, grouped.path);
        assert.deepEqual(saved.points[0], grouped.points[0]);
        assert.deepEqual(saved.points.at(-1), grouped.points.at(-1));
        assert.equal(saved.color, 'rgb(0, 0, 127)');
        assert.ok(saved.source.includes('__Test=3'));
        await editor.click('#simulate-save');
        await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the edited diagram is saved');
        await requestClose();
        await waitClosed();
      });
      await open(async editor => {
        await editor.waitVisible('.simulate-connection');
        assert.deepEqual(await route(editor), saved);
      });
    });
  }, { tags: ['gui', 'simulate', 'simulate-shared-routing'], timeout_ms: 90000 });

  tests.add('Simulate positions component labels away from connector exits and wires', async function(assert) {
    const source = `model WireLabels
  Modelica.Mechanics.MultiBody.Joints.Assemblies.JointSSR leg annotation(Placement(transformation(extent={{-10,-10},{10,10}})));
  Modelica.Mechanics.MultiBody.Parts.Body lowerRod annotation(Placement(transformation(origin={0,-40},extent={{-5,-5},{5,5}})));
  inner Modelica.Mechanics.MultiBody.World world annotation(Placement(transformation(origin={60,0},extent={{-10,-10},{10,10}})));
  Modelica.Blocks.Sources.TimeTable table annotation(Placement(transformation(origin={60,-30},extent={{-10,-10},{10,10}})));
  Modelica.Mechanics.MultiBody.Joints.Revolute pivot annotation(Placement(transformation(origin={60,-60},extent={{-10,-10},{10,10}})));
equation
  connect(leg.frame_ib, lowerRod.frame_a) annotation(Line(points={{0,-10},{0,-35}},color={30,60,90}));
end WireLabels;
`;
    await withSimulateProject(assert, 'WireLabels', source, open => open(async editor => {
      const label = '.simulate-component[data-component="leg"] .component-name';
      await editor.waitVisible(label);
      await editor.waitVisible('.simulate-connection');
      await editor.waitVisible('.simulate-component[data-component="table"] .icon-table-paper');
      await editor.waitVisible('.simulate-component[data-component="pivot"] .icon-steel');
      const readAppearance = () => editor.evaluate(() => {
        const world = document.querySelector('.simulate-component[data-component="world"]');
        const port = reference => {
          const element = document.querySelector('.simulate-port[data-reference="' + reference + '"]');
          const { x, y, width, height } = element.getBBox();
          return [Math.round(x + width / 2), Math.round(y + height / 2)];
        };
        return {
          axes: world.querySelectorAll('.icon-axis-label').length,
          gravity: world.querySelector('.icon-gravity-label')?.textContent,
          bundledIcons: document.querySelectorAll('.simulate-component .component-icon').length,
          fallbackIcons: document.querySelectorAll('.simulate-component .icon-block').length,
          color: getComputedStyle(document.querySelector('.simulate-connection')).stroke,
          connectors: ['leg.frame_a', 'leg.frame_b', 'leg.frame_ib', 'leg.axis', 'lowerRod.frame_a'].map(port)
        };
      });
      const appearance = await readAppearance();
      assert.deepEqual(appearance, { axes: 2, gravity: 'g', bundledIcons: 5, fallbackIcons: 0,
        color: 'rgb(30, 60, 90)', connectors: [[10, 0], [-10, 0], [0, 10], [0, -10], [0, -5]] });
      const type = 'Modelica.Mechanics.MultiBody.Joints.Assemblies.JointSSR';
      await editor.click('#simulate-library-open');
      await editor.fill('#simulate-library-search', 'JointSSR');
      await editor.waitVisible('#simulate-library-items [data-library-type=' + JSON.stringify(type) + ']');
      await editor.waitFor(type => Boolean(win_simulate.component_graphics.get(type)),
        'the real compiler supplies the built-in icon metadata', 15000, type);
      await editor.click('#simulate-library-close');
      assert.deepEqual(await readAppearance(), appearance);
      const readLayout = () => editor.evaluate(label => {
        const node = win_simulate.diagram_nodes.get('leg');
        const text = document.querySelector(label);
        const wire = document.querySelector('.simulate-connection');
        const point = position => wire.getPointAtLength(position).matrixTransform(wire.getScreenCTM());
        const start = point(0);
        const end = point(wire.getTotalLength());
        const textBox = text.getBoundingClientRect();
        return {
          x: Number(text.getAttribute('x')), y: Number(text.getAttribute('y')),
          labelHasBackground: Boolean(document.querySelector('.component-name-background')),
          labelOverlapsConnector: win_simulate.boxesOverlap(node.label_bounds,
            { left: -1.5, right: 1.5, top: 8.5, bottom: 19.5 }, .3),
          labelOverlapsWire: start.x >= textBox.left && start.x <= textBox.right &&
            Math.min(start.y, end.y) <= textBox.bottom && Math.max(start.y, end.y) >= textBox.top,
          source: win_simulate.editor.getValue(), path: wire.getAttribute('d')
        };
      }, label);
      const before = await readLayout();
      assert.ok(Math.abs(before.x) > 0 && Math.abs(before.y) <= 14, JSON.stringify(before));
      assert.equal(before.labelHasBackground, false);
      assert.equal(before.labelOverlapsConnector, false);
      assert.equal(before.labelOverlapsWire, false);
      await editor.click('#simulate-diagram-zoom-in');
      await editor.click('#simulate-diagram-fit');
      const fitted = await readLayout();
      assert.equal(fitted.labelOverlapsConnector, false);
      assert.equal(fitted.labelOverlapsWire, false);
      assert.equal(fitted.path, before.path);
      assert.equal(fitted.source, before.source);
    }));
  }, { tags: ['gui', 'simulate', 'simulate-wire-labels'], timeout_ms: 85000 });

  tests.add('Simulate fits bundled icon labels at different component sizes and zoom levels', async function(assert) {
    const types = ['Modelica.Blocks.Continuous.LowpassButterworth', 'Modelica.Electrical.Digital.Delay.InertialDelaySensitiveVector'];
    const sizes = [20, 60, 200];
    const blocks = types.flatMap((type, column) => sizes.map((size, row) => ({
      type, name: `icon${column}_${size}`, size, x: column * 240, y: row * 150
    })));
    const declarations = blocks.map(({ type, name, size, x, y }) => {
      const radius = size / 2;
      return `  ${type} ${name} annotation(Placement(transformation(origin={${x},${y}},extent={{${-radius},${-radius}},{${radius},${radius}}})));`;
    });
    const source = ['model SizedIcons', ...declarations, 'end SizedIcons;'].join('\n');
    await withSimulateProject(assert, 'SizedIcons', source, open => open(async editor => {
      await editor.waitFor(names => names.every(name => document.querySelector(
        '.simulate-component[data-component="' + name + '"] .component-icon')),
      'each authored component renders its bundled icon', 10000, blocks.map(block => block.name));
      await editor.evaluate(async () => { await document.fonts.ready; });
      const measure = () => editor.evaluate(() => [...document.querySelectorAll('.simulate-component')].map(block => ({
        name: block.dataset.component,
        labels: [...block.querySelectorAll('text[data-text-extent]')].map(text => {
          const [width, height] = JSON.parse(text.dataset.textExtent);
          const bounds = text.getBBox();
          return { text: text.textContent, width, height, renderedWidth: bounds.width, renderedHeight: bounds.height };
        })
      })));
      for(const zoom of ['fit', 'zoom-in', 'zoom-out']) {
        await editor.click('#simulate-diagram-' + zoom);
        const icons = await measure();
        for(const size of sizes) {
          const labels = icons.filter(icon => icon.name.endsWith('_' + size)).flatMap(icon => icon.labels);
          assert.ok(labels.length > 1, `Both bundled icons should provide fitted labels at size ${size}.`);
          for(const label of labels) {
            const description = `${label.text} fits the ${size}-unit icon after ${zoom}`;
            if(label.width > 0) assert.ok(label.renderedWidth <= label.width + 1, description);
            if(label.height > 0) assert.ok(label.renderedHeight <= label.height + 1, description);
          }
        }
      }
    }));
  }, { tags: ['gui', 'simulate', 'simulate-icon-labels'], timeout_ms: 85000 });

  tests.add('Simulate browses and searches the block library before inserting a scoped World', async function(assert) {
    const request_start = globalThis.gui_requests?.length;
    await withSimulateEditor(assert, async editor => {
      const search = '#simulate-library-search';
      const tree = '#simulate-library-categories';
      const results = '#simulate-library-items';
      const category = type => tree + ' [data-library-type="' + type + '"]';
      const block = type => results + ' [data-library-type="' + type + '"]';
      const sources = 'Modelica.Blocks.Sources';
      const comparison = sources + '.BooleanConstant';
      await editor.click('#simulate-new');
      await editor.click('#simulate-library-open');
      await editor.waitVisible(category('Modelica.Blocks'));
      await editor.waitVisible(category(sources), false);
      await editor.click(category('Modelica.Blocks'));
      await editor.waitVisible(category(sources));
      await editor.waitVisible(category('Modelica.Blocks.Interfaces'));
      await editor.waitVisible(category('Modelica.Icons'), false);
      await editor.waitVisible(block(sources), false);
      await editor.waitVisible(block('Modelica.Blocks.Discrete.FirstOrderHold'));
      await editor.click(category(sources));
      await editor.waitVisible(block(comparison) + ' svg');
      await editor.waitVisible(category(sources) + '[aria-selected="true"]');

      const browse = await editor.evaluate(({ tree, results, selector }) => {
        const categories = document.querySelector(tree);
        const library = document.querySelector(results);
        const button = document.querySelector(selector);
        return { role: categories.getAttribute('role'),
          populated: categories.querySelectorAll('[role="treeitem"]').length > 15,
          depth: Number(categories.querySelector('[aria-selected="true"]').getAttribute('aria-level')),
          breadcrumb: [...document.querySelectorAll('#simulate-library-category-name button')].map(item => item.dataset.categoryPath),
          layout: categories.getBoundingClientRect().right < library.getBoundingClientRect().left && library.clientHeight > 100,
          described: button.title.length > 10 && !button.disabled, compiler: Boolean(win_simulate.compiler.worker),
          implementationFolder: Boolean(library.querySelector('[data-library-type="Modelica.Blocks.Interfaces"]')) };
      }, { tree, results, selector: block(comparison) });
      assert.deepEqual(browse, { role: 'tree', populated: true, depth: 3, breadcrumb: ['', 'Modelica', 'Modelica.Blocks', sources],
        layout: true, described: true, compiler: false, implementationFolder: false });
      const original = await editor.evaluate(() => language.lang);
      try {
        for(const [lang, label] of [['en', 'Boolean constant'], ['rs', 'Logička konstanta'], ['rsc', 'Логичка константа']]) {
          await setSimulateLanguage(editor, lang);
          await editor.waitFor((selector, label) => {
            const button = document.querySelector(selector);
            return button?.textContent.includes(label) && !button.disabled && button.title.length > 10 &&
              !win_simulate.compiler.worker;
          }, 'the concrete library block is localized without loading the compiler', 5000, block(comparison), label);
        }
      } finally {
        await setSimulateLanguage(editor, original);
      }
      await editor.click('#simulate-library-category-name [data-category-path="Modelica.Blocks"]');
      await editor.waitVisible(block('Modelica.Blocks.Discrete.FirstOrderHold'));
      await editor.click(category(sources));
      await editor.evaluate(selector => document.querySelector(selector).focus(), category('Modelica.Blocks'));
      await editor.press('ArrowLeft');
      await editor.waitVisible(category(sources), false);
      await editor.waitVisible(block(comparison));
      await editor.press('ArrowRight');
      await editor.waitVisible(category(sources));

      await editor.fill(search, 'BodyShape');
      await editor.waitFor(selector => document.querySelectorAll(selector + ' [data-library-type]').length === 1 &&
        document.querySelector(selector + ' [data-library-type="Modelica.Mechanics.MultiBody.Parts.BodyShape"]'),
      'search finds the concrete block outside the current category', 5000, results);
      await editor.fill(search, 'no-matching-library-block');
      await editor.waitFor(selector => document.querySelector(selector).textContent === language.currentString(693),
        'the library shows its empty-search message', 5000, results);
      await editor.fill(search, '');
      await editor.waitVisible(block(comparison));
      await editor.click(category(''));
      await editor.waitFor(selector => document.querySelectorAll(selector + ' button').length === 10,
        'the recommended blocks are restored', 5000, results);
      await editor.fill(search, 'Modelica.');
      await editor.waitVisible('.simulate-library-more');
      assert.equal(await editor.evaluate(selector => document.querySelectorAll(selector).length, results + ' [data-library-type]'), 150);
      await editor.click('.simulate-library-more');
      await editor.waitFor(selector => document.querySelectorAll(selector).length === 300,
        'showing more results extends the list', 5000, results + ' [data-library-type]');

      const graphics = await editor.evaluate(async () => {
        const compiler = win_simulate.compiler;
        const gain = await compiler.componentGraphics('Modelica.Blocks.Math.Gain');
        const bitmap = await compiler.componentGraphics('Modelica.Mechanics.Rotational.Examples.Utilities.SpringDamper');
        return { gainIcon: gain.icons.length > 0, bitmapAssets: Object.keys(bitmap.assets).length > 0,
          workerStarted: Boolean(compiler.worker) };
      });
      assert.deepEqual(graphics, { gainIcon: true, bitmapAssets: true, workerStarted: false });
      if(request_start !== undefined) {
        assert.deepEqual(gui_requests.slice(request_start).filter(url => /OpenModelicaCompiler_bg\.wasm|\/packages\/[^/?]+\.zip/.test(url)), []);
      }
      await editor.fill(search, 'World');
      const world = block('Modelica.Mechanics.MultiBody.World');
      await editor.waitVisible(world + ' .icon-world-gravity');
      await editor.click(world);
      await editor.waitVisible('.simulate-tree-item[data-component="world"]');
      await editor.waitVisible('.simulate-component[data-component="world"] .icon-world-axis');
      assert.ok(await editor.evaluate(() => win_simulate.editor.getValue().includes('inner Modelica.Mechanics.MultiBody.World world')));
      await editor.click('#simulate-library-open');
      const revolute = 'Modelica.Mechanics.MultiBody.Joints.Revolute';
      await editor.fill(search, revolute);
      await editor.click(block(revolute));
      const joint = '.simulate-tree-item[data-component="revolute"]';
      await editor.waitVisible(joint);
      await editor.doubleClick(joint);
      await editor.waitVisible('#simulate-component-dialog');
      await editor.waitFor(() => win_simulate.property_component?.name === 'revolute' &&
        win_simulate.property_schema?.properties?.length > 0, 'the Revolute property schema loads');
      const properties = await editor.evaluate(() => {
        const { compiler, property_schema: schema } = win_simulate;
        return { axis: schema.properties.some(item => item.name === 'n'),
          animation: schema.properties.some(item => item.name === 'animation'), workerStarted: Boolean(compiler.worker) };
      });
      assert.deepEqual(properties, { axis: true, animation: true, workerStarted: false });
      await editor.click('#simulate-component-cancel');
      await editor.waitVisible('#simulate-component-dialog', false);
    });
  }, { tags: ['gui', 'simulate', 'simulate-shared-library'], timeout_ms: 95000 });

  tests.add('Simulate inserts blocks at the pointer or in free space and removes a block with its wire', async function(assert) {
    const source = `model ContextPlacement
  Modelica.Blocks.Math.Gain a annotation(Placement(transformation(origin={-50,20},extent={{-10,-10},{10,10}})));
  Modelica.Blocks.Math.Gain b annotation(Placement(transformation(origin={50,-20},extent={{-10,-10},{10,10}})));
equation
  connect(a.y,b.u) annotation(Line(points={{-40,20},{-25,20},{-25,42},{20,42},{20,-20},{40,-20}}));
end ContextPlacement;
`;
    await withSimulateProject(assert, 'ContextPlacement', source, open => open(async editor => {
      const diagram = '#simulate-diagram-svg';
      const menu = '#simulate-context-menu';
      const block = name => '.simulate-component[data-component="' + name + '"] .component-background';
      const wire = '.simulate-connection';
      await editor.waitVisible(wire);
      const insertGain = async name => {
        const item = '#simulate-library-items [data-library-type="Modelica.Blocks.Math.Gain"]';
        await editor.fill('#simulate-library-search', 'Modelica.Blocks.Math.Gain');
        await editor.click(item);
        await editor.waitVisible(block(name));
        return editor.evaluate(name => {
          const item = win_simulate.model.components.find(component => component.name === name);
          return [item.placement.x, item.placement.y];
        }, name);
      };
      const backgroundMenu = async () => {
        await editor.rightClick(diagram);
        await editor.waitVisible(menu + ' [data-action="add-block"]');
      };
      await backgroundMenu();
      await editor.press('Escape');
      await editor.waitVisible(menu, false);
      await backgroundMenu();
      await editor.scroll(block('a'), 120);
      await editor.waitVisible(menu, false);
      await editor.click('#simulate-diagram-fit');
      await editor.waitFor(() => win_simulate.diagram_fitted, 'the diagram returns to the fitted viewport');
      await backgroundMenu();
      const cursor = await editor.evaluate(() => {
        const { left, top, width, height } = document.querySelector('#simulate-diagram-svg').getBoundingClientRect();
        return win_simulate.diagramPoint(left + width / 2, top + height / 2);
      });
      await editor.click(menu + ' [data-action="add-block"]');
      const [x, y] = await insertGain('gain');
      assert.approx(x, cursor.x, 1);
      assert.approx(y, -cursor.y, 1);

      const original = await editor.evaluate(() => win_simulate.model.connections[0].points);
      await editor.click('#simulate-library-open');
      await insertGain('gain1');
      const free = await editor.evaluate(selector => {
        const bounds = element => element.getBoundingClientRect();
        const placed = bounds(document.querySelector(selector));
        const inside = ({ x, y }) => x > placed.left && x < placed.right && y > placed.top && y < placed.bottom;
        const intersects = other => placed.left < other.right && placed.right > other.left &&
          placed.top < other.bottom && placed.bottom > other.top;
        const others = [...document.querySelectorAll('.simulate-component:not([data-component="gain1"]) .component-background')];
        const wire = document.querySelector('.simulate-connection');
        const matrix = wire.getScreenCTM();
        for(let length = 0; length <= wire.getTotalLength(); length += 1) {
          if(inside(wire.getPointAtLength(length).matrixTransform(matrix))) return false;
        }
        return others.every(element => !intersects(bounds(element)));
      }, block('gain1'));
      assert.equal(free, true, 'automatic placement avoids existing blocks and the routed wire');
      assert.deepEqual(await editor.evaluate(() => win_simulate.model.connections[0].points), original);

      await editor.rightClick(block('a'));
      await editor.click(menu + ' [data-action="properties"]');
      await editor.waitVisible('#simulate-component-dialog');
      assert.equal(await editor.evaluate(() => document.querySelector('#simulate-component-name').value), 'a');
      await editor.click('#simulate-properties-advanced');
      await editor.waitVisible('#simulate-properties-advanced.active');
      await editor.click('#simulate-properties-basic');
      await editor.waitVisible('#simulate-properties-basic.active');
      await editor.fill('[data-property="k"] input', '2 * 3');
      await editor.click('#simulate-component-apply');
      await editor.waitVisible('#simulate-component-dialog', false);
      assert.equal(await editor.evaluate(() => win_simulate.component_bindings.get('a\u0000k')), '2 * 3');
      await editor.rightClick(block('a'));
      await editor.click(menu + ' [data-action="delete"]');
      await editor.waitVisible(block('a'), false);
      await editor.waitVisible(wire, false);
      await editor.waitVisible(block('b'));
      assert.deepEqual(await editor.evaluate(() => win_simulate.model.connections), []);
      assert.equal(await editor.evaluate(() => win_simulate.component_bindings.has('a\u0000k')), false);

      await editor.click('#simulate-library-open');
      await editor.chooseFiles('#simulate-library-import-file', []);
      await editor.chooseFiles('#simulate-library-import-folder', []);
      await editor.waitVisible('#simulate-library-dialog');
      assert.deepEqual(await editor.evaluate(() => ({ busy: win_simulate.busy, libraries: win_simulate.project_libraries })),
        { busy: false, libraries: [] });
      await editor.click('#simulate-library-close');
    }));
  }, { tags: ['gui', 'simulate', 'simulate-context-placement'], timeout_ms: 75000 });

  tests.add('Simulate applies localized choices, resolves workspace expressions, and resets a property', async function(assert) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const source = `model GravityChoices
  inner Modelica.Mechanics.MultiBody.World world annotation(Placement(transformation(extent={{-10,-10},{10,10}})));
end GravityChoices;
`;
    await tester.runCommand(main, 'var gui_simulate_gravity_mode = "PointGravity";', 'simulate-gravity-mode-ready');
    try {
      await withSimulateProject(assert, 'GravityChoices', source, open => open(async editor => {
        const original = await editor.evaluate(() => language.lang);
        const row = '[data-property="gravityType"]';
        const choice = row + ' .simulate-property-choice';
        const apply = async () => {
          await editor.click('#simulate-component-apply');
          await editor.waitVisible('#simulate-component-dialog', false);
        };
        const show = async () => {
          await editor.waitFor(() => !win_simulate.busy, 'the model is ready for another property edit');
          await editor.doubleClick('.simulate-tree-item[data-component="world"]');
          await editor.waitVisible(choice);
        };
        const current = () => editor.evaluate(choice => document.querySelector(choice).value, choice);
        try {
          await setSimulateLanguage(editor, 'rs');
          await show();
          assert.equal(await editor.evaluate(choice => document.querySelector(choice + ' option[value="NoGravity"]').textContent, choice),
            'Bez gravitacije');
          await editor.selectOption(choice, 'NoGravity');
          await apply();
          await editor.waitFor(() => win_simulate.model?.components.find(component => component.name === 'world')
            ?.modifiers.some(modifier => modifier.name === 'gravityType' && modifier.value.endsWith('.NoGravity')),
          'the modified Modelica document is parsed before reopening the property');
          await show();
          assert.equal(await current(), 'NoGravity');
          await editor.selectOption(choice, '__expression__');
          await editor.fill(row + ' input', 'gui_simulate_gravity_mode');
          await apply();
          await editor.waitFor(() => win_simulate.component_bindings.get('world\u0000gravityType') === 'gui_simulate_gravity_mode',
            'the property stores the workspace expression');
          const resolved = await editor.evaluate(() => win_simulate.resolvedCompilerSource());
          assert.ok(/gravityType\s*=\s*Modelica\.Mechanics\.MultiBody\.Types\.GravityTypes\.PointGravity/.test(resolved), resolved);
          await editor.click('#simulate-build');
          await editor.waitFor(() => !win_simulate.busy && win_simulate.output.querySelector('.simulate-output-message'),
            'OpenModelica finishes building the resolved model', 120000);
          const output = await editor.evaluate(() => ({ error: !!win_simulate.output.querySelector('.error'),
            text: win_simulate.output.textContent }));
          assert.equal(output.error, false, output.text);
          await show();
          assert.equal(await current(), '__expression__');
          await editor.click(row + ' .simulate-property-reset');
          await apply();
          await editor.waitFor(() => !win_simulate.component_bindings.has('world\u0000gravityType') &&
            !win_simulate.editor.getValue().includes('gravityType ='), 'reset removes the expression and the modifier');
        } finally {
          await setSimulateLanguage(editor, original);
        }
      }));
    } finally {
      await tester.runCommand(main, 'delete globalThis.gui_simulate_gravity_mode;', 'simulate-gravity-mode-removed');
    }
  }, { tags: ['gui', 'simulate', 'simulate-choice-fields'], timeout_ms: 185000 });

  tests.add('Simulate validates Modelica names and persists a dimension edited in millimetres', async function(assert) {
    const source = 'model BlockProperties\n parameter Real gain=2;\nequation\nend BlockProperties;\n';
    await withSimulateProject(assert, 'BlockProperties', source, async (open, file) => {
      await open(async editor => {
        const tree = name => '.simulate-tree-item[data-component="' + name + '"]';
        const insert = async (type, name) => {
          await editor.click('#simulate-library-open');
          await editor.fill('#simulate-library-search', type);
          await editor.click('#simulate-library-items [data-library-type="' + type + '"]');
          await editor.waitVisible(tree(name));
        };
        const sourceText = () => editor.evaluate(() => win_simulate.editor.getValue());
        const rejectNames = async (input, dialog, apply, names) => {
          const original = await sourceText();
          for(const name of names) {
            await editor.fill(input, name);
            await editor.click(apply);
            await editor.waitFor(dialog => {
              const panel = document.querySelector(dialog);
              return !panel.hidden && panel.querySelector('[role="alert"]')?.textContent.length > 0;
            }, 'the editor displays the invalid Modelica name', 5000, dialog);
            assert.equal(await sourceText(), original);
            assert.equal(await editor.evaluate(input => document.querySelector(input).value, input), name);
          }
        };
        await insert('Modelica.Blocks.Sources.TimeTable', 'timeTable');
        await editor.waitVisible('.simulate-port[data-reference="timeTable.y"]');
        await editor.doubleClick(tree('timeTable'));
        const componentName = '#simulate-component-name';
        const applyComponent = '#simulate-component-apply';
        await rejectNames(componentName, '#simulate-component-dialog', applyComponent, ['gain', 'equation', 'external']);
        await editor.fill(componentName, 'sourceData');
        await editor.click(applyComponent);
        await editor.waitVisible(tree('sourceData'));

        await editor.click('#simulate-parameters-menu');
        await rejectNames('#simulate-parameters input[data-field="name"]', '#simulate-parameters-dialog',
          '#simulate-parameters-apply', ['sourceData', 'constant']);
        await editor.click('#simulate-parameters-cancel');

        await insert('Modelica.Mechanics.MultiBody.Parts.BodyShape', 'bodyShape');
        await editor.doubleClick(tree('bodyShape'));
        const propertySearch = '#simulate-property-search';
        const length = '[data-property="length"]';
        const unit = length + ' .simulate-property-type select';
        const value = length + ' input.jslab-binding';
        await editor.fill(propertySearch, 'length');
        await editor.selectOption(unit, 'mm');
        await editor.fill(value, '50');
        await editor.click('#simulate-properties-advanced');
        await editor.fill(propertySearch, '');
        assert.equal(await editor.evaluate(unit => document.querySelector(unit).value, unit), 'mm');
        assert.equal(await editor.evaluate(value => document.querySelector(value).value, value), '50');
        await editor.selectOption(unit, 'm');
        assert.equal(await editor.evaluate(value => document.querySelector(value).value, value), '0.05');
        await editor.click(applyComponent);
        await editor.waitVisible('#simulate-component-dialog', false);
        await editor.click('#simulate-save');
        await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the property change is saved');
      });
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the written model source and unit binding',
        fun: function(assert, file) {
          const project = JSON.parse(readFile(file, 'utf8'));
          assert.ok(project.source.includes('parameter Real gain=2'));
          assert.ok(project.source.includes('TimeTable sourceData'));
          assert.equal(new Map(project.component_bindings).get('bodyShape\u0000length'), '0.05');
        }
      }, assert, file);
    });
  }, { tags: ['gui', 'simulate', 'simulate-shared-properties'], timeout_ms: 95000 });

  tests.add('Simulate applies and resets individual record and initialization expressions while protecting final fields', async function(assert) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const source = `model PropertyExpressions
  Modelica.Electrical.Machines.BasicMachines.AsynchronousInductionMachines.AIM_SquirrelCage drive
    annotation(Placement(transformation(origin={-35,0},extent={{-10,-10},{10,10}})));
  Modelica.Fluid.Pipes.DynamicPipe pipe(final nNodes=2, m_flows(each start=1,each fixed=true)={3,3,3})
    annotation(Placement(transformation(origin={35,0},extent={{-10,-10},{10,10}})));
end PropertyExpressions;
`;
    await tester.runCommand(main, 'var gui_sim_loss = 25, gui_sim_friction = { PRef: 40 }, gui_sim_flow_start = 2;',
      'simulate-property-expressions-ready');
    try {
      await withSimulateProject(assert, 'PropertyExpressions', source, open => open(async editor => {
        const originalLanguage = await editor.evaluate(() => language.lang);
        const record = '[data-property="frictionParameters"]';
        const loss = '[data-property="frictionParameters.PRef"]';
        const speed = '[data-property="frictionParameters.wRef"]';
        const flow = '[data-property="m_flows"]';
        const resolved = () => editor.evaluate(() => win_simulate.resolvedCompilerSource());
        const apply = async () => {
          await editor.click('#simulate-component-apply');
          const outcome = await editor.waitFor(() => {
            if(document.querySelector('#simulate-component-dialog').hidden) return { applied: true };
            const error = win_simulate.output.querySelector('.error');
            if(error) return { applied: false, text: error.textContent,
              component: win_simulate.property_component?.name,
              parsedComponent: win_simulate.model?.components.includes(win_simulate.property_component) };
          }, 'Simulate applies the property draft or reports a validation error');
          assert.ok(outcome.applied, JSON.stringify(outcome));
        };
        const openProperties = async (name, row) => {
          await editor.doubleClick('.simulate-tree-item[data-component="' + name + '"]');
          await editor.waitVisible('#simulate-component-dialog');
          await editor.click('#simulate-properties-advanced');
          await editor.waitVisible(row);
        };
        const fields = async () => {
          await openProperties('drive', record + ' .simulate-property-fields');
          await editor.click(record + ' .simulate-property-fields');
          await editor.waitVisible(loss + ' input');
        };
        try {
          await setSimulateLanguage(editor, 'rs');
          await fields();
          assert.equal(await editor.evaluate(() =>
            document.querySelector('[data-property="frictionParameters.tauRef"] input').disabled), true);
          assert.equal(await editor.evaluate(loss => document.querySelector(loss + ' .simulate-property-name span').textContent, loss),
            'Referentni gubici trenja pri wRef');
          await editor.fill(loss + ' input', 'gui_sim_loss');
          await editor.fill(speed + ' input', '100');
          await apply();
          assert.ok(/frictionParameters\(PRef\s*=\s*25,\s*wRef\s*=\s*100\)/.test(await resolved()));

          await fields();
          await editor.click(loss + ' .simulate-property-reset');
          await apply();
          assert.ok(/frictionParameters\(wRef\s*=\s*100\)/.test(await resolved()));
          await openProperties('drive', record + ' input');
          await editor.fill(record + ' input', 'gui_sim_friction');
          await apply();
          const combined = await resolved();
          assert.ok(combined.includes('PRef = 40') && combined.includes('wRef = 100'), combined);
          await tester.runCommand(main, 'gui_sim_friction = { tauRef: 2 };', 'simulate-invalid-final-field');
          const validation = await editor.evaluate(async () => {
            try { await win_simulate.resolvedCompilerSource(); }
            catch(error) { return error.message; }
          });
          assert.ok(validation?.includes('samo za čitanje'), validation);
          await tester.runCommand(main, 'gui_sim_friction = { PRef: 40 };', 'simulate-restore-valid-record');

          await openProperties('pipe', flow + ' input');
          assert.deepEqual(await editor.evaluate(flow => ({
            start: document.querySelector(flow + ' input').value,
            finalDisabled: document.querySelector('[data-property="nNodes"] input').disabled,
            resetDisabled: document.querySelector('[data-property="nNodes"] .simulate-property-reset').disabled
          }), flow), { start: '1', finalDisabled: true, resetDisabled: true });
          await editor.fill(flow + ' input', 'gui_sim_flow_start');
          await apply();
          const initialized = await resolved();
          assert.ok(/m_flows\(each start=\s*2,each fixed=true\)=\{3,3,3\}/.test(initialized), initialized);
          await openProperties('pipe', flow + ' .simulate-property-reset');
          await editor.click(flow + ' .simulate-property-reset');
          await apply();
          const reset = await resolved();
          assert.ok(reset.includes('m_flows(each fixed=true)={3,3,3}') && reset.includes('final nNodes=2'), reset);
        } finally {
          await setSimulateLanguage(editor, originalLanguage);
        }
      }));
    } finally {
      await tester.runCommand(main, 'delete globalThis.gui_sim_loss; delete globalThis.gui_sim_friction; delete globalThis.gui_sim_flow_start;',
        'simulate-property-expressions-cleaned');
    }
  }, { tags: ['gui', 'simulate', 'simulate-property-expressions'], timeout_ms: 130000 });

  tests.add('Simulate opens a selected project, saves it and restores its window', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = (command, ...args) => filePickerHostCommand(main, fixtures['simulate-project-picker'], command, ...args);
    const model = 'model SelectedSimulateProject\n  parameter Real gain=8;\nequation\nend SelectedSimulateProject;\n';
    const project = JSON.stringify({ format: 'JSLAB Simulate', version: 1, source: model, simulation: { stop_time: 3 } });
    await picker('seed', project);
    const { open: [file], save: nativeSavePath } = await picker('paths');
    let web_viewport;
    if(!globalThis.gui_desktop) {
      await main.resizeViewport(1680, 1020);
      web_viewport = await main.nativeContentSize();
    }
    await withSimulateEditor(assert, async (editor, { requestClose, waitClosed }) => {
      if(web_viewport) {
        assert.deepEqual(await main.nativeContentSize(), web_viewport);
        await main.waitFor(([width, height]) => innerWidth === width && innerHeight === height &&
          ['main-menu-container', 'panels-container', 'status-container'].every(id =>
            Math.abs(document.getElementById(id).getBoundingClientRect().right - width) < 1),
        'opening Simulate preserves the wide Web viewport and the main layout fills it', 5000, web_viewport);
      }
      const selected = 'SelectedSimulateProject';
      const modelIs = name => editor.waitFor(name => win_simulate.model?.name === name, 'Simulate shows ' + name, 15000, name);
      const waitForPicker = kind => assert.waitFor(async () => (await picker('requests'))
        .some(request => request.kind === kind && request.delivered !== false), 'Simulate receives the ' + kind + ' picker result');
      const titles = await editor.evaluate(() => ({ open: language.currentString(11), save: language.currentString(12) }));
      const readProject = () => editor.evaluate(() => ({ name: win_simulate.model?.name, source: win_simulate.editor.getValue(),
        path: win_simulate.file_path }));
      await editor.waitFor(() => win_simulate.model?.name, 'the initial model is parsed');
      const initial = await readProject();
      await picker('prepare', 'open', 'cancel', titles.open);
      await editor.click('#simulate-open');
      await waitForPicker('open');
      assert.deepEqual(await readProject(), initial);
      if(globalThis.gui_desktop) await picker('prepare-window', 'open', 'simulate', file);
      else await picker('prepare', 'open', 'select');
      await picker('seed', '{}');
      await editor.click('#simulate-open');
      await editor.waitFor(() => win_simulate.output.querySelector('.error')?.textContent.trim(), 'invalid project data is rejected');
      assert.deepEqual(await readProject(), initial);
      await picker('seed', project);
      await editor.click('#simulate-open');
      await modelIs(selected);
      await editor.click('#simulate-simulation-settings');
      await editor.fill('#simulate-stop-time', '5');
      await editor.click('#simulate-simulation-done');
      await editor.waitFor(() => win_simulate.hasUnsavedProjectChanges(), 'changing the stop time makes the project dirty');
      await editor.click('#simulate-save');
      await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'Save writes the changed project');
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the selected file receives the updated settings',
        fun: function(assert, file) {
          assert.equal(Number(JSON.parse(readFile(file, 'utf8')).simulation.stop_time), 5);
        }
      }, assert, file);
      await editor.click('#simulate-new');
      await modelIs('ModelName');

      await picker('prepare', 'save', 'cancel', titles.save);
      await editor.click('#simulate-save');
      await waitForPicker('save');
      assert.equal(await editor.evaluate(() => win_simulate.file_path), '');
      assert.equal(await picker('read-save', 'allow-missing'), globalThis.gui_desktop ? null : '');

      if(globalThis.gui_desktop) await picker('prepare-window', 'save', 'simulate', nativeSavePath.slice(0, -'.jslmo'.length));
      else await picker('prepare', 'save', 'select');
      await editor.click('#simulate-save');
      const saved = await editor.waitFor(() => win_simulate.file_path, 'Simulate finishes saving the new portable project');
      if(globalThis.gui_desktop) assert.equal(saved, nativeSavePath);
      else assert.ok(saved.endsWith('.jslmo'));
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'read the completed portable project from its actual host file',
        fun: function(assert, saved) {
          try {
            const project = JSON.parse(readFile(saved, 'utf8'));
            assert.equal(project.format, 'JSLAB Simulate');
            assert.ok(project.source.includes('model ModelName'));
          } finally {
            if(existFile(saved)) deleteFile(saved);
          }
        }
      }, assert, saved);

      const windowSelector = '[data-window-id="simulate-window"]';
      const nativeState = () => PRDC_JSLAB_GUI_TESTER.nativeWindowState(editor);
      const state = async field => globalThis.gui_desktop ? (await nativeState())[field] : main.evaluate((selector, field) => {
        return document.querySelector(selector)?.classList.contains(field);
      }, windowSelector, field);
      const dimensions = () => editor.evaluate(() => [innerWidth, innerHeight]);
      const maximize = globalThis.gui_desktop ? () => editor.click('#win-restore') :
        () => main.click(windowSelector + ' .web-window-system-action[title-str="604"]');
      const minimize = globalThis.gui_desktop ? () => editor.click('#win-minimize') :
        () => main.click(windowSelector + ' .web-window-system-action[title-str="603"]');
      if(await state('maximized')) await maximize();
      await assert.waitFor(async () => !await state('maximized'), 'the Simulate window can be resized');
      const restoredSize = await dimensions();
      await maximize();
      await assert.waitFor(() => state('maximized'), 'the Simulate window maximizes from the title bar');
      await assert.waitFor(async () => (await dimensions()).some((value, index) => value > restoredSize[index]),
        'maximizing grows the visible Simulate content');
      if(!globalThis.gui_desktop) {
        const waitForFill = () => main.waitFor(selector => {
          const surface = document.querySelector(selector);
          const area = surface.parentElement.getBoundingClientRect();
          const bounds = surface.getBoundingClientRect();
          const content = surface.querySelector('iframe').getBoundingClientRect();
          return ['top', 'left', 'right', 'bottom'].every(edge => Math.abs(bounds[edge] - area[edge]) < 1) &&
            content.width >= bounds.width - 2 && content.bottom >= bounds.bottom - 2;
        }, 'maximized Simulate and its content fill the Web window area', 5000, windowSelector);
        await waitForFill();
        const initialSize = await dimensions();
        const viewport = await main.evaluate(() => [innerWidth, innerHeight]);
        try {
          await main.resizeViewport(Math.max(1920, viewport[0] + 160), 1040);
          await waitForFill();
          assert.ok((await dimensions())[0] > initialSize[0], 'Simulate grows with the visible Web window');
          await main.waitFor(() => {
            const right = id => document.getElementById(id).getBoundingClientRect().right;
            return ['main-menu-container', 'panels-container', 'status-container']
              .every(id => Math.abs(right(id) - innerWidth) < 1);
          }, 'the app fills the viewport behind Simulate');
        } finally {
          await main.resizeViewport(...viewport);
        }
        await waitForFill();
        await assert.waitFor(async () => (await dimensions()).every((value, index) => value === initialSize[index]),
          'maximized Simulate returns to its initial viewport size');
      }
      await maximize();
      await assert.waitFor(async () => !await state('maximized') &&
        (await dimensions()).every((value, index) => value === restoredSize[index]),
        'restoring returns Simulate to its previous content size');
      await minimize();
      await assert.waitFor(() => state('minimized'), 'the Simulate window minimizes from the title bar');
      await main.click('#simulate-menu');
      await assert.waitFor(async () => !await state('minimized'), 'the Simulate menu restores the minimized window');
      await modelIs('ModelName');
      await requestClose();
      await waitClosed();
    });
  }, { tags: ['gui', 'simulate', 'simulate-shared-window-controls'], gui_overrides: ['simulate-project-picker'], timeout_ms: 100000 });

  tests.add('Simulate keeps its translated toolbar reachable as the window resizes', async function(assert) {
    const { main } = gui_test_app;
    const original = await main.evaluate(() => ({ lang: language.lang, viewport: [innerWidth, innerHeight] }));
    const managed = '[data-window-id="simulate-window"]';
    const verifyToolbar = async (editor, lang) => {
      await editor.waitFor(() => document.getElementById('simulate-menu-container').clientWidth > 0,
        'the Simulate toolbar is laid out');
      const layout = await editor.evaluate(() => {
        const menu = document.getElementById('simulate-menu-container');
        const run = document.getElementById('simulate-simulate');
        return { viewport: innerWidth, language: language.lang, label: run.title, expected: language.currentString('omjsl-8419'),
          content: menu.scrollWidth, available: menu.clientWidth, rawMarkup: document.body.textContent.includes('<lang class=') };
      });
      assert.equal(layout.language, lang, JSON.stringify(layout));
      assert.equal(layout.label, layout.expected, JSON.stringify(layout));
      assert.ok(layout.content <= layout.available && !layout.rawMarkup, JSON.stringify(layout));
    };
    const restoreLanguage = async () => {
      if(await main.evaluate(() => language.lang) === original.lang) return;
      if(globalThis.gui_desktop) {
        await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
      }
      await selectMainLanguage(main, original.lang);
    };
    try {
      if(globalThis.gui_desktop) {
        await withSimulateEditor(assert, async editor => {
          try {
            for(const width of [760, 900, 1400]) {
              await editor.resizeViewport(width, 650);
              for(const lang of ['en', 'rs', 'rsc']) {
                await setSimulateLanguage(editor, lang);
                await verifyToolbar(editor, lang);
              }
            }
          } finally {
            await editor.restoreViewport();
          }
        });
      } else {
        for(const width of [800, 1440]) {
          await withSimulateEditor(assert, async editor => {
            const bounds = await main.evaluate(selector => {
              const area = jslab_web.window_manager.container.getBoundingClientRect();
              const pane = document.querySelector(selector).getBoundingClientRect();
              return { inside: pane.left >= area.left && pane.right <= area.right &&
                pane.top >= area.top && pane.bottom <= area.bottom, width: pane.width };
            }, managed);
            assert.equal(bounds.inside, true, JSON.stringify(bounds));
            assert.ok(width === 800 ? bounds.width < width : bounds.width >= 1000, JSON.stringify(bounds));
            await main.withPointerDrag(managed + ' .web-window-resize-handle.se', move => move(-260, 0));
            await main.waitFor((selector, before) => document.querySelector(selector).getBoundingClientRect().width < before,
              'the Simulate frame follows its visible resize handle', 5000, managed, bounds.width);
            for(const lang of ['en', 'rs', 'rsc']) {
              await setSimulateLanguage(editor, lang);
              await verifyToolbar(editor, lang);
            }
          }, async main => {
            await main.resizeViewport(width, 650);
            await main.click('#simulate-menu');
          });
        }
      }
    } finally {
      if(!globalThis.gui_desktop) await main.resizeViewport(...original.viewport);
      await restoreLanguage();
    }
  }, { tags: ['gui', 'simulate', 'simulate-responsive-window'], timeout_ms: 90000 });

  tests.add('Native Simulate restores saved window bounds and recovers an offscreen position', async function(assert) {
    const { main } = gui_test_app;
    const key = 'simulateWinBounds';
    const windowState = window => PRDC_JSLAB_GUI_TESTER.nativeWindowState(window);
    const original = await main.evaluate(key => win_main.platform.store.get(key) ?? null, key);
    const { workArea } = await windowState(main);
    const width = Math.min(900, workArea.width);
    const height = Math.min(550, workArea.height);
    const bounds = { x: workArea.x + Math.floor((workArea.width - width) / 4),
      y: workArea.y + Math.floor((workArea.height - height) / 4), width, height };
    const save = value => main.evaluate((key, value) => {
      const store = win_main.platform.store;
      if(value === null) store.delete(key);
      else store.set(key, value);
    }, key, value);
    try {
      await save({ bounds, maximize: true });
      await withSimulateEditor(assert, async (editor, { requestClose, waitClosed }) => {
        await assert.waitFor(async () => (await windowState(editor)).maximized, 'Simulate opens maximized from saved settings');
        assert.deepEqual((await windowState(editor)).normalBounds, bounds);
        await requestClose();
        await waitClosed();
      });

      await save({ bounds: { ...bounds, x: workArea.x + 100000, y: workArea.y + 100000 }, maximize: false });
      await withSimulateEditor(assert, async (editor, { requestClose, waitClosed }) => {
        const { normalBounds, workArea, maximized } = await windowState(editor);
        assert.equal(maximized, false);
        assert.deepEqual([normalBounds.width, normalBounds.height], [width, height]);
        assert.ok(normalBounds.x >= workArea.x && normalBounds.y >= workArea.y &&
          normalBounds.x + normalBounds.width <= workArea.x + workArea.width &&
          normalBounds.y + normalBounds.height <= workArea.y + workArea.height, JSON.stringify(normalBounds));
        await requestClose();
        await waitClosed();
      });
    } finally {
      await save(original);
    }
  }, { tags: ['gui', 'simulate', 'native-window-bounds'], gui_requires: ['native-main-window-controls'], timeout_ms: 65000 });

  tests.add('Simulate keeps vendor labels and property help within the Modelica namespace', async function(assert, fixtures) {
    const library = `within Modelica;
package GuiVendor
  block Gain42 "Vendor block description"
    parameter Real gain=42 "Vendor gain help";
  end Gain42;
end GuiVendor;
`;
    const source = await fixtures['file-input-sources'].write('GuiVendor.mo', library);
    const model = 'model GuiVendorProject\nequation\nend GuiVendorProject;\n';
    await withSimulateProject(assert, 'GuiVendorProject', model, open => open(async editor => {
      const original = await editor.evaluate(() => language.lang);
      try {
        await setSimulateLanguage(editor, 'rsc');
        await editor.click('#simulate-library-open');
        await editor.chooseFiles('#simulate-library-import-file', [source]);
        await editor.waitFor(() => win_simulate.project_libraries.length || win_simulate.output.querySelector('.error'),
          'the actual compiler imports the namespaced library', 30000);
        const imported = await editor.evaluate(() => ({ roots: win_simulate.project_libraries[0]?.roots,
          diagnostics: win_simulate.output.textContent }));
        assert.deepEqual(imported.roots, ['Modelica.GuiVendor'], JSON.stringify(imported));
        await editor.fill('#simulate-library-search', 'Modelica.GuiVendor.Gain42');
        const card = '#simulate-library-items [data-library-type="Modelica.GuiVendor.Gain42"]';
        await editor.waitFor(card => document.querySelector(card)?.getClientRects().length, 'the vendor block is visible', 15000, card);
        assert.deepEqual(await editor.evaluate(card => {
          const element = document.querySelector(card);
          return [element.textContent, element.title];
        }, card), ['Gain42', 'Vendor block description']);
        await editor.click(card);
        const component = '#simulate-tree .simulate-tree-item[data-component]';
        await editor.waitVisible(component);
        assert.equal(await editor.evaluate(component => document.querySelector(component + ' .simulate-tree-type').textContent,
          component), 'Gain42');
        await editor.doubleClick(component);
        await editor.waitVisible('[data-property="gain"] .simulate-property-name span');
        assert.deepEqual(await editor.evaluate(() => [document.querySelector('#simulate-component-summary strong').textContent,
          document.querySelector('[data-property="gain"] .simulate-property-name span').textContent]), ['Gain42', 'Vendor gain help']);
        assert.ok(await editor.evaluate(() => document.querySelector('#simulate-component-summary').textContent.includes('Vendor block description')));
        await editor.click('#simulate-component-cancel');
      } finally {
        await setSimulateLanguage(editor, original);
      }
    }));
  }, { tags: ['gui', 'simulate', 'simulate-shared-vendor-namespace'], gui_overrides: ['file-input-sources'], timeout_ms: 90000 });

  tests.add('Simulate imports a standalone Modelica block and reopens it with its properties intact', async function(assert, fixtures) {
    const model = 'model ExternalProject\nequation\nend ExternalProject;\n';
    const library = `block External "External description"
  parameter Real gain=2 "External gain";
  parameter Real distance(unit="mm", displayUnit="m")=1000 "Vendor travel distance";
  final parameter Real fixedGain=1 "Vendor fixed gain";
  Real y;
equation
  y=gain;
end External;
`;
    const source = await fixtures['file-input-sources'].write('External.mo', library);
    await withSimulateProject(assert, 'ExternalProject', model, async (open, file) => {
      const external = '#simulate-tree .simulate-tree-item[data-component="external1"]';
      const block = '#simulate-library-items [data-library-type="External"]';
      const gain = '[data-property="gain"] input.jslab-binding';
      const distance = '[data-property="distance"]';
      const inspectLibrary = async editor => {
        await editor.fill('#simulate-library-search', 'External');
        await editor.waitVisible(block);
        assert.deepEqual(await editor.evaluate(block => {
          const button = document.querySelector(block);
          return { label: button.textContent, help: button.title, disabled: button.disabled };
        }, block), { label: 'External', help: 'External description', disabled: false });
      };
      await open(async (editor, { requestClose, waitClosed }) => {
        await editor.click('#simulate-library-open');
        await editor.chooseFiles('#simulate-library-import-file', [source]);
        await editor.waitVisible(block);
        await inspectLibrary(editor);
        await editor.click(block);
        await editor.doubleClick(external);
        await editor.waitVisible(gain);
        assert.equal(await editor.evaluate(gain => document.querySelector(gain).placeholder, gain), '2');
        const imported = await editor.waitFor(distance => {
          const amount = document.querySelector(distance + ' input.jslab-binding');
          const unit = document.querySelector(distance + ' select');
          const locked = document.querySelector('[data-property="fixedGain"] input');
          if(amount && unit && locked) return { unit: unit.value, defaultValue: amount.placeholder, disabled: locked.disabled,
            resetDisabled: locked.closest('[data-property]').querySelector('.simulate-property-reset').disabled };
        }, 'the imported block exposes its display units and final property', 10000, distance);
        assert.deepEqual(imported, { unit: 'm', defaultValue: '1', disabled: true, resetDisabled: true });
        await editor.fill(gain, '4');
        await editor.fill(distance + ' input.jslab-binding', '2');
        await editor.click('#simulate-component-apply');
        await editor.waitVisible('#simulate-component-dialog', false);
        await editor.click('#simulate-save');
        await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the external library and binding are saved');
        await requestClose();
        await waitClosed();
      });
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify that the project contains the original external Modelica source',
        fun: function(assert, file, data) {
          const project = JSON.parse(readFile(file, 'utf8'));
          assert.ok(project.source.includes('External external1'));
          assert.deepEqual(project.libraries[0].files, [{ path: 'External.mo', data }]);
          assert.equal(new Map(project.component_bindings).get('external1\u0000gain'), '4');
          assert.equal(new Map(project.component_bindings).get('external1\u0000distance'), '2000');
        }
      }, assert, file, Buffer.from(library).toString('base64'));
      await open(async editor => {
        const original = await editor.evaluate(() => language.lang);
        try {
          await setSimulateLanguage(editor, 'rsc');
          await editor.click('#simulate-library-open');
          await inspectLibrary(editor);
          await editor.click('#simulate-library-close');
          await editor.doubleClick(external);
          await editor.waitFor(selector => document.querySelector(selector)?.value === '4', 'the reopened external block has its saved binding',
            15000, gain);
          const displayed = await editor.evaluate(distance => {
            const row = document.querySelector(distance);
            return { value: row.querySelector('input.jslab-binding').value, unit: row.querySelector('select').value,
              label: row.querySelector('.simulate-property-name span').textContent };
          }, distance);
          assert.deepEqual(displayed, { value: '2', unit: 'm', label: 'Vendor travel distance' });
          await editor.click('#simulate-component-cancel');
        } finally {
          await setSimulateLanguage(editor, original);
        }
      });
    });
  }, { tags: ['gui', 'simulate', 'simulate-shared-import'], gui_overrides: ['file-input-sources'], timeout_ms: 130000 });

  tests.add('Simulate selects a Modelica folder entry and reopens its model with the original resources', async function(assert, fixtures) {
    const files = fixtures['file-input-sources'];
    const model = 'model FolderProject\nequation\nend FolderProject;\n';
    const source = `block ZProbe "External probe description"
  output Real y;
equation
  y=5;
  annotation(Icon(graphics={Bitmap(extent={{-100,-100},{100,100}},fileName="modelica://ZProbe/Resources/icon.svg")}));
end ZProbe;
`;
    const assets = {
      'AUnused.mo': 'block AUnused\nend AUnused;\n',
      'ZProbe.mo': source,
      'Resources/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#19a461"/></svg>',
      'Resources/body.obj': 'mtllib colors.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl pink\nf 1 2 3\n',
      'Resources/colors.mtl': 'newmtl pink\nKd 1 0.2 0.5\n',
      'Resources/data.bin': Buffer.from(Array.from({ length: 256 }, (_, index) => index))
    };
    const folder = await writeLibraryInputFolder(files, 'LooseParts', assets);
    await withSimulateProject(assert, 'FolderProject', model, async (open, file) => {
      const entry = '#simulate-library-entry';
      const choice = '#simulate-library-entry-choice';
      const item = '#simulate-library-items [data-library-type="ZProbe"]';
      const icon = '.simulate-component[data-component="zProbe"] image';
      await open(async (editor, { requestClose, waitClosed }) => {
        const folderInput = '#simulate-library-import-folder';
        await editor.click('#simulate-library-open');
        await files.withReadGate(editor, 'LooseParts/ZProbe.mo', async gate => {
          await editor.chooseFiles(folderInput, [folder]);
          await gate.waitForRead();
          await editor.click('#simulate-library-close');
          await editor.waitVisible('#simulate-library-dialog', false);
          await gate.release();
          await editor.waitFor(() => !win_simulate.busy && !document.querySelector('#simulate-library-folder').value,
            'the real folder read completes after closing the library', 10000);
          assert.deepEqual(await editor.evaluate(() => ({
            imports: win_simulate.project_libraries.length,
            pending: win_simulate.pending_library_import,
            choiceHidden: document.querySelector('#simulate-library-entry-choice').hidden
          })), { imports: 0, pending: null, choiceHidden: true });
        });
        await editor.click('#simulate-library-open');
        const chooseFolder = async () => {
          await editor.chooseFiles(folderInput, [folder]);
          await editor.waitVisible(choice, true);
          assert.deepEqual(await editor.evaluate(entry => [...document.querySelector(entry).options].map(option => option.value), entry),
            ['AUnused.mo', 'ZProbe.mo']);
          assert.equal(await editor.evaluate(() => win_simulate.project_libraries.length), 0);
        };
        await chooseFolder();
        await editor.click('#simulate-library-entry-cancel');
        await editor.waitVisible(choice, false);
        assert.equal(await editor.evaluate(() => win_simulate.project_libraries.length), 0);
        await chooseFolder();
        const originalLanguage = await editor.evaluate(() => language.lang);
        try {
          for(const [language, label] of [['en', 'Source file'], ['rs', 'Izvorna datoteka'], ['rsc', 'Изворна датотека']]) {
            await setSimulateLanguage(editor, language);
            await editor.waitFor(label => document.querySelector('label[for="simulate-library-entry"]').innerText.trim() === label,
              'the open entry selector uses the live interface language', 5000, label);
            await editor.waitVisible(choice);
          }
          await editor.selectOption(entry, 'ZProbe.mo');
          await editor.click('#simulate-library-entry-import');
          await editor.waitVisible(choice, false);
          await editor.waitFor(() => !win_simulate.busy && win_simulate.project_libraries.some(library => library.entry === 'ZProbe.mo'),
            'the compiler finishes importing the selected folder entry', 90000);
          await editor.fill('#simulate-library-search', 'ZProbe');
          await editor.waitVisible(item);
          assert.deepEqual(await editor.evaluate(item => {
            const button = document.querySelector(item);
            return [button.textContent, button.title];
          }, item), ['ZProbe', 'External probe description']);
        } finally {
          await setSimulateLanguage(editor, originalLanguage);
        }
        await editor.click(item);
        await editor.waitVisible(icon);
        await editor.click('#simulate-save');
        await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the imported folder is saved with the model');
        await requestClose();
        await waitClosed();
      });
      const archived = Object.fromEntries(Object.entries(assets).map(([name, data]) => [name, Buffer.from(data).toString('base64')]));
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the chosen entry and every byte of its archived resources',
        fun: function(assert, file, archived) {
          const project = JSON.parse(readFile(file, 'utf8'));
          assert.equal(project.libraries.length, 1);
          const library = project.libraries[0];
          assert.equal(library.entry, 'ZProbe.mo');
          assert.deepEqual(library.roots, ['ZProbe']);
          assert.deepEqual(Object.fromEntries(library.files.map(({ path, data }) => [path, data])), archived);
        }
      }, assert, file, archived);
      await open(async editor => {
        await editor.waitVisible(icon);
        await editor.click('#simulate-simulate');
        await editor.waitFor(() => !win_simulate.busy && (win_simulate.result || win_simulate.output.querySelector('.error')),
          'the reopened project finishes solving', 120000);
        const result = await editor.evaluate(() => ({ values: Array.from(win_simulate.result?.data['zProbe.y'] || []),
          diagnostics: win_simulate.output.textContent }));
        assert.ok(result.values.length > 1 && result.values.every(value => value === 5), result.diagnostics);
      });
    });
  }, { tags: ['gui', 'simulate', 'simulate-shared-folder-import'], gui_overrides: ['file-input-sources'], timeout_ms: 225000 });

  tests.add('Simulate imports a packaged library and solves its inherited block after reopening', async function(assert, fixtures) {
    const project = 'model PackagedProject\nequation\nend PackagedProject;\n';
    const source = `package LocalPackage "External package description"
  partial block Base
    parameter Real gain=4 "Inherited external gain";
  end Base;
  block Probe "External probe description"
    extends Base;
    output Real y;
  equation
    y=gain;
    annotation(Icon(graphics={Bitmap(extent={{-100,-100},{100,100}},fileName="modelica://LocalPackage/Resources/icon.svg")}));
  end Probe;
end LocalPackage;
`;
    const binary = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
    const folder = await writeLibraryInputFolder(fixtures['file-input-sources'], 'LocalPackage', {
      'package.mo': source,
      'Resources/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#128ac4"/></svg>',
      'Resources/data.bin': binary
    });
    await withSimulateProject(assert, 'PackagedProject', project, async (open, file) => {
      const item = '#simulate-library-items [data-library-type="LocalPackage.Probe"]';
      const icon = '.simulate-component[data-component="probe"] image';
      await open(async (editor, { requestClose, waitClosed }) => {
        await editor.click('#simulate-library-open');
        await editor.chooseFiles('#simulate-library-import-folder', [folder]);
        const original = await editor.evaluate(() => language.lang);
        try {
          await editor.waitFor(() => !win_simulate.busy && win_simulate.project_libraries.some(library => library.entry === 'package.mo'),
            'the compiler finishes importing the package', 90000);
          const categories = '#simulate-library-categories';
          const recommended = categories + ' [data-library-type=""]';
          const packageCategory = categories + ' [data-library-type="LocalPackage"]';
          const cards = () => editor.evaluate(() => [...document.querySelectorAll('#simulate-library-items button')]
            .map(button => button.querySelector('span')?.textContent ?? button.textContent));
          await editor.click(recommended);
          const initial = await cards();
          assert.equal(initial.length, 10);
          await fixtures['simulate-worker-reply'](editor, { command: 'library-classes', request: { parent: 'LocalPackage' } }, async gate => {
            await editor.click(packageCategory);
            const reply = await assert.waitFor(gate.ready, 'the actual compiler returns the imported package category', 30000);
            assert.ok(reply.success && reply.count > 0, JSON.stringify(reply));
            await editor.click(recommended);
            await editor.waitVisible(recommended + '[aria-selected="true"]');
            assert.deepEqual(await cards(), initial);
            const request = await gate.release();
            await editor.waitFor(id => !win_simulate.compiler.pending.has(id), 'the delayed compiler reply reaches the editor', 5000, request);
            await editor.waitVisible(recommended + '[aria-selected="true"]');
            assert.deepEqual(await cards(), initial);
          });
          await setSimulateLanguage(editor, 'rs');
          await editor.fill('#simulate-library-search', 'LocalPackage.Probe');
          await editor.waitVisible(item);
          assert.deepEqual(await editor.evaluate(item => {
            const button = document.querySelector(item);
            return [button.textContent, button.title];
          }, item), ['Probe', 'External probe description']);
        } finally {
          await setSimulateLanguage(editor, original);
        }
        await editor.waitVisible('#simulate-library-entry-choice', false);
        await editor.click(item);
        await editor.waitVisible(icon);
        await editor.click('#simulate-save');
        await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the package and its resources are saved');
        await requestClose();
        await waitClosed();
      });
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the packaged project keeps its complete binary resource',
        fun: function(assert, file, binary) {
          const library = JSON.parse(readFile(file, 'utf8')).libraries[0];
          assert.equal(library.entry, 'package.mo');
          assert.deepEqual(library.roots, ['LocalPackage']);
          assert.equal(library.files.length, 3);
          assert.equal(library.files.find(file => file.path === 'Resources/data.bin').data, binary);
        }
      }, assert, file, binary.toString('base64'));
      await open(async editor => {
        await editor.waitVisible(icon);
        await editor.click('#simulate-simulate');
        await editor.waitFor(() => !win_simulate.busy && (win_simulate.result || win_simulate.output.querySelector('.error')),
          'the inherited block solves after reopening the package', 120000);
        const result = await editor.evaluate(() => {
          const data = win_simulate.result?.data || {};
          return { samples: data.time?.length, values: Array.from(data['probe.y'] || []), diagnostics: win_simulate.output.textContent };
        });
        assert.ok(result.samples > 1 && result.values.length && result.values.every(value => value === 4), result.diagnostics);
      });
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the inherited result published to the Command Window workspace',
        fun: function(assert) { assert.equal(simulation.get('probe.y').at(-1), 4); }
      }, assert);
    });
  }, { tags: ['gui', 'simulate', 'simulate-shared-folder-package'],
    gui_overrides: ['file-input-sources', 'simulate-worker-reply'], timeout_ms: 225000 });

  tests.add('Simulate updates diagram icons, library labels and property help when the interface language changes', async function(assert) {
    const source = `model LocalizedModel
  Modelica.Electrical.Digital.Delay.InertialDelay delay1 annotation(Placement(transformation(origin={-40,0},extent={{-10,-10},{10,10}})));
  Modelica.Fluid.Pipes.DynamicPipe pipe1 annotation(Placement(transformation(origin={0,0},extent={{-10,-10},{10,10}})));
  Modelica.Mechanics.MultiBody.Parts.BodyShape body1 annotation(Placement(transformation(origin={40,0},extent={{-10,-10},{10,10}})));
end LocalizedModel;
`;
    await withSimulateProject(assert, 'LocalizedModel', source, async open => {
      await open(async editor => {
        const original = await editor.evaluate(() => language.lang);
        const drawing = '.simulate-component[data-component="delay1"] .component-icon';
        const library = '#simulate-library-items';
        const tree = '#simulate-library-categories';
        const search = '#simulate-library-search';
        const pressure = '[data-property="p_a_start"]';
        const length = '[data-property="length"] .simulate-property-name span';
        const transform = () => editor.evaluate(() => document.querySelector('#simulate-diagram-layer').getAttribute('transform'));
        const visibleLabel = (selector, expected) => editor.waitFor((selector, expected) =>
          [...document.querySelectorAll(selector)].some(element => element.textContent.includes(expected)),
        'the visible label includes ' + expected, 10000, selector, expected);
        await editor.waitVisible(drawing + ' text');
        await editor.click('#simulate-diagram-fit');
        const fitted = await transform();
        try {
          for(const [code, inertial, delay, category, pressureType, pressureHelp, lengthHelp] of [
            ['en', 'Inertial', 'Delay', 'Complex Blocks', 'Absolute Pressure', 'Start value of pressure at port a', 'Length of shape'],
            ['rs', 'Inercijalno', 'Kašnjenje', 'Kompleksni blokovi', 'Apsolutni pritisak', 'Početna vrednost pritiska na priključku a', 'Dužina oblika'],
            ['rsc', 'Инерцијално', 'Кашњење', 'Комплексни блокови', 'Апсолутни притисак', 'Почетна вредност притиска на прикључку a', 'Дужина облика']
          ]) {
            await setSimulateLanguage(editor, code);
            await visibleLabel(drawing, inertial);
            await visibleLabel(drawing, delay);
            assert.equal(await transform(), fitted);
            await editor.click('#simulate-library-open');
            await editor.click(tree + ' [data-library-type="Modelica"]');
            const complex = tree + ' [data-library-type="Modelica.ComplexBlocks"]';
            await visibleLabel(complex, category);
            if(code === 'rs') assert.ok(await editor.evaluate(complex => document.querySelector(complex).title.includes('kompleksnim signalima'), complex));
            await editor.fill(search, 'InertialDelay');
            await visibleLabel(library + ' [data-library-type="Modelica.Electrical.Digital.Delay.InertialDelay"] svg', delay);
            await editor.click('#simulate-library-close');

            await editor.doubleClick('.simulate-tree-item[data-component="pipe1"]');
            await editor.fill('#simulate-property-search', 'p_a_start');
            await visibleLabel(pressure + ' .simulate-property-name span', pressureHelp);
            assert.equal(await editor.evaluate(pressure => document.querySelector(pressure + ' .simulate-property-type').title, pressure), pressureType);
            await editor.click('#simulate-component-cancel');
            await editor.doubleClick('.simulate-tree-item[data-component="body1"]');
            await editor.fill('#simulate-property-search', 'length');
            await visibleLabel(length, lengthHelp);
            assert.equal(await editor.evaluate(length => document.querySelector(length).title, length), lengthHelp);
            await editor.click('#simulate-component-cancel');
          }
        } finally {
          await setSimulateLanguage(editor, original);
        }
      });
    });
  }, { tags: ['gui', 'simulate', 'simulate-shared-localization'], timeout_ms: 135000 });
}

exports.MODULE_TESTS = tests;
