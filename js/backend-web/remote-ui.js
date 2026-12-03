/**
 * @file JSLAB remote ui
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('../sandbox/jslab-execution');

const REMOTE = Symbol('jslab.remote.reference');
const TYPED_ARRAYS = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array };
const REQUEST_WAITING = 0, REQUEST_REPLIED = 1, REQUEST_ABANDONED = 2, REQUEST_EXECUTING = 3;
const SCHEDULE_METHODS = { requestAnimationFrame: 'cancelAnimationFrame', requestIdleCallback: 'cancelIdleCallback',
  setTimeout: 'clearTimeout', setInterval: 'clearTimeout' };
const CANCEL_METHODS = new Set([...Object.values(SCHEDULE_METHODS), 'clearInterval']);
const TIMER_METHODS = new Set(['setTimeout', 'setInterval']);
const TIMER_CANCEL_METHODS = new Set(['clearTimeout', 'clearInterval']);
const LISTENER_METHODS = new Set(['addEventListener', 'removeEventListener']);
const FUNCTION_HELPERS = new Set(['bind', 'call', 'apply']);
const EVENT_PROPERTY = /^on[a-z][a-z0-9]*$/;


/**
 * Owns native browser objects, listeners and promises on the responsive UI thread.
 */
class PRDC_JSLAB_REMOTE_UI_HOST {

  /**
   * Initializes the remote ui host instance.
   * @param {*} roots Roots.
   * @param {*} send Send.
   */
  constructor(roots, send) {
    this.roots = roots;
    this.send = send;
    this.objects = new Map();
    this.ids = new WeakMap();
    this.retired_promises = [];
    this.promise_finalizer = new FinalizationRegistry(id => {
      if(this.closed) return;
      if(!this.retired_promises.length) {
        queueMicrotask(() => {
          const retired = this.retired_promises;
          this.retired_promises = [];
          if(this.closed) return;
          try {
            this.send({ type: 'remote-promise', retired });
          } catch(error) {
            // The worker transport may have already terminated.
          }
        });
      }
      this.retired_promises.push(id);
    });
    this.callbacks = new Map();
    this.handler_properties = new WeakMap();
    this.handlers = new Map();
    this.handler_finalizer = new FinalizationRegistry(entry => this._retireHandler(entry));
    this.scheduled = new Map();
    this.window_lifetimes = new WeakMap();
    this.document_lifetimes = new WeakMap();
    this.listeners = new Set();
    this.target_listeners = new WeakMap();
    this.collected_listeners = [];
    this.listener_finalizer = new FinalizationRegistry(entry => this._collectListener(entry));
    this.sequence = 0;
    this.reference_sequence = 0;
    this.closed = false;
    this.has_detached_windows = false;
  }

  /**
   * Encodes a browser result without copying a DOM node or a live object.
   * @param {*} value
   * @returns {*}
   */
  encode(value) {
    if(typeof value === 'string' && value.length > 8192) {
      const id = String(++this.sequence);
      this.objects.set(id, value);
      return { t: 'string', id, length: value.length };
    }
    if(value === undefined || typeof value === 'bigint' ||
        (typeof value === 'number' && !Number.isFinite(value))) {
      return PRDC_JSLAB_REMOTE_UI_CLIENT.encodePrimitive(value);
    }
    if(value === null || !['object', 'function'].includes(typeof value)) {
      return value;
    }
    let entry = this.ids.get(value);
    if(!entry) {
      const promise = value instanceof Promise || Object.prototype.toString.call(value) === '[object Promise]';
      entry = { id: String(++this.sequence), promise, leases: promise ? undefined : new Set() };
      this.ids.set(value, entry);
    }
    const { id } = entry;
    if(entry.promise) {
      // A worker may read the same host promise again after its local copy was collected.
      this._notifyPromise(value, entry);
      return { t: 'promise', id };
    }
    const lease = ++this.reference_sequence;
    entry.leases.add(lease);
    this.objects.set(id, value);
    return { t: 'reference', id, lease, callable: typeof value === 'function' };
  }

  /**
   * Sends a promise result without retaining the original browser promise.
   * @param {Promise} promise Browser promise.
   * @param {Object} entry Weakly keyed identity and notification state.
   * @returns {void}
   */
  _notifyPromise(promise, entry) {
    if(entry.notifying) return;
    entry.notifying = true;
    this.promise_finalizer.register(promise, entry.id, entry);
    const notify = payload => {
      entry.notifying = false;
      this.promise_finalizer.unregister(entry);
      if(this.closed) return;
      try {
        this.send({ type: 'remote-promise', id: entry.id, ...payload });
      } catch(error) {
        if(payload.value?.t === 'reference') this._releaseReference(payload.value);
        if(!Object.hasOwn(payload, 'error')) {
          notify({ error: PRDC_JSLAB_REMOTE_UI_HOST.errorText(error) });
        }
      }
    };
    Promise.resolve(promise).then(result => {
      if(this.closed) {
        entry.notifying = false;
        this.promise_finalizer.unregister(entry);
        return;
      }
      let value;
      try {
        // Asynchronous messages can copy long strings directly.
        value = typeof result === 'string' ? result : this.encode(result);
      } catch(error) {
        notify({ error: PRDC_JSLAB_REMOTE_UI_HOST.errorText(error) });
        return;
      }
      notify({ value });
    }, error => notify({ error: PRDC_JSLAB_REMOTE_UI_HOST.errorText(error) }));
  }

  /**
   * Decodes cloned input data and maps worker callbacks to asynchronous browser callbacks.
   * @param {*} value
   * @param {Map} [seen]
   * @returns {*}
   */
  decode(value, seen = new Map()) {
    if(value === null || typeof value !== 'object' || !value.t) {
      return value;
    }
    if(value.t === 'undefined') {
      return undefined;
    }
    if(value.t === 'number') {
      return Number(value.v);
    }
    if(value.t === 'bigint') {
      return BigInt(value.v);
    }
    if(value.t === 'symbol') {
      return Symbol[value.v];
    }
    if(value.t === 'reference') {
      if(!this.objects.has(value.id)) {
        throw Error('Browser object reference has expired.');
      }
      return this.objects.get(value.id);
    }
    if(value.t === 'callback') {
      if(!this.callbacks.has(value.id)) {
        const host = this;
        const callback = function(...args) {
          if(!host.closed && host.callbacks.get(value.id) === callback) {
            host._sendCallback(value.id, this, args, host._eventLifetime(this));
          }
        };
        this.callbacks.set(value.id, callback);
      }
      return this.callbacks.get(value.id);
    }
    if(value.t === 'cycle') {
      return seen.get(value.id);
    }
    let result;
    if(value.t === 'array') {
      result = [];
    } else if(value.t === 'typed') {
      result = new (TYPED_ARRAYS[value.name] || Uint8Array)(value.v);
    } else if(value.t === 'buffer') {
      result = new Uint8Array(value.v).buffer;
    } else {
      result = {};
    }
    seen.set(value.id, result);
    if(value.t === 'array') {
      value.v.forEach(item => result.push(this.decode(item, seen)));
    }
    if(value.t === 'object') {
      value.v.forEach(([key, item]) => Object.defineProperty(result, key,
        { value: this.decode(item, seen), writable: true, enumerable: true, configurable: true }));
    }
    return result;
  }

