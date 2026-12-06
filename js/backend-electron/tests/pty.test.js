/**
 * @file Native PTY lifecycle scenarios in the visible Electron Terminal
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_desktop) {
  const { PRDC_JSLAB_GUI_TESTER: command } = require('../../../tester/gui/gui-test-lifecycle');
  const options = { tags: ['gui', 'native-pty-lifecycle'], gui_requires: ['windows-pty'], timeout_ms: 45000 };
  const sessions = surface => surface.evaluate(() => require('electron').ipcRenderer.sendSync('sync-message', 'pty', { action: 'listSessions' }));
  const isGone = pid => {
    try {
      process.kill(pid, 0);
      return false;
    } catch(error) {
      if(error.code !== 'ESRCH') throw error;
      return true;
    }
  };

  tests.add('Electron terminates all shells owned by a visible Terminal without reusing session IDs', async function(assert) {
    const { main } = gui_desktop;
    await command.withSystemTerminal(assert, 'JSLAB PTY session ownership', async surface => {
      const extra = await surface.evaluate(() => win_terminal.platform.createShell(win_terminal.terminal_options, { cols: 80, rows: 24 }));
      assert.ok(extra > 0);
      const active = await assert.waitFor(async () => {
        const owned = await sessions(surface);
        return owned.length === 2 && owned.every(item => item.pid > 0) && owned;
      }, 'both real shells publish their process IDs');
      assert.ok(active.some(session => session.id === extra));
      await command.runWorkspaceTest({
        name: 'reject foreign shell operations through the live Command Window IPC',
        fun: function(assert, id) {
          const { env } = jsl.inter;
          assert.deepEqual(env.sendPty('listSessions'), []);
          assert.equal(env.sendPty('killAll'), 0);
          assert.equal(env.sendPty('write', { id, buffer: Buffer.from('foreign').toString('base64') }), false);
          assert.equal(env.sendPty('resize', { id, cols: 90, rows: 30 }), false);
          assert.equal(env.sendPty('kill', { id }), false);
          assert.equal(env.sendPty('_dispose', { id }), false);
          assert.equal(env.sendPty('write', null), false);
        }
      }, assert, extra);
      assert.deepEqual(await sessions(surface), active);
      assert.equal(await surface.evaluate(() => require('electron').ipcRenderer.sendSync('sync-message', 'pty', { action: 'killAll' })), 2);
      assert.deepEqual(await sessions(surface), []);
      await assert.waitFor(() => active.every(session => isGone(session.pid)), 'both terminated shell processes exit', 8000);
      await command.runCommand(main, 'gui_scenario_terminal.restart();', 'gui-pty-all-restarted');
      const next = await assert.waitFor(async () => (await sessions(surface)).find(session => session.pid > 0),
        'the visible Terminal starts a replacement shell');
      assert.ok(active.every(previous => next.id > previous.id && next.pid !== previous.pid));
    });
  }, options);

  tests.add('Electron cleans up failed native PTY subscriptions and ignores callbacks from a retired shell', async function(assert, fixtures) {
    const { main } = gui_desktop;
    await command.withSystemTerminal(assert, 'JSLAB PTY subscription recovery', async surface => {
      const boundary = fixtures['native-pty-boundary'](surface);
      await boundary.arm('fail-exit');
      await command.runCommand(main, 'gui_scenario_terminal.restart();', 'gui-pty-failed-subscription');
      let failure;
      try {
        failure = await assert.waitFor(async () => {
          const state = await boundary.state();
          return state.killed === 1 && state;
        }, 'the actual shell is killed when the exit subscription fails');
      } catch(error) {
        throw new Error(error.message + '\n' + JSON.stringify({ state: await boundary.state(), sessions: await sessions(surface) }),
          { cause: error });
      }
      assert.deepEqual(failure.released, ['data']);
      assert.equal(failure.conpty, true);
      assert.deepEqual(await sessions(surface), []);
      if(failure.pid > 0) await assert.waitFor(() => isGone(failure.pid), 'the failed shell process exits', 8000);

      await boundary.arm('observe');
      await command.runWorkspaceTest({
        name: 'start the replacement shell from the visible Terminal',
        fun: async function(assert) {
          const view = gui_scenario_terminal;
          view.writeln('echo GUI_PTY_%OS%_RECOVERED');
          assert.ok(await view.waitFor('GUI_PTY_Windows_NT_RECOVERED', 8000));
        }
      }, assert);
      const [previous] = await sessions(surface);
      assert.ok(previous?.pid > 0);
      await command.runCommand(main, 'gui_scenario_terminal.restart();', 'gui-pty-replace-observed-shell');
      const next = await assert.waitFor(async () => (await sessions(surface)).find(session => session.id > previous.id && session.pid > 0),
        'the next real shell starts');
      assert.deepEqual((await boundary.state()).released, ['data', 'exit']);
      await boundary.deliverRetired();
      await command.runWorkspaceTest({
        name: 'only the current shell can publish Terminal output',
        fun: async function(assert) {
          const view = gui_scenario_terminal;
          view.writeln('echo GUI_PTY_%OS%_CURRENT');
          assert.ok(await view.waitFor('GUI_PTY_Windows_NT_CURRENT', 8000));
          assert.equal(view.read().includes('GUI_STALE_PTY_OUTPUT'), false);
          assert.equal(view.status().running, true);
        }
      }, assert);
      assert.deepEqual(await sessions(surface), [next]);
      await assert.waitFor(() => isGone(previous.pid), 'the retired shell process is gone', 8000);
    });
  }, { ...options, gui_overrides: ['native-pty-boundary'] });

  tests.add('Electron retires a real PTY if its Terminal navigates or retires during shell startup', async function(assert, fixtures) {
    const { main } = gui_desktop;
    await command.withSystemTerminal(assert, 'JSLAB PTY startup retirement', async surface => {
      const boundary = fixtures['native-pty-boundary'](surface);
      for(const [mode, expected] of [['navigate-at-spawn', []], ['retire-at-subscribe', ['data']]]) {
        await boundary.arm(mode);
        await command.runCommand(main, 'gui_scenario_terminal.restart();', 'gui-pty-startup-owner-change-' + mode);
        const retired = await assert.waitFor(async () => {
          const state = await boundary.state();
          return state.killed === 1 && state;
        }, 'the native shell is stopped at the ' + mode + ' boundary');
        assert.deepEqual(retired.subscribed, expected);
        assert.deepEqual(retired.released, expected);
        assert.deepEqual(await sessions(surface), []);
        if(retired.pid > 0) await assert.waitFor(() => isGone(retired.pid), 'the retired startup shell exits', 8000);
        await surface.send('Page.reload');
        await surface.waitFor(() => globalThis.win_terminal?.pty_id != null, 'reloading the visible Terminal starts a real replacement');
        assert.equal((await sessions(surface)).length, 1);
      }
    });
  }, { ...options, gui_overrides: ['native-pty-boundary'] });

  tests.add('Electron releases the shell if its Terminal renderer is destroyed during output delivery', async function(assert, fixtures) {
    const { main } = gui_desktop;
    await command.withSystemTerminal(assert, 'JSLAB PTY output retirement', async surface => {
      const shell = await assert.waitFor(async () => (await sessions(surface)).find(session => session.pid > 0),
        'the visible Terminal owns a real shell');
      await fixtures['native-pty-boundary'](surface).arm('retire-on-output');
      await command.runCommand(main, 'gui_scenario_terminal.writeln("echo GUI_PTY_RETIRE_DURING_OUTPUT");',
        'gui-pty-output-dispatched');
      await assert.waitFor(() => surface.socket.readyState === WebSocket.CLOSED && isGone(shell.pid),
        'the native renderer and its shell retire during output delivery', 10000);
      await command.runWorkspaceTest({
        name: 'the Workspace retires the Terminal handle and remains usable',
        fun: async function(assert) {
          await assert.waitFor(() => !gui_scenario_terminal.isOpen(), 'the destroyed Terminal handle closes');
          assert.equal(gui_scenario_terminal.writeln('echo GUI_DEAD_SHELL'), false);
        }
      }, assert);
    });
  }, { ...options, gui_overrides: ['native-pty-boundary'] });
}
