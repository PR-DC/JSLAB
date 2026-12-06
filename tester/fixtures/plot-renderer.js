/**
 * @file Runs plot scenarios inside a real figure renderer
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');
const { PRDC_TEST_ASSERT } = require('../../js/other-shared/tester');

/**
 * Records a real close hook's result before its window is destroyed.
 * @param {Object} surface Managed window's GUI driver.
 * @param {Object} host DevTools connection owning the surface.
 * @param {Function} prepare Starts an operation in the renderer and returns a cleanup inspection.
 * @param {Function} close Closes the managed window through the application.
 * @param {Object} [options] Timing controls for scenarios that test the native close deadline.
 * @returns {Promise<*>} Cleanup state captured by the renderer.
 */
async function observeRendererClose(surface, host, prepare, close, { holdReply = false, nativeDelayMs = 0 } = {}) {
  const key = 'jslabRendererClosed_' + randomUUID().replaceAll('-', '');
  const report_path = surface === host ? gui_test_app.scriptPath(key + '.json') : null;
  try {
    await surface.evaluate((key, report_path, source, holdReply, nativeDelayMs) => {
      const inspect = (0, eval)('(' + source + ')')();
      const release = globalThis.__JSLAB_RENDERER_CLOSE__;
      const owner = parent;
      const record = async () => {
        globalThis.__JSLAB_RENDERER_CLOSE__ = release;
        const result = await release();
        const report = await inspect();
        if(report_path) require('node:fs').writeFileSync(report_path, JSON.stringify(report));
        else owner[key] = report;
        if(holdReply) await new Promise(() => {});
        return result;
      };
      globalThis.__JSLAB_RENDERER_CLOSE__ = report_path && nativeDelayMs ?
        () => require('node:timers/promises').setTimeout(nativeDelayMs).then(record) : record;
    }, key, report_path, prepare.toString(), holdReply, nativeDelayMs);
    await close();
    const report = await PRDC_TEST_ASSERT.waitFor(() => {
      if(!report_path) return host.evaluate(key => Object.hasOwn(globalThis, key) ? { value: globalThis[key] } : null, key);
      if(!fs.existsSync(report_path)) return;
      const source = fs.readFileSync(report_path, 'utf8');
      if(source) return { value: JSON.parse(source) };
    }, 'the managed renderer reports its cleanup');
    return report.value;
  } finally {
    if(report_path) fs.rmSync(report_path, { force: true });
    else await host.evaluate(key => { delete globalThis[key]; }, key);
  }
}

exports.observeRendererClose = observeRendererClose;

/** Holds a real Electron figure close hook so another window action can overlap it. */
function installNativeRendererCloseGate(restore) {
  const key = 'jslab-test-native-renderer-close-' + randomUUID();
  let cleanup;
  restore(() => cleanup?.());
  return async surface => {
    const record = gui_test_app.scriptPath(key + '.txt');
    const evaluate = (fun, ...args) => surface.evaluate(fun, key, ...args);
    cleanup = async () => {
      try {
        if(surface.socket.readyState === WebSocket.OPEN) {
          await evaluate(key => window[Symbol.for(key)]?.restore());
        }
      } finally {
        fs.rmSync(record, { force: true });
      }
    };
    await evaluate((key, record) => {
      const slot = Symbol.for(key);
      const close = window.__JSLAB_RENDERER_CLOSE__;
      const gate = Promise.withResolvers();
      const state = window[slot] = {
        release: gate.resolve,
        restore() {
          window.__JSLAB_RENDERER_CLOSE__ = close;
          gate.resolve();
          delete window[slot];
        }
      };
      window.__JSLAB_RENDERER_CLOSE__ = async function(...args) {
        require('node:fs').appendFileSync(record, 'entered\n');
        await gate.promise;
        return close.apply(this, args);
      };
    }, record);
    return {
      calls: () => fs.existsSync(record) ? fs.readFileSync(record, 'utf8').trim().split('\n').length : 0,
      release: () => evaluate(key => window[Symbol.for(key)].release())
    };
  };
}

exports.installNativeRendererCloseGate = installNativeRendererCloseGate;

