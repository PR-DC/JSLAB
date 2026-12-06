/**
 * @file Command Window keyboard history, message actions and focus behavior
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

const input = '#command-window-input-container .CodeMirror';
const history_dialog = '#command-window-history';
const settings_dialog = '#command-window-settings';
const log_dialog = '#command-window-log';
const older = '40 + 1';
const newer = '40 + 2';
const draft = 'draft;';
const options = { tags: ['gui', 'command-history'], timeout_ms: 25000 };

/** Runs a scenario with the same two previously evaluated commands. */
async function withCommandHistory(action) {
  const { main } = gui_test_app;
  const previous = await main.evaluate(() => ({
    full: win_main.command_history.full_history,
    recall: win_main.command_history.history,
    input: win_main.command_window.code_input.getValue()
  }));
  try {
    await main.click(input);
    await main.press('F7', 1);
    for(const command of [older, newer]) {
      await PRDC_JSLAB_GUI_TESTER.submitCommand(main, command);
      await main.waitFor(command => !win_main.evaluating && win_main.command_history.history[0] === command,
        'Command Window evaluated ' + command, 10000, command);
    }
    await main.click(input);
    await main.waitFocused(input + ' textarea');
    await action(main);
  } finally {
    for(const dialog of [history_dialog, settings_dialog, log_dialog]) {
      if(await main.evaluate(dialog => !!document.querySelector(dialog)?.getClientRects().length, dialog)) {
        await main.click(dialog + ' ' + (dialog === history_dialog ? '.history-close' : '.options-close'));
      }
    }
    await main.evaluate(previous => {
      const history = win_main.command_history;
      history.full_history = previous.full;
      history.history = previous.recall;
      history.renderHistory();
      history.saveHistory();
      win_main.command_window.code_input.setValue(previous.input);
      win_main.command_window.resetHistoryIndex();
    }, previous);
  }
}

/** Waits for a history navigation shortcut to update the real command input. */
async function readAfterKey(main, key, expected, modifiers = 0) {
  await main.press(key, modifiers);
  await main.waitFor(expected => win_main.command_window.code_input.getValue() === expected,
    'Command Window input after ' + key, 5000, expected);
}

/** Waits for a recalled command to finish and checks the text printed by the workspace. */
async function expectRecalledResult(main, assert, key) {
  const output = await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async () => {
    await main.press(key);
    await main.waitFor(() => !win_main.evaluating, 'recalled command completed');
  });
  assert.ok(output.includes('ans = 42'), 'The recalled command displays its evaluated answer');
}

