/**
 * @file JSLAB optim submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for optim test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_OPTIM_TEST_HELPER {

  /**
   * Creates optim harness.
   * @returns {Object}
   */
  static createOptimHarness() {
    var calls = [];
    var fmin = {
      nelderMead: function() {
        calls.push(['nelderMead', Array.from(arguments)]);
        return { method: 'nelderMead', args: Array.from(arguments) };
      },
      conjugateGradient: function() {
        calls.push(['conjugateGradient', Array.from(arguments)]);
        return { method: 'conjugateGradient', args: Array.from(arguments) };
      },
      gradientDescent: function() {
        calls.push(['gradientDescent', Array.from(arguments)]);
        return { method: 'gradientDescent', args: Array.from(arguments) };
      },
      gradientDescentLineSearch: function() {
        calls.push(['gradientDescentLineSearch', Array.from(arguments)]);
        return { method: 'gradientDescentLineSearch', args: Array.from(arguments) };
      },
      bisect: function() {
        calls.push(['bisect', Array.from(arguments)]);
        return { method: 'bisect', args: Array.from(arguments) };
      }
    };

    var jsl = {
      inter: {
        lang: { string: () => 'Invalid minimization bounds or tolerance' },
        array: {
          shuffleIndices: function(arr) {
            return arr.map(function(_value, i) {
              return i;
            });
          }
        },
        env: {
          fmin: fmin,
          disp: function() {}
        }
      }
    };

    var optim = new PRDC_JSLAB_LIB_OPTIM(jsl);
    return { optim, calls };
  }
}


const { PRDC_JSLAB_LIB_OPTIM } = require('../optim');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('optimPowell reduces value of a smooth convex objective', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_TEST_HELPER.createOptimHarness();
  var objective = function(x) {
    return Math.pow(x[0] - 3, 2) + Math.pow(x[1] + 2, 2);
  };

  var start = [0, 0];
  var start_value = objective(start);
  var result = harness.optim.optimPowell(objective, start, {
    eps: 1e-8,
    alpha: 0.1,
    stepSize: 1e-4,
    maxIterations: 200
  });

  assert.ok(isFinite(result.fx));
  assert.ok(result.fx < start_value);
  assert.ok(Math.abs(result.x[0] - 3) < 0.25);
  assert.ok(Math.abs(result.x[1] + 2) < 0.25);
}, { tags: ['unit', 'optim'] });

tests.add('optimPowell rejects iteration limits that cannot stop a nonconverging search', function(assert) {
  const { optim } = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_TEST_HELPER.createOptimHarness();
  const objective = () => assert.fail('Minimizer evaluated an unbounded search');
  for(const maxIterations of [Infinity, NaN, -1, 1.5]) {
    assert.throws(() => optim.optimPowell(objective, [0], { maxIterations }),
      error => error instanceof RangeError);
  }
  assert.deepEqual(optim.optimPowell(([x]) => x * x, [3], { maxIterations: 0 }), { x: [3], fx: 9 });
}, { tags: ['unit', 'optim'] });

tests.add('optimPowell does not move small parameters when the gradient is zero', function(assert) {
  const { optim } = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_TEST_HELPER.createOptimHarness();
  const start = [1e-24, -1e-24];
  const result = optim.optimPowell(() => 1, start);
  assert.deepEqual(result.x, start);
  assert.equal(result.fx, 1);
}, { tags: ['unit', 'optim'] });

tests.add('fminbnd locates minimum in 1D interval', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_TEST_HELPER.createOptimHarness();
  var result = harness.optim.fminbnd(function(x) {
    return Math.pow(x - 2, 2) + 1;
  }, -4, 6, 1e-6);

  assert.approx(result.x, 2, 1e-3);
  assert.approx(result.fx, 1, 1e-6);
}, { tags: ['unit', 'optim'] });

tests.add('fminbnd keeps its absolute tolerance when the search interval is shifted', function(assert) {
  const { optim } = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_TEST_HELPER.createOptimHarness();
  for(const start of [-1e6, 1e6]) {
    const target = start + 2;
    const result = optim.fminbnd(x => (x - target) ** 2, start, start + 20, 1e-5);
    assert.approx(result.x - start, 2, 1e-5);
    assert.ok(result.fx < 1e-10);
  }
}, { tags: ['unit', 'optim'] });

tests.add('fminbnd rejects invalid bounds and stops when adjacent floating-point values cannot be split', function(assert) {
  const { optim } = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_TEST_HELPER.createOptimHarness();
  assert.throws(() => optim.fminbnd(x => x, 0, 1, -1), RangeError);
  assert.throws(() => optim.fminbnd(x => x, 1, 0), RangeError);
  assert.throws(() => optim.fminbnd(x => x, -Number.MAX_VALUE, Number.MAX_VALUE), RangeError);
  let calls = 0;
  const result = optim.fminbnd(x => {
    assert.ok(++calls <= 4);
    return x;
  }, 1, 1 + Number.EPSILON, Number.MIN_VALUE);
  assert.ok(result.x >= 1 && result.x <= 1 + Number.EPSILON);
}, { tags: ['unit', 'optim'] });

tests.add('fmin wrappers forward to underlying fmin implementations', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_TEST_HELPER.createOptimHarness();
  var sample_fn = function() {
    return 0;
  };
  var sample_x = [1, 2];

  assert.equal(harness.optim.optimNelderMead(sample_fn, sample_x).method, 'nelderMead');
  assert.equal(harness.optim.optimConjugateGradient(sample_fn, sample_x).method, 'conjugateGradient');
  assert.equal(harness.optim.optimGradientDescent(sample_fn, sample_x).method, 'gradientDescent');
  assert.equal(
    harness.optim.optimGradientDescentLineSearch(sample_fn, sample_x).method,
    'gradientDescentLineSearch'
  );
  assert.equal(harness.optim.optimBisect(sample_fn, -1, 1).method, 'bisect');
  assert.equal(harness.optim.fminsearch(sample_fn, sample_x).method, 'nelderMead');

  assert.ok(harness.calls.length >= 6);
}, { tags: ['unit', 'optim'] });

exports.MODULE_TESTS = tests;
