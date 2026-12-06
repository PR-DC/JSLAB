/**
 * @file JSLAB Arduino Language Server discovery and process transport
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { spawn } = require('child_process');
const { promises: fs, constants } = require('fs');
const os = require('os');
const path = require('path');
const { fileURLToPath, pathToFileURL } = require('url');
const { setTimeout, clearTimeout } = require('node:timers');

/** Resolves optional desktop Arduino tools and opens their stdio transport. */
class PRDC_JSLAB_ARDUINO_LANGUAGE_SERVER_ADAPTER {

  /**
   * Configures tool discovery and process launch for the desktop adapter.
   * @param {Object} [options] Environment, installation paths, and optional process launcher overrides.
   */
  constructor(options = {}) {
    this.env = options.env || process.env;
    this.home = options.home || os.homedir();
    this.platform = options.platform || process.platform;
    this.spawn = options.spawn || spawn;
    this.runtime = options.runtime || process.execPath;
    this.temp = options.temp || os.tmpdir();
    this.discovery = undefined;
  }

  /**
   * Shares concurrent discovery and allows a new project to retry missing tools.
   * @returns {Promise<Object|undefined>} Discovered tools and CLI configuration, if available.
   */
  resolve() {
    if(!this.discovery) {
      this.discovery = this._discover().catch(() => undefined).then(tools => {
        if(!tools) this.discovery = undefined;
        return tools;
      });
    }
    return this.discovery;
  }

  /**
   * Checks PATH and the resource directories of common Arduino IDE installations.
   * @returns {Promise<Object|undefined>} Paths to all required tools and any available CLI configuration.
   */
  async _discover() {
    const windows = this.platform === 'win32';
    const env = this.env;
    const path_value = env.PATH || env.Path || '';
    const path_dirs = path_value.split(path.delimiter).map(dir => dir.replace(/^"|"$/g, '')).filter(dir => path.isAbsolute(dir));
    let installations;
    if(windows) {
      installations = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')]
        .filter(Boolean).map(dir => path.join(dir, 'Arduino IDE', 'resources'));
    } else if(this.platform === 'darwin') {
      installations = ['/Applications', path.join(this.home, 'Applications')]
        .map(dir => path.join(dir, 'Arduino IDE.app', 'Contents', 'Resources'));
    } else {
      installations = ['/opt/arduino-ide/resources', '/opt/Arduino IDE/resources'];
    }
    const resources = installations.map(dir => path.join(dir, 'app', 'lib', 'backend', 'resources'));
    const names = ['arduino-language-server', 'arduino-cli', 'clangd'];
    const matches = await Promise.all(names.map(async name => {
      const dirs = [...path_dirs, ...resources];
      if(name === 'clangd' && windows && env.ProgramFiles) dirs.push(path.join(env.ProgramFiles, 'LLVM', 'bin'));
      const filename = name + (windows ? '.exe' : '');
      const candidates = [env['JSLAB_' + name.toUpperCase().replaceAll('-', '_')],
        ...dirs.map(dir => path.join(dir, filename))];
      return this._findFile(candidates, windows ? constants.F_OK : constants.X_OK);
    }));
    if(matches.some(file => !file)) return undefined;

    const config_dirs = [path.join(this.home, '.arduino15')];
    if(windows && env.LOCALAPPDATA) config_dirs.push(path.join(env.LOCALAPPDATA, 'Arduino15'));
    if(this.platform === 'darwin') config_dirs.push(path.join(this.home, 'Library', 'Arduino15'));
    config_dirs.push(path.join(this.home, '.arduinoIDE'));
    const config = await this._findFile([env.ARDUINO_CONFIG_FILE,
      ...config_dirs.map(dir => path.join(dir, 'arduino-cli.yaml'))]);
    return { server: matches[0], cli: matches[1], clangd: matches[2], config };
  }

  /**
   * Returns the first existing absolute file with the requested access.
   * @param {string[]} candidates Candidate executable or configuration paths in search order.
   * @param {number} [mode] Access flags for the filesystem check.
   * @returns {Promise<string|undefined>} First usable absolute path.
   */
  async _findFile(candidates, mode = constants.R_OK) {
    for(const file of new Set(candidates)) {
      if(!file || !path.isAbsolute(file)) continue;
      try {
        if(!(await fs.stat(file)).isFile()) continue;
        await fs.access(file, mode);
        return file;
      } catch(error) {}
    }
  }

