/**
 * @file JSLAB compile submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for compile test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_COMPILE_TEST_HELPER {

  /**
   * Creates compile harness.
   * @param {*} [overrides] Overrides.
   * @returns {Object}
   */
  static createCompileHarness(overrides = {}) {
    var errors = [];
    var disp_calls = [];
    var system_calls = [];
    var spawn_calls = [];

    var env = {
      addPathSep: function(input_path) {
        var p = String(input_path || '');
        if(p.endsWith('\\') || p.endsWith('/')) {
          return p;
        }
        return p + '\\';
      },
      showOpenDialogSync: function() {
        return undefined;
      },
      error: function(msg) {
        errors.push(msg);
      },
      disp: function(msg) {
        disp_calls.push(msg);
      },
      rmSync: function() {
        return true;
      },
      checkFile: function() {
        return false;
      },
      readFileSync: function() {
        return '';
      },
      exe_path: 'C:\\node.exe',
      pathJoin: function() {
        return path.join.apply(path, arguments);
      },
      pathResolve: file => path.resolve(file),
      checkDirectory: function() {
        return false;
      },
      pathExtName: function(p) {
        return path.extname(p);
      },
      pathDirName: function(p) {
        return path.dirname(p);
      },
      pathBaseName: function(p) {
        return path.parse(p).name;
      },
      readDir: function() {
        return [];
      },
      spawnSync: function(command, args, options) {
        spawn_calls.push({
          command: command,
          args: args,
          options: options
        });
        return {
          status: 0,
          stdout: Buffer.from('ok'),
          stderr: Buffer.from('')
        };
      }
    };

    if(overrides.env && typeof overrides.env === 'object') {
      Object.keys(overrides.env).forEach(function(key) {
        env[key] = overrides.env[key];
      });
    }

    var jsl = {
      app_path: path.join('C:', 'Electron', 'JSLAB'),
      pathResolve: overrides.pathResolve || (input_path => input_path),
      inter: {
        lang: {
          currentString: function() {
            return '';
          },
          string: function(id) {
            return 'LANG_' + id;
          }
        },
        env: env
      }
    };

    env.execSync = (command, options) => {
      system_calls.push({ command, options });
      if(overrides.system_error) throw overrides.system_error;
      return Buffer.from(overrides.system_return ?? 'ok');
    };
    jsl.inter.system = new (require('../system').PRDC_JSLAB_LIB_SYSTEM)(jsl);
    jsl.inter.file_system = new (require('../file-system').PRDC_JSLAB_LIB_FILE_SYSTEM)(jsl);
    var compile = new PRDC_JSLAB_LIB_COMPILE(jsl);
    return {
      compile: compile,
      errors: errors,
      disp_calls: disp_calls,
      system_calls: system_calls,
      spawn_calls: spawn_calls
    };
  }
}


const path = require('path');
const { PRDC_JSLAB_LIB_COMPILE } = require('../compile');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');

var tests = new PRDC_JSLAB_TESTS();


tests.add('compileNapi compiles binding target and returns generated .node path list', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_COMPILE_TEST_HELPER.createCompileHarness({
    system_return: 'gyp info ok\r\n',
    env: {
      checkFile: function(file_path) {
        return file_path.endsWith('binding.gyp');
      },
      readFileSync: function() {
        return JSON.stringify({
          targets: [{ target_name: 'addon' }]
        });
      }
    }
  });

  var out = harness.compile.compileNapi('C:\\work\\module');
  assert.equal(out[0], true);
  assert.equal(out[1].length, 1);
  assert.ok(out[1][0].includes('build/Release/addon.node'));
  assert.equal(harness.system_calls.length, 1);
  assert.ok(harness.system_calls[0].command.includes('node-gyp'));
}, { tags: ['unit', 'compile'] });

tests.add('compileNapi resolves an explicit workspace module directory without opening a picker', function(assert) {
  const directory = path.resolve('workspace-fixture', 'native');
  const harness = PRDC_JSLAB_SANDBOX_TESTS_COMPILE_TEST_HELPER.createCompileHarness({
    pathResolve: () => false,
    system_return: 'gyp info ok',
    env: {
      _resolveFsPath: file => path.resolve('workspace-fixture', file),
      checkDirectory: dir => dir === directory,
      checkFile: file => path.normalize(file) === path.join(directory, 'binding.gyp'),
      addPathSep: dir => dir + path.sep,
      readFileSync: () => '{"targets":[{"target_name":"addon"}]}',
      showOpenDialogSync: () => assert.fail('An explicit module directory must not open a picker')
    }
  });

  assert.equal(harness.compile.compileNapi('native')[0], true);
  assert.equal(harness.system_calls[0].options.cwd, directory + path.sep);
  assert.equal(harness.compile.compileNapi('missing'), false);
  assert.equal(harness.system_calls.length, 1);
}, { tags: ['unit', 'compile'] });

