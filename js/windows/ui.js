/**
 * @file JSLAB library ui script
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for JSLAB ui.
 */
class PRDC_JSLAB_UI {

  /**
   * Initializes an instance of the PRDC_JSLAB_UI class.
   * @param {*} [doc]
   */
  constructor(doc = document) {
    this.document = doc;
    // Connect existing tabs in the owning document.
    var container = doc.querySelector('.ui.tabs-cont');
    if(container) {
      var headers = [...container.querySelectorAll('.ui.tab-name')];
      var panels  = [...container.querySelectorAll('.ui.tab')];

      function showTab(idx) {
        headers.forEach((h, i) => h.classList.toggle('active', i === idx));
        panels.forEach((p, i) => p.style.display = i === idx ? 'block' : 'none');
      }

      var start_idx = headers.findIndex(h => h.classList.contains('active'));
      if(start_idx === -1) {
        start_idx = 0;
      }
      showTab(start_idx);
      headers.forEach((h, i) => h.addEventListener('click', () => showTab(i)));
    }
  }

  /**
   * Adds reusable timestamp-based playback controls to this window.
   * @param {Object} options Timestamps, frame callback and playback options.
   * @returns {PRDC_JSLAB_UI_ANIMATION} Playback controller.
   */
  animation(options) {
    return new PRDC_JSLAB_UI_ANIMATION(this.document, options);
  }

}


/**
 * Controls timestamp-based animation independently of the rendered content.
 */
class PRDC_JSLAB_UI_ANIMATION {

  /**
   * Creates playback controls and renders the initial sample.
   * @param {Document} doc Owning window document.
   * @param {Object} options Time, onFrame, speed, speeds, loop, play and placement.
   * @param {Function} [options.nativePromise=Promise] Untracked constructor for internal frame and error handling.
   */
  constructor(doc, options = {}) {
    this._document = doc;
    this._view = doc.defaultView;
    this._options = options;
    this._time = Array.from(options.time || [], Number);
    if(!this._time.length || this._time.some((value, index) => !Number.isFinite(value) ||
        index && value < this._time[index - 1])) {
      throw new TypeError('Animation timestamps must be finite and ordered.');
    }
    if(options.speed != null && (!Number.isFinite(Number(options.speed)) || Number(options.speed) <= 0) ||
        options.index != null && !Number.isFinite(Number(options.index))) {
      throw new TypeError('Animation speed and index must be finite; speed must be positive.');
    }
    if(options.onFrame != null && typeof options.onFrame != 'function') {
      throw new TypeError('Animation onFrame must be a function.');
    }
    this._index = 0;
    this._speed = 1;
    this._loop = !!options.loop;
    this._disposed = false;
    this._rendering = false;
    this._render_epoch = 0;
    this._pending_index = null;
    this._listeners = [];
    this._clock = options.clock || this._view.performance;
    this._anchor_clock = this._clock.now();
    this._anchor_time = this._time[0];
    const interval = Math.min(0x7fffffff, Math.max(16, Number(options.interval_ms) || 16));
    this.element = doc.createElement('div');
    this.element.className = 'ui-animation ui-animation-' +
      (['top', 'inline'].includes(options.position) ? options.position : 'bottom');
    if(options.width != null) {
      this.element.style.width = typeof options.width == 'number' ? options.width + 'px' : options.width;
    }
    this._slider = doc.createElement('input');
    this._slider.type = 'range';
    this._slider.className = 'ui-animation-slider';
    this._slider.min = '0';
    this._slider.max = String(this._time.length - 1);
    this._slider.step = '1';
    this._play = doc.createElement('button');
    this._play.type = 'button';
    this._play.className = 'ui-animation-play';
    this._speed_select = doc.createElement('select');
    this._speed_select.className = 'ui-animation-speed';
    for(const rate of options.speeds || [.25, .5, 1, 1.5, 2, 4]) {
      if(Number.isFinite(Number(rate)) && Number(rate) > 0) {
        this._addSpeed(Number(rate));
      }
    }
    this._label = doc.createElement('span');
    this._label.className = 'ui-animation-time';
    this.element.append(this._speed_select, this._play, this._slider, this._label);
    var parent = typeof options.parent == 'string' ? doc.querySelector(options.parent) : options.parent;
    (parent || doc.body).appendChild(this.element);
    this._timer = options.createTimer ? options.createTimer(() => this._tick(),
      interval, () => {
        this._render_epoch++;
        this._rendering = false;
        this._pending_index = null;
        if(options.defer) {
          options.defer(() => this._updatePlayButton());
        } else {
          this._updatePlayButton();
        }
      }) : this._createTimer(interval);
    this._listen(this._slider, 'input', () => this.seek(Number(this._slider.value)));
    this._listen(this._play, 'click', () => this.playing ? this.pause() : this.play());
    this._listen(this._speed_select, 'change', () => this.setSpeed(Number(this._speed_select.value)));
    this._on_unload = () => this.dispose();
    this._listen(this._view, 'beforeunload', this._on_unload, { once: true });
    this._translate();
    this.setSpeed(options.speed == null ? 1 : options.speed);
    this.seek(options.index == null ? 0 : options.index);
    if(options.play) {
      this.play();
    }
  }

