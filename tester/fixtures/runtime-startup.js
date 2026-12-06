/**
 * @file Observes publication during the real worker bootstrap
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/** Observes the actual timer that resolves auxiliary Electron window readiness. */
function installNativeWindowReadiness(sandbox, restore) {
  const key = 'jslab-test-native-window-readiness-' + randomUUID();
  restore(() => sandbox.evaluate(key => globalThis[key]?.(), key));
  return { run: observeNativeWindowReadiness, args: [key] };
}

/** Counts readiness intervals released while the real polling callback is running. */
async function observeNativeWindowReadiness(assert, run, key, directory) {
  const context = jsl.context;
  const open = context.open;
  const setInterval = jsl._setInterval;
  const clearInterval = jsl._clearInterval;
  const pending = new Set();
  const observed = { missed: 0, registered: 0, resolvedByPolling: 0 };
  let restoreListener;
  let polling = false;
  context.open = function(...args) {
    context.open = open;
    const child = open.apply(this, args);
    if(!child) return child;
    const descriptor = Object.getOwnPropertyDescriptor(child, 'addEventListener');
    const add = child.addEventListener;
    restoreListener = () => {
      if(descriptor) Object.defineProperty(child, 'addEventListener', descriptor);
      else delete child.addEventListener;
      restoreListener = undefined;
    };
    child.addEventListener = function(type, listener, ...options) {
      if(type === 'DOMContentLoaded' && listener.name === 'checkReady') {
        observed.missed++;
        restoreListener();
        return;
      }
      return add.call(this, type, listener, ...options);
    };
    return child;
  };
  jsl._setInterval = function(callback, timeout, ...args) {
    if(callback.name !== 'checkReady') return setInterval.call(this, callback, timeout, ...args);
    const id = setInterval.call(this, function(...values) {
      polling = true;
      try {
        return callback.apply(this, values);
      } finally {
        polling = false;
      }
    }, timeout, ...args);
    pending.add(id);
    observed.registered++;
    return id;
  };
  jsl._clearInterval = function(id) {
    if(pending.delete(id) && polling) observed.resolvedByPolling++;
    return clearInterval.call(this, id);
  };
  const restore = globalThis[key] = () => {
    restoreListener?.();
    context.open = open;
    jsl._setInterval = setInterval;
    jsl._clearInterval = clearInterval;
    delete globalThis[key];
  };
  try {
    return await run(assert, directory, observed);
  } finally {
    restore();
  }
}

exports.installNativeWindowReadiness = installNativeWindowReadiness;

/** Gives a scenario control over buffering on the actual spreadsheet COM command pipe. */
function installNativeSpreadsheetPipe(sandbox, restore) {
  const key = 'jslab-test-worksheet-pipe-' + randomUUID();
  restore(() => sandbox.evaluate(key => globalThis[key]?.(), key));
  return { args: [key], run: withNativeSpreadsheetPipe };
}

/** Restores the native stream after the command has observed backpressure and drainage. */
async function withNativeSpreadsheetPipe(assert, run, key) {
  let stream;
  let releaseExit;
  const release = () => {
    stream?.uncork();
    stream = undefined;
  };
  const restore = globalThis[key] = () => {
    release();
    releaseExit?.();
    delete globalThis[key];
  };
  try {
    return await run(assert, {
      hold(link) {
        stream = link._host.stdin;
        stream.cork();
        return stream.writableHighWaterMark;
      },
      holdExit(link) {
        const host = link._host;
        const original = link._onHostExit;
        const descriptor = Object.getOwnPropertyDescriptor(link, '_onHostExit');
        const held = jsl._Promise.withResolvers();
        let deliver;
        link._onHostExit = function(owner, error) {
          if(owner !== host) return original.call(this, owner, error);
          deliver = () => original.call(this, owner, error);
          held.resolve();
        };
        const finish = releaseExit = () => {
          if(descriptor) Object.defineProperty(link, '_onHostExit', descriptor);
          else delete link._onHostExit;
          releaseExit = undefined;
          deliver?.();
        };
        return { wait: held.promise, release: finish };
      },
      release
    });
  } finally {
    restore();
  }
}

exports.installNativeSpreadsheetPipe = installNativeSpreadsheetPipe;

/** Observes the actual Electron main process module cache and retained Simulate project. */
function installNativeStartupStateHost(ipcMain, application) {
  const config = require.resolve('../../js/other-shared/init-config');
  const test_runner = require.resolve('../../js/dev/run-app-tests');
  const renderer = require.resolve('../../js/backend-electron/renderer-startup');
  const compiler = require.resolve('../../js/simulate/compiler');
  const project = require.resolve('../../js/simulate/project');
  let first_project;
  ipcMain.handle('JSLAB_GUI_TEST_NATIVE_STARTUP_STATE', event => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    first_project ??= app.simulate;
    const modules = Object.keys(require.cache);
    return {
      configured: modules.includes(config) && Array.isArray(global.process_arguments),
      testRunnerLoaded: modules.includes(test_runner),
      rendererStartupLoaded: modules.includes(renderer),
      simulateModules: modules.filter(file => file === compiler || file === project).map(file => path.basename(file)).sort(),
      projectReady: Boolean(app.simulate),
      sameProject: Boolean(first_project && app.simulate === first_project)
    };
  });
}

