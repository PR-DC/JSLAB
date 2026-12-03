/**
 * @file JSLAB library networking UDP submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_NETWORKING_ENDPOINT } = require('./networking-endpoint');
const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

/**
 * Manages the native socket and cleanup registration for a UDP endpoint.
 */
class PRDC_JSLAB_UDP_SOCKET {

  /**
   * Installs lifecycle handlers before binding or connecting.
   * @param {Object} endpoint UDP client or server.
   * @param {Function} start Starts the native socket using its connection state.
   * @returns {void}
   */
  static start(endpoint, start) {
    const socket = endpoint.jsl.inter.env.udp.createSocket('udp4');
    endpoint.com = socket;
    endpoint.active = false;
    endpoint._events_current = PRDC_JSLAB_NETWORKING_ENDPOINT.captureEventLifetime(endpoint.jsl);
    endpoint._unregister_cleanup = endpoint.jsl.addForCleanup(endpoint, () => endpoint.close());
    const state = { endpoint, socket, closed: false, events: {} };
    endpoint._socket_state = state;
    const lifecycle = {
      error: error => {
        if(state.endpoint) {
          this.reportError(state.endpoint, socket, error);
        } else if(!state.closed) {
          // A failed native bind can discard a close queued during startup.
          this.#closeSocket(socket);
        }
      },
      close: () => {
        state.closed = true;
        if(state.endpoint) this.#detach(state.endpoint, socket);
        PRDC_JSLAB_NETWORKING_ENDPOINT.releaseSocketListeners(socket, lifecycle);
      }
    };
    for(const [event, listener] of Object.entries(lifecycle)) socket.on(event, listener);
    try {
      start(state);
    } catch(error) {
      this.close(endpoint);
      throw error;
    }
  }

  /**
   * Reports socket errors and retires sockets that failed to start.
   * @param {Object} endpoint UDP client or server.
   * @param {Object} socket Socket that reported the failure.
   * @param {Error} error Native socket failure.
   * @returns {void}
   */
  static reportError(endpoint, socket, error) {
    if(endpoint.com !== socket) return;
    const state = endpoint._socket_state;
    const failed_start = !endpoint.active;
    if(failed_start) this.close(endpoint);
    if(!endpoint._events_current()) return;
    const isCurrent = () => endpoint._events_current() && (failed_start || endpoint.com === socket);
    const callback = endpoint.onErrorCallback;
    if(typeof callback === 'function') {
      const observers = state.error_observers ??= new WeakMap();
      let observe = observers.get(callback);
      if(!observe) {
        observe = PRDC_JSLAB_EXECUTION.createCallbackPromiseObserver(endpoint.jsl);
        observers.set(callback, observe);
      }
      PRDC_JSLAB_NETWORKING_ENDPOINT.invokeCallback(endpoint.jsl, isCurrent, callback, endpoint, [error], observe);
    } else {
      void PRDC_JSLAB_NETWORKING_ENDPOINT.reportCallbackError(endpoint.jsl, isCurrent, error);
    }
  }

  /**
   * Releases endpoint ownership only for its current socket.
   * @param {Object} endpoint UDP client or server.
   * @param {Object} socket Native socket being retired.
   * @returns {void}
   */
  static #detach(endpoint, socket) {
    if(endpoint.com !== socket) return;
    const state = endpoint._socket_state;
    endpoint.active = false;
    endpoint._retireData?.();
    state.endpoint = null;
    delete endpoint._socket_state;
    delete endpoint.com;
    endpoint._unregister_cleanup();
    PRDC_JSLAB_NETWORKING_ENDPOINT.releaseSocketListeners(socket, state.events);
  }

  /**
   * Closes an owned socket once, even if it was already closed directly.
   * @param {Object} endpoint UDP client or server.
   * @returns {void}
   */
  static close(endpoint) {
    const socket = endpoint.com;
    if(!socket) return;
    try {
      this.#detach(endpoint, socket);
    } finally {
      this.#closeSocket(socket);
    }
  }

  /**
   * Finishes a native close, allowing a prior caller to have closed the socket.
   * @param {Object} socket Socket being retired.
   * @returns {void}
   */
  static #closeSocket(socket) {
    try {
      socket.close();
    } catch(error) {
      if(error.code !== 'ERR_SOCKET_DGRAM_NOT_RUNNING') throw error;
    }
  }
}

/**
 * Class representing a UDP client for handling network communications.
 */
