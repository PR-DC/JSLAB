/**
 * @file Browser file-service asset loading tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for asset loader test fixtures.
 */
class PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER {

  /**
   * Creates loader.
   * @returns {Object}
   */
  static createLoader() {
    var scripts = [];
    var context = {
      exports: {},
      require: name => {
        if(name === '../other-shared/text') {
          return require('../../other-shared/text');
        }
        if(name === '../sandbox/jslab-execution') {
          return require('../../sandbox/jslab-execution');
        }
        if(name === '../other-shared/svg-to-pdf') {
          return require('../../other-shared/svg-to-pdf');
        }
        throw Error('Unexpected file-service dependency: ' + name);
      },
      URL: URL,
      Map: Map,
      Error: Error,
      TextEncoder,
      location: { href: 'https://example.test/jslab/' },
      document: {
        baseURI: 'https://example.test/jslab/',
        createElement: function() {
          return { dataset: {} };
        },
        head: {
          appendChild: function(script) {
            scripts.push(script);
            Promise.resolve().then(function() {
              script.onload();
            });
          }
        }
      }
    };
    context.globalThis = context;
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'files.js'), 'utf8'), context);
    return { loader: context.exports.PRDC_JSLAB_WEB_FILES, scripts: scripts, context: context };
  }
}


const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('lazy asset loader deduplicates concurrent script requests', async function(assert) {
  var harness = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  var first = harness.loader.loadScript('./lib/example-1.0/example.js');
  var second = harness.loader.loadScript('./lib/example-1.0/example.js');
  assert.equal(first, second);
  assert.equal(await first, 'https://example.test/jslab/lib/example-1.0/example.js');
  assert.equal(harness.scripts.length, 1);
}, { tags: ['unit', 'web', 'lazy-assets'] });

tests.add('lazy asset loader respects loaded predicates and dependency order', async function(assert) {
  var harness = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  harness.context.ready = true;
  await harness.loader.loadScript('./already.js', function() {
    return harness.context.ready;
  });
  assert.equal(harness.scripts.length, 0);
  await harness.loader.loadScripts(['./first.js', './second.js']);
  assert.deepEqual(harness.scripts.map(function(script) {
    return script.src;
  }), [
    'https://example.test/jslab/first.js',
    'https://example.test/jslab/second.js'
  ]);
}, { tags: ['unit', 'web', 'lazy-assets'] });

tests.add('Workspace moves preserve case aliases and remove disk data only after the destination is durable', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  const source = '/workspace/Source.dat';
  const destination = '/workspace/Target.dat';
  workspace.writeBytesSync(source, [3, 4]);
  assert.equal(workspace.moveFileSync('/workspace/source.dat', source), true);
  assert.deepEqual(Array.from(workspace.readBytesSync(source)), [3, 4]);
  workspace.mode = 'opfs';
  let start_write, finish_write;
  const writing = new Promise(resolve => { start_write = resolve; });
  const calls = [];
  workspace._persistBytesToOpfs = (file, bytes) => {
    calls.push([file, Array.from(bytes)]);
    start_write();
    return new Promise(resolve => { finish_write = resolve; });
  };
  workspace._removeFromOpfs = async file => { calls.push(['remove', file]); };
  workspace.workspace_dir = {};
  workspace._hydrateCacheFromOpfs = async () => { calls.push(['refresh']); };
  assert.equal(workspace.moveFileSync(source, destination), true);
  const refreshing = workspace.refresh();
  await writing;
  assert.deepEqual(calls, [[destination, [3, 4]]]);
  finish_write();
  await refreshing;
  assert.deepEqual(calls, [[destination, [3, 4]], ['remove', source], ['refresh']]);
});

tests.add('A failed browser destination write leaves the original available', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  context.console = { error() {} };
  const source = '/workspace/source.dat';
  const destination = '/workspace/destination.dat';
  workspace.writeBytesSync(source, [3]);
  workspace.writeBytesSync(destination, [4]);
  workspace.mode = 'opfs';
  workspace._persistBytesToOpfs = async () => { throw Error('destination write failed'); };
  workspace._removeFromOpfs = () => assert.fail('Deleted the only durable source');
  assert.equal(workspace.moveFileSync(source, destination), true);
  await assert.rejects(workspace.flushWrites(), /destination write failed/);
  assert.deepEqual(Array.from(workspace.readBytesSync(source)), [3]);
  assert.deepEqual(Array.from(workspace.readBytesSync(destination)), [4]);
});

