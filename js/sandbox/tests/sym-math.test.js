/**
 * @file JSLAB symbolic math submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for sym math test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER {

  /**
   * Creates sym harness.
   * @returns {Object}
   */
  static createSymHarness() {
    var pyodide_run_calls = [];
    var load_calls = [];
    var errors = [];

    var pyodide = {
      loadPackage: async function(packages) {
        load_calls.push(packages);
      },
      runPython: function(code) {
        pyodide_run_calls.push(code);
        return 'PY:' + code;
      }
    };

    var jsl = {
      app_path: 'C:/Electron/JSLAB',
      inter: {
        env: {
          error: function(message) {
            errors.push(message);
          },
          disp: function() {},
          _loadGiac: async function() {
            load_calls.push('giac');
            return { cwrap: () => () => '' };
          }
        },
        loadPyodide: async function(options) {
          pyodide.indexURL = options.indexURL;
          return pyodide;
        },
        lang: {
          string: function(id) {
            return 'LANG_' + id;
          }
        },
        config: {
          DEBUG_SYM_PYTHON_EVAL_CODE: false
        },
        format: {
          safeStringify: function(value) {
            return JSON.stringify(value);
          }
        }
      },
      _console: {
        log: function() {}
      }
    };

    var sym = new PRDC_JSLAB_SYMBOLIC_MATH(jsl);
    return { sym, jsl, errors, pyodide, pyodide_run_calls, load_calls };
  }
}


const { PRDC_JSLAB_SYMBOLIC_MATH } = require('../sym-math');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { setImmediate: afterTurn } = require('node:timers/promises');
var tests = new PRDC_JSLAB_TESTS();


tests.add('load initializes pyodide once and imports sympy/numpy', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  assert.deepEqual(harness.load_calls, []);
  await Promise.all([harness.sym.load(), harness.sym.load()]);
  await harness.sym.load();

  assert.equal(harness.sym.loaded, true);
  assert.ok(harness.pyodide.indexURL.endsWith('/lib/sympy-0.26.2/'));
  assert.equal(harness.load_calls.length, 1);
  assert.deepEqual(harness.load_calls[0], ['sympy', 'numpy']);
  assert.ok(harness.pyodide_run_calls.some(function(code) {
    return code.includes('from sympy import *');
  }));
}, { tags: ['unit', 'sym'] });

tests.add('Giac selection initializes only Giac on concurrent first use', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  harness.jsl.inter.config.SYMBOLIC_MATH_BACKEND = 'giac';
  var sym = new PRDC_JSLAB_SYMBOLIC_MATH(harness.jsl);
  assert.equal(sym.loaded, false);
  assert.deepEqual(harness.load_calls, []);
  await Promise.all([sym.load(), sym.load()]);
  assert.equal(sym.loaded, true);
  assert.deepEqual(harness.load_calls, ['giac']);
  assert.equal(harness.pyodide.indexURL, undefined);
}, { tags: ['unit', 'sym'] });