  /**
   * Delivers an event and releases its reference leases if the message cannot be sent.
   * @param {string} id Worker callback identifier.
   * @param {*} receiver Browser callback receiver.
   * @param {Array} args Browser callback arguments.
   * @param {Int32Array} [lifetime] Closing flag shared with the worker.
   * @param {number} [lease] Event listener registration identifier.
   * @returns {void}
   */
  _sendCallback(id, receiver, args, lifetime, lease) {
    if(lifetime && Atomics.load(lifetime, 0)) return;
    const values = [];
    try {
      for(const value of [receiver, ...args]) {
        values.push(typeof value === 'string' ? value : this.encode(value));
      }
      const [encoded_receiver, ...encoded_args] = values;
      this.send({ type: 'remote-callback', id, receiver: encoded_receiver, args: encoded_args, lifetime, lease });
    } catch(error) {
      for(const value of values) {
        if(value?.t === 'reference') this._releaseReference(value);
      }
      throw error;
    }
  }

  /**
   * Handles one synchronous request and wakes the worker even when the operation throws.
   * @param {*} message
   * @returns {void}
   */
  handle(message) {
    const control = new Int32Array(message.buffer, 0, 4);
    if(Atomics.compareExchange(control, 0, REQUEST_WAITING, REQUEST_EXECUTING) !== REQUEST_WAITING) return;
    const payload = new Uint8Array(message.buffer, 16);
    const operation = message.operation;
    let response;
    try {
      if(this.closed) {
        throw Error('Browser object bridge is closed.');
      }
      let result;
      let handler_id;
      let bridged_method;
      let function_helper;
      if(operation.action === 'cleanup') {
        this.clearListeners();
        result = true;
      } else if(operation.action === 'root') {
        result = this.roots[operation.name];
      } else {
        const target = this.objects.get(operation.target);
        if(target === undefined) {
          throw Error('Browser object reference has expired.');
        }
        const key = this.decode(operation.key);
        if(operation.action === 'slice') {
          result = target.slice(operation.start, operation.start + operation.length);
        } else if(operation.action === 'listen' || operation.action === 'unlisten') {
          const id = operation.callback.id;
          const options = this.decode(operation.options);
          if(operation.action === 'listen') {
            const lifetime = this._eventLifetime(target);
            if(lifetime && Atomics.load(lifetime, 0)) {
              this.send({ type: 'remote-listener-released', id });
            } else {
              const callback = this.decode(operation.callback);
              try {
                target.addEventListener(operation.type, callback, options);
                this._trackListener(target, operation.type, callback, options, id);
              } catch(error) {
                this.callbacks.delete(id);
                throw error;
              }
            }
          } else if(this.callbacks.has(id)) {
            const callback = this.callbacks.get(id);
            this._forgetListener(target, operation.type, callback, options);
            this.callbacks.delete(id);
            target.removeEventListener(operation.type, callback, options);
          }
          result = true;
        } else if(operation.action === 'get') {
          result = Reflect.get(target, key, target);
          const handler = this.handler_properties.get(target)?.get(key);
          if(handler) {
            if(typeof result === 'function' && handler.callback.deref() === result) handler_id = handler.id;
            else this._retireHandler(handler);
          }
          if(typeof result === 'function' && (Object.hasOwn(SCHEDULE_METHODS, key) || CANCEL_METHODS.has(key) || LISTENER_METHODS.has(key))) {
            const timer_method = TIMER_METHODS.has(key) || TIMER_CANCEL_METHODS.has(key);
            if(!timer_method || target.window === target) bridged_method = key;
          }
          if(typeof target === 'function' && FUNCTION_HELPERS.has(key) && typeof result === 'function' &&
              result.name === key && /\{\s*\[native code\]\s*\}$/.test(Function.prototype.toString.call(result))) {
            function_helper = key;
          }
        } else if(operation.action === 'set') {
          result = this._setProperty(target, key, operation);
        } else if(operation.action === 'delete') {
          result = true;
          if(!this._isDetached(target)) {
            result = Reflect.deleteProperty(target, key);
            const handler = this.handler_properties.get(target)?.get(key);
            if(result && handler && Reflect.get(target, key, target) !== handler.callback.deref()) this._retireHandler(handler);
          }
        } else if(operation.action === 'has') {
          result = Reflect.has(target, key);
        } else if(operation.action === 'keys') {
          result = Object.getOwnPropertyNames(target);
        } else if(operation.action === 'schedule-callback') {
          result = this._scheduleCallback(this.objects.get(operation.receiver), target, operation);
        } else if(operation.action === 'cancel-scheduled') {
          const receiver = this.objects.get(operation.receiver);
          if(!this._isDetached(receiver)) {
            const args = this.decode(operation.args);
            Reflect.apply(target, receiver, args);
            const cancel = operation.method === 'clearInterval' ? 'clearTimeout' : operation.method;
            result = this._forgetScheduled(receiver, cancel + ':' + (Number(args[0]) >>> 0));
          }
        } else if(operation.action === 'event-listener') {
          result = this._eventListener(this.objects.get(operation.receiver), target, operation);
        } else if(operation.action === 'call' || operation.action === 'construct') {
          const receiver = operation.receiver ? this.objects.get(operation.receiver) : undefined;
          if(operation.action === 'construct') {
            result = Reflect.construct(target, this.decode(operation.args));
          } else if(!this._isDetached(receiver)) {
            const args = this.decode(operation.args);
            result = Reflect.apply(target, receiver, args);
            if(receiver?.addEventListener === target && args[1]) {
              this._trackListener(receiver, args[0], args[1], args[2]);
            } else if(receiver?.removeEventListener === target && args[1]) {
              this._forgetListener(receiver, args[0], args[1], args[2]);
            }
          }
        } else {
          throw Error('Unknown browser bridge operation.');
        }
      }
      if(handler_id) response = { value: { t: 'local-handler', id: handler_id } };
      else if(function_helper) response = { value: { t: 'function-helper', name: function_helper } };
      else if(operation.action === 'keys') response = { value: { t: 'keys', v: result } };
      else response = { value: this.encode(result) };
      if(bridged_method) response.value.bridged_method = bridged_method;
    } catch(error) {
      response = { error: PRDC_JSLAB_REMOTE_UI_HOST.errorText(error) };
    }
    let bytes = new TextEncoder().encode(JSON.stringify(response));
    if(bytes.length > payload.length) {
      this._discardReply(operation, response.value);
      response = { error: 'Browser bridge response exceeds its limit.' };
      bytes = new TextEncoder().encode(JSON.stringify(response));
    }
    payload.set(bytes);
    Atomics.store(control, 1, bytes.length);
    if(Atomics.compareExchange(control, 0, REQUEST_EXECUTING, REQUEST_REPLIED) === REQUEST_EXECUTING) {
      Atomics.notify(control, 0);
    } else {
      this._discardReply(operation, response.value);
    }
  }

