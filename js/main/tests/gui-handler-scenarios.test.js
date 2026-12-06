/**
 * @file Desktop GUI event paths missing from the initial interaction suite
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  tests.add('Command Window completes real symbols and dismisses the signature when input changes or loses focus', async function(assert) {
    const { main } = gui_test_app;
    const input = '#command-window-input-container .CodeMirror';
    const hint = '.jslab-argument-hint';
    try {
      await main.click(input);
      await main.press('Escape');
      await main.type('Math.sqrt(4);');
      await main.waitVisible('.CodeMirror-hints', false);
      await main.press('Escape');
      for(const [source, completion] of [['presentation', 'makeOnlinePresentation'], ['Math.unc', 'trunc']]) {
        await main.type(source);
        await main.waitFor(completion => [...document.querySelectorAll('.CodeMirror-hint')]
          .some(item => item.textContent === completion), 'autocomplete includes ' + completion, 5000, completion);
        await main.press('Escape');
        // Escape dismisses the completion popup and can then clear the underlying prompt.
        await main.press('Escape');
      }
      const signature = async () => {
        await main.type('makeOnlinePresentation(');
        await main.press(' ', 2);
        await main.waitVisible(hint);
        assert.ok(await main.evaluate(hint => document.querySelector(hint).textContent.includes('makeOnlinePresentation'), hint));
      };
      await signature();
      await main.press('Backspace');
      await main.waitVisible(hint, false);
      await main.press('Escape');
      await signature();
      await main.click('#right-panel .panel-title');
      await main.waitVisible(hint, false);
    } finally {
      await main.click(input);
      await main.press('Escape');
    }
  }, { tags: ['gui', 'main-handler-migration', 'editor-input-migration'], timeout_ms: 30000 });

  tests.add('A source link printed in the Command Window opens the correct line in the Editor', async function(assert) {
    const { main, editor, scriptPath } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const filename = scriptPath('gui-terminal-source-link.jsl');
    const source = 'const a = 1;\n  const b = 2;\na + b;\n';
    const quotedPath = JSON.stringify(filename);
    await command.runCommand(main, 'writeFile(' + quotedPath + ', ' + JSON.stringify(source) + ');', 'terminal-source-created');
    try {
      const location = filename + ':2:3: rendered diagnostic';
      await command.runCommand(main, 'disp(replaceEditorLinks(' + JSON.stringify(location) + '));', 'terminal-source-link-ready');
      const link = await main.waitFor(filename => {
        const link = [...document.querySelectorAll('#command-window-messages span.open-editor')]
          .find(link => link.getAttribute('file_path') === filename);
        if(link) return '#command-window-messages span.open-editor[file_path=' + CSS.escape(filename) + ']';
      }, 'the real formatted source link appears', 5000, filename);
      await main.click(link);
      await editor.waitFor(filename => {
        const manager = globalThis.win_editor?.script_manager;
        const [script] = manager?.getScriptByPath(filename) || [];
        const cursor = script?.code_editor.getCursor();
        return script && manager.active_tab === script.tab && cursor.line === 1 && cursor.ch === 2;
      }, 'the source link navigates to line two, column three of the real file', 10000, filename);
      assert.equal(await editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue(),
        filename), source);
      await editor.evaluate(() => {
        win_editor.editor.disp('GUI Editor message routing', false);
        win_editor.editor.dispInternal('GUI internal message routing', false);
        win_editor.editor.errorInternal('GUI internal error routing');
      });
      const messages = await main.waitFor(() => {
        const rows = [...document.querySelectorAll('#command-window-messages .system-in')]
          .filter(row => /GUI (Editor message|internal message|internal error) routing/.test(row.textContent));
        if(rows.length === 3) return rows.map(row => {
          const timestamp = row.querySelector('.timestamp')?.textContent || '';
          return { text: row.textContent.slice(timestamp.length).trim(), level: row.querySelector('.error, .log')?.className || '' };
        });
      }, 'the Command Window renders all three Editor messages');
      assert.deepEqual(messages, [
        { text: 'Editor: GUI Editor message routing', level: 'log' },
        { text: 'GUI internal message routing', level: '' },
        { text: 'GUI internal error routing', level: 'error' }
      ]);
    } finally {
      const tab = await editor.evaluate(filename => {
        if(globalThis.win_editor?.script_manager.getScriptByPath(filename)[0]) return '.tab[title=' + CSS.escape(filename) + ']';
      }, filename).catch(() => undefined);
      if(tab) {
        await editor.click(tab + ' .tab-close');
        await editor.waitVisible(tab, false);
      }
      await command.runCommand(main, 'deleteFile(' + quotedPath + ');', 'terminal-source-removed');
    }
  }, { tags: ['gui', 'editor-input-migration', 'editor-message-routing'], timeout_ms: 35000,
    expected_command_errors: ['GUI internal error routing'] });

  tests.add('Main and Editor report real uncaught errors and rejected promises and remain usable', async function(assert) {
    const { main, editor } = gui_test_app;
    await main.click('#editor-menu');
    await editor.waitVisible('.tab[active]');
    for(const [surface, name] of [[main, 'Main'], [editor, 'Editor']]) {
      await surface.evaluate(name => {
        setTimeout(() => { throw new Error(name + ' GUI error probe'); }, 0);
      }, name);
      await main.waitFor(name => document.querySelector('#command-window-messages').textContent.includes(name + ' GUI error probe'),
        name + ' uncaught error appears in the Command Window', 5000, name);
      await surface.evaluate(name => {
        setTimeout(() => { void Promise.reject(new Error(name + ' GUI rejection probe')); }, 0);
      }, name);
      await main.waitFor(name => document.querySelector('#command-window-messages').textContent.includes(name + ' GUI rejection probe'),
        name + ' rejected promise appears in the Command Window', 5000, name);
    }
    await editor.waitVisible('.tab[active]');
    const output = await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async () => {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'disp(641 + 17);', 'gui-renderers-still-work');
    });
    assert.ok(output.includes('658'));
  }, { tags: ['gui', 'main-handler-errors'], timeout_ms: 25000, expected_command_errors: [
    /^Error: Main GUI error probe\n/,
    /^Error: Main GUI rejection probe\n/,
    /^Error: Editor GUI error probe\n/,
    /^Error: Editor GUI rejection probe\n/
  ] });

  tests.add('A module worker handles messages queued during startup and releases its registration on termination', async function(assert) {
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name: 'run a worker module through the Command Window',
      fun: async function(assert, directory) {
        const filename = pathJoin(directory, 'handler-worker.js');
        writeFile(filename, 'class PRDC_WORKER {\n' +
          '  ping(message) { postMessage({ answer: message.value * 2 }); }\n' +
          '  finish() { postMessage(42); close(); close(); }\n' +
          '}\nexports.PRDC_WORKER = PRDC_WORKER;');
        const worker = initWorker(filename);
        const replies = [];
        let failure;
        worker.onmessage = event => replies.push(event.data);
        worker.onerror = event => { failure = event.message; };
        try {
          worker.postMessage({ method: 'ping', value: 9 });
          worker.postMessage({ method: 'ping', value: 21 });
          await assert.waitFor(() => replies.length === 2 || failure, 'the worker processes its queued messages');
          assert.equal(failure, undefined);
          assert.deepEqual(replies, [{ answer: 18 }, { answer: 42 }]);
        } finally {
          await worker.terminate();
        }
        assert.equal(jsl.inter.execution.workers.has(worker), false);

        const selfClosing = initWorker(filename);
        let value;
        selfClosing.onmessage = event => { value = event.data; };
        try {
          selfClosing.postMessage({ method: 'finish' });
          await assert.waitFor(() => value === 42 && !jsl.inter.execution.workers.has(selfClosing),
            'the worker delivers its final message and unregisters when it closes itself');
        } finally {
          await selfClosing.terminate();
        }
      },
      workspace_directory: {}
    }, assert);
  }, { tags: ['gui', 'main-handler-workers'], timeout_ms: 35000 });
}
