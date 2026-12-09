/**
 * @file JSLAB plot viewer controller and rigid mesh animation
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Retains Plotly mesh buffers and applies native rigid transforms when drawing.
 */
class PRDC_JSLAB_PLOT_MESH_ANIMATION {

  /**
   * Connects rigid meshes to the pinned Plotly renderer.
   * @param {Object} viewer Figure plot viewer.
   * @param {Function} snapshot Current world meshes for exports.
   */
  constructor(viewer, snapshot) {
    this.viewer = viewer;
    this.snapshot = snapshot;
    this.entries = [];
    var plot = viewer.plot_cont;
    var scene = plot._fullLayout?.scene?._scene;
    if(!scene || Plotly.version != '3.3.0' ||
        ['xaxis', 'yaxis', 'zaxis'].some(axis => scene.fullSceneLayout[axis].type != 'linear')) {
      throw new Error('Rigid mesh playback requires the supported linear Plotly scene.');
    }
    this.scene = scene;
    var traces = plot._fullData.map(data => scene.traces[data.uid]);
    if(traces.some(trace => !trace?.mesh ||
        ['draw', 'drawTransparent', 'drawPick'].some(method => typeof trace.mesh[method] != 'function'))) {
      throw new Error('The plot does not contain supported rigid meshes.');
    }
    traces.forEach(trace => {
      var mesh = trace.mesh;
      var entry = { mesh, matrix: null, methods: {} };
      for(const method of ['draw', 'drawTransparent', 'drawPick']) {
        var original = mesh[method];
        entry.methods[method] = original;
        mesh[method] = parameters => original.call(mesh, this._drawParameters(parameters, entry.matrix));
      }
      this.entries.push(entry);
    });
  }

  /**
   * Composes the native world matrix with Plotly's normalization and camera.
   * @param {Object} parameters Plotly draw parameters.
   * @param {Float32Array} matrix Native column-major transform.
   * @returns {Object} Parameters for the retained mesh.
   */
  _drawParameters(parameters, matrix) {
    if(!matrix) {
      return parameters;
    }
    var scale = [...this.scene.dataScale, 1];
    var model = parameters.model;
    var result = new Float32Array(16);
    for(let column = 0; column < 4; column++) {
      for(let row = 0; row < 4; row++) {
        for(let k = 0; k < 4; k++) {
          result[column * 4 + row] += model[k * 4 + row] * matrix[column * 4 + k] * scale[k] / scale[column];
        }
      }
    }
    return { ...parameters, model: result };
  }

  /**
   * Changes shader matrices and requests an existing-scene redraw.
   * @param {Float32Array[]} matrices Native transforms in mesh order.
   * @returns {void}
   */
  update(matrices) {
    if(matrices.length != this.entries.length) {
      throw new Error('Rigid scene mesh count changed during playback.');
    }
    matrices.forEach((matrix, index) => {
      this.entries[index].matrix = matrix;
      this.entries[index].mesh.dirty = true;
    });
    this.scene.glplot.redraw();
  }

  /**
   * Returns current world coordinates together with existing trace options.
   * @returns {Object[]} Plotly export traces.
   */
  exportData() {
    var meshes = this.snapshot();
    return this.viewer.plot_cont.data.map((trace, index) => ({ ...trace, ...meshes[index] }));
  }

  /**
   * Releases renderer hooks before replacing the plot.
   * @returns {void}
   */
  dispose() {
    this.entries.forEach(entry => Object.assign(entry.mesh, entry.methods));
    this.entries = [];
    this.snapshot = null;
  }
}

/**
 * Controls the plot viewer inside a figure window.
 */
class PRDC_JSLAB_PLOT_VIEWER {

  /**
   * Initializes an instance of the PRDC_JSLAB_PLOT_VIEWER class.
   */
  constructor() {
    var obj = this;
    this.figure_content = document.getElementById('figure-content');
    this.plot_cont;

    this.update_queue = new Map();
    this._draw_queue = [];
    this._image_captures = new Set();
    this.update_frame = undefined;
    this.drawing = false;
    this._onWindowResize = () => this.resize();
    globalThis.addEventListener?.('resize', this._onWindowResize);
    const controls = document.getElementById('figure-controls');
    if(controls) {
      this._controls_resize = new ResizeObserver(this._onWindowResize);
      this._controls_resize.observe(controls);
    }
    globalThis.addEventListener?.('beforeunload', () => this._close(), { once: true });
    globalThis.__JSLAB_RENDERER_CLOSE__ = () => this._close();
  }

