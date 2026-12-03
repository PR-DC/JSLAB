/**
 * @file JSLAB format submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_LIB_FORMAT } = require('../format');
var tests = new PRDC_JSLAB_TESTS();

tests.add('decimal place counts handle signed numbers and scientific notation', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  for(const [value, places] of [[0, 0], [5, 0], [-5, 0], [12.5, 1], [-0.125, 3],
    [1e-7, 7], [1.25e-7, 9], [1.25e21, 0], [Number.MIN_VALUE, 324]]) {
    assert.equal(format.countDecimalPlaces(value), places);
  }
}, { tags: ['unit', 'format'] });

tests.add('compiler output link formatting skips long lines without locations', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const plain = 'x'.repeat(120000);
  const location = 'C:\\project\\module.js:12:3:';
  const second = 'other.js:5:6:';
  const started = performance.now();
  const result = format.replaceEditorLinks(plain + '\r\n' + location + second + ' diagnostic');
  assert.ok(performance.now() - started < 2000, 'A plain compiler output line delayed location formatting');
  assert.ok(result.startsWith(plain + '\r\n'));
  assert.equal(result.slice(plain.length + 2),
    '<span class="open-editor" file_path="C:\\project\\module.js" line_number="12" char_pos="3">' + location + '</span>' +
    '<span class="open-editor" file_path="other.js" line_number="5" char_pos="6">' + second + '</span> diagnostic');
}, { tags: ['unit', 'format'] });

tests.add('angle normalization preserves small values and wraps large turns before shifting', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  assert.equal(format.normalizeAngle(1e-14), 1e-14);
  assert.equal(format.normalizeAngle(-1e-14), -1e-14);
  assert.equal(format.normalizeAngle360(1e-14), 1e-14);
  assert.equal(format.normalizeAngle360(-1e-14), 0);
  assert.equal(format.normalizeAngle(180), -180);
  assert.equal(format.normalizeAngle(-540), -180);
  assert.equal(format.normalizeAngle(181), -179);
  assert.equal(format.normalizeAngle(-181), 179);
  assert.equal(format.normalizeAngle(Number.MAX_VALUE), 128);
  assert.equal(format.normalizeAngle360(-Number.MAX_VALUE), 232);
  assert.equal(format.normalizeAngle360(-360), 0);
}, { tags: ['unit', 'format'] });

tests.add('unit formatters preserve signs, fractional base units, and the largest supported unit', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const cases = [
    ['formatBytes', 1024, 'Bytes', 'KiB', 'YiB'],
    ['formatBPS', 1000, 'bps', 'kbps', 'Ybps'],
    ['formatPrefix', 1000, '', 'k', 'Y']
  ];
  for(const [method, base, base_unit, first_unit, max_unit] of cases) {
    assert.equal(format[method](base - 1), (base - 1) + ' ' + base_unit);
    assert.equal(format[method](base), '1 ' + first_unit);
    assert.equal(format[method](-1.5 * base), '-1.5 ' + first_unit);
    assert.equal(format[method](0.5), '0.5 ' + base_unit);
    assert.equal(format[method](0), '0 ' + base_unit);
    assert.equal(format[method](Infinity), 'Infinity ' + base_unit);
    assert.equal(format[method](base ** 9), base + ' ' + max_unit);
  }
}, { tags: ['unit', 'format'] });

tests.add('own key checks support dictionaries and objects with a hasOwnProperty entry', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const dictionary = Object.assign(Object.create(null), { reading: 1 });
  const record = Object.assign(Object.create({ inherited: true }), { reading: 2, hasOwnProperty: 3 });
  assert.equal(format.hasKey(dictionary, 'reading'), true);
  assert.equal(format.hasKey(record, 'hasOwnProperty'), true);
  assert.equal(format.hasKey(record, 'inherited'), false);
  assert.equal(format.getUniqueKey(record, 'reading'), 'reading1');
}, { tags: ['unit', 'format'] });

tests.add('tableprint preserves all row labels for a large export', function(assert) {
  const row_count = 150000;
  let displayed;
  const format = new PRDC_JSLAB_LIB_FORMAT({ inter: { dispMonospaced: value => { displayed = value; } } });
  const names = Array(row_count).fill('row');
  names[row_count - 1] = 'last row';
  const { plain, tex } = format.tableprint(new Uint8Array(row_count).fill(1), { RowNames: names });
  assert.equal(displayed, plain);
  assert.ok(plain.endsWith('    last row       1\n\n'));
  assert.ok(tex.includes('\\textbf{last row} & 1'));
  assert.equal((tex.match(/\\textbf\{row\}/g) || []).length, row_count - 1);
}, { tags: ['unit', 'format'] });

tests.add('tableprint reports a mismatched alignment array using the table error', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({ inter: { lang: { string: id => 'message-' + id } } });
  assert.throws(() => format.tableprint([1], [2], { align: ['l'] }), /message-285/);
}, { tags: ['unit', 'format'] });

tests.add('ensureUniqueNames accepts unique values', function(assert) {
  assert.equal(jsl.format.ensureUniqueNames(['A', 'B', 'C']), true);
}, { tags: ['unit', 'format'] });

tests.add('ensureUniqueNames throws on duplicate values', function(assert) {
  assert.throws(function() {
    jsl.format.ensureUniqueNames(['A', 'B', 'A']);
  }, /Duplicate name/);
}, { tags: ['unit', 'format'] });

tests.add('compareMixedValues handles null and numbers', function(assert) {
  assert.ok(jsl.format.compareMixedValues(null, 10) < 0);
  assert.ok(jsl.format.compareMixedValues(3, 2) > 0);
  assert.equal(jsl.format.compareMixedValues(5, 5), 0);
}, { tags: ['unit', 'format'] });

tests.add('buildSortedIndices returns stable order', function(assert) {
  var values = ['b', 'a', 'a', 'c'];
  var idx = jsl.format.buildSortedIndices(values.length, function(i) {
    return values[i];
  }, 'asc');
  assert.deepEqual(idx, [1, 2, 0, 3]);
}, { tags: ['unit', 'format'] });

tests.add('mixed values sort consistently across numeric, text and nullish values', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  for(const values of [[2, 10, '2'], ['2', 10, 2], [10, '2', 2]]) {
    const indices = format.buildSortedIndices(values.length, index => values[index]);
    assert.deepEqual(indices.map(index => values[index]), [2, 10, '2']);
  }
  assert.equal(format.compareMixedValues(null, undefined), 0);
  assert.equal(format.compareMixedValues(undefined, null), 0);
  assert.equal(format.compareMixedValues(new Date(0), 0), 0);
  assert.equal(format.compareMixedValues(new Date(NaN), NaN), 0);
}, { tags: ['unit', 'format'] });

tests.add('csvEscapeCell escapes quote and delimiter', function(assert) {
  assert.equal(jsl.format.csvEscapeCell('a,b'), '"a,b"');
  assert.equal(jsl.format.csvEscapeCell('a"b'), '"a""b"');
}, { tags: ['unit', 'format'] });

tests.add('parseCsvLine parses quoted delimiters', function(assert) {
  var out = jsl.format.parseCsvLine('1,"a,b",3');
  assert.deepEqual(out, ['1', 'a,b', '3']);
}, { tags: ['unit', 'format'] });

tests.add('parseCsvText parses CRLF text into rows', function(assert) {
  var out = jsl.format.parseCsvText('A,B\r\n1,2\r\n3,4\r\n');
  assert.deepEqual(out, [['A', 'B'], ['1', '2'], ['3', '4']]);
}, { tags: ['unit', 'format'] });

tests.add('CSV parsing preserves long unquoted and escaped multiline fields', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const payload = 'data'.repeat(256 * 1024);
  const source = `id::${payload}::\r\nid::"${payload}::\r\n""quoted"""::end`;
  assert.deepEqual(format.parseCsvText(source, '::'), [
    ['id', payload, ''],
    ['id', `${payload}::\r\n"quoted"`, 'end']
  ]);
});

tests.add('parseCsvText keeps trailing empty tab-separated fields and skips blank lines', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  assert.deepEqual(format.parseCsvText('A\tB\r\n1\t\r\n    \r\n\t\r\n2\t', '\t'),
    [['A', 'B'], ['1', ''], ['', ''], ['2', '']]);
  assert.deepEqual(format.parseCsvText('a::"b::c"::', '::'), [['a', 'b::c', '']]);
}, { tags: ['unit', 'format'] });

tests.add('detectDelimiter checks the full first CSV record when a quoted header spans lines', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const source = '\r\n  \r\n"first\nlabel";"second";"third"\r\n1;2;3\r\n';
  const delimiter = format.detectDelimiter(source);
  assert.equal(delimiter, ';');
  assert.deepEqual(format.parseCsvText(source, delimiter), [
    ['first\nlabel', 'second', 'third'],
    ['1', '2', '3']
  ]);
}, { tags: ['unit', 'format'] });

tests.add('detectDelimiter finds semicolon delimiter', function(assert) {
  var d = jsl.format.detectDelimiter('A;B;C\n1;2;3\n');
  assert.equal(d, ';');
}, { tags: ['unit', 'format'] });

tests.add('parseCsvScalar converts numbers booleans and missing tokens', function(assert) {
  assert.equal(jsl.format.parseCsvScalar('42'), 42);
  assert.equal(jsl.format.parseCsvScalar('true'), true);
  assert.equal(jsl.format.parseCsvScalar('N/A'), null);
}, { tags: ['unit', 'format'] });

tests.add('parseCsvScalar converts date strings when enabled', function(assert) {
  var out = jsl.format.parseCsvScalar('2024-01-20T10:30:00Z');
  assert.ok(out instanceof Date);
  assert.equal(Number.isNaN(out.getTime()), false);
}, { tags: ['unit', 'format'] });

tests.add('aggregateValues supports numeric aggregations', function(assert) {
  var values = [1, 2, null, NaN, 3];
  assert.equal(jsl.format.aggregateValues(values, 'count'), 3);
  assert.equal(jsl.format.aggregateValues(values, 'sum'), 6);
  assert.equal(jsl.format.aggregateValues(values, 'mean'), 2);
  assert.equal(jsl.format.aggregateValues(values, 'min'), 1);
  assert.equal(jsl.format.aggregateValues(values, 'max'), 3);
  assert.equal(jsl.format.aggregateValues([null, 'A', NaN, 2], 'first'), 'A');
  assert.equal(jsl.format.aggregateValues([null, 'A', 2, NaN], 'last'), 2);
  assert.equal(jsl.format.aggregateValues(['A', null], 'sum'), null);
  assert.ok(Object.is(jsl.format.aggregateValues([0, -0], 'min'), -0));
  assert.ok(Object.is(jsl.format.aggregateValues([-0, 0], 'max'), 0));
}, { tags: ['unit', 'format'] });

tests.add('isMissingValue identifies null undefined NaN and empty string', function(assert) {
  assert.equal(jsl.format.isMissingValue(null), true);
  assert.equal(jsl.format.isMissingValue(undefined), true);
  assert.equal(jsl.format.isMissingValue(NaN), true);
  assert.equal(jsl.format.isMissingValue(''), true);
  assert.equal(jsl.format.isMissingValue(0), false);
}, { tags: ['unit', 'format'] });

tests.add('console values preserve cyclic and repeated object identities without invoking getters', function(assert) {
  var format = new PRDC_JSLAB_LIB_FORMAT({});
  var getter_calls = 0;
  var shared = { value: 42 };
  var root = { first: shared, second: shared };
  root.self = root;
  Object.defineProperty(root, 'computed', {
    enumerable: true,
    get: function() {
      getter_calls++;
      return 7;
    }
  });

  var remote = format._consoleValue(root);
  var page = format._consoleProperties(remote.object_id);
  var by_name = Object.fromEntries(page.properties.map(function(property) {
    return [property.name, property];
  }));

  assert.equal(page.success, true);
  assert.equal(by_name.first.value.object_id, by_name.second.value.object_id);
  assert.equal(by_name.self.value.object_id, remote.object_id);
  assert.equal(by_name.computed.accessor, true);
  assert.equal(getter_calls, 0);
}, { tags: ['unit', 'format'] });

tests.add('console formatting isolates revoked values in output and property expansion', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const revoked = Proxy.revocable({}, {});
  const container = format._consoleValue({ retired: revoked.proxy, live: 42 });
  revoked.revoke();

  const [preview, expandable] = format.prettyPrint(revoked.proxy);
  assert.equal(expandable, true);
  assert.equal(preview.type, 'object');
  assert.equal(preview.description, format._consoleObjectUnavailable().error);
  assert.equal(preview.object_id, undefined);
  const page = format._consoleProperties(container.object_id);
  assert.equal(page.success, true);
  assert.equal(page.properties.find(item => item.name === 'retired').value.description, preview.description);
  assert.equal(page.properties.find(item => item.name === 'live').value.description, '42');
}, { tags: ['unit', 'format'] });

tests.add('console names do not run constructor or function name getters', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});

  /** Represents an ordinary named class in the console. */
  class Sample {}

  const instance = new Sample();
  const callable = () => {};
  let getter_calls = 0;
  Object.defineProperty(instance, 'constructor', { get() { getter_calls++; return String; } });
  Object.defineProperty(callable, 'name', { get() { getter_calls++; return 'custom'; } });
  const described = format._consoleValue(instance);
  const function_value = format._consoleValue(callable);
  assert.equal(getter_calls, 0);
  assert.equal(described.description, 'Sample');
  assert.equal(described.class_name, 'Sample');
  assert.equal(function_value.class_name, 'Function');
  assert.equal(function_value.description.includes('custom'), false);
  const evaluated = format._consoleAccessor(described.object_id, 'constructor');
  assert.equal(evaluated.success, true);
  assert.equal(getter_calls, 1);
}, { tags: ['unit', 'format'] });

