/**
 * @file JSLAB library device submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */


var { PRDC_JSLAB_DEVICE_GAMEPAD } = require('./device-gamepad');
const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

/**
 * Class for JSLAB device submodule.
 */
class PRDC_JSLAB_LIB_DEVICE {

  /**
   * Reads and draws an audio sample in the realm that owns the analyser and canvas.
   * @param {AnalyserNode} analyser Audio analyser.
   * @param {Uint8Array} data Reusable sample buffer.
   * @param {CanvasRenderingContext2D} context Canvas drawing context.
   * @param {number} width Canvas width.
   * @param {number} height Canvas height.
   * @returns {void}
   */
  static drawAudioWaveform(analyser, data, context, width, height) {
    analyser.getByteTimeDomainData(data);
    context.clearRect(0, 0, width, height);
    context.beginPath();
    const step = width / data.length;
    context.moveTo(0, data[0] * height / 256);
    for(let index = 1; index < data.length; index++) {
      context.lineTo(step * index, data[index] * height / 256);
    }
    context.lineTo(width, height / 2);
    context.stroke();
  }

  /**
   * Constructs a device submodule object with access to JSLAB's device functions.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
    this._ble_connections = new WeakMap();
    this._ble_characteristics = new WeakMap();
    this._ble_descriptors = new WeakSet();
    this._ble_devices = new Map();

    this._camera_resolutions = [
      { "label": "4K (UHD)", "width": 3840, "height": 2160, "ratio": "16:9" },
      { "label": "1080p (FHD)", "width": 1920, "height": 1080, "ratio": "16:9" },
      { "label": "720p (HD)", "width": 1280, "height": 720, "ratio": "16:9" },
      { "label": "480p (VGA)", "width": 640, "height": 480, "ratio": "4:3" },
      { "label": "360p (nHD)", "width": 640, "height": 360, " ratio": "16:9" },
      { "label": "240p (QVGA)", "width": 320, "height": 240, "ratio": "4:3" },
      { "label": "144p (QCIF)", "width": 176, "height": 144, "ratio": "4:3" },
    ];
  }

  /**
   * Lists nearby devices in Electron or devices already granted to the browser.
   * @param {number|Object} [options] Scan duration in seconds or options with Timeout and Services.
   * @returns {Promise<Object>} Device table with names, identifiers, RSSI, and desktop addresses and advertisements when available.
   */
  async blelist(options = {}) {
    if(typeof options === 'number') options = { Timeout: options };
    const { env, execution, table } = this.jsl.inter;
    const bluetooth = env.requestBluetooth ? undefined : this._bluetooth();
    const { request, timeout } = this._bluetoothOptions(options, true);
    const signal = execution?.signal();
    signal?.throwIfAborted();
    if(!env.requestBluetooth && typeof bluetooth.getDevices !== 'function') {
      throw new Error(/* lang-fixed */ 'This browser does not expose its granted Bluetooth devices.');
    }
    const devices = env.requestBluetooth ? await env.requestBluetooth(undefined, request, timeout, signal) :
      (await bluetooth.getDevices()).map(device => ({ Name: device.name ?? '', Id: device.id }));
    signal?.throwIfAborted();
    const desktop = ['win32', 'darwin', 'linux'].includes(env.platform);
    const rows = devices.map(device => {
      const row = { Name: device.Name, Id: device.Id, RSSI: device.RSSI ?? NaN };
      if(desktop) {
        row.Address = device.Address ?? '';
        row.Advertisement = device.Advertisement ?? null;
      }
      return row;
    });
    return table.struct2table(rows, { VariableNames: desktop ? ['Name', 'Id', 'RSSI', 'Address', 'Advertisement'] : ['Name', 'Id', 'RSSI'] });
  }

  /**
   * Connects to a Bluetooth Low Energy device and discovers authorized services.
   * @param {string} [identifier] Device ID, name or desktop address. Omit to open the browser chooser.
   * @param {Object} [options] Timeout in seconds and Services to authorize.
   * @returns {Promise<Object>} Connection with its name, ID, services and disconnect method.
   */
  async ble(identifier, options = {}) {
    const { env, execution } = this.jsl.inter;
    const bluetooth = env.requestBluetooth ? undefined : this._bluetooth();
    if(identifier !== undefined && (typeof identifier !== 'string' || !identifier.length)) {
      throw new TypeError(/* lang-fixed */ 'Specify the Bluetooth device ID or name.');
    }
    const { request, timeout } = this._bluetoothOptions(options);
    const signal = execution?.signal();
    signal?.throwIfAborted();
    let device;
    if(env.requestBluetooth) {
      device = await env.requestBluetooth(identifier ?? null, request, timeout, signal);
    } else if(identifier === undefined) {
      device = await bluetooth.requestDevice(request);
    } else {
      const devices = typeof bluetooth.getDevices === 'function' ? await bluetooth.getDevices() : [];
      device = devices.find(entry => entry.id === identifier);
      if(!device) {
        const matching_names = devices.filter(entry => entry.name === identifier);
        if(matching_names.length > 1) throw new Error(/* lang-fixed */ 'More than one Bluetooth device has that name. Use its Id.');
        device = matching_names[0] ?? await bluetooth.requestDevice({ ...request, acceptAllDevices: false,
          filters: [{ name: identifier }] });
      }
    }
    signal?.throwIfAborted();
    if(!device?.gatt) throw new Error(/* lang-fixed */ 'The selected Bluetooth device has no GATT interface.');
    const existing = this._ble_devices.get(device.id);
    if(existing) {
      if(existing.closed) throw new Error(/* lang-fixed */ 'The Bluetooth device is still disconnecting.');
      return existing.ready;
    }

    const state = { server: device.gatt, channels: new Map(), closed: false, connecting: true };
    const connection = {
      Name: device.name ?? '',
      Id: device.id,
      Services: [],
      get Connected() { return !state.closed && state.server.connected; },
      disconnect: () => close()
    };
    const close = () => {
      if(state.closed) return;
      state.closed = true;
      device.removeEventListener('gattserverdisconnected', close);
      for(const channel of state.channels.values()) channel.release();
      state.channels.clear();
      if(!state.connecting) this._ble_devices.delete(device.id);
      release();
      if(state.server.connected || state.connecting) state.server.disconnect();
    };
    const release = this.jsl.addForCleanup(connection, close);
    device.addEventListener('gattserverdisconnected', close);
    this._ble_connections.set(connection, state);
    this._ble_devices.set(device.id, state);
    state.ready = (async () => {
      try {
        await state.server.connect();
        if(state.closed) {
          state.server.disconnect();
          throw new Error(/* lang-fixed */ 'The Bluetooth connection was closed.');
        }
        signal?.throwIfAborted();
        const services = env.bluetoothServices ? await env.bluetoothServices(state.server) :
          (await state.server.getPrimaryServices()).map(service => ({ UUID: service.uuid }));
        if(state.closed) throw new Error(/* lang-fixed */ 'The Bluetooth connection was closed.');
        signal?.throwIfAborted();
        connection.Services = services;
        return connection;
      } catch(error) {
        close();
        throw error;
      } finally {
        state.connecting = false;
        if(state.closed) this._ble_devices.delete(device.id);
      }
    })();
    return state.ready;
  }

