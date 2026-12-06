/**
 * @file JSLAB Assistant service tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('Assistant sends bounded live Editor and workspace context and resolves documentation tools', async function(assert, fixtures) {
  const { main, editor, scriptPath } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const endpoint = fixtures['assistant-endpoint'];
  const original_draft = await main.evaluate(() => win_main.command_window.code_input.getValue());
  const draft = '// pending command\n'.repeat(500);
  const source = '// Editor document used by the live Assistant\n'.repeat(740);
  const prefix = 'gui_assistant_context_value_';
  const token = 'sk-jslab-assistant-context-test';
  const target = scriptPath('gui-assistant-tool-target.jsl');
  const targetSource = 'var gui_assistant_opened_script = 17;';
  const call = (id, name, args) => ({ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) });
  endpoint.reply({ id: 'assistant-context-tools', output: [
    call('context', 'get_application_context', {}),
    call('category', 'get_help', { query: 'path', type: 'category' }),
    call('function', 'get_help', { query: 'disp', type: 'function' }),
    call('unknown', 'unavailable_test_tool', {})
  ] });
  endpoint.reply({ id: 'assistant-context-reply', output_text: 'Context and documentation received.', output: [] });
  endpoint.reply({ id: 'assistant-open-tool', output: [call('open', 'open_editor', { path: target })] });
  endpoint.reply({ id: 'assistant-open-reply', output_text: 'The requested document is open.', output: [] });
  endpoint.reply({ id: 'assistant-reset-reply', output_text: 'A new conversation started.', output: [] });
  endpoint.expectCredential(token);
  try {
    await command.runCommand(main, `writeFile(${JSON.stringify(target)}, ${JSON.stringify(targetSource)});
      for(let index = 0; index < 205; index++) globalThis[${JSON.stringify(prefix)} + index] = index;`, 'assistant-context-workspace-populated');
    await main.waitFor(prefix => win_main.workspace.data.filter(row => row[0]?.startsWith(prefix)).length === 205,
      'the Main window receives the full Workspace before truncating it for Assistant', 15000, prefix);
    await command.withEditorScript('gui-assistant-bounded-source', source, async (editor, file) => {
      await editor.evaluate(file => {
        const { code_editor: document } = win_editor.script_manager.getScriptByPath(file)[0];
        document.setSelection(document.posFromIndex(0), document.posFromIndex(17000));
      }, file);
      await command.withAssistant(async assistant => {
        const send = async (prompt, expected) => {
          await assistant.fill('#assistant-input', prompt);
          await assistant.click('#assistant-send');
          const response = await assistant.waitFor(expected => {
            const messages = [...document.querySelectorAll('.assistant-message.assistant .assistant-message-text, .assistant-message.error .assistant-message-text')];
            const latest = messages.at(-1);
            if(!win_assistant.busy && (latest?.textContent === expected || latest?.closest('.assistant-message.error'))) {
              return latest.textContent;
            }
          }, 'Assistant displays ' + expected, 15000, expected);
          assert.equal(response, expected);
        };
        await main.evaluate(draft => win_main.command_window.code_input.setValue(draft), draft);
        await send('Review my active document and workspace.', 'Context and documentation received.');
        assert.equal(endpoint.requests.length, 2);
        const reply = (id, request = 1) => JSON.parse(endpoint.requests[request].body.input.find(item => item.call_id === id).output);
        const context = reply('context');
        assert.equal(context.success, true);
        assert.equal(context.result.main.command_input, draft.slice(0, 8000));
        assert.equal(context.result.main.workspace.length, 200);
        assert.equal(context.result.editor.path, file);
        assert.equal(context.result.editor.code, source.slice(0, 32000));
        assert.equal(context.result.editor.selection, source.slice(0, 16000));
        const category = reply('category');
        assert.equal(category.success, true);
        assert.equal(JSON.parse(category.result).pathJoin.name, 'pathJoin');
        const functionHelp = reply('function');
        assert.equal(functionHelp.success, true);
        assert.equal(JSON.parse(functionHelp.result).name, 'disp');
        assert.deepEqual(reply('unknown'), { success: false, error: 'Unknown Assistant tool.' });

        await send('Open the test document.', 'The requested document is open.');
        await command.activateEditorScript(editor, target);
        assert.equal(await editor.evaluate(target => win_editor.script_manager.getScriptByPath(target)[0].code_editor.getValue(), target), targetSource);
        assert.deepEqual(reply('open', 3), { success: true, result: true });
        assert.equal(endpoint.requests[2].body.previous_response_id, 'assistant-context-reply');
        await main.click('#assistant-menu');
        await assistant.click('#assistant-clear');
        await assistant.waitVisible('.assistant-message', false);
        await send('Start a separate conversation.', 'A new conversation started.');
        assert.equal(Object.hasOwn(endpoint.requests[4].body, 'previous_response_id'), false);
        assert.equal(endpoint.requests.length, 5);
        assert.ok(endpoint.requests.every(request => request.credentialMatches));
      }, token);
    });
  } finally {
    try {
      await command.closeEditorScript(editor, target);
    } finally {
      try {
        await command.runCommand(main, `if(existFile(${JSON.stringify(target)})) deleteFile(${JSON.stringify(target)});
          for(let index = 0; index < 205; index++) delete globalThis[${JSON.stringify(prefix)} + index];`, 'assistant-context-workspace-restored');
      } finally {
        await main.evaluate(draft => win_main.command_window.code_input.setValue(draft), original_draft);
      }
    }
  }
}, { tags: ['gui', 'assistant'], gui_overrides: ['assistant-endpoint'], timeout_ms: 60000 });
