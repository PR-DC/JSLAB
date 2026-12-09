/**
 * @file JSLAB library gui submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_UI_ANIMATION } = require('../windows/ui');
const { PRDC_JSLAB_UI_CONTROL } = require('../windows/ui-control');
const { PRDC_JSLAB_UI_CONTAINER } = require('../windows/ui-container');
const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');
const { PRDC_JSLAB_LIVE_CONTROLS } = require('./gui-live');
const { defineControl } = require('./gui-control');

const animation_timers = {
  setInterval: globalThis.setInterval.bind(globalThis),
  clearInterval: globalThis.clearInterval.bind(globalThis),
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis)
};

/**
 * Class for JSLAB gui submodule.
 */
class PRDC_JSLAB_LIB_GUI {

  /**
   * Initializes the gui submodule.
   * @param {Object} jsl Reference to the main JSLAB object.
   * @param {Object} [timers] Captured platform timer functions.
   */
  constructor(jsl, timers = animation_timers) {
    this.jsl = jsl;
    this._timers = timers;
    this._animation_timers = new Set();
    this._temporary_classes = new WeakMap();
    this._live_controls = new PRDC_JSLAB_LIVE_CONTROLS(jsl);
    this._ui_containers = new WeakMap();
  }

  /**
   * Adds a JSLAB UI control to a Figure or to the current Live Script section.
   * Use uicontrol(options, onChange) for the current Figure or section, or
   * uicontrol(parent, options, onChange) to place it with a particular Figure.
   * The callback may return a Promise. Buttons pass null and do not call onChange during setup.
   * @param {number|Object} [parent] Figure ID, Figure or plot handle, panel or tab.
   * @param {Object} options Control definition.
   * @param {string} [options.type] JSLAB type: button, togglebutton, checkbox, radio, text (editable), textarea, label, slider, listbox, dropdown or number.
   * @param {string} [options.style] MATLAB-style name: pushbutton, togglebutton, checkbox, radiobutton, edit, text (static), slider, listbox or popupmenu.
   * @param {string} options.label Visible control label.
   * @param {number|string|boolean|Array<number|string>} [options.value] Initial control value.
   * @param {number} [options.min] Numeric minimum.
   * @param {number} [options.max] Numeric maximum.
   * @param {number|string} [options.step] Numeric step or "any".
   * @param {Array<number|string>} [options.choices] Values for dropdowns, radio groups and list boxes.
   * @param {boolean} [options.multiple=false] Allow a list box to return multiple values as an array.
   * @param {boolean} [options.multiline=false] Use a multiline field for the edit style.
   * @param {Function} [onChange] Callback receiving the selected value.
   * @returns {Promise<*>} Initial control value after setup.
   */
  async uicontrol(parent, options, onChange) {
    if(arguments.length === 1 || (arguments.length === 2 && (typeof options !== 'object' || options === null))) {
      onChange = options;
      options = parent;
      parent = undefined;
    }
    const control = defineControl(options, onChange, this.jsl.inter.lang.currentString(817));
    const callback = onChange ?? (() => {});
    const target = this._uiTarget(parent);
    if(target.container?.layout.type === 'tabgroup') throw this._invalidUILayout();
    this.jsl.ignore_output = true;
    this.jsl.no_ans = true;
    if(this._live_controls.active) {
      const figure = target.container?.layout.figure ?? target.figure?._live_output?.id;
      return this._live_controls.add(control, callback, figure, target.container?.layout.id);
    }
    const figure = await this._readyUIFigure(target.figure);
    const widget = new PRDC_JSLAB_UI_CONTROL(figure.dom, control, value => {
      if(this._live_controls.active) return false;
      control.value = Array.isArray(value) ? [...value] : value;
      return callback(value);
    }, this._listenInput.bind(this));
    widget.update(control, true);
    this._mountUI(figure, widget, target.container);
    return control.value;
  }

  /**
   * Creates a titled panel for controls and nested containers.
   * @param {number|Object} [parent] Figure, panel or tab. Pass options alone for the current Figure or section.
   * @param {Object} [options] Panel options.
   * @param {string} [options.title] Heading text.
   * @returns {Promise<Object>} Panel handle to pass to UI functions.
   */
  uipanel(parent, options) {
    return this._createUIContainer('panel', parent, options);
  }

