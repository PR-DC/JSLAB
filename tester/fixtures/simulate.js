/**
 * @file Simulate GUI controls and observation of real compiler and animation work
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/** Drives the real Simulate editor and resolves unsaved test changes on close. */
async function withSimulateEditor(assert, action, open = main => main.click('#simulate-menu')) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  const { main } = gui_test_app;
  const managed = '[data-window-id="simulate-window"]';
  if(globalThis.gui_desktop) {
    await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
    await main.waitFor(() => document.hasFocus(), 'the Command Window receives project navigation input');
  } else {
    await main.ensureViewport(1440, 1000);
  }
  await open(main);
  const useEditor = async (editor, connection) => {
    const closed = () => editor === connection ? connection.socket.readyState === WebSocket.CLOSED :
      main.evaluate(selector => !document.querySelector(selector), managed);
    const waitClosed = () => assert.waitFor(closed, 'the Simulate editor closes');
    const duringClose = action => tester.duringManagedClose(editor, connection, action);
    const requestClose = () => editor === connection ? duringClose(() => editor.click('#win-close')) :
      main.click(managed + ' .web-window-system-action.close');
    const closeDialog = () => duringClose(() => editor.evaluate(() => !document.querySelector('#close-dialog-cont').hidden));
    const confirmClose = async choice => {
      await duringClose(() => editor.click('#close-dialog-' + choice));
      await waitClosed();
    };
    try {
      await editor.waitFor(() => typeof win_simulate !== 'undefined' && win_simulate.compiler && !win_simulate.busy,
        'the Simulate editor is ready', 30000);
      await action(editor, { requestClose, confirmClose, waitClosed });
    } finally {
      if(!await closed()) {
        if(!await closeDialog()) await requestClose();
        await assert.waitFor(async () => await closed() || await closeDialog(), 'Simulate closes or asks to discard changes');
        if(!await closed()) await confirmClose('discard');
      }
    }
  };
  if(globalThis.gui_desktop) {
    await tester.withElectronWindow('Simulate editor', entry => entry.url.endsWith('/simulate.html'), useEditor);
  } else {
    await tester.withManagedWindow('simulate-window', undefined, useEditor);
  }
}

/** Opens a seeded project from the visible file browser and restores its navigation state. */
async function withSimulateProject(assert, name, source, action, simulation = {},
    { parameter_bindings = [], component_bindings = [], visualization, extension = '.jslmo' } = {}) {
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'create a Simulate project in the workspace',
    return_value: true,
    fun: function(assert, directory, name, source, simulation, parameter_bindings, component_bindings, visualization, extension) {
      const file = pathJoin(directory, name + extension);
      writeFile(file, JSON.stringify({
        format: 'JSLAB Simulate', version: 1, source, simulation, parameter_bindings, component_bindings, visualization
      }));
      return { directory, file };
    },
    workspace_directory: {
      args: [name, source, simulation, parameter_bindings, component_bindings, visualization, extension],
      verify: async (assert, { directory, file }) => {
        const { main } = gui_test_app;
        const previous = await main.evaluate(() => {
          const nav = win_main.folder_navigation;
          return { path: nav.current_path, history: nav.path_history, index: nav.i_path_history };
        });
        const open = async main => {
          const address = '#folder-navigation-container .address-line';
          const entry = await main.evaluate(file => '#file-browser-cont li[path=' + CSS.escape(file.replaceAll('\\', '/')) + '] > span', file);
          await main.waitFor(directory => win_main.platform.fs.lstatSync(directory, { throwIfNoEntry: false })?.isDirectory(),
            'the workspace folder reaches the file browser', 10000, directory);
          await main.fill(address, directory);
          await main.waitFor((address, directory) => document.querySelector(address).value === directory &&
            document.activeElement === document.querySelector(address), 'the address field contains the workspace folder', 5000, address, directory);
          await main.press('Enter');
          await main.waitFor(directory => win_main.platform.pathEqual(win_main.folder_navigation.current_path, directory),
            'the file browser opens the workspace folder', 10000, directory);
          await main.waitFor(entry => {
            const file = document.querySelector(entry);
            return file?.getClientRects().length && !$(file.closest('ul')).is(':animated');
          }, 'the file browser finishes revealing the project', 10000, entry);
          await main.doubleClick(entry);
        };
        const useProject = async verify => withSimulateEditor(assert, async (editor, controls) => {
          await editor.waitFor(name => win_simulate.model?.name === name && !win_simulate.busy,
            'Simulate loads the selected model', 30000, name);
          await verify(editor, controls);
        }, open);
        try {
          await action(useProject, file);
        } finally {
          await main.evaluate(previous => {
            const nav = win_main.folder_navigation;
            nav.path_history = previous.history;
            nav.setPath(previous.path, previous.index);
          }, previous);
        }
      }
    }
  }, assert);
}

