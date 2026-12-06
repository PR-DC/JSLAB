/**
 * @file JSLAB library windows submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_LANGUAGE } = require('../other-shared/language');
const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

/**
 * Class for JSLAB windows submodule.
 */
class PRDC_JSLAB_LIB_WINDOWS {

  /**
   * Initializes a new instance of the windows submodule.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
    this._wid = 0;
    this._document_signals = new WeakMap();

    /**
     * Current active window ID.
     * @type {Number}
     */
    this.active_window;

    /**
     * Array of open windows.
     * @type {Array}
     */
    this.open_windows = {};
  }

  /**
   * Tracks ownership even when a retained document loses its default view.
   * @param {Document} document Managed window document.
   * @param {AbortSignal} signal Managed window lifetime.
   * @returns {void}
   */
  _registerWindowDocument(document, signal) {
    this._document_signals.set(document, signal);
  }

  /**
   * Gets the managed lifetime of a live or retired document.
   * @param {Document} document Document to look up.
   * @returns {AbortSignal|undefined} Lifetime for a managed document.
   */
  _getWindowDocumentSignal(document) {
    return this._document_signals.get(document);
  }

  /**
   * Opens a new window with the specified file.
   * @param {string} file - The path to the HTML file to open in the new window.
   * @returns {number} The identifier (wid) of the newly opened window.
   */
  openWindow(file) {
    if(!this.jsl.inter.env.pathIsAbsolute(file)) {
      file = this.jsl.app_path + '/html/' + file;
    }

    if(!this.jsl.inter.env.checkFile(file)) {
      this.jsl.inter.env.error('@openWindow: ' + this.jsl.inter.lang.string(199));
    }

    var wid = this.jsl.inter.env.allocateWindowId?.() ?? ++this._wid;
    this.open_windows[wid] = new PRDC_JSLAB_WINDOW(this.jsl, wid);
    this.open_windows[wid].open(file);
    this._setActiveWindow(wid);
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
    return wid;
  }

  /**
   * Opens a project folder or .tex file in the LaTeX Editor.
   * @param {string} [file] Project path, relative to the working directory or absolute.
   * @param {string} [main] Main .tex file when opening a project folder.
   * @returns {Promise<boolean>} Whether the host opened the editor.
   */
  editLatex(file, main) {
    return this.jsl.inter.env.editLatex(file, main);
  }

  /**
   * Opens the developer tools for a specified window by ID if it exists.
   * @param {string} wid - The window ID.
   * @returns {boolean} True if the developer tools were opened; otherwise, false.
   */
  openWindowDevTools(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].openDevTools();
    } else {
      return false;
    }
  }

  /**
   * Returns media source id for a specified window in the renderer process.
   * @param {string} wid - The window ID.
   * @returns {String|boolean} Media source id if there is window; otherwise, false.
   */
  getWindowMediaSourceId(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].getMediaSourceId();
    } else {
      return false;
    }
  }

  /**
   * Starts video recording of the window.
   * @param {string} wid - The window ID.
   * @param {Object} [opts] Recording options.
   * @returns {Promise<MediaRecorder|false>|false} Recorder or false if the window is unavailable or startup is cancelled.
   */
  startWindowVideoRecording(wid, opts) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].startVideoRecording(opts);
    } else {
      return false;
    }
  }

  /**
   * Closes the specified window.
   * @param {number} wid - Identifier for the window to close.
   * @returns {void}
   */
  closeWindows(wid) {
    this.jsl.inter.env.closeWindow(wid);
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Closes the specified window.
   * @param {number} wid - Identifier for the window to close.
   * @returns {*}
   */
  closeWindow(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].close();
    } else {
      return false;
    }
  }

  /**
   * Closes every window from the current snapshot before surfacing close errors.
   * @returns {boolean} Whether the close pass finished.
   */
  _closeAllWindows() {
    const windows = Object.entries(this.open_windows).map(([id, win]) => [id, win._lifecycle_token || win]);
    const errors = [];
    for(const [id, token] of windows) {
      const current = this.open_windows[id];
      if(!current || (current._lifecycle_token || current) !== token) continue;
      try {
        this.jsl.inter.env.closeWindow(id);
      } catch(error) {
        errors.push(error);
      }
    }
    if(errors.length === 1) throw errors[0];
    if(errors.length) throw new AggregateError(errors);
    return true;
  }

  /**
   * Checks whether asynchronous work still owns the window's registry entry.
   * @param {number|string} wid Window identifier.
   * @param {*} win
   * @returns {*}
   */
  _isWindowCurrent(wid, win) {
    const current = this.open_windows[wid];
    return !!current && !!win && (current._lifecycle_token || current) === (win._lifecycle_token || win);
  }

  /**
   * Reports if the original window closed during initialization.
   * @param {number|string} wid Window identifier.
   * @param {*} win
   * @returns {void}
   */
  _requireCurrentWindow(wid, win) {
    if(!this._isWindowCurrent(wid, win)) throw new Error(this.jsl.inter.lang.string(785));
  }

  /**
   * Retrieves the window object with the specified ID.
   * @param {number} wid - The ID of the window.
   * @returns {Object|boolean} - The window object if found, otherwise false.
   */
  getWindow(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid];
    } else {
      return false;
    }
  }

  /**
   * Retrieves current active window object.
   * @returns {Object|boolean} - The window object if found, otherwise false.
   */
  getCurrentWindow() {
    if(this.open_windows.hasOwnProperty(this.active_window)) {
      return this.open_windows[this.active_window];
    } else {
      return false;
    }
  }

  /**
   * Retrieves current active window object.
   * @returns {Object|boolean} - The window object if found, otherwise false.
   */
  gcw() {
    return this.getCurrentWindow();
  }

  /**
   * Shows the specified window.
   * @param {number} wid - The ID of the window to show.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid, otherwise the result of the show() method.
   */
  showWindow(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].show();
    } else {
      return false;
    }
  }

  /**
   * Hides the specified window.
   * @param {number} wid - The ID of the window to hide.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid, otherwise the result of the hide() method.
   */
  hideWindow(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].hide();
    } else {
      return false;
    }
  }

  /**
   * Brings the specified window to the foreground.
   * @param {number} wid - The ID of the window to focus.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  focusWindow(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].focus();
    } else {
      return false;
    }
  }

  /**
   * Minimizes the specified window.
   * @param {number} wid - The ID of the window to minimize.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid, otherwise the result of the minimize() method.
   */
  minimizeWindow(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].minimize();
    } else {
      return false;
    }
  }

  /**
   * Centers the specified window on the screen.
   * @param {number} wid - The ID of the window to center.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid, otherwise the result of the center() method.
   */
  centerWindow(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].center();
    } else {
      return false;
    }
  }

  /**
   * Moves the specified window to the top of the window stack.
   * @param {number} wid - The ID of the window to move to the top.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid, otherwise the result of the moveTop() method.
   */
  moveTopWindow(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].moveTop();
    } else {
      return false;
    }
  }

  /**
   * Sets the size of the specified window.
   * @param {number} wid - The ID of the window.
   * @param {number} width - The new width of the window.
   * @param {number} height - The new height of the window.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  setWindowSize(wid, width, height) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].setSize(width, height);
    } else {
      return false;
    }
  }

  /**
   * Sets the position of the specified window.
   * @param {number} wid - The ID of the window.
   * @param {number} left - The new left position of the window.
   * @param {number} top - The new top position of the window.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  setWindowPos(wid, left, top) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].setPos(left, top);
    } else {
      return false;
    }
  }

  /**
   * Sets the resizable state of the specified window.
   * @param {number} wid - The ID of the window.
   * @param {boolean} state - Whether the window should be resizable.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid, otherwise the result of the setResizable() method.
   */
  setWindowResizable(wid, state) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].setResizable(state);
    } else {
      return false;
    }
  }

  /**
   * Sets the movable state of the specified window.
   * @param {number} wid - The ID of the window.
   * @param {boolean} state - Whether the window should be movable.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid, otherwise the result of the setMovable() method.
   */
  setWindowMovable(wid, state) {
    if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].setMovable(state);
    } else {
      return false;
    }
  }

  /**
   * Sets the aspect ratio of the specified window.
   * @param {number} wid - The ID of the window.
   * @param {number} aspect_ratio - The desired aspect ratio of the window.
   * @returns {boolean|undefined} - Returns false if the window ID is invalid, otherwise the result of the setAspectRatio() method.
   */
  setWindowAspectRatio(wid, aspect_ratio) {
    if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].setAspectRatio(aspect_ratio);
    } else {
      return false;
    }
  }

  /**
   * Sets the opacity of the specified window.
   * @param {number} wid - The ID of the window.
   * @param {number} opacity - The desired opacity level (0 to 1).
   * @returns {boolean|undefined} - Returns false if the window ID is invalid, otherwise the result of the setOpacity() method.
   */
  setWindowOpacity(wid, opacity) {
    if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].setOpacity(opacity);
    } else {
      return false;
    }
  }

  /**
   * Sets the fullscreen state of the specified window.
   * @param {number} wid - The ID of the window.
   * @param {number} state - The fullscreen state
   * @returns {boolean|undefined} - Returns false if the window ID is invalid, otherwise the result of the setFullscreen() method.
   */
  setWindowFullscreen(wid, state) {
    if(this.jsl.inter.windows.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].setFullscreen(state);
    } else {
      return false;
    }
  }

  /**
   * Sets the position of the specified window.
   * @param {number} wid - The ID of the window.
   * @param {number} left - The new left position of the window.
   * @param {number} top - The new top position of the window.
   * @param {*} title
   * @returns {boolean|undefined} - Returns false if the window ID is invalid.
   */
  setWindowTitle(wid, title) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].setTitle(title);
    } else {
      return false;
    }
  }

  /**
   * Retrieves the size of the specified window.
   * @param {number} wid - The ID of the window.
   * @returns {Array|boolean} - An array [width, height] if the window exists, otherwise false.
   */
  getWindowSize(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].getSize();
    } else {
      return false;
    }
  }

  /**
   * Retrieves the position of the specified window.
   * @param {number} wid - The ID of the window.
   * @returns {Array|boolean} - An array [left, top] if the window exists, otherwise false.
   */
  getWindowPos(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].getPos();
    } else {
      return false;
    }
  }

  /**
   * Prints window to PDF format.
   * @param {string} wid - The window ID.
   * @param {Object} options - Options for printing
   * @returns {Buffer} Generated PDF data.
   */
  printWindowToPdf(wid, options) {
    if(this.open_windows.hasOwnProperty(wid)) {
      return this.open_windows[wid].printToPdf(options);
    } else {
      return false;
    }
  }

  /**
   * Opens window with documentation
   * @param {string} query
   * @returns {Promise<void>}
   */
  async openDocumentation(query) {
    var wid = this.openWindow('../docs/documentation.html');
    const win = await this._prepareWindow(wid);
    this._requireCurrentWindow(wid, win);
    const context = win.context;
    if(query) {
      context.location.hash = encodeURI(query);
    }
    await win.setTitle(this.jsl.inter.lang.currentString(533));
  }

  /**
   * Opens window with documentation
   * @param {string} query
   * @returns {Promise<void>}
   */
  async openDoc(query) {
    await this.openDocumentation(query);
  }

  /**
   * Opens window with discourse
   * @returns {Promise<void>}
   */
  async openDiscourse() {
    await this._openWebpage('https://discourse.jsl.pr-dc.com/', 534);
  }

  /**
   * Opens window with webpage
   * @param {String} [url] - URL of webpage.
   * @returns {Promise<Object>} A promise that resolves to the window context.
   */
  async openWebpage(url) {
    return this._openWebpage(url);
  }

  /**
   * Navigates a managed blank window while it still owns its context.
   * @param {string} url Webpage URL.
   * @param {number} [title_id] Optional translation for the window title before navigation.
   * @returns {Promise<Object>} Navigated window context.
   */
  async _openWebpage(url, title_id) {
    const win = await this._openBlankWindow();
    this._requireCurrentWindow(win.wid, win);
    if(title_id !== undefined) {
      await win.setTitle(this.jsl.inter.lang.currentString(title_id));
      this._requireCurrentWindow(win.wid, win);
    }
    const context = win.context;
    context.location.href = url;
    return context;
  }

  /**
   * Opens a new 3D window and imports specified modules.
   * @param {Array<Object>} [imports=[]] - An array of import objects specifying modules to import.
   * @returns {Promise<Object>} A promise that resolves to the window object once imports are ready.
   */
  async openWindow3D(imports = []) {
    var obj = this;
    const requests = [{import: '*', as: 'THREE', from: 'three'}, ...imports].map(({ import: imported, as, from }) => {
      if(imported === '*') {
        if(!as) {
          this.jsl.inter.env.error('@openWindow3D: ' + this.jsl.inter.lang.string(200) + from + '.');
        }
        return { from, namespace: as };
      }
      return { from, names: Array.isArray(imported) ? imported : [imported] };
    });

    var wid = this.openWindow('three.html');
    const win = await this._prepareWindow(wid);
    this._requireCurrentWindow(wid, win);
    const context = win.context;
    let script;
    let failed = false;
    try {
      script = context.document.createElement('script');
      script.type = 'module';
      script.textContent = `try {
        const requests = ${JSON.stringify(requests)};
        const missing_export = ${JSON.stringify(this.jsl.inter.lang.string(805))};
        const groups = await Promise.all(requests.map(async ({ from, namespace, names }) => {
          const module = await import(from);
          if(namespace) return [[namespace, module]];
          return names.map(name => {
            if(!Object.hasOwn(module, name)) {
              throw new SyntaxError(missing_export + ' ' + from + ' → ' + name);
            }
            return [name, module[name]];
          });
        }));
        for(const [name, value] of groups.flat()) window[name] = value;
        window.imports_ready = true;
      } catch(error) {
        window.imports_ready = String(error?.message || error);
      }`;
      context.imports_ready = false;
      script.onerror = () => { failed = true; };
      context.document.body.appendChild(script);
      await this._waitForWindowCondition(wid, () => {
        const result = context.imports_ready;
        if(typeof result === 'string') throw new Error(this.jsl.inter.lang.string(787) + ' ' + result);
        if(failed) throw new Error(this.jsl.inter.lang.string(787));
        return result === true;
      });
    } catch(error) {
      await this._closeFailedWindow(wid, win, error);
      throw error;
    } finally {
      if(script && this._isWindowCurrent(wid, win)) script.onerror = null;
    }
    this._requireCurrentWindow(wid, win);
    const env = this.jsl.inter.env;
    const isCurrent = () => this._isWindowCurrent(wid, win);
    const fileSignal = () => {
      const window_signal = win._closedSignal();
      const workspace_signal = obj.jsl.inter.execution?.signal?.();
      return workspace_signal ? AbortSignal.any([workspace_signal, window_signal]) : window_signal;
    };
    const waitForFile = async (signal, start) => {
      if(signal.aborted || !isCurrent()) return false;
      try {
        return await obj.jsl.awaitResource(PRDC_JSLAB_EXECUTION.waitForOperation(
          start(), signal, obj.jsl._Promise || Promise));
      } catch(error) {
        if(!signal.aborted && isCurrent()) throw error;
        return false;
      }
    };
    const saveScene = async function(file_path, scene) {
      if(!isCurrent()) return false;
      const signal = fileSignal();
      if(signal.aborted) return false;
      if(scene === undefined) scene = context.scene;
      if(!scene) {
        return;
      }
      var save_target = file_path;
      if(!save_target) {
        var options = {
          title: obj.jsl.inter.lang.currentString(144),
          defaultPath: 'window-3d.json',
          buttonLabel: obj.jsl.inter.lang.currentString(144),
          filters: [
            {name: 'json', extensions: ['json']},
          ]
        };
        if(typeof env.showSaveDialog == 'function') {
          save_target = await waitForFile(signal, () => env.showSaveDialog(options, signal));
          if(signal.aborted || !isCurrent()) return false;
          if(save_target && save_target.canceled) {
            return;
          }
        }
        if(!save_target && typeof env.showSaveDialogSync === 'function') {
          save_target = env.showSaveDialogSync(options);
        }
        if(!save_target) {
          return;
        }
        file_path = typeof save_target == 'object' ? save_target.filePath : save_target;
      }
      if(signal.aborted || !isCurrent()) return false;
      var scene_json = scene.toJSON();
      var scene_data = JSON.stringify(scene_json);
      if(signal.aborted || !isCurrent()) return false;
      if(typeof env.saveLocalFile == 'function' &&
          save_target && typeof save_target == 'object') {
        await waitForFile(signal, () => env.saveLocalFile(save_target, scene_data, {
          mimeType: 'application/json;charset=utf-8',
          filePath: file_path
        }, signal));
        if(signal.aborted || !isCurrent()) return false;
        return;
      }
      env.writeFileSync(file_path, scene_data);
    };

    const loadScene = async function(file_path) {
      if(!isCurrent()) return false;
      const signal = fileSignal();
      if(signal.aborted) return false;
      if(!file_path) {
        var options = {
          title: obj.jsl.inter.lang.currentString(247),
          buttonLabel: obj.jsl.inter.lang.currentString(231)
        };
        const selection = typeof env.showOpenDialog == 'function'
          ? await waitForFile(signal, () => env.showOpenDialog(options, signal))
          : env.showOpenDialogSync(options);
        if(signal.aborted || !isCurrent() || selection?.canceled) return false;
        file_path = (selection?.filePaths || selection)?.[0];
        if(!file_path) return false;
      }
      if(!env.pathIsAbsolute(file_path)) file_path = env.pathJoin(obj.jsl.current_path, file_path);
      if(!env.checkFile(file_path)) {
        obj.jsl.inter.env.error('@openWindow3D.fromJSON: ' + obj.jsl.inter.lang.string(248));
        return false;
      }
      var data = JSON.parse(env.readFileSync(file_path, 'utf8'));

      if(signal.aborted || !isCurrent()) return false;
      const loader = new context.THREE.ObjectLoader();
      return loader.parse(data);
    };
    if(env._setRemoteMethod) {
      env._setRemoteMethod(context, 'sceneToJSON', saveScene);
      env._setRemoteMethod(context, 'sceneFromJSON', loadScene);
    } else {
      context.sceneToJSON = saveScene;
      context.sceneFromJSON = loadScene;
    }
    return context;
  }

  /**
   * Opens a Plotly.js window and initializes the plot container.
   * @returns {Promise<Window>} The window object where Plotly.js is loaded and the plot container is available.
   */
  async openPlotlyjs() {
    const win = await this._openPlotlyWindow();
    this._requireCurrentWindow(win.wid, win);
    return win.context;
  }

  /**
   * Opens a Plotly window and returns the owner of its prepared context.
   * @param {boolean} [allow_closed=false] Whether closing during setup may return false.
   * @returns {Promise<PRDC_JSLAB_WINDOW|false>} Window with a ready Plotly container or false on an allowed close.
   */
  async _openPlotlyWindow(allow_closed = false) {
    var wid = this.openWindow('plotlyjs.html');
    const win = await this._prepareWindow(wid, 'Plotly', allow_closed);
    if(allow_closed && !this._isWindowCurrent(wid, win)) return false;
    this._requireCurrentWindow(wid, win);
    const context = win.context;
    context.plot_cont = context.document.getElementById('plot-cont');
    context.plot_cont.style = 'position: absolute;top:0;left:0;right:0;bottom:0;';
    return win;
  }

  /**
   * Opens a window with canvas and D3 and initializes the canvas element.
   * @returns {Promise<Window>} The window object where D3 is loaded and the canvas element is available.
   */
  async openCanvas() {
    return this._prepareCanvas(this.openWindow('d3.html'));
  }

  /**
   * Waits for the canvas and SVG controls in a D3 window.
   * @param {number} wid Window identifier.
   * @param {boolean} [allow_closed=false] Whether closing during setup may return false.
   * @returns {Promise<Object|false>} Window context with canvas and SVG controls or false on an allowed close.
   */
  async _prepareCanvas(wid, allow_closed = false) {
    const win = await this._prepareWindow(wid, 'd3', allow_closed);
    if(allow_closed && !this._isWindowCurrent(wid, win)) return false;
    this._requireCurrentWindow(wid, win);
    const context = win.context;
    context.svg = context.document.getElementById('d3-svg');
    context.canvas = context.document.getElementById('d3-canvas');
    context.svg.style = 'position: absolute;top:0;left:0;right:0;bottom:0;';
    context.canvas.style = 'position: absolute;top:0;left:0;right:0;bottom:0;';
    return context;
  }

  /**
   * Waits for a newly opened document and closes its window if initialization fails.
   * @param {number} wid Window identifier.
   * @param {string} [library] Renderer library to wait for after the document loads.
   * @param {boolean} [allow_closed=false] Whether closing during setup may return false.
   * @returns {Promise<PRDC_JSLAB_WINDOW|false>} Window ready for renderer setup or false on an allowed close.
   */
  async _prepareWindow(wid, library, allow_closed = false) {
    const win = this.open_windows[wid];
    try {
      this._requireCurrentWindow(wid, win);
      await this._waitForWindowResource(win, () => win.ready);
      this._requireCurrentWindow(wid, win);
      if(library) {
        const context = win.context;
        await this._waitForWindowCondition(wid, () => !!context[library]);
        this._requireCurrentWindow(wid, win);
        context.imports_ready = true;
      }
      return win;
    } catch(error) {
      if(error?.name !== 'JslabInterrupted' && !this._isWindowCurrent(wid, win)) {
        // Host cleanup can retire the window before the readiness rejection reaches this wait.
        if(win?._close_error) throw win._close_error;
        if(allow_closed) return false;
      }
      await this._closeFailedWindow(wid, win, error);
      throw error;
    }
  }

  /**
   * Closes an unfinished window only if it still owns its registry entry.
   * @param {number} wid Window identifier.
   * @param {PRDC_JSLAB_WINDOW} win Window whose initialization failed.
   * @param {Error} error Original initialization failure.
   * @returns {Promise<void>} Cleanup completion.
   */
  async _closeFailedWindow(wid, win, error) {
    if(!this._isWindowCurrent(wid, win)) return;
    try {
      await this.closeWindow(wid);
    } catch(close_error) {
      throw new AggregateError([error, close_error], 'Window initialization and cleanup failed.');
    }
  }

  /**
   * Waits for a window-owned dependency with a deadline and one untracked timer.
   * @param {number} wid Window identifier.
   * @param {Function} condition Readiness check.
   * @param {number} [timeout_ms=15000] Maximum wait in milliseconds.
   * @returns {Promise<void>}
   */
  async _waitForWindowCondition(wid, condition, timeout_ms = 15000) {
    const win = this.open_windows[wid];
    const signal = win?._closedSignal?.();
    const current = () => this._isWindowCurrent(wid, win);
    const deadline = Date.now() + timeout_ms;
    let timer, reject_wait, unregister;
    const stop = () => {
      if(timer !== undefined) {
        this.jsl._clearTimeout(timer);
        timer = undefined;
      }
      signal?.removeEventListener('abort', cancel);
      unregister?.();
      unregister = undefined;
    };
    const closed = () => new Error(this.jsl.inter.lang.string(785));
    const cancel = () => {
      stop();
      reject_wait(closed());
    };
    const pending = new (this.jsl._Promise || Promise)((resolve, reject) => {
      reject_wait = reject;
      const check = () => {
        try {
          if(!current()) throw closed();
          if(condition()) {
            resolve();
            return;
          }
          const remaining = deadline - Date.now();
          if(remaining <= 0) throw new Error(this.jsl.inter.lang.string(787));
          timer = this.jsl._setTimeout(check, Math.min(remaining, 25));
        } catch(error) {
          reject(error);
        }
      };
      check();
    });
    if(timer !== undefined) {
      unregister = this.jsl.addForCleanup(win, cancel);
      if(signal?.aborted) cancel();
      else signal?.addEventListener('abort', cancel, { once: true });
    }
    try {
      await this.jsl.awaitResource(pending);
      if(!current()) throw closed();
    } finally {
      stop();
    }
  }

  /**
   * Waits for a resource until it settles, its window or workspace retires, or its deadline expires.
   * @param {Object} win Window that owns the resource.
   * @param {Function} start Starts the asynchronous operation.
   * @param {number} [timeout_ms] Maximum wait in milliseconds when specified.
   * @returns {Promise<*>} Resource result.
   */
  async _waitForWindowResource(win, start, timeout_ms) {
    const NativePromise = this.jsl._Promise || Promise;
    const window_signal = win._closedSignal();
    const workspace = this.jsl.inter.execution?.signal();
    const signal = workspace ? AbortSignal.any([window_signal, workspace]) : window_signal;
    const lang = this.jsl.inter.lang;
    const cancellationError = () => workspace?.aborted
      ? Object.assign(new Error('Execution interrupted.'), { name: 'JslabInterrupted' })
      : new Error(lang.string(785));
    let timer, abort;
    const pending = new NativePromise((resolve, reject) => {
      abort = () => reject(cancellationError());
      if(signal.aborted) {
        abort();
        return;
      }
      signal.addEventListener('abort', abort, { once: true });
      if(timeout_ms !== undefined) {
        timer = this.jsl._setTimeout(() => reject(new Error(lang.string(787))), timeout_ms);
      }
      NativePromise.resolve(start()).then(resolve, reject);
    });
    try {
      const result = await this.jsl.awaitResource(pending);
      if(signal.aborted) throw cancellationError();
      return result;
    } finally {
      signal.removeEventListener('abort', abort);
      if(timer !== undefined) this.jsl._clearTimeout(timer);
    }
  }

  /**
   * Opens a new blank window.
   * @returns {Promise<Object>} A promise that resolves to the window object once it is ready.
   */
  async openWindowBlank() {
    const win = await this._openBlankWindow();
    this._requireCurrentWindow(win.wid, win);
    return win.context;
  }

  /**
   * Prepares a blank document and keeps its window owner available for further setup.
   * @returns {Promise<PRDC_JSLAB_WINDOW>} Window with a prepared blank document.
   */
  async _openBlankWindow() {
    var wid = this.openWindow('blank.html');
    const win = await this._prepareWindow(wid);
    this._requireCurrentWindow(wid, win);
    const context = win.context;
    context.document.custom_style = context.document.getElementById('custom-style');
    return win;
  }

  /**
   * Renders a Mermaid diagram in a new window.
   * @param {string} graph_definition - The Mermaid graph definition.
   * @returns {Promise<Object>} A promise that resolves to the window context once the graph is rendered.
   */
  async showMermaidGraph(graph_definition) {
    var obj = this;
    var wid = this.openWindow('mermaid_graph.html');
    const win = await this._prepareWindow(wid);
    this._requireCurrentWindow(wid, win);
    const context = win.context;
    context.document.custom_style = context.document.getElementById('custom-style');
    var graph = context.document.getElementById('graph');
    try {
      if(!graph) throw new Error(this.jsl.inter.lang.string(787));
      await this._waitForWindowCondition(wid, () => !!graph.svg_viewer);
    } catch(error) {
      await this._closeFailedWindow(wid, win, error);
      throw error;
    }
    this._requireCurrentWindow(wid, win);
    let render_id = 0;
    const showGraph = async function(graph_definition) {
      if(!obj._isWindowCurrent(wid, win)) return;
      const request = ++render_id;
      const workspace = obj.jsl.inter.execution?.signal();
      const isCurrent = () => !workspace?.aborted && request === render_id && obj._isWindowCurrent(wid, win);
      // Let newer updates from the same turn supersede this request before parsing.
      await (obj.jsl._Promise || Promise).resolve();
      if(!isCurrent()) return;
      try {
        await obj._waitForWindowResource(win, async () => {
          const parsed = await context.mermaid.parse(graph_definition);
          if(!parsed || !isCurrent()) return;
          const { svg } = await context.mermaid.render('jslab-mermaid-' + request, graph_definition);
          if(!isCurrent()) return;
          graph.innerHTML = svg;
          graph.svg_viewer.attach();
          graph.style.display = 'block';
        });
      } catch(err) {
        if(isCurrent()) obj.jsl.inter.error('@showGraph: ' + err);
      }
    };
    const env = this.jsl.inter.env;
    if(env?._setRemoteMethod) env._setRemoteMethod(context, 'showGraph', showGraph);
    else context.showGraph = showGraph;
    await showGraph(graph_definition);
    this._requireCurrentWindow(wid, win);
    return context;
  }

  /**
   * Sets the specified window as the active window.
   * @param {number} wid - The identifier of the window to set as active.
   * @returns {void}
   */
  _setActiveWindow(wid) {
    if(this.open_windows.hasOwnProperty(wid)) {
      this.active_window = wid;
    } else {
      this.active_window = -1;
    }
  }

  /**
   * Updates the language of the text elements within all open windows.
   * @returns {void}
   */
  _updateLanguage() {
    Object.values(this.open_windows).forEach(function(win) {
      win._updateLanguage(false);
    });
  }

  /**
   * Closes a window identified by the given ID and updates the active window if necessary.
   * @param {number} wid - The identifier of the window to close.
   * @param {Error} [error] Failure to report when closing during startup.
   * @returns {void}
   */
  _closedWindow(wid, error) {
    if(this.open_windows.hasOwnProperty(wid)) {
      const win = this.open_windows[wid];
      delete this.open_windows[wid];
      if(this.active_window == wid) {
        this._setActiveWindow(Object.keys(this.open_windows).at(-1) ?? -1);
      }
      win._rejectClosed?.(error);
      const cleanup = win.onClosed();
      PRDC_JSLAB_EXECUTION.observeCallbackResult(cleanup, this.jsl._Promise || Promise,
        error => this.jsl.inter.env.error(String(error), false));
    }
  }
}

