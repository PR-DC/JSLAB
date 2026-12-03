/**
 * @file JSLAB file-system submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for file system test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER {

  /**
   * Runs with temp dir.
   * @param {*} fn Fn.
   * @returns {*}
   */
  static withTempDir(fn) {
    var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jslab-fs-test-'));
    try {
      return fn(dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  /**
   * Creates fs harness.
   * @param {*} [overrides] Overrides.
   * @returns {Object}
   */
  static createFsHarness(overrides = {}) {
    var errors = [];

    var env = {
      readFileSync: function() {
        return fs.readFileSync.apply(fs, arguments);
      },
      writeFileSync: function() {
        return fs.writeFileSync.apply(fs, arguments);
      },
      rmSync: function() {
        return fs.rmSync.apply(fs, arguments);
      },
      readDir: function() {
        return fs.readdirSync.apply(fs, arguments);
      },
      copyFileSync: function() {
        return fs.copyFileSync.apply(fs, arguments);
      },
      pathJoin: function() {
        return path.join.apply(path, arguments);
      },
      pathRelative: path.relative,
      pathIsAbsolute: path.isAbsolute,
      checkDirectory: function(target_path) {
        return fs.existsSync(target_path) && fs.statSync(target_path).isDirectory();
      },
      checkFile: function(target_path) {
        return fs.existsSync(target_path) && fs.statSync(target_path).isFile();
      },
      makeDirectory: function(dir_path) {
        fs.mkdirSync(dir_path, { recursive: true });
        return true;
      },
      showOpenDialogSync: function() {
        return undefined;
      },
      getDefaultPath: function(type) {
        return type === 'root' ? '/root' : '/tmp';
      },
      openFolder: function() {},
      openDir: function() {},
      showFileInFolder: function() {},
      showFileInDir: function() {},
      execSync: function() {},
      bin7zip: '7z',
      error: function(message) {
        errors.push(message);
      }
    };

    var path_api = {
      comparePaths: function(a, b) {
        return path.resolve(a) === path.resolve(b);
      },
      pathFileName: function(target_path) {
        return path.basename(target_path, path.extname(target_path));
      },
      pathExtName: function(target_path) {
        return path.extname(target_path);
      }
    };

    var jsl = {
      awaitResource: promise => Promise.resolve(promise),
      inter: {
        env: env,
        path: path_api,
        lang: {
          string: function(id) {
            return 'LANG_' + id;
          }
        }
      }
    };

    if(overrides.env) {
      Object.assign(env, overrides.env);
    }
    if(overrides.path) {
      Object.assign(path_api, overrides.path);
    }
    if(overrides.jsl) {
      Object.assign(jsl, overrides.jsl);
    }

    var file_system = new PRDC_JSLAB_LIB_FILE_SYSTEM(jsl);
    jsl.inter.format = new PRDC_JSLAB_LIB_FORMAT(jsl);
    return { file_system, jsl, env, errors };
  }
}


const fs = require('fs');
const os = require('os');
const path = require('path');
const { PRDC_JSLAB_LIB_FILE_SYSTEM } = require('../file-system');
const { PRDC_JSLAB_LIB_FORMAT } = require('../format');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('getContentFromCharRange reads and slices file text', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      readFileSync: function() {
        return 'abcdef';
      }
    }
  });

  var out = harness.file_system.getContentFromCharRange('dummy.txt', [1, 4]);
  assert.equal(out, 'bcd');
}, { tags: ['unit', 'file-system'] });

tests.add('moveFile short-circuits when source and destination are equal', function(assert) {
  var copied = 0;
  var removed = 0;
  var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      copyFileSync: function() {
        copied += 1;
      },
      rmSync: function() {
        removed += 1;
      }
    },
    path: {
      comparePaths: function() {
        return true;
      }
    }
  });

  var ok = harness.file_system.moveFile('a', 'a');
  assert.equal(ok, true);
  assert.equal(copied, 0);
  assert.equal(removed, 0);
}, { tags: ['unit', 'file-system'] });

tests.add('moveFile copies and removes source when paths differ', function(assert) {
  PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.withTempDir(function(temp_dir) {
    var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness();
    var src = path.join(temp_dir, 'src.txt');
    var dest = path.join(temp_dir, 'dest.txt');
    fs.writeFileSync(src, 'hello');

    var ok = harness.file_system.moveFile(src, dest);
    assert.equal(ok, true);
    assert.equal(fs.existsSync(src), false);
    assert.equal(fs.readFileSync(dest, 'utf8'), 'hello');
  });
}, { tags: ['unit', 'file-system'] });