exports.withSimulateEditor = withSimulateEditor;
exports.withSimulateProject = withSimulateProject;

/** Records real Simulate request and cancellation results without changing their delivery. */
async function installSimulateRequestObservation(client, restore, web = false) {
  const key = 'jslab-test-simulate-request-' + randomUUID();
  restore(() => client.evaluate(key => globalThis[Symbol.for(key)]?.restore(), key));
  await client.evaluate((key, web) => {
    const slot = Symbol.for(key);
    const state = globalThis[slot] = { open: [], cancel: [] };
    const originalPromise = web ? Promise : jsl._Promise;
    const observe = (target, method, identify) => {
      const descriptor = Object.getOwnPropertyDescriptor(target, method);
      const original = target[method];
      target[method] = function(...args) {
        const result = Reflect.apply(original, this, args);
        const request = identify(args);
        if(request?.id) {
          const record = { id: request.id };
          state[request.kind].push(record);
          void originalPromise.resolve(result).then(value => {
            record.result = request.kind === 'open' ? value?.success : value;
          }, error => { record.error = String(error?.message || error); });
        }
        return result;
      };
      return () => {
        if(descriptor) Object.defineProperty(target, method, descriptor);
        else delete target[method];
      };
    };
    const releases = [];
    state.restore = () => {
      releases.reverse().forEach(release => release());
      delete globalThis[slot];
    };
    if(web) {
      releases.push(observe(jslab_web.windows, '_openSimulateProject', args => ({ kind: 'open', id: args[2] })));
      releases.push(observe(jslab_web.windows, '_cancelSimulateProject', args => ({ kind: 'cancel', id: args[0] })));
    } else {
      releases.push(observe(require('electron').ipcRenderer, 'invoke', ([channel, request]) => {
        if(channel === 'JSLAB_SIMULATE_AUTOMATION') return { kind: 'open', id: request.request_id };
        if(channel === 'JSLAB_SIMULATE_AUTOMATION_CANCEL') return { kind: 'cancel', id: request };
      }));
    }
  }, key, web);
  return {
    status: () => client.evaluate(key => {
      const { open, cancel } = globalThis[Symbol.for(key)];
      return { open, cancel };
    }, key),
    cancel: (id, { fromMain = false } = {}) => (fromMain ? gui_test_app.main : client).evaluate((id, web) =>
      web ? jslab_web.bridge.cancelSimulate(id) : require('electron').ipcRenderer.invoke('JSLAB_SIMULATE_AUTOMATION_CANCEL', id),
    id, web),
    sendForeignReply: id => client.evaluate(id => {
      const { ipcRenderer } = require('electron');
      ipcRenderer.send('JSLAB_SIMULATE_AUTOMATION_RESULT', { id, success: true, samples: -1 });
      ipcRenderer.sendSync('sync-message', 'get-process-arguments');
    }, id)
  };
}

exports.installSimulateRequestObservation = installSimulateRequestObservation;

