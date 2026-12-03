/**
 * @file JSLAB terminal window controller
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */


const { Terminal } = require('@xterm/xterm');
const { FitAddon } = require('@xterm/addon-fit');

/**
 * Controls the system-shell Terminal window through injected host services.
 */
class PRDC_JSLAB_WIN_SYSTEM_TERMINAL {

  /**
   * Connects the window controller to its host services.
   * @param {Object} platform Window service adapter.
   */
  constructor(platform) {
    this.platform = platform;
    this._closed = false;
  }


  /**
   * Initializes window state, controls and host events after the document loads.
   * @returns {void}
   */
  onReady() {
    const { host, clipboard } = this.platform;
    var obj = this;
    var configuration = obj.platform.getTerminalConfiguration();
    obj.terminal_window_id = configuration.id;
    obj.terminal_options = configuration.options;

    obj.terminal_name = typeof obj.terminal_options.name === 'string' ? obj.terminal_options.name : language.currentString(666);

    document.title = obj.terminal_name;
    obj.container = document.getElementById('terminal-container');
    obj.fit_addon = new FitAddon();
    obj.terminal = new Terminal({
      allowTransparency: false,
      convertEol: false,
      cursorBlink: true,
      cursorStyle: 'bar',
      fontFamily: 'Roboto Mono, Consolas, monospace',
      fontSize: 14,
      lineHeight: 1.15,
      scrollback: 10000,
      theme: {
        background: '#0c0c0c',
        foreground: '#f2f2f2',
        cursor: '#f7df1e',
        selectionBackground: '#2e85c780'
      }
    });
    obj.pty_id = null;
    obj.resize_timer = null;

    obj.terminal.loadAddon(obj.fit_addon);

    obj.terminal.open(obj.container);

    obj.terminal.onData(function(data) {
      if(obj.pty_id === null) {
        return;
      }
      host.sendSync('sync-message', 'pty', {
        action: 'write',
        data: { id: obj.pty_id, buffer: obj.platform.encodeTerminalData(data) }
      });
    });

    obj.terminal.attachCustomKeyEventHandler(function(event) {
      if(event.type !== 'keydown') {
        return true;
      }
      if(event.ctrlKey && event.shiftKey && event.code === 'KeyC' && obj.terminal.hasSelection()) {
        clipboard.writeText(obj.terminal.getSelection());
        return false;
      }
      if(event.ctrlKey && event.shiftKey && event.code === 'KeyV') {
        var text = clipboard.readText();
        if(text && obj.pty_id !== null) {
          host.sendSync('sync-message', 'pty', {
            action: 'write',
            data: { id: obj.pty_id, buffer: obj.platform.encodeTerminalData(text) }
          });
        }
        return false;
      }
      return true;
    });

    obj._on_pty = function(_event, data) {
      if(obj._closed || !data || data.id !== obj.pty_id) {
        return;
      }
      if(data.type === 'data') {
        var output = obj.platform.decodeTerminalData(data.buffer);
        obj.terminal.write(output);
        host.send('TerminalWindowEvent', {
          id: obj.terminal_window_id,
          type: 'data',
          data: output
        });
      } else if(data.type === 'exit') {
        obj.pty_id = null;
        var code = typeof data.exitCode === 'number' ? data.exitCode : '';
        obj.terminal.writeln('\r\n\x1b[90m[' + language.formatLang(670, { code: code }) + ']\x1b[0m');
        host.send('TerminalWindowEvent', {
          id: obj.terminal_window_id,
          type: 'exit',
          exitCode: data.exitCode,
          signal: data.signal
        });
      }
    };
    host.on('pty', obj._on_pty);

    obj._on_resize = obj.fitTerminal.bind(obj);
    window.addEventListener('resize', obj._on_resize);
    obj._on_unload = () => obj._dispose();
    window.addEventListener('unload', obj._on_unload, { once: true });

    obj._on_command = function(_event, action, data) {
      if(obj._closed) return;
      if(action === 'set-language') {
        language.set(data);
        document.title = obj.terminal_name;
      }
      if(action === 'set-name') {
        obj.terminal_name = String(data || language.currentString(666));
        document.title = obj.terminal_name;
      }
      if(action === 'write') {
        obj.writeShell(data);
      }
      if(action === 'clear') {
        obj.terminal.clear();
        obj.terminal.focus();
      }
      if(action === 'restart') {
        obj.startShell();
      }
      if(action === 'focus') {
        if(obj.pty_id === null) {
          obj.startShell();
        } else {
          obj.fitTerminal();
          obj.terminal.focus();
        }
      }
    };
    host.on('TerminalWindow', obj._on_command);
  }

