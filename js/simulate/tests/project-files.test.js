/**
 * @file Shared Simulate project file workflow tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const { withSimulateEditor, withSimulateProject } = require('../../../tester/fixtures/simulate');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

/** Reads the accepted extensions recorded at the native or browser picker boundary. */
function pickerExtensions(request) {
  return globalThis.gui_desktop ? request.options.filters.flatMap(filter => filter.extensions) :
    request.options.types.flatMap(type => Object.values(type.accept).flat().map(extension => extension.slice(1)));
}

if(globalThis.gui_test_app) {
  tests.add('Simulate opens from the toolbar and file browser without loading the solver', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = (...args) => filePickerHostCommand(main, fixtures['simulate-project-picker'], ...args);
    const title = await main.evaluate(() => language.currentString(775));
    await picker('prepare', 'open', 'cancel', title);
    const compilerCache = () => main.evaluate(async () => {
      const name = 'openmodelica-jslab-binary-v1';
      if(!await caches.has(name)) return null;
      return (await (await caches.open(name)).keys()).map(entry => entry.url).sort();
    });
    const before = globalThis.gui_desktop ? null : await compilerCache();
    const verifyEditor = async (editor, controls, file) => {
      await editor.waitVisible('#simulate-library-open');
      const state = await editor.evaluate(() => ({
        controller: win_simulate.constructor.name,
        titleMatchesLanguage: document.title === language.currentString(673),
        path: win_simulate.file_path.replaceAll('\\', '/'),
        solverStarted: Boolean(win_simulate.compiler.worker || win_simulate.compiler_ready)
      }));
      assert.deepEqual(state, { controller: 'PRDC_JSLAB_WIN_SIMULATE', titleMatchesLanguage: true,
        path: file.replaceAll('\\', '/'), solverStarted: false });
      await controls.requestClose();
      await controls.waitClosed();
    };
    await withSimulateEditor(assert, (editor, controls) => verifyEditor(editor, controls, ''));
    const source = 'model OnDemand\nequation\nend OnDemand;\n';
    await withSimulateProject(assert, 'OnDemand', source,
      (open, file) => open((editor, controls) => verifyEditor(editor, controls, file)), {}, { extension: '.JSLMO' });
    assert.deepEqual(await picker('requests'), []);
    if(!globalThis.gui_desktop) assert.deepEqual(await compilerCache(), before);
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'cancelling the system project picker rejects the workspace command',
      fun: async function(assert) {
        const cancelled = jsl.inter.lang.currentString(776);
        await assert.rejects(() => simulate(undefined, { run: true }), error => error.message === cancelled);
      }
    }, assert);
    const [request, ...extra] = await picker('requests');
    assert.equal(request.kind, 'open');
    assert.deepEqual(extra, []);
    assert.deepEqual(pickerExtensions(request), ['jslmo']);
  }, { tags: ['gui', 'simulate', 'simulate-project-files'], timeout_ms: 55000,
    gui_overrides: ['simulate-project-picker'] });

  tests.add('Ctrl+C cancels a pending Simulate project picker before it opens the editor', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const tester = PRDC_JSLAB_GUI_TESTER;
    const picker = (...args) => filePickerHostCommand(main, fixtures['simulate-project-picker'], ...args);
    const requests = fixtures['simulate-request-observation'];
    const hasEditor = async () => {
      if(!globalThis.gui_desktop) {
        return main.evaluate(() => jslab_web.window_manager.windows.has('simulate-window'));
      }
      const response = await fetch('http://127.0.0.1:' + gui_desktop_port + '/json/list');
      return (await response.json()).some(target => target.url.endsWith('/simulate.html'));
    };
    assert.equal(await hasEditor(), false);
    const title = await main.evaluate(() => language.currentString(775));
    await picker('prepare', 'open', 'defer', title);
    await picker('seed', JSON.stringify({ format: 'JSLAB Simulate', version: 1,
      source: 'model CancelledPicker\nend CancelledPicker;' }));
    await main.click('#command-window-input-container .CodeMirror');
    await tester.submitCommand(main, 'await simulate(undefined, {run:true});');
    let opening;
    try {
      await assert.waitFor(async () => (await picker('requests')).some(request => request.kind === 'open'),
        'the Simulate command reaches the file picker');
      opening = (await requests.status()).open[0];
      assert.ok(opening?.id);
      assert.deepEqual(opening, { id: opening.id });
      assert.equal(await requests.cancel(opening.id + '-other'), false);
      if(globalThis.gui_desktop) assert.equal(await requests.cancel(opening.id, { fromMain: true }), false);
      assert.deepEqual((await requests.status()).open, [opening]);
      await main.press('c', 2);
      await assert.waitFor(async () => (await requests.status()).cancel.some(request => request.id === opening.id && request.result === true),
        'Ctrl+C cancels the owning Simulate request while the picker is still pending');
      assert.equal(await requests.cancel(opening.id), false);
      assert.deepEqual((await requests.status()).open, [opening]);
    } finally {
      await picker('release', 'open');
    }
    await assert.waitFor(async () => (await requests.status()).open.some(request => request.id === opening.id && request.result === false),
      'the late file selection settles as a cancelled request');
    assert.equal(await requests.cancel(opening.id), false);
    assert.equal(await hasEditor(), false);
    const { open: files } = await picker('paths');
    await tester.runWorkspaceTest({
      name: 'the Command Window accepts input after a cancelled Simulate picker',
      fun: function(assert, files, desktop) {
        for(const filename of files) {
          if(!desktop && existFile(filename)) deleteFile(filename);
          assert.equal(existFile(filename), desktop);
        }
      }
    }, assert, files, Boolean(globalThis.gui_desktop));
  }, { tags: ['gui', 'simulate', 'simulate-project-files'], timeout_ms: 55000,
    gui_overrides: ['simulate-project-picker', 'simulate-request-observation'] });

  tests.add('Simulate imports Modelica source through its project picker and saves a portable copy', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = (...args) => filePickerHostCommand(main, fixtures['simulate-modelica-picker'], ...args);
    const { open: [file], save } = await picker('paths');
    const source = 'model ImportedSource\n  parameter Real gain=4 "Imported value";\n' +
      '  parameter Real angle=from_deg(30) "Imported angle";\nequation\nend ImportedSource;\n';
    await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
      name: 'the Simulate command rejects unsupported or missing project paths',
      workspace_directory: {},
      fun: async function(assert, directory) {
        const unsupported = pathJoin(directory, 'unsupported.txt');
        assert.equal(writeFile(unsupported, 'model Unsupported\nequation\nend Unsupported;'), true);
        const expected = jsl.inter.lang.currentString(674);
        for(const candidate of [unsupported, pathJoin(directory, 'missing.jslmo')]) {
          await assert.rejects(() => simulate(candidate, { run: false }), error => error.message === expected);
        }
        const invalidLibrary = pathJoin(directory, 'invalid-library.jslmo');
        assert.equal(writeFile(invalidLibrary, JSON.stringify({
          format: 'JSLAB Simulate', version: 1, source: 'model ImportFixture\nend ImportFixture;\n',
          libraries: [{ id: 'test_library', entry: 'package.mo', roots: ['External'], files: [
            { path: 'package.mo', data: 'cGFja2FnZSBFeHRlcm5hbCBlbmQgRXh0ZXJuYWw7' },
            { path: 'Resources/../data.txt', data: 'c2FtcGxl' }
          ] }]
        })), true);
        await assert.rejects(() => simulate(invalidLibrary, { run: false }), /Invalid project library file/);
      }
    }, assert);
    let saved;
    try {
      await withSimulateEditor(assert, async editor => {
        const readProject = () => editor.evaluate(() => ({ source: win_simulate.editor.getValue(), path: win_simulate.file_path,
          suggested: win_simulate.suggested_file_path }));
        const before = await readProject();
        if(globalThis.gui_desktop) await picker('prepare-window', 'open', 'simulate', file);
        else await picker('prepare', 'open', 'select');
        await picker('seed', 'model MissingEnd\n  parameter Real gain=;');
        await editor.click('#simulate-open');
        await editor.waitFor(() => win_simulate.output.querySelector('.error')?.textContent.trim(), 'the malformed Modelica file is rejected');
        assert.deepEqual(await readProject(), before);

        await picker('seed', source);
        await editor.click('#simulate-open');
        await editor.waitFor(() => win_simulate.model?.name === 'ImportedSource', 'the corrected Modelica source opens');
        assert.deepEqual(await readProject(), { source, path: '', suggested: file.replace(/\.mo$/, '.jslmo') });
        await editor.click('#simulate-parameters-menu');
        const angle = '#simulate-parameters .simulate-parameter:nth-child(3) [data-field="value"]';
        await editor.waitVisible(angle);
        assert.equal(await editor.evaluate(angle => document.querySelector(angle).value, angle), '((30) * pi / 180)');
        await editor.press('Escape');
        await editor.waitVisible('#simulate-parameters-dialog', false);
        const request = (await picker('requests')).find(request => request.kind === 'open');
        assert.deepEqual(pickerExtensions(request).sort(), ['jslmo', 'mo']);

        if(globalThis.gui_desktop) await picker('prepare-window', 'save', 'simulate', save);
        else await picker('prepare', 'save', 'select');
        await editor.click('#simulate-save');
        saved = await editor.waitFor(() => win_simulate.file_path, 'the imported source is saved as a separate project');
        assert.ok(saved.endsWith('.jslmo') && saved !== file);
      });
      const command = 'await simulate(' + JSON.stringify(file) + ', {run:false});';
      await withSimulateEditor(assert, async editor => {
        await editor.waitFor(() => win_simulate.model?.name === 'ImportedSource', 'the workspace command opens the Modelica source');
        assert.equal(await editor.evaluate(() => win_simulate.editor.getValue()), source);
      }, main => PRDC_JSLAB_GUI_TESTER.runCommand(main, command, 'modelica-source-command-finished'));
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the imported source and native project use real workspace files',
        fun: function(assert, file, saved, source) {
          assert.equal(readFile(file, 'utf8'), source);
          const project = JSON.parse(readFile(saved, 'utf8'));
          assert.equal(project.format, 'JSLAB Simulate');
          assert.equal(project.version, 1);
          assert.equal(project.source, source);
          assert.deepEqual(project.parameter_bindings, []);
          assert.deepEqual(project.component_bindings, []);
        }
      }, assert, file, saved, source);
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'remove the imported fixture and its saved portable copy',
        fun: function(assert, files) {
          for(const filename of files) {
            if(existFile(filename)) deleteFile(filename);
            assert.equal(existFile(filename), false);
          }
        }
      }, assert, [file, saved].filter(Boolean));
    }
  }, { tags: ['gui', 'simulate', 'simulate-project-files'], timeout_ms: 65000,
    gui_overrides: ['simulate-modelica-picker'] });
}
