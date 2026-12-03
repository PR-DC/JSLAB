/**
 * @file Browser reference transport and cleanup tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for remote ui test fixtures.
 */
class PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER {

  /**
   * Handles bridge.
   * @param {*} root Root.
   * @returns {Object}
   */
  static bridge(root) {
    let client;
    const host = new Host({ window: root }, message => queueMicrotask(() => client.message(message)));
    client = new Client(message => {
      if(message.type === 'remote-release-string') host.releaseString(message.id);
      else if(message.type === 'remote-release-references') host.releaseReferences(message.references);
      else host.handle(message);
    }, new Int32Array(new SharedArrayBuffer(32)));
    return { host, client, root: client.root('window') };
  }

  /**
   * Simulates a window with independently numbered animation frames.
   * @returns {Object} Window and pending native frames.
   */
  static animationWindow() {
    const pending = new Map();
    let sequence = 0;
    return { pending, requestAnimationFrame(callback) {
      const id = ++sequence;
      pending.set(id, callback);
      return id;
    }, cancelAnimationFrame(id) {
      pending.delete(id);
    } };
  }

  /**
   * Runs a forced-collection check in an isolated Node process.
   * @returns {Promise<void>} Completion of the reference lifetime assertions.
   */
  static async verifyCollection() {
    const assert = require('node:assert/strict');
    const { PRDC_JSLAB_REMOTE_UI_HOST: Host, PRDC_JSLAB_REMOTE_UI_CLIENT: Client } = require(process.argv[1]);
    const shared = { value: 43 };
    const event_target = new EventTarget();
    let finish;
    const live_pending = new Promise(resolve => { finish = resolve; });
    let client;
    const host = new Host({ shared, window: { make(value) {
      return { value, read() { return this.value; } };
    }, pending() {
      return new Promise(() => {});
    }, makeEventTarget() {
      return new EventTarget();
    }, live_pending, event_target } }, message => client.message(message));
    client = new Client(message => {
      if(message.type === 'remote-release-references') host.releaseReferences(message.references);
      else host.handle(message);
    }, null);
    const make = client.root('window').make;
    const live = make(41);
    const extracted = make(42).read;
    const baseline = host.objects.size;
    make(-1).onload = () => {};
    client.root('shared').onload = () => {};
    const external = () => {};
    shared.onload = external;
    assert.equal(host.handlers.size, 2);
    assert.equal(client.root('shared').value, 43);
    const shared_id = host.ids.get(shared).id;
    for(let i = 0; i < 500; i++) void make(i);
    assert.equal(host.objects.size, baseline + 502);
    for(let attempt = 0; attempt < 100 && (host.objects.size > baseline || host.handlers.size); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
      global.gc();
    }
    assert.equal(host.objects.size, baseline);
    assert.equal(client.proxies.size, baseline);
    assert.equal(host.handlers.size, 0);
    assert.equal(client.handler_callbacks.size, 0);
    assert.equal(live.value, 41);
    assert.equal(extracted(), 42);
    assert.equal(client.root('shared').value, 43);
    assert.equal(host.objects.get(shared_id), shared);
    assert.equal(shared.onload, external);
    const window = client.root('window');
    const pending = window.pending;
    const observed = window.live_pending;
    const chained = observed.then(value => value + 1);
    const awaited = (async () => (await observed) + 2)();
    for(let i = 0; i < 500; i++) void pending();
    assert.equal(client.promises.size, 501);
    for(let attempt = 0; attempt < 100 && client.promises.size > 1; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
      global.gc();
    }
    assert.equal(client.promises.size, 1);
    assert.equal(window.live_pending, observed);
    finish(42);
    assert.deepEqual(await Promise.all([chained, awaited]), [43, 44]);
    assert.equal(client.promises.size, 0);

    let event_calls = 0;
    const callback = () => event_calls++;
    const target = window.event_target;
    target.addEventListener('sample', callback);
    for(let i = 0; i < 500; i++) {
      window.makeEventTarget().addEventListener('sample', i ? () => i : callback);
    }
    client.listenPersistent(window.makeEventTarget(), 'component', () => {});
    assert.equal(host.listeners.size, 502);
    for(let attempt = 0; attempt < 100 && host.listeners.size > 1; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
      global.gc();
    }
    assert.equal(host.listeners.size, 1);
    assert.equal(client.callbacks.size, 1);
    assert.equal(client.component_callbacks.size, 0);
    event_target.dispatchEvent(new Event('sample'));
    assert.equal(event_calls, 1);
    target.removeEventListener('sample', callback);
    assert.equal(client.callbacks.size, 0);

    for(let i = 0; i < 25; i++) {
      const owned = window.makeEventTarget();
      owned.addEventListener('owned', () => owned);
    }
    assert.equal(host.listeners.size, 25);
    client.clearListeners();
    assert.equal(host.listeners.size, 0);
    assert.equal(client.callbacks.size, 0);
    host.dispose();
  }
}

