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
  static async withTempDir(fn) {
    const parent = fs.realpathSync(os.tmpdir());
    const dir = fs.mkdtempSync(path.join(parent, 'jslab-fs-test-'));
    try {
      return await fn(dir);
    } finally {
      const resolved = fs.realpathSync(dir);
      if(resolved !== dir || path.dirname(resolved) !== parent) throw Error('Unexpected MAT fixture directory');
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  }

  /**
   * Writes a synthetic MATLAB v7.3 class subsystem with object references and enumerations.
   * @param {string} filename Fixture destination.
   * @returns {Promise<Object>} Loaded HDF5 codec.
   */
  static async createMat73ObjectFixture(filename) {
    const codec = await import('h5wasm/node');
    await codec.ready;
    const file = new codec.File(filename, 'w');
    try {
      const refs = file.create_group('#refs#');
      const subsystem = file.create_group('#subsystem#');
      const write = (group, name, data, class_name, shape = [1, data.length]) => {
        const entry = group.create_dataset({ name, data, shape });
        if(class_name) entry.create_attribute('MATLAB_class', class_name);
        return entry;
      };
      const strings = Buffer.from('Test\0Sensor\0mass\0link\0string\0any\0Active\0');
      const class_start = 8 * Math.ceil((40 + strings.length) / 8);
      const regions = [
        [0, 0, 0, 0, 1, 2, 0, 0, 0, 5, 0, 0],                   // Empty class, Test.Sensor and string.
        [0, 0],                                                 // No saveobj values.
        [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 0, 2, 0, 2, 0, 0, 0, 3, 0],
        [0, 0, 2, 3, 1, 0, 4, 1, 1, 0, 1, 6, 1, 2, 1, 6, 1, 3], // Sensor and two string values.
        [0, 0]                                                  // No dynamic values.
      ];
      const offsets = [class_start];
      for(const region of regions) offsets.push(offsets[offsets.length - 1] + 4 * region.length);
      const metadata = Buffer.alloc(offsets[offsets.length - 1]);
      [2, 7, ...offsets].forEach((word, index) => metadata.writeUInt32LE(word, 4 * index));
      strings.copy(metadata, 40);
      regions.forEach((region, i) => region.forEach((word, j) => metadata.writeUInt32LE(word, offsets[i] + 4 * j)));
      const descriptor = new Uint32Array([0xDD000000, 2, 1, 1, 1, 1]);
      const empty = write(refs, 'empty', new Float64Array([0]), 'double');
      const string_words = new BigUint64Array([1n, 2n, 2n, 2n, 2n, 0n, 0xFFFFFFFFFFFFFFFFn, 1n, 0x0042DEF0D83Dn]);
      const scalar_words = new BigUint64Array([1n, 2n, 1n, 1n, 1n, 65n]);
      const self = write(refs, 'self', descriptor, 'uint32');
      const wrapper = [
        write(refs, 'metadata', Uint8Array.from(metadata), 'uint8'), empty,
        write(refs, 'mass', new Float64Array([99]), 'double'),
        self,
        write(refs, 'string', string_words, 'uint64', [string_words.length, 1]),
        write(refs, 'scalar', scalar_words, 'uint64', [scalar_words.length, 1]),
        write(refs, 'defaults', Array(3).fill(empty.create_reference()), 'cell')
      ];
      write(subsystem, 'MCOS', wrapper.map(entry => entry.create_reference()));
      for(const name of ['first', 'second']) {
        write(file, name, descriptor, 'Test.Sensor').create_attribute('MATLAB_object_decode', 3);
      }
      const label_array = write(file, 'labels', new Uint32Array([0xDD000000, 2, 1, 1, 2, 2]), 'string');
      label_array.create_attribute('MATLAB_object_decode', 3);
      const string_struct = file.create_group('string_struct');
      string_struct.create_attribute('MATLAB_class', 'struct');
      const text = write(string_struct, 'text', new Uint32Array([0xDD000000, 2, 1, 1, 3, 2]), 'string');
      text.create_attribute('MATLAB_object_decode', 3);
      const char = write(string_struct, 'plain', new Uint16Array([65]), 'char');
      write(file, 'string_cell', [text.create_reference(), char.create_reference(), label_array.create_reference()], 'cell');
      const records = file.create_group('records');
      records.create_attribute('MATLAB_class', 'struct');
      write(records, 'text', [char.create_reference(), text.create_reference()]);
      const no_fields = write(file, 'no_fields', new BigUint64Array([1n, 1n]), 'struct', [2]);
      no_fields.create_attribute('MATLAB_empty', new Uint8Array([1]), []);
      const enumerated = file.create_group('states');
      enumerated.create_attribute('MATLAB_class', 'Test.Sensor');
      enumerated.create_attribute('MATLAB_object_decode', 3);
      for(const [name, values] of Object.entries({
        EnumerationInstanceTag: [0xDD000000], ClassName: [1], BuiltinClassName: [0], ValueNames: [7], ValueIndices: [0, 0]
      })) {
        write(enumerated, name, Uint32Array.from(values), 'uint32');
      }
      write(enumerated, 'Values', [self.create_reference()], 'cell');
    } finally {
      file.close();
    }
    fs.writeFileSync(filename, this.mat73Bytes(filename));
    return codec;
  }

  /**
   * Prepends the MATLAB user block to an HDF5 reference file.
   * @param {string} filename HDF5 file.
   * @returns {Buffer} MAT v7.3 file bytes.
   */
  static mat73Bytes(filename) {
    const header = Buffer.alloc(512);
    header.fill(32, 0, 116);
    header.write('MATLAB 7.3 MAT-file, Platform: JSLAB test, HDF5 schema 1.00 .');
    header.set([0, 2, 73, 77], 124);
    return Buffer.concat([header, fs.readFileSync(filename)]);
  }

  /**
   * Builds a MAT v7.3 reference file with HDF5 and MATLAB class records.
   * @param {Function} build Defines the objects and their saved properties.
   * @returns {Promise<string[]>} Base64 fixture argument for the Command Window.
   */
  static mat73ClassFixture(build) {
    return this.withTempDir(async folder => {
      const codec = await import('h5wasm/node');
      await codec.ready;
      const filename = path.join(folder, 'classes.mat');
      const file = new codec.File(filename, 'w');
      try {
        const refs = file.create_group('#refs#');
        const subsystem = file.create_group('#subsystem#');
        const names = new Map();
        const class_ids = new Map();
        const classes = [[0, 0, 0, 0]];
        const objects = [[0, 0, 0, 0, 0, 0]];
        const properties = [[0, 0]];
        const values = [];
        let entries = 0;
        const nameId = name => {
          if(!names.has(name)) names.set(name, names.size + 1);
          return names.get(name);
        };
        const dataset = (data, type, shape, group = refs, name = 'ref_' + ++entries) => {
          const entry = group.create_dataset({ name, data, shape });
          entry.create_attribute('MATLAB_class', type);
          return entry;
        };
        const matrix = (values, [rows, cols], type = 'double') => {
          const data = type === 'uint64' ? BigUint64Array.from(values) : Float64Array.from(values);
          return dataset(data, type, [cols, rows]);
        };
        const characters = lines => {
          const rows = lines.length, cols = lines[0].length;
          const codes = Uint16Array.from({ length: rows * cols }, (_, index) =>
            lines[index % rows].charCodeAt(Math.floor(index / rows)));
          return dataset(codes, 'char', [cols, rows]);
        };
        const cell = (values, [rows, cols] = [1, values.length]) => {
          if(!values.length) {
            const entry = dataset(new BigUint64Array([BigInt(rows), BigInt(cols)]), 'cell', [2]);
            entry.create_attribute('MATLAB_empty', new Uint8Array([1]), []);
            return entry;
          }
          return dataset(values.map(value => encode(value).create_reference()), 'cell', [cols, rows]);
        };
        const encode = value => {
          if(typeof value === 'string') return characters([value]);
          if(typeof value === 'boolean') return dataset(Uint8Array.of(Number(value)), 'logical', [1, 1]);
          if(typeof value === 'number') return matrix([value], [1, 1]);
          if(Array.isArray(value)) return cell(value);
          if(value?.create_reference) return value;
          const group = refs.create_group('ref_' + ++entries);
          group.create_attribute('MATLAB_class', 'struct');
          for(const [key, field] of Object.entries(value)) {
            group.create_dataset({ name: key, data: [encode(field).create_reference()], shape: [1, 1] });
          }
          return group;
        };
        const object = (class_name, fields, name) => {
          if(!class_ids.has(class_name)) {
            const parts = class_name.split('.');
            const local = parts.pop();
            class_ids.set(class_name, classes.length);
            classes.push([parts.length ? nameId(parts.join('.')) : 0, nameId(local), 0, 0]);
          }
          const id = objects.length;
          const class_id = class_ids.get(class_name);
          objects.push([class_id, 0, 0, 0, properties.length, 0]);
          const records = Object.entries(fields).flatMap(([key, value]) =>
            [nameId(key), 1, values.push(encode(value).create_reference()) - 1]);
          const region = [records.length / 3, ...records];
          if(region.length % 2) region.push(0);
          properties.push(region);
          const entry = dataset(Uint32Array.of(0xDD000000, 2, 1, 1, id, class_id), class_name, [1, 6], name ? file : refs, name);
          entry.create_attribute('MATLAB_object_decode', 3);
          return entry;
        };
        const complex = (real, imag) => dataset(new Map([['real', Float64Array.from(real)], ['imag', Float64Array.from(imag)]]),
          'double', [real.length, 1]);
        build({ object, matrix, cell, complex, characters });

        const strings = Buffer.from(Array.from(names.keys()).join('\0') + '\0');
        const regions = [classes.flat(), [0, 0], objects.flat(), properties.flat(), [0, 0]];
        const offsets = [8 * Math.ceil((40 + strings.length) / 8)];
        for(const region of regions) offsets.push(offsets.at(-1) + 4 * region.length);
        const metadata = Buffer.alloc(offsets.at(-1));
        [2, names.size, ...offsets].forEach((word, index) => metadata.writeUInt32LE(word, index * 4));
        strings.copy(metadata, 40);
        regions.forEach((region, index) => region.forEach((word, column) =>
          metadata.writeUInt32LE(word, offsets[index] + 4 * column)));
        const header = dataset(Uint8Array.from(metadata), 'uint8', [1, metadata.length]);
        const empty = matrix([0], [1, 1]);
        const defaults = cell(Array(classes.length).fill(empty));
        const references = [header.create_reference(), empty.create_reference(), ...values, defaults.create_reference()];
        dataset(references, 'cell', [1, references.length], subsystem, 'MCOS');
      } finally {
        file.close();
      }
      return [this.mat73Bytes(filename).toString('base64')];
    });
  }
}


