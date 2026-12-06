/**
 * @file Assistant window controller interaction tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  tests.add('Assistant controls retain timestamps, language and conversation state', async function(assert) {
    const { main } = gui_test_app;
    const previous = await main.evaluate(() => language.lang);
    const select = async code => {
      await main.click('#settings-menu');
      await main.selectOption('#settings-container .set-language', code);
      await main.press('Escape');
      await main.waitVisible('#settings-container', false);
    };
    try {
      await PRDC_JSLAB_GUI_TESTER.withAssistant(async assistant => {
        const initial = await assistant.evaluate(() => [win_assistant.show_timestamp, win_assistant.autoscroll]);
        const prompt = 'Keep this conversation';
        await assistant.fill('#assistant-input', prompt);
        await assistant.click('#assistant-send');
        await assistant.waitFor(() => !win_assistant.busy && !!document.querySelector('.assistant-message.error'),
          'Assistant displays the completed missing-key response');
        await assistant.waitFocused('#assistant-input');
        try {
          for(const [selector, key, expected] of [['#assistant-timestamp', 'assistant-show-timestamp', !initial[0]],
            ['#assistant-autoscroll', 'assistant-autoscroll', !initial[1]]]) {
            await assistant.hover(selector);
            await assistant.click(selector);
            await assistant.waitFor((selector, key, expected) =>
              document.querySelector(selector).classList.contains('active') === expected &&
              win_assistant.store.get(key) === expected, key + ' is applied and saved', 5000, selector, key, expected);
          }
          const stamp = await assistant.evaluate(() => document.querySelector('.assistant-message.user').dataset.timestamp);
          assert.ok(/^\d{2}:\d{2}:\d{2}\.\d{3}$/.test(stamp));
          await select('rs');
          await assistant.waitFor(() => document.querySelector('.assistant-message.user')?.getAttribute('aria-label') === 'Vi',
            'Assistant user label follows the language setting');
          assert.equal(await assistant.evaluate(() => document.querySelector('.assistant-message.user .assistant-message-text').textContent), prompt);
          await assistant.click('#assistant-clear');
          await assistant.waitVisible('.assistant-message', false);
        } finally {
          if(await assistant.evaluate(() => win_assistant.show_timestamp) !== initial[0]) await assistant.click('#assistant-timestamp');
          if(await assistant.evaluate(() => win_assistant.autoscroll) !== initial[1]) await assistant.click('#assistant-autoscroll');
        }
      });
    } finally {
      await select(previous);
    }
  }, { tags: ['gui', 'assistant'], timeout_ms: 30000 });

  tests.add('Assistant sends prompts and displays a concise localized missing-key error', async function(assert) {
    await PRDC_JSLAB_GUI_TESTER.withAssistant(async assistant => {
      await assistant.fill('#assistant-input', 'Help me');
      await assistant.press('Enter');
      await assistant.waitFor(() => !!document.querySelector('.assistant-message.error') && !win_assistant.busy,
        'localized missing-key response');
      const result = await assistant.evaluate(() => ({
        prompt: document.querySelector('.assistant-message.user .assistant-message-text').textContent,
        error: document.querySelector('.assistant-message.error .assistant-message-text').textContent,
        expected: language.currentString(657),
        disabled: document.getElementById('assistant-input').disabled,
        status: document.querySelectorAll('.assistant-message.status').length
      }));
      assert.equal(result.prompt, 'Help me');
      assert.equal(result.error, result.expected);
      assert.equal(result.disabled, false);
      assert.equal(result.status, 0);
    });
  }, { tags: ['gui', 'assistant'], timeout_ms: 25000 });

  tests.add('Assistant exports the conversation and routes keyboard and stop controls', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const endpoint = fixtures['assistant-endpoint'];
    const picker = fixtures['file-picker'];
    const waitForOutput = marker => main.waitFor(marker => [...document.querySelectorAll('#command-window-messages .data-in')]
      .some(row => row.textContent.includes(marker)), 'Command Window shows ' + marker, 10000, marker);
    await command.withAssistant(async assistant => {
      const prompts = ['Export this conversation', 'Cancel this keyboard prompt'];
      for(const [index, prompt] of prompts.entries()) {
        await assistant.fill('#assistant-input', prompt);
        await assistant.press('Enter');
        const request = await assert.waitFor(() => endpoint.requests[index], 'the provider receives the Assistant prompt');
        assert.ok(JSON.stringify(request.body.input).includes(prompt));
        if(index === 0) await assistant.click('#assistant-stop');
        else await assistant.press('Escape');
        await assert.waitFor(() => request.disconnected, 'the provider observes the canceled request');
        await assistant.waitFor(() => !win_assistant.busy, 'Assistant becomes idle after cancellation');
        assert.equal(await assistant.evaluate(() => document.querySelectorAll('.assistant-message.error').length), 0);
      }
      await assistant.fill('#assistant-input', 'Leave the independent workspace command running.');
      await assistant.click('#assistant-send');
      const pending = await assert.waitFor(() => endpoint.requests[2], 'the third provider request remains pending');
      const independentStarted = 'assistant-independent-command-started';
      const independentDone = 'assistant-independent-command-completed';
      await command.submitCommand(main, 'disp(' + JSON.stringify(independentStarted) + '); await waitMSeconds(2500); disp(' +
        JSON.stringify(independentDone) + ');');
      await waitForOutput(independentStarted);
      assert.equal(await main.evaluate(() => win_main.evaluating), true);
      await assistant.click('#assistant-stop');
      await assert.waitFor(() => pending.disconnected, 'stopping Assistant disconnects its own provider request');
      await waitForOutput(independentDone);
      await assistant.waitFor(() => !win_assistant.busy, 'Assistant becomes idle after leaving the unrelated command running');

      endpoint.reply({ id: 'assistant-scientific-cancel', output: [{ type: 'function_call', call_id: 'wait',
        name: 'evaluate_code', arguments: JSON.stringify({
          code: 'disp("assistant-owned-command-started"); await waitSeconds(60); disp("assistant-owned-command-completed");'
        }) }] });
      await assistant.fill('#assistant-input', 'Start a long workspace calculation.');
      await assistant.click('#assistant-send');
      await waitForOutput('assistant-owned-command-started');
      await assistant.click('#assistant-stop');
      await assistant.waitFor(() => !win_assistant.busy, 'Assistant releases its owned workspace command');
      await command.runCommand(main, 'disp(21 * 2);', 'assistant-owned-command-canceled-next-command-ran');
      assert.equal(await main.evaluate(() => [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(row => row.textContent.includes('assistant-owned-command-completed'))), false);

      const title = await assistant.evaluate(() => language.currentString(671));
      await filePickerHostCommand(main, picker, 'prepare', 'save', 'select', title);
      await assistant.click('#assistant-save');
      const contents = await assert.waitFor(async () => {
        try {
          return await filePickerHostCommand(main, picker, 'read-save');
        } catch(error) {
          if(!/ENOENT/.test(error.message)) throw error;
          return false;
        }
      }, 'the transcript is written to the selected file');
      for(const prompt of prompts) assert.ok(contents.includes(prompt));
      await assistant.click('#assistant-to-bottom');
      await assistant.waitFocused('#assistant-input');
    }, 'sk-jslab-gui-test');
  }, { tags: ['gui', 'assistant'], gui_overrides: ['assistant-endpoint', 'file-picker'], timeout_ms: 55000 });
}