tests.add('compileNapi keeps existing outputs when the manifest is missing, malformed or empty', function(assert) {
  for(const [manifest, diagnostic] of [
    [null, 123],
    ['null', 120],
    [JSON.stringify({ targets: [{ target_name: null }] }), 120],
    [JSON.stringify({ targets: [] }), 122]
  ]) {
    let removals = 0;
    const harness = PRDC_JSLAB_SANDBOX_TESTS_COMPILE_TEST_HELPER.createCompileHarness({ env: {
      checkFile: () => manifest !== null,
      readFileSync: () => manifest,
      rmSync() { removals++; }
    } });
    const result = harness.compile.compileNapi('C:\\work\\module');
    assert.deepEqual(result, [false, undefined]);
    assert.ok(harness.errors[0].includes('LANG_' + diagnostic));
    assert.equal(removals, 0);
    assert.equal(harness.system_calls.length, 0);
  }
}, { tags: ['unit', 'compile'] });

tests.add('compileNapi reports a subprocess failure without parsing a false result', function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_COMPILE_TEST_HELPER.createCompileHarness({
    system_error: Error('node-gyp failed'),
    env: { checkFile: () => true, readFileSync: () => '{"targets":[{"target_name":"addon"}]}' }
  });
  assert.deepEqual(harness.compile.compileNapi('C:\\work\\module'), [false, undefined]);
  assert.equal(harness.system_calls.length, 1);
  assert.equal(harness.errors.length, 1);
  assert.ok(harness.errors[0].includes('node-gyp failed'));
}, { tags: ['unit', 'compile'] });

tests.add('compileWasm with C source invokes emcc and returns wasm output path', function(assert) {
  const source_file = path.resolve('work', 'native', 'main.c');
  const wasm_file = path.join(path.dirname(source_file), 'main.wasm');
  const harness = PRDC_JSLAB_SANDBOX_TESTS_COMPILE_TEST_HELPER.createCompileHarness({
    env: {
      checkFile: function(file_path) {
        return file_path === source_file || (file_path === wasm_file && harness.spawn_calls.length === 1);
      }
    }
  });

  var out = harness.compile.compileWasm(source_file);
  assert.equal(out[0], true);
  assert.equal(out[1], wasm_file);
  assert.equal(harness.spawn_calls.length, 1);
  assert.equal(harness.spawn_calls[0].command, 'emcc');
}, { tags: ['unit', 'compile'] });

tests.add('compileWasm uses an explicit workspace-relative source directory without a picker', function(assert) {
  const directory = path.resolve('workspace-fixture', 'native');
  const source_file = path.join(directory, 'main.c');
  const wasm_file = path.join(directory, 'main.wasm');
  const harness = PRDC_JSLAB_SANDBOX_TESTS_COMPILE_TEST_HELPER.createCompileHarness({
    pathResolve: () => false,
    env: {
      _resolveFsPath: file => path.resolve('workspace-fixture', file),
      checkDirectory: dir => dir === directory,
      checkFile: file => [source_file, wasm_file].includes(file),
      readDir: dir => dir === directory ? ['main.c'] : [],
      showOpenDialogSync: () => assert.fail('An explicit project path must not open a file picker')
    }
  });

  assert.deepEqual(harness.compile.compileWasm('native'), [true, wasm_file]);
  assert.equal(harness.spawn_calls[0].options.cwd, directory);
  assert.deepEqual(harness.compile.compileWasm('missing'), [false, undefined]);
  assert.equal(harness.spawn_calls.length, 1);
}, { tags: ['unit', 'compile'] });

tests.add('compileWasm finds Cargo.toml above a Rust crate source file', function(assert) {
  const crate = path.resolve('work', 'rust-crate');
  const source_file = path.join(crate, 'src', 'lib.rs');
  const pkg = path.join(crate, 'pkg');
  const wasm_file = path.join(pkg, 'rust_crate_bg.wasm');
  const harness = PRDC_JSLAB_SANDBOX_TESTS_COMPILE_TEST_HELPER.createCompileHarness({
    env: {
      checkFile: file => [source_file, path.join(crate, 'Cargo.toml'), wasm_file].includes(file),
      checkDirectory: dir => dir === pkg,
      readDir: dir => dir === pkg ? ['rust_crate_bg.wasm'] : []
    }
  });

  assert.deepEqual(harness.compile.compileWasm(source_file), [true, wasm_file]);
  assert.deepEqual(harness.spawn_calls, [{
    command: 'wasm-pack',
    args: ['build', '--release', '--target', 'web', '--out-dir', 'pkg'],
    options: { cwd: crate }
  }]);
}, { tags: ['unit', 'compile'] });

tests.add('compileWasm reports missing C++ output even when emcc exits successfully', function(assert) {
  const source_file = path.resolve('work', 'native', 'main.cpp');
  const harness = PRDC_JSLAB_SANDBOX_TESTS_COMPILE_TEST_HELPER.createCompileHarness({
    env: { checkFile: file_path => file_path === source_file }
  });
  assert.deepEqual(harness.compile.compileWasm(source_file), [false, undefined]);
  assert.deepEqual(harness.errors, ['@compileWasm: LANG_265']);
  assert.equal(harness.spawn_calls.length, 1);
}, { tags: ['unit', 'compile'] });

exports.MODULE_TESTS = tests;
