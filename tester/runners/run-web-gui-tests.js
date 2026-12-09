/**
 * @file Runs JSLAB Web GUI tests in an isolated Electron window
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Runs shared and browser workflows in an isolated JSLAB Web session.
 */
class PRDC_JSLAB_WEB_GUI_TEST_RUNNER {

  /**
   * Runs.
   * @returns {Promise<void>}
   */
  static async run() {
    var build = cp.spawnSync(process.execPath, [path.join(root, 'js/dev/build-web.js'), '--gui-test-build'], { cwd: root, encoding: 'utf8', windowsHide: true });
    if(build.status !== 0) {
      throw new Error(build.stderr || build.stdout);
    }
    const hits = new Set();
    global.app_path = root;
    global.process_arguments = ['gui-web-tests', ...process.argv.slice(2).filter(arg => arg.startsWith('--test-'))];
    const { folder, logRuntime, logCommand } = PRDC_JSLAB_GUI_TESTER.createLogs(root, 'web');
    var session = await this.startSession(logRuntime, logCommand);
    let tester;
    try {
      let previous_module;
      tester = new PRDC_JSLAB_GUI_TESTER(PRDC_JSLAB_TEST_CONFIG.WEB_GUI_TESTS, {
        shared_gui: true,
        gui_backend: 'web',
        report_dir: folder,
        write_report_history: false
      }, {
        capabilities: {
          'native-archive-extraction': 'The browser cannot launch the bundled 7-Zip executable',
          'writable-file-map': 'JSLAB Web exposes read-only file views',
          'native-directory-link': 'The browser workspace does not support native filesystem links',
          'native-fullscreen-ipc': 'Native Electron window fullscreen IPC is unavailable in JSLAB Web',
          'native-main-window-controls': 'The browser owns the top-level window controls and Developer Tools',
          'native-taskbar-attention': 'The browser owns taskbar attention',
          'native-console-owners': 'Web console requests use worker messages instead of Electron WebContents',
          'native-workspace-events': 'Web workspace updates use worker messages instead of Electron IPC',
          'native-isolated-process': 'Web isolated tasks use Web Workers and have no native process profile',
          'native-symbolic-document': 'The Web workspace loads symbolic factories inside a worker without a document',
          'web-standalone-figure-page': true,
          'native-untitled-editor': 'JSLAB Web creates new Editor tabs as workspace files',
          'native-editor-shutdown': 'Web reload uses its own document confirmation instead of Electron’s close-all handoff',
          'native-arduino-language': 'JSLAB Web cannot launch the Arduino language server over native stdio',
          'native-debugger-frame-restart': 'JSLAB Web can reset the workspace but does not support restarting an individual frame',
          'native-debugger-scope-reads': 'Web supplies locals in the pause notification and does not fetch native scope handles',
          'native-wasm-interrupt': 'Web Ctrl+C needs an instrumented JavaScript checkpoint to keep the same workspace',
          'installed-source-files': 'The Web distribution includes the documentation index and omits the installed JavaScript source files',
          'browser-debugger-reset': true,
          'native-mavlink': 'JSLAB Web does not load the native MAVLink codec',
          'native-presentation-resources': 'JSLAB Web cannot copy installed Presentation libraries into the workspace',
          'native-presentation-standalone-window': 'JSLAB Web embeds presentation previews and does not wait for native standalone window startup',
          'presentation-editor-slide-folding': 'The inline Web Presentation Editor has no slide folding menu',
          'presentation-editor-project-search': 'The inline Web Presentation Editor has no project search panel or panel dividers',
          'native-presentation-editor-location': 'JSLAB Web embeds the editor preview directly and does not resolve a native loopback URL',
          'native-presentation-thumbnail-capture': 'JSLAB Web renders live thumbnail frames without Electron bitmap capture',
          'native-figure-pdf-stream': 'JSLAB Web does not expose the native PDFKit stream to the workspace',
          'native-figure-media': 'JSLAB Web cannot acquire a native figure window as a media source',
          'native-window-commonjs': 'The browser renderer has no Electron CommonJS module',
          'native-tcp': 'Browsers do not expose raw TCP sockets to JSLAB Web',
          'native-openmodelica': 'JSLAB Web uses the bundled Simulate compiler and cannot launch native OpenModelica',
          'native-excel-com': 'JSLAB Web cannot automate Microsoft Excel through Windows COM',
          'native-calc-com': 'JSLAB Web cannot automate LibreOffice Calc through Windows COM',
          'native-udp': 'Browsers do not expose raw UDP sockets to JSLAB Web',
          'serial-hardware-signals': 'The Web serial adapter does not forward terminal control flags to the hardware',
          'serial-opening-thenable': true,
          'native-save-picker': 'JSLAB Web uses the browser file picker',
          'windows-processes': 'Browsers cannot start Windows processes',
          'windows-pty': 'JSLAB Web has no native terminal backend',
          'packaged-bluetooth-peripheral': 'JSLAB Web has no packaged Windows executable for the physical BLE check',
          'browser-runtime': true,
          'web-serial-binary-views': true,
          'web-window-rasterization': true,
          'browser-example-loading': true,
          'simulate-async-values': true,
          'asynchronous-source-preparation': true,
          'browser-worker-close': true,
          'browser-file-input-fallback': true,
          'browser-workspace-file-transport': true,
          'browser-video-playback': true,
          'native-video-reader': 'JSLAB Web opens capture readers through its browser media bridge',
          'browser-recording-transport': true,
          'browser-figure-save-picker': true,
          'browser-editor-save-writer': true,
          'browser-figure-open-picker': true,
          'browser-presentation-picker': true
        },
        overrides: {
          'workspace-observation': restore => installWorkspaceObservation(gui_test_app, restore),
          'directory-read-gate': restore => installDirectoryReadGate(gui_test_app, restore),
          'console-reply-gate': restore => installConsoleReplyGate(gui_test_app, restore),
          'console-output-observation': restore => installConsoleOutputObservation(gui_test_app, restore),
          'retired-evaluation-gate': restore => installRetiredEvaluationGate(gui_test_app, restore),
          'browser-evaluation-observation': restore => installBrowserEvaluationObservation(gui_test_app, restore),
          'browser-request-gate': restore => installBrowserRequestGate(gui_test_app, restore),
          'browser-reply-interruption': restore => installBrowserReplyInterruption(gui_test_app, restore),
          'browser-worker-ui-reply-gate': restore => installBrowserWorkerUIReplyGate(gui_test_app, restore),
          'browser-worker-transport-fault': restore => installBrowserWorkerTransportFault(gui_test_app, restore),
          'browser-promise-delivery': restore => installBrowserPromiseDelivery(gui_test_app, restore),
          'browser-listener-removal-fault': restore => installBrowserListenerRemovalFault(gui_test_app, restore),
          'browser-window-callback-gate': restore => installBrowserWindowCallbackGate(gui_test_app, restore),
          'browser-scheduler-completion-gate': restore => installBrowserSchedulerCompletionGate(gui_test_app, restore),
          'child-message-gate': restore => installChildMessageGate(gui_test_app, restore),
          'child-port-transport-fault': restore => installChildPortTransportFault(gui_test_app, restore),
          'editor-lint-config': restore => installEditorLintConfig(gui_test_app, restore),
          'editor-storage-write-fault': restore => installEditorStorageWriteFault(gui_test_app, restore),
          'console-frame-gate': restore => installConsoleFrameGate(gui_test_app, restore),
          'web-workspace-file-observation': restore => installWorkspaceFileObservation(gui_test_app, restore),
          'workspace-commit-gate': restore => installWorkspaceCommitGate(gui_test_app, restore),
          'bluetooth-hardware': restore => installBluetoothHardware(gui_test_app, restore),
          'runtime-startup': restore => installRuntimeStartup(gui_test_app, restore),
          'browser-worker-startup-fault': restore => installBrowserWorkerStartupFault(gui_test_app, restore),
          'update-endpoint': restore => installUpdateEndpoint(gui_test_app, restore),
          'examples-assets': restore => installExamplesAssets(gui_test_app, restore),
          'serial-hardware': restore => installSerialHardware(gui_test_app, restore),
          'video-call-media': restore => installVideoCallMedia(gui_test_app, restore),
          'device-media': restore => installVideoCallMedia(gui_test_app, restore, true),
          'media-shutdown-faults': restore => installMediaShutdownFaults(gui_test_app, restore),
          'file-picker': restore => installFilePicker(gui_test_app, restore),
          'file-input-sources': installFileInputSources,
          'browser-file-input-fallback': restore => installBrowserFileInputFallback(gui_test_app, restore),
          'simulate-worker-reply': installSimulateWorkerReply,
          'simulate-scene-delivery': restore => installSimulateSceneDelivery(gui_test_app.main, restore, true),
          'figure-json-picker': restore => installFilePicker(gui_test_app, restore, false, 'json'),
          'live-script-pdf-picker': restore => installFilePicker(gui_test_app, restore, false, 'pdf'),
          'simulate-project-picker': restore => installFilePicker(gui_test_app, restore, false, 'jslmo', 'jslmo'),
          'simulate-request-observation': restore => installSimulateRequestObservation(gui_test_app.main, restore, true),
          'simulate-value-delivery': restore => installSimulateValueDelivery(gui_test_app, restore),
          'simulate-modelica-picker': restore => installFilePicker(gui_test_app, restore, false, 'jslmo', 'mo'),
          'external-link': restore => installExternalLink(gui_test_app, restore),
          'assistant-endpoint': restore => installAssistantEndpoint(gui_test_app, restore),
          'assistant-confirmation': restore => installAssistantConfirmation(gui_test_app, restore),
          'recording-save-picker': async restore => ({ host: 'web',
            name: await installFigureSavePicker(gui_test_app, restore, false, 'webm') }),
          'recording-save-writer': async restore => ({ host: 'web',
            name: await installFigureSavePicker(gui_test_app, restore, true, 'webm') }),
          'gamepad-hardware': restore => installGamepadHardware(gui_test_app, restore),
          'plot-renderer': restore => installPlotRenderer(gui_test_app, restore),
          'cesium-flight-delivery': installCesiumFlightDelivery,
          'cesium-terrain': restore => installCesiumTerrain(gui_test_app, restore),
          'presentation-plot-gate': installPresentationPlotGate,
          'figure-restyle-gate': installFigureRestyleGate,
          'figure-renderer-calls': restore => installFigureRendererCalls(gui_test_app, restore),
          'browser-worker-figure-frame-gate': restore => installBrowserWorkerFigureFrameGate(gui_test_app, restore),
          'figure-save-picker': restore => installFigureSavePicker(gui_test_app, restore),
          'figure-save-stream': restore => installFigureSavePicker(gui_test_app, restore, true),
          'browser-save-open-gate': restore => installLocalSaveGate(gui_test_app, restore, true),
          'browser-save-write-gate': restore => installLocalSaveGate(gui_test_app, restore, 'write'),
          'figure-save-write': restore => installFigureSaveWriteGate(gui_test_app, restore),
          'editor-save-writer': restore => installEditorSaveWriter(gui_test_app, restore),
          'figure-open-picker': restore => installFigureOpenPicker(gui_test_app, restore),
          'presentation-print': restore => installPresentationPrint(gui_test_app, restore),
          'presentation-title': restore => installPresentationTitle(gui_test_app, restore),
          'presentation-image': restore => installPresentationImage(gui_test_app, restore),
          'window-rasterization': restore => installWindowRasterization(gui_test_app, restore),
          'presentation-picker': restore => installPresentationPicker(gui_test_app, restore),
          'presentation-assets': restore => installPresentationAssets(restore, logRuntime),
          'latex-worker-lifetime': restore => installLatexWorker(gui_test_app, restore),
          'pdf-worker': installPdfWorker,
          'isolated-clipboard': restore => PRDC_JSLAB_GUI_TEST_CLIPBOARD.install(gui_test_app, restore),
          'workspace-clipboard': restore => PRDC_JSLAB_GUI_TEST_CLIPBOARD.installWorkspace(gui_test_app, restore),
          'remote-sqlite': restore => PRDC_JSLAB_GUI_TEST_REMOTE_SQLITE.install(restore)
        },
        clients: () => [gui_browser],
        command_window: gui_browser,
        logCommand,
        runtimeErrors: () => logRuntime.errors,
        before: async test => {
          if(previous_module && test.module_path !== previous_module) {
            if([previous_module, test.module_path].some(file =>
              PRDC_JSLAB_TEST_CONFIG.WEB_ISOLATED_TESTS.includes(path.basename(file)))) {
              // Asset startup and reload scenarios need independent browser storage and renderer state.
              tester.checkRemainingDiagnostics();
              for(const id of session.browser.coverageHits) hits.add(id);
              await session.cleanup();
              session = undefined;
              tester.checkRemainingDiagnostics();
              session = await this.startSession(logRuntime, logCommand);
              tester.lifecycle.command_window = gui_browser;
              tester.command_window_errors_seen = 0;
            } else {
              await this.closeScenarioWindows(true);
            }
          }
          previous_module = test.module_path;
        },
        after: async () => {
          try {
            await this.closeScenarioWindows(false);
          } finally {
            await gui_browser.restoreViewport();
          }
        }
      });
      var summary = await tester.runTests();
      if(summary.report_latest) console.log('Scenario report: ' + summary.report_latest);
      const options = tester.options;
      const fullRun = !options.list_only && !options.continue_from && !options.name_filter.length && !options.module_filter &&
        options.recursive && !options.include_tags.length && !options.exclude_tags.length && !process.argv.includes('--test-shared');
      var report = JSON.parse(fs.readFileSync(path.join(root, 'temp/gui-handler-inventory-web.json'), 'utf8'));
      for(const id of session.browser.coverageHits) hits.add(id);
      report.handlers.forEach(row => {
        row.covered = hits.has(row.id);
      });
      report.covered = report.handlers.filter(row => row.covered).length;
      report.missing = report.handlers.filter(row => !row.covered);
      // Browser integration requires its host adapters and inline document surfaces to be exercised.
      report.adapter_handlers = report.handlers.filter(row => row.file.startsWith('js/backend-web/') || row.file === 'js/presentation-editor/presentation-editor-inline.js');
      report.adapter_missing = report.adapter_handlers.filter(row => !row.covered);
      report.adapter_covered = report.adapter_handlers.length - report.adapter_missing.length;
      report.run = { full: fullRun, continue_from: options.continue_from || null, summary };
      const coverage_path = path.join(folder, 'handler-coverage.json');
      fs.writeFileSync(coverage_path, JSON.stringify(report, null, 2));
      console.log('Browser handler coverage report: ' + coverage_path);
      console.log('Browser adapter handlers invoked: ' + report.adapter_covered + '/' + report.adapter_handlers.length);
      console.log('Common UI handlers exercised in the browser: ' + (report.covered - report.adapter_covered));
      tester.checkRemainingDiagnostics();
      if(!summary.failed && !summary.module_load_failures && fullRun && report.adapter_missing.length) {
        console.error('Uncovered browser adapter handlers: ' + report.adapter_missing.map(row => row.id).join(', '));
        process.exitCode = 1;
      }
      if(!summary.total || summary.failed || summary.module_load_failures) {
        process.exitCode = 1;
      }
    } finally {
      await session?.cleanup();
      if(tester && !process.exitCode) {
        try {
          tester.checkRemainingDiagnostics();
        } catch(error) {
          console.error(error.message);
          process.exitCode = 1;
        }
      }
    }
  }

