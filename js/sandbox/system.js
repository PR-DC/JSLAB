/**
 * @file JSLAB library system submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

/**
 * Class for JSLAB system submodule.
 */
class PRDC_JSLAB_LIB_SYSTEM {

  /**
   * Initializes a new instance of the system submodule.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;

    /**
     * Array of open terminals.
     * @type {Array}
     */
    this.open_terminals = {};
  }

  /**
   * Executes a system command and returns the output.
   * @param {...*} args Command arguments.
   * @returns {string|boolean} The output of the command as a string, or false if an error occurred.
   */
  system(...args) {
    try {
      const output = this.jsl.inter.env.execSync(...args);
      return output === false ? false : output.toString();
    } catch(err) {
      this.jsl.inter.env.error('@system: ' + err);
      return false;
    }
  }

  /**
   * Executes a system command.
   * @param {...*} args Command arguments.
   * @returns {*}
   */
  exec(...args) {
    try {
      return this.jsl.inter.env.exec(...args);
    } catch(err) {
      this.jsl.inter.env.error('@exec: ' + err);
      return false;
    }
  }

  /**
   * Executes a system command.
   * @param {...*} args Command arguments.
   * @returns {*}
   */
  spawn(...args) {
    try {
      return this.jsl.inter.env.spawn(...args);
    } catch(err) {
      this.jsl.inter.env.error('@spawn: ' + err);
      return false;
    }
  }

  /**
   * Spawns a new PTY-backed terminal session and registers it locally.
   * @param {Array} args - Arguments forwarded to PTY spawn (e.g. [file, argv, options]).
   * @param {Function} [onData] - Callback invoked on terminal output (string).
   * @param {Function} [onExit] - Callback invoked when the terminal exits.
   * @returns {PRDC_JSLAB_SYSTEM_TERMINAL|false} Terminal wrapper or false if startup failed.
   */
  spawnTerminal(args, onData, onExit) {
    const { env, execution } = this.jsl.inter;
    const generation = execution?.generation;
    const terminals = this.open_terminals;
    const id = env.sendPty('create', args);
    if(!Number.isSafeInteger(id) || id <= 0) return false;
    if(terminals !== this.open_terminals || generation !== execution?.generation) {
      env.sendPty('kill', { id });
      return false;
    }
    var terminal = new PRDC_JSLAB_SYSTEM_TERMINAL(this, id, onData, onExit);
    this.open_terminals[id] = terminal;
    return terminal;
  }

  /**
   * Retrieves a list of all running tasks on the system.
   * @returns {string|false} The task list output, or false on failure.
   */
  getTaskList() {
    try {
      const output = this.jsl.inter.env.execSync('tasklist');
      return output === false ? false : output.toString();
    } catch(err) {
      this.jsl.inter.env.error('@getTaskList: ' + err);
      return false;
    }
  }

  /**
   * Checks if a specific program is running and retrieves its process IDs.
   * @param {string} program_name - The name of the program to check.
   * @returns {Array} An array where the first element is a boolean indicating if the program is running,
   * and the second element is an array of process IDs if the program is running.
   */
  isProgramRunning(program_name) {
    try {
      const name = program_name.trim().toLowerCase();
      if(!name) return [false, []];
      const executable = name.endsWith('.exe') ? name : name + '.exe';
      const output = this.jsl.inter.env.execSync('tasklist /fo csv /nh').toString();
      const pids = [];
      for(const line of output.split('\n')) {
        const match = /^"([^"]+)","(\d+)",/.exec(line.trim());
        if(!match) continue;
        const image = match[1].toLowerCase();
        if(image === name || image === executable) pids.push(Number(match[2]));
      }
      return [pids.length > 0, pids];
    } catch(err) {
      this.jsl.inter.env.error('@isProgramRunning: ' + err);
      return [false, []];
    }
  }

  /**
   * Attempts to kill a process by its process ID.
   * @param {number|string} pid Positive process ID as an integer or decimal string.
   * @returns {string|boolean} The output of the kill command as a string, or false if an error occurred.
   */
  killProcess(pid) {
    if(typeof pid === 'string' && /^\d+$/.test(pid.trim())) pid = Number(pid);
    if(!Number.isSafeInteger(pid) || pid <= 0) return false;
    try {
      const output = this.jsl.inter.env.execSync('taskkill /pid ' + pid + ' /T /F');
      return output === false ? false : output.toString();
    } catch(err) {
      this.jsl.inter.env.error('@killProcess: ' + err);
      return false;
    }
  }

  /**
   * Callback called on new pty data
   * @param {Object} data - Data from pty.
   * @returns {void}
   */
  _onPtyData(data) {
    if(!Number.isSafeInteger(data?.id)) return;
    const terminal = this.open_terminals[data.id];
    if(!terminal) return;
    if(data.type == 'exit') {
      terminal.onExit();
    } else if(data.type == 'data') {
      terminal.onData(data.buffer);
    }
  }

  /**
   * Closes the PTY sessions opened by this sandbox system module.
   * @returns {void}
   */
  _clear() {
    const terminals = Object.values(this.open_terminals);
    this.open_terminals = {};
    const errors = [];
    for(const terminal of terminals) {
      try {
        terminal.kill();
      } catch(error) {
        errors.push(error);
      } finally {
        terminal._retire?.();
      }
    }
    if(errors.length) throw new AggregateError(errors, errors.map(error => String(error?.message || error)).join('\n'));
  }
}

