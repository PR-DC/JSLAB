/**
 * @file JSLAB optim submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();

tests.add('optimPowell reduces value of a smooth convex objective', function(assert) {
  var objective = function(x) {
    return Math.pow(x[0] - 3, 2) + Math.pow(x[1] + 2, 2);
  };

  var start = [0, 0];
  var start_value = objective(start);
  var result = optimPowell(objective, start, {
    eps: 1e-8,
    alpha: 0.1,
    stepSize: 1e-4,
    maxIterations: 200
  });

  assert.ok(isFinite(result.fx));
  assert.ok(result.fx < start_value);
  assert.ok(Math.abs(result.x[0] - 3) < 0.25);
  assert.ok(Math.abs(result.x[1] + 2) < 0.25);
}, { tags: ['unit', 'optim', 'command-window'] });

tests.add('optimPowell rejects iteration limits that cannot stop a nonconverging search', function(assert) {
  const objective = () => assert.fail('Minimizer evaluated an unbounded search');
  for(const maxIterations of [Infinity, NaN, -1, 1.5]) {
    assert.throws(() => optimPowell(objective, [0], { maxIterations }),
      error => error instanceof RangeError);
  }
  assert.deepEqual(optimPowell(([x]) => x * x, [3], { maxIterations: 0 }), { x: [3], fx: 9 });
}, { tags: ['unit', 'optim', 'command-window'] });

tests.add('optimPowell does not move small parameters when the gradient is zero', function(assert) {
  const start = [1e-24, -1e-24];
  const result = optimPowell(() => 1, start);
  assert.deepEqual(result.x, start);
  assert.equal(result.fx, 1);
}, { tags: ['unit', 'optim', 'command-window'] });

tests.add('fminbnd locates minimum in 1D interval', function(assert) {
  var result = fminbnd(function(x) {
    return Math.pow(x - 2, 2) + 1;
  }, -4, 6, 1e-6);

  assert.approx(result.x, 2, 1e-3);
  assert.approx(result.fx, 1, 1e-6);
}, { tags: ['unit', 'optim', 'command-window'] });

tests.add('fminbnd keeps its absolute tolerance when the search interval is shifted', function(assert) {
  for(const start of [-1e6, 1e6]) {
    const target = start + 2;
    const result = fminbnd(x => (x - target) ** 2, start, start + 20, 1e-5);
    assert.approx(result.x - start, 2, 1e-5);
    assert.ok(result.fx < 1e-10);
  }
}, { tags: ['unit', 'optim', 'command-window'] });

tests.add('fminbnd rejects invalid bounds and stops when adjacent floating-point values cannot be split', function(assert) {
  assert.throws(() => fminbnd(x => x, 0, 1, -1), RangeError);
  assert.throws(() => fminbnd(x => x, 1, 0), RangeError);
  assert.throws(() => fminbnd(x => x, -Number.MAX_VALUE, Number.MAX_VALUE), RangeError);
  let calls = 0;
  const result = fminbnd(x => {
    assert.ok(++calls <= 4);
    return x;
  }, 1, 1 + Number.EPSILON, Number.MIN_VALUE);
  assert.ok(result.x >= 1 && result.x <= 1 + Number.EPSILON);
}, { tags: ['unit', 'optim', 'command-window'] });

tests.add('optimization wrappers solve real objectives and apply solver options', function(assert) {
  const objective = ([x, y]) => (x - 3) ** 2 + (y + 2) ** 2;
  const gradient = (point, output) => {
    output[0] = 2 * (point[0] - 3);
    output[1] = 2 * (point[1] + 2);
    return objective(point);
  };
  const initial = [1, 2];
  for(const solver of [optimNelderMead, fminsearch]) {
    const history = [];
    const result = solver(objective, initial.slice(), { history, maxIterations: 250 });
    assert.approx(result.x[0], 3, 1e-3);
    assert.approx(result.x[1], -2, 1e-3);
    assert.ok(result.fx < 1e-6);
    assert.ok(history.length > 1);
  }

  const step = optimGradientDescent(gradient, initial, { learnRate: 0.25, maxIterations: 1 });
  assert.deepEqual(step.x, [2, 0]);
  for(const solver of [optimConjugateGradient, optimGradientDescentLineSearch]) {
    const history = [];
    const result = solver(gradient, initial, { history, maxIterations: 100 });
    assert.approx(result.x[0], 3, 1e-4);
    assert.approx(result.x[1], -2, 1e-4);
    assert.ok(result.fx < 1e-8);
    assert.ok(history.length > 0);
    if(solver === optimGradientDescentLineSearch) {
      assert.ok(history.some(entry => entry.functionCalls.length > 0));
    }
  }
  const root = x => x * x - 2;
  assert.approx(optimBisect(root, 0, 2, { tolerance: 1e-12 }), Math.SQRT2, 1e-11);
  assert.equal(optimBisect(root, 0, 2, { maxIterations: 1 }), 2);
  assert.deepEqual(initial, [1, 2]);
}, { tags: ['unit', 'optim', 'command-window'] });

exports.MODULE_TESTS = tests;