tests.add('A failed OPFS write aborts its stream and a queued write can still commit', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  workspace.mode = 'opfs';
  const events = [];
  let held = false;
  const file = {
    async createWritable() {
      if(held) throw Error('The previous writer still owns the file');
      held = true;
      return {
        async write(bytes) {
          events.push(bytes[0]);
          if(bytes[0] === 1) throw Error('Storage write failed');
        },
        async abort() { held = false; events.push('abort'); },
        async close() { held = false; events.push('commit'); }
      };
    }
  };
  workspace._getDirectoryHandle = async () => ({ getFileHandle: async () => file });
  const rejected = assert.rejects(workspace.writeBytes('/workspace/output', [1]), /Storage write failed/);
  const recovered = workspace.writeBytes('/workspace/output', [2]);
  await Promise.all([rejected, recovered]);
  assert.deepEqual(events, [1, 'abort', 2, 'commit']);
  assert.equal(held, false);
});

tests.add('browser synchronous overwrite bursts persist only their latest bytes between ordered operations', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  const file = '/workspace/output.bin';
  workspace.mode = 'opfs';
  const persisted = [];
  let start, release, barrier;
  const started = new Promise(resolve => { start = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  workspace._persistBytesToOpfs = async (_path, bytes) => {
    persisted.push(bytes[0]);
    if(persisted.length === 1) {
      start();
      await blocked;
    }
  };

  workspace.writeBytesSync(file, [0]);
  try {
    await started;
    for(let value = 1; value <= 100; value++) workspace.writeBytesSync(file, [value]);
    barrier = workspace.writeBytes(file, [101]);
    for(let value = 102; value <= 200; value++) workspace.writeBytesSync(file, [value]);
    assert.deepEqual(Array.from(workspace.readBytesSync(file)), [200]);
  } finally {
    release();
    await Promise.all([barrier, workspace.flushWrites()]);
  }
  assert.equal(persisted.length, 4);
  assert.deepEqual(persisted, [0, 100, 101, 200]);
}, { tags: ['unit', 'web', 'files'] });

tests.add('Browser diary appends reuse storage and keep one pending snapshot while storage is stalled', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  const log = '/workspace/diary.log';
  workspace.writeBytesSync(log, []);
  workspace.mode = 'opfs';
  const snapshots = [];
  let start, release;
  const started = new Promise(resolve => { start = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  workspace._persistBytesToOpfs = async (_file, bytes) => {
    snapshots.push(bytes);
    if(snapshots.length === 1) {
      start();
      await blocked;
    }
  };
  const stream = workspace.createAppendTextStream(log);
  stream.write('first\n');
  const backing_buffers = new Set();
  try {
    await started;
    for(let i = 0; i < 200; i++) {
      stream.write('line\n');
      backing_buffers.add(workspace.memory_files.get(log).data.buffer);
    }
    stream.end();
    assert.deepEqual(snapshots.map(bytes => Buffer.from(bytes).toString()), ['first\n']);
    assert.ok(backing_buffers.size <= 10, 'Diary buffer should grow geometrically');
  } finally {
    release();
    await workspace.flushWrites();
  }
  assert.deepEqual(snapshots.map(bytes => Buffer.from(bytes).toString()), ['first\n', 'first\n' + 'line\n'.repeat(200)]);
});

tests.add('Browser directory deletion orders pending appends and later writes within the subtree', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  const folder = '/workspace/logs';
  const log = folder + '/diary.log';
  const sibling = '/workspace/other.txt';
  workspace.makeDirectorySync(folder);
  workspace.mode = 'opfs';
  const calls = [];
  let finish_first, start_first;
  const started = new Promise(resolve => { start_first = resolve; });
  workspace._persistBytesToOpfs = (file, data) => {
    calls.push([file, Array.from(data)]);
    if(file === log && data.length === 1 && data[0] === 65) {
      start_first();
      return new Promise(resolve => { finish_first = resolve; });
    }
  };
  workspace._removeFromOpfs = async file => { calls.push(['removed', file]); };
  const stream = workspace.createAppendTextStream(log);
  stream.write('A');
  await started;
  stream.write('B');
  workspace.removeSync(folder);
  assert.equal(workspace.existsFileSync(log), false);
  stream.write('C');
  stream.end();
  await workspace.writeBytes(sibling, [33]);
  assert.deepEqual(calls.slice(-2), [[log, [65]], [sibling, [33]]]);
  finish_first();
  await workspace.flushWrites();
  assert.deepEqual(calls.slice(-3), [[log, [65, 66]], ['removed', folder], [log, [67]]]);
  assert.deepEqual(Array.from(workspace.readBytesSync(log)), [67]);
});

tests.add('Removing an exact cached file does not scan unrelated workspace entries', function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  const file = '/workspace/selected.txt';
  const sibling = '/workspace/other/preserved.txt';
  workspace.writeTextFileSync(file, 'selected');
  workspace.writeTextFileSync(sibling, 'preserved');
  let scans = 0;
  const keys = workspace.memory_files.keys.bind(workspace.memory_files);
  const directories = workspace.memory_dirs[Symbol.iterator].bind(workspace.memory_dirs);
  workspace.memory_files.keys = () => { scans++; return keys(); };
  workspace.memory_dirs[Symbol.iterator] = () => { scans++; return directories(); };

  const removed = workspace.removeSync(file, true);
  assert.equal(removed.path, file);
  assert.equal(removed.recursive, false);
  assert.equal(scans, 0);
  assert.equal(workspace.memory_files.has(file), false);
  assert.equal(new TextDecoder().decode(workspace.readBytesSync(sibling)), 'preserved');
  assert.equal(workspace.existsDirectorySync('/workspace/other'), true);
}, { tags: ['unit', 'web', 'filesystem'] });

