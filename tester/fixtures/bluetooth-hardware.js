/**
 * @file Isolated Bluetooth peripheral for visible device scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');

const control_channel = 'JSLAB_DESKTOP_GUI_TEST_BLUETOOTH';
const address = 'AA:BB:CC:DD:EE:FF';
const name = 'JSLAB Test Sensor';
const service_uuid = '0000180f-0000-1000-8000-00805f9b34fb';
const advertisement = { Address: address, LocalName: name, RSSI: -54,
  ServiceUUIDs: [service_uuid], Sections: [{ Type: 255, Data: [1, 2] }] };
const native_id = address.toLowerCase().replaceAll(':', '-');

/**
 * Supplies the Chromium chooser event and WinRT advertisement subprocess output.
 * @param {Object} ipcMain Electron IPC in the isolated test host.
 * @returns {void}
 */
function installBluetoothHardwareHost(ipcMain) {
  const child_process = require('node:child_process');
  let session;
  ipcMain.handle(control_channel, (event, action, key) => {
    const sender = event.sender;
    const page = new URL(sender.getURL()).pathname;
    if(event.senderFrame !== sender.mainFrame) throw Error('Expected a Bluetooth test window');
    if(page.endsWith('/main.html')) {
      if(action === 'start') {
        if(session) throw Error('A Bluetooth peripheral fixture is already active');
        const execFile = child_process.execFile;
        session = { key, execFile, choosers: 0, selections: [], scans: [] };
        child_process.execFile = function(file, args, options, callback) {
          if(args?.[2] === '-EncodedCommand' && typeof args[3] === 'string' && /\\powershell\.exe$/i.test(file) &&
            Buffer.from(args[3], 'base64').toString('utf16le').includes('[JSLABBluetoothAdvertisements]::Scan(')) {
            session.scans.push(options.signal);
            const observed = { ...advertisement, Address: address.toLowerCase().replaceAll(':', '') };
            queueMicrotask(() => callback(null, JSON.stringify([observed, { Address: 'deadbeef1234', RSSI: -30 }])));
            return;
          }
          return Reflect.apply(execFile, this, arguments);
        };
        return;
      }
      if(action === 'stop' && session?.key === key) {
        child_process.execFile = session.execFile;
        session = undefined;
      }
      return;
    }
    if(!page.endsWith('/sandbox.html') || session?.key !== key) {
      throw Error('Expected the isolated Bluetooth workspace');
    }
    if(action === 'status') {
      return { choosers: session.choosers, selections: session.selections,
        scans: session.scans.map(signal => ({ aborted: signal.aborted })),
        listeners: sender.listenerCount('select-bluetooth-device') };
    }
    if(action !== 'choose') throw Error('Unknown Bluetooth fixture action');
    return new Promise((resolve, reject) => {
      const active = session;
      active.choosers++;
      const select = id => {
        active.selections.push(id);
        resolve(id);
      };
      const emit = devices => sender.emit('select-bluetooth-device', { preventDefault() {} }, devices, select);
      if(!emit([{ deviceId: native_id, deviceName: name }])) {
        reject(Error('The application did not attach its device chooser'));
        return;
      }
      emit([{ deviceId: native_id }, { deviceId: 'test-opaque-id', deviceName: 'Other' }]);
    });
  });
}

/**
 * Installs the test peripheral at the real application's hardware boundary.
 * @param {Object} app Visible GUI clients.
 * @param {Function} restore Registers cleanup.
 * @returns {Promise<Object>} Workspace fixture and expected device metadata.
 */
