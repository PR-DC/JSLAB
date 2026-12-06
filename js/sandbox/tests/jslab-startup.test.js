/**
 * @file JSLAB runtime publication and submodule export tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTER, PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

tests.add('path resolution checks each candidate once and reports only distinct matches', async function(assert, directory) {
  const primary = pathJoin(directory, 'resolution-primary');
  const alternate = pathJoin(directory, 'resolution-alternate');
  const filename = 'gui-workspace-resolve.jsl';
  const selected = pathJoin(primary, filename);
  const duplicate = pathJoin(alternate, filename);
  const previous = [jsl.current_path, jsl.includes_path, jsl.saved_paths];
  try {
    mkdir(primary);
    mkdir(alternate);
    assert.ok(writeFile(selected, '17;') !== false);
    jsl.current_path = primary;
    jsl.includes_path = pathJoin(primary, '.');
    jsl.saved_paths = [primary, alternate, pathJoin(alternate, '.')];
    assert.equal(jsl.pathResolve(filename), selected);
    assert.ok(writeFile(duplicate, '19;') !== false);
    assert.equal(jsl.pathResolve(filename), selected);
    return duplicate;
  } finally {
    [jsl.current_path, jsl.includes_path, jsl.saved_paths] = previous;
  }
}, { tags: ['command-window', 'runtime-startup'], workspace_directory: { async verify(assert, duplicate) {
  const { main } = gui_test_app;
  const reports = await main.evaluate(duplicate => [...document.querySelectorAll('#command-window-messages .data-in')]
    .map(node => node.textContent).filter(text => text.includes('@pathResolve:') && text.includes(duplicate)), duplicate);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].split(duplicate).length, 2);
} } });

tests.add('Promise traffic batches counters independently of background workspace scans', async function(assert) {
  const before = jsl._published_workspace;
  let finish;
  try {
    const active = new Promise(resolve => { finish = resolve; });
    for(let batch = 0; batch < 5; batch++) {
      const settle = Array.from({ length: 100 }, () => {
        let done;
        new Promise(resolve => { done = resolve; });
        return done;
      });
      assert.equal(jsl.promises_number, 101);
      settle.forEach(resolve => resolve());
      assert.equal(jsl.promises_number, 1);
    }
    globalThis.gui_startup_background_value = 42;
    await assert.waitFor(() => jsl._last_activity_stats?.promises === 1, 'retained promise appears in live activity statistics');
    assert.equal(jsl._published_workspace, before);
    await assert.waitFor(() => jsl._published_workspace?.some(row => row[0] === 'gui_startup_background_value'),
      'independently scheduled workspace snapshot');
    finish(42);
    assert.equal(await active, 42);
    await assert.waitFor(() => jsl._last_activity_stats?.promises === 0, 'published promise count returns to zero');
  } finally {
    finish?.(42);
    delete globalThis.gui_startup_background_value;
  }
}, { tags: ['command-window', 'runtime-startup'] });

tests.add('real interval ticks refresh the rendered workspace while the resource count stays stable', async function(assert) {
  const { main } = gui_test_app;
  const selector = '#workspace [variable="gui_startup_interval_value"]';
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'globalThis.gui_startup_interval_id = setInterval(() => {',
      '  gui_startup_interval_value = (globalThis.gui_startup_interval_value || 0) + 1;',
      '}, 200);'
    ].join('\n'), 'gui-startup-interval-scheduled');
    await main.waitFor(() => document.getElementById('sandbox-stats-icon').classList.contains('async-busy'),
      'background interval is visible');
    await main.waitFor(selector => document.querySelector(selector)?.children[1].textContent === 'number',
      'interval publishes its workspace variable', 10000, selector);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'live interval count', fun: function(assert) {
      assert.equal(jsl.started_intervals.size, 1);
      assert.equal(jsl._last_activity_stats.intervals, 1);
      assert.ok(gui_startup_interval_value > 0);
    } }, assert);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'clearInterval(globalThis.gui_startup_interval_id); delete globalThis.gui_startup_interval_id; ' +
      'delete globalThis.gui_startup_interval_value;', 'gui-startup-interval-removed');
  }
  await main.waitVisible(selector, false);
}, { tags: ['gui', 'runtime-startup'] });

for(const method of ['setTimeout', 'setInterval']) {
  tests.add(method + ' publishes workspace changes when a live async callback settles', async function(assert) {
    const { main } = gui_test_app;
    const pending = '#workspace [variable="gui_startup_timer_pending"]';
    const result = '#workspace [variable="gui_startup_timer_result"]';
    try {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
        'globalThis.gui_startup_timer_handle = ' + method + '(async () => {',
        method === 'setInterval' ? '  clearInterval(gui_startup_timer_handle);' : '',
        '  globalThis.gui_startup_timer_pending = true;',
        '  await new jsl._Promise(resolve => { globalThis.gui_startup_timer_release = resolve; });',
        '  globalThis.gui_startup_timer_result = 42;',
        '}, 20);'
      ].join('\n'), 'gui-startup-timer-scheduled');
      await main.waitVisible(pending);
      await main.waitVisible(result, false);
      await PRDC_JSLAB_GUI_TESTER.runCommand(main,
        'jsl._setTimeout(globalThis.gui_startup_timer_release, 150);', 'gui-startup-timer-release-scheduled');
      await main.waitVisible(result);
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'published timer result', fun: function(assert) {
        assert.equal(gui_startup_timer_result, 42);
      } }, assert);
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
        'clearTimeout(globalThis.gui_startup_timer_handle); globalThis.gui_startup_timer_release?.();',
        'delete globalThis.gui_startup_timer_handle; delete globalThis.gui_startup_timer_release;',
        'delete globalThis.gui_startup_timer_pending; delete globalThis.gui_startup_timer_result;'
      ].join('\n'), 'gui-startup-timer-removed');
    }
  }, { tags: ['gui', 'runtime-startup'] });
}

tests.add('command completion replaces a queued workspace sample and stale generations cannot publish', async function(assert) {
  const { execution } = jsl.inter;
  const before = jsl._published_workspace;
  try {
    jsl._scheduleActivityWorkspaceRefresh();
    const previous = jsl._activity_workspace_refresh_pending;
    assert.ok(previous);
    execution.clearWorkspaceResources();
    jsl._scheduleActivityWorkspaceRefresh();
    const current = jsl._activity_workspace_refresh_pending;
    assert.ok(current && current !== previous);
    assert.equal(current.generation, execution.generation);
    globalThis.gui_startup_current_generation = 50;
    assert.equal(jsl._published_workspace, before);
    await assert.waitFor(() => jsl._published_workspace?.some(row => row[0] === 'gui_startup_current_generation'),
      'the current generation publishes its workspace');
    assert.equal(jsl._activity_workspace_refresh_pending, undefined);
  } finally {
    delete globalThis.gui_startup_current_generation;
  }
}, { tags: ['command-window', 'runtime-startup'] });

tests.add('workspace publication skips identical rows and keeps type changes and deletions', async function(assert) {
  const before = jsl._published_workspace;
  const updates = [];
  const publish = () => jsl._publishWorkspaceSnapshot(jsl.getWorkspace(), rows => updates.push(rows));
  try {
    globalThis.gui_startup_telemetry = 10;
    publish();
    for(let sample = 11; sample < 20; sample++) {
      globalThis.gui_startup_telemetry = sample;
      publish();
    }
    globalThis.gui_startup_telemetry = 'ready';
    publish();
    delete globalThis.gui_startup_telemetry;
    publish();
    assert.deepEqual(updates.map(rows => rows.find(row => row[0] === 'gui_startup_telemetry')?.[1]),
      ['number', 'string', undefined]);
  } finally {
    delete globalThis.gui_startup_telemetry;
    jsl._published_workspace = before;
  }
}, { tags: ['command-window', 'runtime-startup'] });

tests.add('throwing Promise executors release their accounting and invalid executors throw synchronously', async function(assert) {
  const TrackedPromise = Promise;
  assert.throws(() => new TrackedPromise(null), /resolver must be a function/);
  const rejected = [];
  for(let index = 0; index < 50; index++) {
    const error = Error('executor failed');
    const promise = new TrackedPromise(() => { throw error; });
    rejected.push(promise.catch(caught => assert.equal(caught, error)));
  }
  await jsl._Promise.all(rejected);
  assert.equal(jsl.promises_number, 0);
  assert.deepEqual(Object.keys(jsl.started_promises), []);
}, { tags: ['command-window', 'runtime-promises'] });

tests.add('repeated interval ticks share one observer for an in-flight workspace Promise', async function(assert) {
  let ticks = 0;
  let fail;
  const pending = new Promise((_resolve, reject) => { fail = reject; });
  const id = setInterval(() => { ticks++; return pending; }, 1);
  try {
    await assert.waitFor(() => ticks >= 40, 'the live interval observed one workspace promise forty times');
    assert.ok(jsl.promises_number <= 2, 'Repeated ticks retained additional promise observers');
    fail(Error('Shared workspace request failed'));
    await assert.waitFor(() => jsl.promises_number <= 1, 'workspace promise released after rejection');
  } finally {
    clearInterval(id);
  }
}, { tags: ['command-window', 'runtime-promises'], expected_command_errors: [/^Error: Shared workspace request failed(?:\n|$)/] });

tests.add('workspace promises remain counted while they adopt pending workspace promises', async function(assert) {
  const TrackedPromise = Promise;
  let finish;
  const source = new TrackedPromise(resolve => { finish = resolve; });
  const adopted = new TrackedPromise((resolve, reject) => {
    resolve(source);
    reject(Error('later rejection'));
    throw Error('later throw');
  });
  const chained = new TrackedPromise(resolve => resolve(adopted));
  assert.equal(jsl.promises_number, 3);
  finish(42);
  assert.equal(jsl.promises_number, 0);
  assert.equal(await chained, 42);
  assert.deepEqual(Object.keys(jsl.started_promises), []);
}, { tags: ['command-window', 'runtime-promises'] });

tests.add('settling a long adoption chain clears every workspace promise without recursive overflow', async function(assert) {
  const TrackedPromise = Promise;
  const depth = 12000;
  let finish;
  let tail = new TrackedPromise(resolve => { finish = resolve; });
  for(let index = 0; index < depth; index++) {
    tail = new TrackedPromise(resolve => resolve(tail));
  }
  assert.equal(jsl.promises_number, depth + 1);
  finish(42);
  assert.equal(jsl.promises_number, 0);
  assert.equal(await tail, 42);
  assert.deepEqual(Object.keys(jsl.started_promises), []);
}, { tags: ['command-window', 'runtime-promises'] });

tests.add('Promise accounting lets abandoned pending promises be collected', async function(assert) {
  let finish;
  const retained = new Promise(resolve => { finish = resolve; });
  const abandoned = Array.from({ length: 200 }, () => new Promise(() => {}));
  try {
    assert.equal(jsl.promises_number, 201);
    const promises = new Set(abandoned);
    assert.ok(Object.values(jsl.started_promises).every(entry => !promises.has(entry) && entry !== retained));
    promises.clear();
    abandoned.length = 0;
    if(typeof globalThis.gc === 'function') {
      for(let attempt = 0; attempt < 40 && jsl.promises_number > 1; attempt++) {
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
        globalThis.gc();
      }
      assert.equal(jsl.promises_number, 1);
    }
    const before = jsl.promises_number;
    finish(42);
    assert.equal(jsl.promises_number, before - 1);
    assert.equal(await retained, 42);
  } finally {
    jsl.stopPromises();
  }
}, { tags: ['command-window', 'runtime-startup'] });

tests.add('Promise adoption preserves custom then access and late settlement cannot decrement new work', async function(assert) {
  const TrackedPromise = Promise;
  let finish_old, finish_current;
  const old = new TrackedPromise(resolve => { finish_old = resolve; });
  jsl.stopPromises();
  const current = new TrackedPromise(resolve => { finish_current = resolve; });
  let accesses = 0;
  Object.defineProperty(old, 'then', { get() {
    accesses++;
    return function(resolve) {
      assert.equal(this, old);
      resolve('custom');
    };
  } });
  const customized = new TrackedPromise(resolve => resolve(old));
  assert.equal(await customized, 'custom');
  assert.equal(accesses, 1);
  finish_old('old');
  jsl.clearPromise(-1);
  assert.equal(jsl.promises_number, 1);
  finish_current(7);
  assert.equal(await current, 7);
  assert.equal(jsl.promises_number, 0);
}, { tags: ['command-window', 'runtime-promises'] });

tests.add('a Promise executor that clears its workspace cannot register a retired pending promise', async function(assert) {
  const execution = jsl.inter.execution;
  const generation = execution.generation;
  let finish_old;
  let finish_current;
  const old = new Promise(resolve => {
    finish_old = resolve;
    execution.clearWorkspaceResources();
  });
  assert.ok(execution.generation > generation);
  assert.equal(jsl.promises_number, 0);
  assert.deepEqual(Object.keys(jsl.started_promises), []);

  const current = new Promise(resolve => { finish_current = resolve; });
  const adopted = old.then(value => value + 1);
  assert.equal(jsl.promises_number, 2);
  finish_old(41);
  assert.equal(await adopted, 42);
  assert.equal(jsl.promises_number, 1);
  finish_current(7);
  assert.equal(await current, 7);
  assert.equal(jsl.promises_number, 0);
}, { tags: ['command-window', 'runtime-promises'] });

tests.add('clearing Promise accounting releases old adoption links before late settlement', async function(assert) {
  const TrackedPromise = Promise;
  let finish_source, finish_old, finish_current;
  const source = new TrackedPromise(resolve => { finish_source = resolve; });
  const source_state = jsl.started_promises[jsl.last_promise_id];
  const followers = Array.from({ length: 100 }, () => new TrackedPromise(resolve => resolve(source)));
  const old = new TrackedPromise(resolve => { finish_old = resolve; });
  assert.equal(source_state.followers.length, followers.length);

  jsl.stopPromises();
  const current = new TrackedPromise(resolve => { finish_current = resolve; });
  const current_state = jsl.started_promises[jsl.last_promise_id];
  const retired_links = source_state.followers?.length ?? 0;
  finish_old(current);
  const new_links = current_state.followers?.length ?? 0;
  finish_source(41);
  assert.equal(jsl.promises_number, 1);
  finish_current(42);
  assert.equal(await old, 42);
  assert.equal(await followers.at(-1), 41);
  assert.equal(jsl.promises_number, 0);
  assert.equal(retired_links, 0);
  assert.equal(new_links, 0);
}, { tags: ['command-window', 'runtime-promises'] });

tests.add('saved Promise observers belong to the next Command Window evaluation after Ctrl+C', async function(assert) {
  const { main } = gui_test_app;
  try {
    await PRDC_JSLAB_GUI_TESTER.submitCommand(main, [
      'globalThis.gui_startup_saved_promise = new Promise(resolve => { globalThis.gui_startup_release_saved = resolve; });',
      'globalThis.gui_startup_stale_calls = 0;',
      'gui_startup_saved_promise.then(() => { gui_startup_stale_calls++; });',
      'void (async () => { await gui_startup_saved_promise; gui_startup_stale_calls++; })();',
      'disp("gui-startup-saved-await");',
      'await jsl.awaitResource(new jsl._Promise(() => {}));'
    ].join('\n'));
    await main.waitFor(() => win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
      .some(entry => entry.textContent.includes('gui-startup-saved-await')), 'the first Command Window evaluation is waiting');
    await main.press('c', 2);
    await main.waitFor(() => !win_main.evaluating, 'interrupted Command Window evaluation');
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'observe a saved promise from the next evaluation', fun: async function(assert) {
      assert.equal(jsl.promises_number, 0);
      const next = gui_startup_saved_promise.then(value => value + 1);
      gui_startup_release_saved(41);
      assert.equal(await next, 42);
      assert.equal(gui_startup_stale_calls, 0);
      assert.equal(jsl.promises_number, 0);
    } }, assert);
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) {
      await main.press('c', 2);
      await main.waitFor(() => !win_main.evaluating, 'pending Command Window test exits');
    }
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'globalThis.gui_startup_release_saved?.();',
      'delete globalThis.gui_startup_saved_promise; delete globalThis.gui_startup_release_saved;',
      'delete globalThis.gui_startup_stale_calls;'
    ].join('\n'), 'gui-startup-saved-removed');
  }
}, { tags: ['gui', 'runtime-startup'], timeout_ms: 30000 });

tests.add('workspace Promise.then can observe native promises outside an evaluation', function(assert) {
  return PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'workspace Promise.then can observe native promises outside an evaluation',
    detached: true,
    fun: async function(assert) {
      const { execution } = jsl.inter;
      const NativePromise = jsl._Promise;
      const then = Promise.prototype.then;
      const afterTurn = () => new NativePromise(resolve => jsl._setTimeout(() => resolve('pending'), 0));
      const original_count = jsl.promises_number;
      assert.equal(execution.current, null);

      const result = then.call(NativePromise.resolve(41), value => value + 1);
      assert.equal(await NativePromise.race([result, afterTurn()]), 42);
      assert.equal(jsl.promises_number, original_count);

      let release;
      let calls = 0;
      const source = new NativePromise(resolve => { release = resolve; });
      const retired = then.call(source, () => ++calls);
      execution.cancel(null);
      release(7);
      assert.equal(await NativePromise.race([retired, afterTurn()]), 'pending');
      assert.equal(calls, 0);
      assert.equal(jsl.promises_number, original_count);
    }
  }, assert);
}, { tags: ['gui', 'runtime-startup'] });

tests.add('a fresh worker can refresh its workspace during its first task', async function(assert) {
  try {
    parallel.init(1);
    const report = await parallel.run({}, null, [], async () => {
      const initial = jsl.getWorkspaceProperties();
      jsl.onStatsChange();
      globalThis.gui_initial_worker_value = 42;
      try {
        return { ready: jsl.ready, initial, rows: jsl.getWorkspace() };
      } finally {
        delete globalThis.gui_initial_worker_value;
      }
    });
    assert.equal(report.ready, true);
    assert.equal(report.initial.includes('jsl'), false);
    assert.equal(report.initial.includes('gui_initial_worker_value'), false);
    assert.deepEqual(report.rows.find(row => row[0] === 'gui_initial_worker_value'),
      ['gui_initial_worker_value', 'number', 'Number']);
  } finally {
    parallel.terminate();
  }
}, { tags: ['command-window', 'runtime-startup'], timeout_ms: 20000 });

/** Checks what is visible at publication and after the worker finishes startup. */
function assertRuntimePublication(assert, report, empty) {
  assert.deepEqual(report.publications, [{ ready: false, has_basic: false, rows: [] }]);
  assert.equal(report.ready, true);
  assert.equal(report.stable, true);
  assert.equal(report.declared, true);
  assert.equal(report.builtin_count === 0, empty);
  assert.deepEqual(report.public_exports, Array(2).fill(empty ? 'undefined' : 'function'));
  assert.deepEqual(report.private_names, []);
}