const fs = require('fs');
const os = require('os');
const path = require('path');
const { addFilePickerTest, filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


/**
 * Registers a file operation against a real disposable workspace directory.
 * @param {string} name Scenario name.
 * @param {Function} fun Command Window assertions for the directory.
 * @param {Object} [options] Tags, workspace timeout, fixture arguments and required capabilities.
 * @returns {void}
 */
function workspaceFileTest(name, fun, { tags = [], timeout_ms = 10000, args = [], verify, gui_requires } = {}) {
  if(!globalThis.gui_test_app) return;
  tests.add(name, fun, { tags: ['command-window', 'file-system', ...tags], timeout_ms, gui_requires,
    workspace_directory: { args, verify } });
}

workspaceFileTest('getContentFromCharRange reads and slices file text', function(assert, directory) {
  const file = pathJoin(directory, 'sample.txt');
  assert.ok(writeFile(file, 'abcdef') !== false);
  assert.equal(getContentFromCharRange(file, [1, 4]), 'bcd');
});

workspaceFileTest('File commands resolve relative paths and refuse to delete an empty path', function(assert, directory, desktop) {
  const previous = jsl.current_path;
  const processDirectory = desktop ? process.cwd() : undefined;
  const selected = pathJoin(directory, 'selected.txt');
  const retained = pathJoin(directory, 'retained.txt');
  assert.ok(writeFile(retained, 'keep this') !== false);
  try {
    cd(directory);
    assert.equal(readFile('retained.txt', 'utf8'), 'keep this');
    assert.equal(writeFile('selected.txt', 'remove this'), true);
    assert.equal(deleteFile(''), false);
    assert.equal(readFile(selected, 'utf8'), 'remove this');
    assert.equal(deleteFile('selected.txt'), true);
    assert.equal(checkFile(selected), false);
    assert.equal(mkdir('empty'), true);
    assert.equal(deleteDir('empty'), true);
    assert.equal(existDirectory(pathJoin(directory, 'empty')), false);
    assert.equal(readFile(retained, 'utf8'), 'keep this');
    if(desktop) {
      const { pathToFileURL } = require('node:url');
      const { openSync, closeSync } = require('node:fs');
      assert.equal(readFile(pathToFileURL(retained), 'utf8'), 'keep this');
      const descriptor = openSync(retained, 'r');
      try {
        assert.equal(readFile(descriptor, 'utf8'), 'keep this');
      } finally {
        closeSync(descriptor);
      }
      assert.equal(process.cwd(), processDirectory);
    }
  } finally {
    cd(previous);
  }
}, { args: () => [Boolean(globalThis.gui_desktop)] });

workspaceFileTest('moveFile preserves an aliased source and removes it when moving to a different path', function(assert, directory) {
  const source = pathJoin(directory, 'src.txt');
  const destination = pathJoin(directory, 'dest.txt');
  const alias = directory + pathSep() + '.' + pathSep() + 'src.txt';
  assert.ok(writeFile(source, 'hello') !== false);
  assert.equal(moveFile(source, alias), true);
  assert.equal(readFile(source, 'utf8'), 'hello');
  assert.equal(moveFile(source, destination), true);
  assert.equal(existFile(source), false);
  assert.equal(readFile(destination, 'utf8'), 'hello');
});

workspaceFileTest('A failed file copy leaves the source untouched and reports failure', function(assert, directory) {
  const source = pathJoin(directory, 'source.txt');
  const destination = pathJoin(directory, 'existing-folder');
  assert.ok(writeFile(source, 'keep the source') !== false);
  assert.equal(mkdir(destination), true);
  for(const operation of [copyFile, moveFile]) {
    assert.equal(operation(source, destination), false);
    assert.equal(readFile(source, 'utf8'), 'keep the source');
    assert.equal(existDirectory(destination), true);
    assert.equal(existFile(destination), false);
  }
});

workspaceFileTest('copyFile and moveFile reject a directory source and preserve the destination', function(assert, directory) {
  const source = pathJoin(directory, 'source-folder');
  const child = pathJoin(source, 'child.txt');
  const destination = pathJoin(directory, 'existing.txt');
  assert.equal(mkdir(source), true);
  assert.ok(writeFile(child, 'keep the child') !== false);
  assert.ok(writeFile(destination, 'keep the destination') !== false);
  for(const operation of [copyFile, moveFile]) {
    assert.equal(operation(source, destination), false);
    assert.equal(readFile(destination, 'utf8'), 'keep the destination');
    assert.equal(readFile(child, 'utf8'), 'keep the child');
  }
});

workspaceFileTest('filesInFolder filters by extension and skips directories with matching names', function(assert, directory) {
  for(const name of ['a.txt', 'b.js', 'notes', 'c.js']) {
    assert.ok(writeFile(pathJoin(directory, name), '') !== false);
  }
  assert.equal(mkdir(pathJoin(directory, 'archive.js')), true);
  assert.deepEqual(filesInFolder(directory, 'js').sort(), ['b.js', 'c.js'].map(name => pathJoin(directory, name)));
  assert.deepEqual(filesInFolder(directory).sort(), ['a.txt', 'b.js', 'c.js'].map(name => pathJoin(directory, name)));
});

workspaceFileTest('allFilesInFolder preserves directory order across nested levels', async function(assert, directory) {
  const child = pathJoin(directory, 'm-nested');
  const grandchild = pathJoin(child, 'm-deeper');
  assert.equal(mkdir(grandchild), true);
  for(const name of ['a-first', 'z-last']) {
    assert.ok(writeFile(pathJoin(directory, name), '') !== false);
    assert.ok(writeFile(pathJoin(child, name), '') !== false);
  }
  for(const name of ['sample-3', 'sample-1', 'sample-2']) {
    assert.ok(writeFile(pathJoin(grandchild, name), '') !== false);
  }
  const grandchildren = Array.from(readDir(grandchild));
  const children = Array.from(readDir(child)).flatMap(name => name === 'm-deeper' ? grandchildren : [name]);
  const expected = Array.from(readDir(directory)).flatMap(name => name === 'm-nested' ? children : [name]);
  assert.equal(expected.length, 7);
  assert.deepEqual(allFilesInFolder(directory), expected);
  const listing = await parallel.parfor(0, 0, 1, 1, { directory }, null,
    () => allFilesInFolder(globalThis.directory), true).finally(() => parallel.terminate());
  assert.deepEqual(listing, [expected]);
}, { tags: ['directory-traversal'], timeout_ms: 30000 });

workspaceFileTest('Deleting and recreating a directory keeps only the new workspace files', function(assert, directory) {
  const folder = pathJoin(directory, 'scratch');
  const removed = pathJoin(folder, 'removed.txt');
  const updated = pathJoin(folder, 'updated.txt');
  const sibling = pathJoin(directory, 'outside.txt');
  assert.equal(mkdir(folder), true);
  for(const [file, text] of [[removed, 'old'], [updated, 'before'], [sibling, 'keep']]) {
    assert.ok(writeFile(file, text) !== false);
  }
  assert.equal(deleteDir(folder), true);
  assert.equal(mkdir(folder), true);
  assert.ok(writeFile(updated, 'after') !== false);
  assert.equal(existFile(removed), false);
  assert.equal(readFile(updated, 'utf8'), 'after');
  assert.equal(readFile(sibling, 'utf8'), 'keep');
  return { removed, updated, sibling };
}, {
  async verify(assert, paths) {
    if(globalThis.gui_desktop) return;
    const stored = await gui_test_app.main.evaluate(async ({ removed, updated, sibling }) => {
      await jslab_web.fs.refresh();
      return [jslab_web.fs.existsFileSync(removed), jslab_web.fs.readTextFileSync(updated), jslab_web.fs.readTextFileSync(sibling)];
    }, paths);
    assert.deepEqual(stored, [false, 'after', 'keep']);
  }
});

workspaceFileTest('copyDir recursively copies nested directory structure', function(assert, directory) {
  const source = pathJoin(directory, 'src');
  const destination = pathJoin(directory, 'dest');
  assert.equal(mkdir(pathJoin(source, 'nested')), true);
  assert.ok(writeFile(pathJoin(source, 'root.txt'), 'root') !== false);
  assert.ok(writeFile(pathJoin(source, 'nested', 'child.txt'), 'child') !== false);
  assert.ok(copyDir(source, destination) !== false);
  assert.equal(readFile(pathJoin(destination, 'root.txt'), 'utf8'), 'root');
  assert.equal(readFile(pathJoin(destination, 'nested', 'child.txt'), 'utf8'), 'child');
});

workspaceFileTest('Directory copy refuses descendants before creating them and reports missing sources', function(assert, directory) {
  const source = pathJoin(directory, 'source');
  const nested = pathJoin(source, 'nested');
  const missing = pathJoin(directory, 'missing');
  const other = pathJoin(directory, 'other');
  assert.equal(mkdir(source), true);
  assert.ok(writeFile(pathJoin(source, 'a.txt'), 'keep the source') !== false);
  assert.throws(() => copyDir(source, nested), /Cannot copy a directory into one of its subdirectories/);
  assert.equal(existDirectory(nested), false);
  assert.throws(() => copyDir(missing, other), /Source directory does not exist/);
  assert.equal(existDirectory(other), false);
  assert.equal(allFilesInFolder(missing), false);
  assert.equal(readFile(pathJoin(source, 'a.txt'), 'utf8'), 'keep the source');
});

workspaceFileTest('Archive extraction does not copy over or remove the source archive', function(assert, directory, encoded) {
  const contents = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
  const folder = pathJoin(directory, 'archive folder');
  const source = pathJoin(folder, 'source.7z');
  assert.equal(mkdir(folder), true);
  assert.ok(writeFile(source, contents) !== false);
  assert.equal(copyDir7z(source, folder), undefined);
  assert.equal(readFile(pathJoin(folder, 'message.txt'), 'utf8'), 'archive contents');
  assert.deepEqual(Array.from(readFile(source)), Array.from(contents));
  const invalid = pathJoin(folder, 'invalid.7z');
  assert.ok(writeFile(invalid, 'not an archive') !== false);
  assert.throws(() => copyDir7z(invalid, folder), /Archive extraction failed/);
  assert.equal(readFile(invalid, 'utf8'), 'not an archive');
  assert.deepEqual(Array.from(readFile(source)), Array.from(contents));
}, {
  gui_requires: ['native-archive-extraction'],
  args: () => PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.withTempDir(folder => {
    const archive = path.join(folder, 'input.7z');
    fs.writeFileSync(path.join(folder, 'message.txt'), 'archive contents');
    require('node:child_process').execFileSync(require('7zip-bin').path7za,
      ['a', '-t7z', archive, 'message.txt'], { cwd: folder, stdio: 'pipe', windowsHide: true });
    return [fs.readFileSync(archive).toString('base64')];
  })
});

workspaceFileTest('readcsv handles header and row output, quoted fields, and empty or missing files', function(assert, directory) {
  const empty = pathJoin(directory, 'empty.csv');
  assert.ok(writeFile(empty, '\n  \r\n') !== false);
  assert.deepEqual(readcsv(empty), []);
  assert.deepEqual(readcsv(empty, ',', true), []);
  assert.equal(readcsv(pathJoin(directory, 'missing.csv')), false);

  const file = pathJoin(directory, 'data.csv');
  assert.ok(writeFile(file, 'name,age\nAna,30\nBob,25\n') !== false);
  assert.deepEqual(readcsv(file, ',', true), [
    { name: 'Ana', age: '30' },
    { name: 'Bob', age: '25' }
  ]);
  assert.deepEqual(readcsv(file, ',', false), [['name', 'age'], ['Ana', '30'], ['Bob', '25']]);

  const quoted = pathJoin(directory, 'quoted.csv');
  const text = 'name,notes,score\r\nAna,"hills, trails\r\nsaid ""hello""",\r\n';
  const notes = 'hills, trails\r\nsaid "hello"';
  assert.ok(writeFile(quoted, text) !== false);
  assert.deepEqual(readcsv(quoted), [['name', 'notes', 'score'], ['Ana', notes, '']]);
  assert.deepEqual(readcsv(quoted, ',', true), [{ name: 'Ana', notes, score: '' }]);
});

addFilePickerTest(tests, 'chooseFile reports cancellation from the active host picker', async function(assert, picker) {
  await picker.call('prepare', 'open', 'cancel');
  await assert.rejects(async () => await chooseFile({ title: picker.key }), /@chooseFile:/);
  const requests = await picker.call('requests');
  assert.deepEqual(requests.map(({ kind, sync }) => [kind, sync]), [['open', picker.electron]]);
});

for(const mode of ['select', 'async']) {
  const name = mode === 'select' ? 'chooseFile uses the host synchronous dialog when available' :
    'chooseFile normalizes multiple paths from an asynchronous picker';
  addFilePickerTest(tests, name, async function(assert, picker, mode) {
    await picker.call('prepare', 'open', mode);
    const options = { title: picker.key, properties: ['openFile', 'multiSelections'], filters: [{ name: 'Text', extensions: ['txt'] }] };
    const thenReads = picker.electron && mode === 'async' ? picker.observeNativeOpenThen() : undefined;
    const pending = chooseFile(options);
    const synchronous = picker.electron && mode === 'select';
    assert.equal(typeof pending.then === 'function', !synchronous);
    const files = await pending;
    try {
      assert.equal(files.length, 2);
      if(thenReads) assert.equal(thenReads(), 1);
      assert.deepEqual(files.map(file => readFile(file, 'utf8')), ['first file', 'second file']);
      const requests = await picker.call('requests');
      assert.deepEqual(requests.map(({ kind, sync }) => [kind, sync]), picker.electron && mode === 'async' ?
        [['open', true], ['open', false]] : [['open', synchronous]]);
      const chosen = requests.at(-1).options;
      if(picker.electron) {
        for(const { owner, options } of requests) {
          assert.equal(owner, 'sandbox.html');
          assert.ok(options.properties.includes('openFile') && options.properties.includes('multiSelections'));
          assert.ok(typeof options.icon === 'string' && /[\\/]icons[\\/]icon\.(?:ico|png)$/.test(options.icon));
        }
      } else {
        assert.equal(chosen.multiple, true);
      }
    } finally {
      if(!picker.electron) files.forEach(file => deleteFile(file));
    }
  }, {}, mode);
}

addFilePickerTest(tests, 'chooseFolder selects a directory containing a readable file', async function(assert, picker) {
  const directories = await chooseFolder({ title: picker.key });
  try {
    assert.equal(directories.length, 1);
    assert.equal(readFile(pathJoin(directories[0], 'first.txt'), 'utf8'), 'first file');
    const [request] = await picker.call('requests');
    assert.equal(request.kind, 'directory');
    if(picker.electron) assert.deepEqual(request.options.properties, ['openDirectory']);
    else assert.equal(request.options.mode, 'read');
  } finally {
    if(!picker.electron) deleteDir(directories[0]);
  }
});

for(const kind of ['open', 'save']) {
  tests.add('Command Window interruption discards a late ' + kind + ' dialog result', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const fixture = fixtures['file-picker'];
    const before = 'JSLAB picker interruption ready ' + fixture.key;
    const after = 'JSLAB picker unexpectedly completed ' + fixture.key;
    const options = { title: fixture.key, properties: ['openFile', 'multiSelections'] };
    const select = kind === 'open' ? 'chooseFile' : 'jsl.inter.file_system._chooseSaveTarget';
    const command = [
      'globalThis.gui_file_picker_signal = jsl.inter.execution.signal();',
      'disp(' + JSON.stringify(before) + ');',
      'await ' + select + '(' + JSON.stringify(options) + ');',
      'disp(' + JSON.stringify(after) + ');'
    ].join('\n');
    await filePickerHostCommand(main, fixture, 'prepare', kind, 'defer');
    try {
      await PRDC_JSLAB_GUI_TESTER.submitCommand(main, command);
      await main.waitFor(marker => win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(entry => entry.textContent.includes(marker)), 'Command Window awaiting the file picker', 15000, before);
      await assert.waitFor(async () => {
        const requests = await filePickerHostCommand(main, fixture, 'requests');
        return requests.some(request => request.kind === kind && !request.sync);
      }, 'the async picker request to reach the host');
      await main.press('c', 2);
      await main.waitFor(() => !win_main.evaluating, 'the interrupted picker command to stop');
      await filePickerHostCommand(main, fixture, 'release', kind);
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'visible workspace after the late picker response',
        fun: async function(assert, fixture, kind) {
          assert.equal(gui_file_picker_signal.aborted, true);
          assert.equal(jsl.inter.execution.signal().aborted, false);
          if(kind === 'open' && !fixture.electron) {
            assert.equal(checkFile('/workspace/' + fixture.key + '-first.txt'), false);
            assert.equal(checkFile('/workspace/' + fixture.key + '-second.txt'), false);
          }
        }
      }, assert, fixture, kind);
      assert.equal(await main.evaluate(marker => [...document.querySelectorAll('#command-window-messages .data-in')]
        .some(entry => entry.textContent.includes(marker)), after), false);
    } finally {
      if(await main.evaluate(() => win_main.evaluating)) {
        await main.press('c', 2);
        await main.waitFor(() => !win_main.evaluating, 'picker cleanup can use the Command Window');
      }
      await PRDC_JSLAB_GUI_TESTER.runCommand(main, 'delete globalThis.gui_file_picker_signal;', 'File picker test cleaned up');
    }
  }, { tags: ['gui', 'file-system', 'file-picker'], gui_overrides: ['file-picker'], timeout_ms: 30000 });
}

addFilePickerTest(tests, 'workspace clear retires open and save dialogs without publishing late results', async function(assert, picker) {
  const { file_system } = jsl.inter;
  const codecs = ['PRDC_JSLAB_MAT_FILE_FACTORY', 'PRDC_JSLAB_FITS_FILE_FACTORY'];
  if(!picker.electron) {
    await jsl.inter.env.getMatFileWasm();
    await jsl.inter.env.getFitsFileWasm();
    assert.ok(codecs.every(name => !jsl.getWorkspaceProperties().includes(name)));
  }
  globalThis.gui_picker_clear_probe = 42;
  await picker.call('prepare', 'open', 'defer');
  await picker.call('prepare', 'save', 'defer');
  let settled = false;
  const opening = chooseFile({ title: picker.key });
  const saving = file_system._chooseSaveTarget({ title: picker.key });
  const both = jsl._Promise.all([opening, saving]).then(result => { settled = true; return result; });
  try {
    await assert.waitFor(async () => {
      const requests = await picker.call('requests');
      return requests.some(request => request.kind === 'open' && !request.sync) &&
        requests.some(request => request.kind === 'save' && !request.sync);
    }, 'the open and save dialogs to reach their host');
    void clear;
    await assert.waitFor(() => settled, 'the cleared workspace to release both dialogs while their answers are held');
    assert.deepEqual(await both, [[], undefined]);
    assert.equal(globalThis.gui_picker_clear_probe, undefined);
    if(!picker.electron) assert.ok(codecs.every(name => typeof globalThis[name] === 'function'));
  } finally {
    await picker.call('release', 'open');
    await picker.call('release', 'save');
  }
  const requests = await picker.call('requests');
  assert.equal(requests.some(request => request.kind === 'save' && request.sync), false);
  if(!picker.electron) assert.equal(checkFile('/workspace/' + picker.key + '-first.txt'), false);
});

addFilePickerTest(tests, 'save targets write to the selected host file and to direct workspace paths', async function(assert, picker) {
  const { file_system } = jsl.inter;
  if(picker.electron) await picker.call('prepare', 'save', 'fallback');
  const selected = await file_system._chooseSaveTarget({ title: picker.key });
  assert.ok(selected);
  let readSelected;
  if(picker.electron) {
    readSelected = () => readFile(selected, 'utf8');
  } else {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(picker.key + '-saved.txt');
    readSelected = async () => (await handle.getFile()).text();
  }
  for(const text of ['selected file', 'selected file updated']) {
    assert.ok(await file_system._writeSaveTarget(selected, text, { mimeType: 'text/plain' }) !== false);
    assert.equal(await readSelected(), text);
  }
  const requests = await picker.call('requests');
  assert.deepEqual(requests.map(request => request.sync), picker.electron ? [false, true] : [false]);
  if(!picker.electron) assert.equal(await picker.call('save-writes'), 2);
  const direct = pathJoin(picker.directory, picker.key + '-direct.txt');
  try {
    await file_system._writeSaveTarget(direct, 'direct file', { mimeType: 'text/plain' });
    assert.equal(readFile(direct, 'utf8'), 'direct file');
  } finally {
    if(checkFile(direct)) deleteFile(direct);
  }
});

for(const [name, gate, reset] of [
  ['Sandbox reset aborts a browser save whose writer arrives late', 'browser-save-open-gate', true],
  ['Workspace clear aborts a real browser save while it writes', 'browser-save-write-gate', false]
]) {
  tests.add(name, async function(assert, fixtures) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    const { main } = gui_test_app;
    const save = fixtures[gate];
    const marker = 'gui-browser-save-owner';
    await tester.runWorkspaceTest({
      name: 'start a browser save from the Command Window',
      fun: function(assert, filename, marker) {
        const { env } = jsl.inter;
        const saving = (async () => {
          const target = await env.showSaveDialog({ defaultPath: filename });
          assert.ok(target);
          return env.saveLocalFile(target, 'uncommitted browser save');
        })();
        saving.catch(() => {});
        globalThis.gui_owned_browser_save = saving;
        disp(marker);
      }
    }, assert, save.name, marker);
    if(reset) {
      await save.wait('opened');
      await tester.submitCommand(main, 'resetSandbox();');
      await main.waitFor(marker => !win_main.evaluating &&
        !document.getElementById('command-window-messages').textContent.includes(marker),
        'the replacement workspace clears the old save marker', 20000, marker);
      await save.release();
      await save.wait('aborted');
      assert.deepEqual(await save.events(), ['opened', 'aborted']);
      await tester.runWorkspaceTest({
        name: 'the new worker has no pending save from the old workspace',
        fun: function(assert) { assert.equal(typeof gui_owned_browser_save, 'undefined'); }
      }, assert);
    } else {
      await save.wait('writing');
      await tester.runWorkspaceTest({
        name: 'clear the workspace before the real writer finishes',
        fun: async function(assert) {
          const saving = gui_owned_browser_save;
          delete globalThis.gui_owned_browser_save;
          jsl.inter.execution.clearWorkspaceResources();
          assert.equal(await saving, false);
        }
      }, assert);
      await save.wait('aborted');
      await save.release();
      await save.wait('write-settled');
      assert.deepEqual(await save.events(), ['writing', 'aborted', 'write-settled']);
    }
    assert.equal(await save.read(), '');
  }, { tags: ['gui', 'file-system', 'file-picker'], gui_requires: ['browser-figure-save-picker'],
    gui_overrides: [gate], timeout_ms: 45000 });
}

workspaceFileTest('structured files round-trip JSON and XML through the file adapter', function(assert, directory) {
  const file = name => pathJoin(directory, name);
  const specimen = { specimen: [{ idAttribute: 17, name: 'A & B', active: true }, { idAttribute: 19, name: 'C' }] };
  assert.equal(writestruct(specimen, file('records.json')), true);
  assert.deepEqual(readstruct(file('records.json')), specimen);
  assert.equal(writestruct(specimen, file('records.data'), { FileType: 'xml', StructNodeName: 'batch' }), true);
  assert.equal(readFile(file('records.data'), 'utf8').includes('<specimen id="17">'), true);
  assert.deepEqual(readstruct(file('records.data'), { FileType: 'xml' }), specimen);
  assert.deepEqual(readstruct(file('records.data'), { FileType: 'xml', ImportAttributes: false }), {
    specimen: [{ name: 'A & B', active: true }, { name: 'C' }]
  });
  assert.equal(readstruct(file('missing.json')), false);
}, { tags: ['matlab-parity-struct'] });

workspaceFileTest('structured files validate XML and honor attribute suffixes', function(assert, directory) {
  const file = name => pathJoin(directory, name);
  const inputs = [
    ['broken.xml', '<root><sample></root>'],
    ['doctype.xml', '<!DOCTYPE root><root/>'],
    ['sample.xml', '<root><item unit="m">3</item></root>']
  ];
  for(const [name, text] of inputs) assert.ok(writeFile(file(name), text) !== false);
  assert.deepEqual(readstruct(file('sample.xml'), { AttributeSuffix: '_attr' }), {
    item: { Text: 3, unit_attr: 'm' }
  });
  for(const name of ['broken.xml', 'doctype.xml']) {
    let rejected = false;
    try {
      readstruct(file(name));
    } catch(error) {
      rejected = error instanceof SyntaxError;
    }
    assert.equal(rejected, true);
  }
}, { tags: ['matlab-parity-struct'] });

workspaceFileTest('structured JSON supports MATLAB parsing options and escaped JSON Pointers', function(assert, directory) {
  const file = name => pathJoin(directory, name);
  const inputs = [
    ['records.json', '\uFEFF{/* heading */ "a/b~c": [0, Inf, -Infinity, NaN,], ' +
      '"text": ["// literal", "/* literal */", "NaN", "\\u0000NaN"], // last field\n}'],
    ['empty-entry.json', '[,]'],
    ['double-comma.json', '[1,,]'],
    ['bare-key.json', '{NaN /* comment */: 1}'],
    ['invalid-comment.json', '{"a": /* no close }'],
    ['pointer.json', '{"":42, "__proto__":{"own":7},"items":[4,6]}']
  ];
  for(const [name, text] of inputs) assert.ok(writeFile(file(name), text) !== false);
  const source = readstruct(file('records.json'));
  assert.deepEqual(source['a/b~c'], [0, Infinity, -Infinity, NaN]);
  assert.deepEqual(source.text, ['// literal', '/* literal */', 'NaN', '\0NaN']);
  assert.equal(readstruct(file('records.json'), { StructSelector: '/a~1b~0c/2' }), -Infinity);
  assert.equal(readstruct(file('pointer.json'), { StructSelector: '/' }), 42);
  assert.equal(readstruct(file('pointer.json'), { StructSelector: '/__proto__/own' }), 7);
  for(const pointer of ['/constructor', '/items/01', '/items/length', '/items/2']) {
    assert.throws(() => readstruct(file('pointer.json'), { StructSelector: pointer }), RangeError);
  }
  assert.throws(() => readstruct(file('pointer.json'), { StructSelector: '/bad~2key' }), SyntaxError);
  assert.throws(() => readstruct(file('records.json'), { ParsingMode: 'strict' }), SyntaxError);
  for(const option of ['AllowComments', 'AllowInfAndNaN', 'AllowTrailingCommas']) {
    assert.throws(() => readstruct(file('records.json'), { [option]: false }), SyntaxError);
  }
  for(const name of ['empty-entry.json', 'double-comma.json', 'bare-key.json', 'invalid-comment.json']) {
    assert.throws(() => readstruct(file(name)), SyntaxError);
  }
  const non_finite = { '\0key': NaN, values: [NaN, Infinity, -Infinity, 'NaN', '\0Infinity', '\0\0NaN'] };
  writestruct(non_finite, file('lossless.data'), { FileType: 'JSON', PreserveInfAndNaN: true, PrettyPrint: false });
  assert.equal(readFile(file('lossless.data'), 'utf8'), '{"\\u0000key":NaN,"values":[NaN,Infinity,-Infinity,"NaN","\\u0000Infinity","\\u0000\\u0000NaN"]}');
  assert.deepEqual(readstruct(file('lossless.data'), { FileType: 'json' }), non_finite);
  writestruct(non_finite, file('standard.json'), { PreserveInfAndNaN: false });
  assert.deepEqual(JSON.parse(readFile(file('standard.json'), 'utf8')).values, [null, null, null, 'NaN', '\0Infinity', '\0\0NaN']);
}, { tags: ['matlab-parity-struct-json-options'] });