  /**
   * Resolves a service characteristic and its read, write and notification methods.
   * @param {Object} connection Active connection returned by ble.
   * @param {string|number} service_id Service UUID or assigned Bluetooth name.
   * @param {string|number} characteristic_id Characteristic UUID or assigned Bluetooth name.
   * @returns {Promise<Object>} Characteristic handle.
   */
  async characteristic(connection, service_id, characteristic_id) {
    const state = this._ble_connections.get(connection);
    const ensureConnected = () => {
      if(!state || state.closed || !state.server.connected) throw new Error(/* lang-fixed */ 'The Bluetooth connection is closed.');
    };
    ensureConnected();
    const service = await state.server.getPrimaryService(this._bluetoothUuid(service_id));
    const native = await service.getCharacteristic(this._bluetoothUuid(characteristic_id));
    ensureConnected();
    const key = service.uuid + '/' + native.uuid;
    if(state.channels.has(key)) return state.channels.get(key).handle;
    const bytes = value => ArrayBuffer.isView(value) ?
      new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice() :
      this.jsl.inter.env.bluetoothBytes(value);
    let callback, subscribed = false, queue = Promise.resolve();
    const receive = event => {
      const listener = callback;
      const value = event.target.value;
      if(!listener || !value || state.closed) return;
      const packet = bytes(value);
      Promise.resolve().then(() => {
        if(callback === listener && !state.closed) return listener(packet);
      }).catch(error => this.jsl._console?.error?.(error));
    };
    const release = () => {
      callback = undefined;
      native.removeEventListener('characteristicvaluechanged', receive);
      subscribed = false;
    };
    const schedule = operation => {
      const pending = queue.then(operation);
      queue = pending.catch(() => {});
      return pending;
    };
    const handle = {
      UUID: native.uuid,
      ServiceUUID: service.uuid,
      read: async () => {
        ensureConnected();
        return bytes(await native.readValue());
      },
      write: async (value, mode) => {
        ensureConnected();
        const selected = mode ?? (native.properties.write ? 'withresponse' : 'withoutresponse');
        if(!['withresponse', 'withoutresponse'].includes(selected)) {
          throw new RangeError(/* lang-fixed */ 'Use withresponse or withoutresponse for Bluetooth writes.');
        }
        value = this._bluetoothWriteBytes(value);
        if(selected === 'withresponse' && native.properties.write) return native.writeValueWithResponse(value);
        if(!native.properties.writeWithoutResponse || selected === 'withresponse') {
          throw new Error(/* lang-fixed */ 'The characteristic does not support the requested write mode.');
        }
        return native.writeValueWithoutResponse(value);
      },
      subscribe: listener => schedule(async () => {
        ensureConnected();
        if(typeof listener !== 'function') throw new TypeError(/* lang-fixed */ 'A Bluetooth notification callback is required.');
        callback = this.jsl.inter.execution?.wrap(listener) ?? listener;
        native.addEventListener('characteristicvaluechanged', receive);
        if(subscribed) return;
        try {
          await native.startNotifications();
          ensureConnected();
          subscribed = true;
        } catch(error) {
          release();
          throw error;
        }
      }),
      unsubscribe: () => schedule(async () => {
        callback = undefined;
        native.removeEventListener('characteristicvaluechanged', receive);
        if(subscribed && !state.closed && state.server.connected) await native.stopNotifications();
        subscribed = false;
      })
    };
    state.channels.set(key, { handle, release });
    this._ble_characteristics.set(handle, { native, ensureConnected, bytes });
    return handle;
  }

  /**
   * Resolves a GATT descriptor on an existing Bluetooth characteristic.
   * @param {Object} characteristic Characteristic handle.
   * @param {string|number} descriptor_id Descriptor UUID or assigned name.
   * @returns {Promise<Object>} Descriptor handle.
   */
  async descriptor(characteristic, descriptor_id) {
    const source = this._ble_characteristics.get(characteristic);
    if(!source) throw new TypeError(/* lang-fixed */ 'Specify a Bluetooth characteristic handle.');
    const { native, ensureConnected, bytes } = source;
    ensureConnected();
    const descriptor = await native.getDescriptor(this._bluetoothUuid(descriptor_id));
    ensureConnected();
    const handle = Object.freeze({
      UUID: descriptor.uuid,
      CharacteristicUUID: characteristic.UUID,
      ServiceUUID: characteristic.ServiceUUID,
      read: async () => {
        ensureConnected();
        const value = await descriptor.readValue();
        ensureConnected();
        return bytes(value);
      },
      write: async value => {
        ensureConnected();
        await descriptor.writeValue(this._bluetoothWriteBytes(value));
        ensureConnected();
      }
    });
    this._ble_descriptors.add(handle);
    return handle;
  }

  /**
   * Reads the current value of a Bluetooth characteristic or descriptor.
   * @param {Object} handle Connected characteristic or descriptor handle.
   * @returns {Promise<Uint8Array>} Bytes returned by the Bluetooth device.
   */
  async read(handle) {
    if(!this._ble_descriptors.has(handle) && !this._ble_characteristics.has(handle)) {
      throw new TypeError(/* lang-fixed */ 'Specify a Bluetooth characteristic or descriptor handle.');
    }
    return handle.read();
  }

  /**
   * Writes bytes to a Bluetooth characteristic or descriptor.
   * @param {Object} handle Connected characteristic or descriptor handle.
   * @param {ArrayBuffer|ArrayBufferView|number[]} data Bytes to send.
   * @param {string} [mode] Selects the characteristic write mode.
   * @returns {Promise<void>} Completion of the write.
   */
  async write(handle, data, mode) {
    if(!this._ble_descriptors.has(handle) && !this._ble_characteristics.has(handle)) {
      throw new TypeError(/* lang-fixed */ 'Specify a Bluetooth characteristic or descriptor handle.');
    }
    return handle.write(data, mode);
  }