/** Records native cancellation and request cleanup when a workspace renderer exits. */
function installNativeSimulateRetirementHost(ipcMain, getApplication, recordPath) {
  ipcMain.handle('JSLAB_GUI_TEST_SIMULATE_RETIREMENT', event => {
    const application = getApplication();
    if(event.sender !== application.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    const sandbox = application._liveContents(application.win_sandbox);
    const simulate = application._liveContents(application.win_simulate);
    if(!sandbox || !simulate || application.simulate_automation_pending.size !== 1) {
      throw Error('Expected one native workspace simulation in flight.');
    }
    const request = application.simulate_automation_pending.keys().next().value;
    const send = simulate.send;
    const descriptor = Object.getOwnPropertyDescriptor(simulate, 'send');
    const cancelled = [];
    simulate.send = function(channel, action, data) {
      const result = send.apply(this, arguments);
      if(channel === 'SimulateWindow' && action === 'automation-cancel') cancelled.push(data.id);
      return result;
    };
    sandbox.once('render-process-gone', () => {
      if(!simulate.isDestroyed()) {
        if(descriptor) Object.defineProperty(simulate, 'send', descriptor);
        else delete simulate.send;
      }
      require('node:fs').writeFileSync(recordPath, JSON.stringify({
        request, cancelled, pending: application.simulate_automation_pending.size
      }));
    });
  });
}

exports.installNativeSimulateRetirementHost = installNativeSimulateRetirementHost;

/** Controls selected requests sent from a real Simulate window to its workspace. */
function installNativeSimulateWorkspaceHost(ipcMain, application) {
  let gate;
  const counts = owner => owner && ['destroyed', 'render-process-gone'].map(name => owner.listenerCount(name));
  ipcMain.handle('JSLAB_GUI_TEST_SIMULATE_WORKSPACE', (event, action, mode) => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    const sandbox = app._liveContents(app.win_sandbox);
    const simulate = app._liveContents(app.win_simulate);
    if(action === 'state') {
      return { owner: sandbox?.id, resetting: Boolean(app.sandbox_reload_active), listeners: [counts(sandbox), counts(simulate)],
        requests: gate?.requests || [], cancellations: gate?.cancellations || [] };
    }
    if(action === 'restore') {
      gate?.restore();
      gate = undefined;
      return;
    }
    if(action === 'retire-simulate' && gate && simulate && gate.requests.length) {
      app.win_simulate.destroy();
      return;
    }
    if(action === 'expire-animation' && gate?.expire) {
      const expire = gate.expire;
      gate.expire = undefined;
      expire();
      return;
    }
    if(action !== 'arm' || gate || !sandbox || !simulate || !['hold', 'fail', 'expire-animation'].includes(mode)) {
      throw Error('Expected a live Simulate and workspace renderer.');
    }
    const send = sandbox.send;
    const schedule = globalThis.setTimeout;
    const descriptor = Object.getOwnPropertyDescriptor(sandbox, 'send');
    const current = gate = { requests: [], cancellations: [], restore() {
      if(mode === 'expire-animation') globalThis.setTimeout = schedule;
      if(sandbox.isDestroyed()) return;
      if(descriptor) Object.defineProperty(sandbox, 'send', descriptor);
      else delete sandbox.send;
    } };
    sandbox.send = function(channel, command, payload, ...args) {
      if(channel === 'SandboxWindow') {
        if((command === 'simulate-resolve' && payload.expression === 'guiSimulateBinding') ||
            (command === 'simulate-animation' && payload.data?.model_name === 'GUI pending animation')) {
          current.requests.push({ command, id: payload.id, expression: payload.expression, requestId: payload.request_id });
          if(mode === 'fail') throw Error('GUI Simulate workspace send failed');
          return;
        }
        if(command === 'simulate-animation-cancel') current.cancellations.push(payload.id);
        if(command === 'simulate-animation' && mode === 'expire-animation') current.requests.push({ id: payload.id, command });
      }
      return send.call(this, channel, command, payload, ...args);
    };
    if(mode === 'expire-animation') {
      globalThis.setTimeout = function(callback, delay, ...args) {
        const timer = schedule.call(this, callback, delay, ...args);
        if(delay === 60000 && new Error().stack.includes('requestSimulateWorkspace')) {
          globalThis.setTimeout = schedule;
          current.expire = () => {
            clearTimeout(timer);
            callback(...args);
          };
        }
        return timer;
      };
    }
  });
}

exports.installNativeSimulateWorkspaceHost = installNativeSimulateWorkspaceHost;

