/**
 * @file JSLAB environment GUI tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  const { simulateMechanism, withSimulateAnimation, withSimulateProject } = require('../../../tester/fixtures/simulate');

  tests.add('MAVLink serial clients exchange a real encoded packet and release both ports', async function(assert, fixtures) {
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'exchange a MAVLink frame through the native serial adapter',
      workspace_fixture: fixtures['serial-hardware'],
      fun: async function(assert, hardware) {
        const ports = await listSerialPorts();
        const receiverPort = ports.find(port => port.vendorId === '0483');
        const senderPort = ports.find(port => port.vendorId === '1A86');
        assert.ok(receiverPort && senderPort);
        const receiver = mavlinkio('common.xml', 'SystemID', 10);
        const sender = mavlinkio('common.xml', 'SystemID', 20);
        try {
          const incoming = await connect(receiver, 'Serial', 'SerialPort', receiverPort.path, 'BaudRate', 57600);
          await connect(sender, 'Serial', 'SerialPort', senderPort.path, 'BaudRate', 57600);
          assert.deepEqual(hardware.opened.map(port => [port.path, port.baudRate]), [
            [receiverPort.path, 57600], [senderPort.path, 57600]
          ]);
          const subscription = mavlinksub(receiver, mavlinkclient(receiver, 20, 1), 'HEARTBEAT', 'BufferSize', 2);
          const message = createmsg(sender.Dialect, 'HEARTBEAT');
          message.Payload.custom_mode = 42;
          await sender.sendmsg(message);
          await assert.waitFor(() => hardware.writes.length === 1, 'the encoded frame reaches the serial binding');
          assert.equal(hardware.writers[0], senderPort.path);
          const bytes = hardware.writes[0];
          assert.equal(hardware.receive(receiverPort, bytes.slice(0, 5)), true);
          assert.equal(hardware.receive(receiverPort, bytes.slice(5)), true);
          await assert.waitFor(() => latestmsgs(subscription, 1)[0]?.Payload.custom_mode === 42,
            'the receiver assembles a split serial frame');
          await disconnect(receiver, incoming);
          assert.deepEqual(hardware.closed, [receiverPort.path]);
          assert.equal(hardware.receive(receiverPort, bytes), false);
          assert.equal(receiver.listConnections().height(), 0);
          assert.equal(sender.listConnections().height(), 1);
        } finally {
          await jsl._Promise.all([disconnect(receiver), disconnect(sender)]);
        }
        assert.deepEqual(hardware.closed, [receiverPort.path, senderPort.path]);
      }
    }, assert);
  }, { tags: ['gui', 'native-environment', 'matlab-mavlink-serial'], gui_requires: ['native-mavlink'],
    gui_overrides: ['serial-hardware'], timeout_ms: 25000 });

  tests.add('The file browser recognizes normalized paths to the same workspace folder', async function(assert) {
    const { main } = gui_test_app;
    const native = Boolean(globalThis.gui_desktop);
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name: 'create a real folder for path navigation',
      return_value: true,
      fun: function(assert, directory) {
        mkdir(pathJoin(directory, 'archive.v1'));
        writeFile(pathJoin(directory, 'path-probe.jsl'), '42;');
        return directory;
      },
      workspace_directory: {
        verify: async (assert, directory) => {
          const address = '#folder-navigation-container .address-line';
          const previous = await main.evaluate(() => {
            const nav = win_main.folder_navigation;
            return { current: nav.current_path, history: nav.path_history, index: nav.i_path_history };
          });
          const alias = directory + (native ? '\\archive.v1/..\\' : '/archive.v1/../');
          try {
            const comparisons = await main.evaluate((directory, alias, native) => {
              const same = win_main.platform.pathEqual.bind(win_main.platform);
              const common = [same(directory, alias), same(directory, directory + '/other'), same(directory, directory + 'X')];
              if(native) common.push(same('\\\\host\\share\\a\\..\\b', '//host/share/b'));
              return common;
            }, directory, alias, native);
            assert.deepEqual(comparisons, native ? [true, false, false, true] : [true, false, false]);
            await main.waitFor(path => win_main.platform.fs.lstatSync(path, { throwIfNoEntry: false })?.isDirectory(),
              'the renderer can look up the normalized workspace directory', 10000, alias);
            await main.fill(address, alias);
            await main.waitFor((address, path) => document.activeElement === document.querySelector(address) &&
              document.querySelector(address).value === path, 'the address field contains the entered path', 5000, address, alias);
            await main.press('Enter');
            await main.waitFor(directory => win_main.platform.pathEqual(win_main.folder_navigation.current_path, directory),
              'the File Browser opens the same folder through its relative segments', 10000, directory);
            await main.waitFor(() => [...document.querySelectorAll('#file-browser-cont li > span')]
              .some(entry => entry.textContent.trim() === 'path-probe.jsl'), 'the rendered listing includes the real workspace file');
          } finally {
            await main.evaluate(previous => {
              const nav = win_main.folder_navigation;
              nav.path_history = previous.history;
              nav.setPath(previous.current, previous.index);
            }, previous);
          }
        }
      }
    }, assert);
  }, { tags: ['gui', 'native-environment'], timeout_ms: 30000 });

  if(globalThis.gui_desktop) {
    const exerciseAuxiliaryWindow = async function(assert, directory, readiness) {
      const source = pathJoin(directory, 'gui-auxiliary-window-error.js');
      const { pathToFileURL } = require('node:url');
      const marker = 'GUI auxiliary window draw failure';
      assert.equal(writeFile(source, 'globalThis.guiAuxiliaryFailure = new TypeError(' + JSON.stringify(marker) + ');\n' +
        'throw globalThis.guiAuxiliaryFailure;\n'), true);
      const wid = openWindow('blank.html');
      const window = getWindow(wid);
      try {
        assert.equal(await window.ready, true);
        const { context, dom } = window;
        assert.deepEqual(readiness, { missed: 1, registered: 1, resolvedByPolling: 1 });
        assert.equal(context.wid, wid);
        const { setAspectRatio, setMovable } = context;
        await setAspectRatio(1.5);
        await setMovable(false);
        await setMovable(true);
        const script = dom.createElement('script');
        script.src = pathToFileURL(source).href;
        const original = new jsl._Promise(resolve => {
          context.addEventListener('error', event => resolve({
            same: event.error === context.guiAuxiliaryFailure, filename: event.filename, line: event.lineno,
            prevented: event.defaultPrevented
          }), { once: true });
        });
        dom.body.appendChild(script);
        const error = await original;
        assert.deepEqual(error, { same: true, filename: script.src, line: 1, prevented: true });
        const details = await assert.waitFor(() => jsl.last_error_details?.message === marker && jsl.last_error_details,
          'the Command Window receives the auxiliary TypeError');
        assert.equal(details.name, 'TypeError');
        assert.ok(details.stack.includes('gui-auxiliary-window-error.js'));

        context.eval('setTimeout(() => { throw Error("GUI closed auxiliary window callback"); }, 300);');
        await closeWindow(wid);
        assert.equal(await setAspectRatio(2), false);
        assert.equal(await setMovable(false), false);
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 350));
        assert.equal(jsl.last_error_details, details);
      } finally {
        await closeWindow(wid);
      }
    };
    tests.add('An auxiliary Electron window becomes ready by polling and reports its original script error', (assert, fixtures) =>
      PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
        name: 'verify real auxiliary window readiness, error reporting, and cleanup',
        fun: exerciseAuxiliaryWindow,
        workspace_fixture: fixtures['native-auxiliary-readiness'],
        workspace_directory: {}
      }, assert), { tags: ['gui', 'native-environment'], gui_overrides: ['native-auxiliary-readiness'], timeout_ms: 25000,
      expected_command_errors: [/^TypeError: GUI auxiliary window draw failure(?:\r?\n|$)/] });

    tests.add('Native Simulate retires queued or timed-out animations and preserves another request', async function(assert, fixtures) {
      const name = 'QueuedAnimationClear';
      const queue = fixtures['native-simulate-queued-clear'];
      await withSimulateProject(assert, name, simulateMechanism(name), open => open(async editor => {
        await editor.click('#simulate-simulate');
        await editor.waitVisible('#simulate-animation[aria-disabled="false"]');
        await fixtures['simulate-scene-delivery'](async scene => {
          const { figures } = await scene.status();
          await queue.arm(name);
          assert.equal(await editor.evaluate(() => win_simulate.openAnimation({ play: false })), false);
          assert.deepEqual(await queue.status(), { queued: true, pending: false });
          assert.equal((await scene.status()).requests, 0);
          assert.deepEqual((await scene.status()).figures, figures);

          await editor.click('#simulate-animation');
          await assert.waitFor(async () => (await scene.status()).ready, 'a new request starts the real compiled scene');
          await scene.release();
          await withSimulateAnimation(assert, name + '.jslmo', async surface => {
            await surface.waitVisible('.ui-animation-slider');
          });
          await assert.waitFor(async () => (await scene.status()).disposed, 'the replacement figure releases its scene');
          assert.deepEqual((await scene.status()).figures, figures);
        });

        const timeout = fixtures['native-simulate-animation-timeout'];
        await fixtures['simulate-scene-delivery'](async scene => {
          const { figures } = await scene.status();
          await timeout.arm();
          await editor.evaluate(() => {
            globalThis.guiFirstAnimation = win_simulate.openAnimation({ play: false }).then(
              result => ({ result }), error => ({ message: error.message }));
          });
          await assert.waitFor(async () => (await scene.status()).ready, 'the first real scene waits for delivery');
          await editor.evaluate(() => { globalThis.guiSecondAnimation = win_simulate.openAnimation({ play: false }); });
          const [first, second] = await assert.waitFor(async () => {
            const { requests } = await timeout.status();
            return requests.length === 2 && requests;
          }, 'both real requests reach the native workspace');
          await timeout.expire();
          const expired = await editor.evaluate(() => globalThis.guiFirstAnimation);
          assert.ok(expired.message?.includes('The Simulate workspace request timed out.'));
          assert.ok(await editor.evaluate(() => globalThis.guiSecondAnimation) > 0);
          assert.notEqual(first.id, second.id);
          assert.deepEqual((await timeout.status()).cancellations, [first.id]);
          await scene.release();
          await assert.waitFor(async () => (await scene.status()).disposed, 'the timed-out scene is released');
          await withSimulateAnimation(assert, name + '.jslmo', async surface => {
            await surface.waitVisible('.ui-animation-slider');
          });
          assert.deepEqual((await scene.status()).figures, figures);
        });
      }), { stop_time: 0.4, intervals: 20 });
    }, { tags: ['gui', 'simulate', 'native-environment'],
      gui_overrides: ['native-simulate-queued-clear', 'native-simulate-animation-timeout', 'simulate-scene-delivery'], timeout_ms: 130000,
      expected_runtime_errors: [/^Error occurred in handler for 'JSLAB_SIMULATE_ANIMATION': Error: The Simulate workspace request timed out\.$/] });
  }

  tests.add('Simulate transfers workspace records and typed arrays and runs with already evaluated options', async function(assert) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const name = 'WorkspaceRecordAndArray';
    const record = 'Modelica.Magnetic.FundamentalWave.Types.Salient';
    const source = [
      'model ' + name,
      '  parameter ' + record + ' settings = ' + record + '(d=0, q=0);',
      '  parameter Real weights[2] = {0,0};',
      '  Real signal(start=0, fixed=true);',
      'equation',
      '  der(signal) = settings.d + 2*settings.q + weights[1] + 2*weights[2];',
      'end ' + name + ';'
    ].join('\n');
    await tester.runCommand(main, [
      'globalThis.gui_simulate_record = { d: 3, q: 4 };',
      'globalThis.gui_simulate_weights = new Float64Array([5, 6]);',
      'globalThis.gui_simulate_cycle = {}; gui_simulate_cycle.self = gui_simulate_cycle;',
      'globalThis.gui_simulate_binding_reads = 0;'
    ].join('\n'), 'gui-simulate-record-workspace-ready');
    try {
      await withSimulateProject(assert, name, source, open => open(async editor => {
        const resolve = async expression => {
          try {
            return await editor.evaluate(expression =>
              win_simulate.platform.host.invoke('JSLAB_SIMULATE_RESOLVE', expression), expression);
          } catch(error) {
            throw Error('The Simulate window did not resolve ' + expression + ': ' + error.message, { cause: error });
          }
        };
        const portable = await resolve('({ record: gui_simulate_record, weights: gui_simulate_weights, text: \'a"b\', flag: true })');
        assert.equal(portable.success, true);
        assert.deepEqual(portable.js_value, { record: { d: 3, q: 4 }, weights: [5, 6], text: 'a"b', flag: true });
        const cycle = await resolve('gui_simulate_cycle');
        assert.equal(cycle.success, false);
        assert.equal(cycle.value_code, 'cycle');
        assert.equal(cycle.value_path, 'value.self');
        const infinite = await resolve('Infinity');
        assert.equal(infinite.success, false);
        assert.equal(infinite.value_path, 'value');
        assert.ok(infinite.value_code);

        await editor.click('#simulate-simulate');
        await editor.waitFor(() => !win_simulate.busy && !!win_simulate.result, 'the bound record and array compile and solve', 90000);
        await tester.runWorkspaceTest({
          name: 'verify the manual solution and run again using evaluated record and typed array options',
          fun: async function(assert, name) {
            assert.equal(simulation.model, name);
            assert.approx(simulation.get('signal').at(-1), 28, 1e-5);
            assert.equal(gui_simulate_binding_reads, 2);
            assert.equal((await simulate(undefined, { run: true, parameters: {
              settings: { d: 2, q: 1 }, weights: new Float64Array([7, 8])
            } })).success, true);
            assert.equal(simulation.model, name);
            assert.approx(simulation.get('signal').at(-1), 27, 1e-5);
            assert.equal(gui_simulate_binding_reads, 2);
          },
          timeout_ms: 90000
        }, assert, name);
      }), { stop_time: 1, intervals: 10 }, { parameter_bindings: [
        ['settings', '(gui_simulate_binding_reads++, gui_simulate_record)'],
        ['weights', '(gui_simulate_binding_reads++, gui_simulate_weights)']
      ] });
    } finally {
      await tester.runCommand(main, [
        'delete globalThis.gui_simulate_record; delete globalThis.gui_simulate_weights;',
        'delete globalThis.gui_simulate_cycle; delete globalThis.gui_simulate_binding_reads;'
      ].join('\n'), 'gui-simulate-record-workspace-cleaned');
    }
  }, { tags: ['gui', 'simulate', 'native-environment'], timeout_ms: 150000 });

  tests.add('Native subprocess ownership follows real exits and reports only unhandled live startup failures', async function(assert, directory) {
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
    const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { env, windowsHide: true });
    const closed = process => new jsl._Promise(resolve => { process.once('close', resolve); });
    const exited = closed(child);
    try {
      assert.ok(jsl.listSubprocesses().includes(child.pid));
      assert.throws(() => jsl.inter.env.listSubprocesses(-1), /positive process ID/);
      assert.throws(() => jsl.inter.env.listSubprocesses(process.pid + 1), /owned/);
      child.stdin.end();
      assert.equal(await exited, 0);
      assert.equal(jsl.listSubprocesses().includes(child.pid), false);

      const missing = name => pathJoin(directory, 'gui-missing-process-' + name + '.exe');
      const unhandled = spawn(missing('unhandled'));
      let handledError;
      const handled = spawn(missing('handled'));
      handled.once('error', error => { handledError = error; });
      await jsl._Promise.all([closed(unhandled), closed(handled)]);
      assert.equal(handledError?.code, 'ENOENT');
      await assert.waitFor(() => jsl.last_error_details?.message.includes('gui-missing-process-unhandled.exe'),
        'the Command Window reports the unhandled startup failure');

      const executable = '"' + process.execPath + '" --version';
      const options = { env, windowsHide: true };
      let completion;
      const finished = exec(executable, options, function(error, stdout) {
        'use strict';
        completion = { error, stdout: stdout.trim(), receiver: this };
        throw Error('GUI subprocess synchronous completion failed');
      });
      assert.equal(await closed(finished), 0);
      assert.deepEqual(completion, { error: null, stdout: process.version, receiver: undefined });
      await assert.waitFor(() => jsl.last_error_details?.message === 'GUI subprocess synchronous completion failed',
        'the real synchronous callback error appears in the Command Window');

      const failures = [];
      for(let i = 0; i < 2; i++) {
        const pending = exec(executable, options, () => new jsl._Promise((_resolve, reject) => {
          failures.push(reject);
        }));
        assert.equal(await closed(pending), 0);
      }
      failures.shift()(Error('GUI subprocess asynchronous completion failed'));
      await assert.waitFor(() => jsl.last_error_details?.message === 'GUI subprocess asynchronous completion failed',
        'the real asynchronous callback error appears in the Command Window');

      const retired = spawn(missing('retired'), [], {
        get env() {
          jsl.inter.execution.clearWorkspaceResources();
          return env;
        }
      });
      await closed(retired);
      failures.shift()(Error('GUI subprocess retired completion failed'));
      await new jsl._Promise(resolve => jsl._setImmediate(resolve));
      assert.equal(jsl.last_error_details.message, 'GUI subprocess asynchronous completion failed');
      assert.ok([unhandled, handled, retired].every(process => !jsl.inter.env._subprocesses.has(process)));
    } finally {
      if(child.exitCode === null && child.signalCode === null) {
        child.kill();
        await exited;
      }
    }
  }, { tags: ['command-window', 'native-environment'], gui_requires: ['windows-processes'],
    workspace_directory: {}, expected_command_errors: [
      /^Error: spawn [^\r\n]*gui-missing-process-unhandled\.exe ENOENT(?:\r?\n|$)/,
      /^Error: GUI subprocess synchronous completion failed(?:\r?\n|$)/,
      /^Error: GUI subprocess asynchronous completion failed(?:\r?\n|$)/
    ] });

  tests.add('Concurrent native subprocess stops wait for real exits and retire children launched during clear', async function(assert) {
    const { env } = jsl.inter;
    const environment = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
    const signal = new AbortController();
    const options = { env: environment, windowsHide: true, stdio: 'ignore' };
    const start = overrides => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { ...options, ...overrides });
    const children = [start({ signal: signal.signal }), start()];
    const [first, second] = children;
    const reasons = [];
    first.on('error', error => reasons.push(error.code));
    const exits = new Set();
    const closing = children.map(child => new jsl._Promise(resolve => {
      child.once('exit', () => { exits.add(child.pid); });
      child.once('close', resolve);
    }));
    try {
      assert.ok(children.every(child => jsl.listSubprocesses().includes(child.pid)));
      const stop = env._stopOwnedSubprocess(first);
      assert.equal(env._stopOwnedSubprocess(first), stop);
      const stops = [stop, env._stopOwnedSubprocess(second)];
      signal.abort();
      await jsl._Promise.all(stops.map(async (request, i) => {
        await request;
        assert.ok(exits.has(children[i].pid), 'stop resolves only after the child actually exits');
      }));
      assert.deepEqual(reasons, ['ABORT_ERR']);
      assert.ok(children.every(child => !jsl.listSubprocesses().includes(child.pid)));
    } finally {
      for(const child of children) {
        if(child.exitCode === null && child.signalCode === null) child.kill();
      }
      await jsl._Promise.all(closing);
    }
    const code = 'setInterval(() => {}, 1000)';
    for(const launch of [
      options => spawn(process.execPath, ['-e', code], options),
      options => exec('"' + process.execPath + '" -e "' + code + '"', options)
    ]) {
      let retired = false;
      const child = launch({
        windowsHide: true,
        get env() {
          if(!retired) {
            retired = true;
            jsl.inter.execution.clearWorkspaceResources();
          }
          return environment;
        }
      });
      const exited = new jsl._Promise(resolve => { child.once('close', resolve); });
      try {
        assert.ok(retired && child.pid > 0);
        await assert.waitFor(() => child.exitCode !== null || child.signalCode !== null,
          'the child created during workspace clear exits without a second cleanup pass');
        await exited;
        assert.ok(!jsl.listSubprocesses().includes(child.pid));
      } finally {
        if(child.exitCode === null && child.signalCode === null) child.kill();
        await exited;
      }
    }
  }, { tags: ['command-window', 'native-environment'], gui_requires: ['windows-processes'], timeout_ms: 15000 });

  tests.add('Workspace shutdown starts every real native child stop while a graceful exit is pending', async function(assert) {
    const { env } = jsl.inter;
    const environment = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
    const start = (code, stdio) => spawn(process.execPath, ['-e', code], {
      env: environment, windowsHide: true, stdio
    });
    const waiting = start('process.on("message", value => value === "stop" ? process.send("waiting") : process.exit(0));',
      ['ignore', 'ignore', 'ignore', 'ipc']);
    const stalled = () => start('setInterval(() => {}, 1000)', 'ignore');
    const failed = stalled();
    const other = stalled();
    const children = [waiting, failed, other];
    const closed = children.map(child => new jsl._Promise(resolve => { child.once('close', resolve); }));
    let requested = false;
    waiting.on('message', value => { requested ||= value === 'waiting'; });
    env._setSubprocessShutdown(waiting, async () => {
      waiting.send('stop');
      await closed[0];
    });
    env._setSubprocessShutdown(failed, async () => {
      await env._stopOwnedSubprocess(failed);
      throw Error('GUI native child shutdown failure');
    });
    const outcome = env.stopSubprocesses().then(() => null, error => error.message);
    try {
      await assert.waitFor(() => requested && (other.exitCode !== null || other.signalCode !== null),
        'the unblocked child exits while the graceful child is waiting');
      assert.equal(waiting.exitCode, null);
      assert.equal(waiting.signalCode, null);
      waiting.send('finish');
      assert.equal(await outcome, 'GUI native child shutdown failure');
      assert.ok(children.every(child => !jsl.listSubprocesses().includes(child.pid)));
    } finally {
      for(const child of children) {
        if(child.exitCode === null && child.signalCode === null) child.kill();
      }
      await jsl._Promise.all(closed);
      await outcome;
    }
  }, { tags: ['command-window', 'native-environment'], gui_requires: ['windows-processes'], timeout_ms: 15000 });

  tests.add('A native Terminal window isolates retired callbacks and applies new subscriptions to the next output', async function(assert) {
    const handle = terminal('GUI Terminal Callback Ownership');
    const { env } = jsl.inter;
    const received = [];
    let rejectRetired;
    const listening = callback => {
      let pending = '';
      const seen = new Set();
      return function(chunk) {
        pending += chunk;
        const sample = /GUI_TERMINAL_CALLBACK_([12])_\d+/.exec(pending);
        if(!sample) return;
        pending = pending.slice(sample.index + sample[0].length);
        if(seen.has(sample[1])) return;
        seen.add(sample[1]);
        return callback(sample[1]);
      };
    };
    let first = listening(sample => {
      received.push('first ' + sample);
      handle.offData(first);
      let sameDispatch = true;
      queueMicrotask(() => { sameDispatch = false; });
      first = listening(next => {
        if(sameDispatch || next === '2') received.push('first ' + next);
      });
      handle.onData(first);
      return new jsl._Promise((_resolve, reject) => { rejectRetired = reject; });
    });
    const other = listening(sample => {
      received.push('other ' + sample);
      if(sample === '1') throw Error('GUI Terminal live data failure');
    });
    let exited = false;
    const exit = () => {
      exited = true;
      throw Error('GUI Terminal exit failure');
    };
    try {
      await assert.waitFor(() => handle.status().running, 'the native Terminal shell starts');
      handle.onData(first).onData(other).onExit(exit);
      handle.writeln('echo GUI_TERMINAL_CALLBACK_1_%RANDOM%');
      await assert.waitFor(() => rejectRetired && jsl.last_error_details?.message === 'GUI Terminal live data failure',
        'only the active data callback reports its error');
      assert.deepEqual(received, ['first 1', 'other 1']);
      rejectRetired(Error('GUI Terminal retired data failure'));
      handle.writeln('echo GUI_TERMINAL_CALLBACK_2_%RANDOM%');
      await assert.waitFor(() => received.length >= 4, 'both subscriptions see the next shell output');
      assert.deepEqual(received, ['first 1', 'other 1', 'other 2', 'first 2']);
      handle.writeln('exit');
      await assert.waitFor(() => exited && jsl.last_error_details?.message === 'GUI Terminal exit failure',
        'the live exit callback reports its failure');
    } finally {
      handle.offData(first).offData(other).offExit(exit);
      handle.close();
      await assert.waitFor(() => !handle.isOpen() && !env._terminal_listeners.has(handle.id),
        'the actual Terminal window and its subscriptions close');
    }
  }, { tags: ['command-window', 'native-environment'], gui_requires: ['windows-pty'], timeout_ms: 18000,
    expected_command_errors: [/^Error: GUI Terminal live data failure(?:\r?\n|$)/, /^Error: GUI Terminal exit failure(?:\r?\n|$)/] });
}
