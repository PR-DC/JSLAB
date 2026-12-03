/**
 * @file JSLAB geography submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for geography test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_TEST_HELPER {

  /**
   * Creates geography harness.
   * @returns {Object}
   */
  static createGeographyHarness() {
    var jsl = {
      inter: {
        format: {
          isUndefined: function(value) {
            return typeof value === 'undefined';
          },
          normalizeAngle: function(angle) {
            var out = angle % 360;
            if(out < 0) {
              out += 360;
            }
            return out;
          }
        },
        env: {
          egm96: {
            egm96ToEllipsoid: function(lat, lon, h) {
              return h + lat * 0 + lon * 0 + 10;
            },
            ellipsoidToEgm96: function(lat, lon, h) {
              return h + lat * 0 + lon * 0 - 10;
            }
          }
        },
        lang: {
          currentString: function(id) {
            return 'LANG_' + id;
          }
        }
      }
    };

    var geography = new PRDC_JSLAB_LIB_GEOGRAPHY(jsl);
    return { geography, jsl };
  }
}


const { PRDC_JSLAB_LIB_GEOGRAPHY } = require('../geography');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('calculateTilesBoundingBox returns expected world bounds at zoom 0', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_TEST_HELPER.createGeographyHarness();
  var out = harness.geography.calculateTilesBoundingBox([{ x: 0, y: 0, z: 0 }]);

  assert.approx(out.center[0], 0, 1e-9);
  assert.approx(out.center[1], 0, 1e-9);
  assert.approx(out.bounds[0][0], -85.0511287798, 1e-6);
  assert.approx(out.bounds[1][0], 85.0511287798, 1e-6);
  assert.approx(out.bounds[0][1], -180, 1e-9);
  assert.approx(out.bounds[1][1], 180, 1e-9);
}, { tags: ['unit', 'geography'] });

if(globalThis.jsl?.inter.env.Cesium) {
  tests.add('local heading and pitch distinguish close positions from coincident positions', function(assert) {
    const { geography, env: { Cesium } } = globalThis.jsl.inter;
    const { Cartesian3, Matrix4, Transforms } = Cesium;
    const origin = Cartesian3.fromDegrees(22, 44, 150);
    const frame = Transforms.eastNorthUpToFixedFrame(origin);
    const target = Matrix4.multiplyByPoint(frame, new Cartesian3(1e-7, 2e-7, 3e-7), new Cartesian3());
    const displacement = Cartesian3.subtract(target, origin, new Cartesian3());
    const project = column => displacement.x * frame[column * 4] +
      displacement.y * frame[column * 4 + 1] + displacement.z * frame[column * 4 + 2];
    const east = project(0), north = project(1), up = project(2);
    const angles = geography.computeHeadingPitchFromTo(origin, target);
    assert.approx(angles.heading, Math.atan2(east, north), 1e-12);
    assert.approx(angles.pitch, Math.atan2(up, Math.hypot(east, north)), 1e-12);

    const coincident = geography.computeHeadingPitchFromTo(origin, Cartesian3.clone(origin));
    assert.ok(Number.isNaN(coincident.heading));
    assert.ok(Number.isNaN(coincident.pitch));

    const raised = geography.latLonAltTransform(0, 0, 150, 0, 0, 20);
    assert.approx(raised.lat, 0, 1e-12);
    assert.approx(raised.lon, 0, 1e-12);
    assert.approx(raised.height, 170, 1e-8);
  }, { tags: ['unit', 'geography'] });
}

tests.add('offset and distance functions are internally consistent', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_TEST_HELPER.createGeographyHarness();
  var start = [44.8, 20.4];
  var moved_north = harness.geography.offsetLatLon(start[0], start[1], 1000, 0);
  var moved_east_north = harness.geography.offsetLatLonEastNorth(start[0], start[1], 500, 500);

  var dist_north = harness.geography.latLonDistance(start[0], start[1], moved_north[0], moved_north[1]);
  var dist_east_north = harness.geography.latLonDistance(start[0], start[1], moved_east_north[0], moved_east_north[1]);

  assert.approx(dist_north, 1000, 2.5);
  assert.approx(dist_east_north, Math.sqrt(500 * 500 + 500 * 500), 2.5);
}, { tags: ['unit', 'geography'] });

