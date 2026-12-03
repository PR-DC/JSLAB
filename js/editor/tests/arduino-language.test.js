/**
 * @file JSLAB Arduino editor integration tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');
const { EventEmitter } = require('events');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE, PRDC_JSLAB_EDITOR_ARDUINO_DOCUMENT } = require('../arduino-language');

const tests = new PRDC_JSLAB_TESTS();

tests.add('Arduino incremental changes retain complete Unicode characters', function(assert) {
  const change = PRDC_JSLAB_EDITOR_ARDUINO_DOCUMENT.getChange('//😀', '//😁');
  assert.deepEqual(change, { range: { start: { line: 0, character: 2 }, end: { line: 0, character: 4 } }, text: '😁' });
});

class PRDC_JSLAB_EDITOR_ARDUINO_TEST_DOCUMENT extends EventEmitter {
  constructor(text, on_lint) {
    super();
    this.text = text;
    this.options = {};
    this.on_lint = on_lint;
  }
  getValue() { return this.text; }
  getLine(line) { return this.text.split('\n')[line]; }
  lineCount() { return this.text.split('\n').length; }
  getCursor() { return { line: 0, ch: 3 }; }
  setOption(name, value) { this.options[name] = value; }
  performLint() { this.on_lint?.(this.options.lint?.getAnnotations()); }
}

tests.add('Arduino sketch tabs share the board and receive live CodeMirror annotations and completion', async function(assert) {
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'jslab-arduino-editor-'));
  const root = path.join(folder, 'Sketch');
  const primary = path.join(root, 'Sketch.ino');
  const helper = path.join(root, 'src', 'nested', 'helper.cpp');
  await fs.promises.mkdir(path.dirname(helper), { recursive: true });
  await fs.promises.writeFile(primary, 'pin');
  await fs.promises.writeFile(path.join(root, 'config.json'), JSON.stringify({ b: 'arduino:avr:uno', build_property: 'x=y' }));
  const sent = [];
  const closed = [];
  let notify_editor;
  let opened;
  const both_open = new Promise(resolve => { opened = resolve; });
  const host = {
    toURI: file => pathToFileURL(file).href,
    fromURI: fileURLToPath,
    async connect(project, notify) {
      sent.push(['connect', project]);
      notify_editor = notify;
      return {
        async request(method) {
          if(method === 'initialize') return { capabilities: { completionProvider: {} } };
          return [{ label: 'pinMode', insertText: 'pinMode' }];
        },
        notify(method, params) {
          sent.push([method, params]);
          if(sent.filter(([action]) => action === 'textDocument/didOpen').length === 2) opened();
        },
        close() { closed.push(true); }
      };
    }
  };
  const editor = new PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE({ fs, path, arduino_language: host });
  let lint;
  const cm = new PRDC_JSLAB_EDITOR_ARDUINO_TEST_DOCUMENT('pin', value => { lint = value; });
  try {
    assert.equal(await editor.findProject(path.join(root, 'data', 'sample.cpp')), undefined);
    assert.equal(await editor.findProject(path.join(folder, 'sample.cpp')), undefined);
    const first = editor.attach(primary, cm, 'pin');
    const second = editor.attach(helper, new PRDC_JSLAB_EDITOR_ARDUINO_TEST_DOCUMENT('int n;'), 'int n;');
    await both_open;
    assert.deepEqual(sent.filter(([method]) => method === 'connect'), [['connect', {
      root, board: 'arduino:avr:uno', build_property: 'x=y'
    }]]);
    cm.text = 'pim';
    cm.emit('change');
    const suggestions = await cm.options.hintOptions.hint();
    assert.equal(suggestions.list[0].text, 'pinMode');
    const change = sent.find(([method]) => method === 'textDocument/didChange')[1];
    assert.deepEqual(change.contentChanges, [{ range: { start: { line: 0, character: 2 },
      end: { line: 0, character: 3 } }, text: 'm' }]);
    const issue = { range: change.contentChanges[0].range, severity: 1, message: 'unknown identifier' };
    notify_editor('textDocument/publishDiagnostics', { uri: host.toURI(primary), diagnostics: [issue], version: 0 });
    assert.deepEqual(lint, []);
    notify_editor('textDocument/publishDiagnostics', { uri: host.toURI(primary), diagnostics: [issue], version: 1 });
    assert.deepEqual(lint, [{ from: { line: 0, ch: 2 }, to: { line: 0, ch: 3 }, severity: 'error', message: issue.message }]);
    first.close();
    assert.equal(sent[sent.length - 1][0], 'textDocument/didClose');
    assert.equal(closed.length, 0);
    second.close();
    assert.equal(closed.length, 1);
    assert.equal(editor.projects.size, 0);
  } finally {
    editor.unload();
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
});

exports.MODULE_TESTS = tests;
