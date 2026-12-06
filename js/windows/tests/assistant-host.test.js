/**
 * @file Assistant settings and Editor edits through the visible application
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('Assistant asks before editing a selection and stops sending after its credential is cleared', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const provider = fixtures['assistant-endpoint'];
  const confirmEdit = fixtures['assistant-confirmation'];
  const token = 'sk-jslab-assistant-edit-test';
  const native = Boolean(globalThis.gui_desktop);
  provider.expectCredential(token);
  const call = (id, name, args) => ({ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) });
  const result = request => JSON.parse(provider.requests[request].body.input[0].output);
  const input = '#assistant-input';
  const windowSelector = '[data-window-id="jslab-web-editor"]';

  await command.withAssistant(async assistant => {
    const send = async prompt => {
      await assistant.fill(input, prompt);
      await assistant.click('#assistant-send');
    };
    const waitReply = text => assistant.waitFor(text => !win_assistant.busy &&
      [...document.querySelectorAll('.assistant-message.assistant .assistant-message-text')].at(-1)?.textContent === text,
    'Assistant renders the reply ' + text, 15000, text);

    await command.withEditorScript('gui-assistant-approved-edit', 'void 99;', async (editor, filename, surface) => {
      const read = () => editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue(), filename);
      const message = await main.evaluate(() => language.currentString(660));
      const edits = [[true, 12], [false, 45]];
      if(native) edits.push([true, 77, true]);
      for(const [index, [accept, text, reload]] of edits.entries()) {
        await editor.click(surface + ' .CodeMirror-lines');
        if(reload) {
          await editor.press('s', 2);
          await editor.waitVisible('.tab[active].changed', false);
        }
        await editor.press('End');
        await editor.press('ArrowLeft');
        await editor.press('ArrowLeft', 8);
        await editor.press('ArrowLeft', 8);
        assert.equal(await editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0]
          .code_editor.getSelection(), filename), index ? '12' : '99');
        await main.click('#assistant-menu');
        const applied = accept && !reload;
        const reply = reload ? 'The original Editor was reloaded.' : applied ? 'The edit was applied.' : 'The edit was declined.';
        provider.reply({ id: 'assistant-edit-tool-' + index, output: [call('edit', 'replace_editor_selection', { text })] });
        provider.reply({ id: 'assistant-edit-reply-' + index, output_text: reply, output: [] });
        const confirmation = await confirmEdit(accept, () => send('Replace this selection with ' + text + '.'),
          reload ? () => command.reloadNativeEditor(editor, filename) : undefined);
        assert.deepEqual(confirmation, native ? { message, defaultId: 1, cancelId: 1 } : { message, type: 'confirm' });
        await waitReply(reply);
        assert.deepEqual(result(index * 2 + 1), { success: true, result: { applied } });
        assert.equal(await read(), 'void 12;');
      }
    });

    await main.click('#editor-menu');
    if(native) {
      await fixtures['editor-shutdown'].close();
    } else {
      await main.click(windowSelector + ' .web-window-action.close');
      await main.waitVisible(windowSelector, false);
    }

    await main.click('#assistant-menu');
    provider.reply({ id: 'assistant-editor-closed-tool', output: [call('context', 'get_application_context', {})] });
    provider.reply({ id: 'assistant-editor-closed-reply', output_text: 'There is no open document.', output: [] });
    await send('Which document is open?');
    await waitReply('There is no open document.');
    const request_count = native ? 8 : 6;
    assert.deepEqual(result(request_count - 1).result.editor, null);
    assert.ok(result(request_count - 1).result.main.current_path);
    assert.equal(provider.requests.length, request_count);
    assert.ok(provider.requests.every(request => request.credentialMatches));

    const status = '#openai-api-key-status';
    await main.click('#settings-menu');
    await main.waitVisible(status);
    assert.equal(await main.evaluate(() => document.querySelector('#settings-container .openai-api-key').value), '');
    await main.click('#settings-container .clear-openai-api-key');
    await main.waitVisible(status, false);
    await main.click('#settings-close');
    await main.waitVisible('#settings-container', false);
    await main.click('#assistant-menu');
    await send('Can you still send a request?');
    await assistant.waitFor(() => !win_assistant.busy && [...document.querySelectorAll('.assistant-message.error .assistant-message-text')]
      .at(-1)?.textContent === language.currentString(657), 'Assistant displays the missing-credential response');
    assert.equal(provider.requests.length, request_count);
  }, token);
}, { tags: ['gui', 'assistant'], timeout_ms: 65000,
  gui_overrides: ['assistant-endpoint', 'assistant-confirmation', ...(globalThis.gui_desktop ? ['editor-shutdown'] : [])] });

if(globalThis.gui_desktop) {
  tests.add('Assistant retires a pending Editor context when the native renderer reloads', async function(assert, fixtures) {
    const command = PRDC_JSLAB_GUI_TESTER;
    const provider = fixtures['assistant-endpoint'];
    const held = fixtures['native-assistant-context'];
    const token = 'sk-jslab-assistant-context-retirement';
    provider.expectCredential(token);
    await command.withEditorScript('gui-assistant-retired-context', 'const retiredContext = 1;', (editor, retired) =>
      command.withEditorScript('gui-assistant-current-context', 'const currentContext = 2;', async (_editor, replacement) => {
        await command.withAssistant(async assistant => {
          const requestContext = async (id, index) => {
            provider.reply({ id, output: [{ type: 'function_call', call_id: id, name: 'get_application_context', arguments: '{}' }] });
            provider.reply({ id: id + '-reply', output_text: 'Context checked.', output: [] });
            await assistant.fill('#assistant-input', 'Read the current Editor and workspace.');
            await assistant.click('#assistant-send');
            return async () => {
              const output = await assert.waitFor(() => provider.requests[index]?.body.input.find(item => item.call_id === id)?.output,
                'the real Assistant sends the context result to its provider', 10000);
              await assistant.waitFor(() => !win_assistant.busy, 'the Assistant finishes answering');
              return JSON.parse(output);
            };
          };
          await command.activateEditorScript(editor, retired);
          await held.hold();
          const first = await requestContext('retired-context', 1);
          try {
            assert.deepEqual(await assert.waitFor(held.status, 'the real Editor supplies its original context'), { path: retired });
            await command.reloadNativeEditor(editor, replacement);
            const result = await first();
            assert.equal(result.success, true);
            assert.ok(result.result.main.current_path);
            assert.equal(result.result.editor, null);
          } finally {
            await held.release();
          }
          const second = await requestContext('replacement-context', 3);
          const result = await second();
          assert.equal(result.success, true);
          assert.equal(result.result.editor.path, replacement);
          assert.equal(result.result.editor.code, 'const currentContext = 2;');
        }, token);
      }));
  }, { tags: ['gui', 'native-assistant-context'], gui_overrides: ['assistant-endpoint', 'native-assistant-context'], timeout_ms: 45000 });
}
