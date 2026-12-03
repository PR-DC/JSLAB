/**
 * @file JSLAB optim RCMIGA tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for optim rcmiga test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER {

  /**
   * Handles element wise.
   * @param {*} fn Fn.
   * @returns {*}
   */
  static elementWise(fn) {
    var arrays = Array.prototype.slice.call(arguments, 1);
    var length = arrays[0].length;
    var out = new Array(length);
    for(var i = 0; i < length; i++) {
      var args = arrays.map(function(arr) {
        return arr[i];
      });
      out[i] = fn.apply(null, args);
    }
    return out;
  }

  /**
   * Creates algorithm.
   * @param {*} problem Problem.
   * @param {*} opts Opts.
   * @param {*} [toc_value] Toc value.
   * @returns {*}
   */
  static createAlgorithm(problem, opts, toc_value = 0) {
    var alg = Object.create(PRDC_JSLAB_OPTIM_RCMIGA.prototype);
    alg.problem = problem;
    alg.opts = opts;
    alg.constrained = !!problem.constrained;
    alg.stoped = 0;
    alg.state = {};
    alg.selection = {};
    alg.solution = {};
    alg.lang = {
      string: function(id) {
        return 'LANG_' + id;
      },
      currentString: function(id) {
        return 'LANG_' + id;
      }
    };
    alg.inter = {
      createFilledArray: function(n, value) {
        return Array(Math.max(0, n)).fill(value);
      },
      disp: function() {},
      elementWise: PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER.elementWise,
      min: function(values) {
        return Math.min.apply(Math, values);
      },
      max: function(values) {
        return Math.max.apply(Math, values);
      },
      toc: function() {
        return toc_value;
      },
      tic: 0
    };
    return alg;
  }
}


const { PRDC_JSLAB_OPTIM_RCMIGA } = require('../optim-rcmiga');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('checkInputs initializes unbounded defaults and integer constraints', function(assert) {
  var problem = { nvars: 3 };
  var opts = { UseParallel: false };
  var alg = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER.createAlgorithm(problem, opts);

  alg.checkInputs();
  assert.equal(alg.bounded, false);
  assert.deepEqual(problem.IntCon, []);
  assert.equal(opts.InitalUnboundedRange.length, 3);
  assert.deepEqual(opts.InitalUnboundedRange[0], [0, 1]);
}, { tags: ['unit', 'optim', 'rcmiga'] });

tests.add('RCMIGA rejects bound vectors whose lengths do not match the variables', function(assert) {
  const helper = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER;
  for(const [lb, ub] of [[[0], [1, 1]], [[0, 0], [1]], [null, [1, 1]], ['00', '11']]) {
    const algorithm = helper.createAlgorithm({ nvars: 2 }, { UseParallel: false, lb, ub });
    assert.throws(() => algorithm.checkInputs(), /LANG_272/);
  }
  const valid = helper.createAlgorithm({ nvars: 2 }, { UseParallel: false, lb: [0, 0], ub: [1, 1] });
  valid.checkInputs();
  assert.equal(valid.bounded, true);
}, { tags: ['unit', 'optim', 'rcmiga'] });

tests.add('RCMIGA defaults to serial execution when UseParallel is omitted', function(assert) {
  const problem = { nvars: 1 };
  const opts = { Display: 'off' };
  const fixture = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER.createAlgorithm(problem, opts);
  const inter = { ...fixture.inter, lang: fixture.lang, seedRandom: () => () => 0.5 };
  const algorithm = new PRDC_JSLAB_OPTIM_RCMIGA({ inter }, problem, opts);
  assert.equal(algorithm.opts.UseParallel, false);
  assert.equal(algorithm.opts.UseVectorized, false);
}, { tags: ['unit', 'optim', 'rcmiga'] });

tests.add('RCMIGA rejects overlapping runs on the same instance and allows retry after failure', async function(assert) {
  const algorithm = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER.createAlgorithm({ nvars: 1 }, { UseParallel: false });
  let starts = 0, fail;
  algorithm._run = () => {
    starts++;
    if(starts === 1) return new Promise((_resolve, reject) => { fail = reject; });
  };
  const first = assert.rejects(algorithm.run(), /fitness failed/);
  try {
    await assert.rejects(algorithm.run(), /already running/);
    assert.equal(starts, 1);
  } finally {
    fail(Error('fitness failed'));
    await first;
  }
  await algorithm.run();
  assert.equal(starts, 2);
}, { tags: ['unit', 'optim', 'rcmiga'] });

