/**
 * @file JSLAB library presentation submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_PRESENTATION_CONTENT } = require('../windows/presentation-content');
const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

const { PRDC_JSLAB_TEXT } = require('../other-shared/text');

const recast = require('recast');
const recast_babel_parser = require('recast/parsers/babel');

const auto_global_modules = Object.freeze({
  THREE: './res/three.js-r162/build/three.module.js',
  OrbitControls: './res/three.js-r162/examples/jsm/controls/OrbitControls.js',
  MapControls: './res/three.js-r162/examples/jsm/controls/OrbitControls.js',
  ArcballControls: './res/three.js-r162/examples/jsm/controls/ArcballControls.js',
  DragControls: './res/three.js-r162/examples/jsm/controls/DragControls.js',
  FirstPersonControls: './res/three.js-r162/examples/jsm/controls/FirstPersonControls.js',
  FlyControls: './res/three.js-r162/examples/jsm/controls/FlyControls.js',
  PointerLockControls: './res/three.js-r162/examples/jsm/controls/PointerLockControls.js',
  TrackballControls: './res/three.js-r162/examples/jsm/controls/TrackballControls.js',
  TransformControls: './res/three.js-r162/examples/jsm/controls/TransformControls.js',
  FBXLoader: './res/three.js-r162/examples/jsm/loaders/FBXLoader.js',
  GLTFLoader: './res/three.js-r162/examples/jsm/loaders/GLTFLoader.js',
  MTLLoader: './res/three.js-r162/examples/jsm/loaders/MTLLoader.js',
  OBJLoader: './res/three.js-r162/examples/jsm/loaders/OBJLoader.js',
  RGBELoader: './res/three.js-r162/examples/jsm/loaders/RGBELoader.js',
  STLLoader: './res/three.js-r162/examples/jsm/loaders/STLLoader.js'
});

/**
 * Class for JSLAB presentation submodule.
 */
class PRDC_JSLAB_LIB_PRESENTATION {

  /**
   * Constructs a presentation submodule object with access to JSLAB's functions.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
    this._host = jsl.inter.env._createPresentationTransport(this);
    this.three_export_cache = new Map();
  }

  /**
   * Opens an existing presentation in a new window and returns its context.
   * In the opened presentation, press Ctrl+S to toggle the slide controls.
   * Press F9 to toggle the stopwatch overlay.
   * When the stopwatch is visible, right-click it for Start, Stop, and Reset,
   * drag it to move it, and drag any corner to resize it.
   * @param {String} file_path - Absolute or relative path to the presentation directory.
   * @param {String} type - Type of presentation.
   * @returns {Promise<Window|false>} Presentation window context or false if opening was cancelled.
   */
  async openPresentation(file_path, type) {
    const signal = this.jsl.inter.execution?.signal?.();
    file_path = await this._getPath('openPresentation', file_path);
    if(signal?.aborted || !file_path || !this._checkPresentation('openPresentation', file_path)) {
      return false;
    }
    return this._host.open(file_path, type, signal);
  }

  /**
   * Opens the presentation editor for the specified project and returns its context.
   * The preview uses the same runtime controls as openPresentation,
   * including Ctrl+S for slide controls and F9 for the stopwatch.
   * @async
   * @param {String} file_path - Absolute or relative path to the presentation directory.
   * @param {String} type - Type of presentation.
   * @returns {Promise<Window|false>} Editor window context or false if opening was cancelled.
   */
  async editPresentation(file_path, type) {
    const signal = this.jsl.inter.execution?.signal?.();
    file_path = await this._getPath('editPresentation', file_path);
    if(signal?.aborted || !file_path || !this._checkPresentation('editPresentation', file_path)) {
      return false;
    }
    const windows = this.jsl.inter.windows;
    const wid = windows.openWindow('presentation-editor.html');
    const win = windows.open_windows[wid];
    const isCurrent = () => windows._isWindowCurrent(wid, win);
    let url;
    try {
      await this._waitForCapture(win.ready, signal);
      if(signal?.aborted) return false;
      windows._requireCurrentWindow(wid, win);
      url = await this._waitForCapture(this._host.editorLocation?.(file_path, type, win._closedSignal()), signal);
      if(signal?.aborted) return false;
      windows._requireCurrentWindow(wid, win);
      await this._waitForCapture(windows._waitForWindowCondition(wid, () => !!win.context.presentation_editor), signal);
      if(signal?.aborted) return false;
      windows._requireCurrentWindow(wid, win);
      const context = win.context;
      let fullscreen = false;
      const toggle = () => {
        if(!isCurrent()) return;
        fullscreen = !fullscreen;
        context.fullscreen = fullscreen;
        win.setFullscreen(fullscreen);
        context.document.body.classList.toggle('fullscreen', fullscreen);
      };
      this._host.bindEditor?.(context, toggle);
      context.document.addEventListener('keydown', event => {
        if(event.key === 'F11') {
          toggle();
        }
      });
      context.presentation_editor.setPath(file_path, url);
      await this._waitForCapture(win.setTitle(file_path + ' - ' + this.jsl.inter.lang.currentString(515)), signal);
      if(signal?.aborted) return false;
      windows._requireCurrentWindow(wid, win);
      return context;
    } catch(error) {
      if(!signal?.aborted && isCurrent()) await win.close();
      throw error;
    } finally {
      if(signal?.aborted && isCurrent()) await win.close();
    }
  }

  /**
   * Updates generated presentation internal files to the latest JSLAB runtime.
   * @param {String} file_path - Absolute or relative path to the presentation directory.
   * @returns {*}
   */
  updatePresentation(file_path) {
    file_path = this._getPath('updatePresentation', file_path);
    if(file_path instanceof (this.jsl._Promise || Promise)) {
      return file_path.then(path => path ? this.updatePresentation(path) : false);
    }
    if(!file_path) {
      return false;
    }
    if(this._checkPresentation('updatePresentation', file_path)) {
      var mode = this._getPresentationMode(file_path);
      this._setPresentationMode(file_path, mode);
      this._updatePresentationBackend(file_path);
      if(mode == 'standalone') {
        this._applyStandalonePresentationState(file_path);
      } else {
        this._applyOnlinePresentationState(file_path);
      }
    }
  }

  /**
   * Creates a new presentation project on disk and optionally opens it in the editor.
   * @param {String} file_path - Target directory where the presentation project will be created.
   * @param {Object} [opts_in] Extra options
   * @param {Boolean} [open_editor=true] - If true, automatically opens the new project in the editor.
   * @returns {*}
   */
  createPresentation(file_path, opts_in = {}, open_editor = true) {
    file_path = this._getPath('createPresentation', file_path);
    if(file_path instanceof (this.jsl._Promise || Promise)) {
      return file_path.then(path => path ? this.createPresentation(path, opts_in, open_editor) : false);
    }
    if(!file_path) {
      return false;
    }
    var presentation_config = {
      "jslab_version": this.jsl.context.version,
      "slide_width": 1920,
      "slide_height": 1080,
      "presentation_mode": "online",
      ...opts_in
    };
    this.jsl.inter.env.makeDirectory(file_path);
    this.jsl.inter.env.makeDirectory(this.jsl.inter.env.pathJoin(file_path, 'res/'));
    this.jsl.inter.env.makeDirectory(this.jsl.inter.env.pathJoin(file_path, 'res/internal/'));

    this._writePresentationRuntime(file_path, presentation_config);
    this.jsl.inter.file_system.copyFile(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'css/presentation.css'),
      this.jsl.inter.env.pathJoin(file_path, 'res/internal/presentation.css'));

    this.jsl.inter.file_system.writeFile(this.jsl.inter.env.pathJoin(file_path, 'main.css'), '');
    this.jsl.inter.file_system.writeFile(this.jsl.inter.env.pathJoin(file_path, 'main.js'), '');
    this.jsl.inter.file_system.writeFile(this.jsl.inter.env.pathJoin(file_path, 'res/internal/config.json'), JSON.stringify(presentation_config, false, 2));