exports.installNativeStartupStateHost = installNativeStartupStateHost;

/** Holds delivery of a genuine source-map consumer to the native debugger. */
function installNativeSourceMapHost(ipcMain, application) {
  const maps = require('source-map');
  const Original = maps.SourceMapConsumer;
  let probe;
  maps.SourceMapConsumer = new Proxy(Original, {
    construct(target, args, constructor) {
      const result = Reflect.construct(target, args, constructor);
      const current = probe;
      if(!current || current.selected || !args[0]?.sources?.some(source => source.endsWith(current.filename))) return result;
      current.selected = true;
      return result.then(async consumer => {
        const destroy = consumer.destroy;
        consumer.destroy = function(...rest) {
          current.destroyed++;
          return destroy.apply(this, rest);
        };
        current.holding = true;
        await current.gate.promise;
        return consumer;
      });
    }
  });
  ipcMain.handle('JSLAB_GUI_TEST_NATIVE_SOURCE_MAP', (event, action, filename) => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'arm' && !probe) {
      probe = { filename: filename.replaceAll('\\', '/'), gate: Promise.withResolvers(), holding: false, destroyed: 0,
        owner: app._liveContents(app.win_sandbox), debugger: app.debugger };
      return;
    }
    if(action === 'restore') {
      probe?.gate.resolve();
      probe = undefined;
      return;
    }
    if(!probe) throw Error('Expected a native source-map observer.');
    if(action === 'status') {
      return { holding: probe.holding, destroyed: probe.destroyed, closed: probe.debugger.closed,
        registrations: probe.debugger.source_registrations.size, sources: probe.debugger.sources.size,
        replaced: app.debugger !== probe.debugger, resetting: Boolean(app.sandbox_reload_active) };
    }
    if(action === 'reset' && probe.holding && !probe.owner.isDestroyed()) {
      return probe.owner.executeJavaScript('require("electron").ipcRenderer.sendSync("sync-message", "reset-sandbox")');
    }
    if(action === 'release') {
      probe.gate.resolve();
      return;
    }
    throw Error('Unexpected source-map observation action.');
  });
  return () => { maps.SourceMapConsumer = Original; };
}

exports.installNativeSourceMapHost = installNativeSourceMapHost;

/** Observes Chromium interruption and controls delivery of actual acknowledgements. */
function installNativeInterruptHost(ipcMain, application) {
  let probe;
  ipcMain.handle('JSLAB_GUI_TEST_NATIVE_INTERRUPT', async (event, action, mode) => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'arm' && !probe) {
      const owner = app._liveContents(app.win_sandbox);
      const controller = app.debugger;
      const transport = controller.transport;
      const send = transport.sendCommand;
      const descriptor = Object.getOwnPropertyDescriptor(transport, 'sendCommand');
      const interrupt = controller.interrupt;
      const interruptDescriptor = Object.getOwnPropertyDescriptor(controller, 'interrupt');
      const pause = Promise.withResolvers();
      const cleanup = Promise.withResolvers();
      const commands = [];
      let calls = 0, pauseHeld = false, cleanupHeld = false, failCleanup = mode === 'fail';
      controller.interrupt = function(...args) {
        calls++;
        return interrupt.apply(this, args);
      };
      transport.sendCommand = async function(method, params, ...args) {
        const expression = params?.expression || '';
        const isCleanup = method === 'Runtime.evaluate' && expression.includes('.inter.execution.interrupt(');
        if(method === 'Debugger.pause') commands.push('pause');
        if(expression === 'debugger;') commands.push('wake');
        if(method === 'Debugger.resume' && params.terminateOnResume) commands.push('terminate');
        if(isCleanup) commands.push('cleanup');
        if(isCleanup && failCleanup) {
          failCleanup = false;
          params = { ...params, expression: '(() => { throw Error("GUI interruption cleanup failed"); })()' };
        }
        const result = await send.call(this, method, params, ...args);
        if(mode === 'hold' && method === 'Debugger.pause' && !pauseHeld) {
          pauseHeld = true;
          await pause.promise;
        }
        if(mode === 'hold' && isCleanup) {
          cleanupHeld = true;
          await cleanup.promise;
        }
        return result;
      };
      probe = {
        releasePause: pause.resolve, releaseCleanup: cleanup.resolve,
        status: () => ({ calls, commands, pauseHeld, cleanupHeld, state: controller.state, execution: controller.execution_id,
          resetting: Boolean(app.sandbox_reload_active), replaced: app.debugger !== controller }),
        reset: () => owner.executeJavaScript('require("electron").ipcRenderer.sendSync("sync-message", "reset-sandbox")'),
        restore() {
          if(descriptor) Object.defineProperty(transport, 'sendCommand', descriptor);
          else delete transport.sendCommand;
          if(interruptDescriptor) Object.defineProperty(controller, 'interrupt', interruptDescriptor);
          else delete controller.interrupt;
          pause.resolve();
          cleanup.resolve();
        }
      };
      return;
    }
    if(action === 'restore') {
      await probe?.restore();
      probe = undefined;
      return;
    }
    if(probe && ['status', 'releasePause', 'releaseCleanup', 'reset'].includes(action)) return probe[action]();
    throw Error('Unexpected native interruption action.');
  });
}

