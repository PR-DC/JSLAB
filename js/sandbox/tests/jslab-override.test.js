/**
 * @file JSLAB override submodule scheduling tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for jslab override test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER {

  /**
   * Removes element by value.
   * @param {*} arr Arr.
   * @param {*} value Value.
   * @returns {void}
   */
  static removeElementByValue(arr, value) {
    var index = arr.indexOf(value);
    if(index >= 0) {
      arr.splice(index, 1);
    }
  }

  /**
   * Creates override harness.
   * @returns {Object}
   */
  static createOverrideHarness() {
    var captured = {
      raf_callback: null,
      idle_callback: null,
      interval_clear_id: null,
      timeout_clear_id: null,
      immediate_clear_id: null,
      cancel_raf_id: null,
      cancel_idle_id: null
    };
    var stats_change_count = 0;

    var jsl = {
      started_animation_frames: new Set(),
      started_idle_callbacks: new Set(),
      started_intervals: new Set(),
      started_timeouts: new Set(),
      started_immediates: new Set(),
      inter: {
        array: {
          removeElementByValue: PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.removeElementByValue
        }
      },
      onStatsChange: function() {
        stats_change_count += 1;
      },
      _requestAnimationFrame: function(callback) {
        captured.raf_callback = callback;
        return 11;
      },
      _cancelAnimationFrame: function(request_id) {
        captured.cancel_raf_id = request_id;
      },
      _requestIdleCallback: function(callback, options) {
        captured.idle_options = options;
        captured.idle_callback = callback;
        return 12;
      },
      _cancelIdleCallback: function(request_id) {
        captured.cancel_idle_id = request_id;
      },
      _setInterval: function(callback) {
        captured.interval_callback = callback;
        return 13;
      },
      _clearInterval: function(request_id) {
        captured.interval_clear_id = request_id;
      },
      _setTimeout: function(callback) {
        captured.timeout_callback = callback;
        return 14;
      },
      _clearTimeout: function(request_id) {
        captured.timeout_clear_id = request_id;
      },
      _setImmediate: function(callback) {
        captured.immediate_callback = callback;
        return 15;
      },
      _clearImmediate: function(request_id) {
        captured.immediate_clear_id = request_id;
      }
    };

    var override = Object.create(PRDC_JSLAB_OVERRIDE.prototype);
    override.jsl = jsl;

    return {
      override,
      jsl,
      captured,
      stats_change_count_ref: function() {
        return stats_change_count;
      }
    };
  }
}