  /**
   * Creates a group that displays one tab at a time.
   * @param {number|Object} [parent] Figure, panel or tab. Pass options alone for the current Figure or section.
   * @param {Object} [options] Group options.
   * @param {string} [options.title] Accessible name for the tab list.
   * @returns {Promise<Object>} Tab group handle.
   */
  uitabgroup(parent, options) {
    return this._createUIContainer('tabgroup', parent, options);
  }

  /**
   * Adds a tab to a group. The first tab is selected when the group is created.
   * @param {Object} parent Tab group handle.
   * @param {Object} options Tab options.
   * @param {string} options.title Text displayed on the tab.
   * @returns {Promise<Object>} Tab handle to pass to UI functions.
   */
  uitab(parent, options) {
    return this._createUIContainer('tab', parent, options);
  }

  /** Creates the same container layout for a live section or a Figure document. */
  async _createUIContainer(type, parent, options) {
    if(type !== 'tab' && options === undefined && parent && typeof parent === 'object' &&
        !this._ui_containers.has(parent) && parent.fid === undefined) {
      options = parent;
      parent = undefined;
    }
    if(options !== undefined && (!options || typeof options !== 'object' || Array.isArray(options))) {
      throw this._invalidUILayout();
    }
    const title = options?.title ?? '';
    if(typeof title !== 'string' || (type === 'tab' && !title.trim())) throw this._invalidUILayout();
    const target = this._uiTarget(parent);
    if((type === 'tab') !== (target.container?.layout.type === 'tabgroup')) throw this._invalidUILayout();

    const handle = Object.freeze({});
    const section = this._live_controls.active;
    const layout = { type, title };
    this.jsl.ignore_output = true;
    this.jsl.no_ans = true;
    if(section) {
      const figure = target.container?.layout.figure ?? target.figure?._live_output?.id;
      if(figure !== undefined) layout.figure = figure;
      if(target.container) layout.parent = target.container.layout.id;
      this._live_controls.addLayout(layout);
      this._ui_containers.set(handle, { layout, section_id: section.id });
    } else {
      const figure = await this._readyUIFigure(target.figure);
      const widget = new PRDC_JSLAB_UI_CONTAINER(figure.dom, layout, this._listenInput.bind(this));
      const state = { layout, figure, widget };
      this._mountUI(figure, widget, target.container, () => {
        state.figure = state.widget = undefined;
        state.retired = true;
      });
      this._ui_containers.set(handle, state);
    }
    return handle;
  }

  /** Resolves a Figure or an active container owned by the current execution context. */
  _uiTarget(parent) {
    if(parent === undefined) return {};
    const container = this._ui_containers.get(parent);
    if(container) {
      if(container.retired || container.section_id !== this._live_controls.active?.id ||
          (container.widget && (!container.figure.dom || !container.widget.element.isConnected))) {
        throw this._invalidUILayout();
      }
      return { container, figure: container.figure };
    }
    const fid = typeof parent === 'number' ? parent : parent?.fid;
    const figure = Number.isSafeInteger(fid) && this.jsl.inter.figures.getFigure(fid);
    if(!figure) throw new Error(this.jsl.inter.lang.currentString(819));
    return { figure };
  }

  /** Waits for the current or explicitly selected Figure to have a document. */
  async _readyUIFigure(figure) {
    const { figures, lang } = this.jsl.inter;
    figure ||= figures.getCurrentFigure() || figures.getFigure(figures.figure());
    await this.jsl.awaitResource(figure.ready);
    if(!figure.dom) throw new Error(lang.currentString(819));
    return figure;
  }

  /** Mounts a widget and ties it to the Figure and workspace lifetimes. */
  _mountUI(figure, widget, container, retire) {
    if(container && (!container.widget || !container.widget.element.isConnected)) throw this._invalidUILayout();
    const parent = container?.widget.content || figure.dom.getElementById('figure-controls');
    parent.appendChild(widget.element);
    if(widget.layout?.type === 'tab') container.widget.addTab(widget);
    const windowClosed = figure.win._closedSignal();
    const onClose = () => {
      unregister();
      retire?.();
    };
    const unregister = this.jsl.addForCleanup(widget, () => {
      windowClosed.removeEventListener('abort', onClose);
      try {
        if(windowClosed.aborted) return;
        widget.close?.();
        widget.element.remove();
      } finally {
        retire?.();
      }
    });
    windowClosed.addEventListener('abort', onClose, { once: true });
  }

