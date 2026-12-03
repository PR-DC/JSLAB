/**
 * @file JSLAB shared terminal buffer and virtualized renderer
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

(function(root, factory) {
  var api = factory();
  if(typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if(root) {
    root.PRDC_JSLAB_TERMINAL_BUFFER = api.PRDC_JSLAB_TERMINAL_BUFFER;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {

  /**
   * Shared terminal log buffer with windowed DOM rendering.
   */
  class PRDC_JSLAB_TERMINAL_BUFFER {

    static #max_merged_chars = 16 * 1024;

    /**
     * Initializes the prdc terminal buffer instance.
     * @param {Object} opts
     * @param {HTMLElement} opts.messages_container
     * @param {HTMLElement} [opts.scroll_container]
     * @param {Function} [opts.get_timestamp]
     * @param {Function} [opts.is_autoscroll]
     * @param {Function} [opts.get_max_messages]
     * @param {Function} [opts.create_entry_element]
     * @param {Function} [opts.before_remove] Releases renderer state owned by rows about to be removed.
     * @param {Function} [opts.after_render]
     * @param {number} [opts.render_chunk_size]
     * @param {number} [opts.render_scroll_threshold]
     * @param {number} [opts.dom_messages_hard_cap]
     * @param {boolean} [opts.defer_autoscroll=false] Scrolls to the tail once per frame during bursts.
     */
    constructor(opts = {}) {
      this.messages_container = opts.messages_container;
      this.scroll_container = opts.scroll_container || this.messages_container;
      this.get_timestamp =
        typeof opts.get_timestamp === 'function' ? opts.get_timestamp : function() {
          return '';
        };
      this.is_autoscroll =
        typeof opts.is_autoscroll === 'function' ? opts.is_autoscroll : function() {
          return true;
        };
      this.get_max_messages =
        typeof opts.get_max_messages === 'function' ? opts.get_max_messages : function() {
          return Infinity;
        };
      this.create_entry_element =
        typeof opts.create_entry_element === 'function' ? opts.create_entry_element : null;
      this.after_render =
        typeof opts.after_render === 'function' ? opts.after_render : null;
      this.before_remove = opts.before_remove;
      this.defer_autoscroll = Boolean(opts.defer_autoscroll);

      this.render_window_start = 0;
      this.render_window_end = 0;
      this.render_chunk_size = Number(opts.render_chunk_size);
      if(!isFinite(this.render_chunk_size) || this.render_chunk_size < 1) {
        this.render_chunk_size = 50;
      }
      this.render_scroll_threshold = Number(opts.render_scroll_threshold);
      if(!isFinite(this.render_scroll_threshold) || this.render_scroll_threshold < 0) {
        this.render_scroll_threshold = 150;
      }
      this.dom_messages_hard_cap = Number(opts.dom_messages_hard_cap);
      if(!isFinite(this.dom_messages_hard_cap) || this.dom_messages_hard_cap < 5) {
        this.dom_messages_hard_cap = 500;
      }
      this._repeat_badges = new WeakMap();

      this.log = [];
      this.last_class = undefined;
      this.last_tic = undefined;
      this.N_messages = 0;

      this._on_scroll = this.handleMessagesScroll.bind(this);
      this._view = this.scroll_container?.ownerDocument?.defaultView;
      if(this.scroll_container && this.scroll_container.addEventListener) {
        this.scroll_container.addEventListener('scroll', this._on_scroll);
      }
      this._on_unload = () => this.destroy();
      this._view?.addEventListener?.('unload', this._on_unload, { once: true });
    }

    /**
     * Removes listeners and cancels a queued scroll render.
     * @returns {void}
     */
    destroy() {
      if(this._destroyed) return;
      this._destroyed = true;
      this._cancelAutoscroll();
      this._cancelScrollRender();
      this._view?.removeEventListener?.('unload', this._on_unload);
      if(this.messages_container) this.before_remove?.(this.messages_container.querySelectorAll('div[data-log-index]'));
      if(this.scroll_container && this.scroll_container.removeEventListener &&
          this._on_scroll) {
        this.scroll_container.removeEventListener('scroll', this._on_scroll);
      }
    }

    /**
     * Clears all buffered messages and rendered elements.
     * @returns {void}
     */
    clear() {
      this._cancelAutoscroll();
      this._cancelScrollRender();
      this.log.length = 0;
      this.last_class = undefined;
      this.last_tic = undefined;
      this.render_window_start = 0;
      this.render_window_end = 0;
      this.N_messages = 0;
      if(!this._destroyed && this.messages_container) {
        this.before_remove?.(this.messages_container.querySelectorAll('div[data-log-index]'));
        this.messages_container.innerHTML = '';
      }
    }

    /**
     * Returns effective max number of rendered message nodes.
     * @returns {number}
     */
    getEffectiveDomLimit() {
      var limit = Number(this.get_max_messages());
      if(!isFinite(limit) || limit <= 0) {
        limit = this.dom_messages_hard_cap;
      }
      limit = Math.floor(limit);
      if(limit < 5) {
        limit = 5;
      }
      return Math.min(limit, this.dom_messages_hard_cap);
    }

    /**
     * Returns currently rendered virtualized message nodes.
     * @returns {Array<HTMLElement>}
     */
    getRenderedMessageNodes() {
      if(!this.messages_container) {
        return [];
      }
      return Array.from(this.messages_container.querySelectorAll('div[data-log-index]'));
    }

    /**
     * Returns number of currently rendered buffered messages.
     * @returns {number}
     */
    getRenderedMessagesCount() {
      return this.render_window_end - this.render_window_start;
    }

    /**
     * Captures a scroll anchor for stable viewport restoration after rerender.
     * @returns {Object|undefined}
     */
    captureScrollAnchor() {
      if(!this.scroll_container) {
        return undefined;
      }
      var nodes = this.getRenderedMessageNodes();
      if(!nodes.length) {
        return undefined;
      }
      var scroll_top = this.scroll_container.scrollTop;
      var anchor_node = nodes[nodes.length - 1];
      for(var i = 0; i < nodes.length; i++) {
        if(nodes[i].offsetTop + nodes[i].offsetHeight > scroll_top) {
          anchor_node = nodes[i];
          break;
        }
      }
      return {
        index: Number(anchor_node.getAttribute('data-log-index')),
        offset: anchor_node.offsetTop - scroll_top
      };
    }

    /**
     * Creates a default message element for a log entry.
     * @param {Object} entry
     * @param {number} index
     * @returns {HTMLElement}
     */
    defaultCreateEntryElement(entry, index) {
      var el = document.createElement('div');
      el.className = entry.class;
      el.setAttribute('data-log-index', String(index));
      el.innerHTML = '<span class="timestamp">' + entry.timestamp + '</span>' + entry.html;
      if(entry.repeat_count > 1) {
        this._updateRepeatBadge(el, entry.repeat_count);
      }
      return el;
    }

    /**
     * Updates the repeat count without replacing the entry or rerendering its contents.
     * @param {HTMLElement} el Rendered message element.
     * @param {number} count Number of identical messages represented by this entry.
     * @returns {void}
     */
    _updateRepeatBadge(el, count) {
      let badge = this._repeat_badges.get(el);
      if(!badge) {
        badge = el.ownerDocument.createElement('span');
        badge.className = 'jslab-console-repeat';
        el.insertBefore(badge, el.firstChild.nextSibling);
        this._repeat_badges.set(el, badge);
      }
      badge.textContent = String(count);
    }

    /**
     * Creates a message element for a log entry.
     * @param {Object} entry
     * @param {number} index
     * @returns {HTMLElement}
     */
    createLogEntryElement(entry, index) {
      var el;
      if(this.create_entry_element) {
        el = this.create_entry_element(entry, index);
      }
      if(!el) {
        el = this.defaultCreateEntryElement(entry, index);
      }
      if(!el.getAttribute('data-log-index')) {
        el.setAttribute('data-log-index', String(index));
      }
      return el;
    }

    /**
     * Re-renders the current virtualized window.
     * @param {Object} [anchor]
     * @returns {void}
     */
    renderMessageWindow(anchor) {
      if(this._destroyed || !this.messages_container) {
        return;
      }
      const old_nodes = this.messages_container.querySelectorAll('div[data-log-index]');
      this.before_remove?.(old_nodes);
      old_nodes.forEach(function(node) {
        node.remove();
      });

      if(this.render_window_end <= this.render_window_start) {
        this.N_messages = 0;
        if(this.after_render) {
          this.after_render({
            entries: [],
            elements: [],
            start: this.render_window_start,
            end: this.render_window_end,
            replace: true
          });
        }
        return;
      }

      var fragment = document.createDocumentFragment();
      var rendered_entries = [];
      var rendered_elements = [];
      for(var i = this.render_window_start; i < this.render_window_end; i++) {
        var entry = this.log[i];
        if(!entry) {
          continue;
        }
        var el = this.createLogEntryElement(entry, i);
        fragment.appendChild(el);
        rendered_entries.push(entry);
        rendered_elements.push(el);
      }
      this.messages_container.appendChild(fragment);
      this.N_messages = this.getRenderedMessagesCount();

      if(anchor && isFinite(anchor.index) && this.scroll_container) {
        var anchor_el = this.getRenderedElementByIndex(anchor.index);
        if(anchor_el) {
          this.scroll_container.scrollTop = anchor_el.offsetTop - anchor.offset;
        }
      }

      if(this.after_render) {
        this.after_render({
          entries: rendered_entries,
          elements: rendered_elements,
          start: this.render_window_start,
          end: this.render_window_end,
          replace: true
        });
      }
    }

    /**
     * Returns rendered element for a specific log index.
     * @param {number} index
     * @returns {HTMLElement|null}
     */
    getRenderedElementByIndex(index) {
      const container = this.messages_container;
      if(!container) return null;
      const key = String(index);
      const first = container.firstElementChild;
      if(first?.localName === 'div' && first.getAttribute('data-log-index') === key) return first;
      const last = container.lastElementChild;
      if(last?.localName === 'div' && last.getAttribute('data-log-index') === key) return last;
      return container.querySelector('div[data-log-index="' + key + '"]');
    }

    /**
     * Syncs rendered element HTML back to log entry HTML.
     * @param {HTMLElement|Object} el
     * @returns {void}
     */
    syncLogEntryHtmlFromElement(el) {
      if(!el) {
        return;
      }
      if(el.jquery && el.length) {
        el = el[0];
      }
      if(!el || !el.getAttribute) {
        return;
      }
      var index = Number(el.getAttribute('data-log-index'));
      if(!isFinite(index) || !this.log[index] || this.getRenderedElementByIndex(index) !== el) {
        return;
      }

      var clone = el.cloneNode(true);
      var ts = clone.querySelector('span.timestamp');
      if(ts) {
        ts.remove();
      }
      var repeat = clone.querySelector(':scope > .jslab-console-repeat');
      if(repeat) {
        repeat.remove();
      }
      this.log[index].html = clone.innerHTML;
    }

    /**
     * Enforces configured rendered message limit.
     * @returns {void}
     */
    enforceRenderedMessagesLimit() {
      var limit = this.getEffectiveDomLimit();
      if(this.getRenderedMessagesCount() <= limit) {
        return;
      }

      if(this.render_window_end >= this.log.length) {
        this.render_window_start = Math.max(0, this.render_window_end - limit);
      } else {
        this.render_window_end = this.render_window_start + limit;
      }
      this.renderMessageWindow();
    }

    /**
     * Scroll handler that loads older/newer chunks.
     * @returns {void}
     */
    handleMessagesScroll() {
      if(this._destroyed || this._pending_scroll_render) {
        return;
      }

      const request = this._pending_scroll_render = {};
      var obj = this;
      const view = this._view;
      const use_frame = typeof view?.requestAnimationFrame === 'function';

      const render = function() {
        if(obj._pending_scroll_render !== request) return;
        obj._pending_scroll_render = undefined;
        if(!obj.log.length || !obj.scroll_container) {
          return;
        }
        if(obj.getRenderedMessagesCount() === 0) {
          obj.render_window_end = obj.log.length;
          obj.render_window_start = Math.max(0, obj.render_window_end - obj.getEffectiveDomLimit());
          obj.renderMessageWindow();
          return;
        }

        var container = obj.scroll_container;
        var near_top = container.scrollTop <= obj.render_scroll_threshold;
        var near_bottom =
          container.scrollTop + container.clientHeight >=
          container.scrollHeight - obj.render_scroll_threshold;
        var limit = obj.getEffectiveDomLimit();

        if(near_top && obj.render_window_start > 0) {
          const anchor = obj.captureScrollAnchor();
          obj.render_window_start = Math.max(0, obj.render_window_start - obj.render_chunk_size);
          obj.render_window_end = Math.min(obj.log.length, obj.render_window_start + limit);
          obj.renderMessageWindow(anchor);
        } else if(near_bottom && obj.render_window_end < obj.log.length) {
          const anchor = obj.captureScrollAnchor();
          obj.render_window_end = Math.min(obj.log.length, obj.render_window_end + obj.render_chunk_size);
          obj.render_window_start = Math.max(0, obj.render_window_end - limit);
          obj.renderMessageWindow(anchor);
        }
      };
      const handle = use_frame ? view.requestAnimationFrame(render) : setTimeout(render, 0);
      request.cancel = use_frame ? () => view.cancelAnimationFrame?.(handle) : () => clearTimeout(handle);
    }

    /**
     * Retires queued viewport work before the buffer is cleared or destroyed.
     * @returns {void}
     */
    _cancelScrollRender() {
      const request = this._pending_scroll_render;
      this._pending_scroll_render = undefined;
      request?.cancel?.();
    }

    /**
     * Adds message into memory log and updates rendered window.
     * @param {string} msg_class
     * @param {string} data
     * @param {string} raw
     * @param {Object} [opts]
     * @returns {HTMLElement|null}
     */
    addMessage(msg_class, data, raw, opts = {}) {
      if(this._destroyed) return null;
      if(typeof raw === 'undefined') {
        raw = data;
      }
      var merge_messages = Boolean(opts.merge_messages);
      var merge_interval_ms = Number(opts.merge_interval_ms);
      if(!isFinite(merge_interval_ms) || merge_interval_ms < 0) {
        merge_interval_ms = 1;
      }
      var t = typeof performance !== 'undefined' && performance.now ?
        performance.now() : Date.now();
      var el = null;
      var last_entry = this.log[this.log.length - 1];
      const continues_previous =
        Boolean(last_entry) &&
        msg_class === this.last_class &&
        merge_messages &&
        (t - this.last_tic) <= merge_interval_ms;
      const can_merge = continues_previous &&
        String(last_entry.html).length + String(data).length <= PRDC_JSLAB_TERMINAL_BUFFER.#max_merged_chars;
      var can_group = !can_merge && data && msg_class === 'data-in' && last_entry &&
        last_entry.class === msg_class && last_entry.data === raw && last_entry.html === data;

      if(can_group) {
        var grouped_index = this.log.length - 1;
        last_entry.repeat_count = (last_entry.repeat_count || 1) + 1;
        this.last_tic = t;
        if(this.create_entry_element) this.renderMessageWindow();
        el = this.getRenderedElementByIndex(grouped_index);
        if(el && !this.create_entry_element) this._updateRepeatBadge(el, last_entry.repeat_count);
      } else if(can_merge) {
        var last_index = this.log.length - 1;
        this.last_tic = t;
        this.log[last_index].html += data;
        this.log[last_index].data += raw;

        el = this.getRenderedElementByIndex(last_index);
        if(el) {
          el.insertAdjacentHTML('beforeend', data);
        }
      } else {
        var prev_len = this.log.length;
        var ts = this.get_timestamp();
        this.last_class = msg_class;
        this.last_tic = t;
        this.log.push({
          'class': msg_class,
          'timestamp': ts,
          'data': raw,
          'html': data,
          'continues_previous': continues_previous,
          'repeat_count': 1
        });

        var new_index = this.log.length - 1;
        var follow_tail =
          this.is_autoscroll() ||
          this.getRenderedMessagesCount() === 0 ||
          this.render_window_end >= prev_len;

        if(follow_tail) {
          var limit = this.getEffectiveDomLimit();
          const previous_start = this.render_window_start;
          const at_tail = this.render_window_end === prev_len;
          this.render_window_end = this.log.length;
          this.render_window_start = Math.max(0, this.render_window_end - limit);
          if(this.messages_container && at_tail && !this.create_entry_element && this.render_window_start >= previous_start &&
              this.render_window_start <= previous_start + 1) {
            if(this.render_window_start > previous_start) {
              const outgoing = this.getRenderedElementByIndex(previous_start);
              if(outgoing) {
                this.before_remove?.([outgoing]);
                outgoing.remove();
              }
            }
            el = this.createLogEntryElement(this.log[new_index], new_index);
            this.messages_container.appendChild(el);
            this.N_messages = this.getRenderedMessagesCount();
            this.after_render?.({ entries: [this.log[new_index]], elements: [el],
              start: new_index, end: new_index + 1, replace: false });
          } else {
            this.renderMessageWindow();
            el = this.getRenderedElementByIndex(new_index);
          }
        }
      }

      this.N_messages = this.getRenderedMessagesCount();
      if(this.is_autoscroll()) {
        if(this.defer_autoscroll) this._scheduleAutoscroll();
        else this.scrollToBottom();
      }
      return el;
    }

    /**
     * Schedules one layout read for all messages received before the next frame.
     * @returns {void}
     */
    _scheduleAutoscroll() {
      if(!this.scroll_container || this._pending_autoscroll) return;
      const pending = this._pending_autoscroll = {};
      const render = () => {
        if(this._pending_autoscroll !== pending) return;
        this._pending_autoscroll = undefined;
        if(this.is_autoscroll()) this.scrollToBottom();
      };
      const view = this._view;
      if(typeof view?.requestAnimationFrame === 'function') {
        const handle = view.requestAnimationFrame(render);
        pending.cancel = () => view.cancelAnimationFrame?.(handle);
      } else {
        const handle = setTimeout(render, 0);
        pending.cancel = () => clearTimeout(handle);
      }
    }

    /**
     * Retires a pending tail scroll before clearing or destroying the buffer.
     * @returns {void}
     */
    _cancelAutoscroll() {
      const pending = this._pending_autoscroll;
      this._pending_autoscroll = undefined;
      pending?.cancel?.();
    }

    /**
     * Scrolls to bottom; optionally forces newest window first.
     * @param {boolean} [show_latest=false]
     * @returns {void}
     */
    scrollToBottom(show_latest = false) {
      if(this._destroyed || !this.scroll_container) {
        return;
      }
      if(show_latest && this.log.length && this.render_window_end < this.log.length) {
        var limit = this.getEffectiveDomLimit();
        this.render_window_end = this.log.length;
        this.render_window_start = Math.max(0, this.render_window_end - limit);
        this.renderMessageWindow();
      }
      this.scroll_container.scrollTop = this.scroll_container.scrollHeight;
    }

    /**
     * Clears messages and updates a controller's legacy buffer state fields.
     * @param {Object} controller Terminal controller.
     * @returns {void}
     */
    clearController(controller) {
      this.clear();
      for(const name of ['log', 'last_class', 'last_tic', 'N_messages']) {
        controller[name] = this[name];
      }
    }

}

  return { PRDC_JSLAB_TERMINAL_BUFFER: PRDC_JSLAB_TERMINAL_BUFFER };
});
