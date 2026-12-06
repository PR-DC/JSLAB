/**
 * @file JSLAB OpenModelica link tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

  tests.add('OpenModelica builds a real model and releases its compiler when workspace clear overlaps close', async function(assert) {
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name: 'Build a model with OpenModelica and clear the workspace during close',
      timeout_ms: 90000,
      fun: async function(assert, directory) {
        const link = jsl.context.om_link;
        const file = pathJoin(directory, 'GuiWorkspaceClose.mo');
        assert.equal(writeFile(file, 'model GuiWorkspaceClose\n parameter Real gain=2;\n parameter Real bias=1;\n' +
          ' input Real u(start=0);\n Real x(start=1, fixed=true);\n' +
          'equation\n der(x) = -gain*x + bias + u;\nend GuiWorkspaceClose;\n'), true);
        try {
          await link.start();
          const session = link._session;
          assert.ok(session.child.pid > 0 && session.child.exitCode === null);
          assert.equal(existFile(session.file), true);
          assert.equal(await link.ModelicaSystem(file, 'GuiWorkspaceClose'), true);
          const build = link.getWorkDirectory();
          assert.equal(existDirectory(build), true);
          assert.equal(existFile(link.xmlfile), true);

          assert.equal(Number(link.getParameters('gain')), 2);
          link.setParameters('gain = 3');
          link.setSimulationOptions(['startTime=1', 'stopTime=2']);
          link.setLinearizationOptions('stopTime=4');
          const parameters = link.getParameters(['gain', 'bias']);
          assert.equal(parameters.gain, '3');
          assert.equal(Number(parameters.bias), 1);
          assert.deepEqual(link.getSimulationOptions(['startTime', 'stopTime']), { startTime: '1', stopTime: '2' });
          assert.equal(link.getLinearizationOptions('stopTime'), '4');
          link.setInputs('u=7');
          assert.equal(link.getInputs('u'), '7');
          assert.notEqual(link.getContinuous('u'), undefined);
          link.createValidNames('speed.rad/s', '12', 'continuous');
          link.createValidNames('mass.value', '5', 'parameter');
          assert.equal(link.getContinuous('speed_rad_s'), '12');
          assert.equal(link.getParameters('mass_value'), '5');
          assert.equal(link.mapped_names.speed_rad_s, 'speed.rad/s');
          assert.equal(link.mapped_names.mass_value, 'mass.value');
          assert.throws(() => link.setParameters('missingParameter=4'), /@setParameters:.*missingParameter/);
          assert.throws(() => link.setSimulationOptions('missingOption=4'), /@setSimulationOptions:.*missingOption/);
          assert.throws(() => link.setInputs('missingInput=4'), /@setInputs:.*missingInput/);
          assert.deepEqual(await link.sendExpression('{{1,2},{3,4}}'), [['1', '2'], ['3', '4']]);
          assert.equal(await link.sendExpression('"gui-compiler-string"'), 'gui-compiler-string');
          assert.equal(await link.sendExpression('loadString("record GuiCompilerRecord Real a; String b; end GuiCompilerRecord;")'), 'true');
          const record = await link.sendExpression('GuiCompilerRecord(1,"x")');
          assert.equal(Number(record.a), 1);
          assert.equal(record.b, 'x');

          const requests = Array.from({ length: 32 }, (_, index) => link.sendExpression(`{${index},${index + 1}}`));
          const replies = Promise.all(requests);
          void replies.catch(() => {});
          await assert.rejects(link.sendExpression('getVersion()'), error => error.name === 'RangeError' && /queue is full/.test(error.message));
          assert.deepEqual(await replies, Array.from({ length: 32 }, (_, index) => [String(index), String(index + 1)]));

          await assert.rejects(() => link.ModelicaSystem(file, 'GuiCompilerMissingModel'), /GuiCompilerMissingModel/);
          const failedBuild = link.getWorkDirectory();
          assert.notEqual(failedBuild, build);
          assert.ok(existDirectory(failedBuild));
          const retirement = jsl._Promise.allSettled([link.sendExpression('getVersion()'), link.sendExpression('getVersion()')]);
          const closing = link.close();
          const alsoClosing = link.close();
          assert.ok(session.closing);
          jsl.clear();
          await jsl._Promise.all([closing, alsoClosing]);
          for(const result of await retirement) {
            assert.equal(result.status, 'rejected');
            assert.ok(/session closed/i.test(result.reason.message), result.reason.message);
          }
          assert.equal(session.controller.signal.aborted, true);
          assert.ok(session.child.exitCode !== null || session.child.signalCode !== null);
          assert.equal(existFile(session.file), false);
          assert.equal(existDirectory(build), false);
          assert.equal(existDirectory(failedBuild), false);
          assert.equal(link.getWorkDirectory(), '');
          assert.equal(link.active, false);
          assert.equal(link._session, undefined);
          assert.equal(jsl.cleanup_registry.some(entry => entry.obj === session), false);

          const normalTimeout = link._startup_timeout;
          async function checkRetiredStartup(starting, rejected) {
            const owner = link._session;
            assert.ok(owner.child);
            await assert.rejects(starting, rejected);
            assert.equal(link._session, undefined);
            assert.equal(link.active, false);
            assert.equal(existFile(owner.file), false);
            assert.ok(!jsl.listSubprocesses().includes(owner.child.pid));
            assert.ok(!jsl.cleanup_registry.some(entry => entry.obj === owner));
          }
          try {
            link._startup_timeout = 0;
            const expired = link.start();
            assert.ok(link._session.child.pid > 0, 'the native compiler process was launched before the deadline');
            await checkRetiredStartup(expired, /startup timed out/);
            link._startup_timeout = normalTimeout;
            const starting = link.start();
            const cancelled = checkRetiredStartup(starting, /session closed/i);
            await link.close();
            await cancelled;
            await checkRetiredStartup(link.start(pathJoin(directory, 'gui-missing-compiler.exe')), /ENOENT/);
          } finally {
            link._startup_timeout = normalTimeout;
          }
        } finally {
          await link.close();
        }
      }
    }, assert);
  }, { tags: ['gui', 'openmodelica-link'], gui_requires: ['native-openmodelica'], timeout_ms: 95000 });
}
