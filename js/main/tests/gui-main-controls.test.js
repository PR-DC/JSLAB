/**
 * @file Main window menus, dialogs, terminal controls and shortcuts
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('node:fs/promises');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  tests.add('Main-window maximize, restore, minimize and F12 reach the native window', async function(assert) {
    const { main } = gui_test_app;
    const windowState = action => PRDC_JSLAB_GUI_TESTER.nativeWindowState(main, action);
    const icon = '#win-restore img';
    const waitMaximized = async maximized => {
      await assert.waitFor(async () => (await windowState('status')).maximized === maximized,
        maximized ? 'the native Main window maximizes' : 'the native Main window returns to its normal size');
      await main.waitFor(async (icon, maximized) => {
        const button = document.querySelector(icon);
        if(!button.src.endsWith(maximized ? '/win-restore.svg' : '/win-maximize.svg')) return false;
        const bounds = () => JSON.stringify([window.screenX, window.screenY, window.outerWidth, window.outerHeight,
          document.querySelector('#win-minimize').getBoundingClientRect()]);
        const before = bounds();
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        return bounds() === before;
      }, 'the native resize and title-bar controls settle', 5000, icon, maximized);
      await assert.waitFor(async () => {
        const { normalBounds } = await windowState('status');
        const saved = await main.evaluate(() => win_main.platform.store.get('mainWinBounds') || null);
        return saved?.maximize === maximized &&
          Object.keys(normalBounds).every(key => saved.bounds?.[key] === normalBounds[key]);
      }, 'the settings store records the latest native window bounds');
    };
    const original = await windowState('status');
    assert.equal(original.minimized, false);
    assert.equal(original.devtools, false);
    try {
      await main.click('#win-restore');
      await waitMaximized(!original.maximized);
      await main.click('#win-restore');
      await waitMaximized(original.maximized);
      await main.click('#win-minimize');
      await assert.waitFor(async () => (await windowState('status')).minimized, 'the native Main window minimizes');
      await windowState('restore');
      await assert.waitFor(async () => !(await windowState('status')).minimized, 'the native Main window restores');
      await main.press('F12');
      await assert.waitFor(async () => (await windowState('status')).devtools, 'the native Main window opens Developer Tools');
    } finally {
      await windowState('close-devtools');
      if((await windowState('status')).minimized) await windowState('restore');
      if((await windowState('status')).maximized !== original.maximized) {
        await windowState(original.maximized ? 'maximize' : 'unmaximize');
      }
    }
  }, { tags: ['gui', 'main-controls', 'main-controls-migration'], gui_requires: ['native-main-window-controls'], timeout_ms: 25000 });

  tests.add('Info links open externally and leave the main window in place', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const external = fixtures['external-link'];
    const selector = '#info-container a[href="https://www.boost.org/"]';
    const expected = ['https://www.boost.org/'];
    if(!external.desktop) expected.push('https://github.com/PR-DC/JSLAB', 'https://github.com/PR-DC/JSLAB/releases');
    const before = await main.evaluate(() => location.href);
    await external.expect(expected);
    try {
      await main.click('#info-menu');
      await main.waitFocused('#info-container');
      const expanded = await main.evaluate(selector => document.querySelector(selector).closest('details').open, selector);
      if(!expanded) await main.click('#info-container details:has(a[href="https://www.boost.org/"]) summary');
      try {
        await main.click(selector);
      } finally {
        if(!expanded) await main.click('#info-container details:has(a[href="https://www.boost.org/"]) summary');
      }
    } finally {
      await main.click('#info-close');
    }
    if(!external.desktop) {
      await main.click('#github-button');
      await main.click('#download-button');
    }
    assert.deepEqual((await external.calls()).map(([url]) => url), expected);
    assert.equal(await main.evaluate(() => location.href), before);
  }, { tags: ['gui', 'main-controls', 'main-controls-migration'], gui_overrides: ['external-link'], timeout_ms: 25000 });

  tests.add('Settings persists the history limit and updates the language of the running sandbox', async function(assert) {
    const { main } = gui_test_app;
    const panel = '#settings-container .page-panel';
    const languageSelect = '#settings-container .set-language';
    const original = await main.evaluate(() => {
      const history = win_main.command_history;
      return { max: history.N_history_max, full: history.full_history, recall: history.history, language: language.lang };
    });
    try {
      await main.click('#settings-menu');
      await main.waitFocused('#settings-container');
      await main.waitVisible('#settings-container .N-history-max');
      const layout = await main.evaluate(() => {
        const card = document.querySelector('#settings-container .page-cont');
        const content = card.querySelector('.page-panel');
        const bounds = card.getBoundingClientRect();
        return {
          sharedStyles: !document.querySelector('.main-dialog .page-cont.panel, .main-dialog .page-panel.panel'),
          cardPosition: getComputedStyle(card).position,
          contentInFlow: getComputedStyle(content).position !== 'absolute',
          fitsOverlay: bounds.bottom <= card.parentElement.getBoundingClientRect().bottom
        };
      });
      assert.deepEqual(layout, { sharedStyles: true, cardPosition: 'relative', contentInFlow: true, fitsOverlay: true });
      await main.scroll(panel, -1000);
      await main.fill('#settings-container .N-history-max', '2');
      await main.scroll(panel, 1000);
      await main.waitFor(panel => {
        const content = document.querySelector(panel);
        const viewport = content.getBoundingClientRect();
        const button = content.querySelector('.change-settings').getBoundingClientRect();
        return button.top >= viewport.top && button.bottom <= viewport.bottom;
      }, 'the Settings save button is reachable in the scroll panel', 5000, panel);
      await main.click('#settings-container .change-settings');
      await main.waitVisible('#settings-container', false);
      const sizes = await main.evaluate(() => ({
        current: Number(win_main.command_history.N_history_max),
        saved: Number(win_main.platform.store.get('N_history_max')),
        entries: win_main.command_history.full_history.length
      }));
      assert.equal(sizes.current, 5);
      assert.equal(sizes.saved, 5);
      assert.ok(sizes.entries <= 5);
      await main.click('#settings-menu');
      await main.waitVisible('#settings-container .N-history-max');
      await main.scroll(panel, -1000);
      assert.equal(await main.evaluate(() => document.querySelector('#settings-container .N-history-max').value), '5');
      const selected = original.language === 'rs' ? 'en' : 'rs';
      await main.selectOption(languageSelect, selected);
      await main.click('#settings-close');
      await main.waitVisible('#settings-container', false);
      assert.equal(await main.evaluate(() => language.lang), selected);
      assert.equal(await main.evaluate(() => language.langs[Number(win_main.platform.store.get('lang_index'))]), selected);
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'the live sandbox receives the UI language',
        fun: function(assert, selected) { assert.equal(jsl.lang.lang, selected); }
      }, assert, selected);
      if(globalThis.gui_desktop) {
        await gui_desktop.terminal.waitFor(selected => language.lang === selected,
          'the desktop Terminal receives the UI language', 5000, selected);
      }
    } finally {
      if(await main.evaluate(() => language.lang) !== original.language) {
        if(!await main.evaluate(() => $('#settings-container').is(':visible'))) await main.click('#settings-menu');
        await main.selectOption(languageSelect, original.language);
      }
      await main.evaluate(original => {
        const history = win_main.command_history;
        history.setMaxSize(original.max);
        history.full_history = original.full;
        history.history = original.recall;
        history.renderHistory();
        history.saveHistory();
        if($('#settings-container').is(':visible')) win_main.gui.closeSettings();
      }, original);
      await main.waitVisible('#settings-container', false);
    }
  }, { tags: ['gui', 'main-controls', 'main-controls-migration'], timeout_ms: 25000 });

  tests.add('Script directory prompt runs, saves the path, changes directory or dismisses', async function(assert) {
    const { main } = gui_test_app;
    const dialog = '#script-path-container';
    const original = await main.evaluate(() => ({
      current: win_main.folder_navigation.current_path, script: win_main.eval.last_script_path
    }));
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name: 'Create a script outside the current directory',
      fun: function(assert, directory) {
        const file = pathJoin(directory, 'prompt.jsl');
        writeFile(file, 'globalThis.gui_script_prompt_runs = (globalThis.gui_script_prompt_runs || 0) + 1;\n' +
          'disp("script-prompt-result-" + gui_script_prompt_runs);');
        assert.ok(existFile(file));
        return file;
      },
      workspace_directory: {
        async verify(assert, file) {
          const directory = await main.evaluate(file =>
            win_main.folder_navigation.addPathSep(win_main.platform.path.dirname(file)), file);
          const submit = async () => {
            await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'run(' + JSON.stringify(file) + ');');
            await main.waitFocused(dialog);
            assert.equal(await main.evaluate(() => document.querySelector('#script-path').textContent), directory);
          };
          try {
            for(const dismissal of ['button', 'Escape']) {
              await submit();
              if(dismissal === 'button') await main.click('#script-path-close');
              else await main.press('Escape');
              await main.waitVisible(dialog, false);
              await PRDC_JSLAB_GUI_TESTER.runCommand(main,
                'if(typeof gui_script_prompt_runs !== "undefined") throw Error("Dismissed script ran");',
                'script-directory-dismissed-' + dismissal);
            }
            for(const [index, action] of ['run', 'save', 'change-dir'].entries()) {
              await submit();
              await main.click('#script-path-dialog-' + action);
              await main.waitVisible(dialog, false);
              await main.waitFor(marker => !win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
                .some(row => row.textContent.includes(marker)), 'script finished', 10000, 'script-prompt-result-' + (index + 1));
              const current = action === 'change-dir' ? directory : original.current;
              const saved = action === 'save';
              const folder = await main.evaluate(directory => ({
                current: win_main.folder_navigation.current_path,
                saved: win_main.folder_navigation.saved_paths.includes(directory)
              }), directory);
              assert.deepEqual(folder, { current, saved });
              await PRDC_JSLAB_GUI_TESTER.runCommand(main,
                'if(gui_script_prompt_runs !== ' + (index + 1) + ' || jsl.current_path !== ' + JSON.stringify(current) +
                ' || jsl.saved_paths.includes(' + JSON.stringify(directory) + ') !== ' + saved +
                ') throw Error("Script did not run in the expected directory");', 'script-directory-' + action);
              if(saved) await main.evaluate(directory => win_main.folder_navigation.removePath(directory), directory);
            }
          } finally {
            if(await main.evaluate(dialog => $(dialog).is(':visible'), dialog)) await main.click('#script-path-close');
            await main.evaluate((original, directory) => {
              win_main.folder_navigation.removePath(directory);
              win_main.folder_navigation.setPath(original.current);
              win_main.eval.last_script_path = original.script;
            }, original, directory);
            await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_script_prompt_runs;', 'script-directory-restored');
          }
        }
      }
    }, assert);
  }, { tags: ['gui', 'main-controls', 'directory-prompt'], timeout_ms: 50000 });

  tests.add('Finishing a saved script flashes the Windows taskbar until JSLAB regains focus', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const attention = fixtures['native-taskbar-attention'];
    const focusMain = async () => {
      await main.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
      await assert.waitFor(async () => (await attention.state()).main, 'the main window gains native focus');
    };
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name: 'Create real scripts to exercise taskbar attention',
      fun: function(assert, directory) {
        const focused = pathJoin(directory, 'focused.jsl');
        const unfocused = pathJoin(directory, 'unfocused.jsl');
        const release = pathJoin(directory, 'release');
        writeFile(focused, 'disp("focused-taskbar-script-ran");');
        writeFile(unfocused, 'disp("taskbar-script-waiting");\n' +
          'while(!existFile(' + JSON.stringify(release) + ')) await new Promise(resolve => setTimeout(resolve, 20));');
        assert.ok(existFile(focused) && existFile(unfocused));
        return { focused, unfocused, release };
      },
      workspace_directory: {
        async verify(assert, { focused, unfocused, release }) {
          const run = file => 'await run(' + JSON.stringify(file) + ', undefined, true, true);';
          await focusMain();
          await PRDC_JSLAB_GUI_TESTER.runCommand(main, run(focused), 'focused-taskbar-script-finished');
          assert.ok(!(await attention.state()).calls.includes(true), 'A focused script does not start taskbar flashing.');
          let started;
          try {
            await PRDC_JSLAB_GUI_TESTER.submitCommand(main, run(unfocused) + '\ndisp("unfocused-taskbar-script-finished");');
            await main.waitFor(() => win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
              .some(row => row.textContent.includes('taskbar-script-waiting')), 'the saved script is waiting for release');
            await attention.park();
            await assert.waitFor(async () => {
              const state = await attention.state();
              return state.alternate && !state.main;
            }, 'the independent native window takes focus');
            await fs.writeFile(release, '');
            await assert.waitFor(async () => (await attention.state()).calls.includes(true), 'the saved script starts the native flash');
            await main.waitFor(() => !win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
              .some(row => row.textContent.includes('unfocused-taskbar-script-finished')), 'the saved script finishes');
            const { calls } = await attention.state();
            started = calls.indexOf(true);
            assert.deepEqual(calls.slice(started), [true]);
          } finally {
            await fs.writeFile(release, '');
            await main.waitFor(() => !win_main.evaluating, 'the saved script releases the Command Window');
            await focusMain();
          }
          await assert.waitFor(async () => (await attention.state()).calls.slice(started).includes(false), 'focus clears the native flash');
          assert.deepEqual((await attention.state()).calls.slice(started), [true, false]);
        }
      }
    }, assert);
  }, { tags: ['gui', 'main-controls'], gui_requires: ['native-taskbar-attention'],
    gui_overrides: ['native-taskbar-attention'], timeout_ms: 45000 });

  tests.add('Command Window exports a log with and without timestamps', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = fixtures['file-picker'];
    const dialog = '#command-window-log';
    const checkbox = dialog + ' .write-timestamps';
    const original = await main.evaluate(() => win_main.command_window.write_timestamps);
    const title = await main.evaluate(() => language.currentString(150));
    await filePickerHostCommand(main, picker, 'prepare', 'save', 'select', title);
    try {
      for(const enabled of [true, false]) {
        const marker = 'command-window-log-timestamps-' + enabled + '-' + Date.now();
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, '', marker);
        await main.click('#command-window-options .log');
        await main.waitFocused(dialog);
        if(await main.evaluate(checkbox => document.querySelector(checkbox).checked, checkbox) !== enabled) {
          await main.click(dialog + ' .checkmark');
        }
        assert.equal(await main.evaluate(() => win_main.platform.store.get('write_timestamps')), enabled);
        const commits = picker.electron ? null : await filePickerHostCommand(main, picker, 'save-commits');
        await main.click(dialog + ' .save-log');
        await main.waitVisible(dialog, false);
        if(commits !== null) {
          await assert.waitFor(async () => await filePickerHostCommand(main, picker, 'save-commits') > commits,
            'the browser finishes writing the selected log');
        }
        const row = await assert.waitFor(async () => {
          try {
            const log = await filePickerHostCommand(main, picker, 'read-save');
            return log.split(/\r?\n/).find(line => line.endsWith(marker));
          } catch(error) {
            if(!/ENOENT|NotFoundError/.test(error.message)) throw error;
            return false;
          }
        }, 'export contains the new Command Window output');
        assert.equal(/^[^:]+: \[[^\]]+\] /.test(row), enabled);
      }
    } finally {
      await main.evaluate(original => {
        const command = win_main.command_window;
        command.write_timestamps = original;
        command.setWriteTimestamps();
        if($('#command-window-log').is(':visible')) command.closeTerminalDialog($('#command-window-log'));
      }, original);
    }
  }, { tags: ['gui', 'main-controls', 'command-log-export'], gui_overrides: ['file-picker'], timeout_ms: 35000 });

  tests.add('Assistant settings save and clear a credential through the main window', async function(assert) {
    const { main } = gui_test_app;
    const settings = '#settings-container';
    const input = settings + ' .openai-api-key';
    const clear = settings + ' .clear-openai-api-key';
    const status = '#openai-api-key-status';
    const credential = 'sk-jslab-credential-test';
    const encrypted_key = 'openai-api-key-encrypted';
    const readCredential = () => main.evaluate(async () =>
      (await win_main.platform.host.invoke('JSLAB_ASSISTANT_SETTINGS_GET')).has_api_key);
    assert.equal(await readCredential(), false, 'The test profile starts without a credential');
    try {
      await main.click('#settings-menu');
      await main.fill(input, credential);
      await main.click(settings + ' .change-settings');
      await main.waitVisible(settings, false);
      await main.click('#settings-menu');
      await main.waitVisible(status);
      assert.equal(await readCredential(), true);
      assert.equal(await main.evaluate(input => document.querySelector(input).value, input), '');
      if(globalThis.gui_desktop) {
        const persisted = await fs.readFile(gui_test_app.scriptPath('config.json'), 'utf8');
        const ciphertext = JSON.parse(persisted)[encrypted_key];
        assert.ok(typeof ciphertext === 'string' && ciphertext.length > 0);
        assert.equal(Buffer.from(ciphertext, 'base64').toString('base64'), ciphertext);
        assert.ok(!persisted.includes(credential) && !Buffer.from(ciphertext, 'base64').includes(Buffer.from(credential)));
      } else {
        assert.equal(await main.evaluate(key => win_main.platform.store.has(key), encrypted_key), false);
      }
      await main.fill(input, 'unsaved test text');
      await main.click(clear);
      await main.waitVisible(status, false);
      assert.equal(await readCredential(), false);
      assert.equal(await main.evaluate(input => document.querySelector(input).value, input), '');
      if(globalThis.gui_desktop) {
        const persisted = JSON.parse(await fs.readFile(gui_test_app.scriptPath('config.json'), 'utf8'));
        assert.equal(Object.hasOwn(persisted, encrypted_key), false);
      }
    } finally {
      if(await readCredential()) {
        await main.evaluate(() => win_main.platform.host.invoke('JSLAB_ASSISTANT_SETTINGS_SET', { clear: true }));
      }
      if(await main.evaluate(settings => $(settings).is(':visible'), settings)) await main.click('#settings-close');
      await main.waitVisible(settings, false);
    }
  }, { tags: ['gui', 'main-controls', 'assistant-credential'], timeout_ms: 20000 });
}
