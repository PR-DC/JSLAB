/**
 * @file Isolated Electron browser driver for application GUI integration tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for dev gui test browser operations.
 */
class PRDC_JSLAB_DEV_GUI_TEST_BROWSER_HELPER {

  /**
   * Waits for an isolated process's DevTools port file.
   * @param {string} profile Profile folder.
   * @param {ChildProcess} child Browser process.
   * @returns {Promise<number>} Local CDP port.
   */
  static async waitForPort(profile, child) {
    var deadline = Date.now() + 25000;
    while(Date.now() < deadline) {
      if(child.exitCode !== null) {
        throw new Error('Browser exited with ' + child.exitCode);
      }
      var filename = path.join(profile, 'DevToolsActivePort');
      if(fs.existsSync(filename)) {
        try {
          var port = Number(fs.readFileSync(filename, 'utf8').split(/\r?\n/)[0]);
          if(port > 0) {
            return port;
          }
        } catch(error) {
          // Chrome can still hold this file while publishing its port on Windows.
          if(!['EBUSY', 'EACCES', 'ENOENT'].includes(error.code)) {
            throw error;
          }
        }
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('Browser did not publish a DevTools port.');
  }

  /**
   * Starts the bundled Electron browser with its own profile and a local build.
   * @param {string|Object} site Static build folder or a test-owned loopback site with a base URL.
   * @param {Function} [logRuntime] Receives stdout and stderr from the browser process.
   * @returns {Promise<Object>} Browser and cleanup function.
   */
  static async startBrowser(site, logRuntime) {
    var profile_root = path.resolve(__dirname, '../../temp');
    fs.mkdirSync(profile_root, { recursive: true });
    var profile = fs.mkdtempSync(path.join(profile_root, 'jslab-browser-tests-'));
    var requests = [];
    const assetResponses = new Map();
    const omittedDocumentHeaders = new Map();
    var { server, base } = typeof site === 'string' ? await PRDC_JSLAB_DEV_WEB_SERVER.listen(site, {
      onRequest: url => requests.push(url),
      respond: (request, response) => {
        const omitted = omittedDocumentHeaders.get(request.url);
        if(omitted) {
          const setHeader = response.setHeader;
          response.setHeader = function(name, value) {
            return omitted.has(name.toLowerCase()) ? this : setHeader.call(this, name, value);
          };
        }
        const entry = assetResponses.get(request.url.split('?', 1)[0]);
        if(!entry) return false;
        entry.count++;
        response.writeHead(503, { 'Cache-Control': 'no-store' }).end();
        return true;
      }
    }) : site;
    var env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const gpu_arguments = process.argv.includes('--test-hardware-gpu') ? [] : ['--use-angle=swiftshader'];
    var child = cp.spawn(require('electron'), [path.join(__dirname, '../../js/dev/start-web.js'), '--gui-test-url=' + base,
      '--gui-parent-pid=' + process.pid,
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      '--disable-background-networking', '--disable-component-update', '--remote-debugging-port=0',
      ...gpu_arguments, '--no-sandbox', '--user-data-dir=' + profile],
    { env, stdio: ['ignore', logRuntime ? 'pipe' : 'ignore', 'pipe'] });
    const drained = new Promise(resolve => child.once('close', resolve));
    var stderr = '';
    const appendRuntime = logRuntime?.fork?.() ?? logRuntime;
    if(appendRuntime) {
      child.stdout.on('data', data => appendRuntime(data, 'stdout'));
      child.stdout.on('end', () => appendRuntime.finish?.('stdout'));
      child.stderr.on('end', () => appendRuntime.finish?.('stderr'));
    }
    child.stderr.on('data', data => {
      appendRuntime?.(data);
      stderr = (stderr + data).slice(-5000);
    });
    var browser = new PRDC_JSLAB_GUI_TEST_BROWSER();
    async function cleanup() {
      try {
        await browser.send('Browser.close');
      } catch(error) {}
      await browser.close();
      if(child.exitCode === null && child.signalCode === null) {
        child.kill();
      }
      await Promise.race([drained, new Promise(resolve => setTimeout(resolve, 3000).unref())]);
      if(server) await new Promise(resolve => server.close(resolve));
      var target = path.resolve(profile);
      if(path.dirname(target) !== profile_root || !path.basename(target).startsWith('jslab-browser-tests-')) {
        throw new Error('Unexpected browser profile path');
      }
      await fs.promises.rm(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
    }
    try {
      var port = await PRDC_JSLAB_DEV_GUI_TEST_BROWSER_HELPER.waitForPort(profile, child);
      var page = await PRDC_JSLAB_DEV_GUI_TEST_BROWSER_HELPER.waitForPage(port, child);
      await browser.connect(page.webSocketDebuggerUrl);
      await browser.waitFor(() => document.readyState === 'complete' && document.visibilityState === 'visible',
        'initial browser window visible');
      await browser.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await browser.installCoverage();
      const withUnavailableAsset = async (pathname, action) => {
        const entry = { count: 0 };
        assetResponses.set(pathname, entry);
        try {
          await action(() => entry.count);
        } finally {
          assetResponses.delete(pathname);
        }
      };
      const withOmittedDocumentHeaders = async (url, names, action) => {
        const { pathname, search } = new URL(url);
        const request = pathname + search;
        omittedDocumentHeaders.set(request, new Set(names.map(name => name.toLowerCase())));
        try {
          return await action();
        } finally {
          omittedDocumentHeaders.delete(request);
        }
      };
      return { browser, base, requests, cleanup, withUnavailableAsset, withOmittedDocumentHeaders };
    } catch(err) {
      await cleanup();
      throw new Error(err.message + '\nBrowser: ' + stderr);
    }
  }

  /**
   * Waits for Electron to create the browser window after opening its CDP port.
   * @param {number} port CDP port.
   * @param {ChildProcess} child Electron process.
   * @returns {Promise<Object>} Initial page target.
   */
  static async waitForPage(port, child) {
    const deadline = Date.now() + 15000;
    while(Date.now() < deadline && child.exitCode === null) {
      const response = await fetch('http://127.0.0.1:' + port + '/json/list');
      const targets = await response.json();
      const page = targets.find(target => target.type === 'page');
      if(page) return page;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('Electron did not open the GUI test window.');
  }
}

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_DEV_WEB_SERVER } = require('../../js/dev/web-server');

/**
 * Minimal CDP client using Node's standard WebSocket implementation.
 */
class PRDC_JSLAB_GUI_TEST_BROWSER {
  static OBSERVED_EVENTS = new Set([
    'Debugger.paused', 'Emulation.virtualTimeBudgetExpired', 'Fetch.requestPaused', 'Input.dragIntercepted', 'Page.fileChooserOpened',
    'Page.frameNavigated', 'Page.javascriptDialogOpening', 'Target.attachedToTarget', 'Tracing.tracingComplete'
  ]);

  /** Detects uncaught exceptions and other errors even when the producer omitted an error level. */
  static isDiagnostic(text) {
    return /^[^\S\r\n]*(?:(?:[\w.]*Error|error|ERROR|Exception|FATAL)(?: \[[\w-]+\])?:|Uncaught\s+|Unhandled(?:PromiseRejection(?:Warning)?| rejection)\b)/m.test(text) ||
      /^\[CODE-0\](?:\[[^\]\r\n]+\])* Error:|^\[CODE-1\](?:\[[^\]\r\n]+\])* Render gone error:/m.test(text);
  }

  /** Formats thrown browser library objects whose DevTools description is only a class name. */
  static formatException(details) {
    const exception = details.exception;
    const message = exception?.preview?.properties?.find(property => property.name === 'message')?.value;
    const description = exception?.description || details.text;
    if(!message || description?.includes(message)) return description;
    const frames = details.stackTrace?.callFrames || [];
    return [message, ...frames.map(frame =>
      '    at ' + (frame.functionName || '(anonymous)') + ' (' + frame.url + ':' +
      (frame.lineNumber + 1) + ':' + (frame.columnNumber + 1) + ')')].join('\n');
  }

  /**
   * Initializes the gui browser instance.
   */
  constructor() {
    this.sequence = 0;
    this.pending = new Map();
    this.events = [];
    this.recorded_events = 0;
    this.event_methods = [];
    this.frame_contexts = new Map();
    this.binding_observers = new Map();
    this.console_listeners = new Set();
    this.errors = [];
    this.command_window_errors = [];
    this.command_window_listeners = new Set();
  }

  /**
   * Connects.
   * @param {string} url Url.
   * @returns {Promise<void>}
   */
  async connect(url) {
    this.socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      this.socket.onopen = resolve;
      this.socket.onerror = reject;
    });
    this.socket.onmessage = event => {
      var packet = JSON.parse(event.data);
      if(packet.id && this.pending.has(packet.id)) {
        var request = this.pending.get(packet.id);
        this.pending.delete(packet.id);
        clearTimeout(request.timer);
        if(packet.error) {
          request.reject(new Error(JSON.stringify(packet.error), { cause: packet.error }));
        } else {
          request.resolve(packet.result);
        }
      } else if(packet.method === 'Runtime.bindingCalled' && packet.params.name === '__JSLAB_GUI_COMMAND_MESSAGE__') {
        try {
          const message = JSON.parse(packet.params.payload);
          if(message.type !== 'data-out' && (message.level === 'error' || PRDC_JSLAB_GUI_TEST_BROWSER.isDiagnostic(message.text))) {
            this.command_window_errors.push(message.text);
          }
          this.log_command_window(message);
          for(const listener of this.command_window_listeners) listener(message);
        } catch(error) {
          this.errors.push({ text: String(error?.stack || error) });
        }
      } else if(packet.method === 'Runtime.bindingCalled' && this.binding_observers.has(packet.params.name)) {
        this.binding_observers.get(packet.params.name)(packet.params.payload);
      } else if(packet.method === 'Runtime.consoleAPICalled' && this.console_listeners.size) {
        for(const listener of this.console_listeners) listener(packet.params);
      } else {
        this._recordEvent(packet);
        if(packet.method === 'Runtime.exceptionThrown') {
          this.errors.push(packet.params.exceptionDetails);
        }
      }
    };
    this.socket.onclose = event => {
      for(const request of this.pending.values()) {
        clearTimeout(request.timer);
        request.reject(new Error('CDP socket closed: ' + event.code));
      }
      this.pending.clear();
    };
    await this.send('Runtime.enable');
    await this.send('Page.enable');
  }

  /** Retains active frame contexts and the recent protocol events that a test can await. */
  _recordEvent(packet) {
    const { method, params, sessionId } = packet;
    if(!method) return;
    this.event_methods.push(method);
    if(this.event_methods.length > 30) this.event_methods.shift();
    if(!sessionId) {
      if(method === 'Runtime.executionContextCreated' && params.context.auxData?.isDefault && params.context.auxData.frameId) {
        this.frame_contexts.set(params.context.auxData.frameId, params.context.id);
      } else if(method === 'Runtime.executionContextDestroyed') {
        for(const [frame, context] of this.frame_contexts) {
          if(context === params.executionContextId) this.frame_contexts.delete(frame);
        }
      } else if(method === 'Runtime.executionContextsCleared') {
        this.frame_contexts.clear();
      } else if(method === 'Page.frameDetached') {
        this.frame_contexts.delete(params.frameId);
      }
    }
    if(method === 'Runtime.executionContextDestroyed' || method === 'Runtime.executionContextsCleared') {
      for(const [id, request] of this.pending) {
        if(request.contextId === undefined || request.sessionId !== sessionId ||
            method === 'Runtime.executionContextDestroyed' && request.contextId !== params.executionContextId) continue;
        this.pending.delete(id);
        clearTimeout(request.timer);
        const error = new Error('CDP execution context closed during Runtime.evaluate');
        error.code = 'CDP_CONTEXT_CLOSED';
        request.reject(error);
      }
    }
    if(!PRDC_JSLAB_GUI_TEST_BROWSER.OBSERVED_EVENTS.has(method)) return;
    this.recorded_events++;
    this.events.push(packet);
    if(this.events.length > 256) this.events.shift();
  }

  /** Returns an event checkpoint that stays valid when older entries are dropped. */
  eventCheckpoint() {
    return this.recorded_events;
  }

  /** Returns retained protocol events received after the supplied checkpoint. */
  eventsSince(checkpoint) {
    const oldest = this.recorded_events - this.events.length;
    return this.events.slice(Math.max(0, checkpoint - oldest));
  }

  /** Receives renderer fixture messages even while a window or frame is closing. */
  async watchBinding(name, receive, restore) {
    if(this.binding_observers.has(name)) throw Error('Duplicate GUI binding ' + name);
    this.binding_observers.set(name, receive);
    restore?.(async () => {
      this.binding_observers.delete(name);
      if(this.socket?.readyState === WebSocket.OPEN) await this.send('Runtime.removeBinding', { name });
    });
    await this.send('Runtime.addBinding', { name });
  }

  /** Observes actual Chromium console calls in the selected renderer. */
  async observeConsole(receive, frame_selector) {
    const context = frame_selector ? await this._frameContext(frame_selector) : undefined;
    if(frame_selector && context === undefined) throw Error('Missing frame for console observation');
    const listener = event => {
      if(!frame_selector || event.executionContextId === context) receive(event);
    };
    this.console_listeners.add(listener);
    return () => this.console_listeners.delete(listener);
  }

  /**
   * Sends a browser protocol command with a bounded response deadline.
   * @param {string} method Protocol method.
   * @param {Object} [params] Protocol arguments.
   * @param {number} [timeout_ms=10000] Response deadline in milliseconds.
   * @param {string} [session_id] Attached target session, if the command targets a child.
   * @returns {Promise}
   */
  send(method, params = {}, timeout_ms = 10000, session_id) {
    if(this.socket?.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP socket is not open: ' + method));
    }
    var id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const deadline = new Error();
      var timer = setTimeout(() => {
        this.pending.delete(id);
        deadline.message = 'CDP timeout: ' + method + ' events=' + JSON.stringify(this.event_methods);
        reject(deadline);
      }, timeout_ms);
      const contextId = method === 'Runtime.evaluate' ? params.contextId : undefined;
      this.pending.set(id, { resolve, reject, timer, sessionId: session_id, contextId });
      this.socket.send(JSON.stringify({ id, method, params, sessionId: session_id }));
    });
  }

  /**
   * Evaluates.
   * @param {*} fun Fun.
   * @param {*} args Args.
   * @returns {Promise<*>}
   */
  evaluate(fun, ...args) {
    return this._evaluateInContext(undefined, fun, args);
  }

  /** Evaluates a function directly in the selected Chromium JavaScript context. */
  async _evaluateInContext(contextId, fun, args, includeCommandLineAPI = false) {
    var expression = fun;
    if(typeof fun === 'function') {
      let source = fun.toString();
      if(/^(async\s+)?[\w$]+\s*\(/.test(source) && !/^(async\s+)?function\b/.test(source) && !/^async\s*\(/.test(source)) {
        source = source.replace(/^(async\s+)?/, '$1function ');
      }
      expression = '(' + source + ')(...' + JSON.stringify(args) + ')';
    }
    var result = await this.send('Runtime.evaluate', { contextId, expression, awaitPromise: true,
      returnByValue: true, userGesture: true, includeCommandLineAPI }, 120000);
    if(result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception && result.exceptionDetails.exception.description || result.exceptionDetails.text);
    }
    return result.result.value;
  }

  /** Counts listeners registered on a real DOM element through Chromium's console API. */
  async eventListenerCount(selector, type, frame_selector) {
    const context = frame_selector ? await this._frameContext(frame_selector) : undefined;
    if(frame_selector && context === undefined) throw Error('Missing frame for ' + selector);
    return this._evaluateInContext(context, (selector, type) => {
      const element = document.querySelector(selector);
      if(!element) throw Error('Missing element ' + selector);
      return getEventListeners(element)[type]?.length ?? 0;
    }, [selector, type], true);
  }

  /**
   * Waits for for.
   * @param {*} fun Fun.
   * @param {*} [description] Description.
   * @param {number} [timeout] Timeout.
   * @param {...*} args Arguments passed to the condition.
   * @returns {Promise<*>} First truthy result of the condition.
   */
  waitFor(fun, description, timeout, ...args) {
    return this._waitFor(() => this.evaluate(fun, ...args), description, timeout);
  }

  /** Waits for a value from a top-level or frame-specific browser evaluation. */
  async _waitFor(evaluate, description = 'browser condition', timeout = 20000) {
    var deadline = Date.now() + timeout;
    let lastTransient;
    while(Date.now() < deadline) {
      try {
        const value = await evaluate();
        if(value) return value;
      } catch(error) {
        const protocol = error.cause;
        // A frame can navigate after the driver finds its DOM node or execution context.
        if(protocol?.code !== -32000 || !['Could not find node with given id', 'Cannot find context with specified id',
          'Execution context was destroyed.'].includes(protocol.message)) throw error;
        lastTransient = error;
      }
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw new Error('Timed out: ' + description + '\n' + JSON.stringify(this.errors), { cause: lastTransient });
  }

  /**
   * Resizes the real GUI window and waits for its content viewport.
   * @param {number} width Content width.
   * @param {number} height Content height.
   * @returns {Promise<void>}
   */
  async resizeViewport(width, height) {
    this.viewport_resized = true;
    await this._setViewport([width, height]);
  }

  /** Makes room for GUI controls while preserving a larger native viewport. */
  async ensureViewport(width, height) {
    const [current_width, current_height] = await this.nativeContentSize();
    if(current_width < width || current_height < height) {
      await this.resizeViewport(Math.max(current_width, width), Math.max(current_height, height));
    }
  }

  /**
   * Restores the real window geometry after a resize scenario.
   * @returns {Promise<void>}
   */
  async restoreViewport() {
    if(!this.viewport_resized) return;
    this.viewport_resized = false;
    if(this.socket?.readyState === WebSocket.OPEN) await this._setViewport(null);
  }

  /** Reads the real window's content bounds without resizing it. */
  async nativeContentSize() {
    return this._requestNativeViewport();
  }

  /**
   * Waits for the renderer to report the native window's content bounds.
   * @param {*} size
   * @returns {Promise<void>}
   */
  async _setViewport(size) {
    const viewport = await this._requestNativeViewport(size);
    await this.waitFor(([width, height]) => innerWidth === width && innerHeight === height,
      'native viewport resize', 10000, viewport);
  }

  /** Queries the native window or applies a requested viewport size. */
  async _requestNativeViewport(size) {
    return this.evaluate(([size]) => {
      if(window.__JSLAB_GUI_TEST_VIEWPORT__) return window.__JSLAB_GUI_TEST_VIEWPORT__(size);
      return require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_VIEWPORT', size);
    }, size === undefined ? [] : [size]);
  }

  /**
   * Navigates to a page.
   * @param {string} url Destination URL.
   * @returns {Promise<void>}
   */
  async navigate(url) {
    const first_event = this.eventCheckpoint();
    const navigation = await this.send('Page.navigate', { url });
    if(navigation.errorText) throw new Error(navigation.errorText);
    if(!navigation.loaderId) return;
    const deadline = Date.now() + 20000;
    while(this.socket?.readyState === WebSocket.OPEN && Date.now() < deadline) {
      if(this.eventsSince(first_event).some(event => event.method === 'Page.frameNavigated' &&
          event.params.frame.id === navigation.frameId && event.params.frame.loaderId === navigation.loaderId)) return;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw new Error('Navigation did not commit: ' + url);
  }

  /** Runs an action after a real reload pauses at the first statement of its startup script. */
  async withPausedReload(script_selector, action) {
    const url = await this.evaluate(selector => document.querySelector(selector).src, script_selector);
    await this.send('Debugger.enable');
    let paused = false;
    try {
      const { breakpointId } = await this.send('Debugger.setBreakpointByUrl', { url, lineNumber: 0 });
      const first_event = this.eventCheckpoint();
      await this.send('Page.reload');
      await this._waitFor(() => this.eventsSince(first_event).some(event =>
        event.method === 'Debugger.paused' && event.params.hitBreakpoints?.includes(breakpointId)),
      'reloading pauses at ' + url);
      paused = true;
      await this.send('Debugger.removeBreakpoint', { breakpointId });
      return await action();
    } finally {
      if(this.socket?.readyState === WebSocket.OPEN) {
        try {
          if(paused) await this.send('Debugger.resume');
        } finally {
          await this.send('Debugger.disable');
        }
      }
    }
  }

  /** Holds a real lazy-loading script before the browser requests it. */
  async withAssetRequestGate(url, action) {
    const key = 'jslab-test-asset-gate-' + randomUUID();
    const release = () => this.evaluate(key => globalThis[key]?.(), key);
    await this.evaluate((key, url) => {
      const head = document.head;
      const descriptor = Object.getOwnPropertyDescriptor(head, 'appendChild');
      const append = head.appendChild;
      const waiting = [];
      const resume = globalThis[key] = () => {
        if(descriptor) Object.defineProperty(head, 'appendChild', descriptor);
        else delete head.appendChild;
        delete globalThis[key];
        for(const node of waiting) append.call(head, node);
      };
      head.appendChild = function(node) {
        if(node.localName !== 'script' || node.src !== url) return Reflect.apply(append, this, arguments);
        waiting.push(node);
        resume.waiting = true;
        return node;
      };
    }, key, url);
    try {
      return await action({
        wait: () => this.waitFor(key => globalThis[key]?.waiting, 'the browser queues ' + url, 15000, key),
        release
      });
    } finally {
      await release();
    }
  }

  /** Holds a real document navigation until the scenario finishes. */
  async withDocumentRequestGate(url, action) {
    const checkpoint = this.eventCheckpoint();
    await this.send('Fetch.enable', { patterns: [{ urlPattern: url, resourceType: 'Document', requestStage: 'Request' }] });
    try {
      return await action(() => this._waitFor(() => this.eventsSince(checkpoint)
        .some(event => event.method === 'Fetch.requestPaused' && event.params.request.url === url),
      'the browser starts the document request for ' + url, 15000));
    } finally {
      await this.send('Fetch.disable');
    }
  }

  /**
   * Clicks a control using the browser's mouse input.
   * @param {string} selector Control selector.
   * @param {string} [frame_selector] Same-origin iframe containing the control.
   * @param {string} [button='left'] Mouse button.
   * @param {number} [count=1] Number of consecutive clicks.
   * @param {number} [modifiers=0] Chromium modifier mask.
   * @param {boolean} [background=false] Click the control's empty upper edge.
   * @param {number} [horizontal=0.5] Fraction of the control's width where the pointer lands.
   * @returns {Promise<void>}
   */
  async click(selector, frame_selector = null, button = 'left', count = 1, modifiers = 0, background = false, horizontal = 0.5) {
    const point = await this._controlPoint(selector, frame_selector, horizontal, background);
    for(let clickCount = 1; clickCount <= count; clickCount++) {
      await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button, clickCount, modifiers });
      await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button, clickCount, modifiers });
    }
  }

  /**
   * Locates a point on a visible control in page coordinates.
   * @param {string} selector Control selector.
   * @param {string|null} frame_selector Same-origin frame, when needed.
   * @param {number} [horizontal=0.5] Horizontal position within the control.
   * @param {boolean} [background=false] Use the unobstructed upper edge of the control.
   * @param {number} [vertical=0.5] Fraction of the control's height where the pointer lands.
   * @returns {Promise<Object>} Page coordinates that hit the control.
   */
  async _controlPoint(selector, frame_selector, horizontal = 0.5, background = false, vertical = 0.5) {
    return this.waitFor((selector, frame_selector, horizontal, background, vertical) => {
      const frames = [];
      let scope = document;
      for(const frameSelector of [frame_selector].flat().filter(Boolean)) {
        const frame = scope?.querySelector(frameSelector);
        if(!frame?.contentDocument) return;
        frames.unshift(frame);
        scope = frame.contentDocument;
      }
      var element = scope?.querySelector(selector);
      if(!element) return;
      element.scrollIntoView({ block: 'center' });
      const points = [];
      if(!background && ['path', 'line'].includes(element.localName) && typeof element.getPointAtLength === 'function') {
        const transform = element.getScreenCTM();
        if(transform) {
          const length = element.getTotalLength();
          for(const fraction of [horizontal, 0.25, 0.75, 0.1, 0.9]) {
            points.push(element.getPointAtLength(length * fraction).matrixTransform(transform));
          }
        }
      }
      for(const rect of element.getClientRects()) {
        if(!rect.width || !rect.height) continue;
        points.push({ x: rect.left + rect.width * horizontal, y: rect.top + (background ? 2 : rect.height * vertical) });
      }
      for(let { x, y } of points) {
        const hit = scope.elementFromPoint(x, y);
        if(background ? hit !== element : !element.contains(hit)) continue;
        let unobstructed = true;
        for(const frame of frames) {
          const frameRect = frame.getBoundingClientRect();
          x += frameRect.left + frame.clientLeft;
          y += frameRect.top + frame.clientTop;
          if(frame.ownerDocument.elementFromPoint(x, y) !== frame) {
            unobstructed = false;
            break;
          }
        }
        if(unobstructed) return { x, y };
      }
    }, 'clickable control ' + selector, 5000, selector, frame_selector, horizontal, background, vertical);
  }

  /**
   * Drags a control to the right portion of another control using native mouse events.
   * @param {string} source Control to drag.
   * @param {string} destination Drop target.
   * @param {string|null} [frame_selector=null] Same-origin frame, when needed.
   * @returns {Promise<void>} Pointer release.
   */
  async dragAfter(source, destination, frame_selector = null) {
    await this.dragTo(source, destination, frame_selector, 0.85);
  }

  /**
   * Drags between rendered controls using native mouse events.
   * @param {string} source Control where dragging starts.
   * @param {string} destination Control where the pointer is released.
   * @param {string|null} [frame_selector=null] Same-origin frame, when needed.
   * @param {number} [horizontal=0.5] Horizontal target position as a fraction of its width.
   * @returns {Promise<void>} Pointer release.
   */
  async dragTo(source, destination, frame_selector = null, horizontal = 0.5) {
    const to = await this._controlPoint(destination, frame_selector, horizontal);
    await this.withPointerDrag(source, async (move, from) => {
      for(let step = 1; step <= 8; step++) {
        await move((to.x - from.x) * step / 8, (to.y - from.y) * step / 8);
      }
    }, {}, frame_selector);
  }

  /**
   * Starts an HTML drag with the mouse and delivers Chromium's drag data to the drop target.
   * @param {string} source Draggable element.
   * @param {string} destination Drop target.
   * @param {Object} options Drop position, optional hover action, and whether to cancel the drag.
   * @param {string|null} [frame_selector=null] Same-origin frame containing the controls.
   * @returns {Promise<void>} Completion of the drop.
   */
  async dragElement(source, destination, { vertical = 0.5, onDragOver, cancel = false } = {}, frame_selector = null) {
    const from = await this._controlPoint(source, frame_selector);
    const firstEvent = this.eventCheckpoint();
    await this.send('Input.setInterceptDrags', { enabled: true });
    try {
      await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...from });
      await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1 });
      const point = { ...from };
      try {
        for(const offset of [6, 15]) {
          point.y = from.y + offset;
          await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point, button: 'left', buttons: 1 });
        }
        const data = await this._waitFor(() => this.eventsSince(firstEvent)
          .find(event => event.method === 'Input.dragIntercepted')?.params.data, 'Chromium starts dragging ' + source, 5000);
        try {
          Object.assign(point, await this._controlPoint(destination, frame_selector, 0.5, false, vertical));
          for(const type of ['dragEnter', 'dragOver']) await this.send('Input.dispatchDragEvent', { type, ...point, data });
          await onDragOver?.();
          await this.send('Input.dispatchDragEvent', { type: cancel ? 'dragCancel' : 'drop', ...point, data });
        } catch(error) {
          await this.send('Input.dispatchDragEvent', { type: 'dragCancel', ...point, data });
          throw error;
        }
      } finally {
        await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
      }
    } finally {
      await this.send('Input.setInterceptDrags', { enabled: false });
    }
  }

  /** Delivers OS files through Chromium's drag events at the rendered drop target. */
  async dropFiles(selector, files, frame_selector = null) {
    const point = await this._controlPoint(selector, frame_selector);
    const data = { items: [], files, dragOperationsMask: 1 };
    for(const type of ['dragEnter', 'dragOver', 'drop']) {
      await this.send('Input.dispatchDragEvent', { type, ...point, data });
    }
  }

  /**
   * Holds the primary button while a scenario moves the pointer and checks the UI.
   * @param {string} selector Control to drag.
   * @param {Function} action Receives a move function taking offsets from the press point.
   * @param {Object} [options] Pointer origin options.
   * @param {string|null} [frame_selector=null] Same-origin frame containing the control.
   * @returns {Promise<void>} Completion of the drag and button release.
   */
  async withPointerDrag(selector, action, { background = false, modifiers = 0 } = {}, frame_selector = null) {
    const from = await this._controlPoint(selector, frame_selector, 0.5, background);
    let point = from;
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1, modifiers });
    try {
      const move = async (dx, dy) => {
        point = { x: from.x + dx, y: from.y + dy };
        await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point, buttons: 1, modifiers });
      };
      await action(move, from);
    } finally {
      await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1, modifiers });
    }
  }

  /**
   * Sends a touch swipe to a rendered control using Chromium's input pipeline.
   * @param {string} selector Control at the start of the swipe.
   * @param {number} dx Horizontal offset in CSS pixels.
   * @param {number} dy Vertical offset in CSS pixels.
   * @param {Object} [options] Whether to cancel the gesture after moving.
   * @param {string|string[]|null} [frame_selector=null] Frames containing the control.
   * @returns {Promise<void>} Completion of the swipe or its cancellation.
   */
  async swipeTouch(selector, dx, dy, { cancel = false } = {}, frame_selector = null) {
    const { x, y } = await this._controlPoint(selector, frame_selector);
    const sendTouch = (type, touchPoints = []) => this.send('Input.dispatchTouchEvent', { type, touchPoints });
    await sendTouch('touchStart', [{ x, y }]);
    let completed = false;
    try {
      await sendTouch('touchMove', [{ x: x + dx, y: y + dy }]);
      completed = true;
    } finally {
      await sendTouch(cancel || !completed ? 'touchCancel' : 'touchEnd');
    }
  }

  /**
   * Advances Chromium's scheduler in an isolated browser target, then pauses its virtual clock.
   * @param {number} milliseconds Time budget to deliver to the browser scheduler.
   * @returns {Promise<void>} Completion of the time budget.
   */
  async advanceVirtualTime(milliseconds) {
    const start = this.eventCheckpoint();
    await this.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: milliseconds });
    await this._waitFor(() => this.eventsSince(start).some(event =>
      event.method === 'Emulation.virtualTimeBudgetExpired'), 'Chromium finishes advancing virtual time');
  }

  /** Records native Chromium trace events while an action runs. */
  async trace(categories, action) {
    const start = this.eventCheckpoint();
    await this.send('Tracing.start', {
      traceConfig: { includedCategories: categories }, transferMode: 'ReturnAsStream'
    });
    let events;
    try {
      await action();
    } finally {
      await this.send('Tracing.end');
      const { params } = await this._waitFor(() => this.eventsSince(start).find(event =>
        event.method === 'Tracing.tracingComplete'), 'Chromium finishes collecting the trace');
      events = await this._readTrace(params.stream);
    }
    return events;
  }

  /** Reads and releases Chromium's trace stream. */
  async _readTrace(handle) {
    const chunks = [];
    try {
      let result;
      do {
        result = await this.send('IO.read', { handle });
        chunks.push(Buffer.from(result.data, result.base64Encoded ? 'base64' : 'utf8'));
      } while(!result.eof);
    } finally {
      await this.send('IO.close', { handle });
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')).traceEvents;
  }

  /** Moves the pointer over a control with no mouse button held. */
  async hover(selector, frame_selector = null) {
    const point = await this._controlPoint(selector, frame_selector);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point, buttons: 0 });
  }

  /**
   * Scrolls over a rendered control through Chromium's mouse wheel input.
   * @param {string} selector Control under the pointer.
   * @param {number} deltaY Vertical scroll distance in pixels.
   * @param {string|null} [frame_selector=null] Managed iframe containing the control.
   * @returns {Promise<void>} Input delivery.
   */
  async scroll(selector, deltaY, frame_selector = null) {
    const point = await this._controlPoint(selector, frame_selector);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...point, deltaX: 0, deltaY });
  }

  /**
   * Activates a control with the middle mouse button.
   * @param {string} selector Control selector.
   * @param {string|null} [frame_selector=null] Same-origin frame, when needed.
   * @returns {Promise<void>} Pointer release.
   */
  async middleClick(selector, frame_selector = null) {
    await this.click(selector, frame_selector, 'middle');
  }

  /**
   * Activates a control with a double-click.
   * @param {string} selector Control selector.
   * @param {Object} [options] Target options.
   * @param {boolean} [options.background=false] Click the control's empty upper edge.
   * @param {string|null} [frame_selector=null] Managed iframe containing the control.
   * @returns {Promise<void>}
   */
  async doubleClick(selector, { background = false, horizontal = 0.5 } = {}, frame_selector = null) {
    await this.click(selector, frame_selector, 'left', 2, 0, background, horizontal);
  }

  /**
   * Opens a control's context menu with the right mouse button.
   * @param {string} selector Control selector.
   * @param {Object} [options] Optional horizontal position within the control.
   * @param {string|null} [frame_selector=null] Managed iframe containing the control.
   * @returns {Promise<void>}
   */
  async rightClick(selector, { horizontal = 0.5 } = {}, frame_selector = null) {
    await this.click(selector, frame_selector, 'right', 1, 0, false, horizontal);
  }

  /**
   * Clicks a control while holding Shift.
   * @param {string} selector Control selector.
   * @param {string|null} [frame_selector=null] Managed iframe containing the control.
   * @returns {Promise<void>}
   */
  async shiftClick(selector, frame_selector = null) {
    await this.click(selector, frame_selector, 'left', 1, 8);
  }

  /**
   * Waits for a control to become visible or disappear in the window or a managed frame.
   * @param {string} selector Control selector.
   * @param {boolean} [visible=true] Expected visibility.
   * @param {string|null} [frame_selector=null] Managed iframe containing the control.
   * @param {number} [timeout_ms=5000] Time allowed for the UI transition.
   * @returns {Promise<void>} Completion of the transition.
   */
  async waitVisible(selector, visible = true, frame_selector = null, timeout_ms = 5000) {
    await this.waitFor((selector, visible, frame_selector) => {
      const scope = [frame_selector].flat().filter(Boolean).reduce((doc, frame) =>
        doc?.querySelector(frame)?.contentDocument, document);
      const element = scope?.querySelector(selector);
      const shown = !!element?.getClientRects().length &&
        scope.defaultView.getComputedStyle(element).visibility !== 'hidden';
      return shown === visible;
    }, selector + (visible ? ' visible' : ' hidden'), timeout_ms, selector, visible, frame_selector);
  }

  /**
   * Waits for the app to move keyboard focus to a control.
   * @param {string} selector Control selector.
   * @param {string|null} [frame_selector=null] Managed iframe containing the control.
   * @returns {Promise<void>} Completion of the focus change.
   */
  async waitFocused(selector, frame_selector = null) {
    await this.waitFor((selector, frame_selector) => {
      const scope = [frame_selector].flat().filter(Boolean).reduce((doc, frame) =>
        doc?.querySelector(frame)?.contentDocument, document);
      return !!scope?.activeElement?.matches(selector);
    }, selector + ' focused', 5000, selector, frame_selector);
  }

  /**
   * Sends a key to the focused control using Chromium input events.
   * @param {string} key Keyboard event key, such as Enter or Escape.
   * @param {number} [modifiers=0] Chromium modifier mask.
   * @param {string} [text] Text to type through the key's normal input event.
   * @returns {Promise<void>} Completion of the key press.
   */
  async press(key, modifiers = 0, text) {
    await this.withKeyHeld(key, () => {}, modifiers, text);
  }

  /** Keeps a real key pressed during an action and releases it on failure. */
  async withKeyHeld(key, action, modifiers = 0, text) {
    const code = key === ' ' ? 'Space' : key.length === 1 ? 'Key' + key.toUpperCase() : key;
    const key_code = ({ Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, PageUp: 33, PageDown: 34, End: 35, Home: 36,
      ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 })[key] ||
      (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(key) ? Number(key.slice(1)) + 111 : 0) ||
      (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
    const event = { key, code, modifiers, windowsVirtualKeyCode: key_code };
    await this.send('Input.dispatchKeyEvent', { ...event, type: text ? 'keyDown' : 'rawKeyDown', text });
    try {
      return await action();
    } finally {
      await this.send('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
    }
  }

  /**
   * Enters text into the focused editor or input through Chromium.
   * @param {string} text Text to enter.
   * @returns {Promise<void>}
   */
  async type(text) {
    await this.send('Input.insertText', { text });
  }

  /**
   * Replaces a text field through Chromium input events.
   * @param {string} selector Input or textarea selector.
   * @param {string} value Text to enter.
   * @param {string|null} [frame_selector=null] Managed iframe containing the input.
   * @returns {Promise<void>} Completion of the input event.
   */
  async fill(selector, value, frame_selector = null) {
    await this.waitVisible(selector, true, frame_selector);
    await this.evaluate((selector, frame_selector) => {
      const scope = [frame_selector].flat().filter(Boolean).reduce((doc, frame) =>
        doc.querySelector(frame).contentDocument, document);
      const input = scope.querySelector(selector);
      input.focus();
      input.select();
    }, selector, frame_selector);
    if(value) await this.type(value);
    else await this.press('Backspace');
  }

  /**
   * Changes a single-select control using the keyboard.
   * @param {string} selector Select control.
   * @param {string} value Option value.
   * @param {string|null} [frame_selector=null] Managed iframe containing the control.
   * @returns {Promise<void>}
   */
  async selectOption(selector, value, frame_selector = null) {
    await this.waitVisible(selector, true, frame_selector);
    const evaluate = frame_selector ? this.frame(frame_selector).evaluate : this.evaluate.bind(this);
    const selection = focus => evaluate((selector, value, focus) => {
      const select = document.querySelector(selector);
      const options = [...select.options].filter(option => !option.disabled);
      const target = options.findIndex(option => option.value === value);
      if(target < 0) throw Error('Missing selectable option ' + value);
      if(focus) select.focus();
      return { target, current: options.findIndex(option => option.selected) };
    }, selector, value, focus);
    let { target, current } = await selection(true);
    while(current !== target) {
      const expected = current + Math.sign(target - current);
      await this.press(expected > current ? 'ArrowDown' : 'ArrowUp');
      await this._waitFor(async () => (await selection(false)).current === expected,
        'the select moves one option toward ' + value, 5000);
      // A change handler may replace the select before the next keypress.
      ({ target, current } = await selection(true));
    }
  }

  /** Opens a native file input through the visible control and supplies its selected files. */
  async chooseFiles(control, files, frame_selector = null) {
    await this.withFileChooser(files, () => this.click(control, frame_selector));
  }

  /**
   * Supplies local files to the real chooser opened by a GUI action.
   * @param {string[]} files Local files to select, or an empty array to cancel.
   * @param {Function} open Starts the GUI action without waiting for the chooser result.
   * @returns {Promise<void>} Completion of the simulated selection or cancellation.
   */
  async withFileChooser(files, open) {
    await this.withFileChooserControl(async waitForChooser => {
      await open();
      await (await waitForChooser()).select(files);
    });
  }

  /** Retains each real input so a scenario can deliver a selection after cancellation. */
  async withFileChooserControl(action) {
    const start = this.eventCheckpoint();
    const seen = new Set();
    const inputs = [];
    await this.send('Page.setInterceptFileChooserDialog', { enabled: true });
    try {
      await action(async () => {
        const chooser = await this._waitFor(() => this.eventsSince(start).find(event =>
          event.method === 'Page.fileChooserOpened' && event.params.backendNodeId && !seen.has(event)), 'the file chooser opens');
        seen.add(chooser);
        const { backendNodeId } = chooser.params;
        const { object: { objectId } } = await this.send('DOM.resolveNode', { backendNodeId });
        inputs.push(objectId);
        const evaluateInput = async fun => {
          const { result, exceptionDetails } = await this.send('Runtime.callFunctionOn', {
            objectId,
            functionDeclaration: fun.toString(),
            returnByValue: true
          });
          if(exceptionDetails) throw Error(PRDC_JSLAB_GUI_TEST_BROWSER.formatException(exceptionDetails));
          return result?.value;
        };
        return {
          connected: () => evaluateInput(function() { return this.isConnected; }),
          select: files => files.length ? this.send('DOM.setFileInputFiles', { files, objectId }) :
            evaluateInput(function() {
              this.dispatchEvent(new this.ownerDocument.defaultView.Event('cancel', { bubbles: true }));
            })
        };
      });
    } finally {
      try {
        await Promise.all(inputs.map(objectId => this.send('Runtime.releaseObject', { objectId })));
      } finally {
        await this.send('Page.setInterceptFileChooserDialog', { enabled: false });
      }
    }
  }

  /** Resolves a frame or nested frame path to its active default context. */
  async _frameContext(selector) {
    const find = selectors => {
      let frame;
      let scope = document;
      for(const selector of selectors) {
        frame = scope?.querySelector(selector);
        scope = frame?.contentDocument;
      }
      return frame;
    };
    const expression = '(' + find + ')(' + JSON.stringify([selector].flat()) + ')';
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression });
    if(exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    if(!result.objectId) return;
    try {
      const { node } = await this.send('DOM.describeNode', { objectId: result.objectId });
      return this.frame_contexts.get(node.frameId);
    } finally {
      await this.send('Runtime.releaseObject', { objectId: result.objectId }).catch(error => {
        if(error.cause?.code !== -32000) throw error;
      });
    }
  }

  /**
   * Provides the same control operations for a managed Web window as the native GUI client.
   * @param {string|string[]} selector Same-origin iframe selector or path of nested selectors.
   * @returns {Object} Scoped GUI client.
   */
  frame(selector) {
    const evaluate = async (fun, ...args) => {
      const context = await this._frameContext(selector);
      if(context !== undefined) return this._evaluateInContext(context, fun, args);
    };
    return {
      frame: child => this.frame([selector, child].flat()),
      evaluate,
      watchBinding: (name, receive, restore) => this.watchBinding(name, receive, restore),
      observeConsole: receive => this.observeConsole(receive, selector),
      eventListenerCount: (control, type) => this.eventListenerCount(control, type, selector),
      waitFor: (fun, description, timeout_ms, ...args) =>
        this._waitFor(() => evaluate(fun, ...args), description, timeout_ms),
      click: control => this.click(control, selector),
      middleClick: control => this.middleClick(control, selector),
      dragAfter: (source, destination) => this.dragAfter(source, destination, selector),
      dragTo: (source, destination) => this.dragTo(source, destination, selector),
      dragElement: (source, destination, options) => this.dragElement(source, destination, options, selector),
      dropFiles: (control, files) => this.dropFiles(control, files, selector),
      withPointerDrag: (source, action, options) => this.withPointerDrag(source, action, options, selector),
      swipeTouch: (control, dx, dy, options) => this.swipeTouch(control, dx, dy, options, selector),
      hover: control => this.hover(control, selector),
      scroll: (control, deltaY) => this.scroll(control, deltaY, selector),
      doubleClick: (control, options) => this.doubleClick(control, options, selector),
      rightClick: (control, options) => this.rightClick(control, options, selector),
      shiftClick: control => this.shiftClick(control, selector),
      waitVisible: (control, visible = true, timeout_ms) => this.waitVisible(control, visible, selector, timeout_ms),
      waitFocused: control => this.waitFocused(control, selector),
      fill: (control, value) => this.fill(control, value, selector),
      selectOption: (control, value) => this.selectOption(control, value, selector),
      chooseFiles: (control, files) => this.chooseFiles(control, files, selector),
      type: text => this.type(text),
      press: (key, modifiers, text) => this.press(key, modifiers, text),
      withKeyHeld: (key, action, modifiers) => this.withKeyHeld(key, action, modifiers)
    };
  }

  /**
   * Records handler hits on the driver so navigation cannot erase coverage.
   * @returns {Promise<void>}
   */
  async installCoverage() {
    const binding = '__JSLAB_GUI_COVERAGE_HIT__';
    this.coverageHits = new Set();
    await this.watchBinding(binding, id => this.coverageHits.add(id));
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const recorded = new Set();
      globalThis.__JSLAB_GUI_HIT__ = function(id) {
        try {
          if(window !== top && typeof top.__JSLAB_GUI_HIT__ === 'function') return top.__JSLAB_GUI_HIT__(id);
        } catch {}
        if(recorded.has(id)) return;
        recorded.add(id);
        globalThis[${JSON.stringify(binding)}](id);
      };
      if(window === top) {
        const workerCoverage = new BroadcastChannel('jslab-gui-handler-coverage');
        workerCoverage.onmessage = event => globalThis.__JSLAB_GUI_HIT__(event.data);
      }
    ` });
  }

  /**
   * Collects Command Window messages at emission time, including across page reloads.
   * @param {Function} log Appends a transcript record.
   * @returns {Promise<void>}
   */
  async watchCommandWindow(log) {
    this.log_command_window = log;
    const install = function() {
      const installed = Symbol.for('jslab.gui.commandWindowMonitor');
      if(window !== window.top || globalThis[installed]) return;
      globalThis[installed] = true;
      const monitor = () => {
        const main = globalThis.jslab_web?.main || (typeof win_main !== 'undefined' && win_main);
        const command_window = main?.command_window;
        if(!command_window) {
          setTimeout(monitor, 10);
          return;
        }
        const template = document.createElement('template');
        const report = (type, markup, raw, repeat = 1) => {
          const html = typeof markup === 'string' ? markup : '';
          const level = html.startsWith('<span class="error">') ? 'error' :
            html.startsWith('<span class="warn">') ? 'warning' : 'message';
          let text = raw;
          if(typeof text !== 'string') {
            template.innerHTML = html;
            text = template.content.textContent;
          }
          const payload = JSON.stringify({ time: new Date().toISOString(), type, level, text });
          for(let count = 0; count < repeat; count++) globalThis.__JSLAB_GUI_COMMAND_MESSAGE__(payload);
        };
        for(const entry of command_window.log) report(entry.class, entry.html, entry.data, entry.repeat_count);
        const addMessage = command_window.addMessage;
        command_window.addMessage = function(type, markup, raw, merge_messages) {
          const result = addMessage.call(this, type, markup, raw, merge_messages);
          report(type, markup, raw);
          return result;
        };
      };
      monitor();
    };
    await this.send('Runtime.addBinding', { name: '__JSLAB_GUI_COMMAND_MESSAGE__' });
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + install.toString() + ')()' });
    await this.evaluate(install);
  }

  /**
   * Closes.
   * @returns {Promise<void>}
   */
  async close() {
    if(this.socket) {
      this.socket.close();
    }
    for(const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error('Browser closed'));
    }
    this.pending.clear();
  }
}


exports.PRDC_JSLAB_GUI_TEST_BROWSER = PRDC_JSLAB_GUI_TEST_BROWSER;
exports.startBrowser = PRDC_JSLAB_DEV_GUI_TEST_BROWSER_HELPER.startBrowser;
exports.waitForPort = PRDC_JSLAB_DEV_GUI_TEST_BROWSER_HELPER.waitForPort;
