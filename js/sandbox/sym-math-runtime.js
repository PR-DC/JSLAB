/**
 * @file JSLAB symbolic runtime initialization lifetime
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Shares expensive engine initialization while retiring activation requests on cleanup.
 */
class PRDC_JSLAB_SYMBOLIC_MATH_RUNTIME {

  /**
   * Creates the runtime loader for one symbolic backend.
   * @param {Object} jsl Owning workspace.
   * @param {Function} initialize Starts loading the engine and its packages.
   */
  constructor(jsl, initialize) {
    this.jsl = jsl;
    this.initialize = initialize;
    this.lifetime = new AbortController();
  }

  /**
   * Activates the shared engine if the request still belongs to a live workspace.
   * @param {Function} activate Receives the ready engine.
   * @returns {Promise<void>} Completion or cancellation of activation.
   */
  load(activate) {
    const local = this.lifetime.signal;
    const workspace = this.jsl.inter.execution?.signal();
    const signal = workspace ? AbortSignal.any([local, workspace]) : local;
    const NativePromise = this.jsl._Promise || Promise;
    if(signal.aborted) return NativePromise.resolve();
    if(this.pending) return this.pending.promise;
    const request = this.pending = {};
    request.promise = new NativePromise((resolve, reject) => {
      const release = () => {
        signal.removeEventListener('abort', abort);
        this.pending = null;
      };
      const abort = () => { release(); resolve(); };
      signal.addEventListener('abort', abort, { once: true });
      request.activate = engine => {
        release();
        try {
          activate(engine);
          resolve();
        } catch(error) {
          reject(error);
        }
      };
      request.fail = error => { release(); reject(error); };
    });
    if(this.engine) {
      request.activate(this.engine);
    } else if(!this.initializing) {
      this.initializing = true;
      void NativePromise.resolve().then(this.initialize).then(engine => {
        this.engine = engine;
        this.initializing = false;
        this.pending?.activate(engine);
      }, error => {
        this.initializing = false;
        this.pending?.fail(error);
      });
    }
    return request.promise;
  }

  /**
   * Cancels pending activation and lets a future request reuse the initialized engine.
   * @returns {void}
   */
  clear() {
    const previous = this.lifetime;
    this.lifetime = new AbortController();
    previous.abort();
  }
}

exports.PRDC_JSLAB_SYMBOLIC_MATH_RUNTIME = PRDC_JSLAB_SYMBOLIC_MATH_RUNTIME;
