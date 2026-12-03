/**
 * @file Isolated task ownership and validation tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { EventEmitter } = require('events');
const { PRDC_JSLAB_ELECTRON_SANDBOX_HOST } = require('../sandbox-host');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

tests.add('overlapping window cleanup paths share one renderer close hook', async function(assert) {
  let finish;
  let calls = 0;
  const gate = new Promise(resolve => { finish = resolve; });
  const win = new EventEmitter();
  const contents = { executeJavaScript: () => { calls++; return gate; } };
  const host = new PRDC_JSLAB_ELECTRON_SANDBOX_HOST({
    _liveContents: () => contents,
    _watchRendererRetirement: () => () => {},
    sandbox_sub_wins: { 1: win }
  });
  const close = host._releaseWindowRenderer(win);
  const shutdown = host.releaseWindowRenderers();
  try {
    await Promise.resolve();
    assert.equal(calls, 1);
  } finally {
    finish();
    await Promise.all([close, shutdown]);
  }
  await host.releaseWindowRenderers();
  assert.equal(calls, 1);
}, { tags: ['unit', 'electron'] });

tests.add('renderer retirement settles its close hook before the native window closes', async function(assert) {
  const win = new EventEmitter();
  const contents = new EventEmitter();
  let started, fail_hook;
  const entered = new Promise(resolve => { started = resolve; });
  contents.executeJavaScript = () => {
    started();
    return new Promise((_resolve, reject) => { fail_hook = reject; });
  };
  const host = new PRDC_JSLAB_ELECTRON_SANDBOX_HOST({
    _liveContents: () => contents,
    _watchRendererRetirement(owner, retire) {
      owner.once('destroyed', retire);
      owner.once('render-process-gone', retire);
      return () => {
        owner.removeListener('destroyed', retire);
        owner.removeListener('render-process-gone', retire);
      };
    }
  });
  const closing = host._releaseWindowRenderer(win);
  await entered;
  contents.emit('render-process-gone');
  try {
    const afterTurn = require('node:timers/promises').setImmediate;
    assert.equal(await Promise.race([closing.then(() => true), afterTurn(false)]), true);
    assert.equal(win.listenerCount('closed'), 0);
    assert.equal(contents.listenerCount('destroyed'), 0);
    assert.equal(contents.listenerCount('render-process-gone'), 0);
  } finally {
    fail_hook(Error('Late renderer failure'));
    await closing;
  }
}, { tags: ['unit', 'electron'] });

tests.add('desktop close timeout releases both the old window and its cleanup waiters', async function(assert) {
  const win = new EventEmitter();
  let destroyed = false;
  Object.assign(win, {
    forClose: true,
    isDestroyed: () => destroyed,
    destroy: () => { destroyed = true; win.emit('closed'); }
  });
  const contents = { executeJavaScript: () => new Promise(() => {}) };
  const replacement = {};
  const app = {
    _liveContents: target => target === win && !destroyed ? contents : null,
    _watchRendererRetirement: () => () => {},
    sandbox_sub_wins: { 1: win }
  };
  const host = new PRDC_JSLAB_ELECTRON_SANDBOX_HOST(app);
  const release = host._releaseWindowRenderer(win);
  const closing = host._finishSandboxWindowClose(1, win);
  app.sandbox_sub_wins[1] = replacement;
  await Promise.all([release, closing]);
  assert.equal(destroyed, true);
  assert.equal(app.sandbox_sub_wins[1], replacement);
  assert.equal(win.listenerCount('closed'), 0);
}, { tags: ['unit', 'electron'], timeout_ms: 6000 });

tests.add('desktop sandbox reset waits for renderer cleanup and coalesces duplicate requests', async function(assert) {
  const calls = [];
  let released, created;
  const rendererCleanup = new Promise(resolve => { released = resolve; });
  const replacement = new Promise(resolve => { created = resolve; });
  const sender = { id: 8 };
  const sandbox = { isDestroyed: () => false, destroy: () => calls.push('destroy sandbox') };
  const figure = { isDestroyed: () => false, destroy: () => calls.push('destroy figure') };
  const app = {
    win_sandbox: sandbox,
    sandbox_sub_wins: { 1: figure },
    _liveContents: win => win === sandbox ? sender : null,
    _cancelWorkspaceLatexBuilds: async () => {},
    _interruptSandbox: async () => { calls.push('interrupt'); },
    automation: { reset: () => calls.push('automation') }
  };
  const host = new PRDC_JSLAB_ELECTRON_SANDBOX_HOST(app);
  host.releaseWindowRenderers = () => rendererCleanup;
  host.cancelOwnerTasks = async id => { calls.push('cancel ' + id); };
  host.createSandboxWindow = () => { calls.push('create'); created(); };
  assert.equal(host.requestSandboxReset({ id: 8 }), false);
  assert.equal(host.requestSandboxReset(sender), true);
  assert.equal(host.requestSandboxReset(sender), true);
  assert.deepEqual(calls, ['automation', 'interrupt', 'cancel 8']);
  released();
  await replacement;
  assert.deepEqual(calls, ['automation', 'interrupt', 'cancel 8', 'destroy sandbox', 'destroy figure', 'create']);
  assert.deepEqual(app.sandbox_sub_wins, {});
}, { tags: ['unit', 'electron'] });

tests.add('isolated native job validation prevents invalid identities sources and excess processes', async assert => {
  const tasks = new PRDC_JSLAB_ELECTRON_SANDBOX_HOST();
  const owner = Object.assign(new EventEmitter(), { id: 1 });
  const valid = { id: 'valid-task', source: '() => 42', args: [] };
  await assert.rejects(tasks.runTask(owner, { ...valid, id: '../another' }), /identity/);
  await assert.rejects(tasks.runTask(owner, { ...valid, source: 'x'.repeat(512001) }), /source/);
  await assert.rejects(tasks.runTask(owner, { ...valid, args: {} }), /arguments/);
  tasks.jobs.set('valid-task', {});
  await assert.rejects(tasks.runTask(owner, valid), /identity/);
  for(let i = 0; i < 4; i++) {
    tasks.jobs.set('occupied-' + i, {});
  }
  await assert.rejects(tasks.runTask(owner, { ...valid, id: 'next-task' }), /four/);
}, { tags: ['unit', 'native'] });

tests.add('failed renderer watch does not occupy an isolated native task slot', async assert => {
  const failure = Error('Owning renderer closed during task startup');
  const tasks = new PRDC_JSLAB_ELECTRON_SANDBOX_HOST({
    _watchRendererRetirement() { throw failure; }
  });
  const owner = Object.assign(new EventEmitter(), { id: 1 });
  for(let index = 0; index < 5; index++) {
    const result = await tasks.runTask(owner, { id: 'startup-' + index, source: '() => 42', args: [] })
      .catch(error => ({ success: false, error: error.message }));
    assert.equal(result.success, false);
    assert.equal(result.error, failure.message);
    assert.equal(tasks.jobs.size, 0);
    assert.equal(tasks.owners.has(owner), false);
  }
  tasks.application._watchRendererRetirement = (contents, retire) => {
    contents.once('destroyed', retire);
    return () => contents.removeListener('destroyed', retire);
  };
  owner.on('newListener', event => {
    if(event === 'did-start-navigation') throw failure;
  });
  const result = await tasks.runTask(owner, { id: 'partial-startup', source: '() => 42', args: [] });
  assert.equal(result.error, failure.message);
  assert.equal(owner.listenerCount('destroyed'), 0);
  assert.equal(tasks.jobs.size, 0);
  assert.equal(tasks.owners.has(owner), false);
}, { tags: ['unit', 'native'] });

tests.add('native task cancellation respects ownership and coalesces requests', async assert => {
  const tasks = new PRDC_JSLAB_ELECTRON_SANDBOX_HOST();
  const first = { owner: 1, session: {}, cancelled: false };
  const other = { owner: 2, session: {}, cancelled: false };
  tasks.jobs.set('first', first);
  tasks.jobs.set('other', other);
  assert.equal((await tasks.cancelTask(2, 'first')).stopped, false);
  assert.equal(first.cancelled, false);
  assert.equal((await tasks.cancelTask(1, 'missing')).stopped, false);
  await tasks.cancelOwnerTasks(1);
  assert.equal(first.cancelled, true);
  assert.equal(other.cancelled, false);
  assert.equal((await tasks.cancelTask(1, 'first')).stopped, true);
}, { tags: ['unit', 'native'] });

tests.add('owner cancellation waits for all task profiles when one cleanup fails', async assert => {
  const tasks = new PRDC_JSLAB_ELECTRON_SANDBOX_HOST();
  tasks.jobs.set('failed', { owner: 1 });
  tasks.jobs.set('pending', { owner: 1 });
  let finishCleanup;
  const cleaning = new Promise(resolve => { finishCleanup = resolve; });
  tasks.cancelTask = async (_owner, id) => {
    if(id === 'failed') throw Error('Task cleanup failed');
    await cleaning;
  };
  const stopping = tasks.cancelOwnerTasks(1);
  const failed = assert.rejects(stopping, /Task cleanup failed/);
  const pending = Symbol('cleaning');
  try {
    assert.equal(await Promise.race([failed, new Promise(resolve => setImmediate(() => resolve(pending)))]), pending);
  } finally {
    finishCleanup();
    await failed;
  }
}, { tags: ['unit', 'native'] });

tests.add('native task cancellation waits for the process slot and profile cleanup', async assert => {
  const tasks = new PRDC_JSLAB_ELECTRON_SANDBOX_HOST();
  let finishCleanup;
  const cleaned = new Promise(resolve => { finishCleanup = resolve; });
  const job = { owner: 1, session: {}, cleaned };
  tasks.jobs.set('first', job);
  let acknowledged = 0;
  const cancellations = [tasks.cancelTask(1, 'first'), tasks.cancelTask(1, 'first')];
  for(const cancellation of cancellations) void cancellation.then(() => { acknowledged++; });
  await require('node:timers/promises').setImmediate();
  try {
    assert.equal(acknowledged, 0);
    assert.equal(job.cancelled, true);
  } finally {
    tasks.jobs.delete('first');
    finishCleanup();
  }
  assert.deepEqual(await Promise.all(cancellations), [{ stopped: true }, { stopped: true }]);
  assert.equal(acknowledged, 2);
}, { tags: ['unit', 'native'] });
