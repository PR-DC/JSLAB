/**
 * @file JSLAB geometry boundary-follow 3D tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('constructor validates bbox and normalizes 3D bounds', function(assert) {
  assert.throws(function() {
    return boundaryFollow3D(function() {
      return true;
    }, null);
  }, function(err) {
    return err.message === jsl.inter.lang.string(274);
  });

  assert.throws(function() {
    return boundaryFollow3D(function() {
      return true;
    }, {
      bbox: { xmin: 0, xmax: 1, ymin: 0, ymax: 1, zmin: 0, zmax: Infinity }
    });
  }, function(err) {
    return err.message === jsl.inter.lang.string(275);
  });

  var follower = boundaryFollow3D(function() {
    return true;
  }, {
    bbox: { xmin: 2, xmax: -2, ymin: 4, ymax: -4, zmin: 6, zmax: -6 }
  });
  assert.deepEqual(follower._bbox, {
    xmin: -2, xmax: 2,
    ymin: -4, ymax: 4,
    zmin: -6, zmax: 6
  });
}, { tags: ['command-window', 'geometry-boundaryfollow3d'] });

tests.add('feasible cache avoids duplicate evaluations and honors maxEval', function(assert) {
  var calls = 0;
  var follower = boundaryFollow3D(
    function(x, y, z) {
      calls += 1;
      return x + y + z > 0;
    },
    {
      bbox: { xmin: -1, xmax: 1, ymin: -1, ymax: 1, zmin: -1, zmax: 1 },
      logMode: 'unique',
      maxEval: 5
    }
  );

  assert.equal(follower._feasibleXYZ(1, 1, 1), true);
  assert.equal(follower._feasibleXYZ(1, 1, 1), true);
  assert.equal(calls, 1);
  assert.equal(follower.N[0].length, 1);

  follower.opts.logMode = 'all';
  follower._feasibleXYZ(1, 1, 1);
  assert.equal(calls, 1);
  assert.equal(follower.N[0].length, 2);

  var limited = boundaryFollow3D(
    function() {
      return true;
    },
    {
      bbox: { xmin: 0, xmax: 1, ymin: 0, ymax: 1, zmin: 0, zmax: 1 },
      maxEval: 0
    }
  );

  assert.throws(function() {
    limited._feasibleXYZ(0, 0, 0);
  }, function(err) {
    return err.message === jsl.inter.lang.string(276).replace('{max}', 0);
  });
}, { tags: ['command-window', 'geometry-boundaryfollow3d'] });

exports.MODULE_TESTS = tests;