tests.add('console previews escape only the visible prefix of a large string', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const large = ('sample "reading"\n').repeat(1000);
  const stringify = JSON.stringify;
  const expected = 'text: ' + stringify(large).slice(0, 77) + '...';
  const serialized_lengths = [];
  let preview;
  JSON.stringify = (value, ...args) => {
    if(typeof value === 'string') serialized_lengths.push(value.length);
    return stringify(value, ...args);
  };
  try {
    preview = format._consoleValue({ text: large }, false).preview.properties;
  } finally {
    JSON.stringify = stringify;
  }
  assert.deepEqual(preview, [expected]);
  assert.deepEqual(serialized_lengths, [80]);
}, { tags: ['unit', 'format'] });

tests.add('nested console previews bound long Error descriptions', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const error = new Error('Telemetry packet '.repeat(20000));
  const description = 'Error: ' + error.message;
  const preview = format._consoleValue({ error }, false).preview.properties;

  assert.equal(preview[0].length, 'error: '.length + 80);
  assert.equal(preview[0], 'error: ' + description.slice(0, 77) + '...');
  assert.equal(format._consoleValue(error).description, description);
}, { tags: ['unit', 'format'] });

tests.add('console previews and serialization use native Date and RegExp contents', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const date = new Date('2026-12-03T12:34:56Z');
  const invalid = new Date(NaN);
  const pattern = /telemetry/dgiy;
  let calls = 0;
  for(const [value, names] of [[date, ['toISOString']], [invalid, ['toISOString', 'toString']],
    [pattern, ['source', 'flags', 'global']]]) {
    for(const name of names) {
      Object.defineProperty(value, name, { get() { calls++; return undefined; } });
    }
  }
  const expected = ['2026-12-03T12:34:56.000Z', 'Invalid Date', '/telemetry/dgiy'];
  assert.deepEqual([date, invalid, pattern].map(value => format._consoleValue(value).description), expected);
  assert.deepEqual(JSON.parse(format.safeStringify([date, invalid, pattern], 3, false)), expected);
  assert.equal(calls, 0);
}, { tags: ['unit', 'format'] });

