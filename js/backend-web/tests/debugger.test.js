/**
 * @file Shared debugger controls and browser worker scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { webTest, webTestWithCommandErrors } = require('./browser-test-utils');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const strings = require('../../../config/lang.json');

if(globalThis.gui_test_app) {
  tests.add('Editor debugger options dismiss correctly and the debugger translates live in every language', async function(assert) {
    const { main } = gui_test_app;
    const settings = '#settings-container';
    const languageSelect = settings + ' .set-language';
    const pane = '#editor-debugger-pane';
    const dialog = '.jslab-breakpoint-dialog';
    const menu = '#debugger-menu';
    const toggle = '#debugger-menu-toggle';
    const originalLanguage = await main.evaluate(() => language.lang);
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-debugger-language', 'var translated_value = 1;', async editor => {
      const openedPane = await editor.evaluate(() =>
        document.querySelector('#editor-debugger-open').getAttribute('aria-expanded') !== 'true');
      try {
        if(openedPane) {
          await editor.click('#editor-more-icon');
          await editor.click('#editor-debugger-open');
        }
        await editor.waitVisible(pane);
        await editor.click(toggle);
        const waitForAnchor = movedFrom => editor.waitFor((menu, toggle, movedFrom) => {
          const popup = document.querySelector(menu).getBoundingClientRect();
          const button = document.querySelector(toggle).getBoundingClientRect();
          if(popup.height > 0 && popup.top >= 0 && Math.abs(button.top - popup.bottom - 10) < 2 &&
              (movedFrom == null || Math.abs(button.top - movedFrom) > 30)) return { top: button.top, width: innerWidth, height: innerHeight };
          return false;
        }, 'Debugger options stay above their button', 5000, menu, toggle, movedFrom);
        const original = await waitForAnchor(null);
        await editor.withPointerDrag('#editor-workspace .horizontal-resizer', async move => {
          try {
            await move(0, original.top > original.height / 2 ? -80 : 80);
            await waitForAnchor(original.top);
          } finally {
            await move(0, 0);
          }
        });
        await editor.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
        await editor.click(toggle);
        const restored = await waitForAnchor(null);
        if(globalThis.gui_desktop) {
          try {
            await editor.resizeViewport(restored.width, restored.height - 65);
            await waitForAnchor(null);
          } finally {
            await editor.restoreViewport();
          }
        } else {
          const size = await main.evaluate(() => {
            const { window_manager, editor_window_id } = jslab_web;
            const { width, height } = window_manager.windows.get(editor_window_id).element.getBoundingClientRect();
            return [width, height];
          });
          const resize = height => main.evaluate((width, height) =>
            jslab_web.window_manager.setSize(jslab_web.editor_window_id, width, height), size[0], height);
          try {
            assert.equal(await resize(size[1] + 65), true);
            await editor.waitFor(height => innerHeight > height, 'Web Editor height changes', 5000, restored.height);
            await waitForAnchor(null);
          } finally {
            await resize(size[1]);
          }
        }
        await waitForAnchor(null);
        await editor.press('Escape');
        await editor.waitVisible(menu, false);
        assert.equal(await editor.evaluate(toggle => document.querySelector(toggle).getAttribute('aria-expanded'), toggle), 'false');
        for(const dismissal of ['source', 'close']) {
          await editor.click(toggle);
          await editor.waitVisible(menu);
          if(dismissal === 'source') await editor.click('.CodeMirror:not([style*="display: none"]) .CodeMirror-code');
          else await editor.click('#editor-debugger-close');
          await editor.waitVisible(menu, false);
        }
        await editor.waitVisible(pane, false);
        await editor.click('#editor-more-icon');
        await editor.click('#editor-debugger-open');
        await editor.waitVisible(pane);
        await editor.shiftClick('.CodeMirror:not([style*="display: none"]) .CodeMirror-code .CodeMirror-linenumber');
        await editor.waitVisible(dialog);
        await main.click('#settings-menu');
        for(const lang of ['en', 'rs', 'rsc']) {
          await main.selectOption(languageSelect, lang);
          await editor.waitFor(lang => language.lang === lang &&
            document.querySelector('.jslab-breakpoint-dialog input[type="text"]').placeholder === language.currentString(587),
          'Editor debugger language ' + lang, 5000, lang);
          const labels = await editor.evaluate(() => {
            const translatedText = selector => {
              const field = document.querySelector(selector);
              return (field.querySelector('lang.' + language.lang) || field).textContent.trim();
            };
            return {
              heading: translatedText('.editor-debugger-title str'),
              menuTitle: document.querySelector('#editor-debugger-open').title,
              menuLabel: translatedText('#editor-debugger-open str'),
              step: document.querySelector('[data-editor-debug-action="stepOver"]').getAttribute('aria-label'),
              exceptions: document.querySelector('#debugger-exceptions option[value="all"]').textContent,
              target: document.querySelector('#debugger-targets option[value=""]')?.textContent,
              save: document.querySelector('.jslab-breakpoint-dialog button').textContent,
              placeholder: document.querySelector('.jslab-breakpoint-dialog input[type="text"]').placeholder,
              inputs: document.querySelectorAll('#editor-debugger-pane input').length
            };
          });
          assert.deepEqual(labels, {
            heading: strings[554][lang], menuTitle: strings[554][lang], menuLabel: strings[554][lang],
            step: strings[563][lang], exceptions: strings[560][lang], target: strings[573][lang],
            save: strings[589][lang], placeholder: strings[587][lang], inputs: 0
          });
        }
      } finally {
        if(await main.evaluate(settings => $(settings).is(':visible'), settings)) {
          await main.selectOption(languageSelect, originalLanguage);
          await main.click('#settings-close');
          await main.waitVisible(settings, false);
        }
        if(await editor.evaluate(dialog => !!document.querySelector(dialog), dialog)) {
          await editor.click(dialog + ' button:last-child');
        }
        if(openedPane && await editor.evaluate(pane => $(pane).is(':visible'), pane)) {
          await editor.click('#editor-debugger-close');
        }
      }
    });
  }, { tags: ['gui', 'integration', 'debugger-controls'], timeout_ms: 45000 });
}

if(globalThis.gui_test_app) {
  tests.add('Clicking a button in a managed window updates workspace variables', async function(assert) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    const title = 'JSLAB GUI workspace button';
    const id = await tester.runWorkspaceTest({
      name: 'create a real managed window and register a workspace callback', return_value: true,
      fun: async function(assert, title) {
        const wid = openWindow('blank.html');
        try {
          const win = getWindow(wid);
          assert.equal(await win.ready, true);
          win.dom.title = title;
          await win.setTitle(title);
          const button = win.dom.createElement('button');
          button.id = 'gui-workspace-button';
          button.textContent = 'Workspace button';
          const peer = win.dom.createElement('button');
          peer.id = 'gui-workspace-peer';
          peer.textContent = 'Workspace peer';
          win.dom.body.append(button, peer);
          const state = globalThis.gui_workspace_button = { clicks: 0, button, peer };
          state.onClick = () => { button.textContent = String(++state.clicks); };
          state.peerHandler = {
            count: 0,
            handleEvent() { peer.textContent = String(++this.count); }
          };
          for(let i = 0; i < 10; i++) {
            button.addEventListener('click', state.onClick);
            button.addEventListener('click', state.onClick, { capture: true });
          }
          peer.addEventListener('click', state.onClick);
          peer.addEventListener('click', state.peerHandler);
          assert.equal(win.dom.getElementById(button.id), button);
          return wid;
        } catch(error) {
          delete globalThis.gui_workspace_button;
          await closeWindow(wid);
          throw error;
        }
      }
    }, assert, title);
    try {
      await tester.withManagedWindow(id, title, async surface => {
        const checkBrowserListeners = async (button, peer, handlers = 0) => {
          if(globalThis.gui_desktop) return;
          const actual = await surface.evaluate(() => {
            const { listeners, handlers } = parent.jslab_web.worker_debugger.remote;
            const ids = ['gui-workspace-button', 'gui-workspace-peer'];
            return [
              ...ids.map(id => [...listeners].filter(entry => entry.type === 'click' && entry.target.deref()?.id === id).length),
              [...handlers.values()].filter(entry => ids.includes(entry.target.deref()?.id)).length
            ];
          });
          assert.deepEqual(actual, [button, peer, handlers]);
        };
        await checkBrowserListeners(2, 2);
        await surface.click('#gui-workspace-button');
        await surface.waitFor(() => document.getElementById('gui-workspace-button').textContent === '2',
          'the first click fires each capture mode once');
        await tester.runWorkspaceTest({
          name: 'remove the capture registration only',
          fun: function(assert) {
            const { button, onClick, clicks } = gui_workspace_button;
            assert.equal(clicks, 2);
            button.removeEventListener('click', onClick, { capture: true });
          }
        }, assert);
        await checkBrowserListeners(1, 2);
        await surface.click('#gui-workspace-button');
        await surface.waitFor(() => document.getElementById('gui-workspace-button').textContent === '3',
          'the ordinary registration still delivers a click');
        await tester.runWorkspaceTest({
          name: 'remove the first button registration and keep its peer registered',
          fun: function(assert) {
            const { button, onClick, clicks } = gui_workspace_button;
            assert.equal(clicks, 3);
            button.removeEventListener('click', onClick);
          }
        }, assert);
        await checkBrowserListeners(0, 2);
        await surface.click('#gui-workspace-button');
        await surface.click('#gui-workspace-peer');
        await surface.waitFor(() => document.getElementById('gui-workspace-peer').textContent === '1',
          'the listener object on the peer receives its click');
        await tester.runWorkspaceTest({
          name: 'verify listener ownership and install replaceable DOM handler properties',
          fun: function(assert) {
            const state = gui_workspace_button;
            assert.equal(state.clicks, 4);
            assert.equal(state.peerHandler.count, 1);
            state.peer.removeEventListener('click', state.onClick);
            state.peer.removeEventListener('click', state.peerHandler);
            const { button, peer } = state;
            state.propertyCalls = [];
            state.handlerBaseline = jsl.inter.execution.remote_ui?.handler_callbacks.size;
            state.handler = event => state.propertyCalls.push(event.target.id);
            for(let i = 0; i < 10; i++) button.onclick = () => state.propertyCalls.push('replaced');
            button.click();
            button.onclick = state.handler;
            peer.onclick = state.handler;
            button.onworkspaceclick = () => state.propertyCalls.push('custom');
            assert.equal(button.onclick, state.handler);
            assert.equal(peer.onclick, state.handler);
          }
        }, assert);
        await checkBrowserListeners(0, 0, 3);
        await surface.evaluate(() => {
          const button = document.getElementById('gui-workspace-button');
          button.addEventListener('click', event => button.onworkspaceclick?.(event));
        });
        await surface.click('#gui-workspace-button');
        await surface.click('#gui-workspace-peer');
        await tester.runWorkspaceTest({
          name: 'clear and delete independent DOM handler properties',
          fun: async function(assert) {
            const { button, peer, handler, propertyCalls } = gui_workspace_button;
            await assert.waitFor(() => propertyCalls.length === 4, 'the replaced and current handlers receive their dispatched clicks');
            assert.deepEqual(propertyCalls, ['replaced', 'gui-workspace-button', 'custom', 'gui-workspace-peer']);
            button.click();
            button.onclick = null;
            assert.equal(delete button.onworkspaceclick, true);
            await assert.waitFor(() => propertyCalls.length === 6, 'retiring handlers preserves their already dispatched clicks');
            assert.equal(button.onclick, null);
            assert.equal(button.onworkspaceclick, undefined);
            assert.equal(peer.onclick, handler);
          }
        }, assert);
        await checkBrowserListeners(0, 0, 1);
        await surface.click('#gui-workspace-button');
        await surface.click('#gui-workspace-peer');
        await tester.runWorkspaceTest({
          name: 'check that only the uncleared handler fires and clean up the button',
          fun: async function(assert, id) {
            const { button, peer, propertyCalls, handlerBaseline } = gui_workspace_button;
            const { context, dom } = getWindow(id);
            await assert.waitFor(() => propertyCalls.length === 7, 'the peer still receives its click');
            assert.deepEqual(propertyCalls, ['replaced', 'gui-workspace-button', 'custom', 'gui-workspace-peer',
              'gui-workspace-button', 'custom', 'gui-workspace-peer']);
            peer.onclick = null;
            if(handlerBaseline !== undefined) {
              await assert.waitFor(() => jsl.inter.execution.remote_ui.handler_callbacks.size === handlerBaseline,
                'all workspace handler properties are released');
            }
            button.remove();
            assert.equal(dom.getElementById('gui-workspace-button'), null);
            assert.equal(new context.URL('https://example.com/path').pathname, '/path');
            assert.equal(await context.Promise.resolve(42), 42);
          }
        }, assert, id);
        await checkBrowserListeners(0, 0);
        await surface.waitVisible('#gui-workspace-button', false);
      });
    } finally {
      await tester.runWorkspaceTest({ name: 'close the button window',
        fun: async function(assert, id) {
          delete globalThis.gui_workspace_button;
          assert.equal(await closeWindow(id), true);
        }
      }, assert, id);
    }
  }, { tags: ['gui', 'managed-window-events'], timeout_ms: 30000 });
}

if(!globalThis.gui_browser || globalThis.process_arguments?.includes('--test-shared')) return;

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
    await GUI.wait(() => document.getElementById('command-window-messages').textContent.includes('Module setup failed'),
      'the module startup diagnostic', 10000);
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
  GUI.eq(doc.querySelector('.tabs [data-editor-debug-action]'), null);
  const header = doc.querySelector('#editor-debugger-header-controls');
  GUI.eq(header.children[0].id, 'editor-debugger-controls');
  GUI.eq(header.children[1].id, 'debugger-menu-toggle');
  GUI.eq(header.children[2].id, 'editor-debugger-close');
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
  const interrupted = oldWorker.evaluate('await waitSeconds(60);').then(() => null, error => error.message);
  GUI.eq(oldWorker.state, 'running');
  GUI.eq(oldWorker.pending.size, 1);
  app.main.workspace.setWorkspace([['oldLocal', 'number', '1']]);
  app.main.debugger.global_workspace = [['oldGlobal', 'number', '2']];
  const first = app.runtime._resetSandbox();
  const second = app.runtime._resetSandbox();
  GUI.eq(first === second, true);
  await first;
  GUI.eq(await interrupted, 'Worker reset; its live workspace was discarded.');
  GUI.eq(oldWorker.state, 'closed');
  GUI.eq(oldWorker.worker, undefined);
  GUI.eq(oldWorker.pending.size, 0);
  GUI.eq(app.worker_debugger !== oldWorker, true);
  GUI.eq(app.main.workspace.data.length, 0);
  GUI.eq(app.main.debugger.global_workspace, null);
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
    const uncloneable = () => {};
    const evaluationError = await client.evaluate('42', { files: { invalid: uncloneable } }).then(() => null, error => error.name);
    GUI.eq(evaluationError, 'DataCloneError', 'the real worker rejects an uncloneable evaluation');
    GUI.eq(client.state, 'idle');
    GUI.eq(client.pending.size, 0);
    const operationError = await client.operation('language', { invalid: uncloneable }).then(() => null, error => error.name);
    GUI.eq(operationError, 'DataCloneError', 'the real worker rejects an uncloneable operation');
    GUI.eq(client.pending.size, 0);
    const pending = client.evaluate('var getter_calls = 0; function caller() { let caller_value = 10; const data = { answer: 42, get unsafe() { getter_calls++; return 9; } }; return callee(); } function callee() { let local = 1; debugger; return local; } caller();');
    pending.catch(() => {});
    await GUI.wait(() => client.state === 'paused', 'callee pause');
    const index = client.frames.findIndex(frame => frame.name.includes('caller'));
    GUI.ok(index >= 0, JSON.stringify(client.frames));
    GUI.eq((await client.selectFrame(index)).success, true);
    GUI.eq(snapshots.at(-1).frame, index);
    GUI.ok(snapshots.at(-1).names.includes('caller_value'));
    let oversized;
    try {
      await client.evaluatePaused(JSON.stringify('λ'.repeat(client.payload.length / 2 + 1)));
    } catch(error) {
      oversized = error.message;
    }
    GUI.eq(oversized, 'Debugger command is too large.');
    GUI.eq((await client.evaluatePaused('caller_value')).preview, '10');
    GUI.eq((await client.evaluatePaused('caller_value = 20')).preview, '20');
    const data = await client.evaluatePaused('data');
    const object_id = data.value.object_id;
    const properties = await client.inspectObject(object_id);
    GUI.eq(properties.properties.find(item => item.name === 'answer').value.preview, '42');
    GUI.eq(properties.properties.find(item => item.name === 'unsafe').accessor, true);
    GUI.eq((await client.evaluatePaused('getter_calls')).preview, '0');
    const array = await client.evaluatePaused('new Array(1000000).fill(1)');
    const preview = await client.inspectObject(array.value.object_id);
    GUI.eq(preview.truncated, true);
    GUI.eq(preview.properties.length, 1000);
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

tests.add('browser interruption drops a queued DOM update without affecting later drawing', async (assert, fixtures) => {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const gate = fixtures['browser-request-gate'];
  const id = 'gui-browser-request-label';
  await main.evaluate(id => {
    const label = document.createElement('span');
    label.id = id;
    label.textContent = 'initial';
    document.body.appendChild(label);
  }, id);
  try {
    await command.runCommand(main, 'document.getElementById(' + JSON.stringify(id) + ').textContent;', 'browser-label-ready');
    await gate.holdNext('set', { key: 'textContent' });
    await command.submitCommand(main, 'disp("browser-label-update-started");\n' +
      'document.getElementById(' + JSON.stringify(id) + ').textContent = "obsolete";');
    await gate.wait();
    await command.interruptAtOutput(main, 'browser-label-update-started');
    await gate.release();
    const value = () => main.evaluate(id => document.getElementById(id).textContent, id);
    assert.equal(await value(), 'initial');
    await command.runCommand(main, 'document.getElementById(' + JSON.stringify(id) + ').textContent = "fresh";', 'browser-label-updated');
    assert.equal(await value(), 'fresh');
  } finally {
    await main.evaluate(id => document.getElementById(id)?.remove(), id);
  }
}, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-request-gate'], timeout_ms: 40000 });

tests.add('browser interruption releases a partially read large string', async (assert, fixtures) => {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const gate = fixtures['browser-request-gate'];
  const key = '__jslab_bridge_audit_text';
  const text = 'Ω'.repeat(200000);
  await main.evaluate((key, text) => { window[key] = text; }, key, text);
  const retained = () => main.evaluate(key => [...jslab_web.worker_debugger.remote.objects.values()].includes(window[key]), key);
  try {
    await command.runCommand(main, 'typeof window;', 'browser-text-bridge-ready');
    await gate.holdNext('slice', { start: 8192 });
    await command.submitCommand(main, 'disp("browser-text-read-started");\nwindow[' + JSON.stringify(key) + '].length;');
    await gate.wait();
    assert.equal(await retained(), true);
    await command.interruptAtOutput(main, 'browser-text-read-started');
    await assert.waitFor(async () => !await retained(), 'interruption releases the temporary browser text');
    await gate.release();
    await command.runWorkspaceTest({
      name: 'read the full browser text again after interruption',
      fun: function(assert, key, length) {
        const text = window[key];
        assert.equal(text.length, length);
        assert.equal(text.at(-1), 'Ω');
      }
    }, assert, key, text.length);
    await assert.waitFor(async () => !await retained(), 'the completed read releases its temporary browser text');
  } finally {
    await main.evaluate(key => delete window[key], key);
  }
}, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-request-gate'], timeout_ms: 40000 });

tests.add('interrupted browser replies release only the resources created for those replies', async (assert, fixtures) => {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const gate = fixtures['browser-reply-interruption'];
  const key = '__jslab_gui_abandoned_browser_reply';
  await main.evaluate(key => {
    window[key] = {
      shared: { value: 42 }, discarded: { value: 1 }, text: 'Ω'.repeat(200000), target: document.createElement('button')
    };
    document.body.appendChild(window[key].target);
  }, key);
  const input = 'window[' + JSON.stringify(key) + ']';
  try {
    await command.runCommand(main, 'globalThis.gui_retained_browser_reply = ' + input + '.shared;', 'browser-reply-fixture-ready');
    const requests = [
      ['get', { key: 'text' }, input + '.text;', false, 0],
      ['get', { key: 'discarded' }, input + '.discarded;', false, 0],
      ['get', { key: 'shared' }, input + '.shared;', true, 1],
      ['schedule-callback', { method: 'requestAnimationFrame' }, 'window.requestAnimationFrame(() => { throw Error("late frame ran"); });', false, 0],
      ['event-listener', { method: 'addEventListener' }, input + '.target.addEventListener("click", () => { throw Error("late listener ran"); });', false, 0]
    ];
    for(const [action, fields, source, retained, leases] of requests) {
      await gate.arm(action, fields);
      await command.submitCommand(main, source);
      assert.deepEqual(await gate.result(), { started: 3, abandoned: 2, retained, leases, scheduled: false, listener: false });
      await main.waitFor(() => !win_main.evaluating, 'the Command Window finishes the interrupted browser request');
    }
    await main.evaluate(key => window[key].target.click(), key);
    await command.runWorkspaceTest({
      name: 'verify the previously delivered reference and the active workspace still work',
      fun: function(assert, key) {
        assert.equal(gui_retained_browser_reply.value, 42);
        assert.equal(window[key].shared, gui_retained_browser_reply);
        assert.equal(window[key].text.length, 200000);
      }
    }, assert, key);
  } finally {
    await main.evaluate(key => {
      window[key].target.remove();
      delete window[key];
    }, key);
    await command.runWorkspaceTest({
      name: 'release the retained browser reference fixture',
      fun: function() { delete globalThis.gui_retained_browser_reply; }
    }, assert);
  }
}, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-reply-interruption'], timeout_ms: 45000 });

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
      const createCanvas = owner => {
        const canvas = owner.document.createElement('canvas');
        canvas.width = 2;
        canvas.height = 1;
        owner.document.body.appendChild(canvas);
        return canvas.getContext('2d');
      };
      var frame_audit_canvas = createCanvas(frame_audit_first);
      var frame_audit_neighbor = createCanvas(frame_audit_second);
      var frame_audit_fill = frame_audit_canvas.fillRect;
      var frame_audit_bound_fill = frame_audit_fill.bind(frame_audit_canvas);
      frame_audit_canvas.fillStyle = '#0000ff';
      frame_audit_canvas.fillRect(0, 0, 2, 1);
      frame_audit_canvas.ownerProof = 'retained';
      frame_audit_neighbor.fillStyle = '#00ff00';
      frame_audit_neighbor.fillRect(0, 0, 2, 1);
      var frame_audit_stale = 0;
      JSON.stringify([first, second]);
    `);
    GUI.eq(opened.success, true, opened.error);
    ids = JSON.parse(opened.value).map(String);
    const [retiredCanvas, liveCanvas] = ids.map(id => windows.windows.get(id).iframe.contentDocument
      .querySelector('canvas').getContext('2d'));
    const pixels = context => String(context.getImageData(0, 0, 2, 1).data);
    GUI.eq(pixels(retiredCanvas), '0,0,255,255,0,0,255,255', 'original canvas before detachment');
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
    const detachedPixels = pixels(retiredCanvas);
    const detachedFill = retiredCanvas.fillStyle;
    pending(123);
    send(notified);
    const remaining = await client.evaluate(`
      frame_audit_fail(Error('retired browser callback'));
      frame_audit_canvas.fillStyle = '#ff0000';
      frame_audit_canvas.fillRect(0, 0, 1, 1);
      frame_audit_fill(0, 0, 1, 1);
      frame_audit_bound_fill(0, 0, 1, 1);
      frame_audit_fill.call(frame_audit_canvas, 0, 0, 1, 1);
      frame_audit_fill.apply(frame_audit_canvas, [0, 0, 1, 1]);
      delete frame_audit_canvas.ownerProof;
      frame_audit_neighbor.fillStyle = '#ff0000';
      frame_audit_fill.call(frame_audit_neighbor, 1, 0, 1, 1);
      const frame_time = await new jsl._Promise(resolve => frame_audit_second.requestAnimationFrame(resolve));
      JSON.stringify([frame_audit_stale, Number.isFinite(frame_time), jsl.inter.execution.remote_ui.scheduled.size]);
    `);
    GUI.eq(remaining.success, true, remaining.error);
    GUI.eq(remaining.value, '[0,true,0]');
    GUI.eq(pixels(retiredCanvas), detachedPixels, 'retired drawing methods leave detached pixels unchanged');
    GUI.eq(retiredCanvas.fillStyle, detachedFill);
    GUI.eq(retiredCanvas.ownerProof, 'retained');
    GUI.eq(pixels(liveCanvas), '0,255,0,255,255,0,0,255', 'the saved method can still draw on the living canvas');
    GUI.eq(remote.scheduled.size, 0);
  } finally {
    remote.send = send;
    remote._scheduleCallback = schedule;
    for(const id of ids || []) windows.close(id);
    client.dispose();
    GUI.app.worker_debugger = null;
  }
});

tests.add('closing a browser window drops queued DOM events and releases only its listeners', async (assert, fixtures) => {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const gate = fixtures['browser-window-callback-gate'];
  const ids = await command.runWorkspaceTest({
    name: 'open two real windows with independent workspace handlers', return_value: true,
    fun: async function(assert) {
      const ids = [openWindow('blank.html'), openWindow('blank.html')];
      const [first, peer] = ids.map(id => getWindow(id));
      try {
        for(const [index, view] of [first, peer].entries()) {
          assert.equal(await view.ready, true);
          await view.setSize(340, 230);
          await view.setPos(20 + index * 370, 20);
        }
        const calls = globalThis.gui_browser_window_events = [];
        const addButton = (view, id) => {
          const button = view.dom.createElement('button');
          button.id = id;
          button.textContent = id;
          view.dom.body.appendChild(button);
          return button;
        };
        const firstButton = addButton(first, 'closed-window-button');
        first.context.addEventListener('click', () => calls.push('closed window'));
        first.dom.addEventListener('click', () => calls.push('closed document'));
        firstButton.addEventListener('click', () => calls.push('closed button'));
        firstButton.onclick = () => calls.push('closed property');
        const peerButton = addButton(peer, 'peer-window-button');
        peerButton.addEventListener('click', () => calls.push('peer listener'));
        peerButton.onclick = () => calls.push('peer property');
        addButton(peer, 'external-button').onclick = () => calls.push('replaced property');
        return ids;
      } catch(error) {
        for(const id of ids) await closeWindow(id);
        delete globalThis.gui_browser_window_events;
        throw error;
      }
    }
  }, assert);
  const selector = wid => '[data-window-id=' + JSON.stringify(String(wid)) + ']';
  try {
    await gate.holdWindow(ids[0]);
    await command.withManagedWindow(ids[0], undefined, surface => surface.click('#closed-window-button'));
    await gate.wait(4);
    await main.click(selector(ids[0]) + ' .web-window-system-action.close');
    await main.waitVisible(selector(ids[0]), false);
    await gate.releaseRetired();
    await command.withManagedWindow(ids[1], undefined, async surface => {
      await surface.click('#peer-window-button');
      await command.runWorkspaceTest({
        name: 'verify that only the surviving window receives the callbacks',
        fun: async function(assert) {
          await assert.waitFor(() => gui_browser_window_events.length === 2, 'the peer receives both callbacks');
          assert.deepEqual(gui_browser_window_events, ['peer listener', 'peer property']);
        }
      }, assert);
      await surface.evaluate(() => {
        const button = document.getElementById('external-button');
        button.onclick = () => { button.dataset.clicked = 'true'; };
      });
      const marker = 'browser-window-listener-interruption';
      await main.click('#command-window-input-container .CodeMirror');
      await command.submitCommand(main, 'disp(' + JSON.stringify(marker) + '); while(true) {}');
      await command.interruptAtOutput(main, marker);
      await surface.waitFor(() => {
        const { listeners, handlers } = parent.jslab_web.worker_debugger.remote;
        const button = document.getElementById('peer-window-button');
        const external = document.getElementById('external-button');
        return button.onclick === null && ![...listeners, ...handlers.values()].some(entry => {
          const target = entry.target.deref();
          return target === button || target === external;
        });
      }, 'interrupting removes the peer window browser registrations');
      await surface.click('#peer-window-button');
      await surface.click('#external-button');
      await surface.waitFor(() => document.getElementById('external-button').dataset.clicked === 'true',
        'the renderer-owned handler remains active after interruption');
      await command.runWorkspaceTest({
        name: 'verify that the old workspace listener received no further events',
        fun: function(assert) {
          assert.deepEqual(gui_browser_window_events, ['peer listener', 'peer property']);
        }
      }, assert);
    });
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) {
      await main.evaluate(() => win_main.command_window.code_input.focus());
      await main.press('c', 2);
    }
    await command.runWorkspaceTest({
      name: 'close any browser callback fixture windows',
      fun: async function(_assert, ids) {
        for(const id of ids) if(jsl.inter.windows.open_windows[id]) await closeWindow(id);
        delete globalThis.gui_browser_window_events;
      }
    }, assert, ids);
  }
}, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-window-callback-gate'], timeout_ms: 45000 });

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

tests.add('browser bridge releases completed promise and idle callback handles', async function(assert) {
  const { main } = gui_test_app;
  const key = '__jslab_audit_bridge_promises';
  await main.evaluate(key => {
    const issued = new WeakSet();
    const shared = Promise.resolve(42);
    issued.add(shared);
    window[key] = {
      shared, issued,
      create(value) {
        const promise = Promise.resolve(value);
        issued.add(promise);
        return promise;
      },
      uninspectableError() {
        throw { get message() { throw Error('unreadable browser error message'); } };
      }
    };
  }, key);
  try {
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'await live browser promises and finish a real idle callback',
      fun: async function(assert, key) {
        const bridge = jsl.inter.execution.remote_ui;
        const before = [bridge.promises.size, bridge.scheduled.size];
        const input = window[key];
        const original = input.shared;
        assert.equal(original, input.shared);
        const values = await jsl._Promise.all(Array.from({ length: 100 }, (_, index) => input.create(index)));
        assert.deepEqual(values, Array.from({ length: 100 }, (_, index) => index));
        assert.equal(await original, 42);
        assert.equal(original, input.shared);
        assert.throws(() => document.querySelector('['), /not a valid selector/);
        assert.throws(() => input.uninspectableError(), /uninspectable value was thrown/i);
        await assert.rejects(document.fonts.load('['), /as a font/);
        const text = 'Ω'.repeat(40000);
        assert.equal(await input.create(text), text);
        bridge.settled_promises.clear();
        assert.equal(await input.shared, 42);
        const deadline = await new jsl._Promise(resolve => window.requestIdleCallback(resolve, { timeout: 1000 }));
        assert.equal(typeof deadline.didTimeout, 'boolean');
        const remaining = deadline.timeRemaining();
        assert.ok(Number.isFinite(remaining) && remaining >= 0);
        assert.deepEqual([bridge.promises.size, bridge.scheduled.size], before);
      }
    }, assert, key);
    assert.equal(await main.evaluate(key => {
      const { remote } = jslab_web.worker_debugger;
      return [...remote.objects.values()].some(value => window[key].issued.has(value));
    }, key), false, 'the live browser bridge releases the completed promises');
  } finally {
    await main.evaluate(key => delete window[key], key);
  }
}, { tags: ['gui', 'web', 'debugger'], timeout_ms: 25000 });

tests.add('Chromium collection releases discarded browser references and keeps live objects and promises', async assert => {
  const { main } = gui_test_app;
  const key = '__jslab_gui_collect_references';
  await main.evaluate(key => {
    const { promise, resolve } = Promise.withResolvers();
    const issued = new WeakSet();
    window[key] = {
      promise, resolve, issued, shared: { value: 43 },
      pending: () => new Promise(() => {}),
      make(value) {
        const object = { value, read() { return this.value; } };
        issued.add(object);
        return object;
      }
    };
  }, key);
  try {
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceGarbageCollector(async collect => {
      const baseline = await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'keep browser objects and two promise observers while discarding other references',
        return_value: true,
        fun: function(assert, key) {
          const { promises, handler_callbacks } = jsl.inter.execution.remote_ui;
          const baseline = { promises: promises.size, handlers: handler_callbacks.size };
          const input = window[key];
          const pending = input.promise;
          const retained = input.make(41);
          const extracted = input.make(42).read;
          const shared = input.shared;
          globalThis.gui_browser_collected_references = {
            input, shared, retained, extracted, pending,
            chained: pending.then(value => value + 1),
            awaited: (async () => (await pending) + 2)()
          };
          shared.onload = () => {};
          input.make(-1).onload = () => {};
          for(let i = 0; i < 100; i++) {
            void input.pending();
            void input.make(i);
          }
          assert.ok(promises.size > baseline.promises + 1);
          assert.equal(handler_callbacks.size, baseline.handlers + 2);
          return baseline;
        }
      }, assert, key);
      await main.evaluate(key => { window[key].shared.onload = () => 'renderer callback'; }, key);
      const inspectObjects = () => main.evaluate(key => {
        const { shared, issued } = window[key];
        const { objects, handlers } = jslab_web.worker_debugger.remote;
        return {
          live: [...objects].filter(([, value]) => issued.has(value)).map(([id]) => id),
          handlers: [...handlers.values()].filter(entry => {
            const target = entry.target.deref();
            return target === shared || issued.has(target);
          }).length
        };
      }, key);
      const original = await inspectObjects();
      assert.ok(original.live.length > 2);
      let workers, browser;
      for(let attempt = 0; attempt < 8; attempt++) {
        await collect();
        workers = await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'count surviving browser promises and proxies after collection',
          return_value: true,
          fun: function(_assert, ids) {
            const { promises, proxies, handler_callbacks } = jsl.inter.execution.remote_ui;
            return { promises: promises.size, handlers: handler_callbacks.size, live: ids.filter(id => proxies.has(id)) };
          }
        }, assert, original.live);
        browser = await inspectObjects();
        if(workers.promises === baseline.promises + 1 && workers.handlers === baseline.handlers &&
            workers.live.length === 2 && browser.live.length === 2 && browser.handlers === 0) break;
      }
      assert.equal(browser.live.length, 2);
      assert.equal(browser.handlers, 0);
      assert.deepEqual(workers, { promises: baseline.promises + 1, handlers: baseline.handlers, live: browser.live });
      await main.evaluate(key => window[key].resolve(42), key);
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'use the live objects and resolve both observers without losing their identity',
        fun: async function(assert, baseline) {
          const { input, shared, retained, extracted, pending, chained, awaited } = gui_browser_collected_references;
          assert.equal(input.promise, pending);
          assert.deepEqual([await chained, await awaited], [43, 44]);
          assert.equal(jsl.inter.execution.remote_ui.promises.size, baseline.promises);
          assert.equal(retained.value, 41);
          assert.equal(extracted(), 42);
          assert.equal(input.shared, shared);
          assert.equal(shared.value, 43);
          assert.equal(shared.onload(), 'renderer callback');
        }
      }, assert, baseline);
    });
  } finally {
    await main.evaluate(key => {
      window[key].resolve(42);
      delete window[key];
    }, key);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'release the retained browser reference fixture',
      fun: function() { delete globalThis.gui_browser_collected_references; }
    }, assert);
  }
}, { tags: ['gui', 'web', 'integration'], timeout_ms: 30000 });

tests.add('Chromium collection releases listeners on discarded event targets', async assert => {
  const { main } = gui_test_app;
  await main.evaluate(() => {
    const node = document.createElement('div');
    node.id = 'listener-gc-audit';
    document.body.appendChild(node);
  });
  try {
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceGarbageCollector(async collect => {
      const baseline = await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'register listeners on retained and discarded browser event targets',
        return_value: true,
        fun: function(assert) {
          const { listener_leases, component_callbacks } = jsl.inter.execution.remote_ui;
          const baseline = { listeners: listener_leases.size, components: component_callbacks.size };
          const target = document.getElementById('listener-gc-audit');
          const state = globalThis.gui_listener_gc = { target, calls: 0 };
          state.callback = () => state.calls++;
          target.addEventListener('audit-gc', state.callback);
          for(let i = 0; i < 100; i++) {
            new window.EventTarget().addEventListener('audit-gc', i ? () => i : state.callback);
          }
          jsl.inter.env._bindUIEvent(new window.EventTarget(), 'audit-gc-component', () => {});
          assert.ok(listener_leases.size > baseline.listeners + 1);
          assert.equal(component_callbacks.size, baseline.components + 1);
          return baseline;
        }
      }, assert);
      let workerCount;
      for(let attempt = 0; attempt < 8; attempt++) {
        await collect();
        workerCount = await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'count live browser listeners after garbage collection',
          return_value: true,
          fun: function() {
            const { listener_leases, component_callbacks } = jsl.inter.execution.remote_ui;
            return { listeners: listener_leases.size, components: component_callbacks.size };
          }
        }, assert);
        if(workerCount.listeners === baseline.listeners + 1 && workerCount.components === baseline.components) break;
      }
      assert.deepEqual(workerCount, { listeners: baseline.listeners + 1, components: baseline.components });
      await main.waitFor(() => [...jslab_web.worker_debugger.remote.listeners]
        .filter(entry => entry.type.startsWith('audit-gc')).length === 1, 'only the retained browser listener remains');
      await main.evaluate(() => document.getElementById('listener-gc-audit').dispatchEvent(new Event('audit-gc')));
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'confirm the retained callback receives its event after collection',
        fun: async function(assert, baseline) {
          const { target, callback } = gui_listener_gc;
          await assert.waitFor(() => gui_listener_gc.calls === 1, 'the retained listener calls the workspace');
          target.removeEventListener('audit-gc', callback);
          await assert.waitFor(() => jsl.inter.execution.remote_ui.listener_leases.size === baseline.listeners,
            'the workspace receives the listener removal acknowledgement');
        }
      }, assert, baseline);
    });
    const command = PRDC_JSLAB_GUI_TESTER;
    await command.runWorkspaceTest({
      name: 'register callbacks that keep their own targets alive',
      fun: function() {
        for(let i = 0; i < 5; i++) {
          const target = new window.EventTarget();
          target.addEventListener('audit-gc-owned', () => target);
        }
      }
    }, assert);
    const owned = () => main.evaluate(() => [...jslab_web.worker_debugger.remote.listeners]
      .filter(entry => entry.type === 'audit-gc-owned').length);
    assert.equal(await owned(), 5);
    const marker = 'browser-owned-listeners-running';
    await command.submitCommand(main, 'disp(' + JSON.stringify(marker) + '); while(true) {}');
    await command.interruptAtOutput(main, marker);
    assert.equal(await owned(), 0);
  } finally {
    try {
      if(await main.evaluate(() => win_main.evaluating)) {
        await main.evaluate(() => win_main.command_window.code_input.focus());
        await main.press('c', 2);
      }
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'release the retained browser listener fixture',
        fun: function() {
          const state = globalThis.gui_listener_gc;
          state?.target.removeEventListener('audit-gc', state.callback);
          delete globalThis.gui_listener_gc;
        }
      }, assert);
    } finally {
      await main.evaluate(() => document.getElementById('listener-gc-audit')?.remove());
    }
  }
}, { tags: ['gui', 'web', 'integration'], timeout_ms: 30000 });

tests.add('browser bridge retires discarded asynchronous deliveries without expiring a live proxy', async (assert, fixtures) => {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const gate = fixtures['browser-window-callback-gate'];
  const delivery = fixtures['browser-promise-delivery'];
  const key = '__jslab_gui_browser_async_delivery';
  await main.evaluate(key => {
    const shared = { value: 42 };
    window[key] = {
      shared, failed: {}, temporary: {}, settled: Promise.resolve(shared),
      failCallback() { this.body.onclick.call(this.body, this.temporary, Symbol('uncloneable callback argument')); },
      failPromise() { return Promise.resolve(this.failed); }
    };
  }, key);
  let wid;
  try {
    wid = await command.runWorkspaceTest({
      name: 'open a real browser callback owner and retain a shared browser reference',
      return_value: true,
      fun: async function(assert, key) {
        const wid = openWindow('blank.html');
        try {
          const view = getWindow(wid);
          assert.equal(await view.ready, true);
          view.dom.body.onclick = () => { throw Error('a discarded browser callback ran'); };
          globalThis.gui_browser_async_reference = window[key].shared;
          return wid;
        } catch(error) {
          await closeWindow(wid);
          throw error;
        }
      }
    }, assert, key);
    const selector = '[data-window-id=' + JSON.stringify(String(wid)) + ']';
    await main.evaluate((key, selector) => {
      const input = window[key];
      const body = document.querySelector(selector + ' iframe').contentDocument.body;
      const button = body.ownerDocument.createElement('button');
      button.id = 'deliver-browser-callback';
      button.textContent = 'Deliver callback';
      button.addEventListener('click', event => {
        event.stopPropagation();
        body.onclick.call(button, input.shared);
      });
      body.appendChild(button);
      input.body = body;
      input.button = button;
    }, key, selector);
    await delivery.watch(key);
    await command.runWorkspaceTest({
      name: 'settle promise replies and handle real Chromium serialization failures',
      fun: async function(assert, key) {
        const input = window[key];
        const bridge = jsl.inter.execution.remote_ui;
        const baseline = bridge.promises.size;
        const first = input.settled;
        assert.equal(await first, gui_browser_async_reference);
        assert.equal(input.settled, first);
        assert.equal(await input.settled, gui_browser_async_reference);
        assert.throws(() => input.failCallback(), /could not be cloned/i);
        await assert.rejects(input.failPromise(), /could not be cloned/i);
        assert.equal(bridge.promises.size, baseline);
      }
    }, assert, key);
    const counts = await delivery.counts();
    assert.ok(counts.shared >= 2);
    assert.equal(counts.failed, 1);
    await gate.holdWindow(wid);
    await command.withManagedWindow(wid, undefined, surface => surface.click('#deliver-browser-callback'));
    await gate.wait(1);
    await main.click(selector + ' .web-window-system-action.close');
    await main.waitVisible(selector, false);
    await gate.releaseRetired();
    assert.deepEqual(await main.evaluate(key => {
      const { remote } = jslab_web.worker_debugger;
      const { shared, failed, temporary, button } = window[key];
      return [shared, failed, temporary, button].map(value => remote.ids.get(value)?.leases.size ?? 0);
    }, key), [1, 0, 0, 0]);
    await command.runWorkspaceTest({
      name: 'verify the shared browser proxy survives replay and callback retirement',
      fun: function(assert, key) {
        assert.equal(gui_browser_async_reference, window[key].shared);
        assert.equal(gui_browser_async_reference.value, 42);
      }
    }, assert, key);
  } finally {
    await main.evaluate(key => delete window[key], key);
    await command.runWorkspaceTest({
      name: 'release the asynchronous browser fixture',
      fun: async function(_assert, wid) {
        if(jsl.inter.windows.open_windows[wid]) await closeWindow(wid);
        delete globalThis.gui_browser_async_reference;
      }
    }, assert, wid ?? null);
  }
}, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-promise-delivery', 'browser-window-callback-gate'], timeout_ms: 45000 });

tests.add('browser DOM listener removal and automatic retirement release worker callbacks', async assert => {
  const { main } = gui_test_app;
  const key = '__jslab_gui_listener_lifetime';
  await main.evaluate(key => {
    const controller = new AbortController();
    controller.signal.addEventListener('abort', event => event.stopImmediatePropagation());
    const left = document.createElement('button');
    const right = document.createElement('button');
    left.textContent = 'Listener target';
    right.textContent = 'Listener peer';
    document.body.append(left, right);
    window[key] = { controller, left, right };
  }, key);
  try {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'void 0;', 'browser-listener-bridge-ready');
    const baseline = await main.evaluate(() => jslab_web.worker_debugger.remote.callbacks.size);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'exercise explicit removal, listener options, and delivery before retirement',
      fun: async function(assert, key) {
        const { left, right, controller } = window[key];
        const bridge = jsl.inter.execution.remote_ui;
        const baseline = [bridge.listener_leases.size, bridge.callbacks.size];
        const calls = [];
        const callback = event => calls.push(event.type);
        const dispatch = (target, name) => target.dispatchEvent(new window.Event(name));
        const add = left.addEventListener.bind(left);
        for(let i = 0; i < 50; i++) {
          const unused = () => i;
          add('unused', unused);
          left.removeEventListener('unused', unused);
        }
        add('removed', callback);
        add('removed', callback);
        right.addEventListener('peer', callback);
        dispatch(left, 'removed');
        left.removeEventListener('removed', callback);
        dispatch(left, 'removed');
        dispatch(right, 'peer');
        right.removeEventListener('peer', callback);
        add('removed', callback);
        dispatch(left, 'removed');
        left.removeEventListener('removed', callback);
        add('once', callback, { once: true });
        dispatch(left, 'once');
        dispatch(left, 'once');
        add('aborted', callback, { signal: controller.signal });
        controller.abort();
        dispatch(left, 'aborted');
        add('already-aborted', callback, { signal: controller.signal });
        dispatch(left, 'already-aborted');
        const handler = { calls: 0, handleEvent() { this.calls++; } };
        add('object', handler);
        dispatch(left, 'object');
        left.removeEventListener('object', handler);
        dispatch(left, 'object');
        await assert.waitFor(() => bridge.listener_leases.size === baseline[0] && bridge.callbacks.size === baseline[1],
          'the workspace receives listener retirement acknowledgements');
        assert.deepEqual(calls, ['removed', 'peer', 'removed', 'once']);
        assert.equal(handler.calls, 1);
      }
    }, assert, key);
    assert.deepEqual(await main.evaluate(key => {
      const { left, right } = window[key];
      const { listeners, callbacks } = jslab_web.worker_debugger.remote;
      return [
        [...listeners].filter(entry => [left, right].includes(entry.target.deref())).length,
        callbacks.size
      ];
    }, key), [0, baseline]);
  } finally {
    await main.evaluate(key => {
      const { left, right } = window[key];
      left.remove();
      right.remove();
      delete window[key];
    }, key);
  }
}, { tags: ['gui', 'web', 'debugger'], timeout_ms: 25000 });

tests.add('browser listeners keep shared workspace promises bounded during event bursts', async assert => {
  const { main } = gui_test_app;
  const failures = ['GUI listener shared rejection', 'GUI interval shared rejection'];
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'observe a shared pending promise once per real browser listener and interval',
    fun: async function(assert, failures) {
      const target = document.createElement('div');
      document.body.appendChild(target);
      const bridge = jsl.inter.execution.remote_ui;
      const promises = Object.keys(jsl.started_promises).length;
      const observers = bridge.callback_observers.size;
      try {
        for(const [index, reason] of failures.entries()) {
          let finish, reject, calls = 0;
          const pending = new Promise((resolve, fail) => { finish = resolve; reject = fail; });
          const callback = () => { calls++; return pending; };
          const interval = index === 1 ? window.setInterval(callback, 4) : undefined;
          if(interval === undefined) target.addEventListener('sample', callback);
          try {
            if(interval === undefined) {
              for(let i = 0; i < 100; i++) target.dispatchEvent(new window.Event('sample'));
              await assert.waitFor(() => calls === 100, 'all events reach the same workspace listener');
            } else {
              await assert.waitFor(() => calls >= 12, 'the real browser interval delivers repeated ticks');
            }
            assert.ok(Object.keys(jsl.started_promises).length - promises <= 2);
            reject(Error(reason));
            await new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
          } finally {
            finish();
            if(interval === undefined) target.removeEventListener('sample', callback);
            else window.clearInterval(interval);
          }
          await assert.waitFor(() => bridge.callback_observers.size === observers, 'the shared promise observer is released');
        }
        await new jsl._Promise(resolve => {
          const interval = window.setInterval(() => {
            window.clearInterval(interval);
            resolve();
            return jsl._Promise.resolve();
          }, 5);
        });
        assert.equal(bridge.callback_observers.size, observers);
      } finally {
        target.remove();
      }
    }
  }, assert, failures);
  await main.waitFor(failures => {
    const output = document.getElementById('command-window-messages').textContent;
    return failures.every(failure => output.includes(failure));
  }, 'each browser callback registration reports its shared failure', 10000, failures);
}, { tags: ['gui', 'web', 'debugger'], timeout_ms: 25000, expected_command_errors: [
  /^Error: GUI listener shared rejection(?:\r?\n|$)/, /^Error: GUI interval shared rejection(?:\r?\n|$)/
] });

tests.add('browser frame callbacks publish live workspace changes and suppress failures after their window closes', async assert => {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const key = '__jslab_gui_frame_callback_results';
  const row = '#workspace [variable="gui_browser_frame_value"] .col-2';
  const expected = ['GUI frame sync failure', 'GUI frame async failure', 'GUI frame thenable rejection', 'GUI frame getter failure'];
  await main.evaluate(key => {
    window[key] = { live: Promise.withResolvers(), retired: Promise.withResolvers(), interrupted: Promise.withResolvers(), thenReads: 0 };
  }, key);
  let wid;
  try {
    wid = await command.runWorkspaceTest({
      name: 'open real controls that schedule live and retiring browser frame callbacks',
      return_value: true,
      fun: async function(assert, key, expected) {
        const id = openWindow('blank.html');
        try {
          const view = getWindow(id);
          assert.equal(await view.ready, true);
          const { context, dom } = view;
          const state = window[key];
          globalThis.gui_browser_frame_value = 0;
          const add = (id, action) => {
            const button = dom.createElement('button');
            button.id = id;
            button.textContent = id;
            button.onclick = action;
            dom.body.appendChild(button);
          };
          add('show-frame-errors', () => {
            context.requestAnimationFrame(() => {
              globalThis.gui_browser_frame_value = 'sync failure';
              throw Error(expected[0]);
            });
            context.requestAnimationFrame(() => jsl._Promise.reject(Error(expected[1])));
            context.requestAnimationFrame(() => ({
              get then() {
                state.thenReads++;
                return (_resolve, reject) => reject(Error(expected[2]));
              }
            }));
            context.requestAnimationFrame(() => ({ get then() { throw Error(expected[3]); } }));
          });
          add('sample-frame-workspace', () => context.requestAnimationFrame(async () => {
            await state.live.promise;
            globalThis.gui_browser_frame_value = true;
          }));
          add('start-retiring-frame', () => context.requestAnimationFrame(async () => {
            globalThis.gui_browser_frame_value = 'waiting to close';
            try {
              await state.retired.promise;
            } finally {
              globalThis.gui_browser_frame_value = 99;
              state.retiredDone = true;
            }
          }));
          add('close-from-frame', () => context.requestAnimationFrame(() => {
            document.querySelector('[data-window-id=' + JSON.stringify(String(id)) + '] .web-window-system-action.close').click();
            throw Error('GUI closed frame sync failure');
          }));
          return id;
        } catch(error) {
          await closeWindow(id);
          throw error;
        }
      }
    }, assert, key, expected);
    const checkType = type => main.waitFor((row, type) => document.querySelector(row)?.textContent === type,
      'the Command Window workspace shows the ' + type + ' frame result', 10000, row, type);
    await command.withManagedWindow(wid, undefined, async surface => {
      await surface.click('#show-frame-errors');
      await checkType('string');
      await main.waitFor(expected => {
        const output = document.getElementById('command-window-messages').textContent;
        return expected.every(message => output.includes(message));
      }, 'the Command Window shows every live frame failure', 10000, expected);
      assert.equal(await main.evaluate(key => window[key].thenReads, key), 1);
      await surface.click('#sample-frame-workspace');
      await main.evaluate(key => window[key].live.resolve(), key);
      await checkType('boolean');
      await surface.click('#start-retiring-frame');
      await checkType('string');
      await surface.click('#close-from-frame');
    });
    await main.waitVisible('[data-window-id=' + JSON.stringify(String(wid)) + ']', false);
    await main.evaluate(key => window[key].retired.reject(Error('GUI closed frame async failure')), key);
    await main.waitFor(key => window[key].retiredDone, 'the closed window callback settles without publishing its change', 10000, key);
    await main.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await main.evaluate(row => document.querySelector(row)?.textContent, row), 'string');
    await command.runWorkspaceTest({
      name: 'start a browser frame that will settle after the workspace is interrupted',
      fun: function(_assert, key) {
        const state = window[key];
        window.requestAnimationFrame(() => {
          state.waitingForInterrupt = true;
          return state.interrupted.promise;
        });
      }
    }, assert, key);
    await main.waitFor(key => window[key].waitingForInterrupt, 'the frame is waiting on its browser promise', 10000, key);
    const marker = 'browser-frame-interruption-ready';
    await command.submitCommand(main, 'disp(' + JSON.stringify(marker) + '); while(true) {}');
    await command.interruptAtOutput(main, marker);
    await main.evaluate(key => window[key].interrupted.reject(Error('GUI interrupted frame failure')), key);
    await main.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  } finally {
    await main.evaluate(key => {
      window[key].live.resolve();
      window[key].retired.resolve();
      window[key].interrupted.resolve();
      delete window[key];
    }, key);
    if(await main.evaluate(() => win_main.evaluating)) {
      await main.evaluate(() => win_main.command_window.code_input.focus());
      await main.press('c', 2);
    }
    await command.runWorkspaceTest({
      name: 'close any frame fixture window and remove its workspace value',
      fun: async function(_assert, wid) {
        if(jsl.inter.windows.open_windows[wid]) await closeWindow(wid);
        delete globalThis.gui_browser_frame_value;
      }
    }, assert, wid ?? null);
  }
}, { tags: ['gui', 'web', 'debugger'], timeout_ms: 45000, expected_command_errors: [
  /^Error: GUI frame sync failure(?:\r?\n|$)/, /^Error: GUI frame async failure(?:\r?\n|$)/,
  /^Error: GUI frame thenable rejection(?:\r?\n|$)/, /^Error: GUI frame getter failure(?:\r?\n|$)/
] });

tests.add('browser window timers release callbacks and preserve the neighboring window on close', async (assert, fixtures) => {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const gate = fixtures['browser-window-callback-gate'];
  const ids = await command.runWorkspaceTest({
    name: 'open two Web windows and run their real frame and timer callbacks',
    return_value: true,
    fun: async function(assert) {
      const ids = [openWindow('blank.html'), openWindow('blank.html')];
      try {
        const views = ids.map(id => getWindow(id));
        for(const [index, view] of views.entries()) {
          assert.equal(await view.ready, true);
          await view.setSize(340, 230);
          await view.setPos(20 + index * 370, 20);
        }
        const [owner, peer] = views.map(view => view.context);
        const bridge = jsl.inter.execution.remote_ui;
        const baseline = { callbacks: bridge.callbacks.size, scheduled: bridge.scheduled.size };
        const state = globalThis.gui_web_window_timers = { owner, peer, baseline, obsolete: 0 };
        const obsolete = () => state.obsolete++;
        owner.setInterval(obsolete, 60000);
        state.peerInterval = peer.setInterval(obsolete, 60000);
        const receiver = bridge.constructor.encodeLocal(owner).id;
        const marker = {};
        let sameArgument = true, sameReceiver = true, timers = 0;
        for(let i = 0; i < 40; i++) owner.setTimeout(function(value) {
          sameArgument &&= value === marker;
          sameReceiver &&= bridge.constructor.encodeLocal(this).id === receiver;
          timers++;
        }, 0, marker);
        const timestamps = [];
        const request = owner.requestAnimationFrame;
        assert.equal(owner.requestAnimationFrame, request);
        const frame = request.bind(owner);
        for(let i = 0; i < 40; i++) frame(time => timestamps.push(time));
        await assert.waitFor(() => timers === 40 && timestamps.length === 40, 'the real browser delivers all frames and timeouts');
        assert.ok(sameArgument && sameReceiver);
        assert.ok(timestamps.every((time, index) => Number.isFinite(time) && (!index || time >= timestamps[index - 1])));
        assert.equal(bridge.callbacks.size, baseline.callbacks);
        assert.equal(bridge.scheduled.size, baseline.scheduled + 2);
        return ids;
      } catch(error) {
        for(const id of ids) await closeWindow(id);
        delete globalThis.gui_web_window_timers;
        throw error;
      }
    }
  }, assert);
  const selector = '[data-window-id=' + JSON.stringify(String(ids[0])) + ']';
  try {
    const countHostTimers = () => main.evaluate(ids => {
      const { worker_debugger, window_manager } = jslab_web;
      return ids.map(id => {
        const frame = window_manager.windows.get(String(id))?.iframe.contentWindow;
        return worker_debugger.remote.scheduled.get(frame)?.size ?? 0;
      });
    }, ids);
    assert.deepEqual(await countHostTimers(), [1, 1]);
    await gate.holdWindow(ids[0], 'remote-scheduled');
    await command.runWorkspaceTest({
      name: 'queue a real frame, idle callback, and interval tick from the window that will close',
      fun: function() {
        const state = gui_web_window_timers;
        state.owner.requestAnimationFrame(() => state.obsolete++);
        state.owner.requestIdleCallback(() => state.obsolete++, { timeout: 80 });
        state.owner.setInterval(() => state.obsolete++, 5);
      }
    }, assert);
    await gate.wait(3);
    await main.click(selector + ' .web-window-system-action.close');
    await main.waitVisible(selector, false);
    await gate.releaseRetired();
    assert.deepEqual(await countHostTimers(), [0, 1]);
    await command.runWorkspaceTest({
      name: 'verify close retires only its own timers, frames, and idle callbacks',
      fun: async function(assert) {
        const state = gui_web_window_timers;
        const { owner, peer, baseline, peerInterval } = state;
        const bridge = jsl.inter.execution.remote_ui;
        await assert.waitFor(() => bridge.scheduled.size === baseline.scheduled + 1, 'only the peer interval survives');
        assert.equal(owner.requestAnimationFrame(() => state.obsolete++), undefined);
        assert.equal(owner.requestIdleCallback(() => state.obsolete++), undefined);
        peer.clearTimeout(peerInterval);
        peer.clearInterval(peer.setTimeout(() => state.obsolete++, 100));
        const ticks = await new jsl._Promise(resolve => {
          let count = 0;
          const interval = peer.setInterval(() => {
            if(++count !== 2) return;
            peer.clearTimeout(interval);
            resolve(count);
          }, 5);
        });
        const frame = await new jsl._Promise(resolve => peer.requestAnimationFrame(resolve));
        const idle = await new jsl._Promise(resolve => peer.requestIdleCallback(resolve, { timeout: 80 }));
        assert.equal(ticks, 2);
        assert.equal(state.obsolete, 0);
        assert.ok(Number.isFinite(frame));
        assert.equal(typeof idle.didTimeout, 'boolean');
        assert.ok(Number.isFinite(idle.timeRemaining()) && idle.timeRemaining() >= 0);
        assert.equal(bridge.scheduled.size, baseline.scheduled);
        assert.equal(bridge.callbacks.size, baseline.callbacks);
      }
    }, assert);
    assert.deepEqual(await countHostTimers(), [0, 0]);
    await gate.holdWindow(ids[1], 'remote-scheduled');
    await command.runWorkspaceTest({
      name: 'start a peer interval while its first delivery is held',
      fun: function() {
        const state = gui_web_window_timers;
        state.coalesced = 0;
        state.interval = state.peer.setInterval(() => state.coalesced++, 5);
      }
    }, assert);
    await gate.wait(1);
    await main.evaluate(() => new Promise(resolve => setTimeout(resolve, 50)));
    assert.equal(await gate.count(), 1);
    await gate.release();
    await command.runWorkspaceTest({
      name: 'verify the interval resumes after the worker receives the held delivery',
      fun: async function(assert) {
        const state = gui_web_window_timers;
        await assert.waitFor(() => state.coalesced >= 2, 'the peer interval delivers a subsequent tick');
        state.peer.clearInterval(state.interval);
        assert.equal(jsl.inter.execution.remote_ui.scheduled.size, state.baseline.scheduled);
      }
    }, assert);
    assert.deepEqual(await countHostTimers(), [0, 0]);
  } finally {
    await command.runWorkspaceTest({
      name: 'close the remaining Web timer fixture windows',
      fun: async function(_assert, ids) {
        delete globalThis.gui_web_window_timers;
        for(const id of ids) if(jsl.inter.windows.open_windows[id]) await closeWindow(id);
      }
    }, assert, ids);
  }
}, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-window-callback-gate'], timeout_ms: 45000 });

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
    // The disconnect callback publishes before the worker completes its final device lookup.
    const disconnected = await client.evaluate('polling_test_pad.active;');
    GUI.eq(disconnected.success, true, disconnected.error);
    GUI.eq(disconnected.value, false);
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

tests.add('browser scheduler counts frame and idle requests once and clears timer aliases', async function(assert) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'schedule and cancel browser timers through the Command Window',
    fun: async function(assert) {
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
      assert.deepEqual(scheduled, [1, 1, 1, 1, 1]);
      assert.deepEqual(cleared, [0, 0, 0, 0, 0]);
      assert.deepEqual(delta(), cleared);
      assert.equal(cancelled, 0);
      assert.equal(deadline.timeRemaining(), 5);
      assert.ok(Number.isFinite(frame_time));
      assert.equal(arg, 42);

      let fired = 0;
      const delay = { valueOf() { jsl.inter.execution.clearWorkspaceResources(); return 5; } };
      const retired_interval = setInterval(() => { fired++; }, delay);
      try {
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 25));
        assert.deepEqual([fired, jsl.started_intervals.size], [0, 0]);
      } finally {
        clearInterval(retired_interval);
      }
    }
  }, assert);
}, { tags: ['gui', 'web', 'debugger'], timeout_ms: 25000 });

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
