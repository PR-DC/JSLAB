/**
 * @file Real browser startup and storage integration checks
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { GIAC_BUNDLE: giac_folder } = require('../../../config/config').PRDC_APP_CONFIG;
const giac_url = '/lib/' + giac_folder + '/';
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.gui_browser) {
  exports.MODULE_TESTS = tests;
  return;
}

tests.add('Web runs workspace commands without isolated hosting and enables debugging when isolation returns', async function(assert) {
  const { main, editor, withOmittedDocumentHeaders } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const unisolated = new URL(gui_base);
  unisolated.searchParams.set('gui-hosting', randomUUID());
  const resetKey = '__jslab_gui_previous_fallback_frame';
  const ready = url => main.waitFor(url => location.href === url && document.body?.dataset.jslabWebReady === 'true' && !!jslab_web.sandbox_api,
    'the visible Web application has finished booting', 20000, url);
  try {
    await withOmittedDocumentHeaders(unisolated.href, ['Cross-Origin-Opener-Policy', 'Cross-Origin-Embedder-Policy'],
      () => main.navigate(unisolated.href));
    await ready(unisolated.href);
    assert.deepEqual(await main.evaluate(() => ({
      isolated: crossOriginIsolated, runtime: jslab_web.sandbox_api.handshake().runtime, hasWorker: !!jslab_web.worker_debugger
    })), { isolated: false, runtime: 'shared-web-sandbox-frame', hasWorker: false });
    await command.runWorkspaceTest({
      name: 'use the Command Window on a nonisolated host',
      fun: function(assert) {
        const rootsByValue = [...roots([1, -3, 2])].sort((a, b) => a - b);
        assert.equal(rootsByValue.length, 2);
        assert.approx(rootsByValue[0], 1, 1e-12);
        assert.approx(rootsByValue[1], 2, 1e-12);
        globalThis.gui_fallback_workspace_value = 42;
      }
    }, assert);
    await main.evaluate(key => { window[key] = jslab_web.sandbox_frame; }, resetKey);
    await command.submitCommand(main, 'resetSandbox();');
    await main.waitFor(key => !win_main.evaluating && !!jslab_web.sandbox_frame && jslab_web.sandbox_frame !== window[key] &&
      !!jslab_web.ui_sandbox_api,
      'a fallback reset replaces the real sandbox iframe', 15000, resetKey);
    await command.runWorkspaceTest({
      name: 'verify the replacement fallback workspace evaluates commands',
      fun: function(assert) { assert.equal(typeof gui_fallback_workspace_value, 'undefined'); }
    }, assert);
    await main.click('#editor-menu');
    await editor.waitFor(() => !!globalThis.win_editor?.editor_more_popup && !!globalThis.win_editor?.debugger_pane,
      'the fallback Editor has initialized its menu and debugger controls');
    await editor.click('#editor-more-icon');
    await editor.waitVisible('#editor-more-popup');
    await editor.click('#editor-debugger-open');
    await editor.waitVisible('#editor-debugger-pane');
    await editor.waitFor(() => document.getElementById('debugger-state').textContent === language.currentString(580) &&
      document.getElementById('debugger-exceptions').disabled, 'the visible debugger reports unavailable hosting');
    const errors = await main.evaluate(async () => {
      const starting = jslab_web.runtime._startWorkerDebugger().catch(error => error.message);
      const evaluating = jslab_web.worker_debugger.evaluate('1').catch(error => error.message);
      return Promise.all([starting, evaluating]);
    });
    assert.ok(/Cross-Origin-Opener-Policy/.test(errors[0]));
    assert.ok(/not started/.test(errors[1]));
    assert.equal(await main.evaluate(() => !!jslab_web.worker_debugger), false);
  } finally {
    await main.evaluate(key => delete window[key], resetKey);
    await main.navigate(gui_base);
    await ready(new URL(gui_base).href);
  }
  assert.deepEqual(await main.evaluate(() => ({
    isolated: crossOriginIsolated, runtime: jslab_web.sandbox_api.handshake().runtime,
    state: jslab_web.worker_debugger?.state
  })), { isolated: true, runtime: 'sandbox-worker', state: 'idle' });
  await command.runWorkspaceTest({
    name: 'run the restored debugger worker through the ordinary Command Window',
    fun: function(assert) { assert.equal(6 * 7, 42); }
  }, assert);
}, { tags: ['gui', 'web', 'integration'], timeout_ms: 90000 });

tests.add('web loads WASM and the selected symbolic backend only when used', async function(assert) {
  const command = PRDC_JSLAB_GUI_TESTER;
  await gui_browser.navigate(gui_base);
  await gui_browser.waitFor(function() {
    return document.body?.dataset.jslabWebReady == 'true' &&
      globalThis.jslab_web && globalThis.jslab_web.sandbox_api;
  }, 'fresh web shell for lazy backend checks');
  var initial = await gui_browser.evaluate(function() {
    var frame = jslab_web.sandbox_frame.contentWindow;
    return {
      native: typeof frame.PRDC_JSLAB_NATIVE_MODULE_FACTORY,
      alpha: typeof frame.PRDC_JSLAB_ALPHA_SHAPE_3D_FACTORY,
      requests: frame.performance.getEntriesByType('resource').map(function(entry) {
        return entry.name;
      }),
      parent_requests: performance.getEntriesByType('resource').map(function(entry) {
        return entry.name;
      })
    };
  });
  assert.equal(initial.native, 'undefined');
  assert.equal(initial.alpha, 'undefined');
  assert.equal(initial.requests.some(function(url) {
    return url.includes('sympy-0.26.2/') || url.includes(giac_url);
  }), false);
  assert.equal(initial.requests.some(function(url) {
    return url.includes('native_module.js');
  }), false);
  assert.equal(initial.requests.some(function(url) {
    return url.includes('alpha_shape_3d.js');
  }), false);
  assert.equal(initial.parent_requests.some(function(url) {
    return url.includes('/pdfkit-');
  }), false);
  assert.equal(initial.parent_requests.some(function(url) {
    return url.includes('/MathJax-');
  }), false);

  await command.runWorkspaceTest({
    name: 'render LaTeX and export PDFs through real Web workspace services',
    fun: async function(assert) {
      const { env } = jsl.inter;
      env.dispLatex('x^2');
      const exportPdf = () => env.svgToPdf(
        '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><text x="2" y="12">ok</text></svg>', 40, 20);
      const exports = await Promise.all([exportPdf(), exportPdf()]);
      exports.push(await exportPdf());
      for(const bytes of exports) {
        assert.ok(bytes.byteLength > 100);
        assert.equal(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4]), '%PDF-');
      }
    }
  }, assert);
  await gui_browser.waitVisible('#command-window-messages .data-in mjx-container');
  const assets = await gui_browser.evaluate(() => {
    const timings = performance.getEntriesByType('resource');
    const pdf = timings.filter(entry => entry.name.includes('/pdfkit-'));
    const svg = timings.filter(entry => entry.name.includes('/svg-to-pdfkit-'));
    return { mathjax: timings.some(entry => entry.name.includes('/MathJax-')),
      pdf: pdf.length, svg: svg.length, ordered: pdf[0]?.responseEnd <= svg[0]?.startTime };
  });
  assert.deepEqual(assets, { mathjax: true, pdf: 1, svg: 1, ordered: true });

  await command.runWorkspaceTest({
    name: 'the first polynomial calculation loads its native backend',
    fun: function(assert) {
      const zeros = [...roots([1, -3, 2])].sort((a, b) => a - b);
      assert.equal(zeros.length, 2);
      assert.approx(zeros[0], 1, 1e-12);
      assert.approx(zeros[1], 2, 1e-12);
      assert.equal(typeof globalThis['PRDC_JSLAB_NATIVE_' + 'MODULE_FACTORY'], 'function');
      assert.equal(typeof globalThis['PRDC_JSLAB_ALPHA_' + 'SHAPE_3D_FACTORY'], 'undefined');
    }
  }, assert);
  await command.runWorkspaceTest({
    name: 'the first three-dimensional boundary loads its own native backend',
    fun: function(assert) {
      const [, volume] = boundary3D([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], 0.5);
      assert.approx(volume, 1 / 6, 1e-12);
      assert.equal(typeof globalThis['PRDC_JSLAB_ALPHA_' + 'SHAPE_3D_FACTORY'], 'function');
    }
  }, assert);
  await command.runWorkspaceTest({
    name: 'the explicitly selected symbolic backend loads',
    timeout_ms: 45000,
    fun: async function(assert) {
      await sym.load();
      assert.equal(sym.loaded, true);
    }
  }, assert);
  var { PRDC_APP_CONFIG } = require('../../../config/config');
  var use_giac = new PRDC_APP_CONFIG().SYMBOLIC_MATH_BACKEND === 'giac';
  assert.equal(gui_requests.some(function(url) {
    return url.includes(use_giac ? '/sympy-0.26.2/' : giac_url);
  }), false);
  var cached = await gui_browser.evaluate(async function() {
    var names = await caches.keys();
    var library_cache = names.find(function(name) {
      return name.startsWith('jslab-web-versioned-libraries-v1:');
    });
    if(!library_cache) {
      return [];
    }
    var requests = await (await caches.open(library_cache)).keys();
    return requests.map(function(request) {
      return request.url;
    });
  });
  assert.equal(cached.some(function(url) {
    return url.includes(use_giac ? giac_url + 'giac.js' : '/sympy-0.26.2/pyodide.js');
  }), true);
  if(use_giac) {
    assert.ok(cached.some(url => url.includes(giac_url + 'giac.wasm')));
  }
  assert.equal(cached.some(function(url) {
    return url.includes('native_module.js');
  }), true);
  assert.equal(cached.some(function(url) {
    return url.includes('alpha_shape_3d.js');
  }), true);
}, { tags: ['gui', 'web', 'integration', 'lazy-assets'], timeout_ms: 120000 });

tests.add('web UI workspace clear keeps the first native WASM download available to later calculations', async function(assert) {
  await gui_browser.navigate(gui_base);
  await gui_browser.waitFor(() => document.body?.dataset.jslabWebReady === 'true' && !!jslab_web.ui_sandbox_api,
    'fresh UI sandbox for pending WASM download');
  const state = await gui_browser.evaluate(async () => {
    const api = jslab_web.ui_sandbox_api;
    const runtime = api.jsl;
    const head = jslab_web.sandbox_frame.contentDocument.head;
    const original = head.appendChild;
    let capture, loads = 0, timer;
    const requested = new Promise(resolve => { capture = resolve; });
    head.appendChild = function(node) {
      if(!node.src?.includes('/wasm/native/native_module.js')) return original.call(this, node);
      loads++;
      capture(node);
      return node;
    };
    try {
      const source = 'roots([1,-3,2])';
      const preparing = runtime.inter.env._prepareSource(source);
      const script = await requested;
      runtime.clear();
      const calculating = api.evaluate(source);
      original.call(head, script);
      const settled = Promise.all([preparing, calculating]).then(([, result]) =>
        result.ok ? [...result.value].sort((a, b) => a - b) : []);
      const roots = await Promise.race([settled, new Promise(resolve => { timer = setTimeout(() => resolve([]), 3500); })]);
      if(!roots.length) return { roots, loads };
      const volume = 'Math.abs(boundary3D([[0,0,0],[1,0,0],[0,1,0],[0,0,1]])[1] - 1/6) < 1e-12';
      const first_volume = await api.evaluate(volume);
      runtime.clear();
      const later = await api.evaluate(source);
      const later_volume = await api.evaluate(volume);
      const visible_factory = runtime.getWorkspaceProperties().some(name => name.endsWith('_FACTORY'));
      return { roots, reused: [...later.value].sort((a, b) => a - b),
        tetrahedron: [first_volume.value, later_volume.value], visible_factory, loads };
    } finally {
      clearTimeout(timer);
      head.appendChild = original;
    }
  });
  for(const roots of [state.roots, state.reused]) {
    assert.equal(roots?.length, 2);
    assert.approx(roots[0], 1, 1e-12);
    assert.approx(roots[1], 2, 1e-12);
  }
  assert.deepEqual(state.tetrahedron, [true, true]);
  assert.equal(state.visible_factory, false);
  assert.equal(state.loads, 1);
}, { tags: ['gui', 'web', 'integration', 'lazy-assets'], timeout_ms: 45000 });

tests.add('a pending browser clipboard write cannot hide the next command answer', async function(assert) {
  const state = await gui_browser.evaluate(async () => {
    const frame = jslab_web.sandbox_frame.contentWindow;
    const api = jslab_web.ui_sandbox_api;
    const clipboard = api.jsl.env.navigator.clipboard;
    const original = Object.getOwnPropertyDescriptor(clipboard, 'writeText');
    let complete, entered, resume;
    const write = new Promise(resolve => { complete = resolve; });
    const started = new Promise(resolve => { entered = resolve; });
    const waiting = new Promise(resolve => { resume = resolve; });
    let text;
    Object.defineProperty(clipboard, 'writeText', { configurable: true, value: value => {
      text = value;
      return write;
    } });
    frame.__jslab_clipboard_probe_wait__ = () => {
      entered();
      return waiting;
    };
    try {
      await api.evaluate('void copy("clipboard fixture"); 17;');
      const next = api.evaluate('await globalThis.__jslab_clipboard_probe_wait__(); 42;');
      await started;
      complete();
      await new Promise(resolve => setTimeout(resolve, 0));
      resume();
      await next;
      return { text, answer: api.jsl.context.ans, suppressed: api.jsl.ignore_output };
    } finally {
      complete();
      resume();
      delete frame.__jslab_clipboard_probe_wait__;
      if(original) Object.defineProperty(clipboard, 'writeText', original);
      else delete clipboard.writeText;
    }
  });
  assert.deepEqual(state, { text: 'clipboard fixture', answer: 42, suppressed: false });
}, { tags: ['gui', 'web'], timeout_ms: 30000 });

tests.add('web boots without Node integration and uses persistent browser storage', async function(assert) {
  var result = await gui_browser.evaluate(() => ({
    require: typeof require, node: !!(globalThis.process && globalThis.process.versions && globalThis.process.versions.node),
    ready: document.body.dataset.jslabWebReady, mode: jslab_web.fs.mode,
    sandbox: !!jslab_web.sandbox_api, version: jslab_web.runtime.getRuntimeInfo()
  }));
  assert.equal(result.require, 'undefined');
  assert.equal(result.node, false);
  assert.equal(result.ready, 'true');
  assert.equal(result.mode, 'opfs');
  assert.equal(result.sandbox, true);
}, { tags: ['gui', 'web', 'integration'] });

tests.add('Web Command Window skips cleared equations while the real MathJax script is pending', async function(assert) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const print = math => 'jsl.inter.env.dispLatex(' + JSON.stringify(math) + ');';
  const retired = 'retired_{123}^2';
  const live = 'live_{456}^2';
  await main.navigate(gui_base);
  await main.waitFor(() => document.body?.dataset.jslabWebReady === 'true', 'the visible Web shell has finished starting');
  const asset = await main.evaluate(() => new URL(globalThis.__JSLAB_WEB_OPTIONAL_ASSETS__.mathjax, document.baseURI).href);
  await main.withAssetRequestGate(asset, async gate => {
    await command.runCommand(main, print(retired), 'retired-equation-queued');
    await gate.wait();
    await main.click('#command-window-options .clear');
    await command.runCommand(main, print(live), 'live-equation-queued');
    await gate.release();
    await main.waitVisible('#command-window-messages .data-in mjx-container');
    const math = await main.evaluate(() => [...globalThis.MathJax.startup.document.math].map(item => item.math));
    assert.deepEqual(math.filter(value => value === retired || value === live), [live]);
  });
}, { tags: ['gui', 'web', 'lazy-assets'], timeout_ms: 45000 });

tests.add('Closing a Web figure releases its PDF export while another uses the loading assets', async function(assert) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const channel_name = 'gui-pdf-export-' + randomUUID();
  const marker = channel_name + '-retired';
  await main.navigate(gui_base);
  await main.waitFor(() => document.body?.dataset.jslabWebReady === 'true', 'the visible Web shell has finished starting');
  const asset = await main.evaluate(() => new URL(globalThis.__JSLAB_WEB_OPTIONAL_ASSETS__.pdfkit, document.baseURI).href);
  await main.withAssetRequestGate(asset, async gate => {
    const saving = command.withWorkspaceDirectory({
      name: 'save two real Plotly figures to PDF',
      timeout_ms: 30000,
      workspace_directory: { args: [channel_name, marker] },
      fun: async function(assert, directory, channel_name, marker) {
        const channel = new BroadcastChannel(channel_name);
        const { figures } = jsl.inter;
        const first = figure();
        let close_requested = false, second, retired, active;
        channel.onmessage = () => { close_requested = true; };
        const canceled = pathJoin(directory, 'canceled.pdf');
        const completed = pathJoin(directory, 'completed.pdf');
        try {
          await plot({ x: [0, 1], y: [1, 2] }).ready;
          second = figure();
          await plot({ x: [0, 1], y: [3, 4] }).ready;
          retired = saveFigure(first, canceled, [320, 240]);
          active = saveFigure(second, completed, [320, 240]);
          await assert.waitFor(() => close_requested, 'the PDF library request is held', 15000);
          await figures.closeFigure(first);
          await retired;
          assert.equal(existFile(canceled), false);
          assert.equal(existFile(completed), false);
          disp(marker);
          await active;
          const pdf = readFile(completed);
          assert.ok(pdf.byteLength > 100);
          assert.equal(String.fromCharCode(...pdf.subarray(0, 5)), '%PDF-');
          assert.equal(existFile(canceled), false);
        } finally {
          channel.close();
          if(second !== undefined) await figures.closeFigure(second);
          await figures.closeFigure(first);
          await Promise.allSettled([retired, active]);
        }
      }
    }, assert);
    try {
      await Promise.race([gate.wait(), saving.then(() => assert.fail('The exports finished before PDF loading was held'))]);
      await main.evaluate(name => {
        const channel = new BroadcastChannel(name);
        channel.postMessage('close');
        channel.close();
      }, channel_name);
      await Promise.race([saving, main.waitFor(marker => [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(row => row.textContent.includes(marker)), 'the canceled export releases before PDF loading resumes', 15000, marker)]);
    } finally {
      await gate.release();
      await saving;
    }
  });
  assert.equal(await main.evaluate(url => performance.getEntriesByName(url, 'resource').length, asset), 1);
}, { tags: ['gui', 'web', 'lazy-assets'], timeout_ms: 55000 });

tests.add('Web Serial writes an ArrayBuffer from the host page in the iframe workspace', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'write bytes allocated by the actual Web host page',
    web_ui_workspace: true,
    workspace_fixture: fixtures['serial-hardware'],
    fun: async function(assert, hardware) {
      const [device] = await listSerialPorts();
      const port = connectSerialPorts(device.path);
      try {
        await port.opening;
        assert.equal(port.isOpen, true);
        const page = jsl.inter.env.context.parent;
        const buffer = page.Uint8Array.of(0, 42, 255).buffer;
        assert.ok(buffer instanceof page.ArrayBuffer);
        assert.ok(!(buffer instanceof ArrayBuffer));
        assert.equal(await port.write(buffer), true);
        assert.deepEqual(hardware.writes, [[0, 42, 255]]);
      } finally {
        await port.close();
        await jsl.doCleanup();
      }
    }
  }, assert);
}, { tags: ['gui', 'web', 'serial'], gui_overrides: ['serial-hardware'], timeout_ms: 25000 });

exports.MODULE_TESTS = tests;