for(const empty of [false, true]) {
  const name = empty ? 'runtime is published without builtin submodules' :
    'runtime is published once before submodule construction';
  tests.add(name, async function(assert, fixtures) {
    const probe = fixtures['runtime-startup'];
    if(probe.workspace) {
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name, fun: assertRuntimePublication, workspace_fixture: probe.workspace, timeout_ms: 25000
      }, assert, empty);
    } else {
      assertRuntimePublication(assert, await probe.report(empty), empty);
    }
  }, { tags: ['gui', 'runtime-startup'], gui_overrides: ['runtime-startup'], timeout_ms: 35000 });
}

tests.add('the live workspace detects shadowed functions and preserves internal references', function(assert) {
  const context = jsl.context;
  const original = Object.getOwnPropertyDescriptor(context, 'pathJoin');
  const protected_join = jsl.inter.pathJoin;
  const original_promise = Object.getOwnPropertyDescriptor(context, 'Promise');
  try {
    assert.ok(!jsl.getWorkspaceProperties().includes('pathJoin'));
    class Sample {}
    context.pathJoin = new Sample();
    assert.deepEqual(jsl.getWorkspace().find(row => row[0] === 'pathJoin'), ['pathJoin', 'object', 'Sample']);
    assert.equal(jsl.inter.pathJoin, protected_join);
    for(const value of [() => 42, undefined, null, 0]) {
      context.pathJoin = value;
      assert.ok(jsl.getWorkspaceProperties().includes('pathJoin'));
    }
    Object.defineProperty(context, 'pathJoin', {
      configurable: true, get() { throw Error('Workspace must not invoke getters'); }
    });
    assert.equal(jsl.getWorkspace().find(row => row[0] === 'pathJoin')[1], 'accessor');
    assert.ok(!jsl.getWorkspaceProperties().includes('Promise'));
    context.Promise = () => 42;
    assert.ok(jsl.getWorkspaceProperties().includes('Promise'));
  } finally {
    Object.defineProperty(context, 'pathJoin', original);
    Object.defineProperty(context, 'Promise', original_promise);
  }
  assert.ok(!jsl.getWorkspaceProperties().includes('pathJoin'));
  assert.ok(!jsl.getWorkspaceProperties().includes('Promise'));
}, { tags: ['command-window', 'runtime-startup'] });

