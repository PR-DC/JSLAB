/**
 * @file Isolated numerical JSLAB worker with source debugging
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_ENV } = require('../sandbox/jslab-env-web');
const { PRDC_JSLAB_EXECUTION } = require('../sandbox/jslab-execution');
const { PRDC_JSLAB_WEB_SANDBOX_STARTUP } = require('./sandbox-startup');

const { PRDC_JSLAB_LANGUAGE } = require('../other-shared/language');

/**
 * Initializes the scientific runtime and debugger inside a browser worker.
 */
class PRDC_JSLAB_WEB_INIT_WORKER {

  /**
   * Starts the ordinary scientific runtime with an in-memory file snapshot.
   * @param {*} buffer
   * @param {Object} [options] Options for the operation.
   * @returns {Promise<void>}
   */
  static async initialize(buffer, options = {}) {
    if(options.remote_ui) {
      remote = new PRDC_JSLAB_REMOTE_UI_CLIENT(send, new Int32Array(buffer, 0, 8));
      globalThis.window = remote.root('window');
      globalThis.document = remote.root('document');
      globalThis.__JSLAB_WEB_MEDIA__ = remote.root('media');
    }
    const host = remote?.root('bridge');
    const locateFile = name => new URL('../wasm/native/' + name, location.href).href;
    function lazyWorkerWasmFactory(global_name, entry) {
      return function() {
        if(typeof globalThis[global_name] != 'function') {
          var build = wasm_manifest.generated_at || wasm_manifest.version;
          var version = build ? '?v=' + encodeURIComponent(build) : '';
          importScripts(new URL('../wasm/native/' + entry + version, location.href).href);
        }
        return globalThis[global_name]({ locateFile });
      };
    }
    configureWasm(
      lazyWorkerWasmFactory('PRDC_JSLAB_NATIVE_MODULE_FACTORY', 'native_module.js'),
      lazyWorkerWasmFactory('PRDC_JSLAB_ALPHA_SHAPE_3D_FACTORY', 'alpha_shape_3d.js')
    );
    globalThis.language = new PRDC_JSLAB_LANGUAGE(undefined, {}, { document: null });
    globalThis.language.set(options.lang || 'en');
    globalThis.__JSLAB_WEB_BRIDGE__ = {
      readWorkspaceTextSync(path) {
        if(!files.has(path)) {
          throw Error('File not found: ' + path);
        }
        const data = files.get(path);
        return typeof data === 'string' ? data : new TextDecoder().decode(data);
      },
      readWorkspaceBytesSync(path) {
        const data = files.get(path);
        return typeof data === 'string' ? new TextEncoder().encode(data) : data;
      },
      existsWorkspaceFileSync(path) {
        return files.has(path);
      }
    };
    if(remote) {
      globalThis.__JSLAB_WEB_BRIDGE__ = new Proxy(globalThis.__JSLAB_WEB_BRIDGE__, {
        get(target, key) {
          return key in target ? target[key] : host[key];
        }
      });
    }
    ChildWorker = createWorkerClass(() => jsl, files, send);
    globalThis.Worker = ChildWorker;
    await PRDC_JSLAB_WEB_SANDBOX_STARTUP.loadLuxon(new URL('../', location.href));
    jsl = new PRDC_JSLAB_LIB('', false, PRDC_JSLAB_ENV);
    jsl.inter.execution._send = send;
    if(options.child_source === undefined) {
      jsl.inter.execution.onWorkspaceClear = () => send({ type: 'workspace-cleared' });
      jsl.onStatsUpdated = stats => send({ type: 'workspace-stats', stats });
      jsl.onStatsChange();
    }
    if(remote) {
      jsl.inter.execution.remote_ui = remote;
      remote.guard = callback => jsl.inter.execution.wrap(callback);
      remote.getCallbackGeneration = () => jsl.inter.execution.generation;
      remote.createCallbackPromiseObserver = () => PRDC_JSLAB_EXECUTION.createCallbackPromiseObserver(jsl);
      remote.onCallbackActivity = () => {
        if(jsl.ready && !jsl.no_stats) jsl._scheduleActivityWorkspaceRefresh();
      };
      remote.onCallbackError = error => jsl.inter.eval.reportAsyncError(error);
      remote.onInterrupt = () => jsl.inter.execution.cancel(jsl.inter.execution.current?.id || null);
    }
    jsl.current_path = '/workspace/';
    jsl.includes_path = '/includes/';
    jsl.saved_paths = ['/workspace/'];
    jsl.emitRuntimeMessage = (message, level) => {
      if(jsl.inter.env._live_output && !jsl.inter.env._detached_error) {
        return jsl.inter.env._live_output.write(level, message);
      }
      send({ type: 'runtime-log', message: message, level: level || 'info' });
    };
    jsl.emitUnavailable = message => jsl.emitRuntimeMessage(message, 'warn');
    jsl.onWorkspaceUpdated = () => jsl._publishWorkspaceSnapshot(jsl.getWorkspace(), workspace => {
      send({ type: 'workspace', workspace });
    });
    debugger_runtime = new PRDC_JSLAB_WEB_DEBUGGER_RUNTIME(jsl, buffer);
    jsl.inter.execution.debugger_runtime = debugger_runtime;
    modules = new PRDC_JSLAB_WEB_WORKER_MODULES(jsl, files);
    jsl.context.require = modules.require.bind(modules);
    jsl._initial_function_descriptors.set('require', Object.getOwnPropertyDescriptor(jsl.context, 'require'));
    jsl.inter.execution.module_cache = modules;
    ui = new PRDC_JSLAB_WEB_WORKER_UI(jsl, files, send);
    jsl.inter.execution.web_ui = ui;
    if(!remote) {
      ui.install();
    }
    jsl.inter.execution.beforeComplete = async () => {
      if(remote) {
        for(const figure of Object.values(jsl.inter.figures.open_figures)) {
          await figure._waitForDrawReady();
        }
      }
      await ui.flush();
    };
    const bridge = globalThis.__JSLAB_WEB_BRIDGE__;
    if(remote) {
      const refreshWorkspaceFiles = async (paths, signal) => {
        const imported = await ui.request({ kind: 'read-workspace-selection', paths });
        if(signal?.aborted) return;
        modules.updateFiles(imported);
      };
      const withHostSignal = async (start, signal) => {
        if(signal?.aborted) return false;
        const controller = signal ? new window.AbortController() : undefined;
        const abort = () => controller.abort();
        signal?.addEventListener('abort', abort, { once: true });
        try {
          return await start(controller?.signal);
        } finally {
          signal?.removeEventListener('abort', abort);
        }
      };
      bridge.showOpenDialog = async (options, signal) => {
        const selected = await withHostSignal(owner => host.showOpenDialog(options, owner), signal);
        if(!selected || signal?.aborted) return false;
        const paths = Array.from(selected);
        await refreshWorkspaceFiles(paths, signal);
        return signal?.aborted ? false : paths;
      };
      bridge.showSaveDialog = (options, signal) =>
        withHostSignal(owner => host.showSaveDialog(options, owner), signal);
      bridge.saveLocalFile = (target, data, options, signal) =>
        withHostSignal(owner => host.saveLocalFile(target, data, options, owner), signal);
      bridge.compileLatex = (file, signal) => withHostSignal(owner => host.compileLatex(file, owner), signal);
      bridge.svgToPdf = (data, width, height, fonts, signal) =>
        withHostSignal(owner => host.svgToPdf(data, width, height, fonts, owner), signal);
      const cachedPath = path => files.has(path) ? path :
        Array.from(files.keys()).find(name => name.toLowerCase() === path.toLowerCase());
      bridge.prepareWorkspaceBinaryFileSync = (path, mode) => {
        const changed = host.prepareWorkspaceBinaryFileSync(path, mode);
        if(changed) files.set(cachedPath(path) || path, new Uint8Array());
        return changed;
      };
      bridge.writeWorkspaceBinaryRangeSync = (path, bytes, offset) => {
        const start = host.writeWorkspaceBinaryRangeSync(path, bytes, offset);
        const filename = cachedPath(path) || path;
        const previous = files.get(filename);
        const original = typeof previous === 'string' ? new TextEncoder().encode(previous) : previous;
        const size = JSON.parse(host.getWorkspacePathMetadataSync(path, false)).size;
        const updated = new Uint8Array(size);
        if(original) updated.set(original.subarray(0, size));
        updated.set(bytes, start);
        files.set(filename, updated);
        return start;
      };
      bridge.copyWorkspaceFileSync = (source, destination) => {
        const to = host.copyWorkspaceFileSync(source, destination);
        if(!to) return false;
        const from = cachedPath(source);
        if(from) modules.updateFiles({ [to]: files.get(from) });
        return true;
      };
      bridge.moveWorkspaceFileSync = (source, destination) => {
        const moved = host.moveWorkspaceFileSync(source, destination);
        if(!moved) return moved;
        const from = cachedPath(source);
        const to = cachedPath(destination) || destination;
        if(from && from !== to) {
          files.set(to, files.get(from));
          files.delete(from);
          modules.clear();
        }
        return moved;
      };
      bridge.removeWorkspacePathSync = requested_path => {
        const removed = host.removeWorkspacePathSync(requested_path);
        if(!removed) return false;
        const { path, recursive } = JSON.parse(removed);
        modules.removeFiles(path, recursive);
        return true;
      };
      bridge.prepareExamples = async () => {
        const folder = await host.prepareExamples();
        await refreshWorkspaceFiles([folder]);
        return folder;
      };
    }
    const pending_writes = new Map();
    const publishWorkspaceWrite = (path, data, operation) => {
      files.set(path, data);
      const pending = ui.request(operation);
      pending_writes.set(path, pending);
      const settle = () => {
        if(pending_writes.get(path) === pending) pending_writes.delete(path);
      };
      pending.then(settle, settle);
      return true;
    };
    // Keep same-command reads of a pending write while observing writes from other workers.
    if(host) {
      const { readWorkspaceTextSync } = bridge;
      const hasPendingFile = path => pending_writes.has(path) && files.has(path);
      bridge.readWorkspaceTextSync = path => hasPendingFile(path)
        ? readWorkspaceTextSync(path) : host.readWorkspaceTextSync(path);
      bridge.existsWorkspaceFileSync = path => hasPendingFile(path) || host.existsWorkspaceFileSync(path);
    }
    bridge.writeWorkspaceTextSync = (path, value) => {
      if(!String(path).startsWith('/workspace/')) {
        throw Error('Expected a workspace path.');
      }
      const text = String(value);
      if(host && options.child_source !== undefined) {
        const written = host.writeWorkspaceTextSync(path, text);
        if(written) files.set(path, text);
        return written;
      }
      return publishWorkspaceWrite(path, text, { kind: 'write-text', path, text });
    };
    bridge.writeWorkspaceBytesSync = (path, bytes) => {
      if(!String(path).startsWith('/workspace/')) {
        throw Error('Expected a workspace path.');
      }
      const data = new Uint8Array(bytes);
      return publishWorkspaceWrite(path, data, { kind: 'write-bytes', path, bytes: data });
    };
    bridge.readWorkspaceFileSnapshot = path => ui.request({ kind: 'read-file-snapshot', path }, false);
    bridge.openWorkspaceFileBlob = path => ui.request({ kind: 'open-file-blob', path }, false);
    bridge.patchWorkspaceFile = (path, change) => ui.request({ kind: 'patch-file-ranges', path, change }, false);
    bridge.readWorkspaceFileRange = (path, offset, count) => ui.request({ kind: 'read-file-range', path, offset, count }, false);
    bridge.replaceWorkspaceFileSnapshot = async (path, bytes, expected) => {
      await ui.request({ kind: 'replace-file-snapshot', path, bytes, expected }, false);
      files.set(path, bytes);
    };
    for(const [path, value] of Object.entries(options.files || {})) {
      files.set(path, value);
    }
    if(options.cwd) {
      jsl.current_path = options.cwd;
    }
    if(options.child_source !== undefined) {
      jsl.inter.execution.onAsyncError = details => send({ type: 'target-user-error', details });
      globalThis.postMessage = (data, transfer = []) => {
        if(!Array.isArray(transfer)) transfer = transfer?.transfer || [];
        send({ type: 'target-user-message', data, transfer }, transfer);
      };
      globalThis.close = () => {
        try {
          send({ type: 'target-user-close' });
        } finally {
          closeWorker();
        }
      };
      debugger_runtime.begin(options);
      debugger_runtime.active = true;
      const result = await jsl.inter.eval.evalCodeFromMain(options.child_source, false, options.path || 'child-worker.jsl');
      debugger_runtime.active = false;
      if(!result.success) {
        throw Object.assign(Error(result.error), { error_details: result.error_details });
      }
    }
    send({ type: 'ready' });
  }
}

