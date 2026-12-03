/**
 * @file JSLAB library networking TCP submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_NETWORKING_ENDPOINT, PRDC_JSLAB_NETWORKING_RECEIVER } = require('./networking-endpoint');

/**
 * Class representing a TCP client for handling network communications.
 * @extends PRDC_JSLAB_NETWORKING_ENDPOINT
 */
class PRDC_JSLAB_TCP_CLIENT extends PRDC_JSLAB_NETWORKING_ENDPOINT {

  /**
   * Creates an instance of the TCP client.
   * @param {Object} jsl Reference to the main JSLAB object.
   * @param {string} host - The host IP address or hostname to connect to.
   * @param {number} port - The port number to connect to.
   * @param {function} onConnectCallback - A callback to execute upon successful connection.
   */
  constructor(jsl, host, port, onConnectCallback) {
    super(jsl);
    this.host = host;
    this.port = port;
    this.onConnectCallback = onConnectCallback;
    this.active = false;
    this._closed = false;
    this._timeout_callbacks = new Map();
    this._events_current = PRDC_JSLAB_NETWORKING_ENDPOINT.captureEventLifetime(jsl);
    this.com = this.jsl.inter.env.net.createConnection(port, host);
    this._unregister_cleanup = this.jsl.addForCleanup(this, () => this.close());
    this.com.setTimeout(0);
    this._socket_events = {
      connect: () => {
        if(!this._closed && this._events_current()) this._onConnect();
      },
      data: data => {
        if(!this._closed && this._events_current()) this._onData(data, this.com, this._socket_events.close);
      },
      error: error => {
        if(!this._closed && this._events_current()) this._onError(error);
      },
      close: () => this._retire(),
      end: () => { this.active = false; }
    };
    for(const [event, listener] of Object.entries(this._socket_events)) this.com.on(event, listener);
  }

  /**
   * Handles successful connection establishment by setting the client's active status to true.
   * @returns {void}
   */
  _onConnect() {
    this.active = true;
    if(this.jsl.inter.format.isFunction(this.onConnectCallback)) {
      PRDC_JSLAB_NETWORKING_ENDPOINT.invokeCallback(this.jsl,
        () => !this._closed && this._events_current(), this.onConnectCallback, this, []);
    }
  }

  /**
   * Handles errors by setting the client's active status to false and possibly logging the error.
   * @param {Error} err - The error object that was thrown.
   * @returns {void}
   */
  _onError(err) {
    this.active = false;
    if(this.jsl.inter.format.isFunction(this.onErrorCallback)) {
      PRDC_JSLAB_NETWORKING_ENDPOINT.invokeCallback(this.jsl,
        () => !this._closed && this._events_current(), this.onErrorCallback, this, [err]);
    }
  }

  

  

  /**
   * Sets the callback function to handle error events.
   * @param {Function} callback - The function to be called when an error occurs.
   * @returns {void}
   */
  setOnError(callback) {
    if(this.jsl.inter.format.isFunction(callback)) {
      this.onErrorCallback = callback;
    }
  }

  /**
   * Enables or disables keep-alive functionality on the underlying socket.
   * @param {boolean} [enable=true] - Whether to enable keep-alive.
   * @param {number} [initialDelay=0] - Delay in milliseconds before the first keep-alive probe is sent.
   * @param {...*} args
   * @returns {void}
   */
  setKeepAlive(...args) {
    this.com.setKeepAlive(...args);
  }

  /**
   * Disables the Nagle algorithm, allowing data to be sent immediately.
   * @param {boolean} [noDelay=true] - Whether to disable the Nagle algorithm.
   * @param {...*} args
   * @returns {void}
   */
  setNoDelay(...args) {
    this.com.setNoDelay(...args);
  }

