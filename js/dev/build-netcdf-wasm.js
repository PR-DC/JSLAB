/**
 * @file Builds the upstream NetCDF-C WASM binding with the variable filter API exported
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const revision = '5e23000539bae553691c9a4b850b429af3cf9ec3';
const upstream = 'https://raw.githubusercontent.com/EarthyScience/netcdf4-wasm/' + revision;
const downloads = [
  ['zlib-1.3.2.tar.gz', 'https://zlib.net/fossils/zlib-1.3.2.tar.gz', 'bb329a0a2cd0274d05519d61c667c062e06990d72e125ee2dfa8de64f0119d16'],
  ['hdf5-2.2.0.tar.gz', 'https://codeload.github.com/HDFGroup/hdf5/tar.gz/refs/tags/2.2.0', '5b8d75125ae7b4fef55d3b39e8d3dbfd238cdf63b6518afd67fa69ac80f06542'],
  ['zstd-1.5.7.tar.gz', 'https://codeload.github.com/facebook/zstd/tar.gz/refs/tags/v1.5.7', '37d7284556b20954e56e1ca85b80226768902e2edabd3b649e9e72c0c9012ee3'],
  ['c-blosc-1.21.6.tar.gz', 'https://codeload.github.com/Blosc/c-blosc/tar.gz/refs/tags/v1.21.6', '9fcd60301aae28f97f1301b735f966cc19e7c49b6b4321b839b4579a0c156f38'],
  ['netcdf-c-4.10.1.tar.gz', 'https://codeload.github.com/Unidata/netcdf-c/tar.gz/refs/tags/v4.10.1', '33c27231c478c3b35da7c7758fbdd02da1fe407abcb16ddfe195f69d164f930d'],
  ['build-wasm.sh', upstream + '/scripts/build-wasm.sh', '2a69b4bfd67a4740b8b2bd81bb85cdd7ea95211d3c64df12f379a6d429d2d43b'],
  ['pre.js', upstream + '/bindings/pre.js', '59e37c2a523a1e8d154c8030b239e317388d8b1f30eba75c076029f3cff5833a'],
  ['post.js', upstream + '/bindings/post.js', 'e9712f1fa1409d35aed882804bb8b7aa87d35cfa12671741c28deefc7d471147']
];

/**
 * Builds the pinned NetCDF-C and HDF5 libraries and links their WebAssembly bindings.
 */
class PRDC_JSLAB_DEV_NETCDF_WASM_BUILDER {

  /**
   * Executes a build tool and reports its exit status.
   * @param {string} command Build tool executable.
   * @param {string[]} args Tool arguments.
   * @param {Object} options Process environment and working directory.
   * @returns {void}
   */
  static run(command, args, options) {
    const status = spawnSync(command, args, { stdio: 'inherit', windowsHide: true, ...options });
    if(status.error) throw status.error;
    if(status.status !== 0) throw new Error(command + ' exited with status ' + status.status);
  }