workspaceFileTest('structured XML handles missing values and rejects ambiguous attribute mappings', function(assert, directory) {
  const file = name => pathJoin(directory, name);
  const inputs = [
    ['collision.xml', '<root id="4"><idAttribute>3</idAttribute></root>'],
    ['multiple.xml', '<root/><root/>'],
    ['comment.xml', '<root><!-- <!DOCTYPE example> --><entry><![CDATA[<!DOCTYPE sample>]]></entry></root>'],
    ['selection.xml', '<root><group><entry id="1">A &amp; B</entry><entry id="2">2</entry></group>' +
      '<other><entry id="3">3</entry></other><group><entry id="4">4</entry><entry id="5">5</entry></group></root>']
  ];
  for(const [name, text] of inputs) assert.ok(writeFile(file(name), text) !== false);
  const records = { entry: [{ id_att: 4, Text: 'A & B', value: NaN }, { id_att: 5, value: null }] };
  assert.equal(writestruct(records, file('payload'), { FileType: 'xml', StructNodeName: 'Records',
    AttributeSuffix: '_att', PrettyPrint: false }), true);
  assert.ok(readFile(file('payload'), 'utf8').startsWith('<?xml version="1.0" encoding="UTF-8"?><Records>'));
  assert.deepEqual(readstruct(file('payload'), { FileType: 'xml', AttributeSuffix: '_att' }),
    { entry: [{ id_att: 4, Text: 'A & B', value: '' }, { id_att: 5, value: '' }] });
  assert.deepEqual(readstruct(file('comment.xml')), { entry: '<!DOCTYPE sample>' });
  assert.deepEqual(readstruct(file('selection.xml'), { StructSelector: '//group/entry[2]' }),
    [{ Text: 2, idAttribute: 2 }, { Text: 5, idAttribute: 5 }]);
  assert.deepEqual(readstruct(file('selection.xml'), { StructSelector: '/root/group[1]/entry[1]', ImportAttributes: false }),
    'A & B');
  assert.deepEqual(readstruct(file('selection.xml'), { StructSelector: '(//entry)[3]' }), { Text: 3, idAttribute: 3 });
  assert.deepEqual(readstruct(file('selection.xml'), { StructSelector: '//absent' }), []);
  assert.throws(() => readstruct(file('selection.xml'), { StructSelector: '//entry[@id="1"]' }), SyntaxError);
  assert.throws(() => readstruct(file('multiple.xml')), /one document root/);
  assert.throws(() => readstruct(file('multiple.xml'), { StructSelector: '//root[1]' }), /one document root/);
  assert.throws(() => readstruct(file('collision.xml')), /same structure field/);
  assert.deepEqual(readstruct(file('collision.xml'), { AttributeSuffix: '_attribute' }), { id_attribute: 4, idAttribute: 3 });
  assert.throws(() => writestruct({ idAttribute: { value: 3 } }, file('invalid.xml')), TypeError);
  assert.throws(() => writestruct(records, file('invalid.xml'), { StructNodeName: '#text' }), SyntaxError);
  assert.ok(!existFile(file('invalid.xml')));
}, { tags: ['matlab-parity-struct-xml-edge-cases'] });

workspaceFileTest('workspace exchanges JSON and XML structures through a parallel worker', async function(assert, directory) {
  const xml = pathJoin(directory, 'values.xml');
  const json = pathJoin(directory, 'values.json');
  const existing = pathJoin(directory, 'existing.json');
  const source = { entry: [{ idAttribute: 4, Text: 'A & B' }, { idAttribute: 5, Text: 6 }] };
  assert.equal(writestruct(source, xml), true);
  assert.equal(writestruct({ values: [0] }, existing), true);
  const written = await parallel.parfor(0, 0, 1, 1, { xml, json, existing }, null, () => {
    const node = readstruct(globalThis.xml, { StructSelector: '//entry[2]' });
    const data = { values: [node.Text, Infinity] };
    const options = { PreserveInfAndNaN: true };
    return writestruct(data, globalThis.json, options) && writestruct(data, globalThis.existing, options);
  }, true).finally(() => parallel.terminate());
  assert.deepEqual(written, [true]);
  assert.equal(existFile(json), true);
  assert.deepEqual(readstruct(json, { StructSelector: '/values' }), [6, Infinity]);
  assert.deepEqual(readstruct(existing, { StructSelector: '/values' }), [6, Infinity]);
}, { tags: ['matlab-parity-desktop-struct-options'], timeout_ms: 30000 });

workspaceFileTest('binary file methods preserve byte order, column order, and cursor state', function(assert, directory) {
  const filename = pathJoin(directory, 'run.bin');
  const handle = fopen(filename, 'w+', 'ieee-be');
  const registration = jsl.cleanup_registry.find(entry => entry.obj === handle);
  assert.ok(registration);
  try {
    assert.equal(fwrite(handle, [[1, 3], [2, 0x1234]], 'uint16'), 4);
    assert.deepEqual(Array.from(readFile(filename)), [0, 1, 0, 2, 0, 3, 0x12, 0x34]);
    assert.equal(ftell(handle), 8);
    assert.equal(frewind(handle), 0);
    assert.deepEqual(fread(handle, [2, 2], 'uint16'), [[[1, 3], [2, 0x1234]], 4]);
    assert.equal(feof(handle), false);
    assert.deepEqual(fread(handle, 1), [[], 0]);
    assert.equal(feof(handle), true);
    assert.equal(fseek(handle, -4, 'eof'), 0);
    assert.equal(feof(handle), false);
    assert.deepEqual(fread(handle, 2, 'uint16', 0, 'ieee-le'), [[0x0300, 0x3412], 2]);
    assert.equal(fseek(handle, 1, 'eof'), -1);

    frewind(handle);
    fwrite(handle, [100, 200], 'uint8', 1);
    assert.deepEqual(Array.from(readFile(filename).slice(0, 4)), [0, 100, 0, 200]);
    fseek(handle, 1);
    assert.deepEqual(fread(handle, 2, 'uint8', 1), [[100, 200], 2]);
  } finally {
    fclose(handle);
  }
  assert.equal(fclose(handle), 0);
  assert.equal(jsl.cleanup_registry.includes(registration), false);
}, { tags: ['matlab-parity-binary'] });

workspaceFileTest('datastore handles retain quoted fields and UTF-8 across byte boundaries', async function(assert, directory) {
  const first = pathJoin(directory, 'a.csv');
  const second = pathJoin(directory, 'b.csv');
  const header = 'id,reading\r\n';
  const field = 'sensor "A"\r\n';
  const padding = 'x'.repeat(65535 - (header + '1,"sensor ""A""\r\n').length);
  const expected = field + padding + '\u00b5V';
  assert.ok(writeFile(first, header + '1,"sensor ""A""\r\n' + padding + '\u00b5V"\r\n2,23\r\n') !== false);
  assert.ok(writeFile(second, 'id,reading\n3,37\n') !== false);
  const previous = new Set(jsl.cleanup_registry);
  const ds = tabularTextDatastore([first, second], { ReadSize: 1, SelectedVariableNames: ['reading'] });
  try {
    assert.equal(Object.getPrototypeOf(ds), Object.prototype);
    assert.equal(await ds.hasdata(), true);
    assert.equal(await ds.hasdata(), true);
    const [initial, info] = await ds.read({ ReturnInfo: true });
    assert.deepEqual(initial.VariableNames, ['reading']);
    assert.ok(initial.getVariable('reading')[0] === expected, 'UTF-8 or quoted field changed');
    assert.equal(info.Filename, first);
    assert.ok((await ds.preview()).getVariable('reading')[0] === expected);
    assert.deepEqual((await ds.read()).getVariable('reading'), [23]);
    assert.equal(ds.numpartitions(), 2);
    assert.deepEqual((await ds.partition(2, 2).readall()).getVariable('reading'), [37]);
    const all = (await ds.readall()).getVariable('reading');
    assert.ok(all[0] === expected);
    assert.deepEqual(all.slice(1), [23, 37]);
    assert.equal(await ds.hasdata(), true);
    await ds.reset();
    assert.equal(jsl.cleanup_registry.every(entry => previous.has(entry)), true);
    assert.ok((await ds.read()).getVariable('reading')[0] === expected);
  } finally {
    await ds.reset();
  }
  assert.equal(jsl.cleanup_registry.every(entry => previous.has(entry)), true);
}, { tags: ['matlab-parity-datastore'], timeout_ms: 30000 });

workspaceFileTest('datastore plain handles transform, combine, and export independent blocks', async function(assert, directory) {
  const inputs = ['1.txt', '2.txt'].map(name => pathJoin(directory, name));
  for(const [index, file] of inputs.entries()) assert.ok(writeFile(file, String(index + 1)) !== false);
  const source = fileDatastore(inputs, { ReadFcn: file => Number(readFile(file, 'utf8')) });
  const doubled = source.transform(value => 2 * value);
  assert.deepEqual(await source.combine(doubled).readall(), [[1, 2], [2, 4]]);
  assert.deepEqual(await source.subset([2, 1]).readall(), [2, 1]);
  const paths = await doubled.writeall(directory, { FileExtension: 'txt',
    WriteFcn: (value, name) => writeFile(name, String(value)) });
  assert.deepEqual(paths.map(name => pathBaseName(name)), ['part-000001.txt', 'part-000002.txt']);
  assert.deepEqual(paths.map(name => Number(readFile(name, 'utf8'))), [2, 4]);
  await assert.rejects(() => source.combine(source.subset([1])).readall(), /different block counts/);
}, { tags: ['matlab-parity-datastore'] });

workspaceFileTest('MAT-file handles inspect and update typed variables without exposing codec resources', async function(assert, directory) {
  const file = pathJoin(directory, 'workspace.mat');
  const writer = matfile(file, { Writable: true });
  const cube = [[[1, 2], [3, 4]], [[5, 6], [7, 8]]];
  assert.equal(await writer.write('cube', cube), true);
  await writer.write('payload', { label: 'na\u00efve \u2206\ud83d\ude42', ids: new Uint16Array([30, 40]),
    cells: [[1, 2], 'sample'], complex: [complex(2, -3)], exact: new BigInt64Array([2n ** 60n + 3n]) });
  const reader = matfile(file);
  assert.deepEqual(await reader.who('cube'), ['cube']);
  assert.deepEqual(await reader.size('cube'), [2, 2, 2]);
  assert.equal(await reader.size('cube', 4), 1);
  assert.deepEqual(await reader.read('cube'), cube);
  const payload = await reader.read('payload');
  assert.equal(payload.label, 'na\u00efve \u2206\ud83d\ude42');
  assert.deepEqual(payload.ids, [[30, 40]]);
  assert.deepEqual(payload.cells, [[[[1, 2]], 'sample']]);
  assert.deepEqual([payload.complex.re, payload.complex.im], [2, -3]);
  assert.equal(payload.exact, 2n ** 60n + 3n);
  const prior = Array.from(readFile(file));
  await assert.rejects(() => writer.write('cube', () => {}), /Unsupported/);
  assert.deepEqual(Array.from(readFile(file)), prior);
  await assert.rejects(() => reader.write('cube', 0), /read-only/);
  await writer.write('cube', [[true, false]]);
  assert.deepEqual(await reader.read('cube'), [[true, false]]);
  const [metadata] = await reader.whos('cube');
  assert.equal(metadata.class, 'logical');
  assert.deepEqual(metadata.size, [1, 2]);
  assert.deepEqual(await reader.who(), ['payload', 'cube']);
}, { tags: ['matlab-parity-mat-file'], timeout_ms: 30000 });

workspaceFileTest('desktop workspace save and load detect MAT files and preserve JSON defaults', async function(assert, directory) {
  const measurements = pathJoin(directory, 'measurements.mat');
  const legacy_file = pathJoin(directory, 'legacy.mat');
  const plain_file = pathJoin(directory, 'plain.mat');
  globalThis.mat_test_x = [[1, 2, 3], [4, 5, 6]];
  globalThis.mat_test_y = [true, false];
  try {
    await save(measurements, 'mat_test_x', 'mat_test_y', '-v7');
    save(legacy_file, 'mat_test_x');
    await save(plain_file, 'mat_test_x', '-v6');
    const selected = {};
    const legacy = {};
    assert.ok(await load(selected, measurements, 'mat_test_y'));
    assert.ok(await load(legacy, legacy_file));
    assert.equal(Object.hasOwn(selected, 'mat_test_x'), false);
    assert.deepEqual(selected.mat_test_y, [[true, false]]);
    assert.equal(legacy.mat_test_x[1][2], 6);
    assert.equal((await matfile(plain_file).read('mat_test_x'))[1][2], 6);
    for(const [file, tag] of [[measurements, 15], [plain_file, 14]]) {
      const bytes = Uint8Array.from(readFile(file));
      assert.equal(new DataView(bytes.buffer).getUint32(128, true), tag);
    }
  } finally {
    delete globalThis.mat_test_x;
    delete globalThis.mat_test_y;
  }
}, { tags: ['matlab-parity-desktop-mat-file'], timeout_ms: 30000 });

workspaceFileTest('desktop HDF5 workspace reads and writes datasets, attributes, and hyperslabs', async function(assert, directory) {
  const file = pathJoin(directory, 'measurements.h5');
  await h5create(file, "/g/values", [2, Infinity], { Datatype: "uint16", ChunkSize: [2, 2], Deflate: 3 });
  await h5write(file, "/g/values", [[1, 2, 3], [4, 5, 6]], [1, 1], [2, 3]);
  await h5write(file, "/g/values", [[11], [12]], [1, 2], [2, 1]);
  await h5writeatt(file, "/g", "units", "m/s");
  await h5writeatt(file, "/g/values", "limits", new Int16Array([-5, 20]));
  await h5create(file, "/g/labels", [3], { Datatype: "string" });
  await h5write(file, "/g/labels", ["delta", "unchanged", "測定"], [1], [3]);
  await h5write(file, "/g/labels", ["naïve", "∆"], [1], [2], [2]);
  await h5create(file, "/g/ids", [2], { Datatype: "uint64" });
  await h5write(file, "/g/ids", [9007199254740997n, 25n]);
  await h5write(file, "/g/ids", [30], [2], [1]);
  const group = (await h5info(file)).Groups[0];
  const values = group.Datasets.find(item => item.Name === "values");
  const sliced = await h5read(file, "/g/values", [1, 1], [2, Infinity], [1, 2]);
  const limits = await h5readatt(file, "/g/values", "limits");
  const ids = await h5read(file, "/g/ids");
  const actual = { data: await h5read(file, "/g/values"), sliced, limits, ids: ids.map(String),
    labels: await h5read(file, "/g/labels"), units: await h5readatt(file, "/g", "units"),
    shape: values.Dataspace.Size, unlimited: values.Dataspace.MaxSize[1] === Infinity,
    chunks: values.ChunkSize, filter: values.Filters[0].name };
  const expected = { data: [[1, 11, 3], [4, 12, 6]], sliced: [[1, 3], [4, 6]], limits: [-5, 20],
    ids: ["9007199254740997", "30"], labels: ["naïve", "unchanged", "∆"], units: "m/s",
    shape: [2, 3], unlimited: true, chunks: [2, 2], filter: "deflate" };
  assert.deepEqual(actual, expected);
}, { tags: ['matlab-parity-desktop-hdf5'], timeout_ms: 30000 });

workspaceFileTest('MAT v7.3 workspace saves, loads, and updates dense arrays and containers', async function(assert, directory) {
  const file = pathJoin(directory, 'measurements.mat');
  globalThis.mat73_values = [[1, 2, 3], [4, 5, 6]];
  globalThis.mat73_struct = { label: "naïve ∆🙂", flags: [true, false], cells: ["sample", [5, 7]], empty: [] };
  globalThis.mat73_structs = [{ tag: "left", reading: 6 }, { tag: "right", reading: 8 }];
  globalThis.mat73_complex = [complex(2, -3), complex(0, 5)];
  globalThis.mat73_ids = new BigUint64Array([0n, 9223372036854775809n]);
  globalThis.mat73_compressed = Array.from({ length: 32 }, (_, row) => Array.from({ length: 16 }, (_, col) => row + col));
  try {
    await save(file, "mat73_values", "mat73_struct", "mat73_structs", "mat73_complex",
        "mat73_ids", "mat73_compressed", "-v7.3");
    const handle = matfile(file, { Writable: true });
    const names = await handle.who();
    if(names.length !== 6 || names.includes("#refs#")) throw Error("Invalid variable listing");
    const values = await handle.read("mat73_values", { Start: [1, 1], Count: [2, 2], Stride: [1, 2] });
    if(JSON.stringify(values) !== "[[1,3],[4,6]]") throw Error("Wrong hyperslab values");
    await handle.write("mat73_values", [[11], [12]], { Start: [1, 2], Count: [2, 1] });
    await handle.write("mat73_complex", complex(3, -9), { Start: [1, 2], Count: [1, 1] });
    await handle.write("mat73_added", true);
    await handle.write("mat73_struct", { label: "new 🙂" });
    const stored = await h5info(file, "/mat73_compressed");
    if(stored.Filters[0]?.name !== "deflate") throw Error("Expected a compressed MAT dataset");
    const scope = {};
    if(!await load(scope, file)) throw Error("File could not be loaded");
    const details = await handle.whos("mat73_complex");
    const [info] = details;
    if(!info) throw Error(JSON.stringify({ details, selected: await handle.who("mat73_complex"), names: await handle.who() }));
    const structs = scope.mat73_structs[0];
    const v = scope.mat73_complex[0][1];
    const new_file = matfile(pathJoin(directory, 'new.mat'), { Writable: true, Version: "7.3" });
    await new_file.write("x", [true, false]);
    assert.ok(info.complex);
    assert.equal(info.class, 'double');
    assert.equal(await handle.size('mat73_values', 2), 3);
    assert.deepEqual(scope.mat73_values, [[1, 11, 3], [4, 12, 6]]);
    assert.deepEqual([v.re, v.im], [3, -9]);
    assert.equal(scope.mat73_added, true);
    assert.equal(scope.mat73_struct.label, 'new \u{1f642}');
    assert.equal(structs[0].tag, 'left');
    assert.equal(structs[1].reading, 8);
    assert.equal(scope.mat73_ids[0][1], 9223372036854775809n);
    assert.deepEqual(await new_file.read('x'), [[true, false]]);
    const bytes = Uint8Array.from(readFile(file));
    const decoder = new TextDecoder();
    assert.equal(decoder.decode(bytes.subarray(0, 19)), 'MATLAB 7.3 MAT-file');
    assert.equal(decoder.decode(bytes.subarray(513, 516)), 'HDF');
  } finally {
    delete globalThis.mat73_values;
    delete globalThis.mat73_struct;
    delete globalThis.mat73_structs;
    delete globalThis.mat73_complex;
    delete globalThis.mat73_ids;
    delete globalThis.mat73_compressed;
  }
}, { tags: ['matlab-parity-mat73'], timeout_ms: 30000 });

