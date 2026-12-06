/**
 * @file JSLAB library presentation script
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for windows presentation operations.
 */
class PRDC_JSLAB_PRESENTATION_VIEWER_HELPER {

  /**
   * Checks whether presentation thumbnail mode.
   * @returns {*}
   */
  static isPresentationThumbnailMode() {
    return is_thumbnail_renderer || !!window.__JSLAB_PRESENTATION_THUMBNAIL_MODE__;
  }

  /**
   * Logs presentation render error.
   * @param {string} label Label.
   * @param {*} err Err.
   * @returns {void}
   */
  static logPresentationRenderError(label, err) {
    if(PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.isPresentationThumbnailMode()) {
      return;
    }
    console.error(label, err);
  }

  /**
   * Normalizes embedded resource path.
   * @param {*} rel_path Rel path.
   * @returns {*}
   */
  static normalizeEmbeddedResourcePath(rel_path) {
    return String(rel_path || '')
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/^\/+/, '');
  }

  /**
   * Resolves embedded resource url.
   * @param {*} rel_path Rel path.
   * @returns {*}
   */
  static resolveEmbeddedResourceUrl(rel_path) {
    var normalized = PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.normalizeEmbeddedResourcePath(rel_path);
    var lower_key;
    if(embedded_resource_map &&
        Object.prototype.hasOwnProperty.call(embedded_resource_map, normalized)) {
      return embedded_resource_map[normalized];
    }
    lower_key = normalized.toLowerCase();
    if(embedded_resource_map &&
        Object.prototype.hasOwnProperty.call(embedded_resource_map, lower_key)) {
      return embedded_resource_map[lower_key];
    }
    return '';
  }

  /**
   * Loads file from buffer
   * @param {AbortSignal} [signal] Cancels an outstanding buffer script.
   * @param {string} buf_url – URL to buffered file.
   * @returns {Promise<*>}
   */
  static async loadFileBuf(buf_url, signal) {
    signal?.throwIfAborted();
    var name = encodeURIComponent(buf_url);
    var resolved = PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.resolveEmbeddedResourceUrl(buf_url + '.buf.js');
    if(window.file_buffers[name]) {
      return Promise.resolve(window.file_buffers[name]);
    }
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = resolved.length ? resolved : (buf_url + '.buf.js');
      const cleanup = () => {
        signal?.removeEventListener('abort', abort);
        s.onload = s.onerror = null;
        s.remove();
      };
      const abort = () => {
        cleanup();
        reject(signal.reason);
      };
      s.onload = () => {
        cleanup();
        resolve(window.file_buffers[name]);
      };
      s.onerror = () => {
        cleanup();
        reject(new Error('Failed to load buffered file: ' + buf_url));
      };
      signal?.addEventListener('abort', abort, { once: true });
      try {
        document.head.appendChild(s);
      } catch(error) {
        cleanup();
        reject(error);
      }
    });
  }
}


window.file_buffers = {};
var has_node = typeof window.process === 'object' &&
   !!(window.process.versions && window.process.versions.electron);
if(has_node) {
  var { ipcRenderer } = require('electron');
}

var is_iframe = window.parent != window;
var url_search_params = new URLSearchParams(window.location.search);
var explicit_lazy = url_search_params.has('lazy');
var is_lazy = !url_search_params.has('eager');
var allow_lazy_preload = !explicit_lazy || url_search_params.has('preload');
var is_embedded_web = !!window.__JSLAB_PRESENTATION_EMBEDDED__;
var has_hash_sync = window.location.protocol != 'file:' && !is_embedded_web;
var embedded_resource_map = window.__JSLAB_PRESENTATION_RESOURCE_MAP__ || null;
var embedded_resource_base = window.__JSLAB_PRESENTATION_BASE_URL__ || '';
var is_thumbnail_renderer = typeof navigator != 'undefined' &&
  /presentation-editor-thumbnail/i.test(navigator.userAgent || '');


