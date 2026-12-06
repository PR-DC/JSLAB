/**
 * @file JSLAB override submodule scheduling tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */


const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

const tests = new PRDC_JSLAB_TESTS();
const scheduled = { tags: ['command-window', 'runtime-scheduling'] };

tests.add('console.table reads only its visible rows and counts the rest', async function(assert) {
  const { main } = gui_test_app;
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'bounded console tables', fun: function() {
    const rows = Array.from({ length: 10000 }, (_, value) => ({ gui_reading: value }));
    const keyed = Object.fromEntries(rows.map((row, index) => ['row' + index, row]));
    for(const [data, key] of [[rows, '100'], [keyed, 'row100']]) {
      Object.defineProperty(data, key, { get() { throw Error('Read a hidden row'); } });
      console.table(data);
    }
  } }, assert);
  const tables = await main.evaluate(() => [...document.querySelectorAll('#command-window-messages .data-in')]
    .map(node => node.textContent.trim()).filter(text => text.includes('gui_reading') && text.endsWith('... 9900 more rows')));
  assert.equal(tables.length, 2);
  assert.ok(tables[1].includes('row99'));
}, { tags: ['gui', 'runtime-scheduling'] });

tests.add('console.table accepts null values and missing columns in telemetry rows', async function(assert) {
  const { main } = gui_test_app;
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'console table values', fun: function() {
    console.table([{ gui_table_reading: null }, {}, { gui_table_reading: 42 }], ['gui_table_reading']);
    console.table([null, undefined, false, 'gui-table-scalar']);
  } }, assert);
  const tables = await main.evaluate(() => [...document.querySelectorAll('#command-window-messages .data-in')]
    .map(node => node.textContent));
  const telemetry = tables.find(text => text.includes('gui_table_reading') && text.includes('| 42'));
  for(const cell of ['null', 'undefined', '42']) assert.ok(telemetry?.includes('| ' + cell));
  const values = tables.find(text => text.includes('gui-table-scalar') && text.includes('| false'));
  for(const cell of ['null', 'undefined', 'false']) assert.ok(values?.includes('| ' + cell));
}, { tags: ['gui', 'runtime-scheduling'] });

tests.add('Scheduler cancels timers allocated while their workspace retires during registration', async function(assert) {
  const { execution } = jsl.inter;
  let fired = 0;
  for(const [schedule, registry] of [[setTimeout, jsl.started_timeouts], [setInterval, jsl.started_intervals]]) {
    const generation = execution.generation;
    const delay = { valueOf() { execution.clearWorkspaceResources(); return 20; } };
    const id = schedule(() => { fired++; }, delay);
    assert.ok(execution.generation > generation);
    assert.equal(registry.has(id), false);
  }
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 50));
  assert.equal(fired, 0);
}, scheduled);

tests.add('One-shot scheduling releases tracking even when the callback throws', async function(assert) {
  const schedulers = [
    [requestAnimationFrame, jsl.started_animation_frames, 'animation'],
    [requestIdleCallback, jsl.started_idle_callbacks, 'idle'],
    [setTimeout, jsl.started_timeouts, 'timeout'],
    [setImmediate, jsl.started_immediates, 'immediate']
  ];
  for(const [schedule, registry, type] of schedulers) {
    let fired = false;
    const id = schedule(() => {
      fired = true;
      throw Error('GUI ' + type + ' callback failed');
    });
    assert.ok(registry.has(id));
    await assert.waitFor(() => fired && !registry.has(id), type + ' callback delivered and released');
  }
}, { ...scheduled, expected_command_errors: [
  /^Error: GUI animation callback failed(?:\n|$)/, /^Error: GUI idle callback failed(?:\n|$)/,
  /^Error: GUI timeout callback failed(?:\n|$)/, /^Error: GUI immediate callback failed(?:\n|$)/
] });

tests.add('An interval samples workspace changes even when its callback throws', async function(assert) {
  const { main } = gui_test_app;
  const type = '#workspace [variable="gui_interval_probe"] .col-2';
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var gui_interval_probe = 0;', 'gui-interval-probe-created');
    await main.waitFor(selector => document.querySelector(selector)?.textContent === 'number', 'initial workspace type', 5000, type);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
      'globalThis.gui_interval_id = setInterval(() => {',
      '  clearInterval(gui_interval_id);',
      '  gui_interval_probe = "updated";',
      '  throw Error("GUI interval callback failed");',
      '}, 250);'
    ].join('\n'), 'gui-interval-scheduled');
    await main.waitFor(selector => document.querySelector(selector)?.textContent === 'string', 'workspace refresh after interval',
      10000, type);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'clearInterval(globalThis.gui_interval_id); delete globalThis.gui_interval_id; delete globalThis.gui_interval_probe;',
      'gui-interval-probe-removed');
  }
}, { tags: ['gui', 'runtime-scheduling'], expected_command_errors: [/^Error: GUI interval callback failed(?:\n|$)/] });