/** Expires the actual deadline for one Electron animation request. */
function installNativeSimulateTimeout(main, restore) {
  const invoke = (action, mode) => main.evaluate((action, mode = null) =>
    require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_SIMULATE_WORKSPACE', action, mode), action, mode);
  restore(() => invoke('restore'));
  return {
    arm: () => invoke('arm', 'expire-animation'),
    status: () => invoke('state'),
    expire: () => invoke('expire-animation')
  };
}

exports.installNativeSimulateTimeout = installNativeSimulateTimeout;

/** Delays one use of the real Web compiler value module inside the visible workspace. */
function installSimulateValueDelivery({ main }, restore) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  const key = 'jslab-simulate-value-' + randomUUID();
  let armed = false;
  const release = async failure => {
    if(!armed) return;
    await tester.runCommand(main,
      'globalThis[' + JSON.stringify(key) + ']?.(' + JSON.stringify(failure) + ');', key + '-completed');
    armed = false;
  };
  restore(() => release(null));
  const install = (key, marker) => {
    const env = jsl.inter.env;
    const descriptor = Object.getOwnPropertyDescriptor(env, '_getSimulateValues');
    const getValues = env._getSimulateValues;
    let resume;
    const held = new jsl._Promise(resolve => { resume = resolve; });
    const restoreMethod = () => {
      if(descriptor) Object.defineProperty(env, '_getSimulateValues', descriptor);
      else delete env._getSimulateValues;
    };
    globalThis[key] = failure => {
      restoreMethod();
      delete globalThis[key];
      resume(failure);
    };
    env._getSimulateValues = async function(...args) {
      restoreMethod();
      const values = await getValues.apply(this, args);
      disp(marker);
      const failure = await held;
      if(failure) throw Error(failure);
      return values;
    };
  };
  return {
    hold: async marker => {
      armed = true;
      await tester.runCommand(main, '(' + install.toString() + ')(' + JSON.stringify(key) + ', ' +
        JSON.stringify(marker) + ');', key + '-installed');
    },
    release
  };
}

exports.installSimulateValueDelivery = installSimulateValueDelivery;

/** Provides a small real mechanism for compilation and playback scenarios. */
function simulateMechanism(name) {
  return `model ${name}
  parameter Real beamWidth = 0.1;
  parameter Integer red = 11;
  inner Modelica.Mechanics.MultiBody.World world;
  Modelica.Mechanics.MultiBody.Joints.Revolute pivot(phi(start=0.3,fixed=true),w(start=0,fixed=true));
  Modelica.Mechanics.MultiBody.Parts.BodyShape payload(r={1,0,0},m=1,r_CM={0.5,0,0},
    I_11=0.1,I_22=0.1,I_33=0.1,shapeType="box",width=beamWidth,height=0.2,color={red,22,33});
equation
  connect(world.frame_b,pivot.frame_a);
  connect(pivot.frame_b,payload.frame_a);
end ${name};
`;
}

/** Opens the visible playback figure and closes it after the scenario. */
async function withSimulateAnimation(assert, title, action) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  const { main } = gui_test_app;
  if(!globalThis.gui_desktop) {
    const animation = await main.waitFor(title => {
      const errors = jslab_web.window_manager.windows.get('simulate-window')?.iframe.contentDocument
        ?.querySelector('#simulate-output .error');
      if(errors) return { error: errors.textContent };
      const managed = [...jslab_web.window_manager.windows.values()].find(window =>
        window.title === title && window.iframe.contentDocument?.querySelector('.ui-animation-slider'));
      if(!managed) return false;
      const figure = Object.values(jslab_web.ui_sandbox_api.jsl.inter.figures.open_figures)
        .find(figure => String(figure.wid) === String(managed.id));
      if(!figure) return false;
      return { wid: figure.wid, playing: figure._animation_controls.playing, loop: figure._animation_controls.loop };
    }, 'the browser shows the mechanism animation controls', 30000, title);
    assert.equal(animation.error, undefined, animation.error);
    try {
      await tester.withManagedWindow(animation.wid, title, async surface => {
        await surface.waitVisible('.ui-animation-slider');
        await action(surface, animation);
      });
    } finally {
      await main.click('[data-window-id=' + JSON.stringify(String(animation.wid)) + '] .web-window-system-action.close');
    }
    return;
  }
  let animation;
  try {
    animation = await tester.runWorkspaceTest({
      name: 'find the visible playback controls for the compiled mechanism',
      timeout_ms: 40000,
      return_value: true,
      fun: async function(assert, title) {
        const owner = await assert.waitFor(() => Object.values(jsl.inter.figures.open_figures)
          .find(figure => figure.dom?.title === title && figure.dom.querySelector('.ui-animation-slider')),
        'mechanism animation has playback controls', 30000);
        return { wid: owner.wid, playing: owner._animation_controls.playing, loop: owner._animation_controls.loop };
      }
    }, assert, title);
    await tester.withManagedWindow(animation.wid, title, async surface => {
      await surface.waitVisible('.ui-animation-slider');
      await action(surface, animation);
    });
  } finally {
    await tester.runWorkspaceTest({
      name: 'close the mechanism animation',
      fun: async function(assert, title, wid) {
        for(const figure of Object.values(jsl.inter.figures.open_figures)) {
          if(wid == null ? figure.dom?.title === title : figure.wid === wid) await figure.close();
        }
      }
    }, assert, title, animation?.wid ?? null);
  }
}

