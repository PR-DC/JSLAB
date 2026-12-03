/**
 * @file Shared safe value serializer tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../tester');
const { normalizeValue, safeStringify } = require('../value-serializer');
const webUtil = require('../../backend-web/node-compatibility');
var tests = new PRDC_JSLAB_TESTS();

tests.add('value serializer distinguishes repeated references from ancestor cycles', function(assert) {
  var shared = { value: 42 };
  var root = { first: shared, second: shared };
  root.self = root;
  var parsed = JSON.parse(safeStringify(root));

  assert.equal(parsed.first.value, 42);
  assert.equal(parsed.second.value, 42);
  assert.equal(parsed.self, '[Circular *$]');
}, { tags: ['unit', 'shared', 'serializer'] });

tests.add('value serializer bounds repeated references across the whole preview', function(assert) {
  let inspected = 0;
  const leaf = new Proxy({ reading: 17 }, {
    getOwnPropertyDescriptor(target, key) {
      inspected++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  let value = leaf;
  for(let depth = 0; depth < 4; depth++) value = Array(16).fill(value);
  const text = safeStringify(value, { max_depth: 4, indent: 0 });
  assert.ok(inspected < 10000, 'Repeated references expanded into ' + inspected + ' copies');
  assert.equal(JSON.parse(text)[0][0][0][0].reading, 17);
  assert.ok(text.includes('more items'));
  const flat = normalizeValue(Array(10000).fill(1), { max_array_length: 10000 });
  assert.equal(flat.length, 10000);
  assert.equal(flat.at(-1), 1);
}, { tags: ['unit', 'shared', 'serializer'] });

tests.add('value serializer only reads descriptors for displayed properties', function(assert) {
  let inspected = 0;
  const value = new Proxy({ first: 1, second: 2, third: 3 }, {
    getOwnPropertyDescriptor(target, key) {
      inspected++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  const preview = JSON.parse(safeStringify(value, { max_properties: 2 }));
  assert.equal(preview.first, 1);
  assert.equal(preview.second, 2);
  assert.equal(preview.third, undefined);
  assert.equal(inspected, 2);
}, { tags: ['unit', 'shared', 'serializer'] });

tests.add('value serializer reports accessors without invoking getters', function(assert) {
  var calls = 0;
  var value = {};
  Object.defineProperty(value, 'computed', {
    enumerable: true,
    get: function() {
      calls++;
      return 7;
    },
    set: function() {}
  });
  Object.defineProperty(value, 'writeOnly', { set: function() {} });

  var parsed = JSON.parse(safeStringify(value));

  assert.equal(parsed.computed, '[Getter/Setter]');
  assert.equal(parsed.writeOnly, '[Setter]');
  assert.equal(calls, 0);
}, { tags: ['unit', 'shared', 'serializer'] });

tests.add('value serializer counts native collection entries without reading a custom size', function(assert) {
  const map = new Map([['first', 1], ['second', 2]]);
  const set = new Set([1, 2]);
  for(const collection of [map, set]) {
    Object.defineProperty(collection, 'size', { get() { assert.fail('Custom size getter ran'); } });
  }
  const options = { max_properties: 1 };
  assert.deepEqual(JSON.parse(safeStringify(map, options)), {
    type: 'Map(2)', entries: [['first', 1]], overflow: 1
  });
  assert.deepEqual(JSON.parse(safeStringify(set, options)), {
    type: 'Set(2)', values: [1], overflow: 1
  });
}, { tags: ['unit', 'shared', 'serializer'] });

tests.add('value serializer uses native binary lengths without reading custom properties', function(assert) {
  const typed = new Float64Array([10, 20]);
  const view = new DataView(new ArrayBuffer(16));
  let reads = 0;
  for(const value of [typed, view]) {
    Object.defineProperty(value, 'length', { get() { reads++; return 1000000; } });
  }

  const preview = JSON.parse(safeStringify({ typed, view }, { max_array_length: 1 }));
  assert.equal(reads, 0);
  assert.equal(preview.typed[0], 10);
  assert.ok(preview.typed[1].includes('1 more items'));
  assert.deepEqual(preview.view, []);
  assert.deepEqual(JSON.parse(safeStringify({ typed, view }, { max_depth: 0 })), {
    typed: '[Float64Array(2)]', view: '[DataView]'
  });
  assert.equal(reads, 0);
}, { tags: ['unit', 'shared', 'serializer'] });

tests.add('value serializer preserves unsupported JSON primitives as readable values', function(assert) {
  var parsed = JSON.parse(safeStringify({
    bigint: 12n,
    missing: undefined,
    nan: NaN,
    infinite: Infinity,
    symbol: Symbol('sample'),
    fun: function named() {}
  }));

  assert.equal(parsed.bigint, '12n');
  assert.equal(parsed.missing, '[undefined]');
  assert.equal(parsed.nan, 'NaN');
  assert.equal(parsed.infinite, 'Infinity');
  assert.equal(parsed.symbol, 'Symbol(sample)');
  assert.equal(parsed.fun, '[Function: named]');
}, { tags: ['unit', 'shared', 'serializer'] });

tests.add('value serializer bounds arrays properties strings and depth', function(assert) {
  var value = { text: 'abcdefghij', nested: { child: { value: 1 } }, a: 1, b: 2, c: 3 };
  var normalized = normalizeValue(value, {
    max_depth: 1,
    max_properties: 4,
    max_string_length: 8,
    max_array_length: 2
  });
  var array = normalizeValue([1, 2, 3, 4], { max_array_length: 2 });

  assert.ok(normalized.text.includes('truncated'));
  assert.ok(String(normalized.nested.child).includes('Object'));
  assert.ok(Object.prototype.hasOwnProperty.call(normalized, '…'));
  assert.equal(array.length, 3);
  assert.ok(array[2].includes('2 more items'));
}, { tags: ['unit', 'shared', 'serializer'] });

tests.add('value serializer bounds Error fields and handles circular diagnostic data', function(assert) {
  const error = new Error('telemetry');
  let getter_calls = 0;
  Object.defineProperty(error, 'name', { value: 'TelemetryError' });
  Object.defineProperty(error, 'stack', { value: 'Trace\n'.repeat(20000) });
  error.message = {
    parent: error,
    get diagnostic() { getter_calls++; return 'unexpected'; }
  };

  const text = safeStringify(error, { max_string_length: 64 });
  const parsed = JSON.parse(text);

  assert.equal(parsed.name, 'TelemetryError');
  assert.equal(parsed.message.parent, '[Circular *$]');
  assert.equal(parsed.message.diagnostic, '[Getter]');
  assert.ok(parsed.stack.startsWith('Trace\n'));
  assert.ok(parsed.stack.includes('truncated'));
  assert.ok(text.length < 400);
  assert.equal(getter_calls, 0);
}, { tags: ['unit', 'shared', 'serializer'] });

tests.add('value serializer escapes the final HTML output only when requested', function(assert) {
  var plain = safeStringify({ html: '<script>' });
  var escaped = safeStringify({ html: '<script>' }, { escape_html: true });

  assert.ok(plain.includes('<script>'));
  assert.ok(escaped.includes('&lt;script&gt;'));
  assert.equal(escaped.includes('<script>'), false);
}, { tags: ['unit', 'shared', 'serializer'] });

tests.add('web util.inspect uses the shared serializer for cyclic objects', function(assert) {
  var value = { count: 1n };
  value.self = value;
  var text = webUtil.inspect(value, { compact: true });

  assert.ok(text.includes('1n'));
  assert.ok(text.includes('[Circular *$]'));
}, { tags: ['unit', 'shared', 'serializer'] });

exports.MODULE_TESTS = tests;
