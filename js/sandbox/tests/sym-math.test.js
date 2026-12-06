/**
 * @file JSLAB symbolic math submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();


/**
 * Runs a scenario against one bundled engine in the visible workspace. The
 * selected engine uses the real workspace services and its own configuration.
 * @param {string} name Scenario title.
 * @param {string} backend Symbolic engine name.
 * @param {Function} scenario Workspace assertions.
 * @param {boolean} [observation=false] Whether to observe native engine operations.
 */
function symbolicTest(name, backend, scenario, observation = false) {
  const timeout_ms = 90000;
  tests.add(name, async function(assert, fixtures) {
    const workspace_fixture = fixtures['workspace-observation'];
    const args = [backend, scenario.toString()];
    if(!workspace_fixture) args.unshift(null);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name, timeout_ms, workspace_fixture, fun: async function(assert, observe, backend, source) {
      const { env, config } = jsl.inter;
      const Factory = env._getSubmoduleConstructor({ file: 'sym-math', class_name: 'PRDC_JSLAB_SYMBOLIC_MATH' });
      const inter = Object.create(jsl.inter, { config: { value: { ...config, SYMBOLIC_MATH_BACKEND: backend } } });
      const workspace = Object.create(jsl, { inter: { value: inter } });
      const engine = new Factory(workspace);
      try {
        const scenario = new Function('return (' + source + ')')();
        await scenario(assert, engine, observe);
      } finally {
        engine.clear();
      }
    } }, assert, ...args);
  }, { tags: observation ? ['gui', 'symbolic', 'symbolic-recovery'] : ['gui', 'symbolic'],
    gui_overrides: observation ? ['workspace-observation'] : [], timeout_ms: timeout_ms + 5000 });
}

tests.add('Workspace clear retires a shadowed symbolic binding while its real factory script loads', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'load a bundled symbolic factory across a real Command Window clear',
    workspace_fixture: fixtures['workspace-observation'], timeout_ms: 20000,
    fun: async function(assert, observe) {
      const { pathToFileURL } = require('node:url');
      const { PRDC_APP_CONFIG } = require(pathJoin(jsl.app_path, 'config', 'config.js'));
      const { env, sym: engine } = jsl.inter;
      const Loader = env._getSubmoduleConstructor({ file: 'sym-math', class_name: 'PRDC_JSLAB_SYMBOLIC_MATH' });
      const url = pathToFileURL(pathJoin(jsl.app_path, 'lib', PRDC_APP_CONFIG.GIAC_BUNDLE, 'giac.js'));
      url.searchParams.set('jslab-gui-workspace-clear', String(Date.now()));
      const name = 'createJslabGiac';
      const originalFactory = Object.getOwnPropertyDescriptor(globalThis, name);
      const originalBinding = globalThis.sym;
      const lifetime = engine._runtime.lifetime.signal;
      let deliver, insertions = 0;
      observe(document.head, 'appendChild', (append, node) => {
        if(node.src !== url.href) return append();
        insertions++;
        deliver = append;
        return node;
      });
      const pending = Loader._loadSymbolicFactory(url, name);
      void pending.catch(() => {});
      try {
        await assert.waitFor(() => deliver, 'the live bundled script is waiting to enter the sandbox document');
        globalThis.sym = 17;
        assert.equal(globalThis.sym, 17);
        jsl.clear();
        assert.equal(lifetime.aborted, true);
        assert.equal(Loader._loadSymbolicFactory(url, name), pending);
        deliver();
        deliver = undefined;
        assert.equal(typeof await pending, 'function');
        assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis, name), originalFactory);
        assert.equal(jsl.getWorkspaceProperties().includes(name), false);
        assert.equal(insertions, 1);
      } finally {
        globalThis.sym = originalBinding;
        deliver?.();
        await jsl._Promise.allSettled([pending]);
      }
    }
  }, assert);
}, { tags: ['gui', 'symbolic'], gui_requires: ['native-symbolic-document'],
  gui_overrides: ['workspace-observation'], timeout_ms: 30000 });