exports.PRDC_JSLAB_LIB_WINDOWS = PRDC_JSLAB_LIB_WINDOWS;

/**
 * Class for JSLAB window.
 */
class PRDC_JSLAB_WINDOW {

  #jsl;

  /**
   * Initializes a new instance of the JSLAB window.
   * @param {Object} jsl - Reference to the main JSLAB object.
   * @param {number} wid - Identifier for the window.
   */
  constructor(jsl, wid) {
    var obj = this;

    this.#jsl = jsl;
    this.wid = wid;
    this._lifecycle_token = Symbol();
    this._close_controller = new AbortController();

    this.context;
    this.dom;

    this.opened = false;
    this.ready = new (this.#jsl._Promise || Promise)((resolve, reject) => {
      obj._readyResolve = resolve;
      obj._readyReject = reject;
    });
    // An open window need not have a caller waiting on readiness.
    this.ready.catch(() => {});

    this.onClosed = function() {};
  }

  /**
   * Opens the window with the specified file or url.
   * @param {string} file - The path to the HTML file or url to open in the window.
   * @returns {Promise<void>} A promise that resolves when the window is opened and ready.
   */
  async open(file) {
    if(!this.opened) {
      var obj = this;
      this.opened = true;
      try {
        const [context, ready] = this.#jsl.inter.env.openWindow(this.wid, file);
        this.context = context;
        const getWindow = function() {
          return obj;
        };
        const env = this.#jsl.inter.env;
        if(env._setRemoteMethod) env._setRemoteMethod(context, 'getWindow', getWindow);
        else context.getWindow = getWindow;
        const loaded = await (this.#jsl._Promise || Promise).race([ready, this.ready]);
        if(loaded === null) throw new Error(this.#jsl.inter.lang.string(785));
        if(this.#isCurrent()) {
          this.dom = this.context.document;
          this.#jsl.inter.windows._registerWindowDocument(this.dom, this._closedSignal());
          this._onReady();
        } else {
          this._rejectClosed();
        }
      } catch(error) {
        this._readyReject(error);
        if(!this.#isCurrent()) return;
        this._close_error ??= error;
        const { env, windows } = this.#jsl.inter;
        try {
          try {
            env.closeWindow(this.wid);
          } finally {
            if(this.#isCurrent()) windows._closedWindow(this.wid, error);
          }
        } catch(cleanup_error) {
          env.error(String(cleanup_error), false);
        }
      }
    }
  }

  /**
   * Rejects readiness when the host closes a window before initialization.
   * @param {Error} [error] Failure that prevented the window from initializing.
   * @returns {void}
   */
  _rejectClosed(error) {
    if(error) this._close_error ??= error;
    this._readyReject(error ?? new Error(this.#jsl.inter.lang.string(785)));
    this._close_controller.abort();
  }

  /**
   * Returns the native signal for work that must stop when this window closes.
   * @returns {AbortSignal} Lifetime of this window.
   */
  _closedSignal() {
    return this._close_controller.signal;
  }

  /**
   * Checks ownership even when the registry entry is wrapped by an internal module view.
   * @returns {boolean}
   */
  #isCurrent() {
    return this.#jsl.inter.windows.open_windows[this.wid]?._lifecycle_token === this._lifecycle_token;
  }

  /**
   * Dispatches a native or browser window operation after readiness and ownership checks.
   * @param {string} method
   * @param {...*} args
   * @returns {Promise<*>}
   */
  async #runWhenReady(method, ...args) {
    await this.#jsl.awaitResource(this.ready);
    if(!this.#isCurrent()) return false;
    const NativePromise = this.#jsl._Promise || Promise;
    try {
      const result = this.#jsl.inter.env[method](this.wid, ...args);
      const completion = PRDC_JSLAB_EXECUTION.callbackCompletion(result, NativePromise);
      if(!completion) return result;
      const value = await PRDC_JSLAB_EXECUTION.waitForOperation(completion, this._closedSignal(), NativePromise);
      return this.#isCurrent() ? value : false;
    } catch(error) {
      if(!this.#isCurrent()) return false;
      throw error;
    }
  }

  /**
   * Shows the window.
   * @returns {Promise<boolean|undefined>} - Resolves to `true` if the window was shown successfully, or `false` if the window ID is invalid.
   */
  show() {
    return this.#runWhenReady('showWindow');
  }

  /**
   * Hides the window.
   * @returns {Promise<boolean|undefined>} - Resolves to `true` if the window was hidden successfully, or `false` if the window ID is invalid.
   */
  hide() {
    return this.#runWhenReady('hideWindow');
  }

  /**
   * Brings focus to the window.
   * @returns {Promise} - Resolves when the window size is focused.
   */
  focus() {
    return this.#runWhenReady('focusWindow');
  }

  /**
   * Minimizes the window.
   * @returns {Promise<boolean|undefined>} - Resolves to `true` if the window was minimized successfully, or `false` if the window ID is invalid.
   */
  minimize() {
    return this.#runWhenReady('minimizeWindow');
  }

  /**
   * Centers the window on the screen.
   * @returns {Promise<boolean|undefined>} - Resolves to `true` if the window was centered successfully, or `false` if the window ID is invalid.
   */
  center() {
    return this.#runWhenReady('centerWindow');
  }

  /**
   * Moves the window to the top of the window stack.
   * @returns {Promise<boolean|undefined>} - Resolves to `true` if the window was moved to the top successfully, or `false` if the window ID is invalid.
   */
  moveTop() {
    return this.#runWhenReady('moveTopWindow');
  }

  /**
   * Sets the size of the current window.
   * @param {number} width - The desired width of the window.
   * @param {number} height - The desired height of the window.
   * @returns {Promise} - Resolves when the window size is set.
   */
  setSize(width, height) {
    return this.#runWhenReady('setWindowSize', width, height);
  }

  /**
   * Sets the position of the current window.
   * @param {number} left - The desired left position of the window.
   * @param {number} top - The desired top position of the window.
   * @returns {Promise} - Resolves when the window position is set.
   */
  setPos(left, top) {
    return this.#runWhenReady('setWindowPos', left, top);
  }

  /**
   * Sets the resizable state of the window.
   * @param {boolean} state - Whether the window should be resizable (`true`) or not (`false`).
   * @returns {Promise<boolean|undefined>} - Resolves to `true` if the resizable state was set successfully, or `false` if the window ID is invalid.
   */
  setResizable(state) {
    return this.#runWhenReady('setWindowResizable', state);
  }

  /**
   * Sets the movable state of the window.
   * @param {boolean} state - Whether the window should be movable (`true`) or not (`false`).
   * @returns {Promise<boolean|undefined>} - Resolves to `true` if the movable state was set successfully, or `false` if the window ID is invalid.
   */
  setMovable(state) {
    return this.#runWhenReady('setWindowMovable', state);
  }

  /**
   * Sets the aspect ratio of the window.
   * @param {number} aspect_ratio - The desired aspect ratio (width divided by height) for the window.
   * @returns {Promise<boolean|undefined>} - Resolves to `true` if the aspect ratio was set successfully, or `false` if the window ID is invalid.
   */
  setAspectRatio(aspect_ratio) {
    return this.#runWhenReady('setWindowAspectRatio', aspect_ratio);
  }

  /**
   * Sets the opacity of the window.
   * @param {number} opacity - The desired opacity level of the window (ranging from `0` for fully transparent to `1` for fully opaque).
   * @returns {Promise<boolean|undefined>} - Resolves to `true` if the opacity was set successfully, or `false` if the window ID is invalid.
   */
  setOpacity(opacity) {
    return this.#runWhenReady('setWindowOpacity', opacity);
  }

  /**
   * Sets the fullscreen state of the window.
   * @param {number} state - State of fullscreen
   * @returns {Promise<boolean|undefined>} - Resolves to `true` if the fullscreen was set successfully, or `false` if the window ID is invalid.
   */
  setFullscreen(state) {
    return this.#runWhenReady('setWindowFullscreen', state);
  }

  /**
   * Sets the title of the current window.
   * @param {string} title - The new title for the window.
   * @returns {Promise<*>} A promise that resolves when the title is set.
   */
  setTitle(title) {
    return this.#runWhenReady('setWindowTitle', title);
  }

  /**
   * Prints the current window to PDF.
   * @param {Object} options - Options for printing.
   * @returns {Buffer} Generated PDF data.
   */
  printToPdf(options) {
    return this.#runWhenReady('printWindowToPdf', options);
  }

  /**
   * Retrieves the size of the current window.
   * @returns {Promise<Array>} - Resolves with an array [width, height].
   */
  getSize() {
    return this.#runWhenReady('getWindowSize');
  }

  /**
   * Retrieves the position of the current window.
   * @returns {Promise<Array>} - Resolves with an array [left, top].
   */
  getPos() {
    return this.#runWhenReady('getWindowPos');
  }

  /**
   * Closes the current window.
   * @returns {Promise<boolean>} Whether the window closed.
   */
  async close() {
    if(!this.#isCurrent()) return false;
    const env = this.#jsl.inter.env;
    return env._closeWindowAndWait ? env._closeWindowAndWait(this.wid) : env.closeWindow(this.wid);
  }

  /**
   * Opens the developer tools for the current window asynchronously.
   * @returns {Promise<boolean>} A promise that resolves to true when dev tools are opened.
   */
  openDevTools() {
    return this.#runWhenReady('openWindowDevTools');
  }

  /**
   * Returns media source id for this window.
   * @returns {String|boolean} Media source id if there is window; otherwise, false.
   */
  getMediaSourceId() {
    return this.#runWhenReady('getWindowMediaSourceId');
  }

  /**
   * Starts video recording of this window.
   * @param {Object} [opts] Recording options.
   * @returns {Promise<MediaRecorder|false>} Recorder or false if the window is unavailable or startup is cancelled.
   */
  async startVideoRecording(opts) {
    await this.#jsl.awaitResource(this.ready);
    if(!this.#isCurrent()) return false;
    const source = this.#jsl.inter.env.getWindowMediaSourceId(this.wid);
    return source ? this.#jsl.inter.device.startVideoRecording(source, opts, this._closedSignal()) : false;
  }

  /**
   * Appends a script to the document head of a ready, open window.
   * @param {string} script_path The script's URL.
   * @returns {void}
   */
  addScript(script_path) {
    if(!this.#isCurrent() || !this.dom) return;
    script_path = this.#jsl.inter.env._windowScriptPath?.(script_path) || script_path;
    const script = this.dom.createElement("script");
    script.src = script_path;
    this.dom.head.appendChild(script);
  }

  /**
   * Appends a stylesheet link to the document head of a ready, open window.
   * @param {string} stylesheet_path The stylesheet's URL.
   * @returns {void}
   */
  addLinkStylesheet(stylesheet_path) {
    if(!this.#isCurrent() || !this.dom) return;
    const link = this.dom.createElement("link");
    link.rel = "stylesheet";
    link.href = stylesheet_path;
    this.dom.head.appendChild(link);
  }

  /**
   * Loads the UI script.
   * @returns {void}
   */
  addUI() {
    this.addScript("../js/windows/ui.js");
    this.addLinkStylesheet("../css/ui.css");
  }

  /**
   * Handles actions to perform when the window is ready.
   * @returns {void}
   */
  _onReady() {
    var style = this.dom.createElement('style');
    this.dom.head.appendChild(style);
    this.lang_styles = style.sheet;
    this.lang_styles.insertRule("lang { display: none; }", 0);
    this._updateLanguage();
    this._readyResolve(true);
  }

  /**
   * Updates localized text elements within the DOM.
   * @param {boolean} [flag=true] - Whether to update text content.
   * @returns {void}
   */
  _updateLanguage(flag = true) {
    if(!this.lang_styles || !this.#isCurrent()) return;
    const lang = this.#jsl.inter.lang;
    PRDC_JSLAB_LANGUAGE.updateDocument(lang, this.dom, 'html', flag, true);
    if(this.lang_styles.cssRules.length > 1) {
      this.lang_styles.deleteRule(1);
    }
    this.lang_styles.insertRule('lang.' + lang.lang + ' { display: initial }', 1);
  }
}