  /**
   * Sets the socket timeout for inactivity.
   * @param {number} timeout - Timeout in milliseconds.
   * @param {Function} [callback] - Optional one-shot callback. Renewing with the same callback preserves its pending registration.
   * @returns {void}
   */
  setTimeout(timeout, callback) {
    if(this._closed) return;
    if(timeout === 0 || typeof callback !== 'function') {
      if(callback === undefined || typeof callback === 'function') this.com.setTimeout(timeout);
      else this.com.setTimeout(timeout, callback);
      if(timeout === 0) this._clearTimeoutCallbacks();
      return;
    }
    if(this._timeout_callbacks.has(callback)) {
      this.com.setTimeout(timeout);
      return;
    }
    const client = this;
    const isCurrent = () => !client._closed && client._events_current();
    const onTimeout = function(...event_args) {
      if(client._timeout_callbacks.get(callback) !== onTimeout) return;
      client._timeout_callbacks.delete(callback);
      if(isCurrent()) {
        PRDC_JSLAB_NETWORKING_ENDPOINT.invokeCallback(client.jsl, isCurrent, callback, this, event_args);
      }
    };
    this._timeout_callbacks.set(callback, onTimeout);
    try {
      this.com.setTimeout(timeout, onTimeout);
    } catch(error) {
      this._timeout_callbacks.delete(callback);
      throw error;
    }
  }

  /**
   * Removes the timeout callbacks installed through this connection.
   * @returns {void}
   */
  _clearTimeoutCallbacks() {
    const callbacks = this._timeout_callbacks;
    this._timeout_callbacks = new Map();
    for(const listener of callbacks.values()) this.com.removeListener('timeout', listener);
  }

  /**
   * Reads a specified number of bytes from the buffer.
   * @param {number} [N=Infinity] - The number of bytes to read. Reads all available bytes if not specified.
   * @returns {Array} The data read from the buffer.
   */
  read(N = Infinity) {
    return this._readBufferedBytes(N);
  }

  /**
   * Writes data to the active connection or queues callback-based writes while connecting.
   * @param {Buffer|string} data - The data to send over the TCP connection.
   * @param {...*} args - Optional encoding and completion callback.
   * @returns {boolean|undefined} Socket backpressure signal for callback-based or active writes.
   */
  write(data, ...args) {
    const callback = PRDC_JSLAB_NETWORKING_ENDPOINT.guardCompletion(this.jsl, args.at(-1));
    if(typeof callback === 'function') args[args.length - 1] = callback;
    if(!this._closed && this._events_current() && !this.com.destroyed && !this.com.writableEnded &&
        (this.active || (this.com.connecting && typeof callback === 'function'))) {
      return this.com.write(data, ...args);
    }
    if(typeof callback === 'function') {
      PRDC_JSLAB_NETWORKING_ENDPOINT.deferInactiveWrite(this.jsl, callback, 'TCP');
      return false;
    }
  }

  /**
   * Returns the number of bytes available in the buffer.
   * @returns {number} The number of available bytes.
   */
  availableBytes() {
    return this._bufferedBytes();
  }

  /**
   * Closes the TCP connection and cleans up resources.
   * @returns {void}
   */
  close() {
    if(this._closed) return;
    try {
      this._retire();
    } finally {
      this.com.destroy();
    }
  }

  /**
   * Stops callback delivery and releases the ownership record once.
   * @returns {void}
   */
  _retire() {
    if(this._closed) return;
    this._closed = true;
    this.active = false;
    this._retireData();
    this._unregister_cleanup();
    try {
      this._clearTimeoutCallbacks();
    } finally {
      PRDC_JSLAB_NETWORKING_ENDPOINT.releaseSocketListeners(this.com, this._socket_events);
      this._socket_events = null;
    }
  }
}

exports.PRDC_JSLAB_TCP_CLIENT = PRDC_JSLAB_TCP_CLIENT;

/**
 * Class representing a TCP server for handling network communications.
 */
class PRDC_JSLAB_TCP_SERVER {

  /**
   * Creates an instance of the TCP server.
   * @param {Object} jsl - Reference to the main JSLAB object.
   * @param {string} host - The host IP address or hostname to connect to.
   * @param {number} port - The port number to connect to.
   * @param {Function} onConnectCallback - Callback executed upon successful connection.
   */
  constructor(jsl, host, port, onConnectCallback) {
    this.jsl = jsl;
    this.host = host;
    this.port = port;
    this.sockets = {};
    this.sid = 0;

    this.onConnectCallback = onConnectCallback;
    this.onDataCallback = null;
    this.onErrorCallback = null;
    this.onDisconnectCallback = null;

    this.buffer = [];
    this.active = false;
    this._closed = false;
    this._events_current = PRDC_JSLAB_NETWORKING_ENDPOINT.captureEventLifetime(jsl);

    this._data_callback = false;

    this._peer_events = new WeakMap();
    this._peer_receivers = new WeakMap();
    this._server_events = {
      connection: socket => this._acceptPeer(socket),
      listening: () => {
        if(!this._closed && this._events_current()) this.active = true;
      },
      close: () => {
        this._retire();
        this._detachServerListeners();
      },
      error: error => {
        if(this._closed) return;
        const startup_failure = !this.active;
        if(startup_failure) this.close();
        if(!this._events_current()) return;
        this._onError(null, error, startup_failure);
      }
    };
    this.server = this.jsl.inter.env.net.createServer(this._server_events.connection);
    this._unregister_cleanup = this.jsl.addForCleanup(this, () => this.close());
    this.server.on('listening', this._server_events.listening);
    this.server.on('close', this._server_events.close);
    this.server.on('error', this._server_events.error);
    try {
      this.server.listen(this.port, this.host);
    } catch(error) {
      this.close();
      throw error;
    }
  }