const { PRDC_JSLAB_OVERRIDE } = require('../jslab-override');
const { PRDC_JSLAB_LIB_FORMAT } = require('../format');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('console.table reads only its visible rows and counts the rest', function(assert) {
  const { override, jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  jsl.inter.format = { safeStringify: value => String(value) };
  const rows = Array.from({ length: 10000 }, (_, value) => ({ reading: value }));
  const keyed = Object.fromEntries(rows.map((row, index) => ['row' + index, row]));
  for(const [data, key] of [[rows, '100'], [keyed, 'row100']]) {
    Object.defineProperty(data, key, { get() { throw new Error('Read a hidden row'); } });
    const output = override._consoleTable(data);
    assert.ok(output.includes('reading'));
    assert.ok(output.endsWith('... 9900 more rows'));
  }
}, { tags: ['unit', 'override'] });

tests.add('console.table accepts null values and missing columns in telemetry rows', function(assert) {
  const { override, jsl } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  jsl.inter.format = new PRDC_JSLAB_LIB_FORMAT(jsl);
  const output = override._consoleTable([{ reading: null }, {}, { reading: 42 }], ['reading']);
  assert.ok(output.includes('0       | null'));
  assert.ok(output.includes('1       | undefined'));
  assert.ok(output.includes('2       | 42'));
  const scalar = override._consoleTable([null, undefined, false, 0]);
  assert.ok(scalar.includes('0       | null'));
  assert.ok(scalar.includes('1       | undefined'));
  assert.ok(scalar.includes('2       | false'));
  assert.ok(scalar.includes('3       | 0'));
}, { tags: ['unit', 'override'] });

tests.add('Scheduler cancels handles allocated after their workspace retires during registration', function(assert) {
  const { override, jsl, captured, stats_change_count_ref } =
    PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
  const execution = jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
  let fired = 0;
  for(const [method, callback, counter, cleared, id] of [
    ['requestAnimationFrame', 'raf_callback', 'started_animation_frames', 'cancel_raf_id', 11],
    ['setImmediate', 'immediate_callback', 'started_immediates', 'immediate_clear_id', 15],
    ['setTimeout', 'timeout_callback', 'started_timeouts', 'timeout_clear_id', 14],
    ['setInterval', 'interval_callback', 'started_intervals', 'interval_clear_id', 13],
    ['requestIdleCallback', 'idle_callback', 'started_idle_callbacks', 'cancel_idle_id', 12]
  ]) {
    const native = jsl['_' + method];
    jsl['_' + method] = (...args) => {
      execution.generation++;
      return native(...args);
    };
    assert.equal(override[method](() => { fired++; }, 5), id);
    assert.equal(captured[cleared], id);
    assert.deepEqual([...jsl[counter]], []);
    captured[callback]();
  }
  assert.equal(fired, 0);
  assert.equal(stats_change_count_ref(), 0);
}, { tags: ['unit', 'override'] });

tests.add('One-shot scheduling releases tracking even when the callback throws', function(assert) {
  const { override, jsl, captured, stats_change_count_ref } =
    PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  const registrations = [
    ['requestAnimationFrame', 'raf_callback', 'started_animation_frames'],
    ['requestIdleCallback', 'idle_callback', 'started_idle_callbacks'],
    ['setTimeout', 'timeout_callback', 'started_timeouts'],
    ['setImmediate', 'immediate_callback', 'started_immediates']
  ];
  for(const [method, callback, counter] of registrations) {
    const id = override[method](() => { throw new Error('callback failed'); });
    assert.deepEqual([...jsl[counter]], [id]);
    const stats_before = stats_change_count_ref();
    assert.throws(() => captured[callback](), /callback failed/);
    assert.deepEqual([...jsl[counter]], []);
    assert.equal(stats_change_count_ref(), stats_before + 1);
  }
}, { tags: ['unit', 'override'] });

tests.add('An interval samples workspace changes even when its callback throws', function(assert) {
  const { override, jsl, captured } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  const samples = [];
  let value = 0;
  jsl.ready = true;
  jsl._scheduleActivityWorkspaceRefresh = () => samples.push(value);
  const id = override.setInterval(() => {
    value++;
    throw Error('interval failed');
  }, 100);
  try {
    assert.throws(() => captured.interval_callback(), /interval failed/);
    assert.deepEqual(samples, [1]);
    assert.deepEqual([...jsl.started_intervals], [id]);
  } finally {
    override.clearInterval(id);
  }
}, { tags: ['unit', 'override'] });

tests.add('an interval observes the same in-flight native promise only once', async function(assert) {
  const { override, jsl, captured } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  const reports = [];
  jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  let fail, calls = 0;
  let result = new Promise((_resolve, reject) => { fail = reject; });
  const id = override.setInterval(() => { calls++; return result; }, 10);
  try {
    for(let tick = 0; tick < 100; tick++) captured.interval_callback();
    fail(Error('Shared request failed'));
    await new Promise(setImmediate);
    assert.equal(calls, 100);
    assert.deepEqual(reports, ['Shared request failed']);
    result = Promise.reject(Error('Next request failed'));
    captured.interval_callback();
    await new Promise(setImmediate);
    assert.deepEqual(reports, ['Shared request failed', 'Next request failed']);

    let then_calls = 0;
    result = { then(resolve) { then_calls++; resolve(); } };
    captured.interval_callback();
    captured.interval_callback();
    await new Promise(setImmediate);
    assert.equal(then_calls, 2);
  } finally {
    override.clearInterval(id);
  }
}, { tags: ['unit', 'override'] });

tests.add('scheduled callback rejections report only in their original workspace', async function(assert) {
  const { override, jsl, captured } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  const reports = [];
  const execution = jsl.inter.execution = { generation: 0, wrap: callback => callback };
  jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  const registrations = [
    ['requestAnimationFrame', 'raf_callback'], ['requestIdleCallback', 'idle_callback'],
    ['setTimeout', 'timeout_callback'], ['setImmediate', 'immediate_callback'], ['setInterval', 'interval_callback']
  ];
  const retired = [];
  for(const [method, key] of registrations) {
    const current = Promise.reject(Error(method));
    current.catch(() => {});
    override[method](() => current);
    captured[key]();
    let fail;
    const pending = new Promise((_resolve, reject) => { fail = reject; });
    pending.catch(() => {});
    override[method](() => pending);
    captured[key]();
    retired.push(fail);
  }
  await new Promise(resolve => setImmediate(resolve));
  execution.generation++;
  for(const fail of retired) fail(Error('Retired timer callback failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reports, registrations.map(([method]) => method));
}, { tags: ['unit', 'override'] });

tests.add('scheduled callbacks read thenables once and report throwing getters as async failures', async function(assert) {
  const { override, jsl, captured } = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  const reports = [];
  jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  let reads = 0, calls = 0, receiver;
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
  override.setTimeout(() => thenable, 0);
  captured.timeout_callback();
  assert.equal(calls, 0);
  await new Promise(setImmediate);
  assert.equal(reads, 1);
  assert.equal(calls, 1);
  assert.equal(receiver, thenable);
  assert.deepEqual(reports, ['thenable rejected']);

  override.setTimeout(() => ({ get then() { throw Error('then getter failed'); } }), 0);
  captured.timeout_callback();
  await new Promise(setImmediate);
  assert.deepEqual(reports, ['thenable rejected', 'then getter failed']);
  assert.deepEqual([...jsl.started_timeouts], []);
}, { tags: ['unit', 'override'] });

tests.add('requestAnimationFrame registers, executes and clears request id', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  var called = false;
  var request_id = harness.override.requestAnimationFrame(function() {
    called = true;
  });

  assert.equal(request_id, 11);
  assert.deepEqual([...harness.jsl.started_animation_frames], [11]);
  harness.captured.raf_callback();
  assert.equal(called, true);
  assert.deepEqual([...harness.jsl.started_animation_frames], []);
}, { tags: ['unit', 'override'] });

tests.add('cancelAnimationFrame delegates cancellation and removes tracking', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  harness.jsl.started_animation_frames = new Set([11, 99]);
  harness.override.cancelAnimationFrame(11);

  assert.equal(harness.captured.cancel_raf_id, 11);
  assert.deepEqual([...harness.jsl.started_animation_frames], [99]);
}, { tags: ['unit', 'override'] });

tests.add('requestIdleCallback and cancelIdleCallback manage idle queue', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  var seen = null;
  var request_id = harness.override.requestIdleCallback(function(options) {
    seen = options;
  }, { timeout: 5 });

  assert.equal(request_id, 12);
  assert.deepEqual([...harness.jsl.started_idle_callbacks], [12]);
  const deadline = { timeRemaining: function() {
    return 5;
  } };
  harness.captured.idle_callback(deadline);
  assert.equal(seen, deadline);
  assert.deepEqual(harness.captured.idle_options, { timeout: 5 });
  assert.deepEqual([...harness.jsl.started_idle_callbacks], []);

  harness.jsl.started_idle_callbacks = new Set([12]);
  harness.override.cancelIdleCallback(12);
  assert.equal(harness.captured.cancel_idle_id, 12);
  assert.deepEqual([...harness.jsl.started_idle_callbacks], []);
}, { tags: ['unit', 'override'] });