tests.add('checkInputs rejects invalid UseParallel option in non-vectorized mode', function(assert) {
  var problem = { nvars: 1 };
  var opts = { UseVectorized: false, UseParallel: 'invalid' };
  var alg = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER.createAlgorithm(problem, opts);

  assert.throws(function() {
    alg.checkInputs();
  }, function(err) {
    return String(err.message).includes('LANG_273');
  });
}, { tags: ['unit', 'optim', 'rcmiga'] });

tests.add('checkBounds clamps population values between lower and upper bounds', function(assert) {
  var alg = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER.createAlgorithm({ nvars: 3 }, {
    lbm: [0, 0, 0],
    ubm: [1, 1, 1]
  });
  alg.state.Population = [-2, 0.5, 5];

  alg.checkBounds();
  assert.deepEqual(alg.state.Population, [0, 0.5, 1]);
}, { tags: ['unit', 'optim', 'rcmiga'] });

tests.add('stoppingCriteria returns expected stop codes for generation, fitness and user stop', function(assert) {
  var common_opts = {
    MaxGenerations: 10,
    MaxTime: 1000,
    FitnessLimit: 0.1,
    MaxStallGenerations: 5,
    FunctionTolerance: 1e-6,
    MaxStallTime: 1000
  };

  var by_generation = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER.createAlgorithm({ nvars: 1 }, Object.assign({}, common_opts), 0);
  by_generation.state = {
    Generation: 9,
    Best: [10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
    Feasible: Array(10).fill(1),
    StallTime: 0,
    StallGenerations: 1,
    StartTime: 0
  };
  assert.equal(by_generation.stoppingCriteria(), 1);

  var by_fitness = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER.createAlgorithm({ nvars: 1 }, Object.assign({}, common_opts), 0);
  by_fitness.state = {
    Generation: 2,
    Best: [1, 0.5, 0.05],
    Feasible: [1, 1, 1],
    StallTime: 0,
    StallGenerations: 1,
    StartTime: 0
  };
  assert.equal(by_fitness.stoppingCriteria(), 3);

  var by_user = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER.createAlgorithm({ nvars: 1 }, Object.assign({}, common_opts), 0);
  by_user.stoped = 1;
  by_user.state = {
    Generation: 1,
    Best: [10, 9],
    Feasible: [1, 1],
    StallTime: 0,
    StallGenerations: 1,
    StartTime: 0
  };
  assert.equal(by_user.stoppingCriteria(), 7);
}, { tags: ['unit', 'optim', 'rcmiga'] });

tests.add('buttonCallback and outputFcn update state/dispatch correctly', function(assert) {
  var alg = PRDC_JSLAB_SANDBOX_TESTS_OPTIM_RCMIGA_TEST_HELPER.createAlgorithm({ nvars: 1 }, { Display: 'iter' }, 0);
  var display_calls = 0;
  alg.displayOutput = function() {
    display_calls += 1;
  };

  alg.outputFcn();
  assert.equal(display_calls, 1);

  alg.opts.Display = 'off';
  alg.outputFcn();
  assert.equal(display_calls, 1);

  alg.buttonCallback();
  assert.equal(alg.stoped, 1);
}, { tags: ['unit', 'optim', 'rcmiga'] });

if(globalThis.jsl && process.versions.electron) {
  tests.add('Electron RCMIGA normalizes each constraint across individuals', async function(assert) {
    const constraints = [[3, 6], [4, 8], [12, 0]];
    const options = { Display: 'off', PopulationSize: 3, MaxGenerations: 2, EliteCount: 1,
      CrossoverFraction: 0 };
    const algorithm = jsl.inter.optim.rcmiga({ nvars: 1, fitnessfcn: () => 0,
      nonlconfcn: genes => constraints[genes[0]] }, options);
    algorithm.initState();
    algorithm.state.Population = [0, 1, 2];
    await algorithm.evalConstraintsFcn();
    assert.approx(algorithm.l[0], 13);
    assert.approx(algorithm.l[1], 10);
    const penalties = [3 / 13 + 0.6, 4 / 13 + 0.8, 12 / 13];
    penalties.forEach((penalty, index) => assert.approx(algorithm.state.ConSumVal[index], penalty));
  }, { tags: ['integration', 'optim', 'rcmiga'] });

  tests.add('Electron RCMIGA applies the same bounded mutation to identical parents', function(assert) {
    const options = { Display: 'off', PopulationSize: 3, MaxGenerations: 2, EliteCount: 1,
      CrossoverFraction: 0, lb: [-5, 10], ub: [5, 30] };
    const algorithm = jsl.inter.optim.rcmiga({ nvars: 2, fitnessfcn: () => 0 }, options);
    algorithm.initState();
    algorithm.rand = () => 0.5;
    algorithm.state.Population = [-4, 20, -4, 20, -4, 20];
    algorithm.state.parents = [0, 1];
    const children = algorithm.powerMixedMutation();
    assert.equal(children.length, 4);
    assert.deepEqual(children.slice(0, 2), children.slice(2));
    assert.ok(children[0] < -4);
    assert.ok(children[1] > 20);
  }, { tags: ['integration', 'optim', 'rcmiga'] });

  tests.add('Electron RCMIGA returns the recorded scalar fitness for the final vectorized solution', async function(assert) {
    const runtime = globalThis.jsl;
    const batches = [];
    const options = { UseVectorized: true, Display: 'off', PopulationSize: 4, MaxGenerations: 2,
      EliteCount: 1, CrossoverFraction: 0.7 };
    const algorithm = runtime.inter.optim.rcmiga({ nvars: 1, fitnessfcn: genes => {
      batches.push(genes.length);
      return genes.map(value => value ** 2);
    } }, options);
    await algorithm.run();
    assert.deepEqual(batches, [4, 3]);
    assert.equal(algorithm.solution.fval, algorithm.solution.x[0] ** 2);
  }, { tags: ['integration', 'optim', 'rcmiga'] });

  tests.add('Electron RCMIGA reports the evaluated fitness even when penalties rank the population', async function(assert) {
    const runtime = globalThis.jsl;
    let evaluations = 0;
    const options = { Display: 'off', PopulationSize: 4, MaxGenerations: 2, EliteCount: 1, CrossoverFraction: 0.7 };
    const algorithm = runtime.inter.optim.rcmiga({ nvars: 1, fitnessfcn: () => 10 + ++evaluations,
      nonlconfcn: () => [1] }, options);
    await algorithm.run();
    assert.equal(evaluations, 7);
    assert.equal(algorithm.solution.feasible, 0);
    assert.ok(algorithm.solution.fval >= 11 && algorithm.solution.fval <= 17);
    assert.ok(algorithm.state.FunVal.every(value => value < 1));
  }, { tags: ['integration', 'optim', 'rcmiga'] });

  tests.add('Electron RCMIGA stops evaluating the population when a callback clears its workspace', async function(assert) {
    const runtime = globalThis.jsl;
    for(const phase of ['fitness', 'constraint']) {
      const workspace = new AbortController();
      let fitness_calls = 0, constraint_calls = 0;
      const algorithm = runtime.inter.optim.rcmiga({ nvars: 1,
        fitnessfcn: genes => {
          if(++fitness_calls === 1 && phase === 'fitness') workspace.abort(Error('workspace retired'));
          return genes[0] ** 2;
        },
        nonlconfcn: () => {
          if(++constraint_calls === 2 && phase === 'constraint') workspace.abort(Error('workspace retired'));
          return [0];
        }
      }, { Display: 'off', PopulationSize: 4, MaxGenerations: 2, EliteCount: 1, CrossoverFraction: 0.7 });
      algorithm.inter = Object.create(runtime.inter, { execution: { value: { signal: () => workspace.signal } } });
      await assert.rejects(algorithm.run(), /workspace retired/);
      assert.deepEqual([fitness_calls, constraint_calls], phase === 'fitness' ? [1, 1] : [4, 2]);
      assert.deepEqual(algorithm.solution, {});
    }
  }, { tags: ['integration', 'optim', 'rcmiga'] });

  tests.add('Electron RCMIGA stops at the initial population when a stopping criterion is met', async function(assert) {
    const runtime = globalThis.jsl;
    const defaults = { Display: 'off', PopulationSize: 4, MaxGenerations: 4, EliteCount: 1, CrossoverFraction: 0.7 };
    for(const [settings, expected] of [[{ MaxGenerations: 1 }, 1], [{ FitnessLimit: 1 }, 3], [{}, 7]]) {
      let evaluations = 0;
      const algorithm = runtime.inter.optim.rcmiga({ nvars: 1, fitnessfcn: () => {
        evaluations++;
        return 1;
      } }, { ...defaults, ...settings });
      if(expected === 7) algorithm.plotFcn = () => algorithm.buttonCallback();
      await algorithm.run();
      assert.equal(evaluations, 4);
      assert.equal(algorithm.solution.generations, 0);
      assert.equal(algorithm.solution.fval, 1);
      assert.equal(algorithm.solution.StoppingCriteria, expected);
    }
  }, { tags: ['integration', 'optim', 'rcmiga'] });

  tests.add('Electron RCMIGA observes a user stop while yielding between generations', async function(assert) {
    const runtime = globalThis.jsl;
    let evaluations = 0;
    const algorithm = runtime.inter.optim.rcmiga({ nvars: 1, fitnessfcn: () => {
      evaluations++;
      return 1;
    } }, { Display: 'off', PopulationSize: 4, MaxGenerations: 4, EliteCount: 1, CrossoverFraction: 0.7 });
    algorithm.inter = Object.create(runtime.inter, { waitMSeconds: { value: async () => {
      algorithm.buttonCallback();
    } } });
    await algorithm.run();
    assert.equal(evaluations, 7);
    assert.equal(algorithm.solution.generations, 1);
    assert.equal(algorithm.solution.StoppingCriteria, 7);
  }, { tags: ['integration', 'optim', 'rcmiga'] });

  tests.add('Electron RCMIGA can restart after cancellation between generations', async function(assert) {
    const runtime = globalThis.jsl;
    const options = { Display: 'off', PopulationSize: 4, MaxGenerations: 2, EliteCount: 1, CrossoverFraction: 0.7 };
    const algorithm = runtime.inter.optim.rcmiga({ nvars: 1, fitnessfcn: genes => genes[0] ** 2 }, options);
    const workspace = new AbortController();
    let blocked;
    const waiting = new runtime._Promise(resolve => { blocked = resolve; });
    algorithm.inter = Object.create(runtime.inter, {
      execution: { value: { signal: () => workspace.signal } },
      waitMSeconds: { value: () => {
        blocked();
        return new runtime._Promise(() => {});
      } }
    });
    const running = assert.rejects(algorithm.run(), /fixture workspace retired/);
    await waiting;
    workspace.abort(Error('fixture workspace retired'));
    await running;

    algorithm.inter = runtime.inter;
    await algorithm.run();
    assert.ok(Number.isFinite(algorithm.solution.fval));
    assert.equal(algorithm.solution.generations, 1);
  }, { tags: ['integration', 'optim', 'rcmiga'] });

  tests.add('Electron parallel RCMIGA releases its workers and preserves an unrelated job', async function(assert) {
    const runtime = globalThis.jsl;
    const shared = runtime.inter.parallel;
    const execution = runtime.inter.execution;
    const options = { UseParallel: true, UseVectorized: false, Display: 'off',
      PopulationSize: 4, MaxGenerations: 2, EliteCount: 1, CrossoverFraction: 0.7 };
    const algorithm = runtime.inter.optim.rcmiga({ nvars: 1, fitnessfcn: genes => genes[0] ** 2 }, options);
    const job = shared.run({}, null, [], () => 73);
    const outcome = job.then(value => ({ value }), error => ({ error: error.message }));
    const shared_workers = new Set(execution.workers);
    try {
      await algorithm.run();
      assert.deepEqual(await outcome, { value: 73 });
      assert.equal(algorithm.solution.generations, 1);
      assert.ok(algorithm.state.Population.every(Number.isFinite));
      assert.ok(Number.isFinite(algorithm.solution.fval));
      assert.deepEqual([...execution.workers], [...shared_workers]);
    } finally {
      shared.terminate();
      await outcome;
    }
  }, { tags: ['integration', 'optim', 'rcmiga'], timeout_ms: 30000 });

  tests.add('Electron parallel RCMIGA settles its pending job during workspace cleanup', async function(assert) {
    const runtime = globalThis.jsl;
    const workers_before = [...runtime.inter.execution.workers];
    const cleanup_before = new Set(runtime.cleanup_registry);
    const options = { UseParallel: true, UseVectorized: false, Display: 'off',
      PopulationSize: 4, MaxGenerations: 2, EliteCount: 1, CrossoverFraction: 0.7 };
    const algorithm = runtime.inter.optim.rcmiga({ nvars: 1, fitnessfcn: genes => genes[0] ** 2 }, options);
    const running = algorithm.run({}, () => new Promise(() => {}));
    const outcome = assert.rejects(running, /Parallel worker pool terminated/);
    const cleanup = runtime.cleanup_registry.find(entry => !cleanup_before.has(entry));
    assert.ok(cleanup);
    try {
      assert.ok(runtime.inter.execution.workers.size > workers_before.length);
    } finally {
      cleanup.fun();
      await outcome;
    }
    assert.deepEqual([...runtime.inter.execution.workers], workers_before);
    assert.equal(runtime.cleanup_registry.includes(cleanup), false);
  }, { tags: ['integration', 'optim', 'rcmiga'], timeout_ms: 30000 });
}

exports.MODULE_TESTS = tests;