  /**
   * Attaches callbacks to an accepted peer until the peer or listener closes.
   * @param {Object} socket Accepted native socket.
   * @returns {void}
   */
  _acceptPeer(socket) {
    if(this._closed || !this._events_current()) {
      socket.on('error', PRDC_JSLAB_NETWORKING_ENDPOINT._ignoreRetiredSocketError);
      socket.destroy();
      return;
    }
    let disconnected = false;
    const ownsSocket = () => !this._closed && this.sockets[socket.sid] === socket;
    const notifyDisconnect = () => {
      if(!disconnected) {
        disconnected = true;
        if(this._events_current()) this._onDisconnect(socket);
      }
    };
    const events = {
      data: data => {
        if(ownsSocket() && this._events_current()) this._onData(socket, data);
      },
      end: () => {
        if(ownsSocket()) notifyDisconnect();
      },
      close: () => {
        this._detachPeerListeners(socket);
        if(ownsSocket()) {
          delete this.sockets[socket.sid];
          notifyDisconnect();
        }
      },
      error: error => {
        if(ownsSocket() && this._events_current()) this._onError(socket, error);
      }
    };
    this._peer_receivers.set(socket, new PRDC_JSLAB_NETWORKING_RECEIVER(this.jsl,
      () => ownsSocket() && this._events_current(), socket, events.close));
    this._peer_events.set(socket, events);
    for(const [event, listener] of Object.entries(events)) socket.on(event, listener);
    this._onConnect(socket);
  }

  /**
   * Detaches the handlers installed on one accepted peer.
   * @param {Object} socket Accepted native socket.
   * @returns {void}
   */
  _detachPeerListeners(socket) {
    const events = this._peer_events.get(socket);
    if(!events) return;
    this._peer_events.delete(socket);
    this._peer_receivers.get(socket)?.close();
    this._peer_receivers.delete(socket);
    PRDC_JSLAB_NETWORKING_ENDPOINT.releaseSocketListeners(socket, events);
  }

  /**
   * Detaches listener callbacks after native shutdown begins.
   * @returns {void}
   */
  _detachServerListeners() {
    if(!this._server_events) return;
    PRDC_JSLAB_NETWORKING_ENDPOINT.releaseSocketListeners(this.server, this._server_events);
    this._server_events = null;
  }

  /**
   * Handles new client connections.
   * @param {Object} socket - The connected socket.
   * @returns {void}
   */
  _onConnect(socket) {
    this.sid += 1;
    this.sockets[this.sid] = socket;
    socket.sid = this.sid;

    if(this.jsl.inter.format.isFunction(this.onConnectCallback)) {
      PRDC_JSLAB_NETWORKING_ENDPOINT.invokeCallback(this.jsl,
        () => this._events_current() && this.sockets[socket.sid] === socket, this.onConnectCallback, this, [socket]);
    }
  }

  /**
   * Handles socket errors.
   * @param {Object|null} socket Socket that encountered an error, or null for the listener.
   * @param {Error} err - The error object.
   * @param {boolean} [startup_failure=false] Whether this error caused the listener to close.
   * @returns {void}
   */
  _onError(socket, err, startup_failure = false) {
    const isCurrent = () => this._events_current() &&
      (startup_failure || (!this._closed && (!socket || this.sockets[socket.sid] === socket)));
    if(this.jsl.inter.format.isFunction(this.onErrorCallback)) {
      PRDC_JSLAB_NETWORKING_ENDPOINT.invokeCallback(this.jsl,
        isCurrent, this.onErrorCallback, this, [socket, err]);
    } else if(!socket) {
      void PRDC_JSLAB_NETWORKING_ENDPOINT.reportCallbackError(this.jsl, isCurrent, err);
    }
  }

