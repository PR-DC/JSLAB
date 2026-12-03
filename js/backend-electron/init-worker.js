/**
 * @file Init worker
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 * @version 0.0.1
 */
"use strict";

const worker_scope = globalThis;
const native_close = worker_scope.close.bind(worker_scope);
const post_message = worker_scope.postMessage.bind(worker_scope);
let closing = false;
worker_scope.fs = require('fs');
worker_scope.path = require('path');

Object.assign(worker_scope, {

  /**
   * Notifies the owning sandbox before the native worker stops.
   * @returns {void}
   */
  close() {
    if(closing) return;
    closing = true;
    try {
      post_message({ type: '__JSLAB_MODULE_WORKER_CLOSED__' });
    } finally {
      native_close();
    }
  }
});

// Global variables
worker_scope.win = self;
const { PRDC_JSLAB_EXECUTION } = require('../sandbox/jslab-execution');
PRDC_JSLAB_EXECUTION.initializeModuleWorker(worker_scope, require, self);
