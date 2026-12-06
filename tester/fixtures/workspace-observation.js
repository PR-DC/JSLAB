/**
 * @file Observes calls to real operations in an isolated GUI workspace
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');

/** Holds selected directory requests until their real filesystem reads can be released. */
async function installDirectoryReadGate({ main }, restore) {
  const key = 'jslab-directory-read-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  await main.evaluate(key => {
    const { fs, pathEqual } = win_main.platform;
    const readdir = fs.readdir;
    const requests = new Map();
    globalThis[key] = {
      requests,
      restore() {
        fs.readdir = readdir;
        for(const request of requests.values()) request.release?.();
        delete globalThis[key];
      }
    };
    fs.readdir = function(filename, options, callback) {
      const pending = [...requests.values()].find(request => !request.started && pathEqual(request.filename, filename));
      if(!pending) return readdir.call(this, filename, options, callback);
      pending.started = true;
      pending.release = () => {
        delete pending.release;
        return readdir.call(this, filename, options, (error, entries) => {
          callback(error, entries);
          pending.result = { error: error?.code || error?.message || null, names: (entries || []).map(entry => entry.name) };
        });
      };
    };
  }, key);
  return {
    hold: (name, filename) => main.evaluate((key, name, filename) => {
      globalThis[key].requests.set(name, { filename });
    }, key, name, filename),
    wait: name => main.waitFor((key, name) => globalThis[key].requests.get(name)?.started,
      'the directory listing starts for ' + name, 5000, key, name),
    async release(name) {
      await main.evaluate((key, name) => { globalThis[key].requests.get(name).release(); }, key, name);
      return main.waitFor((key, name) => globalThis[key].requests.get(name)?.result,
        'the real directory read finishes for ' + name, 5000, key, name);
    }
  };
}

exports.installDirectoryReadGate = installDirectoryReadGate;

/**
 * Observes real Command Window requests and can delay delivery of one real reply.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers transport cleanup.
 * @returns {Promise<Object>} Console request controls.
 */
async function installConsoleReplyGate({ main }, restore) {
  const key = 'jslab-console-replies-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  await main.evaluate(key => {
    const host = win_main.platform.host;
    const invoke = host.invoke;
    const previous = Object.getOwnPropertyDescriptor(host, 'invoke');
    const watched = new Set(['get-console-preview', 'get-console-properties', 'evaluate_debug_expression', 'inspect_debug_object']);
    const state = globalThis[key] = {
      requests: [],
      restore() {
        if(previous) Object.defineProperty(host, 'invoke', previous);
        else delete host.invoke;
        state.hold?.release();
        delete globalThis[key];
      }
    };
    Object.defineProperty(host, 'invoke', { configurable: true, writable: true, async value(channel, request, ...args) {
      const method = channel === 'JSLAB_DEBUGGER' ? request : channel;
      if(!watched.has(method)) return invoke.call(this, channel, request, ...args);
      const details = channel === 'JSLAB_DEBUGGER' ? args[0] : request;
      const target = typeof details === 'string' ? details : details?.object_id ?? details?.expression;
      state.requests.push({ channel: method, target });
      const hold = state.hold;
      const active = hold && !hold.matched && method === hold.channel && target === hold.target;
      if(active) hold.matched = true;
      const result = await invoke.call(this, channel, request, ...args);
      if(active) {
        hold.reply = result;
        await hold.pending;
      }
      return result;
    } });
  }, key);
  return {
    hold: (channel, target) => main.evaluate((key, channel, target) => {
      const state = globalThis[key];
      state.hold?.release();
      const hold = { channel, target };
      hold.pending = new Promise(resolve => { hold.release = resolve; });
      state.hold = hold;
    }, key, channel, target),
    wait: () => main.waitFor(key => globalThis[key].hold?.reply, 'the real console reply is waiting for delivery', 10000, key),
    release: () => main.evaluate(key => {
      const state = globalThis[key];
      state.hold?.release();
      delete state.hold;
    }, key),
    requests: channel => main.evaluate((key, channel) => globalThis[key].requests
      .filter(request => request.channel === channel).map(request => request.target), key, channel)
  };
}

exports.installConsoleReplyGate = installConsoleReplyGate;