  /**
   * Attaches the Figure toolbar to the plot on either a window or an inline surface.
   * @param {Function} [save] Saves the current figure.
   * @param {Function} [reset] Restores the figure's original view.
   */
  bindMenu(save, reset) {
    this._menu_cleanup?.();
    const dom = document;
    const button = dom.getElementById('figure-menu-button');
    const menu = dom.getElementById('figure-menu-container');
    const listeners = new AbortController();
    const on = (target, event, handler) => target.addEventListener(event, e => {
      if(!listeners.signal.aborted) return handler(e);
    }, { signal: listeners.signal });
    let leave_timer;
    const setState = (name, enabled) => {
      button.classList.toggle(name, enabled);
      menu.classList.toggle(name, enabled);
    };
    on(button, 'click', event => {
      event.stopPropagation();
      setState('active', !button.classList.contains('active'));
    });
    on(dom, 'click', event => {
      if(!menu.contains(event.target) && !button.contains(event.target)) setState('active', false);
    });
    on(menu, 'mouseenter', () => {
      clearTimeout(leave_timer);
      setState('hovered', true);
    });
    on(menu, 'mouseleave', () => {
      clearTimeout(leave_timer);
      leave_timer = setTimeout(() => setState('hovered', false), 300);
    });
    const tools = {
      'zoom-menu': 'button[data-attr="dragmode"][data-val="zoom"]',
      'zoom-in-menu': 'button[data-attr="zoom"][data-val="in"]',
      'zoom-out-menu': 'button[data-attr="zoom"][data-val="out"]',
      'pan-menu': 'button[data-attr="dragmode"][data-val="pan"]',
      'fit-menu': 'button[data-attr="zoom"][data-val="auto"]',
      'pan-menu-3d': 'button[data-attr="scene.dragmode"][data-val="pan"]',
      'rotate-menu-3d': 'button[data-attr="scene.dragmode"][data-val="orbit"]',
      'fit-menu-3d': 'button[data-attr="resetDefault"]'
    };
    for(const [id, selector] of Object.entries(tools)) {
      on(dom.getElementById(id), 'click', () => this.plot_cont?.querySelector(selector)?.click());
    }
    if(save) on(dom.getElementById('save-as-menu'), 'click', () => save());
    if(reset) {
      on(dom.getElementById('reset-menu'), 'click', () => reset());
      on(dom.getElementById('reset-menu-3d'), 'click', () => reset());
    }
    this._menu_cleanup = () => {
      clearTimeout(leave_timer);
      listeners.abort();
    };
  }

  /**
   * Loads fonts referenced by a Plotly layout before Plotly measures text.
   * @param {Object} layout - Full or flattened Plotly layout update.
   * @returns {Promise<void>}
   */
  async _loadLayoutFonts(layout) {
    if(!document.fonts || typeof document.fonts.load != 'function' ||
        !layout || typeof layout != 'object') {
      return;
    }

    var full_layout = this.plot_cont && this.plot_cont._fullLayout
      ? this.plot_cont._fullLayout
      : {};
    var font_specs = [];

    var addFont = function(font, fallback) {
      font = font && typeof font == 'object' ? font : {};
      fallback = fallback && typeof fallback == 'object' ? fallback : {};
      var family = font.family || fallback.family;
      var size = Number(font.size || fallback.size || 12);
      if(typeof family == 'string' && family.trim().length) {
        font_specs.push(size + 'px ' + family);
      }
    };

    var layout_font = layout.font && typeof layout.font == 'object'
      ? layout.font
      : {};
    if(layout.hasOwnProperty('font.family')) {
      layout_font = Object.assign({}, layout_font, {
        family: layout['font.family']
      });
    }
    if(layout.hasOwnProperty('font.size')) {
      layout_font = Object.assign({}, layout_font, {
        size: layout['font.size']
      });
    }
    addFont(layout_font, full_layout.font);

    var legend = layout.legend && typeof layout.legend == 'object'
      ? layout.legend
      : {};
    var legend_font = legend.font && typeof legend.font == 'object'
      ? legend.font
      : {};
    if(layout.hasOwnProperty('legend.font.family')) {
      legend_font = Object.assign({}, legend_font, {
        family: layout['legend.font.family']
      });
    }
    if(layout.hasOwnProperty('legend.font.size')) {
      legend_font = Object.assign({}, legend_font, {
        size: layout['legend.font.size']
      });
    }
    var current_legend_font = full_layout.legend && full_layout.legend.font;
    addFont(legend_font, current_legend_font || layout_font || full_layout.font);

    await Promise.all(Array.from(new Set(font_specs)).map(function(font_spec) {
      return document.fonts.load(font_spec).catch(function() {
        // Plotly will use the browser fallback for an unavailable font.
      });
    }));
  }

