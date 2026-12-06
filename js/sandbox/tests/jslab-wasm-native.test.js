/**
 * @file JSLAB compiled numerical WebAssembly tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('node:fs');
const path = require('node:path');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('ckmeans matches exhaustive optimal partitions of small unsorted inputs', async function(assert) {
  const math = jsl.inter.math;
  const cost = group => {
    const mean = group.reduce((sum, value) => sum + value, 0) / group.length;
    return group.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  };
  const brute = (sorted, groups) => {
    if(groups === 1) return cost(sorted);
    let best = Infinity;
    for(let cut = 1; cut <= sorted.length - groups + 1; cut++) {
      best = Math.min(best, cost(sorted.slice(0, cut)) + brute(sorted.slice(cut), groups - 1));
    }
    return best;
  };
  const random = jsl.inter.env.seedRandom('ckmeans optimum');
  for(let iteration = 0; iteration < 50; iteration++) {
    const X = Array.from({ length: 7 }, () => Math.floor(random() * 20) - 10);
    const sorted = X.slice().sort((a, b) => a - b);
    const clusters = math.ckmeans(X, 3);
    assert.deepEqual(clusters.flat(), sorted);
    assert.approx(clusters.reduce((sum, group) => sum + cost(group), 0), brute(sorted, 3), 1e-9);
  }
  assert.deepEqual(math.ckmeans(new Float64Array([3, 3, 3]), 2), [[3, 3, 3]]);
  assert.deepEqual(math.ckmeans([12, -2, 9, -1, 8, -2], 2), [[-2, -2, -1], [8, 9, 12]]);
  assert.throws(() => math.ckmeans([1, NaN], 1));
}, { tags: ['matlab-parity-ckmeans', 'command-window'] });

tests.add('SIMPLS matches analytical regression and reconstructs centered observations', async function(assert) {
  const math = jsl.inter.math;
  const X = [[1, 2], [1, -2], [-1, 2], [-1, -2]];
  const Y = [6, 4, 2, 0];
  const one = math.plsregress(X, Y, 1);
  one.BETA.flat().forEach((value, index) => assert.approx(value, [3, 0.8, 0.8][index], 1e-12));
  assert.approx(one.PCTVAR[0][0], 0.68);
  assert.approx(one.PCTVAR[1][0], 0.64);
  assert.approx(one.MSE[0][0], 5);
  assert.approx(one.MSE[1][0], 5);
  assert.approx(one.MSE[1][1], 1.8);
  const full = math.plsregress(X, Y);
  full.BETA.flat().forEach((value, index) => assert.approx(value, [3, 2, 0.5][index], 1e-10));
  assert.approx(full.XS.reduce((sum, [a, b]) => sum + a * b, 0), 0, 1e-12);
  assert.approx(full.XS.reduce((sum, [a]) => sum + a ** 2, 0), 1, 1e-12);
  assert.approx(full.XS.reduce((sum, [a], row) => sum + a * full.YS[row][1], 0), 0, 1e-10);
  assert.approx(full.stats.T2.reduce((sum, value) => sum + value, 0), 6, 1e-12);
  assert.approx(full.MSE[1][2], 0, 1e-12);
  const no_intercept = math.plsregress(X, Y.map(value => value - 3), 2, { Intercept: false });
  no_intercept.BETA.flat().forEach((value, index) => assert.approx(value, [2, 0.5][index], 1e-10));
  const multiple = math.plsregress(X, Y.map((value, index) => [value, X[index][0] - X[index][1]]));
  const expected = [3, 0, 2, 1, 0.5, -1];
  multiple.BETA.flat().forEach((value, index) => assert.approx(value, expected[index], 1e-10));
  const constant = math.plsregress(X, [7, 7, 7, 7]);
  assert.deepEqual(constant.BETA, [[7], [0], [0]]);
  assert.equal(constant.stats.Rank, 0);
  assert.ok(Number.isNaN(constant.PCTVAR[1][0]));
}, { tags: ['matlab-parity-plsregress', 'command-window'] });

tests.add('linear regression reports coefficients, residuals, and Student prediction intervals', async function(assert) {
  const math = jsl.inter.math;
  const x = [0, 1, 2, 3, 4], y = [1, 2, 1, 4, 4];
  const mdl = math.fitlm(x, y, { PredictorNames: ['measurement'] });
  const reference = [0.8, 0.8];
  assert.deepEqual(mdl.Coefficients.RowNames, ['(Intercept)', 'measurement']);
  mdl.Coefficients.getVariable('Estimate').forEach((value, index) => assert.approx(value, reference[index]));
  assert.equal(mdl.DFE, 3);
  assert.approx(mdl.SSE, 2.8);
  assert.approx(mdl.RMSE, Math.sqrt(2.8 / 3));
  assert.approx(mdl.Rsquared.Ordinary, 6.4 / 9.2);
  assert.approx(mdl.Residuals.getVariable('Raw')[2], -1.4);
  assert.approx(mdl.Coefficients.getVariable('SE')[1], Math.sqrt(2.8 / 30));
  const prediction = mdl.predict([2], { Prediction: 'curve' });
  const width = 3.182446305284263 * Math.sqrt(2.8 / 15);
  assert.approx(prediction.y[0], 2.4);
  assert.approx(prediction.intervals[0][0], 2.4 - width, 1e-9);
  assert.approx(prediction.intervals[0][1], 2.4 + width, 1e-9);
  const observed = mdl.predict([2], { Prediction: 'observation' });
  assert.approx(observed.intervals[0][1], 2.4 + 3.182446305284263 * Math.sqrt(2.8 * 1.2 / 3), 1e-9);
  assert.ok(mdl.Coefficients.getVariable('pValue').every(p => p >= 0 && p <= 1));
}, { tags: ['matlab-parity-linear-model', 'command-window'] });

tests.add('polyfit uses the shared QR solver and retains explicit powers', async function(assert) {
  const math = jsl.inter.math;
  const x = [-2, -1, 0, 1, 2];
  math.polyfit(x, x.map(value => 3 * value * value - 2 * value + 5), 2).forEach((value, i) =>
    assert.approx(value, [3, -2, 5][i], 1e-12));
  math.polyfit(x, x.map(value => 7 + 2 * value ** 3), [3, 0]).forEach((value, i) =>
    assert.approx(value, [7, 2][i], 1e-12));
  assert.approx(math.polyfit(new Float64Array([1, 2, 3]), [1, 4, 7], 0)[0], 4, 1e-12);
  assert.throws(() => math.polyfit([1, 1, 1], [1, 2, 3], 1), /full rank/);
}, { tags: ['matlab-parity-linear-model', 'command-window'] });

tests.add('linear regression handles rank defects, no intercept, and excluded rows', async function(assert) {
  const math = jsl.inter.math;
  const mdl = math.fitlm([[1, 2], [2, 4], [NaN, 6], [4, 8], [5, 10]], [[2, 4, 99, 8, 500]],
    { Intercept: false, Exclude: [5] });
  assert.equal(mdl.Rank, 1);
  assert.equal(mdl.NumObservations, 3);
  assert.ok(Number.isNaN(mdl.Fitted[2]));
  assert.ok(Number.isNaN(mdl.Fitted[4]));
  assert.approx(mdl.predict([6, 12])[0], 12, 1e-10);
  const [x, y] = mdl.Coefficients.getVariable('Estimate');
  assert.ok(x === 0 || y === 0);
  const model = math.fitlm([1e150, 2e150, 3e150], [2, 4, 6], { Intercept: false });
  assert.approx(model.predict([4e150])[0], 8);
}, { tags: ['matlab-parity-linear-model', 'command-window'] });

tests.add('k-means handles seeded replicates, NaNs, and explicit starting centroids', async function(assert) {
  const math = jsl.inter.math;
  const X = [[0, 0], [0, 2], [NaN, 1], [10, 1], [10, 3]];
  const result = math.kmeans(X, [], { Start: [[0, 0], [10, 1]] });
  assert.deepEqual(result.idx, [1, 1, NaN, 2, 2]);
  assert.deepEqual(result.D[2], [NaN, NaN]);
  result.C.flat().forEach((entry, index) => assert.approx(entry, [0, 1, 10, 2][index]));
  assert.approx(result.sumd[0], 2);
  assert.approx(result.sumd[1], 2);
  assert.ok(result.converged);
  const options = { Seed: 'k-means test', Replicates: 3 };
  assert.deepEqual(math.kmeans(X, 2, options), math.kmeans(X, 2, options));
  const pages = [[[0, 10], [0, 1]], [[10, 0], [1, 0]]];
  const repeated = math.kmeans(X, [], { Start: pages });
  assert.approx(repeated.sumd.reduce((sum, value) => sum + value, 0), 4);
}, { tags: ['matlab-parity-kmeans', 'command-window'] });

tests.add('k-means applies all three empty-cluster policies and keeps stable ties', async function(assert) {
  const math = jsl.inter.math;
  assert.throws(() => math.kmeans([0, 0, 0], 2, { EmptyAction: 'error' }), /empty cluster/);
  const drop = math.kmeans([0, 0, 0], 2, { EmptyAction: 'drop' });
  assert.deepEqual(drop.idx, [1, 1, 1]);
  assert.deepEqual(drop.C, [[0], [NaN]]);
  assert.deepEqual(drop.D[0], [0, NaN]);
  const singleton = math.kmeans([0, 0, 0], 3, { EmptyAction: 'singleton' });
  assert.equal(new Set(singleton.idx).size, 3);
  assert.deepEqual(singleton.sumd, [0, 0, 0]);
  assert.ok(singleton.converged);
}, { tags: ['matlab-parity-kmeans', 'command-window'] });

tests.add('workspace exposes linear models, SIMPLS and clustering commands', async function(assert) {
  const model = fitlm([0,1,2,3], [2,5,8,11]);
  const estimates = table2array(model.Coefficients);
  const km = kmeans([[1],[2],[8],[9]], 2, {Start:[[1],[8]]});
  const ck = ckmeans(new Float64Array([9,1,8,2]), 2);
  const pls = plsregress([[1,2],[1,-2],[-1,2],[-1,-2]], [6,4,2,0], 2);
  assert.ok(Math.abs(estimates[0][0] - 2) < 1e-10 && Math.abs(model.predict([5])[0] - 17) < 1e-10 &&
    km.idx.join(',') === '1,1,2,2' && ck[0].join(',') === '1,2' && Math.abs(pls.BETA[2][0] - 0.5) < 1e-10, 'workspace exposes linear models, SIMPLS and clustering commands');
}, { tags: ['matlab-parity-desktop-models', 'command-window'], timeout_ms: 45000 });

tests.add('quaternion algebra and orientation use batched scalar-first Eigen rotations', async function(assert) {
  const geo = jsl.inter.geometry;
  const q = geo.quaternion(1, 2, 3, 4), other = geo.quaternion([9, 8, 7, 6]);
  assert.deepEqual(q.mul(other).compact(), [-52, 16, 54, 32]);
  assert.deepEqual(other.mul(q).compact(), [-52, 36, 14, 52]);
  assert.deepEqual(q.conj().compact(), [1, -2, -3, -4]);
  assert.approx(q.norm(), Math.sqrt(30));
  assert.approx(q.normalize().norm(), 1);
  const product = q.mul(q.inv()).compact();
  product.forEach((value, index) => assert.approx(value, Number(index === 0), 1e-12));
  assert.approx(geo.quaternion([1e-250, 1e-250, 0, 0]).normalize().norm(), 1);
  assert.approx(geo.quaternion([1e250, 1e250, 0, 0]).normalize().norm(), 1);
  assert.throws(() => geo.quaternion(0, 0, 0, 0).inv(), /zero quaternion/);
  assert.deepEqual(geo.quaternion().compact(), []);
  assert.deepEqual(geo.quaternion([1, 0], [0, 1], [0, 0], [0, 0]).compact(),
    [[1, 0, 0, 0], [0, 1, 0, 0]]);
  const spin = geo.quaternion([0, 0, 3, Math.PI / 2], 'axisangle');
  assert.approx(spin.rotatepoint([1, 0, 0])[1], 1, 1e-12);
  assert.approx(spin.rotateframe([1, 0, 0])[1], -1, 1e-12);
  assert.approx(spin.rotatepoint([[1, 0, 0], [0, 1, 0]])[1][0], -1, 1e-12);
  const start = geo.quaternion([1, 0, 0, 0]);
  const track = start.slerp(spin, [0, 0.5, 1]);
  assert.deepEqual(track.compact()[0], [1, 0, 0, 0]);
  assert.approx(track.rotatepoint([1, 0, 0])[1][1], Math.SQRT1_2);
  assert.approx(track.rotatepoint([1, 0, 0])[2][1], 1);
  const equivalent = geo.quaternion(spin.compact().map(value => -value));
  assert.approx(spin.slerp(equivalent, 0.5).rotatepoint([1, 0, 0])[1], 1);
  assert.throws(() => start.slerp(spin, 1.5));
}, { tags: ['matlab-parity-quaternion', 'command-window'] });

tests.add('quaternion rotation conversions match Three.js, MATLAB examples and singular round trips', async function(assert, directory, references) {
  const geo = jsl.inter.geometry;
  const all = ['XYZ', 'ZYX', 'YZX', 'YXZ', 'ZXY', 'XZY', 'XYX', 'XZX', 'YXY', 'YZY', 'ZXZ', 'ZYZ'];
  const compare = (actual, expected) => actual.flat().forEach((value, index) =>
    assert.approx(value, expected.flat()[index], 1e-10));
  const middles = [0.6, -0.4, Math.PI / 2, -Math.PI / 2, 0, Math.PI];
  for(const sequence of all) {
    for(const middle of middles) {
      const angles = [-0.9, middle, 1.1];
      const q = geo.eul2quat(angles, sequence);
      const matrix = geo.quat2rotm(q);
      compare(matrix, geo.quat2rotm(geo.rotm2quat(matrix)));
      compare(matrix, geo.quat2rotm(geo.eul2quat(geo.quat2eul(q, sequence), sequence)));
      if(sequence[0] !== sequence[2]) {
        compare(matrix, references[sequence][middles.indexOf(middle)]);
      }
    }
  }
  const frame = geo.quaternion([45, 45, 0], 'eulerd', 'ZYX', 'frame');
  compare([frame.rotateframe([Math.SQRT1_2, Math.SQRT1_2, 0])], [[Math.SQRT1_2, 0, Math.SQRT1_2]]);
  const frame_matrix = [[1, 0, 0], [0, Math.sqrt(3) / 2, 0.5], [0, -0.5, Math.sqrt(3) / 2]];
  const frame_q = geo.quaternion(frame_matrix, 'rotmat', 'frame');
  assert.approx(frame_q.compact()[1], Math.sin(Math.PI / 12));
  compare(geo.quat2rotm(frame_q, 'frame'), frame_matrix);
  const batch = geo.eul2quat([[0, 0, 0], [Math.PI / 2, 0, 0]]);
  assert.deepEqual(jsl.inter.array._shapeND(geo.quat2rotm(batch)), [3, 3, 2]);
  compare(geo.rotm2quat(geo.quat2rotm(batch)), batch);
  assert.throws(() => geo.rotm2quat([[1, 0, 0], [0, 1, 0], [0, 0, -1]]), /Invalid rotation/);
}, {
  tags: ['matlab-parity-quaternion', 'command-window'],
  workspace_directory: {
    args: () => {
      const { Quaternion, Euler, Matrix4 } = require('../../../lib/three.js-r162/build/three.cjs');
      const sequences = ['XYZ', 'ZYX', 'YZX', 'YXZ', 'ZXY', 'XZY'];
      const middles = [0.6, -0.4, Math.PI / 2, -Math.PI / 2, 0, Math.PI];
      return [Object.fromEntries(sequences.map(sequence => [sequence, middles.map(middle => {
        const angles = [-0.9, middle, 1.1];
        const axes = Object.fromEntries(Array.from(sequence, (axis, index) => [axis, angles[index]]));
        const rotation = new Quaternion().setFromEuler(new Euler(axes.X, axes.Y, axes.Z, sequence));
        const values = new Matrix4().makeRotationFromQuaternion(rotation).elements;
        return Array.from({ length: 3 }, (_, row) =>
          Array.from({ length: 3 }, (_, column) => values[column * 4 + row]));
      })]))];
    }
  }
});

tests.add('workspace exposes quaternion algebra and conversions', async function(assert) {
  const q = quaternion([90, 0, 0], 'eulerd', 'ZYX', 'frame');
  const p = q.rotatepoint([1, 0, 0]);
  const e = quat2eul(q);
  const R = quat2rotm(q);
  const qr = quaternion(R, 'rotmat', 'point');
  assert.ok(Math.abs(p[1] - 1) < 1e-12 && Math.abs(e[0] - Math.PI / 2) < 1e-12 &&
    Math.abs(qr.mul(q.inv()).compact()[0] - 1) < 1e-12, 'workspace exposes quaternion algebra and conversions');
}, { tags: ['matlab-parity-desktop-quaternion', 'command-window'], timeout_ms: 45000 });

tests.add('bounded nonlinear least squares handles an active bound and evaluation limits', async function(assert) {
  const optim = jsl.inter.optim;
  const objective = ([a, b]) => [a + b - 4, b - 1];
  const fit = optim.lsqnonlin(objective, [5, -2], [-Infinity, 0], [2, Infinity],
    { FiniteDifferenceType: 'central' });
  assert.equal(fit.x[0], 2);
  assert.approx(fit.x[1], 1.5, 1e-7);
  assert.approx(fit.resnorm, 0.5, 1e-10);
  assert.ok(fit.exitflag > 0);
  const limited = optim.lsqnonlin(objective, [0, 0], { MaxFunctionEvaluations: 1 });
  assert.deepEqual(limited.x, [0, 0]);
  assert.equal(limited.exitflag, 0);
  assert.equal(limited.output.funcCount, 1);
  const error = Error('Callback failed');
  assert.throws(() => optim.lsqnonlin(x => {
    if(x !== 0) throw error;
    return x - 2;
  }, 0), /Callback failed/);
  assert.approx(optim.lsqnonlin(x => x - 2, 0).x, 2, 1e-8);
}, { tags: ['matlab-parity-least-squares', 'command-window'] });

tests.add('nonlinear curve fitting matches NIST Misra1a and fits a sinusoid', async function(assert) {
  const optim = jsl.inter.optim;
  // NIST Statistical Reference Datasets, Misra1a.
  const pressure = [77.6, 114.9, 141.1, 190.8, 239.9, 289.0, 332.8,
    378.4, 434.8, 477.3, 536.8, 593.1, 689.1, 760.0];
  const volume = [10.07, 14.73, 17.94, 23.93, 29.61, 35.18, 40.02,
    44.82, 50.76, 55.05, 61.01, 66.40, 75.47, 81.78];
  const curve = ([a, b], x) => x.map(t => -a * Math.expm1(-b * t));
  const fit = optim.lsqcurvefit(curve, [500, 0.0001], pressure, volume, { FiniteDifferenceType: 'central' });
  assert.approx(fit.x[0], 238.94212918, 0.01);
  assert.approx(fit.x[1], 0.00055015643181, 1e-8);
  assert.approx(fit.resnorm, 0.12455138894, 1e-8);
  const curveWithJacobian = ([a, b], x) => [
    curve([a, b], x),
    x.map(t => [-Math.expm1(-b * t), a * t * Math.exp(-b * t)])
  ];
  const analytic = optim.lsqcurvefit(curveWithJacobian, [500, 0.0001], pressure, volume,
    { SpecifyObjectiveGradient: true });
  assert.approx(analytic.x[0], 238.94212918, 0.01);
  assert.approx(analytic.x[1], 0.00055015643181, 1e-8);
  assert.approx(analytic.resnorm, 0.12455138894, 1e-8);
  assert.deepEqual(analytic.jacobian, curveWithJacobian(analytic.x, pressure)[1]);
  assert.ok(analytic.output.funcCount < fit.output.funcCount);
  const times = Array.from({ length: 20 }, (_, i) => i / 5);
  const sinusoid = ([[a, b]], x) => x.map(t => a * Math.sin(b * t));
  const sinusoidal = optim.lsqcurvefit(sinusoid, [[1.8, 0.9]], times, sinusoid([[2, 1.1]], times));
  assert.approx(sinusoidal.x[0][0], 2, 1e-7);
  assert.approx(sinusoidal.x[0][1], 1.1, 1e-7);
  assert.throws(() => optim.lsqcurvefit(() => [0, 1], [1], [1], [[0], [1]]), /observation dimensions/);
}, { tags: ['matlab-parity-least-squares', 'matlab-parity-analytic-least-squares', 'command-window'] });

tests.add('analytic least squares keeps column-major Jacobian order, bounds, and callback limits', async function(assert) {
  const optim = jsl.inter.optim;
  const jacobian = [[1, 0, 0, 0], [0, 2, 0, 0], [0, 0, 3, 0], [0, 0, 0, 4]];
  let calls = 0;
  const objective = ([[a, c], [b, d]]) => {
    calls++;
    return [[[a - 1, 3 * (c - 3)], [2 * (b - 2), 4 * (d - 4)]], jacobian];
  };
  const options = { SpecifyObjectiveGradient: true };
  const fit = optim.lsqnonlin(objective, [[0, 0], [0, 0]], [], [Infinity, 1.5, Infinity, 4], options);
  assert.approx(fit.x[0][0], 1, 1e-8);
  assert.approx(fit.x[0][1], 3, 1e-8);
  assert.equal(fit.x[1][0], 1.5);
  assert.approx(fit.x[1][1], 4, 1e-8);
  assert.approx(fit.resnorm, 1, 1e-10);
  assert.deepEqual(fit.jacobian, jacobian);
  assert.equal(fit.output.funcCount, calls);
  assert.ok(fit.exitflag > 0);
  const limited = optim.lsqnonlin(x => [[x - 2], [[1]]], 0, { ...options, MaxFunctionEvaluations: 1 });
  assert.equal(limited.output.funcCount, 1);
  assert.deepEqual(limited.jacobian, [[1]]);
  assert.equal(limited.output.firstorderopt, 2);
  assert.throws(() => optim.lsqnonlin(x => [[x, x], [[1]]], 0, options), /one row per residual/);
  assert.throws(() => optim.lsqnonlin(x => [[x], [[NaN]]], 0, options), /finite values/);
  const points = [];
  optim.lsqnonlin(x => { points.push(x); return x - 3; }, -2,
    { TypicalX: 10, FiniteDifferenceStepSize: 0.05, MaxFunctionEvaluations: 2 });
  assert.deepEqual(points, [-2, -2.5]);
}, { tags: ['matlab-parity-analytic-least-squares', 'command-window'] });

tests.add('workspace fits an analytic residual and a worker fits an analytic model', async function(assert) {
  try {
    const fit = lsqnonlin(x => [[x - 2], [[1]]], 0, { SpecifyObjectiveGradient: true });
    const integrated = await parallel.run({}, null, [[0, 1, 2]], values => trapz(values));
    assert.approx(integrated, 2);
    parallel.terminate();
    const [worker] = await parallel.parfor(0, 0, 1, 1, {}, null, () => {
      const model = ([a, b], x) => [x.map(t => a * t + b), x.map(t => [t, 1])];
      return lsqcurvefit(model, [1, 0], [0, 1, 2], [-2, 0, 2],
        { SpecifyObjectiveGradient: true, OptimalityTolerance: 1e-12 }).x;
    });
    assert.ok(Math.abs(fit.x - 2) < 1e-9 && fit.jacobian[0][0] === 1 &&
      Math.abs(worker[0] - 2) < 1e-9 && Math.abs(worker[1] + 2) < 1e-9, 'workspace fits an analytic residual and a worker fits an analytic model');
  } finally {
    await parallel.terminate();
  }
}, { tags: ['matlab-parity-desktop-analytic-least-squares', 'command-window'], timeout_ms: 45000 });

tests.add('rational approximation uses shared WASM and matches MATLAB examples', async function(assert) {
  const math = jsl.inter.math;
  const format = jsl.inter.format;
  assert.deepEqual(math.rat(Math.PI), [355, 113]);
  assert.deepEqual(math.rat(Math.PI, 1e-7), [104348, 33215]);
  assert.deepEqual(math.rat([[1, 0.5], [0.5, -1 / 3]]), [[[1, 1], [1, -1]], [[1, 2], [2, 3]]]);
  assert.deepEqual(math.rat(new Float64Array([0, Infinity, -Infinity, NaN])), [[0, 1, -1, NaN], [1, 0, 0, 1]]);
  assert.equal(format.rats(Math.PI), '    355/113   ');
  assert.equal(format.rats(Math.PI, 20), '    104348/33215     ');
  assert.equal(format.rats(100, 2).trim(), '*');
  assert.deepEqual(format.rats([[1, 0.5], [0.5, 1 / 3]], 5).map(row => row.trim().split(/\s+/)), [
    ['1', '1/2'], ['1/2', '1/3']
  ]);
}, { tags: ['matlab-parity-rational', 'command-window'] });

tests.add('complex rat and rats preserve the absolute tolerance and fixed field widths', async function(assert) {
  const mathjs = jsl.inter.env.math;
  const math = jsl.inter.math;
  const format = jsl.inter.format;
  const [example, denominator] = math.rat(mathjs.complex(0.5, Math.PI));
  assert.deepEqual(example, mathjs.complex(113, 710));
  assert.equal(denominator, 226);
  const [n, d] = math.rat([[mathjs.complex(1 / 6, -1 / 15), 1 / 3]]);
  assert.deepEqual(n, [[mathjs.complex(5, -2), 1]]);
  assert.deepEqual(d, [[30, 3]]);
  const [strict, divisor] = math.rat(mathjs.complex(0.04, 0.04), 0.05);
  assert.ok(Math.hypot(strict.re / divisor - 0.04, strict.im / divisor - 0.04) <= 0.05);
  const [non_finite, unit] = math.rat(mathjs.complex(-Infinity, 0.5));
  assert.deepEqual([non_finite.re, non_finite.im, unit], [-Infinity, 0.5, 1]);
  const rows = format.rats([[mathjs.complex(0.5, -1 / 3), 2]], 7);
  assert.equal(rows[0].length, 34);
  assert.equal(rows[0].replace(/\s/g, ''), '1/2-1/3i2+0i');
  assert.equal(format.rats(mathjs.complex(200, 2), 2).replace(/\s/g, ''), '*+2i');
  assert.equal(format.rats(mathjs.complex(2, 0), 1).replace(/\s/g, ''), '2+0i');
  assert.equal(format.rats([new Float64Array([0.5, 0.25])], 7)[0].replace(/\s/g, ''), '1/21/4');
  assert.equal(format.rats(Math.PI, 25), '      1146408/364913      ');
}, { tags: ['matlab-parity-complex-rational', 'command-window'] });

tests.add('workspace exposes complex rational approximation and formatting', async function(assert) {
  try {
    const [n, d] = rat({ re: 0.5, im: Math.PI });
    const [workerText] = await parallel.parfor(0, 0, 1, 1, {}, null, () =>
      rats({ re: 0.5, im: -1 / 3 }, 7).replace(/\s/g, ''));
    assert.ok(n.isComplex && n.re === 113 && n.im === 710 && d === 226 && workerText === '1/2-1/3i', 'workspace exposes complex rational approximation and formatting');
  } finally {
    await parallel.terminate();
  }
}, { tags: ['matlab-parity-desktop-rational', 'command-window'], timeout_ms: 45000 });

tests.add('page products use shared WASM for broadcasting, expansion, and conjugation', async function(assert) {
  const math = jsl.inter.env.math;
  const { array } = jsl.inter;
  const B = [[[1, 2], [0, 0]], [[0, 0], [1, 3]]];
  assert.deepEqual(array.pagemtimes([[1, 2], [3, 4]], B), [[[1, 2], [2, 6]], [[3, 6], [4, 12]]]);
  assert.deepEqual(array.pagemtimes(B, 2), [[[2, 4], [0, 0]], [[0, 0], [2, 6]]]);
  assert.deepEqual(array.pagemtimes(array.reshape([], [3, 0]), array.reshape([], [0, 2])), [[0, 0], [0, 0], [0, 0]]);
  const result = array.pagemtimes([[math.complex(1, 2), math.complex(3, -1)]], 'ctranspose', [[2, 1]], 'none');
  assert.deepEqual(result.map(row => row.map(value => [value.re, value.im])), [[[2, -4], [1, -2]], [[6, 2], [3, 1]]]);
}, { tags: ['matlab-parity-page-product', 'command-window'] });

tests.add('pagemtimes verifies separate page axes and both complex transpose options', async function(assert) {
  const math = jsl.inter.env.math;
  const { array } = jsl.inter;
  const X = array.reshape(Array(18).fill(1), 3, 3, 2);
  const Y = Array.from({ length: 3 }, (_, row) => Array.from({ length: 3 }, (_, col) => [
    row === col ? [1, 2, 3, 4] : [0, 0, 0, 0]
  ]));
  const Z = array.pagemtimes(X, Y);
  assert.deepEqual(array._shapeND(Z), [3, 3, 2, 4]);
  for(const row of Z) for(const entry of row) assert.deepEqual(entry, [[1, 2, 3, 4], [1, 2, 3, 4]]);
  const A = [[{ re: 1, im: 1 }], [{ re: 2, im: -1 }]];
  const B = [[{ re: 3, im: 2 }], [{ re: 4, im: 1 }]];
  const T = array.pagetranspose(B);
  assert.deepEqual(T, [[{ re: 3, im: 2 }, { re: 4, im: 1 }]]);
  assert.deepEqual(array.pagemtimes(A, 'transpose', B, 'none'), [[math.complex(10, 3)]]);
  assert.deepEqual(array.pagemtimes(A, 'ctranspose', B, 'none'), [[math.complex(12, 5)]]);
  assert.deepEqual(array.pagemtimes(array.pagetranspose(A), 'none', T, 'ctranspose'), [[math.complex(12, -5)]]);
  const empty = array.pagemtimes(array.reshape([], 2, 3, 0), [[1], [2], [3]]);
  assert.deepEqual(array._shapeND(empty), [2, 1, 0]);
  assert.throws(() => array.pagemtimes(X, [[[[1]], [[2]]]]), RangeError);
}, { tags: ['matlab-parity-page-product-axes', 'command-window'] });

tests.add('workspace composes N-D arrays and page operations in parallel workers', async function(assert) {
  try {
    const order = new Uint32Array([3, 1, 2]);
    const A = reshape([1, 2, 3, 4, 5, 6, 7, 8], 2, 2, []);
    const inverse = ipermute(permute(A, order), order);
    const [worker] = await parallel.parfor(0, 0, 1, 1, {}, null, () => {
      const [x, y] = ndgrid([[1], [3]], { Dimensions: 2 });
      return pagemtimes(x, y)[1][1];
    });
    assert.ok(reshape(inverse, 1, 8).join(',') === '1,2,3,4,5,6,7,8' && worker === 18, 'workspace composes N-D arrays and page operations in parallel workers');
  } finally {
    await parallel.terminate();
  }
}, { tags: ['matlab-parity-desktop-array-shapes', 'command-window'], timeout_ms: 45000 });

tests.add('descriptive statistics use MATLAB dimension, missing-value, and normalization conventions', async function(assert) {
  const math = jsl.inter.math;
  assert.approx(math.geomean([1, NaN, 9], 'omitnan'), 3);
  assert.ok(Number.isNaN(math.geomean([1, NaN, 9])));
  assert.approx(math.harmmean([1, 2, 4]), 12 / 7);
  assert.equal(math.harmmean([0, 2]), 0);
  assert.deepEqual(math.iqr([[1, NaN], [2, 10], [3, 20], [4, 30]]), [2, 15]);
  assert.equal(math.iqr([[1, 2, 3, 4]]), 2);
  const [scores, means, deviations] = math.zscore([[2, 9], [4, 9], [6, 9]], 0, { ReturnStats: true });
  assert.approx(scores[0][0], -1);
  assert.approx(scores[2][0], 1);
  assert.deepEqual(scores.map(row => row[1]), [0, 0, 0]);
  assert.deepEqual(means, [4, 9]);
  assert.deepEqual(deviations, [2, 0]);
  assert.approx(math.skewness([1, 2, 3, NaN]), 0);
  assert.approx(math.kurtosis([1, 2, 3, 4]), 1.64);
  assert.approx(math.kurtosis([1, 2, 3, 4], 0), 1.8);
  const matrix = math.cov([[1, 2], [2, 4], [3, 6]], 1);
  assert.approx(matrix[0][1], 4 / 3);
  assert.approx(math.cov([1, 2, 3]), 1);
  assert.approx(math.corrcoef([[1, 2], [2, NaN], [3, 6]], 'Rows', 'pairwise')[0][1], 1);
  assert.ok(Number.isNaN(math.corrcoef([[1, 2], [2, NaN], [3, 6]])[0][1]));
}, { tags: ['matlab-parity-statistics', 'command-window'] });

tests.add('descriptive statistics reduce selected dimensions and expose midpoint quartiles', async function(assert) {
  const math = jsl.inter.math;
  const pages = [[[1, 2], [3, 6]], [[5, 10], [7, 14]]];
  const [ranges, bounds] = math.iqr(pages, new Uint32Array([2, 1]), { ReturnQuartiles: true });
  assert.deepEqual(ranges, [[[4, 8]]]);
  assert.deepEqual(bounds, [[[2, 4]], [[6, 12]]]);
  assert.deepEqual(math.iqr([3, NaN, 8], { ReturnQuartiles: true }), [5, [3, 8]]);
  assert.deepEqual(math.iqr([3, NaN, 8, 11], 'all', { ReturnQuartiles: true }), [6, [4.25, 10.25]]);
  const [empty_range, empty_bounds] = math.iqr([], { ReturnQuartiles: true });
  assert.deepEqual([empty_range, empty_bounds], [NaN, [NaN, NaN]]);
  assert.approx(math.geomean(pages, [1, 2])[0][0][1], 2 * Math.pow(105, 0.25), 1e-12);
  assert.approx(math.harmmean(pages, [1, 2])[0][0][0], 4 / (1 + 1 / 3 + 1 / 5 + 1 / 7), 1e-12);
  assert.deepEqual(math.harmmean([[-1, 0], [-2, -3]]), [-4 / 3, 0]);
  assert.equal(math.harmmean([-1, 1, 4]), 12);
  assert.equal(math.harmmean([2, NaN], 'omitnan'), 2);
  assert.ok(Number.isNaN(math.harmmean([2, NaN])));
  assert.equal(math.geomean([0, 9]), 0);
  assert.ok(Number.isNaN(math.geomean([-1, 2])));
  assert.equal(math.geomean(2.6), 2.6);
  assert.deepEqual(math.geomean([[2.6, 4.7]], 3), [[2.6, 4.7]]);
  const x = [1, 2, 2, 7, 9, NaN];
  assert.approx(math.geomean(x, 'omitnan'), 3.021900135585635, 1e-12);
  assert.approx(math.harmmean(x, 'omitnan'), 2.2183098591549295, 1e-12);
  assert.deepEqual(math.iqr(x, { ReturnQuartiles: true }), [5.75, [1.75, 7.5]]);
  assert.approx(math.skewness(x, true), 0.4846725549925459, 1e-12);
  assert.approx(math.skewness(x, false), 0.7225071865278918, 1e-12);
  assert.approx(math.kurtosis(x, true), 1.4415338830677662, 1e-12);
  assert.approx(math.kurtosis(x, false), 0.7661355322710648, 1e-12);
  assert.ok(Number.isNaN(math.kurtosis([1, NaN, 2, 4], 0)));
  assert.ok(Number.isNaN(math.skewness([1, NaN, 2], 0)));
  assert.approx(math.skewness(pages, 0, [1, 2])[0][0][1], 0, 1e-12);
  assert.approx(math.kurtosis(pages, 0, [1, 2])[0][0][1], 1.8, 1e-12);
  const [scores, means, deviations] = math.zscore(pages, 0, [3, 1], { ReturnStats: true });
  assert.deepEqual(means, [[[4.5], [7.5]]]);
  assert.approx(deviations[0][0][0], Math.sqrt(49 / 3), 1e-12);
  assert.approx(scores[1][0][1], 5.5 / Math.sqrt(49 / 3), 1e-12);
  assert.deepEqual(math.zscore([[2], [2]], 1, { ReturnStats: true }), [[[0], [0]], 2, 0]);
  assert.deepEqual(math.zscore([1, NaN], 0, 'all'), [NaN, NaN]);
  assert.deepEqual(math.zscore([1e16, 1e16 + 2], 1), [-1, 1]);
  assert.throws(() => math.iqr(pages, [1, 1]));
  assert.throws(() => math.iqr(pages, [1, 1.5]));
}, { tags: ['matlab-parity-statistic-dimensions', 'command-window'] });

tests.add('workspace exposes vector-dimension statistics to parallel workers', async function(assert) {
  try {
    const pages = [[[1, 2], [3, 6]], [[5, 10], [7, 14]]];
    const [range, q] = iqr(pages, [1, 2], { ReturnQuartiles: true });
    const [worker] = await parallel.parfor(0, 0, 1, 1, { pages }, null, () =>
      [harmmean([-1, 1, 4]), iqr(pages, [1, 2])[0][0][1]]);
    assert.ok(range[0][0][0] === 4 && q[1][0][1] === 12 && worker[0] === 12 && worker[1] === 8, 'workspace exposes vector-dimension statistics to parallel workers');
  } finally {
    await parallel.terminate();
  }
}, { tags: ['matlab-parity-desktop-statistic-dimensions', 'command-window'], timeout_ms: 45000 });

tests.add('corrcoef returns two-sided probabilities and Fisher bounds for the rows used by each pair', async function(assert) {
  const math = jsl.inter.math;
  const X = [1, 2, 3, 4, 5, 6];
  const Y = [2, 1, 4, 2, 7, 3];
  assert.approx(math.cov([1, 2, 3]), 1);
  const sample = X.map((x, index) => [x, index === 2 ? NaN : Y[index], index === 4 ? NaN : index]);
  const [r, p, lower, upper] = math.corrcoef(X, Y, { ReturnStats: true });
  assert.deepEqual(r, math.corrcoef(X, Y));
  assert.approx(r[0][1], 0.5252736513086528, 1e-12);
  assert.approx(p[1][0], 0.2845542822321563, 1e-12);
  assert.approx(lower[0][1], -0.49901257338775906, 1e-12);
  assert.approx(upper[1][0], 0.9372801351283215, 1e-12);
  assert.deepEqual([r[0][0], p[1][1], lower[0][0], upper[1][1]], [1, 1, 1, 1]);
  const pairwise = math.corrcoef(sample, 'Rows', 'pairwise', 'Alpha', 0.01, 'ReturnStats', true);
  const complete = math.corrcoef(sample, { Rows: 'complete', ReturnStats: true });
  const all = math.corrcoef(sample, { ReturnStats: true });
  assert.approx(pairwise[0][0][1], 0.5654798332924571, 1e-12);
  assert.approx(pairwise[1][0][1], 0.320471247212772, 1e-12);
  assert.approx(pairwise[2][0][1], -0.8276198303817991, 1e-12);
  assert.approx(pairwise[3][0][1], 0.9855718064418886, 1e-12);
  assert.approx(complete[0][0][1], 0.7364596943186585, 1e-12);
  assert.approx(complete[1][0][1], 0.26354030568134146, 1e-12);
  assert.ok(all.every(matrix => Number.isNaN(matrix[0][1])));
  const short = math.corrcoef([-1, 0, 1], [1, 0, -1], { ReturnStats: true });
  assert.equal(short[1][0][1], 0);
  assert.ok(Number.isNaN(short[2][0][1]));
  const constant = math.corrcoef(X, X.map(() => 1), { ReturnStats: true });
  assert.ok(constant.every(matrix => Number.isNaN(matrix[0][1])));
  assert.deepEqual(math.corrcoef([1, 2, 3], { ReturnStats: true }), [1, 1, 1, 1]);
  assert.throws(() => math.corrcoef(X, { Alpha: 0, ReturnStats: true }));

  // Recreate the published MATLAB example's sample size and rounded coefficient.
  const rho = 0.7314;
  const basis = Math.sqrt(1 - rho * rho);
  const left = [1, -1, 0, 0, ...Array(46).fill(0)];
  const right = [rho, -rho, basis, -basis, ...Array(46).fill(0)];
  const [, , matlabLower, matlabUpper] = math.corrcoef(left, right, { Alpha: 0.01, ReturnStats: true });
  assert.approx(matlabLower[0][1], 0.5049, 2e-4);
  assert.approx(matlabUpper[0][1], 0.8636, 2e-4);
}, { tags: ['matlab-parity-correlation-inference', 'command-window'] });

tests.add('cov and corrcoef use conjugate column products and handle complex missing observations', async function(assert) {
  const mathjs = jsl.inter.env.math;
  const math = jsl.inter.math;
  const A = [[1, 2], [-3, 1], [2, -4], [4, 1]].map(([re, im]) => mathjs.complex(re, im));
  const B = [mathjs.complex(2, -1), mathjs.complex(0, 2), 3, mathjs.complex(-1, -3)];
  const C = math.cov(A, B);
  assert.approx(C[0][0], 16, 1e-12);
  assert.approx(C[1][1], 23 / 3, 1e-12);
  assert.approx(C[0][1].re, -1, 1e-12);
  assert.approx(C[0][1].im, -8 / 3, 1e-12);
  assert.deepEqual(C[1][0], mathjs.conj(C[0][1]));
  assert.approx(math.cov(A, B, 1)[0][1].im, -2, 1e-12);
  assert.approx(math.cov(A), 16, 1e-12);
  const R = math.corrcoef(A, B);
  const deviation = Math.sqrt(16 * 23 / 3);
  assert.approx(R[0][1].re, -1 / deviation, 1e-12);
  assert.approx(R[0][1].im, -8 / (3 * deviation), 1e-12);
  assert.deepEqual(R[1][0], mathjs.conj(R[0][1]));
  assert.equal(R[0][0], 1);
  assert.throws(() => math.corrcoef(A, B, { ReturnStats: true }), /real coefficients/);
  const [, p] = math.corrcoef(A, A, { ReturnStats: true });
  assert.equal(p[0][1], 0);

  const absent = mathjs.complex(0, NaN);
  const sample = A.map((value, i) => [value, i === 1 ? absent : B[i], i === 0 ? NaN : i]);
  const pairwise = math.corrcoef(sample, 'Rows', 'pairwise');
  const pair_deviation = Math.sqrt(38 * 20) / 3;
  assert.approx(pairwise[0][1].re, -35 / (6 * pair_deviation), 1e-12);
  assert.approx(pairwise[0][1].im, 2 / pair_deviation, 1e-12);
  assert.ok(Number.isNaN(math.corrcoef(sample)[0][1]));
  assert.approx(math.corrcoef(sample, 'Rows', 'complete')[0][1].im,
    math.corrcoef(A.slice(2), B.slice(2))[0][1].im, 1e-12);
  assert.approx(math.cov(A, [B[0], absent, B[2], B[3]], 0, 'partialrows')[0][1].im, 2, 1e-12);
  assert.ok(Number.isNaN(math.cov(sample)[0][1]));
  assert.approx(math.cov(sample, 0, 'omitrows')[0][1].im,
    math.cov(A.slice(2), B.slice(2))[0][1].im, 1e-12);
  assert.ok(Number.isNaN(math.corrcoef(A, A.map(() => mathjs.complex(2, 4)))[0][1]));
  const large = [mathjs.complex(1.7e308, 1.7e308), mathjs.complex(-1.7e308, -1.7e308)];
  assert.approx(math.corrcoef(large, [-1, 1])[0][1].im, Math.SQRT1_2, 1e-12);
}, { tags: ['matlab-parity-complex-correlation', 'command-window'] });

tests.add('workspace exposes complex correlation and real inference in the workspace and parallel worker', async function(assert) {
  try {
    const [, p] = corrcoef([1, 2, 3, 4, 5, 6], [2, 1, 4, 2, 7, 3], { ReturnStats: true });
    const R = corrcoef([1, 2, 3], [{ re: 0, im: 1 }, { re: 0, im: 2 }, { re: 0, im: 3 }]);
    const [workerP] = await parallel.parfor(0, 0, 1, 1, {}, null, () => {
      const [, p] = corrcoef([1, 2, 3, 4, 5, 6], [2, 1, 4, 2, 7, 3], { ReturnStats: true });
      const C = cov([1, 2, 3], [{ re: 0, im: 1 }, { re: 0, im: 2 }, { re: 0, im: 3 }]);
      return [p[0][1], C[1][0].im];
    });
    assert.ok(R[0][1].isComplex && Math.abs(R[0][1].im - 1) < 1e-12 &&
      Math.abs(p[0][1] - 0.2845542822321563) < 1e-12 && p[0][1] === workerP[0] &&
      Math.abs(workerP[1] + 1) < 1e-12, 'workspace exposes complex correlation and real inference in the workspace and parallel worker');
  } finally {
    await parallel.terminate();
  }
}, { tags: ['matlab-parity-desktop-correlation', 'command-window'], timeout_ms: 45000 });

tests.add('pairwise distance metrics share condensed and rectangular kernels', async function(assert) {
  const math = jsl.inter.math;
  const X = [[0, 0], [3, 4], [0, 4], [3, 0]];
  assert.deepEqual(math.pdist(X), [5, 4, 3, 3, 4, 5]);
  assert.deepEqual(math.pdist2(X.slice(0, 2), X.slice(2), 'squaredeuclidean'), [[16, 9], [9, 16]]);
  assert.deepEqual(math.pdist2(X, [], 'cityblock'), [[], [], [], []]);
  assert.approx(math.pdist([[0, 0], [1, 2]], 'minkowski', 3)[0], Math.cbrt(9));
  assert.approx(math.pdist([[1, 2, 0], [1, 0, 0]], 'jaccard')[0], 0.5);
  assert.equal(math.pdist([[0, 2], [2, 0]], 'cosine')[0], 1);
  assert.approx(math.pdist([[0, 2], [2, 0]], 'correlation')[0], 2);
  assert.ok(Number.isNaN(math.pdist([[1, NaN], [2, 0]])[0]));
}, { tags: ['matlab-parity-data-analysis', 'command-window'] });

tests.add('distance metrics use reference scales, tied ranks, positive definite covariance, and ordered neighbors', async function(assert) {
  const math = jsl.inter.math;
  const X = [[0, 0], [2, 0], [0, 3], [2, 4]];
  const Y = [[1, 2], [4, -1]];
  const [, scaled] = math.pdist2(X, Y, 'seuclidean');
  assert.approx(scaled[1], 1.7986923354612536, 1e-12);
  assert.approx(math.pdist2(X, Y, 'mahalanobis')[0][0], 1.218605760695394, 1e-12);
  assert.approx(math.pdist2(X, Y, 'mahalanobis')[2][1], 4.242640687119285, 1e-12);
  assert.approx(math.pdist(X, 'seuclidean', new Float64Array([2, 3]))[0], 1, 1e-12);
  assert.approx(math.pdist(X, 'mahalanobis', [[4, 0], [0, 9]])[1], 1, 1e-12);
  assert.throws(() => math.pdist(X, 'mahalanobis', [[1, 0], [0, 0]]), /positive definite/);
  assert.throws(() => math.pdist(X, 'mahalanobis', [[2, 1], [0, 2]]), /positive definite/);
  assert.approx(math.pdist([[1, 4, 4, 2], [1, 3, 2, 4]], 'spearman')[0], 0.683772233983162, 1e-12);
  assert.approx(math.pdist([[1, 2, 2, 3], [3, 2, 2, 1]], 'spearman')[0], 2, 1e-12);
  assert.ok(Number.isNaN(math.pdist([[1, 2], [0, NaN]], 'spearman')[0]));
  assert.equal(math.pdist([[0, 0], [3, 4]], 'minkowski', Infinity)[0], 4);
  assert.equal(math.pdist2([[0, 2]], [[0, 4]], 'seuclidean', [0, 2])[0][0], 1);
  assert.equal(math.pdist2([[0, 2]], [[1, 2]], 'seuclidean', [0, 2])[0][0], Infinity);
  const custom = (row, candidates) => Float64Array.from(candidates, candidate => 3 * Math.abs(row[0] - candidate[0]));
  assert.deepEqual(math.pdist([0, 3, 1], custom), [9, 3, 6]);
  assert.deepEqual(math.pdist2([0, 3], [2, 4], custom), [[6, 12], [3, 3]]);
  assert.throws(() => math.pdist([0, 1], () => []), RangeError);
  assert.deepEqual(math.pdist2([0, 2, NaN, 4], [1, 3], 'cityblock', { Smallest: 2, ReturnIndices: true }),
    [[[1, 1], [1, 1]], [[1, 2], [2, 4]]]);
  assert.deepEqual(math.pdist2([0, 2, NaN, 4], [1, 3], 'cityblock', 'Largest', 1), [[3, 3]]);
  assert.deepEqual(math.pdist2([0, 2], [1], 'seuclidean', [2], 'Smallest', 3), [[0.5], [0.5]]);
  assert.throws(() => math.pdist2(X, Y, 'euclidean', 'Smallest'), RangeError);
  const classes = ['a', 'b', 'c', 'd'];
  assert.deepEqual(math.fitcknn(X, classes, { Distance: 'seuclidean' }).predict([[1.9, 0.1]]), ['b']);
  const mahalanobis = math.fitcknn(X, classes, { Distance: 'mahalanobis' });
  assert.deepEqual(mahalanobis.predict([[1.9, 0.1]]), ['b']);
  assert.deepEqual(mahalanobis.predict([]), []);
  const weighted = { NumNeighbors: 3, DistanceWeight: 'squaredinverse' };
  assert.deepEqual(math.fitcknn([0, 1, 3], ['b', 'a', 'a'], weighted).predict([0, 0.05]), ['b', 'b']);
  assert.deepEqual(math.fitcknn([0, 1, 3], ['b', 'a', 'a'], { NumNeighbors: 3 }).predict([0.05]), ['a']);
}, { tags: ['matlab-parity-extended-distances', 'command-window'] });

tests.add('workspace and worker expose fitted distance metrics', async function(assert) {
  try {
    const [distances, indices] = pdist2([1, 3, 2], [2], 'euclidean', { Smallest: 2, ReturnIndices: true });
    const [worker] = await parallel.parfor(0, 0, 1, 1, {}, null, () => {
      const model = fitcknn([[0, 0], [2, 0], [0, 3], [2, 4]], ['a', 'b', 'c', 'd'], { Distance: 'mahalanobis' });
      return model.predict([[1.9, 0.1]])[0];
    });
    assert.ok(distances[0][0] === 0 && indices[0][0] === 3 && indices[1][0] === 1 && worker === 'b', 'workspace and worker expose fitted distance metrics');
  } finally {
    await parallel.terminate();
  }
}, { tags: ['matlab-parity-desktop-distances', 'command-window'], timeout_ms: 45000 });

tests.add('PCA reports scores, means and variance with omitted observation rows', async function(assert) {
  const math = jsl.inter.math;
  const X = [[1, 2], [2, NaN], [2, 4], [3, 6]];
  const result = math.pca(X, { NumComponents: 1 });
  assert.approx(result.coeff[0][0], 1 / Math.sqrt(5));
  assert.approx(result.coeff[1][0], 2 / Math.sqrt(5));
  assert.approx(result.score[0][0], -Math.sqrt(5));
  assert.deepEqual(result.score[1], [NaN]);
  assert.approx(result.latent[0], 5);
  assert.approx(result.explained[0], 100);
  assert.deepEqual(result.mu, [2, 4]);
  assert.approx(result.tsquared[3], 1);
  assert.throws(() => math.pca(X, { Rows: 'all' }), jsl.currentString(178));
  assert.equal(math.pca([[1, 2, 3], [2, 4, 6]], { Economy: false }).coeff[0].length, 3);
}, { tags: ['matlab-parity-data-analysis', 'command-window'] });

tests.add('PCA matches published missing-row and weighted examples, and handles pairwise covariance', async function(assert) {
  const math = jsl.inter.math;
  const incomplete = [[7, 26, 6, NaN], [1, 29, 15, 52], [NaN, NaN, 8, 20], [11, 31, NaN, 47],
    [7, 52, 6, 33], [NaN, 55, NaN, NaN], [NaN, 71, NaN, 6], [1, 31, NaN, 44],
    [2, NaN, NaN, 22], [21, 47, 4, 26], [NaN, 40, 23, 34], [11, 66, 9, NaN], [10, 68, 8, 12]];
  const complete = math.pca(incomplete);
  assert.equal(complete.coeff[0].length, 3);
  assert.approx(complete.mu[0], 7.8889, 5e-5);
  assert.approx(complete.mu[1], 46.9091, 5e-5);
  assert.approx(complete.coeff[0][0], -0.2054, 5e-5);
  assert.approx(complete.coeff[1][2], 0.5510, 5e-5);
  assert.deepEqual(complete.score[0], [NaN, NaN, NaN]);
  assert.deepEqual(math.pca(incomplete, { NumComponents: 1 }).tsquared, complete.tsquared);
  const full = math.pca(incomplete, { Economy: false, NumComponents: 3 });
  assert.equal(full.latent.length, 4);
  assert.equal(full.latent[3], 0);
  assert.equal(full.score[1][3], 0);
  assert.throws(() => math.pca(incomplete, { Rows: 'pairwise' }), /positive semidefinite/);

  const sample = [[0, 0], [2, 0], [0, 3], [2, 4], [1, NaN], [NaN, 1.75]];
  const pairwise = math.pca(sample, { Rows: 'pairwise' });
  assert.deepEqual(pairwise.mu, [1, 1.75]);
  const eigenvalues = [(4.1875 + Math.hypot(2.1875, 2 / 3)) / 2, (4.1875 - Math.hypot(2.1875, 2 / 3)) / 2];
  assert.approx(pairwise.latent[0], eigenvalues[0], 1e-12);
  assert.approx(pairwise.latent[1], eigenvalues[1], 1e-12);
  assert.deepEqual(pairwise.score[5], [NaN, NaN]);
  assert.ok(Number.isNaN(pairwise.tsquared[4]));
  assert.throws(() => math.pca([[1, NaN], [2, NaN], [NaN, 3], [NaN, 4]], { Rows: 'pairwise' }), /variable pair/);

  const X = [[1, 2], [2, 1], [3, 3]];
  const settings = { Weights: [[1], [2], [1]], VariableWeights: 'variance' };
  const weighted = math.pca(X, settings);
  assert.approx(weighted.latent[0], 1.783001790889027, 1e-12);
  assert.approx(weighted.latent[1], 0.716998209110974, 1e-12);
  assert.approx(weighted.tsquared[0], 1.5, 1e-12);
  assert.approx(weighted.tsquared[1], 0.5, 1e-12);
  assert.approx(math.pca(X, { ...settings, Algorithm: 'eig' }).latent[0], weighted.latent[0], 1e-12);
  const reconstruction = weighted.coeff[0].reduce((sum, coeff, component) => sum + coeff * weighted.score[0][component],
    weighted.mu[0]);
  assert.approx(reconstruction, X[0][0], 1e-12);
  assert.approx(math.pca([[1], [2], [3]], { VariableWeights: 4 }).latent[0], 4, 1e-12);
  assert.throws(() => math.pca(X, { Weights: [1, -1, 1] }), RangeError);
  assert.throws(() => math.pca([[1, 1], [3, 1]], { VariableWeights: 'variance' }), /positive variance/);
}, { tags: ['matlab-parity-pca-weighting', 'command-window'] });

tests.add('workspace and worker expose pairwise PCA and label ordering', async function(assert) {
  try {
    const [counts, labels] = confusionmat(['b','a'], ['a','a'], 'Order', ['b','a','c'], 'ReturnOrder', true);
    const [first] = await parallel.parfor(0, 0, 1, 1, {}, null, () =>
      pca([[1,2],[2,1],[3,3]], { Weights: [1,2,1], VariableWeights: 'variance' }).latent[0]);
    assert.ok(counts[0][1] === 1 && counts[2][2] === 0 && labels.join('') === 'bac' &&
      Math.abs(first - 1.783001790889027) < 1e-12, 'workspace and worker expose pairwise PCA and label ordering');
  } finally {
    await parallel.terminate();
  }
}, { tags: ['matlab-parity-desktop-pca-weighting', 'command-window'], timeout_ms: 45000 });

tests.add('confusionmat accepts name-value output options and validates an explicitly populated empty matrix', function(assert) {
  const math = jsl.inter.math;
  assert.deepEqual(math.confusionmat([NaN], [NaN], 'Order', [3, 2], 'ReturnOrder', true),
    [[[0, 0], [0, 0]], [3, 2]]);
  assert.deepEqual(math.confusionmat(['b', 'a'], ['a', 'b'], 'ReturnOrder', true),
    [[[0, 1], [1, 0]], ['b', 'a']]);
  assert.throws(() => math.confusionmat([], [], 'Order', [1, 'a']), RangeError);
  assert.throws(() => math.confusionmat([1], [1], 'Order'), RangeError);
}, { tags: ['matlab-parity-pca-weighting', 'command-window'] });

tests.add('confusion matrices preserve explicit class order and count nonmissing label pairs', function(assert) {
  const math = jsl.inter.math;
  assert.deepEqual(math.confusionmat([[3], [2], [2], [3], [1], [1]], [4, 2, 3, NaN, 1, 1]),
    [[2, 0, 0, 0], [0, 1, 1, 0], [0, 0, 0, 1], [0, 0, 0, 0]]);
  assert.deepEqual(math.confusionmat(['b', 'a', 'b'], ['a', '', 'b'], { Order: ['b', 'a', 'c'], ReturnOrder: true }),
    [[[1, 1, 0], [0, 0, 0], [0, 0, 0]], ['b', 'a', 'c']]);
  assert.deepEqual(math.confusionmat(['b'], ['a'], { ReturnOrder: true }), [[[0, 1], [0, 0]], ['b', 'a']]);
  assert.deepEqual(math.confusionmat([true], [true]), [[0, 0], [0, 1]]);
}, { tags: ['matlab-parity-data-analysis', 'command-window'] });

tests.add('nearest-neighbor models use the fitted scale and deterministic class ties', async function(assert) {
  const math = jsl.inter.math;
  const samples = [[0, 0], [10, 10000], [0, 10000], [10, 0]];
  const labels = ['left', 'right', 'left', 'right'];
  const mdl = math.fitcknn(samples, labels, { Standardize: true, NumNeighbors: 3 });
  assert.deepEqual(mdl.ClassNames, ['left', 'right']);
  assert.deepEqual(mdl.Mu, [5, 5000]);
  assert.deepEqual(mdl.predict([[1, 6000], [9, 4000]]), ['left', 'right']);
  const tied = math.fitcknn([0, 2], ['z', 'a'], { NumNeighbors: 2 });
  assert.deepEqual(tied.predict([0.2]), ['a']);
  const nearest = math.fitcknn([0, 2], ['z', 'a'], { NumNeighbors: 2, BreakTies: 'nearest' });
  assert.deepEqual(nearest.predict(new Float64Array([0.2, 1.8])), ['z', 'a']);
  const equal = math.fitcknn([-1, 1, 1], ['z', 'a', 'a'], { IncludeTies: true });
  assert.deepEqual(equal.predict([0]), ['a']);
}, { tags: ['matlab-parity-data-analysis', 'command-window'] });

tests.add('compiled numerical backend integrates arrays and typed arrays', async function(assert) {
  const { native_module: native } = jsl.inter.env;
  assert.equal(native.wasm, true);
  assert.approx(native.trapz([0, 1, 2]), 2);
  assert.approx(native.trapz(new Float64Array([1, 2, 3]), [0, 2, 5]), 10.5);
  assert.deepEqual(native.cumtrapz([0, 1, 2], [0, 2, 5]), [0, 1, 5.5]);
  assert.deepEqual(native.cumtrapz([]), []);
  assert.throws(function() {
    native.trapz([1]);
  }, /two data points/);
  assert.throws(function() {
    native.cumtrapz([1, 2], [0]);
  }, /same length/);
  assert.throws(function() {
    native.roots([1, Infinity]);
  }, /finite/);
}, { tags: ['wasm', 'command-window'] });

tests.add('compiled root solver handles real, complex and leading-zero polynomials', async function(assert) {
  const { native_module: native } = jsl.inter.env;
  var roots = native.roots([0, 1, -6, 11, -6]).sort(function(a, b) {
    return a - b;
  });
  [1, 2, 3].forEach(function(value, index) {
    assert.approx(roots[index], value, 1e-9);
  });
  var complex = native.roots([1, 0, 1]).sort(function(a, b) {
    return a.imag - b.imag;
  });
  assert.approx(complex[0].real, 0, 1e-10);
  assert.approx(complex[0].imag, -1, 1e-10);
  assert.approx(complex[1].imag, 1, 1e-10);
  assert.deepEqual(native.roots([5]), []);
  assert.deepEqual(native.roots([0, 0]), []);
}, { tags: ['wasm', 'command-window'] });

tests.add('numerical bindings follow memory growth', async function(assert) {
  const { native_module: native } = jsl.inter.env;
  const data = new Float64Array(1500000).fill(2);
  assert.approx(native.trapz(data), 2 * (data.length - 1));
  const cumulative = native.cumtrapz(data);
  assert.equal(cumulative.length, data.length);
  assert.approx(cumulative[cumulative.length - 1], 2 * (data.length - 1));
}, { tags: ['wasm', 'command-window'] });

tests.add('numerical bindings free partial allocations and report unavailable modules', function(assert, fixtures) {
  return PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'release partial allocations in the real numerical WASM module',
    workspace_fixture: fixtures['workspace-observation'],
    workspace_directory: { args: () => [fs.readFileSync(path.resolve(__dirname, '../jslab-wasm-native.js'), 'utf8')] },
    fun: async function(assert, observe, directory, source) {
      const filename = pathJoin(directory, 'numerical-bindings.cjs');
      assert.ok(writeFile(filename, source) !== false);
      const { createNativeModule } = require(filename);
      const factory = globalThis.PRDC_JSLAB_NATIVE_MODULE_FACTORY ||
        require(pathJoin(jsl.app_path, 'build', 'wasm', 'native', 'native_module.js'));
      const wasm = await factory();
      const native = createNativeModule(wasm);
      let first_pointer, allocations = 0;
      const freed = [];
      observe(wasm, '_malloc', proceed => {
        allocations++;
        if(allocations === 2) return 0;
        const pointer = proceed();
        if(allocations === 1) first_pointer = pointer;
        return pointer;
      });
      observe(wasm, '_free', (proceed, pointer) => {
        const result = proceed();
        freed.push(pointer);
        return result;
      });
      assert.throws(() => native.cumtrapz([1, 2]), /memory allocation failed/i);
      assert.ok(first_pointer > 0);
      assert.equal(allocations, 2);
      assert.deepEqual(freed, [first_pointer]);
      assert.deepEqual(native.cumtrapz([1, 2]), [0, 1.5]);
      assert.throws(() => createNativeModule(null), /unavailable/);
    }
  }, assert);
}, { tags: ['gui', 'wasm', 'wasm-allocation'], gui_overrides: ['workspace-observation'], timeout_ms: 30000 });

tests.add('published MATLAB numerical results match workspace and parallel .jsl execution', async function(assert, directory, source) {
  const fixture = pathJoin(directory, 'matlab-numerical-reference.jsl');
  assert.ok(writeFile(fixture, source) !== false);
  assert.equal(await run(fixture, undefined, true, true), true);
  try {
    const [passed] = await parallel.parfor(0, 0, 1, 1, { fixture }, null,
      async () => await run(fixture, undefined, true, true));
    assert.equal(passed, true);
  } finally {
    await parallel.terminate();
  }
}, { tags: ['matlab-numerical-reference-desktop', 'command-window'], timeout_ms: 45000,
  workspace_directory: { args: () => [require('node:fs').readFileSync(
    require('node:path').join(__dirname, 'matlab-numerical-reference.jsl'), 'utf8')] } });

exports.MODULE_TESTS = tests;

tests.add('MATLAB library statistics, sampling, filtering and scalar expansion', async function(assert) {
  const array = jsl.inter.array;
  const math = jsl.inter.math;
  assert.equal(array.ndims([[1], [2]]), 2);
  assert.equal(array.ndims([[[1, 2]]]), 3);
  assert.equal(array.ndims([[[1]]]), 2);
  assert.deepEqual(array.flipud([[1, 2], [3, 4]]), [[3, 4], [1, 2]]);
  assert.deepEqual(array.flipud([[1, 2, 3]]), [[1, 2, 3]]);
  assert.deepEqual(array.flipud(new Int16Array([1, 2])), new Int16Array([2, 1]));
  const ByteArray = typeof Buffer === 'function' ? Buffer : Uint8Array;
  const bytes = ByteArray.from([1, 2]);
  assert.deepEqual(array.flipud(bytes), ByteArray.from([2, 1]));
  assert.deepEqual(bytes, ByteArray.from([1, 2]));
  assert.deepEqual(math.quantile([1, 2, 3, 4, NaN], [0, 0.25, 0.5, 1]), [1, 1.5, 2.5, 4]);
  assert.deepEqual(math.quantile([[1, NaN], [3, 10]], [0, 0.5, 1]), [[1, 10], [2, 10], [3, 10]]);
  assert.equal(math.prctile([1, 2, 3, 4], 25, { Method: 'inclusive' }), 1.75);
  assert.deepEqual(math.randsample(4, 4).sort(), [1, 2, 3, 4]);
  assert.deepEqual(math.randsample(['a', 'b'], 3, true, [0, 1]), ['b', 'b', 'b']);
  assert.deepEqual(math.datasample([[1, 2], [3, 4]], 2, 2, { Weights: [1, 0], ReturnIndices: true }),
    [[[1, 1], [3, 3]], [1, 1]]);
  assert.deepEqual(math.datasample([5], 2, 'ReturnIndices', true), [[5, 5], [1, 1]]);
  assert.deepEqual(math.corr([[1, 4], [2, 3], [3, 2], [4, 1]], [1, 2, 3, 4]), [[1], [-1]]);
  assert.approx(math.corr([1, 2, 2, 3, NaN], [4, 1, 1, 2, 3], { Type: 'Spearman', Rows: 'pairwise' })[0][0],
    -1 / 3, 1e-14);
  const [reject, p, interval, details] = math.ttest([1, 2, 3, 4, 5, NaN], { ReturnStats: true });
  assert.equal(reject, true);
  assert.approx(p, 0.01323559956, 1e-10);
  assert.approx(details.tstat, Math.sqrt(18), 1e-12);
  assert.ok(interval[0] > 0 && interval[1] > 3);
  assert.equal(math.ttest([1, 2, 3, 4], [0, 1, 2, 3]), true);
  const independent = math.ttest2([2, 4, 6], [0, 1, 2], 'Vartype', 'unequal', 'ReturnStats', true);
  assert.approx(independent[3].tstat, 3 / Math.sqrt(5 / 3), 1e-12);
  assert.approx(independent[3].df, 50 / 17, 1e-12);
  assert.deepEqual(math.normcdf([-Infinity, 2, Infinity], 2, 3), [0, 0.5, 1]);
  assert.approx(math.normcdf(8, 0, 1, 'upper'), 6.22096057427e-16, 1e-25);
  assert.approx(math.norminv(0.975), 1.95996398454005, 1e-12);
  assert.equal(math.norminv(0.5), 0);
  assert.equal(math.norminv(0), -Infinity);
  assert.approx(math.binopdf(2, 4, 0.5), 3 / 8, 1e-14);
  assert.approx(math.binocdf(2.9, 4, 0.5), 11 / 16, 1e-14);
  assert.approx(math.binocdf(2, 4, 0.5, 'upper'), 5 / 16, 1e-14);
  assert.approx(math.poisspdf(1, 2), 2 * Math.exp(-2), 1e-14);
  assert.approx(math.poisscdf(1, 2), 3 * Math.exp(-2), 1e-14);
  assert.approx(math.poisscdf(0, 1e-5, 'upper'), -Math.expm1(-1e-5), 1e-16);
  const [chi_h, chi_p, chi] = math.chi2gof([1, 2], { Ctrs: [1, 2], Frequency: [8, 12], Expected: [10, 10],
    ReturnStats: true });
  assert.equal(chi_h, false);
  assert.equal(chi.df, 1);
  assert.approx(chi_p, 0.3710933695, 1e-10);
  assert.approx(math.ksdensity([-1, 1], 0, 'Bandwidth', 1), Math.exp(-0.5) / Math.sqrt(2 * Math.PI), 1e-14);
  assert.deepEqual(math.rescale([-10, 1, 3, 5, 10], -1, 1, { InputMin: 1, InputMax: 5 }), [-1, -1, 0, 1, 1]);
  assert.deepEqual(math.rescale([3, 3]), [0, 0]);
  const smooth = math.sgolayfilt([1, 4, 9, 16, 25, 36, 49], 2, 5);
  smooth.forEach((value, i) => assert.approx(value, (i + 1) ** 2, 1e-11));
}, { tags: ['matlab-libs', 'command-window'] });

tests.add('MATLAB library quaternion, constrained fit and learning APIs', async function(assert) {
  const mathjs = jsl.inter.env.math;
  const array = jsl.inter.array;
  const geometry = jsl.inter.geometry;
  const { math, optim } = jsl.inter;
  const q = geometry.quaternion(1, 2, 3, 4);
  assert.deepEqual(geometry.parts(q), [1, 2, 3, 4]);
  assert.deepEqual(array.minus(q, q).compact(), [0, 0, 0, 0]);
  assert.deepEqual(q.uminus().compact(), [-1, -2, -3, -4]);
  q.rdivide(q).compact().forEach((value, i) => assert.approx(value, i ? 0 : 1, 1e-14));
  q.log().exp().compact().forEach((value, i) => assert.approx(value, q.compact()[i], 1e-12));
  assert.approx(geometry.quaternion(-1, 0, 0, 0).log().compact()[1], Math.PI, 1e-14);
  assert.equal(geometry.quaternion(0, 0, 0, 0).log().compact()[0], -Infinity);
  q.power(2).compact().forEach((value, i) => assert.approx(value, q.mul(q).compact()[i], 1e-11));
  const rotated = geometry.quaternion([0, 0, 90], 'rotvecd');
  assert.approx(geometry.rotvec(rotated)[2], Math.PI / 2, 1e-14);
  assert.approx(geometry.rotvecd(rotated.uminus())[2], 90, 1e-12);
  assert.deepEqual(geometry.rotvecd(geometry.quaternion([0, -1, 0, 0])).map(value => value || 0), [180, 0, 0]);
  assert.equal(geometry.randrot(3).compact().length, 9);
  const rotations = geometry.randrot([2, 3]);
  assert.deepEqual(rotations.parts()[0].map(row => row.length), [3, 3]);
  rotations.norm().flat().forEach(value => assert.approx(value, 1, 1e-14));
  const coefficients = optim.lsqnonneg([[1, 0], [0, 1]], [3, -2]);
  assert.approx(coefficients[0], 3, 1e-8);
  assert.approx(coefficients[1], 0, 1e-12);
  const X = [[0, 1], [1, 1], [2, 1], [8, 1], [9, 1], [10, 1]];
  const labels = ['a', 'a', 'a', 'b', 'b', 'b'];
  const numeric = [2, 2, 2, 9, 9, 9];
  const queries = [[1, 1], [9, 1]];
  assert.deepEqual(math.fitctree(X, labels, { MinParentSize: 2 }).predict(queries), ['a', 'b']);
  assert.deepEqual(math.fitrtree(X, numeric, { MinParentSize: 2, MinLeafSize: 1 }).predict(queries), [2, 9]);
  assert.deepEqual(math.fitcnb(X, labels).predict(queries), ['a', 'b']);
  assert.deepEqual(math.TreeBagger(24, X, labels, { NumPredictorsToSample: 'all', Seed: 17 }).predict(queries), ['a', 'b']);
  assert.deepEqual(math.TreeBagger(3, X, Array(6).fill(4), { Method: 'regression', Seed: 17 }).predict(queries), [4, 4]);
  assert.equal(math.crossval('mcr', [[0], [1], [2], [3], [8], [9], [10], [11]],
    ['a', 'a', 'a', 'a', 'b', 'b', 'b', 'b'], { CVPartition: [1, 2, 1, 2, 1, 2, 1, 2],
    Predfun: (x, y, t) => math.fitcnb(x, y).predict(t) }), 0);
  const Z = math.linkage([[0], [1], [9], [11]], 'complete');
  assert.deepEqual(Z, [[1, 2, 1], [3, 4, 2], [5, 6, 11]]);
  assert.deepEqual(math.cluster(Z, { MaxClust: 2 }), [1, 1, 2, 2]);
  assert.deepEqual(math.cluster(Z, { Cutoff: [0, 2], Criterion: 'distance' }), [[1, 1], [2, 1], [3, 2], [4, 2]]);
  assert.deepEqual(math.perfcurve(['p', 'n', 'p', 'n'], [0.9, 0.8, 0.8, 0.1], 'p'),
    [[0, 0, 0.5, 1], [0, 0.5, 1, 1], [Infinity, 0.9, 0.8, 0.1], 0.875]);
}, { tags: ['matlab-libs', 'command-window'] });

tests.add('MATLAB library commands are available in the JSLAB workspace', async function(assert) {
  const methods = [ndims, flipud, quantile, prctile, randsample, datasample, corr, ttest, ttest2,
    normcdf, norminv, binopdf, binocdf, poisspdf, poisscdf, chi2gof, ksdensity, parts, minus,
    uminus, rdivide, exp, log, power, rotvec, rotvecd, randrot, lsqnonneg, rescale, fitctree,
    fitrtree, fitcnb, TreeBagger, crossval, linkage, cluster, perfcurve, sgolayfilt, descriptor, read, write];
  const q = quaternion(1, 2, 3, 4);
  const components = parts(exp(log(q)));
  assert.ok(methods.every(method => typeof method === 'function') &&
    components.every((value, i) => Math.abs(value - i - 1) < 1e-12) &&
    polyfit([-1, 0, 1], [3, 2, 3], 2).every((value, i) => Math.abs(value - [1, 0, 2][i]) < 1e-12) &&
    exp(0) === 1 && log(8, 2) === 3 && minus(5, 2) === 3 &&
    ndims([[[1, 2]]]) === 3 && quantile([1, 2, 3, 4], 0.5) === 2.5 &&
    Math.abs(lsqnonneg([[1], [2]], [2, 4])[0] - 2) < 1e-8 &&
    fitcnb([[0], [1], [8], [9]], ['a', 'a', 'b', 'b']).predict([[8]])[0] === 'b', 'MATLAB library commands are available in the JSLAB workspace');
}, { tags: ['matlab-libs-hidden', 'command-window'], timeout_ms: 60000 });

tests.add('disk separation has feasible points and certified bounds', async function(assert) {
  const { native_module: native } = jsl.inter.env;
  var cases = [
    [[0, 0, 0], [0, 0, 1], 5, [6, 0, 6], [1, 0, 0], 4, Math.sqrt(5)],
    [[0, 0, 0], [0, 0, 2], 5, [2, 1, 5.5], [3, 0, 0], 4, 1.5],
    [[0, 0, 0], [0, 0, 1], 5, [5, 1, 2], [1, 0, 0], 4, 0],
    [[0, 0, 0], [0, 0, 1], 5, [2, 1, 3], [0, 0, -2], 4, 3],
    [[0, 0, 0], [0, 0, 1], 5, [0, 0, 0], [0, 0, 1], 4, 0],
    [[0, 0, 0], [0, 0, 1], 0, [3, 4, 0], [0, 0, 1], 0, 5]
  ];
  for(var c of cases) {
    var result = native.minDisksDistance3D(...c.slice(0, 6));
    var reversed = native.minDisksDistance3D(...c.slice(3, 6), ...c.slice(0, 3));
    assert.approx(result.L, c[6], 1e-8);
    assert.approx(reversed.L, result.L, 1e-8);
    // A rigid transform must preserve distance; translated inputs also test
    // that the returned witnesses are in world coordinates.
    var rotate = function(v) {
      return [-v[1], v[0], v[2]];
    };
    var translate = function(v) {
      return rotate(v).map(function(x, i) {
        return x + [1000, -200, 30][i];
      });
    };
    var moved = native.minDisksDistance3D(translate(c[0]), rotate(c[1]), c[2],
      translate(c[3]), rotate(c[4]), c[5]);
    assert.approx(moved.L, result.L, 1e-8);
    assert.ok(Math.hypot(...moved.P1.map(function(v, i) {
      return v - translate(c[0])[i];
    })) <= c[2] + 1e-8);
    assert.ok(result.L - result.lower_bound < 1e-8);
    assert.approx(Math.hypot(...result.P1.map((v, i) => v - result.P2[i])), result.L, 1e-9);
    [0, 1].forEach(function(index) {
      var center = c[index * 3], normal = c[index * 3 + 1], radius = c[index * 3 + 2];
      var point = index === 0 ? result.P1 : result.P2;
      var delta = point.map((v, i) => v - center[i]);
      assert.ok(Math.hypot(...delta) <= radius + 1e-8);
      assert.ok(Math.abs(delta.reduce((s, v, i) => s + v * normal[i], 0)) < 1e-8);
    });
  }
  assert.throws(function() {
    native.minDisksDistance3D([0, 0, 0], [0, 0, 0], 1, [0, 0, 0], [0, 0, 1], 1);
  }, /normal/);
  assert.throws(function() {
    native.minDisksDistance3D([0, 0, 0], [0, 0, 1], -1, [0, 0, 0], [0, 0, 1], 1);
  }, /radii/);
}, { tags: ['wasm', 'command-window'] });
