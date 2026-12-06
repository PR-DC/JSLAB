/**
 * @file Isolated host for actual desktop GUI integration tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { app, BrowserWindow, dialog, ipcMain, clipboard, screen, session } = require('electron');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..', '..', '..');
const argument = process.argv.find(arg => arg.startsWith('--user-data-dir='));
if(!argument) {
  throw new Error('Desktop GUI tests require an isolated profile.');
}
const profile = argument.slice('--user-data-dir='.length);
const documents = path.join(profile, 'documents');
fs.mkdirSync(documents, { recursive: true });
app.setPath('documents', documents);
app.setPath('userData', profile);
if(process.argv.includes('--auto-test-app')) app.setPath('temp', profile);
app.setAppPath(root);
fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ 'shown-getting-started': 1 }));
if(process.argv.includes('--gui-sandbox-test-load-fault')) {
  require('../../../tester/fixtures/runtime-startup').installNativeSandboxTestLoadFault(app, session, profile, root);
}
const reportFlow = process.argv.find(arg => arg.startsWith('--gui-app-report-flow='))?.slice('--gui-app-report-flow='.length);
if(['duplicate', 'missing'].includes(reportFlow)) {
  require('../../../tester/fixtures/runtime-startup').installNativeAppReportTransport(app, session, profile, reportFlow);
}

let focused_window;
let sandboxLoads = 0;
app.on('browser-window-created', function(_event, win) {
  win.on('focus', () => { focused_window = win; });
  const contents = win.webContents;
  contents.on('did-finish-load', () => {
    if(!contents.isDestroyed() && contents.getURL().endsWith('/html/sandbox.html')) sandboxLoads++;
  });
});
const { PRDC_JSLAB_GUI_TEST_WINDOW } = require('../../../tester/gui/gui-test-window');
PRDC_JSLAB_GUI_TEST_WINDOW.install(() => true);
PRDC_JSLAB_GUI_TEST_WINDOW.installNativeMenuHost();
PRDC_JSLAB_GUI_TEST_WINDOW.installFeatureCloseHost();
PRDC_JSLAB_GUI_TEST_WINDOW.installLatexRetirementHost(() => main);
require('../../../tester/fixtures/latex-worker').installNativeLatexResetHost(ipcMain, () => main, profile);
PRDC_JSLAB_GUI_TEST_WINDOW.installSimulateStartupHost(() => main);
PRDC_JSLAB_GUI_TEST_WINDOW.installNativeFigurePrintHost(() => main);
PRDC_JSLAB_GUI_TEST_WINDOW.installLanguageDeliveryHost(() => main);
PRDC_JSLAB_GUI_TEST_WINDOW.installSandboxDevToolsHost(() => main);
PRDC_JSLAB_GUI_TEST_WINDOW.installAuxiliaryLifecycleHost(() => main);
require('../../../tester/fixtures/plot-renderer').installNativeFigureCloseDeliveryHost(ipcMain, () => main);
PRDC_JSLAB_GUI_TEST_WINDOW.installMainCaptureHost(() => main, profile);
PRDC_JSLAB_GUI_TEST_WINDOW.installTaskbarAttentionHost();
require('../../../tester/fixtures/native-save-picker').installNativeSavePickerHost(ipcMain, dialog, profile);
require('../../../tester/fixtures/file-picker').installFilePickerHost(ipcMain, dialog, profile);
require('../../../tester/fixtures/bluetooth-hardware').installBluetoothHardwareHost(ipcMain);
require('../../../tester/fixtures/runtime-startup').installNativeTaskWatchFaultHost(ipcMain, () => main);
require('../../../tester/fixtures/runtime-startup').installNativeTaskNavigationHost(ipcMain, () => main);
require('../../../tester/fixtures/runtime-startup').installNativeInterruptHost(ipcMain, () => main);
require('../../../tester/fixtures/runtime-startup').installNativeStepHost(ipcMain, () => main);
require('../../../tester/fixtures/runtime-startup').installNativeTaskProfileFaultHost(ipcMain, () => main);
require('../../../tester/fixtures/runtime-startup').installNativePtyBoundaryHost(ipcMain, () => main);
require('../../../tester/fixtures/simulate').installNativeSimulateRetirementHost(ipcMain, () => main,
  path.join(profile, 'simulate-workspace-retirement.json'));
require('../../../tester/fixtures/simulate').installNativeSimulateWorkspaceHost(ipcMain, () => main);
require('../../../tester/fixtures/mcp-session-file').installNativeMcpPublicationHost(ipcMain, () => main);
require('../../../tester/fixtures/clipboard').PRDC_JSLAB_GUI_TEST_CLIPBOARD.installWorkspaceHost(ipcMain, clipboard);
require('../../../tester/fixtures/clipboard').PRDC_JSLAB_GUI_TEST_CLIPBOARD.installEditorHost(ipcMain, clipboard);
PRDC_JSLAB_GUI_TEST_WINDOW.watchOwner();
ipcMain.on('JSLAB_DESKTOP_GUI_TEST_EXIT', function() {
  main.instance_router.stop();
  main.automation.stop();
  process.exit(0);
});
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_CAPTURE', async function(event) {
  var image = await event.sender.capturePage(undefined, { stayHidden: true, stayAwake: true });
  return image.toPNG().toString('base64');
});
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_FOREGROUND', function() {
  return focused_window && !focused_window.isDestroyed() ? focused_window.webContents.getURL() : '';
});
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_SANDBOX_STATE', event => {
  if(event.sender !== main.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
    throw Error('Expected the main test renderer.');
  }
  return { loads: sandboxLoads, id: main._liveContents(main.win_sandbox)?.id, resetting: Boolean(main.sandbox_reload_active) };
});
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_STARTUP_LOG', event => {
  if(event.sender !== main.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
    throw Error('Expected the main test renderer.');
  }
  process.emit('unhandledRejection', null, 'gui-main-startup');
  process.emit('unhandledRejection', 'GUI main startup rejection', 'gui-main-startup');
  process.emit('uncaughtException', null, 'gui-main-startup');
  return global.process_arguments;
});
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_CRASH_EDITOR', async (event, beforeShutdown) => {
  if(event.sender !== main.win_main.webContents || event.senderFrame !== event.sender.mainFrame ||
      (beforeShutdown === true ? main.app_close_pending || !main.win_editor?.isVisible() : !main.app_close_pending)) {
    throw Error('Expected the visible test Editor or a pending application confirmation.');
  }
  const editor = main._liveContents(main.win_editor);
  if(!editor) throw Error('The script editor is unavailable.');
  if(beforeShutdown === true) {
    const gone = require('node:events').once(editor, 'render-process-gone');
    editor.forcefullyCrashRenderer();
    const [, details] = await gone;
    return { reason: details.reason, windowAlive: !main.win_editor.isDestroyed() };
  }
  editor.forcefullyCrashRenderer();
});
let presentationClosing = false;
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_CLOSE_PRESENTATIONS', async event => {
  if(event.sender !== main.win_main.webContents || event.senderFrame !== event.sender.mainFrame || presentationClosing) {
    throw Error('Expected the main test renderer to close its Presentation Editors.');
  }
  presentationClosing = true;
  try {
    return await main.runtime.closePresentationEditors();
  } finally {
    presentationClosing = false;
  }
});
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_RETIRE_DOCUMENT', (event, page, title) => {
  const closing = main.app_close_pending || main.is_app_quitting || (page === 'presentation-editor' && presentationClosing);
  if(event.sender !== main.win_main.webContents || event.senderFrame !== event.sender.mainFrame ||
      !closing || !['simulate', 'presentation-editor'].includes(page)) {
    throw Error('Expected a test document window during application confirmation or shutdown.');
  }
  const win = page === 'simulate' ? main.win_simulate : Object.values(main.sandbox_sub_wins || {})
    .find(window => main._liveContents(window)?.getURL().endsWith('/presentation-editor.html') && window.getTitle() === title);
  if(!main._liveContents(win)) throw Error('The document window is unavailable.');
  win.destroy();
});
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_RETIRE_FIGURE', (event, wid) => {
  if(event.sender !== main.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
    throw Error('Expected the main test renderer.');
  }
  const win = main.sandbox_sub_wins[wid];
  if(!win?.forClose || !main._liveContents(win)?.getURL().endsWith('/figure.html')) {
    throw Error('Expected a test figure already closing.');
  }
  win.destroy();
  return win.isDestroyed();
});
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_WINDOW_STATE', function(event, action) {
  const url = event.sender.getURL();
  const allowed = /\/(main|editor|simulate)\.html$/.test(url) || action === 'status' && url.endsWith('/figure.html');
  if(event.senderFrame !== event.sender.mainFrame || !allowed) {
    throw Error('Expected a native test window.');
  }
  const win = BrowserWindow.fromWebContents(event.sender);
  if(action === 'restore') win.restore();
  if(action === 'maximize') win.maximize();
  if(action === 'unmaximize') win.unmaximize();
  if(action === 'close-devtools') event.sender.closeDevTools();
  if(action === 'leave-fullscreen') win.setFullScreen(false);
  const normalBounds = win.getNormalBounds();
  return { visible: win.isVisible(), maximized: win.isMaximized(), minimized: win.isMinimized(),
    fullscreen: win.isFullScreen(), devtools: event.sender.isDevToolsOpened(), normalBounds,
    workArea: screen.getDisplayMatching(normalBounds).workArea };
});
const editor_close_states = new WeakMap();
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_EDITOR_SHUTDOWN', function(event, action) {
  if(event.senderFrame !== event.sender.mainFrame || !event.sender.getURL().endsWith('/editor.html')) {
    throw Error('Expected the test Editor window.');
  }
  if(action === 'close-tabs') {
    if(!editor_close_states.has(event.sender)) editor_close_states.set(event.sender, main.editor_close_ready);
    return event.sender.send('EditorWindow', 'close-all');
  }
  if(action === 'visible') return BrowserWindow.fromWebContents(event.sender).isVisible();
  if(action === 'restore') {
    if(editor_close_states.has(event.sender)) {
      main.editor_close_ready = editor_close_states.get(event.sender);
      editor_close_states.delete(event.sender);
    }
    return;
  }
  throw Error('Unexpected Editor shutdown test request.');
});
const fullscreen_requests = new WeakMap();
ipcMain.on('MainProcess', function(event, action, value) {
  if(action !== 'set-fullscreen') return;
  const requests = fullscreen_requests.get(event.sender) || [];
  requests.push(value);
  fullscreen_requests.set(event.sender, requests);
});
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_FULLSCREEN_REQUESTS', function(event) {
  if(!event.sender.getURL().endsWith('/main.html')) throw Error('Expected the test main window.');
  return fullscreen_requests.get(event.sender) || [];
});
ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_FINISH', async function(event) {
  if(!event.sender.getURL().endsWith('/main.html')) throw Error('Expected the test main window.');
  const outputs = BrowserWindow.getAllWindows().filter(win => !win.isDestroyed() &&
    /\/(?:figure|plotlyjs|three|d3|leaflet|cesium|mermaid_graph|blank)\.html(?:\?|$)/.test(win.webContents.getURL()));
  for(const win of outputs) {
    if(win.isDestroyed()) continue;
    await new Promise(resolve => {
      win.once('closed', resolve);
      win.close();
    });
  }
  for(const win of BrowserWindow.getAllWindows()) {
    if(/\/(?:editor|assistant|terminal)\.html(?:\?|$)/.test(win.webContents.getURL())) win.hide();
  }
  return outputs.length;
});
if(process.env.JSLAB_TEST_TEXLIVE === '1') {
  const { PRDC_JSLAB_LATEX } = require('../../backend-electron/latex');
  PRDC_JSLAB_LATEX.prototype.detect = async function(_configured, engine) {
    return { engine, missing: ['latexmk', engine, 'synctex'] };
  };
}
const restoreSourceMapExport = require('../../../tester/fixtures/runtime-startup').installNativeSourceMapHost(ipcMain, () => main);
const main = require('../../backend-electron/main-process').PRDC_JSLAB_ELECTRON_MAIN_PROCESS.start();
restoreSourceMapExport();
require('../../../tester/fixtures/runtime-startup').installNativeStartupStateHost(ipcMain, () => main);
require('../../../tester/fixtures/runtime-startup').installNativeEditorFileDeliveryHost(ipcMain, () => main);
main.instance_router.last_active_instance_file = path.join(profile, 'active-instance.json');
if(process.platform !== 'win32') main.instance_router.instance_endpoint = path.join(profile, 'instance.sock');
ipcMain.handle('JSLAB_GUI_TEST_PENDING_OPEN_SCRIPTS', event => {
  if(event.sender !== main.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
    throw Error('Expected the main test renderer.');
  }
  return main.pending_open_scripts.slice();
});
require('../../../tester/fixtures/workspace-observation').installNativeConsoleRequestsHost(ipcMain, () => main);
require('../../../tester/fixtures/workspace-observation').installNativeWorkspaceEventsHost(ipcMain, () => main);
require('../../../tester/fixtures/workspace-observation').installNativeBreakpointBindingHost(ipcMain, () => main);
require('../../../tester/fixtures/workspace-observation').installNativeScopeReplyHost(ipcMain, () => main);
const { installAssistantEndpointHost, installAssistantConfirmationHost,
  installNativeAssistantContextHost } = require('../../../tester/fixtures/assistant-endpoint');
installAssistantEndpointHost(ipcMain, () => main.assistant);
installAssistantConfirmationHost(ipcMain, dialog);
installNativeAssistantContextHost(ipcMain, () => main);
