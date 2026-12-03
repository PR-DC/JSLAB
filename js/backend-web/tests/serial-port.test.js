/**
 * @file Browser serial port lifecycle and write tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_WEB_SERIAL_PORT } = require('../serial-port');
const { PRDC_JSLAB_LIB_SERIAL_DEVICE } = require('../../sandbox/serial-device');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();

/**
 * Provides simulated browser serial ports to the adapter tests.
 */
class PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER {

  /**
   * Registers a simulated browser port and returns its descriptor.
   * @param {Object} native_port Browser port fixture.
   * @returns {Promise<Object>} Port descriptor.
   */
  static async registerPort(native_port) {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { serial: { getPorts: async () => [native_port] } }
    });
    try {
      const [descriptor] = await PRDC_JSLAB_WEB_SERIAL_PORT.list();
      return descriptor;
    } finally {
      if(original) {
        Object.defineProperty(globalThis, 'navigator', original);
      } else {
        delete globalThis.navigator;
      }
    }
  }

  /**
   * Opens an adapter with a simulated browser port.
   * @param {Object} native_port Browser port fixture.
   * @returns {Promise<PRDC_JSLAB_WEB_SERIAL_PORT>} Browser serial port.
   */
  static async createAdapter(native_port) {
    const { path } = await this.registerPort(native_port);
    return new PRDC_JSLAB_WEB_SERIAL_PORT({ path });
  }
}