tests.add('An OPFS read waits for deletion and cannot cache a file removed during the read', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  const file = '/workspace/old.txt';
  workspace.writeBytesSync(file, [1]);
  workspace.mode = 'opfs';
  let finish_delete, start_delete;
  const deleting = new Promise(resolve => { start_delete = resolve; });
  let disk_entry = true;
  workspace._removeFromOpfs = () => new Promise(resolve => {
    finish_delete = () => { disk_entry = false; resolve(); };
    start_delete();
  });
  workspace._getFileHandle = async () => {
    if(!disk_entry) throw Error('Missing from storage');
    return { getFile: async () => ({ arrayBuffer: async () => new Uint8Array([1]).buffer }) };
  };
  workspace.removeSync(file);
  const reading = workspace.readBytes(file);
  await deleting;
  finish_delete();
  await assert.rejects(reading, /Missing from storage/);
  assert.equal(workspace.existsFileSync(file), false);

  let finish_read, start_read;
  const started = new Promise(resolve => { start_read = resolve; });
  workspace._getFileHandle = async () => ({ getFile: async () => ({
    arrayBuffer: () => {
      start_read();
      return new Promise(resolve => { finish_read = resolve; });
    }
  }) });
  workspace._removeFromOpfs = async () => {};
  const old_read = workspace.readBytes(file);
  await started;
  workspace.removeSync(file);
  finish_read(new Uint8Array([1]).buffer);
  await Promise.all([old_read, workspace.flushWrites()]);
  assert.equal(workspace.existsFileSync(file), false);
});

tests.add('OPFS refresh preserves cache mutations made while the disk snapshot is being read', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  const path = '/workspace/current.txt';
  workspace.writeBytesSync(path, [1]);
  workspace.mode = 'opfs';
  workspace.workspace_dir = {};
  let finish_scan, start_scan;
  const scanning = new Promise(resolve => { start_scan = resolve; });
  workspace._hydrateDirectoryHandle = (_handle, _path, snapshot) => {
    snapshot.files.set(path, { data: new Uint8Array([1]) });
    start_scan();
    return new Promise(resolve => { finish_scan = resolve; });
  };
  workspace._persistBytesToOpfs = async () => {};
  const refreshing = workspace.refresh();
  await scanning;
  assert.deepEqual(Array.from(workspace.readBytesSync(path)), [1]);
  await workspace.writeBytes(path, [2]);
  finish_scan();
  await refreshing;
  assert.deepEqual(Array.from(workspace.readBytesSync(path)), [2]);
});

