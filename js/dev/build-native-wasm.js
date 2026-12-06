/**
 * @file Builds the shared JSLAB numerical and geometry WebAssembly backend
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for dev build native wasm operations.
 */
class PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER {

  /**
   * Ensures a directory exists.
   * @param {string} dir_path
   * @returns {void}
   */
  static ensureDirectory(dir_path) {
    fs.mkdirSync(dir_path, { recursive: true });
  }

  /**
   * Copies a file while creating parent directories.
   * @param {string} from_path
   * @param {string} to_path
   * @returns {void}
   */
  static copyFile(from_path, to_path) {
    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.ensureDirectory(path.dirname(to_path));
    fs.copyFileSync(from_path, to_path);
  }

  /**
   * Reads a command line flag value.
   * @param {string} flag_name
   * @returns {(string|boolean|undefined)}
   */
  static getArgValue(flag_name) {
    var index = process.argv.indexOf(flag_name);
    if(index < 0) {
      return undefined;
    }
    if(index == process.argv.length - 1) {
      return true;
    }
    var next = process.argv[index + 1];
    if(typeof next == 'string' && next.startsWith('--')) {
      return true;
    }
    return next;
  }

  /**
   * Resolves the default emsdk root.
   * @returns {(string|false)}
   */
  static getEmsdkRoot() {
    var candidates = [
      process.env.EMSDK,
      path.join(app_root, 'bin', 'emsdk'),
      'C:\\github\\emsdk'
    ];
    var i;

    for(i = 0; i < candidates.length; i++) {
      if(typeof candidates[i] == 'string' && candidates[i].length &&
          fs.existsSync(path.join(candidates[i], '.emscripten'))) {
        return candidates[i];
      }
    }
    return false;
  }

  /**
   * Resolves an Emscripten compiler command.
   * @param {string} tool_name
   * @param {string} env_name
   * @returns {Object}
   */
  static getEmscriptenTool(tool_name, env_name) {
    var emsdk_root;
    var tool_path;

    if(typeof process.env[env_name] == 'string' && process.env[env_name].length) {
      return {
        command: process.env[env_name],
        args_prefix: [],
        env: Object.assign({}, process.env)
      };
    }

    emsdk_root = PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.getEmsdkRoot();
    if(emsdk_root) {
      tool_path = path.join(emsdk_root, 'upstream', 'emscripten', tool_name + '.py');
      if(fs.existsSync(tool_path)) {
        var python = 'python';
        var python_root = path.join(emsdk_root, 'python');
        if(process.env.EMSDK_PYTHON && fs.existsSync(process.env.EMSDK_PYTHON)) {
          python = process.env.EMSDK_PYTHON;
        } else if(process.platform === 'win32' && fs.existsSync(python_root)) {
          python = fs.readdirSync(python_root).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
            .map(folder => path.join(python_root, folder, 'python.exe'))
            .find(candidate => fs.existsSync(candidate)) || python;
        }
        return {
          command: python,
          args_prefix: [tool_path],
          env: Object.assign({}, process.env, {
            EM_CONFIG: path.join(emsdk_root, '.emscripten'),
            PYTHONPATH: path.join(emsdk_root, 'upstream', 'emscripten')
          })
        };
      }
    }

    return {
      command: tool_name,
      args_prefix: [],
      env: Object.assign({}, process.env)
    };
  }

  /**
   * Runs an Emscripten compiler command.
   * @param {string} tool_name
   * @param {string} env_name
   * @param {Array<string>} args
   * @returns {Object}
   */
  static runEmscripten(tool_name, env_name, args) {
    var tool = PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.getEmscriptenTool(tool_name, env_name);
    return cp.spawnSync(tool.command, tool.args_prefix.concat(args), {
      cwd: app_root,
      encoding: 'utf8',
      stdio: 'pipe',
      env: tool.env
    });
  }

  /**
   * Checks whether emcc is available.
   * @returns {boolean}
   */
  static hasEmcc() {
    var result = PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.runEmscripten('emcc', 'EMCC', ['--version']);
    return !!(result && result.status === 0);
  }

