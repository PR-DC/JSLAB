/**
 * @file Figure menu and serial-terminal renderer controls
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const { observeRendererClose } = require('../../../tester/fixtures/plot-renderer');
const { withSerialTerminal } = require('../../../tester/fixtures/serial-hardware');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const command = PRDC_JSLAB_GUI_TESTER;
  const menu = '#figure-menu-container';
  const toggle = '#figure-menu-button';
  const canvas = '#figure-content .plot-cont';
  const options = { tags: ['gui', 'figure-menu-migration'], timeout_ms: 45000 };

  /** Opens a plotted figure through the Command Window and drives its real renderer. */
  async function withFigure(assert, fid, trace, action) {
    try {
      const window = await command.runWorkspaceTest({
        name: 'create a real plotted figure',
        return_value: true,
        fun: async function(assert, fid, trace) {
          figure(fid);
          const graph = plot(trace);
          if(trace.z) graph.view(150, 20);
          else graph.xlim([0, 8]);
          await graph.ready;
          const owner = jsl.inter.figures.getFigure(fid);
          return { wid: owner.wid, title: owner.dom.title };
        }
      }, assert, fid, trace);
      await command.withManagedWindow(window.wid, window.title, (surface, host) => action(surface, host, window.wid));
    } finally {
      await command.runCommand(gui_test_app.main, 'if(jsl.inter.figures.getFigure(' + fid + ')) await jsl.inter.figures.closeFigure(' + fid + ');',
        'figure-menu-test-cleaned');
    }
  }

  tests.add('Figure UI controls use shared widgets and update an existing plot', async function(assert) {
    const fid = 318;
    await withFigure(assert, fid, { x: [0, 1], y: [0, 2] }, async surface => {
      const { main } = gui_test_app;
      await command.runCommand(main, [
        'var guiFigureControlValue = 2;',
        'var guiFigureControlPlot = gcf().plot;',
        'var guiFigureControlOptions = {};',
        'const tabs = await uitabgroup(' + fid + ', { title: "Figure settings" });',
        'const plotTab = await uitab(tabs, { title: "Plot" });',
        'const settingsTab = await uitab(tabs, { title: "Settings" });',
        'const mainPanel = await uipanel(plotTab, { title: "Figure settings" });',
        'await uicontrol(mainPanel, { style: "text", label: "Adjust the curve" });',
        'await uicontrol(mainPanel, { type: "slider", label: "Amplitude", min: 0, max: 4, value: 2 }, async value => {',
        '  await Promise.resolve();',
        '  guiFigureControlValue = value;',
        '  return guiFigureControlPlot.update({ y: [0, value] });',
        '});',
        'await uicontrol({ style: "pushbutton", label: "Reset" }, () => { guiFigureControlValue = 0; });',
        'await uicontrol(settingsTab, { style: "togglebutton", label: "Hold" }, value => { guiFigureControlOptions.hold = value; });',
        'await uicontrol(settingsTab, { style: "radiobutton", label: "Direction", choices: [1, -1] }, value => { guiFigureControlOptions.direction = value; });',
        'await uicontrol(settingsTab, { style: "listbox", label: "Channels", choices: ["X", "Y", "Z"], multiple: true, value: ["X"] },',
        '  value => { guiFigureControlOptions.channels = value; });',
        'await uicontrol(settingsTab, { style: "edit", label: "Plot title", value: "Simulated motor" });',
        'await uicontrol(settingsTab, { style: "edit", label: "Notes", multiline: true }, value => { guiFigureControlOptions.notes = value; });'
      ].join('\n'), 'figure-ui-controls-created');
      const slider = '#figure-controls input.ui.slider';
      await surface.waitVisible(slider + ':enabled');
      await surface.waitFor(() => {
        const plot = document.querySelector('#figure-content .plot-cont')?.getBoundingClientRect();
        const controls = document.querySelector('#figure-controls')?.getBoundingClientRect();
        return plot?.height > 0 && controls?.height > 0 && plot.bottom <= controls.top;
      }, 'the controls fit under the plot');
      const geometry = await surface.evaluate(() => {
        const [first, second] = [...document.querySelectorAll('#figure-controls [role=tab]')]
          .map(tab => tab.getBoundingClientRect());
        const widget = document.querySelector('#figure-controls .ui-control-slider');
        const caption = widget.querySelector('.ui-control-label').getBoundingClientRect();
        const track = widget.querySelector('.ui-control-slider-track').getBoundingClientRect();
        const input = widget.querySelector('input').getBoundingClientRect();
        const readout = widget.querySelector('output').getBoundingClientRect();
        return {
          tabsAlongside: first.top === second.top && first.right <= second.left,
          clearanceAbove: input.top - Math.max(caption.bottom, track.top),
          clearanceBelow: track.bottom - input.bottom,
          readoutAlongside: readout.left >= input.right && readout.bottom > input.top
        };
      });
      assert.ok(geometry.tabsAlongside);
      assert.ok(geometry.clearanceAbove >= 20 && geometry.clearanceBelow >= 20);
      assert.ok(geometry.readoutAlongside);
      await surface.click(slider);
      await surface.press('End');
      await surface.waitFor(() => globalThis.plot?.plot_cont?.data?.[0]?.y?.[1] === 4, 'the slider updates the same figure');
      await surface.click('#figure-controls button.ui.blue');
      await surface.waitVisible('#figure-controls .ui-layout-panel .ui-control-label');
      await surface.click('#figure-controls [role=tab]:first-child');
      await surface.press('ArrowRight');
      await surface.waitVisible('#figure-controls [role=tab]:nth-child(2)[aria-selected=true]');
      await surface.waitVisible(slider, false);
      await surface.waitFor(() => {
        const input = document.querySelector('#figure-controls .ui-control-text input');
        const field = input?.getBoundingClientRect();
        const cell = input?.parentElement.getBoundingClientRect();
        return field?.width > 0 && field.left >= cell.left && field.right <= cell.right + 0.5;
      }, 'the plot title input fits its control column');
      await surface.click('#figure-controls button[aria-pressed=false]');
      await surface.waitVisible('#figure-controls button[aria-pressed=true]');
      await surface.click('#figure-controls .ui-control-radio label:nth-of-type(2) .checkmark');
      await surface.click('#figure-controls select[multiple] option:first-child');
      await surface.press('End', 8);
      await surface.click('#figure-controls textarea.ui');
      await surface.type('Motor notes');
      await surface.press('Tab');
      await surface.click('#figure-controls [role=tab]:first-child');
      await surface.waitVisible(slider + ':enabled');
      await command.runCommand(main, [
        'if(guiFigureControlValue !== 0 || !guiFigureControlOptions.hold || guiFigureControlOptions.direction !== -1 ||',
        '  guiFigureControlOptions.channels?.join(",") !== "X,Y,Z" || guiFigureControlOptions.notes !== "Motor notes")',
        '  throw Error("Figure UI control values did not reach the workspace");'
      ].join('\n'),
        'figure-ui-button-invoked');
    });
  }, { tags: ['gui', 'integration', 'live-script-controls'], timeout_ms: 45000 });

  if(globalThis.gui_desktop) {
    tests.add('Native Figure PDF export reports a live print error and settles when its window closes', async function(assert, fixtures) {
      const print = fixtures['native-figure-print'];
      const fid = 747;
      const trace = { x: [0, 1, 2], y: [1, 5, 2] };
      let retired;
      await withFigure(assert, fid, trace, async (surface, _host, wid) => {
        retired = wid;
        await surface.waitVisible(canvas);
        await command.runWorkspaceTest({
          name: 'print an actual Figure and report invalid native paper dimensions',
          fun: async function(assert, wid) {
            const pdf = await printWindowToPdf(wid, { pageSize: 'A4' });
            assert.equal(String.fromCharCode(...pdf.subarray(0, 5)), '%PDF-');
            await assert.rejects(printWindowToPdf(wid, { pageSize: { width: 0, height: 0 } }), /pageSize|width|size/i);
          }
        }, assert, wid);
        await print.arm(wid);
        const pending = command.runWorkspaceTest({
          name: 'print the Figure while its real native close is in flight',
          fun: async function(assert, wid) {
            const options = { pageSize: { width: 0, height: 0 } };
            assert.equal(await printWindowToPdf(wid, options), false);
            assert.equal(await printWindowToPdf(wid, options), false);
          }
        }, assert, wid);
        void pending.catch(() => {});
        try {
          await assert.waitFor(async () => (await print.status()).settled, 'the real Chromium print rejects before its held reply');
          assert.deepEqual(await print.status(), { settled: true, failed: true, destroyed: false });
          await print.close();
          await assert.waitFor(async () => (await print.status()).destroyed, 'the native Figure renderer closes before the print reply');
        } finally {
          await print.release();
          await pending;
        }
      });
      await withFigure(assert, fid, trace, async (surface, _host, wid) => {
        assert.notEqual(wid, retired);
        await surface.waitVisible(canvas);
        await command.runWorkspaceTest({
          name: 'the replacement Figure can print after retirement',
          fun: async function(assert, wid) {
            const pdf = await printWindowToPdf(wid, { pageSize: 'A4' });
            assert.equal(String.fromCharCode(...pdf.subarray(0, 5)), '%PDF-');
          }
        }, assert, wid);
      });
    }, { tags: ['gui', 'native-figure-print-retirement'], gui_overrides: ['native-figure-print'], timeout_ms: 60000,
      expected_runtime_errors: [/^Error occurred in handler for 'print-sub-win-to-pdf': \[?Error: Invalid print parameters: paper width is zero or negative\]?$/] });
  }

  tests.add('The 2D figure menu changes the live plot, dismisses outside and retires hover on close', async function(assert) {
    const { main } = gui_test_app;
    const fid = 709;
    await withFigure(assert, fid, { x: [0, 1, 2], y: [1, 5, 2] }, async surface => {
      await surface.click(toggle);
      await surface.waitVisible(menu + '.active');
      await surface.waitVisible('#rotate-menu, #rotate-menu-3d', false);
      for(const mode of ['pan', 'zoom']) {
        await surface.click('#' + mode + '-menu');
        await surface.waitFor(mode => plot.plot_cont.layout.dragmode === mode,
          'the actual Plotly drag mode changes to ' + mode, 5000, mode);
      }
      const waitRange = (description, minimum, maximum) => surface.waitFor((minimum, maximum) => {
        const range = plot.plot_cont._fullLayout.xaxis.range;
        const span = range[1] - range[0];
        if(span > minimum && span < maximum) return range;
      }, description, 5000, minimum, maximum);
      assert.deepEqual(await waitRange('the configured x-axis limits are applied', 7.99, 8.01), [0, 8]);
      await surface.click('#zoom-in-menu');
      const zoomed = await waitRange('Zoom In narrows the visible range', 0, 7.99);
      await surface.click('#zoom-out-menu');
      await waitRange('Zoom Out widens the visible range', zoomed[1] - zoomed[0] + 0.01, Number.MAX_VALUE);
      await surface.click('#fit-menu');
      const fit = await waitRange('Fit shows the data range', 2, 4);
      assert.ok(fit[0] <= 0 && fit[1] >= 2);
      await surface.click('#reset-menu');
      assert.deepEqual(await waitRange('Reset restores the configured x-axis limits', 7.99, 8.01), [0, 8]);
      await surface.hover('#zoom-menu');
      await surface.waitVisible(menu + '.hovered');
      await surface.hover(canvas);
      await surface.waitVisible(menu + '.hovered', false);
      await surface.click(canvas);
      await surface.waitVisible(menu + '.active', false);
      await command.runCommand(main, 'hideFigureMenu();', 'figure-menu-hidden');
      await surface.waitVisible(toggle, false);
      await command.runCommand(main, 'showFigureMenu();', 'figure-menu-shown');
      await surface.waitVisible(toggle);
      await surface.click(toggle);
      await surface.hover('#zoom-menu');
      await surface.waitVisible(menu + '.hovered');
      await surface.hover(canvas);
      await command.runWorkspaceTest({
        name: 'closing an open figure menu releases its window',
        fun: async function(assert, fid) {
          const { figures } = jsl.inter;
          const owner = figures.getFigure(fid);
          await figures.closeFigure(fid);
          assert.equal(owner.context, undefined);
          assert.equal(figures.getFigure(fid), false);
        }
      }, assert, fid);
    });
  }, options);

  tests.add('A stalled figure close reply releases the old renderer and preserves its replacement', async function(assert) {
    const fid = 742;
    const observeCleanup = () => {
      const wrapper = frameElement?.closest('[data-window-id]');
      return async () => {
        const hidden = window === parent ? !(await require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_WINDOW_STATE', 'status')).visible :
          wrapper?.classList.contains('hidden');
        return { released: plot.closed && !plot.plot_cont, hidden };
      };
    };
    await withFigure(assert, fid, { x: [0, 1], y: [1, 5] }, async (surface, host, wid) => {
      if(surface !== host) {
        await host.evaluate(wid => {
          document.querySelector('[data-window-id="' + wid + '"]').dataset.guiPendingFigureClose = '';
        }, wid);
      }
      const isResident = () => surface === host ? Promise.resolve(host.socket.readyState === WebSocket.OPEN) :
        host.evaluate(() => Boolean(document.querySelector('[data-gui-pending-figure-close] iframe')));
      let closing, replacement;
      try {
        const disposed = await observeRendererClose(surface, host, observeCleanup, () => {
          closing = command.runWorkspaceTest({
            name: 'close and replace the figure while the old renderer reply is held',
            timeout_ms: 20000, return_value: true,
            fun: async function(assert, fid, wid) {
              const { figures } = jsl.inter;
              const closing = figures.closeFigure(fid);
              await assert.waitFor(() => !figures.getFigure(fid) && !getWindow(wid), 'the old figure retires from the workspace');
              figure(fid);
              const replacement = figures.getFigure(fid);
              assert.ok(replacement.wid !== wid);
              const graph = plot({ x: [0, 1], y: [6, 8] });
              await graph.ready;
              assert.equal(await closing, true);
              assert.equal(figures.getFigure(fid), replacement);
              assert.ok(getWindow(replacement.wid));
              return { wid: replacement.wid, title: replacement.dom.title };
            }
          }, assert, fid, wid);
          closing.catch(() => {});
        }, { holdReply: true, nativeDelayMs: 750 });
        assert.deepEqual(disposed, { released: true, hidden: true });
        assert.equal(await isResident(), true);
        await assert.waitFor(async () => !await isResident(), 'the host removes the renderer when its reply times out', 8000);
      } finally {
        replacement = await closing;
      }
      await command.withManagedWindow(replacement.wid, replacement.title, async (replacementSurface, replacementHost) => {
        const disposed = await observeRendererClose(replacementSurface, replacementHost, observeCleanup,
          () => command.runWorkspaceTest({
            name: 'close the replacement and allow its delayed cleanup to finish',
            fun: async function(assert, wid) { assert.equal(await closeWindow(wid), true); }
          }, assert, replacement.wid), { nativeDelayMs: 650 });
        assert.deepEqual(disposed, { released: true, hidden: true });
      });
    });
  }, { tags: ['gui', 'figure-window-close-deadline'], timeout_ms: 40000 });

  tests.add('Sandbox reset releases the live figure and map before reopening the figure ID', async function(assert) {
    const { main } = gui_test_app;
    const fid = 743;
    const beforeReset = 'gui-managed-renderers-before-reset';
    const source = 'const resetExample = 42;';
    await command.withEditorScript('gui-renderer-reset', source, async (editor, filename) => {
      await withFigure(assert, fid, { x: [0, 1], y: [1, 5] }, async (figureSurface, figureHost, figureWindow) => {
        const title = 'JSLAB map before reset';
        const mapWindow = await command.runWorkspaceTest({
          name: 'open a live Leaflet map before resetting the workspace', return_value: true,
          fun: async function(assert, title) {
            const tile = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
            const map = await webmap(tile);
            assert.equal(map.ready, true);
            map.win.dom.title = title;
            await map.win.setTitle(title);
            return map.wid;
          }
        }, assert, title);
        try {
          await command.runCommand(main, 'var gui_managed_before_reset = 42;', beforeReset);
          await command.withManagedWindow(mapWindow, title, async (mapSurface, mapHost) => {
            let observers = 0;
            const reset = () => {
              if(++observers === 2) return command.submitCommand(main, 'resetSandbox(); while(true) {}');
            };
            const reports = await Promise.all([
              observeRendererClose(figureSurface, figureHost, () => () => plot.closed && !plot.plot_cont &&
                (window === parent || frameElement?.isConnected), reset),
              observeRendererClose(mapSurface, mapHost, () => () => !map_view._leaflet_map &&
                !document.querySelector('#map-cont').children.length && (window === parent || frameElement?.isConnected), reset)
            ]);
            assert.deepEqual(reports, [true, true]);
            if(figureSurface === figureHost) {
              await assert.waitFor(() => [figureHost, mapHost].every(connection => connection.socket.readyState === WebSocket.CLOSED),
                'Electron destroys both retired renderer windows');
            } else {
              for(const id of [figureWindow, mapWindow]) await main.waitVisible('[data-window-id="' + id + '"]', false);
            }
          });
          await main.waitFor(marker => !win_main.evaluating &&
            !document.getElementById('command-window-messages').textContent.includes(marker),
            'the replacement sandbox clears output from the old workspace', 20000, beforeReset);
          assert.equal(await editor.evaluate(filename => {
            const [script] = win_editor.script_manager.getScriptByPath(filename);
            return script?.code_editor.getValue();
          }, filename), source);
          await command.runWorkspaceTest({
            name: 'plot into the same figure ID in the replacement workspace',
            fun: async function(assert, fid, figureWindow, mapWindow) {
              assert.equal(typeof gui_managed_before_reset, 'undefined');
              assert.equal(getWindow(figureWindow), false);
              assert.equal(getWindow(mapWindow), false);
              figure(fid);
              const graph = plot({ x: [0, 1], y: [2, 3] });
              await graph.ready;
              assert.ok(jsl.inter.figures.getFigure(fid).context.plot.plot_cont.data[0].y.includes(3));
            }
          }, assert, fid, figureWindow, mapWindow);
        } finally {
          await command.runCommand(main, 'if(getWindow(' + mapWindow + ')) await closeWindow(' + mapWindow + ');',
            'gui-reset-map-closed');
        }
      });
    });
  }, { tags: ['gui', 'managed-renderer-reset'], timeout_ms: 55000 });

  tests.add('The 3D figure menu pans, orbits, fits and resets the live plot', async function(assert) {
    await withFigure(assert, 710, { type: 'scatter3d', x: [0, 1, 2], y: [1, 5, 2], z: [2, 0, 3] }, async surface => {
      await surface.click(toggle);
      await surface.waitVisible(menu + '.active');
      await surface.waitVisible('#figure-menu.figure-3d');
      for(const [action, mode] of [['pan', 'pan'], ['rotate', 'orbit']]) {
        await surface.click('#' + action + '-menu-3d');
        await surface.waitFor(mode => plot.plot_cont._fullLayout.scene.dragmode === mode,
          'the 3D drag mode is ' + mode, 5000, mode);
      }
      const eye = () => surface.evaluate(() => {
        const { x, y, z } = plot.plot_cont._fullLayout.scene.camera.eye;
        return { x, y, z };
      });
      const initial = await eye();
      const moved = { x: 6, y: -4, z: 3 };
      await surface.evaluate(async moved => {
        await plot.relayout({ 'scene.camera.eye': moved });
      }, moved);
      assert.deepEqual(await eye(), moved);
      await surface.click('#fit-menu-3d');
      await surface.waitFor(moved => {
        const eye = plot.plot_cont._fullLayout.scene.camera.eye;
        return Math.hypot(eye.x - moved.x, eye.y - moved.y, eye.z - moved.z) > 0.5;
      }, 'Fit restores the default camera', 5000, moved);
      await surface.click('#reset-menu-3d');
      try {
        await surface.waitFor(initial => {
          const eye = plot.plot_cont._fullLayout.scene.camera.eye;
          const length = Math.hypot(eye.x, eye.y, eye.z);
          const original = Math.hypot(initial.x, initial.y, initial.z);
          return Math.hypot(eye.x / length - initial.x / original, eye.y / length - initial.y / original,
            eye.z / length - initial.z / original) < 1e-4;
        }, 'Reset restores the configured camera direction', 5000, initial);
      } catch(error) {
        assert.fail(error.message + '\nCamera before moving: ' + JSON.stringify(initial) + '\nCamera after Reset: ' + JSON.stringify(await eye()));
      }
    });
  }, options);

  tests.add('Save As cancels cleanly and exports the plotted data as real JSON', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = (...args) => filePickerHostCommand(main, fixtures['figure-json-picker'], ...args);
    const title = await main.evaluate(() => language.currentString(143));
    const trace = { x: [0, 1, 2], y: [3, 7, 4] };
    await withFigure(assert, 711, trace, async surface => {
      await surface.click(toggle);
      await surface.waitVisible(menu + '.active');
      await picker('prepare', 'save', 'cancel', title);
      await surface.click('#save-as-menu');
      await assert.waitFor(async () => (await picker('requests')).some(request => request.kind === 'save'),
        'the real figure export reaches the picker');
      assert.equal(await picker('read-save', 'allow-missing') || '', '');
      await picker('prepare', 'save', 'select', title);
      await surface.click('#save-as-menu');
      const text = await assert.waitFor(() => picker('read-save', 'allow-missing'), 'the selected figure file is written');
      assert.deepEqual(JSON.parse(text).data[0].y, trace.y);
    });
  }, { ...options, gui_overrides: ['figure-json-picker'] });

  tests.add('Figure Save As reports a live export failure and ignores a selection delivered after closure', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = (...args) => filePickerHostCommand(main, fixtures['figure-json-picker'], ...args);
    const title = await main.evaluate(() => language.currentString(143));
    const fid = 714;
    await withFigure(assert, fid, { x: [0, 1, 2], y: [3, 7, 4] }, async surface => {
      // Keep the plot rendered while giving Plotly data JSON cannot serialize.
      await surface.evaluate(() => { plot.plot_cont._fullData[0].meta = { value: 1n }; });
      await surface.click(toggle);
      await surface.waitVisible(menu + '.active');
      await picker('prepare', 'save', 'defer', title);
      const errors = main.command_window_errors.length;
      const chooseFile = async count => {
        await surface.click('#save-as-menu');
        await assert.waitFor(async () => (await picker('requests')).length === count,
          'the figure has a pending Save As dialog');
      };
      await chooseFile(1);
      await picker('release', 'save');
      await assert.waitFor(() => main.command_window_errors.slice(errors).some(error => error.includes('serialize a BigInt')),
        'the export failure appears in the Command Window');

      await chooseFile(2);
      await command.runCommand(main, 'await close(' + fid + ');', 'figure-closed-before-save-completes');
      await picker('release', 'save');
      assert.equal(await picker('read-save', 'allow-missing') || '', '');
    });
  }, { ...options, tags: [...options.tags, 'figure-cleanup-migration'], gui_overrides: ['figure-json-picker'],
    expected_command_errors: [/^(?:TypeError|Error): Do not know how to serialize a BigInt$/] });

  tests.add('Closing a figure with a live Plotly mesh restores its drawing methods', async function(assert, fixtures) {
    const fid = 715;
    const trace = { type: 'mesh3d', x: [0, 2, 0], y: [0, 0, 3], z: [0, 0, 1],
      i: [0], j: [1], k: [2], color: 'blue' };
    await withFigure(assert, fid, trace, async (surface, devtools) => {
      const result = await fixtures['figure-renderer-calls'].observeClose(surface, devtools, () => {
        const viewer = plot;
        const container = viewer.plot_cont;
        const scene = container._fullLayout.scene._scene;
        const context = scene.glplot.gl;
        const canReleaseContext = Boolean(context.getExtension('WEBGL_lose_context'));
        const mesh = scene.traces[container._fullData[0].uid].mesh;
        const methods = ['draw', 'drawTransparent', 'drawPick'];
        const originals = methods.map(method => mesh[method]);
        if(!viewer.initMeshAnimation(() => container.data) || methods.some((method, i) => mesh[method] === originals[i])) {
          throw new Error('Plotly mesh animation did not replace the drawing methods');
        }
        return () => ({ closed: viewer.closed, restored: methods.map((method, i) => mesh[method] === originals[i]),
          meshReleased: viewer.mesh_animation === null, plotRemoved: !container.isConnected,
          releasedContext: canReleaseContext ? context.isContextLost() : null });
      }, () => command.runCommand(gui_test_app.main, 'await close(' + fid + ');', 'animated-figure-window-closed'));
      const { releasedContext, ...cleanup } = result;
      if(releasedContext !== null) assert.equal(releasedContext, true);
      assert.deepEqual(cleanup, { closed: true, restored: [true, true, true], meshReleased: true, plotRemoved: true });
    });
  }, { ...options, tags: [...options.tags, 'figure-cleanup-migration', 'figure-mesh-close'],
    gui_overrides: ['figure-renderer-calls'] });

  tests.add('Closing managed windows through the host retires each handle even when a callback throws', async function(assert) {
    const { main } = gui_test_app;
    const titles = ['JSLAB GUI close callback', 'JSLAB GUI close survivor'];
    const desktop = Boolean(globalThis.gui_desktop);
    try {
      const ids = await command.runWorkspaceTest({
        name: 'open real managed windows with observable close callbacks', return_value: true,
        fun: async function(assert, titles, desktop) {
          const ids = globalThis.gui_aux_close_ids = [];
          const calls = globalThis.gui_aux_close_calls = [];
          for(const [index, title] of titles.entries()) {
            const id = openWindow('blank.html');
            ids.push(id);
            const window = getWindow(id);
            assert.equal(await window.ready, true);
            window.dom.title = title;
            await window.setTitle(title);
            window.onClosed = () => {
              calls.push(id);
              if(index !== 0) return;
              const error = Error('GUI managed window close callback failed');
              if(desktop) throw error;
              return jsl._Promise.reject(error);
            };
          }
          return ids;
        }
      }, assert, titles, desktop);
      const closeFromHost = async (id, title) => {
        if(desktop) {
          return command.withManagedWindow(id, title,
            surface => surface.evaluate(() => { setTimeout(() => window.close(), 25); }));
        }
        await command.runCommand(main, 'await focusWindow(' + id + ');', 'gui-managed-close-focused');
        await main.click('[data-window-id=' + JSON.stringify(String(id)) + '] .web-window-system-action.close');
      };

      await closeFromHost(ids[0], titles[0]);
      await command.runWorkspaceTest({
        name: 'the callback error leaves the other window alive',
        fun: async function(assert, ids) {
          await assert.waitFor(() => !getWindow(ids[0]), 'the host to retire the first window');
          assert.ok(getWindow(ids[1]));
          assert.deepEqual(gui_aux_close_calls, [ids[0]]);
        }
      }, assert, ids);
      await closeFromHost(ids[1], titles[1]);
      await command.runWorkspaceTest({
        name: 'both host close notifications reached the workspace once',
        fun: async function(assert, ids) {
          await assert.waitFor(() => !getWindow(ids[1]), 'the host to retire the other window');
          assert.deepEqual(gui_aux_close_calls, ids);
        }
      }, assert, ids);
    } finally {
      await command.runCommand(main, `for(const id of globalThis.gui_aux_close_ids || []) {
        const owner = getWindow(id);
        if(owner) { owner.onClosed = () => {}; await closeWindow(id); }
      }
      delete globalThis.gui_aux_close_ids;
      delete globalThis.gui_aux_close_calls;`, 'gui-managed-close-cleaned');
    }
  }, { tags: ['gui', 'managed-windows'], timeout_ms: 35000,
    expected_command_errors: [/^Error: (?:Error: )?GUI managed window close callback failed(?:\n|$)/] });

  tests.add('Leaflet applies camera and marker updates, then releases and reopens the map', async function(assert) {
    const title = 'JSLAB map cleanup test';
    try {
      const wid = await command.runWorkspaceTest({
        name: 'open a real map with an offline tile and a marker',
        return_value: true,
        fun: async function(assert, title) {
          const tile = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
          const { execution, windows } = jsl.inter;
          const abandoned = webmap(tile).then(() => 'ready', error => error.name);
          const pending = windows.gcw();
          assert.ok(pending);
          execution.clearWorkspaceResources();
          assert.equal(await abandoned, 'JslabInterrupted');
          assert.equal(pending._closedSignal().aborted, true);
          assert.equal(pending.dom, undefined);
          assert.equal(getWindow(pending.wid), false);
          const map = globalThis.gui_aux_map = await webmap(tile);
          assert.equal(map.tileset_url, tile);
          assert.ok(new map.constructor(jsl, 'OpenStreetMap').tileset_url.includes('openstreetmap.org'));
          const { wid, leaflet_obj } = map;
          await Promise.all([map.createWindow(), map.createWindow()]);
          assert.equal(map.wid, wid);
          assert.equal(map.leaflet_obj, leaflet_obj);
          const marker = globalThis.gui_aux_marker = map.addMarker(40, 20);
          marker.setIcon({ iconUrl: tile, iconSize: [18, 18] });
          assert.equal(marker.leaflet_obj.options.icon.options.iconUrl, tile);
          marker.setDivIcon({ html: 'map marker' });
          marker.setPosition(41, 21);
          map.setCenter(41, 21);
          map.setZoom(10);
          map.win.dom.title = title;
          await map.win.setTitle(title);
          return map.wid;
        }
      }, assert, title);
      await command.withManagedWindow(wid, title, async (surface, host) => {
        await surface.waitVisible('#map-cont .leaflet-marker-icon');
        await surface.evaluate(() => {
          const map = map_view._leaflet_map;
          window.gui_leaflet_movements = { map: 0, marker: 0 };
          map.on('moveend', () => { gui_leaflet_movements.map++; });
          map.eachLayer(layer => {
            if(layer instanceof L.Marker) layer.on('move', () => { gui_leaflet_movements.marker++; });
          });
        });
        await command.runWorkspaceTest({
          name: 'send rapid camera changes and reposition the rendered marker',
          fun: function() {
            const map = globalThis.gui_aux_map;
            const marker = globalThis.gui_aux_marker;
            for(let step = 1; step <= 30; step++) map.setCenter(41, 21 + step * 0.001);
            map.setZoom(13);
            map.setCenter(41, 21.05);
            marker.setPosition(41, 21.05);
            marker.setRotation(15);
          }
        }, assert);
        const readMap = () => surface.evaluate(() => {
          const map = map_view._leaflet_map;
          let marker;
          map.eachLayer(layer => { if(layer instanceof L.Marker) marker = layer; });
          return { center: map.getCenter().lng, zoom: map.getZoom(), position: marker.getLatLng().lng,
            heading: marker.options.rotationAngle, movements: { ...gui_leaflet_movements } };
        });
        const latest = await readMap();
        assert.ok(Math.abs(latest.center - 21.05) < 0.001, JSON.stringify(latest));
        assert.deepEqual([latest.zoom, latest.position, latest.heading], [13, 21.05, 15]);
        assert.ok(latest.movements.map > 0 && latest.movements.marker === 1, JSON.stringify(latest));
        await command.runWorkspaceTest({
          name: 'repeat the same camera and marker updates without moving the view',
          fun: function() {
            for(let step = 0; step < 20; step++) {
              gui_aux_map.setCenter(41, 21.05);
              gui_aux_map.setZoom(13);
              gui_aux_marker.setPosition(41, 21.05);
              gui_aux_marker.setRotation(15);
            }
          }
        }, assert);
        assert.deepEqual(await readMap(), latest);
        await surface.evaluate(() => { map_view._leaflet_map.setMaxZoom(13); });
        await command.runWorkspaceTest({
          name: 'request rounded and clamped zoom levels at the same camera center',
          fun: function() {
            for(const zoom of [13.1, 15, 13]) {
              gui_aux_map.setZoom(zoom);
              gui_aux_map.setCenter(41, 21.05);
            }
          }
        }, assert);
        assert.deepEqual(await readMap(), latest);
        await surface.evaluate(() => {
          const map = map_view._leaflet_map;
          map.setView([41, 21.08], 12, { animate: false });
          map.eachLayer(layer => {
            if(layer instanceof L.Marker) {
              layer.setLatLng([41.01, 21.06]);
              layer.setRotationAngle(30);
            }
          });
        });
        await command.runWorkspaceTest({
          name: 'restore camera and marker values after changes in the renderer',
          fun: function() {
            gui_aux_map.setCenter(41, 21.05);
            gui_aux_marker.setPosition(41, 21.05);
            gui_aux_marker.setRotation(15);
          }
        }, assert);
        const restored = await readMap();
        assert.ok(Math.abs(restored.center - 21.05) < 0.001, JSON.stringify(restored));
        assert.deepEqual([restored.zoom, restored.position, restored.heading], [13, 21.05, 15]);
        const state = await observeRendererClose(surface, host, () => {
          const { _leaflet_map: map } = map_view;
          let unloads = 0;
          map.on('unload', () => { unloads++; });
          const zoom = map.getZoom();
          return () => {
            window.__JSLAB_RENDERER_CLOSE__();
            return { zoom, unloads, empty: !document.querySelector('#map-cont').children.length,
              acceptsMarkers: Boolean(map_view.addLeafletMarker([42, 22])) };
          };
        }, () => command.runWorkspaceTest({
          name: 'close the Leaflet window through the workspace API',
          fun: async function(assert, wid) { assert.equal(await closeWindow(wid), true); }
        }, assert, wid));
        assert.deepEqual(state, { zoom: 13, unloads: 1, empty: true, acceptsMarkers: false });
      });
      const reopened = await command.runWorkspaceTest({
        name: 'close the old view, recover from a tile failure, and share the replacement', return_value: true,
        fun: async function(assert, wid, title) {
          const map = globalThis.gui_aux_map;
          const marker = globalThis.gui_aux_marker;
          marker.setPosition(42, 22);
          assert.equal(marker.leaflet_obj.getLatLng().lat, 41);
          assert.equal(marker.leaflet_obj.getLatLng().lng, 21.05);
          assert.equal(map.addMarker(42, 22), null);
          assert.equal(map.ready, false);
          assert.equal(map.leaflet_obj, null);
          assert.equal(getWindow(wid), false);

          const offlineTile = map.tileset_url;
          map.tileset_url = './tiles/{missing}.png';
          try {
            const failedView = map.createWindow();
            const failedWindow = map.wid;
            await assert.rejects(failedView, /No value provided for variable \{missing\}/);
            assert.equal(getWindow(failedWindow), false);
            assert.equal(map.ready, false);
            assert.equal(map.leaflet_obj, null);
          } finally {
            map.tileset_url = offlineTile;
          }

          const opening = map.createWindow();
          const replacement = map.wid;
          assert.ok(replacement !== wid);
          assert.equal(map.ready, false);
          const shared = map.createWindow();
          assert.equal(map.wid, replacement);
          await Promise.all([opening, shared]);
          assert.equal(map.wid, replacement);
          map.win.dom.title = title;
          await map.win.setTitle(title);

          const current = map.addMarker(41, 21.05);
          current.setDivIcon({ html: 'replacement marker' });
          current.setPosition(41, 21.06);
          current.setRotation(35);
          const retiredIcon = marker.leaflet_obj.options.icon;
          marker.setPosition(42, 22);
          marker.setRotation(90);
          marker.setIcon({ iconUrl: offlineTile });
          marker.setDivIcon({ html: 'old marker' });
          assert.equal(marker.leaflet_obj.options.icon, retiredIcon);
          return replacement;
        }
      }, assert, wid, title + ' reopened');
      await command.withManagedWindow(reopened, title + ' reopened', async surface => {
        await surface.waitVisible('#map-cont .leaflet-marker-icon');
        const state = await surface.evaluate(() => {
          const map = map_view._leaflet_map;
          const markers = [];
          map.eachLayer(layer => {
            if(layer instanceof L.Marker) markers.push([layer.getLatLng().lng, layer.options.rotationAngle]);
          });
          return { center: map.getCenter().lng, zoom: map.getZoom(), markers,
            text: document.querySelector('#map-cont .leaflet-marker-icon').textContent };
        });
        assert.ok(Math.abs(state.center - 21.05) < 0.001, JSON.stringify(state));
        assert.deepEqual([state.zoom, state.markers, state.text], [13, [[21.06, 35]], 'replacement marker']);
      });
    } finally {
      await command.runCommand(gui_test_app.main, 'if(globalThis.gui_aux_map?.win) await closeWindow(gui_aux_map.wid);' +
        'delete globalThis.gui_aux_marker; delete globalThis.gui_aux_map;', 'leaflet-window-cleaned');
    }
  }, { tags: ['gui', 'leaflet-window-migration'], timeout_ms: 40000 });

  tests.add('A Leaflet window releases its real map after tile creation fails', async function(assert) {
    const title = 'JSLAB GUI Leaflet failed tile setup';
    const wid = await command.runWorkspaceTest({
      name: 'open an uninitialized Leaflet renderer',
      return_value: true,
      fun: async function(assert, title) {
        const wid = openWindow('leaflet.html');
        const win = getWindow(wid);
        await win.ready;
        win.dom.title = title;
        await win.setTitle(title);
        return wid;
      }
    }, assert, title);
    try {
      await command.withManagedWindow(wid, title, async surface => {
        await surface.waitFor(() => !!globalThis.L && !!globalThis.map_view, 'Leaflet and its renderer are ready');
        const result = await surface.evaluate(() => {
          let error;
          try {
            map_view.createLeaflet('map-cont', [0, 0], 3, './tiles/{missing}.png');
          } catch(failure) {
            error = failure.message;
          }
          const map = map_view._leaflet_map;
          let unloads = 0;
          map?.on('unload', () => { unloads++; });
          window.__JSLAB_RENDERER_CLOSE__();
          window.__JSLAB_RENDERER_CLOSE__();
          return {
            error, allocated: map instanceof L.Map, unloads,
            empty: document.getElementById('map-cont').children.length === 0,
            reopened: map_view.createLeaflet('map-cont', [0, 0], 3, './tiles/{z}/{x}/{y}.png')
          };
        });
        assert.ok(result.error?.includes('No value provided for variable {missing}'), JSON.stringify(result));
        assert.deepEqual([result.allocated, result.unloads, result.empty, result.reopened], [true, 1, true, false]);
      });
    } finally {
      await command.runCommand(gui_test_app.main, 'if(getWindow(' + wid + ')) await closeWindow(' + wid + ');',
        'failed-leaflet-window-closed');
    }
  }, { tags: ['gui', 'leaflet-window-migration'], timeout_ms: 40000 });

  tests.add('Cesium keeps the latest camera position and cancels queued and running flights on close', async function(assert, fixtures) {
    for(const mode of ['queued', 'running', 'viewer-destroyed', 'cancel-failure']) {
      const title = 'JSLAB GUI Cesium ' + mode + ' flight';
      const wid = await command.runWorkspaceTest({
        name: 'open a real Cesium renderer', return_value: true,
        fun: async function(assert, title) {
          const wid = openWindow('cesium.html');
          try {
            const win = getWindow(wid);
            assert.equal(await win.ready, true);
            win.dom.title = title;
            await win.setTitle(title);
            return wid;
          } catch(error) {
            await closeWindow(wid);
            throw error;
          }
        }
      }, assert, title);
      try {
        await command.withManagedWindow(wid, title, async (surface, host) => {
          await surface.waitFor(() => !!globalThis.Cesium && !!globalThis.map_view, 'the globe libraries load');
          const initial = await surface.evaluate(async mode => {
            const container = document.getElementById('map-3d-cont');
            container.style.cssText = 'width:100%;height:100%';
            const viewer = map_view.createCesium(container, {
              terrainProvider: new Cesium.EllipsoidTerrainProvider(), animation: false, timeline: false,
              sceneModePicker: false, baseLayerPicker: false, geocoder: false, infoBox: false,
              selectionIndicator: false, baseLayer: false, skyBox: false
            });
            const duplicateRejected = map_view.createCesium(container, {}) === false;
            let destroys = 0;
            const destroy = viewer.destroy;
            viewer.destroy = function(...args) {
              destroys++;
              return Reflect.apply(destroy, this, args);
            };
            const latitude = () => Cesium.Math.toDegrees(viewer.camera.positionCartographic.latitude);
            for(let step = 1; step <= 30; step++) map_view.setCesiumView(40 + step / 10, 20, 1000, 25, -45);
            const rapid = latitude();
            const { longitude, height } = viewer.camera.positionCartographic;
            const camera = [Cesium.Math.toDegrees(longitude), height,
              Cesium.Math.toDegrees(viewer.camera.heading), Cesium.Math.toDegrees(viewer.camera.pitch)];
            const entityData = { position: Cesium.Cartesian3.fromDegrees(25, 35), point: { pixelSize: 12 } };
            const removed = map_view.addCesiumEntity(entityData);
            map_view.flyToCesium(removed);
            const canceled = viewer.cesiumWidget._zoomPromise;
            map_view.removeAllCesiumEntities();
            const removedResult = await canceled;
            const removedEntity = !viewer.entities.contains(removed);
            const target = map_view.addCesiumEntity(entityData);
            map_view.flyToCesium(target);
            const superseded = viewer.cesiumWidget._zoomPromise;
            map_view.setCesiumView(44, 20, 1000, 0, -45);
            const supersededResult = await superseded;
            window.gui_globe_flight = { viewer, target, destroyCount: () => destroys, release: undefined };
            if(mode !== 'viewer-destroyed') {
              const destination = mode === 'running' ? target : new Promise(resolve => {
                gui_globe_flight.release = () => resolve(target);
              });
              map_view.flyToCesium(destination);
              if(mode !== 'cancel-failure') gui_globe_flight.completion = viewer.cesiumWidget._zoomPromise;
            }
            return { rapid, latest: latitude(), targetAdded: viewer.entities.contains(target), supersededResult,
              duplicateRejected, camera, removedEntity, removedResult };
          }, mode);
          assert.ok(Math.abs(initial.rapid - 43) < 0.001 && Math.abs(initial.latest - 44) < 0.001, JSON.stringify(initial));
          assert.ok(initial.camera.every((value, index) => Math.abs(value - [20, 1000, 25, -45][index]) < 0.001),
            JSON.stringify(initial.camera));
          assert.equal(initial.duplicateRejected, true);
          assert.equal(initial.removedEntity, true);
          assert.equal(initial.removedResult, false);
          assert.equal(initial.targetAdded, true);
          assert.equal(initial.supersededResult, false);
          if(mode === 'running') {
            await surface.waitFor(() => Boolean(gui_globe_flight.viewer.camera._currentFlight), 'the real camera flight starts');
          } else if(mode === 'queued') {
            const state = await surface.evaluate(() => {
              const flight = map_view._cesium_flight;
              map_view.removeAllCesiumEntities();
              return { pending: Boolean(flight && map_view._cesium_flight === flight),
                moving: Boolean(gui_globe_flight.viewer.camera._currentFlight) };
            });
            assert.deepEqual(state, { pending: true, moving: false });
          } else if(mode === 'viewer-destroyed') {
            const errors = [];
            const deliveries = await fixtures['cesium-flight-delivery'](surface);
            const start = async longitude => {
              assert.equal(await surface.evaluate(longitude => {
                const entity = map_view.addCesiumEntity({
                  position: Cesium.Cartesian3.fromDegrees(longitude, 15), point: { pixelSize: 12 }
                });
                map_view.flyToCesium(entity);
                return map_view._cesium_flight?.target === entity;
              }, longitude), true);
            };
            const failure = (index, label) => deliveries.deliver(index, 'Cesium test flight ' + label);
            let stopObserving;
            try {
              stopObserving = await surface.observeConsole(event => {
                if(event.type !== 'error') return;
                const message = event.args[0]?.description?.split('\n')[0];
                if(message?.startsWith('Error: Cesium test flight ')) errors.push(message);
              });
              await start(25);
              await failure(0, 'current');
              await start(26);
              await start(27);
              await failure(1, 'replaced');
              await failure(2, 'replacement');
              await start(28);
              await surface.evaluate(() => map_view.removeAllCesiumEntities());
              await failure(3, 'entity removed');
              await start(29);
              const result = await surface.evaluate(() => {
                const { viewer, target, destroyCount } = gui_globe_flight;
                viewer.destroy();
                map_view.setCesiumView(0, 0, 0, 0, 0);
                map_view.flyToCesium(target);
                map_view.removeAllCesiumEntities();
                const entity = map_view.addCesiumEntity({});
                window.__JSLAB_RENDERER_CLOSE__();
                return { destroyed: viewer.isDestroyed(), destroys: destroyCount(), entity };
              });
              await failure(4, 'renderer closed');
              assert.deepEqual(result, { destroyed: true, destroys: 1, entity: null });
              assert.deepEqual(errors, ['Error: Cesium test flight current', 'Error: Cesium test flight replacement']);
            } finally {
              stopObserving?.();
              await deliveries.restore();
            }
          } else {
            const result = await surface.evaluate(() => {
              const { viewer, destroyCount } = gui_globe_flight;
              let cancels = 0;
              viewer.camera.flyTo({
                destination: Cesium.Cartesian3.fromDegrees(-80, -20, 7000), duration: 30,
                cancel() {
                  if(++cancels === 1) throw Error('Camera cancellation failed');
                }
              });
              let failure;
              try {
                window.__JSLAB_RENDERER_CLOSE__();
              } catch(error) {
                failure = error.message;
              }
              return { failure, canceled: cancels > 0, destroyed: viewer.isDestroyed(), destroys: destroyCount(),
                flightPending: Boolean(map_view._cesium_flight) };
            });
            assert.deepEqual(result, { failure: 'Camera cancellation failed', canceled: true,
              destroyed: true, destroys: 1, flightPending: false });
          }
          const closed = await observeRendererClose(surface, host, () => async () => {
            const { viewer, target, destroyCount, release, completion } = gui_globe_flight;
            release?.();
            const flightResult = completion ? await completion : null;
            map_view.setCesiumView(45, 20, 1000, 0, -45);
            map_view.flyToCesium(target);
            map_view.removeAllCesiumEntities();
            window.__JSLAB_RENDERER_CLOSE__();
            return { destroyed: viewer.isDestroyed(), destroys: destroyCount(), flightPending: Boolean(map_view._cesium_flight),
              acceptsEntities: Boolean(map_view.addCesiumEntity({})), flightResult,
              reopens: Boolean(map_view.createCesium('map-3d-cont', {})) };
          }, () => command.runWorkspaceTest({
            name: 'close the globe window with a flight pending',
            fun: async function(assert, wid) { assert.equal(await closeWindow(wid), true); }
          }, assert, wid));
          assert.deepEqual(closed, { destroyed: true, destroys: 1, flightPending: false,
            acceptsEntities: false, flightResult: ['queued', 'running'].includes(mode) ? false : null, reopens: false });
        });
      } finally {
        await command.runWorkspaceTest({ name: 'retire any remaining globe window',
          fun: async function(assert, wid) { if(getWindow(wid)) await closeWindow(wid); }
        }, assert, wid);
      }
    }
  }, { tags: ['gui', 'cesium-window-migration'], gui_overrides: ['cesium-flight-delivery'], timeout_ms: 50000 });

  tests.add('Serial Terminal sends bytes from both controls, renders text literally and saves the log', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = (...args) => filePickerHostCommand(main, fixtures['file-picker'], ...args);
    const title = await main.evaluate(() => language.currentString(58));
    const input = '#message-input';
    const messages = '#messages-container';
    const incoming = '<strong>ready</strong> & waiting';
    await withSerialTerminal(assert, fixtures['serial-hardware'], async (surface, hardware) => {
      await surface.waitFor(messages => document.querySelector(messages).textContent.includes('serial receiver online'),
        'the visible terminal receives serial bytes', 5000, messages);
      for(const [send, payload] of [[() => surface.click('#send-button'), 'sent from the button'],
        [() => surface.press('Enter'), 'sent from the keyboard']]) {
        await surface.fill(input, payload);
        await send();
        await surface.waitFor(input => document.querySelector(input).value === '',
          'the serial terminal clears its input after sending', 5000, input);
      }
      assert.deepEqual(await hardware.writes(2), ['sent from the button', 'sent from the keyboard']);
      await hardware.receive(incoming);
      await surface.waitFor((messages, incoming) => document.querySelector(messages).textContent.includes(incoming),
        'markup received from the device appears as text', 5000, messages, incoming);
      assert.equal(await surface.evaluate(messages => document.querySelector(messages + ' strong') === null, messages), true);

      for(const [button, property] of [['#timestamp', 'show_timestamp'], ['#autoscroll', 'autoscroll']]) {
        const state = () => surface.evaluate(property => terminal[property], property);
        const before = await state();
        await surface.click(button);
        assert.equal(await state(), !before);
        await surface.click(button);
        assert.equal(await state(), before);
      }
      for(const name of ['settings', 'log']) {
        const dialog = '#' + name + '-dialog';
        await surface.click('#' + name);
        await surface.waitFocused(dialog);
        await surface.click(dialog + ' .options-close');
        await surface.waitVisible(dialog, false);
        await surface.click('#' + name);
        await surface.waitFocused(dialog);
        await surface.press('Escape');
        await surface.waitVisible(dialog, false);
      }

      await surface.click('#log');
      await surface.click('#log-dialog label:has(#write-timestamps) .checkmark');
      assert.equal(await surface.evaluate(() => terminal.write_timestamps), false);
      await picker('prepare', 'save', 'select', title);
      await surface.click('#save-log');
      const saved = await assert.waitFor(() => picker('read-save', 'allow-missing'), 'the serial log is written to the selected file');
      assert.ok(saved.includes(incoming));
      assert.ok(!/^\[\d{2}:\d{2}/m.test(saved));
      assert.equal(saved, await surface.evaluate(() => terminal.getLog()));

      if(await surface.evaluate(() => !!document.querySelector('#log-dialog').getClientRects().length)) {
        await surface.click('#log-dialog .options-close');
      }
      await surface.click('#settings');
      await surface.fill('#N-messages-max', '1');
      await surface.click('#settings-dialog .change-settings');
      await surface.waitVisible('#settings-dialog', false);
      assert.equal(await surface.evaluate(() => terminal.N_messages_max === terminal.min_messages_max), true);
      for(let index = 0; index < 7; index++) {
        const text = 'display limit probe ' + index;
        await hardware.receive(text);
        await surface.waitFor(text => terminal.log.some(entry => entry.data.includes(text)),
          'the real terminal buffers the latest serial input', 5000, text);
      }
      const limit = await surface.evaluate(() => ({
        displayed: document.querySelectorAll('#messages-container [data-log-index]').length,
        retained: terminal.log.length,
        minimum: terminal.min_messages_max
      }));
      assert.equal(limit.displayed, limit.minimum);
      assert.ok(limit.retained > limit.displayed);
      await surface.click('#clear');
      await surface.waitFor(messages => !document.querySelector(messages).textContent, 'Clear empties the serial output', 5000, messages);
      await surface.click('#to-bottom');
      await surface.waitFocused(input);
    });
  }, { tags: ['gui', 'serial', 'serial-terminal-controls'], gui_overrides: ['serial-hardware', 'file-picker'], timeout_ms: 80000 });

  tests.add('Serial log export preserves a continuous receive across display rows', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = (...args) => filePickerHostCommand(main, fixtures['file-picker'], ...args);
    const title = await main.evaluate(() => language.currentString(58));
    const count = 10000;
    const text = 'x'.repeat(count) + 'y'.repeat(count) + '\r\n';
    await withSerialTerminal(assert, fixtures['serial-hardware'], async (surface, hardware) => {
      await surface.click('#clear');
      for(const chunk of ['<left>', '&right']) {
        await hardware.receive(chunk);
        await surface.waitFor(chunk => terminal.log.at(-1)?.data.endsWith(chunk), 'the serial chunk is rendered', 5000, chunk);
      }
      assert.deepEqual(await surface.evaluate(() => terminal.log.map(entry => entry.data)), ['<left>&right']);
      assert.equal(await surface.evaluate(() => document.querySelector('#messages-container [data-log-index]').textContent
        .includes('<left>&right')), true);
      await surface.click('#clear');
      for(const byte of ['x', 'y']) {
        await hardware.receive(byte, count);
        await surface.waitFor((byte, count) => terminal.log.map(entry => entry.data).join('').endsWith(byte.repeat(count)),
          'the terminal renders the long serial chunk', 5000, byte, count);
      }
      const rows = await surface.evaluate(() => terminal.log.map(entry => ({
        continued: entry.continues_previous, size: entry.html.length
      })));
      assert.equal(rows[0].continued, false);
      assert.ok(rows.length >= 2 && rows.slice(1).every(row => row.continued));
      assert.ok(rows.every(row => row.size <= 16 * 1024));
      const timestamped = await surface.evaluate(() => terminal.getLog());
      assert.ok(timestamped.endsWith(text));
      assert.ok(/^\[[^\]\r\n]+\] /.test(timestamped));
      await surface.click('#log');
      await surface.click('#log-dialog label:has(#write-timestamps) .checkmark');
      await picker('prepare', 'save', 'select', title);
      await surface.click('#save-log');
      const saved = await assert.waitFor(() => picker('read-save', 'allow-missing'), 'the long receive log is saved');
      assert.equal(saved, text);
    }, 60000);
  }, { tags: ['gui', 'serial', 'serial-terminal-controls'], gui_overrides: ['serial-hardware', 'file-picker'], timeout_ms: 80000 });
}
