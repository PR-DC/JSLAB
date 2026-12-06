/**
 * @file Browser reference transport and cleanup tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require("../../other-shared/tester");
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
tests.add('Web cancels native frame and idle handles independently across managed windows', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const gate = fixtures['browser-scheduler-completion-gate'];
  const ids = await command.runWorkspaceTest({
    name: 'open two real browser scheduler windows', return_value: true,
    fun: async function(assert) {
      const ids = [openWindow('blank.html'), openWindow('blank.html')];
      try {
        const windows = ids.map(id => getWindow(id));
        for(const [index, view] of windows.entries()) {
          assert.equal(await view.ready, true);
          await view.setSize(340, 230);
          await view.setPos(20 + index * 370, 20);
        }
        return ids;
      } catch(error) {
        for(const id of ids) await closeWindow(id);
        throw error;
      }
    }
  }, assert);
  try {
    await gate.holdWindows(ids);
    await command.runWorkspaceTest({
      name: 'schedule actual overlapping native handles for a frame, an idle callback, and a peer frame',
      fun: function(assert, ids) {
        const [first, peer] = ids.map(id => getWindow(id).context);
        const { callbacks, scheduled } = jsl.inter.execution.remote_ui;
        const state = globalThis.gui_native_callback_handles = { first, peer, calls: [], baseline: [callbacks.size, scheduled.size] };
        state.firstFrame = first.requestAnimationFrame.call(first, timestamp => state.calls.push(['first', timestamp]));
        state.firstIdle = first.requestIdleCallback(() => state.calls.push(['cancelled idle']), { timeout: 80 });
        state.peerFrame = peer.requestAnimationFrame.apply(peer, [() => state.calls.push(['cancelled peer'])]);
        assert.equal(state.firstIdle, state.firstFrame, 'the native idle and frame handles overlap');
        assert.equal(state.peerFrame, state.firstFrame, 'the two native frame handles overlap');
      }
    }, assert, ids);
    await gate.wait(3);
    await command.runWorkspaceTest({
      name: 'cancel the idle callback and the peer frame after their native completions have been held',
      fun: function() {
        const { first, peer, firstIdle, peerFrame } = gui_native_callback_handles;
        first.cancelIdleCallback(firstIdle);
        peer.cancelAnimationFrame(peerFrame);
      }
    }, assert);
    await gate.release();
    await command.runWorkspaceTest({
      name: 'verify only the uncancelled frame runs and schedule an idle callback to complete normally',
      fun: async function(assert) {
        const { first, calls, baseline } = gui_native_callback_handles;
        const bridge = jsl.inter.execution.remote_ui;
        await assert.waitFor(() => bridge.scheduled.size === baseline[1], 'the live frame is delivered and released');
        assert.equal(calls.length, 1);
        assert.equal(calls[0][0], 'first');
        assert.ok(Number.isFinite(calls[0][1]));
        assert.equal(bridge.callbacks.size, baseline[0]);
        first.requestIdleCallback(deadline => calls.push(['idle', typeof deadline.didTimeout, deadline.timeRemaining()]), { timeout: 80 });
      }
    }, assert);
    await gate.wait(1);
    await gate.release();
    await command.runWorkspaceTest({
      name: 'check the real idle deadline and queue both callback types for workspace interruption',
      fun: async function(assert) {
        const { peer, calls } = gui_native_callback_handles;
        await assert.waitFor(() => calls.length === 2, 'the uncancelled idle callback is delivered');
        assert.equal(calls[1][0], 'idle');
        assert.equal(calls[1][1], 'boolean');
        assert.ok(Number.isFinite(calls[1][2]) && calls[1][2] >= 0);
        peer.requestAnimationFrame(() => calls.push(['interrupted frame']));
        peer.requestIdleCallback(() => calls.push(['interrupted idle']), { timeout: 80 });
      }
    }, assert);
    await gate.wait(2);
    const marker = 'browser-scheduler-interrupt-ready';
    await command.submitCommand(main, 'disp(' + JSON.stringify(marker) + '); while(true) {}');
    await command.interruptAtOutput(main, marker);
    await gate.release();
    await command.runWorkspaceTest({
      name: 'verify neither callback runs after workspace interruption',
      fun: function(assert) {
        const { calls, baseline } = gui_native_callback_handles;
        assert.deepEqual(calls.map(([kind]) => kind), ['first', 'idle']);
        assert.equal(jsl.inter.execution.remote_ui.scheduled.size, baseline[1]);
      }
    }, assert);
    assert.equal(await main.evaluate(ids => {
      const { window_manager, worker_debugger } = jslab_web;
      return ids.some(id => worker_debugger.remote.scheduled.has(window_manager.windows.get(String(id)).iframe.contentWindow));
    }, ids), false);
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) {
      await main.evaluate(() => win_main.command_window.code_input.focus());
      await main.press('c', 2);
    }
    await command.runWorkspaceTest({
      name: 'close both scheduler fixture windows',
      fun: async function(_assert, ids) {
        delete globalThis.gui_native_callback_handles;
        for(const id of ids) if(jsl.inter.windows.open_windows[id]) await closeWindow(id);
      }
    }, assert, ids);
  }
}, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-scheduler-completion-gate'], timeout_ms: 45000 });

tests.add('Web listener cleanup preserves independent component registrations after a removal fault', async function(assert, fixtures) {
  const command = PRDC_JSLAB_GUI_TESTER;
  const fault = fixtures['browser-listener-removal-fault'];
  const ids = ['faulty-user-listener', 'other-user-listener', 'first-component-listener', 'second-component-listener'];
  const wid = await command.runWorkspaceTest({
    name: 'open real buttons using two workspace and two persistent component registrations',
    return_value: true,
    fun: async function(assert, ids) {
      const wid = openWindow('blank.html');
      try {
        const view = getWindow(wid);
        assert.equal(await view.ready, true);
        const { dom } = view;
        const buttons = ids.map(id => {
          const button = dom.createElement('button');
          button.id = id;
          button.textContent = id;
          dom.body.appendChild(button);
          return button;
        });
        const state = globalThis.gui_web_listener_cleanup = { calls: [], baseline: jsl.inter.execution.remote_ui.component_callbacks.size };
        const callback = event => state.calls.push(event.target.id);
        buttons[0].addEventListener('click', callback);
        buttons[1].addEventListener('click', callback);
        state.first = jsl.inter.env._bindUIEvent(buttons[2], 'click', callback);
        state.second = jsl.inter.env._bindUIEvent(buttons[3], 'click', callback);
        return wid;
      } catch(error) {
        await closeWindow(wid);
        delete globalThis.gui_web_listener_cleanup;
        throw error;
      }
    }
  }, assert, ids);
  try {
    await command.withManagedWindow(wid, undefined, async surface => {
      const clickAll = async () => {
        for(const id of ids) await surface.click('#' + id);
      };
      await clickAll();
      await fault.failOnce(wid, '#' + ids[0], 'click');
      await command.runWorkspaceTest({
        name: 'clear workspace listeners while one real browser removal fails',
        fun: async function(assert, ids) {
          const { calls, baseline, first } = gui_web_listener_cleanup;
          const { component_callbacks, listener_leases } = jsl.inter.execution.remote_ui;
          await assert.waitFor(() => calls.length === ids.length, 'each button delivers its original callback');
          assert.deepEqual(calls, ids);
          assert.throws(() => jsl.clearEventListeners(), /Browser listener removal failed/);
          assert.equal(listener_leases.size, 0);
          assert.equal(component_callbacks.size, baseline + 2);
          first();
          assert.equal(component_callbacks.size, baseline + 1);
        }
      }, assert, ids);
      assert.equal(await fault.failed(), true);
      await clickAll();
      await command.runWorkspaceTest({
        name: 'check only the surviving component callback fires and release it',
        fun: async function(assert, ids) {
          const { calls, second, baseline } = gui_web_listener_cleanup;
          await assert.waitFor(() => calls.length === ids.length + 1, 'the surviving component receives its click');
          assert.deepEqual(calls, [...ids, ids.at(-1)]);
          second();
          assert.equal(jsl.inter.execution.remote_ui.component_callbacks.size, baseline);
        }
      }, assert, ids);
      assert.equal(await surface.evaluate(() => [...parent.jslab_web.worker_debugger.remote.listeners]
        .some(entry => entry.target.deref()?.ownerDocument === document)), false);
    });
  } finally {
    await command.runWorkspaceTest({
      name: 'close the listener ownership fixture',
      fun: async function(_assert, wid) {
        const state = globalThis.gui_web_listener_cleanup;
        state?.first?.();
        state?.second?.();
        delete globalThis.gui_web_listener_cleanup;
        if(jsl.inter.windows.open_windows[wid]) await closeWindow(wid);
      }
    }, assert, wid);
  }
}, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-listener-removal-fault'], timeout_ms: 35000 });

tests.add('Resetting the Web workspace prevents a late browser result from repopulating its bridge', async function(assert) {
  const { main } = gui_test_app;
  const key = '__jslab_gui_retired_browser_result';
  await main.evaluate(key => {
    const { promise, resolve } = Promise.withResolvers();
    window[key] = { promise, resolve };
  }, key);
  try {
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'hold an actual browser promise in the active workspace',
      fun: function(assert, key) {
        const bridge = jsl.inter.execution.remote_ui;
        const before = bridge.promises.size;
        globalThis.lateBrowserResult = window[key].promise;
        assert.equal(typeof lateBrowserResult.then, 'function');
        assert.equal(bridge.promises.size, before + 1);
      }
    }, assert, key);
    const before = await main.evaluate(key => {
      const host = jslab_web.worker_debugger.remote;
      window[key].host = host;
      return host.objects.size;
    }, key);
    assert.ok(before > 0);
    await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'resetSandbox();');
    await main.waitFor(key => {
      const previous = window[key].host;
      return !win_main.evaluating && jslab_web.worker_debugger?.remote !== previous && previous.objects.size === 0;
    }, 'the sandbox resets and clears its old browser bridge', 20000, key);
    const remaining = await main.evaluate(async key => {
      const { host, promise, resolve } = window[key];
      resolve({ late: true });
      await promise;
      return host.objects.size;
    }, key);
    assert.equal(remaining, 0);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'the replacement workspace can still use the browser bridge',
      fun: function(assert) {
        assert.equal(typeof lateBrowserResult, 'undefined');
        assert.ok(document.querySelector('#command-window-messages'));
      }
    }, assert);
  } finally {
    await main.evaluate(key => delete window[key], key);
  }
}, { tags: ['gui', 'web', 'debugger'], timeout_ms: 50000 });