  /** Reports invalid UI options or a container that cannot accept the requested child. */
  _invalidUILayout() {
    return new Error(this.jsl.inter.lang.currentString(820));
  }

  /**
   * Adds reusable animation controls once the figure and its current plot are ready.
   * @param {number} fid Figure identifier returned by plot().fid or figure().
   * @param {Object} options Playback configuration.
   * @param {Array<number>} options.time Ordered sample timestamps in seconds.
   * @param {Function} options.onFrame Callback receiving index, timestamp and controller; may return a Promise.
   * @param {boolean} [options.play=false] Start playing immediately.
   * @param {boolean} [options.loop=false] Repeat after the final timestamp.
   * @param {number} [options.speed=1] Positive playback speed multiplier.
   * @param {Array<number>} [options.speeds] Speed choices displayed by the control.
   * @param {number} [options.index=0] Initial zero-based sample index.
   * @param {number} [options.interval_ms=16] Minimum interval between frame requests.
   * @param {string} [options.position='bottom'] Control placement: bottom, top or inline.
   * @param {Function} [options.formatTime] Callback formatting the displayed timestamp.
   * @param {string|HTMLElement} [options.parent] Container selector or element in the figure document.
   * @param {number|string} [options.width] Control width in pixels or CSS units.
   * @param {string} [options.unit='s'] Unit shown by the default timestamp formatter.
   * @param {Function} [options.onError] Callback for frame rendering errors.
   * @returns {Promise<Object|false>} Playback controller or false if the figure closed during setup.
   */
  async animationControls(fid, options = {}) {
    var figure = this.jsl.inter.figures.getFigure(fid);
    if(!figure) {
      throw new Error('Animation controls require an existing figure.');
    }
    const plot = figure.plot;
    const isCurrent = () => this.jsl.inter.figures.getFigure(fid) === figure &&
      figure.plot === plot && !plot?._removed;
    try {
      await this.jsl.awaitResource(figure.ready);
      if(!isCurrent()) return false;
      if(plot) await this.jsl.awaitResource(plot.ready);
    } catch(error) {
      if(!isCurrent()) return false;
      throw error;
    }
    if(!isCurrent()) return false;
    if(figure._animation_controls) {
      figure._animation_controls.dispose();
    }
    const { jsl } = this;
    const { onFrame } = options;
    var controls = new PRDC_JSLAB_UI_ANIMATION(figure.dom, Object.assign({}, options, {
      nativePromise: jsl._Promise,
      onFrame: typeof onFrame === 'function' ? function(index, time, controller) {
        const generation = jsl.inter.execution?.generation;
        const epoch = controller._render_epoch;
        const sample = () => {
          if(jsl.ready && !jsl.no_stats && generation === jsl.inter.execution?.generation &&
              epoch === controller._render_epoch && isCurrent()) {
            jsl._scheduleActivityWorkspaceRefresh();
          }
        };
        try {
          const result = onFrame.call(this, index, time, controller);
          return PRDC_JSLAB_EXECUTION.callbackCompletion(result, jsl._Promise || Promise)?.finally(sample);
        } finally {
          sample();
        }
      } : onFrame,
      language: this.jsl.inter.lang,
      createTimer: this._createAnimationTimer.bind(this),
      listen: this.jsl.inter.env._bindUIEvent?.bind(this.jsl.inter.env),
      defer: callback => animation_timers.setTimeout(callback, 0),
      onError: options.onError || (error => this.jsl.inter.env.error(String(error.stack || error), false))
    }));
    figure._animation_controls = controls;
    return controls;
  }

