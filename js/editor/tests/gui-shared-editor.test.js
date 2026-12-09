/**
 * @file Editor workflows shared by the real Electron and Web interfaces
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

tests.add('GUI Editor saves and runs the document, current line and section', async function(assert) {
  const { main } = gui_test_app;
  const content = '/// section\nvar gui_editor_source = jsl.current_script;\nvar gui_editor_reading = 47;';
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-shared-editor', '', async (editor, filename) => {
    const file = JSON.stringify(filename);
    const setSource = source => editor.evaluate((filename, source) => {
      const [script] = win_editor.script_manager.getScriptByPath(filename);
      script.code_editor.setValue(source);
    }, filename, source);
    await setSource(content);
    await editor.waitVisible('#save-menu');
    await editor.click('#save-menu');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(readFile(' + file + ', "utf8") !== ' + JSON.stringify(content) + ') throw Error("Editor save mismatch");',
      'gui-editor-save-verified');
    const revised = content + ' // changed before running';
    await setSource(revised);
    for(const [control, selection] of [['#run-menu', ''], ['#editor-context-run-line', ', 3'],
      ['#editor-context-run-section', ', [2,3]']]) {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_editor_reading;',
        'gui-editor-reset-' + control);
      if(selection) {
        await editor.rightClick('.CodeMirror:not([style*="display: none"]) .CodeMirror-code > div:nth-child(3) pre');
      }
      await editor.waitVisible(control);
      await editor.click(control);
      if(selection) await editor.waitVisible('#editor-context-menu', false);
      const command = 'run(' + file + selection + ')';
      await main.waitFor(command => win_main.command_history.history.includes(command), 'submitted ' + command, 10000, command);
      await PRDC_JSLAB_GUI_TESTER.confirmScriptDirectory(main);
      await main.waitFor(() => !win_main.evaluating &&
        document.querySelector('#workspace [variable="gui_editor_reading"]'), 'Editor script result');
      if(!selection) {
        await PRDC_JSLAB_GUI_TESTER.runCommand(main,
          'if(readFile(' + file + ', "utf8") !== ' + JSON.stringify(revised) + ') throw Error("Run did not save the edits");',
          'gui-editor-run-saved-edits');
      }
    }
    assert.equal(await main.evaluate(command => win_main.command_history.history.includes(command),
      'run(' + file + ', [2,3])'), true);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(gui_editor_source !== ' + file + ') throw Error("Editor ran a different script");',
      'gui-editor-source-verified');
  });
  await PRDC_JSLAB_GUI_TESTER.runCommand(main,
    'delete globalThis.gui_editor_reading; delete globalThis.gui_editor_source;', 'gui-editor-workspace-cleaned');
}, { tags: ['gui', 'integration', 'editor-run-actions'], timeout_ms: 60000 });

tests.add('GUI Live Script runs sections, replaces inline figures and saves results', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const picker = fixtures['live-script-pdf-picker'];
  const control = (...args) => filePickerHostCommand(main, picker, ...args);
  const source = [
    '/// Inputs',
    'var guiLiveInput = 4;',
    'disp("live input ready " + guiLiveInput);',
    '/// Plot',
    'var guiLiveResult = guiLiveInput ** 2;',
    'plot({ x: [0, 1], y: [0, guiLiveResult] });',
    'xlabel("Sample");',
    'title("Live test");',
    '/// 3D Plot',
    'var guiExportPlot = plot({ type: "scatter3d", mode: "lines", x: [0, 1], y: [0, 2], z: [0, 3] });',
    'title("Live 3D test");',
    'const exportTabs = await uitabgroup(guiExportPlot);',
    'const exportFirst = await uitab(exportTabs, { title: "Layout" + " One" });',
    'const exportSecond = await uitab(exportTabs, { title: "Layout" + " Two" });',
    'const exportPanel = await uipanel(exportFirst, { title: "Panel" + " One" });',
    'await uicontrol(exportPanel, { style: "text", label: "Control" + " One" });',
    'await uicontrol(exportSecond, { style: "text", label: "Control" + " Two" });'
  ].join('\n');
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-live-script', source, async (editor, filename) => {
    const file = JSON.stringify(filename);
    const editorCode = '.CodeMirror:not([style*="display: none"]) .CodeMirror-code';
    await editor.waitVisible('body.file-ljsl ' + editorCode);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'var guiLiveFigureCount = Object.keys(jsl.inter.figures.open_figures).length;',
      'live-figure-baseline');
    await editor.click('#run-menu');
    await editor.waitFor(() => {
      const frame = document.querySelector('.live-script-figure iframe');
      const menu = frame?.contentDocument?.getElementById('figure-menu');
      const plot = frame?.contentWindow?.plot?.plot_cont;
      return plot?.layout?.title?.text === 'Live test' && menu?.classList.contains('figure-2d') &&
        frame.contentWindow.getComputedStyle(plot.querySelector('.modebar-container')).display === 'none';
    }, 'inline plot with the Figure menu and hidden Plotly controls', 20000);
    const geometry = await editor.evaluate(() => {
      const frame = document.querySelector('.live-script-figure iframe');
      const [width, height] = win_editor.platform.liveFigureSize();
      const result = getComputedStyle(document.querySelector('.live-script-output'));
      const ruler = getComputedStyle(document.querySelector('.CodeMirror-ruler'));
      return { height: frame.clientHeight, expected: frame.clientWidth * height / width,
        coversRuler: Number(result.zIndex) > Number(ruler.zIndex) && result.backgroundColor.startsWith('rgb(') };
    });
    assert.ok(Math.abs(geometry.height - geometry.expected) <= 2);
    assert.ok(geometry.coversRuler);
    const figure = editor.frame('.live-script-figure iframe');
    await figure.click('#figure-menu-button');
    await figure.waitVisible('#figure-menu-container.active');
    await figure.click('#pan-menu');
    await figure.waitFor(() => plot.plot_cont.layout.dragmode === 'pan', 'Figure toolbar enables pan');
    assert.ok(await editor.evaluate(() => document.querySelector('.live-script-output').textContent.includes('live input ready')));
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(guiLiveResult !== 16 || Object.keys(jsl.inter.figures.open_figures).length !== guiLiveFigureCount) throw Error("Live Script workspace or figure count"); guiLiveInput = 7;',
      'live-workspace-verified');
    await editor.click(editorCode + ' > div:nth-child(3) pre');
    await editor.press('Home');
    await editor.press('End', 8);
    await editor.rightClick(editorCode + ' > div:nth-child(3) pre', { horizontal: 0.1 });
    await editor.click('#live-run-selection');
    await editor.waitFor(() => document.querySelector('.live-script-output')?.textContent.includes('live input ready 7'),
      'only the selected statement reruns');
    await editor.rightClick(editorCode + ' > div:nth-child(5) pre');
    await editor.click('#editor-context-run-section');
    await editor.waitFor(() => document.querySelector('.live-script-figure iframe')?.contentWindow?.plot?.plot_cont?.data?.[0]?.y?.[1] === 49,
      'rerendered inline figure', 20000);
    await editor.click('#save-menu');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'var guiLiveSaved = JSON.parse(readFile(' + file + ', "utf8")); if(guiLiveSaved.outputs.length !== 3 || guiLiveSaved.outputs[2][1][0].figure.data[0].type !== "scatter3d") throw Error("Live Script outputs were not saved");',
      'live-results-saved');
    await PRDC_JSLAB_GUI_TESTER.closeEditorScript(editor, filename);
    await PRDC_JSLAB_GUI_TESTER.openEditorScript(filename);
    await editor.waitFor(() => document.querySelector('.live-script-figure iframe')?.contentWindow?.plot?.plot_cont?.data?.[0]?.y?.[1] === 49,
      'reopened inline figure', 20000);
    const title = await editor.evaluate(() => language.currentString(144));
    await control('prepare', 'save', 'select', title);
    await editor.click('#save-as-menu');
    const pdf = await assert.waitFor(async () => {
      const data = await control('read-save', 'allow-missing');
      return data?.endsWith('%%EOF\n') && data;
    }, 'complete Live Script PDF', 20000);
    assert.ok(pdf.startsWith('%PDF-'));
    assert.ok(/\/Subtype \/Image/.test(pdf));
    const [request] = await control('requests');
    const formats = picker.electron ? request.options.filters.flatMap(filter => filter.extensions) :
      request.options.types.flatMap(type => Object.values(type.accept).flat().map(ext => ext.slice(1)));
    assert.deepEqual(formats, ['ljsl', 'pdf', 'tex']);

    let texPath;
    if(picker.electron) {
      texPath = (await control('paths')).save.replace(/\.pdf$/, '.tex');
      await control('prepare-window', 'save', 'editor', texPath);
    } else {
      await control('prepare-save-extension', 'tex');
    }
    await editor.press('s', 10);
    const tex = await assert.waitFor(async () => {
      const data = texPath ? await editor.evaluate(path => win_editor.platform.fs.existsSync(path) &&
        win_editor.platform.fs.readFileSync(path, 'utf8'), texPath) : await control('read-save', 'allow-missing');
      return typeof data === 'string' && data.endsWith('\\end{document}\n') && data;
    }, 'complete Live Script LaTeX source', 20000);
    assert.ok(tex.includes('\\section*{3D Plot}'));
    assert.equal((tex.match(/\\jslabfigure\{/g) || []).length, 2);
    const layoutLabels = ['Layout One', 'Panel One', 'Control One', 'Layout Two', 'Control Two'];
    const positions = layoutLabels.map(label => tex.indexOf(label.replaceAll(' ', '\\ ')));
    assert.ok(positions.every((position, index) => position >= 0 && (!index || position > positions[index - 1])));
    assert.ok(await editor.evaluate(filename => {
      const manager = win_editor.script_manager;
      return manager.getScriptByTab(manager.active_tab)[0].path === filename;
    }, filename));
  }, '.ljsl');
}, { tags: ['gui', 'integration', 'live-script'], gui_overrides: ['live-script-pdf-picker'], timeout_ms: 75000 });

tests.add('GUI Live Script skips comment-only sections and discards old comment output', async function(assert) {
  const { main } = gui_test_app;
  const header = '/**\n * Example header\n */\n// Introductory comment.';
  const source = [
    header, '', '/// Notes', '//> These are notes only.', '/// Execution',
    '/* Before the call. */ disp("Live code ran"); /* After the call. */'
  ].join('\n');
  const headerKey = JSON.stringify([JSON.stringify(['', header]), 0]);
  const saved = JSON.stringify({
    jslabLiveScript: 1, source, outputs: [[headerKey, [{ type: 'ans', text: 'undefined' }]]]
  });
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-live-comments', saved, async (editor, filename) => {
    await editor.waitVisible('.live-script-narrative');
    assert.deepEqual(await editor.evaluate(() => [...document.querySelectorAll('.live-script-output')]
      .map(row => row.textContent.trim())), []);
    await editor.click('#run-menu');
    await editor.waitFor(() => document.querySelector('.live-script-output')?.textContent.includes('Live code ran'),
      'the executable section runs');
    await editor.waitVisible('.tab.live-script-running', false);
    assert.deepEqual(await editor.evaluate(() => [...document.querySelectorAll('.live-script-output')]
      .map(row => row.textContent.trim())), ['Live code ran']);
    await editor.click('#save-menu');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(JSON.parse(readFile(' + JSON.stringify(filename) + ', "utf8")).outputs.length !== 1) ' +
      'throw Error("Comment-only results were saved");', 'live-comment-output-cleaned');
  }, '.ljsl');
}, { tags: ['gui', 'integration', 'live-script'], timeout_ms: 45000 });

