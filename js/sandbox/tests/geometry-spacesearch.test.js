/**
 * @file JSLAB geometry space-search tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();


tests.add('splitSearchSpace divides first dimension and scales k for each worker', function(assert) {
  const search = spaceSearch();
  var subdivisions = [[8, 4], [1, 1]];
  var split = search.splitSearchSpace(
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
}, { tags: ['command-window', 'geometry-spacesearch'] });

tests.add('parallel space search assigns only complete cells and covers the full first axis', function(assert) {
  const search = spaceSearch();
  const subdivisions = [[10, 3], [2, 2]];
  const [spaces, local_subdivisions] = search.splitSearchSpace([[0, 10], [0, 3]], subdivisions, 4);
  assert.deepEqual(spaces, [[[0, 5], [0, 3]], [[5, 10], [0, 3]]]);
  assert.deepEqual(local_subdivisions, [[5, 3], [2, 2]]);
  assert.deepEqual(subdivisions, [[10, 3], [2, 2]]);
}, { tags: ['command-window', 'geometry-spacesearch'] });

tests.add('workspace clear prevents or cancels parallel space search worker startup', async function(assert) {
  const search = spaceSearch();
  const { execution } = jsl.inter;
  const context = { get threshold() { execution.clearWorkspaceResources(); return 2; } };
  await assert.rejects(search.runParallel([[0, 4]], [[2]], context, null, point => point[0] > 2),
    error => error.name === 'JslabInterrupted');
  assert.equal(execution.workers.size, 0);

  const registrations = jsl.cleanup_registry.length;
  const pending = search.runParallel([[0, 4]], [[2]], {}, () => new Promise(() => {}), point => point[0] > 2);
  const cancelled = assert.rejects(pending, /Parallel worker pool terminated/);
  const starting_workers = execution.workers.size;
  const starting_registrations = jsl.cleanup_registry.length;
  jsl.clear();
  await cancelled;
  assert.ok(starting_workers > 0);
  assert.equal(starting_registrations, registrations + 1);
  assert.equal(execution.workers.size, 0);
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['command-window', 'geometry-spacesearch', 'workspace-clear-migration'] });

tests.add('space search keeps the point order when many adjacent cells subdivide', function(assert) {
  const search = spaceSearch();
  const cells = 4096;
  const predicate = ([x]) => Math.floor(x) % 2 === 0;
  const [inside, outside] = search.run([[0, cells]], [[cells], [2]], predicate);

  assert.deepEqual(inside.map(([x]) => x), [0, cells,
    ...Array.from({ length: cells / 2 - 1 }, (_, i) => 2 * (i + 1)),
    ...Array.from({ length: cells / 2 }, (_, i) => 2 * i + 0.5)]);
  assert.deepEqual(outside.map(([x]) => x), [
    ...Array.from({ length: cells / 2 }, (_, i) => 2 * i + 1),
    ...Array.from({ length: cells / 2 }, (_, i) => 2 * i + 1.5)]);
}, { tags: ['command-window', 'geometry-spacesearch'] });

tests.add('corner and index helpers return expected multidimensional coordinates', function(assert) {
  const search = spaceSearch();
  assert.equal(search.generateCornerShifts(3).length, 8);
  assert.deepEqual(
    search.getCornerIndices([3, 4]),
    [[0, 0], [2, 0], [0, 3], [2, 3]]
  );

  var nf = [
    [1, 0],
    [0, 1]
  ];
  assert.deepEqual(search.generateIndicesList([2, 2], nf), [[0, 0], [1, 1]]);
  assert.deepEqual(search.getCubeCorners([[1, 2], [3, 4]], [0, 0]), [1, 3, 2, 4]);
}, { tags: ['command-window', 'geometry-spacesearch'] });

tests.add('dispElementSize reports initial and minimum element dimensions', async function(assert) {
  const { main } = gui_test_app;
  const marker = 'space-search-dimensions-complete';
  const output = await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(() => PRDC_JSLAB_GUI_TESTER.runCommand(main,
    'spaceSearch().dispElementSize([[0,10],[0,4]], [[2,2],[5,2]]);', marker));
  const end = output.indexOf(marker);
  assert.equal(end, 2);
  const messages = output.slice(0, end);
  assert.deepEqual(messages.map(line => line.split(': ').at(-1)), ['5.00x2.00', '1.00x1.00']);
}, { tags: ['gui', 'geometry-spacesearch'] });

tests.add('Parallel space searches accept expression callbacks and keep separate worker contexts', async function(assert) {
  const shared = jsl.inter.parallel;
  const search = jsl.inter.geometry.spaceSearch();
  const workers = jsl.inter.execution.workers;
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
}, { tags: ['command-window', 'geometry-spacesearch'], timeout_ms: 30000 });

exports.MODULE_TESTS = tests;
