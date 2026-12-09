/**
﻿ * @file JSLAB electron environment
﻿ * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
﻿ * PR-DC, Republic of Serbia
﻿ * info@pr-dc.com
﻿ */

const { PRDC_JSLAB_ELECTRON_PRESENTATION_TRANSPORT } = require('../backend-electron/presentation-transport');
const { PRDC_JSLAB_ELECTRON_DATABASE_ADAPTER } = require('../backend-electron/database');

require('../simulate/compiler').PRDC_JSLAB_SIMULATE_COMPILER.configure(
  require('../backend-electron/simulate-assets').PRDC_JSLAB_SIMULATE_ASSETS);

const RUNTIME_SCOPE = typeof self === 'object' && self ? self : globalThis;
const IS_WORKER_CONTEXT = !!(RUNTIME_SCOPE && RUNTIME_SCOPE.is_worker);

if(!IS_WORKER_CONTEXT) {
  var { ipcRenderer, shell } = require('electron');
  var { PRDC_JSLAB_SANDBOX_AUTOMATION } = require("../backend-electron/sandbox-automation");
}

const { PRDC_JSLAB_FREECAD_LINK } = require("../backend-electron/freecad-link");
const { PRDC_JSLAB_OPENMODELICA_LINK } = require("../backend-electron/openmodelica-link");
const { PRDC_JSLAB_EXCEL_LINK } = require("../backend-electron/excel-link");
const { PRDC_JSLAB_CALC_LINK } = require("../backend-electron/calc-link");
const { createNativeModule } = require('./jslab-wasm-native');
const { createAlphaShape3DClass } = require('./jslab-wasm-alpha-shape');
const { getWasmModules } = require('./jslab-wasm-loader');
const { PRDC_JSLAB_SIMULATE_COMPILER } = require('../simulate/compiler');
const { safeWorkspaceValue, modelicaLiteral } = PRDC_JSLAB_SIMULATE_COMPILER.getValues();

const { PRDC_JSLAB_SANDBOX_SIMULATE } = require('./jslab-simulate');
const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');
const fs = require("fs");
const os = require('os');
const net = require('net');
const udp = require('dgram');
const cp = require("child_process");
const path = require("path");
const { pathToFileURL } = require('url');
const { findPackageJSON } = require('node:module');
const { globSync } = require('glob');
const { PRDC_JSLAB_SYMBOLIC_MATH } = require('./sym-math');
const { PRDC_APP_CONFIG } = require('../../config/config');
const { pathEqual } = require('../backend-electron/paths');
const { Readable, Writable } = require('stream');
const { extractFull } = require('node-7z');
const seedrandom = require('seedrandom');
const bin7zip = require('7zip-bin').path7za;
const PDFDocument = require('pdfkit');
const SVGtoPDF = require('svg-to-pdfkit');
const { PRDC_JSLAB_SVG_TO_PDF } = require('../other-shared/svg-to-pdf');
const recast = require('recast');
const babel_parser = require('@babel/parser');
var SourceMapConsumer = require("source-map").SourceMapConsumer;
if(RUNTIME_SCOPE.window === RUNTIME_SCOPE) {
  // source-map uses its browser loader in Electron windows and its Node loader in workers.
  const mappings = fs.readFileSync(require.resolve('source-map/lib/mappings.wasm'));
  SourceMapConsumer.initialize({ 'lib/mappings.wasm': Uint8Array.from(mappings).buffer });
}
var { SerialPort } = require('serialport');
const { errorMonitor, once } = require('node:events');
const { types: util_types } = require('node:util');
const jsdoc = require('jsdoc-api');
var egm96 = require('egm96-universal');

/**
 * Class for JSLAB electron environment.
 */
class PRDC_JSLAB_ENV {

  /**
   * Initializes the source-map cache with native Promises before workspace tracking starts.
   * @returns {Promise<void>} Source-map initialization.
   */
  static async initializeSourceMaps() {
    const consumer = await new SourceMapConsumer({ version: 3, sources: [], names: [], mappings: '' });
    consumer.destroy();
  }

  /**
   * Constructs a electron environment submodule object with access to JSLAB's electron environment functions.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
    this.runtime_scope = RUNTIME_SCOPE;
    this.is_worker = IS_WORKER_CONTEXT;
    this._subprocesses = new Set();
    this._subprocess_stops = new WeakMap();
    this._terminal_listeners = new Map();
    this._automation = this.is_worker ? null : new PRDC_JSLAB_SANDBOX_AUTOMATION(this.jsl);
    const wasm = getWasmModules();

    if(!this.is_worker) {
      this.context = this.runtime_scope;
      this.debug = ipcRenderer.sendSync("sync-message", "get-debug-flag");
      this.version = ipcRenderer.sendSync("sync-message", "get-app-version");
      this.exe_path = ipcRenderer.sendSync("sync-message", "get-path", "exe");
      this.platform = ipcRenderer.sendSync("sync-message", "get-platform");
      this.speech = new SpeechSynthesisUtterance();
      this.speech.voice = speechSynthesis.getVoices()[0];
      this.navigator = navigator;
      this.processors_number = navigator.hardwareConcurrency;
      this.Cesium = Cesium;
      this.egm96 = egm96;
      this.online = this.navigator.onLine;
      function onOnlineChange() {
        obj.online = obj.navigator.onLine;
      }
      this.context.addEventListener('online', onOnlineChange);
      this.context.addEventListener('offline', onOnlineChange);
      ipcRenderer.on('pty', (e, data) => {
        obj.jsl.inter.system._onPtyData(data);
      });
      ipcRenderer.on('TerminalWindowEvent', function(e, data) {
        var listeners = data && obj._terminal_listeners.get(Number(data.id));
        if(!listeners) {
          return;
        }
        if(data.closed) listeners.release();
        var callbacks = data.type === 'data' ? listeners.data :
          data.type === 'exit' ? listeners.exit : listeners.state;
        if(callbacks) {
          for(const callback of Array.from(callbacks)) {
            if(callbacks.has(callback)) callback(data.type === 'data' ? data.data : data);
          }
        }
      });
    } else {
      this.context = this.runtime_scope;
      this.debug = this.runtime_scope.debug;
      this.version = this.runtime_scope.version;
      this.exe_path = undefined;
      this.platform = this.runtime_scope.platform;
      this.processors_number = undefined;
      this.Cesium = {};
      this.egm96 = {};
    }
    this.native_module = createNativeModule(wasm.native);
    this.AlphaShape3D = createAlphaShape3DClass(wasm.alpha, this);
    this.bin7zip = bin7zip;
    this.seedRandom = seedrandom;
    this.extractFull = extractFull;

    this.process_pid = process.pid;
    this.math = this.context.math;
    this.fmin = this.context.fmin;
    this.os = os;
    this.net = net;
    this.udp = udp;
    this.recast = recast;
    this.babel_parser = babel_parser;
    this.SourceMapConsumer = SourceMapConsumer;
    this.SerialPort = SerialPort;
    this.serial_port_error_monitor = errorMonitor;
    this.jsdoc = jsdoc;
    this.loadPyodide = this._loadPyodide.bind(this);

    this.context.freecad_link = new PRDC_JSLAB_FREECAD_LINK(this.jsl);
    this.context.om_link = new PRDC_JSLAB_OPENMODELICA_LINK(this.jsl);
    this.context.excel_link = new PRDC_JSLAB_EXCEL_LINK(this.jsl);
    this.context.calc_link = new PRDC_JSLAB_CALC_LINK(this.jsl);

    // On IPC message
    if(!this.is_worker) {
      ipcRenderer.on("SandboxWindow", function(event, action, data) {
        switch(action) {
          case 'release-live-section':
            obj.jsl.inter.gui._live_controls.release(data);
            break;
          case "automation-request": {
            obj._automation.execute(data.method, data.args).then(function(result) {
              ipcRenderer.send('JSLAB_AUTOMATION_RESULT', { id: data.id, result: result });
            }).catch(function(err) {
              ipcRenderer.send('JSLAB_AUTOMATION_RESULT', { id: data.id,
                result: { success: false, error: String(err) } });
            });
            break;
          }
          case "eval-code":
            obj.jsl.inter.eval.evalCodeFromMain(...data);
            break;
          case "simulate-result":
          case "simulate-animation": {
            const NativePromise = obj.jsl._Promise || Promise;
            const execution = obj.jsl.inter.execution;
            const generation = execution?.generation;
            const requests = obj._simulate_animation_requests ||= new Map();
            const owner = action === 'simulate-animation' ? new AbortController() : null;
            if(owner) requests.set(data.id, owner);
            const reply = result => {
              if(owner) requests.delete(data.id);
              if(!owner?.signal.aborted) ipcRenderer.send('JSLAB_SIMULATE_WORKSPACE_RESULT', { id: data.id, ...result });
            };
            // The Simulate window still needs a reply when a workspace clear stops the operation.
            NativePromise.resolve().then(() => {
              if(owner?.signal.aborted || generation !== execution?.generation) return false;
              return action === "simulate-result" ? Boolean(obj._publishSimulateResult(data.data)) :
                obj._openSimulateAnimation(data.data, owner.signal);
            }).then(value => reply({ success: true, value }),
              error => reply({ success: false, error: String(error.message || error) }));
            break;
          }
          case "simulate-animation-cancel":
            obj._simulate_animation_requests?.get(data.id)?.abort();
            break;
          case "simulate-resolve":
            return PRDC_JSLAB_SANDBOX_SIMULATE._resolveWorkspaceValue(obj.jsl, data.expression, () => safeWorkspaceValue, data.request_id)
              .then(result => ipcRenderer.send('JSLAB_SIMULATE_WORKSPACE_RESULT', { id: data.id, ...result }));
          case "get-completions":
            ipcRenderer.send("JSLAB_CONSOLE_RESULT", data.request_id,
              obj.jsl.inter.basic.getCompletions(data.data));
            break;
          case "get-console-properties":
            ipcRenderer.send("JSLAB_CONSOLE_RESULT", data.request_id,
              obj.jsl.inter.format._consoleProperties(data.object_id, data.offset, data.limit));
            break;
          case "clear-console-objects":
            obj.jsl.inter.format._clearConsoleObjects();
            break;
          case "get-console-accessor":
            ipcRenderer.send("JSLAB_CONSOLE_RESULT", data.request_id,
              obj.jsl.inter.format._consoleAccessor(data.object_id, data.property));
            break;
          case "get-console-preview":
            ipcRenderer.send("JSLAB_CONSOLE_RESULT", data.request_id,
              obj.jsl.inter.basic._getConsolePreview(data.expression));
            break;
          case "is-console-expression-complete":
            ipcRenderer.send("JSLAB_CONSOLE_RESULT", data.request_id,
              obj.jsl.inter.basic._isConsoleExpressionComplete(data.code));
            break;
          case "run-last-script":
            obj.jsl.inter.eval.runLast();
            break;
          case "window-closed":
            try {
              if(data?.load_failed) {
                obj.jsl.inter.windows._closedWindow(data.wid, new Error('@openWindow: ' + obj.jsl.inter.lang.string(174)));
              } else {
                obj.jsl.inter.windows._closedWindow(data);
              }
            } catch(error) {
              void obj.jsl.inter.eval.reportAsyncError(error);
            }
            break;
          case "set-current-path":
            obj.jsl.setPath(data);
            break;
          case "set-saved-paths":
            obj.jsl.setSavedPaths(data);
            break;
          case "set-language":
            obj.jsl.inter.lang.set(data);
            obj.jsl.inter.figures._updateLanguage();
            obj.jsl.inter.windows._updateLanguage();
            break;
        }
      });
    }

    // Functions
    this.setImmediate = this.context.setImmediate;
    this.clearImmediate = this.context.clearImmediate;
    this.pathEqual = pathEqual;
    this.Readable = Readable;
    this.Writable = Writable;

    // Which properties and methods to export to context
    this.exports = ['debug', 'version', 'platform', 'buildShareLink', 'loadPyodide'];
  }

  /**
   * Converts SVG markup into PDF bytes with the desktop PDF libraries.
   * @param {string} svg_data SVG markup.
   * @param {number} width Output width.
   * @param {number} height Output height.
   * @param {Object} fonts Registered figure fonts.
   * @param {AbortSignal} [signal] Lifetime of the export.
   * @returns {Promise<Buffer|Uint8Array|undefined>} Generated PDF bytes, or undefined on cancellation.
   */
  svgToPdf(svg_data, width, height, fonts, signal) {
    return PRDC_JSLAB_SVG_TO_PDF.convert(PDFDocument, SVGtoPDF, svg_data, width, height, fonts, signal);
  }

