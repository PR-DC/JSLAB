/**
 * @file Desktop GUI event paths missing from the initial interaction suite
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const path = require('path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { guiTest, sent } = require('../../dev/component-test-utils');
const { root } = require('../../dev/gui-test-fixture');
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.__JSLAB_GUI_COMPONENT__) {
  exports.MODULE_TESTS = tests;
  return;
}

guiTest(tests, 'figure', 'figure hover timers retire when the figure closes', [], async function(assert, f) {
  await require('../../windows/tests/gui-auxiliary-windows.test').figure(f);
  var menu = f.query('#figure-menu-container');
  menu.dispatchEvent(new f.window.MouseEvent('mouseenter'));
  assert.equal(menu.classList.contains('hovered'), true);
  menu.dispatchEvent(new f.window.MouseEvent('mouseleave'));
  await f.waitFor(() => !menu.classList.contains('hovered'), 'figure hover timeout');
  // Hover callbacks are ignored once the figure has been removed from the registry.
  delete f.figure_runtime.inter.figures.open_figures[1];
  menu.dispatchEvent(new f.window.MouseEvent('mouseenter'));
  assert.equal(menu.classList.contains('hovered'), false);
});

guiTest(tests, 'main', 'Command Window clears the argument hint when source changes or focus leaves', [], async function(assert, f, c) {
  const input = c.command_window.code_input;
  const wrapper = input.getWrapperElement();
  const CodeMirror = f.window.CodeMirror;
  const options = { requestCompletions: async () => ({ items: [], argument_hint: 'plot(x, y)' }) };
  input.setValue('plot(');
  input.setCursor(0, 5);
  input.focus();
  await CodeMirror.hint.javascript(input, options);
  assert.equal(wrapper.querySelector('.jslab-argument-hint')?.textContent, 'plot(x, y)');
  input.replaceRange('x', input.getCursor());
  await f.waitFor(() => !wrapper.querySelector('.jslab-argument-hint'), 'source edit dismisses the argument hint');
  await CodeMirror.hint.javascript(input, options);
  assert.ok(wrapper.querySelector('.jslab-argument-hint'));
  CodeMirror.signal(input, 'blur', input);
  assert.equal(wrapper.querySelector('.jslab-argument-hint'), null);
});

for(const type of ['main', 'editor']) {
  guiTest(tests, type, type + ' runtime error handlers report errors without crashing the window', [], function(assert, f, c) {
    var rejection = new f.window.Event('unhandledrejection', { cancelable: true });
    Object.defineProperty(rejection, 'reason', { value: new Error('GUI rejection sentinel') });
    f.window.dispatchEvent(rejection);
    f.window.dispatchEvent(new f.window.ErrorEvent('error', { error: new Error('GUI error sentinel'), cancelable: true }));
    if(type === 'editor') {
      assert.ok(f.calls.filter(call => call[1] === 'internal-error').length >= 2);
    } else {
      assert.ok(f.query('#command-window-messages').textContent.includes('GUI error sentinel'));
    }
    f.errors.length = 0;
  });
}

guiTest(tests, 'main', 'main IPC status/workspace updates and generated editor links are handled', [], function(assert, f, c) {
  f.emit('MainWindow', 'set-workspace', [['ipc_variable', 'number', '3']]);
  assert.ok(f.query('#workspace').textContent.includes('ipc_variable'));
  var link = f.document.createElement('span');
  link.className = 'open-editor';
  link.setAttribute('file_path', 'fixture.jsl');
  link.setAttribute('line_number', '2');
  f.query('#command-window-messages').appendChild(link);
  link.click();
  assert.equal(sent(assert, f, 'EditorWindow', 'open-script')[0], 'fixture.jsl');
});

guiTest(tests, 'main', 'optional developer-tools menu binds its expected action', [], function(assert, f, c) {
  var menu = f.document.createElement('button');
  menu.id = 'devtools-menu';
  f.document.body.appendChild(menu);
  var { PRDC_JSLAB_MAIN_WINDOW_UI } = f.load(path.join(root, 'js/main/window-ui.js'));
  new PRDC_JSLAB_MAIN_WINDOW_UI(c);
  menu.click();
  sent(assert, f, 'MainProcess', 'show-dev-tools');
});

for(const type of ['main', 'editor']) {
  guiTest(tests, type, type + ' CodeMirror input/drop/scroll events retain usable input', [], function(assert, f, c) {
    var cm = type === 'main' ? c.command_window.code_input : c.script_manager.scripts[0].code_editor;
    var original_autocomplete = f.window.CodeMirror.commands.autocomplete;
    var autocomplete_calls = 0;
    f.window.CodeMirror.commands.autocomplete = function() {
      autocomplete_calls++;
    };
    cm.setValue('terminal()');
    cm.setCursor(0, 10);
    f.window.CodeMirror.signal(cm, 'inputRead', cm, { origin: '+input', text: [';'] });
    f.window.CodeMirror.signal(cm, 'inputRead', cm, { origin: '+input', text: [')'] });
    assert.equal(autocomplete_calls, 0);
    cm.setValue('value');
    cm.setCursor(0, 5);
    f.window.CodeMirror.signal(cm, 'inputRead', cm, { origin: '+input', text: ['e'] });
    assert.equal(autocomplete_calls, 1);
    f.window.CodeMirror.commands.autocomplete = original_autocomplete;
    if(type === 'editor') {
      var drop = new f.window.Event('drop', { cancelable: true });
      f.window.CodeMirror.signal(cm, 'drop', cm, drop);
      assert.equal(drop.defaultPrevented, true);
      f.mouse(cm.getWrapperElement(), 'contextmenu', 10, 10);
      assert.equal(f.visible('#editor-context-menu'), true);
      f.window.CodeMirror.signal(cm, 'scroll', cm);
      assert.equal(f.visible('#editor-context-menu'), false);
      cm.getWrapperElement().dispatchEvent(new f.window.Event('scroll', { bubbles: true }));
      var document_drop = new f.window.Event('drop', { cancelable: true });
      Object.defineProperty(document_drop, 'dataTransfer', { value: { files: [{ path: 'missing-drop.jsl' }] } });
      f.document.dispatchEvent(document_drop);
      assert.equal(document_drop.defaultPrevented, true);
    }
    assert.equal(cm.getValue(), 'value');
  });
}

guiTest(tests, 'editor', 'document find supports live keyup and Enter replacement/history navigation', [], function(assert, f, c) {
  var cm = c.script_manager.scripts[0].code_editor;
  cm.setValue('needle needle');
  f.click('#search-dialog-menu');
  f.input('.CodeMirror-search-find', 'needle');
  f.query('.CodeMirror-search-find').dispatchEvent(new f.window.KeyboardEvent('keyup', { key: 'e', bubbles: true }));
  assert.equal(cm.getSelection(), 'needle');
  f.key('.CodeMirror-search-find', 'Enter');
  f.key('.CodeMirror-search-find', 'ArrowUp', { altKey: true });
  assert.equal(f.query('.CodeMirror-search-find').value, 'needle');
  f.input('.CodeMirror-search-replace', 'replacement');
  f.key('.CodeMirror-search-replace', 'Enter');
  assert.ok(cm.getValue().includes('replacement'));
});

guiTest(tests, 'main', 'documentation hover buttons and hover lifecycle show documentation', [], async function(assert, f, c) {
  var hover = c.command_window.code_doc_hover;
  hover._showTooltip('test', [{ name: 'test', doc_query: 'test', description: 'Tooltip' }], 10, 10);
  var tooltip = f.query('.jslab-doc-hover-tooltip');
  tooltip.dispatchEvent(new f.window.MouseEvent('mouseenter'));
  tooltip.querySelector('button').click();
  tooltip.dispatchEvent(new f.window.MouseEvent('mouseleave'));
  await f.waitFor(() => !tooltip.isConnected, 'tooltip hides after mouse leave');
  assert.equal(tooltip.isConnected, false);
});

guiTest(tests, 'main', 'inspector editable cell double-click opens a value prompt', [], function(assert, f, c) {
  var cell = f.document.createElement('td');
  cell.className = 'jslab-inspector-cell-editable';
  cell.setAttribute('data-variable', 'fixture');
  cell.setAttribute('data-path', '[0]');
  cell.setAttribute('data-default', '1');
  f.query('#command-window-messages').appendChild(cell);
  f.mouse(cell, 'dblclick', 10, 10);
  assert.equal(f.visible('#inspector-input-container'), true);
  f.click('#inspector-input-cancel');
});

guiTest(tests, 'blank', 'serial chooser port, baudrate and selection controls resolve the selected values', [], async function(assert, f) {
  f.window.setTitle = function() {};
  f.window.setSize = function() {};
  f.window.wid = 1;
  var jsl = { inter: { lang: f.window.language, non_blocking: { waitMSeconds: async () => {} } } };
  const { PRDC_JSLAB_LIB_WINDOWS } = require('../../sandbox/windows');
  const windows = jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
  windows.openWindowBlank = async () => {
    windows.open_windows[1] = { addUI() {}, _updateLanguage() {}, close: () => windows._closedWindow(1) };
    return f.window;
  };
  var { PRDC_JSLAB_LIB_SERIAL_DEVICE } = f.load(path.join(root, 'js/sandbox/serial-device.js'));
  var device = new PRDC_JSLAB_LIB_SERIAL_DEVICE(jsl);
  device.listSerialPorts = async () => [{ path: 'TEST_PORT', friendlyName: 'Test port' }];
  var promise = device.chooseSerialPort();
  await f.tick();
  f.click('li');
  assert.equal(await promise, 'TEST_PORT');
  assert.equal(windows.open_windows[1], undefined);
  promise = device.chooseSerialOptions();
  await f.tick();
  f.input('#port', 'TEST_PORT', 'change');
  f.input('#baudrate', '115200');
  f.click('#choose');
  assert.deepEqual(Array.from(await promise), ['TEST_PORT', 115200]);
  assert.equal(windows.open_windows[1], undefined);
});

guiTest(tests, 'blank', 'module worker messages dispatch after the worker is configured', [], function(assert, f) {
  const { PRDC_JSLAB_EXECUTION } = f.load(path.join(root, 'js/sandbox/jslab-execution.js'));
  const context = {};
  const events = new f.window.EventTarget();
  const modules = [];
  PRDC_JSLAB_EXECUTION.initializeModuleWorker(context, file => {
    modules.push(file);
    return { PRDC_WORKER: Array };
  }, events);
  const command = { method: 'push', value: 42 };
  events.dispatchEvent(new f.window.MessageEvent('message', { data: command }));
  assert.equal(context.worker_module, undefined);
  events.dispatchEvent(new f.window.MessageEvent('message', {
    data: { type: 'configureWorker', module_path: 'fixture.js' }
  }));
  events.dispatchEvent(new f.window.MessageEvent('message', { data: command }));
  assert.deepEqual(modules, ['fixture.js']);
  assert.equal(context.worker_module.length, 1);
  assert.equal(context.worker_module[0], command);
});

exports.MODULE_TESTS = tests;
