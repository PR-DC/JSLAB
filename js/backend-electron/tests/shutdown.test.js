/**
 * @file Electron application shutdown with active sandbox resources
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');
const { createServer } = require('node:http');
const { PRDC_JSLAB_CLI_SESSION } = require('../../cli/session');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();

tests.add('closing all figures settles if the workspace is cleared during the close', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const NativePromise = runtime._Promise;
      const figures = runtime.inter.figures;
      let release;
      const closing = new NativePromise(resolve => { release = resolve; });
      figures.open_figures[42] = { close() { delete figures.open_figures[42]; return closing; } };
      const closed = close('all');
      runtime.clear();
      release(true);
      let timer;
      try {
        return await NativePromise.race([
          NativePromise.resolve(closed).then(results => results[0] === true),
          new NativePromise(resolve => { timer = runtime._setTimeout(() => resolve(false), 250); })
        ]);
      } finally {
        runtime._clearTimeout(timer);
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 45000 });

tests.add('desktop map close disposes Leaflet and a reopened map ignores markers from its old window', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const NativePromise = runtime._Promise;
      const windows = runtime.inter.windows;
      const map = await webmap('data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=');
      const first = map.wid;
      const old = map.addMarker(44, 20);
      let stale_updates = 0, close_notifications = 0;
      windows.getWindow(first).onClosed = () => { close_notifications++; };
      old.leaflet_obj.on('move', () => { stale_updates++; });
      let unloaded, timer;
      const disposed = new NativePromise(resolve => { unloaded = resolve; });
      map.leaflet_obj.once('unload', () => unloaded(true));
      try {
        if(!await windows.closeWindow(first)) throw Error('Map close request was declined.');
        const removed = await NativePromise.race([
          disposed, new NativePromise(resolve => { timer = runtime._setTimeout(() => resolve(false), 2000); })
        ]);
        if(!removed || map.ready) throw Error('Map close status: ' + JSON.stringify({ removed, ready: map.ready }));
        await map.createWindow();
        if(map.wid === first || !map.ready) throw Error('Map did not reopen.');
        const fresh = map.addMarker(45, 21);
        old.setPosition(50, 25);
        fresh.setPosition(46, 22);
        return close_notifications === 1 && stale_updates === 0 && fresh.leaflet_obj.getLatLng().lat === 46;
      } finally {
        runtime._clearTimeout(timer);
        await windows.closeWindow(map.wid);
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
    const log = await fs.readFile(path.join(session.profile, 'JSLAB.log'), 'utf8');
    assert.ok(!/Object has been destroyed|uncaughtException/.test(log), log);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 45000 });

tests.add('desktop Simulate sends a cancellation reply when workspace clear stops animation startup', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const NativePromise = runtime._Promise;
      const env = runtime.inter.env;
      const ipc = require('electron').ipcRenderer;
      const send = ipc.send;
      const open = env._openSimulateAnimation;
      const id = 4242;
      let started, reply, timer;
      const opening = new NativePromise(resolve => { started = resolve; });
      const response = new NativePromise(resolve => { reply = resolve; });
      env._openSimulateAnimation = () => new NativePromise(resolve => {
        runtime.inter.execution.signal().addEventListener('abort', () => resolve(false), { once: true });
        started();
      });
      ipc.send = function(channel, ...args) {
        if(channel === 'JSLAB_SIMULATE_WORKSPACE_RESULT' && args[0]?.id === id) reply(args[0]);
        else return send.call(this, channel, ...args);
      };
      try {
        ipc.emit('SandboxWindow', {}, 'simulate-animation', { id, data: {} });
        await opening;
        runtime.clear();
        const message = await NativePromise.race([
          response, new NativePromise(resolve => { timer = runtime._setTimeout(resolve, 300); })
        ]);
        return message?.success === true && message.value === false && !env._simulate_animation_requests.has(id);
      } finally {
        runtime._clearTimeout(timer);
        ipc.send = send;
        env._openSimulateAnimation = open;
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown', 'simulate'], timeout_ms: 45000 });

tests.add('desktop Simulate reuses its scene loader after the first workspace is cleared', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const NativePromise = runtime._Promise;
      const env = runtime.inter.env;
      const append = document.head.appendChild;
      let script, loads = 0, creates = 0, timer;
      document.head.appendChild = function(node) {
        if(node.id !== 'jslab-simulate-scene-loader') return append.call(this, node);
        script = node;
        loads++;
        return node;
      };
      try {
        const signal = runtime.inter.execution.signal();
        const retired = env._createSimulateScene('old', [], {}, {}, signal).then(() => false, error => error.name === 'AbortError');
        runtime.clear();
        const active = env._createSimulateScene('new', [], {});
        script.dispatchEvent(new CustomEvent('module-ready', { detail: { PRDC_OMJSL_SCENE: {
          create(xml) { creates++; return xml; }
        } } }));
        const settled = NativePromise.all([retired, active]).then(([aborted, scene]) =>
          aborted && scene === 'new' && loads === 1 && creates === 1);
        return await NativePromise.race([
          settled, new NativePromise(resolve => { timer = runtime._setTimeout(() => resolve(false), 350); })
        ]);
      } finally {
        runtime._clearTimeout(timer);
        document.head.appendChild = append;
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown', 'simulate'], timeout_ms: 45000 });

tests.add('desktop Simulate can finish its native scene download after workspace clear', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const NativePromise = runtime._Promise;
      const env = runtime.inter.env;
      const xhr = XMLHttpRequest.prototype;
      const { open, send } = xhr;
      const manifest_requests = new WeakSet();
      let started, timer;
      const reading = new NativePromise(resolve => { started = resolve; });
      xhr.open = function(method, url, ...args) {
        if(String(url).endsWith('/openmodelica-jslab/manifest.json')) manifest_requests.add(this);
        return open.call(this, method, url, ...args);
      };
      xhr.send = function(...args) {
        if(manifest_requests.has(this)) {
          started(() => send.apply(this, args));
          return;
        }
        return send.apply(this, args);
      };
      try {
        const signal = runtime.inter.execution.signal();
        const first = env._createSimulateScene('<visualization/>', [0], {}, {}, signal)
          .then(scene => { scene.dispose(); return false; }, error => {
            if(error.name !== 'AbortError') throw error;
            return true;
          });
        void first.catch(() => {});
        const resume = await reading;
        runtime.clear();
        const active = env._scene_module.then(module => module.PRDC_OMJSL_SCENE.initialize());
        resume();
        const settled = NativePromise.all([first, active]).then(([aborted, module]) =>
          aborted && typeof module.JslabScene === 'function');
        return await NativePromise.race([
          settled, new NativePromise(resolve => { timer = runtime._setTimeout(() => resolve(false), 1500); })
        ]);
      } finally {
        runtime._clearTimeout(timer);
        xhr.open = open;
        xhr.send = send;
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown', 'simulate'], timeout_ms: 45000 });

tests.add('desktop Simulate camera zoom continues after workspace clear leaves the figure open', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const view = new EventTarget();
      const doc = Object.assign(new EventTarget(), { defaultView: view });
      const frames = [];
      view.requestAnimationFrame = callback => frames.push(callback);
      const scene = { aspectmode: 'manual', aspectratio: { x: 1.35, y: 1.35, z: 1.35 },
        _scene: { glplot: { getAspectratio: () => ({ x: 1, y: 1, z: 1 }) } } };
      let layouts = 0, release;
      const plot = {
        plot_cont: { _fullLayout: { scene } },
        relayout() { layouts++; }
      };
      const figure = { dom: doc, context: { plot }, _disposeAnimation() {} };
      const simulate = runtime.inter.env._getSimulate();
      const original = simulate.jsl;
      simulate.jsl = { _Promise: runtime._Promise, inter: { gui: { async animationControls() { return {}; } } } };
      try {
        await simulate._configureSimulateAnimation({}, figure, { fid: 1, traces: [] }, { time: [0] }, {},
          () => true, cleanup => { release = cleanup; });
        frames.shift()();
        runtime.clear();
        scene.aspectratio = null;
        view.dispatchEvent(new Event('resize'));
        await new runtime._Promise(resolve => runtime._setTimeout(resolve, 0));
        if(frames.length !== 1) return false;
        frames.shift()();
        return layouts === 1;
      } finally {
        release?.();
        simulate.jsl = original;
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown', 'simulate'], timeout_ms: 45000 });

tests.add('desktop OpenModelica releases its session when the workspace is cleared during close', async function(assert) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'jslab-om-close-'));
  const file = path.join(folder, 'compiler.port');
  const build = path.join(folder, 'build');
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await fs.writeFile(file, 'fixture');
    await fs.mkdir(build);
    await fs.writeFile(path.join(build, 'result.mat'), 'fixture');
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const NativePromise = runtime._Promise;
      const link = runtime.context.om_link;
      const original = link.jsl;
      let stopped = 0, closed = 0, timer;
      const owner = link._session = { file: ${JSON.stringify(file)}, controller: new AbortController(),
        build_directories: new Set([${JSON.stringify(build)}]),
        child: {}, requester: { close() { closed++; } } };
      owner.unregister = runtime.addForCleanup(owner, () => link._closeSession(owner));
      link.jsl = { _Promise: NativePromise, inter: { env: {
        _stopOwnedSubprocess(child) { if(child === owner.child) stopped++; }
      } } };
      try {
        const closing = link.close();
        runtime.clear();
        const settled = await NativePromise.race([
          closing.then(() => true),
          new NativePromise(resolve => { timer = runtime._setTimeout(() => resolve(false), 750); })
        ]);
        if(!settled || stopped !== 1 || closed !== 1 || link._session) {
          throw Error(JSON.stringify({ settled, stopped, closed, session: !!link._session }));
        }
        return true;
      } finally {
        runtime._clearTimeout(timer);
        link.jsl = original;
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
    await assert.rejects(fs.access(file), /ENOENT/);
    await assert.rejects(fs.access(build), /ENOENT/);
  } finally {
    try {
      await session.close();
    } finally {
      await fs.rm(file, { force: true });
      await fs.rm(build, { recursive: true, force: true });
      await fs.rmdir(folder);
    }
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 45000 });

tests.add('desktop serial cleanup waits for native close and shares overlapping requests', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const { SerialPortMock } = require('serialport');
      const NativePromise = runtime._Promise;
      let release;
      const gate = new NativePromise(resolve => { release = resolve; });
      let port;
      try {
        SerialPortMock.binding.createPort('JSLAB-serial-shutdown');
        port = connectSerialPorts('JSLAB-serial-shutdown', 9600, { binding: SerialPortMock.binding, autoOpen: false });
        await new NativePromise((resolve, reject) => port.open(error => error ? reject(error) : resolve()));
        const close = port.port.close.bind(port.port);
        let calls = 0;
        port.port.close = async () => { calls++; await gate; return close(); };
        const closePort = runtime.inter.serial_device._close_requests.get(port);
        let finished = false;
        const first = closePort();
        const second = runtime.doCleanup().then(() => { finished = true; });
        await new NativePromise(resolve => runtime._setTimeout(resolve, 0));
        if(finished || calls !== 1) throw Error('Serial cleanup did not wait for the active native close.');
        release();
        await NativePromise.all([first, second]);
        return finished && calls === 1 && !port.isOpen && runtime.cleanup_registry.length === 0;
      } finally {
        release();
        if(port?.isOpen) await new NativePromise(resolve => port.close(resolve));
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown', 'serial'], timeout_ms: 45000 });

tests.add('desktop spreadsheet cleanup settles when workspace clear overlaps the COM shutdown reply', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const NativePromise = runtime._Promise;
      const link = runtime.context.excel_link;
      let started, timer, ended = 0;
      const requested = new NativePromise(resolve => { started = resolve; });
      const host = link._host = { exitCode: null, stdin: {
        write(payload) { started(JSON.parse(payload)); },
        end() { ended++; }
      } };
      link.active = true;
      link._unregister_cleanup = runtime.addForCleanup(host, () => link._cleanup(host));
      try {
        const closing = link._cleanup(host);
        const request = await requested;
        runtime.clear();
        host.exitCode = 0;
        link._onStdout(JSON.stringify({ id: request.id, ok: true }) + '\\n');
        return await NativePromise.race([
          closing.then(() => request.method === 'shutdown' && !link.active &&
            !link._host && !link._shutdown && !link._pending.size && ended === 1),
          new NativePromise(resolve => { timer = runtime._setTimeout(() => resolve(false), 750); })
        ]);
      } finally {
        runtime._clearTimeout(timer);
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 45000 });

tests.add('desktop FreeCAD cancels a pending TCP request when the workspace is cleared', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const NativePromise = runtime._Promise;
      const link = runtime.context.freecad_link;
      const { createServer } = require('node:net');
      const { once } = require('node:events');
      let received, socket, timer;
      const requested = new NativePromise(resolve => { received = resolve; });
      const server = createServer(connection => {
        socket = connection;
        socket.once('data', received);
      });
      try {
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const starting = link.start(null, { host: '127.0.0.1', port: server.address().port });
        await requested;
        const disconnected = once(socket, 'close');
        runtime.clear();
        return await NativePromise.race([
          NativePromise.all([starting, disconnected]).then(() => !link.loaded && !link._session),
          new NativePromise(resolve => { timer = runtime._setTimeout(() => resolve(false), 750); })
        ]);
      } finally {
        runtime._clearTimeout(timer);
        socket?.destroy();
        if(server.listening) await new NativePromise(resolve => server.close(resolve));
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 45000 });

tests.add('desktop symbolic script loading remains available after workspace clear', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const NativePromise = runtime._Promise;
      const env = runtime.inter.env;
      const append = document.head.appendChild;
      const previous = globalThis.loadPyodide;
      const symbolic = runtime.context.sym;
      const symbolic_lifetime = runtime.inter.sym._runtime.lifetime.signal;
      let script, loads = 0, timer, shadowed_cleanup = false;
      document.head.appendChild = function(node) {
        if(!node.src?.endsWith('/pyodide.js')) return append.call(this, node);
        script = node;
        loads++;
        return node;
      };
      try {
        const first = env._loadPyodide({ marker: 'first' });
        runtime.context.sym = { clear: () => { shadowed_cleanup = true; } };
        runtime.clear();
        if(!symbolic_lifetime.aborted || shadowed_cleanup) throw Error('Workspace clear bypassed the symbolic backend.');
        const next = env._loadPyodide({ marker: 'next' });
        globalThis.loadPyodide = options => options.marker;
        script.onload();
        const settled = NativePromise.all([first, next]).then(([first_value, next_value]) =>
          first_value === 'first' && next_value === 'next' && loads === 1 && globalThis.loadPyodide === previous);
        return await NativePromise.race([
          settled, new NativePromise(resolve => { timer = runtime._setTimeout(() => resolve(false), 350); })
        ]);
      } finally {
        runtime._clearTimeout(timer);
        document.head.appendChild = append;
        globalThis.loadPyodide = previous;
        runtime.context.sym = symbolic;
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown', 'symbolic'], timeout_ms: 45000 });

tests.add('desktop symbolic factory leaves no global when its classic script arrives after clear', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const { PRDC_JSLAB_SYMBOLIC_MATH: loader } = require(runtime.app_path + '/js/sandbox/sym-math.js');
      const url = new URL('file:///symbolic-export-fixture.js');
      const append = document.head.appendChild;
      let pending_script;
      document.head.appendChild = function(node) {
        if(node.src !== url.href) return append.call(this, node);
        pending_script = node;
        return node;
      };
      try {
        const loading = loader._loadSymbolicFactory(url, 'createJslabGiac');
        runtime.clear();
        const classic_script = document.createElement('script');
        classic_script.textContent = 'var createJslabGiac = () => 42;';
        append.call(document.head, classic_script);
        classic_script.remove();
        pending_script.onload();
        const factory = await loading;
        return factory() === 42 && !Object.hasOwn(globalThis, 'createJslabGiac');
      } finally {
        document.head.appendChild = append;
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown', 'symbolic'], timeout_ms: 45000 });

tests.add('Electron presentation server stops when its last preview or editor closes', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 20 });
  try {
    await session.start();
    const folder = path.join(session.profile, 'shared-presentation');
    const opened = await session.execute('evaluate_code', { code: `
      const project_path = ${JSON.stringify(folder)};
      createPresentation(project_path, {}, false);
      const editor_view = await editPresentation(project_path, 'online');
      const presentation_view = await openPresentation(project_path, 'online');
      const preview_url = presentation_view.document.getElementById('webview').getAttribute('src');
      await getWindow(presentation_view.wid).close();
      preview_url;
    ` });
    assert.ok(opened.success, opened.error);
    const url = new URL('keepalive', opened.value.preview.replace(/^'|'$/g, ''));
    assert.equal((await fetch(url, { signal: AbortSignal.timeout(2000) })).status, 204);
    const closed = await session.execute('evaluate_code', { code: 'await getWindow(editor_view.wid).close();' });
    assert.ok(closed.success, closed.error);
    await assert.rejects(fetch(url, { signal: AbortSignal.timeout(2000) }), /fetch failed/);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown', 'presentation'], timeout_ms: 45000 });

tests.add('Electron presentation PDF export settles when a preview closes during capture', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const fixtures = [];
    for(const shouldClose of [false, true]) {
      const name = shouldClose ? 'closed-preview' : 'printed-preview';
      const folder = path.join(session.profile, name);
      await fs.mkdir(folder);
      await fs.writeFile(path.join(folder, 'index.html'), `<!doctype html>
        <main id="slide">Presentation test</main>
        <script>
          globalThis.presentation = {
            config: { slide_width: 640, slide_height: 360 },
            total_slides: 1, slides: [document.getElementById('slide')],
            _interpolateAllSlides() {}, setSlide() {},
            waitForSlideReadyForCapture() {
              if(!${shouldClose}) return Promise.resolve(true);
              setTimeout(() => window.close(), 10);
              return new Promise(() => {});
            }
          };
        </script>`);
      fixtures.push({ folder, pdf: path.join(folder, name + '.pdf') });
    }
    const result = await session.execute('evaluate_code', { code: `
      await presentationToPdf(${JSON.stringify(fixtures[0].folder)}, false);
      await presentationToPdf(${JSON.stringify(fixtures[1].folder)}, false);
      true;
    ` });
    assert.ok(result.success, result.error);
    assert.equal((await fs.readFile(fixtures[0].pdf)).subarray(0, 5).toString(), '%PDF-');
    await assert.rejects(fs.stat(fixtures[1].pdf), /ENOENT/);
    const log = await fs.readFile(path.join(session.profile, 'JSLAB.log'), 'utf8');
    assert.ok(!/Object has been destroyed|uncaughtException/.test(log), log);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 60000 });

tests.add('clearing the workspace closes a presentation PDF preview waiting for video', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const folder = path.join(session.profile, 'stalled-video');
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, 'index.html'), `<!doctype html>
      <main id="slide"><video preload="none"></video></main>
      <script>
        globalThis.presentation = {
          config: { slide_width: 640, slide_height: 360 },
          total_slides: 1, slides: [document.getElementById('slide')],
          _interpolateAllSlides() {}, setSlide() {}
        };
      </script>`);
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const runtime = jsl;
      const NativePromise = runtime._Promise;
      const presentation = runtime.inter.presentation;
      const waitForVideo = presentation._waitForVideo;
      let start, timer;
      const waiting = new NativePromise(resolve => { start = resolve; });
      presentation._waitForVideo = function(...args) {
        const pending = waitForVideo.apply(this, args);
        start();
        return pending;
      };
      try {
        const capture = presentationToPdf(${JSON.stringify(folder)}, false);
        await waiting;
        runtime.clear();
        const closed = await NativePromise.race([
          capture.then(() => true),
          new NativePromise(resolve => { timer = runtime._setTimeout(() => resolve(false), 1500); })
        ]);
        return closed && Object.keys(runtime.inter.windows.open_windows).length === 0;
      } finally {
        runtime._clearTimeout(timer);
        presentation._waitForVideo = waitForVideo;
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
    await assert.rejects(fs.stat(path.join(folder, 'stalled-video.pdf')), /ENOENT/);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown', 'presentation'], timeout_ms: 45000 });

tests.add('Electron replacement plot draws and retires playback while its old draw is stalled', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `
      const oldPlot = plot({ id: 'body', x: [0, 1], y: [0, 1] });
      const owner = getFigure(oldPlot.fid);
      let firstFrameHadPlot = false;
      const controls = await animationControls(oldPlot.fid, {
        time: [0, 1],
        onFrame() { firstFrameHadPlot = owner.context.plot.plot_cont?.data?.[0]?.id === 'body'; }
      });
      if(!firstFrameHadPlot) throw Error('The first animation frame ran before the plot was ready');
      const view = owner.context;
      const renderer = view.plot;
      const plotlyApi = view.Plotly;
      const oldContainer = renderer.plot_cont;
      oldContainer.setAttribute('data-fixture-retiring', 'true');
      let entered, failOldDraw;
      let restyles = 0;
      const started = new Promise(resolve => { entered = resolve; });
      try {
        const holdDraw = (container, ...args) => {
          restyles++;
          if(!container.hasAttribute('data-fixture-retiring')) return plotlyApi.restyle(container, ...args);
          return new Promise((_resolve, reject) => { failOldDraw = reject; entered(); });
        };
        view.Plotly = Object.create(plotlyApi, { restyle: { value: holdDraw } });
        if(view.Plotly.restyle !== holdDraw) throw Error('Plotly restyle fixture could not install');
        oldPlot.updateById({ id: 'body', y: [1, 2] });
        await Promise.race([started, waitMSeconds(4000).then(() => {
          if(!failOldDraw) throw Error('Plotly did not start the old restyle ' + JSON.stringify({
            restyles, id: oldContainer.data?.[0]?.id, queued: renderer.update_queue.size, removed: oldPlot._removed
          }));
        })]);
        figure();
        const replacement = plot({ id: 'body', x: [0, 1], y: [10, 20] }, { fid: oldPlot.fid });
        await replacement.ready;
        if(replacement.fid !== oldPlot.fid || !controls._disposed || renderer.plot_cont.hasAttribute('data-fixture-retiring')) {
          throw Error('Replacement did not retire its previous plot and controls');
        }
        replacement.updateById({ id: 'body', y: [30, 40] });
        const deadline = Date.now() + 4000;
        while(renderer.plot_cont.data[0].y[0] !== 30 && Date.now() < deadline) await waitMSeconds(20);
        if(renderer.plot_cont.data[0].y[0] !== 30) throw Error('Old restyle blocked the replacement draw');
      } finally {
        view.Plotly = plotlyApi;
        failOldDraw?.(Error('The old fixture draw was retired'));
      }
      await waitMSeconds(20);
      true;
    ` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
    const log = await fs.readFile(path.join(session.profile, 'JSLAB.log'), 'utf8');
    assert.ok(!/old fixture draw was retired|Object has been destroyed|uncaughtException/.test(log), log);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 60000 });

tests.add('Electron figure exports succeed and an in-flight capture releases on close', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 20 });
  try {
    await session.start();
    const files = Object.fromEntries(['png', 'pdf', 'json', 'import.json', 'retired.png'].map(name => [name, path.join(session.profile, 'figure.' + name)]));
    const result = await session.execute('evaluate_code', { code: `
      const figurePlot = plot({ id: 'export', x: [0, 1], y: [0, 1] });
      await figurePlot.ready;
      const figures = jsl.inter.figures;
      const figure = figures.getFigure(figurePlot.fid);
      let close_notifications = 0;
      getWindow(figure.wid).onClosed = () => { close_notifications++; };
      await figures.saveFigure(figure.fid, ${JSON.stringify(files.png)}, [320, 240]);
      await figures.saveFigure(figure.fid, ${JSON.stringify(files.pdf)}, [320, 240]);
      figurePlot.updateById({ id: 'export', y: [2, 3] });
      await figures.saveFigure(figure.fid, ${JSON.stringify(files.json)});
      const view = figure.context;
      const drawing = view.plot.fromJSON({ data: [{ x: [0, 1], y: [17, 23] }] });
      const saving = figures.saveFigure(figure.fid, ${JSON.stringify(files['import.json'])});
      await Promise.all([drawing, saving]);
      const plotlyApi = view.Plotly;
      let rejectCapture;
      let exporting;
      try {
        view.Plotly = Object.create(plotlyApi, { toImage: { value: () =>
          new Promise((_resolve, reject) => { rejectCapture = reject; }) } });
        exporting = figures.saveFigure(figure.fid, ${JSON.stringify(files['retired.png'])});
        if(!rejectCapture) throw Error('The stalled capture did not start');
      } finally {
        view.Plotly = plotlyApi;
      }
      await figure.close();
      if(close_notifications !== 1 || figures.getFigure(figure.fid)) {
        throw Error('Figure close did not retire the figure and notify its window callback');
      }
      await exporting;
      rejectCapture(Error('retired figure capture'));
      await waitMSeconds(20);
    ` });
    assert.ok(result.success, result.error);
    assert.deepEqual(Array.from((await fs.readFile(files.png)).subarray(0, 4)), [137, 80, 78, 71]);
    assert.equal((await fs.readFile(files.pdf)).subarray(0, 5).toString(), '%PDF-');
    assert.deepEqual(JSON.parse(await fs.readFile(files.json, 'utf8')).data[0].y, [2, 3]);
    assert.deepEqual(JSON.parse(await fs.readFile(files['import.json'], 'utf8')).data[0].y, [17, 23]);
    await assert.rejects(fs.stat(files['retired.png']), /ENOENT/);
    const log = await fs.readFile(path.join(session.profile, 'JSLAB.log'), 'utf8');
    assert.ok(!/retired figure capture|Object has been destroyed|uncaughtException/.test(log), log);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 60000 });

tests.add('Electron keeps a presentation editor registered when close is canceled', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 20 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `
      await (async () => {
        const windows = jsl.inter.windows;
        const id = openWindow('presentation-editor.html');
        const owner = getWindow(id);
        await owner.ready;
        const view = owner.context;
        await windows._waitForWindowCondition(id, () => !!view.presentation_editor);
        const editor = view.presentation_editor;
        editor.hasUnsavedChanges = () => true;
        const accepted = await owner.close();
        if(accepted !== false || getWindow(id) !== owner) throw Error('Close request retired the open editor');
        await windows._waitForWindowCondition(id, () => editor.close_requested);
        view.document.getElementById('close-dialog-cancel').click();
        if(editor.close_requested || getWindow(id) !== owner) throw Error('Cancel did not leave the editor open');
        await owner.close();
        await windows._waitForWindowCondition(id, () => editor.close_requested);
        view.document.getElementById('close-dialog-discard').click();
        const deadline = Date.now() + 4000;
        while(getWindow(id) && Date.now() < deadline) await waitMSeconds(20);
        if(getWindow(id)) throw Error('Confirmed close did not retire the editor');
        return true;
      })();
    ` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 60000 });

tests.add('Electron closes a loading window and settles readiness while a replacement opens', async function(assert) {
  const server = createServer();
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 12 });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    await session.start();
    const page = path.join(session.profile, 'slow-window.html');
    const missingPage = path.join(session.profile, 'missing-window.html');
    await fs.writeFile(page, '<script src="http://127.0.0.1:' + server.address().port + '/hold.js"></script>');
    const requested = once(server, 'request', { signal: AbortSignal.timeout(10000) });
    void requested.catch(() => {});
    const opened = await session.execute('evaluate_code', { code: `
      const loadingWindowId = openWindow(${JSON.stringify(page)});
      const loadingWindow = getWindow(loadingWindowId);
      const loadingWindowResult = loadingWindow.ready.then(() => 'ready', () => 'closed');
      true;
    ` });
    assert.ok(opened.success, opened.error);
    const [request, response] = await requested;
    assert.equal(request.url, '/hold.js');
    assert.equal(response.writableEnded, false);
    const closed = await session.execute('evaluate_code', { code: `
      loadingWindow.context.close();
      const replacementWindow = await openWindowBlank();
      let timer;
      const deadline = new Promise(resolve => { timer = setTimeout(() => resolve('timeout'), 3000); });
      const outcome = await Promise.race([loadingWindowResult, deadline]).finally(() => clearTimeout(timer));
      if(outcome !== 'closed' || jsl.inter.windows.open_windows[loadingWindowId]) {
        throw Error('Closed window readiness was not retired: ' + outcome);
      }
      if(!replacementWindow.document || replacementWindow.closed) throw Error('Replacement window was retired');
      replacementWindow.close();
    ` });
    assert.ok(closed.success, closed.error);
    await fs.writeFile(missingPage, 'This fixture is removed before Electron loads it.');
    const failed = await session.execute('evaluate_code', { code: `
      const context = jsl.context;
      const nativeOpen = context.open;
      const missingPage = ${JSON.stringify(missingPage)};
      let failedWindowId;
      try {
        context.open = (file, ...args) => {
          if(file === missingPage) require('node:fs').unlinkSync(missingPage);
          return nativeOpen.call(context, file, ...args);
        };
        failedWindowId = openWindow(missingPage);
      } finally {
        context.open = nativeOpen;
      }
      const failedWindow = getWindow(failedWindowId);
      const loadError = await failedWindow.ready.then(() => '', error => error.message);
      if(!loadError.startsWith('@openWindow: ') || jsl.inter.windows.open_windows[failedWindowId]) {
        throw Error('Failed window did not retire: ' + loadError);
      }
    ` });
    assert.ok(failed.success, failed.error);
    const log = await fs.readFile(path.join(session.profile, 'JSLAB.log'), 'utf8');
    assert.ok(!/Object has been destroyed|uncaughtException/.test(log), log);
  } finally {
    try {
      if(server.listening) await new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
      });
    } finally {
      await session.close();
    }
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 60000 });

tests.add('Electron app close stops active drawing and pending waits before renderer destruction', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true });
  try {
    await session.start();
    const descriptor = path.join(os.tmpdir(), 'jslab-mcp-' + session.child.pid + '.json');
    assert.ok((await fs.stat(descriptor)).isFile());
    const marker = path.join(session.profile, 'shutdown-cleanup.txt');
    const rendererMarker = path.join(session.profile, 'shutdown-renderer-cleanup.txt');
    const exited = once(session.child, 'exit', { signal: AbortSignal.timeout(12000) });
    void exited.catch(() => {});
    const result = await session.execute('evaluate_code', { code: `
      const view = await openCanvas();
      const drawing = view.canvas.getContext('2d');
      const surface = plot({ id: 'body', type: 'mesh3d', x: [0, 1, 0], y: [0, 0, 1],
        z: [0, 0, 1], i: [0], j: [1], k: [2] });
      await surface.ready;
      const plotWindow = getFigure(surface.fid).context;
      const fs = require('node:fs');
      const releasePlot = plotWindow.__JSLAB_RENDERER_CLOSE__;
      plotWindow.__JSLAB_RENDERER_CLOSE__ = () => {
        releasePlot();
        if(plotWindow.plot.closed && fs.readFileSync(${JSON.stringify(marker)}, 'utf8') === 'cleanup ran') {
          fs.writeFileSync(${JSON.stringify(rendererMarker)}, 'plot released');
        }
      };
      setInterval(() => drawing.fillRect(0, 0, 1, 1), 10);
      setInterval(() => surface.updateById({ id: 'body', z: [0, 0, Math.random()] }), 10);
      waitSeconds(60);
      addForCleanup({}, () => require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'cleanup ran'));
      setTimeout(() => require('electron').ipcRenderer.send('MainProcess', 'close-app'), 500);
    ` });
    assert.ok(result.success, result.error);
    const [code, signal] = await exited;
    assert.equal(code, 0);
    assert.equal(signal, null);
    await assert.rejects(fs.stat(descriptor), error => error.code === 'ENOENT');
    assert.equal(await fs.readFile(marker, 'utf8'), 'cleanup ran');
    assert.equal(await fs.readFile(rendererMarker, 'utf8'), 'plot released');
    const log = await fs.readFile(path.join(session.profile, 'JSLAB.log'), 'utf8');
    assert.ok(!/Object has been destroyed|uncaughtException|Wait cancelled/.test(log), log);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 60000 });

tests.add('Electron app close releases a plot when workspace cleanup stalls', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true });
  try {
    await session.start();
    const marker = path.join(session.profile, 'stalled-workspace-cleanup.txt');
    const rendererMarker = path.join(session.profile, 'stalled-workspace-renderer-cleanup.txt');
    const exited = once(session.child, 'exit', { signal: AbortSignal.timeout(12000) });
    void exited.catch(() => {});
    const result = await session.execute('evaluate_code', { code: `
      const surface = plot({ x: [0, 1], y: [0, 1] });
      await surface.ready;
      const view = getFigure(surface.fid).context;
      const fs = require('node:fs');
      const { setTimeout: delay } = require('node:timers/promises');
      const releasePlot = view.__JSLAB_RENDERER_CLOSE__;
      view.__JSLAB_RENDERER_CLOSE__ = async () => {
        await delay(350);
        releasePlot();
        if(view.plot.closed) fs.writeFileSync(${JSON.stringify(rendererMarker)}, 'plot released');
      };
      addForCleanup({}, () => {
        fs.writeFileSync(${JSON.stringify(marker)}, 'cleanup started');
        return new jsl._Promise(() => {});
      });
      setTimeout(() => require('electron').ipcRenderer.send('MainProcess', 'close-app'), 500);
    ` });
    assert.ok(result.success, result.error);
    const [code, signal] = await exited;
    assert.equal(code, 0);
    assert.equal(signal, null);
    assert.equal(await fs.readFile(marker, 'utf8'), 'cleanup started');
    assert.equal(await fs.readFile(rendererMarker, 'utf8').catch(() => undefined), 'plot released');
    const log = await fs.readFile(path.join(session.profile, 'JSLAB.log'), 'utf8');
    assert.ok(!/Object has been destroyed|uncaughtException/.test(log), log);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 60000 });

tests.add('Electron resize and input callbacks deliver from their window and unregister on close', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const script = path.join(session.profile, 'resize-observer.jsl');
    await fs.writeFile(script, `
      const context = await openWindowBlank();
      const node = context.document.createElement('div');
      context.document.body.appendChild(node);
      node.style.width = '100px';
      const widths = [];
      const baseline = jsl.cleanup_registry.length;
      const observer = onResize(node, rect => widths.push(rect.width));
      for(let attempt = 0; attempt < 40 && !widths.includes(100); attempt++) {
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 50));
      }
      if(!widths.includes(100)) throw Error('Resize observer did not deliver from the target window.');
      if(jsl.cleanup_registry.length !== baseline + 1) throw Error('Resize observer cleanup was not registered.');
      const other = context.document.createElement('div');
      context.document.body.appendChild(other);
      observer.observe(other);
      observer.unobserve(node);
      if(jsl.cleanup_registry.length !== baseline + 1) throw Error('Unobserving one target released another target.');
      observer.unobserve(other);
      if(jsl.cleanup_registry.length !== baseline) throw Error('Unobserving the last target retained resize observer cleanup.');
      node.style.width = '130px';
      observer.observe(node);
      for(let attempt = 0; attempt < 40 && !widths.includes(130); attempt++) {
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 50));
      }
      if(!widths.includes(130)) throw Error('Resize observation did not resume.');
      const inputs = [];
      const errors = [];
      let rejectLate;
      const late = new jsl._Promise((_resolve, reject) => { rejectLate = reject; });
      jsl.inter.execution.onAsyncError = details => errors.push(details.message);
      onSliderInput(node, event => {
        inputs.push(event.type);
        if(event.type === 'input') return jsl._Promise.reject(Error('Active GUI input failed'));
        return late;
      });
      node.dispatchEvent(new context.Event('input'));
      node.dispatchEvent(new context.Event('change'));
      if(inputs.join(',') !== 'input,change') throw Error('Managed window input did not reach its handler.');
      for(let attempt = 0; attempt < 40 && !errors.length; attempt++) {
        await new jsl._Promise(resolve => jsl._setTimeout(resolve, 25));
      }
      if(errors.join(',') !== 'Active GUI input failed') throw Error('Unexpected GUI input reports: ' + JSON.stringify(errors));
      if(jsl.cleanup_registry.length !== baseline + 3) throw Error('Window input cleanup was not registered.');
      for(let attempt = 0; attempt < 30; attempt++) addClassMs(node, 'warning', 30000);
      if(!node.classList.contains('warning') || jsl.cleanup_registry.length !== baseline + 4) {
        throw Error('Repeated validation flashes did not share one cleanup registration.');
      }
      await jsl.inter.windows.open_windows[context.wid].close();
      rejectLate(Error('Closed GUI input failed'));
      await new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
      if(errors.length !== 1) throw Error('Closed GUI input reported a late failure.');
      if(jsl.cleanup_registry.length !== baseline) throw Error('Window close retained GUI callbacks or timers.');
    `);
    const result = await session.execute('run_test_file', { path: script, cwd: session.profile });
    assert.ok(result.success, result.error);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 30000 });

tests.add('Electron repeatedly opens previews while closed windows finish releasing', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 25 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const { windows } = jsl.inter;
      const pending_closes = [];
      for(let round = 0; round < 16; round++) {
        const left = windows.getWindow(windows.openWindow('blank.html'));
        const right = windows.getWindow(windows.openWindow('blank.html'));
        await jsl._Promise.all([left.ready, right.ready]);
        pending_closes.push(left.close(), right.close());
      }
      const closed = await jsl._Promise.all(pending_closes);
      if(closed.some(accepted => !accepted)) throw Error('A preview failed to close');
      return Object.keys(windows.open_windows).length;
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, '0');
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 75000 });

tests.add('Electron figure close waits for a slow renderer cleanup after hiding the window', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const marker = path.join(session.profile, 'figure-close-cleanup.txt');
    const result = await session.execute('evaluate_code', { code: `
      const surface = plot({ x: [0, 1], y: [0, 1] });
      await surface.ready;
      const figure = getFigure(surface.fid);
      const view = figure.context;
      const releasePlot = view.__JSLAB_RENDERER_CLOSE__;
      const fs = require('node:fs');
      const { setTimeout: delay } = require('node:timers/promises');
      view.__JSLAB_RENDERER_CLOSE__ = async () => {
        fs.writeFileSync(${JSON.stringify(marker)}, 'started');
        await delay(650);
        releasePlot();
        if(view.plot.closed) fs.writeFileSync(${JSON.stringify(marker)}, 'plot released');
      };
      const closed = await figure.win.close();
      closed && view.closed && fs.readFileSync(${JSON.stringify(marker)}, 'utf8') === 'plot released';
    ` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, 'true', session.diagnostics);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 60000 });

tests.add('Electron sandbox reset releases a live plot before replacing its renderer', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const marker = path.join(session.profile, 'sandbox-reset-cleanup.txt');
    const result = await session.execute('evaluate_code', { code: `
      var reset_fixture_value = 123;
      const surface = plot({ x: [0, 1], y: [0, 1] });
      await surface.ready;
      const plotWindow = getFigure(surface.fid).context;
      const releasePlot = plotWindow.__JSLAB_RENDERER_CLOSE__;
      plotWindow.__JSLAB_RENDERER_CLOSE__ = () => {
        releasePlot();
        if(plotWindow.plot.closed) require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'plot released');
      };
      setTimeout(() => { resetSandbox(); while(true) {} }, 150);
    ` });
    assert.ok(result.success, result.error);
    const deadline = Date.now() + 12000;
    while(Date.now() < deadline) {
      const released = await fs.readFile(marker, 'utf8').catch(() => undefined);
      const status = await session.bridge.call('get_session_status');
      if(released === 'plot released' && status.ready) break;
      await wait(40);
    }
    assert.equal(await fs.readFile(marker, 'utf8'), 'plot released');
    const replacement = await session.execute('evaluate_code', { code: 'typeof reset_fixture_value === "undefined"' });
    assert.ok(replacement.success, replacement.error);
    assert.equal(replacement.value.preview, 'true');
    const log = await fs.readFile(path.join(session.profile, 'JSLAB.log'), 'utf8');
    assert.ok(!/Object has been destroyed|uncaughtException/.test(log), log);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 60000 });

tests.add('Electron releases a module worker that closes itself', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true });
  try {
    await session.start();
    const fixture = path.join(session.profile, 'self-closing-worker.cjs');
    await fs.writeFile(fixture, 'exports.PRDC_WORKER = class { finish() { postMessage(42); close(); close(); } };');
    const result = await session.execute('evaluate_code', { code: `
      await (async () => {
        const worker = initWorker(${JSON.stringify(fixture)});
        const workers = jsl.inter.execution.workers;
        try {
          const messages = [];
          worker.onmessage = event => messages.push(event.data);
          worker.postMessage({ method: 'finish' });
          const deadline = Date.now() + 4000;
          while((workers.has(worker) || !messages.length) && Date.now() < deadline) {
            await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
          }
          return JSON.stringify([messages, workers.has(worker)]);
        } finally {
          worker.terminate();
        }
      })();
    ` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, "'[[42],false]'");
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 30000 });

tests.add('Electron stops an isolated native task when the sandbox crashes', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true });
  let task_profile;
  try {
    await session.start();
    const marker = path.join(session.profile, 'crash-cleanup-task.txt');
    const started = await session.execute('evaluate_code', { code: `
      var crash_cleanup_job = runInterruptible(filename => {
        const fs = require('node:fs');
        const profile = require('node:path').dirname(require('electron').ipcRenderer.sendSync('sync-message', 'get-log-file'));
        fs.writeFileSync(filename + '.tmp', JSON.stringify({ pid: require('node:process').pid, profile }));
        fs.renameSync(filename + '.tmp', filename);
        return new Promise(() => {});
      }, [${JSON.stringify(marker)}]);
      typeof process.crash === 'function';
    ` });
    assert.ok(started.success, started.error);
    assert.equal(started.value.preview, 'true');

    let record = '';
    const deadline = Date.now() + 20000;
    while(!record && Date.now() < deadline) {
      record = await fs.readFile(marker, 'utf8').catch(error => {
        if(error.code !== 'ENOENT') throw error;
        return '';
      });
      if(!record) await wait(100);
    }
    assert.ok(record, 'Isolated task did not start before the crash.');
    const { pid, profile } = JSON.parse(record);
    assert.ok(Number.isInteger(pid) && pid > 0 && pid !== session.child.pid);
    assert.ok(profile !== session.profile && path.resolve(profile) === profile &&
      path.dirname(profile) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith('jslab-cli-'));
    task_profile = profile;
    assert.equal(process.kill(pid, 0), true);
    const exited = once(session.child, 'exit', { signal: AbortSignal.timeout(20000) });
    void session.bridge.call('evaluate_code', { code: 'process.crash();', wait_ms: 0 }).catch(() => {});
    const [code] = await exited;
    assert.equal(code, 1);
    assert.throws(() => process.kill(pid, 0), /ESRCH/);
    await assert.rejects(fs.stat(profile), /ENOENT/);
  } finally {
    try {
      await session.close();
    } finally {
      if(task_profile) {
        const info = await fs.lstat(task_profile).catch(error => {
          if(error.code !== 'ENOENT') throw error;
        });
        if(info?.isDirectory() && !info.isSymbolicLink()) {
          if(process.platform === 'win32') await session._stopWindowsProfileProcesses(task_profile);
          await fs.rm(task_profile, { recursive: true, force: true });
        }
      }
    }
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 75000 });

tests.add('Electron native task abort acknowledges only after the child profile is removed', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 25 });
  try {
    await session.start();
    const marker = path.join(session.profile, 'aborted-native-task.json');
    const result = await session.execute('evaluate_code', { code: `
      const fs = require('node:fs');
      const controller = new AbortController();
      const marker = ${JSON.stringify(marker)};
      const observed = runInterruptible(filename => {
        const fs = require('node:fs');
        const log = require('electron').ipcRenderer.sendSync('sync-message', 'get-log-file');
        const profile = require('node:path').dirname(log);
        fs.writeFileSync(filename + '.tmp', JSON.stringify({ pid: process.pid, profile }));
        fs.renameSync(filename + '.tmp', filename);
        return new Promise(() => {});
      }, [marker], { signal: controller.signal }).catch(error => error.name);
      const deadline = Date.now() + 10000;
      while(!fs.existsSync(marker) && Date.now() < deadline) await waitMSeconds(25);
      if(!fs.existsSync(marker)) throw Error('The isolated task did not start.');
      const child = JSON.parse(fs.readFileSync(marker, 'utf8'));
      controller.abort();
      if(await observed !== 'AbortError') throw Error('Native task did not report cancellation');
      if(fs.existsSync(child.profile)) throw Error('The cancelled job still owns its profile');
      if(await runInterruptible(() => 42) !== 42) throw Error('The next job could not start');
      true;
    ` });
    assert.ok(result.success, result.error);
    const { pid, profile } = JSON.parse(await fs.readFile(marker, 'utf8'));
    assert.throws(() => process.kill(pid, 0), /ESRCH/);
    await assert.rejects(fs.stat(profile), /ENOENT/);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'shutdown'], timeout_ms: 60000 });

exports.MODULE_TESTS = tests;
