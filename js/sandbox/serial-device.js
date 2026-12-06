/**
 * @file JSLAB library serial device submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');
const { PRDC_JSLAB_TEXT } = require('../other-shared/text');

/**
 * Class for JSLAB serial device submodule.
 */
class PRDC_JSLAB_LIB_SERIAL_DEVICE {

  /**
   * Constructs a serial device submodule object with access to JSLAB's device functions.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   */
  constructor(jsl) {
    this.jsl = jsl;
    this._close_requests = new WeakMap();
  }

  /**
   * Retrieves all available serial ports.
   * @returns {Promise<Array>} Resolves with an array of serial port info.
   */
  async listSerialPorts() {
    return await this.jsl.inter.env.SerialPort.list();
  }

  /**
   * Prompts the browser to authorize a serial port if supported.
   * @returns {Promise<Object|false>}
   */
  async requestSerialPort() {
    if(this.jsl.inter.env.SerialPort &&
        typeof this.jsl.inter.env.SerialPort.requestPort == 'function') {
      return await this.jsl.inter.env.SerialPort.requestPort();
    }
    return false;
  }

  /**
   * Checks if there is a USB device connected with the specified Vendor ID and Product ID.
   * @param {string} VID - Vendor ID of the USB device.
   * @param {string} PID - Product ID of the USB device.
   * @returns {boolean} True if the device is found, false otherwise.
   */
  async checkDeviceUSB(VID, PID) {
    var devices = await this.listSerialPorts();
    if(Array.isArray(devices)) {
      if(this.jsl.debug) {
        this.jsl.inter.env.disp('@checkDeviceUSB: ' + JSON.stringify(devices));
      }
      return devices.some(device => device.vendorId === VID && device.productId === PID);
    }
    return false;
  }

  /**
   * Checks for a connected USB device by STM and an optional Product ID.
   * @param {string} [PID='5740'] - Product ID of the USB device, default is for Virtual COM Port.
   * @returns {boolean} True if the device is found, false otherwise.
   */
  async checkDeviceSTM(PID = '5740') {
    return await this.checkDeviceUSB('0483', PID);
  }

  /**
   * Checks if there is a USB device connected using a CH340 chip.
   * @returns {boolean} True if the device is found, false otherwise.
   */
  async checkDeviceCH340() {
    return await this.checkDeviceUSB('1A86', '7523');
  }

  /**
   * Opens a serial port.
   * @param {string} port_path Port path.
   * @param {number} [baudrate=9600] - Baud rate.
   * @param {Object} [opts_in={}] Additional serial port options.
   * @returns {SerialPort} The opened SerialPort instance.
   */
  connectSerialPorts(port_path, baudrate = 9600, opts_in = {}) {
    var opts = {
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      flowControl: false,
      ...opts_in
    };
    const { SerialPort, serial_port_error_monitor } = this.jsl.inter.env;
    const port = new SerialPort({
      path: port_path,
      baudRate: baudrate,
      ...opts
    });
    const runtime = new WeakRef(this.jsl);
    let close_on_open = false, closing;
    const requestClose = () => {
      if(closing) return closing;
      if(port.isOpen || typeof port.opening?.then === 'function') {
        const completion = runtime.deref()?.inter.env._closeSerialPort?.(port);
        if(completion) {
          closing = completion.finally(() => { closing = undefined; });
          return closing;
        }
        if(port.isOpen) return port.close();
      }
      close_on_open = true;
    };
    this._close_requests.set(port, requestClose);
    const registerCleanup = () => runtime.deref()?.addForCleanup(port, requestClose);
    let unregister = registerCleanup();
    const releaseOwnership = () => {
      close_on_open = false;
      unregister?.();
      unregister = undefined;
    };
    const releaseFailedOpen = () => {
      if(!port.isOpen && port.opening !== true) releaseOwnership();
    };
    port.on('close', releaseOwnership);
    if(serial_port_error_monitor) {
      // Observe native startup failures without consuming the caller's error event.
      port.on(serial_port_error_monitor, releaseFailedOpen);
    } else {
      try {
        const opening = port.opening;
        const then = opening?.then;
        if(typeof then === 'function') Reflect.apply(then, opening, [releaseFailedOpen, releaseFailedOpen]);
      } catch {
        releaseFailedOpen();
      }
    }
    port.on('open', async function() {
      if(close_on_open) {
        close_on_open = false;
        try {
          await requestClose();
        } catch{}
        return;
      }
      unregister ??= registerCleanup();
      try {
        await port.set({
          dtr: true,
          rts: false
        }, () => {});
      } catch(err) {}
    });

    return port;
  }