tests.add('console error previews use data properties without invoking getters or coercion', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const error = new TypeError('Invalid telemetry');
  let calls = 0;
  Object.defineProperties(error, {
    name: { get() { calls++; return 'Getter result'; } },
    [Symbol.toPrimitive]: { value() { calls++; return 'Coerced error'; } }
  });
  assert.equal(format._consoleValue(error).description, 'TypeError: Invalid telemetry');
  const custom = new Error('Missing packet');
  custom.name = 'LinkError';
  assert.equal(format._consoleValue(custom).description, 'LinkError: Missing packet');
  custom.name = '';
  assert.equal(format._consoleValue(custom).description, 'Missing packet');
  custom.message = { toString() { calls++; return 'Coerced message'; } };
  assert.equal(format._consoleValue(custom).description, '');
  assert.equal(calls, 0);
}, { tags: ['unit', 'format'] });

tests.add('console collection previews and pages read native contents without calling user overrides', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const map = new Map([['a', 1], ['b', 2]]);
  const set = new Set([1, 2, 3, 4, 5, 6]);
  let custom_calls = 0;
  for(const collection of [map, set]) {
    Object.defineProperties(collection, {
      size: { get() { custom_calls++; return 99; } },
      [Symbol.iterator]: { get() { custom_calls++; throw Error('Custom iterator'); } }
    });
  }

  const [map_preview] = format.prettyPrint(map);
  assert.equal(map_preview.description, 'Map(2)');
  assert.deepEqual(map_preview.preview, { properties: ['"a" => 1', '"b" => 2'], overflow: false });
  const map_page = format._consoleProperties(map_preview.object_id, 0, 1);
  assert.equal(map_page.total, 2);
  assert.equal(map_page.next_offset, 1);
  assert.equal(map_page.entries[0].key.description, '"a"');

  const [set_preview] = format.prettyPrint(set);
  assert.equal(set_preview.description, 'Set(6)');
  assert.deepEqual(set_preview.preview, { properties: ['1', '2', '3', '4', '5'], overflow: true });
  const set_page = format._consoleProperties(set_preview.object_id, 5, 1);
  assert.equal(set_page.total, 6);
  assert.equal(set_page.next_offset, undefined);
  assert.equal(set_page.entries[0].value.description, '6');
  assert.equal(custom_calls, 0);
}, { tags: ['unit', 'format'] });