  /**
   * Retires terminal input, output and resize work before the renderer is removed.
   * @returns {void}
   */
  _dispose() {
    if(this._closed) return;
    this._closed = true;
    this.pty_id = null;
    clearTimeout(this.resize_timer);
    this.resize_timer = null;
    window.removeEventListener('unload', this._on_unload);
    window.removeEventListener('resize', this._on_resize);
    const { host } = this.platform;
    host.removeListener('pty', this._on_pty);
    host.removeListener('TerminalWindow', this._on_command);
    this.terminal.dispose();
  }

  /**
   * Fits the emulator and synchronizes its rows and columns with the PTY.
   * @returns {void}
   */
  fitTerminal() {
    if(this._closed) return;
    const { host } = this.platform;
    var obj = this;
    clearTimeout(obj.resize_timer);
    obj.resize_timer = setTimeout(function() {
      if(obj._closed) return;
      obj.resize_timer = null;
      try {
        obj.fit_addon.fit();
        if(obj.pty_id !== null) {
          host.sendSync('sync-message', 'pty', {
            action: 'resize',
            data: { id: obj.pty_id, cols: obj.terminal.cols, rows: obj.terminal.rows }
          });
        }
      } catch(error) {}
    }, 30);
  }

  /**
   * Starts a fresh interactive system shell in the current terminal view.
   * @returns {boolean} Whether the view acquired a live shell.
   */
  startShell() {
    if(this._closed || this._starting_shell) return false;
    const { host } = this.platform;
    this._starting_shell = true;
    try {
      const previous = this.pty_id;
      this.pty_id = null;
      if(previous !== null) {
        host.sendSync('sync-message', 'pty', { action: 'kill', data: { id: previous } });
      }
      if(this._closed) return false;
      this.terminal.reset();
      this.fit_addon.fit();
      const id = this.platform.createShell(this.terminal_options, {
        cols: this.terminal.cols, rows: this.terminal.rows
      });
      const started = Number.isSafeInteger(id) && id > 0;
      if(this._closed) {
        if(started) host.sendSync('sync-message', 'pty', { action: 'kill', data: { id } });
        return false;
      }
      if(!started) {
        this.terminal.writeln(language.currentString(791));
        host.send('TerminalWindowEvent', { id: this.terminal_window_id, type: 'exit', exitCode: null, signal: null });
        return false;
      }
      this.pty_id = id;
      host.send('TerminalWindowEvent', { id: this.terminal_window_id, type: 'started' });
      this.terminal.focus();
      return true;
    } catch(error) {
      if(!this._closed) throw error;
      return false;
    } finally {
      this._starting_shell = false;
    }
  }

  /**
   * Writes text to the shell, starting it first when necessary.
   * @param {*} data
   * @returns {*}
   */
  writeShell(data) {
    if(this._closed) return false;
    const { host } = this.platform;
    var obj = this;
    if(obj.pty_id === null && !obj.startShell()) return false;
    return host.sendSync('sync-message', 'pty', {
      action: 'write',
      data: { id: obj.pty_id, buffer: obj.platform.encodeTerminalData(data) }
    });
  }
}

exports.PRDC_JSLAB_WIN_SYSTEM_TERMINAL = PRDC_JSLAB_WIN_SYSTEM_TERMINAL;
