/**
 * @file JSLAB system submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for system test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER {

  /**
   * Creates system mock.
   * @returns {Object}
   */
  static createSystemMock() {
    var calls = [];
    var mock = {
      inter: {
        env: {
          sendPty: function(action, data) {
            calls.push({ action: action, data: data });
            if(action === 'create') {
              return 7;
            }
            return true;
          },
          execSync: function() {
            return Buffer.from('ok');
          },
          exec: function() {
            return { pid: 11 };
          },
          spawn: function() {
            return { pid: 22 };
          },
          error: function() {}
        },
        format: {
          isFunction: function(value) {
            return typeof value === 'function';
          }
        }
      }
    };
    return {
      calls: calls,
      mock: mock,
      system: new PRDC_JSLAB_LIB_SYSTEM(mock)
    };
  }
}


const { PRDC_JSLAB_LIB_SYSTEM } = require('../system');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('system/exec/spawn delegate to environment API', function(assert) {
  var setup = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  assert.equal(setup.system.system('echo ok'), 'ok');
  assert.equal(setup.system.exec('dummy').pid, 11);
  assert.equal(setup.system.spawn('dummy').pid, 22);
}, { tags: ['unit', 'system'] });

tests.add('system commands preserve a host failure result', function(assert) {
  const { system, mock } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  mock.inter.env.execSync = () => false;
  assert.deepEqual([system.system('echo test'), system.getTaskList(), system.killProcess(123)], [false, false, false]);
}, { tags: ['unit', 'system'] });

tests.add('killProcess dispatches only valid positive process IDs', function(assert) {
  const { system, mock } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  const commands = [];
  mock.inter.env.execSync = command => { commands.push(command); return Buffer.from('ok'); };
  assert.deepEqual([0, -1, 0.5, Infinity, '123abc'].map(pid => system.killProcess(pid)), Array(5).fill(false));
  assert.deepEqual(commands, []);
  assert.equal(system.killProcess(123), 'ok');
  assert.equal(system.killProcess('456'), 'ok');
  assert.deepEqual(commands, ['taskkill /pid 123 /T /F', 'taskkill /pid 456 /T /F']);
}, { tags: ['unit', 'system'] });

tests.add('isProgramRunning matches only the requested image name and handles names with spaces', function(assert) {
  const { system, mock } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  let queries = 0;
  mock.inter.env.execSync = command => {
    queries++;
    if(command === 'tasklist') {
      return Buffer.from('FreeCAD.exe-helper.exe  101 Console  1\r\nFreeCAD.exe  202 Console  1');
    }
    assert.equal(command, 'tasklist /fo csv /nh');
    return Buffer.from([
      '"FreeCAD.exe-helper.exe","101","Console","1","20,000 K"',
      '"FreeCAD.exe","202","Console","1","30,000 K"',
      '"FREECAD.EXE","303","Console","1","30,000 K"',
      '"Example Tool.exe","404","Console","1","30,000 K"'
    ].join('\r\n'));
  };
  assert.deepEqual(system.isProgramRunning('freecad.exe'), [true, [202, 303]]);
  assert.deepEqual(system.isProgramRunning('example tool'), [true, [404]]);
  assert.deepEqual(system.isProgramRunning('tool.exe'), [false, []]);
  assert.deepEqual(system.isProgramRunning(' '), [false, []]);
  assert.equal(queries, 3);
}, { tags: ['unit', 'system'] });

tests.add('spawnTerminal registers terminal and sends create action', function(assert) {
  var setup = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  var terminal = setup.system.spawnTerminal(['cmd.exe', ['/c', 'echo hi']], function() {}, function() {});
  assert.equal(terminal.id, 7);
  assert.ok(setup.system.open_terminals.hasOwnProperty(7));
  assert.equal(setup.calls[0].action, 'create');
}, { tags: ['unit', 'system'] });

tests.add('terminal.write sends base64 payload through pty bridge', function(assert) {
  var setup = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  var terminal = setup.system.spawnTerminal(['cmd.exe'], function() {}, function() {});
  terminal.write('abc');
  var write_call = setup.calls.find(function(call) {
    return call.action === 'write';
  });
  assert.ok(!!write_call);
  assert.equal(write_call.data.id, 7);
  assert.equal(Buffer.from(write_call.data.buffer, 'base64').toString('utf8'), 'abc');
}, { tags: ['unit', 'system'] });

