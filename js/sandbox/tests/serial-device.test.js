/**
 * @file JSLAB serial device submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for serial device test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER {

  /**
   * Creates serial harness.
   * @returns {Object}
   */
  static createSerialHarness() {
    MockSerialPort.instances = [];
    var cleanup_callbacks = [];

    var jsl = {
      debug: false,
      inter: {
        env: {
          SerialPort: MockSerialPort
        }
      },
      addForCleanup: function(_target, callback) {
        cleanup_callbacks.push(callback);
        return () => cleanup_callbacks.splice(cleanup_callbacks.indexOf(callback), 1);
      }
    };

    var serial = new PRDC_JSLAB_LIB_SERIAL_DEVICE(jsl);
    return { serial, cleanup_callbacks };
  }
}


const { PRDC_JSLAB_LIB_SERIAL_DEVICE } = require('../serial-device');
const { PRDC_JSLAB_LIB_WINDOWS } = require('../windows');
const { PRDC_JSLAB_LIB_FILE_SYSTEM } = require('../file-system');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { EventEmitter } = require('node:events');
var tests = new PRDC_JSLAB_TESTS();

/**
 * Class for mock serial port.
 */
class MockSerialPort extends EventEmitter {

  /**
   * Lists.
   * @returns {Promise<*>}
   */
  static async list() {
    return MockSerialPort._list_result;
  }

  /**
   * Initializes mock serial port.
   * @param {Object} options Options.
   */
  constructor(options) {
    super();
    this.options = options;
    this.isOpen = true;
    this.set_calls = [];
    this.closed = false;
    MockSerialPort.instances.push(this);
  }

  /**
   * Updates the current value.
   * @param {Object} options Options.
   * @returns {void}
   */
  set(options) {
    this.set_calls.push(options);
  }

  /**
   * Closes.
   * @returns {void}
   */
  close() {
    this.closed = true;
    this.isOpen = false;
    this.emit('close');
  }
}

MockSerialPort.instances = [];
MockSerialPort._list_result = [];


tests.add('listSerialPorts proxies SerialPort.list()', async function(assert) {
  MockSerialPort._list_result = [{ path: 'COM1' }, { path: 'COM2' }];
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
  var ports = await harness.serial.listSerialPorts();
  assert.deepEqual(ports, [{ path: 'COM1' }, { path: 'COM2' }]);
}, { tags: ['unit', 'serial'] });

tests.add('USB device checks match vendor/product pairs', async function(assert) {
  MockSerialPort._list_result = [
    { path: 'COM3', vendorId: '0483', productId: '5740' },
    { path: 'COM4', vendorId: '1A86', productId: '7523' }
  ];
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();

  assert.equal(await harness.serial.checkDeviceUSB('0483', '5740'), true);
  assert.equal(await harness.serial.checkDeviceUSB('0483', '0000'), false);
  assert.equal(await harness.serial.checkDeviceSTM(), true);
  assert.equal(await harness.serial.checkDeviceCH340(), true);
}, { tags: ['unit', 'serial'] });

tests.add('connectSerialPorts opens port with merged options and cleanup closes it', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
  var port = harness.serial.connectSerialPorts('COM8', 115200, { parity: 'odd', flowControl: true });

  assert.equal(port.options.path, 'COM8');
  assert.equal(port.options.baudRate, 115200);
  assert.equal(port.options.dataBits, 8);
  assert.equal(port.options.parity, 'odd');
  assert.equal(port.options.stopBits, 1);
  assert.equal(port.options.flowControl, true);

  // Simulate open event to verify DTR/RTS setup.
  port.emit('open');
  assert.deepEqual(port.set_calls[0], { dtr: true, rts: false });

  assert.equal(harness.cleanup_callbacks.length, 1);
  harness.cleanup_callbacks[0]();
  assert.equal(port.closed, true);
  assert.equal(harness.cleanup_callbacks.length, 0);
  port.isOpen = true;
  port.emit('open');
  assert.equal(harness.cleanup_callbacks.length, 1);
  port.close();
  assert.equal(harness.cleanup_callbacks.length, 0);
}, { tags: ['unit', 'serial'] });

