/**
 * @file JSLAB automation bridge and MCP tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for automation test fixtures.
 */
class PRDC_JSLAB_BACKEND_TESTS_AUTOMATION_TEST_HELPER {

  /**
   * Creates a bridge with controllable desktop replies.
   * @returns {Object} Test bridge and recorded messages.
   */
  static createBridge() {
    var sent = [];
    var main = {
      automation_version: 'test',
      debugger: { state: 'idle', reserve: function() {}, interrupt: async function() {
        sent.push(['debugger', 'interrupt']);
      } },
      win_main: { isDestroyed: function() {
        return false;
      }, send: function() {} },
      win_sandbox: { send: function(...args) {
        sent.push(args);
      } }
    };
    var bridge = new PRDC_JSLAB_AUTOMATION(main);
    bridge.session_file = path.join(os.tmpdir(), 'jslab-automation-test-' + crypto.randomUUID() + '.json');
    bridge.ready = true;
    return { bridge: bridge, main: main, sent: sent };
  }
}


const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { PRDC_JSLAB_AUTOMATION } = require('../automation');
const { PRDC_JSLAB_BRIDGE_CLIENT } = require('../../mcp/bridge-client');
const { createServer, parseArguments } = require('../../mcp/server');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('only CLI runtimes accept terminal shutdown requests', async function(assert) {
  var harness = PRDC_JSLAB_BACKEND_TESTS_AUTOMATION_TEST_HELPER.createBridge();
  assert.throws(function() {
    harness.bridge.dispatch('close_cli_session');
  }, /Unknown automation/);
  harness.main.cli_mode = true;
  var closed = false;
  harness.main.closeCLI = function() {
    closed = true;
  };
  assert.equal(harness.bridge.dispatch('close_cli_session').closing, true);
  await new Promise(function(resolve) {
    setTimeout(resolve, 75);
  });
  assert.equal(closed, true);
}, { tags: ['unit', 'cli', 'automation'] });

tests.add('automation serializes jobs, ignores stale replies and requests debugger interruption', function(assert) {
  var harness = PRDC_JSLAB_BACKEND_TESTS_AUTOMATION_TEST_HELPER.createBridge();
  var bridge = harness.bridge;
  var job = bridge.dispatch('evaluate_code', { code: '1 + 2' });
  assert.equal(job.status, 'running');
  assert.throws(function() {
    bridge.dispatch('list_workspace');
  }, /busy/);
  bridge.complete({ id: 'wrong', result: { success: true } });
  assert.equal(bridge.active_id, job.execution_id);
  assert.equal(bridge.dispatch('interrupt_execution').requested, true);
  assert.equal(harness.sent[1][0], 'debugger');
  assert.equal(harness.sent[1][1], 'interrupt');
  assert.equal(bridge.busy, true);
  bridge.captureConsole('warning', 'renderer warning');
  bridge.captureConsole('error', 'renderer error');
  bridge.complete({ id: job.execution_id, result: { success: true, value: 3 } });
  const result = bridge.dispatch('get_execution', { execution_id: job.execution_id }).result;
  assert.equal(result.value, 3);
  assert.deepEqual(result.output, [
    { type: 'warn', text: 'renderer warning' },
    { type: 'error', text: 'renderer error' }
  ]);
  assert.equal(bridge.busy, false);
  bridge.dispatch('list_workspace');
  bridge.reset();
  assert.equal(bridge.ready, false);
  assert.equal(bridge.jobs.get(Array.from(bridge.jobs.keys())[1]).result.success, false);
}, { tags: ['unit', 'automation'] });

tests.add('automation retains only twenty jobs and rejects operations before readiness', function(assert) {
  var bridge = PRDC_JSLAB_BACKEND_TESTS_AUTOMATION_TEST_HELPER.createBridge().bridge;
  var first_id;
  for(var i = 0; i < 21; i++) {
    var job = bridge.dispatch('list_workspace');
    if(i === 0) {
      first_id = job.execution_id;
    }
    bridge.complete({ id: job.execution_id, result: { success: true } });
  }
  assert.equal(bridge.jobs.size, 20);
  assert.throws(function() {
    bridge.dispatch('get_execution', { execution_id: first_id });
  }, /expired/);
  bridge.reset();
  assert.throws(function() {
    bridge.dispatch('evaluate_code', { code: '1' });
  }, /not ready/);
}, { tags: ['unit', 'automation'] });