tests.add('an import canceled while reading a file releases the wait and preserves existing bytes', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  const path = '/workspace/selection.txt';
  workspace.writeBytesSync(path, [1]);
  for(const stage of ['handle', 'bytes']) {
    const controller = new AbortController();
    let finish_read;
    const waiting = new Promise(resolve => { finish_read = resolve; });
    const bytes = new Uint8Array([2]).buffer;
    const file = { name: 'selection.txt', arrayBuffer: () => stage === 'bytes' ? waiting : Promise.resolve(bytes) };
    const handle = { kind: 'file', name: file.name, getFile: () => waiting };
    const import_result = stage === 'handle' ? workspace.importFileHandles([handle], '/workspace', controller.signal) :
      workspace.importFiles([file], '/workspace', controller.signal);
    const outcome = import_result.then(() => 'imported', error => error.name);
    controller.abort();
    try {
      const result = await Promise.race([outcome, new Promise(resolve => setImmediate(resolve, 'pending'))]);
      assert.equal(result, 'AbortError', stage);
    } finally {
      finish_read(stage === 'handle' ? file : bytes);
      await outcome;
    }
    assert.deepEqual(Array.from(workspace.readBytesSync(path)), [1]);
  }
});

tests.add('a canceled directory import releases a pending directory entry', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  const controller = new AbortController();
  let finish_entry, finish_close, closes = 0, reads = 0;
  const handle = {
    name: 'selection', kind: 'directory',
    async *entries() {
      try {
        yield await new Promise(resolve => { finish_entry = resolve; });
      } finally {
        closes++;
        await new Promise(resolve => { finish_close = resolve; });
      }
    }
  };
  const importing = workspace.importDirectoryHandle(handle, '/workspace', controller.signal);
  const outcome = importing.then(() => 'imported', error => error.name);
  const tick = require('node:timers/promises').setImmediate;
  try {
    controller.abort();
    assert.equal(await Promise.race([outcome, tick('pending')]), 'AbortError');
  } finally {
    finish_entry(['late.txt', { kind: 'file', getFile() { reads++; } }]);
    await tick();
    finish_close?.();
    await outcome;
  }
  assert.equal(closes, 1);
  assert.equal(reads, 0);
  assert.equal(workspace.existsFileSync('/workspace/selection/late.txt'), false);
});

tests.add('directory imports preserve nested files and empty directories', async function(assert) {
  const { context } = PRDC_JSLAB_WEB_TESTS_FILES_TEST_HELPER.createLoader();
  const workspace = new context.exports.PRDC_JSLAB_WEB_FS();
  const file = { kind: 'file', async getFile() {
    return { size: 1, lastModified: 1, arrayBuffer: async () => new Uint8Array([42]).buffer };
  } };
  const handle = { name: 'selection', kind: 'directory', async *entries() {
    yield ['subfolder', { kind: 'directory', async *entries() { yield ['nested.bin', file]; } }];
    yield ['empty', { kind: 'directory', async *entries() {} }];
    yield ['root.bin', file];
  } };

  const imported = await workspace.importDirectoryHandle(handle, '/workspace', new AbortController().signal);

  const paths = ['/workspace/selection/subfolder/nested.bin', '/workspace/selection/root.bin'];
  assert.deepEqual(imported.map(entry => entry.path), paths);
  assert.deepEqual(paths.map(path => workspace.readBytesSync(path)[0]), [42, 42]);
  assert.equal(workspace.existsDirectorySync('/workspace/selection/empty'), true);
});