class PRDC_JSLAB_UDP {

  /**
   * Creates an instance of the UDP client.
   * @param {Object} jsl Reference to the main JSLAB object.
   * @param {string} host - The host IP address or hostname to connect to.
   * @param {number} port - The port number to connect to.
   */
  constructor(jsl, host, port) {
    this.jsl = jsl;
    this.host = host;
    this.port = port;
    PRDC_JSLAB_UDP_SOCKET.start(this, state => {
      state.events.connect = error => {
        const endpoint = state.endpoint;
        if(!endpoint) return;
        if(error) {
          PRDC_JSLAB_UDP_SOCKET.reportError(endpoint, state.socket, error);
        } else if(endpoint._events_current()) {
          endpoint.active = true;
        }
      };
      state.socket.connect(port, host, state.events.connect);
    });
  }

  /**
   * Sets a callback for asynchronous UDP socket errors.
   * @param {Function} callback Receives the native socket error.
   * @returns {void}
   */
  setOnError(callback) {
    if(typeof callback === 'function') this.onErrorCallback = callback;
  }

  /**
   * Sends data over the UDP connection if the client is active.
   * @param {Buffer|string} data - The data to send over the UDP connection.
   * @param {Function} [callback] Called when the datagram has been sent or fails.
   * @returns {void}
   */
  write(data, callback) {
    callback = PRDC_JSLAB_NETWORKING_ENDPOINT.guardCompletion(this.jsl, callback);
    if(this.active && this._events_current()) {
      try {
        this.com.send(data, callback);
        return;
      } catch(error) {
        // Native close can retire the handle before its close event reaches the endpoint.
        if(error.code !== 'ERR_SOCKET_DGRAM_NOT_RUNNING') throw error;
        PRDC_JSLAB_UDP_SOCKET.close(this);
      }
    }
    if(typeof callback === 'function') {
      PRDC_JSLAB_NETWORKING_ENDPOINT.deferInactiveWrite(this.jsl, callback, 'UDP');
    }
  }

  /**
   * Closes the UDP connection and cleans up resources.
   * @returns {void}
   */
  close() {
    PRDC_JSLAB_UDP_SOCKET.close(this);
  }
}

exports.PRDC_JSLAB_UDP = PRDC_JSLAB_UDP;

/**
 * Represents a UDP server that listens on a specific port.
 * @extends PRDC_JSLAB_NETWORKING_ENDPOINT
 */
class PRDC_JSLAB_UDP_SERVER extends PRDC_JSLAB_NETWORKING_ENDPOINT {

  /**
   * Initializes a UDP server that binds to the specified port and listens for incoming messages.
   * @param {Object} jsl Reference to the main JSLAB object.
   * @param {number} port - The port number on which the server will listen for incoming UDP packets.
   */
  constructor(jsl, port) {
    super(jsl);
    this.port = port;
    PRDC_JSLAB_UDP_SOCKET.start(this, state => {
      state.events.listening = () => {
        const endpoint = state.endpoint;
        if(endpoint?._events_current()) endpoint.active = true;
      };
      state.events.message = message => {
        const endpoint = state.endpoint;
        if(endpoint?._events_current()) endpoint._onData(message);
      };
      for(const [event, listener] of Object.entries(state.events)) state.socket.on(event, listener);
      state.socket.bind(port);
    });
  }

  /**
   * Sets a callback for asynchronous UDP socket errors.
   * @param {Function} callback Receives the native socket error.
   * @returns {void}
   */
  setOnError(callback) {
    if(typeof callback === 'function') this.onErrorCallback = callback;
  }

  /**
   * Reads a specified number of bytes from the buffer.
   * @param {number} [N=Infinity] - The maximum number of bytes to read. Reads all available bytes by default.
   * @returns {Array} An array containing the first N bytes of buffered data.
   */
  read(N = Infinity) {
    return this._readBufferedBytes(N);
  }

  /**
   * Returns the number of bytes available in the buffer.
   * @returns {number} The number of bytes currently stored in the buffer.
   */
  availableBytes() {
    return this._bufferedBytes();
  }

  /**
   * Closes the UDP server and releases any resources.
   * @returns {void}
   */
  close() {
    PRDC_JSLAB_UDP_SOCKET.close(this);
  }
}

exports.PRDC_JSLAB_UDP_SERVER = PRDC_JSLAB_UDP_SERVER;