tests.add('concurrent and repeated MCP start requests reuse one listening bridge', async function(assert) {
  const { bridge } = PRDC_JSLAB_BACKEND_TESTS_AUTOMATION_TEST_HELPER.createBridge();
  const start = bridge._start.bind(bridge);
  let starts = 0;
  bridge._start = () => {
    starts++;
    return start();
  };
  try {
    await Promise.all([bridge.start(), bridge.start(), bridge.start()]);
    const server = bridge.server;
    assert.ok(server?.listening);
    await bridge.start();
    assert.equal(bridge.server, server);
    assert.equal(starts, 1);
    const client = new PRDC_JSLAB_BRIDGE_CLIENT({ session_file: bridge.session_file });
    assert.equal((await client.call('get_session_status')).ready, true);
  } finally {
    bridge.stop();
  }
  assert.equal(fs.existsSync(bridge.session_file), false);
}, { tags: ['unit', 'automation'] });

tests.add('automation retries a temporarily locked descriptor rename', async function(assert) {
  const { bridge } = PRDC_JSLAB_BACKEND_TESTS_AUTOMATION_TEST_HELPER.createBridge();
  const rename = fs.renameSync;
  let attempts = 0;
  fs.renameSync = (source, target) => {
    if(target === bridge.session_file && ++attempts < 3) {
      throw Object.assign(Error('Descriptor is temporarily locked.'), { code: 'EPERM' });
    }
    return rename(source, target);
  };
  try {
    await bridge.start();
    assert.equal(attempts, 3);
    const client = new PRDC_JSLAB_BRIDGE_CLIENT({ session_file: bridge.session_file });
    assert.equal((await client.call('get_session_status')).ready, true);
  } finally {
    fs.renameSync = rename;
    bridge.stop();
  }
  assert.equal(fs.existsSync(bridge.session_file), false);
}, { tags: ['unit', 'automation'] });

tests.add('automation stop during a locked descriptor retry leaves no credentials behind', async function(assert) {
  const { bridge } = PRDC_JSLAB_BACKEND_TESTS_AUTOMATION_TEST_HELPER.createBridge();
  const rename = fs.renameSync;
  let pendingFile;
  fs.renameSync = (source, target) => {
    if(target === bridge.session_file) {
      pendingFile = source;
      bridge.stop();
      throw Object.assign(Error('Descriptor is temporarily locked.'), { code: 'EBUSY' });
    }
    return rename(source, target);
  };
  try {
    await bridge.start();
    assert.equal(bridge.server, null);
    assert.ok(pendingFile);
    assert.equal(fs.existsSync(pendingFile), false);
    assert.equal(fs.existsSync(bridge.session_file), false);
  } finally {
    fs.renameSync = rename;
    bridge.stop();
  }
}, { tags: ['unit', 'automation'] });

tests.add('automation stop while the bridge is listening settles startup before publishing', async function(assert) {
  const { bridge } = PRDC_JSLAB_BACKEND_TESTS_AUTOMATION_TEST_HELPER.createBridge();
  try {
    const starting = bridge.start();
    bridge.stop();
    await starting;
    assert.equal(bridge.server, null);
    assert.equal(fs.existsSync(bridge.session_file), false);
  } finally {
    bridge.stop();
  }
}, { tags: ['unit', 'automation'] });

