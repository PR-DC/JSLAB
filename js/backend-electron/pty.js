/**
 * @file JSLAB Electron pty services
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const pty = require('@lydell/node-pty');
const { execFileSync } = require('node:child_process');

/**
 * Owns native shell sessions for Electron renderers.
 */
class PRDC_JSLAB_PTY {

  /**
   * Creates the PTY manager instance.
   */
  constructor() {
    this.sessions = new Map();
    this.s_id = 0;
  }

  /**
   * Creates a new PTY session bound to the calling renderer.
   * @param {Object} event - IPC invoke event.
   * @param {Array} args - Arguments forwarded to pty.spawn(...).
   * @returns {number|false} PTY session ID, or false when the shell cannot start.
   */
  create(event, args) {
    const wc = event?.sender;
    if(!wc || wc.isDestroyed() || wc.isCrashed() || !Array.isArray(args)) return false;
    this.s_id += 1;
    const id = this.s_id;

    const session = { id, owner: wc, release: [], output: '' };
    this.sessions.set(id, session);
    const isCurrent = () => this.sessions.get(id) === session;
    const canDeliver = () => isCurrent() && !wc.isDestroyed() && !wc.isCrashed();
    const retire = () => this._kill(session);
    const navigate = details => {
      if(details.isMainFrame && !details.isSameDocument) retire();
    };
    const subscribe = (target, subscription, event, callback) => {
      if(!isCurrent()) return;
      const release = this._listen(target, subscription, event, callback);
      if(isCurrent()) session.release.push(release);
      else release();
    };
    const send = payload => {
      try {
        wc.send('pty', payload);
      } catch(error) {
        if(canDeliver()) throw error;
        if(payload.type === 'data') retire();
      }
    };
    const flushOutput = () => {
      clearImmediate(session.output_flush);
      session.output_flush = undefined;
      const output = session.output;
      session.output = '';
      if(output && canDeliver()) send({ type: 'data', id, buffer: Buffer.from(output, 'utf8').toString('base64') });
    };
    const onData = data => {
      if(!data || !canDeliver()) return;
      session.output += data;
      if(session.output.length >= 64 * 1024) flushOutput();
      else session.output_flush ??= setImmediate(flushOutput);
    };
    const onExit = event => {
      try {
        flushOutput();
        if(canDeliver()) send({ type: 'exit', id, ...event });
      } finally {
        this._dispose(session);
      }
    };
    try {
      subscribe(wc, undefined, 'destroyed', retire);
      subscribe(wc, undefined, 'render-process-gone', retire);
      subscribe(wc, undefined, 'did-start-navigation', navigate);
      if(!canDeliver()) {
        retire();
        return false;
      }
      const [shell, shell_args, options] = args;
      const term = pty.spawn(shell, shell_args, process.platform === 'win32'
        ? { ...options, useConptyDll: true } : options);
      if(!isCurrent()) {
        this._stopTerminal(term, session.kill_tree);
        return false;
      }
      session.term = term;
      if(canDeliver()) {
        subscribe(term, 'onData', 'data', onData);
        subscribe(term, 'onExit', 'exit', onExit);
      }
      if(canDeliver()) return id;
    } catch{}
    retire();
    return false;
  }

  /**
   * Dispatches supported renderer requests, keeping internal cleanup private.
   * @param {Object} event Electron IPC event.
   * @param {Object} [request] Command and optional arguments.
   * @returns {*} The command result, or false for an unavailable renderer or command.
   */
  dispatch(event, request) {
    const owner = event?.sender;
    if(!owner || owner.isDestroyed() || owner.isCrashed()) return false;
    const action = request?.action;
    if(!['create', 'write', 'resize', 'kill', 'listSessions', 'killAll'].includes(action)) return false;
    return this[action](event, request.data);
  }

  /**
   * Adds a terminal listener and returns its matching unsubscribe operation.
   * @param {Object} term Native terminal.
   * @param {string} subscription PTY subscription method.
   * @param {string} event EventEmitter fallback event.
   * @param {Function} callback Listener.
   * @returns {Function} Unsubscribe callback.
   */
  _listen(term, subscription, event, callback) {
    if(subscription && typeof term[subscription] === 'function') {
      const listener = term[subscription](callback);
      return () => listener?.dispose();
    }
    term.on(event, callback);
    return () => term.removeListener(event, callback);
  }

