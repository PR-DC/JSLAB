/**
 * @file Browser debugger transport and lifecycle tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  tests.add('Web ignores an old evaluation reply and uses the latest real workspace notification', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const observer = fixtures['browser-evaluation-observation'];
    const name = 'gui_web_evaluation_row';
    const key = '__jslab_gui_active_evaluation';
    const row = '#workspace [variable="' + name + '"] .col-2';
    const waitType = type => main.waitFor((row, type) => document.querySelector(row)?.textContent === type,
      'the Web workspace renders a ' + type + ' value', 10000, row, type);
    await main.evaluate(key => { window[key] = Promise.withResolvers(); }, key);
    try {
      await command.runCommand(main, 'void 0;', 'browser-evaluation-observer-ready');
      await observer.start();
      await command.runCommand(main, 'globalThis.' + name + ' = 42;', 'browser-evaluation-first');
      await waitType('number');
      await observer.waitForReplies(1);
      await command.runCommand(main, name + ' = 43;', 'browser-evaluation-same-type');
      await observer.waitForReplies(2);
      assert.deepEqual((await observer.snapshot(name)).notifications, ['number']);
      await command.runCommand(main, name + ' = "current";', 'browser-evaluation-second');
      await waitType('string');
      await observer.waitForReplies(3);

      const marker = 'browser-evaluation-still-running';
      await command.submitCommand(main, 'disp(' + JSON.stringify(marker) + '); await window[' + JSON.stringify(key) + '].promise;');
      await main.waitFor(marker => win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(row => row.textContent.includes(marker)), 'the later evaluation is waiting for its real browser promise', 10000, marker);
      const before = await observer.snapshot(name);
      assert.equal(before.state, 'running');
      assert.equal(before.ids.length, 1);
      assert.ok(!before.ids.includes(before.replies[0].id));
      assert.equal(before.type, 'string');
      assert.equal(before.lastSuccess, true);
      await observer.replay(0);
      assert.deepEqual(await observer.snapshot(name), before);
      assert.equal(await main.evaluate(() => win_main.evaluating), true);
      await waitType('string');

      await main.evaluate(key => window[key].resolve(), key);
      await observer.waitForReplies(4);
      await main.waitFor(() => !win_main.evaluating, 'the real pending evaluation unlocks the Command Window');
      await command.submitCommand(main, 'throw Error("GUI worker evaluation failure keeps the current workspace");');
      await observer.waitForReplies(5);
      await main.waitFor(() => !win_main.evaluating, 'the failed evaluation returns control to the Command Window');
      const final = await observer.snapshot(name);
      assert.equal(final.state, 'idle');
      assert.deepEqual(final.ids, []);
      assert.ok(final.replies.every(reply => reply.usesNotification && !reply.ownsRows));
      assert.deepEqual(final.notifications, ['number', 'string']);
      assert.equal(final.lastSuccess, false);
      assert.equal(final.type, 'string');
      assert.equal(final.lastType, 'string');
      assert.equal(final.reusedRows, true);
      await waitType('string');
      await command.runCommand(main, 'delete globalThis.' + name + ';', 'browser-evaluation-deleted-row');
      await observer.waitForReplies(6);
      await main.waitVisible(row, false);
      const deleted = await observer.snapshot(name);
      assert.deepEqual(deleted.notifications, ['number', 'string', null]);
      assert.equal(deleted.type, null);
      assert.equal(deleted.lastType, null);
    } finally {
      await main.evaluate(key => {
        window[key].resolve();
        delete window[key];
      }, key);
      await command.runCommand(main, 'delete globalThis.' + name + ';', 'browser-evaluation-observer-removed');
    }
  }, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-evaluation-observation'], timeout_ms: 45000,
    expected_command_errors: [/^Error: GUI worker evaluation failure keeps the current workspace(?:\r?\n|$)/] });

  tests.add('Web worker transport failure rejects pending work and the next command starts a fresh worker', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const fault = fixtures['browser-worker-transport-fault'];
    const key = '__jslab_gui_fail_worker_transport';
    const marker = 'browser-transport-evaluation-pending';
    await main.evaluate(key => { window[key] = Promise.withResolvers(); }, key);
    try {
      await command.runCommand(main, 'globalThis.gui_retired_worker_value = 42;', 'browser-transport-fault-ready');
      await fault.arm();
      await command.submitCommand(main, 'disp(' + JSON.stringify(marker) + ');\n' +
        'await window[' + JSON.stringify(key) + '].promise;\n' +
        'await jsl.inter.execution.web_ui.request({ kind: "read-workspace-selection", paths: [] });');
      await main.waitFor(marker => win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(row => row.textContent.includes(marker)), 'the Command Window evaluation waits on its real browser promise', 10000, marker);
      await fault.holdPreview('gui_retired_worker_value');
      await fault.waitForPreview();
      await main.evaluate(key => window[key].resolve(), key);
      const { previewError, ...outcome } = await fault.outcome();
      assert.ok(/GUI worker transport failure.*could not be cloned/i.test(previewError));
      assert.deepEqual(outcome, { uiReplies: ['value', 'failure'], terminations: 1, pending: 0,
        workerRetired: true, closedBridge: true, aborted: true });
      await main.waitFor(() => !win_main.evaluating, 'the failed evaluation releases the visible Command Window');
      await command.runWorkspaceTest({
        name: 'run a command in the fresh worker after the previous transport failed',
        fun: function(assert) {
          assert.equal(typeof gui_retired_worker_value, 'undefined');
          assert.equal(document.getElementById('command-window-messages').id, 'command-window-messages');
        }
      }, assert);
      assert.deepEqual(await fault.retireLatePort(), { released: 1, replaced: true });
    } finally {
      await main.evaluate(key => {
        window[key].resolve();
        delete window[key];
      }, key);
    }
  }, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-worker-transport-fault'], timeout_ms: 45000,
    expected_command_errors: [/GUI media cleanup failure/, /GUI worker transport failure.*could not be cloned/i] });

  tests.add('Web worker initialization failures release readiness and allow the next command to retry', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const fault = fixtures['browser-worker-startup-fault'];
    await command.runCommand(main, 'globalThis.gui_old_worker_startup = 42;', 'browser-startup-fault-ready');
    await fault.arm('clone');
    await command.submitCommand(main, 'resetSandbox();');
    const clone = await fault.outcome();
    assert.ok(/GUI worker startup failure.*could not be cloned/i.test(clone.error));
    assert.deepEqual({ ...clone, error: undefined }, { error: undefined, terminations: 1, pending: 0,
      workerRetired: true, readinessReleased: true });

    await fault.arm('decode');
    await command.submitCommand(main, '41 + 1;');
    assert.deepEqual(await fault.outcome(), { error: 'Could not deserialize a debugger request in the worker.',
      terminations: 1, pending: 0, workerRetired: true, readinessReleased: true });

    await command.runWorkspaceTest({
      name: 'start an ordinary worker and evaluate successfully after both startup failures',
      fun: function(assert) {
        assert.equal(typeof gui_old_worker_startup, 'undefined');
        assert.equal(41 + 1, 42);
        assert.ok(document.getElementById('command-window-messages'));
      }
    }, assert);
    assert.equal(await main.evaluate(() => jslab_web.worker_debugger.state), 'idle');
  }, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-worker-startup-fault'], timeout_ms: 45000,
    expected_command_errors: [/GUI worker startup failure.*could not be cloned/i, /Could not deserialize a debugger request in the worker\./] });

  tests.add('Web closes a real worker figure before a deferred plot acknowledgement arrives', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const gate = fixtures['browser-worker-figure-frame-gate'];
    const fid = 718;
    const handle = 'gui-deferred-worker-plot';
    const marker = 'browser-worker-plot-closed-before-frame';
    try {
      await command.runWorkspaceTest({
        name: 'create a real managed Plotly figure through the Web worker UI queue',
        fun: async function(assert, fid, handle) {
          const ui = jsl.inter.execution.web_ui;
          assert.equal(await ui.request({ kind: 'plot', fid, handle, args: [{ x: [0, 1], y: [1, 2] }, {}] }), true);
        }
      }, assert, fid, handle);
      const wid = await main.evaluate(fid => jslab_web.ui_sandbox_api.jsl.inter.figures.getFigure(fid).wid, fid);
      const selector = '[data-window-id=' + JSON.stringify(String(wid)) + ']';
      await command.withManagedWindow(wid, undefined, surface => surface.waitFor(() => {
        const graph = document.querySelector('.js-plotly-plot');
        return graph?.data?.[0]?.y?.[1] === 2;
      }, 'the worker figure displays the real initial plot'));
      await gate.hold(fid);
      const scenario = command.runWorkspaceTest({
        name: 'queue a plot update and a close in order through the real worker',
        timeout_ms: 20000,
        fun: async function(assert, fid, handle, marker) {
          const ui = jsl.inter.execution.web_ui;
          let updated = false;
          const update = ui.request({ kind: 'plot-method', handle, method: 'update', args: [{ y: [20, 30] }, 0] })
            .then(value => { updated = true; return value; });
          assert.equal(await ui.request({ kind: 'close', fid }), true);
          assert.equal(updated, false);
          disp(marker);
          assert.equal(await update, true);
          assert.equal(ui.pending.size, 0);
        }
      }, assert, fid, handle, marker);
      void scenario.catch(() => {});
      try {
        await gate.wait();
        await main.waitFor(marker => [...document.querySelectorAll('#command-window-messages .data-in')]
          .some(row => row.textContent.includes(marker)), 'the later close completes before the held plot acknowledgement', 10000, marker);
        await main.waitVisible(selector, false);
      } finally {
        await gate.release();
      }
      await scenario;
    } finally {
      if(await main.evaluate(fid => !!jslab_web.ui_sandbox_api.jsl.inter.figures.getFigure(fid), fid)) {
        await command.runWorkspaceTest({
          name: 'close the remaining real worker figure',
          fun: async function(_assert, fid) { await jsl.inter.execution.web_ui.request({ kind: 'close', fid }); }
        }, assert, fid);
      }
    }
  }, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-worker-figure-frame-gate'], timeout_ms: 45000 });

  tests.add('Web propagates debugger settings to a live child and delivers its structured callback error', async function(assert) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const source = [
      'self.onmessage = function guiChildTask(event) {',
      '  let input = event.data;',
      '  const value = input * 2;',
      '  if(input === -1) throw new TypeError("GUI child structured callback error");',
      '  self.postMessage(value);',
      '};',
      'self.postMessage("ready");'
    ].join('\n');
    const originalMode = await main.evaluate(() => jslab_web.worker_debugger.pause_on_exceptions);
    const modeCommand = { none: 'dbclear if error', uncaught: 'dbstop if error', all: 'dbstop if caught error' };
    await command.withEditorScript('gui-worker-settings', source, async (editor, filename, surface) => {
      const breakpoint = surface + ' .jslab-breakpoint-marker';
      try {
        await command.runWorkspaceTest({
          name: 'start an actual Web child worker before changing debugger settings',
          fun: async function(assert, filename) {
            const state = globalThis.gui_child_debugger_settings = { messages: [] };
            state.child = new Worker(filename, { name: 'GUI settings child' });
            state.child.onmessage = event => state.messages.push(event.data);
            state.child.onerror = event => { state.error = event.error.jslab_error_details; };
            await assert.waitFor(() => state.messages.includes('ready'), 'the actual child worker starts');
          }
        }, assert, filename);
        const targetId = await main.waitFor(() => [...jslab_web.worker_debugger.targets]
          .find(([, child]) => child.name === 'GUI settings child' && child.state === 'idle')?.[0], 'the child debugger target becomes idle');
        const line = await editor.waitFor(surface => {
          const number = [...document.querySelectorAll(surface + ' .CodeMirror-linenumber')].find(node => node.textContent === '3');
          if(!number) return;
          number.dataset.guiChildBreakpoint = 'true';
          return surface + ' [data-gui-child-breakpoint]';
        }, 'the Editor renders the child source breakpoint line', 10000, surface);
        await editor.click(line);
        await editor.waitVisible(breakpoint);
        await command.submitCommand(main, 'dbstop if caught error');
        await main.waitFor((id, path) => {
          const child = jslab_web.worker_debugger.targets.get(id);
          return child.pause_on_exceptions === 'all' && child.breakpoints.get(path + ':3')?.enabled === true;
        }, 'breakpoint and exception mode reach the existing child debugger', 10000, targetId, filename);

        await command.runCommand(main, 'gui_child_debugger_settings.child.postMessage(21);', 'browser-child-settings-message-sent');
        await main.waitFor((id, path) => win_main.debug_paused && win_main.debugger.state.selected_target === id &&
          win_main.debugger.state.frames.some(frame => frame.path === path && frame.line === 3),
        'the child worker hits the breakpoint installed after it started', 10000, targetId, filename);
        if(await editor.evaluate(() => document.getElementById('editor-debugger-pane').hidden)) {
          await editor.click('#editor-more-icon');
          await editor.click('#editor-debugger-open');
        }
        await editor.waitVisible('#editor-debugger-pane');
        const lines = await command.captureCommandOutput(async lines => {
          await command.submitCommand(main, 'input', { paused: true });
          await assert.waitFor(() => lines.includes('21'), 'the Command Window reads the paused child local');
        });
        assert.ok(lines.includes('21'));
        await command.captureCommandOutput(async lines => {
          await command.submitCommand(main, 'input = 22', { paused: true });
          await assert.waitFor(() => lines.includes('22'), 'the Command Window updates the paused child local');
        });
        await command.submitCommand(main, 'dbcont', { paused: true });
        await main.waitFor(() => !win_main.debug_paused && !win_main.evaluating, 'the child resumes its task');

        await command.submitCommand(main, 'dbclear in ' + JSON.stringify(filename) + ' at 3');
        await command.submitCommand(main, 'dbclear if error');
        await main.waitFor((id, path) => {
          const child = jslab_web.worker_debugger.targets.get(id);
          return child.pause_on_exceptions === 'none' && !child.breakpoints.has(path + ':3');
        }, 'removing the breakpoint and clearing exception mode reach the child', 10000, targetId, filename);
        await command.runWorkspaceTest({
          name: 'inspect the result and structured callback error delivered by the child',
          fun: async function(assert, filename) {
            const state = gui_child_debugger_settings;
            await assert.waitFor(() => state.messages.includes(44), 'the resumed child uses the edited local');
            state.child.postMessage(-1);
            const error = await assert.waitFor(() => state.error, 'the real child callback reports structured source details');
            assert.equal(error.name, 'TypeError');
            assert.equal(error.message, 'GUI child structured callback error');
            assert.equal(error.location.path, filename);
            assert.equal(error.location.line, 4);
            assert.ok(error.location.column > 0);
          }
        }, assert, filename);
      } finally {
        if(await main.evaluate(() => win_main.evaluating || win_main.debug_paused)) {
          await main.evaluate(() => { win_main.platform.host.send('SandboxWindow', 'interrupt-execution', true); });
          await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the child debugger scenario is idle');
        }
        await command.runCommand(main, 'globalThis.gui_child_debugger_settings?.child.terminate(); delete globalThis.gui_child_debugger_settings;',
          'browser-child-debugger-settings-removed');
        await command.submitCommand(main, 'dbclear in ' + JSON.stringify(filename) + ' at 3');
        await command.submitCommand(main, modeCommand[originalMode]);
      }
    });
  }, { tags: ['gui', 'web', 'debugger'], timeout_ms: 65000,
    expected_command_errors: [/^TypeError: GUI child structured callback error(?:\r?\n|$)/] });

  tests.add('Web closes transferred ports when a child transport fails or its destination has retired', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const transport = fixtures['child-port-transport-fault'];
    const name = 'GUI child port transport';
    const source = [
      'self.onmessage = ({ data, ports }) => { ports[0].postMessage(data.kind); ports[0].close(); };',
      'self.postMessage("ready");'
    ].join('\n');
    try {
      await command.runWorkspaceTest({ name: 'deliver a port through an actual child worker', fun: async function(assert, source, name) {
        const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        const worker = new Worker(url, { name });
        const state = globalThis.gui_child_port_transport = { url, worker, channels: [], closes: {} };
        worker.onmessage = ({ data }) => { state.ready = data === 'ready'; };
        worker.onerror = ({ message }) => { state.error = message; };
        state.send = kind => {
          const channel = new MessageChannel();
          state.channels.push(channel);
          state.closes[kind] = 0;
          channel.port1.addEventListener('close', () => { state.closes[kind]++; });
          channel.port1.onmessage = ({ data }) => { state.reply = data; };
          worker.postMessage({ kind, port: channel.port2 }, [channel.port2]);
        };
        await assert.waitFor(() => state.ready, 'the actual child worker starts');
        state.send('normal');
        await assert.waitFor(() => state.reply === 'normal', 'the live child replies through the transferred port');
      } }, assert, source, name);
      await transport.arm(name);
      await command.runCommand(main, 'gui_child_port_transport.send("hold");', 'gui-child-port-held');
      await transport.waitForTransfer();
      await command.runWorkspaceTest({ name: 'observe the native clone failure and peer closure', fun: async function(assert) {
        const state = gui_child_port_transport;
        state.send('fail');
        await assert.waitFor(() => state.error && state.closes.fail === 1, 'the failed delivery reports an error and closes its peer');
        assert.ok(/GUI child port transport failure.*could not be cloned/i.test(state.error));
        assert.equal(state.closes.hold, 0);
        assert.equal(state.reply, 'normal');
      } }, assert);
      assert.equal(await transport.retired(), true);
      await transport.release();
      await command.runWorkspaceTest({ name: 'observe peer closure after late delivery to the retired child', fun: async function(assert) {
        const state = gui_child_port_transport;
        await assert.waitFor(() => state.closes.hold === 1, 'the late transfer closes its peer port');
        assert.equal(state.reply, 'normal');
      } }, assert);
    } finally {
      await command.runCommand(main, `if(globalThis.gui_child_port_transport) {
        const { worker, channels, url } = gui_child_port_transport;
        worker.terminate();
        for(const { port1, port2 } of channels) { port1.close(); port2.close(); }
        URL.revokeObjectURL(url);
        delete globalThis.gui_child_port_transport;
      }`, 'gui-child-port-transport-cleaned');
    }
  }, { tags: ['gui', 'web', 'workers'], gui_overrides: ['child-port-transport-fault'], timeout_ms: 45000 });
}

exports.MODULE_TESTS = tests;