tests.add('console binary previews distinguish DataView from indexed typed arrays', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const views = require('node:vm').runInNewContext('({ bytes: new Uint8Array([7, 9]), view: new DataView(new ArrayBuffer(4)) })');
  views.view.label = 'packet';
  Object.defineProperty(views.bytes, 'length', { get() { assert.fail('Typed array length getter ran'); } });
  assert.equal(format.isTypedArray(views.view), false);
  assert.equal(format.isTypedArray(views.bytes), true);

  const data = format._consoleValue(views.view);
  assert.equal(data.description, 'DataView');
  assert.deepEqual(data.preview.properties, ['label: "packet"']);
  const properties = format._consoleProperties(data.object_id);
  assert.equal(properties.total, 1);
  assert.equal(properties.properties[0].name, 'label');

  const bytes = format._consoleValue(views.bytes);
  assert.equal(bytes.description, 'Uint8Array(2)');
  assert.deepEqual(bytes.preview.properties, ['7', '9']);
  assert.equal(format._consoleProperties(bytes.object_id).total, 3);
}, { tags: ['unit', 'format'] });

tests.add('console property expansion pages large objects instead of serializing them recursively', function(assert) {
  var format = new PRDC_JSLAB_LIB_FORMAT({});
  var value = Array.from({ length: 250 }, function(_item, index) {
    return index;
  });
  var remote = format._consoleValue(value);
  var first = format._consoleProperties(remote.object_id, 0, 100);
  var second = format._consoleProperties(remote.object_id, first.next_offset, 100);

  assert.equal(first.properties.length, 100);
  assert.equal(first.next_offset, 100);
  assert.equal(second.properties[0].name, '100');
  assert.equal(second.next_offset, 200);
}, { tags: ['unit', 'format'] });