tests.add('Web Serial refresh keeps cached paths tied to the same device', async function(assert) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const opened = [];
  const getInfo = () => ({ usbVendorId: 0x1234, usbProductId: 0x5678 });
  const first = { getInfo, async open() { opened.push('first'); }, async close() {} };
  const second = { getInfo, async open() { opened.push('second'); }, async close() {} };
  let available = [first, second];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { serial: { getPorts: async () => available } }
  });
  const adapters = [];
  try {
    const [removed, retained] = await PRDC_JSLAB_WEB_SERIAL_PORT.list();
    available = [second];
    const [current] = await PRDC_JSLAB_WEB_SERIAL_PORT.list();
    assert.equal(current.path, retained.path);

    const stale = new PRDC_JSLAB_WEB_SERIAL_PORT({ path: removed.path });
    adapters.push(stale);
    const errors = [];
    stale.on('error', error => errors.push(error.message));
    await stale.opening;
    assert.deepEqual(errors, ['Serial port "' + removed.path + '" is not available.']);
    assert.deepEqual(opened, []);

    const live = new PRDC_JSLAB_WEB_SERIAL_PORT({ path: retained.path });
    adapters.push(live);
    await live.opening;
    assert.deepEqual(opened, ['second']);
  } finally {
    await Promise.all(adapters.map(adapter => adapter.close()));
    available = [];
    await PRDC_JSLAB_WEB_SERIAL_PORT.list();
    if(original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial accepts concurrent writes and delivers chunks in order', async function(assert) {
  const received = [];
  const writable = new WritableStream({
    async write(bytes) {
      await Promise.resolve();
      received.push(new TextDecoder().decode(bytes));
    }
  });
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({ writable, async open() {}, async close() {} });
  try {
    const chunks = Array.from({ length: 100 }, (_, index) => String(index));
    const results = await Promise.all(chunks.map(chunk => adapter.write(chunk)));
    assert.ok(results.every(Boolean));
    assert.deepEqual(received, chunks);
    assert.equal(writable.locked, false);
  } finally {
    await adapter.close();
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial preserves queued bytes when callers reuse their buffers', async function(assert) {
  const received = [];
  const writable = new WritableStream({ write: bytes => received.push(Array.from(bytes)) });
  let finishOpen;
  const opening = new Promise(resolve => { finishOpen = resolve; });
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({
    writable, open: () => opening, async close() {}
  });
  const reused = new Uint8Array([9, 1, 2, 8]);
  const array = [3, 4];
  try {
    const first = adapter.write(reused.subarray(1, 3));
    const second = adapter.write(new DataView(reused.buffer, 1, 2));
    const third = adapter.write(array);
    reused.set([5, 6], 1);
    array[0] = 7;
    const fourth = adapter.write(reused.buffer);
    reused.fill(0);
    finishOpen();
    assert.deepEqual(await Promise.all([first, second, third, fourth]), [true, true, true, true]);
    assert.deepEqual(received, [[1, 2], [1, 2], [3, 4], [9, 5, 6, 8]]);
    const closing_value = [0];
    Object.defineProperty(closing_value, 0, { get() { void adapter.close(); return 0; } });
    assert.equal(await adapter.write(closing_value), false);
    assert.equal(received.length, 4);
  } finally {
    finishOpen();
    await adapter.close();
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial writes the bytes of ArrayBuffers from other windows', async function(assert) {
  const { runInNewContext } = require('node:vm');
  const received = [];
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({
    writable: new WritableStream({ write: value => received.push(Array.from(value)) }),
    async open() {}, async close() {}
  });
  try {
    const buffer = runInNewContext('Uint8Array.of(0, 42, 255).buffer');
    assert.equal(await adapter.write(buffer), true);
    assert.deepEqual(received, [[0, 42, 255]]);
  } finally {
    await adapter.close();
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial binds the port as the receiver of data and lifecycle handlers', async function(assert) {
  const received = [];
  let open;
  const opening = new Promise(resolve => { open = resolve; });
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({
    readable: new ReadableStream({ start(controller) {
      controller.enqueue(Uint8Array.of(42));
      controller.close();
    } }),
    open: () => opening,
    async close() {}
  });
  try {
    adapter.on('open', function() { received.push(['open', this === adapter]); });
    adapter.on('data', function(bytes) { received.push(['data', this === adapter, bytes[0]]); });
    adapter.on('close', function() { received.push(['close', this === adapter]); });
    open();
    await adapter.opening;
    await adapter._read_loop;
    await adapter.close();
    assert.deepEqual(received, [['open', true], ['data', true, 42], ['close', true]]);
  } finally {
    open();
    await adapter.close();
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial unplug releases a stalled receive callback and cancels pending writes', async function(assert) {
  let signal_read, signal_write, finish_read, finish_write;
  const read_started = new Promise(resolve => { signal_read = resolve; });
  const write_started = new Promise(resolve => { signal_write = resolve; });
  const actions = [];
  const native = Object.assign(new EventTarget(), {
    readable: new ReadableStream({ start(controller) { controller.enqueue(Uint8Array.of(1)); },
      cancel() { actions.push('cancel-reader'); } }),
    writable: { getWriter: () => ({
      write: () => new Promise(resolve => { finish_write = resolve; signal_write(); }),
      abort() { actions.push('abort-writer'); finish_write(); }, releaseLock() {}
    }) },
    async open() {}, async close() { actions.push('close-device'); }
  });
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter(native);
  adapter.on('data', () => new Promise(resolve => { finish_read = resolve; signal_read(); }));
  let closed;
  const closing = new Promise(resolve => { closed = resolve; });
  adapter.on('close', closed);
  try {
    const active = adapter.write('active');
    await Promise.all([read_started, write_started]);
    const queued = adapter.write('queued');
    native.dispatchEvent(new Event('disconnect'));
    const stopped = await Promise.race([closing.then(() => true), new Promise(resolve => setImmediate(resolve, false))]);
    assert.equal(stopped, true);
    assert.deepEqual(await Promise.all([active, queued]), [false, false]);
    assert.equal(adapter.isOpen, false);
    assert.equal(native.readable.locked, false);
    assert.deepEqual(actions.sort(), ['abort-writer', 'cancel-reader', 'close-device']);
  } finally {
    finish_read?.();
    finish_write?.();
    await adapter.close({ abortWrite: true });
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial close lets the active write finish and settles queued writes', async function(assert) {
  let finish_write;
  let signal_start;
  const started = new Promise(resolve => { signal_start = resolve; });
  const writable = new WritableStream({
    write() {
      return new Promise(resolve => {
        finish_write = resolve;
        signal_start();
      });
    }
  });
  let close_calls = 0;
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({
    writable,
    async open() {},
    async close() {
      assert.equal(writable.locked, false);
      close_calls++;
    }
  });
  const first = adapter.write('first');
  const second = adapter.write('queued');
  await started;
  const closing = adapter.close();
  const duplicate_close = adapter.close();
  assert.equal(await adapter.write('after close'), false);
  assert.equal(await second, false);
  finish_write();
  assert.deepEqual(await Promise.all([first, second, closing, duplicate_close]), [true, false, true, true]);
  assert.equal(close_calls, 1);
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial workspace cleanup can abort a stalled write during close', async function(assert) {
  let entered, finish;
  const started = new Promise(resolve => { entered = resolve; });
  const calls = [];
  const writable = new WritableStream({
    write(_bytes, controller) {
      return new Promise((resolve, reject) => {
        finish = resolve;
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
        entered();
      });
    },
    abort() { calls.push('abort'); }
  });
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({
    writable, async open() {},
    async close() {
      assert.equal(writable.locked, false);
      calls.push('close');
    }
  });
  const sending = adapter.write('data');
  await started;
  const graceful = adapter.close();
  const cleanup = adapter.close({ abortWrite: true });
  try {
    const result = await Promise.race([Promise.all([sending, graceful, cleanup]), new Promise(setImmediate)]);
    assert.deepEqual(result, [false, true, true]);
    assert.deepEqual(calls, ['abort', 'close']);
  } finally {
    finish();
    await Promise.allSettled([sending, graceful, cleanup]);
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial releases a failed reader and continues on the replacement stream', async function(assert) {
  let first, second;
  const initial = new ReadableStream({ start(controller) { first = controller; } });
  const replacement = new ReadableStream({ start(controller) { second = controller; } });
  const native = { readable: initial, async open() {}, async close() {} };
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter(native);
  const delivered = [], errors = [];
  adapter.on('data', data => delivered.push(...data));
  adapter.on('error', error => errors.push(error.name));
  try {
    await adapter.opening;
    first.enqueue(Uint8Array.of(1));
    await new Promise(resolve => setImmediate(resolve));
    native.readable = replacement;
    first.error(new DOMException('Serial frame was invalid', 'FramingError'));
    second.enqueue(Uint8Array.of(2));
    second.close();
    await adapter._read_loop;
    assert.deepEqual(delivered, [1, 2]);
    assert.deepEqual(errors, ['FramingError']);
    assert.equal(initial.locked, false);
    assert.equal(replacement.locked, false);
  } finally {
    await adapter.close();
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial awaits data handlers and closes while a handler is still pending', async function(assert) {
  let reads = 0, cancelled = 0, released = 0;
  let finishOpen;
  const reader = {
    async read() { return ++reads <= 2 ? { value: Uint8Array.of(reads) } : { done: true }; },
    async cancel() { cancelled++; },
    releaseLock() { released++; }
  };
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({
    readable: { getReader: () => reader }, open: () => new Promise(resolve => { finishOpen = resolve; }), async close() {}
  });
  let finish, fail, entered, enteredSecond;
  const started = new Promise(resolve => { entered = resolve; });
  const second = new Promise(resolve => { enteredSecond = resolve; });
  const errors = [];
  let then_reads = 0;
  adapter.on('error', error => errors.push(error.message));
  adapter.on('data', data => {
    if(data[0] === 1) {
      entered();
      return {
        get then() {
          if(++then_reads > 1) throw Error('then read twice');
          return (_resolve, reject) => { finish = reject; };
        }
      };
    }
    return new Promise((_resolve, reject) => {
      fail = reject;
      enteredSecond();
    });
  });
  finishOpen();
  await started;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(then_reads, 1);
  assert.equal(reads, 1);
  finish(Error('live data handler'));
  await second;
  assert.equal(await adapter.close(), true);
  assert.equal(cancelled, 1);
  assert.equal(released, 1);
  fail(Error('retired data handler'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(errors, ['live data handler']);
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial delivery and write bookkeeping skip workspace promise tracking', async function(assert) {
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({
    writable: new WritableStream(), async open() {}, async close() {}
  });
  await adapter.opening;
  const NativePromise = Promise;
  let allocations = 0;

  /**
   * Counts uses of the Promise constructor exposed to workspace code.
   */
  class WorkspacePromise extends NativePromise {

    /**
     * Records one workspace promise allocation.
     * @param {Function} executor Promise executor.
     */
    constructor(executor) {
      super(executor);
      allocations++;
    }
  }

  let finish;
  const callback = new NativePromise(resolve => { finish = resolve; });
  adapter.on('data', () => callback);
  try {
    let delivered, written;
    globalThis.Promise = WorkspacePromise;
    try {
      delivered = adapter._deliverData(Uint8Array.of(1));
      written = adapter.write('test');
    } finally {
      globalThis.Promise = NativePromise;
      finish();
    }
    await delivered;
    assert.equal(await written, true);
    assert.equal(allocations, 0);
  } finally {
    await adapter.close();
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial reports open and close callback failures and ignores retired open callbacks', async function(assert) {
  let finish_open, fail_late;
  const pending = new Promise((_resolve, reject) => { fail_late = reject; });
  pending.catch(() => {});
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({
    open: () => new Promise(resolve => { finish_open = resolve; }), async close() {}
  });
  const errors = [];
  let opened = 0;
  let reads = 0;
  const failure = {
    get then() {
      if(++reads > 1) throw Error('then read twice');
      return (_resolve, reject) => reject(Error('Live serial open callback failed'));
    }
  };
  adapter.on('error', error => errors.push(error.message));
  adapter.on('open', () => failure);
  adapter.on('open', () => pending);
  adapter.on('open', () => { opened++; });
  adapter.on('close', async () => { throw Error('Close callback failed'); });
  try {
    finish_open();
    await adapter.opening;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(opened, 1);
    assert.equal(reads, 1);
    assert.deepEqual(errors, ['Live serial open callback failed']);
    assert.equal(await adapter.close(), true);
    fail_late(Error('Closed serial open callback failed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(errors, ['Live serial open callback failed', 'Close callback failed']);
  } finally {
    await adapter.close();
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial bounds queued writes while opening and releases them on close', async function(assert) {
  let finishOpen;
  let closeCalls = 0;
  let writes = 0;
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({
    writable: new WritableStream({ write() { writes++; } }),
    open: () => new Promise(resolve => { finishOpen = resolve; }),
    async close() { closeCalls++; }
  });
  const limit = PRDC_JSLAB_WEB_SERIAL_PORT._max_pending_writes;
  const queued = Array.from({ length: limit }, () => adapter.write('queued'));
  try {
    await assert.rejects(adapter.write('overflow'), /Serial write queue is full/);
    const closing = adapter.close();
    assert.deepEqual(await Promise.all(queued), Array(limit).fill(false));
    finishOpen();
    assert.equal(await closing, true);
    assert.equal(writes, 0);
    assert.equal(closeCalls, 1);
  } finally {
    finishOpen();
    await adapter.close();
  }
}, { tags: ['unit', 'serial'] });

tests.add('workspace cleanup during Web Serial discovery prevents the device from opening', async function(assert) {
  const navigator_descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let discover, cleanup, opens = 0, port;
  const discovery = new Promise(resolve => { discover = resolve; });
  const native = { async open() { opens++; }, async close() {} };
  const { path } = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.registerPort(native);
  let listing = false;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { serial: { getPorts: () => listing ? discovery : Promise.resolve([]) } }
  });
  try {
    await PRDC_JSLAB_WEB_SERIAL_PORT.list();
    listing = true;
    const serial = new PRDC_JSLAB_LIB_SERIAL_DEVICE({
      inter: { env: { SerialPort: PRDC_JSLAB_WEB_SERIAL_PORT,
        _closeSerialPort: adapter => adapter.close({ abortWrite: true }) } },
      addForCleanup(_owner, close) {
        cleanup = close;
        return () => { cleanup = undefined; };
      }
    });
    port = serial.connectSerialPorts(path);
    const sending = port.write('queued');
    const closing = cleanup();
    const queued = await Promise.race([sending.then(value => ({ value })), new Promise(setImmediate)]);
    assert.deepEqual(queued, { value: false });
    discover([native]);
    await closing;
    await port.opening;
    assert.equal(opens, 0);
    assert.equal(cleanup, undefined);
  } finally {
    discover([native]);
    await port?.close();
    if(navigator_descriptor) Object.defineProperty(globalThis, 'navigator', navigator_descriptor);
    else delete globalThis.navigator;
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial closes a port that finishes opening after close was requested', async function(assert) {
  let finish_open;
  let close_calls = 0;
  let open_events = 0;
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({
    open: () => new Promise(resolve => { finish_open = resolve; }),
    async close() { close_calls++; }
  });
  adapter.on('open', () => { open_events++; });
  const closing = adapter.close();
  finish_open();
  assert.equal(await closing, true);
  assert.equal(close_calls, 1);
  assert.equal(open_events, 0);
  assert.equal(adapter.isOpen, false);
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial removes a selected listener without skipping the next listener', async function(assert) {
  const adapter = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.createAdapter({ async open() {}, async close() {} });
  const events = [];
  const terminal = () => {
    events.push('terminal');
    adapter.removeListener('data', terminal);
  };
  const caller = () => events.push('caller');
  try {
    adapter.on('data', terminal).on('data', caller).on('data', caller);
    assert.equal(adapter.removeListener('data', caller), adapter);
    adapter.removeListener('unknown', caller);
    adapter.on('constructor', caller).removeListener('constructor', caller);
    adapter._emit('data', 'first');
    adapter._emit('data', 'second');
    assert.deepEqual(events, ['terminal', 'caller', 'caller']);
  } finally {
    await adapter.close();
  }
}, { tags: ['unit', 'serial'] });

tests.add('Web Serial reports a missing port to new listeners only while open is pending', async function(assert) {
  await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.registerPort({});
  const path = 'webserial:missing';
  const errors = [];
  const missing = new PRDC_JSLAB_WEB_SERIAL_PORT({ path });
  const retired = new PRDC_JSLAB_WEB_SERIAL_PORT({ path });
  try {
    missing.on('error', error => errors.push(error.message));
    retired.on('error', () => errors.push('Error from closed port'));
    await Promise.all([missing.opening, retired.close()]);
    assert.deepEqual(errors, [`Serial port "${path}" is not available.`]);
  } finally {
    await Promise.all([missing.close(), retired.close()]);
  }
}, { tags: ['unit', 'serial'] });

tests.add('A failed Web Serial open releases its ownership and lets a replacement port open', async function(assert) {
  const entries = new Set();
  const serial = new PRDC_JSLAB_LIB_SERIAL_DEVICE({
    inter: { env: { SerialPort: PRDC_JSLAB_WEB_SERIAL_PORT } },
    addForCleanup(port) {
      entries.add(port);
      return () => entries.delete(port);
    }
  });
  const fault = Error('Port access denied');
  let attempts = 0;
  const { path } = await PRDC_JSLAB_WEB_SERIAL_PORT_TEST_HELPER.registerPort({
    async open() { if(++attempts === 1) throw fault; },
    async close() {}
  });
  const failed = serial.connectSerialPorts(path);
  const errors = [];
  failed.on('error', error => errors.push(error));
  assert.equal(entries.size, 1);
  await failed.opening;
  assert.deepEqual(errors, [fault]);
  assert.equal(entries.size, 0);
  const replacement = serial.connectSerialPorts(path);
  try {
    await replacement.opening;
    assert.equal(replacement.isOpen, true);
    assert.equal(entries.has(replacement), true);
  } finally {
    await replacement.close();
  }
  assert.equal(entries.size, 0);
}, { tags: ['unit', 'serial'] });

exports.MODULE_TESTS = tests;
