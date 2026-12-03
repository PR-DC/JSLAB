/**
 * @file JSLAB buffered networking endpoint
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

/**
 * Shares received-byte buffering between connected and datagram endpoints.
 */
class PRDC_JSLAB_NETWORKING_ENDPOINT {

  static #write_failures = new WeakMap();
  static #write_observers = new WeakMap();

  /**
   * Initializes incoming byte storage.
   * @param {Object} jsl Scientific runtime.
   */
  constructor(jsl) {
    this.jsl = jsl;
    this._resetReadBuffer();
    this._data_callback = false;
  }

  /**
   * Exposes the unread bytes as a live array for direct buffer access.
   * @returns {Array} Unread bytes.
   */
  get buffer() {
    if(!this._read_buffer_shared) {
      this.buffer = this._readBufferedBytes(Infinity);
    }
    return this._read_buffer;
  }

  /**
   * Replaces the live array and starts reading from its beginning.
   * @param {Array} value Replacement buffer.
   * @returns {void}
   */
  set buffer(value) {
    this._resetReadBuffer();
    this._read_buffer = value;
    this._read_buffer_shared = true;
  }

  /**
   * Starts a new private receive buffer.
   * @returns {void}
   */
  _resetReadBuffer() {
    this._read_buffer = undefined;
    this._read_buffer_shared = false;
    this._read_chunks = [];
    this._read_head = 0;
    this._read_offset = 0;
    this._read_size = 0;
  }

  /**
   * Reads from binary chunks, releasing fully consumed chunks as it goes.
   * @param {number} count Maximum number of bytes to read.
   * @returns {Array} Bytes read in receive order.
   */
  _readBufferedBytes(count) {
    count = Math.min(count, this._bufferedBytes());
    // An array retained by the caller must still reflect reads in place.
    if(this._read_buffer_shared) return this._read_buffer.splice(0, count);
    count = Math.trunc(count);
    if(!(count > 0)) return [];
    const bytes = new Array(count);
    for(let written = 0; written < count;) {
      const chunk = this._read_chunks[this._read_head];
      const end = Math.min(chunk.length, this._read_offset + count - written);
      for(let index = this._read_offset; index < end; index++) bytes[written++] = chunk[index];
      this._read_offset = end;
      if(end === chunk.length) {
        this._read_chunks[this._read_head++] = undefined;
        this._read_offset = 0;
      }
    }
    this._read_size -= count;
    if(!this._read_size) {
      this._resetReadBuffer();
    } else if(this._read_head >= 32 && this._read_head * 2 >= this._read_chunks.length) {
      this._read_chunks = this._read_chunks.slice(this._read_head);
      this._read_head = 0;
    }
    return bytes;
  }

  /**
   * Counts bytes still available for reading.
   * @returns {number} Unread byte count.
   */
  _bufferedBytes() {
    return this._read_buffer_shared ? this._read_buffer.length : this._read_size;
  }

  /**
   * Keeps native write completions in the workspace that issued the write.
   * @param {Object} jsl Scientific runtime.
   * @param {*} callback Optional completion callback.
   * @returns {*} Guarded callback or the original optional argument.
   */
  static guardCompletion(jsl, callback) {
    if(typeof callback !== 'function') return callback;
    const guarded = jsl.inter.execution?.wrap(callback) ?? callback;
    const isCurrent = this.captureEventLifetime(jsl);
    const generation = jsl.inter.execution?.generation;
    const alreadyObserved = (promise, then) =>
      PRDC_JSLAB_NETWORKING_ENDPOINT._getWriteObserver(jsl, callback, generation)?.(promise, then);
    return function(...args) {
      PRDC_JSLAB_NETWORKING_ENDPOINT.invokeCallback(jsl, isCurrent, guarded, this, args, alreadyObserved);
    };
  }

  /**
   * Reuses the promise observer across writes issued with the same callback in one workspace.
   * @param {Object} jsl Scientific runtime.
   * @param {Function} callback Original write completion callback.
   * @param {number|undefined} generation Workspace generation that delivered the callback.
   * @returns {Function|undefined} Observer for the current workspace.
   */
  static _getWriteObserver(jsl, callback, generation) {
    if(jsl.inter.execution?.generation !== generation) return;
    let state = this.#write_observers.get(jsl);
    if(!state || state.generation !== generation) {
      state = { generation, callbacks: new WeakMap() };
      this.#write_observers.set(jsl, state);
    }
    let observe = state.callbacks.get(callback);
    if(!observe) {
      observe = PRDC_JSLAB_EXECUTION.createCallbackPromiseObserver(jsl);
      state.callbacks.set(callback, observe);
    }
    return observe;
  }

