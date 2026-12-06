/**
 * @file Simulate integration through the actual desktop command window and solver
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Shared observations for real Simulate animation checks.
 */
class PRDC_JSLAB_DESKTOP_SIMULATE_TEST_HELPER {

  /**
   * Reads the animation slider in the scientific renderer.
   * @returns {number} Current animation index.
   */
  static animationIndex() {
    var figure = Object.values(jsl.inter.figures.open_figures).find(item =>
      item.dom && item.dom.querySelector('input[type="range"]'));
    return Number(figure.dom.querySelector('input[type="range"]').value);
  }

  /**
   * Samples actual playback ticks so a slow render between samples does not skew timing.
   * @param {number} minimum_ms Minimum elapsed time between samples.
   * @returns {Promise<Object[]>} Simulation and monotonic times for two ticks.
   */
  static playbackSamples(minimum_ms) {
    const figure = Object.values(jsl.inter.figures.open_figures).find(item => item._animation_controls);
    const controls = figure._animation_controls;
    const clock = figure.context.performance;
    const time = jsl.context.simulation.time;
    const duration = time[time.length - 1] - time[0];
    const tick = controls._tick;
    return new Promise((resolve, reject) => {
      let first;
      const timer = setTimeout(() => {
        controls._tick = tick;
        reject(Error('The animation did not produce enough playback samples.'));
      }, 8000);
      controls._tick = function() {
        const wall = clock.now();
        tick.call(this);
        const sample = { time: time[this.index], duration, wall };
        if(!first) first = sample;
        else if(wall - first.wall >= minimum_ms) {
          clearTimeout(timer);
          controls._tick = tick;
          resolve([first, sample]);
        }
      };
    });
  }

  /**
   * Measures native geometry and completed Plotly updates in the actual figure.
   * @returns {Promise<Object>} Frame timings and peak renderer concurrency.
   */
  static async profileAnimation() {
    var figure = Object.values(jsl.inter.figures.open_figures).find(item =>
      item.dom && item.dom.querySelector('.ui-animation-speed'));
    var context = figure.context;
    var clock = context.performance;
    var module = await jsl.inter.env._scene_module;
    var Scene = module.PRDC_OMJSL_SCENE;
    var geometry_method = context.plot.mesh_animation ? 'transforms' : 'frame';
    var frame = Scene.prototype[geometry_method];
    var restyle = context.Plotly.restyle;
    var transform_update = context.plot.updateMeshTransforms;
    var geometry = [];
    var drawing = [];
    var conversion = [];
    var mesh_update = [];
    var mesh_draw = [];
    var gpu_draw = [];
    var restores = [];
    var scene = context.plot.plot_cont._fullLayout.scene._scene;
    var gl = scene.glplot.gl;
    var debug = gl.getExtension('WEBGL_debug_renderer_info');
    var renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    Object.values(scene.traces).forEach(function(trace) {
      for(const [target, method, values] of [[trace, 'update', conversion],
        [trace.mesh, 'update', mesh_update], [trace.mesh, 'draw', mesh_draw]]) {
        const original = target[method];
        target[method] = function(...args) {
          var started = clock.now();
          try {
            return original.apply(this, args);
          } finally {
            values.push(clock.now() - started);
          }
        };
        restores.push(() => { target[method] = original; });
      }
    });
    var active = 0;
    var peak = 0;
    var play = figure.dom.querySelector('input[type="range"]').previousElementSibling;
    Scene.prototype[geometry_method] = function(...args) {
      var started = clock.now();
      try {
        return frame.apply(this, args);
      } finally {
        geometry.push(clock.now() - started);
      }
    };
    context.plot.updateMeshTransforms = function(...args) {
      var started = clock.now();
      try {
        return transform_update.apply(this, args);
      } finally {
        drawing.push(clock.now() - started);
      }
    };
    context.Plotly.restyle = async function(...args) {
      var started = clock.now();
      peak = Math.max(peak, ++active);
      try {
        return await restyle.apply(this, args);
      } finally {
        active--;
        drawing.push(clock.now() - started);
      }
    };
    var slider = figure.dom.querySelector('input[type="range"]');
    var speed = figure.dom.querySelector('.ui-animation-speed');
    speed.value = '1';
    speed.dispatchEvent(new context.Event('change'));
    var started = clock.now();
    try {
      if(play.textContent != '\u25b6') {
        play.click();
      }
      while(context.plot.drawing) {
        await new Promise(resolve => context.setTimeout(resolve, 10));
      }
      for(var index = 0; index < 35; index++) {
        if(index == 5) {
          geometry.length = drawing.length = conversion.length = mesh_update.length = mesh_draw.length = gpu_draw.length = 0;
        }
        var render_started = clock.now();
        slider.value = String(Math.round(index * Number(slider.max) / 35));
        slider.dispatchEvent(new context.Event('input'));
        await context.plot._flushUpdates();
        gl.finish();
        gpu_draw.push(clock.now() - render_started);
      }
    } finally {
      Scene.prototype[geometry_method] = frame;
      context.Plotly.restyle = restyle;
      context.plot.updateMeshTransforms = transform_update;
      restores.forEach(restore => restore());
    }
    var summarize = values => {
      values.sort((a, b) => a - b);
      return { count: values.length, mean_ms: values.reduce((sum, value) => sum + value, 0) / (values.length || 1),
        p95_ms: values[Math.floor((values.length - 1) * .95)] || 0, max_ms: values.at(-1) || 0 };
    };
    return { elapsed_ms: clock.now() - started, geometry: summarize(geometry), drawing: summarize(drawing),
      conversion: summarize(conversion), mesh_update: summarize(mesh_update), renderer: renderer,
      mesh_draw: summarize(mesh_draw),
      gpu_draw: summarize(gpu_draw), rigid: !!context.plot.mesh_animation,
      peak_drawing: peak, traces: context.plot.plot_cont.data.length,
      vertices: context.plot.plot_cont.data.reduce((sum, trace) => sum + trace.x.length, 0),
      triangles: context.plot.plot_cont.data.reduce((sum, trace) => sum + trace.i.length, 0) };
  }
}