/** Holds requests before real Electron sandbox delivery and observes their native listener ownership. */
function installNativeConsoleRequestsHost(ipcMain, application) {
  let gate;
  ipcMain.handle('JSLAB_GUI_TEST_NATIVE_CONSOLE', (event, action, value) => {
    const app = application();
    const sender = event.sender;
    if(sender !== app.win_main.webContents || event.senderFrame !== sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    const contents = app._liveContents(app.win_sandbox);
    const counts = owner => ['destroyed', 'render-process-gone'].map(name => owner.listenerCount(name));
    if(action === 'state') {
      return { sandbox: contents?.id, listeners: { main: counts(sender), sandbox: contents && counts(contents) },
        resultListeners: ipcMain.listenerCount('JSLAB_CONSOLE_RESULT'),
        waiting: [...(gate?.requests.keys() || [])] };
    }
    if(action === 'stop') {
      gate?.restore();
      gate = undefined;
      return;
    }
    if(action === 'release') {
      const request = gate.requests.get(value);
      if(!request) throw Error('No held native console request for ' + value);
      gate.requests.delete(value);
      return request.deliver();
    }
    if(action === 'request-id') {
      return gate.requests.get(value)?.id;
    }
    if(action !== 'start' || !contents || gate) throw Error('Cannot start the native console test gate.');
    const descriptor = Object.getOwnPropertyDescriptor(contents, 'send');
    const send = contents.send;
    const requests = new Map();
    gate = {
      requests,
      restore() {
        requests.clear();
        if(contents.isDestroyed()) return;
        if(descriptor) Object.defineProperty(contents, 'send', descriptor);
        else delete contents.send;
      }
    };
    contents.send = function(channel, command, payload, ...args) {
      const input = command === 'get-console-preview' ? payload?.expression :
        command === 'is-console-expression-complete' ? payload?.code : undefined;
      if(channel === 'SandboxWindow' && input?.startsWith(value)) {
        requests.set(input, { id: payload.request_id,
          deliver: () => send.call(this, channel, command, payload, ...args) });
        return;
      }
      return send.call(this, channel, command, payload, ...args);
    };
  });
}

/** Drives the native request gate from the visible Command Window renderer. */
function installNativeConsoleRequests({ main }, restore) {
  const key = 'jslab-native-console-requests-' + randomUUID();
  const control = (action, value) => main.evaluate((action, value) =>
    require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_CONSOLE', action, value), action, value);
  restore(() => control('stop'));
  restore(() => main.evaluate(key => { delete globalThis[key]; }, key));
  return { start: prefix => control('start', prefix), state: () => control('state'),
    release: expression => control('release', expression),
    replyFromCommandWindow: async expression => {
      const id = await control('request-id', expression);
      if(!Number.isInteger(id)) throw Error('No held native console request for ' + expression);
      await main.evaluate(id => require('electron').ipcRenderer.send('JSLAB_CONSOLE_RESULT', id,
        { success: true, value: null }), id);
      await control('state');
    },
    request: (expressions, channel = 'get-console-preview') => main.evaluate((key, expressions, channel) => {
      const results = globalThis[key] ??= new Map();
      for(const expression of expressions) {
        const start = performance.now();
        const result = win_main.platform.host.invoke(channel, expression).then(value => ({
          value, elapsed: performance.now() - start
        }));
        results.set(expression, result);
      }
    }, key, expressions, channel),
    requestFromWindow: (surface, expression) => surface.evaluate(expression => {
      void require('electron').ipcRenderer.invoke('get-console-preview', expression);
    }, expression),
    results: expressions => main.evaluate((key, expressions) =>
      Promise.all(expressions.map(expression => globalThis[key].get(expression))), key, expressions) };
}

exports.installNativeConsoleRequestsHost = installNativeConsoleRequestsHost;
exports.installNativeConsoleRequests = installNativeConsoleRequests;

/** Observes real Command Window rendering and controls completion of one math batch. */
async function installConsoleOutputObservation({ main }, restore) {
  const key = 'jslab-console-output-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  await main.evaluate(key => {
    const command = win_main.command_window;
    const buffer = command.message_buffer;
    const scroll = buffer.scrollToBottom;
    const filter = command.applyConsoleFilter;
    const frames = new Map();
    const record = operation => {
      const frame = document.timeline.currentTime;
      if(!frames.has(frame)) frames.set(frame, { scroll: 0, filter: 0 });
      frames.get(frame)[operation]++;
    };
    const filterDescriptor = Object.getOwnPropertyDescriptor(command, 'applyConsoleFilter');
    const scrollDescriptor = Object.getOwnPropertyDescriptor(buffer, 'scrollToBottom');
    globalThis[key] = {
      frames,
      restore() {
        this.rowObserver?.disconnect();
        this.insertionObserver?.disconnect();
        this.math?.restore();
        this.workspace?.restore();
        if(filterDescriptor) Object.defineProperty(command, 'applyConsoleFilter', filterDescriptor);
        else delete command.applyConsoleFilter;
        if(scrollDescriptor) Object.defineProperty(buffer, 'scrollToBottom', scrollDescriptor);
        else delete buffer.scrollToBottom;
        delete globalThis[key];
      }
    };
    buffer.scrollToBottom = function(...args) {
      if(!args[0]) record('scroll');
      return scroll.apply(this, args);
    };
    command.applyConsoleFilter = function(...args) {
      if(args[0] === false && args[1] === false) record('filter');
      return filter.apply(this, args);
    };
  }, key);
  return {
    reset: () => main.evaluate(key => new Promise(resolve => requestAnimationFrame(() => {
      globalThis[key].frames.clear();
      resolve();
    })), key),
    read: () => main.evaluate(key => new Promise(resolve => requestAnimationFrame(() =>
      resolve([...globalThis[key].frames.values()]))), key),
    watchRows: selectors => main.evaluate((key, selectors) => {
      const state = globalThis[key];
      state.rowObserver?.disconnect();
      state.rowMutations = 0;
      state.rowObserver = new MutationObserver(records => { state.rowMutations += records.length; });
      state.rows = selectors.map(selector => document.querySelector(selector));
      for(const row of state.rows) {
        state.rowObserver.observe(row, { attributes: true, attributeFilter: ['class', 'style'] });
      }
    }, key, selectors),
    sameRows: selectors => main.evaluate((key, selectors) => selectors.every((selector, index) =>
      document.querySelector(selector) === globalThis[key].rows[index]), key, selectors),
    rowMutations: () => main.evaluate(key => new Promise(resolve => requestAnimationFrame(() => {
      const { rowMutations, rowObserver } = globalThis[key];
      resolve(rowMutations + rowObserver.takeRecords().length);
    })), key),
    watchInsertions: (container, selector) => main.evaluate((key, container, selector) => {
      const state = globalThis[key];
      state.insertionObserver?.disconnect();
      state.insertions = new Set();
      state.recordInsertions = records => {
        for(const record of records) {
          for(const node of record.addedNodes) {
            if(node.nodeType !== Node.ELEMENT_NODE) continue;
            if(node.matches(selector)) state.insertions.add(node);
            for(const child of node.querySelectorAll(selector)) state.insertions.add(child);
          }
        }
      };
      state.insertionObserver = new MutationObserver(state.recordInsertions);
      state.insertionObserver.observe(document.querySelector(container), { childList: true, subtree: true });
    }, key, container, selector),
    countInsertions: () => main.evaluate(key => {
      const state = globalThis[key];
      state.recordInsertions(state.insertionObserver.takeRecords());
      return state.insertions.size;
    }, key),
    holdNextMathBatch: () => main.evaluate(key => {
      const { platform } = win_main;
      const descriptor = Object.getOwnPropertyDescriptor(platform, 'typesetMath');
      const typeset = platform.typesetMath;
      const gate = Promise.withResolvers();
      const math = globalThis[key].math = {
        batches: [],
        release: gate.resolve,
        restore() {
          gate.resolve();
          if(descriptor) Object.defineProperty(platform, 'typesetMath', descriptor);
          else delete platform.typesetMath;
        }
      };
      platform.typesetMath = async function(elements) {
        const first = math.batches.length === 0;
        math.batches.push(elements.map(element => element.textContent));
        await typeset.call(this, elements);
        if(first) {
          math.waiting = true;
          await gate.promise;
        }
      };
    }, key),
    waitForMathBatch: () => main.waitFor(key => globalThis[key].math?.waiting,
      'the first MathJax batch renders and waits for completion', 25000, key),
    mathBatches: () => main.evaluate(key => globalThis[key].math.batches, key),
    releaseMathBatch: () => main.evaluate(key => globalThis[key].math?.release(), key),
    watchWorkspaceUpdates: () => main.evaluate(key => {
      const { workspace } = win_main;
      const descriptor = Object.getOwnPropertyDescriptor(workspace, 'updateWorkspace');
      const update = workspace.updateWorkspace;
      const state = globalThis[key].workspace = {
        updates: 0,
        restore() {
          if(descriptor) Object.defineProperty(workspace, 'updateWorkspace', descriptor);
          else delete workspace.updateWorkspace;
        }
      };
      workspace.updateWorkspace = function(...args) {
        state.updates++;
        return update.apply(this, args);
      };
    }, key),
    workspaceUpdates: () => main.evaluate(key => globalThis[key].workspace.updates, key)
  };
}

exports.installConsoleOutputObservation = installConsoleOutputObservation;

/** Holds the completion of one real Web evaluation across an Editor sandbox reset. */
async function installRetiredEvaluationGate({ main }, restore) {
  const key = 'jslab-retired-evaluation-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    holdNext: () => main.evaluate(key => {
      const { runtime, worker_debugger: client } = jslab_web;
      const execute = runtime._executeCode;
      const evaluate = client.evaluate;
      const gate = Promise.withResolvers();
      const state = globalThis[key] = {
        release: gate.resolve,
        restore() {
          delete client.evaluate;
          delete runtime._executeCode;
          gate.resolve();
          delete globalThis[key];
        }
      };
      client.evaluate = async function(...args) {
        delete client.evaluate;
        try {
          return await evaluate.apply(this, args);
        } finally {
          state.retired = client.state === 'closed';
          state.received = true;
          await gate.promise;
        }
      };
      runtime._executeCode = async function(...args) {
        delete runtime._executeCode;
        try {
          return await execute.apply(this, args);
        } finally {
          state.delivered = true;
        }
      };
    }, key),
    waitForReply: () => main.waitFor(key => globalThis[key].received,
      'the retired worker evaluation produced its real reply', 10000, key),
    unblock: () => main.evaluate(key => globalThis[key]?.release(), key),
    async release() {
      const retired = await main.evaluate(key => {
        const state = globalThis[key];
        state.release();
        return state.retired;
      }, key);
      await main.waitFor(key => globalThis[key].delivered, 'the old evaluation returns to the host', 10000, key);
      return retired;
    }
  };
}

exports.installRetiredEvaluationGate = installRetiredEvaluationGate;

