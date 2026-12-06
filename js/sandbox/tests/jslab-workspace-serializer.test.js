/**
 * @file JSLAB workspace serializer tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();


tests.add('serializeObject creates valid payload format', function(assert) {
  var serializer = jsl.inter.basic._workspace_serializer;
  var payload = serializer.serializeObject({ a: 1 });
  assert.equal(serializer.isSerializedPayload(payload), true);
  assert.equal(payload.scope, 'object');
  assert.ok(typeof payload.created_at === 'string');
}, { tags: ['command-window', 'serializer'] });

tests.add('deserializeObject roundtrip keeps basic structures', async function(assert) {
  var serializer = jsl.inter.basic._workspace_serializer;
  var source = {
    n: 42,
    s: 'abc',
    b: true,
    nil: null,
    arr: [1, 2, 3],
    when: new Date('2024-01-01T00:00:00.000Z'),
    map: new Map([['k', 7]]),
    set: new Set([1, 2]),
    typed: Uint8Array.from([1, 2, 3])
  };
  var payload = serializer.serializeObject(source);
  var out = await serializer.deserializeObject(payload);
  var value = out.value;
  assert.equal(value.n, 42);
  assert.equal(value.s, 'abc');
  assert.deepEqual(value.arr, [1, 2, 3]);
  assert.ok(value.when instanceof Date);
  assert.equal(value.when.toISOString(), '2024-01-01T00:00:00.000Z');
  assert.ok(value.map instanceof Map);
  assert.equal(value.map.get('k'), 7);
  assert.ok(value.set instanceof Set);
  assert.equal(value.set.has(2), true);
  assert.ok(value.typed instanceof Uint8Array);
  assert.deepEqual(Array.from(value.typed), [1, 2, 3]);
}, { tags: ['command-window', 'serializer'], timeout_ms: 10000 });

tests.add('JSON workspace saves preserve signed zero and invalid dates', async function(assert, directory) {
  const file = pathJoin(directory, 'signed-zero.json');
  const source = { floating: Float64Array.of(-0, Infinity, NaN), negative_zero: -0,
    date: new Date(NaN), epoch: new Date(0) };
  jsl.context.serializerSignedZero = source;
  try {
    save(file, 'serializerSignedZero');
    const restored = {};
    assert.equal(await load(restored, file), true);
    const { serializerSignedZero: workspace } = restored;
    assert.equal(Object.is(workspace.negative_zero, -0), true);
    assert.equal(Object.is(workspace.floating[0], -0), true);
    assert.equal(workspace.floating[1], Infinity);
    assert.equal(Number.isNaN(workspace.floating[2]), true);
    assert.equal(Number.isNaN(workspace.date.getTime()), true);
    assert.equal(workspace.epoch.getTime(), 0);

    // Earlier JSON saves used null for invalid dates.
    const payload = JSON.parse(readFile(file, 'utf8'));
    const node = payload.nodes[payload.root.serializerSignedZero.$ref];
    const date_node = payload.nodes[node.properties.date.$ref];
    date_node.value = null;
    writeFile(file, JSON.stringify(payload));
    const legacy = {};
    assert.equal(await load(legacy, file), true);
    assert.equal(Number.isNaN(legacy.serializerSignedZero.date.getTime()), true);
  } finally {
    delete jsl.context.serializerSignedZero;
  }
}, { tags: ['command-window', 'serializer'], workspace_directory: {} });

tests.add('workspace binary sample saves retain the existing array node format and references', async function(assert) {
  const serializer = jsl.inter.basic._workspace_serializer;
  const buffer = Uint8Array.of(0, 128, 255).buffer;
  const source = { buffer, alias: buffer, counters: BigInt64Array.of(-11n, 11n) };
  const payload = JSON.parse(JSON.stringify(serializer.serializeWorkspace(source)));
  const binary = payload.nodes[payload.root.buffer.$ref];
  assert.equal(binary.kind, 'ArrayBuffer');
  assert.deepEqual(payload.nodes[binary.values.$ref], { kind: 'Array', items: [0, 128, 255] });
  const { workspace } = await serializer.deserializeWorkspace(payload);
  assert.equal(workspace.buffer, workspace.alias);
  assert.deepEqual(Array.from(new Uint8Array(workspace.buffer)), [0, 128, 255]);
  assert.ok(workspace.counters instanceof BigInt64Array);
  assert.equal(workspace.counters[0], -11n);
  assert.equal(workspace.counters[1], 11n);
}, { tags: ['command-window', 'serializer'] });

tests.add('workspace restore does not create asynchronous work for each primitive array entry', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'restore a saved array',
    workspace_fixture: fixtures['workspace-observation'],
    fun: async function(assert, observe, directory) {
      const serializer = Object.getOwnPropertyDescriptor(jsl.inter.basic, '_workspace_serializer').value;
      const shared = { value: 17 };
      const values = Array.from({ length: 10000 }, (_, index) => index);
      values.push(null, NaN, shared, shared);
      const filename = pathJoin(directory, 'array.json');
      jsl.context.serializerArrayFixture = values;
      try {
        save(filename, 'serializerArrayFixture');
        let calls = 0;
        observe(Object.getPrototypeOf(serializer), '_decodeValue', function(proceed) {
          if(this === serializer) calls++;
          return proceed();
        });
        const restored = {};
        assert.equal(await load(restored, filename), true);
        const value = restored.serializerArrayFixture;
        assert.equal(calls, 5);
        assert.deepEqual(value.slice(0, 10000), values.slice(0, 10000));
        assert.deepEqual(value.slice(10000, 10002), [null, NaN]);
        assert.equal(value[10002], value[10003]);
        assert.equal(value[10002].value, 17);
      } finally {
        delete jsl.context.serializerArrayFixture;
      }
    }
  }, assert);
}, { tags: ['gui', 'serializer'], gui_overrides: ['workspace-observation'], timeout_ms: 30000 });

tests.add('serializeObject preserves cyclic references', async function(assert) {
  var serializer = jsl.inter.basic._workspace_serializer;
  var source = { name: 'root' };
  source.self = source;
  source.child = { parent: source };

  var payload = serializer.serializeObject(source);
  var out = await serializer.deserializeObject(payload);
  assert.equal(out.value, out.value.self);
  assert.equal(out.value, out.value.child.parent);
}, { tags: ['command-window', 'serializer'], timeout_ms: 10000 });

tests.add('deserializeWorkspace handles plain object payload fallback', async function(assert) {
  var serializer = jsl.inter.basic._workspace_serializer;
  var out = await serializer.deserializeWorkspace({ a: 1, b: 2 });
  assert.deepEqual(out.workspace, { a: 1, b: 2 });
  assert.deepEqual(out.warnings, []);
}, { tags: ['command-window', 'serializer'] });

tests.add('serializeWorkspace and deserializeWorkspace roundtrip', async function(assert) {
  var serializer = jsl.inter.basic._workspace_serializer;
  var workspace = {
    alpha: 11,
    beta: [1, 2, 3],
    gamma: { x: true }
  };
  var payload = serializer.serializeWorkspace(workspace);
  var out = await serializer.deserializeWorkspace(payload);
  assert.deepEqual(out.workspace.alpha, 11);
  assert.deepEqual(out.workspace.beta, [1, 2, 3]);
  assert.deepEqual(out.workspace.gamma, { x: true });
}, { tags: ['command-window', 'serializer'], timeout_ms: 10000 });

tests.add('deserializeObject returns input for non-serialized payload', async function(assert) {
  var serializer = jsl.inter.basic._workspace_serializer;
  var source = { x: 5 };
  var out = await serializer.deserializeObject(source);
  assert.equal(out.value, source);
}, { tags: ['command-window', 'serializer'] });

tests.add('an interrupted class load never registers a definition from the replacement workspace', async function(assert, directory) {
  const filename = pathJoin(directory, 'original.jsl');
  const name = 'SerializerFixtureReading';
  const controller = new AbortController();
  let release;
  const gate = { entered: false, ready: new Promise(resolve => { release = resolve; }) };
  jsl.context.serializerFixtureGate = gate;
  writeFile(filename, 'serializerFixtureGate.entered = true; await serializerFixtureGate.ready;');
  const loaded = jsl.inter.basic._workspace_serializer.loadClass(name, filename, { signal: controller.signal });
  try {
    await assert.waitFor(() => gate.entered, 'the class fixture script to start');
    controller.abort();
    const replacement = () => 'replacement';
    jsl.context[name] = replacement;
    release();
    assert.equal(await loaded, false);
    assert.equal(jsl.context[name], replacement);
    assert.equal(Object.hasOwn(jsl.class_registry, name), false);
  } finally {
    release();
    await loaded;
    delete jsl.context.serializerFixtureGate;
    delete jsl.context[name];
  }
}, { tags: ['command-window', 'serializer'], workspace_directory: {} });

exports.MODULE_TESTS = tests;
