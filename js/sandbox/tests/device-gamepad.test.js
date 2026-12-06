/**
 * @file JSLAB device gamepad submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { addGamepadHardwareTest } = require('../../../tester/fixtures/gamepad-hardware');
const tests = new PRDC_JSLAB_TESTS();


addGamepadHardwareTest(tests, 'getGamepad finds and serializes only the connected matching device', async function(assert, hardware) {
  const connected = { id: 'pad-1', connected: true, index: 3, axes: [0.25, -0.5] };
  await hardware.publish([null, { id: 'other-pad', connected: true }, { id: 'pad-1', connected: false }, connected]);
  const gamepad = getGamepad('pad-1');
  try {
    const data = gamepad.data;
    assert.equal(data.id, connected.id);
    assert.equal(data.connected, true);
    assert.equal(data.index, 3);
    assert.deepEqual(data.axes, connected.axes);
    assert.equal((await hardware.stats()).samples['other-pad'], undefined);
    const listed = getGamepads();
    assert.ok(listed.some(device => device.id === 'other-pad'));
    assert.ok((await hardware.stats()).samples['other-pad'] > 0);
    await hardware.publish([]);
    await assert.waitFor(() => !gamepad.active, 'the real poll to detect removal');
    assert.equal(gamepad._getGamepad(), false);
  } finally {
    gamepad.close();
  }
});

addGamepadHardwareTest(tests, 'connection, data and disconnect callbacks run through the live gamepad poll', async function(assert, hardware) {
  const gamepad = getGamepad('pad-1');
  const callbacks = [];
  let latest;
  gamepad.setOnConnect(() => callbacks.push('connected'));
  gamepad.setOnDisconnect(() => callbacks.push('disconnected'));
  gamepad.setOnData(data => { latest = data; });
  try {
    await hardware.publish([{ id: 'pad-1', connected: true, axes: [0, 1] }], 'gamepadconnected');
    await assert.waitFor(() => latest, 'a gamepad sample to arrive through the real timer');
    assert.equal(gamepad.active, true);
    assert.deepEqual(latest.axes, [0, 1]);
    assert.deepEqual(gamepad.data.axes, [0, 1]);
    await hardware.publish([], 'gamepaddisconnected');
    await assert.waitFor(() => callbacks.length === 2, 'the disconnect callback');
    assert.deepEqual(callbacks, ['connected', 'disconnected']);
    assert.equal(gamepad.active, false);
  } finally {
    gamepad.close();
  }
});

addGamepadHardwareTest(tests, 'a rapid gamepad reconnection reports disconnection first and respects close', async function(assert, hardware) {
  const gamepad = getGamepad('pad-1');
  const pad = { id: 'pad-1', connected: true };
  const events = [];
  gamepad.setOnConnect(() => events.push(['connect', gamepad.active]));
  gamepad.setOnDisconnect(() => events.push(['disconnect', gamepad.active]));
  try {
    await hardware.publish([pad], 'gamepadconnected');
    await assert.waitFor(() => gamepad.active, 'the first connection');
    events.length = 0;
    await hardware.publish([null], undefined, [pad]);
    await assert.waitFor(() => events.length === 2, 'the poll to detect a replacement on its immediate recheck');
    assert.deepEqual(events, [['disconnect', false], ['connect', true]]);
    gamepad.setOnDisconnect(() => gamepad.close());
    await hardware.publish([null], undefined, [pad]);
    await assert.waitFor(() => gamepad._closed, 'close from inside the disconnect callback');
    assert.equal(gamepad.active, false);
    assert.equal(gamepad._poll_token, undefined);
    assert.deepEqual(events, [['disconnect', false], ['connect', true]]);
  } finally {
    gamepad.close();
  }
});

addGamepadHardwareTest(tests, 'gamepad lifecycle callbacks report current failures and ignore retired connections', async function(assert, hardware) {
  const gamepad = getGamepad('pad-1');
  const pad = { id: 'pad-1', connected: true };
  const pending = [];
  const deferred = () => {
    let reject;
    const promise = new jsl._Promise((_resolve, fail) => { reject = fail; });
    promise.catch(() => {});
    pending.push(reject);
    return { promise, reject };
  };
  const old_connect = deferred(), old_disconnect = deferred(), current_disconnect = deferred(), closed = deferred();
  let started;
  const connect = async () => {
    await hardware.publish([pad], 'gamepadconnected');
    await assert.waitFor(() => gamepad.active, 'the gamepad to connect');
  };
  const disconnect = async callback => {
    started = false;
    gamepad.setOnDisconnect(() => { started = true; return callback.promise; });
    await hardware.publish([]);
    await assert.waitFor(() => started && !gamepad.active, 'the hardware to disconnect and start its callback');
  };
  try {
    gamepad.setOnConnect(() => old_connect.promise);
    await connect();
    await disconnect(old_disconnect);
    old_connect.reject(Error('Retired connect callback failed'));
    gamepad.setOnConnect(() => { throw Error('Current gamepad connect callback failed'); });
    await connect();
    await disconnect(current_disconnect);
    old_disconnect.reject(Error('Previous disconnect callback failed'));
    current_disconnect.reject(Error('Current gamepad disconnect callback failed'));
    // Let the current revision report its failure before replacing that revision again.
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 35));
    gamepad.setOnConnect(() => {});
    await connect();
    await disconnect(closed);
    gamepad.close();
    closed.reject(Error('Closed disconnect callback failed'));
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 35));
  } finally {
    gamepad.close();
    for(const reject of pending) reject(Error('Gamepad callback fixture retired'));
  }
}, { expected_command_errors: [/Current gamepad connect callback failed/, /Current gamepad disconnect callback failed/] });

addGamepadHardwareTest(tests, 'gamepad lifecycle handlers refresh the workspace only for their own connection', async function(assert, hardware) {
  const gamepad = getGamepad('pad-1');
  const pad = { id: 'pad-1', connected: true };
  const stages = [];
  let current, finish, settled, count = 0;
  hardware.observe(jsl, '_scheduleActivityWorkspaceRefresh', proceed => {
    if(current && stages.at(-1) !== current) stages.push(current);
    return proceed();
  });
  gamepad.setOnConnect(() => { current = 'connected ' + (++count); });
  gamepad.setOnDisconnect(async () => {
    const revision = count;
    current = 'disconnecting ' + revision;
    await new jsl._Promise(resolve => { finish = resolve; });
    current = 'disconnected ' + revision;
    settled = true;
  });
  try {
    await hardware.publish([pad], 'gamepadconnected');
    await assert.waitFor(() => stages.includes('connected 1'), 'the first connection to schedule a workspace refresh');
    await hardware.publish([]);
    await assert.waitFor(() => stages.includes('disconnecting 1'), 'the live disconnect to schedule a refresh');
    finish();
    await assert.waitFor(() => stages.includes('disconnected 1'), 'the completed live callback to schedule another refresh');

    await hardware.publish([pad], 'gamepadconnected');
    await assert.waitFor(() => stages.includes('connected 2'), 'another connection to schedule a refresh');
    await hardware.publish([]);
    await assert.waitFor(() => stages.includes('disconnecting 2'), 'the next disconnect to start');
    gamepad.read_gamepad_dt = 0x7fffffff;
    await hardware.publish([pad], 'gamepadconnected');
    await assert.waitFor(() => stages.includes('connected 3'), 'the replacement connection to schedule a refresh');
    settled = false;
    finish();
    await assert.waitFor(() => settled, 'the retired disconnect callback to finish');
    assert.deepEqual(stages, ['connected 1', 'disconnecting 1', 'disconnected 1',
      'connected 2', 'disconnecting 2', 'connected 3']);
  } finally {
    finish?.();
    gamepad.close();
  }
});

addGamepadHardwareTest(tests, 'a retired native gamepad poll cannot read or disconnect a replacement loop', async function(assert, hardware) {
  const polls = [];
  hardware.observe(jsl, '_setInterval', (proceed, callback, delay) => {
    polls.push({ callback, delay });
    return proceed();
  });
  const initial = { id: 'pad-1', connected: true, axes: [1] };
  const replacement = { id: 'pad-1', connected: true, axes: [2] };
  const gamepad = getGamepad('pad-1', 17);
  let disconnects = 0;
  gamepad.setOnDisconnect(() => { disconnects++; });
  try {
    await hardware.publish([initial], 'gamepadconnected');
    await assert.waitFor(() => gamepad.active && polls.some(poll => poll.delay === 17), 'the first native timer');
    const retired = polls.find(poll => poll.delay === 17);
    gamepad.read_gamepad_dt = 0x80000000;
    await hardware.publish([null], undefined, [replacement]);
    await assert.waitFor(() => disconnects === 1 && gamepad.active && gamepad.data?.axes[0] === 2,
      'the hardware to replace the live poll');
    const current = polls.find(poll => poll.delay === 0x7fffffff);
    assert.ok(current, 'The replacement interval was capped at the Chromium timer limit');
    const reads = (await hardware.stats()).reads;
    retired.callback();
    assert.equal((await hardware.stats()).reads, reads);
    assert.equal(disconnects, 1);
    assert.equal(gamepad.active, true);
    current.callback();
    assert.equal((await hardware.stats()).reads, reads + 1);
    assert.deepEqual(gamepad.data.axes, replacement.axes);
  } finally {
    gamepad.close();
  }
});

addGamepadHardwareTest(tests, 'a failed gamepad read stops the poll and a new connection resumes delivery', async function(assert, hardware) {
  const gamepad = getGamepad('pad-1');
  const pad = { id: 'pad-1', connected: true, axes: [0.5] };
  let disconnects = 0, samples = 0;
  gamepad.setOnDisconnect(() => { disconnects++; });
  gamepad.setOnData(() => { samples++; });
  try {
    await hardware.publish([pad], 'gamepadconnected');
    await assert.waitFor(() => samples > 0, 'the initial gamepad samples');
    await hardware.failNext('Gamepad test read unavailable');
    await assert.waitFor(() => disconnects === 1, 'a hardware failure to stop the live poll');
    assert.equal(gamepad.active, false);
    assert.equal(gamepad._poll_token, undefined);
    const reads = (await hardware.stats()).reads;
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 45));
    assert.equal((await hardware.stats()).reads, reads);
    const previous_samples = samples;
    await hardware.publish([pad], 'gamepadconnected');
    await assert.waitFor(() => samples > previous_samples, 'samples to resume on a new connection');
    assert.deepEqual(gamepad.data.axes, pad.axes);
  } finally {
    gamepad.close();
  }
}, { expected_command_errors: [/Gamepad test read unavailable/] });

addGamepadHardwareTest(tests, 'slow gamepad handlers receive only the latest sample and discard queued data on close', async function(assert, hardware) {
  const gamepad = getGamepad('pad-1');
  const seen = [];
  let reads = 0, finish, fail;
  const first = new jsl._Promise(resolve => { finish = resolve; });
  const thenable = {
    get then() {
      if(++reads > 1) throw Error('Gamepad sample then was read more than once');
      return (resolve, reject) => { void first.then(resolve, reject); };
    }
  };
  const last = new jsl._Promise((_resolve, reject) => { fail = reject; });
  last.catch(() => {});
  gamepad.setOnData(({ axes: [axis] }) => {
    if(seen.at(-1) !== axis) seen.push(axis);
    if(axis === 0) return thenable;
    if(axis === 100) return last;
  });
  const publish = (axis, event) => hardware.publish([{ id: 'pad-1', connected: true, axes: [axis] }], event);
  try {
    await publish(0, 'gamepadconnected');
    await assert.waitFor(() => reads === 1, 'the first real sample to await its thenable');
    for(const axis of [1, 2, 100]) {
      await publish(axis);
      await assert.waitFor(() => gamepad.data?.axes[0] === axis, 'the poll to read ' + axis);
    }
    assert.deepEqual(seen, [0]);
    finish();
    await assert.waitFor(() => seen.includes(100), 'only the newest queued sample to be delivered');
    assert.deepEqual(seen, [0, 100]);
    await publish(101);
    await assert.waitFor(() => gamepad.data?.axes[0] === 101, 'the last queued sample to be read');
    gamepad.close();
    fail(Error('Retired gamepad handler failed'));
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 35));
    assert.deepEqual(seen, [0, 100]);
    assert.equal(reads, 1);
  } finally {
    gamepad.close();
    finish();
    fail(Error('Gamepad fixture retired'));
  }
});

addGamepadHardwareTest(tests, 'gamepad reconnect delivers samples independently of a pending callback from the previous connection', async function(assert, hardware) {
  const gamepad = getGamepad('pad-1');
  const seen = [];
  let fail, fail_current;
  const old = new jsl._Promise((_resolve, reject) => { fail = reject; });
  const current = new jsl._Promise((_resolve, reject) => { fail_current = reject; });
  old.catch(() => {});
  current.catch(() => {});
  gamepad.setOnData(({ axes: [axis] }) => {
    if(seen.at(-1) !== axis) seen.push(axis);
    if(axis === 1) return old;
    if(axis === 3) return current;
  });
  const publish = (axis, event) => hardware.publish([{ id: 'pad-1', connected: true, axes: [axis] }], event);
  try {
    await publish(1, 'gamepadconnected');
    await assert.waitFor(() => seen.includes(1), 'the first connection to start a pending delivery');
    await publish(2);
    await assert.waitFor(() => gamepad.data?.axes[0] === 2, 'sample two to wait behind the pending callback');
    await hardware.publish([]);
    await assert.waitFor(() => !gamepad.active && !gamepad._delivering_data, 'disconnect to release the stalled callback');
    await publish(3, 'gamepadconnected');
    await assert.waitFor(() => seen.includes(3), 'the new connection to start delivering independently');
    await publish(4);
    await assert.waitFor(() => gamepad.data?.axes[0] === 4, 'sample four to queue behind the new callback');
    fail(Error('Disconnected gamepad handler failed'));
    await publish(5);
    await assert.waitFor(() => gamepad.data?.axes[0] === 5, 'sample five to replace sample four');
    assert.deepEqual(seen, [1, 3]);
    fail_current(Error('Current gamepad handler failed'));
    await assert.waitFor(() => seen.includes(5), 'the last sample to be delivered after the current failure');
    assert.deepEqual(seen, [1, 3, 5]);
  } finally {
    gamepad.close();
    fail(Error('Gamepad fixture retired'));
    fail_current(Error('Gamepad fixture retired'));
  }
}, { expected_command_errors: [/Current gamepad handler failed/] });

addGamepadHardwareTest(tests, 'close removes the Chromium gamepad listener and its workspace cleanup', async function(assert, hardware) {
  const gamepad = getGamepad('pad-1');
  try {
    assert.ok(jsl.cleanup_registry.some(entry => entry.obj === gamepad));
    await hardware.publish([{ id: 'pad-1', connected: true }], 'gamepadconnected');
    await assert.waitFor(() => gamepad.active, 'the live listener to start polling');
    gamepad.close();
    gamepad.close();
    assert.equal(gamepad.active, false);
    assert.equal(jsl.cleanup_registry.some(entry => entry.obj === gamepad), false);
    const reads = (await hardware.stats()).reads;
    await hardware.publish([{ id: 'pad-1', connected: true }], 'gamepadconnected');
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 45));
    assert.equal((await hardware.stats()).reads, reads);
  } finally {
    gamepad.close();
  }
});

addGamepadHardwareTest(tests, 'a failed first hardware read releases the live gamepad listener and allows a retry', async function(assert, hardware) {
  const before = jsl.cleanup_registry.length;
  await hardware.failNext('Gamepad test initial hardware read failed');
  assert.throws(() => getGamepad('pad-1'), /Gamepad test initial hardware read failed/);
  assert.equal(jsl.cleanup_registry.length, before);
  const reads = (await hardware.stats()).reads;
  await hardware.publish([{ id: 'pad-1', connected: true }], 'gamepadconnected');
  await new jsl._Promise(resolve => jsl._setTimeout(resolve, 45));
  assert.equal((await hardware.stats()).reads, reads);
  const gamepad = getGamepad('pad-1');
  try {
    assert.equal(gamepad.active, true);
    assert.ok(jsl.cleanup_registry.some(entry => entry.obj === gamepad));
  } finally {
    gamepad.close();
  }
});

addGamepadHardwareTest(tests, 'gamepad close releases the remaining resources after real host cleanup throws', async function(assert, hardware) {
  const pad = { id: 'pad-1', connected: true };
  for(const boundary of ['timer', 'listener']) {
    const gamepad = getGamepad('pad-1');
    let interval;
    try {
      await hardware.publish([pad], 'gamepadconnected');
      await assert.waitFor(() => gamepad.active, 'the controller to start the real poll');
      interval = gamepad.read_gamepad_loop;
      hardware.failCleanup(gamepad, boundary);
      assert.throws(() => gamepad.close(), new RegExp('Gamepad test ' + boundary + ' cleanup failed'));
      assert.equal(gamepad.active, false);
      assert.equal(gamepad._poll_token, undefined);
      assert.equal(jsl.cleanup_registry.some(entry => entry.obj === gamepad), false);
      const reads = (await hardware.stats()).reads;
      await hardware.publish([pad], 'gamepadconnected');
      await new jsl._Promise(resolve => jsl._setTimeout(resolve, 45));
      assert.equal((await hardware.stats()).reads, reads);
      gamepad.close();
    } finally {
      gamepad.close();
      if(interval) clearInterval(interval);
      await hardware.publish([]);
    }
  }
});

addGamepadHardwareTest(tests, 'a disconnected gamepad is ignored by the live connection listener', async function(assert, hardware) {
  const gamepad = getGamepad('pad-1');
  let connects = 0;
  gamepad.setOnConnect(() => { connects++; });
  try {
    const reads = (await hardware.stats()).reads;
    await hardware.publish([{ id: 'pad-1', connected: false }], 'gamepadconnected');
    await assert.waitFor(async () => (await hardware.stats()).reads > reads, 'the connected event to check the hardware');
    assert.equal(gamepad.active, false);
    assert.equal(connects, 0);
    assert.equal(gamepad._poll_token, undefined);
  } finally {
    gamepad.close();
  }
});

addGamepadHardwareTest(tests, 'late gamepad events cannot restart polling for a cleared workspace', async function(assert, hardware) {
  const gamepad = getGamepad('pad-1');
  const pad = { id: 'pad-1', connected: true };
  let connects = 0;
  gamepad.setOnConnect(() => { connects++; });
  try {
    await hardware.publish([pad], 'gamepadconnected');
    await assert.waitFor(() => connects === 1, 'the gamepad to connect before clearing');
    void clear;
    const reads = (await hardware.stats()).reads;
    await hardware.publish([pad], 'gamepadconnected');
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 45));
    assert.equal((await hardware.stats()).reads, reads);
    assert.equal(connects, 1);
    assert.equal(gamepad.active, false);
    assert.equal(gamepad._poll_token, undefined);
  } finally {
    gamepad.close();
  }
});

exports.MODULE_TESTS = tests;