  /**
   * Set a new plot container to the figure content.
   * @returns {void}
   */
  setCont() {
    if(this.closed) return;
    this.remove();
    this.plot_cont = document.createElement('div');
    this.plot_cont.className = 'plot-cont';
    this.figure_content.appendChild(this.plot_cont);
  }

  /**
   * Creates a new plot using Plotly in the plot container.
   * @param {Object} plot_in - An object containing plot initial settings.
   * @param {Array} traces - Data traces for the plot.
   * @param {Object} layout - Layout configuration for the plot.
   * @param {Object} config - Additional configuration settings for the plot.
   * @returns {Promise<Element|undefined>} Container that was successfully drawn.
   */
  async newPlot(plot_in, traces, layout, config) {
    return this._drawPlot(layout, [traces, layout, { ...config, responsive: false }]);
  }

  /**
   * Draws a plot on a container that has not been used by an earlier plot.
   * @param {Object} layout Layout used to determine which fonts to load.
   * @param {Array} args Plotly newPlot arguments following the container.
   * @returns {Promise<Element|undefined>} Container that was successfully drawn.
   */
  async _drawPlot(layout, args) {
    if(this.closed || !this.plot_cont) return;
    if(this._render_container === this.plot_cont || this.drawing) this.setCont();
    const container = this.plot_cont;
    this._render_container = container;
    const build = this._building = { container };
    const canceled = new Promise(resolve => { build.cancel = () => resolve(false); });
    this._cancelUpdates();
    try {
      this._disposeMeshAnimation();
      const draw = async () => {
        await this._loadLayoutFonts(layout);
        if(!this._ownsContainer(container)) return false;
        await Plotly.newPlot(container, ...args);
        return true;
      };
      if(await Promise.race([draw(), canceled]) && this._ownsContainer(container)) return container;
    } catch(error) {
      if(this._ownsContainer(container)) throw error;
    } finally {
      if(this._building === build) {
        this._building = undefined;
        this._startNextDraw();
        this._scheduleUpdate();
      }
    }
  }

  /**
   * Checks whether a captured container still owns rendering in this figure.
   * @param {Element} container Container captured by a plot operation.
   * @returns {boolean} Whether the operation can still use the figure.
   */
  _ownsContainer(container) {
    return !this.closed && Boolean(container) && this.plot_cont === container;
  }

  /**
   * Queues a renderer operation so it can safely share Plotly's mutable graph state.
   * @param {Element} container Plot container owned by the operation.
   * @param {Function} draw Starts the operation when the renderer is ready.
   * @param {Function} [prepare] Optional async preparation outside the draw queue's active slot.
   * @returns {Promise<*>|undefined} Operation result or undefined after removal.
   */
  _enqueueDraw(container, draw, prepare) {
    if(!this._ownsContainer(container)) return;
    const task = { container, draw, ready: !prepare, needs_preparation: Boolean(prepare) };
    task.completion = new Promise((resolve, reject) => {
      task.resolve = resolve;
      task.reject = reject;
      this._draw_queue.push(task);
    });
    if(prepare) this._prepareDraw(task, prepare);
    else this._startNextDraw();
    return task.completion;
  }

