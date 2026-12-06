/**
 * @file Live debugger transport and frame publication tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('Debugger routes live frame requests and keeps the selected scope when a request fails', async function(assert) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const request = (method, args = {}) => main.evaluate((method, args) =>
    win_main.platform.host.invoke('JSLAB_DEBUGGER', method, args), method, args);
  const source = [
    'function guiDispatchChild() {',
    '  let gui_dispatch_child = 7;',
    '  debugger;',
    '  gui_dispatch_child += 1;',
    '  return gui_dispatch_child;',
    '}',
    'function guiDispatchCaller() {',
    '  let gui_dispatch_caller = 20;',
    '  const result = guiDispatchChild();',
    '  return result + gui_dispatch_caller;',
    '}',
    'var gui_dispatch_result = guiDispatchCaller();'
  ].join('\n');
  const submit = source => command.submitCommand(main, source, { paused: true });
  await command.withEditorScript('gui-debugger-dispatcher', source, async editor => {
    try {
      await editor.click('#run-menu');
      await command.confirmScriptDirectory(main, { expectPause: true });
      const line = await main.waitFor(() => win_main.debug_paused && win_main.debugger.state.frames[0]?.name === 'guiDispatchChild' &&
        { index: win_main.debugger.frame_index, line: win_main.debugger.state.frames[0].line },
      'the real debugger pauses in the child');
      assert.deepEqual(line, { index: 0, line: 3 });

      const state = await request('get_debug_state');
      assert.equal(state.success, true);
      const parent = state.value.frames.findIndex(frame => frame.name === 'guiDispatchCaller');
      assert.ok(parent > 0);
      const read = await request('evaluate_debug_expression', { expression: 'gui_dispatch_caller', frame_index: parent });
      assert.equal(read.success, true, read.error);
      assert.equal(read.value.preview ?? String(read.value.value?.value), '20');
      const child = await request('select_debug_frame', { frame_index: 0 });
      assert.equal(child.success, true, child.error);
      await main.waitFor(() => win_main.debugger.frame_index === 0, 'the debugger selects the child frame');
      await submit('dbup');
      await main.waitVisible('#workspace [variable="gui_dispatch_caller"]');
      const selected = await main.evaluate(() => ({
        index: win_main.debugger.frame_index, revision: win_main.debugger.state.revision, token: win_main.debugger.scopeToken()
      }));
      assert.equal(selected.index, parent);
      for(const [method, args, expected] of [
        ['select_debug_frame', { frame_index: 0, revision: selected.revision - 1 }, 'Expired debugger frame.'],
        ['missing_gui_debugger_method', {}, 'Unknown debugger command.']
      ]) {
        assert.deepEqual(await request(method, args), { success: false, error: expected });
      }
      assert.equal(await main.evaluate(() => win_main.debugger.scopeToken()), selected.token);
      await main.waitVisible('#workspace [variable="gui_dispatch_child"]', false);
      await main.waitVisible('#workspace [variable="gui_dispatch_caller"]');

      await submit('dbdown');
      await main.waitVisible('#workspace [variable="gui_dispatch_child"]');
      const revision = await main.evaluate(() => win_main.debugger.state.revision);
      await submit('dbstep over');
      await main.waitFor(revision => win_main.debug_paused && win_main.debugger.state.revision > revision &&
        win_main.debugger.state.frames[0]?.line > 3, 'stepping over advances the real debugger', 10000, revision);
      await submit('dbstep out');
      await main.waitFor(() => win_main.debug_paused && win_main.debugger.state.frames[0]?.name === 'guiDispatchCaller',
        'stepping out returns to the real caller');
      await submit('dbcont');
      await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the step and continue complete');
      await command.runCommand(main, 'if(gui_dispatch_result !== 28) throw Error("Unexpected result after debugger stepping");',
        'gui-debugger-dispatch-verified');

      await command.submitCommand(main, 'var gui_dispatch_quit = 1; debugger; gui_dispatch_quit = 2;');
      await main.waitFor(() => win_main.debug_paused, 'the quit probe pauses in the Command Window');
      await submit('dbquit');
      await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'dbquit ends the paused command');
      await command.runCommand(main, 'if(gui_dispatch_quit !== 1) throw Error("dbquit ran past the pause");',
        'gui-debugger-quit-verified');
    } finally {
      if(await main.evaluate(() => win_main.evaluating || win_main.debug_paused)) {
        await main.evaluate(() => win_main.platform.host.send('SandboxWindow', 'interrupt-execution', true));
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the dispatcher script is idle');
      }
      await command.runCommand(main, 'delete globalThis.guiDispatchChild; delete globalThis.guiDispatchCaller; ' +
        'delete globalThis.gui_dispatch_result; delete globalThis.gui_dispatch_quit;',
        'gui-debugger-dispatch-cleaned');
    }
  });
}, { tags: ['gui', 'debugger'], timeout_ms: 45000 });