tests.add('A failed file copy leaves the source untouched and reports failure', function(assert) {
  const { file_system, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      copyFileSync: () => false,
      rmSync: () => assert.fail('Removed the source after a failed copy')
    }
  });
  assert.equal(file_system.copyFile('source', 'destination'), false);
  assert.equal(file_system.moveFile('source', 'destination'), false);
  jsl.inter.env.copyFileSync = () => undefined;
  jsl.inter.env.rmSync = () => false;
  assert.equal(file_system.moveFile('source', 'destination'), false);
});

tests.add('copyFile and moveFile report filesystem exceptions and return false', function(assert) {
  const { file_system, errors } = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      copyFileSync() { throw Error('File is locked'); },
      rmSync() { assert.fail('Removed the source after a copy error'); }
    }
  });
  assert.equal(file_system.copyFile('source', 'destination'), false);
  assert.equal(file_system.moveFile('source', 'destination'), false);
  assert.deepEqual(errors, ['@copyFile: Error: File is locked', '@moveFile: Error: File is locked']);
}, { tags: ['unit', 'file-system'] });

tests.add('filesInFolder filters by extension and skips directories with matching names', function(assert) {
  const helper = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER;
  helper.withTempDir(folder => {
    const { file_system } = helper.createFsHarness();
    for(const name of ['a.txt', 'b.js', 'notes', 'c.js']) fs.writeFileSync(path.join(folder, name), '');
    fs.mkdirSync(path.join(folder, 'archive.js'));
    assert.deepEqual(file_system.filesInFolder(folder, 'js').sort(),
      ['b.js', 'c.js'].map(name => path.join(folder, name)));
    assert.deepEqual(file_system.filesInFolder(folder).sort(),
      ['a.txt', 'b.js', 'c.js'].map(name => path.join(folder, name)));
  });
}, { tags: ['unit', 'file-system'] });

tests.add('allFilesInFolder recursively flattens nested filenames', function(assert) {
  PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.withTempDir(function(temp_dir) {
    var src = path.join(temp_dir, 'src');
    fs.mkdirSync(path.join(src, 'inner'), { recursive: true });
    fs.writeFileSync(path.join(src, 'a.txt'), 'a');
    fs.writeFileSync(path.join(src, 'inner', 'b.txt'), 'b');
    fs.writeFileSync(path.join(src, 'inner', 'c.js'), 'c');

    var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness();
    var files = harness.file_system.allFilesInFolder(src).slice().sort();
    assert.deepEqual(files, ['a.txt', 'b.txt', 'c.js']);
  });
}, { tags: ['unit', 'file-system'] });

tests.add('allFilesInFolder uses one typed listing per directory and preserves traversal order', function(assert) {
  const root = path.resolve('listing-fixture');
  const child = path.join(root, 'nested');
  const names = Array.from({ length: 1000 }, (_, index) => 'sample' + index);
  const reads = [];
  const stats = [];
  const { file_system } = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({ env: {
    readDir(folder, options) {
      reads.push(folder);
      const entries = folder === root ? ['first', 'nested', 'last'] : names;
      return options?.withFileTypes ? entries.map(name => ({ name, isDirectory: () => name === 'nested' })) : entries;
    },
    checkDirectory(file) {
      stats.push(file);
      return file === child;
    }
  } });
  assert.deepEqual(file_system.allFilesInFolder(root), ['first', ...names, 'last']);
  assert.deepEqual(reads, [root, child]);
  assert.equal(stats.length, 0);
}, { tags: ['unit', 'file-system'] });

tests.add('copyDir recursively copies nested directory structure', function(assert) {
  PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.withTempDir(function(temp_dir) {
    var src = path.join(temp_dir, 'src');
    var dest = path.join(temp_dir, 'dest');
    fs.mkdirSync(path.join(src, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(src, 'root.txt'), 'root');
    fs.writeFileSync(path.join(src, 'nested', 'child.txt'), 'child');

    var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness();
    harness.file_system.copyDir(src, dest);

    assert.equal(fs.readFileSync(path.join(dest, 'root.txt'), 'utf8'), 'root');
    assert.equal(fs.readFileSync(path.join(dest, 'nested', 'child.txt'), 'utf8'), 'child');
  });
}, { tags: ['unit', 'file-system'] });

tests.add('Directory copy refuses descendants before creating them and preserves failure results', function(assert) {
  const { file_system, jsl, errors } = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      checkDirectory: () => true,
      makeDirectory: () => assert.fail('Created a directory inside its source'),
      readDir: () => false
    }
  });
  assert.equal(file_system.copyDir('source', path.join('source', 'nested')), false);
  assert.ok(errors[0].includes('LANG_789'));
  assert.equal(file_system.copyDir('source', 'other'), false);
  assert.equal(file_system.allFilesInFolder('source'), false);
  jsl.inter.env.checkDirectory = () => false;
  assert.equal(file_system.copyDir('source', 'other'), false);
  assert.ok(errors[1].includes('LANG_173'));
});

