/**
 * @file JSLAB system submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();


tests.add('system, exec and spawn capture real Windows command output', async function(assert) {
  const shell = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
  assert.equal(system('echo GUI_SYSTEM_SYNC').trim(), 'GUI_SYSTEM_SYNC');
  const executed = await new jsl._Promise((resolve, reject) => {
    exec('echo GUI_SYSTEM_EXEC', (error, stdout) => error ? reject(error) : resolve(stdout));
  });
  assert.equal(executed.trim(), 'GUI_SYSTEM_EXEC');
  const child = spawn(shell, ['/d', '/q', '/c', 'echo GUI_SYSTEM_SPAWN']);
  try {
    assert.ok(child.pid > 0);
    let output = '';
    child.stdout.on('data', chunk => { output += String(chunk); });
    const code = await new jsl._Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    assert.equal(code, 0);
    assert.equal(output.trim(), 'GUI_SYSTEM_SPAWN');
  } finally {
    if(child.exitCode === null) child.kill();
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-processes'] });

tests.add('system reports the failure of a real nonzero Windows command', async function(assert) {
  assert.throws(() => system('exit /b 19'), /@system:.*Command failed/s);
  assert.equal(system('echo GUI_SYSTEM_RECOVERED').trim(), 'GUI_SYSTEM_RECOVERED');
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-processes'] });

tests.add('killProcess terminates only PIDs of processes started for the test', async function(assert) {
  const shell = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
  for(const input of [pid => pid, pid => String(pid)]) {
    const child = spawn(shell, ['/d', '/q']);
    try {
      assert.ok(child.pid > 0);
      const exited = new jsl._Promise(resolve => { child.once('exit', resolve); });
      assert.equal(typeof killProcess(input(child.pid)), 'string');
      await exited;
      assert.ok(child.exitCode !== null || child.signalCode !== null);
    } finally {
      if(child.exitCode === null && child.signalCode === null) child.kill();
    }
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-processes'] });

tests.add('killProcess rejects invalid process IDs before host execution', function(assert) {
  const invalid = [0, -1, 0.5, Infinity, '123abc'];
  assert.deepEqual(invalid.map(pid => killProcess(pid)), Array(invalid.length).fill(false));
}, { tags: ['command-window', 'runtime-system'] });

tests.add('isProgramRunning matches a real image name with spaces and rejects partial matches', async function(assert, directory) {
  const shell = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
  const source = jsl.inter.env.pathIsAbsolute(shell) ? shell : pathJoin(process.env.SystemRoot, 'System32', 'cmd.exe');
  const name = 'JSLAB GUI Process Probe';
  const image = pathJoin(directory, name + '.exe');
  assert.ok(copyFile(source, image) !== false);
  const child = spawn(image, ['/d', '/q']);
  try {
    assert.ok(child.pid > 0);
    await assert.waitFor(() => isProgramRunning(name)[1].includes(child.pid), 'tasklist returns the named test process');
    assert.ok(isProgramRunning((name + '.exe').toUpperCase())[1].includes(child.pid));
    assert.deepEqual(isProgramRunning('GUI Process Probe'), [false, []]);
    assert.deepEqual(isProgramRunning(' '), [false, []]);
  } finally {
    if(child.exitCode === null && child.signalCode === null) {
      const exited = new jsl._Promise(resolve => { child.once('exit', resolve); });
      child.kill();
      await exited;
    }
  }
  assert.ok(!isProgramRunning(name)[1].includes(child.pid));
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-processes'], workspace_directory: {} });

tests.add('spawnTerminal creates a registered native PTY with a live process', async function(assert) {
  const { env, system } = jsl.inter;
  const terminal = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']]);
  try {
    assert.ok(terminal.id > 0);
    assert.equal(system.open_terminals[terminal.id]?.id, terminal.id);
    await assert.waitFor(() => env.sendPty('listSessions').find(entry => entry.id === terminal.id)?.pid > 0,
      'native PTY publishes its Windows shell PID');
  } finally {
    terminal?.kill?.();
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-pty'] });

tests.add('terminal.write round-trips non-ASCII text through the native PTY', async function(assert) {
  let output = '';
  const terminal = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']],
    chunk => { output += chunk; });
  try {
    assert.ok(terminal);
    assert.equal(terminal.write('chcp 65001 > nul & echo GUI_PTY_CAF\u00c9_%RANDOM%\r'), true);
    await assert.waitFor(() => /GUI_PTY_CAF\u00c9_\d+/.test(output), 'UTF-8 terminal text with expanded shell value');
  } finally {
    terminal?.kill?.();
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-pty'] });

tests.add('native PTY output arrives as decoded strings', async function(assert) {
  const chunks = [];
  const terminal = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']],
    chunk => { chunks.push(chunk); });
  try {
    assert.ok(terminal);
    terminal.write('echo GUI_PTY_DECODE_%RANDOM%\r');
    await assert.waitFor(() => /GUI_PTY_DECODE_\d+/.test(chunks.join('')), 'decoded terminal output arrives');
    assert.ok(chunks.every(chunk => typeof chunk === 'string'));
  } finally {
    terminal?.kill?.();
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-pty'] });

tests.add('native PTY callbacks publish workspace changes before and after awaiting', async function(assert) {
  const { main } = gui_test_app;
  const type = '#workspace [variable="gui_pty_workspace_value"] .col-2';
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'globalThis.gui_pty_workspace_output = "";',
      'globalThis.gui_pty_workspace_terminal = spawnTerminal([process.env.ComSpec || "cmd.exe", ["/d", "/q"]], async chunk => {',
      '  gui_pty_workspace_output += chunk;',
      '  if(!/GUI_PTY_SAMPLE_\\d+/.test(gui_pty_workspace_output) || globalThis.gui_pty_workspace_release) return;',
      '  globalThis.gui_pty_workspace_value = 1;',
      '  await new jsl._Promise(resolve => { globalThis.gui_pty_workspace_release = resolve; });',
      '  if(globalThis.gui_pty_workspace_terminal) gui_pty_workspace_value = "finished";',
      '});',
      'gui_pty_workspace_terminal.write("echo GUI_PTY_SAMPLE_%RANDOM%\\r");'
    ].join('\n'), 'gui-pty-workspace-scheduled');
    await main.waitFor(selector => document.querySelector(selector)?.textContent === 'number',
      'the live PTY callback publishes its first workspace value', 10000, type);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'jsl._setTimeout(gui_pty_workspace_release, 150);', 'gui-pty-workspace-release-scheduled');
    await main.waitFor(selector => document.querySelector(selector)?.textContent === 'string',
      'the settled PTY callback publishes its final workspace value', 10000, type);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'globalThis.gui_pty_workspace_terminal?.kill?.(); delete globalThis.gui_pty_workspace_terminal;',
      'globalThis.gui_pty_workspace_release?.(); delete globalThis.gui_pty_workspace_release;',
      'delete globalThis.gui_pty_workspace_output; delete globalThis.gui_pty_workspace_value;'
    ].join('\n'), 'gui-pty-workspace-removed');
  }
}, { tags: ['gui', 'runtime-system'], gui_requires: ['windows-pty'], timeout_ms: 35000 });

tests.add('live PTY data and exit callbacks report errors and retired data cannot report', async function(assert) {
  let output = '';
  let fail_live;
  let fail_retired;
  let exited = false;
  const terminal = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']], chunk => {
    output += chunk;
    if(!fail_live && /GUI_PTY_LIVE_\d+/.test(output)) {
      return new jsl._Promise((_resolve, reject) => { fail_live = reject; });
    }
    if(!fail_retired && /GUI_PTY_RETIRED_\d+/.test(output)) {
      return new jsl._Promise((_resolve, reject) => { fail_retired = reject; });
    }
  }, async () => {
    exited = true;
    throw Error('GUI PTY exit notification failed');
  });
  try {
    terminal.write('echo GUI_PTY_LIVE_%RANDOM%\r');
    await assert.waitFor(() => fail_live, 'PTY live callback is pending');
    fail_live(Error('GUI PTY live data failed'));
    await assert.waitFor(() => jsl.last_error_details?.message === 'GUI PTY live data failed', 'live PTY failure reported');
    terminal.write('echo GUI_PTY_RETIRED_%RANDOM%\r');
    await assert.waitFor(() => fail_retired, 'PTY final callback is pending');
    terminal.write('exit\r');
    await assert.waitFor(() => exited && jsl.last_error_details?.message === 'GUI PTY exit notification failed', 'exit failure reported');
    fail_retired(Error('GUI PTY retired data failed'));
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 30));
  } finally {
    terminal?.kill?.();
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-pty'], expected_command_errors: [/^Error: GUI PTY live data failed(?:\n|$)/, /^Error: GUI PTY exit notification failed(?:\n|$)/] });

tests.add('a live PTY output subscription observes the same pending promise only once', async function(assert) {
  for(const [PromiseClass, description] of [[jsl._Promise, 'native'], [Promise, 'workspace']]) {
    let reject;
    const pending = new PromiseClass((_resolve, fail) => { reject = fail; });
    const before = jsl.promises_number;
    let output = '';
    let received = 0;
    const terminal = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']], chunk => {
      output += chunk;
      received++;
      return pending;
    });
    try {
      for(let index = 0; index < 6; index++) {
        const marker = 'GUI_PTY_SHARED_' + index + '_';
        const match = new RegExp(marker + '\\d+');
        terminal.write('echo ' + marker + '%RANDOM%\r');
        await assert.waitFor(() => match.test(output), 'shell wrote sample ' + index);
      }
      assert.ok(received >= 6);
      assert.ok(jsl.promises_number <= before + 1);
      reject(Error('GUI shared ' + description + ' PTY failure'));
      await assert.waitFor(() => jsl.last_error_details?.message === 'GUI shared ' + description + ' PTY failure',
        'shared ' + description + ' failure reported');
    } finally {
      terminal?.kill?.();
    }
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-pty'], timeout_ms: 20000, expected_command_errors: [/^Error: GUI shared native PTY failure(?:\n|$)/, /^Error: GUI shared workspace PTY failure(?:\n|$)/] });

tests.add('a real PTY exit removes the session and calls onExit once', async function(assert) {
  const { env, system } = jsl.inter;
  let exits = 0;
  const terminal = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']], undefined, () => { exits++; });
  try {
    assert.ok(terminal);
    terminal.write('exit\r');
    await assert.waitFor(() => exits === 1, 'real shell exited');
    assert.equal(Object.hasOwn(system.open_terminals, terminal.id), false);
    assert.equal(env.sendPty('listSessions').some(entry => entry.id === terminal.id), false);
    assert.equal(terminal.kill(), false);
    assert.equal(exits, 1);
  } finally {
    terminal?.kill?.();
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-pty'] });

tests.add('throwing native PTY callbacks report once and later output still arrives', async function(assert) {
  let output = '';
  let failed = false;
  let exited = false;
  const terminal = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']], chunk => {
    output += chunk;
    if(!failed && /GUI_PTY_FIRST_\d+/.test(output)) {
      failed = true;
      throw Error('GUI PTY data callback failed');
    }
  }, () => { exited = true; throw Error('GUI PTY exit callback failed'); });
  try {
    terminal.write('echo GUI_PTY_FIRST_%RANDOM%\r');
    await assert.waitFor(() => failed, 'first marker arrived');
    terminal.write('echo GUI_PTY_SECOND_%RANDOM%\r');
    await assert.waitFor(() => /GUI_PTY_SECOND_\d+/.test(output), 'second marker arrived after the callback threw');
    terminal.write('exit\r');
    await assert.waitFor(() => exited, 'real exit callback ran');
  } finally {
    terminal?.kill?.();
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-pty'], expected_command_errors: [/^Error: GUI PTY data callback failed(?:\n|$)/, /^Error: GUI PTY exit callback failed(?:\n|$)/] });

tests.add('explicitly stopping a real PTY drops queued data and rejects later writes', async function(assert) {
  const { env, system } = jsl.inter;
  let callbacks = 0;
  const terminal = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']],
    () => { callbacks++; }, () => { callbacks++; });
  try {
    assert.ok(terminal);
    terminal.write('echo GUI_PTY_QUEUED_%RANDOM%\r');
    const before = callbacks;
    assert.equal(terminal.kill(), true);
    assert.equal(terminal.write('echo LATE\r'), false);
    assert.equal(terminal.kill(), false);
    assert.equal(Object.hasOwn(system.open_terminals, terminal.id), false);
    assert.equal(env.sendPty('listSessions').some(entry => entry.id === terminal.id), false);
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 40));
    assert.equal(callbacks, before);
  } finally {
    terminal?.kill?.();
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-pty'] });

tests.add('a real PTY started after workspace clear is stopped before it is exposed', function(assert) {
  const { env, execution, system } = jsl.inter;
  const previous = env.sendPty('listSessions').map(entry => entry.id);
  const generation = execution.generation;
  let reads = 0;
  const environment = {
    ...process.env,
    get JSLAB_GUI_PTY_EPOCH() {
      reads++;
      execution.clearWorkspaceResources();
      return 'retired';
    }
  };
  const terminal = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q'], { env: environment }]);
  try {
    assert.equal(reads, 1);
    assert.ok(execution.generation > generation);
    assert.equal(terminal, false);
    assert.deepEqual(Object.keys(system.open_terminals), []);
    assert.deepEqual(env.sendPty('listSessions').map(entry => entry.id), previous);
  } finally {
    terminal?.kill?.();
  }
}, { tags: ['command-window', 'runtime-system-boundary'], gui_requires: ['windows-pty'] });

tests.add('Web system commands report the native process restriction', async function(assert) {
  const { main } = gui_test_app;
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'browser restriction for Windows process operations', fun: function(assert) {
    const unavailable = /Child process execution is not available in web mode/;
    assert.throws(() => system('echo workspace'), unavailable);
    assert.throws(() => exec('echo workspace'), unavailable);
    assert.throws(() => spawn('cmd.exe'), unavailable);
    assert.throws(() => getTaskList(), unavailable);
  } }, assert);
  await main.waitFor(() => [...document.querySelectorAll('#command-window-messages .warn')].some(entry =>
    entry.textContent.includes('Child process execution is not available in web mode')), 'native process restriction shown');
}, { tags: ['gui', 'runtime-system-boundary'], gui_requires: ['browser-runtime'] });

tests.add('the Web Command Window reports unavailable PTYs without registering a terminal', async function(assert) {
  const { system } = jsl.inter;
  const before = Object.keys(system.open_terminals);
  assert.throws(() => spawnTerminal(['cmd.exe']), /PTY support is not available in web mode/);
  assert.deepEqual(Object.keys(system.open_terminals), before);
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['browser-runtime'] });

tests.add('workspace clear closes its live PTYs but preserves the application Terminal session', async function(assert) {
  const { terminal } = gui_desktop;
  const getApplicationSession = () => ipcRenderer.sendSync('sync-message', 'pty', { action: 'listSessions' })
    .find(entry => entry.id === win_terminal.pty_id && entry.pid > 0);
  const before = await terminal.waitFor(getApplicationSession, 'application Terminal session is registered');
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'clear workspace PTYs', fun: async function(assert) {
    const { env, execution, system } = jsl.inter;
    const previous = env.sendPty('listSessions').map(entry => entry.id);
    let events = 0;
    const receive = () => { events++; };
    const first = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']], receive, receive);
    const second = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']], receive, receive);
    try {
      assert.ok(first && second);
      first.write('echo GUI_PTY_CLEAR_%RANDOM%\r');
      const before = events;
      execution.clearWorkspaceResources();
      assert.deepEqual(Object.keys(system.open_terminals), []);
      assert.deepEqual(env.sendPty('listSessions').map(entry => entry.id), previous);
      assert.equal(first.write('echo late\r'), false);
      assert.equal(second.write('echo late\r'), false);
      await new jsl._Promise(resolve => jsl._setTimeout(resolve, 40));
      assert.equal(events, before);
    } finally {
      first?.kill?.();
      second?.kill?.();
    }
  } }, assert);
  const after = await terminal.evaluate(getApplicationSession);
  assert.deepEqual(after, before);
}, { tags: ['gui', 'runtime-system'], gui_requires: ['windows-pty'] });

tests.add('workspace terminal cleanup continues when one native IPC request fails', function(assert) {
  const { env, system } = jsl.inter;
  const first = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']]);
  const second = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q']]);
  const first_id = first?.id;
  const second_id = second?.id;
  const exists = id => env.sendPty('listSessions').some(entry => entry.id === id);
  try {
    assert.ok(first_id && second_id);
    assert.ok(exists(first_id) && exists(second_id));
    first.id = new Proxy({}, {});
    assert.throws(() => system._clear(), /clone|serializ/i);
    assert.deepEqual(Object.keys(system.open_terminals), []);
    assert.equal(second.write('late'), false);
    assert.equal(first.write('late'), false);
    assert.equal(exists(second_id), false);
    assert.equal(exists(first_id), true);
  } finally {
    for(const id of [first_id, second_id]) {
      if(id && exists(id)) env.sendPty('kill', { id });
    }
  }
}, { tags: ['command-window', 'runtime-system-boundary'], gui_requires: ['windows-pty'] });

tests.add('a native PTY delivers final output before exit and releases its session', async function(assert) {
  let output = '';
  let final;
  const rows = 32;
  const command = '(for /l %i in (1,1,' + rows + ') do @echo JSLAB_PTY_ROW_%i)&echo JSLAB_NATIVE_PTY_FINAL_OUTPUT';
  const terminal = spawnTerminal([process.env.ComSpec || 'cmd.exe', ['/d', '/q', '/c', command]],
    chunk => { output += chunk; }, () => { final = output; });
  try {
    assert.ok(terminal);
    await assert.waitFor(() => final !== undefined, 'the PTY delivers its real exit notification');
    assert.ok(final.includes('JSLAB_NATIVE_PTY_FINAL_OUTPUT'));
    assert.deepEqual([...final.matchAll(/JSLAB_PTY_ROW_(\d+)/g)].map(match => Number(match[1])),
      Array.from({ length: rows }, (_, index) => index + 1));
    assert.equal(terminal.write('late'), false);
    assert.equal(jsl.inter.env.sendPty('listSessions').some(entry => entry.id === terminal.id), false);
  } finally {
    terminal?.kill?.();
  }
}, { tags: ['command-window', 'runtime-system'], gui_requires: ['windows-pty'], timeout_ms: 15000 });

exports.MODULE_TESTS = tests;
