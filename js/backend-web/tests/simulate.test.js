/**
 * @file Simulate model editing and real browser solver integration tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { selectSimulateEntry } = require('./browser-test-utils');

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { withSimulateProject } = require('../../../tester/fixtures/simulate');

  const cachedCompilerFiles = () => gui_test_app.main.evaluate(async () => {
    const entry = await jslab_web.bridge.getSimulateLibraryURL();
    const response = await fetch(new URL('../manifest.json', entry));
    const manifest = await response.json();
    const cache = await caches.open('openmodelica-jslab-binary-v1');
    const [solver, library] = await Promise.all([
      'omc/OpenModelicaCompiler_bg.wasm', 'packages/' + manifest.standard_library.archive
    ].map(file => cache.match(new URL('/.jslab-sdk-binary/' + manifest.files[file], entry).href)));
    return { solver: Boolean(solver), library: Boolean(library) };
  });

  tests.add('Simulate resolves a live binding and publishes results before the script resumes', async function(assert, fixtures) {
    const model = 'WorkspaceDecay';
    const source = `model ${model}
  parameter Real gain = 1;
  Real x(start=1, fixed=true);
equation
  der(x) = -gain*x;
end ${model};`;
    const requestStart = globalThis.gui_requests?.length;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const requests = fixtures['simulate-request-observation'];
    await withSimulateProject(assert, model, source, open => open(async editor => {
      await tester.runWorkspaceTest({
        name: 'solve with a real workspace binding and read its published series in the same command',
        timeout_ms: 120000,
        fun: async function(assert, model) {
          globalThis.gui_simulate_decay_gain = 2;
          try {
            assert.equal((await simulate(undefined, { run: true })).success, true);
            const positions = simulation.get('x');
            assert.equal(simulation.model, model);
            assert.ok(positions.length >= 21 && positions.every(Number.isFinite));
            assert.approx(positions.at(-1), Math.exp(-2), 1e-5);
          } finally {
            delete globalThis.gui_simulate_decay_gain;
          }
        }
      }, assert, model);
      const { open: [completed] } = await requests.status();
      assert.ok(completed?.id && completed.result === true);
      const replay = await editor.evaluate(async requestId => {
        const { host } = win_simulate.platform;
        const payload = { request_id: requestId };
        const binding = await host.invoke('JSLAB_SIMULATE_RESOLVE', { ...payload,
          expression: 'globalThis.gui_retired_simulate_binding_was_read = true' });
        const publish = await host.invoke('JSLAB_SIMULATE_RESULT', { ...payload, model_name: 'Retired replay', result: win_simulate.result });
        const animation = await host.invoke('JSLAB_SIMULATE_ANIMATION', payload);
        return { binding: binding?.success, publish, animation,
          samples: win_simulate.result?.data?.x?.length,
          messageError: Boolean(document.querySelector('#simulate-output .error')) };
      }, completed.id);
      const { samples, ...outcome } = replay;
      assert.deepEqual(outcome, { binding: false, publish: false, animation: false, messageError: false });
      assert.ok(samples >= 21);
      await tester.runWorkspaceTest({
        name: 'retired requests leave the published solution and workspace intact',
        fun: function(assert, model) {
          assert.equal(simulation.model, model);
          assert.equal(globalThis.gui_retired_simulate_binding_was_read, undefined);
          assert.approx(simulation.get('x').at(-1), Math.exp(-2), 1e-5);
        }
      }, assert, model);
    }), { start_time: 0, stop_time: 1, intervals: 20, tolerance: 1e-7, solver: 'dassl' },
    { parameter_bindings: [['gain', 'gui_simulate_decay_gain']] });
    if(requestStart !== undefined) {
      assert.deepEqual(gui_requests.slice(requestStart).filter(url => /\/packages\/[^/?]+\.zip/.test(url)), []);
      assert.equal((await cachedCompilerFiles()).solver, true);
    }
  }, { tags: ['gui', 'simulate', 'simulate-live-result'], gui_overrides: ['simulate-request-observation'], timeout_ms: 160000 });

  tests.add('Simulate solves a standard-library model again after closing and reopening the window', async function(assert) {
    const model = 'StandardLibraryReopen';
    const source = `model ${model}
  Modelica.Blocks.Sources.Constant inputSignal(k=3);
  Modelica.Blocks.Math.Gain gain(k=2);
equation
  connect(inputSignal.y,gain.u);
end ${model};`;
    const web = Boolean(globalThis.gui_requests);
    const assets = from => gui_requests.slice(from)
      .filter(url => /OpenModelicaCompiler_bg\.wasm|\/packages\/[^/?]+\.zip/.test(url));
    const initialCache = web ? await cachedCompilerFiles() : null;
    await withSimulateProject(assert, model, source, async open => {
      for(const attempt of [0, 1]) {
        const requestStart = globalThis.gui_requests?.length;
        await open(async editor => {
          assert.equal(await editor.evaluate(() => Boolean(win_simulate.compiler.worker)), false);
          if(web) assert.deepEqual(assets(requestStart), []);
          await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
            name: 'run the Modelica constant and gain through the visible Command Window',
            timeout_ms: 120000,
            fun: async function(assert, model) {
              assert.equal((await simulate(undefined, { run: true })).success, true);
              const values = simulation.get('gain.y');
              assert.equal(simulation.model, model);
              assert.ok(values.length >= 11 && values.every(value => value === 6));
            }
          }, assert, model);
          const state = await editor.evaluate(() => ({ worker: Boolean(win_simulate.compiler.worker),
            result: Boolean(win_simulate.result), error: Boolean(document.querySelector('#simulate-output .error')) }));
          assert.deepEqual(state, { worker: true, result: true, error: false });
        });
        if(web) {
          const requests = assets(requestStart);
          assert.equal(requests.filter(url => url.includes('OpenModelicaCompiler_bg.wasm')).length, attempt || initialCache.solver ? 0 : 1);
          assert.equal(requests.filter(url => /\/packages\/[^/?]+\.zip/.test(url)).length, attempt || initialCache.library ? 0 : 1);
          assert.deepEqual(await cachedCompilerFiles(), { solver: true, library: true });
        }
      }
    }, { start_time: 0, stop_time: 1, intervals: 10, tolerance: 1e-8, solver: 'dassl' });
  }, { tags: ['gui', 'simulate', 'simulate-library-reopen'], timeout_ms: 250000 });
}

if(!globalThis.gui_browser || globalThis.process_arguments?.includes('--test-shared')) {
  return;
}

tests.add('Web Simulate solves the shipped 6-DOF project and preserves its live playback controls', async function(assert) {
  const fs = require('fs');
  const path = require('path');
  const project = JSON.parse(fs.readFileSync(path.join(app_path, 'examples/resources/simulate-6dof.jslmo'), 'utf8'));
  const { withSimulateAnimation, withSimulateEditor } = require('../../../tester/fixtures/simulate');
  const title = 'simulate-6dof.jslmo';
  await withSimulateEditor(assert, async editor => {
    const state = await editor.evaluate(() => {
      const controller = win_simulate;
      const names = ['time',
        ...[1, 2, 3, 4, 5, 6].flatMap(index => ['phi', 'w', 'a'].map(field => 'drive' + index + '.' + field)),
        ...[1, 2, 3, 4, 5, 6].map(index => 'leg' + index + '.revolute.tau'),
        ...['v_0', 'a_0', 'z_a', 'w_a'].flatMap(field => [1, 2, 3].map(index => 'M.' + field + '[' + index + ']'))];
      return { variables: controller.result?.columns?.length,
        selected: Object.fromEntries(names.map(name => [name, Array.from(controller.result?.data?.[name] || [])])),
        error: controller.output.querySelector('.error')?.textContent };
    });
    assert.equal(state.error, undefined);
    assert.ok(state.variables >= 4640);
    for(const [name, series] of Object.entries(state.selected)) {
      assert.equal(series.length, 1007, name);
      assert.ok(series.every(Number.isFinite), name);
    }
    const reference = process.argv.find(value => value.startsWith('--reference='));
    if(reference) {
      const { PRDC_JSLAB_SIMULATE_NATIVE_REFERENCE } = require('../../simulate/tests/simulate-native-reference');
      const comparison = PRDC_JSLAB_SIMULATE_NATIVE_REFERENCE.compare(
        path.resolve(reference.slice(12)), project.source, state.selected, project.simulation);
      fs.writeFileSync(path.join(app_path, 'temp/simulate-browser-native-parity.json'), JSON.stringify(comparison, null, 2));
      assert.ok(comparison.success, JSON.stringify(comparison.differences.filter(item => item.failures)));
      console.log('Browser/native 6-DOF maximum difference: ' + comparison.maximum_absolute_difference);
    }
    await editor.click('#simulate-animation');
    await withSimulateAnimation(assert, title, async (animation, { wid }) => {
      const slider = '.ui-animation-slider';
      await animation.click(slider);
      await animation.press('End');
      await animation.waitFor(selector => {
        const control = document.querySelector(selector);
        return control.value === control.max;
      }, 'the playback slider reaches its final sample', 5000, slider);
      await animation.selectOption('.ui-animation-speed', '0.25');
      const before = await gui_browser.evaluate(wid => {
        const managed = [...jslab_web.window_manager.windows.values()].find(window => String(window.id) === String(wid));
        const frame = managed.iframe.contentWindow;
        const plot = frame.plot.plot_cont;
        const rect = plot.getBoundingClientRect();
        const outer = managed.iframe.getBoundingClientRect();
        return { title: managed.title, max: Number(frame.document.querySelector('.ui-animation-slider').max),
          meshes: plot.data.filter(trace => trace.type === 'mesh3d').length,
          triangles: plot.data.reduce((count, trace) => count + (trace.i?.length || 0), 0),
          x: outer.left + rect.left + rect.width * 0.5, y: outer.top + rect.top + rect.height * 0.5,
          ranges: ['xaxis', 'yaxis', 'zaxis'].map(key => plot._fullLayout.scene[key].range.slice()) };
      }, wid);
      await animation.click('.ui-animation-play');
      assert.equal(before.max, 1006);
      assert.equal(before.title, 'simulate-6dof.jslmo');
      assert.ok(before.meshes > 0);
      assert.ok(before.triangles >= 1000);
      await animation.waitFor(() => {
        const control = document.querySelector('.ui-animation-slider');
        return Number(control.value) > 1 && Number(control.value) < Number(control.max);
      }, 'playback restarts from the beginning');
      const camera = () => animation.evaluate(() => {
        const scene = plot.plot_cont._fullLayout.scene;
        return { zoom: scene.aspectratio.x, eye: { ...scene.camera.eye }, center: { ...scene.camera.center },
          frame: Number(document.querySelector('.ui-animation-slider').value),
          ranges: ['xaxis', 'yaxis', 'zaxis'].map(key => scene[key].range.slice()) };
      });
      const initial = await camera();
      await gui_browser.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: before.x, y: before.y, deltaY: -120, deltaX: 0 });
      const zoomed = await assert.waitFor(async () => {
        const next = await camera();
        return next.zoom !== initial.zoom && next;
      }, 'the plot zooms in response to the mouse wheel');
      const drag = async (dx, dy, modifiers = 0) => {
        const point = { x: before.x, y: before.y, button: 'left', modifiers };
        await gui_browser.send('Input.dispatchMouseEvent', { ...point, type: 'mousePressed', buttons: 1, clickCount: 1 });
        const end = { ...point, x: point.x + dx, y: point.y + dy };
        try {
          await gui_browser.send('Input.dispatchMouseEvent', { ...end, type: 'mouseMoved', buttons: 1 });
        } finally {
          await gui_browser.send('Input.dispatchMouseEvent', { ...end, type: 'mouseReleased', buttons: 0, clickCount: 1 });
        }
      };
      await drag(70, 30);
      const rotated = await assert.waitFor(async () => {
        const next = await camera();
        return ['x', 'y', 'z'].some(key => Math.abs(next.eye[key] - zoomed.eye[key]) > 1e-3) && next;
      }, 'the plot rotates during playback');
      await drag(45, 15, 8);
      const panned = await assert.waitFor(async () => {
        const next = await camera();
        return ['x', 'y', 'z'].some(key => Math.abs(next.center[key] - rotated.center[key]) > 1e-3) && next;
      }, 'the plot pans during playback');
      assert.approx(panned.zoom, zoomed.zoom, 1e-9);
      for(const [axis, range] of panned.ranges.entries()) {
        range.forEach((value, end) => assert.approx(value, before.ranges[axis][end], 1e-12));
      }
      assert.ok(panned.frame > 1 && panned.frame < 1006);
      await gui_browser.evaluate(() => jslab_web.worker_debugger.interrupt());
      await animation.waitFor(() => document.querySelector('.ui-animation-play').textContent.trim() === '\u25b6',
        'interrupt stops the live playback');
      const stopped = (await camera()).frame;
      const exported = await animation.evaluate(async () => {
        const mesh = plot.mesh_animation?.entries[0].mesh;
        const serialized = plot.toJSON();
        const json = typeof serialized === 'string' ? JSON.parse(serialized) : serialized;
        const png = await plot.toImage('png', [640, 480]);
        return { png, rigid: !!mesh, retained: plot.mesh_animation?.entries[0].mesh === mesh,
          vertices: json.data.reduce((sum, trace) => sum + (Array.isArray(trace.x) ? trace.x.length : 0), 0) };
      });
      assert.equal((await camera()).frame, stopped);
      assert.ok(exported.rigid && exported.retained && exported.vertices > 1000);
      assert.ok(exported.png.startsWith('data:image/png;base64,') && exported.png.length > 3000);
    });
  }, () => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'run the shipped 6-DOF mechanism through the Command Window',
    timeout_ms: 180000,
    fun: async function(assert) {
      const examples = await getExamplesFolder();
      const file = pathJoin(examples, 'resources', 'simulate-6dof.jslmo');
      assert.equal((await simulate(file, { run: true })).success, true);
      assert.equal(simulation.time.length, 1007);
    }
  }, assert));
}, { tags: ['gui', 'web', 'simulate'], timeout_ms: 270000 });

tests.add('Closing the loading Web Simulate window settles its real Command Window request', async function(assert) {
  const { main } = gui_test_app;
  const { withSimulateEditor } = require('../../../tester/fixtures/simulate');
  const managed = '[data-window-id="simulate-window"]';
  if(await main.evaluate(selector => !!document.querySelector(selector), managed)) {
    await withSimulateEditor(assert, () => {}, () => {});
  }
  const entry = await main.evaluate(() => new URL('./html/simulate-web.html', document.baseURI).href);
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'create the project for a real Simulate startup',
    fun: function(assert, directory) {
      const file = pathJoin(directory, 'LoadingSimulate.jslmo');
      const source = 'model LoadingSimulate\nequation\nend LoadingSimulate;\n';
      assert.equal(writeFile(file, JSON.stringify({ format: 'JSLAB Simulate', version: 1, source })), true);
      return file;
    },
    workspace_directory: {
      async verify(assert, file) {
        await main.withDocumentRequestGate(entry, async waitForRequest => {
          const command = PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
            name: 'a real simulate command rejects when its loading window is closed',
            timeout_ms: 30000,
            fun: async function(assert, file) {
              const cancelled = jsl.inter.lang.currentString(675);
              await assert.rejects(() => simulate(file, { run: true }), error => error.message === cancelled);
            }
          }, assert, file).then(() => null, error => error);
          await waitForRequest();
          await main.click(managed + ' .web-window-system-action.close');
          await main.waitVisible(managed, false);
          const error = await command;
          if(error) throw error;
        });
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, '', 'simulate-startup-close-window-ready');
      }
    }
  }, assert);
}, { tags: ['gui', 'web', 'simulate'], timeout_ms: 50000 });

tests.add('Web Simulate imports an external block, preserves its labels and saves a portable executable project', async function(assert) {
  await gui_browser.evaluate(() => void jslab_web.windows._openSimulateWindow());
  await gui_browser.waitFor(() => !!jslab_web.window_manager.windows.get('simulate-window')?.iframe.contentWindow.win_simulate,
    'external block editor', 30000);
  await gui_browser.evaluate(() => {
    const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
    const doc = frame.document;
    doc.getElementById('simulate-new').click();
    doc.getElementById('simulate-library-open').click();
    const source = 'block BrowserExternal "External block description"\n' +
      ' parameter Real gain(unit="mm",displayUnit="m")=2000 "External gain";\n output Real y;\nequation\n y=gain;\n' +
      ' annotation(Icon(graphics={Rectangle(extent={{-100,100},{100,-100}},' +
      'fillColor={0,128,255},fillPattern=FillPattern.Solid),' +
      'Text(extent={{-90,40},{90,-40}},textString="Custom label")}));\nend BrowserExternal;';
    const transfer = new frame.DataTransfer();
    transfer.items.add(new frame.File([source], 'BrowserExternal.mo', { type: 'text/plain' }));
    const input = doc.getElementById('simulate-library-file');
    input.files = transfer.files;
    input.dispatchEvent(new frame.Event('change'));
  });
  await gui_browser.waitFor(() => {
    const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
    return !frame.win_simulate.busy && frame.win_simulate.imported_library_classes.some(item => item.type == 'BrowserExternal');
  }, 'real external library import', 120000);
  const labels = await gui_browser.evaluate(() => {
    jslab_web.changeLanguage('rsc');
    const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
    const doc = frame.document;
    const search = doc.getElementById('simulate-library-search');
    search.value = 'BrowserExternal';
    search.dispatchEvent(new frame.Event('input'));
    const button = doc.querySelector('[data-library-type="BrowserExternal"]');
    const labels = { name: button.textContent, description: button.title };
    button.click();
    return labels;
  });
  assert.equal(labels.name, 'BrowserExternal');
  assert.equal(labels.description, 'External block description');
  await gui_browser.waitFor(() => {
    const doc = jslab_web.window_manager.windows.get('simulate-window').iframe.contentDocument;
    return doc.querySelector('.simulate-component')?.textContent.includes('Custom label');
  }, 'external block custom icon', 30000);
  await gui_browser.evaluate(() => {
    const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
    frame.document.querySelector('.simulate-component').dispatchEvent(new frame.MouseEvent('dblclick', { bubbles: true }));
  });
  await gui_browser.waitFor(() => {
    const doc = jslab_web.window_manager.windows.get('simulate-window').iframe.contentDocument;
    return doc.querySelector('[data-property="gain"] .simulate-property-name span')?.textContent == 'External gain';
  }, 'external property help', 30000);
  const unit = await gui_browser.evaluate(() => {
    const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
    const row = frame.document.querySelector('[data-property="gain"]');
    const unit = row.querySelector('select');
    const input = row.querySelector('input');
    const state = { unit: unit.value, defaultValue: input.placeholder };
    input.value = '3';
    input.dispatchEvent(new frame.Event('input'));
    frame.document.getElementById('simulate-component-apply').click();
    return state;
  });
  assert.equal(unit.unit, 'm');
  assert.equal(unit.defaultValue, '2');
  await gui_browser.waitFor(() => {
    const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
    return frame.document.getElementById('simulate-component-dialog').hidden;
  }, 'external property change');
  await gui_browser.evaluate(() => {
    const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
    frame.win_simulate.setFilePath('/workspace/browser-external.jslmo');
    globalThis.web_external_save = { pending: true };
    frame.win_simulate.saveModel(false).then(() => {
      globalThis.web_external_save.pending = false;
    },
    error => {
      globalThis.web_external_save = { pending: false, error: String(error) };
    });
  });
  await gui_browser.waitFor(() => !globalThis.web_external_save.pending, 'portable external project save');
  const saved = await gui_browser.evaluate(() => {
    const project = JSON.parse(jslab_web.fs.readTextFileSync('/workspace/browser-external.jslmo'));
    return { error: globalThis.web_external_save.error, count: project.libraries.length,
      entry: project.libraries[0].entry, source: project.source };
  });
  assert.equal(saved.error, undefined);
  assert.equal(saved.count, 1);
  assert.equal(saved.entry, 'BrowserExternal.mo');
  assert.ok(saved.source.includes('BrowserExternal browserExternal '), saved.source);
  await gui_browser.evaluate(() => {
    jslab_web.changeLanguage('en');
    jslab_web.window_manager.close('simulate-window');
    globalThis.web_simulation_check = { running: true };
    jslab_web.sandbox_api.evaluate('await simulate("/workspace/browser-external.jslmo", {run:true}); simulation.get("browserExternal.y").at(-1);')
      .then(result => {
        globalThis.web_simulation_check = { running: false, result };
      },
      error => {
        globalThis.web_simulation_check = { running: false, error: String(error.stack || error) };
      });
  });
  await gui_browser.waitFor(() => !globalThis.web_simulation_check.running, 'restored external block simulation', 120000);
  const result = await gui_browser.evaluate(() => globalThis.web_simulation_check);
  assert.equal(result.error, undefined);
  assert.equal(result.result.ok, true);
  assert.equal(result.result.value, 3000);
}, { tags: ['gui', 'web', 'simulate'], timeout_ms: 240000 });

tests.add('Web native scenes follow arbitrary block dimensions and colors after parameter changes', async function(assert) {
  await gui_browser.evaluate(() => {
    for(const win of jslab_web.window_manager.windows.values()) {
      if(win.iframe.contentDocument?.getElementById('figure-content')) {
        jslab_web.window_manager.close(win.id);
      }
    }
  });
  const source = 'model NativeScenePlant\n' +
    ' parameter Real beamWidth=0.1; parameter Integer red=11;\n' +
    ' inner Modelica.Mechanics.MultiBody.World world;\n' +
    ' Modelica.Mechanics.MultiBody.Joints.Revolute pivot(phi(start=0.3,fixed=true),w(start=0,fixed=true));\n' +
    ' Modelica.Mechanics.MultiBody.Parts.BodyShape payload(r={1,0,0},m=1,r_CM={0.5,0,0},' +
    'I_11=0.1,I_22=0.1,I_33=0.1,shapeType="box",width=beamWidth,height=0.2,color={red,22,33});\n' +
    'equation connect(world.frame_b,pivot.frame_a); connect(pivot.frame_b,payload.frame_a);\nend NativeScenePlant;';
  for(const [index, width, red] of [[0, 0.1, 11], [1, 0.25, 77]]) {
    await gui_browser.evaluate(({ source, index, width, red }) => {
      if(index == 0) {
        jslab_web.fs.writeTextFileSync('/workspace/native-scene.mo', source);
      }
      globalThis.native_scene_previous_windows = new Set(jslab_web.window_manager.windows.values());
      globalThis.native_scene_check = { running: true };
      const options = { run: true, parameters: { beamWidth: width, red },
        simulation: { stop_time: 0.1, intervals: 10 }, animation: { play: false } };
      const code = 'await simulate(' + JSON.stringify(index == 0 ? '/workspace/native-scene.mo' : '') + ',' + JSON.stringify(options) + ');';
      jslab_web.sandbox_api.evaluate(code).then(result => {
        native_scene_check = { running: false, result };
      }, error => {
        native_scene_check = { running: false, error: String(error.stack || error) };
      });
    }, { source, index, width, red });
    await gui_browser.waitFor(() => !native_scene_check.running, 'native model geometry', 90000);
    const execution = await gui_browser.evaluate(() => native_scene_check);
    assert.equal(execution.error, undefined);
    assert.equal(execution.result.success, true);
    const state = await gui_browser.evaluate(red => {
      const figures = Array.from(jslab_web.window_manager.windows.values()).filter(win =>
        !native_scene_previous_windows.has(win) && win.iframe.contentDocument?.querySelector('input[type=range]'));
      const managed = figures.find(win => win.title === 'native-scene.jslmo');
      const traces = managed?.iframe.contentWindow.plot.plot_cont.data.filter(trace => trace.color == 'rgb(' + red + ',22,33)') || [];
      const edges = [];
      for(const trace of traces) {
        const distance = (a, b) => Math.hypot(...['x', 'y', 'z'].map(axis => trace[axis][a] - trace[axis][b]));
        for(let i = 0; i + 3 < trace.x.length; i++) {
          edges.push([distance(i, i + 3), distance(i, i + 1)]);
        }
      }
      const model = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow.win_simulate;
      return { edges, specular: traces[0]?.lighting.specular, figures: figures.map(win => win.title),
        output: model.output.textContent, model: model.projectFileName() };
    }, red);
    assert.ok(state.edges.some(pair => Math.abs(pair[0] - width) < 2e-6 && Math.abs(pair[1] - 0.2) < 2e-6),
      JSON.stringify({ ...state, index, width, edges: state.edges.filter(pair => pair[0] || pair[1]).slice(-28) }));
    assert.ok(Math.abs(state.specular - 0.7) < 1e-6);
  }
  assert.equal(gui_requests.filter(url => url.includes('/animation/scene-core_bg.wasm')).length, 1,
    JSON.stringify(gui_requests.filter(url => url.includes('/animation/scene-core_bg.wasm'))));
}, { tags: ['gui', 'web', 'simulate'], timeout_ms: 180000 });

tests.add('Web CAD animation loads portable library meshes and materials and survives worker closure', async function(assert) {
  await gui_browser.ensureViewport(1440, 1000);
  const result = await gui_browser.evaluate(async () => {
    const dxf = '0\nSECTION\n2\nENTITIES\n0\n3DFACE\n62\n1\n10\n0\n20\n0\n30\n0\n11\n1\n21\n0\n31\n0\n12\n0\n22\n1\n32\n0\n13\n0\n23\n1\n33\n0\n0\nENDSEC\n0\nEOF\n';
    const obj = 'mtllib colors.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl yellow\nf 1 2 3\n';
    const stl = new Uint8Array(134);
    const view = new DataView(stl.buffer);
    view.setUint32(80, 1, true);
    [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, index) => view.setFloat32(84 + index * 4, value, true));
    const chunk = (id, data) => {
      const bytes = new Uint8Array(6 + data.length);
      const view = new DataView(bytes.buffer);
      view.setUint16(0, id, true);
      view.setUint32(2, bytes.length, true);
      bytes.set(data, 6);
      return Array.from(bytes);
    };
    const name = new TextEncoder().encode('paint\0');
    const vertices = new Uint8Array(38);
    const vertexView = new DataView(vertices.buffer);
    vertexView.setUint16(0, 3, true);
    [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, index) => vertexView.setFloat32(2 + index * 4, value, true));
    const faces = [1, 0, 0, 0, 1, 0, 2, 0, 0, 0, ...chunk(0x4130, [...name, 1, 0, 0, 0])];
    const mesh = chunk(0x4000, [...new TextEncoder().encode('part\0'), ...chunk(0x4100,
      [...chunk(0x4110, vertices), ...chunk(0x4120, faces)])]);
    const material = chunk(0xafff, [...chunk(0xa000, name), ...chunk(0xa020, chunk(0x0011, [0, 0, 255]))]);
    const threeDS = new Uint8Array(chunk(0x4d4d, chunk(0x3d3d, [...mesh, ...material])));
    const source = 'model CadPlant\n' +
      ' inner Modelica.Mechanics.MultiBody.World world(animateWorld=false,animateGravity=false);\n' +
      ' Real clock(start=0,fixed=true);\n' +
      ['dxf', 'stl', 'obj', '3ds'].map((extension, index) => ' Modelica.Mechanics.MultiBody.Visualizers.FixedShape mesh' + index +
        '(shapeType="modelica://MeshLibrary/Resources/part.' + extension + '",r_shape={' + index * 4 + ',clock,0},length=2,width=3,height=4,extra=1,color={11,22,33});\n').join('') +
      'equation der(clock)=1;\n' + ['0', '1', '2', '3'].map(index => ' connect(world.frame_b,mesh' + index + '.frame_a);\n').join('') +
      'end CadPlant;';
    const files = [['package.mo', 'package MeshLibrary "Original external label"\nend MeshLibrary;'],
      ['Resources/part.dxf', dxf], ['Resources/part.stl', stl], ['Resources/part.obj', obj], ['Resources/part.3ds', threeDS],
      ['Resources/colors.mtl', 'newmtl yellow\nKd 1 1 0\n']].map(([path, bytes]) => {
      if(typeof bytes == 'string') {
        bytes = new TextEncoder().encode(bytes);
      }
      return { path, data: btoa(Array.from(bytes, value => String.fromCharCode(value)).join('')) };
    });
    jslab_web.fs.writeTextFileSync('/workspace/cad-plant.jslmo', JSON.stringify({ format: 'JSLAB Simulate', version: 1,
      source, libraries: [{ id: 'cad_fixture', entry: 'package.mo', roots: ['MeshLibrary'], files }] }));
    globalThis.web_cad_check = { running: true };
    jslab_web.sandbox_api.evaluate('await simulate("/workspace/cad-plant.jslmo",{run:true,simulation:{stop_time:0.1,intervals:2},animation:{play:false}});')
      .then(result => {
        web_cad_check = { running: false, result };
      },
      error => {
        web_cad_check = { running: false, error: String(error.stack || error) };
      });
    return true;
  });
  assert.equal(result, true);
  await gui_browser.waitFor(() => !web_cad_check.running, 'portable CAD animation', 120000);
  const state = await gui_browser.evaluate(() => {
    const controller = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow.win_simulate;
    const figure = Array.from(jslab_web.window_manager.windows.values()).filter(win => win.iframe.contentDocument?.querySelector('input[type=range]')).pop();
    const plot = figure?.iframe.contentWindow.plot.plot_cont;
    const traces = plot?.data || [];
    const vertices = traces.flatMap(trace => Array.from(trace.x, (x, index) => [x, trace.y[index], trace.z[index]]));
    const colors = traces.flatMap(trace => trace.facecolor || [trace.color]);
    const keys = Object.keys(controller.result?.scene?.resources || {});
    const errors = controller.result?.scene?.error;
    controller.compiler.close();
    const slider = figure?.iframe.contentDocument.querySelector('input[type=range]');
    if(slider) {
      slider.value = slider.max;
      slider.dispatchEvent(new figure.iframe.contentWindow.Event('input'));
    }
    return { ...web_cad_check, vertices, colors, keys, errors };
  });
  assert.equal(state.error, undefined);
  assert.equal(state.result.success, true, JSON.stringify(state));
  assert.equal(state.errors, undefined);
  assert.equal(state.keys.length, 5);
  assert.ok(state.keys.includes('modelica://MeshLibrary/Resources/colors.mtl'));
  for(const color of ['rgb(255,0,0)', 'rgb(11,22,33)', 'rgb(255,255,0)', 'rgb(0,0,255)']) {
    assert.ok(state.colors.includes(color), JSON.stringify(state));
  }
  for(const point of [[2, 0, 0], [0, 3, 0], [6, 0, 0], [4, 3, 0], [10, 0, 0], [8, 3, 0], [14, 0, 0], [12, 3, 0]]) {
    assert.ok(state.vertices.some(value => value.every((coordinate, index) => Math.abs(coordinate - point[index]) < 1e-6)), JSON.stringify({ point, state }));
  }
  await gui_browser.waitFor(() => {
    const figure = Array.from(jslab_web.window_manager.windows.values()).filter(win => win.iframe.contentDocument?.querySelector('input[type=range]')).pop();
    const viewer = figure?.iframe.contentWindow.plot;
    const traces = viewer?.mesh_animation ? viewer.mesh_animation.exportData() : viewer?.plot_cont.data;
    return traces?.some(trace => Array.from(trace.y).some(value => Math.abs(value - 3.1) < 1e-5));
  }, 'CAD frame after solver worker closure');
  const exported = await gui_browser.evaluate(async () => {
    const figure = Array.from(jslab_web.window_manager.windows.values()).filter(win => win.iframe.contentDocument?.querySelector('input[type=range]')).pop();
    const viewer = figure.iframe.contentWindow.plot;
    const mesh = viewer.mesh_animation?.entries[0].mesh;
    const serialized = viewer.toJSON();
    const json = typeof serialized == 'string' ? JSON.parse(serialized) : serialized;
    const png = await viewer.toImage('png', [480, 360]);
    return { png, array: Array.isArray(json.data[0].x),
      current: json.data.some(trace => trace.y.some(value => Math.abs(value - 3.1) < 1e-5)),
      retained: !viewer.mesh_animation || viewer.mesh_animation.entries[0].mesh === mesh };
  });
  assert.ok(exported.array && exported.current && exported.retained,
    JSON.stringify({ array: exported.array, current: exported.current, retained: exported.retained }));
  assert.ok(exported.png.startsWith('data:image/png;base64,') && exported.png.length > 3000);
  require('fs').writeFileSync(require('path').join(app_path, 'temp/simulate-rigid-export.png'),
    Buffer.from(exported.png.split(',')[1], 'base64'));
  const capture = await gui_browser.send('Page.captureScreenshot', { format: 'png' });
  require('fs').writeFileSync(require('path').join(app_path, 'temp/simulate-cad-meshes.png'), Buffer.from(capture.data, 'base64'));
  assert.equal(gui_requests.filter(url => url.includes('/animation/scene-core_bg.wasm')).length, 1,
    JSON.stringify(gui_requests.filter(url => url.includes('/animation/scene-core_bg.wasm'))));
}, { tags: ['gui', 'web', 'simulate'], timeout_ms: 180000 });

tests.add('Web Simulate imports a standalone source folder with icons and CAD resources through an entry selector', async function(assert) {
  await gui_browser.ensureViewport(1440, 1000);
  await gui_browser.evaluate(() => void jslab_web.windows._openSimulateWindow());
  await gui_browser.waitFor(() => !!jslab_web.window_manager.windows.get('simulate-window')?.iframe.contentWindow.win_simulate,
    'standalone folder editor', 30000);
  await gui_browser.evaluate(() => {
    const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
    const doc = frame.document;
    doc.getElementById('simulate-new').click();
    doc.getElementById('simulate-library-open').click();
    const source = 'model ZAsset "Original external model description"\n' +
      ' inner Modelica.Mechanics.MultiBody.World world(animateWorld=false,animateGravity=false);\n' +
      ' output Real y; Real clock(start=0,fixed=true);\n' +
      ' Modelica.Mechanics.MultiBody.Visualizers.FixedShape shape(shapeType="modelica://ZAsset/Resources/body.obj",length=1,width=1,height=1,r_shape={clock,0,0});\n' +
      'equation der(clock)=1; y=5; connect(world.frame_b,shape.frame_a);\n' +
      ' annotation(Icon(graphics={Bitmap(extent={{-100,-100},{100,100}},fileName="modelica://ZAsset/Resources/icon.svg")}));\nend ZAsset;';
    const transfer = new frame.DataTransfer();
    for(const [path, data] of [['ZAsset.mo', source], ['AUnused.mo', 'block AUnused\noutput Real y;\nequation y=999;\nend AUnused;'],
      ['Resources/icon.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#19a461"/></svg>'],
      ['Resources/body.obj', 'mtllib colors.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl pink\nf 1 2 3\n'],
      ['Resources/colors.mtl', 'newmtl pink\nKd 1 0.2 0.5\n']]) {
      const file = new frame.File([data], path.split('/').at(-1));
      Object.defineProperty(file, 'webkitRelativePath', { value: 'LooseParts/' + path });
      transfer.items.add(file);
    }
    const input = doc.getElementById('simulate-library-folder');
    input.files = transfer.files;
    input.dispatchEvent(new frame.Event('change'));
  });
  await gui_browser.waitFor(() => !jslab_web.window_manager.windows.get('simulate-window').iframe.contentDocument
    .getElementById('simulate-library-entry-choice').hidden, 'source entry selector', 30000);
  const choices = await gui_browser.evaluate(() => {
    const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
    return { entries: Array.from(frame.document.getElementById('simulate-library-entry').options, option => option.value),
      count: frame.win_simulate.project_libraries.length };
  });
  assert.deepEqual(choices.entries, ['AUnused.mo', 'ZAsset.mo']);
  assert.equal(choices.count, 0);
  for(const [lang, expected] of [['en', 'Source file'], ['rs', 'Izvorna datoteka'], ['rsc', 'Изворна датотека']]) {
    const label = await gui_browser.evaluate(lang => {
      jslab_web.changeLanguage(lang);
      return jslab_web.window_manager.windows.get('simulate-window').iframe.contentDocument
        .querySelector('label[for="simulate-library-entry"]').textContent;
    }, lang);
    assert.equal(label, expected);
  }
  await gui_browser.evaluate(selectSimulateEntry, 'ZAsset.mo');
  await gui_browser.waitFor(() => {
    const controller = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow.win_simulate;
    return !controller.busy && controller.imported_library_classes.some(item => item.type == 'ZAsset');
  }, 'standalone source folder import', 120000);
  for(const lang of ['en', 'rs', 'rsc']) {
    const label = await gui_browser.evaluate(lang => {
      jslab_web.changeLanguage(lang);
      const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
      const search = frame.document.getElementById('simulate-library-search');
      search.value = 'ZAsset';
      search.dispatchEvent(new frame.Event('input'));
      const button = frame.document.querySelector('[data-library-type="ZAsset"]');
      return { name: button?.textContent, description: button?.title };
    }, lang);
    assert.equal(label.name, 'ZAsset');
    assert.equal(label.description, 'Original external model description');
  }
  await gui_browser.evaluate(() => {
    jslab_web.changeLanguage('en');
    jslab_web.window_manager.windows.get('simulate-window').iframe.contentDocument.querySelector('[data-library-type="ZAsset"]').click();
  });
  await gui_browser.waitFor(() => !!jslab_web.window_manager.windows.get('simulate-window').iframe.contentDocument.querySelector('.simulate-component image'),
    'standalone source icon', 30000);
  await gui_browser.evaluate(() => {
    const controller = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow.win_simulate;
    controller.setFilePath('/workspace/standalone-assets.jslmo');
    globalThis.web_standalone_assets = { pending: true };
    controller.saveModel(false).then(() => {
      web_standalone_assets.pending = false;
    },
    error => {
      web_standalone_assets = { pending: false, error: String(error) };
    });
  });
  await gui_browser.waitFor(() => !web_standalone_assets.pending, 'portable standalone resource save');
  const saved = await gui_browser.evaluate(() => {
    const project = JSON.parse(jslab_web.fs.readTextFileSync('/workspace/standalone-assets.jslmo'));
    return { ...web_standalone_assets, entry: project.libraries[0].entry,
      roots: project.libraries[0].roots, files: project.libraries[0].files.length,
      component: jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow.win_simulate.model.components.find(item => item.type == 'ZAsset').name };
  });
  assert.equal(saved.error, undefined);
  assert.equal(saved.entry, 'ZAsset.mo');
  assert.equal(saved.files, 5);
  assert.deepEqual(saved.roots, ['ZAsset']);
  await gui_browser.evaluate(component => {
    jslab_web.window_manager.close('simulate-window');
    globalThis.web_standalone_assets = { pending: true };
    jslab_web.sandbox_api.evaluate('await simulate("/workspace/standalone-assets.jslmo",{run:true,simulation:{stop_time:0.1,intervals:2},animation:{play:false}});' +
      'simulation.get(' + JSON.stringify(component + '.y') + ').at(-1);').then(result => {
      web_standalone_assets = { pending: false, result };
    }, error => {
      web_standalone_assets = { pending: false, error: String(error.stack || error) };
    });
  }, saved.component);
  await gui_browser.waitFor(() => !web_standalone_assets.pending, 'restored standalone model with CAD', 120000);
  const final = await gui_browser.evaluate(() => {
    const controller = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow.win_simulate;
    const figure = Array.from(jslab_web.window_manager.windows.values()).filter(win => win.iframe.contentDocument?.querySelector('input[type=range]')).pop();
    return { ...web_standalone_assets, errorDetails: controller.result?.scene?.error,
      resources: Object.keys(controller.result?.scene?.resources || {}),
      colors: figure?.iframe.contentWindow.plot.plot_cont.data.flatMap(trace => trace.facecolor || [trace.color]) };
  });
  assert.equal(final.error, undefined);
  assert.equal(final.errorDetails, undefined);
  assert.equal(final.result.ok, true);
  assert.equal(final.result.value, 5);
  assert.deepEqual(final.resources.sort(), ['modelica://ZAsset/Resources/body.obj', 'modelica://ZAsset/Resources/colors.mtl']);
  assert.ok(final.colors.includes('rgb(255,51,128)'), JSON.stringify(final));
  await gui_browser.evaluate(() => {
    const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
    frame.document.getElementById('simulate-library-open').click();
    const project = JSON.parse(jslab_web.fs.readTextFileSync('/workspace/standalone-assets.jslmo'));
    const transfer = new frame.DataTransfer();
    for(const entry of project.libraries[0].files) {
      let source = atob(entry.data);
      if(entry.path == 'ZAsset.mo') {
        source = source.replace('y=5;', 'y=7;').replace('Original external model description', 'Updated external model description');
      }
      if(entry.path.endsWith('icon.svg')) {
        source = source.replace('#19a461', '#dc2392');
      }
      if(entry.path.endsWith('body.obj')) {
        source = source.replace('v 1 0 0', 'v 2 0 0');
      }
      if(entry.path.endsWith('colors.mtl')) {
        source = source.replace('Kd 1 0.2 0.5', 'Kd 0.1 0.8 0.2');
      }
      const file = new frame.File([source], entry.path.split('/').at(-1));
      Object.defineProperty(file, 'webkitRelativePath', { value: 'UpdatedParts/' + entry.path });
      transfer.items.add(file);
    }
    const input = frame.document.getElementById('simulate-library-folder');
    input.files = transfer.files;
    input.dispatchEvent(new frame.Event('change'));
  });
  await gui_browser.waitFor(() => !jslab_web.window_manager.windows.get('simulate-window').iframe.contentDocument
    .getElementById('simulate-library-entry-choice').hidden, 'updated source selection', 30000);
  await gui_browser.evaluate(selectSimulateEntry, 'ZAsset.mo');
  await gui_browser.waitFor(() => {
    const controller = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow.win_simulate;
    return !controller.busy && controller.imported_library_classes.some(item => item.type == 'ZAsset' && item.description == 'Updated external model description');
  }, 'updated external class metadata', 90000);
  await gui_browser.waitFor(() => {
    const doc = jslab_web.window_manager.windows.get('simulate-window').iframe.contentDocument;
    return Array.from(doc.querySelectorAll('.simulate-component image')).some(image => {
      const url = image.getAttribute('href') || '';
      return url.startsWith('data:') && atob(url.split(',')[1]).includes('#dc2392');
    });
  }, 'updated external block icon', 30000);
  for(const reopen of [false, true]) {
    await gui_browser.evaluate(async ({ component, reopen }) => {
      const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow;
      if(reopen) {
        await frame.win_simulate.saveModel(false);
        jslab_web.window_manager.close('simulate-window');
      } else {
        frame.document.getElementById('simulate-library-close').click();
      }
      globalThis.web_standalone_assets = { pending: true };
      jslab_web.sandbox_api.evaluate('await simulate(' + JSON.stringify(reopen ? '/workspace/standalone-assets.jslmo' : '') +
        ',{run:true,simulation:{stop_time:0.1,intervals:2},animation:{play:false}}); simulation.get(' + JSON.stringify(component + '.y') + ').at(-1);')
        .then(result => {
          web_standalone_assets = { pending: false, result };
        },
        error => {
          web_standalone_assets = { pending: false, error: String(error.stack || error) };
        });
    }, { component: saved.component, reopen });
    await gui_browser.waitFor(() => !web_standalone_assets.pending, 'updated standalone simulation', 120000);
    const updated = await gui_browser.evaluate(() => {
      const controller = jslab_web.window_manager.windows.get('simulate-window').iframe.contentWindow.win_simulate;
      const figure = Array.from(jslab_web.window_manager.windows.values()).filter(win => win.iframe.contentDocument?.querySelector('input[type=range]')).pop();
      return { ...web_standalone_assets, libraries: controller.project_libraries.length, roots: controller.project_libraries[0].roots,
        colors: figure?.iframe.contentWindow.plot.plot_cont.data.flatMap(trace => trace.facecolor || [trace.color]),
        vertices: figure?.iframe.contentWindow.plot.plot_cont.data.flatMap(trace => Array.from(trace.x)) };
    });
    assert.equal(updated.error, undefined);
    assert.equal(updated.result.ok, true);
    assert.equal(updated.result.value, 7);
    assert.equal(updated.libraries, 1);
    assert.deepEqual(updated.roots, ['ZAsset']);
    assert.ok(updated.colors.includes('rgb(26,204,51)'), JSON.stringify(updated));
    assert.ok(updated.vertices.some(value => Math.abs(value - 2) < 1e-6), JSON.stringify(updated));
  }
}, { tags: ['gui', 'web', 'simulate'], timeout_ms: 240000 });

tests.add('Bundled 6-DOF animation opens and closes its graphical playback controls', async function(assert) {
  const previous = await gui_browser.evaluate(() => Array.from(jslab_web.window_manager.windows.keys()));
  const openAnimation = async () => {
    const result = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(
      'await getExamples(); await run("/workspace/examples/animateSimulateExample.jsl", undefined, false, true); true;'));
    assert.equal(result.ok, true, JSON.stringify(result));
    await gui_browser.waitFor(previous => Array.from(jslab_web.window_manager.windows.values()).some(win => {
      const controls = win.iframe.contentDocument?.querySelector('.ui-animation');
      return !previous.includes(win.id) && win.title === 'simulate-6dof.jslmo' &&
        controls?.getBoundingClientRect().height > 0 && controls.querySelector('.ui-animation-slider');
    }), '6-DOF playback controls are visible', 30000, previous);
    return gui_browser.evaluate(previous => Array.from(jslab_web.window_manager.windows.values())
      .find(win => !previous.includes(win.id) && win.title === 'simulate-6dof.jslmo' &&
        win.iframe.contentDocument?.querySelector('.ui-animation-slider')).id, previous);
  };
  const animation = await openAnimation();
  const closed = await gui_browser.evaluate(async id => {
    const windows = jslab_web.window_manager;
    const figures = jslab_web.ui_sandbox_api.jsl.inter.figures;
    const figure = Object.values(figures.open_figures).find(item => String(item.wid) === String(id));
    const controls = figure._animation_controls;
    const view = figure.dom.defaultView;
    const snapshot = view.plot.mesh_animation.snapshot;
    const live_snapshot = snapshot().some(mesh => mesh.x.length > 0);
    const playing = controls.playing;
    view.dispatchEvent(new view.Event('resize'));
    const removed = windows.close(id);
    const index = controls.index;
    await new Promise(resolve => setTimeout(resolve, 160));
    return { playing, removed, live_snapshot, retired_snapshot: snapshot().length === 0, stopped: !controls.playing,
      noLateFrames: controls.index === index, closedAgain: await figure.close() };
  }, animation);
  assert.deepEqual(closed, { playing: true, removed: true, live_snapshot: true, retired_snapshot: true,
    stopped: true, noLateFrames: true, closedAgain: false });
  previous.push(animation);
  const reopened = await openAnimation();
  assert.ok(reopened !== animation);
  const playing = await gui_browser.evaluate(id => {
    const { figures } = jslab_web.ui_sandbox_api.jsl.inter;
    const figure = Object.values(figures.open_figures).find(item => String(item.wid) === String(id));
    return figure._animation_controls.playing;
  }, reopened);
  assert.equal(playing, true);
  await gui_browser.evaluate(id => {
    jslab_web.window_manager.close(id);
    jslab_web.window_manager.close('simulate-window');
  }, reopened);
}, { tags: ['gui', 'web', 'simulate'], timeout_ms: 120000 });