/** Defers the close callback for one native figure until the test installs its replacement. */
function installNativeFigureCloseDeliveryHost(ipcMain, application) {
  let pending;
  ipcMain.handle('JSLAB_GUI_TEST_FIGURE_CLOSE_DELIVERY', (event, action, id) => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'arm' && !pending) {
      const runtime = app.runtime;
      const win = app.sandbox_sub_wins[id];
      if(!app._liveContents(win)?.getURL().endsWith('/figure.html')) throw Error('Expected a live native figure.');
      const destroy = runtime._destroyClosedSandboxWindow;
      const descriptor = Object.getOwnPropertyDescriptor(runtime, '_destroyClosedSandboxWindow');
      let closed = 0;
      const onClosed = () => { closed++; };
      win.on('closed', onClosed);
      const probe = pending = {
        deliver: null,
        status: () => ({ held: Boolean(probe.deliver), closed, replaced: Boolean(app._liveContents(app.sandbox_sub_wins[id]) &&
          app.sandbox_sub_wins[id] !== win) }),
        restore() {
          if(descriptor) Object.defineProperty(runtime, '_destroyClosedSandboxWindow', descriptor);
          else delete runtime._destroyClosedSandboxWindow;
          win.removeListener('closed', onClosed);
          probe.deliver?.();
          probe.deliver = null;
        }
      };
      runtime._destroyClosedSandboxWindow = function(wid, current) {
        if(current === win) probe.deliver = () => destroy.call(this, wid, current);
        else destroy.call(this, wid, current);
      };
      return;
    }
    if(action === 'restore') {
      pending?.restore();
      pending = undefined;
      return;
    }
    if(!pending) throw Error('Expected a pending native figure close.');
    if(action === 'status') return pending.status();
    if(action === 'release' && pending.deliver) {
      pending.deliver();
      pending.deliver = null;
      return pending.status();
    }
    throw Error('Unexpected native figure close action.');
  });
}

exports.installNativeFigureCloseDeliveryHost = installNativeFigureCloseDeliveryHost;

/** Delays the delivery of a real Cesium flight result until the test releases it. */
function installCesiumFlightDelivery(restore) {
  let cleanup;
  restore(() => cleanup?.());
  return async surface => {
    const key = 'jslab-test-cesium-flight-' + randomUUID();
    cleanup = async () => {
      cleanup = undefined;
      await surface.evaluate(key => globalThis[Symbol.for(key)]?.restore(), key);
    };
    await surface.evaluate(key => {
      const slot = Symbol.for(key);
      const viewer = map_view._cesium_viewer;
      const original = Object.getOwnPropertyDescriptor(viewer, 'flyTo');
      const flyTo = viewer.flyTo;
      const pending = [];
      viewer.flyTo = function(...args) {
        const result = flyTo.apply(this, args).then(value => ({ value }), error => ({ error }));
        let release;
        const ready = new Promise(resolve => { release = resolve; });
        const delivered = ready.then(async message => {
          if(message) throw Error(message);
          const outcome = await result;
          if(outcome.error) throw outcome.error;
          return outcome.value;
        });
        pending.push({ release, delivered });
        return delivered;
      };
      globalThis[slot] = {
        async deliver(index, message) {
          const { release, delivered } = pending[index];
          release(message);
          await delivered.catch(() => {});
        },
        restore() {
          if(!viewer.isDestroyed()) {
            if(original) Object.defineProperty(viewer, 'flyTo', original);
            else delete viewer.flyTo;
          }
          for(const { release } of pending) release();
          delete globalThis[slot];
        }
      };
    }, key);
    return {
      deliver: (index, message) => surface.evaluate((key, index, message) =>
        globalThis[Symbol.for(key)].deliver(index, message), key, index, message),
      restore: () => cleanup?.()
    };
  };
}

exports.installCesiumFlightDelivery = installCesiumFlightDelivery;

