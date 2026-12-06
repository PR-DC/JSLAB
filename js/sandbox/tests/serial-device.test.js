/**
 * @file JSLAB serial device submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();

/**
 * Runs serial commands with external hardware isolated by the shared GUI tester.
 * @param {string} name Scenario name.
 * @param {Function} fun Scenario body submitted to the Command Window.
 * @param {Object} [options] Host requirements and expected diagnostics.
 * @returns {void}
 */
function addSerialHardwareScenario(name, fun, options = {}) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun, timeout_ms: 20000, workspace_fixture: fixtures['serial-hardware']
  }, assert), { tags: ['gui', 'serial'], gui_overrides: ['serial-hardware'], timeout_ms: 25000, ...options });
}

tests.add('listSerialPorts returns the devices reported by the active host driver', async function(assert) {
  const expected = await jsl.inter.env.SerialPort.list();
  const ports = await listSerialPorts();
  const fields = devices => devices.map(({ path, vendorId, productId }) => ({ path, vendorId, productId }));
  assert.ok(Array.isArray(ports));
  assert.deepEqual(fields(ports), fields(expected));
}, { tags: ['command-window', 'serial'] });

addSerialHardwareScenario('USB device checks match vendor/product pairs', async function(assert) {
  const devices = await listSerialPorts();
  assert.equal(devices.length, 2);
  assert.ok(devices.every(device => typeof device.path === 'string' && device.path.length > 0));
  assert.ok(devices[0].path !== devices[1].path);
  assert.equal(await checkDeviceUSB('0483', '5740'), true);
  assert.equal(await checkDeviceUSB('0483', '0000'), false);
  assert.equal(await checkDeviceSTM(), true);
  assert.equal(await checkDeviceCH340(), true);
});

addSerialHardwareScenario('Web Serial keeps device identity after an identical USB device disappears', async function(assert, hardware) {
  hardware.setBrowserDevices([0, 1], true);
  const [removed, retained] = await listSerialPorts();
  assert.equal(removed.vendorId, retained.vendorId);
  assert.equal(removed.productId, retained.productId);
  assert.notEqual(removed.path, retained.path);

  hardware.setBrowserDevices([1], true);
  assert.deepEqual((await listSerialPorts()).map(port => port.path), [retained.path]);

  const errors = [];
  const stale = connectSerialPorts(removed.path);
  const retired = connectSerialPorts(removed.path);
  stale.on('error', error => errors.push(error.message));
  retired.on('error', error => errors.push(error.message));
  try {
    await jsl._Promise.all([stale.opening, retired.close()]);
    assert.deepEqual(errors, ['Serial port "' + removed.path + '" is not available.']);
    assert.deepEqual(hardware.opened, []);

    const live = connectSerialPorts(retained.path);
    live.on('error', error => errors.push(error.message));
    await live.opening;
    assert.equal(live.isOpen, true);
    assert.equal(await live.write('retained'), true);
    assert.deepEqual(hardware.writers, ['1A86']);
  } finally {
    await jsl._Promise.all([stale.close(), retired.close(), jsl.doCleanup()]);
  }
}, { gui_requires: ['browser-runtime'] });

addSerialHardwareScenario('connectSerialPorts opens port with merged options and cleanup closes it', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  for(let attempt = 1; attempt <= 2; attempt++) {
    const port = connectSerialPorts(device.path, 115200, { ...hardware.connect_options, parity: 'odd', flowControl: true });
    const callbacks = [];
    let error;
    port.on('error', failure => { error = failure; });
    port.on('open', function() { callbacks.push(['open', this === port]); });
    port.on('data', function(bytes) { callbacks.push(['data', this === port, ...bytes]); });
    port.on('close', function() { callbacks.push(['close', this === port]); });
    try {
      await assert.waitFor(() => port.isOpen || error, 'physical serial port to open');
      if(error) throw error;
      const { baudRate, dataBits, parity, stopBits, flowControl } = hardware.opened.at(-1);
      assert.deepEqual({ baudRate, dataBits, parity, stopBits, flowControl }, {
        baudRate: 115200, dataBits: 8, parity: 'odd', stopBits: 1, flowControl: hardware.native ? true : 'hardware'
      });
      if(hardware.native) {
        await assert.waitFor(() => hardware.signals.length === attempt, 'automatic serial control flags');
        assert.equal(hardware.signals.at(-1).dtr, true);
        assert.equal(hardware.signals.at(-1).rts, false);
      }
      assert.ok(jsl.cleanup_registry.some(entry => entry.obj === port));
      port.write(Uint8Array.of(1, 128, 255));
      await assert.waitFor(() => hardware.writes.length === attempt || error, 'serial write to reach hardware');
      if(error) throw error;
      assert.deepEqual(hardware.writes.at(-1), [1, 128, 255]);
      await assert.waitFor(() => hardware.receive(device, Uint8Array.of(42)), 'the real port can receive data');
      await assert.waitFor(() => callbacks.some(([event]) => event === 'data'), 'the serial port calls the receive listener');

      hardware.pauseClose();
      const requestClose = jsl.inter.serial_device._close_requests.get(port);
      let finished = false;
      const closing = requestClose();
      const cleanup = jsl.doCleanup().then(() => { finished = true; });
      try {
        await assert.waitFor(() => hardware.closing.length >= attempt, 'the host asks the serial driver to close');
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
        assert.equal(finished, false);
        assert.equal(hardware.closing.length, attempt);
        assert.equal(hardware.closed.length, attempt - 1);
      } finally {
        hardware.resumeClose();
        await jsl._Promise.all([closing, cleanup]);
      }
      assert.equal(finished, true);
      assert.equal(hardware.closing.length, attempt);
    } finally {
      await jsl.doCleanup();
    }
    assert.equal(port.isOpen, false);
    assert.equal(hardware.closed.length, attempt);
    assert.equal(jsl.cleanup_registry.some(entry => entry.obj === port), false);
    await assert.waitFor(() => callbacks.some(([event]) => event === 'close'), 'the serial port calls the close listener');
    assert.deepEqual(callbacks, [['open', true], ['data', true, 42], ['close', true]]);
  }
});