  /**
   * Creates an interval owned by JSLAB interruption and figure cleanup.
   * @param {Function} callback
   * @param {*} delay
   * @param {*} on_cleanup
   * @returns {*}
   */
  _createAnimationTimer(callback, delay, on_cleanup) {
    let run;
    const stop = (current, notify) => {
      if(!current || current !== run) return;
      run = undefined;
      this._animation_timers.delete(control);
      try {
        this._timers.clearInterval(current.interval);
      } finally {
        current.unregister?.();
        if(notify && typeof on_cleanup === 'function') on_cleanup();
      }
    };
    const control = {
      start: () => {
        if(run) return false;
        const current = {};
        const guarded_callback = this.jsl.inter?.execution?.wrap?.(callback) ?? callback;
        current.interval = this._timers.setInterval(function(...args) {
          if(run === current) return guarded_callback.apply(this, args);
        }, delay);
        run = current;
        this._animation_timers.add(control);
        current.unregister = this.jsl.addForCleanup(current, () => stop(current, true));
        return true;
      },
      stop: () => stop(run, false),
      stopAndNotify: () => stop(run, true),
      isRunning: () => run !== undefined
    };
    return control;
  }

  /**
   * Pauses active animation controls during interruption without closing their figures.
   * @returns {void}
   */
  _stopAnimations() {
    for(const timer of Array.from(this._animation_timers)) {
      try {
        timer.stopAndNotify();
      } catch(error) {
        void this._reportCallbackError(error);
      }
    }
  }

  /**
   * Reports whether an element participates in layout flow (i.e., is not `display:none`).
   * @param {HTMLElement|null} el The element to test for visibility in normal document flow.
   * @returns {boolean} `true` if the element has a non-null `offsetParent`; otherwise `false`.
   */
  isVisible(el) {
    return !!el && el.offsetParent !== null;
  }

  /**
   * Reads an input-like element’s value, escapes it for HTML, and returns the result.
   * @param {string|HTMLElement} el_or_sel The element itself or a selector/ID string used to locate it.
   * @returns {string} The escaped string value, or an empty string if the element is not found.
   */
  getElVal(el_or_sel) {
    var el = this._resolveEl(el_or_sel);
    if(!el) {
      return '';
    }
    return this.jsl.inter.format.escapeHTML(this._readVal(el));
  }

  /**
   * Reads an input-like element’s value, converts it to a number, and returns the result.
   * @param {string|HTMLElement} el_or_sel The element itself or a selector/ID string used to locate it.
   * @returns {number} The numeric value or `NaN` if conversion fails.
   */
  getElValNum(el_or_sel) {
    var el = this._resolveEl(el_or_sel);
    if(!el) {
      return NaN;
    }
    return Number(this._readVal(el));
  }

  /**
   * Attaches `input` and `change` listeners to a slider and forwards events to a callback.
   * @param {string|HTMLElement} el The slider element or a selector for delegated listening.
   * @param {Function} fun The function to invoke each time the slider emits `input` or `change`.
   * @returns {void}
   */
  onSliderInput(el, fun) {
    var handler = function(e) {
      return fun.call(this, e);
    };

    if(typeof el === 'string') {
      var doc = this._resolveDoc(el);
      this._delegate(doc, 'input', el, () => true, handler);
      this._delegate(doc, 'change', el, () => true, handler);
    } else {
      var n = el;
      this._listenInput(n, 'input', handler);
      this._listenInput(n, 'change', handler);
    }
  }

  /**
   * Fires a callback when an input loses focus or the user presses Enter, with optional delegation.
   * @param {string|HTMLElement} el Target element or CSS selector for delegation.
   * @param {Function} fun Callback executed with `this` bound to the element that triggered the event.
   * @param {Function} [validator] Optional predicate that must return `true` for the callback to fire.
   * @returns {void}
   */
  onInput(el, fun, validator) {
    const gui = this;
    const handler = function(e) {
      if(typeof validator !== 'function' || validator.call(gui, this, e)) return fun.call(this, e);
    };
    if(typeof el === 'string') {
      var doc = this._resolveDoc(el);
      this._delegate(doc, 'focusout', el, () => true, handler, true);
      this._delegate(doc, 'keyup', el, e => e.key === 'Enter', handler);
    } else {
      var nodes = this._resolveEls(el);
      nodes.forEach(n => {
        this._listenInput(n, 'blur', e => handler.call(n, e));
        this._listenInput(n, 'keyup', e => {
          if(e.key === 'Enter') {
            return handler.call(n, e);
          }
        });
      });
    }
  }

  /**
   * Detects actual value changes in an input and invokes a callback after validation.
   * @param {string|HTMLElement} el Target element or selector for delegated listening.
   * @param {Function} fun Callback executed when the value truly changes.
   * @param {Function} [validator] Optional predicate to approve or reject the change.
   * @returns {void}
   */
  onInputChange(el, fun, validator) {
    this._bindInputChange(el, fun, validator, true);
  }

