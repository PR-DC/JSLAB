/**
 * @file Real-browser worker debugging and source-error scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { webTest, webTestWithCommandErrors } = require('./browser-test-utils');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;
if(!global.gui_browser) {
  return;
}

webTest(tests, 'shared initWorker dispatches a workspace module and releases its source when it closes', async function() {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const result = await client.evaluate(`
      const dispatch_answers = [];
      let revoked = 0;
      const revoke = URL.revokeObjectURL;
      URL.revokeObjectURL = function(url) { revoked++; return revoke.call(URL, url); };
      try {
        const dispatch_worker = initWorker('/workspace/dispatch-worker.js');
        await new Promise((resolve, reject) => {
          dispatch_worker.onmessage = event => { dispatch_answers.push(event.data.answer); };
          dispatch_worker.onerror = event => reject(new Error(event.message));
          dispatch_worker.onclose = () => resolve();
          dispatch_worker.postMessage({ method: 'ping', value: 9 });
        });
      } finally {
        URL.revokeObjectURL = revoke;
      }
      JSON.stringify([dispatch_answers, revoked, jsl.inter.execution.workers.size]);`, { files: {
        '/workspace/dispatch-worker.js': 'class PRDC_WORKER { ping(data) { postMessage({ answer: data.value * 2 }); close(); } } exports.PRDC_WORKER = PRDC_WORKER;'
      } });
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[[18],1,0]');
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTestWithCommandErrors(tests, 'initWorker releases a browser module worker when configuration fails', [
  /Error: Module setup failed/
], async function() {
  const app = GUI.app;
  const client = await app.runtime._startWorkerDebugger();
  try {
    const result = await client.evaluate(`
      await (async () => {
        const worker = initWorker('/workspace/failing-module-worker.js');
        try {
          const failure = await new jsl._Promise(resolve => {
            worker.onerror = event => resolve(event.message);
          });
          return JSON.stringify([failure.includes('Module setup failed'), jsl.inter.execution.workers.size]);
        } finally {
          worker.terminate();
        }
      })();`, { files: {
        '/workspace/failing-module-worker.js': 'class PRDC_WORKER { constructor() { throw Error("Module setup failed"); } } exports.PRDC_WORKER = PRDC_WORKER;'
      } });
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[true,0]');
    GUI.eq(client.targets.size, 0);
  } finally {
    client.dispose();
    app.worker_debugger = null;
  }
});

webTest(tests, 'browser console previews settle while the workspace debugger is paused', async function() {
  const app = GUI.app;
  const client = await app.runtime._startWorkerDebugger();
  const evaluation = client.evaluate('var live_preview_value = 42; debugger; live_preview_value;');
  let preview;
  try {
    await GUI.wait(() => client.state === 'paused', 'preview fixture pause');
    const requests = client.pending.size;
    preview = app.sandbox_api.getConsolePreview('live_preview_value');
    const result = await Promise.race([preview, new Promise(resolve => requestAnimationFrame(() => resolve(null)))]);
    GUI.eq(result?.success, false);
    GUI.eq(client.pending.size, requests);
  } finally {
    if(client.state === 'paused') client.resume();
    await evaluation;
    await preview;
  }
  const resumed = await app.sandbox_api.getConsolePreview('live_preview_value');
  GUI.eq(resumed.success, true);
  GUI.eq(resumed.value.description, '42');
});

webTest(tests, 'debugger and open breakpoint dialog translate live in all supported browser languages', async () => {
  const language = GUI.app.language;
  const original = language.lang;
  const doc = await GUI.debuggerPane();
  let frame;
  try {
    frame = await GUI.editor();
    GUI.app.fs.writeTextFileSync('/workspace/translation-test.jsl', 'var translated_value = 1;');
    await frame.__JSLAB_WEB_EDITOR__.openFile('/workspace/translation-test.jsl', 0, 0);
    const wrapper = [...frame.document.querySelectorAll('.CodeMirror')].find(el => frame.getComputedStyle(el).display !== 'none');
    const editor = wrapper.CodeMirror;
    frame.CodeMirror.signal(editor, 'gutterClick', editor, 0, 'jslab-breakpoints', { shiftKey: true });
    await GUI.wait(() => frame.document.querySelector('.jslab-breakpoint-dialog'), 'breakpoint condition dialog');
    GUI.app.worker_debugger.callbacks.targets([], null);
    for(const lang of ['en', 'rs', 'rsc']) {
      GUI.app.changeLanguage(lang);
      GUI.eq(GUI.q('.editor-debugger-title str', doc).textContent, language.s[554][lang]);
      GUI.eq(GUI.q('#editor-debugger-open', doc).title, language.s[554][lang]);
      GUI.eq(GUI.q('#editor-debugger-open str', doc).textContent, language.s[554][lang]);
      GUI.eq(frame.document.querySelector('[data-editor-debug-action="stepOver"]').getAttribute('aria-label'), language.s[563][lang]);
      GUI.eq(GUI.q('#debugger-exceptions option[value="all"]', doc).textContent, language.s[560][lang]);
      GUI.eq(GUI.q('#debugger-targets option[value=""]', doc).textContent, language.s[573][lang]);
      GUI.eq(frame.document.querySelector('.jslab-breakpoint-dialog button').textContent, language.s[589][lang]);
      GUI.eq(frame.document.querySelector('.jslab-breakpoint-dialog input[type="text"]').placeholder, language.s[587][lang]);
    }
  } finally {
    frame?.document.querySelector('.jslab-breakpoint-dialog button:last-child')?.click();
    GUI.app.changeLanguage(original);
    GUI.hideDebugger();
  }
  return true;
});

webTest(tests, 'debugger uses the existing Editor bottom split while leaving the Command Window usable', async () => {
  GUI.eq(document.querySelector('#web-debugger-toggle'), null);
  const doc = await GUI.debuggerPane();
  GUI.eq(document.querySelector('#web-debugger-panel'), null);
  GUI.eq(document.querySelector('[data-debug-action]'), null);
  GUI.eq(doc.querySelector('#editor-debugger-pane input'), null);
  GUI.eq(doc.querySelector('#debugger-values'), null);
  const icon = GUI.q('#editor-debugger-open', doc);
  GUI.eq(icon.getAttribute('aria-expanded'), 'true');
  const client = GUI.app.worker_debugger;
  GUI.hideDebugger();
  GUI.eq(icon.getAttribute('aria-expanded'), 'false');
  GUI.eq(GUI.app.worker_debugger, client);
  GUI.eq(doc.querySelector('#editor-debugger-controls #editor-debugger-open'), null);
  GUI.ok(doc.querySelector('#editor-more-popup #editor-debugger-open'));
  const frame = doc.defaultView;
  doc.querySelector('#editor-more-icon').click();
  await GUI.wait(() => frame.getComputedStyle(doc.querySelector('#editor-more-popup')).display !== 'none', 'More menu opens');
  doc.querySelector('#editor-debugger-open').click();
  await GUI.wait(() => icon.getAttribute('aria-expanded') === 'true', 'Debugger menu opens split');
  await GUI.wait(() => frame.getComputedStyle(doc.querySelector('#editor-more-popup')).display === 'none', 'More menu closes');
  GUI.eq(frame.getComputedStyle(doc.querySelector('#editor-debugger-open img')).opacity, '0.3');
  GUI.eq(frame.getComputedStyle(doc.querySelector('#editor-debugger-header')).fontSize, '14px');
  GUI.eq(frame.getComputedStyle(doc.querySelector('#editor-debugger-close img')).filter, 'none');
  GUI.eq(doc.querySelector('.tabs [data-editor-debug-action]'), null);
  const header = doc.querySelector('#editor-debugger-header-controls');
  GUI.eq(header.children[0].id, 'editor-debugger-controls');
  GUI.eq(header.children[1].id, 'debugger-menu-toggle');
  GUI.eq(header.children[2].id, 'editor-debugger-close');
  GUI.click('#debugger-menu-toggle', doc);
  await GUI.wait(() => GUI.visible('#debugger-menu', doc), 'Debugger options popup');
  GUI.eq(frame.getComputedStyle(doc.querySelector('#debugger-menu')).borderRadius, frame.getComputedStyle(doc.querySelector('#editor-more-popup')).borderRadius);
  GUI.key(doc, 'Escape');
  await GUI.wait(() => !GUI.visible('#debugger-menu', doc), 'Escape closes options');
  GUI.click('#debugger-menu-toggle', doc);
  await GUI.wait(() => GUI.visible('#debugger-menu', doc), 'Debugger options reopen');
  doc.body.click();
  await GUI.wait(() => !GUI.visible('#debugger-menu', doc), 'Outside click closes options');
  const reopened = await GUI.debuggerPane();
  GUI.eq(reopened, doc);
  GUI.eq(GUI.app.window_manager.windows.has('jslab-debugger'), false);
  GUI.hideDebugger();
  return true;
});

webTest(tests, 'worker debugger preserves synchronous function semantics and workspace assignments', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const debuggerClient = GUI.app.worker_debugger;
  try {
    const result = await debuggerClient.evaluate('function twice(x) { return 2 * x; } var web_saved = twice(7); web_saved;');
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.preview, '14');
    GUI.eq((await debuggerClient.evaluate('web_saved + 1')).preview, '15');
  } finally {
    debuggerClient.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'worker pause retains function locals, allows edits and stops an empty-checkpoint-free loop', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const debuggerClient = GUI.app.worker_debugger;
  try {
    globalThis.debug_test_stage = 'start-loop';
    const pending = debuggerClient.evaluate('var web_saved = 42; function spin() { let counter = 0; debugger; while(true) { counter++; } } spin();');
    pending.catch(() => {});
    // Synchronize with the function itself; compilation can exceed a fixed delay.
    await GUI.wait(() => debuggerClient.state === 'paused', 'local initialization');
    debuggerClient.resume();
    await GUI.wait(() => debuggerClient.state === 'running', 'loop execution');
    globalThis.debug_test_stage = 'pause-request';
    debuggerClient.pause();
    await GUI.wait(() => debuggerClient.state === 'paused', 'worker pause');
    globalThis.debug_test_stage = 'read-local';
    const value = await debuggerClient.evaluatePaused('counter');
    GUI.eq(value.success, true, value.error);
    GUI.ok(Number(value.preview) >= 0);
    globalThis.debug_test_stage = 'edit-local';
    GUI.eq((await debuggerClient.evaluatePaused('counter = 123')).preview, '123');
    globalThis.debug_test_stage = 'step';
    debuggerClient.resume('stepOver');
    await new Promise(resolve => setTimeout(resolve, 50));
    await GUI.wait(() => debuggerClient.state === 'paused', 'worker step');
    globalThis.debug_test_stage = 'interrupt';
    debuggerClient.interrupt();
    globalThis.debug_test_stage = 'await-interruption';
    const result = await pending;
    GUI.eq(result.interrupted, true);
    globalThis.debug_test_stage = 'read-workspace';
    GUI.eq((await debuggerClient.evaluate('web_saved')).preview, '42');
  } finally {
    debuggerClient.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTestWithCommandErrors(tests, 'worker breakpoints and nested script errors use original file coordinates', [
  /^Error: web child failure\n  at eval \(\/workspace\/child\.jsl:2:7\)/
], async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const debuggerClient = GUI.app.worker_debugger;
  try {
    debuggerClient.setBreakpoint('/workspace/web-test.jsl', 2);
    const pending = debuggerClient.evaluate('var web_break = 1;\nweb_break += 2;\nweb_break;', { path: '/workspace/web-test.jsl' });
    pending.catch(() => {});
    await GUI.wait(() => debuggerClient.state === 'paused', 'source breakpoint');
    GUI.eq((await debuggerClient.evaluatePaused('web_break')).preview, '1');
    debuggerClient.removeBreakpoint('/workspace/web-test.jsl', 2);
    debuggerClient.resume();
    GUI.eq((await pending).preview, '3');
    const error = await debuggerClient.evaluate('await run("/workspace/child.jsl", undefined, true, true);', {
      path: '/workspace/parent.jsl', files: { '/workspace/child.jsl': '\nthrow new Error("web child failure");' }
    });
    GUI.eq(error.success, false);
    GUI.eq(error.error_details.location.path, '/workspace/child.jsl');
    GUI.eq(error.error_details.location.line, 2);
  } finally {
    debuggerClient.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTestWithCommandErrors(tests, 'worker scripts and CommonJS module chains retain original runtime and syntax errors', [
  /^TypeError: web module failure\n  at leaf \(\/workspace\/inner\.js:2:7\)/,
  /^SyntaxError: Unexpected token \(2:17\)\n  at \(\/workspace\/bad\.js:2:18\)/,
  /^RangeError: web async module failure\n  at eval \(\/workspace\/async-module\.js:3:9\)/,
  /^SyntaxError: Unexpected token \(3:14\)\n  at \(\/workspace\/selected\.jsl:3:15\)/
], async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const debuggerClient = GUI.app.worker_debugger;
  try {
    const files = {
      '/workspace/outer.js': 'const inner = require("./inner.js");\nmodule.exports = () => inner();',
      '/workspace/inner.js': 'module.exports = function leaf() {\nthrow new TypeError("web module failure");\n};',
      '/workspace/caller.jsl': 'var moduleFn = require("/workspace/outer.js");\nmoduleFn();'
    };
    let result = await debuggerClient.evaluate('await run("/workspace/caller.jsl", undefined, true, true);', { files });
    GUI.eq(result.success, false);
    GUI.eq(result.error_details.location.path, '/workspace/inner.js');
    GUI.eq(result.error_details.location.line, 2);
    GUI.ok(result.error_details.frames.some(frame => frame.path === '/workspace/caller.jsl' && frame.line === 2));
    result = await debuggerClient.evaluate('require("/workspace/bad.js");', { files: { '/workspace/bad.js': '\nmodule.exports = ;' } });
    GUI.eq(result.error_details.kind, 'syntax');
    GUI.eq(result.error_details.location.path, '/workspace/bad.js');
    GUI.eq(result.error_details.location.line, 2);
    result = await debuggerClient.evaluate('await run("/workspace/parent-async.jsl", undefined, true, true);', { files: {
      '/workspace/parent-async.jsl': 'await run("/workspace/child-async.jsl", undefined, true, true);',
      '/workspace/child-async.jsl': 'import { fail } from "/workspace/async-module.js";\nawait fail();',
      '/workspace/async-module.js': 'exports.fail = async function() {\n  await Promise.resolve();\n  throw new RangeError("web async module failure");\n};'
    } });
    GUI.eq(result.error_details.name, 'RangeError');
    GUI.eq(result.error_details.location.path, '/workspace/async-module.js');
    GUI.eq(result.error_details.location.line, 3);
    GUI.ok(result.error_details.frames.some(frame => frame.path === '/workspace/child-async.jsl' && frame.line === 2));
    GUI.ok(result.error_details.frames.some(frame => frame.path === '/workspace/parent-async.jsl'));
    result = await debuggerClient.evaluate('await run("/workspace/selected.jsl", [3, 3], true, true);', { files: {
      '/workspace/selected.jsl': '// first\n// second\nvar invalid = ;'
    } });
    GUI.eq(result.error_details.kind, 'syntax');
    GUI.eq(result.error_details.location.path, '/workspace/selected.jsl');
    GUI.eq(result.error_details.location.line, 3);
    GUI.eq(result.error_details.location.column, 15);
  } finally {
    debuggerClient.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'web debugger toolbar, paused console, Ctrl+C and reset operate on the worker workspace', async () => {
  const doc = await GUI.debuggerPane();
  const editorDocument = (await GUI.editor()).document;
  await GUI.app.runtime._startWorkerDebugger();
  await GUI.wait(() => GUI.app.worker_debugger?.worker && GUI.app.worker_debugger.state === 'idle', 'worker startup');
  const debuggerClient = GUI.app.worker_debugger;
  try {
    const operation = GUI.app.runtime._evaluateCommand('var ui_saved = 1; function inner() { debugger; let local = 1; return local; } inner(); while(true) {}');
    operation.catch(() => {});
    await GUI.wait(() => debuggerClient.state === 'paused', 'initial pause');
    for(const action of ['stepOver', 'stepInto', 'stepOut']) {
      GUI.click('[data-editor-debug-action="' + action + '"]', editorDocument);
      await new Promise(resolve => setTimeout(resolve, 40));
      await GUI.wait(() => debuggerClient.state === 'paused', action);
    }
    await GUI.app.runtime._evaluateCommand('ui_saved = 42');
    GUI.click('#run-menu', editorDocument);
    await GUI.wait(() => debuggerClient.state === 'running', 'continue');
    GUI.click('#run-menu', editorDocument);
    await GUI.wait(() => debuggerClient.state === 'paused', 'toolbar pause');
    const stopEvent = GUI.key(doc, 'c', {ctrlKey: true});
    GUI.eq(stopEvent.defaultPrevented, true);
    await operation;
    GUI.eq((await debuggerClient.evaluate('ui_saved')).preview, '42');
    const second = debuggerClient.evaluate('while(true) {}');
    second.catch(() => {});
    window.getSelection().removeAllRanges();
    GUI.key(document, 'c', { ctrlKey: true });
    GUI.eq((await second).interrupted, true);
    GUI.click('#debugger-menu-toggle', doc);
    await GUI.wait(() => GUI.visible('#debugger-menu', doc), 'Debugger options popup');
    GUI.click('[data-debug-action="reset"]', doc);
    await GUI.wait(() => GUI.app.worker_debugger !== debuggerClient && GUI.app.worker_debugger.state === 'idle', 'reset');
    GUI.eq((await GUI.app.worker_debugger.evaluate('typeof ui_saved')).preview, '"undefined"');
  } finally {
    GUI.app.worker_debugger?.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'Web resetSandbox restarts the sandbox and its child workers while preserving the Editor', async () => {
  const app = GUI.app;
  const editor = await GUI.editor();
  const root = await app.runtime._startWorkerDebugger();
  await app.fs.writeTextFile('/workspace/reset-child.jsl', 'self.onmessage = event => postMessage(event.data);');
  const initialized = await app.sandbox_api.evaluate('var reset_value = 23; var reset_child = new Worker("/workspace/reset-child.jsl");');
  GUI.eq(initialized.ok, true);
  await GUI.wait(() => root.targets.size === 1 && root.selectedClient() === root &&
    [...root.targets.values()][0].state === 'idle', 'child sandbox ready');
  const [child] = root.targets.values();
  const result = await app.runtime._executeCode('resetSandbox(); while(true) {}');
  GUI.eq(result.success, true);
  await GUI.wait(() => app.worker_debugger !== root && app.worker_debugger.state === 'idle', 'new sandbox worker');
  GUI.eq(root.state, 'closed');
  GUI.eq(child.state, 'closed');
  GUI.eq((await app.sandbox_api.evaluate('typeof reset_value')).value, 'undefined');
  GUI.eq((await GUI.editor()) === editor, true);
  GUI.eq(app.fs.existsFileSync('/workspace/reset-child.jsl'), true);
});

webTest(tests, 'Web resetSandbox shares overlapping resets and retires old Workspace state', async () => {
  const app = GUI.app;
  const oldWorker = await app.runtime._startWorkerDebugger();
  app.main.workspace.setWorkspace([['oldLocal', 'number', '1']]);
  app.main.debugger.global_workspace = [['oldGlobal', 'number', '2']];
  const first = app.runtime._resetSandbox();
  const second = app.runtime._resetSandbox();
  GUI.eq(first === second, true);
  await first;
  GUI.eq(oldWorker.state, 'closed');
  GUI.eq(app.worker_debugger !== oldWorker, true);
  GUI.eq(app.main.workspace.data.length, 0);
  GUI.eq(app.main.debugger.global_workspace, null);
});

webTest(tests, 'Web resetSandbox retires the old figure before its ID is reused', async () => {
  const app = GUI.app;
  const editor = await GUI.editor();
  const result = await app.sandbox_api.evaluate(
    'figure(101); var retiredPlot = plot({id:"reset-old", x:[0,1], y:[0,1]}); await retiredPlot.ready; retiredPlot.fid;');
  GUI.eq(result.ok, true, result.error);
  GUI.eq(result.value, 101);
  const oldFigure = [...app.window_manager.windows.values()].find(win =>
    win.iframe.contentWindow.plot?.plot_cont?.data?.[0]?.id === 'reset-old');
  GUI.ok(oldFigure, 'old figure window exists');
  const oldFrame = oldFigure.iframe;
  const oldView = oldFrame.contentWindow.plot;
  const release = oldFrame.contentWindow.__JSLAB_RENDERER_CLOSE__;
  let released = false;
  oldFrame.contentWindow.__JSLAB_RENDERER_CLOSE__ = () => {
    released = oldFrame.isConnected;
    return release();
  };
  const map = await app.sandbox_api.evaluate(
    'var resetMap = await webmap("data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="); resetMap.wid;');
  GUI.eq(map.ok, true, map.error);
  const mapFrame = app.window_manager.windows.get(String(map.value)).iframe;
  let removed = false;
  const mapPrototype = mapFrame.contentWindow.L.Map.prototype;
  const remove = mapPrototype.remove;
  mapPrototype.remove = function() {
    removed = mapFrame.isConnected;
    return remove.call(this);
  };

  await app.runtime._resetSandbox();
  GUI.eq(released, true, 'old renderer released while attached');
  GUI.eq(oldView.closed, true);
  GUI.eq(oldFrame.isConnected, false);
  GUI.eq(app.window_manager.windows.has(oldFigure.id), false);
  GUI.eq(removed, true, 'Leaflet map removed while attached');
  GUI.eq(app.window_manager.windows.has(String(map.value)), false);
  GUI.eq((await GUI.editor()) === editor, true);
  const replacement = await app.sandbox_api.evaluate(
    'figure(101); var replacementPlot = plot({id:"reset-new", x:[0,1], y:[2,3]}); await replacementPlot.ready; replacementPlot.fid;');
  GUI.eq(replacement.ok, true, replacement.error);
  GUI.eq(replacement.value, 101);
  const newFigure = [...app.window_manager.windows.values()].find(win =>
    win.iframe.contentWindow.plot?.plot_cont?.data?.[0]?.id === 'reset-new');
  GUI.ok(newFigure && newFigure !== oldFigure, 'a new figure owns the reused ID');
});

webTest(tests, 'web caller scopes, object descriptors, mutations and expired handles work', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const publish = client.callbacks.variables;
  const snapshots = [];
  client.callbacks.variables = variables => {
    snapshots.push({ frame: client.frame_index, names: variables.map(variable => variable.name) });
    publish(variables);
  };
  try {
    const pending = client.evaluate('var getter_calls = 0; function caller() { let caller_value = 10; const data = { answer: 42, get unsafe() { getter_calls++; return 9; } }; return callee(); } function callee() { let local = 1; debugger; return local; } caller();');
    pending.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'callee pause');
    const index = client.frames.findIndex(frame => frame.name.includes('caller'));
    GUI.ok(index >= 0, JSON.stringify(client.frames));
    GUI.eq((await client.selectFrame(index)).success, true);
    GUI.eq(snapshots.at(-1).frame, index);
    GUI.ok(snapshots.at(-1).names.includes('caller_value'));
    GUI.eq((await client.evaluatePaused('caller_value')).preview, '10');
    GUI.eq((await client.evaluatePaused('caller_value = 20')).preview, '20');
    const data = await client.evaluatePaused('data');
    const object_id = data.value.object_id;
    const properties = await client.inspectObject(object_id);
    GUI.eq(properties.properties.find(item => item.name === 'answer').value.preview, '42');
    GUI.eq(properties.properties.find(item => item.name === 'unsafe').accessor, true);
    GUI.eq((await client.evaluatePaused('getter_calls')).preview, '0');
    await client.selectFrame(0);
    GUI.eq((await client.evaluatePaused('local = 3')).preview, '3');
    await client.resume();
    GUI.eq((await pending).preview, '3');
    let rejected = false;
    try {
      await client.inspectObject(object_id);
    } catch(error) {
      rejected = true;
    }
    GUI.eq(rejected, true);
  } finally {
    client.callbacks.variables = publish;
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTestWithCommandErrors(tests, 'web conditional and disabled breakpoints and error stops retain source locals', [
  /^TypeError: Cannot read properties of null \(reading 'missing'\)\n  at broken \(jslcmdwindow:1:53\)/
], async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const path = '/workspace/conditions.jsl';
    client.setBreakpoint(path, 4, 'index === 2');
    const pending = client.evaluate('function conditional() {\n  let sum = 0;\n  for(let index = 0; index < 4; index++) {\n    sum += index;\n  }\n  return sum;\n}\nconditional();', { path });
    pending.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'conditional stop');
    GUI.eq((await client.evaluatePaused('index')).preview, '2');
    client.setBreakpoint(path, 4, '', false);
    await client.resume();
    GUI.eq((await pending).preview, '6');
    await client.clearBreakpoints();
    await client.setExceptionPause('uncaught');
    const failed = client.evaluate('function broken() { let preserved = 17; return null.missing; } broken();');
    failed.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'implicit error stop');
    GUI.eq((await client.evaluatePaused('preserved')).preview, '17');
    await client.resume();
    GUI.eq((await failed).success, false);
    GUI.eq((await client.evaluate('try { throw new Error("caught"); } catch(error) { var handled = true; } handled;')).preview, 'true');
    await client.setExceptionPause('all');
    const caught = client.evaluate('let caught_local = 9; try { throw new Error("caught stop"); } catch(error) { caught_local++; } caught_local;');
    caught.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'caught error stop');
    GUI.eq((await client.evaluatePaused('caught_local')).preview, '9');
    await client.setExceptionPause('none');
    await client.resume();
    GUI.eq((await caught).preview, '10');
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'web interruption cancels awaited timers and idle background infinite callbacks', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    let awaiting_timer = false;
    let entered = false;
    const original = client.callbacks.log;
    client.callbacks.log = message => {
      if(message.message.includes('awaited timer entered')) {
        awaiting_timer = true;
      }
      if(message.message.includes('background loop entered')) {
        entered = true;
      }
      original?.(message);
    };
    const pending = client.evaluate('var survived_wait = 42; var browser_saved_wait = waitSeconds(60); waitSeconds(60); disp("awaited timer entered"); await browser_saved_wait; survived_wait = 0;');
    pending.catch(() => {});
    await GUI.wait(() => awaiting_timer, 'awaited timer');
    client.interrupt();
    GUI.eq((await pending).interrupted, true);
    GUI.eq((await client.evaluate('survived_wait')).preview, '42');
    GUI.eq((await client.evaluate(`
      await jsl._Promise.race([
        browser_saved_wait.catch(error => error.name),
        new jsl._Promise(resolve => jsl._setTimeout(() => resolve('timeout'), 1000))
      ]);
    `)).value, 'AbortError');
    await client.evaluate('setTimeout(() => { disp("background loop entered"); while(true) {} }, 20);');
    await GUI.wait(() => entered, 'background loop');
    client.interrupt();
    await GUI.wait(() => client.state === 'idle', 'background interruption');
    GUI.eq((await client.evaluate('survived_wait + 1')).preview, '43');
    await client.setExceptionPause('all');
    const caught = client.evaluate('function implicitCaught() { let retained = 11; try { null.missing; } catch(error) { return retained; } } implicitCaught();');
    caught.catch(() => {});
    try {
      await GUI.wait(() => client.state === 'paused', 'implicit caught exception');
    } catch(error) {
      throw Error(error.message + ' ' + JSON.stringify({ state: client.state, mode: client.pause_on_exceptions, last: client.last_state, result: client.last_result }));
    }
    GUI.eq((await client.evaluatePaused('retained')).preview, '11');
    await client.setExceptionPause('none');
    await client.resume();
    GUI.eq((await caught).preview, '11');
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTestWithCommandErrors(tests, 'worker workspace renders real browser figures and persists text without moving variables', [
  /^Error: Failed to execute 'createElement' on 'Document': The tag name provided \('invalid name'\) is not a valid name\.\n  at eval \(\/workspace\/worker-ui-error\.jsl:2:10\)/
], async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const originalLog = client.callbacks.log;
  const errors = [];
  client.callbacks.log = message => {
    if(message.level === 'error') {
      errors.push(message.message);
    }
    originalLog?.(message);
  };
  try {
    globalThis.debug_test_stage = 'figure-create';
    const result = await client.evaluate('var worker_data = [1, 4, 9]; var worker_plot = plot([{ x: [1,2,3], y: worker_data, type: "scatter" }]); title("Worker figure"); xlabel("sample"); await worker_plot.ready; jsl.inter.env.writeFileSync("/workspace/worker-produced.txt", "worker persistence"); worker_plot.fid;');
    GUI.eq(result.success, true, result.error);
    GUI.eq(GUI.app.fs.readTextFileSync('/workspace/worker-produced.txt'), 'worker persistence');
    GUI.eq((await client.evaluate('worker_data[2]')).preview, '9');
    const window_id = (await client.evaluate('getFigure(worker_plot.fid).wid')).value;
    const figure_window = GUI.app.window_manager.windows.get(String(window_id));
    GUI.ok(figure_window);
    const graph = figure_window.iframe.contentWindow.document.querySelector('.js-plotly-plot');
    GUI.ok(graph, 'real Plotly graph');
    GUI.ok(!figure_window.title.includes('<str'), 'title contains translated text');
    GUI.eq(graph.data[0].y[2], 9);
    for(const lang of ['en', 'rs', 'rsc']) {
      GUI.app.changeLanguage(lang);
      await client.operation('language', {lang});
      GUI.eq((await client.evaluate("jsl.inter.lang.currentString(521)")).value, GUI.app.language.s[521][lang]);
      GUI.eq(figure_window.title, GUI.app.language.s[521][lang]);
    }
    GUI.app.changeLanguage('en');
    await client.operation('language', {lang: 'en'});
    globalThis.debug_test_stage = 'figure-update';
    await client.evaluate('await worker_plot.update([{ y: [2, 8, 18] }]);');
    await GUI.wait(() => graph.data[0].y[2] === 18, 'plot update');
    globalThis.debug_test_stage = 'figure-save';
    await client.evaluate('await saveFigure(worker_plot.fid, "/workspace/worker-figure.svg"); jsl.inter.env.writeFileSync("/workspace/worker-bytes.bin", new Uint8Array([0, 127, 255]));');
    GUI.ok(GUI.app.fs.readTextFileSync('/workspace/worker-figure.svg').includes('<svg'));
    GUI.eq(Array.from(GUI.app.fs.readBytesSync('/workspace/worker-bytes.bin')).join(','), '0,127,255');
    globalThis.debug_test_stage = 'figure-close';
    const closed = await client.evaluate(`
      const saved_figure = getFigure(worker_plot.fid);
      await saved_figure.focus();
      await close(worker_plot.fid);
      await saved_figure.setSize(300, 200) === false;
    `);
    GUI.eq(closed.success, true, closed.error);
    GUI.eq(closed.value, true);
    GUI.eq(GUI.app.window_manager.windows.has(String(window_id)), false);
    GUI.eq(errors.length, 0, JSON.stringify(errors));
    const failure = await client.evaluate('// original first line\ndocument.createElement("invalid name");', { path: '/workspace/worker-ui-error.jsl' });
    GUI.eq(failure.success, false);
    GUI.eq(failure.error_details.location.path, '/workspace/worker-ui-error.jsl');
    GUI.eq(failure.error_details.location.line, 2);
    GUI.eq(failure.error_details.cleanup_errors.length, 0);
    GUI.eq((await client.evaluate('worker_data[2]')).preview, '9');
    GUI.ok(!errors.some(message => message.includes("Cannot use 'in' operator")), JSON.stringify(errors));
  } finally {
    client.callbacks.log = originalLog;
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'worker evaluation finishes when a pending figure closes during its first draw', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const result = await client.evaluate(`
      var closing_plot = plot([{x: [1], y: [2]}]);
      const closing_figure = getFigure(closing_plot.fid);
      setTimeout(() => closing_figure.close(), 0);
      42;
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, 42);
    GUI.eq((await client.evaluate('getFigure(closing_plot.fid)')).value, false);
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'web recursive and interleaved async callers keep distinct lexical scopes', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const recursive = client.evaluate('function recursive(depth) { let own_value = depth; if(depth === 0) { debugger; return own_value; } return recursive(depth - 1); } recursive(3);');
    recursive.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'recursive pause');
    const recursive_frames = client.frames.map((frame, index) => ({ frame, index })).filter(item => item.frame.name.includes('recursive'));
    GUI.ok(recursive_frames.length >= 4, JSON.stringify(client.frames));
    for(let value = 0; value < 4; value++) {
      await client.selectFrame(recursive_frames[value].index);
      GUI.eq((await client.evaluatePaused('own_value')).preview, String(value));
    }
    await client.resume();
    await recursive;
    const interleaved = client.evaluate('let release; const gate = new Promise(resolve => { release = resolve; }); async function asyncCaller(value, waiting) { let caller_local = value; await waiting; return asyncCallee(); } function asyncCallee() { debugger; return 7; } const first = asyncCaller(11, gate); const second = asyncCaller(22, new Promise(() => {})); release(); await first;');
    interleaved.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'async caller pause');
    const caller = client.frames.findIndex(frame => frame.name.includes('asyncCaller'));
    GUI.ok(caller >= 0, JSON.stringify(client.frames));
    await client.selectFrame(caller);
    GUI.eq((await client.evaluatePaused('caller_local')).preview, '11');
    await client.resume();
    GUI.eq((await interleaved).preview, '7');
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'web debugger console and editor integrate breakpoints conditions source selection and scope navigation', async () => {
  const doc = await GUI.debuggerPane();
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const path = '/workspace/editor-debugger.jsl';
    const code = 'function outerEditor() { let parent_value = 12; return innerEditor(); }\nfunction innerEditor() { let value = 2; value++; return value; }\nouterEditor();';
    GUI.app.fs.writeTextFileSync(path, code);
    await GUI.app.windows._openEditorWindow(path);
    const win = await GUI.editor();
    const cm = [...win.document.querySelectorAll('.CodeMirror')].find(element => win.getComputedStyle(element).display !== 'none').CodeMirror;
    win.CodeMirror.signal(cm, 'gutterClick', cm, 1, 'jslab-breakpoints', { shiftKey: true });
    const dialog = win.document.querySelector('.jslab-breakpoint-dialog');
    GUI.ok(dialog);
    dialog.querySelector('input[type=text]').value = 'true';
    dialog.querySelector('button').click();
    await GUI.wait(() => client.breakpoints.size === 1, 'editor breakpoint');
    win.CodeMirror.signal(cm, 'gutterClick', cm, 1, 'jslab-breakpoints', { shiftKey: true });
    win.document.querySelector('.jslab-breakpoint-dialog button:last-child').click();
    GUI.eq(win.document.querySelector('.jslab-breakpoint-dialog'), null);
    const pending = client.evaluate('await run(' + JSON.stringify(path) + ', undefined, true, true);', { files: GUI.app.runtime._workerDebugFiles() });
    pending.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'editor pause');
    await GUI.wait(() => cm.lineInfo(1).bgClass?.includes('jslab-debug-line'), 'execution highlight');
    const parent = client.frames.findIndex(frame => frame.name.includes('outerEditor'));
    GUI.q('#debugger-frames', doc).value = String(parent);
    GUI.q('#debugger-frames', doc).dispatchEvent(new Event('change'));
    await GUI.wait(() => client.frame_index === parent, 'caller selection');
    await GUI.app.runtime._evaluateCommand('dbstack');
    await GUI.app.runtime._evaluateCommand('dbdown');
    GUI.eq(client.frame_index, 0);
    await GUI.app.runtime._evaluateCommand('dbup');
    GUI.eq(client.frame_index, parent);
    await GUI.app.runtime._evaluateCommand('dbclear all');
    await GUI.app.runtime._evaluateCommand('dbcont');
    await pending;
    GUI.q('#debugger-exceptions', doc).value = 'all';
    GUI.q('#debugger-exceptions', doc).dispatchEvent(new Event('change'));
    await GUI.wait(() => client.pause_on_exceptions === 'all', 'error selector');
    await GUI.app.runtime._evaluateCommand('dbclear if error');
    GUI.eq(client.pause_on_exceptions, 'none');
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'web breakpoint conditions enabled state and exception preferences survive debugger restart', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  let client = GUI.app.worker_debugger;
  try {
    client.setBreakpoint('/workspace/persisted-point.jsl', 3, 'count > 2', false);
    await client.setExceptionPause('all');
    client.dispose();
    await GUI.app.runtime._startWorkerDebugger();
    client = GUI.app.worker_debugger;
    const point = client.breakpoints.get('/workspace/persisted-point.jsl:3');
    GUI.eq(point.condition, 'count > 2');
    GUI.eq(point.enabled, false);
    GUI.eq(client.pause_on_exceptions, 'all');
    await client.clearBreakpoints();
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'worker DOM references callbacks constructors and native promises share scientific variables', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    let result = await client.evaluate('var clicks = 0; var node = document.createElement("button"); node.id = "worker-dom-test"; node.textContent = "Worker button"; document.body.appendChild(node); var onClick = () => { clicks++; node.textContent = String(clicks); }; node.addEventListener("click", onClick); node === document.getElementById("worker-dom-test");');
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, true);
    GUI.q('#worker-dom-test').click();
    await GUI.wait(() => GUI.q('#worker-dom-test').textContent === '1', 'worker event callback');
    GUI.eq((await client.evaluate('clicks')).value, 1);
    result = await client.evaluate('node.removeEventListener("click", onClick); node.remove(); new window.URL("https://example.com/path").pathname;');
    GUI.eq(result.value, '/path');
    GUI.eq(GUI.q('body').querySelector('#worker-dom-test'), null);
    GUI.eq((await client.evaluate('await window.Promise.resolve(42);')).value, 42);
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'browser worker accounts for adopted promises and releases throwing executors', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const result = await client.evaluate(`
      const baseline = jsl.promises_number;
      let finish;
      const source = new Promise(resolve => { finish = resolve; });
      const adopted = new Promise(resolve => resolve(source));
      const pending = jsl.promises_number - baseline;
      finish(42);
      const value = await adopted;
      let errors = 0;
      for(let i = 0; i < 20; i++) {
        await new Promise(() => { throw Error('fixture rejection'); }).catch(() => errors++);
      }
      JSON.stringify([pending, value, errors, jsl.promises_number - baseline]);
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[2,42,20,0]');
    const cleared = await client.evaluate(`
      await (async () => {
        let release;
        const retired = new Promise(resolve => { release = resolve; jsl.clear(); });
        const pending = jsl.promises_number;
        release(42);
        return JSON.stringify([pending, await retired, jsl.promises_number]);
      })();
    `);
    GUI.eq(cleared.success, true, cleared.error);
    GUI.eq(cleared.value, '[0,42,0]');
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser worker can await a saved promise after interruption', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const setup = await client.evaluate(`
      var release_saved_promise;
      var saved_promise = new Promise(resolve => { release_saved_promise = resolve; });
      var stale_promise_callback = false;
      saved_promise.then(() => { stale_promise_callback = true; });
      void 0;
    `);
    GUI.eq(setup.success, true, setup.error);
    client.interrupt();
    await GUI.wait(() => client.state === 'idle', 'saved promise interruption');
    const result = await client.evaluate(`
      const timeout = new jsl._Promise(resolve => jsl._setTimeout(() => resolve(-1), 1000));
      release_saved_promise(42);
      const received = await jsl._Promise.race([(async () => await saved_promise)(), timeout]);
      JSON.stringify([received, stale_promise_callback]);
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[42,false]');
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser interruption drops a queued DOM update without affecting later drawing', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const remote = client.remote;
  const handle = remote.handle;
  const label = document.createElement('span');
  label.textContent = 'initial';
  remote.roots.window.__jslab_bridge_audit_label = label;
  let queued;
  remote.handle = message => {
    if(!queued && message.operation.action === 'set' && message.operation.key === 'textContent') {
      queued = message;
      return;
    }
    handle.call(remote, message);
  };
  try {
    const pending = client.evaluate('window.__jslab_bridge_audit_label.textContent = "obsolete";');
    pending.catch(() => {});
    await GUI.wait(() => queued, 'queued DOM update');
    client.interrupt();
    GUI.eq((await pending).interrupted, true);
    await GUI.wait(() => client.state === 'idle', 'interrupted DOM update cleanup');
    handle.call(remote, queued);
    GUI.eq(label.textContent, 'initial');
    GUI.eq((await client.evaluate('window.__jslab_bridge_audit_label.textContent = "fresh";')).success, true);
    GUI.eq(label.textContent, 'fresh');
  } finally {
    remote.handle = handle;
    delete remote.roots.window.__jslab_bridge_audit_label;
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser interruption releases a partially read large string', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const remote = client.remote;
  const handle = remote.handle;
  const text = 'Ω'.repeat(200000);
  remote.roots.window.__jslab_bridge_audit_text = text;
  const retained = () => [...remote.objects.values()].includes(text);
  let queued;
  remote.handle = message => {
    if(!queued && message.operation.action === 'slice' && message.operation.start === 8192) {
      queued = message;
      return;
    }
    handle.call(remote, message);
  };
  try {
    const pending = client.evaluate('window.__jslab_bridge_audit_text.length;');
    pending.catch(() => {});
    await GUI.wait(() => queued, 'queued text slice');
    GUI.ok(retained());
    client.interrupt();
    GUI.eq((await pending).interrupted, true);
    await GUI.wait(() => client.state === 'idle', 'interrupted text cleanup');
    GUI.eq(retained(), false);
    handle.call(remote, queued);
    const fresh = await client.evaluate('window.__jslab_bridge_audit_text.length;');
    GUI.eq(fresh.success, true, fresh.error);
    GUI.eq(fresh.value, text.length);
    GUI.eq(retained(), false);
  } finally {
    remote.handle = handle;
    delete remote.roots.window.__jslab_bridge_audit_text;
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser workspace clear stops an attached worker and retires earlier callbacks', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const setup = await client.evaluate('var clear_worker = new Worker("/workspace/clear-child.jsl"); void 0;', { files: {
      '/workspace/clear-child.jsl': 'setInterval(() => {}, 1000);'
    } });
    GUI.eq(setup.success, true, setup.error);
    await GUI.wait(() => [...client.targets.values()].some(target => target.state === 'idle'), 'worker attachment before clear');
    const result = await client.evaluate(`
      await (async () => {
        let release, stale = false;
        const saved = new Promise(resolve => { release = resolve; });
        saved.then(() => { stale = true; });
        void (async () => { await saved; stale = true; })();
        jsl.clear();
        release(42);
        await waitMSeconds(1);
        return !stale && await saved === 42 && typeof clear_worker === 'undefined';
      })();
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, true);
    await GUI.wait(() => client.targets.size === 0, 'worker detachment after clear');
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTestWithCommandErrors(tests, 'real browser frames release callbacks and cannot draw after their window closes', [
  /Error: live browser callback/
], async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const remote = client.remote;
  const send = remote.send;
  const schedule = remote._scheduleCallback;
  const windows = GUI.app.window_manager;
  let ids;
  try {
    const opened = await client.evaluate(`
      const windows = jsl.inter.windows;
      const first = windows.openWindow('blank.html');
      const second = windows.openWindow('blank.html');
      await Promise.all([windows.open_windows[first].ready, windows.open_windows[second].ready]);
      var frame_audit_first = windows.open_windows[first].context;
      var frame_audit_second = windows.open_windows[second].context;
      var frame_audit_stale = 0;
      JSON.stringify([first, second]);
    `);
    GUI.eq(opened.success, true, opened.error);
    ids = JSON.parse(opened.value).map(String);
    const rendered = await client.evaluate(`
      const bridge = jsl.inter.execution.remote_ui;
      const baseline = bridge.callbacks.size;
      const request = frame_audit_first.requestAnimationFrame.bind(frame_audit_first);
      let frames = 0;
      await new jsl._Promise(resolve => {
        for(let i = 0; i < 120; i++) request(() => { if(++frames === 120) resolve(); });
      });
      JSON.stringify([frames, bridge.scheduled.size, bridge.callbacks.size - baseline]);
    `);
    GUI.eq(rendered.success, true, rendered.error);
    GUI.eq(rendered.value, '[120,0,0]');
    GUI.eq(remote.scheduled.size, 0);

    const intervals = [];
    remote.send = message => {
      if(message.type === 'remote-scheduled' && message.repeating) intervals.push(message);
      else send(message);
    };
    const interval = await client.evaluate(`
      var frame_audit_interval_ticks = 0;
      var frame_audit_interval = frame_audit_second.setInterval(() => { frame_audit_interval_ticks++; }, 1);
    `);
    GUI.eq(interval.success, true, interval.error);
    await GUI.wait(() => intervals.length, 'first browser interval delivery');
    await new Promise(resolve => setTimeout(resolve, 75));
    GUI.eq(intervals.length, 1);
    send(intervals[0]);
    await GUI.wait(() => intervals.length === 2, 'interval delivery after worker acknowledgement');
    const cleared = await client.evaluate(`
      frame_audit_second.clearInterval(frame_audit_interval);
      frame_audit_interval_ticks;
    `);
    GUI.eq(cleared.success, true, cleared.error);
    GUI.eq(cleared.value, 1);
    GUI.eq(remote.scheduled.size, 0);

    remote.send = send;
    const started_callback = await client.evaluate(`
      var frame_audit_fail;
      await new jsl._Promise(started => frame_audit_first.requestAnimationFrame(() => {
        const pending = new jsl._Promise((_resolve, reject) => { frame_audit_fail = reject; });
        started();
        return pending;
      }));
      await new jsl._Promise(done => {
        frame_audit_second.requestAnimationFrame(() => jsl._Promise.reject(Error('live browser callback')));
        frame_audit_second.requestAnimationFrame(done);
      });
    `);
    GUI.eq(started_callback.success, true, started_callback.error);

    let notified, pending;
    remote.send = message => {
      if(!notified && message.type === 'remote-scheduled' && Object.hasOwn(message, 'timestamp')) notified = message;
      else send(message);
    };
    const request = 'frame_audit_first.requestAnimationFrame(() => { frame_audit_stale++; });';
    GUI.eq((await client.evaluate(request)).success, true);
    await GUI.wait(() => notified, 'frame already sent by browser');
    remote._scheduleCallback = (window, _request, operation) => {
      GUI.ok(window === windows.windows.get(ids[0]).iframe.contentWindow, 'managed window owns the frame');
      return schedule.call(remote, window, callback => {
        pending = callback;
        return 12345;
      }, operation);
    };
    GUI.eq((await client.evaluate(request)).success, true);
    remote._scheduleCallback = schedule;
    GUI.ok(pending);
    GUI.eq(remote.scheduled.size, 1);
    const closing = windows.windows.get(ids[0]).element;
    const remove = closing.remove;
    let detached_flag;
    closing.remove = function() {
      detached_flag = Atomics.load(notified.lifetime, 0);
      return remove.call(this);
    };
    GUI.eq(windows.close(ids[0]), true);
    GUI.eq(detached_flag, 1);
    pending(123);
    send(notified);
    const remaining = await client.evaluate(`
      frame_audit_fail(Error('retired browser callback'));
      const frame_time = await new jsl._Promise(resolve => frame_audit_second.requestAnimationFrame(resolve));
      JSON.stringify([frame_audit_stale, Number.isFinite(frame_time), jsl.inter.execution.remote_ui.scheduled.size]);
    `);
    GUI.eq(remaining.success, true, remaining.error);
    GUI.eq(remaining.value, '[0,true,0]');
    GUI.eq(remote.scheduled.size, 0);
  } finally {
    remote.send = send;
    remote._scheduleCallback = schedule;
    for(const id of ids || []) windows.close(id);
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'closing a browser window drops queued DOM events and releases only its listeners', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const remote = client.remote;
  const send = remote.send;
  const windows = GUI.app.window_manager;
  const queued = [];
  let ids;
  try {
    const opened = await client.evaluate(`
      const windows = jsl.inter.windows;
      const first = windows.openWindow('blank.html');
      const second = windows.openWindow('blank.html');
      await Promise.all([windows.open_windows[first].ready, windows.open_windows[second].ready]);
      var listener_audit_first = windows.open_windows[first].context;
      var listener_audit_second = windows.open_windows[second].context;
      var listener_audit_calls = [];
      var listener_audit_callback = event => listener_audit_calls.push(event.type);
      listener_audit_first.addEventListener('audit-window', listener_audit_callback);
      listener_audit_first.document.addEventListener('audit-document', listener_audit_callback);
      listener_audit_first.document.body.addEventListener('audit-element', listener_audit_callback);
      listener_audit_second.document.body.addEventListener('audit-neighbor', listener_audit_callback);
      JSON.stringify([first, second]);
    `);
    GUI.eq(opened.success, true, opened.error);
    ids = JSON.parse(opened.value).map(String);
    const first = windows.windows.get(ids[0]).iframe.contentWindow;
    const second = windows.windows.get(ids[1]).iframe.contentWindow;
    const before = [...remote.listeners].filter(entry => entry.type.startsWith('audit-'));
    const id = before[0].listener.id;
    remote.send = message => {
      if(message.type === 'remote-callback' && message.id === id && queued.length < 3) queued.push(message);
      else send(message);
    };
    first.dispatchEvent(new first.Event('audit-window'));
    first.document.dispatchEvent(new first.Event('audit-document'));
    first.document.body.dispatchEvent(new first.Event('audit-element'));
    GUI.eq(queued.length, 3);
    GUI.eq(windows.close(ids[0]), true);
    GUI.eq([...remote.listeners].filter(entry => entry.type.startsWith('audit-')).map(entry => entry.type).join(','), 'audit-neighbor');
    for(const message of queued) {
      GUI.eq(Atomics.load(message.lifetime, 0), 1);
      send(message);
    }
    second.document.body.dispatchEvent(new second.Event('audit-neighbor'));
    const remaining = await client.evaluate('JSON.stringify(listener_audit_calls);');
    GUI.eq(remaining.success, true, remaining.error);
    GUI.eq(remaining.value, '["audit-neighbor"]');
    await GUI.wait(() => queued.every(message => !remote.objects.has(message.args[0].id)), 'discarded event objects released');
  } finally {
    remote.send = send;
    for(const id of ids || []) windows.close(id);
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'saved browser canvas methods cannot draw after their window closes', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const windows = GUI.app.window_manager;
  let ids;
  try {
    const opened = await client.evaluate(`
      const windows = jsl.inter.windows;
      const first = windows.openWindow('blank.html');
      const second = windows.openWindow('blank.html');
      await Promise.all([windows.open_windows[first].ready, windows.open_windows[second].ready]);
      const create = id => {
        const doc = windows.open_windows[id].context.document;
        const canvas = doc.createElement('canvas');
        canvas.id = 'draw-audit';
        doc.body.appendChild(canvas);
        return canvas.getContext('2d');
      };
      var audit_stale_canvas = create(first);
      var audit_live_canvas = create(second);
      audit_stale_canvas.fillStyle = '#ff0000';
      audit_stale_canvas.fillRect(0, 0, 1, 1);
      JSON.stringify([first, second]);
    `);
    GUI.eq(opened.success, true, opened.error);
    ids = JSON.parse(opened.value).map(String);
    const [closed_context, live_context] = ids.map(id =>
      windows.windows.get(id).iframe.contentDocument.getElementById('draw-audit').getContext('2d'));
    GUI.eq(closed_context.getImageData(0, 0, 1, 1).data.join(','), '255,0,0,255');
    let draw_calls = 0, style_writes = 0;
    const fill = closed_context.fillRect;
    closed_context.fillRect = function(...args) {
      draw_calls++;
      return fill.apply(this, args);
    };
    const style = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(closed_context), 'fillStyle');
    Object.defineProperty(closed_context, 'fillStyle', {
      get() { return style.get.call(this); },
      set(value) { style_writes++; style.set.call(this, value); }
    });
    const saved = await client.evaluate(`
      var audit_draw = audit_stale_canvas.fillRect;
      var audit_bound_draw = audit_draw.bind(audit_stale_canvas);
    `);
    GUI.eq(saved.success, true, saved.error);
    GUI.eq(windows.close(ids[0]), true);
    const pixels_after_close = closed_context.getImageData(0, 0, 5, 1).data.join(',');
    const rendered = await client.evaluate(`
      audit_stale_canvas.fillStyle = '#00ff00';
      audit_stale_canvas.fillRect(0, 0, 1, 1);
      audit_draw(1, 0, 1, 1);
      audit_bound_draw(2, 0, 1, 1);
      audit_draw.call(audit_stale_canvas, 3, 0, 1, 1);
      audit_draw.apply(audit_stale_canvas, [4, 0, 1, 1]);
      audit_live_canvas.fillStyle = '#00ff00';
      audit_live_canvas.fillRect(0, 0, 1, 1);
    `);
    GUI.eq(rendered.success, true, rendered.error);
    GUI.eq(draw_calls, 0);
    GUI.eq(style_writes, 0);
    GUI.eq(closed_context.getImageData(0, 0, 5, 1).data.join(','), pixels_after_close);
    GUI.eq(live_context.getImageData(0, 0, 1, 1).data.join(','), '0,255,0,255');
  } finally {
    for(const id of ids || []) windows.close(id);
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser bridge releases completed promise and idle callback handles', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const remote = client.remote;
  const window = remote.roots.window;
  const issued = new WeakSet();
  window.__jslab_audit_shared_promise = Promise.resolve(42);
  issued.add(window.__jslab_audit_shared_promise);
  window.__jslab_audit_make_promise = value => {
    const result = Promise.resolve(value);
    issued.add(result);
    return result;
  };
  try {
    const result = await client.evaluate(`
      const bridge = jsl.inter.execution.remote_ui;
      const original = window.__jslab_audit_shared_promise;
      const initial = original === window.__jslab_audit_shared_promise;
      const items = await jsl._Promise.all(Array.from({ length: 100 }, (_, i) => window.__jslab_audit_make_promise(i)));
      const ready = await original === 42 && original === window.__jslab_audit_shared_promise;
      const deadline = await new jsl._Promise(resolve => window.requestIdleCallback(resolve, { timeout: 1000 }));
      const remaining = deadline.timeRemaining();
      const valid_deadline = typeof deadline.didTimeout === 'boolean' && Number.isFinite(remaining) && remaining >= 0;
      JSON.stringify([initial, ready, items.at(-1), valid_deadline, bridge.promises.size, bridge.scheduled.size]);
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[true,true,99,true,0,0]');
    GUI.eq(remote.scheduled.size, 0);
    GUI.ok(![...remote.objects.values()].some(value => issued.has(value)), 'host promises released');
  } finally {
    delete window.__jslab_audit_shared_promise;
    delete window.__jslab_audit_make_promise;
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

tests.add('Chromium collection retires unreachable browser promises while an active chain settles', async assert => {
  try {
    const started = await gui_browser.evaluate(async () => {
      const app = jslab_web;
      await app.runtime._startWorkerDebugger();
      const client = app.worker_debugger;
      const window = client.remote.roots.window;
      window.__jslab_audit_never = () => new Promise(() => {});
      window.__jslab_audit_pending = new Promise(resolve => { window.__jslab_audit_settle = resolve; });
      return client.evaluate(`
        var audit_browser_chain = window.__jslab_audit_pending.then(value => value + 1);
        const create = window.__jslab_audit_never;
        for(let i = 0; i < 500; i++) void create();
        jsl.inter.execution.remote_ui.promises.size;
      `);
    });
    assert.ok(started.success, started.error);
    let remaining;
    for(let attempt = 0; attempt < 6 && remaining !== 1; attempt++) {
      await gui_browser.send('HeapProfiler.collectGarbage');
      const count = await gui_browser.evaluate(() => jslab_web.worker_debugger.evaluate('jsl.inter.execution.remote_ui.promises.size;'));
      assert.ok(count.success, count.error);
      remaining = count.value;
    }
    assert.equal(remaining, 1);
    const completed = await gui_browser.evaluate(() => {
      const client = jslab_web.worker_debugger;
      client.remote.roots.window.__jslab_audit_settle(42);
      return client.evaluate('JSON.stringify([await audit_browser_chain, jsl.inter.execution.remote_ui.promises.size]);');
    });
    assert.ok(completed.success, completed.error);
    assert.equal(completed.value, '[43,0]');
  } finally {
    await gui_browser.evaluate(() => {
      const app = jslab_web;
      const client = app.worker_debugger;
      const window = client?.remote?.roots.window;
      if(window) {
        delete window.__jslab_audit_never;
        delete window.__jslab_audit_pending;
        delete window.__jslab_audit_settle;
      }
      client?.dispose();
      app.worker_debugger = null;
    });
  }
}, { tags: ['gui', 'web', 'integration'], timeout_ms: 20000 });

tests.add('Chromium collection releases listeners on discarded event targets', async assert => {
  const first_event = gui_browser.events.length;
  try {
    await gui_browser.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    const started = await gui_browser.evaluate(async () => {
      const app = jslab_web;
      await app.runtime._startWorkerDebugger();
      const client = app.worker_debugger;
      const document = client.remote.roots.document;
      const node = document.createElement('div');
      node.id = 'listener-gc-audit';
      document.body.appendChild(node);
      return client.evaluate(`
        var audit_retained_event_calls = 0;
        const callback = () => audit_retained_event_calls++;
        document.getElementById('listener-gc-audit').addEventListener('audit-gc', callback);
        for(let i = 0; i < 500; i++) {
          new window.EventTarget().addEventListener('audit-gc', i ? () => i : callback);
        }
        true;
      `);
    });
    assert.ok(started.success, started.error);
    const attached = gui_browser.events.slice(first_event).find(event => event.method === 'Target.attachedToTarget' &&
      event.params.targetInfo.type === 'worker');
    assert.ok(attached, 'The browser debugger worker is attached to the test harness.');
    const worker_session = attached.params.sessionId;
    let counts;
    for(let attempt = 0; attempt < 8 && counts !== '1:1'; attempt++) {
      await gui_browser.send('HeapProfiler.collectGarbage', {}, 10000, worker_session);
      await gui_browser.send('HeapProfiler.collectGarbage');
      counts = await gui_browser.evaluate(async () => {
        const client = jslab_web.worker_debugger;
        const worker = await client.evaluate('jsl.inter.execution.remote_ui.listener_leases.size;');
        if(!worker.success) throw Error(worker.error);
        const host = [...client.remote.listeners].filter(entry => entry.type === 'audit-gc').length;
        return host + ':' + worker.value;
      });
    }
    assert.equal(counts, '1:1');
    const delivered = await gui_browser.evaluate(() => {
      const client = jslab_web.worker_debugger;
      const { document, window } = client.remote.roots;
      document.getElementById('listener-gc-audit').dispatchEvent(new window.Event('audit-gc'));
      return client.evaluate('audit_retained_event_calls;');
    });
    assert.ok(delivered.success, delivered.error);
    assert.equal(delivered.value, 1);
  } finally {
    try {
      await gui_browser.send('Target.setAutoAttach', { autoAttach: false, waitForDebuggerOnStart: false, flatten: true });
    } finally {
      await gui_browser.evaluate(() => {
        const app = jslab_web;
        const client = app.worker_debugger;
        client?.remote?.roots.document.getElementById('listener-gc-audit')?.remove();
        client?.dispose();
        app.worker_debugger = null;
      });
    }
  }
}, { tags: ['gui', 'web', 'integration'], timeout_ms: 20000 });

webTest(tests, 'browser bridge retires a discarded callback delivery without expiring a live proxy', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const remote = client.remote;
  const shared = { value: 42 };
  const discarded = { value: 0 };
  const window = remote.roots.window;
  window.__jslab_audit_shared_object = shared;
  try {
    const saved = await client.evaluate('var audit_saved_object = window.__jslab_audit_shared_object; audit_saved_object.value;');
    GUI.eq(saved.success, true, saved.error);
    GUI.eq(saved.value, 42);
    remote.send({ type: 'remote-callback', id: 'absent', receiver: remote.encode(discarded), args: [remote.encode(shared)] });
    const live = await client.evaluate('audit_saved_object === window.__jslab_audit_shared_object && audit_saved_object.value === 42;');
    GUI.eq(live.success, true, live.error);
    GUI.eq(live.value, true);
    GUI.ok([...remote.objects.values()].includes(shared), 'live object remains available');
    GUI.ok(![...remote.objects.values()].includes(discarded), 'discarded object delivery was released');
    GUI.eq(remote.ids.get(shared).leases.size, 1);
  } finally {
    delete window.__jslab_audit_shared_object;
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser DOM listener removal and automatic retirement release worker callbacks', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const remote = client.remote;
  const window = remote.roots.window;
  const controller = new AbortController();
  controller.signal.addEventListener('abort', event => event.stopImmediatePropagation());
  window.__jslab_audit_listener_controller = controller;
  try {
    const baseline = remote.listeners.size;
    const result = await client.evaluate(`
      var listenerAuditTarget = document.createElement('div');
      var listenerAuditCalls = [];
      var listenerAuditCallback = event => listenerAuditCalls.push(event.type);
      var listenerAuditAbort = window.__jslab_audit_listener_controller;
      const bridge = jsl.inter.execution.remote_ui;
      listenerAuditTarget.addEventListener('removed', listenerAuditCallback);
      listenerAuditTarget.dispatchEvent(new window.Event('removed'));
      listenerAuditTarget.removeEventListener('removed', listenerAuditCallback);
      listenerAuditTarget.addEventListener('once', listenerAuditCallback, { once: true });
      listenerAuditTarget.dispatchEvent(new window.Event('once'));
      listenerAuditTarget.dispatchEvent(new window.Event('once'));
      listenerAuditTarget.addEventListener('aborted', listenerAuditCallback, { signal: listenerAuditAbort.signal });
      listenerAuditAbort.abort();
      listenerAuditTarget.dispatchEvent(new window.Event('aborted'));
      await new jsl._Promise(resolve => setTimeout(resolve, 20));
      JSON.stringify([listenerAuditCalls, bridge.listener_leases.size]);
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[["removed","once"],0]');
    GUI.eq(remote.listeners.size, baseline);
  } finally {
    delete window.__jslab_audit_listener_controller;
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser listeners keep shared workspace promises bounded during event bursts', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const result = await client.evaluate(`
      const target = document.createElement('div');
      const bridge = jsl.inter.execution.remote_ui;
      const baseline = Object.keys(jsl.started_promises).length;
      let finish, calls = 0;
      const pending = new Promise(resolve => { finish = resolve; });
      const callback = () => { calls++; return pending; };
      target.addEventListener('sample', callback);
      let tracked;
      try {
        for(let i = 0; i < 100; i++) target.dispatchEvent(new window.Event('sample'));
        const deadline = Date.now() + 2000;
        while(calls < 100 && Date.now() < deadline) {
          await new jsl._Promise(resolve => setTimeout(resolve, 10));
        }
        tracked = Object.keys(jsl.started_promises).length - baseline;
      } finally {
        finish();
        target.removeEventListener('sample', callback);
      }
      await new jsl._Promise(resolve => setTimeout(resolve, 20));
      JSON.stringify({ calls, tracked, observers: bridge.callback_observers.size });
    `);
    GUI.eq(result.success, true, result.error);
    const state = JSON.parse(result.value);
    GUI.eq(state.calls, 100);
    GUI.ok(state.tracked <= 2, 'unexpected promise count ' + state.tracked);
    GUI.eq(state.observers, 0);
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'native browser handler properties preserve identity and release replaced callbacks', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const result = await client.evaluate(`
      const node = document.createElement('button');
      const bridge = jsl.inter.execution.remote_ui;
      let calls = 0;
      const first = () => { calls += 1; };
      const second = () => { calls += 10; };
      node.onclick = first;
      let identity = node.onclick === first;
      node.dispatchEvent(new window.MouseEvent('click'));
      node.onclick = second;
      identity = identity && node.onclick === second;
      node.dispatchEvent(new window.MouseEvent('click'));
      node.onclick = null;
      node.dispatchEvent(new window.MouseEvent('click'));
      await new jsl._Promise(resolve => setTimeout(resolve, 20));
      JSON.stringify([calls, identity, node.onclick, bridge.handler_callbacks.size]);
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[11,true,null,0]');
    GUI.eq(client.remote.handlers.size, 0);
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser window timers release callbacks and preserve the neighboring window on close', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const windows = GUI.app.window_manager;
  let ids;
  try {
    const opened = await client.evaluate(`
      const windows = jsl.inter.windows;
      const first = windows.openWindow('blank.html');
      const second = windows.openWindow('blank.html');
      await Promise.all([windows.open_windows[first].ready, windows.open_windows[second].ready]);
      var audit_old_timer_window = windows.open_windows[first].context;
      var audit_live_timer_window = windows.open_windows[second].context;
      const bridge = jsl.inter.execution.remote_ui;
      const baseline = bridge.callbacks.size;
      const marker = {};
      const timer_window = audit_old_timer_window;
      const timer_window_id = bridge.constructor.encodeLocal(timer_window).id;
      let same_argument = true, same_receiver = true, count = 0;
      await new jsl._Promise(resolve => {
        for(let i = 0; i < 500; i++) {
          timer_window.setTimeout(function(value) {
            same_argument &&= value === marker;
            same_receiver &&= bridge.constructor.encodeLocal(this).id === timer_window_id;
            if(++count === 500) resolve();
          }, 0, marker);
        }
      });
      var audit_stale_timer_calls = 0;
      audit_old_timer_window.setInterval(() => audit_stale_timer_calls++, 60000);
      JSON.stringify([first, second, count, same_argument, same_receiver, bridge.callbacks.size - baseline, bridge.scheduled.size]);
    `);
    GUI.eq(opened.success, true, opened.error);
    const [first, second, count, same_argument, same_receiver, callbacks, scheduled] = JSON.parse(opened.value);
    ids = [first, second].map(String);
    GUI.eq(count, 500);
    GUI.eq(callbacks, 0, 'generic callback count');
    GUI.eq(scheduled, 1, 'pending scheduler count');
    GUI.eq(same_argument, true, 'timer argument identity');
    GUI.eq(same_receiver, true, 'timer window reference');
    const first_window = windows.windows.get(ids[0]).iframe.contentWindow;
    GUI.eq(client.remote.scheduled.get(first_window)?.size, 1);
    GUI.eq(windows.close(ids[0]), true);
    GUI.eq(client.remote.scheduled.has(first_window), false);
    const result = await client.evaluate(`
      const win = audit_live_timer_window;
      win.clearInterval(win.setTimeout(() => audit_stale_timer_calls++, 100));
      const ticks = await new jsl._Promise(resolve => {
        let count = 0;
        const interval = win.setInterval(() => {
          if(++count !== 2) return;
          win.clearTimeout(interval);
          resolve(count);
        }, 5);
      });
      JSON.stringify([audit_stale_timer_calls, ticks, jsl.inter.execution.remote_ui.scheduled.size]);
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[0,2,0]');
    GUI.eq(client.remote.scheduled.size, 0);
  } finally {
    for(const id of ids || []) windows.close(id);
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser gamepad connection events reach the worker and stop after cleanup', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const window = client.remote.roots.window;
  const gamepad = { id: 'browser-audit-pad' };
  const fire = type => {
    const event = new window.Event(type);
    Object.defineProperty(event, 'gamepad', { value: gamepad });
    window.dispatchEvent(event);
  };
  try {
    const setup = await client.evaluate(`
      var gamepad_audit_events = [];
      onGamepadConnected(event => gamepad_audit_events.push([event.type, event.gamepad.id]));
      onGamepadDisconnected(event => gamepad_audit_events.push([event.type, event.gamepad.id]));
    `);
    GUI.eq(setup.success, true, setup.error);
    fire('gamepadconnected');
    fire('gamepaddisconnected');
    const delivered = await client.evaluate('JSON.stringify(gamepad_audit_events);');
    GUI.eq(delivered.success, true, delivered.error);
    GUI.eq(delivered.value, '[["gamepadconnected","browser-audit-pad"],["gamepaddisconnected","browser-audit-pad"]]');
    const cleanup = await client.evaluate('await jsl.doCleanup();');
    GUI.eq(cleanup.success, true, cleanup.error);
    fire('gamepadconnected');
    const retired = await client.evaluate('gamepad_audit_events.length;');
    GUI.eq(retired.success, true, retired.error);
    GUI.eq(retired.value, 2);
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser gamepad polling resumes after reconnect and stops on close', async () => {
  const app = GUI.app;
  const client = await app.runtime._startWorkerDebugger();
  const original = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
  let reads = 0, selected = 0, other = 0;
  const pads = [
    { id: 'other-pad', connected: true, get axes() { other++; return []; }, buttons: [] },
    { id: 'polling-test-pad', connected: false, axes: [], buttons: [] },
    { id: 'polling-test-pad', connected: true, index: 2, get axes() { selected++; return [0.25]; }, buttons: [] }
  ];
  const connected_pad = pads[2];
  const fireConnect = () => {
    const window = client.remote.roots.window;
    const event = new window.Event('gamepadconnected');
    Object.defineProperty(event, 'gamepad', { value: connected_pad });
    window.dispatchEvent(event);
  };
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => { reads++; return pads; } });
  try {
    const setup = await client.evaluate(`
      var polling_test_pad = getGamepad('polling-test-pad', 10);
      polling_test_pad.setOnDisconnect(() => { disp('test gamepad disconnected'); });
      polling_test_pad.active;
    `);
    GUI.eq(setup.success, true, setup.error);
    GUI.eq(setup.value, true);
    await GUI.wait(() => selected >= 3, 'matching gamepad samples');
    GUI.eq(other, 0, 'unrelated gamepad was not serialized');
    pads[2] = null;
    await GUI.wait(() => GUI.q('#command-window-messages').textContent.includes('test gamepad disconnected'),
      'gamepad disconnect reaches the worker');
    const atDisconnect = reads;
    await new Promise(resolve => setTimeout(resolve, 60));
    GUI.eq(reads, atDisconnect, 'disconnected gamepad stopped polling');
    pads[2] = connected_pad;
    const beforeReconnect = selected;
    fireConnect();
    await GUI.wait(() => selected >= beforeReconnect + 3, 'gamepad polls after reconnect');
    const stopped = await client.evaluate('var last_axis = polling_test_pad.data.axes[0]; polling_test_pad.close(); last_axis;');
    GUI.eq(stopped.success, true, stopped.error);
    GUI.eq(stopped.value, 0.25);
    const atClose = reads;
    fireConnect();
    await new Promise(resolve => setTimeout(resolve, 60));
    GUI.eq(reads, atClose, 'closed gamepad stays stopped after another connection event');
    const listed = await client.evaluate('getGamepads().length;');
    GUI.eq(listed.success, true, listed.error);
    GUI.eq(listed.value, 3);
    GUI.eq(other, 1, 'full enumeration still reads all devices');
  } finally {
    client.dispose();
    if(app.worker_debugger === client) app.worker_debugger = null;
    if(original) Object.defineProperty(navigator, 'getGamepads', original);
    else delete navigator.getGamepads;
  }
});

webTest(tests, 'browser scheduler counts frame and idle requests once and clears timer aliases', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    const result = await client.evaluate(`
      const snapshot = () => [
        jsl.started_timeouts.size, jsl.started_intervals.size, jsl.started_animation_frames.size,
        jsl.started_idle_callbacks.size, jsl.started_immediates.size
      ];
      const initial = snapshot();
      const delta = () => snapshot().map((count, index) => count - initial[index]);
      let cancelled = 0;
      const callback = () => cancelled++;
      const timeout = setTimeout(callback, 50);
      const interval = setInterval(callback, 50);
      const frame = requestAnimationFrame(callback);
      const idle = requestIdleCallback(callback);
      const immediate = setImmediate(callback);
      const scheduled = delta();
      clearInterval(String(timeout));
      clearTimeout(interval);
      cancelAnimationFrame(frame);
      cancelIdleCallback(idle);
      clearImmediate(immediate);
      const cleared = delta();
      await new jsl._Promise(resolve => jsl._setTimeout(resolve, 75));
      const deadline = await new jsl._Promise(resolve => requestIdleCallback(resolve));
      const frame_time = await new jsl._Promise(resolve => requestAnimationFrame(resolve));
      const arg = await new jsl._Promise(resolve => setImmediate(resolve, 42));
      JSON.stringify([scheduled, cleared, delta(), cancelled, deadline.timeRemaining(), Number.isFinite(frame_time), arg]);
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[[1,1,1,1,1],[0,0,0,0,0],[0,0,0,0,0],0,5,true,42]');
    const retired = await client.evaluate(`
      let fired = 0;
      const delay = { valueOf() { jsl.inter.execution.clearWorkspaceResources(); return 5; } };
      const retired_interval = setInterval(() => { fired++; }, delay);
      let after_registration;
      try {
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 25));
        after_registration = JSON.stringify([fired, jsl.started_intervals.size]);
      } finally {
        clearInterval(retired_interval);
      }
      after_registration;
    `);
    GUI.eq(retired.success, true, retired.error);
    GUI.eq(retired.value, '[0,0]');
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'unified workspace survives debugging and browser function edits affect future calls only', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    GUI.eq(GUI.app.sandbox_api.handshake().runtime, 'sandbox-worker');
    const original = 'var initialized_once = 1;\nfunction webEdit(value) { return value + 1; }';
    const edited = 'var initialized_once = 999;\nfunction webEdit(value) { return value + 20; }';
    await client.evaluate(original, { path: '/workspace/live-edit.jsl' });
    const pending = client.evaluate('function hold() { let own_local = 42; debugger; return webEdit(own_local); } hold();');
    pending.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'edit pause');
    const source_counts = 'JSON.stringify([jsl.inter.eval.debug_sources.size, jsl.inter.eval.source_urls.size])';
    const before_preview = await client.evaluatePaused(source_counts);
    GUI.eq(before_preview.value?.type, 'string');
    GUI.eq((await client.updateScript('/workspace/live-edit.jsl', edited, { dry_run: true })).status, 'Validated');
    GUI.eq((await client.evaluatePaused(source_counts)).preview, before_preview.preview);
    GUI.eq((await client.evaluatePaused('webEdit(1)')).preview, '2');
    const invalid = await client.updateScript('/workspace/live-edit.jsl', 'function invalid(');
    GUI.eq(invalid.success, false);
    GUI.eq((await client.updateScript('/workspace/live-edit.jsl', edited)).applied, true);
    GUI.eq((await client.evaluatePaused('own_local')).preview, '42');
    GUI.eq((await client.evaluatePaused('initialized_once')).preview, '1');
    await client.resume();
    GUI.eq((await pending).value, 62);
    GUI.eq((await GUI.app.sandbox_api.evaluate('webEdit(2)')).value, 22);
    const scheduled = client.evaluate('await new Promise(resolve => { setTimeout(function workerScheduled() { debugger; resolve(7); }, 10); });');
    scheduled.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'async scheduling pause');
    GUI.ok(client.last_state.async_stack.some(entry => entry.frames.length));
    await client.resume();
    GUI.eq((await scheduled).value, 7);
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTestWithCommandErrors(tests, 'browser child workers pause independently expose locals and return results to the shared workspace', [
  // The child callback throws and the parent rejects its awaited promise with the same error.
  /^TypeError: child callback failure\n  at eval \(\/workspace\/error-child\.jsl:2:9\)/,
  /^TypeError: child callback failure\n  at eval \(\/workspace\/error-child\.jsl:2:9\)/
], async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  try {
    const pending = root.evaluate('var child = new Worker("/workspace/debug-child.jsl", { name: "debug child" }); var child_answer = await new Promise((resolve, reject) => { child.onerror = event => reject(Error(event.message)); child.onmessage = event => resolve(event.data); child.postMessage(21); }); child_answer;', { files: {
      '/workspace/debug-child.jsl': 'self.onmessage = function childHandler(event) { let worker_local = event.data; debugger; postMessage(worker_local * 2); };'
    } });
    pending.catch(() => {});
    try {
      await GUI.wait(() => root.targets.size === 1 && root.selectedClient().state === 'paused', 'child worker pause');
    } catch(error) {
      throw Error(error.message + ' ' + JSON.stringify({ result: root.last_result, targets: [...root.targets].map(([id, target]) => ({ id, state: target.state, last: target.last_state })) }));
    }
    const child = root.selectedClient();
    GUI.ok(child !== root);
    GUI.eq((await child.evaluatePaused('worker_local')).preview, '21');
    GUI.eq((await child.evaluatePaused('worker_local = 22')).preview, '22');
    const doc = await GUI.debuggerPane();
    GUI.click('#debugger-menu-toggle', doc);
    await GUI.wait(() => GUI.visible('#debugger-menu', doc), 'Debugger options popup');
    const select = GUI.q('#debugger-targets', doc);
    GUI.ok(select.options.length >= 2);
    const selectedChild = root.selected_target;
    GUI.input('#debugger-targets', '', doc, 'change');
    await GUI.wait(() => root.selected_target === null, 'main target selection');
    GUI.eq(select.disabled, false);
    await new Promise(resolve => setTimeout(resolve, 0));
    GUI.input('#debugger-targets', selectedChild, doc, 'change');
    await GUI.wait(() => root.selected_target === selectedChild, 'child target selection');
    await root.resumeTargets();
    GUI.eq((await pending).value, 44);
    GUI.eq((await GUI.app.sandbox_api.evaluate('child_answer')).value, 44);
    await root.evaluate('child.terminate();');
    await GUI.wait(() => root.targets.size === 0, 'child termination');
    const failed = await root.evaluate('var failed_child = new Worker("/workspace/error-child.jsl"); await new Promise((resolve, reject) => { failed_child.onerror = event => reject(event.error); failed_child.postMessage(1); });', { files: {
      '/workspace/error-child.jsl': 'self.onmessage = function() {\n  throw new TypeError("child callback failure");\n};'
    } });
    GUI.eq(failed.success, false);
    GUI.eq(failed.error_details.name, 'TypeError');
    GUI.eq(failed.error_details.location.path, '/workspace/error-child.jsl');
    GUI.eq(failed.error_details.location.line, 2);
  } finally {
    root.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'browser child worker startup queues message snapshots and a later transport failure reaches the parent', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  try {
    const reply = await root.evaluate(`
      var child = new Worker('/workspace/worker-lifecycle.jsl');
      var workerFailure = new Promise(resolve => { child.onerror = event => resolve(event.message); });
      var received = new Promise(resolve => { child.onmessage = event => resolve(event.data); });
      var cloneError;
      try { child.postMessage(() => {}); } catch(error) { cloneError = error.name; }
      var payload = { value: 21 };
      child.postMessage(payload);
      payload.value = 99;
      JSON.stringify([cloneError, await received]);
    `, { files: {
      '/workspace/worker-lifecycle.jsl': 'self.onmessage = event => postMessage(event.data.value);'
    } });
    GUI.eq(reply.value, '["DataCloneError",21]');
    const child = [...root.targets.values()][0];
    const waiting = root.evaluate('await workerFailure');
    child.worker.dispatchEvent(new ErrorEvent('error', { message: 'Expected child transport failure' }));
    GUI.eq((await waiting).value, 'Expected child transport failure');
    GUI.eq(root.targets.size, 0);
    GUI.eq((await root.evaluate('jsl.inter.execution.workers.size;')).value, 0);
    GUI.eq((await root.evaluate(`
      var rejectedPost;
      try { child.postMessage(1); } catch(error) { rejectedPost = error.message; }
      rejectedPost;
    `)).value, 'Child worker has been terminated.');
  } finally {
    root.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser child worker self-close delivers its final message before retiring', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  try {
    const result = await root.evaluate(`
      var child = new Worker('/workspace/closing-worker.jsl');
      var notices = [];
      await new Promise(resolve => {
        child.onmessage = event => notices.push(event.data);
        child.onerror = event => { notices.push(event.message); resolve(); };
        child.onclose = () => { notices.push('closed'); resolve(); };
        child.postMessage(12);
      });
      JSON.stringify([notices, jsl.inter.execution.workers.size]);
    `, { files: {
      '/workspace/closing-worker.jsl': 'self.onmessage = event => { postMessage(event.data); self.close(); };'
    } });
    GUI.eq(result.value, '[[12,"closed"],0]');
    GUI.eq(root.targets.size, 0);
  } finally {
    root.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser child workers transfer MessagePorts in both directions', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  try {
    const result = await root.evaluate(`
      const child = new Worker('/workspace/transfer-worker.jsl');
      const input = new MessageChannel();
      const echoed = new Promise(resolve => {
        input.port1.onmessage = event => {
          input.port1.close();
          resolve(event.data);
        };
      });
      const returned = new Promise((resolve, reject) => {
        child.onerror = event => reject(Error(event.message));
        child.onmessage = event => {
          const port = event.ports[0];
          if(!port || event.data.port !== port) {
            reject(Error('The forwarded message did not include its transferred port.'));
            return;
          }
          port.onmessage = reply => { port.close(); resolve(reply.data); };
          port.postMessage(21);
        };
      });
      child.postMessage(7, { transfer: [input.port2] });
      const values = await Promise.all([echoed, returned]);
      child.terminate();
      JSON.stringify(values);
    `, { files: {
      '/workspace/transfer-worker.jsl': `self.onmessage = event => {
        const input = event.ports[0];
        input.postMessage(event.data + 1);
        input.close();
        const output = new MessageChannel();
        output.port1.onmessage = reply => {
          output.port1.postMessage(reply.data * 2);
          output.port1.close();
        };
        postMessage({ port: output.port2 }, { transfer: [output.port2] });
      };`
    } });
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[8,42]');
    await GUI.wait(() => root.targets.size === 0, 'transfer worker released');
  } finally {
    root.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser child worker request decoding failure rejects the caller and retires the target', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  try {
    const result = await root.evaluate(`
      const child = new Worker('/workspace/receiver-failure.jsl');
      const failure = await new Promise(resolve => {
        child.onerror = event => resolve(event.message);
        child.postMessage('decode');
      });
      let post_error;
      try { child.postMessage(1); } catch(error) { post_error = error.message; }
      JSON.stringify([failure, post_error]);
    `, { files: {
      '/workspace/receiver-failure.jsl': "self.onmessage = () => dispatchEvent(new MessageEvent('messageerror'));"
    } });
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '["Could not deserialize a debugger request in the worker.","Child worker has been terminated."]');
    GUI.eq(root.targets.size, 0);
    GUI.eq((await root.evaluate('42')).value, 42);
  } finally {
    root.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser child worker closure settles running and queued parallel jobs', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  try {
    const result = await root.evaluate(`
      const pool = jsl.inter.parallel;
      const setup = { async initialize() {
        await Promise.resolve();
        this.increment = 2;
        this.factor = 5;
      } };
      class Work {

        /**
         * Scales a value using the worker's setup.
         * @param {number} number Input value.
         * @returns {number} Scaled value with offset.
         */
        static transform(number) { return number * self.factor + self.increment; }
      }
      const [first] = await pool.parfor(1, 1, 1, 128, {}, setup.initialize, Work.transform);
      if(pool.worker_pool.length !== 1) throw Error('One iteration started extra workers.');
      pool.terminate();
      pool.init(1);
      const closing = pool.run({}, '', [], () => self.close()).catch(error => error.message);
      const queued = pool.run({}, '', [], () => 10).catch(error => error.message);
      const outcomes = await Promise.all([closing, queued]);
      JSON.stringify([first, ...outcomes]);
    `);
    GUI.eq(result.value,
      '[7,"Parallel worker closed before completing its task.","Parallel worker closed before completing its task."]');
    GUI.eq(root.targets.size, 0);
  } finally {
    root.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser failed parallel range retires its stalled child worker', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  try {
    const result = await root.evaluate(`
      await (async () => {
        const pool = jsl.inter.parallel;
        pool.init(2);
        try {
          const deadline = Date.now() + 10000;
          while(pool.worker_pool.some(worker => !worker.pool_ready) && Date.now() < deadline) await waitMSeconds(10);
          if(pool.worker_pool.filter(worker => worker.pool_ready).length !== 2) throw Error('Worker startup timed out.');
          const failed = pool.parfor(0, 1, 1, 2, {}, null, async value => {
            if(value === 0) throw Error('range fixture failure');
            return new Promise(() => {});
          }).catch(error => error.message);
          const unrelated = pool.run({}, null, [6], value => value * 7);
          return JSON.stringify([await failed, await unrelated, pool.worker_pool.length]);
        } finally {
          pool.terminate();
        }
      })();
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value.includes('range fixture failure'), true);
    GUI.eq(JSON.stringify(JSON.parse(result.value).slice(1)), '[42,1]');
    await GUI.wait(() => root.targets.size === 0, 'worker cleanup');
  } finally {
    root.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'browser workspace clear retires active and queued parallel work before a new job', async () => {
  const app = GUI.app;
  const root = await app.runtime._startWorkerDebugger();
  try {
    const stopped = await root.evaluate(`
      await (async () => {
        const pool = jsl.inter.parallel;
        pool.init(1);
        const deadline = Date.now() + 8000;
        while(!pool.worker_pool[0]?.pool_ready && Date.now() < deadline) await waitMSeconds(10);
        if(!pool.worker_pool[0]?.pool_ready) throw Error('Parallel worker did not become ready');
        const range = pool.parfor(0, 3, 1, 2, {}, null, () => new Promise(() => {}));
        const completion = range.then(() => 'completed', error => error.message);
        if(!pool.worker_pool[0].task || pool._queuedTaskCount() !== 1) throw Error('Expected active and queued work');
        jsl.clear();
        return JSON.stringify([await completion, pool.worker_pool.length, pool._queuedTaskCount()]);
      })();
    `);
    GUI.eq(stopped.success, true, stopped.error);
    GUI.eq(stopped.value, '["Parallel worker pool terminated.",0,0]');
    await GUI.wait(() => root.targets.size === 0, 'cleared parallel worker detaches');

    const restarted = await root.evaluate(`
      await (async () => {
        const pool = jsl.inter.parallel;
        try { return await pool.run({}, null, [6], value => value * 7); }
        finally { pool.terminate(); }
      })();
    `);
    GUI.eq(restarted.success, true, restarted.error);
    GUI.eq(restarted.value, 42);
    await GUI.wait(() => root.targets.size === 0, 'replacement parallel worker detaches');
  } finally {
    root.dispose();
    app.worker_debugger = null;
  }
});