const fs = require('fs');
const path = require('path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TEST_BROWSER } = require('../../../tester/gui/gui-test-browser');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { withSimulateEditor } = require('../../../tester/fixtures/simulate');
var tests = new PRDC_JSLAB_TESTS();
if(!globalThis.gui_desktop) {
  exports.MODULE_TESTS = tests;
  return;
}

tests.add('Simulate opens the selected project and pending Main window pickers settle safely during canceled shutdown', async function(assert, fixtures) {
  const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
  const picker = fixtures['file-picker'];
  const { main } = gui_test_app;
  const folderPicker = '#folder-navigation-container .open-folder';
  const originalPath = await main.evaluate(() => win_main.folder_navigation.current_path);
  const [folderTitle, logTitle] = await main.evaluate(() => [language.currentString(148), language.currentString(150)]);
  const requests = count => assert.waitFor(async () =>
    (await filePickerHostCommand(main, picker, 'requests')).length === count, 'native folder and log pickers opened');
  const targets = async () => (await fetch('http://127.0.0.1:' + gui_desktop_port + '/json/list')).json();
  const simulateTarget = async () => (await targets()).find(item => item.type === 'page' && item.url.endsWith('/simulate.html'));
  assert.equal(await simulateTarget(), undefined);
  const project = path.join(gui_desktop_profile, 'on-demand.jslmo');
  fs.writeFileSync(project, JSON.stringify({ format: 'JSLAB Simulate', version: 1,
    source: 'model OnDemand\nend OnDemand;' }));
  await gui_desktop.main.evaluate(project => {
    const list = document.createElement('ul');
    win_main.file_browser.addFileBrowserItem(project, { isDirectory: () => false }, list);
    document.getElementById('file-browser').append(list);
    list.firstElementChild.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  }, project);
  let target;
  for(let attempt = 0; attempt < 120 && !target; attempt++) {
    target = await simulateTarget();
    if(!target) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(target, 'Simulate opens after the file browser opens a .jslmo file');
  const client = new PRDC_JSLAB_GUI_TEST_BROWSER();
  await client.connect(target.webSocketDebuggerUrl);
  try {
    await client.waitFor(project => typeof win_simulate !== 'undefined' && win_simulate.file_path === project,
      'Simulate opened the selected project', 15000, project);
    assert.ok(await client.evaluate(() => win_simulate.editor.getValue().includes('model OnDemand')));
    await client.evaluate(() => {
      document.getElementById('simulate-stop-time').value = '45';
      document.getElementById('win-close').click();
    });
    await client.waitFor(() => !document.getElementById('close-dialog-cont').hidden, 'Simulate intercepts its window close');
    await client.evaluate(() => document.getElementById('close-dialog-cancel').click());
    await client.waitFor(() => document.getElementById('close-dialog-cont').hidden, 'Simulate cancels window close');
    await filePickerHostCommand(main, picker, 'prepare', 'directory', 'defer', folderTitle);
    await filePickerHostCommand(main, picker, 'prepare', 'save', 'defer', logTitle);
    await gui_desktop.main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
    await gui_desktop.main.waitFor(async () => (await win_main.platform.host.invoke('JSLAB_DESKTOP_GUI_TEST_FOREGROUND'))
      .endsWith('/main.html'), 'Command Window activation');
    await main.click(folderPicker);
    await requests(1);
    await main.click('#command-window-options .log');
    await main.click('#command-window-log .save-log');
    await requests(2);
    await main.click('#win-close');
    await client.waitFor(() => !document.getElementById('close-dialog-cont').hidden, 'Simulate intercepts application close');
    const savedPaths = await main.evaluate(() => win_main.folder_navigation.saved_paths);
    const persisted = JSON.parse(fs.readFileSync(path.join(gui_desktop_profile, 'config.json'), 'utf8'));
    assert.deepEqual(persisted.saved_paths, savedPaths);
    await gui_desktop.main.waitFor(async () => (await win_main.platform.host.invoke('JSLAB_DESKTOP_GUI_TEST_FOREGROUND'))
      .endsWith('/simulate.html'), 'Simulate requests foreground activation');
    const logFilename = path.join(picker.directory, 'saved.txt');
    await filePickerHostCommand(main, picker, 'release', 'directory');
    await filePickerHostCommand(main, picker, 'release', 'save');
    assert.equal(await main.evaluate(() => win_main._closing), true);
    await client.evaluate(() => document.getElementById('close-dialog-cancel').click());
    await client.waitFor(() => document.getElementById('close-dialog-cont').hidden, 'Simulate cancels application close');
    await gui_desktop.main.waitFor(() => !win_main._closing, 'Command Window resumes after Simulate cancels shutdown');
    assert.equal(await main.evaluate(() => win_main.folder_navigation.current_path), originalPath);
    assert.equal(fs.existsSync(logFilename), false);
    await filePickerHostCommand(main, picker, 'prepare', 'directory', 'select', folderTitle);
    await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
    await main.click(folderPicker);
    await requests(3);
    await main.waitFor(directory => win_main.folder_navigation.current_path === directory,
      'folder picking works after canceling shutdown', 10000, picker.directory + path.sep);
    assert.equal(await client.evaluate(() => document.getElementById('simulate-stop-time').value), '45');
    await client.evaluate(() => document.getElementById('win-close').click());
    await client.waitFor(() => !document.getElementById('close-dialog-cont').hidden, 'Simulate asks again before discarding edits');
    await client.evaluate(() => setTimeout(() => document.getElementById('close-dialog-discard').click(), 0));
    for(let attempt = 0; attempt < 40 && await simulateTarget(); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(await simulateTarget(), undefined);
  } finally {
    await main.evaluate(originalPath => {
      if(win_main.folder_navigation.current_path !== originalPath) win_main.folder_navigation.setPath(originalPath);
    }, originalPath);
    await client.close();
  }
}, { tags: ['gui', 'electron', 'integration', 'main-controls-shutdown'], gui_overrides: ['file-picker'], timeout_ms: 45000 });

tests.add('Electron startup defers Simulate project services until a model is opened', async function(assert, fixtures) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  await fixtures['native-app-shutdown'](async ({ main, profile, withWindow, nativeStartupState, closeApplication, exited }) => {
    const startup = { configured: true, testRunnerLoaded: false, rendererStartupLoaded: false,
      simulateModules: [], projectReady: false, sameProject: false };
    assert.deepEqual(await nativeStartupState(), startup);
    const filename = path.join(profile, 'DeferredProject.jslmo');
    fs.writeFileSync(filename, JSON.stringify({ format: 'JSLAB Simulate', version: 1,
      source: 'model DeferredProject\nequation\nend DeferredProject;\n', simulation: { stop_time: '1' } }));
    await tester.runCommand(main, 'await simulate(' + JSON.stringify(filename) + ');', 'gui-deferred-project-opened');

    const opened = { ...startup, simulateModules: ['compiler.js', 'project.js'], projectReady: true, sameProject: true };
    await withWindow('simulate', async editor => {
      await editor.waitFor(() => win_simulate.model?.name === 'DeferredProject' && !win_simulate.busy,
        'the Simulate renderer opens the real project');
      assert.deepEqual(await nativeStartupState(), opened);
      await editor.click('#simulate-simulation-settings');
      await editor.fill('#simulate-stop-time', '12');
      await editor.click('#simulate-simulation-done');
      await editor.click('#simulate-save');
      await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the project save commits the new setting');
      assert.equal(String(JSON.parse(fs.readFileSync(filename, 'utf8')).simulation.stop_time), '12');
      assert.deepEqual(await nativeStartupState(), opened);
    });

    await closeApplication();
    assert.deepEqual(await assert.waitFor(exited, 'the isolated app exits after saving the project', 15000),
      { code: 0, signal: null });
  });
}, { tags: ['gui', 'electron', 'integration', 'native-simulate-startup'], gui_overrides: ['native-app-shutdown'], timeout_ms: 45000 });

tests.add('Desktop Simulate releases workspace requests after a send failure or renderer retirement', async function(assert, fixtures) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  await fixtures['native-app-shutdown'](async ({ main, withWindow, simulateWorkspace, closeApplication, exited }) => {
    const state = () => simulateWorkspace('state');
    const open = async action => {
      await main.click('#simulate-menu');
      await withWindow('simulate', async editor => {
        await editor.waitFor(() => !!globalThis.win_simulate?.compiler, 'the visible Simulate window is ready');
        await action(editor);
      });
    };
    await open(async editor => {
      const unavailable = await editor.evaluate(() => language.currentString(778));
      const baseline = await state();
      try {
        await simulateWorkspace('arm', 'fail');
        await assert.rejects(() => editor.evaluate(() => win_simulate.platform.host.invoke('JSLAB_SIMULATE_RESOLVE', 'guiSimulateBinding')),
          /GUI Simulate workspace send failed/);
        assert.deepEqual((await state()).listeners, baseline.listeners);
        await simulateWorkspace('restore');
        await simulateWorkspace('arm', 'hold');
        await editor.evaluate(() => {
          globalThis.guiPendingSimulateBinding = win_simulate.platform.host.invoke('JSLAB_SIMULATE_RESOLVE', {
            expression: 'guiSimulateBinding', request_id: 'gui-binding-owner'
          });
        });
        const waiting = await assert.waitFor(async () => (await state()).requests[0], 'the request waits on its real workspace transport');
        assert.equal(waiting.expression, 'guiSimulateBinding');
        assert.equal(waiting.requestId, 'gui-binding-owner');
        assert.deepEqual((await state()).listeners, baseline.listeners.map(owner => owner.map(count => count + 1)));
        await tester.submitCommand(main, 'resetSandbox();');
        assert.deepEqual(await editor.evaluate(() => globalThis.guiPendingSimulateBinding), { success: false, error: unavailable });
        await assert.waitFor(async () => {
          const status = await state();
          return status.owner && status.owner !== baseline.owner && !status.resetting;
        }, 'the replacement workspace starts after the native binding settles');
        assert.deepEqual((await state()).listeners[1], baseline.listeners[1]);
      } finally {
        await simulateWorkspace('restore');
      }

      const beforeClose = await state();
      await simulateWorkspace('arm', 'hold');
      try {
        await editor.evaluate(() => {
          void win_simulate.platform.host.invoke('JSLAB_SIMULATE_ANIMATION', { model_name: 'GUI pending animation' }).catch(() => {});
        });
        const request = await assert.waitFor(async () => (await state()).requests[0], 'the animation request waits in the real host');
        assert.equal(request.command, 'simulate-animation');
        await simulateWorkspace('retire-simulate');
        await assert.waitFor(() => editor.socket.readyState === WebSocket.CLOSED, 'the requesting Simulate renderer closes');
        const retired = await state();
        assert.deepEqual(retired.cancellations, [request.id]);
        assert.deepEqual(retired.listeners[0], beforeClose.listeners[0]);
      } finally {
        await simulateWorkspace('restore');
      }
    });

    await tester.runCommand(main, 'var guiSimulateBinding = 231;', 'gui-simulate-workspace-ready-after-reset');
    await open(async editor => {
      const result = await editor.evaluate(() => win_simulate.platform.host.invoke('JSLAB_SIMULATE_RESOLVE', 'guiSimulateBinding'));
      assert.equal(result.success, true);
      assert.equal(result.js_value, 231);
    });
    await closeApplication();
    assert.deepEqual(await assert.waitFor(exited, 'the isolated app exits normally', 15000), { code: 0, signal: null });
  });
}, { tags: ['gui', 'electron', 'integration', 'native-simulate-workspace-retirement'], gui_overrides: ['native-app-shutdown'],
  timeout_ms: 60000, expected_runtime_errors: [
    /^Error occurred in handler for 'JSLAB_SIMULATE_RESOLVE': Error: GUI Simulate workspace send failed$/
  ] });

tests.add('desktop Simulate runs the shipped 6-DOF model through real windows and publishes workspace signals', async function(assert) {
  var filename = path.join(app_path, 'examples/resources/simulate-6dof.jslmo');
  await withSimulateEditor(assert, async editor => {
    await editor.waitFor(() => typeof win_simulate != 'undefined' &&
      win_simulate.model && !win_simulate.busy, 'desktop model loaded', 30000);
    await gui_desktop.main.waitFor(() => !win_main.evaluating, 'model opening command completed');
    assert.equal(await editor.evaluate(() => !!win_simulate.compiler.worker), false);
    await editor.click('#simulate-simulate');
    await editor.waitFor(() => !win_simulate.busy && !!win_simulate.result,
      'desktop 6-DOF solver result', 180000);
    var state = await gui_desktop.sandbox.evaluate(() => {
      var result = jsl.context.simulation;
      var names = ['time',
        ...[1, 2, 3, 4, 5, 6].flatMap(index => ['phi', 'w', 'a'].map(field => 'drive' + index + '.' + field)),
        ...[1, 2, 3, 4, 5, 6].map(index => 'leg' + index + '.revolute.tau'),
        ...['v_0', 'a_0', 'z_a', 'w_a'].flatMap(field => [1, 2, 3].map(index => 'M.' + field + '[' + index + ']'))];
      return { samples: result && result.time.length,
        series: Object.fromEntries(names.map(name => [name, Array.from(result && result.variables[name] || [])])) };
    });
    assert.equal(state.samples, 1007);
    for(const [name, values] of Object.entries(state.series)) {
      assert.equal(values.length, 1007, name);
      assert.ok(values.every(Number.isFinite), name);
    }
    var view = await editor.evaluate(() => ({
      variables: win_simulate.result.columns.length,
      messages: win_simulate.output.textContent,
      treeComponents: document.querySelectorAll('.simulate-tree-item[data-component]').length,
      diagramComponents: document.querySelectorAll('.simulate-component[data-component]').length,
      statusLabels: document.querySelectorAll('.simulate-tree-status').length,
      consoleOpen: !document.getElementById('simulate-console').classList.contains('collapsed')
    }));
    assert.ok(view.variables >= 4640);
    assert.equal(view.treeComponents, 50);
    assert.equal(view.diagramComponents, 50);
    assert.equal(view.statusLabels, 0);
    assert.equal(view.consoleOpen, true);
    var screenshot = await editor.evaluate(() =>
      require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_CAPTURE'));
    fs.writeFileSync(path.join(gui_desktop_profile, 'simulate-desktop-6dof.png'), Buffer.from(screenshot, 'base64'));
    var reference = process.argv.find(value => value.startsWith('--reference='));
    if(reference) {
      const { PRDC_JSLAB_SIMULATE_NATIVE_REFERENCE } = require('../../simulate/tests/simulate-native-reference');
      var project = JSON.parse(fs.readFileSync(filename, 'utf8'));
      var comparison = PRDC_JSLAB_SIMULATE_NATIVE_REFERENCE.compare(
        path.resolve(reference.slice(12)), project.source, state.series, project.simulation);
      assert.ok(comparison.success, JSON.stringify(comparison));
      fs.writeFileSync(path.join(app_path, 'temp/simulate-desktop-native-parity.json'), JSON.stringify(comparison, null, 2));
    }
  }, main => PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'await simulate(' + JSON.stringify(filename) + ');'));
}, { tags: ['gui', 'electron', 'integration', 'simulate'], timeout_ms: 240000 });

tests.add('desktop Simulate translates dialogs and centers toolbar icons in every interface language', async function(assert) {
  await withSimulateEditor(assert, async editor => {
    try {
      for(const width of [900, 1600]) {
        await editor.resizeViewport(width, 900);
        var findings = await editor.evaluate(() => {
          var findings = [];
          var previous = language.lang;
          for(const lang of language.langs) {
            language.set(lang);
            for(const element of document.querySelectorAll('str[sid], [title-str]')) {
              if(!element.textContent.trim() && element.matches('str[sid]') ||
                  element.hasAttribute('title-str') && !element.title.trim()) {
                findings.push(lang + ': empty ' + (element.id || element.getAttribute('sid')));
              }
            }
            for(const item of document.querySelectorAll('#simulate-menu li')) {
              var icon = item.querySelector('img').getBoundingClientRect();
              var label = item.querySelector('str');
              var bounds = item.getBoundingClientRect();
              var content_right = getComputedStyle(label).display == 'none' ? icon.right : label.getBoundingClientRect().right;
              if(Math.abs((icon.left - bounds.left) - (bounds.right - content_right)) > 1) {
                findings.push(lang + ': unequal toolbar padding ' + item.id);
              }
            }
          }
          language.set(previous);
          return findings;
        });
        assert.deepEqual(findings, [], 'viewport ' + width);
        var capture = await editor.evaluate(() =>
          require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_CAPTURE'));
        fs.writeFileSync(path.join(gui_desktop_profile, 'simulate-toolbar-' + width + '.png'), Buffer.from(capture, 'base64'));
      }
    } finally {
      await editor.restoreViewport();
    }
  });
}, { tags: ['gui', 'electron', 'integration', 'simulate'], timeout_ms: 30000 });

tests.add('desktop 6-DOF example changes mass, plots results and safely closes looped animation', async function(assert, fixtures) {
  var filename = path.join(app_path, 'examples/simulateMP6DOF.jsl');
  const animation = fixtures['simulate-animation-request'];
  await withSimulateEditor(assert, async () => {
    await gui_desktop.sandbox.waitFor(() => jsl.context.torque_200 &&
      Object.values(jsl.inter.figures.open_figures).some(figure =>
        figure.dom && figure.dom.querySelector('input[type="range"]')),
    'complete 6-DOF example and animation', 180000);
    await gui_desktop.main.waitFor(() => !win_main.evaluating, 'example command completion');
    var result = await gui_desktop.sandbox.evaluate(() => {
      var context = jsl.context;
      var figures = Object.values(jsl.inter.figures.open_figures);
      var figure = figures.find(item => item.dom && item.dom.querySelector('input[type="range"]'));
      return { samples: [context.time_150.length, context.time_200.length],
        torqueDifference: Math.max(...context.torque_200.map((value, index) => Math.abs(value - context.torque_150[index]))),
        angleDifference: Math.max(...context.angle_200.map((value, index) => Math.abs(value - context.angle_150[index]))),
        figures: figures.length, playing: figure.dom.querySelector('input[type="range"]').previousElementSibling.textContent,
        index: Number(figure.dom.querySelector('input[type="range"]').value),
        title: figure.context.document.title };
    });
    assert.deepEqual(result.samples, [1007, 1007]);
    assert.ok(result.torqueDifference > 1);
    assert.ok(result.angleDifference < 1e-8);
    assert.equal(result.figures, 3);
    assert.equal(result.playing, '\u275a\u275a');
    assert.ok(result.title.includes('simulate-6dof.jslmo'));
    await gui_desktop.sandbox.waitFor(initial_index => {
      const figure = Object.values(jsl.inter.figures.open_figures).find(item => item._animation_controls);
      return !!figure && figure._animation_controls.index !== initial_index;
    }, 'looped animation advances from its initial sample', 3000, result.index);
    var [before, after] = await gui_desktop.sandbox.evaluate(PRDC_JSLAB_DESKTOP_SIMULATE_TEST_HELPER.playbackSamples, 1000);
    var elapsed = (after.wall - before.wall) / 1000;
    var simulated = (after.time - before.time + before.duration) % before.duration;
    var difference = Math.abs(simulated - elapsed % before.duration);
    assert.ok(Math.min(difference, before.duration - difference) < .15,
      'Playback advanced ' + simulated + ' simulation seconds in ' + elapsed + ' wall seconds.');
    for(const rate of [2, .5]) {
      var selection = await gui_desktop.sandbox.evaluate(rate => {
        var figure = Object.values(jsl.inter.figures.open_figures).find(item =>
          item.dom && item.dom.querySelector('.ui-animation-speed'));
        var slider = figure.dom.querySelector('input[type="range"]');
        var speed = figure.dom.querySelector('.ui-animation-speed');
        var before = Number(slider.value);
        speed.value = String(rate);
        speed.dispatchEvent(new figure.dom.defaultView.Event('change'));
        return { before: before, after: Number(slider.value), title: speed.title };
      }, rate);
      assert.equal(selection.before, selection.after, 'Changing speed must preserve the current frame.');
      assert.ok(selection.title.trim());
      [before, after] = await gui_desktop.sandbox.evaluate(PRDC_JSLAB_DESKTOP_SIMULATE_TEST_HELPER.playbackSamples,
        rate === 2 ? 500 : 750);
      elapsed = (after.wall - before.wall) / 1000;
      simulated = (after.time - before.time + before.duration) % before.duration;
      difference = Math.abs(simulated - elapsed * rate % before.duration);
      assert.ok(Math.min(difference, before.duration - difference) < .15,
        rate + 'x playback advanced ' + simulated + ' simulation seconds in ' + elapsed + ' wall seconds.');
    }
    var paused = await gui_desktop.sandbox.evaluate(() => {
      var figure = Object.values(jsl.inter.figures.open_figures).find(item =>
        item.dom && item.dom.querySelector('.ui-animation-speed'));
      var slider = figure.dom.querySelector('input[type="range"]');
      slider.previousElementSibling.click();
      var speed = figure.dom.querySelector('.ui-animation-speed');
      speed.value = '4';
      speed.dispatchEvent(new figure.dom.defaultView.Event('change'));
      return Number(slider.value);
    });
    await new Promise(resolve => setTimeout(resolve, 160));
    assert.equal(await gui_desktop.sandbox.evaluate(PRDC_JSLAB_DESKTOP_SIMULATE_TEST_HELPER.animationIndex), paused,
      'Changing speed while paused must not start playback.');
    await gui_desktop.sandbox.evaluate(() => {
      var figure = Object.values(jsl.inter.figures.open_figures).find(item =>
        item.dom && item.dom.querySelector('.ui-animation-speed'));
      figure.dom.querySelector('input[type="range"]').previousElementSibling.click();
    });
    if(process_arguments.includes('--test-profile-simulate')) {
      var profile = await gui_desktop.sandbox.evaluate(PRDC_JSLAB_DESKTOP_SIMULATE_TEST_HELPER.profileAnimation);
      fs.writeFileSync(path.join(app_path, 'temp/simulate-frame-profile.json'), JSON.stringify(profile, null, 2));
      console.log('Simulate frame profile: ' + JSON.stringify(profile));
      assert.equal(profile.gpu_draw.count, 30, 'The profile must include completed GPU frames.');
      assert.ok(profile.mesh_draw.count > 0, 'The profile must draw the actual scene meshes.');
      assert.equal(profile.rigid, true, 'The shipped 6-DOF model must use retained rigid meshes.');
      if(profile.rigid) {
        assert.equal(profile.mesh_update.count, 0, 'Rigid playback must not rebuild mesh buffers.');
        assert.equal(profile.conversion.count, 0, 'Rigid playback must not recalculate Plotly traces.');
      }
      await gui_desktop.sandbox.evaluate(() => {
        var figure = Object.values(jsl.inter.figures.open_figures).find(item =>
          item.dom && item.dom.querySelector('.ui-animation-speed'));
        figure.dom.querySelector('input[type="range"]').previousElementSibling.click();
      });
    }
    await gui_desktop.main.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'c', code: 'KeyC',
      windowsVirtualKeyCode: 67, modifiers: 2 });
    await gui_desktop.main.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'c', code: 'KeyC',
      windowsVirtualKeyCode: 67, modifiers: 2 });
    await gui_desktop.sandbox.waitFor(() => Object.values(jsl.inter.figures.open_figures).some(figure => {
      var slider = figure.dom && figure.dom.querySelector('input[type="range"]');
      return slider && slider.previousElementSibling.textContent == '\u25b6';
    }), 'Ctrl+C stops animation');
    var stopped = await gui_desktop.sandbox.evaluate(PRDC_JSLAB_DESKTOP_SIMULATE_TEST_HELPER.animationIndex);
    await new Promise(resolve => setTimeout(resolve, 160));
    assert.equal(await gui_desktop.sandbox.evaluate(PRDC_JSLAB_DESKTOP_SIMULATE_TEST_HELPER.animationIndex), stopped);
    const previousWidth = await gui_desktop.sandbox.evaluate(async () => {
      const figure = Object.values(jsl.inter.figures.open_figures).find(item => item._animation_controls);
      const container = figure.context.plot.plot_cont;
      const previousWidth = container._fullLayout.width;
      const [width, height] = await figure.win.getSize();
      await figure.win.setSize(width + 80, height);
      return previousWidth;
    });
    await gui_desktop.sandbox.waitFor(previousWidth => {
      const figure = Object.values(jsl.inter.figures.open_figures).find(item => item._animation_controls);
      const container = figure?.context.plot.plot_cont;
      const width = container?._fullLayout.width;
      return width > previousWidth && Math.abs(width - container.clientWidth) <= 1;
    }, 'native animation figure redraws after its window is resized', 10000, previousWidth);
    const closed = await gui_desktop.sandbox.evaluate(async () => {
      const figures = jsl.inter.figures;
      const figure = Object.values(figures.open_figures).find(item => item._animation_controls);
      const controls = figure._animation_controls;
      const view = figure.dom.defaultView;
      controls.play();
      const playing = controls.playing;
      view.dispatchEvent(new view.Event('resize'));
      await figure.close();
      const index = controls.index;
      await new Promise(resolve => setTimeout(resolve, 160));
      return { playing, stopped: !controls.playing, removed: figures.getFigure(figure.fid) === false,
        noLateFrames: index === controls.index, closedAgain: await figure.close() };
    });
    assert.deepEqual(closed, { playing: true, stopped: true, removed: true,
      noLateFrames: true, closedAgain: false });
  }, async main => {
    try {
      await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'await run(' + JSON.stringify(filename) + ', undefined, false, true);');
      await animation.wait();
      assert.equal(await gui_desktop.main.evaluate(() => win_main.evaluating), true,
        'The workspace command must wait while the animation opens.');
    } finally {
      await animation.release();
    }
  });
}, { tags: ['gui', 'electron', 'integration', 'simulate'],
  gui_overrides: ['simulate-animation-request'], timeout_ms: 240000 });

