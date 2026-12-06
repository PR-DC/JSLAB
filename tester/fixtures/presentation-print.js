/**
 * @file Result delivery from Presentation windows for GUI tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/** Holds the first real browser canvas produced for one managed window. */
function installWindowRasterization({ main }, restore) {
  const key = 'jslab-test-window-rasterization-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return async wid => {
    await main.evaluate(async (key, wid) => {
      const app = jslab_web;
      const document = app.window_manager.windows.get(wid).iframe.contentDocument;
      const assets = globalThis.__JSLAB_WEB_OPTIONAL_ASSETS__;
      await app.files.constructor.loadScripts([
        { source: assets.html2canvas, available: () => typeof globalThis.html2canvas === 'function' }
      ]);
      const rasterize = globalThis.html2canvas;
      let release;
      const held = new Promise(resolve => { release = resolve; });
      const state = globalThis[key] = { captured: false, encoded: 0, release, restore() {
        release();
        globalThis.html2canvas = rasterize;
        delete globalThis[key];
      } };
      globalThis.html2canvas = async function(root, ...args) {
        const canvas = await rasterize.call(this, root, ...args);
        if(root.ownerDocument !== document || state.captured) return canvas;
        const encode = canvas.toDataURL;
        canvas.toDataURL = function(...args) {
          state.encoded++;
          return encode.apply(this, args);
        };
        state.captured = true;
        await held;
        return canvas;
      };
    }, key, wid);
    return {
      waitCaptured: () => main.waitFor(key => globalThis[key]?.captured, 'a real canvas is waiting to be delivered', 10000, key),
      release: () => main.evaluate(async key => {
        globalThis[key]?.release();
        await new Promise(requestAnimationFrame);
      }, key),
      encoded: () => main.evaluate(key => globalThis[key]?.encoded, key),
      restore: () => main.evaluate(key => { globalThis[key]?.restore(); }, key)
    };
  };
}

/**
 * Registers cleanup before the scenario instruments a Presentation window method.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers fallback cleanup for an interrupted scenario.
 * @param {string} method Method delivering a window operation result.
 * @returns {Object} Workspace fixture and its arguments.
 */
function installPresentationWindowMethod(app, restore, method) {
  const key = 'jslab-test-presentation-' + method + '-' + randomUUID();
  restore(() => PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
    'globalThis[' + JSON.stringify(key) + ']?.();', key + '-restored'));
  return { run: withPresentationWindowMethod, args: [key, method] };
}

/**
 * Intercepts delivery after a real window operation completes.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario body.
 * @param {string} key Cleanup key owned by the scenario.
 * @param {string} method Method delivering a window operation result.
 * @param {...*} args Scenario arguments.
 * @returns {Promise<*>}
 */
const withPresentationWindowMethod = async function(assert, run, key, method, ...args) {
  const restore = [];
  const cleanup = () => {
    while(restore.length) restore.pop()();
    delete globalThis[key];
  };
  globalThis[key] = cleanup;
  const observeResult = (target, deliver) => {
    const original = target[method];
    const previous = Object.getOwnPropertyDescriptor(target, method);
    target[method] = async function(...params) {
      return deliver(await original.apply(this, params), ...params);
    };
    restore.push(() => {
      if(previous) Object.defineProperty(target, method, previous);
      else delete target[method];
    });
  };
  // Observe the original managed window at allocation, before startup can set its title.
  const observeTitle = (manager, deliver) => {
    const previous = Object.getOwnPropertyDescriptor(manager, 'open_windows');
    restore.push(() => Object.defineProperty(manager, 'open_windows', previous));
    const windows = new Proxy(previous.value, {
      set(registry, id, child) {
        if(child && typeof child.setTitle === 'function') {
          observeResult(child, (result, title) => deliver(result, id, title));
        }
        return Reflect.set(registry, id, child);
      }
    });
    Object.defineProperty(manager, 'open_windows', { ...previous, value: windows });
  };
  // The browser exposes the renderer through a remote window. Observe the real exporter at the caller boundary.
  const observeImage = (renderer, deliver) => {
    const plotly = renderer.Plotly;
    const observed = new Proxy(Object.create(null), {
      get: (_target, key) => key === 'toImage' ?
        async (...params) => deliver(await plotly.toImage(...params), ...params) : plotly[key]
    });
    return new Proxy(Object.create(null), {
      get: (_target, key) => key === 'Plotly' ? observed : renderer[key]
    });
  };
  try {
    const observe = { setTitle: observeTitle, toImage: observeImage }[method] || observeResult;
    return await run(assert, observe, ...args);
  } finally {
    cleanup();
  }
};

exports.installPresentationPrint = (app, restore) => installPresentationWindowMethod(app, restore, 'printToPdf');
exports.installPresentationTitle = (app, restore) => installPresentationWindowMethod(app, restore, 'setTitle');
exports.installPresentationImage = (app, restore) => installPresentationWindowMethod(app, restore, 'toImage');
exports.installPresentationEditorLocation = (app, restore) => installPresentationWindowMethod(app, restore, 'editorLocation');
exports.installWindowRasterization = installWindowRasterization;