webTest(tests, 'an old browser debugger startup cannot overwrite its replacement state', async () => {
  const app = GUI.app;
  app.worker_debugger?.dispose();
  app.worker_debugger = null;
  const previous = app.runtime._startWorkerDebugger().catch(error => error.message);
  const discarded = app.worker_debugger;
  discarded.dispose();
  const replacement = app.runtime._startWorkerDebugger();
  try {
    GUI.ok((await previous).includes('reset before initialization'));
    GUI.ok(['starting', 'idle'].includes(app.worker_debug_state.state));
    const current = await replacement;
    discarded._state('unavailable');
    GUI.eq(app.worker_debugger, current);
    GUI.eq(app.worker_debug_state.state, 'idle');
    GUI.eq((await current.evaluate('6 * 7')).value, 42);
  } finally {
    await replacement.catch(() => {});
    app.worker_debugger?.dispose();
    app.worker_debugger = null;
  }
});

webTest(tests, 'browser workers report results and uninspectable errors after setup shadows messaging', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  try {
    const result = await root.evaluate(`
      await (async () => {
        const pool = jsl.inter.parallel;
        pool.init(1, { postMessage: null });
        try {
          const pooled = await pool.run({}, null, [20], value => value + 1);
          const pool_error = await pool.run({}, null, [], () => {
            throw { get stack() { throw Error('cannot inspect stack'); } };
          }).catch(error => error.message);
          const isolated = await runInterruptible(() => { self.postMessage = null; return 21; }, [], { timeout_ms: 5000 });
          const isolated_error = await runInterruptible(() => {
            self.postMessage = null;
            throw { get message() { throw Error('cannot inspect message'); } };
          }, [], { timeout_ms: 5000 }).catch(error => error.message);
          return JSON.stringify([pooled, pool_error, isolated, isolated_error]);
        } finally {
          pool.terminate();
        }
      })();
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[21,"An uninspectable value was thrown.",21,"An uninspectable value was thrown."]');
    await GUI.wait(() => root.targets.size === 0, 'worker cleanup');
  } finally {
    root.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTestWithCommandErrors(tests, 'isolated browser native jobs preserve the parent workspace on hard cancellation', [
  /^TypeError: isolated failure\n  at eval \(blob:/
], async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  const previous_log = root.callbacks.log;
  let entered_native = false;
  root.callbacks.log = message => {
    if(message.message === 'native-work-entered') {
      entered_native = true;
    }
    previous_log?.(message);
  };
  try {
    let result = await root.evaluate('var isolated_parent = 42; const work = { async twice(values) { return Array.from(values, value => value * 2); } }; JSON.stringify(await runInterruptible(work.twice, [[1, 2, 3]]));');
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[2,4,6]');
    const bytes = [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 7, 8, 1, 4, 115, 112, 105, 110, 0, 0, 10, 9, 1, 7, 0, 3, 64, 12, 0, 11, 11];
    const pending = root.evaluate('await runInterruptible(bytes => { const spin = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(bytes))).exports.spin; disp("native-work-entered"); spin(); }, [' + JSON.stringify(bytes) + ']);');
    pending.catch(() => {});
    await GUI.wait(() => entered_native, 'isolated runtime entering native work');
    root.interrupt();
    GUI.eq((await pending).interrupted, true);
    await GUI.wait(() => root.targets.size === 0, 'native target released');
    GUI.eq((await root.evaluate('isolated_parent')).value, 42);
    result = await root.evaluate('await runInterruptible(() => { throw new TypeError("isolated failure"); });');
    GUI.eq(result.success, false);
    GUI.ok(result.error.includes('isolated failure'));
  } finally {
    root.callbacks.log = previous_log;
    root.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'interrupted saved isolated jobs settle without resuming earlier browser observers', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  const previous_log = root.callbacks.log;
  let entered = false;
  root.callbacks.log = message => {
    if(message.message === 'saved-job-entered') entered = true;
    previous_log?.(message);
  };
  try {
    const setup = await root.evaluate(`
      var saved_browser_job = runInterruptible(() => {
        disp('saved-job-entered');
        return new Promise(() => {});
      });
      var earlier_browser_observer_ran = false;
      void (async () => {
        try { await saved_browser_job; } catch(error) {}
        earlier_browser_observer_ran = true;
      })();
      void 0;
    `);
    GUI.eq(setup.success, true, setup.error);
    await GUI.wait(() => entered, 'saved isolated job startup');
    root.interrupt();
    await GUI.wait(() => root.state === 'idle' && root.targets.size === 0, 'saved isolated job cleanup');
    const result = await root.evaluate(`
      const browser_job_status = await jsl._Promise.race([
        saved_browser_job.then(() => 'fulfilled', error => error.name),
        new jsl._Promise(resolve => jsl._setTimeout(() => resolve('timeout'), 1000))
      ]);
      JSON.stringify([browser_job_status, earlier_browser_observer_ran]);
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '["AbortError",false]');
  } finally {
    root.callbacks.log = previous_log;
    root.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'isolated browser jobs snapshot inputs and reject if their worker closes', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const root = GUI.app.worker_debugger;
  try {
    const result = await root.evaluate(`
      const input = { value: 4 };
      const pending = runInterruptible(data => data.value, [input]);
      input.value = 99;
      const value = await pending;
      const controller = new AbortController();
      const aborted = await runInterruptible(data => data.value, [{
        get value() { controller.abort(); return 5; }
      }], { signal: controller.signal }).catch(error => error.name);
      const closed = await runInterruptible(() => self.close(), [], { timeout_ms: 5000 }).catch(error => error.message);
      const actual = await runInterruptible(async () => {
        self.fixture_invocations = (self.fixture_invocations || 0) + 1;
        self.postMessage({ type: 'task-ready' });
        self.postMessage({ type: 'task-result', success: true, value: 999 });
        await waitMSeconds(30);
        return self.fixture_invocations;
      }, [], { timeout_ms: 5000 });
      JSON.stringify([value, aborted, closed, actual]);
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(result.value, '[4,"AbortError","Isolated worker closed before completing its task.",1]');
    await GUI.wait(() => root.targets.size === 0, 'isolated workers released');
  } finally {
    root.dispose();
    GUI.app.worker_debugger = null;
  }
});

webTest(tests, 'worker failure rejects its pending operation and marks the debugger unavailable', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const debuggerClient = GUI.app.worker_debugger;
  try {
    const pending = debuggerClient.evaluate('await waitSeconds(60);');
    const failed = pending.catch(error => error.message);
    debuggerClient.worker.dispatchEvent(new ErrorEvent('error', { message: 'Expected worker failure' }));
    GUI.eq(await failed, 'Expected worker failure');
    GUI.eq(debuggerClient.state, 'unavailable');
  } finally {
    debuggerClient.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'existing Workspace and inspector follow selected paused locals and reject stale edits', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  const originalPrompt = GUI.app.openInspectorInputDialog;
  try {
    const pending = client.evaluate('var globalSaved = 90; var getterCalls = 0; function parentInspector() { let callerLocal = 12; return childInspector(); } function childInspector() { let ownLocal = 1; const data = {answer:42, get unsafe(){getterCalls++;return 9;}}; debugger; return ownLocal; } parentInspector();');
    pending.catch(() => {});
    await GUI.wait(() => client.state === 'paused');
    await GUI.wait(() => GUI.app.workspace_state.some(row => row[0] === 'ownLocal' && row[2] === '1'), 'Workspace local');
    await GUI.app.runtime._evaluateCommand('inspectVariable("data")');
    const inspector = [...document.querySelectorAll('.jslab-inspector')].at(-1);
    GUI.ok(inspector.textContent.includes('answer'));
    GUI.ok(inspector.textContent.includes('42'));
    GUI.eq((await client.evaluatePaused('getterCalls')).preview, '0');
    const cell = inspector.querySelector('.jslab-inspector-cell-editable');
    GUI.ok(cell);
    GUI.app.openInspectorInputDialog = async () => ({values: ['43']});
    await GUI.app.editInspectorCell(cell);
    GUI.eq((await client.evaluatePaused('data.answer')).preview, '43');
    const parent = client.frames.findIndex(frame => frame.name.includes('parentInspector'));
    await GUI.app.runtime._debugCommand('select_debug_frame', { frame_index: parent });
    GUI.ok(GUI.app.workspace_state.some(row => row[0] === 'callerLocal' && row[2] === '12'));
    let stale = false;
    try {
      await GUI.app.editInspectorCell(cell);
    } catch(error) {
      stale = true;
    }
    GUI.eq(stale, true);
    await GUI.app.runtime._debugCommand('select_debug_frame', { frame_index: 0 });
    await GUI.app.runtime._evaluateCommand('ownLocal = 7');
    GUI.ok(GUI.app.workspace_state.some(row => row[0] === 'ownLocal' && row[2] === '7'));
    await client.resume();
    GUI.eq((await pending).value, 7);
    GUI.ok(GUI.app.workspace_state.some(row => row[0] === 'globalSaved'));
    GUI.eq(GUI.app.workspace_state.some(row => row[0] === 'ownLocal'), false);
  } finally {
    GUI.app.openInspectorInputDialog = originalPrompt;
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'web breakpoint gutter appears left of line numbers only while this script has breakpoints', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    await client.clearBreakpoints();
    const path = '/workspace/compact-breakpoints.jsl';
    GUI.app.fs.writeTextFileSync(path, 'var compact_value = 1;\ncompact_value++;\ncompact_value;');
    const frame = await GUI.editor();
    await frame.__JSLAB_WEB_EDITOR__.openFile(path, 0, 0);
    const wrapper = [...frame.document.querySelectorAll('.CodeMirror')].find(node => frame.getComputedStyle(node).display !== 'none');
    const editor = wrapper.CodeMirror;
    GUI.eq(editor.getOption('gutters').includes('jslab-breakpoints'), false);
    const original = wrapper.querySelector('.CodeMirror-gutters').getBoundingClientRect().width;
    frame.CodeMirror.signal(editor, 'gutterClick', editor, 1, 'CodeMirror-linenumbers', {});
    await GUI.wait(() => editor.getOption('gutters')[0] === 'jslab-breakpoints', 'first breakpoint gutter');
    const marker = editor.lineInfo(1).gutterMarkers['jslab-breakpoints'];
    GUI.eq(marker.textContent, '');
    GUI.ok(marker.getBoundingClientRect().left < wrapper.querySelector('.CodeMirror-linenumber').getBoundingClientRect().left);
    const width = wrapper.querySelector('.CodeMirror-gutters').getBoundingClientRect().width;
    GUI.ok(width > original && width <= original + 15);
    frame.CodeMirror.signal(editor, 'gutterClick', editor, 1, 'jslab-breakpoints', {});
    await GUI.wait(() => !editor.getOption('gutters').includes('jslab-breakpoints'), 'last breakpoint removed');
    GUI.eq(wrapper.querySelector('.CodeMirror-gutters').getBoundingClientRect().width, original);
  } finally {
    await client.clearBreakpoints();
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'debugger example walkthrough edits selected locals and produces the documented result', async code => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    await client.clearBreakpoints();
    const doc = await GUI.debuggerPane();
    GUI.app.fs.writeTextFileSync('/workspace/exampleDebugger.jsl', code);
    const pending = client.evaluate(code, {path: '/workspace/exampleDebugger.jsl'});
    pending.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'example debugger statement');
    GUI.ok([...GUI.q('#debugger-frames', doc).options].every(option => Number(option.title.match(/:(\d+)$/)?.[1]) <= code.split('\n').length), 'generated wrapper frames must stay hidden');
    GUI.ok(GUI.app.workspace_state.some(row => row[0] === 'local_value' && row[2] === '6'));
    await GUI.app.runtime._evaluateCommand('inspectVariable("details")');
    GUI.ok([...document.querySelectorAll('.jslab-inspector')].at(-1).textContent.includes('squared'));
    await GUI.app.runtime._evaluateCommand('local_value = 10');
    const caller = client.frames.findIndex(frame => frame.name.includes('debugWorkflow'));
    GUI.ok(caller >= 0);
    GUI.input('#debugger-frames', String(caller), doc, 'change');
    await GUI.wait(() => client.frame_index === caller, 'example caller selected');
    GUI.ok(GUI.app.workspace_state.some(row => row[0] === 'offset' && row[2] === '5'));
    await GUI.app.runtime._evaluateCommand('offset = 100');
    GUI.hideDebugger();
    const reopened = await GUI.debuggerPane();
    GUI.eq(client.frame_index, caller);
    const child = client.frames.findIndex(frame => frame.name.includes('debugCalculation'));
    GUI.input('#debugger-frames', String(child), reopened, 'change');
    await GUI.wait(() => client.frame_index === child, 'example calculation selected');
    await new Promise(resolve => setTimeout(resolve, 0));
    GUI.click('#run-menu', (await GUI.editor()).document);
    GUI.eq((await pending).success, true);
    GUI.eq((await client.evaluate('debug_result')).value, 119);
    const baseline = client.evaluate(code, {path: '/workspace/exampleDebugger.jsl'});
    baseline.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'unmodified example');
    await client.resume();
    GUI.eq((await baseline).success, true);
    GUI.eq((await client.evaluate('debug_result')).value, 20);
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
    GUI.hideDebugger();
  }
  return true;
}, require('fs').readFileSync(require('path').join(__dirname, '../../../examples/exampleDebugger.jsl'), 'utf8'));

webTest(tests, 'Editor opens the call stack and Ctrl+C preserves selected text before stopping execution', async () => {
  await GUI.app.runtime._startWorkerDebugger();
  const client = GUI.app.worker_debugger;
  try {
    await client.clearBreakpoints();
    const frame = await GUI.editor();
    const doc = frame.document;
    const editor = [...doc.querySelectorAll('.CodeMirror')].find(node => frame.getComputedStyle(node).display !== 'none').CodeMirror;
    const pending = client.evaluate('var toolbar_saved = 42; function holdToolbar() { debugger; while(true) {} } holdToolbar();');
    pending.catch(() => {});
    await GUI.wait(() => client.state === 'paused');
    GUI.click('#editor-debugger-open', doc);
    await GUI.wait(() => !doc.getElementById('editor-debugger-pane').hidden, 'Editor debugger pane');
    const debugDoc = await GUI.debuggerPane();
    GUI.eq(debugDoc.querySelector('[data-debug-action="continue"]'), null);
    editor.setSelection({line: 0, ch: 0}, {line: 0, ch: 1});
    const copied = GUI.key(doc, 'c', {ctrlKey: true});
    GUI.eq(copied.defaultPrevented, false);
    GUI.eq(client.state, 'paused');
    editor.setSelection({line: 0, ch: 0});
    frame.getSelection().removeAllRanges();
    const interrupted = GUI.key(doc, 'c', {ctrlKey: true});
    GUI.eq(interrupted.defaultPrevented, true);
    GUI.eq((await pending).interrupted, true);
    GUI.eq((await client.evaluate('toolbar_saved')).value, 42);
    GUI.eq(doc.querySelector('#editor-debugger-actions').hidden, true);
    GUI.eq(doc.querySelector('#run-menu str').getAttribute('sid'), '14');
  } finally {
    client.dispose();
    GUI.app.worker_debugger = null;
  }
  return true;
});

webTest(tests, 'Editor debugger split uses the standard resizer and preserves its saved height', async () => {
  const doc = await GUI.debuggerPane();
  const api = doc.defaultView.__JSLAB_WEB_EDITOR__;
  const pane = api.debuggerPane;
  const old = pane.split.cells_size[0];
  const rect = pane.resizer.getBoundingClientRect();
  pane.resizer.dispatchEvent(new doc.defaultView.MouseEvent('mousedown', {clientX: rect.left + 5, clientY: rect.top + 5, bubbles: true, cancelable: true}));
  doc.dispatchEvent(new doc.defaultView.MouseEvent('mousemove', {clientX: rect.left + 5, clientY: rect.top - 40, bubbles: true}));
  doc.dispatchEvent(new doc.defaultView.MouseEvent('mouseup', {bubbles: true}));
  GUI.ok(pane.split.cells_size[0] < old);
  const saved = JSON.parse(doc.defaultView.localStorage.getItem('jslab-web:panel-editor-debugger'));
  GUI.eq(saved[0], pane.split.cells_size[0]);
  GUI.click('#editor-debugger-close', doc);
  GUI.eq(pane.visible, false);
  GUI.eq(pane.code.style.height, '100%');
  GUI.click('#editor-debugger-open', doc);
  await GUI.wait(() => pane.visible, 'pane reopened');
  GUI.ok(Math.abs(parseFloat(pane.code.style.height) - saved[0]) < .001, 'restored splitter height');
  GUI.eq(doc.body.classList.contains('dragging'), false);
  GUI.eq(GUI.app.window_manager.windows.has('jslab-debugger'), false);
  return true;
});
