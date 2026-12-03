/**
 * @file JSLAB library device gamepad submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

/**
 * Class for gamepad.
 */
class PRDC_JSLAB_DEVICE_GAMEPAD {

  /**
   * Initializes the gamepad device instance.
   * @param {Object} jsl - Reference to the main JSLAB object.
   * @param {string} id - Unique identifier for the gamepad.
   * @param {number} [dt=10] - Data reading interval in milliseconds.
   */
  constructor(jsl, id, dt = 10) {
    var obj = this;
    this.jsl = jsl;
    this._generation = jsl.inter.execution?.generation;
    this.id = id;
    this.active = false;
    this.data;

    this.read_gamepad_loop = undefined;
    this._poll_token = undefined;
    this._connection_revision = 0;
    this.read_gamepad_dt = dt;

    this._checkGamepadFun = function() {
      obj._checkGamepad();
    };
    this._release_gamepad_listener = this.jsl.inter.env.onGamepadConnection?.(obj._checkGamepadFun);
    if(!this._release_gamepad_listener) this.jsl.context.addEventListener("gamepadconnected", obj._checkGamepadFun);

    try {
      this._unregister_cleanup = this.jsl.addForCleanup(this, function() {
        obj.close();
      });
      this._checkGamepad();
    } catch(error) {
      try {
        this.close();
      } catch(cleanup_error) {
        throw new AggregateError([error, cleanup_error], 'Gamepad initialization and cleanup failed.');
      }
      throw error;
    }
  }

  /**
   * Checks whether this device can still deliver events to its workspace.
   * @returns {boolean} Whether the gamepad is current and open.
   */
  _isCurrent() {
    return !this._closed && this._generation === this.jsl.inter.execution?.generation;
  }

  /**
   * Checks if the gamepad is connected and updates its state.
   * @returns {void}
   */
  _checkGamepad() {
    if(!this._isCurrent() || this.active) {
      return;
    }
    var gamepad = this._getGamepad();
    if(gamepad && gamepad.connected) {
      this.data = gamepad;
      this._onConnect();
    }
  }


  /**
   * Retrieves the gamepad object if available.
   * @returns {Gamepad|boolean} The gamepad object if found, otherwise false.
   */
  _getGamepad() {
    const env = this.jsl.inter.env;
    if(env._getGamepad) return env._getGamepad(this.id);
    var gamepads = env.navigator.getGamepads();
    for(let i = 0; i < gamepads.length; i++) {
      var gamepad = gamepads[i];
      if(gamepad != null) {
        if(gamepad.connected !== false && gamepad.id == this.id) {
          return gamepad.toJSON?.() ?? gamepad;
        }
      }
    }
    return false;
  }

  /**
   * Handles gamepad connection events.
   * @returns {void}
   */
  _onConnect() {
    if(!this._isCurrent()) return;
    var obj = this;

    // Read loop
    this.detect_gamepad_loop = this.jsl.inter.clearIntervalIf(this.detect_gamepad_loop);
    this.active = true;
    this._stopPolling();
    const token = this._poll_token = new AbortController();
    const interval = Math.min(this.read_gamepad_dt, 0x7fffffff);
    this.read_gamepad_loop = (this.jsl.inter.setInterval || setInterval)(function() {
      if(obj._poll_token !== token || !obj._isCurrent()) return;
      let gamepad;
      try {
        gamepad = obj._getGamepad();
      } catch(error) {
        if(obj._poll_token === token && obj._isCurrent()) {
          void obj._reportCallbackError(error);
          obj._onDisconnect(false);
        }
        return;
      }
      if(obj._poll_token !== token || !obj._isCurrent()) return;
      if(gamepad?.connected) {
        obj._onData(gamepad);
      } else {
        obj._onDisconnect();
      }
    }, interval);

    this._notifyLifecycle(this.onConnectCallback);
  }

  /**
   * Invalidates the current poll before canceling its timer.
   * @returns {void}
   */
  _stopPolling() {
    this._connection_revision++;
    const token = this._poll_token;
    this._poll_token = undefined;
    this._pending_data = undefined;
    this._delivering_data = false;
    token?.abort();
    this.read_gamepad_loop = this.jsl.inter.clearIntervalIf(this.read_gamepad_loop);
  }

  /**
   * Handles gamepad disconnection events.
   * @param {boolean} [recheck=true] Whether the device can be read again immediately.
   * @returns {void}
   */
  _onDisconnect(recheck = true) {
    if(!this._isCurrent()) return;
    this._stopPolling();
    this.active = false;
    this._notifyLifecycle(this.onDisconnectCallback);
    if(recheck) this._checkGamepad();
  }

