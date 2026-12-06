/**
 * @file JSLAB windows scripts tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('fs');
const path = require('path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { addFigureScriptTest } = require('../../../tester/fixtures/plot-renderer');
const strings = require('../../../config/lang.json');
var tests = new PRDC_JSLAB_TESTS();


/**
 * Registers a window script scenario inside a real figure renderer.
 * @param {string} name Scenario name.
 * @param {Function} scenario Renderer assertions.
 */
function addPlotScriptTest(name, scenario) {
  addFigureScriptTest(tests, name, scenario, { tags: ['gui', 'windows', 'runtime-window-scripts'] });
}

tests.add('the live Chromium engine parses every window script after substituting presentation config', async function(assert) {
  var files = [
    'mathjax-config.js',
    'plot.js',
    '../presentation-editor/presentation-editor.js',
    'presentation-viewer.js',
    'serial-terminal.js',
    'ui.js'
  ];

  for(const file_name of files) {
    let source = fs.readFileSync(path.join(__dirname, '..', '..', 'windows', file_name), 'utf8');
    if(file_name === 'presentation-viewer.js') {
      assert.ok(source.includes('%presentation_config%'));
      source = source.replace('%presentation_config%', '{}');
    }
    const result = await gui_test_app.main.send('Runtime.compileScript', {
      expression: source, sourceURL: file_name, persistScript: false
    });
    assert.ok(!result.exceptionDetails, result.exceptionDetails?.exception?.description || file_name + ' should parse');
  }
}, { tags: ['gui', 'windows', 'runtime-window-scripts'] });

tests.add('mathjax-config registers expected macros and renders them in a real window', async function(assert) {
  const { windows } = jsl.inter;
  const id = windows.openWindow('blank.html');
  try {
    const win = windows.getWindow(id);
    await win.ready;
    const { context, dom } = win;
    win.addScript('../js/windows/mathjax-config.js');
    const config = await assert.waitFor(() => context.MathJax, 'Shipped MathJax config loads in the auxiliary window');
    assert.equal(config.startup.typeset, false);
    assert.ok(String(config.tex.macros.bm[0]).includes('mathbfit'));
    assert.equal(config.tex.macros.bm[1], 1);
    assert.ok(String(config.tex.macros.norm[0]).includes('lVert'));

    const expression = dom.createElement('div');
    expression.textContent = '\\(\\norm{x} + \\bm{X}\\)';
    dom.body.appendChild(expression);
    win.addScript('../lib/MathJax-3.2.0/tex-mml-chtml.js');
    await assert.waitFor(() => Boolean(context.MathJax?.startup?.promise), 'The real MathJax runtime starts', 12000);
    await context.MathJax.startup.promise;
    await context.MathJax.typesetPromise();
    assert.ok(expression.querySelector('mjx-container'));
    assert.equal(Boolean(expression.querySelector('mjx-merror')), false);
  } finally {
    await windows.closeWindow(id);
  }
}, { tags: ['command-window', 'windows', 'runtime-window-scripts'], timeout_ms: 30000 });

tests.add('the UI script initializes real windows with and without a tabs container', async function(assert) {
  const { windows } = jsl.inter;
  for(const tabs of [false, true]) {
    const id = windows.openWindow('blank.html');
    try {
      const win = windows.getWindow(id);
      await win.ready;
      const { context, dom } = win;
      let group;
      if(tabs) {
        group = dom.createElement('div');
        group.className = 'ui tabs-cont';
        group.innerHTML = '<button class="ui tab-name">First</button><button class="ui tab-name">Second</button>' +
          '<div class="ui tab">First panel</div><div class="ui tab">Second panel</div>';
        dom.body.appendChild(group);
      }
      win.addUI();
      await assert.waitFor(() => context.ui, 'The real window initializes its UI controller');
      if(tabs) {
        const panels = group.querySelectorAll('.ui.tab');
        assert.equal(panels[0].style.display, 'block');
        assert.equal(panels[1].style.display, 'none');
        group.querySelectorAll('button')[1].click();
        assert.equal(panels[0].style.display, 'none');
        assert.equal(panels[1].style.display, 'block');
      } else {
        assert.equal(Boolean(dom.querySelector('.ui.tabs-cont')), false);
      }
    } finally {
      await windows.closeWindow(id);
    }
  }
}, { tags: ['command-window', 'windows', 'runtime-window-scripts'], timeout_ms: 30000 });

