/**
 * @file JSLAB FreeCADLink submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { setTimeout, clearTimeout } = require('node:timers');
const { setTimeout: wait } = require('node:timers/promises');

/**
 * Class for JSLAB FreeCADLink.
 */
class PRDC_JSLAB_FREECAD_LINK {

  /**
   * Initializes a new instance of the FreeCADLink.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    this.jsl = jsl;
    this.loaded = false;
  }

  /**
   * Starts the FreeCAD application and establishes a TCP connection for remote procedure calls.
   * Attempts to start FreeCAD if it's not running and connects to its TCP server.
   * @param {string} [exe] The local FreeCAD executable to start if needed.
   * @param {Object} [options] Connection and timeout options.
   * @returns {Promise<void>}
   */
  async start(exe, options = {}) {
    this._disconnect(this._session);
    this.exe = exe;
    this.port = options?.port ?? 11077;
    this.host = options?.host ?? 'localhost';
    this.timeout = options?.timeout ?? 3000;
    this.script_timeout = options?.script_timeout ?? 30000;
    this.startup_timeout = options?.startup_timeout ?? 10000;
    const deadline = performance.now() + Number(this.startup_timeout);
    const session = this._session = { controller: new AbortController(), requests: new Set() };
    session.unregister = this.jsl.addForCleanup(session, () => this._disconnect(session));
    const { env, lang, system } = this.jsl.inter;
    const failed = () => {
      if(this._session === session && !this.loaded) {
        env.disp('@FreeCADLink: ' + lang.string(180));
        this._disconnect(session);
      }
    };
    let child;
    try {
      const reply = await this._request(session, 'PING|', Math.min(1000, deadline - performance.now()));
      if(this._session !== session) return;
      if(reply) {
        this.loaded = true;
        env.disp('@FreeCADLink: ' + lang.string(179));
        return;
      }
      const local = ['localhost', '127.0.0.1', '::1'].includes(String(this.host).toLowerCase());
      if(exe && local && performance.now() < deadline &&
        (process.platform !== 'win32' || !system.isProgramRunning('FreeCAD.exe')[0])) {
        try {
          child = env.spawn(exe, ['--single-instance'], { cwd: this.jsl.current_path, windowsHide: true, stdio: 'ignore' });
          child.once('error', failed);
        } catch {
          failed();
          return;
        }
      }
      await this.findServer(deadline);
    } finally {
      child?.removeListener('error', failed);
      if(!this.loaded) this._disconnect(session);
    }
  }

