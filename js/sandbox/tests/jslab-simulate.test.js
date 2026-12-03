/**
 * @file Simulate animation lifecycle tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { setImmediate: afterTurn } = require('node:timers/promises');
const { PRDC_JSLAB_LIB_FIGURES } = require('../figures');
const { PRDC_JSLAB_SANDBOX_SIMULATE } = require('../jslab-simulate');
const tests = new PRDC_JSLAB_TESTS();

/**
 * Creates test fixtures for closing Simulate animation figures.
 */
class PRDC_JSLAB_SIMULATE_TEST_HELPER {

  /**
   * Creates a Simulate scene and a figure with controllable plot readiness.
   * @param {Promise} ready Plot readiness.
   * @returns {Object} Animation and figure handles with scene call counts.
   */
  static createHarness(ready = Promise.resolve()) {
    const controller = new AbortController();
    const jsl = { app_path: '', inter: { execution: { signal: () => controller.signal } } };
    const figures = jsl.inter.figures = new PRDC_JSLAB_LIB_FIGURES(jsl);
    const calls = { dispose: 0, frame: 0 };
    const scene = {
      dispose() { calls.dispose++; },
      frame() { calls.frame++; return []; }
    };
    const plot = { fid: 1, ready, traces: [], updateById() {} };
    const figure = figures.open_figures[1] = { fid: 1, plot, close: () => figures._closedFigure(1) };
    const simulate = new PRDC_JSLAB_SANDBOX_SIMULATE({ jsl, _createSimulateScene: async () => scene });
    simulate._simulateAnimationData = () => ({ length: 2, time: [0, 1] });
    simulate._createSimulateAnimationPlot = () => plot;
    return { simulate, figures, figure, calls, controller, scene };
  }
}

tests.add('Simulate camera dragging redraws the latest pointer position once per frame', async function(assert) {
  const { simulate, figure, scene } = PRDC_JSLAB_SIMULATE_TEST_HELPER.createHarness();
  const frames = new Map(), handlers = new Map(), centers = [];
  let frame_id = 0, release, open = true, redraws = 0;
  const view = {
    requestAnimationFrame(callback) { frames.set(++frame_id, callback); return frame_id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    addEventListener() {}
  };
  figure.dom = { defaultView: view, addEventListener(type, callback) { handlers.set(type, callback); } };
  const camera = { eye: { x: 2, y: 0, z: 0 }, center: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 } };
  const container = { clientHeight: 100, _fullLayout: { scene: { camera, dragmode: 'pan', _scene: {
    camera: { lookAt(_eye, center) { centers.push(center); } }, glplot: { redraw() { redraws++; } }
  } } } };
  figure.context = { plot: { plot_cont: container } };
  simulate.jsl.inter.gui = { animationControls: async () => ({}) };
  await simulate._configureSimulateAnimation(scene, figure, figure.plot, { time: [0, 1] }, {}, () => open,
    callback => { release = callback; });
  const render = () => {
    for(const [id, callback] of frames) {
      frames.delete(id);
      callback();
    }
  };
  const fire = (name, clientX) => handlers.get(name)?.({ target: container, button: 0, pointerId: 1,
    clientX, clientY: 0, preventDefault() {}, stopImmediatePropagation() {} });
  try {
    render();
    fire('pointerdown', 0);
    for(const x of [5, 10, 20]) fire('pointermove', x);
    fire('pointerup', 20);
    assert.equal(redraws, 0);
    assert.equal(frames.size, 1);
    render();
    assert.equal(redraws, 1);
    assert.deepEqual(centers[0], [0, -.8, 0]);

    fire('pointerdown', 0);
    fire('lostpointercapture', 0);
    fire('pointermove', 30);
    assert.equal(frames.size, 0);

    fire('pointerdown', 0);
    fire('pointermove', 30);
    assert.equal(frames.size, 1);
    open = false;
    release();
    assert.equal(frames.size, 0);
    assert.equal(redraws, 1);
  } finally {
    open = false;
    release();
  }
}, { tags: ['unit', 'simulate'] });

