/**
 * @file Workspace rows, file navigation, saved paths and command history
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
var tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const bar = '#folder-navigation-container ';
  const address = bar + '.address-line';
  const tree = '#file-browser-cont';
  const actions = '#file-browser-context-menu';
  const options = { tags: ['gui', 'file-browser-navigation'], timeout_ms: 50000 };

  const waitDirectory = (main, directory) => main.waitFor(directory => {
    const { current_path } = win_main.folder_navigation;
    return win_main.platform.pathEqual(current_path, directory);
  }, 'the current directory is ' + directory, 10000, directory);

  const submitDirectory = async (main, directory, blur = false) => {
    await main.waitFor(directory => win_main.platform.fs.lstatSync(directory, { throwIfNoEntry: false })?.isDirectory(),
      'the file-browser host sees the workspace directory ' + directory, 10000, directory);
    await main.fill(address, directory);
    await main.waitFor((address, directory) => document.activeElement === document.querySelector(address) &&
      document.querySelector(address).value === directory, 'the address field holds the entered directory', 5000, address, directory);
    if(blur) await main.click('#command-window-input-container .CodeMirror');
    else await main.press('Enter');
    await waitDirectory(main, directory);
  };

  const waitFileTree = (main, directory) => main.waitFor(directory => {
    const listing = document.querySelector('#file-browser-cont > ul');
    return listing && win_main.platform.pathEqual(listing.getAttribute('path'), directory.replaceAll('\\', '/')) &&
      !$(listing).is(':animated');
  }, 'the file browser finishes showing the selected directory', 10000, directory);

  const enterDirectory = async (main, directory, blur = false) => {
    await submitDirectory(main, directory, blur);
    await waitFileTree(main, directory);
  };

  const readNavigation = main => main.evaluate(() => {
    const nav = win_main.folder_navigation;
    return { current: nav.current_path, history: nav.path_history, index: nav.i_path_history, saved: nav.saved_paths };
  });

  const restoreNavigation = (main, previous) => main.evaluate(previous => {
    const { gui, folder_navigation: nav, file_browser } = win_main;
    if($('#paths-container').is(':visible')) gui.closePathsMenu();
    file_browser.hideContextMenu();
    for(const path of nav.saved_paths.slice()) if(!previous.saved.includes(path)) nav.removePath(path);
    nav.path_history = previous.history;
    nav.setPath(previous.current, previous.index);
  }, previous);

  const withFileTree = (assert, name, create, verify) => PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name, fun: create, workspace_directory: {
      async verify(assert, paths) {
        const { main } = gui_test_app;
        const previous = await readNavigation(main);
        try {
          await verify(assert, paths);
        } finally {
          await restoreNavigation(main, previous);
        }
      }
    }
  }, assert);

  const entrySelector = (main, filename) => main.evaluate(filename =>
    '#file-browser-cont li[path=' + CSS.escape(filename.replaceAll('\\', '/')) + ']', filename);

  tests.add('Folder navigation keeps the address, history, breadcrumbs and saved paths in sync', async function(assert) {
    const { main } = gui_test_app;
    await withFileTree(assert, 'create a folder and a bookmark target', function(assert, directory) {
      const nested = pathJoin(directory, 'nested');
      const bookmarkFile = pathJoin(nested, 'bookmark.txt');
      assert.equal(mkdir(nested), true);
      assert.equal(writeFile(bookmarkFile, 'visible through the saved directory'), true);
      return { directory, nested, bookmarkFile };
    }, async (assert, { directory, nested, bookmarkFile }) => {
      await enterDirectory(main, directory);
      const validated = await main.evaluate((directory, bookmarkFile) => {
        const { folder_navigation: navigation, platform } = win_main;
        const withSeparator = directory + platform.path.sep;
        return {
          added: navigation.addPathSep(directory), kept: navigation.addPathSep(withSeparator), withSeparator,
          existingDirectory: navigation.checkDirectory(directory), existingFile: navigation.checkFile(bookmarkFile),
          fileIsDirectory: navigation.checkDirectory(bookmarkFile),
          missingFile: navigation.checkFile(platform.path.join(directory, 'missing-file.jsl'))
        };
      }, directory, bookmarkFile);
      assert.deepEqual(validated, { added: validated.withSeparator, kept: validated.withSeparator,
        withSeparator: validated.withSeparator, existingDirectory: true, existingFile: true, fileIsDirectory: false, missingFile: false });
      const documents = await main.evaluate(() => win_main.app.documents_path);
      await main.fill(address, bookmarkFile);
      await main.press('Enter');
      await waitDirectory(main, documents);
      await main.waitVisible('#script-path-container', false);
      await enterDirectory(main, directory);
      await main.click('#command-window-input-container .CodeMirror');
      await main.evaluate(address => document.querySelector(address).focus(), address);
      const selection = await main.evaluate(address => {
        const input = document.querySelector(address);
        return [input.selectionStart, input.selectionEnd, input.value.length];
      }, address);
      assert.deepEqual(selection, [0, selection[2], selection[2]]);
      assert.ok(selection[2] > 0);
      if(!globalThis.gui_desktop) {
        await main.fill(address, nested);
        await main.evaluate(directory => {
          jslab_web.bridge.writeWorkspaceTextSync(directory + '/background-write.txt', 'workspace file published');
          return jslab_web._refreshWorkspaceList();
        }, directory);
        assert.equal(await main.evaluate(address => document.querySelector(address).value, address), nested);
        await waitDirectory(main, directory);
      }
      await enterDirectory(main, nested, true);
      for(const [button, destination] of [['previous-folder', directory], ['next-folder', nested], ['up-folder', directory]]) {
        await main.click(bar + '.' + button);
        await waitDirectory(main, destination);
      }
      await enterDirectory(main, nested);
      await main.click('#command-window-input-container .CodeMirror');
      await main.click('#save-path');
      await main.waitVisible('#save-path.saved');
      await main.click('#save-path');
      await main.waitVisible('#save-path.saved', false);
      await main.click('#save-path');
      await main.waitVisible('#save-path.saved');
      await enterDirectory(main, directory, true);
      const separator = await main.evaluate(() => win_main.platform.path.sep);
      const location = nested + separator;
      const bookmark = await main.evaluate(location => {
        const paths = win_main.folder_navigation.saved_paths;
        return '#paths-container .page-panel ul li:nth-child(' + (paths.indexOf(location) + 1) + ')';
      }, location);
      await main.click('#paths-menu');
      await main.click(bookmark);
      await main.waitVisible('#paths-container', false);
      await waitDirectory(main, nested);
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'the real workspace receives the selected current folder and saved path',
        fun: function(assert, location) {
          assert.equal(jsl.current_path, location);
          assert.ok(jsl.saved_paths.includes(location));
        }
      }, assert, location);
      const parent = bar + '.current-address .folder[title=' + await main.evaluate(directory => CSS.escape(directory), directory) + ']';
      await main.click(parent);
      await waitDirectory(main, directory);
      await main.click('#paths-menu');
      await main.hover(bookmark);
      await main.click(bookmark + ' .remove-path');
      await main.click('#paths-close');
      await main.waitVisible('#paths-container', false);
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'removing the bookmark also removes the sandbox search path',
        fun: function(assert, location) { assert.equal(jsl.saved_paths.includes(location), false); }
      }, assert, location);
      if(!globalThis.gui_desktop) {
        assert.equal(await main.evaluate(location => win_main.platform.store.get('saved_paths', []).includes(location), location), false);
      }

      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'workspace path commands update the file browser and saved search paths',
        fun: function(assert, directory, nested) {
          cd(directory);
          assert.ok(ls().includes('nested'));
          savePath(nested);
          assert.equal(jsl.pathResolve('bookmark.txt'), pathJoin(nested, 'bookmark.txt'));
        }
      }, assert, directory, nested);
      await waitDirectory(main, directory);
      await main.waitFor(location => win_main.folder_navigation.saved_paths.includes(location),
        'the Main window sees the search path added from the workspace', 10000, location);
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'remove a search path from the workspace',
        fun: function(assert, nested) { removePath(nested); }
      }, assert, nested);
      await main.waitFor(location => !win_main.platform.store.get('saved_paths', []).includes(location),
        'the workspace removal also clears the persisted search path', 10000, location);
    });
  }, options);

  tests.add('Folder picker cancellation preserves the current directory and selection shows the actual files', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = fixtures['file-picker'];
    const control = (...args) => filePickerHostCommand(main, picker, ...args);
    const { directory } = await control('paths');
    const original = await readNavigation(main);
    const title = await main.evaluate(() => language.currentString(148));
    try {
      await control('seed-directory', 'nested/second.txt', 'nested picker file');
      await control('seed-directory', 'empty', null);
      await control('prepare', 'directory', 'cancel', title);
      await main.click(bar + '.open-folder');
      await assert.waitFor(async () => (await control('requests')).length === 1, 'the first folder picker is canceled');
      await waitDirectory(main, original.current);
      await control('prepare', 'directory', 'select', title);
      await main.click(bar + '.open-folder');
      await waitDirectory(main, directory);
      await main.waitVisible(tree + ' > ul > li.file');
      assert.equal(await main.evaluate(() => document.querySelector('#file-browser-cont > ul > li.file > span').textContent), 'first.txt');
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'the selected folder retains its nested file and empty directory',
        fun: function(assert, directory) {
          assert.equal(readFile(pathJoin(directory, 'first.txt'), 'utf8'), 'first file');
          assert.equal(readFile(pathJoin(directory, 'nested', 'second.txt'), 'utf8'), 'nested picker file');
          assert.equal(existDirectory(pathJoin(directory, 'empty')), true);
        }
      }, assert, directory);
    } finally {
      await restoreNavigation(main, original);
      if(!picker.electron) {
        const folder = JSON.stringify(directory);
        await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'if(existDirectory(' + folder + ')) deleteDir(' + folder + ');',
          'imported-folder-picker-tree-removed');
      }
    }
  }, { ...options, gui_overrides: ['file-picker'] });

  tests.add('Web file browser imports real local files and folders into persistent workspace storage', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const files = fixtures['file-input-sources'];
    const button = '#file-browser-import-button';
    const menu = '#file-browser-import-menu';
    const script = 'gui-browser-import.jsl';
    const folder = 'gui-browser-import-folder';
    const nestedFile = folder + '/nested/data.txt';
    const original = await readNavigation(main);
    const localScript = await files.write(script, '// imported from the file browser');
    await files.write(nestedFile, 'nested browser import');
    try {
      await enterDirectory(main, '/workspace/');
      await main.click(button);
      await main.waitVisible(menu);
      await main.click('#command-window-input-container .CodeMirror');
      await main.waitVisible(menu, false);

      await main.click(button);
      await main.chooseFiles('#file-browser-import-files-action', [localScript]);
      await main.waitVisible(await entrySelector(main, '/workspace/' + script));
      await main.click(button);
      await main.chooseFiles('#file-browser-import-folder-action', [files.directory(folder)]);
      await main.waitVisible(await entrySelector(main, '/workspace/' + folder));

      const persisted = relative => main.evaluate(async relative => {
        const names = relative.split('/');
        const name = names.pop();
        const storage = await navigator.storage.getDirectory();
        let directory = await storage.getDirectoryHandle('workspace');
        for(const part of names) directory = await directory.getDirectoryHandle(part);
        return (await (await directory.getFileHandle(name)).getFile()).text();
      }, relative);
      assert.equal(await persisted(script), '// imported from the file browser');
      assert.equal(await persisted(nestedFile), 'nested browser import');
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'the visible workspace reads both imported paths',
        fun: function(assert, script, nestedFile) {
          assert.equal(readFile('/workspace/' + script, 'utf8'), '// imported from the file browser');
          assert.equal(readFile('/workspace/' + nestedFile, 'utf8'), 'nested browser import');
        }
      }, assert, script, nestedFile);
    } finally {
      await restoreNavigation(main, original);
      const file = JSON.stringify('/workspace/' + script);
      const directory = JSON.stringify('/workspace/' + folder);
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'if(existFile(' + file + ')) deleteFile(' + file + ');' +
        'if(existDirectory(' + directory + ')) deleteDir(' + directory + ');', 'gui-browser-import-cleaned');
    }
  }, { tags: ['gui', 'file-browser-import'], gui_requires: ['browser-file-input-fallback'],
    gui_overrides: ['browser-file-input-fallback', 'file-input-sources'], timeout_ms: 50000 });

  tests.add('Web file browser lists new files once and skips refreshes for content-only writes', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const files = fixtures['web-workspace-file-observation'];
    const commands = PRDC_JSLAB_GUI_TESTER;
    await withFileTree(assert, 'prepare a directory for real writes', function(assert, directory) { return directory; },
      async (assert, directory) => {
        await enterDirectory(main, directory);
        const file = directory + '/written.txt';
        const before = await files.treeCounts();
        await commands.runWorkspaceTest({
          name: 'create and rewrite a file from a workspace command',
          fun: function(assert, file) {
            assert.equal(writeFile(file, 'first'), true);
            for(let i = 0; i < 20; i++) {
              assert.equal(writeFile(file, String(i)), true);
              assert.equal(writeFile(file, Uint8Array.of(65)), true);
            }
            assert.equal(readFile(file, 'utf8'), 'A');
          }
        }, assert, file);
        await main.waitVisible(await entrySelector(main, file));
        const created = await files.treeCounts();
        assert.equal(created.refreshRequests - before.refreshRequests, 1);
        assert.equal(created.treeUpdates - before.treeUpdates, 1);

        const burst = Array.from({ length: 24 }, (_, index) => directory + '/burst-' + index + '.txt');
        await files.publishTextBatch(burst, 'published through the workspace host');
        const published = await files.treeCounts();
        assert.equal(published.treeUpdates - created.treeUpdates, 1);
        await main.waitFor(paths => paths.every(path =>
          document.querySelector('#file-browser-cont li[path=' + CSS.escape(path) + ']')), 'the rendered tree lists the whole burst', 10000, burst);
      });
  }, { tags: ['gui', 'file-browser-refresh'], gui_requires: ['browser-workspace-file-transport'],
    gui_overrides: ['web-workspace-file-observation'], timeout_ms: 50000 });

  tests.add('File browser expands a real folder, opens a script, refreshes and removes only the selected file', async function(assert, fixtures) {
    const { main, editor } = gui_test_app;
    const reads = fixtures['directory-read-gate'];
    await withFileTree(assert, 'create the file browser tree', function(assert, directory) {
      const nested = pathJoin(directory, 'nested');
      const script = pathJoin(nested, 'example.jsl');
      const removed = pathJoin(nested, 'a-remove.js');
      const kept = pathJoin(nested, 'b-keep.txt');
      assert.equal(mkdir(nested), true);
      writeFile(script, '// opened from the file browser');
      writeFile(removed, 'module.exports = 42;');
      writeFile(kept, 'keep this file');
      for(let index = 0; index < 45; index++) writeFile(pathJoin(nested, 'row-' + index + '.txt'), '');
      return { directory, nested, script, removed, kept };
    }, async (assert, { directory, nested, script, removed, kept }) => {
      const branch = await entrySelector(main, nested);
      const scriptRow = await entrySelector(main, script);
      const removedRow = await entrySelector(main, removed);
      await enterDirectory(main, directory);
      await main.click(branch + ' > .expend');
      await main.waitVisible(branch + ' > .expend.expended');
      await main.waitVisible(scriptRow);
      await main.click(branch + ' > .expend');
      await main.waitVisible(scriptRow, false);
      await main.doubleClick(branch + ' > span');
      await waitDirectory(main, nested);
      await waitFileTree(main, nested);
      await main.doubleClick(scriptRow + ' > span');
      const tab = await editor.evaluate(script => '.tab[title=' + CSS.escape(script) + ']', script);
      try {
        await editor.waitVisible(tab + '[active]');
        assert.equal(await editor.evaluate(script => win_editor.script_manager.getScriptByPath(script)[0].code_editor.getValue(), script),
          '// opened from the file browser');
      } finally {
        if(await editor.evaluate(tab => !!document.querySelector(tab), tab)) await editor.click(tab + ' .tab-close');
        if(!globalThis.gui_desktop) {
          const editorWindow = '[data-window-id="jslab-web-editor"]';
          await main.click(editorWindow + ' .web-window-actions .close');
          await main.waitVisible(editorWindow, false);
        }
      }
      await reads.hold('refresh', nested);
      if(globalThis.gui_desktop) {
        await main.click('#file-browser-options .refresh');
      } else {
        await main.evaluate(nested => jslab_web.bridge.writeWorkspaceTextSync(nested + '/refreshed.txt', 'new workspace entry'), nested);
      }
      await reads.wait('refresh');
      const refresh = await reads.release('refresh');
      assert.ok(refresh.names.includes('example.jsl'));
      if(!globalThis.gui_desktop) assert.ok(refresh.names.includes('refreshed.txt'));
      await main.waitVisible(removedRow);
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'load the selected module before deleting it from the file browser',
        fun: function(assert, removed) { assert.equal(require(removed), 42); }
      }, assert, removed);
      const openActions = async () => {
        await main.hover(removedRow + ' > span');
        await main.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await main.rightClick(removedRow + ' > span');
        await main.waitVisible(actions);
        assert.equal(await main.evaluate(() => win_main.file_browser.context_path), removed);
      };
      for(const dismiss of [() => main.press('Escape'), () => main.click('#command-window-input-container .CodeMirror'),
        () => main.evaluate(() => {
          const viewport = document.getElementById('file-browser');
          viewport.scrollTop = viewport.scrollTop ? 0 : viewport.scrollHeight;
        })]) {
        await openActions();
        await dismiss();
        await main.waitVisible(actions, false);
      }
      await openActions();
      await main.click('#file-browser-context-remove');
      await main.waitFor(removed => !win_main.platform.fs.existsSync(removed), 'the selected file is deleted', 5000, removed);
      await main.waitVisible(removedRow, false);
      await main.waitVisible(await entrySelector(main, kept));
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'the selected file alone was removed from the actual directory',
        fun: function(assert, removed, kept, browser) {
          assert.equal(existFile(removed), false);
          if(browser) assert.throws(() => require(removed), /Module not found in worker workspace/);
          assert.equal(readFile(kept, 'utf8'), 'keep this file');
        }
      }, assert, removed, kept, !globalThis.gui_desktop);
    });
  }, { ...options, gui_overrides: ['directory-read-gate'] });

  tests.add('File browser ignores late listings from an old directory and from a branch the user collapsed', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const reads = fixtures['directory-read-gate'];
    await withFileTree(assert, 'create independent folder listings and a branch', function(assert, directory) {
      const first = pathJoin(directory, 'first');
      const missing = pathJoin(directory, 'soon-missing');
      const current = pathJoin(directory, 'current');
      const nested = pathJoin(current, 'nested');
      for(const folder of [first, missing, current, nested]) assert.equal(mkdir(folder), true);
      writeFile(pathJoin(first, 'stale.txt'), 'old directory');
      writeFile(pathJoin(current, 'current.txt'), 'current directory');
      writeFile(pathJoin(nested, 'branch.txt'), 'nested branch');
      return { first, missing, current, nested, branchFile: pathJoin(nested, 'branch.txt') };
    }, async (assert, { first, missing, current, nested, branchFile }) => {
      await reads.hold('old results', first);
      await submitDirectory(main, first);
      await reads.wait('old results');
      await reads.hold('old failure', missing);
      await submitDirectory(main, missing);
      await reads.wait('old failure');
      await enterDirectory(main, current);
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'deleteDir(' + JSON.stringify(missing) + ');', 'old-browser-directory-removed');
      assert.ok((await reads.release('old failure')).error);
      assert.deepEqual((await reads.release('old results')).names, ['stale.txt']);
      const root = await main.evaluate(() => [...document.querySelectorAll('#file-browser-cont > ul')].map(row => row.getAttribute('path')));
      assert.deepEqual(root, [current.replaceAll('\\', '/') + '/']);

      const branch = await entrySelector(main, nested);
      const branchItem = await entrySelector(main, branchFile);
      const expand = branch + ' > .expend';
      await reads.hold('collapsed branch', nested);
      await main.click(expand);
      await reads.wait('collapsed branch');
      await main.click(expand);
      assert.deepEqual((await reads.release('collapsed branch')).names, ['branch.txt']);
      assert.equal(await main.evaluate(branch => !!document.querySelector(branch + ' > ul'), branch), false);
      await main.click(expand);
      await main.waitVisible(branchItem);
      await main.click(expand);
      await main.waitVisible(branchItem, false);
    });
  }, { ...options, gui_overrides: ['directory-read-gate'] });

  tests.add('Workspace row actions enter or evaluate the variable and preserve a draft when opening Inspector', async function(assert) {
    const { main } = gui_test_app;
    const variable = 'gui_workspace_selected';
    const row = '#workspace .row[variable="' + variable + '"]';
    const menu = '#workspace-context-menu';
    const search = '#workspace-search';
    const input = () => main.evaluate(() => win_main.command_window.code_input.getValue());
    const draft = '// retain this draft during inspection';
    const original = await input();
    const previousSearch = await main.evaluate(search => document.querySelector(search).value, search);
    try {
      if(previousSearch.length) await main.fill(search, '');
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var gui_workspace_selected = 413;\n' +
        'for(let index = 0; index < 45; index++) globalThis["gui_workspace_scroll_" + index] = index;',
      'workspace-selected-value-created');
      await main.waitVisible(row);
      await main.click(row + ' .col-1');
      assert.equal(await input(), variable);
      const output = await PRDC_JSLAB_GUI_TESTER.captureCommandOutput(async () => {
        await main.doubleClick(row + ' .col-1');
        await main.waitFor(() => !win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
          .some(row => row.textContent.includes('ans = 413')), 'double-click prints the real variable value');
      });
      assert.ok(output.includes('ans = 413'));
      await main.click('#command-window-input-container .CodeMirror');
      await main.type(draft);
      const open = async () => {
        await main.hover(row + ' .col-1');
        await main.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await main.rightClick(row + ' .col-1');
        await main.waitVisible(menu);
      };
      for(const dismiss of [() => main.press('Escape'), () => main.click('#command-window-input-container .CodeMirror'),
        async () => assert.ok(await main.evaluate(() => {
          const workspace = document.getElementById('workspace');
          const previous = workspace.scrollTop;
          workspace.scrollTop = previous ? 0 : workspace.scrollHeight;
          return workspace.scrollTop !== previous;
        }), 'the Workspace actually scrolls')]) {
        await open();
        await dismiss();
        await main.waitVisible(menu, false);
      }
      await open();
      await main.click('#workspace-context-inspect');
      await main.waitVisible(menu, false);
      await main.waitFor(variable => !win_main.evaluating && [...document.querySelectorAll('.jslab-inspector')]
        .some(view => view.querySelector('[data-variable="' + variable + '"]') &&
          view.querySelector('.jslab-inspector-scalar')?.textContent.trim() === '413'),
      'Inspector displays the selected variable', 5000, variable);
      assert.equal(await input(), draft);
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_workspace_selected;\n' +
        'for(let index = 0; index < 45; index++) delete globalThis["gui_workspace_scroll_" + index];',
      'workspace-selected-value-removed');
      if(previousSearch.length) await main.fill(search, previousSearch);
      await main.evaluate(original => win_main.command_window.code_input.setValue(original), original);
    }
  }, { tags: ['gui', 'workspace-row-actions'], timeout_ms: 35000 });

  tests.add('Live Workspace updates keep unaffected rows and close a menu only when its variable leaves the view', async function(assert) {
    const { main } = gui_test_app;
    const prefix = 'gui_metadata_';
    const search = '#workspace-search';
    const menu = '#workspace-context-menu';
    const alpha = '#workspace .row[variable="gui_metadata_alpha"]';
    const beta = '#workspace .row[variable="gui_metadata_beta"]';
    const previousSearch = await main.evaluate(search => document.querySelector(search).value, search);
    try {
      if(previousSearch) await main.fill(search, '');
      await PRDC_JSLAB_GUI_TESTER.runCommand(main,
        'globalThis.gui_metadata_alpha = 1; globalThis.gui_metadata_beta = true; globalThis.gui_metadata_obsolete = [];',
        'workspace-metadata-created');
      await main.waitVisible(beta);
      await main.evaluate((alpha, beta) => {
        const nodes = [alpha, beta].map(selector => document.querySelector(selector));
        for(const row of nodes) row.dataset.guiRetained = 'true';
        const state = globalThis.gui_metadata_dom = { betaName: nodes[1].firstElementChild.firstChild, changes: [] };
        state.observer = new MutationObserver(records => state.changes.push(...records));
        state.observer.observe(document.querySelector('#workspace .table'), { childList: true, characterData: true, subtree: true });
      }, alpha, beta);
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'globalThis.gui_metadata_alpha = "updated";', 'workspace-metadata-edited');
      await main.waitFor(alpha => document.querySelector(alpha)?.children[1].textContent === 'string', 'updated variable type', 5000, alpha);
      assert.equal(await main.evaluate(beta => {
        const target = document.querySelector(beta);
        return globalThis.gui_metadata_dom.changes.some(change => target.contains(change.target));
      }, beta), false);

      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_metadata_alpha; globalThis.gui_metadata_alpha = "updated";',
        'workspace-metadata-reordered');
      await main.waitFor((alpha, beta) => {
        const first = document.querySelector(beta);
        const second = document.querySelector(alpha);
        return !!(first && second && (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING));
      }, 'the live workspace publishes the new variable order', 5000, alpha, beta);
      assert.equal(await main.evaluate((alpha, beta) => [alpha, beta].every(selector =>
        document.querySelector(selector).dataset.guiRetained === 'true'), alpha, beta), true);
      await main.evaluate(() => { globalThis.gui_metadata_dom.changes.length = 0; });
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_metadata_obsolete;', 'workspace-metadata-obsolete-removed');
      await main.waitVisible('#workspace [variable="gui_metadata_obsolete"]', false);
      const childChanges = await main.evaluate(prefix => globalThis.gui_metadata_dom.changes.flatMap(change => {
        if(change.target !== document.querySelector('#workspace .table')) return [];
        return [...change.removedNodes, ...change.addedNodes].filter(node => node.getAttribute?.('variable')?.startsWith(prefix))
          .map(node => node.getAttribute('variable'));
      }), prefix);
      assert.deepEqual(childChanges, ['gui_metadata_obsolete']);
      assert.equal(await main.evaluate(beta => document.querySelector(beta).firstElementChild.firstChild === globalThis.gui_metadata_dom.betaName, beta), true);

      await PRDC_JSLAB_GUI_TESTER.runCommand(main,
        'var gui_metadata_timer = setInterval(() => { globalThis.gui_metadata_alpha = typeof globalThis.gui_metadata_alpha === "number" ? "updated" : 1; }, 250);',
        'workspace-metadata-timer-started');
      await main.hover(beta + ' .col-1');
      await main.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await main.rightClick(beta + ' .col-1');
      await main.waitVisible(menu);
      const type = await main.evaluate(alpha => document.querySelector(alpha).children[1].textContent, alpha);
      await main.waitFor((alpha, type) => document.querySelector(alpha).children[1].textContent !== type,
        'an unrelated variable refreshes while the menu is open', 7000, alpha, type);
      await main.waitVisible(menu);
      await main.fill(search, 'gui_metadata_alpha');
      await main.waitVisible(beta, false);
      await main.waitVisible(menu, false);
    } finally {
      await main.evaluate(() => {
        globalThis.gui_metadata_dom?.observer.disconnect();
        delete globalThis.gui_metadata_dom;
      });
      await main.fill(search, previousSearch);
      await PRDC_JSLAB_GUI_TESTER.runCommand(main,
        'if(typeof gui_metadata_timer !== "undefined") clearInterval(gui_metadata_timer);\n' +
        'for(const name of Object.keys(globalThis)) if(name.startsWith("gui_metadata_")) delete globalThis[name];',
        'workspace-metadata-cleaned');
    }
  }, { tags: ['gui', 'workspace-rendering'], timeout_ms: 45000 });

  tests.add('The Workspace clear control removes live variables and shows the next result', async function(assert) {
    const { main } = gui_test_app;
    const old = '#workspace .row[variable="gui_workspace_before_clear"]';
    const next = '#workspace .row[variable="gui_workspace_after_clear"]';
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var gui_workspace_before_clear = 24;', 'workspace-before-clear');
    await main.waitVisible(old);
    await main.click('#workspace-options .clear');
    await main.waitFor(old => !win_main.evaluating && !document.querySelector(old), 'clearing removes the old variable', 10000, old);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'if(typeof gui_workspace_before_clear !== "undefined") throw Error("Workspace variable survived Clear"); var gui_workspace_after_clear = 25;',
      'workspace-after-clear');
    try {
      await main.waitVisible(next);
      assert.equal(await main.evaluate(old => !!document.querySelector(old), old), false);
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_workspace_after_clear;', 'workspace-clear-test-cleaned');
    }
  }, { tags: ['gui', 'workspace-rendering'], timeout_ms: 30000 });

  tests.add('Command Window expands a live cyclic value, loads another page and invokes a getter on demand', async function(assert) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const messages = '#command-window-messages';
    const root = messages + ' .jslab-console-value[data-gui-console-graph]';
    const children = root + ' > .jslab-console-children';
    const accessor = children + ' button[data-property="lazy"]';
    const names = () => main.evaluate(children => [...document.querySelectorAll(
      children + ' > .jslab-console-property > .jslab-console-property-name')].map(node => node.textContent), children);
    try {
      await command.runCommand(main, [
        'var gui_console_reads = 0;',
        'var gui_console_graph = { child: { leaf: 42 }, get lazy() { gui_console_reads++; return 7; } };',
        'Object.setPrototypeOf(gui_console_graph, null);',
        'Object.setPrototypeOf(gui_console_graph.child, null);',
        'gui_console_graph.child.parent = gui_console_graph;',
        'for(let index = 0; index < 105; index++) gui_console_graph["padding_" + index] = index;',
        'gui_console_graph.tail = 213;'
      ].join('\n'), 'console-graph-created');
      await command.submitCommand(main, 'gui_console_graph');
      await main.waitFor(messages => {
        if(win_main.evaluating) return false;
        const output = [...document.querySelectorAll(messages + ' .data-in > .jslab-console-value[data-object-id]')].at(-1);
        if(!output?.querySelector(':scope > .jslab-console-description')?.textContent.includes('child:')) return false;
        output.setAttribute('data-gui-console-graph', '');
        return true;
      }, 'a remote object with a child preview appears in the Command Window', 10000, messages);
      assert.deepEqual(await names(), []);
      const toggle = root + ' > .jslab-console-toggle';
      assert.deepEqual(await main.evaluate(toggle => {
        const button = document.querySelector(toggle);
        return [button.textContent, getComputedStyle(button).width];
      }, toggle), ['', '12px']);
      await main.click(toggle, null, 'left', 1, 1);
      await main.waitVisible(accessor);
      await main.waitFor(children => [...document.querySelectorAll(children + ' .jslab-console-value.open .jslab-console-description')]
        .some(node => node.textContent === '42'), 'Alt-click displays the nested leaf', 5000, children);
      assert.equal(await main.evaluate(root => document.querySelectorAll(root + '.open, ' + root + ' .jslab-console-value.open').length, root), 2);
      assert.equal((await names()).includes('tail'), false);
      await main.click(children + ' > .jslab-console-more');
      await main.waitFor(children => [...document.querySelectorAll(children + ' .jslab-console-property-name')]
        .some(node => node.textContent === 'tail'), 'another property page reveals the tail', 5000, children);
      await command.runCommand(main, 'if(gui_console_reads !== 0) throw Error("Console evaluated an unopened getter");',
        'console-getter-not-read');
      await main.waitFor(() => {
        const buffer = win_main.command_window.message_buffer;
        return !buffer._pending_autoscroll && !buffer._pending_scroll_render;
      }, 'the Command Window finishes scrolling to the latest output');
      await main.evaluate(selector => {
        document.querySelector(selector).scrollIntoView({ block: 'center' });
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, accessor);
      await main.click(accessor);
      await main.waitFor(children => [...document.querySelectorAll(children + ' > .jslab-console-property')]
        .some(row => row.querySelector('.jslab-console-property-name').textContent === 'lazy' &&
          row.querySelector('.jslab-console-description')?.textContent === '7'),
      'the getter result replaces its button', 5000, children);
      await command.runCommand(main, 'if(gui_console_reads !== 1) throw Error("Console getter ran an unexpected number of times");',
        'console-getter-read-once');
    } finally {
      await command.runCommand(main, 'delete globalThis.gui_console_graph; delete globalThis.gui_console_reads;', 'console-graph-cleaned');
    }
  }, { tags: ['gui', 'console-rendering'], timeout_ms: 40000 });

  tests.add('Repeated live Command Window output uses one badge and an aligned timestamp', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const observation = fixtures['console-output-observation'];
    const timestampButton = '#command-window-options .timestamp';
    const timestampsEnabled = () => main.evaluate(() => win_main.command_window.show_timestamp);
    const enabled = await timestampsEnabled();
    const message = 'Telemetry ' + Date.now() + ' sample';
    const read = () => main.evaluate(message => [...document.querySelectorAll('#command-window-messages .data-in')]
      .filter(row => row.textContent.includes(message)).map(row => {
        const stamps = row.querySelectorAll('.timestamp');
        const badges = row.querySelectorAll('.jslab-console-repeat');
        return { stamps: stamps.length, badges: [...badges].map(badge => badge.textContent),
          aligned: Math.abs(stamps[0].getBoundingClientRect().top - row.getBoundingClientRect().top - 5) < 1,
          format: row.querySelector('.monospaced') ? 'monospaced' : row.querySelector('.warn') ? 'warning' : 'plain' };
      }), message);
    try {
      if(!enabled) await main.click(timestampButton);
      await observation.watchInsertions('#command-window-messages', '.jslab-console-repeat');
      const quoted = JSON.stringify(message);
      await command.runCommand(main, 'for(let index = 0; index < 101; index++) disp(' + quoted + ');\n' +
        'dispMonospaced(' + quoted + '); dispMonospaced(' + quoted + '); warn(' + quoted + ');', 'repeat-output-complete');
      const expected = [
        { stamps: 1, badges: ['101'], aligned: true, format: 'plain' },
        { stamps: 1, badges: ['2'], aligned: true, format: 'monospaced' },
        { stamps: 1, badges: [], aligned: true, format: 'warning' }
      ];
      assert.deepEqual(await read(), expected);
      assert.deepEqual(await main.evaluate(message => win_main.command_window.log
        .filter(entry => entry.class === 'data-in' && entry.data === message)
        .map(entry => entry.repeat_count), message), [101, 2, 1]);
      assert.equal(await observation.countInsertions(), 2);
      await main.click(timestampButton);
      await main.waitFor(() => document.querySelector('#command-window-messages').classList.contains('no-timestamp'),
        'the toolbar hides timestamps');
      await main.click(timestampButton);
      assert.deepEqual(await read(), expected);
    } finally {
      if(await timestampsEnabled() !== enabled) await main.click(timestampButton);
    }
  }, { tags: ['gui', 'console-rendering'], gui_overrides: ['console-output-observation'], timeout_ms: 30000 });

  tests.add('Command Window keeps rendered equations and releases them when cleared', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const observation = fixtures['console-output-observation'];
    const output = '#command-window-messages';
    const clear = '#command-window-options .clear';
    const label = Date.now();
    const first = 'x_{' + label + '}^2';
    const second = 'y_{' + label + '}^2';
    const active = 'a_{' + label + '}^2';
    const retired = 'b_{' + label + '}^2';
    const latest = 'c_{' + label + '}^2';
    const printEquation = source => 'jsl.inter.env.dispLatex(' + JSON.stringify(source) + ');';
    const waitRegistry = (sources, count) => main.waitFor((sources, count) => {
      const math = globalThis.MathJax?.startup?.document?.math;
      return math && [...math].filter(item => sources.includes(item.math)).length === count;
    }, count + ' test equations in the live MathJax document', 25000, sources, count);
    await main.click(clear);
    try {
      await command.runCommand(main, 'disp(' + JSON.stringify(first) + ');\n' + printEquation(first).repeat(2),
        'console-math-repeated');
      await waitRegistry([first], 1);
      await main.waitVisible(output + ' .data-in mjx-container');
      const rows = await main.evaluate((output, first) => win_main.command_window.log.flatMap((entry, index) => {
        if(entry.class !== 'data-in' || entry.data !== first) return [];
        const selector = output + ' > [data-log-index="' + index + '"]';
        return [{ selector, rendered: !!document.querySelector(selector + ' mjx-container'), repeat: entry.repeat_count }];
      }), output, first);
      assert.deepEqual(rows.map(({ rendered, repeat }) => [rendered, repeat]), [[false, 1], [true, 2]]);

      const protectedNodes = [rows[0].selector, rows[1].selector + ' mjx-container'];
      await observation.watchRows(protectedNodes);
      await command.runCommand(main, printEquation(second), 'console-math-second');
      await waitRegistry([first, second], 2);
      assert.equal(await observation.sameRows(protectedNodes), true);

      await observation.holdNextMathBatch();
      await command.runCommand(main, printEquation(active), 'console-math-active');
      await observation.waitForMathBatch();
      await command.runCommand(main, printEquation(retired), 'console-math-retired');
      await main.click(clear);
      await command.runCommand(main, printEquation(latest), 'console-math-latest');
      const [held, ...otherBatches] = await observation.mathBatches();
      assert.equal(held.length, 1);
      assert.ok(held[0].includes(active));
      assert.deepEqual(otherBatches, []);
      await observation.releaseMathBatch();
      await waitRegistry([latest], 1);
      await waitRegistry([first, second, active, retired], 0);
      const batches = await observation.mathBatches();
      assert.equal(batches.length, 2);
      assert.equal(batches[1].length, 1);
      assert.ok(batches[1][0].includes(latest));
    } finally {
      await observation.releaseMathBatch();
      await main.click(clear);
    }
    await waitRegistry([first, second, active, retired, latest], 0);
    await main.waitVisible(output + ' .data-in mjx-container', false);
  }, { tags: ['gui', 'console-rendering'], gui_overrides: ['console-output-observation'], timeout_ms: 70000 });

  tests.add('Command Window keeps the newest queued preview and discards replies after sandbox reset', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const replies = fixtures['console-reply-gate'];
    const channel = 'get-console-preview';
    const input = '#command-window-input-container .CodeMirror';
    const preview = '.jslab-console-eager-preview';
    const show = value => main.waitFor((preview, value) => document.querySelector(preview).textContent.trim() === value,
      'Command Window shows preview ' + value, 5000, preview, value);
    const type = async expression => {
      await main.click(input);
      await main.press('Escape');
      await main.type(expression + ' ');
    };
    const waitQueued = expression => main.waitFor(expression => {
      const { command_window: command } = win_main;
      return command.code_input.getValue().trim() === expression &&
        command._queued_console_preview === command.console_preview_request_id;
    }, 'the newest typed expression is queued', 5000, expression);
    const first = '101 + 1';
    const middle = '202 + 2';
    const last = '303 + 3';
    const retired = '909 + 9';
    const oldRow = '#workspace [variable="gui_console_pre_reset"]';
    try {
      await replies.hold(channel, first);
      await type(first);
      assert.equal((await replies.wait()).success, true);
      await type(middle);
      await waitQueued(middle);
      await type(last);
      await waitQueued(last);
      assert.deepEqual((await replies.requests(channel)).filter(value => [first, middle, last].includes(value)), [first]);
      await replies.release();
      await show('306');
      assert.deepEqual((await replies.requests(channel)).filter(value => [first, middle, last].includes(value)), [first, last]);

      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var gui_console_pre_reset = 1;', 'console-before-reset');
      await main.waitVisible(oldRow);
      await replies.hold(channel, retired);
      await type(retired);
      assert.equal((await replies.wait()).success, true);
      await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'resetSandbox();');
      await main.waitVisible(oldRow, false, null, 20000);
      await main.waitFor(() => !win_main.evaluating, 'the replacement sandbox is ready', 20000);
      await replies.release();
      await main.waitFor(() => !win_main.command_window._console_preview_running, 'the older preview reply has drained');
      await show('');
      await type('11 + 1');
      await show('12');

      const duringEvaluation = '40 + 4';
      await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'await new Promise(resolve => setTimeout(resolve, 1000));');
      await main.waitFor(() => win_main.evaluating, 'the real sandbox starts the command');
      await type(duringEvaluation);
      assert.equal(await main.evaluate(() => win_main.evaluating && !win_main.command_window.console_preview_timer), true);
      assert.equal((await replies.requests(channel)).includes(duringEvaluation), false);
      await show('44');
    } finally {
      await main.press('Escape');
    }
  }, { tags: ['gui', 'console-replies'], gui_overrides: ['console-reply-gate'], timeout_ms: 45000 });

  tests.add('Electron releases real console requests when either renderer retires', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const requests = fixtures['native-console-requests'];
    const prefix = '1270 + ';
    const marker = 'native-console-before-reset';
    const expired = prefix + '50';
    const expressions = Array.from({ length: 20 }, (_, index) => prefix + index);
    const baseline = await requests.state();
    assert.equal(baseline.resultListeners, 1);
    const added = {
      main: baseline.listeners.main.map(count => count + 1),
      sandbox: baseline.listeners.sandbox.map(count => count + 1)
    };
    await requests.start(prefix);
    await requests.request([expired], 'is-console-expression-complete');
    await assert.waitFor(async () => (await requests.state()).waiting.includes(expired), 'the native console request reaches its delivery gate');
    assert.deepEqual((await requests.state()).listeners, added);
    assert.equal((await requests.results([expired]))[0].value, undefined);
    assert.deepEqual((await requests.state()).listeners, baseline.listeners);
    await requests.release(expired);

    const title = 'Native console request owner';
    const caller = await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'open a native renderer for a console request',
      return_value: true,
      fun: async function(assert, title) {
        const wid = openWindow('blank.html');
        const win = getWindow(wid);
        assert.equal(await win.ready, true);
        await win.setTitle(title);
        return wid;
      }
    }, assert, title);
    try {
      const expression = prefix + '51';
      await PRDC_JSLAB_GUI_TESTER.withManagedWindow(caller, title, async surface => {
        await requests.requestFromWindow(surface, expression);
      });
      await assert.waitFor(async () => (await requests.state()).waiting.includes(expression),
        'the auxiliary renderer starts a pending console request');
      assert.deepEqual((await requests.state()).listeners.sandbox, added.sandbox);
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'close the requesting renderer while the same workspace stays live',
        fun: async function(assert, wid) { assert.equal(await closeWindow(wid), true); }
      }, assert, caller);
      await assert.waitFor(async () => {
        const state = await requests.state();
        return state.sandbox === baseline.sandbox &&
          state.listeners.sandbox.every((count, index) => count === baseline.listeners.sandbox[index]);
      }, 'the live sandbox releases the closed requester before normal expiry', 2000);
      await requests.release(expression);
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'if(getWindow(' + caller + ')) await closeWindow(' + caller + ');',
        'native-console-requester-cleaned');
    }

    await PRDC_JSLAB_GUI_TESTER.runCommand(main, '', marker);
    await requests.request(expressions);
    await assert.waitFor(async () => (await requests.state()).waiting.length === expressions.length,
      'all native console requests are waiting for their real renderer');
    assert.deepEqual((await requests.state()).listeners, added);
    const [first, ...pending] = expressions;
    await requests.replyFromCommandWindow(first);
    await requests.release(first);
    const firstReply = (await requests.results([first]))[0].value;
    assert.equal(firstReply.success, true);
    assert.ok(firstReply.value, 'the reply comes from the real sandbox renderer');
    assert.deepEqual((await requests.state()).listeners, added);

    await PRDC_JSLAB_GUI_TESTER.submitCommand(main, 'resetSandbox();');
    const retired = await requests.results(pending);
    assert.ok(retired.every(({ value, elapsed }) => value.success === false && elapsed < 4750),
      'All remaining console requests settle before their normal timeout.');
    await assert.waitFor(async () => {
      const state = await requests.state();
      return state.sandbox && state.sandbox !== baseline.sandbox;
    }, 'Electron installs a different workspace renderer');
    await main.waitFor(marker => !win_main.evaluating &&
      !document.getElementById('command-window-messages').textContent.includes(marker),
    'the new sandbox finishes resetting the Command Window', 20000, marker);
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, '', 'native-console-after-reset');
    const replacement = await requests.state();
    assert.deepEqual(replacement.listeners.main, baseline.listeners.main);
    assert.equal(replacement.resultListeners, baseline.resultListeners);
    const current = '1271 + 1';
    await requests.request([current]);
    assert.equal((await requests.results([current]))[0].value.success, true);
  }, { tags: ['gui', 'console-replies'], gui_requires: ['native-console-owners'],
    gui_overrides: ['native-console-requests'], timeout_ms: 30000 });

  tests.add('Electron ignores retired workspace updates during a replacement workspace command', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const events = fixtures['native-workspace-events'];
    const oldRow = '#workspace [variable="gui_retired_workspace"]';
    const newRow = '#workspace [variable="gui_replacement_workspace"]';
    await events.arm();
    const old = (await events.state()).id;
    await command.runCommand(main, 'var gui_retired_workspace = 269; jsl.inter.env.updateWorkspace(); await waitSeconds(0.05);',
      'gui-retired-workspace-populated');
    await main.waitVisible(oldRow);
    await command.submitCommand(main, 'gui_retired_workspace');
    await main.waitFor(() => !win_main.evaluating && document.getElementById('command-window-messages').textContent.includes('ans = 269'),
      'the original workspace returns its visible result');
    const expected = ['code-evaluated', 'code-evaluating', 'set-stats', 'set-status', 'set-workspace', 'show-ans', 'update-workspace'];
    await assert.waitFor(async () => (await events.state()).actions.length === expected.length,
      'the original workspace sends all of its real evaluation notifications');
    assert.deepEqual((await events.state()).actions, expected);

    await command.submitCommand(main, 'resetSandbox();');
    await assert.waitFor(async () => {
      const { id } = await events.state();
      return id && id !== old;
    }, 'Electron replaces the workspace renderer');
    await main.waitVisible(oldRow, false);
    await main.waitFor(() => !win_main.evaluating &&
      !document.getElementById('command-window-messages').textContent.includes('gui-retired-workspace-populated'),
    'the replacement clears the previous output and is ready');
    await command.runCommand(main, 'var gui_replacement_workspace = 731;', 'gui-replacement-workspace-populated');
    await main.waitVisible(newRow);

    const fs = require('node:fs');
    const release = gui_test_app.scriptPath('release-native-workspace-events');
    try {
      await command.submitCommand(main, 'while(!existFile(' + JSON.stringify(release) +
        ')) await waitSeconds(0.03); disp("gui-replacement-workspace-finished");');
      await main.waitFor(() => win_main.evaluating && win_main.debugger.state.state === 'running',
        'the new workspace owns an active command');
      assert.deepEqual(await events.replay(), []);
      assert.equal(await main.evaluate(() => win_main.evaluating && win_main.debugger.state.state === 'running'), true);
      await main.waitVisible(oldRow, false);
      await main.waitVisible(newRow);
    } finally {
      fs.writeFileSync(release, '');
      try {
        await main.waitFor(() => !win_main.evaluating, 'the replacement command finishes after release');
      } finally {
        fs.rmSync(release, { force: true });
      }
    }
    await command.runCommand(main, 'if(gui_replacement_workspace !== 731) throw Error("The workspace value changed"); ' +
      'delete globalThis.gui_replacement_workspace;', 'gui-replacement-workspace-verified');
  }, { tags: ['gui', 'native-workspace-events'], gui_requires: ['native-workspace-events'],
    gui_overrides: ['native-workspace-events'], timeout_ms: 40000 });

  tests.add('Command Window coalesces property requests, ignores cleared rows and retries failed inspection', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const replies = fixtures['console-reply-gate'];
    const command = PRDC_JSLAB_GUI_TESTER;
    const channel = 'get-console-properties';
    const messages = '#command-window-messages';
    const printObject = async (expression, name) => {
      await command.submitCommand(main, expression);
      const selector = await main.waitFor((messages, name) => {
        if(win_main.evaluating) return;
        const root = [...document.querySelectorAll(messages + ' .data-in > .jslab-console-value[data-object-id]')].at(-1);
        if(root?.querySelector(':scope > .jslab-console-description').textContent.includes(name + ':')) {
          return '.jslab-console-value[data-object-id=' + CSS.escape(root.dataset.objectId) + ']';
        }
      }, 'the sandbox returns the ' + name + ' object', 10000, messages, name);
      return messages + ' .data-in > ' + selector;
    };
    try {
      const root = await printObject('({ gui_console_retired: 473 })', 'gui_console_retired');
      const id = await main.evaluate(root => document.querySelector(root).dataset.objectId, root);
      const toggle = root + ' > .jslab-console-toggle';
      await replies.hold(channel, id);
      await main.click(toggle);
      assert.equal((await replies.wait()).properties[0].name, 'gui_console_retired');
      for(let attempt = 0; attempt < 4; attempt++) await main.click(toggle);
      assert.deepEqual((await replies.requests(channel)).filter(target => target === id), [id]);
      await main.click('#command-window-options .clear');
      await main.waitVisible(root, false);
      await replies.release();
      await command.runCommand(main, 'disp("console output after Clear");', 'console-clear-complete');
      assert.deepEqual(await main.evaluate(messages => [...document.querySelectorAll(messages + ' .jslab-console-property-name')]
        .map(node => node.textContent), messages), []);

      await command.runCommand(main, 'var gui_console_fail_next = false;\n' +
        'var gui_console_retry = new Proxy({ gui_console_recovered: 42 }, { ownKeys(target) {\n' +
        '  if(gui_console_fail_next) { gui_console_fail_next = false; throw Error("Inspection failed once"); }\n' +
        '  return Reflect.ownKeys(target);\n' +
        '} });', 'console-retry-object-created');
      const retry = await printObject('gui_console_retry', 'gui_console_recovered');
      await command.runCommand(main, 'gui_console_fail_next = true;', 'console-retry-failure-armed');
      const retryToggle = retry + ' > .jslab-console-toggle';
      await main.click(retryToggle);
      await main.waitFor(retry => document.querySelector(retry + ' .jslab-console-error')?.textContent === 'Inspection failed once',
        'the real property-reading error appears in the expanded row', 5000, retry);
      await main.click(retryToggle);
      await main.click(retryToggle);
      await main.waitFor(retry => [...document.querySelectorAll(retry + ' .jslab-console-property-name')]
        .some(node => node.textContent === 'gui_console_recovered'), 'retry displays the real property', 5000, retry);
    } finally {
      await command.runCommand(main, 'delete globalThis.gui_console_retry; delete globalThis.gui_console_fail_next;', 'console-retry-cleaned');
    }
  }, { tags: ['gui', 'console-replies'], gui_overrides: ['console-reply-gate'], timeout_ms: 40000 });

  tests.add('Command Window batches scrolling and search during a burst of workspace output', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const output = fixtures['console-output-observation'];
    const controls = '#command-window-options ';
    const tools = '.jslab-console-tools ';
    const input = tools + '.CodeMirror-search-find';
    const next = tools + '.CodeMirror-search-find-next-btn';
    const total = tools + '.CodeMirror-search-total-matchs';
    const current = tools + '.CodeMirror-search-current-match';
    const selected = '#command-window-messages .jslab-console-filter-current';
    const workspaceRow = '#workspace [variable="gui_burst_workspace_value"]';
    const wasFollowing = await main.evaluate(() => win_main.command_window.autoscroll);
    const readText = selector => main.evaluate(selector => document.querySelector(selector)?.textContent, selector);
    const waitTotal = count => main.waitFor((selector, count) => document.querySelector(selector).textContent === String(count),
      'the search shows ' + count + ' matching rows', 10000, total, count);

    await main.click(controls + '.clear');
    if(!wasFollowing) await main.click(controls + '.autoscroll');
    await main.click(controls + '.console-filter');
    try {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'var gui_burst_workspace_value = 17;', 'gui-burst-workspace-ready');
      await main.waitVisible(workspaceRow);
      await output.watchWorkspaceUpdates();
      await output.watchRows([workspaceRow]);
      await main.fill(input, 'GuiBurst match');
      await output.reset();
      await PRDC_JSLAB_GUI_TESTER.runCommand(main,
        'for(let i = 0; i < 80; i++) disp("GuiBurst " + (i % 2 ? "match " : "other ") + i);', 'gui-burst-done');
      await waitTotal(40);
      assert.equal(await output.workspaceUpdates(), 0);
      assert.equal(await output.sameRows([workspaceRow]), true);
      const frames = await output.read();
      for(const operation of ['scroll', 'filter']) {
        const counts = frames.map(frame => frame[operation]);
        assert.ok(counts.includes(1) && counts.every(count => count <= 1), JSON.stringify({ operation, counts }));
        assert.ok(counts.reduce((sum, count) => sum + count, 0) < 80, JSON.stringify({ operation, counts }));
      }
      const hiddenRow = await main.evaluate(() => {
        const rows = [...document.querySelector('#command-window-messages').children];
        const index = rows.findIndex(row => row.classList.contains('data-in') && row.textContent.includes('GuiBurst other 0'));
        return '#command-window-messages > :nth-child(' + (index + 1) + ')';
      });
      assert.equal(await main.evaluate(row => document.querySelector(row)?.style.display, hiddenRow), 'none');

      await main.click(next);
      assert.ok((await readText(selected)).includes('GuiBurst match 1'));
      await output.watchRows([selected, hiddenRow]);
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'disp("GuiBurst " + "other later");', 'gui-burst-other-done');
      await waitTotal(40);
      assert.ok((await readText(selected)).includes('GuiBurst match 1'));
      assert.equal(await output.rowMutations(), 0);
      await main.fill(input, 'GuiBurst other later');
      await waitTotal(1);
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'disp("GuiBurst " + "other later again");', 'gui-burst-later-done');
      await main.click(next);
      await waitTotal(2);
      assert.equal(await readText(current), '2');
      assert.ok((await readText(selected)).includes('GuiBurst other later again'));
      await main.click(controls + '.clear');
      await waitTotal(0);
    } finally {
      if(await main.evaluate(() => document.querySelector('.jslab-console-tools').hidden)) {
        await main.click(controls + '.console-filter');
      }
      await main.fill(input, '');
      await main.click(tools + '.CodeMirror-search-close-btn');
      if(!wasFollowing) await main.click(controls + '.autoscroll');
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_burst_workspace_value;', 'gui-burst-workspace-cleaned');
    }
  }, { tags: ['gui', 'console-output-burst'], gui_overrides: ['console-output-observation'], timeout_ms: 50000 });

  tests.add('Command Window retains rendered rows while a burst crosses its display limit', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const output = fixtures['console-output-observation'];
    const controls = '#command-window-options ';
    const read = () => main.evaluate(() => {
      const buffer = win_main.command_window.message_buffer;
      const lines = document.querySelectorAll('#command-window-messages > div[data-log-index]');
      return { cap: buffer.getEffectiveDomLimit(), rendered: lines.length,
        stored: buffer.log.some(entry => entry.data === 'GuiRender 0'),
        oldestRendered: [...lines].some(row => row.textContent.trim() === 'GuiRender 0' ||
          (row.classList.contains('data-in') && row.textContent.trim().endsWith('GuiRender 0'))) };
    });
    const rowSelector = index => main.evaluate(index => {
      const row = [...document.querySelectorAll('#command-window-messages > div.data-in')]
        .find(row => row.textContent.trim().endsWith('GuiRender ' + index));
      return row && '#command-window-messages > [data-log-index=' + CSS.escape(row.dataset.logIndex) + ']';
    }, index);
    const runBurst = (first, end, marker) => PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'for(let index = ' + first + '; index < ' + end + '; index++) disp("GuiRender " + index);', marker);
    const following = await main.evaluate(() => win_main.command_window.autoscroll);
    await main.click(controls + '.clear');
    if(!following) await main.click(controls + '.autoscroll');
    try {
      const { cap } = await read();
      await runBurst(0, cap - 10, 'gui-render-before-cap');
      const retained = await rowSelector(cap - 20);
      assert.ok(retained);
      const before = await read();
      assert.equal(before.oldestRendered, true);
      assert.ok(before.rendered < cap);
      await output.watchRows([retained]);

      await runBurst(cap - 10, cap + 30, 'gui-render-after-cap');
      const after = await read();
      assert.equal(after.rendered, cap);
      assert.equal(after.stored, true);
      assert.equal(after.oldestRendered, false);
      assert.equal(await output.sameRows([retained]), true);
      await main.click(controls + '.clear');
      assert.deepEqual(await main.evaluate(() => {
        const buffer = win_main.command_window.message_buffer;
        return [buffer.log.length, buffer.render_window_start, buffer.render_window_end, buffer.N_messages,
          document.querySelectorAll('#command-window-messages [data-log-index]').length];
      }), [0, 0, 0, 0, 0]);
    } finally {
      await main.click(controls + '.clear');
      if(!following) await main.click(controls + '.autoscroll');
    }
  }, { tags: ['gui', 'console-rendering'], gui_overrides: ['console-output-observation'], timeout_ms: 50000 });

  tests.add('Command Window follows successful previews and keeps autocomplete aligned during scrolling', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const replies = fixtures['console-reply-gate'];
    const channel = 'get-console-preview';
    const input = '#command-window-input-container .CodeMirror';
    const button = '#command-window-options .autoscroll';
    const hints = '.CodeMirror-hints';
    const autoscroll = () => main.evaluate(() => win_main.command_window.autoscroll);
    const original = await autoscroll();
    const position = () => main.evaluate(() => {
      const panel = document.querySelector('#command-window');
      return { top: panel.scrollTop, bottom: panel.scrollHeight - panel.clientHeight };
    });
    const scrollTo = top => main.evaluate(top => {
      document.querySelector('#command-window').scrollTop = top;
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, top);
    const geometry = () => main.evaluate((input, hints) => {
      const editor = document.querySelector(input).getBoundingClientRect();
      const popup = document.querySelector(hints).getBoundingClientRect();
      return { editor: editor.top, popup: popup.top, offset: popup.top - editor.top, left: popup.left - editor.left };
    }, input, hints);
    try {
      await PRDC_JSLAB_GUI_TESTER.runCommand(main,
        'for(let index = 0; index < 80; index++) disp("Command Window scroll sample " + index);', 'console-scroll-ready');
      await main.click('#command-window-options .to-bottom');
      assert.ok((await position()).bottom > 100);
      if(!original) await main.click(button);
      for(const { expression, success, follow } of [
        { expression: 'gui_preview_nonexistent()', success: false, follow: false },
        { expression: '67 + 12', success: true, follow: true },
        { expression: '70 + 13', success: true, follow: false }
      ]) {
        if(success && !follow) await main.click(button);
        await replies.hold(channel, expression);
        await main.click(input);
        await main.press('Escape');
        await main.type(expression + ' ');
        assert.equal((await replies.wait()).success, success);
        await scrollTo(10);
        await replies.release();
        await main.waitFor(() => !win_main.command_window._console_preview_running, 'preview has finished rendering');
        const scroll = await position();
        if(follow) assert.ok(Math.abs(scroll.top - scroll.bottom) <= 2, JSON.stringify(scroll));
        else assert.equal(scroll.top, 10);
      }

      await main.click('#command-window-options .to-bottom');
      await main.press('Escape');
      await main.type('Math.s');
      await main.waitVisible(hints);
      const before = await geometry();
      await scrollTo((await position()).top - 25);
      const after = await geometry();
      assert.ok(Math.abs(after.editor - before.editor) >= 20);
      assert.ok(Math.abs(after.popup - before.popup) >= 20);
      assert.ok(Math.abs(after.offset - before.offset) <= 1);
      assert.ok(Math.abs(after.left - before.left) <= 1);
    } finally {
      await main.press('Escape');
      if(await autoscroll() !== original) await main.click(button);
    }
  }, { tags: ['gui', 'console-scrolling'], gui_overrides: ['console-reply-gate'], timeout_ms: 40000 });
}
