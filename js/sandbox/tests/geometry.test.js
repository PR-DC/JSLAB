/**
 * @file JSLAB geometry submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for geometry test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER {

  /**
   * Handles vec minus.
   * @param {*} a A.
   * @param {*} b B.
   * @returns {*}
   */
  static vecMinus(a, b) {
    return a.map(function(v, i) {
      return v - b[i];
    });
  }

  /**
   * Handles vec plus.
   * @param {*} a A.
   * @param {*} b B.
   * @returns {*}
   */
  static vecPlus(a, b) {
    return a.map(function(v, i) {
      return v + b[i];
    });
  }

  /**
   * Handles vec scale.
   * @param {*} a A.
   * @param {*} s S.
   * @returns {*}
   */
  static vecScale(a, s) {
    return a.map(function(v) {
      return v * s;
    });
  }

  /**
   * Handles vec dot.
   * @param {*} a A.
   * @param {*} b B.
   * @returns {*}
   */
  static vecDot(a, b) {
    var sum = 0;
    for(var i = 0; i < a.length; i++) {
      sum += a[i] * b[i];
    }
    return sum;
  }

  /**
   * Handles vec norm.
   * @param {*} a A.
   * @returns {*}
   */
  static vecNorm(a) {
    return Math.sqrt(PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.vecDot(a, a));
  }

  /**
   * Handles vec cross3.
   * @param {*} a A.
   * @param {*} b B.
   * @returns {Array}
   */
  static vecCross3(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  /**
   * Creates geometry harness.
   * @returns {Object}
   */
  static createGeometryHarness() {
    var jsl = {
      inter: {
        EPS: 1e-9,
        minus: PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.vecMinus,
        plus: PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.vecPlus,
        scale: PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.vecScale,
        dot: PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.vecDot,
        norm: PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.vecNorm,
        cross3D: PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.vecCross3,
        array: {
          createFilledArray: function(n, value) {
            return Array(Math.max(0, n)).fill(value);
          }
        },
        math: {
          clamp: function(value, min, max) {
            return Math.min(max, Math.max(min, value));
          }
        }
      }
    };

    var geometry = new PRDC_JSLAB_LIB_GEOMETRY(jsl);
    return { geometry };
  }
}


const { PRDC_JSLAB_LIB_GEOMETRY } = require('../geometry');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('Delaunay triangulation returns only triangles formed by input vertices', function(assert) {
  const geometry = new PRDC_JSLAB_LIB_GEOMETRY({});
  const points = [[0, 0, 0], [3, 0, 0], [0, 1, 0]];
  const triangles = geometry.delaunayTriangulation(points);
  assert.equal(triangles.length, 1);
  const [{ v1, v2, v3 }] = triangles;
  assert.equal(new Set([v1, v2, v3]).size, 3);
  assert.ok([v1, v2, v3].every(vertex => points.includes(vertex)));
}, { tags: ['unit', 'geometry'] });

tests.add('Delaunay triangulates a circular point set without overlapping faces', function(assert) {
  const geometry = new PRDC_JSLAB_LIB_GEOMETRY({});
  const count = 128;
  const points = Array.from({ length: count }, (_, index) => {
    const angle = index * 2 * Math.PI / count;
    return [Math.cos(angle), Math.sin(angle), 0];
  });
  const triangles = geometry.delaunayTriangulation(points);
  let area = 0;
  for(const { v1, v2, v3 } of triangles) {
    const twice_area = (v2[0] - v1[0]) * (v3[1] - v1[1]) - (v2[1] - v1[1]) * (v3[0] - v1[0]);
    assert.ok(twice_area > 0);
    area += twice_area / 2;
  }
  assert.equal(triangles.length, count - 2);
  assert.approx(area, count / 2 * Math.sin(2 * Math.PI / count), 1e-12);
}, { tags: ['unit', 'geometry'] });

tests.add('circumcircle membership is independent of triangle winding', function(assert) {
  const geometry = new PRDC_JSLAB_LIB_GEOMETRY({});
  const a = [0, 0, 0], b = [1, 0, 0], c = [0, 1, 0];
  for(const vertices of [[a, b, c], [a, c, b]]) {
    const triangle = geometry.triangle(...vertices);
    assert.equal(triangle.circumcircleContains([0.5, 0.5]), true);
    assert.equal(triangle.circumcircleContains([1, 1]), false);
    assert.equal(triangle.circumcircleContains([2, 2]), false);
  }
}, { tags: ['unit', 'geometry'] });

