/**
 * @file JSLAB automation bridge and MCP tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const { spawnSync } = require('node:child_process');
const { PRDC_JSLAB_BRIDGE_CLIENT } = require('../../mcp/bridge-client');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_desktop) return;

tests.add('MCP stdio discovers the visible workspace, validates requests and reports real execution errors', async function(assert, fixtures) {
  const { client } = fixtures['native-mcp-debugger'];
  const invoke = async (name, args = {}) => client.callTool({ name, arguments: args });
  const { tools } = await client.listTools();
  assert.equal(tools.length, 26);
  for(const name of ['clear_breakpoints', 'set_exception_pause', 'select_debug_target', 'export_figure']) {
    assert.ok(tools.some(tool => tool.name === name));
  }
  const guide = await client.readResource({ uri: 'jslab://agent-guide' });
  assert.ok(guide.contents[0].text.includes('get_session_status'));
  const mcp = await client.readResource({ uri: 'jslab://mcp-guide' });
  assert.ok(mcp.contents[0].text.startsWith('## MCP server'));
  assert.ok(mcp.contents[0].text.includes('### Connect an agent'));
  assert.equal(mcp.contents[0].text.includes('## Code references'), false);

  const status = JSON.parse((await invoke('get_session_status')).content[0].text);
  assert.equal(status.pid, gui_desktop_pid);
  assert.equal(status.ready, true);
  const sessions = JSON.parse((await invoke('list_sessions')).content[0].text).sessions;
  const current = sessions.find(session => session.pid === gui_desktop_pid);
  assert.ok(current);
  assert.equal(Object.hasOwn(current, 'token'), false);

  const invalid = await invoke('evaluate_code', { code: 123 });
  assert.equal(invalid.isError, true);
  const failed = await invoke('evaluate_code', { code: 'throw Error("GUI MCP stdio failure");' });
  assert.equal(failed.isError, true);
  assert.equal(JSON.parse(failed.content[0].text).result.error_details.message, 'GUI MCP stdio failure');
  const display = 'GUI MCP stdio display';
  const warning = 'GUI MCP stdio warning';
  const next = await invoke('evaluate_code', { code: [
    'disp(' + JSON.stringify(display) + ');',
    'warn(' + JSON.stringify(warning) + ');',
    '6 * 7;'
  ].join('\n') });
  const { result } = JSON.parse(next.content[0].text);
  assert.equal(result.value.preview, '42');
  assert.deepEqual(result.output.filter(entry => [display, warning].includes(entry.text)),
    [{ type: 'disp', text: display }, { type: 'warn', text: warning }]);
  const workspace = JSON.parse((await invoke('list_workspace')).content[0].text).result;
  assert.equal(workspace.success, true);
  assert.ok(Array.isArray(workspace.value));
  assert.ok(workspace.value.every(([name]) => name !== '_automation'));
  const help = JSON.parse((await invoke('get_help', { name: 'plot' })).content[0].text).result;
  assert.equal(help.success, true);
  assert.ok(JSON.stringify(help.value).includes('plot'));

  const bridge = new PRDC_JSLAB_BRIDGE_CLIENT({ pid: gui_desktop_pid });
  const state = await bridge.selectSession();
  await assert.rejects(bridge.request({ ...state, token: '0'.repeat(64) }, 'get_session_status'), /Unauthorized/);
  const response = await fetch('http://127.0.0.1:' + state.port + '/request', {
    method: 'POST', headers: { Authorization: 'Bearer ' + state.token, Origin: 'http://example.test' }, body: '{}',
    redirect: 'error', signal: AbortSignal.timeout(3000)
  });
  assert.equal(response.status, 403);
  await response.text();
  const entry = path.resolve(__dirname, '../../mcp/server.js');
  for(const [args, message] of [[['--pid', 'abc'], /Usage/],
    [['--pid', String(gui_desktop_pid), '--session-file', current.session_file], /Choose/]]) {
    const process_result = spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    assert.equal(process_result.status, 1);
    assert.equal(process_result.stdout, '');
    assert.ok(message.test(process_result.stderr));
  }

  const exited = spawnSync(process.execPath, ['-e', ''], { windowsHide: true, timeout: 5000 });
  assert.equal(exited.status, 0);
  const descriptor = gui_test_app.scriptPath('mcp-discovery-probe.json');
  let requests = 0;
  const canary = http.createServer((_request, reply) => {
    requests++;
    reply.end(JSON.stringify({ pid: process.pid, ready: true }));
  });
  try {
    const listening = once(canary, 'listening', { signal: AbortSignal.timeout(3000) });
    canary.listen(0, '127.0.0.1');
    await listening;
    const write = pid => fs.writeFileSync(descriptor, JSON.stringify({ pid, version: 1,
      token: '0'.repeat(64), port: canary.address().port }), { mode: 0o600 });
    const discovery = new PRDC_JSLAB_BRIDGE_CLIENT({ session_file: descriptor });
    write(process.pid);
    assert.equal((await discovery.listSessions())[0]?.pid, process.pid);
    assert.equal(requests, 1);
    write(exited.pid);
    assert.deepEqual(await discovery.listSessions(), []);
    assert.equal(requests, 1);
  } finally {
    const closed = new Promise(resolve => canary.close(resolve));
    canary.closeAllConnections();
    await closed;
    fs.rmSync(descriptor, { force: true });
  }
}, { tags: ['gui', 'native-mcp-automation'], gui_overrides: ['native-mcp-debugger'], timeout_ms: 35000,
  expected_command_errors: [/^Error: GUI MCP stdio failure(?:\r?\n|$)/] });

tests.add('Electron Settings retries MCP publication and cleans up a bridge stopped during startup', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const publication = fixtures['native-mcp-publication'];
  const bridge = new PRDC_JSLAB_BRIDGE_CLIENT({ pid: gui_desktop_pid });
  const toggle = '#mcp-sharing-toggle';
  const waitSharing = enabled => main.waitFor((toggle, enabled) => {
    const button = document.querySelector(toggle);
    return !button.disabled && (button.querySelector('str').getAttribute('sid') === '635') === enabled;
  }, 'MCP sharing is ' + (enabled ? 'connected' : 'disconnected'), 5000, toggle, enabled);

  await main.click('#settings-menu');
  await main.waitVisible(toggle);
  try {
    await waitSharing(false);
    await publication.arm('retry');
    await main.click(toggle);
    await waitSharing(true);
    const retried = await assert.waitFor(async () => {
      const state = await publication.status();
      return state.reused === 2 && state;
    }, 'concurrent starts wait for the same successful publication');
    assert.deepEqual(retried, { attempts: 3, failures: 2, reused: 2, listening: true,
      server_reused: true, running: true, published: true, pending: false });
    assert.equal(await main.evaluate(() => win_main.platform.setMcpSharing(true)), true);
    assert.deepEqual(await publication.status(), retried);
    assert.equal((await bridge.call('get_session_status')).ready, true);
    await main.click(toggle);
    await waitSharing(false);
    assert.deepEqual(await publication.status(), { ...retried, server_reused: false, running: false, published: false });
    await publication.reset();

    for(const [mode, attempts] of [['stop-listening', 0], ['stop-retry', 1]]) {
      await publication.arm(mode);
      await main.click(toggle);
      await main.waitVisible('#mcp-sharing-error');
      await waitSharing(false);
      assert.deepEqual(await publication.status(), { attempts, failures: attempts, reused: 0,
        listening: true, server_reused: false, running: false, published: false, pending: false });
      await publication.reset();
    }

    await main.click(toggle);
    await waitSharing(true);
    assert.equal((await bridge.call('get_session_status')).pid, gui_desktop_pid);
  } finally {
    await main.evaluate(() => win_main.settings._updateMcpSharing(false));
    await main.click('#settings-close');
    await main.waitVisible('#settings-container', false);
  }
}, { tags: ['gui', 'native-mcp-automation'], gui_overrides: ['native-mcp-publication'], timeout_ms: 40000 });

tests.add('The shared Electron workspace ignores a retired MCP reply and interrupts the current job', async function(assert, fixtures) {
  const { main, sandbox } = gui_desktop;
  const { replayResult } = fixtures['native-mcp-debugger'];
  const bridge = new PRDC_JSLAB_BRIDGE_CLIENT({ pid: gui_desktop_pid });
  const warning = 'GUI MCP bridge console warning';
  const error_message = 'GUI MCP bridge console error';
  const previous = await bridge.call('evaluate_code', { code: '1 + 2' });
  assert.equal(previous.result.value.preview, '3');
  const active = await bridge.call('evaluate_code', { wait_ms: 0, code:
    'globalThis.gui_mcp_cancel_waiting = true; await new Promise(() => {});' });
  const status = () => bridge.call('get_session_status');
  const result = () => bridge.call('get_execution', { execution_id: active.execution_id, wait_ms: 0 });
  try {
    await sandbox.waitFor(() => jsl.context.gui_mcp_cancel_waiting === true, 'the current real bridge job is waiting');
    await main.waitFor(() => win_main.evaluating, 'the Command Window is busy during the real MCP job');
    await assert.rejects(bridge.call('list_workspace'), /busy/);
    await replayResult(previous);
    assert.equal((await status()).execution_id, active.execution_id);
    assert.equal((await result()).status, 'running');
    assert.equal(await main.evaluate(() => win_main.evaluating), true);
  } finally {
    if((await status()).execution_id === active.execution_id) {
      assert.equal((await bridge.call('interrupt_execution')).requested, true);
    }
    await main.waitFor(() => !win_main.evaluating && win_main.debugger.state.state === 'idle', 'the interrupted MCP job returns the workspace');
    await sandbox.evaluate(() => { delete jsl.context.gui_mcp_cancel_waiting; });
  }
  const stopped = await result();
  assert.equal(stopped.result.interrupted, true);
  assert.equal(stopped.result.success, false);
  assert.equal((await status()).busy, false);

  const logged = await bridge.call('evaluate_code', { code: [
    'globalThis.__jsl_internal__._console.warn(' + JSON.stringify(warning) + ');',
    'globalThis.__jsl_internal__._console.error(' + JSON.stringify(error_message) + ');', '42;'
  ].join('\n') });
  assert.equal(logged.result.value.preview, '42');
  assert.deepEqual(logged.result.output.filter(entry => [warning, error_message].includes(entry.text)),
    [{ type: 'warn', text: warning }, { type: 'error', text: error_message }]);
}, { tags: ['gui', 'native-mcp-automation'], gui_overrides: ['native-mcp-debugger'], timeout_ms: 40000 });