addSerialHardwareScenario('serial writes reach the device in order while an earlier write is pending', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  const port = connectSerialPorts(device.path, 9600, hardware.connect_options);
  let error;
  port.on('error', failure => { error = failure; });
  try {
    await assert.waitFor(() => port.isOpen || error, 'the serial port opens');
    if(error) throw error;
    hardware.holdNextWrite();
    const chunks = Array.from({ length: 100 }, (_, index) => [index, 255 - index]);
    const writes = chunks.map(bytes => port.write(Uint8Array.from(bytes)));
    const done = jsl._Promise.all(writes).catch(failure => { error = failure; });
    await assert.waitFor(() => hardware.writes.length || error, 'the first write reaches the device');
    if(error) throw error;
    hardware.releaseWrite();
    await assert.waitFor(() => hardware.writes.reduce((size, bytes) => size + bytes.length, 0) >= chunks.length * 2 || error,
      'all writes reach the device');
    const results = await done;
    if(error) throw error;
    assert.deepEqual(hardware.writes.flat(), chunks.flat());
    if(!hardware.native) {
      assert.deepEqual(hardware.writes, chunks);
      assert.ok(results.every(Boolean));
      assert.equal(port.port.writable.locked, false);
    }
  } finally {
    hardware.releaseWrite();
    await jsl.doCleanup();
  }
}, { tags: ['gui', 'serial', 'serial-write-migration'] });

addSerialHardwareScenario('Web Serial cleanup aborts a pending write after graceful close starts', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  for(const abort of [false, true]) {
    const port = connectSerialPorts(device.path, 9600, hardware.connect_options);
    const writes = hardware.writes.length;
    const closes = hardware.closed.length;
    let error;
    port.on('error', failure => { error = failure; });
    try {
      await assert.waitFor(() => port.isOpen || error, 'the browser serial port opens');
      if(error) throw error;
      const stream = port.port.writable;
      hardware.holdNextWrite();
      const sending = port.write('stalled');
      await assert.waitFor(() => hardware.writes.length > writes || error, 'the write reaches the browser stream');
      if(error) throw error;
      assert.equal(stream.locked, true);
      const queued = port.write('queued');
      const graceful = port.close();
      assert.equal(await queued, false);
      assert.equal(await port.write('retired'), false);
      const cleanup = abort ? jsl.doCleanup() : undefined;
      if(!abort) hardware.releaseWrite();
      assert.deepEqual(await jsl._Promise.all([sending, graceful, port.close()]), [!abort, true, true]);
      await cleanup;
      assert.equal(stream.locked, false);
      assert.equal(hardware.writes.length, writes + 1);
      assert.equal(hardware.closed.length, closes + 1);
      assert.equal(hardware.closed.at(-1), device.vendorId);
      assert.deepEqual(hardware.write_aborts, abort ? [device.vendorId] : []);
      assert.deepEqual(hardware.closed_with_writer, []);
    } finally {
      hardware.releaseWrite();
      await jsl.doCleanup();
    }
  }
}, { tags: ['gui', 'serial', 'serial-write-migration'], gui_requires: ['browser-runtime'] });

addSerialHardwareScenario('Unplugging a Web Serial device cancels its reader and queued writes', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  const port = connectSerialPorts(device.path);
  const errors = [];
  let finishReceive, closed = false;
  port.on('error', error => errors.push(error.message));
  port.on('close', () => { closed = true; });
  port.on('data', () => new jsl._Promise(resolve => { finishReceive = resolve; }));
  try {
    await port.opening;
    assert.equal(port.isOpen, true);
    const { readable, writable } = port.port;
    hardware.holdNextWrite();
    const active = port.write('active');
    assert.equal(hardware.receive(device, [42]), true);
    await assert.waitFor(() => finishReceive && hardware.writes.length, 'the read callback and hardware write are pending');
    assert.ok(readable.locked && writable.locked);

    const queued = port.write('queued');
    hardware.disconnectBrowserDevice(0);
    await assert.waitFor(() => closed, 'disconnect closes the port before the receive callback completes');
    assert.deepEqual(await jsl._Promise.all([active, queued]), [false, false]);
    assert.equal(port.isOpen, false);
    assert.equal(readable.locked, false);
    assert.equal(writable.locked, false);
    assert.equal(hardware.receive(device, [43]), false);
    assert.deepEqual(hardware.write_aborts, [device.vendorId]);
    assert.deepEqual(hardware.closed, [device.vendorId]);
    assert.deepEqual(errors, []);
  } finally {
    finishReceive?.();
    hardware.releaseWrite();
    await port.close({ abortWrite: true });
    await jsl.doCleanup();
  }
}, { gui_requires: ['browser-runtime'] });

