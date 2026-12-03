/**
 * @file Browser child-worker endpoint lifecycle tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { createWorkerClass } = require('../worker-children');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();

tests.add('terminating a browser worker during startup closes its queued MessagePorts', async function(assert) {
  const messages = [];
  const Worker = createWorkerClass(() => null, new Map([['/workspace/child.jsl', '']]),
    message => messages.push(message.type));
  const worker = new Worker('/workspace/child.jsl');
  const { port1, port2 } = new MessageChannel();
  worker.postMessage({ port: port2 }, [port2]);
  const queued = worker.queue[0].data.port;
  let closes = 0;
  const close = queued.close.bind(queued);
  queued.close = () => { closes++; close(); };
  try {
    worker.terminate();
    worker.terminate();
    await Promise.resolve();
    assert.equal(closes, 1);
    assert.deepEqual(worker.queue, []);
    assert.deepEqual(messages, ['target-terminate']);
  } finally {
    port1.close();
    close();
  }
}, { tags: ['unit', 'web', 'workers'] });

tests.add('worker termination during message cloning releases the transferred port', async function(assert) {
  const { once } = require('node:events');
  const messages = [];
  const Worker = createWorkerClass(() => null, new Map([['/workspace/child.jsl', '']]),
    message => messages.push(message.type));
  const worker = new Worker('/workspace/child.jsl');
  const { port1, port2 } = new MessageChannel();
  try {
    worker.postMessage({ get port() { worker.terminate(); return port2; } }, [port2]);
    assert.equal(worker.closed, true);
    assert.deepEqual(worker.queue, []);
    await once(port1, 'close', { signal: AbortSignal.timeout(1000) });
    assert.deepEqual(messages, ['target-terminate']);
  } finally {
    for(const { transfer } of worker.queue.splice(0)) for(const port of transfer) port.close();
    worker.terminate();
    port1.close();
    port2.close();
  }
}, { tags: ['unit', 'web', 'workers'] });

tests.add('a failed port close still releases later transfers and terminates the browser worker', async function(assert) {
  const messages = [];
  const Worker = createWorkerClass(() => null, new Map([['/workspace/child.jsl', '']]),
    message => messages.push(message.type));
  const worker = new Worker('/workspace/child.jsl');
  const channels = Array.from({ length: 3 }, () => new MessageChannel());
  worker.postMessage(null, channels.slice(0, 2).map(({ port2 }) => port2));
  worker.postMessage(null, [channels[2].port2]);
  const ports = worker.queue.flatMap(({ transfer }) => transfer);
  const close = ports.map(port => port.close.bind(port));
  const released = [];
  ports[0].close = () => { throw Error('Port was already destroyed'); };
  for(const index of [1, 2]) {
    ports[index].close = () => { released.push(index); close[index](); };
  }
  try {
    worker.terminate();
    await Promise.resolve();
    assert.deepEqual(released, [1, 2]);
    assert.deepEqual(messages, ['target-terminate']);
    assert.deepEqual(worker.queue, []);
  } finally {
    channels.forEach(({ port1 }) => port1.close());
    close.forEach(release => release());
  }
}, { tags: ['unit', 'web', 'workers'] });

tests.add('a message for a retired worker closes undeliverable MessagePorts', function(assert) {
  const Worker = createWorkerClass(() => null, new Map(), () => {});
  const { port1, port2 } = new MessageChannel();
  let closes = 0;
  const close = port2.close.bind(port2);
  port2.close = () => { closes++; close(); };
  try {
    Worker.deliver({ id: 'retired-worker', event: 'message', data: { port: port2 } }, [port2]);
    assert.equal(closes, 1);
  } finally {
    port1.close();
    close();
  }
}, { tags: ['unit', 'web', 'workers'] });

tests.add('a failed startup queue flush closes only the ports the worker did not receive', async function(assert) {
  const channels = Array.from({ length: 3 }, () => new MessageChannel());
  const sent = [];
  let terminations = 0;
  const Worker = createWorkerClass(() => null, new Map([['/workspace/child.jsl', '']]), (message, transfer) => {
    if(message.type === 'target-terminate') terminations++;
    if(message.type !== 'target-post') return;
    if(sent.length) throw Error('Child transport failed.');
    sent.push(...transfer);
  });
  const worker = new Worker('/workspace/child.jsl');
  for(const { port2 } of channels) worker.postMessage(port2, [port2]);
  const released = [];
  const ports = worker.queue.map(({ data }, index) => {
    const close = data.close.bind(data);
    data.close = () => { released.push(index); close(); };
    return close;
  });
  const needsErrorEvent = typeof globalThis.ErrorEvent !== 'function';
  if(needsErrorEvent) globalThis.ErrorEvent = Event;
  try {
    await Promise.resolve();
    worker.onerror = () => { throw Error('User callback failed.'); };
    assert.throws(() => Worker.deliver({ id: worker.id, event: 'ready' }), /User callback failed/);
    assert.equal(worker.closed, true);
    assert.equal(terminations, 1);
    assert.equal(sent.length, 1);
    assert.deepEqual(released, [1, 2]);
  } finally {
    if(needsErrorEvent) delete globalThis.ErrorEvent;
    worker.terminate();
    channels.forEach(({ port1 }) => port1.close());
    ports.forEach(close => close());
  }
}, { tags: ['unit', 'web', 'workers'] });

exports.MODULE_TESTS = tests;