var auto_global_modules = Object.freeze({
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
 * Stores file buffer.
 * @param {string} file_path The key for the file.
 * @param {ArrayBuffer} data The file contents.
 */
window.registerFile = function(file_path, data) {
  window.file_buffers[file_path] = atob(data);
};


/**
 * Class for JSLAB presentation.
 */
class PRDC_JSLAB_PRESENTATION_VIEWER {

  /**
   * Initializes an instance of the PRDC_JSLAB_PRESENTATION_VIEWER class.
   */
  constructor() {
    var obj = this;

    this.config = %presentation_config%;
    this.slides_cont = document.getElementById('slides-cont');
    this._normalizeLayoutHelpers(this.slides_cont);
    this._prepareSlideNotes(this.slides_cont);
    this.slides = document.querySelectorAll('slide');
    this.current_slide = -1;
    this.total_slides = this.slides.length;
    this._interpolated = new WeakSet();
    this._animating = false;
    this._resource_promises = {};
    this._failed_resources = new Set();
    this._next_slide_preload_token = 0;
    this._next_slide_preload_job = undefined;
    this._lifetime = new AbortController();
    window.addEventListener('beforeunload', () => this._close(), { once: true });
    window.__JSLAB_RENDERER_CLOSE__ = () => this._close();

    const style = document.createElement('style');
    style.textContent = `
    @media print {
      slide {
        display: block !important;
        width : ${this.config.slide_width}px;
        height: ${this.config.slide_height}px;
      }
    }`;
    document.head.appendChild(style);

    this.open_mode_error = this._getOpenModeError();
    if(this.open_mode_error) {
      this._showOpenModeError(this.open_mode_error);
      return;
    }

    this._buildSlideNav();
    this.stopwatch = new PRDC_JSLAB_PRESENTATION_STOPWATCH();

    this._validTransitions = new Set([
      'none', 'fade', 'zoom',
      'cover', 'uncover',
      'flip', 'flip-x', 'flip-y',
      'slide', 'slide-left', 'slide-right', 'slide-up', 'slide-down',
      'cube', 'cube-left', 'cube-right', 'cube-up', 'cube-down',
      'push', 'push-left', 'push-right', 'push-up', 'push-down',

    ]);
    this.transition = this.slides_cont.getAttribute('transition') || 'fade';
    if(!this._validTransitions.has(this.transition)) {
      this.transition = 'fade';
    }

    document.addEventListener('keydown', (event) => {
      var key = event.key ? event.key.toLowerCase() : '';
      if(!event.ctrlKey && !event.altKey && !event.shiftKey &&
          event.key == 'F9') {
        event.preventDefault();
        this.stopwatch.toggle();
        return;
      }
      if(event.ctrlKey && key === 's') {
        event.preventDefault();
        this._toggleSlideNav();
      }
      switch(event.key) {
        case 'ArrowRight':
        case 'PageDown':
          this._lastNavKey = 'right';
          obj.nextSlide();
          break;

        case 'ArrowLeft':
        case 'PageUp':
          this._lastNavKey = 'left';
          obj.prevSlide();
          break;

        case 'ArrowDown':
          this._lastNavKey = 'down';
          obj.nextSlide();
          break;

        case 'ArrowUp':
          this._lastNavKey = 'up';
          obj.prevSlide();
          break;
        case 'F11':
          if(has_node) {
            ipcRenderer.sendToHost('data', { key: 'F11' });
          }
          if(is_iframe) {
            window.parent.postMessage({ key: 'F11' }, '*');
          }
          break;
      }
    });

    const WHEEL_DEBOUNCE = 250;
    var wheelGuard = false;
    document.addEventListener('wheel', (event) => {
      if(event.target.closest('.js-plotly-plot') ||
        event.target.closest('input.ui') ||
        event.target.closest('scene-3d-json')) {
        return;
      }
      if(Math.abs(event.deltaY) < 10 || wheelGuard) {
        return;
      }

      if(event.deltaY > 0) {
        this._lastNavKey = 'down';
        obj.nextSlide();
      } else {
        this._lastNavKey = 'up';
        obj.prevSlide();
      }

      wheelGuard = true;
      setTimeout(() => (wheelGuard = false), WHEEL_DEBOUNCE);
    }, { passive: true });

    var init_slide = () => {
      var m = window.location.hash.match(/^#s(\d+)$/);
      const initial = is_embedded_web ? window.__JSLAB_PRESENTATION_INITIAL_SLIDE__ : undefined;
      var wanted = m ? parseInt(m[1], 10) - 1 :
        this.current_slide > -1 ? this.current_slide :
          Number.isInteger(initial) && initial >= 0 && initial < this.total_slides ? initial : 0;
      this.setSlide(wanted);
    };
    if(document.readyState == 'loading') {
      window.addEventListener('DOMContentLoaded', init_slide, { once: true });
    } else {
      init_slide();
    }

    if(has_hash_sync) {
      window.addEventListener('hashchange', () => {
        const m = location.hash.match(/^#s(\d+)$/);
        if(!m) {
          return;
        }
        const idx = parseInt(m[1], 10) - 1;
        if(idx !== this.current_slide) {
          this.showSlide(idx);
        }
      });
    }

    window.addEventListener('beforeprint', () => {
      obj._interpolateAllSlides();
    });

    window.addEventListener('message', (e) =>{
      if(typeof e.data.set === 'number') {
        obj.setSlide(e.data.set);
      } else if(typeof e.data.show === 'number') {
        obj.showSlide(e.data.show);
      } else if(e.data.toggle_slide_nav) {
        obj._toggleSlideNav();
      } else if(e.data.toggle_stopwatch) {
        obj.stopwatch.toggle();
      }
    });

    if(has_node) {
      ipcRenderer.on('data', (e, data) => {
        if(typeof data.set === 'number') {
          obj.setSlide(data.set);
        } else if(typeof data.show === 'number') {
          obj.showSlide(data.show);
        } else if(data.toggle_slide_nav) {
          obj._toggleSlideNav();
        } else if(data.toggle_stopwatch) {
          obj.stopwatch.toggle();
        }
      });

      ipcRenderer.sendToHost('data', { ready: this.total_slides });
    }

    this.slides_cont.style.width = this.config.slide_width + 'px';
    this.slides_cont.style.height = this.config.slide_height + 'px';

    function scaleSlides() {
      const scale = Math.min(document.body.clientWidth / obj.config.slide_width,
        document.body.clientHeight / obj.config.slide_height);
      obj.slides_cont.style.transform = `scale(${scale}) translate(-50%, -50%)`;
    }
    window.addEventListener('resize', function(e) {
      scaleSlides();
    });
    scaleSlides();

    if(!window._standalone && !is_embedded_web) {
      const signal = this._lifetime.signal;
      let pending = false;
      const ping = async () => {
        if(pending || signal.aborted) return;
        pending = true;
        try {
          await fetch('/keepalive', { method: 'HEAD', cache: 'no-store', mode: 'no-cors', signal });
        } catch(error) {
          if(!signal.aborted) console.log(error);
        } finally {
          pending = false;
        }
      };

      ping();
      this._keepalive = setInterval(ping, 10_000);
    }

    this._attachGestureControl();
  }

  /**
   * Cancels presentation work before its renderer is detached.
   * @returns {Promise<void>} Completion of renderer resource cleanup.
   */
  _close() {
    if(this._lifetime.signal.aborted) return this._close_cleanup;
    this._lifetime.abort();
    this._slide_transition?.abort();
    this._next_slide_preload_token++;
    this._cancelScheduledPreloadJob();
    clearInterval(this._keepalive);
    this.stopwatch?.stop();
    this.slides.forEach(slide => this._pauseVideos(slide));
    const releases = Array.from(document.querySelectorAll('img-pdf, plot-json, scene-3d-json'), element => {
      try {
        return element._releaseContent?.();
      } catch(error) {
        PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.logPresentationRenderError(element.localName + ':', error);
      }
    });
    this._close_cleanup = Promise.all(releases).then(() => {});
    return this._close_cleanup;
  }

  /**
   * Returns the message to show when the current open mode is not supported.
   * @returns {String}
   */
  _getOpenModeError() {
    if(is_embedded_web) {
      return '';
    }
    if(window._standalone && this.config.presentation_mode == 'online') {
      return language.currentString(541);
    }
    return '';
  }

  /**
   * Shows a blocking open-mode error message.
   * @param {String} message
   * @returns {void}
   */
  _showOpenModeError(message) {
    if(this.slides_cont) {
      this.slides_cont.style.display = 'none';
    }
    var blocker = document.createElement('div');
    blocker.id = 'presentation-open-error';
    blocker.className = 'error-element';
    var text = document.createElement('div');
    text.textContent = message;
    blocker.appendChild(text);
    document.body.appendChild(blocker);
  }

  /**
   * Shows the slide at the supplied zero-based index.
   * @param {number} index – Index of the <slide> element to activate.
   * @returns {void}
   */
  setSlide(index) {
    if(this.open_mode_error || this._lifetime.signal.aborted) {
      return;
    }
    if(this._slide_transition) {
      this._stopAllAnimations();
    }
    if(index == this.current_slide) {
      return;
    }
    if(index < 0 || index >= this.slides.length) {
      return;
    }
    const outgoing = this.slides[this.current_slide];
    this.slides.forEach((slide, i) => {
      slide.classList.toggle('active', i === index);
      if(i === index) {
        slide.style.display = 'block';
      } else {
        this._pauseVideos(slide);
        slide.style.display = 'none';
      }
    });
    this.current_slide = index;
    this._syncSceneAnimations(outgoing);
    this._syncSceneAnimations(this.slides[index]);

    this._updateSlideNav();

    const active = this.slides[index];
    if(!this._interpolated.has(active)) {
      this._interpolateSlide(active);
      this._interpolated.add(active);
    }
    this._updateHash(index);
    this._emitSlideChange(index);
    this._lazyRender(active, false);
    this._scheduleNextSlidePreload();
  }

  /**
   * Shows the slide at the supplied zero-based index with animation.
   * @param {number} index – Index of the <slide> element to activate.
   * @returns {void}
   */
  showSlide(index) {
    if(this.open_mode_error || this._lifetime.signal.aborted) {
      return;
    }
    if(this._animating) {
      return;
    }
    if(index === this.current_slide) {
      return;
    }
    if(index < 0 || index >= this.slides.length) {
      return;
    }

    if(this._slide_transition) this._stopAllAnimations();
    var outgoing = this.slides[this.current_slide];
    var incoming = this.slides[index];

    this._pauseVideos(outgoing);

    var slideOverride = incoming.getAttribute('transition');
    var base = slideOverride || this.transition;

    var forward = index > this.current_slide;
    var navKey = this._lastNavKey || (forward ? 'right' : 'left');
    var t = this._resolveDir(base, navKey, forward);

    if(t == 'none') {
      if(outgoing) {
        outgoing.classList.remove('active');
        outgoing.style.display = 'none';
      }

      incoming.style.display = 'block';
      incoming.classList.add('active');
    } else {
      this._animating = true;
      const transition = this._slide_transition = new AbortController();
      let remaining = outgoing ? 2 : 1;
      const listen = (slide, complete) => {
        const finish = event => {
          if(event.target !== slide) return;
          slide.removeEventListener('animationend', finish);
          complete();
          if(--remaining === 0) this._slide_transition = undefined;
        };
        slide.addEventListener('animationend', finish, { signal: transition.signal });
      };

      if(outgoing) {
        outgoing.classList.remove('active');
        outgoing.classList.add('slide-out', `${t}-out`);

        listen(outgoing, () => {
          outgoing.classList.remove('slide-out', `${t}-out`);
          outgoing.style.display = 'none';
        });
      }

      incoming.style.display = 'block';
      incoming.classList.add('slide-in', `${t}-in`, 'active');

      listen(incoming, () => {
        incoming.classList.remove('slide-in', `${t}-in`);
        this._animating = false;
      });
    }

    this.current_slide = index;
    this._syncSceneAnimations(outgoing);
    this._syncSceneAnimations(incoming);

    this._updateSlideNav();

    if(!this._interpolated.has(incoming)) {
      this._interpolateSlide(incoming);
      this._interpolated.add(incoming);
    }
    this._updateHash(index);
    this._emitSlideChange(index);
    this._lazyRender(incoming, false);
    this._scheduleNextSlidePreload();
  }

  /**
   * Advances to the next slide (no-op if already on the last one).
   * @returns {void}
   */
  nextSlide() {
    this.showSlide(this.current_slide + 1);
  }

  /**
   * Goes back to the previous slide (no-op if already on the first one).
   * @returns {void}
   */
  prevSlide() {
    this.showSlide(this.current_slide - 1);
  }

  /**
   * Sets transition animation by name
   * @param {string} name – transition animation name.
   * @returns {void}
   */
  setTransition(name) {
    if(this._validTransitions.has(name)) {
      this.transition = name;
    }
  }

  /**
   * Returns the current slide’s position as a human-friendly 1-based index.
   * @returns {number} The 1-based index of the slide that is currently active.
   */
  slideNumber() {
    return this.current_slide + 1;
  }

  /**
   * Returns the total number of slides in the presentation.
   * @returns {number} The total count of <slide> elements detected at startup.
   */
  slideCount() {
    return this.total_slides;
  }

  /**
   * Refreshes cached slide references after editor-side DOM updates.
   * @returns {void}
   */
  _refreshSlides() {
    this._prepareSlideNotes(this.slides_cont);
    this.slides = document.querySelectorAll('slide');
    this.total_slides = this.slides.length;
    this._updateSlideNav();
  }

  /**
   * Returns whether a custom slide element should render immediately.
   * @param {HTMLElement} el
   * @returns {Boolean}
   */
  _shouldRenderElementNow(el) {
    if(this._lifetime.signal.aborted || this._isInsideSlideNotes(el)) {
      return false;
    }
    if(!is_lazy) {
      return true;
    }
    var slide = el ? el.closest('slide') : undefined;
    return !slide || slide.classList.contains('active');
  }

  /**
   * Resolves a generated presentation resource URL.
   * @param {String} rel_path
   * @returns {String}
   */
  _resourceUrl(rel_path) {
    var embedded_url = PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.resolveEmbeddedResourceUrl(rel_path);
    if(embedded_url.length) {
      return embedded_url;
    }
    if(embedded_resource_base) {
      return new URL(rel_path, embedded_resource_base).href;
    }
    try {
      return new URL(rel_path, window.location.href).href;
    } catch(err) {
      return String(rel_path || '');
    }
  }

  /**
   * Returns whether a generated presentation resource is available.
   * Older presentations may not define these flags, so they default to true.
   * @param {String} key
   * @returns {Boolean}
   */
  _hasPresentationResource(key) {
    if(window.presentation_resources &&
        Object.prototype.hasOwnProperty.call(window.presentation_resources, key)) {
      return !!window.presentation_resources[key];
    }
    return true;
  }

  /**
   * Loads a script resource once and caches the promise.
   * @param {String} key
   * @param {String} rel_path
   * @returns {Promise<Boolean>}
   */
  async _loadScriptOnce(key, rel_path) {
    return this._loadScriptCandidatesOnce(key, [rel_path]);
  }

  /**
   * Loads the first available script from the supplied candidate paths.
   * @param {String} key
   * @param {String[]} rel_paths
   * @returns {Promise<Boolean>}
   */
  async _loadScriptCandidatesOnce(key, rel_paths) {
    const signal = this._lifetime.signal;
    if(signal.aborted || this._failed_resources.has(key)) {
      return false;
    }
    if(this._resource_promises[key]) {
      return this._resource_promises[key];
    }
    this._resource_promises[key] = (async () => {
      for(var rel_path of rel_paths) {
        var loaded = await new Promise((resolve) => {
          var script = document.createElement('script');
          script.src = this._resourceUrl(rel_path);
          script.async = true;
          const finish = loaded => {
            script.onload = script.onerror = null;
            signal.removeEventListener('abort', abort);
            if(!loaded) script.remove();
            resolve(loaded);
          };
          const abort = () => finish(false);
          script.onload = () => finish(true);
          script.onerror = abort;
          signal.addEventListener('abort', abort, { once: true });
          document.head.appendChild(script);
        });
        if(signal.aborted) return false;
        if(loaded) {
          return true;
        }
      }
      this._failed_resources.add(key);
      return false;
    })();
    return this._resource_promises[key];
  }

  /**
   * Loads PDF.js on demand.
   * @returns {Promise<Boolean>}
   */
  async ensurePdfJs() {
    if(!this._hasPresentationResource('pdfjs')) {
      return false;
    }
    if(window.pdfjsLib) {
      if(pdfjsLib.GlobalWorkerOptions) {
        pdfjsLib.GlobalWorkerOptions.workerSrc =
          this._resourceUrl('./res/pdf.worker.min.js');
      }
      return true;
    }
    var loaded = await this._loadScriptOnce('pdfjs', './res/pdf.min.js');
    if(loaded && window.pdfjsLib && pdfjsLib.GlobalWorkerOptions) {
      pdfjsLib.GlobalWorkerOptions.workerSrc =
        this._resourceUrl('./res/pdf.worker.min.js');
    }
    return !!window.pdfjsLib;
  }

  /**
   * Loads Plotly on demand.
   * @returns {Promise<Boolean>}
   */
  async ensurePlotly() {
    if(!this._hasPresentationResource('plotly')) {
      return false;
    }
    if(window.Plotly) {
      return true;
    }
    await this._loadScriptCandidatesOnce('plotly', [
      './res/plotly-3.3.0.min.js',
      './res/plotly-2.24.2.min.js'
    ]);
    return !!window.Plotly;
  }

  /**
   * Loads MathJax on demand.
   * @returns {Promise<Boolean>}
   */
  async ensureMathJax() {
    const signal = this._lifetime.signal;
    if(signal.aborted || !this._hasPresentationResource('mathjax')) {
      return false;
    }
    if(window.MathJax && typeof MathJax.typesetPromise == 'function') {
      await this._waitForViewerResource(MathJax.startup?.promise);
      return !signal.aborted;
    }
    var config_loaded = await this._loadScriptOnce('mathjax-config',
      './res/mathjax-config.js');
    if(!config_loaded) {
      return false;
    }
    var mathjax_loaded = await this._loadScriptCandidatesOnce('mathjax-runtime', [
      './res/MathJax-3.2.0/tex-mml-chtml.js',
      './res/tex-mml-chtml-3.2.0/tex-mml-chtml-3.2.0.js'
    ]);
    if(!mathjax_loaded || !window.MathJax) {
      return false;
    }
    await this._waitForViewerResource(MathJax.startup?.promise);
    return !signal.aborted && typeof MathJax.typesetPromise == 'function';
  }

  /**
   * Waits for resource work while the viewer is open and observes late failures after close.
   * @param {*} work Resource completion or immediate value.
   * @returns {Promise<*>} Resource result or false if the viewer closed first.
   */
  _waitForViewerResource(work) {
    const signal = this._lifetime.signal;
    return new Promise((resolve, reject) => {
      const abort = () => resolve(false);
      if(signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
      Promise.resolve(work).then(value => {
        signal.removeEventListener('abort', abort);
        resolve(signal.aborted ? false : value);
      }, error => {
        signal.removeEventListener('abort', abort);
        if(signal.aborted) abort();
        else reject(error);
      });
    });
  }

  /**
   * Resolves a bundled module path for standalone mode.
   * @param {String} module_path
   * @returns {String}
   */
  _getStandaloneModulePath(module_path) {
    return PRDC_JSLAB_PRESENTATION_CONTENT.standaloneModulePath(module_path);
  }

  /**
   * Loads a resource module either via dynamic import or standalone bundle.
   * @param {String} module_path
   * @returns {Promise<(Object|false)>}
   */
  async _importResourceModule(module_path) {
    if(typeof window.__importPresentationModule == 'function') {
      return window.__importPresentationModule(module_path);
    }

    if(window._standalone) {
      window.__standalone_modules = window.__standalone_modules || {};
      if(window.__standalone_modules[module_path]) {
        return window.__standalone_modules[module_path];
      }

      var standalone_path = this._getStandaloneModulePath(module_path);
      await this._loadScriptOnce('module:' + standalone_path, standalone_path);
      return window.__standalone_modules[module_path] || false;
    }

    return import(this._resourceUrl(module_path));
  }

  /**
   * Loads a bundled standalone resource module and returns its registered exports.
   * Works in both standalone and server-backed presentation modes.
   * @param {String} module_path
   * @returns {Promise<(Object|false)>}
   */
  async _importBundledResourceModule(module_path) {
    window.__standalone_modules = window.__standalone_modules || {};
    if(window.__standalone_modules[module_path]) {
      return window.__standalone_modules[module_path];
    }

    var standalone_path = this._getStandaloneModulePath(module_path);
    if(typeof window.__loadPresentationScript == 'function') {
      await window.__loadPresentationScript(standalone_path);
    } else {
      await this._loadScriptOnce('module:' + standalone_path, standalone_path);
    }
    return window.__standalone_modules[module_path] || false;
  }

  /**
   * Returns the resource module path for a known runtime global.
   * @param {String} prop
   * @returns {(String|null)}
   */
  _getAutoGlobalModulePath(prop) {
    return auto_global_modules[prop] || null;
  }

  /**
   * Attempts to load and expose a known runtime global automatically.
   * @param {String} prop
   * @returns {Promise<Boolean>}
   */
  async _ensureKnownGlobal(prop) {
    const signal = this._lifetime.signal;
    if(signal.aborted) return false;
    if(window[prop]) {
      return true;
    }

    var module_path = this._getAutoGlobalModulePath(prop);
    if(!module_path) {
      return false;
    }

    if(prop == 'THREE') {
      return this.ensureThree();
    }

    if(module_path.includes('/three.js-r162/') && !await this.ensureThree()) {
      return false;
    }
    if(signal.aborted) return false;

    try {
      var mod = await this._waitForViewerResource(this._importBundledResourceModule(module_path));
      if(signal.aborted || !mod) {
        return false;
      }
      if(mod.default && typeof window[prop] == 'undefined') {
        window[prop] = mod.default;
      }
      if(typeof mod == 'object') {
        Object.keys(mod).forEach(function(key) {
          if(typeof window[key] == 'undefined') {
            window[key] = mod[key];
          }
        });
      }
      return !!window[prop];
    } catch(err) {
      if(!signal.aborted) console.error('presentation:', err);
      return false;
    }
  }

  /**
   * Loads THREE on demand.
   * @returns {Promise<Boolean>}
   */
  async ensureThree() {
    const signal = this._lifetime.signal;
    if(signal.aborted || !this._hasPresentationResource('three')) {
      return false;
    }
    if(window.THREE) {
      return true;
    }
    if(this._failed_resources.has('three')) {
      return false;
    }
    if(!this._resource_promises.three) {
      this._resource_promises.three = this._waitForViewerResource(this._importResourceModule(
        './res/three.js-r162/build/three.module.js'
      )).then((THREE) => {
        if(signal.aborted) return false;
        if(!THREE) {
          throw new Error('Failed to load THREE module');
        }
        window.THREE = THREE;
        window.__standalone_modules = window.__standalone_modules || {};
        window.__standalone_modules['./res/three.js-r162/build/three.module.js'] = THREE;
        return true;
      }).catch((err) => {
        if(!signal.aborted) {
          this._failed_resources.add('three');
          console.error(language.currentString(360), err);
        }
        return false;
      });
    }
    return this._resource_promises.three;
  }

  /**
   * Returns whether the slide likely contains LaTeX markup.
   * @param {HTMLElement} slide
   * @returns {Boolean}
   */
  _slideMayContainMath(slide) {
    if(!slide) {
      return false;
    }
    var html = slide.innerHTML || '';
    return html.includes('\\(') ||
      html.includes('\\[') ||
      html.includes('$$') ||
      /(^|[^\\])\$[^$\s]/.test(html) ||
      html.includes('\\begin{');
  }

  /**
   * Starts loading regular slide assets in the background.
   * @param {HTMLElement} slide
   * @returns {void}
   */
  _primeSlideAssets(slide) {
    if(!slide) {
      return;
    }
    slide.querySelectorAll('img').forEach((img) => {
      if(img.loading == 'lazy') {
        img.loading = 'eager';
      }
      if(typeof img.decode == 'function' && img.complete && img.naturalWidth !== 0) {
        img.decode().catch(function() {});
      }
    });
    slide.querySelectorAll('video').forEach((video) => {
      if(video.readyState >= video.HAVE_CURRENT_DATA) {
        return;
      }
      if(video.preload == 'none') {
        video.preload = 'auto';
      }
      try {
        video.load();
      } catch(err) {}
    });
  }

  /**
   * Resolves a promise with a fallback when it takes too long.
   * @param {Promise} [promise] Work to settle before the deadline, if supplied.
   * @param {Number} timeout_ms
   * @param {*} fallback
   * @returns {Promise<*>}
   */
  _withTimeout(promise, timeout_ms, fallback = false) {
    const signal = this._lifetime.signal;
    return new Promise(resolve => {
      let done = false;
      const finish = value => {
        if(done) return;
        done = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        resolve(value);
      };
      const abort = () => finish(fallback);
      const timer = setTimeout(abort, timeout_ms);
      if(promise !== undefined) Promise.resolve(promise).then(finish, abort);
      if(signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    });
  }

  /**
   * Waits for two animation frames, releasing the outstanding request on timeout.
   * @param {number} timeout_ms Time available for painting.
   * @returns {Promise<boolean>} Whether both frames ran.
   */
  _waitForPaint(timeout_ms) {
    const signal = this._lifetime.signal;
    if(signal.aborted) return Promise.resolve(false);
    return new Promise(resolve => {
      let frame, done = false;
      const finish = painted => {
        if(done) return;
        done = true;
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        signal.removeEventListener('abort', abort);
        resolve(painted);
      };
      const abort = () => finish(false);
      const timer = setTimeout(abort, timeout_ms);
      signal.addEventListener('abort', abort, { once: true });
      frame = requestAnimationFrame(() => {
        if(!done) frame = requestAnimationFrame(() => finish(true));
      });
    });
  }

  /**
   * Preloads a slide in the background so navigation can be instant later.
   * @param {Number} index
   * @param {Number} token
   * @returns {Promise<Boolean>}
   */
  async _preloadSlide(index, token = this._next_slide_preload_token) {
    if(this._lifetime.signal.aborted || index < 0 || index >= this.slides.length) {
      return false;
    }
    var slide = this.slides[index];
    if(!slide || slide._preloaded) {
      return true;
    }
    if(slide._preload_promise) {
      return slide._preload_promise;
    }
    slide._preload_promise = (async () => {
      this._primeSlideAssets(slide);
      await this._withTimeout(this._lazyRender(slide), 6000, false);
      await this._waitForSlideAssets(slide, 3000);
      const painted = await this._waitForPaint(250);
      slide._preloaded = painted && this._isSlideReadyForCapture(slide);
      return slide._preloaded;
    })().catch(function() {
      return false;
    }).finally(() => {
      slide._preload_promise = null;
    });
    return slide._preload_promise;
  }

  /**
   * Returns the background preload order, starting from the next slide.
   * @returns {Number[]}
   */
  _getPreloadOrder() {
    var order = [];
    if(this.current_slide < 0 || this.total_slides <= 1) {
      return order;
    }
    for(var offset = 1; offset < this.total_slides; offset++) {
      order.push((this.current_slide + offset) % this.total_slides);
    }
    return order;
  }

  /**
   * Cancels any scheduled background preload job.
   * @returns {void}
   */
  _cancelScheduledPreloadJob() {
    if(this._next_slide_preload_job === undefined) {
      return;
    }
    if(typeof requestIdleCallback == 'function' && typeof cancelIdleCallback == 'function') {
      cancelIdleCallback(this._next_slide_preload_job);
    } else {
      clearTimeout(this._next_slide_preload_job);
    }
    this._next_slide_preload_job = undefined;
  }

  /**
   * Schedules one background preload step without blocking current slide display.
   * @param {Number[]} order
   * @param {Number} token
   * @param {Number} position
   * @returns {void}
   */
  _schedulePreloadStep(order, token, position) {
    if(position >= order.length) {
      return;
    }
    var run = async () => {
      if(token != this._next_slide_preload_token) {
        return;
      }
      this._next_slide_preload_job = undefined;
      await this._preloadSlide(order[position], token);
      if(token != this._next_slide_preload_token) {
        return;
      }
      this._schedulePreloadStep(order, token, position + 1);
    };
    if(typeof requestIdleCallback == 'function' && typeof cancelIdleCallback == 'function') {
      this._next_slide_preload_job = requestIdleCallback(function() {
        void run();
      }, { timeout: position === 0 ? 120 : 250 });
    } else {
      this._next_slide_preload_job = setTimeout(function() {
        void run();
      }, position === 0 ? 60 : 120);
    }
  }

  /**
   * Schedules background preload of the remaining slide deck while the current slide is shown.
   * @returns {void}
   */
  _scheduleNextSlidePreload() {
    if(this._lifetime.signal.aborted || is_lazy && !allow_lazy_preload) {
      return;
    }
    this._next_slide_preload_token += 1;
    var token = this._next_slide_preload_token;
    var order = this._getPreloadOrder();
    this._cancelScheduledPreloadJob();
    if(!order.length) {
      return;
    }
    this._schedulePreloadStep(order, token, 0);
  }

  /**
   * Marks legacy HTML layout helpers without affecting SVG <line> elements.
   * @param {HTMLElement} root
   * @returns {void}
   */
  _normalizeLayoutHelpers(root) {
    if(!root || typeof root.querySelectorAll !== 'function') {
      return;
    }
    var html_namespace = 'http://www.w3.org/1999/xhtml';
    root.querySelectorAll('line').forEach(el => {
      if(el.namespaceURI === html_namespace) {
        el.classList.add('presentation-line');
      }
    });
  }

  /**
   * Hides slide notes in audience-facing presentation output.
   * @param {HTMLElement} root
   * @returns {void}
   */
  _prepareSlideNotes(root) {
    if(!root || typeof root.querySelectorAll !== 'function') {
      return;
    }
    root.querySelectorAll('slide notes').forEach(el => {
      el.hidden = true;
      el.setAttribute('aria-hidden', 'true');
    });
  }

  /**
   * Returns whether an element lives inside a slide <notes> block.
   * @param {HTMLElement} el
   * @returns {Boolean}
   */
  _isInsideSlideNotes(el) {
    return PRDC_JSLAB_PRESENTATION_CONTENT.isInsideNotes(el);
  }

  /**
   * Returns the notes element for a slide.
   * @param {Number} index
   * @returns {HTMLElement|null}
   */
  _getSlideNotesElement(index = this.current_slide) {
    var slide = this.slides && this.slides[index];
    return slide && typeof slide.querySelector == 'function' ?
      slide.querySelector('notes') : null;
  }

  /**
   * Returns speaker notes HTML for the requested slide.
   * @param {Number} index
   * @returns {String}
   */
  getSlideNotes(index = this.current_slide) {
    var notes = this._getSlideNotesElement(index);
    return notes ? notes.innerHTML : '';
  }

  /**
   * Returns speaker notes text for the requested slide.
   * @param {Number} index
   * @returns {String}
   */
  getSlideNotesText(index = this.current_slide) {
    var notes = this._getSlideNotesElement(index);
    return notes ? notes.textContent.trim() : '';
  }

  /**
   * Emits the active slide state to the host window.
   * @param {Number} index
   * @returns {void}
   */
  _emitSlideChange(index) {
    var payload = {
      slide: index,
      notes: this.getSlideNotes(index),
      notes_text: this.getSlideNotesText(index)
    };
    if(has_node) {
      ipcRenderer.sendToHost('data', payload);
    }
    if(is_iframe) {
      window.parent.postMessage(payload, '*');
    }
  }

  /**
   * Parses slide HTML into a slide element.
   * @param {String} slide_html
   * @returns {HTMLElement|null}
   */
  _parseSlideHtml(slide_html) {
    var wrap = document.createElement('div');
    wrap.innerHTML = String(slide_html).trim();
    this._normalizeLayoutHelpers(wrap);
    this._prepareSlideNotes(wrap);
    return wrap.querySelector('slide');
  }

  /**
   * Replaces a single slide in-place without reloading the document.
   * @param {Number} index
   * @param {String} slide_html
   * @returns {Number}
   */
  replaceSlide(index, slide_html) {
    if(index < 0 || index >= this.slides.length) {
      return this.current_slide;
    }
    var slide = this._parseSlideHtml(slide_html);
    if(!slide) {
      return this.current_slide;
    }
    if(this._slide_transition) {
      this._stopAllAnimations();
    }
    this.slides[index].replaceWith(slide);
    this._interpolated = new WeakSet();
    this._refreshSlides();
    this.current_slide = -1;
    this.setSlide(Math.max(0, Math.min(index, this.total_slides - 1)));
    return this.current_slide;
  }

  /**
   * Replaces the full slide list in-place without reloading the document.
   * @param {String} slides_html
   * @param {Number} active_index
   * @returns {Number}
   */
  replaceSlides(slides_html, active_index) {
    if(this._slide_transition) {
      this._stopAllAnimations();
    }
    this.slides_cont.innerHTML = String(slides_html);
    this._normalizeLayoutHelpers(this.slides_cont);
    this._interpolated = new WeakSet();
    this._refreshSlides();
    this.current_slide = -1;
    if(this.total_slides) {
      this.setSlide(Math.max(0, Math.min(active_index, this.total_slides - 1)));
    }
    return this.current_slide;
  }

  /**
   * Returns size in pixels based on input string
   * @param {string} Size in vw, vh or % format.
   * @param {*} str
   * @param {*} ref
   * @returns {number} Size in pixels.
   */
  toPixels(str, ref) {
    if(!str) {
      return 0;
    }
    if(str.endsWith('vw')) {
      return this.config.slide_width * parseFloat(str) / 100;
    }
    if(str.endsWith('vh')) {
      return this.config.slide_height * parseFloat(str) / 100;
    }
    if(str.endsWith('%')) {
      if(ref == 'width') {
        return this.config.slide_width * parseFloat(str) / 100;
      } else if(ref == 'height') {
        return this.config.slide_height * parseFloat(str) / 100;
      }
    }
    return parseFloat(str);
  }

  /**
   * Returns when global variable becomes defined
   * @param {string} prop - Name of variable
   * @returns {Promise<void>}
   */
  async waitForGlobal(prop) {
    const signal = this._lifetime.signal;
    if(signal.aborted || window[prop]) {
      return;
    }

    if(await this._ensureKnownGlobal(prop) || signal.aborted) {
      return;
    }

    if(this._getAutoGlobalModulePath(prop)) {
      throw new Error('Failed to load global: ' + prop);
    }

    await new Promise(resolve => {
      let frame;
      const finish = () => {
        cancelAnimationFrame(frame);
        signal.removeEventListener('abort', finish);
        resolve();
      };
      const check = () => {
        if(signal.aborted || window[prop]) {
          finish();
        } else {
          frame = requestAnimationFrame(check);
        }
      };
      signal.addEventListener('abort', finish, { once: true });
      check();
    });
  }

  /**
   * Builds slides navigation.
   * @returns {void}
   */
  _buildSlideNav() {
    var html = `
      <div id="first-slide" class="button" title="${language.currentString(315)}">|⏴</div>
      <div id="prev-slide" class="button" title="${language.currentString(316)}">⏴</div>
      <input id="set-slide" type="number" min="1" step="1">
      <span id="total-slides">/ 0</span>
      <div id="next-slide" class="button" title="${language.currentString(317)}">⏵</div>
      <div id="last-slide" class="button" title="${language.currentString(318)}">⏵|</div>`;

    this.slide_nav = document.createElement('div');
    this.slide_nav.id = 'slide-controls';
    this.slide_nav.innerHTML = html;
    this.slide_nav.hidden = true;
    document.body.appendChild(this.slide_nav);

    this.slide_nav.querySelector('#first-slide').onclick = ()=> this.setSlide(0);
    this.slide_nav.querySelector('#prev-slide').onclick = ()=> this.prevSlide();
    this.slide_nav.querySelector('#next-slide').onclick = ()=> this.nextSlide();
    this.slide_nav.querySelector('#last-slide').onclick = ()=> this.setSlide(this.total_slides - 1);

    this.slide_nav_input = this.slide_nav.querySelector('input');
    this.slide_nav_input.onchange = e => {
      this.setSlide((+this.slide_nav_input.value || 1) - 1);
    };
    this.slide_nav_total = this.slide_nav.querySelector('#total-slides');

    this._updateSlideNav();
  }

  /**
   * Builds slides navigation.
   * @returns {void}
   */
  _toggleSlideNav() {
    this.slide_nav.hidden = !this.slide_nav.hidden;
    if(!this.slide_nav.hidden) {
      this.slide_nav_input.focus();
      this.slide_nav_input.select();
    }
  }

  /**
   * Builds slides navigation.
   * @returns {void}
   */
  _updateSlideNav() {
    this.slide_nav_input.value = this.slideNumber();
    this.slide_nav_total.textContent = `/ ${this.total_slides}`;
  }

  /**
   * Synchronises the URL hash with the currently visible slide.
   * Uses history.replaceState so it never clutters the browser history.
   * @param {number} idx – zero-based slide index.
   * @returns {void}
   */
  _updateHash(idx) {
    if(!has_hash_sync) {
      return;
    }
    const newHash = `#s${idx + 1}`;
    if(location.hash !== newHash) {
      history.replaceState(null, '', newHash);
    }
  }

  /**
   * Ensures LaTeX on the supplied slide is typeset once.
   * @param {HTMLElement} slide
   * @returns {Promise<void>}
   */
  async _ensureSlideMath(slide) {
    const signal = this._lifetime.signal;
    if(signal.aborted || !slide || slide._math_typeset) {
      return;
    }
    if(slide._math_typeset_promise) {
      return slide._math_typeset_promise;
    }
    slide._math_typeset_promise = this.ensureMathJax()
      .then(async ready => {
        if(ready && !signal.aborted && await this._typesetMath(slide)) {
          if(!signal.aborted) slide._math_typeset = true;
        }
      })
      .catch(error => {
        if(!signal.aborted) console.error(error);
      })
      .finally(() => {
        slide._math_typeset_promise = null;
      });
    return slide._math_typeset_promise;
  }

  /**
   * Typesets LaTeX with the generated MathJax 3 runtime.
   * @param {HTMLElement} root
   * @returns {Promise<boolean>} Whether typesetting ran while the viewer was open.
   */
  async _typesetMath(root) {
    const signal = this._lifetime.signal;
    if(signal.aborted || !window.MathJax || typeof MathJax.typesetPromise !== 'function') {
      return false;
    }
    await this._waitForViewerResource(MathJax.startup?.promise);
    if(signal.aborted) return false;
    await this._waitForViewerResource(MathJax.typesetPromise(root ? [root] : undefined));
    return !signal.aborted;
  }

  /**
   * Lazy-render MathJax, <img-pdf> and <plot-json> elements that
   * live inside the currently visible slide.
   * @param {HTMLElement} slide – the active <slide> element
   * @param {boolean} [wait_for_pending=true] Wait for renders already in progress when preparing a capture.
   * @returns {Promise<void>}
   */
  async _lazyRender(slide, wait_for_pending = true) {
    if(!slide || this._lifetime.signal.aborted) {
      return;
    }
    var tasks = [];
    slide.querySelectorAll('img-pdf, plot-json, scene-3d-json').forEach(el => {
      if(this._isInsideSlideNotes(el)) {
        return;
      }
      if(typeof el._render !== 'function') {
        return;
      }
      el._lazyRendered = true;
      if(el._render_promise) {
        if(wait_for_pending) tasks.push(Promise.resolve(el._render_promise));
      } else if(!el._finished_loading) {
        tasks.push(Promise.resolve(el._render()));
      }
    });
    if(!slide._math_typeset && (wait_for_pending || !slide._math_typeset_promise)) {
      tasks.push(this._ensureSlideMath(slide));
    }
    if(tasks.length) await Promise.allSettled(tasks);
  }

  /**
   * Waits for regular slide assets such as images, fonts, and videos.
   * @param {HTMLElement} slide
   * @param {number} timeout_ms Maximum time to wait for asset events.
   * @returns {Promise<void>}
   */
  async _waitForSlideAssets(slide, timeout_ms) {
    if(!slide || this._lifetime.signal.aborted) {
      return;
    }

    const tasks = [];
    const pending = new Set();
    const waitForAsset = (element, event) => new Promise(resolve => {
      const done = () => {
        element.removeEventListener(event, done);
        element.removeEventListener('error', done);
        pending.delete(done);
        resolve();
      };
      pending.add(done);
      element.addEventListener(event, done);
      element.addEventListener('error', done);
    });

    if(document.fonts && typeof document.fonts.ready == 'object') {
      tasks.push(document.fonts.ready);
    }

    slide.querySelectorAll('img').forEach((img) => {
      if(this._isInsideSlideNotes(img)) {
        return;
      }
      if(img.complete) {
        return;
      }
      tasks.push(waitForAsset(img, 'load'));
    });

    slide.querySelectorAll('video').forEach((video) => {
      if(this._isInsideSlideNotes(video)) {
        return;
      }
      if(video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ||
          video.error) {
        return;
      }
      tasks.push(waitForAsset(video, 'loadeddata'));
    });

    if(tasks.length) {
      try {
        await this._withTimeout(Promise.allSettled(tasks), timeout_ms);
      } finally {
        for(const done of pending) {
          done();
        }
      }
    }
  }

  /**
   * Returns whether the slide still has pending async render work.
   * @param {HTMLElement} slide
   * @returns {Boolean}
   */
  _isSlideReadyForCapture(slide) {
    if(!slide) {
      return false;
    }

    if(document.fonts && document.fonts.status &&
        document.fonts.status != 'loaded') {
      return false;
    }

    for(var el of slide.querySelectorAll('img-pdf, plot-json, scene-3d-json')) {
      if(this._isInsideSlideNotes(el)) {
        continue;
      }
      if(el._render_promise || (!el._finished_loading && !el._render_failed)) {
        return false;
      }
    }

    for(var img of slide.querySelectorAll('img')) {
      if(this._isInsideSlideNotes(img)) {
        continue;
      }
      if(!img.complete) {
        return false;
      }
    }

    for(var video of slide.querySelectorAll('video')) {
      if(this._isInsideSlideNotes(video)) {
        continue;
      }
      if(video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA &&
          !video.error) {
        return false;
      }
    }

    return true;
  }

  /**
   * Waits until the slide and its async content are stable enough to capture.
   * @param {HTMLElement} slide
   * @param {Number} timeout_ms
   * @returns {Promise<Boolean>}
   */
  async waitForSlideReadyForCapture(slide, timeout_ms = 5000) {
    if(!slide) {
      return false;
    }
    const deadline = Date.now() + timeout_ms;
    const remaining = () => Math.max(0, deadline - Date.now());
    while(remaining() > 0 && !this._lifetime.signal.aborted) {
      await this._withTimeout(this._lazyRender(slide),
        Math.min(remaining(), 2500), false);
      if(!remaining()) {
        break;
      }
      await this._waitForSlideAssets(slide, Math.min(remaining(), 1500));
      if(!remaining()) {
        break;
      }
      const painted = await this._waitForPaint(Math.min(remaining(), 250));
      if(painted && this._isSlideReadyForCapture(slide)) {
        return true;
      }
      if(!this._lifetime.signal.aborted) {
        await this._withTimeout(undefined, Math.min(remaining(), 50));
      }
    }
    return false;
  }

  /**
   * Prepares a slide for thumbnail capture.
   * @param {Number} index
   * @param {Number} timeout_ms
   * @returns {Promise<number>}
   */
  async prepareSlideForCapture(index, timeout_ms = 8000) {
    if(index < 0 || index >= this.slides.length) {
      return { current_slide: this.current_slide, ready: false };
    }
    if(index != this.current_slide) {
      this.setSlide(index);
    }
    var slide = this.slides[index];
    var ready = await this.waitForSlideReadyForCapture(slide, timeout_ms);
    return { current_slide: this.current_slide, ready: ready };
  }

  /**
   * Pauses every <video> element inside the given slide.
   * @param {HTMLElement} slide
   * @returns {void}
   */
  _pauseVideos(slide) {
    if(!slide) {
      return;
    }
    slide.querySelectorAll('video').forEach(v => {
      try {
        v.pause();
      } catch(_) {}
    });
  }

  /**
   * Starts or stops renderer loops for one slide after navigation.
   * @param {HTMLElement} slide Slide whose activity changed.
   * @returns {void}
   */
  _syncSceneAnimations(slide) {
    slide?.querySelectorAll('scene-3d-json').forEach(element => element._syncAnimation?.());
  }

  /**
   * Replaces every ${expr} text placeholder inside *root*
   * with the evaluated value of *expr* in the window scope.
   * @param {HTMLElement} root – Slide element to interpolate.
   * @returns {void}
   */
  _interpolateSlide(root) {
    const AVOID = new Set(['SCRIPT', 'STYLE']);
    const re = /\$\{([^}]+)\}/g;

    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: n =>
          AVOID.has(n.parentNode.tagName)
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT
      }
    );

    for(let node; (node = walker.nextNode());) {
      const src = node.nodeValue;
      if(!re.test(src)) {
        continue;
      }
      re.lastIndex = 0;

      const out = src.replace(re, (_, expr) => {
        try {
          const fn  = new Function(`with (window) { return (${expr}); }`);
          const val = fn.call(window);
          return val == null ? '' : String(val);
        } catch(err) {
          return `\${${expr}}`;
        }
      });

      if(out !== src) {
        node.nodeValue = out;
      }
    }
  }

  /**
   * Calls _interpolateSlide method for each slide
   * @returns {void}
   */
  _interpolateAllSlides() {
    var current_slide = this.current_slide;
    for(var i = 0; i < this.slideCount(); i++) {
      this.setSlide(i);
    }
    ;
    this.setSlide(current_slide);
  }

  /**
   * Removes all “-in/-out” classes from slide and hard-stops its animation.
   * @param {HTMLElement} el – slide element.
   * @returns {void}
   */
  _clearAnimClasses(el) {
    Array.from(el.classList).forEach(c => {
      if(c.endsWith('-in') || c.endsWith('-out')) {
        el.classList.remove(c);
      }
    });
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }

  /**
   * Stops all slides that may be mid-transition.
   * @returns {void}
   */
  _stopAllAnimations() {
    this._slide_transition?.abort();
    this._slide_transition = undefined;
    this.slides.forEach((slide, index) => {
      this._clearAnimClasses(slide);
      if(index !== this.current_slide) slide.style.display = 'none';
    });
    this._animating = false;
  }

  /**
   * Expands a base transition into a direction-specific variant.
   * @param base    {string}  e.g. "slide", "flip", "cover"
   * @param navKey  {string}  "left" | "right" | "up" | "down"
   * @param forward {boolean} true when index grows
   * @returns {*}
   */
  _resolveDir(base, navKey, forward) {
    if(/-(left|right|up|down)$/.test(base)) {
      return base;
    }
    if(base === 'flip') {
      return (navKey === 'up' || navKey === 'down') ? 'flip-x' : 'flip-y';
    }
    if(base === 'slide' || base === 'cube' || base === 'push') {
      if(navKey === 'up')   {
        return `${base}-down`;
      }
      if(navKey === 'down') {
        return `${base}-up`;
      }
      return `${base}-${forward ? 'left' : 'right'}`;
    }
    if(base === 'cover' || base === 'uncover') {
      if(navKey === 'up')   {
        return `${base}-up`;
      }
      if(navKey === 'down') {
        return `${base}-down`;
      }
      return `${base}-${forward ? 'left' : 'right'}`;
    }
    return base;
  }

  /**
   * Attaches gesture control
   * @returns {void}
   */
  _attachGestureControl() {
    let startX = 0, startY = 0, tracking = false;
    const PX_THRESHOLD = 40;
    const slidesArea = this.slides_cont;

    slidesArea.addEventListener('pointerdown', e => {
      if(e.target.closest('.js-plotly-plot') ||
        e.target.closest('input.ui') ||
        e.target.closest('scene-3d-json')) {
        return;
      }
      if(e.pointerType !== 'mouse' || e.buttons === 1) {
        tracking = true;
        startX = e.clientX;
        startY = e.clientY;
      }
    }, { passive: true });

    slidesArea.addEventListener('pointerup', e => {
      if(e.target.closest('.js-plotly-plot') ||
        e.target.closest('input.ui') ||
        e.target.closest('scene-3d-json')) {
        return;
      }
      if(!tracking) {
        return;
      }
      tracking = false;

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if(Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > PX_THRESHOLD) {
        if(dx < 0) {
          this._lastNavKey = 'right';
          this.nextSlide();
        } else {
          this._lastNavKey = 'left';
          this.prevSlide();
        }
      } else if(Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > PX_THRESHOLD) {
        if(dy < 0) {
          this._lastNavKey = 'up';
          this.prevSlide();
        } else {
          this._lastNavKey = 'down';
          this.nextSlide();
        }
      }
    }, { passive: true });
    slidesArea.addEventListener('pointercancel', () => {
      tracking = false;
    });
  }
}

/**
 * Class for presentation stopwatch overlay.
 */
class PRDC_JSLAB_PRESENTATION_STOPWATCH {

  /**
   * Initializes a stopwatch overlay.
   */
  constructor() {
    this.elapsed_ms = 0;
    this.started_at = 0;
    this.interval = null;
    this.min_width = 80;
    this.min_height = 36;

    this._build();
    this._update();
  }

  /**
   * Starts counting elapsed time.
   * @returns {void}
   */
  start() {
    if(this.interval) {
      return;
    }
    this.started_at = Date.now();
    this.interval = setInterval(() => this._update(), 250);
    this._update();
  }

  /**
   * Stops counting elapsed time.
   * @returns {void}
   */
  stop() {
    if(!this.interval) {
      return;
    }
    this.elapsed_ms += Date.now() - this.started_at;
    clearInterval(this.interval);
    this.interval = null;
    this._update();
  }

  /**
   * Resets elapsed time.
   * @returns {void}
   */
  reset() {
    this.elapsed_ms = 0;
    if(this.interval) {
      this.started_at = Date.now();
    }
    this._update();
  }

  /**
   * Shows stopwatch.
   * @returns {void}
   */
  show() {
    this.el.hidden = false;
    this._fitText();
  }

  /**
   * Hides stopwatch.
   * @returns {void}
   */
  hide() {
    this.el.hidden = true;
    this._hideMenu();
  }

  /**
   * Toggles stopwatch visibility.
   * @returns {void}
   */
  toggle() {
    if(this.el.hidden) {
      this.show();
    } else {
      this.hide();
    }
  }

  /**
   * Builds stopwatch DOM and events.
   * @returns {void}
   */
  _build() {
    var style = document.createElement('style');
    style.textContent = `
      #presentation-stopwatch {
        position: fixed;
        top: 10px;
        left: 10px;
        width: 116px;
        height: 50px;
        min-width: 80px;
        min-height: 36px;
        z-index: 10000;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #fff;
        background: rgba(0, 0, 0, .72);
        border: 1px solid rgba(255, 255, 255, .35);
        border-radius: 4px;
        box-sizing: border-box;
        box-shadow: 0 6px 18px rgba(0, 0, 0, .28);
        cursor: move;
        user-select: none;
        font-family: Arial, sans-serif;
        font-variant-numeric: tabular-nums;
      }
      #presentation-stopwatch[hidden] {
        display: none;
      }
      #presentation-stopwatch .time {
        pointer-events: none;
      }
      #presentation-stopwatch .resize-handle {
        position: absolute;
        width: 14px;
        height: 14px;
      }
      #presentation-stopwatch .resize-handle.nw {
        top: -2px;
        left: -2px;
        cursor: nwse-resize;
      }
      #presentation-stopwatch .resize-handle.ne {
        top: -2px;
        right: -2px;
        cursor: nesw-resize;
      }
      #presentation-stopwatch .resize-handle.sw {
        bottom: -2px;
        left: -2px;
        cursor: nesw-resize;
      }
      #presentation-stopwatch .resize-handle.se {
        right: -2px;
        bottom: -2px;
        cursor: nwse-resize;
      }
      #presentation-stopwatch-menu {
        position: fixed;
        z-index: 10001;
        display: none;
        min-width: 120px;
        padding: 4px;
        color: #1f1f1f;
        background: #fdfdfd;
        border: 1px solid #cfcfcf;
        border-radius: 6px;
        font: 13px "Segoe UI", Arial, sans-serif;
        box-shadow: 0 8px 24px rgba(0, 0, 0, .18);
        user-select: none;
      }
      #presentation-stopwatch-menu .item {
        padding: 5px 26px 5px 12px;
        border: 1px solid transparent;
        border-radius: 3px;
        cursor: pointer;
        white-space: nowrap;
      }
      #presentation-stopwatch-menu .item:hover {
        background: #e5f3ff;
        border-color: #c7e2ff;
      }`;
    document.head.appendChild(style);

    this.el = document.createElement('div');
    this.el.id = 'presentation-stopwatch';
    this.el.hidden = true;
    this.el.innerHTML = `
      <span class="time"></span>
      <span class="resize-handle nw" data-corner="nw"></span>
      <span class="resize-handle ne" data-corner="ne"></span>
      <span class="resize-handle sw" data-corner="sw"></span>
      <span class="resize-handle se" data-corner="se"></span>`;
    this.time_el = this.el.querySelector('.time');
    document.body.appendChild(this.el);

    this.menu = document.createElement('div');
    this.menu.id = 'presentation-stopwatch-menu';
    this.menu.innerHTML = `
      <div class="item" data-action="start"><str sid="606">${language.currentString(606)}</str></div>
      <div class="item" data-action="stop"><str sid="332">${language.currentString(332)}</str></div>
      <div class="item" data-action="reset"><str sid="221">${language.currentString(221)}</str></div>`;
    document.body.appendChild(this.menu);

    this.el.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    this.el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._showMenu(e.clientX, e.clientY);
    });
    this.menu.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.menu.addEventListener('click', (e) => {
      var item = e.target.closest('.item');
      if(!item) {
        return;
      }
      if(item.dataset.action == 'start') {
        this.start();
      } else if(item.dataset.action == 'stop') {
        this.stop();
      } else if(item.dataset.action == 'reset') {
        this.reset();
      }
      this._hideMenu();
    });
    document.addEventListener('pointerdown', (e) => {
      if(!this.menu.contains(e.target)) {
        this._hideMenu();
      }
    });
    document.addEventListener('keydown', (e) => {
      if(e.key == 'Escape') {
        this._hideMenu();
      }
    });

    this._fitText();
  }

  /**
   * Handles pointer down for drag or resize.
   * @param {PointerEvent} e
   * @returns {void}
   */
  _onPointerDown(e) {
    if(e.button !== 0) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    this._hideMenu();

    var corner = e.target.dataset ? e.target.dataset.corner : '';
    if(corner) {
      this._startResize(e, corner);
    } else {
      this._startDrag(e);
    }
  }

  /**
   * Starts moving stopwatch.
   * @param {PointerEvent} e
   * @returns {void}
   */
  _startDrag(e) {
    var rect = this.el.getBoundingClientRect();
    var start_x = e.clientX;
    var start_y = e.clientY;

    var move = (event) => {
      this._applyBox(
        rect.left + event.clientX - start_x,
        rect.top + event.clientY - start_y,
        rect.width,
        rect.height
      );
    };
    var up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
    };

    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  }

  /**
   * Starts resizing stopwatch.
   * @param {PointerEvent} e
   * @param {String} corner
   * @returns {void}
   */
  _startResize(e, corner) {
    var rect = this.el.getBoundingClientRect();
    var start_x = e.clientX;
    var start_y = e.clientY;

    var move = (event) => {
      var dx = event.clientX - start_x;
      var dy = event.clientY - start_y;
      var left = rect.left;
      var top = rect.top;
      var width = rect.width;
      var height = rect.height;

      if(corner.includes('e')) {
        width = rect.width + dx;
      }
      if(corner.includes('s')) {
        height = rect.height + dy;
      }
      if(corner.includes('w')) {
        width = rect.width - dx;
        left = rect.right - Math.max(width, this.min_width);
      }
      if(corner.includes('n')) {
        height = rect.height - dy;
        top = rect.bottom - Math.max(height, this.min_height);
      }

      this._applyBox(left, top, width, height);
    };
    var up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
    };

    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  }

  /**
   * Applies clamped stopwatch box.
   * @param {Number} left
   * @param {Number} top
   * @param {Number} width
   * @param {Number} height
   * @returns {void}
   */
  _applyBox(left, top, width, height) {
    width = Math.max(this.min_width, Math.min(width, window.innerWidth));
    height = Math.max(this.min_height, Math.min(height, window.innerHeight));
    left = Math.max(0, Math.min(left, window.innerWidth - width));
    top = Math.max(0, Math.min(top, window.innerHeight - height));

    this.el.style.left = left + 'px';
    this.el.style.top = top + 'px';
    this.el.style.width = width + 'px';
    this.el.style.height = height + 'px';
    this._fitText();
  }

  /**
   * Fits time text into current box.
   * @returns {void}
   */
  _fitText() {
    var rect = this.el.getBoundingClientRect();
    var size = Math.floor(Math.min(rect.height * .62, rect.width * .22));
    this.time_el.style.fontSize = Math.max(16, size) + 'px';
  }

  /**
   * Shows stopwatch context menu.
   * @param {Number} x
   * @param {Number} y
   * @returns {void}
   */
  _showMenu(x, y) {
    this.menu.style.display = 'block';
    var rect = this.menu.getBoundingClientRect();
    var left = Math.min(x, window.innerWidth - rect.width - 4);
    var top = Math.min(y, window.innerHeight - rect.height - 4);
    this.menu.style.left = Math.max(4, left) + 'px';
    this.menu.style.top = Math.max(4, top) + 'px';
  }

  /**
   * Hides stopwatch context menu.
   * @returns {void}
   */
  _hideMenu() {
    this.menu.style.display = 'none';
  }

  /**
   * Updates displayed time.
   * @returns {void}
   */
  _update() {
    var elapsed = this.elapsed_ms;
    if(this.interval) {
      elapsed += Date.now() - this.started_at;
    }
    var total_seconds = Math.floor(elapsed / 1000);
    var minutes = Math.floor(total_seconds / 60);
    var seconds = total_seconds % 60;
    this.time_el.textContent = String(minutes).padStart(2, '0') + ':' +
      String(seconds).padStart(2, '0');
  }
}