globalThis.global = globalThis;
globalThis.__JSLAB_RUNTIME__ = 'web';
globalThis.process_arguments = [];
globalThis.process = { argv: [], env: {}, platform: 'browser', cwd: () => '/workspace/' };
require("../other-shared/init-config");
const { PRDC_JSLAB_LIB } = require("../sandbox/jslab");
const { configureWasm } = require("../sandbox/jslab-wasm-loader");
const wasm_manifest = require("../../build/wasm/native/manifest.json");
const { PRDC_JSLAB_WEB_DEBUGGER_RUNTIME } = require("./worker-debugger-runtime");
const { createWorkerClass } = require("./worker-children");
const { PRDC_JSLAB_REMOTE_UI_CLIENT } = require("./remote-ui");
const { PRDC_JSLAB_WEB_WORKER_UI } = require("./worker-ui");
const { PRDC_JSLAB_WEB_WORKER_MODULES } = require("./worker-modules");
const send = globalThis.postMessage.bind(globalThis);
const closeWorker = globalThis.close?.bind(globalThis);
let jsl;
let debugger_runtime;
let boot;
let modules;
let ui;
let remote;
let ChildWorker;
const files = new Map();

addEventListener('messageerror', () => {
  try {
    send({ type: 'transport-error', error: 'Could not deserialize a debugger request in the worker.' });
  } finally {
    closeWorker?.();
  }
});