  /**
   * Opens a window based on the provided ID.
   * @param {number|string} wid Window identifier.
   * @param {string} [file] URL of the document to load.
   * @returns {Array|undefined} Window context and its document readiness promise.
   */
  openWindow(wid, file = "blank.html") {
    if(!this.is_worker) {
      var obj = this;
      const windows = this.jsl.inter.windows;
      const win = windows.open_windows[wid];
      const isCurrent = () => {
        const current = windows.open_windows[wid];
        return Boolean(win && (current === win || (win._lifecycle_token && current?._lifecycle_token === win._lifecycle_token)));
      };
      var sub_context = this.context.open(file, wid);
      if(!sub_context) throw new Error('@openWindow: ' + this.jsl.inter.lang.string(174));
      sub_context.addEventListener('error', async function(event) {
        event.preventDefault?.();
        if(!isCurrent() || sub_context.closed) return;
        const error = event.error ?? new Error(event.message || 'Script error');
        const source = event.filename ? { path: event.filename, line: event.lineno, column: event.colno } : undefined;
        try {
          await obj.jsl.inter.eval.reportAsyncError(error, source);
        } catch(report_error) {
          if(isCurrent() && !sub_context.closed) obj.jsl._console.error(report_error);
        }
      });

      const NativePromise = this.jsl._Promise || Promise;
      const ready = new NativePromise((resolve, reject) => {
        let interval;
        let finished = false;
        const finish = error => {
          if(finished) return;
          finished = true;
          this.jsl._clearInterval(interval);
          try { sub_context.removeEventListener?.('DOMContentLoaded', checkReady); } catch {}
          if(error) reject(error);
          else resolve(sub_context);
        };
        const checkReady = () => {
          if(finished) return;
          if(!isCurrent() || sub_context.closed) {
            finish(new Error(obj.jsl.inter.lang.string(785)));
            return;
          }
          try {
            if(sub_context.location.href === 'about:blank' || sub_context.document.readyState === 'loading') return;
            sub_context.wid = wid;

            const methods = ['show', 'hide', 'focus', 'minimize', 'center', 'moveTop', 'setSize', 'setPos',
              'setResizable', 'setMovable', 'setAspectRatio', 'setOpacity', 'setFullscreen', 'setTitle',
              'getSize', 'getPos', 'openDevTools', 'printToPdf'];
            for(const method of methods) {
              sub_context[method] = (...args) => isCurrent() && !sub_context.closed ?
                win[method](...args) : NativePromise.resolve(false);
            }

            sub_context.document.addEventListener("keydown", function(e) {
              if(!isCurrent() || sub_context.closed) return;
              if(e.key == 'F12') {
                sub_context.openDevTools();
              } else if(e.ctrlKey && e.key.toLowerCase() == 'c') {
                if(obj.getWinSelectionText(sub_context) == "") {
                  // No selected text
                  obj.interruptExecution();
                  e.stopPropagation();
                  e.preventDefault();
                }
              }
            });
            finish();
          } catch {
            const error = new Error('@openWindow: ' + obj.jsl.inter.lang.string(174));
            finish(error);
            if(!isCurrent()) return;
            try { if(!sub_context.closed) sub_context.close(); } catch {}
            if(isCurrent()) windows._closedWindow(wid, error);
          }
        };
        win?.ready?.catch(finish);
        sub_context.addEventListener('DOMContentLoaded', checkReady);
        // A replacement document can miss the opener's event. Poll on the renderer's event loop.
        interval = this.jsl._setInterval(checkReady, 10);
      });
      return [sub_context, ready];
    }
  }

  /**
   * Retrieves the selected text from a given window.
   * @param {Window} context - The window context to get the selection text from.
   * @returns {string} - The selected text.
   */
  getWinSelectionText(context) {
    var text = "";
    if(context.getSelection) {
      text = context.getSelection().toString();
    } else if(context.document.selection && context.document.selection.type != "Control") {
      text = context.document.selection.createRange().text;
    }
    return text;
  }

  /**
   * Requests native window closure and retires the window after the host accepts.
   * @param {number|string} wid Window identifier or "all" for all windows.
   * @returns {boolean} Whether the close request was accepted or the close-all pass finished.
   */
  closeWindow(wid) {
    if(this.is_worker) return false;
    const windows = this.jsl.inter.windows;
    if(wid === 'all') return windows._closeAllWindows();
    if(!Object.hasOwn(windows.open_windows, wid)) return false;
    const win = windows.open_windows[wid];
    const token = win._lifecycle_token || win;
    if(!ipcRenderer.sendSync("sync-message", "close-sub-window", wid)) return false;
    const current = windows.open_windows[wid];
    if(current && (current._lifecycle_token || current) === token) windows._closedWindow(wid);
    return true;
  }

  /**
   * Closes a managed window and waits until its opener sees native destruction.
   * @param {number|string} wid Window identifier.
   * @returns {Promise<boolean>} Whether the native window closed.
   */
  async _closeWindowAndWait(wid) {
    if(this.is_worker) return false;
    const context = this.jsl.inter.windows.open_windows[wid]?.context;
    if(!this.closeWindow(wid)) return false;
    const deadline = performance.now() + 5000;
    while(context && !context.closed && performance.now() < deadline) {
      await new this.jsl._Promise(resolve => this.jsl._setTimeout(resolve, 20));
    }
    return !context || context.closed;
  }

