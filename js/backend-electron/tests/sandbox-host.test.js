/**
 * @file Electron sandbox host lifecycle, device and task tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_desktop) {
  const { PRDC_JSLAB_GUI_TESTER: command } = require('../../../tester/gui/gui-test-lifecycle');
  const options = { tags: ['gui', 'native-renderer-lifecycle'], gui_overrides: ['native-renderer-close-gate'], timeout_ms: 45000 };

  /** Opens a figure through its normal Workspace and renderer entry points. */
  function openTestFigure(assert, fid) {
    return command.runWorkspaceTest({
      name: 'open a real figure', return_value: true,
      fun: async function(assert, fid) {
        figure(fid);
        await plot({ x: [0, 1], y: [2, 3] }).ready;
        const owner = jsl.inter.figures.getFigure(fid);
        return { id: owner.wid, title: owner.dom.title };
      }
    }, assert, fid);
  }

  /** Records the real child runtime's identity and waits for native cancellation. */
  function holdNativeTask(filename) {
    const fs = require('node:fs');
    const log = require('electron').ipcRenderer.sendSync('sync-message', 'get-log-file');
    const profile = require('node:path').dirname(log);
    fs.writeFileSync(filename + '.tmp', JSON.stringify({ pid: process.pid, profile }));
    fs.renameSync(filename + '.tmp', filename);
    return new Promise(() => {});
  }

  tests.add('Electron retires native auxiliary windows on load failure, closure, and workspace replacement', async function(assert, fixtures) {
    const fs = require('node:fs');
    const path = require('node:path');
    const { pathToFileURL } = require('node:url');
    const { PRDC_JSLAB_BRIDGE_CLIENT } = require('../../mcp/bridge-client');
    await fixtures['native-app-shutdown'](async ({ main, profile, pid, auxiliaryLifecycle, closeApplication, exited }) => {
      const [failed, closed, crashed] = ['missing-page', 'missing-subframe', 'crashed'].map(name => 'gui-native-auxiliary-' + name);
      const file = path.join(profile, 'auxiliary-fixture.html');
      fs.writeFileSync(file, '<!doctype html><title>Auxiliary test page</title><iframe src="unavailable-subframe.html"></iframe>');
      const open = (name, url, features = '') => command.runCommand(main,
        'globalThis.guiAuxiliary ??= {}; globalThis.guiAuxiliary[' + JSON.stringify(name) + '] = jsl.inter.env.context.open(' +
        [url, name, features].map(value => JSON.stringify(value)).join(', ') + ');', name + '-created');
      const waitWindow = (name, match, description) => assert.waitFor(async () => {
        const { windows } = await auxiliaryLifecycle('status');
        return windows.find(window => window.name === name && match(window));
      }, description, 8000);
      const sandbox = () => main.evaluate(() => require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_SANDBOX_STATE'));
      await auxiliaryLifecycle('arm');
      try {
        await open(failed, pathToFileURL(path.join(profile, 'unavailable-page.html')).href);
        const missingPage = await waitWindow(failed, window => window.closed === 1, 'the missing main document closes its native window');
        assert.ok(missingPage.failures.some(error => error.mainFrame && error.code === -6));
        assert.equal(missingPage.registered, false);

        await open(closed, pathToFileURL(file).href);
        const missingSubframe = await waitWindow(closed, window => window.failures.some(error => !error.mainFrame && error.code === -6),
          'the browser reports a missing iframe resource');
        assert.equal(missingSubframe.registered, true);
        assert.equal(missingSubframe.closed, 0);
        await command.runCommand(main, 'guiAuxiliary[' + JSON.stringify(closed) + '].close();', 'gui-auxiliary-normal-close');
        await waitWindow(closed, window => window.closed === 1 && !window.registered, 'the normal close releases its registered window');

        await open(crashed, 'data:text/html,%3Ctitle%3EAuxiliary%20crash%20fixture%3C%2Ftitle%3E', 'noopener');
        await waitWindow(crashed, window => window.registered && window.rendererPid > 0, 'the independently rendered window opens');
        await auxiliaryLifecycle('crash', crashed);
        await waitWindow(crashed, window => window.closed === 1 && !window.registered, 'the native renderer crash releases its window');
        assert.deepEqual((await auxiliaryLifecycle('status')).notifications, [{ wid: failed, load_failed: true }, closed, crashed]);

        const original = await sandbox();
        const delayed = 'gui-native-auxiliary-delayed';
        await main.click('#settings-menu');
        await main.click('#mcp-sharing-toggle');
        await main.waitFor(() => document.querySelector('#mcp-sharing-toggle str')?.getAttribute('sid') === '635',
          'the visible app shares its workspace');
        await main.click('#settings-close');
        await auxiliaryLifecycle('holdCreation', delayed);
        await open(delayed, 'data:text/html,%3Ctitle%3EDelayed%20auxiliary%3C%2Ftitle%3E', 'noopener');
        await assert.waitFor(async () => (await auxiliaryLifecycle('status')).delayed, 'Chromium creates the child before its callback is delivered');
        await auxiliaryLifecycle('holdAutomation');
        await command.submitCommand(main, 'resetSandbox();');
        await assert.waitFor(async () => {
          const state = await sandbox();
          return state.id && state.id !== original.id && !state.resetting;
        }, 'the replacement workspace starts before the old callback', 15000);
        assert.equal(await auxiliaryLifecycle('releaseCreation'), true);
        await waitWindow(delayed, window => window.closed === 1 && !window.registered, 'the old callback cannot adopt a child into the new workspace');

        const bridge = new PRDC_JSLAB_BRIDGE_CLIENT({ pid });
        const release = path.join(profile, 'release-replacement-automation');
        const marker = 'gui-console-from-replaced-sandbox';
        const job = await bridge.call('evaluate_code', { wait_ms: 0, code:
          'while(!existFile(' + JSON.stringify(release) + ')) await waitSeconds(0.03); 42;' });
        assert.equal(job.status, 'running');
        try {
          assert.deepEqual(await auxiliaryLifecycle('deliverAutomation', marker), { opened: false, readyWrites: 0 });
          await auxiliaryLifecycle('retireOwner');
          const active = await bridge.call('get_session_status');
          assert.equal(active.execution_id, job.execution_id);
          assert.equal(active.ready, true);
        } finally {
          fs.writeFileSync(release, '');
        }
        const result = await assert.waitFor(async () => {
          const completed = await bridge.call('get_execution', { execution_id: job.execution_id, wait_ms: 0 });
          return completed.result;
        }, 'the replacement automation job finishes on its own');
        assert.equal(result.success, true);
        assert.equal(result.value.preview, '42');
        assert.equal((result.output || []).some(entry => entry.text.includes(marker)), false);
        assert.equal(await main.evaluate(marker =>
          document.getElementById('command-window-messages').textContent.includes(marker), marker), false);
        await main.waitFor(() => !win_main.evaluating, 'the replacement Command Window is ready');
        await command.runCommand(main, 'const nativeAuxId = openWindow("blank.html"); await getWindow(nativeAuxId).ready; ' +
          'if(!await closeWindow(nativeAuxId)) throw Error("The replacement workspace cannot manage its windows");',
        'gui-replacement-auxiliary-verified');
      } finally {
        await auxiliaryLifecycle('restore');
      }
      await closeApplication();
      assert.deepEqual(await assert.waitFor(exited, 'the isolated application exits normally', 15000), { code: 0, signal: null });
    });
  }, { tags: ['gui', 'native-auxiliary-lifecycle'], gui_overrides: ['native-app-shutdown'], timeout_ms: 55000,
    expected_runtime_errors: [
      /electron: Failed to load URL: file:\/\/\/.*\/unavailable-page\.html with error: ERR_FILE_NOT_FOUND$/,
      /electron: Failed to load URL: file:\/\/\/.*\/unavailable-subframe\.html with error: ERR_FILE_NOT_FOUND$/
    ] });

  tests.add('Electron coalesces sandbox resets while a real figure close hook is pending', async function(assert, fixtures) {
    const { main, sandbox } = gui_desktop;
    const state = () => main.evaluate(() => require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_SANDBOX_STATE'));
    const before = await state();
    const fid = 834;
    const figureWindow = await openTestFigure(assert, fid);
    try {
      await command.runCommand(main, 'globalThis.gui_reset_old_workspace = true;', 'gui-renderer-before-reset');
      const close = await command.withManagedWindow(figureWindow.id, figureWindow.title, async surface => {
        const close = await fixtures['native-renderer-close-gate'](surface);
        try {
          await command.submitCommand(main, 'await close(' + fid + ');');
          await assert.waitFor(() => close.calls() === 1, 'the open figure enters its real close hook');
          assert.equal(await main.evaluate(() => require('electron').ipcRenderer.sendSync('sync-message', 'reset-sandbox')), false);
          const accepted = await sandbox.evaluate(() => {
            const { ipcRenderer } = require('electron');
            return [ipcRenderer.sendSync('sync-message', 'reset-sandbox'), ipcRenderer.sendSync('sync-message', 'reset-sandbox')];
          });
          assert.deepEqual(accepted, [true, true]);
          assert.deepEqual(await state(), { ...before, resetting: true });
          assert.equal(close.calls(), 1);
        } finally {
          if(surface.socket.readyState === WebSocket.OPEN) await close.release();
        }
        await assert.waitFor(() => surface.socket.readyState === WebSocket.CLOSED, 'the retired figure renderer is closed');
        return close;
      });
      const after = await assert.waitFor(async () => {
        const current = await state();
        return current.id && current.id !== before.id && !current.resetting && current;
      }, 'one replacement sandbox finishes startup', 20000);
      assert.equal(after.loads, before.loads + 1);
      assert.equal(close.calls(), 1);
      await command.runWorkspaceTest({
        name: 'verify the replacement workspace and retired figure',
        fun: function(assert, id) {
          assert.equal(typeof gui_reset_old_workspace, 'undefined');
          assert.equal(getWindow(id), false);
        }
      }, assert, figureWindow.id);
    } finally {
      await command.runCommand(main, 'if(getFigure(' + fid + ')) await close(' + fid + '); delete globalThis.gui_reset_old_workspace;',
        'gui-renderer-reset-cleanup');
    }
  }, options);

  tests.add('Electron preserves a replacement figure that receives the same native window ID after reset', async function(assert, fixtures) {
    await fixtures['native-app-shutdown'](async ({ main, withWindow, figureCloseDelivery, closeApplication, exited }) => {
      const fid = 836;
      const ready = 'gui-old-native-figure-ready';
      const state = () => main.evaluate(() => require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_SANDBOX_STATE'));
      const before = await state();
      await command.runCommand(main, 'figure(' + fid + '); await plot({x: [0, 1], y: [2, 3]}).ready;', ready);
      let id;
      try {
        await withWindow('figure', async surface => {
          id = await surface.waitFor(() => window.wid, 'the old figure receives its native window ID');
          const gate = await fixtures['native-renderer-close-gate'](surface);
          await figureCloseDelivery('arm', id);
          const closing = command.runCommand(main, 'if(!await close(' + fid + ')) throw Error("Figure did not close");',
            'gui-original-native-figure-closed');
          void closing.catch(() => {});
          try {
            await assert.waitFor(() => gate.calls() === 1, 'the original figure enters its real close hook');
            assert.equal(await main.evaluate(id => require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_RETIRE_FIGURE', id), id), true);
            await assert.waitFor(() => surface.socket.readyState === WebSocket.CLOSED, 'the original native renderer exits');
            await assert.waitFor(async () => (await figureCloseDelivery('status')).held, 'the retired window queues its close callback');
            assert.equal(gate.calls(), 1);
          } finally {
            if(surface.socket.readyState === WebSocket.OPEN) await gate.release();
            await closing;
          }
        });
        await command.runCommand(main, 'if(getWindow(' + id + ')) throw Error("The retired figure is still registered");',
          'gui-retired-native-figure-released');
        await command.submitCommand(main, 'resetSandbox();');
        await assert.waitFor(async () => {
          const current = await state();
          return current.id && current.id !== before.id && !current.resetting;
        }, 'the replacement workspace starts', 15000);
        await main.waitFor(ready => !win_main.evaluating &&
          !document.getElementById('command-window-messages').textContent.includes(ready), 'the Command Window completes reset', 10000, ready);
        await command.runCommand(main, 'figure(' + fid + '); await plot({x: [0, 1], y: [6, 8]}).ready;',
          'gui-replacement-native-figure-ready');
        await withWindow('figure', async replacement => {
          assert.equal(await replacement.waitFor(() => window.wid, 'the replacement figure receives its native window ID'), id);
          assert.deepEqual(await figureCloseDelivery('release'), { held: false, closed: 1, replaced: true });
          await replacement.waitVisible('#figure-content .plot-cont');
          await command.runCommand(main, 'if(!await close(' + fid + ')) throw Error("Replacement figure is unavailable");',
            'gui-replacement-native-figure-closed');
          await assert.waitFor(() => replacement.socket.readyState === WebSocket.CLOSED, 'the replacement can still close normally');
        });
      } finally {
        await figureCloseDelivery('restore');
      }
      await closeApplication();
      assert.deepEqual(await assert.waitFor(exited, 'the isolated app exits normally', 15000), { code: 0, signal: null });
    });
  }, { ...options, gui_overrides: ['native-renderer-close-gate', 'native-app-shutdown'], timeout_ms: 65000 });

  tests.add('Electron cancels the real LaTeX build and waits for cleanup before replacing its workspace', async function(assert, fixtures) {
    const fs = require('node:fs');
    const path = require('node:path');
    const { readLatexProcesses } = require('../../../tester/fixtures/latex-worker');
    await fixtures['native-app-shutdown'](async ({ main, profile, latexReset, closeApplication, exited }) => {
      const missing = await latexReset('detect');
      if(missing.length) assert.skip('Native LaTeX tools unavailable: ' + missing.join(', '));
      const source = path.join(profile, 'HoldWorkspaceBuild.tex');
      fs.writeFileSync(source, ['\\documentclass{article}', '\\begin{document}', '\\loop\\iftrue\\repeat', '\\end{document}'].join('\n'));
      const waitForBuild = () => assert.waitFor(async () => {
        const status = await latexReset('status');
        return status.pid > 0 && status.directoryExists && !status.processExited && status;
      }, 'the real native LaTeX compiler starts', 20000);

      await latexReset('arm', source);
      try {
        const before = await latexReset('status');
        await command.runCommand(main, [
          'cd(' + JSON.stringify(profile) + ');',
          'void compileLatex(' + JSON.stringify(path.basename(source)) + ').then(result => {',
          '  disp("gui-native-latex-clear-result-" + (result?.ok === false && result?.cancelled === true));',
          '});'
        ].join('\n'), 'gui-native-latex-clear-build-issued');
        const running = await waitForBuild();
        let compilerChildren = [];
        if(process.platform === 'win32') {
          try {
            await assert.waitFor(async () => {
              compilerChildren = await readLatexProcesses(running.pid, running.directory);
              return compilerChildren.some(child => /pdf(?:la)?tex\.exe$/i.test(child.name));
            }, 'the Windows LaTeX job starts a real TeX engine', 12000);
          } catch(error) {
            const status = await latexReset('status');
            throw Error(error.message + '\nProcesses: ' + JSON.stringify(compilerChildren) + '\n' + status.output, { cause: error });
          }
        }
        await command.runCommand(main, 'void clear;', 'gui-native-latex-workspace-cleared');
        const stopped = await assert.waitFor(async () => {
          const status = await latexReset('status');
          return status.cleanup && status;
        }, 'workspace clear releases the real compiler and build files', 5000);
        assert.equal(stopped.owner, before.owner);
        assert.equal(stopped.pid, running.pid);
        assert.equal(stopped.processExited, true);
        assert.equal(stopped.directoryExists, false);
        assert.equal(stopped.aborted, true);
        if(compilerChildren.length) {
          await assert.waitFor(() => compilerChildren.every(({ id }) => {
            try {
              process.kill(id, 0);
              return false;
            } catch(error) {
              if(error.code !== 'ESRCH') throw error;
              return true;
            }
          }), 'the Windows LaTeX job terminates every observed compiler process', 5000);
        }
        await command.captureCommandOutput(async lines => {
          await latexReset('release');
          await assert.waitFor(() => lines.includes('gui-native-latex-clear-result-true'),
            'the original build receives its cancelled result');
        }, main);
      } finally {
        await latexReset('restore');
      }

      await latexReset('arm', source);
      try {
        const before = await latexReset('status');
        await command.runCommand(main, 'void compileLatex(' + JSON.stringify(source) + ');', 'gui-native-latex-build-issued');
        const running = await waitForBuild();
        await command.submitCommand(main, 'resetSandbox();');
        const stopped = await assert.waitFor(async () => {
          const status = await latexReset('status');
          return status.cleanup && status;
        }, 'native process and temporary files are cleaned', 5000);
        assert.equal(stopped.owner, before.owner);
        assert.equal(stopped.pid, running.pid);
        assert.equal(stopped.processExited, true);
        assert.equal(stopped.directoryExists, false);
        assert.equal(stopped.resetting, true);
        assert.equal(stopped.aborted, true);
        assert.equal(await latexReset('lateCompile'), false);
        await latexReset('release');
        await assert.waitFor(async () => {
          const status = await latexReset('status');
          return status.owner && status.owner !== before.owner && !status.resetting;
        }, 'the replacement workspace follows cleanup', 15000);
        await main.waitFor(() => !win_main.evaluating, 'the replacement Command Window is ready');
        await command.runCommand(main, 'if(6 * 7 !== 42) throw Error("Workspace is unavailable");', 'gui-native-latex-reset-verified');
        assert.equal(fs.existsSync(source.replace(/\.tex$/, '.pdf')), false);
      } finally {
        await latexReset('restore');
      }
      await closeApplication();
      assert.deepEqual(await assert.waitFor(exited, 'the isolated application exits normally', 15000), { code: 0, signal: null });
    });
  }, { tags: ['gui', 'native-latex-reset'], gui_overrides: ['native-app-shutdown'], timeout_ms: 85000 });

  tests.add('Electron cancels a pending BLE chooser and reconnects using the normalized address', async function(assert, fixtures) {
    await command.runWorkspaceTest({
      name: 'cancel a live desktop Bluetooth selection and verify the next connection',
      workspace_fixture: fixtures['bluetooth-hardware'],
      fun: async function(assert, hardware) {
        const controller = new AbortController();
        const failure = assert.rejects(() => jsl.inter.env.requestBluetooth('missing device', { acceptAllDevices: true },
          3000, controller.signal), error => error.name === 'AbortError');
        try {
          await assert.waitFor(async () => (await hardware.nativeStatus()).choosers === 1, 'the real chooser has devices to consider');
        } finally {
          controller.abort();
          await failure;
        }
        assert.deepEqual(await hardware.nativeStatus(), { choosers: 1, selections: [''], scans: [], listeners: 0 });

        await assert.rejects(() => ble('missing device', { Timeout: 0.1 }), /selection ended before a device was chosen/);
        const address = hardware.address.toLowerCase().replaceAll(':', '');
        const device = await ble(address, { Timeout: 0.5, Services: ['180f'] });
        try {
          assert.equal(device.Id, hardware.id);
          assert.equal(device.Name, hardware.name);
          assert.deepEqual(device.Services, [{ UUID: hardware.service_uuid }]);
        } finally {
          device.disconnect();
        }
        const other = await ble('test-opaque-id', { Timeout: 0.5, Services: ['180f'] });
        try {
          assert.equal(other.Name, 'Other');
          assert.equal(other.Id, 'test-opaque-id');
          assert.deepEqual(await hardware.nativeStatus(), {
            choosers: 4, selections: ['', '', hardware.id, other.Id], scans: [], listeners: 0
          });
        } finally {
          other.disconnect();
        }
      }
    }, assert);
  }, { tags: ['gui', 'device', 'bluetooth'], gui_overrides: ['bluetooth-hardware'], timeout_ms: 28000 });

  tests.add('Electron validates isolated task requests and enforces ownership and the four-process limit', async function(assert) {
    const { main } = gui_desktop;
    await command.withWorkspaceDirectory({
      name: 'start and validate a batch of real isolated native tasks', timeout_ms: 35000, return_value: true,
      fun: async function(assert, directory, source) {
        const { env } = jsl.inter;
        const prefix = require('node:crypto').randomUUID();
        const ids = Array.from({ length: 4 }, (_, index) => prefix + '-' + index);
        await assert.rejects(() => env.runInterruptibleTask('../another', '() => 42', []), /identity/);
        await assert.rejects(() => env.runInterruptibleTask(prefix, 'x'.repeat(512001), []), /source/);
        await assert.rejects(() => env.runInterruptibleTask(prefix, '() => 42', {}), /arguments/);

        const paths = ids.map(id => pathJoin(directory, id + '.json'));
        const outcomes = ids.map((id, index) => jsl._Promise.resolve(env.runInterruptibleTask(id, source, [paths[index]]))
          .then(result => result, error => ({ error: String(error) })));
        let started = false;
        try {
          await assert.waitFor(() => paths.every(existFile), 'all four child runtimes start', 25000);
          await assert.rejects(() => env.runInterruptibleTask(ids[0], '() => 42', []), /identity/);
          await assert.rejects(() => env.runInterruptibleTask(prefix, '() => 42', []), /at most four/i);
          globalThis.gui_isolated_capacity_jobs = { ids, outcomes };
          started = true;
          return { ids, children: paths.map(file => JSON.parse(readFile(file, 'utf8'))) };
        } finally {
          if(!started) {
            await jsl._Promise.allSettled(ids.map(id => env.cancelInterruptibleTask(id)));
            await jsl._Promise.all(outcomes);
          }
        }
      },
      workspace_directory: { args: [holdNativeTask.toString()], async verify(assert, { ids, children }) {
        const fs = require('node:fs');
        try {
          assert.deepEqual(await main.evaluate(id => require('electron').ipcRenderer.invoke('JSLAB_TASK_CANCEL', id), ids[0]),
            { stopped: false });
          assert.ok(children.every(child => process.kill(child.pid, 0) && fs.existsSync(child.profile)));
        } finally {
          await command.runWorkspaceTest({
            name: 'cancel owned tasks and reuse the recovered capacity', timeout_ms: 20000,
            fun: async function(assert) {
              const { env } = jsl.inter;
              const { ids, outcomes } = globalThis.gui_isolated_capacity_jobs;
              try {
                const replies = await jsl._Promise.all([...ids, ids[0]].map(id => env.cancelInterruptibleTask(id)));
                assert.ok(replies.every(reply => reply.stopped));
                const completed = await jsl._Promise.all(outcomes);
                assert.ok(completed.every(result => result.interrupted && !result.success));
                assert.deepEqual(await env.cancelInterruptibleTask(ids[0]), { stopped: false });
                assert.equal(await runInterruptible(() => 42), 42);
              } finally {
                delete globalThis.gui_isolated_capacity_jobs;
              }
            }
          }, assert);
        }
        for(const { pid, profile } of children) {
          assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
          assert.equal(fs.existsSync(profile), false);
        }
      } }
    }, assert);
  }, { tags: ['gui', 'isolated-tasks', 'native-task-capacity'], timeout_ms: 65000,
    expected_runtime_errors: [
      "Error occurred in handler for 'JSLAB_TASK_START': Error: Invalid isolated task identity.",
      "Error occurred in handler for 'JSLAB_TASK_START': Error: Invalid isolated task source or arguments.",
      "Error occurred in handler for 'JSLAB_TASK_START': Error: Invalid isolated task source or arguments.",
      "Error occurred in handler for 'JSLAB_TASK_START': Error: Invalid isolated task identity.",
      "Error occurred in handler for 'JSLAB_TASK_START': Error: At most four isolated native tasks may run at once."
    ] });

  tests.add('Electron releases native task slots and listeners after partial owner registration fails', async function(assert, fixtures) {
    const { main } = gui_desktop;
    const watch = fixtures['native-task-watch-fault'];
    const old = await watch.state();
    await command.submitCommand(main, 'resetSandbox();');
    const baseline = await assert.waitFor(async () => {
      const current = await watch.state();
      return current.sandbox && current.sandbox !== old.sandbox && !current.resetting && current;
    }, 'a fresh workspace finishes startup before the task requests', 20000);
    assert.equal(baseline.jobs, 0);
    assert.equal(baseline.watching, false);

    for(const event of ['destroyed', 'render-process-gone', 'did-start-navigation', 'destroyed', 'did-start-navigation']) {
      await watch.arm(event);
      await command.runWorkspaceTest({
        name: 'attempt a real isolated task with one native listener registration fault',
        fun: async function(assert, event) {
          const id = require('node:crypto').randomUUID();
          const result = await jsl.inter.env.runInterruptibleTask(id, '() => 42', []);
          assert.equal(result.success, false);
          assert.equal(result.error, 'GUI task owner could not register ' + event);
        }
      }, assert, event);
      assert.deepEqual(await watch.state(), baseline);
    }
    await command.runWorkspaceTest({
      name: 'run a healthy native task after the failed registrations',
      fun: async function(assert) { assert.equal(await runInterruptible(() => 42), 42); }
    }, assert);
    assert.equal((await watch.state()).jobs, 0);
  }, { tags: ['gui', 'isolated-tasks', 'native-task-watch'], gui_overrides: ['native-task-watch-fault'], timeout_ms: 45000 });

  tests.add('Electron cancels a starting task only when its workspace document is replaced', async function(assert, fixtures) {
    const fs = require('node:fs');
    await fixtures['native-app-shutdown'](async ({ main, taskNavigation, cleanupTaskProfile, closeApplication, exited }) => {
      const id = 'gui-native-task-navigation';
      const start = 'jsl.inter.env.runInterruptibleTask(' + JSON.stringify(id) + ', "() => 42", [])';
      let child;
      await taskNavigation('arm', id);
      try {
        await command.runCommand(main, 'void ' + start + ';', 'gui-starting-task-issued');
        child = await assert.waitFor(async () => {
          const status = await taskNavigation('status');
          return status.held && status.pid > 0 && status.profile && status;
        }, 'the child process is ready while the host still awaits startup', 20000);
        assert.equal(process.kill(child.pid, 0), true);
        assert.equal(fs.existsSync(child.profile), true);

        await taskNavigation('withinDocument');
        const stillRunning = await taskNavigation('status');
        assert.ok(stillRunning.events.some(([mainFrame]) => mainFrame === false));
        assert.ok(stillRunning.events.some(([mainFrame, sameDocument]) => mainFrame === true && sameDocument === true));
        assert.equal(stillRunning.cancelled, false);
        assert.equal(stillRunning.watching, true);

        await taskNavigation('reload');
        const retiring = await assert.waitFor(async () => {
          const status = await taskNavigation('status');
          return status.cancelled && status;
        }, 'the real main-frame reload cancels the starting task');
        assert.ok(retiring.events.some(([mainFrame, sameDocument]) => mainFrame === true && sameDocument === false));
        assert.equal(retiring.watching, false);
        assert.equal(retiring.jobs, 1);

        await taskNavigation('release');
        await assert.waitFor(async () => {
          const status = await taskNavigation('status');
          return status.jobs === 0 && status.ready;
        }, 'the old task releases its slot and the new workspace starts', 15000);
        assert.equal(fs.existsSync(child.profile), false);
        assert.throws(() => process.kill(child.pid, 0), error => error.code === 'ESRCH');
        await taskNavigation('restore');
        await main.waitFor(() => !win_main.evaluating, 'the new Command Window is ready');
        await command.runCommand(main, 'if((await ' + start + ').value !== 42) throw Error("The task ID could not be reused");',
          'gui-reloaded-native-task-verified');
      } finally {
        await taskNavigation('restore');
        if(child && fs.existsSync(child.profile)) await cleanupTaskProfile(child.profile);
      }
      await closeApplication();
      assert.deepEqual(await assert.waitFor(exited, 'the isolated application closes normally', 15000), { code: 0, signal: null });
    });
  }, { tags: ['gui', 'isolated-tasks', 'native-task-navigation'], gui_overrides: ['native-app-shutdown'], timeout_ms: 65000 });

  tests.add('Electron waits for every owned native task profile when one removal fails', async function(assert, fixtures) {
    const { main } = gui_desktop;
    const cleanup = fixtures['native-task-profile-fault'];
    await command.withWorkspaceDirectory({
      name: 'start two owned native tasks before profile removal', timeout_ms: 25000, return_value: true,
      fun: async function(assert, directory, source) {
        const { env } = jsl.inter;
        const prefix = require('node:crypto').randomUUID();
        const ids = [prefix + '-failing', prefix + '-held'];
        const paths = ids.map(id => pathJoin(directory, id + '.json'));
        const outcomes = ids.map((id, index) => env.runInterruptibleTask(id, source, [paths[index]])
          .then(result => result, error => ({ error: String(error) })));
        try {
          await assert.waitFor(() => paths.every(existFile), 'the two child runtimes start', 20000);
          globalThis.gui_profile_fault_tasks = { ids, outcomes };
          return { ids, children: paths.map(file => JSON.parse(readFile(file, 'utf8'))) };
        } catch(error) {
          await jsl._Promise.allSettled(ids.map(id => env.cancelInterruptibleTask(id)));
          await jsl._Promise.all(outcomes);
          throw error;
        }
      },
      workspace_directory: { args: [holdNativeTask.toString()], async verify(assert, { ids, children }) {
        const fs = require('node:fs');
        try {
          await cleanup.arm(ids);
          const cancelled = cleanup.cancel();
          let error;
          try {
            const waiting = await assert.waitFor(async () => {
              const state = await cleanup.state();
              return state.failed && state.held && state.jobs === 1 && state;
            }, 'the failed removal finishes while the other profile waits', 12000);
            assert.equal(waiting.finished, false);
            assert.equal(fs.existsSync(children[1].profile), true);
          } finally {
            await cleanup.release();
            error = await cancelled;
          }
          assert.equal(error, 'GUI native task profile removal failed');
          assert.equal((await cleanup.state()).jobs, 0);
          for(const { pid, profile } of children) {
            assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
            assert.equal(fs.existsSync(profile), false);
          }
        } finally {
          await command.runWorkspaceTest({
            name: 'join and release the completed profile fault tasks', timeout_ms: 18000,
            fun: async function(assert) {
              const { ids, outcomes } = globalThis.gui_profile_fault_tasks;
              delete globalThis.gui_profile_fault_tasks;
              await jsl._Promise.allSettled(ids.map(id => jsl.inter.env.cancelInterruptibleTask(id)));
              const tasks = await jsl._Promise.all(outcomes);
              assert.ok(tasks.every(result => !result.success));
            }
          }, assert);
        }
      } }
    }, assert);
  }, { tags: ['gui', 'isolated-tasks', 'native-task-profile-fault'], gui_overrides: ['native-task-profile-fault'], timeout_ms: 65000,
    expected_runtime_errors: ["Error occurred in handler for 'JSLAB_TASK_START': Error: GUI native task profile removal failed"] });
}
