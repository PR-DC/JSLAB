/**
 * @file JSLAB geometry boundary-follow 2D tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for geometry boundaryfollow2d test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_BOUNDARYFOLLOW2D_TEST_HELPER {

  /**
   * Creates language harness.
   * @returns {Object}
   */
  static createLanguageHarness() {
    return {
      inter: {
        lang: {
          string: function(id) {
            return 'LANG_' + id;
          }
        }
      }
    };
  }
}


const { PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_2D } = require('../geometry-boundaryfollow2d');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('constructor validates bbox and normalizes coordinate limits', function(assert) {
  var jsl = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_BOUNDARYFOLLOW2D_TEST_HELPER.createLanguageHarness();

  assert.throws(function() {
    return new PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_2D(jsl, function() {
      return true;
    }, null);
  }, function(err) {
    return String(err.message).includes('LANG_274');
  });

  assert.throws(function() {
    return new PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_2D(jsl, function() {
      return true;
    }, {
      bbox: { xmin: 0, xmax: 1, ymin: 0, ymax: NaN }
    });
  }, function(err) {
    return String(err.message).includes('LANG_284');
  });

  var follower = new PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_2D(jsl, function() {
    return true;
  }, {
    bbox: { xmin: 4, xmax: -2, ymin: 7, ymax: -3 }
  });
  assert.deepEqual(follower._bbox, { xmin: -2, xmax: 4, ymin: -3, ymax: 7 });
}, { tags: ['unit', 'geometry-boundaryfollow2d'] });

tests.add('nearest grid node uses the stored coordinates when the final cell is shorter', function(assert) {
  const jsl = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_BOUNDARYFOLLOW2D_TEST_HELPER.createLanguageHarness();
  jsl.inter.math = { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) };
  const follower = new PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_2D(jsl, (x, y) => x > 0.4 && y > 0.55 && y < 0.65, {
    bbox: { xmin: 0, xmax: 1, ymin: 0, ymax: 1 }, snapBand: 0
  });
  const axis = follower._buildAxis(0, 1, 0.3);
  assert.equal(follower._nearestAxisIndex(axis, 0.7, 4), 2);
  assert.equal(follower._nearestAxisIndex(axis, 0.85, 4), 3);
  assert.equal(follower._nearestAxisIndex(axis, 0.99, 4), 4);
  assert.equal(follower._nearestAxisIndex(axis, -1, 4), 0);
  const bracket = follower._refineEdgeToFineBracket(follower._makeFineContext(0.3, 0.3), {
    orient: 'H', a: { x: 0, y: 0.7 }, b: { x: 1, y: 0.7 }
  });
  assert.deepEqual(bracket, { orient: 'H', i: 1, jNode: 2, s0: false, s1: true });
}, { tags: ['unit', 'geometry-boundaryfollow2d'] });

tests.add('feasibility cache logs evaluations and resetLogs supports keepCache', function(assert) {
  var calls = 0;
  var follower = new PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_2D(
    PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_BOUNDARYFOLLOW2D_TEST_HELPER.createLanguageHarness(),
    function(x, y) {
      calls += 1;
      return x + y > 0;
    },
    {
      bbox: { xmin: -1, xmax: 1, ymin: -1, ymax: 1 },
      logMode: 'all',
      maxEval: 20
    }
  );

  assert.equal(follower._feasibleXY(1, 1), true);
  assert.equal(follower._feasibleXY(1, 1), true);
  assert.equal(calls, 1);
  assert.equal(follower.N[0].length, 2);

  follower.resetLogs(true);
  assert.equal(follower.evalCount, 0);
  assert.equal(follower._cache.size, 1);

  follower._feasibleXY(1, 1);
  assert.equal(calls, 1);
  assert.equal(follower.N[0].length, 1);

  follower.resetLogs(false);
  assert.equal(follower._cache.size, 0);
}, { tags: ['unit', 'geometry-boundaryfollow2d'] });

exports.MODULE_TESTS = tests;