tests.add('an interval observes the same in-flight native promise only once', async function(assert) {
  let fail, calls = 0;
  let result = new jsl._Promise((_resolve, reject) => { fail = reject; });
  const id = setInterval(() => { calls++; return result; }, 1);
  try {
    await assert.waitFor(() => calls >= 25, 'multiple real interval ticks share the same promise');
    fail(Error('Shared request failed'));
    let reject_next;
    const next = new jsl._Promise((_resolve, reject) => { reject_next = reject; });
    result = next;
    const first = calls;
    await assert.waitFor(() => calls > first, 'interval observes the next promise');
    reject_next(Error('Next request failed'));
    let then_calls = 0;
    result = { then(resolve) { then_calls++; resolve(); } };
    await assert.waitFor(() => then_calls >= 2, 'regular thenables are observed on consecutive ticks');
  } finally {
    clearInterval(id);
  }
}, { ...scheduled, expected_command_errors: [/^Error: Shared request failed(?:\n|$)/, /^Error: Next request failed(?:\n|$)/] });

tests.add('scheduled callback rejections report only in their original workspace', async function(assert) {
  const schedulers = [
    [requestAnimationFrame, 'animation'], [requestIdleCallback, 'idle'],
    [setTimeout, 'timeout'], [setImmediate, 'immediate'], [setInterval, 'interval']
  ];
  const finish = [];
  for(const [schedule, type] of schedulers) {
    let started = 0;
    let id;
    id = schedule(() => {
      started++;
      if(type === 'interval') clearInterval(id);
      return jsl._Promise.reject(Error('Live ' + type + ' request failed'));
    });
    await assert.waitFor(() => started === 1, type + ' live callback');
    id = schedule(() => {
      if(type === 'interval') clearInterval(id);
      return new jsl._Promise((_resolve, reject) => { finish.push(reject); });
    });
  }
  await assert.waitFor(() => finish.length === schedulers.length, 'all pending scheduled callbacks start');
  jsl.inter.execution.clearWorkspaceResources();
  for(const fail of finish) fail(Error('Retired timer callback failed'));
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
}, { ...scheduled, expected_command_errors: ['animation', 'idle', 'timeout', 'immediate', 'interval']
  .map(type => new RegExp('^Error: Live ' + type + ' request failed(?:\\n|$)')) });

tests.add('scheduled callbacks read thenables once and report throwing getters as async failures', async function(assert) {
  let reads = 0;
  let calls = 0;
  let receiver;
  const thenable = {
    get then() {
      reads++;
      if(reads > 1) throw Error('then was read twice');
      return function(_resolve, reject) {
        receiver = this;
        calls++;
        reject(Error('thenable rejected'));
      };
    }
  };
  const first = setTimeout(() => thenable, 0);
  await assert.waitFor(() => calls === 1, 'thenable was called');
  assert.equal(reads, 1);
  assert.equal(receiver, thenable);

  let inspected = false;
  const second = setTimeout(() => ({ get then() {
    inspected = true;
    throw Error('then getter failed');
  } }), 0);
  await assert.waitFor(() => inspected && !jsl.started_timeouts.has(second), 'throwing getter was reported and released');
  assert.equal(jsl.started_timeouts.has(first), false);
}, { ...scheduled, expected_command_errors: [/^Error: thenable rejected(?:\n|$)/, /^Error: then getter failed(?:\n|$)/] });

tests.add('requestAnimationFrame registers, executes and clears request id', async function(assert) {
  let timestamp;
  const id = requestAnimationFrame(value => { timestamp = value; });
  assert.ok(jsl.started_animation_frames.has(id));
  await assert.waitFor(() => Number.isFinite(timestamp), 'animation frame timestamp');
  assert.equal(jsl.started_animation_frames.has(id), false);
}, scheduled);