  /**
   * Releases resources created for an operation whose reply the worker cannot receive.
   * @param {Object} operation Original browser request.
   * @param {*} value Encoded reply value.
   * @returns {void}
   */
  _discardReply(operation, value) {
    if(value?.t === 'string') this.releaseString(value.id);
    if(value?.t === 'reference') this._releaseReference(value);
    if(operation.action === 'set' && operation.handler) {
      const handler = this.handlers.get(operation.handler);
      if(handler) {
        try {
          this._clearHandler(handler);
        } catch(error) {
          // An abandoned handler has already been retired.
        }
      }
    }
    if(operation.action === 'event-listener' && operation.listener?.lease) {
      for(const entry of this.listeners) {
        if(entry.listener?.lease !== operation.listener.lease) continue;
        try {
          this._removeRegisteredListener(entry);
        } catch(error) {
          // An abandoned registration no longer delivers callbacks.
        }
        break;
      }
    }
    if(operation?.action !== 'schedule-callback' || typeof value !== 'number') return;
    const window = this.objects.get(operation.receiver);
    const cancel = SCHEDULE_METHODS[operation.method];
    const key = cancel + ':' + value;
    if(this.scheduled.get(window)?.get(key)?.id !== operation.id) return;
    this._forgetScheduled(window, key);
    try {
      window[cancel](value);
    } catch(error) {
      // The request may have raced with detaching its window.
    }
  }

  /**
   * Owns a browser event handler for as long as its property retains the worker closure.
   * @param {Object} target Browser object.
   * @param {string|symbol} key Browser property.
   * @param {Object} operation Encoded value or worker handler ID.
   * @returns {boolean} Whether the browser accepted the assignment.
   */
  _setProperty(target, key, operation) {
    const before = this.handler_properties.get(target)?.get(key);
    if(this._isDetached(target)) {
      if(operation.handler) this.send({ type: 'remote-listener-released', id: operation.handler, property: true });
      return true;
    }
    if(!operation.handler && !before) return Reflect.set(target, key, this.decode(operation.value), target);
    const lifetime = this._eventLifetime(target);
    let entry;
    let value;
    if(operation.handler) {
      const host = this;
      value = function(...args) {
        if(!host.closed && !entry.retired) host._sendCallback(entry.id, this, args, lifetime);
      };
      entry = { id: operation.handler, target: new WeakRef(target), key, lifetime, callback: new WeakRef(value) };
    } else {
      value = this.decode(operation.value);
    }
    let installed = false;
    try {
      const result = Reflect.set(target, key, value, target);
      if(!result) return false;
      const actual = Reflect.get(target, key, target);
      if(before && actual !== before.callback.deref()) this._retireHandler(before);
      if(entry && actual === value) {
        if(!this.handler_properties.has(target)) this.handler_properties.set(target, new Map());
        this.handler_properties.get(target).set(key, entry);
        this.handlers.set(entry.id, entry);
        this.handler_finalizer.register(value, entry, entry);
        installed = true;
      }
      return true;
    } finally {
      if(entry && !installed) this._retireHandler(entry);
    }
  }

  /**
   * Clears a handler installed by this bridge if the property still contains that handler.
   * @param {Object} entry Handler registration.
   * @param {boolean} [notify=true] Whether to retire the worker closure via a message.
   * @returns {void}
   */
  _clearHandler(entry, notify = true) {
    const target = entry.target.deref();
    const callback = entry.callback.deref();
    try {
      if(target && callback && Reflect.get(target, entry.key, target) === callback) {
        Reflect.set(target, entry.key, null, target);
      }
    } finally {
      this._retireHandler(entry, notify);
    }
  }

  /**
   * Retires a browser handler and queues release behind its already posted events.
   * @param {Object} entry Handler registration.
   * @param {boolean} [notify=true] Whether to retire the worker closure via a message.
   * @returns {void}
   */
  _retireHandler(entry, notify = true) {
    if(entry.retired) return;
    entry.retired = true;
    this.handlers.delete(entry.id);
    this.handler_finalizer.unregister(entry);
    const properties = this.handler_properties.get(entry.target.deref());
    if(properties?.get(entry.key) === entry) properties.delete(entry.key);
    if(notify && !this.closed) this.send({ type: 'remote-listener-released', id: entry.id, property: true });
  }

  /**
   * Releases a temporary large-string result when its transfer ends.
   * @param {string} id Temporary string identifier.
   * @returns {void}
   */
  releaseString(id) {
    if(typeof this.objects.get(id) === 'string') this.objects.delete(id);
  }

  /**
   * Releases a batch of reference deliveries retired by the worker.
   * @param {Array<Object>} references Reference identifiers and their delivery leases.
   * @returns {void}
   */
  releaseReferences(references) {
    for(const reference of references) this._releaseReference(reference);
  }

  /**
   * Drops one delivery of a reference, preserving other deliveries to the worker.
   * @param {Object} reference Object identifier and delivery lease.
   * @returns {void}
   */
  _releaseReference({ id, lease }) {
    const entry = this.ids.get(this.objects.get(id));
    if(entry?.leases.delete(lease) && !entry.leases.size) this.objects.delete(id);
  }

  /**
   * Holds a scheduled callback until a one-shot completes, it is canceled, or its window closes.
   * @param {Object} window Browser window that owns the request.
   * @param {Function} request Native scheduler.
   * @param {Object} operation Scheduler method, callback ID and optional arguments.
   * @returns {number|undefined} Native handle, if the window is still open.
   */
  _scheduleCallback(window, request, { id, method, args, callback }) {
    if(!window) throw TypeError('Browser scheduling needs a window.');
    if(!Object.hasOwn(SCHEDULE_METHODS, method)) throw TypeError('Unknown browser scheduling method.');
    const lifetime = this._windowLifetime(window);
    if(Atomics.load(lifetime, 0)) return;
    const cancel = SCHEDULE_METHODS[method];
    const repeating = method === 'setInterval';
    const native_callback = callback && this.decode(callback);
    const delivery_pending = repeating && !native_callback ? new Int32Array(new SharedArrayBuffer(4)) : undefined;
    const host = this;
    let key, registered = false, fired = false;
    const deliver = function(...values) {
      if(host.closed || Atomics.load(lifetime, 0) || (fired && !repeating) ||
          (registered && host.scheduled.get(window)?.get(key)?.id !== id)) return;
      fired = true;
      if(registered && !repeating) host._forgetScheduled(window, key);
      if(native_callback) return Reflect.apply(native_callback, this, values);
      if(delivery_pending && Atomics.exchange(delivery_pending, 0, 1)) return;
      const value = values[0];
      const payload = method === 'requestIdleCallback' ? {
        deadline: { didTimeout: value.didTimeout, end: performance.timeOrigin + performance.now() + value.timeRemaining() }
      } : TIMER_METHODS.has(method) ? { repeating } : { timestamp: value };
      try {
        host.send({ type: 'remote-scheduled', id, lifetime, delivery_pending, ...payload });
      } catch(error) {
        if(delivery_pending) Atomics.store(delivery_pending, 0, 0);
        throw error;
      }
    };
    const handle = Reflect.apply(request, window, [deliver, ...this.decode(args)]);
    registered = true;
    if((!fired || repeating) && handle !== undefined) {
      key = cancel + ':' + handle;
      if(!this.scheduled.has(window)) this.scheduled.set(window, new Map());
      this.scheduled.get(window).set(key, { id, cancel, handle });
    }
    return handle;
  }