tests.add('GUI Editor creates a new Live Script tab', async function(assert) {
  const { main, editor } = gui_test_app;
  await PRDC_JSLAB_GUI_TESTER.runCommand(main, [
    'var guiLiveExamples = await getExamples();',
    'if(!["liveScript.ljsl", "liveScript3D.ljsl"].every(name => guiLiveExamples.some(file => file.endsWith(name))))',
    '  throw Error("The live script examples are missing");'
  ].join('\n'), 'live-examples-available');
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-live-new-tab', '// Ordinary script', async (_editor, filename) => {
    const code = '.CodeMirror:not([style*="display: none"]) .CodeMirror-code > div:first-child pre';
    const gutterLayout = () => editor.evaluate(() => {
      const cm = win_editor.script_manager.getScriptByTab(win_editor.script_manager.active_tab)[0].code_editor;
      const bounds = cm.getWrapperElement().querySelector('.CodeMirror-gutters').getBoundingClientRect();
      return { left: cm.charCoords({ line: 0, ch: 0 }, 'window').left, gutter: bounds.right, width: bounds.width };
    });
    const original = await gutterLayout();
    await editor.rightClick(code);
    await editor.waitVisible('#new-live-script');
    await editor.waitVisible('#live-run-selection', false);
    await editor.click('#new-script');
    await editor.waitVisible('#new-regular-script');
    await editor.click('#new-live-script-menu');
    await editor.waitVisible('body.file-ljsl ' + code);
    const active = await editor.evaluate(() => {
      const manager = win_editor.script_manager;
      const [script] = manager.getScriptByTab(manager.active_tab);
      return { name: script.name, path: script.path, code: script.code_editor.getValue() };
    });
    assert.ok(active.name.endsWith('.ljsl'));
    assert.equal(active.code, '');
    const liveTab = await editor.evaluate(() => {
      const tab = win_editor.script_manager.active_tab;
      return '.tabs-content .tab:nth-child(' + (Array.from(tab.parentElement.children).indexOf(tab) + 1) + ')';
    });
    await PRDC_JSLAB_GUI_TESTER.activateEditorScript(editor, filename);
    assert.deepEqual(await gutterLayout(), original);
    await editor.click(liveTab);
    const layout = await gutterLayout();
    assert.ok(layout.width > 0 && layout.left >= layout.gutter);
    await editor.click('.tabs-content .tab[active] .tab-close');
    await editor.waitVisible('body.file-ljsl ' + code, false);
    if(active.path) await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'deleteFile(' + JSON.stringify(active.path) + ');', 'gui-live-new-tab-removed');
  });
}, { tags: ['gui', 'integration', 'live-script'], timeout_ms: 45000 });

