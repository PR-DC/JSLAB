/**
 * @file Shared identifier help and diary recovery tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  tests.add('Command Window and Editor show real identifier help and open See More without changing the draft', async function(assert) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const input = '#command-window-input-container .CodeMirror';
    const source = 'sin(1)';
    const editorSource = source + '\nmat.ZEROS(1) + 1';
    const tooltip = '.jslab-doc-hover-tooltip';
    const messages = '#command-window-messages';
    const checkHelp = async (surface, token, leave) => {
      const show = async () => {
        await surface.hover(token);
        await surface.waitVisible(tooltip);
      };
      await show();
      const sine = await surface.evaluate(tooltip => {
        const popup = document.querySelector(tooltip);
        return {
          identifier: popup.querySelector('.jslab-doc-hover-header').textContent,
          lines: [...popup.querySelectorAll('.jslab-doc-hover-line')].map(line => line.textContent)
        };
      }, tooltip);
      assert.equal(sine.identifier, 'sin');
      assert.ok(sine.lines.some(line => line.includes('x : number | Complex | Unit | Array | Matrix')));
      await surface.hover(leave);
      await surface.waitVisible(tooltip, false);
      await show();
      const previous = await main.evaluate(messages => [...document.querySelectorAll(messages + ' .data-in')].at(-1)?.dataset.logIndex, messages);
      const output = await command.captureCommandOutput(async () => {
        await surface.click(tooltip + ' button');
        await surface.waitVisible(tooltip, false);
        await main.waitFor((messages, previous) => {
          const item = [...document.querySelectorAll(messages + ' .data-in')].at(-1);
          return !win_main.evaluating && item?.dataset.logIndex !== previous && item?.textContent.includes('Calculate the sine of a value.');
        }, 'See More prints the symbol documentation', 10000, messages, previous);
      });
      assert.ok(output.includes('ans = Object'), JSON.stringify(output));
      assert.equal(await main.evaluate(() => win_main.command_window.code_input.getValue()), source);
    };

    try {
      await main.click(input);
      await main.press('Escape');
      await main.type(source);
      await checkHelp(main, input + ' .cm-variable', '#right-panel .panel-title');
      await command.withEditorScript('gui-editor-documentation-hover', editorSource, async (editor, filename) => {
        await main.evaluate(source => win_main.command_window.code_input.setValue(source), source);
        const activeEditor = '.CodeMirror:not([style*="display: none"]) ';
        await checkHelp(editor, activeEditor + '.cm-variable', '.tab[active] .tab-drag-handle');
        await editor.hover(activeEditor + '.cm-property');
        await editor.waitVisible(tooltip);
        const matrix = await editor.evaluate(tooltip => {
          const popup = document.querySelector(tooltip);
          const first = popup.querySelector('.jslab-doc-hover-entry');
          return {
            identifier: popup.querySelector('.jslab-doc-hover-header').textContent,
            signature: first.querySelector('.jslab-doc-hover-title').textContent,
            category: first.querySelector('.jslab-doc-hover-meta').textContent
          };
        }, tooltip);
        assert.deepEqual(matrix, { identifier: 'ZEROS', signature: 'zeros(rows, [cols]) (function)', category: 'lib / mat' });
        await editor.hover(activeEditor + '.cm-operator');
        await editor.waitVisible(tooltip, false);
        assert.equal(await editor.evaluate(filename => win_editor.script_manager.getScriptByPath(filename)[0].code_editor.getValue(),
          filename), editorSource);
      });
    } finally {
      await main.click(input);
      await main.press('Escape');
    }
  }, { tags: ['gui', 'main-handler-migration'], timeout_ms: 35000 });

  tests.add('A diary open error disables logging and a valid file can be opened afterward', async function(assert) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    await command.withWorkspaceDirectory({
      name: 'choose real diary paths',
      fun: function(assert, directory) {
        return { unavailable: pathJoin(directory, 'missing-directory', 'unavailable.log'),
          filename: pathJoin(directory, 'recovered.log') };
      },
      workspace_directory: {
        async verify(assert, { unavailable, filename }) {
          const commandName = 'diary(' + JSON.stringify(unavailable) + ')';
          const wasEnabled = await main.evaluate(() => win_main.command_window.diary_enabled);
          assert.equal(wasEnabled, false);
          try {
            await command.submitCommand(main, commandName);
            await main.waitFor(() => !win_main.evaluating && !win_main.command_window.diary_enabled &&
              [...document.querySelectorAll('#command-window-messages .error')].some(row => row.textContent.includes('missing-directory')),
            'the Command Window reports the actual filesystem error and disables the diary', 10000);
            await command.runCommand(main, 'diary(' + JSON.stringify(filename) + '); disp("diary recovery sample"); diary("off");',
              'diary-recovery-complete');
            await command.runWorkspaceTest({
              name: 'the recovered diary keeps the new output',
              fun: async function(assert, filename) {
                await assert.waitFor(() => existFile(filename) && readFile(filename, 'utf8').includes('diary recovery sample'),
                  'the real diary file receives the new entry');
              }
            }, assert, filename);
          } finally {
            if(await main.evaluate(() => win_main.command_window.diary_enabled)) {
              await command.runCommand(main, 'diary("off");', 'diary-recovery-closed');
            }
          }
        }
      }
    }, assert);
  }, { tags: ['gui', 'main-handler-migration'], timeout_ms: 30000, expected_command_errors: [
    /^@diary: Error: (?:ENOENT: no such file or directory.*missing-directory|Cannot open diary file:.*missing-directory)/
  ] });
}