workspaceFileTest('MAT v7.3 preserves real, complex, logical and empty sparse matrices', async function(assert, directory) {
  const file = pathJoin(directory, 'sparse.mat');
  globalThis.mat_sparse_real = sparse([[0, 5, 0], [2, 0, 0], [0, 0, 0]]);
  globalThis.mat_sparse_complex = sparse([[0, complex(0, -4)], [complex(1, 2), 0]]);
  globalThis.mat_sparse_logical = sparse([[false, true], [false, false]]);
  globalThis.mat_sparse_empty = sparse([[0, 0, 0], [0, 0, 0]]);
  globalThis.mat_sparse_nested = { input: globalThis.mat_sparse_real, cells: ['label', globalThis.mat_sparse_complex] };
  try {
    await save(file, 'mat_sparse_real', 'mat_sparse_complex', 'mat_sparse_logical', 'mat_sparse_empty',
        'mat_sparse_nested', '-v7.3');
    const handle = matfile(file, { Writable: true });
    const [meta] = await handle.whos('mat_sparse_complex');
    if(meta.class !== 'double' || !meta.complex || !meta.sparse || meta.size.join() !== '2,2' || meta.bytes !== 72) {
      throw Error('Incorrect sparse metadata ' + JSON.stringify(meta));
    }
    let rejected = false;
    try { await handle.read('mat_sparse_real', { Start: [1, 1], Count: [1, 1] }); }
    catch(error) { rejected = /dense numeric/.test(error.message); }
    if(!rejected) throw Error('Sparse indexed access should be rejected');
    await handle.write('mat_sparse_real', sparse([[0, 0, 1], [6, 0, 0]]));
    const scope = {};
    await load(scope, file);
    const { mat_sparse_real: real, mat_sparse_complex: signal, mat_sparse_logical: logical,
      mat_sparse_empty: empty, mat_sparse_nested: nested } = scope;
    if(![real, signal, logical, empty, nested.input, nested.cells[0][1]].every(isSparseMatrix)) {
      throw Error('Expected sparse storage');
    }
    logical.set([1, 0], true);
    assert.deepEqual(real.size(), [2, 3]);
    assert.equal(real.get([1, 0]), 6);
    assert.equal(real.get([0, 2]), 1);
    assert.equal(signal.get([0, 1]).im, -4);
    assert.equal(signal.get([1, 0]).re, 1);
    assert.equal(logical.get([0, 1]), true);
    assert.equal(logical.get([1, 0]), true);
    assert.ok(!logical.get([1, 1]));
    assert.deepEqual(empty.size(), [2, 3]);
    assert.equal(empty.toJSON().values.length, 0);
    assert.equal(nested.input.get([0, 1]), 5);
    assert.equal(nested.cells[0][1].get([1, 0]).im, 2);
  } finally {
    delete globalThis.mat_sparse_real;
    delete globalThis.mat_sparse_complex;
    delete globalThis.mat_sparse_logical;
    delete globalThis.mat_sparse_empty;
    delete globalThis.mat_sparse_nested;
  }
}, { tags: ['matlab-parity-mat73-sparse'], timeout_ms: 30000 });

workspaceFileTest('MAT v7.3 updates preserve the MATLAB subsystem and reject invalid writes', async function(assert, directory) {
  const file = pathJoin(directory, 'subsystem.mat');
  const handle = matfile(file, { Writable: true, Version: '7.3' });
  await handle.write('measurements', [[1, 2], [3, 4]]);
  await h5create(file, '/#subsystem#/metadata', [1, 2]);
  await h5write(file, '/#subsystem#/metadata', [[42, 57]]);
  await h5create(file, '/objects', [9, 1], { Datatype: 'uint32' });
  await h5write(file, '/objects', new Uint32Array([0xDD000000, 2, 2, 2, 9, 10, 11, 12, 1]));
  await h5writeatt(file, '/objects', 'MATLAB_class', 'ExampleClass');
  await h5writeatt(file, '/objects', 'MATLAB_object_decode', 3);
  await handle.write('measurements', [[5, 6], [7, 8]]);
  await handle.write('label', 'new variable');
  await assert.rejects(() => handle.write('measurements', () => 9), /Unsupported workspace value/);
  assert.deepEqual(await handle.read('measurements'), [[5, 6], [7, 8]]);
  assert.deepEqual(await h5read(file, '/#subsystem#/metadata'), [[42, 57]]);
  const [objects] = await handle.whos('objects');
  assert.equal(objects.class, 'ExampleClass');
  assert.deepEqual(objects.size, [2, 2]);
  assert.equal(objects.bytes, 36);
  assert.equal(await handle.read('label'), 'new variable');
}, { tags: ['matlab-parity-mcos'], timeout_ms: 30000 });



workspaceFileTest('MAT v7.3 round-trips class objects, enumerations and nested strings in new and existing files', async function(assert, directory, fixture) {
  const source = pathJoin(directory, 'objects.mat');
  const output = pathJoin(directory, 'copy.mat');
  const strings = pathJoin(directory, 'strings.mat');
  const input = Uint8Array.from(atob(fixture.bytes), char => char.charCodeAt(0));
  const { relocate, native_enum_fields } = fixture;
  assert.ok(writeFile(source, input) !== false);
  const handle = matfile(source);
  const object = await handle.read('first');
  const labels = await handle.read('labels');
  const states = await handle.read('states');
  const scope = {};
  await load(scope, source);
  const { first, second } = scope;
  const [label_info, state_info] = await handle.whos(['labels', 'states']);
  const copy = matfile(output, { Writable: true, Version: '7.3' });
  first.Properties.state = scope.states[0][0];
  scope.string_struct.text = 'edited';
  scope.string_cell[0][0] = null;
  scope.string_cell[2][0][0][1] = '🚀';
  scope.string_cell[2][0][1][0] = String.fromCharCode(0xD800);
  scope.records[1][0].text = 'record';
  first.Properties.text = scope.string_struct;
  await copy.write('shared', { first, second, states: scope.states, cell: scope.string_cell, records: scope.records });
  const shared = await copy.read('shared');
  let checked_string_slots = false;
  if(relocate) {
    await copy.write('struct', scope.string_struct);
    const type = await h5readatt(output, '/struct/text', 'MATLAB_class');
    const char_type = await h5readatt(output, '/struct/plain', 'MATLAB_class');
    checked_string_slots = type === 'string' && char_type === 'char';
  } else {
    const fresh = matfile(strings, { Writable: true, Version: '7.3' });
    await fresh.write('struct', scope.string_struct);
    checked_string_slots = await h5readatt(strings, '/struct/text', 'MATLAB_class') === 'string';
  }
  let rejected = false;
  states[0][0].Name = '';
  try { await matfile(pathJoin(directory, 'bad-enum.mat'), { Writable: true, Version: '7.3' }).write('enumeration', states); }
  catch(error) { rejected = /Invalid MATLAB class or property name/.test(error.message); }
  states[0][0].Name = 'Active';
  if(relocate) {
    const writable = matfile(source, { Writable: true });
    await writable.write('added', { first, second });
    const added = await writable.read('added');
    if(added.first !== added.second || added.first.Properties.link !== added.first) throw Error('Lost sharing on append');
    added.first.Properties.mass = 100;
    await writable.write('added', added.first);
    let invalid_write = false;
    try { await writable.write('added', { sensor: added.first, unsupported: () => null }); }
    catch(error) { invalid_write = /Unsupported workspace value/.test(error.message); }
    const after = {};
    await load(after, source);
    if(!invalid_write || after.added.Properties.mass !== 100 || after.added.Properties.link !== after.added ||
        after.first !== after.second || after.first.Properties.mass !== 99 ||
        after.labels[0][1] !== null || after.states[1][0].Properties !== after.first.Properties) {
      throw Error('Existing subsystem changed during object replacement');
    }
  }
  await h5create(source, '/invalid', [6, 1], { Datatype: 'uint32' });
  await h5writeatt(source, '/invalid', 'MATLAB_class', 'Test.Sensor');
  await h5writeatt(source, '/invalid', 'MATLAB_object_decode', 3);
  let diagnosed = false;
  try { await load({}, source, 'invalid'); }
  catch(error) { diagnosed = /Invalid MATLAB object descriptor/.test(error.message); }
  assert.ok(diagnosed && checked_string_slots && JSON.stringify(scope.no_fields) === '{}' &&
    first === second && first.Properties.link === first && first.ClassName === 'Test.Sensor' &&
    first.Properties.mass === 99 && object.Properties.mass === 99 && rejected &&
    shared.first === shared.second && shared.first.Properties.link === shared.first &&
    shared.first.Properties.mass === 99 &&
    shared.first.Properties.state.Properties === shared.first.Properties &&
    shared.first.Properties.text.text === 'edited' && shared.cell[0][0] === null && shared.cell[1][0] === 'A' &&
    shared.cell[2][0][0][1] === '🚀' && shared.records[1][0].text === 'record' &&
    shared.cell[2][0][1][0].charCodeAt(0) === 0xD800 &&
    shared.states[0][0].Name === 'Active' && shared.states[1][0].Properties === shared.first.Properties &&
    labels[0][0] === '🛰' && labels[1][0] === '' && labels[0][1] === null && labels[1][1] === 'B' &&
    label_info.size.join() === '2,2' && state_info.size.join() === '2,1' &&
    states[0][0].Name === 'Active' && scope.states[1][0].Properties === first.Properties, 'MATLAB object, string or enumeration data changed');
  return { bytes: btoa(Array.from(readFile(output), byte => String.fromCharCode(byte)).join('')), native_enum_fields };
}, {
  tags: ['matlab-parity-mcos-reader', 'matlab-parity-mcos-builtin', 'matlab-parity-mcos-writer',
    'matlab-parity-mcos-append', 'matlab-parity-mcos-enum-write', 'matlab-parity-mcos-string-write'],
  timeout_ms: 30000,
  args: () => PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.withTempDir(async folder => {
    const file = path.join(folder, 'objects.mat');
    await PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createMat73ObjectFixture(file);
    const bindings = path.join(__dirname, '../../../build/wasm/netcdf/netcdf4-wasm.mjs');
    const relocate = fs.existsSync(bindings);
    return [{ bytes: fs.readFileSync(file).toString('base64'), relocate,
      native_enum_fields: relocate && fs.readFileSync(bindings, 'utf8').includes('_jsl_mat73_enum_fields') }];
  }),
  verify: (assert, { bytes, native_enum_fields }) => PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.withTempDir(async folder => {
    const codec = await import('h5wasm/node');
    await codec.ready;
    const file = path.join(folder, 'copy.mat');
    fs.writeFileSync(file, Buffer.from(bytes, 'base64'));
    const output = new codec.File(file, 'r');
    try {
      const states = output.get('/shared/states');
      const fields = states.attrs.MATLAB_fields;
      const expected = ['EnumerationInstanceTag', 'ClassName', 'ValueNames', 'Values', 'ValueIndices', 'BuiltinClassName'];
      assert.equal(states.attrs.MATLAB_class.metadata.cset, 0);
      assert.equal(states.get('Values').attrs.MATLAB_class.metadata.cset, 0);
      assert.deepEqual(fields.shape, [expected.length]);
      if(native_enum_fields) {
        const classes = codec.Module.H5T_class_t;
        assert.equal(fields.metadata.type, classes.H5T_VLEN.value);
        assert.equal(fields.metadata.vlen_type.type, classes.H5T_STRING.value);
        assert.equal(fields.metadata.vlen_type.size, 1);
        assert.equal(fields.metadata.vlen_type.cset, 0);
        assert.deepEqual(fields.value, expected.map(name => [...name]));
      } else {
        assert.deepEqual(fields.value, expected);
      }
    } finally {
      output.close();
    }
  })
});

workspaceFileTest('MAT v7.3 can replace a variable link while preserving existing object references', async function(assert, directory, encoded_fixture) {
  const file = pathJoin(directory, 'links.mat');
  assert.ok(writeFile(file, Uint8Array.from(atob(encoded_fixture), char => char.charCodeAt(0))) !== false);
  const handle = matfile(file, { Writable: true });
  await handle.write('data', new Int16Array([7, 9]));
  await assert.rejects(() => handle.write('data', { nested: () => 9 }), /Unsupported workspace value/);
  const [meta] = await handle.whos('data');
  const linked = await handle.read('linked');
  assert.deepEqual(meta.size, [1, 2]);
  assert.equal(meta.class, 'int16');
  assert.deepEqual(await handle.read('data'), [[7, 9]]);
  assert.deepEqual(linked[0][0][0], [4, 5, 6]);
  assert.equal(await h5readatt(file, '/#subsystem#', 'stamp'), 'MATLAB object subsystem');
}, {
  tags: ['matlab-parity-mat73-links'],
  timeout_ms: 30000,
  args: () => PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.withTempDir(async folder => {
    const filename = path.join(folder, 'links.mat');
    const codec = await import('h5wasm/node');
    await codec.ready;
    const file = new codec.File(filename, 'w');
    try {
      const variable = file.create_dataset({ name: 'data', data: new Float64Array([4, 5, 6]), shape: [3, 1] });
      variable.create_attribute('MATLAB_class', 'double');
      const cells = file.create_dataset({ name: 'linked', data: [variable.create_reference()], shape: [1, 1] });
      cells.create_attribute('MATLAB_class', 'cell');
      const subsystem = file.create_group('#subsystem#');
      subsystem.create_attribute('stamp', 'MATLAB object subsystem');
    } finally {
      file.close();
    }
    return [PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.mat73Bytes(filename).toString('base64')];
  })
});

workspaceFileTest('MAT v7.3 time values retain fixed offsets, submillisecond precision and calendar units', async function(assert, directory, encoded) {
  const file = pathJoin(directory, 'time.mat');
  assert.ok(writeFile(file, Uint8Array.from(atob(encoded), char => char.charCodeAt(0))) !== false);
  const handle = matfile(file);
  const zoned = await handle.read('zoned');
  assert.equal(zoned.Values[0][0].toISO(), '1970-01-01T05:29:59.999+05:30');
  assert.equal(zoned.FractionalMilliseconds[0][0], 0.875);
  assert.equal(zoned.Values[0][1], null);
  assert.equal(zoned.FractionalMilliseconds[0][1], null);
  assert.equal(zoned.Format, 'yyyy-MM-dd');
  assert.deepEqual(await handle.size('zoned'), [1, 2]);

  const leap = await handle.read('leap');
  assert.equal(leap.TimeZone, 'UTCLeapSeconds');
  assert.equal(leap.Values, undefined);
  assert.equal(leap.Properties.data[0][0].im, -0.125);
  assert.ok(Number.isNaN(leap.Properties.data[0][1].re));
  assert.equal((await handle.read('duration')).Values.as('milliseconds'), 0.125);
  const calendar = (await handle.read('calendar')).Values;
  assert.equal(calendar[0][1].months, 1);
  assert.equal(calendar[0][1].days, 7);
  assert.equal(calendar[0][1].milliseconds, 15);
}, {
  tags: ['matlab-parity-mat73-time'],
  args: () => PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.mat73ClassFixture(({ object, matrix, complex }) => {
    const data = complex([0, NaN], [-0.125, 0]);
    object('datetime', { data, tz: '+05:30', fmt: 'yyyy-MM-dd' }, 'zoned');
    object('datetime', { data, tz: 'UTCLeapSeconds' }, 'leap');
    object('duration', { millis: 0.125 }, 'duration');
    object('calendarDuration', { components: { months: 1, days: matrix([5, 7], [1, 2]), millis: 15 } }, 'calendar');
  })
});

workspaceFileTest('MAT v7.3 categorical labels retain missing values, flags and dimensions', async function(assert, directory, encoded) {
  const file = pathJoin(directory, 'categorical.mat');
  assert.ok(writeFile(file, Uint8Array.from(atob(encoded), char => char.charCodeAt(0))) !== false);
  const handle = matfile(file);
  const result = await handle.read('labels');
  assert.deepEqual(result.Values, [['hot', null, 'warm'], ['cold', 'warm', null]]);
  assert.deepEqual(result.Categories, ['cold', 'warm', 'hot']);
  assert.equal(result.IsOrdinal, true);
  assert.equal(result.IsProtected, true);
  assert.deepEqual(result.Properties.codes, [[3, 0, 2], [1, 2, 0]]);
  assert.deepEqual(result.Properties.categoryNames, [['cold'], ['warm'], ['hot']]);
  assert.deepEqual(await handle.size('labels'), [2, 3]);

  const scalar = await handle.read('scalar');
  assert.equal(scalar.Values, 'ready');
  assert.equal(scalar.IsOrdinal, false);
  assert.equal(scalar.IsProtected, false);
  await assert.rejects(() => handle.read('invalid'), /Invalid MATLAB categorical code/);
}, {
  tags: ['matlab-parity-mat73-categorical'],
  args: () => PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.mat73ClassFixture(({ object, matrix, cell }) => {
    object('categorical', { categoryNames: cell(['cold', 'warm', 'hot'], [3, 1]),
      codes: matrix([3, 1, 0, 2, 2, 0], [2, 3]), isOrdinal: true, isProtected: true }, 'labels');
    object('categorical', { categoryNames: 'ready', codes: 1, isOrdinal: false, isProtected: false }, 'scalar');
    object('categorical', { categoryNames: cell([], [1, 0]), codes: 1 }, 'invalid');
  })
});