exports.installNativeInterruptHost = installNativeInterruptHost;

/** Observes real Chromium pauses and debugger commands on the isolated sandbox. */
function installNativeStepHost(ipcMain, application) {
  let probe;
  ipcMain.handle('JSLAB_GUI_TEST_NATIVE_STEP', (event, action) => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'arm' && !probe) {
      const controller = app.debugger;
      const transport = controller.transport;
      const send = transport.sendCommand;
      const descriptor = Object.getOwnPropertyDescriptor(transport, 'sendCommand');
      const mapFrames = controller._mapFrames;
      const mapDescriptor = Object.getOwnPropertyDescriptor(controller, '_mapFrames');
      const events = [];
      const pauses = new WeakMap();
      const observe = (_event, method, params, session) => {
        if(session) return;
        if(method === 'Debugger.paused') {
          const entry = { method };
          events.push(entry);
          pauses.set(params.callFrames, entry);
        } else if(method === 'Debugger.resumed') {
          events.push({ method });
        }
      };
      transport.prependListener('message', observe);
      controller._mapFrames = function(frames, ...args) {
        const mapped = mapFrames.call(this, frames, ...args);
        const entry = pauses.get(frames);
        if(entry) entry.frames = mapped.map(({ name, path, internal }) => ({ name, path, internal }));
        return mapped;
      };
      transport.sendCommand = function(method, ...args) {
        if(['Debugger.stepInto', 'Debugger.stepOut', 'Debugger.resume'].includes(method)) events.push({ method });
        return send.call(this, method, ...args);
      };
      probe = {
        status: () => ({ events, state: controller.state, execution: controller.execution_id,
          frames: controller.frames.length, step: controller.step_action }),
        pauseIdle() {
          if(controller.state !== 'idle' || controller.execution_id) throw Error('Expected an idle native debugger.');
          void send.call(transport, 'Runtime.evaluate', { expression: 'debugger;' }).catch(error => {
            events.push({ method: 'Runtime.evaluate', error: error.message });
          });
        },
        restore() {
          transport.removeListener('message', observe);
          if(mapDescriptor) Object.defineProperty(controller, '_mapFrames', mapDescriptor);
          else delete controller._mapFrames;
          if(descriptor) Object.defineProperty(transport, 'sendCommand', descriptor);
          else delete transport.sendCommand;
        }
      };
      return;
    }
    if(action === 'restore') {
      probe?.restore();
      probe = undefined;
      return;
    }
    if(probe && ['status', 'pauseIdle'].includes(action)) return probe[action]();
    throw Error('Unexpected native stepping action.');
  });
}

exports.installNativeStepHost = installNativeStepHost;

/** Observes file delivery around actual native Editor reload and replacement. */
function installNativeEditorFileDeliveryHost(ipcMain, application) {
  let probe;
  ipcMain.handle('JSLAB_GUI_TEST_EDITOR_FILE_DELIVERY', (event, action) => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'arm' && !probe) {
      const windows = app.windows;
      const show = windows.showEditor;
      const descriptor = Object.getOwnPropertyDescriptor(windows, 'showEditor');
      const deliveries = [];
      let focuses = 0, replace = false, previous, replacement, restoreSend;
      windows.showEditor = function(...args) {
        focuses++;
        const result = show.apply(this, args);
        if(!replace) return result;
        replace = false;
        const old = app.win_editor;
        previous = old.webContents.id;
        old.destroy();
        windows.createEditorWindow();
        const contents = app.win_editor.webContents;
        replacement = contents.id;
        const send = contents.send;
        const sendDescriptor = Object.getOwnPropertyDescriptor(contents, 'send');
        contents.send = function(channel, name, payload, ...rest) {
          if(channel === 'EditorWindow' && name === 'open-script') {
            deliveries.push({ file: payload[0], loading: contents.isLoading() });
          }
          return send.call(this, channel, name, payload, ...rest);
        };
        restoreSend = () => {
          if(contents.isDestroyed()) return;
          if(sendDescriptor) Object.defineProperty(contents, 'send', sendDescriptor);
          else delete contents.send;
        };
        return result;
      };
      probe = {
        reload: () => { app.win_editor.webContents.reload(); },
        replaceOnFocus: () => { replace = true; },
        status: () => ({ focuses, previous, replacement, deliveries, pending: app.pending_open_scripts.slice() }),
        restore() {
          restoreSend?.();
          if(descriptor) Object.defineProperty(windows, 'showEditor', descriptor);
          else delete windows.showEditor;
        }
      };
      return;
    }
    if(action === 'restore') {
      probe?.restore();
      probe = undefined;
      return;
    }
    if(probe && ['status', 'reload', 'replaceOnFocus'].includes(action)) return probe[action]();
    throw Error('Unexpected native Editor file delivery action.');
  });
}