  /**
   * Handles incoming data from sockets.
   * @param {Object} socket - The socket that received data.
   * @param {Buffer|string} data - The received data.
   * @returns {void}
   */
  _onData(socket, data) {
    this._peer_receivers.get(socket)?.push(this.onDataCallback, this, [socket, data]);
  }

  /**
   * Handles socket disconnections.
   * @param {Object} socket - The socket that disconnected.
   * @returns {void}
   */
  _onDisconnect(socket) {
    if(this.jsl.inter.format.isFunction(this.onDisconnectCallback)) {
      PRDC_JSLAB_NETWORKING_ENDPOINT.invokeCallback(this.jsl,
        () => !this._closed && this._events_current(), this.onDisconnectCallback, this, [socket]);
    }
  }

  /**
   * Sets the callback function to handle incoming data events.
   * @param {Function} callback Receives a socket and data. Returned promises are awaited per socket.
   * @returns {void}
   */
  setOnData(callback) {
    if(this.jsl.inter.format.isFunction(callback)) {
      this.onDataCallback = callback;
    }
  }

  /**
   * Sets the callback function to handle error events.
   * @param {Function} callback Receives the socket and error. Listener failures receive a null socket.
   * @returns {void}
   */
  setOnError(callback) {
    if(this.jsl.inter.format.isFunction(callback)) {
      this.onErrorCallback = callback;
    }
  }

  /**
   * Sets the callback function to handle disconnection events.
   * @param {Function} callback - Function called when a socket disconnects.
   * @returns {void}
   */
  setOnDisconnect(callback) {
    if(this.jsl.inter.format.isFunction(callback)) {
      this.onDisconnectCallback = callback;
    }
  }

  /**
   * Writes data to a specific TCP connection.
   * @param {Object} socket - The socket to write data to.
   * @param {Buffer|string} data - The data to send over the TCP connection.
   * @param {...*} args - Optional encoding and completion callback.
   * @returns {boolean|undefined} Socket backpressure signal when active.
   */
  write(socket, data, ...args) {
    const callback = PRDC_JSLAB_NETWORKING_ENDPOINT.guardCompletion(this.jsl, args.at(-1));
    if(typeof callback === 'function') args[args.length - 1] = callback;
    if(this.active && this._events_current() && socket && this.sockets[socket.sid] === socket &&
        !socket.destroyed && !socket.writableEnded) {
      return socket.write(data, ...args);
    }
    if(typeof callback === 'function') {
      PRDC_JSLAB_NETWORKING_ENDPOINT.deferInactiveWrite(this.jsl, callback, 'TCP');
      return false;
    }
  }

  /**
   * Closes the TCP server and all active connections.
   * @returns {void}
   */
  close() {
    if(this._closed && !this._pending_close) return;
    if(!this._pending_close) {
      this._pending_close = { listener: true, sockets: new Set(Object.values(this.sockets)), running: false };
      this._retire();
      this.sockets = {};
    }
    const pending = this._pending_close;
    if(pending.running) return;
    pending.running = true;
    const errors = [];
    try {
      if(pending.listener) {
        try {
          this.server.close();
          pending.listener = false;
          this._detachServerListeners();
        } catch(error) {
          errors.push(error);
        }
      }
      for(const socket of pending.sockets) {
        try {
          try {
            this._detachPeerListeners(socket);
          } finally {
            socket.destroy();
          }
          pending.sockets.delete(socket);
        } catch(error) {
          if(socket.destroyed) pending.sockets.delete(socket);
          errors.push(error);
        }
      }
    } finally {
      pending.running = false;
      if(!pending.listener && !pending.sockets.size) {
        this._pending_close = null;
        this._unregister_cleanup();
      }
    }
    if(errors.length === 1) throw errors[0];
    if(errors.length > 1) throw new AggregateError(errors, errors.map(error => error.message).join('\n'));
  }

  /**
   * Stops callback delivery and releases the listener registration once.
   * @returns {void}
   */
  _retire() {
    if(this._closed) return;
    this._closed = true;
    this.active = false;
    if(!this._pending_close) this._unregister_cleanup();
  }
}

exports.PRDC_JSLAB_TCP_SERVER = PRDC_JSLAB_TCP_SERVER;