tests.add('Archive extraction does not copy over or remove the source archive', function(assert) {
  let result = { status: 0 };
  const { file_system, errors } = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      spawnSync(program, args) {
        assert.equal(program, '7z');
        assert.deepEqual(args, ['x', '-oarchive folder', '-y', '--', 'archive folder/source.7z']);
        return result;
      },
      copyFileSync: () => assert.fail('Copied the original archive'),
      rmSync: () => assert.fail('Removed the original archive')
    }
  });
  assert.equal(file_system.copyDir7z('archive folder/source.7z', 'archive folder'), undefined);
  result = { status: 1 };
  assert.equal(file_system.copyDir7z('archive folder/source.7z', 'archive folder'), false);
  assert.ok(errors[0].includes('LANG_790'));
});

tests.add('CSV reading distinguishes empty files from unreadable files', function(assert) {
  const { file_system, jsl } = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: { readFileSync: () => '\n  \r\n' }
  });
  assert.deepEqual(file_system.readcsv('empty.csv'), []);
  assert.deepEqual(file_system.readcsv('empty.csv', ',', true), []);
  jsl.inter.env.readFileSync = () => false;
  assert.equal(file_system.readcsv('missing.csv'), false);
});

tests.add('readcsv parses both header and non-header content', function(assert) {
  PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.withTempDir(function(temp_dir) {
    var file = path.join(temp_dir, 'data.csv');
    fs.writeFileSync(file, 'name,age\nAna,30\nBob,25\n');
    var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness();

    var with_header = harness.file_system.readcsv(file, ',', true);
    var without_header = harness.file_system.readcsv(file, ',', false);

    assert.deepEqual(with_header, [
      { name: 'Ana', age: '30' },
      { name: 'Bob', age: '25' }
    ]);
    assert.deepEqual(without_header, [
      ['name', 'age'],
      ['Ana', '30'],
      ['Bob', '25']
    ]);
  });
}, { tags: ['unit', 'file-system'] });

tests.add('readcsv preserves quoted delimiters, doubled quotes and multiline fields', function(assert) {
  const text = 'name,notes,score\r\nAna,"hills, trails\r\nsaid ""hello""",\r\n';
  const { file_system } = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: { readFileSync: () => text }
  });
  const notes = 'hills, trails\r\nsaid "hello"';
  assert.deepEqual(file_system.readcsv('fixture.csv'), [['name', 'notes', 'score'], ['Ana', notes, '']]);
  assert.deepEqual(file_system.readcsv('fixture.csv', ',', true), [{ name: 'Ana', notes, score: '' }]);
}, { tags: ['unit', 'file-system'] });

tests.add('chooseFile returns empty array and reports when user cancels', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      showOpenDialogSync: function() {
        return undefined;
      }
    }
  });

  var out = harness.file_system.chooseFile({ title: 'Pick a file' });
  assert.deepEqual(out, []);
  assert.ok(harness.errors.length > 0);
}, { tags: ['unit', 'file-system'] });

tests.add('chooseFile prefers synchronous dialog when both APIs are available', function(assert) {
  var async_calls = 0;
  var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      showOpenDialog: function() {
        async_calls += 1;
        return Promise.resolve({ canceled: false, filePaths: ['async.log'] });
      },
      showOpenDialogSync: function() {
        return ['sync.log'];
      }
    }
  });

  var out = harness.file_system.chooseFile({ title: 'Pick a file' });
  assert.deepEqual(out, ['sync.log']);
  assert.equal(async_calls, 0);
}, { tags: ['unit', 'file-system'] });