  /**
   * Absorbs late native errors after a terminal has given up its port.
   * @returns {void}
   */
  static _ignoreClosedPortError() {}

  /**
   * Lists ports for a chooser, requesting browser authorization if necessary.
   * @param {AbortSignal} [signal] Lifetime of the workspace that opened the chooser.
   * @returns {Promise<Array|undefined>} Available ports, or undefined after cancellation.
   */
  async _listSelectablePorts(signal) {
    if(signal?.aborted) return;
    const NativePromise = this.jsl._Promise || Promise;
    const wait = value => PRDC_JSLAB_EXECUTION.waitForOperation(value, signal, NativePromise);
    const ports = await wait(this.listSerialPorts());
    if(signal?.aborted) return;
    if(ports.length) return ports;
    await wait(this.requestSerialPort());
    if(signal?.aborted) return;
    return wait(this.listSerialPorts());
  }

  /**
   * Opens a chooser window and handles workspace cancellation during its load.
   * @param {AbortSignal|undefined} workspace Lifetime of the originating workspace.
   * @returns {Promise<Object|undefined>} Ready chooser window or undefined on cancellation.
   */
  async _openSerialChooser(workspace) {
    try {
      return await this.jsl.inter.windows._openBlankWindow();
    } catch(error) {
      if(!workspace?.aborted || error?.name !== 'JslabInterrupted') throw error;
    }
  }

  /**
   * Sizes a chooser after layout while its window and workspace still own it.
   * @param {Object} win Chooser window owner.
   * @param {number} width Chooser width in pixels.
   * @param {string} title Window title.
   * @param {AbortSignal|undefined} workspace Lifetime of the originating workspace.
   * @returns {Promise<boolean>} Whether the chooser is ready for selection.
   */
  async _layoutSerialChooser(win, width, title, workspace) {
    const { windows, non_blocking } = this.jsl.inter;
    const { wid } = win;
    if(!windows._isWindowCurrent(wid, win)) return false;
    if(!workspace?.aborted) {
      await win.setTitle(title);
    }
    if(!windows._isWindowCurrent(wid, win)) return false;
    if(!workspace?.aborted) {
      win._updateLanguage();
      win.addUI();
      await win.setSize(width, 100);
      await PRDC_JSLAB_EXECUTION.waitForOperation(non_blocking.waitMSeconds(30), workspace,
        this.jsl._Promise || Promise);
    }
    if(!windows._isWindowCurrent(wid, win)) return false;
    if(workspace?.aborted) {
      await windows.closeWindow(wid);
      return false;
    }
    await win.setSize(width, Math.min(win.dom.body.offsetHeight, 500));
    if(workspace?.aborted && windows._isWindowCurrent(wid, win)) await windows.closeWindow(wid);
    return !workspace?.aborted && windows._isWindowCurrent(wid, win);
  }