var presentation = new PRDC_JSLAB_PRESENTATION_VIEWER();
PRDC_JSLAB_PRESENTATION_ELEMENT.viewer = presentation;
PRDC_JSLAB_PRESENTATION_ELEMENT.reportRenderError = PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.logPresentationRenderError;


/**
 * Class for ImagePDF HTML element
 */
class ImagePDF extends PRDC_JSLAB_PRESENTATION_ELEMENT {

  static observedAttributes = ['src', 'page', 'width', 'height'];

  /**
   * Initializes an instance of the ImagePDF class.
   */
  constructor() {
    super();
    this._canvas = document.createElement('canvas');
    this._context = this._canvas.getContext('2d');
    this.appendChild(this._canvas);
  }

  /**
   * Cancels canvas rendering and releases the PDF loading task and worker.
   * @returns {Promise<void>|undefined} Completion of PDF.js worker cleanup, if needed.
   */
  _disposeContent() {
    const render = this._pdf_render;
    const loading = this._pdf_loading;
    this._pdf_render = undefined;
    this._pdf_loading = undefined;
    this.pdf = undefined;
    this.src = undefined;
    let cleanup;
    try {
      render?.cancel();
    } finally {
      if(loading) {
        cleanup = loading.destroy().catch(error =>
          PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.logPresentationRenderError('img-pdf:', error));
      }
    }
    return cleanup;
  }