  /**
   * Compiles the native_module wasm bundle.
   * @param {string} staging Temporary compilation directory.
   * @returns {void}
   */
  static buildNativeModuleWasm(staging) {
    var source_file = path.join(app_root, 'cpp', 'native-module-wasm.cpp');
    var output_file = path.join(staging, 'native_module.js');
    const { SLICOT_BUNDLE } = require('../../config/config').PRDC_APP_CONFIG;
    const slicot_objects = ['ab05md', 'ab05nd', 'ab05pd'].map(routine => {
      const object = path.join(staging, routine + '.o');
      const run = PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.runEmscripten('emcc', 'EMCC', [
        '-O3', '-c', path.join(app_root, 'lib', SLICOT_BUNDLE, routine + '.c'), '-o', object
      ]);
      if(run.status !== 0) {
        throw new Error('Failed to compile SLICOT ' + routine.toUpperCase() + '.\n' + (run.stderr || run.error));
      }
      return object;
    });
    var args = [
      source_file,
      path.join(app_root, 'cpp', 'control-slicot.cpp'),
      path.join(app_root, 'cpp', 'control-identification.cpp'),
      path.join(app_root, 'cpp', 'control-design.cpp'),
      ...slicot_objects,
      '-O3',
      '-msimd128',
      '-std=c++17',
      '-I' + path.join(app_root, 'lib', 'eigen-3.4.0'),
      '-s', 'WASM=1',
      '-s', 'ALLOW_MEMORY_GROWTH=1',
      '-s', 'ALLOW_TABLE_GROWTH=1',
      '-s', 'MODULARIZE=1',
      '-s', 'SINGLE_FILE=1',
      '-s', 'WASM_ASYNC_COMPILATION=0',
      '-s', 'EXPORT_NAME=PRDC_JSLAB_NATIVE_MODULE_FACTORY',
      '-s', 'EXPORTED_RUNTIME_METHODS=["HEAPF64","addFunction","removeFunction"]',
      '-s', 'EXPORTED_FUNCTIONS=["_malloc","_free","_nm_roots","_nm_cumtrapz","_nm_trapz"]',
      '-o', output_file
    ];
    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.buildBundle(args, output_file, 'native_module');
  }

  /**
   * Compiles the alpha_shape_3d wasm bundle.
   * @param {string} staging Temporary compilation directory.
   * @returns {void}
   */
  static buildAlphaShape3DWasm(staging) {
    var source_file = path.join(app_root, 'cpp', 'alpha-shape-3d-wasm.cpp');
    var output_file = path.join(staging, 'alpha_shape_3d.js');
    var args = [
      source_file,
      '-O3',
      '-msimd128',
      '-std=c++17',
      '-frounding-math',
      '-Wno-deprecated-literal-operator',
      '-I' + path.join(app_root, 'lib', 'cgal-6.0.1', 'include'),
      '-I' + path.join(app_root, 'lib', 'boost-1.86.0'),
      '-DCGAL_NO_GMP=1',
      '-DCGAL_NO_MPFR=1',
      '-DCGAL_NO_CORE=1',
      '-DCGAL_ALWAYS_ROUND_TO_NEAREST=1',
      '-s', 'WASM=1',
      '-s', 'ALLOW_MEMORY_GROWTH=1',
      '-s', 'MODULARIZE=1',
      '-s', 'SINGLE_FILE=1',
      '-s', 'WASM_ASYNC_COMPILATION=0',
      '-s', 'EXPORT_NAME=PRDC_JSLAB_ALPHA_SHAPE_3D_FACTORY',
      '-s', 'DISABLE_EXCEPTION_CATCHING=0',
      '-s', 'EXPORT_EXCEPTION_HANDLING_HELPERS=1',
      '-s', 'EXPORTED_RUNTIME_METHODS=["getExceptionMessage","decrementExceptionRefcount"]',
      '-lembind',
      '-o', output_file
    ];
    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.buildBundle(args, output_file, 'alpha_shape_3d');
  }

