/**
 * @file Simulate compilation controller tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_SIMULATE_COMPILATION } = require('../compilation');
const tests = new PRDC_JSLAB_TESTS();

tests.add('Simulate shares duplicate pending animation opens and can retry after a failure', async function(assert) {
  const controller = new PRDC_JSLAB_SIMULATE_COMPILATION();
  const requests = [];
  controller.result = {};
  controller.animation_available = true;
  controller.projectFileName = () => 'Example.jsl';
  controller.platform = { host: {
    invoke: (channel, payload) => new Promise((resolve, reject) => {
      requests.push({ channel, payload, resolve, reject });
    })
  } };

  const first = controller.openAnimation();
  const duplicate = controller.openAnimation();
  const loop_options = { loop: true };
  const looped = controller.openAnimation(loop_options);
  const still_duplicate = controller.openAnimation();
  await Promise.resolve();
  assert.equal(requests.length, 2);
  assert.equal(requests[0].channel, 'JSLAB_SIMULATE_ANIMATION');
  assert.equal(requests[1].payload.options, loop_options);
  requests[0].resolve(12);
  requests[1].resolve(13);
  assert.deepEqual(await Promise.all([first, duplicate, looped, still_duplicate]), [12, 12, 13, 12]);

  const failed = assert.rejects(controller.openAnimation(), /Scene failed/);
  await Promise.resolve();
  requests[2].reject(Error('Scene failed'));
  await failed;
  const retry = controller.openAnimation();
  controller.result = {};
  const new_result = controller.openAnimation();
  await Promise.resolve();
  assert.equal(requests.length, 5);
  requests[3].resolve(14);
  requests[4].resolve(15);
  assert.deepEqual(await Promise.all([retry, new_result]), [14, 15]);
}, { tags: ['unit', 'simulate'] });

exports.MODULE_TESTS = tests;
