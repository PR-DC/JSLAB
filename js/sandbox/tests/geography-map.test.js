/**
 * @file JSLAB geography map submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for geography map test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_TEST_HELPER {

  /**
   * Creates map harness.
   * @param {*} tileset Tileset.
   * @returns {Object}
   */
  static createMapHarness(tileset) {
    var jsl = {
      inter: {
        format: {
          hasKey: function(obj, key) {
            return Object.prototype.hasOwnProperty.call(obj, key);
          }
        }
      }
    };
    var map = new PRDC_JSLAB_GEOGRAPHY_MAP(jsl, tileset);
    return { map };
  }
}


const { PRDC_JSLAB_GEOGRAPHY_MAP } = require('../geography-map');
const { PRDC_JSLAB_LIB_WINDOWS } = require('../windows');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('constructor resolves known tile source and keeps custom URL', function(assert) {
  var known = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_TEST_HELPER.createMapHarness('OpenStreetMap').map;
  var custom = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_TEST_HELPER.createMapHarness('https://tiles/{z}/{x}/{y}.png').map;
  assert.ok(String(known.tileset_url).includes('openstreetmap.org'));
  assert.equal(custom.tileset_url, 'https://tiles/{z}/{x}/{y}.png');
}, { tags: ['unit', 'geography-map'] });

tests.add('setCenter/setZoom update state and delegate to leaflet object when ready', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_TEST_HELPER.createMapHarness('OpenStreetMap');
  var records = {};
  harness.map.ready = true;
  harness.map.context = {
    map_view: {
      setLeafletView(latlon, zoom) { records.view = [latlon, zoom]; },
      setLeafletZoom(zoom) { records.zoom = zoom; }
    }
  };

  harness.map.setCenter(44.1, 20.2);
  harness.map.setZoom(9);

  assert.deepEqual(records.view[0], [44.1, 20.2]);
  assert.equal(records.view[1], 12);
  assert.equal(records.zoom, 9);
  assert.equal(harness.map.lat, 44.1);
  assert.equal(harness.map.lon, 20.2);
  assert.equal(harness.map.zoom, 9);
}, { tags: ['unit', 'geography-map'] });

tests.add('addMarker returns marker object and marker methods call leaflet APIs', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_TEST_HELPER.createMapHarness('OpenStreetMap');
  var records = {};
  harness.map.ready = true;
  const leaflet_marker = {};
  harness.map.context = {
    map_view: {
      addLeafletMarker(latlon) {
        records.created_at = latlon;
        return leaflet_marker;
      },
      setLeafletMarkerIcon(marker, options, markup) {
        assert.equal(marker, leaflet_marker);
        records.icon = { options, markup };
      },
      setLeafletMarkerPosition(marker, position) {
        assert.equal(marker, leaflet_marker);
        records.position = position;
      },
      setLeafletMarkerRotation(marker, rotation) {
        assert.equal(marker, leaflet_marker);
        records.rotation = rotation;
      }
    }
  };

  var marker = harness.map.addMarker(45, 21);
  marker.setIcon({ iconUrl: '/a.png' });
  assert.deepEqual(records.icon, { options: { iconUrl: '/a.png' }, markup: false });
  marker.setDivIcon({ html: '<b>x</b>' });
  marker.setPosition(46, 22);
  marker.setRotation(33);

  assert.deepEqual(records.created_at, [45, 21]);
  assert.deepEqual(records.icon, { options: { html: '<b>x</b>' }, markup: true });
  assert.deepEqual(records.position, [46, 22]);
  assert.equal(records.rotation, 33);
  harness.map.ready = false;
  assert.equal(harness.map.addMarker(0, 0), null);
  marker.setPosition(47, 23);
  assert.deepEqual(records.position, [46, 22]);
  harness.map.ready = true;
  harness.map._view_token = Symbol();
  marker.setRotation(90);
  assert.equal(records.rotation, 33);
  harness.map.context.map_view.addLeafletMarker = () => null;
  assert.equal(harness.map.addMarker(0, 0), null);
}, { tags: ['unit', 'geography-map'] });