/** Observes replies from the live Web worker and can replay a previously completed evaluation. */
function installBrowserEvaluationObservation({ main }, restore) {
  const key = 'jslab-browser-evaluation-observation-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    start: () => main.evaluate(key => {
      const client = jslab_web.worker_debugger;
      const { worker } = client;
      const receive = event => {
        if(!event.isTrusted) return;
        if(event.data?.type === 'evaluated') state.replies.push(event.data);
        if(event.data?.type === 'workspace') state.notifications.push(event.data.workspace);
      };
      const state = globalThis[key] = {
        client, worker, replies: [], notifications: [],
        restore() {
          worker.removeEventListener('message', receive);
          delete globalThis[key];
        }
      };
      worker.addEventListener('message', receive);
    }, key),
    waitForReplies: count => main.waitFor((key, count) => globalThis[key].replies.length >= count,
      'the Web worker sends its real evaluation replies', 10000, key, count),
    replay: index => main.evaluate((key, index) => {
      const { worker, replies } = globalThis[key];
      worker.dispatchEvent(new MessageEvent('message', { data: structuredClone(replies[index]) }));
    }, key, index),
    snapshot: name => main.evaluate((key, name) => {
      const { client, replies, notifications } = globalThis[key];
      const type = rows => rows?.find(row => row[0] === name)?.[1] ?? null;
      return {
        state: client.state,
        ids: [...client.pending.keys()],
        revision: client.workspace_revision,
        replies: replies.map(reply => ({ id: reply.id, usesNotification: reply.workspace_current === true,
          ownsRows: Object.hasOwn(reply.result, 'workspace') })),
        notifications: notifications.map(type),
        type: type(client.workspace),
        lastType: type(client.last_result?.workspace),
        lastSuccess: client.last_result?.success,
        reusedRows: client.last_result?.workspace === client.workspace
      };
    }, key, name)
  };
}

exports.installBrowserEvaluationObservation = installBrowserEvaluationObservation;

/** Delays one real request from the Web workspace until the scenario can release it. */
function installBrowserRequestGate({ main }, restore) {
  const key = 'jslab-browser-request-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    holdNext: (action, fields) => main.evaluate((key, action, fields) => {
      const { remote } = jslab_web.worker_debugger;
      const handle = remote.handle;
      const state = globalThis[key] = {
        release() {
          const request = state.request;
          state.request = undefined;
          if(request) handle.call(remote, request);
        },
        restore() {
          delete remote.handle;
          state.release();
          delete globalThis[key];
        }
      };
      remote.handle = function(request) {
        const { operation } = request;
        if(!state.held && operation.action === action && Object.entries(fields).every(([name, value]) => operation[name] === value)) {
          state.held = true;
          state.request = request;
          return;
        }
        return handle.call(this, request);
      };
    }, key, action, fields),
    wait: () => main.waitFor(key => Boolean(globalThis[key]?.request), 'the Web bridge has received the held request', 10000, key),
    release: () => main.evaluate(key => globalThis[key].release(), key)
  };
}

exports.installBrowserRequestGate = installBrowserRequestGate;

/** Interrupts a real Web bridge request after the browser produces its reply. */
function installBrowserReplyInterruption({ main }, restore) {
  const key = 'jslab-browser-reply-interruption-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    arm: (action, fields) => main.evaluate((key, action, fields) => {
      const { remote } = jslab_web.worker_debugger;
      const handle = remote.handle;
      const state = globalThis[key] = {
        restore() {
          delete remote.handle;
          delete globalThis[key];
        }
      };
      remote.handle = function(request) {
        const { operation } = request;
        if(operation.action !== action || !Object.entries(fields).every(([name, value]) => operation[name] === value)) {
          return handle.call(this, request);
        }
        delete remote.handle;
        const encode = remote.encode;
        let reply;
        const status = new Int32Array(request.buffer, 0, 4);
        remote.encode = function(value) {
          reply = encode.call(this, value);
          state.started = Atomics.load(status, 0);
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
          // The worker must abandon this in-flight reply before the synchronous host handler returns.
          const deadline = performance.now() + 500;
          while(Atomics.load(status, 0) === state.started && performance.now() < deadline) {}
          state.abandoned = Atomics.load(status, 0);
          return reply;
        };
        try {
          return handle.call(this, request);
        } finally {
          delete remote.encode;
          const value = remote.objects.get(reply?.id);
          state.result = {
            started: state.started,
            abandoned: state.abandoned,
            retained: remote.objects.has(reply?.id),
            leases: remote.ids.get(value)?.leases?.size ?? 0,
            scheduled: [...remote.scheduled.values()].some(entries => [...entries.values()].some(entry => entry.id === operation.id)),
            listener: [...remote.listeners].some(entry => entry.listener?.lease === operation.listener?.lease && !!operation.listener)
          };
        }
      };
    }, key, action, fields),
    result: () => main.waitFor(key => globalThis[key]?.result, 'the interrupted browser reply finishes cleanup', 10000, key)
  };
}

exports.installBrowserReplyInterruption = installBrowserReplyInterruption;

/** Holds one real Web UI failure reply so the worker can receive a later reply first. */
function installBrowserWorkerUIReplyGate({ main }, restore) {
  const key = 'jslab-worker-ui-reply-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    hold: error => main.evaluate((key, error) => {
      const { worker } = jslab_web.worker_debugger;
      const post = worker.postMessage;
      const descriptor = Object.getOwnPropertyDescriptor(worker, 'postMessage');
      const state = globalThis[key] = {
        release() {
          if(!state.delivered && state.reply) {
            state.delivered = true;
            state.replay();
          }
        },
        replay() { post.call(worker, state.reply); },
        restore() {
          if(descriptor) Object.defineProperty(worker, 'postMessage', descriptor);
          else delete worker.postMessage;
          state.release();
          delete globalThis[key];
        }
      };
      worker.postMessage = function(message, ...args) {
        if(!state.reply && message.type === 'ui-response' && message.error === error) state.reply = message;
        else return post.call(this, message, ...args);
      };
    }, key, error),
    wait: () => main.waitFor(key => !!globalThis[key]?.reply, 'the Web worker UI reply is held at delivery', 10000, key),
    release: () => main.evaluate(key => globalThis[key].release(), key),
    replay: () => main.evaluate(key => globalThis[key].replay(), key)
  };
}

exports.installBrowserWorkerUIReplyGate = installBrowserWorkerUIReplyGate;

/** Exercises failure on the real Web worker transport while evaluation and preview requests are pending. */
function installBrowserWorkerTransportFault({ main }, restore) {
  const key = 'jslab-worker-transport-fault-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    arm: () => main.evaluate(key => {
      const client = jslab_web.worker_debugger;
      const { worker, media, remote } = client;
      const lifetime = client._host_lifetime;
      const previous = [];
      const replace = (target, name, wrap) => {
        previous.push({ target, name, descriptor: Object.getOwnPropertyDescriptor(target, name) });
        target[name] = wrap(target[name]);
      };
      const state = globalThis[key] = {
        client, worker, remote, lifetime, uiReplies: [], terminations: 0,
        restore() {
          for(const { target, name, descriptor } of previous) {
            if(descriptor) Object.defineProperty(target, name, descriptor);
            else delete target[name];
          }
          if(client.worker && state.operation && !state.previewDone) {
            worker.postMessage(state.operation);
          }
          delete globalThis[key];
        }
      };
      replace(worker, 'postMessage', post => function(message, ...args) {
        if(message.type === 'operation' && message.method === 'console-preview' && message.args?.expression === state.expression) {
          state.operation = message;
          return;
        }
        if(message.type === 'ui-response') {
          state.uiReplies.push(Object.hasOwn(message, 'error') ? 'failure' : 'value');
          return post.call(this, { ...message, uncloneable: Symbol('GUI worker transport failure') });
        }
        return post.call(this, message, ...args);
      });
      replace(worker, 'terminate', terminate => function() {
        state.terminations++;
        return terminate.call(this);
      });
      replace(media, 'dispose', dispose => function() {
        dispose.call(this);
        throw Error('GUI media cleanup failure');
      });
    }, key),
    holdPreview: expression => main.evaluate((key, expression) => {
      const state = globalThis[key];
      state.expression = expression;
      void state.client.operation('console-preview', { expression }).then(() => {
        state.previewDone = true;
      }, error => {
        state.previewDone = true;
        state.previewError = error.message;
      });
    }, key, expression),
    waitForPreview: () => main.waitFor(key => !!globalThis[key]?.operation,
      'the real worker preview operation is pending', 10000, key),
    outcome: () => main.waitFor(key => {
      const state = globalThis[key];
      const { client } = state;
      if(client.state !== 'unavailable' || !state.previewDone) return;
      return { uiReplies: state.uiReplies, terminations: state.terminations,
        pending: client.pending.size, workerRetired: !client.worker, closedBridge: state.remote.closed,
        aborted: state.lifetime.signal.aborted, previewError: state.previewError };
    }, 'the failed transport rejects its pending work and disposes the old browser bridge', 10000, key),
    retireLatePort: () => main.evaluate(key => {
      const { worker, client } = globalThis[key];
      const { port1, port2 } = new MessageChannel();
      const close = port2.close.bind(port2);
      let released = 0;
      port2.close = () => { released++; close(); };
      try {
        worker.dispatchEvent(new MessageEvent('message', {
          data: { type: 'target-user-message', data: { port: port2 }, transfer: [port2] }, ports: [port2]
        }));
        return { released, replaced: jslab_web.worker_debugger !== client };
      } finally {
        close();
        port1.close();
      }
    }, key)
  };
}

