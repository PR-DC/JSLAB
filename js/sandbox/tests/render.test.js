/**
 * @file JSLAB render submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for render test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_RENDER_TEST_HELPER {

  /**
   * Waits for ms.
   * @param {*} ms Ms.
   * @returns {Promise}
   */
  static waitMs(ms) {
    return new Promise(function(resolve) {
      setTimeout(resolve, ms);
    });
  }
}


const { PRDC_JSLAB_LIB_RENDER } = require('../render');
const { PRDC_JSLAB_LIB } = require('../jslab');
const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('debounceIn executes immediately and suppresses repeated calls in window', async function(assert) {
  var render = new PRDC_JSLAB_LIB_RENDER({});
  var calls = [];
  var debounced = render.debounceIn(function(value) {
    calls.push(value);
  }, 20);

  debounced(1);
  debounced(2);
  assert.deepEqual(calls, [1]);

  await PRDC_JSLAB_SANDBOX_TESTS_RENDER_TEST_HELPER.waitMs(30);
  debounced(3);
  assert.deepEqual(calls, [1, 3]);
}, { tags: ['unit', 'render'] });

tests.add('render debouncing rejects cooldowns that would overflow the native timer', function(assert) {
  const render = new PRDC_JSLAB_LIB_RENDER({});
  for(const method of ['debounceIn', 'debounceOut', 'debounceInOut']) {
    assert.throws(() => render[method](() => {}, 0x80000000), RangeError);
    assert.throws(() => render[method](() => {}, Infinity), RangeError);
    assert.equal(typeof render[method](() => {}, 0x7fffffff), 'function');
  }
}, { tags: ['unit', 'render'] });

tests.add('debounceOut executes once at end of window using latest args', async function(assert) {
  var render = new PRDC_JSLAB_LIB_RENDER({});
  var calls = [];
  var debounced = render.debounceOut(function(value) {
    calls.push(value);
  }, 20);

  debounced('a');
  debounced('b');
  assert.deepEqual(calls, []);
  await PRDC_JSLAB_SANDBOX_TESTS_RENDER_TEST_HELPER.waitMs(30);
  assert.deepEqual(calls, ['b']);
}, { tags: ['unit', 'render'] });

tests.add('debounceInOut executes on leading and trailing edges', async function(assert) {
  var render = new PRDC_JSLAB_LIB_RENDER({});
  var calls = [];
  var debounced = render.debounceInOut(function(value) {
    calls.push(value);
  }, 20);

  debounced(10);
  debounced(20);
  assert.deepEqual(calls, [10]);

  await PRDC_JSLAB_SANDBOX_TESTS_RENDER_TEST_HELPER.waitMs(50);
  assert.deepEqual(calls, [10, 20]);
}, { tags: ['unit', 'render'] });

tests.add('trailing render callbacks use the receiver of the latest call', async function(assert) {
  const render = new PRDC_JSLAB_LIB_RENDER({});
  for(const method of ['debounceInOut', 'debounceOut']) {
    const calls = [];
    const debounced = render[method](function(value) {
      calls.push([this.id, value]);
    }, 10);
    debounced.call({ id: 'first' }, 1);
    debounced.call({ id: 'last' }, 2);
    await PRDC_JSLAB_SANDBOX_TESTS_RENDER_TEST_HELPER.waitMs(30);
    assert.deepEqual(calls.at(-1), ['last', 2]);
  }
}, { tags: ['unit', 'render'] });

tests.add('a saved render callback starts a fresh burst after workspace invalidation', async function(assert) {
  const jsl = { inter: {}, cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup };
  const timers = new Map();
  let sequence = 0;
  jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
  jsl.inter.setTimeout = callback => {
    const id = sequence++;
    timers.set(id, callback);
    return id;
  };
  jsl.inter.clearTimeout = id => timers.delete(id);
  const render = new PRDC_JSLAB_LIB_RENDER(jsl);
  for(const method of ['debounceIn', 'debounceInOut', 'debounceOut']) {
    const calls = [];
    const debounced = render[method](value => calls.push(value), 20);
    debounced('first');
    debounced('obsolete');
    assert.equal(timers.size, 1);
    assert.equal(jsl.cleanup_registry.length, 1);
    const stale_timer = [...timers.values()][0];

    jsl.inter.execution.cancel(null);
    const [old] = jsl.cleanup_registry.splice(0);
    debounced('next');
    debounced('latest');
    old.fun();
    stale_timer();
    assert.equal(timers.size, 1);
    for(const [id, tick] of timers) {
      timers.delete(id);
      tick();
    }
    const expected = method === 'debounceIn' ? ['first', 'next'] :
      (method === 'debounceInOut' ? ['first', 'next', 'latest'] : ['latest']);
    assert.deepEqual(calls, expected);
    assert.equal(jsl.cleanup_registry.length, 0);
  }
}, { tags: ['unit', 'render'] });

