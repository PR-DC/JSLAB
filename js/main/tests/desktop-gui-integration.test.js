/**
 * @file Shared GUI and Electron integration scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for desktop gui integration test fixtures.
 */
class PRDC_JSLAB_MAIN_TESTS_DESKTOP_GUI_INTEGRATION_TEST_HELPER {

  /**
   * Opens debugger pane.
   * @returns {Promise<*>}
   */
  static async openDebuggerPane() {
    await gui_desktop.editor.evaluate(() => {
      if(!win_editor.debugger_pane.visible) {
        document.getElementById('editor-debugger-open').click();
      }
    });
    await gui_desktop.editor.waitFor(() => !!globalThis.win_editor?.debugger_pane?.visible, 'Editor debugger pane');
    return gui_desktop.editor;
  }
}

const fs = require('fs');
const path = require('path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
exports.MODULE_TESTS = tests;

/** Checks that MCP, the visible debugger and workspace breakpoint commands share state. */
async function checkSharedWorkspaceBreakpoint(assert, bridge) {
  const { main } = gui_test_app;
  const source = [
    '(() => {',
    '  let sum = 0;',
    '  for(let index = 0; index < 5; index++) {',
    '    sum += index;',
    '  }',
    '  return sum;',
    '})();'
  ].join('\n');
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-mcp breakpoint', source, async (editor, filename, editorSelector) => {
    const line = 4;
    const relative = path.basename(filename);
    const marker = editorSelector + ' .jslab-breakpoint-marker';
    const breakpointId = filename + ':' + line;
    let execution;
    try {
      const changedDirectory = await bridge.call('evaluate_code', { code: 'void 0', cwd: path.dirname(filename) });
      assert.ok(changedDirectory.result?.success, changedDirectory.result?.error);
      const point = await bridge.call('set_breakpoint', { path: relative, line, condition: 'index === 3' });
      assert.equal(point.id, breakpointId);
      await editor.waitVisible(marker);

      execution = await bridge.call('run_file', { path: filename, wait_ms: 0 });
      assert.equal(execution.status, 'running');
      await main.waitFor((filename, line) => win_main.debug_paused &&
        win_main.debugger.state.frames?.some(frame => frame.path === filename && frame.line === line),
      'the Command Window debugger shows the original location on the first run', 10000, filename, line);
      await editor.waitVisible(editorSelector + ' .jslab-debug-line');
      const paused = await bridge.call('get_debug_state');
      assert.equal(paused.frames[0].path, filename);
      assert.equal(paused.frames[0].line, line);
      const index = await bridge.call('evaluate_debug_expression', { expression: 'index' });
      assert.equal(index.value.value, 3);

      await bridge.call('set_breakpoint', { path: filename, line, enabled: false });
      await editor.waitVisible(marker + '.disabled');
      await bridge.call('resume_execution');
      const result = await bridge.call('get_execution', { execution_id: execution.execution_id });
      assert.ok(result.result?.success, result.result?.error);
      assert.equal(result.result.value.preview, '10');
      execution = await bridge.call('run_file', { path: filename });
      assert.ok(execution.result?.success, execution.result?.error);
      assert.equal(execution.result.value.preview, '10');

      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'the real Command Window can change the breakpoint seen by MCP',
        fun: async function(assert, filename, line) {
          await dbstop(filename, line, 'index === 4', false);
          const points = (await dbstatus()).breakpoints.filter(point => point.path === filename);
          assert.equal(points.length, 1);
          assert.equal(points[0].enabled, false);
        }
      }, assert, filename, line);
      const state = await bridge.call('get_debug_state');
      assert.equal(state.breakpoints.find(point => point.id === breakpointId)?.condition, 'index === 4');
      await bridge.call('remove_breakpoint', { id: relative + ':' + line });
      await editor.waitVisible(marker, false);
      assert.equal((await bridge.call('get_debug_state')).breakpoints.some(point => point.id === breakpointId), false);
    } finally {
      const { execution_id } = await bridge.call('get_session_status');
      if(execution_id && execution_id === execution?.execution_id &&
          await main.evaluate(() => win_main.evaluating || win_main.debug_paused)) {
        await bridge.call('interrupt_execution');
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the breakpoint test finishes cleanup');
      }
      const state = await bridge.call('get_debug_state');
      if(state.breakpoints.some(point => point.id === breakpointId)) {
        await bridge.call('remove_breakpoint', { id: breakpointId });
      }
    }
  });
}

/** Runs automation operations against the workspace shared from the visible Settings dialog. */
async function checkSharedWorkspaceAutomation(assert, bridge, sandbox) {
  const { main } = gui_test_app;
  const script = gui_test_app.scriptPath('gui-mcp-automation.jsl');
  const original = await sandbox.evaluate(() => ({ cwd: jsl.current_path, capture: typeof jsl.inter.env._automation_output }));
  const call = async (method, args) => {
    const response = await bridge.call(method, args);
    assert.ok(response.result, 'MCP finished ' + method);
    return response.result;
  };
  const evaluate = code => call('evaluate_code', { code });
  try {
    const draft = await main.evaluate(() => win_main.command_window.code_input.getValue());
    const command = 'globalThis.gui_mcp_overlapping_command = true;';
    const active = await bridge.call('evaluate_code', { wait_ms: 0, code:
      'while(!existFile(' + JSON.stringify(script) + ')) await new Promise(resolve => setTimeout(resolve, 20));\n41 + 1;' });
    assert.equal(active.status, 'running');
    try {
      await main.waitFor(() => win_main.evaluating, 'the Command Window shows that MCP is evaluating');
      await assert.rejects(bridge.call('list_workspace'), error => /busy|debugger is running/i.test(error.message));
      await main.evaluate(async id => {
        const { host } = win_main.platform;
        host.send('JSLAB_AUTOMATION_RESULT', { id, result: { success: true, value: { preview: 'wrong renderer' } } });
        await host.invoke('JSLAB_DEBUGGER', 'get_debug_state');
      }, active.execution_id);
      assert.equal((await bridge.call('get_session_status')).execution_id, active.execution_id,
        'a reply from the Main Window cannot complete the active sandbox job');
      await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async lines => {
        await main.click('#command-window-input-container .CodeMirror');
        await main.evaluate(command => win_main.command_window.code_input.setValue(command), command);
        await main.press('Enter', 2);
        await assert.waitFor(() => lines.some(line => line.includes('@evalCommand:')), 'a concurrent console command reports the busy state');
      });
      assert.equal(await main.evaluate(() => win_main.command_window.code_input.getValue()), command);
      assert.equal((await bridge.call('get_session_status')).execution_id, active.execution_id);
      assert.equal(await sandbox.evaluate(() => Object.hasOwn(jsl.context, 'gui_mcp_overlapping_command')), false);
    } finally {
      fs.writeFileSync(script, '');
      await main.evaluate(draft => win_main.command_window.code_input.setValue(draft), draft);
      await main.waitFor(() => !win_main.evaluating, 'the original MCP calculation finishes after releasing its real file wait', 15000);
    }
    const completed = await call('get_execution', { execution_id: active.execution_id });
    assert.ok(completed.success, completed.error);
    assert.equal(completed.value.preview, '42');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, '', 'gui-mcp-console-ready-after-completion');

    await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async lines => {
      const result = await evaluate([
        'globalThis.gui_mcp_preview = [NaN, Infinity, 3n];',
        'gui_mcp_preview.push(gui_mcp_preview);',
        'globalThis.gui_mcp_reads = 0;',
        'Object.defineProperty(globalThis, "gui_mcp_accessor", { configurable: true, enumerable: true,',
        'get() { gui_mcp_reads++; return 10; } });',
        'disp("GUI MCP captured output");',
        'mcp_sharing_fixture + 1;'
      ].join('\n'));
      assert.ok(result.success, result.error);
      assert.equal(result.value.preview, '42');
      assert.ok(result.output.some(entry => entry.type === 'disp' && entry.text === 'GUI MCP captured output'));
      await assert.waitFor(() => lines.some(line => line.includes('GUI MCP captured output')), 'MCP output appears in the Command Window');
    });
    const preview = await call('read_variable', { name: 'gui_mcp_preview' });
    assert.ok(preview.success, preview.error);
    assert.ok(['NaN', 'Infinity', '3n', 'Circular'].every(token => preview.value.preview.includes(token)));
    const accessor = await call('read_variable', { name: 'gui_mcp_accessor' });
    assert.equal(accessor.success, false);
    assert.ok(accessor.error.includes('Accessor'));
    assert.equal(await sandbox.evaluate(() => jsl.context.gui_mcp_reads), 0);

    const count = await evaluate('for(let i = 0; i < 202; i++) disp("mcp entry " + i);');
    assert.ok(count.success, count.error);
    assert.equal(count.output_truncated, true);
    assert.equal(count.output.length, 200);
    const size = await evaluate('for(let i = 0; i < 5; i++) disp("m".repeat(13000));');
    assert.ok(size.success, size.error);
    assert.equal(size.output_truncated, true);
    assert.equal(size.output.reduce((total, entry) => total + entry.text.length, 0), 64000);

    fs.writeFileSync(script, 'function broken( {');
    const invalid = await call('check_code', { path: script });
    assert.ok(invalid.success, invalid.error);
    assert.ok(invalid.value.diagnostics.some(item => item.fatal));
    fs.writeFileSync(script, 'globalThis.gui_mcp_ran = true;\n6;');
    const valid = await call('check_code', { path: script });
    assert.ok(valid.success, valid.error);
    assert.equal(valid.value.diagnostics.some(item => item.severity === 2), false);
    assert.equal(await sandbox.evaluate(() => Object.hasOwn(jsl.context, 'gui_mcp_ran')), false);
    const ran = await call('run_test_file', { path: script, cwd: path.dirname(script) });
    assert.ok(ran.success, ran.error);
    assert.equal(path.resolve(ran.value.cwd), path.dirname(script));
    assert.equal(ran.value.preview, '6');
    assert.equal(await sandbox.evaluate(() => jsl.context.gui_mcp_ran), true);
    const relative = await call('run_file', { path: path.basename(script) });
    assert.equal(relative.success, false);
    assert.ok(relative.error.includes('absolute file path'));
    assert.equal((await bridge.call('get_session_status')).debugger_state, 'idle');
    await checkSharedWorkspaceBreakpoint(assert, bridge);

    fs.writeFileSync(script, '\nthrow Error("GUI MCP test file failure");');
    const failed = await call('run_test_file', { path: script });
    assert.equal(failed.success, false);
    assert.ok(failed.error_details?.location, failed.error);
    assert.equal(path.normalize(failed.error_details.location.path), script);
    assert.equal(failed.error_details.location.line, 2);
    const reported = await evaluate('jsl.inter.env.error("GUI MCP reported failure", false);');
    assert.equal(reported.success, false);
    assert.ok(reported.error.includes('GUI MCP reported failure'));
    assert.equal(await sandbox.evaluate(() => typeof jsl.inter.env._automation_output), original.capture);
    assert.equal((await evaluate('1 + 2 + 3')).value.preview, '6');

    await assert.rejects(bridge.call('close_cli_session'), error => /Unknown automation operation/.test(error.message));
    const retained = [];
    for(let index = 0; index < 21; index++) {
      const job = await bridge.call('get_runtime_info');
      assert.ok(job.result?.success, job.result?.error);
      retained.push(job.execution_id);
      if(index === 19) assert.ok((await call('get_execution', { execution_id: retained[0] })).success);
    }
    await assert.rejects(bridge.call('get_execution', { execution_id: retained[0] }), error => /expired execution ID/.test(error.message));
    assert.ok((await call('get_execution', { execution_id: retained[1] })).success);
    assert.ok((await call('get_execution', { execution_id: retained.at(-1) })).success);
  } finally {
    fs.rmSync(script, { force: true });
    await sandbox.evaluate(cwd => {
      jsl.setPath(cwd);
      jsl.inter.env.cd(cwd);
      for(const name of ['gui_mcp_preview', 'gui_mcp_accessor', 'gui_mcp_reads', 'gui_mcp_ran', 'gui_mcp_overlapping_command']) {
        delete jsl.context[name];
      }
    }, original.cwd);
  }
}

