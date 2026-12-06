/**
 * @file Web-specific keyboard, document, tree and lifecycle interactions
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const { webTest } = require('./browser-test-utils');
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.gui_browser) {
  exports.MODULE_TESTS = tests;
  return;
}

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

tests.add('Web module cache survives an unchanged file selection and reloads an edited source', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const picker = (...args) => filePickerHostCommand(main, fixtures['file-picker'], ...args);
  const { open: [selected] } = await picker('paths');
  try {
    await command.withWorkspaceDirectory({
      name: 'Create the module and a copy of the selected file',
      fun: function(assert, directory, selected) {
        const file = pathJoin(directory, 'value.js');
        assert.equal(writeFile(file, 'module.exports = { value: 42 };'), true);
        assert.equal(writeFile(selected, 'first file'), true);
        return { file, directory };
      },
      workspace_directory: {
        args: [selected],
        async verify(assert, { file, directory }) {
          try {
            await command.runWorkspaceTest({
              name: 'Load the module through the real Command Window',
              fun: function(assert, file) {
                const entry = globalThis.gui_module_cache_entry = require(file);
                assert.equal(entry.value, 42);
              }
            }, assert, file);
            await main.evaluate(directory => jslab_web.fs.makeDirectorySync(directory + '/empty'), directory);
            await picker('prepare', 'open', 'select');
            await command.runWorkspaceTest({
              name: 'An unchanged snapshot and real file selection preserve the cached module',
              fun: async function(assert, file, selected) {
                assert.equal(require(file), globalThis.gui_module_cache_entry);
                const result = await chooseFile();
                assert.deepEqual(result, [selected]);
                assert.equal(readFile(selected, 'utf8'), 'first file');
                assert.equal(require(file), globalThis.gui_module_cache_entry);
              }
            }, assert, file, selected);
            await main.evaluate(file => jslab_web.fs.writeTextFile(file, 'module.exports = { value: 43 };'), file);
            await command.runWorkspaceTest({
              name: 'A changed host file replaces the module on the next require',
              fun: function(assert, file) {
                const updated = require(file);
                assert.equal(updated.value, 43);
                assert.notEqual(updated, globalThis.gui_module_cache_entry);
              }
            }, assert, file);
          } finally {
            await command.runCommand(main, 'unrequire(' + JSON.stringify(file) + '); delete globalThis.gui_module_cache_entry;',
              'web-module-cache-test-unloaded');
          }
        }
      }
    }, assert);
  } finally {
    const file = JSON.stringify(selected);
    await command.runCommand(main, 'if(existFile(' + file + ')) deleteFile(' + file + ');', 'web-module-picker-file-removed');
  }
}, { tags: ['gui', 'web', 'module-activity'], gui_overrides: ['file-picker'], timeout_ms: 45000 });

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

exports.MODULE_TESTS = tests;
