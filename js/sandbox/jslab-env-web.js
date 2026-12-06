/**
 * @file JSLAB browser environment
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

const { PRDC_JSLAB_WEB_PRESENTATION_TRANSPORT } = require('../backend-web/presentation-transport');
const { PRDC_JSLAB_WEB_DATABASE_ADAPTER } = require('../backend-web/database');

const { getWebSubmoduleConstructor, getWebUnavailableSubmodule } = require('../backend-web/sandbox-modules');
const { instrumentWebDebug } = require('../backend-web/debug-instrument');

const { PRDC_JSLAB_WEB_BROWSER } = require('../backend-web/browser');
const { PRDC_JSLAB_WEB_FILES } = require('../backend-web/files');
const { PRDC_JSLAB_WEB_NODE_PATH } = require('../backend-web/node-compatibility');

const { PRDC_JSLAB_SIMULATE_ASSETS } = require('../backend-web/simulate-assets');
const { PRDC_JSLAB_SANDBOX_SIMULATE } = require('./jslab-simulate');
var recast = require('recast');
var babel_parser = require('@babel/parser');
var math = require('../../lib/math-11.8.2/math-11.8.2.min.js');
var fmin = require('fmin/index.js');
var seedrandom = require('seedrandom');
var egm96 = require('egm96-universal');
var { PRDC_JSLAB_WEB_SERIAL_PORT } = require('../backend-web/serial-port');
var { createLazyNativeModule } = require('./jslab-wasm-native');
var { createLazyAlphaShape3DClass } = require('./jslab-wasm-alpha-shape');
var { getWasmModule, prepareWasmForCode } = require('./jslab-wasm-loader');
const { PRDC_JSLAB_SYMBOLIC_MATH } = require('./sym-math');
const { PRDC_APP_CONFIG } = require('../../config/config');

const { TraceMap, originalPositionFor } = require('@jridgewell/trace-mapping');

/**
 * Class for web source map.
 */
class PRDC_JSLAB_WEB_SOURCE_MAP {

  /**
   * Initializes the web source map instance.
   * @param {*} map Map.
   */
  constructor(map) {
    this.map = new TraceMap(map);
  }

  /**
   * Maps a generated source location to the original source.
   * @param {*} position Position.
   * @returns {*}
   */
  originalPositionFor(position) {
    return originalPositionFor(this.map, position);
  }

  /**
   * Releases resources owned by the instance.
   * @returns {void}
   */
  destroy() {}

}

/**
 * Class for env.
 */
class PRDC_JSLAB_ENV {

  /**
   * Returns an empty child-process list for the browser host.
   * @returns {Array<number>} No operating-system subprocesses.
   */
  listSubprocesses() {
    return [];
  }

  /**
   * Initializes the env instance.
   * @param {Object} jsl
   */
  constructor(jsl) {
    this.jsl = jsl;
    this.context = globalThis;
    this.runtime_scope = globalThis;
    this.is_worker = typeof WorkerGlobalScope != 'undefined' &&
      globalThis instanceof WorkerGlobalScope;
    this.debug = false;
    this.version = 'web';
    this.platform = 'web';
    this.process_pid = 0;
    this.recast = recast;
    this.babel_parser = babel_parser;
    this.SourceMapConsumer = PRDC_JSLAB_WEB_SOURCE_MAP;
    this.math = math;
    this.fmin = fmin;
    this.exports = ['debug', 'version', 'platform', 'web', 'buildShareLink', 'loadPyodide'];
    this.loadPyodide = this._loadPyodide.bind(this);
    this.bridge = this.is_worker ? globalThis.__JSLAB_WEB_BRIDGE__ || null : null;
    if(!this.is_worker) {
      try {
        if(globalThis.parent && globalThis.parent !== globalThis &&
            globalThis.parent.__JSLAB_WEB_BRIDGE__) {
          this.bridge = globalThis.parent.__JSLAB_WEB_BRIDGE__;
        } else if(globalThis.__JSLAB_WEB_BRIDGE__) {
          this.bridge = globalThis.__JSLAB_WEB_BRIDGE__;
        }
      } catch{}
    }
    this.runtime_info = this._getRuntimeInfo();
    const media = this.is_worker && globalThis.__JSLAB_WEB_MEDIA__;
    this.navigator = media ? { getGamepads: () => JSON.parse(this.bridge.getGamepads()), mediaDevices: {
      enumerateDevices: async () => JSON.parse(await media.enumerateDevices()),
      getUserMedia: constraints => media.getUserMedia(constraints)
    } } : globalThis.navigator;
    if(media) {
      this.requestBluetooth = async (identifier, options, _timeout, signal) => {
        signal?.throwIfAborted();
        if(identifier === undefined) return JSON.parse(await media.listBluetooth());
        const device = await media.selectBluetooth(identifier, options);
        signal?.throwIfAborted();
        return device;
      };
      this.bluetoothServices = async server => JSON.parse(await media.bluetoothServices(server));
      this.bluetoothBytes = value => Uint8Array.from(JSON.parse(media.bluetoothBytes(value)));
      this._getGamepad = id => JSON.parse(this.bridge.getGamepad(id));
      this.onGamepadEvent = (type, callback) => this._bindUIEvent(globalThis.window, type, callback);
      this.onGamepadConnection = callback => this.onGamepadEvent('gamepadconnected', callback);
      this.createAudioContext = () => media.createAudioContext();
      this.drawAudioWaveform = (analyser, context, width, height, stream) => media.drawWaveform(analyser, context, width, height, stream);
      this.createVideoReader = track => {
        const { id: reader, ready } = media.openVideoReader(track);
        return { ready, read: () => this.jsl.inter.execution.web_ui.request({ kind: 'media-frame', reader }, false),
          cancel: () => media.closeVideoReader(reader), releaseLock: () => media.closeVideoReader(reader) };
      };
      this.isRecordingTypeSupported = type => media.isRecordingTypeSupported(type);
      this.createMediaRecorder = (stream, options) => media.createRecorder(stream, options);
      this.startMediaRecorder = (recorder, timeslice) => media.startRecorder(recorder.jslab_recording_id, timeslice);
      this.stopMediaRecorder = recorder => media.stopRecorder(recorder.jslab_recording_id);
      this.discardMediaRecording = recorder => media.discardRecording(recorder.jslab_recording_id);
      this.saveMediaRecording = (recorder, target, options) => media.saveRecording(recorder.jslab_recording_id, target, options);
    }
    this.web = Object.freeze(Object.assign({}, this.runtime_info));
    this.native_module = createLazyNativeModule(function() {
      return getWasmModule('native');
    });
    this.AlphaShape3D = createLazyAlphaShape3DClass(function() {
      return getWasmModule('alpha');
    }, this);
    this.Cesium = this.context.Cesium || {};
    this.egm96 = egm96;
    this.seedRandom = seedrandom;
    this.SerialPort = PRDC_JSLAB_WEB_SERIAL_PORT;
    this.capabilities = {
      dialogs: false,
      filesystem_paths: true,
      child_process: false,
      pty: false,
      native_addons: false,
      native_module_wasm: !!(this.native_module && this.native_module.wasm === true),
      alpha_shape_3d_wasm: !!(this.AlphaShape3D && this.AlphaShape3D.available === true),
      desktop_windows: true,
      local_file: this.runtime_info.is_local_file,
      served: this.runtime_info.is_served,
      secure_context: this.runtime_info.is_secure_context,
      opfs: this.runtime_info.supports_opfs,
      save_picker: this.runtime_info.supports_save_picker,
      open_picker: this.runtime_info.supports_open_picker,
      directory_picker: this.runtime_info.supports_directory_picker,
      web_serial: this.runtime_info.supports_web_serial,
      local_storage: this.runtime_info.supports_local_storage,
      download_fallback: this.runtime_info.supports_download_fallback,
      workspace_storage_mode: this.runtime_info.workspace_storage_mode
    };
    this.processors_number = (typeof navigator != 'undefined' && navigator.hardwareConcurrency) || 4;
    this.online = typeof navigator == 'undefined' || typeof navigator.onLine == 'undefined'
      ? true
      : navigator.onLine;
    this.speech = typeof SpeechSynthesisUtterance != 'undefined'
      ? new SpeechSynthesisUtterance()
      : { text: '' };

    const schedule = this.context.setTimeout.bind(this.context);
    const cancel = this.context.clearTimeout.bind(this.context);
    if(this.is_worker || typeof this.context.requestAnimationFrame !== 'function') {
      this.context.requestAnimationFrame = function(callback) {
        return schedule(() => callback(performance.now()), 16);
      };
      this.context.cancelAnimationFrame = cancel;
    }
    if(this.is_worker || typeof this.context.requestIdleCallback !== 'function') {
      const budget = this.is_worker ? 5 : 0;
      this.context.requestIdleCallback = function(callback) {
        return schedule(() => callback({ didTimeout: false, timeRemaining: () => budget }), 1);
      };
      this.context.cancelIdleCallback = cancel;
    }
    this.setImmediate = (callback, ...args) => schedule(callback, 0, ...args);
    this.clearImmediate = cancel;
  }

  /**
   * Returns the capabilities.
   * @returns {Object}
   */
  getCapabilities() {
    return Object.assign({}, this.capabilities, {
      web: this.getRuntimeInfo()
    });
  }

  /**
   * Opens the managed Assistant window through the browser host.
   * @returns {*}
   */
  assistant() {
    if(this.bridge && typeof this.bridge.openAssistant == 'function') {
      return this.bridge.openAssistant();
    }
    return false;
  }

  /**
   * Opens Simulate when the browser host provides an integration.
   * @param {*} filepath
   * @param {Object} options Options for the operation.
   * @returns {Promise<*>}
   */
  async simulate(filepath, options) {
    if(this.bridge && typeof this.bridge.openSimulate == 'function') {
      return PRDC_JSLAB_SANDBOX_SIMULATE._runRequest(this.jsl, options, async parameters => {
        const library = await this._getSimulateValues();
        return library.safeWorkspaceValue(parameters);
      }, (options, id) => this.bridge.openSimulate(filepath, options, id), id => this.bridge.cancelSimulate(id));
    }
    return false;
  }