  /**
   * Writes input to an existing PTY session (as if typed in terminal).
   * @param {Object} event Electron IPC event.
   * @param {Object} [data] Session ID and base64 input.
   * @returns {boolean} True if the session existed and the write was issued.
   */
  write(event, data) {
    const session = this.sessions.get(data?.id);
    if(!session || session.owner !== event?.sender || typeof data.buffer !== 'string') return false;
    try {
      session.term.write(Buffer.from(data.buffer, 'base64').toString('utf8'));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Resizes the PTY terminal dimensions.
   * @param {Object} event Electron IPC event.
   * @param {Object} [data] Session ID and requested character dimensions.
   * @returns {boolean} True if the session existed and resize succeeded.
   */
  resize(event, data) {
    const s = this.sessions.get(data?.id);
    if(!s || s.owner !== event?.sender) {
      return false;
    }
    try {
      s.term.resize(data.cols | 0, data.rows | 0);
      return true;
    } catch{
      return false;
    }
  }

  /**
   * Lists the renderer's active PTYs or all active PTYs for the application.
   * @param {Object} [event] Renderer requesting the list.
   * @param {*} [data] Reserved command arguments.
   * @returns {Array<Object>} Sessions with their current shell PID, which is zero during Windows startup.
   */
  listSessions(event, data) {
    return Array.from(this.sessions.values())
      .filter(session => session.term && (!event || session.owner === event.sender))
      .map(session => ({ id: session.id, pid: session.term.pid }));
  }

  /**
   * Terminates a PTY session and removes it from the registry.
   * @param {Object} event Electron IPC event.
   * @param {Object} [data] Session ID.
   * @returns {boolean} True if a session existed and was disposed.
   */
  kill(event, data) {
    const session = this.sessions.get(data?.id);
    return session && session.owner === event?.sender ? this._kill(session) : false;
  }

  /**
   * Retires the session before killing its process so exit events cannot reuse its ID.
   * @param {Object} session Exact session to terminate.
   * @param {boolean} [kill_tree=true] Kill descendant processes on Windows.
   * @returns {boolean} Whether the session was retired.
   */
  _kill(session, kill_tree = true) {
    if(!this._dispose(session)) return false;
    session.kill_tree = kill_tree;
    if(session.term) this._stopTerminal(session.term, kill_tree);
    return true;
  }

  /**
   * Stops a shell, including its descendants when the host supports tree termination.
   * @param {Object} term Native terminal.
   * @param {boolean} kill_tree Whether to stop descendant processes on Windows.
   * @returns {void}
   */
  _stopTerminal(term, kill_tree) {
    const pid = term.pid;
    if(kill_tree && process.platform === 'win32' && Number.isInteger(pid) && pid > 0) {
      try {
        execFileSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } catch {}
    }
    try {
      term.kill();
    } catch{}
  }

  /**
   * Terminates the renderer's sessions, or all sessions on application shutdown.
   * @param {Object} [event] Electron IPC event, omitted for application shutdown.
   * @param {Object} [data] Options for stopping Windows descendant processes.
   * @returns {number} Number of sessions that were disposed.
   */
  killAll(event, data) {
    const sessions = Array.from(this.sessions.values());
    let killed = 0;
    const kill_tree = !data || data.tree !== false;

    for(const session of sessions) {
      if((!event || session.owner === event.sender) && this._kill(session, kill_tree)) killed++;
    }

    return killed;
  }

  /**
   * Removes an exact session and detaches its owner and terminal listeners.
   * @param {Object} session Session to retire.
   * @returns {boolean} Whether the session was still registered.
   */
  _dispose(session) {
    if(this.sessions.get(session.id) !== session) return false;
    this.sessions.delete(session.id);
    clearImmediate(session.output_flush);
    session.output_flush = undefined;
    session.output = '';
    for(const release of session.release.splice(0)) {
      try { release(); } catch {}
    }
    return true;
  }
}

exports.PRDC_JSLAB_PTY = PRDC_JSLAB_PTY;