addSerialHardwareScenario('Web Serial recovers from a read error on the replacement hardware stream', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  const port = connectSerialPorts(device.path);
  const received = [], errors = [];
  port.on('data', bytes => received.push(...bytes));
  port.on('error', error => errors.push(error.name));
  try {
    await port.opening;
    assert.equal(port.isOpen, true);
    const initial = port.port.readable;
    assert.equal(hardware.receive(device, [1]), true);
    await assert.waitFor(() => received.length, 'the original serial stream delivers its first byte');
    assert.equal(initial.locked, true);

    const end = hardware.replaceBrowserReader(0, new DOMException('Serial frame was invalid', 'FramingError'));
    const replacement = port.port.readable;
    assert.equal(hardware.receive(device, [2]), true);
    end();
    await assert.waitFor(() => received.length === 2 && !replacement.locked, 'the replacement stream is consumed and released');
    assert.deepEqual(received, [1, 2]);
    assert.deepEqual(errors, ['FramingError']);
    assert.equal(initial.locked, false);
  } finally {
    await port.close();
    await jsl.doCleanup();
  }
}, { gui_requires: ['browser-runtime'] });

addSerialHardwareScenario('Web Serial waits for each data callback and retires pending callbacks on close', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  const port = connectSerialPorts(device.path);
  const errors = [];
  let then_reads = 0, reject_first, reject_second;
  const nextTurn = () => new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
  port.on('error', error => errors.push(error.message));
  port.on('data', bytes => {
    if(bytes[0] === 1) {
      return {
        get then() {
          then_reads++;
          return (_resolve, reject) => { reject_first = reject; };
        }
      };
    }
    return new jsl._Promise((_resolve, reject) => { reject_second = reject; });
  });
  try {
    await port.opening;
    assert.equal(port.isOpen, true);
    const { readable } = port.port;
    const promise_id = jsl.last_promise_id;
    assert.equal(hardware.receive(device, [1]), true);
    assert.equal(hardware.receive(device, [2]), true);
    const sending = port.write('while receiving');
    await assert.waitFor(() => reject_first, 'the first data callback exposes its thenable');
    assert.equal(await sending, true);
    assert.deepEqual(hardware.writes, [Array.from(new TextEncoder().encode('while receiving'))]);
    assert.equal(jsl.last_promise_id, promise_id);
    await nextTurn();
    assert.equal(then_reads, 1);
    assert.equal(reject_second, undefined);

    reject_first(Error('live data handler'));
    await assert.waitFor(() => reject_second, 'the next data callback starts after the rejection');
    assert.equal(await port.close(), true);
    assert.equal(readable.locked, false);
    reject_second(Error('retired data handler'));
    await nextTurn();
    assert.deepEqual(errors, ['live data handler']);
  } finally {
    reject_first?.(Error('live data handler'));
    reject_second?.(Error('retired data handler'));
    await port.close();
    await jsl.doCleanup();
  }
}, { gui_requires: ['browser-runtime'] });

addSerialHardwareScenario('Web Serial reports live open and close callback errors', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  hardware.pauseOpen();
  const port = connectSerialPorts(device.path);
  const errors = [];
  let opened = 0, then_reads = 0, reject_retired;
  const retired = new jsl._Promise((_resolve, reject) => { reject_retired = reject; });
  port.on('error', error => errors.push(error.message));
  port.on('open', () => ({
    get then() {
      then_reads++;
      return (_resolve, reject) => reject(Error('Live serial open callback failed'));
    }
  }));
  port.on('open', () => retired);
  port.on('open', () => { opened++; });
  port.on('close', async () => { throw Error('Close callback failed'); });
  try {
    hardware.resumeOpen();
    await port.opening;
    await assert.waitFor(() => errors.length, 'the first serial open callback error is reported');
    assert.equal(then_reads, 1);
    assert.equal(opened, 1);
    assert.deepEqual(errors, ['Live serial open callback failed']);

    assert.equal(await port.close(), true);
    reject_retired(Error('Closed serial open callback failed'));
    await assert.waitFor(() => errors.length >= 2, 'the serial close callback error is reported');
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
    assert.deepEqual(errors, ['Live serial open callback failed', 'Close callback failed']);
  } finally {
    hardware.resumeOpen();
    await port.close();
    await jsl.doCleanup();
  }
}, { gui_requires: ['browser-runtime'] });

addSerialHardwareScenario('Web Serial snapshots queued binary views before a device finishes opening', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  hardware.pauseOpen();
  const port = connectSerialPorts(device.path, 9600, hardware.connect_options);
  let error;
  port.on('error', failure => { error = failure; });
  try {
    const reused = Uint8Array.of(9, 1, 2, 8);
    const array = [3, 4];
    const writes = [port.write(reused.subarray(1, 3)), port.write(new DataView(reused.buffer, 1, 2)), port.write(array)];
    reused.set([5, 6], 1);
    array[0] = 7;
    writes.push(port.write(reused.buffer));
    reused.fill(0);
    const done = jsl._Promise.all(writes).catch(failure => { error = failure; });
    await assert.waitFor(() => hardware.opened.length || error, 'the browser driver starts opening the port');
    if(error) throw error;
    assert.equal(hardware.writes.length, 0);
    hardware.resumeOpen();
    const results = await done;
    if(error) throw error;
    assert.deepEqual(results, [true, true, true, true]);
    assert.deepEqual(hardware.writes, [[1, 2], [1, 2], [3, 4], [9, 5, 6, 8]]);

    const closing = [0];
    Object.defineProperty(closing, 0, { get() { void port.close(); return 0; } });
    assert.equal(await port.write(closing), false);
    assert.equal(hardware.writes.length, 4);
  } finally {
    hardware.resumeOpen();
    await jsl.doCleanup();
  }
}, { tags: ['gui', 'serial', 'serial-write-migration'], gui_requires: ['web-serial-binary-views'] });

