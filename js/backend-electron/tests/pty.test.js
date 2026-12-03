/**
 * @file JSLAB backend PTY tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for pty test fixtures.
 */
class PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER {

  /**
   * Loads pty class.
   * @param {Object} records Records.
   * @returns {*}
   */
  static loadPtyClass(records) {
    var source = fs.readFileSync(path.join(__dirname, '..', 'pty.js'), 'utf8');
    var context = {
      module: { exports: {} },
      exports: null,
      Buffer: Buffer,
      process: process,
      setImmediate,
      clearImmediate,
      require: function(module_path) {
        if(module_path === '@lydell/node-pty') {
          return {
            spawn: function(...args) {
              records.spawn_options = args[2];
              var term = {
                pid: records.initial_pid ?? 111,
                _on_data: null,
                _on_exit: null,
                write: function(str) {
                  records.writes.push(str);
                },
                resize: function(cols, rows) {
                  records.resizes.push([cols, rows]);
                },
                kill: function() {
                  records.kills += 1;
                },
                released: []
              };
              term.onData = function(cb) {
                term._on_data = cb;
                records.before_data_listener_returns?.();
                return { dispose: () => term.released.push('data') };
              };
              term.onExit = function(cb) {
                if(records.fail_exit_listener) throw Error('Exit listener setup failed');
                term._on_exit = cb;
                return { dispose: () => term.released.push('exit') };
              };
              records.terms.push(term);
              records.before_spawn_returns?.();
              return term;
            }
          };
        }
        if(module_path === 'node:child_process') {
          return {
            execFileSync: function(file, args) {
              records.execs.push([file, args]);
            }
          };
        }
        throw new Error('Unexpected require path: ' + module_path);
      }
    };
    context.exports = context.module.exports;
    vm.runInNewContext(source, context, { filename: 'pty.js' });
    return context.module.exports.PRDC_JSLAB_PTY;
  }

  /**
   * Models a PTY owner and records its IPC deliveries.
   * @param {Object} records Fixture records.
   * @param {number} id WebContents ID.
   * @returns {Object} Renderer event source.
   */
  static owner(records, id) {
    return Object.assign(new EventEmitter(), {
      id, isDestroyed: () => false, isCrashed: () => false,
      send: (channel, payload) => records.sent.push({ channel, payload })
    });
  }
}


const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('node:events');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('create/write/resize/list/kill lifecycle works with stubbed PTY', async function(assert) {
  var records = { sent: [], writes: [], resizes: [], kills: 0, execs: [], terms: [] };
  var PRDC_JSLAB_PTY = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.loadPtyClass(records);
  var pty = new PRDC_JSLAB_PTY();

  var sender = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 7);

  var id = pty.create({ sender: sender }, ['cmd', [], {}]);
  assert.equal(id, 1);
  assert.deepEqual(pty.listSessions(), [{ id: 1, pid: 111 }]);

  records.terms[0]._on_data('abc');
  await require('node:timers/promises').setImmediate();
  assert.equal(records.sent[0].channel, 'pty');
  assert.equal(records.sent[0].payload.type, 'data');

  var encoded = Buffer.from('xyz', 'utf8').toString('base64');
  assert.equal(pty.write({ sender }, { id: 1, buffer: encoded }), true);
  assert.equal(records.writes[0], 'xyz');
  assert.equal(pty.resize({ sender }, { id: 1, cols: 80, rows: 24 }), true);
  assert.deepEqual(records.resizes[0], [80, 24]);

  records.terms[0]._on_exit({ exitCode: 0 });
  assert.equal(pty.listSessions().length, 0);

  var id2 = pty.create({ sender: sender }, ['cmd', [], {}]);
  assert.equal(id2, 2);
  sender.emit('destroyed');
  assert.equal(pty.listSessions().length, 0);
  assert.equal(records.kills > 0, true);
}, { tags: ['unit', 'backend', 'pty'] });