  /**
   * Owns the chooser until a selection is made, its window closes, or the workspace clears.
   * @param {number} wid Chooser window identifier.
   * @param {Object} win Chooser window owner.
   * @param {AbortSignal|undefined} workspace Lifetime of the originating workspace.
   * @param {*} cancelled Result to return without a selection.
   * @param {Function} bind Installs the click handlers with a guarded selection callback.
   * @returns {Promise<*>} Selected value or cancellation result.
   */
  async _waitForSerialSelection(wid, win, workspace, cancelled, bind) {
    const { windows } = this.jsl.inter;
    const NativePromise = this.jsl._Promise || Promise;
    const closed = win._closedSignal();
    const signal = workspace ? AbortSignal.any([workspace, closed]) : closed;
    let waiting = true;
    let result = cancelled;
    try {
      if(signal.aborted || !windows._isWindowCurrent(wid, win)) return cancelled;
      const selection = new NativePromise(resolve => {
        bind(read => {
          if(!waiting || signal.aborted || !windows._isWindowCurrent(wid, win)) return;
          resolve(read());
          waiting = false;
        });
      });
      const selected = await PRDC_JSLAB_EXECUTION.waitForOperation(selection, signal, NativePromise);
      if(!signal.aborted) result = selected;
    } finally {
      waiting = false;
      if(windows._isWindowCurrent(wid, win)) await windows.closeWindow(wid);
    }
    return workspace?.aborted ? cancelled : result;
  }

  /**
   * Opens a window to choose a serial port.
   * @returns {Promise<string|false>}
   */
  async chooseSerialPort() {
    const workspace = this.jsl.inter.execution?.signal();
    const ports = await this._listSelectablePorts(workspace);
    if(workspace?.aborted) return false;
    const win = await this._openSerialChooser(workspace);
    if(!win) return false;
    const { dom, wid } = win;
    var ports_list = '';
    if(ports.length > 0) {
      for(var port of ports) {
        ports_list += `<li class="ui" port='${port.path}'>${port.friendlyName}</li>`;
      }
    } else {
      ports_list += '<li class="ui"><str sid="230"></str></li>';
    }
    dom.body.innerHTML = `<ul class="ui">${ports_list}</ul>`;
    const ready = await this._layoutSerialChooser(win, 300, this.jsl.inter.lang.currentString(361), workspace);
    if(!ready || ports.length === 0) return false;
    return this._waitForSerialSelection(wid, win, workspace, false, select => {
      dom.querySelectorAll('li').forEach(li => {
        li.addEventListener('click', () => select(() => li.getAttribute('port')));
      });
    });
  }


  /**
   * Opens a window to choose serial options.
   * @returns {Promise<Array>} Selected port and baud rate, or two false values on cancellation.
   */
  async chooseSerialOptions() {
    const workspace = this.jsl.inter.execution?.signal();
    const ports = await this._listSelectablePorts(workspace);
    if(workspace?.aborted) return [false, false];
    const win = await this._openSerialChooser(workspace);
    if(!win) return [false, false];
    const { dom, wid } = win;
    var ports_list = '';
    if(ports.length > 0) {
      for(var port of ports) {
        ports_list += `<option value='${port.path}'>${port.friendlyName}</option>`;
      }
    } else {
      ports_list += "<option value='' str='230'></option>";
    }
    dom.body.innerHTML = `
    <label class="ui"><str sid="232"></str>:</label>
    <select class="ui" id="port">${ports_list}</select>
    <label class="ui"><str sid="233"></str>:</label>
    <input  class="ui"type="text" id="baudrate" str="233"></input>
    <button class="ui blue" id="choose"><str sid="231"></str></button>`;
    const ready = await this._layoutSerialChooser(win, 400, this.jsl.inter.lang.currentString(362), workspace);
    if(!ready) return [false, false];

    if(ports.length == 0) {
      this.jsl.inter.warn('@chooseSerialOptions: ' + this.jsl.inter.lang.currentString(230));
      await this.jsl.inter.windows.closeWindow(wid);
      return [false, false];
    }
    return this._waitForSerialSelection(wid, win, workspace, [false, false], select => {
      dom.getElementById('choose').addEventListener('click', () => select(() => [
        dom.getElementById('port').value,
        Number(dom.getElementById('baudrate').value)
      ]));
    });
  }

