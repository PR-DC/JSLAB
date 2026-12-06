/**
 * @file Reusable animation UI interaction and asynchronous rendering tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const command = PRDC_JSLAB_GUI_TESTER;
  const slider = '.ui-animation-slider';
  const playback = '.ui-animation-play';
  const options = { tags: ['gui', 'animation-control-migration'], timeout_ms: 45000 };

  /** Sets up the real generated-window UI through the Command Window. */
  async function withAnimationWindow(assert, action) {
    const title = 'JSLAB animation controls test';
    const wid = await command.runWorkspaceTest({
      name: 'open a real window for animation controls',
      return_value: true,
      fun: async function(assert, title) {
        const wid = openWindow('blank.html');
        try {
          const win = getWindow(wid);
          await win.ready;
          win.dom.title = title;
          await win.setTitle(title);
          win.addUI();
          return wid;
        } catch(error) {
          await closeWindow(wid);
          throw error;
        }
      }
    }, assert, title);
    try {
      await command.withManagedWindow(wid, title, async surface => {
        await surface.waitFor(() => typeof globalThis.ui?.animation === 'function', 'the real animation UI is installed');
        await action(surface);
      });
    } finally {
      await command.runWorkspaceTest({
        name: 'close the animation window',
        fun: async function(assert, wid) { await closeWindow(wid); }
      }, assert, wid);
    }
  }

  tests.add('Animation controls seek, pause, select speed and loop in a live window', async function(assert) {
    await withAnimationWindow(assert, async surface => {
      await surface.evaluate(() => {
        const frames = [];
        const controls = ui.animation({
          time: [1, 1.5, 2.5, 4],
          formatTime: time => 't=' + time,
          onFrame: index => frames.push(index)
        });
        globalThis.gui_animation = { controls, frames };
      });
      await surface.click(slider);
      await surface.press('Home');
      await surface.press('ArrowRight');
      assert.equal(await surface.evaluate(() => document.querySelector('.ui-animation-time').textContent), 't=1.5');
      await surface.selectOption('.ui-animation-speed', '0.5');
      await surface.click(playback);
      await surface.waitFor(() => gui_animation.controls.playing, 'playback starts at the selected point');
      await surface.click(playback);
      const stopped = await surface.evaluate(async () => {
        const { controls, frames } = gui_animation;
        const before = frames.length;
        await new Promise(resolve => setTimeout(resolve, 300));
        return !controls.playing && controls.speed === 0.5 && frames.length === before;
      });
      assert.equal(stopped, true);
      await surface.selectOption('.ui-animation-speed', '2');
      await surface.click(playback);
      await surface.waitFor(() => gui_animation.controls.index === 3 && !gui_animation.controls.playing,
        'playback advances to its last sample and stops');
      assert.equal(await surface.evaluate(() => document.querySelector('.ui-animation-time').textContent), 't=4');
      await surface.evaluate(() => { gui_animation.controls.setLoop(true); });
      await surface.click(playback);
      await surface.waitFor(() => gui_animation.controls.index >= 2 && gui_animation.controls.playing,
        'the repeating animation advances from the start');
      await surface.waitFor(() => gui_animation.controls.index === 0 && gui_animation.controls.playing,
        'the animation crosses the loop boundary without stopping');
      await surface.click(playback);
      await surface.evaluate(() => { gui_animation.controls.dispose(); });
      await surface.waitVisible('.ui-animation', false);
    });
  }, options);

  tests.add('Animation keeps the latest slider seek while rendering and ignores errors after disposal', async function(assert) {
    await withAnimationWindow(assert, async surface => {
      await surface.evaluate(() => {
        const state = globalThis.gui_animation = { frames: [], errors: [] };
        state.controls = ui.animation({
          time: [0, 0.5, 1, 2],
          onFrame(index, _time, owner) {
            state.frames.push(index);
            if(index === 0) {
              owner.seek(1).seek(2);
              return new Promise(resolve => { state.finish = resolve; });
            }
            if(index === 3) return new Promise((_resolve, reject) => { state.reject = reject; });
          },
          onError: error => state.errors.push(error.message)
        });
      });
      assert.equal(await surface.evaluate(() => gui_animation.controls.index), 2);
      await surface.click(slider);
      await surface.press('Home');
      await surface.press('ArrowRight');
      await surface.press('End');
      assert.deepEqual(await surface.evaluate(() => gui_animation.frames), [0]);
      await surface.evaluate(() => gui_animation.finish());
      await surface.waitFor(() => gui_animation.frames.at(-1) === 3, 'the latest seek renders after the slow frame');
      assert.deepEqual(await surface.evaluate(() => gui_animation.frames), [0, 3]);
      await surface.press('Home');
      const result = await surface.evaluate(async () => {
        const { controls, reject, frames, errors } = gui_animation;
        controls.dispose();
        reject(Error('Animation test frame settled after disposal'));
        await new Promise(resolve => requestAnimationFrame(resolve));
        return { frames, errors, playing: controls.playing };
      });
      assert.deepEqual(result, { frames: [0, 3], errors: [], playing: false });
      await surface.waitVisible('.ui-animation', false);
    });
  }, options);

  tests.add('A live animation pauses on a formatter failure and recovers when the user seeks back', async function(assert) {
    await withAnimationWindow(assert, async surface => {
      const invalid = await surface.evaluate(() => {
        const failures = [];
        for(const options of [{ time: [1, 0] }, { time: [0, 1], speed: 0 }]) {
          try { ui.animation(options); }
          catch(error) { failures.push(error.name); }
        }
        return failures;
      });
      assert.deepEqual(invalid, ['TypeError', 'TypeError']);
      await surface.evaluate(() => {
        const state = globalThis.gui_animation = { frames: [], errors: [] };
        state.controls = ui.animation({
          time: [0, 5, 10],
          play: true,
          formatTime(time) {
            if(time !== 0) throw Error('Animation label failed');
            return String(time);
          },
          onFrame: index => state.frames.push(index),
          onError: error => state.errors.push(error.message)
        });
      });
      await surface.click(slider);
      await surface.waitFor(() => gui_animation.errors.length === 1 && !gui_animation.controls.playing,
        'the formatter failure pauses the real control');
      assert.deepEqual(await surface.evaluate(() => gui_animation.frames), [0]);
      await surface.press('Home');
      assert.deepEqual(await surface.evaluate(() => gui_animation.frames), [0, 0]);
      const disposed = await surface.evaluate(async () => {
        gui_animation.controls.dispose();
        const errors = [];
        const controls = ui.animation({
          time: [0, 1],
          onFrame(_index, _time, owner) {
            owner.dispose();
            return Promise.reject(Error('Animation frame settled after disposing itself'));
          },
          onError: error => errors.push(error.message)
        });
        await new Promise(requestAnimationFrame);
        return { errors, playing: controls.playing };
      });
      assert.deepEqual(disposed, { errors: [], playing: false });
      await surface.waitVisible('.ui-animation', false);
    });
  }, options);

  tests.add('An animation interval above the browser timer limit does not accelerate playback', async function(assert) {
    await withAnimationWindow(assert, async surface => {
      const result = await surface.evaluate(async () => {
        const delays = [];
        const createTimer = (tick, delay) => {
          delays.push(delay);
          let id;
          return {
            start() { id = setInterval(tick, delay); return true; },
            stop() { clearInterval(id); id = undefined; },
            isRunning() { return id !== undefined; }
          };
        };
        const options = { time: [0, 0.01], interval_ms: 0x80000000 };
        const native = ui.animation(options);
        const supplied = ui.animation({ ...options, interval_ms: Infinity, createTimer });
        try {
          native.play();
          supplied.play();
          await new Promise(resolve => setTimeout(resolve, 120));
          return { delays, frames: [native.index, supplied.index], playing: [native.playing, supplied.playing] };
        } finally {
          native.dispose();
          supplied.dispose();
        }
      });
      assert.deepEqual(result, { delays: [0x7fffffff], frames: [0, 0], playing: [true, true] });
    });
  }, options);

  tests.add('Interrupting the workspace pauses figure playback and keeps the figure available', async function(assert) {
    const { main } = gui_test_app;
    const fid = 713;
    try {
      const figureWindow = await command.runWorkspaceTest({
        name: 'open a real figure with workspace-backed playback',
        return_value: true,
        fun: async function(assert, fid) {
          figure(fid);
          await plot({ x: [0, 1], y: [1, 2] }).ready;
          const controls = await jsl.inter.gui.animationControls(fid, { time: [0, 1, 30], formatTime: String });
          const owner = jsl.inter.figures.getFigure(fid);
          const range = owner.dom.querySelector('.ui-animation-slider');
          const state = globalThis.gui_animation_interrupt = { controls, userInputs: 0, browserInputs: 0 };
          onSliderInput(range, () => state.userInputs++);
          if(jsl.inter.execution.remote_ui) range.addEventListener('input', () => state.browserInputs++);
          return { wid: owner.wid, title: owner.dom.title };
        }
      }, assert, fid);
      await command.withManagedWindow(figureWindow.wid, figureWindow.title, async surface => {
        const waitForBrowserListeners = async (total, components) => {
          if(globalThis.gui_desktop) return;
          await surface.waitFor((slider, total, components) => {
            const entries = [...parent.jslab_web.worker_debugger.remote.listeners].filter(entry => {
              const target = entry.target.deref();
              return target?.ownerDocument === document && target.matches(slider);
            });
            return entries.length === total && entries.filter(entry => entry.component).length === components;
          }, 'the browser retains the expected animation slider listeners', 5000, slider, total, components);
        };
        await surface.evaluate(slider => {
          const input = document.querySelector(slider);
          input.addEventListener('input', () => input.dataset.nativeInput = String(Number(input.dataset.nativeInput || 0) + 1));
        }, slider);
        await surface.click(slider);
        await surface.press('End');
        await surface.press('Home');
        const before = await command.runWorkspaceTest({
          name: 'observe user and browser listeners before stopping playback',
          return_value: true,
          fun: async function(assert) {
            const state = gui_animation_interrupt;
            await assert.waitFor(() => state.userInputs > 0, 'the workspace slider listener receives input');
            if(jsl.inter.execution.remote_ui) {
              await assert.waitFor(() => state.browserInputs > 0, 'the browser bridge delivers the raw listener');
            }
            return [state.userInputs, state.browserInputs];
          }
        }, assert);
        await waitForBrowserListeners(4, 3);
        await surface.click(playback);
        await surface.waitFor(playback => document.querySelector(playback).textContent === '\u275a\u275a',
          'figure playback is running', 5000, playback);
        const started = 'gui-animation-interrupt-running';
        await command.submitCommand(main, 'disp(' + JSON.stringify(started) + '); while(true) {}');
        await main.waitFor(started => win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
          .some(row => row.textContent.includes(started)), 'the workspace command is active', 10000, started);
        await main.evaluate(() => win_main.command_window.code_input.focus());
        await main.press('c', 2);
        await main.waitFor(() => !win_main.evaluating, 'the workspace stops after Ctrl+C');
        await surface.waitFor(playback => document.querySelector(playback).textContent === '\u25b6',
          'the workspace timer cleanup returns the button to Play', 5000, playback);
        await waitForBrowserListeners(1, 1);
        const nativeInputs = await surface.evaluate(slider => Number(document.querySelector(slider).dataset.nativeInput), slider);
        await surface.click(slider);
        await surface.press('End');
        await surface.waitFor((slider, nativeInputs) => Number(document.querySelector(slider).dataset.nativeInput) > nativeInputs &&
            document.querySelector('.ui-animation-time').textContent === '30',
          'the native listener and component seek still work after interruption', 5000, slider, nativeInputs);
        await command.runWorkspaceTest({
          name: 'verify workspace listeners retired and dispose the remaining animation controls',
          fun: function(assert, before) {
            const { controls, userInputs, browserInputs } = gui_animation_interrupt;
            assert.deepEqual([userInputs, browserInputs], before);
            assert.equal(controls.index, 2);
            controls.dispose();
          }
        }, assert, before);
        await surface.waitVisible('.ui-animation', false);
        await waitForBrowserListeners(0, 0);
      });
    } finally {
      if(await main.evaluate(() => win_main.evaluating)) {
        await main.evaluate(() => win_main.command_window.code_input.focus());
        await main.press('c', 2);
      }
      await command.runCommand(main, 'delete globalThis.gui_animation_interrupt;\n' +
        'if(jsl.inter.figures.getFigure(' + fid + ')) await jsl.inter.figures.closeFigure(' + fid + ');',
        'gui-animation-interrupt-figure-closed');
    }
  }, { ...options, tags: [...options.tags, 'animation-interrupt-migration'] });
}
