/**
 * @file JSLAB Electron files services
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { BrowserWindow, ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');

/**
 * Implements files services for the application host.
 */
class PRDC_JSLAB_ELECTRON_FILES {

  /**
   * Connects host services to the owning application.
   * @param {Object} application Application host controller.
   */
  constructor(application) {
    this.application = application;
  }

  /**
   * Checks whether the given path is an existing Editor script.
   * @param {string} file_path - Candidate file path.
   * @returns {boolean} True if an existing .jsl or .ljsl file.
   */
  isJslScriptPath(file_path) {
    if(typeof file_path !== 'string' || !file_path.length) {
      return false;
    }
    if(!/\.(?:jsl|ljsl)$/i.test(path.extname(file_path))) {
      return false;
    }
    var lstat = fs.lstatSync(file_path, { throwIfNoEntry: false });
    return !!(lstat && lstat.isFile());
  }

  /**
   * Checks for an existing Simulate project or an explicitly imported model.
   * @param {string} file_path Candidate file path.
   * @param {boolean} [allow_modelica] Whether a .mo source is accepted.
   * @returns {boolean} Whether the path is a model file.
   */
  isSimulateProjectPath(file_path, allow_modelica = false) {
    // The instance router checks every startup argument before any project is opened.
    if(typeof file_path !== 'string' || !(/\.jslmo$/i.test(file_path) || allow_modelica && /\.mo$/i.test(file_path))) return false;
    return Boolean(fs.statSync(file_path, { throwIfNoEntry: false })?.isFile());
  }

  /**
   * Resolves a project using native file and picker services.
   * @param {string} [file] Explicit project path.
   * @param {Object} [options] Supported input types and open-document policy.
   * @returns {Promise<Object>} Selected path or localized error.
   */
  resolveSimulateProject(file, options) {
    const { PRDC_JSLAB_SIMULATE_PROJECT } = require('../simulate/project');
    return PRDC_JSLAB_SIMULATE_PROJECT.resolveProject(file, {
      choose: async settings => {
        const { canceled, filePaths } = await dialog.showOpenDialog(this.application.win_main, settings);
        if(!canceled) return filePaths[0];
      },
      existsFile: file => Boolean(fs.statSync(file, { throwIfNoEntry: false })?.isFile()),
      currentString: id => this.application.currentString(id)
    }, options);
  }

  /**
   * Opens scripts in the current editor window.
   * @param {Array<string>} script_paths - Paths to open.
   * @returns {boolean} True if opened immediately.
   */
  openScriptsInEditor(script_paths) {
    const app = this.application;
    if(app.is_app_quitting || !Array.isArray(script_paths)) return false;
    const scripts = script_paths.filter(script => this.isJslScriptPath(script));
    if(!scripts.length) return false;

    const editor = app._liveContents(app.win_editor);
    const isCurrent = () => !app.is_app_quitting && app._liveContents(app.win_editor) === editor;
    let sent = 0;
    if(editor && !editor.isLoading()) {
      app.windows.showEditor();
      for(; sent < scripts.length && isCurrent(); sent++) {
        try {
          editor.send('EditorWindow', 'open-script', [scripts[sent]]);
        } catch(error) {
          if(isCurrent()) throw error;
          break;
        }
      }
    }
    if(app.is_app_quitting) return false;
    if(sent < scripts.length) {
      app.pending_open_scripts = Array.from(new Set(app.pending_open_scripts.concat(scripts.slice(sent))));
    }
    if(sent) {
      app._liveContents(app.win_main)?.send('MainWindow', 'set-current-path', path.dirname(scripts[0]));
      app.instance_router.markAsLastActive();
    }
    return sent === scripts.length;
  }

  /**
   * Flushes queued open-script requests after editor load.
   * @returns {void}
   */
  flushPendingOpenScripts() {
    if(!this.application.pending_open_scripts.length) {
      return;
    }
    var script_paths = this.application.pending_open_scripts.slice();
    this.application.pending_open_scripts = [];
    this.openScriptsInEditor(script_paths);
  }

  /**
 * Normalizes native file-dialog options with the application icon.
 * @param {*} params
 * @returns {*}
 */
  _normalizeDialogParams(params) {
    var obj = this;

    if(!params) {
      params = {};
    }
    if(!params.hasOwnProperty('icon')) {
      params.icon = obj.application.app_icon;
    }
    return params;

  }

  /**
 * Opens a native dialog with its originating application window as owner.
 * @param {*} sender
 * @param {string} method
 * @param {*} params
 * @returns {*}
 */
  _callDialogForSender(sender, method, params) {
    var obj = this;

    params = this._normalizeDialogParams(params);
    var sender_win = null;
    try {
      sender_win = BrowserWindow.fromWebContents(sender);
    } catch(err) {}
    if(sender_win) {
      return dialog[method](sender_win, params);
    }
    return dialog[method](params);

  }

  /**
 * Connects file dialogs and PDF export to renderer requests.
 * @returns {void}
 */
  bindFileRequests() {
    var obj = this;
    ipcMain.handle('dialog', function(e, method, params) {
      return obj._callDialogForSender(e.sender, method, params);
    });

    ipcMain.handle('print-to-pdf', async function(e, options) {
      return obj._printToPdf(e.sender, options);
    });

    ipcMain.handle('print-sub-win-to-pdf', async function(e, wid, options) {
      const win = obj.application.sandbox_sub_wins[wid];
      if(!win || win.forClose || win.isDestroyed()) return false;
      return obj._printToPdf(win.webContents, options);
    });

    ipcMain.on('dialog', function(e, method, params) {
      e.returnValue = obj._callDialogForSender(e.sender, method, params);
    });
  }

  /**
   * Skips printing a renderer that is closed or closes during capture.
   * @param {*} contents
   * @param {Object} options Options for the operation.
   * @returns {Promise<*>}
   */
  async _printToPdf(contents, options) {
    if(!contents || contents.isDestroyed()) return false;
    try {
      return await contents.printToPDF(options);
    } catch(error) {
      if(contents.isDestroyed()) return false;
      throw error;
    }
  }
}

exports.PRDC_JSLAB_ELECTRON_FILES = PRDC_JSLAB_ELECTRON_FILES;