tests.add('the live workspace lists user globals and shadows while excluding host-owned globals', function(assert) {
  const { context } = jsl;
  const parser = Object.getOwnPropertyDescriptor(context, 'parser');
  const host_name = '__JSLAB_gui_startup_host_owned';
  const user_name = 'gui_startup_visible_value';
  const preserve = jsl.inter.env._preserveContextGlobal;
  try {
    context[host_name] = 9;
    context[user_name] = 42;
    context.parser = () => 'shadowed';
    const names = jsl.getWorkspaceProperties();
    assert.ok(names.includes(user_name));
    assert.ok(names.includes('parser'));
    assert.equal(names.includes(host_name), preserve?.(host_name) !== true);
    assert.equal(names.includes('jsl'), false);
  } finally {
    delete context[host_name];
    delete context[user_name];
    if(parser) Object.defineProperty(context, 'parser', parser);
    else delete context.parser;
  }
}, { tags: ['command-window', 'runtime-startup'] });

tests.add('Workspace snapshots use constructor names without running user getters', async function(assert) {
  const context = jsl.context;
  let reads = 0;
  class Sample {}
  Object.defineProperty(Sample, 'name', { get() { reads++; return 'Custom name'; } });
  try {
    context.gui_startup_sample = new Sample();
    context.gui_startup_array = [1, 2];
    Object.defineProperty(context, 'gui_startup_accessor', { configurable: true, get: undefined });
    for(let index = 0; index < 5; index++) {
      const rows = jsl.getWorkspace();
      assert.deepEqual(rows.find(row => row[0] === 'gui_startup_sample'), ['gui_startup_sample', 'object', '/']);
      assert.deepEqual(rows.find(row => row[0] === 'gui_startup_array'), ['gui_startup_array', 'object', 'Array']);
      assert.deepEqual(rows.find(row => row[0] === 'gui_startup_accessor'), ['gui_startup_accessor', 'accessor', '/']);
    }
    assert.equal(reads, 0);
  } finally {
    delete context.gui_startup_sample;
    delete context.gui_startup_array;
    delete context.gui_startup_accessor;
  }
}, { tags: ['command-window', 'runtime-startup'] });