exports.installNativeEditorFileDeliveryHost = installNativeEditorFileDeliveryHost;

/**
 * Adds a publication observer before the runtime in a fresh test worker.
 * @param {boolean} empty Whether this worker starts with an empty submodule catalog.
 * @returns {void}
 */
function observeRuntimeStartup(empty) {
  if(empty) {
    Object.defineProperty(globalThis, 'config', {
      configurable: true,
      set(settings) {
        settings.SUBMODULES.builtin = [];
        settings.SUBMODULES.lib = [];
        Object.defineProperty(globalThis, 'config', { value: settings, configurable: true, writable: true, enumerable: true });
      }
    });
  }
  const send = globalThis.postMessage.bind(globalThis);
  let runtime;
  const publications = [];
  Object.defineProperty(globalThis, 'jsl', {
    configurable: true,
    enumerable: true,
    get() { return runtime; },
    set(value) {
      runtime = value;
      publications.push({
        ready: value.ready,
        has_basic: Boolean(value.basic),
        rows: value.getWorkspace()
      });
      if(publications.length > 1) return;
      queueMicrotask(() => {
        Object.defineProperty(globalThis, 'jsl', { value: runtime, configurable: true, writable: true, enumerable: true });
        send({ type: 'startup-publication', publications, ready: runtime.ready,
          stable: runtime.context.jsl === runtime && runtime.context.__jsl_internal__ === runtime,
          declared: runtime.initial_workspace?.includes('jsl'),
          builtin_count: runtime.config.SUBMODULES.builtin.length,
          public_exports: [typeof globalThis.disp, typeof globalThis.pathJoin],
          private_names: ['_constructSubmodule', '_shapeND', '_resolveWorkspaceDirectory'].filter(name => Object.hasOwn(globalThis, name))
        });
      });
    }
  });
}

/**
 * Prepares the applicable production bootstrap with observation in an isolated worker.
 * @param {Object} app Visible application test clients.
 * @param {Function} restore Registers cleanup.
 * @returns {Promise<Object>} Bootstrap probe for the current backend.
 */
async function installRuntimeStartup({ main }, restore) {
  const key = randomUUID();
  if(globalThis.gui_desktop) {
    restore(() => PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'globalThis[Symbol.for(' + JSON.stringify(key) + ')]?.();', key + '-released'));
    return { workspace: { run: withNativeStartup, args: [key, observeRuntimeStartup.toString()] } };
  }
  const worker_root = path.resolve(__dirname, '../../temp/gui-web-build/js');
  const bootstrap = await fs.readFile(path.join(worker_root, 'debug-worker.js'), 'utf8');
  const filename = 'startup-probe-' + key + '.js';
  const target = path.join(worker_root, filename);
  restore(async () => {
    try {
      await main.evaluate(key => {
        const slot = Symbol.for(key);
        globalThis[slot]?.terminate();
        delete globalThis[slot];
      }, key);
    } finally {
      await fs.rm(target, { force: true });
    }
  });
  return {
    async report(empty) {
      await fs.writeFile(target, '(' + observeRuntimeStartup.toString() + ')(' + empty + ');\n' + bootstrap);
      return main.evaluate((filename, key) => new Promise((resolve, reject) => {
        const slot = Symbol.for(key);
        const worker = globalThis[slot] = new Worker(new URL('js/' + filename, location.href));
        worker.addEventListener('error', event => reject(Error(event.message)), { once: true });
        worker.addEventListener('message', ({ data }) => {
          if(data.type === 'startup-publication') resolve(data);
          if(data.type === 'boot-error') reject(Error(data.error));
        });
        worker.postMessage({ type: 'initialize', buffer: new SharedArrayBuffer(1024 * 1024 + 32) });
      }), filename, key);
    }
  };
}

/**
 * Runs the desktop's real startup in its usual workspace worker.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario assertions.
 * @param {string} key Worker cleanup identifier.
 * @param {string} observer Startup observer source.
 * @param {boolean} empty Whether the submodule catalog is empty.
 * @returns {Promise<void>} Scenario completion.
 */
const withNativeStartup = async function(assert, run, key, observer, empty) {
  const source = '(async () => {\n(' + observer + ')(' + empty + ');\n' + jsl.getWorkerInit() +
    '\n})().catch(error => self.postMessage({ type: "boot-error", error: String(error?.stack || error) }));';
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const slot = Symbol.for(key);
  let worker;
  globalThis[slot] = () => {
    worker?.terminate();
    URL.revokeObjectURL(url);
    delete globalThis[slot];
  };
  try {
    worker = new Worker(url);
    const report = await new jsl._Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if(data.type === 'startup-publication') resolve(data);
        if(data.type === 'boot-error') reject(Error(data.error));
      };
      worker.onerror = event => reject(Error(event.message));
    });
    await run(assert, report, empty);
  } finally {
    globalThis[slot]?.();
  }
};