  /**
   * Loads the PDF and paints its requested page while the element owns the render.
   * @param {AbortSignal} signal Element render lifetime.
   * @returns {Promise<void>}
   */
  async _renderImpl(signal) {
    var src_attr = this.getAttribute('src');
    if(!src_attr || !await presentation.ensurePdfJs() || signal.aborted) {
      return;
    }

    if(this.src != src_attr) {
      this._disposeContent();
      const source = window._standalone
        ? { data: await PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.loadFileBuf(src_attr, signal) }
        : src_attr;
      if(signal.aborted) return;
      const loading = this._pdf_loading = pdfjsLib.getDocument(source);
      try {
        const pdf = await loading.promise;
        if(signal.aborted) return;
        this.pdf = pdf;
        this.src = src_attr;
      } catch(error) {
        if(this._pdf_loading === loading) this._disposeContent();
        throw error;
      }
    }

    var page_n = parseInt(this.getAttribute('page') || '1', 10) || 1;
    var page = await this.pdf.getPage(page_n);
    if(signal.aborted) return;

    var vp0  = page.getViewport({ scale: 1 });
    var wanted_w = presentation.toPixels(this.getAttribute('width'), 'width') || vp0.width;
    var wanted_h = presentation.toPixels(this.getAttribute('height'), 'height') || vp0.height;

    var scale = wanted_w ? wanted_w / vp0.width : wanted_h ? wanted_h / vp0.height : 1;
    var vps = page.getViewport({ scale });

    this._canvas.style.display = 'block';
    this._canvas.width = vps.width;
    this._canvas.height = vps.height;

    const render = this._pdf_render = page.render({ canvasContext: this._context, viewport: vps });
    try {
      await render.promise;
    } finally {
      if(this._pdf_render === render) this._pdf_render = undefined;
    }
  }
}

