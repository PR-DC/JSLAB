/**
 * @file JSLAB Electron runtime services
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_DEBUGGER_DISPATCHER } = require("../other-shared/debugger-dispatcher");
const { PRDC_JSLAB_CLI_SESSION } = require('../cli/session');
const cp = require('child_process');
const v8 = require('v8');
const path = require('path');
const fs = require('fs');

const { BrowserWindow, MenuItem } = require('electron');
const { PRDC_JSLAB_ELECTRON_CHROMIUM_DEBUGGER } = require('./chromium-debugger');

const windows_bluetooth_scan = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$metadata = Join-Path $env:windir 'System32\WinMetadata'
$parameters = New-Object System.CodeDom.Compiler.CompilerParameters
$parameters.CompilerOptions = (@('Windows.Devices.winmd', 'Windows.Foundation.winmd', 'Windows.Storage.winmd') | ForEach-Object {
  '/reference:"' + (Join-Path $metadata $_) + '"'
}) -join ' '
$framework = [Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()
foreach($assembly in @('System.dll', 'System.Core.dll', 'System.Runtime.dll', 'System.Runtime.WindowsRuntime.dll',
    'System.Runtime.InteropServices.WindowsRuntime.dll')) {
  $parameters.ReferencedAssemblies.Add((Join-Path $framework $assembly)) | Out-Null
}
$source = @'
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using Windows.Devices.Bluetooth.Advertisement;
using Windows.Foundation;
using Windows.Storage.Streams;

public static class JSLABBluetoothAdvertisements {
  public class Section {
    public byte Type { get; set; }
    public byte[] Data { get; set; }
  }
  public class Advertisement {
    public string Address { get; set; }
    public short RSSI { get; set; }
    public string LocalName { get; set; }
    public string[] ServiceUUIDs { get; set; }
    public Section[] Sections { get; set; }
  }
  public static Advertisement[] Scan(int milliseconds) {
    var devices = new Dictionary<ulong, Advertisement>();
    var watcher = new BluetoothLEAdvertisementWatcher();
    watcher.ScanningMode = BluetoothLEScanningMode.Active;
    TypedEventHandler<BluetoothLEAdvertisementWatcher, BluetoothLEAdvertisementReceivedEventArgs> received = (sender, packet) => {
      if(packet.BluetoothAddress == 0 || packet.RawSignalStrengthInDBm == -127) return;
      lock(devices) {
        Advertisement row;
        if(!devices.TryGetValue(packet.BluetoothAddress, out row)) {
          if(devices.Count >= 1024) return;
          row = new Advertisement { Address = packet.BluetoothAddress.ToString("X12"), LocalName = "",
            ServiceUUIDs = new string[0], Sections = new Section[0] };
          devices.Add(packet.BluetoothAddress, row);
        }
        row.RSSI = packet.RawSignalStrengthInDBm;
        var advertisement = packet.Advertisement;
        if(!String.IsNullOrEmpty(advertisement.LocalName)) row.LocalName = advertisement.LocalName;
        row.ServiceUUIDs = row.ServiceUUIDs.Union(advertisement.ServiceUuids.Select(uuid => uuid.ToString())).ToArray();
        var sections = new List<Section>();
        foreach(var item in advertisement.DataSections) {
          using(var reader = DataReader.FromBuffer(item.Data)) {
            var bytes = new byte[reader.UnconsumedBufferLength];
            reader.ReadBytes(bytes);
            sections.Add(new Section { Type = item.DataType, Data = bytes });
          }
        }
        var replaced_types = new HashSet<byte>(sections.Select(section => section.Type));
        row.Sections = row.Sections.Where(section => !replaced_types.Contains(section.Type)).Concat(sections).ToArray();
      }
    };
    watcher.Received += received;
    try {
      watcher.Start();
      // WinRT can still report Created when Start returns.
      Thread.Sleep(milliseconds);
    } finally {
      watcher.Stop();
      watcher.Received -= received;
    }
    lock(devices) return devices.Values.ToArray();
  }
}
'@
Add-Type -TypeDefinition $source -CompilerParameters $parameters
`;

/**
 * Implements runtime services for the application host.
 */
class PRDC_JSLAB_ELECTRON_SANDBOX_HOST {

  /**
   * Connects host services to the owning application.
   * @param {Object} application Application host controller.
   */
  constructor(application) {
    this.application = application;
    this._debugger_commands = new PRDC_JSLAB_DEBUGGER_DISPATCHER({
      getDebugger: () => application.debugger,
      selectFrame: (args, state) => this._selectDebugFrame(args, state)
    }, { inspect: 'properties', evaluate: 'evaluate', resume: 'resume' });
    this.jobs = new Map();
    this.owners = new WeakSet();
    this._renderer_releases = new WeakMap();
    this._bluetooth_requests = new WeakMap();
  }