  /**
   * Loads compiler-owned value helpers only when Simulate uses the workspace.
   * @returns {Promise<Object>} Compiler value conversion API.
   */
  async _getSimulateValues() {
    if(!this._simulate_values) {
      this._simulate_values = (async () => {
        const url = await this.bridge.getSimulateLibraryURL();
        const module = await import(url);
        return module.default;
      })().catch(error => {
        this._simulate_values = null;
        throw error;
      });
    }
    return this._simulate_values;
  }

  /**
   * Resolves a model expression without beginning a second user execution.
   * @param {string} expression Workspace expression.
   * @param {string} [request_id] Script operation that requested the expression.
   * @returns {Promise<Object>} Safe value or structured expression error.
   */
  _resolveSimulateValue(expression, request_id) {
    return PRDC_JSLAB_SANDBOX_SIMULATE._resolveWorkspaceValue(this.jsl, expression,
      async () => (await this._getSimulateValues()).safeWorkspaceValue, request_id);
  }

  /**
   * Loads a figure-owned native scene without downloading compiler catalogs.
   * @param {string} xml Compiler scene description.
   * @param {Array} time Simulation times.
   * @param {Object} variables Referenced simulation series.
   * @param {Object} [resources={}] Referenced CAD and material bytes.
   * @param {AbortSignal} [signal] Cancels an abandoned animation setup.
   * @returns {Promise<Object>} Native scene instance.
   */
  async _createSimulateScene(xml, time, variables, resources = {}, signal) {
    const module = await import(new URL('scene.js', PRDC_JSLAB_SIMULATE_ASSETS.getCodeRoot()).href);
    signal?.throwIfAborted();
    // The sandbox workspace removes browser globals, including caches.
    // Keep persistence in the owning application rather than exposing it as a
    // workspace variable or downloading the same scene core in another worker.
    var owner = globalThis.parent && globalThis.parent.__JSLAB_WEB_BRIDGE__ ? globalThis.parent : globalThis;
    return module.PRDC_OMJSL_SCENE.create(xml, time, variables, resources,
      { cacheStorage: owner.caches, signal });
  }

  /**
   * Keeps component-owned window controls available after workspace interruption.
   * @param {*} target
   * @param {*} type
   * @param {Function} callback
   * @param {Object} options Options for the operation.
   * @returns {Function|undefined} Listener disposal callback when using the worker bridge.
   */
  _bindUIEvent(target, type, callback, options) {
    return this.jsl.inter.execution.remote_ui?.listenPersistent(target, type, callback, options);
  }

  /**
   * Returns the private simulation services shared by all platform environments.
   * @returns {Object} Sandbox simulation helper.
   */
  _getSimulate() {
    if(!this._simulate) {
      this._simulate = new PRDC_JSLAB_SANDBOX_SIMULATE(this);
    }
    return this._simulate;
  }

  /**
   * Publishes a complete simulation result as one lossless workspace value.
   * @param {...*} args
   * @returns {*}
   */
  _publishSimulateResult(...args) {
    return this._getSimulate()._publishSimulateResult(...args);
  }

  /**
   * Extracts moving MultiBody frame coordinates from the last simulation.
   * @param {...*} args
   * @returns {*}
   */
  _simulateAnimationData(...args) {
    return this._getSimulate()._simulateAnimationData(...args);
  }

  /**
   * Copies only serializable numeric fields from Plotly's managed camera object.
   * @param {...*} args
   * @returns {*}
   */
  _simulateCameraSnapshot(...args) {
    return this._getSimulate()._simulateCameraSnapshot(...args);
  }

  /**
   * Calculates a bounded orthographic scene scale for wheel zoom.
   * @param {...*} args
   * @returns {*}
   */
  _simulateZoomScale(...args) {
    return this._getSimulate()._simulateZoomScale(...args);
  }

  /**
   * Opens a shared JSLAB 3D mechanism figure with a time slider.
   * @param {...*} args
   * @returns {*}
   */
  _openSimulateAnimation(...args) {
    return this._getSimulate()._openSimulateAnimation(...args);
  }

  /**
   * System terminals are available only in the desktop application.
   * @param {*} action
   * @param {*} data
   * @returns {boolean}
   */
  terminal(action, data) {
    return false;
  }

  /**
   * Handles terminal on.
   * @param {*} id Id.
   * @param {*} type Type.
   * @param {Function} callback Callback.
   * @returns {boolean}
   */
  terminalOn(id, type, callback) {
    return false;
  }

  /**
   * Handles terminal off.
   * @param {*} id Id.
   * @param {*} type Type.
   * @param {Function} callback Callback.
   * @returns {boolean}
   */
  terminalOff(id, type, callback) {
    return false;
  }

  /**
   * Loads the Pyodide startup only when symbolic math is requested.
   * @param {Object} [options] Pyodide initialization options.
   * @returns {Promise<Object>} Initialized Pyodide runtime.
   */
  async _loadPyodide(options = {}) {
    var normalized_options = Object.assign({}, options);
    var app_location = this._getAppLocation();
    var index_url = String(normalized_options.indexURL || './lib/sympy-0.26.2/');
    if(index_url.startsWith('/lib/')) {
      index_url = '.' + index_url;
    }
    index_url = new URL(index_url, app_location).href;
    if(!index_url.endsWith('/')) {
      index_url += '/';
    }
    normalized_options.indexURL = index_url;
    const factory = await PRDC_JSLAB_SYMBOLIC_MATH._loadSymbolicFactory(new URL('pyodide.js', index_url), 'loadPyodide');
    return factory(normalized_options);
  }

  /**
   * Resolves the application URL when running in a sandbox frame or worker.
   * @returns {*}
   */
  _getAppLocation() {
    var app_location;
    try {
      app_location = typeof globalThis.importScripts == 'function'
        ? new URL('../', globalThis.location.href).href
        : globalThis.parent && globalThis.parent.location
          ? globalThis.parent.location.href
          : globalThis.location.href;
    } catch{
      app_location = globalThis.location.href;
    }
    return app_location;
  }

  /**
   * Opens a TIFF from the current browser workspace.
   * @param {string} file_path Raster path.
   * @returns {Promise<Object>} GeoTIFF file.
   */
  async openGeoTIFF(file_path) {
    const path = this.pathResolve(file_path);
    const asset = new URL('lib/geotiff/geotiff.js', this._getAppLocation()).href;
    await PRDC_JSLAB_WEB_FILES.loadScript(asset, () => typeof globalThis.GeoTIFF?.fromArrayBuffer === 'function');
    const codec = globalThis.GeoTIFF;
    if(this._isWorkspacePath(path) && typeof this.bridge?.readWorkspaceFileRange === 'function') {
      const signal = this.jsl.inter.execution?.signal();
      return codec.GeoTIFF.fromSource({
        fetch: slices => Promise.all(slices.map(async ({ offset, length }) => {
          signal?.throwIfAborted();
          const { bytes } = await this.bridge.readWorkspaceFileRange(path, offset, length);
          signal?.throwIfAborted();
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        }))
      }, undefined, signal);
    }
    const bytes = this.readFileSync(path);
    if(!bytes) throw new Error(/* lang-fixed */ 'Failed to read GeoTIFF: ' + path);
    return codec.fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  }

  /**
   * Loads the shared MAT-file codec in a browser sandbox or numerical worker.
   * @returns {Promise<Object>} Initialized Emscripten module.
   */
  async getMatFileWasm() {
    if(!this._mat_file_wasm) {
      const asset = new URL('wasm/native/mat_file.js', this._getAppLocation()).href;
      await PRDC_JSLAB_WEB_FILES.loadScript(asset, () => typeof globalThis.PRDC_JSLAB_MAT_FILE_FACTORY === 'function');
      this._mat_file_wasm ??= globalThis.PRDC_JSLAB_MAT_FILE_FACTORY();
    }
    return this._mat_file_wasm;
  }

  /**
   * Loads the HDF5 codec in the browser sandbox or numerical worker.
   * @returns {Promise<Object>} Initialized h5wasm module.
   */
  async getHdf5Wasm() {
    const asset = new URL('lib/h5wasm/h5wasm.js', this._getAppLocation()).href;
    await PRDC_JSLAB_WEB_FILES.loadScript(asset, () => typeof globalThis.h5wasm?.File === 'function');
    await globalThis.h5wasm.ready;
    return globalThis.h5wasm;
  }

  /**
   * Mounts a sliceable browser file for h5wasm's synchronous worker filesystem.
   * @param {string} file_path Sandbox file path.
   * @param {Blob} [blob] Already opened file.
   * @returns {Promise<Object|undefined>} Mount and codec, when running in a worker.
   */
  async openHdf5Range(file_path, blob) {
    if(typeof globalThis.FileReaderSync !== 'function') return;
    const [codec, source] = await Promise.all([this.getHdf5Wasm(), blob ?? this.openScientificFileBlob(file_path)]);
    const { FS } = codec;
    const directory = '/jslab-hdf5-source-' + (this._hdf5_mount_sequence = (this._hdf5_mount_sequence ?? 0) + 1);
    const name = 'data.h5';
    FS.mkdir(directory);
    try {
      FS.mount(FS.filesystems.WORKERFS, { blobs: [{ name, data: source }] }, directory);
    } catch(error) {
      FS.rmdir(directory);
      throw error;
    }
    return { codec, filename: directory + '/' + name, close: () => {
      FS.unmount(directory);
      FS.rmdir(directory);
    } };
  }

