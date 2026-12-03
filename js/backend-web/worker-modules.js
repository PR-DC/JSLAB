/**
 * @file CommonJS source modules for the isolated web debugger workspace
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { instrumentWebDebug } = require("./debug-instrument");

/**
 * Loads workspace modules with source maps and the same automatic checkpoints.
 */
class PRDC_JSLAB_WEB_WORKER_MODULES {

  /**
   * Initializes the web worker modules instance.
   * @param {Object} jsl Runtime.
   * @param {Map} files Virtual workspace sources.
   */
  constructor(jsl, files) {
    this.jsl = jsl;
    this.files = files;
    this.cache = new Map();
    this.latest_sources = new Map();
    this.sequence = 0;
  }

  /**
   * Returns the number of workspace modules in the worker cache.
   * @returns {number} Number of cached modules.
   */
  get size() {
    return this.cache.size;
  }

  /**
   * Handles require.
   * @param {string} request Module path.
   * @param {string} [parent] Parent directory or the calling script's directory.
   * @returns {*}
   */
  require(request, parent) {
    const env = this.jsl.inter.env;
    if(!parent) {
      const script = this.jsl.current_script;
      parent = typeof script === 'string' && env.pathIsAbsolute(script) ? env.pathDirName(script) : this.jsl.current_path;
    }
    const path = this.resolve(request, parent);
    if(this.cache.has(path)) {
      return this.cache.get(path).exports;
    }
    const module = { exports: {}, filename: path, loaded: false };
    this.cache.set(path, module);
    try {
      const content = this.files.get(path);
      const code = typeof content === 'string' ? content : new TextDecoder().decode(content);
      if(path.endsWith('.json')) {
        module.exports = JSON.parse(code);
      } else {
        let ast;
        try {
          ast = env.recast.parse(code, { sourceFileName: path, parser: {
            parse: source => env.babel_parser.parse(source, { sourceType: 'script', allowReturnOutsideFunction: true, tokens: true })
          } });
        } catch(error) {
          throw Object.assign(new SyntaxError(error.message), { jslab_location: {
            path, line: error.loc?.line || 1, column: (error.loc?.column || 0) + 1
          } });
        }
        instrumentWebDebug(ast, env.recast, this.jsl.internal_jsl_identifier, path);
        this.jsl.inter.eval.source_errors.instrument(ast, env.recast, this.jsl.internal_jsl_identifier, path);
        const printed = env.recast.print(ast, { sourceMapName: path + '.map' });
        let source = this.latest_sources.get(path);
        if(!source || source.code !== code) {
          source = { code, url: 'jslab://modules/' + (++this.sequence) + '.js' };
          const map = Object.assign({}, printed.map, { mappings: ';' + printed.map.mappings });
          // Functions still held from an earlier version keep their original mapping.
          this.jsl.inter.eval.debug_sources.set(source.url, { path, map });
          this.latest_sources.set(path, source);
        }
        const wrapper = this.jsl._eval('(function(eval) { return function(module, exports, require, __filename, __dirname) {\n' + printed.code +
          '\n}; })(' + this.jsl.internal_jsl_identifier + '._eval)\n//# sourceURL=' + source.url);
        const dirname = env.pathDirName(path);
        wrapper.call(module.exports, module, module.exports, request => this.require(request, dirname), path, dirname);
      }
      module.loaded = true;
      this.jsl.onStatsChange();
      return module.exports;
    } catch(error) {
      this.cache.delete(path);
      throw error;
    }
  }

  /**
   * Finds a workspace module using script-relative paths and the shared search paths.
   * @param {string} request Module path.
   * @param {string} parent Calling directory.
   * @returns {string} Resolved workspace path.
   */
  resolve(request, parent) {
    const env = this.jsl.inter.env;
    const candidate = env.pathNormalize(env.pathIsAbsolute(request) ? request : env.pathJoin(parent, request));
    const direct = [candidate, candidate + '.js', candidate + '/index.js'].find(file => this.files.has(file));
    if(direct) return direct;
    const resolved = this.jsl.pathResolve(request);
    if(this.files.has(resolved)) return resolved;
    throw Error('Module not found in worker workspace: ' + candidate);
  }

  /**
   * Evicts a workspace module so a subsequent require reloads it.
   * @param {string} request Module path.
   * @returns {void}
   */
  unrequire(request) {
    const env = this.jsl.inter.env;
    const script = this.jsl.current_script;
    const parent = typeof script === 'string' && env.pathIsAbsolute(script) ? env.pathDirName(script) : this.jsl.current_path;
    if(this.cache.delete(this.resolve(request, parent))) this.jsl.onStatsChange();
  }

  /**
   * Applies host files and removes entries missing from a complete workspace snapshot.
   * @param {Object} incoming File contents keyed by path.
   * @param {boolean} [complete_workspace=false] Whether the incoming files cover all workspace paths.
   * @returns {void}
   */
  updateFiles(incoming, complete_workspace = false) {
    let changed = false;
    if(complete_workspace) {
      for(const path of this.files.keys()) {
        if(path.startsWith('/workspace/') && !Object.hasOwn(incoming, path)) {
          this.files.delete(path);
          changed = true;
        }
      }
    }
    for(const [path, content] of Object.entries(incoming)) {
      const previous = this.files.get(path);
      if(previous === content) continue;
      this.files.set(path, content);
      if(!changed && this.cache.size && !this._sameFileBytes(previous, content)) changed = true;
    }
    if(changed) this.clear();
  }

  /**
   * Compares binary files that were copied into separate worker snapshots.
   * @param {*} previous File data already in the worker.
   * @param {*} current File data from the host.
   * @returns {boolean} Whether both files contain the same bytes.
   */
  _sameFileBytes(previous, current) {
    if(!(previous instanceof Uint8Array) || !(current instanceof Uint8Array) ||
        previous.length !== current.length) return false;
    for(let index = 0; index < current.length; index++) {
      if(previous[index] !== current[index]) return false;
    }
    return true;
  }

  /**
   * Evicts a deleted path and any children from the worker's file snapshot.
   * @param {string} path Exact workspace path removed by the host.
   * @param {boolean} recursive Whether to evict all cached descendants.
   * @returns {void}
   */
  removeFiles(path, recursive) {
    let changed = this.files.delete(path);
    if(recursive) {
      const prefix = path + '/';
      for(const file of this.files.keys()) {
        if(file.startsWith(prefix)) {
          this.files.delete(file);
          changed = true;
        }
      }
    }
    if(changed) this.clear();
  }

  /**
   * Invalidates cached modules when the source snapshot changes.
   * @returns {void}
   */
  clear() {
    if(!this.cache.size) return;
    this.cache.clear();
    this.jsl.onStatsChange();
  }
}
exports.PRDC_JSLAB_WEB_WORKER_MODULES = PRDC_JSLAB_WEB_WORKER_MODULES;
