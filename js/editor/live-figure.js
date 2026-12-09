/**
 * @file JSLAB Editor container for the shared Figure viewer
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_LANGUAGE } = require('../other-shared/language');

/**
 * Hosts the Figure page in a CodeMirror widget or a document export surface.
 */
class PRDC_JSLAB_EDITOR_LIVE_FIGURE {
  /**
   * Creates a Figure surface with the owning host's default proportions.
   * @param {Object} platform Editor host services.
   * @param {Object} figure Saved plot data.
   * @param {Function} [onError] Receives errors for an inline surface.
   * @param {boolean} [exporting] Uses an offscreen surface for document export.
   */
  constructor(platform, figure, onError, exporting = false) {
    this.platform = platform;
    this.figure = figure;
    const [width, height] = platform.liveFigureSize();
    this.element = document.createElement('div');
    this.element.className = exporting ? 'live-script-figure live-script-export-figure' : 'live-script-figure';
    this.element.style.setProperty('--figure-width', width + 'px');
    this.element.style.setProperty('--figure-ratio', width + ' / ' + height);
    this.frame = document.createElement('iframe');
    this.element.append(this.frame);
    this.ready = new Promise((resolve, reject) => {
      this.settle = resolve;
      this.frame.addEventListener('load', () => {
        if(!this.frame.isConnected || this.closed ||
            !this.frame.contentDocument?.documentElement?.hasAttribute('data-jslab-inline-figure')) return;
        this.render().then(resolve, error => {
          reject(error);
          if(!this.closed) onError?.(error);
        });
      });
      platform.loadLiveFigureDocument().then(source => {
        if(this.closed) return;
        const markup = new DOMParser().parseFromString(source, 'text/html');
        markup.documentElement.dataset.jslabInlineFigure = '';
        const base = markup.createElement('base');
        base.href = new URL('../html/figure.html', document.baseURI).href;
        markup.head.prepend(base);
        this.frame.srcdoc = '<!doctype html>' + markup.documentElement.outerHTML;
      }).catch(error => {
        reject(error);
        if(!this.closed) onError?.(error);
      });
    });
  }

  /**
   * Draws the saved data using the Figure window's renderer.
   * @returns {Promise<Object>} Figure viewer.
   */
  async render() {
    const viewer = this.frame.contentWindow.plot;
    if(!viewer) throw new Error(language.currentString(814));
    this.viewer = viewer;
    this.updateLanguage();
    viewer.bindMenu(() => this.save(viewer).catch(error => this.reportError(error)),
      () => this._draw().catch(error => this.reportError(error)));
    await this._draw();
    return viewer;
  }

  async _draw() {
    const frame = this.frame.contentWindow;
    if(!frame || this.viewer !== frame.plot || this.viewer.closed) return;
    const { data, layout, config } = frame.structuredClone(this.figure);
    const is3d = Boolean(layout?.scene || data.some(trace => trace.type?.endsWith('3d') ||
      ['surface', 'volume', 'isosurface', 'cone', 'streamtube'].includes(trace.type)));
    frame.document.getElementById('figure-menu').className = is3d ? 'figure-3d' : 'figure-2d';
    this.viewer.setCont();
    return this.viewer.newPlot({}, data, { ...layout, autosize: true }, config);
  }

  updateLanguage() {
    this.frame.title = language.currentString(521);
    const target = this.frame.contentDocument;
    if(target) PRDC_JSLAB_LANGUAGE.updateDocument(language, target);
  }

  /** Refreshes a controlled plot in its current Figure surface. */
  updateFigure(figure) {
    this.figure = figure;
    if(this.viewer && !this.viewer.closed) void this._draw().catch(error => this.reportError(error));
  }

  reportError(error) {
    if(!this.closed) this.platform.host.send('MainWindow', 'internal-error', error.stack || String(error));
  }

  /**
   * Saves an individual plot from its Figure toolbar.
   * @param {Object} viewer Shared Figure viewer.
   * @returns {Promise<void>}
   */
  async save(viewer) {
    if(!viewer.plot_cont?.data) return;
    const label = language.currentString(143);
    const target = await this.platform.chooseSaveTarget({
      title: label, buttonLabel: label, defaultPath: 'figure.svg',
      filters: ['svg', 'png', 'jpg', 'webp', 'json'].map(ext => ({ name: ext, extensions: [ext] }))
    });
    if(!target || this.closed || viewer.closed) return;
    const ext = /\.(svg|png|jpe?g|webp|json)$/i.exec(target.path || target.local?.filePath || '')?.[1].toLowerCase() || 'svg';
    if(target.path && !target.path.toLowerCase().endsWith('.' + ext)) target.path += '.' + ext;
    if(ext === 'json') {
      const data = viewer.toJSON();
      return this.platform.writeSaveTarget(target, typeof data === 'string' ? data : JSON.stringify(data), 'application/json');
    }
    const url = await viewer.toImage(ext === 'jpg' ? 'jpeg' : ext);
    if(!url || this.closed) return;
    const response = await fetch(url);
    await this.platform.writeSaveTarget(target, new Uint8Array(await response.arrayBuffer()), response.headers.get('content-type'));
  }

  close() {
    this.closed = true;
    this.frame.contentWindow?.plot?._close();
    this.settle();
    this.element.remove();
  }
}

exports.PRDC_JSLAB_EDITOR_LIVE_FIGURE = PRDC_JSLAB_EDITOR_LIVE_FIGURE;