  /**
   * Like `onInputChange` but triggers only while the element remains focused (active input).
   * @param {string|HTMLElement} el Target element or selector for delegated listening.
   * @param {Function} fun Callback executed when the value changes during active editing.
   * @param {Function} [validator] Optional predicate to approve or reject the change.
   * @returns {void}
   */
  onActiveInputChange(el, fun, validator) {
    this._bindInputChange(el, fun, validator, false);
  }

  /**
   * Programmatically sets an input’s value and records it as the baseline for change tracking.
   * @param {string|HTMLElement} el_or_sel The input element or selector identifying it.
   * @param {string|number} val The value to assign and remember as the “set” value.
   * @returns {void}
   */
  setInputValue(el_or_sel, val) {
    var n = this._resolveEl(el_or_sel);
    if(!n) {
      return;
    }
    n.value = val;
    n.setAttribute('last-val', String(val));
    n.setAttribute('set-val',  String(val));
  }

  /**
   * Updates an input’s value only if it is different from the current content, and records it.
   * @param {string|HTMLElement} el_or_sel The input element or selector identifying it.
   * @param {string|number} val The new value to write and store as the baseline.
   * @returns {void}
   */
  updateInputValue(el_or_sel, val) {
    var n = this._resolveEl(el_or_sel);
    if(!n) {
      return;
    }
    if(n.value != val) {
      n.value = val;
      n.setAttribute('last-val', String(val));
      n.setAttribute('set-val',  String(val));
    }
  }

  /**
   * Restores an input to the value previously stored with `setInputValue`.
   * @param {string|HTMLElement} el_or_sel The input element or selector identifying it.
   * @returns {void}
   */
  resetInputValue(el_or_sel) {
    var n = this._resolveEl(el_or_sel);
    if(!n) {
      return;
    }
    var v = n.getAttribute('set-val');
    if(v !== null) {
      n.value = v;
    }
  }

  /**
   * Adds or removes the `changed` CSS class based on whether the current value differs from the stored baseline.
   * @param {string|HTMLElement} el_or_sel The input element or selector identifying it.
   * @returns {void}
   */
  showInputChanged(el_or_sel) {
    var n = this._resolveEl(el_or_sel);
    if(!n) {
      return;
    }
    var set_val = n.getAttribute('set-val') ?? '';
    n.classList.toggle('changed', String(n.value) !== set_val);
  }

  /**
   * Validates that an input contains a numeric value and briefly highlights errors.
   * @param {string|HTMLElement} el_or_sel The input element or selector identifying it.
   * @returns {Array} Tuple of the parsed number and a validity flag.
   */
  validateInputNumber(el_or_sel) {
    var n = this._resolveEl(el_or_sel);
    if(!n) {
      return [NaN, false];
    }
    var str = this._readVal(n).trim();
    var num = Number(str);
    if(str === '' || Number.isNaN(num)) {
      n.focus();
      this.addClassMs(n, 'error', 400);
      return [num, false];
    }
    return [num, true];
  }

  /**
   * Sets an input’s value and temporarily applies a `warning` class for visual feedback.
   * @param {string|HTMLElement} el_or_sel The input element or selector identifying it.
   * @param {string|number} val The value to assign before flashing the warning.
   * @returns {void}
   */
  setInputWithWarning(el_or_sel, val) {
    var n = this._resolveEl(el_or_sel);
    const document = n?.ownerDocument;
    if(!n || this._getWindowLifetime(document?.defaultView, document).closed) {
      return;
    }
    n.value = val;
    this.addClassMs(n, 'warning', 400);
  }

