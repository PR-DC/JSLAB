/**
 * @file JSLAB shared terminal buffer tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TERMINAL_BUFFER } = require('../terminal-buffer');
const { PRDC_JSLAB_TESTS } = require('../tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('getEffectiveDomLimit enforces minimum and hard cap', function(assert) {
  var low = new PRDC_JSLAB_TERMINAL_BUFFER({
    get_max_messages: function() {
      return 2;
    },
    dom_messages_hard_cap: 100
  });
  assert.equal(low.getEffectiveDomLimit(), 5);

  var capped = new PRDC_JSLAB_TERMINAL_BUFFER({
    get_max_messages: function() {
      return 1000;
    },
    dom_messages_hard_cap: 120
  });
  assert.equal(capped.getEffectiveDomLimit(), 120);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('addMessage merges consecutive messages when merge options allow it', function(assert) {
  var prev_performance = global.performance;
  try {
    var tick = 0;
    global.performance = {
      now: function() {
        tick += 1;
        return tick;
      }
    };
    var buffer = new PRDC_JSLAB_TERMINAL_BUFFER({
      get_timestamp: function() {
        return '00:00:00';
      },
      is_autoscroll: function() {
        return false;
      }
    });

    buffer.addMessage('info', '<b>a</b>', 'a', {
      merge_messages: true,
      merge_interval_ms: 1000
    });
    buffer.addMessage('info', '<i>b</i>', 'b', {
      merge_messages: true,
      merge_interval_ms: 1000
    });

    assert.equal(buffer.log.length, 1);
    assert.equal(buffer.log[0].html, '<b>a</b><i>b</i>');
    assert.equal(buffer.log[0].data, 'ab');
  } finally {
    global.performance = prev_performance;
  }
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('continuous terminal input rolls over merged rows without losing data', function(assert) {
  const previous = global.performance;
  try {
    global.performance = { now: () => 0 };
    const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({ is_autoscroll: () => true });
    const chunk = 'x'.repeat(1024);
    for(let index = 0; index < 80; index++) {
      buffer.addMessage('', chunk, chunk, { merge_messages: true, merge_interval_ms: 5 });
    }
    assert.ok(buffer.log.length > 1);
    assert.ok(buffer.log.every(entry => entry.html.length <= 16 * 1024));
    assert.equal(buffer.log.map(entry => entry.data).join(''), chunk.repeat(80));
  } finally {
    global.performance = previous;
  }
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('clear resets log and rendered state counters', function(assert) {
  var buffer = new PRDC_JSLAB_TERMINAL_BUFFER({
    get_timestamp: function() {
      return '00:00:00';
    }
  });
  buffer.addMessage('info', 'x', 'x');
  assert.equal(buffer.log.length, 1);
  assert.equal(buffer.render_window_end > 0, true);

  buffer.clear();
  assert.equal(buffer.log.length, 0);
  assert.equal(buffer.render_window_start, 0);
  assert.equal(buffer.render_window_end, 0);
  assert.equal(buffer.N_messages, 0);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('identical consecutive console messages are grouped', function(assert) {
  var buffer = new PRDC_JSLAB_TERMINAL_BUFFER({
    get_timestamp: function() {
      return '00:00:00';
    },
    is_autoscroll: function() {
      return false;
    }
  });
  buffer.addMessage('data-in', 'same', 'same');
  buffer.addMessage('data-in', 'same', 'same');
  assert.equal(buffer.log.length, 1);
  assert.equal(buffer.log[0].repeat_count, 2);
  buffer.addMessage('data-out', 'same', 'same');
  buffer.addMessage('data-out', 'same', 'same');
  assert.equal(buffer.log.length, 3);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('grouping repeated console messages updates only the existing repeat badge', function(assert) {
  const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({ is_autoscroll: () => false });
  let renders = 0;
  const badges = [];
  const element = {
    firstChild: { nextSibling: null },
    ownerDocument: { createElement: () => ({}) },
    insertBefore(badge) { badges.push(badge); }
  };
  buffer.renderMessageWindow = () => { renders++; };
  buffer.getRenderedElementByIndex = () => element;
  buffer.addMessage('data-in', 'same');
  for(let i = 0; i < 100; i++) buffer.addMessage('data-in', 'same');
  assert.equal(renders, 1);
  assert.equal(badges.length, 1);
  assert.equal(badges[0].textContent, '101');
  assert.equal(buffer.log[0].repeat_count, 101);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('console messages with equal raw text retain distinct display formats', function(assert) {
  const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({ is_autoscroll: () => false });
  buffer.addMessage('data-in', 'x^2', 'x^2');
  buffer.addMessage('data-in', '\\(x^2\\)', 'x^2');
  buffer.addMessage('data-in', '\\(x^2\\)', 'x^2');
  buffer.addMessage('data-in', '<span class="warn">x^2</span>', 'x^2');
  assert.deepEqual(buffer.log.map(row => [row.html, row.repeat_count]), [
    ['x^2', 1], ['\\(x^2\\)', 2], ['<span class="warn">x^2</span>', 1]
  ]);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('destroy removes scroll listener when scroll container is provided', function(assert) {
  var add_calls = 0;
  var remove_calls = 0;
  var scroll_container = {
    addEventListener: function(name, cb) {
      if(name === 'scroll' && typeof cb === 'function') {
        add_calls += 1;
      }
    },
    removeEventListener: function(name, cb) {
      if(name === 'scroll' && typeof cb === 'function') {
        remove_calls += 1;
      }
    }
  };

  var buffer = new PRDC_JSLAB_TERMINAL_BUFFER({
    scroll_container: scroll_container
  });
  assert.equal(add_calls, 1);
  buffer.destroy();
  assert.equal(remove_calls, 1);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('deferred terminal autoscroll reads layout once per frame and drops retired work', function(assert) {
  const frames = [], cancelled = [];
  let layout_reads = 0, autoscroll = true;
  const view = {
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame(callback) { frames.push(callback); return frames.length - 1; },
    cancelAnimationFrame(id) { cancelled.push(id); }
  };
  const scroll_container = { ownerDocument: { defaultView: view },
    get scrollHeight() { layout_reads++; return 123; }, scrollTop: 0 };
  const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({ scroll_container, defer_autoscroll: true,
    is_autoscroll: () => autoscroll });
  for(let i = 0; i < 100; i++) buffer.addMessage('', String(i));
  assert.equal(buffer.log.length, 100);
  assert.equal(layout_reads, 0);
  assert.equal(frames.length, 1);
  frames[0]();
  assert.equal(layout_reads, 1);
  assert.equal(scroll_container.scrollTop, 123);

  buffer.addMessage('', 'before clear');
  buffer.clear();
  buffer.addMessage('', 'after clear');
  frames[1]();
  assert.equal(layout_reads, 1);
  autoscroll = false;
  frames[2]();
  assert.equal(layout_reads, 1);
  autoscroll = true;
  buffer.addMessage('', 'before unload');
  buffer.destroy();
  frames[3]();
  assert.equal(layout_reads, 1);
  assert.deepEqual(cancelled, [1, 3]);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('terminal unload cancels its pending scroll render', function(assert) {
  let unload, frame, canceled;
  const view = {
    addEventListener(_event, handler) { unload = handler; },
    removeEventListener() {},
    requestAnimationFrame(handler) { frame = handler; return 0; },
    cancelAnimationFrame(id) { canceled = id; }
  };
  const container = { ownerDocument: { defaultView: view }, addEventListener() {}, removeEventListener() {} };
  const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({ scroll_container: container });
  buffer.log.push({});
  buffer.renderMessageWindow = () => { throw Error('Terminal rendered after unload'); };
  buffer.handleMessagesScroll();
  assert.equal(typeof frame, 'function');
  unload();
  assert.equal(canceled, 0);
  frame();
  buffer.handleMessagesScroll();
  assert.equal(buffer._pending_scroll_render, undefined);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('clearing a terminal after unload leaves its retired document alone', function(assert) {
  let unload, retired = false;
  const view = {
    addEventListener(_event, handler) { unload = handler; },
    removeEventListener() {}
  };
  const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({
    before_remove: () => {},
    messages_container: {
      ownerDocument: { defaultView: view },
      querySelectorAll() {
        if(retired) throw Error('Read from a closed terminal document');
        return [];
      },
      set innerHTML(_value) { assert.fail('Wrote to a closed terminal document'); }
    }
  });
  buffer.log.push({ data: 'saved output' });
  unload();
  retired = true;
  buffer.clear();
  assert.deepEqual(buffer.log, []);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('clearing the terminal retires its scroll render without affecting the next one', function(assert) {
  const frames = [], cancelled = [], rendered = [];
  const view = {
    requestAnimationFrame(callback) { frames.push(callback); return frames.length - 1; },
    cancelAnimationFrame(id) { cancelled.push(id); }
  };
  const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({ scroll_container: { ownerDocument: { defaultView: view } } });
  buffer.renderMessageWindow = () => rendered.push(buffer.log[0]);
  buffer.log.push('old');
  buffer.handleMessagesScroll();
  buffer.clear();
  buffer.log.push('new');
  buffer.handleMessagesScroll();
  assert.deepEqual(cancelled, [0]);
  assert.equal(frames.length, 2);

  frames[0]();
  assert.deepEqual(rendered, []);
  buffer.handleMessagesScroll();
  assert.equal(frames.length, 2);
  frames[1]();
  assert.deepEqual(rendered, ['new']);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('scrolling within the rendered terminal window does not read a scroll anchor', function(assert) {
  let frame, anchors = 0;
  const view = { requestAnimationFrame(callback) { frame = callback; } };
  const scroll_container = { ownerDocument: { defaultView: view }, scrollTop: 500, clientHeight: 200, scrollHeight: 700 };
  const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({ scroll_container });
  buffer.log.length = 600;
  buffer.render_window_start = 100;
  buffer.render_window_end = 600;
  buffer.captureScrollAnchor = () => { anchors++; };
  buffer.handleMessagesScroll();
  frame();
  assert.equal(anchors, 0);

  scroll_container.scrollTop = 0;
  buffer.handleMessagesScroll();
  frame();
  assert.equal(anchors, 1);
  assert.equal(buffer.render_window_start, 50);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('terminal append keeps existing rows during a burst and respects the DOM cap', function(assert) {
  const rows = new Map();
  let selectors = 0;
  const container = {
    get firstElementChild() { return rows.values().next().value; },
    get lastElementChild() { return Array.from(rows.values()).at(-1); },
    appendChild(row) { rows.set(row.index, row); },
    querySelector(selector) {
      selectors++;
      return rows.get(Number(selector.match(/"(\d+)"/)[1]));
    },
    querySelectorAll() { return [...rows.values()]; }
  };
  const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({ messages_container: container, dom_messages_hard_cap: 5 });
  let created = 0;
  buffer.createLogEntryElement = (_entry, index) => {
    created++;
    return { index, localName: 'div', getAttribute: () => String(index), remove() { rows.delete(index); } };
  };
  buffer.renderMessageWindow = () => {
    rows.clear();
    for(let index = buffer.render_window_start; index < buffer.render_window_end; index++) {
      container.appendChild(buffer.createLogEntryElement(buffer.log[index], index));
    }
  };
  for(let index = 0; index < 200; index++) {
    const row = buffer.addMessage('info', String(index));
    assert.equal(row, rows.get(index));
  }
  assert.equal(buffer.log.length, 200);
  assert.equal(created, 200);
  assert.deepEqual([...rows.keys()], [195, 196, 197, 198, 199]);
  assert.equal(buffer.getRenderedElementByIndex(199), rows.get(199));
  assert.equal(selectors, 0);
  assert.equal(buffer.getRenderedElementByIndex(197), rows.get(197));
  assert.equal(selectors, 1);
  buffer.destroy();
  assert.equal(buffer.addMessage('info', 'late'), null);
  assert.equal(buffer.log.length, 200);
  assert.equal(created, 200);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('terminal append keeps existing rows when renderer cleanup hooks are installed', function(assert) {
  const rows = new Map(), retired = [], rendered = [];
  const container = {
    appendChild(row) { rows.set(row.index, row); },
    querySelector(selector) { return rows.get(Number(selector.match(/"(\d+)"/)[1])); },
    querySelectorAll() { return [...rows.values()]; }
  };
  const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({ messages_container: container, dom_messages_hard_cap: 5,
    before_remove: elements => retired.push(...Array.from(elements, row => row.index)),
    after_render: event => rendered.push([event.replace, event.elements.map(row => row.index)]) });
  buffer.createLogEntryElement = (_entry, index) => ({ index, remove() { rows.delete(index); } });
  buffer.renderMessageWindow = () => { throw Error('Appending should preserve existing rows'); };
  let retained;
  for(let index = 0; index < 7; index++) {
    const row = buffer.addMessage('info', String(index));
    if(index === 3) retained = row;
  }
  assert.equal(rows.get(3), retained);
  assert.deepEqual(retired, [0, 1]);
  assert.deepEqual(rendered, Array.from({ length: 7 }, (_, index) => [false, [index]]));
  assert.deepEqual([...rows.keys()], [2, 3, 4, 5, 6]);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

tests.add('terminal replacement and clear release renderer state before removing rows', function(assert) {
  let rows;
  const calls = [];
  const container = {
    querySelectorAll: () => rows,
    set innerHTML(_value) { calls.push('clear'); }
  };
  const buffer = new PRDC_JSLAB_TERMINAL_BUFFER({
    messages_container: container,
    before_remove: outgoing => calls.push(outgoing[0].name)
  });
  rows = [{ name: 'first', remove() { calls.push('remove'); } }];
  buffer.renderMessageWindow();
  rows = [{ name: 'second' }];
  buffer.clear();
  assert.deepEqual(calls, ['first', 'remove', 'second', 'clear']);
}, { tags: ['unit', 'shared', 'terminal-buffer'] });

exports.MODULE_TESTS = tests;