tests.add('automation HTTP authenticates, rejects browser origins and cleans session credentials', async function(assert) {
  var harness = PRDC_JSLAB_BACKEND_TESTS_AUTOMATION_TEST_HELPER.createBridge();
  var bridge = harness.bridge;
  fs.writeFileSync(bridge.session_file, '{"stale":true}');
  try {
    const startup = bridge.start();
    const server = bridge.server;
    await Promise.all([startup, bridge.start()]);
    await bridge.start();
    assert.equal(bridge.server, server);
    var client = new PRDC_JSLAB_BRIDGE_CLIENT({ session_file: bridge.session_file });
    var sessions = await client.listSessions();
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].token, undefined);
    assert.equal((await client.call('get_session_status')).ready, true);
    var state = client.readSession(bridge.session_file);
    var denied = false;
    try {
      await client.request(Object.assign({}, state, { token: '0'.repeat(64) }), 'get_session_status');
    } catch(err) {
      denied = /Unauthorized/.test(err.message);
    }
    assert.ok(denied);
    var status = await new Promise(function(resolve, reject) {
      var req = http.request({ hostname: '127.0.0.1', port: state.port, method: 'POST',
        path: '/request', headers: { Authorization: 'Bearer ' + state.token,
          Origin: 'http://example.test' } }, function(res) {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end('{}');
    });
    assert.equal(status, 403);
    var running = await client.call('evaluate_code', { code: '1', wait_ms: 0 });
    assert.equal(running.status, 'running');
    bridge.complete({ id: running.execution_id, result: { success: false, error: 'test error' } });
    var completed = await client.call('get_execution', { execution_id: running.execution_id });
    assert.equal(completed.result.error, 'test error');
  } finally {
    bridge.stop();
  }
  assert.equal(fs.existsSync(bridge.session_file), false);
}, { tags: ['integration', 'automation'] });

tests.add('MCP discovery skips loopback requests for descriptors whose process exited', async function(assert) {
  const { spawnSync } = require('node:child_process');
  const child = spawnSync(process.execPath, ['-e', ''], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, timeout: 5000
  });
  assert.equal(child.status, 0);
  const client = new PRDC_JSLAB_BRIDGE_CLIENT({ session_file: 'exited-test-runtime.json' });
  client.readSession = () => ({ pid: child.pid });
  let requests = 0;
  client.request = async () => { requests++; return { pid: child.pid }; };
  assert.deepEqual(await client.listSessions(), []);
  assert.equal(requests, 0);
}, { tags: ['unit', 'automation'] });

tests.add('MCP discovers tools and resources, validates arguments and reports execution failures', async function(assert) {
  var harness = PRDC_JSLAB_BACKEND_TESTS_AUTOMATION_TEST_HELPER.createBridge();
  var bridge = harness.bridge;
  harness.main.win_sandbox.send = function(channel, action, request) {
    if(action === 'automation-request') {
      setTimeout(function() {
        bridge.complete({ id: request.id, result: { success: false, error: 'script failed' } });
      }, 5);
    }
  };
  await bridge.start();
  var server = createServer({ session_file: bridge.session_file });
  var client = new Client({ name: 'jslab-test', version: '1.0' });
  var transports = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(transports[0]);
    await client.connect(transports[1]);
    var tools = await client.listTools();
    assert.equal(tools.tools.length, 26);
    for(const name of ['clear_breakpoints', 'set_exception_pause', 'select_debug_target']) {
      assert.ok(tools.tools.some(tool => tool.name === name));
    }
    assert.ok(tools.tools.some(function(tool) {
      return tool.name === 'export_figure';
    }));
    var guide = await client.readResource({ uri: 'jslab://agent-guide' });
    assert.ok(guide.contents[0].text.includes('get_session_status'));
    var mcp_guide = await client.readResource({ uri: 'jslab://mcp-guide' });
    assert.ok(mcp_guide.contents[0].text.startsWith('## MCP server'));
    assert.ok(mcp_guide.contents[0].text.includes('### Connect an agent'));
    assert.equal(mcp_guide.contents[0].text.includes('## Code references'), false);
    var status = await client.callTool({ name: 'get_session_status', arguments: {} });
    assert.equal(JSON.parse(status.content[0].text).ready, true);
    var result = await client.callTool({ name: 'evaluate_code', arguments: { code: 'throw Error()' } });
    assert.equal(result.isError, true);
    assert.equal(JSON.parse(result.content[0].text).result.error, 'script failed');
    var invalid = await client.callTool({ name: 'evaluate_code', arguments: { code: 123 } });
    assert.equal(invalid.isError, true);
    assert.throws(function() {
      parseArguments(['--pid', 'abc']);
    }, /Usage/);
    assert.throws(function() {
      parseArguments(['--pid', '1', '--session-file', 'x']);
    }, /Choose/);
  } finally {
    await client.close();
    await server.close();
    bridge.stop();
  }
}, { tags: ['integration', 'automation'] });

exports.MODULE_TESTS = tests;