tests.add('A serial port that opens after workspace cleanup is closed', function(assert) {
  const { serial, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
  const port = serial.connectSerialPorts('COM8');
  port.isOpen = false;
  cleanup_callbacks[0]();
  assert.equal(port.closed, false);
  port.isOpen = true;
  port.emit('open');
  assert.equal(port.closed, true);
  assert.equal(cleanup_callbacks.length, 0);
  assert.deepEqual(port.set_calls, []);
}, { tags: ['unit', 'serial'] });

tests.add('serial cleanup closes a port still opening through the SerialPort driver', async function(assert) {
  const { once, errorMonitor } = require('node:events');
  const { randomUUID } = require('node:crypto');
  const { SerialPortMock } = require('serialport');
  const { serial, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
  Object.assign(serial.jsl.inter.env, { SerialPort: SerialPortMock, serial_port_error_monitor: errorMonitor });
  const path = 'JSLAB-pending-serial-' + randomUUID();
  const binding = SerialPortMock.binding;
  binding.createPort(path);
  let allow_open;
  const gate = new Promise(resolve => { allow_open = resolve; });
  const port = serial.connectSerialPorts(path, 9600, { binding: {
    ...binding, async open(options) {
      await gate;
      return binding.open(options);
    }
  } });
  const closed = once(port, 'close', { signal: AbortSignal.timeout(2000) });
  let control_writes = 0;
  port.prependListener('open', () => {
    port.port.set = async () => { control_writes++; };
  });
  try {
    assert.equal(port.opening, true);
    cleanup_callbacks[0]();
    allow_open();
    await closed;
    assert.equal(port.isOpen, false);
    assert.equal(cleanup_callbacks.length, 0);
    assert.equal(control_writes, 0);
  } finally {
    allow_open();
    await closed.catch(() => {});
    if(port.isOpen) await new Promise(resolve => port.close(resolve));
  }
}, { tags: ['unit', 'serial'] });

tests.add('unsupported automatic serial control flags leave the open port usable', async function(assert) {
  const { once, errorMonitor } = require('node:events');
  const { randomUUID } = require('node:crypto');
  const { SerialPortMock } = require('serialport');
  const { serial, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
  Object.assign(serial.jsl.inter.env, { SerialPort: SerialPortMock, serial_port_error_monitor: errorMonitor });
  const path = 'JSLAB-control-flags-' + randomUUID();
  SerialPortMock.binding.createPort(path);
  const port = serial.connectSerialPorts(path, 9600, { autoOpen: false });
  const errors = [];
  const calls = [];
  const unsupported = Error('Serial driver does not support this control flag');
  port.on('error', error => errors.push(error));
  port.prependListener('open', () => {
    port.port.set = async flags => { calls.push(flags.dtr); throw unsupported; };
  });
  const signal = AbortSignal.timeout(3000);
  try {
    const opened = once(port, 'open', { signal });
    port.open();
    await opened;
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, [true]);
    assert.deepEqual(errors, []);
    assert.equal(port.isOpen, true);
    const error = await new Promise(resolve => port.set({ dtr: false }, resolve));
    assert.equal(error, unsupported);
    assert.deepEqual(calls, [true, false]);
  } finally {
    if(port.isOpen) {
      const closed = once(port, 'close', { signal });
      port.close();
      await closed;
    }
  }
  assert.equal(cleanup_callbacks.length, 0);
}, { tags: ['unit', 'serial'] });

tests.add('Serial startup observes a failed opening thenable once and releases cleanup ownership', async function(assert) {
  const { serial, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
  let reads = 0, fail;
  const opening = {
    get then() {
      if(++reads > 1) throw Error('then read twice');
      return (_resolve, reject) => { fail = reject; };
    }
  };
  serial.jsl.inter.env.SerialPort = new Proxy(MockSerialPort, {
    construct(target, args) {
      const port = Reflect.construct(target, args);
      port.isOpen = false;
      port.opening = opening;
      return port;
    }
  });
  serial.connectSerialPorts('COM9');
  assert.equal(cleanup_callbacks.length, 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1);
  fail(Error('Opening failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cleanup_callbacks.length, 0);
}, { tags: ['unit', 'serial'] });

tests.add('Failed native serial opens release cleanup ownership and allow retry on the same port', async function(assert) {
  const { errorMonitor, once } = require('node:events');
  const { randomUUID } = require('node:crypto');
  const { SerialPortMock } = require('serialport');
  const { serial, cleanup_callbacks } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
  Object.assign(serial.jsl.inter.env, { SerialPort: SerialPortMock, serial_port_error_monitor: errorMonitor });
  const path = 'JSLAB-audit-' + randomUUID();
  const signal = AbortSignal.timeout(3000);
  let port;
  try {
    for(let i = 0; i < 10; i++) {
      port = serial.connectSerialPorts(path);
      assert.equal(cleanup_callbacks.length, 1);
      assert.equal(port.listenerCount('error'), 0);
      if(i === 9) cleanup_callbacks[0]();
      const [error] = await once(port, 'error', { signal });
      assert.ok(error instanceof Error);
      assert.equal(port.isOpen, false);
      assert.equal(cleanup_callbacks.length, 0);
    }
    SerialPortMock.binding.createPort(path);
    const opened = once(port, 'open', { signal });
    port.open();
    await opened;
    assert.equal(port.isOpen, true);
    assert.equal(cleanup_callbacks.length, 1);
  } finally {
    if(port?.isOpen) {
      const closed = once(port, 'close', { signal });
      port.close();
      await closed;
    }
  }
  assert.equal(cleanup_callbacks.length, 0);
}, { tags: ['unit', 'serial'] });

tests.add('clearing the workspace during serial terminal startup closes its unfinished window', async function(assert) {
  const { serial } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
  const { jsl } = serial;
  const workspace = new AbortController();
  const closed = new AbortController();
  jsl.awaitResource = promise => promise;
  jsl.inter.execution = { signal: () => workspace.signal };
  jsl.inter.lang = { string: String };
  const windows = jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  windows.openWindow = () => 1;
  let finish_load;
  windows.open_windows[1] = {
    ready: new Promise(resolve => { finish_load = resolve; }),
    _closedSignal: () => closed.signal,
    _rejectClosed: () => closed.abort(),
    addUI() { assert.fail('Initialized retired serial terminal'); },
    onClosed() {},
    close() { windows._closedWindow(1); }
  };
  const opening = serial.openSerialTerminal('COM1').then(() => 'opened', error => error.name);
  workspace.abort();
  const afterTurn = require('node:timers/promises').setImmediate;
  try {
    assert.equal(await Promise.race([opening, afterTurn('pending')]), 'JslabInterrupted');
    assert.equal(closed.signal.aborted, true);
    assert.equal(windows.getWindow(1), false);
  } finally {
    finish_load();
    await opening;
  }
  assert.equal(MockSerialPort.instances.length, 0);
}, { tags: ['unit', 'serial'] });

tests.add('Serial terminals keep separate ports and codecs and close only their own port', async function(assert) {
  const { serial } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
  const { inter } = serial.jsl;
  const errors = [];
  let samples = 0;
  serial.jsl.ready = true;
  serial.jsl._scheduleActivityWorkspaceRefresh = () => { samples++; };
  inter.env.error = (message, throw_flag) => errors.push([message, throw_flag]);
  inter.lang = { currentString: () => 'Serial' };
  const windows = inter.windows = {
    open_windows: {},
    async _prepareWindow(wid) { return this.open_windows[wid]; },
    _requireCurrentWindow(wid, win) { assert.equal(this.open_windows[wid], win); },
    async _waitForWindowCondition(_wid, condition) { assert.ok(condition()); },
    openWindow() {
      const id = Object.keys(this.open_windows).length + 1;
      const closed = new AbortController();
      const messages = [];
      const controls = new Map();
      const terminal = {
        messages, setOptions() {}, addMessage(_time, value) { messages.push(value); },
        autoResizeInput() {}, message_input: { value: 'payload', addEventListener() {} }
      };
      this.open_windows[id] = {
        ready: Promise.resolve(),
        _closedSignal: () => closed.signal,
        close() { closed.abort(); this.onClosed?.(); },
        addUI() {}, addScript() {}, _updateLanguage() {},
        context: {
          terminal, controls, setTitle() {}, setSize() {},
          document: { getElementById(name) {
            return { addEventListener(_event, handler) { controls.set(name, handler); } };
          } }
        }
      };
      return id;
    }
  };
  const first = await serial.openSerialTerminal('COM1', 9600, {
    encodeData: value => {
      if(value === 'invalid') throw Error('Invalid serial input');
      return value;
    },
    decodeData: value => {
      if(value === 'malformed') throw Error('Invalid serial packet');
      return 'one-' + value;
    }
  });
  const second = await serial.openSerialTerminal('COM2', 9600, { decodeData: value => {
    if(value === 'partial') return [];
    if(value === 'complete') return ['two-frame-1', 'two-frame-2'];
    return 'two-' + value;
  } });
  const [one, two] = MockSerialPort.instances;
  one.emit('data', 'malformed');
  one.emit('data', 'input');
  two.emit('data', 'input');
  assert.equal(samples, 3);
  assert.deepEqual(errors, [['Error: Invalid serial packet', false]]);
  assert.deepEqual(first.terminal.messages, ['one-input']);
  assert.deepEqual(second.terminal.messages, ['two-input']);
  const addMessage = first.terminal.addMessage;
  first.terminal.addMessage = () => { throw Error('Serial terminal renderer failed'); };
  try {
    one.emit('data', 'render failure');
    assert.deepEqual(errors.pop(), ['Error: Serial terminal renderer failed', false]);
  } finally {
    first.terminal.addMessage = addMessage;
  }
  const written = [];
  one.write = data => { written.push(data); return true; };
  two.write = () => { throw new Error('wrong port'); };
  const send = first.controls.get('send-button');
  const resolve = Promise.resolve;
  let resolutions = 0;
  Promise.resolve = function(value) {
    resolutions++;
    return resolve.call(this, value);
  };
  try {
    send();
  } finally {
    Promise.resolve = resolve;
  }
  assert.deepEqual(written, ['payload']);
  assert.equal(resolutions, 0);
  first.terminal.message_input.value = 'invalid';
  send();
  assert.deepEqual(written, ['payload']);
  assert.equal(first.terminal.message_input.value, 'invalid');
  assert.deepEqual(errors.splice(0), [['Error: Invalid serial packet', false], ['Error: Invalid serial input', false]]);
  assert.equal(samples, 6);

  first.terminal.message_input.value = 'async payload';
  one.write = () => Promise.reject(Error('Serial write rejected'));
  send();
  const nextTurn = require('node:timers/promises').setImmediate;
  await nextTurn();
  assert.deepEqual(errors.splice(0), [['Error: Serial write rejected', false]]);
  const caller_data = [];
  const caller = value => caller_data.push(value);
  one.on('data', caller);
  let rejectWrite;
  one.write = () => new Promise((_resolve, reject) => { rejectWrite = reject; });
  send();
  let close_notifications = 0;
  windows.open_windows[1].onClosed = () => { close_notifications++; };
  windows.open_windows[1].close();
  rejectWrite(Error('Late serial write error'));
  await nextTurn();
  assert.deepEqual(errors, []);
  assert.equal(close_notifications, 1);
  assert.equal(one.closed, true);
  assert.equal(one.listenerCount('data'), 1);
  assert.equal(one.listeners('data')[0], caller);
  one.emit('data', 'after close');
  one.emit('error', Error('late serial error'));
  assert.deepEqual(caller_data, ['after close']);
  assert.deepEqual(first.terminal.messages, ['one-input']);
  assert.equal(two.closed, false);
  for(let index = 0; index < 64; index++) two.emit('data', 'partial');
  assert.deepEqual(second.terminal.messages, ['two-input']);
  two.emit('data', 'complete');
  assert.deepEqual(second.terminal.messages, ['two-input', 'two-frame-1', 'two-frame-2']);
  two.isOpen = false;
  windows.open_windows[2].close();
  two.isOpen = true;
  two.emit('open');
  assert.equal(two.closed, true);

  const third = await serial.openSerialTerminal('COM3', 9600, {
    decodeData: () => {
      windows.open_windows[3].close();
      return 'decoded after close';
    }
  });
  MockSerialPort.instances[2].emit('data', 'input');
  assert.deepEqual(third.terminal.messages, []);

  const fourth = await serial.openSerialTerminal('COM4', 9600, {
    encodeData: value => {
      windows.open_windows[4].close();
      return value;
    }
  });
  MockSerialPort.instances[3].write = data => written.push(data);
  fourth.controls.get('send-button')();
  assert.deepEqual(written, ['payload']);
  assert.equal(fourth.terminal.message_input.value, 'payload');

  let workspace = new AbortController();
  inter.execution = { signal: () => workspace.signal };
  let encoded = 0;
  const fifth = await serial.openSerialTerminal('COM5', 9600, {
    encodeData: value => { encoded++; return value; }
  });
  const port = MockSerialPort.instances[4];
  const custom_codec_samples = samples;
  const utf8 = Buffer.from('A\u00e9\u{1f642}');
  port.emit('data', utf8.subarray(0, 2));
  port.emit('data', utf8.subarray(2, 3));
  port.emit('data', utf8.subarray(3, 6));
  assert.deepEqual(fifth.terminal.messages, ['A', '\u00e9']);
  port.emit('data', utf8.subarray(6));
  assert.deepEqual(fifth.terminal.messages, ['A', '\u00e9', '\u{1f642}']);
  assert.equal(samples, custom_codec_samples);
  let select_path, language_updates = 0;
  const writes = [];
  serial.jsl.awaitResource = promise => promise;
  inter.time = { getDateTimeStr: () => 'now' };
  inter.file_system = new PRDC_JSLAB_LIB_FILE_SYSTEM(serial.jsl);
  inter.env.showSaveDialog = () => new Promise(resolve => { select_path = resolve; });
  let fallback_dialogs = 0;
  inter.env.showSaveDialogSync = () => { fallback_dialogs++; return 'fallback.log'; };
  inter.env.writeFileSync = (...args) => writes.push(args);
  fifth.terminal.getLog = () => 'serial log';
  const win = windows.open_windows[5];
  win._updateLanguage = () => { language_updates++; };
  const timers = new Map();
  let timer_id = 0;
  serial.jsl._setTimeout = callback => { timers.set(++timer_id, callback); return timer_id; };
  serial.jsl._clearTimeout = id => timers.delete(id);
  const active_save = fifth.controls.get('save-log')();
  select_path('active.log');
  await active_save;
  assert.deepEqual(writes.splice(0), [['active.log', 'serial log']]);
  const afterTurn = require('node:timers/promises').setImmediate;
  let fail_browser_save, save_signal;
  inter.env.saveLocalFile = (_target, _data, _options, signal) =>
    new Promise((_resolve, reject) => { save_signal = signal; fail_browser_save = reject; });
  const browser_save = fifth.controls.get('save-log')();
  select_path({ filePath: 'browser.log' });
  await afterTurn();
  assert.equal(typeof fail_browser_save, 'function');
  workspace.abort();
  try {
    assert.equal(await Promise.race([browser_save.then(() => true), afterTurn(false)]), true);
  } finally {
    fail_browser_save(Error('Late browser save error'));
    await browser_save;
  }
  assert.equal(save_signal?.aborted, true);
  assert.deepEqual(errors, []);
  workspace = new AbortController();
  const messages_before_clear = fifth.terminal.messages.slice();
  fifth.controls.get('send-button')();
  port.emit('data', Buffer.from('late serial data'));
  port.emit('error', Error('late serial error'));
  assert.equal(encoded, 0);
  assert.equal(fifth.terminal.message_input.value, 'payload');
  assert.deepEqual(fifth.terminal.messages, messages_before_clear);
  assert.deepEqual(errors, []);
  const saved_log = fifth.controls.get('save-log')();
  select_path('after-clear.log');
  await saved_log;
  assert.deepEqual(writes.splice(0), [['after-clear.log', 'serial log']]);
  const saving = fifth.controls.get('save-log')();
  fifth.controls.get('timestamp')();
  fifth.controls.get('autoscroll')();
  assert.equal(timers.size, 1);
  const delayed = [...timers.values()][0];
  win.close();
  assert.equal(timers.size, 0);
  delayed();
  try {
    assert.equal(await Promise.race([saving.then(() => true), afterTurn(false)]), true);
  } finally {
    select_path(false);
    await saving;
  }
  await afterTurn();
  assert.equal(fallback_dialogs, 0);
  assert.deepEqual(writes, []);
  assert.equal(language_updates, 0);
}, { tags: ['unit', 'serial'] });

tests.add('Serial choosers settle as cancelled when closed during layout', async function(assert) {
  const { serial } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
  const { inter } = serial.jsl;
  MockSerialPort._list_result = [{ path: 'COM1', friendlyName: 'Test' }];
  inter.lang = { currentString: () => 'Serial' };
  inter.windows = {
    open_windows: {},
    async openWindowBlank() {
      const body = {};
      Object.defineProperty(body, 'offsetHeight', { get: () => { throw Error('Window is closed'); } });
      this.open_windows[1] = { addUI() {}, _updateLanguage() {} };
      return { wid: 1, setTitle() {}, setSize() {}, document: { body } };
    },
    _isWindowCurrent(wid, win) { return this.open_windows[wid] === win; }
  };
  inter.non_blocking = { async waitMSeconds() { delete inter.windows.open_windows[1]; } };

  assert.equal(await serial.chooseSerialPort(), false);
  assert.deepEqual(await serial.chooseSerialOptions(), [false, false]);
}, { tags: ['unit', 'serial'] });

tests.add('workspace clear retires serial choosers during discovery or authorization', async function(assert) {
  const afterTurn = require('node:timers/promises').setImmediate;
  for(const method of ['chooseSerialPort', 'chooseSerialOptions']) {
    for(const pending_operation of ['list', 'authorize']) {
      const { serial } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
      const workspace = new AbortController();
      const { inter } = serial.jsl;
      inter.execution = { signal: () => workspace.signal };
      inter.windows = { openWindowBlank() { assert.fail('A retired chooser opened a window'); } };
      let finish, started;
      let lists = 0, requests = 0;
      const entered = new Promise(resolve => { started = resolve; });
      const delay = new Promise(resolve => { finish = resolve; });
      serial.listSerialPorts = () => {
        lists++;
        if(pending_operation !== 'list') return [];
        started();
        return delay;
      };
      serial.requestSerialPort = () => {
        requests++;
        started();
        return delay;
      };
      const choosing = serial[method]();
      const result = choosing.catch(error => error.message);
      await entered;
      workspace.abort();
      const fallback = method === 'chooseSerialPort' ? false : [false, false];
      try {
        assert.deepEqual(await Promise.race([result, afterTurn('pending')]), fallback);
      } finally {
        finish(pending_operation === 'list' ? [] : {});
        await result;
      }
      assert.equal(lists, 1);
      assert.equal(requests, pending_operation === 'list' ? 0 : 1);
      assert.deepEqual(await result, fallback);
    }
  }
}, { tags: ['unit', 'serial'] });

tests.add('workspace clear retires a serial chooser while its window loads', async function(assert) {
  for(const [method, fallback] of [['chooseSerialPort', false], ['chooseSerialOptions', [false, false]]]) {
    const { serial } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
    const { jsl } = serial;
    const { inter } = jsl;
    const workspace = new AbortController();
    const windows = inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
    inter.execution = { signal: () => workspace.signal };
    inter.lang = { string: String };
    jsl.awaitResource = promise => promise;
    serial.listSerialPorts = async () => [{ path: 'COM1', friendlyName: 'Test' }];
    let starting, finish;
    const started = new Promise(resolve => { starting = resolve; });
    const loading = new Promise(resolve => { finish = resolve; });
    const closed = [];
    Object.assign(inter.env, {
      pathIsAbsolute: () => false,
      checkFile: () => true,
      openWindow(wid) {
        starting(wid);
        return [{ get document() { assert.fail('A retired chooser touched its document'); } }, loading];
      },
      closeWindow(wid) {
        closed.push(wid);
        windows._closedWindow(wid);
      }
    });
    const choosing = serial[method]();
    const wid = await started;
    workspace.abort();
    try {
      assert.deepEqual(await choosing, fallback);
      assert.deepEqual(closed, [wid]);
      assert.deepEqual(windows.open_windows, {});
    } finally {
      finish();
    }
  }
}, { tags: ['unit', 'serial'] });

tests.add('serial chooser cancellation ignores clicks and selections from a cleared workspace', async function(assert) {
  const afterTurn = require('node:timers/promises').setImmediate;
  for(const [method, reason] of ['chooseSerialPort', 'chooseSerialOptions']
      .flatMap(method => ['layout', 'workspace', 'window', 'closing', 'selected'].map(reason => [method, reason]))) {
    const { serial } = PRDC_JSLAB_SANDBOX_TESTS_SERIAL_DEVICE_TEST_HELPER.createSerialHarness();
    const { inter } = serial.jsl;
    const workspace = new AbortController();
    const closed = new AbortController();
    const during_layout = reason === 'layout';
    const selecting = reason === 'closing' || reason === 'selected';
    let click, finish_close, closes = 0, close_notifications = 0;
    const element = {
      addEventListener(_event, callback) { click = callback; },
      getAttribute() {
        assert.ok(selecting && !workspace.signal.aborted);
        return 'COM1';
      }
    };
    const win = { _updateLanguage() {}, addUI() {}, _closedSignal: () => closed.signal };
    const context = {
      wid: 1, setTitle() {}, setSize() {}, close: () => windows.closeWindow(1),
      document: {
        body: { offsetHeight: 100 },
        querySelectorAll: () => [element],
        getElementById: id => {
          if(id === 'choose') return element;
          assert.ok(selecting && !workspace.signal.aborted);
          return { value: id === 'port' ? 'COM1' : '115200' };
        }
      }
    };
    const windows = inter.windows = {
      open_windows: { 1: win }, openWindowBlank: async () => context,
      _isWindowCurrent(wid, owner) { return this.open_windows[wid] === owner; },
      closeWindow(wid) {
        closes++;
        delete this.open_windows[wid];
        closed.abort();
        win.onClosed?.();
        if(selecting) return new Promise(resolve => { finish_close = resolve; });
      }
    };
    inter.execution = { signal: () => workspace.signal };
    inter.lang = { currentString: String };
    let finish_layout;
    inter.non_blocking = {
      waitMSeconds: () => during_layout ? new Promise(resolve => { finish_layout = resolve; }) : Promise.resolve()
    };
    serial.listSerialPorts = async () => [{ path: 'COM1', friendlyName: 'Test' }];
    const choosing = serial[method]();
    await afterTurn();
    assert.equal(typeof click, during_layout ? 'undefined' : 'function');
    if(reason === 'window') {
      win.onClosed = () => { close_notifications++; };
      windows.closeWindow(1);
    } else if(selecting) {
      click();
      await afterTurn();
      assert.equal(typeof finish_close, 'function');
      if(reason === 'closing') workspace.abort();
      finish_close();
    } else {
      workspace.abort();
    }
    const selected = reason === 'selected';
    const expected = method === 'chooseSerialPort' ? (selected ? 'COM1' : false)
      : (selected ? ['COM1', 115200] : [false, false]);
    assert.deepEqual(await Promise.race([choosing, afterTurn('pending')]), expected);
    finish_layout?.();
    await afterTurn();
    click?.call(element);
    assert.equal(closes, 1);
    assert.equal(close_notifications, reason === 'window' ? 1 : 0);
  }
}, { tags: ['unit', 'serial'] });

exports.MODULE_TESTS = tests;