  /**
   * Opens a serial terminal.
   * @param {string} port_path - The identifier or path of the serial port to connect to.
   * @param {number} [baudrate] - The communication speed in bits per second.
   * @param {Object} [opts={}] - An optional configuration object for additional settings.
   * @returns {Promise<Object>} A promise that resolves with the terminal context.
   */
  async openSerialTerminal(port_path, baudrate = 9600, opts = {}) {
    var obj = this;

    if(!baudrate) {
      baudrate = 9600;
    }

    const windows = this.jsl.inter.windows;
    const port_workspace = this.jsl.inter.execution?.signal();
    const wid = windows.openWindow('serial_terminal.html');
    const win = await windows._prepareWindow(wid);
    windows._requireCurrentWindow(wid, win);
    const context = win.context;
    let port;
    try {
      win.addUI();
      win.addScript("../js/other-shared/terminal-buffer.js");
      await windows._waitForWindowCondition(wid, () => !!context.PRDC_JSLAB_TERMINAL_BUFFER);
      win.addScript("../js/windows/serial-terminal.js");
      const serial_terminal_label = this.jsl.inter.lang.currentString(519);
      await win.setTitle(port_path + ' (' + baudrate + ') | ' + serial_terminal_label);
      await win.setSize(500, 500);
      windows._requireCurrentWindow(wid, win);
      context.document.getElementById('terminal-title').innerText = port_path + ' (' + baudrate + ')';
      win._updateLanguage();

      await windows._waitForWindowCondition(wid, () => !!context.terminal);
      windows._requireCurrentWindow(wid, win);
      context.terminal.setOptions(opts);
      port = this.connectSerialPorts(port_path, baudrate);
    } catch(error) {
      await windows._closeFailedWindow(wid, win, error);
      throw error;
    }

    let closed = false;
    let language_timer;
    const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });
    const reportError = error => {
      if(!closed) obj.jsl.inter.env.error(String(error), false);
    };
    const canUsePort = () => !closed && !port_workspace?.aborted;
    const reportPortError = error => {
      if(canUsePort()) reportError(error);
    };
    const runCodec = (codec, value) => {
      const { jsl } = obj;
      const execution = jsl.inter.execution;
      const generation = execution?.generation;
      try {
        return Reflect.apply(codec, opts, [value]);
      } finally {
        if(jsl.ready && !jsl.no_stats && execution?.generation === generation) {
          jsl._scheduleActivityWorkspaceRefresh();
        }
      }
    };
    const onData = data => {
      if(!canUsePort()) return;
      try {
        if(typeof opts.decodeData !== 'function') {
          const text = typeof data === 'string' ? data : utf8.decode(data, { stream: true });
          if(text) context.terminal.addMessage('', PRDC_JSLAB_TEXT.escapeHTML(text, 'text'), text);
          return;
        }
        const data_in = runCodec(opts.decodeData, data);
        if(!canUsePort() || data_in === false) return;
        if(Array.isArray(data_in)) {
          for(const message of data_in) {
            if(!canUsePort()) return;
            context.terminal.addMessage('', message);
          }
        } else {
          context.terminal.addMessage('', data_in);
        }
      } catch(error) {
        reportPortError(error);
      }
    };
    port.on('error', reportPortError);
    port.on('data', onData);
    const closePort = async () => {
      if(closed) return;
      closed = true;
      if(language_timer !== undefined) {
        const timer = language_timer;
        language_timer = undefined;
        try { (obj.jsl._clearTimeout || clearTimeout)(timer); } catch {}
      }
      const ignore = PRDC_JSLAB_LIB_SERIAL_DEVICE._ignoreClosedPortError;
      port.on('error', ignore);
      port.removeListener('error', reportPortError);
      port.removeListener('data', onData);
      try {
        await obj._close_requests.get(port)();
      } catch{}
    };
    win._closedSignal().addEventListener('abort', () => {
      void closePort().catch(error => obj.jsl.inter.env.error(String(error), false));
    }, { once: true });

    function sendMessage() {
      if(!canUsePort()) return;
      let data_out;
      try {
        const input = context.terminal.message_input.value;
        data_out = typeof opts.encodeData === 'function' ? runCodec(opts.encodeData, input) : input;
      } catch(error) {
        reportPortError(error);
        return;
      }
      if(canUsePort() && data_out !== false) {
        try {
          PRDC_JSLAB_EXECUTION.observeCallbackResult(port.write(data_out), obj.jsl._Promise || Promise, reportPortError);
        } catch(error) {
          reportPortError(error);
        }
        if(canUsePort()) {
          context.terminal.message_input.value = '';
          context.terminal.autoResizeInput();
        }
      }
    }

    context.terminal.message_input.addEventListener('keydown', function(e) {
      if(e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
    context.document.getElementById('send-button')
      .addEventListener('click', function(e) {
        sendMessage();
      });

    const scheduleLanguageUpdate = () => {
      if(closed || language_timer !== undefined) return;
      language_timer = (obj.jsl._setTimeout || setTimeout)(() => {
        language_timer = undefined;
        if(!closed) win._updateLanguage();
      }, 30);
    };
    context.document.getElementById('timestamp').addEventListener('click', scheduleLanguageUpdate);
    context.document.getElementById('autoscroll').addEventListener('click', scheduleLanguageUpdate);

    async function saveLog() {
      if(closed) return;
      const window_signal = win._closedSignal();
      const workspace = obj.jsl.inter.execution?.signal();
      const signal = workspace ? AbortSignal.any([window_signal, workspace]) : window_signal;
      if(signal.aborted) return;
      try {
        const data = context.terminal.getLog();
        const options = {
          title: obj.jsl.inter.lang.currentString(58),
          defaultPath: 'terminal_' + obj.jsl.inter.time.getDateTimeStr() + '.log',
          buttonLabel: obj.jsl.inter.lang.currentString(58),
          filters: [
            {name: 'Log', extensions: ['log', 'txt']},
            {name: obj.jsl.inter.lang.currentString(345), extensions: ['*']}
          ]
        };
        const save_target = await obj.jsl.inter.file_system._chooseSaveTarget(options, signal);
        if(signal.aborted || !save_target) return;
        var log_path = typeof save_target == 'object' ? save_target.filePath : save_target;
        const env = obj.jsl.inter.env;
        if(typeof env.saveLocalFile == 'function' && typeof save_target == 'object') {
          const saving = env.saveLocalFile(save_target, data, {
            mimeType: 'text/plain;charset=utf-8',
            filePath: log_path
          }, signal);
          await PRDC_JSLAB_EXECUTION.waitForOperation(saving, signal, obj.jsl._Promise || Promise);
          return;
        }
        env.writeFileSync(log_path, data);
      } catch(error) {
        if(!signal.aborted) reportError(error);
      }
    }
    const save_button = context.document.getElementById('save-log');
    if(!this.jsl.inter.env._bindUIEvent?.(save_button, 'click', saveLog)) {
      save_button.addEventListener('click', saveLog);
    }

    return context;
  }

  /**
   * Prompts the user to choose serial options and opens a serial terminal if a valid port is selected.
   * @param {Object} [opts={}] - An optional configuration object for additional settings.
   * @returns {Promise<Object|undefined>} A promise that resolves with the terminal context if a serial port is chosen.
   */
  async chooseSerialTerminal(opts) {
    var [port, baudrate] = await this.chooseSerialOptions();
    if(port) {
      return await this.openSerialTerminal(port, baudrate, opts);
    }
  }
}

exports.PRDC_JSLAB_LIB_SERIAL_DEVICE = PRDC_JSLAB_LIB_SERIAL_DEVICE;