/** Supplies local terrain and imagery to geoglobe through its Cesium Ion calls. */
function installCesiumTerrain(app, restore) {
  const key = 'jslab-test-cesium-terrain-' + randomUUID();
  const command = 'globalThis[' + JSON.stringify(key) + ']?.();';
  restore(() => globalThis.gui_desktop ? PRDC_JSLAB_GUI_TESTER.runCommand(app.main, command, key + '-restored') :
    app.main.evaluate(command => jslab_web.ui_sandbox_api.evaluate(command), command));
  return { run: withCesiumTerrain, args: [key] };
}

/** Holds terrain delivery while the real managed window initializes or closes. */
async function withCesiumTerrain(assert, run, key) {
  const windows = jsl.inter.windows;
  const requests = [];
  const restore = [];
  const replace = (target, name, method, isLive = () => true) => {
    const original = Object.getOwnPropertyDescriptor(target, name);
    restore.push(() => {
      if(!isLive()) return;
      if(original) Object.defineProperty(target, name, original);
      else delete target[name];
    });
    target[name] = method;
  };
  const cleanup = globalThis[key] = () => {
    while(restore.length) restore.pop()();
    delete globalThis[key];
  };
  const prepare = (win, context) => {
    const cesium = context.Cesium;
    const isLive = () => !win._closedSignal().aborted;
    const request = { wid: win.wid, viewers: 0 };
    const renderer = context.map_view;
    const createViewer = renderer.createCesium;
    replace(renderer, 'createCesium', function(...args) {
      request.viewers++;
      return createViewer.apply(this, args);
    }, isLive);
    replace(cesium.CesiumTerrainProvider, 'fromIonAssetId', asset => {
      assert.equal(asset, 1);
      const terrain = new cesium.EllipsoidTerrainProvider();
      return new jsl._Promise(resolve => {
        request.release = () => resolve(terrain);
        requests.push(request);
      });
    }, isLive);
    replace(cesium.ImageryLayer, 'fromWorldImagery', () =>
      new cesium.ImageryLayer(new cesium.TileCoordinatesImageryProvider()), isLive);
  };
  const registry = Object.getOwnPropertyDescriptor(windows, 'open_windows').value;
  try {
    // The workspace protects registered methods, so observe the real window's context as it becomes available.
    replace(windows, 'open_windows', new Proxy(registry, {
      set(target, key, win) {
        const descriptor = Object.getOwnPropertyDescriptor(win, 'context') ||
          { configurable: true, enumerable: true, writable: true, value: undefined };
        let context = descriptor.value;
        let ready = false, prepared = false;
        win.ready.then(() => { ready = true; }, () => {});
        restore.push(() => Object.defineProperty(win, 'context', { ...descriptor, value: context }));
        Object.defineProperty(win, 'context', { configurable: true, enumerable: descriptor.enumerable,
          get() {
            if(ready && !prepared && !win._closedSignal().aborted && context?.Cesium && context.map_view &&
                context.document.getElementById('map-3d-cont')) {
              prepared = true;
              prepare(win, context);
            }
            return context;
          },
          set(value) { context = value; }
        });
        return Reflect.set(target, key, win);
      }
    }));
    return await run(assert, requests);
  } finally {
    cleanup();
  }
}

exports.installCesiumTerrain = installCesiumTerrain;

/**
 * Registers a script scenario in the renderer of a real figure.
 * @param {Object} tests Module test collection.
 * @param {string} name Scenario name.
 * @param {Function} scenario Assertions run in the renderer.
 * @param {Object} options Scenario tags and capability requirements.
 */
function addFigureScriptTest(tests, name, scenario, { timeout_ms = 30000, ...options } = {}) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun: exercisePlotRenderer, timeout_ms: timeout_ms - 5000
  }, assert, scenario.toString(), fixtures['plot-renderer'], PRDC_TEST_ASSERT.toString(), timeout_ms - 12000), {
    timeout_ms, ...options, gui_overrides: ['plot-renderer']
  });
}

/**
 * Registers workspace assertions that observe calls to a real managed renderer.
 * @param {Object} tests Module test collection.
 * @param {string} name Scenario name.
 * @param {Function} fun Workspace assertions.
 * @param {Object} [settings] Scenario tags and expected diagnostics.
 * @param {...*} args Scenario arguments.
 */