if(globalThis.gui_test_app) {
  tests.add('GUI Command Window clears the active interval after a command fails', async function() {
    const { main } = gui_test_app;
    const waitCount = count => main.waitFor(count => !win_main.evaluating &&
      document.getElementById('sandbox-intervals-num').textContent === count,
    'sandbox interval count ' + count, 5000, count);
    await waitCount('0');
    try {
      await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'var gui_activity_interval = setInterval(() => {}, 10000);');
      await waitCount('1');
      await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'throw "activity cleanup probe";');
      await waitCount('0');
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main,
        'clearInterval(gui_activity_interval); delete globalThis.gui_activity_interval;', 'gui-activity-cleaned');
    }
  }, { tags: ['gui', 'integration'], timeout_ms: 20000,
    expected_command_errors: [/^ThrownValue: activity cleanup probe(?:\r?\n|$)/] });
}

if(!globalThis.gui_desktop || globalThis.process_arguments?.includes('--test-shared')) return;

tests.add('desktop startup keeps Electron diagnostics out of the Command Window', async function(assert) {
  const { main, editor } = gui_desktop;
  for(const renderer of [main, editor]) {
    assert.equal(await renderer.evaluate(() => {
      const args = require('electron').ipcRenderer.sendSync('sync-message', 'get-process-arguments');
      return args.some(arg => arg.startsWith('--gui-parent-pid=')) &&
        JSON.stringify(globalThis.process_arguments) === JSON.stringify(args);
    }), true, 'the real renderer receives the application arguments');
  }
  const output = await main.evaluate(() => document.getElementById('command-window-messages').textContent);
  assert.ok(output.includes('JSLAB'));
  const startup_diagnostics =
    /Electron Security Warning \(Insecure Content-Security-Policy\)|The vm module of Node\.js is deprecated in the renderer process|SourceMapConsumer\.initialize is a no-op/g;
  assert.deepEqual(output.match(startup_diagnostics) || [], []);
  const legacy = 'The vm module of Node.js is deprecated in the renderer process and will be removed.';
  const warnings = [
    'Script warning after startup',
    'Electron Security Warning (Insecure Content-Security-Policy) written by a user script',
    legacy
  ];
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'Require a real module and start a numerical worker',
    workspace_directory: { args: [warnings] },
    fun: async function(assert, directory, warnings) {
      const file = pathJoin(directory, 'renderer-warning-module.js');
      const parallel = jsl.inter.parallel;
      try {
        const argvPath = process.argv.find(argument => argument.startsWith('--app-path=')).slice('--app-path='.length);
        const packed = process.argv.find(argument => argument.startsWith('--packed='))?.slice('--packed='.length);
        const { resolve } = jsl._require('node:path');
        assert.equal(resolve(jsl.app_path), resolve(argvPath.replace(/[\\/]js[\\/]?$/, '')));
        assert.equal(jsl.packed, packed?.toLowerCase() === 'true');
        assert.equal(jsl.ready, true);
        assert.equal(typeof jsl.language.store.get, 'function');
        assert.equal(typeof jsl.language.currentString(87), 'string');
        const zeros = [...roots([1, -3, 2])].sort((a, b) => a - b);
        assert.approx(zeros[0], 1, 1e-12);
        assert.approx(zeros[1], 2, 1e-12);
        assert.equal(typeof jsl._require('vm').runInThisContext, 'function');
        for(const warning of warnings) console.warn(warning);
        assert.equal(writeFile(file, 'module.exports = 42;'), true);
        assert.equal(require(file), 42);
        assert.equal(await parallel.run({}, null, [], () => 42), 42);
      } finally {
        unrequire(file);
        parallel.terminate();
      }
    }
  }, assert);
  await main.waitFor(messages => {
    const entries = [...document.querySelectorAll('#command-window-messages .warn')];
    return messages.every(message => entries.some(entry => entry.textContent.includes(message)));
  }, 'script warnings, including text resembling an Electron diagnostic', 2000, warnings);
  const diagnostics = await main.evaluate(legacy => [...document.querySelectorAll('#command-window-messages .warn')]
    .map(entry => entry.textContent).filter(text => text.includes(legacy) || text.includes('SourceMapConsumer.initialize is a no-op')), legacy);
  assert.deepEqual(diagnostics.map(text => text.trim()), [legacy]);
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 20000 });

tests.add('desktop dialogs fit a short window and keep actions reachable', async function(assert) {
  const { main } = gui_desktop;
  const dialogs = ['settings', 'help', 'info', 'paths'];
  await main.resizeViewport(900, 360);
  try {
    for(const name of dialogs) {
      await main.evaluate(name => document.getElementById(name + '-menu').click(), name);
      await main.waitFor(name => {
        const dialog = document.getElementById(name + '-container');
        return dialog.offsetHeight > 0 && document.activeElement === dialog;
      }, name + ' dialog open', 3000, name);
      const layout = await main.evaluate(name => {
        const dialog = document.getElementById(name + '-container');
        const card = dialog.querySelector('.page-cont');
        const body = card.querySelector('.page-panel');
        const header = card.querySelector('.page-header').getBoundingClientRect();
        const close = card.querySelector('.page-close').getBoundingClientRect();
        body.scrollTop = body.scrollHeight;
        const bounds = card.getBoundingClientRect();
        const action = body.querySelector('.change-settings')?.getBoundingClientRect();
        const panel = body.getBoundingClientRect();
        return {
          inside: bounds.bottom <= dialog.getBoundingClientRect().bottom,
          headerVisible: header.top <= close.top && close.bottom <= header.bottom,
          scrolls: body.scrollHeight > body.clientHeight && body.scrollTop > 0,
          actionVisible: !action || (action.top >= panel.top && action.bottom <= panel.bottom)
        };
      }, name);
      assert.ok(layout.inside, name + ' dialog extends past its overlay');
      assert.ok(layout.headerVisible, name + ' dialog close control is clipped');
      assert.ok(layout.actionVisible, name + ' dialog action is clipped at the end of the scroll area');
      if(name === 'settings' || name === 'help') assert.ok(layout.scrolls, name + ' dialog body should scroll');
      await main.evaluate(name => document.getElementById(name + '-close').click(), name);
      await main.waitFor(name => document.getElementById(name + '-container').offsetHeight === 0,
        name + ' dialog closed', 3000, name);
    }
  } finally {
    await main.evaluate(names => {
      for(const name of names) {
        if(document.getElementById(name + '-container').offsetHeight) {
          document.getElementById(name + '-close').click();
        }
      }
    }, dialogs);
    await main.restoreViewport();
  }
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 30000 });

tests.add('desktop connects and disconnects MCP from Settings without restarting the workspace', async function(assert, fixtures) {
  const { PRDC_JSLAB_BRIDGE_CLIENT } = require('../../mcp/bridge-client');
  const bridge = new PRDC_JSLAB_BRIDGE_CLIENT({ pid: gui_desktop_pid });
  const { main, sandbox } = gui_desktop;
  assert.equal((await bridge.listSessions()).some(session => session.pid === gui_desktop_pid), false);
  await sandbox.evaluate(() => { jsl.context.mcp_sharing_fixture = 41; });
  try {
    await main.click('#settings-menu');
    await main.waitFor(() => !document.getElementById('mcp-sharing-toggle').disabled, 'MCP sharing is off');
    assert.equal(await main.evaluate(() => document.querySelector('#mcp-sharing-toggle str').getAttribute('sid')), '634');
    assert.equal(await main.evaluate(() => document.getElementById('mcp-sharing-error').hidden), true);
    await main.click('#mcp-sharing-toggle');
    await main.waitFor(() => !document.getElementById('mcp-sharing-error').hidden &&
      !document.getElementById('mcp-sharing-toggle').disabled, 'MCP failure permits a retry');
    assert.equal((await bridge.listSessions()).some(session => session.pid === gui_desktop_pid), false);
    fixtures['blocked-mcp-session-file'].release();
    await main.click('#mcp-sharing-toggle');
    await main.waitFor(() => document.querySelector('#mcp-sharing-toggle str').getAttribute('sid') === '635',
      'MCP sharing is on');
    assert.equal((await bridge.listSessions()).some(session => session.pid === gui_desktop_pid), true);
    assert.equal(await main.evaluate(() => document.getElementById('mcp-sharing-error').hidden), true);
    await main.click('#settings-close');
    await main.waitVisible('#settings-container', false);
    await checkSharedWorkspaceAutomation(assert, bridge, sandbox);
    await main.click('#settings-menu');
    await main.click('#mcp-sharing-toggle');
    await main.waitFor(() => document.querySelector('#mcp-sharing-toggle str').getAttribute('sid') === '634',
      'MCP sharing is off again');
    assert.equal((await bridge.listSessions()).some(session => session.pid === gui_desktop_pid), false);
    assert.equal(await sandbox.evaluate(() => jsl.context.mcp_sharing_fixture), 41);
    await main.click('#mcp-sharing-toggle');
    await main.waitFor(() => document.querySelector('#mcp-sharing-toggle str').getAttribute('sid') === '635',
      'MCP sharing is on again');
    assert.equal((await bridge.call('get_session_status')).ready, true);
  } finally {
    await main.evaluate(async () => {
      await win_main.settings._updateMcpSharing(false);
      document.getElementById('settings-close').click();
    });
    await sandbox.evaluate(() => { delete jsl.context.mcp_sharing_fixture; });
  }
}, { tags: ['gui', 'electron', 'integration'], gui_overrides: ['blocked-mcp-session-file'], timeout_ms: 45000,
  expected_command_errors: [/^Error: GUI MCP test file failure(?:\r?\n|$)/, /^Error: GUI MCP reported failure(?:\r?\n|$)/],
  expected_runtime_errors: [/^Error occurred in handler for 'JSLAB_MCP_SHARING': Error: .*rename/] });

tests.add('desktop window input refreshes workspace metadata before and after awaited work', async function(assert) {
  const { main, sandbox } = gui_desktop;
  const id = await sandbox.evaluate(() => jsl.inter.windows.openWindow('blank.html'));
  try {
    await sandbox.evaluate(async id => {
      const win = jsl.inter.windows.getWindow(id);
      await win.ready;
      const slider = win.context.document.createElement('input');
      slider.type = 'range';
      slider.id = 'workspace-slider';
      win.context.document.body.append(slider);
      jsl.inter.gui.onSliderInput(slider, async () => {
        jsl.context.desktop_slider_fixture = 'started';
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 1250));
        jsl.context.desktop_slider_fixture = true;
      });
    }, id);
    await sandbox.evaluate(id => {
      const view = jsl.inter.windows.getWindow(id).context;
      view.document.getElementById('workspace-slider').dispatchEvent(new view.Event('input'));
    }, id);
    await main.waitFor(() => document.querySelector('#workspace [variable="desktop_slider_fixture"]')
      ?.parentElement.textContent.includes('string'), 'workspace reflects the slider callback start', 4000);
    await main.waitFor(() => document.querySelector('#workspace [variable="desktop_slider_fixture"]')
      ?.parentElement.textContent.includes('boolean'), 'workspace reflects the slider callback completion', 4000);
  } finally {
    await sandbox.evaluate(id => {
      jsl.inter.windows.closeWindow(id);
      delete jsl.context.desktop_slider_fixture;
    }, id);
  }
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 15000 });