exports.simulateMechanism = simulateMechanism;
exports.withSimulateAnimation = withSimulateAnimation;

/** Holds a matching reply at the real compiler worker's message boundary. */
function installSimulateWorkerReply(restore) {
  const slot = 'jslab-test-compiler-' + randomUUID();
  let cleanup;
  restore(() => cleanup?.());
  return async (editor, match, action) => {
    const evaluate = (fun, ...args) => editor.evaluate(fun, slot, ...args);
    cleanup = async () => {
      if(editor.socket && editor.socket.readyState !== WebSocket.OPEN) return;
      return PRDC_JSLAB_GUI_TESTER.duringManagedClose(editor, editor, () => evaluate(slot => window[slot]?.release()));
    };
    try {
      await evaluate((slot, { command, request }) => {
        const client = win_simulate.compiler;
        const worker = client.worker;
        const send = worker.postMessage;
        const descriptor = Object.getOwnPropertyDescriptor(worker, 'postMessage');
        let id, pending, resolve, reply;
        worker.postMessage = function(message, ...args) {
          if(message.command === command && Object.entries(request).every(([key, value]) => message.request?.[key] === value)) {
            id = message.id;
            pending = client.pending.get(id);
            resolve = pending.resolve;
            pending.resolve = value => {
              reply = { value };
              // Keep the held operation pending so closing the real client still rejects it.
              client.pending.set(id, pending);
            };
          }
          return send.call(this, message, ...args);
        };
        window[slot] = {
          ready: () => reply && { success: reply.value?.success !== false, count: reply.value?.length },
          release() {
            if(descriptor) Object.defineProperty(worker, 'postMessage', descriptor);
            else delete worker.postMessage;
            delete window[slot];
            if(pending && client.pending.get(id) === pending) {
              pending.resolve = resolve;
              if(reply) {
                client.pending.delete(id);
                resolve(reply.value);
              }
            }
            return id;
          }
        };
      }, match);
      await action({
        ready: () => evaluate(slot => window[slot]?.ready()),
        release: cleanup
      });
    } finally {
      await cleanup();
      cleanup = undefined;
    }
  };
}

exports.installSimulateWorkerReply = installSimulateWorkerReply;

/** Holds one request before the native sandbox starts its real animation. */
async function installSimulateAnimationRequest(sandbox, restore) {
  const key = 'jslab-test-animation-' + randomUUID();
  const release = () => sandbox.evaluate(key => globalThis[Symbol.for(key)]?.release(), key);
  restore(release);
  await sandbox.evaluate(key => {
    const slot = Symbol.for(key);
    const { env } = jsl.inter;
    const descriptor = Object.getOwnPropertyDescriptor(env, '_openSimulateAnimation');
    const open = env._openSimulateAnimation;
    const restore = () => {
      if(descriptor) Object.defineProperty(env, '_openSimulateAnimation', descriptor);
      else delete env._openSimulateAnimation;
    };
    let resume;
    const pending = new jsl._Promise(resolve => { resume = resolve; });
    const gate = globalThis[slot] = {
      requested: false,
      release() {
        restore();
        resume();
        delete globalThis[slot];
      }
    };
    env._openSimulateAnimation = async function(...args) {
      restore();
      gate.requested = true;
      await pending;
      return open.apply(this, args);
    };
  }, key);
  return {
    wait: () => sandbox.waitFor(key => globalThis[Symbol.for(key)]?.requested,
      'the real animation request reaches the workspace', 180000, key),
    release
  };
}

