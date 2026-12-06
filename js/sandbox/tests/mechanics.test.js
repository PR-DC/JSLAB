/**
 * @file JSLAB mechanics submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { addWindowRendererTest } = require('../../../tester/fixtures/plot-renderer');
var tests = new PRDC_JSLAB_TESTS();


/** Registers a real beam renderer scenario through the Command Window. */
function addBeamRendererTest(name, fun, options = {}, ...args) {
  addWindowRendererTest(tests, name, fun, { tags: ['mechanics'], ...options }, ...args);
}

tests.add('plotBeamDiagrams creates traces, layout and extremum summaries', async function(assert) {
  const { main } = gui_test_app;
  const web = await main.evaluate(() => !!globalThis.jslab_web);
  await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'globalThis.guiBeamPrevious = Object.keys(jsl.inter.windows.open_windows);',
    'beam-diagram-window-baseline');
  try {
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'rendered beam diagram', fun: async function(assert, web) {
      const { mechanics, lang } = jsl.inter;
      const data = [{ x: [0, 1, 2], y: [0, 5, 2], title: 'Shear', xlabel: ['x', 'm'], ylabel: ['V', 'kN'] }];
      const diagram = await mechanics.plotBeamDiagrams(data, { n: 5, digits: 1 });
      assert.deepEqual(diagram.extrems, ['Shear: V_max = 5.0 kN, x = 1.0 m']);
      assert.equal(diagram.context.plot_cont.data.length, 2);
      assert.equal(diagram.context.plot_cont.layout.grid.rows, 1);
      assert.equal(diagram.context.plot_cont._context.responsive, true);
      if(!web) assert.equal(diagram.context.document.title, lang.currentString(531));
    } }, assert, web);
    if(web) {
      await main.waitFor(() => [...document.querySelectorAll('.web-window-title')]
        .some(caption => caption.textContent === language.currentString(531)), 'the visible beam diagram window title');
    }
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'for(const wid of Object.keys(jsl.inter.windows.open_windows)) {' +
      ' if(!guiBeamPrevious.includes(wid)) await jsl.inter.windows.closeWindow(wid); } delete globalThis.guiBeamPrevious;',
    'beam-diagram-window-closed');
  }
}, { tags: ['gui', 'mechanics'], timeout_ms: 30000 });

tests.add('closing a beam diagram before Plotly loads resolves without a drawing or error', async function(assert) {
  const { mechanics, windows } = jsl.inter;
  const previous = new Set(Object.keys(windows.open_windows));
  const drawing = mechanics.plotBeamDiagrams([]);
  const wid = Object.keys(windows.open_windows).find(id => !previous.has(id));
  assert.ok(wid);
  await windows.closeWindow(wid);
  assert.equal(await drawing, false);
  assert.equal(windows.getWindow(wid), false);
}, { tags: ['command-window', 'mechanics'], timeout_ms: 30000 });

addBeamRendererTest('beam diagram readiness failures are reported while the window is open', async function(assert, observe) {
  const { mechanics, windows } = jsl.inter;
  const previous = new Set(Object.keys(windows.open_windows));
  const drawing = mechanics.plotBeamDiagrams([]);
  const failed = assert.rejects(drawing, /JSLAB test beam document delivery failed/);
  const id = Object.keys(windows.open_windows).find(key => !previous.has(key));
  const window = windows.getWindow(id);
  let loaded = false;
  try {
    assert.ok(window);
    observe.contextRead(window, {
      document(read) {
        loaded = !!read();
        throw Error('JSLAB test beam document delivery failed');
      }
    });
    await failed;
    assert.equal(loaded, true);
    assert.equal(windows.getWindow(id), false);
    assert.equal(window._closedSignal().aborted, true);
  } finally {
    await windows.closeWindow(id);
  }
});