customElements.define('img-pdf', ImagePDF);

/**
 * Class for PlotJSON HTML element
 */
class PlotJSON extends PRDC_JSLAB_PRESENTATION_ELEMENT {

  static observedAttributes = ['src', 'width', 'height'];

  /**
   * Initializes an instance of the PlotJSON class.
   */
  constructor() {
    super();
    this._cont = this.appendChild(document.createElement('div'));
  }

  /**
   * Purges Plotly resources and retires their drawing container.
   * @returns {void}
   */
  _disposeContent() {
    const target = this._cont;
    const plotter = this._plotter;
    this._cont = undefined;
    this._plotter = undefined;
    try {
      if(plotter) plotter.purge(target);
    } finally {
      target?.remove();
    }
  }

  /**
   * Loads the source and draws it in the current Plotly container.
   * @param {AbortSignal} signal Element render lifetime.
   * @returns {Promise<void>}
   */
  async _renderImpl(signal) {
    var src_attr = this.getAttribute('src');
    if(!src_attr || !await presentation.ensurePlotly() || signal.aborted) {
      return;
    }
    if(this.src != src_attr) {
      let data;
      if(window._standalone) {
        const buf = await PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.loadFileBuf(src_attr, signal);
        data = JSON.parse(buf);
      } else {
        const resp = await fetch(src_attr, { cache: 'no-store', signal });
        data = await resp.json();
      }
      if(signal.aborted) return;
      this.data = data;
      this.src = src_attr;
    }

    var w = presentation.toPixels(this.getAttribute('width'), 'width') || 0;
    var h = presentation.toPixels(this.getAttribute('height'), 'height') || 0;
    const layout = { ...this.data.layout };
    if(w) layout.width = w;
    if(h) layout.height = h;

    const target = this._cont ?? (this._cont = this.appendChild(document.createElement('div')));
    const plotter = this._plotter = Plotly;
    try {
      await plotter.newPlot(target, Array.isArray(this.data)
        ? { data: this.data, layout }
        : { ...this.data, layout });
    } catch(error) {
      if(!signal.aborted) this._disposeContent();
      throw error;
    } finally {
      // A Plotly draw that settles after its container retired can recreate graph state.
      if(signal.aborted && (target._fullLayout || target.data)) plotter.purge(target);
    }
  }
}