function addWindowRendererTest(tests, name, fun, { tags = [], ...options } = {}, ...args) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun, workspace_fixture: fixtures['figure-renderer-calls'], timeout_ms: 25000
  }, assert, ...args), { tags: ['gui', ...tags], gui_overrides: ['figure-renderer-calls'], timeout_ms: 30000, ...options });
}

/**
 * Registers fallback cleanup for the isolated figure used by a plot scenario.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers cleanup for an interrupted scenario.
 * @returns {Object} Renderer observer source and cleanup key.
 */
function installPlotRenderer(app, restore) {
  const key = registerPlotCleanup(app, restore);
  return { key, instrumentation: observePlotly.toString(), image_checks: createPlotImageChecks.toString() };
}

/** Holds one real Plotly call while a window replaces its plot. */
function installPlotlyGate(restore, method) {
  const key = 'jslab-test-plot-' + randomUUID();
  let cleanup;
  restore(() => cleanup?.());
  return async (surface, rejectAfterDraw = false) => {
    cleanup = async () => {
      cleanup = undefined;
      await surface.evaluate(key => window[Symbol.for(key)]?.restore(), key);
    };
    await surface.evaluate((key, method, rejectAfterDraw) => {
      const slot = Symbol.for(key);
      const plotly = window.Plotly;
      const original = Object.getOwnPropertyDescriptor(plotly, method);
      const draw = plotly[method];
      const state = window[slot] = { armed: true };
      const gate = new Promise(resolve => { state.release = resolve; });
      plotly[method] = async function(target, ...args) {
        if(!state.armed) return draw.call(this, target, ...args);
        state.armed = false;
        state.retired = target;
        if(method === 'newPlot') await gate;
        const result = await draw.call(this, target, ...args);
        state.drewLate = !!target._fullLayout;
        if(method === 'restyle') await gate;
        state.delivered = true;
        if(rejectAfterDraw) throw Error('GUI test rejected the completed Plotly draw');
        return result;
      };
      state.restore = () => {
        state.release();
        if(original) Object.defineProperty(plotly, method, original);
        else delete plotly[method];
        delete window[slot];
      };
    }, key, method, rejectAfterDraw);
    return {
      release: () => surface.evaluate(key => { window[Symbol.for(key)].release(); }, key),
      status: () => surface.evaluate(key => {
        const { retired, drewLate, delivered } = window[Symbol.for(key)];
        return { pending: !!retired, drewLate, delivered,
          clean: !!retired && !retired.isConnected && !retired._fullLayout && !retired.data };
      }, key),
      restore: () => cleanup?.()
    };
  };
}

const installPresentationPlotGate = restore => installPlotlyGate(restore, 'newPlot');
const installFigureRestyleGate = restore => installPlotlyGate(restore, 'restyle');