  /**
   * Copies Bluetooth write data into a validated byte buffer.
   * @param {ArrayBuffer|ArrayBufferView|number[]} value Bytes supplied by the caller.
   * @returns {Uint8Array} Independent copy of the bytes.
   */
  _bluetoothWriteBytes(value) {
    if(Array.isArray(value) && Array.from(value).every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
      return Uint8Array.from(value);
    }
    if(ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice();
    if(Object.prototype.toString.call(value) === '[object ArrayBuffer]') return new Uint8Array(value).slice();
    throw new TypeError(/* lang-fixed */ 'Bluetooth writes require byte data.');
  }

  /**
   * Gets the workspace's supported Web Bluetooth interface.
   * @returns {Bluetooth} Interface for the workspace document.
   */
  _bluetooth() {
    const bluetooth = this.jsl.inter.env.navigator?.bluetooth;
    if(!bluetooth) throw new Error(/* lang-fixed */ 'Web Bluetooth is unavailable in this workspace.');
    return bluetooth;
  }

  /**
   * Validates discovery and service options shared by desktop and browser.
   * @param {Object} options Bluetooth options.
   * @param {boolean} [filter=false] Scan only for devices advertising the requested services.
   * @returns {Object} Request options and timeout in milliseconds.
   */
  _bluetoothOptions(options, filter = false) {
    const { Timeout = 3, Services = [] } = options;
    const timeout = Math.round(Timeout * 1000);
    if(typeof Timeout !== 'number' || !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 60000 ||
        !Array.isArray(Services)) {
      throw new RangeError(/* lang-fixed */ 'Bluetooth requires a timeout between 0.001 and 60 seconds and a Services array.');
    }
    const optionalServices = Services.map(value => this._bluetoothUuid(value));
    const request = filter && optionalServices.length ? { filters: optionalServices.map(service => ({ services: [service] })), optionalServices } :
      { acceptAllDevices: true, optionalServices };
    return { request, timeout };
  }

  /**
   * Normalizes short hexadecimal UUID strings for Web Bluetooth.
   * @param {string|number} value UUID or assigned name.
   * @returns {string|number} Web Bluetooth UUID input.
   */
  _bluetoothUuid(value) {
    if(typeof value === 'string' && /^[a-f\d]{4}(?:[a-f\d]{4})?$/i.test(value)) return Number.parseInt(value, 16);
    if(typeof value === 'string' && value.length) return value.toLowerCase();
    if(Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff) return value;
    throw new TypeError(/* lang-fixed */ 'Invalid Bluetooth UUID.');
  }

  /**
   * Checks if a specific driver is installed on the system.
   * @param {string} driver_name - Name of the driver to check.
   * @returns {boolean} True if the driver is found, false otherwise.
   */
  checkDriver(driver_name) {
    const { env } = this.jsl.inter;
    let output;
    try {
      output = env.execSync('driverquery /fo csv /nh', { encoding: 'utf8', stdio: 'pipe' });
    } catch(error) {
      if(this.jsl.debug) env.error('@checkDriver: ' + error.message);
      return false;
    }
    if(typeof output !== 'string') return false;

    const rows = new Map();
    for(const line of output.split(/\r?\n/)) {
      const entry = /^"((?:[^"]|"")*)",/.exec(line);
      if(entry) rows.set(entry[1].replaceAll('""', '"').toLowerCase(), line);
    }
    const names = Array.isArray(driver_name) ? driver_name : [driver_name];
    const matches = names.map(name => rows.get(name.toLowerCase()));
    if(matches.some(line => !line)) return false;
    if(this.jsl.debug) env.disp('@checkDriver: ' + matches);
    return true;
  }

  /**
   * Checks if the drivers for FTDI devices are installed.
   * @returns {boolean} True if the drivers are found, false otherwise.
   */
  checkDriverFTDI() {
    return this.checkDriver(['FTDIBUS', 'FTSER2K']);
  }

  /**
   * Checks if the drivers for Silicon Labs CP210x USB to UART bridge are installed.
   * @returns {boolean} True if the drivers are found, false otherwise.
   */
  checkDriverCP210x() {
    return this.checkDriver('silabser');
  }

  /**
   * Checks if the drivers for CH340 USB to serial converter are installed.
   * @returns {boolean} True if the drivers are found, false otherwise.
   */
  checkDriverCH340() {
    return this.checkDriver('CH341SER_A64');
  }

  /**
   * Check if Arduino CLI is available.
   * @returns {boolean} True if available.
   */
  checkArduino() {
    try {
      var output = this.jsl.inter.env.execSync('arduino-cli -h', { stdio: 'pipe' });
      return true;
    } catch(err) {
      this.jsl.inter.env.error('@checkArduino: ' + this.jsl.inter.lang.string(224));
    }
  }

  /**
   * Compile Arduino project.
   * @param {string} dir - Project directory.
   * @returns {Object|boolean} Compilation result or false on error.
   */
  compileArduino(dir) {
    var config_file = this.jsl.inter.env.pathJoin(dir, 'config.json');
    if(!this.jsl.inter.env.checkFile(config_file)) {
      this.jsl.inter.env.error('@compileArduino: ' + this.jsl.inter.lang.string(225));
      return false;
    }

    this.checkArduino();
    try {
      var arduino_config = JSON.parse(this.jsl.inter.env.readFileSync(config_file));
      var build_property_str = '';
      if(arduino_config.build_property) {
        build_property_str = `--build-property "${arduino_config.build_property}"`;
      }
      var output = this.jsl.inter.env.spawnSync(`arduino-cli compile --json -b "${arduino_config.b}" ${build_property_str} "${dir}"`, {
        shell: true,
        encoding: 'utf8',
        stdio: 'pipe'
      });
      return this.parseArduinoOutput(output);
    } catch(err) {
      this.jsl.inter.env.error('@compileArduino: ' + this.jsl.inter.lang.string(353) + ' ' + err.toString());
    }
  }

  /**
   * Upload Arduino project.
   * @param {string} dir - Project directory.
   * @param {string} [port] - Optional port.
   * @returns {Object|boolean} Upload result or false on error.
   */
  uploadArduino(dir, port) {
    var config_file = this.jsl.inter.env.pathJoin(dir, 'config.json');
    if(!this.jsl.inter.env.checkFile(config_file)) {
      this.jsl.inter.env.error('@uploadArduino: ' + this.jsl.inter.lang.string(225));
      return false;
    }

    this.checkArduino();
    try {
      var arduino_config = JSON.parse(this.jsl.inter.env.readFileSync(config_file));
      var build_property_str = '';
      if(arduino_config.build_property) {
        build_property_str = `--build-property "${arduino_config.build_property}"`;
      }
      var port_str = '';
      if(port) {
        port_str = `-p "${port}"`;
      } else if(arduino_config.port) {
        port_str = `-p "${arduino_config.port}"`;
      }
      var output = this.jsl.inter.env.spawnSync(`arduino-cli compile --json -u -t -b "${arduino_config.b}" ${build_property_str} ${port_str} "${dir}"`, {
        shell: true,
        encoding: 'utf8',
        stdio: 'pipe'
      });
      return this.parseArduinoOutput(output);
    } catch(err) {
      this.jsl.inter.env.error('@uploadArduino: ' + this.jsl.inter.lang.string(354) + ' ' + err.toString());
    }
  }

  /**
   * Parses Arduino output from stdout or stderr.
   * @param {object} output
   * @returns {object}
   */
  parseArduinoOutput(output) {
    var data_string;
    if(output.stdout) {
      data_string = output.stdout;
    } else if(output.stderr) {
      data_string = output.stderr;
    }

    var data = JSON.parse(data_string);
    if(!data.success) {
      this.jsl.inter.env.warn('@parseArduinoOutput: ' + this.jsl.inter.lang.string(355));
      this.jsl.inter.env.disp(`@parseArduinoOutput: Compiler error:
${this.jsl.inter.format.replaceEditorLinks(data.compiler_err)}`);
    }
    return data;
  }

  /**
   * Retrieves the current state of all connected gamepads.
   * @returns {Object[]} An array of connected gamepad objects.
   */
  getGamepads() {
    return this.jsl.inter.env.navigator.getGamepads()
      .filter((g) => !this.jsl.inter.isNull(g))
      .map(g => g.toJSON?.() ?? g);
  }

  /**
   * Registers a callback function to be called when a gamepad is connected.
   * @param {Function} callback - The function to execute when a gamepad connects.
   * @returns {void}
   */
  onGamepadConnected(callback) {
    this._listenGamepad('gamepadconnected', callback);
  }

  /**
   * Registers a callback function to be called when a gamepad is disconnected.
   * @param {Function} callback - The function to execute when a gamepad disconnects.
   * @returns {void}
   */
  onGamepadDisconnected(callback) {
    this._listenGamepad('gamepaddisconnected', callback);
  }

  /**
   * Subscribes to the host's gamepad events for the current workspace.
   * @param {string} type Gamepad event name.
   * @param {Function} callback Workspace event handler.
   * @returns {void}
   */
  _listenGamepad(type, callback) {
    const { env, execution } = this.jsl.inter;
    const generation = execution?.generation;
    let active = true;
    const isCurrent = () => active && execution?.generation === generation;
    const alreadyObserved = PRDC_JSLAB_EXECUTION.createCallbackPromiseObserver(this.jsl);
    const notify = event => PRDC_JSLAB_EXECUTION.invokeActivityCallback(this.jsl,
      this._gamepadEvent, this, [event, callback], isCurrent, alreadyObserved);
    const listener = execution?.wrap(notify) ?? notify;
    const release = env.onGamepadEvent?.(type, listener);
    if(!release) env.context.addEventListener(type, listener);
    this.jsl.addForCleanup(this, () => {
      if(!active) return;
      active = false;
      if(release) release();
      else env.context.removeEventListener(type, listener);
    });
  }

  /**
   * Retrieves a specific gamepad by its ID.
   * @param {number} id - The index of the gamepad to retrieve.
   * @param {number} dt - Data reading interval in milliseconds.
   * @returns {PRDC_JSLAB_DEVICE_GAMEPAD} The corresponding gamepad object.
   */
  getGamepad(id, dt) {
    return new PRDC_JSLAB_DEVICE_GAMEPAD(this.jsl, id, dt);
  }

  /**
   * Retrieves a list of available webcam (video input) devices.
   * @returns {Object[]} A promise that resolves to an array of video input devices.
   */
  async getWebcams() {
    var devices = await this.jsl.inter.env.navigator.mediaDevices.enumerateDevices();
    return devices
      .filter(device => device.kind === 'videoinput')
      .map(device => device.toJSON?.() ?? device);
  }

  /**
   * Retrieves a list of available microphone (audio input) devices.
   * @returns {Object[]} A promise that resolves to an array of audio input devices.
   */
  async getMicrophones() {
    var devices = await this.jsl.inter.env.navigator.mediaDevices.enumerateDevices();
    return devices
      .filter(device => device.kind === 'audioinput')
      .map(device => device.toJSON?.() ?? device);
  }

  /**
   * Retrieves a list of available audio output devices.
   * @returns {Object[]} A promise that resolves to an array of audio output devices.
   */
  async getAudioOutputs() {
    var devices = await this.jsl.inter.env.navigator.mediaDevices.enumerateDevices();
    return devices
      .filter(device => device.kind === 'audiooutput')
      .map(device => device.toJSON?.() ?? device);
  }

  /**
   * Opens a new window to display the webcam feed from the specified device.
   * @param {string} device_id - The unique identifier of the webcam device to use.
   * @returns {Promise<WebcamResult|false>} Preview resources, or false if startup was stopped.
   */
  async webcam(device_id) {
    const windows = this.jsl.inter.windows;
    const wid = windows.openWindow('blank.html');
    const preview = windows.getWindow(wid);
    const media = PRDC_JSLAB_LIB_DEVICE._createMediaWait(this.jsl);
    let stopped = false;
    let stream, dom;
    const stop = (detach_video = true) => {
      stopped = true;
      media.cancel();
      unregister();
      const current_stream = stream;
      const video = dom;
      stream = dom = undefined;
      try {
        PRDC_JSLAB_LIB_DEVICE._stopMediaStream(current_stream);
      } finally {
        if(detach_video && video) video.srcObject = null;
      }
    };
    const unregister = this.jsl.addForCleanup(preview, stop);
    PRDC_JSLAB_LIB_DEVICE._bindMediaPreviewClose(this.jsl, preview, () => stop(false));
    try {
      await media.wait(preview.setTitle(this.jsl.inter.lang.currentString(529)));
      if(stopped) {
        return false;
      }
      const win = preview.context;
      win.document.body.innerHTML += '<video id="video"></video>';
      dom = win.document.getElementById('video');
      dom.muted = true;
      Object.assign(dom.style, {
        position: 'absolute',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        width: '100%',
        height: '100%',
        objectFit: 'contain'
      });
      stream = await media.wait(this.jsl.inter.env.navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: device_id } },
        audio: false
      }), PRDC_JSLAB_LIB_DEVICE._stopMediaStream);
      if(stopped) {
        stop();
        return false;
      }
      dom.srcObject = stream;
      await media.wait(dom.play());
      return stopped ? false : { win, dom, stream };
    } catch(error) {
      if(stopped) {
        return false;
      }
      try {
        stop();
      } finally {
        await preview.close();
      }
      this.jsl._console.log(error);
      this.jsl.inter.env.error('@capture: ' + this.jsl.inter.lang.string(222));
      return false;
    }
  }


  /**
   * Initiates webcam video capture.
   * @param {Object} opts - Configuration options for webcam capture.
   * @param {function} frameCallback - Callback invoked with each frame's image data buffer.
   * @param {function} [editCallback] - Optional callback to edit each frame before processing.
   * @returns {*}
   */
  webcamCapture(opts, frameCallback, editCallback) {
    const { id, ...settings } = opts;
    return this.capture({ id, ...settings, type: 'webcam' }, frameCallback, editCallback);
  }

  /**
   * Retrieves desktop sources from the current environment.
   * @returns {DesktopSource[]} An array of desktop sources.
   */
  getDesktopSources() {
    return this.jsl.inter.env.getDesktopSources();
  }

  /**
   * Displays desktop source previews without blocking the workspace during discovery.
   * @returns {Promise<void>} Completion of discovery and display.
   */
  async showDesktopSources() {
    const { env, execution } = this.jsl.inter;
    const generation = execution?.generation;
    const signal = execution?.signal();
    if(signal?.aborted) return;
    let sources;
    try {
      sources = await PRDC_JSLAB_EXECUTION.waitForOperation(env.getDesktopSources(true), signal,
        this.jsl._Promise || Promise);
    } catch(error) {
      if(execution?.generation === generation) throw error;
      return;
    }
    if(execution?.generation !== generation || !Array.isArray(sources)) return;
    var html = '';
    for(const source of sources) {
      var { width, height } = source.thumbnail.getSize();
      html += '<div style="padding:10px; margin: 10px; border: #ccc 1px solid; border-radius: 5px;"><div><b>Name:</b> ' + source.name + '</div><div><b>Id:</b> ' + source.id + '</div><div><b>DisplayId:</b> ' + source.display_id + '</div><img style="padding-top: 10px; width:' + width + 'px; height:' + height + 'px;" src="' + source.thumbnail.toDataURL() + '"></img></div>';
    }
    env.disp(html);
  }

  /**
   * Initiates desktop screen capture.
   * @param {Object} opts - Configuration options for desktop capture.
   * @param {function} frameCallback - Callback invoked with each frame's image data buffer.
   * @param {function} [editCallback] - Optional callback to edit each frame before processing.
   * @returns {Promise<Object|false>} Capture controls or false if startup was stopped.
   */
  desktopCapture(opts, frameCallback, editCallback) {
    const { id, ...settings } = opts;
    return this.capture({ id, ...settings, type: 'desktop' }, frameCallback, editCallback);
  }

  /**
   * Captures media frames based on the provided options.
   * @param {Object} opts - Configuration options for capturing.
   * @param {string} opts.id - The ID of the media source.
   * @param {string} opts.type - Type of capture ('webcam' or 'desktop').
   * @param {function} frameCallback - Callback invoked with each frame's image data buffer.
   * @param {function} [editCallback] - Optional callback to edit each frame before processing.
   * @returns {Promise<Object|false>} Capture controls and resources, or false if startup was stopped.
   * @returns {function} return.stop - Function to stop the capture.
   * @returns {CanvasRenderingContext2D} return.ctx - The 2D rendering context of the OffscreenCanvas.
   * @returns {OffscreenCanvas} return.offscreenCanvas - The OffscreenCanvas used for rendering frames.
   * @returns {MediaStreamTrack} return.videoTrack - The video track being captured.
   * @returns {MediaStreamTrackProcessor} return.trackProcessor - The processor for the video track.
   * @returns {ReadableStreamDefaultReader} return.reader - Reader for the media stream.
   */
  async capture(opts, frameCallback, editCallback) {
    var { id, type, ...otherOpts } = opts;

    var active = true;
    var constraints;

    // Define media constraints based on capture type
    if(type === 'webcam') {
      constraints = {
        video: {
          deviceId: { exact: id },
          ...otherOpts
        },
        audio: false
      };
    } else if(type === 'desktop') {
      constraints = {
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: id,
            ...otherOpts
          }
        },
        audio: false
      };
    }

    // Obtain media stream
    if(this.jsl.inter.isEmptyString(id)) {
      this.jsl.inter.env.error('@capture: ' + this.jsl.inter.lang.string(222));
    }

    const NativePromise = this.jsl._Promise || Promise;
    const media = PRDC_JSLAB_LIB_DEVICE._createMediaWait(this.jsl);
    let stream, videoTrack, reader, unregister;
    const unregisterCapture = () => {
      const remove = unregister;
      unregister = undefined;
      remove?.();
    };
    const stopTracks = () => {
      const current = stream;
      stream = undefined;
      PRDC_JSLAB_LIB_DEVICE._stopMediaStream(current);
    };
    const stop = () => {
      if(!active) return;
      active = false;
      unregisterCapture();
      try {
        stopTracks();
      } finally {
        media.cancel();
        try {
          if(reader) void NativePromise.resolve(reader.cancel()).catch(() => {});
        } catch{}
      }
    };
    const onTrackEnded = () => {
      try {
        stop();
      } catch(error) {
        this.jsl.inter.env.error(String(error), false);
      }
    };
    const release = async () => {
      active = false;
      try {
        videoTrack?.removeEventListener?.('ended', onTrackEnded);
      } finally {
        try {
          stopTracks();
        } finally {
          try {
            await reader?.releaseLock();
          } finally {
            unregisterCapture();
          }
        }
      }
    };
    unregister = this.jsl.addForCleanup(this, stop);

    let processing = false;
    try {
      try {
        stream = await media.wait(this.jsl.inter.env.navigator.mediaDevices.getUserMedia(constraints),
          PRDC_JSLAB_LIB_DEVICE._stopMediaStream);
      } catch(err) {
        if(!active) {
          return false;
        }
        this.jsl._console.log(err, constraints);
        this.jsl.inter.env.error('@capture: ' + this.jsl.inter.lang.string(222));
        return false;
      }
      if(!active) {
        return false;
      }

      videoTrack = stream.getVideoTracks()[0];
      videoTrack.addEventListener?.('ended', onTrackEnded, { once: true });
      if(!active || videoTrack.readyState === 'ended') return false;
      const settings = videoTrack.getSettings();
      const width = settings.width || 1280;
      const height = settings.height || 720;
      const offscreenCanvas = new this.jsl.inter.OffscreenCanvas(width, height);
      const ctx = offscreenCanvas.getContext('2d', {willReadFrequently: true});
      const env = this.jsl.inter.env;
      const trackProcessor = env.createVideoReader ? null : new this.jsl.inter.MediaStreamTrackProcessor({ track: videoTrack });
      try {
        const opening = trackProcessor ? trackProcessor.readable.getReader() : env.createVideoReader(videoTrack);
        const completion = PRDC_JSLAB_EXECUTION.callbackCompletion(opening, NativePromise);
        reader = completion ? await media.wait(opening, late_reader => late_reader?.releaseLock(), completion) : opening;
        if(active && reader.ready && !(await media.wait(reader.ready))) return false;
      } catch(error) {
        if(active) throw error;
        return false;
      }
      if(!active) {
        return false;
      }

      const { jsl } = this;
      const execution = jsl.inter.execution;
      const generation = execution?.generation;
      const refresh = () => {
        if(jsl.ready && !jsl.no_stats && execution?.generation === generation) {
          jsl._scheduleActivityWorkspaceRefresh();
        }
      };
      const invoke = (callback, ...args) => {
        let result, completion;
        try {
          result = callback(...args);
          completion = PRDC_JSLAB_EXECUTION.callbackCompletion(result, NativePromise);
        } finally {
          refresh();
        }
        if(completion) {
          return media.wait(result, undefined, completion)?.finally(() => {
            if(active) refresh();
          });
        }
      };
      const getFrames = async () => {
        try {
          while(active) {
            const next = await media.wait(reader.read(), late => late?.value?.close());
            if(!next || next.done) {
              break;
            }
            const frame = next.value;
            try {
              if(!active) {
                break;
              }
              ctx.drawImage(frame, 0, 0, width, height);
              if(typeof editCallback === 'function') {
                await invoke(editCallback, frame, width, height);
              }
              if(active) {
                const imageData = ctx.getImageData(0, 0, width, height);
                await invoke(frameCallback, imageData.data.buffer, width, height, frame);
              }
            } finally {
              frame.close();
            }
          }
        } catch(error) {
          if(active) {
            env.error(String(error), false);
          }
        } finally {
          await release();
        }
      };
      processing = true;
      void getFrames().catch(error => env.error(String(error), false));
      return { stop, ctx, offscreenCanvas, videoTrack, trackProcessor, reader };
    } finally {
      if(!processing) {
        await release();
      }
    }
  }

  /**
   * Gets supported camera resolutions for a specific device.
   * @param {string} device_id - The camera device ID.
   * @returns {Promise<Array<Object>>} Supported resolutions found before the scan completed or stopped.
   */
  async getCameraResolutions(device_id) {
    const resolutions = [];
    const media = PRDC_JSLAB_LIB_DEVICE._createMediaWait(this.jsl);
    const stopStream = PRDC_JSLAB_LIB_DEVICE._stopMediaStream;
    let canceled = false;
    const unregister = this.jsl.addForCleanup(resolutions, () => {
      canceled = true;
      media.cancel();
    });
    try {
      for(const resolution of this._camera_resolutions) {
        if(canceled) break;
        const constraints = {
          audio: false,
          video: {
            deviceId: { exact: device_id },
            width: { exact: resolution.width },
            height: { exact: resolution.height }
          }
        };
        try {
          const stream = await media.wait(this.jsl.inter.env.navigator.mediaDevices.getUserMedia(constraints), stopStream);
          stopStream(stream);
          if(!canceled) resolutions.push(resolution);
        } catch(error) {
          if(!canceled) this.jsl._console.log(error);
        }
      }
      return resolutions;
    } finally {
      unregister();
    }
  }

  /**
   * Displays an audio waveform on the canvas.
   * @param {string} device_id - The microphone device ID.
   * @param {number} [fftSize=2048] - FFT size for analysis.
   * @returns {Promise<Object|false>} Waveform controls or false if startup was stopped.
   */
  async showAudioWaveform(device_id, fftSize =  2048) {
    var obj = this;

    const windows = this.jsl.inter.windows;
    const wid = windows.openWindow('d3.html');
    var win = await windows._prepareCanvas(wid, true);
    if(!win) {
      return false;
    }
    const preview = windows.getWindow(wid);
    if(!preview) return false;
    const media = PRDC_JSLAB_LIB_DEVICE._createMediaWait(this.jsl);
    let draw_loop, audio_ctx, stream, audio_close;
    let stopped = false;
    let retired = false;
    const retire = () => {
      retired = true;
      return stop(false);
    };
    const unregister = this.jsl.addForCleanup(preview, async () => {
      try {
        retire();
      } finally {
        await audio_close;
      }
    });
    PRDC_JSLAB_LIB_DEVICE._bindMediaPreviewClose(this.jsl, preview, retire);
    const env = this.jsl.inter.env;
    const canvas_width = 1000;
    const canvas_height = 500;
    let analyser, data, canvas_ctx;
    try {
      await media.wait(windows.setWindowTitle(wid, this.jsl.inter.lang.currentString(530)));
      if(stopped) {
        return false;
      }
      audio_ctx = env.createAudioContext?.() ?? new this.jsl.inter.AudioContext();
      analyser = audio_ctx.createAnalyser();
      analyser.fftSize = fftSize;
      data = new Uint8Array(analyser.frequencyBinCount);
      const canvas = win.canvas;
      canvas_ctx = canvas.getContext("2d");
      canvas.width = canvas_width;
      canvas.height = canvas_height;
      canvas.style.width = '100vw';
      canvas.style.height = '100vh';
      canvas_ctx.lineWidth = 1;
      canvas_ctx.strokeStyle = "#000";
      reset();
      stream = await media.wait(env.navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: device_id } } }),
        PRDC_JSLAB_LIB_DEVICE._stopMediaStream);
      if(stopped) {
        stop(false);
        return false;
      }
      audio_ctx.createMediaStreamSource(stream).connect(analyser);
      _update();
    } catch(error) {
      if(stopped) {
        return false;
      }
      stop(false);
      await preview.close();
      throw error;
    }

    function _update() {
      if(stopped) {
        return;
      }
      const stream_ended = env.drawAudioWaveform ?
        env.drawAudioWaveform(analyser, canvas_ctx, canvas_width, canvas_height, stream) === false :
        stream.active === false;
      if(stream_ended) {
        stop(false);
        return;
      }
      if(!env.drawAudioWaveform) PRDC_JSLAB_LIB_DEVICE.drawAudioWaveform(analyser, data, canvas_ctx, canvas_width, canvas_height);
      draw_loop = obj.jsl._requestAnimationFrame(() => {
        draw_loop = undefined;
        try {
          _update();
        } catch(error) {
          stop(false);
          env.error(String(error), false);
        }
      });
    }

    function stop(reset_view = true) {
      stopped = true;
      media.cancel();
      const failures = [];
      const release = action => {
        try {
          action();
        } catch(error) {
          failures.push(error);
        }
      };
      if(draw_loop !== undefined) {
        const frame = draw_loop;
        draw_loop = undefined;
        release(() => obj.jsl._cancelAnimationFrame(frame));
      }
      if(stream) {
        const current = stream;
        stream = undefined;
        release(() => PRDC_JSLAB_LIB_DEVICE._stopMediaStream(current));
      }
      if(audio_ctx) {
        const current = audio_ctx;
        audio_ctx = undefined;
        const NativePromise = obj.jsl._Promise || Promise;
        release(() => { audio_close = NativePromise.resolve(current.close()).catch(() => {}).finally(unregister); });
      }
      if(!audio_close) unregister();
      if(reset_view && canvas_ctx) release(reset);
      if(failures.length === 1) throw failures[0];
      if(failures.length > 1) {
        throw new AggregateError(failures, failures.map(String).join('\n'));
      }
      return audio_close;
    }

    function reset() {
      if(retired) return;
      canvas_ctx.clearRect(0, 0, canvas_width, canvas_height);
      canvas_ctx.beginPath();
      canvas_ctx.moveTo(0, canvas_height / 2);
      canvas_ctx.lineTo(canvas_width, canvas_height / 2);
      canvas_ctx.stroke();
    }

    return { win, stop, reset };
  }

  /**
   * Records video from the specified canvas element, webcam deviceId, or desktop sourceId and returns a MediaRecorder augmented with an async stopRecording() that finalizes and saves the file.
   * @param {(HTMLCanvasElement|string)} source - Canvas element, webcam deviceId, or desktop sourceId to capture.
   * @param {Object} [opts={}] - Optional settings: type ('canvas' | 'webcam' | 'desktop'), fps, mimeType, and videoBitsPerSecond.
   * @param {AbortSignal} [startup_signal] Optional source window lifetime during media acquisition.
   * @returns {Promise<MediaRecorder|false>} Recorder with a stop-and-save helper, or false if startup did not complete.
   */
  async startVideoRecording(source, opts = {}, startup_signal) {
    var obj = this;
    var preferredMime = 'video/mp4;codecs="avc1.640028"';
    var fallbackMime  = 'video/webm;codecs=vp9,opus';

    const env = this.jsl.inter.env;
    const media = PRDC_JSLAB_LIB_DEVICE._createMediaWait(this.jsl);
    var standardMimeType = (env.isRecordingTypeSupported?.(preferredMime) ?? MediaRecorder.isTypeSupported(preferredMime)) ?
      preferredMime : fallbackMime;

    let stream, recorder, complete_native, stop_result, save_lifetime;
    let cancelled = false;
    const chunks = [];
    const release = () => {
      const current = stream;
      stream = undefined;
      PRDC_JSLAB_LIB_DEVICE._stopMediaStream(current);
    };
    const discard = async () => {
      cancelled = true;
      media.cancel();
      save_lifetime?.abort();
      unregister();
      try {
        if(recorder && env.discardMediaRecording) {
          await env.discardMediaRecording(recorder);
        } else if(recorder && recorder.state !== 'inactive') {
          recorder.stop();
        }
      } finally {
        chunks.length = 0;
        complete_native?.resolve();
        release();
      }
    };
    const unregister = this.jsl.addForCleanup({}, discard);
    if(opts.type == 'canvas') {
      try {
        stream = source.captureStream(opts.fps);
      } catch(error) {
        unregister();
        throw error;
      }
    } else {
      var constraints;
      if(opts.type === 'webcam') {
        constraints = {
          video: {
            deviceId: { exact: source },
            ...opts.constrains_opts
          },
          audio: false
        };
      } else {
        constraints = {
          video: {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: source
            },
            ...opts.constrains_opts
          },
          audio: false
        };
      }
      const cancelStartup = () => {
        cancelled = true;
        media.cancel();
        unregister();
      };
      if(startup_signal?.aborted) {
        cancelStartup();
        return false;
      }
      startup_signal?.addEventListener('abort', cancelStartup, { once: true });
      try {
        stream = await media.wait(env.navigator.mediaDevices.getUserMedia(constraints),
          PRDC_JSLAB_LIB_DEVICE._stopMediaStream);
      } catch(err) {
        unregister();
        if(cancelled) return false;
        this.jsl._console.log(err);
        this.jsl._console.log(constraints);
        this.jsl.inter.env.error('@startVideoRecording: ' + this.jsl.inter.lang.string(222));
        return false;
      } finally {
        startup_signal?.removeEventListener('abort', cancelStartup);
      }
    }

    if(cancelled) {
      release();
      return false;
    }
    var mimeType = opts.mimeType || standardMimeType;
    var ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
    const recorder_options = {
      mimeType: mimeType,
      videoBitsPerSecond: opts.videoBitsPerSecond || 8_000_000
    };
    const saveRecording = async function() {
      release();
      if(cancelled) return;
      save_lifetime = new AbortController();
      const workspace = obj.jsl.inter.execution?.signal();
      const signal = workspace ? AbortSignal.any([workspace, save_lifetime.signal]) : save_lifetime.signal;

      var options = {
        title: obj.jsl.inter.lang.currentString(236),
        buttonLabel: obj.jsl.inter.lang.currentString(236),
        filters: [
          {name: ext, extensions: [ext]},
        ]
      };
      var save_target = await media.wait(obj.jsl.inter.file_system._chooseSaveTarget(options, signal));
      if(cancelled) return;
      if(env.saveMediaRecording) {
        await media.wait(env.saveMediaRecording(recorder, save_target, { mimeType }));
        return;
      }
      if(save_target) {
        const bytes = await media.wait(new Blob(chunks, { type: mimeType }).arrayBuffer());
        if(cancelled) return;
        const buffer = Buffer.from(bytes);
        var video_path = typeof save_target == 'object' ? save_target.filePath : save_target;
        if(typeof obj.jsl.inter.env.saveLocalFile == 'function' &&
            save_target && typeof save_target == 'object') {
          await media.wait(env.saveLocalFile(save_target, buffer, {
            mimeType: mimeType,
            filePath: video_path
          }, signal));
          return;
        }
        obj.jsl.inter.env.writeFileSync(video_path, buffer);
      }
    };
    const finish = async () => {
      try {
        await saveRecording();
      } finally {
        save_lifetime = undefined;
        chunks.length = 0;
        unregister();
      }
    };
    let native_done;
    try {
      recorder = env.createMediaRecorder?.(stream, recorder_options) ?? new MediaRecorder(stream, recorder_options);
      if(startup_signal?.aborted) {
        await discard();
        return false;
      }
      if(!env.stopMediaRecorder) {
        native_done = new (this.jsl._Promise || Promise)((resolve, reject) => {
          complete_native = { resolve, reject };
        });
        void native_done.catch(error => {
          if(!stop_result) env.error(String(error), false);
        });
        recorder.ondataavailable = event => { if(!cancelled) chunks.push(event.data); };
        recorder.onstop = () => finish().then(complete_native.resolve, complete_native.reject);
        recorder.onerror = event => {
          cancelled = true;
          unregister();
          release();
          chunks.length = 0;
          complete_native.reject(event.error || new Error(this.jsl.inter.lang.string(222)));
        };
      }
      if(env.startMediaRecorder) {
        const starting = media.wait(env.startMediaRecorder(recorder, 1000));
        const started = await PRDC_JSLAB_EXECUTION.waitForOperation(starting, startup_signal, this.jsl._Promise || Promise);
        if(cancelled) return false;
        if(!started || startup_signal?.aborted) {
          await discard();
          return false;
        }
      } else {
        recorder.start(1000);
      }
      const stop = () => stop_result ??= (async () => {
        try {
          if(env.stopMediaRecorder) {
            const stopped = await media.wait(env.stopMediaRecorder(recorder));
            if(cancelled) return;
            if(stopped) {
              await finish();
            } else {
              await discard();
            }
          } else {
            if(recorder.state !== 'inactive') recorder.stop();
            await native_done;
          }
        } catch(error) {
          try {
            await discard();
          } finally {
            throw error;
          }
        }
      })();
      if(env._setRemoteMethod) env._setRemoteMethod(recorder, 'stopRecording', stop);
      else recorder.stopRecording = stop;
    } catch(error) {
      try {
        await discard();
      } finally {
        throw error;
      }
    }
    return recorder;
  }

  /**
   * Releases media on window close and reports cleanup failures.
   * @param {Object} jsl Owning runtime.
   * @param {Object} preview Managed preview window.
   * @param {Function} cleanup Releases the resources owned by the preview.
   * @returns {void}
   */
  static _bindMediaPreviewClose(jsl, preview, cleanup) {
    const report = error => jsl.inter.env.error(String(error), false);
    preview._closedSignal().addEventListener('abort', () => {
      try {
        PRDC_JSLAB_EXECUTION.observeCallbackResult(cleanup(), jsl._Promise || Promise, report);
      } catch(error) {
        report(error);
      }
    }, { once: true });
  }

  /**
   * Creates a cancelable wait for one media operation at a time.
   * @param {Object} jsl Owning runtime.
   * @returns {Object} Wait and cancellation functions for this media lifecycle.
   */
  static _createMediaWait(jsl) {
    const NativePromise = jsl._Promise || Promise;
    let canceled = false, finish;
    return {
      wait(value, disposeLate, result = PRDC_JSLAB_EXECUTION.callbackCompletion(value, NativePromise)) {
        if(!result && !canceled) return value;
        const discard = value => {
          if(!disposeLate) return;
          try {
            void NativePromise.resolve(disposeLate(value)).catch(() => {});
          } catch{}
        };
        if(canceled) {
          if(result) void result.then(discard, () => {});
          else void NativePromise.resolve().then(() => discard(value));
          return;
        }
        return new NativePromise((resolve, reject) => {
          const cancel = finish = () => {
            finish = undefined;
            resolve();
          };
          void result.then(value => {
            if(finish === cancel) finish = undefined;
            if(canceled) discard(value);
            else resolve(value);
          }, error => {
            if(finish === cancel) finish = undefined;
            if(!canceled) reject(error);
          });
        });
      },
      cancel() {
        canceled = true;
        finish?.();
      }
    };
  }

  /**
   * Stops every track in a stream, even if an individual track reports a failure.
   * @param {MediaStream} [stream] Acquired media stream.
   * @returns {void}
   */
  static _stopMediaStream(stream) {
    const errors = [];
    for(const track of stream?.getTracks() || []) {
      try {
        track.stop();
      } catch(error) {
        errors.push(error);
      }
    }
    if(errors.length === 1) throw errors[0];
    if(errors.length > 1) throw new AggregateError(errors, errors.map(String).join('\n'));
  }

  /**
   * Converts gamepad event payloads before forwarding a device event.
   * @param {Object} event Host gamepad event.
   * @param {Function} callback Device event handler.
   * @returns {*} Handler result.
   */
  _gamepadEvent(event, callback) {
    if(Array.isArray(event.gamepad)) {
      event.gamepad = event.gamepad.map(gamepad => gamepad.toJSON?.() ?? gamepad);
    }
    return callback(event);
  }

}

exports.PRDC_JSLAB_LIB_DEVICE = PRDC_JSLAB_LIB_DEVICE;