tests.add('PTY batches output bursts, flushes final output before exit and discards output on retirement', async function(assert) {
  const records = { sent: [], writes: [], resizes: [], kills: 0, execs: [], terms: [] };
  const Pty = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.loadPtyClass(records);
  const pty = new Pty();
  const sender = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 1);
  const nextTurn = require('node:timers/promises').setImmediate;
  pty.create({ sender }, ['cmd']);
  try {
    const term = records.terms[0];
    for(let i = 0; i < 200; i++) term._on_data('café\r\n');
    await nextTurn();
    assert.equal(records.sent.length, 1);
    assert.equal(Buffer.from(records.sent[0].payload.buffer, 'base64').toString('utf8'), 'café\r\n'.repeat(200));

    term._on_data('final');
    term._on_exit({ exitCode: 0 });
    await nextTurn();
    assert.deepEqual(records.sent.map(entry => entry.payload.type), ['data', 'data', 'exit']);
    assert.equal(Buffer.from(records.sent[1].payload.buffer, 'base64').toString('utf8'), 'final');

    const id = pty.create({ sender }, ['cmd']);
    records.terms[1]._on_data('retired');
    pty.kill({ sender }, { id });
    await nextTurn();
    assert.equal(records.sent.length, 3);
  } finally {
    pty.killAll();
  }
}, { tags: ['unit', 'backend', 'pty'] });

tests.add('failed PTY listener setup closes the shell and removes earlier subscriptions', function(assert) {
  const records = { sent: [], writes: [], resizes: [], kills: 0, execs: [], terms: [], fail_exit_listener: true };
  const Pty = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.loadPtyClass(records);
  const pty = new Pty();
  const sender = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 1);
  assert.equal(pty.create({ sender }, ['cmd']), false);
  assert.deepEqual(pty.listSessions(), []);
  assert.deepEqual(sender.eventNames(), []);
  assert.deepEqual(records.terms[0].released, ['data']);
  assert.equal(records.kills, 1);
});

tests.add('PTY startup retires a shell returned after its renderer navigates', function(assert) {
  const records = { sent: [], writes: [], resizes: [], kills: 0, execs: [], terms: [] };
  const Pty = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.loadPtyClass(records);
  const pty = new Pty();
  const sender = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 1);
  records.before_spawn_returns = () => sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.equal(pty.create({ sender }, ['cmd']), false);
  assert.deepEqual(pty.listSessions(), []);
  assert.deepEqual(sender.eventNames(), []);
  assert.equal(records.kills, 1);
  assert.equal(records.terms[0]._on_data, null);
});

tests.add('PTY releases a late subscription and handles renderer destruction during delivery', async function(assert) {
  const records = { sent: [], writes: [], resizes: [], kills: 0, execs: [], terms: [] };
  const Pty = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.loadPtyClass(records);
  const pty = new Pty();
  const sender = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 1);
  records.before_data_listener_returns = () => sender.emit('render-process-gone');
  assert.equal(pty.create({ sender }, ['cmd']), false);
  assert.deepEqual(records.terms[0].released, ['data']);
  assert.equal(records.terms[0]._on_exit, null);
  assert.equal(records.kills, 1);
  assert.deepEqual(sender.eventNames(), []);

  delete records.before_data_listener_returns;
  let destroyed = false;
  sender.isDestroyed = () => destroyed;
  sender.send = () => {
    destroyed = true;
    throw Error('Object has been destroyed');
  };
  assert.equal(pty.create({ sender }, ['cmd']), 2);
  records.terms[1]._on_data('last output');
  await require('node:timers/promises').setImmediate();
  assert.equal(records.kills, 2);
  assert.deepEqual(pty.listSessions(), []);
  assert.deepEqual(sender.eventNames(), []);

  destroyed = false;
  assert.equal(pty.create({ sender }, ['cmd']), 3);
  records.terms[2]._on_exit({ exitCode: 0 });
  assert.equal(records.kills, 2);
  assert.deepEqual(pty.listSessions(), []);
  assert.deepEqual(sender.eventNames(), []);
});

tests.add('killAll terminates all tracked sessions without recycling session IDs', function(assert) {
  var records = { sent: [], writes: [], resizes: [], kills: 0, execs: [], terms: [] };
  var PRDC_JSLAB_PTY = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.loadPtyClass(records);
  var pty = new PRDC_JSLAB_PTY();
  var sender = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 8);

  pty.create({ sender: sender }, ['a', [], {}]);
  pty.create({ sender: sender }, ['b', [], {}]);
  var killed = pty.killAll();
  assert.equal(killed, 2);
  assert.equal(pty.listSessions().length, 0);
  assert.equal(records.execs.length, process.platform === 'win32' ? 2 : 0);
  assert.equal(pty.create({ sender }, ['c', [], {}]), 3);
}, { tags: ['unit', 'backend', 'pty'] });