/** Compares the real renderer's PNG and SVG output in a Chromium canvas. */
function createPlotImageChecks(assertMatch) {
  async function plotImagePixels(view, url, width, height, background = '#fff') {
    const image = new view.Image();
    image.src = url;
    await image.decode();
    const canvas = view.document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if(background) {
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  }

  async function comparePlotImages(view, label, width, height, png, svg, meanLimit = 1, fractionLimit = .01, localLimit = Infinity) {
    const [reference, vector] = await Promise.all([plotImagePixels(view, png, width, height), plotImagePixels(view, svg, width, height)]);
    comparePlotPixels(label, width, height, reference, vector, meanLimit, fractionLimit, localLimit);
    return svg;
  }

  function comparePlotPixels(label, width, height, reference, vector, meanLimit, fractionLimit, localLimit) {
    let total = 0;
    let noticeable = 0;
    const blockSize = 16;
    const columns = Math.ceil(width / blockSize);
    const rows = Math.ceil(height / blockSize);
    const blockErrors = new Float64Array(columns * rows);
    for(let i = 0; i < reference.length; i += 4) {
      const red = Math.abs(reference[i] - vector[i]);
      const green = Math.abs(reference[i + 1] - vector[i + 1]);
      const blue = Math.abs(reference[i + 2] - vector[i + 2]);
      total += red + green + blue;
      const pixel = i / 4;
      const column = Math.floor((pixel % width) / blockSize);
      const row = Math.floor(pixel / (width * blockSize));
      blockErrors[row * columns + column] += red + green + blue;
      noticeable += Number(Math.max(red, green, blue) > 16);
    }
    const mean = total / (3 * width * height);
    const fraction = noticeable / (width * height);
    let worst = { mean: 0, x: 0, y: 0 };
    for(let i = 0; i < blockErrors.length; i++) {
      const x = (i % columns) * blockSize;
      const y = Math.floor(i / columns) * blockSize;
      const area = Math.min(blockSize, width - x) * Math.min(blockSize, height - y);
      const localMean = blockErrors[i] / (3 * area);
      if(localMean > worst.mean) {
        worst = { mean: localMean, x, y };
      }
    }
    assertMatch(mean < meanLimit && fraction < fractionLimit && worst.mean < localLimit,
      label + ' PNG and SVG at ' + width + ' × ' + height + ' differ by ' + mean.toFixed(3) +
      ' on average, with ' + (100 * fraction).toFixed(2) + '% above 16. Peak block mean is ' +
      worst.mean.toFixed(3) + ' at (' + worst.x + ', ' + worst.y + ')');
  }

  async function comparePlotExports(view, label, width, height, meanLimit, fractionLimit, localLimit) {
    let png, svg;
    try {
      png = await view.plot.toImage('png', [width, height]);
      svg = await view.plot.toImage('svg', [width, height]);
    } catch(error) {
      throw Error(label + ' failed during ' + (png ? 'SVG' : 'PNG') + ' export.\n' + (error.stack || error));
    }
    return comparePlotImages(view, label, width, height, png, svg, meanLimit, fractionLimit, localLimit);
  }

  return { plotImagePixels, comparePlotImages, comparePlotPixels, comparePlotExports };
}

/**
 * Registers restoration for sandbox tests that observe real figure renderer calls.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers cleanup for an interrupted scenario.
 * @returns {Object} Workspace wrapper and its cleanup key.
 */
function installFigureRendererCalls(app, restore) {
  return { run: withFigureRendererCalls, args: [registerPlotCleanup(app, restore)], observeClose: observeRendererClose };
}

/**
 * Registers cleanup in the isolated workspace before the scenario begins.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers cleanup for an interrupted scenario.
 * @returns {string} Workspace cleanup key.
 */
function registerPlotCleanup(app, restore) {
  const key = 'jslab-test-plot-' + randomUUID();
  restore(() => PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
    'await globalThis[' + JSON.stringify(key) + ']?.();', key + '-restored'));
  return key;
}

/**
 * Lets a scenario observe real renderer calls and delay their delivery to the sandbox plotter.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario body.
 * @param {string} key Workspace cleanup key.
 * @param {...*} args Scenario arguments.
 * @returns {Promise<*>}
 */
