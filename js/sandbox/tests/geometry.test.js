/**
 * @file JSLAB geometry submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();

tests.add('Delaunay triangulation returns only triangles formed by input vertices', function(assert) {
  const { geometry } = jsl.inter;
  const points = [[0, 0, 0], [3, 0, 0], [0, 1, 0]];
  const triangles = geometry.delaunayTriangulation(points);
  assert.equal(triangles.length, 1);
  const [{ v1, v2, v3 }] = triangles;
  assert.equal(new Set([v1, v2, v3]).size, 3);
  assert.ok([v1, v2, v3].every(vertex => points.includes(vertex)));
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('Delaunay triangulates a circular point set without overlapping faces', function(assert) {
  const { geometry } = jsl.inter;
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
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('circumcircle membership is independent of triangle winding', function(assert) {
  const { geometry } = jsl.inter;
  const a = [0, 0, 0], b = [1, 0, 0], c = [0, 1, 0];
  for(const vertices of [[a, b, c], [a, c, b]]) {
    const triangle = geometry.triangle(...vertices);
    assert.equal(triangle.circumcircleContains([0.5, 0.5]), true);
    assert.equal(triangle.circumcircleContains([1, 1]), false);
    assert.equal(triangle.circumcircleContains([2, 2]), false);
  }
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('opposite 3D directions produce a usable rotation matrix', function(assert) {
  const { geometry } = jsl.inter;
  const diagonal = 1 / Math.sqrt(3);
  for(const from of [[1, 0, 0], [diagonal, diagonal, diagonal]]) {
    const to = from.map(value => -value);
    const rotation = geometry.getRotationMatrix(from, to);
    assert.equal(rotation.length, 9);
    const [rotated] = geometry.transform([from], 1, rotation, [0, 0, 0]);
    rotated.forEach((value, i) => assert.approx(value, to[i], 1e-12));
  }
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('circle and disk reject segment counts that could keep sampling indefinitely', async function(assert) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error('Geometry sampling worker did not finish')), 8000);
  });
  const execution = parallel.parfor(0, 0, 1, 1, {}, null, () => {
    const { geometry } = jsl.inter;
    const errors = [
      () => geometry.circle(1, Infinity),
      () => geometry.disk(1, 3, Infinity),
      () => geometry.disk(1, Infinity, 3),
      () => geometry.disk(1, 65536, 65536)
    ].map(sample => {
      try {
        sample();
        return null;
      } catch(error) {
        return error.name + ': ' + error.message;
      }
    });
    return {
      errors,
      circleCount: geometry.circle(1, 8).length,
      diskCount: geometry.disk(1, 8, 2).length,
      emptyDisk: geometry.disk(1, 0, 1e20)
    };
  }, true);
  const results = await Promise.race([execution, timeout]).finally(() => {
    clearTimeout(timer);
    parallel.terminate();
  });
  assert.deepEqual(results, [{
    errors: Array(4).fill('RangeError: Segment counts must be finite and fit in an array.'),
    circleCount: 8,
    diskCount: 17,
    emptyDisk: [[0, 0, 0]]
  }]);
}, { tags: ['unit', 'geometry', 'command-window'], timeout_ms: 15000 });

tests.add('3D disks retain their resolution when plot options are reused', function(assert) {
  const { geometry } = jsl.inter;
  const options = { segments: 8, id: 'disk' };

  const first = geometry.createDisks3D(0, 0, 0, 1, 0, 0, 1, options);
  const second = geometry.createDisks3D(0, 0, 0, 1, 0, 0, 1, options);

  assert.equal(first.area.x.length, 8);
  assert.deepEqual(second, first);
  assert.equal(first.area.id, 'disk-area');
  assert.equal(Object.hasOwn(first.area, 'segments'), false);
  assert.equal(options.segments, 8);
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('batched 3D planes use the vertices of each plane for its faces', function(assert) {
  const { geometry } = jsl.inter;
  const { area } = geometry.createPlanes3D([0, 3], [0, 0], [0, 2], 2, 2, [0, 0], [0, 0], [1, 1]);

  assert.deepEqual(area.z, [0, 0, 0, 0, 2, 2, 2, 2]);
  assert.deepEqual(area.i, [0, 0, 4, 4]);
  assert.deepEqual(area.j, [1, 2, 5, 6]);
  assert.deepEqual(area.k, [2, 3, 6, 7]);
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('Delaunay bounds scan supports large point arrays', function(assert) {
  const { geometry } = jsl.inter;
  const point = [1, 2, 0];
  assert.deepEqual(geometry.delaunayTriangulation(Array(150000).fill(point)), []);
}, { tags: ['unit', 'geometry', 'command-window'] });


if(globalThis.gui_test_app) {
  tests.add('readOff skips comments and reports incomplete vertex or face records', async function(assert) {
    const { main, scriptPath } = gui_test_app;
    const filename = scriptPath('gui-geometry-mesh.off');
    try {
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'readOff reads real OFF files',
        fun: function(assert, file) {
          const expected = [[[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]]];
          const write = source => assert.ok(writeFile(file, source) !== false);
          write('# triangle\r\nOFF 3 1 0 # counts\r\n0 0 0\r\n1 0 0\r\n# final corner\r\n0 1 0\r\n3 0 1 2');
          assert.deepEqual(readOff(file), expected);
          write('OFF 3 1 0 0 0 0 1 0 0 0 1 0 3 0 1 2');
          assert.deepEqual(readOff(file), expected);

          for(const [source, message] of [
            ['OFF 3 1 0 0 0 0 1 0 0 0 1 0 3 0 1', 196],
            ['OFF 2 0 0 0 0 0 1 0', 195],
            ['OFF 3 1', 194]
          ]) {
            write(source);
            assert.throws(() => readOff(file), '@readOff: ' + jsl.inter.lang.string(message));
          }
        }
      }, assert, filename);
    } finally {
      const file = JSON.stringify(filename);
      await PRDC_JSLAB_GUI_TESTER.runCommand(main,
        'if(existFile(' + file + ')) deleteFile(' + file + ');', 'gui-geometry-mesh-removed');
    }
  }, { tags: ['gui', 'geometry'], timeout_ms: 45000 });
}

tests.add('findNearestPoints returns nearest index for each input point', function(assert) {
  const { geometry } = jsl.inter;
  var indices = geometry.findNearestPoints(
    [[0, 0], [2, 2], [10, 10]],
    [[0.1, -0.1], [3, 3], [100, 100]]
  );
  assert.deepEqual(indices, [0, 1, 1]);
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('pointLineDistance and pointSegmentDistance compute expected distances', function(assert) {
  const { geometry } = jsl.inter;
  var d_line = geometry.pointLineDistance([1, 1, 0], [0, 0, 0], [1, 0, 0]);
  assert.approx(d_line.d, 1, 1e-9);
  assert.deepEqual(d_line.P1, [1, 0, 0]);

  var d_seg_mid = geometry.pointSegmentDistance(
    { x: 1, y: 2 },
    { x: 0, y: 0 },
    { x: 2, y: 0 }
  );
  assert.approx(d_seg_mid, 2, 1e-9);

  var d_seg_end = geometry.pointSegmentDistance(
    { x: 3, y: 4 },
    { x: 0, y: 0 },
    { x: 2, y: 0 }
  );
  assert.approx(d_seg_end, Math.sqrt(17), 1e-9);
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('lineCircleIntersection handles intersect, tangent and miss cases', function(assert) {
  const { geometry } = jsl.inter;

  var hit = geometry.lineCircleIntersection([-2, 0, 0], [1, 0, 0], [0, 0, 0], 1);
  assert.equal(hit.flag, 0);
  assert.ok(hit.P1 && hit.P2);
  assert.approx(Math.abs(hit.P1[0]), 1, 1e-9);
  assert.approx(Math.abs(hit.P2[0]), 1, 1e-9);

  var tangent = geometry.lineCircleIntersection([0, 1, 0], [1, 0, 0], [0, 0, 0], 1);
  assert.equal(tangent.flag, 1);
  assert.deepEqual(tangent.P1, [0, 1, 0]);

  var miss = geometry.lineCircleIntersection([0, 2, 0], [1, 0, 0], [0, 0, 0], 1);
  assert.equal(miss.flag, 2);
  assert.equal(miss.P1, null);
  assert.equal(miss.P2, null);
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('planesIntersection distinguishes intersecting, same and parallel planes', function(assert) {
  const { geometry } = jsl.inter;

  var cross = geometry.planesIntersection(
    [0, 0, 0], [0, 0, 1],
    [0, 0, 0], [1, 0, 0]
  );
  assert.equal(cross.flag, 0);
  assert.ok(Array.isArray(cross.P));
  assert.ok(Array.isArray(cross.i));
  assert.approx(cross.i[0], 0, 1e-9);
  assert.approx(Math.abs(cross.i[1]), 1, 1e-9);
  assert.approx(cross.i[2], 0, 1e-9);

  var same = geometry.planesIntersection(
    [0, 0, 0], [0, 0, 1],
    [1, 1, 0], [0, 0, 1]
  );
  assert.equal(same.flag, 1);

  var parallel = geometry.planesIntersection(
    [0, 0, 0], [0, 0, 1],
    [0, 0, 1], [0, 0, 1]
  );
  assert.equal(parallel.flag, 2);
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('point-on-segment rejects off-line points and handles a point segment', function(assert) {
  const { geometry } = jsl.inter;
  const start = [0, 0, 0], end = [2, 0, 0];
  assert.equal(geometry.isPointOnLine([1, 0, 0], start, end), 1);
  assert.equal(geometry.isPointOnLine([1, 1, 0], start, end), 0);
  assert.equal(geometry.isPointOnLine([3, 0, 0], start, end), 0);
  assert.equal(geometry.isPointOnLine(start, start, start), 1);
  assert.equal(geometry.isPointOnLine(end, start, start), 0);
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('line overlap respects shared endpoints and rejects separated or crossing segments', function(assert) {
  const { geometry } = jsl.inter;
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
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('line overlap and minimum point distance utilities behave correctly', function(assert) {
  const { geometry } = jsl.inter;

  var overlap = geometry.linesOverlap(
    [0, 0, 0], [2, 0, 0],
    [1, 0, 0], [3, 0, 0]
  );
  assert.equal(overlap.flag, 0);
  assert.deepEqual(overlap.A, [1, 0, 0]);
  assert.deepEqual(overlap.B, [2, 0, 0]);

  var no_overlap = geometry.linesOverlap(
    [0, 0, 0], [2, 0, 0],
    [3, 0, 0], [4, 0, 0]
  );
  assert.equal(no_overlap.flag, 1);

  var min_dist = geometry.minPointsDistance3D(
    [[0, 0, 0], [10, 10, 10]],
    [[1, 0, 0], [20, 20, 20]]
  );
  assert.approx(min_dist.L, 1, 1e-9);
  assert.deepEqual(min_dist.P1, [0, 0, 0]);
  assert.deepEqual(min_dist.P2, [1, 0, 0]);
}, { tags: ['unit', 'geometry', 'command-window'] });

tests.add('boundary followers reject nonfinite spacing before the seed search starts', function(assert) {
  const { geometry, lang } = jsl.inter;
  const bbox = { xmin: 0, xmax: 1, ymin: 0, ymax: 1, zmin: 0, zmax: 1 };
  const sample = () => { throw Error('Boundary sampling started with invalid spacing'); };
  const contour = geometry.boundaryFollow2D(sample, { bbox });
  const surface = geometry.boundaryFollow3D(sample, { bbox });
  const expected = lang.string(283);
  for(const value of [Infinity, -Infinity, NaN, 0, -1]) {
    assert.throws(() => contour.trace(value, 1), expected);
    assert.throws(() => contour.trace(1, value), expected);
    assert.throws(() => surface.trace(value, 1, 1), expected);
    assert.throws(() => surface.trace(1, value, 1), expected);
    assert.throws(() => surface.trace(1, 1, value), expected);
  }
}, { tags: ['unit', 'geometry', 'command-window'] });

exports.MODULE_TESTS = tests;