tests.add('workspace snapshots reuse constructor metadata only within a refresh', function(assert) {
  class Sample {}
  const proxy_detection = typeof jsl.inter.env._isWorkspaceProxy === 'function';
  let lookups = 0;
  const prototype = proxy_detection ? Sample.prototype : new Proxy(Sample.prototype, {
    getOwnPropertyDescriptor(target, key) {
      if(key === 'constructor') lookups++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  const names = Array.from({ length: 500 }, (_, index) => 'gui_startup_constructor_' + index);
  try {
    for(const name of names) jsl.context[name] = Object.create(prototype);
    const labels = () => jsl.getWorkspace().filter(row => row[0].startsWith('gui_startup_constructor_')).map(row => row[2]);
    const first = labels();
    assert.equal(first.length, 500);
    assert.ok(first.every(label => label === 'Sample'));
    if(!proxy_detection) assert.equal(lookups, 1);
    Object.defineProperty(Sample, 'name', { value: 'Renamed' });
    assert.ok(labels().every(label => label === 'Renamed'));
    if(!proxy_detection) assert.equal(lookups, 2);
  } finally {
    for(const name of names) delete jsl.context[name];
  }
}, { tags: ['command-window', 'runtime-startup'] });

tests.add('desktop workspace metadata does not invoke traps on proxied values or constructors', function(assert) {
  if(typeof jsl.inter.env._isWorkspaceProxy !== 'function') {
    assert.skip('JSLAB Web has no native Proxy detection for inspecting workspace metadata.');
  }
  const context = jsl.context;
  let traps = 0;
  const handler = {
    getPrototypeOf(target) { traps++; return Reflect.getPrototypeOf(target); },
    getOwnPropertyDescriptor(target, key) { traps++; return Reflect.getOwnPropertyDescriptor(target, key); }
  };
  const values = {
    gui_startup_proxy_value: new Proxy({}, handler),
    gui_startup_proxy_prototype: Object.create(new Proxy({}, handler)),
    gui_startup_proxy_constructor: Object.create({ constructor: new Proxy(function() {}, handler) })
  };
  const revoked = Proxy.revocable({}, handler);
  values.gui_startup_revoked_proxy = revoked.proxy;
  revoked.revoke();
  try {
    Object.assign(context, values);
    for(let index = 0; index < 5; index++) {
      const rows = new Map(jsl.getWorkspace().map(([name, ...metadata]) => [name, metadata]));
      assert.equal(traps, 0);
      assert.deepEqual(rows.get('gui_startup_proxy_value'), ['object', 'Proxy']);
      assert.deepEqual(rows.get('gui_startup_revoked_proxy'), ['object', 'Proxy']);
      assert.deepEqual(rows.get('gui_startup_proxy_prototype'), ['object', '/']);
      assert.deepEqual(rows.get('gui_startup_proxy_constructor'), ['object', '/']);
    }
  } finally {
    for(const name of Object.keys(values)) delete context[name];
  }
}, { tags: ['command-window', 'runtime-startup'] });

tests.add('Clear restores shadowed functions and removes user variables', async function(assert) {
  const context = jsl.context;
  const original = context.pathJoin;
  const protected_join = jsl.inter.pathJoin;
  let released = 0;
  jsl.addForCleanup({}, () => { released++; });
  context.pathJoin = { value: 42 };
  context.gui_startup_clear_value = [1, 2];
  assert.ok(jsl.getWorkspaceProperties().includes('pathJoin'));
  jsl.clear();
  assert.equal(context.pathJoin, original);
  assert.equal(jsl.inter.pathJoin, protected_join);
  assert.equal(Object.hasOwn(context, 'gui_startup_clear_value'), false);
  assert.ok(!jsl.getWorkspaceProperties().includes('pathJoin'));
  assert.equal(released, 1);
}, { tags: ['command-window', 'runtime-startup'] });

if(globalThis.jsl && process.versions.electron) {
  tests.add('test deadlines stay outside the desktop workspace timer registry', async function(assert) {
    const runtime = globalThis.jsl;
    const tester = new PRDC_JSLAB_TESTER('sandbox', { module_filter: 'no module selected', write_report: false });
    const previous = runtime.started_timeouts.size;
    const pending = new runtime._Promise(() => {});
    const timeout = assert.rejects(tester._awaitWithTimeout(pending, 20), /Timeout after 20 ms/);
    assert.equal(runtime.started_timeouts.size, previous);
    await timeout;
  }, { tags: ['integration', 'core'] });
}

exports.MODULE_TESTS = tests;