tests.add('setInterval and clearInterval track interval ids', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  var request_id = harness.override.setInterval(function() {}, 100);
  assert.equal(request_id, 13);
  assert.deepEqual([...harness.jsl.started_intervals], [13]);

  harness.override.clearInterval(13);
  assert.equal(harness.captured.interval_clear_id, 13);
  assert.deepEqual([...harness.jsl.started_intervals], []);
}, { tags: ['unit', 'override'] });

tests.add('setTimeout executes callback with args and clears tracking', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  var observed = null;
  var request_id = harness.override.setTimeout(function(a, b) {
    observed = [a, b];
  }, 10, 'x', 'y');

  assert.equal(request_id, 14);
  assert.deepEqual([...harness.jsl.started_timeouts], [14]);
  harness.captured.timeout_callback();
  assert.deepEqual(observed, ['x', 'y']);
  assert.deepEqual([...harness.jsl.started_timeouts], []);

  harness.jsl.started_timeouts = new Set([14]);
  harness.override.clearTimeout(14);
  assert.equal(harness.captured.timeout_clear_id, 14);
  assert.deepEqual([...harness.jsl.started_timeouts], []);
}, { tags: ['unit', 'override'] });

tests.add('cross-clearing timeouts and intervals removes only their shared timer entries', function(assert) {
  const { override, jsl, captured, stats_change_count_ref } =
    PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  const timeout = override.setTimeout(() => {}, 100);
  const interval = override.setInterval(() => {}, 100);
  jsl.started_animation_frames.add(timeout);
  const before = stats_change_count_ref();

  override.clearInterval(String(timeout));
  override.clearTimeout(interval);
  assert.equal(captured.interval_clear_id, String(timeout));
  assert.equal(captured.timeout_clear_id, interval);
  assert.deepEqual([...jsl.started_timeouts], []);
  assert.deepEqual([...jsl.started_intervals], []);
  assert.deepEqual([...jsl.started_animation_frames], [timeout]);
  assert.equal(stats_change_count_ref(), before + 2);

  override.clearTimeout(timeout);
  override.clearInterval(interval);
  override.cancelAnimationFrame(999);
  override.cancelIdleCallback(999);
  override.clearImmediate(999);
  assert.equal(stats_change_count_ref(), before + 2);
}, { tags: ['unit', 'override'] });