if(globalThis.gui_browser) {
  const { webTest } = require('./browser-test-utils');
  webTest(tests, 'web file-input dialog retires on abort and cannot complete the next selection', async function() {
    const { app } = GUI;
    const original = app.runtime_info.supports_open_picker;
    const controller = new AbortController();
    const clicked = [];
    const paths = ['/workspace/retired-input.txt', '/workspace/current-input.txt'];
    const capture = event => {
      if(event.target.matches('input[type=file]')) {
        event.preventDefault();
        clicked.push(event.target);
      }
    };
    const select = (input, path) => {
      const data = new DataTransfer();
      data.items.add(new File(['selected'], app.fs.basename(path)));
      input.files = data.files;
      input.dispatchEvent(new Event('change'));
    };
    document.addEventListener('click', capture, true);
    app.runtime_info.supports_open_picker = false;
    try {
      const retired = app.files._showOpenDialog({}, controller.signal);
      controller.abort();
      const nextTurn = new Promise(resolve => setTimeout(resolve, 0, 'pending'));
      GUI.eq(await Promise.race([retired, nextTurn]), false, 'aborted dialog settled');
      GUI.eq(clicked[0].isConnected, false, 'retired input detached');

      const current = app.files._showOpenDialog({});
      const overlapping = new AbortController();
      const canceled = app.files._showOpenDialog({}, overlapping.signal);
      GUI.eq(clicked.length, 2, 'overlapping requests share the input');
      overlapping.abort();
      GUI.eq(await canceled, false);
      GUI.eq(clicked[1].isConnected, true, 'active caller keeps the dialog open');
      select(clicked[0], paths[0]);
      select(clicked[1], paths[1]);
      GUI.eq((await current)?.[0], paths[1]);
      GUI.eq(app.fs.existsFileSync(paths[0]), false);
      GUI.eq(app.fs.readTextFileSync(paths[1]), 'selected');
      GUI.eq(clicked[1].isConnected, false, 'completed input detached');
    } finally {
      for(const input of clicked) input.dispatchEvent(new Event('cancel'));
      document.removeEventListener('click', capture, true);
      app.runtime_info.supports_open_picker = original;
      for(const path of paths) if(app.fs.existsFileSync(path)) app.fs.removeSync(path);
      await app.fs.flushWrites();
    }
  });

  webTest(tests, 'web recursive file listing returns the same ordered names in managed windows and workers', async function() {
    const app = GUI.app;
    const root = '/workspace/recursive-listing-fixture';
    try {
      app.fs.makeDirectorySync(root + '/nested');
      app.fs.writeTextFileSync(root + '/first.txt', '');
      app.fs.writeTextFileSync(root + '/nested/child.txt', '');
      app.fs.writeTextFileSync(root + '/tail.txt', '');
      const code = 'JSON.stringify(allFilesInFolder(' + JSON.stringify(root) + '));';
      const expected = '["first.txt","child.txt","tail.txt"]';
      GUI.eq((await app.ui_sandbox_api.evaluate(code)).value, expected);
      const result = await app.sandbox_api.evaluate(code);
      GUI.eq(result.success, true, JSON.stringify(result));
      GUI.eq(result.value, expected);
    } finally {
      if(app.fs.existsDirectorySync(root)) app.fs.removeSync(root);
      await app.fs.flushWrites();
    }
  });

  webTest(tests, 'web sandbox retires a browser file selection on clear or worker shutdown', async function() {
    const app = GUI.app;
    await app.runtime._startWorkerDebugger();
    const client = app.worker_debugger;
    const pick = globalThis.showOpenFilePicker;
    const supports_picker = app.runtime_info.supports_open_picker;
    const paths = ['/workspace/cleared-selection.txt', '/workspace/closed-selection.txt'];
    let choose, reads = 0;
    try {
      app.runtime_info.supports_open_picker = true;
      globalThis.showOpenFilePicker = () => new Promise(resolve => { choose = resolve; });
      for(const path of paths) {
        choose = undefined;
        const result = await client.evaluate('var pending_selection = chooseFile(); true;');
        GUI.eq(result.success, true, result.error);
        await GUI.wait(() => choose, 'browser file picker');
        if(path === paths[0]) {
          const cleared = await client.evaluate('jsl.clear(); true;');
          GUI.eq(cleared.success, true, cleared.error);
        } else {
          client.dispose();
        }
        choose([{ kind: 'file', name: app.fs.basename(path), async getFile() { reads++; return new File(['late'], path); } }]);
        await new Promise(resolve => requestAnimationFrame(resolve));
        GUI.eq(app.fs.existsFileSync(path), false);
      }
      GUI.eq(reads, 0);
    } finally {
      globalThis.showOpenFilePicker = pick;
      app.runtime_info.supports_open_picker = supports_picker;
      choose?.([]);
      client.dispose();
      app.worker_debugger = null;
      for(const path of paths) {
        if(app.fs.existsFileSync(path)) app.fs.removeSync(path);
      }
      await app.fs.flushWrites();
    }
  });
  webTest(tests, 'web workspace persists a directory delete between writes to its files', async function() {
    const workspace = GUI.app.fs;
    const folder = '/workspace/opfs-delete-order';
    const removed = folder + '/removed.txt';
    const updated = folder + '/updated.txt';
    try {
      workspace.writeTextFileSync(removed, 'old');
      workspace.writeTextFileSync(updated, 'before');
      workspace.removeSync(folder);
      workspace.writeTextFileSync(updated, 'after');
      await workspace.refresh();
      GUI.eq(workspace.existsFileSync(removed), false);
      GUI.eq(workspace.readTextFileSync(updated), 'after');
    } finally {
      workspace.removeSync(folder);
      await workspace.flushWrites();
    }
  });
  webTest(tests, 'web file assets load successfully and allow failed requests to be retried', async function() {
    const Files = GUI.app.files.constructor;
    const script = URL.createObjectURL(new Blob(['globalThis.__JSLAB_TEST_ASSET_LOADED__ = true;'], { type: 'text/javascript' }));
    try {
      GUI.eq(await Files.loadScript(script, () => globalThis.__JSLAB_TEST_ASSET_LOADED__ === true), script);
    } finally {
      delete globalThis.__JSLAB_TEST_ASSET_LOADED__;
      URL.revokeObjectURL(script);
    }
    const source = new URL('./lib/missing-file-service-asset.js', document.baseURI).href;
    for(let attempt = 0; attempt < 2; attempt++) {
      let failure;
      try {
        await Files.loadScript(source);
      } catch(error) {
        failure = error;
      }
      GUI.ok(failure && failure.message.includes('Unable to load web asset'));
      GUI.eq(Files._asset_requests.has(source), false);
    }
  });
}