    var presentation_scripts = '';
    var presentation_stylesheets = '';
    if(opts_in.hasOwnProperty('modules')) {
      var handled = new Set();
      for(var module of opts_in.modules) {
        var module = (module === 'plot-json') ? 'plot' : module;
        if(handled.has(module)) {
          continue;
        }
        handled.add(module);

        if(module == 'img-pdf') {
          this.jsl.inter.file_system.copyFile(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/pdfjs-dist-3.11.174/pdf.min.js'), this.jsl.inter.env.pathJoin(file_path, 'res/pdf.min.js'));
          this.jsl.inter.file_system.copyFile(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/pdfjs-dist-3.11.174/pdf.worker.min.js'), this.jsl.inter.env.pathJoin(file_path, 'res/pdf.worker.min.js'));
        } else if(module == 'plot') {
          this.jsl.inter.file_system.copyFile(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/plotly-3.3.0/plotly-3.3.0.min.js'), this.jsl.inter.env.pathJoin(file_path, 'res/plotly-3.3.0.min.js'));
        } else if(module == 'ui') {
          this.jsl.inter.file_system.copyFile(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'css/ui.css'), this.jsl.inter.env.pathJoin(file_path, 'res/ui.css'));
          this.jsl.inter.file_system.copyFile(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'js/windows/ui.js'), this.jsl.inter.env.pathJoin(file_path, 'res/ui.js'));
          presentation_stylesheets += `
  <link rel="stylesheet" type="text/css" href="./res/ui.css" />
`;
          presentation_scripts += `
  <script type="text/javascript" src="./res/ui.js"></script>
`;
        } else if(module == 'latex') {
          this.jsl.inter.file_system.copyFile(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'js/windows/mathjax-config.js'), this.jsl.inter.env.pathJoin(file_path, 'res/mathjax-config.js'));
          this.jsl.inter.file_system.copyFolder(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/MathJax-3.2.0'), this.jsl.inter.env.pathJoin(file_path, 'res/MathJax-3.2.0'));
        } else if(module == 'scene-3d-json') {
          this.jsl.inter.file_system.copyFolder(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/three.js-r162'), this.jsl.inter.env.pathJoin(file_path, 'res/three.js-r162'));
        }
      }
    }
    var html = this.jsl.inter.env.readFileSync(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'html/presentation.html')).toString();
    html = html.replace('%presentation_scripts%', presentation_scripts);
    html = html.replace('%presentation_stylesheets%', presentation_stylesheets);
    this._writePresentationGlobals(file_path, opts_in.modules);
    this.jsl.inter.file_system.writeFile(this.jsl.inter.env.pathJoin(file_path, 'index.html'), html);

    if(open_editor) {
      return this.editPresentation(file_path);
    }

    return true;
  }

  /**
   * Packages an existing presentation directory into a ZIP archive beside it.
   * @param {String} file_path - Path to the presentation directory to be archived.
   * @returns {*}
   */
  packPresentation(file_path) {
    file_path = this._getPath('packPresentation', file_path);
    if(file_path instanceof (this.jsl._Promise || Promise)) {
      return file_path.then(path => path ? this.packPresentation(path) : false);
    }
    if(!file_path) {
      return false;
    }
    if(this._checkPresentation('packPresentation', file_path)) {
      var dest = this.jsl.inter.env.pathResolve(this.jsl.inter.env.pathJoin(file_path, '..', this.jsl.inter.env.pathBaseName(file_path) + '.zip'));
      this.jsl.inter.env.execSync(`"${this.jsl.inter.env.bin7zip}" a -tzip "${dest}" "${this.jsl.inter.env.pathJoin(file_path, '*')}"`);
      this.jsl.inter.env.disp('@packPresentation: ' + this.jsl.inter.lang.string(241) + dest);
    }
  }

  /**
   * Converts an existing presentation to standalone presentation.
   * @param {String} file_path - Path to the presentation directory to be archived.
   * @returns {*}
   */
  makeStandalonePresentation(file_path) {
    file_path = this._getPath('makeStandalonePresentation', file_path);
    if(file_path instanceof (this.jsl._Promise || Promise)) {
      return file_path.then(path => path ? this.makeStandalonePresentation(path) : false);
    }
    if(!file_path) {
      return false;
    }
    if(this._checkPresentation('makeStandalonePresentation', file_path)) {
      this._setPresentationMode(file_path, 'standalone');
      this._updatePresentationBackend(file_path);
      this._applyStandalonePresentationState(file_path);
    }
  }

  /**
   * Restores a standalone-cleaned presentation back to the normal server-backed form.
   * @param {String} file_path - Path to the presentation directory.
   * @returns {*}
   */
  makeOnlinePresentation(file_path) {
    file_path = this._getPath('makeOnlinePresentation', file_path);
    if(file_path instanceof (this.jsl._Promise || Promise)) {
      return file_path.then(path => path ? this.makeOnlinePresentation(path) : false);
    }
    if(!file_path) {
      return false;
    }
    if(this._checkPresentation('makeOnlinePresentation', file_path)) {
      var resources = this._readPresentationResourceFlags(file_path);
      if(this._host.standalone_bundles) {
        this._restoreStandaloneBufferedAssets(file_path);
        this._restorePresentationModuleResources(file_path, resources);
      }
      this._setPresentationMode(file_path, 'online');
      this._updatePresentationBackend(file_path);
      this._applyOnlinePresentationState(file_path);
    }
  }

  /**
   * Converts an presentation to PDF format.
   * @param {String} file_path - Path to the presentation directory.
   * @param {Boolean} run_make_standalone - Whether to run makeStandalonePresentation method or not.
   * @returns {Promise<void>}
   */
  async presentationToPdf(file_path, run_make_standalone = true) {
    const workspace = this.jsl.inter.execution?.signal();
    file_path = await this._waitForCapture(this._getPath('presentationToPdf', file_path), workspace);
    if(file_path && this._checkPresentation('presentationToPdf', file_path)) {
      if(run_make_standalone) {
        await this.makeStandalonePresentation(file_path);
      }
      const opening = this.openPresentation(file_path, 'standalone').then(async win => {
        if(workspace?.aborted && win && !win.closed) await (win.getWindow?.() || win).close();
        return win;
      });
      const win = await this._waitForCapture(opening, workspace);
      if(!win) {
        return;
      }
      const windows = this.jsl.inter.windows;
      const owner = win.getWindow?.() || windows.open_windows?.[win.wid];
      const wid = owner?.wid ?? win.wid;
      const managed = owner || win;
      const close_signal = owner?._closedSignal?.();
      const signal = workspace && close_signal ? AbortSignal.any([workspace, close_signal]) : workspace || close_signal;
      const ownsWindow = () => (!owner || windows._isWindowCurrent(wid, owner)) && !win.closed;
      const isCurrent = () => !signal?.aborted && ownsWindow();
      let pdf;
      try {
        if(!isCurrent()) return;
        const view = this._host.embedded_preview ?
          await this._waitForCapture(this._host.getCaptureContext(win, wid), signal) : win;
        if(!isCurrent()) return;
        const p = view.presentation;
        if(p.open_mode_error) throw new Error(p.open_mode_error);
        p._interpolateAllSlides();
        await this._waitForCapture(managed.setSize(p.config.slide_width, p.config.slide_height), signal);
        if(!isCurrent()) return;
        await this._waitForCapture(this.jsl.inter.waitMSeconds(200), signal);
        if(!isCurrent()) return;
        await this._waitForCapture(managed.setOpacity(0), signal);
        for(let i = 0; i < p.total_slides; i++) {
          if(!isCurrent()) return;
          p.setSlide(i);
          await this._waitForSlide(view, p.slides[i], isCurrent, signal);
          if(!isCurrent()) return;
          await this._waitForCapture(this.jsl.inter.waitMSeconds(1), signal);
        }
        if(!isCurrent()) return;
        p.setSlide(0);
        const capture = await this._waitForCapture(windows.printWindowToPdf(wid, {
          ...(this._host.embedded_preview ? { presentation: true } : {}),
          margins: { top: 0, right: 0, bottom: 0, left: 0 },
          printBackground: true,
          landscape: false,
          pageSize: {
            width: p.config.slide_width / 96,
            height: p.config.slide_height / 96
          }
        }), signal);
        if(isCurrent()) pdf = capture;
      } catch(error) {
        if(isCurrent()) throw error;
      } finally {
        if(ownsWindow()) await managed.close();
      }
      if(!pdf || workspace?.aborted) return;
      const name = this.jsl.inter.env.pathBaseName(file_path);
      const dest = this.jsl.inter.env.pathJoin(file_path, name + '.pdf');
      if(this.jsl.inter.file_system.writeFile(dest, pdf) === false) return;
      this.jsl.inter.env.disp('@presentationToPdf: ' + this.jsl.inter.lang.string(244) + dest);
    }
  }