for(const backend of ['sympy', 'giac']) {
  tests.add(backend + ' rejects symbolic handles from before clear even when their names are reused', async function(assert) {
    const { jsl, pyodide_run_calls } = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
    jsl.inter.config.SYMBOLIC_MATH_BACKEND = backend;
    const giac_calls = [];
    jsl.inter.env._loadGiac = async () => ({ cwrap: () => code => { giac_calls.push(code); return '1'; } });
    const sym = new PRDC_JSLAB_SYMBOLIC_MATH(jsl);
    await sym.load();
    const before = sym.plus(1, 2);
    sym.clear();
    const current = sym.plus(4, 5);
    assert.equal(before.name, current.name);
    const calls = backend === 'sympy' ? pyodide_run_calls : giac_calls;
    const count = calls.length;
    assert.throws(() => sym.plus(before, 10), /LANG_792/);
    assert.equal(calls.length, count);
    assert.equal(sym.getSymbolName(current), current.name);
    assert.equal(sym.getSymbolName(current.name), current.name);
  }, { tags: ['unit', 'sym'] });

  tests.add(backend + ' retires interrupted loads and reuses a single engine initialization', async function(assert) {
    const { jsl, pyodide, pyodide_run_calls } = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
    jsl.inter.config.SYMBOLIC_MATH_BACKEND = backend;
    let workspace = new AbortController();
    jsl.inter.execution = { signal: () => workspace.signal };
    const sym = new PRDC_JSLAB_SYMBOLIC_MATH(jsl);
    let finish, loads = 0, activations = 0;
    const loading = new Promise(resolve => { finish = resolve; });
    const initialize = () => { loads++; return loading; };
    jsl.inter.loadPyodide = initialize;
    jsl.inter.env._loadGiac = initialize;
    const first = sym.load();
    await afterTurn();
    workspace.abort();
    assert.equal(await Promise.race([first.then(() => true), afterTurn(false)]), true);
    workspace = new AbortController();
    const second = sym.load();
    sym.clear();
    assert.equal(await Promise.race([second.then(() => true), afterTurn(false)]), true);
    finish(backend === 'sympy' ? pyodide : { cwrap: () => () => { activations++; return ''; } });
    await afterTurn();
    assert.equal(sym.loaded, false);
    assert.deepEqual(pyodide_run_calls, []);
    assert.equal(activations, 0);
    await Promise.all([sym.load(), sym.load()]);
    assert.equal(sym.loaded, true);
    assert.equal(loads, 1);
    assert.equal(backend === 'sympy' ? pyodide_run_calls.length : activations, backend === 'sympy' ? 2 : 1);
  }, { tags: ['unit', 'sym'] });

  tests.add(backend + ' can retry after a shared initialization fails', async function(assert) {
    const { jsl, pyodide } = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
    jsl.inter.config.SYMBOLIC_MATH_BACKEND = backend;
    let workspace = new AbortController();
    jsl.inter.execution = { signal: () => workspace.signal };
    const sym = new PRDC_JSLAB_SYMBOLIC_MATH(jsl);
    let fail, attempts = 0;
    const initialize = () => {
      if(++attempts === 1) return new Promise((_resolve, reject) => { fail = reject; });
      return backend === 'sympy' ? pyodide : { cwrap: () => () => '' };
    };
    jsl.inter.loadPyodide = initialize;
    jsl.inter.env._loadGiac = initialize;
    const retired = sym.load();
    await afterTurn();
    workspace.abort();
    await retired;

    workspace = new AbortController();
    const failed = Promise.all([
      assert.rejects(sym.load(), /Symbolic engine failed/),
      assert.rejects(sym.load(), /Symbolic engine failed/)
    ]);
    fail(Error('Symbolic engine failed'));
    await failed;
    assert.equal(sym.loaded, false);
    assert.equal(attempts, 1);
    await Promise.all([sym.load(), sym.load()]);
    assert.equal(sym.loaded, true);
    assert.equal(attempts, 2);
  }, { tags: ['unit', 'sym'] });
}

tests.add('SymPy groups expression operands before writing Python operations', async function(assert) {
  const { sym, pyodide_run_calls } = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  await sym.load();
  for(const [method, args, expression] of [
    ['mul', ['x + 1', 'x - 1'], '(x + 1) * (x - 1)'],
    ['div', ['x + 1', 'x - 1'], '(x + 1) / (x - 1)'],
    ['plus', [1, 'x - 1'], '(1) + (x - 1)'],
    ['minus', [1, 'x - 1'], '(1) - (x - 1)'],
    ['pow', [-2, '1 + 1'], '(-2) ** (1 + 1)'],
    ['transp', ['A + B'], '(A + B).T'],
    ['inv', ['A + B'], '(A + B).inv()'],
    ['det', ['A + B'], '(A + B).det()']
  ]) {
    sym[method](...args);
    const assignment = pyodide_run_calls.at(-1).trim().split('\n')[0];
    assert.equal(assignment.replace(/^jslabVar\d+ = /, ''), expression);
  }
}, { tags: ['unit', 'symbolic'] });

tests.add('symbol naming helpers generate sequential internal names', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  assert.equal(harness.sym._nextVar(), 'jslabVar1');
  assert.equal(harness.sym._nextVar(), 'jslabVar2');
}, { tags: ['unit', 'sym'] });

tests.add('new symbols expose name and JSON helpers without being retained by the backend', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  var symbol = harness.sym._newSymbol('x', 'x');

  assert.equal(Object.hasOwn(harness.sym, '_symbols'), false);
  assert.equal(harness.sym.getSymbolName(symbol), 'x');
  assert.equal(harness.sym.getSymbolName('y'), 'y');
  assert.equal(symbol.toJSON(), 'x');
  assert.ok(symbol.toString().includes('Symbolic'));
}, { tags: ['unit', 'sym'] });