exports.installBrowserWorkerTransportFault = installBrowserWorkerTransportFault;

/** Observes fulfilled Web promises and makes a selected reply fail at the real message transport. */
function installBrowserPromiseDelivery({ main }, restore) {
  const key = 'jslab-browser-promise-delivery-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    watch: input => main.evaluate((key, input) => {
      const { remote } = jslab_web.worker_debugger;
      const send = remote.send;
      const { shared, failed } = window[input];
      const state = globalThis[key] = {
        shared: 0,
        failed: 0,
        restore() {
          remote.send = send;
          delete globalThis[key];
        }
      };
      remote.send = function(message) {
        if(message.type === 'remote-promise' && message.value?.t === 'reference') {
          const value = remote.objects.get(message.value.id);
          if(value === shared) state.shared++;
          if(value === failed) {
            state.failed++;
            return send.call(this, { ...message, uncloneable: Symbol('test delivery failure') });
          }
        }
        return send.call(this, message);
      };
    }, key, input),
    counts: () => main.evaluate(key => ({ shared: globalThis[key].shared, failed: globalThis[key].failed }), key)
  };
}

exports.installBrowserPromiseDelivery = installBrowserPromiseDelivery;

/** Arranges one listener removal failure on a real element in a managed browser window. */
function installBrowserListenerRemovalFault({ main }, restore) {
  const key = 'jslab-browser-listener-removal-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    failOnce: (wid, selector, type) => main.evaluate((key, wid, selector, type) => {
      const { iframe } = jslab_web.window_manager.windows.get(String(wid));
      const target = iframe.contentDocument.querySelector(selector);
      const remove = target.removeEventListener;
      const descriptor = Object.getOwnPropertyDescriptor(target, 'removeEventListener');
      const state = globalThis[key] = {
        restore() {
          if(descriptor) Object.defineProperty(target, 'removeEventListener', descriptor);
          else delete target.removeEventListener;
          if(state.failed) remove.apply(target, state.failed);
          delete globalThis[key];
        }
      };
      target.removeEventListener = function(...args) {
        if(!state.failed && args[0] === type) {
          state.failed = args;
          throw Error('Browser listener removal failed');
        }
        return remove.apply(this, args);
      };
    }, key, wid, selector, type),
    failed: () => main.evaluate(key => !!globalThis[key]?.failed, key)
  };
}

exports.installBrowserListenerRemovalFault = installBrowserListenerRemovalFault;

/** Holds callbacks queued by a real managed Web window until the scenario delivers them. */
function installBrowserWindowCallbackGate({ main }, restore) {
  const key = 'jslab-browser-callbacks-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    holdWindow: (wid, type = 'remote-callback') => main.evaluate((key, wid, type) => {
      const { worker_debugger, window_manager } = jslab_web;
      const { remote } = worker_debugger;
      const frame = window_manager.windows.get(String(wid)).iframe.contentWindow;
      const lifetime = remote._windowLifetime(frame);
      const send = remote.send;
      const state = globalThis[key] = {
        pending: [],
        deliveries: [],
        release() {
          for(const message of state.pending.splice(0)) {
            for(const reference of [message.receiver, ...(message.args || [])]) {
              if(reference?.t === 'reference') state.deliveries.push(reference);
            }
            send.call(remote, message);
          }
        },
        restore() {
          remote.send = send;
          state.release();
          delete globalThis[key];
        },
        retired: () => Atomics.load(lifetime, 0) !== 0 && !remote.scheduled.has(frame) &&
          ![...remote.listeners, ...remote.handlers.values()].some(entry => entry.lifetime === lifetime),
        released: () => state.deliveries.every(({ id, lease }) => !remote.ids.get(remote.objects.get(id))?.leases?.has(lease))
      };
      remote.send = function(message) {
        if(message.type === type && message.lifetime === lifetime) state.pending.push(message);
        else send.call(this, message);
      };
    }, key, wid, type),
    wait: count => main.waitFor((key, count) => globalThis[key].pending.length === count,
      'the managed window queues the expected browser callbacks', 10000, key, count),
    count: () => main.evaluate(key => globalThis[key].pending.length, key),
    release: () => main.evaluate(key => globalThis[key].restore(), key),
    async releaseRetired() {
      await main.waitFor(key => globalThis[key].retired(), 'the closed window retires its queued browser callbacks', 10000, key);
      await main.evaluate(key => globalThis[key].release(), key);
      await main.waitFor(key => globalThis[key].released(), 'the retired browser callback arguments are released', 10000, key);
      await main.evaluate(key => globalThis[key].restore(), key);
    }
  };
}

exports.installBrowserWindowCallbackGate = installBrowserWindowCallbackGate;

/** Holds native frame and idle completions before they reach the managed-window bridge. */
function installBrowserSchedulerCompletionGate({ main }, restore) {
  const key = 'jslab-browser-scheduler-completion-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    holdWindows: ids => main.evaluate((key, ids) => {
      const frames = ids.map(id => jslab_web.window_manager.windows.get(String(id)).iframe.contentWindow);
      const previous = [];
      const state = globalThis[key] = {
        pending: [],
        release() {
          for(const completion of state.pending.splice(0)) completion();
        },
        restore() {
          for(const { frame, method, descriptor } of previous) {
            if(frame.closed) continue;
            if(descriptor) Object.defineProperty(frame, method, descriptor);
            else delete frame[method];
          }
          state.release();
          delete globalThis[key];
        }
      };
      for(const frame of frames) {
        for(const method of ['requestAnimationFrame', 'requestIdleCallback']) {
          const schedule = frame[method];
          previous.push({ frame, method, descriptor: Object.getOwnPropertyDescriptor(frame, method) });
          frame[method] = function(callback, ...options) {
            return schedule.call(this, function(...args) {
              state.pending.push(() => callback.apply(this, args));
            }, ...options);
          };
        }
      }
    }, key, ids),
    wait: count => main.waitFor((key, count) => globalThis[key].pending.length === count,
      'the real browser scheduler completes the expected native callbacks', 10000, key, count),
    release: () => main.evaluate(key => globalThis[key].release(), key)
  };
}

exports.installBrowserSchedulerCompletionGate = installBrowserSchedulerCompletionGate;

/** Holds a real child-to-parent Worker message before transferring it back to the sandbox. */
async function installChildMessageGate({ main }, restore) {
  const key = 'jslab-child-message-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    hold: marker => main.evaluate((key, marker) => {
      const worker = jslab_web.worker_debugger.worker;
      const post = worker.postMessage;
      const previous = Object.getOwnPropertyDescriptor(worker, 'postMessage');
      const state = globalThis[key] = {
        restore() {
          if(previous) Object.defineProperty(worker, 'postMessage', previous);
          else delete worker.postMessage;
          for(const port of state.pending?.[1] || []) if(port instanceof MessagePort) port.close();
          delete globalThis[key];
        },
        release() {
          post.apply(worker, state.pending);
          state.pending = undefined;
        }
      };
      worker.postMessage = function(message, ...args) {
        if(!state.pending && message.type === 'target-event' && message.event === 'message' && message.data?.marker === marker) {
          state.pending = [message, ...args];
          return;
        }
        return post.call(this, message, ...args);
      };
    }, key, marker),
    waitForPort: () => main.waitFor(key => globalThis[key].pending?.[1]?.some(item => item instanceof MessagePort),
      'the real child message arrives with a transferred port', 10000, key),
    release: () => main.evaluate(key => globalThis[key].release(), key)
  };
}

