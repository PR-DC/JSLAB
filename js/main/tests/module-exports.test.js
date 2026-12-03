/**
 * @file JSLAB main window module tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


var MODULE_EXPORTS = [
  ['../command-history', 'PRDC_JSLAB_COMMAND_HISTORY'],
  ['../command-window-diary', 'PRDC_JSLAB_COMMAND_WINDOW_DIARY'],
  ['../command-window-input', 'PRDC_JSLAB_COMMAND_WINDOW_INPUT'],
  ['../command-window-inspector', 'PRDC_JSLAB_COMMAND_WINDOW_INSPECTOR'],
  ['../command-window-messages', 'PRDC_JSLAB_COMMAND_WINDOW_MESSAGES'],
  ['../command-window-settings', 'PRDC_JSLAB_COMMAND_WINDOW_SETTINGS'],
  ['../command-window', 'PRDC_JSLAB_COMMAND_WINDOW'],
  ['../eval', 'PRDC_JSLAB_MAIN_EVAL'],
  ['../file-browser', 'PRDC_JSLAB_FILE_BROWSER'],
  ['../folder-navigation', 'PRDC_JSLAB_FOLDER_NAVIGATION'],
  ['../window-ui', 'PRDC_JSLAB_MAIN_WINDOW_UI'],
  ['../settings', 'PRDC_JSLAB_SETTINGS'],
  ['../main', 'PRDC_JSLAB_MAIN'],
  ['../workspace', 'PRDC_JSLAB_WORKSPACE']
];

tests.add('all main modules export their expected classes', function(assert) {
  PRDC_JSLAB_TESTS.ensureWritableAppData('main');
  PRDC_JSLAB_TESTS.assertModuleExports(assert, MODULE_EXPORTS, require);
}, { tags: ['unit', 'main', 'smoke'] });

tests.add('console math keeps one active batch and only the latest rendered window', async function(assert) {
  const { PRDC_JSLAB_COMMAND_WINDOW_MESSAGES } = require('../command-window-messages');
  const first = {};
  let latest;
  const visible = new Set([first]);
  const batches = [];
  const retired = [];
  let release;
  const window = {
    messages: [{ isConnected: true, contains: node => visible.has(node) }],
    message_buffer: {},
    win: { platform: { clearTypesetMath: elements => retired.push(elements), typesetMath(elements) {
      batches.push(elements);
      if(batches.length === 1) return new Promise(resolve => { release = resolve; });
    } } }
  };
  new PRDC_JSLAB_COMMAND_WINDOW_MESSAGES(window);
  window._queueConsoleMath([first]);
  await Promise.resolve();
  window._retireConsoleMath([first]);
  for(let i = 0; i < 100; i++) {
    latest = { index: i };
    visible.clear();
    visible.add(latest);
    window._queueConsoleMath([latest], true);
  }
  window._queueConsoleMath(['detached']);
  assert.deepEqual(batches, [[first]]);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(batches, [[first], [latest]]);
  assert.deepEqual(retired, [[first], [first]]);
  window.message_buffer._destroyed = true;
  window._queueConsoleMath([latest]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(batches.length, 2);
}, { tags: ['unit', 'main'] });

tests.add('command output does not redraw the workspace using its cached data', function(assert) {
  const { PRDC_JSLAB_COMMAND_WINDOW_MESSAGES } = require('../command-window-messages');
  const { PRDC_JSLAB_COMMAND_WINDOW_INSPECTOR } = require('../command-window-inspector');
  const terminal = {
    log: [],
    win: { workspace: { updateWorkspace: () => { throw Error('Output triggered a workspace redraw'); } } }
  };
  new PRDC_JSLAB_COMMAND_WINDOW_MESSAGES(terminal);
  new PRDC_JSLAB_COMMAND_WINDOW_INSPECTOR(terminal);
  const output = [];
  terminal.prettyPrint = value => String(value);
  terminal.renderInspector = () => 'inspector';
  terminal.addMessage = (_type, value) => { output.push(value); };
  for(let i = 0; i < 100; i++) terminal.message(String(i));
  terminal.messageMonospaced('monospaced');
  terminal.messageLatex('x');
  terminal.warn('warning');
  terminal.error('error');
  terminal.showInspector({});
  assert.equal(output.length, 105);
}, { tags: ['unit', 'main'] });

exports.MODULE_TESTS = tests;