tests.add('a Leaflet map shares pending initialization and reopens after its view closes', async function(assert) {
  const { map } = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_TEST_HELPER.createMapHarness('OpenStreetMap');
  const windows = map.jsl.inter.windows = {
    open_windows: {},
    count: 0,
    openWindow() {
      const wid = ++this.count;
      const closed = new AbortController();
      this.open_windows[wid] = { ready, context, _closedSignal: () => closed.signal, close: () => closed.abort() };
      return wid;
    },
    _isWindowCurrent(wid, win) { return this.open_windows[wid] === win; },
    closeWindow(wid) {
      const win = this.open_windows[wid];
      delete this.open_windows[wid];
      win.close();
    },
    _requireCurrentWindow(wid, win) { assert.equal(this.open_windows[wid], win); },
    _waitForWindowResource(_win, start) { return start(); },
    async _waitForWindowCondition(_wid, condition) { assert.ok(condition()); }
  };
  let show;
  const ready = new Promise(resolve => { show = resolve; });
  let views = 0;
  const marker_updates = [];
  const context = {
    document: { getElementById: () => ({}) },
    L: {},
    map_view: {
      createLeaflet: () => { views++; return {}; },
      addLeafletMarker: () => ({ view: views }),
      setLeafletMarkerPosition: marker => marker_updates.push(marker.view),
      setLeafletMarkerRotation: marker => marker_updates.push(marker.view),
      setLeafletMarkerIcon: marker => marker_updates.push(marker.view)
    }
  };
  const first = map.createWindow();
  const second = map.createWindow();
  show();
  await Promise.all([first, second]);
  assert.equal(windows.count, 1);
  assert.equal(views, 1);
  await map.createWindow();
  assert.equal(windows.count, 1);
  const old_marker = map.addMarker(40, 20);
  windows.closeWindow(1);
  const createView = context.map_view.createLeaflet;
  context.map_view.createLeaflet = () => { throw Error('Leaflet constructor failed'); };
  await assert.rejects(map.createWindow(), /Leaflet constructor failed/);
  assert.equal(Object.hasOwn(windows.open_windows, 2), false);
  context.map_view.createLeaflet = createView;
  await map.createWindow();
  assert.equal(windows.count, 3);
  assert.equal(views, 2);

  old_marker.setPosition(41, 21);
  old_marker.setRotation(30);
  old_marker.setIcon({});
  old_marker.setDivIcon({});
  assert.deepEqual(marker_updates, []);
  const current_marker = map.addMarker(40, 20);
  current_marker.setPosition(42, 22);
  current_marker.setRotation(45);
  current_marker.setDivIcon({});
  assert.deepEqual(marker_updates, [2, 2, 2]);
}, { tags: ['unit', 'geography-map'] });

tests.add('workspace clear retires a Leaflet window before its document is ready', async function(assert) {
  const { map } = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_MAP_TEST_HELPER.createMapHarness('OpenStreetMap');
  const { jsl } = map;
  const workspace = new AbortController();
  const closed = new AbortController();
  jsl.inter.execution = { signal: () => workspace.signal };
  jsl.inter.lang = { string: String };
  jsl.awaitResource = promise => promise;
  const windows = jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  let finish_load;
  windows.openWindow = () => 1;
  windows.open_windows[1] = {
    ready: new Promise(resolve => { finish_load = resolve; }),
    _closedSignal: () => closed.signal,
    _rejectClosed: () => closed.abort(),
    onClosed() {},
    get context() { assert.fail('A retired map read the renderer context'); },
    close: () => windows._closedWindow(1)
  };
  const opening = map.createWindow();
  workspace.abort();
  const afterTurn = require('node:timers/promises').setImmediate;
  const settled = opening.then(() => 'opened', error => error.name);
  assert.equal(await Promise.race([settled, afterTurn('pending')]), 'JslabInterrupted');
  assert.equal(closed.signal.aborted, true);
  assert.equal(map.ready, false);
  finish_load();
  await afterTurn();
}, { tags: ['unit', 'geography-map'] });

exports.MODULE_TESTS = tests;
