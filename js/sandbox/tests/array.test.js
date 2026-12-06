/**
 * @file JSLAB array submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');

var tests = new PRDC_JSLAB_TESTS();

tests.add('arrayRand accepts scalar and row bounds and samples in column-major order', function(assert) {
  const { array } = jsl.inter;
  assert.deepEqual(array.arrayRand(1, 9, 2, 3, () => 0.25), [3, 3, 3, 3, 3, 3]);
  const lower = new Float64Array([0, 100]);
  const upper = [10, 200];
  const values = [0, 0.5, 0.75, 0.25];
  let index = 0;
  const samples = array.arrayRand(lower, upper, 2, 2, () => {
    lower[1] = 999;
    upper[0] = 999;
    return values[index++];
  });
  assert.deepEqual(samples, [0, 150, 7.5, 125]);
  assert.equal(index, 4);
  assert.deepEqual(array.arrayRand(0, [10, 20], 2, 2, () => 0.5), [5, 10, 5, 10]);
  assert.deepEqual(array.arrayRand(0, 1, 2, 0, () => assert.fail('Empty output drew a sample')), []);
  assert.throws(() => array.arrayRand([1], [2], 2, 2), RangeError);
}, { tags: ['array', 'command-window'] });

tests.add('averages retain finite results after sum overflow and handle empty inputs', function(assert) {
  const { array } = jsl.inter;
  const large = Number.MAX_VALUE;
  assert.equal(array.average(new Float64Array([large, large])), large);
  assert.equal(array.average([large, large, -large, -large]), 0);
  assert.equal(array.average([1, 2, 3]), 2);
  assert.equal(array.average([1, Infinity]), Infinity);
  assert.ok(Number.isNaN(array.average([])));
  assert.deepEqual(array.averageEM([], 0.5), []);
  assert.deepEqual(array.averageEM([0, 2, 3], 0.5), [0, 1, 2]);
}, { tags: ['array', 'command-window'] });

tests.add('empty tail selections and missing multidimensional entries return empty results', function(assert) {
  const { array } = jsl.inter;
  const values = [[1, 2], , null, [4]];
  assert.deepEqual(array.last(values, 0), []);
  assert.deepEqual(array.last(values, 1), [[4]]);
  assert.deepEqual(array.first(values, 0), []);
  assert.equal(array.getValueAt(values, [0, 1]), 2);
  assert.equal(array.getValueAt(values, [0, 2]), undefined);
  assert.equal(array.getValueAt(values, [1, 0]), undefined);
  assert.equal(array.getVal(values, [2, 0]), undefined);
  assert.equal(array.getVal(values, [-1, 0]), undefined);
}, { tags: ['array', 'command-window'] });

tests.add('reshape validates rectangular input and infers dimensions from every element', function(assert) {
  const inferred = jsl.context._;
  const { array } = jsl.inter;
  const matrix = [[1, 2, 3], [4, 5, 6]];
  assert.deepEqual(array.reshape(matrix, inferred, 2), [[1, 5], [4, 3], [2, 6]]);
  assert.deepEqual(array.reshape(matrix, 1, inferred), [1, 4, 2, 5, 3, 6]);
  assert.deepEqual(array.reshape(new Float64Array([1, 2, 3, 4]), 2, 2), [[1, 3], [2, 4]]);
  assert.deepEqual(array.reshape([], 2, 0), [[], []]);
  assert.deepEqual(array.reshape([], 0, 2), []);
  assert.throws(() => array.reshape([[1, 2], [3, 4, 5]], 2, 2), RangeError);
  assert.throws(() => array.reshape([[1, 2], [3]], 2, 2), RangeError);
  assert.throws(() => array.reshape([1, 2], 0.5, 4), RangeError);
}, { tags: ['array', 'command-window'] });

tests.add('subset helpers retain typed mask indices and preserve unselected entries', function(assert) {
  const { array } = jsl.inter;
  const values = new Float64Array(300);
  const mask = new Uint8Array(values.length);
  mask[1] = mask[256] = 1;
  assert.deepEqual(array.b2i(mask), [1, 256]);

  assert.deepEqual(array.b2i([false, true, , true]), [1, 3]);
  array.setSubB(values, mask, 7);
  assert.equal(values[0], 0);
  assert.equal(values[1], 7);
  assert.equal(values[256], 7);
  assert.equal(values[255], 0);
  array.setSub(values, [1, 256], [3, 4]);
  assert.deepEqual(array.getSubB(values, mask), [3, 4]);
  assert.deepEqual(array.getSub(values, [256, 1, 300]), [4, 3, undefined]);
}, { tags: ['array', 'command-window'] });

tests.add('maxi and mini read each value once and keep the first tied index', function(assert) {
  const { array } = jsl.inter;
  const values = [NaN, -Infinity, 4, -Infinity, Infinity, Infinity];
  let reads = 0;
  const observed = new Proxy(values, {
    get(target, key, receiver) {
      if(typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    }
  });
  assert.deepEqual(array.maxi(observed), [Infinity, 4]);
  assert.equal(reads, values.length);
  reads = 0;
  assert.deepEqual(array.mini(observed), [-Infinity, 1]);
  assert.equal(reads, values.length);
  assert.deepEqual(array.maxi([]), [NaN, -1]);
  assert.deepEqual(array.mini([NaN]), [NaN, -1]);
}, { tags: ['array', 'command-window'] });

tests.add('linspace produces the requested number of points, including single and empty ranges', function(assert) {
  const { array } = jsl.inter;
  const out = array.linspace(0, 1, 5);
  assert.equal(out.length, 5);
  assert.approx(out[0], 0);
  assert.approx(out[4], 1);
  assert.deepEqual(array.linspace(1, 8, 1), [8]);
  assert.deepEqual(array.linspace(8, 1, 1), [1]);
  assert.deepEqual(array.linspace(1, 8, 0), []);
}, { tags: ['array', 'command-window', 'runtime-workspace-data', 'array-gui-compaction'] });

tests.add('meshgrid builds rectangular grids for vectors of different lengths', function(assert) {
  const { array } = jsl.inter;
  assert.deepEqual(array.meshgrid([1, 2], [10, 20, 30]), [
    [[1, 2], [1, 2], [1, 2]],
    [[10, 10], [20, 20], [30, 30]]
  ]);

  const grids = array.meshgrid([1, 2], [10, 20, 30], [100, 200, 300, 400]);
  assert.deepEqual(grids.map(grid => [grid.length, grid[0].length, grid[0][0].length]),
    [[4, 2, 3], [4, 2, 3], [4, 2, 3]]);
  assert.deepEqual(grids.map(grid => grid[3][1]), [[2, 2, 2], [10, 20, 30], [400, 400, 400]]);
}, { tags: ['array', 'command-window'] });

tests.add('colon includes both endpoints and rejects steps that cannot make finite progress', function(assert) {
  const { array } = jsl.inter;
  assert.deepEqual(array.colon(1, 5, 2), [1, 3, 5]);
  assert.deepEqual(array.colon(5, 1, -2), [5, 3, 1]);
  const start = 2 ** 53;
  assert.throws(() => array.colon(start, start + 2, 1), error => error instanceof RangeError);
  assert.throws(() => array.colon(0, Infinity, 1), error => error instanceof RangeError);
  assert.throws(() => array.colon(0, 1, Number.MIN_VALUE), error => error instanceof RangeError);
  assert.deepEqual(array.colon(0, 0, Number.MIN_VALUE), [0]);
  assert.deepEqual(array.colon(0, 2e-16, 1e-16), [0, 1e-16, 2e-16]);
  assert.approx(array.colon(0, .3, .1).at(-1), .3, 1e-14);
}, { tags: ['array', 'command-window', 'runtime-workspace-data', 'array-gui-compaction'] });

tests.add('range validates numbers, strings and BigNumbers while preserving exact sequences', function(assert) {
  const { array } = jsl.inter;
  const start = 2 ** 53;
  for(const args of [[0, Infinity], [start, start + 2, 1], [start - 2, start - 1], ['0:Infinity'],
    [0, 1, Number.MIN_VALUE], [0, 0, Number.MIN_VALUE]]) {
    assert.throws(() => array.range(...args),
      error => error instanceof RangeError);
  }
  assert.deepEqual(array.range(1, 5, 2), [1, 3, 5]);
  assert.deepEqual(array.range('5:-2:1'), [5, 3, 1]);
  assert.deepEqual(array.range(0, 1, 0), []);
  assert.throws(() => array.range('unknown:1'), error => error instanceof SyntaxError);
  for(const values of [[0, 'Infinity'], ['1e100', '1e100'], ['1e50', '1e50'], [0, 1, '1e-100']]) {
    const args = values.map(value => bignumber(value));
    assert.throws(() => array.range(...args),
      error => error instanceof RangeError);
  }
  const exact_start = bignumber('9007199254740992');
  assert.deepEqual(array.range(exact_start, exact_start.plus(32768), 16384).map(String),
    ['9007199254740992', '9007199254757376', '9007199254773760']);
}, { tags: ['array', 'command-window', 'array-gui-compaction'] });

tests.add('elementwise arithmetic supports arrays and scalar addition and subtraction', function(assert) {
  const { array } = jsl.inter;
  assert.deepEqual(array.plus([1, 2, 3], [4, 5, 6]), [5, 7, 9]);
  assert.deepEqual(array.plus([1, 2], 3), [4, 5]);
  assert.deepEqual(array.minus([10, 8, 6], [1, 2, 3]), [9, 6, 3]);
  assert.deepEqual(array.minus([10, 8], 3), [7, 5]);
  assert.deepEqual(array.multiplyEl([1, 2, 3], [2, 3, 4]), [2, 6, 12]);
  assert.deepEqual(array.divideEl([8, 9], [2, 3]), [4, 3]);
}, { tags: ['array', 'command-window', 'runtime-workspace-data', 'array-gui-compaction'] });

tests.add('dot computes products for each column, including one-row and one-column matrices', function(assert) {
  const array = jsl.array;
  assert.equal(array.dot([1, 2], [3, 4]), 11);
  assert.deepEqual(array.dot([1, 2], [3, 4], 1), [11]);
  assert.deepEqual(array.dot([1, 2], [3, 4], 2), [3, 8]);
  assert.deepEqual(array.dot([1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12], 3), [23, 67, 127]);
  assert.deepEqual(array.dot(new Float64Array([1, 2]), new Float64Array([3, 4]), 2), [3, 8]);
  assert.throws(() => array.dot([1, 2, 3], [4, 5, 6], 2), RangeError);
}, { tags: ['array', 'command-window', 'runtime-workspace-data'] });

tests.add('matrix multiplication reads each right-hand value once across output rows', function(assert) {

  const { array } = jsl.inter;
  let reads = 0;
  const right = new Proxy([7, 9, 11, 8, 10, 12], {
    get(target, key, receiver) {
      if(typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    }
  });
  const result = array.multiply([1, 4, 2, 5, 3, 6], right, 2, 3, 2);
  assert.deepEqual(result, [58, 139, 64, 154]);
  assert.equal(reads, 6);
}, { tags: ['array', 'command-window'] });

tests.add('elementWise passes samples from each input in order', function(assert) {

  const { array } = jsl.inter;
  const collect = (...values) => values;
  assert.deepEqual(array.elementWise(collect, [1, 2], new Int16Array([3, 4]), [5, 6]),
    [[1, 3, 5], [2, 4, 6]]);
  assert.deepEqual(array.elementWise(collect, []), []);
}, { tags: ['array', 'command-window'] });

tests.add('matrix norms preserve finite large and small values without changing index order', function(assert) {
  const { array } = jsl.inter;
  const data = new Float64Array([3e200, 4e200, 3e-200, 4e-200, -6, 8]);
  for(const norms of [array.normRow(data, 3, 2), array.normCol(data, 2, 3)]) {
    assert.approx(norms[0] / 5e200, 1);
    assert.approx(norms[1] / 5e-200, 1);
    assert.equal(norms[2], 10);
  }
  assert.deepEqual(array.normRow([Infinity, Infinity, Infinity, NaN], 2, 2), [Infinity, NaN]);
  assert.deepEqual(array.normCol([], 0, 2), [0, 0]);
  assert.deepEqual(array.normRow(new Float64Array(200000).fill(1), 1, 200000), [Math.sqrt(200000)]);
}, { tags: ['array', 'command-window'] });

tests.add('indexOf helpers find elements', function(assert) {
  assert.equal(jsl.array.indexOf([1, 2, 3, 2], 2), 1);
  assert.deepEqual(jsl.array.indexOfAll([1, 2, 3, 2], 2), [1, 3]);
}, { tags: ['array', 'command-window', 'runtime-workspace-data'] });

tests.add('indexOfMulti can search a long sequence of repeated partial matches', function(assert) {

  const { array } = jsl.inter;
  const values = new Uint8Array(60000).fill(1);
  values[values.length - 1] = 2;
  assert.equal(array.indexOfMulti(values, [1, 2]), values.length - 2);
  assert.equal(array.indexOfMulti(values, [1, 3]), -1);
  assert.equal(array.indexOfMulti([1, 1, 2, 1, 2], [1, 2], 2), 3);
}, { tags: ['array', 'command-window'] });

tests.add('indexOfMulti reads a repeated-prefix buffer once instead of retrying failed matches', function(assert) {
  const { array } = jsl.inter;
  const bytes = Array(4096).fill(7);
  const pattern = Array(128).fill(7).concat(9);
  bytes[bytes.length - 1] = 9;
  let reads = 0;
  const observed = new Proxy(bytes, {
    get(target, key, receiver) {
      if(typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    }
  });

  assert.equal(array.indexOfMulti(observed, pattern), bytes.length - pattern.length);
  assert.ok(reads <= bytes.length + 1, 'Read ' + reads + ' buffer elements');
  const sparse = [undefined, 1, undefined, 1];
  delete sparse[0];
  assert.equal(array.indexOfMulti(sparse, [undefined, 1]), 2);
  assert.equal(array.indexOfMulti(sparse, [1, undefined], -3), 1);
}, { tags: ['array', 'command-window'] });

tests.add('moving averages reuse overlapping samples without carrying expired values forward', function(assert) {
  const { array } = jsl.inter;
  const values = Array.from({ length: 4096 }, (_, index) => index);
  let reads = 0;
  const observed = new Proxy(values, {
    get(target, key, receiver) {
      if(typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    }
  });
  const filtered = array.movmean(observed, 801);
  assert.equal(filtered.length, values.length);
  assert.deepEqual([filtered[0], filtered[2000], filtered.at(-1)], [200, 2000, 3895]);
  assert.ok(reads <= 2 * values.length, 'Read ' + reads + ' samples');
  assert.deepEqual(array.averageMoving([1e20, 1, 1, 1], 3).slice(2), [1, 1]);
  assert.deepEqual(array.averageMoving([NaN, 1, 2, 3], 3), [NaN, NaN, 2, 2.5]);
  assert.deepEqual(array.averageMoving([Infinity, -Infinity, 2, 4, 6], 3), [NaN, NaN, -Infinity, 4, 5]);
}, { tags: ['array', 'command-window'] });

tests.add('removeDuplicates removes repeated entries', function(assert) {
  assert.deepEqual(jsl.array.removeDuplicates([1, 1, 2, 3, 2]), [1, 2, 3]);
}, { tags: ['array', 'command-window', 'runtime-workspace-data'] });

tests.add('removing duplicates scans the array once and keeps the first occurrences in order', function(assert) {
  const unique = Array.from({ length: 512 }, (_, value) => value);
  const values = unique.concat([0, 1, NaN, 511]);
  let reads = 0;
  const observed = new Proxy(values, {
    get(target, key, receiver) {
      if(typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    }
  });
  assert.deepEqual(jsl.inter.array.removeDuplicates(observed), unique);
  assert.equal(reads, values.length);
}, { tags: ['array', 'command-window', 'runtime-workspace-data'] });

tests.add('movelr rotates a long array without passing the moved prefix as function arguments', function(assert) {
  const data = Array.from({ length: 256 * 1024 }, (_, index) => index);
  const count = 200000;
  const rotated = jsl.inter.array.movelr(data, count);
  assert.equal(rotated.length, data.length);
  assert.equal(rotated[0], count);
  assert.equal(rotated[data.length - count], 0);
  assert.equal(rotated.at(-1), count - 1);
  assert.equal(data[0], 0);
}, { tags: ['array', 'command-window', 'runtime-workspace-data'] });

tests.add('sorti reads each score once and keeps tied and NaN indices stable', function(assert) {
  const scores = Array.from({ length: 4096 }, (_, index) => index % 251 === 0 ? NaN : (index * 17) % 31);
  let reads = 0;
  const input = new Proxy(scores, {
    get(target, key, receiver) {
      if(typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    }
  });
  const [sorted, indices] = jsl.array.sorti(input);
  const expected = scores.flatMap((score, index) => Number.isNaN(score) ? [] : [index]);
  expected.sort((left, right) => scores[left] - scores[right]);
  expected.push(...scores.flatMap((score, index) => Number.isNaN(score) ? [index] : []));
  assert.deepEqual(indices, expected);
  assert.deepEqual(sorted, expected.map(index => scores[index]));
  assert.equal(reads, scores.length);
}, { tags: ['array', 'command-window', 'runtime-workspace-data'] });

tests.add('normalizeVector returns unit-length vector', function(assert) {
  var out = jsl.array.normalizeVector([3, 4, 0]);
  var norm = Math.sqrt(out[0] * out[0] + out[1] * out[1] + out[2] * out[2]);
  assert.approx(norm, 1, 1e-12);
}, { tags: ['array', 'command-window', 'runtime-workspace-data'] });

tests.add('dotVector computes scalar product', function(assert) {
  assert.equal(jsl.array.dotVector([1, 2, 3], [4, 5, 6]), 32);
}, { tags: ['array', 'command-window', 'runtime-workspace-data'] });

tests.add('transpose2D transposes row-major matrix', function(assert) {
  var out = jsl.array.transpose2D([[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(out, [[1, 4], [2, 5], [3, 6]]);
}, { tags: ['array', 'command-window', 'runtime-workspace-data'] });

tests.add('arrayIntersect returns common values', function(assert) {
  assert.deepEqual(jsl.array.arrayIntersect([1, 2, 3], [2, 3, 4]), [2, 3]);
}, { tags: ['array', 'command-window', 'runtime-workspace-data'] });

tests.add('removeElementProp scans the exclusions once and preserves matching semantics', function(assert) {
  const { array } = jsl.inter;
  const excluded = Array.from({ length: 128 }, (_, index) => index + 1);
  excluded.push(NaN);
  let reads = 0;
  const keys = new Proxy(excluded, {
    get(target, key, receiver) {
      if(typeof key === 'string' && /^[0-9]+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    }
  });
  const kept = [{ id: 0 }, { id: -1 }, { id: 0 }];
  assert.deepEqual(array.removeElementProp([...kept, ...excluded.map(id => ({ id }))], keys, 'id'), kept);
  assert.equal(reads, excluded.length);
  assert.deepEqual(array.removeElementProp([NaN, undefined, 0, 1, 1], [NaN, , -0]), [1, 1]);
}, { tags: ['array', 'command-window'] });

tests.add('N-D reshape uses column-major order and preserves empty shapes', function(assert) {
  const selector = jsl.context._;
  const { array } = jsl.inter;
  const values = [[1, 3, 5], [2, 4, 6]];
  assert.deepEqual(array.reshape(values, [2, 1, selector]), [[[1, 3, 5]], [[2, 4, 6]]]);
  assert.deepEqual(array.reshape(values, [3, 2]), [[1, 4], [2, 5], [3, 6]]);
  assert.deepEqual(array.reshape(values, 1, 6), [1, 2, 3, 4, 5, 6]);
  const empty = array.reshape([], [0, 2, 3]);
  assert.deepEqual(array.permute(empty, [2, 3, 1]), [[[], [], []], [[], [], []]]);
  assert.deepEqual(array.reshape(new Float64Array([1, 2]), [1, [], 1]), [[[1], [2]]]);
}, { tags: ['matlab-parity-array', 'command-window'] });

tests.add('N-D permutation, grid generation, and page transposition preserve axes', function(assert) {
  const { array } = jsl.inter;
  const input = [[[1, 2], [3, 4]], [[5, 6], [7, 8]]];
  const permuted = array.permute(input, [3, 1, 2]);
  assert.deepEqual(permuted, [[[1, 3], [5, 7]], [[2, 4], [6, 8]]]);
  assert.deepEqual(array.ipermute(permuted, [3, 1, 2]), input);
  assert.deepEqual(array.pagetranspose(input), [[[1, 2], [5, 6]], [[3, 4], [7, 8]]]);
  const [x, y, z] = array.ndgrid([1, 2], new Float64Array([10, 20]), [100, 200, 300]);
  assert.deepEqual(x, [[[1, 1, 1], [1, 1, 1]], [[2, 2, 2], [2, 2, 2]]]);
  assert.deepEqual(y, [[[10, 10, 10], [20, 20, 20]], [[10, 10, 10], [20, 20, 20]]]);
  assert.deepEqual(z, [[[100, 200, 300], [100, 200, 300]], [[100, 200, 300], [100, 200, 300]]]);
  for(const invalid of [() => array.permute(input, [1, 1, 3]), () => array.reshape([[1], [2, 3]], [1, 3])]) {
    let rejected = false;
    try {
      invalid();
    } catch(error) {
      rejected = error instanceof RangeError;
    }
    assert.equal(rejected, true);
  }
}, { tags: ['matlab-parity-array', 'command-window'] });

tests.add('N-D array operations handle separate dimensions, vector orientations, and implicit singleton axes', function(assert) {
  const infer = jsl.context._;
  const { array } = jsl.inter;
  const input = array.reshape(new Float64Array([1, 2, 3, 4, 5, 6, 7, 8]), 2, 2, []);
  assert.deepEqual(input, [[[1, 5], [3, 7]], [[2, 6], [4, 8]]]);
  assert.deepEqual(array.reshape(input, 4, 2), [[1, 5], [2, 6], [3, 7], [4, 8]]);
  assert.deepEqual(array.reshape(input, 1, infer), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(array.reshape(input, new Uint32Array([1, 8])), [[1, 2, 3, 4, 5, 6, 7, 8]]);
  assert.deepEqual(array.reshape([1, 2], [1, 2], undefined), [[1, 2]]);
  assert.deepEqual(array.reshape([new Float64Array([1, 3]), new Float64Array([2, 4])], 1, []), [1, 2, 3, 4]);
  assert.deepEqual(array.reshape(5, 1, 1, 1), [[[5]]]);
  assert.throws(() => array.reshape(input, 1, [], []), RangeError);
  const empty = array.reshape([], 0, 2);
  assert.deepEqual(array.pagetranspose(empty), [[], []]);
  assert.deepEqual(array._shapeND(array.reshape(empty, 2, 0, 3)), [2, 0, 3]);
  const matrix = [[1, 3, 5], [2, 4, 6]];
  const permutation = new Uint32Array([2, 1]);
  const transpose = array.permute(array.reshape(matrix, 2, 3, 1), permutation);
  assert.deepEqual(transpose, [[1, 2], [3, 4], [5, 6]]);
  assert.deepEqual(array.ipermute(transpose, permutation), matrix);
  transpose[0][0] = 10;
  assert.equal(matrix[0][0], 1);
  assert.throws(() => array.permute(input, permutation), RangeError);
  const [x, y, z] = array.ndgrid([[1], [3]], [[2, 4, 6]], 11);
  assert.deepEqual(x, [[[1], [1], [1]], [[3], [3], [3]]]);
  assert.deepEqual(y, [[[2], [4], [6]], [[2], [4], [6]]]);
  assert.deepEqual(z, [[[11], [11], [11]], [[11], [11], [11]]]);
  assert.deepEqual(array.ndgrid([1, 3], { Dimensions: 2 }), [[[1, 1], [3, 3]], [[1, 3], [1, 3]]]);
  assert.deepEqual(array._shapeND(array.ndgrid([], [2, 4, 6])[0]), [0, 3]);
  assert.throws(() => array.ndgrid([[1, 2], [3, 4]], [2, 4]), TypeError);
}, { tags: ['matlab-parity-array-shapes', 'command-window'] });

exports.MODULE_TESTS = tests;
