/**
 * @file Web-specific keyboard, document, tree and lifecycle interactions
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { webTest, webTestWithCommandErrors } = require('./browser-test-utils');
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.gui_browser) {
  exports.MODULE_TESTS = tests;
  return;
}

webTest(tests, 'web tab-strip double-click creates a usable document and presentation tabs stay fixed', async function() {
  var t = GUI, w = await t.editor(), doc = w.document, before = doc.querySelectorAll('.tab').length;
  doc.querySelector('.tabs-content').dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true }));
  t.eq(doc.querySelectorAll('.tab').length, before + 1);
  var cm = [...doc.querySelectorAll('.CodeMirror')].find(el => w.getComputedStyle(el).display !== 'none').CodeMirror;
  cm.setValue('tab strip document');
  t.eq(cm.getValue(), 'tab strip document');
  var pw = await t.presentation(), pd = pw.document, total = pd.querySelectorAll('.tab').length;
  pd.querySelector('.tabs-content').dispatchEvent(new pw.MouseEvent('dblclick', { bubbles: true }));
  t.eq(pd.querySelectorAll('.tab').length, total);
});

webTest(tests, 'web CodeMirror input, drop and scrolling invoke editor and terminal handlers', async function() {
  var t = GUI, w = await t.editor(), doc = w.document;
  var cm = [...doc.querySelectorAll('.CodeMirror')].find(el => w.getComputedStyle(el).display !== 'none').CodeMirror;
  w.CodeMirror.signal(cm, 'inputRead', cm, { origin: '+input', text: [';'] });
  var drop = new w.Event('drop', { cancelable: true });
  w.CodeMirror.signal(cm, 'drop', cm, drop);
  t.eq(drop.defaultPrevented, true);
  cm.getWrapperElement().dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
  w.CodeMirror.signal(cm, 'scroll', cm);
  t.eq(t.visible('#editor-context-menu', doc), false);
  CodeMirror.signal(t.app.code_input, 'inputRead', t.app.code_input, { origin: '+input', text: [';'] });
  CodeMirror.signal(t.app.code_input, 'keydown', t.app.code_input, new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  t.eq(t.app.code_input.getValue(), '');
  w.dispatchEvent(new w.Event('resize'));
});

webTest(tests, 'browser workspace publishes metadata changes without sending duplicate rows', async function() {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const callbacks = app.worker_debugger.callbacks;
  await app.sandbox_api.evaluate('void 0;');
  const snapshots = [];
  const replies = [];
  const worker = app.worker_debugger.worker;
  const receive = ({ data }) => {
    if(data.type === 'evaluated') replies.push(Object.hasOwn(data.result, 'workspace'));
  };
  worker.addEventListener('message', receive);
  const render = app._renderWorkspaceVariables;
  let renders = 0;
  app._renderWorkspaceVariables = function(rows) {
    renders++;
    return render.call(this, rows);
  };
  const original = callbacks.workspace;
  callbacks.workspace = function(rows) {
    snapshots.push(rows.find(row => row[0] === 'workspace_sample_fixture')?.[1]);
    return original.call(this, rows);
  };
  try {
    for(const code of ['var workspace_sample_fixture = 1', 'workspace_sample_fixture = 2',
      'workspace_sample_fixture = "ready"', 'delete jsl.context.workspace_sample_fixture']) {
      const command = code + '; void 0;';
      const result = code.startsWith('delete') ? await app.runtime._executeCode(command) : await app.sandbox_api.evaluate(command);
      GUI.eq(result.success, true, JSON.stringify(result));
      GUI.eq(result.workspace.find(row => row[0] === 'workspace_sample_fixture')?.[1], snapshots.at(-1));
    }
    GUI.eq(snapshots.join(','), 'number,string,');
    await GUI.wait(() => replies.length === 4, 'evaluation replies');
    GUI.eq(replies.join(','), 'false,false,false,false');
    GUI.eq(renders, 3);
    GUI.eq(document.querySelector('#workspace [variable="workspace_sample_fixture"]'), null);
  } finally {
    worker.removeEventListener('message', receive);
    app._renderWorkspaceVariables = render;
    callbacks.workspace = original;
  }
});

webTest(tests, 'browser fallback workspace clear retires background resources', async function() {
  const api = GUI.app.ui_sandbox_api;
  const { jsl } = api;
  const { context } = jsl;
  const original_workspace = jsl.getWorkspace;
  let scans = 0;
  const original_disp = context.disp;
  const generation = jsl.inter.execution.generation;
  const pending = jsl.promises_number;
  const interval = context.setInterval(() => {}, 60000);
  jsl.getWorkspace = function() {
    scans++;
    return original_workspace.call(this);
  };
  try {
    context.clear_fixture = new context.Promise(() => {});
    context.disp = 7;
    GUI.ok(jsl.started_intervals.has(interval), 'interval is tracked');
    GUI.eq(jsl.promises_number, pending + 1);

    const workspace = api.clearWorkspace();
    GUI.eq(scans, 1, 'workspace scans during clear');
    GUI.eq(jsl._activity_workspace_refresh_pending, undefined);
    GUI.eq(jsl.inter.execution.generation, generation + 1);
    GUI.eq(jsl.started_intervals.has(interval), false);
    GUI.eq(jsl.promises_number, 0);
    GUI.eq(workspace.some(row => row[0] === 'clear_fixture'), false);
    GUI.eq(context.disp, original_disp);
    GUI.eq(context.__JSLAB_WEB_SANDBOX__, api);
    const evaluated = await api.evaluate('var fallback_workspace_fixture = 20 + 22; fallback_workspace_fixture;');
    GUI.eq(evaluated.value, 42);
    GUI.eq(scans, 2, 'workspace scans after evaluation');
    const row = evaluated.workspace.find(row => row[0] === 'fallback_workspace_fixture');
    GUI.eq(row[1], 'number');
    row[1] = 'mutated response';
    GUI.eq(jsl._published_workspace.find(row => row[0] === 'fallback_workspace_fixture')[1], 'number');
  } finally {
    jsl.getWorkspace = original_workspace;
    context.clearInterval(interval);
    context.disp = original_disp;
    delete context.clear_fixture;
    delete context.fallback_workspace_fixture;
  }
});

webTest(tests, 'browser file write bursts coalesce Workspace metadata scans', async function() {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const path = '/workspace/workspace-refresh-fixture.txt';
  try {
    const result = await app.worker_debugger.evaluate(`
      await (async () => {
        const original = jsl.getWorkspace;
        let scans = 0;
        jsl._cancelActivityWorkspaceRefresh();
        jsl.getWorkspace = function() {
          scans++;
          return original.call(this);
        };
        try {
          for(let value = 0; value < 64; value++) {
            if(!jsl.inter.env.writeFileSync(${JSON.stringify(path)}, String(value))) throw Error('Write failed');
          }
          const immediate = scans;
          await new jsl._Promise(resolve => jsl._setTimeout(resolve, 700));
          return JSON.stringify([immediate, scans]);
        } finally {
          jsl.getWorkspace = original;
        }
      })();
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[0,1]');
    GUI.eq(app.fs.readTextFileSync(path), '63');
  } finally {
    app.fs.removeSync(path);
    await app.fs.flushWrites();
  }
});

webTest(tests, 'browser window frames refresh workspace metadata after awaited drawing', async function() {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  const client = app.worker_debugger;
  const result = await client.evaluate(`
    const windows = jsl.inter.windows;
    const id = windows.openWindow('blank.html');
    const win = windows.getWindow(id);
    await win.ready;
    var browser_frame_result = 0;
    win.context.requestAnimationFrame(async () => {
      browser_frame_result = 'started';
      await new jsl._Promise(resolve => jsl._setTimeout(resolve, 1000));
      browser_frame_result = true;
    });
    String(id);
  `);
  GUI.eq(result.success, true, result.error);
  const type = () => client.workspace.find(row => row[0] === 'browser_frame_result')?.[1];
  try {
    await GUI.wait(() => type() === 'string', 'workspace shows the frame start');
    await GUI.wait(() => type() === 'boolean', 'workspace shows the frame completion');
    GUI.ok(document.querySelector('#workspace [variable="browser_frame_result"]'));
  } finally {
    app.window_manager.close(result.value);
  }
});

webTest(tests, 'browser workspace activity follows the worker and clears on reset', async function() {
  const app = GUI.app;
  const count = name => Number(document.getElementById('sandbox-' + name + '-num').textContent);
  const worker = await app.runtime._startWorkerDebugger();
  GUI.click('#sandbox-stats-icon');
  try {
    const result = await app.sandbox_api.evaluate(`
      var activity_promise = new Promise(() => {});
      var activity_interval = setInterval(() => {}, 1000);
      JSON.stringify([jsl.promises_number, jsl.started_intervals.size]);
    `);
    GUI.eq(result.ok, true);
    const [promises, intervals] = JSON.parse(result.value);
    GUI.ok(promises > 0, result.value);
    GUI.eq(intervals, 1);
    await GUI.wait(() => count('promises') > 0 && count('intervals') === intervals, 'active worker counters');
    app.ui_sandbox_api.jsl.onStatsUpdated({ promises: 999, intervals: 999 });
    GUI.eq(count('intervals'), 1);

    await app.runtime._resetSandbox();
    await GUI.wait(() => count('promises') === 0 && count('intervals') === 0, 'replacement worker counters');
    GUI.eq(worker.state, 'closed');
  } finally {
    app.main.flight_commands_popup.close();
    if(app.worker_debugger === worker) await app.runtime._resetSandbox();
  }
});

webTest(tests, 'browser workspace activity counts cached modules until they unload', async function() {
  const app = GUI.app;
  const folder = '/workspace/module-activity-fixture';
  const openDialog = app.files._showOpenDialog;
  app.fs.writeTextFileSync(folder + '/value.js', 'module.exports = { value: 42 };');
  app.fs.writeTextFileSync(folder + '/invalid.json', '{');
  app.fs.writeBytesSync(folder + '/data.bin', new Uint8Array([1, 2, 3]));
  const count = () => Number(document.getElementById('sandbox-required-modules-num').textContent);
  try {
    await app.sandbox_api.evaluate('jsl.unrequireAll();');
    const result = await app.sandbox_api.evaluate(`var activity_module;
    await (async () => {
      const folder = ${JSON.stringify(folder)};
      const first = activity_module = require(folder + '/value');
      const second = require(folder + '/value.js');
      let invalid = false;
      try { require(folder + '/invalid.json'); } catch(error) { invalid = error instanceof SyntaxError; }
      return JSON.stringify([first.value, second.value, invalid]);
    })();`);
    GUI.eq(result.value, '[42,42,true]');
    await GUI.wait(() => count() === 1, 'one cached module');
    app.fs.makeDirectorySync(folder + '/empty');
    const unchanged = await app.sandbox_api.evaluate('require(' + JSON.stringify(folder + '/value.js') + ') === activity_module;');
    GUI.eq(unchanged.value, true, 'An identical file snapshot keeps the cached module instance');
    app.files._showOpenDialog = async () => [folder + '/data.bin'];
    const selection = await app.sandbox_api.evaluate(`
      (await jsl.inter.env.showOpenDialog({ properties: ['openFile'] }))[0] === ${JSON.stringify(folder + '/data.bin')} &&
        require(${JSON.stringify(folder + '/value.js')}) === activity_module;
    `);
    GUI.eq(selection.value, true, 'Selecting an unchanged file keeps the cached module instance');
    await app.sandbox_api.evaluate('unrequire(' + JSON.stringify(folder + '/value.js') + ');');
    await GUI.wait(() => count() === 0, 'module unloaded');
    await app.sandbox_api.evaluate('require(' + JSON.stringify(folder + '/value.js') + ');');
    await GUI.wait(() => count() === 1, 'module loaded again');
    app.fs.writeTextFileSync(folder + '/value.js', 'module.exports = { value: 43 };');
    const updated = await app.sandbox_api.evaluate('require(' + JSON.stringify(folder + '/value.js') + ').value;');
    GUI.eq(updated.value, 43, 'A changed source is loaded on the next require');
    await app.sandbox_api.evaluate('jsl.unrequireAll();');
    await GUI.wait(() => count() === 0, 'module cache cleared');
  } finally {
    app.files._showOpenDialog = openDialog;
    app.fs.removeSync(folder);
    await app.sandbox_api.evaluate('delete globalThis.activity_module; jsl.unrequireAll();');
  }
});

webTest(tests, 'web directory double-click/context menu and workspace double-click act on selected entries', async function() {
  var t = GUI;
  t.app.fs.writeTextFileSync('/workspace/gui-tree-actions/item.jsl', '1');
  await t.app._refreshWorkspaceList();
  var item = [...document.querySelectorAll('#file-browser-cont li')].find(el => el.getAttribute('path') === '/workspace/gui-tree-actions');
  t.ok(item);
  var span = item.querySelector('span');
  span.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  t.eq(t.app.current_path, '/workspace/gui-tree-actions/');
  t.click('#folder-navigation-container .up-folder');
  item = [...document.querySelectorAll('#file-browser-cont li')].find(el => el.getAttribute('path') === '/workspace/gui-tree-actions');
  span = item.querySelector('span');
  span.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
  t.eq(t.visible('#file-browser-context-menu'), true);
  document.body.click();
  t.input('#workspace-search', '');
  await t.app.runtime._evaluateCommand('gui_double_click = 123');
  await t.wait(() => document.querySelector('#workspace .row[variable="gui_double_click"]'), 'updated workspace row');
  var row = document.querySelector('#workspace .row[variable="gui_double_click"]');
  t.ok(row);
  row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  await t.wait(() => t.app.history.at(-1) === 'gui_double_click');
});

webTest(tests, 'web documentation hover See More routes main and presentation help requests', async function() {
  var t = GUI;
  for(var hover of [t.app.code_doc_hover, (await t.presentation()).presentation_editor.js_editor.code_doc_hover]) {
    var doc = hover.wrapper.ownerDocument, w = doc.defaultView;
    hover.wrapper.dispatchEvent(new w.MouseEvent('mousemove', { clientX: 1, clientY: 1 }));
    hover.wrapper.dispatchEvent(new w.MouseEvent('mouseleave'));
    function show() {
      hover._showTooltip('sin', [{ name: 'sin', doc_query: 'sin', description: 'Sine' }], 10, 10);
    }
    show();
    hover.tooltip.dispatchEvent(new w.MouseEvent('mouseenter'));
    hover.tooltip.querySelector('button').click();
    hover.tooltip.dispatchEvent(new w.MouseEvent('mouseleave'));
    hover.wrapper.dispatchEvent(new w.MouseEvent('mousedown'));
    t.eq(hover.tooltip, undefined);
    show();
    w.CodeMirror.signal(hover.cm, 'scroll', hover.cm);
    t.eq(hover.tooltip, undefined);
    show();
    w.CodeMirror.signal(hover.cm, 'blur', hover.cm);
    t.eq(hover.tooltip, undefined);
    show();
    hover.tooltip.querySelector('button').dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    t.eq(hover.tooltip, undefined);
  }
  t.ok(t.app.window_manager.windows.size > 0);
});

webTest(tests, 'browser native compilation preserves existing build files when unavailable', async function() {
  const app = GUI.app;
  const folder = '/workspace/native-compile-fixture';
  const manifest = folder + '/binding.gyp';
  const previous = folder + '/build/Release/addon.node';
  app.fs.writeTextFileSync(manifest, '{"targets":[{"target_name":"addon"}]}');
  app.fs.writeTextFileSync(previous, 'existing build output');
  try {
    const result = await app.sandbox_api.evaluate(`(() => {
      try { compileNapi(${JSON.stringify(folder)}); }
      catch(error) { return error.message; }
    })();`);
    GUI.ok(result.value?.includes('not available in web mode'));
    GUI.eq(app.fs.readTextFileSync(previous), 'existing build output');
  } finally {
    app.fs.removeSync(folder);
    await app.fs.flushWrites();
  }
});

webTestWithCommandErrors(tests, 'web editor unavailable Arduino actions report their result without losing text', [
  /^Error: @compileArduino: Configuration file for arduino-cli not found\.\n  at eval \(jslcmdwindow:1:1\)/,
  /^Error: @compileArduino: Configuration file for arduino-cli not found\.\n  at eval \(jslcmdwindow:1:1\)/
], async function() {
  var t = GUI, w = await t.editor(), doc = w.document;
  var cm = [...doc.querySelectorAll('.CodeMirror')].find(el => w.getComputedStyle(el).display !== 'none').CodeMirror, before = cm.getValue();
  t.click('#compile-dialog-menu', doc);
  t.click('#upload-dialog-menu', doc);
  t.eq(cm.getValue(), before);
});

webTest(tests, 'web editor managed-window close and reopen retain a usable editor', async function() {
  var t = GUI, w = await t.editor(), doc = w.document;
  while(w.__JSLAB_WEB_EDITOR__.hasDirtyTabs()) {
    w.__JSLAB_WEB_EDITOR__.closeActiveTab();
    if(t.visible('#close-dialog-cont', doc)) {
      t.click('#close-dialog-discard', doc);
    } else {
      break;
    }
  }
  t.app.window_manager.close(t.app.editor_window_id);
  await t.wait(() => !t.app.window_manager.windows.has(t.app.editor_window_id));
  t.ok((await t.editor()).__JSLAB_WEB_EDITOR__);
});
webTest(tests, 'web editor find keyboard replacement, symbols and search panel drag preserve input', async function() {
  var t = GUI, w = await t.editor(), doc = w.document;
  var cm = [...doc.querySelectorAll('.CodeMirror')].find(el => w.getComputedStyle(el).display !== 'none').CodeMirror;
  cm.setValue('needle needle');
  cm.setCursor(0, 0);
  t.click('#search-dialog-menu', doc);
  var wrapper = cm.getWrapperElement(), find = wrapper.querySelector('.CodeMirror-search-find'), replace = wrapper.querySelector('.CodeMirror-search-replace');
  find.value = 'needle';
  find.dispatchEvent(new w.KeyboardEvent('keyup', { key: 'e', bubbles: true }));
  t.eq(cm.getSelection(), 'needle');
  t.key(find, 'Enter');
  t.key(find, 'ArrowUp', { altKey: true });
  t.eq(find.value, 'needle');
  replace.value = 'changed';
  t.key(replace, 'Enter');
  t.ok(cm.getValue().includes('changed'));
  cm.setValue('needle needle');
  find.value = 'needle';
  replace.value = 'button';
  wrapper.querySelector('.CodeMirror-search-replace-btn').click();
  t.ok(cm.getValue().includes('button'));
  t.key(find, 'Escape');
  await t.wait(() => w.getComputedStyle(wrapper.querySelector('.CodeMirror-search-dialog')).display === 'none');
  var symbol = doc.querySelector('.editor-symbol-key'), event = new w.MouseEvent('mousedown', { bubbles: true, cancelable: true });
  symbol.dispatchEvent(event);
  t.eq(event.defaultPrevented, true);
  t.click('#search-all-menu', doc);
  var panel = doc.getElementById('editor-search-all-panel'), before = panel.getBoundingClientRect().height;
  doc.getElementById('editor-search-all-resizer').dispatchEvent(new w.MouseEvent('mousedown', { clientY: 300, button: 0, bubbles: true, cancelable: true }));
  doc.dispatchEvent(new w.MouseEvent('mousemove', { clientY: 260, bubbles: true }));
  doc.dispatchEvent(new w.MouseEvent('mouseup', { bubbles: true }));
  t.ok(panel.getBoundingClientRect().height >= before);
  t.eq(doc.body.classList.contains('dragging'), false);
  t.click('#editor-search-all-close', doc);
});

webTest(tests, 'web editor identifier hover opens documentation through See More', async function() {
  var t = GUI, w = await t.editor(), doc = w.document;
  var cm = [...doc.querySelectorAll('.CodeMirror')].find(el => w.getComputedStyle(el).display !== 'none').CodeMirror;
  cm.setValue('sin(1)');
  cm.setCursor(0, 1);
  cm.focus();
  cm.refresh();
  var pos = cm.charCoords({ line: 0, ch: 1 }, 'window');
  cm.getWrapperElement().dispatchEvent(new w.MouseEvent('mousemove', { clientX: pos.left + 1, clientY: pos.top + 2, bubbles: true }));
  await t.wait(() => doc.querySelector('.jslab-doc-hover-tooltip'), 'editor documentation tooltip');
  doc.querySelector('.jslab-doc-hover-tooltip button').dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  t.eq(doc.querySelector('.jslab-doc-hover-tooltip'), null);
});
webTestWithCommandErrors(tests, 'Editor reports rejected promises and window errors through the application console', [
  /^Error: Editor rejection sentinel\n/,
  /^Error: Editor error sentinel\n/
], async function() {
  const frame = await GUI.editor();
  for(const message of ['Editor rejection sentinel', 'Editor error sentinel']) {
    const event = message.includes('rejection') ? new frame.PromiseRejectionEvent('unhandledrejection', {
      promise: frame.Promise.resolve(), reason: new frame.Error(message), cancelable: true
    }) : new frame.ErrorEvent('error', { error: new frame.Error(message), cancelable: true });
    frame.dispatchEvent(event);
    GUI.eq(event.defaultPrevented, true);
    GUI.ok(document.getElementById('command-window-messages').textContent.includes(message));
  }
});

exports.MODULE_TESTS = tests;