addSerialHardwareScenario('serial cleanup closes a port still opening through the SerialPort driver', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  hardware.pauseOpen();
  const port = connectSerialPorts(device.path, 9600, hardware.connect_options);
  let error;
  let openEvents = 0;
  port.on('error', failure => { error = failure; });
  port.on('open', () => { openEvents++; });
  try {
    await assert.waitFor(() => hardware.opened.length === 1 || error, 'serial open to reach hardware');
    if(error) throw error;
    assert.equal(port.isOpen, false);
    assert.ok(jsl.cleanup_registry.some(entry => entry.obj === port));
    let completedWrites;
    if(!hardware.native) {
      const limit = port.constructor._max_pending_writes;
      assert.ok(Number.isInteger(limit) && limit > 0);
      const queued = Array.from({ length: limit }, () => port.write('queued'));
      void jsl._Promise.all(queued).then(values => { completedWrites = values; });
      await assert.rejects(port.write('overflow'), /Serial write queue is full/);
    }
    const retiring = jsl.doCleanup();
    if(!hardware.native) {
      const values = await assert.waitFor(() => Array.isArray(completedWrites) && completedWrites,
        'cleanup settles queued writes before the browser serial port opens');
      assert.ok(values.every(value => value === false));
      assert.deepEqual(hardware.writes, []);
    }
    hardware.resumeOpen();
    await retiring;
    await assert.waitFor(() => hardware.closed.length === 1 || error, 'late serial open to release hardware');
    if(error) throw error;
    assert.equal(port.isOpen, false);
    // Native SerialPort can emit one open event before it closes the completed request.
    assert.ok(openEvents <= (hardware.native ? 1 : 0));
    assert.equal(jsl.cleanup_registry.some(entry => entry.obj === port), false);
    assert.deepEqual(hardware.signals, []);
  } finally {
    hardware.resumeOpen();
    if(port.isOpen) await jsl.inter.env._closeSerialPort(port);
  }
});

addSerialHardwareScenario('unsupported automatic serial control flags leave the open port usable', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  const message = 'Serial driver does not support this control flag';
  hardware.failNextControl(message);
  const port = connectSerialPorts(device.path, 9600, hardware.connect_options);
  const errors = [];
  port.on('error', error => errors.push(error));
  try {
    await assert.waitFor(() => hardware.signals.length === 1 || errors.length, 'automatic flags to reach the hardware');
    assert.equal(hardware.signals[0]?.dtr, true);
    assert.equal(port.isOpen, true);
    port.write(Uint8Array.of(97));
    await assert.waitFor(() => hardware.writes.length === 1, 'the port to remain writable');
    assert.deepEqual(hardware.writes[0], [97]);
    hardware.failNextControl(message);
    const error = await new jsl._Promise(resolve => port.set({ dtr: false }, resolve));
    assert.equal(error.message, message);
    assert.deepEqual(hardware.signals.map(flags => flags.dtr), [true, false]);
    assert.deepEqual(errors, []);
  } finally {
    await jsl.doCleanup();
  }
  assert.equal(port.isOpen, false);
  assert.equal(hardware.closed.length, 1);
}, { gui_requires: ['serial-hardware-signals'] });

addSerialHardwareScenario('Serial startup observes a failed opening thenable once and releases cleanup ownership', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  const observed = hardware.watchNextOpening();
  hardware.pauseOpen();
  hardware.failNextOpen('Observed serial hardware open failed');
  const port = connectSerialPorts(device.path);
  let error;
  port.on('error', failure => { error = failure; });
  try {
    await assert.waitFor(() => hardware.opened.length === 1, 'Web Serial to enter the physical open');
    assert.equal(observed(), 1);
    assert.ok(jsl.cleanup_registry.some(entry => entry.obj === port));
    hardware.resumeOpen();
    await assert.waitFor(() => error && !jsl.cleanup_registry.some(entry => entry.obj === port),
      'the failed open to settle and release cleanup ownership');
    assert.equal(error.message, 'Observed serial hardware open failed');
    assert.equal(observed(), 1);
  } finally {
    hardware.resumeOpen();
    if(port.isOpen) await jsl.inter.env._closeSerialPort(port);
  }
}, { gui_requires: ['serial-opening-thenable'] });

addSerialHardwareScenario('Failed serial opens release cleanup ownership and allow retry on the same port', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  for(let attempt = 0; attempt < 3; attempt++) {
    hardware.failNextOpen('Serial hardware rejected the open');
    const port = connectSerialPorts(device.path, 9600, hardware.connect_options);
    let received;
    port.on('error', error => { received = error; });
    await assert.waitFor(() => received, 'the serial adapter to report the rejected open');
    assert.equal(received.message, 'Serial hardware rejected the open');
    assert.equal(port.isOpen, false);
    await assert.waitFor(() => !jsl.cleanup_registry.some(entry => entry.obj === port), 'failed open to release cleanup ownership');
  }
  const retry = connectSerialPorts(device.path, 9600, hardware.connect_options);
  let error;
  retry.on('error', failure => { error = failure; });
  try {
    await assert.waitFor(() => retry.isOpen || error, 'the same serial device to reopen');
    if(error) throw error;
    assert.ok(jsl.cleanup_registry.some(entry => entry.obj === retry));
  } finally {
    await jsl.doCleanup();
  }
  assert.equal(retry.isOpen, false);
  assert.equal(hardware.closed.length, 1);
  assert.equal(jsl.cleanup_registry.some(entry => entry.obj === retry), false);
});