tests.add('desktop gamepad polling publishes workspace changes from a synchronous callback', async function(assert) {
  const { main, sandbox } = gui_desktop;
  await sandbox.evaluate(() => {
    jsl.context.gamepad_workspace_fixture = 0;
    jsl.context.gamepad_workspace_options = { navigator: jsl.inter.env.navigator };
    jsl.env.setWorkspace();
  });
  try {
    await main.waitFor(() => document.querySelector('#workspace [variable="gamepad_workspace_fixture"]')
      ?.parentElement.textContent.includes('number'), 'workspace shows the initial gamepad value');
    await sandbox.evaluate(() => {
      const pad = { id: 'workspace-gamepad', connected: true, axes: [0.25] };
      jsl.inter.env.navigator = { getGamepads: () => [pad] };
      const gamepad = jsl.inter.device.getGamepad(pad.id, 10);
      jsl.context.gamepad_workspace_options.gamepad = gamepad;
      gamepad.setOnData(({ axes: [axis] }) => { jsl.context.gamepad_workspace_fixture = String(axis); });
    });
    await main.waitFor(() => document.querySelector('#workspace [variable="gamepad_workspace_fixture"]')
      ?.parentElement.textContent.includes('string'), 'workspace shows the gamepad callback result', 2000);
    assert.equal(await sandbox.evaluate(() => jsl.context.gamepad_workspace_fixture), '0.25');
  } finally {
    await sandbox.evaluate(() => {
      const { navigator, gamepad } = jsl.context.gamepad_workspace_options;
      gamepad?.close();
      jsl.inter.env.navigator = navigator;
      delete jsl.context.gamepad_workspace_options;
      delete jsl.context.gamepad_workspace_fixture;
      jsl.env.setWorkspace();
    });
  }
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 12000 });

tests.add('desktop figure animation publishes workspace changes during playback', async function() {
  const { main, sandbox } = gui_desktop;
  const id = await sandbox.evaluate(() => jsl.inter.figures.figure());
  try {
    await sandbox.evaluate(async id => {
      await jsl.inter.gui.animationControls(id, {
        time: [0, .1],
        onFrame(index) {
          if(index === 1) jsl.context.desktop_animation_fixture = true;
        }
      });
    }, id);
    await require('node:timers/promises').setTimeout(1000);
    await sandbox.evaluate(id => { jsl.inter.figures.getFigure(id)._animation_controls.play(); }, id);
    await main.waitFor(() => document.querySelector('#workspace [variable="desktop_animation_fixture"]')
      ?.parentElement.textContent.includes('boolean'), 'workspace reflects the playback frame', 4000);
  } finally {
    await sandbox.evaluate(async id => {
      await jsl.inter.figures.closeFigure(id);
      delete jsl.context.desktop_animation_fixture;
    }, id);
  }
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 15000 });

tests.add('desktop Plotly batches marker updates after resetting a trace marker', async function(assert) {
  const result = await gui_desktop.sandbox.evaluate(async () => {
    const figures = jsl.inter.figures;
    const current = figures.plot([
      { x: [0, 1], y: [1, 2], mode: 'markers', marker: { size: 4, color: 'red' } },
      { x: [0, 1], y: [2, 3], mode: 'markers', marker: { size: 6, color: 'blue' } }
    ]);
    try {
      await current.ready;
      const { context } = figures.getFigure(current.fid);
      const viewer = context.plot;
      const restyle = context.Plotly.restyle;
      let draws = 0;
      context.Plotly.restyle = function(...args) { draws++; return Reflect.apply(restyle, this, args); };
      viewer.updateData({ marker: null }, 0);
      viewer.updateData([{ marker: { size: 11 } }, { marker: { size: 13 } }], [0, 1]);
      await viewer.flushUpdates();
      return { draws, sizes: Array.from(viewer.plot_cont.data, trace => trace.marker.size) };
    } finally {
      await figures.closeFigure(current.fid);
    }
  });
  assert.deepEqual(result, { draws: 2, sizes: [11, 13] });
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 20000 });

tests.add('desktop canvas and map sustain telemetry cadence before during and after DevTools tracing', async function(assert) {
  const { main, sandbox } = gui_desktop;
  await sandbox.evaluate(async () => {
    const canvas_view = await openCanvas();
    try {
      const map = await webmap('data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=');
      const marker = map.addMarker(44.8, 20.1);
      const drawing = canvas_view.canvas.getContext('2d');
      globalThis.gui_trace_fixture = { canvas_view, map, marker, drawing };
    } catch(error) {
      canvas_view.close();
      throw error;
    }
  });
  const sample = () => sandbox.evaluate(() => new jsl._Promise((resolve, reject) => {
    const { canvas_view, map, marker, drawing } = globalThis.gui_trace_fixture;
    const latency = [[], []];
    const sample_times = [];
    const sample_started = performance.now();
    const initial_pending = jsl.promises_number;
    let peak_pending = initial_pending;
    let samples = 0;
    const record = (view, started) => {
      latency[view].push(performance.now() - started);
      if(latency[0].length === 12 && latency[1].length === 12) {
        jsl._clearTimeout(deadline);
        resolve({ latency, sample_times, elapsed: performance.now() - sample_started,
          initial_pending, peak_pending, final_pending: jsl.promises_number });
      }
    };
    const interval = setInterval(() => {
      const sequence = ++samples;
      if(sequence === 12) clearInterval(interval);
      const started = performance.now();
      sample_times.push(started - sample_started);
      for(let index = 0; index < 32; index++) Promise.resolve().then(() => {});
      peak_pending = Math.max(peak_pending, jsl.promises_number);
      canvas_view.requestAnimationFrame(() => {
        drawing.fillRect(sequence, 0, 1, 1);
        record(0, started);
      });
      map.context.requestAnimationFrame(() => {
        marker.setPosition(44.8 + sequence / 100000, 20.1);
        record(1, started);
      });
    }, 100);
    const deadline = jsl._setTimeout(() => {
      clearInterval(interval);
      reject(Error('Drawing did not complete in both telemetry windows.'));
    }, 4000);
  }));
  try {
    await sample();
    const before = await sample();
    const trace_events = sandbox.eventCheckpoint();
    await sandbox.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReturnAsStream' });
    let during;
    try {
      during = await sample();
    } finally {
      await sandbox.send('Tracing.end');
      let complete;
      const deadline = Date.now() + 5000;
      while(!complete && Date.now() < deadline) {
        complete = sandbox.eventsSince(trace_events).find(event => event.method === 'Tracing.tracingComplete');
        if(!complete) await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.ok(complete?.params.stream, 'DevTools did not return a trace stream.');
      await sandbox.send('IO.close', { handle: complete.params.stream });
    }
    const after = await sample();
    await main.waitFor(count => document.getElementById('sandbox-promises-num').textContent === String(count),
      'settled workspace Promise count', 2000, after.initial_pending);
    for(const [stage, results] of Object.entries({ before, during, after })) {
      const performance_details = stage + ' tracing, sample and frame timing in ms ' + JSON.stringify(results);
      assert.ok(results.elapsed < 1850, performance_details);
      assert.ok(results.peak_pending > results.initial_pending, performance_details);
      assert.equal(results.final_pending, results.initial_pending, performance_details);
      for(const [view, times] of results.latency.entries()) {
        assert.ok(times.filter(delay => delay < 200).length >= 10,
          'View ' + view + ' ' + performance_details);
      }
    }
  } finally {
    await sandbox.evaluate(() => {
      const fixture = globalThis.gui_trace_fixture;
      delete globalThis.gui_trace_fixture;
      fixture.canvas_view.close();
      fixture.map.context.close();
    });
  }
}, { tags: ['gui', 'electron', 'integration', 'telemetry'], timeout_ms: 30000 });

tests.add('desktop sandbox reports its intentional runtime error and preserves the separate Terminal window', async function(assert) {
  const terminal = await gui_desktop.terminal.evaluate(() => win_terminal.pty_id);
  assert.ok(terminal !== null);
  await gui_desktop.main.evaluate(() => {
    win_main.command_window.code_input.setValue('throw Error("native sandbox error probe");');
    document.getElementById('command-window-input-submit-cont').click();
  });
  await gui_desktop.main.waitFor(() => !win_main.evaluating &&
    [...document.querySelectorAll('#command-window-messages .error')]
      .some(message => message.textContent.includes('native sandbox error probe')), 'sandbox error in Command Window');
  assert.equal(await gui_desktop.terminal.evaluate(() => win_terminal.pty_id), terminal);
}, { tags: ['gui', 'electron', 'integration'], expected_command_errors: [/^Error: native sandbox error probe\n/] });

tests.add('desktop settings persist to the isolated native electron-store', async function(assert) {
  await gui_desktop.main.evaluate(() => {
    document.getElementById('settings-menu').click();
    document.querySelector('#settings-container .N-history-max').value = '37';
    document.querySelector('#settings-container .change-settings').click();
  });
  var config = JSON.parse(fs.readFileSync(path.join(gui_desktop_profile, 'config.json'), 'utf8'));
  assert.equal(Number(config.N_history_max), 37);
}, { tags: ['gui', 'electron', 'integration'] });

tests.add('desktop Assistant window, encrypted token setting and terminal command integrate', async function(assert) {
  var ui = await gui_desktop.assistant.evaluate(() => ({
    title: document.title,
    heading: document.querySelector('#assistant-options-title lang.en').textContent.trim(),
    input: !!document.getElementById('assistant-input'),
    send: !!document.getElementById('assistant-send')
  }));
  assert.equal(ui.heading, 'Assistant');
  assert.equal(ui.input, true);
  assert.equal(ui.send, true);
  assert.equal(await gui_desktop.assistant.evaluate(() =>
    !document.getElementById('app-menu-container') && !!document.getElementById('assistant-options')), true);
  await gui_desktop.main.evaluate(() => {
    document.getElementById('settings-menu').click();
    document.querySelector('#settings-container .openai-api-key').value = 'sk-gui-secret';
    document.querySelector('#settings-container .change-settings').click();
  });
  await gui_desktop.main.waitFor(() =>
    document.querySelector('#settings-container .openai-api-key').value === '', 'Assistant token clearing');
  var config = JSON.parse(fs.readFileSync(path.join(gui_desktop_profile, 'config.json'), 'utf8'));
  assert.equal(typeof config['openai-api-key-encrypted'], 'string');
  assert.equal(config['openai-api-key-encrypted'].includes('sk-gui-secret'), false);
  var command = await gui_desktop.sandbox.evaluate(() => {
    assistant();
    return { no_ans: jsl.no_ans, ignore_output: jsl.ignore_output };
  });
  assert.equal(command.no_ans, true);
  assert.equal(command.ignore_output, true);
  await gui_desktop.main.evaluate(async () => {
    await ipcRenderer.invoke('JSLAB_ASSISTANT_SETTINGS_SET', { clear: true });
  });
  await gui_desktop.assistant.evaluate(() => {
    document.getElementById('assistant-input').value = 'Hello';
    document.getElementById('assistant-send').click();
  });
  await gui_desktop.assistant.waitFor(() =>
    document.querySelector('.assistant-message.error'), 'Assistant missing-key error');
  assert.equal(await gui_desktop.assistant.evaluate(() =>
    document.querySelector('.assistant-message.error').textContent.includes('OpenAI API key')), true);
  assert.equal(await gui_desktop.assistant.evaluate(() =>
    document.querySelector('.assistant-message.error').textContent.includes('<lang')), false);
  assert.equal(await gui_desktop.assistant.evaluate(() =>
    document.querySelector('.assistant-message.error').textContent.includes('Error invoking remote method')), false);
  await gui_desktop.assistant.click('#assistant-timestamp');
  assert.equal(await gui_desktop.assistant.evaluate(() =>
    !document.getElementById('assistant-messages').classList.contains('no-timestamp')), true);
  await gui_desktop.assistant.click('#assistant-autoscroll');
  assert.equal(await gui_desktop.assistant.evaluate(() =>
    !document.getElementById('assistant-autoscroll').classList.contains('active')), true);
  await gui_desktop.assistant.click('#assistant-to-bottom');
  await gui_desktop.assistant.evaluate(() => document.getElementById('assistant-clear').click());
  assert.equal(await gui_desktop.assistant.evaluate(() =>
    document.getElementById('assistant-messages').children.length), 0);
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 30000 });

tests.add('desktop Terminal opens from its command and runs a real CMD command', async function(assert) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  const { main } = gui_test_app;
  const title = 'Command Window Terminal test';
  await tester.withSystemTerminal(assert, title, async surface => {
    await tester.runCommand(main, 'gui_scenario_terminal.focus().writeln("echo JSLAB_%OS%_TERMINAL_OK");', 'terminal-command-submitted');
    await surface.waitFor(() => {
      const buffer = win_terminal.terminal.buffer.active;
      for(let index = 0; index < buffer.length; index++) {
        if(buffer.getLine(index)?.translateToString(true).trim() === 'JSLAB_Windows_NT_TERMINAL_OK') return true;
      }
      return false;
    }, 'CMD output appears in the Terminal');
    await tester.runWorkspaceTest({
      name: 'verify real Terminal output, rename, callbacks and exit status',
      fun: async function(assert) {
        const view = gui_scenario_terminal;
        assert.ok(view.read().includes('JSLAB_Windows_NT_TERMINAL_OK'));
        assert.ok(view.readNew().includes('JSLAB_Windows_NT_TERMINAL_OK'));
        assert.ok(view.status().open && view.status().running);
        view.writeln('echo TERMINAL_%OS%_WAIT_OK');
        assert.ok((await view.waitFor('TERMINAL_Windows_NT_WAIT_OK', 5000)).includes('TERMINAL_Windows_NT_WAIT_OK'));
        const controlled = terminal('Controlled Terminal', { args: ['/d', '/c', 'exit 7'] });
        try {
          assert.ok(Number.isInteger(controlled.id) && controlled.isOpen());
          assert.ok(jsl.no_ans && jsl.ignore_output);
          assert.equal((await controlled.waitForExit(5000)).exitCode, 7);
        } finally {
          controlled.close();
        }
        const before = jsl.cleanup_registry.length;
        controlled.onData(() => {}).onExit(() => {});
        assert.equal(jsl.cleanup_registry.length, before);
        view.setName('Renamed Terminal');
      }
    }, assert);
    await surface.waitFor(() => document.title.trim() === 'Renamed Terminal', 'the visible Terminal reflects its new name');
    assert.deepEqual(await surface.evaluate(() => ({
      sized: win_terminal.pty_id !== null && win_terminal.terminal.cols > 0 && win_terminal.terminal.rows > 0,
      newButton: !!document.getElementById('terminal-new'),
      clearButton: !!document.getElementById('terminal-clear')
    })), { sized: true, newButton: false, clearButton: false });
  });
}, { tags: ['gui', 'electron', 'integration'], gui_requires: ['windows-pty'], timeout_ms: 45000 });