const { PRDC_JSLAB_TESTS } = require("../../other-shared/tester");
const { PRDC_JSLAB_REMOTE_UI_HOST: Host, PRDC_JSLAB_REMOTE_UI_CLIENT: Client, encodeLocal } = require("../remote-ui");
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;


tests.add('remote references preserve receivers identity constructors data cycles and large strings', assert => {
  const original = { value: 3, add(n) {
    return this.value + n;
  }, C:

/**
 * Class for anonymous fixture.
 */
class {

/**
 * Initializes the instance.
 * @param {*} n N.
 */
  constructor(n) {
    this.n = n;
  }
},
  text: '\u20ac'.repeat(40000), echo(value) {
    return value;
  } };
  original.self = original;
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge(original);
  assert.equal(h.root.self, h.root);
  assert.equal(h.root.add(4), 7);
  h.root.value = 10;
  assert.equal(original.value, 10);
  assert.equal(new h.root.C(42).n, 42);
  assert.equal(h.root.text, original.text);
  assert.ok(Object.keys(h.root).includes('value'));
  assert.equal('value' in h.root, true);
  delete h.root.value;
  assert.equal('value' in h.root, false);
  const data = { bytes: new Float64Array([1, 2]), missing: undefined, n: NaN, big: 42n };
  data.self = data;
  const decoded = h.host.decode(encodeLocal(data, () => 'unused'));
  assert.equal(decoded.self, decoded);
  assert.equal(decoded.bytes[1], 2);
  assert.equal(decoded.big, 42n);
  assert.ok(Number.isNaN(decoded.n));
  assert.throws(() => encodeLocal(Symbol('private')), /well-known/);
  h.host.dispose();
  assert.throws(() => h.root.text, /closed/);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('remote callbacks promises errors and interruption release owned listeners only', async assert => {
  const events = new EventTarget();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ events, promised: Promise.resolve(42), rejected: Promise.reject(Error('promise failure')),
    fail() {
      throw Error('native failure');
    } });
  assert.equal(await h.root.promised, 42);
  await assert.rejects(h.root.rejected, /promise failure/);
  assert.throws(() => h.root.fail(), /native failure/);
  let calls = 0, host_calls = 0;
  events.addEventListener('test', () => host_calls++);
  const callback = () => calls++;
  h.root.events.addEventListener('test', callback);
  events.dispatchEvent(new Event('test'));
  await Promise.resolve();
  assert.equal(calls, 1);
  h.root.events.removeEventListener('test', callback);
  events.dispatchEvent(new Event('test'));
  await Promise.resolve();
  assert.equal(calls, 1);
  h.root.events.addEventListener('test', callback);
  h.client.clearListeners();
  events.dispatchEvent(new Event('test'));
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(host_calls, 3);
  assert.equal(h.client.callbacks.size, 0);
  const cancelled = new Client(() => {}, new Int32Array(new SharedArrayBuffer(32)));
  Atomics.store(cancelled.control, 0, 4);
  assert.throws(() => cancelled.root('window'), /interrupted/);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('Component listeners survive interruption while user callbacks are removed and dispose explicitly', async function(assert) {
  const events = new EventTarget();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ events });
  var component_calls = 0, user_calls = 0;
  h.root.events.addEventListener('test', () => user_calls++);
  const release = h.client.listenPersistent(h.root.events, 'test', () => component_calls++);
  h.client.clearListeners();
  events.dispatchEvent(new Event('test'));
  await Promise.resolve();
  assert.equal(user_calls, 0);
  assert.equal(component_calls, 1);
  assert.equal(h.client.component_callbacks.size, 1);
  release();
  events.dispatchEvent(new Event('test'));
  await Promise.resolve();
  assert.equal(component_calls, 1);
  assert.equal(h.client.component_callbacks.size, 0);
  assert.equal(h.host.listeners.size, 0);
  h.client.listenPersistent(h.root.events, 'test', () => component_calls++);
  h.host.dispose();
  events.dispatchEvent(new Event('test'));
  await Promise.resolve();
  assert.equal(component_calls, 1);
}, { tags: ['unit', 'web', 'animation'] });

