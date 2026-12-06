/**
 * @file Common editor lint engine and source diagnostic tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

tests.add('Editor marks real lint ranges and recovers after a lint configuration error', async function(assert, fixtures) {
  const configuration = fixtures['editor-lint-config'];
  const source = ['function lintRange() {', '  return 42;', '  void (', '    1', '  );', '}', 'lintRange();'].join('\n');
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-lint-diagnostics', source, async (editor, filename, surface) => {
    const error = surface + ' .CodeMirror-lint-marker-error';
    const replace = async text => {
      await editor.click(surface + ' .CodeMirror-lines');
      await editor.press('a', 2);
      await editor.type(text);
    };
    const waitForMark = message => editor.waitFor((filename, message) => {
      const [script] = win_editor.script_manager.getScriptByPath(filename);
      const mark = script.code_editor.getAllMarks().find(mark => mark.__annotation?.message.includes(message));
      if(!mark) return;
      const { from, to } = mark.find();
      return { from: [from.line, from.ch], to: [to.line, to.ch], severity: mark.__annotation.severity };
    }, 'the Editor marks ' + message, 10000, filename, message);

    await editor.waitVisible(surface + ' .CodeMirror-lint-marker-warning');
    assert.deepEqual(await waitForMark('Unreachable code'), { from: [2, 2], to: [4, 4], severity: 'warning' });

    await replace('const broken = ;');
    await editor.waitVisible(error);
    assert.deepEqual(await waitForMark('Parsing error: Unexpected token ;'), { from: [0, 15], to: [0, 16], severity: 'error' });

    await configuration.rejectRule();
    try {
      await replace('void 42;');
      await waitForMark('invalid-setting');
      await editor.hover(error);
      await editor.waitFor(() => [...document.querySelectorAll('.CodeMirror-lint-tooltip .CodeMirror-lint-message-error')]
        .some(message => message.textContent.includes('invalid-setting')), 'the Editor tooltip shows the rejected rule setting');
    } finally {
      await configuration.release();
    }
    await replace('void 43;');
    await editor.waitVisible(error, false);
  });
}, { tags: ['gui', 'editor-lint'], gui_overrides: ['editor-lint-config'], timeout_ms: 45000 });