  /**
   * Prepares a queued draw while ready operations continue to use the renderer.
   * @param {Object} task Draw waiting for preparation.
   * @param {Function} prepare Reads prerequisites such as fonts.
   * @returns {Promise<void>} Preparation completion.
   */
  async _prepareDraw(task, prepare) {
    try {
      await prepare();
      if(!this._ownsContainer(task.container)) return;
      task.ready = true;
      this._startNextDraw();
    } catch(error) {
      if(!this._ownsContainer(task.container)) return;
      this._draw_queue.splice(this._draw_queue.indexOf(task), 1);
      task.reject(error);
      this._startNextDraw();
    }
  }

  /**
   * Runs ready mutations, preserving the order of layout changes that load fonts.
   * @returns {Promise<void>}
   */
  async _startNextDraw() {
    if(this._active_draw || this._building) return;
    const first_prepared = this._draw_queue.find(task => task.needs_preparation);
    const index = this._draw_queue.findIndex(task => task.ready && (!task.needs_preparation || task === first_prepared));
    if(index === -1) return;
    const [task] = this._draw_queue.splice(index, 1);
    this._active_draw = task;
    try {
      const result = await task.draw();
      if(this._ownsContainer(task.container)) task.resolve(result);
    } catch(error) {
      if(this._ownsContainer(task.container)) task.reject(error);
    } finally {
      if(this._active_draw === task) {
        this._active_draw = undefined;
        this._startNextDraw();
      }
    }
  }

  /**
   * Settles operations before removing their container, even if Plotly is still awaiting work.
   * @returns {void}
   */
  _cancelDraws() {
    this._active_draw?.resolve();
    this._active_draw = undefined;
    for(const task of this._draw_queue.splice(0)) task.resolve();
  }

  /**
   * Enables retained rigid meshes when the pinned renderer supports them.
   * @param {Function} snapshot Current world meshes for image and data exports.
   * @returns {boolean} Whether shader-based rigid playback is available.
   */
  initMeshAnimation(snapshot) {
    if(this.closed || !this.plot_cont?.data) return false;
    try {
      this._disposeMeshAnimation();
      this.mesh_animation = new PRDC_JSLAB_PLOT_MESH_ANIMATION(this, snapshot);
      return true;
    } catch(error) {
      return false;
    }
  }

  /**
   * Applies native rigid transforms without recalculating Plotly traces.
   * @param {Float32Array[]} matrices World transforms in initial mesh order.
   * @returns {void}
   */
  updateMeshTransforms(matrices) {
    this.mesh_animation?.update(matrices);
  }

  /**
   * Restores mesh draw methods and releases the world-coordinate snapshot.
   * @returns {void}
   */
  _disposeMeshAnimation() {
    const animation = this.mesh_animation;
    this.mesh_animation = null;
    animation?.dispose();
  }

  /**
   * Queues trace-update objects for the next animation-frame batch flush.
   * @param {Object|Object[]} traces Trace updates to apply.
   * @param {number|number[]} [N] Trace indices, or all traces when omitted.
   * @returns {void}
   */
  updateData(traces, N) {
    if(this.closed || !this.plot_cont?.data) return;
    traces = Array.isArray(traces) ? traces : [traces];
    var idxs = typeof N === 'undefined'
      ? this.plot_cont.data.map((_, i) => i)
      : (Array.isArray(N) ? N : [N]);

    idxs.forEach((idx, k) => this._queueTraceUpdate(idx, traces.length === idxs.length ? traces[k] : traces[0]));

    this._scheduleUpdate();
  }

  /**
   * Queues trace-update objects for the next animation-frame batch flush.
   * @param {Object|Object[]} data - Single trace or array of traces, each with an `id` and properties to restyle.
   * @returns {void}
   */
  updateDataById(data) {
    if(this.closed || !this.plot_cont?.data) return;
    const list = Array.isArray(data) ? data : [data];
    const batch = list.length > 1 ? { refreshed: false } : undefined;
    for(const item of list) {
      const id = item?.id;
      if(id || id === 0) {
        const index = this._traceIndexById(id, batch);
        this._queueTraceUpdate(index < 0 && typeof id === 'number' ? id : index, item);
      }
    }

    this._scheduleUpdate();
  }