customElements.define('plot-json', PlotJSON);

/**
 * Class for Scene3dJSON HTML element
 */
class Scene3dJSON extends PRDC_JSLAB_PRESENTATION_ELEMENT {

  static observedAttributes = ['src', 'width', 'height'];

  /**
   * Initializes an instance of the Scene3dJSON class.
   */
  constructor() {
    super();
    this._canvas = document.createElement('canvas');
    this.appendChild(this._canvas);
  }

  /**
   * Runs a renderer's animation loop only while its slide is active.
   * @returns {void}
   */
  _syncAnimation() {
    const loop = this._scene_loop;
    if(!loop) return;
    const slide = this.closest('slide');
    const active = this.isConnected && !presentation._lifetime.signal.aborted &&
      (!slide || slide === presentation.slides[presentation.current_slide]);
    const callback = active ? loop.callback : null;
    if((loop.running ?? null) === callback) return;
    const frame = (...args) => {
      if(this._scene_loop === loop && loop.frame === frame) callback(...args);
    };
    loop.running = callback;
    loop.frame = callback ? frame : null;
    loop.set(loop.frame);
  }

  /**
   * Records scene setup callbacks so navigation can pause and resume them.
   * @param {WebGLRenderer} renderer Renderer owned by this scene.
   * @returns {void}
   */
  _configureAnimation(renderer) {
    const loop = this._scene_loop = {
      set: renderer.setAnimationLoop.bind(renderer),
      callback: () => renderer.render(this.scene, this.camera)
    };
    renderer.setAnimationLoop = callback => {
      if(this._scene_loop !== loop) return;
      loop.callback = callback ?? null;
      this._syncAnimation();
    };
    this._syncAnimation();
  }