tests.add('cancelAnimationFrame delegates cancellation and removes tracking', async function(assert) {
  let cancelled = false;
  let delivered = false;
  const id = requestAnimationFrame(() => { cancelled = true; });
  const live = requestAnimationFrame(() => { delivered = true; });
  cancelAnimationFrame(id);
  assert.equal(jsl.started_animation_frames.has(id), false);
  assert.equal(jsl.started_animation_frames.has(live), true);
  await assert.waitFor(() => delivered, 'the other frame still runs');
  assert.equal(cancelled, false);
}, scheduled);

tests.add('requestIdleCallback and cancelIdleCallback manage idle queue', async function(assert) {
  let cancelled = false;
  let deadline;
  const first = requestIdleCallback(() => { cancelled = true; }, { timeout: 100 });
  const second = requestIdleCallback(info => { deadline = info; }, { timeout: 100 });
  cancelIdleCallback(first);
  assert.equal(jsl.started_idle_callbacks.has(first), false);
  assert.ok(jsl.started_idle_callbacks.has(second));
  await assert.waitFor(() => deadline, 'idle callback deadline');
  assert.equal(typeof deadline.didTimeout, 'boolean');
  assert.ok(deadline.timeRemaining() >= 0);
  assert.equal(jsl.started_idle_callbacks.has(second), false);
  assert.equal(cancelled, false);
}, scheduled);

tests.add('setInterval and clearInterval track interval ids', async function(assert) {
  let ticks = 0;
  const id = setInterval(() => { ticks++; }, 10);
  try {
    assert.ok(jsl.started_intervals.has(id));
    await assert.waitFor(() => ticks > 0, 'first interval tick');
  } finally {
    clearInterval(id);
  }
  const retired = ticks;
  assert.equal(jsl.started_intervals.has(id), false);
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 25));
  assert.equal(ticks, retired);
}, scheduled);

tests.add('setTimeout executes callback with args and clears tracking', async function(assert) {
  let observed;
  const id = setTimeout((a, b) => { observed = [a, b]; }, 10, 'x', 'y');
  const cancelled = setTimeout(() => { observed = ['cancelled']; }, 5);
  assert.ok(jsl.started_timeouts.has(id));
  clearTimeout(cancelled);
  assert.equal(jsl.started_timeouts.has(cancelled), false);
  await assert.waitFor(() => observed, 'timeout arguments');
  assert.deepEqual(observed, ['x', 'y']);
  assert.equal(jsl.started_timeouts.has(id), false);
}, scheduled);

tests.add('cross-clearing timeouts and intervals removes only their shared timer entries', async function(assert) {
  let ticks = 0;
  let frame_delivered = false;
  const timeout = setTimeout(() => { ticks++; }, 5);
  const interval = setInterval(() => { ticks++; }, 5);
  const frame = requestAnimationFrame(() => { frame_delivered = true; });
  clearInterval(String(timeout));
  clearTimeout(interval);
  assert.equal(jsl.started_timeouts.has(timeout), false);
  assert.equal(jsl.started_intervals.has(interval), false);
  assert.ok(jsl.started_animation_frames.has(frame));
  await assert.waitFor(() => frame_delivered, 'unrelated animation request');
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 25));
  assert.equal(ticks, 0);
}, scheduled);

tests.add('large timeout bursts release tracked handles after cancellation and delivery', async function(assert) {
  const count = 4000;
  let delivered = 0;
  const ids = Array.from({ length: count }, () => setTimeout(() => { delivered++; }, 10));
  assert.ok(ids.every(id => jsl.started_timeouts.has(id)));
  for(let index = 0; index < ids.length; index += 2) clearTimeout(String(ids[index]));
  assert.ok(ids.every((id, index) => jsl.started_timeouts.has(id) === Boolean(index % 2)));
  await assert.waitFor(() => delivered === count / 2, 'remaining timers fire');
  assert.ok(ids.every(id => !jsl.started_timeouts.has(id)));
}, scheduled);

tests.add('setImmediate executes callback and clearImmediate removes tracking', async function(assert) {
  const calls = [];
  const first = setImmediate(() => { calls.push('cancelled'); });
  const second = setImmediate(value => { calls.push(value); }, 'live');
  assert.ok(jsl.started_immediates.has(second));
  clearImmediate(first);
  assert.equal(jsl.started_immediates.has(first), false);
  await assert.waitFor(() => calls.length > 0, 'immediate completed');
  assert.deepEqual(calls, ['live']);
  assert.equal(jsl.started_immediates.has(second), false);
}, scheduled);

exports.MODULE_TESTS = tests;