tests.add('large timeout bursts release tracked handles after cancellation and delivery', function(assert) {
  const { override, jsl, stats_change_count_ref } =
    PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  const pending = new Map();
  let next_id = 0, delivered = 0;
  jsl._setTimeout = callback => {
    pending.set(++next_id, callback);
    return next_id;
  };
  jsl._clearTimeout = id => pending.delete(Number(id));
  const count = 4000;
  const tracked = Array.from({ length: count }, () => override.setTimeout(() => { delivered++; }, 1));
  assert.equal(jsl.started_timeouts.size, count);
  for(let index = 0; index < tracked.length; index += 2) override.clearTimeout(String(tracked[index]));
  assert.equal(jsl.started_timeouts.size, count / 2);
  for(const callback of pending.values()) callback();
  assert.equal(delivered, count / 2);
  assert.equal(jsl.started_timeouts.size, 0);
  assert.equal(stats_change_count_ref(), count * 2);
}, { tags: ['unit', 'override'] });

tests.add('setImmediate executes callback and clearImmediate removes tracking', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_JSLAB_OVERRIDE_TEST_HELPER.createOverrideHarness();
  var calls = 0;
  var request_id = harness.override.setImmediate(function() {
    calls += 1;
  });

  assert.equal(request_id, 15);
  assert.deepEqual([...harness.jsl.started_immediates], [15]);
  harness.captured.immediate_callback();
  assert.equal(calls, 1);
  assert.deepEqual([...harness.jsl.started_immediates], []);

  harness.jsl.started_immediates = new Set([15]);
  harness.override.clearImmediate(15);
  assert.equal(harness.captured.immediate_clear_id, 15);
  assert.deepEqual([...harness.jsl.started_immediates], []);
  assert.ok(harness.stats_change_count_ref() > 0);
}, { tags: ['unit', 'override'] });

exports.MODULE_TESTS = tests;
