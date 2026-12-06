/**
 * @file JSLAB geography submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();

tests.add('calculateTilesBoundingBox returns expected world bounds at zoom 0', function(assert) {
  const { geography } = jsl.inter;
  var out = geography.calculateTilesBoundingBox([{ x: 0, y: 0, z: 0 }]);

  assert.approx(out.center[0], 0, 1e-9);
  assert.approx(out.center[1], 0, 1e-9);
  assert.approx(out.bounds[0][0], -85.0511287798, 1e-6);
  assert.approx(out.bounds[1][0], 85.0511287798, 1e-6);
  assert.approx(out.bounds[0][1], -180, 1e-9);
  assert.approx(out.bounds[1][1], 180, 1e-9);
}, { tags: ['unit', 'geography', 'command-window'] });

tests.add('local heading and pitch distinguish close positions from coincident positions', async function(assert) {
  const { geography, env } = jsl.inter;
  const Cesium = await env.getAstronomyCesium();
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
}, { tags: ['unit', 'geography', 'command-window'] });

tests.add('offset and distance functions are internally consistent', function(assert) {
  const { geography } = jsl.inter;
  var start = [44.8, 20.4];
  var moved_north = geography.offsetLatLon(start[0], start[1], 1000, 0);
  var moved_east_north = geography.offsetLatLonEastNorth(start[0], start[1], 500, 500);

  var dist_north = geography.latLonDistance(start[0], start[1], moved_north[0], moved_north[1]);
  var dist_east_north = geography.latLonDistance(start[0], start[1], moved_east_north[0], moved_east_north[1]);

  assert.approx(dist_north, 1000, 2.5);
  assert.approx(dist_east_north, Math.sqrt(500 * 500 + 500 * 500), 2.5);
}, { tags: ['unit', 'geography', 'command-window'] });

tests.add('offsetLatLon returns finite coordinates at the geographic poles', function(assert) {
  const { geography } = jsl.inter;
  const distance = (90 - 0.015) * Math.PI / 180 * 6371000;
  for(const [start, bearing, pole] of [[0.015, 0, 90], [-0.015, 180, -90]]) {
    const [latitude, longitude] = geography.offsetLatLon(start, 20, distance, bearing);
    assert.approx(latitude, pole, 1e-6);
    assert.ok(Number.isFinite(longitude));
  }
}, { tags: ['unit', 'geography', 'command-window'] });

tests.add('great-circle distances stay finite for nearly antipodal positions', function(assert) {
  const { geography } = jsl.inter;
  const distance = geography.latLonDistance(-74.6578, -5, 74.65779998, 175.00000007);
  assert.ok(Number.isFinite(distance));
  assert.approx(distance, Math.PI * 6371000, 0.2);
  assert.approx(geography.latLonDistance(0, 179.99, 0, -179.99), 0.02 * Math.PI / 180 * 6371000, 1e-6);
}, { tags: ['unit', 'geography', 'command-window'] });

tests.add('latLonAltDistance and checkNewLatLon handle edge conditions', function(assert) {
  const { geography } = jsl.inter;
  var d3 = geography.latLonAltDistance(0, 0, 100, 0, 0, 50);
  assert.approx(d3, 50, 1e-9);

  assert.equal(geography.checkNewLatLon({}), false);
  assert.equal(geography.checkNewLatLon({ value: [1, 2] }), true);
  assert.equal(
    geography.checkNewLatLon({ value: [1, 2], last_value: [1, 2] }),
    false
  );
  assert.equal(
    geography.checkNewLatLon({ value: [1, 3], last_value: [1, 2] }),
    true
  );
  assert.equal(geography.checkNewLatLon({ value: [NaN, NaN], last_value: [NaN, NaN] }), false);
  assert.equal(geography.checkNewLatLon({ value: [NaN, 3], last_value: [NaN, 2] }), true);
  assert.equal(geography.checkNewLatLon({ value: [1, 2], last_value: [NaN, 2] }), true);
}, { tags: ['unit', 'geography', 'command-window'] });

tests.add('MSL and ellipsoid conversion wrappers support scalar and array inputs', function(assert) {
  const { geography, env: { egm96 } } = jsl.inter;
  const scalar = geography.mslToEllipsoidAlt(44, 20, 100);
  assert.equal(scalar, egm96.egm96ToEllipsoid(44, 20, 100));
  const output = geography.ellipsoidToMslAlt([44, 45], [20, 21], [scalar, 120]);
  assert.approx(output[0], 100, 1e-9);
  assert.equal(output[1], egm96.ellipsoidToEgm96(45, 21, 120));
}, { tags: ['unit', 'geography', 'command-window'] });

tests.add('altitude conversions reuse scalar inputs across positions and reject unequal array lengths', async function(assert) {
  const { geography, env } = jsl.inter;
  const { Cartesian3 } = await env.getAstronomyCesium();
  assert.deepEqual(geography.mslToEllipsoidAlt([44, 45], 20, 100), [
    env.egm96.egm96ToEllipsoid(44, 20, 100), env.egm96.egm96ToEllipsoid(45, 20, 100)
  ]);
  assert.deepEqual(geography.ellipsoidToMslAlt(44, 20, [110, 120]), [
    env.egm96.ellipsoidToEgm96(44, 20, 110), env.egm96.ellipsoidToEgm96(44, 20, 120)
  ]);
  const positions = geography.positionToEllipsoid(44, [-20, 21], 100);
  const reference = [-20, 21].map(lon =>
    Cartesian3.fromDegrees(lon, 44, env.egm96.egm96ToEllipsoid(44, (lon + 360) % 360, 100)));
  assert.ok(positions.every((value, index) => Cartesian3.equalsEpsilon(value, reference[index], 0, 1e-8)));
  assert.throws(() => geography.mslToEllipsoidAlt([44, 45], [20], [100, 100]), RangeError);
}, { tags: ['unit', 'geography', 'command-window'] });

tests.add('Cartesian conversion accepts matching coordinate arrays and a shared altitude', async function(assert) {
  const { geography, env } = jsl.inter;
  const { Cartesian3 } = await env.getAstronomyCesium();
  const scalar = geography.latLonAlt2cartesian(44, 20, 100);
  assert.ok(Cartesian3.equals(scalar, Cartesian3.fromDegrees(20, 44, 100)));
  const points = geography.latLonAlt2cartesian([44, 45], [20, 21], 100);
  assert.equal(points.length, 2);
  assert.ok(Cartesian3.equals(points[0], scalar));
  assert.ok(Cartesian3.equals(points[1], Cartesian3.fromDegrees(21, 45, 100)));
  assert.deepEqual(geography.latLonAlt2cartesian([], [], 100), []);
  assert.throws(() => geography.latLonAlt2cartesian([44, 45], [20], [100, 100]), RangeError);
}, { tags: ['unit', 'geography', 'command-window'] });

/**
 * Writes a generated TIFF into the isolated workspace, including cleanup on assertion failure.
 * @param {string} name File name for this scenario.
 * @param {Uint8Array} pixels Image values to encode.
 * @param {Object} metadata TIFF writer tags.
 * @param {Object} assert Test assertion service.
 * @param {Function} test Assertions to run for the real workspace file.
 * @returns {Promise<void>}
 */
