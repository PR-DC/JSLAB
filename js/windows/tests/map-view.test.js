/**
 * @file Map renderer cleanup regressions
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const source = fs.readFileSync(path.join(__dirname, '../map-view.js'), 'utf8');
const tests = new PRDC_JSLAB_TESTS();

tests.add('a Leaflet map is owned as soon as it is allocated, even if tile setup fails', function(assert) {
  const listeners = new Map();
  let unload, removals = 0;
  const map = {
    once(_type, callback) { unload = callback; },
    setView() {},
    remove() { removals++; unload(); }
  };
  const renderer = vm.createContext({
    addEventListener: (type, callback) => listeners.set(type, callback),
    L: { map: () => map, tileLayer: () => ({ addTo() { throw Error('tile setup failed'); } }) }
  });
  vm.runInContext(source, renderer);
  assert.throws(() => renderer.map_view.createLeaflet({}, [0, 0], 1, 'local'), /tile setup failed/);
  renderer.__JSLAB_RENDERER_CLOSE__();
  listeners.get('beforeunload')();
  assert.equal(removals, 1);
  assert.equal(renderer.map_view.createLeaflet({}, [0, 0], 1, 'local'), false);
}, { tags: ['unit', 'windows', 'geography'] });

tests.add('a Cesium viewer is destroyed once and a closed renderer refuses new allocations', function(assert) {
  const listeners = new Map();
  let allocations = 0, destroys = 0;
  const viewer = { isDestroyed: () => destroys > 0, destroy() { destroys++; } };
  const renderer = vm.createContext({
    addEventListener: (type, callback) => listeners.set(type, callback),
    Cesium: { Viewer: function() { allocations++; return viewer; } }
  });
  vm.runInContext(source, renderer);
  assert.equal(renderer.map_view.createCesium({}, {}), viewer);
  assert.equal(renderer.map_view.createCesium({}, {}), false);
  listeners.get('beforeunload')();
  renderer.__JSLAB_RENDERER_CLOSE__();
  assert.equal(renderer.map_view.createCesium({}, {}), false);
  assert.equal(allocations, 1);
  assert.equal(destroys, 1);
}, { tags: ['unit', 'windows', 'geography'] });

tests.add('Cesium entity flights ignore late failures after replacement, removal or close', async function(assert) {
  const failures = [];
  const flights = [];
  let cancelled = 0, removed = 0;
  const viewer = {
    isDestroyed: () => false,
    destroy() {},
    camera: { cancelFlight() { cancelled++; } },
    entities: { contains: target => target === 'removed entity', removeAll() { removed++; } },
    zoomTo: () => Promise.resolve(false),
    flyTo(target) {
      return new Promise((_resolve, reject) => flights.push({ target, reject }));
    }
  };
  const renderer = vm.createContext({
    addEventListener() {},
    Cesium: { Viewer: function() { return viewer; } },
    console: { error: error => failures.push(error.message) }
  });
  vm.runInContext(source, renderer);
  renderer.map_view.createCesium({}, {});
  renderer.map_view.flyToCesium(null);
  assert.equal(renderer.map_view.flyToCesium('current'), undefined);
  flights[0].reject(Error('Live flight failed'));
  await new Promise(setImmediate);
  assert.deepEqual(failures, ['Live flight failed']);
  renderer.map_view.flyToCesium('superseded');
  renderer.map_view.flyToCesium('replacement');
  flights[1].reject(Error('Superseded flight failed'));
  await new Promise(setImmediate);
  assert.deepEqual(failures, ['Live flight failed']);
  flights[2].reject(Error('Replacement flight failed'));
  await new Promise(setImmediate);
  assert.deepEqual(failures, ['Live flight failed', 'Replacement flight failed']);
  renderer.map_view.flyToCesium('removed entity');
  const before_remove = cancelled;
  renderer.map_view.removeAllCesiumEntities();
  flights[3].reject(Error('Removed entity flight failed'));
  await new Promise(setImmediate);
  assert.equal(removed, 1);
  assert.equal(cancelled, before_remove + 1);
  assert.deepEqual(failures, ['Live flight failed', 'Replacement flight failed']);
  assert.equal(renderer.map_view.flyToCesium('retired'), undefined);
  const before_external = cancelled;
  renderer.map_view.removeAllCesiumEntities();
  assert.equal(cancelled, before_external);
  renderer.__JSLAB_RENDERER_CLOSE__();
  flights[4].reject(Error('Viewer has been destroyed'));
  renderer.map_view.flyToCesium('closed');
  await new Promise(setImmediate);
  assert.deepEqual(flights.map(flight => flight.target), ['current', 'superseded', 'replacement', 'removed entity', 'retired']);
  assert.deepEqual(failures, ['Live flight failed', 'Replacement flight failed']);
}, { tags: ['unit', 'windows', 'geography'] });

tests.add('Cesium close destroys the viewer even if cancelling its camera flight throws', async function(assert) {
  let destroys = 0, rejectFlight;
  const failure = Error('Camera cancellation failed');
  const reports = [];
  const viewer = {
    isDestroyed: () => destroys > 0,
    destroy() { destroys++; },
    camera: { cancelFlight() { throw failure; } },
    flyTo: () => new Promise((_resolve, reject) => { rejectFlight = reject; })
  };
  const renderer = vm.createContext({
    addEventListener() {},
    Cesium: { Viewer: function() { return viewer; } },
    console: { error: error => reports.push(error) }
  });
  vm.runInContext(source, renderer);
  renderer.map_view.createCesium({}, {});
  renderer.map_view.flyToCesium('target');
  assert.throws(() => renderer.__JSLAB_RENDERER_CLOSE__(), /Camera cancellation failed/);
  assert.equal(destroys, 1);
  assert.equal(renderer.map_view._cesium_flight, undefined);
  renderer.__JSLAB_RENDERER_CLOSE__();
  assert.equal(destroys, 1);
  rejectFlight(Error('Late flight failure'));
  await new Promise(setImmediate);
  assert.deepEqual(reports, []);
}, { tags: ['unit', 'windows', 'geography'] });

tests.add('Cesium camera and entity updates stop as soon as their viewer is destroyed', function(assert) {
  const calls = [];
  let canceled = 0;
  let destroyed = false;
  const viewer = {
    isDestroyed: () => destroyed,
    destroy() { destroyed = true; },
    camera: {
      cancelFlight: () => { canceled++; },
      setView: options => calls.push(options),
      flyTo: () => assert.fail('An immediate camera update started a flight')
    },
    entities: { add: data => data, removeAll: () => calls.push('removed') }
  };
  const renderer = vm.createContext({
    addEventListener() {},
    Cesium: {
      Viewer: function() { return viewer; },
      Cartesian3: { fromDegrees: (lon, lat, height) => ({ lon, lat, height }) },
      Math: { toRadians: degrees => degrees * Math.PI / 180 }
    }
  });
  vm.runInContext(source, renderer);
  const map = renderer.map_view;
  const entity = { id: 'test' };
  map.createCesium({}, {});
  map.setCesiumView(10, 20, 300, 90, -45);
  assert.equal(calls[0].destination.lon, 20);
  assert.equal(calls[0].destination.lat, 10);
  assert.equal(calls[0].destination.height, 300);
  assert.equal(calls[0].orientation.heading, Math.PI / 2);
  assert.equal(calls[0].orientation.pitch, -Math.PI / 4);
  map.setCesiumView(11, 21, 310, 92, -43);
  assert.equal(calls[1].destination.lat, 11);
  assert.equal(calls[1].destination.height, 310);
  assert.equal(map.addCesiumEntity(entity), entity);
  map.removeAllCesiumEntities();

  viewer.destroy();
  map.setCesiumView(0, 0, 0, 0, 0);
  assert.equal(map.addCesiumEntity(entity), null);
  map.removeAllCesiumEntities();
  renderer.__JSLAB_RENDERER_CLOSE__();
  map.setCesiumView(0, 0, 0, 0, 0);
  assert.equal(map.addCesiumEntity(entity), null);
  map.removeAllCesiumEntities();
  assert.equal(calls.length, 3);
  assert.equal(calls[2], 'removed');
  assert.equal(canceled, 2);
}, { tags: ['unit', 'windows', 'geography'] });

exports.MODULE_TESTS = tests;
