/**
 * @file JSLAB control submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();

tests.add('tf and ss constructors return expected system records', function(assert) {
  const { control } = jsl.inter;
  var tf = control.tf([1, 2], [1, 3, 2], 0.1);
  var ss = control.ss([[0, 1], [-2, -3]], [0, 1], [1, 0], 0, 0.1);

  assert.deepEqual(tf, { num: [1, 2], den: [1, 3, 2], Ts: 0.1 });
  assert.deepEqual(ss, {
    A: [[0, 1], [-2, -3]],
    B: [0, 1],
    C: [1, 0],
    D: 0,
    Ts: 0.1
  });
}, { tags: ['control', 'command-window', 'runtime-workspace-data'] });

tests.add('tf2ss builds canonical companion-form state-space model', function(assert) {
  const { control } = jsl.inter;
  var sys = control.tf2ss([1], [1, 3, 2]);

  assert.deepEqual(sys.A, [[0, 1], [-2, -3]]);
  assert.deepEqual(sys.B, [0, 1]);
  assert.deepEqual(sys.C, [1, 0]);
  assert.equal(sys.D, 0);
}, { tags: ['control', 'command-window', 'runtime-workspace-data'] });

tests.add('lsim computes discrete and continuous responses with native WASM', async function(assert, directory) {
  const { control, figures } = jsl.inter;
  var sys = { num: [2], den: [2, -1], Ts: 1 };
  var u = [1, 1, 1, 1];
  var t = [0, 1, 2, 3];
  var response = control.lsim(sys, u, t, 1);

  assert.deepEqual(response.t, t);
  assert.deepEqual(response.y, [0, 1, 1.5, 1.75]);
  assert.deepEqual(sys.den, [2, -1]);
  const continuous = control.lsim(control.ss(-1, 1, 1, 0), u, t);
  continuous.y.forEach((value, i) => assert.ok(Math.abs(value - (1 - Math.exp(-t[i]))) < 1e-12));
  const model = control.ss(-1, 1, 1, 0);
  for(const invalid_interval of [0, NaN]) {
    assert.throws(() => control.lsim(model, u, t, invalid_interval), /positive sample interval/);
  }
  assert.throws(() => control.lsim(model, u, []), /one sample per time point/);
  const discrete = control.c2d(control.ss(-1, 1, 1, 0), 1);
  assert.ok(Math.abs(discrete.A[0][0] - Math.exp(-1)) < 1e-12);
  assert.ok(Math.abs(discrete.B[0][0] - (1 - Math.exp(-1))) < 1e-12);
  const id = figure();
  try {
    const graph = control.stepplot(sys, 3);
    await graph.ready;
    const file = pathJoin(directory, 'step.json');
    await saveFigure(id, file);
    const rendered = JSON.parse(readFile(file, 'utf8'));
    assert.deepEqual(rendered.data[0].x, t);
    assert.deepEqual(rendered.data[0].y, response.y);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['control', 'command-window'], workspace_directory: {} });

tests.add('lsimplot reads each input sample once and plots each output channel', async function(assert, directory) {
  const { control, figures } = jsl.inter;
  const model = control.ss(0.5, [1, 2], [[1], [2]], [[0, 1], [1, 0]], 1);
  const first = [3, 4];
  let reads = 0;
  Object.defineProperty(first, '1', { get() { reads++; return 4; } });
  const time = new Float64Array([0, 1]);
  const id = figure();
  try {
    const graph = control.lsimplot(model, [first, new Float64Array([5, 6])], time);
    assert.equal(graph.fid, id);
    await graph.ready;
    const file = pathJoin(directory, 'lsim.json');
    await saveFigure(id, file);
    const rendered = JSON.parse(readFile(file, 'utf8'));
    assert.deepEqual(rendered.data.map(trace => trace.x), [[0, 1], [0, 1]]);
    assert.deepEqual(rendered.data.map(trace => trace.y), [[4, 17], [3, 27]]);
    assert.equal(reads, 1);
  } finally {
    await figures.closeFigure(id);
  }
}, { tags: ['control', 'command-window'], workspace_directory: {} });

tests.add('lsim reads input samples once even when it generates time values', async function(assert) {
  const { control } = jsl.inter;
  let reads = 0;
  const input = [1, 1, 1];
  Object.defineProperty(input, '0', { get() { reads++; return 1; } });
  const response = control.lsim(control.tf([1], [1, -0.5], 1), input);
  assert.deepEqual(response.y, [0, 1, 1.5]);
  assert.equal(reads, 1);
}, { tags: ['control', 'command-window', 'runtime-workspace-data'] });

tests.add('sampled responses accept typed time grids for continuous and discrete models', async function(assert) {
  const { control } = jsl.inter;
  const time = [0, 0.25, 0.5];
  const typed = new Float64Array(time);
  const continuous = control.ss(-2, 1, 1, 0);
  const discrete = control.ss(0.5, 1, 1, 1, 0.25);
  const multi_input = control.ss(-2, [1, 2], 1, 0);
  assert.deepEqual(control.step(continuous, typed).y, control.step(continuous, time).y);
  assert.deepEqual(control.impulse(discrete, typed).y, control.impulse(discrete, time).y);
  assert.deepEqual(control.initial(multi_input, [2], typed).y, control.initial(multi_input, [2], time).y);
}, { tags: ['control', 'command-window', 'runtime-workspace-data'] });

tests.add('rounded absolute timestamps keep a uniform simulation and estimation grid', async function(assert) {
  const { control } = jsl.inter;
  const plant = control.tf([1], [1, 2]);
  const time = Array.from({ length: 101 }, (_, i) => i / 100);
  const absolute = time.map(value => 1700000000 + value);
  const input = time.map(() => 1);
  const expected = control.lsim(plant, input, time).y;
  const translated = control.lsim(plant, input, absolute).y;
  translated.forEach((value, i) => assert.approx(value, expected[i], 1e-10));
  const fit = control.tfest(absolute, input, expected, 1, 0);
  assert.approx(fit.sys.den[1], 2, 1e-5);
  absolute[50] += 0.002;
  assert.throws(() => control.lsim(plant, input, absolute), /uniform grid/);
  assert.throws(() => control.tfest(absolute, input, expected, 1, 0), /uniform samples/);
}, { tags: ['control', 'command-window', 'runtime-workspace-data'] });

tests.add('discrete response methods use unit-spaced samples when Ts is unspecified', async function(assert) {
  const { control } = jsl.inter;
  const unspecified = control.ss(0.5, 1, 1, 1, -1);
  const unit = control.ss(0.5, 1, 1, 1, 1);
  const input = [1, 0, 2];
  assert.deepEqual(control.lsim(unspecified, input), control.lsim(unit, input));
  assert.deepEqual(control.step(unspecified, 2), control.step(unit, 2));
  assert.deepEqual(control.initial(unspecified, [2], 2), control.initial(unit, [2], 2));
  assert.deepEqual(control.impulse(unspecified, 2), control.impulse(unit, 2));
  assert.equal(unspecified.Ts, -1);
}, { tags: ['control', 'command-window', 'runtime-workspace-data'] });

tests.add('step uses unit input on a uniform default time grid', function(assert) {
  const { control } = jsl.inter;
  const sys = control.tf([1], [1, 1]);
  const out = control.step(sys, 2.5);
  const time = Array.from({ length: 101 }, (_, index) => index * 0.025);
  const from_unit_input = control.lsim(sys, Array(101).fill(1), time, 0.025);
  assert.deepEqual(out.t, time);
  assert.deepEqual(out.y, from_unit_input.y);
  assert.equal(out.y[0], 0);
  assert.approx(out.y.at(-1), 1 - Math.exp(-2.5), 1e-12);
}, { tags: ['control', 'command-window'] });

tests.add('SLICOT interconnections and Eigen fitting use the same WASM backend', async function(assert) {
  const { control } = jsl.inter;
  const plant = control.tf([1], [1, 2]);
  const time = Array.from({ length: 101 }, (_, i) => i / 20);
  const input = time.map(() => 1);
  const output = control.lsim(plant, input, time).y;
  const { sys, error } = control.tfest(time, input, output, 1, 0);
  assert.ok(error < 1e-12);
  assert.ok(Math.abs(sys.den[1] - 2) < 1e-6);
  assert.ok(Math.abs(sys.num[0] - 1) < 1e-6);
  const powell = control.tfest(time, input, output, 1, 0, 'Powell');
  assert.ok(powell.error < 1e-8);
  const cascade = control.ss2tf(control.series(plant, control.tf([1], [1, 3])));
  assert.deepEqual(cascade, { num: [0, 0, 1], den: [1, 5, 6] });
  assert.deepEqual(control.ss2tf(control.parallelConnect(plant, 2)), { num: [2, 5], den: [1, 2] });
  assert.deepEqual(control.ss2tf(control.feedback(plant)), { num: [0, 1], den: [1, 3] });
  assert.deepEqual(control.ss2tf(control.feedback(plant, 1, 1)), { num: [0, 1], den: [1, 1] });
  assert.deepEqual(control.feedback(2, 0.5).D, [[1]]);
  const input_gains = control.ss([], [], [], [[1], [2]]);
  const output_gains = control.ss([], [], [], [[1, 2], [3, 4]]);
  assert.deepEqual(control.series(input_gains, output_gains).D, [[5], [11]]);
  assert.throws(() => control.series(plant, control.tf([1], [1, -0.5], 1)), /sample times/);
}, { tags: ['control', 'command-window'] });

tests.add('c2d converts first-order transfer functions with a zero-order hold', function(assert) {
  const { control } = jsl.inter;
  const dt = 0.1;
  const pole = Math.exp(-dt);
  const coefficients = control.c2d([1], [1, 1], dt);
  assert.equal(coefficients.num[0], 0);
  assert.approx(coefficients.num[1], 1 - pole, 1e-12);
  assert.equal(coefficients.den[0], 1);
  assert.approx(coefficients.den[1], -pole, 1e-12);
  const model = control.c2d(control.tf([1], [1, 1]), dt);
  assert.deepEqual(model, { ...coefficients, Ts: dt });
}, { tags: ['control', 'command-window'] });

tests.add('Bode and Nyquist share the native SISO frequency response', async function(assert, directory) {
  const { control, figures } = jsl.inter;
  const plant = control.tf([1], [1, 1]);
  const { mag, phase } = control.bode(plant, [1]);
  assert.ok(Math.abs(mag[0] - Math.SQRT1_2) < 1e-14);
  assert.deepEqual(phase, [-45]);
  assert.deepEqual(control.nyquist(control.ss(-1, 1, 1, 0), 1), { w: [1], real: [0.5], imag: [-0.5] });
  assert.deepEqual(control.freqresp(control.tf([1], [1, 0], 1), 0), { w: [0], real: [1], imag: [0] });
  assert.equal(control.bode(plant).w.length, 301);
  for(const [name, draw] of [['bode', () => control.bodeplot(plant, [1, 10])],
    ['nyquist', () => control.nyquistplot(plant, [1])]]) {
    const id = figure();
    try {
      await draw().ready;
      const file = pathJoin(directory, name + '.json');
      await saveFigure(id, file);
      const rendered = JSON.parse(readFile(file, 'utf8'));
      if(name === 'bode') {
        assert.equal(rendered.layout.xaxis.type, 'log');
        assert.equal(rendered.data[1].yaxis, 'y2');
      } else {
        assert.deepEqual(rendered.data.slice(0, 2).map(trace => trace.y), [[-0.5], [0.5]]);
      }
    } finally {
      await figures.closeFigure(id);
    }
  }
}, { tags: ['control', 'command-window'], workspace_directory: {}, timeout_ms: 30000 });

tests.add('basic analysis and responses handle continuous and discrete models', async function(assert, directory) {
  const { control, figures } = jsl.inter;
  const plant = control.ss(-2, 1, 1, 0);
  const t = [0, 0.5, 1];
  assert.deepEqual(control.pzmap(plant), { poles: [-2], zeros: [] });
  assert.deepEqual(control.zero(control.tf([1, 3], [1, 4, 4])), [-3]);
  assert.equal(control.dcgain(plant), 0.5);
  assert.deepEqual(control.dcgain(control.ss(-2, [1, 2], [2, 4], 0)), [[1, 2], [2, 4]]);
  assert.ok(control.isstable(plant));
  assert.equal(control.isstable(control.tf([1], [1, -1], 0.5)), false);
  assert.deepEqual(control.impulse(plant, t), control.initial(plant, [1], t));
  assert.ok(Math.abs(control.initial(plant, [2], t).y[1] - 2 * Math.exp(-1)) < 1e-14);
  const discrete = control.ss(0.5, 1, 1, 1, 0.5);
  assert.equal(control.dcgain(discrete), 3);
  assert.deepEqual(control.ssdata(discrete), control.ss([[0.5]], [[1]], [[1]], [[1]], 0.5));
  assert.deepEqual(control.tfdata(discrete), control.tf([1, 0.5], [1, -0.5], 0.5));
  assert.deepEqual(control.impulse(discrete, t).y, [2, 2, 1]);
  const id = figure();
  try {
    await control.pzplot(discrete).ready;
    const file = pathJoin(directory, 'pole-zero.json');
    await saveFigure(id, file);
    assert.equal(JSON.parse(readFile(file, 'utf8')).data[0].x.length, 129);
  } finally {
    await figures.closeFigure(id);
  }
  const A = [[0, 1], [-2, -3]], B = [[0], [1]], C = [[1, 0]];
  const model = control.ss(A, B, C, 0);
  assert.deepEqual(control.ctrb(model), [[0, 1], [1, -3]]);
  assert.deepEqual(control.obsv(A, C), [[1, 0], [0, 1]]);
  assert.ok(control.isctrb(A, B));
  assert.ok(control.isobsv(model));
  const identity = [[1, 0], [0, 1]];
  assert.deepEqual(control.ctrb(A, identity), [[1, 0, 0, 1], [0, 1, -2, -3]]);
  assert.deepEqual(control.obsv(A, identity), [...identity, ...A]);
  const diagonal = [[-1, 0], [0, -2]];
  assert.equal(control.isctrb(diagonal, B), false);
  assert.equal(control.isobsv(diagonal, C), false);
}, { tags: ['control', 'command-window'], workspace_directory: {} });

tests.add('discrete PID accumulates error and uses the chosen derivative filter', async function(assert) {
  const { control } = jsl.inter;
  const dt = 0.25;
  const pi = control.pid(2, 3, 0, 0, dt);
  assert.deepEqual(control.pole(pi), [1]);
  assert.deepEqual(control.step(pi, 0.5).y, [2.75, 3.5, 4.25]);
  const pd = control.pid(2, 0, 0.5, 0, dt);
  assert.deepEqual(control.lsim(pd, [0, 1, 1, 0]).y, [0, 4, 2, -2]);
  const filtered = control.pid(2, 3, 0.5, 0.25, dt);
  assert.deepEqual(control.step(filtered, 0.5).y, [3.75, 4, 4.5]);
  assert.deepEqual(control.pid(2, 3, 0, 0, -1).num, control.pid(2, 3, 0, 0, 1).num);
}, { tags: ['control', 'command-window', 'runtime-workspace-data'] });

tests.add('loop design computes margins, root locus, and PID coefficients', async function(assert, directory) {
  const { control, figures } = jsl.inter;
  const plant = control.tf([24], [1, 6, 11, 6]);
  const continuous = control.margin(plant), discrete = control.margin(control.c2d(plant, 0.3));
  assert.ok(Math.abs(continuous.gm - 2.5) < 1e-10);
  assert.ok(Math.abs(continuous.wcg - Math.sqrt(11)) < 1e-10);
  assert.ok(Math.abs(continuous.pm - 35.43) < 0.01);
  assert.ok(Math.abs(discrete.gm - 1.41) < 0.01);
  assert.ok(Math.abs(discrete.pm - 18.60) < 0.02);
  const absent = control.margin(control.tf([0.5], [1, 1]));
  assert.equal(absent.gm, Infinity);
  assert.equal(absent.pm, 180);
  assert.ok(Number.isNaN(absent.wcg) && Number.isNaN(absent.wcp));
  assert.deepEqual(control.pid(2, 3), control.tf([2, 3], [1, 0]));
  assert.deepEqual(control.pid(2, 3, 4, 0.25), control.tf([4.5, 2.75, 3], [0.25, 1, 0]));
  const first_order = control.tf([1], [1, 2]);
  assert.deepEqual(control.rlocus(first_order, [2, 0, 1]), { k: [2, 0, 1], r: [[-4, -2, -3]] });
  const id = figure();
  try {
    await control.rlocusplot(first_order, [0, 1]).ready;
    const file = pathJoin(directory, 'root-locus.json');
    await saveFigure(id, file);
    assert.deepEqual(JSON.parse(readFile(file, 'utf8')).data[0].x, [-2, -3]);
  } finally {
    await figures.closeFigure(id);
  }
  const A = [[0, 1], [-2, -3]], B = [[0], [1]];
  assert.deepEqual(control.place(A, B, [-2, -4]), [[6, 3]]);
  assert.deepEqual(control.place(A, B, [{ real: -1, imag: 1 }, { real: -1, imag: -1 }]), [[0, -1]]);
  assert.throws(() => control.place(A, B, [-1, { real: -1, imag: 1 }]), /conjugate/);
  const regulator = control.lqr(0, 1, 1, 1);
  assert.ok(Math.abs(regulator.K[0][0] - 1) < 1e-12);
  assert.ok(Math.abs(regulator.X[0][0] - 1) < 1e-12);
  assert.ok(Math.abs(regulator.poles[0] + 1) < 1e-12);
  const sampled = control.lqr(control.ss(0.5, 1, 1, 0, 0.2), 1, 1);
  assert.ok(sampled.poles[0] > 0 && sampled.poles[0] < 0.5);
}, { tags: ['control', 'command-window'], workspace_directory: {} });

exports.MODULE_TESTS = tests;