  /**
   * Stops drawing and releases the current renderer before it is replaced or detached.
   * @returns {void}
   */
  _disposeContent() {
    const renderer = this.renderer;
    const loop = this._scene_loop;
    this.renderer = undefined;
    this.scene = undefined;
    this.camera = undefined;
    this._scene_loop = undefined;
    if(!renderer) return;
    try {
      if(loop) loop.set(null);
      else renderer.setAnimationLoop(null);
    } finally {
      renderer.dispose();
    }
  }

  /**
   * Renders element internals.
   * @param {AbortSignal} signal Element render lifetime.
   * @returns {Promise<void>}
   */
  async _renderImpl(signal) {
    var src_attr = this.getAttribute('src');
    if(!src_attr) {
      return;
    }

    try {
      if(this.src !== src_attr) {
        let data;
        if(window._standalone) {
          var buf  = await PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.loadFileBuf(src_attr, signal);
          data = JSON.parse(buf);
        } else {
          var resp = await fetch(src_attr, { cache: 'no-store', signal });
          data = await resp.json();
        }
        if(signal.aborted) return;
        this.data = data;
        this.src = src_attr;
      }

      var w = presentation.toPixels(this.getAttribute('width'), 'width')  || 640;
      var h = presentation.toPixels(this.getAttribute('height'), 'height') || 480;

      const hasThree = await presentation.ensureThree();
      if(signal.aborted) return;
      if(!hasThree) {
        var ph = this.querySelector('.scene-3d-error');
        if(!ph) {
          ph = document.createElement('div');
          ph.className = 'error-element scene-3d-error';
          this.appendChild(ph);
          var txt_ph = document.createElement('div');
          txt_ph.innerHTML = language.currentString(363);
          ph.appendChild(txt_ph);
        }
        this._canvas.width = 0;
        this._canvas.height = 0;
        Object.assign(ph.style, {
          width: w + 'px',
          height: h + 'px'
        });
        this._finished_loading = true;
        PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.logPresentationRenderError('scene-3d-json:', language.currentString(363));
        return;
      }

      this._disposeContent();
      var loader = new window.THREE.ObjectLoader();
      this.scene = loader.parse(this.data);
      this.camera = new window.THREE.PerspectiveCamera(45, w / h, 0.1, 1000);
      this.renderer = new window.THREE.WebGLRenderer({ canvas: this._canvas, alpha: true, antialias: true });
      this.renderer.setSize(w, h);
      this._configureAnimation(this.renderer);

      var script = this.querySelector('script[type="x-scene-setup"]');
      if(script) {
        var AsyncFunction = Object.getPrototypeOf(
          async function() {}).constructor;
        var fn = new AsyncFunction(
          'presentation',
          script.textContent
        ).bind(this);
        await fn(presentation);
      }

      if(signal.aborted) return;
      this.renderer.render(this.scene, this.camera);
      this._finished_loading = true;
    } catch(err) {
      if(signal.aborted) return;
      this._disposeContent();
      throw err;
    }
  }
}

customElements.define('scene-3d-json', Scene3dJSON);