exports.installChildMessageGate = installChildMessageGate;

/** Delays a real parent-to-child transfer and makes the browser reject a second transfer. */
function installChildPortTransportFault({ main }, restore) {
  const key = 'jslab-child-port-transport-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  return {
    arm: name => main.evaluate((key, name) => {
      const root = jslab_web.worker_debugger;
      const [id, target] = [...root.targets].find(([, child]) => child.name === name);
      const child = target.worker;
      const post = child.postMessage;
      const receive = root._message;
      const postDescriptor = Object.getOwnPropertyDescriptor(child, 'postMessage');
      const receiveDescriptor = Object.getOwnPropertyDescriptor(root, '_message');
      const state = globalThis[key] = {
        restore() {
          if(receiveDescriptor) Object.defineProperty(root, '_message', receiveDescriptor);
          else delete root._message;
          if(postDescriptor) Object.defineProperty(child, 'postMessage', postDescriptor);
          else delete child.postMessage;
          for(const port of state.held?.transfer || []) if(port instanceof MessagePort) port.close();
          delete globalThis[key];
        },
        release() {
          const message = state.held;
          state.held = undefined;
          receive.call(root, message);
        },
        retired: () => !root.targets.has(id) && !target.worker
      };
      root._message = function(message) {
        if(message?.type === 'target-post' && message.id === id && message.data?.kind === 'hold') {
          state.held = message;
          return;
        }
        return receive.call(this, message);
      };
      child.postMessage = function(message, ...args) {
        if(message.type === 'target-user-post' && message.data?.kind === 'fail') {
          return post.call(this, { ...message, uncloneable: Symbol('GUI child port transport failure') }, ...args);
        }
        return post.call(this, message, ...args);
      };
    }, key, name),
    waitForTransfer: () => main.waitFor(key => globalThis[key].held?.transfer[0] instanceof MessagePort,
      'the browser received the held parent-to-child port transfer', 10000, key),
    retired: () => main.evaluate(key => globalThis[key].retired(), key),
    release: () => main.evaluate(key => globalThis[key].release(), key)
  };
}

exports.installChildPortTransportFault = installChildPortTransportFault;

/** Gives the real Editor ESLint engine a rule configuration its schema rejects. */
function installEditorLintConfig({ editor }, restore) {
  const key = 'jslab-editor-lint-config-' + randomUUID();
  const release = () => editor.evaluate(key => globalThis[key]?.(), key);
  restore(release);
  return {
    rejectRule: () => editor.evaluate(key => {
      const configuration = win_editor.script_manager.eslint._configuration;
      const rules = configuration.rules;
      globalThis[key] = () => {
        configuration.rules = rules;
        delete globalThis[key];
      };
      configuration.rules = { ...rules, 'no-unused-vars': ['warn', { vars: 'invalid-setting' }] };
    }, key),
    release
  };
}

exports.installEditorLintConfig = installEditorLintConfig;

/** Holds only the native animation frame callbacks scheduled by the live Command Window buffer. */
async function installConsoleFrameGate({ main }, restore) {
  const key = 'jslab-console-frame-' + randomUUID();
  restore(() => main.evaluate(key => {
    globalThis[key]?.restore();
    sessionStorage.removeItem(key);
  }, key));
  await main.evaluate(key => {
    const buffer = win_main.command_window.message_buffer;
    const view = buffer.scroll_container.ownerDocument.defaultView;
    const schedule = view.requestAnimationFrame;
    const cancel = view.cancelAnimationFrame;
    const capture = buffer.captureScrollAnchor;
    const frames = [];
    const anchors = [];
    const state = globalThis[key] = {
      frames, anchors, kinds: [],
      restore() {
        this.stopWatchingUnload?.();
        this.stopWatchingRemoval?.();
        view.requestAnimationFrame = schedule;
        view.cancelAnimationFrame = cancel;
        delete buffer.captureScrollAnchor;
        for(const frame of frames) {
          cancel.call(view, frame.handle);
          if(!frame.cancelled && !frame.delivered) schedule.call(view, frame.callback);
        }
        delete globalThis[key];
      },
      deliver(index) {
        const frame = frames[index];
        frame.delivered = true;
        return new Promise((resolve, reject) => schedule.call(view, time => {
          try {
            frame.callback(time);
            resolve();
          } catch(error) {
            reject(error);
          }
        }));
      }
    };
    view.requestAnimationFrame = function(callback) {
      const kind = buffer._pending_autoscroll && !buffer._pending_autoscroll.cancel ? 'tail' :
        buffer._pending_scroll_render && !buffer._pending_scroll_render.cancel ? 'history' : null;
      if(!state.kinds.includes(kind)) return schedule.call(this, callback);
      const frame = { kind, callback, handle: schedule.call(this, () => {}), cancelled: false, delivered: false };
      frames.push(frame);
      return frame.handle;
    };
    view.cancelAnimationFrame = function(handle) {
      const frame = frames.find(frame => frame.handle === handle);
      if(frame) frame.cancelled = true;
      return cancel.call(this, handle);
    };
    buffer.captureScrollAnchor = function(...args) {
      const anchor = capture.apply(this, args);
      anchors.push(anchor);
      return anchor;
    };
  }, key);
  return {
    hold: (...kinds) => main.evaluate((key, kinds) => { globalThis[key].kinds = kinds; }, key, kinds),
    frames: () => main.evaluate(key => globalThis[key].frames.map(({ kind, cancelled, delivered }) =>
      ({ kind, cancelled, delivered })), key),
    waitForCount: count => main.waitFor((key, count) => globalThis[key].frames.length >= count,
      'the Command Window schedules ' + count + ' held frames', 10000, key, count),
    anchors: () => main.evaluate(key => globalThis[key].anchors, key),
    deliver: index => main.evaluate((key, index) => globalThis[key].deliver(index), key, index),
    watchRemoval: () => main.evaluate(key => {
      const state = globalThis[key];
      const buffer = win_main.command_window.message_buffer;
      const beforeRemove = buffer.before_remove;
      state.removals = [];
      buffer.before_remove = function(rows) {
        if(rows.length) state.removals.push([...rows].every(row => row.isConnected));
        return beforeRemove.call(this, rows);
      };
      state.stopWatchingRemoval = () => { buffer.before_remove = beforeRemove; };
    }, key),
    removals: () => main.evaluate(key => globalThis[key].removals, key),
    watchUnload: () => main.evaluate(key => {
      const state = globalThis[key];
      const buffer = win_main.command_window.message_buffer;
      const container = buffer.scroll_container;
      const messages = buffer.messages_container;
      const view = container.ownerDocument.defaultView;
      const original = Object.getOwnPropertyDescriptor(container, 'removeEventListener');
      const remove = container.removeEventListener;
      let scrollRemovals = 0;
      container.removeEventListener = function(type, listener, ...args) {
        if(type === 'scroll' && listener === buffer._on_scroll) scrollRemovals++;
        return remove.call(this, type, listener, ...args);
      };
      const report = () => {
        const before = { markup: messages.innerHTML, top: container.scrollTop, count: buffer.log.length };
        for(const { callback } of state.frames) callback(performance.now());
        buffer.handleMessagesScroll();
        const ignoredLateAppend = buffer.addMessage('data-in', 'late fixture output') === null &&
          buffer.log.length === before.count;
        buffer.clear();
        sessionStorage.setItem(key, JSON.stringify({
          destroyed: buffer._destroyed,
          scrollRemovals,
          cancelled: state.frames.filter(frame => frame.cancelled).map(frame => frame.kind).sort(),
          pending: Boolean(buffer._pending_scroll_render || buffer._pending_autoscroll),
          logCleared: buffer.log.length === 0,
          addedNoRows: ignoredLateAppend && messages.innerHTML === before.markup,
          scrollStable: container.scrollTop === before.top
        }));
      };
      state.stopWatchingUnload = () => {
        view.removeEventListener('unload', report);
        if(original) Object.defineProperty(container, 'removeEventListener', original);
        else delete container.removeEventListener;
      };
      view.addEventListener('unload', report, { once: true });
    }, key),
    unloadReport: () => main.waitFor(key => JSON.parse(sessionStorage.getItem(key)),
      'the previous Command Window reports cancellation on real unload', 15000, key)
  };
}

