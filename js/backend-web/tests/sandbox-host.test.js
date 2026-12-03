/**
 * @file Browser sandbox host execution lifecycle tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_WEB_SANDBOX_HOST } = require('../sandbox-host');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();

tests.add('browser sandbox preserves workspace rows when a failed reply has no snapshot', async function(assert) {
  const previous = [['saved', 'number', 'Number']];
  const errors = [];
  const reply = { success: false, error: 'Worker evaluation failed' };
  const client = { state: 'idle', selectedClient() { return this; }, async evaluate() { return reply; } };
  const app = {
    worker_debugger: client,
    main: { evaluating: false, command_window: { error: message => errors.push(message) } },
    workspace: previous,
    _renderWorkspaceVariables(rows) { this.workspace = rows; },
    _setStatus() {}
  };
  const host = new PRDC_JSLAB_WEB_SANDBOX_HOST(app);
  host._startWorkerDebugger = async () => client;
  host._workerEvaluationOptions = () => ({});

  assert.equal(await host._executeCode('fixture'), reply);
  assert.equal(app.workspace, previous);
  assert.deepEqual(errors, [reply.error]);
  assert.equal(app.main.evaluating, false);
}, { tags: ['unit', 'web', 'debugger'] });

tests.add('an old browser sandbox reply cannot overwrite its replacement workspace or status', async function(assert) {
  let finish, start;
  const started = new Promise(resolve => { start = resolve; });
  const client = {
    evaluate() { start(); return new Promise(resolve => { finish = resolve; }); }
  };
  const app = {
    worker_debugger: client,
    main: { evaluating: false, command_window: { error: () => assert.fail('Reported an old worker error') } },
    _renderWorkspaceVariables() { assert.fail('Published an old worker workspace'); },
    _setStatus() {}
  };
  const host = new PRDC_JSLAB_WEB_SANDBOX_HOST(app);
  host._startWorkerDebugger = async () => client;
  host._workerEvaluationOptions = () => ({});
  const old = host._executeCode('fixture');
  await started;
  app.worker_debugger = { selectedClient: () => ({ state: 'running' }) };
  const reply = { success: false, error: 'Retired worker failed', workspace: [] };
  finish(reply);
  assert.equal(await old, reply);
  assert.equal(app.main.evaluating, true);
}, { tags: ['unit', 'web', 'debugger'] });

exports.MODULE_TESTS = tests;
