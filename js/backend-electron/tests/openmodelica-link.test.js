/**
 * @file JSLAB OpenModelica link tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for om link test fixtures.
 */
class PRDC_JSLAB_ELECTRON_TESTS_OPENMODELICA_LINK_HELPER {

  /**
   * Loads om link class.
   * @param {Object} [records] Lifecycle test fixtures.
   * @returns {*}
   */
  static loadOmLinkClass(records = {}) {
    var source = fs.readFileSync(path.join(__dirname, '..', 'openmodelica-link.js'), 'utf8');
    var context = {
      module: { exports: {} },
      exports: null,
      process, AbortController,
      require: function(module_path) {
        if(module_path === 'zeromq') {
          return records.zmq || {};
        }
        if(module_path === 'fs') {
          return records.fs || require('fs');
        }
        if(module_path === 'path') {
          return require('path');
        }
        if(module_path === 'os') {
          return require('os');
        }
        if(module_path === 'node:timers/promises' || module_path === 'node:crypto') {
          return require(module_path);
        }
        if(module_path === 'child_process') {
          return { exec: function() {}, execSync: function() {} };
        }
        if(module_path === 'fast-xml-parser') {
          return {
            XMLParser:

/**
 * Class for anonymous fixture.
 */
class {

  /**
   * Parses.
   * @returns {Object}
   */
  parse() {
    return {};
  }
}
          };
        }
        throw new Error('Unexpected require path: ' + module_path);
      }
    };
    context.exports = context.module.exports;
    context.global = context;
    context.globalThis = context;
    vm.runInNewContext(source, context, { filename: 'openmodelica-link.js' });
    return context.module.exports.PRDC_JSLAB_OPENMODELICA_LINK;
  }

  /**
   * Creates om link harness.
   * @returns {Object}
   */
  static createOmLinkHarness() {
    var PRDC_JSLAB_OPENMODELICA_LINK = PRDC_JSLAB_ELECTRON_TESTS_OPENMODELICA_LINK_HELPER.loadOmLinkClass();
    var errors = [];
    var jsl = {
      inter: {
        env: {
          error: function(message) {
            errors.push(message);
          }
        },
        lang: {
          string: function(id) {
            return 'LANG_' + id;
          }
        }
      }
    };

    var om = new PRDC_JSLAB_OPENMODELICA_LINK(jsl);
    om.parameter_list = { a: '1', b: '2' };
    om.simulation_options = { startTime: '0', stopTime: '1' };
    om.linear_options = { startTime: '0', stopTime: '1' };
    om.input_list = { u: '0' };
    om.override_variables = {};
    om.sim_opt_override = {};
    om.mapped_names = {};
    om.continuous_list = {};
    om.output_list = {};
    return { om, errors };
  }
}


const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { PRDC_JSLAB_TESTS } = require("../../other-shared/tester");
var tests = new PRDC_JSLAB_TESTS();