addSerialHardwareScenario('clearing the workspace during serial terminal startup closes its unfinished window', async function(assert, hardware) {
  const { windows, execution } = jsl.inter;
  const [device] = await listSerialPorts();
  const before = new Set(Object.keys(windows.open_windows));
  const opening = openSerialTerminal(device.path).then(() => 'opened', error => error.name);
  const id = Object.keys(windows.open_windows).find(id => !before.has(id));
  try {
    assert.ok(id, 'The serial terminal window started opening');
    const terminal = windows.open_windows[id];
    assert.equal(terminal.dom, undefined);
    execution.clearWorkspaceResources();
    assert.equal(await opening, 'JslabInterrupted');
    assert.equal(terminal._closedSignal().aborted, true);
    assert.equal(windows.getWindow(Number(id)), false);
    assert.deepEqual(hardware.opened, []);
  } finally {
    if(id && Object.hasOwn(windows.open_windows, id)) await windows.closeWindow(Number(id));
  }
});

addSerialHardwareScenario('Visible serial terminals route bytes to their own device and release only the closed port', async function(assert, hardware) {
  const [device_a, device_b] = await listSerialPorts();
  const { windows } = jsl.inter;
  const encode = new TextEncoder();
  const prefix = 'encoded-B:';
  let first_id, second_id;
  try {
    const first = await openSerialTerminal(device_a.path, 9600);
    first_id = first.getWindow().wid;
    const second = await openSerialTerminal(device_b.path, 115200, {
      encodeData: value => encode.encode(prefix + value),
      decodeData: bytes => ['decoded-B:' + new TextDecoder().decode(bytes)]
    });
    second_id = second.getWindow().wid;
    const first_port = jsl.cleanup_registry.find(entry => entry.obj?.path === device_a.path)?.obj;
    assert.ok(first_port, 'The first terminal owns an open serial port');
    const listener_calls = [];
    let caller_bytes = 0;
    const caller = chunk => { listener_calls.push('caller'); caller_bytes += chunk.length; };
    first_port.on('data', caller);
    assert.equal(first.document.getElementById('terminal-title').textContent, device_a.path + ' (9600)');
    assert.equal(second.document.getElementById('terminal-title').textContent, device_b.path + ' (115200)');
    const text = 'Serial A \u00e9 \u{1f642}';
    const bytes = encode.encode(text);
    await assert.waitFor(() => hardware.receive(device_a, bytes.subarray(0, 10)), 'the first port to begin receiving bytes');
    assert.equal(hardware.receive(device_a, bytes.subarray(10)), true);
    await assert.waitFor(() => hardware.receive(device_b, encode.encode('Serial B')), 'the second port to begin receiving bytes');
    const messages = context => context.document.getElementById('messages-container').textContent;
    await assert.waitFor(() => messages(first).includes(text) && messages(second).includes('decoded-B:Serial B'),
      'the two visible terminals to render their independent decoded messages');
    assert.equal(messages(first).includes('Serial B'), false);
    assert.equal(messages(second).includes('Serial A'), false);
    assert.equal(caller_bytes, bytes.length);

    listener_calls.length = 0;
    const once = () => {
      listener_calls.push('once');
      first_port.removeListener('data', once);
    };
    first_port.removeListener('data', caller);
    first_port.on('data', once).on('data', caller).on('data', caller);
    assert.equal(first_port.removeListener('data', caller), first_port);
    first_port.removeListener('unused', caller);
    first_port.on('constructor', caller).removeListener('constructor', caller);
    assert.equal(hardware.receive(device_a, Uint8Array.of(65)), true);
    await assert.waitFor(() => listener_calls.length >= 2, 'the first byte reaches both listeners');
    assert.equal(hardware.receive(device_a, Uint8Array.of(66)), true);
    await assert.waitFor(() => listener_calls.length >= 3, 'the second byte reaches the retained listener');
    assert.deepEqual(listener_calls, ['once', 'caller', 'caller']);

    second.document.getElementById('message-input').value = 'hello';
    second.document.getElementById('send-button').click();
    await assert.waitFor(() => hardware.writes.length === 1, 'the visible Send button to write through the serial adapter');
    assert.deepEqual(hardware.writes[0], Array.from(encode.encode(prefix + 'hello')));
    assert.equal(hardware.writers[0], hardware.native ? device_b.path : device_b.vendorId);

    await windows.closeWindow(first_id);
    await assert.waitFor(() => hardware.closed.length === 1, 'closing the first window to release its device');
    const listeners = hardware.native ? first_port.listeners('data') : first_port.handlers.data;
    assert.equal(listeners.length, 1);
    assert.equal(listeners[0], caller);
    assert.equal(hardware.receive(device_a, encode.encode('retired')), false);
    assert.equal(hardware.receive(device_b, encode.encode('still open')), true);
    await assert.waitFor(() => messages(second).includes('decoded-B:still open'), 'the second terminal to remain live');
  } finally {
    if(second_id && windows.getWindow(second_id)) await windows.closeWindow(second_id);
    if(first_id && windows.getWindow(first_id)) await windows.closeWindow(first_id);
  }
  await assert.waitFor(() => hardware.closed.length === 2, 'closing the second window to release its device');
}, { tags: ['gui', 'serial', 'serial-listener-migration'] });

