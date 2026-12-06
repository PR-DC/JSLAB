/**
 * @file JSLAB Arduino Language Server discovery and Windows integration tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_ARDUINO_LANGUAGE_SERVER_ADAPTER } = require('../arduino-language-server');

const tests = new PRDC_JSLAB_TESTS();

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  tests.add('Arduino Editor retries tool discovery and uses the sketch board after installation', async function(assert, fixtures) {
    const { editor } = gui_test_app;
    const peer = fixtures['arduino-tool-discovery'];

    try {
      await PRDC_JSLAB_GUI_TESTER.openEditorScript(peer.sketch);
      await editor.waitFor(filename => win_editor.script_manager.getScriptByPath(filename)[0]?.arduino_document?.session?.closed,
        'the Editor finishes its first discovery attempt without Arduino tools', 10000, peer.sketch);
      assert.deepEqual(await peer.messages(), []);
      await PRDC_JSLAB_GUI_TESTER.closeEditorScript(editor, peer.sketch);

      await peer.installTools();
      await PRDC_JSLAB_GUI_TESTER.openEditorScript(peer.sketch);
      const active = await PRDC_JSLAB_GUI_TESTER.activateEditorScript(editor, peer.sketch);
      await editor.waitVisible(active + ' .CodeMirror-lint-marker-error');
      const launch = (await peer.messages()).find(event => event.method === 'process-started');
      assert.deepEqual(launch.args, ['-clangd', peer.tools.clangd, '-cli', peer.tools.cli,
        '-cli-config', peer.tools.config, '-fqbn', 'arduino:avr:uno']);
      assert.deepEqual(await editor.evaluate(async () => {
        const adapter = win_editor.platform.arduino_language;
        const discovery = adapter.resolve();
        return { tools: await discovery, cached: adapter.resolve() === discovery };
      }), { tools: peer.tools, cached: true });
    } finally {
      await PRDC_JSLAB_GUI_TESTER.closeEditorScript(editor, peer.sketch);
    }
  }, { tags: ['gui', 'arduino', 'editor-arduino-language'], timeout_ms: 35000,
    gui_requires: ['native-arduino-language'], gui_overrides: ['arduino-tool-discovery'] });
}

if(!globalThis.gui_test_app) tests.add('real Arduino server applies project flags and analyzes unsaved edits', async function(assert) {
  const board = process.env.JSLAB_ARDUINO_TEST_BOARD;
  if(!board) assert.skip('Requires a configured Arduino CLI, language server, clangd, and board core.');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jslab-arduino-test-'));
  const sketch = path.join(root, 'Sketch projects', 'Check');
  const file = path.join(sketch, 'Check.ino');
  const cpp = path.join(sketch, 'src', 'helper.cpp');
  await fs.mkdir(path.dirname(cpp), { recursive: true });
  const text = '#ifdef JSLAB_FEATURE\nint jslabFeature() { return 3; }\n#endif\n' +
    'void setup() { int value = jslabFeature(); }\nvoid loop() {}\n';
  await fs.writeFile(file, text);
  const cpp_text = '#ifdef JSLAB_FEATURE\nint anotherFeature() { return 4; }\n#endif\nint counter = anotherFeature();\n';
  await fs.writeFile(cpp, cpp_text);
  const host = new PRDC_JSLAB_ARDUINO_LANGUAGE_SERVER_ADAPTER({ temp: root, runtime: require('electron') });
  const uri = host.toURI(file);
  const cpp_uri = host.toURI(cpp);
  const messages = [];
  let closed;
  const exited = new Promise(resolve => { closed = resolve; });
  let connection;
  let stderr = '';
  try {
    connection = await host.connect({ root: sketch, board, build_property: 'build.extra_flags=-DJSLAB_FEATURE' },
      (method, params) => { if(method === 'textDocument/publishDiagnostics') messages.push(params); }, closed);
    assert.ok(connection, 'Resolve all three real tools');
    connection.child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
    const root_uri = host.toURI(sketch);
    const init = await connection.request('initialize', { rootUri: root_uri, processId: null,
      workspaceFolders: [{ uri: root_uri, name: 'Check' }], capabilities: {} }, 30000);
    assert.ok(init?.capabilities?.hoverProvider, 'Arduino LSP initialized');
    connection.notify('initialized', {});
    connection.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'cpp', version: 0, text } });
    connection.notify('textDocument/didOpen', { textDocument: { uri: cpp_uri, languageId: 'cpp', version: 0, text: cpp_text } });
    const position = { line: 3, character: 27 };
    const hover = await connection.request('textDocument/hover', { textDocument: { uri }, position }, 30000);
    assert.ok(/jslabFeature/.test(JSON.stringify(hover)), JSON.stringify(hover) || stderr);
    const completion = await connection.request('textDocument/completion', { textDocument: { uri }, position }, 15000);
    assert.ok(/jslabFeature/.test(JSON.stringify(completion)), JSON.stringify(completion) || stderr);
    const cpp_hover = await connection.request('textDocument/hover', { textDocument: { uri: cpp_uri },
      position: { line: 3, character: 14 } }, 15000);
    assert.ok(/anotherFeature/.test(JSON.stringify(cpp_hover)), JSON.stringify(cpp_hover) || stderr);
    const begin = { line: 3, character: 27 };
    const end = { line: 3, character: 39 };
    connection.notify('textDocument/didChange', { textDocument: { uri, version: 1 },
      contentChanges: [{ range: { start: begin, end }, text: 'missingThing' }] });
    connection.notify('textDocument/didChange', { textDocument: { uri: cpp_uri, version: 1 },
      contentChanges: [{ range: { start: { line: 3, character: 14 }, end: { line: 3, character: 28 } }, text: 'missingCpp' }] });
    await PRDC_JSLAB_ARDUINO_DIAGNOSTICS_FIXTURE.waitFor(() => ['missingThing', 'missingCpp'].every(name =>
      messages.some(message => message.diagnostics?.some(issue => issue.message.includes(name)))));
    assert.equal(await fs.readFile(file, 'utf8'), text);
    assert.equal(await fs.readFile(cpp, 'utf8'), cpp_text);
  } finally {
    if(connection) {
      connection.close();
      await exited;
    }
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
}, { timeout_ms: 85000 });

/**
 * Waits for asynchronous Arduino diagnostics in the integration test.
 */
class PRDC_JSLAB_ARDUINO_DIAGNOSTICS_FIXTURE {

  /**
   * Waits for matching Arduino diagnostics.
   * @param {Function} check Returns true when the expected diagnostics have arrived.
   * @returns {Promise<void>} Completion of the diagnostic wait.
   */
  static async waitFor(check) {
    const deadline = Date.now() + 15000;
    while(!check()) {
      if(Date.now() >= deadline) throw new Error('Timed out waiting for Arduino diagnostics');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
}

exports.MODULE_TESTS = tests;