exports.installRuntimeStartup = installRuntimeStartup;

/** Holds publication or fails compilation during the real Electron sandbox startup. */
function installNativeSandboxWasmGate({ sandbox }, restore) {
  const key = 'jslab-native-wasm-gate-' + randomUUID();
  const release = () => sandbox.evaluate(key => globalThis[key]?.release(), key);
  restore(release);
  const install = (key, marker, malformed) => {
    const loader = require('../js/sandbox/jslab-wasm-loader');
    const initialize = loader.initializeWasm;
    const { ipcRenderer } = require('electron');
    const gate = Promise.withResolvers();
    const state = globalThis[key] = {
      waiting: false,
      received: false,
      release() {
        ipcRenderer.removeListener('SandboxWindow', observe);
        gate.resolve();
        delete globalThis[key];
      }
    };
    function observe(_event, action, data) {
      if(action === 'eval-code' && data?.[0]?.includes(marker)) state.received = true;
    }
    ipcRenderer.prependListener('SandboxWindow', observe);
    loader.initializeWasm = async function(native, alpha) {
      loader.initializeWasm = initialize;
      const modules = malformed ? null : await initialize(native, alpha);
      state.waiting = true;
      await gate.promise;
      return malformed ? initialize(() => WebAssembly.compile(new Uint8Array(8)), alpha) : modules;
    };
  };
  return {
    reload: async (marker, { malformed = false } = {}) => {
      const { identifier } = await sandbox.send('Page.addScriptToEvaluateOnNewDocument', {
        source: '(' + install.toString() + ')(...' + JSON.stringify([key, marker, malformed]) + ')'
      });
      try {
        await sandbox.send('Page.reload');
        await sandbox.waitFor(key => globalThis[key]?.waiting,
          'Electron sandbox startup reaches the WASM gate', 15000, key);
      } finally {
        await sandbox.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
      }
    },
    recover: async () => {
      await release();
      await sandbox.send('Page.reload');
      await sandbox.waitFor(() => globalThis.jsl?.ready, 'the Electron sandbox starts with the installed WASM bundles', 20000);
    },
    waitForCommand: () => sandbox.waitFor(key => globalThis[key]?.received,
      'the real command arrives in the sandbox during startup', 10000, key),
    release
  };
}

exports.installNativeSandboxWasmGate = installNativeSandboxWasmGate;

/** Makes one sandbox startup import encounter a missing file in the test profile. */
function installNativeSandboxTestLoadFault(app, session, profile, root) {
  const { writeFileSync, appendFileSync } = require('node:fs');
  const preload = path.join(profile, 'sandbox-test-load-fault.cjs');
  const missing = path.join(profile, 'missing-sandbox-tester.cjs');
  const tester = path.join(root, 'js', 'other-shared', 'tester.js');
  const diagnostic = path.join(profile, 'sandbox-test-console.jsonl');
  const install = (tester, missing) => {
    if(!process.isMainFrame || !location.pathname.endsWith('/html/sandbox.html')) return;
    const Module = require('node:module');
    const path = require('node:path');
    const load = Module._load;
    Module._load = function(request, ...args) {
      if(!path.isAbsolute(request) || path.normalize(request) !== tester) return load.call(this, request, ...args);
      Module._load = load;
      return load.call(this, missing, ...args);
    };
  };
  writeFileSync(preload, `(${install.toString()})(${JSON.stringify(tester)}, ${JSON.stringify(missing)});\n`);
  app.on('web-contents-created', (_event, contents) => {
    contents.on('console-message', ({ level, message }) => {
      if(contents.getURL().endsWith('/html/sandbox.html') && level === 'error') {
        appendFileSync(diagnostic, JSON.stringify(message) + '\n');
      }
    });
  });
  app.once('ready', () => session.defaultSession.registerPreloadScript({ type: 'frame', filePath: preload }));
}

exports.installNativeSandboxTestLoadFault = installNativeSandboxTestLoadFault;

/** Exercises missing and repeated reports at the real Editor IPC boundary. */
function installNativeAppReportTransport(app, session, profile, flow) {
  const { writeFileSync } = require('node:fs');
  const preload = path.join(profile, 'editor-test-report-transport.cjs');
  const install = flow => {
    if(!process.isMainFrame || !location.pathname.endsWith('/html/editor.html')) return;
    const { ipcRenderer } = require('electron');
    const send = ipcRenderer.send.bind(ipcRenderer);
    let heldCode, sentEditor = false;
    ipcRenderer.send = function(channel, report, ...args) {
      if(channel !== 'JSLAB_TEST_RESULT') return send(channel, report, ...args);
      if(flow === 'missing') {
        if(report.folder === 'code') return;
        const summary = { ...report.summary, failed: 2, module_load_failures: 1 };
        return send(channel, { ...report, summary });
      }
      if(report.folder === 'code' && !sentEditor) {
        heldCode = report;
        return;
      }
      if(report.folder !== 'editor' || sentEditor) return send(channel, report, ...args);
      const summary = { ...report.summary, total: '3.9', passed: '2.9', failed: -1, skipped: Infinity };
      send(channel, { folder: 'unregistered', summary: { failed: 1 }, error: 'Unregistered report' });
      send(channel, { ...report, summary });
      send(channel, { ...report, error: 'Duplicate Editor report' });
      sentEditor = true;
      if(heldCode) send(channel, heldCode);
    };
  };
  writeFileSync(preload, `(${install.toString()})(${JSON.stringify(flow)});\n`);
  app.once('ready', () => session.defaultSession.registerPreloadScript({ type: 'frame', filePath: preload }));
}