const withFigureRendererCalls = async function(assert, run, key, ...args) {
  const restore = [];
  const cleanup = () => {
    while(restore.length) restore.pop()();
    delete globalThis[key];
  };
  globalThis[key] = cleanup;
  const bindMember = (target, name) => {
    const value = target[name];
    return typeof value === 'function' ? value.bind(target) : value;
  };
  const intercept = (target, name, handle) => (...params) =>
    handle((...replacement) => target[name](...(replacement.length ? replacement : params)), ...params);
  const observeContext = (owner, read) => {
    const context = owner.context;
    const observed = new Proxy(Object.create(null), {
      get: (_target, name) => read(context, name),
      set: (_target, name, value) => Reflect.set(context, name, value)
    });
    restore.push(() => {
      if(owner.context === observed) owner.context = context;
    });
    owner.context = observed;
  };
  const observe = (figure, handlers) => {
    const context = figure.context;
    const viewer = context.plot;
    const methods = Object.fromEntries(Object.entries(handlers).map(([name, handle]) =>
      [name, intercept(viewer, name, handle)]));
    const affected = new Proxy(Object.create(null), {
      get: (_target, name) => Object.hasOwn(methods, name) ? methods[name] : bindMember(viewer, name)
    });
    const observed = new Proxy(Object.create(null), {
      get: (_target, name) => name === 'plot' ? affected : bindMember(context, name)
    });
    restore.push(() => {
      if(figure.context === observed) figure.context = context;
    });
    figure.context = observed;
  };
  const observeMethods = (target, handlers) => {
    for(const [name, handle] of Object.entries(handlers)) {
      const previous = Object.getOwnPropertyDescriptor(target, name);
      const method = target[name].bind(target);
      target[name] = (...params) =>
        handle((...replacement) => method(...(replacement.length ? replacement : params)), ...params);
      restore.push(() => {
        if(previous) Object.defineProperty(target, name, previous);
        else delete target[name];
      });
    }
  };
  observe.figure = observeMethods;
  observe.media = observeMethods;
  observe.window = (manager, id, handlers) => {
    const registry = Object.getOwnPropertyDescriptor(manager, 'open_windows').value;
    const window = registry[id];
    const methods = Object.fromEntries(Object.entries(handlers).map(([name, handle]) =>
      [name, intercept(window, name, handle)]));
    const observed = new Proxy(Object.create(null), {
      get: (_target, name) => Object.hasOwn(methods, name) ? methods[name] : bindMember(window, name),
      set: (_target, name, value) => Reflect.set(window, name, value)
    });
    restore.push(() => {
      if(registry[id] === observed) registry[id] = window;
    });
    registry[id] = observed;
  };
  observe.context = (figure, handlers) => {
    const context = figure.context;
    const methods = Object.fromEntries(Object.entries(handlers).map(([name, handle]) =>
      [name, intercept(context, name, handle)]));
    observeContext(figure, (context, name) => Object.hasOwn(methods, name) ? methods[name] : bindMember(context, name));
  };
  observe.contextRead = (owner, handlers) => {
    observeContext(owner, (context, name) => Object.hasOwn(handlers, name) ?
      handlers[name](() => bindMember(context, name)) : bindMember(context, name));
  };
  observe.plotly = (owner, handlers) => {
    observe.contextRead(owner, {
      Plotly(read) {
        const plotly = read();
        if(!plotly) return plotly;
        return new Proxy(Object.create(null), {
          get: (_target, name) => Object.hasOwn(handlers, name) ?
            intercept(plotly, name, handlers[name]) : bindMember(plotly, name)
        });
      }
    });
  };
  observe.menu = (figures, id, buttons, receive) => {
    const prior = Object.getOwnPropertyDescriptor(figures, 'open_figures');
    let attached = false;
    const registry = new Proxy(prior.value, {
      set(target, key, figure) {
        if(!attached && key === String(id)) {
          attached = true;
          const original = Object.getOwnPropertyDescriptor(figure, 'dom');
          let document, observed;
          Object.defineProperty(figure, 'dom', {
            configurable: true,
            enumerable: original?.enumerable ?? true,
            get: () => observed,
            set(value) {
              document = value;
              observed = value && new Proxy(Object.create(null), {
                get(_target, member) {
                  if(member !== 'getElementById') return bindMember(value, member);
                  return name => {
                    const element = value.getElementById(name);
                    if(!element || !buttons.includes(name)) return element;
                    return new Proxy(Object.create(null), {
                      get(_element, member) {
                        if(member !== 'addEventListener') return bindMember(element, member);
                        return (type, callback, ...options) => {
                          if(type === 'click') receive(name, callback);
                          return element.addEventListener(type, callback, ...options);
                        };
                      }
                    });
                  };
                },
                set: (_target, member, data) => Reflect.set(value, member, data)
              });
            }
          });
          restore.push(() => Object.defineProperty(figure, 'dom', {
            configurable: true, enumerable: true, writable: true, ...original, value: document
          }));
        }
        return Reflect.set(target, key, figure);
      }
    });
    Object.defineProperty(figures, 'open_figures', { ...prior, value: registry });
    restore.push(() => Object.defineProperty(figures, 'open_figures', prior));
  };
  try {
    return await run(assert, observe, ...args);
  } finally {
    cleanup();
  }
};