  /**
   * Opens the instrumented app in an independent browser profile.
   * @param {Function} logRuntime Records the browser output.
   * @param {Function} logCommand Records Command Window messages.
   * @returns {Promise<Object>} Browser session with its cleanup callback.
   */
  static async startSession(logRuntime, logCommand) {
    const session = await startBrowser(path.join(root, 'temp/gui-web-build'), logRuntime);
    global.gui_browser = session.browser;
    global.gui_base = session.base;
    global.gui_requests = session.requests;
    global.gui_test_app = {
      main: session.browser,
      editor: session.browser.frame('[data-window-id="jslab-web-editor"] iframe'),
      assistant: session.browser.frame('[data-window-id="assistant-window"] iframe'),
      withUnavailableAsset: session.withUnavailableAsset,
      withOmittedDocumentHeaders: session.withOmittedDocumentHeaders,
      scriptPath: filename => '/workspace/' + filename
    };
    try {
      await gui_browser.watchCommandWindow(logCommand);
      await gui_browser.navigate(gui_base);
      await gui_browser.waitFor(() => ['true', 'false'].includes(document.body?.dataset.jslabWebReady), 'web startup');
      const boot = await gui_browser.evaluate(() => ({ ...document.body.dataset }));
      if(boot.jslabWebReady !== 'true') throw new Error('Web startup failed: ' + JSON.stringify(boot));
      gui_test_app.welcomeLinks = await PRDC_JSLAB_GUI_TESTER.startupWelcomeLinks(gui_browser);
      return session;
    } catch(error) {
      await session.cleanup();
      throw error;
    }
  }