  /**
   * Runs the workspace's Bluetooth chooser for bounded discovery or an explicit device selection.
   * @param {Electron.WebContents} owner Workspace web contents.
   * @param {Object} request Device selector, timeout and Web Bluetooth request options.
   * @returns {Promise<Object>} Device list or connection selection status.
   */
  async requestBluetooth(owner, request) {
    const { identifier, timeout, options, key } = request ?? {};
    if(this._bluetooth_requests.has(owner)) throw new Error('A Bluetooth request is already active.');
    if(!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 60000 ||
        !/^__JSLAB_BLE_[0-9a-f-]{36}$/.test(key) || !options || typeof options !== 'object' ||
        (identifier !== undefined && (typeof identifier !== 'string' || !identifier.length))) {
      throw new TypeError('Invalid Bluetooth request.');
    }
    const devices = new Map();
    let callback, timer, resolve_stop, settled = false, selected = false;
    const stopped = new Promise(resolve => { resolve_stop = resolve; });
    const scanning = identifier === undefined;
    const scan = new AbortController();
    const native_scan = scanning && process.platform === 'win32' ? this._scanWindowsBluetooth(timeout, scan.signal).catch(() => []) : [];
    const cancel_request = () => {
      scan.abort();
      cancel();
    };
    const address = this._bluetoothAddress(identifier);
    const choose = id => {
      const select = callback;
      callback = undefined;
      if(!owner.isDestroyed()) select?.(id);
    };
    const cancel = () => {
      if(settled) return;
      settled = true;
      resolve_stop(scanning ? { devices: [...devices.values()] } : { error: 'Bluetooth selection ended before a device was chosen.' });
      choose('');
    };
    const select = (event, list, finish) => {
      event.preventDefault();
      callback = finish;
      for(const { deviceId, deviceName } of list) {
        if(!deviceId) continue;
        const device = { Id: deviceId, Name: deviceName || devices.get(deviceId)?.Name || '' };
        const address = this._bluetoothAddress(deviceId);
        if(address) device.Address = address;
        devices.set(deviceId, device);
      }
      const match = devices.get(identifier) ?? (address && [...devices.values()].find(device => device.Address === address));
      if(!selected && match && callback) {
        selected = true;
        clearTimeout(timer);
        choose(match.Id);
        timer = setTimeout(cancel, timeout);
      }
    };
    this._bluetooth_requests.set(owner, { key, cancel: cancel_request });
    owner.on('select-bluetooth-device', select);
    owner.once('destroyed', cancel_request);
    timer = setTimeout(() => {
      const matching_names = [...devices.values()].filter(device => device.Name === identifier);
      if(!scanning && matching_names.length === 1 && callback) {
        selected = true;
        choose(matching_names[0].Id);
        timer = setTimeout(cancel, timeout);
      } else {
        cancel();
      }
    }, timeout);
    try {
      const source = `(async () => {
        try {
          const key = ${JSON.stringify(key)};
          const request = globalThis[key];
          if(!request) return { error: 'Bluetooth request ended.' };
          const device = await request.select(${JSON.stringify(options)});
          if(globalThis[key] !== request) return { error: 'Bluetooth request ended.' };
          request.device = device;
          return { selected: true };
        } catch(error) {
          return { error: error.message, name: error.name };
        }
      })()`;
      const result = await Promise.race([owner.executeJavaScript(source, true), stopped]);
      if(scanning && (result.devices || result.name === 'NotFoundError')) {
        owner.removeListener('select-bluetooth-device', select);
        const advertisements = new Map((await native_scan).map(item => [this._bluetoothAddress(item.Address), item]));
        return { devices: [...devices.values()].map(device => {
          const advert = device.Address && advertisements.get(device.Address);
          if(!advert) return device;
          const { LocalName, ServiceUUIDs, Sections, RSSI } = advert;
          return { ...device, RSSI, Advertisement: { LocalName, ServiceUUIDs, Sections } };
        }) };
      }
      return result;
    } finally {
      settled = true;
      scan.abort();
      clearTimeout(timer);
      this._bluetooth_requests.delete(owner);
      owner.removeListener('select-bluetooth-device', select);
      owner.removeListener('destroyed', cancel_request);
    }
  }