async function withGeoTIFF(name, pixels, metadata, assert, test) {
  const { writeArrayBuffer } = await import('geotiff');
  const { main, scriptPath } = gui_test_app;
  const bytes = Buffer.from(writeArrayBuffer(pixels, metadata)).toString('base64');
  const filename = scriptPath(name);
  const file = JSON.stringify(filename);
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(writeFile(' + file + ', Uint8Array.from(atob(' + JSON.stringify(bytes) +
      '), byte => byte.charCodeAt(0))) === false) throw Error("Could not write TIFF fixture");', name + '-ready');
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name, fun: test, timeout_ms: 20000 }, assert, filename);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(existFile(' + file + ')) deleteFile(' + file + ');', name + '-removed');
  }
}

if(globalThis.gui_test_app) {
  tests.add('GeoTIFF reads selected bands and reports windowed geographic limits', async function(assert) {
    await withGeoTIFF('windowed-raster.tif', new Uint8Array([1, 2, 3, 255]), {
      width: 2, height: 2, GeographicTypeGeoKey: 4326, GTModelTypeGeoKey: 2,
      GTRasterTypeGeoKey: 1, ModelTiepoint: [0, 0, 0, 10, 32, 0],
      ModelPixelScale: [0.5, 0.5, 0], GDAL_NODATA: '255\0'
    }, assert, async (assert, file) => {
      const info = await georasterinfo(file);
      assert.deepEqual(info.RasterSize, [2, 2]);
      assert.equal(info.NativeFormat, 'uint8');
      assert.equal(info.MissingDataIndicator, 255);
      assert.deepEqual(info.CoordinateReferenceSystem, { Authority: 'EPSG', Code: 4326 });
      const [raster, reference] = await readgeoraster(file, { Bands: [1], Window: [1, 0, 2, 2], OutputType: 'double' });
      assert.deepEqual(raster, [[2], [NaN]]);
      assert.deepEqual(reference.LongitudeLimits, [10.5, 11]);
      assert.deepEqual(reference.LatitudeLimits, [31, 32]);
      assert.deepEqual(reference.Transform, [[10.5, 0.5, 0], [32, 0, -0.5]]);
      await assert.rejects(() => readgeoraster(file, { Bands: [2] }), /band selection/);
    });
  }, { tags: ['gui', 'geography', 'matlab-parity-geotiff'], timeout_ms: 50000 });

  tests.add('GeoTIFF range reads handle valid and malformed files', async function(assert) {
    await withGeoTIFF('range-raster.tif', new Uint8Array([9, 11]), { width: 2, height: 1 }, assert, async (assert, file) => {
      const recent = await readgeoraster(file, { Window: [1, 0, 2, 1] });
      assert.deepEqual(recent[0], [[11]]);
      assert.ok(writeFile(file, new Uint8Array([1, 2])) !== false);
      await assert.rejects(() => readgeoraster(file), /byte order|offset|bounds|DataView/i);
    });
  }, { tags: ['gui', 'geography', 'matlab-parity-geotiff'], timeout_ms: 50000 });
}

