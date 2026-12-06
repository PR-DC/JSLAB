/**
 * @file JSLAB init-sandbox smoke tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const path = require('node:path');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_desktop) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  tests.add('Electron reports a sandbox test-mode startup failure in its console and aggregate report', async function(assert, fixtures) {
    const { status, report, suites, consoleErrors } = await fixtures['native-app-test-report']({ sandboxLoadFault: true });
    const message = /Cannot find module '.*missing-sandbox-tester\.cjs'/;
    assert.equal(status, 1);
    assert.deepEqual(report.failed_suite_names, ['sandbox']);
    const sandbox = report.suites.find(suite => suite.folder === 'sandbox');
    assert.ok(message.test(sandbox.error), sandbox.error);
    assert.ok(consoleErrors.some(error => message.test(error)), JSON.stringify(consoleErrors));
    assert.deepEqual(suites.map(suite => suite.folder), ['backend-electron', 'other-shared', 'main', 'editor', 'code']);
  }, { tags: ['gui', 'native-test-mode'], gui_overrides: ['native-app-test-report'], timeout_ms: 80000,
    expected_runtime_errors: [/^Error: Electron sandbox console .*Cannot find module '.*missing-sandbox-tester\.cjs'/] });

  tests.add('Electron runs a queued Command Window command after the sandbox publishes its WASM runtime', async function(assert, fixtures) {
    const { PRDC_JSLAB_BRIDGE_CLIENT } = require('../../mcp/bridge-client');
    const bridge = new PRDC_JSLAB_BRIDGE_CLIENT({ pid: gui_desktop_pid });
    const { main, sandbox } = gui_desktop;
    const startup = fixtures['native-sandbox-wasm-gate'];
    const marker = 'gui-command-replayed-after-native-wasm-startup';
    try {
      const retired = await bridge.call('evaluate_code', { wait_ms: 0, code:
        'globalThis.gui_mcp_reload_waiting = true; await new Promise(() => {});' });
      await sandbox.waitFor(() => jsl.context.gui_mcp_reload_waiting === true, 'a real MCP job is active before reload');
      await startup.reload(marker);
      assert.equal(await sandbox.evaluate(() => typeof globalThis.jsl), 'undefined');
      assert.equal((await bridge.call('get_session_status')).ready, false);
      const completed = await bridge.call('get_execution', { execution_id: retired.execution_id });
      assert.equal(completed.result.success, false);
      assert.equal(completed.result.error, 'Sandbox was closed or reset.');
      await assert.rejects(bridge.call('list_workspace'), error => /not ready|debugger is unavailable/i.test(error.message));
      await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async lines => {
        await main.evaluate(marker => {
          const input = win_main.command_window.code_input;
          input.setValue('disp(' + JSON.stringify(marker) + ');');
          input.focus();
        }, marker);
        await main.press('Enter', 2);
        await startup.waitForCommand();
        assert.equal(await sandbox.evaluate(() => typeof globalThis.jsl), 'undefined');
        assert.ok(!lines.includes(marker));
        await startup.release();
        await assert.waitFor(() => lines.includes(marker), 'the queued command displays its output after WASM startup');
        await main.waitFor(() => !win_main.evaluating, 'the replayed command unlocks the Command Window');
        assert.equal(lines.filter(line => line === marker).length, 1);
      });
      await sandbox.waitFor(() => globalThis.jsl?.ready, 'the Electron sandbox publishes the initialized workspace');
      await assert.waitFor(async () => (await bridge.call('get_session_status')).ready,
        'the sharing bridge becomes ready after the real sandbox starts');
      assert.equal((await bridge.call('evaluate_code', { code: '6 * 7' })).result.value.preview, '42');
      const runtime = await sandbox.evaluate(() => ({ root: jsl.app_path, packed: jsl.packed }));
      assert.equal(path.resolve(runtime.root), path.resolve(__dirname, '../../..'));
      assert.equal(runtime.packed, false);
    } finally {
      await startup.release();
    }
  }, { tags: ['gui', 'electron', 'wasm'], gui_overrides: ['native-mcp-debugger', 'native-sandbox-wasm-gate'], timeout_ms: 50000 });

  tests.add('Electron shows a WASM startup error and restores the Command Window after reload', async function(assert, fixtures) {
    const { main, sandbox } = gui_desktop;
    const startup = fixtures['native-sandbox-wasm-gate'];
    try {
      await startup.reload(null, { malformed: true });
      await startup.release();
      await main.waitFor(() => [...document.querySelectorAll('#command-window-messages .error')]
        .some(row => row.textContent.includes('WebAssembly.compile(): expected magic word')),
      'the real compile error appears in the Command Window');
      assert.deepEqual(await sandbox.evaluate(() => ({
        workspace: typeof globalThis.jsl,
        listeners: require('electron').ipcRenderer.listenerCount('SandboxWindow')
      })), { workspace: 'undefined', listeners: 0 });
    } finally {
      await startup.recover();
    }
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(6 * 7 !== 42) throw Error("Unexpected result after sandbox recovery");', 'gui-native-wasm-recovered');
  }, { tags: ['gui', 'electron', 'wasm'], gui_overrides: ['native-sandbox-wasm-gate'], timeout_ms: 50000,
    expected_command_errors: [/^CompileError: WebAssembly\.compile\(\): expected magic word/] });
}