  /**
   * Applies a CSS class temporarily, restarting its timer on repeat calls.
   * @param {HTMLElement} node The element to which the class will be applied.
   * @param {string} cls The CSS class name to toggle.
   * @param {number} ms The number of milliseconds to keep the class before removal.
   * @returns {void}
   */
  addClassMs(node, cls, ms) {
    const document = node.ownerDocument;
    const { target, event, closed } = this._getWindowLifetime(document?.defaultView, document);
    if(closed) return;
    let classes = this._temporary_classes.get(node);
    if(!classes) {
      classes = new Map();
      this._temporary_classes.set(node, classes);
    }
    classes.get(cls)?.retire(false);
    node.classList.add(cls);
    const current = {};
    const onClose = () => current.retire(false, true);
    current.retire = (remove_class, closed = false) => {
      if(classes.get(cls) !== current) return;
      classes.delete(cls);
      current.unregister?.();
      if(current.timer !== undefined) this._timers.clearTimeout(current.timer);
      if(!closed) target?.removeEventListener(event, onClose);
      if(remove_class) node.classList.remove(cls);
    };
    classes.set(cls, current);
    const expire = () => current.retire(true);
    try {
      current.timer = this._timers.setTimeout(expire, ms);
    } catch(error) {
      expire();
      throw error;
    }
    current.unregister = this.jsl.addForCleanup?.(current, expire);
    target?.addEventListener(event, onClose, { once: true });
  }

  /**
   * Selects the close event for managed and ordinary DOM windows.
   * @param {Window} [view] Window owning the DOM element.
   * @param {Document} [document] Document owning the DOM element.
   * @returns {Object} Event target, event name and whether the window has closed.
   */
  _getWindowLifetime(view, document) {
    const signal = this.jsl.inter.windows?._getWindowDocumentSignal(document) ?? view?.getWindow?.()?._closedSignal?.();
    return { target: signal || view, event: signal ? 'abort' : 'unload', closed: signal?.aborted || view?.closed };
  }

  /**
   * Reports element size changes, retaining the latest while an async callback runs.
   * @param {string|HTMLElement} el_or_sel The element or selector to observe.
   * @param {Function} cb Callback that receives the `ResizeObserverEntry.contentRect` whenever the element resizes.
   * @returns {ResizeObserver|undefined} The observer instance, or `undefined` if the element is not found.
   */
  onResize(el_or_sel, cb) {
    var el = this._resolveEl(el_or_sel);
    if(!el) {
      return;
    }
    const document = el.ownerDocument;
    const view = document?.defaultView;
    if(this._getWindowLifetime(view, document).closed) return;
    const { env, execution } = this.jsl.inter;
    const ResizeObserver = view?.ResizeObserver ?? this.jsl.inter.ResizeObserver;
    let run;
    const notify = (current, size) => {
      if(!current.isCurrent()) return;
      if(current.delivering) {
        current.pending_size = size;
        return;
      }
      current.delivering = true;
      const finish = () => {
        current.delivering = false;
        const next = current.pending_size;
        current.pending_size = undefined;
        if(next !== undefined) notify(current, next);
      };
      const completion = this._invokeWorkspaceCallback(() => current.notify(size), current.isCurrent);
      if(completion) void completion.then(finish, finish);
      else finish();
    };
    const ro = new ResizeObserver(entries => {
      const current = run;
      if(!current || !entries.length) return;
      notify(current, entries[0].contentRect);
    });
    const observe = ro.observe.bind(ro);
    const unobserve = ro.unobserve?.bind(ro);
    const disconnect = ro.disconnect.bind(ro);
    const stop = (current, closed = false) => {
      if(!current || current !== run) return;
      run = undefined;
      current.pending_size = undefined;
      current.targets.clear();
      current.unregister();
      try {
        disconnect();
      } catch(error) {
        if(!closed) throw error;
      } finally {
        if(!closed) current.lifetime?.removeEventListener(current.event, current.onClose);
      }
    };
    const observeTarget = (target, options) => {
      const target_document = target.ownerDocument;
      const target_view = target_document?.defaultView;
      const lifetime = this._getWindowLifetime(target_view, target_document);
      if(lifetime.closed) return;
      const generation = execution?.generation;
      if(run && run.generation !== generation) stop(run);
      const result = observe(target, options);
      if(!run) {
        const current = run = {
          generation,
          targets: new Set(),
          lifetime: lifetime.target,
          event: lifetime.event,
          notify: execution?.wrap?.(cb) ?? cb
        };
        current.stop = () => stop(current);
        current.onClose = () => stop(current, true);
        current.isCurrent = () => run === current && generation === execution?.generation;
        current.unregister = this.jsl.addForCleanup(ro, current.stop);
        if(lifetime.target?.aborted || target_view?.closed) current.onClose();
        else current.lifetime?.addEventListener(current.event, current.onClose, { once: true });
      }
      run?.targets.add(target);
      return result;
    };
    const unobserveTarget = target => {
      unobserve(target);
      if(run?.targets.delete(target) && !run.targets.size) stop(run);
    };
    const disconnectObserver = () => {
      if(run) stop(run);
    };
    const methods = { observe: observeTarget, disconnect: disconnectObserver };
    if(unobserve) methods.unobserve = unobserveTarget;
    for(const [name, method] of Object.entries(methods)) {
      if(env?._setRemoteMethod) env._setRemoteMethod(ro, name, method);
      else ro[name] = method;
    }
    ro.observe(el);
    return ro;
  }

