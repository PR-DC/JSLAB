/**
 * @file Web shell buttons, inputs, dialogs, history, workspace and imports
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { webTest, webTestWithCommandErrors } = require('./browser-test-utils');
var tests = new PRDC_JSLAB_TESTS();

tests.add('browser renderer defers newly subscribed listeners until the next host message', function(assert) {
  const { PRDC_JSLAB_WEB_RENDERER_HOST } = require('../renderer');
  const host = new PRDC_JSLAB_WEB_RENDERER_HOST({});
  const seen = [];
  const added = (_event, value) => { seen.push(['added', value]); return 'added'; };
  host.on('MainWindow', (_event, value) => {
    seen.push(['first', value]);
    host.on('MainWindow', added);
    return 'first';
  });
  assert.equal(host.emit('MainWindow', 'initial'), 'first');
  assert.deepEqual(seen, [['first', 'initial']]);
  assert.equal(host.emit('MainWindow', 'next'), 'added');
  assert.deepEqual(seen, [['first', 'initial'], ['first', 'next'], ['added', 'next']]);
}, { tags: ['unit', 'web'] });

// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.gui_browser) {
  exports.MODULE_TESTS = tests;
  return;
}

webTest(tests, 'web main window uses the common controllers and their live state', async function() {
  const main = GUI.app.main;
  GUI.eq(main, globalThis.win_main);
  GUI.eq(main.constructor.name, 'PRDC_JSLAB_MAIN');
  GUI.eq(main.command_window.constructor.name, 'PRDC_JSLAB_COMMAND_WINDOW');
  GUI.eq(main.workspace.constructor.name, 'PRDC_JSLAB_WORKSPACE');
  GUI.eq(main.file_browser.constructor.name, 'PRDC_JSLAB_FILE_BROWSER');
  GUI.eq(GUI.app.code_input, main.command_window.code_input);
  GUI.eq(GUI.app.showInspector, main.command_window.showInspector);
  GUI.eq(GUI.app.history, main.command_history.full_history);
});

webTest(tests, 'common folder navigation and saved paths operate on browser workspace storage', async function() {
  const app = GUI.app;
  app.fs.makeDirectorySync('/workspace/common-navigation/nested');
  const address = document.querySelector('#folder-navigation-container .address-line');
  address.value = '/workspace/common-navigation/nested';
  GUI.key(address, 'Enter');
  GUI.eq(app.current_path, '/workspace/common-navigation/nested/');
  GUI.click('#folder-navigation-container .up-folder');
  GUI.eq(app.current_path, '/workspace/common-navigation/');
  GUI.click('#folder-navigation-container .previous-folder');
  GUI.eq(app.current_path, '/workspace/common-navigation/nested/');
  GUI.click('#folder-navigation-container .next-folder');
  GUI.eq(app.current_path, '/workspace/common-navigation/');
  GUI.click('#save-path');
  GUI.ok(app.storage.get('saved_paths').includes(app.current_path));
  GUI.click('#paths-menu');
  GUI.eq(GUI.visible('#paths-container'), true);
  GUI.key(document.getElementById('paths-container'), 'Escape');
  GUI.eq(GUI.visible('#paths-container'), false);
  GUI.click('#save-path');
  GUI.eq(app.storage.get('saved_paths').includes(app.current_path), false);
  GUI.click('#folder-navigation-container .up-folder');
  GUI.eq(app.current_path, '/workspace/');
  GUI.eq(app.storage.get('current_path'), '/workspace/');
});

webTest(tests, 'Web shares current directory and saved search paths with its scientific runtime', async function() {
  const app = GUI.app;
  const folder = '/workspace/path-parity';
  const filename = folder + '/path-parity.jsl';
  app.fs.makeDirectorySync(folder);
  app.fs.writeTextFileSync(filename, 'var parity_selected_line = 1;\nvar parity_selected_line = 2;');
  const evaluate = async code => (await app.sandbox_api.evaluate(code)).value;
  app._setCurrentPath('/workspace/');
  try {
    await evaluate('cd("path-parity")');
    GUI.eq(app.current_path, folder + '/');
    GUI.eq(await evaluate('jsl.current_path'), folder + '/');
    GUI.eq(await evaluate('JSON.stringify(ls())'), '["path-parity.jsl"]');
    await evaluate('cd("..")');
    GUI.eq(app.current_path, '/workspace/');
    app.main.folder_navigation.savePath(folder);
    GUI.eq(await evaluate('jsl.pathResolve("path-parity.jsl")'), filename);
    await evaluate('removePath("path-parity")');
    GUI.ok(!app.storage.get('saved_paths').includes(folder + '/'));
    await evaluate('savePath("path-parity")');
    GUI.eq(await evaluate('jsl.pathResolve("path-parity.jsl")'), filename);
    app.main.folder_navigation.removePath(folder);

    await app.main.eval.evalScript(filename, 2);
    GUI.eq(GUI.visible('#script-path-container'), true);
    GUI.click('#script-path-dialog-run');
    await GUI.wait(() => app.workspace_state.some(([name, value]) => name === 'parity_selected_line'), 'retried selected line');
    await GUI.wait(() => !app.main.evaluating && app.worker_debugger.state === 'idle', 'retried evaluation completes');
    GUI.eq(await evaluate('parity_selected_line'), 2);
    GUI.eq(app.current_path, '/workspace/');
  } finally {
    app.main.folder_navigation.removePath(folder);
    app._setCurrentPath('/workspace/');
  }
});

webTest(tests, 'browser writes refresh the file tree only when a new entry appears', async function() {
  const app = GUI.app;
  await app.runtime._startWorkerDebugger();
  app._setCurrentPath('/workspace/');
  const text_file = '/workspace/tree-write-fixture.txt';
  const worker_file = '/workspace/tree-worker-write-fixture.txt';
  const batch_files = Array.from({ length: 24 }, (_, index) => '/workspace/tree-batch-fixture-' + index + '.txt');
  const refresh = app._refreshWorkspaceList;
  const file_browser = app.main.file_browser;
  const update = file_browser.updateFileBrowser;
  let refreshes = 0;
  app._refreshWorkspaceList = function() {
    refreshes++;
    return refresh.call(this);
  };
  try {
    app.bridge.writeWorkspaceTextSync(text_file, 'first');
    for(let count = 0; count < 64; count++) {
      app.bridge.writeWorkspaceTextSync(text_file, String(count));
      app.bridge.writeWorkspaceBytesSync(text_file, Uint8Array.of(65));
    }
    GUI.eq(refreshes, 1);
    GUI.eq(app.fs.readTextFileSync(text_file), 'A');

    const result = await app.worker_debugger.evaluate(`
      writeFile(${JSON.stringify(worker_file)}, 'first');
      for(let count = 0; count < 64; count++) writeFile(${JSON.stringify(worker_file)}, String(count));
    `);
    GUI.eq(result.success, true, result.error);
    GUI.eq(app.fs.readTextFileSync(worker_file), '63');
    GUI.eq(refreshes, 2);
    await GUI.wait(() => [text_file, worker_file].every(path =>
      document.querySelector('#file-browser-cont li[path="' + path + '"]')), 'both new files appear in the tree');

    let listings = 0;
    file_browser.updateFileBrowser = function() {
      listings++;
      return update.call(this);
    };
    for(const file of batch_files) app.bridge.writeWorkspaceTextSync(file, 'new file');
    await app._refreshWorkspaceList();
    GUI.eq(listings, 1);
    GUI.ok(batch_files.every(path => document.querySelector('#file-browser-cont li[path="' + path + '"]')));
  } finally {
    file_browser.updateFileBrowser = update;
    app._refreshWorkspaceList = refresh;
    app.fs.removeSync(text_file);
    app.fs.removeSync(worker_file);
    for(const file of batch_files) app.fs.removeSync(file);
    await app.fs.flushWrites();
    await app._refreshWorkspaceList();
  }
});

webTest(tests, 'Browser workspace move keeps case aliases and updates sandbox reads immediately', async function() {
  const app = GUI.app;
  const source = '/workspace/MoveSource.txt';
  const destination = '/workspace/MoveDestination.txt';
  await app.fs.writeTextFile(source, 'original');
  try {
    const result = await app.sandbox_api.evaluate(
      'JSON.stringify([moveFile("/workspace/movesource.txt", "/workspace/MoveSource.txt"), ' +
      'moveFile("/workspace/MoveSource.txt", "/workspace/MoveDestination.txt"), ' +
      'deleteDir(""), existFile("/workspace/MoveSource.txt"), readFile("/workspace/MoveDestination.txt", "utf8")])');
    GUI.eq(result.value, '[true,true,false,false,"original"]');
    await app.fs.flushWrites();
    await app.fs.refresh();
    GUI.eq(app.fs.existsFileSync(source), false);
    GUI.eq(app.fs.readTextFileSync(destination), 'original');
  } finally {
    app.fs.removeSync(source);
    app.fs.removeSync(destination);
  }
});

webTest(tests, 'browser worker only copies files when the host workspace changes', async function() {
  const app = GUI.app;
  const path = '/workspace/worker-snapshot-test.bin';
  const read = app.fs.readBytesSync;
  let copies = 0;
  app.fs.writeBytesSync(path, new Uint8Array(1024 * 1024));
  app.fs.readBytesSync = function(file) {
    if(file === path) copies++;
    return read.call(this, file);
  };
  try {
    const evaluate = async code => (await app.sandbox_api.evaluate(code)).value;
    GUI.eq(await evaluate('1'), 1);
    GUI.eq(copies, 1);
    GUI.eq(await evaluate('2'), 2);
    GUI.eq(copies, 1);

    app.fs.writeBytesSync(path, Uint8Array.of(7));
    GUI.eq(await evaluate('readFile("/workspace/worker-snapshot-test.bin")[0]'), 7);
    GUI.eq(copies, 2);
    GUI.eq(await evaluate('3'), 3);
    GUI.eq(copies, 2);

    const patch = await app.worker_debugger.evaluate('readFile("/workspace/worker-snapshot-test.bin")[0]', {
      files: { [path]: Uint8Array.of(99) }
    });
    GUI.eq(patch.value, 99);
    GUI.eq(await evaluate('readFile("/workspace/worker-snapshot-test.bin")[0]'), 7);
    GUI.eq(copies, 3);
  } finally {
    app.fs.readBytesSync = read;
    app.fs.removeSync(path);
  }
});

webTestWithCommandErrors(tests, 'browser worker refreshes its files after a rejected workspace write',
  [/^Error: Rejected fixture write/], async function() {
    const app = GUI.app;
    const path = '/workspace/rejected-worker-write.txt';
    const write = app.fs.writeTextFileSync;
    const evaluate = async code => (await app.sandbox_api.evaluate(code)).value;
    try {
      GUI.eq(await evaluate('existFile("/workspace/rejected-worker-write.txt")'), false);
      app.fs.writeTextFileSync = function(file, text) {
        if(file === path) throw Error('Rejected fixture write');
        return write.call(this, file, text);
      };
      const before = app.fs.workspace_revision;
      const result = await app.worker_debugger.evaluate('writeFile("/workspace/rejected-worker-write.txt", "stale");',
        app.runtime._workerEvaluationOptions());
      GUI.eq(result.success, false);
      GUI.ok(result.error.includes('Rejected fixture write'));
      GUI.eq(app.fs.workspace_revision, before);
      GUI.eq(await evaluate('existFile("/workspace/rejected-worker-write.txt")'), false);
    } finally {
      app.fs.writeTextFileSync = write;
      app.fs.removeSync(path);
    }
  });

webTest(tests, 'browser worker sees copied workspace files during the same command', async function() {
  const app = GUI.app;
  const folder = '/workspace/WorkerCopyFixture';
  app.fs.writeBytesSync(folder + '/source.bin', new TextEncoder().encode('module.exports = 42;'));
  app.fs.writeTextFileSync(folder + '/existing.js', 'module.exports = 7;');
  try {
    const result = await app.sandbox_api.evaluate(`await (async () => {
      const folder = '/workspace/WorkerCopyFixture';
      const previous = require(folder + '/existing.js');
      const copied = copyFile(folder + '/SOURCE.bin', folder + '/new.js');
      const replaced = copyFile(folder + '/source.bin', folder + '/existing.js');
      const missing = copyFile(folder + '/missing.bin', folder + '/missing.js');
      writeFile(folder + '/created.txt', 'fresh');
      const copied_fresh = copyFile(folder + '/created.txt', folder + '/fresh.txt');
      return JSON.stringify([previous, copied, replaced, missing, existFile(folder + '/new.js'),
        require(folder + '/new.js'), require(folder + '/existing.js'), existFile(folder + '/missing.js'),
        copied_fresh, readFile(folder + '/fresh.txt', 'utf8')]);
    })();`);
    GUI.ok(result.success, result.error);
    GUI.eq(result.value, '[7,true,true,false,true,42,42,false,true,"fresh"]');
    GUI.eq(app.fs.readTextFileSync(folder + '/fresh.txt'), 'fresh');
  } finally {
    app.fs.removeSync(folder);
  }
});

webTest(tests, 'browser dir reports cached workspace file metadata and wildcard results', async function() {
  const app = GUI.app;
  const folder = '/workspace/DirMetadataFixture';
  const file = folder + '/reading.csv';
  app.fs.writeTextFileSync(file, '1,2\n');
  app.fs.makeDirectorySync(folder + '/archive.csv');
  app.fs.makeDirectorySync(folder + '/nested');
  try {
    const result = await app.sandbox_api.evaluate(`JSON.stringify((() => {
      const rows = dir(${JSON.stringify(folder)});
      const entry = dir(${JSON.stringify(folder + '/*.csv')}).find(item => !item.isdir);
      const direct = dir(${JSON.stringify(file)});
      return [rows.map(item => [item.name, item.isdir]), entry?.folder, entry?.bytes,
        entry?.date instanceof Date, direct[0]?.date?.getTime() === entry?.date?.getTime(), direct.length,
        filesInFolder(${JSON.stringify(folder)}, 'csv')];
    })());`);
    GUI.ok(result.success, result.error);
    GUI.eq(result.value, JSON.stringify([[['archive.csv', true], ['nested', true], ['reading.csv', false]],
      folder, 4, true, true, 1, [file]]));
  } finally {
    app.fs.removeSync(folder);
  }
});

webTest(tests, 'browser worker drops deleted workspace files during the same command', async function() {
  const app = GUI.app;
  const folder = '/workspace/WorkerRemovalFixture';
  app.fs.writeTextFileSync(folder + '/one.js', 'module.exports = 1;');
  app.fs.writeTextFileSync(folder + '/two.js', 'module.exports = 2;');
  app.fs.writeTextFileSync(folder + '/nested/three.js', 'module.exports = 3;');
  const sibling = folder + '-keep.js';
  app.fs.writeTextFileSync(sibling, 'module.exports = 4;');
  try {
    const result = await app.sandbox_api.evaluate(`await (async () => {
      const folder = '/workspace/WorkerRemovalFixture';
      const initial = require(folder + '/one.js');
      const files = jsl.inter.execution.module_cache.files;
      const keys = files.keys;
      let scans = 0;
      let deleted;
      files.keys = function() { scans++; return keys.call(this); };
      try {
        deleted = deleteFile(folder + '/ONE.js');
      } finally {
        delete files.keys;
      }
      const file_gone = !existFile(folder + '/one.js');
      const directory_deleted = deleteDir('/workspace/workerremovalfixture');
      const contents_gone = !existFile(folder + '/two.js') && !existFile(folder + '/nested/three.js');
      return JSON.stringify([initial, deleted, scans, file_gone, directory_deleted, contents_gone, require(folder + '-keep.js')]);
    })();`);
    GUI.ok(result.success, result.error);
    GUI.eq(result.value, '[1,true,0,true,true,true,4]');
  } finally {
    app.fs.removeSync(folder);
    app.fs.removeSync(sibling);
  }
});

webTest(tests, 'browser worker drops deleted workspace files before evaluating again', async function() {
  const app = GUI.app;
  const module_path = '/workspace/deleted-worker-module.js';
  const kept_path = '/workspace/kept-worker-module.js';
  app.fs.writeTextFileSync(module_path, 'module.exports = 42;');
  app.fs.writeTextFileSync(kept_path, 'module.exports = 7;');
  try {
    const evaluate = async code => (await app.sandbox_api.evaluate(code)).value;
    GUI.eq(await evaluate('require("/workspace/deleted-worker-module.js");'), 42);
    GUI.ok(app.fs.removeSync(module_path));
    GUI.eq(await evaluate(`await (async () => {
      try {
        require("/workspace/deleted-worker-module.js");
      } catch(error) {
        return error.message.includes('Module not found in worker workspace');
      }
      return false;
    })();`), true);
    GUI.eq(await evaluate('require("/workspace/kept-worker-module.js");'), 7);
  } finally {
    app.fs.removeSync(module_path);
    app.fs.removeSync(kept_path);
  }
});

webTest(tests, 'Web diary appends transcripts, switches files and persists entries', async function() {
  const app = GUI.app;
  const folder = '/workspace/diary-parity';
  const first = folder + '/first.log';
  const second = folder + '/second.log';
  const current_path = app.current_path;
  app.fs.makeDirectorySync(folder);
  await app.fs.writeTextFile(first, 'existing entry\r\n');
  app._setCurrentPath(folder);
  try {
    await app.main.eval.evalCommand('diary("first.log"); disp("first diary message")');
    await app.main.eval.evalCommand('diary("second.log"); disp("second diary message")');
    await app.main.eval.evalCommand('diary("off"); disp("excluded diary message")');
    await Promise.all(app.fs.append_jobs.values());
    await app.fs.refresh();
    const first_text = app.fs.readTextFileSync(first);
    const second_text = app.fs.readTextFileSync(second);
    GUI.ok(first_text.startsWith('existing entry\r\n'));
    const hasMessage = (text, message) => text.split('\r\n').some(line =>
      line.startsWith('data-in:') && line.endsWith(' ' + message));
    GUI.ok(hasMessage(first_text, 'first diary message'), first_text);
    GUI.ok(!hasMessage(first_text, 'second diary message'), first_text);
    GUI.ok(hasMessage(second_text, 'second diary message'), second_text);
    GUI.ok(!hasMessage(second_text, 'excluded diary message'), second_text);
    GUI.eq(app.main.command_window.diary_enabled, false);
  } finally {
    app.main.command_window.diary({ action: 'off' });
    app._setCurrentPath(current_path);
  }
});

for(const name of ['help', 'info', 'settings']) {
  webTest(tests, 'web ' + name + ' dialog opens, closes by button and Escape', async function(name) {
    var t = GUI;
    t.click('#' + name + '-menu');
    t.eq(t.visible('#' + name + '-container'), true);
    t.click('#' + name + '-close');
    t.eq(t.visible('#' + name + '-container'), false);
    t.click('#' + name + '-menu');
    t.key(t.q('#' + name + '-container'), 'Escape');
    t.eq(t.visible('#' + name + '-container'), false);
  }, name);
}

webTest(tests, 'web shared dialogs retain their full card layout', async function() {
  GUI.ok(Array.from(document.querySelectorAll('.main-dialog .page-cont'))
    .every(card => !card.classList.contains('panel')));
  GUI.ok(Array.from(document.querySelectorAll('.main-dialog .page-panel'))
    .every(content => !content.classList.contains('panel')));
  GUI.click('#settings-menu');
  var card = document.querySelector('#settings-container .page-cont');
  var content = document.querySelector('#settings-container .page-panel');
  var button = document.querySelector('#settings-container .change-settings');
  var card_bounds = card.getBoundingClientRect();
  GUI.eq(getComputedStyle(card).position, 'relative');
  GUI.ok(getComputedStyle(content).position !== 'absolute');
  GUI.ok(card_bounds.height > 150);
  GUI.ok(button.getBoundingClientRect().bottom <= card_bounds.bottom);
  GUI.click('#settings-close');
});

webTest(tests, 'web settings language and history input persist in localStorage', async function() {
  var t = GUI;
  t.click('#settings-menu');
  t.input('#language-select', 'rs', document, 'change');
  t.eq(t.app.language.lang, 'rs');
  t.input('#history-max-input', '7');
  t.click('#settings-apply-button');
  t.eq(t.app.history_max, 7);
  t.input('#language-select', 'en', document, 'change');
  t.eq(t.app.language.lang, 'en');
  t.eq(t.app.storage.get('lang_index'), 0);
});

webTest(tests, 'web timestamp and autoscroll controls persist both states', async function() {
  var t = GUI;
  for(var name of ['timestamp', 'autoscroll']) {
    var property = name === 'timestamp' ? 'show_timestamp' : 'autoscroll', before = t.app[property];
    t.click('#command-window-' + name + '-button');
    t.eq(t.app[property], !before);
    t.eq(t.app.storage.get(property), !before);
    t.click('#command-window-' + name + '-button');
    t.eq(t.app[property], before);
  }
});

webTest(tests, 'web terminal settings input clamps low values and closes with button/Escape', async function() {
  var t = GUI;
  const command = t.app.main.command_window;
  const storage = t.app.storage;
  const key = 'N_messages_max';
  const maximum = command.N_messages_max;
  const saved = storage.has(key);
  const stored = storage.get(key);
  try {
    t.click('#command-window-settings-button');
    t.input('#command-window-settings .N-messages-max', '1');
    t.click('#command-window-settings-apply');
    t.eq(t.app.N_messages_max, 5);
    t.eq(t.visible('#command-window-settings'), false);
    t.click('#command-window-settings-button');
    t.click('#command-window-settings .options-close');
    t.eq(t.visible('#command-window-settings'), false);
    t.click('#command-window-settings-button');
    t.key(t.q('#command-window-settings'), 'Escape');
    t.eq(t.visible('#command-window-settings'), false);
  } finally {
    command.N_messages_max = maximum;
    if(saved) storage.set(key, stored);
    else storage.delete(key);
  }
});

webTest(tests, 'web log timestamp checkbox and dialog close/Escape work', async function() {
  var t = GUI;
  t.click('#command-window-log-button');
  var before = t.app.write_timestamps;
  t.click('#command-window-write-timestamps');
  t.eq(t.app.write_timestamps, !before);
  t.click('#command-window-log .options-close');
  t.eq(t.visible('#command-window-log'), false);
  t.click('#command-window-log-button');
  t.key(t.q('#command-window-log'), 'Escape');
  t.eq(t.visible('#command-window-log'), false);
});

webTest(tests, 'web stats popup opens and outside click closes it', async function() {
  var t = GUI;
  t.click('#sandbox-stats-icon');
  t.eq(t.app.status_popup_visible, true);
  document.body.click();
  t.eq(t.app.status_popup_visible, false);
});

webTest(tests, 'web command submit uses the real evaluator and updates workspace/history', async function() {
  var t = GUI;
  t.app.code_input.setValue('var gui_web_value = 17;');
  t.click('#command-window-input-submit-cont');
  await t.wait(() => t.app.workspace_state.some(row => row[0] === 'gui_web_value'), 'real evaluator workspace');
  await t.wait(() => !t.app.main.evaluating && t.app.worker_debugger.state === 'idle', 'command evaluation completes');
  t.eq(t.app.code_input.getValue(), '');
  t.ok(t.app.history.includes('var gui_web_value = 17;'));
});

webTest(tests, 'web workspace shows pending timer work and updates the same row after it settles', async function() {
  const selector = '#workspace-variable-table .row[variable="gui_async_activity"]';
  GUI.app.code_input.setValue(`var gui_async_activity = 1;
    setTimeout(async () => {
      await new Promise(resolve => setTimeout(resolve, 1250));
      gui_async_activity = 'finished';
    }, 0);`);
  GUI.click('#command-window-input-submit-cont');
  await GUI.wait(() => !GUI.app.main.evaluating && document.querySelector(selector) &&
    Number(GUI.q('#sandbox-promises-num').textContent) > 0, 'pending browser worker promise');
  const row = GUI.q(selector);
  GUI.eq(row.children[1].textContent, 'number');
  await GUI.wait(() => row.children[1].textContent === 'string' &&
    GUI.q('#sandbox-promises-num').textContent === '0', 'settled promise and updated workspace row');
  GUI.eq(GUI.q(selector), row);
  GUI.app.code_input.setValue('delete globalThis.gui_async_activity;');
  GUI.click('#command-window-input-submit-cont');
  await GUI.wait(() => !GUI.app.main.evaluating && !document.querySelector(selector), 'activity fixture removed');
});

webTest(tests, 'web workspace filter, row selection, inspect and dismissal work', async function() {
  var t = GUI;
  t.app.code_input.setValue('var gui_workspace_fixture = 17;');
  t.click('#command-window-input-submit-cont');
  await t.wait(() => !t.app.main.evaluating && t.app.workspace_state.some(row => row[0] === 'gui_workspace_fixture'));
  t.input('#workspace-search', 'gui_workspace_fixture');
  t.eq(document.querySelectorAll('#workspace-variable-table .row').length, 1);
  var row = t.q('#workspace-variable-table .row');
  t.app.code_input.setValue('gui_workspace_fixture = "changed";');
  t.click('#command-window-input-submit-cont');
  await t.wait(() => !t.app.main.evaluating && t.app.workspace_state.some(row => row[0] === 'gui_workspace_fixture' && row[1] === 'string'));
  t.eq(t.q('#workspace-variable-table .row'), row);
  row.click();
  t.eq(t.app.code_input.getValue(), 'gui_workspace_fixture');
  row.dispatchEvent(new MouseEvent('contextmenu', { clientX: 100, clientY: 100, bubbles: true, cancelable: true }));
  t.eq(t.visible('#workspace-context-menu'), true);
  t.click('#workspace-context-inspect');
  await t.wait(() => document.querySelector('.jslab-inspector'));
  t.eq(t.visible('#workspace-context-menu'), false);
  t.key(t.q('#workspace-search'), 'Escape');
  t.eq(t.q('#workspace-search').value, '');
  t.input('#workspace-search', 'not-a-variable');
  t.eq(document.querySelectorAll('#workspace-variable-table .row').length, 0);
  t.key(t.q('#workspace-search'), 'Escape');
});

webTest(tests, 'web inspector input fields submit and all cancellation controls resolve', async function() {
  var t = GUI;
  for(var method of ['submit', 'enter', 'close', 'cancel', 'escape']) {
    var promise = t.app.openInspectorInputDialog({ fields: [{ value: 'old' }, { value: 'old2' }] });
    t.input('#inspector-input-field-1', 'first');
    t.input('#inspector-input-field-2', 'second');
    if(method === 'enter' || method === 'escape') {
      t.key(t.q('#inspector-input-field-1'), method === 'enter' ? 'Enter' : 'Escape');
    } else {
      t.click('#inspector-input-' + method);
    }
    var result = await promise;
    if(['submit', 'enter'].includes(method)) {
      t.eq(JSON.stringify(result.values), '["first","second"]');
    } else {
      t.eq(result, null);
    }
  }
});

webTest(tests, 'web browser imports actual File objects and folder entries into OPFS', async function() {
  var t = GUI;
  t.click('#file-browser-import-button');
  t.eq(t.visible('#file-browser-import-menu'), true);
  document.body.click();
  t.eq(t.visible('#file-browser-import-menu'), false);
  var transfer = new DataTransfer();
  transfer.items.add(new File(['// imported'], 'gui-import.jsl', { type: 'text/javascript' }));
  t.q('#file-picker').files = transfer.files;
  t.q('#file-picker').dispatchEvent(new Event('change', { bubbles: true }));
  await t.wait(() => t.app.fs.existsFileSync('/workspace/gui-import.jsl'));
  t.eq(t.app.fs.readTextFileSync('/workspace/gui-import.jsl'), '// imported');
  var folder = new DataTransfer(), file = new File(['folder text'], 'nested.txt');
  Object.defineProperty(file, 'webkitRelativePath', { value: 'gui-folder/nested.txt' });
  folder.items.add(file);
  t.q('#folder-picker').files = folder.files;
  t.q('#folder-picker').dispatchEvent(new Event('change', { bubbles: true }));
  await t.wait(() => t.app.fs.existsFileSync('/workspace/gui-folder/nested.txt'));
  t.eq(t.app.fs.readTextFileSync('/workspace/gui-folder/nested.txt'), 'folder text');
});

webTest(tests, 'web imported file tree expands, opens files and removes selected entries', async function() {
  var t = GUI;
  await t.app._refreshWorkspaceList();
  var item = document.querySelector('[data-path="/workspace/gui-folder"]') || [...document.querySelectorAll('#file-browser-cont li')].find(el => el.textContent.includes('gui-folder'));
  t.ok(item, 'imported folder tree node');
  var expand = item.querySelector('.expend');
  t.ok(expand);
  expand.click();
  t.ok(item.querySelector('ul'));
  expand.click();
  t.eq(item.querySelector('ul'), null);
  var file = [...document.querySelectorAll('#file-browser-cont li')].find(el => el.textContent.trim() === 'gui-import.jsl');
  t.ok(file);
  file.querySelector('span').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  var editor = await t.editor();
  t.ok(editor.__JSLAB_WEB_EDITOR__);
  file.querySelector('span').dispatchEvent(new MouseEvent('contextmenu', { clientX: 20, clientY: 20, bubbles: true, cancelable: true }));
  t.eq(t.visible('#file-browser-context-menu'), true);
  t.click('#file-browser-context-remove');
  await t.wait(() => !t.app.fs.existsFileSync('/workspace/gui-import.jsl'));
});

webTest(tests, 'web console clear and to-bottom act on output and focus', async function() {
  var t = GUI;
  t.app.handleSandboxRuntimeLog('transient web message', 'info');
  t.click('#clear-console-button');
  t.eq(t.q('#command-window-messages').textContent.includes('transient web message'), false);
  t.click('#to-bottom-button');
  t.ok(t.app.code_input.hasFocus());
  t.q('#command-window').click();
  t.ok(t.app.code_input.hasFocus());
  t.q('#command-window-input-container').click();
  t.ok(t.app.code_input.hasFocus());
});

webTest(tests, 'web command window scrolls once per output frame during a burst', async function() {
  const command = GUI.app.main.command_window;
  const buffer = command.message_buffer;
  const scroll = buffer.scrollToBottom;
  const autoscroll = command.autoscroll;
  let scrolls = 0;
  command.clear();
  command.autoscroll = true;
  buffer.scrollToBottom = function(...args) {
    scrolls++;
    return scroll.apply(this, args);
  };
  try {
    for(let index = 0; index < 200; index++) command.message('Telemetry status');
    GUI.eq(command.log.at(-1).repeat_count, 200);
    GUI.eq(scrolls, 0);
    await new Promise(resolve => requestAnimationFrame(resolve));
    GUI.eq(scrolls, 1);
  } finally {
    buffer.scrollToBottom = scroll;
    command.autoscroll = autoscroll;
    command.clear();
  }
});

webTest(tests, 'web console search batches refreshes across a burst of output', async function() {
  const command = GUI.app.main.command_window;
  const input = command.console_filter_input;
  const apply = command.applyConsoleFilter;
  let refreshes = 0;
  command.clear();
  input.value = 'find this';
  input.dispatchEvent(new Event('input'));
  command.applyConsoleFilter = function(...args) {
    refreshes++;
    return apply.apply(this, args);
  };
  try {
    for(let index = 0; index < 200; index++) {
      command.message((index % 2 ? 'find this ' : 'hide this ') + index);
    }
    GUI.eq(refreshes, 0);
    await new Promise(resolve => requestAnimationFrame(resolve));
    GUI.eq(refreshes, 1);
    GUI.eq(command.console_filter_total.textContent, '100');
    GUI.eq(command.messages[0].firstElementChild.style.display, 'none');

    command.navigateConsoleFilter(1);
    const selected = command.console_filter_matches[0];
    const changes = [];
    const observer = new MutationObserver(records => changes.push(...records));
    observer.observe(selected, { attributes: true, attributeFilter: ['class', 'style'] });
    observer.observe(command.messages[0].firstElementChild, { attributes: true, attributeFilter: ['class', 'style'] });
    try {
      command.message('another nonmatching row');
      await new Promise(resolve => requestAnimationFrame(resolve));
      GUI.eq(changes.length + observer.takeRecords().length, 0);
      GUI.ok(selected.classList.contains('jslab-console-filter-current'));
    } finally {
      observer.disconnect();
    }

    command.message('new query');
    input.value = 'new query';
    input.dispatchEvent(new Event('input'));
    GUI.eq(command.console_filter_total.textContent, '1');
    await new Promise(resolve => requestAnimationFrame(resolve));
    GUI.eq(refreshes, 3);

    command.message('new query again');
    command.navigateConsoleFilter(1);
    GUI.eq(command.console_filter_total.textContent, '2');
    GUI.eq(command.console_filter_current.textContent, '2');
    const highlights = command.messages[0].querySelectorAll('.jslab-console-filter-current');
    GUI.eq(highlights.length, 1);
    GUI.ok(highlights[0].textContent.includes('new query again'));
    command.clear();
    GUI.eq(command.console_filter_total.textContent, '0');
  } finally {
    command.applyConsoleFilter = apply;
    input.value = '';
    input.dispatchEvent(new Event('input'));
    command.clear();
  }
});

webTest(tests, 'web clear workspace control clears runtime variables', async function() {
  var t = GUI;
  t.click('#clear-workspace-search');
  await t.wait(() => !t.app.workspace_state.some(row => row[0] === 'gui_web_value'));
});

webTest(tests, 'web clear command retires Simulate animation work owned by the UI sandbox', async function() {
  const app = GUI.app;
  const api = app.ui_sandbox_api;
  const simulate = api.jsl.env._getSimulate();
  const open = simulate._openSimulateAnimation;
  const signals = [];
  let stopped = 0;
  const playback = api.jsl.inter.gui._createAnimationTimer(() => {}, 1000, () => { stopped++; });
  simulate._openSimulateAnimation = (_data, signal) => {
    signals.push(signal);
    return false;
  };
  try {
    await api.openSimulationAnimation({});
    GUI.eq(signals[0].aborted, false);
    playback.start();
    const result = await app.runtime._executeCode('clear;');
    GUI.ok(result.success);
    GUI.eq(signals[0].aborted, true);
    GUI.eq(stopped, 1);
    await api.openSimulationAnimation({});
    GUI.eq(signals[1].aborted, false);
    await api.evaluate('clear;');
    GUI.eq(signals[1].aborted, true);
  } finally {
    playback.stop();
    simulate._openSimulateAnimation = open;
    api.stopAnimations();
  }
});
exports.MODULE_TESTS = tests;