tests.add('opposite 3D directions produce a usable rotation matrix', function(assert) {
  const { PRDC_JSLAB_LIB_ARRAY } = require('../array');
  const norm = ([x, y, z]) => Math.hypot(x, y, z);
  const jsl = { inter: { env: { math: { norm, abs: Math.abs } } } };
  jsl.inter.array = new PRDC_JSLAB_LIB_ARRAY(jsl);
  const geometry = new PRDC_JSLAB_LIB_GEOMETRY(jsl);
  const diagonal = 1 / Math.sqrt(3);
  for(const from of [[1, 0, 0], [diagonal, diagonal, diagonal]]) {
    const to = from.map(value => -value);
    const rotation = geometry.getRotationMatrix(from, to);
    assert.equal(rotation.length, 9);
    const [rotated] = geometry.transform([from], 1, rotation, [0, 0, 0]);
    rotated.forEach((value, i) => assert.approx(value, to[i], 1e-12));
  }
}, { tags: ['unit', 'geometry'] });

tests.add('circle and disk reject segment counts that could keep sampling indefinitely', function(assert) {
  const { runInNewContext } = require('node:vm');
  const geometry = new PRDC_JSLAB_LIB_GEOMETRY({});
  for(const expression of ['geometry.circle(1, Infinity)', 'geometry.disk(1, 3, Infinity)',
    'geometry.disk(1, Infinity, 3)', 'geometry.disk(1, 65536, 65536)']) {
    assert.throws(() => runInNewContext(expression, { geometry }, { timeout: 100 }), /Segment counts/);
  }
  assert.equal(geometry.circle(1, 8).length, 8);
  assert.equal(geometry.disk(1, 8, 2).length, 17);
  assert.deepEqual(runInNewContext('geometry.disk(1, 0, 1e20)', { geometry }, { timeout: 100 }), [[0, 0, 0]]);
}, { tags: ['unit', 'geometry'] });

tests.add('3D disks retain their resolution when plot options are reused', function(assert) {
  const { PRDC_JSLAB_LIB_ARRAY } = require('../array');
  const jsl = { inter: { env: { math: { norm: vector => Math.hypot(...vector) } } } };
  jsl.inter.array = new PRDC_JSLAB_LIB_ARRAY(jsl);
  const geometry = new PRDC_JSLAB_LIB_GEOMETRY(jsl);
  const options = { segments: 8, id: 'disk' };

  const first = geometry.createDisks3D(0, 0, 0, 1, 0, 0, 1, options);
  const second = geometry.createDisks3D(0, 0, 0, 1, 0, 0, 1, options);

  assert.equal(first.area.x.length, 8);
  assert.deepEqual(second, first);
  assert.equal(first.area.id, 'disk-area');
  assert.equal(Object.hasOwn(first.area, 'segments'), false);
  assert.equal(options.segments, 8);
}, { tags: ['unit', 'geometry'] });

tests.add('batched 3D planes use the vertices of each plane for its faces', function(assert) {
  const { PRDC_JSLAB_LIB_ARRAY } = require('../array');
  const jsl = { inter: { env: { math: { norm: vector => Math.hypot(...vector) } } } };
  jsl.inter.array = new PRDC_JSLAB_LIB_ARRAY(jsl);
  const geometry = new PRDC_JSLAB_LIB_GEOMETRY(jsl);
  const { area } = geometry.createPlanes3D([0, 3], [0, 0], [0, 2], 2, 2, [0, 0], [0, 0], [1, 1]);

  assert.deepEqual(area.z, [0, 0, 0, 0, 2, 2, 2, 2]);
  assert.deepEqual(area.i, [0, 0, 4, 4]);
  assert.deepEqual(area.j, [1, 2, 5, 6]);
  assert.deepEqual(area.k, [2, 3, 6, 7]);
}, { tags: ['unit', 'geometry'] });

tests.add('Delaunay bounds scan supports large point arrays', function(assert) {
  const geometry = new PRDC_JSLAB_LIB_GEOMETRY({});
  const point = [1, 2, 0];
  assert.deepEqual(geometry.delaunayTriangulation(Array(150000).fill(point)), []);
}, { tags: ['unit', 'geometry'] });