tests.add('Simulate requests settle on cleanup during parameter conversion or host execution', async function(assert) {
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const jsl = { cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup };
  let fail_conversion;
  const conversion = new Promise((_resolve, reject) => { fail_conversion = reject; });
  const unsent = PRDC_JSLAB_SANDBOX_SIMULATE._runRequest(jsl, { parameters: {} }, () => conversion,
    () => assert.fail('Retired conversion started a host request'), () => assert.fail('Unsent request reached host cancellation'));
  await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  try {
    assert.equal(await Promise.race([unsent, afterTurn('pending')]), false);
  } finally {
    void unsent.catch(() => {});
    fail_conversion(Error('Late conversion failure'));
  }

  let finish_host;
  const host_response = new Promise(resolve => { finish_host = resolve; });
  const requested = [], cancelled = [];
  const sent = PRDC_JSLAB_SANDBOX_SIMULATE._runRequest(jsl, {}, () => {}, (_options, id) => {
    requested.push(id);
    return host_response;
  }, id => cancelled.push(id));
  await afterTurn();
  await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  try {
    assert.equal(requested.length, 1);
    assert.deepEqual(cancelled, requested);
    assert.equal(await Promise.race([sent, afterTurn('pending')]), false);
    assert.equal(jsl.cleanup_registry.length, 0);
  } finally {
    finish_host({ success: true });
  }
}, { tags: ['unit', 'simulate'] });

tests.add('Simulate accepts a result only in the workspace that owns its live request', async function(assert) {
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const controller = new AbortController();
  const jsl = { cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { execution: { signal: () => controller.signal } } };
  const context = {}, unrelated = {};
  let updates = 0;
  const simulate = new PRDC_JSLAB_SANDBOX_SIMULATE({ jsl, context, setWorkspace: () => { updates++; } });
  const other = new PRDC_JSLAB_SANDBOX_SIMULATE({ jsl: {}, context: unrelated, setWorkspace: () => {} });
  let finish, id;
  const pending = PRDC_JSLAB_SANDBOX_SIMULATE._runRequest(jsl, {}, () => {}, (_options, request_id) => {
    id = request_id;
    return new Promise(resolve => { finish = resolve; });
  }, () => {});
  await afterTurn();
  try {
    const data = { request_id: id, model_name: 'Current', result: { columns: ['time'], rows: [[0], [1]] } };
    assert.equal(other._publishSimulateResult(data), false);
    assert.equal(unrelated.simulation, undefined);
    assert.ok(simulate._publishSimulateResult(data));
    assert.equal(context.simulation.model, 'Current');
    controller.abort();
    assert.equal(simulate._publishSimulateResult({ ...data, model_name: 'Retired' }), false);
    assert.equal(context.simulation.model, 'Current');
    assert.equal(updates, 1);
  } finally {
    await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
    finish({ success: true });
    await pending;
  }
}, { tags: ['unit', 'simulate'] });

tests.add('Simulate does not evaluate a stale binding after its sanitizer becomes ready', async function(assert) {
  const controller = new AbortController();
  const calls = [];
  const jsl = { inter: { execution: { signal: () => controller.signal }, eval: { evalString: value => calls.push(value) } } };
  let load;
  const loading = new Promise(resolve => { load = resolve; });
  const binding = PRDC_JSLAB_SANDBOX_SIMULATE._resolveWorkspaceValue(jsl, 'binding', () => loading);
  controller.abort();
  try {
    assert.equal((await Promise.race([binding, afterTurn({ success: 'pending' })])).success, false);
  } finally {
    load(value => value);
  }
  await afterTurn();
  assert.deepEqual(calls, []);
}, { tags: ['unit', 'simulate'] });