  /**
   * Shows the specified window.
   * @param {number} wid - The ID of the window to show.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  showWindow(wid) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, 'show']);
        return true;
      }
    }
    return false;
  }

  /**
   * Hides the specified window.
   * @param {number} wid - The ID of the window to hide.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  hideWindow(wid) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, 'hide']);
        return true;
      }
    }
    return false;
  }

  /**
   * Brings the specified window to the foreground.
   * @param {number} wid - The ID of the window to focus.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  focusWindow(wid) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, 'focus']);
        return true;
      }
    }
    return false;
  }

  /**
   * Minimizes the specified window.
   * @param {number} wid - The ID of the window to minimize.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  minimizeWindow(wid) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, 'minimize']);
        return true;
      }
    }
    return false;
  }

  /**
   * Centers the specified window on the screen.
   * @param {number} wid - The ID of the window to center.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  centerWindow(wid) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, 'center']);
        return true;
      }
    }
    return false;
  }

  /**
   * Moves the specified window to the top.
   * @param {number} wid - The ID of the window to move to top.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  moveTopWindow(wid) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, 'moveTop']);
        return true;
      }
    }
    return false;
  }

  /**
   * Sets the size of a specified window.
   * @param {number} wid - The ID of the window.
   * @param {number} width - The new width of the window.
   * @param {number} height - The new height of the window.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  setWindowSize(wid, width, height) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, "setSize", width, 49 + height]);
      }
    }
    return false;
  }

  /**
   * Sets the position of a specified window.
   * @param {number} wid - The ID of the window.
   * @param {number} left - The new left position of the window.
   * @param {number} top - The new top position of the window.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  setWindowPos(wid, left, top) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, "setPosition", left, top]);
      }
    }
    return false;
  }

  /**
   * Sets whether the specified window is resizable.
   * @param {number} wid - The ID of the window.
   * @param {boolean} state - The resizable state to set.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  setWindowResizable(wid, state) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, "setResizable", state]);
      }
    }
    return false;
  }

  /**
   * Sets whether the specified window is movable.
   * @param {number} wid - The ID of the window.
   * @param {boolean} state - The movable state to set.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  setWindowMovable(wid, state) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, "setMovable", state]);
      } else {
        return false;
      }
    }
  }

  /**
   * Sets the aspect ratio of the specified window.
   * @param {number} wid - The ID of the window.
   * @param {number} aspect_ratio - The aspect ratio to set (width/height).
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  setWindowAspectRatio(wid, aspect_ratio) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, "setAspectRatio", aspect_ratio]);
      }
    }
    return false;
  }

  /**
   * Sets the opacity of the specified window.
   * @param {number} wid - The ID of the window.
   * @param {number} opacity - The opacity level to set (0.0 to 1.0).
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  setWindowOpacity(wid, opacity) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, "setOpacity", opacity]);
      }
    }
    return false;
  }

  /**
   * Sets state of fullscreen of window if not running in a worker thread.
   * @param {string} wid - The window ID.
   * @param {string} state - fullscreen state.
   * @returns {boolean|undefined} False if the window does not exist, undefined if in a worker thread.
   */
  setWindowFullscreen(wid, state) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, "setFullScreen", state]);
      }
    }
    return false;
  }

  /**
   * Sets the title of the specified window if not running in a worker thread.
   * @param {string} wid - The window ID.
   * @param {string} title - The new title for the window.
   * @returns {boolean|undefined} False if the window does not exist, undefined if in a worker thread.
   */
  setWindowTitle(wid, title) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        this.jsl.inter.windows.open_windows[wid].context.document.title = title;
      }
    }
    return false;
  }

  /**
   * Retrieves the size of a specified window.
   * @param {number} wid - The ID of the window.
   * @returns {Array|boolean} - Returns an array [width, height] or false if the window ID is invalid.
   */
  getWindowSize(wid) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, "getSize"]);
      }
    }
    return false;
  }

  /**
   * Retrieves the position of a specified window.
   * @param {number} wid - The ID of the window.
   * @returns {Array|boolean} - Returns an array [left, top] or false if the window ID is invalid.
   */
  getWindowPos(wid) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "call-sub-win-method",
          [wid, "getPosition"]);
      }
    }
    return false;
  }

  /**
   * Opens the developer tools for a specified window in the renderer process.
   * Only available if not in a worker context.
   * @param {string} wid - The window ID.
   * @returns {boolean} True if the developer tools were opened; otherwise, false.
   */
  openWindowDevTools(wid) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "open-sub-win-devtools", wid);
      }
    }
    return false;
  }

  /**
   * Returns media source id for a specified window in the renderer process.
   * Only available if not in a worker context.
   * @param {string} wid - The window ID.
   * @returns {String|boolean} Media source id if there is window; otherwise, false.
   */
  getWindowMediaSourceId(wid) {
    if(!this.is_worker) {
      if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
        return ipcRenderer.sendSync("sync-message", "get-sub-win-source-id", wid);
      }
    }
    return false;
  }

  /**
   * Opens the developer tools for the sandbox environment.
   * @returns {void}
   */
  openSandboxDevTools() {
    ipcRenderer.send("MainProcess", "show-sandbox-dev-tools");
  }

  /**
   * Clears local storage.
   * @returns {void}
   */
  clearStorage() {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "clear-storage");
    }
  }

  /**
   * Creates a directory at the specified path. If the directory already exists, no action is taken.
   * @param {string} directory - The path where the directory will be created.
   * @returns {boolean} True if the directory was created or already exists, false if an error occurred.
   */
  makeDirectory(directory) {
    try {
      fs.mkdirSync(this._resolveFsPath(directory), { recursive: true });
      return true;
    } catch(err) {
      this.jsl._console.log(err);
      return false;
    }
  }

  /**
   * Checks if a directory exists at the specified path.
   * @param {string} directory - The path to the directory.
   * @returns {boolean} - True if the directory exists, false otherwise.
   */
  checkDirectory(directory) {
    var lstat = this._lstatPath(directory);
    if(lstat != undefined && lstat.isDirectory()) {
      return true;
    } else {
      return false;
    }
  }

  /**
   * Checks if a file exists at the specified path.
   * @param {string} file_path - The path to the file.
   * @returns {boolean} - True if the file exists, false otherwise.
   */
  checkFile(file_path) {
    var lstat = this._lstatPath(file_path);
    if(lstat != undefined && lstat.isFile()) {
      return true;
    } else {
      return false;
    }
  }

  /**
   * Checks whether a workspace path is occupied, including links whose target is missing.
   * @param {string} file_path Path to check.
   * @returns {boolean} Whether the directory entry exists.
   */
  _pathEntryExists(file_path) {
    return this._lstatPath(file_path) !== undefined;
  }

  /**
   * Gets metadata for a workspace path without following links.
   * @param {string} file_path Path to inspect.
   * @returns {fs.Stats|undefined} Metadata for the entry, if it exists.
   */
  _lstatPath(file_path) {
    return fs.lstatSync(this._resolveFsPath(file_path), { throwIfNoEntry: false });
  }

  /**
   * Checks if the provided path is an absolute path.
   * @param {string} file_path The file path to check.
   * @returns {boolean} True if the path is absolute, false otherwise.
   */
  pathIsAbsolute(file_path) {
    if(typeof file_path === 'string') {
      return path.isAbsolute(file_path);
    } else {
      return false;
    }
  }

  /**
   * Joins all given path segments together using the platform-specific separator as a delimiter.
   * @param {...string} paths The path segments to join.
   * @param {...*} arg
   * @returns {string} The combined path.
   */
  pathJoin(...arg) {
    return path.join(...arg);
  }

  /**
   * Opens a worker-owned SQLite database for the sandbox database module.
   * @param {string} file_path Database path.
   * @param {string} mode Requested access mode.
   * @returns {Promise<Object>} SQLite adapter.
   */
  openSQLite(file_path, mode) {
    return PRDC_JSLAB_ELECTRON_DATABASE_ADAPTER.open(file_path, mode);
  }

  /**
   * Loads the shared MAT-file codec when first requested.
   * @returns {Promise<Object>} Initialized Emscripten module.
   */
  async getMatFileWasm() {
    if(!this._mat_file_wasm) {
      const factory = require(path.join(this.jsl.app_path, 'build', 'wasm', 'native', 'mat_file.js'));
      this._mat_file_wasm = factory();
    }
    return this._mat_file_wasm;
  }

  /**
   * Loads the HDF5 codec with its in-memory filesystem.
   * @returns {Promise<Object>} Initialized h5wasm module.
   */
  getHdf5Wasm() {
    this._hdf5_wasm ??= this._loadHdf5Wasm();
    return this._hdf5_wasm;
  }

  /**
   * Selects h5wasm's native filesystem for direct reads of an existing file.
   * @param {string} file_path Sandbox file path.
   * @returns {Promise<Object|undefined>} Codec and native path when direct access is available.
   */
  async openHdf5Range(file_path) {
    // The native HDF5 codec uses the Node filesystem and only supports the Electron window context.
    if(this.is_worker) return;
    this._hdf5_native_wasm ??= import('h5wasm/node').then(async codec => {
      await codec.ready;
      return codec;
    });
    return { codec: await this._hdf5_native_wasm, filename: this._resolveFsPath(file_path) };
  }

  /**
   * Loads the in-memory HDF5 codec through Electron's Node loader.
   * @returns {Promise<Object>} Initialized HDF5 codec.
   */
  async _loadHdf5Wasm() {
    const manifest = findPackageJSON('h5wasm', pathToFileURL(__filename));
    const metadata = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    const codec = require(path.resolve(path.dirname(manifest), metadata.exports['.'].import));
    await codec.ready;
    return codec;
  }

  /**
   * Applies a native HDF5 update to a sibling file and publishes it on success.
   * @param {string} file_path Sandbox file path.
   * @param {Function} update Synchronous operation on the staged path and header.
   * @param {AbortSignal} [signal] Operation lifetime.
   * @returns {Promise<void|false>} False when the caller should use the in-memory codec.
   */
  async updateHdf5Range(file_path, update, signal) {
    if(this.is_worker) return false;
    const { codec, filename } = await this.openHdf5Range(file_path);
    const status = () => fs.promises.stat(filename, { bigint: true });
    const before = await status();
    const temporary = path.join(path.dirname(filename), '.jslab-hdf5-' + RUNTIME_SCOPE.crypto.randomUUID());
    try {
      await fs.promises.copyFile(filename, temporary, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
      const header = await this.readScientificFileHeader(temporary, 128);
      update(codec, temporary, header);
      const current = fs.statSync(filename, { bigint: true });
      if(['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].some(key => before[key] !== current[key])) {
        throw new Error(/* lang-fixed */ 'The scientific file changed after it was opened');
      }
      signal?.throwIfAborted();
      fs.renameSync(temporary, filename);
    } finally {
      await fs.promises.rm(temporary, { force: true });
    }
  }

  /**
   * Loads the shared Parquet codec and Arrow table bindings.
   * @returns {Promise<Object>} Parquet and Arrow libraries.
   */
  getParquetCodecs() {
    this._parquet_codecs ??= Promise.all([import('parquet-wasm/node'), import('apache-arrow')])
      .then(([wasm, arrow]) => ({ wasm, arrow }));
    return this._parquet_codecs;
  }

  /**
   * Lazily loads the JavaScript FITS parser in the desktop runtime.
   * @returns {Promise<Object>} FITS codec for workspace files.
   */
  getFITSCodec() {
    this._fits_codec ??= import('jsfitsio');
    return this._fits_codec;
  }

  /**
   * Looks up civil time zones using the desktop's installed geographic boundary data.
   * @param {number} latitude Latitude in degrees.
   * @param {number} longitude Longitude in degrees.
   * @returns {Promise<string[]>} Matching IANA identifiers.
   */
  async _timezoneAt(latitude, longitude) {
    this._timezone_lookup ??= import('geo-tz');
    return (await this._timezone_lookup).find(latitude, longitude);
  }

  /**
   * Loads the runtime MAVLink v1/v2 library.
   * @returns {Object} Dialect mappings and packet codec.
   */
  _mavlinkCodec() {
    return require('node-mavlink');
  }

  /**
   * Opens a serial port or UDP socket for a live MAVLink connection.
   * @param {string} type UDP or Serial.
   * @param {Object} options Local and remote UDP addresses, or serial settings.
   * @param {Function} receive Callback receiving bytes and an optional remote endpoint.
   * @param {Function} reportError Callback for errors after opening.
   * @param {Function} onClosed Callback when the remote or driver closes the transport.
   * @param {AbortSignal} signal Cancellation of the pending open.
   * @returns {Promise<Object>} Open transport with send and close methods.
   */
  async _openMavlinkTransport(type, options, receive, reportError, onClosed, signal) {
    signal.throwIfAborted();
    const serial = type === 'Serial';
    const port = serial ? this.jsl.inter.serial_device.connectSerialPorts(options.SerialPort, options.BaudRate,
      { autoOpen: false }) : this.udp.createSocket('udp4');
    const receive_event = serial ? 'data' : 'message';
    const close = async () => {
      port.removeListener(receive_event, receive);
      port.removeListener('close', onClosed);
      if(serial) {
        if(port.isOpen) await this._closeSerialPort(port);
      } else {
        await new Promise((resolve, reject) => {
          try { port.close(resolve); }
          catch(error) {
            if(error.code === 'ERR_SOCKET_DGRAM_NOT_RUNNING') resolve();
            else reject(error);
          }
        });
      }
    };
    port.on(receive_event, receive);
    try {
      await new Promise((resolve, reject) => {
        const opened = error => {
          port.removeListener('error', opened);
          if(error) reject(error);
          else resolve();
        };
        port.once('error', opened);
        if(serial) port.open(opened);
        else port.bind(options.LocalPort, options.LocalHost, opened);
      });
      signal.throwIfAborted();
      port.on('error', reportError);
      port.once('close', onClosed);
      return {
        address: serial ? { port: options.SerialPort } : port.address(),
        close,
        send: (bytes, remote) => new Promise((resolve, reject) => {
          const complete = error => error ? reject(error) : resolve();
          if(serial) port.write(bytes, complete);
          else port.send(bytes, remote.port, remote.address, complete);
        })
      };
    } catch(error) {
      await close().catch(reportError);
      throw error;
    }
  }

  /**
   * Lazily initializes the shared CFITSIO WebAssembly codec.
   * @returns {Promise<Object>} Shared CFITSIO image codec.
   */
  getFitsFileWasm() {
    this._fits_file_wasm ??= require(path.join(this.jsl.app_path, 'build', 'wasm', 'native', 'fits_file.js'))();
    return this._fits_file_wasm;
  }

  /**
   * Initializes the NetCDF-C WASM codec from packaged assets.
   * @returns {Promise<Object>} NetCDF bindings and virtual filesystem.
   */
  getNetCDFWasm() {
    this._netcdf_wasm ??= (async () => {
      const folder = path.join(this.jsl.app_path, 'node_modules', '@earthyscience', 'netcdf4-wasm', 'dist');
      const rebuilt = path.join(this.jsl.app_path, 'build', 'wasm', 'netcdf');
      const use_rebuilt = ['netcdf4-wasm.mjs', 'netcdf4-wasm.wasm'].every(name => fs.existsSync(path.join(rebuilt, name)));
      const assets = use_rebuilt ? rebuilt : folder;
      const factory_name = use_rebuilt ? 'netcdf4-wasm.mjs' : 'netcdf4-wasm.js';
      const { default: factory } = require(path.join(assets, factory_name));
      const { WasmModuleLoader } = require(path.join(folder, 'wasm-module.js'));
      const binary = await fs.promises.readFile(path.join(assets, 'netcdf4-wasm.wasm'));
      const wasm = await WebAssembly.compile(binary);
      const module = await factory({ instantiateWasm(imports, receiveInstance) {
        const instance = new WebAssembly.Instance(wasm, imports);
        receiveInstance(instance, wasm);
        return instance.exports;
      } });
      return Object.assign(module, WasmModuleLoader.wrapModule(module));
    })();
    return this._netcdf_wasm;
  }

  /**
   * Replaces a scientific data file with a complete snapshot on the same filesystem.
   * @param {string} file_path Destination.
   * @param {Uint8Array} bytes New file snapshot.
   * @param {Uint8Array|undefined} previous Snapshot used when updating.
   * @param {string} mode Create or update.
   * @returns {void} The replacement is complete when the call returns.
   */
  writeScientificFile(file_path, bytes, previous, mode) {
    const destination = this._resolveFsPath(file_path);
    const temporary = path.join(path.dirname(destination), '.jslab-file-' + RUNTIME_SCOPE.crypto.randomUUID());
    const descriptor = fs.openSync(temporary, 'wx');
    try {
      try {
        fs.writeFileSync(descriptor, bytes);
      } finally {
        fs.closeSync(descriptor);
      }
      if(mode === 'update') {
        let current;
        try {
          current = fs.readFileSync(destination);
        } catch(error) {
          if(error.code !== 'ENOENT') throw error;
        }
        if(current ? !previous || !current.equals(previous) : previous !== undefined) {
          throw new Error(/* lang-fixed */ 'The scientific file changed after it was opened');
        }
      }
      fs.renameSync(temporary, destination);
    } finally {
      if(fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }

  /**
   * Submits an SMTP delivery to the desktop host and cancels it when execution stops.
   * @param {Object} request Message and transport options.
   * @returns {Promise<Object>} Delivery result.
   */
  async sendMail(request) {
    const signal = this.jsl.inter.execution?.signal?.();
    signal?.throwIfAborted();
    const id = RUNTIME_SCOPE.crypto.randomUUID();
    const cancel = () => ipcRenderer.invoke('JSLAB_SMTP', 'cancel', id).catch(() => {});
    const unregister = this.jsl.addForCleanup({ id }, cancel);
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      const attachments = request.attachments.map(file => this._resolveFsPath(file));
      const result = await ipcRenderer.invoke('JSLAB_SMTP', 'send', id, { ...request, attachments });
      if(result.canceled) {
        signal?.throwIfAborted();
        throw new DOMException('The operation was aborted.', 'AbortError');
      }
      return result;
    } finally {
      signal?.removeEventListener('abort', cancel);
      unregister();
    }
  }

  /**
   * Opens a TIFF through a seekable native file source.
   * @param {string} file_path Raster path.
   * @returns {Promise<Object>} GeoTIFF file.
   */
  async openGeoTIFF(file_path) {
    const { GeoTIFF } = await import('geotiff');
    const file = await fs.promises.open(this._resolveFsPath(file_path), 'r');
    try {
      return await GeoTIFF.fromSource({
        fetch: (slices, signal) => Promise.all(slices.map(async ({ offset, length }) => {
          signal?.throwIfAborted();
          const buffer = new Uint8Array(length);
          let position = 0;
          while(position < length) {
            const { bytesRead } = await file.read(buffer, position, length - position, offset + position);
            signal?.throwIfAborted();
            if(!bytesRead) break;
            position += bytesRead;
          }
          return position === length ? buffer.buffer : buffer.buffer.slice(0, position);
        })),
        close: () => file.close()
      });
    } catch(error) {
      await file.close();
      throw error;
    }
  }

  /**
   * Opens a sliceable file with a bounded lifetime for the Parquet codec.
   * @param {string} file_path Sandbox file path.
   * @returns {Promise<Object>} Blob-compatible slices and an explicit close method.
   */
  async openScientificFileBlob(file_path) {
    const file = await fs.promises.open(this._resolveFsPath(file_path), 'r');
    try {
      const { size } = await file.stat();
      return { size, close: () => file.close(), slice: (start = 0, end = size) => ({
        async arrayBuffer() {
          const length = Math.max(0, Math.min(end, size) - start);
          const bytes = new Uint8Array(length);
          let offset = 0;
          while(offset < length) {
            const { bytesRead } = await file.read(bytes, offset, length - offset, start + offset);
            if(!bytesRead) throw new Error(/* lang-fixed */ 'Scientific file was truncated during a read');
            offset += bytesRead;
          }
          return bytes.buffer;
        }
      }) };
    } catch(error) {
      await file.close();
      throw error;
    }
  }

  /**
   * Reads a file header without retaining an open handle across workspace operations.
   * @param {string} file_path Sandbox file path.
   * @param {number} length Maximum bytes to read.
   * @returns {Promise<Uint8Array>} Header bytes.
   */
  async readScientificFileHeader(file_path, length) {
    const file = await fs.promises.open(this._resolveFsPath(file_path), 'r');
    try {
      const bytes = new Uint8Array(length);
      const { bytesRead } = await file.read(bytes);
      return bytes.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  }

  /**
   * Loads the installed Cesium ephemeris on first use in a desktop worker.
   * @returns {Object} Cesium API.
   */
  getAstronomyCesium() {
    const asset = pathToFileURL(path.join(this.jsl.app_path, 'lib', 'Cesium-1.124', 'Cesium.js'));
    if(!this.Cesium?.Simon1994PlanetaryPositions && this.is_worker) {
      importScripts(asset.href);
      this.Cesium = this.runtime_scope.Cesium;
    }
    this.Cesium?.buildModuleUrl?.setBaseUrl(new URL('./', asset).href);
    return this.Cesium;
  }

  /**
   * Opens a binary file handle with explicit byte positions.
   * @param {string} file_path Path to open.
   * @param {string} mode Node file access mode.
   * @returns {Object} Binary file adapter.
   */
  openBinaryFile(file_path, mode) {
    const descriptor = fs.openSync(this._resolveFsPath(file_path), mode);
    return {
      size: () => fs.fstatSync(descriptor).size,
      read: (buffer, position) => fs.readSync(descriptor, buffer, 0, buffer.length, position),
      write: (buffer, position) => fs.writeSync(descriptor, buffer, 0, buffer.length, position),
      close: () => fs.closeSync(descriptor)
    };
  }

  /**
   * Opens an OS-backed file view without exposing unmanaged memory to the workspace.
   * @param {string} file_path File to map.
   * @param {number} offset Absolute byte offset.
   * @param {number} limit Requested byte length or Infinity.
   * @param {boolean} writable Whether to allow writes.
   * @returns {Object} Bounded file view adapter.
   */
  openMappedFile(file_path, offset, limit, writable) {
    if(!Number.isSafeInteger(offset) || offset < 0 || limit !== Infinity && (!Number.isSafeInteger(limit) || limit < 0)) {
      throw new RangeError(/* lang-fixed */ 'Invalid file mapping range');
    }
    const filename = this._resolveFsPath(file_path);
    if(process.platform === 'win32') return this._mapWindowsFile(filename, offset, limit, writable);
    if(process.platform === 'linux' || process.platform === 'darwin') return this._mapPosixFile(filename, offset, limit, writable);
    throw new Error(/* lang-fixed */ 'Native file mapping is unavailable on this platform');
  }

  /**
   * Opens a bounded Windows file mapping with a system-aligned view of the file.
   * @param {string} filename Resolved path.
   * @param {number} offset Absolute byte offset.
   * @param {number} limit Maximum byte length.
   * @param {boolean} writable Whether to allow writes.
   * @returns {Object} Native file view adapter.
   */
  _mapWindowsFile(filename, offset, limit, writable) {
    if(!this._file_mapping_win) {
      const koffi = require('koffi');
      const lib = koffi.load('kernel32.dll');
      const info_type = koffi.struct({ architecture: 'uint16_t', reserved: 'uint16_t', page_size: 'uint32_t',
        min_address: 'void *', max_address: 'void *', processor_mask: 'uintptr_t', processors: 'uint32_t',
        processor_type: 'uint32_t', granularity: 'uint32_t', processor_level: 'uint16_t', processor_revision: 'uint16_t' });
      const sysinfo = lib.func('__stdcall', 'GetSystemInfo', 'void', [koffi.out(koffi.pointer(info_type))]);
      const info = {};
      sysinfo(info);
      this._file_mapping_win = {
        granularity: info.granularity,
        open: lib.func('void * __stdcall CreateFileW(const char16_t *, uint32_t, uint32_t, void *, uint32_t, uint32_t, void *)'),
        size: lib.func('int __stdcall GetFileSizeEx(void *, _Out_ int64_t *)'),
        create: lib.func('void * __stdcall CreateFileMappingW(void *, void *, uint32_t, uint32_t, uint32_t, const char16_t *)'),
        map: lib.func('void * __stdcall MapViewOfFile(void *, uint32_t, uint32_t, uint32_t, size_t)'),
        unmap: lib.func('int __stdcall UnmapViewOfFile(const void *)'),
        close: lib.func('int __stdcall CloseHandle(void *)'),
        flush: lib.func('int __stdcall FlushViewOfFile(const void *, size_t)'),
        flush_file: lib.func('int __stdcall FlushFileBuffers(void *)'),
        process: lib.func('void * __stdcall GetCurrentProcess()')(),
        read: lib.func('int __stdcall ReadProcessMemory(void *, const void *, uint8_t *, size_t, void *)'),
        write: lib.func('int __stdcall WriteProcessMemory(void *, void *, const uint8_t *, size_t, void *)'),
        error: lib.func('uint32_t __stdcall GetLastError()')
      };
    }
    const api = this._file_mapping_win;
    const fail = action => new Error(/* lang-fixed */ 'Could not ' + action + ' (Windows error ' + api.error() + ')');
    const read_access = 0x80000000, write_access = 0x40000000;
    const file = api.open(filename, writable ? read_access + write_access : read_access, 3, null, 3, 0x80, null);
    if(file === null || BigInt.asIntN(64, file) === -1n || file === 0xffffffffn) throw fail('open mapped file');
    let mapping, view;
    const release = () => {
      try {
        if(view && !api.unmap(view)) throw fail('unmap file view');
      } finally {
        try {
          if(mapping && !api.close(mapping)) throw fail('close file mapping');
        } finally {
          if(!api.close(file)) throw fail('close mapped file');
        }
      }
    };
    try {
      const size = [0];
      if(!api.size(file, size)) throw fail('get mapped file size');
      const length = this._mappedLength(Number(size[0]), offset, limit);
      const padding = offset % api.granularity;
      if(length) {
        mapping = api.create(file, null, writable ? 4 : 2, 0, 0, null);
        if(!mapping) throw fail('create file mapping');
        const aligned = BigInt(offset - padding);
        view = api.map(mapping, writable ? 2 : 4, Number(aligned >> 32n), Number(aligned & 0xffffffffn), length + padding);
        if(!view) throw fail('map file view');
      }
      const address = position => view + BigInt(padding + position);
      return this._mappedAdapter(length, writable, {
        read: (position, buffer) => {
          if(!api.read(api.process, address(position), buffer, buffer.length, null)) throw fail('read mapped bytes');
        },
        write: (position, buffer) => {
          if(!api.write(api.process, address(position), buffer, buffer.length, null)) throw fail('write mapped bytes');
        },
        flush: () => {
          if(view && (!api.flush(view, length + padding) || !api.flush_file(file))) throw fail('flush mapped file');
        },
        release
      });
    } catch(error) {
      release();
      throw error;
    }
  }

  /**
   * Opens a shared POSIX file view, aligned to the system page size.
   * @param {string} filename Resolved path.
   * @param {number} offset Absolute byte offset.
   * @param {number} limit Maximum byte length.
   * @param {boolean} writable Whether to allow writes.
   * @returns {Object} Native file view adapter.
   */
  _mapPosixFile(filename, offset, limit, writable) {
    if(!this._file_mapping_posix) {
      const koffi = require('koffi');
      const mac = process.platform === 'darwin';
      const lib = koffi.load(mac ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6');
      const symbol = !mac && ['ia32', 'arm'].includes(process.arch) ? 'mmap64' : 'mmap';
      this._file_mapping_posix = {
        page_size: lib.func('int getpagesize()')(), sync_flag: mac ? 0x10 : 0x04,
        map: lib.func('void *' + symbol + '(void *, size_t, int, int, int, int64_t)'),
        unmap: lib.func('int munmap(void *, size_t)'),
        flush: lib.func('int msync(void *, size_t, int)'),
        copy: lib.func('void *memcpy(void *, const void *, size_t)'),
        error: koffi.errno
      };
    }
    const api = this._file_mapping_posix;
    const fail = action => new Error(/* lang-fixed */ 'Could not ' + action + ' (POSIX error ' + api.error() + ')');
    const file = fs.openSync(filename, writable ? 'r+' : 'r');
    const padding = offset % api.page_size;
    let view, length;
    const release = () => {
      try {
        if(view && api.unmap(view, length + padding) !== 0) throw fail('unmap file view');
      } finally {
        fs.closeSync(file);
      }
    };
    try {
      length = this._mappedLength(fs.fstatSync(file).size, offset, limit);
      if(length) {
        const address = api.map(null, length + padding, writable ? 3 : 1, 1, file, offset - padding);
        if(address === null || BigInt.asIntN(64, address) === -1n || address === 0xffffffffn) throw fail('map file view');
        view = address;
      }
      const address = (position, size) => {
        if(fs.fstatSync(file).size < offset + position + size) throw new Error(/* lang-fixed */ 'Mapped file was truncated');
        return view + BigInt(padding + position);
      };
      return this._mappedAdapter(length, writable, {
        read: (position, buffer) => api.copy(buffer, address(position, buffer.length), buffer.length),
        write: (position, buffer) => api.copy(address(position, buffer.length), buffer, buffer.length),
        flush: () => {
          if(view && api.flush(view, length + padding, api.sync_flag) !== 0) throw fail('flush file view');
        },
        release
      });
    } catch(error) {
      release();
      throw error;
    }
  }

  /**
   * Validates a byte range and clips its length to the remaining mapped file.
   * @param {number} size File size in bytes.
   * @param {number} offset Starting offset in bytes.
   * @param {number} limit Requested length in bytes.
   * @returns {number} Available byte length of the requested mapping.
   */
  _mappedLength(size, offset, limit) {
    if(!Number.isSafeInteger(size) || offset > size) throw new RangeError(/* lang-fixed */ 'File mapping starts outside the file');
    return Math.min(size - offset, limit);
  }

  /**
   * Bounds all transfers and closes the native view exactly once.
   * @param {number} length Mapped byte length.
   * @param {boolean} writable Whether to allow writes.
   * @param {Object} access Native transfer and cleanup functions.
   * @returns {Object} A bounded native file adapter.
   */
  _mappedAdapter(length, writable, access) {
    let closed = false, dirty = false;
    const check = (position, count) => {
      if(closed) throw new Error(/* lang-fixed */ 'The file mapping is closed');
      if(!Number.isSafeInteger(position) || !Number.isSafeInteger(count) || position < 0 || count < 0 || count > length - position) {
        throw new RangeError(/* lang-fixed */ 'Transfer exceeds the mapped range');
      }
    };
    const flush = () => {
      if(dirty) {
        access.flush();
        dirty = false;
      }
    };
    return { native: true, length,
      read: (position, count) => {
        check(position, count);
        const buffer = new Uint8Array(count);
        if(count) access.read(position, buffer);
        return buffer;
      },
      write: (position, bytes) => {
        check(position, bytes.length);
        if(!writable) throw new Error(/* lang-fixed */ 'The file mapping is read-only');
        if(bytes.length) {
          dirty = true;
          access.write(position, bytes);
        }
      },
      flush: () => { check(0, 0); flush(); },
      close: () => {
        if(closed) return;
        closed = true;
        try { flush(); } finally { access.release(); }
      }
    };
  }

  /**
   * Resolves datastore wildcard patterns relative to the current workspace directory.
   * @param {string} pattern File wildcard.
   * @returns {string[]} Matching files.
   */
  globFiles(pattern) {
    return globSync(pattern.replaceAll('\\', '/'), {
      cwd: this.jsl.current_path, absolute: true, nodir: true
    });
  }

  /**
   * Retrieves the platform-specific path separator.
   * @returns {string} The path separator.
   */
  pathSep() {
    return path.sep;
  }

  /**
   * Extracts the basename of a path, possibly removing the specified extension.
   * @param {...string} paths The path to extract the basename from, followed by an optional extension to remove.
   * @param {...*} arg
   * @returns {string} The basename of the path.
   */
  pathBaseName(...arg) {
    return path.basename(...arg);
  }

  /**
   * Retrieves the file name without its extension from the given file path.
   * @param {string} file_path - The path to the file.
   * @returns {string} - The file name without the extension.
   */
  pathFileName(file_path) {
    return path.parse(file_path).name;
  }

  /**
   * Extracts the directory of file.
   * @param {String} path The filesystem path from which to extract the directory.
   * @param {string} file_path
   * @returns {String} The directory from the given path.
   */
  pathDirName(file_path) {
    return path.dirname(file_path);
  }

  /**
   * Retrieves the file extension from the given file path.
   * @param {string} file_path - The path to the file.
   * @returns {string} - The file extension.
   */
  pathExtName(file_path) {
    return path.extname(file_path);
  }

  /**
   * Resolves a sequence of path segments into an absolute path.
   * @param {string} path_in - The path or sequence of paths to resolve.
   * @returns {string} - The resolved absolute path.
   */
  pathResolve(path_in) {
    return path.resolve(path_in);
  }

  /**
   * Computes the relative path from one path to another.
   * @param {string} from - The starting path.
   * @param {string} to - The target path.
   * @returns {string} - The relative path from the `from` path to the `to` path.
   */
  pathRelative(from, to) {
    return path.relative(this._resolveFsPath(from), this._resolveFsPath(to));
  }

  /**
   * Normalizes a given path, resolving '..' and '.' segments.
   * @param {string} path - The path to normalize.
   * @param {*} path_in
   * @returns {string} - The normalized path.
   */
  pathNormalize(path_in) {
    return path.normalize(path_in);
  }

  /**
   * Parses a file path into its component parts.
   * @param {string} path - The file path to parse.
   * @param {*} path_in
   * @returns {Object} An object containing properties like `root`, `dir`, `base`, `ext`, and `name`.
   */
  pathParse(path_in) {
    return path.parse(path_in);
  }

  /**
   * Uses the Electron chooser for device discovery or explicit selection.
   * @param {string|null|undefined} identifier Device ID, address or name, or undefined for discovery.
   * @param {Object} options Web Bluetooth request options.
   * @param {number} timeout Discovery window in milliseconds.
   * @param {AbortSignal} [signal] Workspace lifetime.
   * @returns {Promise<Object|Array>} Selected device or discovered device rows.
   */
  async requestBluetooth(identifier, options, timeout, signal) {
    if(this.is_worker || !this.navigator?.bluetooth) {
      throw new Error(/* lang-fixed */ 'Web Bluetooth is unavailable in this workspace.');
    }
    if(identifier === null) {
      throw new TypeError(/* lang-fixed */ 'Select a device by its Id, Address or Name from blelist.');
    }
    signal?.throwIfAborted();
    const key = '__JSLAB_BLE_' + RUNTIME_SCOPE.crypto.randomUUID();
    const pending = { select: settings => this.navigator.bluetooth.requestDevice(settings) };
    RUNTIME_SCOPE[key] = pending;
    const cancel = () => { void ipcRenderer.invoke('JSLAB_BLUETOOTH', 'cancel', { key }).catch(() => {}); };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      const result = await ipcRenderer.invoke('JSLAB_BLUETOOTH', 'request', { identifier, options, timeout, key });
      signal?.throwIfAborted();
      if(result.error) throw new Error(result.error);
      return identifier === undefined ? result.devices : pending.device;
    } finally {
      delete RUNTIME_SCOPE[key];
      signal?.removeEventListener('abort', cancel);
    }
  }

  /**
   * Reads a file synchronously through the desktop host.
   * @param {...*} arg File path and read options.
   * @returns {*} File contents or false on failure.
   */
  readFileSync(...arg) {
    try {
      arg[0] = this._resolveFsPath(arg[0]);
      return fs.readFileSync(...arg);
    } catch(err) {
      this.jsl._console.log(err);
      return false;
    }
  }

  /**
   * Copies a file synchronously with the given arguments.
   * @param {*} source Source file or native filesystem path.
   * @param {*} destination Destination file or native filesystem path.
   * @param {number} [mode] Node file copying flags.
   * @returns {boolean} - Returns true if the copy was successful, false otherwise.
   */
  copyFileSync(source, destination, mode) {
    try {
      fs.copyFileSync(this._resolveFsPath(source), this._resolveFsPath(destination), mode);
      return true;
    } catch(err) {
      this.jsl._console.log(err);
      return false;
    }
  }

  /**
   * Renames an ordinary file atomically on the same filesystem.
   * @param {*} source Source file.
   * @param {*} destination Destination file.
   * @returns {boolean|undefined} Rename result or undefined if the shared copy fallback is needed.
   */
  moveFileSync(source, destination) {
    source = this._resolveFsPath(source);
    destination = this._resolveFsPath(destination);
    try {
      if(!fs.lstatSync(source).isFile()) return undefined;
      fs.renameSync(source, destination);
      return true;
    } catch(error) {
      if(error.code === 'EXDEV') return undefined;
      this.jsl._console.log(error);
      return false;
    }
  }

  /**
   * Writes data to a file synchronously.
   * @param {string} file_path - The path to the file.
   * @param {any} data - The data to write.
   * @param {boolean} throw_flag - Whether to throw an error on failure.
   * @returns {boolean} - Returns true if the write was successful, false otherwise.
   */
  writeFileSync(file_path, data, throw_flag) {
    try {
      fs.writeFileSync(this._resolveFsPath(file_path), data);
      return true;
    } catch(err) {
      this.jsl._console.log(err);
      if(throw_flag) {
        this.error('@writeFileSync: ' + err);
      }
      return false;
    }
  }

  /**
   * Resolves relative file names against the sandbox workspace directory.
   * File descriptors, URLs and Buffer paths retain Node's native behavior.
   * @private
   * @param {*} file_path File name or native filesystem handle.
   * @returns {*} Absolute file name or the original handle.
   */
  _resolveFsPath(file_path) {
    if(typeof file_path === 'string' && file_path.length && !path.isAbsolute(file_path) &&
        typeof this.jsl.current_path === 'string' && this.jsl.current_path.length) {
      return path.resolve(this.jsl.current_path, file_path);
    }
    return file_path;
  }

  /**
   * Resolves existing ancestors so directory copies can detect junctions back into their source.
   * @param {string} file_path Source or destination directory.
   * @returns {string} Physical directory path including any uncreated destination components.
   */
  _pathForDirectoryCopy(file_path) {
    let current = path.resolve(this._resolveFsPath(file_path));
    const missing = [];
    while(true) {
      try {
        return path.join(fs.realpathSync.native(current), ...missing);
      } catch(error) {
        const parent = path.dirname(current);
        if(!['ENOENT', 'ENOTDIR'].includes(error.code) || parent === current) throw error;
        missing.unshift(path.basename(current));
        current = parent;
      }
    }
  }

  /**
   * Removes a file or directory synchronously.
   * @param {string} path - The path to remove.
   * @param {boolean} [throw_flag=true] - Whether to throw an error on failure.
   * @param {*} path_in
   * @returns {boolean} - Returns true if the removal was successful, false otherwise.
   */
  rmSync(path_in, throw_flag = true) {
    if(path_in === '') return false;
    try {
      fs.rmSync(this._resolveFsPath(path_in), { recursive: true, force: true });
      return true;
    } catch(err) {
      this.jsl._console.log(err);
      if(throw_flag) {
        this.error('@rmSync: ' + err);
      }
      return false;
    }
  }

  /**
   * Reads the contents of a directory synchronously.
   * @param {string} folder The path to the directory.
   * @param {...*} args
   * @returns {string[]|false} An array of filenames or false in case of an error.
   */
  readDir(folder, ...args) {
    try {
      return fs.readdirSync(this._resolveFsPath(folder), ...args);
    } catch(err) {
      this.jsl._console.log(err);
      this.error('@readDir: ' + err);
      return false;
    }
  }

  /**
   * Displays a dialog to open files, asynchronously returning the selected files' paths.
   * @param {Object} options The options for the dialog.
   * @returns {Promise<string[]>} A promise that resolves to the paths of selected files.
   */
  showOpenDialog(options) {
    if(!this.is_worker) {
      return ipcRenderer.invoke("dialog", "showOpenDialog", options);
    }
    return false;
  }

  /**
   * Displays a dialog to open files, synchronously returning the selected files' paths.
   * @param {Object} options The options for the dialog.
   * @returns {string[]} The paths of selected files.
   */
  showOpenDialogSync(options) {
    if(!this.is_worker) {
      return ipcRenderer.sendSync("dialog", "showOpenDialogSync", options);
    }
    return false;
  }

  /**
   * Displays a dialog to save file, asynchronously returning the selected files' paths.
   * @param {Object} options The options for the dialog.
   * @returns {Promise<string[]>} A promise that resolves to the paths of selected files.
   */
  showSaveDialog(options) {
    if(!this.is_worker) {
      return ipcRenderer.invoke("dialog", "showSaveDialog", options);
    }
    return false;
  }

  /**
   * Builds share link.
   * @returns {boolean}
   */
  buildShareLink() {
    this.error('Web share links are not available in Electron.', false);
    return false;
  }

  /**
   * Displays a dialog to save file, synchronously returning the selected files' paths.
   * @param {Object} options The options for the dialog.
   * @returns {string[]} The paths of selected files.
   */
  showSaveDialogSync(options) {
    if(!this.is_worker) {
      return ipcRenderer.sendSync("dialog", "showSaveDialogSync", options);
    }
    return false;
  }

  /**
   * Displays a message box, synchronously returning the index of the clicked button.
   * @param {Object} options The options for the message box.
   * @returns {number} The index of the clicked button.
   */
  showMessageBox(options) {
    if(!this.is_worker) {
      return ipcRenderer.sendSync("dialog", "showMessageBoxSync", options);
    }
    return false;
  }

  /**
   * Requests debugger-backed interruption from the main process.
   * @returns {void}
   */
  interruptExecution() {
    if(!this.is_worker) {
      ipcRenderer.send('SandboxWindow', 'interrupt-execution');
    }
  }

  /**
   * Runs a native task in a separately owned scientific process.
   * @param {*} id
   * @param {*} source
   * @param {*} args
   * @returns {*}
   */
  runInterruptibleTask(id, source, args) {
    if(this.is_worker) {
      throw Error('Start isolated native processes from the main sandbox workspace.');
    }
    return ipcRenderer.invoke('JSLAB_TASK_START', { id, source, args, cwd: this.jsl.current_path });
  }

  /**
   * Waits for the owned native process tree to stop.
   * @param {*} id
   * @returns {*}
   */
  cancelInterruptibleTask(id) {
    return ipcRenderer.invoke('JSLAB_TASK_CANCEL', id);
  }

  /**
   * Configures the host debugger from running scripts without bypassing its controller.
   * @param {string} method
   * @param {Object} [args]
   * @returns {Promise<*>}
   */
  async debugCommand(method, args = {}) {
    const result = await ipcRenderer.invoke('JSLAB_DEBUGGER', method, args);
    if(!result.success) {
      throw Error(result.error);
    }
    return result.value;
  }

  /**
   * Registers source mappings and breakpoints before evaluation begins.
   * @param {*} source
   * @returns {*}
   */
  registerDebugSource(source) {
    if(!this.is_worker) {
      return ipcRenderer.invoke('JSLAB_DEBUG_SOURCE', source);
    }
  }

  /**
   * Resolves native CommonJS wrapper columns through the debugger's compiled source.
   * @param {*} frame
   * @returns {*}
   */
  resolveModulePosition(frame) {
    if(!this.is_worker && frame.line === 1 && this.pathIsAbsolute(frame.path)) {
      return ipcRenderer.invoke('JSLAB_MODULE_POSITION', frame);
    }
    return frame;
  }

  /**
   * Opens the editor window and optionally loads a script.
   * @param {string} filename - The path to the script file to open.
   * @param {number} lineno - Line number to highlight.
   * @returns {void}
   */
  editor(filename, lineno) {
    if(!this.is_worker) {
      ipcRenderer.send("MainProcess", "show-editor");
      if(typeof filename == "string") {
        ipcRenderer.send("EditorWindow", "open-script", [filename, lineno]);
      }
    }
  }

  /**
   * Compiles with the selected desktop LaTeX backend.
   * @param {string} file TeX source path.
   * @returns {Promise<Object|boolean>} Build result.
   */
  async compileLatex(file) {
    if(this.is_worker || typeof file !== 'string' || !file.trim()) return false;
    const id = RUNTIME_SCOPE.crypto.randomUUID();
    const unregister = this.jsl.addForCleanup({ id }, () => ipcRenderer.invoke('JSLAB_LATEX_SCRIPT', 'cancel-compile', id));
    try {
      return await this._latexRequest('compile', file, id);
    } finally {
      unregister();
    }
  }

  /**
   * Opens a project in the desktop LaTeX Editor.
   * @param {string} [file] Project folder or TeX source path.
   * @param {string} [main] Main .tex file under the project folder.
   * @returns {Promise<boolean>} Whether the desktop accepted the request.
   */
  editLatex(file, main) {
    return this._latexRequest('edit', file, main);
  }

  /**
   * Resolves a workspace path and sends a LaTeX request to the host.
   * @param {string} action LaTeX request name.
   * @param {string} [file] Project or source path.
   * @param {string} [main] Main source file for an editor request or build ID for compilation.
   * @returns {Promise<Object|boolean>} Desktop request result.
   */
  _latexRequest(action, file, main) {
    if(this.is_worker) return Promise.resolve(false);
    if(file == null && action === 'edit' && main === undefined) return ipcRenderer.invoke('JSLAB_LATEX_SCRIPT', action);
    if(typeof file !== 'string' || !file.trim()) return Promise.resolve(false);
    return ipcRenderer.invoke('JSLAB_LATEX_SCRIPT', action, path.resolve(this.jsl.current_path, file), main);
  }

  /**
   * Opens the Assistant chat window.
   * @returns {void}
   */
  assistant() {
    if(!this.is_worker) {
      ipcRenderer.send('MainProcess', 'show-assistant');
    }
  }

  /**
   * Opens the Simulate GUI and optionally loads a model file.
   * @param {*} filepath
   * @param {Object} options Options for the operation.
   * @returns {Promise<*>}
   */
  async simulate(filepath, options) {
    if(this.is_worker) {
      return { success: false, error: 'Simulate requires the desktop runtime.' };
    }
    return PRDC_JSLAB_SANDBOX_SIMULATE._runRequest(this.jsl, options, safeWorkspaceValue,
      (options, request_id) => ipcRenderer.invoke('JSLAB_SIMULATE_AUTOMATION', { filepath, options, request_id }),
      id => ipcRenderer.invoke('JSLAB_SIMULATE_AUTOMATION_CANCEL', id));
  }

  /**
   * Loads the native scene core independently of the compiler worker.
   * @param {string} xml Compiler scene description.
   * @param {Array} time Simulation times.
   * @param {Object} variables Referenced simulation series.
   * @param {Object} [resources={}] Referenced CAD and material bytes.
   * @param {AbortSignal} [signal] Cancels an abandoned animation setup.
   * @returns {Promise<Object>} Figure-owned native scene.
   */
  async _createSimulateScene(xml, time, variables, resources = {}, signal) {
    const { pathToFileURL } = require('url');
    // A module script guarantees Chromium's loader rather than Node's
    // unsupported dynamic import from a non-isolated CommonJS renderer.
    if(!this._scene_module) {
      const NativePromise = this.jsl._Promise || Promise;
      this._scene_module = new NativePromise((resolve, reject) => {
        var script = document.createElement('script');
        script.id = 'jslab-simulate-scene-loader';
        script.type = 'module';
        var entry = pathToFileURL(path.join(PRDC_JSLAB_SIMULATE_COMPILER.getCodeRoot(), 'scene.js')).href;
        // Execute this function through Chromium, where native module imports work.
        var load_scene = async function(entry, id) {
          var owner = document.getElementById(id);
          try {
            var module = await import(entry);
            owner.dispatchEvent(new CustomEvent('module-ready', { detail: module }));
          } catch(error) {
            owner.dispatchEvent(new CustomEvent('module-error', { detail: error }));
          }
        };
        script.textContent = '(' + load_scene.toString() + ')(' + JSON.stringify(entry) + ',' + JSON.stringify(script.id) + ');';
        script.addEventListener('module-ready', function(event) {
          script.remove();
          resolve(event.detail);
        }, { once: true });
        script.addEventListener('module-error', function(event) {
          script.remove();
          reject(event.detail);
        }, { once: true });
        script.addEventListener('error', function() {
          script.remove();
          reject(new Error('Unable to load the scene module.'));
        }, { once: true });
        document.head.appendChild(script);
      }).catch(error => {
        this._scene_module = null;
        throw error;
      });
    }
    const module = await this._scene_module;
    signal?.throwIfAborted();
    return module.PRDC_OMJSL_SCENE.create(xml, time, variables, resources, { signal });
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
   * Converts a JSLAB value into a safe Modelica literal expression.
   * @param {*} value
   * @returns {*}
   */
  _modelicaLiteral(value) {
    return modelicaLiteral(value);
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
   * Creates or controls PTY-backed system Terminal windows.
   * @param {*} action
   * @param {*} data
   * @returns {*}
   */
  terminal(action, data) {
    if(!this.is_worker) {
      return ipcRenderer.sendSync('sync-message', 'terminal-window', {
        action: action,
        data: data
      });
    }
    return false;
  }

  /**
   * Waits for the native serial driver to release the port.
   * @param {SerialPort} port Open native serial port.
   * @returns {Promise<void>} Completion of the driver's close callback.
   */
  _closeSerialPort(port) {
    const NativePromise = this.jsl._Promise || Promise;
    return new NativePromise((resolve, reject) => {
      port.close(error => error ? reject(error) : resolve());
    });
  }

  /**
   * Registers a live event listener for a Terminal window.
   * @param {*} id
   * @param {*} type
   * @param {Function} callback
   * @returns {*}
   */
  terminalOn(id, type, callback) {
    if(this.is_worker || typeof callback !== 'function' || !['data', 'exit', 'state'].includes(type)) {
      return false;
    }
    id = Number(id);
    var listeners = this._terminal_listeners.get(id);
    if(!listeners) {
      if(!this.terminal('is-open', { id })) return false;
      listeners = { data: new Set(), exit: new Set(), state: new Set() };
      const unregister = this.jsl.addForCleanup(listeners, () => listeners.release());
      listeners.release = () => {
        if(this._terminal_listeners.get(id) === listeners) this._terminal_listeners.delete(id);
        unregister();
      };
      this._terminal_listeners.set(id, listeners);
    }
    const wrapped = this._observeHostCallback(callback, () => listeners[type].has(wrapped) &&
      (type !== 'data' || this._terminal_listeners.get(id) === listeners));
    listeners[type].add(wrapped);
    return wrapped;
  }

  /**
   * Removes a previously registered Terminal window listener.
   * @param {*} id
   * @param {*} type
   * @param {Function} callback
   * @returns {*}
   */
  terminalOff(id, type, callback) {
    var listeners = this._terminal_listeners.get(Number(id));
    if(!listeners || !['data', 'exit', 'state'].includes(type)) {
      return false;
    }
    var removed = listeners[type].delete(callback);
    if(!listeners.data.size && !listeners.exit.size && !listeners.state.size) {
      listeners.release();
    }
    return removed;
  }

  /**
   * Sends a message to display in the main window of the application.
   * @param {...any} args - The messages to send for display in the main window.
   * @returns {void}
   */
  disp(...args) {
    if(this._live_output) {
      for(const value of args) this._live_output.write('info', value);
      return;
    }
    if(this._automation_output) {
      this._automation_output('disp', args);
    }
    if(!this.is_worker) {
      var obj = this;
      args.forEach(function(msg) {
        var structured = msg !== null && (typeof msg === 'object' || typeof msg === 'function');
        ipcRenderer.send("MainWindow", "disp", structured ?
          obj.jsl.inter.format._consoleValue(msg) : obj.jsl.inter.format.safeStringify(msg));
      });
    }
  }

  /**
   * Writes text to the native clipboard.
   * @param {string} text
   * @returns {Promise<boolean>}
   */
  async copyText(text) {
    if(this.is_worker || !ipcRenderer) {
      throw new Error('Clipboard is not available in this context.');
    }
    const result = await ipcRenderer.invoke('JSLAB_CLIPBOARD_WRITE', String(text));
    if(!result.success) throw new Error(result.error);
    return true;
  }

  /**
   * Sends structured inspector payload to be rendered in the main window.
   * @param {Object} payload Inspector model payload.
   * @returns {void}
   */
  showInspector(payload) {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "show-inspector", payload);
    }
  }

  /**
   * Sends a message to display in the main window of the application with monospaced font.
   * @param {...any} args - The messages to send for display in the main window with monospaced font.
   * @returns {void}
   */
  dispMonospaced(...args) {
    if(this._live_output) {
      for(const value of args) this._live_output.write('monospaced', value);
      return;
    }
    if(this._automation_output) {
      this._automation_output('dispMonospaced', args);
    }
    if(!this.is_worker) {
      var obj = this;
      args.forEach(function(msg) {
        ipcRenderer.send("MainWindow", "disp-monospaced", obj.jsl.inter.format.safeStringify(msg));
      });
    }
  }

  /**
   * Sends a message to display latex in the main window of the application.
   * @param {string} expr The expression to be displayed.
   * @returns {void}
   */
  dispLatex(expr) {
    if(this._live_output) return this._live_output.write('latex', expr);
    if(this._automation_output) {
      this._automation_output('dispLatex', [expr]);
    }
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "disp-latex", expr);
    }
  }

  /**
   * Triggers the display of CMD help content in the main window.
   * @returns {void}
   */
  cmd_help() {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "help");
    }
  }

  /**
   * Triggers the display of informational content in the main window.
   * @returns {void}
   */
  info() {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "info");
    }
  }

  /**
   * Opens the settings interface in the main window.
   * @returns {void}
   */
  settings() {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "settings");
    }
  }

  /**
   * Plays the operating system beep sound.
   * @returns {boolean} True when the beep request was dispatched.
   */
  beep() {
    if(!this.is_worker && shell && typeof shell.beep === 'function') {
      shell.beep();
      return true;
    }
    return false;
  }

  /**
   * Sends an error message to be displayed in the main window.
   * @param {string} msg The error message to be displayed.
   * @param {boolean} [throw_flag]
   * @returns {void}
   */
  error(msg, throw_flag = true) {
    if(!this._formatting_error && this.jsl?.inter?.execution?.current) {
      const error = new Error(String(msg));
      if(throw_flag) {
        throw error;
      }
      this._reported_error = error;
      return;
    }
    if(this._automation_output) {
      this._automation_output('error', [msg]);
    }
    if(!this.is_worker) {
      if(!this._detached_error) {
        this.jsl.no_ans = true;
        this.jsl.ignore_output = true;
      }
      if(throw_flag) {
        throw new Error(msg);
      } else if(this._live_output && !this._detached_error) {
        this._live_output.write('error', String(msg));
      } else {
        ipcRenderer.send("MainWindow", "error", this.jsl.inter.format.safeStringify(msg));
      }
    }
  }

  /**
   * Sends an internal error message to be displayed, indicating an error within the application's internals.
   * @param {string} msg The internal error message.
   * @returns {void}
   */
  errorInternal(msg) {
    if(this._live_output && !this._detached_error) return this._live_output.write('error', msg);
    if(this._automation_output) {
      this._automation_output('errorInternal', [msg]);
    }
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "internal-error", msg);
    }
  }

  /**
   * Sends a warning message to be displayed in the main window.
   * @param {string} msg The warning message.
   * @returns {void}
   */
  warn(msg) {
    if(this._live_output) return this._live_output.write('warn', msg);
    if(this._automation_output) {
      this._automation_output('warn', [msg]);
    }
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "warn", msg);
    }
  }

  /**
   * Clears the command window, removing all current content.
   * @returns {void}
   */
  clc() {
    this.jsl.inter.format?._clearConsoleObjects();
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "clear");
    }
  }

  /**
   * Controls command-window diary logging in the main window.
   * @param {string} [action='toggle'] Diary action (`on`, `off`, `toggle`).
   * @param {string} [file_path] Optional absolute output file path.
   * @returns {void}
   */
  diary(action = 'toggle', file_path) {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "diary", {
        action: action,
        file_path: file_path
      });
    }
  }

  /**
   * Lists direct child processes through the host operating system.
   * @param {number} [pid=this.process_pid] Parent process ID.
   * @returns {Array<number>} Child process IDs.
   */
  listSubprocesses(pid = this.process_pid) {
    if(!Number.isInteger(pid) || pid <= 0) {
      throw new Error('Expected a positive process ID.');
    }
    if(pid !== this.process_pid) {
      throw new Error('Only JSLAB-owned subprocesses can be listed.');
    }
    return Array.from(this._subprocesses || []).filter(child => child.exitCode === null && child.pid)
      .map(child => child.pid);
  }

  /**
   * Tracks a launched subprocess and stops it if its workspace retired during launch.
   * @param {ChildProcess} child Launched child process.
   * @param {number} [generation] Workspace generation before starting the child.
   * @returns {ChildProcess} The original child handle.
   */
  _trackSubprocess(child, generation = this.jsl?.inter.execution?.generation) {
    this._subprocesses.add(child);
    const jsl = this.jsl;
    const reportUnhandled = error => {
      // Check before once-listeners remove themselves during error delivery.
      if(jsl && child.listenerCount('error') === 1) {
        void PRDC_JSLAB_EXECUTION.reportCallbackError(jsl, error, () => generation === jsl.inter.execution?.generation);
      }
    };
    const forget = () => {
      this._subprocesses.delete(child);
      child.removeListener('error', failed);
      child.removeListener(errorMonitor, reportUnhandled);
    };
    const failed = () => {
      if(!child.pid) {
        child.removeListener('exit', forget);
        forget();
      }
    };
    child.once('exit', forget);
    child.on(errorMonitor, reportUnhandled);
    child.on('error', failed);
    if(generation !== this.jsl?.inter.execution?.generation) {
      void this._stopOwnedSubprocess(child).catch(error => (this.jsl._console || console).error(error));
    }
    return child;
  }

  /**
   * Stops one exact child tracked by this environment and coalesces concurrent stops.
   * @param {ChildProcess} child Owned subprocess.
   * @returns {Promise<void>} Resolves after the child exits.
   */
  _stopOwnedSubprocess(child) {
    const NativePromise = this.jsl?._Promise || Promise;
    if(!child || !this._subprocesses.has(child) || !child.pid ||
      child.exitCode !== null || child.signalCode !== null) return NativePromise.resolve();
    const existing = this._subprocess_stops.get(child);
    if(existing) return existing;
    const stop = NativePromise.resolve().then(async () => {
      const running = () => child.exitCode === null && child.signalCode === null;
      if(!running()) return;
      if(process.platform === 'win32') {
        await new NativePromise((resolve, reject) => {
          cp.execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'],
            { windowsHide: true }, error => {
              try {
                if(error && running() && !child.kill()) reject(error);
                else resolve();
              } catch(kill_error) {
                reject(kill_error);
              }
            });
        });
      } else {
        child.kill('SIGTERM');
      }
      if(running()) {
        const deadline = AbortSignal.timeout(2000);
        while(running()) {
          try {
            await once(child, 'exit', { signal: deadline });
            break;
          } catch(error) {
            if(deadline.aborted) throw Error('Owned process did not exit: ' + child.pid);
            // Aborting the caller's launch signal can emit an error before exit.
            if(error?.name !== 'AbortError') throw error;
          }
        }
      }
    }).finally(() => this._subprocess_stops.delete(child));
    this._subprocess_stops.set(child, stop);
    return stop;
  }

  /**
   * Registers an owned subprocess's shutdown routine for bulk workspace cleanup.
   * @param {ChildProcess} child Owned subprocess.
   * @param {Function} shutdown Routine that releases the child, including forced termination if necessary.
   * @returns {void}
   */
  _setSubprocessShutdown(child, shutdown) {
    this._subprocess_shutdowns ??= new WeakMap();
    this._subprocess_shutdowns.set(child, shutdown);
  }

  /**
   * Stops owned processes, including their descendants on Windows.
   * @returns {Promise<void>}
   */
  async stopSubprocesses() {
    const NativePromise = this.jsl?._Promise || Promise;
    const children = Array.from(this._subprocesses);
    const results = await NativePromise.allSettled(children.map(async child => {
      const shutdown = this._subprocess_shutdowns?.get(child);
      return shutdown ? shutdown() : this._stopOwnedSubprocess(child);
    }));
    const errors = results.filter(result => result.status === 'rejected');
    if(errors.length) {
      throw new Error(errors.map(({ reason }) => String(reason?.message || reason)).join('; '));
    }
  }

  /**
   * Lists the contents of the current directory and returns them.
   * @returns {string[]} The contents of the current directory.
   */
  listFolderContents() {
    return fs.readdirSync(this.jsl.current_path);
  }

  /**
   * Requests an update of the file browser to reflect current directory or file changes.
   * @returns {void}
   */
  updateFileBrowser() {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "update-file-browser");
    }
  }

  /**
   * Displays the result of an operation in the workspace area of the main window.
   * @param {string} data The data or result to display.
   * @returns {void}
   */
  showAns(data) {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "show-ans", data);
    }
  }

  /**
   * Requests an update of the workspace to reflect changes in variables or state.
   * @returns {void}
   */
  updateWorkspace() {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "update-workspace");
    }
  }

  /**
   * Detects a proxy without invoking traps during workspace metadata collection.
   * @param {*} value Workspace value or a related object to inspect.
   * @returns {boolean} Whether the value is a proxy.
   */
  _isWorkspaceProxy(value) {
    return util_types.isProxy(value);
  }

  /**
   * Keeps the temporary export of a pending symbolic script out of the workspace.
   * @param {string} name Global property name.
   * @returns {boolean} Whether the property belongs to the loader.
   */
  _preserveContextGlobal(name) {
    return PRDC_JSLAB_SYMBOLIC_MATH._isTemporaryFactoryExport(name);
  }

  /**
   * Sets the workspace with the provided data, replacing the current state.
   * @returns {void}
   */
  setWorkspace() {
    if(!this.is_worker) {
      this.jsl._publishWorkspaceSnapshot(this.jsl.getWorkspace(), rows => {
        ipcRenderer.send("MainWindow", "set-workspace", rows);
      });
    }
  }

  /**
   * Saves a new path to the application's memory for quick access.
   * @param {string} new_path The path to save.
   * @returns {void}
   */
  savePath(new_path) {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "save-path", new_path);
    }
  }

  /**
   * Removes a previously saved path from the application's memory.
   * @param {string} saved_path The path to remove.
   * @returns {void}
   */
  removePath(saved_path) {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "remove-path", saved_path);
    }
  }

  /**
   * Sets the application's status message.
   * @param {string} state The current state of the application.
   * @param {string} txt The text message to display as status.
   * @returns {void}
   */
  setStatus(state, txt) {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "set-status", [state, txt]);
    }
  }

  /**
   * Updates the application's statistics, typically displayed in the status bar or a similar area.
   * @param {object} stats The statistical data to set.
   * @returns {void}
   */
  setStats(stats) {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "set-stats", stats);
    }
  }

  /**
   * Notifies the main window that code evaluation has started.
   * @param {*} id
   * @returns {void}
   */
  codeEvaluating(id) {
    if(!this.is_worker) {
      const result = ipcRenderer.sendSync('sync-message', 'execution-started', id);
      if(result && result.error) {
        throw new Error(result.error);
      }
      ipcRenderer.send("MainWindow", "code-evaluating");
    }
  }

  /**
   * Notifies the main window that code evaluation has finished.
   * @param {Object} [data]
   * @returns {void}
   */
  codeEvaluated(data = {}) {
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "code-evaluated", data);
      ipcRenderer.send("MainProcess", "code-evaluated", data);
    }
  }

  /**
   * Checks if a script resides within the current active directory or a saved directory, and if not, prompts to find the script.
   * @param {string} script_path The path of the script to check.
   * @returns {boolean} Returns true if the script directory is unknown, prompting for location; otherwise false.
   */
  checkScriptDir(script_path) {
    if(typeof script_path != 'string' || !script_path.length) {
      return false;
    }
    var script_dir = this.addPathSep(path.dirname(script_path));
    if(pathEqual(script_dir, this.jsl.current_path) ||
        this.jsl.saved_paths.includes(script_dir)) {
      return false;
    } else {
      ipcRenderer.send("MainWindow", "unknown-script-dir", script_path);
      return true;
    }
  }

  /**
   * Ensures a path string ends with a path separator, appending one if necessary.
   * @param {string} path_str The path string to modify.
   * @returns {string} The modified path string with a trailing separator.
   */
  addPathSep(path_str) {
    if(path_str && path_str[path_str.length - 1] != path.sep) {
      path_str += path.sep;
    }
    return path_str;
  }

  /**
   * Changes the current working directory to the specified path.
   * @param {string} new_path The path to set as the current working directory.
   * @returns {void}
   */
  cd(new_path) {
    this.jsl.setPath(new_path);
    if(!this.is_worker) {
      ipcRenderer.send("MainWindow", "set-current-path", new_path,
        undefined, false);
    }
  }

  /**
   * Retrieves a default path based on a specified type, e.g., documents, downloads.
   * @param {string} type The type of default path to retrieve.
   * @returns {string} The default path for the specified type.
   */
  getDefaultPath(type) {
    if(!this.is_worker) {
      return ipcRenderer.sendSync("sync-message", "get-path", type) + path.sep;
    }
    return false;
  }

  /**
   * Opens the specified folder in the file manager.
   * @param {string} file_path The path of the folder to open.
   * @returns {*}
   */
  openFolder(file_path) {
    if(!this.is_worker) {
      return ipcRenderer.send("MainProcess", "open-folder", file_path);
    }
    return false;
  }

  /**
   * Opens the specified directory in the file manager. This method is similar to `openFolder`.
   * @param {string} file_path The path of the directory to open.
   * @returns {*}
   */
  openDir(file_path) {
    if(!this.is_worker) {
      return ipcRenderer.send("MainProcess", "open-dir", file_path);
    }
    return false;
  }

  /**
   * Shows the specified file in the folder using the file manager.
   * @param {string} file_path The path of the file to show.
   * @returns {*}
   */
  showFileInFolder(file_path) {
    if(!this.is_worker) {
      return ipcRenderer.send("MainProcess", "show-file-in-folder", file_path);
    }
    return false;
  }

  /**
   * Shows the specified file in the directory using the file manager. This is similar to `showFileInFolder`.
   * @param {string} file_path The path of the file to highlight.
   * @returns {*}
   */
  showFileInDir(file_path) {
    if(!this.is_worker) {
      return ipcRenderer.send("MainProcess", "show-file-in-dir", file_path);
    }
    return false;
  }

  /**
   * Retrieves desktop sources through the main process.
   * @param {boolean} [asynchronous=false] Collects sources without blocking the renderer.
   * @returns {DesktopSource[]|Promise<DesktopSource[]>|false} Desktop sources or false when unsupported.
   */
  getDesktopSources(asynchronous = false) {
    if(!this.is_worker) {
      return asynchronous ? ipcRenderer.invoke('get-desktop-sources') : ipcRenderer.sendSync('get-desktop-sources');
    }
    return false;
  }

  /**
   * Prints window to PDF format.
   * @param {string} wid - The window ID.
   * @param {Object} options - Options for printing
   * @returns {Buffer} Generated PDF data.
   */
  printWindowToPdf(wid, options) {
    if(!this.is_worker) {
      return ipcRenderer.invoke('print-sub-win-to-pdf', wid, options);
    }
    return false;
  }

  /**
   * Executes a system command asynchronously.
   * @param {...*} args Command arguments.
   * @returns {*}
   */
  exec(...args) {
    const { execution } = this.jsl.inter;
    const generation = execution?.generation;
    if(typeof args[args.length - 1] === 'function') {
      args[args.length - 1] = this._observeHostCallback(args[args.length - 1]);
    }
    return this._trackSubprocess(cp.exec(...args), generation);
  }

  /**
   * Runs a native executable with separate arguments and a workspace-owned callback.
   * @param {string} file Executable name or path.
   * @param {string[]} args Arguments passed to the executable.
   * @param {Function} callback Completion callback.
   * @returns {Object} Tracked subprocess.
   */
  _execFile(file, args, callback) {
    const generation = this.jsl.inter.execution?.generation;
    return this._trackSubprocess(cp.execFile(file, args, { windowsHide: true },
      this._observeHostCallback(callback)), generation);
  }

  /**
   * Reports host callback failures in the lifetime of their native subscription.
   * @param {Function} callback Completion or notification callback.
   * @param {Function} [isOwned] Checks whether the native subscription still owns the failure.
   * @returns {Function} Wrapped callback preserving its receiver and arguments.
   */
  _observeHostCallback(callback, isOwned) {
    const { jsl } = this;
    const { execution } = jsl.inter;
    const generation = execution?.generation;
    const guarded = execution?.wrap(callback) ?? callback;
    const isCurrent = () => generation === execution?.generation && (!isOwned || isOwned());
    const alreadyObserved = isOwned ? PRDC_JSLAB_EXECUTION.createCallbackPromiseObserver(jsl) : undefined;
    return function(...args) {
      PRDC_JSLAB_EXECUTION.invokeActivityCallback(jsl, guarded, this, args, isCurrent, alreadyObserved);
    };
  }

  /**
   * Executes a system command synchronously and returns the result.
   * @param {...*} args Command arguments.
   * @returns {*} The result of the command execution.
   */
  execSync(...args) {
    return cp.execSync(...args);
  }

  /**
   * Spawns child process synchronously.
   * @param {...*} args Command arguments.
   * @returns {*}
   */
  spawnSync(...args) {
    return cp.spawnSync(...args);
  }

  /**
   * Runs Emscripten from the configured SDK or the application PATH.
   * @param {string[]} args Compiler arguments.
   * @param {Object} options Child process options.
   * @returns {Object} Compiler process result.
   */
  spawnEmscripten(args, options) {
    const sdk = process.env.EMSDK;
    const script = sdk && path.join(sdk, 'upstream', 'emscripten', 'emcc.py');
    if(script && fs.existsSync(script)) {
      return this.spawnSync(process.env.EMSDK_PYTHON || 'python', [script, ...args], options);
    }
    return this.spawnSync('emcc', args, options);
  }

  /**
   * Spawns child process asynchronously.
   * @param {...*} args Command arguments.
   * @returns {*}
   */
  spawn(...args) {
    const generation = this.jsl.inter.execution?.generation;
    return this._trackSubprocess(cp.spawn(...args), generation);
  }

  /**
   * Sends a PTY action request to the Electron main process (sync IPC).
   * @param {string} action - PTY action name (e.g. "create", "write", "resize", "kill").
   * @param {Object} data - Action payload passed to the main process.
   * @returns {*} Synchronous IPC result from the main process, or false when running in worker.
   */
  sendPty(action, data) {
    if(!this.is_worker) {
      if(action === 'create' && Array.isArray(data) && data[2]?.env) {
        const [shell, args, options] = data;
        data = [shell, args, { ...options, env: { ...options.env } }];
      }
      return ipcRenderer.sendSync("sync-message", "pty", { action: action, data: data });
    }
    return false;
  }

  /**
   * Resets the sandbox environment by sending a synchronous IPC message if not in a worker.
   * @returns {void}
   */
  resetSandbox() {
    if(!this.is_worker) {
      ipcRenderer.sendSync("sync-message", "reset-sandbox");
    }
  }

  /**
   * Resets the app.
   * @returns {void}
   */
  resetApp() {
    if(!this.is_worker) {
      ipcRenderer.sendSync("sync-message", "reset-app");
    }
  }

  /**
   * Loads and instantiates a WebAssembly module from disk with an optional import object.
   * @param {string} module_path - Path to the `.wasm` module to load.
   * @param {Object} [import_object] - Optional import object to provide to the module.
   * @returns {WebAssembly.Instance|boolean} The instantiated module instance, or `false` if the path could not be resolved.
   */
  requireWasm(module_path, import_object) {
    var resolved_path = this.jsl.pathResolve(module_path);
    if(resolved_path === false) {
      return false;
    }

    const bytes = fs.readFileSync(resolved_path);
    const imports = {};
    if(import_object && typeof import_object === 'object') {
      Object.keys(import_object).forEach(function(key) {
        imports[key] = import_object[key];
      });
    }
    if(!imports.env || typeof imports.env !== 'object') {
      imports.env = {};
    }

    const wasm_module = new WebAssembly.Module(bytes);
    const wasm_instance = new WebAssembly.Instance(wasm_module, imports);
    wasm_instance.module = wasm_module;
    return wasm_instance;
  }

  /**
   * Returns the native CommonJS module runtime.
   * @returns {Function} Node module constructor.
   */
  _getModuleRuntime() {
    return require('module');
  }

  /**
   * Resolves a configured scientific constructor before runtime require overrides.
   * @param {Object} module_data Configured module.
   * @returns {Function} Scientific constructor.
   */
  _getSubmoduleConstructor(module_data) {
    return require('./' + module_data.file)[module_data.class_name];
  }

  /**
   * Initializes the bundled Python runtime when symbolic math requests it.
   * @param {Object} [options] Options for the operation.
   * @returns {Promise<*>}
   */
  async _loadPyodide(options = {}) {
    const folder = path.join(this.jsl.app_path, 'lib', 'sympy-0.26.2');
    const factory = await PRDC_JSLAB_SYMBOLIC_MATH._loadSymbolicFactory(pathToFileURL(path.join(folder, 'pyodide.js')), 'loadPyodide');
    return factory(options);
  }

  /**
   * Loads Giac's factory and WebAssembly bytes from the application resources.
   * @returns {Promise<*>}
   */
  async _loadGiac() {
    const folder = path.join(this.jsl.app_path, 'lib', PRDC_APP_CONFIG.GIAC_BUNDLE);
    const wasm_binary = await fs.promises.readFile(path.join(folder, 'giac.wasm'));
    const factory = await PRDC_JSLAB_SYMBOLIC_MATH._loadSymbolicFactory(pathToFileURL(path.join(folder, 'giac.js')), 'createJslabGiac');
    return factory({ wasmBinary: wasm_binary });
  }

  /**
   * Routes native require through the sandbox workspace search paths.
   * @param {Function} Module Node module constructor.
   * @returns {void}
   */
  _configureModuleRequire(Module) {
    const jsl = this.jsl;
    this._native_module_cache = Module._cache;
    this._preloaded_native_modules = new Set(Object.keys(Module._cache));
    Module.prototype.require = function workspaceRequire(...args) {
      const name = jsl.pathResolve(args[0], this);
      if(!name) {
        return false;
      }
      args[0] = name;
      let value;
      try {
        value = jsl._require.apply(this, args);
      } catch(error) {
        try { jsl.inter.eval?.source_errors.captureRequireCaller(error, workspaceRequire); } catch {}
        throw error;
      }
      const filename = Module._cache[name] || Module.isBuiltin(name) ? name : Module._resolveFilename(name, this, false);
      if(Module._cache[filename]?.loaded !== false && !jsl.required_modules.includes(filename)) {
        jsl.required_modules.push(filename);
        if(jsl.ready) jsl.onStatsChange();
      }
      return value;
    };
  }

  /**
   * Removes workspace-loaded CommonJS modules while keeping the renderer's preloaded modules.
   * @param {string} [name] Resolved module identifier. Omit to clear the workspace module cache.
   * @returns {void}
   */
  _clearNativeModuleCache(name) {
    const cache = this._native_module_cache;
    if(!cache) return;
    for(const key of name === undefined ? Object.keys(cache) : [name]) {
      if(!this._preloaded_native_modules.has(key)) delete cache[key];
    }
  }

  /**
   * Builds the initialization source for a child sandbox worker.
   * @returns {string} Worker initialization source.
   */
  _getWorkerInit() {

    return `
      self.is_worker = global.is_worker = true;
      global.debug = ${this.debug};
      global.version = '${this.version}';
      global.platform = '${this.platform}';
      global.process_arguments = process.argv;

      const internal_app_path = ${JSON.stringify(this.jsl.app_path)};
      const internal_packed = ${JSON.stringify(this.jsl.packed)};

      require(internal_app_path + "/js/other-shared/init-config.js");

      importScripts(internal_app_path + '/lib/luxon-3.4.4/luxon-3.4.4.min.js');
      importScripts(internal_app_path + '/lib/math-11.8.2/math-11.8.2.min.js');
      importScripts(internal_app_path + '/lib/sprintf-1.1.3/sprintf-1.1.3.min.js');
      importScripts(internal_app_path + '/node_modules/fmin/build/fmin.min.js');

      const { PRDC_JSLAB_LIB } = require(internal_app_path + '/js/sandbox/jslab');
      const { PRDC_JSLAB_ENV } = require(internal_app_path + '/js/sandbox/jslab-env-electron');
      const { initializeWasm } = require(internal_app_path + '/js/sandbox/jslab-wasm-loader');
      await initializeWasm(
        require(internal_app_path + '/build/wasm/native/native_module.js'),
        require(internal_app_path + '/build/wasm/native/alpha_shape_3d.js'));
      await PRDC_JSLAB_ENV.initializeSourceMaps();

      // Global variables
      var jsl = new PRDC_JSLAB_LIB(internal_app_path, internal_packed, PRDC_JSLAB_ENV);
      jsl.current_path = ${JSON.stringify(this.jsl.current_path)};
      jsl.includes_path = ${JSON.stringify(this.jsl.includes_path)};
      jsl.saved_paths = ${JSON.stringify(this.jsl.saved_paths)};
    `;

  }

  /**
   * Connects presentation behavior to the host's storage and preview transport.
   * @param {Object} presentation Shared presentation controller.
   * @returns {Object} Presentation transport.
   */
  _createPresentationTransport(presentation) {
    return new PRDC_JSLAB_ELECTRON_PRESENTATION_TRANSPORT(presentation);
  }

  /**
   * Creates a native worker for module-method dispatch.
   * @returns {Worker} Module worker.
   */
  _createModuleWorker() {
    const worker = new this.context.Worker(this.jsl.app_path + '/js/backend-electron/init-worker.js');
    const retire = event => {
      if(event.data?.type !== '__JSLAB_MODULE_WORKER_CLOSED__') return;
      event.stopImmediatePropagation();
      worker.removeEventListener('message', retire, true);
      worker.terminate();
    };
    worker.addEventListener('message', retire, true);
    return worker;
  }

}

exports.PRDC_JSLAB_ENV = PRDC_JSLAB_ENV;