tests.add('interruption during timer registration retires the leading and trailing draw', function(assert) {
  for(const retire_on of [1, 2]) {
    const jsl = { inter: {}, cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup };
    const execution = jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
    const timers = new Map(), calls = [];
    let sequence = 0;
    jsl.inter.setTimeout = callback => {
      const id = ++sequence;
      if(id === retire_on) {
        execution.cancel(null);
        for(const entry of jsl.cleanup_registry.splice(0)) entry.fun();
      }
      timers.set(id, callback);
      return id;
    };
    jsl.inter.clearTimeout = id => timers.delete(id);
    const draw = new PRDC_JSLAB_LIB_RENDER(jsl).debounceInOut(value => calls.push(value), 10);
    const tick = () => {
      const [id, callback] = timers.entries().next().value;
      timers.delete(id);
      callback();
    };
    draw('leading');
    if(retire_on === 2) {
      draw('trailing');
      tick();
    }
    assert.deepEqual(calls, retire_on === 1 ? [] : ['leading']);
    assert.equal(timers.size, 0);
    assert.equal(jsl.cleanup_registry.length, 0);
    draw('new workspace');
    tick();
    assert.equal(calls.at(-1), 'new workspace');
    assert.equal(timers.size, 0);
    assert.equal(jsl.cleanup_registry.length, 0);
  }
}, { tags: ['unit', 'render'] });

tests.add('a render burst shares one timer even when the trailing callback requests another draw', function(assert) {
  const timers = new Map(), calls = [];
  let next_timer = 0;
  const jsl = { inter: {
    setTimeout(callback) { timers.set(++next_timer, callback); return next_timer; },
    clearTimeout(id) { timers.delete(id); }
  }, cleanup_registry: [], addForCleanup: PRDC_JSLAB_LIB.prototype.addForCleanup };
  const render = new PRDC_JSLAB_LIB_RENDER(jsl);
  const tick = () => {
    assert.equal(timers.size, 1);
    assert.equal(jsl.cleanup_registry.length, 1);
    const [id, callback] = timers.entries().next().value;
    timers.delete(id);
    callback();
  };
  const draw = render.debounceInOut(value => {
    calls.push(value);
    if(value === 1000) {
      draw(1001);
      draw(1002);
    }
  }, 10);
  for(let value = 0; value <= 1000; value++) draw(value);
  assert.deepEqual(calls, [0]);
  assert.equal(next_timer, 1);
  tick();
  assert.deepEqual(calls, [0, 1000]);
  tick();
  assert.deepEqual(calls, [0, 1000, 1002]);
  tick();
  assert.equal(timers.size, 0);
  assert.equal(jsl.cleanup_registry.length, 0);
  assert.equal(next_timer, 3);
}, { tags: ['unit', 'render'] });

tests.add('slow debounced draws run one at a time and keep only the latest pending draw', async function(assert) {
  for(const method of ['debounceInOut', 'debounceOut']) {
    const timers = new Map();
    const execution = { generation: 0 };
    let next = 0, finish;
    const render = new PRDC_JSLAB_LIB_RENDER({ inter: {
      execution,
      setTimeout(callback) { timers.set(++next, callback); return next; },
      clearTimeout(id) { timers.delete(id); }
    } });
    const tick = () => {
      const [id, callback] = timers.entries().next().value;
      timers.delete(id);
      callback();
    };
    const received = [];
    const draw = render[method](value => {
      received.push(value);
      if(value === 0) return new Promise(resolve => { finish = resolve; });
    }, 10);
    draw(0);
    if(method === 'debounceOut') tick();
    for(let value = 1; value <= 50; value++) draw(value);
    if(timers.size) tick();
    for(let value = 51; value <= 100; value++) draw(value);
    if(timers.size) tick();
    assert.deepEqual(received, [0]);
    assert.equal(timers.size, 0);

    finish();
    await new Promise(setImmediate);
    assert.equal(timers.size, 1);
    tick();
    assert.deepEqual(received, [0, 100]);
    if(timers.size) tick();
    assert.equal(timers.size, 0);

    draw(0);
    if(method === 'debounceOut') tick();
    draw(101);
    if(timers.size) tick();
    execution.generation++;
    draw(200);
    finish();
    await new Promise(setImmediate);
    tick();
    assert.deepEqual(received, [0, 100, 0, 200]);
    assert.equal(timers.size, 0);
  }
}, { tags: ['unit', 'render'] });

