/**
 * @file JSLAB render submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

tests.add('Render debouncing preserves the leading call, latest receiver and native timer limits', async function(assert) {
  for(const [debounce, leading, trailing] of [[debounceIn, true, false], [debounceOut, false, true], [debounceInOut, true, true]]) {
    assert.throws(() => debounce(() => {}, 0x80000000), /Render cooldown exceeds/);
    assert.throws(() => debounce(() => {}, Infinity), /Render cooldown exceeds/);
    assert.equal(typeof debounce(() => {}, 0x7fffffff), 'function');
    const seen = [];
    const draw = debounce(function(value) { seen.push([this.name, value]); }, 30);
    draw.call({ name: 'first' }, 1);
    draw.call({ name: 'ignored' }, 2);
    draw.call({ name: 'latest' }, 3);
    const immediate = leading ? [['first', 1]] : [];
    assert.deepEqual(seen, immediate);
    if(trailing) {
      await assert.waitFor(() => seen.length > immediate.length, 'the trailing draw runs');
      assert.deepEqual(seen, [...immediate, ['latest', 3]]);
    }
    await new Promise(resolve => setTimeout(resolve, 70));
    const previous = seen.length;
    draw.call({ name: 'next burst' }, 4);
    await assert.waitFor(() => seen.length > previous, 'a later draw starts a fresh burst');
    assert.deepEqual(seen.at(-1), ['next burst', 4]);
  }
}, { tags: ['command-window', 'render-debounce'], timeout_ms: 10000 });

tests.add('Slow or reentrant render callbacks coalesce pending draws on the real workspace scheduler', async function(assert) {
  for(const debounce of [debounceInOut, debounceOut]) {
    let finish;
    const seen = [];
    const draw = debounce(value => {
      seen.push(value);
      if(value === 0) return new Promise(resolve => { finish = resolve; });
      if(value === 3) {
        draw(4);
        draw(5);
      }
    }, 30);
    try {
      draw(0);
      await assert.waitFor(() => finish, 'the first draw starts');
      draw(1);
      draw(2);
      await new Promise(resolve => setTimeout(resolve, 70));
      draw(3);
      assert.deepEqual(seen, [0]);
      finish();
      await assert.waitFor(() => seen.length >= 3, 'the latest deferred and reentrant draws finish');
      assert.deepEqual(seen, [0, 3, 5]);
    } finally {
      finish?.();
    }
  }
}, { tags: ['command-window', 'render-debounce'], timeout_ms: 10000 });

tests.add('Workspace cleanup retires a pending draw and the saved callback starts a new burst', async function(assert) {
  const seen = [];
  const draw = debounceInOut(value => seen.push(value), 40);
  draw('initial');
  draw('retired');
  jsl.clear();
  draw('new');
  draw('latest');
  await assert.waitFor(() => seen.length >= 3, 'the replacement workspace finishes its trailing draw');
  assert.deepEqual(seen, ['initial', 'new', 'latest']);
}, { tags: ['command-window', 'render-debounce', 'render-workspace-clear'], timeout_ms: 10000 });

if(globalThis.gui_test_app) {
  tests.add('An asynchronous debounced draw publishes its final value to the Workspace', async function(assert) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    const { main } = gui_test_app;
    for(const [method, value] of [['debounceIn', 17], ['debounceOut', 23]]) {
      const variable = 'gui_render_draw_' + method;
      try {
        await tester.runCommand(main, '{ const draw = ' + method + '(async () => { await new Promise(resolve => setTimeout(resolve, 20)); ' +
          'globalThis.' + variable + ' = ' + value + '; }, 20); draw(); }', 'render-draw-started-' + value);
        const row = '#workspace [variable="' + variable + '"]';
        await main.waitFor(row => document.querySelector(row + ' .col-2')?.textContent === 'number',
          'the Workspace shows the variable created by the completed draw', 5000, row);
        await tester.runWorkspaceTest({
          name: 'verify the published draw value',
          fun: function(assert, variable, value) { assert.equal(globalThis[variable], value); }
        }, assert, variable, value);
      } finally {
        await tester.runCommand(main, 'delete globalThis.' + variable + ';', 'render-draw-removed-' + value);
      }
    }
  }, { tags: ['gui', 'render-debounce'], timeout_ms: 20000 });

  tests.add('Debounced callback failures appear once in the Command Window for the active workspace', function(assert) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    return tester.captureCommandOutput(async lines => {
      await tester.runWorkspaceTest({
        name: 'run callbacks that fail during a draw and after workspace cleanup',
        fun: async function(assert) {
          const synchronous = debounceIn(() => { throw Error('GUI immediate draw failure'); }, 20);
          assert.throws(synchronous, /GUI immediate draw failure/);
          let thenReads = 0;
          debounceOut(() => ({
            get then() {
              thenReads++;
              return (_resolve, reject) => reject(Error('GUI trailing draw failure'));
            }
          }), 20)();
          debounceIn(() => ({ get then() { throw Error('GUI draw then getter failure'); } }), 20)();
          await assert.waitFor(() => thenReads > 0, 'the deferred draw reads its thenable');
          let reject;
          debounceIn(() => new Promise((_resolve, fail) => { reject = fail; }), 20)();
          jsl.inter.execution.clearWorkspaceResources();
          reject(Error('GUI retired draw failure'));
          await jsl._Promise.resolve();
          assert.equal(thenReads, 1);
        }
      }, assert);
      await assert.waitFor(() => lines.some(line => line.includes('Error: GUI trailing draw failure')) &&
        lines.some(line => line.includes('Error: GUI draw then getter failure')), 'both active callback failures are displayed');
    });
  }, { tags: ['gui', 'render-debounce'], expected_command_errors: [
    /^Error: GUI trailing draw failure(?:\n|$)/, /^Error: GUI draw then getter failure(?:\n|$)/
  ], timeout_ms: 20000 });
}

exports.MODULE_TESTS = tests;