tests.add('retired PTYs detach owner listeners and ignore callbacks after replacement', function(assert) {
  const records = { sent: [], writes: [], resizes: [], kills: 0, execs: [], terms: [] };
  const Pty = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.loadPtyClass(records);
  const pty = new Pty();
  const old_owner = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 8);
  const next_owner = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 9);
  pty.create({ sender: old_owner }, ['cmd']);
  const [retired] = records.terms;
  pty.killAll();
  const id = pty.create({ sender: next_owner }, ['cmd']);
  retired._on_data('stale');
  retired._on_exit({ exitCode: 1 });
  old_owner.emit('destroyed');
  assert.deepEqual(pty.listSessions(), [{ id, pid: 111 }]);
  assert.deepEqual(records.sent, []);
  assert.deepEqual(retired.released, ['data', 'exit']);
  assert.deepEqual(old_owner.eventNames(), []);

  next_owner.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
  next_owner.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
  assert.equal(pty.listSessions().length, 1);
  next_owner.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.equal(pty.listSessions().length, 0);
  assert.deepEqual(next_owner.eventNames(), []);
});

tests.add('PTY requests are routed only to the live calling renderer’s session', function(assert) {
  const records = { sent: [], writes: [], resizes: [], kills: 0, execs: [], terms: [] };
  const Pty = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.loadPtyClass(records);
  const pty = new Pty();
  const sender = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 8);
  const other = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 9);
  const id = pty.create({ sender }, ['cmd']);
  const buffer = Buffer.from('test').toString('base64');
  assert.equal(pty.write({ sender: other }, { id, buffer }), false);
  assert.equal(pty.resize({ sender: other }, { id, cols: 80, rows: 24 }), false);
  assert.equal(pty.kill({ sender: other }, { id }), false);
  assert.deepEqual(pty.listSessions({ sender: other }), []);
  assert.equal(pty.killAll({ sender: other }), 0);
  assert.equal(pty.dispatch({ sender }, { action: '_dispose', data: { id } }), false);
  assert.equal(pty.dispatch({ sender }, { action: 'write', data: null }), false);
  assert.equal(pty.dispatch({ sender }, { action: 'write', data: { id, buffer } }), true);
  sender.isCrashed = () => true;
  assert.equal(pty.dispatch({ sender }, { action: 'write', data: { id, buffer } }), false);
  assert.deepEqual(records.writes, ['test']);
  assert.equal(records.kills, 0);
});

tests.add('PTY exit and renderer crash release shell ownership', function(assert) {
  const records = { sent: [], writes: [], resizes: [], kills: 0, execs: [], terms: [] };
  const Pty = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.loadPtyClass(records);
  const pty = new Pty();
  const sender = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 8);
  pty.create({ sender }, ['cmd']);
  records.terms[0]._on_exit({ exitCode: 0 });
  assert.equal(records.sent[0].payload.type, 'exit');
  assert.deepEqual(records.terms[0].released, ['data', 'exit']);
  assert.deepEqual(sender.eventNames(), []);
  pty.create({ sender }, ['cmd']);
  sender.isCrashed = () => true;
  records.terms[1]._on_data('late output');
  assert.equal(records.sent.length, 1);
  sender.emit('render-process-gone');
  assert.equal(records.kills, 1);
  assert.equal(pty.listSessions().length, 0);
  assert.deepEqual(sender.eventNames(), []);
});

tests.add('Windows PTY tree cleanup uses the shell PID published after startup', function(assert) {
  if(process.platform !== 'win32') assert.skip('Windows ConPTY startup.');
  const records = { sent: [], writes: [], resizes: [], kills: 0, execs: [], terms: [], initial_pid: 0 };
  const Pty = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.loadPtyClass(records);
  const pty = new Pty();
  const sender = PRDC_JSLAB_BACKEND_TESTS_PTY_TEST_HELPER.owner(records, 8);
  const early = pty.create({ sender }, ['cmd', [], { cols: 80 }]);
  assert.equal(pty.kill({ sender }, { id: early }), true);
  assert.equal(records.execs.length, 0);
  const ready = pty.create({ sender }, ['cmd', [], { cols: 80 }]);
  records.terms[1].pid = 301;
  assert.deepEqual(pty.listSessions(), [{ id: ready, pid: 301 }]);
  assert.equal(pty.kill({ sender }, { id: ready }), true);
  assert.deepEqual(records.execs, [['taskkill.exe', ['/PID', '301', '/T', '/F']]]);
  assert.deepEqual(records.spawn_options, { cols: 80, useConptyDll: true });
  assert.equal(records.kills, 2);
});

exports.MODULE_TESTS = tests;