tests.add('a binding received after its Simulate script completes never reads the workspace', async function(assert) {
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const evaluated = [];
  const jsl = { cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup,
    inter: { eval: { evalString: expression => { evaluated.push(expression); return 42; } } } };
  let request_id;
  await PRDC_JSLAB_SANDBOX_SIMULATE._runRequest(jsl, {}, () => {}, async (_options, id) => {
    request_id = id;
    const binding = await PRDC_JSLAB_SANDBOX_SIMULATE._resolveWorkspaceValue(jsl, 'active', () => Number, id);
    assert.deepEqual(binding, { success: true, js_value: 42 });
  }, () => {});
  const retired = await PRDC_JSLAB_SANDBOX_SIMULATE._resolveWorkspaceValue(jsl, 'retired', () => Number, request_id);
  assert.equal(retired.success, false);
  const manual = await PRDC_JSLAB_SANDBOX_SIMULATE._resolveWorkspaceValue(jsl, 'manual', () => Number);
  assert.equal(manual.success, true);
  assert.deepEqual(evaluated, ['(active)', '(manual)']);
}, { tags: ['unit', 'simulate'] });

tests.add('clearing the workspace retires a pending Simulate scene before it opens a figure', async function(assert) {
  const { simulate, controller, scene, calls } = PRDC_JSLAB_SIMULATE_TEST_HELPER.createHarness();
  let completeScene;
  const loading = new Promise(resolve => { completeScene = resolve; });
  simulate._env._createSimulateScene = () => loading;
  simulate._createSimulateAnimationPlot = () => assert.fail('Cancelled scene opened a figure');
  const pending = simulate._openSimulateAnimation();
  controller.abort();
  assert.equal(await Promise.race([pending, afterTurn('pending')]), false);
  completeScene(scene);
  await afterTurn();
  assert.equal(calls.dispose, 1);
}, { tags: ['unit', 'simulate'] });

tests.add('a cancelled Simulate script releases its pending scene and cannot start another', async function(assert) {
  const { PRDC_JSLAB_LIB } = require('../jslab');
  const { simulate, scene, calls, controller } = PRDC_JSLAB_SIMULATE_TEST_HELPER.createHarness();
  const { jsl } = simulate;
  Object.assign(jsl, { cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup });
  let complete, request_id, scene_started = 0, pending;
  simulate._env._createSimulateScene = () => {
    scene_started++;
    return new Promise(resolve => { complete = resolve; });
  };
  simulate._createSimulateAnimationPlot = () => assert.fail('Retired scene opened a figure');
  const script = PRDC_JSLAB_SANDBOX_SIMULATE._runRequest(jsl, {}, () => {}, (_options, id) => {
    request_id = id;
    pending = simulate._openSimulateAnimation({ request_id });
    return pending;
  }, () => {});
  await afterTurn();
  await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  try {
    assert.equal(controller.signal.aborted, false);
    assert.equal(await script, false);
    assert.equal(await Promise.race([pending, afterTurn('pending')]), false);
    const replay = simulate._openSimulateAnimation({ request_id });
    assert.equal(await Promise.race([replay, afterTurn('pending')]), false);
  } finally {
    controller.abort();
    complete(scene);
    await pending;
  }
  await afterTurn();
  assert.equal(calls.dispose, 1);
  assert.equal(scene_started, 1);
}, { tags: ['unit', 'simulate'] });

tests.add('retiring a Simulate request closes its incomplete plot but leaves other figures open', async function(assert) {
  let finishPlot;
  const ready = new Promise(resolve => { finishPlot = resolve; });
  const { simulate, figures, calls } = PRDC_JSLAB_SIMULATE_TEST_HELPER.createHarness(ready);
  const owner = new AbortController();
  const survivor = figures.open_figures[2] = {};
  const pending = simulate._openSimulateAnimation({}, owner.signal);
  await Promise.resolve();
  owner.abort();
  finishPlot();
  assert.equal(await pending, false);
  assert.equal(figures.open_figures[1], undefined);
  assert.equal(figures.open_figures[2], survivor);
  assert.equal(calls.dispose, 1);
}, { tags: ['unit', 'simulate'] });

tests.add('closing the Simulate figure during plot startup releases its scene even without unload', async function(assert) {
  let rejectPlot;
  const ready = new Promise((_resolve, reject) => { rejectPlot = reject; });
  const { simulate, figures, figure, calls } = PRDC_JSLAB_SIMULATE_TEST_HELPER.createHarness(ready);
  figure._rejectClosed = () => rejectPlot(Error('figure closed while loading'));
  const pending = simulate._openSimulateAnimation();
  await Promise.resolve();
  figures._closedFigure(1);
  assert.equal(await pending, false);
  figures._closedFigure(1);
  assert.equal(calls.dispose, 1);
}, { tags: ['unit', 'simulate'] });