  /**
   * Buffers HDF5 writes against a browser file and publishes only the changed ranges.
   * @param {string} path Workspace file path.
   * @param {Function} update Synchronous codec operation.
   * @param {AbortSignal} [signal] Operation lifetime.
   * @returns {Promise<boolean>} Whether the range backend handled the update.
   */
  async updateHdf5Range(path, update, signal) {
    if(typeof globalThis.FileReaderSync !== 'function' || !this._isWorkspacePath(path) ||
        typeof this.bridge?.patchWorkspaceFile !== 'function') return false;
    const blob = await this.openScientificFileBlob(path);
    if(!(blob instanceof File)) return false;
    const mount = await this.openHdf5Range(path, blob);
    const patches = [];
    const reads = [];
    const reader = new FileReaderSync();
    let size = blob.size;
    const node = mount.codec.FS.lookupPath(mount.filename).node;
    node.stream_ops = { ...node.stream_ops,
      read(stream, buffer, offset, length, position) {
        const count = Math.max(0, Math.min(length, size - position));
        if(!count) return 0;
        const destination = buffer.subarray(offset, offset + count);
        destination.fill(0);
        if(position < blob.size) {
          const original = new Uint8Array(reader.readAsArrayBuffer(blob.slice(position, position + count)));
          destination.set(original);
          reads.push({ position, data: original });
        }
        for(const { position: start, data } of patches) {
          const lower = Math.max(position, start);
          const upper = Math.min(position + count, start + data.length);
          if(lower < upper) destination.set(data.subarray(lower - start, upper - start), lower - position);
        }
        return count;
      },
      write(stream, buffer, offset, length, position) {
        patches.push({ position, data: buffer.slice(offset, offset + length) });
        size = Math.max(size, position + length);
        node.size = size;
        return length;
      }
    };
    node.node_ops = { ...node.node_ops,
      setattr: (entry, attributes) => {
        const resize = attributes.size;
        if(resize !== undefined) {
          if(resize < size) throw new Error(/* lang-fixed */ 'HDF5 indexed updates cannot truncate the source');
          size = resize;
          entry.size = size;
        }
      }
    };
    try {
      signal?.throwIfAborted();
      update(mount.codec, mount.filename, new Uint8Array(reader.readAsArrayBuffer(blob.slice(0, 128))));
    } finally {
      mount.close();
    }
    signal?.throwIfAborted();
    if(patches.length || size !== blob.size) {
      await this.bridge.patchWorkspaceFile(path, { size, patches, reads, expectedSize: blob.size, modified: blob.lastModified });
    }
    return true;
  }

  /**
   * Loads the shared Parquet codec and Arrow table bindings in a browser or worker.
   * @returns {Promise<Object>} Parquet and Arrow libraries.
   */
  getParquetCodecs() {
    this._parquet_codecs ??= (async () => {
      const base = new URL('lib/parquet/', this._getAppLocation());
      const [wasm] = await Promise.all([
        import(new URL('parquet_wasm.js', base).href),
        PRDC_JSLAB_WEB_FILES.loadScript(new URL('Arrow.es2015.min.js', base).href,
          () => typeof globalThis.Arrow?.tableFromIPC === 'function')
      ]);
      await wasm.default();
      return { wasm, arrow: globalThis.Arrow };
    })();
    return this._parquet_codecs;
  }

  /**
   * Lazily loads the JavaScript FITS parser into the current browser sandbox.
   * @returns {Promise<Object>} FITS codec for the frame or worker.
   */
  async getFITSCodec() {
    const asset = new URL('lib/jsfitsio/jsfitsio.min.js', this._getAppLocation()).href;
    await PRDC_JSLAB_WEB_FILES.loadScript(asset, () => typeof globalThis.jsfitsio?.FITSWriter === 'function');
    return globalThis.jsfitsio;
  }

  /**
   * Lazily initializes the shared CFITSIO WebAssembly codec in the browser.
   * @returns {Promise<Object>} Shared CFITSIO image codec.
   */
  async getFitsFileWasm() {
    if(!this._fits_file_wasm) {
      const asset = new URL('wasm/native/fits_file.js', this._getAppLocation()).href;
      await PRDC_JSLAB_WEB_FILES.loadScript(asset, () => typeof globalThis.PRDC_JSLAB_FITS_FILE_FACTORY === 'function');
      this._fits_file_wasm ??= globalThis.PRDC_JSLAB_FITS_FILE_FACTORY();
    }
    return this._fits_file_wasm;
  }

  /**
   * Loads the NetCDF-C WASM codec in the browser frame or worker.
   * @returns {Promise<Object>} NetCDF bindings and virtual filesystem.
   */
  getNetCDFWasm() {
    this._netcdf_wasm ??= (async () => {
      const base = new URL('lib/netcdf4-wasm/', this._getAppLocation());
      const [{ default: factory }, { WasmModuleLoader }] = await Promise.all([
        import(new URL('netcdf4-wasm.js', base).href), import(new URL('wasm-module.js', base).href)
      ]);
      const module = await factory();
      return Object.assign(module, WasmModuleLoader.wrapModule(module));
    })();
    return this._netcdf_wasm;
  }

  /**
   * Reads the current scientific workspace file before preparing an update.
   * @param {string} path Workspace path.
   * @returns {Promise<Uint8Array|undefined>} Current bytes if present.
   */
  async readScientificFileSnapshot(path) {
    if(this._isWorkspacePath(path) && this.bridge?.readWorkspaceFileSnapshot) {
      return this.bridge.readWorkspaceFileSnapshot(path);
    }
    return this.checkFile(path) ? this.readFileSync(path) : undefined;
  }

  /**
   * Opens a sliceable file for scientific codecs that accept a Blob.
   * @param {string} path Absolute sandbox path.
   * @returns {Promise<Blob>} File contents with random access.
   */
  async openScientificFileBlob(path) {
    if(this._isWorkspacePath(path) && this.bridge?.openWorkspaceFileBlob) {
      return this.bridge.openWorkspaceFileBlob(path);
    }
    const bytes = this.readFileSync(path);
    if(!bytes) throw new Error(/* lang-fixed */ 'File not found: ' + path);
    return new Blob([bytes]);
  }

  /**
   * Opens synchronous binary operations on a cached browser workspace file.
   * @param {string} file_path Workspace path.
   * @param {string} mode Read, write or append permissions.
   * @returns {Object} Binary range adapter.
   */
  openBinaryFile(file_path, mode) {
    const path = this.pathResolve(file_path);
    const bridge = this.bridge;
    if(!this._isWorkspacePath(path) || typeof bridge?.prepareWorkspaceBinaryFileSync !== 'function') {
      throw new Error(/* lang-fixed */ 'Binary file access requires a supported browser workspace');
    }
    const size = () => {
      const entry = this._lstatPath(path);
      if(!entry || entry.isdir) throw new Error(/* lang-fixed */ 'Binary file is no longer available');
      return entry.size;
    };
    bridge.prepareWorkspaceBinaryFileSync(path, mode);
    return {
      size,
      read: (buffer, offset) => {
        const bytes = JSON.parse(bridge.readWorkspaceBinaryRangeSync(path, offset, buffer.length));
        buffer.set(bytes);
        return bytes.length;
      },
      write: (buffer, offset) => {
        bridge.writeWorkspaceBinaryRangeSync(path, buffer, mode.startsWith('a') ? -1 : offset);
        return buffer.length;
      },
      close: () => {}
    };
  }

  /**
   * Opens a read-only range reader for a workspace file in the browser.
   * @param {string} path Workspace path.
   * @param {number} offset Starting byte offset.
   * @param {number} limit Maximum byte length.
   * @param {boolean} writable Whether write access was requested.
   * @returns {Promise<Object>} Browser range adapter.
   */
  async openMappedFile(path, offset, limit, writable) {
    if(writable) throw new Error(/* lang-fixed */ 'Browser file views are read-only');
    if(!this._isWorkspacePath(path) || !this.bridge?.readWorkspaceFileRange) {
      throw new Error(/* lang-fixed */ 'Browser file views require a workspace path');
    }
    const { size } = await this.bridge.readWorkspaceFileRange(path, offset, 0);
    if(size < offset) throw new RangeError(/* lang-fixed */ 'File mapping starts outside the file');
    return { native: false, length: Math.min(size - offset, limit),
      read: async (position, count) => {
        const { bytes } = await this.bridge.readWorkspaceFileRange(path, offset + position, count);
        if(bytes.length !== count) throw new Error(/* lang-fixed */ 'The workspace file was truncated');
        return bytes;
      },
      close: () => {} };
  }

  /**
   * Publishes a complete scientific data file through the browser workspace service.
   * @param {string} path Destination.
   * @param {Uint8Array} bytes New snapshot.
   * @param {Uint8Array|undefined} previous Snapshot used when updating.
   * @param {string} mode Create or update.
   * @returns {Promise<boolean>} Whether the snapshot was written.
   */
  async writeScientificFile(path, bytes, previous, mode) {
    if(!this._isWorkspacePath(path) || !this.bridge?.replaceWorkspaceFileSnapshot) {
      return this.writeFileSync(path, bytes);
    }
    const expected = mode === 'create' ? await this.readScientificFileSnapshot(path) : previous;
    await this.bridge.replaceWorkspaceFileSnapshot(path, bytes, expected);
    return true;
  }

  /**
   * Opens a browser SQLite connection in a dedicated worker.
   * @param {string} file_path Database path.
   * @param {string} mode Connection mode.
   * @returns {Promise<Object>} SQLite adapter.
   */
  openSQLite(file_path, mode) {
    const base = this._getAppLocation();
    if(file_path === ':memory:') return PRDC_JSLAB_WEB_DATABASE_ADAPTER.open(base, file_path, mode);
    const path = this.pathNormalize(file_path);
    if(!this._isWorkspacePath(path) || !this.bridge?.readWorkspaceFileSnapshot) {
      throw new Error(/* lang-fixed */ 'Select a SQLite database in the browser workspace.');
    }
    return PRDC_JSLAB_WEB_DATABASE_ADAPTER.open(base, path, mode, {
      read: () => this.bridge.readWorkspaceFileSnapshot(path),
      replace: (bytes, expected) => this.bridge.replaceWorkspaceFileSnapshot(path, bytes, expected)
    });
  }

