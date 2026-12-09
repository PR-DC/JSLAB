/**
 * @file Integration tests against actual isolated Electron windows and IPC
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Runs shared and native workflows in an isolated Electron desktop session.
 */
class PRDC_JSLAB_ELECTRON_GUI_TEST_RUNNER {

  /**
   * Terminates the isolated Electron host and all Chromium child processes.
   * @param {*} child
   * @returns {void}
   */
  static terminateProcessTree(child) {
    if(!child || !Number.isInteger(child.pid) || child.pid <= 0 || child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    if(process.platform === 'win32') {
      cp.spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true, stdio: 'ignore'
      });
      try {
        child.kill('SIGKILL');
      } catch(error) {}
    } else if(child.exitCode === null) {
      child.kill('SIGTERM');
    }
  }

  /** Starts the real desktop app with its own profile and runtime streams. */
  static launch(logRuntime, appArgs = () => []) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jslab-desktop-gui-'));
    var env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    // Exercise the Command Window filter even if the parent disabled Electron warnings.
    delete env.ELECTRON_DISABLE_SECURITY_WARNINGS;
    env.ELECTRON_ENABLE_SECURITY_WARNINGS = 'true';
    var gpu_arguments = process.argv.includes('--test-hardware-gpu') ? [] : ['--use-angle=swiftshader'];
    const child = cp.spawn(require('electron'), [path.join(root, 'js/main/tests/desktop-gui-host.js'), '--gui-parent-pid=' + process.pid,
      '--user-data-dir=' + profile, '--remote-debugging-port=0', '--no-sandbox', ...gpu_arguments, ...appArgs(profile)],
    { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const drained = new Promise(resolve => child.once('close', resolve));
    const session = { profile, child, drained, diagnostics: '', conpty_attach_failed: false, deprecated_console_listener: false };
    for(const stream of ['stdout', 'stderr']) {
      child[stream].on('data', data => {
        logRuntime(data, stream);
        session.diagnostics = (session.diagnostics + data).slice(-4000);
        session.conpty_attach_failed ||= session.diagnostics.includes('AttachConsole failed');
        session.deprecated_console_listener ||= session.diagnostics.includes("'console-message' arguments are deprecated");
      });
      child[stream].on('end', () => logRuntime.finish(stream));
    }
    return session;
  }

  /** Reads the reports emitted by a real Electron launch in application test mode. */
  static installAppTestReport(restore, logRuntime) {
    let session;
    const cleanup = async () => {
      if(!session) return;
      const owned = session;
      session = undefined;
      await this.closeSession(owned, {});
    };
    restore(cleanup);
    return async ({ sandboxLoadFault = false, reportFlow } = {}) => {
      session = this.launch(logRuntime.fork(), profile => [
        '--auto-test-app', '--test-list', '--test-tag=init,startup', '--test-report-dir=' + profile,
        ...(sandboxLoadFault ? ['--gui-sandbox-test-load-fault'] : []),
        ...(reportFlow ? ['--gui-app-report-flow=' + reportFlow] : []),
        ...(reportFlow === 'missing' ? ['--test-app-timeout=15000'] : [])
      ]);
      try {
        const { child, profile, drained } = session;
        await PRDC_TEST_ASSERT.waitFor(() => child.exitCode !== null || child.signalCode !== null,
          'the real desktop test-mode process exits after its suite reports', 60000);
        await drained;
        const reportPath = name => path.join(profile, 'test-report-' + name + '.json');
        const readReport = name => JSON.parse(fs.readFileSync(reportPath(name), 'utf8'));
        const report = readReport('full');
        const suites = report.expected_suites.filter(folder => fs.existsSync(reportPath(folder))).map(readReport);
        const diagnostics = path.join(profile, 'sandbox-test-console.jsonl');
        const consoleErrors = fs.existsSync(diagnostics) ? fs.readFileSync(diagnostics, 'utf8').trim().split('\n').map(JSON.parse) : [];
        for(const error of consoleErrors) logRuntime('Error: Electron sandbox console ' + JSON.stringify(error) + '\n', 'stderr');
        return { status: child.exitCode, report, suites, consoleErrors };
      } finally {
        await cleanup();
      }
    };
  }

  /** Stops the isolated app and verifies that its profile has no remaining child processes. */
  static async closeSession({ profile, child, drained }, clients) {
    try {
      if(clients.terminal && child.exitCode === null && child.signalCode === null) {
        await clients.terminal.evaluate(() => ipcRenderer.sendSync('sync-message', 'pty', {
          action: 'killAll', data: { tree: false }
        }));
      }
      if(clients.main && child.exitCode === null && child.signalCode === null) {
        await clients.main.evaluate(() => { require('electron').ipcRenderer.send('JSLAB_DESKTOP_GUI_TEST_EXIT'); });
        await Promise.race([drained, new Promise(resolve => setTimeout(resolve, 5000).unref())]);
      }
    } catch(error) {
      // A scenario can exit the application while shutdown is being observed through DevTools.
    }
    this.terminateProcessTree(child);
    await Promise.race([drained, new Promise(resolve => setTimeout(resolve, 5000).unref())]);
    for(const client of Object.values(clients)) await client.close();
    const process_owner = new PRDC_JSLAB_SIMULATE_RUNTIME_TEST();
    process_owner._profile = profile;
    try {
      await process_owner._stopRemainingChildren();
    } finally {
      const target = path.resolve(profile);
      if(path.dirname(target) !== path.resolve(os.tmpdir()) || !path.basename(target).startsWith('jslab-desktop-gui-')) {
        throw new Error('Unexpected desktop profile path');
      }
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 40, retryDelay: 250 });
    }
  }

  /** Gives a full-application shutdown scenario its own visible desktop app. */
  static installAppShutdown({ main }, restore, logRuntime, logCommand) {
    const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');
    let active;
    restore(() => active?.());
    return async action => {
      const session = this.launch(logRuntime.fork());
      const { child, profile } = session;
      const driver = new PRDC_JSLAB_GUI_TEST_BROWSER();
      const sandbox = new PRDC_JSLAB_GUI_TEST_BROWSER();
      let cleanup;
      active = () => cleanup ??= this.closeSession(session, { main: driver, sandbox });
      try {
        const port = await waitForPort(profile, child);
        const [mainTarget, sandboxTarget] = await PRDC_TEST_ASSERT.waitFor(async () => {
          const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
          const pages = ['main', 'sandbox'].map(name => targets.find(page => page.type === 'page' && page.url.endsWith('/' + name + '.html')));
          return pages.every(Boolean) && pages;
        }, 'the isolated desktop Main window', 20000);
        await Promise.all([driver.connect(mainTarget.webSocketDebuggerUrl), sandbox.connect(sandboxTarget.webSocketDebuggerUrl)]);
        await driver.watchCommandWindow(entry => logCommand({ ...entry, session: 'shutdown' }));
        await driver.waitFor(() => document.visibilityState === 'visible' && !!globalThis.win_main?.command_window,
          'the visible desktop Main window');
        await sandbox.waitFor(() => !!globalThis.jsl?.ready, 'the isolated desktop sandbox is ready', 20000);
        const workspaceCleanup = path.join(profile, 'shutdown-workspace.txt');
        const rendererCleanup = path.join(profile, 'shutdown-renderer.json');
        const watchFigure = (fid, delay) => PRDC_JSLAB_GUI_TESTER.runCommand(driver, `
          const observer = getFigure(${JSON.stringify(fid)}).context;
          const original = observer.__JSLAB_RENDERER_CLOSE__;
          observer.__JSLAB_RENDERER_CLOSE__ = async () => {
            observer.__JSLAB_RENDERER_CLOSE__ = original;
            if(${JSON.stringify(delay)}) await require('node:timers/promises').setTimeout(${JSON.stringify(delay)});
            await original();
            const files = require('node:fs');
            const cleanup = files.readFileSync(${JSON.stringify(workspaceCleanup)}, 'utf8');
            files.writeFileSync(${JSON.stringify(rendererCleanup)}, JSON.stringify({ closed: observer.plot.closed, cleanup }));
          };`, 'shutdown-figure-observer-ready');
        const withRelaunchedWindow = async action => {
          const target = await PRDC_TEST_ASSERT.waitFor(async () => {
            try {
              const current = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
              if(!current || current === port) return;
              const response = await fetch('http://127.0.0.1:' + current + '/json/list', { signal: AbortSignal.timeout(1000) });
              const pages = await response.json();
              return pages.find(page => page.type === 'page' && page.url.endsWith('/main.html'));
            } catch {
              return;
            }
          }, 'the relaunched desktop app registers a visible Main window', 25000);
          const replacement = new PRDC_JSLAB_GUI_TEST_BROWSER();
          try {
            await replacement.connect(target.webSocketDebuggerUrl);
            await replacement.watchCommandWindow(entry => logCommand({ ...entry, session: 'relaunched' }));
            await replacement.waitFor(() => document.visibilityState === 'visible' && !!globalThis.win_main?.command_window,
              'the relaunched Command Window is ready', 20000);
            await action(replacement);
          } finally {
            try {
              if(replacement.socket?.readyState === WebSocket.OPEN) {
                await PRDC_JSLAB_GUI_TESTER.duringManagedClose(replacement, replacement, () => replacement.evaluate(() => {
                  require('electron').ipcRenderer.send('JSLAB_DESKTOP_GUI_TEST_EXIT');
                }));
                await PRDC_TEST_ASSERT.waitFor(() => replacement.socket.readyState === WebSocket.CLOSED,
                  'the relaunched desktop app closes');
              }
            } finally {
              await replacement.close();
              main.errors.push(...replacement.errors);
              main.command_window_errors.push(...replacement.command_window_errors);
            }
          }
        };
        const cleanupTaskProfile = async directory => {
          const target = path.resolve(directory);
          if(target !== directory || path.dirname(target) !== path.resolve(os.tmpdir()) ||
              !path.basename(target).startsWith('jslab-cli-')) throw Error('Unexpected isolated task profile');
          if(fs.existsSync(target)) {
            const info = fs.lstatSync(target);
            if(!info.isDirectory() || info.isSymbolicLink()) throw Error('Unexpected isolated task profile type');
          }
          const task = new PRDC_JSLAB_SIMULATE_RUNTIME_TEST();
          task._profile = target;
          await task._stopRemainingChildren();
          fs.rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
        };
        const withWindow = (page, action, title) => PRDC_JSLAB_GUI_TESTER.withElectronWindow(title || page,
          target => target.url.endsWith('/' + page + '.html') && (!title || target.title === title), action, { port, command: driver });
        const crashEditor = beforeShutdown => driver.evaluate(beforeShutdown =>
          require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_CRASH_EDITOR', beforeShutdown), beforeShutdown === true);
        const retireLatexBeforeShutdownClose = () => driver.evaluate(() => require('electron').ipcRenderer.invoke(
          'JSLAB_GUI_TEST_LATEX_RETIREMENT', 'retire-before-shutdown-close'));
        const retireDocument = (page, title) => driver.evaluate((page, title) =>
          require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_RETIRE_DOCUMENT', page, title), page, title);
        const simulateStartup = action => driver.evaluate(action =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_SIMULATE_STARTUP', action), action);
        const closePresentations = () => driver.evaluate(() => require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_CLOSE_PRESENTATIONS'));
        const mainCapture = action => driver.evaluate(action =>
          require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_MAIN_CAPTURE', action), action);
        const watchSimulateRetirement = () => driver.evaluate(() => require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_SIMULATE_RETIREMENT'));
        const simulateWorkspace = (action, mode = null) => driver.evaluate((action, mode) =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_SIMULATE_WORKSPACE', action, mode), action, mode);
        const nativeStartupState = () => driver.evaluate(() => require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_STARTUP_STATE'));
        const figureCloseDelivery = (action, id = null) => driver.evaluate((action, id) =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_FIGURE_CLOSE_DELIVERY', action, id), action, id);
        const latexReset = (action, file = null) => driver.evaluate((action, file) =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_LATEX_RESET', action, file), action, file);
        const taskNavigation = (action, id = null) => driver.evaluate((action, id) =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_TASK_NAVIGATION', action, id), action, id);
        const editorFileDelivery = action => driver.evaluate(action =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_EDITOR_FILE_DELIVERY', action), action);
        const languageDelivery = action => driver.evaluate(action =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_LANGUAGE_DELIVERY', action), action);
        const sandboxDevTools = (action, defer = false) => driver.evaluate((action, defer) =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_SANDBOX_DEVTOOLS', action, defer), action, defer);
        const nativeSourceMap = (action, filename = null) => driver.evaluate((action, filename) =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_SOURCE_MAP', action, filename), action, filename);
        const nativeInterrupt = (action, mode = null) => driver.evaluate((action, mode) =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_INTERRUPT', action, mode), action, mode);
        const nativeStep = action => driver.evaluate(action =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_STEP', action), action);
        const auxiliaryLifecycle = (action, id = null) => driver.evaluate((action, id) =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_AUXILIARY_LIFECYCLE', action, id), action, id);
        const taskProfiles = (action, value = null) => driver.evaluate((action, value) =>
          require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_TASK_PROFILES', action, value), action, value);
        const startShutdownTask = async () => {
          const marker = path.join(profile, 'shutdown-task.json');
          await PRDC_JSLAB_GUI_TESTER.runCommand(driver, `
            void runInterruptible(filename => {
              const fs = require('node:fs');
              const log = require('electron').ipcRenderer.sendSync('sync-message', 'get-log-file');
              const childProfile = require('node:path').dirname(log);
              fs.writeFileSync(filename + '.tmp', JSON.stringify({ pid: process.pid, profile: childProfile }));
              fs.renameSync(filename + '.tmp', filename);
              return new Promise(() => {});
            }, [${JSON.stringify(marker)}]);`, 'gui-native-shutdown-task-started');
          return PRDC_TEST_ASSERT.waitFor(() => fs.existsSync(marker) && JSON.parse(fs.readFileSync(marker, 'utf8')),
            'the real isolated task reports its child process and profile', 20000);
        };
        const closeApplication = async () => {
          await driver.evaluate(() => win_main.platform.host.send('MainProcess', 'focus-win'));
          await driver.waitFor(() => document.hasFocus(), 'the isolated Main Window can request shutdown');
          await PRDC_JSLAB_GUI_TESTER.duringManagedClose(driver, driver, () => driver.click('#win-close'));
        };
        await action({ main: driver, profile, pid: child.pid, workspaceCleanup, rendererCleanup, watchFigure, withWindow, crashEditor,
          retireLatexBeforeShutdownClose, withRelaunchedWindow, cleanupTaskProfile, retireDocument, simulateStartup, closePresentations,
          closeApplication, mainCapture, watchSimulateRetirement, nativeStartupState, figureCloseDelivery, latexReset, taskNavigation,
          editorFileDelivery, languageDelivery, sandboxDevTools, auxiliaryLifecycle, simulateWorkspace, startShutdownTask, taskProfiles,
          nativeSourceMap, nativeInterrupt, nativeStep,
          exited: () => child.exitCode !== null || child.signalCode !== null ? { code: child.exitCode, signal: child.signalCode } : false });
      } finally {
        try {
          await active();
        } finally {
          active = undefined;
          main.errors.push(...driver.errors, ...sandbox.errors);
          main.command_window_errors.push(...driver.command_window_errors);
        }
      }
    };
  }

  /** Runs the visible Electron scenarios against the shared desktop profile. */
  static async run() {
    const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');
    const { folder, logRuntime, logCommand } = PRDC_JSLAB_GUI_TESTER.createLogs(root, 'electron');
    const session = this.launch(logRuntime);
    const { child, profile } = session;
    var clients = {};
    let tester;
    var stage = 'connecting desktop windows';
    try {
      var port = await waitForPort(profile, child);
      var deadline = Date.now() + 30000;
      while(Date.now() < deadline && Object.keys(clients).length < 4) {
        var targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
        for(var name of ['main', 'editor', 'assistant', 'sandbox']) {
          var target = targets.find(target => target.type === 'page' && target.url.endsWith('/' + name + '.html'));
          if(target && !clients[name]) {
            clients[name] = new PRDC_JSLAB_GUI_TEST_BROWSER();
            await clients[name].connect(target.webSocketDebuggerUrl);
          }
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      if(Object.keys(clients).length !== 4) {
        throw new Error('Desktop windows did not initialize.');
      }
      stage = 'initializing main window';
      await clients.main.waitFor(() => !!(typeof win_main !== 'undefined' && win_main.command_window && win_main.folder_navigation), 'main window');
      await clients.main.watchCommandWindow(logCommand);
      stage = 'initializing editor window';
      await clients.editor.waitFor(() => !!(typeof win_editor !== 'undefined' && win_editor.script_manager), 'editor window');
      stage = 'initializing Assistant window';
      await clients.assistant.waitFor(() => !!document.getElementById('assistant-input'), 'Assistant window');
      stage = 'initializing sandbox';
      await clients.sandbox.waitFor(() => typeof jsl !== 'undefined' && jsl.ready, 'sandbox initialization', 60000);
      stage = 'opening terminal';
      deadline = Date.now() + 30000;
      await clients.sandbox.evaluate(() => {
        globalThis.gui_primary_terminal = terminal();
        return gui_primary_terminal.id;
      });
      while(Date.now() < deadline && !clients.terminal) {
        var terminal_targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
        var terminal_target = terminal_targets.find(function(target) {
          return target.type === 'page' && target.url.endsWith('/terminal.html');
        });
        if(terminal_target) {
          clients.terminal = new PRDC_JSLAB_GUI_TEST_BROWSER();
          await clients.terminal.connect(terminal_target.webSocketDebuggerUrl);
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      if(!clients.terminal) {
        throw new Error('Terminal window did not initialize.');
      }
      await clients.terminal.waitFor(() => typeof win_terminal !== 'undefined', 'Terminal window');
      await clients.terminal.waitFor(() => win_terminal.pty_id !== null, 'Terminal PTY');
      stage = 'running desktop scenarios';
      global.gui_desktop = clients;
      global.gui_desktop_pid = child.pid;
      global.gui_desktop_port = port;
      global.gui_desktop_profile = profile;
      global.gui_test_app = {
        main: clients.main,
        welcomeLinks: await PRDC_JSLAB_GUI_TESTER.startupWelcomeLinks(clients.main),
        editor: clients.editor,
        assistant: clients.assistant,
        scriptPath: filename => path.join(profile, filename),
        fullscreenRequests: () => clients.main.evaluate(() =>
          require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_FULLSCREEN_REQUESTS'))
      };
      global.app_path = root;
      global.process_arguments = ['desktop-gui-tests', ...process.argv.slice(2).filter(arg => arg.startsWith('--test-'))];
      const windows = process.platform === 'win32';
      const omc = windows ? 'omc.exe' : 'omc';
      const has_openmodelica = (windows && process.env.OPENMODELICAHOME &&
        fs.existsSync(path.join(process.env.OPENMODELICAHOME, 'bin', omc))) ||
        cp.spawnSync(windows ? 'where.exe' : 'which', [omc], { windowsHide: true, stdio: 'ignore' }).status === 0;

      tester = new PRDC_JSLAB_GUI_TESTER('', {
        shared_gui: true,
        gui_backend: 'electron',
        gui_files: PRDC_JSLAB_TEST_CONFIG.DESKTOP_GUI_TESTS,
        report_dir: folder,
        write_report_history: false
      }, {
        capabilities: {
          'native-archive-extraction': true,
          'writable-file-map': true,
          'native-directory-link': true,
          'native-fullscreen-ipc': true,
          'native-main-window-controls': true,
          'native-taskbar-attention': process.platform === 'win32' || 'Taskbar flashing is a Windows feature',
          'native-console-owners': true,
          'native-workspace-events': true,
          'native-isolated-process': true,
          'native-symbolic-document': true,
          'web-standalone-figure-page': 'Electron opens figures through the native managed window instead of the Web distribution page',
          'native-untitled-editor': true,
          'native-editor-shutdown': true,
          'native-arduino-language': true,
          'native-debugger-frame-restart': true,
          'native-debugger-scope-reads': true,
          'native-wasm-interrupt': true,
          'installed-source-files': true,
          'browser-debugger-reset': 'Electron offers frame restart in the debugger options instead of a Web workspace reset',
          'native-mavlink': true,
          'native-presentation-resources': true,
          'native-presentation-standalone-window': true,
          'presentation-editor-slide-folding': true,
          'presentation-editor-project-search': true,
          'native-presentation-editor-location': true,
          'native-presentation-thumbnail-capture': true,
          'native-figure-pdf-stream': true,
          'native-figure-media': true,
          'native-window-commonjs': true,
          'native-tcp': true,
          'native-udp': true,
          'native-openmodelica': has_openmodelica || 'The native OpenModelica compiler is unavailable',
          'native-excel-com': process.platform === 'win32' && cp.spawnSync('reg.exe',
            ['query', 'HKCR\\Excel.Application\\CLSID'], { windowsHide: true, stdio: 'ignore' }).status === 0 ||
            'Microsoft Excel COM automation is not registered on this host',
          'native-calc-com': windows && cp.spawnSync('reg.exe',
            ['query', 'HKCR\\com.sun.star.ServiceManager\\CLSID'], { windowsHide: true, stdio: 'ignore' }).status === 0 ||
            'LibreOffice COM automation is not registered on this host',
          'serial-hardware-signals': true,
          'serial-opening-thenable': 'The native serial driver reports opening failures through its error event',
          'native-save-picker': true,
          'native-video-reader': true,
          'windows-processes': process.platform === 'win32' || 'This test needs Windows command and process utilities',
          'windows-pty': process.platform === 'win32' || 'This test needs the Windows terminal backend',
          'packaged-bluetooth-peripheral': 'Physical BLE verification runs against an explicitly configured packaged Windows executable',
          'browser-runtime': 'This test checks the browser restriction',
          'web-serial-binary-views': 'This scenario uses the Web Serial adapter to queue ArrayBuffer and DataView writes',
          'web-window-rasterization': 'Electron prints windows through Chromium’s native PDF operation',
          'browser-example-loading': 'Electron reads the examples directly from its installed examples folder',
          'simulate-async-values': 'Electron loads the Simulate value converter synchronously before accepting commands',
          'asynchronous-source-preparation': 'Electron initializes its numerical runtime before accepting commands',
          'browser-worker-close': 'Child close notifications are specific to JSLAB Web’s worker transport',
          'browser-file-input-fallback': 'The Electron Editor opens files through the native dialog',
          'browser-workspace-file-transport': 'Electron reads the local filesystem directly',
          'browser-video-playback': 'Electron capture uses a native track processor without HTML video playback',
          'browser-recording-transport': 'Electron drives its MediaRecorder directly from the workspace renderer',
          'browser-figure-save-picker': 'Electron exposes native file paths through its save picker',
          'browser-editor-save-writer': 'Electron writes Editor files synchronously',
          'browser-figure-open-picker': 'Electron uses a synchronous native file open dialog',
          'browser-presentation-picker': 'Electron uses a synchronous native folder picker'
        },
        overrides: {
          'native-taskbar-attention': restore => PRDC_JSLAB_GUI_TESTER.installTaskbarAttention(gui_test_app, restore),
          'workspace-observation': restore => installWorkspaceObservation(gui_test_app, restore),
          'directory-read-gate': restore => installDirectoryReadGate(gui_test_app, restore),
          'console-reply-gate': restore => installConsoleReplyGate(gui_test_app, restore),
          'native-console-requests': restore => installNativeConsoleRequests(gui_test_app, restore),
          'native-workspace-events': restore => installNativeWorkspaceEvents(gui_test_app, restore),
          'console-output-observation': restore => installConsoleOutputObservation(gui_test_app, restore),
          'console-frame-gate': restore => installConsoleFrameGate(gui_test_app, restore),
          'editor-lint-config': restore => installEditorLintConfig(gui_test_app, restore),
          'editor-storage-write-fault': restore => installEditorStorageWriteFault(gui_test_app, restore),
          'paused-scope-delay': restore => installPausedScopeDelay(gui_test_app, restore),
          'native-scope-reply': restore => installNativeScopeReply(gui_test_app, restore),
          'native-breakpoint-binding': restore => installNativeBreakpointBinding(gui_test_app, restore),
          'native-command-completion': restore => installNativeCommandCompletion(clients.sandbox, restore),
          'editor-shutdown': restore => PRDC_JSLAB_GUI_TESTER.installEditorShutdown(gui_test_app, restore),
          'native-app-shutdown': restore => this.installAppShutdown(gui_test_app, restore, logRuntime, logCommand),
          'native-app-test-report': restore => this.installAppTestReport(restore, logRuntime),
          'arduino-language-peer': restore => installArduinoLanguagePeer(gui_test_app, restore),
          'arduino-tool-discovery': restore => installArduinoLanguagePeer(gui_test_app, restore, { discover: true }),
          'bluetooth-hardware': restore => installBluetoothHardware(gui_test_app, restore),
          'runtime-startup': restore => installRuntimeStartup(gui_test_app, restore),
          'native-auxiliary-readiness': restore => installNativeWindowReadiness(clients.sandbox, restore),
          'native-spreadsheet-pipe': restore => installNativeSpreadsheetPipe(clients.sandbox, restore),
          'native-sandbox-wasm-gate': restore => installNativeSandboxWasmGate(clients, restore),
          'native-task-watch-fault': restore => installNativeTaskWatchFault(gui_test_app, restore),
          'native-task-profile-fault': restore => installNativeTaskProfileFault(gui_test_app, restore),
          'native-pty-boundary': restore => installNativePtyBoundary(gui_test_app, restore),
          'isolated-clipboard': restore => PRDC_JSLAB_GUI_TEST_CLIPBOARD.install(gui_test_app, restore),
          'workspace-clipboard': restore => PRDC_JSLAB_GUI_TEST_CLIPBOARD.installWorkspace(gui_test_app, restore),
          'update-endpoint': restore => installUpdateEndpoint(gui_test_app, restore),
          'serial-hardware': restore => installSerialHardware(gui_test_app, restore),
          'native-save-picker': restore => installNativeSavePicker(gui_test_app, restore),
          'file-picker': restore => installFilePicker(gui_test_app, restore, true),
          'file-input-sources': installFileInputSources,
          'simulate-worker-reply': installSimulateWorkerReply,
          'simulate-animation-request': restore => installSimulateAnimationRequest(clients.sandbox, restore),
          'native-simulate-queued-clear': restore => installQueuedSimulateClear(clients.sandbox, restore),
          'native-simulate-animation-timeout': restore => installNativeSimulateTimeout(gui_test_app.main, restore),
          'simulate-scene-delivery': restore => installSimulateSceneDelivery(clients.sandbox, restore),
          'pdf-worker': installPdfWorker,
          'figure-json-picker': restore => installFilePicker(gui_test_app, restore, true, 'json'),
          'live-script-pdf-picker': restore => installFilePicker(gui_test_app, restore, true, 'pdf'),
          'simulate-project-picker': restore => installFilePicker(gui_test_app, restore, true, 'jslmo', 'jslmo'),
          'simulate-request-observation': restore => installSimulateRequestObservation(clients.sandbox, restore),
          'simulate-modelica-picker': restore => installFilePicker(gui_test_app, restore, true, 'jslmo', 'mo'),
          'external-link': restore => installExternalLink(gui_test_app, restore),
          'assistant-endpoint': restore => installAssistantEndpoint(gui_test_app, restore),
          'assistant-confirmation': restore => installAssistantConfirmation(gui_test_app, restore),
          'native-assistant-context': restore => installNativeAssistantContext(gui_test_app, restore),
          'recording-save-picker': async restore => ({ host: 'electron',
            name: await installNativeSavePicker(gui_test_app, restore, 'recording') }),
          'video-call-loopback': restore => installVideoCallLoopback(gui_test_app, restore),
          'video-call-media': restore => installVideoCallMedia(gui_test_app, restore),
          'device-media': restore => installVideoCallMedia(gui_test_app, restore, true),
          'gamepad-hardware': restore => installGamepadHardware(gui_test_app, restore),
          'plot-renderer': restore => installPlotRenderer(gui_test_app, restore),
          'cesium-flight-delivery': installCesiumFlightDelivery,
          'cesium-terrain': restore => installCesiumTerrain(gui_test_app, restore),
          'presentation-plot-gate': installPresentationPlotGate,
          'figure-restyle-gate': installFigureRestyleGate,
          'figure-renderer-calls': restore => installFigureRendererCalls(gui_test_app, restore),
          'native-renderer-close-gate': restore => installNativeRendererCloseGate(restore),
          'figure-pdf-stream': restore => installFigurePdfStream(gui_test_app, restore),
          'presentation-print': restore => installPresentationPrint(gui_test_app, restore),
          'presentation-title': restore => installPresentationTitle(gui_test_app, restore),
          'presentation-image': restore => installPresentationImage(gui_test_app, restore),
          'presentation-editor-location': restore => installPresentationEditorLocation(gui_test_app, restore),
          'presentation-native-menu': restore => PRDC_JSLAB_GUI_TESTER.installNativeMenu(gui_test_app, restore, 'presentation-editor'),
          'presentation-capture': installPresentationCapture,
          'presentation-paint-gate': installPresentationPaintGate,
          'latex-native-menu': restore => PRDC_JSLAB_GUI_TESTER.installNativeMenu(gui_test_app, restore, 'latex-editor'),
          'native-latex-retirement': restore => require('../gui/gui-test-window').PRDC_JSLAB_GUI_TEST_WINDOW.installLatexRetirement(gui_test_app, restore),
          'native-figure-print': restore => require('../gui/gui-test-window').PRDC_JSLAB_GUI_TEST_WINDOW.installNativeFigurePrint(gui_test_app, restore),
          'presentation-stream': restore => installPresentationStream(gui_test_app, restore),
          'presentation-assets': restore => installPresentationAssets(restore, logRuntime),
          'blocked-mcp-session-file': restore => PRDC_JSLAB_GUI_TEST_MCP_SESSION_FILE.install(child.pid, restore),
          'native-mcp-publication': restore => installNativeMcpPublication(gui_test_app, restore),
          'native-mcp-debugger': restore => installNativeMcpDebugger(gui_test_app, child.pid, restore, logRuntime, clients.sandbox),
          'native-directory-link': restore => PRDC_JSLAB_GUI_TEST_DIRECTORY_LINK.install(gui_test_app, restore),
          'remote-sqlite': restore => PRDC_JSLAB_GUI_TEST_REMOTE_SQLITE.install(restore),
          'native-socket-faults': restore => installNativeSocketFaults(gui_test_app, restore),
          'tcp-loopback': restore => PRDC_JSLAB_GUI_TEST_TCP_LOOPBACK.install(restore),
          'tcp-silent-peer': restore => PRDC_JSLAB_GUI_TEST_TCP_LOOPBACK.install(restore, false)
        },
        clients: () => Object.values(clients),
        command_window: clients.main,
        logCommand,
        runtimeErrors: () => logRuntime.errors,
        after: async () => {
          for(const client of Object.values(clients)) await client.restoreViewport();
          await clients.main.waitFor(() => !win_main.evaluating, 'desktop sandbox idle after the scenario', 20000);
          if(clients.sandbox.socket.readyState !== WebSocket.OPEN) {
            const target = await PRDC_TEST_ASSERT.waitFor(async () => {
              const response = await fetch('http://127.0.0.1:' + port + '/json/list');
              const targets = await response.json();
              return targets.find(entry => entry.type === 'page' && entry.url.endsWith('/sandbox.html'));
            }, 'the desktop sandbox replacement window', 20000);
            clients.sandbox = new PRDC_JSLAB_GUI_TEST_BROWSER();
            await clients.sandbox.connect(target.webSocketDebuggerUrl);
            await clients.sandbox.waitFor(() => typeof jsl !== 'undefined' && jsl.ready, 'the replacement sandbox is ready');
          }
          await clients.sandbox.evaluate(() => { jsl.inter.gui?._stopAnimations(); return true; });
          await clients.main.evaluate(() => require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_FINISH'));
        }
      });
      var summary = await tester.runTests();
      if(summary.report_latest) console.log('Scenario report: ' + summary.report_latest);
      await clients.main.evaluate(() => true);
      tester.checkRemainingDiagnostics();
      if(!summary.total || summary.failed || summary.module_load_failures) {
        process.exitCode = 1;
        if(session.diagnostics.trim()) {
          console.error('Desktop diagnostics:\n' + session.diagnostics);
        }
      }
      if(session.diagnostics.includes("Error occurred in handler for 'JSLAB_ASSISTANT_CHAT'")) {
        throw new Error('Assistant emitted an expected chat error to stderr.');
      }
      if(session.deprecated_console_listener) throw Error('An Electron console-message listener uses deprecated arguments.');
    } catch(err) {
      throw new Error(stage + ': ' + err.message + '\n' + session.diagnostics);
    } finally {
      await this.closeSession(session, clients);
      if(tester && !process.exitCode) {
        try {
          tester.checkRemainingDiagnostics();
        } catch(error) {
          console.error(error.message);
          process.exitCode = 1;
        }
      }
      if(session.conpty_attach_failed) {
        console.error('Terminal cleanup reported AttachConsole failed.');
        process.exitCode = 1;
      }
    }
  }
}

const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');
const { PRDC_JSLAB_GUI_TEST_BROWSER, waitForPort } = require('../gui/gui-test-browser');
const { PRDC_JSLAB_TEST_CONFIG } = require('../config');
const { PRDC_TEST_ASSERT } = require('../../js/other-shared/tester');
const { PRDC_JSLAB_GUI_TEST_MCP_SESSION_FILE, installNativeMcpDebugger, installNativeMcpPublication } = require('../fixtures/mcp-session-file');
const { PRDC_JSLAB_GUI_TEST_DIRECTORY_LINK } = require('../fixtures/directory-link');
const { PRDC_JSLAB_GUI_TEST_REMOTE_SQLITE } = require('../fixtures/remote-sqlite');
const { installPresentationPrint, installPresentationTitle, installPresentationImage,
  installPresentationEditorLocation } = require('../fixtures/presentation-print');
const { installPresentationStream } = require('../fixtures/presentation-stream');
const { installPresentationAssets } = require('../fixtures/presentation-assets');
const { installPresentationCapture, installPresentationPaintGate } = require('../fixtures/presentation-capture');
const { installPlotRenderer, installFigureRendererCalls, installPresentationPlotGate, installFigureRestyleGate,
  installCesiumFlightDelivery, installCesiumTerrain, installNativeRendererCloseGate } = require('../fixtures/plot-renderer');
const { installWorkspaceObservation, installPausedScopeDelay, installNativeScopeReply, installDirectoryReadGate,
  installConsoleReplyGate, installConsoleOutputObservation, installNativeConsoleRequests,
  installEditorLintConfig, installConsoleFrameGate, installEditorStorageWriteFault,
  installNativeBreakpointBinding, installNativeCommandCompletion, installNativeWorkspaceEvents } = require('../fixtures/workspace-observation');
const { installBluetoothHardware } = require('../fixtures/bluetooth-hardware');
const { installRuntimeStartup, installNativeSandboxWasmGate, installNativeTaskWatchFault,
  installNativeTaskProfileFault, installNativePtyBoundary, installNativeWindowReadiness,
  installNativeSpreadsheetPipe } = require('../fixtures/runtime-startup');
const { PRDC_JSLAB_GUI_TEST_CLIPBOARD } = require('../fixtures/clipboard');
const { installUpdateEndpoint } = require('../fixtures/update-endpoint');
const { installSerialHardware } = require('../fixtures/serial-hardware');
const { installNativeSavePicker } = require('../fixtures/native-save-picker');
const { installFilePicker, installFileInputSources } = require('../fixtures/file-picker');
const { installSimulateWorkerReply, installSimulateAnimationRequest, installQueuedSimulateClear, installNativeSimulateTimeout, installSimulateSceneDelivery,
  installSimulateRequestObservation } = require('../fixtures/simulate');
const { installArduinoLanguagePeer } = require('../fixtures/arduino-language');
const { installExternalLink } = require('../fixtures/external-link');
const { installAssistantEndpoint, installAssistantConfirmation, installNativeAssistantContext } = require('../fixtures/assistant-endpoint');
const { installVideoCallLoopback } = require('../fixtures/video-call-loopback');
const { installVideoCallMedia } = require('../fixtures/video-call-media');
const { installGamepadHardware } = require('../fixtures/gamepad-hardware');
const { installFigurePdfStream } = require('../fixtures/figure-pdf-stream');
const { installPdfWorker } = require('../fixtures/latex-worker');
const { PRDC_JSLAB_GUI_TEST_TCP_LOOPBACK } = require('../fixtures/tcp-loopback');
const { installNativeSocketFaults } = require('../fixtures/native-socket-faults');
const { PRDC_JSLAB_SIMULATE_RUNTIME_TEST } = require('../../js/dev/run-simulate-runtime-test');
const root = path.resolve(__dirname, '../..');


PRDC_JSLAB_ELECTRON_GUI_TEST_RUNNER.run().catch(err => {
  console.error(err.stack || err);
  process.exitCode = 1;
});

exports.terminateProcessTree = PRDC_JSLAB_ELECTRON_GUI_TEST_RUNNER.terminateProcessTree;