tests.add('pty data events are forwarded and decoded', function(assert) {
  var setup = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  var received = '';
  setup.system.spawnTerminal(['cmd.exe'], function(chunk) {
    received += chunk;
  }, function() {});

  setup.system._onPtyData({
    type: 'data',
    id: 7,
    buffer: Buffer.from('hello', 'utf8').toString('base64')
  });

  assert.equal(received, 'hello');
}, { tags: ['unit', 'system'] });

tests.add('PTY callback activity samples the workspace while the terminal owns it', async function(assert) {
  const { system, mock } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  const views = [];
  let value, finish;
  mock.ready = true;
  mock._scheduleActivityWorkspaceRefresh = () => views.push(value);
  const terminal = system.spawnTerminal(['cmd.exe'], async chunk => {
    value = chunk;
    await new Promise(resolve => { finish = resolve; });
    value = 'finished';
  });
  try {
    system._onPtyData({ type: 'data', id: terminal.id, buffer: Buffer.from('first').toString('base64') });
    assert.deepEqual(views, ['first']);
    finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(views, ['first', 'finished']);
    system._onPtyData({ type: 'data', id: terminal.id, buffer: Buffer.from('last').toString('base64') });
    terminal.kill();
    finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(views, ['first', 'finished', 'last']);
  } finally {
    finish?.();
    terminal.kill();
  }
}, { tags: ['unit', 'system'] });