symbolicTest('SymPy initializes once, evaluates expressions and retires old symbols on reset', 'sympy', async function(assert, engine) {
  assert.equal(engine.loaded, false);
  assert.throws(() => engine.eval('1 + 1'), /@sym:/);
  const first = engine.load();
  const request = engine._runtime.pending;
  const second = engine.load();
  assert.ok(request);
  assert.equal(engine._runtime.pending, request);
  await Promise.all([first, second]);
  const initialized = engine._runtime.engine;
  await engine.load();
  assert.equal(engine.loaded, true);
  assert.equal(engine._runtime.engine, initialized);
  assert.equal(engine.eval('int(Matrix([[1, 2], [3, 4]]).det())'), -2);
  assert.equal(engine.eval('int(np.sum(np.array([1, 2, 3])))'), 6);
  assert.equal(engine.eval('int(sum(range(5)))'), 10);
  const initial = engine.plus(1, 2);
  const next = engine.plus(2, 3);
  assert.notEqual(initial.name, next.name);
  assert.equal(next.toNumeric(), 5);
  assert.equal(initial.toNumeric(), 3);
  const x = engine.sym('fixture_x');
  const [y, z] = engine.syms(['fixture_y', 'fixture_z']);
  assert.deepEqual([x.name, y.name, z.name], ['fixture_x', 'fixture_y', 'fixture_z']);
  assert.equal(engine.getSymbolName(x), 'fixture_x');
  assert.equal(engine.getSymbolName('fixture_y'), 'fixture_y');
  assert.equal(x.toJSON(), 'fixture_x');
  assert.ok(x.toString().includes('Symbolic'));
  assert.equal(engine.eval("all(isinstance(symbol, Symbol) for symbol in [fixture_x, fixture_y, fixture_z])"), true);
  const matrix = engine.mat([[1, 2], [3, 4]]);
  assert.deepEqual(matrix.toNumeric(), [[1, 2], [3, 4]]);
  assert.deepEqual(matrix.toSafeJSON(), [[1, 2], [3, 4]]);
  engine.eval('x = 3\nA = Matrix([[1, 0], [0, 1]])\nB = Matrix([[0, 1], [0, 0]])');
  for(const [method, args, expected] of [
    ['mul', ['x + 1', 'x - 1'], 8],
    ['div', ['x + 1', 'x - 1'], 2],
    ['plus', [1, 'x - 1'], 3],
    ['minus', [1, 'x - 1'], -1],
    ['pow', [-2, '1 + 1'], 4],
    ['transp', ['A + B'], [[1, 0], [1, 1]]],
    ['inv', ['A + B'], [[1, -1], [0, 1]]],
    ['det', ['A + B'], 1]
  ]) {
    assert.deepEqual(engine[method](...args).toNumeric(), expected, method);
  }
  engine.eval('fixture_reset_marker = 42');
  engine.clear();
  assert.equal(engine.eval("'fixture_reset_marker' in globals()"), false);
  assert.equal(engine.eval('int(np.sum(np.array([3, 4])))'), 7);
  const current = engine.plus(4, 5);
  assert.equal(initial.name, current.name);
  assert.throws(() => engine.plus(initial, 10), error => error.message === engine.jsl.inter.lang.string(792));
  assert.equal(engine.getSymbolName(current), current.name);
  assert.equal(engine.getSymbolName(current.name), current.name);
  assert.equal(current.toNumeric(), 9);
});

symbolicTest('Giac initializes once and retires old symbols on reset', 'giac', async function(assert, engine) {
  assert.equal(engine.loaded, false);
  const first = engine.load();
  const request = engine._runtime.pending;
  const second = engine.load();
  assert.ok(request);
  assert.equal(engine._runtime.pending, request);
  await Promise.all([first, second]);
  const initialized = engine._runtime.engine;
  assert.equal(engine.loaded, true);
  assert.equal(typeof initialized.cwrap, 'function');
  assert.equal(engine.pyodide, undefined);
  assert.equal(engine.eval('1 + 1'), '2');
  await engine.load();
  assert.equal(engine._runtime.engine, initialized);
  const before = engine.plus(1, 2);
  engine.clear();
  const current = engine.plus(4, 5);
  assert.equal(before.name, current.name);
  assert.throws(() => engine.plus(before, 10), error => error.message === engine.jsl.inter.lang.string(792));
  assert.equal(engine.getSymbolName(current), current.name);
  assert.equal(engine.getSymbolName(current.name), current.name);
  assert.equal(current.toNumeric(), 9);
});

