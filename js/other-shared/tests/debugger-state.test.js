/**
 * @file Live debugger settings and frame validation tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('Debugger validates settings and rejects expired frames during a live Editor run', async function(assert) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const debug = (method, args = {}) => main.evaluate((method, args) =>
    win_main.platform.host.invoke('JSLAB_DEBUGGER', method, args), method, args);
  const settings = async () => {
    const result = await debug('get_debug_state');
    assert.equal(result.success, true, result.error);
    return result.value;
  };
  const rejected = async (method, args, pattern) => {
    const result = await debug(method, args);
    assert.equal(result.success, false);
    assert.ok(pattern.test(result.error), result.error);
  };
  const source = [
    'function guiValidateDebuggerFrame() {',
    '  let value = 42;',
    '  value += 1;',
    '  debugger;',
    '  return value;',
    '}',
    'var gui_debug_validation = guiValidateDebuggerFrame();'
  ].join('\n');
  await command.withEditorScript('gui-debugger-validation', source, async (editor, filename) => {
    const breakpoint = { path: filename, line: 3, condition: 'value === 42', enabled: true };
    const original = await settings();
    let id;
    try {
      for(const invalid of [{ path: '' }, { line: 0 }, { condition: 'value >' }, { enabled: 'yes' }]) {
        await rejected('set_breakpoint', { ...breakpoint, ...invalid }, /path|positive|Unexpected token|condition or enabled/i);
      }
      await rejected('set_exception_pause', { state: 'sometimes' }, /Invalid exception pause mode/);
      const unchanged = await settings();
      assert.deepEqual(unchanged.breakpoints, original.breakpoints);
      assert.equal(unchanged.pause_on_exceptions, original.pause_on_exceptions);

      const added = await debug('set_breakpoint', breakpoint);
      assert.equal(added.success, true, added.error);
      id = added.value.id;
      const recorded = (await settings()).breakpoints.find(point => point.id === id);
      assert.deepEqual(recorded, { id, ...breakpoint });

      await editor.click('#run-menu');
      await command.confirmScriptDirectory(main, { expectPause: true });
      const waitLine = line => main.waitFor((filename, line) => win_main.debug_paused &&
        win_main.debugger.state.frames?.some(frame => frame.path === filename && frame.line === line),
      'the live script pauses at line ' + line, 10000, filename, line);
      await waitLine(3);
      const first = await settings();
      assert.deepEqual(first.breakpoints.find(point => point.id === id), recorded);
      const currentFrame = { frame_index: 0, revision: first.revision };
      await rejected('select_debug_frame', { ...currentFrame, frame_index: '0' }, /Expired debugger frame/);
      await rejected('select_debug_frame', { ...currentFrame, frame_index: first.frames.length }, /Expired debugger frame/);
      await rejected('resume_execution', { action: 'skip' }, /Unknown debugger action/);
      assert.equal((await debug('select_debug_frame', currentFrame)).success, true);

      await command.submitCommand(main, 'dbcont', { paused: true });
      await waitLine(4);
      await rejected('select_debug_frame', currentFrame, /Expired debugger frame/);
      const second = await settings();
      assert.equal((await debug('select_debug_frame', { frame_index: 0, revision: second.revision })).success, true);
      await command.submitCommand(main, 'dbcont', { paused: true });
      await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the source finishes after both pauses');
      await rejected('select_debug_frame', { frame_index: 0, revision: second.revision }, /Expired debugger frame/);
      await command.runCommand(main, 'if(gui_debug_validation !== 43) throw Error("Unexpected result after debugger validation");',
        'gui-debugger-validation-result');
    } finally {
      if(await main.evaluate(() => win_main.evaluating || win_main.debug_paused)) {
        await main.evaluate(() => win_main.platform.host.send('SandboxWindow', 'interrupt-execution', true));
        await main.waitFor(() => !win_main.evaluating && !win_main.debug_paused, 'the debugger validation script is idle');
      }
      if(id) await debug('remove_breakpoint', { id });
      await command.runCommand(main, 'delete globalThis.guiValidateDebuggerFrame; delete globalThis.gui_debug_validation;',
        'gui-debugger-validation-cleaned');
    }
  });
}, { tags: ['gui', 'debugger'], timeout_ms: 45000 });