async function installBluetoothHardware({ main }, restore) {
  const key = 'jslab-test-bluetooth-' + randomUUID();
  const desktop = Boolean(globalThis.gui_desktop);
  const renderer = globalThis.gui_desktop?.sandbox || main;
  const data = { address, name, service_uuid, advertisement: desktop && process.platform === 'win32' ? advertisement : null,
    id: desktop ? native_id : 'test-ble-peripheral', desktop };
  const native = action => main.evaluate((action, key, channel) =>
    require('electron').ipcRenderer.invoke(channel, action, key), action, key, control_channel);
  restore(async () => {
    try {
      await renderer.evaluate(key => globalThis[Symbol.for(key)]?.(), key);
    } finally {
      if(desktop) await native('stop');
    }
  });
  if(desktop) await native('start');
  await renderer.evaluate((key, data, control_channel) => {
    const slot = Symbol.for(key);
    const host_navigator = globalThis.navigator || Object.getOwnPropertyDescriptor(jsl.inter.env, 'navigator').value;
    const previous = Object.getOwnPropertyDescriptor(host_navigator, 'bluetooth');
    const channel = new BroadcastChannel(key);
    const status = { connects: 0, disconnects: 0, starts: 0, stops: 0, writes: [], requests: [], notifications: 0 };
    const peripheral = Object.assign(new EventTarget(), { id: data.id, name: data.name });
    const uuid = short => '0000' + short.toString(16) + '-0000-1000-8000-00805f9b34fb';
    const characteristic = Object.assign(new EventTarget(), {
      uuid: uuid(0x2a19),
      value: new DataView(new Uint8Array([99, 5, 8, 12]).buffer, 1, 2),
      properties: { write: true, writeWithoutResponse: true, notify: true },
      async readValue() { return this.value; },
      async writeValueWithResponse(value) { status.writes.push(['with', ...value]); },
      async writeValueWithoutResponse(value) { status.writes.push(['without', ...value]); },
      async startNotifications() { status.starts++; },
      async stopNotifications() { status.stops++; },
      async getDescriptor(id) {
        if(id === 0x2902) throw Error('Descriptor access denied by the peripheral');
        if(id !== 0x2901) throw Error('Unexpected descriptor selector');
        return { uuid: uuid(id), readValue: async () => characteristic.value,
          writeValue: async value => { status.writes.push(['descriptor', ...value]); } };
      }
    });
    const service = { uuid: data.service_uuid, async getCharacteristic(id) {
      if(id !== 0x2a19) throw Error('Unexpected characteristic selector');
      return characteristic;
    } };
    const createServer = () => ({
      connected: false,
      async connect() { status.connects++; this.connected = true; return this; },
      async getPrimaryServices() { return [service]; },
      async getPrimaryService(id) {
        if(id !== 0x180f && id !== service.uuid) throw Error('Unexpected service selector');
        return service;
      },
      disconnect() { status.disconnects++; this.connected = false; }
    });
    peripheral.gatt = createServer();
    const devices = [peripheral, Object.assign(new EventTarget(), { id: 'test-opaque-id', name: 'Other', gatt: createServer() })];
    globalThis[slot] = () => {
      channel.close();
      if(previous) Object.defineProperty(host_navigator, 'bluetooth', previous);
      else delete host_navigator.bluetooth;
      delete globalThis[slot];
    };
    Object.defineProperty(host_navigator, 'bluetooth', { configurable: true, value: {
      async getDevices() { return devices; },
      async requestDevice(options) {
        status.requests.push(options);
        if(data.desktop) {
          const { ipcRenderer } = require('electron');
          const id = await ipcRenderer.invoke(control_channel, 'choose', key);
          if(!id) throw new DOMException('No peripheral selected', 'NotFoundError');
          const selected = devices.find(device => device.id === id);
          if(!selected) throw new DOMException('Unexpected peripheral selected', 'NotFoundError');
          return selected;
        }
        return peripheral;
      }
    } });
    channel.onmessage = async ({ data: request }) => {
      if(request.operation === 'notify') {
        characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
        status.notifications++;
      }
      if(request.operation === 'disconnect') {
        peripheral.gatt.connected = false;
        peripheral.dispatchEvent(new Event('gattserverdisconnected'));
      }
      const snapshot = request.operation === 'native-status' ?
        await require('electron').ipcRenderer.invoke(control_channel, 'status', key) : status;
      channel.postMessage({ reply: request.id, status: snapshot });
    };
  }, key, data, control_channel);
  return { run: withBluetoothHardware, args: [key, data] };
}

/**
 * Lets the Command Window scenario send external peripheral events and inspect the radio.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario function.
 * @param {string} key Fixture channel.
 * @param {Object} data Expected device metadata.
 * @returns {Promise<void>} Scenario completion.
 */
const withBluetoothHardware = async function(assert, run, key, data) {
  const channel = new BroadcastChannel(key);
  const replies = new Map();
  let sequence = 0;
  channel.onmessage = ({ data }) => {
    replies.get(data.reply)?.(data.status);
    replies.delete(data.reply);
  };
  const request = operation => new jsl._Promise(resolve => {
    const id = ++sequence;
    replies.set(id, resolve);
    channel.postMessage({ id, operation });
  });
  try {
    await run(assert, { ...data,
      status: () => request('status'), nativeStatus: () => request('native-status'),
      notify: () => request('notify'), disconnect: () => request('disconnect')
    });
  } finally {
    channel.close();
  }
};

exports.installBluetoothHardware = installBluetoothHardware;
exports.installBluetoothHardwareHost = installBluetoothHardwareHost;