tests.add('readOff skips comments and reports incomplete vertex or face records', function(assert) {
  const { geometry } = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.createGeometryHarness();
  let source = '# triangle\r\nOFF 3 1 0 # counts\r\n0 0 0\r\n1 0 0\r\n# final corner\r\n0 1 0\r\n3 0 1 2';
  Object.assign(geometry.jsl.inter, {
    lang: { string: id => 'OFF error ' + id },
    env: { readFileSync: () => source, error: message => { throw Error(message); } }
  });
  const expected = [[[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]]];
  assert.deepEqual(geometry.readOff('mesh.off'), expected);
  source = 'OFF 3 1 0 0 0 0 1 0 0 0 1 0 3 0 1 2';
  assert.deepEqual(geometry.readOff('mesh.off'), expected);
  source = 'OFF 3 1 0 0 0 0 1 0 0 0 1 0 3 0 1';
  assert.throws(() => geometry.readOff('mesh.off'), /OFF error 196/);
  source = 'OFF 2 0 0 0 0 0 1 0';
  assert.throws(() => geometry.readOff('mesh.off'), /OFF error 195/);
  source = 'OFF 3 1';
  assert.throws(() => geometry.readOff('mesh.off'), /OFF error 194/);
}, { tags: ['unit', 'geometry'] });

tests.add('findNearestPoints returns nearest index for each input point', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.createGeometryHarness();
  var indices = harness.geometry.findNearestPoints(
    [[0, 0], [2, 2], [10, 10]],
    [[0.1, -0.1], [3, 3], [100, 100]]
  );
  assert.deepEqual(indices, [0, 1, 1]);
}, { tags: ['unit', 'geometry'] });

tests.add('pointLineDistance and pointSegmentDistance compute expected distances', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.createGeometryHarness();
  var d_line = harness.geometry.pointLineDistance([1, 1, 0], [0, 0, 0], [1, 0, 0]);
  assert.approx(d_line.d, 1, 1e-9);
  assert.deepEqual(d_line.P1, [1, 0, 0]);

  var d_seg_mid = harness.geometry.pointSegmentDistance(
    { x: 1, y: 2 },
    { x: 0, y: 0 },
    { x: 2, y: 0 }
  );
  assert.approx(d_seg_mid, 2, 1e-9);

  var d_seg_end = harness.geometry.pointSegmentDistance(
    { x: 3, y: 4 },
    { x: 0, y: 0 },
    { x: 2, y: 0 }
  );
  assert.approx(d_seg_end, Math.sqrt(17), 1e-9);
}, { tags: ['unit', 'geometry'] });

tests.add('lineCircleIntersection handles intersect, tangent and miss cases', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.createGeometryHarness();

  var hit = harness.geometry.lineCircleIntersection([-2, 0, 0], [1, 0, 0], [0, 0, 0], 1);
  assert.equal(hit.flag, 0);
  assert.ok(hit.P1 && hit.P2);
  assert.approx(Math.abs(hit.P1[0]), 1, 1e-9);
  assert.approx(Math.abs(hit.P2[0]), 1, 1e-9);

  var tangent = harness.geometry.lineCircleIntersection([0, 1, 0], [1, 0, 0], [0, 0, 0], 1);
  assert.equal(tangent.flag, 1);
  assert.deepEqual(tangent.P1, [0, 1, 0]);

  var miss = harness.geometry.lineCircleIntersection([0, 2, 0], [1, 0, 0], [0, 0, 0], 1);
  assert.equal(miss.flag, 2);
  assert.equal(miss.P1, null);
  assert.equal(miss.P2, null);
}, { tags: ['unit', 'geometry'] });

tests.add('planesIntersection distinguishes intersecting, same and parallel planes', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.createGeometryHarness();

  var cross = harness.geometry.planesIntersection(
    [0, 0, 0], [0, 0, 1],
    [0, 0, 0], [1, 0, 0]
  );
  assert.equal(cross.flag, 0);
  assert.ok(Array.isArray(cross.P));
  assert.ok(Array.isArray(cross.i));
  assert.approx(cross.i[0], 0, 1e-9);
  assert.approx(Math.abs(cross.i[1]), 1, 1e-9);
  assert.approx(cross.i[2], 0, 1e-9);

  var same = harness.geometry.planesIntersection(
    [0, 0, 0], [0, 0, 1],
    [1, 1, 0], [0, 0, 1]
  );
  assert.equal(same.flag, 1);

  var parallel = harness.geometry.planesIntersection(
    [0, 0, 0], [0, 0, 1],
    [0, 0, 1], [0, 0, 1]
  );
  assert.equal(parallel.flag, 2);
}, { tags: ['unit', 'geometry'] });

