/**
 * @file JSLAB command-line runtime ownership
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');
const { once } = require('node:events');
const { promisify } = require('node:util');
const { PRDC_JSLAB_BRIDGE_CLIENT } = require('../mcp/bridge-client');
const execFile = promisify(cp.execFile);

/**
 * Owns one isolated Electron sandbox for a terminal session.
 */
class PRDC_JSLAB_CLI_SESSION {

  /**
   * Initializes the cli session instance.
   * @param {Object} options CLI options, including an optional absolute packaged_executable path.
   */
  constructor(options) {
    this.options = options;
    this.child = null;
    this.profile = null;
    this.execution_id = null;
    this.interrupted = false;
    this.diagnostics = '';
  }

  /**
   * Starts the actual JSLAB runtime with hidden main and editor windows.
   * @returns {Promise<void>}
   */
  async start() {
    var obj = this;
    var root = path.resolve(__dirname, '..', '..');
    var packaged_executable = this.options.packaged_executable;
    if(packaged_executable && !path.isAbsolute(packaged_executable)) {
      throw new Error('The packaged JSLAB executable path must be absolute.');
    }
    var has_cli_package = path.basename(path.dirname(root)) === 'resources';
    var cli_config = !packaged_executable && has_cli_package
      ? JSON.parse(fs.readFileSync(path.resolve(root, '..', '..', 'jslab-cli.json'), 'utf8'))
      : null;
    var executable = packaged_executable || (cli_config
      ? path.resolve(root, '..', '..', cli_config.runtime)
      : process.versions.electron ? process.execPath : require('electron'));
    var env = Object.assign({}, process.env);
    delete env.ELECTRON_RUN_AS_NODE;
    this.profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jslab-cli-'));
    var args = (packaged_executable || cli_config ? [] : [root]).concat(['--cli-runtime', '--cli-parent-pid=' + process.pid,
      '--user-data-dir=' + this.profile]);
    // Windows can stall during WebRTC traffic when the hidden runtime disables the GPU.
    if(this.options.headless && process.platform !== 'win32') {
      args.push('--disable-gpu', '--in-process-gpu');
    }
    this.child = cp.spawn(executable, args, { env: env, cwd: this.options.cwd,
      windowsHide: true, detached: this.options.detached === true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.on('error', function(err) {
      obj.start_error = err;
    });
    [this.child.stdout, this.child.stderr].forEach(function(stream) {
      stream.on('data', function(data) {
        obj.diagnostics = (obj.diagnostics + data.toString()).slice(-8000);
      });
    });
    await once(this.child, 'spawn');
    if(this._closing) throw Error('JSLAB CLI session is closing.');
    if(!Number.isInteger(this.child.pid) || this.child.pid <= 0) {
      throw Error('JSLAB CLI runtime did not report a process ID.');
    }
    this.bridge = new PRDC_JSLAB_BRIDGE_CLIENT({ pid: this.child.pid });
    var deadline = Date.now() + 45000;
    var last_status;
    while(Date.now() < deadline) {
      if(this._closing) throw Error('JSLAB CLI session is closing.');
      if(this.start_error) {
        throw this.start_error;
      }
      if(this.child.exitCode !== null || this.child.signalCode !== null) {
        throw new Error('JSLAB runtime exited during startup.\n' + this.diagnostics);
      }
      try {
        var status = await this.bridge.call('get_session_status');
        last_status = status;
        if(status.ready && !this._closing) {
          return;
        }
      } catch(err) {}
      await new Promise(function(resolve) {
        setTimeout(resolve, 100);
      });
    }
    throw new Error('JSLAB runtime did not become ready within 45 seconds.' +
      (last_status ? '\nLast status: ' + JSON.stringify(last_status) : '') + '\n' + this.diagnostics);
  }

  /**
   * Runs one operation, waiting for completion and honoring terminal interruption.
   * @param {string} method Operation name.
   * @param {Object} args Operation arguments.
   * @returns {Promise<Object>} Sandbox result.
   */
  async execute(method, args = {}) {
    if(this._closing) throw Error('JSLAB CLI session is closing.');
    this.interrupted = false;
    var started = Date.now();
    var job = await this.bridge.call(method, Object.assign({}, args, { wait_ms: 0 }));
    this.execution_id = job.execution_id;
    let poll_timed_out = false;
    try {
      while(job.status === 'running') {
        if(this.options.timeout && Date.now() - started >= this.options.timeout * 1000) {
          var timeout = new Error('Execution timed out after ' + this.options.timeout + ' seconds.');
          timeout.exit_code = 124;
          try {
            await this.interrupt();
          } catch(error) {
            timeout.cause = error;
          }
          throw timeout;
        }
        await new Promise(function(resolve) {
          setTimeout(resolve, 50);
        });
        try {
          job = await this.bridge.call('get_execution', { execution_id: this.execution_id });
          poll_timed_out = false;
        } catch(error) {
          if(error.code !== 'ETIMEDOUT' || poll_timed_out) throw error;
          // A lost status response does not cancel the running execution.
          poll_timed_out = true;
        }
      }
      return job.result;
    } finally {
      this.execution_id = null;
    }
  }

  /**
   * Requests debugger interruption and registered-resource cleanup.
   * @returns {Promise<void>}
   */
  async interrupt() {
    this.interrupted = true;
    if(this.bridge) {
      await this.bridge.call('interrupt_execution');
    }
  }

  /**
   * Closes the owned runtime and removes its temporary profile.
   * @returns {Promise<void>}
   */
  close() {
    if(!this._closing) {
      this._closing = this._close().catch(error => {
        this._closing = undefined;
        throw error;
      });
    }
    return this._closing;
  }

  /**
   * Stops the owned runtime, verifies Windows child cleanup, and removes the profile.
   * @returns {Promise<void>} Completion of process and directory cleanup.
   */
  async _close() {
    const profile = this.profile && path.resolve(this.profile);
    if(profile && (path.dirname(profile) !== path.resolve(os.tmpdir()) ||
        !path.basename(profile).startsWith('jslab-cli-'))) {
      throw Error('Unexpected CLI profile cleanup path.');
    }
    const child = this.child;
    if(child?.pid && child.exitCode === null && child.signalCode === null) {
      let close_timeout = 3000;
      if(this.bridge) {
        try {
          const reply = await this.bridge.call('close_cli_session');
          // Acknowledged shutdown includes bounded cleanup of isolated task processes and profiles.
          if(reply?.closing === true) close_timeout = 30000;
        } catch(err) {}
      }
      child.stdin.on('error', () => {});
      child.stdin.end();
      if(!await this._waitForExit(child, close_timeout)) {
        if(process.platform === 'win32') {
          await execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'],
            { windowsHide: true, timeout: 5000 }).catch(() => {});
        } else {
          child.kill();
        }
      }
    }
    if(profile && child?.pid && process.platform === 'win32') {
      await this._stopWindowsProfileProcesses(profile);
    }
    if(child && !await this._waitForExit(child, 5000)) throw Error('JSLAB CLI runtime did not exit.');
    if(profile) {
      const removals = [fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })];
      if(child?.pid) {
        const descriptor = path.join(os.tmpdir(), 'jslab-mcp-' + child.pid + '.json');
        removals.push(fs.promises.rm(descriptor, { force: true }));
      }
      await Promise.all(removals);
    }
  }

  /**
   * Waits for the child to exit within a bounded time.
   * @param {Object} child Child process owned by this session.
   * @param {number} timeout_ms Maximum wait in milliseconds.
   * @returns {Promise<boolean>} Whether the child has exited.
   */
  _waitForExit(child, timeout_ms) {
    if(child.exitCode !== null || child.signalCode !== null || !child.pid) return Promise.resolve(true);
    return new Promise(resolve => {
      const onExit = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        child.removeListener('exit', onExit);
        resolve(false);
      }, timeout_ms);
      child.once('exit', onExit);
    });
  }

  /**
   * Retires children left behind after the Windows Electron process exits.
   * @param {string} profile Validated temporary user data directory unique to this session.
   * @returns {Promise<void>} Completion after no matching process remains.
   */
  async _stopWindowsProfileProcesses(profile) {
    const script = [
      "$ErrorActionPreference = 'Stop'",
      '$dir = [regex]::Escape($env:JSLAB_CLI_CLEANUP_PROFILE)',
      "$argument = '(^|\\s)(\"--user-data-dir=' + $dir + '\"|--user-data-dir=\"' + $dir +",
      "  '\"|--user-data-dir=' + $dir + ')(?=\\s|$)'",
      'for($attempt = 0; $attempt -le 8; $attempt++) {',
      '  $owned = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match $argument })',
      '  if($owned.Count -eq 0) { exit 0 }',
      '  if($attempt -eq 8) { exit 1 }',
      '  foreach($item in $owned) { Stop-Process -Id $item.ProcessId -Force -ErrorAction SilentlyContinue }',
      '  Start-Sleep -Milliseconds 100',
      '}'
    ].join('\n');
    try {
      await execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64')], {
        windowsHide: true, timeout: 12000, env: { ...process.env, JSLAB_CLI_CLEANUP_PROFILE: profile }
      });
    } catch(error) {
      throw Error('Could not verify Windows CLI runtime cleanup.', { cause: error });
    }
  }
}

exports.PRDC_JSLAB_CLI_SESSION = PRDC_JSLAB_CLI_SESSION;