  /**
   * Builds the pinned dependency versions used by the installed NetCDF wrapper.
   * @param {string} root JSLAB project directory.
   * @param {string} work Build and download cache directory.
   * @param {Object} emcc Emscripten command and environment.
   * @param {string} emscripten_root Emscripten installation directory.
   * @returns {void}
   */
  static buildNetCDFWasm(root, work, emcc, emscripten_root) {
    if(!emscripten_root) throw new Error('Set EMSDK to the Emscripten SDK root for the NetCDF WASM build.');
    fs.mkdirSync(work, { recursive: true });
    const prefix = path.join(work, 'install');
    const toolchain = path.join(emscripten_root, 'cmake', 'Modules', 'Platform', 'Emscripten.cmake').replace(/\\/g, '/');
    const env = { ...process.env, ...emcc.env, PATH: [emscripten_root, path.dirname(emcc.command), process.env.PATH].join(path.delimiter) };
    const jobs = process.env.CMAKE_BUILD_PARALLEL_LEVEL || '8';
    const build = (source, name, flags) => {
      const target = path.join(work, name + '-build');
      const cmake = process.env.CMAKE || 'cmake';
      PRDC_JSLAB_DEV_NETCDF_WASM_BUILDER.run(cmake, ['-S', path.join(work, source), '-B', target, '-G', 'Ninja',
        '-DCMAKE_TOOLCHAIN_FILE=' + toolchain, '-DCMAKE_INSTALL_PREFIX=' + prefix,
        '-DCMAKE_PREFIX_PATH=' + prefix, '-DCMAKE_FIND_ROOT_PATH=' + prefix, '-DCMAKE_BUILD_TYPE=Release', ...flags], { env });
      PRDC_JSLAB_DEV_NETCDF_WASM_BUILDER.run(cmake, ['--build', target, '--target', 'install', '--parallel', jobs], { env });
    };
    for(const [name, url, digest] of downloads) {
      const target = path.join(work, name);
      const valid = file => fs.existsSync(file) && createHash('sha256').update(fs.readFileSync(file)).digest('hex') === digest;
      if(!valid(target)) {
        const partial = target + '.download';
        try {
          PRDC_JSLAB_DEV_NETCDF_WASM_BUILDER.run('curl', ['--fail', '--silent', '--show-error', '--location', '--retry', '2', '-o', partial, url]);
          if(!valid(partial)) throw new Error('Checksum mismatch for ' + name);
          fs.renameSync(partial, target);
        } finally {
          fs.rmSync(partial, { force: true });
        }
      }
      if(!name.endsWith('.tar.gz') || fs.existsSync(path.join(work, name.slice(0, -7)))) continue;
      const exclude = name.startsWith('zstd-') ? ['--exclude=zstd-1.5.7/tests/cli-tests/bin/*'] : [];
      const staging = fs.mkdtempSync(path.join(work, 'source-'));
      try {
        PRDC_JSLAB_DEV_NETCDF_WASM_BUILDER.run('tar', [...exclude, '-xzf', target, '-C', staging]);
        fs.renameSync(path.join(staging, name.slice(0, -7)), path.join(work, name.slice(0, -7)));
      } finally {
        fs.rmSync(staging, { recursive: true, force: true });
      }
    }
    const zlib = ['-DZLIB_INCLUDE_DIR=' + prefix + '/include', '-DZLIB_LIBRARY=' + prefix + '/lib/libz.a'];
    build('zlib-1.3.2', 'zlib', ['-DZLIB_BUILD_SHARED=OFF', '-DZLIB_BUILD_TESTING=OFF']);
    build('hdf5-2.2.0', 'hdf5', ['-DBUILD_SHARED_LIBS=OFF', '-DBUILD_STATIC_LIBS=ON', '-DHDF5_BUILD_HL_LIB=ON',
      '-DHDF5_ENABLE_PARALLEL=OFF', '-DHDF5_ENABLE_THREADSAFE=OFF', '-DHDF5_BUILD_TOOLS=OFF', '-DHDF5_BUILD_EXAMPLES=OFF',
      '-DBUILD_TESTING=OFF', '-DHDF5_ENABLE_ZLIB_SUPPORT=ON', '-DHDF5_USE_ZLIB_STATIC=ON', '-DHDF5_ENABLE_SZIP_SUPPORT=OFF', ...zlib]);
    build('zstd-1.5.7/build/cmake', 'zstd', ['-DZSTD_BUILD_STATIC=ON', '-DZSTD_BUILD_SHARED=OFF',
      '-DZSTD_BUILD_PROGRAMS=OFF', '-DZSTD_BUILD_TESTS=OFF', '-DZSTD_MULTITHREAD_SUPPORT=OFF', '-DZSTD_LEGACY_SUPPORT=OFF']);
    build('c-blosc-1.21.6', 'blosc', ['-DCMAKE_POLICY_VERSION_MINIMUM=3.5', '-DBUILD_STATIC=ON', '-DBUILD_SHARED=OFF',
      '-DBUILD_TESTS=OFF', '-DBUILD_FUZZERS=OFF', '-DBUILD_BENCHMARKS=OFF', '-DDEACTIVATE_SSE2=ON', '-DDEACTIVATE_AVX2=ON',
      '-DPREFER_EXTERNAL_ZLIB=ON', '-DPREFER_EXTERNAL_ZSTD=ON', '-DZSTD_INCLUDE_DIR=' + prefix + '/include',
      '-DZSTD_LIBRARY=' + prefix + '/lib/libzstd.a', ...zlib]);

    const zlib_target = path.join(work, 'zlib-target.cmake');
    const cmake_prefix = prefix.replace(/\\/g, '/');
    fs.writeFileSync(zlib_target, `if(NOT TARGET ZLIB::ZLIB)
    add_library(ZLIB::ZLIB STATIC IMPORTED GLOBAL)
    set_target_properties(ZLIB::ZLIB PROPERTIES IMPORTED_LOCATION "${cmake_prefix}/lib/libz.a"
      INTERFACE_INCLUDE_DIRECTORIES "${cmake_prefix}/include")
  endif()
  `);
    build('netcdf-c-4.10.1', 'netcdf', ['-DCMAKE_PROJECT_INCLUDE=' + zlib_target,
      '-DBUILD_SHARED_LIBS=OFF', '-DNETCDF_ENABLE_TESTS=OFF', '-DNETCDF_BUILD_UTILITIES=OFF', '-DNETCDF_ENABLE_HDF5=ON',
      '-DHDF5_USE_STATIC_LIBRARIES=ON', '-DHDF5_DIR=' + prefix + '/lib/cmake/hdf5',
      '-DNETCDF_ENABLE_DAP=OFF', '-DNETCDF_ENABLE_BYTERANGE=OFF', '-DNETCDF_ENABLE_NCZARR=ON', '-DNETCDF_ENABLE_MMAP=OFF',
      '-DHAVE_SYS_XATTR_H=OFF', '-DGETFATTR=GETFATTR-NOTFOUND', '-DBlosc_ROOT=' + prefix, '-DZstd_ROOT=' + prefix, ...zlib]);

    PRDC_JSLAB_DEV_NETCDF_WASM_BUILDER.linkNetCDFWasm(root, work, { ...emcc, env });
  }