  /**
   * Attempts to locate the FreeCAD TCP server within the network, respecting the startup timeout.
   * Checks if the TCP server is reachable by sending a 'PING' command.
   * @param {number} [deadline] Monotonic timestamp at which to stop probing.
   * @returns {Promise<void>}
   */
  async findServer(deadline = performance.now() + Number(this.startup_timeout)) {
    const session = this._session;
    if(!session) return;
    const signal = session.controller.signal;
    while(!signal.aborted && performance.now() < deadline) {
      const response = await this._request(session, 'PING|', Math.min(1000, deadline - performance.now()));
      if(signal.aborted) return;
      if(response) {
        this.loaded = true;
        this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(179));
        return;
      }
      try {
        await wait(Math.max(0, Math.min(500, deadline - performance.now())), undefined, { signal });
      } catch(error) {
        if(signal.aborted) return;
        throw error;
      }
    }
    if(this._session === session) {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(181));
      this._disconnect(session);
    }
  }

  /**
   * Sends a message to the FreeCAD TCP server and waits for a response.
   * Manages the TCP communication by ensuring message integrity and handling timeouts.
   * @param {string} message - The message to send.
   * @param {number} [timeout] Timeout in milliseconds.
   * @returns {Promise<string|false>} The complete response, or false when the request cannot complete.
   */
  async send(message, timeout = this.timeout) {
    if(!this.loaded) return false;
    return this._request(this._session, message, timeout);
  }

  /**
   * Sends one length-prefixed UTF-8 request on its own TCP connection.
   * @param {Object} session Session to which the request belongs.
   * @param {string} message Message content.
   * @param {number} timeout Milliseconds to receive the complete response.
   * @returns {Promise<string|false>} A complete frame or a failed request.
   */
  async _request(session, message, timeout) {
    const delay = Number(timeout);
    if(!session || session !== this._session || !Number.isFinite(delay) || delay <= 0) return false;
    const payload = Buffer.from(message, 'utf8');
    if(payload.length > 65535) return false;
    const frame = Buffer.alloc(2 + payload.length);
    frame.writeUInt16BE(payload.length);
    payload.copy(frame, 2);

    const NativePromise = this.jsl._Promise || Promise;
    return new NativePromise(resolve => {
      let socket, response;
      const header = Buffer.alloc(2);
      let header_size = 0, received = 0;
      const finish = result => {
        if(!session.requests.delete(finish)) return;
        clearTimeout(timer);
        try {
          if(socket) {
            socket.com.removeListener('close', failed);
            socket.com.removeListener('end', failed);
            socket.close();
          }
        } catch {
          result = false;
        }
        resolve(result);
      };
      const failed = () => finish(false);
      session.requests.add(finish);
      const timer = setTimeout(failed, Math.min(delay, 2147483647));
      try {
        socket = this.jsl.inter.networking.tcp(this.host, this.port, () => {
          if(session.requests.has(finish)) {
            try { socket.write(frame); } catch { failed(); }
          }
        });
        socket.setOnError(failed);
        socket.com.once('close', failed);
        socket.com.once('end', failed);
        socket.setOnData(chunk => {
          if(!session.requests.has(finish)) return;
          let offset = 0;
          if(!response) {
            offset = chunk.copy(header, header_size);
            header_size += offset;
            if(header_size < 2) return;
            response = Buffer.alloc(header.readUInt16BE());
          }
          received += chunk.copy(response, received, offset);
          if(received === response.length) finish(response.toString());
        });
      } catch {
        failed();
      }
    });
  }

  /**
   * Retires startup and all requests belonging to the current link.
   * @param {Object} [session] The session to retire.
   * @returns {void}
   */
  _disconnect(session) {
    if(!session || this._session !== session) return;
    this._session = undefined;
    this.loaded = false;
    session.controller.abort();
    session.unregister();
    for(const finish of session.requests) finish(false);
  }

  /**
   * Parses the input from FreeCAD responses to identify errors and data.
   * Splits the message by '|' and checks for error or data messages.
   * @param {string} message - The message received from FreeCAD.
   * @returns {Array} - An array of parsed message components.
   */
  inputParser(message) {
    if(message === false) return [];
    var params = [];
    var str = message.toString();

    if(str.length) {
      params = str.split('|');
      if(params.length && params[0] == 'ERR') {
        this.jsl.inter.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(356) + ' ' + params[1]);
      }
    }
    return params;
  }

  /**
   * Displays a message from FreeCAD in the JSLAB interface.
   * Parses and displays messages specifically tagged as 'MSG' from FreeCAD.
   * @param {string} message - The message received from FreeCAD.
   * @returns {void}
   */
  showMessage(message) {
    var params = this.inputParser(message);
    if(params.length && params[0] == 'MSG') {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(357) + ' ' + params[1]);
    }
  }

  /**
   * Closes the FreeCAD application gracefully.
   * Sends a quit command and handles the termination of the TCP connection.
   * @returns {Promise<*>}
   */
  async quit() {
    if(this.loaded) {
      const session = this._session;
      try {
        return this.inputParser(await this.send('CMD|QUIT', 1000));
      } finally {
        this._disconnect(session);
      }
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }

  /**
   * Opens a specified file in FreeCAD.
   * Sends a command to open a file and handles responses to confirm file access.
   * @param {string} filePath - The path to the file to be opened.
   * @param {number} timeout - Timeout in milliseconds to wait for a response.
   * @returns {Promise<*>}
   */
  async open(filePath, timeout) {
    if(this.loaded) {
      if(this.jsl.inter.exist(filePath)) {
        var response = await this.send('CMD|OPEN|' + filePath, timeout);
        return this.inputParser(response);
      } else {
        this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(183));
      }
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }

  /**
   * Imports a file into the current FreeCAD document.
   * Sends an import command and handles responses to confirm the import operation.
   * @param {string} filePath - The path of the file to be imported.
   * @param {number} timeout - Timeout in milliseconds to wait for a response.
   * @returns {Promise<*>}
   */
  async importFile(filePath, timeout) {
    if(this.loaded) {
      if(this.jsl.inter.exist(filePath)) {
        var response = await this.send('CMD|IMPORT|' + filePath, timeout);
        return this.inputParser(response);
      } else {
        this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(183));
      }
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }

  /**
   * Creates a new document in FreeCAD, optionally specifying a filename.
   * Sends a command to create a new document and handles the document creation response.
   * @param {string} filename - Optional filename for the new document.
   * @param {number} timeout - Timeout in milliseconds to wait for a response.
   * @returns {Promise<*>}
   */
  async newDocument(filename, timeout) {
    if(this.loaded) {
      var cmd = 'CMD|NEW';
      if(!this.jsl.inter.format.isUndefined(filename)) {
        cmd = cmd + "|" + filename;
      }
      var response = await this.send(cmd, timeout);
      var params = this.inputParser(response);
      var name = "";
      if(params.length && params[0] == 'DAT') {
        name = params[1];
      }
      return name;
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }

  /**
   * Saves the current document in FreeCAD.
   * Sends a save command and handles responses to confirm the save operation.
   * @param {number} timeout - Timeout in milliseconds to wait for a response.
   * @returns {Promise<*>}
   */
  async save(timeout) {
    if(this.loaded) {
      var response = await this.send('CMD|SAVE', timeout);
      return this.inputParser(response);
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }

  /**
   * Saves the current document in FreeCAD under a new filename.
   * Sends a save as command and handles responses to confirm the operation.
   * @param {string} filePath - The new file path for the document.
   * @param {number} timeout - Timeout in milliseconds to wait for a response.
   * @returns {Promise<*>}
   */
  async saveAs(filePath, timeout) {
    if(this.loaded) {
      var response = await this.send('CMD|SAVEAS|' + filePath, timeout);
      return this.inputParser(response);
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }

  /**
   * Closes the current document in FreeCAD.
   * Sends a close command and handles responses to confirm the document closure.
   * @param {number} timeout - Timeout in milliseconds to wait for a response.
   * @returns {Promise<*>}
   */
  async close(timeout) {
    if(this.loaded) {
      var response = await this.send('CMD|CLOSE', timeout);
      return this.inputParser(response);
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }

  /**
   * Executes a command in FreeCAD and returns the evaluation result.
   * Sends an evaluate command with the specified command string.
   * @param {string} command - The command to be evaluated in FreeCAD.
   * @param {number} timeout - Timeout in milliseconds to wait for a response.
   * @returns {Promise<*>}
   */
  async evaluate(command, timeout) {
    if(this.loaded) {
      var response = await this.send('EVAL|' + command, timeout);
      return this.inputParser(response);
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }

  /**
   * Runs a script in FreeCAD with optional parameters.
   * Sends a script command along with parameters and handles the script execution response.
   * @param {string} script - The script to run.
   * @param {string|array} param - Parameters to pass to the script.
   * @param {number} timeout - Timeout in milliseconds to wait for a response.
   * @returns {Promise<*>}
   */
  async callScript(script, param, timeout) {
    if(this.loaded) {
      if(this.jsl.inter.format.isUndefined(timeout)) {
        timeout = this.script_timeout;
      }
      if(this.jsl.inter.format.isUndefined(param)) {
        param = '';
      } else if(this.jsl.inter.isArray(param)) {
        param = param.join('|');
      }
      var response = await this.send('SCRIPT|' + script + '|' + param, timeout);
      return this.inputParser(response);
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }

  /**
   * Retrieves the area of the selected object in FreeCAD.
   * Sends a measure area command and parses the response to extract the area value.
   * @param {number} timeout - Timeout in milliseconds to wait for a response.
   * @returns {Promise<*>}
   */
  async getArea(timeout) {
    if(this.loaded) {
      var response = await this.send('MSR|A', timeout);
      var params = this.inputParser(response);
      var area = "";
      if(params.length && params[0] == 'DAT') {
        area = params[1];
      }
      return area;
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }

  /**
   * Retrieves the volume of the selected object in FreeCAD.
   * Sends a measure volume command and parses the response to extract the volume value.
   * @param {number} timeout - Timeout in milliseconds to wait for a response.
   * @returns {Promise<*>}
   */
  async getVolume(timeout) {
    if(this.loaded) {
      var response = await this.send('MSR|V', timeout);
      var params = this.inputParser(response);
      var vol = "";
      if(params.length && params[0] == 'DAT') {
        vol = params[1];
      }
      return vol;
    } else {
      this.jsl.inter.env.disp('@FreeCADLink: ' + this.jsl.inter.lang.string(182));
    }
    return false;
  }
}

exports.PRDC_JSLAB_FREECAD_LINK = PRDC_JSLAB_FREECAD_LINK;