tests.add('offsetLatLon returns finite coordinates at the geographic poles', function(assert) {
  const { geography } = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_TEST_HELPER.createGeographyHarness();
  const distance = (90 - 0.015) * Math.PI / 180 * 6371000;
  for(const [start, bearing, pole] of [[0.015, 0, 90], [-0.015, 180, -90]]) {
    const [latitude, longitude] = geography.offsetLatLon(start, 20, distance, bearing);
    assert.approx(latitude, pole, 1e-6);
    assert.ok(Number.isFinite(longitude));
  }
}, { tags: ['unit', 'geography'] });

tests.add('great-circle distances stay finite for nearly antipodal positions', function(assert) {
  const { geography } = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_TEST_HELPER.createGeographyHarness();
  const distance = geography.latLonDistance(-74.6578, -5, 74.65779998, 175.00000007);
  assert.ok(Number.isFinite(distance));
  assert.approx(distance, Math.PI * 6371000, 0.2);
  assert.approx(geography.latLonDistance(0, 179.99, 0, -179.99), 0.02 * Math.PI / 180 * 6371000, 1e-6);
});

tests.add('latLonAltDistance and checkNewLatLon handle edge conditions', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_TEST_HELPER.createGeographyHarness();
  var d3 = harness.geography.latLonAltDistance(0, 0, 100, 0, 0, 50);
  assert.approx(d3, 50, 1e-9);

  assert.equal(harness.geography.checkNewLatLon({}), false);
  assert.equal(harness.geography.checkNewLatLon({ value: [1, 2] }), true);
  assert.equal(
    harness.geography.checkNewLatLon({ value: [1, 2], last_value: [1, 2] }),
    false
  );
  assert.equal(
    harness.geography.checkNewLatLon({ value: [1, 3], last_value: [1, 2] }),
    true
  );
  assert.equal(harness.geography.checkNewLatLon({ value: [NaN, NaN], last_value: [NaN, NaN] }), false);
  assert.equal(harness.geography.checkNewLatLon({ value: [NaN, 3], last_value: [NaN, 2] }), true);
  assert.equal(harness.geography.checkNewLatLon({ value: [1, 2], last_value: [NaN, 2] }), true);
}, { tags: ['unit', 'geography'] });

tests.add('MSL and ellipsoid conversion wrappers support scalar and array inputs', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_TEST_HELPER.createGeographyHarness();
  var scalar = harness.geography.mslToEllipsoidAlt(44, 20, 100);
  var arr = harness.geography.ellipsoidToMslAlt([44, 45], [20, 21], [110, 120]);

  assert.equal(scalar, 110);
  assert.deepEqual(arr, [100, 110]);
}, { tags: ['unit', 'geography'] });

tests.add('altitude conversions reuse scalar inputs across positions and reject unequal array lengths', function(assert) {
  const { geography, jsl } = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_TEST_HELPER.createGeographyHarness();
  jsl.inter.env.Cesium = { Cartesian3: { fromDegrees: (...coordinates) => coordinates } };

  assert.deepEqual(geography.mslToEllipsoidAlt([44, 45], 20, 100), [110, 110]);
  assert.deepEqual(geography.ellipsoidToMslAlt(44, 20, [110, 120]), [100, 110]);
  assert.deepEqual(geography.positionToEllipsoid(44, [-20, 21], 100), [[-20, 44, 110], [21, 44, 110]]);
  assert.throws(() => geography.mslToEllipsoidAlt([44, 45], [20], [100, 100]), /LANG_270/);
}, { tags: ['unit', 'geography'] });

tests.add('Cartesian conversion accepts matching coordinate arrays and a shared altitude', function(assert) {
  const { geography, jsl } = PRDC_JSLAB_SANDBOX_TESTS_GEOGRAPHY_TEST_HELPER.createGeographyHarness();
  jsl.inter.env.Cesium = { Cartesian3: { fromDegrees: (...coordinates) => coordinates } };
  assert.deepEqual(geography.latLonAlt2cartesian(44, 20, 100), [20, 44, 100]);
  assert.deepEqual(geography.latLonAlt2cartesian([44, 45], [20, 21], 100), [[20, 44, 100], [21, 45, 100]]);
  assert.deepEqual(geography.latLonAlt2cartesian([], [], 100), []);
  assert.throws(() => geography.latLonAlt2cartesian([44, 45], [20], [100, 100]), /LANG_270/);
}, { tags: ['unit', 'geography'] });

exports.MODULE_TESTS = tests;