  /**
   * Normalizes a physical address while keeping other Chromium device identifiers opaque.
   * @param {string} identifier Chromium device identifier or physical address.
   * @returns {string|undefined} Normalized address when the identifier contains one.
   */
  _bluetoothAddress(identifier) {
    if(typeof identifier !== 'string' || !/^(?:[0-9a-f]{12}|(?:[0-9a-f]{2}:){5}[0-9a-f]{2}|(?:[0-9a-f]{2}-){5}[0-9a-f]{2})$/i.test(identifier)) {
      return undefined;
    }
    return identifier.replace(/[:-]/g, '').toUpperCase().match(/../g).join(':');
  }

  /**
   * Collects Windows WinRT advertisements for the Chromium discovery interval.
   * @param {number} timeout Discovery interval in milliseconds.
   * @param {AbortSignal} signal Cancellation signal for discovery.
   * @returns {Promise<Object[]>} Advertisements observed during the interval.
   */
  _scanWindowsBluetooth(timeout, signal) {
    const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const command = windows_bluetooth_scan + `ConvertTo-Json -InputObject @([JSLABBluetoothAdvertisements]::Scan(${timeout})) -Depth 6 -Compress`;
    const encoded = Buffer.from(command, 'utf16le').toString('base64');
    return new Promise((resolve, reject) => {
      cp.execFile(executable, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        signal, timeout: timeout + 5000, windowsHide: true, maxBuffer: 8 * 1024 * 1024
      }, (error, stdout) => {
        if(error) return reject(error);
        try {
          resolve(JSON.parse(stdout));
        } catch(failure) {
          reject(failure);
        }
      });
    });
  }

  /**
   * Cancels a Bluetooth request owned by the requesting workspace.
   * @param {Electron.WebContents} owner Workspace web contents.
   * @param {string} key Request identifier.
   * @returns {void} No result is returned.
   */
  cancelBluetooth(owner, key) {
    const request = this._bluetooth_requests.get(owner);
    if(request?.key === key) request.cancel();
  }

  /**
   * Create sandbox window
   * @returns {void}
   */
  createSandboxWindow() {
    const contextMenu = require('electron-context-menu');
    var obj = this;
    const sandbox = this.application.win_sandbox = new BrowserWindow({
      title: this.application.currentString(512),
      minWidth: 720,
      minHeight: 500,
      icon: this.application.app_icon, // png to ico https://icoconvert.com/
      show: false,
      backgroundColor: '#ffffff',
      opacity: this.application.win_opacity,
      webPreferences: {
        nodeIntegration: true,
        nodeIntegrationInWorker: true,
        contextIsolation: false,
        backgroundThrottling: false
      }
    });
    const sandbox_owner_id = sandbox.webContents.id;
    const isCurrent = () => this.application.win_sandbox === sandbox && !sandbox.isDestroyed();
    // The Main window and Editor keep their debugger views when the sandbox is replaced.
    const previous_debugger = this.application.debugger;
    const revision = previous_debugger ? previous_debugger.revision + 1 : 0;
    const sandbox_debugger = this.application.debugger = new PRDC_JSLAB_ELECTRON_CHROMIUM_DEBUGGER(sandbox.webContents, {
      state: state => {
        if(!isCurrent()) return;
        this.application._liveContents(this.application.win_main)?.send('MainWindow', 'debugger-state', state);
        this.application._liveContents(this.application.win_editor)?.send('EditorWindow', 'debugger-state', state);
      },
      settings: settings => this.application.store.set('debugger-settings', settings),
      interrupted: (_id, result) => {
        if(!isCurrent()) return;
        if(this.application.automation && this.application.automation.active_id) {
          this.application.automation.complete({ id: this.application.automation.active_id,
            result: { success: false, interrupted: true, error: 'Execution interrupted.',
              cleanup_errors: result.cleanup_errors, output: [] } });
        } else if(this.application.automation) {
          this.application.automation.busy = false;
        }
        if(this.application.win_main && !this.application.win_main.isDestroyed()) {
          this.application.win_main.send('MainWindow', 'code-evaluated', { interrupted: true });
          this.application.win_main.send('MainWindow', 'disp', 'Execution interrupted.');
          for(const error of result.cleanup_errors || []) {
            this.application.win_main.send('MainWindow', 'warn', 'Cleanup: ' + error);
          }
        }
      },
      error: error => {
        if(!isCurrent() || this.application.is_app_quitting) return;
        if(this.application.win_main && !this.application.win_main.isDestroyed()) {
          this.application.win_main.send('MainWindow', 'warn', error.message);
        }
        console.error('[debugger] ' + error.message);
      }
    }, revision);
    this.application.debugger_view_state = { ...sandbox_debugger.status(), frame_index: 0 };
    const saved_debugger = this.application.store.get('debugger-settings', {});
    sandbox_debugger.ready.then(async () => {
      for(const point of saved_debugger.breakpoints || []) {
        if(!isCurrent() || this.application.is_app_quitting) return;
        await sandbox_debugger.setBreakpoint(point.path, point.line, point.condition || '', point.enabled !== false);
      }
      if(saved_debugger.pause_on_exceptions && isCurrent() && !this.application.is_app_quitting) {
        await sandbox_debugger.setExceptionPause(saved_debugger.pause_on_exceptions);
      }
    }).catch(error => {
      if(isCurrent() && !this.application.is_app_quitting) console.error('[debugger settings] ' + error.message);
    });
    this.application.windows.bindAttentionReset(this.application.win_sandbox);

    // Hide menu
    this.application.win_sandbox.setMenu(null);
    if(!this.application.cli_mode) {
      this.application.instance_router.trackWindowActivity(this.application.win_sandbox);
    }

    // and load the index.html of the app
    this.application.win_sandbox.loadFile(app_path + '/html/sandbox.html');
    if(this.application.automation) {
      this.application.win_sandbox.webContents.on('console-message', function({ level, message }) {
        if(!isCurrent()) return;
        obj.application.automation.captureConsole(level, message);
        if(obj.application.cli_mode && (level === 'warning' || level === 'error')) {
          console.error('[sandbox console] ' + message);
        }
      });
      this.application.win_sandbox.webContents.on('did-start-loading', function() {
        if(!isCurrent()) return;
        if(sandbox_debugger.execution_id !== null) sandbox_debugger.finish(sandbox_debugger.execution_id);
        obj.application.automation.reset();
      });
      this.application.win_sandbox.webContents.on('destroyed', function() {
        if(obj.application.win_sandbox === sandbox) obj.application.automation.reset();
      });
    }

    if(config.DEBUG) {
      // Show dev tools
      this.application.windows.openDevTools(this.application.win_sandbox);
    }

    // Sub windows
    this.application.win_sandbox.webContents.setWindowOpenHandler(function(handler) {
      if(!isCurrent() || obj.application.is_app_quitting) return { action: 'deny' };
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          minWidth: 250,
          minHeight: 50,
          icon: obj.application.app_icon, // png to ico https://icoconvert.com/
          show: false,
          backgroundColor: '#ffffff',
          opacity: obj.application.win_opacity,
          webPreferences: {
            nodeIntegration: true,
            nodeIntegrationInWorker: true,
            contextIsolation: false,
            backgroundThrottling: false,
            webviewTag: true
          }
        }
      };
    });

    this.application.sandbox_sub_wins = {};
    this.application.win_sandbox.webContents.on('did-create-window', function(sub_win, details) {
      if(!isCurrent() || obj.application.is_app_quitting) {
        if(!sub_win.isDestroyed()) sub_win.destroy();
        return;
      }
      var wid = details.frameName;
      obj.application.sandbox_sub_wins[wid] = sub_win;
      if(!obj.application.cli_mode) {
        obj.application.instance_router.trackWindowActivity(sub_win);
      }
      obj.application.windows.bindAttentionReset(sub_win);

      // Hide menu
      sub_win.setMenu(null);

      // Show window
      sub_win.once('ready-to-show', function() {
        if(sub_win.isDestroyed() || sub_win.forClose) {
          return;
        }
        if(obj.application.cli_mode) {
          sub_win.showInactive();
        } else {
          sub_win.show();
          sub_win.focus();
        }
        obj.application.windows.fadeWindowIn(sub_win, 0.1, 10);

        if(config.DEBUG) {
          obj.application.windows.openDevTools(sub_win);
        }
      });
      if(obj.application.cli_mode) {
        sub_win.webContents.on('did-finish-load', function() {
          if(!sub_win.isDestroyed() && !sub_win.forClose &&
              sub_win.webContents.getURL().endsWith('/figure.html')) {
            sub_win.setOpacity(1);
            sub_win.showInactive();
          }
        });
      }

      sub_win.webContents.on('did-attach-webview', (_e, wc) => {
        if(wc.getUserAgent() == 'presentation-editor-preview') {
          contextMenu({
            window: wc,
            append: function(default_actions, p, win) {
              return [
                new MenuItem({
                  label: obj.application.currentString(321),
                  click: function() {
                    if(!sub_win.forClose) obj.application._liveContents(sub_win)?.send('PresentationEditorWindow', 'go-to-code');
                  },
                  visible: true
                }),
                new MenuItem({
                  label: obj.application.currentString(536),
                  click: function() {
                    if(!sub_win.forClose) obj.application._liveContents(sub_win)?.send('PresentationEditorWindow',
                      'insert-slide-after', { source: 'preview' });
                  },
                  visible: true
                }),
                new MenuItem({
                  label: obj.application.currentString(537),
                  click: function() {
                    if(!sub_win.forClose) obj.application._liveContents(sub_win)?.send('PresentationEditorWindow',
                      'duplicate-slide', { source: 'preview' });
                  },
                  visible: true
                }),
                new MenuItem({
                  label: obj.application.currentString(387),
                  click: function() {
                    if(!sub_win.forClose) obj.application._liveContents(sub_win)?.send('PresentationEditorWindow',
                      'delete-slide', { source: 'preview' });
                  },
                  visible: true
                })
              ];
            }
          });
        }
      });

      let close_notified = false;
      const notifyClosed = (load_failed = false) => {
        if(close_notified || !isCurrent() || obj.application.sandbox_sub_wins[wid] !== sub_win) return;
        close_notified = true;
        obj.application._liveContents(sandbox)?.send('SandboxWindow', 'window-closed', load_failed ? { wid, load_failed } : wid);
      };
      const contents = sub_win.webContents;
      const destroy = () => {
        if(!sub_win.isDestroyed()) sub_win.destroy();
      };
      const initialLoadFailed = (_event, code, _description, _url, is_main_frame) => {
        // ERR_ABORTED can be followed by a successful navigation.
        if(!is_main_frame || code === -3 || sub_win.isDestroyed()) return;
        notifyClosed(true);
        destroy();
      };
      contents.on('did-fail-load', initialLoadFailed);
      contents.once('did-finish-load', () => contents.removeListener('did-fail-load', initialLoadFailed));
      contents.once('render-process-gone', destroy);
      sub_win.once('closed', function() {
        if(obj.application.sandbox_sub_wins[wid] === sub_win) {
          notifyClosed();
          delete obj.application.sandbox_sub_wins[wid];
        }
      });
      sub_win.on('close', function(e) {
        if(!isCurrent() || obj.application.is_app_quitting) return;
        if(sub_win.forClose) {
          e.preventDefault();
          return;
        }
        const contents = obj.application._liveContents(sub_win);
        if(!contents) return;
        const is_presentation_editor = contents.getURL().endsWith('/presentation-editor.html');
        if(is_presentation_editor && !sub_win.presentation_editor_close_ready) {
          e.preventDefault();
          contents.send('PresentationEditorWindow', 'request-close');
          return;
        }
        if(is_presentation_editor) sub_win.emit('presentation-close-accepted');
        e.preventDefault();
        sub_win.forClose = true;
        notifyClosed();
        if(!sub_win.isDestroyed()) sub_win.hide();
        sub_win.presentation_editor_close_ready = false;
        void obj._finishSandboxWindowClose(wid, sub_win).catch(error => {
          if(obj.application._liveContents(sub_win)) console.error(error);
        });
      });

    });

    this.application.win_sandbox.webContents.on('render-process-gone', function(event, details) {
      if(!isCurrent() || obj.application.is_app_quitting) return;
      obj.application.app_logger.logMessage(config.DEBUG_RENDER_GONE_ERROR, config.LOG_RENDER_GONE_ERROR, config.LOG_CODES['render-gone-error'], 'Render gone error', 'Sandbox window render gone error:' + JSON.stringify(event) + ' ' + JSON.stringify(details));
      void obj.application._recoverFromRendererCrash(sandbox_owner_id);
    });

    this.application._on_sandbox_ready = async function() {
      await sandbox_debugger.ready;
      if(!isCurrent() || obj.application.is_app_quitting) return;
      if(obj.application.automation) {
        obj.application.automation.ready = true;
      }
      const startup = [];
      if(!obj.application.cli_mode && !obj.application.store.get('shown-getting-started')) {
        obj.application.store.set('shown-getting-started', 1);
        const contents = obj.application._liveContents(sandbox);
        if(contents) startup.push(contents.executeJavaScript('openDocumentation("about");'));
      }
      const main = obj.application._liveContents(obj.application.win_main);
      if(main) startup.push(main.executeJavaScript(obj.application.sandbox_reload_active ?
        'globalThis.win_main?.onSandboxReset();' : 'globalThis.win_main?._syncSandboxSettings();'));
      obj.application.sandbox_reload_active = false;
      try {
        await Promise.all(startup);
      } catch(error) {
        if(isCurrent() && !obj.application.is_app_quitting) throw error;
      }
    };
  }

  /**
   * Gives the sandbox close notification and renderer hook time to finish before destruction.
   * @param {string|number} wid Window identifier.
   * @param {BrowserWindow} win Window scheduled for destruction.
   * @returns {Promise<void>} Close completion.
   */
  async _finishSandboxWindowClose(wid, win) {
    if(win.isDestroyed()) return;
    let grace, deadline, closed;
    try {
      await Promise.race([
        Promise.all([
          this._releaseWindowRenderer(win),
          new Promise(resolve => { grace = setTimeout(resolve, 500); })
        ]),
        new Promise(resolve => { deadline = setTimeout(resolve, 3000); }),
        new Promise(resolve => { closed = resolve; win.once('closed', closed); })
      ]);
    } finally {
      clearTimeout(grace);
      clearTimeout(deadline);
      win.removeListener('closed', closed);
    }
    this._destroyClosedSandboxWindow(wid, win);
  }

  /**
   * Releases a closed sandbox window even while a script is still running.
   * Delayed cleanup must not remove a replacement window using the same ID.
   * @private
   * @param {string|number} wid Window identifier.
   * @param {BrowserWindow} win Window scheduled for destruction.
   * @returns {void}
   */
  _destroyClosedSandboxWindow(wid, win) {
    if(!win.forClose) {
      return;
    }
    if(!win.isDestroyed()) {
      win.destroy();
    }
    if(this.application.sandbox_sub_wins[wid] === win) {
      delete this.application.sandbox_sub_wins[wid];
    }
  }

  /**
   * Releases graphics resources while a sandbox window's renderer is alive.
   * @param {BrowserWindow} win Sandbox window scheduled to close.
   * @returns {Promise<void>} Settlement of the renderer's close hook.
   */
  async _releaseWindowRenderer(win) {
    const contents = this.application._liveContents(win);
    if(!contents) return;
    let release = this._renderer_releases.get(contents);
    if(!release) {
      let retire, unwatch, retired = false;
      const gone = new Promise(resolve => {
        retire = () => { retired = true; resolve(); };
        win.once('closed', retire);
        unwatch = this.application._watchRendererRetirement(contents, retire);
      });
      const isCurrent = () => !retired && this.application._liveContents(win) === contents;
      const hook = Promise.resolve().then(() => {
        if(isCurrent()) {
          return contents.executeJavaScript('globalThis.__JSLAB_RENDERER_CLOSE__?.()');
        }
      }).catch(error => {
        if(isCurrent()) console.error(error);
      });
      release = Promise.race([hook, gone]).finally(() => {
        win.removeListener('closed', retire);
        unwatch?.();
      });
      this._renderer_releases.set(contents, release);
    }
    await release;
  }

  /**
   * Releases renderer resources for every live sandbox window during app shutdown.
   * @returns {Promise<void>} Settlement of the renderer close hooks.
   */
  async releaseWindowRenderers() {
    await Promise.all(Object.values(this.application.sandbox_sub_wins || {})
      .map(win => this._releaseWindowRenderer(win)));
  }

  /**
   * Gives workspace interruption two seconds of the three-second shutdown
   * deadline so renderer close hooks can still run if workspace cleanup stalls.
   * @param {WebContents} [contents] Sandbox renderer to interrupt.
   * @param {BrowserWindow} [sandbox] Current window required during a reset.
   * @returns {Promise<void>} Settlement of the renderer close hooks.
   */
  async interruptAndReleaseRenderers(contents, sandbox) {
    const app = this.application;
    let timer;
    try {
      const interruption = app._interruptSandbox(contents);
      if(contents) {
        await Promise.race([
          interruption,
          new Promise(resolve => { timer = setTimeout(resolve, 2000); })
        ]);
      } else {
        await interruption;
      }
    } finally {
      clearTimeout(timer);
      if(!sandbox || (app.win_sandbox === sandbox && !sandbox.isDestroyed())) {
        await this.releaseWindowRenderers();
      }
    }
  }

  /**
   * Acknowledges a reset from the current sandbox before its renderer is retired.
   * @param {WebContents} sender Sender of the reset request.
   * @returns {boolean} Whether the request belongs to the live sandbox.
   */
  requestSandboxReset(sender) {
    const app = this.application;
    const sandbox = app.win_sandbox;
    if(app.is_app_quitting || !sender || app._liveContents(sandbox) !== sender) return false;
    if(app.sandbox_reload_active) return true;
    app.sandbox_reload_active = true;
    app.automation?.reset();
    void this._resetSandbox(sandbox, sender).catch(error => {
      if(app.win_sandbox === sandbox) app.sandbox_reload_active = false;
      if(!app.is_app_quitting) console.error(error);
    });
    return true;
  }

  /**
   * Releases the old sandbox's work before creating its replacement.
   * @param {BrowserWindow} sandbox Window being replaced.
   * @param {WebContents} contents Renderer owned by the old window.
   * @returns {Promise<void>} Reset completion.
   */
  async _resetSandbox(sandbox, contents) {
    const app = this.application;
    let timer;
    try {
      await Promise.race([
        Promise.allSettled([
          app._cancelWorkspaceLatexBuilds(contents),
          this.interruptAndReleaseRenderers(contents, sandbox),
          this.cancelOwnerTasks(contents.id)
        ]),
        new Promise(resolve => { timer = setTimeout(resolve, 3000); })
      ]);
    } finally {
      clearTimeout(timer);
    }
    if(app.is_app_quitting || app.win_sandbox !== sandbox) return;
    if(!sandbox.isDestroyed()) sandbox.destroy();
    for(const [id, win] of Object.entries(app.sandbox_sub_wins)) {
      if(win && !win.isDestroyed()) win.destroy();
      if(app.sandbox_sub_wins[id] === win) delete app.sandbox_sub_wins[id];
    }
    this.createSandboxWindow();
  }

  /**
   * Closes open Presentation Editors and waits for their native windows to settle.
   * @returns {Promise<boolean>} Whether all Presentation Editors accepted closure.
   */
  async closePresentationEditors() {
    for(const win of Object.values(this.application.sandbox_sub_wins || {})) {
      const contents = this.application._liveContents(win);
      if(!contents || win.forClose || !contents.getURL().endsWith('/presentation-editor.html')) continue;
      const accepted = await new Promise(resolve => {
        const finish = result => {
          win.removeListener('presentation-close-accepted', accept);
          win.removeListener('closed', accept);
          win.removeListener('presentation-close-cancelled', cancel);
          contents.removeListener('destroyed', accept);
          contents.removeListener('render-process-gone', accept);
          resolve(result);
        };
        const accept = () => finish(true);
        const cancel = () => finish(false);
        win.once('presentation-close-accepted', accept);
        win.once('closed', accept);
        win.once('presentation-close-cancelled', cancel);
        contents.once('destroyed', accept);
        contents.once('render-process-gone', accept);
        win.close();
      });
      if(!accepted) return false;
    }
    return true;
  }

  /**
   * Confirms shutdown or relaunch in each live Presentation Editor.
   * @returns {Promise<boolean>} Whether all live editors approved the application request.
   */
  async confirmPresentationReload() {
    for(const win of Object.values(this.application.sandbox_sub_wins || {})) {
      const contents = this.application._liveContents(win);
      if(!contents || win.forClose || !contents.getURL().endsWith('/presentation-editor.html')) continue;
      const approved = await this.application._waitForWindowConfirmation(win, async owner => {
        // Send save failures as values so Electron can settle the renderer request.
        const result = await owner.executeJavaScript(`
          (async () => {
            try {
              return { approved: await presentation_editor.confirmReload() };
            } catch(error) {
              return { error: String(error?.message ?? error) };
            }
          })()
        `, true);
        if(Object.hasOwn(result, 'error')) throw Error(result.error);
        return result.approved;
      });
      if(!approved) return false;
    }
    return true;
  }

  /**
   * Publishes a frame selection validated by the common runtime coordinator.
   * @param {*} args
   * @param {*} state
   * @returns {*}
   */
  _selectDebugFrame(args, state) {
    this.application.debugger_view_state = { ...state, frame_index: args.frame_index };
    const main = this.application.win_main;
    if(main && !main.isDestroyed?.()) {
      main.send('MainWindow', 'debugger-select-frame', { frame_index: args.frame_index, revision: state.revision });
    }
    if(this.application.win_editor && !this.application.win_editor.isDestroyed()) {
      this.application.win_editor.send('EditorWindow', 'debugger-view-state', this.application.debugger_view_state);
    }
    return this.application.debugger_view_state;
  }

  /**
   * Starts a fresh scientific runtime and returns structured-cloneable task data.
   * @param {*} owner
   * @param {*} request
   * @returns {Promise<Object>}
   */
  async runTask(owner, request) {
    if(typeof request.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(request.id) || this.jobs.has(request.id)) {
      throw Error('Invalid isolated task identity.');
    }
    if(typeof request.source !== 'string' || Buffer.byteLength(request.source) > 512000 || !Array.isArray(request.args)) {
      throw Error('Invalid isolated task source or arguments.');
    }
    if(this.jobs.size >= 4) {
      throw Error('At most four isolated native tasks may run at once.');
    }
    const input = v8.serialize(request.args);
    const session = new PRDC_JSLAB_CLI_SESSION({ cwd: request.cwd, timeout: 0, detached: process.platform !== 'win32', headless: true });
    const owner_id = owner.id;
    const job = { session, owner: owner_id, cancelled: false, stopping: null };
    let finishCleanup;
    job.cleaned = new Promise(resolve => { finishCleanup = resolve; });
    this.jobs.set(request.id, job);
    try {
      if(!this.owners.has(owner)) {
        const retire = () => {
          release();
          owner.removeListener('did-start-navigation', navigate);
          this.owners.delete(owner);
          void this.cancelOwnerTasks(owner_id).catch(error => console.error(error));
        };
        const navigate = details => {
          if(details.isMainFrame && !details.isSameDocument) retire();
        };
        const release = this.application._watchRendererRetirement(owner, retire);
        try {
          owner.on('did-start-navigation', navigate);
        } catch(error) {
          release();
          throw error;
        }
        this.owners.add(owner);
      }
      await session.start();
      if(job.cancelled) {
        throw Error('Isolated task interrupted.');
      }
      const input_file = path.join(session.profile, 'native-task-input.bin');
      const output_file = path.join(session.profile, 'native-task-output.bin');
      fs.writeFileSync(input_file, input);
      const source = 'var isolated_args = require("v8").deserialize(require("fs").readFileSync(' + JSON.stringify(input_file) + '));\n' +
        'var isolated_result = await (' + request.source + ')(...isolated_args);\n' +
        'require("fs").writeFileSync(' + JSON.stringify(output_file) + ', require("v8").serialize(isolated_result));';
      const result = await session.execute('evaluate_code', { code: source });
      if(job.cancelled) {
        throw Error('Isolated task interrupted.');
      }
      if(!result.success) {
        return { success: false, error: result.error, error_details: result.error_details };
      }
      return { success: true, value: v8.deserialize(fs.readFileSync(output_file)) };
    } catch(error) {
      return { success: false, error: job.cancelled ? 'Isolated task interrupted.' : String(error.message || error), interrupted: job.cancelled };
    } finally {
      try {
        if(job.stopping) await job.stopping;
      } finally {
        try {
          await session.close();
        } catch(error) {
          job.cleanup_error = error;
          throw error;
        } finally {
          this.jobs.delete(request.id);
          finishCleanup();
        }
      }
    }
  }

  /**
   * Cancels one owned job and acknowledges it after the runtime and its profile are released.
   * @param {number} owner_id Web contents ID of the requesting sandbox.
   * @param {string} id Isolated job identifier.
   * @returns {Promise<Object>} Whether the owned job stopped.
   */
  async cancelTask(owner_id, id) {
    const job = this.jobs.get(id);
    if(!job || job.owner !== owner_id) {
      return { stopped: false };
    }
    job.cancelled = true;
    job.stopping ||= this._stopTaskProcess(job.session);
    const stopped = await job.stopping;
    if(!stopped) {
      await job.session.close();
    }
    await job.cleaned;
    if(job.cleanup_error) throw job.cleanup_error;
    return { stopped: true };
  }

  /**
   * Stops the live process tree without waiting on the job's own cleanup.
   * @param {Object} session Owned CLI runtime.
   * @returns {Promise<boolean>} Whether the process exited during the hard stop.
   */
  async _stopTaskProcess(session) {
    const child = session.child;
    const running = () => child.exitCode === null && child.signalCode === null;
    if(!Number.isInteger(child?.pid) || !running()) return true;
    try {
      if(process.platform === 'win32') {
        const error = await new Promise(resolve => cp.execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'],
          { windowsHide: true, timeout: 5000 }, error => resolve(error)));
        if(error && running()) child.kill('SIGKILL');
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch(error) {
          child.kill('SIGKILL');
        }
      }
    } catch {
      return !running();
    }
    if(running()) {
      await new Promise(resolve => {
        const finish = () => {
          clearTimeout(timer);
          child.removeListener('exit', finish);
          resolve();
        };
        const timer = setTimeout(finish, 5000);
        child.once('exit', finish);
      });
    }
    return !running();
  }

  /**
   * Stops isolated jobs when their owning sandbox is reset or closed.
   * @param {*} owner_id
   * @returns {Promise<Array<Object>>} Stop results after each runtime has finished cleaning up.
   */
  async cancelOwnerTasks(owner_id) {
    const owned = Array.from(this.jobs).filter(([, job]) => job.owner === owner_id);
    const results = await Promise.allSettled(owned.map(([id]) => this.cancelTask(owner_id, id)));
    const failed = results.find(result => result.status === 'rejected');
    if(failed) throw failed.reason;
    return results.map(result => result.value);
  }

  /**
 * Dispatches structured requests through the shared debugger command router.
 * @param {string} method
 * @param {Object} [args]
 * @returns {*}
 */
  debugCommand(method, args = {}) {
    return this._debugger_commands.dispatch(method, args);
  }
}

exports.PRDC_JSLAB_ELECTRON_SANDBOX_HOST = PRDC_JSLAB_ELECTRON_SANDBOX_HOST;