  /**
   * Builds the Level 5 MAT-file codec with matio and the Emscripten zlib port.
   * @param {string} staging Temporary compilation directory.
   * @returns {void} Writes the MAT WebAssembly bundle and its license.
   */
  static buildMatFileWasm(staging) {
    const lib = path.join(app_root, 'lib', 'matio-1.6.0');
    const config = {
      matio_VERSION_MAJOR: 1, matio_VERSION_MINOR: 6, matio_VERSION_PATCH: 0, matio_VERSION: '1.6.0',
      matio_PLATFORM: 'wasm32-emscripten', matio_PACKAGE: 'matio', matio_PACKAGE_NAME: 'MATIO',
      matio_PACKAGE_STRING: 'MATIO 1.6.0', matio_PACKAGE_TARNAME: 'matio',
      matio_PACKAGE_BUGREPORT: 't-beu@users.sourceforge.net', matio_PACKAGE_URL: 'https://github.com/tbeu/matio',
      MAT_FT_DEFAULT: 'MAT_FT_MAT5', MATIO_HAVE_STDINT_H: 1, MATIO_HAVE_INTTYPES_H: 1,
      SIZEOF_CHAR: 1, SIZEOF_SHORT: 2, SIZEOF_INT: 4, SIZEOF_LONG: 4, SIZEOF_LONG_LONG: 8,
      SIZEOF_DOUBLE: 8, SIZEOF_FLOAT: 4, SIZEOF_SIZE_T: 4, SIZEOF_VOID_P: 4,
      _FILE_OFFSET_BITS: 64, NODEBUG: 1, STDC_HEADERS: 1
    };
    for(const signed of ['int', 'uint']) {
      for(const bits of [8, 16, 32, 64]) {
        const type = signed + bits + '_t';
        config['_mat_' + type] = type;
        config['HAVE_MAT_' + type.toUpperCase()] = 1;
      }
    }
    for(const feature of ['FSEEKO', 'FTELLO', 'ASPRINTF', 'DLFCN_H', 'FLOAT_H', 'INTMAX_T', 'INTTYPES_H',
      'LIBM', 'LOCALECONV', 'LOCALE_H', 'LONG_DOUBLE', 'LONG_LONG_INT', 'MEMORY_H', 'PTRDIFF_T', 'SNPRINTF',
      'STDARG_H', 'STDDEF_H', 'STDINT_H', 'STDLIB_H', 'STRINGS_H', 'STRING_H', 'STRUCT_LCONV_DECIMAL_POINT',
      'STRUCT_LCONV_THOUSANDS_SEP', 'SYS_STAT_H', 'SYS_TYPES_H', 'UINTMAX_T', 'UINTPTR_T', 'UNISTD_H',
      'UNSIGNED_LONG_LONG_INT', 'VASPRINTF', 'VA_COPY', 'VSNPRINTF', 'STRCASECMP', 'ZLIB']) {
      config['HAVE_' + feature] = 1;
    }
    for(const [template, header] of [['matio_pubconf', 'matio_pubconf.h'], ['matioConfig', 'matioConfig.h']]) {
      const source = fs.readFileSync(path.join(lib, 'cmake', template + '.cmake.in'), 'utf8');
      fs.writeFileSync(path.join(staging, header), source
        .replace(/^#cmakedefine01 (\w+).*$/gm, (_, name) => '#define ' + name + ' ' + (config[name] ? 1 : 0))
        .replace(/^#cmakedefine (\w+)(.*)$/gm, (_, name, definition) =>
          config[name] ? '#define ' + name + definition : '/* #undef ' + name + ' */')
        .replace(/@(\w+)@/g, (_, name) => String(config[name] ?? '')));
    }
    const output = path.join(staging, 'mat_file.js');
    // matio 1.6.0 counts UTF-8 code points instead of bytes in nested matrix headers.
    const mat5 = path.join(staging, 'mat5.c');
    const original = fs.readFileSync(path.join(lib, 'src', 'mat5.c'), 'utf8');
    const char_size = /(case MAT_C_CHAR:\s*)(if \( MAT_T_INT8 == matvar->data_type \))/;
    if(!char_size.test(original)) throw new Error('Check the matio UTF-8 field size fix after updating matio.');
    fs.writeFileSync(mat5, original.replace(char_size, '$1if ( MAT_T_UTF8 == matvar->data_type ) {\n' +
      '                data_bytes = matvar->nbytes;\n' +
      '                err = 0;\n' +
      '            } else $2'));
    const files = ['endian', 'mat', 'io', 'inflate', 'mat73', 'matvar_cell', 'matvar_struct',
      'mat4', 'read_data', 'mcos'].map(name => path.join(lib, 'src', name + '.c'));
    const symbols = ['malloc', 'free', 'Mat_Close', 'Mat_VarReadNextInfo', 'Mat_VarRead',
      'Mat_VarFree', 'Mat_VarGetCell', 'Mat_VarSetCell', 'Mat_VarCreateStruct2', 'Mat_VarGetStructFieldnames',
      'Mat_VarGetStructFieldByIndex', 'Mat_VarSetStructFieldByIndex'].map(name => '_' + name);
    const runtime = ['FS', 'HEAPU8', 'HEAPU32', 'UTF8ToString', 'stringToNewUTF8'];
    const args = [path.join(app_root, 'cpp', 'mat-file-wasm.c'), ...files, mat5,
      path.join(lib, 'snprintf', 'snprintf.c'),
      '-I' + staging, '-I' + path.join(lib, 'src'), '-O2', '-sUSE_ZLIB=1', '-sALLOW_MEMORY_GROWTH=1',
      '-sMODULARIZE=1', '-sSINGLE_FILE=1', '-sWASM_ASYNC_COMPILATION=0',
      '-sEXPORT_NAME=PRDC_JSLAB_MAT_FILE_FACTORY', '-sEXPORTED_FUNCTIONS=' + JSON.stringify(symbols),
      '-sEXPORTED_RUNTIME_METHODS=' + JSON.stringify(runtime), '-o', output];
    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.buildBundle(args, output, 'mat_file', 'emcc', 'EMCC');
    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.copyFile(path.join(lib, 'COPYING'), path.join(bundle_root, 'matio-license.txt'));
  }

  /**
   * Builds CFITSIO for shared FITS compression and image operations.
   * @param {string} staging Temporary compilation directory.
   * @returns {void} Writes the FITS WebAssembly bundle and its license.
   */
  static buildFitsFileWasm(staging) {
    const lib = path.join(app_root, 'lib', 'cfitsio-4.7.0');
    const files = fs.readdirSync(lib).sort();
    const sources = files.filter(file => file.endsWith('.c'));
    const source_root = path.join(staging, 'cfitsio');
    for(const file of [...sources, ...files.filter(file => file.endsWith('.h'))]) {
      PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.copyFile(path.join(lib, file), path.join(source_root, file));
    }
    const native_types = fs.readFileSync(path.join(lib, 'fitsio2.h'), 'utf8');
    const platform = /^#if defined\(__alpha\)/m;
    if(!platform.test(native_types)) throw new Error('Check the CFITSIO WASM byte-order definition after updating CFITSIO');
    const wasm_types = path.join(source_root, 'fitsio2.h');
    fs.writeFileSync(wasm_types, native_types.replace(platform,
      '#if defined(__wasm32__)\n#define BYTESWAPPED TRUE\n#define LONGSIZE 32\n#elif defined(__alpha)'));
    const output = path.join(staging, 'fits_file.js');
    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.buildBundle([
      path.join(app_root, 'cpp', 'fits-file-wasm.c'), ...sources.map(file => path.join(source_root, file)), '-I' + source_root,
      '-O2', '-DHAVE_UNISTD_H', '-DHAVE_FTRUNCATE', '-sUSE_ZLIB=1', '-sALLOW_MEMORY_GROWTH=1',
      '-sMODULARIZE=1', '-sSINGLE_FILE=1', '-sEXPORT_NAME=PRDC_JSLAB_FITS_FILE_FACTORY',
      '-sEXPORTED_FUNCTIONS=["_malloc","_free"]', '-sEXPORTED_RUNTIME_METHODS=["HEAPU8"]', '-o', output
    ], output, 'fits_file', 'emcc', 'EMCC');
    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.copyFile(path.join(lib, 'licenses', 'License.txt'),
      path.join(bundle_root, 'cfitsio-license.txt'));
  }

  /**
   * Writes the generated manifest.
   * @returns {void}
   */
  static writeManifest() {
    var manifest = {
      version: String(package_json.version || ''),
      generated_at: new Date().toISOString(),
      targets: {
        native_module: {
          available: fs.existsSync(path.join(bundle_root, 'native_module.js')),
          entry: 'native_module.js',
          format: 'emscripten-single-file'
        },
        alpha_shape_3d: {
          available: fs.existsSync(path.join(bundle_root, 'alpha_shape_3d.js')),
          entry: 'alpha_shape_3d.js',
          format: 'emscripten-single-file'
        },
        mat_file: {
          available: fs.existsSync(path.join(bundle_root, 'mat_file.js')),
          entry: 'mat_file.js',
          format: 'emscripten-single-file'
        },
        fits_file: {
          available: fs.existsSync(path.join(bundle_root, 'fits_file.js')),
          entry: 'fits_file.js',
          format: 'emscripten-single-file'
        }
      }
    };

    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.ensureDirectory(bundle_root);
    fs.writeFileSync(
      path.join(bundle_root, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );
  }

  /**
   * Main entry point.
   * @returns {void}
   */
  static main() {
    var skip_if_missing = process.argv.includes('--if-available');
    var target = PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.getArgValue('--target');

    if(target && target !== true &&
        target !== 'native_module' &&
        target !== 'alpha_shape_3d' &&
        target !== 'mat_file' &&
        target !== 'fits_file' &&
        target !== 'netcdf_file' &&
        target !== 'all') {
      throw new Error('Unsupported wasm native addon target: ' + target);
    }

    if(!PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.hasEmcc()) {
      if(skip_if_missing) {
        console.log('Skipping native wasm build because emcc is not available.');
        return;
      }
      throw new Error('emcc is not available. Install Emscripten or set EMCC.');
    }

    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.ensureDirectory(build_root);
    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.ensureDirectory(bundle_root);

    if(target === 'netcdf_file') {
      const sdk = PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.getEmsdkRoot();
      const emscripten = process.env.EMSCRIPTEN_ROOT || (sdk && path.join(sdk, 'upstream', 'emscripten'));
      const { buildNetCDFWasm } = require('./build-netcdf-wasm');
      buildNetCDFWasm(app_root, path.join(build_root, 'netcdf'),
        PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.getEmscriptenTool('emcc', 'EMCC'), emscripten);
      return;
    }

    const staging = fs.mkdtempSync(path.join(build_root, 'compile-'));
    try {
      if(!target || target === true || target === 'all' || target === 'native_module') {
        PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.buildNativeModuleWasm(staging);
      }
      if(!target || target === true || target === 'all' || target === 'alpha_shape_3d') {
        PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.buildAlphaShape3DWasm(staging);
      }
      if(!target || target === true || target === 'all' || target === 'mat_file') {
        PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.buildMatFileWasm(staging);
      }
      if(!target || target === true || target === 'all' || target === 'fits_file') {
        PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.buildFitsFileWasm(staging);
      }
      PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.writeManifest();
    } finally {
      if(path.dirname(path.resolve(staging)) === path.resolve(build_root)) {
        fs.rmSync(staging, { recursive: true, force: true });
      }
    }

    console.log('Built native wasm bundles in ' + bundle_root);
  }

  /**
   * Compiles a configured WebAssembly target and copies its successful output.
   * @param {Array<string>} args Compiler arguments.
   * @param {string} output_file Generated bundle path.
   * @param {string} bundle_name Destination bundle name.
   * @param {string} [tool='em++'] Emscripten compiler.
   * @param {string} [variable='EMXX'] Compiler override environment variable.
   * @returns {void}
   */
  static buildBundle(args, output_file, bundle_name, tool = 'em++', variable = 'EMXX') {
    var result = PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.runEmscripten(tool, variable, args);

    if(!result || result.status !== 0) {
      var err_msg = '';
      if(result) {
        err_msg = String(result.stdout || '') + String(result.stderr || '');
        if(result.error && result.error.message) {
          err_msg += '\n' + result.error.message;
        }
      }
      throw new Error('Failed to build ' + bundle_name + ' wasm bundle.\n' + err_msg.trim());
    }

    PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.copyFile(output_file, path.join(bundle_root, bundle_name + '.js'));
  }

}


var fs = require('fs');
var path = require('path');
var cp = require('child_process');

var app_root = path.resolve(__dirname, '..', '..');
var build_root = path.join(app_root, 'build', 'native-wasm');
var bundle_root = path.join(app_root, 'build', 'wasm', 'native');
var package_json = JSON.parse(fs.readFileSync(path.join(app_root, 'package.json'), 'utf8'));


try {
  PRDC_JSLAB_DEV_BUILD_NATIVE_WASM_HELPER.main();
} catch(err) {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
}