addPlotScriptTest('the live plot script batches restyles and cancels a queued draw on removal', async function(assert, viewer, observe) {
  assert.ok(viewer === window.plot);
  await viewer.newPlot({}, ['a', 'b'].map(id => ({ id, x: [0], y: [0], mode: 'markers' })), {});
  const calls = [];
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const restore = observe('restyle', async (render, _container, properties, indices) => {
    const value = await render();
    calls.push([structuredClone(properties), indices.slice()]);
    if(calls.length === 1) await first;
    return value;
  });
  try {
    viewer.updateData({ y: [1] }, 0);
    await assert.waitFor(() => calls.length === 1, 'First real restyle finishes');
    viewer.updateDataById({ id: 'b', marker: { color: 'red' } });
    release();
    await viewer.flushUpdates();
    assert.deepEqual(calls.map(call => call[1]), [[0], [1]]);
    assert.deepEqual(calls[1][0]['marker.color'], ['red']);
    assert.equal(viewer.plot_cont.data[0].y[0], 1);
    assert.equal(viewer.plot_cont.data[1].marker.color, 'red');
    viewer.updateData({ y: [9] }, 0);
    assert.ok(viewer.update_frame !== undefined);
    viewer.remove();
    viewer.updateData({ y: [10] }, 0);
    await new Promise(requestAnimationFrame);
    assert.equal(viewer.update_frame, undefined);
    assert.equal(viewer.update_queue.size, 0);
    assert.equal(calls.length, 2);
  } finally {
    release();
    restore();
  }
});

addPlotScriptTest('the plot renderer loads fonts before the first draw and a legend relayout', async function(assert, viewer, observe) {
  const events = [];
  let release, loaded = false;
  const gate = new Promise(resolve => { release = resolve; });
  const load = document.fonts.load;
  document.fonts.load = async function(spec, ...params) {
    events.push(spec);
    const result = await load.call(this, spec, ...params);
    if(spec === '18px LatinModern') {
      loaded = true;
      await gate;
    }
    return result;
  };
  const restore_draw = observe('newPlot', render => {
    events.push('render');
    return render();
  });
  const restore_layout = observe('relayout', (render, _container, layout) => {
    if(!layout.autosize) events.push('layout');
    return render();
  });
  try {
    const pending = viewer.newPlot({}, [
      { name: 'First', x: [0], y: [0] }, { name: 'Second', x: [0], y: [1] }
    ], {
      showlegend: true, font: { family: 'LatinModern', size: 18 },
      legend: { font: { family: 'LatinModern', size: 18 } }
    });
    await assert.waitFor(() => loaded, 'The real browser finishes loading the legend font');
    assert.deepEqual(events, ['18px LatinModern']);
    release();
    await pending;
    assert.deepEqual(events, ['18px LatinModern', 'render']);
    assert.equal(viewer.plot_cont._fullLayout.legend.font.family, 'LatinModern');
    await viewer.relayout({
      'font.family': 'LatinModern', 'font.size': 40,
      'legend.font.family': 'LatinModern', 'legend.font.size': 40
    });
    assert.deepEqual(events, ['18px LatinModern', 'render', '40px LatinModern', 'layout']);
    assert.equal(viewer.plot_cont._fullLayout.legend.font.size, 40);
  } finally {
    release();
    delete document.fonts.load;
    restore_layout();
    restore_draw();
  }
});

tests.add('the real serial terminal renders messages and applies its display and logging controls', async function(assert) {
  const { windows } = jsl.inter;
  const id = windows.openWindow('serial_terminal.html');
  try {
    const win = windows.getWindow(id);
    await win.ready;
    const { context, dom } = win;
    win.addScript('../js/other-shared/terminal-buffer.js');
    await assert.waitFor(() => context.PRDC_JSLAB_TERMINAL_BUFFER, 'The real serial terminal buffer loads');
    win.addScript('../js/windows/serial-terminal.js');
    const terminal = await assert.waitFor(() => context.terminal, 'The serial terminal initializes');
    const messages = dom.getElementById('messages-container');
    terminal.addMessage('info', 'Serial fixture message');
    assert.ok(messages.textContent.includes('Serial fixture message'));
    dom.getElementById('timestamp').click();
    dom.getElementById('autoscroll').click();
    assert.equal(messages.classList.contains('no-timestamp'), true);
    assert.equal(dom.getElementById('autoscroll').classList.contains('active'), false);

    dom.getElementById('settings').click();
    const max_messages = dom.getElementById('N-messages-max');
    max_messages.value = '2';
    dom.querySelector('#settings-dialog .change-settings').click();
    assert.equal(terminal.N_messages_max, terminal.min_messages_max);
    const write_timestamps = dom.getElementById('write-timestamps');
    if(write_timestamps.checked) write_timestamps.click();
    assert.equal(terminal.write_timestamps, false);
    dom.getElementById('clear').click();
    assert.equal(messages.textContent.includes('Serial fixture message'), false);
  } finally {
    await windows.closeWindow(id);
  }
}, { tags: ['command-window', 'windows', 'runtime-window-scripts'], timeout_ms: 30000 });