  /**
   * Releases a capture wait on cancellation and observes late renderer rejections.
   * @param {*} value Running operation or completed value.
   * @param {AbortSignal} [signal] Lifetime of the capture.
   * @returns {*} Operation or a promise that resolves to undefined on cancellation.
   */
  _waitForCapture(value, signal) {
    return PRDC_JSLAB_EXECUTION.waitForOperation(value, signal, this.jsl._Promise || Promise);
  }

  /**
   * Waits for slide elements to be loaded
   * @param {Window} win - Window context with presentation.
   * @param {HTMLElement} slide - HTML element of slide.
   * @param {Function} isCurrent Checks whether the preview still owns its window.
   * @param {AbortSignal} [signal] Lifetime of the capture.
   * @returns {Promise<void>}
   */
  async _waitForSlide(win, slide, isCurrent, signal) {
    const inNotes = PRDC_JSLAB_PRESENTATION_CONTENT.isInsideNotes;
    const videos = Array.from(slide.querySelectorAll('video')).filter(video => !inNotes(video));
    const NativePromise = this.jsl._Promise || Promise;
    await NativePromise.all(videos.map(video => this._waitForVideo(video, 2000, isCurrent, signal)));
    if(!isCurrent()) return;
    if(typeof win.presentation.waitForSlideReadyForCapture === 'function') {
      await this._waitForCapture(win.presentation.waitForSlideReadyForCapture(slide), signal);
    } else {
      // Older generated viewers expose loading flags only.
      const elements = Array.from(slide.querySelectorAll('img-pdf, plot-json, scene-3d-json'))
        .filter(element => !inNotes(element));
      const deadline = Date.now() + 5000;
      while(isCurrent() && Date.now() < deadline && elements.some(element => !element._finished_loading && !element._render_failed)) {
        await this._waitForCapture(this.jsl.inter.waitMSeconds(25), signal);
      }
    }

    if(isCurrent()) await this._replaceCanvases(win, slide, isCurrent, signal);
  }

  /**
   * Waits for video elements to be loaded
   * @param {HTMLVideoElement} video Video element.
   * @param {number} [timeout_ms=2000] Time allowed for data and a decoded frame.
   * @param {Function} [isCurrent] Checks whether playback still belongs to the active preview.
   * @param {AbortSignal} [signal] Lifetime of the capture.
   * @returns {Promise<void>}
   */
  async _waitForVideo(video, timeout_ms = 2000, isCurrent = () => true, signal) {
    if(signal?.aborted || !isCurrent() || video.error) {
      return;
    }
    const deadline = Date.now() + timeout_ms;
    const ready = () => video.readyState >= video.HAVE_CURRENT_DATA;
    const NativePromise = this.jsl._Promise || Promise;
    let finishLoad;
    const loaded = new NativePromise((resolve, reject) => {
      let finished = false;
      const finish = finishLoad = () => {
        if(finished) return;
        finished = true;
        this.jsl._clearTimeout(timer);
        signal?.removeEventListener('abort', finish);
        try {
          video.removeEventListener('loadeddata', finish);
          video.removeEventListener('error', finish);
        } catch(error) {
          if(!signal?.aborted && isCurrent()) {
            reject(error);
            return;
          }
        }
        resolve();
      };
      const timer = this.jsl._setTimeout(finish, timeout_ms);
      video.addEventListener('loadeddata', finish);
      video.addEventListener('error', finish);
      signal?.addEventListener('abort', finish, { once: true });
      if(ready()) {
        finish();
      }
    });
    try {
      if(!ready() && video.preload === 'none') {
        video.preload = 'auto';
        video.load();
      }
      await loaded;
    } finally {
      finishLoad();
    }
    if(signal?.aborted || !isCurrent() || !ready() || video.error || Date.now() >= deadline) {
      return;
    }
    video.controls = false;
    video.muted = true;
    try {
      await new NativePromise((resolve, reject) => {
        let frame, finished = false;
        const finish = () => {
          if(finished) return;
          finished = true;
          this.jsl._clearTimeout(timer);
          signal?.removeEventListener('abort', finish);
          if(frame !== undefined) {
            try {
              video.cancelVideoFrameCallback?.(frame);
            } catch(error) {
              if(!signal?.aborted && isCurrent()) {
                reject(error);
                return;
              }
            }
          }
          resolve();
        };
        const timer = this.jsl._setTimeout(finish, Math.max(0, deadline - Date.now()));
        signal?.addEventListener('abort', finish, { once: true });
        if(typeof video.requestVideoFrameCallback === 'function') {
          try { frame = video.requestVideoFrameCallback(finish); } catch { finish(); }
        }
        NativePromise.resolve().then(() => !finished && isCurrent() && video.play()).then(() => {
          if(!isCurrent() || typeof video.requestVideoFrameCallback !== 'function') {
            finish();
          }
        }, finish);
      });
      if(!signal?.aborted && isCurrent() && typeof video.requestVideoFrameCallback !== 'function' && video.currentTime === 0) {
        video.currentTime = 0.05;
        video.currentTime = 0;
      }
    } finally {
      if(!signal?.aborted && isCurrent()) video.pause();
    }
  }

  /**
   * Replaces all canvases with static images.
   * @param {Window} win - Window context with presentation.
   * @param {HTMLElement} slide - HTML element of slide.
   * @param {Function} isCurrent Checks whether the preview still owns its window.
   * @param {AbortSignal} [signal] Lifetime of the capture.
   * @returns {Promise<void>}
   */
  async _replaceCanvases(win, slide, isCurrent, signal) {
    var plot_divs = Array.from(slide.querySelectorAll('.js-plotly-plot'))
      .filter(div => {
        var notes = div.closest('notes');
        return div.querySelector('canvas') &&
                             !(notes && notes.closest('slide'));
      });
    for(var plot_div of plot_divs) {
      if(!isCurrent()) return;
      var data_url;
      try {
        data_url = await this._waitForCapture(win.Plotly.toImage(plot_div, {
          format: 'png',
          width: plot_div.clientWidth  * win.devicePixelRatio,
          height: plot_div.clientHeight * win.devicePixelRatio
        }), signal);
      } catch(err) {}
      if(!isCurrent()) return;
      if(!data_url || !plot_div.parentNode) continue;

      var img = new win.Image();
      img.src = data_url;
      img.style.width  = (plot_div.style.width  || plot_div.width  + 'px');
      img.style.height = (plot_div.style.height || plot_div.height + 'px');
      img.style.maxWidth  = '100%';
      img.style.maxHeight = '100%';
      plot_div.parentNode.replaceChild(img, plot_div);
      await this._waitForCapture(this.jsl.inter.waitMSeconds(1), signal);
    }
  }

  /**
   * Rewrites generated presentation include blocks while preserving slide content.
   * @param {String} file_path - Path to presentation directory.
   * @returns {void}
   */
  _refreshPresentationHtmlIncludes(file_path) {
    var html_file = this.jsl.inter.env.pathJoin(file_path, 'index.html');
    if(!this.jsl.inter.file_system.existFile(html_file)) {
      return;
    }

    var html = this.jsl.inter.env.readFileSync(html_file).toString();
    var styles = '';
    var scripts = '';
    if(this.jsl.inter.file_system.existFile(
      this.jsl.inter.env.pathJoin(file_path, 'res', 'ui.css'))) {
      styles += '  <link rel="stylesheet" type="text/css" href="./res/ui.css" />\n';
    }
    if(this.jsl.inter.file_system.existFile(
      this.jsl.inter.env.pathJoin(file_path, 'res', 'ui.js'))) {
      scripts += '  <script type="text/javascript" src="./res/ui.js"></script>\n';
    }

    var css_block = `<!-- CSS files begin -->
${styles}  <link rel="stylesheet" type="text/css" href="./res/internal/presentation.css" />
  <link rel="stylesheet" type="text/css" href="./main.css" />
<!-- CSS files end -->`;
    var js_block = `<!-- JS files begin -->
  <script type="text/javascript" src="./res/internal/globals.js"></script>

${scripts}  <script type="text/javascript" src="./res/internal/presentation.js"></script>
  <script type="text/javascript" src="./main.js"></script>
<!-- JS files end -->`;

    html = html.replace(/<!-- CSS files begin -->[\s\S]*?<!-- CSS files end -->/,
      css_block);
    html = html.replace(/<!-- JS files begin -->[\s\S]*?<!-- JS files end -->/,
      js_block);
    this.jsl.inter.file_system.writeFile(html_file, html);
  }