if(globalThis.gui_test_app) {
  tests.add('Command Window history shortcuts preserve drafts and Escape clears input', async function(assert) {
    await withCommandHistory(async main => {
      await main.type(draft);
      for(const [key, value, modifiers] of [['ArrowUp', newer], ['ArrowUp', older], ['ArrowDown', newer], ['ArrowDown', draft],
        ['p', newer, 2], ['p', older, 2], ['n', newer, 2], ['n', draft, 2], ['PageUp', older], ['PageDown', newer], ['Escape', '']]) {
        await readAfterKey(main, key, value, modifiers);
      }
      assert.equal(await main.evaluate(() => win_main.command_window.i_history), -1);
    });
  }, options);

  tests.add('F7 history dialog supports selection, navigation, dismissal and execution', async function(assert) {
    await withCommandHistory(async main => {
      await main.press('F7');
      await main.waitFocused(history_dialog);
      assert.deepEqual(await main.evaluate(dialog => [...document.querySelectorAll(dialog + ' li')]
        .map(entry => entry.textContent), history_dialog), [newer, older]);
      for(const [key, value] of [['PageDown', older], ['PageUp', newer], ['ArrowDown', older], ['ArrowUp', newer]]) {
        await readAfterKey(main, key, value);
      }
      await main.click(history_dialog + ' .history-close');
      await main.waitVisible(history_dialog, false);
      for(const close of ['Escape', 'Enter']) {
        await main.press('F7');
        await main.waitFocused(history_dialog);
        await main.click(history_dialog + ' li:first-child');
        assert.equal(await main.evaluate(dialog => document.querySelector(dialog + ' li.active')?.textContent, history_dialog), newer);
        if(close === 'Enter') await expectRecalledResult(main, assert, close);
        else await main.press(close);
        await main.waitVisible(history_dialog, false);
      }
    });
  }, options);

  tests.add('F3 repeats the newest command and Alt+F7 clears recall history', async function(assert) {
    await withCommandHistory(async main => {
      await expectRecalledResult(main, assert, 'F3');
      await main.click(input);
      await main.press('F7', 1);
      await main.press('F7');
      await main.waitVisible(history_dialog + ' .history-empty');
    });
  }, options);

  tests.add('History panel recalls a command and clears saved history from its toolbar', async function(assert) {
    await withCommandHistory(async main => {
      const newest = '#command-history > div:last-child';
      await main.click(newest);
      assert.equal(await main.evaluate(() => win_main.command_window.code_input.getValue()), newer);
      const output = await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async () => {
        await main.doubleClick(newest);
        await main.waitFor(() => !win_main.evaluating, 'the selected command completed');
      });
      assert.ok(output.includes('ans = 42'));
      await main.click('#command-history-options .clear');
      assert.deepEqual(await main.evaluate(() => ({
        rows: document.getElementById('command-history').childElementCount,
        history: win_main.command_history.history,
        saved: win_main.platform.store.get('full_history')
      })), { rows: 0, history: [], saved: [] });
    });
  }, { ...options, tags: [...options.tags, 'terminal-controls'] });

  tests.add('Command Window settings and log dialogs support toolbar and keyboard controls', async function(assert) {
    const { main } = gui_test_app;
    const original = await main.evaluate(() => {
      const { command_window, platform: { store } } = win_main;
      return { limit: String(command_window.N_messages_max), saved: store.get('N_messages_max'), had: store.has('N_messages_max') };
    });
    try {
      for(const [name, key, dialog, modifiers] of [['settings', 's', settings_dialog, 2], ['log', 'l', log_dialog, 10]]) {
        await main.click('#command-window-options .' + name);
        await main.waitFocused(dialog);
        await main.click(dialog + ' .options-close');
        await main.waitVisible(dialog, false);
        await main.waitFocused(input + ' textarea');
        await main.press(key, modifiers);
        await main.waitFocused(dialog);
        await main.press('Escape');
        await main.waitVisible(dialog, false);
      }

      for(const requested of [1, 1000000]) {
        await main.click('#command-window-options .settings');
        await main.fill(settings_dialog + ' .N-messages-max', String(requested));
        await main.click(settings_dialog + ' .change-settings');
        await main.waitVisible(settings_dialog, false);
        const limit = await main.evaluate(() => {
          const { command_window, platform: { store } } = win_main;
          return {
            current: command_window.N_messages_max,
            minimum: command_window.min_messages_max,
            effective: command_window.getEffectiveDomLimit(),
            hard_cap: command_window.message_buffer.dom_messages_hard_cap,
            saved: Number(store.get('N_messages_max'))
          };
        });
        const expected = Math.max(requested, limit.minimum);
        assert.equal(limit.current, expected);
        assert.equal(limit.saved, expected);
        assert.equal(limit.effective, Math.min(expected, limit.hard_cap));
      }
    } finally {
      for(const dialog of [settings_dialog, log_dialog]) {
        if(await main.evaluate(dialog => $(dialog).is(':visible'), dialog)) await main.click(dialog + ' .options-close');
        await main.waitVisible(dialog, false);
      }
      await main.evaluate(original => {
        const { command_window, platform: { store } } = win_main;
        command_window.N_messages_max = Number(original.limit);
        $('#command-window-settings .N-messages-max').val(original.limit);
        if(original.had) store.set('N_messages_max', original.saved);
        else store.delete('N_messages_max');
      }, original);
    }
  }, { ...options, tags: [...options.tags, 'terminal-controls'] });

  tests.add('Command Window timestamp and autoscroll buttons update and persist both states', async function(assert) {
    const { main } = gui_test_app;
    for(const [name, property] of [['timestamp', 'show_timestamp'], ['autoscroll', 'autoscroll']]) {
      const button = '#command-window-options .' + name;
      const read = () => main.evaluate((button, property) => ({
        current: win_main.command_window[property],
        saved: win_main.platform.store.get(property),
        active: document.querySelector(button).classList.contains('active')
      }), button, property);
      const original = (await read()).current;
      try {
        await main.click(button);
        assert.deepEqual(await read(), { current: !original, saved: !original, active: !original });
        await main.click(button);
        assert.deepEqual(await read(), { current: original, saved: original, active: original });
      } finally {
        if((await read()).current !== original) await main.click(button);
      }
    }
  }, { ...options, tags: [...options.tags, 'terminal-controls'] });

  tests.add('Command Window submits from the button and keyboard and restores focus from the output', async function() {
    await withCommandHistory(async main => {
      const selector = input + ' textarea';
      const messages = '#command-window-messages';
      for(const [source, result, submit] of [['500 + 7', 'ans = 507', () => main.press('Enter')],
        ['500 + 9', 'ans = 509', () => main.click('#command-window-input-submit-cont')]]) {
        await main.click(input);
        await main.type(source);
        await submit();
        await main.waitFor((source, result, messages) => !win_main.evaluating &&
          win_main.command_history.history[0] === source && win_main.command_window.code_input.getValue() === '' &&
          document.querySelector(messages).textContent.includes(result), 'Command is evaluated and recalled', 10000,
        source, result, messages);
      }
      await main.click('#command-window-options .to-bottom');
      await main.waitFocused(selector);
      await main.click('#command-window-options .clear');
      await main.waitFor(messages => !document.querySelector(messages).textContent.includes('ans = 509'),
        'the toolbar clears the command output', 5000, messages);
      for(const selector_to_click of ['#command-window', '#command-window-input-container']) {
        await main.click(selector_to_click);
        await main.waitFocused(selector);
      }
    });
  }, { ...options, tags: [...options.tags, 'terminal-controls'] });

  tests.add('Command Window Ctrl+L and Ctrl+K clear output without clearing input', async function(assert) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const output = '#command-window-messages';
    const object = output + ' .data-in .jslab-console-value[data-object-id]';
    const issued = new Set();
    for(const action of ['l', 'k', 'toolbar', 'clc', 'clear']) {
      const marker = 'remove-command-output-' + randomUUID();
      await tester.runCommand(main, 'disp({ nested: { answer: 42 } });', marker);
      const id = await main.evaluate(selector => Array.from(document.querySelectorAll(selector)).at(-1)?.dataset.objectId, object);
      assert.ok(id && !issued.has(id));
      issued.add(id);
      const row = object + '[data-object-id=' + JSON.stringify(id) + ']';
      await main.click(row + ' > .jslab-console-toggle');
      await main.waitFor(row => [...document.querySelectorAll(row + ' .jslab-console-property-name')]
        .some(property => property.textContent === 'nested'), 'the displayed object can be expanded', 5000, row);

      if(action === 'l' || action === 'k') {
        await main.click(input);
        try {
          await main.type(draft);
          await readAfterKey(main, action, draft, 2);
        } finally {
          await main.press('Escape');
        }
      } else if(action === 'toolbar') {
        await main.click('#command-window-options .clear');
      } else {
        await tester.runCommand(main, 'void ' + action + ';', 'console-object-cleared-' + action);
      }
      if(action !== 'clear') {
        await main.waitFor((output, marker) => !document.querySelector(output).textContent.includes(marker),
          'the clear action removes the previous output', 5000, output, marker);
      }
      await tester.runWorkspaceTest({
        name: 'the cleared Command Window object handle expires',
        fun: async function(assert, id) {
          await assert.waitFor(() => !jsl.inter.format._consoleProperties(id).success,
            'the previous console handle to become unavailable');
        }
      }, assert, id);
    }
  }, { ...options, timeout_ms: 45000 });

  tests.add('command source keeps literal HTML and line breaks as source text', async function(assert) {
    const { main } = gui_test_app;
    const source = 'disp("<b>literal</b>");\nvoid "second line";';
    const marker = 'command-literal-source-' + randomUUID();
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, source, marker);
    const result = await main.evaluate(marker => {
      const entry = [...document.querySelectorAll('#command-window-messages .data-out')].find(row => row.textContent.includes(marker));
      return { text: entry?.textContent, bold_html: !!entry?.querySelector('b') };
    }, marker);
    assert.equal(result.bold_html, false);
    assert.ok(result.text?.includes(source));
  }, options);

  tests.add('message snippets execute and external links reach the host', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const link = fixtures['external-link'];
    const marker = 'command-output-snippet-' + randomUUID();
    await main.evaluate((url, marker) => {
      const row = document.createElement('div');
      row.id = 'gui-command-message-actions';
      const snippet = document.createElement('span');
      snippet.className = 'eval-code';
      snippet.textContent = 'disp(' + JSON.stringify(marker) + ');';
      const link = document.createElement('a');
      link.href = url;
      link.textContent = 'Open external link';
      row.append(snippet, document.createElement('br'), link);
      const command_window = win_main.command_window;
      command_window.addMessage('data-in', row.outerHTML, 'Command Window link fixture');
      command_window.scrollToBottom(true);
    }, link.url, marker);
    try {
      await main.click('#gui-command-message-actions a');
      assert.deepEqual(await link.calls(), link.desktop ? [[link.url]] : [[link.url, '_blank', 'noopener']]);
      const output = await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async () => {
        await main.click('#gui-command-message-actions .eval-code');
        await main.waitFor(marker => [...document.querySelectorAll('#command-window-messages .data-in')]
          .some(row => !row.querySelector('#gui-command-message-actions') && row.textContent.includes(marker)),
        'Snippet evaluates in the Command Window', 10000, marker);
      });
      assert.ok(output.includes(marker));
    } finally {
      await main.evaluate(() => win_main.command_window.clear());
    }
  }, { ...options, gui_overrides: ['external-link'] });
}
