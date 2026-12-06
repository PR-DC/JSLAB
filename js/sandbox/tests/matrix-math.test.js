/**
 * @file JSLAB matrix math submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('matrix constructor and size accessors work', function(assert) {
  var A = jsl.mat.new([[1, 2], [3, 4]]);
  assert.deepEqual(A.size(), [2, 2]);
  assert.equal(A.numel(), 4);
  assert.deepEqual(A.toArray(), [[1, 2], [3, 4]]);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('transpose swaps rows and columns', function(assert) {
  var A = jsl.mat.new([[1, 2, 3], [4, 5, 6]]);
  var T = A.transpose();
  assert.deepEqual(T.size(), [3, 2]);
  assert.deepEqual(T.toArray(), [[1, 4], [2, 5], [3, 6]]);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('identity matrix behaves as multiplicative identity', function(assert) {
  var A = jsl.mat.new([[2, 0], [1, 3]]);
  var I = jsl.mat.eye(2);
  assert.deepEqual(A.multiply(I).toArray(), A.toArray());
  assert.deepEqual(I.multiply(A).toArray(), A.toArray());
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('det computes determinant of 2x2 matrix', function(assert) {
  var A = jsl.mat.new([[1, 2], [3, 4]]);
  assert.approx(A.det(), -2, 1e-12);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('inv computes matrix inverse', function(assert) {
  var A = jsl.mat.new([[4, 7], [2, 6]]);
  var A_inv = A.inv();
  var prod = A.multiply(A_inv).toArray();
  assert.approx(prod[0][0], 1, 1e-10);
  assert.approx(prod[0][1], 0, 1e-10);
  assert.approx(prod[1][0], 0, 1e-10);
  assert.approx(prod[1][1], 1, 1e-10);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('linsolve solves linear system', function(assert) {
  // [2 1; 1 3] * [x;y] = [8;13] => x=2.2, y=3.6
  var A = jsl.mat.new([[2, 1], [1, 3]]);
  var B = jsl.mat.new([8, 13], 2, 1);
  var X = A.linsolve(B).toArray();
  assert.approx(X[0], 2.2, 1e-10);
  assert.approx(X[1], 3.6, 1e-10);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('linsolve preserves a square coefficient matrix for one unknown', function(assert) {
  assert.deepEqual(jsl.array.linsolve([2], [8], 1), [4]);
  const matrix = jsl.mat.new([[2]]);
  const result = matrix.linsolve(jsl.mat.new([[8]]));
  assert.deepEqual(result.toArray(), [4]);
  assert.equal(result.rows, 1);
  assert.equal(result.cols, 1);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('inverse, powers and exponential keep a one-by-one matrix shape', function(assert) {
  const A = jsl.mat.new([[2]]);
  assert.deepEqual(A.toArray(), [2]);
  for(const [result, expected] of [[A.inv(), 0.5], [A.powm(3), 8], [A.expm(), Math.exp(2)]]) {
    assert.equal(result.rows, 1);
    assert.equal(result.cols, 1);
    assert.approx(result.toArray()[0], expected, 1e-10);
  }
  assert.equal(A.det(), 2);
  assert.equal(A.trace(), 2);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('element-wise operations work with scalars and matrices', function(assert) {
  var A = jsl.mat.new([[1, 2], [3, 4]]);
  var B = jsl.mat.new([[2, 2], [2, 2]]);
  assert.deepEqual(A.multiplyEl(2).toArray(), [[2, 4], [6, 8]]);
  assert.deepEqual(A.divideEl(2).toArray(), [[0.5, 1], [1.5, 2]]);
  assert.deepEqual(A.multiplyEl(B).toArray(), [[2, 4], [6, 8]]);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('reshape preserves element order in column-major layout', function(assert) {
  var A = jsl.mat.new([[1, 2], [3, 4]]);
  var B = A.reshape(1, 4);
  assert.deepEqual(B.toArray(), [1, 3, 2, 4]);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('matrix reshape resolves inferred dimensions and copies column-major data', function(assert) {
  const inferred = jsl.context._;
  const matrix = jsl.mat.new([[1, 2, 3], [4, 5, 6]]);
  const tall = matrix.reshape(inferred, 2);
  const wide = matrix.reshape(1, inferred);
  assert.deepEqual(tall.size(), [3, 2]);
  assert.deepEqual(tall.toArray(), [[1, 5], [4, 3], [2, 6]]);
  assert.deepEqual(wide.size(), [1, 6]);
  assert.deepEqual(wide.toArray(), [1, 4, 2, 5, 3, 6]);
  tall.setSub(0, 99);
  assert.deepEqual(matrix.toArray(), [[1, 2, 3], [4, 5, 6]]);
  assert.throws(() => matrix.reshape(inferred, 4), RangeError);
  assert.throws(() => matrix.reshape(inferred, inferred), RangeError);
  assert.deepEqual(jsl.mat.zeros(0, 2).reshape(inferred, 3).size(), [0, 3]);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('matrix arithmetic rejects incompatible dimensions even if element counts match', function(assert) {
  const { mat } = jsl;
  const matrix = mat.new([[1, 2, 3], [4, 5, 6]]);
  const transposed = matrix.transpose();
  for(const name of ['add', 'plus', 'subtract', 'minus', 'multiplyEl', 'divideEl']) {
    assert.throws(() => matrix[name](transposed), RangeError);
  }
  assert.throws(() => matrix.multiply(mat.ones(2, 2)), RangeError);
  assert.throws(() => matrix.multiply(mat.ones(4, 2)), RangeError);
  assert.deepEqual(matrix.multiply(transposed).toArray(), [[14, 32], [32, 77]]);
  assert.deepEqual(mat.zeros(2, 0).multiply(mat.zeros(0, 3)).toArray(), [[0, 0, 0], [0, 0, 0]]);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('matrix concatenation validates shared dimensions and preserves empty shapes', function(assert) {
  const mat = jsl.mat;
  const matrix = mat.new([[1, 2], [3, 4]]);
  const right = mat.new([[5, 6, 7], [8, 9, 10]]);
  const below = mat.new([[5, 6], [7, 8], [9, 10]]);

  assert.deepEqual(mat.concatCol(matrix, right).toArray(), [[1, 2, 5, 6, 7], [3, 4, 8, 9, 10]]);
  assert.deepEqual(mat.concatRow(matrix, below).toArray(), [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]]);
  assert.throws(() => mat.concatCol(matrix, below), RangeError);
  assert.throws(() => mat.concatRow(matrix, right), RangeError);
  assert.deepEqual(mat.concatCol(mat.new([], 0, 2), mat.new([], 0, 3)).size(), [0, 5]);
  assert.deepEqual(mat.concatRow(mat.new([], 2, 0), mat.new([], 3, 0)).size(), [5, 0]);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('repmat preserves column-major layout for both rectangular and large repeats', function(assert) {
  const matrix = jsl.mat.new([[1, 2, 3], [4, 5, 6]]);
  const tiled = matrix.repmat(2, 2);
  assert.deepEqual(tiled.size(), [4, 6]);
  assert.deepEqual(tiled.toArray(), [[1, 2, 3, 1, 2, 3], [4, 5, 6, 4, 5, 6],
    [1, 2, 3, 1, 2, 3], [4, 5, 6, 4, 5, 6]]);
  assert.equal(matrix.repmat(1, 1), matrix);

  const repeats = 200000;
  const cell = jsl.mat.new([[7]]);
  const tall = cell.repmat(repeats, 1);
  const wide = cell.repmat(1, repeats);
  assert.deepEqual(tall.size(), [repeats, 1]);
  assert.deepEqual(wide.size(), [1, repeats]);
  assert.equal(tall.data.at(-1), 7);
  assert.equal(wide.data.at(-1), 7);
  assert.deepEqual(jsl.mat.new([], 2, 0).repmat(3, 2).size(), [6, 0]);
  assert.throws(() => cell.repmat(1.5, 1), RangeError);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('matrix row and column extraction work for single-row and single-column matrices', function(assert) {
  const row = jsl.mat.new([[1, 2, 3]]);
  assert.deepEqual(row.row(0), [1, 2, 3]);
  assert.deepEqual(row.column(1), [2]);
  const column = jsl.mat.new([[1], [2], [3]]);
  assert.deepEqual(column.row(1), [2]);
  assert.deepEqual(column.column(0), [1, 2, 3]);

  const matrix = jsl.mat.new([[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(matrix.row(1), [4, 5, 6]);
  assert.deepEqual(matrix.column(2), [3, 6]);
  assert.equal(matrix.row(2), undefined);
  assert.deepEqual(matrix.column(3), [undefined, undefined]);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('getSub with one all-elements selector copies a column-major vector', function(assert) {
  const A = jsl.mat.new([[1, 2, 3], [4, 5, 6]]);
  const all = jsl.context._;
  const selected = A.getSub(all);
  assert.deepEqual(selected.size(), [6, 1]);
  assert.deepEqual(selected.toFlatArray(), [1, 4, 2, 5, 3, 6]);
  selected.setSub(0, 99);
  assert.equal(A.toFlatArray()[0], 1);
}, { tags: ['unit', 'matrix', 'command-window'] });

tests.add('empty matrix selections and fill operations preserve explicit dimensions', function(assert) {
  const { mat, context } = jsl;
  const matrix = mat.new([[1, 2, 3], [4, 5, 6]]);
  const no_columns = matrix.getSub(context._, []);
  assert.deepEqual(no_columns.size(), [2, 0]);
  assert.deepEqual(no_columns.toArray(), [[], []]);
  assert.deepEqual(no_columns.row(1), []);

  const no_rows = matrix.getSub([], context._);
  assert.deepEqual(no_rows.size(), [0, 3]);
  assert.deepEqual(no_rows.column(1), []);
  assert.deepEqual(no_rows.getSub(context._, context._).size(), [0, 3]);
  assert.deepEqual(mat.new([]).size(), [0, 0]);

  for(const empty of [mat.zeros(2, 0), mat.ones(2, 0), mat.NaNs(2, 0), mat.fill(7, 2, 0)]) {
    assert.deepEqual(empty.size(), [2, 0]);
    assert.equal(empty.numel(), 0);
  }
  assert.deepEqual(mat.zeros(2).toArray(), [[0, 0], [0, 0]]);
}, { tags: ['unit', 'matrix', 'command-window'] });

exports.MODULE_TESTS = tests;
