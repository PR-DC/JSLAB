/**
 * @file JSLAB vector math submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('Workspace vectors preserve components through construction, addition and subtraction', function(assert) {
  const a = jsl.vec.new(1, 2, 3);
  const b = jsl.vec.new(3, 2, 1);
  assert.deepEqual(a.toArray(), [1, 2, 3]);
  assert.deepEqual(a.add(b).toArray(), [4, 4, 4]);
  assert.deepEqual(a.subtract(b).toArray(), [-2, 0, 2]);
}, { tags: ['vector', 'command-window', 'runtime-numeric'] });

tests.add('Vector interpolation and offsets apply each axis independently', function(assert) {
  const start = jsl.vec.new(1, 2, 3);
  const end = jsl.vec.new(3, 6, 13);
  assert.deepEqual(start.interpolate(end, 0.5).toArray(), [2, 4, 8]);
  assert.deepEqual(start.interpolate(end, 1).toArray(), end.toArray());
  assert.deepEqual(start.offset(4).toArray(), [5, 2, 3]);
  assert.deepEqual(start.offset(4, -2, 5).toArray(), [5, 0, 8]);
  assert.deepEqual(start.offset({ x: 4, y: 0, z: -3 }).toArray(), [5, 2, 0]);
}, { tags: ['vector', 'command-window', 'runtime-numeric'] });

tests.add('vector row and column conversion returns the requested matrix orientation', function(assert) {
  const vector = jsl.vec.new(1, 2, 3);
  const row = vector.toRowMatrix();
  const column = vector.toColMatrix();
  assert.deepEqual([row.rows, row.cols, row.data], [1, 3, [1, 2, 3]]);
  assert.deepEqual([column.rows, column.cols, column.data], [3, 1, [1, 2, 3]]);
  assert.deepEqual(vector.toMatrix().size(), [3, 1]);
}, { tags: ['vector', 'command-window', 'runtime-numeric'] });

tests.add('Vector products and angles agree for orthogonal axes', function(assert) {
  const x = jsl.vec.new(1, 0, 0);
  const y = jsl.vec.new(0, 1, 0);
  assert.equal(x.dot(y), 0);
  assert.deepEqual(x.cross(y).toArray(), [0, 0, 1]);
  assert.approx(x.angleTo(y), 90, 1e-10);
  assert.approx(jsl.inter.array.angleVectors(x.toArray(), y.toArray()), Math.PI / 2, 1e-12);
}, { tags: ['vector', 'command-window', 'runtime-numeric'] });

tests.add('Vector length, normalization and projection follow Euclidean geometry', function(assert) {
  const v = jsl.vec.new(3, 4, 0);
  const x = jsl.vec.new(1, 0, 0);
  assert.approx(v.length(), 5, 1e-12);
  assert.approx(v.norm(), 5, 1e-12);
  assert.deepEqual(v.projectTo(x).toArray(), [3, 0, 0]);
  const out = jsl.vec.new(5, 0, 0).normalize();
  assert.approx(out.length(), 1, 1e-12);
  assert.deepEqual(out.toArray(), [1, 0, 0]);
}, { tags: ['vector', 'command-window', 'runtime-numeric'] });

tests.add('polar and spherical constructors produce expected vectors', function(assert) {
  var polar = jsl.vec.polar(2, Math.PI / 2);
  assert.approx(polar.x, 0, 1e-12);
  assert.approx(polar.y, 2, 1e-12);
  var spherical = jsl.vec.spherical(1, 0, Math.PI / 2);
  assert.approx(spherical.x, 0, 1e-12);
  assert.approx(spherical.y, 0, 1e-12);
  assert.approx(spherical.z, 1, 1e-12);
}, { tags: ['vector', 'command-window', 'runtime-numeric'] });

tests.add('vector magnitudes stay finite and nonzero for large and tiny components', function(assert) {
  const origin = jsl.vec.new(0, 0, 0);
  for(const scale of [1e200, 1e-200]) {
    const diagonal = jsl.vec.new(scale, 0, scale);
    assert.approx(diagonal.length() / scale, Math.SQRT2, 1e-12);
    assert.approx(diagonal.distance(origin) / scale, Math.SQRT2, 1e-12);
    assert.approx(diagonal.normalize().length(), 1, 1e-12);
    assert.approx(diagonal.angles()[1], 45, 1e-12);
  }
}, { tags: ['vector', 'command-window', 'runtime-numeric'] });

tests.add('vector directions and projections remain accurate over the finite numeric range', function(assert) {
  const { array, vec } = jsl.inter;
  const diagonal = [Number.MAX_VALUE, Number.MAX_VALUE, 0];
  const unit = 1 / Math.SQRT2;
  for(const normalized of [array.normalizeVector(diagonal), vec.new(diagonal).normalize().toArray(),
    array.normalizeVector([Number.MIN_VALUE, Number.MIN_VALUE, 0])]) {
    assert.approx(normalized[0], unit, 1e-12);
    assert.approx(normalized[1], unit, 1e-12);
    assert.equal(normalized[2], 0);
  }
  for(const scale of [1e200, 1e-200]) {
    const a = [scale, 0, 0];
    const b = [scale, scale, 0];
    assert.approx(array.angleVectors(a, b), Math.PI / 4, 1e-12);
    assert.approx(vec.new(a).angleTo(vec.new(b)), 45, 1e-12);
    assert.deepEqual(vec.new(3, 4, 0).projectTo(vec.new(scale, 0, 0)).toArray(), [3, 0, 0]);
  }
  assert.approx(array.angleVectors([1, 0, 0], [1, 1e-12, 0]), 1e-12, 1e-16);
  const projected = vec.new(diagonal).projectTo(vec.new(1, 1, 0));
  assert.approx(projected.x / Number.MAX_VALUE, 1, 1e-12);
  assert.approx(projected.y / Number.MAX_VALUE, 1, 1e-12);
}, { tags: ['vector', 'command-window', 'runtime-numeric'] });

tests.add('vector angles remain real for parallel and antiparallel 3D directions', function(assert) {
  const { array, vec } = jsl.inter;
  const a = vec.new(1, 1, 1);
  const opposite = vec.new(-1, -1, -1);
  assert.equal(a.angleTo(a), 0);
  assert.equal(a.angleTo(opposite), 180);
  assert.equal(array.angleVectors(a.toArray(), a.toArray()), 0);
  assert.equal(array.angleVectors(a.toArray(), opposite.toArray()), Math.PI);
  assert.ok(Number.isNaN(array.angleVectors(a.toArray(), [0, 0, 0])));
}, { tags: ['vector', 'command-window'] });

exports.MODULE_TESTS = tests;
