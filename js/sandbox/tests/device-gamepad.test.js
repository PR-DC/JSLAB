/**
 * @file JSLAB device gamepad submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for device gamepad test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER {

  /**
   * Creates gamepad harness.
   * @returns {Object}
   */
  static createGamepadHarness() {
    var listeners = {};
    var removed_listeners = [];
    var cleanup_callbacks = [];
    var clear_interval_args = [];
    var gamepads = [];

    var jsl = {
      context: {
        addEventListener: function(name, handler) {
          listeners[name] = handler;
        },
        removeEventListener: function(name, handler) {
          removed_listeners.push([name, handler]);
        }
      },
      inter: {
        env: {
          navigator: {
            getGamepads: function() {
              return gamepads;
            }
          }
        },
        format: {
          isFunction: function(value) {
            return typeof value === 'function';
          }
        },
        clearIntervalIf: function(interval_id) {
          clear_interval_args.push(interval_id);
          clearInterval(interval_id);
          return undefined;
        }
      },
      addForCleanup: function(_target, callback) {
        cleanup_callbacks.push(callback);
        return () => cleanup_callbacks.pop();
      }
    };

    jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
    var gamepad = new PRDC_JSLAB_DEVICE_GAMEPAD(jsl, 'pad-1', 10);
    return {
      gamepad,
      listeners,
      removed_listeners,
      cleanup_callbacks,
      clear_interval_args,
      setGamepads: function(next_gamepads) {
        gamepads = next_gamepads;
      }
    };
  }
}


