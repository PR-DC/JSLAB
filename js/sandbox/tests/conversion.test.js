/**
 * @file JSLAB conversion submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

tests.add('speech keeps queued messages distinct and releases them on workspace cleanup', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'speech queue and workspace cleanup',
    workspace_fixture: fixtures['workspace-observation'],
    fun: async function(assert, observe) {
      const { env } = jsl.inter;
      const cleanup_count = jsl.cleanup_registry.length;
      if(env.is_worker) {
        assert.equal(speak('worker speech capability check'), undefined);
        assert.equal(jsl.cleanup_registry.length, cleanup_count);
        return;
      }

      const context = Object.getOwnPropertyDescriptor(env, 'context').value;
      const synthesis = context.speechSynthesis;
      const queued = [];
      let cancellations = 0;
      observe(synthesis, 'speak', (proceed, utterance) => {
        queued.push(utterance);
        return proceed();
      });
      observe(synthesis, 'cancel', proceed => {
        cancellations++;
        return proceed();
      });
      // Keep the native queue paused while signaling utterance completion from the host boundary.
      synthesis.pause();
      try {
        speak('first');
        speak('second');
        assert.deepEqual(queued.map(utterance => utterance.text), ['first', 'second']);
        assert.ok(queued.every(utterance => utterance instanceof context.SpeechSynthesisUtterance));
        assert.equal(queued[0].voice?.name, env.speech.voice?.name);
        assert.equal(jsl.cleanup_registry.length, cleanup_count + 1);
        queued[0].dispatchEvent(new Event('end'));
        queued[1].dispatchEvent(new Event('error'));
        assert.equal(jsl.cleanup_registry.length, cleanup_count);
        assert.equal(cancellations, 0);

        speak('retired');
        const late = queued[2].onend;
        void clear;
        assert.equal(cancellations, 1);
        assert.equal(queued[2].onend, null);
        speak('new workspace');
        late.call(queued[2], new Event('end'));
        assert.equal(jsl.cleanup_registry.length, 1);
        queued[3].dispatchEvent(new Event('end'));
        assert.equal(jsl.cleanup_registry.length, 0);
      } finally {
        await jsl.doCleanup();
        synthesis.cancel();
        synthesis.resume();
      }
    }
  }, assert);
}, { tags: ['gui', 'conversion', 'speech'], gui_overrides: ['workspace-observation'] });

tests.add('changeExtension and removeExtension manipulate paths', function(assert) {
  const conversion = jsl.inter.conversion;
  assert.equal(conversion.changeExtension('file.txt', 'jsl'), 'file.jsl');
  assert.equal(conversion.removeExtension('archive.tar.gz'), 'archive.tar');
  assert.equal(conversion.changeExtension('logs.v1/flight', 'csv'), 'logs.v1/flight.csv');
  assert.equal(conversion.removeExtension('logs.v1/flight'), 'logs.v1/flight');
  assert.equal(conversion.changeExtension('logs.v1\\flight', 'csv'), 'logs.v1\\flight.csv');
  assert.equal(conversion.removeExtension('logs.v1\\flight.csv'), 'logs.v1\\flight');
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('getEnumVal returns the key of the first matching entry in a sparse enum', function(assert) {
  const conversion = jsl.inter.conversion;
  const modes = { 3: { name: 'AUTO' }, 6: { name: 'RTL' }, 17: { name: 'AUTO' } };
  assert.equal(conversion.getEnumVal(modes, 'name', 'AUTO'), 3);
  assert.equal(conversion.getEnumVal(modes, 'name', 'RTL'), 6);
  assert.equal(conversion.getEnumVal(modes, 'name', 'STABILIZE'), -1);
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('extend merges object sources into the same target and skips other values', function(assert) {
  const target = { enabled: false };
  const result = jsl.inter.conversion.extend(target, null, 'ignore', { enabled: true, rate: 10 }, { rate: 20 });
  assert.equal(result, target);
  assert.deepEqual(result, { enabled: true, rate: 20 });
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('num2str respects precision', function(assert) {
  assert.equal(jsl.conversion.num2str(3.14159, 2), '3.14');
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('elapsed time formatting keeps all minutes and one sign for negative durations', function(assert) {
  const { conversion } = jsl.inter;
  assert.equal(conversion.ms2time(59999), '00:59');
  assert.equal(conversion.ms2time(100 * 60000), '100:00');
  assert.equal(conversion.ms2time(183 * 60000 + 5000), '183:05');
  assert.equal(conversion.ms2time(-65000), '-01:05');
  assert.equal(conversion.ms2time(-999), '00:00');
  assert.throws(() => conversion.ms2time(Infinity), RangeError);
}, { tags: ['conversion', 'command-window'] });

tests.add('LaTeX formatting handles unfinished groups without rescanning their suffixes', function(assert) {
  const { conversion } = jsl.inter;
  const groups = 12000;
  const incomplete = '\\sqrt{'.repeat(groups) + 'x';
  const started = performance.now();
  const output = conversion.latexToHtml(incomplete);
  assert.ok(performance.now() - started < 2000, 'Unfinished LaTeX groups delayed formatting');
  assert.ok(output === 'sqrt'.repeat(groups) + 'x');
  assert.equal(conversion.latexToHtml('\\frac{\\sqrt{x}}{y_{2}}'), '(√(x))/(y<sub>2</sub>)');
  assert.equal(conversion.latexToHtml('\\sqrt{\\sqrt{x}'), 'sqrt√(x)');
  assert.equal(conversion.latexToHtml('x^{unfinished'), 'x<sup></sup>');
}, { tags: ['conversion', 'command-window'] });

tests.add('nested LaTeX groups escape source text once and keep generated formatting', function(assert) {
  const { conversion } = jsl.inter;
  assert.equal(conversion.latexToHtml('\\text{a < b & c}'), 'a &lt; b &amp; c');
  assert.equal(conversion.latexToHtml('x^{a < b}'), 'x<sup>a &lt; b</sup>');
  assert.equal(conversion.latexToHtml('\\sqrt{\\mathbf{a > b}}'), '√(<b>a &gt; b</b>)');
  assert.equal(conversion.latexToHtml('\\text{<div> &lt;}'), '&lt;div&gt; &amp;lt;');
}, { tags: ['conversion', 'command-window'] });

tests.add('numToHexStr builds uppercase padded hex', function(assert) {
  assert.equal(jsl.conversion.numToHexStr(255, 4, false), '00FF');
  assert.equal(jsl.conversion.numToHexStr(255, 4, true), '0x00FF');
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('uint8 conversion helpers decode signed integers', function(assert) {
  assert.equal(jsl.conversion.uint8sToInt16(0x7F, 0xFF), 32767);
  assert.equal(jsl.conversion.uint8sToInt16(0xFF, 0xFF), -1);
  assert.equal(jsl.conversion.uint8sToInt32(0x00, 0x00, 0x00, 0x2A), 42);
  assert.equal(jsl.conversion.uint8sToInt32(0xFF, 0xFF, 0xFF, 0xFF), -1);
  assert.equal(jsl.conversion.uint8sToInt32(0x80, 0x00, 0x00, 0x00), -(2 ** 31));
  assert.equal(jsl.conversion.uint16ToInt16(0x8000), -(2 ** 15));
  assert.equal(jsl.conversion.uint16ToInt16(0xFFFF), -1);
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('byte decoders distinguish truncated fields from complete zero values', function(assert) {
  const { conversion } = jsl.inter;
  const frame = Uint8Array.of(0xff, 0, 0, 0x80, 0x3f, 0xff);
  const field = frame.subarray(1, 5);
  assert.equal(conversion.uint8sToInt16(...field.subarray(0, 2)), 0);
  assert.equal(conversion.uint8sToInt32(...field), 0x803f);
  assert.equal(conversion.uint8sToFloat(...field), 1);
  assert.ok(Number.isNaN(conversion.uint8sToInt16(...field.subarray(0, 1))));
  assert.ok(Number.isNaN(conversion.uint8sToInt32(...field.subarray(0, 3))));
  assert.ok(Number.isNaN(conversion.uint8sToFloat(...field.subarray(0, 3))));
  assert.ok(Number.isNaN(conversion.uint8sToInt16(undefined, 0)));
  assert.ok(Number.isNaN(conversion.uint8sToInt32(0, null, 0, 0)));
  assert.ok(Number.isNaN(conversion.uint8sToFloat(0, 0, undefined, 0)));
}, { tags: ['conversion', 'command-window'] });

tests.add('NED rotation accepts typed telemetry vectors and keeps the normal matrix output', function(assert) {
  const rotation = jsl.context.ned2rpy(0, 0, Math.PI / 2);
  const vector = new Float64Array([1, 0, 0]);
  const rotated = jsl.context.ned2rpy(0, 0, Math.PI / 2, vector);
  assert.approx(rotated[0], 0, 1e-12);
  assert.approx(rotated[1], -1, 1e-12);
  assert.approx(rotated[2], 0, 1e-12);
  assert.deepEqual(rotated, rotation.map(row => row[0]));
  assert.deepEqual(Array.from(vector), [1, 0, 0]);
  assert.deepEqual(jsl.context.ned2rpy(0, 0, Math.PI / 2, [[1], [0], [0]]), rotated.map(value => [value]));
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('uint8sToFloat decodes IEEE754 float bytes', function(assert) {
  // 1.0f little-endian bytes
  assert.approx(jsl.conversion.uint8sToFloat(0x00, 0x00, 0x80, 0x3F), 1, 1e-6);
  const conversion = jsl.inter.conversion;
  assert.ok(Object.is(conversion.uint8sToFloat(0, 0, 0, 0), 0));
  assert.ok(Object.is(conversion.uint8sToFloat(0, 0, 0, 0x80), -0));
  assert.equal(conversion.uint8sToFloat(1, 0, 0, 0), 2 ** -149);
  assert.equal(conversion.uint8sToFloat(0, 0, 0x80, 0x7F), Infinity);
  assert.equal(conversion.uint8sToFloat(0, 0, 0x80, 0xFF), -Infinity);
  assert.ok(Number.isNaN(conversion.uint8sToFloat(0, 0, 0xC0, 0x7F)));
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('unchanged missing telemetry does not request updates on every sample', function(assert) {
  const { conversion } = jsl.inter;
  let value = 5;
  let reads = 0;
  const sample = { get value() { reads++; return value; }, last_value: 4 };
  assert.equal(conversion.checkValueUpdate(sample), true);
  assert.equal(sample.last_value, 5);
  assert.equal(reads, 1);
  value = '5';
  assert.equal(conversion.checkValueUpdate(sample), false);
  value = NaN;
  assert.equal(conversion.checkValueUpdate(sample), true);
  assert.equal(conversion.checkValueUpdate(sample), false);
  value = 6;
  assert.equal(conversion.checkValueUpdate(sample), true);
  assert.equal(sample.last_value, 6);
}, { tags: ['conversion', 'command-window'] });

tests.add('round and roundIf provide deterministic rounding', function(assert) {
  assert.equal(jsl.conversion.round(3.14159, 3), 3.142);
  assert.equal(jsl.conversion.roundIf(2.5, 0), 3);
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('getBitFlags decodes sparse bit positions, including the high bit of a 32-bit field', function(assert) {
  const names = { 5: { short: 'GPS' }, 7: { short: 'VISION' }, 31: { short: 'EXTENSION' } };
  const flags = { GPS: 1, VISION: 0, EXTENSION: 1 };
  const unsigned = 0x80000020;
  assert.deepEqual(jsl.conversion.getBitFlags(names, 'short', unsigned), flags);
  assert.deepEqual(jsl.conversion.getBitFlags(names, 'short', unsigned | 0), flags);
  assert.deepEqual(jsl.conversion.getBitFlags(names, 'short', 0), { GPS: 0, VISION: 0, EXTENSION: 0 });
  const dense = Array.from({ length: 32 }, (_, bit) => ({ short: 'bit' + bit }));
  assert.deepEqual(Object.values(jsl.conversion.getBitFlags(dense, 'short', unsigned)),
    Array.from({ length: 32 }, (_, bit) => Number(bit === 5 || bit === 31)));
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('arrayToHexStr and uint8ToString serialize bytes', function(assert) {
  assert.equal(jsl.conversion.arrayToHexStr([0, 255], true), '0x00 0xFF');
  assert.equal(jsl.conversion.uint8ToString(Uint8Array.from([65, 66, 67])), 'ABC');
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('uint8ToString and arrayToASCII accept large buffers without changing byte values', function(assert) {
  const conversion = jsl.inter.conversion;
  const bytes = new Uint8Array(256 * 1024).fill(0xE9);
  bytes[0] = 0;
  bytes[bytes.length - 1] = 0xFF;
  const expected = '\x00' + '\xE9'.repeat(bytes.length - 2) + '\xFF';
  assert.ok(conversion.uint8ToString(bytes) === expected);
  assert.ok(conversion.arrayToASCII(bytes) === expected);
  assert.equal(conversion.arrayToASCII(new Set([65, 66])), 'AB');
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('arrayToHexStr formats byte views and returns empty text for no bytes', function(assert) {
  const { conversion } = jsl.inter;
  const bytes = Uint8Array.from({ length: 258 }, (_, index) => (index - 1) & 255);
  const view = bytes.subarray(1, -1);
  const expected = Array.from({ length: 256 }, (_, index) => index.toString(16).toUpperCase().padStart(2, '0'));
  assert.equal(conversion.arrayToHexStr(view, false), expected.join(' '));
  assert.equal(conversion.arrayToHexStr(view), expected.map(hex => '0x' + hex).join(' '));
  assert.equal(conversion.arrayToHexStr([257, -1]), '0x01 0xFF');
  assert.equal(conversion.arrayToHexStr(view.subarray(0, 0)), '');
}, { tags: ['conversion', 'command-window'] });

tests.add('CSV conversion helpers return delimited text', function(assert) {
  var obj_csv = jsl.conversion.simpleObj2Csv({
    a: [1, 2],
    b: [3, 4]
  });
  assert.ok(obj_csv.includes('a,b'));
  assert.ok(obj_csv.includes('1,3'));

  var arr_csv = jsl.conversion.simpleArray2Csv([[1, 2], [3, 4]]);
  assert.ok(arr_csv.includes('1,2'));
  assert.ok(arr_csv.includes('3,4'));
}, { tags: ['conversion', 'command-window', 'runtime-workspace-data'] });

tests.add('simple CSV exports preserve separators, quotes and line breaks inside fields', function(assert) {
  const { conversion, format } = jsl.inter;
  const row = ['a;b', 'say "hi"', 'line\nbreak', null];
  assert.deepEqual(format.parseCsvText(conversion.simpleArray2Csv([row], ';'), ';'),
    [['a;b', 'say "hi"', 'line\nbreak', '']]);
  const columns = { 'first;field': ['a;b', 'say "hi"'], second: ['line\nbreak'] };
  assert.deepEqual(format.parseCsvText(conversion.simpleObj2Csv(columns, ';'), ';'),
    [['first;field', 'second'], ['a;b', 'line\nbreak'], ['say "hi"', '']]);
}, { tags: ['conversion', 'command-window'] });

tests.add('simpleObj2Csv handles a wide export with uneven columns', function(assert) {
  const { conversion } = jsl.inter;
  const column_count = 150000;
  const data = Object.fromEntries(Array.from({ length: column_count }, (_, index) => ['c' + index, []]));
  data.c0 = [1, 2];
  data['c' + (column_count - 1)] = [3];
  const [header, first, second, end] = conversion.simpleObj2Csv(data).split('\n');
  assert.equal(header.split(',').length, column_count);
  assert.equal(first, '1' + ','.repeat(column_count - 1) + '3');
  assert.equal(second, '2' + ','.repeat(column_count - 1));
  assert.equal(end, '');
}, { tags: ['conversion', 'command-window'] });

tests.add('file blob URLs share workspace cleanup and each new workspace gets a fresh batch', async function(assert, directory) {
  const { conversion } = jsl.inter;
  const asset = 'css/presentation.css';
  const file = pathJoin(directory, 'data.bin');
  const empty_file = pathJoin(directory, 'empty.bin');
  const urls = new Set();
  const open = name => {
    const url = conversion.data2blobUrl(name);
    assert.ok(typeof url === 'string' && url.startsWith('blob:'), name);
    urls.add(url);
    return url;
  };
  try {
    assert.ok(writeFile(file, Uint8Array.of(0, 255)) !== false);
    assert.ok(writeFile(empty_file, new Uint8Array(0)) !== false);
    const local = open(file);
    const empty = open(empty_file);
    const bundled = open(asset);
    const bytes = new Uint8Array(await (await fetch(local)).arrayBuffer());
    assert.deepEqual(Array.from(bytes), [0, 255]);
    assert.equal((await (await fetch(empty)).blob()).size, 0);
    assert.ok((await (await fetch(bundled)).text()).includes('table{border-collapse:collapse'));
    assert.equal(conversion.data2blobUrl(pathJoin(directory, 'missing.bin')), false);
    URL.revokeObjectURL(local);
    void clear;
    await assert.rejects(fetch(local));
    await assert.rejects(fetch(empty));
    await assert.rejects(fetch(bundled));

    const next = open(file);
    assert.ok(next !== local);
    assert.deepEqual(Array.from(new Uint8Array(await (await fetch(next)).arrayBuffer())), [0, 255]);
    void clear;
    await assert.rejects(fetch(next));
  } finally {
    for(const url of urls) URL.revokeObjectURL(url);
  }
}, { tags: ['conversion', 'command-window'], workspace_directory: {} });

exports.MODULE_TESTS = tests;