exports.installNativeAppReportTransport = installNativeAppReportTransport;

/** Injects one native event-registration failure without replacing the task controller. */
function installNativeTaskWatchFaultHost(ipcMain, application) {
  let restore = () => {};
  const listenerEvents = ['destroyed', 'render-process-gone', 'did-start-navigation'];
  ipcMain.handle('JSLAB_GUI_TEST_NATIVE_TASK_WATCH', (event, action, name) => {
    const app = application();
    const owner = app._liveContents(app.win_sandbox);
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'state') {
      return { sandbox: owner?.id, resetting: Boolean(app.sandbox_reload_active), jobs: app.runtime.jobs.size,
        watching: !!owner && app.runtime.owners.has(owner), counts: owner && listenerEvents.map(type => owner.listenerCount(type)) };
    }
    restore();
    if(action === 'stop') return;
    if(action !== 'arm' || !owner || !listenerEvents.includes(name)) throw Error('Unknown native task watch fault.');
    const taskListener = name === 'did-start-navigation' ? 'navigate' : 'retire';
    const fail = (type, listener) => {
      if(type !== name || listener.name !== taskListener) return;
      restore();
      throw Error('GUI task owner could not register ' + name);
    };
    restore = () => owner.removeListener('newListener', fail);
    owner.prependListener('newListener', fail);
  });
}

exports.installNativeTaskWatchFaultHost = installNativeTaskWatchFaultHost;

/** Arms native task startup faults from the visible application's test driver. */
function installNativeTaskWatchFault({ main }, restore) {
  const control = (action, name) => main.evaluate((action, name) =>
    require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_TASK_WATCH', action, name), action, name);
  restore(() => control('stop'));
  return { state: () => control('state'), arm: name => control('arm', name) };
}

exports.installNativeTaskWatchFault = installNativeTaskWatchFault;

/** Holds the startup result of one real native task and observes its owner's navigation. */
function installNativeTaskNavigationHost(ipcMain, application) {
  let probe;
  ipcMain.handle('JSLAB_GUI_TEST_NATIVE_TASK_NAVIGATION', (event, action, id) => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'arm' && !probe) {
      const owner = app._liveContents(app.win_sandbox);
      if(!owner || typeof id !== 'string') throw Error('Expected a live task owner.');
      const { PRDC_JSLAB_CLI_SESSION } = require('../../js/cli/session');
      const prototype = PRDC_JSLAB_CLI_SESSION.prototype;
      const start = prototype.start;
      const barrier = Promise.withResolvers();
      const events = [];
      const navigate = details => events.push([details.isMainFrame, details.isSameDocument]);
      owner.on('did-start-navigation', navigate);
      let session, held = false;
      prototype.start = async function(...args) {
        const selected = app.runtime.jobs.get(id)?.session === this;
        const result = await start.apply(this, args);
        if(selected) {
          session = this;
          held = true;
          await barrier.promise;
        }
        return result;
      };
      probe = {
        release: barrier.resolve,
        status: () => ({ held, events, pid: session?.child?.pid, profile: session?.profile,
          cancelled: app.runtime.jobs.get(id)?.cancelled, jobs: app.runtime.jobs.size,
          watching: app.runtime.owners.has(owner), ready: Boolean(app.automation.ready) }),
        withinDocument: () => owner.executeJavaScript(`
          (async () => {
            const frame = document.createElement('iframe');
            const loaded = new Promise(resolve => { frame.onload = resolve; });
            frame.src = 'blank.html';
            document.body.append(frame);
            await loaded;
            frame.remove();
            const changed = new Promise(resolve => addEventListener('hashchange', resolve, { once: true }));
            location.hash = 'gui-task-owner-navigation';
            await changed;
            return true;
          })()
        `),
        reload() {
          owner.reload();
        },
        restore() {
          prototype.start = start;
          if(!owner.isDestroyed()) owner.removeListener('did-start-navigation', navigate);
          barrier.resolve();
        }
      };
      return;
    }
    if(action === 'restore') {
      probe?.restore();
      probe = undefined;
      return;
    }
    if(probe && ['status', 'withinDocument', 'reload', 'release'].includes(action)) return probe[action]();
    throw Error('Unexpected native task navigation action.');
  });
}