tests.add('desktop Terminal keeps a bounded transcript and returns only new output after rollover', async function(assert) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  await tester.withSystemTerminal(assert, 'Bounded Terminal transcript test', () => tester.runWorkspaceTest({
    name: 'write past the transcript limit through the real CMD shell',
    timeout_ms: 45000,
    fun: async function(assert, node) {
      const view = gui_scenario_terminal;
      const limit = 1024 * 1024;
      const command = '"' + node +
        '" -e "process.stdout.write(String.fromCharCode(120).repeat(1200000)+String.fromCharCode(10));" && echo PTY_%OS%_BURST_DONE';
      view.writeln(command);
      await view.waitFor('PTY_Windows_NT_BURST_DONE', 30000);
      const all = view.read();
      assert.equal(all.length, limit);
      assert.equal(view.status().outputLength, limit);
      assert.equal(view.readNew() === all, true);
      view.writeln('echo PTY_%OS%_INCREMENT');
      await view.waitFor('PTY_Windows_NT_INCREMENT', 8000);
      const increment = view.readNew();
      assert.ok(increment.includes('PTY_Windows_NT_INCREMENT'));
      assert.ok(!increment.includes('xxxxxxxxxxxxxxxx'));
      assert.equal(view.readNew(), '');
    }
  }, assert, process.execPath));
}, { tags: ['gui', 'electron', 'integration'], gui_requires: ['windows-pty'], timeout_ms: 65000 });

tests.add('reloading the desktop Terminal terminates its old shell and creates a replacement', async function(assert) {
  const { main } = gui_test_app;
  await PRDC_JSLAB_GUI_TESTER.withSystemTerminal(assert, 'Reloadable Terminal test', async terminal => {
    const marker = path.join(gui_desktop_profile, 'terminal-child.pid');
    const script = "[IO.File]::WriteAllText('" + marker.replaceAll("'", "''") + "', [string]$PID); Start-Sleep -Seconds 40";
    const command = 'powershell.exe -NoProfile -NonInteractive -EncodedCommand ' + Buffer.from(script, 'utf16le').toString('base64');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'gui_scenario_terminal.writeln(' + JSON.stringify(command) + ');', 'terminal-start-reload-child');
    const pid = await assert.waitFor(() => fs.existsSync(marker) && Number(fs.readFileSync(marker, 'utf8')),
      'the real Terminal child records its PID', 8000);
    assert.ok(Number.isInteger(pid) && pid > 0 && process.kill(pid, 0), 'Expected an active child of the shell.');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'globalThis.gui_terminal_reload_exit = gui_scenario_terminal.waitForExit(10000)' +
        '.then(event => event, error => ({ error: error.message }));', 'terminal-watch-old-shell-exit');
    const previous = await terminal.evaluate(() => ipcRenderer.sendSync('sync-message', 'pty', {
      action: 'listSessions'
    }).find(session => session.id === win_terminal.pty_id));
    assert.ok(previous?.pid > 0);
    await terminal.withPausedReload('script[src$="/init-terminal.js"]', async () => {
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'enforce pending byte and command limits in the real reloading Terminal',
        fun: async function(assert) {
          const view = gui_scenario_terminal;
          await assert.waitFor(() => view.isOpen() && !view.status().running, 'the old renderer is retired');
          const exit = await gui_terminal_reload_exit;
          assert.equal(exit.type, 'exit', JSON.stringify(exit));
          assert.equal(view.writeln('echo GUI_%OS%_QUEUED_DURING_RELOAD'), view);
          assert.equal(view.write('\u010d'.repeat(512 * 1024)), false);
          for(let index = 1; index < 1024; index++) assert.equal(view.write(''), view);
          assert.equal(view.writeln('echo GUI_%OS%_REJECTED_DURING_RELOAD'), false);
        }
      }, assert);
    });
    await terminal.waitFor(id => typeof win_terminal !== 'undefined' &&
      win_terminal.pty_id !== null && win_terminal.pty_id !== id, 'replacement Terminal PTY', 20000, previous.id);
    const sessions = await terminal.evaluate(() => ipcRenderer.sendSync('sync-message', 'pty', { action: 'listSessions' }));
    assert.equal(sessions.some(session => session.id === previous.id || session.pid === previous.pid), false);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'only accepted input reaches the replacement Terminal shell',
      fun: async function(assert) {
        const view = gui_scenario_terminal;
        await view.waitFor('GUI_Windows_NT_QUEUED_DURING_RELOAD', 8000);
        assert.ok(!view.read().includes('GUI_Windows_NT_REJECTED_DURING_RELOAD'));
        delete globalThis.gui_terminal_reload_exit;
      }
    }, assert);
    await assert.waitFor(() => [previous.pid, pid].every(current => {
      try {
        process.kill(current, 0);
        return false;
      } catch(error) {
        if(error.code !== 'ESRCH') throw error;
        return true;
      }
    }), 'the operating system releases the old shell and its child', 5000);
  });
}, { tags: ['gui', 'electron', 'integration'], gui_requires: ['windows-pty'], timeout_ms: 55000 });

tests.add('Desktop file associations queue valid scripts while the Editor reloads', async function(assert) {
  const { main, editor, scriptPath } = gui_test_app;
  const { PRDC_JSLAB_INSTANCE_ROUTER } = require('../../backend-electron/instance-router');
  const { createConnection } = require('node:net');
  const { once } = require('node:events');
  const client = new PRDC_JSLAB_INSTANCE_ROUTER();
  client.last_active_instance_file = scriptPath('active-instance.json');
  const pending = () => main.evaluate(() => require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_PENDING_OPEN_SCRIPTS'));
  const original = await main.evaluate(() => win_main.folder_navigation.current_path);
  await assert.waitFor(() => fs.existsSync(client.last_active_instance_file), 'the isolated application publishes its file-open endpoint');
  const { pid, endpoint } = JSON.parse(fs.readFileSync(client.last_active_instance_file, 'utf8'));
  assert.equal(pid, globalThis.gui_desktop_pid);
  assert.ok(typeof endpoint === 'string' && endpoint.length > 0);
  await main.click('#editor-menu');
  await editor.waitVisible('.tabs');
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'create real files for operating-system script open requests',
    fun: function(assert, directory) {
      const first = pathJoin(directory, 'a queued script.jsl');
      const second = pathJoin(directory, 'second script.JSL');
      const text = pathJoin(directory, 'plain.txt');
      const folder = pathJoin(directory, 'folder.jsl');
      assert.ok(writeFile(first, 'const first = 17;') !== false);
      assert.ok(writeFile(second, 'const second = 29;') !== false);
      assert.ok(writeFile(text, 'This file should be ignored.') !== false);
      mkdir(folder);
      assert.ok(existDirectory(folder));
      return { directory, first, second, rejected: [text, folder, pathJoin(directory, 'missing.jsl'), ''] };
    },
    workspace_directory: {
      async verify(assert, { directory, first, second, rejected }) {
        try {
          const offline = new PRDC_JSLAB_INSTANCE_ROUTER();
          offline.last_active_instance_file = path.join(directory, 'missing-active-instance.json');
          assert.equal(await offline.forwardScriptsToLastActive([first]), false);
          await editor.withPausedReload('script[src$="/init-editor.js"]', async () => {
            const invalid = createConnection(endpoint);
            const closed = once(invalid, 'close');
            invalid.setTimeout(2000, () => invalid.destroy(Error('File-open endpoint did not close the invalid request')));
            invalid.end('not-json\n' + JSON.stringify({ action: 'noop', paths: [second] }) + '\n');
            await closed;
            assert.equal(await client.forwardScriptsToLastActive([first, ...rejected, first]), true);
            await assert.waitFor(async () => (await pending()).includes(first), 'the real application queues the first file');
            assert.deepEqual(await pending(), [first]);
            assert.equal(await client.forwardScriptsToLastActive([first, second]), true);
            await assert.waitFor(async () => (await pending()).includes(second), 'the real application queues the second file');
            assert.deepEqual(await pending(), [first, second]);
          });
          await assert.waitFor(async () => (await pending()).length === 0, 'the native Editor receives the queued file-open requests');
          await editor.waitFor((first, second) => {
            const manager = globalThis.win_editor?.script_manager;
            const source = file => manager?.getScriptByPath(file)?.[0]?.code_editor.getValue();
            return source(first) === 'const first = 17;' && source(second) === 'const second = 29;';
          }, 'the reopened Editor displays both requested source files', 15000, first, second);
          assert.equal(await editor.evaluate(rejected => rejected.some(file => file && !!win_editor.script_manager.getScriptByPath(file)[0]), rejected), false);
          await main.waitFor(directory => win_main.platform.pathEqual(win_main.folder_navigation.current_path, directory),
            'the file association updates the Main window directory', 5000, directory);
        } finally {
          for(const filename of [first, second]) await PRDC_JSLAB_GUI_TESTER.closeEditorScript(editor, filename);
          await main.evaluate(directory => win_main.folder_navigation.setPath(directory), original);
        }
      }
    }
  }, assert);
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 45000 });

const editorCrashDiagnostic = /^\[CODE-1\] Render gone error: Editor window render gone error:\{\} \{"reason":"crashed","exitCode":-?\d+\}$/;