  /**
   * Shares the closed flag with callbacks already queued to the worker.
   * @param {Object} window Browser window that owns the frame.
   * @returns {Int32Array} Shared window lifetime flag.
   */
  _windowLifetime(window) {
    if(!this.window_lifetimes.has(window)) this.window_lifetimes.set(window, new Int32Array(new SharedArrayBuffer(4)));
    return this.window_lifetimes.get(window);
  }

  /**
   * Resolves windows, DOM nodes and canvas contexts to their shared closing flag.
   * @param {*} target Browser event receiver.
   * @returns {Int32Array|undefined} Closing flag when the receiver belongs to a window.
   */
  _eventLifetime(target) {
    if(!target || !['object', 'function'].includes(typeof target)) return;
    try {
      const known = this.window_lifetimes.get(target) || this.document_lifetimes.get(target);
      if(known) return known;
      if(target.window === target) return this._windowLifetime(target);
      const document = target.ownerDocument || target.canvas?.ownerDocument || target;
      let lifetime = this.document_lifetimes.get(document);
      if(!lifetime && document.defaultView) {
        lifetime = this._windowLifetime(document.defaultView);
        this.document_lifetimes.set(document, lifetime);
      }
      return lifetime;
    } catch(error) {
      // Cross-origin receivers may restrict access to their document.
    }
  }

  /**
   * Determines whether a native call or write would target a detached window.
   * @param {*} target Browser receiver or mutable object.
   * @returns {boolean} Whether its managed window has closed.
   */
  _isDetached(target) {
    if(!this.has_detached_windows) return false;
    const lifetime = this._eventLifetime(target);
    return !!lifetime && Atomics.load(lifetime, 0) !== 0;
  }

  /**
   * Removes one scheduled callback without retaining an empty window entry.
   * @param {Object} window Browser window that owns the request.
   * @param {string} key Cancellation method and native handle.
   * @returns {string|undefined} Worker callback identifier.
   */
  _forgetScheduled(window, key) {
    const callbacks = this.scheduled.get(window);
    if(!callbacks) return;
    const id = callbacks.get(key)?.id;
    callbacks.delete(key);
    if(!callbacks.size) this.scheduled.delete(window);
    return id;
  }

  /**
   * Drops pending callbacks when the browser detaches a managed window.
   * @param {Object} window Detached browser window.
   * @returns {void}
   */
  releaseWindowCallbacks(window) {
    if(!window) return;
    const lifetime = this._windowLifetime(window);
    if(Atomics.exchange(lifetime, 0, 1)) return;
    this.has_detached_windows = true;
    try {
      if(window.document) this.document_lifetimes.set(window.document, lifetime);
    } catch(error) {
      // The window may have navigated to a cross-origin document.
    }
    const errors = [];
    const callbacks = this.scheduled.get(window);
    this.scheduled.delete(window);
    if(callbacks) {
      for(const { cancel, handle } of callbacks.values()) {
        try {
          window[cancel](handle);
        } catch(error) {
          errors.push(error);
        }
      }
      try {
        this.send({ type: 'remote-scheduled', released: Array.from(callbacks.values(), callback => callback.id) });
      } catch(error) {
        errors.push(error);
      }
    }
    for(const entry of this.listeners) {
      if(entry.lifetime !== lifetime) continue;
      try {
        this._removeRegisteredListener(entry);
      } catch(error) {
        errors.push(error);
      }
    }
    for(const handler of this.handlers.values()) {
      if(handler.lifetime !== lifetime) continue;
      try {
        this._clearHandler(handler);
      } catch(error) {
        errors.push(error);
      }
    }
    if(errors.length) throw new AggregateError(errors, errors.map(error => PRDC_JSLAB_REMOTE_UI_HOST.errorText(error)).join('\n'));
  }

  /**
   * Records the registration identity used by native EventTarget.
   * @param {Object} target Browser event target.
   * @param {string} type Event type.
   * @param {Function} callback Browser callback.
   * @param {boolean|Object} [options] Native listener options.
   * @param {string} [component] Persistent component callback identifier.
   * @returns {void}
   */
  _trackListener(target, type, callback, options, component) {
    if(!callback || !['object', 'function'].includes(typeof callback)) return;
    const capture = typeof options === 'boolean' ? options : !!options?.capture;
    type = String(type);
    if(!this._findListener(target, type, capture, { callback })) {
      this._addListenerRecord(target, { type, callback: new WeakRef(callback), component, capture,
        lifetime: this._eventLifetime(target) });
    }
  }

  /**
   * Removes bookkeeping for one native listener registration.
   * @param {Object} target Browser event target.
   * @param {string} type Event type.
   * @param {Function} callback Browser callback.
   * @param {boolean|Object} [options] Native listener options.
   * @returns {void}
   */
  _forgetListener(target, type, callback, options) {
    const capture = typeof options === 'boolean' ? options : !!options?.capture;
    const entry = this._findListener(target, String(type), capture, { callback });
    if(entry) this._retireEventListener(entry, false);
  }

  /**
   * Finds a listener by the four values used to distinguish registrations.
   * @param {Object} target Browser event target.
   * @param {string} type Event type.
   * @param {boolean} capture Whether the listener captures the event.
   * @param {Object} identity Browser callback or worker listener ID.
   * @returns {Object|undefined} Matching registration.
   */
  _findListener(target, type, capture, { callback, id }) {
    const registrations = this.target_listeners.get(target);
    if(!registrations) return;
    for(const entry of registrations) {
      if(entry.type === type && entry.capture === capture &&
          (id ? entry.listener?.id === id : entry.callback.deref() === callback)) return entry;
    }
  }

  /**
   * Tracks a listener without keeping its native event target alive.
   * @param {Object} target Browser event target.
   * @param {Object} entry Listener registration.
   * @returns {void}
   */
  _addListenerRecord(target, entry) {
    entry.target = new WeakRef(target);
    this.listeners.add(entry);
    if(!this.target_listeners.has(target)) this.target_listeners.set(target, new Set());
    this.target_listeners.get(target).add(entry);
    this.listener_finalizer.register(target, entry, entry);
  }