  /**
   * Converts various inputs into an array of HTMLElements.
   * @param {string|HTMLElement|NodeList|Iterable<HTMLElement>} el_or_sel Element, selector, or collection to resolve.
   * @returns {HTMLElement[]} An array of resolved elements (possibly empty).
   */
  _resolveEls(el_or_sel) {
    if(!el_or_sel) {
      return [];
    }
    if(typeof el_or_sel === 'string') {
      return Array.from(document.querySelectorAll(el_or_sel));
    }
    if(el_or_sel.nodeType === 1) {
      return [el_or_sel];
    }
    if(typeof el_or_sel[Symbol.iterator] === 'function') {
      return Array.from(el_or_sel).filter(n => n?.nodeType === 1);
    }
    return [];
  }

  /**
   * Resolves and returns the first HTMLElement that matches the input reference.
   * @param {string|HTMLElement} el_or_sel Element or selector used to locate one element.
   * @returns {HTMLElement|null} The matched element or `null` if none found.
   */
  _resolveEl(el_or_sel) {
    if(typeof el_or_sel === 'string' && el_or_sel) return document.querySelector(el_or_sel);
    return this._resolveEls(el_or_sel)[0] ?? null;
  }

  /**
   * Retrieves the textual value from an input-type or content-editable element.
   * @param {HTMLElement} el The element whose value or text content should be read.
   * @returns {string} The raw string content of the element.
   */
  _readVal(el) {
    if(!el) {
      return '';
    }
    if(typeof el.matches === 'function' && el.matches('[contenteditable]')) {
      return el.textContent;
    }
    return el.value;
  }

  /**
   * Determines the appropriate `Document` context for a given element or selector.
   * @param {string|Node} el_or_sel Element, node list, or selector used to infer a document.
   * @returns {Document} The resolved document object.
   */
  _resolveDoc(el_or_sel) {
    if(typeof el_or_sel !== 'string' && el_or_sel?.ownerDocument) {
      return el_or_sel.ownerDocument;
    }
    return document;
  }

  /**
   * Registers a delegated event listener that triggers a handler when the target matches a selector and passes an optional filter.
   * @param {Document|ShadowRoot} doc The root node on which to listen for the event.
   * @param {string} type The event type to listen for (e.g., `"keyup"`).
   * @param {string} selector The CSS selector that qualifying targets must match.
   * @param {Function} filter Predicate that further filters qualifying events.
   * @param {Function} handler Function executed with `this` bound to the event target.
   * @param {boolean} [useCapture=false] Whether to attach the listener in the capture phase.
   * @returns {void}
   */
  _delegate(doc, type, selector, filter, handler, useCapture = false) {
    this._listenInput(doc,
      type,
      e => {
        const t = e.target;
        if(t && t.matches(selector) && filter(e)) {
          return handler.call(t, e);
        }
      },
      useCapture
    );
  }