tests.add('OpenModelica stops the exact child and clears its connection and port file', async function(assert) {
  const { EventEmitter } = require('node:events');
  const processes = [];
  const cleanup = new Set();
  let published, finishSend, released = 0, stopped = 0, receives = 0;
  const missing = Object.assign(Error('Port file missing'), { code: 'ENOENT' });
  const files = { readFileSync: () => published, unlinkSync: () => { published = ''; released++; } };
  const requests = { Request:

    /**
     * Models the request socket owned by the compiler session.
     */
    class {

      /**
       * Records the endpoint read from the port file.
       * @param {string} endpoint Server address.
       * @returns {void}
       */
      connect(endpoint) { this.endpoint = endpoint; }

      /**
       * Holds a send while the owning session closes.
       * @returns {Promise<void>} Test-controlled send.
       */
      send() { return new Promise(resolve => { finishSend = resolve; }); }

      /**
       * Records an attempted receive after a send.
       * @returns {Array<Buffer>} Mock reply frames.
       */
      receive() { receives++; return [Buffer.from('stale')]; }

      /**
       * Records the socket release.
       * @returns {void}
       */
      close() { released++; }
    }
  };
  const Link = PRDC_JSLAB_ELECTRON_TESTS_OPENMODELICA_LINK_HELPER.loadOmLinkClass({ fs: files, zmq: requests });
  const link = new Link({
    addForCleanup(_owner, callback) {
      cleanup.add(callback);
      return () => cleanup.delete(callback);
    },
    inter: { env: {
      spawn(exe, args) {
        const child = Object.assign(new EventEmitter(), { pid: 230, exitCode: null });
        processes.push({ exe, args, child });
        return child;
      },
      async _stopOwnedSubprocess(child) {
        assert.equal(child, processes.at(-1).child);
        stopped++;
        child.exitCode = 0;
        child.emit('exit', 0);
      }
    } }
  });
  published = 'tcp://127.0.0.1:12345\n';
  await link.start('compiler with spaces');
  assert.equal(processes[0].exe, 'compiler with spaces');
  assert.equal(link.pid, 230);
  assert.equal(link.requester.endpoint, 'tcp://127.0.0.1:12345');
  const pending = assert.rejects(link.sendExpression('getVersion()'), /session closed/);
  await Promise.all([link.close(), link.close()]);
  finishSend();
  await pending;
  assert.equal(receives, 0);
  assert.equal(cleanup.size, 0);
  assert.equal(stopped, 1);
  assert.equal(released, 2);
  assert.equal(link.active, false);

  files.readFileSync = () => { throw missing; };
  link._startup_timeout = 5;
  await assert.rejects(link.start('no port file'), /startup timed out/);
  assert.equal(stopped, 2);
  assert.equal(cleanup.size, 0);

  link._startup_timeout = 1000;
  const starting = link.start('closing compiler');
  const aborted = assert.rejects(starting, /session closed/);
  await link.close();
  await aborted;
  assert.equal(stopped, 3);
  assert.equal(link.active, false);

  const failed_start = link.start('missing compiler');
  const failed = assert.rejects(failed_start, /could not start compiler/);
  processes.at(-1).child.emit('error', Error('could not start compiler'));
  await failed;
  assert.equal(stopped, 4);
  assert.equal(cleanup.size, 0);
});

tests.add('OpenModelica orders native exchanges, limits the backlog, and rejects it on close', async function(assert) {
  const { EventEmitter } = require('node:events');
  const { randomUUID } = require('node:crypto');
  const zmq = require('zeromq');
  const address = 'inproc://jslab-omc-test-' + randomUUID();
  const server = new zmq.Reply({ linger: 0, receiveTimeout: 1000, sendTimeout: 1000 });
  const Link = PRDC_JSLAB_ELECTRON_TESTS_OPENMODELICA_LINK_HELPER.loadOmLinkClass({ zmq,
    fs: { readFileSync: () => address, unlinkSync: () => {} } });
  const link = new Link({
    addForCleanup: () => () => {},
    inter: { env: { spawn: () => new EventEmitter(), _stopOwnedSubprocess: async () => {} } }
  });
  try {
    await server.bind(address);
    await link.start('compiler fixture');
    const first = link.sendExpression('first');
    const second = link.sendExpression('second');
    const third = link.sendExpression('third');
    const replies = Promise.allSettled([first, second, third]);
    assert.equal((await server.receive())[0].toString(), 'first');
    await server.send('one');
    assert.equal((await server.receive())[0].toString(), 'second');
    await server.send('two');
    assert.equal((await server.receive())[0].toString(), 'third');
    await server.send('fail()');
    assert.equal((await server.receive())[0].toString(), 'getErrorString()');
    await server.send('three');
    assert.deepEqual(await replies, ['one', 'two', 'three'].map(value => ({ status: 'fulfilled', value })));

    const active = assert.rejects(link.sendExpression('active'), /session closed/);
    assert.equal((await server.receive())[0].toString(), 'active');
    const queued = Array.from({ length: 31 }, (_, index) =>
      assert.rejects(link.sendExpression('queued ' + index), /session closed/));
    const excess = link.sendExpression('excess').then(() => '', error => error.message);
    const before_close = await Promise.race([excess, new Promise(resolve => setImmediate(() => resolve('pending')))]);
    await Promise.all([link.close(), active, ...queued, excess]);
    assert.equal(before_close, 'OpenModelica request queue is full.');
  } finally {
    server.close();
    await link.close();
  }
}, { tags: ['unit', 'om-link'] });