tests.add('lazy browser math rendering skips nodes detached while the script loads', async function(assert) {
  const { PRDC_JSLAB_WEB_FILES } = require('../files');
  const { PRDC_JSLAB_WEB_MAIN_ADAPTER } = require('../renderer');
  const loadScripts = PRDC_JSLAB_WEB_FILES.loadScripts;
  const mathJax = Object.getOwnPropertyDescriptor(globalThis, 'MathJax');
  const calls = [];
  let finish;
  try {
    PRDC_JSLAB_WEB_FILES.loadScripts = () => new Promise(resolve => { finish = resolve; });
    Object.defineProperty(globalThis, 'MathJax', { configurable: true, value: {
      typesetPromise: nodes => calls.push(nodes)
    } });
    const detached = { isConnected: true };
    const live = { isConnected: true };
    const render = PRDC_JSLAB_WEB_MAIN_ADAPTER.prototype.typesetMath;
    const pending = render([detached, live]);
    detached.isConnected = false;
    finish();
    await pending;
    assert.deepEqual(calls, [[live]]);
    const retired = render([detached]);
    finish();
    await retired;
    assert.equal(calls.length, 1);
  } finally {
    PRDC_JSLAB_WEB_FILES.loadScripts = loadScripts;
    if(mathJax) Object.defineProperty(globalThis, 'MathJax', mathJax);
    else delete globalThis.MathJax;
  }
}, { tags: ['unit', 'web'] });