  /**
   * Starts an optional server for one sketch.
   * @param {Object} project Sketch root, board identifier, and optional build settings.
   * @param {Function} on_notification Receives server notifications.
   * @param {Function} on_close Receives notification when the server exits.
   * @returns {Promise<PRDC_JSLAB_ARDUINO_LANGUAGE_SERVER_CONNECTION|undefined>} Running connection when the tools are installed.
   */
  async connect(project, on_notification, on_close) {
    const tools = await this.resolve();
    if(!tools) return undefined;
    const launcher = await this._prepareCLI(tools, project);
    const args = ['-clangd', tools.clangd, '-cli', launcher.file, '-cli-config', launcher.config, '-fqbn', project.board];
    let child;
    try {
      child = this.spawn(tools.server, args, {
        cwd: project.root, env: launcher.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
      });
    } catch(error) {
      await launcher.cleanup?.();
      throw error;
    }
    return new PRDC_JSLAB_ARDUINO_LANGUAGE_SERVER_CONNECTION(child, on_notification, () => {
      launcher.cleanup?.().catch(error => console.debug(error));
      if(!child.pid) this.discovery = undefined;
      on_close();
    });
  }

  /**
   * Adds project build flags to the server's Arduino CLI requests.
   * @param {Object} tools Discovered CLI executable and configuration paths.
   * @param {Object} project Sketch root and optional build property.
   * @returns {Promise<Object>} Launcher path, configuration, environment, and any required cleanup.
   */
  async _prepareCLI(tools, project) {
    const custom_build = typeof project.build_property === 'string' && project.build_property.length > 0;
    if(!custom_build && tools.config) return { file: tools.cli, env: this.env, config: tools.config };
    const windows = this.platform === 'win32';
    // The server invokes this executable itself. Keep paths it passes to the Windows
    // batch command free of shell syntax. Project build properties travel via the environment.
    if(custom_build && windows && [project.root, project.board, tools.config, this.temp]
      .some(value => value && /[&|<>^%!?()"\r\n]/.test(value))) {
      throw new Error('Arduino CLI launcher cannot quote this Windows path');
    }
    const directory = await fs.mkdtemp(path.join(this.temp, 'jslab-arduino-'));
    const file = custom_build ? path.join(directory, windows ? 'arduino-cli.cmd' : 'arduino-cli') : tools.cli;
    const config = tools.config || path.join(directory, 'arduino-cli.yaml');
    const cleanup = () => fs.rm(directory, { recursive: true, force: true, maxRetries: 4 });
    try {
      if(!tools.config) await fs.writeFile(config, '{}\n');
      if(custom_build) {
        const script = windows
          ? '@echo off\r\nsetlocal DisableDelayedExpansion\r\nset ELECTRON_RUN_AS_NODE=1\r\n"%JSLAB_ARDUINO_RUNTIME%" "%JSLAB_ARDUINO_HELPER%" %*\r\nexit /b %errorlevel%\r\n'
          : '#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "$JSLAB_ARDUINO_RUNTIME" "$JSLAB_ARDUINO_HELPER" "$@"\n';
        await fs.writeFile(file, script, { mode: 0o700 });
      }
    } catch(error) {
      await cleanup();
      throw error;
    }
    return { file, config, cleanup, env: { ...this.env, TEMP: directory, TMP: directory, TMPDIR: directory,
      JSLAB_ARDUINO_RUNTIME: this.runtime, JSLAB_ARDUINO_HELPER: path.join(__dirname, 'arduino-cli.js'),
      JSLAB_ARDUINO_REAL_CLI: tools.cli, JSLAB_ARDUINO_BUILD_PROPERTY: project.build_property } };
  }

  /**
   * Converts a local filename to a language-server document URI.
   * @param {string} file Local filename.
   * @returns {string} File URI.
   */
  toURI(file) { return pathToFileURL(file).href; }

  /**
   * Converts a language-server document URI to a local filename.
   * @param {string} uri File URI from the language server.
   * @returns {string} Local filename.
   */
  fromURI(uri) { return fileURLToPath(uri); }

  /**
   * Reads a board attached by Arduino CLI when the sketch has no JSLAB board setting.
   * @param {string} root Root of the sketch project.
   * @returns {Promise<string|undefined>} Fully qualified board name when configured.
   */
  async readSketchBoard(root) {
    const { load, JSON_SCHEMA } = require('js-yaml');
    const sketch = load(await fs.readFile(path.join(root, 'sketch.yaml'), 'utf8'), { schema: JSON_SCHEMA });
    return sketch?.default_fqbn || sketch?.profiles?.[sketch.default_profile]?.fqbn;
  }
}

/** Handles length-prefixed LSP messages over one child process. */
class PRDC_JSLAB_ARDUINO_LANGUAGE_SERVER_CONNECTION {

  /**
   * Attaches the language-server transport to the spawned process.
   * @param {ChildProcess} child Arduino language server process.
   * @param {Function} on_notification Receives notifications from the server.
   * @param {Function} on_close Receives notification when the connection ends.
   */
  constructor(child, on_notification, on_close) {
    this.child = child;
    this.on_notification = on_notification;
    this.on_close = on_close;
    this.pending = new Map();
    this.next_id = 0;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    child.stdout.on('data', chunk => this._receive(chunk));
    child.stderr.resume();
    child.stdin.on('error', () => this.close());
    child.once('error', () => this._finish());
    child.once('close', () => this._finish());
  }

  /**
   * Sends a request and bounds the time an editor operation can wait.
   * @param {string} method Language Server Protocol method.
   * @param {Object} params Request payload.
   * @param {number} [timeout] Maximum wait in milliseconds.
   * @returns {Promise<*>} Server result, or undefined after an error or timeout.
   */
  request(method, params, timeout = 5000) {
    if(this.closed || !this.child.stdin.writable) return Promise.resolve(undefined);
    const id = ++this.next_id;
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(undefined);
      }, timeout);
      this.pending.set(id, { resolve, timer });
      this._send({ id, method, params });
    });
  }

  /**
   * Sends an LSP notification on the current connection.
   * @param {string} method Language Server Protocol method.
   * @param {Object} params Notification payload.
   * @returns {void}
   */
  notify(method, params) {
    this._send({ method, params });
  }

  /**
   * Writes a framed JSON-RPC message to standard input.
   * @param {Object} message JSON-RPC message.
   * @returns {void} No result is returned.
   */
  _send(message) {
    if(this.closed || !this.child.stdin.writable) return;
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }));
    this.child.stdin.write(Buffer.concat([Buffer.from('Content-Length: ' + body.length + '\r\n\r\n'), body]));
  }

  /**
   * Buffers standard output and extracts complete Content-Length frames.
   * @param {Buffer} chunk Received standard-output bytes.
   * @returns {void} No result is returned.
   */
  _receive(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while(!this.closed) {
      const header_end = this.buffer.indexOf('\r\n\r\n');
      if(header_end < 0) {
        if(this.buffer.length > 8192) this.close();
        return;
      }
      const header = this.buffer.toString('ascii', 0, header_end);
      const length = Number(/^Content-Length:\s*(\d+)\s*$/im.exec(header)?.[1]);
      const start = header_end + 4;
      if(!Number.isSafeInteger(length) || length <= 0 || length > 16 * 1024 * 1024) {
        this.close();
        return;
      }
      if(this.buffer.length < start + length) return;
      const body = this.buffer.toString('utf8', start, start + length);
      this.buffer = this.buffer.subarray(start + length);
      let message;
      try {
        message = JSON.parse(body);
      } catch(error) {
        this.close();
        return;
      }
      if(message && typeof message === 'object') this._dispatch(message);
    }
  }

  /**
   * Delivers server responses, notifications, and incoming requests.
   * @param {Object} message Parsed JSON-RPC message.
   * @returns {void} No result is returned.
   */
  _dispatch(message) {
    if(message.method) {
      if(message.id === undefined) {
        this.on_notification(message.method, message.params);
      } else if(message.method === 'window/workDoneProgress/create') {
        this._send({ id: message.id, result: null });
      } else if(message.method === 'workspace/configuration') {
        this._send({ id: message.id, result: (message.params?.items || []).map(() => null) });
      } else {
        this._send({ id: message.id, error: { code: -32601, message: 'Method not found' } });
      }
      return;
    }
    const pending = this.pending.get(message.id);
    if(pending) {
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      pending.resolve(message.result);
    }
  }

  /**
   * Requests graceful exit and terminates an unresponsive server.
   * @returns {void} Shutdown completes asynchronously through the process exit handler.
   */
  close() {
    if(this.closed || this.closing) return;
    this.closing = true;
    this.request('shutdown', undefined, 1500).then(() => {
      if(this.closed) return;
      this.notify('exit');
      this.child.stdin.end();
      this.kill_timer = setTimeout(() => this.child.kill(), 1500);
      this.kill_timer.unref();
    });
  }

  /**
   * Signals exit while the owning renderer is unloading.
   * @returns {void} No result is returned.
   */
  unload() {
    this.notify('exit');
    this.child.stdin.end();
  }

  /**
   * Settles pending requests and releases the process connection.
   * @returns {void} No result is returned.
   */
  _finish() {
    if(this.closed) return;
    this.closed = true;
    clearTimeout(this.kill_timer);
    for(const { resolve, timer } of this.pending.values()) {
      clearTimeout(timer);
      resolve(undefined);
    }
    this.pending.clear();
    this.on_close();
  }
}

exports.PRDC_JSLAB_ARDUINO_LANGUAGE_SERVER_ADAPTER = PRDC_JSLAB_ARDUINO_LANGUAGE_SERVER_ADAPTER;