for(const action of ['failure', 'close']) {
  const name = action === 'failure' ? 'a beam diagram awaits rendering and closes its window on a plot failure' :
    'closing a beam diagram releases the pending draw and ignores a late renderer failure';
  addBeamRendererTest(name, async function(assert, observe, action) {
    const { mechanics, windows } = jsl.inter;
    const previous = new Set(Object.keys(windows.open_windows));
    const drawing = mechanics.plotBeamDiagrams([{ x: [0, 1], y: [0, 3], title: 'Shear', xlabel: ['x', 'm'], ylabel: ['V', 'kN'] }]);
    let settled = false, drawn = false, finish;
    const result = drawing.then(value => {
      settled = true;
      return { value };
    }, error => {
      settled = true;
      return { error };
    });
    const id = Object.keys(windows.open_windows).find(key => !previous.has(key));
    const window = windows.getWindow(id);
    try {
      assert.ok(window);
      observe.plotly(window, {
        async newPlot(proceed, container) {
          await proceed();
          drawn = container.data.length === 2;
          await new jsl._Promise(resolve => { finish = resolve; });
          throw Error('JSLAB test beam render delivery failed');
        }
      });
      await assert.waitFor(() => drawn, 'Plotly to render the beam before its delivery is released');
      assert.equal(settled, false);
      if(action === 'close') {
        await windows.closeWindow(id);
        await assert.waitFor(() => settled, 'closing the plot to release its pending command');
        assert.equal((await result).value, false);
      } else {
        finish();
        const { error } = await result;
        assert.equal(error?.message, 'JSLAB test beam render delivery failed');
      }
      assert.equal(windows.getWindow(id), false);
      assert.equal(window._closedSignal().aborted, true);
    } finally {
      finish?.();
      await windows.closeWindow(id);
      await result;
    }
  }, {}, action);
}

tests.add('a beam diagram closes its unfinished window when preparation throws', async function(assert) {
  const { mechanics, windows } = jsl.inter;
  const previous = Object.keys(windows.open_windows);
  await assert.rejects(mechanics.plotBeamDiagrams([{ x: [], y: [] }]), TypeError);
  assert.deepEqual(Object.keys(windows.open_windows), previous);
}, { tags: ['command-window', 'mechanics'], timeout_ms: 30000 });

addBeamRendererTest('beam diagram export reports live failures and ignores a late rejection after close', async function(assert, observe) {
  const { mechanics, windows, lang } = jsl.inter;
  const previous = new Set(Object.keys(windows.open_windows));
  const drawing = mechanics.plotBeamDiagrams([{ x: [0, 1], y: [0, 3], title: 'Shear', xlabel: ['x', 'm'], ylabel: ['V', 'kN'] }]);
  const id = Object.keys(windows.open_windows).find(key => !previous.has(key));
  const window = windows.getWindow(id);
  let finish, svg_count = 0;
  try {
    assert.ok(window);
    const plotly = () => diagram.context.Plotly;
    observe.plotly(window, {
      async downloadImage(_download, graph, options) {
        const svg = await plotly().toImage(graph, options);
        assert.ok(svg.startsWith('data:image/svg+xml'));
        svg_count++;
        const export_number = svg_count;
        await new jsl._Promise(resolve => { finish = resolve; });
        throw Error(export_number === 1 ? 'JSLAB test live beam SVG export failed' : 'JSLAB test retired beam SVG export failed');
      }
    });
    const diagram = await drawing;
    const container = diagram.context.plot_cont;
    const button = [...container.querySelectorAll('.modebar-btn')]
      .find(control => control.getAttribute('data-title') === lang.currentString(359));
    assert.ok(button, 'the Plotly toolbar rendered the beam SVG export button');
    button.click();
    await assert.waitFor(() => svg_count === 1, 'Plotly to generate the first SVG');
    finish();
    button.click();
    await assert.waitFor(() => svg_count === 2, 'Plotly to generate the second SVG');
    await windows.closeWindow(id);
    finish();
    assert.equal(windows.getWindow(id), false);
  } finally {
    finish?.();
    await windows.closeWindow(id);
    await drawing;
  }
}, { expected_command_errors: [/JSLAB test live beam SVG export failed/] });

exports.MODULE_TESTS = tests;