tests.add('a canceled SVG export releases its wait while another export loads the PDF assets', async function(assert) {
  const { PassThrough } = require('node:stream');
  const { PRDC_JSLAB_WEB_FILES } = require('../files');
  const files = new PRDC_JSLAB_WEB_FILES({});
  const loadScripts = PRDC_JSLAB_WEB_FILES.loadScripts;
  const originals = Object.fromEntries(['PDFDocument', 'SVGtoPDF'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const owner = new AbortController();
  let finish, conversions = 0, active, retired;
  const loading = new Promise(resolve => { finish = resolve; });
  try {
    PRDC_JSLAB_WEB_FILES.loadScripts = () => loading;
    globalThis.PDFDocument = PassThrough;
    globalThis.SVGtoPDF = (doc, source) => { conversions++; doc.write(Buffer.from(source)); };
    retired = files._svgToPdf('retired', 40, 20, [], owner.signal);
    active = files._svgToPdf('active', 40, 20);
    owner.abort();
    assert.equal(await Promise.race([retired, new Promise(resolve => setImmediate(resolve, 'pending'))]), false);
    assert.equal(conversions, 0);
    finish();
    assert.equal(Buffer.from(await active).toString(), 'active');
    assert.equal(conversions, 1);
  } finally {
    finish();
    await Promise.allSettled([active, retired]);
    PRDC_JSLAB_WEB_FILES.loadScripts = loadScripts;
    for(const [name, descriptor] of Object.entries(originals)) {
      if(descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}, { tags: ['unit', 'web'] });

tests.add('a failed browser file write releases its stream before falling back to a download', async function(assert) {
  const { PRDC_JSLAB_WEB_FILES } = require('../files');
  const files = new PRDC_JSLAB_WEB_FILES({});
  const actions = [];
  const warn = console.warn;
  files._downloadBlob = name => { actions.push(name); return true; };
  const target = files._rememberLocalSaveTarget('log.txt', {
    async createWritable() {
      return {
        async write() { throw Error('write failed'); },
        async abort() { actions.push('abort'); }
      };
    }
  });
  try {
    console.warn = error => actions.push(error.message);
    assert.equal(await files._saveLocalFile(target, 'content'), true);
    assert.deepEqual(actions, ['abort', 'write failed', 'log.txt']);
  } finally {
    console.warn = warn;
  }
}, { tags: ['unit', 'web'] });

tests.add('retiring an in-flight browser save aborts its stream without a fallback download', async function(assert) {
  const { PRDC_JSLAB_WEB_FILES } = require('../files');
  const files = new PRDC_JSLAB_WEB_FILES({});
  const lifetime = new AbortController();
  const actions = [];
  let start, finish, aborted;
  const writing = new Promise(resolve => { start = resolve; });
  const abort_result = new Promise(resolve => { aborted = resolve; });
  files._downloadBlob = () => { actions.push('download'); return true; };
  const target = files._rememberLocalSaveTarget('log.txt', {
    async createWritable() {
      return {
        write() {
          actions.push('write');
          start();
          return new Promise(resolve => { finish = resolve; });
        },
        async abort() { actions.push('abort'); aborted(); },
        async close() { actions.push('close'); }
      };
    }
  });
  const result = files._saveLocalFile(target, 'content', {}, lifetime.signal);
  await writing;
  lifetime.abort();
  try {
    const afterTurn = require('node:timers/promises').setImmediate;
    assert.equal(await Promise.race([abort_result.then(() => true), afterTurn(false)]), true);
    assert.equal(await Promise.race([result, afterTurn('still pending')]), false);
  } finally {
    finish();
    await result;
  }
  assert.equal(await result, false);
  assert.deepEqual(actions, ['write', 'abort']);
}, { tags: ['unit', 'web'] });

tests.add('a canceled browser save settles before its writable opens and aborts the late stream', async function(assert) {
  const { PRDC_JSLAB_WEB_FILES } = require('../files');
  const files = new PRDC_JSLAB_WEB_FILES({});
  const lifetime = new AbortController();
  const actions = [];
  let open;
  const target = files._rememberLocalSaveTarget('log.txt', {
    createWritable: () => new Promise(resolve => { open = resolve; })
  });
  files._downloadBlob = () => { actions.push('download'); return true; };
  const result = files._saveLocalFile(target, 'content', {}, lifetime.signal);
  const afterTurn = require('node:timers/promises').setImmediate;
  lifetime.abort();
  try {
    assert.equal(await Promise.race([result, afterTurn('still pending')]), false);
  } finally {
    open({
      write() { actions.push('write'); },
      close() { actions.push('close'); },
      abort() { actions.push('abort'); }
    });
    await result;
  }
  await afterTurn();
  assert.deepEqual(actions, ['abort']);
}, { tags: ['unit', 'web'] });

exports.MODULE_TESTS = tests;
