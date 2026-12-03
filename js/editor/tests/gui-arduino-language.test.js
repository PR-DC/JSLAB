/**
 * @file Arduino diagnostics and code help in the JSLAB editor GUI
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.__JSLAB_GUI_COMPONENT__) {
  const { guiTest } = require('../../dev/component-test-utils');
  const { PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE } = require('../arduino-language');

  guiTest(tests, 'editor', 'Arduino language features appear in CodeMirror when a sketch opens', [], async function(assert, f, editor) {
    const path = editor.platform.path;
    const root = path.resolve('TestSketch');
    const file = path.join(root, 'TestSketch.ino');
    let notification;
    editor.platform.arduino_language = {
      toURI: filename => filename,
      fromURI: uri => uri,
      async connect(_project, callback) {
        notification = callback;
        return {
          async request(method) {
            if(method === 'initialize') return { capabilities: { completionProvider: {}, hoverProvider: {} } };
            if(method === 'textDocument/hover') return { contents: 'void pinMode(int pin, int mode)' };
            return [{ label: 'pinMode' }, { label: 'pinTest' }];
          },
          notify() {}, close() {}, unload() {}
        };
      }
    };
    editor.arduino_language = new PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE(editor.platform);
    editor.platform.fs.lstatSync = () => ({ isFile: () => true });
    editor.platform.fs.readFileSync = () => Buffer.from('pin');
    editor.platform.fs.promises.stat = async () => ({ isFile: () => true });
    editor.platform.fs.promises.readFile = async () => '{"b":"arduino:avr:uno"}';
    try {
      editor.script_manager.openScript([file]);
      const [script] = editor.script_manager.getScriptByPath(file);
      const cm = script.code_editor;
      await f.waitFor(() => script.arduino_document?.opened, 'Arduino CodeMirror connection');
      assert.equal(cm.getOption('mode'), 'text/x-c++src');
      const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
      notification('textDocument/publishDiagnostics', { uri: file, diagnostics: [{ range, severity: 1, message: 'Unknown name' }] });
      assert.ok(cm.getWrapperElement().querySelector('.CodeMirror-lint-marker-error'));
      cm.setCursor(0, 3);
      cm.showHint({ completeSingle: false });
      const document = cm.getWrapperElement().ownerDocument;
      await f.waitFor(() => document.querySelector('.CodeMirror-hint'), 'Arduino completion menu');
      assert.equal(document.querySelector('.CodeMirror-hint').textContent, 'pinMode');
      const hover = await script.arduino_document.getHover({ line: 0, character: 0 });
      assert.equal(hover, 'void pinMode(int pin, int mode)');
      cm.replaceRange('e', { line: 0, ch: 2 }, { line: 0, ch: 3 });
      assert.equal(cm.getWrapperElement().querySelector('.CodeMirror-lint-marker-error'), null);
    } finally {
      editor.arduino_language.unload();
    }
  });
}
