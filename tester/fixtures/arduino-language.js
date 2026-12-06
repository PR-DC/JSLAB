/**
 * @file Isolated language-server peer for native Arduino Editor tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('node:fs/promises');
const path = require('node:path');

/** Answers the Editor over the same framed stdio protocol as an Arduino language server. */
function serveArduinoLanguage(log, args, buildProperty) {
  const { appendFileSync } = require('node:fs');
  const record = message => appendFileSync(log, JSON.stringify(message) + '\n');
  record({ method: 'process-started', pid: process.pid, args, buildProperty });
  const send = message => {
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }));
    process.stdout.write(Buffer.concat([Buffer.from('Content-Length: ' + body.length + '\r\n\r\n'), body]));
  };
  const dispatch = message => {
    const { id, method, params } = message;
    record(message);
    if(method === 'textDocument/didOpen') {
      const { uri, version } = params.textDocument;
      const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
      send({ method: 'textDocument/publishDiagnostics', params: {
        uri, version, diagnostics: [{ range, severity: 1, message: 'Unknown sketch identifier' }]
      } });
    }
    if(method === 'textDocument/didChange' && params.contentChanges[0].text === 'm') {
      const { uri, version } = params.textDocument;
      const range = params.contentChanges[0].range;
      for(const [revision, message] of [[version, 'Current sketch identifier'], [version - 1, 'Stale sketch diagnostic']]) {
        send({ method: 'textDocument/publishDiagnostics', params: {
          uri, version: revision, diagnostics: [{ range, severity: 1, message }]
        } });
      }
    }
    const results = {
      initialize: { capabilities: { completionProvider: {}, hoverProvider: true } },
      'textDocument/completion': [{ label: 'pinMode' }, { label: 'pinTest' }],
      'textDocument/hover': { contents: 'void pinMode(int pin, int mode)' },
      shutdown: null
    };
    if(id !== undefined) send({ id, result: results[method] ?? null });
    if(method === 'exit') process.exit(0);
  };
  let buffer = Buffer.alloc(0);
  process.stdin.once('end', () => process.exit(0));
  process.on('exit', () => record({ method: 'process-exited', pid: process.pid }));
  process.stdin.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    while(buffer.length) {
      const boundary = buffer.indexOf('\r\n\r\n');
      if(boundary < 0) return;
      const length = Number(/^Content-Length:\s*(\d+)/im.exec(buffer.toString('ascii', 0, boundary))[1]);
      const start = boundary + 4;
      if(buffer.length < start + length) return;
      const body = buffer.toString('utf8', start, start + length);
      buffer = buffer.subarray(start + length);
      dispatch(JSON.parse(body));
    }
  });
}

/** Substitutes the external executable while keeping the Editor's discovery, connection and process lifecycle. */
async function installArduinoLanguagePeer(app, restore, { discover = false } = {}) {
  const { editor, scriptPath } = app;
  const root = await fs.mkdtemp(path.join(scriptPath(''), 'gui-arduino-peer-'));
  const sketch = path.join(root, path.basename(root) + '.ino');
  const log = path.join(root, 'language.jsonl');
  const config = path.join(root, 'arduino-cli.yaml');
  const helper = path.join(root, 'src', 'nested', 'helper.cpp');
  const data = path.join(root, 'data', 'sample.cpp');
  const unrelated = scriptPath(path.basename(root) + '-outside.cpp');
  const runtime = process.execPath;
  const windows = process.platform === 'win32';
  const ide_folders = windows ? ['Programs', 'Arduino IDE', 'resources', 'app', 'lib', 'backend', 'resources'] : [];
  const bundled = path.join(root, ...ide_folders);
  const suffix = windows ? '.exe' : '';
  const tools = { server: path.join(bundled, 'arduino-language-server' + suffix),
    cli: path.join(root, 'arduino-cli' + suffix), clangd: path.join(root, 'clangd' + suffix), config };
  const board = path.join(root, 'sketch.yaml');
  const key = 'arduino-language-' + path.basename(root);
  restore(async () => {
    try {
      await editor.evaluate(key => globalThis[key]?.close(), key);
    } finally {
      const files = [log, sketch, config, helper, data, unrelated, path.join(root, 'config.json')];
      const folders = [path.dirname(helper), path.join(root, 'src'), path.dirname(data)];
      if(discover) {
        files.push(board, tools.server, tools.cli, tools.clangd);
        folders.push(...ide_folders.map((_, index) => path.join(root, ...ide_folders.slice(0, index + 1))).reverse());
      }
      for(const file of files) await fs.rm(file, { force: true });
      for(const folder of [...folders, root]) {
        await fs.rmdir(folder).catch(error => {
          if(error.code !== 'ENOENT') throw error;
        });
      }
    }
  });
  await Promise.all([fs.mkdir(path.dirname(helper), { recursive: true }), fs.mkdir(path.dirname(data), { recursive: true })]);
  await Promise.all([
    fs.writeFile(sketch, 'pin'), fs.writeFile(log, ''), fs.writeFile(config, '{}\n'),
    fs.writeFile(helper, 'int sample;'), fs.writeFile(data, 'int dataValue;'), fs.writeFile(unrelated, 'int unrelated;'),
    discover ? fs.writeFile(board, 'default_fqbn: arduino:avr:uno\n') :
      fs.writeFile(path.join(root, 'config.json'), '{"b":"arduino:avr:uno","build_property":"x=y"}')
  ]);
  await editor.evaluate((root, runtime, config, log, key, source, tool_server) => {
    const adapter = win_editor.platform.arduino_language;
    const { env, home, discovery, spawn } = adapter;
    const state = globalThis[key] = {
      async close() {
        adapter.env = env;
        adapter.home = home;
        adapter.discovery = discovery;
        adapter.spawn = spawn;
        if(state.child?.exitCode === null && state.child.signalCode === null) {
          await new Promise(resolve => {
            state.child.once('close', resolve);
            state.child.kill();
          });
        }
        delete globalThis[key];
      }
    };
    adapter.discovery = undefined;
    adapter.env = tool_server ? { PATH: root, LOCALAPPDATA: root, SystemRoot: env.SystemRoot,
      ARDUINO_CONFIG_FILE: config } : { ...env, JSLAB_ARDUINO_LANGUAGE_SERVER: runtime, JSLAB_ARDUINO_CLI: runtime,
      JSLAB_CLANGD: runtime, ARDUINO_CONFIG_FILE: config };
    if(tool_server) adapter.home = root;
    adapter.spawn = (file, args, options) => {
      if(file !== (tool_server || runtime) || options.cwd !== root) return spawn(file, args, options);
      state.child = spawn(runtime, ['-e', '(' + source + ')(...' + JSON.stringify([log, args, options.env.JSLAB_ARDUINO_BUILD_PROPERTY]) + ')'], options);
      return state.child;
    };
  }, root, runtime, config, log, key, serveArduinoLanguage.toString(), discover ? tools.server : null);
  return {
    sketch, helper, data, unrelated,
    tools,
    async installTools() {
      await fs.mkdir(bundled, { recursive: true });
      await Promise.all([tools.server, tools.cli, tools.clangd].map(file => fs.writeFile(file, '', { mode: 0o700 })));
    },
    exited(pid) {
      try {
        process.kill(pid, 0);
        return false;
      } catch(error) {
        if(error.code === 'ESRCH') return true;
        throw error;
      }
    },
    async messages() {
      const lines = (await fs.readFile(log, 'utf8')).split('\n');
      return lines.slice(0, -1).map(line => JSON.parse(line));
    }
  };
}

exports.installArduinoLanguagePeer = installArduinoLanguagePeer;
