/**
 * @file JSLAB optim RCMIGA tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();


tests.add('checkInputs initializes unbounded defaults and integer constraints', function(assert) {
  const problem = { nvars: 3 };
  const opts = { UseParallel: false, Display: 'off' };
  const algorithm = rcmiga(problem, opts);
  assert.equal(algorithm.bounded, false);
  assert.deepEqual(problem.IntCon, []);
  assert.deepEqual(opts.InitalUnboundedRange, [[0, 1], [0, 1], [0, 1]]);
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('RCMIGA rejects bound vectors whose lengths do not match the variables', function(assert) {
  for(const [lb, ub] of [[[0], [1, 1]], [[0, 0], [1]], [null, [1, 1]], ['00', '11']]) {
    assert.throws(() => rcmiga({ nvars: 2 }, { UseParallel: false, lb, ub, Display: 'off' }),
      error => error.message === jsl.inter.lang.string(272));
  }
  const valid = rcmiga({ nvars: 2 }, { UseParallel: false, lb: [0, 0], ub: [1, 1], PopulationSize: 3, Display: 'off' });
  assert.equal(valid.bounded, true);
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('RCMIGA defaults to serial execution when UseParallel is omitted', function(assert) {
  const algorithm = rcmiga({ nvars: 1 }, { Display: 'off' });
  assert.equal(algorithm.opts.UseParallel, false);
  assert.equal(algorithm.opts.UseVectorized, false);
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('RCMIGA rejects overlapping runs on the same instance and allows retry after failure', async function(assert) {
  let starts = 0;
  let overlap;
  const algorithm = rcmiga({ nvars: 1, fitnessfcn: () => {
    if(++starts === 1) {
      overlap = assert.rejects(algorithm.run(), /already running/);
      throw Error('fitness failed');
    }
    return 1;
  } }, { Display: 'off', PopulationSize: 4, MaxGenerations: 1, EliteCount: 1, CrossoverFraction: 0.7 });
  await assert.rejects(algorithm.run(), /fitness failed/);
  await overlap;
  assert.equal(starts, 1);
  await algorithm.run();
  assert.equal(starts, 5);
  assert.equal(algorithm.solution.fval, 1);
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('checkInputs rejects invalid UseParallel option in non-vectorized mode', function(assert) {
  assert.throws(() => rcmiga({ nvars: 1 }, { UseVectorized: false, UseParallel: 'invalid', Display: 'off' }),
    error => error.message === jsl.inter.lang.string(273));
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('checkBounds clamps population values between lower and upper bounds', function(assert) {
  const algorithm = rcmiga({ nvars: 3 }, {
    lb: [0, 0, 0], ub: [1, 1, 1], PopulationSize: 1, Display: 'off'
  });
  algorithm.state.Population = [-2, 0.5, 5];
  algorithm.checkBounds();
  assert.deepEqual(algorithm.state.Population, [0, 0.5, 1]);
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('stoppingCriteria returns expected stop codes for generation, fitness and user stop', function(assert) {
  var common_opts = {
    MaxGenerations: 10,
    MaxTime: 1000,
    FitnessLimit: 0.1,
    MaxStallGenerations: 5,
    FunctionTolerance: 1e-6,
    MaxStallTime: 1000
  };

  var by_generation = rcmiga({ nvars: 1 }, { ...common_opts, Display: 'off' });
  by_generation.state = {
    Generation: 9,
    Best: [10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
    Feasible: Array(10).fill(1),
    StallTime: 0,
    StallGenerations: 1,
    StartTime: 0
  };
  assert.equal(by_generation.stoppingCriteria(), 1);

  var by_fitness = rcmiga({ nvars: 1 }, { ...common_opts, Display: 'off' });
  by_fitness.state = {
    Generation: 2,
    Best: [1, 0.5, 0.05],
    Feasible: [1, 1, 1],
    StallTime: 0,
    StallGenerations: 1,
    StartTime: 0
  };
  assert.equal(by_fitness.stoppingCriteria(), 3);

  var by_user = rcmiga({ nvars: 1 }, { ...common_opts, Display: 'off' });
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
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('buttonCallback and outputFcn update state and display output', async function(assert) {
  const rows = await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(() => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'RCMIGA display and stop commands',
    fun: function(assert) {
      const algorithm = rcmiga({ nvars: 1 }, { Display: 'off' });
      algorithm.opts.Display = 'iter';
      algorithm.outputFcn();
      algorithm.opts.Display = 'off';
      algorithm.outputFcn();
      algorithm.buttonCallback();
      assert.equal(algorithm.stoped, 1);
    }
  }, assert));
  assert.equal(rows.filter(row => row.includes('Optimization is initialized!')).length, 1);
}, { tags: ['gui', 'optim', 'rcmiga'] });

tests.add('RCMIGA normalizes each constraint across individuals', async function(assert) {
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
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('RCMIGA follows the seeded mutation draws for identical bounded parents', function(assert) {
  const opts = { Display: 'off', PopulationSize: 3, MaxGenerations: 2, EliteCount: 1,
    CrossoverFraction: 0, lb: [-5, 10], ub: [5, 30] };
  const algorithm = rcmiga({ nvars: 2, fitnessfcn: () => 0 }, opts);
  algorithm.initState();
  algorithm.state.Population = [-4, 20, -4, 20, -4, 20];
  algorithm.state.parents = [0, 1];
  const children = algorithm.powerMixedMutation();
  const random = jsl.inter.seedRandom(algorithm.state.RandSeed);
  const powers = Array.from({ length: 4 }, () => random() ** opts.p_real);
  assert.equal(children.length, 4);
  children.forEach((child, index) => {
    const axis = index % 2;
    const parent = algorithm.state.Population[axis];
    const offset = random() > (parent - opts.lb[axis]) / (opts.ub[axis] - parent)
      ? parent - opts.ub[axis] : parent - opts.lb[axis];
    assert.approx(child, parent + powers[index] * offset);
    assert.ok(child >= opts.lb[axis] && child <= opts.ub[axis]);
  });
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('RCMIGA returns the recorded scalar fitness for the final vectorized solution', async function(assert) {
  const batches = [];
  const options = { UseVectorized: true, Display: 'off', PopulationSize: 4, MaxGenerations: 2,
    EliteCount: 1, CrossoverFraction: 0.7 };
  const algorithm = jsl.inter.optim.rcmiga({ nvars: 1, fitnessfcn: genes => {
    batches.push(genes.length);
    return genes.map(value => value ** 2);
  } }, options);
  await algorithm.run();
  assert.deepEqual(batches, [4, 3]);
  assert.equal(algorithm.solution.fval, algorithm.solution.x[0] ** 2);
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('RCMIGA reports the evaluated fitness even when penalties rank the population', async function(assert) {
  let evaluations = 0;
  const options = { Display: 'off', PopulationSize: 4, MaxGenerations: 2, EliteCount: 1, CrossoverFraction: 0.7 };
  const algorithm = jsl.inter.optim.rcmiga({ nvars: 1, fitnessfcn: () => 10 + ++evaluations,
    nonlconfcn: () => [1] }, options);
  await algorithm.run();
  assert.equal(evaluations, 7);
  assert.equal(algorithm.solution.feasible, 0);
  assert.ok(algorithm.solution.fval >= 11 && algorithm.solution.fval <= 17);
  assert.ok(algorithm.state.FunVal.every(value => value < 1));
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('RCMIGA stops evaluating the population when a callback clears its workspace', async function(assert) {
  for(const phase of ['fitness', 'constraint']) {
    let fitness_calls = 0, constraint_calls = 0;
    const algorithm = jsl.inter.optim.rcmiga({ nvars: 1,
      fitnessfcn: genes => {
        if(++fitness_calls === 1 && phase === 'fitness') jsl.inter.execution.clearWorkspaceResources();
        return genes[0] ** 2;
      },
      nonlconfcn: () => {
        if(++constraint_calls === 2 && phase === 'constraint') jsl.inter.execution.clearWorkspaceResources();
        return [0];
      }
    }, { Display: 'off', PopulationSize: 4, MaxGenerations: 2, EliteCount: 1, CrossoverFraction: 0.7 });
    await assert.rejects(algorithm.run(), error => error.name === 'AbortError');
    assert.deepEqual([fitness_calls, constraint_calls], phase === 'fitness' ? [1, 1] : [4, 2]);
    assert.deepEqual(algorithm.solution, {});
  }
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('RCMIGA stops at the initial population when a stopping criterion is met', async function(assert) {
  const defaults = { Display: 'off', PopulationSize: 4, MaxGenerations: 4, EliteCount: 1, CrossoverFraction: 0.7 };
  for(const [settings, expected] of [[{ MaxGenerations: 1 }, 1], [{ FitnessLimit: 1 }, 3], [{}, 7]]) {
    let evaluations = 0;
    const algorithm = jsl.inter.optim.rcmiga({ nvars: 1, fitnessfcn: () => {
      evaluations++;
      if(expected === 7) algorithm.buttonCallback();
      return 1;
    } }, { ...defaults, ...settings });
    await algorithm.run();
    assert.equal(evaluations, 4);
    assert.equal(algorithm.solution.generations, 0);
    assert.equal(algorithm.solution.fval, 1);
    assert.equal(algorithm.solution.StoppingCriteria, expected);
  }
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('RCMIGA observes a user stop while yielding between generations', async function(assert) {
  let evaluations = 0;
  let stop_timer;
  const algorithm = rcmiga({ nvars: 1, fitnessfcn: () => {
    evaluations++;
    if(algorithm.state.Generation === 1 && stop_timer === undefined) {
      stop_timer = setTimeout(() => algorithm.buttonCallback(), 0);
    }
    return 1;
  } }, { Display: 'off', PopulationSize: 4, MaxGenerations: 4, EliteCount: 1, CrossoverFraction: 0.7 });
  try {
    await algorithm.run();
    assert.equal(evaluations, 7);
    assert.equal(algorithm.solution.generations, 1);
    assert.equal(algorithm.solution.StoppingCriteria, 7);
  } finally {
    clearTimeout(stop_timer);
  }
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('RCMIGA can restart after cancellation between generations', async function(assert) {
  const opts = { Display: 'off', PopulationSize: 4, MaxGenerations: 2, EliteCount: 1, CrossoverFraction: 0.7 };
  let stop_timer;
  let cancel = true;
  const algorithm = rcmiga({ nvars: 1, fitnessfcn: genes => {
    if(cancel && algorithm.state.Generation === 1 && stop_timer === undefined) {
      stop_timer = setTimeout(() => jsl.inter.execution.clearWorkspaceResources(), 0);
    }
    return genes[0] ** 2;
  } }, opts);
  try {
    await assert.rejects(algorithm.run(), error => error.name === 'AbortError');
    cancel = false;
    await algorithm.run();
    assert.ok(Number.isFinite(algorithm.solution.fval));
    assert.equal(algorithm.solution.generations, 1);
  } finally {
    clearTimeout(stop_timer);
  }
}, { tags: ['command-window', 'optim', 'rcmiga'] });

tests.add('parallel RCMIGA releases its workers and preserves an unrelated job', async function(assert) {
  const shared = jsl.inter.parallel;
  const execution = jsl.inter.execution;
  const options = { UseParallel: true, UseVectorized: false, Display: 'off',
    PopulationSize: 4, MaxGenerations: 2, EliteCount: 1, CrossoverFraction: 0.7 };
  const algorithm = jsl.inter.optim.rcmiga({ nvars: 1, fitnessfcn: genes => genes[0] ** 2 }, options);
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
}, { tags: ['command-window', 'optim', 'rcmiga'], timeout_ms: 30000 });

tests.add('parallel RCMIGA settles its pending job during workspace cleanup', async function(assert) {
  const workers_before = [...jsl.inter.execution.workers];
  const cleanup_before = new Set(jsl.cleanup_registry);
  const options = { UseParallel: true, UseVectorized: false, Display: 'off',
    PopulationSize: 4, MaxGenerations: 2, EliteCount: 1, CrossoverFraction: 0.7 };
  const algorithm = jsl.inter.optim.rcmiga({ nvars: 1, fitnessfcn: genes => genes[0] ** 2 }, options);
  const running = algorithm.run({}, () => new Promise(() => {}));
  const outcome = assert.rejects(running, error =>
    error.name === 'AbortError' || /Parallel worker pool terminated/.test(error.message));
  const cleanup = jsl.cleanup_registry.find(entry => !cleanup_before.has(entry));
  assert.ok(cleanup);
  try {
    assert.ok(jsl.inter.execution.workers.size > workers_before.length);
  } finally {
    jsl.inter.execution.clearWorkspaceResources();
    await outcome;
  }
  assert.deepEqual([...jsl.inter.execution.workers], workers_before);
  assert.equal(jsl.cleanup_registry.includes(cleanup), false);
}, { tags: ['command-window', 'optim', 'rcmiga'], timeout_ms: 30000 });

exports.MODULE_TESTS = tests;