tests.add('Desktop file associations survive a crashed Editor and a replacement during focus', async function(assert, fixtures) {
  const { PRDC_JSLAB_INSTANCE_ROUTER } = require('../../backend-electron/instance-router');
  await fixtures['native-app-shutdown'](async ({ main, profile, withWindow, crashEditor, editorFileDelivery, closeApplication, exited }) => {
    const client = new PRDC_JSLAB_INSTANCE_ROUTER();
    client.last_active_instance_file = path.join(profile, 'active-instance.json');
    await assert.waitFor(() => fs.existsSync(client.last_active_instance_file), 'the isolated application publishes its endpoint');
    const first = path.join(profile, 'queued-after-crash.jsl');
    const second = path.join(profile, 'queued-during-replacement.jsl');
    fs.writeFileSync(first, 'const recovered = 17;');
    fs.writeFileSync(second, 'const replacement = 29;');
    const waitSource = (editor, file, source) => editor.waitFor((file, source) =>
      globalThis.win_editor?.script_manager?.getScriptByPath(file)?.[0]?.code_editor.getValue() === source,
    'the native Editor displays ' + path.basename(file), 15000, file, source);
    await main.click('#editor-menu');
    await editorFileDelivery('arm');
    try {
      await withWindow('editor', async editor => {
        await editor.waitVisible('.tabs');
        const crash = await crashEditor(true);
        assert.equal(crash.windowAlive, true);
        assert.equal(await client.forwardScriptsToLastActive([first]), true);
        const queued = await assert.waitFor(async () => {
          const state = await editorFileDelivery('status');
          return state.pending.includes(first) && state;
        }, 'the crashed Editor queues the real file-open request');
        assert.equal(queued.focuses, 0);
        await editorFileDelivery('reload');
        await waitSource(editor, first, 'const recovered = 17;');
      });
      assert.deepEqual((await editorFileDelivery('status')).pending, []);

      await editorFileDelivery('replaceOnFocus');
      assert.equal(await client.forwardScriptsToLastActive([second]), true);
      const replaced = await assert.waitFor(async () => {
        const state = await editorFileDelivery('status');
        return state.replacement && state.deliveries.length && state;
      }, 'the new Editor receives the queued request after loading', 15000);
      assert.notEqual(replaced.previous, replaced.replacement);
      assert.deepEqual(replaced.deliveries, [{ file: second, loading: false }]);
      assert.deepEqual(replaced.pending, []);
      await withWindow('editor', editor => waitSource(editor, second, 'const replacement = 29;'));
    } finally {
      await editorFileDelivery('restore');
    }
    await closeApplication();
    assert.deepEqual(await assert.waitFor(exited, 'the isolated application closes normally', 15000), { code: 0, signal: null });
  });
}, { tags: ['gui', 'electron', 'integration', 'native-file-association'], gui_overrides: ['native-app-shutdown'], timeout_ms: 65000,
  expected_runtime_errors: [editorCrashDiagnostic] });

tests.add('Desktop Settings skips crashed or destroyed feature renderers when changing language', async function(assert, fixtures) {
  await fixtures['native-app-shutdown'](async ({ main, withWindow, languageDelivery, closeApplication, exited }) => {
    const original = await main.evaluate(() => language.lang);
    const selected = original === 'rs' ? 'en' : 'rs';
    const features = ['editor', 'assistant', 'simulate'];
    for(const feature of features) {
      await main.click('#' + feature + '-menu');
      await withWindow(feature, window => window.waitFor(() => document.visibilityState === 'visible' && globalThis.language?.lang,
        'the live ' + feature + ' window is visible and ready'));
    }
    const selectLanguage = async value => {
      await main.selectOption('#settings-container .set-language', value);
      await main.waitFor(value => language.lang === value, 'the visible Main Window changes language', 5000, value);
    };
    await main.click('#settings-menu');
    await main.waitVisible('#settings-container .set-language');
    await languageDelivery('arm');
    try {
      await selectLanguage(selected);
      for(const feature of features) {
        await withWindow(feature, window => window.waitFor(value => language.lang === value,
          'the live ' + feature + ' renderer applies its Settings update', 10000, selected));
      }
      const delivered = await languageDelivery('status');
      assert.ok(delivered.every(target => !target.destroyed && !target.crashed && target.values.length === 1));

      await languageDelivery('crash');
      await selectLanguage(original);
      assert.deepEqual(await languageDelivery('status'), delivered.map(target => ({ ...target, crashed: true })));
      await languageDelivery('destroy-editor');
      await selectLanguage(selected);
      const final = await languageDelivery('status');
      assert.equal(final[0].destroyed, true);
      assert.deepEqual(final.map(target => target.values), delivered.map(target => target.values));
    } finally {
      await languageDelivery('restore');
    }
    await main.click('#settings-close');
    await closeApplication();
    assert.deepEqual(await assert.waitFor(exited, 'the isolated application exits after the renderer losses', 15000),
      { code: 0, signal: null });
  });
}, { tags: ['gui', 'electron', 'integration', 'native-retired-renderers'], gui_overrides: ['native-app-shutdown'], timeout_ms: 60000,
  expected_runtime_errors: [editorCrashDiagnostic] });

tests.add('Desktop sandbox Developer Tools restores the live debugger and ignores delayed events after reset', async function(assert, fixtures) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  await fixtures['native-app-shutdown'](async ({ main, sandboxDevTools, closeApplication, exited }) => {
    const state = () => sandboxDevTools('status');
    const openTools = () => main.evaluate(() => win_main.platform.host.send('MainProcess', 'show-sandbox-dev-tools'));
    await sandboxDevTools('arm');
    const original = (await state()).owner;
    try {
      await openTools();
      await assert.waitFor(async () => (await state()).focused, 'the actual sandbox Developer Tools takes focus');
      await sandboxDevTools('close');
      await assert.waitFor(async () => {
        const status = await state();
        return status.attachments === 1 && status.attached && !status.opened;
      }, 'closing Developer Tools restores the original workspace debugger');
    } finally {
      await sandboxDevTools('restore');
    }

    await sandboxDevTools('arm', true);
    try {
      await openTools();
      await assert.waitFor(async () => (await state()).held.includes('devtools-opened'), 'the actual open notification reaches the delivery gate');
      await sandboxDevTools('close');
      await assert.waitFor(async () => (await state()).held.includes('devtools-closed'), 'the actual close notification reaches the delivery gate');
      assert.equal(await sandboxDevTools('reset'), true);
      await assert.waitFor(async () => {
        const status = await state();
        return status.owner && status.owner !== original && status.ready && !status.resetting;
      }, 'the replacement workspace starts with a new debugger', 20000);
      await sandboxDevTools('release');
      const after = await state();
      assert.equal(after.attachments, 0);
      assert.equal(after.attached, true);
      await main.waitFor(() => !win_main.evaluating, 'the replacement Command Window is ready');
      await tester.submitCommand(main, 'debugger; disp("gui-replacement-debugger-resumed");');
      try {
        await main.waitFor(() => win_main.debug_paused, 'the live replacement debugger pauses');
      } finally {
        if(await main.evaluate(() => win_main.debug_paused)) await tester.submitCommand(main, 'dbcont', { paused: true });
      }
      await main.waitFor(() => !win_main.evaluating &&
        document.getElementById('command-window-messages').textContent.includes('gui-replacement-debugger-resumed'),
      'the replacement debugger resumes the real command');
    } finally {
      await sandboxDevTools('restore');
    }
    await closeApplication();
    assert.deepEqual(await assert.waitFor(exited, 'the isolated application shuts down cleanly', 15000), { code: 0, signal: null });
  });
}, { tags: ['gui', 'electron', 'integration', 'native-sandbox-devtools'], gui_overrides: ['native-app-shutdown'], timeout_ms: 65000 });

for(const [name, stall] of [
  ['Closing the desktop app stops active drawing and releases its live figure', false],
  ['Closing the desktop app releases its live figure when workspace cleanup stalls', true]
]) {
  tests.add(name, async function(assert, fixtures) {
    await fixtures['native-app-shutdown'](async ({ main, profile, workspaceCleanup, rendererCleanup, watchFigure,
      closeApplication, exited, startShutdownTask, taskProfiles }) => {
      const fid = 771;
      const expected = stall ? 'cleanup started' : 'cleanup ran';
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, `
        figure(${fid});
        var gui_shutdown_plot = plot({ id: 'shutdown-body', type: 'mesh3d',
          x: [0, 1, 0], y: [0, 0, 1], z: [0, 0, 1], i: [0], j: [1], k: [2] });
        await gui_shutdown_plot.ready;
        if(!${stall}) {
          const canvas = (await openCanvas()).canvas.getContext('2d');
          setInterval(() => canvas.fillRect(0, 0, 1, 1), 10);
          setInterval(() => gui_shutdown_plot.updateById({ id: 'shutdown-body', z: [0, 0, Math.random()] }), 10);
          waitSeconds(60);
        }
        addForCleanup({}, () => {
          writeFile(${JSON.stringify(workspaceCleanup)}, ${JSON.stringify(expected)});
          if(${stall}) return new jsl._Promise(() => {});
        });`, 'shutdown-workspace-ready');
      await watchFigure(fid, stall ? 350 : 0);
      let shellPid, childPid;
      if(process.platform === 'win32' && !stall) {
        const marker = path.join(profile, 'terminal-shutdown-child.pid');
        const shellMarker = path.join(profile, 'terminal-shutdown-shell.pid');
        const script = "[IO.File]::WriteAllText('" + marker.replaceAll("'", "''") + "', [string]$PID); Start-Sleep -Seconds 40";
        const command = 'powershell.exe -NoProfile -NonInteractive -EncodedCommand ' + Buffer.from(script, 'utf16le').toString('base64');
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, `
          var gui_shutdown_shell = spawnTerminal([process.env.ComSpec || process.env.COMSPEC, ['/d'], { env: process.env }], () => {});
          gui_shutdown_shell.write(${JSON.stringify(command + '\r')});
          var gui_shutdown_shell_deadline = Date.now() + 6000;
          var gui_shutdown_shell_info;
          while(Date.now() < gui_shutdown_shell_deadline) {
            gui_shutdown_shell_info = jsl.inter.env.sendPty('listSessions').find(session => session.id === gui_shutdown_shell.id && session.pid > 0);
            if(gui_shutdown_shell_info) break;
            await waitSeconds(0.05);
          }
          if(!gui_shutdown_shell_info) throw Error('The workspace shell did not publish a process ID');
          writeFile(${JSON.stringify(shellMarker)}, String(gui_shutdown_shell_info.pid));`, 'shutdown-shell-ready');
        shellPid = Number(fs.readFileSync(shellMarker, 'utf8'));
        childPid = await assert.waitFor(() => fs.existsSync(marker) && Number(fs.readFileSync(marker, 'utf8')),
          'the actual workspace shell starts an operating-system child', 8000);
        assert.ok(shellPid > 0 && childPid > 0 && process.kill(shellPid, 0) && process.kill(childPid, 0));
      }
      const task = stall ? null : await startShutdownTask();
      if(task) await taskProfiles('holdProfile', task.profile);
      try {
        await closeApplication();
        if(task) {
          await assert.waitFor(async () => (await taskProfiles('state')).held && fs.existsSync(rendererCleanup),
            'shutdown releases the live figure while waiting for the isolated task profile');
          assert.equal(fs.existsSync(task.profile), true);
          assert.equal(exited(), false);
          assert.throws(() => process.kill(task.pid, 0), error => error.code === 'ESRCH');
        }
      } finally {
        if(task && !exited()) await PRDC_JSLAB_GUI_TESTER.duringManagedClose(main, main, () => taskProfiles('release'));
      }
      assert.deepEqual(await assert.waitFor(exited, 'the isolated desktop application exits normally', 15000),
        { code: 0, signal: null });
      assert.equal(fs.existsSync(path.join(profile, 'active-instance.json')), false);
      assert.equal(fs.readFileSync(workspaceCleanup, 'utf8'), expected);
      assert.deepEqual(JSON.parse(fs.readFileSync(rendererCleanup, 'utf8')), { closed: true, cleanup: expected });
      if(task) assert.equal(fs.existsSync(task.profile), false);
      if(shellPid) {
        for(const pid of [shellPid, childPid]) assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
      }
    });
  }, { tags: ['gui', 'electron', 'integration', 'native-app-shutdown'],
    gui_overrides: ['native-app-shutdown'], timeout_ms: 55000 });
}

