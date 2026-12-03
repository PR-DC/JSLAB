/**
 * @file JSLAB browser serial-port adapter services
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('../sandbox/jslab-execution');
const NativePromise = Promise;

/**
 * Utilities for the browser serial-port adapter.
 */
class PRDC_JSLAB_WEB_SERIAL_PORT_HELPER {

  /**
   * Formats a USB identifier as upper-case 4-digit hex.
   * @param {number} value
   * @returns {string}
   */
  static formatUsbHex(value) {
    if(!Number.isFinite(value)) {
      return '';
    }
    return String(Math.max(0, value >>> 0).toString(16)).toUpperCase().padStart(4, '0');
  }

  /**
   * Decorates a binary chunk with Buffer-like toString support.
   * @param {Uint8Array} bytes
   * @returns {Uint8Array}
   */
  static decorateChunk(bytes) {
    if(bytes && typeof bytes == 'object') {
      Object.defineProperty(bytes, 'toString', {
        configurable: true,
        enumerable: false,
        writable: true,
        value: function(encoding) {
          var decoder = new TextDecoder(encoding || 'utf-8');
          return decoder.decode(bytes);
        }
      });
    }
    return bytes;
  }

  /**
   * Builds a stable browser-side port descriptor.
   * @param {SerialPort} port
   * @param {number} index Position used in the display name.
   * @returns {Object}
   */
  static buildPortDescriptor(port, index) {
    var info = typeof port.getInfo == 'function' ? (port.getInfo() || {}) : {};
    var vendor_id = PRDC_JSLAB_WEB_SERIAL_PORT_HELPER.formatUsbHex(info.usbVendorId);
    var product_id = PRDC_JSLAB_WEB_SERIAL_PORT_HELPER.formatUsbHex(info.usbProductId);
    let path = WEB_SERIAL_PORT_PATHS.get(port);
    if(path === undefined) {
      path = 'webserial:' + (vendor_id || 'unknown') + ':' + (product_id || 'unknown') + ':' + next_web_serial_port_id++;
      WEB_SERIAL_PORT_PATHS.set(port, path);
    }
    var suffix = vendor_id && product_id ? ' (' + vendor_id + ':' + product_id + ')' : '';
    return {
      path: path,
      friendlyName: 'Serial Port ' + (index + 1) + suffix,
      vendorId: vendor_id,
      productId: product_id,
      _port: port
    };
  }

  /**
   * Lists browser-authorized serial ports and refreshes the registry.
   * @returns {Promise<Array<Object>>}
   */
  static async listBrowserSerialPorts() {
    if(!(globalThis.navigator &&
        globalThis.navigator.serial &&
        typeof globalThis.navigator.serial.getPorts == 'function')) {
      return [];
    }

    var ports = await globalThis.navigator.serial.getPorts();
    WEB_SERIAL_PORT_REGISTRY.clear();
    return ports.map(function(port, index) {
      var descriptor = PRDC_JSLAB_WEB_SERIAL_PORT_HELPER.buildPortDescriptor(port, index);
      WEB_SERIAL_PORT_REGISTRY.set(descriptor.path, port);
      return descriptor;
    });
  }
}

const WEB_SERIAL_PORT_REGISTRY = new Map();
const WEB_SERIAL_PORT_PATHS = new WeakMap();
let next_web_serial_port_id = 0;

/**
 * Class for web serial port.
 */
class PRDC_JSLAB_WEB_SERIAL_PORT {

  static _max_pending_writes = 1024;

  /**
   * Initializes the web serial port instance.
   * @param {Object} options
   */
  constructor(options) {
    this.options = Object.assign({}, options || {});
    this.path = this.options.path || '';
    this.baudRate = Number(this.options.baudRate) || 9600;
    this.dataBits = this.options.dataBits || 8;
    this.parity = this.options.parity || 'none';
    this.stopBits = this.options.stopBits || 1;
    this.flowControl = !!this.options.flowControl;
    this.handlers = {
      open: [],
      data: [],
      close: [],
      error: []
    };
    this.port = null;
    this.reader = null;
    this._write_queue = [];
    this.isOpen = false;
    this.closed = false;
    this._on_disconnect = () => { void this.close({ abortWrite: true }).catch(console.error); };
    this.opening = this._open();
  }

  /**
   * Handles list.
   * @returns {Promise<Array<Object>>}
   */
  static async list() {
    return await PRDC_JSLAB_WEB_SERIAL_PORT_HELPER.listBrowserSerialPorts();
  }

