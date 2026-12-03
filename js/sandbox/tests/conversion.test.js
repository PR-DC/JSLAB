/**
 * @file JSLAB conversion submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_LIB_CONVERSION } = require('../conversion');
const { PRDC_JSLAB_LIB_FORMAT } = require('../format');
var tests = new PRDC_JSLAB_TESTS();

tests.add('speech keeps queued messages distinct and releases them on workspace cleanup', function(assert) {
  const queued = [];
  const cleanups = new Set();
  const voice = {};
  let canceled = 0;
  const context = {
    SpeechSynthesisUtterance: function(text) { this.text = text; },
    speechSynthesis: { speak: utterance => queued.push(utterance), cancel() { canceled++; } }
  };
  const env = { context, speech: { voice } };
  const conversion = new PRDC_JSLAB_LIB_CONVERSION({ inter: { env }, addForCleanup(_owner, cleanup) {
    cleanups.add(cleanup);
    return () => cleanups.delete(cleanup);
  } });
  conversion.speak('first');
  conversion.speak('second');
  assert.deepEqual(queued.map(utterance => utterance.text), ['first', 'second']);
  assert.equal(queued[0].voice, voice);
  assert.equal(cleanups.size, 1);
  queued[0].onend();
  queued[1].onerror();
  assert.equal(cleanups.size, 0);
  assert.equal(canceled, 0);

  conversion.speak('retired');
  const late = queued[2].onend;
  const [cleanup] = cleanups;
  cleanups.delete(cleanup);
  cleanup();
  assert.equal(canceled, 1);
  assert.equal(queued[2].onend, null);
  conversion.speak('new workspace');
  late();
  assert.equal(cleanups.size, 1);
  queued[3].onend();
  assert.equal(cleanups.size, 0);

  env.is_worker = true;
  conversion.speak('worker');
  assert.equal(queued.length, 4);
}, { tags: ['unit', 'conversion'] });

tests.add('changeExtension and removeExtension manipulate paths', function(assert) {
  const conversion = jsl.inter.conversion;
  assert.equal(conversion.changeExtension('file.txt', 'jsl'), 'file.jsl');
  assert.equal(conversion.removeExtension('archive.tar.gz'), 'archive.tar');
  assert.equal(conversion.changeExtension('logs.v1/flight', 'csv'), 'logs.v1/flight.csv');
  assert.equal(conversion.removeExtension('logs.v1/flight'), 'logs.v1/flight');
  assert.equal(conversion.changeExtension('logs.v1\\flight', 'csv'), 'logs.v1\\flight.csv');
  assert.equal(conversion.removeExtension('logs.v1\\flight.csv'), 'logs.v1\\flight');
}, { tags: ['unit', 'conversion'] });

tests.add('getEnumVal returns the key of the first matching entry in a sparse enum', function(assert) {
  const conversion = jsl.inter.conversion;
  const modes = { 3: { name: 'AUTO' }, 6: { name: 'RTL' }, 17: { name: 'AUTO' } };
  assert.equal(conversion.getEnumVal(modes, 'name', 'AUTO'), 3);
  assert.equal(conversion.getEnumVal(modes, 'name', 'RTL'), 6);
  assert.equal(conversion.getEnumVal(modes, 'name', 'STABILIZE'), -1);
}, { tags: ['unit', 'conversion'] });

tests.add('extend merges object sources into the same target and skips other values', function(assert) {
  const target = { enabled: false };
  const result = jsl.inter.conversion.extend(target, null, 'ignore', { enabled: true, rate: 10 }, { rate: 20 });
  assert.equal(result, target);
  assert.deepEqual(result, { enabled: true, rate: 20 });
}, { tags: ['unit', 'conversion'] });

tests.add('num2str respects precision', function(assert) {
  assert.equal(jsl.conversion.num2str(3.14159, 2), '3.14');
}, { tags: ['unit', 'conversion'] });

tests.add('elapsed time formatting keeps all minutes and one sign for negative durations', function(assert) {
  const conversion = Object.create(PRDC_JSLAB_LIB_CONVERSION.prototype);
  assert.equal(conversion.ms2time(59999), '00:59');
  assert.equal(conversion.ms2time(100 * 60000), '100:00');
  assert.equal(conversion.ms2time(183 * 60000 + 5000), '183:05');
  assert.equal(conversion.ms2time(-65000), '-01:05');
  assert.equal(conversion.ms2time(-999), '00:00');
  assert.throws(() => conversion.ms2time(Infinity), RangeError);
}, { tags: ['unit', 'conversion'] });

tests.add('LaTeX formatting handles unfinished groups without rescanning their suffixes', function(assert) {
  const conversion = Object.create(PRDC_JSLAB_LIB_CONVERSION.prototype);
  const groups = 12000;
  const incomplete = '\\sqrt{'.repeat(groups) + 'x';
  const started = performance.now();
  const output = conversion.latexToHtml(incomplete);
  assert.ok(performance.now() - started < 2000, 'Unfinished LaTeX groups delayed formatting');
  assert.ok(output === 'sqrt'.repeat(groups) + 'x');
  assert.equal(conversion.latexToHtml('\\frac{\\sqrt{x}}{y_{2}}'), '(√(x))/(y<sub>2</sub>)');
  assert.equal(conversion.latexToHtml('\\sqrt{\\sqrt{x}'), 'sqrt√(x)');
  assert.equal(conversion.latexToHtml('x^{unfinished'), 'x<sup></sup>');
}, { tags: ['unit', 'conversion'] });

tests.add('nested LaTeX groups escape source text once and keep generated formatting', function(assert) {
  const conversion = Object.create(PRDC_JSLAB_LIB_CONVERSION.prototype);
  assert.equal(conversion.latexToHtml('\\text{a < b & c}'), 'a &lt; b &amp; c');
  assert.equal(conversion.latexToHtml('x^{a < b}'), 'x<sup>a &lt; b</sup>');
  assert.equal(conversion.latexToHtml('\\sqrt{\\mathbf{a > b}}'), '√(<b>a &gt; b</b>)');
  assert.equal(conversion.latexToHtml('\\text{<div> &lt;}'), '&lt;div&gt; &amp;lt;');
}, { tags: ['unit', 'conversion'] });

tests.add('numToHexStr builds uppercase padded hex', function(assert) {
  assert.equal(jsl.conversion.numToHexStr(255, 4, false), '00FF');
  assert.equal(jsl.conversion.numToHexStr(255, 4, true), '0x00FF');
}, { tags: ['unit', 'conversion'] });

tests.add('uint8 conversion helpers decode signed integers', function(assert) {
  assert.equal(jsl.conversion.uint8sToInt16(0x7F, 0xFF), 32767);
  assert.equal(jsl.conversion.uint8sToInt16(0xFF, 0xFF), -1);
  assert.equal(jsl.conversion.uint8sToInt32(0x00, 0x00, 0x00, 0x2A), 42);
  assert.equal(jsl.conversion.uint8sToInt32(0xFF, 0xFF, 0xFF, 0xFF), -1);
  assert.equal(jsl.conversion.uint8sToInt32(0x80, 0x00, 0x00, 0x00), -(2 ** 31));
  assert.equal(jsl.conversion.uint16ToInt16(0x8000), -(2 ** 15));
  assert.equal(jsl.conversion.uint16ToInt16(0xFFFF), -1);
}, { tags: ['unit', 'conversion'] });

tests.add('byte decoders distinguish truncated fields from complete zero values', function(assert) {
  const conversion = Object.create(PRDC_JSLAB_LIB_CONVERSION.prototype);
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
}, { tags: ['unit', 'conversion'] });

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
}, { tags: ['unit', 'conversion'] });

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
}, { tags: ['unit', 'conversion'] });

tests.add('unchanged missing telemetry does not request updates on every sample', function(assert) {
  const conversion = Object.create(PRDC_JSLAB_LIB_CONVERSION.prototype);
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
}, { tags: ['unit', 'conversion'] });

tests.add('round and roundIf provide deterministic rounding', function(assert) {
  assert.equal(jsl.conversion.round(3.14159, 3), 3.142);
  assert.equal(jsl.conversion.roundIf(2.5, 0), 3);
}, { tags: ['unit', 'conversion'] });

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
}, { tags: ['unit', 'conversion'] });

tests.add('arrayToHexStr and uint8ToString serialize bytes', function(assert) {
  assert.equal(jsl.conversion.arrayToHexStr([0, 255], true), '0x00 0xFF');
  assert.equal(jsl.conversion.uint8ToString(Uint8Array.from([65, 66, 67])), 'ABC');
}, { tags: ['unit', 'conversion'] });

tests.add('uint8ToString and arrayToASCII accept large buffers without changing byte values', function(assert) {
  const conversion = jsl.inter.conversion;
  const bytes = new Uint8Array(256 * 1024).fill(0xE9);
  bytes[0] = 0;
  bytes[bytes.length - 1] = 0xFF;
  const expected = '\x00' + '\xE9'.repeat(bytes.length - 2) + '\xFF';
  assert.ok(conversion.uint8ToString(bytes) === expected);
  assert.ok(conversion.arrayToASCII(bytes) === expected);
  assert.equal(conversion.arrayToASCII(new Set([65, 66])), 'AB');
}, { tags: ['unit', 'conversion'] });

tests.add('arrayToHexStr formats byte views and returns empty text for no bytes', function(assert) {
  const conversion = Object.create(PRDC_JSLAB_LIB_CONVERSION.prototype);
  const bytes = Uint8Array.from({ length: 258 }, (_, index) => (index - 1) & 255);
  const view = bytes.subarray(1, -1);
  const expected = Array.from({ length: 256 }, (_, index) => index.toString(16).toUpperCase().padStart(2, '0'));
  assert.equal(conversion.arrayToHexStr(view, false), expected.join(' '));
  assert.equal(conversion.arrayToHexStr(view), expected.map(hex => '0x' + hex).join(' '));
  assert.equal(conversion.arrayToHexStr([257, -1]), '0x01 0xFF');
  assert.equal(conversion.arrayToHexStr(view.subarray(0, 0)), '');
}, { tags: ['unit', 'conversion'] });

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
}, { tags: ['unit', 'conversion'] });

tests.add('simple CSV exports preserve separators, quotes and line breaks inside fields', function(assert) {
  const jsl = { inter: { env: {} } };
  const format = jsl.inter.format = new PRDC_JSLAB_LIB_FORMAT(jsl);
  const conversion = new PRDC_JSLAB_LIB_CONVERSION(jsl);
  const row = ['a;b', 'say "hi"', 'line\nbreak', null];
  assert.deepEqual(format.parseCsvText(conversion.simpleArray2Csv([row], ';'), ';'),
    [['a;b', 'say "hi"', 'line\nbreak', '']]);
  const columns = { 'first;field': ['a;b', 'say "hi"'], second: ['line\nbreak'] };
  assert.deepEqual(format.parseCsvText(conversion.simpleObj2Csv(columns, ';'), ';'),
    [['first;field', 'second'], ['a;b', 'line\nbreak'], ['say "hi"', '']]);
}, { tags: ['unit', 'conversion'] });

tests.add('simpleObj2Csv handles a wide export with uneven columns', function(assert) {
  const jsl = { inter: { env: {} } };
  jsl.inter.format = new PRDC_JSLAB_LIB_FORMAT(jsl);
  const conversion = new PRDC_JSLAB_LIB_CONVERSION(jsl);
  const column_count = 150000;
  const data = Object.fromEntries(Array.from({ length: column_count }, (_, index) => ['c' + index, []]));
  data.c0 = [1, 2];
  data['c' + (column_count - 1)] = [3];
  const [header, first, second, end] = conversion.simpleObj2Csv(data).split('\n');
  assert.equal(header.split(',').length, column_count);
  assert.equal(first, '1' + ','.repeat(column_count - 1) + '3');
  assert.equal(second, '2' + ','.repeat(column_count - 1));
  assert.equal(end, '');
}, { tags: ['unit', 'conversion'] });

tests.add('file blob URLs share workspace cleanup and each new workspace gets a fresh batch', async function(assert) {
  const path = require('node:path').posix;
  const { resolveObjectURL } = require('node:buffer');
  const reads = [], urls = [], cleanup = [];
  const files = new Map([['data.bin', Uint8Array.of(0, 255)], ['/app/bundled.bin', Uint8Array.of(3, 4)]]);
  const env = { pathJoin: path.join, pathIsAbsolute: path.isAbsolute,
    readFileSync(name) { reads.push(name); return files.get(name) ?? false; } };
  const conversion = new PRDC_JSLAB_LIB_CONVERSION({ app_path: '/app', inter: { env },
    addForCleanup(_owner, release) { cleanup.push(release); } });
  try {
    for(const [name, bytes] of [['data.bin', [0, 255]], ['bundled.bin', [3, 4]]]) {
      const url = conversion.data2blobUrl(name);
      urls.push(url);
      const blob = resolveObjectURL(url) || await (await fetch(url)).blob();
      assert.deepEqual(Array.from(new Uint8Array(await blob.arrayBuffer())), bytes);
    }
    assert.equal(conversion.data2blobUrl('/no.bin'), false);
    assert.deepEqual(reads, ['data.bin', 'bundled.bin', '/app/bundled.bin', '/no.bin']);
    assert.equal(cleanup.length, 1);
    URL.revokeObjectURL(urls[0]);
    cleanup.shift()();
    for(const url of urls) {
      if(url.startsWith('blob:nodedata:')) assert.equal(resolveObjectURL(url), undefined);
      else await assert.rejects(fetch(url));
    }
    const next = conversion.data2blobUrl('data.bin');
    urls.push(next);
    assert.equal(cleanup.length, 1);
    cleanup.shift()();
    if(next.startsWith('blob:nodedata:')) assert.equal(resolveObjectURL(next), undefined);
    else await assert.rejects(fetch(next));
  } finally {
    for(const url of urls) URL.revokeObjectURL(url);
  }
}, { tags: ['unit', 'conversion'] });

exports.MODULE_TESTS = tests;