tests.add('closing a playing Simulate figure cancels queued camera work and late playback callbacks', async function(assert) {
  const { simulate, figures, figure, calls } = PRDC_JSLAB_SIMULATE_TEST_HELPER.createHarness();
  const view = new EventTarget();
  const scheduled = [], cancelled = [];
  view.requestAnimationFrame = callback => scheduled.push(callback);
  view.cancelAnimationFrame = id => cancelled.push(id);
  figure.dom = { body: {}, defaultView: view };
  let playback;
  simulate.jsl.inter.gui = {
    async animationControls(_fid, options) {
      playback = options.onFrame;
      return {};
    }
  };
  assert.equal(await simulate._openSimulateAnimation({ options: { loop: true } }), 1);
  playback(0);
  assert.equal(calls.frame, 1);
  assert.equal(scheduled.length, 1);
  figures._closedFigure(1);
  scheduled[0]();
  view.dispatchEvent(new Event('resize'));
  playback(1);
  view.dispatchEvent(new Event('beforeunload'));
  assert.deepEqual(cancelled, [1]);
  assert.equal(scheduled.length, 1);
  assert.deepEqual(calls, { dispose: 1, frame: 1 });
}, { tags: ['unit', 'simulate'] });

tests.add('a destroyed Simulate renderer still releases its camera listener and scene', async function(assert) {
  const { simulate, figures, figure, calls } = PRDC_JSLAB_SIMULATE_TEST_HELPER.createHarness();
  const view = new EventTarget();
  const scheduled = [], cancelled = [];
  view.requestAnimationFrame = callback => scheduled.push(callback);
  view.cancelAnimationFrame = id => {
    cancelled.push(id);
    if(id === 1) throw Error('Object has been destroyed');
  };
  const doc = new EventTarget();
  figure.dom = Object.assign(doc, { body: {}, defaultView: view });
  let listener;
  const plot_cont = {
    on(_event, callback) { listener = callback; },
    removeListener(_event, callback) {
      assert.equal(callback, listener);
      listener = undefined;
    }
  };
  figure.context = { plot: { plot_cont } };
  simulate.jsl.inter.gui = { async animationControls() { return {}; } };
  assert.equal(await simulate._openSimulateAnimation({ options: { loop: true } }), 1);
  const click = new Event('click');
  Object.defineProperty(click, 'target', { value: plot_cont });
  for(let i = 0; i < 50; i++) doc.dispatchEvent(click);
  assert.equal(scheduled.length, 2);
  scheduled[1]();
  assert.equal(scheduled.length, 3);
  for(let i = 0; i < 50; i++) doc.dispatchEvent(click);
  assert.equal(scheduled.length, 3);
  figures._closedFigure(1);
  assert.deepEqual(cancelled, [1, 3]);
  assert.equal(listener, undefined);
  for(const frame of scheduled) frame();
  assert.equal(scheduled.length, 3);
  assert.equal(calls.dispose, 1);
}, { tags: ['unit', 'simulate'] });

tests.add('a retained Simulate export snapshot cannot read a disposed rigid scene', async function(assert) {
  const { simulate, figures, figure, scene, calls } = PRDC_JSLAB_SIMULATE_TEST_HELPER.createHarness();
  const batches = [{ id: 'body', x: [1] }];
  scene.rigid = true;
  scene.partFrame = () => {
    assert.equal(calls.dispose, 0, 'Snapshot reached a disposed scene');
    return batches;
  };
  let snapshot;
  figure.dom = { body: {} };
  figure.context = { plot: { initMeshAnimation: callback => { snapshot = callback; return true; } } };
  simulate.jsl.inter.gui = { async animationControls() { return {}; } };
  assert.equal(await simulate._openSimulateAnimation(), 1);
  try {
    assert.equal(snapshot(), batches);
  } finally {
    figures._closedFigure(1);
  }
  assert.equal(calls.dispose, 1);
  assert.deepEqual(snapshot(), []);
}, { tags: ['unit', 'simulate'] });

exports.MODULE_TESTS = tests;