tests.add('GUI Live Script controls update a figure and run workspace callbacks', async function(assert) {
  const { main } = gui_test_app;
  const source = [
    'var guiLiveControlValue = 2;',
    'var guiLiveControlOptions = {};',
    'var guiLiveControlPlot = plot({ x: [0, 1], y: [0, guiLiveControlValue] });',
    'const inlineTabs = await uitabgroup(guiLiveControlPlot, { title: "Plot settings" });',
    'const inlinePlotTab = await uitab(inlineTabs, { title: "Plot" });',
    'const inlineOptionsTab = await uitab(inlineTabs, { title: "Options" });',
    'const inlinePanel = await uipanel(inlinePlotTab, { title: "Amplitude settings" });',
    'await uicontrol(inlinePanel, { type: "slider", label: "Amplitude", min: 0, max: 4, value: 2 }, value => {',
    '  guiLiveControlValue = value;',
    '  guiLiveControlPlot.update({ y: [0, value] });',
    '});',
    'await uicontrol({ type: "button", label: "Read value" }, async () => {',
    '  await Promise.resolve();',
    '  disp("Amplitude: " + guiLiveControlValue);',
    '});',
    'await uicontrol({ type: "checkbox", label: "Enabled" }, value => { guiLiveControlOptions.enabled = value; });',
    'await uicontrol({ type: "dropdown", label: "Mode", choices: ["Preview", "Record"] }, value => { guiLiveControlOptions.mode = value; });',
    'await uicontrol({ type: "number", label: "Count", min: 0, max: 10, value: 1 }, value => { guiLiveControlOptions.count = value; });',
    'await uicontrol({ type: "text", label: "Name" }, value => { guiLiveControlOptions.name = value; });',
    'await uicontrol({ type: "button", label: "Wait" }, async () => {',
    '  await waitMSeconds(15000);',
    '  guiLiveControlOptions.finished = true;',
    '});',
    'await uicontrol(inlineOptionsTab, { style: "text", label: "Section controls" });',
    'await uicontrol(inlineOptionsTab, { style: "togglebutton", label: "Hold" }, value => { guiLiveControlOptions.hold = value; });'
  ].join('\n');
  await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-live-controls', source, async (editor, filename) => {
    const slider = '.live-script-control input.ui.slider[type=range]';
    const button = '.live-script-control:first-child > button.ui';
    const waitPlot = (value, label) => editor.waitFor(expected =>
      document.querySelector('.live-script-figure iframe')?.contentWindow?.plot?.plot_cont?.data?.[0]?.y?.[1] === expected,
    label, 10000, value);
    await editor.click('#run-menu');
    await editor.waitVisible(slider + ':enabled');
    await waitPlot(2, 'initial inline plot');
    await editor.waitVisible('.ui-layout-tabgroup + .live-script-figure');
    await editor.click(slider);
    await editor.press('End');
    await waitPlot(4, 'slider updates the existing plot');
    await editor.waitVisible('.tab.live-script-running', false);
    await editor.click(button);
    await editor.waitFor(() => document.querySelector('.live-script-output')?.textContent.includes('Amplitude: 4'),
      'button callback writes inline output');
    const applyInput = async action => {
      await action();
      await editor.waitVisible('.tab.live-script-running', false);
    };
    await applyInput(() => editor.click('.live-script-control.checkcont .checkmark'));
    await applyInput(() => editor.selectOption('.live-script-control select', '1'));
    const fill = async (type, value) => {
      await editor.click('.live-script-control input[type=' + type + ']');
      await editor.press('a', 2);
      await editor.type(value);
      await editor.press('Tab');
    };
    await applyInput(() => fill('number', '6'));
    await applyInput(() => fill('text', 'Test run'));
    await editor.click('.live-script-output [role=tab]:nth-child(2)');
    await editor.waitVisible(slider, false);
    await editor.waitVisible('.live-script-output .ui-layout-tab.active .ui-control-label');
    await applyInput(() => editor.click('.live-script-control button[aria-pressed=false]'));
    await editor.waitVisible('.live-script-control button[aria-pressed=true]');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(guiLiveControlValue !== 4 || jsl.inter.figures.getCurrentFigure()) throw Error("Live control or figure scope mismatch");\n' +
      'if(guiLiveControlOptions.enabled !== true || guiLiveControlOptions.mode !== "Record" || ' +
      'guiLiveControlOptions.count !== 6 || guiLiveControlOptions.name !== "Test run" || ' +
      'guiLiveControlOptions.hold !== true) throw Error("Live control values mismatch");',
      'live-controls-workspace');
    await editor.click('#save-menu');
    await PRDC_JSLAB_GUI_TESTER.closeEditorScript(editor, filename);
    await PRDC_JSLAB_GUI_TESTER.openEditorScript(filename);
    await editor.waitVisible(slider + ':disabled');
    assert.equal(await editor.evaluate(slider => document.querySelector(slider).value, slider), '4');
    await editor.click('.live-script-output [role=tab]:nth-child(2)');
    await editor.waitVisible('.live-script-control button[aria-pressed=true]:disabled');
    await editor.click('.live-script-output [role=tab]:first-child');
    await editor.click('#run-menu');
    await editor.waitVisible(slider + ':enabled');
    await editor.waitVisible('.tab.live-script-running', false);
    await editor.click('.live-script-control:nth-child(6) > button');
    await main.waitFor(() => win_main.evaluating, 'the asynchronous control callback starts');
    await editor.press('c', 2);
    await editor.waitVisible(slider + ':disabled');
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(guiLiveControlOptions.finished || jsl.inter.figures.getCurrentFigure()) throw Error("Live control interruption leaked workspace state");',
      'live-controls-interrupted');
    await editor.click('#save-menu');
  }, '.ljsl');
}, { tags: ['gui', 'integration', 'live-script-controls'], timeout_ms: 75000 });
