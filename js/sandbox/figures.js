/**
 * @file JSLAB library figures submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

/**
 * Class for JSLAB figures submodule.
 */
class PRDC_JSLAB_LIB_FIGURES {

  /**
   * Initializes a new instance of the figures submodule.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;

    this._fonts_registred = false;
    this._fonts = {};
    this._fid = 0;
    this._pid = 0;
    this._pending_exports = new WeakMap();
    this._export_retired = Symbol();
    this._html_figure_path = this.jsl.app_path + '/html/html_figure.html';
    this._i_html_figure_path = this.jsl.app_path + '/html/i_html_figure.html';
    this._io_html_figure_path = this.jsl.app_path + '/html/io_html_figure.html';

    /**
     * Array of open figures.
     * @type {Array}
     */
    this.open_figures = {};

    /**
     * Current active figure ID.
     * @type {Number}
     */
    this.active_figure = -1;
  }

  /**
   * Opens or focuses a figure, using an available identifier when omitted.
   * @param {number} [fid] Figure identifier.
   * @returns {Number} The identifier of the opened or updated figure.
   */
  figure(fid) {
    if(!(fid >= 0)) {
      this._fid += 1;
      while(Object.hasOwn(this.open_figures, this._fid)) {
        this._fid += 1;
      }
      fid = this._fid;
    }
    if(!Object.hasOwn(this.open_figures, fid)) {
      this.open_figures[fid] = new PRDC_JSLAB_FIGURE(this.jsl, fid);
      this.open_figures[fid].init();
    } else {
      const figure = this.open_figures[fid];
      const generation = this.jsl.inter.execution?.generation;
      const pending = this._pending_focus;
      if(pending?.figure !== figure || pending.generation !== generation ||
          !this._isCurrentFigure(this.active_figure, figure)) {
        const result = PRDC_JSLAB_EXECUTION.callbackCompletion(figure.focus(), this.jsl._Promise || Promise);
        if(result) {
          const request = this._pending_focus = { figure, generation };
          const release = () => {
            if(this._pending_focus === request) this._pending_focus = undefined;
          };
          void result.then(release, error => {
            release();
            return PRDC_JSLAB_EXECUTION.reportCallbackError(this.jsl, error,
              () => this._isCurrentFigure(fid, figure) && this.jsl.inter.execution?.generation === generation);
          });
        }
      }
    }
    this._setActiveFigure(fid);
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
    return fid;
  }

  /**
   * Retrieves the figure object associated with the specified figure ID.
   * @param {string} fid - The identifier of the figure to retrieve.
   * @returns {(Object|boolean)} The figure object if found, otherwise `false`.
   */
  getFigure(fid) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid];
    } else {
      return false;
    }
  }

  /**
   * Retrieves the window of the figure object associated with the specified figure ID.
   * @param {string} fid - The identifier of the figure to retrieve.
   * @returns {(Object|boolean)} The figure object if found, otherwise `false`.
   */
  getFigureWindow(fid) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid].win;
    } else {
      return false;
    }
  }

  /**
   * Retrieves current active figure object.
   * @returns {(Object|boolean)} The figure object if found, otherwise `false`.
   */
  getCurrentFigure() {
    if(this.open_figures.hasOwnProperty(this.active_figure)) {
      return this.open_figures[this.active_figure];
    } else {
      return false;
    }
  }

  /**
   * Retrieves current active figure object.
   * @returns {(Object|boolean)} The figure object if found, otherwise `false`.
   */
  gcf() {
    return this.getCurrentFigure();
  }

  /**
   * Retrieves the plot object for a specified figure ID.
   * @param {string} fid - The identifier of the figure to retrieve the plot for.
   * @returns {(Object|boolean)} The plot object if it exists, otherwise `false`.
   */
  getPlot(fid) {
    if(this.open_figures.hasOwnProperty(fid) && this.open_figures[fid].plot) {
      return this.open_figures[fid].plot;
    } else {
      return false;
    }
  }

  /**
   * Retrieves the plot object for a specified figure ID.
   * @param {string} fid - The identifier of the figure to retrieve the plot for.
   * @returns {(Object|boolean)} The plot object if it exists, otherwise `false`.
   */
  getAxes(fid) {
    return this.getPlot(fid);
  }

  /**
   * Retrieves plot from current active figure object.
   * @returns {(Object|boolean)} The figure object if found, otherwise `false`.
   */
  getCurrentPlot() {
    if(this.open_figures.hasOwnProperty(this.active_figure)) {
      return this.open_figures[this.active_figure].plot;
    } else {
      return false;
    }
  }

  /**
   * Retrieves plot from current active figure object.
   * @returns {(Object|boolean)} The figure object if found, otherwise `false`.
   */
  gcp() {
    return this.getCurrentPlot();
  }

  /**
   * Retrieves plot from current active figure object.
   * @returns {(Object|boolean)} The figure object if found, otherwise `false`.
   */
  getCurrentAxes() {
    return this.getCurrentPlot();
  }

  /**
   * Retrieves plot from current active figure object.
   * @returns {(Object|boolean)} The figure object if found, otherwise `false`.
   */
  gca() {
    return this.getCurrentPlot();
  }

  /**
   * Brings the specified figure to the foreground.
   * @param {number} fid - The ID of the figure to focus.
   * @returns {boolean|undefined} - Returns false if the figure ID is invalid.
   */
  focusFigure(fid) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid].focus();
    } else {
      return false;
    }
  }

  /**
   * Sets the size of a specified figure.
   * @param {number} fid - The ID of the figure.
   * @param {number} width - The new width of the figure.
   * @param {number} height - The new height of the figure.
   * @returns {boolean|undefined} - Returns false if the figure ID is invalid.
   */
  setFigureSize(fid, width, height) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid].setSize(width, height);
    } else {
      return false;
    }
  }

  /**
   * Sets the position of a specified figure.
   * @param {number} fid - The ID of the figure.
   * @param {number} left - The new left position of the figure.
   * @param {number} top - The new top position of the figure.
   * @returns {boolean|undefined} - Returns false if the figure ID is invalid.
   */
  setFigurePos(fid, left, top) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid].setPos(left, top);
    } else {
      return false;
    }
  }

  /**
   * Sets the title of the specified figure.
   * @param {string} fid - The figure ID.
   * @param {string} title - The new title for the figure.
   * @returns {boolean|*} The result of setting the title, or false if the figure does not exist.
   */
  setFigureTitle(fid, title) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid].setTitle(title);
    } else {
      return false;
    }
  }

  /**
   * Retrieves the size of a specified figure.
   * @param {number} fid - The ID of the figure.
   * @returns {Array|boolean} - Returns an array [width, height] or false if the figure ID is invalid.
   */
  getFigureSize(fid) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid].getSize();
    } else {
      return false;
    }
  }

  /**
   * Retrieves the position of a specified figure.
   * @param {number} fid - The ID of the figure.
   * @returns {Array|boolean} - Returns an array [left, top] or false if the figure ID is invalid.
   */
  getFigurePos(fid) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid].getPos();
    } else {
      return false;
    }
  }

  /**
   * Retrieves the media source id of a specified figure.
   * @param {number} fid - The ID of the figure.
   * @returns {String|boolean} - Returns Media soruce id or false if the figure ID is invalid.
   */
  getFigureMediaSourceId(fid) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid].getMediaSourceId();
    } else {
      return false;
    }
  }

  /**
   * Starts video recording of a specified figure.
   * @param {number} fid - The ID of the figure.
   * @param {Object} [opts] Recording options.
   * @returns {Promise<MediaRecorder|false>|false} Recorder startup result, or false if the figure ID is invalid.
   */
  startFigureVideoRecording(fid, opts) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid].startVideoRecording(opts);
    } else {
      return false;
    }
  }

  /**
   * Closes a specified figure.
   * @param {number} fid - The ID of the figure to close.
   * @returns {boolean|undefined} - Returns false if the figure ID is invalid.
   */
  closeFigure(fid) {
    if(this.open_figures.hasOwnProperty(fid)) {
      return this.open_figures[fid].close();
    } else {
      return false;
    }
  }

  /**
   * Closes the current figures and waits for every close before reporting errors.
   * @returns {Promise<Array<boolean>>} Close results in figure order.
   */
  async _closeAllFigures() {
    const NativePromise = this.jsl._Promise || Promise;
    const figures = Object.values(this.open_figures);
    const results = await NativePromise.allSettled(figures.map(async figure => figure.close()));
    const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
    if(errors.length === 1) throw errors[0];
    if(errors.length > 1) throw new AggregateError(errors, errors.map(error => String(error?.message || error)).join('; '));
    return results.map(result => result.value);
  }

  /**
   * Closes a figure or window by its identifier.
   * @param {number|string} id - The identifier of the figure or window to close. Use "all" to close all.
   * @param {string} [type='figure'] - The type of object to close ('figure' or 'window').
   * @returns {*}
   */
  close(id, type = 'figure') {
    var result;
    if(id == "all") {
      this._fid = 0;
      result = this._closeAllFigures();
    } else {
      if(type == 'window') {
        result = this.jsl.inter.env.closeWindow(id);
      } else if(type == 'figure') {
        result = this.closeFigure(id);
      }
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
    return result;
  }

  /**
   * Opens a dialog for saving a figure in various formats.
   * @param {String} fid - The figure identifier.
   * @returns {Promise<void>}
   */
  async saveFigureDialog(fid) {
    const figure = this.open_figures[fid];
    if(!figure) return;
    const plot = figure.plot;
    const viewer = figure.context?.plot;
    const container = viewer?.plot_cont;
    const pending = this._getFigureExports(figure);
    const isCurrent = () => this._isCurrentFigure(fid, figure) &&
      figure.plot === plot && viewer?.plot_cont === container && this._pending_exports.get(figure) === pending;
    var options = {
      title: this.jsl.inter.lang.currentString(143),
      defaultPath: fid + '.svg',
      buttonLabel: this.jsl.inter.lang.currentString(143),
      filters: [
        {name: 'svg', extensions: ['svg']},
        {name: 'pdf', extensions: ['pdf']},
        {name: 'png', extensions: ['png']},
        {name: 'jpg', extensions: ['jpg', 'jpeg']},
        {name: 'webp', extensions: ['webp']},
        {name: 'json', extensions: ['json']},
        {name: 'static html', extensions: ['html']},
        {name: 'interactive html', extensions: ['i.html']},
        {name: 'interactive offline html', extensions: ['io.html']}
      ]
    };
    var figure_target = false;
    if(typeof this.jsl.inter.env.showSaveDialog == 'function') {
      try {
        figure_target = await this._waitForFigureExport(pending, signal => this.jsl.inter.env.showSaveDialog(options, signal));
      } catch(error) {
        if(isCurrent()) throw error;
        return;
      }
      if(figure_target === this._export_retired || !isCurrent() || figure_target?.canceled) {
        return;
      }
    }
    if(!figure_target && typeof this.jsl.inter.env.showSaveDialogSync == 'function') {
      figure_target = this.jsl.inter.env.showSaveDialogSync(options);
    }
    if(figure_target && isCurrent()) {
      await this.saveFigure(fid, figure_target);
    }
  }

  /**
   * Checks that an operation still belongs to the figure that started it.
   * @param {number|string} fid Figure identifier.
   * @param {Object} figure Original figure.
   * @returns {boolean} Whether the original figure is still registered.
   */
  _isCurrentFigure(fid, figure) {
    const current = this.open_figures[fid];
    return !!current && (current._lifecycle_token || current) === (figure._lifecycle_token || figure);
  }

  /**
   * Returns the lifetime of exports owned by the current plot.
   * @param {Object} figure Figure that owns the export.
   * @returns {AbortController} Lifetime of the current plot's exports.
   */
  _getFigureExports(figure) {
    let pending = this._pending_exports.get(figure);
    if(!pending) {
      pending = new AbortController();
      this._pending_exports.set(figure, pending);
    }
    return pending;
  }

  /**
   * Waits for export preparation until it finishes or its figure retires it.
   * @param {AbortController} pending Lifetime of the current plot's exports.
   * @param {Function} start Starts a picker, render or conversion step with the owning signal.
   * @returns {Promise<*>} Step result or the internal retirement marker.
   */
  async _waitForFigureExport(pending, start) {
    const { signal } = pending;
    if(signal.aborted) return this._export_retired;
    const result = await PRDC_JSLAB_EXECUTION.waitForOperation(start(signal), signal, this.jsl._Promise || Promise);
    return signal.aborted ? this._export_retired : result;
  }

  /**
   * Releases export preparation before a plot or figure is retired.
   * @param {Object} figure Figure whose exports are being retired.
   * @returns {void}
   */
  _retireFigureExports(figure) {
    const pending = this._pending_exports.get(figure);
    if(!pending) return;
    this._pending_exports.delete(figure);
    pending.abort();
  }

  /**
   * Releases pending exports during workspace cleanup while leaving figures open.
   * @returns {void}
   */
  _retireAllFigureExports() {
    for(const figure of Object.values(this.open_figures)) this._retireFigureExports(figure);
  }

  /**
   * Saves a figure to a specified path in various formats.
   * @param {String} fid - The figure identifier.
   * @param {string|Object} figure_target Export path or save-dialog target.
   * @param {Array} [size] Optional PDF dimensions as width and height.
   * @returns {Promise<void>}
   */
  async saveFigure(fid, figure_target, size) {
    const figure = this.open_figures[fid];
    const plot = figure?.context?.plot;
    if(!plot || plot.closed || figure_target?.canceled) return;
    const owner = figure.plot;
    const container = plot.plot_cont;
    const pending = this._getFigureExports(figure);
    const isCurrent = () => this._isCurrentFigure(fid, figure) &&
      figure.plot === owner && plot.plot_cont === container && !plot.closed && this._pending_exports.get(figure) === pending;
    var figure_path = typeof figure_target == 'object' && figure_target !== null
      ? figure_target.filePath
      : figure_target;
    if(typeof figure_path !== 'string' || !figure_path) return;
    var pdf_flag = false;
    var html_flag = false;
    var ext = figure_path.split('.').pop();
    const save_output = async (data, mime_type) => {
      if(!isCurrent()) return false;
      const env = this.jsl.inter.env;
      if(typeof env.saveLocalFile == 'function' &&
          figure_target && typeof figure_target == 'object') {
        try {
          const result = await this._waitForFigureExport(pending, signal => env.saveLocalFile(figure_target, data, {
            mimeType: mime_type,
            filePath: figure_path
          }, signal));
          if(result === this._export_retired || !isCurrent()) return false;
          if(result !== false) return true;
        } catch(error) {
          if(!isCurrent()) return false;
          throw error;
        }
      }
      if(isCurrent()) return env.writeFileSync(figure_path, data);
      return false;
    };
    if(['svg', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'html', 'json'].includes(ext)) {
      try {
        const layout = this.jsl.inter.plotter?.getPendingPlotLayout?.(figure);
        if(layout && await this._waitForFigureExport(pending, () => layout) === this._export_retired) return;
        if(!isCurrent()) return;
        const updates = plot.flushUpdates?.();
        if(updates && await this._waitForFigureExport(pending, () => updates) === this._export_retired) return;
      } catch(error) {
        if(isCurrent()) throw error;
        return;
      }
      if(!isCurrent()) return;
      if(ext == 'json' || figure_path.endsWith('.i.html') || figure_path.endsWith('.io.html')) {
        var data = plot.toJSON();
        if(data === undefined) return false;
        if(ext === 'html') {
          const template_path = figure_path.endsWith('.io.html') ? this._io_html_figure_path : this._i_html_figure_path;
          const template = await this._readFigureTemplate(template_path, pending);
          if(template === this._export_retired || !isCurrent()) return;
          data = template.replaceAll('%title%', () => figure.dom.title).replace('%figure_data%', () => data);
        }
        await save_output(data,
          figure_path.endsWith('.json')
            ? 'application/json;charset=utf-8'
            : 'text/html;charset=utf-8');
        return;
      } else if(ext == 'jpg') {
        ext = 'jpeg';
      } else if(ext == 'pdf') {
        pdf_flag = true;
        ext = 'svg';
      } else if(ext == 'html') {
        html_flag = true;
        ext = 'svg';
      }

      let data_url;
      try {
        data_url = await this._waitForFigureExport(pending, () => plot.toImage(ext, size, !html_flag));
      } catch(error) {
        if(!isCurrent()) return;
        throw error;
      }
      if(data_url === this._export_retired || !isCurrent() || !data_url) return;
      var data;
      if(ext == 'svg') {
        if(html_flag) {
          const template = await this._readFigureTemplate(this._html_figure_path, pending);
          if(template === this._export_retired || !isCurrent()) return;
          data = template.replaceAll('%title%', () => figure.dom.title).replace('%image_source%', () => data_url);
        } else {
          data = decodeURIComponent(data_url.replace('data:image/svg+xml,', ''));
        }
        if(!pdf_flag && !html_flag) {
          data = await this._waitForFigureExport(pending, () => this._embedSvgFonts(data));
          if(data === this._export_retired) return;
        }
      } else {
        data_url = data_url.replace('data:image/png;base64,', '');
        data_url = data_url.replace('data:image/jpeg;base64,', '');
        data_url = data_url.replace('data:image/webp;base64,', '');
        try {
          data = this._decodeBase64(data_url);
        } catch(err) {
          this.jsl.inter.env.error('@saveFigure: ' + err.message);
        }
      }
      if(pdf_flag) {
        let pdf_data;
        try {
          pdf_data = await this._waitForFigureExport(pending, signal => this._svg2pdf(fid, data, size, signal));
        } catch(error) {
          if(!isCurrent()) return;
          throw error;
        }
        if(pdf_data === this._export_retired || !isCurrent()) return;
        if(!pdf_data) {
          this.jsl.inter.env.error('@saveFigure: PDF export is not available.');
          return;
        }
        try {
          await save_output(pdf_data, 'application/pdf');
        } catch(err) {
          this.jsl.inter.env.error('@saveFigure: ' + err.stack);
        }
      } else {
        try {
          await save_output(data,
            html_flag ? 'text/html;charset=utf-8' :
              ext == 'svg' ? 'image/svg+xml;charset=utf-8' :
              ext == 'png' ? 'image/png' :
                ext == 'jpeg' ? 'image/jpeg' :
                  ext == 'webp' ? 'image/webp' :
                    'application/octet-stream');
        } catch(err) {
          this.jsl.inter.env.error('@saveFigure: ' + err.stack);
        }
      }
    } else {
      this.jsl.inter.env.error('@saveFigure: ' + this.jsl.inter.lang.string(124));
    }
  }

  /**
   * Reads a figure export template on demand.
   * @param {string} file_path Path of the export template.
   * @param {AbortController} pending Lifetime of the export.
   * @returns {Promise<string|symbol>} Template or the retirement marker.
   */
  async _readFigureTemplate(file_path, pending) {
    const env = this.jsl.inter.env;
    const data = await this._waitForFigureExport(pending, signal => env._readFigureAsset ?
      env._readFigureAsset(file_path, 'utf8', signal) : env.readFileSync(file_path, 'utf8'));
    if(data === this._export_retired) return data;
    if(data === false) {
      env.error('@saveFigure: unable to load figure template ' + file_path + '.');
    }
    return typeof data == 'string' ? data : data.toString();
  }

  /**
   * Sets the label for the x-axis of the active figure.
   * @param {String} label - The label for the x-axis.
   * @param {*} state
   * @returns {void}
   */
  legend(state) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.legend(state);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Sets the label for the x-axis of the active figure.
   * @param {String} label - The label for the x-axis.
   * @returns {void}
   */
  xlabel(label) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.xlabel(label);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Sets the label for the y-axis of the active figure.
   * @param {String} label - The label for the y-axis.
   * @returns {void}
   */
  ylabel(label) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.ylabel(label);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Sets the label for the z-axis of the active figure.
   * @param {String} label - The label for the z-axis.
   * @returns {void}
   */
  zlabel(label) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.zlabel(label);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Sets the title of the active figure.
   * @param {String} label - The title text.
   * @returns {void}
   */
  title(label) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.title(label);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Sets the xlim of the active figure.
   * @param {String} lim - x limits.
   * @returns {void}
   */
  xlim(lim) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.xlim(lim);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Sets the ylim of the active figure.
   * @param {String} lim - y limits.
   * @returns {void}
   */
  ylim(lim) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.ylim(lim);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Sets the zlim of the active figure.
   * @param {String} lim - z limits.
   * @returns {void}
   */
  zlim(lim) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.zlim(lim);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }


  /**
   * Adjusts the view based on azimuth and elevation angles.
   * @param {number} azimuth - The azimuth angle.
   * @param {number} elevation - The elevation angle.
   * @returns {void}
   */
  view(azimuth, elevation) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.view(azimuth, elevation);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Adjusts the zoom based on zoom factor.
   * @param {number} factor - The zoom factor.
   * @returns {void}
   */
  zoom(factor) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.zoom(factor);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Applies the specified style to the active figure's plot axis.
   * @param {Object} style - The style configuration to apply to the axis.
   * @returns {void}
   */
  axis(style) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.axis(style);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Prints the currently active figure to a file.
   * @param {String} filename - The name of the file where the figure should be printed.
   * @param {Object} options - Printing options.
   * @returns {Promise<void>}
   */
  async printFigure(filename, options) {
    const execution = this.jsl.inter.execution;
    const current = execution?.current;
    const signal = execution?.signal?.();
    if(signal?.aborted) return;
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      await this.open_figures[this.active_figure].plot.print(filename, options);
    }
    if(signal?.aborted || execution?.current !== current) return;
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Plots data on the active figure.
   * @param {Array} traces - Data traces to plot.
   * @param {Object} options - Configuration options for plotting.
   * @returns {Number} The plot identifier.
   */
  plot(traces, options) {
    var fid = this.active_figure;
    if(options == undefined) {
      options = {};
    } else if(Object.hasOwn(options, 'fid')) {
      fid = options.fid;
    }
    this._pid += 1;
    var id = this._pid;

    fid = this.figure(fid);
    this.open_figures[fid]._newPlot(id, traces, options);

    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
    return this.open_figures[fid].plot;
  }

  /**
   * Updates plot data by delegating to the `update` method.
   * @param {Object} traces - The trace data to be updated in the plot.
   * @param {number} N - The data length or index for updating the plot.
   * @returns {void}
   */
  updatePlot(traces, N) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.update(traces, N);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Updates plot data by id by delegating to the `updateById` method.
   * @param {Object|Object[]} data - Trace update object(s) to apply to the active plot.
   * @returns {void}
   */
  updatePlotById(data) {
    if(this.active_figure >= 0 && this.open_figures[this.active_figure].plot) {
      this.open_figures[this.active_figure].plot.updateById(data);
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Hides figure menu.
   * @returns {void}
   */
  hideFigureMenu() {
    if(this.active_figure >= 0) {
      this.open_figures[this.active_figure].hideMenu();
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }


  /**
   * Shows figure menu.
   * @returns {void}
   */
  showFigureMenu() {
    if(this.active_figure >= 0) {
      this.open_figures[this.active_figure].showMenu();
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
  }

  /**
   * Loads figure from JSON file
   * @param {number} fid Identifier for the figure.
   * @param {string} [file_path] Absolute or relative path to the JSON file.
   * @returns {Promise<number|false>} Figure identifier or cancellation.
   */
  async loadJsonFigure(fid, file_path) {
    const figure = this.open_figures[fid];
    const { env, windows, execution } = this.jsl.inter;
    const workspace_signal = execution?.signal?.();
    const isCurrent = () => !workspace_signal?.aborted && (!figure || this._isCurrentFigure(fid, figure));
    if(!isCurrent()) return false;
    if(!file_path) {
      const win = figure && windows.open_windows[figure.wid];
      if(figure && !win) return false;
      const window_signal = win?._closedSignal();
      const signal = workspace_signal && window_signal ? AbortSignal.any([workspace_signal, window_signal])
        : workspace_signal || window_signal;
      if(signal?.aborted) return false;
      var options = {
        title: this.jsl.inter.lang.currentString(247),
        buttonLabel: this.jsl.inter.lang.currentString(231)
      };
      let selection;
      if(typeof env.showOpenDialog == 'function') {
        try {
          const pending = env.showOpenDialog(options, signal);
          selection = await this.jsl.awaitResource(PRDC_JSLAB_EXECUTION.waitForOperation(
            pending, signal, this.jsl._Promise || Promise));
        } catch(error) {
          if(signal?.aborted || !isCurrent()) return false;
          throw error;
        }
      } else {
        selection = env.showOpenDialogSync(options);
      }
      if(selection?.canceled || signal?.aborted || !isCurrent()) return false;
      file_path = (selection?.filePaths || selection)?.[0];
      if(!file_path) return false;
    }
    if(!this.jsl.inter.file_system.existFile(file_path)) {
      this.jsl.inter.env.error('@loadJsonFigure: ' + this.jsl.inter.lang.string(248));
      return false;
    }
    var data = JSON.parse(this.jsl.inter.env.readFileSync(file_path).toString());

    return isCurrent() ? this._plotJson(data, fid ?? -1).fid : false;
  }

  /**
   * Displays an in-memory plot through the existing JSON figure path.
   * @param {Object} data Figure traces and layout.
   * @param {number} [fid] Figure identifier.
   * @returns {Object} Plot handle.
   */
  _plotJson(data, fid = this.active_figure) {
    this._pid += 1;

    fid = this.figure(fid);
    this.open_figures[fid]._fromJSON(this._pid, data);
    return this.open_figures[fid].plot;
  }

  /**
   * Updates the language of the text elements within all open figures.
   * @returns {void}
   */
  _updateLanguage() {
    Object.values(this.open_figures).forEach(function(figure) {
      figure._updateLanguage(false);
    });
  }

  /**
   * Sets the specified figure as the active figure.
   * @param {string} fid - The identifier of the figure to set as active.
   * @returns {void}
   */
  _setActiveFigure(fid) {
    if(this.open_figures.hasOwnProperty(fid)) {
      this.active_figure = fid;
    } else {
      this.active_figure = -1;
    }
  }

  /**
   * Closes a figure identified by the given ID and updates the active figure if needed.
   * @param {string} id - The identifier of the figure to close.
   * @param {*} fid
   * @returns {void}
   */
  _closedFigure(fid) {
    if(this.open_figures.hasOwnProperty(fid)) {
      const figure = this.open_figures[fid];
      delete this.open_figures[fid];
      this._retireFigureExports(figure);
      if(this.active_figure == fid) {
        this._setActiveFigure(Object.keys(this.open_figures).at(-1) ?? -1);
      }
      try {
        figure._rejectClosed?.();
        PRDC_JSLAB_LIB_FIGURES._disposeFigureAnimation(figure);
      } finally {
        figure.win = figure.context = figure.dom = undefined;
        figure.fig_ready = false;
      }
    }
  }

  /**
   * Stops playback and releases scene resources owned by the figure's retiring plot.
   * @param {Object} figure Figure holding the playback controls and scene.
   * @returns {void}
   */
  static _disposeFigureAnimation(figure) {
    figure._cancelFrameWait?.();
    const controls = figure._animation_controls;
    const disposeAnimation = figure._disposeAnimation;
    figure._animation_controls = undefined;
    figure._disposeAnimation = undefined;
    try {
      controls?.dispose();
    } finally {
      disposeAnimation?.();
    }
  }

  /**
   * Reads and returns font data from a specified path.
   * @param {String} font_path Path to the font file.
   * @returns {Promise<Uint8Array|false>} The font data.
   */
  async _getFontData(font_path) {
    const env = this.jsl.inter.env;
    try {
      if(env._readFigureAsset) return await env._readFigureAsset(font_path);
      return env.readFileSync(font_path);
    } catch(err) {
      env.error('@getFontData: ' + err.stack);
    }
    return false;
  }

  /**
   * Registers fonts for use in figures.
   * @returns {Promise<void>} Font registration completion.
   */
  async _registerFonts() {
    if(!this._fonts_registred) {
      const NativePromise = this.jsl._Promise || Promise;
      var roboto = 'roboto-v20-latin-ext_latin_greek-ext_greek_cyrillic-ext_cyrillic-';
      var files = {
        Roboto: roboto + 'regular.ttf',
        'Roboto-Bold': roboto + '700.ttf',
        'Roboto-Italic': roboto + 'italic.ttf',
        'Roboto-BoldItalic': roboto + '700italic.ttf',
        LatinModern: 'latinmodern-math.otf'
      };
      this._fonts_registred = NativePromise.all(Object.entries(files).map(async ([name, file]) =>
        [name, await this._getFontData(this.jsl.app_path + '/font/' + file)])).then(fonts => {
        for(const [name, font] of fonts) {
          if(font) this._fonts[name] = font;
        }
      }).catch(error => {
        this._fonts_registred = false;
        throw error;
      });
    }
    return this._fonts_registred;
  }

  /**
   * Makes the bundled figure fonts available when an SVG is opened on its own.
   * @param {string} data SVG source.
   * @returns {Promise<string>} SVG source with the required font data embedded.
   */
  async _embedSvgFonts(data) {
    var font_markup = data.replace(/&quot;|&#39;/g, '');
    var families = new Set([...font_markup.matchAll(/font-family\s*(?::\s*([^;<>]+)|=\s*"([^"]+)")/gi)]
      .flatMap(match => (match[1] || match[2]).split(','))
      .map(value => value.replace(/['"]/g, '').trim().toLowerCase()));
    var roboto = 'roboto-v20-latin-ext_latin_greek-ext_greek_cyrillic-ext_cyrillic-';
    var faces = [
      ['Roboto', '400', 'normal', roboto + 'regular.woff2', 'woff2'],
      ['Roboto', '700', 'normal', roboto + '700.woff2', 'woff2'],
      ['Roboto', '400', 'italic', roboto + 'italic.woff2', 'woff2'],
      ['Roboto', '700', 'italic', roboto + '700italic.woff2', 'woff2'],
      ['LatinModern', '400', 'normal', 'latinmodern-math.otf', 'otf']
    ];
    const css = (await Promise.all(faces.filter(([family]) => families.has(family.toLowerCase()))
      .map(async ([family, weight, style, file, type]) => {
        const bytes = await this._getFontData(this.jsl.app_path + '/font/' + file);
        if(!bytes) return '';
        const base64 = this._encodeBase64(bytes);
        return '@font-face{font-family:' + family + ';font-weight:' + weight + ';font-style:' + style +
          ';src:url(data:font/' + type + ';base64,' + base64 + ')}';
      }))).join('');
    return css ? data.replace(/<svg\b[^>]*>/i, root => root + '<style>' + css + '</style>') : data;
  }

  /**
   * Converts SVG data to PDF format.
   * @param {String} fid - The figure identifier.
   * @param {String} data - The SVG data to convert.
   * @param {Array} size - The dimensions [width, height] to use for the PDF.
   * @param {AbortSignal} [signal] Lifetime of the figure export.
   * @returns {Promise<Buffer|Uint8Array|false|undefined>} PDF data or no result after cancellation.
   */
  async _svg2pdf(fid, data, size, signal) {
    if(signal?.aborted) return;
    const env = this.jsl.inter.env;
    await this._registerFonts();
    if(signal?.aborted) return;
    var plot_cont = this.open_figures[fid].dom.querySelector('#figure-content .plot-cont');
    var width = plot_cont.clientWidth;
    var height = plot_cont.clientHeight;
    if(typeof size != 'undefined') {
      width = size[0];
      height = size[1];
    } else {
      // The graph's rendered dimensions can differ from its window's CSS dimensions.
      var root = data.match(/<svg\b[^>]*>/i)?.[0] || '';
      var svg_width = Number(root.match(/\swidth="([\d.]+)"/i)?.[1]);
      var svg_height = Number(root.match(/\sheight="([\d.]+)"/i)?.[1]);
      if(svg_width > 0 && svg_height > 0) {
        width = svg_width;
        height = svg_height;
      }
    }

    if(typeof env.svgToPdf == 'function') {
      return env.svgToPdf(data, width, height, this._fonts, signal);
    }

    const doc = new env.PDFDocument({ size: [width, height] });
    const abort = () => doc.destroy();
    signal?.addEventListener('abort', abort, { once: true });
    try {
      for(const [name, font] of Object.entries(this._fonts)) doc.registerFont(name, font);
      env.SVGtoPDF(doc, data, 0, 0, {
        width: width,
        height: height,
        assumePt: true
      });
      if(signal?.aborted) return;
      doc.end();
      const chunks = [];
      for await(const chunk of doc) chunks.push(chunk);
      if(!signal?.aborted) return Buffer.concat(chunks);
    } catch(error) {
      doc.destroy();
      if(!signal?.aborted) throw error;
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  }

  /**
   * Decodes base64 figure data without assuming Node.js Buffer availability.
   * @param {string} value Base64 text without a data-URL prefix.
   * @returns {Buffer|Uint8Array} Decoded bytes.
   */
  _decodeBase64(value) {
    if(typeof Buffer != 'undefined' && typeof Buffer.from == 'function') {
      return Buffer.from(value, 'base64');
    }
    if(typeof atob == 'function') {
      var binary = atob(value);
      return Uint8Array.from(binary, character => character.charCodeAt(0));
    }
    throw new Error('Base64 decoding is not available.');
  }

  /**
   * Encodes figure font bytes without assuming Node.js Buffer availability.
   * @param {ArrayBuffer|ArrayBufferView} value Binary bytes.
   * @returns {string} Base64 text without a data-URL prefix.
   */
  _encodeBase64(value) {
    if(typeof Buffer != 'undefined' && typeof Buffer.from == 'function') {
      return Buffer.from(value.buffer || value, value.byteOffset || 0,
        value.byteLength ?? value.length).toString('base64');
    }
    if(typeof btoa == 'function') {
      var bytes = value instanceof Uint8Array ? value : value instanceof ArrayBuffer
        ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      var binary = '';
      for(let i = 0; i < bytes.length; i += 32768) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
      }
      return btoa(binary);
    }
    throw new Error('Base64 encoding is not available.');
  }

}

exports.PRDC_JSLAB_LIB_FIGURES = PRDC_JSLAB_LIB_FIGURES;

/**
 * Represents an individual figure within the JSLAB environment, providing detailed configuration and interaction capabilities.
 */
class PRDC_JSLAB_FIGURE {

  #jsl;

  /**
   * Initializes a new instance of a JSLAB figure.
   * @param {Object} jsl Reference to the main JSLAB object.
   * @param {Number} id Identifier for the figure.
   * @param {Object} options Configuration options for the figure.
   * @param {*} fid
   */
  constructor(jsl, fid) {
    var obj = this;

    this.#jsl = jsl;
    this.fid = fid;

    this.wid;

    this.context;
    this.dom;
    this.fig_ready = false;
    this.opened = false;
    this._lifecycle_token = Symbol();

    this.plot = undefined;

    this.ready = new (this.#jsl._Promise || Promise)((resolve, reject) => {
      obj._readyResolve = resolve;
      obj._readyReject = reject;
    });
    this.ready.catch(() => {});

    this.wid = this.#jsl.inter.windows.openWindow('figure.html');
    const win = this.#jsl.inter.windows.open_windows[this.wid];
    win?._closedSignal().addEventListener('abort', () => {
      const { figures, env } = this.#jsl.inter;
      if(figures.open_figures[this.fid]?._lifecycle_token !== this._lifecycle_token) return;
      try {
        figures._closedFigure(this.fid);
      } catch(error) {
        env.error(String(error), false);
      }
    }, { once: true });
  }

  /**
   * Initializes figure.
   * @returns {Promise<void>}
   */
  async init() {
    if(!this.opened) {
      var win = this.#jsl.inter.windows.open_windows[this.wid];
      try {
        if(!win) {
          this._rejectClosed();
          return;
        }
        await win.ready;
        if(this.#jsl.inter.figures.open_figures[this.fid]?._lifecycle_token !== this._lifecycle_token) {
          this._rejectClosed();
          return;
        }
        await this._onReady();
        this.opened = true;
      } catch(error) {
        this._readyReject(error);
        this.plot?._readyReject(error);
        if(this.#jsl.inter.figures.open_figures[this.fid]?._lifecycle_token === this._lifecycle_token) {
          this.#jsl.inter.env.error(String(error), false);
        }
      }
    }
  }

  /**
   * Settles any readiness wait still pending when the figure closes.
   * @returns {void}
   */
  _rejectClosed() {
    const error = this._readyCancellation ??= new Error(this.#jsl.inter.lang.string(785));
    this._readyReject(error);
    this.plot?._cancelReady(error);
    this._cancelFrameWait();
    this._clearMenuTimer();
  }

  /**
   * Waits for the figure and its current plot when finishing a background evaluation.
   * @returns {Promise<boolean>} Whether the figure is still available for drawing.
   */
  async _waitForDrawReady() {
    try {
      await this.ready;
    } catch(error) {
      if(this._readyCancellation && error === this._readyCancellation) return false;
      throw error;
    }
    while(this._isCurrent()) {
      const plot = this.plot;
      if(!plot) return true;
      try {
        await plot.ready;
      } catch(error) {
        if(!plot._readyCancellation || error !== plot._readyCancellation) throw error;
      }
      if(this.plot === plot) return this._isCurrent() && !plot._removed;
    }
    return false;
  }

  /**
   * Shares a rendering opportunity across updates queued for this figure.
   * @returns {Promise<boolean>} True if a frame ran before the wait was retired or timed out.
   */
  _waitForFrame() {
    const context = this.context;
    const NativePromise = this.#jsl._Promise || Promise;
    if(!context || !this._isCurrent()) return NativePromise.resolve(false);
    if(this._frame_wait) return this._frame_wait.promise;
    const wait = this._frame_wait = {};
    wait.promise = new NativePromise(resolve => {
      let frame;
      const finish = rendered => {
        if(this._frame_wait !== wait) return;
        this._frame_wait = undefined;
        (this.#jsl._clearTimeout || clearTimeout)(timer);
        if(!rendered && frame !== undefined) {
          try { context.cancelAnimationFrame?.(frame); } catch {}
        }
        resolve(rendered && this._isCurrent());
      };
      wait.cancel = () => finish(false);
      // Hidden browsing contexts can suspend animation frames while scripts keep running.
      const timer = (this.#jsl._setTimeout || setTimeout)(wait.cancel, 100);
      try { frame = context.requestAnimationFrame(() => finish(true)); } catch { wait.cancel(); }
    });
    return wait.promise;
  }

  /**
   * Retires the shared wait when its plot or figure is removed.
   * @returns {void}
   */
  _cancelFrameWait() {
    this._frame_wait?.cancel();
  }

  /**
   * Returns the frame already requested by pending plot updates.
   * @returns {Promise<boolean>|undefined} Existing acknowledgement, if any.
   */
  _pendingFrame() {
    return this._frame_wait?.promise;
  }

  /**
   * Brings the figure window to the foreground.
   * @returns {Promise<*>}
   */
  async focus() {
    return this._operateWindow('focus');
  }

  /**
   * Sets the size of the window.
   * @param {number} width - The desired width of the window.
   * @param {number} height - The desired height of the window.
   * @returns {Promise} - Resolves when the window size is set.
   */
  async setSize(width, height) {
    return this._operateWindow('setSize', width, height);
  }

  /**
   * Sets the position of the window.
   * @param {number} left - The desired left position of the window.
   * @param {number} top - The desired top position of the window.
   * @returns {Promise} - Resolves when the window position is set.
   */
  async setPos(left, top) {
    return this._operateWindow('setPos', left, top);
  }

  /**
   * Sets the title of the current window.
   * @param {string} title - The new title for the window.
   * @returns {Promise<*>} A promise that resolves when the title is set.
   */
  async setTitle(title) {
    return this._operateWindow('setTitle', title);
  }

  /**
   * Retrieves the size of the window.
   * @returns {Promise<Array>} - Resolves with an array [width, height].
   */
  async getSize() {
    return this._operateWindow('getSize');
  }

  /**
   * Retrieves the position of the window.
   * @returns {Promise<Array>} - Resolves with an array [left, top].
   */
  async getPos() {
    return this._operateWindow('getPos');
  }

  /**
   * Retrieves the media source id of the figure.
   * @returns {String} - Media source id.
   */
  async getMediaSourceId() {
    return this._operateWindow('getMediaSourceId');
  }

  /**
   * Starts video recording of the figure.
   * @param {Object} [opts] Recording options.
   * @returns {Promise<MediaRecorder|false>} Recorder or false if the figure is unavailable or startup is cancelled.
   */
  async startVideoRecording(opts) {
    return this._operateWindow('startVideoRecording', opts);
  }

  /**
   * Closes the window.
   * @returns {Promise} - Resolves when the window is closed.
   */
  async close() {
    if(!this._isCurrent()) return false;
    var win = this.#jsl.inter.windows.open_windows[this.wid];
    return win ? await win.close() : false;
  }

  /**
   * Checks whether this figure still owns its identifier.
   * @returns {boolean} Whether this is the registered figure.
   */
  _isCurrent() {
    return this.#jsl.inter.figures.open_figures[this.fid]?._lifecycle_token === this._lifecycle_token;
  }

  /**
   * Forwards an operation only to the window captured before waiting for readiness.
   * @param {string} action Window operation.
   * @param {...*} args Arguments for the window.
   * @returns {Promise<*>} Operation result or false if the figure closed.
   */
  async _operateWindow(action, ...args) {
    const windows = this.#jsl.inter.windows;
    const win = windows.open_windows[this.wid];
    if(!win || !this._isCurrent()) return false;
    try {
      await this.#jsl.awaitResource(this.ready);
      if(!this._isCurrent() || !windows._isWindowCurrent(this.wid, win)) return false;
      return await win[action](...args);
    } catch(error) {
      if(!this._isCurrent() || !windows._isWindowCurrent(this.wid, win)) return false;
      throw error;
    }
  }

  /**
   * Releases a pending menu hover update.
   * @returns {void}
   */
  _clearMenuTimer() {
    if(this._menu_leave_timer !== undefined) {
      (this.#jsl.inter.clearTimeout || clearTimeout)(this._menu_leave_timer);
      this._menu_leave_timer = undefined;
    }
  }

  /**
   * Hides figure menu.
   * @returns {void}
   */
  hideMenu() {
    if(this._isCurrent() && this.dom) {
      this.dom.getElementById('figure-menu-button').style.display = 'none';
      this.dom.getElementById('figure-menu-container').style.display = 'none';
    }
  }

  /**
   * Shows figure menu.
   * @returns {void}
   */
  showMenu() {
    if(this._isCurrent() && this.dom) {
      this.dom.getElementById('figure-menu-button').style.display = '';
      this.dom.getElementById('figure-menu-container').style.display = '';
    }
  }

  /**
   * Creates a new plot in the figure.
   * @param {Number} id Identifier for the new plot.
   * @param {Array} traces Data traces for the plot.
   * @param {Object} options Plot configuration options.
   * @returns {void}
   */
  _newPlot(id, traces, options) {
    if(this.plot) {
      this.plot.remove();
    } else {
      this.#jsl.inter.figures._retireFigureExports(this);
    }
    this.plot = new PRDC_JSLAB_PLOT(this.#jsl, this.fid, id, traces, options);
    if(this.fig_ready) {
      this.plot._onFigureReady();
    }
  }

  /**
   * Creates a new plot in the figure based on JSON file data.
   * @param {Number} id Identifier for the new plot.
   * @param {Array} data Data for the plot.
   * @returns {void}
   */
  _fromJSON(id, data) {
    if(this.plot) {
      this.plot.remove();
    } else {
      this.#jsl.inter.figures._retireFigureExports(this);
    }
    this.plot = new PRDC_JSLAB_PLOT(this.#jsl, this.fid, id);
    this.plot.fromJSON(data);
    if(this.fig_ready) {
      this.plot._onFigureReady();
    }
  }

  /**
   * Method called when the figure is ready. Initializes interactive elements within the figure's DOM.
   * @param {Element} dom The DOM element associated with the figure.
   * @returns {Promise<void>}
   */
  async _onReady() {
    var obj = this;
    this.fig_ready = true;
    this.win = this.#jsl.inter.windows.open_windows[this.wid];
    this.context = this.win.context;

    this.dom = this.context.document;

    this.dom.title = "Figure " + this.fid + " - JSLAB | PR-DC";

    // Menu showing
    var menu_button = this.dom.getElementById('figure-menu-button');
    var menu = this.dom.getElementById('figure-menu-container');

    menu_button.addEventListener('click', function(e) {
      if(!obj._isCurrent()) return;
      e.stopPropagation();
      menu.classList.toggle('active');
      menu_button.classList.toggle('active');
    });

    this.dom.addEventListener('click', function(e) {
      if(!obj._isCurrent()) return;
      if(!menu.contains(e.target) && !menu_button.contains(e.target)) {
        menu.classList.remove('active');
        menu_button.classList.remove('active');
      }
    });

    menu.addEventListener('mouseenter', function() {
      if(!obj._isCurrent()) return;
      obj._clearMenuTimer();
      menu.classList.add('hovered');
      menu_button.classList.add('hovered');
    });

    menu.addEventListener('mouseleave', function() {
      if(!obj._isCurrent()) return;
      obj._clearMenuTimer();
      obj._menu_leave_timer = (obj.#jsl.inter.setTimeout || setTimeout)(function() {
        obj._menu_leave_timer = undefined;
        if(!obj._isCurrent()) return;
        menu.classList.remove('hovered');
        menu_button.classList.remove('hovered');
      }, 300);
    });

    // Menu buttons
    this.dom.getElementById('save-as-menu')
      .addEventListener('click', async function() {
        if(!obj._isCurrent()) return;
        try {
          await obj.#jsl.inter.figures.saveFigureDialog(obj.fid);
        } catch(error) {
          if(obj._isCurrent()) obj.#jsl.inter.env.error(String(error), false);
        }
      });
    const clickTool = selector => {
      if(this._isCurrent()) this.dom.querySelector(selector)?.click();
    };
    this.dom.getElementById('zoom-menu')
      .addEventListener('click', () => clickTool('button[data-attr="dragmode"][data-val="zoom"]'));
    this.dom.getElementById('zoom-in-menu')
      .addEventListener('click', () => clickTool('button[data-attr="zoom"][data-val="in"]'));
    this.dom.getElementById('zoom-out-menu')
      .addEventListener('click', () => clickTool('button[data-attr="zoom"][data-val="out"]'));
    this.dom.getElementById('pan-menu')
      .addEventListener('click', () => clickTool('button[data-attr="dragmode"][data-val="pan"]'));
    this.dom.getElementById('fit-menu')
      .addEventListener('click', () => clickTool('button[data-attr="zoom"][data-val="auto"]'));
    this.dom.getElementById('pan-menu-3d')
      .addEventListener('click', () => clickTool('button[data-attr="scene.dragmode"][data-val="pan"]'));
    this.dom.getElementById('rotate-menu-3d')
      .addEventListener('click', () => clickTool('button[data-attr="scene.dragmode"][data-val="orbit"]'));
    this.dom.getElementById('fit-menu-3d')
      .addEventListener('click', () => clickTool('button[data-attr="resetDefault"]'));
    const reset = () => {
      if(this._isCurrent() && this.plot) {
        this.plot.lim_update = true;
        this.#jsl.inter.plotter.updatePlotLayout(this.fid);
      }
    };
    this.dom.getElementById('reset-menu').addEventListener('click', () => reset());
    this.dom.getElementById('reset-menu-3d').addEventListener('click', () => reset());

    this._readyResolve(true);
    if(this.plot) {
      await this.plot._onFigureReady();
    }
  }
}

/**
 * Represents an individual plot within the JSLAB environment, holding configuration details and facilitating interaction with the plot.
 */
class PRDC_JSLAB_PLOT {

  #jsl;

  /**
   * Constructs a PRDC_JSLAB_PLOT instance with specified plot data and configuration.
   * @param {Object} jsl Reference to the main JSLAB object.
   * @param {Number} fid Identifier for the figure containing this plot.
   * @param {Number} id Unique identifier for this plot.
   * @param {Array} traces Data traces to be displayed in the plot.
   * @param {Object} options Configuration options for the plot.
   */
  constructor(jsl, fid, id, traces = [], options = []) {
    var obj = this;

    this.#jsl = jsl;
    this.fid = fid;
    this.id = id;
    this.traces = traces;
    this.options = options;

    this.title_val;
    this.xlabel_val;
    this.ylabel_val;
    this.zlabel_val;
    this.xlim_val;
    this.ylim_val;
    this.zlim_val;
    this.view_val = [37.5 + 180, 30];
    this.zoom_val = 1;
    this.axis_style_val;
    this.json_val;
    this.legend_state_val;

    this.plot_ready = false;
    this.lim_update = false;

    this.ready = new (this.#jsl._Promise || Promise)((resolve, reject) => {
      obj._readyResolve = resolve;
      obj._readyReject = reject;
    });
    this.ready.catch(() => {});
  }

  /**
   * Sets the label for the x-axis of the plot.
   * @param {String} label Label text for the x-axis.
   * @param {*} state
   * @returns {void}
   */
  legend(state) {
    this.legend_state_val = state;
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Sets the label for the x-axis of the plot.
   * @param {String} label Label text for the x-axis.
   * @returns {void}
   */
  xlabel(label) {
    this.xlabel_val = label;
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Sets the label for the y-axis of the plot.
   * @param {String} label Label text for the y-axis.
   * @returns {void}
   */
  ylabel(label) {
    this.ylabel_val = label;
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Sets the label for the z-axis of the plot.
   * @param {String} label Label text for the z-axis.
   * @returns {void}
   */
  zlabel(label) {
    this.zlabel_val = label;
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Sets the title of the plot.
   * @param {String} label Title text for the plot.
   * @returns {void}
   */
  title(label) {
    this.title_val = label;
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Sets the limits for the x-axis of the plot.
   * @param {String} lim Limits for the x-axis.
   * @returns {void}
   */
  xlim(lim) {
    this.lim_update = true;
    this.xlim_val = lim;
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Sets the limits for the y-axis of the plot.
   * @param {String} lim Limits for the y-axis.
   * @returns {void}
   */
  ylim(lim) {
    this.lim_update = true;
    this.ylim_val = lim;
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Sets the limits for the z-axis of the plot.
   * @param {String} lim Limits for the z-axis.
   * @returns {void}
   */
  zlim(lim) {
    this.lim_update = true;
    this.zlim_val = lim;
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Adjusts the view based on azimuth and elevation angles.
   * @param {number} azimuth - The azimuth angle.
   * @param {number} elevation - The elevation angle.
   * @returns {void}
   */
  view(azimuth, elevation) {
    this.view_val = [azimuth, elevation];
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Adjusts the zoom based on factor.
   * @param {number} factor - The zoom factor.
   * @returns {void}
   */
  zoom(factor) {
    this.zoom_val = factor;
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Sets the axis style value and updates the plot layout if the plot is ready.
   * @param {Object} style - The style configuration to set for the axis.
   * @returns {void}
   */
  axis(style) {
    this.axis_style_val = style;
    if(this.plot_ready) {
      this.#jsl.inter.plotter.updatePlotLayout(this.fid);
    }
  }

  /**
   * Sets the plot data from JSON.
   * @param {Array} data Data for the plot.
   * @returns {Promise<void|boolean>|false|undefined} Reload completion when drawing has started.
   */
  fromJSON(data) {
    if(this._removed) return false;
    this.json_val = data;
    if(this.plot_ready || this._render_request) {
      const figure = this.#jsl.inter.figures.getFigure(this.fid);
      if(figure?.plot?.id !== this.id) return false;
      this.#jsl.inter.figures._retireFigureExports(figure);
      PRDC_JSLAB_LIB_FIGURES._disposeFigureAnimation(figure);
      if(this._render_request) {
        void this._onFigureReady();
        return this.ready;
      }
      return this.#jsl.inter.plotter.fromJSON(this.fid, data);
    }
  }

  /**
   * Prints the plot after its first draw, unless it is removed while waiting.
   * @param {String} filename - The filename for the print job.
   * @param {Object} options - Options for the print job.
   * @returns {Promise<void>}
   */
  async print(filename, options) {
    try {
      await this.#jsl.awaitResource(this.ready);
    } catch(error) {
      if(this._removed && error === this._readyCancellation) return;
      throw error;
    }
    if(this._removed) return;
    var type = 'png';
    var size;
    if(options) {
      if(options.type) {
        type = options.type;
      }
      if(options.size) {
        size = options.size;
      }
    }
    await this.#jsl.inter.figures.saveFigure(this.fid, filename + '.' + type, size);
  }

  /**
   * Updates plot data by delegating to the `updateData` method.
   * @param {Object} traces - The trace data to be updated in the plot.
   * @param {number} N - The data length or index for updating the plot.
   * @returns {*}
   */
  update(traces, N) {
    if(this._removed) return false;
    return this.#jsl.inter.plotter.updateData(this.fid, traces, N);
  }

  /**
   * Updates plot data by delegating to the `updateDataById` method.
   * @param {Object|Object[]} data - Trace update object(s) addressed by `id`.
   * @returns {*}
   */
  updateById(data) {
    if(this._removed) return false;
    return this.#jsl.inter.plotter.updateDataById(this.fid, data);
  }

  /**
   * Removes the plot from the figure, cleaning up any resources associated with it.
   * @returns {void}
   */
  remove() {
    if(this._removed) return;
    const had_container = this._render_started;
    this._cancelReady();
    const figure = this.#jsl.inter.figures.getFigure(this.fid);
    if(figure?.plot?.id !== this.id) return;
    this.#jsl.inter.figures._retireFigureExports(figure);
    try {
      PRDC_JSLAB_LIB_FIGURES._disposeFigureAnimation(figure);
    } finally {
      if(had_container && figure.plot?.id === this.id) this.#jsl.inter.plotter.remove(this.fid);
    }
  }

  /**
   * Settles readiness when a plot is removed or its figure closes.
   * @param {*} error
   * @returns {void}
   */
  _cancelReady(error) {
    if(this._removed) return;
    this._removed = true;
    this.plot_ready = false;
    this._readyCancellation = error || new Error(this.#jsl.inter.lang.string(786));
    this._readyReject(this._readyCancellation);
  }

  /**
   * Called when the figure containing this plot is ready, allowing for final adjustments or updates before displaying.
   * @returns {Promise<void>}
   */
  async _onFigureReady() {
    if(this._removed) return;
    const request = this._render_request = {};
    const isCurrent = () => !this._removed && this._render_request === request;
    this._render_started = true;
    this.plot_ready = false;
    try {
      if(this.json_val) {
        await this.#jsl.inter.plotter.fromJSON(this.fid, this.json_val);
      } else {
        await this.#jsl.inter.plotter.plot(this.fid);
        if(isCurrent()) {
          this.plot_ready = true;
          await this.#jsl.inter.plotter.updatePlotLayout(this.fid, false);
        }
      }
      if(isCurrent()) {
        this.plot_ready = true;
        this._readyResolve(true);
      }
    } catch(error) {
      if(isCurrent()) {
        this.plot_ready = false;
        this._readyReject(error);
        this.#jsl.inter.env.error(String(error), false);
      }
    } finally {
      if(this._render_request === request) this._render_request = undefined;
    }
  }
}