exports.installConsoleFrameGate = installConsoleFrameGate;

/** Rejects writes to one setting at the active Editor's real host storage boundary. */
function installEditorStorageWriteFault({ editor }, restore) {
  const key = 'jslab-editor-storage-write-' + randomUUID();
  const release = () => editor.evaluate(key => globalThis[key]?.release(), key);
  const cleanup = () => editor.evaluate(key => globalThis[key]?.restore(), key);
  restore(cleanup);
  return {
    seed: (setting, value) => editor.evaluate((key, setting, value) => {
      const store = win_editor.platform.store;
      const legacy = store._legacy;
      const oldValue = store._read(setting);
      const oldLegacy = legacy.getItem(setting);
      const browser = !!store.storage;
      const target = browser ? Storage.prototype : require('electron').ipcRenderer;
      const name = browser ? 'setItem' : 'sendSync';
      const original = Object.getOwnPropertyDescriptor(target, name);
      const invoke = target[name];
      const nativeKey = browser ? store._key(setting) : setting;
      const state = globalThis[key] = {
        failures: 0,
        release() {
          if(original) Object.defineProperty(target, name, original);
          else delete target[name];
        },
        restore() {
          state.release();
          store.delete(setting);
          if(oldValue !== undefined) store.set(setting, oldValue);
          if(oldLegacy !== null) legacy.setItem(setting, oldLegacy);
          delete globalThis[key];
        }
      };
      store.delete(setting);
      legacy.setItem(setting, JSON.stringify(value));
      target[name] = function(...args) {
        if(browser && this === store.storage && args[0] === nativeKey) {
          state.failures++;
          throw new DOMException('GUI storage quota reached', 'QuotaExceededError');
        }
        if(!browser && args[0] === 'JSLAB_SETTINGS' && args[1] === 'write' && args[2] === nativeKey) {
          state.failures++;
          return { error: 'GUI storage write unavailable' };
        }
        return invoke.apply(this, args);
      };
    }, key, setting, value),
    failures: () => editor.evaluate(key => globalThis[key].failures, key),
    release,
    restore: cleanup
  };
}

exports.installEditorStorageWriteFault = installEditorStorageWriteFault;

/** Observes real Web workspace file operations and can reject one path at the host write boundary. */
async function installWorkspaceFileObservation({ main }, restore) {
  const key = 'jslab-workspace-file-observation-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  await main.evaluate(key => {
    const fs = jslab_web.fs;
    const read = fs.readBytesSync;
    const write = fs.writeTextFileSync;
    const writeBytes = fs.writeBytesSync;
    const app = jslab_web;
    const tree = app.main.file_browser;
    const requestRefresh = app._refreshWorkspaceList;
    const updateTree = tree.updateFileBrowser;
    const readDescriptor = Object.getOwnPropertyDescriptor(fs, 'readBytesSync');
    const writeDescriptor = Object.getOwnPropertyDescriptor(fs, 'writeTextFileSync');
    const bytesDescriptor = Object.getOwnPropertyDescriptor(fs, 'writeBytesSync');
    const requestDescriptor = Object.getOwnPropertyDescriptor(app, '_refreshWorkspaceList');
    const treeDescriptor = Object.getOwnPropertyDescriptor(tree, 'updateFileBrowser');
    const state = globalThis[key] = {
      copies: 0,
      refreshRequests: 0,
      treeUpdates: 0,
      restore() {
        if(readDescriptor) Object.defineProperty(fs, 'readBytesSync', readDescriptor);
        else delete fs.readBytesSync;
        if(writeDescriptor) Object.defineProperty(fs, 'writeTextFileSync', writeDescriptor);
        else delete fs.writeTextFileSync;
        if(bytesDescriptor) Object.defineProperty(fs, 'writeBytesSync', bytesDescriptor);
        else delete fs.writeBytesSync;
        if(requestDescriptor) Object.defineProperty(app, '_refreshWorkspaceList', requestDescriptor);
        else delete app._refreshWorkspaceList;
        if(treeDescriptor) Object.defineProperty(tree, 'updateFileBrowser', treeDescriptor);
        else delete tree.updateFileBrowser;
        this.restoreRemoval?.();
        delete globalThis[key];
      }
    };
    fs.readBytesSync = function(path, ...args) {
      if(state.watchedPath && path === state.watchedPath) state.copies++;
      return read.call(this, path, ...args);
    };
    fs.writeTextFileSync = function(path, ...args) {
      if(state.rejectedPath && path === state.rejectedPath) throw Error(state.rejection);
      return write.call(this, path, ...args);
    };
    fs.writeBytesSync = function(path, ...args) {
      if(state.rejectedPath && path === state.rejectedPath) throw Error(state.rejection);
      return writeBytes.call(this, path, ...args);
    };
    app._refreshWorkspaceList = function(...args) {
      state.refreshRequests++;
      return requestRefresh.apply(this, args);
    };
    tree.updateFileBrowser = function(...args) {
      state.treeUpdates++;
      return updateTree.apply(this, args);
    };
  }, key);
  return {
    watch: path => main.evaluate((key, path) => { globalThis[key].watchedPath = path; }, key, path),
    copies: () => main.evaluate(key => globalThis[key].copies, key),
    publishBytes: (path, bytes) => main.evaluate((path, bytes) =>
      jslab_web.bridge.writeWorkspaceBytesSync(path, Uint8Array.from(bytes)), path, bytes),
    publishTextBatch: (paths, content) => main.evaluate((paths, content) => {
      for(const path of paths) jslab_web.bridge.writeWorkspaceTextSync(path, content);
    }, paths, content),
    denyWrite: (path, message) => main.evaluate((key, path, message) => {
      Object.assign(globalThis[key], { rejectedPath: path, rejection: message });
    }, key, path, message),
    watchRemoval: filename => main.evaluate((key, filename) => {
      const state = globalThis[key];
      state.restoreRemoval?.();
      const fs = jslab_web.fs;
      const original = fs.removeSync;
      const descriptor = Object.getOwnPropertyDescriptor(fs, 'removeSync');
      state.removals = [];
      state.restoreRemoval = () => {
        if(descriptor) Object.defineProperty(fs, 'removeSync', descriptor);
        else delete fs.removeSync;
      };
      fs.removeSync = function(file, ...args) {
        if(this.basename(file) !== filename) return Reflect.apply(original, this, [file, ...args]);
        let scans = 0;
        const methods = [[this.memory_files, 'keys'], [this.memory_dirs, Symbol.iterator]];
        const restore = methods.map(([target, method]) => {
          const descriptor = Object.getOwnPropertyDescriptor(target, method);
          const iterate = target[method];
          target[method] = function(...args) {
            scans++;
            return Reflect.apply(iterate, this, args);
          };
          return () => {
            if(descriptor) Object.defineProperty(target, method, descriptor);
            else delete target[method];
          };
        });
        try {
          const result = Reflect.apply(original, this, [file, ...args]);
          state.removals.push({ result, scans });
          return result;
        } finally {
          for(const reset of restore) reset();
        }
      };
    }, key, filename),
    removals: () => main.evaluate(key => globalThis[key].removals, key),
    revision: () => main.evaluate(() => jslab_web.fs.workspace_revision),
    treeCounts: () => main.evaluate(async key => {
      await jslab_web._workspace_list_refresh;
      const { refreshRequests, treeUpdates } = globalThis[key];
      return { refreshRequests, treeUpdates };
    }, key)
  };
}

exports.installWorkspaceFileObservation = installWorkspaceFileObservation;

