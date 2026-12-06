/**
 * @file Main window command and script evaluation scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const scenario = { tags: ['gui', 'integration'], timeout_ms: 45000 };

tests.add('GUI Command Window ignores empty input and records a real workspace result', async function(assert) {
  const { main } = gui_test_app;
  const initial_count = await main.evaluate(() => win_main.command_window.N_messages);
  await PRDC_JSLAB_GUI_TESTER.submitCommand(main, '');
  assert.equal(await main.evaluate(() => win_main.command_window.N_messages), initial_count);
  const command = 'var gui_shared_result = 17;';
  try {
    await PRDC_JSLAB_GUI_TESTER.submitCommand(main, command);
    await main.waitFor(() => !win_main.evaluating &&
      document.querySelector('#workspace [variable="gui_shared_result"]'), 'real workspace result');
    assert.deepEqual(await main.evaluate(command => ({
      history: win_main.command_history.history.includes(command),
      input: win_main.command_window.code_input.getValue()
    }), command), { history: true, input: '' });
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_shared_result;', 'gui-shared-result-removed');
  }
}, scenario);

const commandDiagnostics = [
  'TypeError: plain-text Command Window diagnostic',
  'Reading the test input\n  RangeError: plain-text Command Window diagnostic on a later line',
  'ERROR: plain-text tool diagnostic',
  '[CODE-0][2026-12-06 14:11:22][CODE-0] Error: plain-text application log diagnostic',
  '[CODE-1] Render gone error: plain-text renderer exit diagnostic'
];

tests.add('GUI tester captures plain-text errors from Command Window output', async function(assert) {
  const { main } = gui_test_app;
  const start = main.command_window_errors.length;
  const entries = await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(() => PRDC_JSLAB_GUI_TESTER.runCommand(main,
    commandDiagnostics.map(text => 'disp(' + JSON.stringify(text) + ');').join('\n') + '\ndisp("The error rate is zero");',
    'gui-plain-text-diagnostic-seen'));
  assert.ok(commandDiagnostics.every(text => entries.includes(text)));
  assert.deepEqual(main.command_window_errors.slice(start), commandDiagnostics);
}, { ...scenario, tags: [...scenario.tags, 'command-output-diagnostics'],
  expected_command_errors: commandDiagnostics });

tests.add('GUI runs selected lines from a real script and preserves its path', async function(assert) {
  const { main } = gui_test_app;
  const file = gui_test_app.scriptPath('gui-shared selected lines.jsl');
  const source = 'var gui_shared_selected_line = 41;\ngui_shared_selected_line += 1;\ngui_shared_selected_line = -1;';
  const previous = await main.evaluate(() => win_main.eval.last_script_path);
  try {
    const missing_path = await main.evaluate(() => {
      const { eval: evaluation, folder_navigation } = win_main;
      evaluation.last_script_path = undefined;
      return {
        button: evaluation.scriptDirDialogButton(0),
        navigation: folder_navigation.unknownScriptDir()
      };
    });
    assert.deepEqual(missing_path, { button: false, navigation: false });
    await main.waitVisible('#script-path-container', false);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'if(writeFile(' + JSON.stringify(file) + ', ' + JSON.stringify(source) +
      ') === false) throw Error("Could not write GUI script fixture");', 'gui-shared-script-written');
    await main.evaluate(file => { void win_main.eval.evalScript(file, [1, 2]); }, file);
    await PRDC_JSLAB_GUI_TESTER.confirmScriptDirectory(main);
    await main.waitFor(() => !win_main.evaluating &&
      document.querySelector('#workspace [variable="gui_shared_selected_line"]'), 'selected script lines');
    assert.deepEqual(await main.evaluate(file => ({
      path: win_main.eval.last_script_path,
      echoed: [...document.querySelectorAll('#command-window-messages .data-out')]
        .some(entry => entry.textContent.includes('run(' + JSON.stringify(file) + ', [1,2])'))
    }), file), { path: file, echoed: true });
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'if(gui_shared_selected_line !== 42) throw Error("Incorrect script line selection");',
      'gui-shared-selected-lines-verified');
  } finally {
    await main.evaluate(previous => { win_main.eval.last_script_path = previous ?? undefined; }, previous);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'if(existFile(' + JSON.stringify(file) + ')) deleteFile(' + JSON.stringify(file) + '); ' +
      'delete globalThis.gui_shared_selected_line;', 'gui-shared-script-removed');
  }
}, scenario);

tests.add('GUI reports busy and background activity while protecting the active script', async function(assert) {
  const { main } = gui_test_app;
  await main.waitFor(() => document.getElementById('sandbox-stats-icon').className === 'ready', 'idle sandbox');
  try {
    await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'var gui_shared_interval = setInterval(() => {}, 1000); ' +
      'await new Promise(resolve => setTimeout(resolve, 3500));');
    await main.waitFor(() => win_main.evaluating &&
      document.getElementById('sandbox-stats-icon').className === 'busy', 'busy sandbox');
    assert.equal(await main.evaluate(() => {
      const last_path = win_main.eval.last_script_path;
      win_main.eval.evalScript('overlapping-script.jsl');
      return win_main.eval.last_script_path === last_path;
    }), true);
    await main.waitFor(() => [...document.querySelectorAll('#command-window-messages .data-in')]
      .some(entry => entry.textContent.includes('@evalScript: ' + language.currentString(347))), 'busy script feedback');
    await main.waitFor(() => !win_main.evaluating &&
      document.getElementById('sandbox-stats-icon').className === 'async-busy', 'background work');
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'clearInterval(gui_shared_interval); delete globalThis.gui_shared_interval;', 'gui-shared-timer-released');
    await main.waitFor(() => document.getElementById('sandbox-stats-icon').className === 'ready', 'ready after timer cleanup');
  }
}, scenario);