  /**
   * Links the pinned NetCDF bindings and registers the supported read filters.
   * @param {string} root JSLAB project directory.
   * @param {string} work Directory of compiled dependencies and wrapper sources.
   * @param {Object} emcc Emscripten command and environment.
   * @returns {void}
   */
  static linkNetCDFWasm(root, work, emcc) {
    const prefix = path.join(work, 'install');
    const netcdf = path.join(work, 'netcdf-c-4.10.1');
    const netcdf_build = path.join(work, 'netcdf-build');
    const compile = args => PRDC_JSLAB_DEV_NETCDF_WASM_BUILDER.run(emcc.command, [...emcc.args_prefix, ...args], { env: emcc.env, cwd: work });
    const plugin_folder = path.join(netcdf, 'plugins');
    const filter_flags = ['-O2', '-DHAVE_CONFIG_H', '-I' + netcdf_build, '-I' + path.join(netcdf_build, 'include'),
      '-I' + path.join(netcdf, 'include'), '-I' + plugin_folder, '-I' + path.join(prefix, 'include')];
    const objects = [];
    for(const filter of ['blosc', 'zstd', 'bzip2']) {
      const object = path.join(work, 'H5Z' + filter + '.o');
      compile([...filter_flags, '-DH5PLget_plugin_type=' + filter + '_plugin_type', '-DH5PLget_plugin_info=' + filter + '_plugin_info',
        '-c', path.join(plugin_folder, 'H5Z' + filter + '.c'), '-o', object]);
      objects.push(object);
    }
    for(const file of ['blocksort', 'bzlib', 'compress', 'crctable', 'decompress', 'huffman', 'randtable']) {
      const object = path.join(work, file + '.o');
      compile([...filter_flags, '-c', path.join(plugin_folder, file + '.c'), '-o', object]);
      objects.push(object);
    }
    const wrapper = path.join(work, 'netcdf_wrapper.c');
    const script = fs.readFileSync(path.join(work, 'build-wasm.sh'), 'utf8');
    const source = /cat > netcdf_wrapper\.c << 'EOF'\r?\n([\s\S]*?)\r?\nEOF/.exec(script)?.[1];
    if(!source) throw new Error('The pinned upstream script did not contain the NetCDF wrapper.');
    fs.writeFileSync(wrapper, source);
    const factory = 'netcdf4-wasm.mjs', binary = 'netcdf4-wasm.wasm';
    const methods = ['ccall', 'cwrap', 'getValue', 'setValue', 'UTF8ToString', 'stringToUTF8', 'lengthBytesUTF8',
      'FS', 'WORKERFS', 'HEAP8', 'HEAP16', 'HEAP32', 'HEAPF32', 'HEAPF64', 'HEAP64', 'HEAPU8', 'HEAPU16', 'HEAPU32', 'HEAPU64'];
    const mat_links = path.join(root, 'cpp', 'mat-file-wasm.c');
    compile([wrapper, mat_links, ...objects, '-DJSL_MAT73_HDF5', '-I' + path.join(prefix, 'include'), '-L' + path.join(prefix, 'lib'),
      '-lnetcdf', '-lhdf5_hl', '-lhdf5', '-lblosc', '-lzstd', '-lz', '-lworkerfs.js', '-O2', '-sMODULARIZE=1', '-sEXPORT_ES6=1',
      '-sENVIRONMENT=web,worker', '-sEXPORT_NAME=NetCDF4Module', '-sFORCE_FILESYSTEM=1', '-sALLOW_MEMORY_GROWTH=1',
      '-sEXPORTED_RUNTIME_METHODS=' + JSON.stringify(methods), '-sEXPORTED_FUNCTIONS=["_malloc","_free","_nc_def_var_deflate"]',
      '--pre-js', path.join(work, 'pre.js'), '--post-js', path.join(work, 'post.js'), '-o', path.join(work, factory)]);

    const output = path.join(root, 'build', 'wasm', 'netcdf');
    const license_files = [path.join(root, 'node_modules', '@earthyscience', 'netcdf4-wasm', 'LICENSE'),
      ...['zlib-1.3.2/LICENSE', 'hdf5-2.2.0/LICENSE', 'zstd-1.5.7/LICENSE', 'c-blosc-1.21.6/LICENSE.txt',
        'netcdf-c-4.10.1/COPYRIGHT', 'netcdf-c-4.10.1/plugins/BZIP2_LICENSE']
        .map(file => path.join(work, file))];
    const lz4 = fs.readFileSync(path.join(work, 'c-blosc-1.21.6', 'internal-complibs', 'lz4-1.9.4', 'lz4.c'), 'utf8');
    const lz4_license = lz4.slice(0, lz4.indexOf('*/') + 2);
    const licenses = license_files.map(file => fs.readFileSync(file, 'utf8')).concat(lz4_license).join('\n\n');
    fs.mkdirSync(output, { recursive: true });
    for(const file of [factory, binary]) fs.copyFileSync(path.join(work, file), path.join(output, file));
    fs.writeFileSync(path.join(output, 'LICENSES.txt'), licenses);
    console.log('Built NetCDF-C WASM with compression in ' + output);
  }
}


exports.buildNetCDFWasm = PRDC_JSLAB_DEV_NETCDF_WASM_BUILDER.buildNetCDFWasm;
exports.linkNetCDFWasm = PRDC_JSLAB_DEV_NETCDF_WASM_BUILDER.linkNetCDFWasm;