  /**
   * Applies a worker EventTarget registration with independent ownership of each listener.
   * @param {Object} receiver Event target.
   * @param {Function} method Browser event method.
   * @param {Object} operation Worker listener identifier, lease and encoded arguments.
   * @returns {*} Result of the browser method.
   */
  _eventListener(receiver, method, operation) {
    const [event, options] = this.decode(operation.args);
    const type = '' + event;
    const capture = typeof options === 'boolean' ? options : !!options?.capture;
    const listener = operation.listener;
    const lifetime = this._eventLifetime(receiver);
    if(lifetime && Atomics.load(lifetime, 0)) {
      if(listener.lease) this.send({ type: 'remote-listener-released', ...listener });
      return;
    }
    const existing = listener.id && this._findListener(receiver, type, capture, { id: listener.id });
    const previous_callback = existing?.callback.deref();
    if(operation.method === 'removeEventListener') {
      const result = Reflect.apply(method, receiver, [type, previous_callback || null, options]);
      if(existing) this._retireEventListener(existing);
      return result;
    }
    if(previous_callback) {
      const result = Reflect.apply(method, receiver, [type, previous_callback, options]);
      this.send({ type: 'remote-listener-released', ...listener });
      return result;
    }
    if(existing) this._retireEventListener(existing);
    const host = this;
    const once = !!options?.once;
    const callback = function(...args) {
      if(host.closed || entry.retired) return;
      try {
        host._sendCallback(listener.id, this, args, lifetime, listener.lease);
      } finally {
        if(once) host._retireEventListener(entry);
      }
    };
    const entry = { type, callback: new WeakRef(callback), capture, listener, lifetime };
    const result = Reflect.apply(method, receiver, [type, callback, options]);
    if(!entry.retired) {
      if(options?.signal?.aborted) {
        this._retireEventListener(entry);
      } else {
        this._addListenerRecord(receiver, entry);
        if(options?.signal) {
          if(typeof AbortSignal.any === 'function') entry.dependent_signal = AbortSignal.any([options.signal]);
          const signal = entry.dependent_signal || options.signal;
          entry.abort_signal = new WeakRef(signal);
          entry.abort = () => this._retireEventListener(entry);
          signal.addEventListener('abort', entry.abort, { once: true });
        }
      }
    }
    return result;
  }

  /**
   * Stops one browser listener and releases its worker callback after queued delivery.
   * @param {Object} entry Browser registration and its worker lease.
   * @param {boolean} [notify=true] Whether the worker is awaiting the release.
   * @returns {Object|undefined} Worker release information, if any.
   */
  _retireEventListener(entry, notify = true) {
    if(entry.retired) return;
    entry.retired = true;
    this.listeners.delete(entry);
    const target = entry.target?.deref();
    const registrations = this.target_listeners.get(target);
    if(registrations) {
      registrations.delete(entry);
      if(!registrations.size) this.target_listeners.delete(target);
    }
    this.listener_finalizer.unregister(entry);
    entry.abort_signal?.deref()?.removeEventListener('abort', entry.abort);
    if(entry.component) this.callbacks.delete(entry.component);
    const release = entry.listener ? { id: entry.listener.id, lease: entry.listener.lease } :
      entry.component ? { id: entry.component } : undefined;
    if(release && notify && !this.closed) this.send({ type: 'remote-listener-released', ...release });
    return release;
  }

  /**
   * Removes a native registration when its target remains reachable and always retires it.
   * @param {Object} entry Listener registration.
   * @param {boolean} [notify=true] Whether to notify the worker.
   * @returns {void}
   */
  _removeRegisteredListener(entry, notify = true) {
    const target = entry.target.deref();
    const callback = entry.callback.deref();
    try {
      if(target && callback) target.removeEventListener(entry.type, callback, { capture: entry.capture });
    } finally {
      this._retireEventListener(entry, notify);
    }
  }

  /**
   * Releases registrations whose native targets were collected in the current cleanup job.
   * @param {Object} entry Listener registration.
   * @returns {void}
   */
  _collectListener(entry) {
    const release = this._retireEventListener(entry, false);
    if(!release || this.closed) return;
    if(!this.collected_listeners.length) {
      queueMicrotask(() => {
        const released = this.collected_listeners;
        this.collected_listeners = [];
        if(this.closed) return;
        try {
          this.send({ type: 'remote-listener-released', released });
        } catch(error) {
          // The worker transport may have already terminated.
        }
      });
    }
    this.collected_listeners.push(release);
  }

  /**
   * Safely converts a thrown browser value to an error reply.
   * @param {*} error Thrown value.
   * @returns {string} Message that can be sent to the worker.
   */
  static errorText(error) {
    try {
      return String(error?.message || error);
    } catch(read_error) {
      return 'An uninspectable value was thrown.';
    }
  }

  /**
   * Releases owned callbacks and references when the scientific session is reset.
   * @returns {void}
   */
  dispose() {
    this.closed = true;
    try {
      this.clearListeners(true);
    } finally {
      this.callbacks.clear();
      this.objects.clear();
    }
  }

  /**
   * Removes only this worker's registered listeners, preserving the application UI.
   * @param {boolean} [include_components]
   * @returns {void}
   */
  clearListeners(include_components = false) {
    const kept = new Set();
    if(!include_components) {
      for(const entry of this.listeners) {
        if(entry.component) kept.add(entry.callback.deref());
      }
    }
    for(const [id, callback] of this.callbacks) {
      if(!kept.has(callback)) this.callbacks.delete(id);
    }
    const errors = [];
    const windows = this.scheduled;
    this.scheduled = new Map();
    for(const [window, callbacks] of windows) {
      for(const { cancel, handle } of callbacks.values()) {
        try {
          window[cancel](handle);
        } catch(error) {
          errors.push(error);
        }
      }
    }
    for(const entry of this.listeners) {
      if(entry.component && !include_components) continue;
      try {
        this._removeRegisteredListener(entry, false);
      } catch(error) {
        errors.push(error);
      }
    }
    for(const handler of this.handlers.values()) {
      try {
        this._clearHandler(handler, false);
      } catch(error) {
        errors.push(error);
      }
    }
    if(errors.length) throw new AggregateError(errors, errors.map(error => PRDC_JSLAB_REMOTE_UI_HOST.errorText(error)).join('\n'));
  }
}

/**
 * Presents synchronous DOM references and asynchronous callbacks inside a Worker.
 */
class PRDC_JSLAB_REMOTE_UI_CLIENT {

  /**
   * Initializes the remote ui client instance.
   * @param {*} send Send.
   * @param {*} control Control.
   * @param {*} [NativePromise] Native promise.
   */
  constructor(send, control, NativePromise = Promise) {
    this.send = send;
    this.control = control;
    this.NativePromise = NativePromise;
    this.proxies = new Map();
    this.reference_releases = [];
    this.reference_finalizer = new FinalizationRegistry(entry => {
      if(this.proxies.get(entry.id) === entry) this.proxies.delete(entry.id);
      this._releaseReference(entry);
    });
    this.callbacks = new Map();
    this.handler_callbacks = new Map();
    this.scheduled = new Map();
    this.callback_epoch = 0;
    this.callback_observers = new Map();
    this.createCallbackPromiseObserver = () => PRDC_JSLAB_EXECUTION.createCallbackPromiseObserver({ _Promise: this.NativePromise });
    this.bridged_methods = new WeakMap();
    this.callback_ids = new WeakMap();
    this.listener_ids = new WeakMap();
    this.listener_leases = new Map();
    this.component_callbacks = new Map();
    this.sequence = 0;
    this.promises = new Map();
    this.settled_promises = new Map();
    this.promise_finalizer = new FinalizationRegistry(({ id, reference }) => {
      if(this.settled_promises.get(id) === reference) this.settled_promises.delete(id);
    });
    this.local_methods = new WeakMap();
  }

