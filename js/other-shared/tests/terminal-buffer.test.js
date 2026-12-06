/**
 * @file JSLAB shared terminal buffer tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../tester');
var tests = new PRDC_JSLAB_TESTS();

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  tests.add('Command Window keeps its scroll anchor and ignores frames from cleared output', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const gate = fixtures['console-frame-gate'];
    const panel = '#command-window';
    const clear = '#command-window-options .clear';
    const autoscroll = '#command-window-options .autoscroll';
    const following = () => main.evaluate(() => win_main.command_window.autoscroll);
    const original = await following();
    const viewport = () => main.evaluate(() => {
      const buffer = win_main.command_window.message_buffer;
      const container = buffer.scroll_container;
      return { start: buffer.render_window_start, end: buffer.render_window_end, top: container.scrollTop,
        bottom: container.scrollHeight - container.clientHeight, threshold: buffer.render_scroll_threshold };
    });
    try {
      await main.click(clear);
      if(!original) await main.click(autoscroll);
      const cap = await main.evaluate(() => win_main.command_window.message_buffer.getEffectiveDomLimit());
      await gate.hold('tail');
      await command.runCommand(main,
        'for(let i = 0; i < ' + (cap + 60) + '; i++) disp("GUI scroll row " + i);', 'gui-console-scroll-filled');
      await gate.waitForCount(1);
      assert.deepEqual(await gate.frames(), [{ kind: 'tail', cancelled: false, delivered: false }]);
      await gate.hold();
      await gate.deliver(0);
      await main.waitFor(panel => {
        const scroller = document.querySelector(panel);
        return scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1;
      }, 'the single tail scroll reaches the last row', 10000, panel);
      const tail = await viewport();
      assert.ok(tail.start > 0);
      await main.click(autoscroll);
      await main.waitFor(() => !win_main.command_window.message_buffer._pending_scroll_render,
        'the initial terminal scroll has settled');

      const beforeScroll = await viewport();
      const initialAnchors = await gate.anchors();
      assert.ok(beforeScroll.top > beforeScroll.threshold + 2, 'The tail viewport has room for a scroll outside the paging threshold.');
      await gate.hold('history');
      await main.scroll(panel, -Math.min(70, (beforeScroll.top - beforeScroll.threshold) / 2));
      await gate.waitForCount(2);
      assert.ok((await viewport()).top > beforeScroll.threshold);
      await gate.hold();
      await gate.deliver(1);
      assert.equal((await viewport()).start, beforeScroll.start);
      assert.deepEqual(await gate.anchors(), initialAnchors);

      await gate.watchRemoval();
      await gate.hold('history');
      await main.scroll(panel, -tail.bottom - 10);
      await gate.waitForCount(3);
      assert.ok((await viewport()).top <= beforeScroll.threshold);
      await gate.hold();
      await gate.deliver(2);
      const anchors = await gate.anchors();
      assert.equal(anchors.length, initialAnchors.length + 1);
      const anchor = anchors.at(-1);
      assert.ok((await viewport()).start < beforeScroll.start);
      assert.deepEqual(await gate.removals(), [true]);
      assert.approx(await main.evaluate(index => {
        const buffer = win_main.command_window.message_buffer;
        return buffer.getRenderedElementByIndex(index).offsetTop - buffer.scroll_container.scrollTop;
      }, anchor.index), anchor.offset, 1);

      await main.waitFor(() => !win_main.command_window.message_buffer._pending_scroll_render,
        'the history view has settled');
      await gate.hold('history');
      await main.scroll(panel, 35);
      await gate.waitForCount(4);
      await main.click(clear);
      assert.equal((await gate.frames())[3].cancelled, true);
      assert.deepEqual(await gate.removals(), [true, true]);
      await main.click(autoscroll);
      await gate.hold('tail');
      await command.runCommand(main, 'for(let i = 0; i < 80; i++) disp("GUI fresh output " + i);', 'gui-console-output-after-clear');
      await gate.waitForCount(5);
      await gate.deliver(3);
      assert.equal(await main.evaluate(() => Boolean(win_main.command_window.message_buffer._pending_autoscroll)), true);
      await main.click(autoscroll);
      const before = await viewport();
      await gate.hold();
      await gate.deliver(4);
      assert.equal((await viewport()).top, before.top);
      assert.ok(before.top < before.bottom);
      assert.equal(await main.evaluate(() => {
        const output = document.querySelector('#command-window-messages');
        return output.textContent.includes('GUI fresh output') && !output.textContent.includes('GUI scroll row');
      }), true);
    } finally {
      await gate.hold();
      await main.click(clear);
      if(await following() !== original) await main.click(autoscroll);
    }
  }, { tags: ['gui', 'terminal-buffer'], gui_overrides: ['console-frame-gate'], timeout_ms: 65000 });

  tests.add('Reloading the Command Window cancels its queued frames and detaches its scroll listener', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const gate = fixtures['console-frame-gate'];
    const command = PRDC_JSLAB_GUI_TESTER;
    const autoscroll = '#command-window-options .autoscroll';
    const following = () => main.evaluate(() => win_main.command_window.autoscroll);
    const original = await following();
    try {
      await main.click('#command-window-options .clear');
      if(!original) await main.click(autoscroll);
      await gate.hold('tail', 'history');
      await gate.watchUnload();
      await command.runCommand(main, 'for(let i = 0; i < 80; i++) disp("GUI unload row " + i);', 'gui-console-before-unload');
      await gate.waitForCount(1);
      await main.scroll('#command-window', 100);
      await gate.waitForCount(2);
      assert.deepEqual((await gate.frames()).map(frame => frame.kind).sort(), ['history', 'tail']);

      await main.send('Page.reload');
      assert.deepEqual(await gate.unloadReport(), {
        destroyed: true, scrollRemovals: 1, cancelled: ['history', 'tail'], pending: false,
        logCleared: true, addedNoRows: true, scrollStable: true
      });
      await main.waitFor(() => Boolean(globalThis.win_main?.command_window?.code_input),
        'the reloaded Command Window is ready');
      await command.runCommand(main, 'disp(42);', 'gui-console-after-unload');
    } finally {
      if(await following() !== original) await main.click(autoscroll);
    }
  }, { tags: ['gui', 'terminal-buffer'], gui_overrides: ['console-frame-gate'], timeout_ms: 55000 });
}

exports.MODULE_TESTS = tests;