exports.installNativeTaskNavigationHost = installNativeTaskNavigationHost;

/** Controls removal of two profiles owned by real native tasks in the test application. */
function installNativeTaskProfileFaultHost(ipcMain, application) {
  const files = require('node:fs').promises;
  let gate;
  ipcMain.handle('JSLAB_GUI_TEST_NATIVE_TASK_PROFILES', async (event, action, ids) => {
    const app = application();
    const owner = app._liveContents(app.win_sandbox);
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'state') {
      return { jobs: app.runtime.jobs.size, failed: gate.failed, held: gate.held, finished: gate.finished };
    }
    if(action === 'stop') {
      gate?.restore();
      gate = undefined;
      return;
    }
    if(action === 'release') {
      gate.release();
      return;
    }
    if(action === 'cancel') {
      const active = gate;
      try {
        await app.runtime.cancelOwnerTasks(active.owner);
        return null;
      } catch(error) {
        return error.message;
      } finally {
        active.finished = true;
      }
    }
    if(gate || !owner) throw Error('Cannot arm the native task profile fixture.');
    let failProfile, holdProfile;
    if(action === 'holdProfile') {
      const job = [...app.runtime.jobs.values()].find(job => job.owner === owner.id && job.session.profile === ids);
      if(!job) throw Error('Expected a profile owned by the active test sandbox.');
      holdProfile = job.session.profile;
    } else if(action === 'arm') {
      const jobs = ids.map(id => app.runtime.jobs.get(id));
      if(jobs.length !== 2 || jobs.some(job => job?.owner !== owner.id || !job.session.profile)) {
        throw Error('Expected two running tasks owned by the active test sandbox.');
      }
      [failProfile, holdProfile] = jobs.map(({ session }) => session.profile);
    } else {
      throw Error('Unexpected native task profile action.');
    }
    const rm = files.rm;
    const barrier = Promise.withResolvers();
    const active = gate = { owner: owner.id, failed: false, held: false, finished: false, release: barrier.resolve,
      restore() {
        barrier.resolve();
        files.rm = rm;
      } };
    files.rm = async function(target, ...args) {
      if(target === holdProfile) {
        active.held = true;
        await barrier.promise;
      }
      await rm.call(this, target, ...args);
      if(target === failProfile) {
        active.failed = true;
        throw Error('GUI native task profile removal failed');
      }
    };
  });
}

exports.installNativeTaskProfileFaultHost = installNativeTaskProfileFaultHost;