exports.installSimulateAnimationRequest = installSimulateAnimationRequest;

/** Clears the native workspace after IPC records a real animation request and before it starts. */
async function installQueuedSimulateClear(sandbox, restore) {
  const key = 'jslab-test-queued-animation-' + randomUUID();
  restore(() => sandbox.evaluate(key => globalThis[Symbol.for(key)]?.restore(), key));
  await sandbox.evaluate(key => {
    const { ipcRenderer } = require('electron');
    const slot = Symbol.for(key);
    const observation = globalThis[slot] = {
      restore() {
        ipcRenderer.removeListener('SandboxWindow', observe);
        delete globalThis[slot];
      }
    };
    function observe(_event, action, request) {
      if(action !== 'simulate-animation' || request?.data?.model_name !== observation.model) return;
      ipcRenderer.removeListener('SandboxWindow', observe);
      observation.id = request.id;
      queueMicrotask(() => {
        observation.queued = jsl.inter.env._simulate_animation_requests.has(request.id);
        jsl.inter.execution.clearWorkspaceResources();
      });
    }
    ipcRenderer.prependListener('SandboxWindow', observe);
  }, key);
  return {
    arm: model => sandbox.evaluate((key, model) => { globalThis[Symbol.for(key)].model = model; }, key, model),
    status: () => sandbox.evaluate(key => {
      const { id, queued } = globalThis[Symbol.for(key)];
      return { queued, pending: jsl.inter.env._simulate_animation_requests?.has(id) ?? false };
    }, key)
  };
}

exports.installQueuedSimulateClear = installQueuedSimulateClear;

