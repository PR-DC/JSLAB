/**
 * @file CLI runtime cleanup regressions
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const cp = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_CLI_SESSION } = require('../session');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();

tests.add('headless CLI uses the Windows graphics defaults and cleans up after a spawn failure', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ headless: true });
  const spawn = cp.spawn;
  let startup_args;
  cp.spawn = (_file, args, options) => {
    startup_args = args;
    return spawn(path.join(os.tmpdir(), randomUUID(), 'missing-runtime'), args, options);
  };
  let started;
  try {
    started = session.start();
  } finally {
    cp.spawn = spawn;
  }
  try {
    await assert.rejects(started, error => error.code === 'ENOENT');
    assert.equal(startup_args.includes('--cli-runtime'), true);
    if(process.platform === 'win32') {
      assert.equal(startup_args.includes('--disable-gpu'), false);
      assert.equal(startup_args.includes('--in-process-gpu'), false);
    }
    assert.equal(session.bridge, undefined);
  } finally {
    await session.close();
  }
  await assert.rejects(fs.stat(session.profile), /ENOENT/);
}, { tags: ['unit', 'cli'] });

tests.add('CLI retries a bridge timeout by polling the same execution', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ timeout: 1 });
  const operations = [];
  session.bridge = {
    async call(method, args) {
      operations.push(method);
      if(method === 'evaluate_code') return { status: 'running', execution_id: 'pending' };
      assert.equal(method, 'get_execution');
      assert.equal(args.execution_id, 'pending');
      if(operations.length === 2) throw Object.assign(Error('JSLAB bridge did not respond.'), { code: 'ETIMEDOUT' });
      return { status: 'completed', result: { success: true, value: 42 } };
    }
  };
  assert.deepEqual(await session.execute('evaluate_code'), { success: true, value: 42 });
  assert.deepEqual(operations, ['evaluate_code', 'get_execution', 'get_execution']);
  assert.equal(session.execution_id, null);
});

tests.add('CLI timeout retains its exit code when debugger interruption fails', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ timeout: 0.001 });
  const interruptionFailure = Error('Bridge is unavailable');
  session.bridge = {
    async call(method) {
      if(method === 'interrupt_execution') throw interruptionFailure;
      return { status: 'running', execution_id: 'pending' };
    }
  };
  await assert.rejects(session.execute('evaluate_code'), error =>
    error.exit_code === 124 && error.cause === interruptionFailure);
  assert.equal(session.execution_id, null);
}, { tags: ['unit', 'cli'] });

tests.add('CLI gives acknowledged shutdown time to remove isolated task profiles', async function(assert) {
  for(const acknowledged of [true, false]) {
    const session = new PRDC_JSLAB_CLI_SESSION({});
    const events = [];
    session.child = { pid: 1, exitCode: null, signalCode: null, stdin: {
      on() {},
      end() { events.push('stdin closed'); }
    } };
    session.bridge = {
      async call(method) {
        assert.equal(method, 'close_cli_session');
        if(!acknowledged) throw Error('Bridge is unavailable');
        return { closing: true };
      }
    };
    session._waitForExit = async (child, timeout) => {
      assert.equal(child, session.child);
      if(child.exitCode === null) {
        if(acknowledged) {
          assert.ok(timeout > 3000, 'Acknowledged shutdown could be killed before task profile cleanup.');
        } else {
          assert.equal(timeout, 3000);
        }
        events.push('runtime exited');
        child.exitCode = 0;
      }
      return true;
    };
    await session.close();
    assert.deepEqual(events, ['stdin closed', 'runtime exited']);
  }
}, { tags: ['unit', 'cli'] });

tests.add('Windows CLI close retires surviving children matched by the exact profile argument', async function(assert) {
  if(process.platform !== 'win32') assert.skip('Windows process cleanup test.');
  const session = new PRDC_JSLAB_CLI_SESSION({});
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'jslab-cli-test profile-'));
  session.profile = profile;
  const launch = value => cp.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);',
    '--', '--user-data-dir=' + value], {
    stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  });
  const stale = launch(profile);
  const unrelated = launch(profile + '-other');
  let descriptor;
  try {
    await Promise.all([once(stale, 'spawn'), once(unrelated, 'spawn')]);
    const descriptor_path = path.join(os.tmpdir(), 'jslab-mcp-' + stale.pid + '.json');
    await fs.writeFile(descriptor_path, '{}', { flag: 'wx' });
    descriptor = descriptor_path;
    session.child = { pid: stale.pid, exitCode: 0, signalCode: null };
    const staleExit = once(stale, 'exit', { signal: AbortSignal.timeout(5000) });
    void staleExit.catch(() => {});
    await Promise.all([session.close(), session.close()]);
    await staleExit;
    assert.equal(unrelated.exitCode, null);
    assert.equal(unrelated.signalCode, null);
    await assert.rejects(fs.stat(profile), /ENOENT/);
    await assert.rejects(fs.stat(descriptor), /ENOENT/);
  } finally {
    for(const child of [stale, unrelated]) {
      if(child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit');
        child.kill();
        await exited;
      }
    }
    await fs.rmdir(profile).catch(error => {
      if(error.code !== 'ENOENT') throw error;
    });
    if(descriptor) await fs.rm(descriptor, { force: true });
  }
}, { tags: ['integration', 'cli', 'windows'], timeout_ms: 20000 });

exports.MODULE_TESTS = tests;