  /**
   * Delivers a connection event and reports failures while its owner is current.
   * @param {Function} [callback] User connection or disconnection handler.
   * @returns {void}
   */
  _notifyLifecycle(callback) {
    if(!this.jsl.inter.format.isFunction(callback)) return;
    const revision = this._connection_revision;
    const isCurrent = () => this._isCurrent() && this._connection_revision === revision;
    const report = error => {
      if(isCurrent()) return this._reportCallbackError(error);
    };
    const sample = () => {
      if(isCurrent() && this.jsl.ready && !this.jsl.no_stats) {
        this.jsl._scheduleActivityWorkspaceRefresh();
      }
    };
    try {
      const result = callback.call(this);
      void PRDC_JSLAB_EXECUTION.callbackCompletion(result, this.jsl._Promise || Promise)?.then(sample, error => {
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
   * Reports a failure from the currently owned device callback.
   * @param {*} error Callback failure.
   * @returns {Promise<void>} Completion of error reporting.
   */
  async _reportCallbackError(error) {
    try {
      await this.jsl.inter.eval?.reportAsyncError(error);
    } catch(report_error) {
      console.error(report_error);
    }
  }

  /**
   * Handles incoming gamepad data.
   * @param {Gamepad} gamepad - The connected gamepad object.
   * @returns {void}
   */
  _onData(gamepad) {
    if(!this._isCurrent()) return;
    this.data = gamepad;
    if(this.jsl.inter.format.isFunction(this.onDataCallback)) {
      this._pending_data = gamepad;
      if(!this._delivering_data) this._deliverData();
    }
  }

  /**
   * Delivers the newest sample, allowing only one asynchronous data callback at a time.
   * @returns {void}
   */
  _deliverData() {
    while(this._pending_data !== undefined && this._isCurrent()) {
      const gamepad = this._pending_data;
      const token = this._poll_token;
      this._pending_data = undefined;
      this._delivering_data = true;
      let task;
      try {
        const result = this.onDataCallback(gamepad);
        task = PRDC_JSLAB_EXECUTION.callbackCompletion(result, this.jsl._Promise || Promise);
      } catch(error) {
        task = (this.jsl._Promise || Promise).reject(error);
      }
      if(task) {
        void this._finishData(task, token);
        return;
      }
      if(this._poll_token !== token || !this._isCurrent()) return;
      this._delivering_data = false;
    }
    this._pending_data = undefined;
  }

  /**
   * Releases a completed delivery and reports failures while its poll is current.
   * @param {Promise} task Data callback completion.
   * @param {AbortController|undefined} token Poll that initiated delivery.
   * @returns {Promise<void>} Completion of the current delivery.
   */
  async _finishData(task, token) {
    const NativePromise = this.jsl._Promise || Promise;
    const wait = value => PRDC_JSLAB_EXECUTION.waitForOperation(value, token?.signal, NativePromise);
    try {
      await wait(task);
    } catch(error) {
      if(this._isCurrent() && this._poll_token === token) {
        await wait(this._reportCallbackError(error));
      }
    } finally {
      if(this._poll_token === token && this._isCurrent()) {
        if(this.jsl.ready && !this.jsl.no_stats) this.jsl._scheduleActivityWorkspaceRefresh();
        this._delivering_data = false;
        this._deliverData();
      }
    }
  }

  /**
   * Sets the callback function to handle incoming gamepad data.
   * @param {Function} callback Receives gamepad data. While a returned promise is pending, only the latest sample is kept.
   * @returns {void}
   */
  setOnData(callback) {
    if(this.jsl.inter.format.isFunction(callback)) {
      this.onDataCallback = callback;
    }
  }

  /**
   * Sets the callback function for gamepad connection events.
   * @param {Function} callback - Function to execute on connection.
   * @returns {void}
   */
  setOnConnect(callback) {
    if(this.jsl.inter.format.isFunction(callback)) {
      this.onConnectCallback = callback;
      if(this.active && this._isCurrent()) {
        this._notifyLifecycle(callback);
      }
    }
  }

  /**
   * Sets the callback function for gamepad disconnection events.
   * @param {Function} callback - Function to execute on disconnection.
   * @returns {void}
   */
  setOnDisconnect(callback) {
    if(this.jsl.inter.format.isFunction(callback)) {
      this.onDisconnectCallback = callback;
    }
  }

  /**
   * Cleans up the gamepad instance and stops data reading.
   * @returns {void}
   */
  close() {
    if(this._closed) {
      return;
    }
    this._closed = true;
    this.active = false;
    const errors = [];
    const releases = [
      () => this._stopPolling(),
      () => {
        if(this._release_gamepad_listener) this._release_gamepad_listener();
        else this.jsl.context.removeEventListener('gamepadconnected', this._checkGamepadFun);
      },
      () => this._unregister_cleanup?.()
    ];
    for(const release of releases) {
      try {
        release();
      } catch(error) {
        errors.push(error);
      }
    }
    if(errors.length === 1) throw errors[0];
    if(errors.length > 1) throw new AggregateError(errors, 'Gamepad cleanup failed.');
  }
}

exports.PRDC_JSLAB_DEVICE_GAMEPAD = PRDC_JSLAB_DEVICE_GAMEPAD;
