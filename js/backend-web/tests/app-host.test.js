/**
 * @file Web shell buttons, inputs, dialogs, history, workspace and imports
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand, withFileReadGate } = require('../../../tester/fixtures/file-picker');
const { webTest } = require('./browser-test-utils');
var tests = new PRDC_JSLAB_TESTS();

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

  const host = main.platform.host;
  const channel = 'JSLAB_TEST_RENDERER_LISTENERS';
  const deliveries = [];
  const second = (_event, value) => { deliveries.push('second ' + value); return 'second'; };
  host.on(channel, (_event, value) => {
    deliveries.push('first ' + value);
    host.on(channel, second);
    return 'first';
  });
  try {
    GUI.eq(host.emit(channel, 'initial'), 'first');
    GUI.eq(deliveries.join(', '), 'first initial');
    GUI.eq(host.emit(channel, 'next'), 'second');
    GUI.eq(deliveries.join(', '), 'first initial, first next, second next');
  } finally {
    host._listeners.delete(channel);
  }
});

tests.add('Browser workspace move keeps case aliases and updates sandbox reads immediately', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const commit = fixtures['workspace-commit-gate'];
  await command.withWorkspaceDirectory({
    name: 'seed the real files and check a case-alias move',
    fun: function(assert, directory) {
      const source = pathJoin(directory, 'MoveSource.txt');
      const destination = pathJoin(directory, 'MoveDestination.txt');
      assert.equal(writeFile(source, 'original'), true);
      assert.equal(writeFile(destination, 'previous'), true);
      assert.equal(moveFile(pathJoin(directory, 'movesource.txt'), source), true);
      assert.equal(readFile(source, 'utf8'), 'original');
      assert.equal(deleteDir(''), false);
      return { source, destination };
    },
    workspace_directory: {
      async verify(assert, paths) {
        const readDisk = () => main.evaluate(async ({ source, destination }) => {
          const names = source.split('/').filter(Boolean);
          const filename = names.pop();
          let directory = await navigator.storage.getDirectory();
          for(const name of names) directory = await directory.getDirectoryHandle(name);
          const read = async name => {
            try { return await (await (await directory.getFileHandle(name)).getFile()).text(); }
            catch(error) { if(error.name === 'NotFoundError') return null; throw error; }
          };
          return Promise.all([read(filename), read(destination.split('/').at(-1))]);
        }, paths);
        const move = async (from, to, diskBefore, failure = null) => {
          await main.evaluate(() => jslab_web.fs.flushWrites());
          await commit.hold(to.split('/').at(-1));
          try {
            await command.runWorkspaceTest({
              name: 'renaming changes the running workspace before disk commit',
              fun: function(assert, from, to) {
                assert.equal(moveFile(from, to), true);
                assert.equal(existFile(from), false);
                assert.equal(readFile(to, 'utf8'), 'original');
              }
            }, assert, from, to);
            await commit.wait();
            let refreshing, refreshed = false;
            if(!failure) {
              refreshing = main.evaluate(async ({ source, destination }) => {
                await jslab_web.fs.refresh();
                return [jslab_web.fs.existsFileSync(source), jslab_web.fs.readTextFileSync(destination)];
              }, paths).then(value => {
                refreshed = true;
                return value;
              }, error => {
                refreshed = true;
                return error;
              });
            }
            assert.deepEqual(await readDisk(), diskBefore);
            assert.equal(refreshed, false);
            const flushed = main.evaluate(() => jslab_web.fs.flushWrites().then(() => null, error => error.message));
            await commit.release(failure);
            assert.equal(await flushed, failure);
            if(refreshing) return await refreshing;
          } finally {
            await commit.release();
            await main.evaluate(() => jslab_web.fs.flushWrites());
          }
        };
        const stored = await move(paths.source, paths.destination, ['original', 'previous']);
        assert.deepEqual(await readDisk(), [null, 'original']);
        assert.deepEqual(stored, [false, 'original']);

        await command.runWorkspaceTest({
          name: 'create an existing target for the reverse move',
          fun: function(assert, source) { assert.equal(writeFile(source, 'preserved target'), true); }
        }, assert, paths.source);
        const rejection = 'JSLAB test OPFS move commit failed';
        const diagnostics = [];
        const stopObserving = await main.observeConsole(event => {
          if(event.type === 'error' && event.args.some(arg => arg.description?.startsWith('Error: ' + rejection))) {
            diagnostics.push(rejection);
          }
        });
        try {
          await move(paths.destination, paths.source, ['preserved target', 'original'], rejection);
          await assert.waitFor(() => diagnostics.length, 'the rejected storage commit is reported');
          assert.deepEqual(diagnostics, [rejection]);
        } finally {
          stopObserving();
        }
        assert.equal(await commit.aborts(), 1);
        assert.deepEqual(await readDisk(), ['preserved target', 'original']);
        await command.runWorkspaceTest({
          name: 'the failed commit restores both files in the active workspace',
          fun: function(assert, { source, destination }) {
            assert.equal(readFile(source, 'utf8'), 'preserved target');
            assert.equal(readFile(destination, 'utf8'), 'original');
          }
        }, assert, paths);
      }
    }
  }, assert);
}, { tags: ['gui', 'web', 'workspace-file-cache'], gui_overrides: ['workspace-commit-gate'], timeout_ms: 60000 });

tests.add('Browser workspace commits a queued write after a rejected storage write', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const storage = fixtures['workspace-commit-gate'];
  const failure = 'JSLAB test OPFS stream write failed';
  await command.withWorkspaceDirectory({
    name: 'create an existing file in the browser workspace',
    fun: function(assert, directory) {
      const file = pathJoin(directory, 'queued-write.txt');
      assert.equal(writeFile(file, 'original'), true);
      return file;
    },
    workspace_directory: {
      async verify(assert, file) {
        await main.evaluate(() => jslab_web.fs.flushWrites());
        const diagnostics = [];
        const stopObserving = await main.observeConsole(event => {
          if(event.type === 'error' && event.args.some(arg => arg.description?.startsWith('Error: ' + failure))) {
            diagnostics.push(failure);
          }
        });
        const write = text => command.runWorkspaceTest({
          name: 'write through the browser workspace',
          fun: function(assert, file, text) { assert.equal(writeFile(file, text), true); }
        }, assert, file, text);
        try {
          await storage.hold('queued-write.txt', 'write');
          await write('rejected');
          await storage.wait();
          await write('queued');
          await storage.release(failure);
          await main.evaluate(() => jslab_web.fs.flushWrites());
          await assert.waitFor(() => diagnostics.length, 'the failed browser write is reported');
          assert.deepEqual(diagnostics, [failure]);
          assert.equal(await storage.aborts(), 1);
          const durable = await main.evaluate(async file => {
            await jslab_web.fs.refresh();
            return jslab_web.fs.readTextFileSync(file);
          }, file);
          assert.equal(durable, 'queued');
        } finally {
          await storage.release();
          stopObserving();
        }
      }
    }
  }, assert);
}, { tags: ['gui', 'web', 'workspace-file-cache'], gui_overrides: ['workspace-commit-gate'], timeout_ms: 45000 });

tests.add('Browser diary saves one latest snapshot while a real storage commit is held', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const storage = fixtures['workspace-commit-gate'];
  const filename = 'queued-diary.log';
  const count = 80;
  await command.withWorkspaceDirectory({
    name: 'create an empty diary file',
    fun: function(assert, directory, filename) {
      const file = pathJoin(directory, filename);
      assert.equal(writeFile(file, ''), true);
      return file;
    },
    workspace_directory: {
      args: [filename],
      async verify(assert, file) {
        await main.evaluate(() => jslab_web.fs.flushWrites());
        await storage.watchWrites(filename);
        await storage.watchBuffers(file);
        await storage.hold(filename);
        try {
          await command.runCommand(main, 'diary(' + JSON.stringify(file) + '); disp("Diary queued " + 0);', 'diary-started');
          await storage.wait();
          await command.runCommand(main, 'for(let i = 1; i <= ' + count + '; i++) disp("Diary queued " + i); diary("off");',
            'diary-closed');
          const in_memory = await main.evaluate(file => jslab_web.fs.readTextFileSync(file), file);
          assert.deepEqual([...in_memory.matchAll(/^data-in: (?:\[[^\]\r\n]*\] )?Diary queued (\d+)\r?$/gm)]
            .map(match => Number(match[1])),
            Array.from({ length: count + 1 }, (_, i) => i));
          const buffers = await storage.bufferCount();
          assert.ok(buffers > 0 && buffers <= 10, 'Diary should reuse storage during the burst');
          assert.equal((await storage.snapshots()).length, 1);
          await storage.release();
          await main.evaluate(() => jslab_web.fs.flushWrites());
          const snapshots = await storage.snapshots();
          assert.equal(snapshots.length, 2);
          assert.ok(in_memory.startsWith(snapshots[0]));
          assert.equal(snapshots[1], in_memory);
          assert.equal(await main.evaluate(async file => {
            await jslab_web.fs.refresh();
            return jslab_web.fs.readTextFileSync(file);
          }, file), in_memory);
        } finally {
          await storage.release();
          if(await main.evaluate(() => win_main.command_window.diary_enabled)) {
            await command.runCommand(main, 'diary("off");', 'diary-finished');
          }
        }
      }
    }
  }, assert);
}, { tags: ['gui', 'web', 'workspace-file-cache'], gui_overrides: ['workspace-commit-gate'], timeout_ms: 45000 });

tests.add('Browser write bursts keep their last values on each side of an ordered write', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const storage = fixtures['workspace-commit-gate'];
  const filename = 'write-burst.txt';
  const burst = (file, first, last) => command.runWorkspaceTest({
    name: 'send repeated writes from the Command Window',
    fun: function(assert, file, first, last) {
      for(let value = first; value <= last; value++) assert.equal(writeFile(file, String(value)), true);
      assert.equal(readFile(file, 'utf8'), String(last));
    }
  }, assert, file, first, last);
  await command.withWorkspaceDirectory({
    name: 'choose an isolated file for an ordered write',
    fun: function(assert, directory, filename) { return pathJoin(directory, filename); },
    workspace_directory: {
      args: [filename],
      async verify(assert, file) {
        await storage.watchWrites(filename);
        await storage.hold(filename);
        try {
          await burst(file, 0, 0);
          await storage.wait();
          await burst(file, 1, 20);
          await main.evaluate(file => {
            void jslab_web.fs.writeTextFile(file, '21');
          }, file);
          await burst(file, 22, 40);
          assert.deepEqual(await storage.snapshots(), ['0']);
          await storage.release();
          await main.evaluate(() => jslab_web.fs.flushWrites());
          assert.deepEqual(await storage.snapshots(), ['0', '20', '21', '40']);
          assert.equal(await main.evaluate(async file => {
            await jslab_web.fs.refresh();
            return jslab_web.fs.readTextFileSync(file);
          }, file), '40');
        } finally {
          await storage.release();
        }
      }
    }
  }, assert);
}, { tags: ['gui', 'web', 'workspace-file-cache'], gui_overrides: ['workspace-commit-gate'], timeout_ms: 45000 });

tests.add('Deleting a browser diary folder keeps the new diary output and an independent sibling write', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const storage = fixtures['workspace-commit-gate'];
  const filename = 'reopened-diary.log';
  await command.withWorkspaceDirectory({
    name: 'create a diary folder and an independent sibling path',
    fun: function(assert, directory, filename) {
      const folder = pathJoin(directory, 'diary-folder');
      const log = pathJoin(folder, filename);
      mkdir(folder);
      assert.equal(writeFile(log, ''), true);
      return { folder, log, sibling: pathJoin(directory, 'sibling.txt') };
    },
    workspace_directory: {
      args: [filename],
      async verify(assert, { folder, log, sibling }) {
        await main.evaluate(() => jslab_web.fs.flushWrites());
        await storage.watchWrites(filename);
        await storage.hold(filename);
        try {
          await command.runCommand(main, 'diary(' + JSON.stringify(log) + '); disp("Diary " + "before deletion");',
            'diary-before-removal');
          await storage.wait();
          await command.runCommand(main, 'disp("Diary " + "pending before deletion");', 'diary-append-queued');
          await command.runWorkspaceTest({
            name: 'delete the held diary subtree and write a sibling file',
            fun: function(assert, folder, log, sibling) {
              deleteDir(folder);
              assert.equal(existFile(log), false);
              assert.equal(writeFile(sibling, 'independent bytes'), true);
              assert.equal(readFile(sibling, 'utf8'), 'independent bytes');
              disp('Diary ' + 'after deletion');
              diary('off');
            }
          }, assert, folder, log, sibling);
          assert.equal((await storage.snapshots()).length, 1);
          await assert.waitFor(() => main.evaluate(async file => {
            try {
              const handle = await jslab_web.fs._getFileHandle(file);
              return await (await handle.getFile()).text() === 'independent bytes';
            } catch(error) {
              if(error.name !== 'NotFoundError') throw error;
              return false;
            }
          }, sibling), 'the independent file is committed while the diary is held');
          const new_diary = await main.evaluate(file => jslab_web.fs.readTextFileSync(file), log);
          assert.ok(new_diary.includes('Diary after deletion'));
          assert.ok(!new_diary.includes('Diary before deletion') && !new_diary.includes('Diary pending before deletion'));
          await storage.release();
          await main.evaluate(() => jslab_web.fs.flushWrites());
          const snapshots = await storage.snapshots();
          assert.equal(snapshots.length, 3);
          assert.ok(snapshots[1].includes('Diary pending before deletion'));
          assert.equal(snapshots[2], new_diary);
          assert.deepEqual(await main.evaluate(async (log, sibling) => {
            await jslab_web.fs.refresh();
            return [jslab_web.fs.readTextFileSync(log), jslab_web.fs.readTextFileSync(sibling)];
          }, log, sibling), [new_diary, 'independent bytes']);
        } finally {
          await storage.release();
          if(await main.evaluate(() => win_main.command_window.diary_enabled)) {
            await command.runCommand(main, 'diary("off");', 'diary-finished');
          }
        }
      }
    }
  }, assert);
}, { tags: ['gui', 'web', 'workspace-file-cache'], gui_overrides: ['workspace-commit-gate'], timeout_ms: 45000 });

tests.add('Browser storage reads wait for deletion and cannot restore a deleted file', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const storage = fixtures['workspace-commit-gate'];
  const remove = file => command.runWorkspaceTest({
    name: 'delete a file through the Command Window',
    fun: function(assert, file) {
      assert.equal(deleteFile(file), true);
      assert.equal(existFile(file), false);
    }
  }, assert, file);
  await command.withWorkspaceDirectory({
    name: 'create a file for a pending deletion',
    fun: function(assert, directory) {
      const deleting = pathJoin(directory, 'deleting.txt');
      assert.equal(writeFile(deleting, 'queued deletion'), true);
      return { deleting, reading: pathJoin(directory, 'late-read.txt') };
    },
    workspace_directory: {
      async verify(assert, { deleting, reading }) {
        await main.evaluate(() => jslab_web.fs.flushWrites());
        await storage.holdRemoval('deleting.txt');
        try {
          await remove(deleting);
          await storage.wait();
          let settled = false;
          const read = main.evaluate(async file => {
            try { return { text: await jslab_web.fs.readTextFile(file) }; }
            catch(error) { return { error: error.name }; }
          }, deleting).then(value => { settled = true; return value; });
          const disk = await main.evaluate(async path => {
            const handle = await jslab_web.fs._getFileHandle(path);
            return (await handle.getFile()).text();
          }, deleting);
          assert.equal(disk, 'queued deletion');
          assert.equal(settled, false);
          await storage.release();
          assert.deepEqual(await read, { error: 'NotFoundError' });
        } finally {
          await storage.release();
        }

        await main.evaluate(async file => {
          const handle = await jslab_web.fs._getFileHandle(file, true);
          const writer = await handle.createWritable();
          await writer.write('disk-only bytes');
          await writer.close();
        }, reading);
        await withFileReadGate(main, 'late-read.txt', async gate => {
          const pending = main.evaluate(file => jslab_web.fs.readTextFile(file), reading);
          await gate.waitForRead();
          await remove(reading);
          await main.evaluate(() => jslab_web.fs.flushWrites());
          await gate.release();
          assert.equal(await pending, 'disk-only bytes');
          assert.equal(await main.evaluate(file => jslab_web.fs.existsFileSync(file), reading), false);
        }, { after_read: true });
      }
    }
  }, assert);
}, { tags: ['gui', 'web', 'workspace-file-cache'], gui_overrides: ['workspace-commit-gate'], timeout_ms: 50000 });

tests.add('Browser cache refresh preserves a Command Window write made during a disk read', async function(assert) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const filename = 'refresh-during-write.txt';
  await command.withWorkspaceDirectory({
    name: 'seed a real file for a disk snapshot',
    fun: function(assert, directory, filename) {
      const file = pathJoin(directory, filename);
      assert.equal(writeFile(file, 'previous'), true);
      return file;
    },
    workspace_directory: {
      args: [filename],
      async verify(assert, file) {
        await main.evaluate(() => jslab_web.fs.flushWrites());
        await withFileReadGate(main, filename, async gate => {
          const refresh = main.evaluate(async path => {
            await jslab_web.fs.refresh();
            return jslab_web.fs.readTextFileSync(path);
          }, file);
          await gate.waitForRead();
          await command.runWorkspaceTest({
            name: 'overwrite the file while cache refresh holds older bytes',
            fun: function(assert, file) {
              assert.equal(readFile(file, 'utf8'), 'previous');
              assert.equal(writeFile(file, 'latest'), true);
            }
          }, assert, file);
          await main.evaluate(() => jslab_web.fs.flushWrites());
          await gate.release();
          assert.equal(await refresh, 'latest');
        }, { after_read: true });
      }
    }
  }, assert);
}, { tags: ['gui', 'web', 'workspace-file-cache'], timeout_ms: 45000 });

tests.add('Interrupting a browser file input read preserves the existing workspace file', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const files = fixtures['file-input-sources'];
  const name = 'gui-interrupted-import.txt';
  const path = '/workspace/' + name;
  const local = await files.write(name, 'later import');
  const completed = 'gui-file-import-unexpectedly-completed';
  const readOriginal = () => command.runWorkspaceTest({
    name: 'read the existing workspace file',
    fun: function(assert, path) { assert.equal(readFile(path, 'utf8'), 'keep original bytes'); }
  }, assert, path);
  await command.runCommand(main, 'writeFile(' + JSON.stringify(path) + ', "keep original bytes");', 'gui-file-import-seeded');
  try {
    await files.withReadGate(main, name, async gate => {
      await main.withFileChooser([local], () => command.submitCommand(main,
        'await chooseFile(); disp(' + JSON.stringify(completed) + ');'));
      await gate.waitForRead();
      await main.press('c', 2);
      await main.waitFor(() => !win_main.evaluating, 'the command finishes while the selected file read is held');
      assert.equal(await main.evaluate(marker => [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(row => row.textContent.includes(marker)), completed), false);
      await readOriginal();
      await gate.release();
    });
    await readOriginal();
    await main.withFileChooser([local], () => command.submitCommand(main, 'await chooseFile();'));
    await main.waitFor(() => !win_main.evaluating, 'the subsequent file selection completes');
    await command.runWorkspaceTest({
      name: 'the subsequent selection updates the workspace file',
      fun: function(assert, path) { assert.equal(readFile(path, 'utf8'), 'later import'); }
    }, assert, path);
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) await main.press('c', 2);
    await command.runCommand(main, 'deleteFile(' + JSON.stringify(path) + ');', 'gui-file-import-cleaned');
  }
}, { tags: ['gui', 'web', 'file-picker'], gui_overrides: ['browser-file-input-fallback', 'file-input-sources'], timeout_ms: 45000 });

tests.add('Interrupting Web picker imports releases an open file handle and a pending directory iteration', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const picker = (...args) => filePickerHostCommand(main, fixtures['file-picker'], ...args);
  const { open: [file], directory } = await picker('paths');
  const nested = directory + '/first.txt';
  const interrupt = async (kind, expression) => {
    const marker = 'jslab-picker-' + kind + '-should-not-finish';
    await picker('hold-io', kind);
    try {
      await command.submitCommand(main, 'await ' + expression + '; disp(' + JSON.stringify(marker) + ');');
      await assert.waitFor(async () => (await picker('io-state')).waiting, 'the selected handle reaches its actual browser I/O');
      await main.press('c', 2);
      await main.waitFor(() => !win_main.evaluating, 'the interrupted command retires while browser I/O is pending');
      assert.equal(await main.evaluate(marker => [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(row => row.textContent.includes(marker)), marker), false);
      if(kind === 'directory') {
        assert.deepEqual(await picker('io-state'), { waiting: true, returns: 1, reads: 0 });
      }
    } finally {
      await picker('release-io');
    }
  };
  try {
    await command.runCommand(main, 'writeFile(' + JSON.stringify(file) + ', "untouched");', 'picker-original-written');
    await interrupt('open', 'chooseFile()');
    await interrupt('directory', 'chooseFolder()');
    await command.runWorkspaceTest({
      name: 'retired handles leave the existing file and workspace folder intact',
      fun: async function(assert, file, nested) {
        assert.equal(readFile(file, 'utf8'), 'untouched');
        assert.equal(existFile(nested), false);
        await chooseFile();
        await chooseFolder();
        assert.equal(readFile(file, 'utf8'), 'first file');
        assert.equal(readFile(nested, 'utf8'), 'first file');
      }
    }, assert, file, nested);
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) await main.press('c', 2);
    await command.runWorkspaceTest({
      name: 'remove both picker targets from the isolated workspace',
      fun: function(assert, file, directory) {
        if(existFile(file)) assert.equal(deleteFile(file), true);
        if(existDirectory(directory)) assert.equal(deleteDir(directory), true);
      }
    }, assert, file, directory);
  }
}, { tags: ['gui', 'web', 'file-picker'], gui_overrides: ['file-picker'], timeout_ms: 50000 });

tests.add('A retired Web file input cannot interfere with an overlapping live file selection', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const sources = fixtures['file-input-sources'];
  const channel_name = 'gui-picker-overlap-' + randomUUID();
  const retired_name = channel_name + '-retired.txt';
  const current_name = channel_name + '-current.txt';
  const retired_file = await sources.write(retired_name, 'retired selection');
  const current_file = await sources.write(current_name, 'current selection');
  const paths = ['/workspace/' + retired_name, '/workspace/' + current_name];
  const marker = channel_name + '-one-caller-canceled';
  let selecting;
  try {
    await main.withFileChooserControl(async waitForChooser => {
      await command.submitCommand(main, 'await chooseFile();');
      const retired = await waitForChooser();
      await main.press('c', 2);
      await main.waitFor(() => !win_main.evaluating, 'the first picker command stops');
      assert.equal(await retired.connected(), false);

      selecting = command.runWorkspaceTest({
        name: 'select a file with two overlapping real picker requests',
        timeout_ms: 25000,
        fun: async function(assert, channel_name, marker, paths) {
          const controller = new AbortController();
          const channel = new BroadcastChannel(channel_name);
          channel.onmessage = () => controller.abort();
          try {
            const active = jsl.inter.env.showOpenDialog({ properties: ['openFile'] });
            const overlap = jsl.inter.env.showOpenDialog({ properties: ['openFile'] }, controller.signal);
            assert.equal(await overlap, false);
            disp(marker);
            assert.deepEqual(await active, [paths[1]]);
            assert.equal(existFile(paths[0]), false);
            assert.equal(readFile(paths[1], 'utf8'), 'current selection');
          } finally {
            channel.close();
          }
        }
      }, assert, channel_name, marker, paths);
      void selecting.catch(() => {});
      const current = await waitForChooser();
      await main.waitFor(() => {
        const { file_picker, files } = jslab_web;
        return files._file_input_dialogs.get(file_picker)?.waiters.size === 2;
      }, 'both active callers share the current real input');
      await main.evaluate(name => {
        const channel = new BroadcastChannel(name);
        channel.postMessage('cancel one caller');
        channel.close();
      }, channel_name);
      await main.waitFor(marker => [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(row => row.textContent.includes(marker)), 'one caller cancels without closing the shared input', 10000, marker);
      assert.equal(await current.connected(), true);
      await retired.select([retired_file]);
      await current.select([current_file]);
      await selecting;
      assert.equal(await current.connected(), false);
    });
  } finally {
    if(await main.evaluate(() => win_main.evaluating)) await main.press('c', 2);
    await selecting?.catch(() => {});
    await command.runWorkspaceTest({
      name: 'remove files from the picker overlap scenario',
      fun: function(assert, paths) {
        for(const file of paths) {
          if(existFile(file)) assert.equal(deleteFile(file), true);
        }
      }
    }, assert, paths);
  }
}, { tags: ['gui', 'web', 'file-picker'], gui_overrides: ['browser-file-input-fallback', 'file-input-sources'], timeout_ms: 50000 });

tests.add('Resetting the Web sandbox discards a late selection from the retired worker', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const picker = (...args) => filePickerHostCommand(main, fixtures['file-picker'], ...args);
  const { open: [file] } = await picker('paths');
  await picker('prepare', 'open', 'defer');
  await picker('hold-io', 'open');
  try {
    await command.runCommand(main, 'var gui_retired_picker = chooseFile();', 'gui-picker-reset-started');
    await assert.waitFor(async () => (await picker('requests')).some(request => request.kind === 'open'),
      'the old worker opens the real picker');
    const epoch = await main.evaluate(() => jslab_web.debug_inspection_epoch);
    await command.submitCommand(main, 'resetSandbox();');
    await main.waitFor(epoch => jslab_web.debug_inspection_epoch > epoch &&
      jslab_web.worker_debugger?.state === 'idle' && !jslab_web.runtime._sandbox_reset && !win_main.evaluating,
    'the replacement sandbox is ready in the Command Window', 15000, epoch);
    await picker('release', 'open');
    await command.runWorkspaceTest({
      name: 'the replacement workspace has neither the retired variable nor its file',
      fun: function(assert, file) {
        assert.equal(typeof gui_retired_picker, 'undefined');
        assert.equal(existFile(file), false);
      }
    }, assert, file);
    assert.equal((await picker('io-state')).waiting, false);

    await picker('release-io');
    await picker('prepare', 'open', 'select');
    await command.runWorkspaceTest({
      name: 'the replacement sandbox can select and read a file',
      fun: async function(assert, file) {
        await chooseFile();
        assert.equal(readFile(file, 'utf8'), 'first file');
      }
    }, assert, file);
  } finally {
    await picker('release', 'open');
    await picker('release-io');
    await command.runCommand(main, 'if(existFile(' + JSON.stringify(file) + ')) deleteFile(' + JSON.stringify(file) + ');',
      'gui-picker-reset-cleaned');
  }
}, { tags: ['gui', 'web', 'file-picker'], gui_overrides: ['file-picker'], timeout_ms: 45000 });

tests.add('Web Command Window updates worker files after host writes and retires rejected writes', async function(assert, fixtures) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const files = fixtures['web-workspace-file-observation'];
  const binary = '/workspace/gui-worker-cache-observed.bin';
  const denied = '/workspace/gui-worker-cache-denied.txt';
  const checkContents = expected => command.runWorkspaceTest({
    name: 'the active worker reads the host file',
    fun: function(assert, file, expected) { assert.deepEqual(Array.from(readFile(file)), expected); }
  }, assert, binary, expected);

  try {
    await files.watch(binary);
    await files.publishBytes(binary, [1, 2, 3]);
    await checkContents([1, 2, 3]);
    assert.equal(await files.copies(), 1);
    await checkContents([1, 2, 3]);
    assert.equal(await files.copies(), 1);

    await files.publishBytes(binary, [7]);
    await checkContents([7]);
    assert.equal(await files.copies(), 2);
    await checkContents([7]);
    assert.equal(await files.copies(), 2);

    const revision = await files.revision();
    for(const [index, [kind, content]] of [['text', '"stale"'], ['binary', 'Uint8Array.of(49)']].entries()) {
      const message = 'JSLAB test workspace ' + kind + ' write was rejected';
      await files.denyWrite(denied, message);
      await command.submitCommand(main, 'writeFile(' + JSON.stringify(denied) + ', ' + content + ');');
      await main.waitFor(message => !win_main.evaluating && [...document.querySelectorAll('#command-window-messages .error')]
        .some(row => row.textContent.includes(message)), 'the command reports the rejected host write', 20000, message);
      assert.equal(await files.revision(), revision);
      await command.runWorkspaceTest({
        name: 'the next workspace command sees no rejected file',
        fun: function(assert, file) { assert.equal(existFile(file), false); }
      }, assert, denied);
      assert.equal(await main.evaluate(file => jslab_web.fs.existsFileSync(file), denied), false);
      assert.equal(await files.copies(), 3 + index);
    }
  } finally {
    const paths = JSON.stringify([binary, denied]);
    await command.runCommand(main, 'for(const file of ' + paths + ') if(existFile(file)) deleteFile(file);', 'gui-worker-cache-cleaned');
  }
}, { tags: ['gui', 'workspace-file-cache'], gui_overrides: ['web-workspace-file-observation'],
  expected_command_errors: [/^Error: JSLAB test workspace text write was rejected(?:\n|$)/,
    /^Error: JSLAB test workspace binary write was rejected(?:\n|$)/], timeout_ms: 50000 });

tests.add('browser worker sees copied workspace files during the same command', function(assert, directory) {
  const file = name => pathJoin(directory, name);
  const source = file('source.bin');
  const existing = file('existing.js');
  const created = file('new.js');
  const fresh = file('fresh.txt');
  assert.equal(writeFile(source, new TextEncoder().encode('module.exports = 42;')), true);
  assert.equal(writeFile(existing, 'module.exports = 7;'), true);
  assert.equal(require(existing), 7);
  assert.equal(copyFile(file('SOURCE.bin'), created), true);
  assert.equal(copyFile(source, existing), true);
  assert.equal(existFile(created), true);
  assert.equal(require(created), 42);
  assert.equal(require(existing), 42);
  assert.equal(copyFile(file('missing.bin'), file('missing.js')), false);
  assert.equal(existFile(file('missing.js')), false);
  assert.equal(writeFile(file('created.txt'), 'fresh'), true);
  assert.equal(copyFile(file('created.txt'), fresh), true);
  assert.equal(readFile(fresh, 'utf8'), 'fresh');
  return fresh;
}, { tags: ['command-window', 'web', 'workspace-file-cache'], workspace_directory: {
  async verify(assert, file) {
    assert.equal(await gui_test_app.main.evaluate(file => jslab_web.fs.readTextFileSync(file), file), 'fresh');
  }
} });

tests.add('browser worker drops deleted workspace files during the same command', async function(assert, fixtures) {
  const files = fixtures['web-workspace-file-observation'];
  await files.watchRemoval('exact.js');
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'remove a cached module and a directory from an active Web workspace',
    workspace_directory: {
      async verify(assert, exact) {
        assert.deepEqual(await files.removals(), [{ result: { path: exact, recursive: false }, scans: 0 }]);
      }
    },
    workspace_fixture: fixtures['workspace-observation'],
    fun: function(assert, observe, directory) {
      const folder = pathJoin(directory, 'WorkerRemovalFixture');
      const nested = pathJoin(folder, 'nested');
      const one = pathJoin(folder, 'one.js');
      const exact = pathJoin(folder, 'exact.js');
      const two = pathJoin(folder, 'two.js');
      const three = pathJoin(nested, 'three.js');
      const sibling = pathJoin(directory, 'WorkerRemovalFixture-keep.js');
      assert.equal(mkdir(nested), true);
      for(const [file, value] of [[one, 1], [two, 2], [three, 3], [sibling, 4], [exact, 5]]) {
        assert.equal(writeFile(file, 'module.exports = ' + value + ';'), true);
      }
      assert.equal(require(one), 1);

      let scans = 0;
      observe(jsl.inter.execution.module_cache.files, 'keys', proceed => {
        scans++;
        return proceed();
      });
      assert.equal(deleteFile(pathJoin(folder, 'ONE.js')), true);
      assert.equal(scans, 0);
      assert.equal(existFile(one), false);
      assert.equal(deleteFile(exact), true);
      assert.equal(existFile(exact), false);
      assert.equal(existFile(two), true);
      assert.equal(deleteDir(pathJoin(directory, 'workerremovalfixture')), true);
      assert.equal(existFile(two), false);
      assert.equal(existFile(three), false);
      assert.equal(require(sibling), 4);
      return exact;
    }
  }, assert);
}, { tags: ['gui', 'web', 'workspace-file-cache'], gui_overrides: ['workspace-observation', 'web-workspace-file-observation'] });

exports.MODULE_TESTS = tests;