  /**
   * Registers an input listener for the current workspace and window.
   * @param {EventTarget} target Element or event delegation root.
   * @param {string} type Event name.
   * @param {Function} handler Input event handler.
   * @param {boolean} [capture=false] Whether to listen in the capture phase.
   * @returns {void}
   */
  _listenInput(target, type, handler, capture = false) {
    const { env, execution } = this.jsl.inter;
    const generation = execution?.generation;
    const document = target.ownerDocument || target;
    const { target: lifetime, event, closed } = this._getWindowLifetime(document.defaultView, document);
    if(closed) return;
    const guarded = execution?.wrap?.(handler) ?? handler;
    let active = true;
    const isCurrent = () => active && generation === execution?.generation;
    const alreadyObserved = PRDC_JSLAB_EXECUTION.createCallbackPromiseObserver(this.jsl);
    const gui = this;
    const listener = function(e) {
      gui._invokeWorkspaceCallback(() => guarded.call(this, e), isCurrent, alreadyObserved);
    };
    const remove = env?._bindUIEvent?.(target, type, listener, capture);
    if(!remove) target.addEventListener(type, listener, capture);
    let unregister;
    const release = (closed = false) => {
      if(!active) return;
      active = false;
      unregister?.();
      try {
        if(remove) remove();
        else target.removeEventListener(type, listener, capture);
      } catch(error) {
        if(!closed) throw error;
      } finally {
        if(!closed) lifetime?.removeEventListener(event, onClose);
      }
    };
    const onClose = () => release(true);
    if(!isCurrent() || (event === 'abort' ? lifetime.aborted : view?.closed)) {
      onClose();
      return;
    }
    unregister = this.jsl.addForCleanup?.(listener, release);
    lifetime?.addEventListener(event, onClose, { once: true });
  }

  /**
   * Samples workspace changes made by live input or resize callbacks.
   * @param {Function} invoke Calls the event handler with its receiver and arguments.
   * @param {Function} isCurrent Checks that the window and workspace still own the callback.
   * @param {Function} [alreadyObserved] Tracks promises already observed by this listener.
   * @returns {Promise<void>|undefined} Completion for an asynchronous callback.
   */
  _invokeWorkspaceCallback(invoke, isCurrent, alreadyObserved) {
    if(!isCurrent()) return;
    const { jsl } = this;
    const sample = () => {
      if(isCurrent() && jsl.ready && !jsl.no_stats) jsl._scheduleActivityWorkspaceRefresh();
    };
    const report = error => {
      if(isCurrent()) return this._reportCallbackError(error);
    };
    try {
      const result = invoke();
      return PRDC_JSLAB_EXECUTION.callbackCompletion(result, jsl._Promise || Promise, alreadyObserved)?.then(sample, error => {
        sample();
        return report(error);
      });
    } catch(error) {
      void report(error);
    } finally {
      sample();
    }
  }

  /**
   * Reports an asynchronous GUI callback failure without leaving an unhandled rejection.
   * @param {*} error Callback failure.
   * @returns {Promise<void>} Completion of error reporting.
   */
  async _reportCallbackError(error) {
    try {
      await this.jsl.inter.eval?.reportAsyncError(error);
    } catch(report_error) {
      this.jsl._console?.error(report_error);
    }
  }

  /**
   * Shares input change tracking, validation and delegated event registration.
   * @param {*} el Element or delegated selector.
   * @param {Function} fun Change handler.
   * @param {Function} validator Optional validation callback.
   * @param {boolean} change_events Whether native change events participate.
   * @returns {void}
   */
  _bindInputChange(el, fun, validator, change_events) {
    const readValue = n => String(this._readVal(n));
    const initLastVal = n => n.setAttribute('last-val', readValue(n));

    var maybeFire = (n, e) => {
      const previous = n.getAttribute('last-val');
      if(readValue(n) === previous) {
        return;
      }

      if(typeof validator === 'function' && !validator.call(this, n, e)) {
        const property = n.matches?.('[contenteditable]') ? 'textContent' : 'value';
        n[property] = previous ?? '';
        n.focus();
        this.addClassMs(n, 'error', 400);
        return;
      }

      initLastVal(n);
      return fun.call(n, e);
    };

    this._resolveEls(el).forEach(initLastVal);

    if(typeof el === 'string') {
      var always = () => true;
      var doc = this._resolveDoc(el);
      this._delegate(doc, 'focusout', el, always, e => maybeFire(e.target, e), true);
      this._delegate(doc, 'keyup', el, e => e.key === 'Enter', e => maybeFire(e.target, e));
      if(change_events) {
        this._delegate(doc, 'change', el, always, e => maybeFire(e.target, e));
      }
    } else {
      var n = el;
      (change_events ? ['blur', 'change'] : ['blur']).forEach(t => this._listenInput(n, t, e => maybeFire(n, e)));
      this._listenInput(n, 'keyup', e => {
        if(e.key === 'Enter') {
          return maybeFire(n, e);
        }
      });
    }
  }

}

exports.PRDC_JSLAB_LIB_GUI = PRDC_JSLAB_LIB_GUI;