/**
 * Submits a renderer-local scenario through the Command Window's real figure.
 * @param {Object} assert Workspace assertions.
 * @param {string} source Scenario source.
 * @param {Object} fixture Renderer observer source and cleanup key.
 * @param {string} assertions Source of the assertion class before workspace rewriting.
 * @param {number} [result_timeout_ms=18000] Time allowed for the renderer assertions.
 */
async function exercisePlotRenderer(assert, source, fixture, assertions, result_timeout_ms = 18000) {
  const { key, instrumentation, image_checks } = fixture;
  const { figures } = jsl.inter;
  const id = figure();
  const cleanup = async () => {
    delete globalThis[key];
    if(figures.getFigure(id)) await figures.closeFigure(id);
  };
  globalThis[key] = cleanup;
  try {
    await plot({ x: [0, 1], y: [0, 1] }).ready;
    const document = figures.getFigure(id).context.document;
    const result = document.createElement('output');
    result.id = 'jslab-gui-plot-result';
    result.hidden = true;
    document.body.appendChild(result);
    const script = document.createElement('script');
    script.textContent = `(async () => {
      const assert = ${assertions};
      const observe = (${instrumentation});
      const imageChecks = (${image_checks})(assert.ok.bind(assert));
      let result;
      try {
        await (${source})(assert, window.plot, observe, imageChecks);
        result = { passed: true };
      } catch(error) {
        result = { failure: String(error.stack || error) };
      }
      document.getElementById('jslab-gui-plot-result').textContent = JSON.stringify(result);
    })();`;
    document.body.appendChild(script);
    const outcome = await assert.waitFor(() => result.textContent, 'The real plot renderer returns its assertions', result_timeout_ms);
    const report = JSON.parse(outcome);
    assert.ok(report.passed, report.failure);
  } finally {
    await cleanup();
  }
}

/**
 * Observes arguments and result delivery of a real Plotly operation.
 * @param {string} method Plotly method name.
 * @param {Function} report Receives operation arguments and invokes the original renderer.
 * @returns {Function} Restores the original Plotly binding.
 */
function observePlotly(method, report) {
  const original = window.Plotly;
  const previous = Object.getOwnPropertyDescriptor(window, 'Plotly');
  const observed = Object.create(original);
  Object.defineProperty(observed, method, {
    value: (...args) => report(() => original[method](...args), ...args)
  });
  Object.defineProperty(window, 'Plotly', { ...previous, value: observed });
  return () => Object.defineProperty(window, 'Plotly', previous);
}

/** Holds the acknowledgement of a real plot update owned by the Web worker UI bridge. */
function installBrowserWorkerFigureFrameGate({ main }, restore) {
  const key = 'jslab-worker-figure-frame-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    hold: fid => main.evaluate((key, fid) => {
      const owner = jslab_web.ui_sandbox_api.jsl.inter.figures.getFigure(fid);
      const wait = owner._waitForFrame;
      const descriptor = Object.getOwnPropertyDescriptor(owner, '_waitForFrame');
      const pending = Promise.withResolvers();
      const state = globalThis[key] = {
        release: pending.resolve,
        restore() {
          if(descriptor) Object.defineProperty(owner, '_waitForFrame', descriptor);
          else delete owner._waitForFrame;
          pending.resolve();
          delete globalThis[key];
        }
      };
      owner._waitForFrame = async function(...args) {
        const actual = wait.apply(this, args);
        state.started = true;
        const result = await actual;
        await pending.promise;
        return result;
      };
    }, key, fid),
    wait: () => main.waitFor(key => globalThis[key]?.started, 'the real plot update starts its frame acknowledgement', 10000, key),
    release: () => main.evaluate(key => globalThis[key]?.release(), key)
  };
}

exports.exercisePlotRenderer = exercisePlotRenderer;
exports.createPlotImageChecks = createPlotImageChecks;
exports.addFigureScriptTest = addFigureScriptTest;
exports.addWindowRendererTest = addWindowRendererTest;
exports.installPlotRenderer = installPlotRenderer;
exports.installPresentationPlotGate = installPresentationPlotGate;
exports.installFigureRestyleGate = installFigureRestyleGate;
exports.installFigureRendererCalls = installFigureRendererCalls;
exports.installBrowserWorkerFigureFrameGate = installBrowserWorkerFigureFrameGate;
