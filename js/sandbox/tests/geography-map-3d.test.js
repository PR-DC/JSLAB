/**
 * @file JSLAB geography map 3D submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for geography map 3d test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_3D_TEST_HELPER {

  /**
   * Creates map3 dharness.
   * @returns {Object}
   */
  static createMap3DHarness() {
    var jsl = {
      inter: {
        format: {
          hasKey: function(obj, key) {
            return Object.prototype.hasOwnProperty.call(obj, key);
          }
        }
      }
    };
    var map_3d = new PRDC_JSLAB_GEOGRAPHY_MAP_3D(jsl, 'TOKEN');
    return { map_3d };
  }
}


const { PRDC_JSLAB_GEOGRAPHY_MAP_3D } = require('../geography-map-3d');
const { PRDC_JSLAB_LIB_WINDOWS } = require('../windows');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('setView updates camera state and forwards changes only when ready', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_3D_TEST_HELPER.createMap3DHarness();
  var records = {};
  harness.map_3d.context = {
    map_view: { setCesiumView: (...args) => { records.camera = args; } }
  };

  harness.map_3d.setView(40, 20, 100);
  assert.equal(harness.map_3d.latitude, 40);
  assert.equal(records.camera, undefined);
  harness.map_3d.ready = true;
  harness.map_3d.setView(44.8, 20.4, 1200, 90, -20);
  assert.equal(harness.map_3d.latitude, 44.8);
  assert.equal(harness.map_3d.longitude, 20.4);
  assert.equal(harness.map_3d.height, 1200);
  assert.deepEqual(records.camera, [44.8, 20.4, 1200, 90, -20]);
}, { tags: ['unit', 'geography-map-3d'] });

tests.add('globe initialization applies only the latest requested camera position', async function(assert) {
  const { map_3d } = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_3D_TEST_HELPER.createMap3DHarness();
  const positions = [];
  let resolve_terrain, terrain_started;
  const pending = new Promise(resolve => { terrain_started = resolve; });
  const terrain = new Promise(resolve => { resolve_terrain = resolve; });
  const closed = new AbortController();
  const win = { ready: Promise.resolve(), _closedSignal: () => closed.signal, context: {
    document: { getElementById: () => ({}) },
    Cesium: { Ion: {}, CesiumTerrainProvider: { fromIonAssetId: () => { terrain_started(); return terrain; } } },
    map_view: { createCesium: () => ({}), setCesiumView: (...camera) => positions.push(camera) }
  } };
  map_3d.jsl.inter.windows = {
    openWindow: () => 1, open_windows: { 1: win }, _requireCurrentWindow() {},
    _isWindowCurrent: () => true, _waitForWindowCondition: (_wid, condition) => assert.ok(condition()),
    _waitForWindowResource: (_win, start) => start()
  };
  const opening = map_3d.createWindow();
  await pending;
  map_3d.setView(41, 21, 100);
  map_3d.setView(42, 22, 200, 30, -40);
  assert.deepEqual(positions, []);
  resolve_terrain({});
  await opening;
  assert.equal(map_3d.ready, true);
  assert.deepEqual(positions, [[42, 22, 200, 30, -40]]);
  closed.abort();
  assert.equal(map_3d.ready, false);
  assert.equal(map_3d.viewer, null);
}, { tags: ['unit', 'geography-map-3d'] });

tests.add('entity helpers add, remove and fly to wrapped entities', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_3D_TEST_HELPER.createMap3DHarness();
  var records = {};
  harness.map_3d.ready = true;
  harness.map_3d.context = {
    map_view: {
      addCesiumEntity(data) {
        records.entity_data = data;
        return { id: data.label };
      },
      removeAllCesiumEntities() {
        records.removed = true;
      },
      flyToCesium: entity => { records.fly_to = entity; }
    }
  };

  var wrapped = harness.map_3d.addEntity({ label: 'A' });
  wrapped.flyTo();
  harness.map_3d.flyTo(wrapped);
  harness.map_3d.removeAllEntities();

  assert.equal(records.entity_data.label, 'A');
  assert.equal(records.fly_to.id, 'A');
  assert.equal(records.removed, true);
  const replacement = harness.map_3d.addEntity({ label: 'B' });
  replacement.flyTo();
  wrapped.flyTo();
  assert.equal(records.fly_to.id, 'B');
  delete records.fly_to;
  harness.map_3d.ready = false;
  assert.equal(harness.map_3d.addEntity({ label: 'closed' }), null);
  wrapped.flyTo();
  assert.equal(records.fly_to, undefined);
  harness.map_3d.ready = true;
  harness.map_3d._view_token = Symbol();
  wrapped.flyTo();
  harness.map_3d.flyTo(wrapped);
  assert.equal(records.fly_to, undefined);
  harness.map_3d.flyTo({ entity: { id: 'current' } });
  assert.equal(records.fly_to.id, 'current');
  harness.map_3d.context.map_view.addCesiumEntity = () => null;
  assert.equal(harness.map_3d.addEntity({ label: 'renderer closed' }), null);
}, { tags: ['unit', 'geography-map-3d'] });

for(const [name, clear_workspace] of [
  ['Closing the globe', false], ['Clearing the workspace', true]
]) {
  tests.add(name + ' while terrain is pending prevents late viewer initialization', async function(assert) {
    const { map_3d } = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_3D_TEST_HELPER.createMap3DHarness();
    const { jsl } = map_3d;
    const workspace = new AbortController();
    jsl.inter.execution = { signal: () => workspace.signal };
    jsl.inter.lang = { string: id => 'message-' + id };
    const deadlines = new Map();
    jsl._setTimeout = (callback, delay) => {
      deadlines.set(callback, delay);
      return callback;
    };
    jsl._clearTimeout = callback => deadlines.delete(callback);
    jsl.awaitResource = promise => promise;
    jsl.addForCleanup = () => () => {};
    let resolve_terrain, request_terrain;
    let terrain_requests = 0;
    const requested = new Promise(resolve => { request_terrain = resolve; });
    let viewer_creations = 0;
    const close = new AbortController();
    const win = {
      ready: Promise.resolve(),
      _closedSignal: () => close.signal,
      _rejectClosed: () => close.abort(),
      onClosed() {},
      context: {
        document: { getElementById: () => ({}) },
        map_view: { createCesium() { viewer_creations++; } },
        Cesium: {
          Ion: {},
          CesiumTerrainProvider: {
            fromIonAssetId() {
              terrain_requests++;
              request_terrain();
              return new Promise(resolve => { resolve_terrain = resolve; });
            }
          }
        }
      }
    };
    const windows = jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
    windows.openWindow = () => 1;
    win.close = () => windows._closedWindow(1);
    windows.open_windows[1] = win;
    const expected = clear_workspace ? /Execution interrupted/ : /message-785/;
    const failed = assert.rejects(map_3d.createWindow(), expected);
    const also_failed = assert.rejects(map_3d.createWindow(), expected);
    await requested;
    assert.deepEqual([...deadlines.values()], [15000]);
    if(clear_workspace) workspace.abort();
    else windows._closedWindow(1);
    await Promise.all([failed, also_failed]);
    assert.equal(deadlines.size, 0);
    assert.equal(close.signal.aborted, true);
    resolve_terrain({});
    await Promise.resolve();
    assert.equal(terrain_requests, 1);
    assert.equal(map_3d.ready, false);
    assert.equal(viewer_creations, 0);
  }, { tags: ['unit', 'geography-map-3d'] });
}

exports.MODULE_TESTS = tests;