tests.add('chooseFile normalizes async Electron dialog results', async function(assert) {
  let reads = 0;
  var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      showOpenDialog: function() {
        return {
          get then() {
            if(++reads > 1) throw Error('then read twice');
            return resolve => resolve({ canceled: false, filePaths: ['C:/tmp/a.log', 'C:/tmp/b.log'] });
          }
        };
      },
      showOpenDialogSync: undefined
    }
  });

  var out = await harness.file_system.chooseFile({ title: 'Pick a file' });
  assert.equal(reads, 1);
  assert.deepEqual(out, ['C:/tmp/a.log', 'C:/tmp/b.log']);
}, { tags: ['unit', 'file-system', 'async'] });

tests.add('chooseFolder merges directory property and returns selected path list', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      showOpenDialogSync: function(options) {
        return options.properties.includes('openDirectory') ? ['C:/tmp'] : [];
      }
    }
  });

  var out = harness.file_system.chooseFolder({ title: 'Pick a folder' });
  assert.deepEqual(out, ['C:/tmp']);
}, { tags: ['unit', 'file-system'] });

tests.add('Async picker interruption does not publish a late selection', async function(assert) {
  let resolve_picker, interrupt;
  const cancellation = new Promise((resolve, reject) => { interrupt = reject; });
  const picker = new Promise(resolve => { resolve_picker = resolve; });
  const { file_system, jsl, errors } = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: { showOpenDialogSync: undefined, showOpenDialog: () => picker }
  });
  jsl.awaitResource = promise => Promise.race([promise, cancellation]);
  const selection = file_system.chooseFile();
  interrupt(Error('Execution interrupted'));
  await assert.rejects(selection, /Execution interrupted/);
  resolve_picker({ canceled: false, filePaths: ['late.csv'] });
  await picker;
  assert.deepEqual(errors, []);
});

tests.add('workspace clear retires open and save dialogs without publishing late results', async function(assert) {
  let finish_open, finish_save;
  const open = new Promise(resolve => { finish_open = resolve; });
  const save = new Promise((_resolve, reject) => { finish_save = reject; });
  let synchronous_fallbacks = 0;
  const { file_system, jsl, errors } = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      showOpenDialogSync: undefined,
      showOpenDialog: () => open,
      showSaveDialog: () => save,
      showSaveDialogSync() { synchronous_fallbacks++; return 'fallback.csv'; }
    }
  });
  const { PRDC_JSLAB_EXECUTION } = require('../jslab-execution');
  jsl.inter.execution = new PRDC_JSLAB_EXECUTION(jsl);
  const selecting = file_system.chooseFile();
  const saving = file_system._chooseSaveTarget({});
  jsl.inter.execution._abortResources();
  try {
    const combined = Promise.all([selecting, saving]);
    const result = await Promise.race([combined, new Promise(setImmediate)]);
    assert.deepEqual(result, [[], undefined]);
  } finally {
    finish_open({ canceled: false, filePaths: ['late.csv'] });
    finish_save(Error('Picker closed'));
    await Promise.allSettled([selecting, saving]);
  }
  assert.deepEqual(errors, []);
  assert.equal(synchronous_fallbacks, 0);
  jsl.inter.env.showSaveDialog = async () => false;
  assert.equal(await file_system._chooseSaveTarget({}), 'fallback.csv');
  assert.equal(synchronous_fallbacks, 1);
}, { tags: ['unit', 'file-system'] });

tests.add('save targets use browser handles and fall back to filesystem paths', async function(assert) {
  var local_calls = [], file_calls = [];
  var harness = PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createFsHarness({
    env: {
      saveLocalFile: async function(target, data, options) {
        local_calls.push({ target, data, options });
        return target.accepted;
      },
      writeFileSync: function(file_path, data) {
        file_calls.push({ file_path, data });
        return true;
      }
    }
  });
  var accepted = { filePath: 'accepted.txt', accepted: true };
  var rejected = { filePath: 'fallback.txt', accepted: false };
  await harness.file_system._writeSaveTarget(accepted, 'first', { mimeType: 'text/plain' });
  await harness.file_system._writeSaveTarget(rejected, 'second', { mimeType: 'text/plain' });
  await harness.file_system._writeSaveTarget('direct.txt', 'third', { mimeType: 'text/plain' });
  assert.equal(local_calls.length, 2);
  assert.equal(local_calls[0].options.filePath, 'accepted.txt');
  assert.deepEqual(file_calls, [
    { file_path: 'fallback.txt', data: 'second' },
    { file_path: 'direct.txt', data: 'third' }
  ]);
}, { tags: ['unit', 'file-system', 'async'] });

exports.MODULE_TESTS = tests;