  /**
   * Reports inactive writes asynchronously in bounded batches so a burst uses one timer at a time.
   * @param {Object} jsl Scientific runtime owning the completions.
   * @param {Function} callback Guarded write completion.
   * @param {string} protocol Transport name used in the error message.
   * @returns {void}
   */
  static deferInactiveWrite(jsl, callback, protocol) {
    const queues = this.#write_failures;
    const notify = () => callback(new Error(protocol + ' connection is not active.'));
    const pending = queues.get(jsl);
    if(pending) {
      pending.items.push(notify);
      return;
    }
    const signal = jsl.inter.execution?.signal?.();
    if(signal?.aborted) return;
    const queue = { items: [notify], offset: 0, timer: undefined };
    queues.set(jsl, queue);
    const dispose = () => {
      if(queues.get(jsl) === queue) queues.delete(jsl);
      signal?.removeEventListener('abort', dispose);
      queue.items.length = 0;
      if(queue.timer !== undefined) (jsl._clearTimeout || clearTimeout)(queue.timer);
    };
    signal?.addEventListener('abort', dispose, { once: true });
    const flush = () => {
      if(queues.get(jsl) !== queue) return;
      queue.timer = undefined;
      const end = Math.min(queue.items.length, queue.offset + 64);
      try {
        while(queue.offset < end && queue.offset < queue.items.length) {
          const finish = queue.items[queue.offset];
          queue.items[queue.offset++] = undefined;
          finish();
        }
      } finally {
        if(queues.get(jsl) === queue) {
          if(queue.offset === queue.items.length) {
            dispose();
          } else {
            if(queue.offset >= 256 && queue.offset * 2 >= queue.items.length) {
              queue.items = queue.items.slice(queue.offset);
              queue.offset = 0;
            }
            schedule();
          }
        }
      }
    };
    const schedule = () => {
      try {
        queue.timer = jsl._setTimeout(flush, 0);
      } catch(error) {
        dispose();
        throw error;
      }
    };
    schedule();
  }

  /**
   * Invokes a native callback, samples workspace changes and observes failures.
   * @param {Object} jsl Scientific runtime.
   * @param {Function} isCurrent Checks whether the callback still owns delivery.
   * @param {Function} callback User callback.
   * @param {Object} receiver Callback receiver.
   * @param {Array} args Callback arguments.
   * @param {Function} [alreadyObserved] Reuses observations for promises returned by the same subscription.
   * @returns {void}
   */
  static invokeCallback(jsl, isCurrent, callback, receiver, args, alreadyObserved) {
    if(!isCurrent()) return;
    const execution = jsl.inter.execution;
    const generation = execution?.generation;
    try {
      const result = callback.apply(receiver, args);
      const completion = PRDC_JSLAB_EXECUTION.callbackCompletion(result, jsl._Promise || Promise, alreadyObserved);
      if(completion) {
        const refresh = () => {
          if(isCurrent() && jsl.ready && !jsl.no_stats) jsl._scheduleActivityWorkspaceRefresh();
        };
        void completion.then(refresh, error => {
          refresh();
          void this.reportCallbackError(jsl, isCurrent, error);
        });
      }
    } catch(error) {
      void this.reportCallbackError(jsl, isCurrent, error);
    } finally {
      if(jsl.ready && !jsl.no_stats && execution?.generation === generation) {
        jsl._scheduleActivityWorkspaceRefresh();
      }
    }
  }

  /**
   * Routes a native callback failure to the workspace that owns it.
   * @param {Object} jsl Scientific runtime.
   * @param {Function} isCurrent Checks whether the callback still owns error reporting.
   * @param {*} error Callback failure.
   * @returns {Promise<void>} Error-reporting completion.
   */
  static async reportCallbackError(jsl, isCurrent, error) {
    if(!isCurrent()) return;
    try {
      await jsl.inter.eval?.reportAsyncError(error);
    } catch(report_error) {
      console.error(report_error);
    }
  }

  /**
   * Waits for one delivery stage and observes rejections after its owner closes.
   * @param {Object} jsl Scientific runtime.
   * @param {Promise|undefined} pending Callback or error reporting completion.
   * @param {Function} register Provides a callback that releases the wait on close.
   * @returns {Promise|undefined} Delivery stage completion.
   */
  static waitForDelivery(jsl, pending, register) {
    if(!pending) return;
    const NativePromise = jsl._Promise || Promise;
    return new NativePromise((resolve, reject) => {
      register(resolve);
      NativePromise.resolve(pending).then(resolve, reject);
    });
  }