addEventListener('message', async event => {
  if(event.__jslab_user_message) {
    return;
  }
  const request = event.data;
  if(!request || typeof request !== 'object') {
    return;
  }
  event.stopImmediatePropagation();
  if(request.type === 'target-user-post') {
    const forwarded = new MessageEvent('message', { data: request.data, ports: event.ports });
    Object.defineProperty(forwarded, '__jslab_user_message', { value: true });
    dispatchEvent(forwarded);
    if(!debugger_runtime?.active) {
      send({ type: 'debug-state', state: 'idle' });
    }
    return;
  }
  if(request.type === 'target-event') {
    ChildWorker?.deliver(request, event.ports);
    return;
  }
  if(remote && ['remote-promise', 'remote-callback', 'remote-scheduled', 'remote-listener-released'].includes(request?.type)) {
    try {
      remote.message(request);
    } catch(error) {
      await jsl.inter.eval.reportAsyncError(error);
    }
    return;
  }
  if(request.type === 'ui-response') {
    ui?.response(request);
    return;
  }
  if(request.type === 'initialize') {
    boot = PRDC_JSLAB_WEB_INIT_WORKER.initialize(request.buffer, request);
    boot.catch(error => send({ type: 'boot-error', error: String(error.stack || error) }));
    return;
  }
  let workspace_revision;
  try {
    await boot;
    if(request.type === 'operation') {
      try {
        let result;
        if(request.method === 'completions') {
          result = jsl.inter.basic.getCompletions(request.args.data);
        } else if(request.method === 'console-properties') {
          result = jsl.inter.format._consoleProperties(
            request.args.object_id, request.args.offset, request.args.limit);
        } else if(request.method === 'clear-console-objects') {
          jsl.inter.format._clearConsoleObjects();
        } else if(request.method === 'console-accessor') {
          result = jsl.inter.format._consoleAccessor(
            request.args.object_id, request.args.property);
        } else if(request.method === 'console-preview') {
          result = jsl.inter.basic._getConsolePreview(
            request.args.expression);
        } else if(request.method === 'simulate-resolve') {
          result = await jsl.inter.env._resolveSimulateValue(request.args.expression, request.args.request_id);
        } else if(request.method === 'simulate-result') {
          result = Boolean(jsl.inter.env._publishSimulateResult(request.args.data));
        } else if(request.method === 'language') {
          globalThis.language.lang = request.args.lang;
          jsl.inter.windows._updateLanguage();
          result = true;
        } else if(request.method === 'debug-settings') {
          debugger_runtime.configure(request.args);
          result = true;
        } else if(request.method === 'window-closed') {
          jsl.inter.windows._closedWindow(request.args.wid);
          result = true;
        } else if(request.method === 'release-live-section') {
          jsl.inter.gui._live_controls.release(request.args.id);
          result = true;
        } else if(request.method === 'clear') {
          if(debugger_runtime.active) {
            throw Error('Stop execution before clearing its workspace.');
          }
          result = await jsl.inter.eval.evalCodeFromMain('clear;', false);
          if(!result.success) {
            throw Error(result.error);
          }
          result = jsl.getWorkspace();
        } else {
          throw Error('Unknown sandbox worker operation.');
        }
        send({ type: 'operation-result', id: request.id, result });
      } catch(error) {
        send({ type: 'operation-result', id: request.id, error: String(error.message || error) });
      }
      return;
    }
    if(request.type === 'interrupt-background') {
      if(Atomics.load(debugger_runtime.control, 0) === 4) {
        if(debugger_runtime.active) {
          jsl.inter.execution.cancel(jsl.inter.execution.current?.id || null);
        } else {
          // Cleanup can send browser UI requests, which the stop command would abort.
          debugger_runtime.resetControl();
          await jsl.inter.execution.interrupt(null);
          send({ type: 'debug-state', state: 'idle' });
        }
      }
      return;
    }
    if(request.type === 'evaluate') {
      if(debugger_runtime.active) {
        throw Error('Worker debugger is busy.');
      }
      if(request.cwd) {
        jsl.current_path = request.cwd;
      }
      if(Array.isArray(request.saved_paths)) jsl.setSavedPaths(request.saved_paths);
      if(request.files) {
        modules.updateFiles(request.files, request.workspace_snapshot === true);
        workspace_revision = request.workspace_snapshot ? request.workspace_revision : null;
      }
      debugger_runtime.begin({ breakpoints: request.breakpoints, pause_on_exceptions: request.pause_on_exceptions });
      debugger_runtime.active = true;
      ui.resetTrackedTasks();
      const result = request.live ? await jsl.inter.eval.evalLiveCode(request.code, request.path, request.live) :
        request.run_last ? await jsl.inter.eval.runLast() :
        await jsl.inter.eval.evalCodeFromMain(request.code, request.show_output, request.path || 'jslcmdwindow');
      debugger_runtime.active = false;
      if(result.interrupted) {
        Atomics.store(debugger_runtime.control, 0, 0);
        await jsl.inter.execution.interrupt(null);
      }
      send({ type: 'evaluated', id: request.id, workspace_revision, workspace_current: true, result: {
        success: result.success, interrupted: result.interrupted, error: result.error,
        error_details: result.error_details, output: result.output, interactive: result.interactive,
        unavailable: result.unavailable,
        value: result.value === null || ['undefined', 'number', 'string', 'boolean', 'bigint'].includes(typeof result.value) ? result.value : undefined,
        preview: debugger_runtime._preview(result.value)
      } });
    }
  } catch(error) {
    if(debugger_runtime) {
      debugger_runtime.active = false;
    }
    send({ type: 'evaluated', id: request.id, workspace_revision,
      result: { success: false, error: String(error.stack || error) } });
  }
});
