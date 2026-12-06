/**
 * @file External serial hardware for scenarios using the real desktop and Web adapters
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/**
 * Registers emergency hardware release before the isolated workspace uses the fixture.
 * @param {Object} app Isolated application.
 * @param {Function} restore Registers fallback cleanup.
 * @returns {Object} Workspace fixture.
 */
function installSerialHardware(app, restore) {
  const key = 'jslab-test-serial-' + randomUUID();
  restore(() => PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
    'await globalThis[' + JSON.stringify(key) + ']?.();', key + '-restored'));
  return { run: withSerialHardware, args: [key] };
}

/**
 * Supplies port discovery and I/O at the hardware boundary of JSLAB's actual adapters.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario body.
 * @param {string} key Recovery key and unique native device name.
 * @param {...*} args Additional scenario inputs.
 * @returns {Promise<void>} Scenario completion.
 */
const withSerialHardware = async function(assert, run, key, ...args) {
  const { env } = jsl.inter;
  const SerialPort = Object.getOwnPropertyDescriptor(env, 'SerialPort').value;
  const native = typeof env.serial_port_error_monitor === 'symbol';
  const ids = [
    { vendorId: '0483', productId: '5740' },
    { vendorId: '1A86', productId: '7523' }
  ];
  const opened = [], closing = [], closed = [], writes = [], writers = [], signals = [], write_aborts = [], closed_with_writer = [];
  const receivers = new Map();
  const receive = (device, bytes) => {
    const deliver = receivers.get(native ? device.path : device.vendorId);
    if(!deliver) return false;
    deliver(bytes);
    return true;
  };
  const discovery = { lists: 0, requests: 0 };
  let setBrowserDevices, disconnectBrowserDevice, replaceBrowserReader;
  let restore, restore_opening, gate, release, opening_error, control_error, pending_discovery, finish_discovery, finish_write;
  let close_gate, release_close;
  let next_write;
  const pauseOpen = () => { gate = new jsl._Promise(resolve => { release = resolve; }); };
  const resumeOpen = () => { release?.(); gate = undefined; };
  const pauseClose = () => { close_gate = new jsl._Promise(resolve => { release_close = resolve; }); };
  const resumeClose = () => { release_close?.(); close_gate = undefined; };
  const beginClose = async device => {
    closing.push(device);
    await close_gate;
  };
  const failNextOpen = message => { opening_error = Error(message); };
  const failNextControl = message => { control_error = Error(message); };
  const holdNextWrite = () => {
    next_write = new jsl._Promise(resolve => { finish_write = resolve; });
  };
  const releaseWrite = message => finish_write?.(message);
  const recordWrite = async (device, bytes, signal) => {
    writers.push(device);
    writes.push(Array.from(bytes));
    const pending = next_write;
    next_write = undefined;
    let failure;
    if(pending && signal) {
      let abort;
      try {
        const interrupted = new jsl._Promise((_resolve, reject) => {
          abort = () => {
            write_aborts.push(device);
            reject(signal.reason);
          };
          if(signal.aborted) abort();
          else signal.addEventListener('abort', abort, { once: true });
        });
        failure = await jsl._Promise.race([pending, interrupted]);
      } finally {
        signal.removeEventListener('abort', abort);
      }
    } else {
      failure = await pending;
    }
    if(failure) throw Error(failure);
  };
  const watchNextOpening = () => {
    const prototype = SerialPort.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'opening');
    let reads = 0;
    restore_opening = () => {
      if(descriptor) Object.defineProperty(prototype, 'opening', descriptor);
      else delete prototype.opening;
      restore_opening = undefined;
    };
    Object.defineProperty(prototype, 'opening', { configurable: true, set(operation) {
      restore_opening();
      let failure;
      this.on('error', error => { failure = error; });
      Object.defineProperty(this, 'opening', { configurable: true, value: {
        get then() {
          reads++;
          return (resolve, reject) => operation.then(value => failure ? reject(failure) : resolve(value), reject);
        }
      } });
    } });
    return () => reads;
  };
  const pauseDiscovery = phase => {
    pending_discovery = { phase, ready: new jsl._Promise(resolve => { finish_discovery = resolve; }) };
  };
  const resumeDiscovery = () => { finish_discovery?.(); pending_discovery = undefined; };
  const listDevices = async read => {
    discovery.lists++;
    const pending = pending_discovery;
    if(pending?.phase === 'authorize') return [];
    if(pending?.phase === 'list') await pending.ready;
    return read();
  };
  const beginOpen = async options => {
    opened.push(options);
    await gate;
    if(opening_error) {
      const failure = opening_error;
      opening_error = undefined;
      throw failure;
    }
  };
  const connect_options = {};
  const cleanup = async () => {
    resumeOpen();
    resumeClose();
    resumeDiscovery();
    releaseWrite();
    restore_opening?.();
    await restore?.();
    delete globalThis[key];
  };
  globalThis[key] = cleanup;
  try {
    if(native) {
      const { SerialPortMock } = require('serialport');
      const binding = SerialPortMock.binding;
      const devices = ids.map((info, index) => ({ ...info, path: key + '-' + index }));
      const paths = new Set(devices.map(device => device.path));
      const descriptor = Object.getOwnPropertyDescriptor(SerialPort, 'list');
      const driver = SerialPort.binding;
      const original_open = Object.getOwnPropertyDescriptor(driver, 'open');
      for(const { path, vendorId, productId } of devices) binding.createPort(path, { vendorId, productId });
      restore = () => {
        Object.defineProperty(SerialPort, 'list', descriptor);
        Object.defineProperty(driver, 'open', original_open);
        binding.reset();
      };
      Object.defineProperty(SerialPort, 'list', { ...descriptor, value: () => listDevices(() => binding.list()) });
      connect_options.binding = {
        ...binding,
        async open(options) {
          await beginOpen(options);
          const port = await binding.open(options);
          const close = port.close.bind(port), write = port.write.bind(port), set = port.set.bind(port);
          receivers.set(options.path, bytes => port.emitData(Buffer.from(bytes)));
          port.close = async () => {
            await beginClose(options.path);
            await close();
            receivers.delete(options.path);
            closed.push(options.path);
          };
          port.write = async bytes => {
            await recordWrite(options.path, bytes);
            return write(bytes);
          };
          port.set = async flags => {
            signals.push(flags);
            if(control_error) {
              const failure = control_error;
              control_error = undefined;
              throw failure;
            }
            return set(flags);
          };
          return port;
        }
      };
      Object.defineProperty(driver, 'open', { ...original_open, value(options) {
        return paths.has(options.path) ? connect_options.binding.open(options) : original_open.value.call(this, options);
      } });
    } else {
      const { context } = env;
      const { EventTarget, Event, ReadableStream, WritableStream } = context;
      const needs_navigator = !context.navigator;
      const browser_navigator = context.navigator || env.navigator;
      const navigator_descriptor = Object.getOwnPropertyDescriptor(context, 'navigator');
      const descriptor = Object.getOwnPropertyDescriptor(browser_navigator, 'serial');
      class FixtureSerialPort extends EventTarget {
        constructor(info) {
          super();
          this.info = info;
        }
        getInfo() {
          const { vendorId, productId } = this.reported_info || this.info;
          return { usbVendorId: parseInt(vendorId, 16), usbProductId: parseInt(productId, 16) };
        }
        async open(options) {
          await beginOpen(options);
          this.openReadable();
          this.writable = new WritableStream({ write: (bytes, controller) => recordWrite(this.info.vendorId, bytes, controller.signal) });
        }
        openReadable() {
          this.readable = new ReadableStream({
            start: controller => {
              this.read_controller = controller;
              receivers.set(this.info.vendorId, bytes => controller.enqueue(Uint8Array.from(bytes)));
            },
            cancel: () => receivers.delete(this.info.vendorId)
          });
        }
        async close() {
          await beginClose(this.info.vendorId);
          receivers.delete(this.info.vendorId);
          if(this.writable?.locked) closed_with_writer.push(this.info.vendorId);
          this.readable = null;
          this.writable = null;
          closed.push(this.info.vendorId);
        }
      }
      const devices = ids.map(info => new FixtureSerialPort(info));
      let available = devices;
      setBrowserDevices = (indices, match_usb_ids = false) => {
        available = indices.map(index => devices[index]);
        devices[1].reported_info = match_usb_ids ? devices[0].info : undefined;
      };
      disconnectBrowserDevice = index => {
        const device = devices[index];
        available = available.filter(port => port !== device);
        device.dispatchEvent(new Event('disconnect'));
      };
      replaceBrowserReader = (index, error) => {
        const device = devices[index];
        const failed = device.read_controller;
        device.openReadable();
        failed.error(error);
        return () => {
          device.read_controller.close();
          receivers.delete(device.info.vendorId);
        };
      };
      restore = async () => {
        if(descriptor) Object.defineProperty(browser_navigator, 'serial', descriptor);
        else delete browser_navigator.serial;
        try {
          await SerialPort.list();
        } finally {
          if(needs_navigator) {
            if(navigator_descriptor) Object.defineProperty(context, 'navigator', navigator_descriptor);
            else delete context.navigator;
          }
        }
      };
      if(needs_navigator) Object.defineProperty(context, 'navigator', { configurable: true, value: browser_navigator });
      Object.defineProperty(browser_navigator, 'serial', { configurable: true, value: {
        getPorts: () => listDevices(() => available),
        async requestPort() {
          discovery.requests++;
          await pending_discovery?.ready;
          return devices[0];
        }
      } });
    }
    await run(assert, {
      opened, closing, closed, writes, writers, signals, write_aborts, closed_with_writer,
      pauseOpen, resumeOpen, pauseClose, resumeClose, failNextOpen, failNextControl, connect_options, native,
      discovery, pauseDiscovery, resumeDiscovery, setBrowserDevices, disconnectBrowserDevice, replaceBrowserReader,
      receive, watchNextOpening, holdNextWrite, releaseWrite
    }, ...args);
  } finally {
    await cleanup();
  }
};