  /**
   * Checks for a socket that closes while its delivery is waiting for user code.
   * @param {Object} jsl Scientific runtime.
   * @param {Object} [socket] Native TCP socket.
   * @param {Function} [onClosed] Retires the owner when a close notification is missing.
   * @returns {Function|undefined} Stops checking when delivery finishes.
   */
  static watchDeliverySocket(jsl, socket, onClosed) {
    if(typeof socket?.closed !== 'boolean' || !onClosed) return;
    const cancel = jsl._clearInterval || clearInterval;
    const stop = () => {
      if(timer === undefined) return;
      cancel(timer);
      timer = undefined;
    };
    let timer = (jsl._setInterval || setInterval)(() => {
      if(timer === undefined || !socket.closed) return;
      stop();
      onClosed();
    }, 250);
    return stop;
  }

  /**
   * Checks whether socket events can still enter their owning workspace.
   * @param {Object} jsl Scientific runtime.
   * @returns {Function} Checks the captured workspace generation.
   */
  static captureEventLifetime(jsl) {
    const execution = jsl.inter.execution;
    const generation = execution?.generation;
    return () => execution?.generation === generation;
  }

  /**
   * Detaches endpoint listeners while leaving a stateless handler for late native errors.
   * @param {Object} socket Native socket or listener.
   * @param {Object} listeners Event names and handlers installed by JSLAB.
   * @returns {void}
   */
  static releaseSocketListeners(socket, listeners) {
    if(listeners.error) socket.on('error', this._ignoreRetiredSocketError);
    for(const [event, listener] of Object.entries(listeners)) socket.removeListener(event, listener);
  }

  /**
   * Accepts errors emitted by native transports after they have been retired.
   * @returns {void}
   */
  static _ignoreRetiredSocketError() {}

  /**
   * Buffers received bytes or forwards them to the registered callback.
   * @param {Buffer|string} data Received bytes or text from a socket with its encoding set.
   * @param {Object} [stream] Native stream when reads can be paused.
   * @param {Function} [onClosed] Retires the native stream when its close notification is missing.
   * @returns {void}
   */
  _onData(data, stream, onClosed) {
    if(this._data_callback) {
      const socket = this.com;
      this._data_receiver ??= new PRDC_JSLAB_NETWORKING_RECEIVER(this.jsl,
        () => this.com === socket && !this._closed && this._events_current(), stream, onClosed);
      this._data_receiver.push(this.onDataCallback, this, [data]);
    } else if(!this._read_buffer_shared) {
      const chunk = Buffer.isBuffer(data) ? Buffer.from(data) : Array.from(data);
      if(!chunk.length) return;
      this._read_chunks.push(chunk);
      this._read_size += chunk.length;
    } else {
      const buffer = this.buffer;
      for(const byte of data) buffer.push(byte);
    }
  }

  /**
   * Changes incoming delivery from buffering to callback mode.
   * @param {Function} callback Incoming data handler. Returned promises are awaited before delivering more data.
   * @returns {void}
   */
  setOnData(callback) {
    if(this.jsl.inter.format.isFunction(callback)) {
      this._resetReadBuffer();
      this.onDataCallback = callback;
      this._data_callback = true;
    }
  }

  /**
   * Releases receive callbacks that are still queued when the endpoint closes.
   * @returns {void}
   */
  _retireData() {
    this._data_receiver?.close();
    this._data_receiver = undefined;
  }
}

/**
 * Orders asynchronous receive callbacks for a single TCP stream or UDP endpoint.
 */
class PRDC_JSLAB_NETWORKING_RECEIVER {

  static _max_pending_datagrams = 256;

  /**
   * Associates a receive queue with the lifetime of one native source.
   * @param {Object} jsl Scientific runtime.
   * @param {Function} isCurrent Checks that the source still owns callback delivery.
   * @param {Object} [stream] Native stream when reads can be paused.
   * @param {Function} [onClosed] Retires the native stream when its close notification is missing.
   */
  constructor(jsl, isCurrent, stream, onClosed) {
    this.jsl = jsl;
    this.isCurrent = isCurrent;
    this.stream = stream;
    this.onClosed = onClosed;
    this.pending = [];
  }

