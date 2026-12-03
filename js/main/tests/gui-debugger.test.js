/**
 * @file JSLAB debugger GUI interaction tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;
if(!globalThis.__JSLAB_GUI_COMPONENT__) {
  return;
}
const { guiTest, sent } = require('../../dev/component-test-utils');

guiTest(tests, 'main', 'Command Window has no debugger button while paused console integration remains active', [], async (assert, fixture, controller) => {
  assert.equal(fixture.document.querySelector('#debugger-toggle'), null);
  assert.equal(fixture.document.querySelector('#debugger-panel'), null);
  controller.debugger.update({ state: 'paused', revision: 1, frames: [] });
  assert.equal(controller.debug_paused, true);
});

guiTest(tests, 'main', 'Command Window evaluates and edits locals in the frame selected by the Editor call stack', [], async (assert, fixture, controller) => {
  controller.debugger.ipc = { send: (...args) => fixture.calls.push(args), async invoke(...args) {
    fixture.calls.push(args);
    return { success: true, value: { value: { type: 'number', value: 42 } } };
  } };
  const frames = [{ name: 'callee', path: 'test.jsl', line: 4 }, { name: 'caller', path: 'test.jsl', line: 1 }];
  controller.debugger.update({ state: 'paused', revision: 7, frames });
  fixture.emit('MainWindow', 'debugger-select-frame', { frame_index: 1, revision: 7 });
  controller.evaluating = true;
  controller.eval.evalCommand('local_value = 42');
  await fixture.tick();
  const call = fixture.calls.find(call => call[1] === 'evaluate_debug_expression');
  assert.equal(call[2].expression, 'local_value = 42');
  assert.equal(call[2].frame_index, 1);
  assert.equal(call[2].allow_side_effects, true);
  assert.equal(controller.evaluating, true);
  assert.equal(sent(assert, fixture, 'EditorWindow', 'debug-location').name, 'caller');
  assert.equal(sent(assert, fixture, 'DebuggerPane', 'state').frame_index, 1);
  controller.debugger.selectFrame(0, 6);
  assert.equal(controller.debugger.frame_index, 1);
  controller.debugger.selectFrame(99, 7);
  assert.equal(controller.debugger.frame_index, 1);
  controller.debugger.update({ state: 'running', revision: 8, frames: [] });
  assert.equal(controller.debugger.selectFrame(1, 7), undefined);
  assert.equal(controller.debug_paused, false);
});

guiTest(tests, 'main', 'superseded debugger Workspace reads stop quietly', [], async (assert, fixture, controller) => {
  const debugger_ui = controller.debugger;
  const reads = [];
  const errors = [];
  const scopes = [{ type: 'local', object_id: 'local' }, { type: 'closure', object_id: 'closure' }];
  controller.command_window.error = message => errors.push(message);
  debugger_ui.ipc = {
    send() {},
    invoke(_channel, _method, { object_id }) {
      return new Promise(resolve => reads.push({ object_id, resolve }));
    }
  };
  debugger_ui.update({ state: 'paused', revision: 1, frames: [{ path: 'test.jsl', scopes }] });
  const latest = debugger_ui.refreshWorkspace();
  assert.deepEqual(reads.map(read => read.object_id), ['local', 'local']);
  reads[0].resolve({ success: true, value: { properties: [] } });
  await fixture.tick();
  assert.equal(reads.length, 2);
  debugger_ui.update({ state: 'running', revision: 2, frames: [] });
  reads[1].resolve({ success: false, error: 'The paused scope expired.' });
  await latest;
  assert.deepEqual(errors, []);
  debugger_ui.update({ state: 'paused', revision: 3, frames: [{ path: 'test.jsl', scopes }] });
  reads[2].resolve({ success: false, error: 'Could not read the current scope.' });
  await fixture.tick();
  assert.deepEqual(errors, ['Could not read the current scope.']);
});

guiTest(tests, 'main', 'debugger console commands run on the host while the numerical runtime is paused', [], async (assert, fixture, controller) => {
  const calls = [];
  controller.debugger.ipc = { send: (...args) => fixture.calls.push(args), invoke: async (channel, method, args) => {
    calls.push({ method, args });
    return { success: true, value: method === 'get_debug_state' ? { state: 'paused', breakpoints: [], frames: [] } : {} };
  } };
  controller.evaluating = true;
  controller.debug_paused = true;
  controller.eval.evalCommand('dbstep in');
  await fixture.tick();
  assert.equal(calls.at(-1).method, 'resume_execution');
  assert.equal(calls.at(-1).args.action, 'stepInto');
  await controller.debugger.executeCommand('dbstatus');
  assert.equal(calls.at(-1).method, 'get_debug_state');
  await controller.debugger.executeCommand('dbstop if error');
  assert.equal(calls.at(-1).args.state, 'uncaught');
});

guiTest(tests, 'main', 'Workspace previews render local strings as text', [], async (assert, fixture, controller) => {
  controller.workspace.setWorkspace([['local', 'string', '<img src=x onerror="throw Error(1)">']]);
  assert.equal(fixture.query('#workspace .table').querySelector('img'), null);
  assert.ok(fixture.query('#workspace .table').textContent.includes('<img'));
});

guiTest(tests, 'main', 'internal-only pauses never fall back to opening basic.js', [], async (assert, fixture, controller) => {
  const before = fixture.calls.filter(call => call[0] === 'EditorWindow' && call[1] === 'debug-location').length;
  controller.debugger.update({state: 'paused', revision: 22, frames: [{name: '_debug', path: 'C:/github/JSLAB/js/sandbox/basic.js', line: 1}]});
  assert.equal(controller.debugger.frame_index, -1);
  assert.equal(controller.debugger.selectFrame(0), undefined);
  assert.equal(fixture.calls.filter(call => call[0] === 'EditorWindow' && call[1] === 'debug-location').length, before);
  controller.debugger.update({state: 'idle', revision: 23, frames: []});
  assert.equal(controller.debugger.scopeToken(), '');
});
