/**
 * @file JSLAB math submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('degree-based trig helpers match expected values', function(assert) {
  assert.approx(jsl.math.sind(30), 0.5, 1e-12);
  assert.approx(jsl.math.cosd(60), 0.5, 1e-12);
  assert.approx(jsl.math.tand(45), 1, 1e-12);
  assert.approx(jsl.math.atan2d(1, 1), 45, 1e-12);
}, { tags: ['unit', 'math'] });

tests.add('poly builds polynomial from roots', function(assert) {
  // (x - 1)(x - 2) = x^2 - 3x + 2
  var p = jsl.math.poly([1, 2]);
  assert.deepEqual(p, [1, -3, 2]);
}, { tags: ['unit', 'math'] });

tests.add('polyval evaluates polynomial coefficients', function(assert) {
  var y = jsl.math.polyval([2, -3, 1], [0, 1, 2]); // 2x^2 - 3x + 1
  assert.deepEqual(y, [1, 0, 3]);
}, { tags: ['unit', 'math'] });

tests.add('polyval reads each sample once regardless of polynomial degree', function(assert) {
  const { PRDC_JSLAB_LIB_MATH } = require('../math');
  const math = new PRDC_JSLAB_LIB_MATH({ inter: { env: {} } });
  const samples = [-1, 0, 1, 2];
  let reads = 0;
  const input = new Proxy(samples, {
    get(target, key, receiver) {
      if(typeof key === 'string' && /^[0-9]+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    }
  });
  assert.deepEqual(math.polyval([2, -3, 1, 0], input), [-6, 0, 0, 6]);
  assert.equal(reads, samples.length);
  assert.deepEqual(math.polyval([5], input), [5, 5, 5, 5]);
  assert.equal(reads, samples.length);
  assert.deepEqual(math.polyval([2, -3, 1], new Float64Array([0, 1, 2])), [1, 0, 3]);
}, { tags: ['unit', 'math'] });

tests.add('polynomial construction handles empty roots and validates every matrix row', function(assert) {
  const { math, lang } = jsl.inter;
  assert.deepEqual(math.poly([]), [1]);
  assert.deepEqual(math.poly(new Float64Array([1, 2, 3])), [1, -6, 11, -6]);
  assert.deepEqual(math.poly([[1, 2], [3, 4]]), [1, -5, -2]);
  assert.deepEqual(math.charpoly([[5]]), [1, -5]);
  for(const matrix of [[[], []], [[1, 2], [3]], [[1, 2], ,]]) {
    assert.throws(() => math.poly(matrix), lang.string(271));
  }
  assert.throws(() => math.charpoly([]), lang.string(271));
}, { tags: ['unit', 'math'] });

tests.add('workspace trapezoidal integration uses the actual spacing of typed samples', function(assert) {
  const x = new Float64Array([0, 2, 5]);
  const y = new Float64Array([4, 6, 10]);
  assert.equal(jsl.context.trapz(y, x), 34);
  assert.deepEqual(jsl.context.cumtrapz(y, x), [0, 10, 34]);
}, { tags: ['unit', 'math'] });

tests.add('magnitude returns absolute magnitude', function(assert) {
  assert.equal(jsl.math.magnitude(-1234), 1234);
  assert.equal(jsl.math.magnitude({ real: 3, imag: 4 }), 5);
}, { tags: ['unit', 'math'] });

tests.add('math extrema use complex ordering across all samples when a complex value is present', function(assert) {
  const { math } = jsl.inter;
  const lower_imaginary = { real: 3, imag: -4 };
  const higher_imaginary = { real: 3, imag: 4 };
  const near_origin = { real: 1, imag: 1 };
  const invalid = { real: NaN, imag: 0 };
  assert.equal(math.min([higher_imaginary, invalid, lower_imaginary]), lower_imaginary);
  assert.equal(math.max([lower_imaginary, invalid, higher_imaginary]), higher_imaginary);
  assert.equal(math.min([-100, near_origin, 1, NaN]), 1);
  assert.equal(math.max([-100, near_origin, 1, NaN]), -100);
  assert.equal(math.min([-100, 1, NaN]), -100);
  assert.equal(math.max([-100, 1, NaN]), 1);
}, { tags: ['unit', 'math'] });

tests.add('clamp constrains value into range', function(assert) {
  assert.equal(jsl.math.clamp(5, 0, 3), 3);
  assert.equal(jsl.math.clamp(-2, 0, 3), 0);
  assert.equal(jsl.math.clamp(2, 0, 3), 2);
}, { tags: ['unit', 'math'] });

tests.add('real and imag extract complex components', function(assert) {
  var c = { real: 3, imag: -4 };
  assert.equal(jsl.math.real(c), 3);
  assert.equal(jsl.math.imag(c), -4);
}, { tags: ['unit', 'math'] });

tests.add('mse computes mean squared error', function(assert) {
  assert.approx(jsl.math.mse([1, 2, 3], [1, 3, 2]), 2 / 3, 1e-12);
}, { tags: ['unit', 'math'] });

tests.add('gridGradient handles single axes, nonuniform spacing and missing samples', function(assert) {
  const { math } = jsl;
  assert.deepEqual(math.gridGradient([0, 1, 4], [0], [[0, 2, 8]], 1), [[[2, 2, 2]], [[0, 0, 0]]]);
  assert.deepEqual(math.gridGradient([0], [0, 2, 6], [[0], [6], [18]], 1),
    [[[0], [0], [0]], [[3], [3], [3]]]);
  assert.deepEqual(math.gridGradient([0, 1, 4], [0], [[0, NaN, 8]], 1), [[[0, 2, 0]], [[0, 0, 0]]]);
  assert.deepEqual(math.gridGradient([0, 2], [0, 3], [[0, 4], [9, 13]], 10000),
    [[[2, 2], [2, 2]], [[3, 3], [3, 3]]]);
  assert.deepEqual(math.gridGradient([], [], []), [[], []]);
  const [, , extrapolated] = math.gridData([0, 1, 0], [0, 0, 1], [0, 1, 2],
    [0, 0.2, 1], [0, 0.3, 1], 'linear', { Ngx: 1, Ngy: 1, N_a: 3 });
  assert.approx(extrapolated[2][2], 3, 1e-12);
}, { tags: ['unit', 'math'] });

tests.add('gridGradient scans a whole-grid neighborhood once', function(assert) {
  const { PRDC_JSLAB_LIB_MATH } = require('../math');
  let allocations = 0;
  let reads = 0;
  const array = {
    zeros(rows, cols) {
      const track_reads = allocations++ < 2;
      return Array.from({ length: rows }, () => {
        const row = Array(cols).fill(0);
        if(!track_reads) return row;
        return new Proxy(row, {
          get(target, key, receiver) {
            if(typeof key === 'string' && /^\d+$/.test(key)) reads++;
            return Reflect.get(target, key, receiver);
          }
        });
      });
    }
  };
  const math = new PRDC_JSLAB_LIB_MATH({ inter: { env: {}, array } });
  const x = Array.from({ length: 10 }, (_, index) => index);
  const y = Array.from({ length: 12 }, (_, index) => index);
  const z = y.map(row => x.map(col => 2 * col + 3 * row));

  const [gx, gy] = math.gridGradient(x, y, z, Infinity);

  assert.deepEqual(gx, y.map(() => x.map(() => 2)));
  assert.deepEqual(gy, y.map(() => x.map(() => 3)));
  assert.equal(reads, 2 * x.length * y.length);
}, { tags: ['unit', 'math'] });

tests.add('gridData assigns query axes to partitions without rescanning the full grid', function(assert) {
  const axis = Array.from({ length: 25 }, (_, index) => index / 24);
  let y_reads = 0;
  const y_query = new Proxy(axis, {
    get(target, key, receiver) {
      if(typeof key === 'string' && /^\d+$/.test(key)) y_reads++;
      return Reflect.get(target, key, receiver);
    }
  });
  const x = [0, 1, 0, 1], y = [0, 0, 1, 1], z = [0, 1, 2, 3];
  const options = { Ngx: 4, Ngy: 4, k_e: 4, extrap: false };
  const [, , grid] = jsl.math.gridData(x, y, z, axis, y_query, 'nearest', options);
  assert.deepEqual(grid, axis.map(y => axis.map(x => Number(x > 0.5) + 2 * Number(y > 0.5))));
  assert.ok(y_reads < 1000, `Read ${y_reads} query Y coordinates.`);
  const [, , linear] = jsl.math.gridData(x, y, z, axis, axis, 'linear', options);
  for(let row = 0; row < axis.length; row++) {
    for(let column = 0; column < axis.length; column++) {
      assert.approx(linear[row][column], axis[column] + 2 * axis[row], 1e-12);
    }
  }
}, { tags: ['unit', 'math'] });

tests.add('gridData preserves descending and unsorted query axis order', function(assert) {
  const x = [0, 1, 0, 1], y = [0, 0, 1, 1], values = [0, 1, 2, 3];
  const x_query = [0.5, 1, 0], y_query = [1, 0];
  const options = { Ngx: 2, Ngy: 2, k_e: 2, extrap: false };
  const [, , linear] = jsl.math.gridData(x, y, values, x_query, y_query, 'linear', options);
  assert.deepEqual(linear, [[2.5, 3, 2], [0.5, 1, 0]]);
  const [, , nearest] = jsl.math.gridData(x, y, values, x_query, y_query, 'nearest', options);
  assert.deepEqual(nearest, [[2, 3, 2], [0, 1, 0]]);
}, { tags: ['unit', 'math'] });

tests.add('grid inverse search reads typed rows and keeps a root between missing samples', function(assert) {
  const { PRDC_JSLAB_LIB_MATH } = require('../math');
  const math = new PRDC_JSLAB_LIB_MATH({ _isNaN: Number.isNaN, inter: { env: {} } });
  const axis = new Float64Array([0, 1, 2]);
  const rows = [[NaN, NaN, NaN], [1, 2, 3], [NaN, NaN, NaN]];
  for(const grid of [rows, rows.map(row => new Float64Array(row))]) {
    assert.deepEqual(math.gridSolveYforXZ(axis, axis, grid, 0.5, 1.5), [1]);
    assert.deepEqual(math.gridSolveXforYZ(axis, axis, grid, 1, 2.5), [1.5]);
  }
}, { tags: ['unit', 'math'] });

tests.add('grid inverse search includes both edges and clamps outside coordinates only on request', function(assert) {
  const { PRDC_JSLAB_LIB_MATH } = require('../math');
  const math = new PRDC_JSLAB_LIB_MATH({ _isNaN: Number.isNaN, inter: { env: {} } });
  const axis = [0, 1];
  const grid = [[0, 1], [2, 3]];
  assert.deepEqual(math.gridSolveYforXZ(axis, axis, grid, 0, 1), [0.5]);
  assert.deepEqual(math.gridSolveYforXZ(axis, axis, grid, 1, 2), [0.5]);
  assert.deepEqual(math.gridSolveXforYZ(axis, axis, grid, 0, 0.25), [0.25]);
  assert.deepEqual(math.gridSolveXforYZ(axis, axis, grid, 1, 2.75), [0.75]);
  assert.deepEqual(math.gridSolveYforXZ(axis, axis, grid, -1, 1), []);
  assert.deepEqual(math.gridSolveXforYZ(axis, axis, grid, 2, 2.75), []);
  assert.deepEqual(math.gridSolveYforXZ(axis, axis, grid, -1, 1, { extrap: true }), [0.5]);
  assert.deepEqual(math.gridSolveXforYZ(axis, axis, grid, 2, 2.75, { extrap: true }), [0.75]);
}, { tags: ['unit', 'math'] });

tests.add('flat-grid inverse search rejects scattered samples before building a dense grid', function(assert) {
  const { PRDC_JSLAB_LIB_MATH } = require('../math');
  const math = new PRDC_JSLAB_LIB_MATH({ _isNaN: Number.isNaN, inter: { env: {} } });
  const x = Float64Array.from({ length: 300 }, (_, i) => i);
  const y = x.map(i => i * 2);
  const z = new Proxy(new Array(x.length), {
    get(samples, property) {
      if(property === 'length' || property === '0') return samples[property];
      throw Error('Sparse samples entered dense grid construction');
    }
  });
  assert.deepEqual(math.gridSolveYforXZ(x, y, z, 0, 2), []);

  const input = [[0, 1, 0, 0], [0, 0, 1, 1], [0, 1, 2, 4]];
  assert.deepEqual(math.gridSolveYforXZ(...input, 0, 2, { minFill: 0.8 }), []);
  assert.deepEqual(math.gridSolveYforXZ(...input, 0, 2, { allowMissing: true }), [0.5]);
  const grid = math.buildGridFromFlat(...input);
  assert.deepEqual(grid.Z, [[0, 1], [4, NaN]]);
  assert.deepEqual(grid.filled, [[true, true], [true, false]]);
}, { tags: ['unit', 'math'] });

tests.add('interp searches ordered batches without scanning all samples per query', function(assert) {
  const { PRDC_JSLAB_LIB_MATH } = require('../math');
  const math = new PRDC_JSLAB_LIB_MATH({ inter: { env: {} } });
  const points = Array.from({ length: 2048 }, (_, index) => index);
  let reads = 0;
  const x = new Proxy(points, {
    get(target, key, receiver) {
      if(typeof key === 'string' && /^[0-9]+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    }
  });
  const query = Array.from({ length: 512 }, (_, index) => 3 * index + 0.5);
  assert.deepEqual(math.interp(x, points.map(value => 2 * value), query), query.map(value => 2 * value));
  assert.ok(reads < 16000, `Read ${reads} sample coordinates.`);

  const samples = [0, 1, 1, 2];
  const values = [0, 10, 20, 30];
  const positions = [-1, 0.5, 1, 1.5, 3];
  assert.deepEqual(math.interp(samples, values, positions, 'extrap'), [-10, 5, 20, 25, 40]);
  assert.deepEqual(math.interp([2, 1, 0, 1], [30, 10, 0, 20], [0.5, 1, 1.5]), [5, 20, 25]);
  assert.deepEqual(math.interp([2, 1, 0, 1], [30, 10, 0, 20], positions, 'extrap'), [-10, 5, 20, 25, 40]);
  assert.deepEqual(math.interp([0, 0, 1, 2, 2], [0, 1, 10, 20, 21], [-1, 3], 'extrap'), [-10, 32]);
  assert.equal(math.interp([0, 1e200], [0, 1e200], 2e200, 'extrap'), 2e200);
}, { tags: ['unit', 'math'] });

tests.add('interp searches ordered typed-array samples without rescanning each query', function(assert) {
  const { PRDC_JSLAB_LIB_MATH } = require('../math');
  const math = new PRDC_JSLAB_LIB_MATH({ inter: { env: {} } });
  const samples = Float64Array.from({ length: 2048 }, (_, index) => index);
  const values = samples.map(value => 2 * value);
  const positions = Array.from({ length: 512 }, (_, index) => 3 * index + 0.5);
  let scans = 0;
  samples.lastIndexOf = function(...args) {
    scans++;
    return Reflect.apply(Float64Array.prototype.lastIndexOf, this, args);
  };

  assert.deepEqual(math.interp(samples, values, positions), positions.map(value => 2 * value));
  assert.equal(scans, 0);
}, { tags: ['unit', 'math'] });

tests.add('interpolation keeps finite results when intermediate arithmetic overflows or underflows', function(assert) {
  const { PRDC_JSLAB_LIB_MATH } = require('../math');
  const math = new PRDC_JSLAB_LIB_MATH({ inter: { env: {} } });
  assert.equal(math.interp([0, 1e200], [0, 1e200], 5e199), 5e199);
  assert.deepEqual(math.interp([0, 1e200], [0, 1e200], [2.5e199, 7.5e199]), [2.5e199, 7.5e199]);
  assert.equal(math.interp([0, 1e-300], [0, 1e-300], 5e-301), 5e-301);
  assert.approx(math.interp([0, 1e308], [0, 1e308], 1e-300) / 1e-300, 1, 1e-12);

  const large = Number.MAX_VALUE;
  assert.equal(math.interp([-large, large], [0, 4], 0), 2);
  assert.equal(math.interp([0, 2], [-large, large], 1), 0);
  assert.equal(math.interp([-large, large], [-large, large], 0), 0);
}, { tags: ['unit', 'math'] });

exports.MODULE_TESTS = tests;
