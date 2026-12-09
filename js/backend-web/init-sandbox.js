/**
 * @file Browser iframe startup for the shared JSLAB web sandbox
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_ENV } = require('../sandbox/jslab-env-web');

const { PRDC_JSLAB_LANGUAGE } = require('../other-shared/language');

const { PRDC_JSLAB_WEB_BROWSER } = require("./browser");

const { PRDC_JSLAB_WEB_SANDBOX_STARTUP } = require("./sandbox-startup");

/**
 * Starts the shared scientific runtime inside a browser document.
 */
class PRDC_JSLAB_WEB_INIT_SANDBOX {



  /**
   * Returns bridge.
   * @returns {*}
   */
  static getBridge() {
    return PRDC_JSLAB_WEB_BROWSER.getBridge();
  }

  /**
   * Initializes the scientific sandbox and its host bridge.
   * @returns {Promise<void>}
   */
  static async bootSandbox() {
    const { configureWasm } = require("../sandbox/jslab-wasm-loader");
    const NativePromise = Promise;
    var wasm_info = globalThis.parent && globalThis.parent.__JSLAB_WEB_NATIVE_WASM__
      ? globalThis.parent.__JSLAB_WEB_NATIVE_WASM__
      : {};
    function lazyWasmFactory(global_name, entry) {
      return async function() {
        if(typeof globalThis[global_name] != 'function') {
          var base_url = globalThis.parent && globalThis.parent.location
            ? globalThis.parent.location.href
            : globalThis.document.baseURI;
          var version = wasm_info.version ? '?v=' + encodeURIComponent(wasm_info.version) : '';
          var url = new URL('./wasm/native/' + entry + version, base_url).href;
          await new NativePromise(function(resolve, reject) {
            var script = document.createElement('script');
            script.src = url;
            script.onload = resolve;
            script.onerror = function() {
              reject(new Error('Unable to load WebAssembly backend: ' + url));
            };
            document.head.appendChild(script);
          });
        }
        if(typeof globalThis[global_name] != 'function') {
          throw new Error('WebAssembly backend factory is unavailable: ' + global_name);
        }
        return await globalThis[global_name]();
      };
    }
    configureWasm(
      lazyWasmFactory('PRDC_JSLAB_NATIVE_MODULE_FACTORY',
        wasm_info.native_module && wasm_info.native_module.entry || 'native_module.js'),
      lazyWasmFactory('PRDC_JSLAB_ALPHA_SHAPE_3D_FACTORY',
        wasm_info.alpha_shape_3d && wasm_info.alpha_shape_3d.entry || 'alpha_shape_3d.js')
    );
    var bridge = PRDC_JSLAB_WEB_INIT_SANDBOX.getBridge();
    var language = bridge && typeof bridge.getLanguage == 'function'
      ? bridge.getLanguage()
      : null;
    var lang = new PRDC_JSLAB_LANGUAGE(undefined, {}, { document: null });
    lang.set(language ? language.lang : 'en');

    globalThis.language = lang;

    await PRDC_JSLAB_WEB_SANDBOX_STARTUP.loadLuxon(globalThis.parent.location.href);
    var jsl = new PRDC_JSLAB_LIB('', false, PRDC_JSLAB_ENV);
    jsl.current_path = '/workspace/';
    jsl.includes_path = '/includes/';
    jsl.saved_paths = ['/workspace/'];

    jsl.emitRuntimeMessage = function(message, level) {
      if(jsl.inter.env._live_output && !jsl.inter.env._detached_error) {
        return jsl.inter.env._live_output.write(level, message);
      }
      var current_bridge = PRDC_JSLAB_WEB_INIT_SANDBOX.getBridge();
      if(current_bridge && typeof current_bridge.emitSandboxRuntimeLog == 'function') {
        current_bridge.emitSandboxRuntimeLog(message, level || 'info');
      }
    };
    jsl.emitUnavailable = function(message) {
      jsl.emitRuntimeMessage(message, 'warn');
    };
    let latest_workspace = [];
    jsl.onWorkspaceUpdated = function() {
      const rows = latest_workspace = snapshotWorkspace();
      var current_bridge = PRDC_JSLAB_WEB_INIT_SANDBOX.getBridge();
      if(current_bridge && typeof current_bridge.emitSandboxWorkspaceUpdated == 'function') {
        jsl._publishWorkspaceSnapshot(rows, rows => current_bridge.emitSandboxWorkspaceUpdated(rows));
      }
    };
    jsl.onStatsUpdated = function(stats) {
      var current_bridge = PRDC_JSLAB_WEB_INIT_SANDBOX.getBridge();
      if(current_bridge && typeof current_bridge.emitSandboxStatsUpdated == 'function') {
        current_bridge.emitSandboxStatsUpdated(stats || {});
      }
    };
    jsl.onStatusUpdated = function(state, text) {
      var current_bridge = PRDC_JSLAB_WEB_INIT_SANDBOX.getBridge();
      if(current_bridge && typeof current_bridge.emitSandboxStatusUpdated == 'function') {
        current_bridge.emitSandboxStatusUpdated(state, text);
      }
    };

    var startup_workspace = new Set(jsl.getWorkspaceProperties());

    function snapshotWorkspace() {
      var snapshot = [];
      jsl.getWorkspace().forEach(function(row) {
        if(row && row.length &&
            !startup_workspace.has(row[0]) &&
            typeof row[0] == 'string' &&
            !row[0].startsWith('__JSLAB_') &&
            !row[0].startsWith('__jsl_')) {
          snapshot.push(row);
        }
      });
      snapshot.sort(function(a, b) {
        return String(a[0]).localeCompare(String(b[0]));
      });
      return snapshot;
    }

    async function evaluateResult(code, { show_output = true, path = 'jslcmdwindow', run_last = false, live = false } = {}) {
      const result = live ? await jsl.inter.eval.evalLiveCode(code, path, live) :
        run_last ? await jsl.inter.eval.runLast() :
        await jsl.inter.eval.evalCodeFromMain(String(code || ''), show_output, path);
      return { ...result, preview: PRDC_JSLAB_WEB_SANDBOX_STARTUP.previewValue(result.value),
        workspace: latest_workspace.map(row => row.slice()) };
    }

    async function evaluate(code) {
      const result = await evaluateResult(code);
      if(!result.success) {
        throw Object.assign(new Error(result.error), { error_details: result.error_details });
      }
      return { ...result, ok: true };
    }

    function setLanguage(next_lang) {
      lang.set(next_lang);
      try {
        if(jsl.inter.figures && typeof jsl.inter.figures._updateLanguage == 'function') {
          jsl.inter.figures._updateLanguage();
        }
        if(jsl.inter.windows && typeof jsl.inter.windows._updateLanguage == 'function') {
          jsl.inter.windows._updateLanguage();
        }
      } catch{}
      jsl.onStatusUpdated('ready', lang.currentString(87));
      return true;
    }

    function notifyWindowClosed(wid) {
      try {
        if(jsl.inter.windows && typeof jsl.inter.windows._closedWindow == 'function') {
          jsl.inter.windows._closedWindow(wid);
        }
      } finally {
        retireWorkerPlots();
      }
      return true;
    }

    let animation_lifetime = new AbortController();
    const stopAnimations = () => {
      const lifetime = animation_lifetime;
      animation_lifetime = new AbortController();
      lifetime.abort();
      jsl.inter.gui?._stopAnimations();
    };
    jsl.inter.execution.onWorkspaceClear = stopAnimations;

    function clearWorkspace() {
      jsl.clear();
      jsl._cancelActivityWorkspaceRefresh();
      jsl.onWorkspaceUpdated();
      return latest_workspace.map(row => row.slice());
    }

    function getCompletions(data) {
      if(jsl.inter &&
          jsl.inter.basic &&
          typeof jsl.inter.basic.getCompletions == 'function') {
        return jsl.inter.basic.getCompletions(data);
      }
      return [];
    }

    function getConsoleProperties(request) {
      return jsl.inter.format._consoleProperties(request.object_id, request.offset, request.limit);
    }

    function getConsoleAccessor(request) {
      return jsl.inter.format._consoleAccessor(request.object_id, request.property);
    }

    function getConsolePreview(expression) {
      return jsl.inter.basic._getConsolePreview(expression);
    }

    function isConsoleExpressionComplete(code) {
      return jsl.inter.basic._isConsoleExpressionComplete(code);
    }

    const worker_plots = new Map();
    const { FIGURE_COMMANDS, PLOT_COMMANDS } = require("./worker-ui");
    const retireWorkerPlots = () => {
      for(const [handle, plot] of worker_plots) {
        if(plot._removed || jsl.inter.figures.getFigure(plot.fid)?.plot !== plot) worker_plots.delete(handle);
      }
    };
    async function workerUI(operation, defer_frame = false) {
      const figures = jsl.inter.figures;
      if(operation.kind === 'figure') {
        figures.figure(operation.fid);
        await figures.getFigure(operation.fid).ready;
      } else if(operation.kind === 'plot') {
        figures.figure(operation.fid);
        const plot = figures.plot(...operation.args);
        retireWorkerPlots();
        worker_plots.set(operation.handle, plot);
        try {
          await plot.ready;
        } catch(error) {
          if(worker_plots.get(operation.handle) === plot) worker_plots.delete(operation.handle);
          throw error;
        }
      } else if(operation.kind === 'plot-method') {
        const plot = worker_plots.get(operation.handle);
        if(!PLOT_COMMANDS.includes(operation.method) || (plot && typeof plot[operation.method] !== 'function')) {
          throw Error('Unknown remote plot method.');
        }
        if(!plot || plot._removed || figures.getFigure(plot.fid)?.plot !== plot) {
          worker_plots.delete(operation.handle);
          return false;
        }
        if(operation.method === 'print') {
          await figures.getFigure(plot.fid)._pendingFrame();
          if(plot._removed || figures.getFigure(plot.fid)?.plot !== plot) return false;
        }
        await plot[operation.method](...operation.args);
        if(operation.method === 'remove' && worker_plots.get(operation.handle) === plot) {
          worker_plots.delete(operation.handle);
        }
        if(operation.method === 'update') {
          const figure = figures.getFigure(plot.fid);
          if(figure?.plot === plot) {
            const frame = figure._waitForFrame();
            if(defer_frame) return { frame };
            await frame;
          }
        }
      } else if(operation.kind === 'figure-method') {
        if(!FIGURE_COMMANDS.includes(operation.method)) {
          throw Error('Unsupported worker figure operation.');
        }
        const figure = figures.getFigure(operation.fid);
        if(!figure) return false;
        if(operation.method === 'print' || operation.method === 'saveFigure') {
          const plot = figure.plot;
          await figure._pendingFrame();
          if(figures.getFigure(operation.fid) !== figure || figure.plot !== plot) return false;
        }
        figures.figure(operation.fid);
        if(operation.method === 'print') {
          await figures.getPlot(operation.fid).print(...operation.args);
        } else {
          await figures[operation.method](...operation.args);
        }
      } else if(operation.kind === 'close') {
        try {
          if(operation.fid === 'all') {
            await figures._closeAllFigures();
          } else {
            await figures.closeFigure(operation.fid);
          }
        } finally {
          retireWorkerPlots();
        }
      } else {
        throw Error('Unsupported worker UI operation.');
      }
      return true;
    }

    globalThis.__JSLAB_WEB_SANDBOX__ = {
      jsl: jsl,
      handshake: function() {
        return {
          runtime: 'shared-web-sandbox-frame',
          note: '',
          workspace: snapshotWorkspace(),
          capabilities: jsl.env.getCapabilities(),
          runtime_info: typeof jsl.env.getRuntimeInfo == 'function'
            ? jsl.env.getRuntimeInfo()
            : {}
        };
      },
      evaluate: evaluate,
      evaluateResult,
      releaseLiveSection: id => jsl.inter.gui._live_controls.release(id),
      workerUI,
      buildPresentationDocument: (root_path, signal) => jsl.inter.presentation._host._buildPresentationDocument(root_path, signal),
      resolveSimulateValue: (expression, request_id) => jsl.inter.env._resolveSimulateValue(expression, request_id),
      publishSimulation: data => Boolean(jsl.inter.env._publishSimulateResult(data)),
      openSimulationAnimation: (data, owner_signal) => jsl.inter.env._openSimulateAnimation(data,
        owner_signal ? AbortSignal.any([animation_lifetime.signal, owner_signal]) : animation_lifetime.signal),
      stopAnimations,
      setLanguage: setLanguage,
      clearWorkspace: clearWorkspace,
      getHelp: (name, type) => jsl.inter.docs._formatHelp(name, type),
      getCompletions: getCompletions,
      getConsoleProperties: getConsoleProperties,
      clearConsoleObjects: () => jsl.inter.format._clearConsoleObjects(),
      getConsoleAccessor: getConsoleAccessor,
      getConsolePreview: getConsolePreview,
      isConsoleExpressionComplete: isConsoleExpressionComplete,
      notifyWindowClosed: notifyWindowClosed
    };
  }
}


globalThis.global = globalThis;


PRDC_JSLAB_WEB_SANDBOX_STARTUP.ensureBrowserProcess();

if(typeof globalThis.process_arguments == 'undefined') {
  globalThis.process_arguments = [];
}
globalThis.process.argv = globalThis.process_arguments.slice();
globalThis.__JSLAB_RUNTIME__ = 'web';

require("../other-shared/init-config");

var strings = require("../../config/lang.json");
var { PRDC_JSLAB_LIB } = require("../sandbox/jslab");

PRDC_JSLAB_WEB_INIT_SANDBOX.bootSandbox().catch(function(err) {
  globalThis.__JSLAB_WEB_SANDBOX_BOOT_ERROR__ = err && err.stack
    ? String(err.stack)
    : String(err);
  console.error(err && err.stack ? err.stack : err);
});
