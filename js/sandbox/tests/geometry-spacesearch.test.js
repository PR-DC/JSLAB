/**
 * @file JSLAB geometry space-search tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for geometry spacesearch test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_SPACESEARCH_TEST_HELPER {

  /**
   * Returns value at.
   * @param {*} arr Arr.
   * @param {*} indices Indices.
   * @returns {*}
   */
  static getValueAt(arr, indices) {
    return indices.reduce(function(current, index) {
      return current[index];
    }, arr);
  }

  /**
   * Creates space search harness.
   * @returns {Object}
   */
  static createSpaceSearchHarness() {
    var messages = [];
    var jsl = {
      inter: {
        disp: function(message) {
          messages.push(message);
        },
        array: {
          getValueAt: PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_SPACESEARCH_TEST_HELPER.getValueAt
        }
      }
    };
    return {
      search: new PRDC_JSLAB_GEOMETRY_SPACE_SEARCH(jsl),
      messages: messages
    };
  }
}


const { PRDC_JSLAB_GEOMETRY_SPACE_SEARCH } = require('../geometry-spacesearch');
const { PRDC_JSLAB_PARALLEL } = require('../parallel');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('splitSearchSpace divides first dimension and scales k for each worker', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_SPACESEARCH_TEST_HELPER.createSpaceSearchHarness();
  var subdivisions = [[8, 4], [1, 1]];
  var split = harness.search.splitSearchSpace(
    [[0, 8], [10, 14]],
    subdivisions,
    4
  );
  var spaces = split[0];
  var k_out = split[1];

  assert.equal(spaces.length, 4);
  assert.deepEqual(spaces[0], [[0, 2], [10, 14]]);
  assert.deepEqual(spaces[3], [[6, 8], [10, 14]]);
  assert.equal(k_out[0][0], 2);
  assert.deepEqual(subdivisions, [[8, 4], [1, 1]]);
}, { tags: ['unit', 'geometry-spacesearch'] });

tests.add('parallel space search assigns only complete cells and covers the full first axis', function(assert) {
  const { search } = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_SPACESEARCH_TEST_HELPER.createSpaceSearchHarness();
  const subdivisions = [[10, 3], [2, 2]];
  const [spaces, local_subdivisions] = search.splitSearchSpace([[0, 10], [0, 3]], subdivisions, 4);
  assert.deepEqual(spaces, [[[0, 5], [0, 3]], [[5, 10], [0, 3]]]);
  assert.deepEqual(local_subdivisions, [[5, 3], [2, 2]]);
  assert.deepEqual(subdivisions, [[10, 3], [2, 2]]);
}, { tags: ['unit', 'geometry-spacesearch'] });

tests.add('parallel space search does not launch work after its context retires the workspace', async function(assert) {
  const { search } = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_SPACESEARCH_TEST_HELPER.createSpaceSearchHarness();
  const { jsl } = search;
  const execution = jsl.inter.execution = { generation: 0 };
  jsl.inter.parallel = { getProcessorsNum: () => 1 };
  jsl.inter.env = { babel_parser: require('@babel/parser') };
  let launches = 0, cleanups = 0;
  jsl.addForCleanup = () => { cleanups++; return () => {}; };
  const original = PRDC_JSLAB_PARALLEL.prototype.parfor;
  PRDC_JSLAB_PARALLEL.prototype.parfor = async () => { launches++; return []; };
  try {
    const context = { get threshold() { execution.generation++; return 2; } };
    const result = await search.runParallel([[0, 4]], [[2]], context, null, point => point[0] > 2)
      .catch(error => error.name);
    assert.equal(result, 'JslabInterrupted');
    assert.equal(launches, 0);
    assert.equal(cleanups, 0);
  } finally {
    PRDC_JSLAB_PARALLEL.prototype.parfor = original;
  }
}, { tags: ['unit', 'geometry-spacesearch'] });

tests.add('space search keeps the point order when many adjacent cells subdivide', function(assert) {
  const { PRDC_JSLAB_LIB_ARRAY } = require('../array');
  const jsl = { inter: {} };
  jsl.inter.array = new PRDC_JSLAB_LIB_ARRAY(jsl);
  const search = new PRDC_JSLAB_GEOMETRY_SPACE_SEARCH(jsl);
  const cells = 4096;
  const predicate = ([x]) => Math.floor(x) % 2 === 0;
  const [inside, outside] = search.run([[0, cells]], [[cells], [2]], predicate);

  assert.deepEqual(inside.map(([x]) => x), [0, cells,
    ...Array.from({ length: cells / 2 - 1 }, (_, i) => 2 * (i + 1)),
    ...Array.from({ length: cells / 2 }, (_, i) => 2 * i + 0.5)]);
  assert.deepEqual(outside.map(([x]) => x), [
    ...Array.from({ length: cells / 2 }, (_, i) => 2 * i + 1),
    ...Array.from({ length: cells / 2 }, (_, i) => 2 * i + 1.5)]);
}, { tags: ['unit', 'geometry-spacesearch'] });

tests.add('corner and index helpers return expected multidimensional coordinates', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_SPACESEARCH_TEST_HELPER.createSpaceSearchHarness();
  assert.equal(harness.search.generateCornerShifts(3).length, 8);
  assert.deepEqual(
    harness.search.getCornerIndices([3, 4]),
    [[0, 0], [2, 0], [0, 3], [2, 3]]
  );

  var nf = [
    [1, 0],
    [0, 1]
  ];
  assert.deepEqual(harness.search.generateIndicesList([2, 2], nf), [[0, 0], [1, 1]]);
  assert.deepEqual(harness.search.getCubeCorners([[1, 2], [3, 4]], [0, 0]), [1, 3, 2, 4]);
}, { tags: ['unit', 'geometry-spacesearch'] });

tests.add('dispElementSize reports initial and minimum element dimensions', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_GEOMETRY_SPACESEARCH_TEST_HELPER.createSpaceSearchHarness();
  harness.search.dispElementSize(
    [[0, 10], [0, 4]],
    [[2, 2], [5, 2]]
  );
  assert.equal(harness.messages.length, 2);
  assert.ok(harness.messages[0].includes('5.00x2.00'));
  assert.ok(harness.messages[1].includes('1.00x1.00'));
}, { tags: ['unit', 'geometry-spacesearch'] });

if(globalThis.jsl && process.versions.electron) {
  tests.add('Electron parallel space searches accept expression callbacks and keep separate worker contexts', async function(assert) {
    const runtime = globalThis.jsl;
    const shared = runtime.inter.parallel;
    const search = runtime.inter.geometry.spaceSearch();
    const workers = runtime.inter.execution.workers;
    const active = shared.run({}, null, [], () => 73);
    const existing = [...workers];
    const grids = [[[0, 4], [0, 2]], [[6, 10], [0, 2]]];
    const predicate = point => point[0] % 4 > 1.2;
    const context = {};
    const keys = points => [...new Set(points.map(point => JSON.stringify(point)))].sort();
    try {
      const results = await Promise.all(grids.map(bounds => search.runParallel(bounds, [[2, 2]], context, null, predicate)));
      for(const [index, bounds] of grids.entries()) {
        assert.deepEqual(results[index].map(keys), search.run(bounds, [[2, 2]], predicate).map(keys));
      }
      assert.equal(await active, 73);
      assert.deepEqual([...workers], existing);
      assert.deepEqual(context, {});
    } finally {
      shared.terminate();
      await active.catch(() => {});
    }
  }, { tags: ['integration', 'geometry-spacesearch'], timeout_ms: 30000 });
}

exports.MODULE_TESTS = tests;