  /**
   * Binds root window/document/bridge objects without moving user variables.
   * @param {*} name
   * @returns {*}
   */
  root(name) {
    return this.request({ action: 'root', name });
  }

  /**
   * Resolves worker-defined window methods locally so their return values stay usable.
   * @param {Object} target Remote window reference.
   * @param {string} name Method name.
   * @param {Function} method Worker function.
   * @returns {void}
   */
  setLocalMethod(target, name, method) {
    if(!this.local_methods.has(target)) this.local_methods.set(target, new Map());
    this.local_methods.get(target).set(name, method);
  }

  /**
   * Releases this worker's event listeners without replacing the host document.
   * @returns {*}
   */
  clearListeners() {
    this.callback_epoch++;
    this.callback_observers.clear();
    try {
      return this.request({ action: 'cleanup' });
    } finally {
      this.callbacks = new Map(this.component_callbacks);
      this.handler_callbacks.clear();
      this.scheduled.clear();
      this.callback_ids = new WeakMap();
      this.listener_ids = new WeakMap();
      this.listener_leases.clear();
    }
  }

  /**
   * Registers an application control until its explicit disposal rather than one evaluation.
   * @param {*} target
   * @param {*} type
   * @param {Function} callback
   * @param {Object} options Options for the operation.
   * @returns {Function} Removes the component listener and its callback reference.
   */
  listenPersistent(target, type, callback, options) {
    const id = this._callback(callback, true);
    const operation = { target: target[REMOTE].id, type, callback: { t: 'callback', id },
      options: PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(options, value => this._callback(value)) };
    try {
      this.request({ ...operation, action: 'listen' });
    } catch(error) {
      this.component_callbacks.delete(id);
      this.callbacks.delete(id);
      throw error;
    }
    return () => {
      if(!this.component_callbacks.delete(id)) return;
      this.callbacks.delete(id);
      this.callback_observers.delete(id);
      this.request({ ...operation, action: 'unlisten' });
    };
  }

  /**
   * Registers a local closure; its identity is reused for removeEventListener.
   * @param {*} value
   * @param {boolean} [component]
   * @returns {*}
   */
  _callback(value, component = false) {
    if(component) {
      const id = String(++this.sequence);
      this.callbacks.set(id, value);
      this.component_callbacks.set(id, value);
      return id;
    }
    if(!this.callback_ids.has(value)) {
      const id = String(++this.sequence);
      this.callback_ids.set(value, id);
      this.callbacks.set(id, this.guard ? this.guard(value) : value);
    }
    return this.callback_ids.get(value);
  }

  /**
   * Calls a browser event method and owns the callback until its registrations retire.
   * @param {string} target Browser method identifier.
   * @param {string} receiver Event target identifier.
   * @param {string} method Native listener method name.
   * @param {Array} args Event type, callback and options.
   * @returns {*} Result of the browser method.
   */
  _callEventListener(target, receiver, method, [type, callback, options]) {
    const args = PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal([type, options], value => this._callback(value));
    let id = this.listener_ids.get(callback);
    if(method === 'removeEventListener') {
      return this.request({ action: 'event-listener', target, receiver, method, args, listener: { id } });
    }
    if(!this.listener_leases.has(id)) {
      id = String(++this.sequence);
      this.listener_ids.set(callback, id);
      this.listener_leases.set(id, new Set());
      const listener = typeof callback === 'function' ? callback : event => callback.handleEvent(event);
      this.callbacks.set(id, this.guard ? this.guard(listener) : listener);
    }
    const lease = ++this.sequence;
    this.listener_leases.get(id).add(lease);
    try {
      return this.request({ action: 'event-listener', target, receiver, method, args, listener: { id, lease } });
    } catch(error) {
      this._releaseEventListener(id, lease);
      throw error;
    }
  }

  /**
   * Drops a closure after its last native registration has retired.
   * @param {string} id Worker listener callback ID.
   * @param {number} lease Registration identifier to remove.
   * @returns {void}
   */
  _releaseEventListener(id, lease) {
    const leases = this.listener_leases.get(id);
    if(!leases?.delete(lease) || leases.size) return;
    this.listener_leases.delete(id);
    this.callbacks.delete(id);
  }

  /**
   * Assigns a property and keeps a local event handler until the host retires it.
   * @param {string} target Browser object identifier.
   * @param {string|symbol} key Property name.
   * @param {*} item Property value.
   * @returns {boolean} Whether the browser accepted the write.
   */
  _setProperty(target, key, item) {
    const encode = value => PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(value, callback => this._callback(callback));
    const operation = { action: 'set', target, key: encode(key) };
    if(typeof key !== 'string' || !EVENT_PROPERTY.test(key) || typeof item !== 'function' || item[REMOTE]) {
      return this.request({ ...operation, value: encode(item) });
    }
    const id = String(++this.sequence);
    this.handler_callbacks.set(id, item);
    this.callbacks.set(id, this.guard ? this.guard(item) : item);
    try {
      return this.request({ ...operation, handler: id });
    } catch(error) {
      this.handler_callbacks.delete(id);
      this.callbacks.delete(id);
      throw error;
    }
  }