tests.add('PTY reports asynchronous callbacks only while the workspace owns the notification', async function(assert) {
  const { system, mock } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  const reports = [], failures = [];
  mock.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  mock.inter.execution = { generation: 0 };
  const callback = () => ({ then: (_resolve, reject) => { failures.push(reject); } });
  const terminal = system.spawnTerminal(['cmd.exe'], callback, callback);
  system._onPtyData({ type: 'data', id: terminal.id, buffer: 'dGVzdA==' });
  system._onPtyData({ type: 'data', id: terminal.id, buffer: 'dGVzdA==' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(failures.length, 2);
  failures[0](Error('Live data failed'));
  await new Promise(resolve => setImmediate(resolve));
  system._onPtyData({ type: 'exit', id: terminal.id });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(failures.length, 3);
  failures[1](Error('Closed data failed'));
  failures[2](Error('Exit notification failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reports, ['Live data failed', 'Exit notification failed']);
}, { tags: ['unit', 'system'] });

tests.add('a PTY output subscription observes a shared pending promise only once', async function(assert) {
  const { system, mock } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  const runtime = typeof jsl === 'undefined' ? undefined : jsl;
  mock._Promise = runtime?._Promise || Promise;
  mock.override = runtime?.override;
  const reports = [];
  mock.inter.eval = { reportAsyncError: error => reports.push(error.message) };

  for(const PromiseClass of new Set([mock._Promise, runtime?.context.Promise || Promise])) {
    let reject, received = 0;
    const before = Object.keys(runtime?.started_promises || {}).length;
    const pending = new PromiseClass((_resolve, fail) => { reject = fail; });
    const terminal = system.spawnTerminal(['cmd.exe'], () => { received++; return pending; });
    try {
      for(let i = 0; i < 100; i++) system._onPtyData({ type: 'data', id: terminal.id, buffer: 'dGVzdA==' });
      await new mock._Promise(resolve => setImmediate(resolve));
      if(runtime) assert.ok(Object.keys(runtime.started_promises).length <= before + 2);
      reject(Error('shared PTY failure'));
      await new mock._Promise(resolve => setImmediate(resolve));
      assert.equal(received, 100);
      assert.deepEqual(reports.splice(0), ['shared PTY failure']);
    } finally {
      terminal.kill();
    }
  }
}, { tags: ['unit', 'system'] });

tests.add('pty exit event removes terminal and calls onExit', function(assert) {
  var setup = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  var exited = 0;
  setup.system.spawnTerminal(['cmd.exe'], function() {}, function() {
    exited += 1;
  });

  setup.system._onPtyData({
    type: 'exit',
    id: 7
  });

  assert.equal(exited, 1);
  assert.equal(setup.system.open_terminals.hasOwnProperty(7), false);
}, { tags: ['unit', 'system'] });

tests.add('throwing PTY callbacks report errors without interrupting output or exit dispatch', async function(assert) {
  const { system, mock } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  const chunks = [], reports = [];
  mock.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  const terminal = system.spawnTerminal(['cmd.exe'], chunk => {
    chunks.push(chunk);
    if(chunk === 'first') throw Error('Data callback failed');
  }, () => { throw Error('Exit callback failed'); });
  for(const chunk of ['first', 'second']) {
    system._onPtyData({ type: 'data', id: terminal.id, buffer: Buffer.from(chunk).toString('base64') });
  }
  system._onPtyData({ type: 'exit', id: terminal.id });
  system._onPtyData({ type: 'exit', id: terminal.id });
  await Promise.resolve();
  assert.deepEqual(chunks, ['first', 'second']);
  assert.deepEqual(reports, ['Data callback failed', 'Exit callback failed']);
  assert.deepEqual(system.open_terminals, {});
}, { tags: ['unit', 'system'] });

tests.add('explicitly stopped terminals retire workspace callbacks and cannot be written again', function(assert) {
  const { system, calls } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  const received = [];
  const terminal = system.spawnTerminal(['cmd.exe'], chunk => received.push(chunk), () => received.push('exit'));
  assert.equal(terminal.kill(), true);
  assert.deepEqual(system.open_terminals, {});
  system._onPtyData({ type: 'data', id: terminal.id, buffer: 'bGF0ZQ==' });
  system._onPtyData({ type: 'exit', id: terminal.id });
  assert.equal(terminal.write('late'), false);
  assert.equal(terminal.kill(), false);
  assert.deepEqual(received, []);
  assert.deepEqual(calls.map(call => call.action), ['create', 'kill']);
});

tests.add('a PTY created after workspace clear is killed before it is exposed', function(assert) {
  const { system, mock, calls } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  const send = mock.inter.env.sendPty;
  mock.inter.env.sendPty = (action, data) => {
    if(action === 'create') system._clear();
    return send(action, data);
  };
  assert.equal(system.spawnTerminal(['cmd.exe']), false);
  assert.deepEqual(calls.map(call => call.action), ['create', 'kill']);
  assert.deepEqual(system.open_terminals, {});
}, { tags: ['unit', 'system'] });

tests.add('unavailable native PTYs leave no terminal registered in the workspace', function(assert) {
  const { system, mock } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  mock.inter.env.sendPty = () => false;
  assert.equal(system.spawnTerminal(['cmd.exe']), false);
  assert.deepEqual(system.open_terminals, {});
});

tests.add('clear kills only tracked terminals and ignores their queued events', function(assert) {
  var setup = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  var exits = 0;
  setup.system.spawnTerminal(['cmd.exe'], function() {}, function() { exits++; });
  setup.system._clear();
  setup.system._clear();
  setup.system._onPtyData({ type: 'exit', id: 7 });
  assert.deepEqual(setup.system.open_terminals, {});
  assert.equal(exits, 0);
  assert.deepEqual(setup.calls.slice(1), [{ action: 'kill', data: { id: 7 } }]);
}, { tags: ['unit', 'system'] });

tests.add('clear attempts every tracked terminal when one terminal fails to close', function(assert) {
  const { system } = PRDC_JSLAB_SANDBOX_TESTS_SYSTEM_TEST_HELPER.createSystemMock();
  const closed = [];
  system.open_terminals = {
    7: { kill() { throw Error('PTY transport closed'); } },
    8: { kill() { closed.push(8); } }
  };
  assert.throws(() => system._clear(), /PTY transport closed/);
  assert.deepEqual(closed, [8]);
  assert.deepEqual(system.open_terminals, {});
}, { tags: ['unit', 'system'] });

if(globalThis.jsl && typeof process === 'object' && process.versions?.electron && process.platform === 'win32') {
  tests.add('A native PTY delivers final output before exit and releases its session', async function(assert) {
    const { jsl } = globalThis;
    const marker = 'JSLAB_NATIVE_PTY_FINAL_OUTPUT';
    let output = '';
    let notify_exit;
    const exited = new Promise(resolve => { notify_exit = resolve; });
    const terminal = jsl.context.spawnTerminal(
      ['cmd.exe', ['/d', '/q', '/c', 'echo ' + marker]],
      chunk => { output += chunk; },
      () => notify_exit(output));
    assert.ok(terminal);

    let timeout;
    try {
      const final_output = await Promise.race([
        exited,
        new Promise((resolve, reject) => {
          timeout = setTimeout(() => reject(Error('Native PTY did not send an exit event')), 5000);
        })
      ]);
      assert.ok(final_output.includes(marker));
      assert.equal(terminal.write('late'), false);
      assert.equal(jsl.inter.env.sendPty('listSessions').some(session => session.id === terminal.id), false);
    } finally {
      clearTimeout(timeout);
      terminal.kill();
    }
  }, { tags: ['integration', 'system'], timeout_ms: 10000 });
}

exports.MODULE_TESTS = tests;