exports.PRDC_JSLAB_LIB_SYSTEM = PRDC_JSLAB_LIB_SYSTEM;

/**
 * Class for JSLAB system terminal.
 */
class PRDC_JSLAB_SYSTEM_TERMINAL {

  /**
   * Creates a terminal wrapper instance.
   * @param {Object} system System submodule owning the terminal.
   * @param {string} id - PTY session id.
   * @param {Function} [onData] - Callback invoked on terminal output (string).
   * @param {Function} [onExit] - Callback invoked when the terminal exits.
   */
  constructor(system, id, onData, onExit) {
    this.jsl = system.jsl;
    Object.defineProperty(this, '_system', { value: system });
    this.id = id;
    this._generation = this.jsl.inter.execution?.generation;
    this._onData = onData;
    this._onExit = onExit;
    this._ownsExit = () => this._generation === this.jsl.inter.execution?.generation;
    this._ownsData = () => this._ownsExit() && !this._closed;
    this._observedDataPromise = PRDC_JSLAB_EXECUTION.createCallbackPromiseObserver(this.jsl);
  }

  /**
   * Writes text to the terminal (encoded as base64 for transport).
   * @param {string} str - Text to write to the PTY stdin.
   * @returns {*} Synchronous IPC result from the main process.
   */
  write(str) {
    if(this._system.open_terminals[this.id] !== this) return false;
    var buf = Buffer.from(str, "utf8").toString("base64");
    return this.jsl.inter.env.sendPty('write', {id: this.id, buffer: buf});
  }

  /**
   * Handles a PTY output chunk received from the main process.
   * @param {string} buffer - Base64-encoded output data.
   * @returns {void}
   */
  onData(buffer) {
    if(this.jsl.inter.format.isFunction(this._onData)) {
      try {
        const str = Buffer.from(buffer, "base64").toString("utf8");
        PRDC_JSLAB_EXECUTION.invokeActivityCallback(this.jsl, this._onData, this, [str], this._ownsData,
          this._observedDataPromise);
      } catch(error) {
        void PRDC_JSLAB_EXECUTION.reportCallbackError(this.jsl, error, this._ownsData);
      }
    }
  }

  /**
   * Handles PTY exit notification received from the main process.
   * @returns {void}
   */
  onExit() {
    const callback = this._onExit;
    this._retire();
    if(this.jsl.inter.format.isFunction(callback)) {
      PRDC_JSLAB_EXECUTION.invokeActivityCallback(this.jsl, callback, undefined, [], this._ownsExit);
    }
  }

  /**
   * Terminates the terminal session.
   * @returns {*} Synchronous IPC result from the main process.
   */
  kill() {
    if(this._closed) return false;
    const stopped = this.jsl.inter.env.sendPty('kill', {id: this.id});
    this._retire();
    return stopped;
  }

  /**
   * Releases callbacks and removes this exact terminal from the workspace.
   * @returns {void}
   */
  _retire() {
    this._closed = true;
    const terminals = this._system.open_terminals;
    if(terminals[this.id] === this) delete terminals[this.id];
    this._onData = this._onExit = undefined;
  }
}