/** Holds real Simulate scene delivery or delays readiness of its rendered plot. */
function installSimulateSceneDelivery(client, restore, web = false) {
  const key = 'jslab-test-scene-' + randomUUID();
  let cleanup;
  restore(() => cleanup?.());
  return async (action, { holdPlot = false } = {}) => {
    const evaluate = (fun, ...args) => client.evaluate(fun, key, web, ...args);
    cleanup = () => evaluate(key => window[Symbol.for(key)]?.restore());
    try {
      await evaluate((key, web, holdPlot) => {
        const runtime = web ? jslab_web.ui_sandbox_api.jsl : jsl;
        const env = runtime.inter.env;
        const slot = Symbol.for(key);
        const descriptor = Object.getOwnPropertyDescriptor(env, '_createSimulateScene');
        const create = env._createSimulateScene;
        const simulate = env._getSimulate();
        const plotDescriptor = Object.getOwnPropertyDescriptor(simulate, '_createSimulateAnimationPlot');
        const createPlot = simulate._createSimulateAnimationPlot;
        let release;
        const held = new runtime._Promise(resolve => { release = resolve; });
        const restoreMethod = () => {
          if(descriptor) Object.defineProperty(env, '_createSimulateScene', descriptor);
          else delete env._createSimulateScene;
          if(holdPlot) {
            if(plotDescriptor) Object.defineProperty(simulate, '_createSimulateAnimationPlot', plotDescriptor);
            else delete simulate._createSimulateAnimationPlot;
          }
        };
        const state = window[slot] = {
          requests: 0,
          release,
          restore() {
            state.camera?.restore();
            restoreMethod();
            release();
            delete window[slot];
          }
        };
        env._createSimulateScene = async function(...args) {
          if(++state.requests !== 1) return create.apply(this, args);
          state.signal = args[4];
          const scene = state.scene = await create.apply(this, args);
          if(holdPlot) return scene;
          const failure = await held;
          if(failure) {
            scene.dispose();
            throw Error(failure);
          }
          return scene;
        };
        if(holdPlot) {
          simulate._createSimulateAnimationPlot = function(scene) {
            const plot = createPlot.call(this, scene);
            if(scene !== state.scene) return plot;
            const figure = runtime.inter.figures.getFigure(plot.fid);
            plot.ready = plot.ready.then(async () => {
              state.plot = { fid: plot.fid, wid: figure.wid };
              await held;
            });
            void plot.ready.catch(() => {});
            return plot;
          };
        }
      }, holdPlot);
      await action({
        status: () => evaluate((key, web) => {
          const state = window[Symbol.for(key)];
          const runtime = web ? jslab_web.ui_sandbox_api.jsl : jsl;
          return { requests: state.requests, ready: !!state.scene, aborted: state.signal?.aborted || false,
            disposed: state.scene?._native === null, figures: Object.keys(runtime.inter.figures.open_figures), plot: state.plot };
        }),
        retainSnapshot: wid => evaluate((key, web, wid) => {
          const state = window[Symbol.for(key)];
          const runtime = web ? jslab_web.ui_sandbox_api.jsl : jsl;
          const figure = Object.values(runtime.inter.figures.open_figures).find(item => item.wid === wid);
          state.snapshot = figure.context.plot.mesh_animation.snapshot;
          return state.snapshot().map(mesh => ({ id: mesh.id, vertices: mesh.x.length }));
        }, wid),
        readRetainedSnapshot: () => evaluate(key => window[Symbol.for(key)].snapshot(), key),
        watchCamera: wid => evaluate((key, web, wid) => {
          const state = window[Symbol.for(key)];
          const runtime = web ? jslab_web.ui_sandbox_api.jsl : jsl;
          const figure = Object.values(runtime.inter.figures.open_figures).find(item => item.wid === wid);
          const container = figure.context.plot.plot_cont;
          const emitter = container._ev;
          const view = figure.dom.defaultView;
          const controls = figure._animation_controls;
          const playback = controls._options.onFrame;
          let pointer;
          const observePointer = event => { pointer = event; };
          const status = () => ({ playing: controls.playing, disposed: controls._disposed });
          const camera = () => {
            const { eye, center } = container._fullLayout.scene.camera;
            return { eye: { ...eye }, center: { ...center }, height: container.clientHeight };
          };
          state.camera = {
            status, camera,
            includeManagedState() {
              const live = container._fullLayout.scene.camera;
              const property = key + '-camera';
              live[property] = { owner: live, redraw() {} };
              state.camera.removeManagedState = () => { delete live[property]; };
            },
            relayoutListeners: () => emitter.listeners('plotly_relayout').length,
            moveInOneFrame(offsets) {
              const { clientX, clientY, pointerId, target } = pointer;
              for(const dx of offsets) {
                target.dispatchEvent(new view.PointerEvent('pointermove', {
                  bubbles: true, cancelable: true, pointerId, buttons: 1, clientX: clientX + dx, clientY
                }));
              }
              return camera();
            },
            deliverLostCapture() {
              pointer.target.dispatchEvent(new view.PointerEvent('lostpointercapture', {
                bubbles: true, pointerId: pointer.pointerId
              }));
            },
            async deliverLate() {
              await playback.call(controls._options, 1, controls._time[1], controls);
              return status();
            },
            restore() {
              try {
                state.camera.removeManagedState?.();
                view.removeEventListener('pointerdown', observePointer, true);
              } catch {
                // The test may have already destroyed the figure's renderer.
              }
            }
          };
          view.addEventListener('pointerdown', observePointer, true);
          return camera();
        }, wid),
        cameraStatus: () => evaluate(key => window[Symbol.for(key)].camera.status(), key),
        cameraRelayoutListeners: () => evaluate(key => window[Symbol.for(key)].camera.relayoutListeners(), key),
        cameraPosition: () => evaluate(key => window[Symbol.for(key)].camera.camera(), key),
        includeManagedCameraState: () => evaluate(key => window[Symbol.for(key)].camera.includeManagedState(), key),
        removeManagedCameraState: () => evaluate(key => window[Symbol.for(key)].camera.removeManagedState?.(), key),
        moveCameraInOneFrame: offsets => evaluate((key, _web, offsets) =>
          window[Symbol.for(key)].camera.moveInOneFrame(offsets), offsets),
        deliverLostCameraCapture: () => evaluate(key => window[Symbol.for(key)].camera.deliverLostCapture(), key),
        deliverLatePlayback: () => evaluate(key => window[Symbol.for(key)].camera.deliverLate(), key),
        release: () => evaluate(key => window[Symbol.for(key)].release()),
        fail: message => evaluate((key, _web, message) => window[Symbol.for(key)].release(message), message)
      });
    } finally {
      await cleanup();
      cleanup = undefined;
    }
  };
}

exports.installSimulateSceneDelivery = installSimulateSceneDelivery;