const { PRDC_JSLAB_DEVICE_GAMEPAD } = require('../device-gamepad');
const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('getGamepad finds matching id and returns serialized object', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  harness.setGamepads([
    null,
    { id: 'pad-1', connected: false },
    {
      id: 'pad-1',
      toJSON: function() {
        return { id: 'pad-1', connected: true };
      }
    }
  ]);

  assert.deepEqual(harness.gamepad._getGamepad(), { id: 'pad-1', connected: true });
  harness.setGamepads([]);
  assert.equal(harness.gamepad._getGamepad(), false);
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('data/connect/disconnect callbacks are invoked when configured', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  var connected = 0;
  var disconnected = 0;
  var last_data = null;

  harness.gamepad.setOnConnect(function() {
    connected += 1;
  });
  harness.gamepad.setOnDisconnect(function() {
    disconnected += 1;
  });
  harness.gamepad.setOnData(function(data) {
    last_data = data;
  });

  harness.gamepad._onConnect();
  assert.equal(harness.gamepad.active, true);
  assert.equal(connected, 1);

  harness.gamepad._onData({ axes: [0, 1] });
  assert.deepEqual(last_data, { axes: [0, 1] });
  assert.deepEqual(harness.gamepad.data, { axes: [0, 1] });

  harness.gamepad._onDisconnect();
  assert.equal(harness.gamepad.active, false);
  assert.equal(disconnected, 1);
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('a rapid gamepad reconnection reports disconnection first and respects close', function(assert) {
  const { gamepad, listeners, setGamepads } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  const events = [];
  try {
    setGamepads([{ id: 'pad-1', connected: true }]);
    listeners.gamepadconnected();
    gamepad.setOnConnect(() => events.push(['connect', gamepad.active]));
    gamepad.setOnDisconnect(() => events.push(['disconnect', gamepad.active]));
    events.length = 0;
    gamepad._onDisconnect();
    assert.deepEqual(events, [['disconnect', false], ['connect', true]]);
    gamepad.setOnDisconnect(() => gamepad.close());
    gamepad._onDisconnect();
    assert.equal(gamepad.active, false);
    assert.equal(gamepad.read_gamepad_loop, undefined);
    assert.deepEqual(events, [['disconnect', false], ['connect', true]]);
  } finally {
    gamepad.close();
  }
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('gamepad lifecycle callbacks report current failures and ignore errors from retired connections', async function(assert) {
  const { gamepad, listeners, setGamepads } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  const reports = [];
  let fail_connect, fail_disconnect, fail_current, fail_closed;
  const connecting = new Promise((_resolve, reject) => { fail_connect = reject; });
  const disconnecting = new Promise((_resolve, reject) => { fail_disconnect = reject; });
  const current_disconnect = new Promise((_resolve, reject) => { fail_current = reject; });
  const closed_disconnect = new Promise((_resolve, reject) => { fail_closed = reject; });
  connecting.catch(() => {});
  disconnecting.catch(() => {});
  current_disconnect.catch(() => {});
  closed_disconnect.catch(() => {});
  gamepad.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  gamepad.setOnConnect(() => connecting);
  gamepad.setOnDisconnect(() => disconnecting);
  try {
    setGamepads([{ id: 'pad-1', connected: true }]);
    listeners.gamepadconnected();
    gamepad.setOnConnect(() => { throw Error('Current connect callback failed'); });
    setGamepads([]);
    gamepad._onDisconnect();
    fail_connect(Error('Retired connect callback failed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, ['Current connect callback failed']);
    gamepad.setOnConnect(() => {});
    setGamepads([{ id: 'pad-1', connected: true }]);
    listeners.gamepadconnected();
    gamepad.setOnDisconnect(() => current_disconnect);
    setGamepads([]);
    gamepad._onDisconnect();
    fail_disconnect(Error('Previous disconnect callback failed'));
    fail_current(Error('Current disconnect callback failed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, ['Current connect callback failed', 'Current disconnect callback failed']);
    setGamepads([{ id: 'pad-1', connected: true }]);
    listeners.gamepadconnected();
    gamepad.setOnDisconnect(() => closed_disconnect);
    setGamepads([]);
    gamepad._onDisconnect();
    gamepad.close();
    fail_closed(Error('Closed disconnect callback failed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, ['Current connect callback failed', 'Current disconnect callback failed']);
  } finally {
    gamepad.close();
  }
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('gamepad lifecycle handlers refresh the workspace only for their own connection', async function(assert) {
  const { gamepad, listeners, setGamepads } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  let complete, refreshes = 0;
  gamepad.jsl.ready = true;
  gamepad.jsl._scheduleActivityWorkspaceRefresh = () => { refreshes++; };
  gamepad.setOnConnect(() => {});
  gamepad.setOnDisconnect(() => new Promise(resolve => { complete = resolve; }));
  const connect = () => {
    setGamepads([{ id: 'pad-1', connected: true }]);
    listeners.gamepadconnected();
  };
  const disconnect = () => {
    setGamepads([]);
    gamepad._onDisconnect();
    assert.equal(gamepad.active, false);
  };
  try {
    connect();
    assert.equal(refreshes, 1);
    disconnect();
    assert.equal(refreshes, 2);
    complete();
    await new Promise(setImmediate);
    assert.equal(refreshes, 3);
    connect();
    disconnect();
    connect();
    assert.equal(refreshes, 6);
    complete();
    await new Promise(setImmediate);
    assert.equal(refreshes, 6);
  } finally {
    complete?.();
    gamepad.close();
  }
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('a retired gamepad poll cannot read or disconnect a replacement loop', function(assert) {
  const { gamepad, listeners, setGamepads } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  const polls = [];
  const delays = [];
  const received = [];
  let reads = 0, disconnects = 0;
  const pad = { id: 'pad-1', connected: true };
  gamepad.jsl.inter.setInterval = (callback, delay) => {
    polls.push(callback);
    delays.push(delay);
    return 1;
  };
  gamepad.setOnData(value => received.push(value));
  gamepad.setOnDisconnect(() => disconnects++);
  try {
    setGamepads([pad]);
    listeners.gamepadconnected();
    gamepad.read_gamepad_dt = 0x80000000;
    gamepad._onDisconnect();
    assert.equal(polls.length, 2);
    assert.deepEqual(delays, [10, 0x7fffffff]);
    const navigator = gamepad.jsl.inter.env.navigator;
    navigator.getGamepads = () => ++reads === 1 ? [pad] : [];
    polls[0]();
    assert.equal(reads, 0);
    assert.equal(disconnects, 1);
    polls[1]();
    assert.deepEqual(received, [pad]);
    assert.equal(gamepad.active, true);
    const replacement = { id: 'pad-1', connected: true, axes: [1] };
    navigator.getGamepads = () => {
      navigator.getGamepads = () => [replacement];
      gamepad.read_gamepad_dt = Infinity;
      gamepad._onDisconnect();
      return [pad];
    };
    polls[1]();
    assert.deepEqual(received, [pad]);
    assert.equal(polls.length, 3);
    assert.equal(delays[2], 0x7fffffff);
    polls[2]();
    assert.deepEqual(received, [pad, replacement]);
  } finally {
    gamepad.close();
  }
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('a failed gamepad read stops the poll and a new connection resumes delivery', function(assert) {
  const { gamepad, listeners, setGamepads } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  const { inter } = gamepad.jsl;
  const nav = inter.env.navigator;
  const read = nav.getGamepads;
  const polls = [], reports = [], samples = [];
  let failed_reads = 0, disconnected = 0;
  inter.setInterval = callback => polls.push(callback);
  inter.eval = { reportAsyncError: error => reports.push(error.message) };
  gamepad.setOnDisconnect(() => { disconnected++; });
  gamepad.setOnData(sample => samples.push(sample));
  const pad = { id: 'pad-1', connected: true };
  try {
    setGamepads([pad]);
    listeners.gamepadconnected();
    nav.getGamepads = () => {
      failed_reads++;
      throw Error('Gamepad reading is unavailable');
    };
    polls[0]();
    polls[0]();
    assert.equal(failed_reads, 1);
    assert.equal(disconnected, 1);
    assert.equal(gamepad.active, false);
    assert.deepEqual(reports, ['Gamepad reading is unavailable']);

    nav.getGamepads = read;
    listeners.gamepadconnected();
    polls[1]();
    assert.equal(gamepad.active, true);
    assert.deepEqual(samples, [pad]);
  } finally {
    gamepad.close();
  }
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('slow gamepad handlers receive only the latest sample and discard queued data on close', async function(assert) {
  const { gamepad, listeners, setGamepads } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  const readings = [];
  const reports = [];
  let poll, finish, fail, reads = 0, refreshes = 0;
  const first = new Promise(resolve => { finish = resolve; });
  const first_sample = {
    get then() {
      if(++reads > 1) throw Error('then read twice');
      return (resolve, reject) => { void first.then(resolve, reject); };
    }
  };
  const last = new Promise((_resolve, reject) => { fail = reject; });
  last.catch(() => {});
  gamepad.jsl.ready = true;
  gamepad.jsl._scheduleActivityWorkspaceRefresh = () => { refreshes++; };
  gamepad.jsl.inter.setInterval = callback => { poll = callback; return 1; };
  gamepad.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  const setSample = axis => setGamepads([{ id: 'pad-1', connected: true, axes: [axis] }]);
  gamepad.setOnData(({ axes: [axis] }) => {
    readings.push(axis);
    if(axis === 0) return first_sample;
    if(axis === 100) return last;
  });
  try {
    setSample(0);
    listeners.gamepadconnected();
    poll();
    for(let axis = 1; axis <= 100; axis++) {
      setSample(axis);
      poll();
    }
    assert.deepEqual(readings, [0]);
    assert.equal(reads, 1);
    assert.equal(refreshes, 0);
    assert.deepEqual(gamepad.data.axes, [100]);
    finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(readings, [0, 100]);
    assert.equal(refreshes, 1);
    setSample(101);
    poll();
    gamepad.close();
    fail(Error('Retired gamepad handler failed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(readings, [0, 100]);
    assert.deepEqual(reports, []);
    assert.equal(refreshes, 1);
  } finally {
    gamepad.close();
  }
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('gamepad reconnect delivers samples independently of a pending callback from the previous connection', async function(assert) {
  const { gamepad, listeners, setGamepads } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  const readings = [];
  const reports = [];
  let poll, fail, fail_current;
  const pending = new Promise((_resolve, reject) => { fail = reject; });
  const current = new Promise((_resolve, reject) => { fail_current = reject; });
  const deliveries = [];
  const finishData = gamepad._finishData;
  gamepad._finishData = (...args) => {
    const delivery = finishData.apply(gamepad, args);
    deliveries.push(delivery);
    return delivery;
  };
  const readSample = axis => {
    setGamepads([{ id: 'pad-1', connected: true, axes: [axis] }]);
    poll();
  };
  gamepad.jsl.inter.setInterval = callback => { poll = callback; return 1; };
  gamepad.jsl.inter.eval = { reportAsyncError: error => reports.push(error.message) };
  gamepad.setOnData(({ axes: [axis] }) => {
    readings.push(axis);
    if(axis === 1) return pending;
    if(axis === 3) return current;
  });
  try {
    setGamepads([{ id: 'pad-1', connected: true }]);
    listeners.gamepadconnected();
    readSample(1);
    readSample(2);
    setGamepads([]);
    poll();
    const afterTurn = require('node:timers/promises').setImmediate;
    assert.equal(await Promise.race([deliveries[0].then(() => true), afterTurn(false)]), true);
    setGamepads([{ id: 'pad-1', connected: true }]);
    listeners.gamepadconnected();
    readSample(3);
    assert.deepEqual(readings, [1, 3]);
    readSample(4);
    fail(Error('Disconnected gamepad handler failed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(readings, [1, 3]);
    assert.deepEqual(reports, []);
    readSample(5);
    fail_current(Error('Current gamepad handler failed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, ['Current gamepad handler failed']);
    assert.deepEqual(readings, [1, 3, 5]);
  } finally {
    gamepad.close();
  }
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('close removes listener and cleanup callback is registered', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  assert.equal(typeof harness.listeners.gamepadconnected, 'function');
  assert.equal(harness.cleanup_callbacks.length, 1);

  harness.gamepad.close();
  assert.equal(harness.gamepad.active, false);
  assert.equal(harness.removed_listeners.length, 1);
  assert.equal(harness.removed_listeners[0][0], 'gamepadconnected');
  assert.equal(harness.cleanup_callbacks.length, 0);
  harness.setGamepads([{ id: 'pad-1', connected: true }]);
  harness.listeners.gamepadconnected();
  harness.gamepad.close();
  assert.equal(harness.gamepad.active, false);
  assert.equal(harness.removed_listeners.length, 1);
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('a failed first gamepad read releases its listener and allows a retry', function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  const { gamepad, listeners, cleanup_callbacks, removed_listeners, setGamepads } = harness;
  const { jsl } = gamepad;
  gamepad.close();
  const nav = jsl.inter.env.navigator;
  const read = nav.getGamepads;
  const failure = Error('Initial gamepad read failed');
  nav.getGamepads = () => { throw failure; };
  assert.throws(() => new PRDC_JSLAB_DEVICE_GAMEPAD(jsl, 'pad-1'), error => error === failure);
  assert.equal(cleanup_callbacks.length, 0);
  assert.deepEqual(removed_listeners.at(-1), ['gamepadconnected', listeners.gamepadconnected]);
  const retired = listeners.gamepadconnected;
  retired();

  nav.getGamepads = read;
  setGamepads([{ id: 'pad-1', connected: true }]);
  const replacement = new PRDC_JSLAB_DEVICE_GAMEPAD(jsl, 'pad-1');
  try {
    assert.equal(replacement.active, true);
    assert.equal(cleanup_callbacks.length, 1);
  } finally {
    replacement.close();
  }
  assert.equal(cleanup_callbacks.length, 0);
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('gamepad close releases remaining ownership when a host cleanup step throws', function(assert) {
  for(const operation of ['timer', 'listener']) {
    const { gamepad, listeners, setGamepads, cleanup_callbacks, removed_listeners } =
      PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
    let poll, deliveries = 0;
    gamepad.jsl.inter.setInterval = callback => { poll = callback; return 1; };
    setGamepads([{ id: 'pad-1', connected: true }]);
    listeners.gamepadconnected();
    gamepad.setOnData(() => { deliveries++; });
    const failure = Error('Gamepad host cleanup failed');
    if(operation === 'timer') {
      gamepad.jsl.inter.clearIntervalIf = () => { throw failure; };
    } else {
      gamepad._release_gamepad_listener = () => { throw failure; };
    }
    assert.throws(() => gamepad.close(), /Gamepad host cleanup failed/);
    assert.equal(cleanup_callbacks.length, 0);
    if(operation === 'timer') assert.equal(removed_listeners.length, 1);
    poll();
    listeners.gamepadconnected();
    gamepad.close();
    assert.equal(deliveries, 0);
    assert.equal(gamepad.active, false);
  }
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('a disconnected gamepad is ignored by the connection listener', function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  try {
    harness.setGamepads([{ id: 'pad-1', connected: false }]);
    harness.listeners.gamepadconnected();
    assert.equal(harness.gamepad.active, false);
  } finally {
    harness.gamepad.close();
  }
}, { tags: ['unit', 'device', 'gamepad'] });

tests.add('late gamepad events cannot restart polling for an invalidated workspace', function(assert) {
  const { gamepad, listeners, setGamepads } = PRDC_JSLAB_SANDBOX_TESTS_DEVICE_GAMEPAD_TEST_HELPER.createGamepadHarness();
  let connection_events = 0;
  gamepad.setOnConnect(() => connection_events++);
  try {
    setGamepads([{ id: 'pad-1', connected: true }]);
    gamepad.jsl.inter.execution.cancel(null);
    listeners.gamepadconnected();
    assert.equal(connection_events, 0);
    assert.equal(gamepad.active, false);
    assert.equal(gamepad.read_gamepad_loop, undefined);
  } finally {
    gamepad.close();
  }
}, { tags: ['unit', 'device', 'gamepad'] });

exports.MODULE_TESTS = tests;