  /**
   * Prompts the user for a serial port and returns the descriptor.
   * @param {Object} [options]
   * @returns {Promise<Object|false>}
   */
  static async requestPort(options) {
    if(!(globalThis.navigator &&
        globalThis.navigator.serial &&
        typeof globalThis.navigator.serial.requestPort == 'function')) {
      return false;
    }

    var port = await globalThis.navigator.serial.requestPort(options || {});
    var descriptors = await PRDC_JSLAB_WEB_SERIAL_PORT_HELPER.listBrowserSerialPorts();
    return descriptors.find(function(entry) {
      return entry._port === port;
    }) || false;
  }

  /**
   * Handles on.
   * @param {string} event_name
   * @param {Function} handler
   * @returns {PRDC_JSLAB_WEB_SERIAL_PORT}
   */
  on(event_name, handler) {
    const handlers = this.handlers[event_name];
    if(Array.isArray(handlers) && typeof handler === 'function') handlers.push(handler);
    return this;
  }

  /**
   * Removes the latest registration of a specific event handler.
   * @param {string} event_name Serial event name.
   * @param {Function} handler Registered callback.
   * @returns {PRDC_JSLAB_WEB_SERIAL_PORT} This port.
   */
  removeListener(event_name, handler) {
    const handlers = this.handlers[event_name];
    if(!Array.isArray(handlers)) return this;
    const index = handlers.lastIndexOf(handler);
    if(index >= 0) handlers.splice(index, 1);
    return this;
  }

  /**
   * Emits a port event to listeners.
   * @param {string} event_name
   * @param {...*} args
   * @returns {void}
   */
  _emit(event_name, ...args) {
    const handlers = this.handlers[event_name];
    if(!Array.isArray(handlers) || !handlers.length) return;
    const report = error => {
      if(this.closed && event_name !== 'close') return;
      if(event_name === 'error') console.error(error);
      else this._emit('error', error);
    };
    for(const handler of [...handlers]) {
      try {
        const result = Reflect.apply(handler, this, args);
        PRDC_JSLAB_EXECUTION.observeCallbackResult(result, NativePromise, report);
      } catch(error) {
        report(error);
      }
    }
  }

  /**
   * Resolves the selected browser serial port and opens it.
   * @returns {Promise<void>}
   */
  async _open() {
    try {
      if(!WEB_SERIAL_PORT_REGISTRY.size) {
        await PRDC_JSLAB_WEB_SERIAL_PORT_HELPER.listBrowserSerialPorts();
      }
      if(this.closed) return;

      this.port = WEB_SERIAL_PORT_REGISTRY.get(this.path) || null;
      if(!this.port) {
        throw new Error('Serial port "' + this.path + '" is not available.');
      }
      this.port.addEventListener?.('disconnect', this._on_disconnect);

      await this.port.open({
        baudRate: this.baudRate,
        dataBits: this.dataBits,
        parity: this.parity,
        stopBits: this.stopBits,
        flowControl: this.flowControl ? 'hardware' : 'none'
      });

      this.isOpen = true;
      if(!this.closed) {
        this._emit('open');
      }
      if(!this.closed) {
        this._read_loop = this._startReadLoop();
      }
    } catch(err) {
      this.port?.removeEventListener?.('disconnect', this._on_disconnect);
      // A missing cached path can fail before the caller can attach its listener.
      await NativePromise.resolve();
      if(!this.closed) this._emit('error', err);
    }
  }

  /**
   * Starts forwarding readable chunks as Node-like data events.
   * @returns {Promise<void>}
   */
  async _startReadLoop() {
    let readable = this.port?.readable;
    while(!this.closed && readable) {
      try {
        this.reader = readable.getReader();
        while(!this.closed) {
          const result = await this.reader.read();
          if(this.closed || !result || result.done) return;
          if(result.value) {
            const delivery = this._deliverData(PRDC_JSLAB_WEB_SERIAL_PORT_HELPER.decorateChunk(result.value));
            if(delivery) await delivery;
          }
        }
      } catch(err) {
        if(!this.closed) this._emit('error', err);
      } finally {
        try {
          this.reader?.releaseLock();
        } catch{}
        this.reader = null;
      }
      if(this.closed) return;
      const replacement = this.port.readable;
      if(replacement === readable) return;
      readable = replacement;
    }
  }

  /**
   * Delivers a chunk and waits for its asynchronous listeners before reading another chunk.
   * @param {Uint8Array} chunk Received serial bytes.
   * @returns {Promise<void>|undefined} Pending delivery when a listener is asynchronous.
   */
  _deliverData(chunk) {
    const pending = [];
    const args = [chunk];
    const report = error => {
      if(!this.closed) this._emit('error', error);
    };
    for(const handler of [...this.handlers.data]) {
      if(this.closed) break;
      try {
        const result = Reflect.apply(handler, this, args);
        const completion = PRDC_JSLAB_EXECUTION.callbackCompletion(result, NativePromise);
        if(completion) pending.push(completion.catch(report));
      } catch(error) {
        report(error);
      }
    }
    if(this.closed || !pending.length) return;
    const retired = new NativePromise(resolve => { this._finish_delivery = resolve; });
    return NativePromise.race([NativePromise.all(pending), retired]).finally(() => { this._finish_delivery = undefined; });
  }