tests.add('presentation viewer runs its controls and the editor keeps slide notes, previews, and saved files in sync',
  async function(assert, directory) {
    const { presentation, windows } = jsl.inter;
    const before = new Set(Object.keys(windows.open_windows));
    assert.equal(await createPresentation(directory, { presentation_mode: 'standalone' }, false), true);
    const source = pathJoin(directory, 'index.html');
    writeFile(source, readFile(source, 'utf8').replace('<notes></notes>', '<notes>Original note</notes>'));
    try {
      const context = await openPresentation(directory);
      const preview = context.getWindow();
      const view = presentation._host.embedded_preview ?
        await presentation._host.getCaptureContext(context, preview.wid) : context;
      const document = view.document;
      await assert.waitFor(() => document.querySelector('.slide-number')?.textContent.trim() === '1 / 3',
        'The viewer renders the first slide number');
      for(const name of ['img-pdf', 'plot-json', 'scene-3d-json']) {
        assert.ok(view.customElements.get(name), 'The real viewer registers ' + name);
      }
      assert.equal(document.querySelector('#slide-controls').hidden, true);
      const keyboard = document.createElement('script');
      keyboard.textContent = 'document.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true }));' +
        'document.dispatchEvent(new KeyboardEvent("keydown", { key: "F9" }));';
      document.body.appendChild(keyboard);
      await assert.waitFor(() => !document.querySelector('#slide-controls')?.hidden &&
        document.querySelector('#presentation-stopwatch')?.hidden === false, 'Viewer shortcuts open navigation and stopwatch');
      document.querySelector('#next-slide').click();
      await assert.waitFor(() => view.presentation.current_slide === 1, 'The real viewer advances to the second slide');
      const capture = await view.presentation.prepareSlideForCapture(1);
      assert.equal(capture.current_slide, 1);
      assert.equal(capture.ready, true);
      await preview.close();

      const editing = await editPresentation(directory);
      const dom = editing.document;
      const editor = editing.presentation_editor;
      const previewHas = async count => {
        if(presentation._host.embedded_preview) {
          return dom.getElementById('preview').contentWindow?.presentation?.total_slides === count;
        }
        try {
          return await editor.webview.executeJavaScript('typeof presentation !== "undefined" && presentation.total_slides === ' + count);
        } catch(error) {
          if(!/dom-ready event/.test(error.message)) throw error;
          return false;
        }
      };
      await assert.waitFor(async () => await previewHas(3) && dom.querySelectorAll('#slide-thumbnails .slide-thumb').length === 3 &&
        dom.getElementById('slide-notes-body').value === 'Original note', 'Editor loads real thumbnails and notes');
      if(!presentation._host.embedded_preview) {
        await assert.waitFor(() => editor.getReadyThumbnailWorkers().length === editor.thumb_workers.length &&
          !editor.thumb_render_in_flight && !editor.thumb_render_timer, 'Native thumbnail previews finish loading', 15000);
      }
      const note = 'Updated <speaker> note';
      const field = dom.getElementById('slide-notes-body');
      field.value = note;
      const input = dom.createEvent('Event');
      input.initEvent('input', true, false);
      field.dispatchEvent(input);
      await assert.waitFor(() => editor.getSlideNotesText(0) === note, 'Note input updates the document source');

      await editor.insertSlideAfter(0);
      try {
        await assert.waitFor(async () => await previewHas(4) && dom.getElementById('total-slides').textContent.trim() === '/ 4' &&
          dom.querySelectorAll('#slide-thumbnails .slide-thumb').length === 4, 'The inserted slide reaches the editor and thumbnails');
      } catch(error) {
        const actual = [await previewHas(4), dom.getElementById('total-slides').textContent.trim(),
          dom.querySelectorAll('#slide-thumbnails .slide-thumb').length, editor.getSlideSourceData().blocks.length];
        throw Error(error.message + ' Actual preview match, label, thumbnail count, and source count: ' + JSON.stringify(actual));
      }
      await editor.duplicateSlide(0);
      await assert.waitFor(async () => await previewHas(5) && dom.getElementById('total-slides').textContent.trim() === '/ 5' &&
        dom.querySelectorAll('#slide-thumbnails .slide-thumb').length === 5, 'The duplicate reaches the editor and thumbnails');
      assert.equal(editor.getSlideNotesText(1), note);
      await editor.moveSlide(1, 4, true);
      assert.equal(editor.getSlideNotesText(4), note);
      await editor.deleteSlide(4);
      await assert.waitFor(async () => await previewHas(4) && dom.getElementById('total-slides').textContent.trim() === '/ 4' &&
        dom.querySelectorAll('#slide-thumbnails .slide-thumb').length === 4, 'Editor keeps slide count and thumbnails in sync');
      await editor.saveCode();
      assert.ok(readFile(source, 'utf8').includes('Updated &lt;speaker&gt; note'));
      if(!presentation._host.embedded_preview) {
        await assert.waitFor(() => !editor.thumb_render_in_flight && !editor.thumb_render_timer,
          'Native thumbnail work settles before closing', 12000);
      }
    } finally {
      for(const id of Object.keys(windows.open_windows)) {
        if(!before.has(id)) await windows.closeWindow(Number(id));
      }
    }
  }, { tags: ['command-window', 'windows', 'runtime-window-presentation'], workspace_directory: {}, timeout_ms: 50000 });