  /**
   * Releases script windows between scenarios and feature windows between suites.
   * @param {boolean} all Whether the next test belongs to another suite.
   * @returns {Promise<void>}
   */
  static async closeScenarioWindows(all) {
    await gui_browser.waitFor(() => !jslab_web.main.evaluating && jslab_web.worker_debugger?.state !== 'running',
      'sandbox worker idle after the scenario', 20000);
    await gui_browser.evaluate(async all => {
      const app = jslab_web;
      const windows = app.window_manager;
      app.ui_sandbox_api?.stopAnimations();
      let removed = false;
      for(const [id, win] of windows.windows) {
        if(id === app.editor_window_id) {
          if(all) windows.minimize(id);
          continue;
        }
        if(!all && !/^(?:\d+|gui-figure.*|gui-serial)$/.test(id)) continue;
        removed = true;
        if(windows.close(id)) continue;
        const deadline = Date.now() + 5000;
        while(windows.windows.has(id)) {
          const document = win.iframe.contentDocument;
          if(document?.getElementById('close-dialog-cont')?.hidden === false) {
            document.getElementById('close-dialog-discard').click();
          }
          if(Date.now() >= deadline) throw Error('Test window did not close: ' + id);
          await new Promise(resolve => setTimeout(resolve, 20));
        }
      }
      if(removed) await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, all);
  }
}

const path = require('path');
const fs = require('fs');
const cp = require('child_process');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');
const { startBrowser, PRDC_JSLAB_GUI_TEST_BROWSER } = require('../gui/gui-test-browser');
const { PRDC_JSLAB_GUI_TEST_CLIPBOARD } = require('../fixtures/clipboard');
const { PRDC_JSLAB_GUI_TEST_REMOTE_SQLITE } = require('../fixtures/remote-sqlite');
const { installPresentationPrint, installPresentationTitle, installPresentationImage, installWindowRasterization } = require('../fixtures/presentation-print');
const { installPresentationPicker } = require('../fixtures/presentation-picker');
const { installPresentationAssets } = require('../fixtures/presentation-assets');
const { installLatexWorker, installPdfWorker } = require('../fixtures/latex-worker');
const { installPlotRenderer, installFigureRendererCalls, installPresentationPlotGate, installFigureRestyleGate,
  installCesiumFlightDelivery, installCesiumTerrain, installBrowserWorkerFigureFrameGate } = require('../fixtures/plot-renderer');
const { installWorkspaceObservation, installDirectoryReadGate, installConsoleReplyGate,
  installConsoleOutputObservation, installRetiredEvaluationGate, installBrowserEvaluationObservation, installBrowserRequestGate,
  installBrowserReplyInterruption,
  installBrowserWorkerUIReplyGate, installBrowserWorkerTransportFault,
  installBrowserPromiseDelivery, installBrowserListenerRemovalFault, installBrowserWindowCallbackGate,
  installBrowserSchedulerCompletionGate, installChildMessageGate, installChildPortTransportFault, installEditorLintConfig,
  installConsoleFrameGate, installEditorStorageWriteFault,
  installWorkspaceFileObservation, installWorkspaceCommitGate } = require('../fixtures/workspace-observation');
const { installBluetoothHardware } = require('../fixtures/bluetooth-hardware');
const { installRuntimeStartup, installBrowserWorkerStartupFault } = require('../fixtures/runtime-startup');
const { installUpdateEndpoint } = require('../fixtures/update-endpoint');
const { installExamplesAssets } = require('../fixtures/examples-assets');
const { installSerialHardware } = require('../fixtures/serial-hardware');
const { installMediaShutdownFaults, installVideoCallMedia } = require('../fixtures/video-call-media');
const { installFilePicker, installFileInputSources, installBrowserFileInputFallback } = require('../fixtures/file-picker');
const { installSimulateWorkerReply, installSimulateSceneDelivery, installSimulateRequestObservation,
  installSimulateValueDelivery } = require('../fixtures/simulate');
const { installExternalLink } = require('../fixtures/external-link');
const { installAssistantEndpoint, installAssistantConfirmation } = require('../fixtures/assistant-endpoint');
const { installGamepadHardware } = require('../fixtures/gamepad-hardware');
const { installFigureSavePicker, installLocalSaveGate, installFigureSaveWriteGate,
  installEditorSaveWriter } = require('../fixtures/figure-save-picker');
const { installFigureOpenPicker } = require('../fixtures/figure-open-picker');
const { PRDC_JSLAB_TEST_CONFIG } = require('../config');
const root = path.resolve(__dirname, '../..');


PRDC_JSLAB_WEB_GUI_TEST_RUNNER.run().catch(err => {
  console.error(err.stack || err);
  process.exitCode = 1;
});