  /**
   * Updates generated presentation backend files in an existing presentation.
   * @param {String} file_path - Path to presentation directory.
   * @returns {void}
   */
  _updatePresentationBackend(file_path) {
    var config_file = this.jsl.inter.env.pathJoin(file_path, 'res/internal/config.json');
    var presentation_config = {
      "jslab_version": this.jsl.context.version,
      "slide_width": 1920,
      "slide_height": 1080,
    };

    this.jsl.inter.env.makeDirectory(this.jsl.inter.env.pathJoin(file_path, 'res/'));
    this.jsl.inter.env.makeDirectory(this.jsl.inter.env.pathJoin(file_path, 'res/internal/'));

    if(this.jsl.inter.file_system.existFile(config_file)) {
      presentation_config = JSON.parse(this.jsl.inter.env.readFileSync(config_file).toString());
      presentation_config.jslab_version = this.jsl.context.version;
    }

    this._writePresentationRuntime(file_path, presentation_config);
    this.jsl.inter.file_system.writeFile(config_file, JSON.stringify(presentation_config, false, 2));
    this._refreshPresentationModuleResources(file_path);
    this._writePresentationGlobals(file_path);
    this.jsl.inter.file_system.copyFile(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'css/presentation.css'),
      this.jsl.inter.env.pathJoin(file_path, 'res/internal/presentation.css'));
    this._refreshPresentationHtmlIncludes(file_path);
    this._removePresentationServerExecutable(file_path);
  }

  /**
   * Returns whether a file contains the supplied text fragment.
   * @param {String} file_path
   * @param {String} marker
   * @returns {Boolean}
   */
  _fileContains(file_path, marker) {
    if(!this.jsl.inter.file_system.existFile(file_path)) {
      return false;
    }
    try {
      return this.jsl.inter.env.readFileSync(file_path).toString().includes(marker);
    } catch(err) {
      return false;
    }
  }

  /**
   * Refreshes generated presentation module resources when embedded versions differ.
   * @param {String} file_path - Path to presentation directory.
   * @returns {void}
   */
  _refreshPresentationModuleResources(file_path) {
    var res_path = this.jsl.inter.env.pathJoin(file_path, 'res');
    var plotly_current = this.jsl.inter.env.pathJoin(res_path, 'plotly-3.3.0.min.js');
    var plotly_legacy = this.jsl.inter.env.pathJoin(res_path, 'plotly-2.24.2.min.js');
    var pdf_min = this.jsl.inter.env.pathJoin(res_path, 'pdf.min.js');
    var pdf_worker = this.jsl.inter.env.pathJoin(res_path, 'pdf.worker.min.js');
    var mathjax_current = this.jsl.inter.env.pathJoin(res_path, 'MathJax-3.2.0', 'tex-mml-chtml.js');
    var mathjax_legacy = this.jsl.inter.env.pathJoin(res_path, 'tex-mml-chtml-3.2.0', 'tex-mml-chtml-3.2.0.js');
    var three_current = this.jsl.inter.env.pathJoin(res_path, 'three.js-r162', 'build', 'three.module.js');
    var three_root = this.jsl.inter.env.pathJoin(res_path, 'three.js-r162');
    var ui_css = this.jsl.inter.env.pathJoin(res_path, 'ui.css');
    var ui_js = this.jsl.inter.env.pathJoin(res_path, 'ui.js');
    var mathjax_config = this.jsl.inter.env.pathJoin(res_path, 'mathjax-config.js');

    var has_pdf = this.jsl.inter.file_system.existFile(pdf_min) ||
      this.jsl.inter.file_system.existFile(pdf_worker);
    if(has_pdf && !this._fileContains(pdf_min, 'apiVersion:"3.11.174"')) {
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/pdfjs-dist-3.11.174/pdf.min.js'),
        pdf_min);
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/pdfjs-dist-3.11.174/pdf.worker.min.js'),
        pdf_worker);
    }

    var has_plotly = this.jsl.inter.file_system.existFile(plotly_current) ||
      this.jsl.inter.file_system.existFile(plotly_legacy);
    if(has_plotly && !this.jsl.inter.file_system.existFile(plotly_current)) {
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/plotly-3.3.0/plotly-3.3.0.min.js'),
        plotly_current);
    }

    var has_mathjax = this.jsl.inter.file_system.existFile(mathjax_config) ||
      this.jsl.inter.file_system.existFile(mathjax_current) ||
      this.jsl.inter.file_system.existFile(mathjax_legacy);
    if(has_mathjax) {
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'js/windows/mathjax-config.js'),
        mathjax_config);
      if(!this.jsl.inter.file_system.existFile(mathjax_current) &&
          !this.jsl.inter.file_system.existFile(mathjax_legacy)) {
        this.jsl.inter.file_system.copyFolder(
          this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/MathJax-3.2.0'),
          this.jsl.inter.env.pathJoin(res_path, 'MathJax-3.2.0'));
      }
    }

    if(this.jsl.inter.file_system.existFile(three_current) ||
        this.jsl.inter.env.checkDirectory(three_root)) {
      if(!this.jsl.inter.file_system.existFile(three_current)) {
        this.jsl.inter.file_system.copyFolder(
          this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/three.js-r162'),
          three_root);
      }
    }

    if(this.jsl.inter.file_system.existFile(ui_css) ||
        this.jsl.inter.file_system.existFile(ui_js)) {
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'css/ui.css'),
        ui_css);
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'js/windows/ui.js'),
        ui_js);
    }

    if(this._hasStandaloneModuleBundles(file_path)) {
      this._bundleStandaloneModuleResources(file_path);
    }
  }

  /**
   * Returns exported resource module entry points that should be bundled for standalone mode.
   * @param {String} file_path - Path to presentation directory.
   * @returns {String[]}
   */
  _getStandaloneModuleEntries(file_path) {
    var { files: fs } = this._host;
    var modules = new Set();
    var obj = this;

    function addModule(specifier, source_file) {
      var module_path = obj._normalizeStandaloneModuleSpecifier(
        file_path, source_file, specifier);
      if(module_path) {
        modules.add(module_path);
      }
    }

    for(var js_file of this._getStandaloneRewriteJsFiles(file_path)) {
      var source = fs.readFileSync(js_file, 'utf8');
      var ast;
      try {
        ast = recast.parse(source, { parser: recast_babel_parser });
      } catch(err) {
        continue;
      }

      recast.types.visit(ast, {
        visitImportExpression(path_obj) {
          addModule(obj._getStandaloneModuleStringLiteral(path_obj.node.source), js_file);
          this.traverse(path_obj);
        },
        visitCallExpression(path_obj) {
          var callee = path_obj.node.callee;
          var name = '';
          if(callee && callee.type == 'Import') {
            addModule(obj._getStandaloneModuleStringLiteral(path_obj.node.arguments[0]), js_file);
          } else if(callee && callee.type == 'Identifier') {
            name = callee.name;
          } else if(callee && callee.type == 'MemberExpression' &&
              !callee.computed && callee.property &&
              callee.property.type == 'Identifier') {
            name = callee.property.name;
          }
          if(name == '__importPresentationModule' ||
              name == '_importResourceModule') {
            addModule(obj._getStandaloneModuleStringLiteral(path_obj.node.arguments[0]), js_file);
          }
          this.traverse(path_obj);
        }
      });
    }

    for(var module_path of this._getAutoGlobalModuleEntries(file_path)) {
      modules.add(module_path);
    }

    return Array.from(modules).sort();
  }

  /**
   * Returns standalone module entries needed by auto-loaded runtime globals used in presentation code.
   * @param {String} file_path - Path to presentation directory.
   * @returns {String[]}
   */
  _getAutoGlobalModuleEntries(file_path) {
    var { files: fs, paths: path } = this._host;
    var modules = new Set();
    var sources = [];
    var index_file = path.join(file_path, 'index.html');

    if(fs.existsSync(index_file)) {
      sources.push(fs.readFileSync(index_file, 'utf8'));
    }
    for(var js_file of this._getStandaloneRewriteJsFiles(file_path)) {
      try {
        sources.push(fs.readFileSync(js_file, 'utf8'));
      } catch(err) {}
    }


    for(var source of sources) {
      for(var [name, module_path] of Object.entries(auto_global_modules)) {
        var escaped = PRDC_JSLAB_TEXT.escapeRegExp(name);
        if(new RegExp("waitForGlobal\\(\\s*['\"]" + escaped + "['\"]\\s*\\)").test(source) ||
            new RegExp("\\bnew\\s+" + escaped + "\\s*\\(").test(source)) {
          modules.add(module_path);
        }
      }
    }

    return Array.from(modules).sort();
  }

  /**
   * Returns a static string literal value from a JS AST node when possible.
   * @param {Object} node - Babel/recast AST node.
   * @returns {(String|null)}
   */
  _getStandaloneModuleStringLiteral(node) {
    if(!node) {
      return null;
    }
    if(node.type == 'Literal' && typeof node.value == 'string') {
      return node.value;
    }
    if(node.type == 'StringLiteral') {
      return node.value;
    }
    if(node.type == 'TemplateLiteral' && node.expressions.length === 0 &&
        node.quasis.length === 1) {
      return node.quasis[0].value.cooked;
    }
    return null;
  }

  /**
   * Normalizes a referenced module specifier to a project-relative module path.
   * @param {String} file_path - Path to presentation directory.
   * @param {String} source_file - JavaScript file containing the reference.
   * @param {String} specifier - Referenced module path.
   * @returns {(String|null)}
   */
  _normalizeStandaloneModuleSpecifier(file_path, source_file, specifier) {
    var { files: fs, paths: path } = this._host;
    if(typeof specifier != 'string' || !specifier) {
      return null;
    }
    if(/^[A-Za-z][A-Za-z0-9+.-]*:/.test(specifier) || specifier.startsWith('//')) {
      return null;
    }

    var abs_path;
    if(specifier.startsWith('./res/') || specifier.startsWith('res/')) {
      abs_path = path.resolve(file_path, specifier.replace(/^\.\//, ''));
    } else if(specifier.startsWith('/res/')) {
      abs_path = path.resolve(file_path, '.' + specifier);
    } else {
      abs_path = path.resolve(path.dirname(source_file), specifier);
    }

    var rel_path = path.relative(file_path, abs_path).replace(/\\/g, '/');
    if(rel_path.startsWith('..') || path.isAbsolute(rel_path)) {
      return null;
    }
    if(!/\.m?js$/i.test(rel_path) ||
        rel_path.endsWith('.standalone.js') ||
        rel_path.endsWith('.buf.js')) {
      return null;
    }
    if(!fs.existsSync(abs_path)) {
      return null;
    }
    return './' + rel_path;
  }

  /**
   * Returns the bundled standalone output path for a resource module.
   * @param {String} module_path - Relative module path as used by the runtime.
   * @returns {String}
   */
  _getStandaloneBundlePath(module_path) {
    return PRDC_JSLAB_PRESENTATION_CONTENT.standaloneModulePath(module_path);
  }

  /**
   * Returns whether standalone bundles already exist in the exported presentation.
   * @param {String} file_path - Path to presentation directory.
   * @returns {Boolean}
   */
  _hasStandaloneModuleBundles(file_path) {
    var { files: fs, paths: path } = this._host;
    return this._getStandaloneModuleEntries(file_path).some((module_path) => {
      return fs.existsSync(path.resolve(file_path,
        this._getStandaloneBundlePath(module_path)));
    });
  }

  /**
   * Builds a stable global name for a bundled standalone module.
   * @param {String} module_path - Relative module path as used by the runtime.
   * @returns {String}
   */
  _getStandaloneModuleGlobalName(module_path) {
    return 'JSLAB_STANDALONE_MODULE_' +
      module_path.replace(/[^A-Za-z0-9_$]+/g, '_');
  }

  /**
   * Returns whether a standalone module should reuse the shared THREE global.
   * @param {String} module_path - Relative module path as used by the runtime.
   * @returns {Boolean}
   */
  _usesSharedThreeBundle(module_path) {
    return module_path != './res/three.js-r162/build/three.module.js' &&
      module_path.startsWith('./res/three.js-r162/');
  }

  /**
   * Returns exported names from the embedded Three.js module.
   * @param {String} file_path - Path to presentation directory.
   * @returns {String[]}
   */
  _getStandaloneThreeExportNames(file_path) {
    var { files: fs, paths: path } = this._host;
    var three_module_path = path.resolve(
      file_path,
      'res',
      'three.js-r162',
      'build',
      'three.module.js'
    );
    if(!fs.existsSync(three_module_path)) {
      return [];
    }

    var stats = fs.statSync(three_module_path);
    var cache_key = three_module_path + ':' + stats.size + ':' + stats.mtimeMs;
    if(this.three_export_cache.has(cache_key)) {
      return this.three_export_cache.get(cache_key);
    }

    var source = fs.readFileSync(three_module_path, 'utf8');
    var ast = recast.parse(source, { parser: recast_babel_parser });
    var names = new Set();
    var obj = this;

    recast.types.visit(ast, {
      visitExportNamedDeclaration(path_obj) {
        var node = path_obj.node;
        if(node.declaration) {
          obj._collectExportedDeclarationNames(node.declaration, names);
        }
        node.specifiers.forEach(function(specifier) {
          var exported = specifier.exported || specifier.local;
          var name = obj._getExportedIdentifierName(exported);
          if(name) {
            names.add(name);
          }
        });
        return false;
      }
    });

    var exported_names = Array.from(names).filter(function(name) {
      return name != 'default';
    }).sort();
    this.three_export_cache.clear();
    this.three_export_cache.set(cache_key, exported_names);
    return exported_names;
  }

  /**
   * Collects exported names from an export declaration node.
   * @param {Object} declaration
   * @param {Set<String>} names
   * @returns {void}
   */
  _collectExportedDeclarationNames(declaration, names) {
    if(!declaration) {
      return;
    }

    switch(declaration.type) {
      case 'ClassDeclaration':
      case 'FunctionDeclaration':
      case 'TSDeclareFunction':
        if(declaration.id && declaration.id.name) {
          names.add(declaration.id.name);
        }
        break;
      case 'VariableDeclaration':
        declaration.declarations.forEach((declarator) => {
          this._collectPatternNames(declarator.id, names);
        });
        break;
    }
  }

  /**
   * Collects identifier names from a binding pattern.
   * @param {Object} pattern
   * @param {Set<String>} names
   * @returns {void}
   */
  _collectPatternNames(pattern, names) {
    if(!pattern) {
      return;
    }

    switch(pattern.type) {
      case 'Identifier':
        names.add(pattern.name);
        break;
      case 'ObjectPattern':
        pattern.properties.forEach((prop) => {
          if(prop.type == 'RestElement') {
            this._collectPatternNames(prop.argument, names);
          } else {
            this._collectPatternNames(prop.value || prop.argument, names);
          }
        });
        break;
      case 'ArrayPattern':
        pattern.elements.forEach((element) => {
          this._collectPatternNames(element, names);
        });
        break;
      case 'AssignmentPattern':
        this._collectPatternNames(pattern.left, names);
        break;
      case 'RestElement':
        this._collectPatternNames(pattern.argument, names);
        break;
    }
  }

  /**
   * Returns an exported identifier name from an AST node when possible.
   * @param {Object} node
   * @returns {(String|null)}
   */
  _getExportedIdentifierName(node) {
    if(!node) {
      return null;
    }
    if(node.type == 'Identifier') {
      return node.name;
    }
    if(node.type == 'StringLiteral' || node.type == 'Literal') {
      return typeof node.value == 'string' ? node.value : null;
    }
    return null;
  }

  /**
   * Writes a temporary ES module shim that maps bare `three` imports to the
   * shared runtime THREE global.
   * @param {String} file_path - Path to presentation directory.
   * @param {String} temp_dir - Temporary directory for standalone build files.
   * @returns {(String|null)}
   */
  _writeStandaloneThreeShim(file_path, temp_dir) {
    var { files: fs, paths: path } = this._host;
    var export_names = this._getStandaloneThreeExportNames(file_path);
    if(!export_names.length) {
      return null;
    }

    var shim_path = path.join(temp_dir, 'three-global-shim.js');
    var lines = [
      'var __three = globalThis.THREE || (globalThis.window && globalThis.window.THREE);',
      'if(!__three) {',
      '  throw new Error("THREE global is not loaded");',
      '}',
      'export default __three;'
    ];

    export_names.forEach(function(name) {
      if(/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
        lines.push('export const ' + name + ' = __three.' + name + ';');
      }
    });

    fs.writeFileSync(shim_path, lines.join('\n') + '\n', 'utf8');
    return shim_path;
  }

  /**
   * Bundles exported resource modules for standalone presentation mode.
   * @param {String} file_path - Path to presentation directory.
   * @param {*} [modules]
   * @returns {void}
   */
  _bundleStandaloneModuleResources(file_path, modules = this._getStandaloneModuleEntries(file_path)) {
    var { files: fs, paths: path } = this._host;
    var wanted_bundles = new Set();
    if(!modules.length) {
      this._removeStaleStandaloneBundles(file_path, wanted_bundles);
      return;
    }

    var temp_dir = this._host.createTempDirectory();
    try {
      var shared_three_shim = this._writeStandaloneThreeShim(file_path, temp_dir);
      for(var module_path of modules) {
        var entry_path = path.resolve(file_path, module_path);
        var bundle_path = path.resolve(file_path,
          this._getStandaloneBundlePath(module_path));
        var global_name = this._getStandaloneModuleGlobalName(module_path);
        wanted_bundles.add(bundle_path);

        var args = [
          entry_path,
          '--allow-overwrite',
          '--bundle',
          '--format=iife',
          '--global-name=' + global_name,
          '--log-level=silent',
          '--outfile=' + bundle_path,
          '--platform=browser',
          '--target=es2020',
          '--banner:js=window.__standalone_modules = window.__standalone_modules || {};',
          '--footer:js=window.__standalone_modules[' + JSON.stringify(module_path) +
            '] = ' + global_name + ';'
        ];
        if(shared_three_shim && this._usesSharedThreeBundle(module_path)) {
          args.push('--alias:three=' + shared_three_shim.replace(/\\/g, '/'));
        }
        this._host.bundle(args);
      }
    } finally {
      fs.rmSync(temp_dir, { recursive: true, force: true });
    }

    this._removeStaleStandaloneBundles(file_path, wanted_bundles);
  }

  /**
   * Returns asset paths that require .buf.js files in standalone mode.
   * @param {String} html
   * @returns {Set<String>}
   */
  _collectStandaloneBufferedAssets(html) {
    var reImagePdf = /<img-pdf\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    var rePlotJson = /<plot-json\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    var reScene3dJson = /<scene-3d-json\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;

    var assets = new Set();
    for(var re of [reImagePdf, rePlotJson, reScene3dJson]) {
      let m;
      while((m = re.exec(html)) !== null) {
        var rel = m[1].trim();
        if(rel) {
          assets.add(rel);
        }
      }
    }
    return assets;
  }

  /**
   * Removes stale .buf.js files and regenerates the currently needed ones.
   * @param {String} file_path - Path to presentation directory.
   * @param {Iterable<String>} assets - Asset paths referenced by standalone-only elements.
   * @returns {void}
   */
  _syncStandaloneBufferedAssets(file_path, assets) {
    var { files: fs, paths: path } = this._host;
    var wanted = new Set();
    for(var rel of assets) {
      var abs = path.resolve(file_path, rel);
      var buf_file = abs + '.buf.js';
      wanted.add(buf_file);
      if(fs.existsSync(abs)) {
        this._fileToBuffer(file_path, rel);
        fs.rmSync(abs, { force: true });
      }
    }

    this._visitPresentationFiles(file_path, (entry_path, entry) => {
      if(entry.name.endsWith('.buf.js') &&
          !wanted.has(entry_path)) {
        this._restoreStandaloneBufferedAsset(file_path, entry_path);
        fs.rmSync(entry_path, { force: true });
      }
    });
  }

  /**
   * Removes stale standalone module bundles.
   * @param {String} file_path - Path to presentation directory.
   * @param {Set<String>} wanted_bundles - Bundle files that must remain.
   * @returns {void}
   */
  _removeStaleStandaloneBundles(file_path, wanted_bundles) {
    var { files: fs, paths: path } = this._host;
    this._visitPresentationFiles(path.join(file_path, 'res'), (entry_path, entry) => {
      if(entry.name.endsWith('.standalone.js') &&
          !wanted_bundles.has(entry_path)) {
        fs.rmSync(entry_path, { force: true });
      }
    });
  }

  /**
   * Removes the standalone-unneeded portable server executable.
   * @param {String} file_path - Path to presentation directory.
   * @returns {void}
   */
  _removePresentationServerExecutable(file_path) {
    var { files: fs, paths: path } = this._host;
    var exe_file = path.join(file_path,
      this.jsl.inter.env.pathBaseName(file_path) + '.exe');
    if(fs.existsSync(exe_file)) {
      fs.rmSync(exe_file, { force: true });
    }
  }

  /**
   * Detects the current presentation mode.
   * @param {String} file_path - Path to presentation directory.
   * @returns {String}
   */
  _getPresentationMode(file_path) {
    var { files: fs, paths: path } = this._host;
    var config = this._readPresentationConfig(file_path);
    if(config.presentation_mode == 'standalone' ||
        config.presentation_mode == 'online') {
      return config.presentation_mode;
    }

    var found_standalone_artifact = false;
    function walk(dir_path) {
      if(found_standalone_artifact || !fs.existsSync(dir_path)) {
        return;
      }
      for(var entry of fs.readdirSync(dir_path, { withFileTypes: true })) {
        var entry_path = path.join(dir_path, entry.name);
        if(entry.isDirectory()) {
          walk(entry_path);
          if(found_standalone_artifact) {
            return;
          }
        } else if(entry.isFile() &&
            (entry.name.endsWith('.buf.js') ||
            entry.name.endsWith('.standalone.js'))) {
          found_standalone_artifact = true;
          return;
        }
      }
    }
    walk(file_path);
    if(found_standalone_artifact) {
      return 'standalone';
    }

    return 'online';
  }

  /**
   * Persists the current presentation mode into config.json.
   * @param {String} file_path - Path to presentation directory.
   * @param {String} mode - Presentation mode.
   * @returns {void}
   */
  _setPresentationMode(file_path, mode) {
    var { files: fs, paths: path } = this._host;
    var config_file = path.join(file_path, 'res', 'internal', 'config.json');
    var config = this._readPresentationConfig(file_path);
    config.presentation_mode = mode;
    fs.mkdirSync(path.dirname(config_file), { recursive: true });
    fs.writeFileSync(config_file, JSON.stringify(config, false, 2), 'utf8');
  }

  /**
   * Reads generated presentation config.json.
   * @param {String} file_path - Path to presentation directory.
   * @returns {Object}
   */
  _readPresentationConfig(file_path) {
    var { files: fs, paths: path } = this._host;
    var config_file = path.join(file_path, 'res', 'internal', 'config.json');
    if(!fs.existsSync(config_file)) {
      return {};
    }
    try {
      return JSON.parse(fs.readFileSync(config_file, 'utf8'));
    } catch(err) {
      return {};
    }
  }

  /**
   * Applies standalone-only generated state after backend refresh.
   * @param {String} file_path - Path to presentation directory.
   * @returns {void}
   */
  _applyStandalonePresentationState(file_path) {
    if(!this._host.standalone_bundles) {
      return;
    }
    this._bundleStandaloneModuleResources(file_path);
    this._rewriteStandaloneImports(file_path);
    var html_file = this.jsl.inter.env.pathJoin(file_path, 'index.html');
    var html = this.jsl.inter.env.readFileSync(html_file).toString();

    this._syncStandaloneBufferedAssets(
      file_path,
      this._collectStandaloneBufferedAssets(html)
    );
    this._removePresentationServerExecutable(file_path);
  }

  /**
   * Applies online-only generated state after backend refresh.
   * @param {String} file_path - Path to presentation directory.
   * @returns {void}
   */
  _applyOnlinePresentationState(file_path) {
    if(!this._host.standalone_bundles) {
      return;
    }
    this._bundleStandaloneModuleResources(
      file_path,
      this._getAutoGlobalModuleEntries(file_path)
    );
    this._syncStandaloneBufferedAssets(file_path, []);
    this._removePresentationServerExecutable(file_path);
  }

  /**
   * Reads persisted presentation resource flags from generated globals.
   * @param {String} file_path - Path to presentation directory.
   * @returns {Object}
   */
  _readPresentationResourceFlags(file_path) {
    var { files: fs, paths: path } = this._host;
    var globals_file = path.join(file_path, 'res', 'internal', 'globals.js');
    if(!fs.existsSync(globals_file)) {
      return {};
    }
    var source = fs.readFileSync(globals_file, 'utf8');
    var match = source.match(/window\.presentation_resources\s*=\s*(\{[\s\S]*?\});/);
    if(!match) {
      return {};
    }
    try {
      return JSON.parse(match[1]);
    } catch(err) {
      return {};
    }
  }

  /**
   * Restores raw asset files from standalone .buf.js wrappers.
   * @param {String} file_path - Path to presentation directory.
   * @returns {void}
   */
  _restoreStandaloneBufferedAssets(file_path) {
    this._visitPresentationFiles(file_path, (entry_path, entry) => {
      if(entry.name.endsWith('.buf.js')) {
        this._restoreStandaloneBufferedAsset(file_path, entry_path);
      }
    });
  }

  /**
   * Restores one buffered asset when its original file is absent.
   * @param {string} file_path Project directory.
   * @param {string} buffer_path Generated wrapper path.
   * @returns {void}
   */
  _restoreStandaloneBufferedAsset(file_path, buffer_path) {
    const { files: fs, paths: path } = this._host;
    const match = fs.readFileSync(buffer_path, 'utf8').match(/registerFile\("([^"]+)",\s*"([^"]*)"\);?/);
    if(!match) return;
    const asset_path = path.resolve(file_path, decodeURIComponent(match[1]));
    if(path.resolve(buffer_path) !== asset_path + '.buf.js' || fs.existsSync(asset_path)) return;
    const data = typeof Buffer === 'undefined' ? Uint8Array.from(atob(match[2]), byte => byte.charCodeAt(0)) :
      Buffer.from(match[2], 'base64');
    fs.writeFileSync(asset_path, data);
  }

  /**
   * Restores presentation module resources from persisted flags.
   * @param {String} file_path - Path to presentation directory.
   * @param {Object} resources - Persisted presentation resource flags.
   * @returns {void}
   */
  _restorePresentationModuleResources(file_path, resources = {}) {
    var res_path = this.jsl.inter.env.pathJoin(file_path, 'res');
    if(resources.pdfjs) {
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/pdfjs-dist-3.11.174/pdf.min.js'),
        this.jsl.inter.env.pathJoin(res_path, 'pdf.min.js'));
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/pdfjs-dist-3.11.174/pdf.worker.min.js'),
        this.jsl.inter.env.pathJoin(res_path, 'pdf.worker.min.js'));
    }
    if(resources.plotly) {
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/plotly-3.3.0/plotly-3.3.0.min.js'),
        this.jsl.inter.env.pathJoin(res_path, 'plotly-3.3.0.min.js'));
    }
    if(resources.mathjax) {
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'js/windows/mathjax-config.js'),
        this.jsl.inter.env.pathJoin(res_path, 'mathjax-config.js'));
      this.jsl.inter.file_system.copyFolder(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/MathJax-3.2.0'),
        this.jsl.inter.env.pathJoin(res_path, 'MathJax-3.2.0'));
    }
    if(resources.three) {
      this.jsl.inter.file_system.copyFolder(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'lib/three.js-r162'),
        this.jsl.inter.env.pathJoin(res_path, 'three.js-r162'));
    }
    if(resources.ui) {
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'css/ui.css'),
        this.jsl.inter.env.pathJoin(res_path, 'ui.css'));
      this.jsl.inter.file_system.copyFile(
        this.jsl.inter.env.pathJoin(this.jsl.app_path, 'js/windows/ui.js'),
        this.jsl.inter.env.pathJoin(res_path, 'ui.js'));
    }
  }

  /**
   * Removes standalone-only generated artifacts after restoring the online version.
   * @param {String} file_path - Path to presentation directory.
   * @returns {void}
   */
  _removeStandaloneGeneratedArtifacts(file_path) {
    this._removeStaleStandaloneBundles(file_path, new Set());
    this._syncStandaloneBufferedAssets(file_path, []);
  }

  /**
   * Returns JavaScript files that should have dynamic imports rewritten for standalone mode.
   * @param {String} file_path - Path to presentation directory.
   * @returns {String[]}
   */
  _getStandaloneRewriteJsFiles(file_path) {
    var { files: fs, paths: path } = this._host;
    var skip_dirs = new Set([
      path.resolve(file_path, 'res', 'MathJax-3.2.0'),
      path.resolve(file_path, 'res', 'tex-mml-chtml-3.2.0'),
      path.resolve(file_path, 'res', 'three.js-r162'),
    ]);
    var files = [];

    function walk(dir_path) {
      if(skip_dirs.has(dir_path)) {
        return;
      }
      for(var entry of fs.readdirSync(dir_path, { withFileTypes: true })) {
        var entry_path = path.join(dir_path, entry.name);
        if(entry.isDirectory()) {
          walk(entry_path);
        } else if(entry.isFile() && entry.name.endsWith('.js') &&
            entry_path != path.join(file_path, 'res', 'internal', 'globals.js') &&
            !entry.name.endsWith('.min.js') &&
            !entry.name.endsWith('.standalone.js') &&
            !entry.name.endsWith('.module.js') &&
            !entry.name.endsWith('.buf.js')) {
          files.push(entry_path);
        }
      }
    }

    walk(file_path);
    files.sort();
    return files;
  }

  /**
   * Rewrites dynamic imports in exported presentation scripts to standalone-aware loader calls.
   * @param {String} file_path - Path to presentation directory.
   * @returns {void}
   */
  _rewriteStandaloneImports(file_path) {
    var { files: fs } = this._host;
    var js_files = this._getStandaloneRewriteJsFiles(file_path);
    var b = recast.types.builders;

    for(var js_file of js_files) {
      var source = fs.readFileSync(js_file, 'utf8');
      var ast;
      try {
        ast = recast.parse(source, { parser: recast_babel_parser });
      } catch(err) {
        continue;
      }

      var changed = false;
      recast.types.visit(ast, {
        visitImportExpression(path_obj) {
          changed = true;
          path_obj.replace(
            b.callExpression(
              b.memberExpression(
                b.identifier('window'),
                b.identifier('__importPresentationModule'),
                false
              ),
              [path_obj.node.source]
            )
          );
          return false;
        },
        visitCallExpression(path_obj) {
          if(path_obj.node.callee &&
              path_obj.node.callee.type === 'Import') {
            changed = true;
            path_obj.replace(
              b.callExpression(
                b.memberExpression(
                  b.identifier('window'),
                  b.identifier('__importPresentationModule'),
                  false
                ),
                path_obj.node.arguments
              )
            );
            return false;
          }
          this.traverse(path_obj);
        }
      });

      if(changed) {
        fs.writeFileSync(js_file, recast.print(ast).code, 'utf8');
      }
    }
  }

  /**
   * Writes globals required by generated presentation runtime files.
   * @param {String} file_path - Path to presentation directory.
   * @param {*} modules
   * @returns {void}
   */
  _writePresentationGlobals(file_path, modules) {
    var handled = new Set((Array.isArray(modules) ? modules : []).map(function(module) {
      return module === 'plot-json' ? 'plot' : module;
    }));
    var resources = {
      pdfjs: handled.size ? handled.has('img-pdf') :
        this.jsl.inter.file_system.existFile(this.jsl.inter.env.pathJoin(file_path, 'res', 'pdf.min.js')),
      plotly: handled.size ? handled.has('plot') :
        this.jsl.inter.file_system.existFile(this.jsl.inter.env.pathJoin(file_path, 'res', 'plotly-3.3.0.min.js')) ||
        this.jsl.inter.file_system.existFile(this.jsl.inter.env.pathJoin(file_path, 'res', 'plotly-2.24.2.min.js')),
      mathjax: handled.size ? handled.has('latex') :
        this.jsl.inter.file_system.existFile(this.jsl.inter.env.pathJoin(file_path, 'res', 'mathjax-config.js')) ||
        this.jsl.inter.file_system.existFile(this.jsl.inter.env.pathJoin(file_path, 'res', 'MathJax-3.2.0', 'tex-mml-chtml.js')) ||
        this.jsl.inter.file_system.existFile(this.jsl.inter.env.pathJoin(file_path, 'res', 'tex-mml-chtml-3.2.0', 'tex-mml-chtml-3.2.0.js')),
      three: handled.size ? handled.has('scene-3d-json') :
        this.jsl.inter.file_system.existFile(this.jsl.inter.env.pathJoin(file_path, 'res', 'three.js-r162', 'build', 'three.module.js')),
      ui: handled.size ? handled.has('ui') :
        this.jsl.inter.file_system.existFile(this.jsl.inter.env.pathJoin(file_path, 'res', 'ui.js'))
    };
    this.jsl.inter.file_system.writeFile(this.jsl.inter.env.pathJoin(file_path, 'res/internal/globals.js'),
      this._buildPresentationGlobalsSource(resources));
  }

  /**
   * Resolves and returns a presentation directory path, prompting the user if necessary.
   * @param {String} method - Name of the calling method for error reporting.
   * @param {string|Promise<string>} [file_path] Candidate path supplied by the caller.
   * @returns {string|false|Promise<string|false>} Selected directory or false after cancellation.
   */
  _getPath(method, file_path) {
    const signal = this.jsl.inter.execution?.signal?.();
    const NativePromise = this.jsl._Promise || Promise;
    if(!file_path) {
      var options = {
        title: this.jsl.inter.lang.currentString(239),
        buttonLabel: this.jsl.inter.lang.currentString(231),
        properties: ['openDirectory'],
      };
      const selectionPath = selection => {
        if(signal?.aborted) return false;
        const selected = !selection?.canceled && (selection?.filePaths || selection)?.[0];
        if(!selected) {
          this.jsl.inter.env.error('@' + method + ': ' + this.jsl.inter.lang.string(119) + '.');
          return false;
        }
        return selected;
      };
      if(this.jsl.inter.env.getCapabilities?.().dialogs === false) {
        const pending = this._waitForCapture(this.jsl.inter.env.showOpenDialog(options), signal);
        return NativePromise.resolve(pending).then(selectionPath);
      }
      return selectionPath(this.jsl.inter.env.showOpenDialogSync(options));
    }
    const completion = PRDC_JSLAB_EXECUTION.callbackCompletion(file_path, NativePromise);
    if(completion) return this._waitForCapture(completion, signal).then(path => signal?.aborted ? false : path);
    return signal?.aborted ? false : file_path;
  }

  /**
   * Checks whether the supplied directory contains a valid presentation structure.
   * @param {String} method - Name of the calling method for error reporting.
   * @param {String} file_path - Path to the presentation directory to validate.
   * @returns {Boolean} True if the directory contains a `index.html` file, otherwise false.
   */
  _checkPresentation(method, file_path) {
    return PRDC_JSLAB_PRESENTATION_CONTENT.checkFolder(this.jsl, method, file_path);
  }

  /**
   * Starts or reuses the internal HTTP server that serves the presentation.
   * @param {String} file_path - Absolute path to the presentation directory.
   * @param {AbortSignal} [signal] Lifetime of the window using the desktop server.
   * @returns {Promise<String>} Resolves to the presentation URL.
   */
  _startPresentation(file_path, signal) {
    return this._host._startPresentation(file_path, signal);
  }

  /**
   * Stops the internal HTTP server for one presentation.
   * @param {String} file_path - Absolute or relative path to the presentation directory.
   * @returns {*}
   */
  _stopPresentationServer(file_path) {
    return this._host._stopPresentationServer(file_path);
  }

  /**
   * Convert file to JavaScript base64 buffer.
   * @param {String} file_path - Path to presentation.
   * @param {String} rel - Path to file.
   * @returns {void}
   */
  _fileToBuffer(file_path, rel) {
    var abs = this.jsl.inter.env.pathResolve(this.jsl.inter.env.pathJoin(file_path, rel));
    var bin = this._host.files.readFileSync(abs);
    let b64;
    if(typeof Buffer !== 'undefined' && Buffer.isBuffer(bin)) {
      b64 = bin.toString('base64');
    } else {
      const blocks = [];
      for(let offset = 0; offset < bin.length; offset += 8192) {
        blocks.push(String.fromCharCode(...bin.subarray(offset, offset + 8192)));
      }
      b64 = btoa(blocks.join(''));
    }
    var name = encodeURIComponent(rel.replace(/\\/g, "/"));
    const buffer_path = abs + '.buf.js';
    if(this.jsl.inter.env.checkDirectory(buffer_path) ||
        this.jsl.inter.file_system.writeFile(buffer_path, 'registerFile("' + name + '", "' + b64 + '");') === false) {
      throw new Error(this.jsl.inter.lang.string(117) + ' ' + buffer_path);
    }
  }

  /**
   * Writes the current portable viewer and its shared content implementation.
   * @param {string} file_path Presentation directory.
   * @param {Object} presentation_config Viewer settings.
   * @returns {void}
   */
  _writePresentationRuntime(file_path, presentation_config) {
    this.jsl.inter.file_system.writeFile(this.jsl.inter.env.pathJoin(file_path, 'res/internal/presentation.js'),
      this._buildPresentationRuntimeSource(presentation_config));
  }

  /**
   * Visits presentation files recursively without following non-directory entries.
   * @param {string} dir_path Directory to visit.
   * @param {Function} visit File callback.
   * @returns {void}
   */
  _visitPresentationFiles(dir_path, visit) {
    var { files: fs, paths: path } = this._host;
    if(!fs.existsSync(dir_path)) {
      return;
    }
    for(const entry of fs.readdirSync(dir_path, { withFileTypes: true })) {
      const entry_path = path.join(dir_path, entry.name);
      if(entry.isDirectory()) {
        this._visitPresentationFiles(entry_path, visit);
      } else if(entry.isFile()) {
        visit(entry_path, entry);
      }
    }
  }

  /**
   * Builds the current presentation runtime source with embedded config.
   * @param {Object} config
   * @returns {string|false}
   */
  _buildPresentationRuntimeSource(config) {
    var js_template = String(this.jsl.inter.env.readFileSync(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'js/windows/presentation-viewer.js'), 'utf8') || '');
    if(!js_template.length) {
      this.jsl.inter.env.error('@presentation: bundled presentation runtime is missing.');
      return false;
    }
    return PRDC_JSLAB_PRESENTATION_CONTENT.runtimeSource(js_template,
      String(this.jsl.inter.env.readFileSync(this.jsl.inter.env.pathJoin(this.jsl.app_path, 'js/windows/presentation-content.js'), 'utf8') || ''), config);
  }

  /**
   * Builds translated globals for an embedded or saved presentation.
   * @param {Object} resources Enabled viewer resources.
   * @returns {string} Viewer globals source.
   */
  _buildPresentationGlobalsSource(resources) {
    return PRDC_JSLAB_PRESENTATION_CONTENT.globalsSource(id => this.jsl.inter.lang.currentString(id), resources);
  }

}

exports.PRDC_JSLAB_LIB_PRESENTATION = PRDC_JSLAB_LIB_PRESENTATION;