tests.add('debounced callback failures report only in their owning workspace', async function(assert) {
  const reports = [];
  const timers = new Map();
  let next_timer = 0;
  const execution = { generation: 0 };
  const render = new PRDC_JSLAB_LIB_RENDER({ inter: {
    execution,
    eval: { reportAsyncError: error => reports.push(error.message) },
    setTimeout(callback) { timers.set(++next_timer, callback); return next_timer; },
    clearTimeout(id) { timers.delete(id); }
  } });
  const live = Promise.reject(Error('Live leading render failed'));
  live.catch(() => {});
  render.debounceIn(() => live, 20)();
  await new Promise(resolve => setImmediate(resolve));

  const trailing = render.debounceOut(() => { throw Error('Live trailing render failed'); }, 20);
  trailing();
  const fire = timers.get(next_timer);
  timers.delete(next_timer);
  fire();
  const immediate = render.debounceIn(() => { throw Error('Immediate render failed'); }, 20);
  assert.throws(() => immediate(), /Immediate render failed/);

  let fail;
  const old = new Promise((_resolve, reject) => { fail = reject; });
  old.catch(() => {});
  render.debounceIn(() => old, 20)();
  execution.generation++;
  fail(Error('Retired render failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reports, ['Live leading render failed', 'Live trailing render failed']);
}, { tags: ['unit', 'render'] });

tests.add('debounced render callbacks report thenable failures without rereading the result getter', async function(assert) {
  const reports = [];
  let tick, reads = 0;
  const render = new PRDC_JSLAB_LIB_RENDER({ inter: {
    eval: { reportAsyncError: error => reports.push(error.message) },
    setTimeout(callback) { tick = callback; return 1; },
    clearTimeout() {}
  } });
  const debounced = render.debounceOut(() => ({
    get then() {
      if(++reads > 1) throw Error('Render then read twice');
      return (_resolve, reject) => reject(Error('Render thenable rejected'));
    }
  }), 10);
  debounced();
  tick();
  await new Promise(setImmediate);
  assert.equal(reads, 1);
  assert.deepEqual(reports, ['Render thenable rejected']);

  render.debounceIn(() => ({ get then() { throw Error('Render then getter failed'); } }), 10)();
  await new Promise(setImmediate);
  assert.deepEqual(reports, ['Render thenable rejected', 'Render then getter failed']);
}, { tags: ['unit', 'render'] });

tests.add('debounced async draws sample their workspace when they finish', async function(assert) {
  const execution = { generation: 0 };
  let tick, finish, refreshes = 0;
  const render = new PRDC_JSLAB_LIB_RENDER({ ready: true,
    _scheduleActivityWorkspaceRefresh() { refreshes++; },
    inter: { execution, setTimeout(callback) { tick = callback; return 1; }, clearTimeout() {} }
  });
  render.debounceIn(() => {}, 10)();
  tick();
  assert.equal(refreshes, 0);
  const draw = () => new Promise(resolve => { finish = resolve; });
  render.debounceIn(draw, 10)();
  tick();
  finish();
  await new Promise(setImmediate);
  assert.equal(refreshes, 1);
  const trailing = render.debounceOut(draw, 10);
  trailing();
  tick();
  finish();
  await new Promise(setImmediate);
  assert.equal(refreshes, 2);
  trailing();
  tick();
  execution.generation++;
  finish();
  await new Promise(setImmediate);
  assert.equal(refreshes, 2);
}, { tags: ['unit', 'render'] });

exports.MODULE_TESTS = tests;
