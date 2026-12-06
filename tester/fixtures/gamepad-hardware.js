/**
 * @file Isolated gamepad input for real Electron and Web runtime scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/**
 * Supplies samples at the host Gamepad API while leaving JSLAB's controller and timers live.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers cleanup.
 * @returns {Promise<Object>} Workspace fixture and its request channel.
 */
async function installGamepadHardware(app, restore) {
  const renderer = globalThis.gui_desktop?.sandbox || app.main;
  const key = 'jslab-test-gamepad-' + randomUUID();
  restore(async () => {
    try {
      await PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
        'globalThis[' + JSON.stringify(key + '-workspace') + ']?.();', key + '-restored');
    } finally {
      await renderer.evaluate(key => globalThis[key]?.(), key);
    }
  });
  await renderer.evaluate(key => {
    const nav = globalThis.navigator || Object.getOwnPropertyDescriptor(jsl.inter.env, 'navigator').value;
    const original = Object.getOwnPropertyDescriptor(nav, 'getGamepads');
    const native_read = nav.getGamepads.bind(nav);
    const token = Symbol.for('jslab.gui.gamepadHardware');
    // The desktop runtime retains the bound method across consecutive scenarios.
    const router = globalThis[token] ||= {
      read() { return router.active ? router.active() : native_read(); }
    };
    const channel = new BroadcastChannel(key);
    const samples = Object.create(null);
    let pads = [], replacement, failure, reads = 0;
    const prepare = values => values.map(value => {
      if(value === null) return null;
      const { id, connected, axes = [], index = 0 } = value;
      return {
        id, connected, index, buttons: [],
        get axes() {
          samples[id] = (samples[id] || 0) + 1;
          return axes;
        },
        toJSON() { return { id, connected, index, axes: this.axes, buttons: [] }; }
      };
    });
    const activate = () => {
      reads++;
      if(failure) {
        const error = failure;
        failure = undefined;
        throw error;
      }
      const current = pads;
      if(replacement) {
        pads = replacement;
        replacement = undefined;
      }
      return current;
    };
    globalThis[key] = () => {
      if(router.active === activate) router.active = undefined;
      if(original) Object.defineProperty(nav, 'getGamepads', original);
      else delete nav.getGamepads;
      channel.close();
      delete globalThis[key];
    };
    router.active = activate;
    Object.defineProperty(nav, 'getGamepads', { configurable: true, value: router.read });
    channel.onmessage = ({ data }) => {
      const { id, action, values, next, event } = data || {};
      if(!id) return;
      try {
        if(action === 'publish') {
          pads = prepare(values);
          replacement = next && prepare(next);
          if(event) {
            const window = globalThis.jslab_web?.worker_debugger?.remote?.roots?.window || globalThis.window;
            const signal = new window.Event(event);
            Object.defineProperty(signal, 'gamepad', { value: pads.find(Boolean) });
            window.dispatchEvent(signal);
          }
        } else if(action === 'fail') {
          failure = Error(values);
        } else if(action !== 'stats') {
          throw Error('Unknown gamepad hardware action');
        }
        channel.postMessage({ id, stats: { reads, samples } });
      } catch(error) {
        channel.postMessage({ id, error: error.message });
      }
    };
  }, key);
  return { run: withGamepadHardware, args: [key] };
}

/**
 * Publishes gamepad samples from a real Command Window scenario.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario body.
 * @param {string} key Isolated host channel name.
 * @returns {Promise<void>} Scenario completion.
 */
const withGamepadHardware = async function(assert, run, key) {
  const channel = new BroadcastChannel(key);
  const replies = new Map();
  const restore = [];
  const cleanup = () => {
    while(restore.length) restore.pop()();
    channel.close();
    delete globalThis[key + '-workspace'];
  };
  globalThis[key + '-workspace'] = cleanup;
  const observe = (target, name, report) => {
    const descriptor = Object.getOwnPropertyDescriptor(target, name);
    const operation = target[name];
    const reset = () => descriptor ? Object.defineProperty(target, name, descriptor) : Reflect.deleteProperty(target, name);
    restore.push(reset);
    Object.defineProperty(target, name, {
      ...(descriptor || { configurable: true, writable: true }),
      value: function(...args) {
        return report.call(this, () => Reflect.apply(operation, this, args), ...args);
      }
    });
    return reset;
  };
  const failCleanup = (gamepad, boundary) => {
    const fail = proceed => {
      proceed();
      undo();
      throw Error('Gamepad test ' + boundary + ' cleanup failed');
    };
    let undo;
    if(boundary === 'timer') {
      const request_id = gamepad.read_gamepad_loop;
      undo = observe(jsl, '_clearInterval', (proceed, id) => id === request_id ? fail(proceed) : proceed());
    } else if(gamepad._release_gamepad_listener) {
      undo = observe(gamepad, '_release_gamepad_listener', fail);
    } else {
      undo = observe(jsl.context, 'removeEventListener', (proceed, type, callback) =>
        type === 'gamepadconnected' && callback === gamepad._checkGamepadFun ? fail(proceed) : proceed());
    }
  };
  let sequence = 0;
  channel.onmessage = event => replies.set(event.data.id, event.data);
  const send = async (action, values, event, next) => {
    const id = ++sequence;
    channel.postMessage({ id, action, values, event, next });
    const response = await assert.waitFor(() => replies.get(id), 'the gamepad hardware to acknowledge ' + action);
    replies.delete(id);
    if(response.error) throw Error(response.error);
    return response.stats;
  };
  try {
    await run(assert, {
      publish: (values, event, next) => send('publish', values, event, next),
      failNext: message => send('fail', message),
      stats: () => send('stats'),
      observe,
      failCleanup
    });
  } finally {
    cleanup();
  }
};

/**
 * Adds a Command Window scenario that uses the shared gamepad fixture.
 * @param {Object} tests Suite receiving the scenario.
 * @param {string} name Scenario name.
 * @param {Function} fun Workspace assertions.
 * @param {Object} [options] Expected diagnostics.
 */
function addGamepadHardwareTest(tests, name, fun, options = {}) {
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun, workspace_fixture: fixtures['gamepad-hardware'], timeout_ms: 20000
  }, assert), { tags: ['gui', 'device', 'gamepad'], gui_overrides: ['gamepad-hardware'], timeout_ms: 25000, ...options });
}

exports.installGamepadHardware = installGamepadHardware;
exports.addGamepadHardwareTest = addGamepadHardwareTest;
