/**
 * @file JSLAB basic submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();


tests.add('queryObjects limits property inspection and preserves breadth-first results', function(assert) {
  void clear;
  class Reading {}
  const first = new Reading();
  const second = new Reading();
  const data = Array(15000).fill(0);
  data[0] = first;
  data[2] = second;
  data[3] = first;
  data[14999] = new Reading();
  let getter_calls = 0;
  Object.defineProperty(data, '1', { get() { getter_calls++; return second; } });
  let descriptor_reads = 0;
  jsl.context.query_fixture = new Proxy(data, {
    getOwnPropertyDescriptor(target, key) {
      descriptor_reads++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  jsl.context.query_fixture_self = jsl.context;
  try {
    const values = queryObjects(Reading);
    assert.equal(values.length, 2);
    assert.equal(values[0], first);
    assert.equal(values[1], second);
    assert.equal(getter_calls, 0);
    assert.ok(descriptor_reads > 0 && descriptor_reads <= 10000);
  } finally {
    delete jsl.context.query_fixture;
    delete jsl.context.query_fixture_self;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('update checks retire their HTTP requests and suppress messages on workspace cleanup', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const expect_update = Boolean(globalThis.gui_desktop);
  const countNotices = () => main.evaluate(() => [...document.querySelectorAll('#command-window-messages .data-in')]
    .filter(message => message.textContent.includes('@checkForUpdate:')).length);
  const notices_before = await countNotices();
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'abort real release and fallback HTTP requests',
    workspace_fixture: fixtures['update-endpoint'],
    fun: async function(assert, endpoint, expect_update) {
      const { execution } = jsl.inter;
      const first_signal = execution.signal();
      const first = endpoint.check();
      await assert.waitFor(async () => (await endpoint.status()).length === 1, 'the release request to reach the server');
      assert.equal(endpoint.signals[0], first_signal);
      void clear;
      assert.equal(await first, false);
      assert.equal(first_signal.aborted, true);
      await assert.waitFor(async () => (await endpoint.status())[0]?.disconnected, 'the pending release response to be disconnected');

      const fallback_signal = execution.signal();
      const fallback = endpoint.check();
      await assert.waitFor(async () => (await endpoint.status())[2]?.url === '/tags?per_page=1',
        'a 404 release response to trigger a tags request');
      assert.equal(endpoint.signals[1], fallback_signal);
      assert.equal(endpoint.signals[2], fallback_signal);
      void clear;
      assert.equal(await fallback, false);
      assert.equal(fallback_signal.aborted, true);
      await assert.waitFor(async () => (await endpoint.status())[2]?.disconnected, 'the pending tags response to be disconnected');

      assert.equal(await endpoint.check(), expect_update, 'Only a versioned desktop installation receives the release notice');
      assert.deepEqual((await endpoint.status()).map(request => request.url),
        ['/releases/latest', '/releases/latest', '/tags?per_page=1', '/releases/latest']);
    }
  }, assert, expect_update);
  assert.equal(await countNotices(), notices_before + Number(expect_update));
}, { tags: ['gui', 'basic', 'update-check'], gui_overrides: ['update-endpoint'], timeout_ms: 20000 });

tests.add('clearing the workspace retires a pending load before it can restore old variables', async function(assert, directory) {
  const definition = pathJoin(directory, 'reading.jsl');
  const old_file = pathJoin(directory, 'old.json');
  const new_file = pathJoin(directory, 'new.json');
  class BasicLoadFixtureReading {}
  const class_name = BasicLoadFixtureReading.name;
  let release, loading;
  const gate = { entered: false, ready: new jsl._Promise(resolve => { release = resolve; }) };
  try {
    jsl.registerClassDefinition(class_name, BasicLoadFixtureReading, definition);
    jsl.context.basicLoadOldReading = new BasicLoadFixtureReading();
    save(old_file, 'basicLoadOldReading');
    delete jsl.context[class_name];
    delete jsl.context.basicLoadOldReading;
    jsl.context.basicLoadFixtureGate = gate;
    writeFile(definition, 'basicLoadFixtureGate.entered = true; await basicLoadFixtureGate.ready;');
    writeFile(new_file, '{"basicLoadNewReading":2}');

    let result;
    loading = load(old_file).then(value => { result = value; });
    await assert.waitFor(() => gate.entered, 'the old class definition to start loading');
    void clear;
    await assert.waitFor(() => result === false, 'the old load to retire while the class script waits');
    assert.equal(await load(new_file), true);
    release();
    await loading;
    assert.equal(jsl.context.basicLoadNewReading, 2);
    assert.equal(Object.hasOwn(jsl.context, 'basicLoadOldReading'), false);
  } finally {
    release();
    if(loading) await loading;
    for(const name of [class_name, 'basicLoadOldReading', 'basicLoadNewReading', 'basicLoadFixtureGate']) {
      delete jsl.context[name];
    }
    delete jsl.class_registry[class_name];
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('saving named workspace variables tolerates a variable named hasOwnProperty', async function(assert, directory) {
  const file = pathJoin(directory, 'workspace.json');
  Object.assign(jsl.context, { hasOwnProperty: 7, reading: 42, skipped: 9 });
  try {
    save(file, 'reading', 'hasOwnProperty', 'missing');
    const restored = {};
    assert.equal(await load(restored, file), true);
    assert.deepEqual(restored, { reading: 42, hasOwnProperty: 7 });
  } finally {
    delete jsl.context.hasOwnProperty;
    delete jsl.context.reading;
    delete jsl.context.skipped;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('workspace save and load preserve a variable literally named __proto__', async function(assert, directory) {
  const file = pathJoin(directory, 'workspace.json');
  const data = { reading: 42 };
  Object.defineProperty(jsl.context, '__proto__', { value: data, enumerable: true, configurable: true });
  try {
    save(file, '__proto__');
    const saved = readFile(file, 'utf8');
    assert.equal(Object.hasOwn(JSON.parse(saved).root, '__proto__'), true);
    for(const contents of [saved, JSON.stringify({ ['__proto__']: data })]) {
      writeFile(file, contents);
      const restored = {};
      assert.equal(await load(restored, file), true);
      assert.equal(Object.hasOwn(restored, '__proto__'), true);
      assert.equal(Object.getPrototypeOf(restored), Object.prototype);
      assert.deepEqual(restored.__proto__, data);
    }
  } finally {
    delete jsl.context.__proto__;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('command getters retain their runtime when global jsl is replaced', function(assert) {
  const runtime = jsl;
  const workspace = runtime.context;
  const original = Object.getOwnPropertyDescriptor(workspace, 'jsl');
  const previous_filename = runtime.jsl_file_name;
  try {
    runtime.jsl_file_name = 'getter-test.jsl';
    const expected = {
      pwd: runtime.current_path,
      jsl_file_name: 'getter-test.jsl',
      version: runtime.inter.env.version,
      platform: runtime.inter.env.platform,
      debug_flag: runtime.inter.env.debug
    };
    for(const replacement of [undefined, null, { context: {} }]) {
      workspace.jsl = replacement;
      assert.equal(workspace.jsl, replacement);
      for(const [name, value] of Object.entries(expected)) assert.equal(workspace[name], value);
    }

    workspace.gui_getter_owned_value = 42;
    void workspace.clear;
    assert.equal(Object.hasOwn(workspace, 'gui_getter_owned_value'), false);
    for(const name of ['clc', 'cls']) {
      runtime.no_ans = false;
      runtime.ignore_output = false;
      void workspace[name];
      assert.equal(runtime.no_ans, true);
      assert.equal(runtime.ignore_output, true);
    }
    assert.equal(Object.hasOwn(workspace, 'checkStop'), false);
    void workspace.updatepoint;
  } finally {
    Object.defineProperty(workspace, 'jsl', original);
    runtime.jsl_file_name = previous_filename;
  }
}, { tags: ['command-window', 'basic'] });

tests.add('diary without args toggles Command Window logging', async function(assert, directory) {
  const file = pathJoin(directory, 'toggle.log');
  try {
    diary(file);
    assert.equal(diary(), true);
    disp('diary-toggle-disabled');
    assert.equal(diary(), true);
    disp('diary-toggle-enabled');
    diary('off');
    const log = await assert.waitFor(() => existFile(file) && readFile(file, 'utf8').includes('diary-toggle-enabled')
      && readFile(file, 'utf8'), 'diary to flush');
    assert.equal(log.includes('diary-toggle-disabled'), false);
  } finally {
    diary('off');
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('assistant command opens the Assistant window without producing ans', async function(assert) {
  const { main } = gui_test_app;
  const desktop = globalThis.gui_desktop?.assistant;
  const selector = '[data-window-id="assistant-window"]';
  const control = selector + ' .web-window-action.close';
  const assistant_window = desktop || main.frame(selector + ' iframe');
  const was_open = desktop ?
    await desktop.evaluate(() => document.visibilityState === 'visible') :
    await main.evaluate(selector => !!document.querySelector(selector), selector);
  try {
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'Assistant command suppresses ans',
      fun: function(assert) {
        assert.equal(assistant(), undefined);
        assert.equal(jsl.no_ans, true);
        assert.equal(jsl.ignore_output, true);
      }
    }, assert);
    if(desktop) {
      await desktop.waitFor(() => document.visibilityState === 'visible', 'Assistant opens from the Command Window');
    } else {
      await main.waitVisible(selector);
    }
    await assistant_window.waitVisible('#assistant-input');
    await assistant_window.waitVisible('#assistant-send');
  } finally {
    if(!was_open) {
      if(desktop) {
        await desktop.evaluate(() => require('electron').ipcRenderer.send('MainProcess', 'hide-assistant'));
      } else if(await main.evaluate(control => !!document.querySelector(control), control)) {
        await main.click(control);
      }
    }
  }
}, { tags: ['gui', 'basic', 'assistant', 'runtime-basic-actions'], timeout_ms: 20000 });

tests.add('simulate command opens and controls Simulate without producing ans', async function(assert, directory) {
  const original_path = jsl.current_path;
  const filename = 'gui-simulate-probe.jslmo';
  const project = {
    format: 'JSLAB Simulate',
    version: 1,
    source: 'model GuiSimulateProbe\n Real x(start=1, fixed=true);\nequation\n der(x) = -x;\nend GuiSimulateProbe;',
    simulation: { start_time: 0, stop_time: 1, intervals: 20, tolerance: 1e-7, solver: 'dassl' }
  };
  writeFile(pathJoin(directory, filename), JSON.stringify(project));
  try {
    cd(directory);
    const result = await simulate(filename, { run: true });
    assert.equal(result.success, true);
    assert.approx(simulation.time.at(-1), 1, 1e-9);
    assert.approx(simulation.get('x').at(-1), Math.exp(-1), 1e-4);
    assert.equal(jsl.no_ans, true);
    assert.equal(jsl.ignore_output, true);
  } finally {
    cd(original_path);
  }
}, { tags: ['command-window', 'basic', 'simulate', 'modelica'], workspace_directory: {}, timeout_ms: 120000 });

tests.add('late Simulate results cannot suppress output in a newer command or workspace', async function(assert, directory) {
  const { execution } = jsl.inter;
  const filename = pathJoin(directory, 'gui-simulate-owner.jslmo');
  writeFile(filename, JSON.stringify({
    format: 'JSLAB Simulate',
    version: 1,
    source: 'model GuiSimulateOwner\n parameter Real gain=1;\n Real x(start=1, fixed=true);\nequation\n der(x)=-gain*x;\nend GuiSimulateOwner;',
    parameter_bindings: [['gain', 'gui_simulate_binding()']],
    simulation: { start_time: 0, stop_time: 1, intervals: 20, tolerance: 1e-7, solver: 'dassl' }
  }));
  const launch = () => {
    let release, started = false;
    const binding = new jsl._Promise(resolve => { release = resolve; });
    globalThis.gui_simulate_binding = () => {
      started = true;
      return binding;
    };
    const pending = simulate(filename, { run: true });
    void pending.catch(() => {});
    return { pending, release, started: () => started };
  };

  let first, second, replacement;
  try {
    jsl.no_ans = false;
    jsl.ignore_output = false;
    first = launch();
    await assert.waitFor(first.started, 'Simulate to request the model parameter', 30000);
    replacement = execution.begin();
    first.release(2);
    assert.equal((await first.pending).success, true);
    assert.approx(simulation.get('x').at(-1), Math.exp(-2), 1e-4);
    assert.equal(jsl.no_ans, false);
    assert.equal(jsl.ignore_output, false);
    execution.finish(replacement);
    replacement = undefined;

    second = launch();
    await assert.waitFor(second.started, 'Simulate to request the second model parameter', 30000);
    void clear;
    jsl.no_ans = false;
    jsl.ignore_output = false;
    assert.equal(await second.pending, false);
    second.release(3);
    assert.equal(jsl.no_ans, false);
    assert.equal(jsl.ignore_output, false);
  } finally {
    first?.release(2);
    second?.release(3);
    if(replacement) execution.finish(replacement);
    delete globalThis.gui_simulate_binding;
  }
}, { tags: ['command-window', 'basic', 'simulate'], detached: true, workspace_directory: {}, timeout_ms: 120000 });

tests.add('late clipboard writes cannot suppress output in a newer command or workspace', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'clipboard replies retain ownership of output flags',
    detached: true,
    workspace_fixture: fixtures['workspace-clipboard'],
    fun: async function(assert, clipboard) {
      const { execution } = jsl.inter;
      jsl.no_ans = false;
      jsl.ignore_output = false;
      const old = copy('older clipboard write');
      const replacement = execution.begin();
      try {
        assert.equal(await clipboard.requested(0), 'older clipboard write');
        await clipboard.release(0);
        await old;
        assert.equal(jsl.no_ans, false);
        assert.equal(jsl.ignore_output, false);
      } finally {
        execution.finish(replacement);
      }

      const current = copy('current clipboard write');
      assert.equal(await clipboard.requested(1), 'current clipboard write');
      await clipboard.release(1);
      await current;
      assert.equal(jsl.no_ans, true);
      assert.equal(jsl.ignore_output, true);

      const retired = copy('retired clipboard write');
      assert.equal(await clipboard.requested(2), 'retired clipboard write');
      void clear;
      jsl.no_ans = false;
      jsl.ignore_output = false;
      assert.equal(await retired, undefined);
      await clipboard.release(2, true);
      await clipboard.waitForFallback();
      assert.equal(await clipboard.requested(2), 'retired clipboard write');
      assert.equal(jsl.no_ans, false);
      assert.equal(jsl.ignore_output, false);
    }
  }, assert);
}, { tags: ['gui', 'basic', 'clipboard'], gui_overrides: ['workspace-clipboard'] });

tests.add('terminal command returns an independently controllable window handle', async function(assert, directory) {
  const first = terminal('GUI Workspace Terminal', { cwd: directory });
  let second;
  try {
    assert.ok(Number.isInteger(first.id));
    assert.equal(first.name, 'GUI Workspace Terminal');
    assert.deepEqual(Object.keys(first), ['id', 'name']);
    assert.equal(jsl.no_ans, true);
    assert.equal(jsl.ignore_output, true);
    second = terminal('GUI Second Terminal', { cwd: directory });
    assert.ok(Number.isInteger(second.id) && second.id !== first.id);
    await assert.waitFor(() => first.status().running && second.status().running, 'Both real shells start');
    assert.equal(first.writeln('echo GUI_CWD_%CD%_END'), first);
    await first.waitFor('GUI_CWD_' + directory + '_END', 6000);
    assert.equal(first.writeln('echo GUI_%OS%_FIRST'), first);
    assert.equal(second.writeln('echo GUI_%OS%_SECOND'), second);
    await first.waitFor('GUI_Windows_NT_FIRST', 6000);
    await second.waitFor('GUI_Windows_NT_SECOND', 6000);
    assert.ok(!first.read().includes('GUI_Windows_NT_SECOND'));
    assert.ok(!second.read().includes('GUI_Windows_NT_FIRST'));
    assert.equal(first.clear().focus().restart().setName('GUI Renamed Terminal'), first);
    assert.equal(first.name, 'GUI Renamed Terminal');
    assert.equal(first.status().name, first.name);
    assert.equal(first.isOpen(), true);
    assert.equal(first.close(), true);
    await assert.waitFor(() => !first.isOpen(), 'First Terminal window closes');
    assert.equal(second.isOpen(), true);
    assert.equal(second.writeln('echo GUI_%OS%_STILL_OPEN'), second);
    await second.waitFor('GUI_Windows_NT_STILL_OPEN', 6000);
  } finally {
    first?.close?.();
    second?.close?.();
  }
}, { tags: ['command-window', 'basic', 'terminal', 'runtime-basic-actions'], gui_requires: ['windows-pty'], workspace_directory: {}, timeout_ms: 22000 });

tests.add('Terminal handle returns false when the host rejects a queued command', async function(assert) {
  const opened = terminal('GUI Closed Terminal');
  try {
    assert.ok(opened.isOpen());
    assert.equal(opened.close(), true);
    await assert.waitFor(() => !opened.isOpen(), 'Terminal window is closed');
    assert.equal(opened.write('input'), false);
    assert.equal(opened.writeln('input'), false);
    assert.equal(opened.clear(), false);
    assert.equal(opened.focus(), false);
    assert.equal(opened.restart(), false);
  } finally {
    opened?.close?.();
  }
}, { tags: ['command-window', 'basic', 'terminal', 'runtime-basic-actions'], gui_requires: ['windows-pty'] });

tests.add('Terminal waits release listeners on interruption and settle when their window closes', async function(assert, directory, node) {
  const opened = terminal('GUI Terminal Waits', { cwd: directory });
  const listeners = Object.getOwnPropertyDescriptor(jsl.inter.env, '_terminal_listeners').value;
  const waitCount = () => jsl.inter.non_blocking._wait_batch?.pending.size ?? 0;
  const original_count = waitCount();
  try {
    await assert.waitFor(() => opened.status().running, 'the real shell to start');
    const cancelled = opened.waitFor('never-written');
    let resumed = false;
    void cancelled.then(() => { resumed = true; }, () => { resumed = true; });
    assert.ok(listeners.has(opened.id));
    jsl.inter.non_blocking._cancelWaits();
    await assert.rejects(cancelled, /Wait cancelled/);
    assert.equal(resumed, false);
    assert.equal(listeners.has(opened.id), false);

    const marker = '[GUI split marker]';
    const child = "process.stdout.write('x'.repeat(4096)+'[GUI split ');setTimeout(()=>process.stdout.write('marker]'),150);";
    const output = opened.waitFor(marker, 8000);
    assert.equal(opened.writeln('"' + node + '" -e "' + child + '"'), opened);
    assert.ok((await output).includes(marker));
    assert.equal(listeners.has(opened.id), false);
    assert.ok((await opened.waitFor(marker, 1000)).includes(marker));
    assert.equal(listeners.has(opened.id), false);

    const exit = opened.waitForExit();
    const abandoned = assert.rejects(opened.waitFor('never-written'), /Terminal window closed/);
    assert.ok(listeners.has(opened.id));
    assert.equal(opened.close(), true);
    assert.equal((await exit).closed, true);
    await abandoned;
    assert.equal(listeners.has(opened.id), false);
    assert.equal(waitCount(), original_count);
  } finally {
    opened?.close?.();
  }
}, { tags: ['command-window', 'basic', 'terminal-waits'], gui_requires: ['windows-pty'],
  workspace_directory: { args: [process.execPath] }, timeout_ms: 22000 });

tests.add('diary accepts explicit on/off tokens', async function(assert, directory) {
  const file = pathJoin(directory, 'explicit.log');
  try {
    diary(file);
    diary('off');
    diary('on');
    disp('diary-explicit-enabled');
    diary('off');
    disp('diary-explicit-disabled');
    const log = await assert.waitFor(() => existFile(file) && readFile(file, 'utf8').includes('diary-explicit-enabled')
      && readFile(file, 'utf8'), 'diary to flush');
    assert.equal(log.includes('diary-explicit-disabled'), false);
  } finally {
    diary('off');
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('Diary appends to relative files and keeps their transcripts separate when switching', async function(assert, directory) {
  const original = jsl.current_path;
  const logs = pathJoin(directory, 'logs');
  const first = pathJoin(logs, 'first.log');
  const second = pathJoin(logs, 'second.log');
  const initial = 'existing entry\r\n';
  assert.equal(mkdir(logs), true);
  assert.equal(writeFile(first, initial), true);
  const hasOutput = (text, marker) => text.split(/\r?\n/).some(line =>
    line.startsWith('data-in:') && line.endsWith(' ' + marker));
  try {
    cd(directory);
    assert.equal(diary(pathJoin('logs', 'first.log')), true);
    disp('first diary message');
    assert.equal(diary(pathJoin('logs', 'second.log')), true);
    disp('second diary message');
    assert.equal(diary('off'), true);
    disp('excluded diary message');
    const [firstLog, secondLog] = await assert.waitFor(() => {
      if(!existFile(second)) return false;
      const firstLog = readFile(first, 'utf8');
      const secondLog = readFile(second, 'utf8');
      return hasOutput(firstLog, 'first diary message') && hasOutput(secondLog, 'second diary message') && [firstLog, secondLog];
    }, 'both relative diary files to flush');
    assert.ok(firstLog.startsWith(initial));
    assert.equal(hasOutput(firstLog, 'second diary message'), false);
    assert.equal(hasOutput(secondLog, 'first diary message'), false);
    assert.equal(hasOutput(secondLog, 'excluded diary message'), false);
    return [[first, firstLog], [second, secondLog]];
  } finally {
    diary('off');
    cd(original);
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {
  async verify(assert, transcripts) {
    const files = transcripts.map(([file]) => file);
    const stored = await gui_test_app.main.evaluate(async files => {
      if(globalThis.jslab_web) {
        await jslab_web.fs.flushWrites();
        await jslab_web.fs.refresh();
      }
      return files.map(file => win_main.platform.fs.readFileSync(file, 'utf8'));
    }, files);
    assert.deepEqual(stored, transcripts.map(([, text]) => text));
  }
} });

tests.add('diary rejects invalid argument type and reports error', function(assert) {
  assert.equal(diary(123), false);
  assert.equal(jsl.no_ans, true);
  assert.equal(jsl.ignore_output, true);
}, { tags: ['command-window', 'basic-commands', 'basic'],
  expected_command_errors: [/^Error: @diary: expected string or boolean argument\./] });


tests.add('beep delegates to environment bridge and suppresses ans output', async function(assert) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'Beep reports its status without producing ans',
    fun: function(assert, desktop) {
      const accepted = beep();
      assert.equal(typeof accepted, 'boolean');
      if(desktop) assert.equal(accepted, true);
      assert.equal(jsl.no_ans, true);
      assert.equal(jsl.ignore_output, true);
    }
  }, assert, Boolean(globalThis.gui_desktop));
}, { tags: ['gui', 'basic', 'runtime-basic-actions'] });

tests.add('run marks absolute top-level scripts for finish attention', async function(assert, directory) {
  const file = pathJoin(directory, 'outer.jsl');
  writeFile(file, 'var runFixtureValue = 1;\nrunFixtureValue++;\nrunFixtureValue *= 3;\nrunFixtureValue = 100;');
  try {
    assert.equal(await run(file, [1, 3], true, true), 6);
    assert.equal(jsl.context.runFixtureValue, 6);
    assert.equal(jsl.last_script_path, file);
    assert.deepEqual(jsl.last_script_lines, [1, 3]);
    assert.equal(jsl.last_script_silent, true);
    assert.equal(jsl.pending_top_level_script_finish, true);
  } finally {
    delete jsl.context.runFixtureValue;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('run leaves nested script executions without top-level finish attention', async function(assert, directory) {
  const parent = pathJoin(directory, 'parent.jsl');
  const child = pathJoin(directory, 'child.jsl');
  writeFile(child, 'var nestedRunFixture = [jslFileName(), jsl.pending_top_level_script_finish];');
  writeFile(parent, 'await run(' + JSON.stringify(child) + ', undefined, true, true);');
  try {
    assert.equal(jsl.pending_top_level_script_finish, false);
    assert.deepEqual(await jsl.inter.eval.runScript(parent, undefined, true), ['child.jsl', false]);
    assert.deepEqual(jsl.context.nestedRunFixture, ['child.jsl', false]);
  } finally {
    delete jsl.context.nestedRunFixture;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('workspace clear stops browser example commands waiting for files', async function(assert, fixtures) {
  const { main, editor } = gui_test_app;
  const fixture = fixtures['examples-assets'];
  const filename = '/workspace/examples/plot2D.jsl';
  const manager = '[data-window-id="jslab-web-editor"] iframe';
  const was_open = await main.evaluate((manager, filename) =>
    !!document.querySelector(manager)?.contentWindow.win_editor?.script_manager.getScriptByPath(filename)[0], manager, filename);
  const original_path = await main.evaluate(() => jslab_web.current_path);
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'globalThis.gui_example_pending = [openExample("plot2D.jsl"), openExamplesFolder()];', 'examples-pending');
    await fixture.waitForManifest();
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'retire example requests through workspace clear',
      fun: async function(assert) {
        const pending = globalThis.gui_example_pending;
        const previous_path = jsl.current_path;
        void clear;
        assert.deepEqual(await jsl._Promise.all(pending), [undefined, undefined]);
        assert.equal(jsl.current_path, previous_path);
      }
    }, assert);
    await fixture.release();
    await main.waitFor(() => !jslab_web.examples.pending, 'the browser to install its examples');
    assert.equal(await main.evaluate(() => jslab_web.current_path), original_path);
    assert.equal(await main.evaluate((manager, filename) =>
      !!document.querySelector(manager)?.contentWindow.win_editor?.script_manager.getScriptByPath(filename)[0],
    manager, filename), was_open);

    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'navigate to the installed examples and open a script',
      fun: async function(assert, filename) {
        const previous_path = jsl.current_path;
        try {
          const directory = await goToExamplesFolder();
          assert.equal(directory, '/workspace/examples');
          assert.equal(jsl.current_path, directory + '/');
          assert.ok(existFile(filename));
          await openExample('plot2D.jsl');
        } finally {
          cd(previous_path);
        }
      }
    }, assert, filename);
    await editor.waitFor(filename => !!globalThis.win_editor?.script_manager.getScriptByPath(filename)[0],
      'the installed example to open in the Editor', 10000, filename);
  } finally {
    await fixture.release();
    if(!was_open && await main.evaluate(manager => !!document.querySelector(manager), manager)) {
      const close = await editor.evaluate(filename => {
        if(win_editor?.script_manager.getScriptByPath(filename)[0]) {
          return '.tab[title=' + CSS.escape(filename) + '] .tab-close';
        }
      }, filename);
      if(close) await editor.click(close);
    }
  }
}, { tags: ['gui', 'basic', 'examples'], gui_overrides: ['examples-assets'],
  gui_requires: ['browser-example-loading'], timeout_ms: 45000 });

tests.add('installModule runs npm install in a workspace-relative module directory', function(assert, directory) {
  const original = jsl.current_path;
  const project = pathJoin(directory, 'module');
  const dependency = pathJoin(directory, 'local-dependency');
  mkdir(project);
  mkdir(dependency);
  writeFile(pathJoin(dependency, 'package.json'), JSON.stringify({ name: 'local-dependency', version: '1.0.0' }));
  writeFile(pathJoin(project, 'package.json'), JSON.stringify({
    name: 'jslab-install-probe', version: '1.0.0', dependencies: { 'local-dependency': 'file:../local-dependency' }
  }));
  writeFile(pathJoin(project, '.npmrc'), [
    'offline=true', 'audit=false', 'fund=false', 'ignore-scripts=true', 'install-links=true',
    'cache=' + pathJoin(directory, 'npm-cache')
  ].join('\n'));
  try {
    cd(directory);
    installModule('module', true);
    const installed = JSON.parse(readFile(pathJoin(project, 'node_modules', 'local-dependency', 'package.json'), 'utf8'));
    assert.equal(installed.name, 'local-dependency');
    const lock = JSON.parse(readFile(pathJoin(project, 'package-lock.json'), 'utf8'));
    assert.equal(lock.name, 'jslab-install-probe');
    assert.equal(existFile(pathJoin(directory, 'package-lock.json')), false);
  } finally {
    cd(original);
  }
}, { tags: ['command-window', 'basic', 'npm-install'], workspace_directory: {}, gui_requires: ['windows-processes'], timeout_ms: 60000 });

tests.add('installModule in basic reports npm errors', function(assert, directory) {
  writeFile(pathJoin(directory, 'package.json'), '{"name": ');
  writeFile(pathJoin(directory, '.npmrc'), 'offline=true\naudit=false\ncache=' + pathJoin(directory, 'npm-cache'));
  assert.throws(() => installModule(directory), /@installModule:.*EJSONPARSE/s);
  assert.equal(existFile(pathJoin(directory, 'package-lock.json')), false);
}, { tags: ['command-window', 'basic', 'npm-install'], workspace_directory: {}, gui_requires: ['windows-processes'], timeout_ms: 60000 });

tests.add('getCompletions prioritizes exact match and includes context symbols', function(assert) {
  jsl.context.customKeyword2 = true;
  jsl.context.customAction = () => {};
  try {
    const completions = jsl.inter.basic.getCompletions(['customKeyword', '', ['customKeyword']]);
    assert.equal(completions[0], 'customKeyword');
    assert.ok(completions.includes('customKeyword2'));
  } finally {
    delete jsl.context.customKeyword2;
    delete jsl.context.customAction;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('global autocomplete ranks prefixes above case-insensitive substring matches', function(assert) {
  const names = ['migrationTopic', 'editMigrationTopic', 'makeOnlineMigrationTopic'];
  for(const name of names) jsl.context[name] = () => {};
  try {
    const { items } = jsl.inter.basic.getCompletions({ start: 'migrationtopic' });
    assert.deepEqual(items, names);
  } finally {
    for(const name of names) delete jsl.context[name];
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('getCompletions ranks property prefixes before substring and fuzzy matches', function(assert) {
  const { basic } = jsl.inter;
  const value = Object.assign(Object.create({ prop10: true, prop2: true, _private: true }),
    { prop1: true, unrelatedProp: true, printOnlyProperties: true });
  jsl.context.completion_value = value;
  try {
    const context = JSON.stringify([{ type: 'variable', string: 'completion_value' }]);
    const completions = basic.getCompletions(['prop', context, []]);
    assert.deepEqual(completions.slice(0, 3), ['prop1', 'prop2', 'prop10']);
    assert.ok(completions.includes('unrelatedProp'));
    assert.ok(basic.getCompletions(['pop', context, []]).includes('printOnlyProperties'));
    assert.equal(basic.getCompletions(['u', context, []]).includes('unrelatedProp'), true);
    assert.equal(basic.getCompletions(['n', context, []]).includes('unrelatedProp'), false);
    assert.deepEqual(basic.getCompletions({ expression: 'completion_value', start: 'related' }).items, ['unrelatedProp']);
  } finally {
    delete jsl.context.completion_value;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('console completion and eager preview do not invoke accessors', function(assert) {
  const { basic } = jsl.inter;
  let getter_calls = 0;
  const value = { alpha: 1, get computed() { getter_calls++; return 2; } };
  jsl.context.completion_value = value;
  try {
    const { items } = basic.getCompletions({ expression: 'completion_value', input: 'completion_value.' });
    assert.ok(items.includes('computed'));
    assert.equal(basic._getConsolePreview('completion_value').success, true);
    assert.equal(getter_calls, 0);
  } finally {
    delete jsl.context.completion_value;
  }
}, { tags: ['command-window', 'basic-commands', 'basic', 'console'] });

tests.add('console suggestions and previews tolerate revoked workspace proxies', function(assert) {
  const { basic } = jsl.inter;
  const revoked = Proxy.revocable({}, {});
  const retired_function = Proxy.revocable(() => {}, {});
  jsl.context.retired = revoked.proxy;
  jsl.context.retiredFunction = retired_function.proxy;
  jsl.context.completion_value = Object.assign(Object.create(revoked.proxy), { own: 1 });
  revoked.revoke();
  retired_function.revoke();
  try {
    assert.deepEqual(basic.getCompletions({ expression: 'retired', input: 'retired.' }).items, []);
    assert.deepEqual(basic.getCompletions({ expression: 'completion_value', input: 'completion_value.' }).items, ['own']);
    assert.deepEqual(basic.getCompletions({ start: 'retired', input: 'retired.get(' }).items,
      ['retired', 'retiredFunction']);
    const preview = basic._getConsolePreview('retired');
    if(preview.success) {
      assert.equal(preview.value.description, jsl.inter.lang.string(629));
      assert.equal(preview.value.object_id, undefined);
    } else {
      assert.equal(preview.reason, 'unavailable');
    }
    assert.equal(basic._getConsolePreview('retired.member').success, false);
    assert.equal(basic.getCompletions({ input: 'retiredFunction(' }).argument_hint, null);
  } finally {
    delete jsl.context.retired;
    delete jsl.context.retiredFunction;
    delete jsl.context.completion_value;
  }
}, { tags: ['command-window', 'basic-commands', 'basic', 'console'] });

tests.add('console member completion and preview stop at a repeated prototype', function(assert) {
  const { basic } = jsl.inter;
  let prototype_checks = 0;
  const prototype = new Proxy({}, { getPrototypeOf() {
    prototype_checks++;
    if(prototype_checks > 20) throw Error('Repeated prototype traversal');
    return prototype;
  } });
  jsl.context.completion_value = Object.assign(Object.create(prototype), { own: 1 });
  try {
    assert.deepEqual(basic.getCompletions({ expression: 'completion_value' }).items, ['own']);
    assert.equal(basic._getConsolePreview('completion_value.missing').success, false);
    assert.ok(prototype_checks < 20);
  } finally {
    delete jsl.context.completion_value;
  }
}, { tags: ['command-window', 'basic-commands', 'basic', 'console'] });

tests.add('console eager preview safely evaluates primitive expressions', function(assert) {
  const { basic } = jsl.inter;
  let getter_calls = 0;
  Object.defineProperty(jsl.context, 'dangerous_preview', {
    configurable: true,
    get() { getter_calls++; return 99; }
  });
  try {
    const preview = source => basic._getConsolePreview(source);
    assert.equal(preview('1 + 2 * 3').value.description, '7');
    assert.equal(preview('`value ${2 + 3}`').value.description, '"value 5"');
    assert.equal(preview('false && dangerous_preview').value.type, 'boolean');
    assert.deepEqual(basic._resolveConsoleExpression('false && dangerous_preview'), { success: true, value: false });
    assert.equal(preview('true ? 4 : dangerous_preview').value.description, '4');
    assert.equal(preview('dangerous_preview + 1').success, false);
    assert.equal(getter_calls, 0);
  } finally {
    delete jsl.context.dangerous_preview;
  }
}, { tags: ['command-window', 'basic-commands', 'basic', 'console'] });

tests.add('console Map completion limits the key preview without invoking a user key method', function(assert) {
  const map = new Map(Array.from({ length: 1200 }, (_, index) => ['key' + index, index]));
  let custom_calls = 0;
  map.keys = () => { custom_calls++; return Map.prototype.keys.call(map); };
  jsl.context.completion_map = map;
  try {
    const result = jsl.inter.basic.getCompletions({ input: 'completion_map.get(' });
    assert.equal(custom_calls, 0);
    assert.equal(result.items.length, 1000);
    assert.equal(result.items.at(-1), '"key999"');
  } finally {
    delete jsl.context.completion_map;
  }
}, { tags: ['command-window', 'basic-commands', 'basic', 'console'] });

tests.add('console history completions are ordered and deduplicated', function(assert) {
  const completions = jsl.inter.basic.getCompletions({
    start: 'pri', input: 'pri', keywords: [], history: ['print(1)', 'print(1)', 'print(2)']
  });
  assert.deepEqual(completions.items.filter(item => item?.history).map(item => item.text), ['print(1)', 'print(2)']);
}, { tags: ['command-window', 'basic-commands', 'basic', 'console'] });


tests.add('addpath normalizes path separator and deduplicates saved paths', function(assert, directory) {
  const expected = jsl.inter.env.addPathSep(directory);
  try {
    addpath(directory);
    addpath(expected);
    assert.deepEqual(path().filter(entry => entry === expected), [expected]);
    assert.deepEqual(jsl.saved_paths.filter(entry => entry === expected), [expected]);
  } finally {
    rmpath(directory);
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('rmpath removes the normalized saved directory', function(assert, directory) {
  const expected = jsl.inter.env.addPathSep(directory);
  try {
    addpath(expected);
    assert.ok(jsl.saved_paths.includes(expected));
    assert.equal(rmpath(directory).includes(expected), false);
    assert.equal(jsl.saved_paths.includes(expected), false);
  } finally {
    rmpath(directory);
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('path exposes current/includes/saved search paths', function(assert, directory) {
  const first = pathJoin(directory, 'libA');
  const second = pathJoin(directory, 'libB');
  mkdir(first);
  mkdir(second);
  try {
    addpath(first, second);
    const entries = path();
    assert.ok(entries.includes(jsl.current_path));
    assert.ok(entries.includes(jsl.includes_path));
    assert.ok(entries.includes(jsl.inter.env.addPathSep(first)));
    assert.ok(entries.includes(jsl.inter.env.addPathSep(second)));
  } finally {
    rmpath(first, second);
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('which resolves a file from a saved search directory', function(assert, directory) {
  const filename = 'fixture-search-file.jsl';
  const file = pathJoin(directory, filename);
  writeFile(file, '1;');
  try {
    addpath(directory);
    assert.equal(which(filename), file);
  } finally {
    rmpath(directory);
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('who returns workspace variable names', function(assert) {
  Object.assign(jsl.context, { fixtureAlpha: 1, fixtureBeta: 2, fixtureGamma: 3 });
  try {
    const names = who();
    for(const name of ['fixtureAlpha', 'fixtureBeta', 'fixtureGamma']) assert.ok(names.includes(name));
  } finally {
    for(const name of ['fixtureAlpha', 'fixtureBeta', 'fixtureGamma']) delete jsl.context[name];
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('who supports wildcard filters', function(assert) {
  const names = ['fixtureAlpha', 'fixtureBeta', 'fixtureGamma1', 'fixtureDelta'];
  for(const name of names) jsl.context[name] = true;
  try {
    const matches = who('fixtureA*', 'fixture*1');
    assert.deepEqual(matches, ['fixtureAlpha', 'fixtureGamma1']);
  } finally {
    for(const name of names) delete jsl.context[name];
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('workspace wildcard searches finish when repeated fragments nearly match a name', function(assert) {
  const name = 'a'.repeat(60);
  jsl.context[name] = true;
  jsl.context[name + 'b'] = true;
  try {
    assert.deepEqual(who('*a'.repeat(12) + 'b').filter(match => match.startsWith(name)), [name + 'b']);
  } finally {
    delete jsl.context[name];
    delete jsl.context[name + 'b'];
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('whos exposes workspace rows with type details', function(assert) {
  Object.assign(jsl.context, { fixtureMass: 42, fixtureSamples: [1, 2, 3] });
  try {
    const rows = whos('fixtureMass', 'fixtureSamples');
    assert.deepEqual(rows.map(row => row.slice(0, 3)), [
      ['fixtureMass', 'number', 'Number'], ['fixtureSamples', 'object', 'Array']
    ]);
  } finally {
    delete jsl.context.fixtureMass;
    delete jsl.context.fixtureSamples;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('whos supports wildcard filters', function(assert) {
  const names = ['fixtureAlpha', 'fixtureBeta', 'fixtureGamma1'];
  for(const name of names) jsl.context[name] = true;
  try {
    assert.deepEqual(whos('fixture*1', 'fixtureA*').map(row => row[0]), ['fixtureAlpha', 'fixtureGamma1']);
  } finally {
    for(const name of names) delete jsl.context[name];
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('workspace name filters work with more names than one JavaScript call can accept', function(assert) {
  const names = Array.from({ length: 150000 }, (_, index) => 'filterFixture' + index);
  jsl.context[names.at(-1)] = true;
  jsl.context[names[0]] = true;
  try {
    assert.deepEqual(who(names), [names.at(-1), names[0]]);
  } finally {
    delete jsl.context[names.at(-1)];
    delete jsl.context[names[0]];
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('who and whos handle repeated wildcards and exact literal filters', function(assert) {
  const names = ['fixture.literal', 'fixtureXliteral', 'fixtureAlpha1', 'fixtureAlpha10'];
  for(const name of names) jsl.context[name] = 1;
  try {
    const filters = ['fixtureAlpha?', 'fixtureAlpha?', 'fixture.literal'];
    assert.deepEqual(who(filters), ['fixture.literal', 'fixtureAlpha1']);
    assert.deepEqual(whos(filters).map(row => row[0]), ['fixture.literal', 'fixtureAlpha1']);
  } finally {
    for(const name of names) delete jsl.context[name];
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('which supports -all option and returns all matches from search paths', function(assert, directory) {
  const src = pathJoin(directory, 'src');
  const vendor = pathJoin(directory, 'vendor');
  const filename = 'fixture-duplicate.jsl';
  const paths = [directory, src, vendor].map(folder => pathJoin(folder, filename));
  const original = jsl.current_path;
  mkdir(src);
  mkdir(vendor);
  paths.forEach((file, index) => writeFile(file, String(index)));
  try {
    cd(directory);
    addpath(src, vendor);
    assert.deepEqual(which(filename, '-all').sort(), paths.sort());
    assert.deepEqual(which('-all', filename).sort(), paths);
  } finally {
    rmpath(src, vendor);
    cd(original);
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('isfile and isfolder detect entries through relative inputs', function(assert, directory) {
  const original = jsl.current_path;
  const logs = pathJoin(directory, 'logs');
  mkdir(logs);
  writeFile(pathJoin(logs, 'run.log'), 'reading');
  try {
    cd(directory);
    assert.equal(isfolder('logs'), true);
    assert.equal(isfile(pathJoin('logs', 'run.log')), true);
    assert.equal(isfile('missing.log'), false);
    assert.equal(isfolder('missing-folder'), false);
  } finally {
    cd(original);
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('dir and ls list directory contents and wildcard matches', function(assert, directory) {
  const original = jsl.current_path;
  const logs = pathJoin(directory, 'logs');
  mkdir(logs);
  writeFile(pathJoin(logs, 'a.txt'), 'a');
  writeFile(pathJoin(logs, 'b.bin'), 'b');
  try {
    cd(directory);
    assert.deepEqual(ls('logs').sort(), ['a.txt', 'b.bin']);
    const entries = dir(pathJoin('logs', '*.txt'));
    assert.equal(entries.length, 1);
    assert.equal(entries[0].name, 'a.txt');
    assert.equal(entries[0].isdir, false);
  } finally {
    cd(original);
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('dir reports consistent metadata for a directory, wildcard and file path', function(assert, directory) {
  const file = pathJoin(directory, 'readings.csv');
  assert.equal(writeFile(file, '1,2\n'), true);
  assert.equal(mkdir(pathJoin(directory, 'archive.csv')), true);
  assert.equal(mkdir(pathJoin(directory, 'nested')), true);
  const rows = dir(directory).map(item => [item.name, item.isdir]);
  assert.deepEqual(rows.sort((a, b) => a[0].localeCompare(b[0])), [['archive.csv', true], ['nested', true], ['readings.csv', false]]);
  const matches = dir(pathJoin(directory, '*.csv'));
  assert.equal(matches.length, 2);
  const item = matches.find(entry => !entry.isdir);
  assert.equal(item?.name, 'readings.csv');
  assert.equal(item.folder, directory);
  assert.equal(item.bytes, 4);
  assert.ok(item.date instanceof Date);
  const info = jsl.inter.env._lstatPath(file);
  assert.equal(item.date.getTime(), info.mtime?.getTime() ?? info.mtimeMs);
  assert.deepEqual(dir(file), [item]);
  assert.deepEqual(filesInFolder(directory, 'csv'), [file]);
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('exist returns MATLAB-like codes and supports typed checks', function(assert, directory) {
  const file = pathJoin(directory, 'data.txt');
  const folder = pathJoin(directory, 'data');
  const missing = pathJoin(directory, 'missing');
  mkdir(folder);
  writeFile(file, 'reading');
  jsl.context.fixture_mass = 10;
  try {
    assert.equal(exist('fixture_mass'), 1);
    assert.equal(exist(file), 2);
    assert.equal(exist(folder), 7);
    assert.equal(exist('sin', 'builtin'), 5);
    assert.equal(exist('fixture_mass', 'var'), 1);
    assert.equal(exist(file, 'file'), 2);
    assert.equal(exist(folder, 'dir'), 7);
    assert.equal(exist(missing), 0);
  } finally {
    delete jsl.context.fixture_mass;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'], workspace_directory: {} });

tests.add('dbstop dbclear and dbstatus validate and apply debugger settings', async function(assert, directory) {
  const file = pathJoin(directory, 'breakpoint-settings.jsl');
  writeFile(file, 'const x = 1;\nx;\nx + 2;\nx + 3;');
  const original = await dbstatus();
  const pointAt = async line => (await dbstatus()).breakpoints.find(point => point.path === file && point.line === line);
  try {
    await dbstop(file, 4, 'x > 2', false);
    const point = await pointAt(4);
    assert.ok(point);
    assert.equal(point.condition, 'x > 2');
    assert.equal(point.enabled, false);
    await dbstop('error');
    assert.equal((await dbstatus()).pause_on_exceptions, 'uncaught');
    await dbstop('caught error');
    const caught = await dbstatus();
    await dbclear('error');
    assert.equal(caught.pause_on_exceptions, 'all');
    assert.equal((await dbstatus()).pause_on_exceptions, 'none');
    await dbclear(file, 4);
    assert.equal(await pointAt(4), undefined);
    await dbstop(file, 2);
    assert.ok(await pointAt(2));
    await dbclear();
    assert.deepEqual((await dbstatus()).breakpoints, []);
    assert.throws(() => dbstop(file, 0), /Invalid breakpoint arguments/);
    assert.throws(() => dbstop(file, 2, 3), /Invalid breakpoint arguments/);
    assert.throws(() => dbclear(file, 0), /positive line number/);
    assert.equal(typeof Object.getOwnPropertyDescriptor(jsl.context, 'keyboard').get, 'function');
  } finally {
    await dbclear();
    await dbclear('error');
    for(const point of original.breakpoints) await dbstop(point.path, point.line, point.condition, point.enabled);
    if(original.pause_on_exceptions === 'uncaught') await dbstop('error');
    if(original.pause_on_exceptions === 'all') await dbstop('caught error');
  }
}, { tags: ['command-window', 'basic', 'debugger-settings'], workspace_directory: {} });

tests.add('explicit workspace refresh publishes current sandbox data', async function(assert) {
  const { main } = gui_test_app;
  const row = '#workspace [variable="gui_explicit_refresh_probe"] .col-2';
  try {
    assert.equal(await main.evaluate(row => !!document.querySelector(row), row), false);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'jsl._setTimeout(() => {',
      '  globalThis.gui_explicit_refresh_probe = 17;',
      '  updateWorkspace();',
      '  if(jsl.no_ans && jsl.ignore_output) disp("gui-explicit-refresh-applied");',
      '}, 150);'
    ].join('\n'), 'gui-explicit-refresh-scheduled');
    await main.waitFor(row => document.querySelector(row)?.textContent === 'number' &&
      [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(entry => entry.textContent.includes('gui-explicit-refresh-applied')), 'Workspace reflects the explicit refresh', 10000, row);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'delete globalThis.gui_explicit_refresh_probe; updateWorkspace();', 'gui-explicit-refresh-removed');
  }
}, { tags: ['gui', 'sandbox', 'workspace', 'runtime-basic-actions'] });

tests.add('saved function monitors stop logging after interruption or unmonitoring', function(assert) {
  const { basic, execution, format } = jsl.inter;
  const original = jsl.context.monitorFixture = function monitorFixture(value) { return this.offset + value; };
  jsl.context.monitorFixtureAlias = original;
  try {
    const reports = value => [...format._console_objects.values()].filter(item =>
      Array.isArray(item) && item.length === 1 && item[0] === value).length;
    const old = basic.monitor(original);
    const before = reports(1201);
    assert.equal(old.call({ offset: 1 }, 1201), 1202);
    assert.equal(reports(1201), before + 1);
    execution.clearWorkspaceResources();
    assert.equal(old.call({ offset: 2 }, 1202), 1204);
    assert.equal(reports(1202), 0);
    Object.defineProperty(jsl.context, 'monitorFixtureAlias', {
      configurable: true, get() { throw Error('Do not read a replacement getter'); }
    });
    const current = basic.monitor(jsl.context.monitorFixture);
    assert.notEqual(current, old);
    assert.equal(jsl.context.monitorFixture, current);
    assert.equal(current.call({ offset: 4 }, 1203), 1207);
    assert.equal(reports(1203), 1);
    assert.equal(basic.unmonitor(current), true);
    assert.equal(jsl.context.monitorFixture, original);
    assert.equal(current.call({ offset: 5 }, 1204), 1209);
    assert.equal(reports(1204), 0);
  } finally {
    basic.unmonitor(original);
    delete jsl.context.monitorFixture;
    delete jsl.context.monitorFixtureAlias;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('function monitoring preserves constructor behavior and can change modes in place', function(assert) {
  const { basic, format } = jsl.inter;
  const Reading = jsl.context.ReadingFixture = function Reading(value) { this.value = value; };
  Reading.unit = () => 'V';
  Reading.prototype.sample = function() { return this.value; };
  try {
    const before = format._console_objects.size;
    const wrapped = basic.monitor(Reading);
    const instance = new wrapped(3);
    assert.ok(instance instanceof Reading);
    assert.equal(instance.sample(), 3);
    assert.equal(wrapped.unit(), 'V');
    assert.equal(format._console_objects.size, before + 1);
    assert.equal(basic.debugFunction(Reading), wrapped);
    assert.equal(basic._monitored_functions.get(wrapped).break_on_call, true);
    assert.equal(basic.monitor(wrapped), wrapped);
    assert.equal(basic._monitored_functions.get(wrapped).break_on_call, false);
    basic.unmonitor(wrapped);
    assert.equal(jsl.context.ReadingFixture, Reading);
  } finally {
    basic.unmonitor(Reading);
    delete jsl.context.ReadingFixture;
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('event monitors retire at workspace cleanup without removing other listeners', function(assert) {
  const { basic, execution, format } = jsl.inter;
  const target = new EventTarget();
  let external_calls = 0;
  target.addEventListener('click', () => { external_calls++; });
  const dispatch = (type, reported) => {
    const event = new Event(type);
    target.dispatchEvent(event);
    assert.equal(format._console_object_ids.has(event), reported);
  };
  try {
    const count = jsl.cleanup_registry.length;
    basic.monitorEvents(target, ['click', 'input']);
    basic.monitorEvents(target, 'click');
    assert.equal(jsl.cleanup_registry.length, count + 1);
    const old_click = basic.getEventListeners(target).click[0].listener;
    const old_cleanup = jsl.cleanup_registry.at(-1).fun;
    basic.unmonitorEvents(target, 'input');
    dispatch('input', false);
    dispatch('click', true);
    execution.clearWorkspaceResources();
    dispatch('click', false);
    assert.deepEqual(basic.getEventListeners(target), {});
    basic.monitorEvents(target, 'click');
    old_cleanup();
    const stale_event = new Event('click');
    old_click(stale_event);
    assert.equal(format._console_object_ids.has(stale_event), false);
    dispatch('click', true);
    assert.equal(external_calls, 3);
    basic.unmonitorEvents(target);
    assert.deepEqual(basic.getEventListeners(target), {});
  } finally {
    basic.unmonitorEvents(target);
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('unmonitorEvents stops logging the selected event groups', function(assert) {
  const { basic, format } = jsl.inter;
  const target = new EventTarget();
  let moves = 0;
  target.addEventListener('mousemove', () => { moves++; });
  const dispatch = (type, reported) => {
    const event = new Event(type);
    target.dispatchEvent(event);
    assert.equal(format._console_object_ids.has(event), reported);
  };
  const count = jsl.cleanup_registry.length;
  try {
    basic.monitorEvents(target, ['mouse', 'key', 'resize']);
    dispatch('mousemove', true);
    basic.unmonitorEvents(target, 'mouse');
    dispatch('mousemove', false);
    dispatch('keydown', true);
    basic.unmonitorEvents(target, ['key', 'resize']);
    dispatch('keydown', false);
    dispatch('resize', false);
    assert.equal(moves, 2);
    assert.deepEqual(basic.getEventListeners(target), {});
    assert.equal(jsl.cleanup_registry.length, count);
  } finally {
    basic.unmonitorEvents(target);
  }
}, { tags: ['command-window', 'basic-commands', 'basic'] });

tests.add('a failed event listener removal retires the whole monitor and still detaches other handlers', async function(assert) {
  const { basic, format } = jsl.inter;
  const baseline = jsl.cleanup_registry.length;
  const removed = [];
  const during_cleanup = new Event('input');
  class UnreliableEventTarget extends EventTarget {
    addEventListener(type, callback, options) {
      if(type === 'disabled') throw Error('Listener registration failed');
      return super.addEventListener(type, callback, options);
    }
    removeEventListener(type, callback, options) {
      removed.push(type);
      super.removeEventListener(type, callback, options);
      if(type === 'click') {
        this.dispatchEvent(during_cleanup);
        throw Error('Listener release failed');
      }
    }
  }
  const target = new UnreliableEventTarget();
  try {
    assert.throws(() => basic.monitorEvents(target, 'disabled'), /Listener registration failed/);
    assert.equal(jsl.cleanup_registry.length, baseline);
    basic.monitorEvents(target, ['click', 'input']);
    await assert.rejects(jsl.doCleanup(), /Listener release failed/);
    assert.deepEqual(removed, ['click', 'input']);
    assert.deepEqual(basic.getEventListeners(target), {});
    assert.equal(format._console_object_ids.has(during_cleanup), false);
    for(const type of ['click', 'input']) {
      const event = new Event(type);
      target.dispatchEvent(event);
      assert.equal(format._console_object_ids.has(event), false);
    }
    const remaining = jsl.cleanup_registry.length;
    basic.monitorEvents(target, 'input');
    assert.equal(jsl.cleanup_registry.length, remaining + 1);
    basic.unmonitorEvents(target);
    assert.equal(jsl.cleanup_registry.length, remaining);
  } finally {
    basic.unmonitorEvents(target);
  }
}, { tags: ['command-window', 'basic'] });

tests.add('event monitor releases a native listener registered after workspace cleanup', async function(assert) {
  const { basic, format } = jsl.inter;
  const order = [];
  let retired;
  class RetiringEventTarget extends EventTarget {
    addEventListener(type, callback, options) {
      order.push(['added', type]);
      retired = jsl.doCleanup();
      return super.addEventListener(type, callback, options);
    }
    removeEventListener(type, callback, options) {
      order.push(['removed', type]);
      return super.removeEventListener(type, callback, options);
    }
  }
  const target = new RetiringEventTarget();
  try {
    basic.monitorEvents(target, ['click', 'input']);
    await retired;
    assert.deepEqual(order, [['added', 'click'], ['removed', 'click']]);
    assert.equal(jsl.cleanup_registry.length, 0);
    assert.deepEqual(basic.getEventListeners(target), {});
    const event = new Event('click');
    target.dispatchEvent(event);
    assert.equal(format._console_object_ids.has(event), false);
  } finally {
    basic.unmonitorEvents(target);
  }
}, { tags: ['command-window', 'basic'] });

tests.add('collected event targets release monitor cleanup registrations', async function(assert) {
  const { main } = gui_test_app;
  const marker = 'basic-monitor-registrations-ready';
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceGarbageCollector(async collect => {
    let settled = false;
    const scenario = PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'collect unreferenced monitored event targets',
      fun: async function(assert, marker) {
        const original_count = jsl.cleanup_registry.length;
        const retained = new EventTarget();
        monitorEvents(retained, 'input');
        try {
          for(let index = 0; index < 200; index++) monitorEvents(new EventTarget(), 'input');
          assert.equal(jsl.cleanup_registry.length, original_count + 201);
          disp(marker);
          await assert.waitFor(() => jsl.cleanup_registry.length === original_count + 1,
            'cleanup registrations for collected targets to be released', 10000);
          assert.equal(getEventListeners(retained).input.length, 1);
        } finally {
          unmonitorEvents(retained);
        }
        assert.equal(jsl.cleanup_registry.length, original_count);
      },
      timeout_ms: 12000
    }, assert, marker).finally(() => { settled = true; });
    void scenario.catch(() => {});
    await main.waitFor(marker => [...document.querySelectorAll('#command-window-messages .data-in')]
      .some(message => message.textContent.includes(marker)), 'monitor registrations ready for garbage collection', 5000, marker);
    for(let attempt = 0; attempt < 8 && !settled; attempt++) await collect();
    await scenario;
  });
}, { tags: ['gui', 'basic', 'monitor-cleanup'], timeout_ms: 20000 });

exports.MODULE_TESTS = tests;
