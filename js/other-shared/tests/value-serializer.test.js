/**
 * @file Shared safe value serializer tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../tester');
const path = require('node:path');
const { buildSync } = require('esbuild');
var tests = new PRDC_JSLAB_TESTS();

tests.add('value serializer distinguishes repeated references from ancestor cycles', function(assert) {
  var shared = { value: 42 };
  var root = { first: shared, second: shared };
  root.self = root;
  var parsed = JSON.parse(jsl.inter.format.safeStringify(root, 3, false));

  assert.equal(parsed.first.value, 42);
  assert.equal(parsed.second.value, 42);
  assert.equal(parsed.self, '[Circular *$]');
}, { tags: ['command-window', 'shared', 'serializer'] });

tests.add('value serializer bounds repeated references across the whole preview', function(assert) {
  const { format } = jsl.inter;
  let inspected = 0;
  const leaf = new Proxy({ reading: 17 }, {
    getOwnPropertyDescriptor(target, key) {
      inspected++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  let value = leaf;
  for(let depth = 0; depth < 4; depth++) value = Array(16).fill(value);
  const text = format.safeStringify(value, 4, false);
  assert.ok(inspected < 10000, 'Repeated references expanded into ' + inspected + ' copies');
  assert.equal(JSON.parse(text)[0][0][0][0].reading, 17);
  assert.ok(text.includes('more items'));
  const flat = JSON.parse(format.stringify(Array(10000).fill(1)));
  assert.equal(flat.length, 10000);
  assert.equal(flat.at(-1), 1);
}, { tags: ['command-window', 'shared', 'serializer'] });

tests.add('value serializer only reads descriptors for displayed properties', function(assert) {
  let inspected = 0;
  const entries = Array.from({ length: 1002 }, (_, index) => ['field_' + index, index]);
  const value = new Proxy(Object.fromEntries(entries), {
    getOwnPropertyDescriptor(target, key) {
      if(typeof key === 'string' && key.startsWith('field_')) inspected++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  const preview = JSON.parse(jsl.inter.format.safeStringify(value, 3, false));
  assert.equal(preview.field_0, 0);
  assert.equal(preview.field_999, 999);
  assert.equal(preview.field_1000, undefined);
  assert.equal(inspected, 1000);
}, { tags: ['command-window', 'shared', 'serializer'] });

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

  var parsed = JSON.parse(jsl.inter.format.safeStringify(value, 3, false));

  assert.equal(parsed.computed, '[Getter/Setter]');
  assert.equal(parsed.writeOnly, '[Setter]');
  assert.equal(calls, 0);
}, { tags: ['command-window', 'shared', 'serializer'] });

tests.add('value serializer counts native collection entries without reading a custom size', function(assert) {
  const { format } = jsl.inter;
  const values = Array.from({ length: 1002 }, (_, index) => index);
  const map = new Map(values.map(value => ['key_' + value, value]));
  const set = new Set(values);
  for(const collection of [map, set]) {
    Object.defineProperty(collection, 'size', { get() { assert.fail('Custom size getter ran'); } });
  }
  assert.deepEqual(JSON.parse(format.safeStringify(map, 3, false)), {
    type: 'Map(1002)', entries: values.slice(0, 1000).map(value => ['key_' + value, value]), overflow: 2
  });
  assert.deepEqual(JSON.parse(format.safeStringify(set, 3, false)), {
    type: 'Set(1002)', values: values.slice(0, 1000), overflow: 2
  });
}, { tags: ['command-window', 'shared', 'serializer'] });

tests.add('value serializer uses native binary lengths without reading custom properties', function(assert) {
  const { format } = jsl.inter;
  const typed = new Float64Array(1002).fill(10);
  const view = new DataView(new ArrayBuffer(16));
  let reads = 0;
  for(const value of [typed, view]) {
    Object.defineProperty(value, 'length', { get() { reads++; return 1000000; } });
  }

  const preview = JSON.parse(format.safeStringify({ typed, view }, 3, false));
  assert.equal(reads, 0);
  assert.equal(preview.typed[0], 10);
  assert.equal(preview.typed[999], 10);
  assert.ok(preview.typed[1000].includes('2 more items'));
  assert.deepEqual(preview.view, []);
  assert.deepEqual(JSON.parse(format.safeStringify({ typed, view }, 0, false)), {
    typed: '[Float64Array(1002)]', view: '[DataView]'
  });
  assert.equal(reads, 0);
}, { tags: ['command-window', 'shared', 'serializer'] });

tests.add('value serializer preserves unsupported JSON primitives as readable values', function(assert) {
  var parsed = JSON.parse(jsl.inter.format.safeStringify({
    bigint: 12n,
    missing: undefined,
    nan: NaN,
    infinite: Infinity,
    symbol: Symbol('sample'),
    fun: function named() {}
  }, 3, false));

  assert.equal(parsed.bigint, '12n');
  assert.equal(parsed.missing, '[undefined]');
  assert.equal(parsed.nan, 'NaN');
  assert.equal(parsed.infinite, 'Infinity');
  assert.equal(parsed.symbol, 'Symbol(sample)');
  assert.equal(parsed.fun, '[Function: named]');
}, { tags: ['command-window', 'shared', 'serializer'] });

tests.add('value serializer bounds arrays properties strings and depth', function(assert) {
  const { format } = jsl.inter;
  const value = { text: 'abcdefghij'.repeat(1002), nested: { child: { value: 1 } } };
  for(let index = 0; index < 1000; index++) value['field_' + index] = index;
  const normalized = JSON.parse(format.safeStringify(value, 1, false));
  const array = JSON.parse(format.safeStringify(Array(1002).fill(1), 1, false));

  assert.ok(normalized.text.includes('truncated'));
  assert.ok(String(normalized.nested.child).includes('Object'));
  assert.ok(Object.prototype.hasOwnProperty.call(normalized, '…'));
  assert.equal(array.length, 1001);
  assert.ok(array[1000].includes('2 more items'));
}, { tags: ['command-window', 'shared', 'serializer'] });

tests.add('value serializer bounds Error fields and handles circular diagnostic data', function(assert) {
  const error = new Error('telemetry');
  let getter_calls = 0;
  Object.defineProperty(error, 'name', { value: 'TelemetryError' });
  Object.defineProperty(error, 'stack', { value: 'Trace\n'.repeat(20000) });
  error.message = {
    parent: error,
    get diagnostic() { getter_calls++; return 'unexpected'; }
  };

  const text = jsl.inter.format.safeStringify(error, 3, false);
  const parsed = JSON.parse(text);

  assert.equal(parsed.name, 'TelemetryError');
  assert.equal(parsed.message.parent, '[Circular *$]');
  assert.equal(parsed.message.diagnostic, '[Getter]');
  assert.ok(parsed.stack.startsWith('Trace\n'));
  assert.ok(parsed.stack.includes('truncated'));
  assert.ok(parsed.stack.length < 10100);
  assert.equal(getter_calls, 0);
}, { tags: ['command-window', 'shared', 'serializer'] });

tests.add('value serializer escapes the final HTML output only when requested', function(assert) {
  const { format } = jsl.inter;
  var plain = format.safeStringify({ html: '<script>' }, 3, false);
  var escaped = format.safeStringify({ html: '<script>' }, 3, true);

  assert.ok(plain.includes('<script>'));
  assert.ok(escaped.includes('&lt;script&gt;'));
  assert.equal(escaped.includes('<script>'), false);
}, { tags: ['command-window', 'shared', 'serializer'] });

tests.add('web util.inspect uses the shared serializer for cyclic objects', function(assert, directory, source) {
  const filename = pathJoin(directory, 'web-node-util.cjs');
  assert.ok(writeFile(filename, source) !== false);
  const { inspect } = require(filename);
  const value = { count: 1n };
  value.self = value;
  const text = inspect(value, { compact: true });

  assert.ok(text.includes('1n'));
  assert.ok(text.includes('[Circular *$]'));
  assert.deepEqual(JSON.parse(text), JSON.parse(jsl.inter.format.safeStringify(value, 3, false)));
}, { tags: ['command-window', 'shared', 'serializer'], workspace_directory: {
  args: () => [buildSync({
    entryPoints: [path.resolve(__dirname, '../../backend-web/node-compatibility.js')],
    platform: 'browser', format: 'cjs', bundle: true, write: false
  }).outputFiles[0].text]
} });

exports.MODULE_TESTS = tests;
