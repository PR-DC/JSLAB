/**
 * @file JSLAB docs submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

var tests = new PRDC_JSLAB_TESTS();

if(globalThis.gui_test_app) {
  tests.add('Command Window searches installed help and prints sorted documentation matches', async function(assert) {
    const matchesOutput = line => line.includes('pathJoin - Joins all given path segments');
    await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async output => {
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'read the installed documentation and search for path functions',
        fun: function(assert) {
          const index = helpToJSON();
          const original = JSON.stringify(index);
          assert.ok(index.global.basic.disp && index.lib.mat.eye);
          const display = help('disp');
          assert.deepEqual([display.type, display.category, display.name], ['global', 'basic', 'disp']);
          const identity = doc('mat.eye');
          assert.deepEqual([identity.type, identity.category, identity.name], ['lib', 'mat', 'eye']);
          const complexHelp = help('isComplex');
          assert.deepEqual([complexHelp.type, complexHelp.category, complexHelp.name], ['global', 'mathjs', 'isComplex']);
          assert.equal(isComplex(complex(3, 4)), true);
          assert.equal(documentation('path', 'category').pathJoin.name, 'pathJoin');

          const query = 'joins all given path segments';
          const matches = documentationSearch(query);
          assert.equal(matches.pathJoin.category, 'path');
          assert.deepEqual(helpSearch(query), matches);
          assert.deepEqual(docSearch(query), matches);
          const lines = lookfor('path segments');
          const names = lines.map(line => line.split(' - ')[0]);
          assert.ok(names.includes('pathJoin'));
          assert.deepEqual(names, [...names].sort());
          assert.equal(JSON.stringify(helpToJSON()), original);
        }
      }, assert);
      await assert.waitFor(() => output.some(matchesOutput), 'lookfor prints its path search matches');
    });
  }, { tags: ['gui', 'docs-command-window'], timeout_ms: 20000 });

  tests.add('Command Window reports invalid documentation requests and still opens valid help', async function(assert) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    const { main } = gui_test_app;
    for(const command of ["help('guiMissingLibrary.fn')", "source('guiMissingLibrary.fn')", "await docGraph('guiMissingLibrary.fn')", "lookfor(' ')"]) {
      await tester.submitCommand(main, command);
      await main.waitFor(() => !win_main.evaluating, 'the invalid documentation command completes');
    }
    await tester.runWorkspaceTest({
      name: 'open valid documentation after the errors',
      fun: function(assert) { assert.equal(help('disp').name, 'disp'); }
    }, assert);
  }, { tags: ['gui', 'docs-command-window'], expected_command_errors: [
    /^Error: @help: .*guiMissingLibrary\.fn/m, /^Error: @source: .*guiMissingLibrary\.fn/m,
    /^Error: @docGraph: .*guiMissingLibrary\.fn/m, /^Error: @lookfor: expected a search query\./m
  ], timeout_ms: 30000 });

  tests.add('Documentation graph opens and navigates through its rendered nodes', async function(assert) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    const graph = await tester.runWorkspaceTest({
      name: 'open the real documentation graph', return_value: true, timeout_ms: 25000,
      fun: async function() {
        await docGraph('help');
        const window = jsl.inter.windows.gcw();
        return { wid: window.wid, title: window.dom.title };
      }
    }, assert);
    try {
      await tester.withManagedWindow(graph.wid, graph.title, async surface => {
        const selector = '#graph svg';
        const nodes = () => surface.evaluate(selector => [...document.querySelectorAll(selector + ' .nodeLabel')]
          .map(label => label.textContent.trim()), selector);
        await surface.waitVisible(selector);
        const desktop = globalThis.gui_desktop;
        const destination = desktop ? 'helpToJSON' : 'help';
        const before = await nodes();
        assert.equal(before[0], 'help');
        if(desktop) assert.ok(before.includes(destination));
        else assert.deepEqual(before, ['help']);
        const original = await surface.evaluate(selector => document.querySelector(selector).id, selector);
        const node = name => surface.evaluate((selector, name) => {
          const label = [...document.querySelectorAll(selector + ' .nodeLabel')].find(label => label.textContent.trim() === name);
          return '#' + CSS.escape(label.closest('.node').id);
        }, selector, name);
        await surface.click(await node(destination));
        await surface.waitFor((selector, original, destination) => {
          const svg = document.querySelector(selector);
          return svg && svg.id !== original && svg.querySelector('.nodeLabel')?.textContent.trim() === destination;
        }, 'the selected help topic becomes the root of the rendered graph', 15000, selector, original, destination);
        assert.equal((await nodes())[0], destination);

        const current = await surface.evaluate(selector => document.querySelector(selector).id, selector);
        await tester.runWorkspaceTest({ name: 'release the earlier workspace graph listeners',
          fun: function() { jsl.inter.execution.clearWorkspaceResources(); }
        }, assert);
        await surface.click(await node(destination));
        const after = await surface.evaluate(async selector => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return document.querySelector(selector).id;
        }, selector);
        assert.equal(after, current, 'the earlier graph stops handling navigation after workspace cleanup');
      });
    } finally {
      await tester.runWorkspaceTest({ name: 'close the documentation graph',
        fun: async function(assert, wid) {
          assert.equal(await closeWindow(wid), true);
          assert.equal(getWindow(wid), false);
        }
      }, assert, graph.wid);
    }
  }, { tags: ['gui', 'docs-command-window'], timeout_ms: 60000 });

  tests.add('Documentation source opens the current method line in the Editor', async function(assert) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    const { editor } = gui_test_app;
    const filename = await tester.runWorkspaceTest({
      name: 'open source with a stale line in the documentation index', return_value: true,
      fun: function() {
        const entry = jsl.inter.docs._docs.global.docs.help;
        const line = entry.source_lineno;
        try {
          entry.source_lineno = 1;
          source('help');
        } finally {
          entry.source_lineno = line;
        }
        return pathJoin(jsl.app_path, 'js', 'sandbox', entry.source_filename);
      }
    }, assert);
    try {
      const current = await editor.waitFor(filename => {
        const [script] = globalThis.win_editor?.script_manager.getScriptByPath(filename) || [];
        const code = script?.code_editor;
        if(!code) return false;
        const line = code.getCursor().line;
        return /^\s*help\(name, type\)/.test(code.getLine(line)) && line;
      }, 'the Editor highlights the current help definition', 10000, filename);
      assert.ok(current > 0);
    } finally {
      const close = await editor.evaluate(filename => {
        const [script] = globalThis.win_editor?.script_manager.getScriptByPath(filename) || [];
        if(script) return '.tab[title=' + CSS.escape(script.tab.title) + '] .tab-close';
      }, filename);
      if(close) {
        await editor.click(close);
        await editor.waitFor(filename => !win_editor.script_manager.getScriptByPath(filename)?.[0],
          'the source tab closes', 5000, filename);
      }
    }
  }, { tags: ['gui', 'docs-source-editor'], gui_requires: ['installed-source-files'], timeout_ms: 25000 });
}

exports.MODULE_TESTS = tests;
