/**
 * @file JSLAB spreadsheet COM link shared implementation
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const path = require('path');
const timers = require('timers');
const { once } = require('node:events');

/**
 * Shared transport and argument validation for spreadsheet COM links.
 */
class PRDC_JSLAB_SPREADSHEET_LINK {

  /**
   * Creates a spreadsheet link.
   * @param {Object} jsl Reference to the main JSLAB object.
   * @param {string} type Spreadsheet host type.
   * @param {string} name User-facing link name.
   */
  constructor(jsl, type, name) {
    this.jsl = jsl;
    this._type = type;
    this._name = name;
    this._host = null;
    this._stdout_buffer = '';
    this._stderr_buffer = '';
    this._pending = new Map();
    this._next_request_id = 1;
    this.active = false;
    this.opened = false;
    this.visible_state = false;
    this.sheet_count = 0;
  }

  /**
   * Starts the persistent Windows COM host.
   * @param {boolean} [visible]
   * @returns {Promise<boolean>}
   */
  async _start(visible = true) {
    visible = this._boolean(visible, 'visible');
    if(this._shutdown) throw this._error('The link is closing.');
    if(this._starting) await this._starting;
    if(this.active) {
      return this._visible(visible);
    }
    var env = this.jsl && this.jsl.inter && this.jsl.inter.env;
    if(!env || env.platform != 'win32' || typeof env.spawn != 'function') {
      throw this._error('This link is available only in JSLAB Desktop on Windows.');
    }
    var host_path = path.join(this.jsl.app_path, 'js', 'backend-electron',
      'spreadsheet-com-host.js');
    const host = this._host = env.spawn('cscript.exe',
      ['//Nologo', '//E:JScript', host_path, this._type], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });
    const cleanup = () => this._cleanup(host);
    env._setSubprocessShutdown?.(host, cleanup);
    this._unregister_cleanup = this.jsl.addForCleanup?.(host, cleanup);
    host.stdout.setEncoding('utf8');
    host.stderr.setEncoding('utf8');
    host.stdout.on('data', data => {
      if(this._host === host) this._onStdout(data);
    });
    host.stderr.on('data', data => {
      if(this._host === host) this._stderr_buffer = (this._stderr_buffer + data).slice(-8192);
    });
    host.stdin.on('error', error => {
      if(this._host === host) this._rejectPending(this._error(error.message));
    });
    host.on('error', error => this._onHostExit(host, error));
    host.once('close', (code, signal) => this._onHostExit(host, code === 0 ? null :
      Error('COM host exited with ' + (signal || 'code ' + code) + '.')));
    this.active = true;
    const starting = this._starting = this._request('start', [visible], 30000);
    try {
      await starting;
      this._requireCurrentHost(host);
      this.visible_state = visible;
      return true;
    } catch(error) {
      if(!this._shutdown) await this._disposeHost(host);
      throw error;
    } finally {
      if(this._starting === starting) this._starting = null;
    }
  }

  /**
   * Sends one command to the persistent COM host.
   * Rejects new user commands while the pipe is backed up. A command already written may complete after its response deadline.
   * @param {string} method Name of the host command.
   * @param {Array} [args] Arguments for the host command.
   * @param {number} [timeout] Maximum response wait in milliseconds.
   * @returns {Promise<*>} The result returned by the host.
   */
  async _request(method, args = [], timeout = 15000) {
    const host = this._host;
    if(!this.active || !host?.stdin || host.stdin.destroyed) {
      throw this._error('The link is not active. Call start() first.');
    }
    if(this._shutdown && method !== 'shutdown') throw this._error('The link is closing.');
    if(host.stdin.writableNeedDrain && method !== 'shutdown') {
      throw this._error('The COM command pipe is busy.');
    }
    const id = this._next_request_id++;
    const payload = JSON.stringify({ id, method, args }) + '\n';
    const NativePromise = this.jsl._Promise || Promise;
    return new NativePromise((resolve, reject) => {
      const fail = error => {
        if(!this._pending.delete(id)) return;
        timers.clearTimeout(timer);
        reject(this._error(error.message));
      };
      const timer = timers.setTimeout(() => {
        this._pending.delete(id);
        reject(this._error('The COM request timed out. It may still complete.'));
      }, timeout);
      this._pending.set(id, { resolve, reject, timer });
      try {
        host.stdin.write(payload, error => { if(error) fail(error); });
      } catch(error) {
        fail(error);
      }
    });
  }

  /**
   * Processes newline-delimited responses from the COM host.
   * @param {*} data
   * @returns {void}
   */
  _onStdout(data) {
    this._stdout_buffer += data.toString();
    var lines = this._stdout_buffer.split(/\r?\n/);
    this._stdout_buffer = lines.pop();
    lines.forEach((line) => {
      if(!line.trim()) {
        return;
      }
      var response;
      try {
        response = JSON.parse(line);
        if(!response || typeof response !== 'object' || typeof response.ok !== 'boolean') {
          throw Error('Invalid response.');
        }
      } catch(error) {
        this._rejectPending(this._error('Invalid response from the COM host.'));
        return;
      }
      var pending = this._pending.get(response.id);
      if(!pending) {
        return;
      }
      timers.clearTimeout(pending.timer);
      this._pending.delete(response.id);
      if(response.ok) {
        pending.resolve(response.result);
      } else {
        pending.reject(this._error(response.error || 'The COM operation failed.'));
      }
    });
  }

  /**
   * Handles an unexpected COM host exit.
   * @param {ChildProcess} host Host that emitted the event.
   * @param {?Error} error Host failure, if available.
   * @returns {void}
   */
  _onHostExit(host, error) {
    if(this._host !== host) return;
    const message = error?.message || this._stderr_buffer.trim();
    this._retireHost(this._error(message || 'The COM host stopped unexpectedly.'));
  }

  /**
   * Clears link state and rejects outstanding commands for the current host.
   * @param {Error} error Error delivered to commands still pending.
   * @returns {void}
   */
  _retireHost(error) {
    this._host = null;
    this.active = false;
    this.opened = false;
    this.visible_state = false;
    this.sheet_count = 0;
    this._stdout_buffer = '';
    this._stderr_buffer = '';
    this._unregister_cleanup?.();
    this._unregister_cleanup = null;
    this._rejectPending(error);
  }

  /**
   * Verifies that a command can still update the link's state.
   * @param {?ChildProcess} host Host that received the command.
   * @returns {void}
   */
  _requireCurrentHost(host) {
    if(!this.active || this._host !== host || this._shutdown) throw this._error('The link was closed.');
  }

  /**
   * Rejects all commands waiting on the COM host.
   * @param {*} error
   * @returns {void}
   */
  _rejectPending(error) {
    this._pending.forEach((pending) => {
      timers.clearTimeout(pending.timer);
      pending.reject(error);
    });
    this._pending.clear();
  }

  /**
   * Stops and releases the COM host process.
   * @param {?ChildProcess} [host] Host to stop if it is still current.
   * @param {boolean} [graceful] Whether the host acknowledged an application quit.
   * @returns {Promise<void>}
   */
  async _disposeHost(host = this._host, graceful = false) {
    if(!host || host !== this._host) return;
    this._retireHost(this._error('The link was closed.'));
    const running = () => host.exitCode === null && !host.signalCode;
    try {
      if(host.stdin && !host.stdin.destroyed) host.stdin.end();
    } finally {
      if(graceful && running()) {
        try {
          await once(host, 'exit', { signal: AbortSignal.timeout(1000) });
        } catch {
          // Force cleanup if the host did not exit after acknowledging shutdown.
        }
      }
      if(running()) {
        const env = this.jsl.inter.env;
        if(env._stopOwnedSubprocess) await env._stopOwnedSubprocess(host);
        else host.kill();
      }
    }
  }

  /**
   * Releases spreadsheet resources during JSLAB cleanup.
   * @param {?ChildProcess} [host] Host registered for workspace cleanup.
   * @returns {Promise<void>}
   */
  async _cleanup(host = this._host) {
    if(!host || host !== this._host) return;
    if(this._shutdown) return this._shutdown;
    const NativePromise = this.jsl._Promise || Promise;
    const shutdown = this._shutdown = NativePromise.resolve().then(async () => {
      if(host !== this._host) return;
      this._rejectPending(this._error('The link was closed.'));
      let graceful = false;
      try {
        await this._request('shutdown', [], 3000);
        graceful = true;
      } catch {
        // Continue cleanup when the COM application is already unavailable.
      }
      await this._disposeHost(host, graceful);
    });
    try {
      await shutdown;
    } finally {
      this._shutdown = null;
    }
  }

  /**
   * Changes application visibility.
   * @param {*} visible
   * @returns {Promise<boolean>}
   */
  async _visible(visible) {
    this._requireActive();
    visible = this._boolean(visible, 'visible');
    const host = this._host;
    await this._request('visible', [visible]);
    this._requireCurrentHost(host);
    this.visible_state = visible;
    return true;
  }

  /**
   * Closes the open spreadsheet document.
   * @param {boolean} [save]
   * @returns {Promise<boolean>}
   */
  async _close(save = true) {
    this._requireOpened();
    save = this._boolean(save, 'save');
    const host = this._host;
    await this._request('close', [save]);
    this._requireCurrentHost(host);
    this.opened = false;
    this.sheet_count = 0;
    return true;
  }

  /**
   * Quits the spreadsheet application and its link host.
   * @param {boolean} [save]
   * @returns {Promise<boolean>}
   */
  async _quit(save = true) {
    this._requireActive();
    save = this._boolean(save, 'save');
    const host = this._host;
    await this._request('quit', [save]);
    await this._disposeHost(host, true);
    return true;
  }

  /**
   * Opens an existing spreadsheet document.
   * @param {string} file_path
   * @returns {Promise<*>}
   */
  async _open(file_path) {
    this._requireActive();
    if(this.opened) {
      throw this._error('A spreadsheet document is already open.');
    }
    if(typeof file_path != 'string' || !file_path.trim()) {
      throw this._error('file_path must be a non-empty string.');
    }
    const host = this._host;
    const result = await this._request('open', [this._resolvePath(file_path)]);
    this._requireCurrentHost(host);
    this.opened = true;
    this.sheet_count = result.sheet_count;
    return result.sheet_count;
  }

  /**
   * Creates a new spreadsheet document.
   * @returns {Promise<*>}
   */
  async _newDocument() {
    this._requireActive();
    if(this.opened) {
      throw this._error('A spreadsheet document is already open.');
    }
    const host = this._host;
    const result = await this._request('newDocument');
    this._requireCurrentHost(host);
    this.opened = true;
    this.sheet_count = result.sheet_count;
    return result.sheet_count;
  }

  /**
   * Adds a spreadsheet sheet.
   * @param {*} name
   * @returns {Promise<*>}
   */
  async _addSheet(name) {
    this._requireOpened();
    if(typeof name != 'string' || !name.trim()) {
      throw this._error('name must be a non-empty string.');
    }
    const host = this._host;
    const result = await this._request('addSheet', [name]);
    this._requireCurrentHost(host);
    this.sheet_count = result.sheet_count;
    return result.sheet;
  }

  /**
   * Removes a spreadsheet sheet.
   * @param {*} sheet
   * @returns {Promise<boolean>}
   */
  async _removeSheet(sheet) {
    this._requireOpened();
    sheet = this._sheet(sheet);
    const host = this._host;
    const result = await this._request('removeSheet', [sheet]);
    this._requireCurrentHost(host);
    this.sheet_count = result.sheet_count;
    return true;
  }

  /**
   * Changes a spreadsheet sheet name.
   * @param {*} sheet
   * @param {*} name
   * @returns {Promise<boolean>}
   */
  async _setSheetName(sheet, name) {
    this._requireOpened();
    sheet = this._sheet(sheet);
    if(typeof name != 'string' || !name.trim()) {
      throw this._error('name must be a non-empty string.');
    }
    await this._request('setSheetName', [sheet, name]);
    return true;
  }

  /**
   * Writes one or more cells.
   * @param {*} sheet
   * @param {*} column
   * @param {*} row
   * @param {*} data
   * @returns {Promise<boolean>}
   */
  async _write(sheet, column, row, data) {
    this._requireOpened();
    sheet = this._sheet(sheet);
    var cells = this._cells(column, row, data, true);
    await this._request('write', [sheet, cells.columns, cells.rows, cells.data]);
    return true;
  }

  /**
   * Reads one or more cells.
   * @param {*} sheet
   * @param {*} column
   * @param {*} row
   * @returns {Promise<*>}
   */
  async _read(sheet, column, row) {
    this._requireOpened();
    sheet = this._sheet(sheet);
    var cells = this._cells(column, row);
    return await this._request('read', [sheet, cells.columns, cells.rows]);
  }

  /**
   * Changes widths or heights for one or more columns or rows.
   * @param {string} method
   * @param {*} sheet
   * @param {*} index
   * @param {*} size
   * @returns {Promise<boolean>}
   */
  async _setSize(method, sheet, index, size) {
    this._requireOpened();
    sheet = this._sheet(sheet);
    var indexes = this._array(index);
    var sizes = this._array(size);
    if(indexes.length != sizes.length) {
      throw this._error('index and size must contain the same number of values.');
    }
    indexes = indexes.map((value) => this._positiveInteger(value, 'index'));
    sizes = sizes.map((value) => this._positiveNumber(value, 'size'));
    await this._request(method, [sheet, indexes, sizes]);
    return true;
  }

  /**
   * Saves the current document.
   * @returns {Promise<boolean>}
   */
  async _save() {
    this._requireOpened();
    await this._request('save');
    return true;
  }

  /**
   * Saves the current document to a new file.
   * @param {string} file_path
   * @returns {Promise<boolean>}
   */
  async _saveAs(file_path) {
    this._requireOpened();
    if(typeof file_path != 'string' || !file_path.trim()) {
      throw this._error('file_path must be a non-empty string.');
    }
    await this._request('saveAs', [this._resolvePath(file_path)]);
    return true;
  }

  /**
   * Validates and broadcasts cell coordinates and optional data.
   * @param {*} column
   * @param {*} row
   * @param {*} data
   * @param {boolean} [with_data]
   * @returns {Object}
   */
  _cells(column, row, data, with_data = false) {
    var columns = this._array(column);
    var rows = this._array(row);
    if(columns.length != rows.length || !columns.length) {
      throw this._error('column and row must contain the same number of values.');
    }
    columns = columns.map((value) => this._positiveInteger(value, 'column'));
    rows = rows.map((value) => this._positiveInteger(value, 'row'));
    var values;
    if(with_data) {
      values = this._array(data);
      if(values.length == 1 && columns.length > 1) {
        values = Array(columns.length).fill(values[0]);
      }
      if(values.length != columns.length) {
        throw this._error('data must contain one value or one value per cell.');
      }
    }
    return { columns: columns, rows: rows, data: values };
  }

  /**
   * Converts a scalar or array-like value to an array.
   * @param {*} value
   * @returns {*}
   */
  _array(value) {
    if(Array.isArray(value)) {
      return value.slice();
    }
    if(ArrayBuffer.isView(value)) {
      return Array.from(value);
    }
    return [value];
  }

  /**
   * Resolves relative paths against the persistent JSLAB workspace.
   * @param {string} file_path
   * @returns {*}
   */
  _resolvePath(file_path) {
    var env = this.jsl && this.jsl.inter && this.jsl.inter.env;
    if(env && typeof env._resolveFsPath == 'function') {
      return path.resolve(env._resolveFsPath(file_path));
    }
    if(!path.isAbsolute(file_path) && this.jsl && this.jsl.current_path) {
      return path.resolve(this.jsl.current_path, file_path);
    }
    return path.resolve(file_path);
  }

  /**
   * Validates a boolean option.
   * @param {*} value
   * @param {*} name
   * @returns {*}
   */
  _boolean(value, name) {
    if(value === true || value === false) {
      return value;
    }
    if(value === 1 || value === '1' || /^true|yes$/i.test(String(value))) {
      return true;
    }
    if(value === 0 || value === '0' || /^false|no$/i.test(String(value))) {
      return false;
    }
    throw this._error(name + ' must be a boolean value.');
  }

  /**
   * Validates a positive integer.
   * @param {*} value
   * @param {*} name
   * @returns {*}
   */
  _positiveInteger(value, name) {
    value = Number(value);
    if(!Number.isInteger(value) || value < 1) {
      throw this._error(name + ' must be a positive integer.');
    }
    return value;
  }

  /**
   * Validates a one-based sheet index against the current document.
   * @param {*} value
   * @returns {*}
   */
  _sheet(value) {
    value = this._positiveInteger(value, 'sheet');
    if(value > this.sheet_count) {
      throw this._error('Sheet ' + value + ' does not exist.');
    }
    return value;
  }

  /**
   * Validates a positive finite number.
   * @param {*} value
   * @param {*} name
   * @returns {*}
   */
  _positiveNumber(value, name) {
    value = Number(value);
    if(!Number.isFinite(value) || value <= 0) {
      throw this._error(name + ' must be a positive number.');
    }
    return value;
  }

  /**
   * Validates a nonnegative finite number.
   * @param {*} value
   * @param {*} name
   * @returns {*}
   */
  _nonnegativeNumber(value, name) {
    value = Number(value);
    if(!Number.isFinite(value) || value < 0) {
      throw this._error(name + ' must be a nonnegative number.');
    }
    return value;
  }

  /**
   * Validates an RGB color.
   * @param {*} value
   * @param {*} name
   * @returns {*}
   */
  _rgb(value, name) {
    if(!Array.isArray(value) || value.length != 3 || value.some((component) =>
      !Number.isInteger(Number(component)) || Number(component) < 0 ||
      Number(component) > 255)) {
      throw this._error(name + ' must be an RGB array with values from 0 to 255.');
    }
    return value.map(Number);
  }

  /**
   * Resolves an enum name or validates a numeric enum value.
   * @param {*} value
   * @param {*} enumeration
   * @param {*} name
   * @returns {*}
   */
  _enum(value, enumeration, name) {
    if(typeof value == 'string') {
      var key = Object.keys(enumeration).find((candidate) =>
        candidate.toLowerCase() == value.toLowerCase());
      if(key) {
        return enumeration[key];
      }
    }
    if(Object.values(enumeration).includes(value)) {
      return value;
    }
    throw this._error(name + ' is not a valid enumeration value.');
  }

  /**
   * Ensures that the application link is active.
   * @returns {void}
   */
  _requireActive() {
    if(!this.active) {
      throw this._error('The link is not active. Call start() first.');
    }
  }

  /**
   * Ensures that a spreadsheet document is open.
   * @returns {void}
   */
  _requireOpened() {
    this._requireActive();
    if(!this.opened) {
      throw this._error('No spreadsheet document is open.');
    }
  }

  /**
   * Creates a consistently prefixed link error.
   * @param {*} message
   * @returns {*}
   */
  _error(message) {
    return Error('@' + this._name + ': ' + message);
  }

  /**
   * Formats worksheet cells through the selected spreadsheet transport.
   * @param {number} sheet Worksheet index.
   * @param {number|Array<number>} column Column selection.
   * @param {number|Array<number>} row Row selection.
   * @param {Object} [options={}] Host-specific formatting options.
   * @returns {Promise<boolean>} Whether formatting completed.
   */
  async format(sheet, column, row, options = {}) {
    this._requireOpened();
    sheet = this._sheet(sheet);
    var cells = this._cells(column, row);
    var normalized = this._formatOptions(options);
    await this._request('format', [sheet, cells.columns, cells.rows, normalized]);
    return true;
  }

  /**
   * Starts the spreadsheet application.
   * @param {boolean} [visible=true] Whether the application window is visible.
   * @returns {Promise<*>}
   */
  async start(visible = true) {
    return await this._start(visible);
  }

  /**
   * Changes the spreadsheet application visibility.
   * @param {boolean} visible Whether the application window is visible.
   * @returns {Promise<*>}
   */
  async visible(visible) {
    return await this._visible(visible);
  }

  /**
   * Closes the current spreadsheet.
   * @param {boolean} [save=true] Whether to save changes before closing.
   * @returns {Promise<*>}
   */
  async close(save = true) {
    return await this._close(save);
  }

  /**
   * Quits the spreadsheet application and closes the link.
   * @param {boolean} [save=true] Whether to save changes before quitting.
   * @returns {Promise<*>}
   */
  async quit(save = true) {
    return await this._quit(save);
  }

  /**
   * Opens an existing spreadsheet.
   * @param {string} file_path Absolute or workspace-relative spreadsheet path.
   * @returns {Promise<number>} Number of sheets in the spreadsheet.
   */
  async open(file_path) {
    return await this._open(file_path);
  }

  /**
   * Creates a new spreadsheet.
   * @returns {Promise<number>} Number of sheets in the new spreadsheet.
   */
  async new() {
    return await this._newDocument();
  }

  /**
   * Adds a sheet and returns its one-based index.
   * @param {string} name Sheet name.
   * @returns {Promise<number>} One-based index of the new sheet.
   */
  async addSheet(name) {
    return await this._addSheet(name);
  }

  /**
   * Removes a sheet selected by its one-based index.
   * @param {number} sheet One-based sheet index.
   * @returns {Promise<*>}
   */
  async removeSheet(sheet) {
    return await this._removeSheet(sheet);
  }

  /**
   * Changes a sheet name.
   * @param {number} sheet One-based sheet index.
   * @param {string} name New sheet name.
   * @returns {Promise<*>}
   */
  async setSheetName(sheet, name) {
    return await this._setSheetName(sheet, name);
  }

  /**
   * Writes data to one or more spreadsheet cells.
   * @param {number} sheet One-based sheet index.
   * @param {number|Array<number>} column One-based column index or indexes.
   * @param {number|Array<number>} row One-based row index or indexes.
   * @param {*|Array<*>} data One value, a broadcast value, or one value per cell.
   * @returns {Promise<*>}
   */
  async write(sheet, column, row, data) {
    return await this._write(sheet, column, row, data);
  }

  /**
   * Reads one or more spreadsheet cells.
   * @param {number} sheet One-based sheet index.
   * @param {number|Array<number>} column One-based column index or indexes.
   * @param {number|Array<number>} row One-based row index or indexes.
   * @returns {Promise<Object|Array<Object>>} Cell value, string and formula records.
   */
  async read(sheet, column, row) {
    return await this._read(sheet, column, row);
  }

  /**
   * Changes one or more column widths in millimetres.
   * @param {number} sheet One-based sheet index.
   * @param {number|Array<number>} column One-based column index or indexes.
   * @param {number|Array<number>} width Width value or values in millimetres.
   * @returns {Promise<*>}
   */
  async setColumnWidth(sheet, column, width) {
    return await this._setSize('setColumnWidth', sheet, column, width);
  }

  /**
   * Changes one or more row heights in millimetres.
   * @param {number} sheet One-based sheet index.
   * @param {number|Array<number>} row One-based row index or indexes.
   * @param {number|Array<number>} height Height value or values in millimetres.
   * @returns {Promise<*>}
   */
  async setRowHeight(sheet, row, height) {
    return await this._setSize('setRowHeight', sheet, row, height);
  }

  /**
   * Saves the current spreadsheet.
   * @returns {Promise<*>}
   */
  async save() {
    return await this._save();
  }

  /**
   * Saves the current spreadsheet to a new file.
   * @param {string} file_path Absolute or workspace-relative spreadsheet path.
   * @returns {Promise<*>}
   */
  async saveAs(file_path) {
    return await this._saveAs(file_path);
  }

}

exports.PRDC_JSLAB_SPREADSHEET_LINK = PRDC_JSLAB_SPREADSHEET_LINK;