  /**
   * Resolves a trace ID against the current Plotly data array.
   * @param {number|string} key Trace ID supplied by the caller.
   * @param {Object} [batch] Tracks whether misses have already refreshed the lookup in this batch.
   * @returns {number} Trace index or -1 if the ID is missing.
   */
  _traceIndexById(key, batch) {
    if(key == null) return -1;
    const data = this.plot_cont.data;
    const cached_index = this._trace_lookup?.indices.get(key);
    if(this._trace_lookup?.data !== data || this._trace_lookup.length !== data.length ||
        (cached_index !== undefined && data[cached_index]?.id !== key) ||
        (cached_index === undefined && batch?.refreshed === false)) {
      const indices = new Map();
      data.forEach((trace, index) => {
        if(trace && !indices.has(trace.id)) indices.set(trace.id, index);
      });
      this._trace_lookup = { data, length: data.length, indices };
      if(batch) batch.refreshed = true;
    }
    return this._trace_lookup.indices.get(key) ?? (batch ? -1 : data.findIndex(trace => trace?.id === key));
  }

  /**
   * Keeps the latest value of each property for an existing trace until its next draw.
   * @param {number|string} key Trace index or ID supplied by the caller.
   * @param {Object} update Latest trace values.
   * @returns {void}
   */
  _queueTraceUpdate(key, update) {
    const index = typeof key === 'number' ? key : this._traceIndexById(key);
    if(!Number.isInteger(index) || index < 0 || !update) return;
    const trace = this.plot_cont.data[index];
    if(!trace) return;
    const has_id = typeof trace.id === 'string' || typeof trace.id === 'number';
    const id = has_id && this._traceIndexById(trace.id) === index ? trace.id : undefined;
    const queue_key = id ?? trace;
    const entry = this.update_queue.get(queue_key) || { trace, index, id, properties: new Map() };
    entry.trace = trace;
    entry.index = index;
    const { properties } = entry;
    const set = (name, value) => {
      properties.delete(name);
      const normalized = Array.isArray(value) && value.length === 1 && Array.isArray(value[0]) ? value[0] : value;
      properties.set(name, normalized);
    };
    for(const [name, value] of Object.entries(update)) {
      if(name === 'id') continue;
      if(value && typeof value === 'object' && !Array.isArray(value) && !ArrayBuffer.isView(value)) {
        for(const [property, nested] of Object.entries(value)) set(name + '.' + property, nested);
      } else {
        set(name, value);
      }
    }
    if(properties.size) this.update_queue.set(queue_key, entry);
  }

  /**
   * Schedules the latest queued data after the current Plotly draw completes.
   * @returns {void}
   */
  _scheduleUpdate() {
    if(this.closed || !this.plot_cont || this.update_frame !== undefined ||
        this._building?.container === this.plot_cont || this.drawing || !this.update_queue.size) {
      return;
    }
    const container = this.plot_cont;
    const frame = requestAnimationFrame(() => {
      if(this.update_frame !== frame || !this._ownsContainer(container)) return;
      this._flushUpdates().catch(error => {
        if(this._ownsContainer(container)) console.error(error);
      });
    });
    this.update_frame = frame;
  }

  /**
   * Releases pending work owned by a plot container.
   * @returns {void}
   */
  _cancelUpdates() {
    if(this.update_frame !== undefined) {
      cancelAnimationFrame(this.update_frame);
      this.update_frame = undefined;
    }
    this.update_queue.clear();
  }

  /**
   * Releases the plot while its renderer and graphics context are still available.
   * @returns {void}
   */
  _close() {
    if(this.closed) return;
    this.closed = true;
    this._menu_cleanup?.();
    globalThis.removeEventListener?.('resize', this._onWindowResize);
    this._controls_resize?.disconnect();
    this.remove();
  }