tests.add('point-on-segment rejects off-line points and handles a point segment', function(assert) {
  const { geometry } = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.createGeometryHarness();
  const start = [0, 0, 0], end = [2, 0, 0];
  assert.equal(geometry.isPointOnLine([1, 0, 0], start, end), 1);
  assert.equal(geometry.isPointOnLine([1, 1, 0], start, end), 0);
  assert.equal(geometry.isPointOnLine([3, 0, 0], start, end), 0);
  assert.equal(geometry.isPointOnLine(start, start, start), 1);
  assert.equal(geometry.isPointOnLine(end, start, start), 0);
}, { tags: ['unit', 'geometry'] });

tests.add('line overlap respects shared endpoints and rejects separated or crossing segments', function(assert) {
  const { geometry } = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.createGeometryHarness();
  const start = [0, 0, 0], middle = [1, 0, 0], end = [2, 0, 0];
  const nested = geometry.linesOverlap(start, end, start, middle);
  assert.equal(nested.flag, 0);
  assert.deepEqual([nested.A, nested.B], [start, middle]);
  const same = geometry.linesOverlap(start, end, end, start);
  assert.equal(same.flag, 0);
  assert.deepEqual([same.A, same.B], [start, end]);
  assert.equal(geometry.linesOverlap(start, end, [0, 1, 0], [2, 1, 0]).flag, 1);
  assert.equal(geometry.linesOverlap(start, end, [1, -1, 0], [1, 1, 0]).flag, 1);
  assert.deepEqual(geometry.linesOverlap(middle, middle, start, end).A, middle);
}, { tags: ['unit', 'geometry'] });

tests.add('line overlap and minimum point distance utilities behave correctly', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_TEST_HELPER.createGeometryHarness();

  var overlap = harness.geometry.linesOverlap(
    [0, 0, 0], [2, 0, 0],
    [1, 0, 0], [3, 0, 0]
  );
  assert.equal(overlap.flag, 0);
  assert.deepEqual(overlap.A, [1, 0, 0]);
  assert.deepEqual(overlap.B, [2, 0, 0]);

  var no_overlap = harness.geometry.linesOverlap(
    [0, 0, 0], [2, 0, 0],
    [3, 0, 0], [4, 0, 0]
  );
  assert.equal(no_overlap.flag, 1);

  var min_dist = harness.geometry.minPointsDistance3D(
    [[0, 0, 0], [10, 10, 10]],
    [[1, 0, 0], [20, 20, 20]]
  );
  assert.approx(min_dist.L, 1, 1e-9);
  assert.deepEqual(min_dist.P1, [0, 0, 0]);
  assert.deepEqual(min_dist.P2, [1, 0, 0]);
}, { tags: ['unit', 'geometry'] });

tests.add('boundary followers reject nonfinite spacing before the seed search starts', function(assert) {
  const geometry = new PRDC_JSLAB_LIB_GEOMETRY({ inter: { lang: { string: id => 'LANG_' + id } } });
  const bbox = { xmin: 0, xmax: 1, ymin: 0, ymax: 1, zmin: 0, zmax: 1 };
  const contour = geometry.boundaryFollow2D(() => false, { bbox });
  const surface = geometry.boundaryFollow3D(() => false, { bbox });
  contour._findSeedEdgeAdaptive = surface._findSeedEdgeAdaptive = () => assert.fail('Seed search started');
  for(const value of [Infinity, -Infinity, NaN, 0, -1]) {
    assert.throws(() => contour.trace(value, 1), /LANG_283/);
    assert.throws(() => contour.trace(1, value), /LANG_283/);
    assert.throws(() => surface.trace(value, 1, 1), /LANG_283/);
    assert.throws(() => surface.trace(1, value, 1), /LANG_283/);
    assert.throws(() => surface.trace(1, 1, value), /LANG_283/);
  }
}, { tags: ['unit', 'geometry'] });

exports.MODULE_TESTS = tests;