  /**
   * Loads the bundled Cesium ephemeris on demand in the browser sandbox.
   * @returns {Promise<Object>} Cesium API.
   */
  async getAstronomyCesium() {
    const asset = new URL('lib/Cesium-1.124/Cesium.js', this._getAppLocation());
    if(!this.Cesium?.Simon1994PlanetaryPositions) {
      await PRDC_JSLAB_WEB_FILES.loadScript(asset.href, () => Boolean(globalThis.Cesium?.Simon1994PlanetaryPositions));
      this.Cesium = globalThis.Cesium;
    }
    this.Cesium?.buildModuleUrl?.setBaseUrl(new URL('./', asset).href);
    return this.Cesium;
  }

  /**
   * Initializes Giac from the web distribution on first use.
   * @returns {Promise<*>}
   */
  async _loadGiac() {
    const folder = new URL('lib/' + PRDC_APP_CONFIG.GIAC_BUNDLE + '/', this._getAppLocation());
    const factory = await PRDC_JSLAB_SYMBOLIC_MATH._loadSymbolicFactory(new URL('giac.js', folder), 'createJslabGiac');
    return factory({ locateFile: file => new URL(file, folder).href });
  }

  /**
   * Detects browser runtime mode and available capabilities locally.
   * @returns {Object}
   */
  _detectRuntimeInfo() {
    return PRDC_JSLAB_WEB_BROWSER.runtimeInfo();
  }

  /**
   * Resolves runtime info from the shell bridge when available.
   * @returns {Object}
   */
  _getRuntimeInfo() {
    var runtime_info;

    if(this.bridge && typeof this.bridge.getRuntimeInfo == 'function') {
      try {
        runtime_info = this.bridge.getRuntimeInfo();
      } catch{}
    }

    if(!runtime_info || typeof runtime_info != 'object') {
      runtime_info = this._detectRuntimeInfo();
    }

    return Object.assign({}, runtime_info);
  }

  /**
   * Returns a copy of the browser runtime descriptor.
   * @returns {Object}
   */
  getRuntimeInfo() {
    return Object.assign({}, this.runtime_info);
  }

  /**
   * Handles report unavailable.
   * @param {string} feature
   * @param {boolean} [throw_flag=true]
   * @returns {false}
   */
  reportUnavailable(feature, throw_flag = true) {
    var message = String(feature || 'This feature') + ' is not available in web mode.';
    if(this.jsl && typeof this.jsl.emitUnavailable == 'function') {
      this.jsl.emitUnavailable(message);
    }
    if(throw_flag) {
      throw new Error(message);
    }
    return false;
  }

  /**
   * Handles disp.
   * @param {...*} args
   * @returns {void}
   */
  disp(...args) {
    if(this.jsl && typeof this.jsl.emitRuntimeMessage == 'function') {
      args.forEach((value) => {
        var structured = value !== null && (typeof value === 'object' || typeof value === 'function');
        this.jsl.emitRuntimeMessage(structured ? this.jsl.inter.format._consoleValue(value) : String(value),
          structured ? 'console-value' : 'info');
      });
    }
  }

  /**
   * Writes text through the browser or worker UI clipboard bridge.
   * @param {string} text
   * @returns {Promise<*>}
   */
  async copyText(text) {
    var value = String(text);
    if(this.jsl.inter.execution?.web_ui) {
      return this.jsl.inter.execution.web_ui.request({ kind: 'clipboard-write', text: value });
    }
    const clipboard = this.navigator?.clipboard;
    if(clipboard?.writeText) {
      await clipboard.writeText(value);
      return true;
    }
    throw new Error('Clipboard is not available in this context.');
  }

  /**
   * Handles warn.
   * @param {...*} args
   * @returns {void}
   */
  warn(...args) {
    if(this.jsl && typeof this.jsl.emitRuntimeMessage == 'function') {
      this.jsl.emitRuntimeMessage(args.join(' '), 'warn');
    }
  }

  /**
   * Handles disp monospaced.
   * @param {string} text Text.
   * @returns {void}
   */
  dispMonospaced(text) {
    if(this.jsl && typeof this.jsl.emitRuntimeMessage == 'function') {
      this.jsl.emitRuntimeMessage(String(text), 'monospaced');
    }
  }

  /**
   * Handles disp latex.
   * @param {string} text Text.
   * @returns {void}
   */
  dispLatex(text) {
    if(this.jsl && typeof this.jsl.emitRuntimeMessage == 'function') {
      this.jsl.emitRuntimeMessage(String(text), 'latex');
    }
  }

  /**
   * Handles clc.
   * @returns {void}
   */
  clc() {
    this.jsl?.inter?.format?._clearConsoleObjects();
    if(this.jsl && typeof this.jsl.emitRuntimeMessage == 'function') {
      this.jsl.emitRuntimeMessage('', 'clear');
    }
  }