exports.installSerialHardware = installSerialHardware;

/**
 * Keeps the hardware fixture alive while the runner drives a visible serial window.
 * @param {Object} assert Runner assertions.
 * @param {Object} fixture Installed serial hardware fixture.
 * @param {Function} action Scenario using the serial window and hardware controls.
 * @param {number} [merge_interval_ms] Test receive interval for keeping long runs in one log entry.
 * @returns {Promise<void>} Completion of the scenario and resource cleanup.
 */
async function withSerialTerminal(assert, fixture, action, merge_interval_ms = null) {
  const command = PRDC_JSLAB_GUI_TESTER;
  const { main } = gui_test_app;
  const key = fixture.args[0] + '-terminal';
  const marker = key + ':';
  const title = 'JSLAB serial terminal test';
  const session = command.runWorkspaceTest({
    name: 'keep the real serial terminal connected',
    workspace_fixture: fixture,
    detached: true,
    timeout_ms: 65000,
    fun: async function(assert, hardware, key, marker, title, merge_interval_ms) {
      const [device] = await listSerialPorts();
      const context = await openSerialTerminal(device.path, 9600);
      const win = context.getWindow();
      const state = globalThis[key] = { hardware, device, done: false };
      try {
        if(merge_interval_ms !== null) context.terminal.message_merge_interval_ms = merge_interval_ms;
        win.dom.title = title;
        await win.setTitle(title);
        await assert.waitFor(() => hardware.receive(device, new TextEncoder().encode('serial receiver online')),
          'the terminal starts receiving');
        disp(marker + win.wid);
        await assert.waitFor(() => state.done, 'the runner finishes with the terminal', 50000);
      } finally {
        try {
          if(getWindow(win.wid)) await closeWindow(win.wid);
        } finally {
          delete globalThis[key];
        }
      }
    }
  }, assert, key, marker, title, merge_interval_ms);
  const ready = main.waitFor(marker => {
    for(const row of document.querySelectorAll('#command-window-messages .data-in')) {
      const start = row.textContent.indexOf(marker);
      if(start >= 0) return Number(row.textContent.slice(start + marker.length));
    }
  }, 'the serial window connects to the fixture device', 20000, marker);
  try {
    const wid = await Promise.race([ready, session.then(() => assert.fail('The serial workspace ended before it was ready'))]);
    await command.withManagedWindow(wid, title, surface => action(surface, {
      receive: (text, repeat = 1) => command.runWorkspaceTest({
        name: 'deliver real bytes at the serial boundary',
        fun: function(assert, key, text, repeat) {
          const { hardware, device } = globalThis[key];
          assert.equal(hardware.receive(device, new TextEncoder().encode(text.repeat(repeat))), true);
        }
      }, assert, key, text, repeat),
      writes: count => command.runWorkspaceTest({
        name: 'read bytes written to the serial hardware',
        return_value: true,
        fun: async function(assert, key, count) {
          const { hardware } = globalThis[key];
          await assert.waitFor(() => hardware.writes.length >= count, 'the requested bytes reach the device');
          return hardware.writes.map(bytes => new TextDecoder().decode(Uint8Array.from(bytes)));
        }
      }, assert, key, count)
    }));
  } finally {
    try {
      await command.runCommand(main, 'if(globalThis[' + JSON.stringify(key) + ']) globalThis[' + JSON.stringify(key) + '].done = true;',
        key + '-finished');
    } finally {
      await session;
    }
  }
}

exports.withSerialTerminal = withSerialTerminal;
