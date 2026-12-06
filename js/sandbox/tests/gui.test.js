/**
 * @file JSLAB GUI submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('value helpers convert escaped or numeric values for element inputs', function(assert) {
  const input = document.createElement('input');
  input.value = '42';
  assert.equal(getElValNum(input), 42);
  input.value = '<axis> & "label"';
  assert.equal(getElVal(input), '&lt;axis&gt; &amp; &quot;label&quot;');
  assert.ok(Number.isNaN(getElValNum(input)));
}, { tags: ['command-window', 'gui-input'] });

tests.add('single-element value helpers read the first matching selector', function(assert) {
  const form = document.createElement('div');
  form.id = 'jslab-gui-reading-fixture';
  form.innerHTML = '<input value="42"><input value="99">';
  document.body.appendChild(form);
  try {
    const selector = '#jslab-gui-reading-fixture input';
    assert.equal(getElVal(selector), '42');
    assert.equal(getElValNum(selector), 42);
    assert.equal(getElVal('#jslab-gui-reading-fixture .missing'), '');
    assert.equal(getElVal(''), '');
  } finally {
    form.remove();
  }
}, { tags: ['command-window', 'gui-input'] });

tests.add('input state helpers update, reset and validate values', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const input = win.dom.createElement('input');
    win.dom.body.appendChild(input);
    setInputValue(input, 10);
    assert.equal(input.value, '10');
    assert.equal(input.getAttribute('set-val'), '10');
    updateInputValue(input, 11);
    assert.equal(input.value, '11');
    input.value = '12';
    showInputChanged(input);
    assert.equal(input.classList.contains('changed'), true);
    resetInputValue(input);
    assert.equal(input.value, '11');
    input.value = 'abc';
    assert.equal(validateInputNumber(input)[1], false);
    assert.equal(win.dom.activeElement, input);
    assert.equal(input.classList.contains('error'), true);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-input'] });

tests.add('delegate helper triggers handler only for matching targets', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const form = win.dom.createElement('div');
    form.innerHTML = '<input><input class="match">';
    win.dom.body.appendChild(form);
    const delivered = [];
    jsl.inter.gui._delegate(form, 'input', '.match', () => true, function(event) {
      delivered.push([this.className, event.type]);
    });
    const InputEvent = win.context.Event;
    for(const input of form.querySelectorAll('input')) {
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    await assert.waitFor(() => delivered.length > 0, 'delegated input event');
    assert.deepEqual(delivered, [['match', 'input']]);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-input'] });

tests.add('input validators gate blur and Enter for direct and delegated listeners', async function(assert) {
  for(const delegated of [false, true]) {
    const input = document.createElement('input');
    input.id = 'jslab-gui-validator-' + delegated;
    input.value = 'invalid';
    document.body.appendChild(input);
    const previous_cleanup = new Set(jsl.cleanup_registry);
    const accepted = [], validations = [];
    const leave = delegated ? 'focusout' : 'blur';
    const NativeEvent = document.defaultView.Event;
    const KeyEvent = document.defaultView.KeyboardEvent;
    try {
      onInput(delegated ? '#' + input.id : input, function(event) {
        accepted.push([this.id, event.type]);
      }, function(node, event) {
        validations.push([node.id, event.type, typeof this.validateInputNumber === 'function']);
        return node.value === 'valid';
      });
      input.dispatchEvent(new NativeEvent(leave, { bubbles: delegated }));
      await assert.waitFor(() => validations.length > 0, 'invalid value reaches validator');
      assert.deepEqual(accepted, []);
      input.dispatchEvent(new KeyEvent('keyup', { key: 'Escape', bubbles: true }));
      input.value = 'valid';
      input.dispatchEvent(new KeyEvent('keyup', { key: 'Enter', bubbles: true }));
      await assert.waitFor(() => accepted.length > 0, 'Enter commits valid input');
      assert.deepEqual(validations, [[input.id, leave, true], [input.id, 'keyup', true]]);
      assert.deepEqual(accepted, [[input.id, 'keyup']]);
    } finally {
      for(const entry of jsl.cleanup_registry.filter(entry => !previous_cleanup.has(entry))) entry.fun();
      input.remove();
    }
  }
}, { tags: ['command-window', 'gui-input'] });

tests.add('Enter commits changed input values once in both change helpers', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const gui = jsl.inter.gui;
    const KeyEvent = win.context.KeyboardEvent;
    for(const method of ['onInputChange', 'onActiveInputChange']) {
      const input = win.dom.createElement('input');
      input.value = 'original';
      win.dom.body.appendChild(input);
      const commits = [];
      gui[method](input, event => { commits.push(event.key); });
      input.value = 'edited';
      for(const key of ['Escape', 'Enter', 'Enter']) {
        input.dispatchEvent(new KeyEvent('keyup', { key, bubbles: true }));
      }
      await assert.waitFor(() => commits.length > 0, method + ' commits the first edit');
      assert.equal(input.getAttribute('last-val'), 'edited');
      input.value = 'second edit';
      input.dispatchEvent(new KeyEvent('keyup', { key: 'Enter', bubbles: true }));
      await assert.waitFor(() => commits.length >= 2 && input.getAttribute('last-val') === 'second edit',
        method + ' commits both edits');
      assert.deepEqual(commits, ['Enter', 'Enter']);
    }
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-input'] });

tests.add('input change validation preserves literal text and programmatic baselines', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const NativeEvent = win.context.Event;
    const original = '<axis> & "label"';
    for(const contenteditable of [false, true]) {
      const input = win.dom.createElement(contenteditable ? 'div' : 'input');
      if(contenteditable) input.setAttribute('contenteditable', '');
      const property = contenteditable ? 'textContent' : 'value';
      input[property] = original;
      win.dom.body.appendChild(input);
      const commits = [];
      let rejected = 0;
      onInputChange(input, () => { commits.push(input[property]); }, node => {
        if(node[property] !== 'invalid') return true;
        rejected++;
        return false;
      });
      let changes = 0;
      input.addEventListener('change', () => { changes++; });
      const change = async () => {
        const next = changes + 1;
        input.dispatchEvent(new NativeEvent('change', { bubbles: true }));
        await assert.waitFor(() => changes === next, 'native change event delivered');
      };
      input[property] = 'invalid';
      await change();
      await assert.waitFor(() => input[property] === original, 'original literal text restored');
      assert.equal(input.classList.contains('error'), true);
      await change();
      if(!contenteditable) {
        setInputValue(input, '<new> & value');
        await change();
        assert.equal(input.getAttribute('last-val'), '<new> & value');
      }
      assert.deepEqual(commits, []);
      input[property] = 'valid user edit';
      await change();
      await assert.waitFor(() => commits.length > 0, 'next valid change delivered');
      assert.equal(rejected, 1);
      assert.deepEqual(commits, ['valid user edit']);
    }
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-input'] });

tests.add('Animation timer restarts reject retired ticks and cleanup without leaking entries', async function(assert) {
  const { gui } = jsl.inter;
  const previous = new Set(jsl.cleanup_registry);
  let ticks = 0;
  let notified = 0;
  const timer = gui._createAnimationTimer(() => { ticks++; }, 16, () => { notified++; });
  try {
    assert.equal(timer.start(), true);
    assert.equal(timer.start(), false);
    await assert.waitFor(() => ticks > 0, 'animation starts producing frames');
    const cleanup = jsl.cleanup_registry.find(entry => !previous.has(entry));
    assert.ok(cleanup);
    cleanup.fun();
    assert.equal(timer.isRunning(), false);
    assert.equal(notified, 1);
    assert.ok(!jsl.cleanup_registry.includes(cleanup));
    const retired_ticks = ticks;
    assert.equal(timer.start(), true);
    cleanup.fun();
    assert.equal(timer.isRunning(), true);
    assert.equal(notified, 1);
    await assert.waitFor(() => ticks > retired_ticks, 'restarted animation produces frames');
    timer.stop();
    assert.equal(timer.isRunning(), false);
    const stopped_ticks = ticks;
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 50));
    assert.equal(ticks, stopped_ticks);
    timer.start();
    gui._stopAnimations();
    assert.equal(timer.isRunning(), false);
    assert.equal(notified, 2);
    assert.deepEqual(jsl.cleanup_registry.filter(entry => !previous.has(entry)), []);
  } finally {
    timer.stop();
  }
}, { tags: ['command-window', 'gui-lifecycle'] });

tests.add('GUI animation cleanup stops every timer when one control fails to update', async function(assert) {
  const { gui } = jsl.inter;
  let first_ticks = 0;
  let second_ticks = 0;
  let second_cleaned = false;
  const first = gui._createAnimationTimer(() => { first_ticks++; }, 16, () => { throw Error('Playback controls closed'); });
  const second = gui._createAnimationTimer(() => { second_ticks++; }, 16, () => { second_cleaned = true; });
  try {
    first.start();
    second.start();
    await assert.waitFor(() => first_ticks && second_ticks, 'both animations are running');
    gui._stopAnimations();
    assert.equal(first.isRunning(), false);
    assert.equal(second.isRunning(), false);
    assert.equal(second_cleaned, true);
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
  } finally {
    first.stop();
    second.stop();
  }
}, { tags: ['command-window', 'gui-lifecycle'],
  expected_command_errors: [/^Error: Playback controls closed(?:\n|$)/] });

tests.add('GUI input listeners stop at workspace reset and managed window close', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const input = win.dom.createElement('input');
    input.type = 'range';
    win.dom.body.appendChild(input);
    const InputEvent = win.context.Event;
    const dispatch = type => input.dispatchEvent(new InputEvent(type, { bubbles: true }));
    const delivered = [];
    input.setAttribute('oninput', 'this.dataset.delivered = String(Number(this.dataset.delivered || 0) + 1)');
    const before = new Set(jsl.cleanup_registry);
    onSliderInput(input, function(event) {
      delivered.push([this.type, event.type]);
    });
    const listeners = jsl.cleanup_registry.filter(entry => !before.has(entry));
    assert.equal(listeners.length, 2);
    dispatch('input');
    await assert.waitFor(() => delivered.length > 0 && input.dataset.delivered === '1', 'first slider input delivered');
    jsl.inter.execution.clearWorkspaceResources();
    dispatch('input');
    await assert.waitFor(() => input.dataset.delivered === '2', 'native listener still receives input after reset');
    assert.deepEqual(delivered, [['range', 'input']]);
    assert.ok(listeners.every(entry => !jsl.cleanup_registry.includes(entry)));

    const before_close = new Set(jsl.cleanup_registry);
    onSliderInput(input, event => { delivered.push(event.type); });
    const next_listeners = jsl.cleanup_registry.filter(entry => !before_close.has(entry));
    assert.equal(next_listeners.length, 2);
    dispatch('change');
    await assert.waitFor(() => delivered.length === 2, 'slider listener registered again after reset');
    assert.equal(await closeWindow(wid), true);
    assert.deepEqual(delivered, [['range', 'input'], 'change']);
    assert.ok(next_listeners.every(entry => !jsl.cleanup_registry.includes(entry)));
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-input'] });

tests.add('GUI listeners registered during window closure are retired', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const input = win.dom.createElement('input');
    win.dom.body.appendChild(input);
    const before = new Set(jsl.cleanup_registry);
    let attempted = false;
    win.onClosed = () => {
      attempted = true;
      assert.ok(win._closedSignal().aborted);
      onSliderInput(input, () => assert.fail('A listener registered during closure received input'));
    };
    assert.equal(await closeWindow(wid), true);
    assert.equal(attempted, true);
    assert.deepEqual(jsl.cleanup_registry.filter(entry => !before.has(entry)), []);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-close-lifecycle'], timeout_ms: 20000 });

tests.add('GUI input reports active asynchronous failures and ignores failures from closed windows', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const input = win.dom.createElement('input');
    input.type = 'range';
    input.id = 'async-slider';
    win.dom.body.appendChild(input);
    const InputEvent = win.context.Event;
    const failures = [];
    const receivers = [];
    let reads = 0;
    onSliderInput(input, function(event) {
      receivers.push([this.id, event.type]);
      return {
        get then() {
          reads++;
          return (_resolve, reject) => { failures.push(reject); };
        }
      };
    });
    for(const type of ['input', 'change']) {
      input.dispatchEvent(new InputEvent(type, { bubbles: true }));
    }
    await assert.waitFor(() => failures.length === 2, 'both slider callbacks started');
    assert.deepEqual(receivers, [['async-slider', 'input'], ['async-slider', 'change']]);
    assert.equal(reads, 2);
    failures[0](Error('active input failed'));
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
    assert.equal(await closeWindow(wid), true);
    failures[1](Error('closed input failed'));
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-input'],
  expected_command_errors: [/^Error: active input failed(?:\n|$)/] });

tests.add('temporary CSS classes use one current timer and release it on cleanup or close', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const input = win.dom.createElement('input');
    win.dom.body.appendChild(input);
    const before = new Set(jsl.cleanup_registry);
    const currentEntries = () => jsl.cleanup_registry.filter(entry => !before.has(entry));
    addClassMs(input, 'warning', 8000);
    const first = currentEntries()[0];
    assert.ok(first);
    for(let attempt = 0; attempt < 5; attempt++) addClassMs(input, 'warning', 8000);
    assert.equal(currentEntries().length, 1);
    first.fun();
    assert.ok(input.classList.contains('warning'));
    addClassMs(input, 'warning', 20);
    await assert.waitFor(() => !input.classList.contains('warning'), 'warning timer expires');
    assert.deepEqual(currentEntries(), []);
    addClassMs(input, 'warning', 8000);
    jsl.inter.execution.clearWorkspaceResources();
    assert.equal(input.classList.contains('warning'), false);
    assert.deepEqual(currentEntries(), []);
    addClassMs(input, 'warning', 8000);
    assert.equal(currentEntries().length, 1);
    assert.equal(await closeWindow(wid), true);
    assert.deepEqual(currentEntries(), []);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-lifecycle'] });

tests.add('resize observers disconnect on window unload and workspace cleanup', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const box = win.dom.createElement('div');
    box.style.width = '100px';
    win.dom.body.appendChild(box);
    const before = new Set(jsl.cleanup_registry);
    const currentEntries = () => jsl.cleanup_registry.filter(entry => !before.has(entry));
    const widths = [];
    const observer = onResize(box, size => { widths.push(size.width); });
    await assert.waitFor(() => widths.includes(100), 'real ResizeObserver reports initial width');
    assert.equal(currentEntries().length, 1);

    const other = win.dom.createElement('div');
    other.style.width = '90px';
    win.dom.body.appendChild(other);
    observer.observe(other);
    observer.unobserve(box);
    assert.equal(currentEntries().length, 1);
    await assert.waitFor(() => widths.includes(90), 'the remaining target still reports its width');
    observer.unobserve(other);
    assert.deepEqual(currentEntries(), []);
    observer.observe(box);
    const retired = currentEntries()[0].fun;
    observer.disconnect();
    assert.deepEqual(currentEntries(), []);
    box.style.width = '120px';
    observer.observe(box);
    retired();
    await assert.waitFor(() => widths.includes(120), 'reconnected ResizeObserver reports changed width');
    assert.equal(currentEntries().length, 1);
    jsl.inter.execution.clearWorkspaceResources();
    assert.deepEqual(currentEntries(), []);
    box.style.width = '140px';
    const next = onResize(box, size => { widths.push(size.width); });
    assert.ok(next);
    await assert.waitFor(() => widths.includes(140), 'observer started in the next workspace generation');
    assert.deepEqual(widths, [100, 90, 120, 140]);
    assert.equal(await closeWindow(wid), true);
    assert.deepEqual(currentEntries(), []);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-lifecycle'] });

tests.add('GUI warnings and resize registration skip elements in closed windows', async function(assert) {
  const retired_id = openWindow('blank.html');
  const live_id = openWindow('blank.html');
  try {
    const retired = getWindow(retired_id);
    const live = getWindow(live_id);
    await retired.ready;
    await live.ready;
    const retired_input = retired.dom.createElement('input');
    retired_input.value = 'original';
    retired.dom.body.appendChild(retired_input);
    const live_input = live.dom.createElement('input');
    live_input.style.width = '100px';
    live.dom.body.appendChild(live_input);
    const widths = [];
    const observer = onResize(live_input, size => { widths.push(size.width); });
    await assert.waitFor(() => widths.includes(100), 'initial live resize');
    assert.equal(await closeWindow(retired_id), true);
    const before = new Set(jsl.cleanup_registry);
    assert.equal(onResize(retired_input, () => assert.fail('Closed window delivered a resize')), undefined);
    setInputWithWarning(retired_input, 'late write');
    assert.ok(retired_input.value === undefined || retired_input.value === 'original');
    assert.deepEqual(jsl.cleanup_registry.filter(entry => !before.has(entry)), []);
    observer.observe(retired_input);
    live_input.style.width = '120px';
    await assert.waitFor(() => widths.includes(120), 'live observation continues after closed target');
    observer.disconnect();
  } finally {
    await closeWindow(retired_id);
    await closeWindow(live_id);
  }
}, { tags: ['command-window', 'gui-close-lifecycle'], timeout_ms: 20000 });

tests.add('resize observers retain only the latest size while a callback is pending', async function(assert) {
  const wid = openWindow('blank.html');
  let baseline;
  try {
    const win = getWindow(wid);
    await win.ready;
    const box = win.dom.createElement('div');
    box.style.width = '100px';
    win.dom.body.appendChild(box);
    const before = new Set(jsl.cleanup_registry);
    const delivered = [];
    let release;
    onResize(box, size => {
      delivered.push(size.width);
      return new jsl._Promise(resolve => { release = resolve; });
    });
    const NativeResizeObserver = win.context.ResizeObserver;
    let native_width;
    baseline = new NativeResizeObserver(entries => { native_width = entries[0].contentRect.width; });
    baseline.observe(box);
    await assert.waitFor(() => delivered.includes(100), 'first resize callback pending');
    for(const width of [120, 140, 160]) {
      box.style.width = width + 'px';
      await assert.waitFor(() => native_width === width, 'renderer observes width ' + width);
    }
    assert.deepEqual(delivered, [100]);
    release();
    await assert.waitFor(() => delivered.length > 1, 'latest size delivered after previous callback finishes');
    assert.deepEqual(delivered, [100, 160]);
    box.style.width = '180px';
    await assert.waitFor(() => native_width === 180, 'renderer observes final resize before close');
    baseline.disconnect();
    baseline = undefined;
    assert.equal(await closeWindow(wid), true);
    release();
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
    assert.deepEqual(delivered, [100, 160]);
    assert.deepEqual(jsl.cleanup_registry.filter(entry => !before.has(entry)), []);
  } finally {
    baseline?.disconnect();
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-lifecycle'], timeout_ms: 20000 });

tests.add('GUI input observes a shared pending promise once for an event burst', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const input = win.dom.createElement('input');
    input.type = 'range';
    win.dom.body.appendChild(input);
    const InputEvent = win.context.Event;
    let reject, received = 0;
    const pending = new jsl._Promise((_resolve, fail) => { reject = fail; });
    onSliderInput(input, () => { received++; return pending; });
    for(let i = 0; i < 100; i++) input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await assert.waitFor(() => received === 100, 'all slider events reach the real callback');
    reject(Error('shared input failure'));
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-input'],
  expected_command_errors: [/^Error: shared input failure(?:\n|$)/] });

tests.add('GUI input catches synchronous callback errors only for the live window', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const input = win.dom.createElement('input');
    input.type = 'range';
    win.dom.body.appendChild(input);
    const NativeEvent = win.context.Event;
    const before = new Set(jsl.cleanup_registry);
    let received = 0;
    onSliderInput(input, () => {
      received++;
      throw Error('synchronous input failed');
    });
    input.dispatchEvent(new NativeEvent('input', { bubbles: true }));
    await assert.waitFor(() => received === 1, 'live slider event reached the throwing callback');
    assert.equal(await closeWindow(wid), true);
    assert.deepEqual(jsl.cleanup_registry.filter(entry => !before.has(entry)), []);
    assert.equal(received, 1);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-lifecycle'],
  expected_command_errors: [/^Error: synchronous input failed(?:\n|$)/] });

tests.add('Closing a GUI window retires pending input, resize and temporary class work', async function(assert) {
  const wid = openWindow('blank.html');
  try {
    const win = getWindow(wid);
    await win.ready;
    const input = win.dom.createElement('input');
    input.type = 'range';
    win.dom.body.appendChild(input);
    const NativeEvent = win.context.Event;
    const before = new Set(jsl.cleanup_registry);
    const pending = [];
    const hold = () => new jsl._Promise((_resolve, reject) => { pending.push(reject); });
    onSliderInput(input, hold);
    onResize(input, hold);
    addClassMs(input, 'warning', 8000);
    input.dispatchEvent(new NativeEvent('input', { bubbles: true }));
    await assert.waitFor(() => pending.length === 2, 'real input and resize callbacks are pending');
    assert.equal(jsl.cleanup_registry.filter(entry => !before.has(entry)).length, 4);
    assert.equal(await closeWindow(wid), true);
    assert.deepEqual(jsl.cleanup_registry.filter(entry => !before.has(entry)), []);
    for(const reject of pending) reject(new Error('callback completed after its window closed'));
    await new jsl._Promise(resolve => jsl._setTimeout(resolve, 20));
    assert.equal(pending.length, 2);
  } finally {
    await closeWindow(wid);
  }
}, { tags: ['command-window', 'gui-close-lifecycle'], timeout_ms: 20000 });

exports.MODULE_TESTS = tests;
