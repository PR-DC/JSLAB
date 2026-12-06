/**
 * @file Native window sizing and Presentation Editor menu controls for isolated GUI tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

/**
 * Drives the native window controls used by the isolated test application.
 */
class PRDC_JSLAB_GUI_TEST_WINDOW {

  /** Observes native auxiliary windows and the workspace's actual close notifications. */
  static installAuxiliaryLifecycleHost(application) {
    let probe;
    ipcMain.handle('JSLAB_GUI_TEST_AUXILIARY_LIFECYCLE', (event, action, id) => {
      const host = application();
      if(event.sender !== host.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
        throw Error('Expected the main test renderer.');
      }
      if(action === 'arm' && !probe) {
        const window = host.win_sandbox;
        const owner = host._liveContents(window);
        if(!owner) throw Error('Expected a live sandbox.');
        const windows = new Map();
        const notifications = [];
        const handlers = owner.listeners('did-create-window');
        const send = owner.send;
        const descriptor = Object.getOwnPropertyDescriptor(owner, 'send');
        let delayed, retireOwner, restoreCreation, restoreAutomation, deliverAutomation;
        const created = (win, details) => {
          const name = details.frameName;
          if(!name.startsWith('gui-native-auxiliary-')) return;
          const record = { win, failures: [], closed: 0 };
          windows.set(name, record);
          win.webContents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => {
            record.failures.push({ code, mainFrame });
          });
          win.on('closed', () => { record.closed++; });
        };
        owner.prependListener('did-create-window', created);
        owner.send = function(channel, command, value, ...args) {
          if(channel === 'SandboxWindow' && command === 'window-closed' && windows.has(value?.wid ?? value)) notifications.push(value);
          return send.call(this, channel, command, value, ...args);
        };
        probe = {
          holdAutomation() {
            const controller = host.debugger;
            const { callbacks } = controller;
            const interrupted = callbacks.interrupted;
            const ready = controller.ready;
            const barrier = Promise.withResolvers();
            let interruption;
            callbacks.interrupted = (...args) => { interruption = () => interrupted.apply(callbacks, args); };
            controller.ready = barrier.promise;
            const startup = host._on_sandbox_ready();
            controller.ready = ready;
            restoreAutomation = () => {
              callbacks.interrupted = interrupted;
              barrier.resolve();
            };
            deliverAutomation = async marker => {
              if(!interruption || host.win_sandbox === window || !host.automation.active_id) {
                throw Error('Expected old callbacks and an active replacement workspace.');
              }
              const opened = await owner.executeJavaScript('window.open("about:blank", "gui-native-auxiliary-obsolete") !== null');
              const message = Promise.withResolvers();
              const observe = ({ message: text }) => { if(text === marker) message.resolve(); };
              owner.on('console-message', observe);
              const timeout = setTimeout(() => message.reject(Error('The replaced sandbox did not emit its console message.')), 5000);
              try {
                await Promise.all([owner.executeJavaScript('jsl._console.debug(' + JSON.stringify(marker) + ')'), message.promise]);
              } finally {
                clearTimeout(timeout);
                owner.removeListener('console-message', observe);
              }
              await owner.executeJavaScript('console.debug(' + JSON.stringify(marker) + ')');
              const automation = host.automation;
              const descriptor = Object.getOwnPropertyDescriptor(automation, 'ready');
              let readyWrites = 0;
              let current = automation.ready;
              Object.defineProperty(automation, 'ready', { configurable: descriptor.configurable, enumerable: descriptor.enumerable,
                get: () => current, set(value) { current = value; readyWrites++; } });
              try {
                barrier.resolve();
                await startup;
                interruption();
              } finally {
                Object.defineProperty(automation, 'ready', { ...descriptor, value: current });
              }
              const { once } = require('node:events');
              const loading = once(owner, 'did-start-loading');
              owner.reload();
              await loading;
              return { opened, readyWrites };
            };
          },
          deliverAutomation(marker) {
            if(!retireOwner || !deliverAutomation) throw Error('Expected held workspace automation callbacks.');
            return deliverAutomation(marker);
          },
          holdCreation(name) {
            if(handlers.length !== 1 || restoreCreation || !name.startsWith('gui-native-auxiliary-')) {
              throw Error('Expected one native auxiliary creation handler.');
            }
            const [handle] = handlers;
            const destroy = window.destroy;
            const destroyDescriptor = Object.getOwnPropertyDescriptor(window, 'destroy');
            window.destroy = function(...args) {
              if(host.sandbox_reload_active && host.win_sandbox === window) retireOwner = () => destroy.apply(this, args);
              else destroy.apply(this, args);
            };
            const hold = (win, details) => {
              if(details.frameName === name) delayed = { win, deliver: () => handle.call(owner, win, details) };
              else handle.call(owner, win, details);
            };
            owner.removeListener('did-create-window', handle);
            owner.on('did-create-window', hold);
            restoreCreation = () => {
              owner.removeListener('did-create-window', hold);
              if(!owner.isDestroyed()) owner.on('did-create-window', handle);
              if(!window.isDestroyed()) {
                if(destroyDescriptor) Object.defineProperty(window, 'destroy', destroyDescriptor);
                else delete window.destroy;
              }
            };
          },
          releaseCreation() {
            if(host.win_sandbox === window || !retireOwner || !delayed || delayed.win.isDestroyed()) {
              throw Error('Expected a live child waiting on a callback from a replaced workspace.');
            }
            const { win, deliver } = delayed;
            deliver();
            delayed = undefined;
            return win.isDestroyed();
          },
          retireOwner() {
            if(!retireOwner) throw Error('Expected a replaced workspace to retire.');
            retireOwner();
            retireOwner = undefined;
          },
          status: () => ({ notifications, delayed: Boolean(delayed), windows: [...windows].map(([name, record]) => ({
            name, failures: record.failures, closed: record.closed, registered: host.sandbox_sub_wins[name] === record.win,
            rendererPid: host._liveContents(record.win)?.getOSProcessId()
          })) }),
          crash(name) {
            const contents = host._liveContents(windows.get(name)?.win);
            if(!contents) throw Error('Expected a live auxiliary renderer.');
            if(contents.getOSProcessId() === owner.getOSProcessId()) {
              throw Error('The auxiliary renderer shares the workspace process.');
            }
            contents.forcefullyCrashRenderer();
          },
          restore() {
            restoreAutomation?.();
            restoreCreation?.();
            const release = delayed;
            delayed = undefined;
            release?.deliver();
            retireOwner?.();
            if(owner.isDestroyed()) return;
            owner.removeListener('did-create-window', created);
            if(descriptor) Object.defineProperty(owner, 'send', descriptor);
            else delete owner.send;
          }
        };
        return;
      }
      if(action === 'restore') {
        probe?.restore();
        probe = undefined;
        return;
      }
      if(probe && ['status', 'crash', 'holdCreation', 'releaseCreation', 'holdAutomation', 'deliverAutomation', 'retireOwner'].includes(action)) {
        return probe[action](id);
      }
      throw Error('Unexpected auxiliary window lifecycle action.');
    });
  }

  /** Holds real sandbox DevTools notifications until the scenario delivers them. */
  static installSandboxDevToolsHost(application) {
    let probe;
    ipcMain.handle('JSLAB_GUI_TEST_SANDBOX_DEVTOOLS', (event, action, defer) => {
      const host = application();
      if(event.sender !== host.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
        throw Error('Expected the main test renderer.');
      }
      if(action === 'arm' && !probe) {
        const contents = host._liveContents(host.win_sandbox);
        const controller = host.debugger;
        if(!contents || !controller) throw Error('Expected a live sandbox debugger.');
        const once = contents.once;
        const attach = controller.attach;
        const onceDescriptor = Object.getOwnPropertyDescriptor(contents, 'once');
        const attachDescriptor = Object.getOwnPropertyDescriptor(controller, 'attach');
        const held = new Map();
        let attachments = 0;
        controller.attach = function(...args) {
          attachments++;
          return attach.apply(this, args);
        };
        if(defer) {
          contents.once = function(name, listener) {
            return once.call(this, name, ['devtools-opened', 'devtools-closed'].includes(name) ?
              (...args) => held.set(name, () => listener.apply(this, args)) : listener);
          };
        }
        probe = {
          close() {
            contents.closeDevTools();
            event.sender.closeDevTools();
          },
          reset: () => contents.executeJavaScript('require("electron").ipcRenderer.sendSync("sync-message", "reset-sandbox")'),
          release() {
            for(const deliver of held.values()) deliver();
            held.clear();
          },
          status() {
            const live = host._liveContents(host.win_sandbox);
            const opened = !contents.isDestroyed() && contents.isDevToolsOpened();
            return { owner: live?.id, opened, focused: Boolean(opened && contents.devToolsWebContents?.isFocused()),
              held: [...held.keys()], attachments, attached: Boolean(live?.debugger.isAttached()),
              ready: Boolean(host.automation.ready), resetting: Boolean(host.sandbox_reload_active) };
          },
          restore() {
            if(attachDescriptor) Object.defineProperty(controller, 'attach', attachDescriptor);
            else delete controller.attach;
            if(!contents.isDestroyed()) {
              if(onceDescriptor) Object.defineProperty(contents, 'once', onceDescriptor);
              else delete contents.once;
              if(contents.isDevToolsOpened()) contents.closeDevTools();
            }
            held.clear();
          }
        };
        return;
      }
      if(action === 'restore') {
        probe?.restore();
        probe = undefined;
        return;
      }
      if(probe && ['status', 'close', 'reset', 'release'].includes(action)) return probe[action]();
      throw Error('Unexpected sandbox Developer Tools action.');
    });
  }

  /** Observes real Settings language messages before and after feature renderer retirement. */
  static installLanguageDeliveryHost(application) {
    let targets;
    ipcMain.handle('JSLAB_GUI_TEST_LANGUAGE_DELIVERY', async (event, action) => {
      const host = application();
      if(event.sender !== host.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
        throw Error('Expected the main test renderer.');
      }
      if(action === 'arm' && !targets) {
        targets = ['editor', 'assistant', 'simulate'].map(feature => {
          const win = host['win_' + feature];
          const contents = host._liveContents(win);
          if(!contents) throw Error('Expected a live ' + feature + ' renderer.');
          return { feature, win, contents, values: [] };
        });
        for(const target of targets) {
          const { feature, contents, values } = target;
          const send = contents.send;
          const descriptor = Object.getOwnPropertyDescriptor(contents, 'send');
          contents.send = function(channel, command, value, ...args) {
            if(channel.toLowerCase() === feature + 'window' && command === 'set-language') values.push(value);
            return send.call(this, channel, command, value, ...args);
          };
          target.restore = () => {
            if(contents.isDestroyed()) return;
            if(descriptor) Object.defineProperty(contents, 'send', descriptor);
            else delete contents.send;
          };
        }
        return;
      }
      if(action === 'restore') {
        for(const target of targets || []) target.restore();
        targets = undefined;
        return;
      }
      if(!targets) throw Error('Expected the feature renderer observers.');
      if(action === 'status') {
        return targets.map(({ win, contents, values }) => ({ destroyed: win.isDestroyed(), crashed: !contents.isDestroyed() && contents.isCrashed(), values }));
      }
      if(action === 'crash') {
        const { once } = require('node:events');
        const crashes = targets.map(({ contents }) => once(contents, 'render-process-gone'));
        targets.forEach(({ contents }) => { if(!contents.isCrashed()) contents.forcefullyCrashRenderer(); });
        await Promise.all(crashes);
        return;
      }
      if(action === 'destroy-editor' && targets[0].contents.isCrashed()) {
        targets[0].win.destroy();
        return;
      }
      throw Error('Unexpected feature renderer delivery action.');
    });
  }

  /** Exits the isolated application if its test runner has stopped. */
  static watchOwner() {
    const argument = process.argv.find(arg => arg.startsWith('--gui-parent-pid='));
    const owner = Number(argument?.slice('--gui-parent-pid='.length));
    if(!Number.isSafeInteger(owner) || owner <= 0) throw Error('GUI tests require an owning process.');
    const timer = setInterval(() => {
      try {
        process.kill(owner, 0);
      } catch(error) {
        if(error.code === 'ESRCH') app.exit(0);
      }
    }, 1000);
    timer.unref();
    app.once('will-quit', () => clearInterval(timer));
  }

  /**
   * Registers the sizing request for the isolated test application.
   * @param {Function} accept Checks that the requester owns the target window.
   * @returns {void}
   */
  static install(accept) {
    const originals = new WeakMap();
    const setMaximized = async (win, maximized) => {
      if(win.isMaximized() === maximized) return;
      if(maximized) win.maximize();
      else win.unmaximize();
      const deadline = Date.now() + 4000;
      while(!win.isDestroyed() && Date.now() < deadline) {
        if(win.isMaximized() === maximized) return;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      throw Error('The GUI test window did not ' + (maximized ? 'maximize' : 'unmaximize') + '.');
    };
    ipcMain.handle('JSLAB_GUI_TEST_VIEWPORT', async (event, size) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if(!win || event.senderFrame !== event.sender.mainFrame || !accept(win)) throw Error('Invalid GUI test window.');
      if(size === undefined) return win.getContentSize();
      if(size === null) {
        const original = originals.get(win);
        if(original) {
          win.setBounds(original.bounds);
          win.setMinimumSize(...original.minimum);
          await setMaximized(win, original.maximized);
          originals.delete(win);
        }
      } else {
        if(!Array.isArray(size) || size.length !== 2 ||
            !size.every(value => Number.isInteger(value) && value > 0 && value <= 4000)) throw Error('Invalid GUI test viewport.');
        if(!originals.has(win)) originals.set(win, { bounds: win.getNormalBounds(), minimum: win.getMinimumSize(),
          maximized: win.isMaximized() });
        await setMaximized(win, false);
        win.setMinimumSize(1, 1);
        win.setContentSize(...size);
      }
      return win.getContentSize();
    });
  }

  /** Routes one actual browser download to the isolated runner's temporary directory. */
  static installDownloadHost(win) {
    const { session } = win.webContents;
    let listener;
    const clear = () => {
      if(listener) session.removeListener('will-download', listener);
      listener = undefined;
    };
    ipcMain.handle('JSLAB_GUI_TEST_DOWNLOAD', async (event, directory, name) => {
      if(event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame) {
        throw Error('Invalid GUI download requester.');
      }
      clear();
      if(directory === null) return;
      const target = await fs.realpath(directory);
      const temp = await fs.realpath(path.resolve(__dirname, '../../temp'));
      if(path.dirname(target) !== temp || !path.basename(target).startsWith('gui-figure-download-') ||
          !/^jslab-gui-figure-picker-[\w-]+\.json$/.test(name)) throw Error('Invalid GUI download destination.');
      listener = (_event, item, contents) => {
        if(contents === win.webContents && item.getFilename() === name) item.setSavePath(path.join(target, name));
      };
      session.on('will-download', listener);
    });
    win.once('closed', () => {
      clear();
      ipcMain.removeHandler('JSLAB_GUI_TEST_DOWNLOAD');
    });
  }

  /** Registers the isolated host's control for actual native editor menus. */
  static installNativeMenuHost() {
    let fixture;
    ipcMain.handle('JSLAB_GUI_TEST_NATIVE_MENU', (event, type, selection) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if(!win || event.senderFrame !== event.sender.mainFrame) throw Error('Invalid native menu test window.');
      const url = event.sender.getURL();
      const main = url.endsWith('/main.html');
      if(main && type !== 'choose') {
        if(type === 'stop') {
          if(!fixture) return false;
          const { popup, pending } = fixture;
          fixture = undefined;
          Menu.prototype.popup = popup;
          if(pending && !pending.win.isDestroyed()) pending.menu.closePopup(pending.win);
          return true;
        }
        const feature = selection;
        if(type !== 'start' || fixture || !['presentation-editor', 'latex-editor'].includes(feature)) {
          throw Error('Invalid native menu fixture request.');
        }
        const current = fixture = { popup: Menu.prototype.popup, suffix: '/' + feature + '.html' };
        Menu.prototype.popup = function(...args) {
          const popup = args[0];
          const owner = popup?.window || (popup?.hostWebContents && BrowserWindow.fromWebContents(popup.hostWebContents));
          if(owner?.webContents.getURL().endsWith(current.suffix)) {
            const pending = current.pending = { menu: this, win: owner };
            this.once('menu-will-close', () => {
              if(current.pending === pending) current.pending = undefined;
            });
          }
          return current.popup.apply(this, args);
        };
        return true;
      }
      if(type !== 'choose' || !fixture || (!main && !url.endsWith(fixture.suffix))) {
        throw Error('Invalid native menu selection.');
      }
      const pending = fixture?.pending;
      if(!pending || (!main && pending.win !== win)) return false;
      const owner = pending.win;
      const item = typeof selection === 'string' ? pending.menu.items.find(item => item.label === selection) :
        Number.isInteger(selection) ? pending.menu.items[selection] : null;
      if(selection !== null && (!item?.enabled || !item.visible)) throw Error('Invalid native menu item.');
      fixture.pending = undefined;
      if(item) item.click({}, owner, owner.webContents);
      if(!owner.isDestroyed()) pending.menu.closePopup(owner);
      return true;
    });
  }

  /** Sends the same native close request as the feature window's title bar. */
  static installFeatureCloseHost() {
    ipcMain.handle('JSLAB_GUI_TEST_CLOSE_FEATURE', (event, page) => {
      if(event.senderFrame !== event.sender.mainFrame || !event.sender.getURL().endsWith('/main.html') || page !== 'latex-editor') {
        throw Error('Invalid native feature close request.');
      }
      const win = BrowserWindow.getAllWindows().find(target => target.webContents.getURL().endsWith('/' + page + '.html'));
      if(!win) throw Error('The native feature window is unavailable.');
      win.close();
    });
  }

  /** Observes native LaTeX window retirement while holding the original project's cleanup acknowledgement. */
  static installLatexRetirementHost(getApplication) {
    let probe;
    ipcMain.handle('JSLAB_GUI_TEST_LATEX_RETIREMENT', (event, action) => {
      const application = getApplication();
      if(event.sender !== application.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
        throw Error('Expected the main test renderer.');
      }
      if(action === 'restore') {
        probe?.restore();
        probe = undefined;
        return;
      }
      const editor = application.windows.latex_window;
      if(action === 'retire-before-shutdown-close' && editor?.ready && editor.window && !application.app_close_pending) {
        const { window } = editor;
        const close = window.close;
        const descriptor = Object.getOwnPropertyDescriptor(window, 'close');
        window.close = function(...args) {
          if(application.is_app_quitting) {
            if(descriptor) Object.defineProperty(window, 'close', descriptor);
            else delete window.close;
            window.destroy();
          }
          return close.apply(this, args);
        };
        return;
      }
      if(action === 'arm' && !probe && editor?.ready && editor.window && editor.project) {
        const { window, project } = editor;
        const contents = window.webContents;
        const dispose = project.dispose;
        const descriptor = Object.getOwnPropertyDescriptor(project, 'dispose');
        const gate = Promise.withResolvers();
        let disposals = 0, actual_disposals = 0, closed = 0, settled, renderer_gone;
        const observeClosed = () => { closed++; };
        const observeGone = (_event, details) => { renderer_gone = details.reason; };
        window.on('closed', observeClosed);
        contents.on('render-process-gone', observeGone);
        project.dispose = async function(...args) {
          disposals++;
          const result = await dispose.apply(this, args);
          actual_disposals++;
          await gate.promise;
          return result;
        };
        probe = {
          close() {
            const first = editor.close();
            const second = editor.close();
            void first.then(value => { settled = value; });
            return first === second;
          },
          crash: () => contents.forcefullyCrashRenderer(),
          status: () => ({ disposals, actual_disposals, closed, settled, renderer_gone,
            replacement: !!editor.window && editor.window !== window && !editor.window.isDestroyed() }),
          release: gate.resolve,
          restore() {
            if(descriptor) Object.defineProperty(project, 'dispose', descriptor);
            else delete project.dispose;
            window.removeListener('closed', observeClosed);
            contents.removeListener('render-process-gone', observeGone);
            gate.resolve();
          }
        };
        return;
      }
      if(probe && ['close', 'crash', 'status', 'release'].includes(action)) return probe[action]();
      throw Error('Unexpected LaTeX retirement test action.');
    });
  }

  /** Controls the retirement probe for one test-owned LaTeX window. */
  static installLatexRetirement({ main }, restore) {
    const invoke = action => main.evaluate(action =>
      require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_LATEX_RETIREMENT', action), action);
    const reset = () => invoke('restore');
    restore(reset);
    return { arm: () => invoke('arm'), close: () => invoke('close'), crash: () => invoke('crash'),
      status: () => invoke('status'), release: () => invoke('release'), reset };
  }

  /** Delays acknowledgement of the native Simulate document load in an isolated desktop app. */
  static installSimulateStartupHost(getApplication) {
    let probe;
    ipcMain.handle('JSLAB_GUI_TEST_SIMULATE_STARTUP', (event, action) => {
      const application = getApplication();
      if(event.sender !== application.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
        throw Error('Expected the main test renderer.');
      }
      if(action === 'release') {
        probe?.release();
        return;
      }
      if(action === 'status' && probe) return probe.status();
      if(action !== 'hold' || probe || application._liveContents(application.win_simulate)) {
        throw Error('Expected a Simulate window that has not opened yet.');
      }
      const gate = Promise.withResolvers();
      const resets = new Map();
      let window, loaded = false;
      const watch = (_event, win) => {
        const load = win.loadFile;
        const descriptor = Object.getOwnPropertyDescriptor(win, 'loadFile');
        const restore = () => {
          if(!win.isDestroyed()) {
            if(descriptor) Object.defineProperty(win, 'loadFile', descriptor);
            else delete win.loadFile;
          }
          resets.delete(win);
        };
        resets.set(win, restore);
        win.loadFile = function(file, ...args) {
          restore();
          const pending = load.call(this, file, ...args);
          if(path.basename(file) !== 'simulate.html') return pending;
          app.removeListener('browser-window-created', watch);
          window = win;
          return pending.then(async result => {
            loaded = true;
            await gate.promise;
            return result;
          });
        };
      };
      app.on('browser-window-created', watch);
      probe = {
        status: () => ({ loaded, confirming: !!window?.simulate_close_confirmation }),
        release() {
          app.removeListener('browser-window-created', watch);
          for(const restore of resets.values()) restore();
          gate.resolve();
          probe = undefined;
        }
      };
    });
  }

  /** Holds delivery of an actual Chromium PDF result for one test Figure. */
  static installNativeFigurePrintHost(getApplication) {
    let probe;
    ipcMain.handle('JSLAB_GUI_TEST_FIGURE_PRINT', (event, action, wid) => {
      const application = getApplication();
      if(event.sender !== application.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
        throw Error('Expected the main test renderer.');
      }
      if(action === 'restore') {
        probe?.restore();
        probe = undefined;
        return;
      }
      if(action === 'arm' && !probe) {
        const win = application.sandbox_sub_wins[wid];
        const contents = application._liveContents(win);
        if(!contents?.getURL().endsWith('/figure.html')) throw Error('Expected a live test Figure.');
        const print = contents.printToPDF;
        const descriptor = Object.getOwnPropertyDescriptor(contents, 'printToPDF');
        const gate = Promise.withResolvers();
        let observed, settled = false;
        const restorePrint = () => {
          if(contents.isDestroyed()) return;
          if(descriptor) Object.defineProperty(contents, 'printToPDF', descriptor);
          else delete contents.printToPDF;
        };
        probe = {
          status: () => ({ settled, failed: Boolean(observed), destroyed: contents.isDestroyed() }),
          close: () => win.close(),
          release: gate.resolve,
          restore() {
            restorePrint();
            gate.resolve();
          }
        };
        contents.printToPDF = async function(...args) {
          restorePrint();
          try {
            return await print.apply(this, args);
          } catch(error) {
            observed = error;
            throw error;
          } finally {
            settled = true;
            await gate.promise;
          }
        };
        return;
      }
      if(probe && ['status', 'close', 'release'].includes(action)) return probe[action]();
      throw Error('Unexpected native Figure print test action.');
    });
  }

  /** Controls the native print probe from a visible Figure scenario. */
  static installNativeFigurePrint({ main }, restore) {
    const invoke = (action, wid) => main.evaluate((action, wid) =>
      require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_FIGURE_PRINT', action, wid), action, wid);
    restore(() => invoke('restore'));
    return { arm: wid => invoke('arm', wid), status: () => invoke('status'), close: () => invoke('close'), release: () => invoke('release') };
  }

  /** Holds an actual Main Window bitmap until its owner closes and records the delivery result. */
  static installMainCaptureHost(getApplication, profile) {
    let state;
    ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_MAIN_CAPTURE', (event, action) => {
      const application = getApplication();
      const window = application.win_main;
      if(event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame) {
        throw Error('Expected the main test renderer.');
      }
      if(action === 'ready') return !!state?.captured;
      if(action !== 'hold' || state) throw Error('Expected a new native Main Window capture.');
      const contents = window.webContents;
      const capturePage = contents.capturePage;
      const captureMainPage = application._captureMainPage;
      const descriptor = Object.getOwnPropertyDescriptor(contents, 'capturePage');
      const gate = Promise.withResolvers();
      state = { captured: false, delivered: 0 };
      let quitWaiting = false;
      const finishBeforeQuit = event => {
        event.preventDefault();
        quitWaiting = true;
      };
      app.on('before-quit', finishBeforeQuit);
      window.once('closed', gate.resolve);
      contents.capturePage = async function(...args) {
        if(descriptor) Object.defineProperty(contents, 'capturePage', descriptor);
        else delete contents.capturePage;
        const image = await capturePage.apply(this, args);
        state.captured = !image.isEmpty();
        await gate.promise;
        return image;
      };
      application._captureMainPage = async function(deliver) {
        delete application._captureMainPage;
        try {
          await captureMainPage.call(this, (...args) => {
            state.delivered++;
            return deliver(...args);
          });
        } finally {
          try {
            await fs.writeFile(path.join(profile, 'shutdown-capture.json'), JSON.stringify({ ...state, window_closed: window.isDestroyed() }));
          } finally {
            app.removeListener('before-quit', finishBeforeQuit);
            if(quitWaiting) app.quit();
          }
        }
      };
    });
  }

  /** Observes real taskbar flash calls while an independent native window holds focus. */
  static installTaskbarAttentionHost() {
    let active;
    ipcMain.handle('JSLAB_GUI_TEST_TASKBAR_ATTENTION', async (event, action) => {
      if(event.senderFrame !== event.sender.mainFrame || !event.sender.getURL().endsWith('/main.html')) {
        throw Error('Invalid taskbar test window.');
      }
      const main = BrowserWindow.fromWebContents(event.sender);
      if(action === 'start') {
        if(active) throw Error('Taskbar attention is already being observed.');
        const original = Object.getOwnPropertyDescriptor(main, 'flashFrame');
        const flashFrame = main.flashFrame;
        const calls = [];
        active = { main, original, calls };
        main.flashFrame = function(flag) {
          const result = flashFrame.call(this, flag);
          calls.push(flag);
          return result;
        };
        return;
      }
      if(!active && action === 'stop') return;
      if(active?.main !== main) throw Error('Taskbar attention belongs to another test window.');
      if(action === 'park') {
        if(!active.alternate) {
          active.alternate = new BrowserWindow({ show: false, width: 300, height: 120, autoHideMenuBar: true,
            title: 'JSLAB test focus window' });
          await active.alternate.loadURL('data:text/html,<p>JSLAB test focus window</p>');
        }
        active.alternate.show();
        active.alternate.focus();
        return;
      }
      if(action === 'state') return { main: main.isFocused(), alternate: Boolean(active.alternate?.isFocused()), calls: active.calls };
      if(action === 'stop') {
        const { original, alternate } = active;
        active = undefined;
        if(original) Object.defineProperty(main, 'flashFrame', original);
        else delete main.flashFrame;
        if(alternate && !alternate.isDestroyed()) alternate.destroy();
        return;
      }
      throw Error('Unknown taskbar test action.');
    });
  }
}

exports.PRDC_JSLAB_GUI_TEST_WINDOW = PRDC_JSLAB_GUI_TEST_WINDOW;