  /**
   * Removes the current plot container without forwarding queued updates to its replacement.
   * @returns {void}
   */
  remove() {
    const container = this.plot_cont;
    this.plot_cont = undefined;
    this._render_container = undefined;
    this._building?.cancel();
    this._building = undefined;
    this._trace_lookup = undefined;
    this.drawing = false;
    this._cancelUpdates();
    this._cancelResize();
    this._cancelDraws();
    for(const resolve of this._image_captures) resolve();
    this._image_captures.clear();
    try {
      this._disposeMeshAnimation();
    } finally {
      if(container) {
        try { PRDC_JSLAB_PLOT_3D_VECTOR_EXPORT.purgePlot(container); } finally { container.remove(); }
      }
    }
  }

  /**
   * Flushes all queued updates (internal).
   * @returns {Promise<void>}
   */
  async _flushUpdates() {
    this.update_frame = undefined;
    if(this.closed || !this.plot_cont || this.drawing || !this.update_queue.size) {
      return;
    }
    const container = this.plot_cont;
    const draw = this.drawing = {};
    try {
      await this._enqueueDraw(container, () => this._applyUpdates(container));
    } finally {
      if(this.drawing === draw) {
        this.drawing = false;
        this._scheduleUpdate();
      }
    }
  }

  /**
   * Waits for earlier draws and applies queued trace data before an export reads the plot.
   * @returns {Promise<*>|undefined} Completion of the export flush.
   */
  flushUpdates() {
    if(!this._building && !this._active_draw && !this._draw_queue.length && !this.drawing && !this.update_queue.size) return;
    const container = this.plot_cont;
    const flush = () => this._enqueueDraw(container, () => this._applyUpdates(container));
    // Ordinary draws can overtake layout preparation, but exports must include it.
    const preparing = this._draw_queue.filter(task => !task.ready).map(task => task.completion);
    return preparing.length ? Promise.allSettled(preparing).then(flush) : flush();
  }