  /**
   * Handles beep.
   * @returns {boolean}
   */
  beep() {
    var context;
    var oscillator;
    var gain;
    if(typeof globalThis.AudioContext != 'function' &&
        typeof globalThis.webkitAudioContext != 'function') {
      return false;
    }
    try {
      context = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
      oscillator = context.createOscillator();
      gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = 880;
      gain.gain.value = 0.05;
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.08);
      oscillator.onended = function() {
        try {
          context.close();
        } catch{}
      };
      return true;
    } catch{}
    return false;
  }

  /**
   * Handles show ans.
   * @param {string} text
   * @returns {void}
   */
  showAns(text) {
    if(this.jsl && typeof this.jsl.emitRuntimeMessage == 'function') {
      this.jsl.emitRuntimeMessage(text, 'ans');
    }
  }

  /**
   * Sets workspace.
   * @returns {void}
   */
  setWorkspace() {
    if(this.jsl && typeof this.jsl.onWorkspaceUpdated == 'function') {
      this.jsl.onWorkspaceUpdated();
    }
  }

  /**
   * Sets stats.
   * @param {*} stats Stats.
   * @returns {void}
   */
  setStats(stats) {
    if(this.jsl && typeof this.jsl.onStatsUpdated == 'function') {
      this.jsl.onStatsUpdated(stats);
    }
  }

  /**
   * Sets status.
   * @param {*} state State.
   * @param {*} txt Txt.
   * @returns {void}
   */
  setStatus(state, txt) {
    if(this.jsl && typeof this.jsl.onStatusUpdated == 'function') {
      this.jsl.onStatusUpdated(state, txt);
    }
  }

  /**
   * Handles code evaluating.
   * @returns {void}
   */
  codeEvaluating() {}

  /**
   * Handles code evaluated.
   * @returns {void}
   */
  codeEvaluated() {}

  /**
   * Stops subprocesses.
   * @returns {void}
   */
  stopSubprocesses() {}

  /**
   * Handles interrupt execution.
   * @returns {void}
   */
  interruptExecution() {
    if(this.jsl.inter.execution.debugger_runtime) {
      this.jsl.inter.execution.debugger_runtime.interrupt();
      return;
    }
    throw new Error('Use the isolated worker debugger to interrupt browser execution.');
  }

  /**
   * Applies debugger configuration from numerical worker scripts.
   * @param {string} method
   * @param {Object} [args]
   * @returns {Object}
   */
  debugCommand(method, args = {}) {
    const debugger_runtime = this.jsl.inter.execution.debugger_runtime;
    if(!debugger_runtime) {
      throw Error('Enable the Worker debugger for debugger commands.');
    }
    switch(method) {
      case 'get_debug_state': return { state: debugger_runtime.active ? 'running' : 'idle',
        breakpoints: Array.from(debugger_runtime.breakpoints.values()), pause_on_exceptions: debugger_runtime.pause_on_exceptions };
      case 'set_breakpoint': {
        const id = args.path + ':' + args.line;
        debugger_runtime.breakpoints.set(id, { ...args, id, enabled: args.enabled !== false });
        break;
      }
      case 'remove_breakpoint': debugger_runtime.breakpoints.delete(args.id); break;
      case 'clear_breakpoints': debugger_runtime.breakpoints.clear(); debugger_runtime.pause_on_exceptions = 'none'; break;
      case 'set_exception_pause': debugger_runtime.pause_on_exceptions = args.state; break;
      default: throw Error('This command must run in the debugger console.');
    }
    (this.jsl.inter.execution._send || globalThis.postMessage.bind(globalThis))({ type: 'debug-settings', settings: {
      breakpoints: Array.from(debugger_runtime.breakpoints.values()), pause_on_exceptions: debugger_runtime.pause_on_exceptions
    } });
    return { success: true };
  }

  /**
   * Adds path sep.
   * @param {*} path_in Path in.
   * @returns {*}
   */
  addPathSep(path_in) {
    var out = String(path_in || '');
    return out.endsWith('/') ? out : out + '/';
  }

  /**
   * Requests a restart of the browser sandbox worker.
   * @returns {void}
   */
  resetSandbox() {
    this._requestReset('sandbox');
  }

  /**
   * Requests a reload of the browser application.
   * @returns {void}
   */
  resetApp() {
    this._requestReset('app');
  }

  /**
   * Routes a reset command to the browser host.
   * @param {string} action Requested reset scope.
   * @returns {void}
   */
  _requestReset(action) {
    if(this.is_worker) {
      this.jsl.inter.execution._send?.({ type: 'runtime-reset', action });
    } else {
      this.bridge?.resetRuntime(action);
    }
  }

  /**
   * Handles path is absolute.
   * @param {*} path_in Path in.
   * @returns {*}
   */
  pathIsAbsolute(path_in) {
    return String(path_in || '').startsWith('/');
  }

  /**
   * Handles path normalize.
   * @param {*} path_in Path in.
   * @returns {*}
   */
  pathNormalize(path_in) {
    var path_value = String(path_in || '').replace(/\\/g, '/').replace(/\/+/g, '/');
    var is_absolute = path_value.startsWith('/');
    var parts = path_value.split('/');
    var normalized = [];
    parts.forEach(function(part) {
      if(!part || part == '.') {
        return;
      }
      if(part == '..') {
        if(normalized.length && normalized[normalized.length - 1] != '..') {
          normalized.pop();
        } else if(!is_absolute) {
          normalized.push(part);
        }
      } else {
        normalized.push(part);
      }
    });
    return (is_absolute ? '/' : '') + normalized.join('/');
  }

  /**
   * Handles path join.
   * @returns {*}
   */
  pathJoin() {
    return this.pathNormalize([].slice.call(arguments).join('/'));
  }

  /**
   * Handles path sep.
   * @returns {string}
   */
  pathSep() {
    return '/';
  }

  /**
   * Handles path dir name.
   * @param {*} path_in Path in.
   * @returns {*}
   */
  pathDirName(path_in) {
    var normalized = this.pathNormalize(path_in);
    var idx = normalized.lastIndexOf('/');
    return idx >= 0 ? normalized.slice(0, idx) || '/' : '.';
  }

  /**
   * Returns the final path component, including its extension.
   * @param {string} path_in Input path.
   * @returns {string} Final path component.
   */
  pathBaseName(path_in) {
    return PRDC_JSLAB_WEB_NODE_PATH.basename(path_in);
  }

  /**
   * Returns the final filename without its extension.
   * @param {string} path_in Input path.
   * @returns {string} Filename without its extension.
   */
  pathFileName(path_in) {
    return PRDC_JSLAB_WEB_NODE_PATH.basename(path_in, this.pathExtName(path_in));
  }

  /**
   * Returns the final filename extension, including the leading dot.
   * @param {string} path_in Input path.
   * @returns {string} Filename extension.
   */
  pathExtName(path_in) {
    return PRDC_JSLAB_WEB_NODE_PATH.extname(path_in);
  }

  /**
   * Handles path resolve.
   * @param {*} path_in Path in.
   * @returns {*}
   */
  pathResolve(path_in) {
    var path_value = String(path_in || '');
    if(!path_value.length) {
      return this.pathNormalize(this.jsl && this.jsl.current_path ? this.jsl.current_path : '/workspace/');
    }
    if(this.pathIsAbsolute(path_value)) {
      return this.pathNormalize(path_value);
    }
    var base_path = this.jsl && typeof this.jsl.current_path == 'string' && this.jsl.current_path.length
      ? this.jsl.current_path
      : '/workspace/';
    return this.pathNormalize(this.pathJoin(base_path, path_value));
  }

  /**
   * Handles path relative.
   * @param {*} from_path From path.
   * @param {*} to_path To path.
   * @returns {*}
   */
  pathRelative(from_path, to_path) {
    return PRDC_JSLAB_WEB_NODE_PATH.relative(this.pathResolve(from_path), this.pathResolve(to_path));
  }

  /**
   * Saves a directory in the application search paths.
   * @param {string} path Directory to save.
   * @returns {void}
   */
  savePath(path) {
    const saved_paths = this.bridge?.updateWorkspaceSearchPath?.('add', this.pathResolve(path));
    if(saved_paths) this.jsl.setSavedPaths(Array.from(saved_paths));
  }

  /**
   * Removes a directory from the application search paths.
   * @param {string} path Directory to remove.
   * @returns {void}
   */
  removePath(path) {
    const saved_paths = this.bridge?.updateWorkspaceSearchPath?.('remove', this.pathResolve(path));
    if(saved_paths) this.jsl.setSavedPaths(Array.from(saved_paths));
  }

  /**
   * Sends diary control to the common Command Window.
   * @param {string} action Diary mode.
   * @param {string} [file_path] Workspace transcript path.
   * @returns {void}
   */
  diary(action, file_path) {
    this.bridge?.sendMainWindow?.('diary', { action, file_path });
  }

  /**
   * Clears storage.
   * @returns {*}
   */
  clearStorage() {
    if(this.bridge && typeof this.bridge.clearWorkspaceStorage == 'function') {
      var result = this.bridge.clearWorkspaceStorage();
      if(this.jsl && typeof this.jsl.onWorkspaceUpdated == 'function') {
        this.jsl.onWorkspaceUpdated();
      }
      return result;
    }
    return this.reportUnavailable('Workspace storage reset');
  }

  /**
   * Checks directory.
   * @param {*} path_in Path in.
   * @returns {*}
   */
  checkDirectory(path_in) {
    var normalized = this.pathNormalize(this.pathResolve(path_in));
    if(normalized == '/workspace' || normalized == '/workspace/' ||
        normalized == '/html' || normalized == '/html/' ||
        normalized == '/docs' || normalized == '/docs/' ||
        normalized == '/font' || normalized == '/font/' ||
        normalized == '/img' || normalized == '/img/' ||
        normalized == '/css' || normalized == '/css/' ||
        normalized == '/lib' || normalized == '/lib/' ||
        normalized == '/js' || normalized == '/js/' ||
        normalized == '/includes' || normalized == '/includes/') {
      return true;
    }
    if(this.bridge && typeof this.bridge.existsWorkspaceDirectorySync == 'function') {
      return this.bridge.existsWorkspaceDirectorySync(normalized);
    }
    return false;
  }

  /**
   * Opens the shared directory prompt for a script outside the active search paths.
   * @param {string} script_path Script path.
   * @returns {boolean} Whether execution is waiting for a directory choice.
   */
  checkScriptDir(script_path) {
    const dir = this.addPathSep(this.pathDirName(script_path));
    if(!this.bridge?.sendMainWindow || dir === this.jsl.current_path || this.jsl.saved_paths.includes(dir)) return false;
    this.bridge.sendMainWindow('unknown-script-dir', script_path);
    return true;
  }

  /**
   * Handles cd.
   * @param {*} new_path New path.
   * @returns {boolean}
   */
  cd(new_path) {
    if(this.jsl && typeof this.jsl.setPath == 'function') {
      new_path = this.pathResolve(new_path);
      const selected = this.bridge?.changeWorkspaceDirectory ? this.bridge.changeWorkspaceDirectory(new_path) : new_path;
      if(selected) this.jsl.setPath(selected);
      return Boolean(selected);
    }
    return false;
  }

  /**
   * Provides the bundled examples in the workspace.
   * @returns {Promise<string>} Virtual examples path.
   */
  prepareExamples() {
    return this.bridge.prepareExamples();
  }

  /**
   * Handles editor.
   * @returns {*}
   */
  editor() {
    if(this.bridge && typeof this.bridge.openEditorFile == 'function') {
      return this.bridge.openEditorFile(...arguments);
    }
    return this.reportUnavailable('Desktop editor integration');
  }

  /**
   * Compiles a TeX source through the browser host.
   * @param {string} file Workspace source path.
   * @returns {Promise<Object|boolean>} Build result.
   */
  async compileLatex(file) {
    if(typeof file !== 'string' || !file.trim()) return false;
    if(!this.bridge?.compileLatex) return this.reportUnavailable('compileLatex');
    const controller = new AbortController();
    const unregister = this.jsl.addForCleanup(controller, () => controller.abort());
    try {
      return await this.bridge.compileLatex(this.pathResolve(file), controller.signal);
    } finally {
      unregister();
    }
  }

  /**
   * Opens the browser LaTeX Editor with a path in the workspace.
   * @param {string} [file] Workspace folder or source document.
   * @param {string} [main] Main source relative to the project.
   * @returns {Promise<boolean>} Whether the editor opened.
   */
  editLatex(file, main) {
    if(file != null && (typeof file !== 'string' || !file.trim())) return Promise.resolve(false);
    return this.bridge?.openLatexEditor?.(file == null ? undefined : this.pathResolve(file), main) ??
      this.reportUnavailable('editLatex');
  }

  /**
   * Handles info.
   * @returns {*}
   */
  info() {
    if(this.bridge && typeof this.bridge.openMainDialog == 'function') {
      this.bridge.openMainDialog('info-container');
      return true;
    }
    return this.reportUnavailable('Desktop info dialog');
  }

  /**
   * Handles settings.
   * @returns {*}
   */
  settings() {
    if(this.bridge && typeof this.bridge.openMainDialog == 'function') {
      this.bridge.openMainDialog('settings-container');
      return true;
    }
    return this.reportUnavailable('Desktop settings dialog');
  }

  /**
   * Handles cmd help.
   * @returns {*}
   */
  cmd_help() {
    if(this.bridge && typeof this.bridge.openMainDialog == 'function') {
      this.bridge.openMainDialog('help-container');
      return true;
    }
    return this.reportUnavailable('Desktop help dialog');
  }

  /**
   * Shows inspector.
   * @param {*} model Model.
   * @returns {*}
   */
  showInspector(model) {
    if(this.bridge && typeof this.bridge.showInspector == 'function') {
      this.bridge.showInspector(model);
      return true;
    }
    return this.reportUnavailable('Inspector');
  }

  /**
   * Opens sandbox dev tools.
   * @returns {*}
   */
  openSandboxDevTools() {
    return this.reportUnavailable('Sandbox DevTools');
  }

  /**
   * Handles error.
   * @param {Object} message Message.
   * @param {*} [throw_flag] Throw flag.
   * @returns {(void|boolean)}
   */
  error(message, throw_flag = true) {
    if(!this._formatting_error && this.jsl?.inter?.execution?.current) {
      const error = new Error(String(message));
      if(throw_flag) {
        throw error;
      }
      this._reported_error = error;
      return;
    }
    if(this.jsl && typeof this.jsl.emitRuntimeMessage == 'function') {
      this.jsl.emitRuntimeMessage(String(message || 'Unknown browser-mode error'), 'error');
    }
    if(throw_flag) {
      throw new Error(String(message || 'Unknown browser-mode error'));
    }
    return false;
  }

  /**
   * Displays an internal error message.
   * @param {Object} message Message.
   * @returns {void}
   */
  errorInternal(message) {
    if(this.jsl && typeof this.jsl.emitRuntimeMessage == 'function') {
      this.jsl.emitRuntimeMessage(String(message || 'Internal browser-mode error'), 'error');
    }
  }

  /**
   * Reads file sync.
   * @returns {*}
   */
  readFileSync() {
    var file_path = this.pathNormalize(this.pathResolve(arguments[0]));
    var encoding = typeof arguments[1] === 'object' ? arguments[1]?.encoding : arguments[1];

    if(this._isAppAssetPath(file_path)) {
      var asset_data = this._getAppAssetSync(file_path);
      if(asset_data === false) {
        return false;
      }
      if(encoding == 'utf8' || encoding == 'utf-8') {
        return asset_data;
      }
      return this._toBinaryBlob(new TextEncoder().encode(asset_data));
    }

    if(this._isWorkspacePath(file_path) && this.bridge) {
      try {
        if(encoding == 'utf8' || encoding == 'utf-8') {
          return this.bridge.readWorkspaceTextSync(file_path);
        }
        const bytes = this.bridge.readWorkspaceBytesSync(file_path);
        return bytes ? this._toBinaryBlob(bytes) : false;
      } catch(err) {
        this.jsl._console.log(err);
      }
    }
    return false;
  }

  /**
   * Fetches a bundled asset for a standalone figure export.
   * @param {string} filename Figure template or font path.
   * @param {string} [encoding] Text encoding for a template.
   * @param {AbortSignal} [signal] Lifetime of the export that needs the asset.
   * @returns {Promise<string|Uint8Array|false>} Asset data or false if unavailable.
   */
  async _readFigureAsset(filename, encoding, signal) {
    const relative = filename.replace(/^\/+/, '');
    const response = await fetch(new URL(relative, this._getAppLocation()), { signal });
    if(!response.ok) return false;
    return encoding === 'utf8' ? response.text() : new Uint8Array(await response.arrayBuffer());
  }

  /**
   * Copies file sync.
   * @returns {*}
   */
  copyFileSync() {
    if(this._isAppAssetPath(this.pathNormalize(arguments[0]))) {
      var data = this.readFileSync(arguments[0]);
      return data === false ? false : this.writeFileSync(arguments[1], data);
    }

    if(this.bridge && typeof this.bridge.copyWorkspaceFileSync == 'function') {
      return Boolean(this.bridge.copyWorkspaceFileSync(this.pathResolve(arguments[0]), this.pathResolve(arguments[1])));
    }
    return this.reportUnavailable('Direct filesystem copies');
    }

  /**
   * Moves a browser workspace file through the host file service.
   * @param {string} source Source workspace path.
   * @param {string} destination Destination workspace path.
   * @returns {boolean|undefined} Move result, or undefined when the shared fallback is needed.
   */
  moveFileSync(source, destination) {
    source = this.pathResolve(source);
    destination = this.pathResolve(destination);
    if(this._isWorkspacePath(source) && this._isWorkspacePath(destination)) {
      return this.bridge?.moveWorkspaceFileSync?.(source, destination);
    }
  }

  /**
   * Writes file sync.
   * @returns {*}
   */
  writeFileSync() {
    var file_path = this.pathNormalize(this.pathResolve(arguments[0]));
    var data = arguments[1];
    if(this._isWorkspacePath(file_path) && this.bridge) {
      if(this.checkDirectory(file_path)) {
        if(arguments[2]) this.error(/* lang-fixed */ '@writeFileSync: EISDIR: ' + file_path);
        return false;
      }
      try {
        if(typeof data == 'string') {
          this.bridge.writeWorkspaceTextSync(file_path, data);
        } else {
          this.bridge.writeWorkspaceBytesSync(file_path, data);
        }
        if(this.jsl.ready && !this.jsl.no_stats) {
          this.jsl._scheduleActivityWorkspaceRefresh();
        }
        return true;
      } catch(err) {
        this.jsl._console.log(err);
      }
    }
    if(this.bridge && typeof this.bridge.downloadLocalFileSync == 'function') {
      try {
        return this.bridge.downloadLocalFileSync(file_path, data, {
          filePath: file_path
        });
      } catch(err) {
        this.jsl._console.log(err);
      }
    }
    return false;
  }

  /**
   * Handles rm sync.
   * @returns {boolean}
   */
  rmSync() {
    if(typeof arguments[0] !== 'string' || !arguments[0].trim()) return false;
    var file_path = this.pathNormalize(this.pathResolve(arguments[0]));
    if(this._isWorkspacePath(file_path) && this.bridge &&
        typeof this.bridge.removeWorkspacePathSync == 'function') {
      try {
        this.bridge.removeWorkspacePathSync(file_path);
        if(this.jsl.ready && !this.jsl.no_stats) {
          this.jsl._scheduleActivityWorkspaceRefresh();
        }
        return true;
      } catch(err) {
        this.jsl._console.log(err);
      }
    }
    return false;
  }

  /**
   * Reads dir.
   * @returns {*}
   */
  readDir() {
    var dir_path = this.pathNormalize(this.pathResolve(arguments[0]));
    var options = arguments[1];
    if(this._isWorkspacePath(dir_path) && this.bridge &&
        typeof this.bridge.readWorkspaceDirSync == 'function') {
      return this.bridge.readWorkspaceDirSync(dir_path, options);
    }
    return false;
  }

  /**
   * Gets cached browser workspace metadata for one file or directory.
   * @param {string} path Workspace path.
   * @returns {Object|undefined} Path metadata, if available.
   */
  _lstatPath(path) {
    const file_path = this.pathResolve(path);
    if(!this._isWorkspacePath(file_path)) return;
    const metadata = this.bridge?.getWorkspacePathMetadataSync?.(file_path, false);
    if(metadata) return JSON.parse(String(metadata));
  }

  /**
   * Gets all immediate child metadata in one browser bridge call.
   * @param {string} path Workspace directory.
   * @returns {Array<Object>|undefined} Cached entries, if available.
   */
  _readDirMetadata(path) {
    const dir_path = this.pathResolve(path);
    if(!this._isWorkspacePath(dir_path)) return;
    const metadata = this.bridge?.getWorkspacePathMetadataSync?.(dir_path, true);
    if(metadata) return JSON.parse(String(metadata));
  }

  /**
   * Lists the current workspace directory for the shared shell commands.
   * @returns {Array<string>} Entries in the current directory.
   */
  listFolderContents() {
    return Array.from(this.readDir(this.jsl.current_path) || []);
  }

  /**
   * Resolves workspace file patterns relative to the sandbox working directory.
   * @param {string} pattern File wildcard.
   * @returns {string[]} Matching workspace files.
   */
  globFiles(pattern) {
    const path = this.pathResolve(pattern.replaceAll('\\', '/'));
    if(!this._isWorkspacePath(path) || typeof this.bridge?.globWorkspaceFilesSync !== 'function') return [];
    return JSON.parse(this.bridge.globWorkspaceFilesSync(path));
  }

  /**
   * Refreshes the shared file browser after workspace changes.
   * @returns {void}
   */
  updateFileBrowser() {
    this.bridge?.sendMainWindow?.('update-file-browser');
  }

  /**
   * Refreshes the shared workspace view.
   * @returns {void}
   */
  updateWorkspace() {
    this.bridge?.sendMainWindow?.('update-workspace');
  }

  /**
   * Checks file.
   * @returns {*}
   */
  checkFile() {
    var file_path = this.pathNormalize(this.pathResolve(arguments[0]));
    if(this._isAppAssetPath(file_path)) {
      return this._getAppAssetSync(file_path) !== false;
    }
    if(this._isWorkspacePath(file_path) && this.bridge &&
        typeof this.bridge.existsWorkspaceFileSync == 'function') {
      return this.bridge.existsWorkspaceFileSync(file_path);
    }
    return false;
  }

  /**
   * Selects workspace paths using the host picker.
   * @param {Object} options Picker options.
   * @param {AbortSignal} [signal] Lifetime of the selection.
   * @returns {Promise<Array<string>|false>} Selected paths or cancellation.
   */
  async showOpenDialog(options, signal = this.jsl.inter.execution?.signal()) {
    if(this.bridge && typeof this.bridge.showOpenDialog == 'function') {
      if(signal?.aborted) return false;
      const paths = await this.bridge.showOpenDialog(options, signal);
      if(signal?.aborted) return false;
      return paths ? Array.from(paths) : false;
    }
    return false;
  }

  /**
   * Releases a browser serial port owned by the retiring workspace or terminal.
   * @param {PRDC_JSLAB_WEB_SERIAL_PORT} port Port being retired.
   * @returns {Promise<boolean>} Whether the port was closed.
   */
  _closeSerialPort(port) {
    return port.close({ abortWrite: true });
  }

  /**
   * Lazily prepares the backends used by the source about to run.
   * @param {string} code Command or script source.
   * @returns {Promise<void>} Preparation completion.
   */
  _prepareSource(code) {
    return prepareWasmForCode(code);
  }

  /**
   * Shows open dialog sync.
   * @returns {boolean}
   */
  showOpenDialogSync() {
    return false;
  }

  /**
   * Builds share link.
   * @returns {*}
   */
  buildShareLink() {
    if(this.bridge && typeof this.bridge.buildShareLink == 'function') {
      return this.bridge.buildShareLink(arguments[0]);
    }
    return false;
  }

  /**
   * Shows a save dialog for the current workspace.
   * @param {Object} options Picker settings.
   * @param {AbortSignal} [signal] Lifetime of the save request.
   * @returns {Promise<Object|false>} Selected target or cancellation.
   */
  async showSaveDialog(options, signal = this.jsl.inter.execution?.signal()) {
    if(signal?.aborted || !this.bridge?.showSaveDialog) return false;
    const result = await PRDC_JSLAB_EXECUTION.waitForOperation(
      this.bridge.showSaveDialog(options, signal), signal, this.jsl._Promise || Promise);
    return signal?.aborted ? false : result;
  }

  /**
   * Shows save dialog sync.
   * @returns {boolean}
   */
  showSaveDialogSync() {
    return false;
  }

  /**
   * Saves a local file while its workspace still owns the write.
   * @param {Object|string} target Selected save target.
   * @param {*} data File contents.
   * @param {Object} [options] File format settings.
   * @param {AbortSignal} [signal] Lifetime of the write.
   * @returns {Promise<boolean>} Whether the file was saved.
   */
  async saveLocalFile(target, data, options, signal = this.jsl.inter.execution?.signal()) {
    if(signal?.aborted || !this.bridge?.saveLocalFile) return false;
    const result = await PRDC_JSLAB_EXECUTION.waitForOperation(
      this.bridge.saveLocalFile(target, data, options, signal), signal, this.jsl._Promise || Promise);
    return signal?.aborted ? false : result;
  }

  /**
   * Converts SVG to PDF through the browser host.
   * @param {string} data SVG source.
   * @param {number} width PDF page width.
   * @param {number} height PDF page height.
   * @param {Object} fonts Font sources keyed by font name.
   * @param {AbortSignal} [signal] Lifetime of the figure export.
   * @returns {Promise<Uint8Array|false>|false} Converted bytes or an unavailable result.
   */
  svgToPdf(data, width, height, fonts, signal) {
    if(this.bridge && typeof this.bridge.svgToPdf == 'function') {
      return this.bridge.svgToPdf(data, width, height, fonts, signal);
    }
    return false;
  }

  /**
   * Shows message box.
   * @returns {*}
   */
  showMessageBox() {
    return this.reportUnavailable('Native message boxes');
  }

  /**
   * Handles exec.
   * @returns {*}
   */
  exec() {
    return this.reportUnavailable('Child process execution');
  }

  /**
   * Reports that native executables are unavailable in the browser.
   * @returns {boolean} Unavailable result.
   */
  _execFile() {
    return this.reportUnavailable('Child process execution');
  }

  /**
   * Handles exec sync.
   * @returns {*}
   */
  execSync() {
    return this.reportUnavailable('Child process execution');
  }

  /**
   * Handles spawn.
   * @returns {*}
   */
  spawn() {
    return this.reportUnavailable('Child process execution');
  }

  /**
   * Handles spawn sync.
   * @returns {*}
   */
  spawnSync() {
    return this.reportUnavailable('Child process execution');
  }

  /**
   * Sends pty.
   * @returns {*}
   */
  sendPty() {
    if(arguments[0] === 'killAll') {
      return true;
    }
    return this.reportUnavailable('PTY support');
  }

  /**
   * Returns default path.
   * @param {*} type Type.
   * @returns {string}
   */
  getDefaultPath(type) {
    if(type == 'root') {
      return '/';
    }
    if(type == 'includes') {
      return '/includes/';
    }
    return '/workspace/';
  }

  /**
   * Creates directory.
   * @param {*} directory Directory.
   * @returns {boolean}
   */
  makeDirectory(directory) {
    var dir_path = this.pathNormalize(this.pathResolve(directory));
    if(this._isWorkspacePath(dir_path) && this.bridge &&
        typeof this.bridge.makeWorkspaceDirectorySync == 'function') {
      this.bridge.makeWorkspaceDirectorySync(dir_path);
      if(this.jsl.ready && !this.jsl.no_stats) {
        this.jsl._scheduleActivityWorkspaceRefresh();
      }
      return true;
    }
    return false;
  }

  /**
   * Reserves a window ID shared by the browser sandbox and its workers.
   * @returns {number|undefined} Managed window ID when a browser host is available.
   */
  allocateWindowId() {
    return this.bridge?.allocateWindowId?.();
  }

  /**
   * Opens window.
   * @param {*} wid Wid.
   * @param {*} [file] File.
   * @returns {Array}
   */
  openWindow(wid, file = 'blank.html') {
    if(!this.bridge || typeof this.bridge.openManagedWindow != 'function') {
      return [false, Promise.resolve(false)];
    }
    var opened = this.bridge.openManagedWindow(wid, file);
    if(!opened || !opened.context) {
      return [false, Promise.resolve(false)];
    }
    return [opened.context, opened.ready || Promise.resolve(opened.context)];
  }

  /**
   * Registers a window method that returns its result to the sandbox worker.
   * @param {*} target
   * @param {*} name
   * @param {string} method
   * @returns {void}
   */
  _setRemoteMethod(target, name, method) {
    target[name] = method;
    this.jsl.inter.execution.remote_ui?.setLocalMethod(target, name, method);
  }

  /**
   * Closes windows belonging to this scientific runtime.
   * @param {number|string} wid Window identifier or 'all'.
   * @returns {boolean} Whether the window or group was closed.
   */
  closeWindow(wid) {
    if(wid === 'all') {
      return this.jsl.inter.windows._closeAllWindows();
    }
    if(!Object.hasOwn(this.jsl.inter.windows.open_windows, wid) || !this.bridge) {
      return false;
    }
    const closed = this.bridge.closeManagedWindow?.(wid, { notifySandbox: false });
    if(closed) {
      this.jsl.inter.windows._closedWindow(wid);
    }
    return closed;
  }

  /**
   * Closes windows.
   * @param {*} wid Wid.
   * @returns {*}
   */
  closeWindows(wid) {
    return this.closeWindow(wid);
  }

  /**
   * Shows window.
   * @param {*} wid Wid.
   * @returns {*}
   */
  showWindow(wid) {
    return this.bridge && typeof this.bridge.showWindow == 'function'
      ? this.bridge.showWindow(wid)
      : false;
  }

  /**
   * Hides window.
   * @param {*} wid Wid.
   * @returns {*}
   */
  hideWindow(wid) {
    return this.bridge && typeof this.bridge.hideWindow == 'function'
      ? this.bridge.hideWindow(wid)
      : false;
  }

  /**
   * Focuses window.
   * @param {*} wid Wid.
   * @returns {*}
   */
  focusWindow(wid) {
    return this.bridge && typeof this.bridge.focusWindow == 'function'
      ? this.bridge.focusWindow(wid)
      : false;
  }

  /**
   * Handles minimize window.
   * @param {*} wid Wid.
   * @returns {*}
   */
  minimizeWindow(wid) {
    return this.bridge && typeof this.bridge.minimizeWindow == 'function'
      ? this.bridge.minimizeWindow(wid)
      : false;
  }

  /**
   * Handles center window.
   * @param {*} wid Wid.
   * @returns {*}
   */
  centerWindow(wid) {
    return this.bridge && typeof this.bridge.centerWindow == 'function'
      ? this.bridge.centerWindow(wid)
      : false;
  }

  /**
   * Moves top window.
   * @param {*} wid Wid.
   * @returns {*}
   */
  moveTopWindow(wid) {
    return this.bridge && typeof this.bridge.moveTopWindow == 'function'
      ? this.bridge.moveTopWindow(wid)
      : false;
  }

  /**
   * Sets window size.
   * @param {*} wid Wid.
   * @param {number} width Width.
   * @param {number} height Height.
   * @returns {*}
   */
  setWindowSize(wid, width, height) {
    return this.bridge && typeof this.bridge.setWindowSize == 'function'
      ? this.bridge.setWindowSize(wid, width, height)
      : false;
  }

  /**
   * Sets window pos.
   * @param {*} wid Wid.
   * @param {*} left Left.
   * @param {*} top Top.
   * @returns {*}
   */
  setWindowPos(wid, left, top) {
    return this.bridge && typeof this.bridge.setWindowPos == 'function'
      ? this.bridge.setWindowPos(wid, left, top)
      : false;
  }

  /**
   * Sets window resizable.
   * @param {*} wid Wid.
   * @param {*} state State.
   * @returns {*}
   */
  setWindowResizable(wid, state) {
    return this.bridge && typeof this.bridge.setWindowResizable == 'function'
      ? this.bridge.setWindowResizable(wid, state)
      : false;
  }

  /**
   * Sets window movable.
   * @param {*} wid Wid.
   * @param {*} state State.
   * @returns {*}
   */
  setWindowMovable(wid, state) {
    return this.bridge && typeof this.bridge.setWindowMovable == 'function'
      ? this.bridge.setWindowMovable(wid, state)
      : false;
  }

  /**
   * Sets window aspect ratio.
   * @param {*} wid Wid.
   * @param {*} aspect_ratio Aspect ratio.
   * @returns {*}
   */
  setWindowAspectRatio(wid, aspect_ratio) {
    return this.bridge && typeof this.bridge.setWindowAspectRatio == 'function'
      ? this.bridge.setWindowAspectRatio(wid, aspect_ratio)
      : false;
  }

  /**
   * Sets window opacity.
   * @param {*} wid Wid.
   * @param {*} opacity Opacity.
   * @returns {*}
   */
  setWindowOpacity(wid, opacity) {
    return this.bridge && typeof this.bridge.setWindowOpacity == 'function'
      ? this.bridge.setWindowOpacity(wid, opacity)
      : false;
  }

  /**
   * Sets window fullscreen.
   * @param {*} wid Wid.
   * @param {*} state State.
   * @returns {*}
   */
  setWindowFullscreen(wid, state) {
    return this.bridge && typeof this.bridge.setWindowFullscreen == 'function'
      ? this.bridge.setWindowFullscreen(wid, state)
      : false;
  }

  /**
   * Sets window title.
   * @param {*} wid Wid.
   * @param {string} title Title.
   * @returns {*}
   */
  setWindowTitle(wid, title) {
    return this.bridge && typeof this.bridge.setWindowTitle == 'function'
      ? this.bridge.setWindowTitle(wid, title)
      : false;
  }

  /**
   * Returns window size.
   * @param {*} wid Wid.
   * @returns {*}
   */
  getWindowSize(wid) {
    const size = this.bridge?.getWindowSize?.(wid);
    return size ? Array.from(size) : false;
  }

  /**
   * Returns window pos.
   * @param {*} wid Wid.
   * @returns {*}
   */
  getWindowPos(wid) {
    const position = this.bridge?.getWindowPos?.(wid);
    return position ? Array.from(position) : false;
  }

  /**
   * Opens window dev tools.
   * @returns {*}
   */
  openWindowDevTools() {
    return this.reportUnavailable('Window DevTools', false);
  }

  /**
   * Returns window media source id.
   * @returns {boolean}
   */
  getWindowMediaSourceId() {
    return false;
  }

  /**
   * Prints window to pdf.
   * @param {number|string} wid Window identifier.
   * @param {Object} options Options for the operation.
   * @returns {*}
   */
  printWindowToPdf(wid, options) {
    const ui = this.jsl.inter.execution.web_ui;
    if(ui) return ui.request({ kind: 'print-window-pdf', wid, options });
    return this.bridge?.printWindowToPdf(wid, options) ?? false;
  }

  /**
   * Opens folder.
   * @returns {*}
   */
  openFolder() {
    return this.reportUnavailable('Open folder in host system', false);
  }

  /**
   * Opens dir.
   * @returns {*}
   */
  openDir() {
    return this.reportUnavailable('Open directory in host system', false);
  }

  /**
   * Shows file in folder.
   * @returns {*}
   */
  showFileInFolder() {
    return this.reportUnavailable('Reveal file in host system', false);
  }

  /**
   * Shows file in dir.
   * @returns {*}
   */
  showFileInDir() {
    return this.reportUnavailable('Reveal file in host system', false);
  }

  /**
   * Returns desktop sources.
   * @returns {boolean}
   */
  getDesktopSources() {
    return false;
  }

  /**
   * Checks whether workspace path.
   * @param {*} path_in Path in.
   * @returns {*}
   */
  _isWorkspacePath(path_in) {
    return typeof path_in == 'string' &&
      (path_in == '/workspace' || path_in == '/workspace/' || path_in.startsWith('/workspace/'));
  }

  /**
   * Checks whether app asset path.
   * @param {*} path_in Path in.
   * @returns {*}
   */
  _isAppAssetPath(path_in) {
    return typeof path_in == 'string' &&
      !this._isWorkspacePath(path_in) &&
      (path_in.startsWith('/html/') ||
        path_in.startsWith('/css/') ||
        path_in.startsWith('/font/') ||
        path_in.startsWith('/img/') ||
        path_in.startsWith('/js/') ||
        path_in.startsWith('/lib/') ||
        path_in.startsWith('/docs/'));
  }

  /**
   * Returns app asset sync.
   * @param {*} path_in Path in.
   * @returns {*}
   */
  _getAppAssetSync(path_in) {
    if(this.bridge && typeof this.bridge.getAppAssetSync == 'function') {
      return this.bridge.getAppAssetSync(path_in);
    }
    return false;
  }

  /**
   * Converts to binary blob.
   * @param {*} bytes Bytes.
   * @returns {*}
   */
  _toBinaryBlob(bytes) {
    if(typeof Buffer != 'undefined' && typeof Buffer.from == 'function') {
      return Buffer.from(bytes);
    }
    var data = bytes instanceof Uint8Array ? Uint8Array.from(bytes) : new Uint8Array(bytes);
    data.toString = function() {
      return new TextDecoder().decode(data);
    };
    return data;
  }

  /**
   * Returns the browser module adapter used before workspace require is installed.
   * @returns {Function} Module constructor.
   */
  _getModuleRuntime() {
    const env = this;

    /**
     * Provides the Module compatibility interface for the browser runtime.
     */
    class PRDC_JSLAB_BROWSER_MODULE {}
    PRDC_JSLAB_BROWSER_MODULE.prototype.require = name => env.reportUnavailable('Module "' + name + '"');
    PRDC_JSLAB_BROWSER_MODULE._resolveFilename = name => {
      throw Error('Module "' + name + '" is not available in this environment.');
    };
    return PRDC_JSLAB_BROWSER_MODULE;
  }

  /**
   * Resolves statically bundled scientific modules.
   * @param {Object} module_data Configured module.
   * @returns {Function|undefined} Module constructor.
   */
  _getSubmoduleConstructor(module_data) {
    return getWebSubmoduleConstructor(module_data);
  }

  /**
   * Returns a configured unavailable-module descriptor.
   * @param {Object} module_data Configured module.
   * @returns {Object|undefined} Availability descriptor.
   */
  _getUnavailableSubmodule(module_data) {
    return getWebUnavailableSubmodule(module_data);
  }

  /**
   * Installs browser module loading until the worker workspace supplies require.
   * @param {Function} Module Module constructor.
   * @returns {void}
   */
  _configureModuleRequire(Module) {
    Module.prototype.require = name => this.reportUnavailable('Module "' + name + '"');
  }

  /**
   * Ensures the browser context has an explicit module-loading result.
   * @returns {void}
   */
  _initializeContextRequire() {
    if(typeof this.context.require != 'function') {
      this.context.require = name => this.reportUnavailable('Module "' + name + '"');
    }
  }

  /**
   * Keeps worker dispatchers and lazily loaded libraries during workspace cleanup.
   * @param {string} name Global name.
   * @returns {boolean} Whether the host owns this global.
   */
  _preserveContextGlobal(name) {
    return name.startsWith('__JSLAB_') || name.startsWith('__jsl_') ||
      PRDC_JSLAB_SYMBOLIC_MATH._isTemporaryFactoryExport(name) ||
      (name === 'Cesium' && this.context.Cesium === this.Cesium && !!this.Cesium?.Simon1994PlanetaryPositions) ||
      name === 'PRDC_JSLAB_NATIVE_MODULE_FACTORY' || name === 'PRDC_JSLAB_ALPHA_SHAPE_3D_FACTORY' ||
      name === 'PRDC_JSLAB_MAT_FILE_FACTORY' || name === 'PRDC_JSLAB_FITS_FILE_FACTORY' ||
      (this.is_worker && (name === 'onmessage' || name === 'onmessageerror'));
  }

  /**
   * Instruments browser code through the debugger backend.
   * @param {Object} ast Source AST.
   * @param {string} identifier Runtime identifier.
   * @param {string} path Source path.
   * @returns {void}
   */
  _instrumentDebug(ast, identifier, path) {
    if(this.jsl.inter.execution.debugger_runtime?.enabled) {
      instrumentWebDebug(ast, this.recast, identifier, path);
    }
  }

  /**
   * Settles interrupted detached callbacks and resets the worker control buffer.
   * @param {*} error Detached callback failure.
   * @returns {Promise<boolean>} Whether interruption consumed the failure.
   */
  async _handleDetachedInterruption(error) {
    const execution = this.jsl.inter.execution;
    const runtime = execution?.debugger_runtime;
    if(error?.name !== 'JslabInterrupted' || !runtime || runtime.active) {
      return false;
    }
    await execution.interrupt(null);
    runtime.resetControl();
    (execution._send || globalThis.postMessage.bind(globalThis))({ type: 'debug-state', state: 'idle' });
    return true;
  }

  /**
   * Resolves application scripts relative to a managed browser window.
   * @param {string} script_path Requested script path.
   * @returns {string} Window-relative script path.
   */
  _windowScriptPath(script_path) {
    return script_path.replace(/^(\.\.\/)?js\/(windows|other-shared)\//, '../js/$2/');
  }

  /**
   * Builds the initialization source for a child sandbox worker.
   * @returns {string} Worker initialization source.
   */
  _getWorkerInit() {
    return `
      global.is_worker = true;
      global.debug = ${this.debug};
      global.version = '${this.version}';
      global.platform = 'web';

      const internal_app_path = ${JSON.stringify(this.jsl.app_path)};
      const internal_packed = ${JSON.stringify(this.jsl.packed)};
    `;
  }

  /**
   * Connects presentation behavior to the host's storage and preview transport.
   * @param {Object} presentation Shared presentation controller.
   * @returns {Object} Presentation transport.
   */
  _createPresentationTransport(presentation) {
    return new PRDC_JSLAB_WEB_PRESENTATION_TRANSPORT(presentation);
  }

  /**
   * Wraps source with a lexical evaluator outside strict class and function bodies.
   * @param {string} code Rewritten scientific source.
   * @param {string} identifier Runtime identifier.
   * @returns {string} Executable source with an async entry point.
   */
  _wrapCompiledSource(code, identifier) {
    return '((eval) => (async () => {\n' + code + '\n})())(' + identifier + '._eval);';
  }

  /**
   * Creates a module worker through the browser's owned worker transport.
   * @returns {Worker} Module worker.
   */
  _createModuleWorker() {
    const source = '(function ' + PRDC_JSLAB_EXECUTION.initializeModuleWorker.toString() + ')(globalThis, require);';
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    let worker;
    try {
      worker = new this.context.Worker(url);
    } catch(error) {
      URL.revokeObjectURL(url);
      throw error;
    }
    let retained = true;
    const release = () => {
      if(!retained) return;
      retained = false;
      URL.revokeObjectURL(url);
      worker.removeEventListener('close', release);
      worker.removeEventListener('error', onError);
    };
    const onError = () => {
      if(worker.closed === true) release();
    };
    worker.addEventListener('close', release, { once: true });
    worker.addEventListener('error', onError);
    const terminate = worker.terminate.bind(worker);
    worker.terminate = () => {
      release();
      return terminate();
    };
    return worker;
  }

}

exports.PRDC_JSLAB_ENV = PRDC_JSLAB_ENV;
