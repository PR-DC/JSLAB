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

tests.add('Arduino tools are discovered asynchronously and retried after an incomplete installation', async function(assert) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jslab-arduino-test-'));
  try {
    const env = { PATH: root };
    const host = new PRDC_JSLAB_ARDUINO_LANGUAGE_SERVER_ADAPTER({ home: root, env });
    assert.equal(await host.resolve(), undefined);
    const suffix = process.platform === 'win32' ? '.exe' : '';
    for(const executable of ['arduino-language-server', 'arduino-cli', 'clangd']) {
      await fs.writeFile(path.join(root, executable + suffix), '', { mode: 0o700 });
    }
    const first = host.resolve();
    assert.equal(first, host.resolve());
    const tools = await first;
    assert.equal(tools.server, path.join(root, 'arduino-language-server' + suffix));
    assert.equal(tools.cli, path.join(root, 'arduino-cli' + suffix));
    assert.equal(tools.clangd, path.join(root, 'clangd' + suffix));
    assert.equal(host.resolve(), first);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

tests.add('Arduino IDE bundled tools and an attached board are recognized', async function(assert) {
  if(process.platform !== 'win32') assert.skip('Windows Arduino IDE directory layout.');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'jslab-arduino-test-'));
  try {
    const bin = path.join(root, 'Programs', 'Arduino IDE', 'resources', 'app', 'lib', 'backend', 'resources');
    await fs.mkdir(bin, { recursive: true });
    for(const name of ['arduino-language-server.exe', 'arduino-cli.exe', 'clangd.exe']) {
      await fs.writeFile(path.join(bin, name), '');
    }
    await fs.writeFile(path.join(root, 'sketch.yaml'), 'default_fqbn: arduino:avr:uno\n');
    const host = new PRDC_JSLAB_ARDUINO_LANGUAGE_SERVER_ADAPTER({ home: root, env: { LOCALAPPDATA: root } });
    const tools = await host.resolve();
    assert.equal(tools.server, path.join(bin, 'arduino-language-server.exe'));
    assert.equal(await host.readSketchBoard(root), 'arduino:avr:uno');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

tests.add('real Arduino server applies project flags and analyzes unsaved edits', async function(assert) {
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
    await waitFor(() => ['missingThing', 'missingCpp'].every(name =>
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

async function waitFor(check) {
  const deadline = Date.now() + 15000;
  while(!check()) {
    if(Date.now() >= deadline) throw new Error('Timed out waiting for Arduino diagnostics');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

exports.MODULE_TESTS = tests;