/** Arms cleanup faults keyed to real tasks and observes aggregate cancellation. */
function installNativeTaskProfileFault({ main }, restore) {
  const control = (action, ids) => main.evaluate((action, ids) =>
    require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_TASK_PROFILES', action, ids), action, ids);
  restore(() => control('stop'));
  return { arm: ids => control('arm', ids), cancel: () => control('cancel'), state: () => control('state'),
    release: () => control('release') };
}

exports.installNativeTaskProfileFault = installNativeTaskProfileFault;

/** Observes one real PTY spawn and can fail its exit subscription. */
function installNativePtyBoundaryHost(ipcMain, application) {
  const pty = require('@lydell/node-pty');
  const spawn = pty.spawn;
  let gate;
  ipcMain.handle('JSLAB_GUI_TEST_NATIVE_PTY', (event, action, mode) => {
    const app = application();
    const owner = event.sender;
    if(event.senderFrame !== owner.mainFrame) throw Error('Expected a native test renderer.');
    if(action === 'stop' && owner === app.win_main.webContents) {
      gate?.restore?.();
      pty.spawn = spawn;
      gate = undefined;
      return;
    }
    if(!owner.getURL().endsWith('/html/terminal.html')) throw Error('Expected the test Terminal renderer.');
    if(action === 'arm') {
      gate?.restore?.();
      if(mode === 'retire-on-output') {
        const send = owner.send;
        const descriptor = Object.getOwnPropertyDescriptor(owner, 'send');
        let armed = true;
        const restore = () => {
          if(!armed) return;
          armed = false;
          if(descriptor) Object.defineProperty(owner, 'send', descriptor);
          else delete owner.send;
        };
        gate = { owner, restore };
        Object.defineProperty(owner, 'send', { configurable: true, value(channel, payload, ...args) {
          if(channel === 'pty' && payload?.type === 'data') {
            restore();
            require('electron').BrowserWindow.fromWebContents(owner).destroy();
          }
          return send.call(this, channel, payload, ...args);
        } });
        return;
      }
      if(!['observe', 'fail-exit', 'navigate-at-spawn', 'retire-at-subscribe'].includes(mode)) throw Error('Unknown PTY fixture mode.');
      const active = gate = { owner, released: [], killed: 0 };
      pty.spawn = function(...args) {
        const term = spawn.apply(this, args);
        if([...app.pty.sessions.values()].at(-1)?.owner !== owner) return term;
        pty.spawn = spawn;
        active.term = term;
        active.conpty = args[2]?.useConptyDll;
        for(const [method, name] of [['onData', 'data'], ['onExit', 'exit']]) {
          const subscribe = term[method];
          Object.defineProperty(term, method, { configurable: true, value(callback) {
            if(name === 'exit' && mode === 'fail-exit') throw Error('GUI PTY exit subscription failed');
            active[name] = callback;
            const listener = subscribe.call(this, callback);
            if(name === 'data' && mode === 'retire-at-subscribe') {
              owner.emit('render-process-gone', {}, { reason: 'crashed' });
            }
            return { dispose() { active.released.push(name); listener.dispose(); } };
          } });
        }
        const kill = term.kill;
        term.kill = function(...args) {
          active.killed++;
          return kill.apply(this, args);
        };
        if(mode === 'navigate-at-spawn') owner.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
        return term;
      };
      return;
    }
    if(gate?.owner !== owner) throw Error('Expected the Terminal owning the PTY fixture.');
    if(action === 'state') return { pid: gate.term?.pid, killed: gate.killed, released: gate.released, conpty: gate.conpty,
      subscribed: ['data', 'exit'].filter(name => gate[name]) };
    if(action === 'deliver-retired') {
      gate.data('GUI_STALE_PTY_OUTPUT\r\n');
      gate.exit({ exitCode: 42 });
      return;
    }
    throw Error('Unknown PTY fixture action.');
  });
}

exports.installNativePtyBoundaryHost = installNativePtyBoundaryHost;

/** Lets a visible Terminal test drive the native PTY boundary. */
function installNativePtyBoundary({ main }, restore) {
  restore(() => main.evaluate(() => require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_PTY', 'stop')));
  return surface => {
    const control = (action, mode) => surface.evaluate((action, mode) =>
      require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_PTY', action, mode), action, mode);
    return { arm: mode => control('arm', mode), state: () => control('state'), deliverRetired: () => control('deliver-retired') };
  };
}

exports.installNativePtyBoundary = installNativePtyBoundary;

/** Injects startup transport failures while preserving the real browser Worker and its bootstrap. */
async function installBrowserWorkerStartupFault({ main }, restore) {
  const key = 'jslab-browser-startup-fault-' + randomUUID();
  const root = path.resolve(__dirname, '../../temp/gui-web-build/js');
  const filename = key + '.js';
  const target = path.join(root, filename);
  restore(async () => {
    try {
      await main.evaluate(key => globalThis[key]?.restore(), key);
    } finally {
      await fs.rm(target, { force: true });
    }
  });
  const source = await fs.readFile(path.join(root, 'debug-worker.js'), 'utf8');
  const fault = () => {
    self.addEventListener('message', event => {
      if(event.data?.type !== 'initialize') return;
      event.stopImmediatePropagation();
      self.dispatchEvent(new MessageEvent('messageerror'));
    });
  };
  await fs.writeFile(target, '(' + fault.toString() + ')();\n' + source);
  return {
    arm: mode => main.evaluate((key, filename, mode) => {
      globalThis[key]?.restore();
      const NativeWorker = window.Worker;
      const descriptor = Object.getOwnPropertyDescriptor(window, 'Worker');
      const state = globalThis[key] = {
        terminations: 0,
        restore() {
          Object.defineProperty(window, 'Worker', descriptor);
          delete globalThis[key];
        }
      };
      window.Worker = new Proxy(NativeWorker, {
        construct(Constructor, args, target) {
          const requested = new URL(args[0], document.baseURI);
          if(!requested.pathname.endsWith('/js/debug-worker.js') || state.worker) return Reflect.construct(Constructor, args, target);
          if(mode === 'decode') args[0] = new URL(filename, requested);
          state.client = jslab_web.worker_debugger;
          const worker = state.worker = Reflect.construct(Constructor, args, target);
          worker.addEventListener('message', ({ data }) => {
            if(data.type === 'transport-error') state.error = data.error;
          });
          const terminate = worker.terminate;
          worker.terminate = function() {
            state.terminations++;
            return terminate.call(this);
          };
          if(mode === 'clone') {
            const post = worker.postMessage;
            worker.postMessage = function(message, ...args) {
              if(message.type === 'initialize') {
                try {
                  return post.call(this, { ...message, uncloneable: Symbol('GUI worker startup failure') });
                } catch(error) {
                  state.error = error.message;
                  throw error;
                }
              }
              return post.call(this, message, ...args);
            };
          }
          return worker;
        }
      });
    }, key, filename, mode),
    outcome: () => main.waitFor(key => {
      const state = globalThis[key];
      const client = state?.client;
      if(!state?.error || !client || jslab_web.worker_debugger === client || win_main.evaluating || client.ready_reject) return;
      return { error: state.error, terminations: state.terminations, pending: client.pending.size,
        workerRetired: !client.worker, readinessReleased: !client.ready_resolve };
    }, 'the real failed startup releases the worker and readiness promise', 10000, key)
  };
}

exports.installBrowserWorkerStartupFault = installBrowserWorkerStartupFault;