  /**
   * Returns whether the animation is currently playing.
   * @returns {*}
   */
  get playing() {
    return !this._disposed && !!this._timer && this._timer.isRunning();
  }

  /**
   * Returns the selected sample index.
   * @returns {*}
   */
  get index() {
    return this._index;
  }

  /**
   * Returns the current playback speed multiplier.
   * @returns {*}
   */
  get speed() {
    return this._speed;
  }

  /**
   * Returns whether playback repeats at the end.
   * @returns {*}
   */
  get loop() {
    return this._loop;
  }

  /**
   * Selects the latest timestamp due after elapsed playback time.
   * @param {Array<number>} time Ordered timestamps in seconds.
   * @param {number} start_time Playback anchor in seconds.
   * @param {number} elapsed_ms Elapsed monotonic time in milliseconds.
   * @param {boolean} loop Whether playback repeats.
   * @returns {Object} Sample index and end state.
   */
  static frameAt(time, start_time, elapsed_ms, loop) {
    var first = Number(time[0]), last = Number(time[time.length - 1]);
    var target = start_time + Math.max(0, elapsed_ms) / 1000;
    var finished = target >= last;
    if(loop && last > first) {
      target = first + ((target - first) % (last - first));
      finished = false;
    }
    var low = 0, high = time.length;
    while(low < high) {
      var middle = Math.floor((low + high) / 2);
      if(Number(time[middle]) <= target) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return { index: Math.max(0, low - 1), finished: finished };
  }

  /**
   * Starts or resumes playback from the selected sample.
   * @returns {PRDC_JSLAB_UI_ANIMATION} This controller.
   */
  play() {
    if(this._disposed || this.playing || this._time.length < 2) {
      return this;
    }
    if(this._index >= this._time.length - 1) {
      this.seek(0);
    }
    this._anchor_clock = this._clock.now();
    this._anchor_time = this._time[this._index];
    this._timer.start();
    this._updatePlayButton();
    return this;
  }

  /**
   * Pauses playback without removing the controls or rendered content.
   * @returns {PRDC_JSLAB_UI_ANIMATION} This controller.
   */
  pause() {
    this._timer.stop();
    this._updatePlayButton();
    return this;
  }

  /**
   * Selects and renders a sample, preserving the playing or paused state.
   * @param {number} index Zero-based sample index.
   * @returns {PRDC_JSLAB_UI_ANIMATION} This controller.
   */
  seek(index) {
    if(this._disposed) {
      return this;
    }
    if(!Number.isFinite(Number(index))) {
      throw new TypeError('Animation index must be finite.');
    }
    this._anchor_clock = this._clock.now();
    this._index = Math.max(0, Math.min(this._time.length - 1, Math.round(Number(index))));
    this._anchor_time = this._time[this._index];
    this._render(this._index);
    return this;
  }

  /**
   * Changes speed without jumping back to the preceding sample timestamp.
   * @param {number} speed Positive playback multiplier.
   * @returns {PRDC_JSLAB_UI_ANIMATION} This controller.
   */
  setSpeed(speed) {
    if(this._disposed) return this;
    speed = Number(speed);
    if(!Number.isFinite(speed) || speed <= 0) {
      throw new TypeError('Animation speed must be positive and finite.');
    }
    var now = this._clock.now();
    if(this.playing) {
      this._anchor_time += (now - this._anchor_clock) * this._speed / 1000;
    }
    this._anchor_clock = now;
    this._speed = speed;
    if(!Array.from(this._speed_select.options).some(option => Number(option.value) == speed)) {
      this._addSpeed(speed);
    }
    this._speed_select.value = String(speed);
    return this;
  }

  /**
   * Enables or disables repeating playback.
   * @param {boolean} loop Whether playback repeats.
   * @returns {PRDC_JSLAB_UI_ANIMATION} This controller.
   */
  setLoop(loop) {
    this._loop = !!loop;
    return this;
  }

  /**
   * Stops playback and removes its controls and window listener.
   * @returns {void}
   */
  dispose() {
    if(this._disposed) {
      return;
    }
    this._disposed = true;
    this._render_epoch++;
    this._rendering = false;
    this._pending_index = null;
    this._timer.stop();
    this._listeners.splice(0).forEach(release => release());
    this.element.remove();
  }

  /**
   * Registers component-owned listeners and retains their explicit disposal functions.
   * @param {*} target
   * @param {*} type
   * @param {Function} callback
   * @param {Object} options Options for the operation.
   * @returns {void}
   */
  _listen(target, type, callback, options) {
    var release = this._options.listen && this._options.listen(target, type, callback, options);
    if(!release) {
      target.addEventListener(type, callback, options);
      release = () => target.removeEventListener(type, callback, options);
    }
    this._listeners.push(release);
  }

  /**
   * Creates a window-owned timer when no workspace lifecycle adapter is supplied.
   * @param {number} interval Polling interval in milliseconds.
   * @returns {Object}
   */
  _createTimer(interval) {
    let run;
    return {
      start: () => {
        if(run) return false;
        const current = {};
        current.id = this._view.setInterval(() => {
          if(run === current) this._tick();
        }, interval);
        run = current;
        return true;
      },
      stop: () => {
        const current = run;
        run = undefined;
        if(current) this._view.clearInterval(current.id);
      },
      isRunning: () => run !== undefined
    };
  }

  /**
   * Advances playback using timestamps rather than a fixed sample increment.
   * @returns {void}
   */
  _tick() {
    if(this._disposed) return;
    var frame = PRDC_JSLAB_UI_ANIMATION.frameAt(this._time, this._anchor_time,
      (this._clock.now() - this._anchor_clock) * this._speed, this._loop);
    if(frame.index !== this._index) {
      this._index = frame.index;
      this._render(frame.index);
    }
    if(frame.finished) {
      this.pause();
    }
  }

  /**
   * Updates controls and renders samples without overlapping frame callbacks.
   * @param {number} index Sample index to display.
   * @returns {void}
   */
  _render(index) {
    if(this._disposed) return;
    const epoch = this._render_epoch;
    let finish_frame = false;
    try {
      this._slider.value = String(index);
      const time = this._time[index];
      const label = this._options.formatTime ? this._options.formatTime(time, index) : 't = ' + time.toPrecision(6) + ' ' + (this._options.unit || 's'); /* lang-fixed */
      if(epoch !== this._render_epoch) return;
      this._label.textContent = label;
      if(this._rendering) {
        this._pending_index = index;
        return;
      }
      this._rendering = true;
      finish_frame = true;
      const result = this._options.onFrame && this._options.onFrame(index, time, this);
      const then = result?.then;
      if(typeof then === 'function') {
        const NativePromise = this._options.nativePromise || Promise;
        const completion = NativePromise.resolve({ then: (resolve, reject) => Reflect.apply(then, result, [resolve, reject]) });
        const finish = () => this._finishRender(epoch);
        void completion.then(finish, error => {
          if(epoch !== this._render_epoch) return;
          this._error(error);
          finish();
        }).catch(error => {
          if(epoch === this._render_epoch) this._error(error);
        });
        finish_frame = false;
      }
    } catch(error) {
      if(epoch !== this._render_epoch) return;
      if(error?.name === 'JslabInterrupted') {
        this._pending_index = null;
        throw error;
      }
      this._error(error);
    } finally {
      if(finish_frame) this._finishRender(epoch);
    }
  }

  /**
   * Releases the current frame and delivers the latest pending sample.
   * @param {number} epoch Lifetime of the frame that just completed.
   * @returns {void}
   */
  _finishRender(epoch) {
    if(epoch !== this._render_epoch) return;
    this._rendering = false;
    const pending = this._pending_index;
    this._pending_index = null;
    if(pending !== null) this._render(pending);
  }

  /**
   * Pauses a failed callback and reports its error to the owning application.
   * @param {*} error
   * @returns {void}
   */
  _error(error) {
    if(this._disposed) return;
    this._pending_index = null;
    // The interruption cleanup owns the timer and updates the controls afterwards.
    if(error?.name === 'JslabInterrupted') return;
    this.pause();
    if(!this._options.onError) {
      this._view.console.error(error);
      return;
    }
    const epoch = this._render_epoch;
    const report = failure => {
      if(epoch === this._render_epoch && failure?.name !== 'JslabInterrupted') this._view.console.error(failure);
    };
    try {
      const result = this._options.onError(error);
      const NativePromise = this._options.nativePromise || Promise;
      void NativePromise.resolve(result).catch(report);
    } catch(failure) {
      report(failure);
    }
  }

  /**
   * Adds a numeric speed choice to the selector.
   * @param {*} rate
   * @returns {void}
   */
  _addSpeed(rate) {
    var option = this._document.createElement('option');
    option.value = String(rate);
    option.textContent = rate + '\u00d7'; /* lang-fixed */
    this._speed_select.appendChild(option);
  }

  /**
   * Applies translated control names supplied by the owning application.
   * @returns {void}
   */
  _translate() {
    var language = this._options.language || this._view.language;
    if(language && typeof language.currentString == 'function') {
      this._speed_select.setAttribute('title-str', '679');
      this._speed_select.setAttribute('aria-label-str', '679');
      this._speed_select.title = language.currentString(679);
      this._speed_select.setAttribute('aria-label', this._speed_select.title);
      this._slider.setAttribute('aria-label-str', '696');
      this._slider.setAttribute('aria-label', language.currentString(696));
    }
    this._updatePlayButton();
  }

  /**
   * Reflects playback state in the button glyph and accessible name.
   * @returns {void}
   */
  _updatePlayButton() {
    if(this._disposed) return;
    var playing = this._timer && this._timer.isRunning();
    this._play.textContent = playing ? '\u275a\u275a' : '\u25b6';
    var language = this._options.language || this._view.language;
    if(language && typeof language.currentString == 'function') {
      var id = playing ? 695 : 694;
      this._play.setAttribute('title-str', String(id));
      this._play.setAttribute('aria-label-str', String(id));
      this._play.title = language.currentString(id);
      this._play.setAttribute('aria-label', this._play.title);
    }
  }
}

/**
 * Connects the shared save, discard and cancel dialog to a window's close flow.
 */
class PRDC_JSLAB_UI_CLOSE_DIALOG {