tests.add('Electron honors a Presentation veto and can retry shutdown after native Editors retire', async function(assert, fixtures) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  await fixtures['native-app-shutdown'](async ({ main, profile, withWindow, crashEditor, retireLatexBeforeShutdownClose, exited }) => {
    const latex_path = path.join(profile, 'shutdown-latex');
    const presentation_path = path.join(profile, 'shutdown-presentation');
    const source_path = path.join(latex_path, 'main.tex');
    const original = '\\documentclass{article}\n\\begin{document}\nShutdown test\n\\end{document}\n';
    const draft = '% Saved during shutdown approval\n';
    fs.mkdirSync(latex_path);
    fs.writeFileSync(source_path, original);
    await tester.runCommand(main, 'await editLatex(' + JSON.stringify(latex_path) + '); ' +
      'await createPresentation(' + JSON.stringify(presentation_path) + ');', 'gui-shutdown-projects-opened');
    const close = async () => {
      await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
      await main.waitFor(() => document.hasFocus(), 'the isolated Main Window receives the close action');
      await tester.duringManagedClose(main, main, () => main.click('#win-close'));
    };

    await withWindow('latex-editor', async latex => withWindow('presentation-editor', async presentation => {
      await latex.waitFor(() => document.querySelector('#source-title')?.textContent === 'main.tex' &&
        Boolean(document.querySelector('#code .CodeMirror')?.CodeMirror), 'the real LaTeX project is ready');
      await latex.evaluate(draft => {
        const source = document.querySelector('#code .CodeMirror').CodeMirror;
        source.setValue(draft + source.getValue());
      }, draft);
      await latex.waitVisible('#project-tree [data-file="main.tex"].latex-tree-dirty');
      await presentation.waitFor(() => typeof presentation_editor !== 'undefined' && presentation_editor.total_slides === 3,
        'the real Presentation project is ready');
      await presentation.evaluate(() => presentation_editor.js_editor.code_editor.setValue('// Pending presentation edit\n'));
      await presentation.waitFor(() => presentation_editor.hasUnsavedChanges(), 'the Presentation Editor has a draft');

      await close();
      await latex.waitVisible('#close-dialog-cont');
      await latex.click('#close-dialog-save');
      await presentation.waitVisible('#close-dialog-cont');
      await presentation.click('#close-dialog-cancel');
      await main.waitFor(() => !win_main._closing, 'the Main Window resumes after the Presentation veto');
      assert.equal(exited(), false);
      assert.equal(fs.readFileSync(source_path, 'utf8'), draft + original);
      assert.equal(await latex.evaluate(() => document.querySelector('#code .CodeMirror').CodeMirror.getValue()), draft + original);
      assert.equal(await presentation.evaluate(() => presentation_editor.js_editor.code_editor.getValue()), '// Pending presentation edit\n');
      await tester.runCommand(main, 'if(6 * 7 !== 42) throw Error("The workspace is unavailable");', 'gui-shutdown-veto-recovered');

      await main.click('#editor-menu');
      await withWindow('editor', async editor => {
        await editor.waitFor(() => document.visibilityState === 'visible' && !!globalThis.win_editor, 'the script Editor is visible');
        const crash = await crashEditor(true);
        assert.ok(crash.reason);
        assert.equal(crash.windowAlive, true);
      });
      await retireLatexBeforeShutdownClose();
      await close();
      await presentation.waitVisible('#close-dialog-cont');
      await tester.duringManagedClose(presentation, presentation, () => presentation.click('#close-dialog-discard'));
      assert.deepEqual(await assert.waitFor(exited, 'the second shutdown completes after approval', 15000), { code: 0, signal: null });
      await assert.waitFor(() => [latex, presentation].every(editor => editor.socket.readyState === WebSocket.CLOSED),
        'both project editors close after application shutdown');
    }));
  });
}, { tags: ['gui', 'native-shutdown-documents'], gui_overrides: ['native-app-shutdown'], timeout_ms: 70000,
  expected_runtime_errors: [editorCrashDiagnostic, /^TypeError: Object has been destroyed$/] });

tests.add('Electron keeps Simulate and Presentation drafts after failed saves or canceled shutdown', async function(assert, fixtures) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  await fixtures['native-app-shutdown'](async ({ main, profile, withWindow, closeApplication, exited }) => {
    const model = path.join(profile, 'ShutdownSave.jslmo');
    fs.writeFileSync(model, JSON.stringify({ format: 'JSLAB Simulate', version: 1,
      source: 'model ShutdownSave\nequation\nend ShutdownSave;\n', simulation: { stop_time: '1' } }));
    const project = path.join(profile, 'shutdown-save-presentation');
    await tester.runCommand(main, 'await createPresentation(' + JSON.stringify(project) + '); await simulate(' +
      JSON.stringify(model) + ');', 'gui-shutdown-save-projects-opened');

    const dialog = '#close-dialog-cont';
    const staysOpen = () => main.waitFor(() => !win_main._closing, 'the Main Window cancels shutdown');
    const approvePresentation = async (presentation, choice) => {
      await presentation.waitVisible(dialog);
      await presentation.send('Page.bringToFront');
      await presentation.waitFor(() => document.hasFocus() && Boolean(presentation_editor.reload_answer),
        'the Presentation Editor owns the active shutdown prompt');
      await presentation.waitFocused('#close-dialog-cancel');
      await presentation.press('Tab', 8);
      if(choice === 'save') await presentation.press('Tab', 8);
      await presentation.waitFocused('#close-dialog-' + choice);
      await tester.duringManagedClose(presentation, presentation, () => presentation.press('Enter', 0, '\r'));
    };
    const failSave = async (file, action) => {
      const original = file + '.before-shutdown';
      fs.renameSync(file, original);
      try {
        fs.mkdirSync(file);
        try {
          await action();
        } finally {
          fs.rmdirSync(file);
        }
      } finally {
        fs.renameSync(original, file);
      }
    };
    await withWindow('presentation-editor', async presentation => {
      const draft = '// Pending shutdown save\n';
      const script = await presentation.waitFor(() => globalThis.presentation_editor?.js_editor?.file_path,
        'the Presentation script is loaded');
      assert.equal(path.relative(project, script).startsWith('..'), false);
      await presentation.evaluate(draft => presentation_editor.js_editor.code_editor.setValue(draft), draft);
      await presentation.waitFor(() => presentation_editor.hasUnsavedChanges(), 'the Presentation script is dirty');
      await withWindow('simulate', async simulate => {
        await simulate.waitFor(() => win_simulate.model?.name === 'ShutdownSave' && !win_simulate.busy,
          'the real Simulate project is ready');
        await simulate.click('#simulate-simulation-settings');
        await simulate.fill('#simulate-stop-time', '42');
        await simulate.click('#simulate-simulation-done');
        await failSave(model, async () => {
          await closeApplication();
          await simulate.waitVisible(dialog);
          await simulate.click('#close-dialog-save');
          await simulate.waitFor(() => [...document.querySelectorAll('#simulate-output .error')].some(row =>
            /(?:EISDIR|EPERM|EACCES).*ShutdownSave\.jslmo/.test(row.textContent)), 'Simulate reports the failed project write');
          await staysOpen();
        });
        await closeApplication();
        await simulate.waitVisible(dialog);
        await simulate.click('#close-dialog-cancel');
        await staysOpen();
        assert.equal(await simulate.evaluate(() => win_simulate.hasUnsavedProjectChanges()), true);
        assert.equal(JSON.parse(fs.readFileSync(model, 'utf8')).simulation.stop_time, '1');
        await closeApplication();
        await simulate.waitVisible(dialog);
        await simulate.click('#close-dialog-discard');
      });
      await failSave(script, async () => {
        await approvePresentation(presentation, 'save');
        await presentation.waitVisible(dialog, false);
        await staysOpen();
      });
      assert.equal(await presentation.evaluate(() => presentation_editor.js_editor.code_editor.getValue()), draft);
      assert.equal(await presentation.evaluate(() => presentation_editor.hasUnsavedChanges()), true);
      assert.equal(fs.readFileSync(script, 'utf8').includes(draft), false);
      assert.equal(exited(), false);
      await tester.runCommand(main, 'if(6 * 7 !== 42) throw Error("The workspace is unavailable");', 'gui-shutdown-save-recovered');

      await closeApplication();
      await withWindow('simulate', async simulate => {
        await simulate.waitVisible(dialog);
        await simulate.click('#close-dialog-discard');
      });
      await approvePresentation(presentation, 'discard');
      assert.deepEqual(await assert.waitFor(exited, 'shutdown succeeds after both projects approve', 15000),
        { code: 0, signal: null });
    });
  });
}, { tags: ['gui', 'native-shutdown-documents'], gui_overrides: ['native-app-shutdown'], timeout_ms: 85000,
  expected_runtime_errors: [
    /^Error occurred in handler for 'JSLAB_SIMULATE_SAVE': .*\b(?:EISDIR|EPERM|EACCES)\b.*ShutdownSave\.jslmo/,
    /^Error: (?:Error: )?(?:EISDIR|EPERM|EACCES): .*shutdown-save-presentation/
  ] });

tests.add('Electron resetApp honors a script veto and relaunches after approval or renderer loss', async function(assert, fixtures) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  for(const crash of [false, true]) {
    await fixtures['native-app-shutdown'](async ({ main, profile, withWindow, crashEditor, withRelaunchedWindow, exited }) => {
      const filename = path.join(profile, 'restart-document.jsl');
      const original = 'disp("Saved restart document");\n';
      const draft = '// Restart dialog draft\n';
      fs.writeFileSync(filename, original);
      await main.evaluate(filename => win_main.platform.host.send('EditorWindow', 'open-script', [filename]), filename);
      await withWindow('editor', async editor => {
        const source = await tester.activateEditorScript(editor, filename);
        await editor.click(source + ' .CodeMirror-lines');
        await editor.press('Home', 2);
        await editor.type(draft);
        await editor.waitVisible('.tab[active].changed');
        const reset = async () => {
          await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
          await main.waitFor(() => document.hasFocus(), 'the original Command Window receives resetApp');
          await tester.submitCommand(main, 'resetApp();');
          await editor.waitVisible('#close-dialog-cont');
        };
        await reset();
        await editor.click('#close-dialog-cancel');
        await editor.waitVisible('#close-dialog-cont', false);
        assert.equal(exited(), false);
        assert.equal(fs.readFileSync(filename, 'utf8'), original);
        assert.equal(await editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue(), filename),
          draft + original);

        await reset();
        if(crash) await crashEditor();
        else await tester.duringManagedClose(editor, editor, () => editor.click('#close-dialog-save'));
        assert.deepEqual(await assert.waitFor(exited, 'the original process exits after restart confirmation', 20000),
          { code: 0, signal: null });
      });
      await withRelaunchedWindow(async replacement => {
        await tester.runCommand(replacement, 'if(6 * 7 !== 42) throw Error("The relaunched workspace failed");', 'gui-relaunched-workspace-ready');
        assert.equal(fs.readFileSync(filename, 'utf8'), crash ? original : draft + original);
      });
    });
  }
}, { tags: ['gui', 'native-restart-documents'], gui_overrides: ['native-app-shutdown'], timeout_ms: 95000 });

