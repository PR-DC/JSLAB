/**
 * @file Actual Electron renderer/IPC/settings/file integration scenarios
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
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.gui_desktop) {
  exports.MODULE_TESTS = tests;
  return;
}

tests.add('desktop startup keeps Electron diagnostics out of the Command Window', async function(assert) {
  const { main, sandbox } = gui_desktop;
  await require('node:timers/promises').setTimeout(3000);
  const output = await main.evaluate(() =>
    document.getElementById('command-window-messages').textContent);
  assert.ok(output.includes('JSLAB'));
  const startup_diagnostics =
    /Electron Security Warning \(Insecure Content-Security-Policy\)|The vm module of Node\.js is deprecated in the renderer process|SourceMapConsumer\.initialize is a no-op/g;
  assert.deepEqual(output.match(startup_diagnostics) || [], []);
  const warnings = [
    'Script warning after startup',
    'Electron Security Warning (Insecure Content-Security-Policy) written by a user script'
  ];
  await sandbox.evaluate(messages => messages.forEach(message => console.warn(message)), warnings);
  await main.waitFor(messages => {
    const entries = [...document.querySelectorAll('#command-window-messages .warn')];
    return messages.every(message => entries.some(entry => entry.textContent.includes(message)));
  }, 'script warnings, including text resembling an Electron diagnostic', 2000, warnings);
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 15000 });

tests.add('desktop console clear shortcut releases sandbox object handles', async function(assert) {
  const { main, sandbox } = gui_desktop;
  const id = await sandbox.evaluate(() => jsl.inter.format._consoleValue({ retained: true }).object_id);
  assert.equal(await sandbox.evaluate(id => jsl.inter.format._consoleProperties(id).success, id), true);
  const handled = await main.evaluate(() => {
    const event = new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true, cancelable: true });
    win_main.command_window.code_input.getInputField().dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(handled, true);
  await sandbox.waitFor(id => !jsl.inter.format._consoleProperties(id).success, 'expired console object', 2000, id);
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 15000 });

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

tests.add('desktop connects and disconnects MCP from Settings without restarting the workspace', async function(assert) {
  const { PRDC_JSLAB_BRIDGE_CLIENT } = require('../../mcp/bridge-client');
  const bridge = new PRDC_JSLAB_BRIDGE_CLIENT({ pid: gui_desktop_pid });
  const { main, sandbox } = gui_desktop;
  assert.equal((await bridge.listSessions()).some(session => session.pid === gui_desktop_pid), false);
  await sandbox.evaluate(() => { jsl.context.mcp_sharing_fixture = 41; });
  try {
    await main.evaluate(() => document.getElementById('settings-menu').click());
    await main.waitFor(() => !document.getElementById('mcp-sharing-toggle').disabled, 'MCP sharing is off');
    assert.equal(await main.evaluate(() => document.querySelector('#mcp-sharing-toggle str').getAttribute('sid')), '634');
    assert.equal(await main.evaluate(() => document.getElementById('mcp-sharing-error').hidden), true);
    await main.evaluate(() => {
      const host = win_main.platform.host;
      const invoke = host.invoke;
      host.invoke = function(channel, ...args) {
        if(channel === 'JSLAB_MCP_SHARING' && args[0] === true) {
          host.invoke = invoke;
          return Promise.reject(Error('MCP startup failure fixture'));
        }
        return Reflect.apply(invoke, host, [channel, ...args]);
      };
      document.getElementById('mcp-sharing-toggle').click();
    });
    await main.waitFor(() => !document.getElementById('mcp-sharing-error').hidden &&
      !document.getElementById('mcp-sharing-toggle').disabled, 'MCP failure permits a retry');
    assert.equal((await bridge.listSessions()).some(session => session.pid === gui_desktop_pid), false);
    await main.evaluate(() => document.getElementById('mcp-sharing-toggle').click());
    await main.waitFor(() => document.querySelector('#mcp-sharing-toggle str').getAttribute('sid') === '635',
      'MCP sharing is on');
    assert.equal((await bridge.listSessions()).some(session => session.pid === gui_desktop_pid), true);
    assert.equal(await main.evaluate(() => document.getElementById('mcp-sharing-error').hidden), true);
    const result = await bridge.call('evaluate_code', { code: 'mcp_sharing_fixture + 1' });
    assert.ok(result.result?.success, JSON.stringify(result.result?.error));
    assert.equal(result.result.value.preview, '42');
    await main.evaluate(() => document.getElementById('mcp-sharing-toggle').click());
    await main.waitFor(() => document.querySelector('#mcp-sharing-toggle str').getAttribute('sid') === '634',
      'MCP sharing is off again');
    assert.equal((await bridge.listSessions()).some(session => session.pid === gui_desktop_pid), false);
    assert.equal(await sandbox.evaluate(() => jsl.context.mcp_sharing_fixture), 41);
    await main.evaluate(() => document.getElementById('mcp-sharing-toggle').click());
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
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 30000 });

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

tests.add('desktop command button updates actual sandbox workspace and history via IPC', async function(assert) {
  await gui_desktop.main.evaluate(() => {
    win_main.command_window.code_input.setValue('var gui_desktop_value = 31;');
    document.getElementById('command-window-input-submit-cont').click();
  });
  await gui_desktop.main.waitFor(() => !win_main.evaluating && document.getElementById('workspace').textContent.includes('gui_desktop_value'), 'sandbox IPC result');
  assert.equal(await gui_desktop.main.evaluate(() => win_main.command_history.history.includes('var gui_desktop_value = 31;')), true);
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 30000 });

tests.add('desktop activity counters reset after a command fails', async function(assert) {
  const { main, sandbox } = gui_desktop;
  await main.evaluate(() => {
    win_main.command_window.code_input.setValue('void setInterval(() => {}, 10000);');
    document.getElementById('command-window-input-submit-cont').click();
  });
  await main.waitFor(() => !win_main.evaluating &&
    document.getElementById('sandbox-intervals-num').textContent === '1', 'active interval');
  await main.evaluate(() => {
    win_main.command_window.code_input.setValue('throw "activity cleanup probe";');
    document.getElementById('command-window-input-submit-cont').click();
  });
  await main.waitFor(() => !win_main.evaluating &&
    document.getElementById('command-window-messages').textContent.includes('activity cleanup probe'),
    'command failure');
  assert.equal(await sandbox.evaluate(() => jsl.started_intervals.size), 0);
  await main.waitFor(() => document.getElementById('sandbox-intervals-num').textContent === '0',
    'released interval count', 2000);
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 15000,
  expected_command_errors: [/^ThrownValue: activity cleanup probe\n/] });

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
    const trace_events = sandbox.events.length;
    await sandbox.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReturnAsStream' });
    let during;
    try {
      during = await sample();
    } finally {
      await sandbox.send('Tracing.end');
      let complete;
      const deadline = Date.now() + 5000;
      while(!complete && Date.now() < deadline) {
        complete = sandbox.events.slice(trace_events).find(event => event.method === 'Tracing.tracingComplete');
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

tests.add('desktop editor opens through IPC, saves to disk and runs through the sandbox', async function(assert) {
  var filename = path.join(gui_desktop_profile, 'gui-integration.jsl');
  fs.writeFileSync(filename, '');
  await gui_desktop.main.evaluate(filename => {
    ipcRenderer.send('EditorWindow', 'open-script', [filename]);
  }, filename);
  await gui_desktop.editor.waitFor(() => win_editor.script_manager.scripts.some(script => script.path && script.path.endsWith('gui-integration.jsl')), 'editor IPC file opening');
  await gui_desktop.editor.evaluate(() => {
    var script = win_editor.script_manager.getScriptByTab(win_editor.script_manager.active_tab)[0];
    script.code_editor.setValue('var gui_desktop_file_value = 47;');
    document.getElementById('save-menu').click();
  });
  assert.equal(fs.readFileSync(filename, 'utf8'), 'var gui_desktop_file_value = 47;');
  await gui_desktop.editor.evaluate(() => {
    document.getElementById('run-menu').click();
  });
  await gui_desktop.main.waitFor(() => $('#script-path-container').is(':visible') || document.getElementById('workspace').textContent.includes('gui_desktop_file_value'), 'script directory prompt or result');
  await gui_desktop.main.evaluate(() => {
    if($('#script-path-container').is(':visible')) {
      document.getElementById('script-path-dialog-run').click();
    }
  });
  await gui_desktop.main.waitFor(() => !win_main.evaluating && document.getElementById('workspace').textContent.includes('gui_desktop_file_value'), 'file run IPC result');
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 30000 });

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
  var command = await gui_desktop.sandbox.evaluate(() => {
    globalThis.gui_controlled_terminal = terminal('Controlled Terminal');
    gui_controlled_terminal.writeln('echo CONTROLLED_TERMINAL').setName('Renamed Terminal');
    gui_primary_terminal.focus();
    return {
      id: gui_controlled_terminal.id,
      open: gui_controlled_terminal.isOpen(),
      no_ans: jsl.no_ans,
      ignore_output: jsl.ignore_output
    };
  });
  assert.equal(Number.isInteger(command.id), true);
  assert.equal(command.open, true);
  assert.equal(command.no_ans, true);
  assert.equal(command.ignore_output, true);
  await gui_desktop.terminal.waitFor(() => document.visibilityState === 'visible', 'visible Terminal window');
  await gui_desktop.sandbox.evaluate(() => {
    gui_primary_terminal.writeln('echo JSLAB_TERMINAL_OK');
    return true;
  });
  await gui_desktop.terminal.waitFor(() => {
    for(var i = 0; i < win_terminal.terminal.buffer.active.length; i++) {
      var line = win_terminal.terminal.buffer.active.getLine(i);
      if(line && line.translateToString(true).trim() === 'JSLAB_TERMINAL_OK') {
        return true;
      }
    }
    return false;
  }, 'CMD output in Terminal');
  var captured = await gui_desktop.sandbox.evaluate(() => ({
    full: gui_primary_terminal.read(),
    fresh: gui_primary_terminal.readNew(),
    status: gui_primary_terminal.status()
  }));
  assert.equal(captured.full.includes('JSLAB_TERMINAL_OK'), true);
  assert.equal(captured.fresh.includes('JSLAB_TERMINAL_OK'), true);
  assert.equal(captured.status.open, true);
  assert.equal(captured.status.running, true);
  assert.equal(await gui_desktop.sandbox.evaluate(async () => {
    gui_primary_terminal.writeln('echo TERMINAL_WAIT_OK');
    return (await gui_primary_terminal.waitFor('TERMINAL_WAIT_OK', 5000)).includes('TERMINAL_WAIT_OK');
  }), true);
  assert.equal(await gui_desktop.sandbox.evaluate(async () => {
    var exit_terminal = terminal('Exit test', { args: ['/d', '/c', 'exit 7'] });
    var event = await exit_terminal.waitForExit(5000);
    var code = event.exitCode;
    exit_terminal.close();
    return code;
  }), 7);
  assert.equal(await gui_desktop.terminal.evaluate(() => win_terminal.pty_id !== null && win_terminal.terminal.cols > 0 && win_terminal.terminal.rows > 0), true);
  assert.deepEqual(await gui_desktop.terminal.evaluate(() => ({
    title: document.title.trim(),
    new_button: !!document.getElementById('terminal-new'),
    clear_button: !!document.getElementById('terminal-clear')
  })), { title: 'Terminal', new_button: false, clear_button: false });
  var terminal_windows = await gui_desktop.main.evaluate(() =>
    ipcRenderer.sendSync('sync-message', 'terminal-window', { action: 'list', data: {} }));
  assert.equal(terminal_windows.length >= 2, true);
  assert.equal(terminal_windows.some(function(entry) {
    return entry.name === 'Renamed Terminal';
  }), true);
  assert.equal(await gui_desktop.sandbox.evaluate(async () => {
    const exit = gui_controlled_terminal.waitForExit(5000);
    const closed = gui_controlled_terminal.close() && (await exit).closed;
    const before = jsl.cleanup_registry.length;
    gui_controlled_terminal.onData(() => {}).onExit(() => {});
    return closed && jsl.cleanup_registry.length === before;
  }), true);
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 30000 });

tests.add('desktop Terminal keeps a bounded transcript and returns only new output after rollover', async function(assert) {
  const { sandbox, terminal } = gui_desktop;
  const limit = 1024 * 1024;
  try {
    await terminal.evaluate(() => {
      const { ipcRenderer } = require('electron');
      const id = win_terminal.terminal_window_id;
      for(let index = 0; index < 280; index++) {
        ipcRenderer.send('TerminalWindowEvent', { id, type: 'data', data: 'x'.repeat(4096) });
      }
      ipcRenderer.send('TerminalWindowEvent', { id, type: 'data', data: 'transcript-end' });
    });
    await sandbox.waitFor(() => gui_primary_terminal.read().endsWith('transcript-end'), 'Terminal transcript burst');
    const initial = await sandbox.evaluate(() => {
      const all = gui_primary_terminal.read();
      return { length: all.length, status: gui_primary_terminal.status().outputLength,
        same: all === gui_primary_terminal.readNew() };
    });
    assert.deepEqual(initial, { length: limit, status: limit, same: true });

    await terminal.evaluate(() => require('electron').ipcRenderer.send('TerminalWindowEvent',
      { id: win_terminal.terminal_window_id, type: 'data', data: 'increment' }));
    await sandbox.waitFor(() => gui_primary_terminal.read().endsWith('increment'), 'Terminal transcript increment');
    assert.deepEqual(await sandbox.evaluate(() => [gui_primary_terminal.readNew(), gui_primary_terminal.readNew()]),
      ['increment', '']);
  } finally {
    await sandbox.evaluate(() => { gui_primary_terminal.clearOutput(); });
  }
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 20000 });

tests.add('reloading the desktop Terminal terminates its old shell and creates a replacement', async function(assert) {
  const terminal = gui_desktop.terminal;
  const marker = path.join(gui_desktop_profile, 'terminal-child.pid');
  const script = "[IO.File]::WriteAllText('" + marker.replaceAll("'", "''") + "', [string]$PID); Start-Sleep -Seconds 40";
  const command = 'powershell.exe -NoProfile -NonInteractive -EncodedCommand ' + Buffer.from(script, 'utf16le').toString('base64');
  await gui_desktop.sandbox.evaluate(command => { gui_primary_terminal.writeln(command); }, command);
  const ready_deadline = Date.now() + 8000;
  let pid = 0;
  while(!pid && Date.now() < ready_deadline) {
    if(fs.existsSync(marker)) pid = Number(fs.readFileSync(marker, 'utf8'));
    if(!pid) await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(Number.isInteger(pid) && pid > 0 && process.kill(pid, 0), 'Expected an active child of the shell.');
  await gui_desktop.sandbox.evaluate(() => {
    globalThis.gui_terminal_reload_exit = gui_primary_terminal.waitForExit(5000)
      .then(event => event, error => ({ error: error.message }));
    return true;
  });
  const previous = await terminal.evaluate(() => ipcRenderer.sendSync('sync-message', 'pty', {
    action: 'listSessions'
  }).find(session => session.id === win_terminal.pty_id));
  assert.ok(previous?.pid > 0);
  await terminal.send('Page.reload');
  await terminal.waitFor(id => typeof win_terminal !== 'undefined' &&
    win_terminal.pty_id !== null && win_terminal.pty_id !== id, 'replacement Terminal PTY', 20000, previous.id);
  const sessions = await terminal.evaluate(() => ipcRenderer.sendSync('sync-message', 'pty', { action: 'listSessions' }));
  assert.equal(sessions.some(session => session.id === previous.id || session.pid === previous.pid), false);
  const shell_exit = await gui_desktop.sandbox.evaluate(() => gui_terminal_reload_exit);
  assert.equal(shell_exit?.type, 'exit', JSON.stringify(shell_exit));
  const deadline = Date.now() + 5000;
  const remaining = new Set([previous.pid, pid]);
  while(remaining.size && Date.now() < deadline) {
    for(const current of remaining) {
      try {
        process.kill(current, 0);
      } catch(error) {
        if(error.code !== 'ESRCH') throw error;
        remaining.delete(current);
      }
    }
    if(remaining.size) await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.deepEqual(Array.from(remaining), []);
}, { tags: ['gui', 'electron', 'integration'], timeout_ms: 30000 });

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


tests.add('Editor debugger pane and open breakpoint dialog switch between every supported language', async function(assert) {
  const strings = require('../../../config/lang.json');
  const editor = await PRDC_JSLAB_MAIN_TESTS_DESKTOP_GUI_INTEGRATION_TEST_HELPER.openDebuggerPane();
  await editor.evaluate(() => win_editor.script_manager.scripts[0].debugger.editCondition('translation-test.jsl', 1));
  try {
    for(const lang of ['en', 'rs', 'rsc']) {
      await editor.evaluate(lang => {
        globalThis.expected_debug_language = lang;
      }, lang);
      await gui_desktop.main.evaluate(lang => {
        $('#settings-container .set-language').val(lang).trigger('change');
      }, lang);
      await editor.waitFor(() => language.lang === expected_debug_language, 'Editor debugger language');
      const ui = await editor.evaluate(() => ({
        heading: document.querySelector('.editor-debugger-title').innerText,
        step: document.querySelector('[data-editor-debug-action="stepOver"]').getAttribute('aria-label'),
        exceptions: document.querySelector('#debugger-exceptions option[value="all"]').textContent,
        save: document.querySelector('.jslab-breakpoint-dialog button').textContent,
        inputs: document.querySelectorAll('#editor-debugger-pane input').length
      }));
      assert.equal(ui.heading, strings[554][lang].toUpperCase());
      assert.equal(ui.step, strings[563][lang]);
      assert.equal(ui.exceptions, strings[560][lang]);
      assert.equal(ui.save, strings[589][lang]);
      assert.equal(ui.inputs, 0);
    }
  } finally {
    await editor.evaluate(() => document.querySelector('.jslab-breakpoint-dialog button:last-child')?.click());
    await gui_desktop.main.evaluate(() => {
      $('#settings-container .set-language').val('en').trigger('change');
    });
  }
}, {tags: ['gui', 'electron', 'integration'], timeout_ms: 30000});

tests.add('Editor bottom split shares locals with Command Window and closing it preserves the pause', async function(assert) {
  const editor = await PRDC_JSLAB_MAIN_TESTS_DESKTOP_GUI_INTEGRATION_TEST_HELPER.openDebuggerPane();
  await gui_desktop.main.evaluate(() => win_main.eval.evalCommand('function windowCaller() { let callerLocal = 12; return windowCallee(); } function windowCallee() { let local = 1; const data = {answer:42}; debugger; return local; } var windowDebugResult = windowCaller();'));
  await gui_desktop.main.waitFor(() => win_main.debug_paused, 'callee pause');
  await editor.waitFor(() => win_editor.debugger_pane.view.state.state === 'paused', 'Editor receives pause');
  await gui_desktop.main.waitFor(() => win_main.workspace.data.some(row => row[0] === 'local' && row[2] === '1'), 'Workspace locals');
  await gui_desktop.main.evaluate(async () => {
    await win_main.debugger.evaluate('inspectVariable("data")');
    globalThis.pausedInspectorCell = [...document.querySelectorAll('.jslab-inspector')].at(-1)?.querySelector('.jslab-inspector-cell-editable');
    if(!pausedInspectorCell) {
      throw Error('Local object missing from existing inspector');
    }
    const original = win_main.command_window.openInspectorInputDialog;
    try {
      win_main.command_window.openInspectorInputDialog = async () => ({values: ['43']});
      await win_main.command_window.editInspectorCell(pausedInspectorCell);
    } finally {
      win_main.command_window.openInspectorInputDialog = original;
    }
  });
  await gui_desktop.main.waitFor(() => document.getElementById('command-window-messages').textContent.includes('43'), 'inspector edit');
  await editor.evaluate(() => {
    const frames = document.getElementById('debugger-frames');
    frames.value = String(win_editor.debugger_pane.view.state.frames.findIndex(frame => frame.name === 'windowCaller'));
    frames.dispatchEvent(new Event('change'));
  });
  await gui_desktop.main.waitFor(() => win_main.workspace.data.some(row => row[0] === 'callerLocal' && row[2] === '12'), 'caller Workspace');
  assert.equal(await gui_desktop.main.evaluate(async () => {
    let rejected = false;
    try {
      await win_main.command_window.editInspectorCell(pausedInspectorCell);
    } catch(error) {
      rejected = true;
    }
    if(!rejected) {
      throw Error('Stale inspector edited a different frame');
    }
    return (await win_main.debugger.command('evaluate_debug_expression', {expression: 'callerLocal', frame_index: win_main.debugger.frame_index})).value.value.value;
  }), 12);
  await gui_desktop.main.evaluate(async () => {
    await win_main.debugger.executeCommand('dbdown');
    await win_main.debugger.evaluate('local = 42');
  });
  await editor.evaluate(() => document.getElementById('editor-debugger-close').click());
  await editor.waitFor(() => !win_editor.debugger_pane.visible, 'pane hidden');
  assert.equal(await gui_desktop.main.evaluate(() => win_main.debug_paused), true);
  await PRDC_JSLAB_MAIN_TESTS_DESKTOP_GUI_INTEGRATION_TEST_HELPER.openDebuggerPane();
  assert.equal(await editor.evaluate(() => win_editor.debugger_pane.view.state.state), 'paused');
  await editor.evaluate(() => document.getElementById('run-menu').click());
  await gui_desktop.main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'continue');
  assert.equal(await gui_desktop.sandbox.evaluate(() => jsl.context.windowDebugResult), 42);
  await gui_desktop.main.evaluate(() => win_main.eval.evalCommand('var afterWindowStop = 3; disp("debug-window-loop-started"); while(true) {}'));
  await gui_desktop.main.waitFor(() => [...document.querySelectorAll('#command-window-messages .data-in')].some(node => node.textContent.includes('debug-window-loop-started')), 'loop assignment');
  assert.equal(await editor.evaluate(() => {
    const event = new KeyboardEvent('keydown', {key: 'c', ctrlKey: true, bubbles: true, cancelable: true});
    document.dispatchEvent(event);
    return event.defaultPrevented;
  }), true);
  await gui_desktop.main.waitFor(() => !win_main.evaluating, 'Editor Ctrl+C');
  assert.equal(await gui_desktop.sandbox.evaluate(() => jsl.context.afterWindowStop), 3);
}, {tags: ['gui', 'electron', 'integration'], timeout_ms: 30000});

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
tests.add('Editor step icons enter a user function and return to its caller', async function(assert) {
  const editor = await PRDC_JSLAB_MAIN_TESTS_DESKTOP_GUI_INTEGRATION_TEST_HELPER.openDebuggerPane();
  const code = 'function editorStepChild() {\n  let nestedLocal = 2;\n  return nestedLocal;\n}\nfunction editorStepParent() {\n  debugger;\n  const answer = editorStepChild();\n  return answer + 1;\n}\nvar editor_step_result = editorStepParent();';
  await gui_desktop.main.evaluate(code => win_main.eval.evalCommand(code), code);
  await gui_desktop.main.waitFor(() => win_main.debug_paused, 'Editor step pause');
  async function step(action) {
    await gui_desktop.main.evaluate(() => {
      globalThis.editor_step_revision = win_main.debugger.state.revision;
    });
    await editor.waitFor(() => !win_editor.debugger_toolbar.busy, 'Editor control ready');
    await editor.evaluate(action => document.querySelector('[data-editor-debug-action="' + action + '"]').click(), action);
    await gui_desktop.main.waitFor(() => win_main.debug_paused && win_main.debugger.state.revision !== editor_step_revision, 'next Editor step');
  }
  await step('stepOver');
  await step('stepInto');
  assert.equal(await gui_desktop.main.evaluate(() => win_main.debugger.state.frames[win_main.debugger.frame_index].name), 'editorStepChild');
  await step('stepOut');
  assert.equal(await gui_desktop.main.evaluate(() => win_main.debugger.state.frames[win_main.debugger.frame_index].name), 'editorStepParent');
  await editor.waitFor(() => !win_editor.debugger_toolbar.busy, 'Editor continue ready');
  await editor.evaluate(() => document.getElementById('run-menu').click());
  await gui_desktop.main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'Editor step completion');
  assert.equal(await gui_desktop.sandbox.evaluate(() => jsl.context.editor_step_result), 3);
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

exports.MODULE_TESTS = tests;