for(const backend of ['sympy', 'giac']) {
  symbolicTest(backend + ' retires interrupted loads and reuses a single engine initialization', backend,
    async function(assert, engine) {
      const first = engine.load();
      assert.ok(engine._runtime.pending);
      engine.jsl.inter.execution.clearWorkspaceResources();
      await first;
      assert.equal(engine.loaded, false);

      const second = engine.load();
      assert.ok(engine._runtime.pending);
      engine.clear();
      await second;
      assert.equal(engine.loaded, false);
      await assert.waitFor(() => engine._runtime.engine, 'the original symbolic engine to initialize', 60000);
      const initialized = engine._runtime.engine;
      assert.equal(engine.loaded, false);
      await Promise.all([engine.load(), engine.load()]);
      assert.equal(engine.loaded, true);
      assert.equal(engine._runtime.engine, initialized);
      assert.equal(Number(engine.eval('1 + 1')), 2);
    });

  symbolicTest(backend + ' can retry after a shared initialization fails', backend, async function(assert, engine, observe) {
    let release, attempts = 0, completions = 0;
    const delivery = new jsl._Promise(resolve => { release = resolve; });
    observe(engine._runtime, 'initialize', async proceed => {
      const attempt = ++attempts;
      const result = await proceed();
      completions++;
      if(attempt === 1) {
        await delivery;
        throw Error('JSLAB test symbolic engine delivery failed');
      }
      return result;
    });
    const retired = engine.load();
    try {
      await assert.waitFor(() => completions === 1, 'the real symbolic engine to finish while delivery is held', 60000);
      engine.jsl.inter.execution.clearWorkspaceResources();
      await retired;
      assert.equal(engine.loaded, false);
      const first = assert.rejects(engine.load(), /JSLAB test symbolic engine delivery failed/);
      const second = assert.rejects(engine.load(), /JSLAB test symbolic engine delivery failed/);
      assert.equal(attempts, 1);
      release();
      await Promise.all([first, second]);
      assert.equal(engine.loaded, false);
      assert.equal(engine._runtime.engine, undefined);
      await Promise.all([engine.load(), engine.load()]);
      assert.equal(attempts, 2);
      assert.equal(completions, 2);
      assert.equal(engine.loaded, true);
      assert.equal(Number(engine.eval('1 + 1')), 2);
    } finally {
      release();
      await retired;
    }
  }, true);
}

symbolicTest('a failed SymPy reset is retried before the next symbolic calculation', 'sympy', async function(assert, engine, observe) {
  await engine.load();
  const pyodide = engine._runtime.engine;
  let imports = 0;
  const previous = engine.plus(1, 2);
  engine.eval('fixture_reset_value = 19');
  observe(pyodide, 'runPython', (proceed, code) => {
    if(code.startsWith('from sympy import') && ++imports === 1) throw Error('JSLAB test SymPy reimport failed');
    return proceed();
  });

  assert.throws(() => engine.clear(), /JSLAB test SymPy reimport failed/);
  assert.equal(engine.loaded, false);
  assert.throws(() => engine.eval('1 + 1'), /@sym:/);
  await engine.load();
  assert.equal(engine.loaded, true);
  assert.equal(engine._runtime.engine, pyodide);
  assert.equal(imports, 2);
  assert.equal(engine.eval("'fixture_reset_value' in globals()"), false);
  assert.equal(engine.eval('int(np.sum(np.array([3, 4])))'), 7);
  assert.equal(engine.plus(3, 4).name, previous.name);
  assert.throws(() => engine.getSymbolName(previous), error => error.message === engine.jsl.inter.lang.string(792));
}, true);

symbolicTest('a failed Giac reset blocks calculations until the cached engine can restart', 'giac', async function(assert, engine, observe) {
  await engine.load();
  const module = engine._runtime.engine;
  const stale = engine.plus(1, 2);
  let restarts = 0;
  const deliver = (code, result) => code === 'restart' && ++restarts < 3 ?
    'GIAC_ERROR: JSLAB test Giac restart response failed' : result;
  observe(engine, '_evaluate', (proceed, code) => deliver(code, proceed()));
  observe(module, 'cwrap', (proceed, name) => {
    const evaluate = proceed();
    return name === 'caseval' ? code => deliver(code, evaluate(code)) : evaluate;
  });

  assert.throws(() => engine.clear(), /JSLAB test Giac restart response failed/);
  assert.equal(engine.loaded, false);
  assert.throws(() => engine.eval('1 + 1'), /@sym:/);
  await assert.rejects(engine.load(), /JSLAB test Giac restart response failed/);
  assert.equal(engine.loaded, false);
  await engine.load();
  assert.equal(engine._runtime.engine, module);
  assert.equal(engine.eval('1 + 1'), '2');
  assert.equal(engine.plus(2, 3).name, stale.name);
  assert.throws(() => engine.getSymbolName(stale), error => error.message === engine.jsl.inter.lang.string(792));
  assert.equal(restarts, 3);
}, true);

exports.MODULE_TESTS = tests;