tests.add('OpenModelica removes temporary build directories when their session closes', async function(assert) {
  const os = require('node:os');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jslab-omc-test-'));
  const { EventEmitter } = require('node:events');
  const test_fs = {
    ...fs,
    readFileSync: () => 'inproc://' + path.basename(root),
    unlinkSync: () => {},
    mkdtempSync: prefix => fs.mkdtempSync(path.join(root, path.basename(prefix)))
  };
  const Link = PRDC_JSLAB_ELECTRON_TESTS_OPENMODELICA_LINK_HELPER.loadOmLinkClass({ fs: test_fs, zmq: require('zeromq') });
  const link = new Link({
    addForCleanup: () => () => {},
    inter: { env: {
      spawn: () => new EventEmitter(),
      _stopOwnedSubprocess: async () => assert.equal(fs.readdirSync(root).length, 2)
    } }
  });
  try {
    await link.start('compiler fixture');
    link.sendExpression = async () => 'true';
    link.BuildModelicaModel = async () => {
      fs.writeFileSync(path.join(link.getWorkDirectory(), 'result.mat'), 'fixture');
    };
    await link.ModelicaSystem('first.mo', 'first');
    link.BuildModelicaModel = async () => { throw Error('compiler fixture failed'); };
    await assert.rejects(link.ModelicaSystem('second.mo', 'second'), /compiler fixture failed/);
    assert.equal(fs.readdirSync(root).length, 2);
    await link.close();
    assert.deepEqual(fs.readdirSync(root), []);
    assert.equal(link.getWorkDirectory(), '');
  } finally {
    try {
      await link.close();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
}, { tags: ['unit', 'om-link'] });

tests.add('createValidNames maps unsafe identifiers into categorized lists', function(assert) {
  var harness = PRDC_JSLAB_ELECTRON_TESTS_OPENMODELICA_LINK_HELPER.createOmLinkHarness();
  harness.om.createValidNames('speed.rad/s', '12', 'continuous');
  harness.om.createValidNames('mass.value', '5', 'parameter');

  assert.equal(harness.om.mapped_names.speed_rad_s, 'speed.rad/s');
  assert.equal(harness.om.continuous_list.speed_rad_s, '12');
  assert.equal(harness.om.parameter_list.mass_value, '5');
}, { tags: ['unit', 'om-link'] });

tests.add('parseExpression handles lists, nested lists, records and fail case', function(assert) {
  var harness = PRDC_JSLAB_ELECTRON_TESTS_OPENMODELICA_LINK_HELPER.createOmLinkHarness();
  harness.om.sendExpression = function() {
    return 'ERROR_TEXT';
  };

  assert.deepEqual(harness.om.parseExpression('{a,b,"c"}'), ['a', 'b', 'c']);
  assert.deepEqual(harness.om.parseExpression('{{1,2},{3,4}}'), [['1', '2'], ['3', '4']]);
  assert.deepEqual(
    harness.om.parseExpression('record R a=1, b="x" end R;'),
    { a: '1', b: 'x' }
  );
  assert.equal(harness.om.parseExpression('fail()'), 'ERROR_TEXT');
  assert.equal(harness.om.parseExpression('"single"'), 'single');
}, { tags: ['unit', 'om-link'] });

tests.add('getters and setters update options and report invalid keys', function(assert) {
  var harness = PRDC_JSLAB_ELECTRON_TESTS_OPENMODELICA_LINK_HELPER.createOmLinkHarness();

  harness.om.setParameters(['a=10', 'unknown=3']);
  assert.equal(harness.om.parameter_list.a, '10');
  assert.equal(harness.om.override_variables.a, '10');

  harness.om.setSimulationOptions(['startTime=5', 'badOpt=0']);
  assert.equal(harness.om.simulation_options.startTime, '5');
  assert.equal(harness.om.sim_opt_override.startTime, '5');

  harness.om.setLinearizationOptions('stopTime=4');
  assert.equal(harness.om.linear_options.stopTime, '4');

  harness.om.setInputs(['u=7', 'v=8']);
  assert.equal(harness.om.input_list.u, '7');
  assert.equal(harness.om.input_flag, true);

  var params = harness.om.getParameters(['a', 'b']);
  var sim_opt = harness.om.getSimulationOptions('startTime');
  var inputs = harness.om.getInputs('u');
  assert.deepEqual(params, { a: '10', b: '2' });
  assert.equal(sim_opt, '5');
  assert.equal(inputs, '7');

  assert.ok(harness.errors.length >= 3);
}, { tags: ['unit', 'om-link'] });

exports.MODULE_TESTS = tests;