  /**
   * Binds the dialog in the owning document.
   * @param {Document} doc Owning window document.
   * @param {Function} on_choice Receives the selected action.
   */
  constructor(doc, on_choice) {
    this.element = doc.getElementById('close-dialog-cont');
    this.file = doc.getElementById('close-file');
    this.cancel = doc.getElementById('close-dialog-cancel');
    this.save = doc.getElementById('close-dialog-save');
    for(const choice of ['save', 'discard', 'cancel']) {
      doc.getElementById('close-dialog-' + choice).addEventListener('click', () => on_choice(choice));
    }
    doc.addEventListener('keydown', event => {
      if(event.key === 'Escape' && !this.element.hidden) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if(!this.cancel.hidden) on_choice('cancel');
      }
    }, true);
  }

  /**
   * Shows the prompt for the named file or project.
   * @param {string} file Name displayed in the prompt.
   * @returns {void}
   */
  show(file) {
    const was_hidden = this.element.hidden;
    this.file.textContent = file;
    this.element.hidden = false;
    if(was_hidden) {
      if(this.element.getAttribute('aria-modal') === 'true') {
        this.modal_siblings = Array.from(this.element.parentElement.children)
          .filter(sibling => sibling !== this.element && !sibling.inert);
        for(const sibling of this.modal_siblings) sibling.inert = true;
      }
      (this.cancel.hidden ? this.save : this.cancel).focus();
    }
  }

  /**
   * Dismisses the prompt.
   * @returns {void}
   */
  hide() {
    this.element.hidden = true;
    for(const sibling of this.modal_siblings || []) sibling.inert = false;
    this.modal_siblings = null;
  }
}

var ui = typeof document == 'undefined' ? null : new PRDC_JSLAB_UI();
if(typeof module != 'undefined' && module.exports) {
  module.exports.PRDC_JSLAB_UI = PRDC_JSLAB_UI;
  module.exports.PRDC_JSLAB_UI_ANIMATION = PRDC_JSLAB_UI_ANIMATION;
  module.exports.PRDC_JSLAB_UI_CLOSE_DIALOG = PRDC_JSLAB_UI_CLOSE_DIALOG;
}