/** Holds one write or commit on a real OPFS stream for the selected file. */
async function installWorkspaceCommitGate({ main }, restore) {
  const key = 'jslab-workspace-commit-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  await main.evaluate(key => {
    const prototype = FileSystemFileHandle.prototype;
    const original = Object.getOwnPropertyDescriptor(prototype, 'createWritable');
    const state = globalThis[key] = {
      restore() {
        Object.defineProperty(prototype, 'createWritable', original);
        this.release?.();
        this.restoreBuffers?.();
        this.restoreRemoval?.();
        delete globalThis[key];
      }
    };
    Object.defineProperty(prototype, 'createWritable', {
      ...original,
      async value(...args) {
        const stream = await Reflect.apply(original.value, this, args);
        if(this.name === state.observedFilename) {
          const write = stream.write;
          stream.write = function(bytes, ...params) {
            state.snapshots.push(new TextDecoder().decode(bytes));
            return Reflect.apply(write, this, [bytes, ...params]);
          };
        }
        if(this.name !== state.filename) return stream;
        state.filename = undefined;
        const operation = state.operation;
        const proceed = stream[operation];
        const abort = stream.abort;
        const gate = Promise.withResolvers();
        state.release = gate.resolve;
        stream[operation] = async function(...params) {
          state.waiting = true;
          const failure = await gate.promise;
          if(failure) throw Error(failure);
          return Reflect.apply(proceed, this, params);
        };
        stream.abort = async function(...params) {
          await Reflect.apply(abort, this, params);
          state.aborted++;
        };
        return stream;
      }
    });
  }, key);
  return {
    watchWrites: filename => main.evaluate((key, filename) => {
      Object.assign(globalThis[key], { observedFilename: filename, snapshots: [] });
    }, key, filename),
    snapshots: () => main.evaluate(key => globalThis[key].snapshots, key),
    watchBuffers: path => main.evaluate((key, path) => {
      const state = globalThis[key];
      state.restoreBuffers?.();
      const files = jslab_web.fs.memory_files;
      const set = files.set;
      const descriptor = Object.getOwnPropertyDescriptor(files, 'set');
      state.buffers = new Set();
      state.restoreBuffers = () => {
        if(descriptor) Object.defineProperty(files, 'set', descriptor);
        else delete files.set;
      };
      files.set = function(file, entry) {
        if(file === path) state.buffers.add(entry.data.buffer);
        return Reflect.apply(set, this, [file, entry]);
      };
    }, key, path),
    bufferCount: () => main.evaluate(key => globalThis[key].buffers.size, key),
    holdRemoval: filename => main.evaluate((key, filename) => {
      const state = globalThis[key];
      const prototype = FileSystemDirectoryHandle.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(prototype, 'removeEntry');
      const gate = Promise.withResolvers();
      state.waiting = false;
      state.release = gate.resolve;
      state.restoreRemoval = () => Object.defineProperty(prototype, 'removeEntry', descriptor);
      Object.defineProperty(prototype, 'removeEntry', {
        ...descriptor,
        async value(name, ...args) {
          if(name === filename) {
            state.waiting = true;
            await gate.promise;
          }
          return Reflect.apply(descriptor.value, this, [name, ...args]);
        }
      });
    }, key, filename),
    hold: (filename, operation = 'close') => main.evaluate((key, filename, operation) => {
      if(!['write', 'close'].includes(operation)) throw Error('Invalid OPFS gate operation');
      Object.assign(globalThis[key], { filename, operation, waiting: false, aborted: 0, release: undefined });
    }, key, filename, operation),
    wait: () => main.waitFor(key => globalThis[key]?.waiting, 'the browser storage operation reaches its gate', 10000, key),
    release: failure => main.evaluate((key, failure) => { globalThis[key]?.release?.(failure); }, key, failure ?? null),
    aborts: () => main.evaluate(key => globalThis[key].aborted, key)
  };
}

exports.installWorkspaceCommitGate = installWorkspaceCommitGate;

/**
 * Registers restoration of the native operations observed by the scenario.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers cleanup for an interrupted scenario.
 * @returns {Object} Workspace wrapper and cleanup key.
 */
function installWorkspaceObservation(app, restore) {
  const key = 'jslab-test-observation-' + randomUUID();
  restore(() => PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
    'globalThis[' + JSON.stringify(key) + ']?.();', key + '-restored'));
  return { run: withWorkspaceObservation, args: [key] };
}

/**
 * Invokes an observer around a real operation and restores its descriptor.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario body.
 * @param {string} key Workspace cleanup key.
 * @param {...*} args Scenario arguments.
 * @returns {Promise<*>}
 */
const withWorkspaceObservation = async function(assert, run, key, ...args) {
  const restore = [];
  const cleanup = () => {
    while(restore.length) restore.pop()();
    delete globalThis[key];
  };
  globalThis[key] = cleanup;
  const replace = (target, name, descriptor) => {
    const previous = Object.getOwnPropertyDescriptor(target, name);
    restore.push(() => previous ? Object.defineProperty(target, name, previous) : Reflect.deleteProperty(target, name));
    Object.defineProperty(target, name, descriptor);
  };
  const observe = (target, name, report) => {
    const previous = Object.getOwnPropertyDescriptor(target, name);
    const operation = target[name];
    if(typeof operation !== 'function') throw new TypeError(name + ' is not callable');
    replace(target, name, {
      ...(previous || { configurable: true, writable: true }),
      value: new Proxy(operation, {
        apply(callable, receiver, params) {
          return report.call(receiver, () => Reflect.apply(callable, receiver, params), ...params);
        },
        construct(callable, params, constructor) {
          return report(() => Reflect.construct(callable, params, constructor), ...params);
        }
      })
    });
  };
  observe.setter = (target, name, report) => {
    let owner = target;
    let descriptor;
    while(owner && !(descriptor = Object.getOwnPropertyDescriptor(owner, name))) owner = Object.getPrototypeOf(owner);
    let value = target[name];
    const read = descriptor?.get || (() => value);
    const write = descriptor?.set || (next => { value = next; });
    replace(target, name, {
      configurable: true,
      enumerable: descriptor?.enumerable ?? true,
      get: read,
      set(next) {
        return report.call(this, () => write.call(this, next), next);
      }
    });
  };
  try {
    return await run(assert, observe, ...args);
  } finally {
    cleanup();
  }
};

exports.installWorkspaceObservation = installWorkspaceObservation;

/** Delays one native scope read so the scenario can resume before Electron handles it. */
async function installPausedScopeDelay({ main }, restore) {
  const key = 'jslab-paused-scope-delay-' + randomUUID();
  restore(() => main.evaluate(key => globalThis[key]?.restore(), key));
  await main.evaluate(key => {
    const controller = win_main.debugger;
    const host = controller.ipc;
    const state = globalThis[key] = {
      pending: false,
      release: undefined,
      restore() {
        controller.ipc = host;
        state.release?.();
        delete globalThis[key];
      }
    };
    controller.ipc = {
      send: host.send.bind(host),
      async invoke(channel, method, ...args) {
        const invoke = () => host.invoke(channel, method, ...args);
        if(channel !== 'JSLAB_DEBUGGER' || method !== 'inspect_debug_object' || state.pending) return invoke();
        state.pending = true;
        await new Promise(resolve => { state.release = resolve; });
        const result = await invoke();
        state.result = result;
        return result;
      }
    };
  }, key);
  return {
    wait: () => main.waitFor(key => globalThis[key]?.pending, 'a native paused scope read is waiting', 10000, key),
    async release() {
      await main.evaluate(key => { globalThis[key].release(); }, key);
      return main.waitFor(key => globalThis[key]?.result, 'the original scope request returns', 10000, key);
    }
  };
}

exports.installPausedScopeDelay = installPausedScopeDelay;