workspaceFileTest('MAT v7.3 built-in classes expose table, timetable, and Map values', async function(assert, directory, encoded) {
  const file = pathJoin(directory, 'tabular.mat');
  assert.ok(writeFile(file, Uint8Array.from(atob(encoded), char => char.charCodeAt(0))) !== false);
  const handle = matfile(file);
  const tabular = await handle.read('tabular');
  assert.ok(istable(tabular.Values));
  assert.deepEqual(tabular.Values.VariableNames, ['Pair', 'Category label']);
  assert.deepEqual(tabular.Values.RowNames, ['first', 'second']);
  assert.deepEqual(tabular.DimensionNames, ['Trial ID', 'Variables']);
  assert.deepEqual(tabular.Values.getVariable('Pair'), [[1, 4], [2, 5]]);
  assert.deepEqual(tabular.Values.getVariable('Category label'), ['low', null]);
  assert.equal(tabular.Properties.nrows, 2);
  assert.deepEqual(await handle.size('tabular'), [2, 2]);

  const series = await handle.read('series');
  assert.ok(istimetable(series.Values));
  assert.equal(series.Values.RowTimesName, 'Sample date');
  assert.deepEqual(series.Values.RowTimes.map(time => time.toISODate()), ['2024-01-31', '2024-02-29', '2024-03-31']);
  assert.deepEqual(series.Values.getVariable('Pressure'), [2, 4, 6]);
  assert.deepEqual(await handle.size('series'), [3, 1]);
  const explicit = (await handle.read('explicit')).Values;
  assert.deepEqual(explicit.RowTimes.map(time => time?.toISODate() ?? null), ['2024-01-31', null, '2024-02-02']);

  assert.deepEqual((await handle.read('empty')).Values.size(), [3, 0]);
  assert.equal((await handle.read('unsupported')).Values, undefined);
  const map = await handle.read('dictionary');
  const exact = 9007199254740993n;
  assert.equal(map.KeyType, 'uint64');
  assert.equal(map.ValueType, 'any');
  assert.equal(map.UniformValues, false);
  assert.deepEqual(map.Values.get(exact), ['nested', 'values']);
  assert.equal(map.Values.get(2n), null);
  assert.equal(map.Values.has(Number(exact)), false);
}, {
  tags: ['matlab-parity-mat73-table-timetable-map'],
  args: () => PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.mat73ClassFixture(({ object, matrix, cell, characters }) => {
    const category = object('categorical', { categoryNames: 'low', codes: matrix([1, 0], [2, 1]) });
    const raw_table = { data: [matrix([1, 2, 4, 5], [2, 2]), category], nrows: 2, nvars: 2,
      varnames: ['Pair', 'Category_label'], rownames: ['first', 'second'],
      props: { useVariableNamesOriginal: true, VariableNamesOriginal: ['Pair', 'Category label'],
        useDimensionNamesOriginal: true, DimensionNamesOriginal: ['Trial ID', 'Variables'] } };
    object('table', raw_table, 'tabular');
    object('table', { nrows: 3, nvars: 0, data: [], varnames: [] }, 'empty');
    object('table', { ...raw_table, data: [] }, 'unsupported');

    const start = Date.UTC(2024, 0, 31);
    const origin = object('datetime', { data: start });
    const stepSize = object('calendarDuration', { components: { months: 1, days: 0, millis: 0 } });
    const regular = { data: [matrix([2, 4, 6], [3, 1])], numRows: 3, numVars: 1, varNames: ['Pressure'],
      useDimNamesOrig: true, dimNamesOrig: ['Sample date', 'Variables'] };
    object('timetable', { any: { ...regular, rowTimes: { origin, stepSize } } }, 'series');
    const rowTimes = object('datetime', { data: matrix([start, NaN, Date.UTC(2024, 1, 2)], [3, 1]) });
    object('timetable', { any: { ...regular, rowTimes } }, 'explicit');

    const missing = object('string', { any: matrix([1n, 2n, 1n, 1n, 0xffffffffffffffffn], [1, 5], 'uint64') });
    object('containers.Map', { serialization: { keyType: 'uint64', valueType: 'any', uniformity: false,
      keys: matrix([9007199254740993n, 2n], [1, 2], 'uint64'), values: cell([characters(['nested', 'values']), missing]) } }, 'dictionary');
  })
});

// Generated with Python netCDF4 in NETCDF3_64BIT_OFFSET format, with one unlimited dimension.
const netCDFClassicFixture = Buffer.from([
  'Q0RGAgAAAAMAAAAKAAAAAgAAAAR0aW1lAAAAAAAAAAdzdGF0aW9uAAAAAAIAAAAMAAAAAQAAAAZzb3VyY2UAAAAAAAIAAAAHY2xhc3Np',
  'YwAAAAALAAAAAQAAAAt0ZW1wZXJhdHVyZQAAAAACAAAAAAAAAAEAAAAMAAAAAwAAAApfRmlsbFZhbHVlAAAAAAADAAAAAYABAAAAAAAM',
  'c2NhbGVfZmFjdG9yAAAABgAAAAE/4AAAAAAAAAAAAAphZGRfb2Zmc2V0AAAAAAAEAAAAAQAAAAoAAAADAAAABAAAAAAAAADkAAEABAACgAEAAwAG'
].join(''), 'base64');

workspaceFileTest('NetCDF workspace reads classic metadata, attributes and packed hyperslabs', async function(assert, directory, encoded_fixture) {
  const file = pathJoin(directory, 'measurements.nc');
  assert.ok(writeFile(file, Uint8Array.from(atob(encoded_fixture), char => char.charCodeAt(0))) !== false);
  const info = await ncinfo(file);
  const variable = await ncinfo(file, '/temperature');
  const data = await ncread(file, '/temperature', [2, 1], [1, Infinity], [1, 2]);
  const full = await ncread(file, 'temperature');
  const offset = await ncreadatt(file, '/temperature', 'add_offset');
  const source = await ncreadatt(file, '/', 'source');
  await assert.rejects(() => ncread(file, 'missing'), /find variable/);
  assert.equal(info.Format, '64bit');
  assert.ok(info.Dimensions[0].Unlimited);
  assert.deepEqual(variable.Size, [2, 3]);
  assert.equal(variable.Datatype, 'int16');
  assert.equal(variable.FillValue, -32767);
  assert.deepEqual(data[0], [12, 13]);
  assert.deepEqual(full[1], [12, 10, 13]);
  assert.equal(offset, 10);
  assert.equal(source, 'classic');
}, { tags: ['matlab-parity-netcdf-read'], timeout_ms: 30000, args: [netCDFClassicFixture.toString('base64')] });

// Generated by Python netCDF4 using NETCDF3_64BIT_DATA, with a single byte record variable.
const netCDF5RecordFixture = Buffer.from('Q0RGBQAAAAAAAAAFAAAACgAAAAAAAAABAAAAAAAAAAZzYW1wbGUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACwAAAAAAAAABAAAAAAAAAAV0aWNrcwAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHAAAAAAAAAAQAAAAAAAAAiAECAwQF', 'base64');

workspaceFileTest('NetCDF creates and updates CDF-5 files and preserves unpadded and streaming records', async function(assert, directory, encoded_fixture) {
  const records = pathJoin(directory, 'records.nc');
  const streaming = pathJoin(directory, 'streaming.nc');
  const bytes = Uint8Array.from(atob(encoded_fixture), char => char.charCodeAt(0));
  assert.ok(writeFile(records, bytes) !== false);
  const streaming_bytes = bytes.slice();
  streaming_bytes.fill(255, 4, 12);
  assert.ok(writeFile(streaming, streaming_bytes) !== false);
  const info = await ncinfo(records);
  const ticks = await ncread(records, 'ticks', [2], [2], [2]);
  const streamed = await ncread(streaming, 'ticks');
  await nccreate(streaming, 'mixed', { Datatype: 'int16', Dimensions: ['x', 2, 'sample', Infinity], FillValue: -999 });
  await ncwrite(streaming, 'mixed', [[11, 12], [21, 22]], [1, 6], [1, 2]);
  const expanded_ticks = await ncread(streaming, 'ticks');
  const mixed = await ncread(streaming, 'mixed');
  const created = pathJoin(directory, 'new.nc');
  await nccreate(created, 'ids', { Format: '64bit_data', Datatype: 'uint64', Dimensions: ['x', 2] });
  await ncwrite(created, 'ids', 18446744073709551615n, [2]);
  await ncwriteatt(created, '/', 'imax', 18446744073709551615n);
  await ncwriteatt(created, 'ids', 'range', new BigInt64Array([-9223372036854775808n, 9223372036854775807n]));
  await ncwriteatt(created, '/', 'label', String.fromCodePoint(0x394) + ' sample');
  await assert.rejects(() => ncwrite(created, 'ids', 7n, [3]), /fixed dimension/);
  const ids = await ncread(created, 'ids');
  assert.equal(info.Format, 'cdf5');
  assert.ok(info.Dimensions[0].Unlimited);
  assert.equal(info.Dimensions[0].Length, 5);
  assert.deepEqual(ticks, [2, 4]);
  assert.deepEqual(streamed, [1, 2, 3, 4, 5]);
  assert.deepEqual(expanded_ticks, [1, 2, 3, 4, 5, 255, 255, 255]);
  assert.deepEqual(mixed[0], [0, 0, 0, 0, 0, 11, 0, 12]);
  assert.equal(mixed[1][7], 22);
  assert.deepEqual(ids, [18446744073709551614n, 18446744073709551615n]);
  assert.equal(await ncreadatt(created, '/', 'imax'), 18446744073709551615n);
  assert.equal((await ncreadatt(created, 'ids', 'range'))[0], -9223372036854775808n);
  assert.equal(await ncreadatt(created, '/', 'label'), String.fromCodePoint(0x394) + ' sample');
}, { tags: ['matlab-parity-netcdf5-read', 'matlab-parity-netcdf5-write'], timeout_ms: 30000, args: [netCDF5RecordFixture.toString('base64')] });

// NetCDF-C reference: three opaque payloads, ragged int32 sequences, and attributes of both types.
const netCDFUserTypesFixture = require('node:zlib').gunzipSync(Buffer.from([
  'H4sIAAAAAAAACu2aT2jTUBzHfy9Zuqxkc3Od66ZgnAdh09JNJ5swdLRdO6ytrDsMLyWabIZt7UwyQRC8KCKoVz2KV6/e9aInL7qL',
  'ePIiKoJ/0IsiKC/vvTaLnROsovD7QPr2/v5+v/dLH+s3uZJLT7VH+6OSqoLgG2c8x+pJ3j70vPtMMZeekbS70oDfIiuhKWGiEhDa',
  'H9lOP0mLMKG6lmNbbtl7xxs6O+nnHj7AEeMiNaf4CCPOahdFs8zLnh1AJ8vyhr5kD6089N3XW153LQavuBwDpY/aoJcKwNzQwWwd',
  'uudPaR8jJEbbJEKIHDItx2iQXbt21ub1qtB7AQAUP3w5Sn2XYayfjb8dclnZ0GVtiNmJgEqHpvKTpRJ0c0clAEhPH8sUStPFQrmU',
  'msxnQDsBQEAGhU0oTB7L+OOP8PGzp21Xt13d0CuWl0pP6aa9bFVcu1rRT656eqXq1bvOGo5tnFyyErpgP1CHJJChAzS6frlgeafM',
  '+QNpe9k21+2cVMvbm7fX1tge7t50DxvlQNnm7+FgJ/yIutWfSyC+/k4VOyttvLOTzHoMNIjVA0lVq45pVwzPcteHQwghfHEScEDL',
  's/3eAp10mXo68tOl2Vo4vdRVHnh4Fb9U638/WH6yUEzljorQag4Li0vUbWoxSS3OZKYyM5lCKsMsHpSYRdPwDNfy6qZreQaV9v8s',
  'rvl67nxuxl/doR6xL+CHPtaaFd0ig1qG1TrYrVcupI471RXL8WzL9e/BAX4PnrUc6sjEyN6Kv+kTBxLDycTw3tPm/OjESGIkkdz1',
  'rKtBshEEaTLZVDHvf/H58SoOAfHfwABvEGeCOIYIbwuf42qgbA/YubXlT0WAIAiCIAiCIAiCIMhm+L/b+Y92qUG/FOinYxsL6Ntk',
  'FZQesVxNtH85n71eVw7HuTp7aZ1tOn4H+A8HRL1txTi3VDXMspfkuq42ymTWKKhU9HTthYrhrToWCJtUxxTui5JIcosSeX94Me87',
  'TcCXnxuKzyoQsZLSBkQe5D1UhJVJkjvexof3bKUCZyNFuSl68u+qyUk90BYNJvPy3Jc4zUekj224mBVxjeWVJUtoPZF+1i2e1rTy',
  'fLzg2Xj86OuNn0rU52mgzZSow6kNS9TCM8Hax32fAEEQBGkiv/q8QPAUdX8EQRAEQRAEQRAE+e9gonqr2hbUkYUaG2Fv9Qt1Vptj',
  'L4u3QozqwI6xsGCZDd/xbqTx0nJ8jFvll6jTvu6rRz7/xcARBEEQBNn8QUALfxFACtQpPaF17uMDAgRBEARBEARBEAT5Z/kOHkd4',
  'jzlIAAA='
].join(''), 'base64'));