  /**
   * Updates the set.
   * @param {Object} _state
   * @returns {Promise<boolean>}
   */
  async set(_state) {
    return true;
  }

  /**
   * Queues a write, rejecting when the pending queue is full.
   * @param {string|ArrayBufferView|ArrayBuffer|Array<number>} data
   * @returns {Promise<boolean>}
   */
  write(data) {
    if(this.closed) {
      return NativePromise.resolve(false);
    }
    if(this._write_queue.length >= PRDC_JSLAB_WEB_SERIAL_PORT._max_pending_writes) {
      return NativePromise.reject(new RangeError('Serial write queue is full.'));
    }
    let bytes;
    try {
      bytes = this._snapshotWrite(data);
    } catch(error) {
      return NativePromise.reject(error);
    }
    if(this.closed) return NativePromise.resolve(false);
    const operation = new NativePromise((resolve, reject) => this._write_queue.push({ bytes, resolve, reject }));
    this._write_drain ??= this._drainWrites();
    return operation;
  }

  /**
   * Runs one native write at a time and settles each caller independently.
   * @returns {Promise<void>} Completion of the active drain.
   */
  async _drainWrites() {
    try {
      await this.opening;
      while(!this.closed && this._write_queue.length) {
        const request = this._write_queue.shift();
        try {
          request.resolve(await this._write(request.bytes));
        } catch(error) {
          request.reject(error);
        }
      }
    } finally {
      this._write_drain = undefined;
    }
  }

  /**
   * Copies the submitted bytes so queued writes survive caller buffer reuse.
   * @param {string|ArrayBufferView|ArrayBuffer|Array<number>} data
   * @returns {Uint8Array} Bytes owned by the queue.
   */
  _snapshotWrite(data) {
    if(data instanceof Uint8Array) return new Uint8Array(data);
    if(data instanceof ArrayBuffer || (typeof data === 'object' &&
        Object.prototype.toString.call(data) === '[object ArrayBuffer]')) {
      return new Uint8Array(new Uint8Array(data));
    }
    if(Array.isArray(data)) return Uint8Array.from(data);
    if(data && typeof data.buffer !== 'undefined') {
      const view = new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength || data.length || 0);
      return new Uint8Array(view);
    }
    return new TextEncoder().encode(String(data));
  }

  /**
   * Writes one queued chunk while holding the browser's exclusive writer lock.
   * @param {Uint8Array} bytes Bytes owned by the queue.
   * @returns {Promise<boolean>} Whether the chunk was sent.
   */
  async _write(bytes) {
    if(this.closed || !this.isOpen || !this.port?.writable) return false;
    const writer = this._writer = this.port.writable.getWriter();
    try {
      await writer.write(bytes);
      return !this._writer_abort;
    } catch(error) {
      if(!this._writer_abort) throw error;
      return false;
    } finally {
      this._writer = undefined;
      writer.releaseLock();
    }
  }

  /**
   * Closes the browser serial port.
   * @param {Object} [options] Close settings.
   * @param {boolean} [options.abortWrite=false] Abort the active write during cleanup.
   * @returns {Promise<boolean>}
   */
  async close(options) {
    if(options?.abortWrite && this._writer && !this._writer_abort) {
      const writer = this._writer;
      this._writer_abort = NativePromise.resolve().then(() => writer.abort()).catch(() => {});
    }
    this._closing ??= this._close();
    return this._closing;
  }

  /**
   * Drains in-flight I/O and closes the underlying port once.
   * @returns {Promise<boolean>}
   */
  async _close() {
    this.closed = true;
    this.port?.removeEventListener?.('disconnect', this._on_disconnect);
    this._finish_delivery?.();
    for(const request of this._write_queue.splice(0)) request.resolve(false);
    await this.opening;

    if(this.reader) {
      try {
        await this.reader.cancel();
      } catch{}
    }
    await this._read_loop;
    await this._write_drain;
    await this._writer_abort;

    if(this.port && this.isOpen) {
      try {
        await this.port.close();
      } catch{}
    }

    this.isOpen = false;
    this._emit('close');
    return true;
  }
}

exports.PRDC_JSLAB_WEB_SERIAL_PORT = PRDC_JSLAB_WEB_SERIAL_PORT;