tests.add('interrupted browser requests cannot execute later on the UI thread', assert => {
  let calls = 0;
  const root = { draw() { calls++; } };
  const host = new Host({ window: root }, () => {});
  const control = new Int32Array(new SharedArrayBuffer(32));
  let queued;
  const client = new Client(request => {
    if(request.operation.action === 'call') {
      queued = request;
      Atomics.store(control, 0, 4);
    } else {
      host.handle(request);
    }
  }, control);
  const view = client.root('window');
  assert.throws(() => view.draw(), /interrupted/);
  Atomics.store(control, 0, 0);
  host.handle(queued);
  assert.equal(calls, 0);
  view.draw = 42;
  assert.equal(root.draw, 42);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('interrupting a sliced browser reply releases its temporary text', assert => {
  const text = 'Ω'.repeat(200000);
  const host = new Host({ window: { text } }, () => {});
  const control = new Int32Array(new SharedArrayBuffer(32));
  let queued;
  const client = new Client(message => {
    if(message.type === 'remote-release-string') host.releaseString(message.id);
    else if(message.operation.action === 'slice' && message.operation.start === 8192 && !queued) {
      queued = message;
      Atomics.store(control, 0, 4);
    } else host.handle(message);
  }, control);
  const view = client.root('window');
  assert.throws(() => view.text, /interrupted/);
  assert.equal(host.objects.size, 1);
  Atomics.store(control, 0, 0);
  host.handle(queued);
  assert.equal(view.text, text);
  assert.equal(host.objects.size, 1);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('an abandoned reply releases a text handle created during host execution', assert => {
  const buffer = new SharedArrayBuffer(65536);
  const status = new Int32Array(buffer, 0, 4);
  const host = new Host({ get text() {
    assert.equal(Atomics.load(status, 0), 3);
    Atomics.store(status, 0, 2);
    return 'Ω'.repeat(200000);
  } }, () => {});
  host.handle({ operation: { action: 'root', name: 'text' }, buffer });
  assert.equal(host.objects.size, 0);
  assert.equal(Atomics.load(status, 0), 2);

  const control = new Int32Array(new SharedArrayBuffer(32));
  let executing;
  const client = new Client(message => {
    executing = new Int32Array(message.buffer, 0, 4);
    Atomics.store(executing, 0, 3);
    Atomics.store(control, 0, 4);
  }, control);
  assert.throws(() => client.root('text'), /interrupted/);
  assert.equal(Atomics.load(executing, 0), 2);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('an abandoned object reply releases only the undelivered reference', assert => {
  const shared = { value: 42 };
  const host = new Host({ shared, get abandoned() {
    Atomics.store(status, 0, 2);
    return result;
  } }, () => {});
  const client = new Client(message => host.handle(message), null);
  const live = client.root('shared');
  const buffer = new SharedArrayBuffer(65536);
  const status = new Int32Array(buffer, 0, 4);
  let result = { value: 1 };
  host.handle({ operation: { action: 'root', name: 'abandoned' }, buffer });
  assert.deepEqual([...host.objects.values()], [shared]);
  result = shared;
  Atomics.store(status, 0, 0);
  host.handle({ operation: { action: 'root', name: 'abandoned' }, buffer });
  assert.equal(live.value, 42);
  host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('undelivered callbacks and promise results release browser objects', async assert => {
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({});
  const shared = { value: 42 };
  const view = h.client.decode(h.host.encode(shared));
  const receiver = h.host.encode({ discarded: true });
  assert.equal(h.client.message({ type: 'remote-callback', id: 'absent', receiver, args: [h.host.encode(shared)] }), true);
  assert.equal(h.client.message({ type: 'remote-promise', id: 'absent', value: h.host.encode({ abandoned: true }) }), true);
  await Promise.resolve();
  assert.equal(h.host.objects.size, 2);
  assert.equal(view.value, 42);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('failed asynchronous sends release browser objects and settle promises', async assert => {
  const original = { register(callback) { this.callback = callback; }, make() { return Promise.resolve({ value: 42 }); } };
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge(original);
  const send = h.host.send;
  h.host.send = message => {
    if(message.type === 'remote-promise' && message.value) throw Error('could not deliver result');
    send(structuredClone(message));
  };
  h.root.register(() => {});
  const make = h.root.make;
  const baseline = h.host.objects.size;
  assert.throws(() => original.callback({ temporary: true }, Symbol('uncloneable')), /could not be cloned/);
  assert.equal(h.host.ids.get(original).leases.size, 1);
  assert.equal(h.host.objects.size, baseline);
  await assert.rejects(make(), /could not deliver result/);
  assert.equal(h.host.objects.size, baseline);
  assert.equal(h.client.promises.size, 0);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('collection releases discarded remote objects, promises and event listeners', assert => {
  const source = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.verifyCollection.toString();
  const { spawnSync } = require('node:child_process');
  const run = spawnSync(process.execPath, [
    '--expose-gc', '-e', '({' + source + '}).verifyCollection().catch(error => { console.error(error); process.exitCode = 1; });',
    require.resolve('../remote-ui')
  ], { encoding: 'utf8', timeout: 5000, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  assert.equal(run.status, 0, run.error?.message || run.stderr);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('abandoning a frame request cancels work created before the host could reply', assert => {
  const buffer = new SharedArrayBuffer(65536);
  const status = new Int32Array(buffer, 0, 4);
  const window = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  const schedule = window.requestAnimationFrame;
  window.requestAnimationFrame = callback => {
    Atomics.store(status, 0, 2);
    return schedule(callback);
  };
  const host = new Host({}, () => {});
  host.handle({ buffer, operation: {
    action: 'schedule-callback', id: 'abandoned', method: 'requestAnimationFrame',
    receiver: host.encode(window).id, target: host.encode(window.requestAnimationFrame).id,
    args: encodeLocal([], () => {})
  } });
  assert.equal(window.pending.size, 0);
  assert.equal(host.scheduled.size, 0);
}, { tags: ['unit', 'web', 'animation'] });

tests.add('listener cleanup continues after a failed removal and retires the old callback', async assert => {
  const faulty = { addEventListener(_type, listener) { this.listener = listener; },
    removeEventListener() { throw Error('listener could not be removed'); } };
  const healthy = new EventTarget();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ faulty, healthy });
  let calls = 0;
  h.root.faulty.addEventListener('test', () => calls++);
  h.root.healthy.addEventListener('test', () => calls++);
  const release = h.client.listenPersistent(h.root.healthy, 'test', () => calls += 10);
  assert.throws(() => h.client.clearListeners(), /listener could not be removed/);
  faulty.listener();
  healthy.dispatchEvent(new Event('test'));
  await Promise.resolve();
  assert.equal(calls, 10);
  assert.equal(h.client.callbacks.size, 1);
  assert.equal(h.host.callbacks.size, 1);
  release();
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('uninspectable browser errors still wake the waiting worker', assert => {
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ fail() {
    throw { get message() { throw Error('broken error getter'); } };
  } });
  assert.throws(() => h.root.fail(), /uninspectable value was thrown/i);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('repeated remote listener registration only retains each browser registration once', assert => {
  const events = new EventTarget();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ events });
  const callback = () => {};
  for(let i = 0; i < 100; i++) {
    h.root.events.addEventListener('test', callback);
    h.root.events.addEventListener('test', callback, { capture: true });
  }
  assert.equal(h.host.listeners.size, 2);
  h.root.events.removeEventListener('test', callback, { capture: true });
  assert.equal(h.host.listeners.size, 1);
  h.root.events.removeEventListener('test', callback);
  assert.equal(h.host.listeners.size, 0);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('removed remote event listeners release callbacks without dropping queued events or other registrations', async assert => {
  const left = new EventTarget(), right = new EventTarget();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ left, right });
  for(let i = 0; i < 500; i++) {
    const unused = () => i;
    h.root.left.addEventListener('test', unused);
    h.root.left.removeEventListener('test', unused);
  }
  await Promise.resolve();
  assert.equal(h.host.listeners.size, 0);
  assert.equal(h.host.callbacks.size, 0);
  assert.equal(h.client.callbacks.size, 0);

  const calls = [];
  const callback = event => calls.push(event.type);
  h.root.left.addEventListener('left', callback);
  h.root.right.addEventListener('right', callback);
  left.dispatchEvent(new Event('left'));
  h.root.left.removeEventListener('left', callback);
  right.dispatchEvent(new Event('right'));
  h.root.right.removeEventListener('right', callback);
  h.root.left.addEventListener('again', callback);
  await Promise.resolve();
  left.dispatchEvent(new Event('again'));
  h.root.left.removeEventListener('again', callback);
  await Promise.resolve();
  assert.deepEqual(calls, ['left', 'right', 'again']);
  assert.equal(h.client.callbacks.size, 0);

  const handler = { count: 0, handleEvent() { this.count++; } };
  h.root.left.addEventListener('object', handler);
  left.dispatchEvent(new Event('object'));
  h.root.left.removeEventListener('object', handler);
  left.dispatchEvent(new Event('object'));
  await Promise.resolve();
  assert.equal(handler.count, 1);
  assert.equal(h.host.listeners.size, 0);
  assert.equal(h.client.callbacks.size, 0);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('detaching a window retires window document and element listeners without affecting its neighbor', async assert => {
  const first = new EventTarget(), second = new EventTarget();
  first.window = first;
  second.window = second;
  const document = new EventTarget(), element = new EventTarget();
  document.defaultView = first;
  first.document = document;
  element.ownerDocument = document;
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ first, second, document, element });
  const calls = [];
  const callback = event => calls.push(event.type);
  h.root.first.addEventListener('window', callback);
  h.root.document.addEventListener('document', callback);
  h.root.element.addEventListener('element', callback);
  h.root.second.addEventListener('neighbor', callback);
  const release = h.client.listenPersistent(h.root.element, 'component', callback);
  first.dispatchEvent(new Event('window'));
  document.dispatchEvent(new Event('document'));
  element.dispatchEvent(new Event('component'));
  h.host.releaseWindowCallbacks(first);
  document.defaultView = null;
  element.dispatchEvent(new Event('element'));
  second.dispatchEvent(new Event('neighbor'));
  h.root.element.addEventListener('late', callback);
  element.dispatchEvent(new Event('late'));
  await Promise.resolve();
  release();
  assert.deepEqual(calls, ['neighbor']);
  assert.equal(h.host.listeners.size, 1);
  assert.equal(h.host.callbacks.size, 0);
  assert.equal(h.client.callbacks.size, 1);
  assert.equal(h.client.component_callbacks.size, 0);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('a detached canvas rejects drawing and property mutations through saved methods and receivers', assert => {
  const first = {}, second = {};
  first.window = first;
  second.window = second;
  first.document = { defaultView: first };
  second.document = { defaultView: second };
  const methods = { draw() { this.drawn++; } };
  const one = Object.assign(Object.create(methods), { canvas: { ownerDocument: first.document }, drawn: 0 });
  const two = Object.assign(Object.create(methods), { canvas: { ownerDocument: second.document }, drawn: 0 });
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ one, two });
  const a = h.root.one, b = h.root.two;
  const saved = a.draw;
  const bound = saved.bind(a);
  a.draw();
  h.host.releaseWindowCallbacks(first);
  first.document.defaultView = null;
  a.draw();
  saved();
  bound();
  saved.call(a);
  saved.apply(a, []);
  a.drawn = 10;
  delete a.drawn;
  b.draw();
  saved.call(b);
  assert.equal(one.drawn, 1);
  assert.equal(two.drawn, 2);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('replacing clearing and deleting DOM handler properties retire their callbacks', async assert => {
  const first = { onmessage: null, onload: null }, second = { onmessage: null };
  first.window = first;
  second.window = second;
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ first, second });
  const one = h.root.first, two = h.root.second;
  for(let i = 0; i < 500; i++) one.onmessage = () => i;
  one.onmessage = null;
  await Promise.resolve();
  assert.equal(h.host.callbacks.size, 0);
  assert.equal(h.client.callbacks.size, 0);

  const calls = [];
  const saved = value => calls.push(value);
  one.onmessage = saved;
  two.onmessage = saved;
  assert.equal(one.onmessage, saved);
  first.onmessage('queued before delete');
  delete one.onmessage;
  await Promise.resolve();
  assert.deepEqual(calls, ['queued before delete']);
  two.onmessage = saved;
  one.onload = saved;
  first.onload('queued before close');
  h.host.releaseWindowCallbacks(first);
  second.onmessage('neighbor');
  await Promise.resolve();
  assert.deepEqual(calls, ['queued before delete', 'neighbor']);
  assert.equal(first.onload, null);
  assert.equal(two.onmessage, saved);
  const external = () => {};
  first.onmessage = external;
  h.client.clearListeners();
  assert.equal(first.onmessage, external);
  assert.equal(second.onmessage, null);
  assert.equal(h.host.handlers.size, 0);
  assert.equal(h.client.callbacks.size, 0);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('once and aborted browser listeners release their worker registrations', async assert => {
  const events = new EventTarget(), controller = new AbortController();
  controller.signal.addEventListener('abort', event => event.stopImmediatePropagation());
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ events, controller });
  let calls = 0;
  const callback = () => calls++;
  const target = h.root.events;
  const add = target.addEventListener.bind(target);
  add('once', callback, { once: true });
  add('abort', callback, { signal: h.root.controller.signal });
  events.dispatchEvent(new Event('once'));
  events.dispatchEvent(new Event('once'));
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(h.host.listeners.size, 1);
  assert.equal(h.client.callbacks.size, 1);
  controller.abort();
  events.dispatchEvent(new Event('abort'));
  add('aborted', callback, { signal: h.root.controller.signal });
  events.dispatchEvent(new Event('aborted'));
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(h.host.listeners.size, 0);
  assert.equal(h.client.callbacks.size, 0);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('abandoning an add during registration removes the undeliverable browser listener', async assert => {
  const control = new Int32Array(new SharedArrayBuffer(32));
  const callbacks = new Set();
  const original = {
    addEventListener(_type, callback) {
      callbacks.add(callback);
      Atomics.store(control, 0, 4);
      Atomics.store(request_status, 0, 2);
    },
    removeEventListener(_type, callback) {
      callbacks.delete(callback);
    }
  };
  let request_status, client;
  const host = new Host({ events: original }, message => queueMicrotask(() => client.message(message)));
  client = new Client(message => {
    request_status = new Int32Array(message.buffer, 0, 4);
    host.handle(message);
  }, control);
  const target = client.root('events');
  assert.throws(() => target.addEventListener('test', () => {}), /interrupted/);
  await Promise.resolve();
  assert.equal(callbacks.size, 0);
  assert.equal(host.listeners.size, 0);
  assert.equal(client.callbacks.size, 0);
  host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('shared component callbacks keep their individual registrations and disposal', async assert => {
  const events = new EventTarget();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ events });
  let calls = 0;
  const callback = () => calls++;
  h.root.events.addEventListener('user', callback);
  const first = h.client.listenPersistent(h.root.events, 'first', callback);
  const second = h.client.listenPersistent(h.root.events, 'second', callback);
  h.client.clearListeners();
  first();
  events.dispatchEvent(new Event('user'));
  events.dispatchEvent(new Event('first'));
  events.dispatchEvent(new Event('second'));
  await Promise.resolve();
  assert.equal(calls, 1);
  second();
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('completed remote animation frames release all callback references', async assert => {
  const window = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge(window);
  const timestamps = [];
  const request = h.root.requestAnimationFrame;
  assert.equal(h.root.requestAnimationFrame, request);
  const bound = request.bind(h.root);
  for(let i = 0; i < 500; i++) bound(timestamp => timestamps.push(timestamp));
  for(const [handle, draw] of window.pending) {
    window.pending.delete(handle);
    draw(handle * 2);
  }
  await Promise.resolve();
  assert.deepEqual(timestamps, Array.from({ length: 500 }, (_, i) => 2 * (i + 1)));
  assert.equal(h.host.callbacks.size, 0);
  assert.equal(h.client.callbacks.size, 0);
  assert.equal(h.host.scheduled.size, 0);
  assert.equal(h.client.scheduled.size, 0);
  h.host.dispose();
}, { tags: ['unit', 'web', 'animation'] });

tests.add('browser timeouts release callbacks and intervals stop on clear or window close', async assert => {
  const first = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  const second = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  for(const window of [first, second]) {
    window.window = window;
    window.setTimeout = window.setInterval = function(callback, _delay, ...args) {
      return this.requestAnimationFrame(() => callback.apply(this, args));
    };
    window.clearTimeout = window.clearInterval = window.cancelAnimationFrame;
  }
  const helper = { clearTimeout(value) { return value; } };
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ first, second, helper });
  const a = h.root.first, b = h.root.second;
  assert.equal(h.root.helper.clearTimeout(17), 17);
  let completed = 0, identities_match = true;
  const marker = { identity: true };
  for(let i = 0; i < 500; i++) {
    a.setTimeout(function(value) {
      identities_match &&= this === a && value === marker;
      completed++;
    }, 0, marker);
  }
  for(const [id, tick] of first.pending) {
    first.pending.delete(id);
    tick();
  }
  await Promise.resolve();
  assert.equal(completed, 500);
  assert.equal(identities_match, true);
  assert.equal(h.host.callbacks.size, 0);
  assert.equal(h.client.callbacks.size, 0);
  assert.equal(h.host.scheduled.size, 0);
  assert.equal(h.client.scheduled.size, 0);

  const fired = [];
  first.native = function(value) { fired.push(this === first ? value : 'wrong receiver'); };
  const native = a.setTimeout(a.native, 0, 'native');
  const native_callback = first.pending.get(native);
  first.pending.delete(native);
  native_callback();
  assert.deepEqual(fired, ['native']);
  assert.equal(h.host.scheduled.size, 0);
  assert.equal(h.client.scheduled.size, 0);
  fired.pop();

  const cleared = a.setInterval(() => fired.push('cleared'), 0);
  const closing = a.setInterval(() => fired.push('closed'), 0);
  const kept = b.setInterval(() => fired.push('neighbor'), 0);
  first.pending.get(cleared)();
  a.clearTimeout(cleared);
  const stale = first.pending.get(closing);
  stale();
  h.host.releaseWindowCallbacks(first);
  stale();
  b.clearInterval(b.setTimeout(() => fired.push('canceled timeout'), 0));
  second.pending.get(kept)();
  await Promise.resolve();
  second.pending.get(kept)();
  await Promise.resolve();
  assert.deepEqual(fired, ['neighbor', 'neighbor']);
  b.clearInterval(kept);
  assert.equal(first.pending.size, 0);
  assert.equal(second.pending.size, 0);
  assert.equal(h.host.scheduled.size, 0);
  assert.equal(h.client.scheduled.size, 0);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('remote scheduled failures are reported only while their window and worker are current', async assert => {
  const window = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge(window);
  const reports = [];
  h.client.onCallbackError = error => reports.push(error.message);
  const live = Promise.reject(Error('Live browser timer failed'));
  live.catch(() => {});
  try {
    window.pending.get(h.root.requestAnimationFrame(() => live))(12);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, ['Live browser timer failed']);
    let reads = 0;
    const thenable = {
      get then() {
        reads++;
        if(reads > 1) throw Error('Browser then getter read twice');
        return (_resolve, reject) => reject(Error('Browser thenable rejected'));
      }
    };
    window.pending.get(h.root.requestAnimationFrame(() => thenable))(12);
    await new Promise(setImmediate);
    assert.equal(reads, 1);
    assert.deepEqual(reports, ['Live browser timer failed', 'Browser thenable rejected']);
    window.pending.get(h.root.requestAnimationFrame(() => ({
      get then() { throw Error('Browser then getter failed'); }
    })))(12);
    await new Promise(setImmediate);
    assert.deepEqual(reports, ['Live browser timer failed', 'Browser thenable rejected', 'Browser then getter failed']);

    for(const retire of [() => h.client.clearListeners(), () => h.host.releaseWindowCallbacks(window)]) {
      let fail;
      const pending = new Promise((_resolve, reject) => { fail = reject; });
      pending.catch(() => {});
      const id = h.root.requestAnimationFrame(() => pending);
      window.pending.get(id)(24);
      await Promise.resolve();
      retire();
      fail(Error('Retired browser timer failed'));
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.deepEqual(reports, ['Live browser timer failed', 'Browser thenable rejected', 'Browser then getter failed']);
  } finally {
    h.host.dispose();
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('browser timers and listeners observe a shared pending promise once per registration', async assert => {
  const window = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  window.window = window;
  window.events = new EventTarget();
  window.setInterval = callback => window.requestAnimationFrame(callback);
  window.clearInterval = window.clearTimeout = window.cancelAnimationFrame;
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge(window);
  const reports = [];
  h.client.onCallbackError = error => reports.push(error.message);
  try {
    for(const type of ['timer', 'listener']) {
      let reject, received = 0;
      const pending = new Promise((_resolve, fail) => { reject = fail; });
      const callback = () => { received++; return pending; };
      let id;
      if(type === 'timer') id = h.root.setInterval(callback, 1);
      else h.root.events.addEventListener('sample', callback);
      for(let i = 0; i < 100; i++) {
        if(type === 'timer') window.pending.get(id)();
        else window.events.dispatchEvent(new Event('sample'));
        await Promise.resolve();
      }
      reject(Error(type));
      await new Promise(setImmediate);
      assert.equal(received, 100);
      assert.deepEqual(reports.splice(0), [type]);
      if(type === 'timer') h.root.clearInterval(id);
      else h.root.events.removeEventListener('sample', callback);
      await Promise.resolve();
      assert.equal(h.client.callback_observers.size, 0);
    }
    const self_cancelling = h.root.setInterval(() => {
      h.root.clearInterval(self_cancelling);
      return Promise.resolve();
    }, 1);
    window.pending.get(self_cancelling)();
    await new Promise(setImmediate);
    assert.equal(h.client.callback_observers.size, 0);
  } finally {
    h.host.dispose();
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('browser callbacks sample synchronous and completed async changes only in live windows', async assert => {
  const window = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge(window);
  let samples = 0, finish;
  h.client.onCallbackActivity = () => { samples++; };
  const run = fn => window.pending.get(h.root.requestAnimationFrame(fn))(12);
  try {
    run(() => {});
    await Promise.resolve();
    assert.equal(samples, 1);
    const draw = () => new Promise(resolve => { finish = resolve; });
    run(draw);
    await Promise.resolve();
    assert.equal(samples, 2);
    finish();
    await new Promise(setImmediate);
    assert.equal(samples, 3);
    run(draw);
    await Promise.resolve();
    h.host.releaseWindowCallbacks(window);
    finish();
    await new Promise(setImmediate);
    assert.equal(samples, 4);
  } finally {
    finish?.();
    h.host.dispose();
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('browser frame callbacks report synchronous failures only while their window is current', async assert => {
  const window = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge(window);
  const reports = [];
  const messages = [];
  h.client.onCallbackError = error => reports.push(error.message);
  h.host.send = message => messages.push(message);
  try {
    const live = h.root.requestAnimationFrame(() => { throw Error('Live draw failed'); });
    window.pending.get(live)(12);
    assert.equal(h.client.message(messages.shift()), true);
    assert.deepEqual(reports, ['Live draw failed']);

    const closing = h.root.requestAnimationFrame(() => {
      h.host.releaseWindowCallbacks(window);
      throw Error('Window closed during draw');
    });
    window.pending.get(closing)(24);
    assert.equal(h.client.message(messages.shift()), true);
    assert.deepEqual(reports, ['Live draw failed']);
    assert.equal(h.client.scheduled.size, 0);
  } finally {
    h.host.dispose();
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('browser interval ticks coalesce while a worker delivery is still queued', async assert => {
  const window = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  window.window = window;
  window.setInterval = callback => window.requestAnimationFrame(callback);
  window.clearTimeout = window.clearInterval = window.cancelAnimationFrame;
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge(window);
  let queued = 0;
  const send = h.host.send;
  h.host.send = message => {
    if(message.type === 'remote-scheduled' && message.repeating) queued++;
    send(message);
  };
  let delivered = 0;
  try {
    const id = h.root.setInterval(() => { delivered++; }, 0);
    const tick = window.pending.get(id);
    for(let index = 0; index < 500; index++) tick();
    assert.equal(queued, 1);
    await Promise.resolve();
    assert.equal(delivered, 1);
    tick();
    tick();
    assert.equal(queued, 2);
    await Promise.resolve();
    assert.equal(delivered, 2);
    tick();
    h.host.releaseWindowCallbacks(window);
    tick();
    await Promise.resolve();
    assert.equal(delivered, 2);
    assert.equal(h.client.scheduled.size, 0);
  } finally {
    h.host.dispose();
  }
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('remote animation cancellation and window close retire only their own frame', async assert => {
  const first = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  const second = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ first, second });
  const ticks = [];
  const draw = timestamp => ticks.push(timestamp);
  const cancelled = h.root.first.requestAnimationFrame.call(h.root.first, draw);
  const closing = h.root.first.requestAnimationFrame.apply(h.root.first, [draw]);
  const notified = h.root.first.requestAnimationFrame(draw);
  const other = h.root.second.requestAnimationFrame(draw);
  assert.equal(cancelled, other);
  const late_cancelled = first.pending.get(cancelled);
  h.root.first.cancelAnimationFrame(cancelled);
  assert.equal(first.pending.has(cancelled), false);
  first.pending.get(notified)(2);
  h.host.releaseWindowCallbacks(first);
  late_cancelled(1);
  first.pending.get(closing)?.(4);
  assert.equal(h.root.first.requestAnimationFrame(draw), undefined);
  second.pending.get(other)(3);
  await Promise.resolve();
  assert.deepEqual(ticks, [3]);
  assert.equal(h.host.scheduled.size, 0);
  assert.equal(h.client.scheduled.size, 0);

  const clearing = h.root.second.requestAnimationFrame(draw);
  const queued = second.pending.get(clearing);
  h.client.clearListeners();
  assert.equal(second.pending.has(clearing), false);
  queued(4);
  await Promise.resolve();
  assert.deepEqual(ticks, [3]);
  assert.equal(h.host.scheduled.size, 0);
  assert.equal(h.client.scheduled.size, 0);
  h.host.dispose();
}, { tags: ['unit', 'web', 'animation'] });

tests.add('remote promise settlement releases active handles and preserves a live promise identity', async assert => {
  const always = Promise.resolve(42);
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ always, result(value) { return Promise.resolve(value); } });
  const produce = h.root.result;
  const baseline = h.host.objects.size;
  const saved = h.root.always;
  assert.equal(h.root.always, saved);
  assert.equal(await saved, 42);
  assert.equal(h.root.always, saved);
  const results = await Promise.all(Array.from({ length: 500 }, (_, i) => produce(i)));
  assert.equal(results.at(-1), 499);
  const text = 'Ω'.repeat(40000);
  assert.equal(await produce(text), text);
  assert.equal(h.host.objects.size, baseline);
  assert.equal(h.client.promises.size, 0);
  h.client.settled_promises.clear();
  assert.equal(await h.root.always, 42);
  h.host.dispose();
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('an asynchronous result cannot repopulate a disposed browser bridge', async assert => {
  let finish;
  const result = new Promise(resolve => { finish = resolve; });
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge({ result });
  void h.root.result;
  h.host.dispose();
  finish({ late: true });
  await Promise.resolve();
  assert.equal(h.host.objects.size, 0);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('idle requests share bounded callback cleanup without interfering with animation handles', async assert => {
  const window = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.animationWindow();
  const idle = new Map();
  let sequence = 0;
  window.requestIdleCallback = (callback, options) => {
    assert.equal(options?.timeout, 80);
    const id = ++sequence;
    idle.set(id, callback);
    return id;
  };
  window.cancelIdleCallback = id => idle.delete(id);
  const h = PRDC_JSLAB_WEB_TESTS_REMOTE_UI_HELPER.bridge(window);
  const calls = [];
  const deadline = { didTimeout: true, timeRemaining: () => 24 };
  const frame = h.root.requestAnimationFrame(timestamp => calls.push(timestamp));
  const cancelled = h.root.requestIdleCallback(() => calls.push('obsolete'), { timeout: 80 });
  assert.equal(frame, cancelled);
  const stale = idle.get(cancelled);
  h.root.cancelIdleCallback(cancelled);
  stale(deadline);
  window.pending.get(frame)(42);
  const live = h.root.requestIdleCallback(result => {
    calls.push([result.didTimeout, result.timeRemaining() <= 24 && result.timeRemaining() >= 0]);
  }, { timeout: 80 });
  idle.get(live)(deadline);
  await Promise.resolve();
  assert.deepEqual(calls, [42, [true, true]]);
  assert.equal(h.host.callbacks.size, 0);
  assert.equal(h.client.callbacks.size, 0);
  assert.equal(h.host.scheduled.size, 0);
  assert.equal(h.client.scheduled.size, 0);
  const outstanding = h.root.requestIdleCallback(() => calls.push('obsolete'), { timeout: 80 });
  const queued = idle.get(outstanding);
  h.client.clearListeners();
  assert.equal(idle.has(outstanding), false);
  queued(deadline);
  await Promise.resolve();
  assert.deepEqual(calls, [42, [true, true]]);
  h.host.dispose();
}, { tags: ['unit', 'web', 'animation'] });
