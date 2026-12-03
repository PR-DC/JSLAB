/**
 * @file Real browser startup and storage integration checks
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { folder: giac_folder } = require('../../../config/giac.json');
const giac_url = '/lib/' + giac_folder + '/';
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.gui_browser) {
  exports.MODULE_TESTS = tests;
  return;
}
tests.add('web loads WASM and the selected symbolic backend only when used', async function(assert) {
  if(Array.isArray(globalThis.gui_hit_archive)) {
    gui_hit_archive.push(...await gui_browser.evaluate(function() {
      return globalThis.__JSLAB_GUI_HITS__ || [];
    }));
  }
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

  var optional = await gui_browser.evaluate(async function() {
    jslab_web._appendLatexMessage('x^2');
    var deadline = Date.now() + 10000;
    while((!globalThis.MathJax || typeof globalThis.MathJax.typesetPromise != 'function') &&
        Date.now() < deadline) {
      await new Promise(function(resolve) {
        setTimeout(resolve, 20);
      });
    }
    var pdf = await jslab_web.files._svgToPdf(
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><text x="2" y="12">ok</text></svg>',
      40, 20);
    return {
      mathjax: !!globalThis.MathJax && typeof globalThis.MathJax.typesetPromise == 'function',
      pdf_size: pdf && pdf.byteLength || 0,
      requests: performance.getEntriesByType('resource').map(function(entry) {
        return entry.name;
      })
    };
  });
  assert.equal(optional.mathjax, true);
  assert.ok(optional.pdf_size > 0);
  assert.equal(optional.requests.some(function(url) {
    return url.includes('/pdfkit-');
  }), true, 'PDF asset request missing from ' + optional.requests.length + ' resource timings: ' + JSON.stringify(optional.requests));
  assert.equal(optional.requests.some(function(url) {
    return url.includes('/MathJax-');
  }), true);

  var roots = await gui_browser.evaluate(async function() {
    return await jslab_web.sandbox_api.evaluate('roots([1, -3, 2])');
  });
  assert.equal(typeof roots.preview, 'string');
  var after_native = await gui_browser.evaluate(async function() {
    var native = await jslab_web.sandbox_api.evaluate(
      'typeof globalThis["PRDC_JSLAB_NATIVE_"+"MODULE_FACTORY"]');
    var alpha = await jslab_web.sandbox_api.evaluate(
      'typeof globalThis["PRDC_JSLAB_ALPHA_"+"SHAPE_3D_FACTORY"]');
    return [native.value, alpha.value];
  });
  assert.deepEqual(after_native, ['function', 'undefined']);

  await gui_browser.evaluate(async function() {
    return await jslab_web.sandbox_api.evaluate(
      'boundary3D([[0,0,0],[1,0,0],[0,1,0],[0,0,1]], 0.5)');
  });
  var after_alpha = await gui_browser.evaluate(async function() {
    return (await jslab_web.sandbox_api.evaluate(
      'typeof globalThis["PRDC_JSLAB_ALPHA_"+"SHAPE_3D_FACTORY"]')).value;
  });
  assert.equal(after_alpha, 'function');

  var symbolic = await gui_browser.evaluate(async function() {
    return await jslab_web.sandbox_api.evaluate('await sym.load(); sym.loaded');
  });
  assert.equal(symbolic.value, true);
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
  if(Array.isArray(globalThis.gui_hit_archive)) {
    gui_hit_archive.push(...await gui_browser.evaluate(() => globalThis.__JSLAB_GUI_HITS__ || []));
  }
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

tests.add('web releases removed command output from the live MathJax document', async function(assert) {
  await gui_browser.evaluate(() => {
    jslab_web._clearConsole();
    jslab_web.main.command_window.message('x^2');
    globalThis.console_math_fixture = jslab_web._appendLatexMessage('x^2')[0];
  });
  await gui_browser.waitFor(() => console_math_fixture.querySelector('mjx-container'), 'first console math render', 10000);
  const repeats = await gui_browser.evaluate(async () => {
    const command = jslab_web.main.command_window;
    const typeset = command.typesetMath;
    let calls = 0;
    command.typesetMath = function(elements) { calls++; return typeset.call(this, elements); };
    try {
      jslab_web._appendLatexMessage('x^2');
      await new Promise(resolve => requestAnimationFrame(resolve));
      return { calls, plain: !command.messages[0].firstElementChild.querySelector('mjx-container'),
        repeat_count: command.log.at(-1).repeat_count };
    } finally {
      command.typesetMath = typeset;
    }
  });
  assert.deepEqual(repeats, { calls: 0, plain: true, repeat_count: 2 });
  await gui_browser.evaluate(() => {
    jslab_web._appendLatexMessage('y^2');
  });
  await gui_browser.waitFor(() => document.querySelectorAll('div[data-log-index] mjx-container').length === 2,
      'console math rows', 10000);
  const counts = await gui_browser.evaluate(() => {
    const math = MathJax.startup.document.math;
    const rendered = Array.from(math).length;
    const retained = console_math_fixture.isConnected && console_math_fixture.querySelector('mjx-container') !== null;
    delete globalThis.console_math_fixture;
    jslab_web._clearConsole();
    return { rendered, retained, remaining: Array.from(math).length };
  });
  assert.deepEqual(counts, { rendered: 2, retained: true, remaining: 0 });
}, { tags: ['gui', 'web'], timeout_ms: 30000 });

tests.add('web clearing console output retires the workspace object handles', async function(assert) {
  const result = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(`
    const format = jsl.inter.format;
    const console_object_fixture = { child: {} };
    const first = format._consoleValue(console_object_fixture).object_id;
    jsl.inter.env.clc();
    const expired_after_clc = !format._consoleProperties(first).success;
    const second = format._consoleValue(console_object_fixture).object_id;
    jsl.inter.execution.clearWorkspaceResources();
    const expired_after_clear = !format._consoleProperties(second).success;
    JSON.stringify([expired_after_clc, expired_after_clear, first !== second]);
  `));
  assert.equal(result.ok, true, result.error);
  assert.equal(result.value, '[true,true,true]');
  const cleared = await gui_browser.evaluate(async () => {
    const api = jslab_web.sandbox_api;
    const { value: object_id } = await api.evaluate('jsl.inter.format._consoleValue({ retained: true }).object_id');
    const before = await api.getConsoleProperties({ object_id });
    document.getElementById('clear-console-button').click();
    const after = await api.getConsoleProperties({ object_id });
    return [before.success, after.success];
  });
  assert.deepEqual(cleared, [true, false]);
}, { tags: ['gui', 'web'], timeout_ms: 30000 });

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
exports.MODULE_TESTS = tests;