  /**
   * Performs an interruptible synchronous request while the browser remains responsive.
   * @param {*} operation
   * @param {Object|Function} [receiver] Worker reference for the owning browser object.
   * @returns {*}
   */
  request(operation, receiver) {
    const buffer = new SharedArrayBuffer(65536);
    const result = new Int32Array(buffer, 0, 4);
    const origin = new Error();
    this.send({ type: 'remote-request', operation, buffer });
    const deadline = Date.now() + 30000;
    let state;
    while((state = Atomics.load(result, 0)) !== REQUEST_REPLIED) {
      const interrupted = operation.action !== 'cleanup' && operation.action !== 'unlisten' &&
        operation.action !== 'cancel-scheduled' && this.control && Atomics.load(this.control, 0) === 4;
      if(interrupted || Date.now() >= deadline) {
        // A reply can win the race. In that case the worker owns its result.
        if(Atomics.compareExchange(result, 0, state, REQUEST_ABANDONED) !== state) continue;
        if(interrupted) {
          this.onInterrupt?.();
          throw Object.assign(new Error('Execution interrupted.'), { name: 'JslabInterrupted' });
        }
        throw Error('Browser object request timed out.');
      }
      Atomics.wait(result, 0, state, 50);
    }
    const response = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 16, Atomics.load(result, 1)).slice()));
    if(Object.hasOwn(response, 'error')) {
      origin.message = response.error;
      origin.stack = 'Error: ' + response.error + '\n' + origin.stack.split('\n').slice(1).join('\n');
      throw origin;
    }
    return this.decode(response.value, receiver);
  }

  /**
   * Reconstructs live references, preserving identity across repeated property reads.
   * @param {*} value
   * @param {Object|Function} [receiver] Default receiver of an extracted browser method.
   * @returns {*}
   */
  decode(value, receiver) {
    if(value === null || typeof value !== 'object' || !value.t) {
      return value;
    }
    if(value.t === 'undefined') {
      return undefined;
    }
    if(value.t === 'number') {
      return Number(value.v);
    }
    if(value.t === 'bigint') {
      return BigInt(value.v);
    }
    if(value.t === 'keys') {
      return value.v;
    }
    if(value.t === 'local-handler') {
      return this.handler_callbacks.get(value.id);
    }
    if(value.t === 'function-helper') {
      return Function.prototype[value.name];
    }
    if(value.t === 'string') {
      let text = '';
      try {
        for(let start = 0; start < value.length; start += 8192) {
          text += this.request({ action: 'slice', target: value.id, start, length: 8192 });
        }
        return text;
      } finally {
        // A release must never wait for the UI thread during an interruption.
        try {
          this.send({ type: 'remote-release-string', id: value.id });
        } catch(error) {
          // Disposing the host also releases all outstanding strings.
        }
      }
    }
    if(value.t === 'promise') {
      const settled = this.settled_promises.get(value.id)?.deref();
      if(settled) return settled;
      if(!this.promises.has(value.id)) {
        const promise = new this.NativePromise((resolve, reject) => {
          this.promises.set(value.id, { resolve, reject });
        });
        this.promises.get(value.id).promise = promise;
      }
      return this.promises.get(value.id).promise;
    }
    if(value.t !== 'reference') {
      throw Error('Invalid browser reference.');
    }
    if(!value.callable) receiver = undefined;
    const existing = this.proxies.get(value.id)?.reference.deref();
    if(existing) {
      this._releaseReference(value);
      if(value.bridged_method) this.bridged_methods.set(existing, value.bridged_method);
      return existing;
    }
    const client = this;
    const target = value.callable ? function() {} : {};
    const proxy = new Proxy(target, {
      get(_target, key) {
        if(key === REMOTE) {
          return { id: value.id };
        }
        if(key === Symbol.toStringTag) {
          return 'RemoteBrowserObject';
        }
        if(client.local_methods.get(proxy)?.has(key)) return client.local_methods.get(proxy).get(key);
        if(client.bridged_methods.has(proxy) && FUNCTION_HELPERS.has(key)) {
          return Function.prototype[key];
        }
        const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
        if(descriptor && !descriptor.configurable && !descriptor.writable) {
          return descriptor.value;
        }
        return client.request({ action: 'get', target: value.id,
          key: PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(key, callback => client._callback(callback)) }, proxy);
      },
      set(_target, key, item) {
        return client._setProperty(value.id, key, item);
      },
      deleteProperty(_target, key) {
        return client.request({ action: 'delete', target: value.id, key: PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(key, callback => client._callback(callback)) });
      },
      has(_target, key) {
        return client.request({ action: 'has', target: value.id, key: PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(key, callback => client._callback(callback)) });
      },
      ownKeys() {
        return [...new Set([...Reflect.ownKeys(target), ...client.request({ action: 'keys', target: value.id })])];
      },
      getOwnPropertyDescriptor(_target, key) {
        return Reflect.getOwnPropertyDescriptor(target, key) || { enumerable: true, configurable: true };
      },
      apply(_target, this_value, args) {
        const owner = this_value?.[REMOTE] ? this_value : receiver;
        const owner_id = owner?.[REMOTE].id;
        const method = client.bridged_methods.get(proxy);
        const listener = args[1];
        if(LISTENER_METHODS.has(method) && listener && ['function', 'object'].includes(typeof listener) && !listener[REMOTE]) {
          return client._callEventListener(value.id, owner_id, method, args);
        }
        if(Object.hasOwn(SCHEDULE_METHODS, method) && typeof args[0] === 'function') {
          return client._scheduleCallback(value.id, owner, method, args);
        }
        if(CANCEL_METHODS.has(method)) {
          const id = client.request({ action: 'cancel-scheduled', target: value.id, receiver: owner_id, method,
            args: PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(args, callback => client._callback(callback)) });
          client.scheduled.delete(id);
          client.callback_observers.delete(id);
          return;
        }
        return client.request({ action: 'call', target: value.id,
          receiver: owner_id, args: PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(args, callback => client._callback(callback)) });
      },
      construct(_target, args) {
        return client.request({ action: 'construct', target: value.id, args: PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(args, callback => client._callback(callback)) });
      }
    });
    const entry = { id: value.id, lease: value.lease, reference: new WeakRef(proxy) };
    this.proxies.set(value.id, entry);
    this.reference_finalizer.register(proxy, entry);
    if(value.bridged_method) this.bridged_methods.set(proxy, value.bridged_method);
    return proxy;
  }

  /**
   * Batches release messages at the end of the current worker job.
   * @param {*} value Encoded reference or primitive.
   * @returns {void}
   */
  _releaseReference(value) {
    if(!value?.lease) return;
    if(!this.reference_releases.length) {
      queueMicrotask(() => {
        const references = this.reference_releases;
        this.reference_releases = [];
        this.send({ type: 'remote-release-references', references });
      });
    }
    this.reference_releases.push({ id: value.id, lease: value.lease });
  }

  /**
   * Registers a callback independently of other requests using the same function.
   * @param {string} target Scheduler reference.
   * @param {Object} receiver Window proxy.
   * @param {string} method Scheduler method.
   * @param {Array} args Callback and optional scheduler arguments.
   * @returns {number|undefined} Native scheduler handle.
   */
  _scheduleCallback(target, receiver, method, [callback, ...args]) {
    const id = String(++this.sequence);
    const timer = TIMER_METHODS.has(method);
    const native = callback[REMOTE];
    if(!native) {
      this.scheduled.set(id, { callback: this.guard ? this.guard(callback) : callback,
        receiver, args: timer ? args.slice(1) : undefined });
    }
    let handle;
    try {
      handle = this.request({ action: 'schedule-callback', target, receiver: receiver?.[REMOTE].id, method, id,
        callback: native && { t: 'reference', id: native.id },
        args: PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(timer && !native ? args.slice(0, 1) : args, value => this._callback(value)) });
      return handle;
    } finally {
      if(handle === undefined) this.scheduled.delete(id);
    }
  }

  /**
   * Delivers native promise results and browser callbacks to their original worker closures.
   * @param {*} message
   * @returns {boolean}
   */
  message(message) {
    if(message.type === 'remote-listener-released') {
      for(const { id, lease, property } of message.released || [message]) {
        this.callback_observers.delete(lease ?? id);
        if(lease) this._releaseEventListener(id, lease);
        else if(property && this.handler_callbacks.delete(id)) this.callbacks.delete(id);
        else if(this.component_callbacks.delete(id)) this.callbacks.delete(id);
      }
      return true;
    }
    if(message.type === 'remote-scheduled') {
      if(message.released) {
        for(const id of message.released) {
          this.scheduled.delete(id);
          this.callback_observers.delete(id);
        }
      } else {
        if(message.delivery_pending) Atomics.store(message.delivery_pending, 0, 0);
        const scheduled = this.scheduled.get(message.id);
        if(!message.repeating) this.scheduled.delete(message.id);
        if(scheduled && !Atomics.load(message.lifetime, 0)) {
          const { callback, receiver, args } = scheduled;
          const deadline = message.deadline;
          const values = args ?? [deadline ? { didTimeout: deadline.didTimeout,
            timeRemaining: () => Math.max(0, deadline.end - (performance.timeOrigin + performance.now())) } : message.timestamp];
          this._invokeCallback(callback, args ? receiver : undefined, values, message.lifetime,
            message.repeating ? message.id : undefined);
        }
      }
      return true;
    }
    if(message.type === 'remote-promise') {
      if(message.retired) {
        // A collected browser promise has no way to settle. Existing awaiters remain pending.
        for(const id of message.retired) this.promises.delete(id);
        return true;
      }
      const pending = this.promises.get(message.id);
      if(pending) {
        this.promises.delete(message.id);
        const reference = new WeakRef(pending.promise);
        this.settled_promises.set(message.id, reference);
        this.promise_finalizer.register(pending.promise, { id: message.id, reference });
        try {
          if(Object.hasOwn(message, 'error')) pending.reject(Error(message.error));
          else pending.resolve(this.decode(message.value));
        } catch(error) {
          pending.reject(error);
        }
      } else {
        this._releaseReference(message.value);
      }
      return true;
    }
    if(message.type === 'remote-callback') {
      const callback = this.callbacks.get(message.id);
      if(callback && !(message.lifetime && Atomics.load(message.lifetime, 0))) {
        const registered = this.handler_callbacks.has(message.id) || this.component_callbacks.has(message.id);
        const observer_id = message.lease ?? (registered ? message.id : undefined);
        this._invokeCallback(callback, this.decode(message.receiver), message.args.map(value => this.decode(value)),
          message.lifetime, observer_id);
      } else {
        this._releaseReference(message.receiver);
        for(const value of message.args) this._releaseReference(value);
      }
      return true;
    }
    return false;
  }

  /**
   * Invokes a browser callback and scopes updates and failures to its worker and window lifetime.
   * @param {Function} callback Registered worker callback.
   * @param {*} receiver Callback receiver.
   * @param {Array} args Callback arguments.
   * @param {Int32Array} [lifetime] Shared flag for the owning browser window.
   * @param {number|string} [observer_id] Recurring callback registration.
   * @returns {void}
   */
  _invokeCallback(callback, receiver, args, lifetime, observer_id) {
    const epoch = this.callback_epoch;
    const generation = this.getCallbackGeneration?.();
    const isCurrent = () => epoch === this.callback_epoch && generation === this.getCallbackGeneration?.() &&
      !(lifetime && Atomics.load(lifetime, 0));
    const sample = () => {
      if(isCurrent()) this.onCallbackActivity?.();
    };
    const report = async error => {
      if(!isCurrent()) return;
      try {
        if(this.onCallbackError) await this.onCallbackError(error);
        else console.error(error);
      } catch(report_error) {
        console.error(report_error);
      }
    };
    try {
      const result = Reflect.apply(callback, receiver, args);
      const alreadyObserved = observer_id !== undefined ? (promise, then) => {
        if(!isCurrent()) return false;
        // A callback can cancel its own timer or remove its component listener before returning.
        if(typeof observer_id === 'string' && !this.scheduled.has(observer_id) && !this.callbacks.has(observer_id)) return false;
        let observer = this.callback_observers.get(observer_id);
        if(!observer || observer.generation !== generation) {
          observer = { generation, check: this.createCallbackPromiseObserver() };
          this.callback_observers.set(observer_id, observer);
        }
        return observer.check(promise, then);
      } : undefined;
      void PRDC_JSLAB_EXECUTION.callbackCompletion(result, this.NativePromise, alreadyObserved)?.then(sample, error => {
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
   * Encodes local structured data and callbacks; remote references keep their identity.
   * @param {*} value
   * @param {Function} callback
   * @param {Map} [seen]
   * @returns {*}
   */
  static encodeLocal(value, callback, seen = new Map()) {
    if(value === undefined || typeof value === 'bigint' ||
        (typeof value === 'number' && !Number.isFinite(value))) {
      return PRDC_JSLAB_REMOTE_UI_CLIENT.encodePrimitive(value);
    }
    if(value === null || !['object', 'function', 'symbol'].includes(typeof value)) {
      return value;
    }
    if(typeof value === 'symbol') {
      const name = Object.getOwnPropertyNames(Symbol).find(name => Symbol[name] === value);
      if(!name) {
        throw Error('Only well-known symbols can cross the browser bridge.');
      }
      return { t: 'symbol', v: name };
    }
    if(value[REMOTE]) {
      return { t: 'reference', id: value[REMOTE].id };
    }
    if(typeof value === 'function') {
      return { t: 'callback', id: callback(value) };
    }
    if(seen.has(value)) {
      return { t: 'cycle', id: seen.get(value) };
    }
    const id = seen.size + 1;
    seen.set(value, id);
    if(ArrayBuffer.isView(value) && !(value instanceof DataView)) {
      return { t: 'typed', id, name: value.constructor.name, v: Array.from(value) };
    }
    if(value instanceof ArrayBuffer) {
      return { t: 'buffer', id, v: Array.from(new Uint8Array(value)) };
    }
    if(Array.isArray(value)) {
      return { t: 'array', id, v: value.map(item => PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(item, callback, seen)) };
    }
    const entries = Object.keys(value).map(key => [key, PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal(value[key], callback, seen)]);
    return { t: 'object', id, v: entries };
  }

  /**
   * Encodes primitive values that cannot be represented directly by JSON.
   * @param {*} value Undefined, bigint or a nonfinite number.
   * @returns {Object} Tagged primitive value.
   */
  static encodePrimitive(value) {
    if(value === undefined) {
      return { t: 'undefined' };
    }
    if(typeof value === 'number' && !Number.isFinite(value)) {
      return { t: 'number', v: String(value) };
    }
    if(typeof value === 'bigint') {
      return { t: 'bigint', v: String(value) };
    }
  }

}
exports.PRDC_JSLAB_REMOTE_UI_HOST = PRDC_JSLAB_REMOTE_UI_HOST;
exports.PRDC_JSLAB_REMOTE_UI_CLIENT = PRDC_JSLAB_REMOTE_UI_CLIENT;
exports.encodeLocal = PRDC_JSLAB_REMOTE_UI_CLIENT.encodeLocal;
