/**
 * @file System Terminal window controller interaction tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const command = PRDC_JSLAB_GUI_TESTER;
  const options = { tags: ['gui', 'system-terminal-migration'], gui_requires: ['windows-pty'], timeout_ms: 50000 };

  /** Waits for a complete line printed in the real shell's terminal emulator. */
  async function waitForLine(surface, expected) {
    try {
      await surface.waitFor(expected => {
        const buffer = win_terminal.terminal.buffer.active;
        for(let index = 0; index < buffer.length; index++) {
          if(buffer.getLine(index)?.translateToString(true).trim() === expected) return true;
        }
      }, 'the terminal prints ' + expected, 10000, expected);
    } catch(error) {
      const lines = await surface.evaluate(() => {
        const buffer = win_terminal.terminal.buffer.active;
        return Array.from({ length: buffer.length }, (_, index) => buffer.getLine(index)?.translateToString(true).trim())
          .filter(Boolean).slice(-10);
      });
      throw Error(error.message + '\nTerminal output: ' + JSON.stringify(lines));
    }
  }

  /** Reads the native PTY session owned by the attached Terminal renderer. */
  function shellSession(surface) {
    return surface.evaluate(() => {
      const { ipcRenderer } = require('electron');
      return ipcRenderer.sendSync('sync-message', 'pty', { action: 'listSessions' })
        .find(session => session.id === win_terminal.pty_id);
    });
  }

  tests.add('A real System Terminal retries a failed launch once its shell becomes available', async function(assert) {
    const { main } = gui_test_app;
    const title = 'JSLAB terminal startup recovery';
    const renamed = 'JSLAB recovered shell';
    const startupError = await main.evaluate(() => language.currentString(791));
    await command.withWorkspaceDirectory({
      name: 'choose a path where the shell has yet to be installed',
      fun: function(assert, directory) {
        const shell = pathJoin(directory, 'terminal-retry.exe');
        assert.equal(existFile(shell), false);
        return shell;
      },
      workspace_directory: {
        async verify(assert, shell) {
          try {
            const id = await command.runWorkspaceTest({
              name: 'open a named terminal and queue a write before it loads',
              return_value: true,
              fun: function(assert, title, shell) {
                const view = globalThis.gui_recovery_terminal = terminal(title, { shell });
                assert.ok(view.isOpen());
                view.writeln('echo GUI_PTY_MISSING_SHELL');
                return view.id;
              }
            }, assert, title, shell);
            await command.withManagedWindow(id, title, async surface => {
              await surface.waitVisible('.xterm');
              await waitForLine(surface, startupError);
              assert.equal(await shellSession(surface), undefined);
              await command.runWorkspaceTest({
                name: 'make the real shell available and retry through the named terminal',
                fun: async function(assert, shell, renamed) {
                  const view = globalThis.gui_recovery_terminal;
                  await assert.waitFor(() => !view.status().running, 'the first startup attempt has finished');
                  assert.ok(!view.read().includes('GUI_PTY_MISSING_SHELL'));
                  copyFile(process.env.ComSpec || process.env.COMSPEC, shell);
                  assert.ok(existFile(shell));
                  view.setName(renamed).writeln('echo GUI_PTY_RECOVERED');
                }
              }, assert, shell, renamed);
              await waitForLine(surface, 'GUI_PTY_RECOVERED');
              assert.equal(await surface.evaluate(() => document.title), renamed);
              const session = await shellSession(surface);
              assert.ok(Number.isInteger(session?.pid) && session.pid > 0);
              await command.runCommand(main, 'gui_recovery_terminal.focus().writeln("echo GUI_PTY_REUSED");', 'terminal-focus-routed');
              await waitForLine(surface, 'GUI_PTY_REUSED');
              assert.deepEqual(await shellSession(surface), session);
            });
          } finally {
            await command.runCommand(main, 'globalThis.gui_recovery_terminal?.close(); delete globalThis.gui_recovery_terminal;',
              'terminal-startup-window-closed');
          }
        }
      }
    }, assert);
  }, options);

  tests.add('System Terminal closes queued startup work and releases the real shell when restarted or closed', async function(assert) {
    const { main } = gui_test_app;
    const title = 'JSLAB terminal lifecycle test';
    try {
      const id = await command.runWorkspaceTest({
        name: 'close one queued startup and open a separate interactive terminal',
        return_value: true,
        fun: function(assert, title) {
          const early = terminal('JSLAB terminal closed during startup');
          early.writeln('echo GUI_PTY_RETIRED_BEFORE_LOAD');
          assert.equal(early.close(), true);
          assert.equal(early.writeln('echo GUI_PTY_LATE_WRITE'), false);
          const view = globalThis.gui_lifecycle_terminal = terminal(title);
          view.writeln('echo GUI_PTY_CURRENT');
          return view.id;
        }
      }, assert, title);
      await command.withManagedWindow(id, title, async surface => {
        await waitForLine(surface, 'GUI_PTY_CURRENT');
        const first = await shellSession(surface);
        assert.ok(first?.pid > 0);

        await command.runWorkspaceTest({
          name: 'reject access to the Terminal window shell from the Command Window renderer',
          fun: function(assert, id) {
            const { env } = jsl.inter;
            const buffer = Buffer.from('echo GUI_PTY_WRONG_OWNER\r').toString('base64');
            assert.ok(env.sendPty('listSessions').every(session => session.id !== id));
            assert.equal(env.sendPty('write', { id, buffer }), false);
            assert.equal(env.sendPty('resize', { id, cols: 50, rows: 15 }), false);
            assert.equal(env.sendPty('kill', { id }), false);
          }
        }, assert, first.id);
        assert.deepEqual(await shellSession(surface), first);

        const originalCols = await surface.evaluate(() => win_terminal.terminal.cols);
        try {
          await surface.resizeViewport(460, 330);
          await surface.waitFor(cols => win_terminal.terminal.cols !== cols, 'the real Terminal fits the resized window', 5000, originalCols);
          assert.deepEqual(await shellSession(surface), first);
        } finally {
          await surface.restoreViewport();
        }

        await command.runCommand(main, 'gui_lifecycle_terminal.writeln("echo GUI_PTY_FINAL & exit /b 37");', 'terminal-natural-exit');
        await waitForLine(surface, 'GUI_PTY_FINAL');
        await surface.waitFor(() => win_terminal.pty_id === null, 'the shell exits naturally after its final output');
        await command.runWorkspaceTest({
          name: 'the Terminal window keeps the final shell output and its exit code',
          fun: async function(assert) {
            const view = globalThis.gui_lifecycle_terminal;
            await assert.waitFor(() => view.status().exitCode === 37, 'the workspace receives the real shell exit code');
            const { stripVTControlCharacters } = jsl._require('node:util');
            const output = stripVTControlCharacters(view.read());
            assert.ok(output.split(/[\r\n]+/).some(line => line.trim() === 'GUI_PTY_FINAL'), JSON.stringify(output.slice(-500)));
            assert.equal(view.status().running, false);
          }
        }, assert);

        await command.runCommand(main, 'gui_lifecycle_terminal.writeln("echo GUI_PTY_REOPENED");', 'terminal-write-reopens-shell');
        await waitForLine(surface, 'GUI_PTY_REOPENED');
        const reopened = await shellSession(surface);
        assert.ok(reopened?.pid > 0 && reopened.id > first.id);
        await command.runCommand(main, 'gui_lifecycle_terminal.restart().writeln("echo GUI_PTY_RESTARTED");', 'terminal-restart-routed');
        await waitForLine(surface, 'GUI_PTY_RESTARTED');
        const second = await shellSession(surface);
        assert.ok(second?.pid > 0 && second.id > reopened.id && second.pid !== reopened.pid);
        const sessions = await surface.evaluate(() => require('electron').ipcRenderer.sendSync('sync-message', 'pty', { action: 'listSessions' }));
        assert.deepEqual(sessions, [second]);
        await command.runWorkspaceTest({
          name: 'close the restarted terminal and reject writes to its retired shell',
          fun: function(assert) {
            const view = globalThis.gui_lifecycle_terminal;
            assert.equal(view.close(), true);
            assert.equal(view.writeln('echo GUI_PTY_LATE_WRITE'), false);
          }
        }, assert);
        await assert.waitFor(() => [first.pid, reopened.pid, second.pid].every(pid => {
          try {
            process.kill(pid, 0);
            return false;
          } catch(error) {
            if(error.code !== 'ESRCH') throw error;
            return true;
          }
        }), 'the operating system releases the test shell processes', 10000);
      });
    } finally {
      await command.runCommand(main, 'globalThis.gui_lifecycle_terminal?.close(); delete globalThis.gui_lifecycle_terminal;',
        'terminal-lifecycle-window-closed');
    }
  }, options);
}