addSerialHardwareScenario('Serial terminal reports live codec and write errors and continues receiving frames', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  const { windows } = jsl.inter;
  const encoder = new TextEncoder();
  const decoded = [];
  let id;
  try {
    const terminal = await openSerialTerminal(device.path, 9600, {
      encodeData(text) {
        if(text === 'invalid') throw Error('Serial GUI encode failed');
        return encoder.encode(text);
      },
      decodeData(bytes) {
        const text = new TextDecoder().decode(bytes);
        decoded.push(text);
        if(text === 'malformed') throw Error('Serial GUI decode failed');
        if(text === 'partial') return [];
        return ['first:' + text, 'second:' + text];
      }
    });
    id = terminal.getWindow().wid;
    const input = terminal.document.getElementById('message-input');
    const send = terminal.document.getElementById('send-button');
    const messages = terminal.document.getElementById('messages-container');
    await assert.waitFor(() => hardware.receive(device, encoder.encode('malformed')), 'the terminal to start reading');
    await assert.waitFor(() => decoded.includes('malformed'), 'the malformed frame to reach the decoder');
    await assert.waitFor(() => jsl.inter.env._reported_error?.message.includes('Serial GUI decode failed'),
      'the live decode diagnostic');
    assert.equal(hardware.receive(device, encoder.encode('partial')), true);
    await assert.waitFor(() => decoded.includes('partial'), 'the partial frame to reach the decoder');
    assert.equal(hardware.receive(device, encoder.encode('complete')), true);
    await assert.waitFor(() => messages.textContent.includes('first:complete') &&
      messages.textContent.includes('second:complete'), 'both valid frames to render after the malformed one');
    assert.equal(messages.textContent.includes('partial'), false);

    input.value = 'invalid';
    send.click();
    await assert.waitFor(() => jsl.inter.env._reported_error?.message.includes('Serial GUI encode failed'),
      'the live encode diagnostic');
    assert.equal(input.value, 'invalid');
    assert.equal(hardware.writes.length, 0);

    hardware.holdNextWrite();
    input.value = 'will fail';
    send.click();
    await assert.waitFor(() => hardware.writes.length === 1, 'the live write to reach the device');
    hardware.releaseWrite('Serial GUI write failed');
    await assert.waitFor(() => jsl.inter.env._reported_error?.message.includes('Serial GUI write failed'),
      'the live serial write diagnostic');
  } finally {
    hardware.releaseWrite();
    if(id) await windows.closeWindow(id);
  }
}, { expected_command_errors: [/Serial GUI write failed/] });

addSerialHardwareScenario('Serial terminal drops a late write error and prevents a codec from writing after workspace clear', async function(assert, hardware) {
  const [device] = await listSerialPorts();
  const { windows, execution } = jsl.inter;
  let id, encodes = 0;
  try {
    const terminal = await openSerialTerminal(device.path, 9600, {
      encodeData(text) {
        encodes++;
        if(text === 'clear') execution.clearWorkspaceResources();
        return text;
      }
    });
    id = terminal.getWindow().wid;
    const input = terminal.document.getElementById('message-input');
    const send = terminal.document.getElementById('send-button');
    hardware.holdNextWrite();
    input.value = 'pending';
    send.click();
    await assert.waitFor(() => hardware.writes.length === 1, 'the serial hardware to hold the first write');
    input.value = 'clear';
    send.click();
    await assert.waitFor(() => encodes === 2, 'the second click to clear the current workspace');
    assert.equal(encodes, 2);
    assert.equal(input.value, 'clear');
    send.click();
    assert.equal(encodes, 2);
    assert.equal(hardware.writes.length, 1);
    await windows.closeWindow(id);
    hardware.releaseWrite('Late serial GUI write failed');
    await assert.waitFor(() => hardware.closed.length === 1, 'the closed terminal to release its port');
    assert.equal(hardware.receive(device, Uint8Array.of(99)), false);
  } finally {
    hardware.releaseWrite();
    if(id && windows.getWindow(id)) await windows.closeWindow(id);
  }
  let decoded = false;
  const replacement = await openSerialTerminal(device.path, 9600, {
    decodeData() {
      execution.clearWorkspaceResources();
      decoded = true;
      return 'stale serial output';
    }
  });
  const replacement_id = replacement.getWindow().wid;
  try {
    await assert.waitFor(() => hardware.receive(device, Uint8Array.of(99)), 'the replacement port to read');
    await assert.waitFor(() => decoded, 'the decode callback to retire the workspace');
    assert.equal(replacement.document.getElementById('messages-container').textContent.includes('stale serial output'), false);
  } finally {
    if(windows.getWindow(replacement_id)) await windows.closeWindow(replacement_id);
  }
});