workspaceFileTest('NetCDF preserves opaque bytes and variable-length values and attributes', async function(assert, directory, encoded_fixture) {
  const file = pathJoin(directory, 'types.nc');
  assert.ok(writeFile(file, Uint8Array.from(atob(encoded_fixture), char => char.charCodeAt(0))) !== false);
  const info = await ncinfo(file);
  const payload = await ncread(file, 'payload', [1], [2], [2]);
  const series = await ncread(file, 'series');
  const signature = await ncreadatt(file, '/', 'signature');
  const ragged = await ncreadatt(file, '/', 'ragged');
  assert.deepEqual(info.UserTypes.map(type => type.Name).sort(), ['payload_t', 'series_t']);
  assert.ok(payload.every(bytes => bytes instanceof Uint8Array));
  assert.deepEqual(payload.map(bytes => Array.from(bytes)), [[1, 2, 3], [7, 8, 9]]);
  assert.deepEqual(series.map(values => Array.from(values)), [[1, 2, 3], [], [8, 13]]);
  assert.deepEqual(signature.map(bytes => Array.from(bytes)), [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(ragged.map(values => Array.from(values)), [[4, 6], [21]]);
  assert.equal(info.Attributes.length, 2);
}, { tags: ['matlab-parity-netcdf-user-types'], timeout_ms: 30000, args: [netCDFUserTypesFixture.toString('base64')] });

workspaceFileTest('NetCDF variable filters are validated and configured before leaving define mode', async function(assert, directory) {
  const file = pathJoin(directory, 'samples.nc');
  const classic = pathJoin(directory, 'classic.nc');
  const Dimensions = ['time', Infinity];
  assert.equal(await nccreate(file, 'compressed', { Dimensions, DeflateLevel: 4, Shuffle: true }), true);
  assert.equal(await nccreate(file, 'shuffled', { Dimensions, Shuffle: true }), true);
  const compressed = await ncinfo(file, 'compressed');
  const shuffled = await ncinfo(file, 'shuffled');
  assert.deepEqual(compressed.Filters.map(filter => filter.id), [2, 1]);
  assert.ok(compressed.Shuffle);
  assert.equal(compressed.DeflateLevel, 4);
  assert.deepEqual(shuffled.Filters.map(filter => filter.id), [2]);
  assert.ok(shuffled.Shuffle);
  assert.equal(shuffled.DeflateLevel, 0);
  await assert.rejects(async () => nccreate(file, 'bad_level', { Dimensions, DeflateLevel: 10 }), RangeError);
  await assert.rejects(async () => nccreate(file, 'scalar', { DeflateLevel: 2 }), /non-scalar/);
  await assert.rejects(async () => nccreate(file, 'text', { Dimensions, Datatype: 'string', Shuffle: true }), /fixed-length/);
  assert.equal(await nccreate(classic, 'valid', { Format: 'classic', Dimensions }), true);
  await assert.rejects(async () => nccreate(classic, 'bad_filter', { Dimensions, Shuffle: true }), /Filters require NetCDF-4/);
  assert.deepEqual((await ncinfo(file)).Variables.map(variable => variable.Name), ['compressed', 'shuffled']);
  assert.deepEqual((await ncinfo(classic)).Variables.map(variable => variable.Name), ['valid']);
}, { tags: ['matlab-parity-netcdf-filter-options'], timeout_ms: 30000 });

workspaceFileTest('NetCDF workspace creates and reads deflated and shuffled variables', async function(assert, directory) {
  const file = pathJoin(directory, 'data.nc');
  const classic = pathJoin(directory, 'classic-model.nc');
  await nccreate(file, 'measurements/sample', { Datatype: 'int16', Dimensions: ['channel', 2, 'time', Infinity],
    ChunkSize: [2, 3], FillValue: -99, DeflateLevel: 4, Shuffle: true });
  await ncwrite(file, 'measurements/sample', [[1, 2], [3, 4]], [1, 2]);
  const cfg = await ncinfo(file, 'measurements/sample');
  const sample = await ncread(file, 'measurements/sample');
  if(!cfg.Shuffle || cfg.DeflateLevel !== 4 || cfg.ChunkSize.join() !== '2,3' || cfg.Filters.map(filter => filter.id).join() !== '2,1' ||
      cfg.FillValue !== -99 || sample[0].join() !== '0,1,2' || sample[1].join() !== '0,3,4') {
    throw Error(JSON.stringify({ cfg, sample }));
  }
  await nccreate(classic, 'shuffle', { Datatype: 'int32', Dimensions: ['x', 4], Shuffle: true });
  await nccreate(classic, 'deflate', { Datatype: 'int32', Dimensions: ['x', 4], DeflateLevel: 6 });
  const shuffle = await ncinfo(classic, 'shuffle');
  const deflate = await ncinfo(classic, 'deflate');
  assert.ok(shuffle.Shuffle);
  assert.equal(shuffle.DeflateLevel, 0);
  assert.equal(shuffle.ChunkSize.length, 1);
  assert.equal(deflate.Shuffle, false);
  assert.equal(deflate.DeflateLevel, 6);
  assert.equal(deflate.ChunkSize.length, 1);
}, { tags: ['matlab-parity-netcdf-filters'], timeout_ms: 30000 });

workspaceFileTest('NetCDF workspace creates files and writes strided, packed and typed data', async function(assert, directory) {
  const file = pathJoin(directory, 'measurements.nc');
  const classic = pathJoin(directory, 'classic.nc');
  const nested = pathJoin(directory, 'nested.nc');
  await nccreate(file, 'sample', { Format: 'netcdf4', Datatype: 'int16', Dimensions: ['station', 2, 'time', Infinity],
    ChunkSize: [2, 3], FillValue: -32000 });
  await ncwriteatt(file, 'sample', 'scale_factor', 0.5);
  await ncwriteatt(file, 'sample', 'add_offset', 10);
  await ncwriteatt(file, '/', 'title', 'Station data');
  await ncwriteatt(file, 'sample', 'station_codes', new Uint16Array([1, 65534]));
  await ncwrite(file, 'sample', [[11, 13], [12, NaN]], [1, 1], [1, 2]);
  await ncwrite(file, 'sample', [[16], [18]], [1, 2]);
  let rejected = false;
  try { await ncwrite(file, 'sample', [[19], [20]], [1, 1], [2, 1]); } catch(error) { rejected = /write variable/.test(error.message); }
  const rows = await ncread(file, 'sample');
  const info = await ncinfo(file, 'sample');
  await nccreate(file, 'labels', { Datatype: 'string', Dimensions: ['station', undefined] });
  await ncwrite(file, 'labels', ['one', '∆']);
  await nccreate(file, 'codes', { Datatype: 'uint64', Dimensions: ['station', undefined] });
  await ncwrite(file, 'codes', [1n, 9223372036854775815n]);
  await nccreate(classic, 'label', { Format: 'classic', Datatype: 'char', Dimensions: ['letters', 3] });
  await ncwrite(classic, 'label', 'ABC');
  await nccreate(classic, 'scalar');
  await ncwrite(classic, 'scalar', 17);
  const writes = await Promise.allSettled([ncwriteatt(file, '/', 'first', 1), ncwriteatt(file, '/', 'second', 2)]);
  if(writes.filter(write => write.status === 'fulfilled').length !== 1 ||
      !/changed after it was opened/.test(writes.find(write => write.status === 'rejected').reason.message)) {
    throw Error('Concurrent write did not report a snapshot conflict');
  }
  const lost = writes.findIndex(write => write.status === 'rejected');
  await ncwriteatt(file, '/', ['first', 'second'][lost], lost + 1);
  await nccreate(nested, '/mission/sensors/code', { Format: 'netcdf4', Datatype: 'uint64', Dimensions: ['n', 2] });
  await ncwrite(nested, '/mission/sensors/code', [3n, 8n]);
  await ncwriteatt(nested, '/mission/sensors', 'labels', ['one', String.fromCodePoint(0x394)]);
  await ncwriteatt(nested, '/mission/sensors/code', 'exact', new BigUint64Array([18446744073709551615n, 9223372036854775809n]));
  const group = await ncinfo(nested, '/mission/sensors');
  if(group.Name !== 'sensors' || (await ncread(nested,'/mission/sensors/code')).join() !== '3,8' ||
      (await ncreadatt(nested, '/mission/sensors', 'labels'))[1] !== String.fromCodePoint(0x394) ||
      (await ncreadatt(nested, '/mission/sensors/code', 'exact'))[0] !== 18446744073709551615n) {
    throw Error('NetCDF-4 group or exact attribute changed');
  }
  const actual = [rejected, rows, info.Size, info.ChunkSize, info.Dimensions[1].Unlimited,
    await ncreadatt(file, '/', 'title'), await ncreadatt(file, 'sample', 'station_codes'),
    await ncread(file, 'labels'), (await ncread(file, 'codes')).map(String),
    await ncread(classic, 'label'), await ncread(classic, 'scalar'),
    await ncreadatt(file, '/', 'first'), await ncreadatt(file, '/', 'second')];
  const expected = [true, [[11, 16, 13], [12, 18, 10]], [2, 3], [2, 3], true, 'Station data', [1, 65534],
    ['one', '∆'], ['1', '9223372036854775815'], ['A', 'B', 'C'], 17, 1, 2];
  if(JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(JSON.stringify(actual));
}, { tags: ['matlab-parity-netcdf-write'], timeout_ms: 30000 });

workspaceFileTest('Parquet workspace preserves typed nullable columns and streams datastore batches', async function(assert, directory) {
  const file = name => pathJoin(directory, name);
  const rows = table({ id: [9223372036854775821n, null, 7n], name: ['a', '∆', null],
    time: [new Date('2024-03-04T05:06:07.123Z'), null, new Date(0)], reading: [1.25, NaN, null],
    bytes: [new Uint8Array([1, 3]), null, new Uint8Array(0)] });
  await parquetwrite(file('first.parquet'), rows, { RowGroupHeights: 2, VariableCompression: ['gzip', 'snappy', 'zstd', 'brotli', 'uncompressed'],
    VariableTypes: { reading: 'single' } });
  await parquetwrite(file('second.parquet'), rows, { Version: '1.0' });
  const info = await parquetinfo(file('first.parquet'));
  let invalid_group = false;
  try { await parquetread(file('first.parquet'), { RowGroups: 3 }); }
  catch(error) { invalid_group = /Row group index is out of range/.test(error.message); }
  await parquetwrite(file('empty.parquet'), table({ id: [] }), { VariableTypes: { id: 'uint64' } });
  const empty = await parquetread(file('empty.parquet'));
  const types = { nested: { Type: 'struct', Fields: {
    values: { Type: 'list', Element: { Type: 'decimal', Precision: 30, Scale: 4 } },
    codes: { Type: 'map', Key: 'uint64', Value: 'string' }
  } }, time: { Type: 'timestamp', Unit: 'nanosecond', TimeZone: 'UTC' },
  wide: { Type: 'decimal', Precision: 44, Scale: 2 } };
  const nested = [{ values: ['-12345678901234567890.0001', null, '0'], codes: [[9223372036854775821n, 'x'], [7n, null]] },
    null, { values: [], codes: [] }];
  const time = [-123456789n, null, 1709528767123456789n];
  const wide = ['1234567890123456789012345678901234567890.25', null, '-0.01'];
  await parquetwrite(file('precise.parquet'), table({ nested, time, wide }), { VariableTypes: types, RowGroupHeights: 1 });
  const precise = await parquetread(file('precise.parquet'));
  const streamed = await parquetDatastore(file('precise.parquet'), { ReadSize: 1 }).readall();
  for(const source of [precise, streamed]) {
    const value = source.getVariable('nested');
    const timestamp = source.getVariable('time');
    if(value[0].values.join(',') !== '-12345678901234567890.0001,,0.0000' || value[0].values[1] !== null ||
        value[0].codes[0][0] !== 9223372036854775821n || value[0].codes[1][1] !== null || value[1] !== null ||
        value[2].values.length !== 0 || value[2].codes.length !== 0 ||
        timestamp[0].Ticks !== time[0] || timestamp[1] !== null || timestamp[2].Ticks !== time[2] ||
        timestamp[2].Unit !== 'nanosecond' || timestamp[2].TimeZone !== 'UTC' ||
        source.getVariable('wide').join(',') !== wide.join(',')) throw Error('Parquet precision or nested data changed');
  }
  await parquetwrite(file('precise.parquet'), table({ id: [1, 2] }));
  if((await parquetread(file('precise.parquet'))).getVariable('id').join(',') !== '1,2') throw Error('Parquet reader retained its file handle');
  const selected = await parquetread(file('first.parquet'), { SelectedVariableNames: ['name', 'id'], RowGroups: 2 });
  const restored = await parquetread(file('first.parquet'));
  const epoch = restored.getVariable('time')[0].toISOString();
  const ds = parquetDatastore([file('first.parquet'), file('second.parquet')], { SelectedVariableNames: ['id'], ReadSize: 2 });
  const previewed = await ds.preview();
  const first = await ds.read();
  const all = await ds.readall();
  await ds.reset();
  const actual = [info.NumRows, info.NumRowGroups, info.Schema.map(field => field.Type),
    info.RowGroups[0].Columns.map(column => column.Compression), epoch, restored.getVariable('name'),
    Array.from(restored.getVariable('bytes')[0]), Number.isNaN(restored.getVariable('reading')[1]),
    selected.VariableNames, selected.getVariable('id').map(String), previewed.height(), first.height(), all.height(),
    invalid_group, empty.height(), empty.VariableNames];
  const expected = [3, 2, ['Uint64', 'Utf8', 'Timestamp<MILLISECOND, UTC>', 'Float32', 'Binary'],
    ['gzip', 'snappy', 'zstd', 'brotli', 'uncompressed'], '2024-03-04T05:06:07.123Z', ['a', '∆', null],
    [1, 3], true, ['name', 'id'], ['7'], 2, 2, 6, true, 0, ['id']];
  assert.deepEqual(actual, expected);
}, { tags: ['matlab-parity-parquet'], timeout_ms: 45000 });

workspaceFileTest('TDMS workspace appends groups and reads typed channels, properties and time axes', async function(assert, directory) {
  const path = pathJoin(directory, 'capture.tdms');
  const group = "DAQ's channels";
  const time = [new Date('2025-09-08T12:03:00.123Z'), new Date('2025-09-08T12:03:00.456Z')];
  const data = timetable(time, { voltage: [10, -2], label: ['測定', ''], id: [1n, 9223372036854775815n],
    live: [true, false], signal: [complex(2, -4), complex(0, 3)] });
  await tdmswrite(path, data, { ChannelGroupNames: group, TimeChannel: 'stamp', ChannelTypes: { voltage: 'int16' },
    FileProperties: { title: 'A TDMS capture', revision: 2n } });
  await tdmswrite(path, table({ voltage: [4] }), { ChannelGroupNames: group });
  await tdmswrite(path, table({ other: [8] }));
  let rejected = false;
  try { await tdmswrite(path, table({ voltage: [60000] }), { ChannelGroupNames: group }); }
  catch(error) { rejected = /incompatible/.test(error.message); }
  const meta = await tdmsinfo(path);
  const [full] = await tdmsread(path, { ChannelGroupName: group });
  const [timed] = await tdmsread(path, { ChannelGroupName: group, ChannelNames: ['stamp', 'id'], RowTimes: 'stamp' });
  const props = await tdmsreadprop(path, { PropertyNames: ['revision', 'title'] });
  const type_by_name = Object.fromEntries(meta.ChannelList.getVariable('ChannelName').map((name, index) =>
    [name, meta.ChannelList.getVariable('DataType')[index]]));
  const actual = [rejected, meta.ChannelGroupNames, full.height(), full.getVariable('voltage'), full.getVariable('label'),
    full.getVariable('live'), full.getVariable('signal')[0].im, timed.RowTimes[0].toISOString(),
    timed.getVariable('id').map(String), props.getVariable('title'), props.getVariable('revision').map(String), type_by_name.voltage];
  const expected = [true, [group, 'ChanGrp1'], 3, [10, -2, 4], ['測定', '', null], [true, false, null], -4,
    '2025-09-08T12:03:00.123Z', ['1', '9223372036854775815'], ['A TDMS capture'], ['2'], 'int16'];
  assert.deepEqual(actual, expected);
}, { tags: ['matlab-parity-tdms'], timeout_ms: 25000 });

workspaceFileTest('TDMS preserves complete samples from interrupted raw chunks when appending', async function(assert, directory) {
  const filePath = name => pathJoin(directory, name);
  const readBytes = name => Uint8Array.from(readFile(filePath(name)));
  const writeBytes = (name, bytes) => assert.ok(writeFile(filePath(name), bytes) !== false, name);
  const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const combine = (...parts) => Uint8Array.from(parts.flatMap(part => Array.from(part)));
  await tdmswrite(filePath('base.tdms'), table({ a: [1, 2], b: [10, 20] }),
    { ChannelGroupNames: 'data', ChannelTypes: { a: 'int16', b: 'int16' } });
  await tdmswrite(filePath('text.tdms'), table({ a: ['first', '\u2206'], b: [1, 2] }), { ChannelGroupNames: 'data' });
  const base = readBytes('base.tdms');
  const original = view(base);
  const raw = 28 + Number(original.getBigUint64(20, true));
  const incomplete = combine(base, [3, 0, 4, 0, 30, 0, 40, 0, 5, 0, 0xff]);
  view(incomplete).setBigUint64(12, 0xffffffffffffffffn, true);
  writeBytes('contiguous.tdms', incomplete);
  const interleaved = combine(base.subarray(0, raw), [1, 0, 10, 0, 2, 0, 20, 0, 3, 0]);
  view(interleaved).setUint32(4, 46, true);
  view(interleaved).setBigUint64(12, BigInt(raw - 28 + 16), true);
  writeBytes('interleaved.tdms', interleaved);
  const aligned = combine(interleaved.subarray(0, raw), new Uint8Array(4096 - raw), interleaved.subarray(raw, raw + 8));
  view(aligned).setBigUint64(12, BigInt(aligned.length - 28), true);
  view(aligned).setBigUint64(20, 4068n, true);
  writeBytes('aligned.tdms', aligned);
  const bad_padding = aligned.slice();
  bad_padding[4095] = 1;
  writeBytes('bad-padding.tdms', bad_padding);
  const big = combine(base.subarray(0, raw), [0, 1, 0, 10, 0, 2, 0, 20, 0, 3]);
  const big_header = view(big);
  big_header.setUint32(4, 110, true);
  big_header.setUint32(8, 4713);
  big_header.setBigUint64(12, 0xffffffffffffffffn);
  big_header.setBigUint64(20, BigInt(raw - 28));
  const word = offset => big_header.setUint32(offset, original.getUint32(offset, true));
  const count = original.getUint32(28, true);
  word(28);
  let position = 32;
  for(let i = 0; i < count; i++) {
    const length = original.getUint32(position, true);
    word(position);
    position += 4 + length;
    const index = original.getUint32(position, true);
    word(position);
    position += 4;
    if(index !== 0xffffffff) {
      word(position);
      word(position + 4);
      big_header.setBigUint64(position + 8, original.getBigUint64(position + 8, true));
      position += 16;
    }
    word(position);
    position += 4;
  }
  writeBytes('big-endian.tdms', big);
  const text = readBytes('text.tdms');
  const text_raw = 28 + Number(view(text).getBigUint64(20, true));
  writeBytes('text.tdms', text.subarray(0, text_raw + 8 + 5 + 1));
  writeBytes('lead-in.tdms', combine(base, base.subarray(0, 7)));
  writeBytes('metadata.tdms', combine(base, base.subarray(0, raw - 1)));
  const invalid = incomplete.slice();
  view(invalid).setBigUint64(12, BigInt(invalid.length - 28), true);
  writeBytes('invalid.tdms', invalid);
  const options = { ChannelGroupName: 'data' };
  const verify = async (file, a, b, unfinished) => {
    const info = await tdmsinfo(filePath(file));
    const [data] = await tdmsread(filePath(file), options);
    const actual = [info.IsIncomplete, info.ChannelList.getVariable('NumSamples'), data.a, data.b];
    const length = Math.max(a.length, b.length);
    const pad = data => data.concat(Array(length - data.length).fill(null));
    const expected = [unfinished, [a.length, b.length], pad(a), pad(b)];
    if(JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(file + ' ' + JSON.stringify(actual));
  };
  await verify('aligned.tdms', [1, 2], [10, 20], false);
  let padding_error;
  try { await tdmsinfo(filePath('bad-padding.tdms')); }
  catch(error) { padding_error = error; }
  if(!/Metadata does not match the declared size/.test(padding_error?.message ?? '')) {
    throw Error('Nonzero metadata padding was accepted');
  }
  for(const file of ['contiguous', 'interleaved', 'big-endian', 'lead-in', 'metadata']) {
    const path = file + '.tdms';
    const [a, b] = file === 'contiguous' ? [[1, 2, 3, 4, 5], [10, 20, 30, 40]] :
      ['interleaved', 'big-endian'].includes(file) ? [[1, 2, 3], [10, 20]] : [[1, 2], [10, 20]];
    await verify(path, a, b, true);
    await tdmswrite(filePath(path), table({ a: [9], b: [90] }), { ChannelGroupNames: 'data' });
    await verify(path, a.concat(9), b.concat(90), false);
  }
  await verify('text.tdms', ['first'], [], true);
  await tdmswrite(filePath('text.tdms'), table({ a: ['last'], b: [9] }), { ChannelGroupNames: 'data' });
  await verify('text.tdms', ['first', 'last'], [9], false);
  let diagnostic;
  try { await tdmswrite(filePath('invalid.tdms'), table({ a: [9], b: [90] }), { ChannelGroupNames: 'data' }); }
  catch(error) { diagnostic = error.message; }
  assert.ok(/Incomplete raw data chunk/.test(diagnostic), diagnostic);
  assert.deepEqual(Array.from(readBytes('invalid.tdms')), Array.from(invalid));
  const repaired = readBytes('contiguous.tdms');
  assert.equal(view(repaired).getBigUint64(12, true), BigInt(raw - 28 + 16));
  assert.equal(new TextDecoder().decode(repaired.subarray(raw + 16, raw + 20)), 'TDSm');
}, { tags: ['matlab-parity-tdms-recovery'], timeout_ms: 30000 });

workspaceFileTest('TDMS writes DAQmx analog and digital channels alongside ordinary data', async function(assert, directory) {
  const aligned = new Uint8Array(4096);
  const header = new DataView(aligned.buffer);
  aligned.set(new TextEncoder().encode('TDSm'));
  header.setUint32(4, 0x86, true);
  header.setUint32(8, 4713, true);
  header.setBigUint64(12, 4068n, true);
  header.setBigUint64(20, 4068n, true);
  header.setUint32(28, 1, true);
  header.setUint32(32, 1, true);
  aligned[36] = '/'.charCodeAt(0);
  header.setUint32(37, 0xffffffff, true);
  const aligned_file = pathJoin(directory, 'aligned.tdms');
  const bad_padding_file = pathJoin(directory, 'bad-padding.tdms');
  assert.ok(writeFile(aligned_file, aligned) !== false);
  const bad = aligned.slice();
  bad[bad.length - 1] = 1;
  assert.ok(writeFile(bad_padding_file, bad) !== false);
  const file = pathJoin(directory, 'output.tdms');
  const digital_file = pathJoin(directory, 'digital.tdms');
  const inherited_file = pathJoin(directory, 'inherited.tdms');
  const analog = {
    Scalers: [{ ID: 0, DataType: 'int16' }, { ID: 1, DataType: 'single' }],
    Properties: {
      NI_Number_Of_Scales: 3, 'NI_Scale[2]_Scale_Type': 'Linear', 'NI_Scale[2]_Linear_Input_Source': 1,
      'NI_Scale[2]_Linear_Slope': 2, 'NI_Scale[2]_Linear_Y_Intercept': 1
    },
    PropertyTypes: { NI_Number_Of_Scales: 'uint32', 'NI_Scale[2]_Linear_Input_Source': 'uint32' }
  };
  await tdmswrite(file, table({
    standard: [1, 2, 3], analog: [{0: -4, 1: 1.25}, {0: 40, 1: 2.5}, {0: 6, 1: 3.75}],
    line: [false, true, true], counts: [4294967295, 21, 0]
  }), { ChannelGroupNames: 'Acquisition', ChannelTypes: { counts: 'uint32' },
    DAQmxChannels: { analog, line: { Digital: true, Scalers: [{ ID: 0 }] },
      counts: { Scalers: [{ ID: 0, DataType: 'uint32' }] } } });
  await tdmswrite(file, table({ analog: [{0: 8, 1: 0.5}] }), {
    ChannelGroupNames: 'Acquisition', DAQmxChannels: { analog }
  });
  let rejected = false;
  try {
    await tdmswrite(file, table({ line: [2] }), { ChannelGroupNames: 'Acquisition',
      DAQmxChannels: { line: { Digital: true, Scalers: [{ ID: 0 }] } } });
  } catch(error) { rejected = /Invalid DAQmx channel layout/.test(error.message); }
  const digital = { Digital: true, Scalers: [{ ID: 3 }] };
  await tdmswrite(digital_file, table({ line: [false, true] }), {
    ChannelGroupNames: 'Acquisition', DAQmxChannels: { line: digital }
  });
  await tdmswrite(digital_file, table({ line: [true] }), {
    ChannelGroupNames: 'Acquisition', DAQmxChannels: { line: digital }
  });
  const digital_options = { ChannelGroupName: 'Acquisition', ChannelName: 'line' };
  const metadata = await tdmsreadprop(digital_file, digital_options);
  const [digital_raw] = await tdmsread(digital_file, { Raw: true });
  const [digital_values] = await tdmsread(digital_file);
  const file_scale = { NI_Number_Of_Scales: 5, 'NI_Scale[4]_Scale_Type': 'Linear',
    'NI_Scale[4]_Linear_Input_Source': 3, 'NI_Scale[4]_Linear_Slope': 2, 'NI_Scale[4]_Linear_Y_Intercept': 0 };
  await tdmswrite(inherited_file, table({ line: [false, true] }), {
    ChannelGroupNames: 'Acquisition', FileProperties: file_scale, DAQmxChannels: { line: digital }
  });
  const [inherited] = await tdmsread(inherited_file);
  let typed_rejected = false;
  try {
    await tdmswrite(pathJoin(directory, 'typed-digital.tdms'), table({ line: [true] }), {
      ChannelTypes: { line: 'uint8' }, DAQmxChannels: { line: digital }
    });
  } catch(error) { typed_rejected = /digital-line channels use raw storage/.test(error.message); }
  const [raw] = await tdmsread(file, { Raw: true });
  const [scaled] = await tdmsread(file);
  const meta = await tdmsinfo(file);
  const padding_ok = !(await tdmsinfo(aligned_file)).IsIncomplete;
  let bad_padding = false;
  try { await tdmsinfo(bad_padding_file); }
  catch(error) { bad_padding = /Metadata does not match the declared size/.test(error.message); }
  assert.ok(rejected);
  assert.ok(typed_rejected);
  assert.ok(padding_ok);
  assert.ok(bad_padding);
  assert.equal(metadata.getVariable('NI_Number_Of_Scales')[0], 5);
  assert.equal(metadata.getVariable('NI_Scale[4]_Linear_Input_Source')[0], 3);
  assert.deepEqual(digital_raw.line.map(value => value[3]), [0, 1, 1]);
  assert.deepEqual(digital_values.line, [0, 1, 1]);
  assert.deepEqual(inherited.line, [0, 2]);
  assert.deepEqual(raw.analog.map(value => value[0]), [-4, 40, 6, 8]);
  assert.deepEqual(scaled.analog, [3.5, 6, 8.5, 2]);
  assert.deepEqual(raw.line.slice(0, 3).map(value => value[0]), [0, 1, 1]);
  assert.equal(raw.counts[0], 4294967295);
  assert.deepEqual(raw.standard.slice(0, 3), [1, 2, 3]);
  assert.deepEqual(meta.ChannelList.getVariable('NumSamples'), [3, 4, 3, 3]);
}, { tags: ['matlab-parity-tdms-daqmx-write'], timeout_ms: 25000 });

workspaceFileTest('TDMS reads and recovers DAQmx samples across acquisition buffers', async function(assert, directory) {
  const filePath = name => pathJoin(directory, name);
  const writeBytes = (name, bytes) => assert.ok(writeFile(filePath(name), bytes) !== false, name);
  const encoder = new TextEncoder();
  const combine = parts => Uint8Array.from(parts.flatMap(part => Array.from(part)));
  const words = (...values) => {
    const bytes = new Uint8Array(values.length * 4);
    const view = new DataView(bytes.buffer);
    values.forEach((value, index) => view.setUint32(4 * index, value, true));
    return bytes;
  };
  const string = value => {
    const bytes = encoder.encode(value);
    return combine([words(bytes.length), bytes]);
  };
  const number = value => {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setFloat64(0, value, true);
    return combine([words(10), bytes]);
  };
  const segment = (flags, metadata, data) => combine([encoder.encode('TDSm'),
    words(flags, 4713, metadata.length + data.length, 0, metadata.length, 0), metadata, data]);
  const scale = 'NI_Scale[2]_';
  const metadata = (format_bitmap = 0, digital_bitmap = 0) => combine([
    words(5), string("/'DAQ'/'a'"), words(0x1269, 0xffffffff, 1, 2, 0, 2),
    words(3, 0, 0, 0, 0), words(3, 0, 2, format_bitmap, 1), words(2, 4, 2, 5),
    string('NI_Number_Of_Scales'), words(7, 3), string(scale + 'Scale_Type'), words(0x20), string('Linear'),
    string(scale + 'Linear_Input_Source'), words(7, 1), string(scale + 'Linear_Slope'), number(0.5),
    string(scale + 'Linear_Y_Intercept'), number(1),
    string("/'DAQ'/'line'"), words(0x126a, 0xffffffff, 1, 3, 0, 1, 0, 1, 11),
    Uint8Array.from([digital_bitmap]), words(0, 2, 4, 2, 0),
    string("/'DAQ'/'raw'"), words(0x1269, 2, 1, 2, 0, 1, 3, 0, 0, 0, 0, 2, 4, 2, 0),
    string("/'DAQ'/'low'"), words(0x126a, 0xffffffff, 1, 3, 0, 1, 0, 1, 2),
    Uint8Array.from([0]), words(0, 2, 4, 2, 0),
    string("/'DAQ'/'cross'"), words(0x1269, 0xffffffff, 1, 2, 0, 2),
    words(3, 0, 0, 0, 0), words(0, 1, 1, 0, 1), words(2, 4, 2, 0)]);
  const samples = Uint8Array.from([10, 0, 40, 0, 0xfe, 0xff, 60, 0, 0, 8, 4, 0, 0, 8]);
  const first = segment(0x8e, metadata(), samples);
  const tail = segment(0x88, new Uint8Array(), samples.subarray(0, 11));
  new DataView(tail.buffer).setBigUint64(12, 0xffffffffffffffffn, true);
  writeBytes('daq.tdms', combine([
    first, segment(0x88, new Uint8Array(), samples)]));
  writeBytes('partial.tdms', combine([first, tail]));
  writeBytes('initial.tdms', first.subarray(0, -3));
  const flagged_segment = segment(0x8e, metadata(0x80000000, 0x80), samples);
  writeBytes('flagged.tdms', combine([flagged_segment, tail]));
  const path = filePath('daq.tdms');
  const meta = await tdmsinfo(path);
  const [scaled] = await tdmsread(path);
  const [stored] = await tdmsread(path, { Raw: true });
  const actual = [meta.ChannelList.getVariable('DataType').slice(0, 3), meta.ChannelList.getVariable('NumSamples').slice(0, 3),
    scaled.a, scaled.line, stored.a.slice(0, 2), stored.line.slice(0, 3), stored.raw];
  const expected = [['DAQmx raw', 'DAQmx raw', 'int16'], [4, 6, 4], [21, 31, 21, 31, null, null],
    [1, 0, 1, 1, 0, 1], [{0: 10, 1: 40}, {0: -2, 1: 60}], [{0: 1}, {0: 0}, {0: 1}],
    [10, -2, 10, -2, null, null]];
  if(JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(JSON.stringify(actual));
  await tdmswrite(path, table({ added: [4] }), { ChannelGroupNames: 'extra' });
  const [, appended] = await tdmsread(path);
  if(appended.added[0] !== 4) throw Error('Standard segment was not appended');
  for(const [file, base] of [['partial.tdms', [2, 3, 2, 3, 2]], ['initial.tdms', [0, 0, 0, 0, 0]]]) {
    const counts = [2, 1, 2, 2, 1].map((count, index) => count + base[index]);
    const verify = async incomplete => {
      const info = await tdmsinfo(filePath(file));
      const [group] = await tdmsread(filePath(file), { Raw: true });
      const actual = [info.IsIncomplete, info.ChannelList.getVariable('NumSamples').slice(0, 5),
        group.a[base[0] + 1], group.line[base[1]], group.raw[base[2] + 1],
        group.low[base[3] + 1], group.cross[base[4]]];
      const expected = [incomplete, counts, {0: -2, 1: 60}, {0: 1}, -2, {0: 1}, {0: 10, 1: 8}];
      if(JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(file + ' ' + JSON.stringify(actual));
    };
    await verify(true);
    await tdmswrite(filePath(file), table({ added: [8] }), { ChannelGroupNames: 'extra' });
    await verify(false);
  }
  const flagged = filePath('flagged.tdms');
  const verifyFlags = async (incomplete, logical, analog_rows, analog_values) => {
    const meta = await tdmsinfo(flagged);
    const [safe] = await tdmsread(flagged, { ChannelGroupName: 'DAQ', ChannelNames: ['raw'], Raw: true });
    if(meta.IsIncomplete !== incomplete || JSON.stringify(safe.raw) !== '[10,-2,10,-2]') {
      throw Error('Could not read metadata or the unaffected channel');
    }
    for(const Raw of [false, true]) {
      const [digital] = await tdmsread(flagged, { ChannelGroupName: 'DAQ', ChannelNames: ['line'], Raw });
      const expected = Raw ? logical.map(bit => ({0: bit})) : logical;
      if(JSON.stringify(digital.line) !== JSON.stringify(expected)) throw Error('Wrong digital polarity');
      const [analog] = await tdmsread(flagged, { ChannelGroupName: 'DAQ', ChannelNames: ['a'], Raw });
      const analog_expected = Raw ? analog_rows : analog_values;
      if(JSON.stringify(analog.a) !== JSON.stringify(analog_expected)) throw Error('Wrong flagged analog data');
    }
  };
  const analog_rows = [{0: 10, 1: 40}, {0: -2, 1: 60}, {0: 10, 1: 40}, {0: -2, 1: 60}];
  const analog_values = [21, 31, 21, 31];
  await verifyFlags(true, [0, 1, 0, 0], analog_rows, analog_values);
  await tdmswrite(flagged, table({ added: [8] }), { ChannelGroupNames: 'extra' });
  await verifyFlags(false, [0, 1, 0, 0], analog_rows, analog_values);
  await tdmswrite(flagged, table({ line: [0, 1], a: [{0: 6, 1: 8}, {0: 9, 1: 4}] }), { ChannelGroupNames: 'DAQ',
    DAQmxChannels: {
      line: { Digital: true, Scalers: [{ ID: 0 }] },
      a: { Scalers: [{ ID: 0, DataType: 'int16' }, { ID: 1, DataType: 'int16' }] }
    } });
  await verifyFlags(false, [0, 1, 0, 0, 0, 1], [...analog_rows, {0: 6, 1: 8}, {0: 9, 1: 4}], [...analog_values, 5, 3]);
  const recovered = Uint8Array.from(readFile(flagged));
  const preserved_format = words(3, 0, 2, 0x80000000, 1);
  const preserved_digital = combine([words(0, 1, 11), [0x80], words(0)]);
  for(const scaler of [preserved_format, preserved_digital]) {
    const matches = (byte, offset) => byte === scaler[0] &&
      scaler.every((value, index) => recovered[offset + index] === value);
    const first_offset = recovered.findIndex(matches);
    assert.ok(first_offset >= 0);
    assert.ok(recovered.subarray(first_offset + scaler.length).some((byte, offset) =>
      matches(byte, offset + first_offset + scaler.length)));
  }
}, { tags: ['matlab-parity-tdms-daqmx'], timeout_ms: 30000 });

workspaceFileTest('TDMS applies NI table, temperature and strain calibrations to channel samples', async function(assert, directory) {
  const addScale = (properties, index, type, settings) => {
    properties['NI_Scale[' + index + ']_Scale_Type'] = type;
    Object.entries(settings).forEach(([key, value]) => { properties['NI_Scale[' + index + ']_' + type + '_' + key] = value; });
  };
  const samples = async (name, x, properties) => {
    const path = pathJoin(directory, name + '.tdms');
    await tdmswrite(path, table({ x }), { FileProperties: properties });
    const [raw] = await tdmsread(path, { Raw: true });
    assert.deepEqual(raw.x, x);
    const [scaled] = await tdmsread(path);
    return scaled.x;
  };
  const compare = (actual, expected) => {
    if(actual.length !== expected.length || actual.some((value, i) => !(Math.abs(value - expected[i]) < 1e-7))) {
      throw Error(JSON.stringify({ actual, expected }));
    }
  };
  const lookup = { NI_Number_Of_Scales: 2 };
  addScale(lookup, 0, 'Linear', { Slope: 2, Y_Intercept: 0 });
  addScale(lookup, 1, 'Table', { Input_Source: 0, Pre_Scaled_Values_Size: 3, Scaled_Values_Size: 3,
    'Scaled_Values[0]': 4, 'Scaled_Values[1]': 2, 'Scaled_Values[2]': 0,
    'Pre_Scaled_Values[0]': 8, 'Pre_Scaled_Values[1]': 2, 'Pre_Scaled_Values[2]': -2 });
  compare(await samples('lookup', [-1, 0.5, 1, 1.5, 3], lookup), [-2, 0, 2, 5, 8]);
  const counter = { NI_Number_Of_Scales: 2 };
  addScale(counter, 0, 'Linear', { Slope: 1e-8, Y_Intercept: 0 });
  addScale(counter, 1, 'Reciprocal', { Input_Source: 0 });
  compare(await samples('counter', [0, 500, 1000], counter), [0, 200000, 100000]);
  const rtd = {}, a = 3.9083e-3, b = -5.775e-7, c = -4.183e-12;
  addScale(rtd, 0, 'RTD', { Current_Excitation: 0.001, R0_Nominal_Resistance: 100, A: a, B: b, C: c,
    Lead_Wire_Resistance: 2, Resistance_Configuration: 2 });
  const temperatures = [-100, -1, 0, 25, 550];
  const voltage = temperatures.map(t => (100 * (1 + a*t + b*t*t + (t < 0 ? c*(t-100)*t*t*t : 0)) + 4) * 0.001);
  compare(await samples('rtd', voltage, rtd), temperatures);
  const thermistor = {}, settings = { Excitation_Type: 10134, Excitation_Value: 0.0001,
    R1_Reference_Resistance: 10000, Lead_Wire_Resistance: 2, Resistance_Configuration: 3,
    A: 0.001129148, B: 0.000234125, C: 0.0000000876741, Temperature_Offset: 273.15 };
  const log_r = Math.log(10000);
  const expected = [1 / (settings.A + settings.B * log_r + settings.C * log_r ** 3) - settings.Temperature_Offset];
  addScale(thermistor, 0, 'Thermistor', settings);
  compare(await samples('thermistor-current', [(10000 + 2) * settings.Excitation_Value], thermistor), expected);
  addScale(thermistor, 0, 'Thermistor', { ...settings, Excitation_Type: 10322, Excitation_Value: 5 });
  compare(await samples('thermistor-voltage', [5 * 10002 / 20002], thermistor), expected);
  const strain = {}, poisson = 0.3, gain = 1.25, excitation = 5, bridge_offset = 0.02;
  const deflection = [-0.002, 0, 0.001];
  const bridges = [
    [10183, [-1, 1, -1, 1], false], [10184, [-poisson, poisson, -1, 1], false],
    [10185, [-poisson, 1, -poisson, 1], false], [10188, [0, 0, -poisson, 1], true],
    [10189, [0, 0, -1, 1], true], [10271, [0, 0, 0, 1], true], [10272, [0, 0, 0, 1], true]
  ];
  for(const [configuration, changes, uses_lead] of bridges) {
    addScale(strain, 0, 'Strain', { Configuration: configuration, Poisson_Ratio: poisson, Gage_Resistance: 120,
      Lead_Wire_Resistance: 6, Initial_Bridge_Voltage: bridge_offset, Gage_Factor: 2,
      Bridge_Shunt_Calibration_Gain_Adjustment: gain, Voltage_Excitation: excitation });
    const measured = deflection.map(value => {
      const [r1, r2, r3, r4] = changes.map(change => 1 + 2 * change * value);
      const ratio = r3 / (r3 + r4) - r2 / (r1 + r2);
      return bridge_offset + excitation * ratio;
    });
    compare(await samples('bridge-' + configuration, measured, strain),
      deflection.map(value => value * gain * (uses_lead ? 1.05 : 1)));
  }
  lookup['NI_Scale[1]_Table_Scaled_Values[1]'] = 4;
  let diagnostic;
  try { await samples('invalid', [1], lookup); }
  catch(error) { diagnostic = error.message; }
  assert.ok(/Invalid NI table scale/.test(diagnostic), diagnostic);
}, { tags: ['matlab-parity-tdms-calibration'], timeout_ms: 25000 });

workspaceFileTest('TDMS scales all eight ITS-90 thermocouple types in both directions', async function(assert, directory) {
  // Reference points from the NIST ITS-90 tables, converted from mV to µV.
  const references = [
    [10047, [500, 1000], [1242, 4834]], [10055, [-100, 250], [-5237, 17181]],
    [10072, [-100, 400, 900], [-4633, 21848, 51877]], [10073, [-100, 100, 800], [-3554, 4096, 33275]],
    [10077, [-100, 400, 900], [-2407, 12974, 32371]], [10082, [-20, 500, 1200, 1700], [-100, 4471, 13228, 20222]],
    [10085, [-20, 500, 1200, 1700], [-103, 4233, 11951, 17947]], [10086, [-100, 300], [-3379, 14862]]
  ];
  for(const [type, celsius, microvolts] of references) {
    for(const direction of [0, 1]) {
      const name = 'sensor-' + type + '-' + direction + '.tdms';
      const path = pathJoin(directory, name);
      const input = (direction ? celsius : microvolts).concat(1e9);
      const expected = direction ? microvolts : celsius;
      const FileProperties = {
        'NI_Scale[0]_Scale_Type': 'Thermocouple',
        'NI_Scale[0]_Thermocouple_Thermocouple_Type': type,
        'NI_Scale[0]_Thermocouple_Scaling_Direction': direction,
        'NI_Scale[0]_Thermocouple_Input_Source': -1
      };
      await tdmswrite(path, table({ measurement: input }), { FileProperties });
      const [scaled] = await tdmsread(path);
      const tolerance = direction ? 0.51 : 0.2;
      if(!Number.isNaN(scaled.measurement.at(-1)) || expected.some((value, index) =>
          !(Math.abs(value - scaled.measurement[index]) <= tolerance))) {
        throw Error(name + ' ' + JSON.stringify(scaled.measurement));
      }
      const [raw] = await tdmsread(path, { Raw: true });
      assert.deepEqual(raw.measurement, input);
    }
  }
}, { tags: ['matlab-parity-tdms-thermocouple'], timeout_ms: 25000 });

workspaceFileTest('TDMS applies branched NI scales and preserves exact integer operands', async function(assert, directory) {
  const addScale = (properties, index, type, settings) => {
    properties['NI_Scale[' + index + ']_Scale_Type'] = type;
    for(const [key, value] of Object.entries(settings)) properties['NI_Scale[' + index + ']_' + type + '_' + key] = value;
  };
  const samples = async (file, input, properties, raw = false) => {
    const path = pathJoin(directory, file);
    await tdmswrite(path, table({ value: input }), { FileProperties: properties });
    const [scaled] = await tdmsread(path, { Raw: raw });
    return scaled.value;
  };
  const properties = { NI_Number_Of_Scales: 5 };
  addScale(properties, 0, 'AdvancedAPI', { Input_Source: -1 });
  addScale(properties, 1, 'Linear', { Input_Source: 0, Slope: 2, Y_Intercept: 4 });
  addScale(properties, 2, 'Linear', { Input_Source: 0, Slope: 3, Y_Intercept: 1 });
  addScale(properties, 3, 'Subtract', { Left_Operand_Input_Source: 1, Right_Operand_Input_Source: 2 });
  addScale(properties, 4, 'Add', { Left_Operand_Input_Source: 3, Right_Operand_Input_Source: 3 });
  if((await samples('branches.tdms', [-4, 0, 7], properties)).join() !== '-14,-6,8') throw Error('Incorrect branch results');
  const exact = {}, baseline = 9007199254740993n;
  addScale(exact, 0, 'Add', { Left_Operand_Input_Source: -1, Right_Operand_Input_Source: 0xffffffff });
  if((await samples('exact.tdms', [baseline], exact))[0] !== 2n * baseline) throw Error('Integer precision lost');
  const status = { ...properties, NI_Scaling_Status: 'scaled' };
  if((await samples('scaled.tdms', [5], status))[0] !== 5) throw Error('Already scaled samples were converted');
  addScale(properties, 0, 'AdvancedAPI', { Input_Source: 4 });
  if((await samples('raw.tdms', [5], properties, true))[0] !== 5) throw Error('Raw read evaluated a scale');
  const rejects = async file => {
    try { await samples(file, [5], properties); }
    catch(error) { return /Invalid NI scaling chain/.test(error.message); }
    return false;
  };
  if(!await rejects('cyclic.tdms')) throw Error('Cyclic scale was accepted');
  addScale(properties, 0, 'AdvancedAPI', { Input_Source: 9 });
  assert.ok(await rejects('missing.tdms'));
}, { tags: ['matlab-parity-tdms-scale-graph'], timeout_ms: 25000 });

workspaceFileTest('TDMS reads and writes binary128 extended values in both byte orders', async function(assert, directory) {
  const filePath = name => pathJoin(directory, name);
  const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const combine = parts => Uint8Array.from(parts.flatMap(part => Array.from(part)));
  const encoder = new TextEncoder();
  const patterns = [
    [0x3fff000000000000n, 1n], [0n, 1n], [0x0000ffffffffffffn, 0xffffffffffffffffn],
    [0x7ffeffffffffffffn, 0xffffffffffffffffn], [0x8000000000000000n, 0n],
    [0x7fff000000000000n, 0n], [0x7fff800000000000n, 0n]
  ];
  const raw = little => combine(patterns.map(([hi, lo]) => {
    const bytes = new Uint8Array(16);
    view(bytes).setBigUint64(0, little ? lo : hi, little);
    view(bytes).setBigUint64(8, little ? hi : lo, little);
    return bytes;
  }));
  for(const little of [true, false]) {
    const uint = value => {
      const bytes = new Uint8Array(4);
      view(bytes).setUint32(0, value, little);
      return bytes;
    };
    const uint64 = value => {
      const bytes = new Uint8Array(8);
      view(bytes).setBigUint64(0, BigInt(value), little);
      return bytes;
    };
    const string = value => {
      const bytes = encoder.encode(value);
      return combine([uint(bytes.length), bytes]);
    };
    const data = raw(little);
    const metadata = combine([uint(2), string('/'), uint(0xffffffff), uint(1), string('coefficient'), uint(11),
      data.subarray(0, 16), string("/'Capture'/'x'"), uint(20), uint(27), uint(1), uint64(patterns.length), uint(0)]);
    const tag = [0x54, 0x44, 0x53, 0x6d, little ? 14 : 78, 0, 0, 0];
    const file = filePath(little ? 'little.tdms' : 'big.tdms');
    assert.ok(writeFile(file, combine([tag, uint(4713), uint64(metadata.length + data.length),
      uint64(metadata.length), metadata, data])) !== false);
  }
  for(const file of ['little.tdms', 'big.tdms']) {
    const info = await tdmsinfo(filePath(file));
    const [data] = await tdmsread(filePath(file));
    const x = data.x;
    if(info.ChannelList.getVariable('DataType')[0] !== 'extended' || !x[0].gt(1) || !x[1].gt(0) ||
        !x[2].gt(x[1]) || !x[3].gt(Number.MAX_VALUE) || !x[4].isZero() || !x[4].isNeg() ||
        x[5].isFinite() || !x[6].isNaN() || !info.Properties.coefficient.eq(x[0])) throw Error(file + ' extended values');
    await tdmswrite(filePath(file), table({ x }), { ChannelGroupNames: 'Capture' });
  }
  await tdmswrite(filePath('widened.tdms'), table({ x: [0.1, Number.MIN_VALUE, -0, 3n] }),
    { ChannelTypes: { x: 'extended' } });
  const half = 5n ** 16495n;
  const midpoint = factor => bignumber((half * factor).toString() + 'e-16495');
  await tdmswrite(filePath('ties.tdms'), table({ x: [midpoint(1n), midpoint(3n), midpoint(5n)] }),
    { ChannelTypes: { x: 'extended' } });
  const readBytes = name => Uint8Array.from(readFile(filePath(name)));
  for(const little of [true, false]) {
    const payload = readBytes(little ? 'little.tdms' : 'big.tdms');
    assert.deepEqual(Array.from(payload.subarray(-16 * patterns.length)), Array.from(raw(little)));
  }
  const widened = view(readBytes('widened.tdms').subarray(-64));
  assert.equal(widened.getBigUint64(8, true), 0x3ffb999999999999n);
  assert.equal(widened.getBigUint64(0, true), 0xa000000000000000n);
  assert.equal(widened.getBigUint64(24, true), BigInt(16383 - 1074) << 48n);
  assert.equal(widened.getBigUint64(40, true), 0x8000000000000000n);
  assert.equal(widened.getBigUint64(56, true), 0x4000800000000000n);
  const ties = view(readBytes('ties.tdms').subarray(-48));
  assert.deepEqual([0, 16, 32].map(offset => ties.getBigUint64(offset, true)), [0n, 2n, 2n]);
}, { tags: ['matlab-parity-tdms-extended'], timeout_ms: 30000 });

workspaceFileTest('FITS workspace writes images and reads scaled pixels and appended extensions', async function(assert, directory) {
  const group_file = pathJoin(directory, 'groups.fits');
  const group_bytes = new Uint8Array(5760);
  const samples = new DataView(group_bytes.buffer);
  const encoder = new TextEncoder();
  const cards = ['SIMPLE  =                    T', 'BITPIX  =                   16', 'NAXIS   =                    3',
    'NAXIS1  =                    0', 'NAXIS2  =                    3', 'NAXIS3  =                    2',
    'GROUPS  =                    T', 'PCOUNT  =                    2', 'GCOUNT  =                    2',
    "PTYPE1  = 'RA'", "PTYPE2  = 'TIME'", 'PSCAL1  =                    2', 'PZERO1  =                   10',
    'BSCALE  =                    2', 'BZERO   =                    5', 'BLANK   =                    9', 'END'];
  group_bytes.fill(32, 0, 2880);
  cards.forEach((card, index) => group_bytes.set(encoder.encode(card), index * 80));
  [3, 4, 1, 2, 3, 4, 5, 6, 8, 3, 7, 8, 9, 10, 11, 12].forEach((value, index) =>
    samples.setInt16(2880 + 2 * index, value));
  assert.ok(writeFile(group_file, group_bytes) !== false);
  const file = pathJoin(directory, 'image.fits');
  await fitswrite([[1, 2, 3], [-32768, 5, 6]], file, { Datatype: 'int16',
    Header: { BSCALE: 0.5, BZERO: 10, BLANK: -32768, OBJECT: "A'B/C", HISTORY: 'original' } });
  await fitswrite([[1n, 18446744073709551615n]], file, { WriteMode: 'append', Datatype: 'uint64', ExtensionName: 'EXACT' });
  const info = await fitsinfo(file);
  const primary = await fitsread(file);
  const raw = await fitsread(file, 'primary', 'raw');
  const sliced = await fitsread(file, { PixelRegion: [[2, 2], [1, 2, 3]] });
  const exact = await fitsread(file, 'EXACT');
  const stored = await fitsread(file, 'image', 1, 'raw');
  const actual = [info.Contents, info.PrimaryData.Size, info.PrimaryData.Keywords.find(row => row[0] === 'OBJECT')[1],
    primary, Number.isNaN(primary[1][0]), raw, sliced, exact[0].map(String), stored[0].map(String)];
  const expected = [['Primary', 'Image'], [2,3], "A'B/C", [[10.5,11,11.5],[null,12.5,13]], true,
    [[1,2,3],[-32768,5,6]], [[null,13]], ['1','18446744073709551615'], ['-9223372036854775807','9223372036854775807']];
  if(JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(JSON.stringify(actual));
  const cube_file = pathJoin(directory, 'cube.fits');
  await fitswrite([[[1,2],[3,4]],[[5,6],[7,8]]], cube_file);
  const cube = await fitsread(cube_file);
  const group_info = (await fitsinfo(group_file)).PrimaryData;
  const [group] = await fitsread(group_file, 'randomgroups', { GroupIndices: 2, PixelRegion: [[1, 2], [1, 2, 3]] });
  const groups = await fitsread(group_file, 'raw');
  const compressed = pathJoin(directory, 'compressed.fits');
  await fitswrite([[1,2,3],[4,5,6]], compressed, { Datatype: 'int16', Compression: 'RICE_1', TileSize: [2,2] });
  await fitswrite([[1.25,NaN],[3.75,-4.5]], compressed, { WriteMode: 'append', Compression: 'GZIP_2', ExtensionName: 'EXACT' });
  const [rice, gzip] = (await fitsinfo(compressed)).Image;
  const sub = await fitsread(compressed, 'image', { PixelRegion: [[2,2],[1,2,3]] });
  const lossless = await fitsread(compressed, 'EXACT');
  assert.equal(cube[1][0][1], 6);
  assert.equal(group_info.GroupCount, 2);
  assert.deepEqual(group_info.Size, [2, 3]);
  assert.equal(group_info.Parameters[0].Name, 'RA');
  assert.deepEqual(group.Parameters, [26, 3]);
  assert.ok(Number.isNaN(group.Data[0][1]));
  assert.equal(group.Data[1][1], 29);
  assert.equal(groups[1].Data[0][2], 9);
  assert.equal(rice.Compression, 'RICE_1');
  assert.deepEqual(rice.TileSize, [2, 2]);
  assert.equal(gzip.Compression, 'GZIP_2');
  assert.deepEqual(sub[0], [4, 6]);
  assert.equal(lossless[0][0], 1.25);
  assert.ok(Number.isNaN(lossless[0][1]));
  assert.equal(lossless[1][1], -4.5);
}, { tags: ['matlab-parity-fits'], timeout_ms: 30000 });

workspaceFileTest('FITS workspace matches MATLAB table labels, bit values, and image section shapes', async function(assert, directory) {
  const tables = pathJoin(directory, 'tables.fits');
  const encoder = new TextEncoder();
  const card_block = cards => encoder.encode(cards.concat('END').map(card => card.padEnd(80)).join('').padEnd(2880));
  const primary = card_block(['SIMPLE  =                    T', 'BITPIX  =                    8', 'NAXIS   =                    0',
    'EXTEND  =                    T']);
  const binary_header = card_block(["XTENSION= 'BINTABLE'", 'BITPIX  =                    8', 'NAXIS   =                    2',
    'NAXIS1  =                    2', 'NAXIS2  =                    1', 'PCOUNT  =                    0', 'GCOUNT  =                    1',
    'TFIELDS =                    1', "TFORM1  = '13X'"]);
  const bits = new Uint8Array(2880);
  bits.set([0b10101010, 0b10101000]);
  const ascii_header = card_block(["XTENSION= 'TABLE   '", 'BITPIX  =                    8', 'NAXIS   =                    2',
    'NAXIS1  =                    3', 'NAXIS2  =                    1', 'PCOUNT  =                    0', 'GCOUNT  =                    1',
    'TFIELDS =                    1', 'TBCOL1  =                    1', "TFORM1  = 'I3'"]);
  const text = new Uint8Array(2880).fill(32);
  text.set(encoder.encode(' 17'));
  const parts = [primary, binary_header, bits, ascii_header, text];
  const bytes = new Uint8Array(parts.length * 2880);
  parts.forEach((part, index) => bytes.set(part, index * 2880));
  assert.ok(writeFile(tables, bytes) !== false);
  const info = await fitsinfo(tables);
  const [binary] = await fitsread(tables, 'binarytable');
  const [raw] = await fitsread(tables, 'binarytable', 'raw');
  const [ascii] = await fitsread(tables, 'asciitable');
  if(info.Contents.join() !== 'Primary,Binary Table,ASCII Table' || !info.BinaryTable || !info.AsciiTable ||
      binary[0].join() !== '1,0,1,0,1,0,1,0,1,0,1,0,1' || raw[0][0] !== true ||
      raw[0][1] !== false || ascii[0] !== 17) throw Error('FITS table result differs from the expected representation');

  const image = pathJoin(directory, 'image.fits');
  const cube = [[[1,2,3],[4,5,6]],[[7,8,9],[10,11,12]]];
  for(const Compression of ['none', 'GZIP_2']) {
    await fitswrite(cube, image, { Compression });
    const plane = await fitsread(image, { PixelRegion: [1, 1, [2,2]] });
    const tail = await fitsread(image, { PixelRegion: [1, 1, 2] });
    const inner = await fitsread(image, { PixelRegion: [1, [2,2], 1] });
    const result = [size(plane), plane, size(tail), tail[1][1], size(inner), inner[0][0]];
    const expected = [[2,2], [[2,5],[8,11]], [2,2,2], [11,12], [2,1,3], [4,5,6]];
    if(JSON.stringify(result) !== JSON.stringify(expected)) throw Error(Compression + ' ' + JSON.stringify(result));
  }
}, { tags: ['matlab-parity-fits-published-output'], timeout_ms: 30000 });

workspaceFileTest('desktop memory maps share typed records and release the real file view', async function(assert, directory) {
  const file = pathJoin(directory, 'r\u00e9cords.bin');
  const offset = 65539;
  const bytes = new Uint8Array(offset + 41);
  const input = new DataView(bytes.buffer);
  bytes[0] = 33;
  bytes[offset + 40] = 55;
  input.setBigInt64(offset, 2n ** 60n + 1n, true);
  input.setBigInt64(offset + 20, 7n, true);
  [1, 4, 2, 5, 3, 6].forEach((value, index) => input.setUint16(offset + 8 + index * 2, value, true));
  assert.ok(writeFile(file, bytes) !== false);
  const options = { Offset: offset, Format: [['int64', [1, 1], 'id'], ['uint16', [2, 3], 'features']], MachineFormat: 'ieee-le' };
  const reader = await memmapfile(file, options);
  let writer;
  try {
    writer = await memmapfile(file, { ...options, Repeat: 2, Writable: true });
    const first = reader.Data[0];
    assert.ok(reader.IsNative);
    assert.equal(reader.length, 2);
    assert.equal(first.id, 1152921504606846977n);
    assert.deepEqual(first.features, [[1, 2, 3], [4, 5, 6]]);
    writer.Data[0].id = -5n;
    writer.Data[1] = { id: 9n, features: [[10, 20, 30], [40, 50, 60]] };
    const updated = reader.read(1, 1)[0];
    assert.equal(first.id, -5n);
    assert.equal(updated.id, 9n);
    assert.equal(updated.features[1][2], 60);
    await assert.rejects(async () => { reader.Data[0].id = 0n; }, /read-only/);
    await assert.rejects(async () => writer.read(2, 1), /mapped range/);
    writer.flush();
    writer.close();
    await assert.rejects(async () => writer.read(0, 1), /closed/);
  } finally {
    try {
      writer?.close();
    } finally {
      reader.close();
    }
  }
  const output = Uint8Array.from(readFile(file));
  const view = new DataView(output.buffer);
  assert.equal(view.getBigInt64(offset, true), -5n);
  assert.equal(view.getBigInt64(offset + 20, true), 9n);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(index => view.getUint16(offset + 28 + index * 2, true)), [10, 40, 20, 50, 30, 60]);
  assert.equal(output[0], 33);
  assert.equal(output[offset + 40], 55);
}, { tags: ['matlab-parity-memory-map'], timeout_ms: 25000, gui_requires: ['writable-file-map'] });

exports.MODULE_TESTS = tests;
exports.createMat73ObjectFixture = filename => PRDC_JSLAB_SANDBOX_TESTS_FILE_SYSTEM_TEST_HELPER.createMat73ObjectFixture(filename);
exports.netCDFClassicFixture = netCDFClassicFixture;
exports.netCDF5RecordFixture = netCDF5RecordFixture;
exports.netCDFUserTypesFixture = netCDFUserTypesFixture;
