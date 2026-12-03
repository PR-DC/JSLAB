/**
 * @file System Terminal window controller interaction tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { guiTest } = require('../../dev/component-test-utils');
var tests = new PRDC_JSLAB_TESTS();
if(!globalThis.__JSLAB_GUI_COMPONENT__) {
  exports.MODULE_TESTS = tests;
  return;
}

guiTest(tests, 'terminal', 'System Terminal starts its shell lazily and routes named-window writes',
  [], async function(assert, fixture, controller) {
    try {
      assert.equal(controller.pty_id, null);
      assert.ok(fixture.query('.xterm'));
      fixture.setSyncResult('pty', 42);
      fixture.emit('TerminalWindow', 'set-name', 'Build terminal');
      assert.equal(fixture.document.title, 'Build terminal');
      fixture.emit('TerminalWindow', 'write', 'echo JSLAB\r');
      assert.equal(controller.pty_id, 42);
      var requests = fixture.calls.filter(call => call[0] == 'sync-message' && call[1] == 'pty');
      assert.equal(requests.filter(call => call[2].action == 'create').length, 1);
      var write = requests.find(call => call[2].action == 'write')[2].data;
      assert.equal(write.id, 42);
      assert.equal(Buffer.from(write.buffer, 'base64').toString(), 'echo JSLAB\r');
      fixture.emit('TerminalWindow', 'focus');
      await fixture.tick();
      assert.equal(fixture.calls.filter(call => call[1] == 'pty' && call[2].action == 'create').length, 1);
    } finally {
      controller._dispose();
    }
  });

guiTest(tests, 'terminal', 'System Terminal reports failed startup and retries without writing to an invalid PTY',
  [], function(assert, fixture, controller) {
    fixture.setSyncResult('pty', false);
    try {
      assert.equal(controller.writeShell('echo not-started\r'), false);
      assert.equal(controller.pty_id, null);
      assert.equal(fixture.calls.some(call => call[0] === 'sync-message' && call[1] === 'pty' && call[2].action === 'write'), false);
      assert.deepEqual(fixture.calls.filter(call => call[0] === 'TerminalWindowEvent').map(call => call[1].type), ['exit']);
      fixture.setSyncResult('pty', 42);
      controller.writeShell('echo retry\r');
      assert.equal(controller.pty_id, 42);
      assert.deepEqual(fixture.calls.filter(call => call[0] === 'TerminalWindowEvent').map(call => call[1].type), ['exit', 'started']);
    } finally {
      controller._dispose();
    }
  });

guiTest(tests, 'terminal', 'System Terminal retires a shell returned after the window closes during startup',
  [], function(assert, fixture, controller) {
    controller.platform.createShell = () => {
      controller._dispose();
      return 42;
    };
    assert.equal(controller.startShell(), false);
    assert.equal(controller.pty_id, null);
    assert.equal(fixture.calls.some(call => call[0] === 'TerminalWindowEvent'), false);
    const requests = fixture.calls.filter(call => call[0] === 'sync-message' && call[1] === 'pty');
    assert.deepEqual(requests.map(call => [call[2].action, call[2].data.id]), [['kill', 42]]);
  });

guiTest(tests, 'terminal', 'System Terminal unload retires queued resizes and late PTY messages',
  [], async function(assert, fixture, controller) {
    fixture.setSyncResult('pty', 42);
    fixture.emit('TerminalWindow', 'focus');
    const terminal = controller.terminal;
    let disposals = 0;
    let writes = 0;
    let fits = 0;
    const dispose = terminal.dispose.bind(terminal);
    terminal.dispose = () => { disposals++; dispose(); };
    terminal.write = () => { writes++; };
    controller.fit_addon.fit = () => { fits++; };
    controller.fitTerminal();
    try {
      fixture.window.dispatchEvent(new fixture.window.Event('unload'));
      fixture.emit('pty', { id: 42, type: 'data', buffer: 'dGVzdA==' });
      fixture.emit('TerminalWindow', 'restart');
      fixture.window.dispatchEvent(new fixture.window.Event('resize'));
      await new Promise(resolve => setTimeout(resolve, 60));
      assert.equal(disposals, 1);
      assert.equal(writes, 0);
      assert.equal(fits, 0);
      assert.equal(controller.pty_id, null);
      assert.equal(fixture.calls.filter(call => call[1] === 'pty' && call[2].action === 'create').length, 1);
    } finally {
      clearTimeout(controller.resize_timer);
      if(!disposals) dispose();
    }
  });

exports.MODULE_TESTS = tests;
