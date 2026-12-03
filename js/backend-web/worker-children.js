/**
 * @file Browser child-worker ownership and scientific task proxy
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for web worker children operations.
 */
class PRDC_JSLAB_WEB_WORKER_CHILDREN_HELPER {

  /**
   * Closes transferred ports whose destination can no longer receive them.
   * @param {Array<Transferable>} [transfer] Objects held by the current transport.
   * @returns {void}
   */
  static releaseMessagePorts(transfer = []) {
    if(!Array.isArray(transfer)) return;
    for(const item of transfer) {
      if(item instanceof MessagePort) {
        // A failed close must not keep the other transfers or their worker alive.
        try { item.close(); } catch {}
      }
    }
  }

  /**
   * Creates Worker-compatible endpoints whose actual runtimes are owned by the UI host.
   * @param {*} getRuntime
   * @param {*} files
   * @param {*} send
   * @returns {*}
   */
  static createWorkerClass(getRuntime, files, send) {
    const endpoints = new Map();
    let sequence = 0;

    /**
     * Class for child worker.
     */
    class PRDC_JSLAB_CHILD_WORKER extends EventTarget {

      /**
       * Initializes the child worker instance.
       * @param {string} url Url.
       * @param {Object} [options] Options.
       */
      constructor(url, options = {}) {
        super();
        this.id = 'child-' + (++sequence);
        this.name = options.name || this.id;
        this.queue = [];
        this.ready = false;
        this.closed = false;
        this.source_request = new AbortController();
        endpoints.set(this.id, this);
        const request = String(url);
        const path = request.startsWith('/workspace/') ? request : '/workspace/' + request.replace(/^\.\//, '');
        const workspace_source = files.has(path);
        const source = workspace_source ? Promise.resolve(files.get(path)) : fetch(request, { signal: this.source_request.signal }).then(response => {
          if(!response.ok) {
            throw Error('Could not load worker source: ' + request);
          }
          return response.text();
        });
        source.then(code => {
          if(this.closed) {
            return;
          }
          send({ type: 'target-create', id: this.id, source: String(code), path: workspace_source ? path : request,
            name: this.name, files: Object.fromEntries(files), cwd: getRuntime()?.current_path || '/workspace/' });
        }).catch(error => this._event('error', { message: error.message, fatal: true })).finally(() => {
          this.source_request = null;
        });
      }

      /**
       * Sends a message to the endpoint.
       * @param {*} data Data.
       * @param {*} [transfer] Transfer.
       * @returns {void}
       */
      postMessage(data, transfer = []) {
        if(this.closed) {
          throw Error('Child worker has been terminated.');
        }
        if(!Array.isArray(transfer)) transfer = transfer?.transfer || [];
        if(!this.ready) {
          const queued = structuredClone({ data, transfer }, { transfer });
          if(this.closed) {
            PRDC_JSLAB_WEB_WORKER_CHILDREN_HELPER.releaseMessagePorts(queued.transfer);
            return;
          }
          this.queue.push(queued);
          return;
        }
        send({ type: 'target-post', id: this.id, data, transfer }, transfer);
      }

      /**
       * Terminates.
       * @returns {void}
       */
      terminate() {
        if(this.closed) {
          return;
        }
        this._retire();
        send({ type: 'target-terminate', id: this.id });
      }

      /**
       * Releases source loading and owned transfers before retiring this endpoint.
       * @returns {void}
       */
      _retire() {
        this.closed = true;
        this.source_request?.abort();
        endpoints.delete(this.id);
        for(const { transfer } of this.queue.splice(0)) {
          PRDC_JSLAB_WEB_WORKER_CHILDREN_HELPER.releaseMessagePorts(transfer);
        }
      }

      /**
       * Dispatches an event for.
       * @param {*} type Type.
       * @param {*} payload Payload.
       * @param {Array<MessagePort>} [ports] Ports owned by the receiving worker.
       * @returns {void}
       */
      _event(type, payload, ports = []) {
        if(this.closed) {
          PRDC_JSLAB_WEB_WORKER_CHILDREN_HELPER.releaseMessagePorts(ports);
          return;
        }
        if(type === 'ready') {
          this.ready = true;
          let sent = 0;
          try {
            for(; sent < this.queue.length; sent++) {
              const { data, transfer } = this.queue[sent];
              this.postMessage(data, transfer);
            }
            this.queue.length = 0;
          } catch(error) {
            this.queue.splice(0, sent);
            try {
              this._event('error', { message: error.message, fatal: true });
            } finally {
              send({ type: 'target-terminate', id: this.id });
            }
          }
          return;
        }
        if(type === 'close' || (type === 'error' && payload.fatal)) {
          this._retire();
        }
        const event = type === 'close' ? new Event('close') :
          type === 'message' ? new MessageEvent('message', { data: payload, ports,
            cancelable: payload?.type === '__JSLAB_MODULE_WORKER_READY__' }) :
          new ErrorEvent('error', { message: payload.message || String(payload), filename: payload.location?.path || '',
            lineno: payload.location?.line || 0, colno: payload.location?.column || 0,
            error: Object.assign(Error(payload.message || String(payload)), { jslab_error_details: payload }) });
        if(this.dispatchEvent(event) && typeof this['on' + type] === 'function') {
          this['on' + type](event);
        }
      }
    }
    PRDC_JSLAB_CHILD_WORKER.deliver = (message, ports) => {
      const endpoint = endpoints.get(message.id);
      if(endpoint) endpoint._event(message.event, message.data, ports);
      else PRDC_JSLAB_WEB_WORKER_CHILDREN_HELPER.releaseMessagePorts(ports);
    };
    return PRDC_JSLAB_CHILD_WORKER;
  }
}


exports.createWorkerClass = PRDC_JSLAB_WEB_WORKER_CHILDREN_HELPER.createWorkerClass;
exports.releaseMessagePorts = PRDC_JSLAB_WEB_WORKER_CHILDREN_HELPER.releaseMessagePorts;