tests.add('Desktop serial log saves use the selected file and ignore a selection after cancellation', (assert, fixtures) =>
  PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'exercise the native serial log picker',
    workspace_fixture: fixtures['serial-hardware'],
    fun: async function(assert, hardware, picker) {
      const { windows, execution } = jsl.inter;
      const { ipcRenderer } = require('electron');
      const request = action => ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_SAVE_PICKER', action, picker);
      const [device] = await listSerialPorts();
      let id;
      try {
        const context = await openSerialTerminal(device.path);
        id = context.getWindow().wid;
        const data = 'Serial log from the device';
        await assert.waitFor(() => hardware.receive(device, new TextEncoder().encode(data)), 'the serial port to read');
        await assert.waitFor(() => context.terminal.getLog().includes(data), 'the terminal log to contain the received bytes');
        const beginSave = async count => {
          context.document.getElementById('save-log').click();
          return assert.waitFor(async () => {
            const paths = await request('paths');
            if(paths.length === count) return paths.at(-1);
          }, 'the native picker to receive request ' + count);
        };
        const verifyFile = async file => {
          await assert.waitFor(() => existFile(file), 'the selected native log file to be written');
          assert.ok(readFile(file, 'utf8').includes(data));
        };

        const initial = await beginSave(1);
        await request('select');
        await verifyFile(initial);
        const retired = await beginSave(2);
        execution.clearWorkspaceResources();
        await request('select');
        const replacement = await beginSave(3);
        await request('select');
        await verifyFile(replacement);
        assert.equal(existFile(retired), false);

        const closed = await beginSave(4);
        await windows.closeWindow(id);
        await request('select');
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 30));
        assert.equal(existFile(closed), false);
      } finally {
        if(id && windows.getWindow(id)) await windows.closeWindow(id);
      }
    }
  }, assert, fixtures['native-save-picker']), {
  tags: ['gui', 'serial'], gui_requires: ['native-save-picker'], gui_overrides: ['serial-hardware', 'native-save-picker'],
  timeout_ms: 30000
});

for(const [fixture_name, phase] of [['figure-save-picker', 'requested'], ['figure-save-stream', 'opened']]) {
  tests.add('Browser serial log ignores a retired save at ' + phase + ' and saves after workspace clear', (assert, fixtures) =>
    PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'exercise the browser serial log picker',
      workspace_fixture: fixtures['serial-hardware'],
      fun: async function(assert, hardware, picker, phase) {
        const { windows, execution } = jsl.inter;
        const channel = new BroadcastChannel(picker);
        const events = [];
        channel.onmessage = event => events.push(event.data);
        const [device] = await listSerialPorts();
        let id;
        try {
          const context = await openSerialTerminal(device.path);
          id = context.getWindow().wid;
          const data = 'Browser serial log from the device';
          await assert.waitFor(() => hardware.receive(device, new TextEncoder().encode(data)), 'the serial port to read');
          await assert.waitFor(() => context.terminal.getLog().includes(data), 'the terminal to log received bytes');
          const save = context.document.getElementById('save-log');
          save.click();
          await assert.waitFor(() => events.includes(phase), 'the browser save to reach ' + phase);
          if(phase === 'opened') execution.clearWorkspaceResources();
          else await windows.closeWindow(id);
          channel.postMessage(phase === 'opened' ? 'fail' : 'release');
          await assert.waitFor(() => events.includes(phase === 'opened' ? 'failed' : 'released'),
            'the retired save operation to settle');
          const root = await navigator.storage.getDirectory();
          const handle = await root.getFileHandle(picker);
          assert.equal((await handle.getFile()).size, 0);
          assert.equal(events.includes('download'), false);
          assert.equal(existFile('/workspace/' + picker), false);
          const replacement = phase === 'opened' ? context : await openSerialTerminal(device.path);
          id = replacement.getWindow().wid;
          if(phase !== 'opened') {
            await assert.waitFor(() => hardware.receive(device, new TextEncoder().encode(data)), 'the replacement port to read');
            await assert.waitFor(() => replacement.terminal.getLog().includes(data), 'the replacement terminal to log received bytes');
          }
          replacement.document.getElementById('save-log').click();
          await assert.waitFor(async () => (await (await handle.getFile()).text()).includes(data),
            'the next save to write the serial log');
        } finally {
          channel.postMessage('release');
          channel.close();
          if(id && windows.getWindow(id)) await windows.closeWindow(id);
        }
      }
    }, assert, fixtures[fixture_name], phase), {
    tags: ['gui', 'serial'], gui_requires: ['browser-figure-save-picker'], gui_overrides: ['serial-hardware', fixture_name],
    timeout_ms: 30000
  });
}

addSerialHardwareScenario('Serial choosers settle as cancelled when their real window is closed during layout', async function(assert) {
  const { windows } = jsl.inter;
  for(const [choose, selector, fallback] of [
    [chooseSerialPort, 'li[port]', false],
    [chooseSerialOptions, '#choose', [false, false]]
  ]) {
    const before = new Set(Object.keys(windows.open_windows));
    const choosing = choose();
    let id;
    try {
      id = await assert.waitFor(() => Object.keys(windows.open_windows).find(id => !before.has(id)),
        'the real chooser window to start opening');
      const chooser = windows.open_windows[id];
      await chooser.ready;
      let control;
      for(let turn = 0; turn < 100 && !control; turn++) {
        await jsl._Promise.resolve();
        control = chooser.dom.querySelector(selector);
      }
      assert.ok(control, 'The chooser started laying out its controls');
      assert.equal(await windows.closeWindow(Number(id)), true);
      assert.deepEqual(await choosing, fallback);
      assert.equal(chooser._closedSignal().aborted, true);
      assert.equal(windows.getWindow(Number(id)), false);
    } finally {
      if(id && Object.hasOwn(windows.open_windows, id)) await windows.closeWindow(Number(id));
    }
  }
});