tests.add('symbol setValue parses matrix text to nested numeric arrays', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  var symbol = harness.sym._newSymbol('M', 'M');
  symbol.setValue('Matrix([[1, 2], [3, 4]])');

  assert.deepEqual(symbol.toNumeric(), [[1, 2], [3, 4]]);
  assert.deepEqual(symbol.toSafeJSON(), [[1, 2], [3, 4]]);
}, { tags: ['unit', 'sym'] });

tests.add('checkLoaded reports error when symbolic backend is not loaded', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  harness.sym.checkLoaded();
  assert.ok(harness.errors.length > 0);
}, { tags: ['unit', 'sym'] });

tests.add('eval delegates to pyodide.runPython when loaded', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  harness.sym.loaded = true;
  harness.sym.pyodide = {
    runPython: function(code) {
      return 'RESULT:' + code;
    }
  };

  var out = harness.sym.eval('1 + 1');
  assert.equal(out, 'RESULT:1 + 1');
}, { tags: ['unit', 'sym'] });

tests.add('sym and syms create symbol wrappers', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  harness.sym.loaded = true;
  var eval_calls = [];
  harness.sym.eval = function(code) {
    eval_calls.push(code);
    return 'ok';
  };

  var sx = harness.sym.sym('x');
  var sxy = harness.sym.syms(['y', 'z']);

  assert.equal(sx.name, 'x');
  assert.deepEqual(sxy.map(function(item) {
    return item.name;
  }), ['y', 'z']);
  assert.ok(eval_calls[0].includes("x = Symbol('x')"));
  assert.ok(eval_calls[1].includes("y, z = symbols('y z')"));
}, { tags: ['unit', 'sym'] });

tests.add('clear resets symbol state and reinitializes python globals when loaded', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  harness.sym.loaded = true;
  harness.sym._var_counter = 3;
  harness.sym.pyodide = {
    runPython: function(code) {
      harness.pyodide_run_calls.push(code);
    }
  };

  harness.sym.clear();
  assert.equal(harness.sym._var_counter, 0);
  assert.ok(harness.pyodide_run_calls.some(function(code) {
    return code.includes('globals().clear()');
  }));
}, { tags: ['unit', 'sym'] });

tests.add('a failed SymPy reset is retried before the next symbolic calculation', async function(assert) {
  const { sym, jsl, pyodide, load_calls } = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  jsl.inter.env.error = message => { throw Error(message); };
  await sym.load();
  sym._nextVar();
  const run = pyodide.runPython;
  pyodide.runPython = code => {
    if(code.startsWith('from sympy import')) throw Error('SymPy reimport failed');
    return run(code);
  };
  try {
    assert.throws(() => sym.clear(), /SymPy reimport failed/);
    assert.equal(sym.loaded, false);
    assert.throws(() => sym.eval('1 + 1'), /LANG_175/);
  } finally {
    pyodide.runPython = run;
  }
  await sym.load();
  assert.equal(sym.loaded, true);
  assert.equal(sym._nextVar(), 'jslabVar1');
  assert.equal(sym.eval('1 + 1'), 'PY:1 + 1');
  assert.equal(load_calls.length, 1);
}, { tags: ['unit', 'sym'] });

tests.add('a failed Giac reset blocks calculations until the cached engine can restart', async function(assert) {
  const { jsl } = PRDC_JSLAB_SANDBOX_TESTS_SYM_MATH_TEST_HELPER.createSymHarness();
  jsl.inter.config.SYMBOLIC_MATH_BACKEND = 'giac';
  let loads = 0, restarts = 0;
  jsl.inter.env._loadGiac = async () => {
    loads++;
    return { cwrap: () => code => {
      if(code === 'restart' && ++restarts < 3) return 'GIAC_ERROR: Restart failed';
      return code === '1 + 1' ? '2' : '';
    } };
  };
  const sym = new PRDC_JSLAB_SYMBOLIC_MATH(jsl);
  await sym.load();
  const stale = sym.plus(1, 2);
  assert.throws(() => sym.clear(), /Restart failed/);
  assert.equal(sym.loaded, false);
  assert.throws(() => sym.eval('1 + 1'), /LANG_175/);
  await assert.rejects(sym.load(), /Restart failed/);
  assert.equal(sym.loaded, false);

  await sym.load();
  assert.equal(sym.eval('1 + 1'), '2');
  assert.equal(sym.plus(2, 3).name, stale.name);
  assert.throws(() => sym.getSymbolName(stale), /LANG_792/);
  assert.equal(loads, 1);
  assert.equal(restarts, 3);
}, { tags: ['unit', 'sym'] });

exports.MODULE_TESTS = tests;
