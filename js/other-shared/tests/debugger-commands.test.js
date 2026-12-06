/**
 * @file Debugger command syntax through the live Command Window
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('Command Window handles debugger command forms and keeps settings intact on invalid input', async function(assert) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const status = async () => {
    let state;
    await command.captureCommandOutput(async lines => {
      await command.submitCommand(main, 'dbstatus');
      state = await assert.waitFor(() => lines.find(line => line.startsWith('{"breakpoints":')),
        'dbstatus displays the live breakpoint settings');
    });
    return JSON.parse(state);
  };
  const submit = text => command.submitCommand(main, text);
  const waitStatus = (predicate, description) => assert.waitFor(async () => {
    const settings = await status();
    return predicate(settings) ? settings : false;
  }, description);
  const query = text => JSON.stringify(text);
  const atPath = (filename, settings) => settings.breakpoints.filter(point => point.path === filename)
    .map(({ line, condition, enabled }) => ({ line, condition, enabled })).sort((a, b) => a.line - b.line);
  const original = await status();
  try {
    await command.withEditorScript('gui debugger command forms', 'var gui_cmd_test_value = 1;\ngui_cmd_test_value += 1;\ngui_cmd_test_value++;',
      async (_editor, filename) => {
        const path = query(filename);
        await submit('dbstop in ' + path + ' at 2 if gui_cmd_test_value > 2');
        await submit('dbstop(' + path + ', 3, "gui_cmd_test_value === 2", false)');
        const configured = await waitStatus(state => atPath(filename, state).length === 2, 'both command forms install a breakpoint');
        assert.deepEqual(atPath(filename, configured), [
          { line: 2, condition: 'gui_cmd_test_value > 2', enabled: true },
          { line: 3, condition: 'gui_cmd_test_value === 2', enabled: false }
        ]);
        await submit('dbstop in ' + path);
        await waitStatus(state => atPath(filename, state).some(point => point.line === 1), 'the command form defaults to the first line');
        await submit('dbclear(' + path + ', 1)');
        await waitStatus(state => !atPath(filename, state).some(point => point.line === 1), 'dbclear removes the requested line');
        await submit('dbstop(' + path + ')');
        await waitStatus(state => atPath(filename, state).some(point => point.line === 1), 'the function form defaults to the first line');

        const before = await status();
        for(const [text, message] of [
          ['dbstep unknown', 'Expected dbstep in, out, or over.'],
          ['dbstop(' + path + ', 0)', 'Expected a script path and positive line number.'],
          ['dbcont extra', 'This debugger command takes no arguments.'],
          ['dbup', 'No further paused user frame.']
        ]) {
          await submit(text);
          await main.waitFor(message => [...document.querySelectorAll('#command-window-messages .error')]
            .some(row => row.textContent === message), 'the Command Window reports ' + message, 10000, message);
        }
        assert.deepEqual(await status(), before);

        await submit('dbstop("error")');
        await waitStatus(state => state.pause_on_exceptions === 'uncaught', 'uncaught exception pauses are enabled');
        await submit('dbstop if caught error');
        await waitStatus(state => state.pause_on_exceptions === 'all', 'caught exception pauses are enabled');
        await submit('dbclear if error');
        await waitStatus(state => state.pause_on_exceptions === 'none', 'exception pauses are cleared');

        await submit('dbclear("all")');
        await waitStatus(state => state.breakpoints.length === 0, 'the function form clears all breakpoints');
        await command.runCommand(main, 'var gui_debug_dynamic_path = ' + path + ';',
          'gui-debugger-dynamic-path');
        await submit('dbstop(gui_debug_dynamic_path, 2)');
        await main.waitFor(() => !win_main.evaluating, 'the normal sandbox evaluates the variable path');
        const dynamic = await waitStatus(state => atPath(filename, state).length === 1, 'the calculated path sets the breakpoint');
        assert.deepEqual(atPath(filename, dynamic), [{ line: 2, condition: '', enabled: true }]);
        await submit('dbclear all');
        await waitStatus(state => state.breakpoints.length === 0, 'the command form clears all breakpoints');
      });
  } finally {
    await submit('dbclear all');
    for(const point of original.breakpoints) {
      await submit('dbstop(' + [point.path, point.line, point.condition, point.enabled].map(query).join(', ') + ')');
    }
    const restore = { none: 'dbclear if error', uncaught: 'dbstop if error', all: 'dbstop if caught error' };
    await submit(restore[original.pause_on_exceptions]);
    await command.runCommand(main, 'delete globalThis.gui_debug_dynamic_path;', 'gui-debugger-command-forms-cleaned');
  }
}, { tags: ['gui', 'debugger'], timeout_ms: 55000, expected_command_errors: [
  'Expected dbstep in, out, or over.', 'Expected a script path and positive line number.',
  'This debugger command takes no arguments.', 'No further paused user frame.'
] });