tests.add('Simulate reuses the real scene loader after workspace clear during module and asset loading', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const marker = 'before-native-scene-loader-reset';
  await command.runCommand(main, '', marker);
  const revision = await main.evaluate(() => win_main.debugger.state.revision);
  await command.submitCommand(main, 'resetSandbox();');
  await main.waitFor(marker => !win_main.evaluating &&
    !document.getElementById('command-window-messages').textContent.includes(marker),
  'the fresh workspace is ready to load the scene', 20000, marker);
  await main.waitFor(revision => win_main.debugger.state.revision > revision,
    'existing debugger views receive a newer revision after sandbox reset', 10000, revision);

  await command.runWorkspaceTest({
    name: 'Clear the workspace while the real module and manifest are loading',
    timeout_ms: 25000,
    workspace_fixture: fixtures['workspace-observation'],
    fun: async function(assert, observe) {
      const { env, execution } = jsl.inter;
      const manifest = new WeakSet();
      const stages = [];
      let insert, send, inserts = 0, requests = 0;
      let holding = true;
      observe(document.head, 'appendChild', (append, node) => {
        if(!holding || node.id !== 'jslab-simulate-scene-loader') return append();
        inserts++;
        insert = append;
        return node;
      });
      observe(XMLHttpRequest.prototype, 'open', function(open, method, url) {
        if(String(url).endsWith('/openmodelica-jslab/manifest.json')) manifest.add(this);
        return open();
      });
      observe(XMLHttpRequest.prototype, 'send', function(request) {
        if(!holding || !manifest.has(this)) return request();
        requests++;
        send = request;
      });
      const start = () => {
        const pending = env._createSimulateScene('<visualization/>', [0, 1], {}, {}, execution.signal());
        stages.push(pending);
        return pending;
      };
      try {
        assert.equal(env._scene_module, undefined);
        const retiredModule = assert.rejects(start(), error => error.name === 'AbortError');
        void retiredModule.catch(() => {});
        const loader = env._scene_module;
        assert.ok(insert && loader);
        jsl.clear();
        const retiredAssets = assert.rejects(start(), error => error.name === 'AbortError');
        void retiredAssets.catch(() => {});
        assert.equal(env._scene_module, loader);
        const append = insert;
        insert = undefined;
        append();
        await assert.waitFor(() => send, 'the native scene makes its real manifest request');
        await retiredModule;

        jsl.clear();
        const active = loader.then(({ PRDC_OMJSL_SCENE }) => PRDC_OMJSL_SCENE.initialize());
        void active.catch(() => {});
        assert.equal(env._scene_module, loader);
        const request = send;
        send = undefined;
        request();
        await retiredAssets;
        const { JslabScene } = await active;
        assert.deepEqual(Array.from(JslabScene.references('<visualization/>')), []);
        assert.equal(inserts, 1);
        assert.equal(requests, 1);
      } finally {
        holding = false;
        insert?.();
        send?.();
        const settled = await jsl._Promise.allSettled(stages);
        for(const result of settled) if(result.status === 'fulfilled') result.value.dispose();
      }
    }
  }, assert);
}, { tags: ['gui', 'electron', 'integration', 'simulate'],
  gui_overrides: ['workspace-observation'], timeout_ms: 50000 });

exports.MODULE_TESTS = tests;
