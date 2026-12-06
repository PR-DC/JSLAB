/**
 * @file JSLAB Arduino sketch integration in the visible Editor
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { pathToFileURL } = require('node:url');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('Arduino sketch tabs share one language-server process and display only current diagnostics', async function(assert, fixtures) {
  const { editor } = gui_test_app;
  const peer = fixtures['arduino-language-peer'];
  const command = PRDC_JSLAB_GUI_TESTER;
  const uri = filename => pathToFileURL(filename).href;
  const expectEvent = (predicate, description) => assert.waitFor(async () => (await peer.messages()).find(predicate), description);
  try {
    for(const file of [peer.data, peer.unrelated, peer.helper, peer.sketch]) await command.openEditorScript(file);
    const active = await command.activateEditorScript(editor, peer.sketch);
    for(const file of [peer.helper, peer.sketch]) await expectEvent(
      event => event.method === 'textDocument/didOpen' && event.params.textDocument.uri === uri(file),
      'the language server opens ' + file);
    const opened = (await peer.messages()).filter(event => event.method === 'textDocument/didOpen')
      .map(event => event.params.textDocument.uri).sort();
    assert.deepEqual(opened, [uri(peer.helper), uri(peer.sketch)].sort());
    const started = (await peer.messages()).filter(event => event.method === 'process-started');
    assert.equal(started.length, 1);
    const { args, buildProperty, pid } = started[0];
    assert.deepEqual(args.slice(-2), ['-fqbn', 'arduino:avr:uno']);
    assert.equal(buildProperty, 'x=y');

    await editor.click(active + ' .CodeMirror-lines');
    await editor.press('a', 2);
    await editor.type('pim');
    const change = await expectEvent(event => event.method === 'textDocument/didChange' && event.params.textDocument.uri === uri(peer.sketch),
      'the language server receives the sketch edit');
    assert.deepEqual(change.params.contentChanges, [{
      range: { start: { line: 0, character: 2 }, end: { line: 0, character: 3 } }, text: 'm'
    }]);
    const diagnostics = active + ' .CodeMirror-lint-marker-error';
    await editor.waitVisible(diagnostics);
    const annotation = await editor.waitFor(filename => {
      const [script] = win_editor.script_manager.getScriptByPath(filename);
      const annotation = script.code_editor.getOption('lint').getAnnotations().find(entry => entry.message === 'Current sketch identifier');
      if(!annotation) return;
      return { from: annotation.from, to: annotation.to, severity: annotation.severity };
    }, 'the Editor keeps the current diagnostic after the older revision arrives', 10000, peer.sketch);
    assert.deepEqual(annotation, { from: { line: 0, ch: 2 }, to: { line: 0, ch: 3 }, severity: 'error' });
    await editor.hover(diagnostics);
    await editor.waitFor(() => [...document.querySelectorAll('.CodeMirror-lint-tooltip .CodeMirror-lint-message-error')]
      .some(row => row.textContent === 'Current sketch identifier'), 'the current diagnostic is visible in the Editor tooltip');

    await command.closeEditorScript(editor, peer.sketch);
    await expectEvent(event => event.method === 'textDocument/didClose' && event.params.textDocument.uri === uri(peer.sketch),
      'closing the first sketch tab notifies the server');
    assert.equal(peer.exited(pid), false);
    await command.closeEditorScript(editor, peer.helper);
    await expectEvent(event => event.method === 'process-exited' && event.pid === pid,
      'closing the last sketch tab terminates the server even with unrelated tabs open');
    await assert.waitFor(() => peer.exited(pid), 'the operating system releases the sketch server');
  } finally {
    for(const file of [peer.sketch, peer.helper, peer.data, peer.unrelated]) await command.closeEditorScript(editor, file);
  }
}, { tags: ['gui', 'editor-controls', 'arduino', 'editor-arduino-language'], timeout_ms: 35000,
  gui_requires: ['native-arduino-language'], gui_overrides: ['arduino-language-peer'] });