tests.add('Electron shutdown advances when Simulate or Presentation renderers retire during confirmation', async function(assert, fixtures) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  await fixtures['native-app-shutdown'](async ({ main, profile, withWindow, retireDocument, closePresentations, closeApplication, exited }) => {
    const titles = ['First shutdown presentation', 'Second shutdown presentation'];
    const projects = titles.map((_, index) => path.join(profile, 'shutdown-presentation-' + index));
    await tester.runCommand(main, `
      const guiPresentations = ${JSON.stringify(projects)};
      const guiPresentationTitles = ${JSON.stringify(titles)};
      for(let index = 0; index < guiPresentations.length; index++) {
        const context = await createPresentation(guiPresentations[index]);
        await context.getWindow().setTitle(guiPresentationTitles[index]);
      }`, 'gui-shutdown-presentations-opened');
    await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
    await main.click('#simulate-menu');
    const editPresentation = async editor => {
      await editor.waitFor(() => typeof presentation_editor !== 'undefined' && presentation_editor.total_slides === 3,
        'the real presentation is loaded');
      await editor.evaluate(() => presentation_editor.js_editor.code_editor.setValue('// Pending presentation edit\n'));
      await editor.waitFor(() => presentation_editor.hasUnsavedChanges(), 'the Presentation Editor has a real draft');
    };

    await withWindow('presentation-editor', async second => {
      await editPresentation(second);
      await withWindow('presentation-editor', async first => {
        await editPresentation(first);
        await withWindow('simulate', async simulate => {
          await simulate.waitFor(() => globalThis.win_simulate?.compiler && !win_simulate.busy, 'Simulate is ready to edit');
          await simulate.click('#simulate-simulation-settings');
          await simulate.fill('#simulate-stop-time', '42');
          await simulate.click('#simulate-simulation-done');
          await simulate.waitFor(() => win_simulate.hasUnsavedProjectChanges(), 'the changed simulation settings need confirmation');
          await closeApplication();
          await simulate.waitVisible('#close-dialog-cont');
          await retireDocument('simulate');
          await assert.waitFor(() => simulate.socket.readyState === WebSocket.CLOSED, 'the real Simulate window closes');
        });
        await first.waitVisible('#close-dialog-cont');
        await retireDocument('presentation-editor', titles[0]);
        await assert.waitFor(() => first.socket.readyState === WebSocket.CLOSED, 'the first Presentation renderer closes');
      }, titles[0]);
      await second.waitVisible('#close-dialog-cont');
      await second.click('#close-dialog-cancel');
      await main.waitFor(() => !win_main._closing, 'the remaining Presentation veto returns control to the Main Window');
      await tester.runCommand(main, 'if(6 * 7 !== 42) throw Error("The workspace is unavailable");', 'gui-retired-document-veto-recovered');

      const closing = closePresentations();
      void closing.catch(() => {});
      await second.waitVisible('#close-dialog-cont');
      await retireDocument('presentation-editor', titles[1]);
      assert.equal(await closing, true);
      await closeApplication();
      assert.deepEqual(await assert.waitFor(exited, 'shutdown finishes after the Presentation windows retire', 15000),
        { code: 0, signal: null });
    }, titles[1]);
  });
}, { tags: ['gui', 'native-document-confirmation-retirement'], gui_overrides: ['native-app-shutdown'], timeout_ms: 80000 });

tests.add('Electron can close while Simulate window startup is still pending', async function(assert, fixtures) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  await fixtures['native-app-shutdown'](async ({ main, withWindow, retireDocument, simulateStartup, closeApplication, exited }) => {
    await simulateStartup('hold');
    try {
      await main.click('#simulate-menu');
      await assert.waitFor(async () => (await simulateStartup('status')).loaded, 'the real Simulate load reached its held acknowledgement');
      await withWindow('simulate', async simulate => {
        await closeApplication();
        await assert.waitFor(async () => (await simulateStartup('status')).confirming, 'shutdown is waiting on the actual Simulate startup promise');
        await simulate.waitVisible('#close-dialog-cont', false);
        await retireDocument('simulate');
      });
      assert.deepEqual(await assert.waitFor(exited, 'Electron exits even while the retired Simulate startup is held', 15000),
        { code: 0, signal: null });
    } finally {
      if(!exited()) await tester.duringManagedClose(main, main, () => simulateStartup('release'));
    }
  });
}, { tags: ['gui', 'native-document-confirmation-retirement'], gui_overrides: ['native-app-shutdown'], timeout_ms: 60000 });

tests.add('Electron delivers a real Main Window capture and discards another after the window closes', async function(assert, fixtures) {
  await fixtures['native-app-shutdown'](async ({ main, profile, exited, closeApplication, mainCapture }) => {
    const capture = await main.evaluate(() => new Promise((resolve, reject) => {
      const { ipcRenderer } = require('electron');
      const finish = (_event, action, image) => {
        if(action !== 'captured-page') return;
        clearTimeout(timer);
        ipcRenderer.removeListener('streamer', finish);
        resolve({ width: image.width, height: image.height, bytes: image.buffer.byteLength });
      };
      const timer = setTimeout(() => {
        ipcRenderer.removeListener('streamer', finish);
        reject(Error('The live native capture did not return'));
      }, 10000);
      ipcRenderer.on('streamer', finish);
      ipcRenderer.send('MainProcess', 'capture-page');
    }));
    assert.ok(capture.width > 0 && capture.height > 0);
    assert.equal(capture.bytes, capture.width * capture.height * 4);

    await mainCapture('hold');
    await main.evaluate(() => require('electron').ipcRenderer.send('MainProcess', 'capture-page'));
    await assert.waitFor(() => mainCapture('ready'), 'Chromium captures the visible Main Window before shutdown');
    await closeApplication();
    assert.deepEqual(await assert.waitFor(exited, 'the application exits after the final capture settles', 15000),
      { code: 0, signal: null });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile, 'shutdown-capture.json'), 'utf8')),
      { captured: true, delivered: 0, window_closed: true });
  });
}, { tags: ['gui', 'native-main-capture-retirement'], gui_overrides: ['native-app-shutdown'], timeout_ms: 45000 });

tests.add('desktop workspace PTY delivers output after a callback error and retires on explicit stop', async function(assert) {
  const sandbox = gui_desktop.sandbox;
  await sandbox.evaluate(() => {
    globalThis.gui_pty_output = '';
    let failed = false;
    const shell = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
    globalThis.gui_pty_handle = spawnTerminal([shell, ['/d'], { env: process.env }],
      chunk => {
        gui_pty_output += chunk;
        if(!failed && /JSLAB_PRIVATE_\d+/.test(gui_pty_output)) {
          failed = true;
          throw Error('workspace PTY callback probe');
        }
      });
    gui_pty_handle.write('echo JSLAB_PRIVATE_%RANDOM%\r');
  });
  await sandbox.waitFor(() => /JSLAB_PRIVATE_\d+/.test(gui_pty_output), 'workspace PTY shell output');
  await sandbox.evaluate(() => gui_pty_handle.write('echo JSLAB_NEXT_%RANDOM%\r'));
  await sandbox.waitFor(() => /JSLAB_NEXT_\d+/.test(gui_pty_output), 'workspace PTY output after callback failure');
  const result = await sandbox.evaluate(() => {
    const terminal = gui_pty_handle;
    const nativeSession = () => jsl.inter.env.sendPty('listSessions').find(entry => entry.id === terminal.id);
    const pid = nativeSession()?.pid;
    const stopped = terminal.kill();
    return { pid, stopped, registered: Object.hasOwn(jsl.inter.system.open_terminals, terminal.id),
      native: Boolean(nativeSession()), writable: terminal.write('echo LATE\r') };
  });
  assert.ok(result.pid > 0);
  assert.deepEqual(result, { pid: result.pid, stopped: true, registered: false, native: false, writable: false });
  assert.throws(() => process.kill(result.pid, 0), /ESRCH/);
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 30000,
  expected_command_errors: [/^Error: workspace PTY callback probe\n/] });

tests.add('desktop language selector updates actual editor and sandbox through IPC', async function(assert) {
  await gui_desktop.main.evaluate(() => {
    $('#settings-container .set-language').val('rs').trigger('change');
  });
  await gui_desktop.editor.waitFor(() => language.lang === 'rs', 'editor translation');
  await gui_desktop.sandbox.waitFor(() => jsl.inter.lang.lang === 'rs', 'sandbox translation');
  assert.equal(await gui_desktop.main.evaluate(() => language.lang), 'rs');
  await gui_desktop.main.evaluate(() => {
    $('#settings-container .set-language').val('en').trigger('change');
  });
}, { tags: ['gui', 'electron', 'integration'] });


tests.add('Editor bottom split shares locals with Command Window and closing it preserves the pause', async function(assert) {
  const { main } = gui_desktop;
  const editor = await PRDC_JSLAB_MAIN_TESTS_DESKTOP_GUI_INTEGRATION_TEST_HELPER.openDebuggerPane();
  await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'function windowCaller() { let callerLocal = 12; return windowCallee(); } function windowCallee() { let local = 1; const data = {answer:42}; debugger; return local; } var windowDebugResult = windowCaller();');
  await main.waitFor(() => win_main.debug_paused, 'callee pause');
  await editor.waitFor(() => win_editor.debugger_pane.view.state.state === 'paused', 'Editor receives pause');
  await main.waitFor(() => win_main.workspace.data.some(row => row[0] === 'local' && row[2] === '1'), 'Workspace locals');
  await main.evaluate(() => win_main.debugger.evaluate('inspectVariable("data")'));
  const cell = await main.waitFor(() => {
    const cell = [...document.querySelectorAll('.jslab-inspector')].at(-1)?.querySelector('.jslab-inspector-cell-editable');
    if(!cell) return;
    cell.setAttribute('data-gui-paused-cell', '');
    return '[data-gui-paused-cell]';
  }, 'paused local appears in the Inspector');
  await main.doubleClick(cell);
  await main.waitVisible('#inspector-input-container');
  await main.fill('#inspector-input-field-1', '43');
  await main.click('#inspector-input-submit');
  await main.waitVisible('#inspector-input-container', false);
  await main.waitFor(() => [...document.querySelectorAll('.jslab-inspector')].at(-1)?.textContent.includes('43'), 'inspector edit');

  const caller = await editor.evaluate(() => String(win_editor.debugger_pane.view.state.frames.findIndex(frame => frame.name === 'windowCaller')));
  await editor.selectOption('#debugger-frames', caller);
  await main.waitFor(() => win_main.workspace.data.some(row => row[0] === 'callerLocal' && row[2] === '12'), 'caller Workspace');
  await main.doubleClick(cell);
  await main.waitFor(() => document.getElementById('command-window-messages').textContent.includes(language.currentString(619)),
    'stale Inspector shows a frame error');
  await main.waitVisible('#inspector-input-container', false);
  assert.equal(await main.evaluate(async () => {
    const result = await win_main.debugger.command('evaluate_debug_expression', { expression: 'callerLocal', frame_index: win_main.debugger.frame_index });
    return result.value.value.value;
  }), 12);
  await main.evaluate(async () => {
    await win_main.debugger.executeCommand('dbdown');
    await win_main.debugger.evaluate('local = 42');
  });
  await editor.click('#editor-debugger-close');
  await editor.waitFor(() => !win_editor.debugger_pane.visible, 'pane hidden');
  assert.equal(await main.evaluate(() => win_main.debug_paused), true);
  await PRDC_JSLAB_MAIN_TESTS_DESKTOP_GUI_INTEGRATION_TEST_HELPER.openDebuggerPane();
  assert.equal(await editor.evaluate(() => win_editor.debugger_pane.view.state.state), 'paused');
  await editor.click('#run-menu');
  await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'continue');
  assert.equal(await gui_desktop.sandbox.evaluate(() => jsl.context.windowDebugResult), 42);
  await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'var afterWindowStop = 3; disp("debug-window-loop-started"); while(true) {}');
  await main.waitFor(() => [...document.querySelectorAll('#command-window-messages .data-in')].some(node => node.textContent.includes('debug-window-loop-started')), 'loop assignment');
  await editor.press('c', 2);
  await main.waitFor(() => !win_main.evaluating, 'Editor Ctrl+C');
  assert.equal(await gui_desktop.sandbox.evaluate(() => jsl.context.afterWindowStop), 3);
}, { tags: ['gui', 'electron', 'integration', 'debugger-inspector'], timeout_ms: 30000,
  expected_command_errors: [/^@inspector\/edit: Error: This paused frame is no longer available\./] });