addSerialHardwareScenario('workspace clear retires serial choosers during discovery or authorization', async function(assert, hardware) {
  const { windows, execution } = jsl.inter;
  const phases = hardware.native ? ['list'] : ['list', 'authorize'];
  const choosers = [
    [chooseSerialPort, false],
    [chooseSerialOptions, [false, false]]
  ];
  for(const [choose, fallback] of choosers) {
    for(const phase of phases) {
      const existing_windows = Object.keys(windows.open_windows);
      const { lists, requests } = hardware.discovery;
      hardware.pauseDiscovery(phase);
      let settled = false, result, failure;
      const choosing = choose().then(value => { result = value; }, error => { failure = error; })
        .finally(() => { settled = true; });
      try {
        await assert.waitFor(() => (phase === 'list' ? hardware.discovery.lists > lists :
          hardware.discovery.requests > requests), 'chooser to reach serial hardware ' + phase);
        execution.clearWorkspaceResources();
        await assert.waitFor(() => settled, 'chooser to cancel before serial hardware replies');
        if(failure) throw failure;
        assert.deepEqual(result, fallback);
        assert.equal(hardware.discovery.lists, lists + 1);
        assert.equal(hardware.discovery.requests, requests + Number(phase === 'authorize'));

        hardware.resumeDiscovery();
        await choosing;
        if(phase === 'authorize') {
          await assert.waitFor(() => hardware.discovery.lists >= lists + 2, 'browser adapter to refresh its hardware list');
        }
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
        assert.equal(hardware.discovery.lists, lists + 1 + Number(phase === 'authorize'));
        assert.deepEqual(Object.keys(windows.open_windows), existing_windows);
      } finally {
        hardware.resumeDiscovery();
        for(const id of Object.keys(windows.open_windows)) {
          if(!existing_windows.includes(id)) await windows.closeWindow(Number(id));
        }
      }
    }
  }
  if(!hardware.native) {
    const [device] = await listSerialPorts();
    hardware.pauseDiscovery('authorize');
    assert.deepEqual(await listSerialPorts(), []);
    hardware.pauseDiscovery('list');
    const { lists } = hardware.discovery;
    const opens = hardware.opened.length;
    const port = connectSerialPorts(device.path, 9600, hardware.connect_options);
    let queuedResult;
    void port.write('queued').then(result => { queuedResult = result; });
    try {
      await assert.waitFor(() => hardware.discovery.lists > lists, 'the connection requests browser device discovery');
      const retiring = jsl.doCleanup();
      await assert.waitFor(() => queuedResult === false, 'workspace cleanup discards writes before discovery returns');
      hardware.resumeDiscovery();
      await retiring;
      await port.opening;
      assert.equal(hardware.opened.length, opens);
      assert.equal(jsl.cleanup_registry.some(entry => entry.obj === port), false);
    } finally {
      hardware.resumeDiscovery();
      await port.close();
    }
  }
});

addSerialHardwareScenario('workspace clear retires a serial chooser while its window loads', async function(assert) {
  const { windows, execution } = jsl.inter;
  for(const [choose, fallback] of [[chooseSerialPort, false], [chooseSerialOptions, [false, false]]]) {
    const before = new Set(Object.keys(windows.open_windows));
    const choosing = choose();
    let id;
    try {
      for(let turn = 0; turn < 100 && !id; turn++) {
        await jsl._Promise.resolve();
        id = Object.keys(windows.open_windows).find(id => !before.has(id));
      }
      assert.ok(id, 'The serial chooser requested a real window');
      const chooser = windows.open_windows[id];
      assert.equal(chooser.dom, undefined);
      execution.clearWorkspaceResources();
      assert.deepEqual(await choosing, fallback);
      assert.equal(chooser._closedSignal().aborted, true);
      assert.equal(windows.getWindow(Number(id)), false);
    } finally {
      if(id && Object.hasOwn(windows.open_windows, id)) await windows.closeWindow(Number(id));
    }
  }
});

addSerialHardwareScenario('serial chooser cancellation ignores clicks and selections from a cleared workspace', async function(assert) {
  const { windows, execution } = jsl.inter;
  const [device] = await listSerialPorts();
  for(const [choose, selector, fallback, selected] of [
    [chooseSerialPort, 'li[port]', false, device.path],
    [chooseSerialOptions, '#choose', [false, false], [device.path, 115200]]
  ]) {
    for(const action of ['select', 'clear', 'clear-on-close']) {
      const before = new Set(Object.keys(windows.open_windows));
      let settled = false, result, failure, id, close_notifications = 0;
      const choosing = choose().then(value => { result = value; }, error => { failure = error; })
        .finally(() => { settled = true; });
      try {
        id = await assert.waitFor(() => Object.keys(windows.open_windows).find(id => !before.has(id)),
          'the real serial chooser to open');
        const chooser = windows.open_windows[id];
        await chooser.ready;
        const control = await assert.waitFor(() => chooser.dom.querySelector(selector), 'the selection control to render');
        if(selector === '#choose') {
          chooser.dom.getElementById('port').value = device.path;
          chooser.dom.getElementById('baudrate').value = '115200';
        }
        chooser.onClosed = () => {
          close_notifications++;
          if(action === 'clear-on-close') execution.clearWorkspaceResources();
        };
        if(action === 'clear') {
          execution.clearWorkspaceResources();
          if(!chooser._closedSignal().aborted) control.click();
        } else {
          await assert.waitFor(() => {
            if(settled || chooser._closedSignal().aborted) return true;
            control.click();
            return false;
          }, 'a choice to close the live serial chooser');
        }
        await choosing;
        if(failure) throw failure;
        assert.deepEqual(result, action === 'select' ? selected : fallback);
        assert.equal(chooser._closedSignal().aborted, true);
        assert.equal(close_notifications, 1);
        assert.equal(windows.getWindow(Number(id)), false);
      } finally {
        if(id && Object.hasOwn(windows.open_windows, id)) await windows.closeWindow(Number(id));
      }
    }
  }
});

exports.MODULE_TESTS = tests;