/** Holds the first matching response after Chromium has read a real paused scope. */
function installNativeScopeReplyHost(ipcMain, application) {
  let probe;
  ipcMain.handle('JSLAB_GUI_TEST_NATIVE_SCOPE_REPLY', (event, action, objectId) => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'arm' && !probe) {
      const { debugger: controller } = app;
      const transport = controller.transport;
      const send = transport.sendCommand;
      const descriptor = Object.getOwnPropertyDescriptor(transport, 'sendCommand');
      const gate = Promise.withResolvers();
      const current = probe = {
        release: gate.resolve,
        properties: undefined,
        restore() {
          if(descriptor) Object.defineProperty(transport, 'sendCommand', descriptor);
          else delete transport.sendCommand;
          gate.resolve();
        }
      };
      transport.sendCommand = async function(method, params, ...args) {
        const result = await send.call(this, method, params, ...args);
        if(method === 'Runtime.getProperties' && params.objectId === objectId && !current.properties) {
          current.properties = result.result.map(property => property.name);
          await gate.promise;
        }
        return result;
      };
      return;
    }
    if(action === 'restore') {
      probe?.restore();
      probe = undefined;
      return;
    }
    if(probe && action === 'status') return probe.properties || null;
    if(action === 'release') return probe?.release();
    throw Error('Unexpected native scope reply action.');
  });
}

/** Selects one native scope read for observation from the live Main Window. */
function installNativeScopeReply({ main }, restore) {
  const invoke = (action, objectId = null) => main.evaluate((action, objectId) =>
    require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_SCOPE_REPLY', action, objectId), action, objectId);
  restore(() => invoke('restore'));
  return { arm: id => invoke('arm', id), status: () => invoke('status'), release: () => invoke('release') };
}

exports.installNativeScopeReplyHost = installNativeScopeReplyHost;
exports.installNativeScopeReply = installNativeScopeReply;

/** Delays acknowledgement of a real Electron breakpoint and repeats its source registration. */
function installNativeBreakpointBindingHost(ipcMain, getHost) {
  let probe;
  ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_BREAKPOINT_BINDING', (event, action, filename) => {
    const host = getHost();
    if(event.sender !== host.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'restore') {
      probe?.restore();
      probe = undefined;
      return;
    }
    if(action === 'arm') {
      if(probe) throw Error('A native breakpoint binding is already observed.');
      const debugger_host = host.debugger;
      const { transport } = debugger_host;
      const send = transport.sendCommand;
      const register = debugger_host.registerSource;
      const send_descriptor = Object.getOwnPropertyDescriptor(transport, 'sendCommand');
      const register_descriptor = Object.getOwnPropertyDescriptor(debugger_host, 'registerSource');
      const release = Promise.withResolvers();
      const state = probe = {
        requests: [], duplicate_done: false,
        restore() {
          if(register_descriptor) Object.defineProperty(debugger_host, 'registerSource', register_descriptor);
          else delete debugger_host.registerSource;
          if(send_descriptor) Object.defineProperty(transport, 'sendCommand', send_descriptor);
          else delete transport.sendCommand;
          release.resolve();
        },
        release: release.resolve,
        duplicate() {
          if(!state.source || !state.requests.length) throw Error('Expected a real breakpoint binding in flight.');
          void debugger_host.registerSource(state.source).then(() => { state.duplicate_done = true; },
            error => { state.duplicate_error = error.message; });
        }
      };
      debugger_host.registerSource = function(source) {
        if(source.path === filename) state.source = source;
        return register.call(this, source);
      };
      transport.sendCommand = async function(method, params, session) {
        if(method !== 'Debugger.setBreakpointByUrl' || params.url !== state.source?.url) {
          return send.call(this, method, params, session);
        }
        const result = await send.call(this, method, params, session);
        state.requests.push({ line: params.lineNumber, id: result.breakpointId });
        await release.promise;
        return result;
      };
      return;
    }
    if(!probe) throw Error('No breakpoint binding is being observed.');
    if(action === 'duplicate') return probe.duplicate();
    if(action === 'release') return probe.release();
    if(action === 'status') return { requests: probe.requests, duplicate_done: probe.duplicate_done, duplicate_error: probe.duplicate_error };
    throw Error('Unknown breakpoint binding action.');
  });
}

/** Configures the native transport gate for a single test script. */
function installNativeBreakpointBinding({ main }, restore) {
  const invoke = (action, filename) => main.evaluate((action, filename) =>
    require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_BREAKPOINT_BINDING', action, filename), action, filename);
  restore(() => invoke('restore'));
  return {
    arm: filename => invoke('arm', filename),
    duplicate: () => invoke('duplicate'),
    status: () => invoke('status'),
    release: () => invoke('release')
  };
}

exports.installNativeBreakpointBindingHost = installNativeBreakpointBindingHost;
exports.installNativeBreakpointBinding = installNativeBreakpointBinding;

/** Captures a genuine Electron completion so a later scenario can deliver it again. */
function installNativeCommandCompletion(sandbox, restore) {
  const key = 'jslab-native-completion-' + randomUUID();
  restore(() => sandbox.evaluate(key => {
    globalThis[key]?.restore();
    delete globalThis[key];
  }, key));
  return {
    watch: () => sandbox.evaluate(key => {
      const { env } = jsl.inter;
      const complete = env.codeEvaluated;
      const descriptor = Object.getOwnPropertyDescriptor(env, 'codeEvaluated');
      const state = globalThis[key] = {
        restore() {
          if(descriptor) Object.defineProperty(env, 'codeEvaluated', descriptor);
          else delete env.codeEvaluated;
        }
      };
      env.codeEvaluated = function(data) {
        state.payload = data;
        state.restore();
        return complete.call(this, data);
      };
    }, key),
    captured: () => sandbox.evaluate(key => globalThis[key]?.payload, key),
    replay: () => sandbox.evaluate(key => {
      const { ipcRenderer } = require('electron');
      ipcRenderer.send('MainWindow', 'code-evaluated', globalThis[key].payload);
      // Wait for the Electron main process to handle the preceding message.
      ipcRenderer.sendSync('sync-message', 'get-process-arguments');
    }, key)
  };
}

exports.installNativeCommandCompletion = installNativeCommandCompletion;

/** Records real workspace IPC envelopes so they can be replayed after their sender retires. */
function installNativeWorkspaceEventsHost(ipcMain, application) {
  const channel = 'MainWindow';
  const actions = new Set(['update-workspace', 'set-workspace', 'set-stats', 'set-status',
    'code-evaluating', 'show-ans', 'code-evaluated']);
  const envelopes = new Map();
  let owner;
  const capture = (event, action, data) => {
    if(event.sender === owner && actions.has(action)) envelopes.set(action, [event, action, data]);
  };
  ipcMain.handle('JSLAB_GUI_TEST_WORKSPACE_EVENTS', (event, action) => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    const active = app._liveContents(app.win_sandbox);
    if(action === 'restore') {
      ipcMain.removeListener(channel, capture);
      envelopes.clear();
      owner = undefined;
      return;
    }
    if(action === 'arm' && active && !owner) {
      owner = active;
      ipcMain.prependListener(channel, capture);
      return;
    }
    if(action === 'state') return { id: active?.id, actions: [...envelopes.keys()].sort() };
    if(action !== 'replay' || !owner?.isDestroyed() || !active) {
      throw Error('Expected a retired workspace and a live replacement.');
    }
    const target = event.sender;
    const send = target.send;
    const descriptor = Object.getOwnPropertyDescriptor(target, 'send');
    const delivered = [];
    target.send = function(name, command, ...args) {
      if(name === channel) delivered.push(command);
      return send.call(this, name, command, ...args);
    };
    try {
      for(const envelope of envelopes.values()) ipcMain.emit(channel, ...envelope);
    } finally {
      if(descriptor) Object.defineProperty(target, 'send', descriptor);
      else delete target.send;
    }
    return delivered;
  });
}

/** Drives replay of the real native workspace messages from the Main Window. */
function installNativeWorkspaceEvents({ main }, restore) {
  const invoke = action => main.evaluate(action =>
    require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_WORKSPACE_EVENTS', action), action);
  restore(() => invoke('restore'));
  return { arm: () => invoke('arm'), state: () => invoke('state'), replay: () => invoke('replay') };
}

exports.installNativeWorkspaceEventsHost = installNativeWorkspaceEventsHost;
exports.installNativeWorkspaceEvents = installNativeWorkspaceEvents;