tests.add('stepping past the last user line never opens internal basic.js or blocks later inspection', async function(assert) {
  const editor = await PRDC_JSLAB_MAIN_TESTS_DESKTOP_GUI_INTEGRATION_TEST_HELPER.openDebuggerPane();
  await gui_desktop.main.evaluate(() => win_main.eval.evalCommand('function navigationUser() { let value = 1; breakpoint; disp(value); return value + 1; } var navigation_result = navigationUser();'));
  await gui_desktop.main.waitFor(() => win_main.debug_paused, 'pause alias');
  for(let step = 0;step < 12;step++) {
    const state = await gui_desktop.main.evaluate(() => ({evaluating: win_main.evaluating, paused: win_main.debug_paused, path: win_main.debugger.state.frames[win_main.debugger.frame_index]?.path, revision: win_main.debugger.state.revision}));
    if(!state.evaluating) {
      break;
    }
    assert.equal(state.paused, true);
    assert.ok(state.path && !state.path.replaceAll('\\', '/').includes('/js/sandbox/'));
    await gui_desktop.main.evaluate(async revision => {
      globalThis.navigation_revision = revision;
      const reply = await win_main.debugger.command('resume_execution', {action: 'stepOver'});
      if(!reply.success) {
        throw Error(reply.error);
      }
    }, state.revision);
    await gui_desktop.main.waitFor(() => !win_main.evaluating || win_main.debug_paused && win_main.debugger.state.revision !== navigation_revision, 'next user line');
  }
  assert.equal(await gui_desktop.main.evaluate(() => win_main.evaluating), false);
  assert.equal(await gui_desktop.sandbox.evaluate(() => jsl.context.navigation_result), 2);
  assert.equal(await editor.evaluate(() => win_editor.script_manager.scripts.some(script => script.path?.replaceAll('\\', '/').includes('/js/sandbox/'))), false);
  assert.equal(await editor.evaluate(() => document.getElementById('debugger-history').textContent), '');
}, {tags: ['gui', 'electron', 'integration'], timeout_ms: 30000});
tests.add('Desktop Leaflet maps apply rapid center updates and release their renderer on close', async function(assert) {
  await gui_desktop.sandbox.evaluate(() => {
    globalThis.desktop_map_cleanup = { pending: true, removed: 0 };
    const state = desktop_map_cleanup;
    jsl.inter.geography.webmap('data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=').then(map => {
      state.map = map;
      map.leaflet_obj.once('unload', () => { state.removed++; });
      state.pending = false;
    }, error => {
      state.error = String(error);
      state.pending = false;
    });
  });
  try {
    await gui_desktop.sandbox.waitFor(() => !desktop_map_cleanup.pending, 'map renderer ready', 22000);
    const opened = await gui_desktop.sandbox.evaluate(() => ({
      ready: desktop_map_cleanup.map?.ready, error: desktop_map_cleanup.error
    }));
    assert.equal(opened.ready, true, opened.error);
    const error = await gui_desktop.sandbox.evaluate(() => {
      const map = desktop_map_cleanup.map;
      const lat = map.lat;
      const lon = map.lon;
      for(let step = 1; step <= 30; step++) map.setCenter(lat, lon + step * 0.0006);
      return Math.abs(map.leaflet_obj.getCenter().lng - (lon + 0.018));
    });
    assert.ok(error < 0.001, 'Leaflet camera missed the latest center by ' + error + ' degrees');
    const latest = await gui_desktop.sandbox.evaluate(async () => {
      const map = desktop_map_cleanup.map;
      const lon = map.lon + 0.01;
      const zoom = map.zoom + 1;
      map.addMarker(map.lat, map.lon);
      map.setZoom(zoom);
      map.setCenter(map.lat, lon);
      await new Promise(resolve => setTimeout(resolve, 450));
      return { error: Math.abs(map.leaflet_obj.getCenter().lng - lon), actual_zoom: map.leaflet_obj.getZoom(), zoom };
    });
    assert.ok(latest.error < 0.001, 'Leaflet zoom restored an older center by ' + latest.error + ' degrees');
    assert.equal(latest.actual_zoom, latest.zoom);
    const stationary = await gui_desktop.sandbox.evaluate(() => {
      const map = desktop_map_cleanup.map;
      const leaflet = map.leaflet_obj;
      const [lat, lon, zoom] = [map.lat, map.lon, map.zoom];
      const marker = map.addMarker(lat, lon);
      const leaflet_marker = marker.leaflet_obj;
      marker.setRotation(15);
      let moves = 0;
      let marker_moves = 0;
      let marker_updates = 0;
      const update = leaflet_marker.update.bind(leaflet_marker);
      leaflet_marker.update = () => { marker_updates++; return update(); };
      leaflet.on('moveend', () => { moves++; });
      leaflet_marker.on('move', () => { marker_moves++; });
      for(let step = 0; step < 20; step++) {
        map.setCenter(lat, lon);
        map.setZoom(zoom);
        marker.setPosition(lat, lon);
        marker.setRotation(15);
      }
      const repeated_moves = moves;
      const repeated_marker_moves = marker_moves;
      const repeated_marker_updates = marker_updates;
      let view_updates = 0;
      const set_view = leaflet.setView.bind(leaflet);
      leaflet.setView = (...args) => { view_updates++; return set_view(...args); };
      for(let step = 0; step < 20; step++) {
        map.setZoom(zoom + 0.1);
        map.setCenter(lat, lon);
      }
      leaflet.setMaxZoom(zoom);
      for(let step = 0; step < 20; step++) {
        map.setZoom(zoom + 2);
        map.setCenter(lat, lon);
      }
      const redundant_view_updates = view_updates;
      leaflet.setView([lat, lon + 0.01], zoom - 1, { animate: false });
      map.setCenter(lat, lon);
      leaflet_marker.setLatLng([lat + 0.01, lon]);
      leaflet_marker.setRotationAngle(30);
      marker.setPosition(lat, lon);
      marker.setRotation(15);
      const offset = leaflet.latLngToContainerPoint([lat, lon]).subtract(leaflet.getSize().divideBy(2));
      return { repeated_moves, repeated_marker_moves, repeated_marker_updates, redundant_view_updates,
        center_error: Math.max(Math.abs(offset.x), Math.abs(offset.y)),
        zoom_restored: leaflet.getZoom() === zoom,
        marker_restored: leaflet_marker.getLatLng().lat === lat && leaflet_marker.options.rotationAngle === 15 };
    });
    assert.equal(stationary.repeated_moves, 0, JSON.stringify(stationary));
    assert.equal(stationary.repeated_marker_moves, 0, JSON.stringify(stationary));
    assert.equal(stationary.repeated_marker_updates, 0, JSON.stringify(stationary));
    assert.equal(stationary.redundant_view_updates, 0, JSON.stringify(stationary));
    assert.ok(stationary.center_error < 1, JSON.stringify(stationary));
    assert.equal(stationary.zoom_restored, true, JSON.stringify(stationary));
    assert.equal(stationary.marker_restored, true, JSON.stringify(stationary));
    assert.equal(await gui_desktop.sandbox.evaluate(() =>
      jsl.inter.windows.closeWindow(desktop_map_cleanup.map.wid)), true);
    await gui_desktop.sandbox.waitFor(() => desktop_map_cleanup.removed === 1 &&
      !desktop_map_cleanup.map.ready, 'map renderer released', 5000);
  } finally {
    await gui_desktop.sandbox.evaluate(() => {
      const map = desktop_map_cleanup.map;
      if(map?.ready) jsl.inter.windows.closeWindow(map.wid);
      delete globalThis.desktop_map_cleanup;
    });
  }
}, { tags: ['gui', 'electron', 'integration', 'geography'], timeout_ms: 35000 });

tests.add('Desktop Cesium globes apply rapid camera updates and destroy their viewer on close', async function(assert) {
  const id = await gui_desktop.sandbox.evaluate(() => jsl.inter.windows.openWindow('cesium.html'));
  try {
    const initialized = await gui_desktop.sandbox.evaluate(async id => {
      const win = jsl.inter.windows.getWindow(id);
      await win.ready;
      const view = win.context;
      view.document.getElementById('map-3d-cont').style.cssText = 'width:100%;height:100%';
      const viewer = view.map_view.createCesium('map-3d-cont', {
        terrainProvider: new view.Cesium.EllipsoidTerrainProvider(),
        animation: false, timeline: false, sceneModePicker: false, baseLayerPicker: false,
        geocoder: false, infoBox: false, selectionIndicator: false, baseLayer: false, skyBox: false
      });
      const state = globalThis.desktop_globe_cleanup = { destroyed: 0 };
      const destroy = viewer.destroy.bind(viewer);
      viewer.destroy = () => { destroy(); state.destroyed++; };
      for(let step = 1; step <= 30; step++) view.map_view.setCesiumView(40 + step / 10, 20, 1000, 0, -45);
      const latitude = () => view.Cesium.Math.toDegrees(viewer.camera.positionCartographic.latitude);
      const initial_latitude = latitude();
      const target = view.map_view.addCesiumEntity({ position: view.Cesium.Cartesian3.fromDegrees(20, 35),
        point: { pixelSize: 8 } });
      await new Promise(resolve => view.requestAnimationFrame(resolve));
      const flights = [];
      const outcomes = state.outcomes = [];
      const fly_to = viewer.flyTo.bind(viewer);
      viewer.flyTo = target => {
        const index = outcomes.push('pending') - 1;
        const flight = fly_to(target);
        void flight.then(completed => { outcomes[index] = completed; });
        return flight;
      };
      const fly_to_sphere = viewer.camera.flyToBoundingSphere.bind(viewer.camera);
      viewer.camera.flyToBoundingSphere = (...args) => {
        flights.push(latitude());
        return fly_to_sphere(...args);
      };
      view.map_view.flyToCesium(target);
      view.map_view.setCesiumView(44, 20, 1000, 0, -45);
      const post_render = () => new Promise(resolve => {
        const remove = viewer.scene.postRender.addEventListener(() => { remove(); resolve(); });
      });
      await post_render();
      await post_render();
      const latest = { latitude: latitude(), flights: flights.length };
      view.map_view.flyToCesium(target);
      await post_render();
      await post_render();
      const started = flights.length;
      view.map_view.flyToCesium(target);
      view.map_view.setCesiumView(45, 20, 1000, 0, -45);
      await post_render();
      await post_render();
      const result = { live: !viewer.isDestroyed(), initial_latitude, latest, started,
        flights: flights.length, outcomes: outcomes.slice() };
      view.map_view.flyToCesium(new Promise(resolve => { state.release = () => resolve(target); }));
      return result;
    }, id);
    assert.equal(initialized.live, true);
    assert.ok(Math.abs(initialized.initial_latitude - 43) < 0.001, 'Cesium camera missed the latest latitude');
    assert.equal(initialized.latest.flights, 0, 'A superseded Cesium flight started after the camera update');
    assert.ok(Math.abs(initialized.latest.latitude - 44) < 0.001, 'Cesium moved away from the latest latitude');
    assert.equal(initialized.started, 1, 'A subsequent Cesium flight should still start');
    assert.equal(initialized.flights, 1, 'The final queued flight should not start');
    assert.deepEqual(initialized.outcomes, [false, false, false], 'Every superseded flight should settle');
    assert.equal(await gui_desktop.sandbox.evaluate(id => jsl.inter.windows.closeWindow(id), id), true);
    await gui_desktop.sandbox.waitFor(() => desktop_globe_cleanup.destroyed === 1, 'Cesium viewer destroyed', 5000);
    const close_outcome = await gui_desktop.sandbox.evaluate(async () => {
      const state = desktop_globe_cleanup;
      state.release();
      await new Promise(resolve => setTimeout(resolve, 0));
      return state.outcomes[3];
    });
    assert.equal(close_outcome, false, 'Closing the viewer should cancel and settle its queued flight');
  } finally {
    await gui_desktop.sandbox.evaluate(id => {
      jsl.inter.windows.closeWindow(id);
      delete globalThis.desktop_globe_cleanup;
    }, id);
  }
}, { tags: ['gui', 'electron', 'integration', 'geography'], timeout_ms: 35000 });