  /**
   * Delivers a callback immediately when no earlier callback is pending.
   * @param {Function} callback User's receive callback.
   * @param {Object} owner Callback receiver.
   * @param {Array} args Callback arguments.
   * @returns {void}
   */
  push(callback, owner, args) {
    if(this.closed || !this.isCurrent() || typeof callback !== 'function') return;
    const request = { callback, owner, args };
    if(this.busy) {
      if(this.stream || this.pending.length < PRDC_JSLAB_NETWORKING_RECEIVER._max_pending_datagrams) {
        this.pending.push(request);
      } else if(!this.overflow) {
        this.overflow = true;
        void this._report(new RangeError('UDP receive queue is full. New datagrams were dropped.'));
      }
      return;
    }
    // Mark delivery busy before invoking a callback that may re-enter the endpoint.
    this.busy = true;
    const result = this._invoke(request);
    if(result || this.pending.length) {
      const pause = Boolean(this.stream?.pause && !this.stream.isPaused?.());
      if(pause && !this.closed && this.isCurrent()) {
        try {
          this.stream.pause();
        } catch(error) {
          // Node pauses the stream before invoking its pause listeners.
          void this._report(error);
        }
      }
      void this._drain(result, pause);
    } else {
      this.busy = false;
    }
  }

  /**
   * Runs the callback and routes synchronous failures through the asynchronous error reporter.
   * @param {Object} request Queued callback and its arguments.
   * @returns {*} Callback result or failure-report completion.
   */
  _invoke(request) {
    const { jsl } = this;
    const execution = jsl.inter.execution;
    const generation = execution?.generation;
    try {
      const result = request.callback.apply(request.owner, request.args);
      const alreadyObserved = !this.closed && result ? (promise, then) => {
        const observers = this._callback_observers ??= new WeakMap();
        let observe = observers.get(request.callback);
        if(!observe) {
          observe = PRDC_JSLAB_EXECUTION.createCallbackPromiseObserver(jsl);
          observers.set(request.callback, observe);
        }
        return observe(promise, then);
      } : undefined;
      return PRDC_JSLAB_EXECUTION.callbackCompletion(result, jsl._Promise || Promise, alreadyObserved);
    } catch(error) {
      return this._report(error);
    } finally {
      if(jsl.ready && !jsl.no_stats && execution?.generation === generation) {
        jsl._scheduleActivityWorkspaceRefresh();
      }
    }
  }

  /**
   * Waits for the active callback and delivers the remaining inputs in order.
   * @param {*} result Active callback result.
   * @param {boolean} resume Whether this receiver owns the TCP pause.
   * @returns {Promise<void>} Drain completion.
   */
  async _drain(result, resume) {
    let stop_close_watch;
    const wait = pending => {
      if(pending && !stop_close_watch && !this.closed) {
        stop_close_watch = PRDC_JSLAB_NETWORKING_ENDPOINT.watchDeliverySocket(this.jsl, this.stream, this.onClosed);
      }
      return PRDC_JSLAB_NETWORKING_ENDPOINT.waitForDelivery(this.jsl, pending, finish => {
        if(this.closed) finish();
        else this._finish_delivery = finish;
      });
    };
    try {
      for(;;) {
        try {
          await wait(result);
        } catch(error) {
          await wait(this._report(error));
        }
        if(this.closed || !this.isCurrent()) return;
        if(result && this.jsl.ready && !this.jsl.no_stats) {
          this.jsl._scheduleActivityWorkspaceRefresh();
        }
        if(!this.pending.length) return;
        result = this._invoke(this.pending.shift());
      }
    } finally {
      stop_close_watch?.();
      this._finish_delivery = undefined;
      this.pending.length = 0;
      this.busy = false;
      this.overflow = false;
      if(resume && !this.closed && this.isCurrent() && !this.stream.destroyed) this.stream.resume();
    }
  }

  /**
   * Reports failures from the current endpoint while keeping receive delivery usable.
   * @param {*} error Callback failure or UDP backlog error.
   * @returns {Promise<void>} Error-reporting completion.
   */
  async _report(error) {
    await PRDC_JSLAB_NETWORKING_ENDPOINT.reportCallbackError(this.jsl,
      () => !this.closed && this.isCurrent(), error);
  }

  /**
   * Releases queued inputs and prevents a late callback from resuming a retired socket.
   * @returns {void}
   */
  close() {
    this.closed = true;
    this.pending.length = 0;
    this._callback_observers = undefined;
    this._finish_delivery?.();
  }
}

exports.PRDC_JSLAB_NETWORKING_ENDPOINT = PRDC_JSLAB_NETWORKING_ENDPOINT;
exports.PRDC_JSLAB_NETWORKING_RECEIVER = PRDC_JSLAB_NETWORKING_RECEIVER;