tests.add('Cesium astronomy returns local directions and polar-day event states', async function(assert) {
  const { geography } = jsl.inter;
  const equinox = '2024-03-20T12:00Z';
  const sun = await geography.sunPosition(equinox, 0, 0, { Refraction: false });
  assert.ok(sun.altitude > 87 && sun.altitude < 90);
  assert.ok(sun.distance > 147e6 && sun.distance < 153e6);
  const times = await geography.sunTimes(equinox, 0, 0);
  assert.approx(times.sunrise.getTime(), Date.parse('2024-03-20T06:04:00Z'), 180000);
  assert.approx(times.sunset.getTime(), Date.parse('2024-03-20T18:11:00Z'), 180000);
  assert.ok(times.nightEnd < times.dawn && times.dawn < times.sunrise);
  assert.ok(times.sunset < times.dusk && times.dusk < times.night);
  const polar = await geography.sunTimes('2024-06-21T12:00Z', 78, 15);
  assert.equal(polar.sunrise, null);
  assert.equal(polar.sunset, null);
  assert.ok(polar.solarNoon > new Date('2024-06-21T10:00Z') && polar.solarNoon < new Date('2024-06-21T12:00Z'));
  const eclipse = await geography.moonIllumination('2024-04-08T18:18Z');
  assert.ok(eclipse.fraction < 0.001);
  assert.ok(eclipse.phase < 0.01 || eclipse.phase > 0.99);
  const moon = await geography.moonPosition(equinox, 0, 0);
  assert.ok(moon.distance > 350000 && moon.distance < 420000);
  assert.ok(Math.abs(moon.parallacticAngle) <= 180);
  const lunar = await geography.moonTimes(equinox, 0, 0);
  assert.ok(lunar.rise && lunar.set);
  assert.equal(lunar.alwaysUp, false);

  // Reference values from PyEphem with sea-level refraction disabled for positions.
  const greenwich = '2024-03-20T08:00Z';
  const solar_position = await geography.sunPosition(greenwich, 51.4779, 0, { Refraction: false });
  const lunar_position = await geography.moonPosition(greenwich, 51.4779, 0, { Refraction: false });
  assert.approx(solar_position.azimuth, 112.676, 0.08);
  assert.approx(solar_position.altitude, 17.157, 0.08);
  assert.approx(lunar_position.azimuth, 348.978, 0.08);
  assert.approx(lunar_position.altitude, -15.226, 0.08);
  assert.approx((await geography.moonIllumination(greenwich)).fraction, 0.79413, 0.002);
  const solar_events = await geography.sunTimes(greenwich, 51.4779, 0);
  for(const [name, utc] of Object.entries({ sunrise: '06:01:48', sunset: '18:13:49', solarNoon: '12:07:18',
    nadir: '00:07:27', dawn: '05:28:33', dusk: '18:47:10' })) {
    assert.approx(solar_events[name]?.getTime(), Date.parse('2024-03-20T' + utc + 'Z'), 60000);
  }
  const lunar_events = await geography.moonTimes(greenwich, 51.4779, 0);
  assert.approx(lunar_events.rise?.getTime(), Date.parse('2024-03-20T12:49:22Z'), 90000);
  assert.approx(lunar_events.set?.getTime(), Date.parse('2024-03-20T04:55:13Z'), 90000);
  const polar_lunar = await geography.moonTimes('2024-06-21T17:00Z', 69.6492, 18.9553);
  assert.equal(polar_lunar.alwaysDown, true);
  assert.equal(polar_lunar.rise, null);
  assert.equal(polar_lunar.set, null);
  const historic = await geography.sunPosition('1900-01-01T12:00Z', 0, 0);
  assert.ok(Number.isFinite(historic.altitude));

  const start = Date.parse('2024-03-20T00:00Z'), end = start + 86400000;
  const grazing = geography._sampleAstronomyDay(start, time => 1 - ((time - start - 30000) / 15000) ** 2);
  const grazing_events = geography._astronomyCrossings(grazing.points, grazing.at, 0, start, end);
  assert.approx(grazing_events.rise?.getTime(), start + 15000, 1000);
  assert.approx(grazing_events.set?.getTime(), start + 45000, 1000);
  const boundary = geography._sampleAstronomyDay(start, time => time - end);
  assert.equal(geography._astronomyCrossings(boundary.points, boundary.at, 0, start, end).rise, null);
}, { tags: ['geography', 'matlab-parity-astronomy', 'command-window'], timeout_ms: 45000 });

tests.add('astronomy uses the bundled Earth orientation samples in the workspace and parallel workers', async function(assert) {
  const date = '2024-03-20T17:00Z';
  const local = await sunTimes(date, 37.8716, -122.2727, { UtcOffsetMinutes: -420 });
  const [fromWorker] = await parallel.parfor(0, 0, 1, 1, {}, null, async () => {
    const solar = await sunTimes('2024-03-20T17:00Z', 37.8716, -122.2727, { UtcOffsetMinutes: -420 });
    const lunar = await moonTimes('2024-03-20T17:00Z', 37.8716, -122.2727, { UtcOffsetMinutes: -420 });
    return { date: solar.sunrise.toISOString(), set: lunar.set?.toISOString() ?? null };
  }, true).finally(() => parallel.terminate());
  assert.equal(fromWorker.date, local.sunrise.toISOString());
  assert.approx(Date.parse(fromWorker.set), Date.parse('2024-03-20T12:19:55Z'), 90000);
  assert.approx(local.sunset.getTime(), Date.parse('2024-03-21T02:21:37Z'), 60000);
}, { tags: ['geography', 'matlab-parity-astronomy-desktop', 'command-window'], timeout_ms: 45000 });

exports.MODULE_TESTS = tests;