/**
 * Opens a real Presentation Editor for the language selector scenario.
 * @param {Object} assert Workspace assertions.
 * @param {string} directory Isolated project root.
 * @returns {Promise<number>} Presentation Editor window identifier.
 */
async function openLocalizedPresentationEditor(assert, directory) {
  assert.equal(await createPresentation(directory, { presentation_mode: 'standalone' }, false), true);
  const context = await editPresentation(directory);
  await assert.waitFor(() => context.document.getElementById('total-slides')?.textContent.trim() === '/ 3',
    'Presentation Editor loads its project');
  return context.getWindow().wid;
}

tests.add('the main language selector updates the visible Editor and Presentation Editor', async function(assert) {
  const { main } = gui_test_app;
  const original = await main.evaluate(() => language.lang);
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-window-language', 'const label = "editor";', async editor => {
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name: 'Open localized Presentation Editor',
      fun: openLocalizedPresentationEditor,
      workspace_directory: {
        async verify(assert, wid) {
          await main.click('#settings-menu');
          try {
            for(const lang of ['en', 'rs', 'rsc']) {
              await main.selectOption('#settings-container .set-language', lang);
              await editor.waitFor(value => language.lang === value, 'The real Editor changes language', 5000, lang);
              await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
                name: 'Check Presentation Editor language ' + lang,
                fun: async function(assert, id, expected, save) {
                  const document = jsl.inter.windows.getWindow(id).dom;
                  const notes = document.getElementById('slide-notes-label');
                  const button = document.getElementById('tab-save');
                  const expected_notes = expected.toUpperCase();
                  try {
                    await assert.waitFor(() => notes.innerText.trim().toUpperCase() === expected_notes &&
                      button.getAttribute('title') === save, 'Presentation Editor translates its note label and save button');
                  } catch(error) {
                    throw Error(error.message + ' Actual labels: ' + JSON.stringify([notes.innerText, button.getAttribute('title')]));
                  }
                }
              }, assert, wid, strings[553][lang], strings[50][lang]);
            }
          } finally {
            await main.selectOption('#settings-container .set-language', original);
            if(await main.evaluate(() => $('#settings-container').is(':visible'))) {
              await main.click('#settings-close');
            }
            await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
              name: 'Close localized Presentation Editor',
              fun: async function(assert, id) {
                const { windows } = jsl.inter;
                await windows.closeWindow(id);
                await assert.waitFor(() => !windows.getWindow(id), 'The Presentation Editor window is closed');
              }
            }, assert, wid);
          }
        }
      }
    }, assert);
  });
}, { tags: ['gui', 'windows', 'runtime-window-presentation'], timeout_ms: 65000 });

exports.MODULE_TESTS = tests;