tests.add('console previews and property pages inspect only the descriptors they need', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const descriptors = [];
  const value = Object.fromEntries(Array.from({ length: 500 }, (_, index) => ['property' + index, index]));
  const proxy = new Proxy(value, {
    getOwnPropertyDescriptor(target, key) {
      descriptors.push(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  const remote = format._consoleValue(proxy);
  assert.deepEqual(descriptors, ['property0', 'property1', 'property2', 'property3', 'property4', 'property5']);
  assert.equal(remote.preview.properties.length, 5);
  assert.equal(remote.preview.overflow, true);
  descriptors.length = 0;
  const page = format._consoleProperties(remote.object_id, 100, 3);
  assert.equal(page.success, true);
  assert.deepEqual(descriptors, ['property100', 'property101', 'property102']);
  assert.deepEqual(page.properties.map(property => property.name), descriptors);
  assert.equal(page.next_offset, 103);
  assert.equal(page.total, 500);
}, { tags: ['unit', 'format'] });

tests.add('console pagination advances across keys a proxy no longer describes', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const proxy = new Proxy({ item1: 'hidden', item2: 'second', item10: 'tenth' }, {
    getOwnPropertyDescriptor(target, key) {
      if(key === 'item1') return;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  const id = format._consoleValue(proxy).object_id;
  const first = format._consoleProperties(id, 0, 1);
  assert.deepEqual(first.properties, []);
  assert.equal(first.next_offset, 1);
  const next = format._consoleProperties(id, first.next_offset, 1);
  assert.equal(next.properties[0].name, 'item2');
  assert.equal(next.next_offset, 2);
  const last = format._consoleProperties(id, next.next_offset, 1);
  assert.equal(last.properties[0].name, 'item10');
  assert.equal(last.next_offset, undefined);
}, { tags: ['unit', 'format'] });

tests.add('clearing console handles retires old IDs without reusing them', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const value = { child: {} };
  const old = format._consoleValue(value).object_id;
  assert.equal(format._console_objects.has(old), true);
  format._clearConsoleObjects();
  assert.equal(format._console_objects.size, 0);
  assert.equal(format._consoleProperties(old).success, false);
  assert.equal(format._consoleAccessor(old, 'child').success, false);
  const fresh = format._consoleValue(value).object_id;
  assert.ok(fresh !== old);
  assert.equal(format._consoleProperties(fresh).success, true);
}, { tags: ['unit', 'format'] });

tests.add('a console accessor cannot allocate a new handle after clearing its output', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  const value = { get next() { format._clearConsoleObjects(); return {}; } };
  const remote = format._consoleValue(value);
  const result = format._consoleAccessor(remote.object_id, 'next');
  assert.equal(result.success, false);
  assert.equal(format._console_objects.size, 0);
}, { tags: ['unit', 'format'] });

tests.add('a console property page cannot allocate handles after a proxy clears its output', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  let inspect = false;
  const value = new Proxy({ child: {} }, {
    ownKeys(target) {
      if(inspect) format._clearConsoleObjects();
      return Reflect.ownKeys(target);
    }
  });
  const remote = format._consoleValue(value);
  inspect = true;
  assert.equal(format._consoleProperties(remote.object_id).success, false);
  assert.equal(format._console_objects.size, 0);
}, { tags: ['unit', 'format'] });

tests.add('console accessors run only after an explicit accessor request', function(assert) {
  var calls = 0;
  var value = {};
  Object.defineProperty(value, 'answer', {
    enumerable: true,
    get: function() {
      calls++;
      return 42;
    }
  });
  var format = new PRDC_JSLAB_LIB_FORMAT({});
  var remote = format._consoleValue(value);
  var page = format._consoleProperties(remote.object_id);
  assert.equal(calls, 0);
  assert.equal(page.properties[0].accessor, true);
  var result = format._consoleAccessor(remote.object_id, 'answer');
  assert.equal(result.success, true);
  assert.equal(result.value.description, '42');
  assert.equal(calls, 1);
}, { tags: ['unit', 'format'] });

tests.add('console shows indexed getters without running them before explicit inspection', function(assert) {
  const format = new PRDC_JSLAB_LIB_FORMAT({});
  let calls = 0;
  const array = new Array(2);
  Object.defineProperty(array, '0', { get() { calls++; return 42; } });
  const remote = format._consoleValue(array);
  assert.deepEqual(remote.preview.properties, ['(...)', 'empty']);
  const properties = format._consoleProperties(remote.object_id).properties;
  assert.deepEqual(properties[0], {
    name: '0', property: '0', enumerable: false, configurable: false, accessor: true, getter: true, setter: false
  });
  assert.equal(calls, 0);
  assert.equal(format._consoleAccessor(remote.object_id, '0').value.description, '42');
  assert.equal(calls, 1);
}, { tags: ['unit', 'format'] });

tests.add('safeStringify distinguishes repeated references from cycles and does not mutate depth metadata', function(assert) {
  var format = new PRDC_JSLAB_LIB_FORMAT({});
  var shared = { value: 1 };
  var root = { first: shared, second: shared };
  root.self = root;
  format._setSafeStringifyDepth(root, 4);

  var text = format.safeStringify(root);
  var parsed = JSON.parse(text);

  assert.equal(parsed.first.value, 1);
  assert.equal(parsed.second.value, 1);
  assert.equal(parsed.self, '[Circular *$]');
  assert.equal(Object.prototype.hasOwnProperty.call(root, '_safeStringifyDepth'), false);
}, { tags: ['unit', 'format'] });

tests.add('stringify uses the shared safe serializer for cyclic values and BigInt', function(assert) {
  var format = new PRDC_JSLAB_LIB_FORMAT({});
  var value = { count: 3n };
  value.self = value;
  var parsed = JSON.parse(format.stringify(value));

  assert.equal(parsed.count, '3n');
  assert.equal(parsed.self, '[Circular *$]');
}, { tags: ['unit', 'format'] });

tests.add('safeStringify does not invoke accessor-based custom formatters', function(assert) {
  var format = new PRDC_JSLAB_LIB_FORMAT({});
  var calls = 0;
  var value = { normal: 1 };
  Object.defineProperty(value, 'toPrettyString', {
    get: function() {
      calls++;
      return function() {
        return 'unsafe';
      };
    }
  });

  var parsed = JSON.parse(format.safeStringify(value, 3, false));

  assert.equal(calls, 0);
  assert.equal(parsed.normal, 1);
  assert.equal(parsed.toPrettyString, '[Getter]');
}, { tags: ['unit', 'format'] });

exports.MODULE_TESTS = tests;
