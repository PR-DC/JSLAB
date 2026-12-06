/**
 * @file Assistant provider requests and workspace tools through both GUIs
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('Assistant sends scientific tool results and application context to its provider', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const endpoint = fixtures['assistant-endpoint'];
  const token = 'sk-jslab-assistant-tools-test';
  endpoint.expectCredential(token);
  endpoint.reply({ id: 'assistant-tool', output: [
    { type: 'function_call', call_id: 'calculate', name: 'evaluate_code', arguments: '{"code":"var assistant_test_value = 2 + 3;"}' },
    { type: 'function_call', call_id: 'context', name: 'get_application_context', arguments: '{}' }
  ] });
  endpoint.reply({ id: 'assistant-reply', output_text: 'The result is 5.', output: [] });
  try {
    await PRDC_JSLAB_GUI_TESTER.withAssistant(async assistant => {
      assert.ok(await assistant.evaluate(() => !!window.win_assistant), 'the tester can inspect the live Assistant document');
      assert.equal(await main.evaluate(() => document.querySelector('#settings-container .openai-api-key').value), '');
      if(!globalThis.gui_desktop) {
        assert.equal(await main.evaluate(token => JSON.stringify(localStorage).includes(token), token), false);
      }
      await assistant.fill('#assistant-input', 'Calculate 2+3.');
      await assistant.click('#assistant-send');
      const response = await assistant.waitFor(() => !win_assistant.busy &&
        document.querySelector('.assistant-message.assistant .assistant-message-text, .assistant-message.error .assistant-message-text')?.textContent,
        'Assistant displays the provider reply');
      assert.equal(response, 'The result is 5.');
      assert.equal(endpoint.requests.length, 2);
      assert.ok(endpoint.requests.every(request => request.credentialMatches));
      const followup = endpoint.requests[1].body;
      assert.equal(followup.previous_response_id, 'assistant-tool');
      assert.equal(JSON.parse(followup.input.find(call => call.call_id === 'calculate').output).success, true);
      const context = JSON.parse(followup.input.find(call => call.call_id === 'context').output);
      assert.equal(context.success, true);
      assert.equal(context.result.main.current_path, await main.evaluate(() => win_main.folder_navigation.current_path));
      assert.ok(Array.isArray(context.result.main.workspace));
      await main.waitVisible('#workspace [variable="assistant_test_value"]');
      await assistant.click('#assistant-clear');
      await assistant.waitVisible('.assistant-message', false);

      endpoint.reply({ error: { message: 'Invalid test credential.' } }, 401);
      await assistant.fill('#assistant-input', 'Start a new conversation.');
      await assistant.click('#assistant-send');
      const rejected = await assistant.waitFor(() => !win_assistant.busy &&
        document.querySelector('.assistant-message.error .assistant-message-text')?.textContent,
      'Assistant displays the provider rejection');
      assert.equal(rejected, 'Invalid test credential.');
      assert.equal(await assistant.evaluate(token => document.body.textContent.includes(token), token), false);
      assert.equal(endpoint.requests.length, 3);
      assert.equal(endpoint.requests[2].credentialMatches, true);
      assert.equal(Object.hasOwn(endpoint.requests[2].body, 'previous_response_id'), false);
    }, token);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.assistant_test_value;', 'assistant-tools-workspace-cleaned');
  }
}, { tags: ['gui', 'assistant'], gui_overrides: ['assistant-endpoint'], timeout_ms: 45000 });