  /**
   * Applies the latest queued properties to each trace when the renderer becomes available.
   * @param {Element} container Plot that owns the queued traces.
   * @returns {Promise<*>|undefined} Plotly restyle completion.
   */
  _applyUpdates(container) {
    var updates = this.update_queue;
    this.update_queue = new Map();

    const restyle_indices = [];
    const restyle_props = new Map();
    const lookup = {};
    for(const entry of updates.values()) {
      const index = this._queuedTraceIndex(container.data, entry, lookup);
      if(index < 0) continue;
      const slot = restyle_indices.push(index) - 1;
      for(const [name, value] of entry.properties) {
        let values = restyle_props.get(name);
        if(!values) {
          values = [];
          restyle_props.set(name, values);
        }
        values[slot] = value;
      }
    }

    if(restyle_indices.length) {
      // Plotly rejects a restyle containing both an attribute and one of its descendants.
      for(const name of restyle_props.keys()) {
        for(const separator of name.matchAll(/[.\[]/g)) {
          if(restyle_props.has(name.slice(0, separator.index))) {
            return this._applyOverlappingUpdates(container, updates);
          }
        }
      }
      // Plotly repeats short property arrays across the selected traces.
      for(const values of restyle_props.values()) values.length = restyle_indices.length;
      return Plotly.restyle(container, Object.fromEntries(restyle_props), restyle_indices);
    }
  }

  /**
   * Resolves a queued trace after reordering or cloning by Plotly.
   * @param {Array} data Current Plotly traces.
   * @param {Object} entry Original trace, index and optional trace ID.
   * @param {Object} [lookup] Shared lookup for a batch reading the same trace array synchronously.
   * @returns {number} Current index or -1 if the trace cannot be identified.
   */
  _queuedTraceIndex(data, { trace, index, id }, lookup) {
    if(data[index] === trace) return index;
    if(lookup) {
      if(!lookup.traces) {
        lookup.traces = new Map();
        lookup.ids = new Map();
        data.forEach((candidate, position) => {
          if(!lookup.traces.has(candidate)) lookup.traces.set(candidate, position);
          const candidate_id = candidate?.id;
          if(typeof candidate_id === 'string' || typeof candidate_id === 'number') {
            lookup.ids.set(candidate_id, lookup.ids.has(candidate_id) ? -1 : position);
          }
        });
      }
      return lookup.traces.get(trace) ?? lookup.ids.get(id) ?? -1;
    }
    const moved = data.indexOf(trace);
    if(moved >= 0 || id === undefined) return moved;
    const sameId = candidate => candidate?.id === id;
    const named = data.findIndex(sameId);
    return named === data.findLastIndex(sameId) ? named : -1;
  }

  /**
   * Batches overlapping attributes while preserving the update order of each trace.
   * @param {Element} container Plot that owns the queued traces.
   * @param {Map} updates Latest ordered properties by trace identity.
   * @returns {Promise<void>} Restyle completion.
   */
  async _applyOverlappingUpdates(container, updates) {
    const pending = new Map();
    for(const entry of updates.values()) {
      const properties = entry.properties.entries();
      pending.set(entry, { properties, current: properties.next() });
    }
    while(pending.size && this._ownsContainer(container)) {
      const first = pending.values().next().value;
      const [name] = first.current.value;
      const indices = new Set();
      const values = [];
      const lookup = {};
      for(const [entry, cursor] of pending) {
        const [property, value] = cursor.current.value;
        if(property !== name) continue;
        const index = this._queuedTraceIndex(container.data, entry, lookup);
        if(index < 0) {
          pending.delete(entry);
          continue;
        }
        if(indices.has(index)) continue;
        indices.add(index);
        values.push(value);
        cursor.current = cursor.properties.next();
        if(cursor.current.done) pending.delete(entry);
      }
      if(indices.size) await Plotly.restyle(container, { [name]: values }, Array.from(indices));
    }
  }

  /**
   * Updates the layout of the existing plot.
   * @param {Object} layout - Layout configuration to apply to the plot.
   * @returns {Promise<void>|undefined} Completion of the layout change.
   */
  relayout(layout) {
    const container = this.plot_cont;
    return this._enqueueDraw(container, () => Plotly.relayout(container, layout), () => {
      // Keep all layout changes ordered, but only prepare fonts when the layout changes them.
      if(layout && (Object.hasOwn(layout, 'font') || Object.hasOwn(layout, 'font.family') ||
          Object.hasOwn(layout, 'font.size') || Object.hasOwn(layout.legend ?? {}, 'font') ||
          Object.hasOwn(layout, 'legend.font.family') || Object.hasOwn(layout, 'legend.font.size'))) {
        return this._loadLayoutFonts(layout);
      }
    });
  }

  /**
   * Restyles the plot with updated trace data.
   * @param {Object} traces - The trace data to apply styling changes to.
   * @param {number} N - The index or length of data for styling adjustments.
   * @returns {Promise<*>|undefined} Completion of the trace style change.
   */
  restyle(traces, N) {
    const container = this.plot_cont;
    return this._enqueueDraw(container, async () => {
      this._trace_lookup = undefined;
      try {
        return await Plotly.restyle(container, traces, N);
      } finally {
        if(this._ownsContainer(container)) this._trace_lookup = undefined;
      }
    });
  }

  /**
   * Queues an autosize at the next frame, sharing it with other pending resize requests.
   * @returns {Promise<void>|undefined} Resize completion or cancellation on removal.
   */
  resize() {
    const container = this.plot_cont;
    if(!this._ownsContainer(container) || !container.layout) return;
    if(!this._queued_resize) {
      const request = { container };
      request.promise = new Promise((resolve, reject) => {
        request.resolve = resolve;
        request.reject = reject;
      });
      request.promise.catch(error => {
        if(this._ownsContainer(container)) console.error(error);
      });
      this._queued_resize = request;
      this._scheduleResize();
    }
    return this._queued_resize.promise;
  }

  /**
   * Schedules one resize frame when the preceding resize has finished.
   * @returns {void}
   */
  _scheduleResize() {
    const request = this._queued_resize;
    if(!request || this._active_resize || request.frame !== undefined) return;
    request.frame = requestAnimationFrame(() => {
      if(this._queued_resize !== request) return;
      this._queued_resize = undefined;
      this._active_resize = request;
      this._applyResize(request);
    });
  }

  /**
   * Updates the dimensions without adding a resize action to Plotly's undo history.
   * @param {Object} request Resize request and its container.
   * @returns {Promise<void>}
   */
  async _applyResize(request) {
    const { container } = request;
    try {
      await this._enqueueDraw(container, async () => {
        const layout = container.layout;
        if(!layout || (layout.width && layout.height) || !container.getClientRects().length) return;
        const { changed, autoplay } = container;
        container.autoplay = true;
        try {
          await Plotly.relayout(container, { autosize: true });
        } finally {
          if(this._ownsContainer(container)) {
            container.autoplay = autoplay;
            container.changed = changed;
          }
        }
      });
      request.resolve();
    } catch(error) {
      if(this._ownsContainer(container)) request.reject(error);
    } finally {
      if(this._active_resize === request) {
        this._active_resize = undefined;
        this._scheduleResize();
      }
    }
  }

  /**
   * Cancels queued work and settles callers before the old plot is purged.
   * @returns {void}
   */
  _cancelResize() {
    const queued = this._queued_resize;
    if(queued?.frame !== undefined) cancelAnimationFrame(queued.frame);
    queued?.resolve();
    this._active_resize?.resolve();
    this._queued_resize = undefined;
    this._active_resize = undefined;
  }

  /**
   * Converts the plot to an image.
   * @param {string} ext - The image format extension (e.g., 'png', 'jpeg').
   * @param {Array} size - Optional size of image.
   * @param {boolean} [vector_3d=true] Export 3D geometry as SVG paths when requested.
   * @returns {Promise<string|undefined>} Image data URL or undefined after removal.
   */
  async toImage(ext, size, vector_3d = true) {
    const container = this.plot_cont;
    if(!this._ownsContainer(container) || !container.data) return;
    const layout = container._fullLayout;
    const has_3d = layout?._subplots?.gl3d?.length;
    var width = has_3d ? layout.width : container.clientWidth;
    var height = has_3d ? layout.height : container.clientHeight;
    if(typeof size != 'undefined') {
      width = size[0];
      height = size[1];
    }
    var source = this.mesh_animation ? { data: this.mesh_animation.exportData(),
      layout: container.layout, config: container._context } : container;
    let release;
    try {
      const capture = async () => {
        if(has_3d) {
          if(vector_3d && ext === 'svg') {
            return PRDC_JSLAB_PLOT_3D_VECTOR_EXPORT.export(container, source, width, height);
          }
          source = { data: structuredClone(source.data),
            layout: PRDC_JSLAB_PLOT_3D_VECTOR_EXPORT.snapshotLayout(container, source.layout),
            config: source._context || source.config };
          if(ext === 'png') {
            const live = PRDC_JSLAB_PLOT_3D_VECTOR_EXPORT.livePng(container, source, width, height);
            if(live) return live;
          }
        }
        return Plotly.toImage(source, { format: ext, width, height });
      };
      const image = await new Promise((resolve, reject) => {
        release = resolve;
        this._image_captures.add(release);
        capture().then(resolve, reject);
      });
      if(this._ownsContainer(container)) return image;
    } catch(error) {
      if(this._ownsContainer(container)) throw error;
    } finally {
      this._image_captures.delete(release);
    }
  }

  /**
   * Converts the plot to an json object.
   * @returns {Object|string|undefined} JSON of the current plot.
   */
  toJSON() {
    if(this.closed || !this.plot_cont?.data) return;
    var json = Plotly.Plots.graphJson(this.plot_cont,
      undefined, undefined, undefined, true);
    if(!this.mesh_animation) {
      return json;
    }
    var data = typeof json == 'string' ? JSON.parse(json) : json;
    data.data = this.mesh_animation.exportData().map(trace => Object.fromEntries(
      Object.entries(trace).map(([key, value]) => [key, ArrayBuffer.isView(value) ? Array.from(value) : value])));
    return typeof json == 'string' ? JSON.stringify(data) : data;
  }

  /**
   * Sets the plot data from JSON.
   * @param {Object} data Saved plot data, layout and configuration.
   * @returns {Promise<Element|undefined>} Container that was successfully drawn.
   */
  async fromJSON(data) {
    return this._drawPlot(data?.layout || {}, [{ ...data, config: { ...data?.config, responsive: false } }]);
  }
}

var plot = new PRDC_JSLAB_PLOT_VIEWER();
