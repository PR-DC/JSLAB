/**
 * @file JSLAB scientific runtime with an injected host environment
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');
const { PRDC_JSLAB_EVAL } = require('./jslab-eval');
const { PRDC_JSLAB_OVERRIDE } = require('./jslab-override');
const { CORE_INTERNAL_MODULE_NAMES } = require('./jslab-internal-protected-modules');

/**
 * Class for JSLAB library.
 */
class PRDC_JSLAB_LIB {

  /**
   * Constructs the JSLAB library environment, initializing submodules and setting up the execution context.
   * @param {string} app_path_in - Absolute application root path.
   * @param {boolean} [packed_in=false] Whether the app is running in packed mode.
   * @param {Function} Environment Host-supplied environment constructor.
   */
  constructor(app_path_in, packed_in = false, Environment) {
    var obj = this;
    this.ready = false;
    this.config = global.config;
    this.lang = global.language;
    this.language = this.lang;
    this.app_path = app_path_in;
    this.packed = packed_in;

    // Library built in properties
    this.previous_workspace = {};
    this.previous_properties = [];

    this.no_stats = false;
    this.saved_paths = [];
    this.last_script_path;
    this.last_script_lines;
    this.last_script_silent;
    this.pending_top_level_script_finish = false;

    this.current_script;
    this.class_registry = {};

    this.required_modules = [];
    this.started_timeouts = new Set();
    this.started_intervals = new Set();
    this.started_animation_frames = new Set();
    this.started_idle_callbacks = new Set();
    this.started_immediates = new Set();
    this.cleanup_registry = [];
    this.started_promises = {};
    this._promise_finalizer = new FinalizationRegistry(id => this.clearPromise(id));
    this.promises_number = 0;
    this.last_promise_id = 0;

    this.execution = new PRDC_JSLAB_EXECUTION(this);
    this.env = new Environment(this);
    this.context = this.env.context;
    // Publish the runtime once, before submodules and workspace snapshots are created.
    this.context.jsl = this;
    this.internal_jsl_identifier = '__jsl_internal__';
    try {
      Object.defineProperty(this.context, this.internal_jsl_identifier, {
        value: this,
        writable: false,
        configurable: false,
        enumerable: false
      });
    } catch{
      this.context[this.internal_jsl_identifier] = this;
    }
    this.context._ = Symbol('_');
    this.eval = new PRDC_JSLAB_EVAL(this);
    this.inter = this._createStartupInter();

    this.debug = this.env.debug;
    this.includes_path = this.env.getDefaultPath('includes');

    if(this.config.PLOTTER == 'plotly') {
      var { PRDC_JSLAB_PLOTTER } = require('./jslab-plotter-plotly');
    } else if(this.config.PLOTTER == 'echarts') {
      var { PRDC_JSLAB_PLOTTER } = require('./jslab-plotter-echarts');
    }
    this.plotter = new PRDC_JSLAB_PLOTTER(this);

    this.override = new PRDC_JSLAB_OVERRIDE(this);
    // The formatter is registered by the override loader, so depth metadata
    // cannot be attached before submodules have finished initializing.
    this.setDepthSafeStringify(this.context, 1);
    this._createInternalReferences();

    this.ready = true;
  }

  /**
   * Returns localized text without placeholder formatting for sandbox use.
   * @param {number} id Language string id.
   * @returns {string}
   */
  currentString(id) {
    return this.lang.currentString(id);
  }

  /**
   * Returns localized text formatted with placeholders for sandbox use.
   * @param {number} id Language string id.
   * @param {Object} [values={}] Placeholder values.
   * @returns {string}
   */
  formatLang(id, values) {
    if(typeof values === 'undefined') {
      return this.lang.currentString(id);
    }
    return this.lang.formatLang(id, values);
  }

  /**
   * Creates a temporary inter proxy used while submodules are constructing.
   * It resolves properties from the live JSL instance until the final
   * immutable inter snapshot is created.
   * @returns {Proxy}
   */
  _createStartupInter() {
    const obj = this;
    return new Proxy(Object.create(null), {
      get(_target, prop) {
        return obj[prop];
      },
      has(_target, prop) {
        return prop in obj;
      },
      ownKeys() {
        return Reflect.ownKeys(obj);
      },
      getOwnPropertyDescriptor(_target, prop) {
        if(!(prop in obj)) {
          return undefined;
        }
        return {
          configurable: true,
          enumerable: false,
          writable: false,
          value: obj[prop]
        };
      },
      set() {
        return false;
      }
    });
  }

  /**
   * Snapshots initial sandbox globals for stable internal usage.
   * Internal modules should use `this.jsl.inter.*` to avoid user overrides.
   * @returns {void}
   */
  _createInternalReferences() {
    const inter = Object.create(null);
    this._initial_function_descriptors = new Map();
    const raw_module_names = new Set(['figures']);
    const snapshot_names = Array.isArray(this.initial_workspace)
      ? this.initial_workspace
      : Object.getOwnPropertyNames(this.context);

    for(const name of snapshot_names) {
      if(name === this.internal_jsl_identifier) {
        continue;
      }
      let descriptor;
      try {
        descriptor = Object.getOwnPropertyDescriptor(this.context, name);
      } catch{
        continue;
      }
      if(!descriptor) {
        continue;
      }
      // Avoid triggering accessor getters (e.g. command aliases like clc/cmd_help)
      // while building the internal snapshot.
      if(descriptor.get || descriptor.set) {
        continue;
      }
      if(typeof descriptor.value === 'function') {
        this._initial_function_descriptors.set(name, descriptor);
      }
      inter[name] = descriptor.value;
    }

    // Keep core references on inter so sandbox internals can avoid mutable jsl slots.
    inter.config = this.config;
    inter.lang = this.lang;
    inter.language = this.lang;
    inter.app_path = this.app_path;
    inter.packed = this.packed;

    const internal_module_names = this._getInternalModuleNames();
    for(const module_name of internal_module_names) {
      if(module_name === 'inter') {
        continue;
      }
      try {
        const module_ref = this[module_name];
        if(module_ref !== undefined && module_ref !== null &&
            (typeof module_ref === 'object' || typeof module_ref === 'function')) {
          if(raw_module_names.has(module_name)) {
            inter[module_name] = module_ref;
          } else {
            inter[module_name] = this._createInternalModuleView(module_ref);
          }
        } else if(module_ref !== undefined) {
          inter[module_name] = module_ref;
        }
      } catch{
        // Ignore inaccessible references.
      }
    }

    Object.freeze(inter);
    try {
      Object.defineProperty(this, 'inter', {
        value: inter,
        writable: false,
        configurable: false,
        enumerable: false
      });
    } catch{
      this.inter = inter;
    }

    this._lockInternalSlots([
      ...internal_module_names,
      'config',
      'lang',
      'language',
      'app_path',
      'packed',
      'context',
      'inter',
      'internal_jsl_identifier'
    ]);
  }

  /**
   * Returns JSL slot names that should be protected for internal use.
   * @returns {Array<string>}
   */
  _getInternalModuleNames() {
    const names = new Set(CORE_INTERNAL_MODULE_NAMES);

    if(this.config && this.config.SUBMODULES) {
      const builtin = Array.isArray(this.config.SUBMODULES.builtin)
        ? this.config.SUBMODULES.builtin
        : [];
      const lib = Array.isArray(this.config.SUBMODULES.lib)
        ? this.config.SUBMODULES.lib
        : [];
      for(const module_data of builtin.concat(lib)) {
        if(module_data && typeof module_data.name === 'string' && module_data.name.length) {
          names.add(module_data.name);
        }
      }
    }

    return [...names];
  }

  /**
   * Creates a proxy view that snapshots function members and binds them to original receivers.
   * Non-function members are forwarded, preserving mutable runtime state where needed.
   * @param {Object|Function} target - Internal target object.
   * @returns {Proxy}
   */
  _createInternalModuleView(target) {
    const proxy_cache = new WeakMap();
    // Binding with Function.bind drops static members on library constructors.
    // An apply trap preserves their properties, prototype and construction.
    const bindFunction = (func, receiver) => new Proxy(func, {
      apply(target_func, this_arg, args) {
        return Reflect.apply(target_func, receiver, args);
      }
    });

    const createView = (module_target) => {
      if(module_target === null ||
          (typeof module_target !== 'object' && typeof module_target !== 'function')) {
        return module_target;
      }

      if(proxy_cache.has(module_target)) {
        return proxy_cache.get(module_target);
      }

      // Some host/native objects expose non-configurable, non-writable
      // function-valued own properties. Wrapping them in a proxy can break
      // required invocation semantics ("Illegal invocation").
      // Keep such objects unwrapped.
      let own_descriptors;
      try {
        own_descriptors = Object.getOwnPropertyDescriptors(module_target);
      } catch{
        proxy_cache.set(module_target, module_target);
        return module_target;
      }
      for(const key of Reflect.ownKeys(own_descriptors)) {
        const descriptor = own_descriptors[key];
        if(!descriptor || descriptor.configurable !== false) {
          continue;
        }
        if(Object.prototype.hasOwnProperty.call(descriptor, 'value') &&
            descriptor.writable === false &&
            typeof descriptor.value === 'function') {
          proxy_cache.set(module_target, module_target);
          return module_target;
        }
      }

      const bound_methods = new Map();
      const snapshotFunctions = (source, receiver) => {
        if(!source) {
          return;
        }
        for(const key of Reflect.ownKeys(source)) {
          if(key === 'constructor' || bound_methods.has(key)) {
            continue;
          }
          let descriptor;
          try {
            descriptor = Object.getOwnPropertyDescriptor(source, key);
          } catch{
            continue;
          }
          if(descriptor && typeof descriptor.value === 'function') {
            bound_methods.set(key, bindFunction(descriptor.value, receiver));
          }
        }
      };

      snapshotFunctions(module_target, module_target);
      let proto = Object.getPrototypeOf(module_target);
      while(proto && proto !== Object.prototype && proto !== Function.prototype) {
        snapshotFunctions(proto, module_target);
        proto = Object.getPrototypeOf(proto);
      }

      const module_view = new Proxy(module_target, {
        get(target_obj, prop) {
          // Respect proxy invariants for non-configurable own properties.
          // For non-writable data properties the exact value must be returned.
          // For accessor properties without getter, undefined must be returned.
          let own_descriptor;
          try {
            own_descriptor = Reflect.getOwnPropertyDescriptor(target_obj, prop);
          } catch{
            own_descriptor = undefined;
          }
          if(own_descriptor && own_descriptor.configurable === false) {
            if(Object.prototype.hasOwnProperty.call(own_descriptor, 'value') &&
                own_descriptor.writable === false) {
              return own_descriptor.value;
            }
            // Only accessor descriptors without a getter must resolve to undefined.
            // For writable data descriptors (e.g. window globals created via `var`),
            // continue with normal property access.
            if(!Object.prototype.hasOwnProperty.call(own_descriptor, 'value') &&
                typeof own_descriptor.get === 'undefined') {
              return undefined;
            }
          }

          if(bound_methods.has(prop)) {
            return bound_methods.get(prop);
          }
          let value;
          try {
            value = Reflect.get(target_obj, prop, target_obj);
          } catch{
            return undefined;
          }
          if(typeof value === 'function') {
            const bound_value = bindFunction(value, target_obj);
            bound_methods.set(prop, bound_value);
            return bound_value;
          }
          if(value !== null && (typeof value === 'object' || typeof value === 'function')) {
            return createView(value);
          }
          return value;
        },
        set(target_obj, prop, value) {
          try {
            return Reflect.set(target_obj, prop, value, target_obj);
          } catch{
            return false;
          }
        },
        has(target_obj, prop) {
          return Reflect.has(target_obj, prop);
        },
        ownKeys(target_obj) {
          return Reflect.ownKeys(target_obj);
        },
        getOwnPropertyDescriptor(target_obj, prop) {
          return Reflect.getOwnPropertyDescriptor(target_obj, prop);
        },
        defineProperty(target_obj, prop, descriptor) {
          try {
            return Reflect.defineProperty(target_obj, prop, descriptor);
          } catch{
            return false;
          }
        },
        deleteProperty(target_obj, prop) {
          try {
            return Reflect.deleteProperty(target_obj, prop);
          } catch{
            return false;
          }
        },
        getPrototypeOf(target_obj) {
          return Reflect.getPrototypeOf(target_obj);
        }
      });

      proxy_cache.set(module_target, module_view);
      return module_view;
    };

    return createView(target);
  }

  /**
   * Prevents reassignment of selected internal slots on the JSL object.
   * @param {Array<string>} names - Slot names to lock.
   * @returns {void}
   */
  _lockInternalSlots(names) {
    for(const name of names) {
      if(!Object.prototype.hasOwnProperty.call(this, name)) {
        continue;
      }
      let descriptor;
      try {
        descriptor = Object.getOwnPropertyDescriptor(this, name);
      } catch{
        continue;
      }
      if(!descriptor || descriptor.get || descriptor.set ||
          descriptor.writable === false && descriptor.configurable === false) {
        continue;
      }
      try {
        Object.defineProperty(this, name, {
          value: this[name],
          writable: false,
          configurable: false,
          enumerable: descriptor.enumerable
        });
      } catch{
        // Ignore slots that cannot be redefined in this environment.
      }
    }
  }

  /**
   * Invoked at the beginning of a code evaluation to set up necessary flags and state.
   * @returns {*}
   */
  onEvaluating() {
    this.inter.env._reported_error = null;
    const token = this.inter.execution.begin();
    this.env.codeEvaluating(token.id);
    this.ignore_output = false;
    this.no_ans = false;
    this.no_stats = false;
    this.pending_top_level_script_finish = false;
    this.env.setStatus('busy', this.lang.string(88));
    return token;
  }

  /**
   * Invoked after code evaluation to finalize the state and update the environment accordingly.
   * @returns {void}
   */
  onEvaluated() {
    var top_level_script_finished = this.pending_top_level_script_finish === true;
    this.pending_top_level_script_finish = false;
    this._cancelActivityWorkspaceRefresh();
    this.env.setWorkspace();
    this.env.codeEvaluated({ top_level_script_finished: top_level_script_finished,
      execution_id: this.inter.execution.current?.id });
    this.env.setStatus('ready', this.lang.string(87));
  }

  /**
   * Triggers when there are changes in the stats, such as the number of promises or timeouts, and updates the environment state.
   * @returns {void}
   */
  onStatsChange() {
    if(this.no_stats) {
      return;
    }
    if(this.ready) {
      this._scheduleActivityWorkspaceRefresh();
    }
    if(this._stats_update_pending) {
      return;
    }
    const publish = () => {
      this._stats_update_pending = false;
      if(this.no_stats) {
        return;
      }
      const stats = {
        'required_modules': this.inter.execution?.module_cache?.size ?? this.required_modules.length,
        'promises': this.promises_number,
        'timeouts': this.started_timeouts.size,
        'immediates': this.started_immediates.size,
        'intervals': this.started_intervals.size,
        'animation_frames': this.started_animation_frames.size,
        'idle_callbacks': this.started_idle_callbacks.size
      };
      const previous = this._last_activity_stats;
      if(this.ready && previous && Object.keys(stats).every(key => stats[key] === previous[key])) return;
      this.env.setStats(stats);
      if(this.ready) this._last_activity_stats = stats;
    };
    if(!this.ready) {
      this.env.setWorkspace();
      publish();
      return;
    }
    // Resource activity can change many times between workspace UI updates.
    this._stats_update_pending = true;
    this._setTimeout(publish, 100);
  }

  /**
   * Samples workspace changes made by background callbacks at a lower rate
   * than resource counters. Evaluations publish their workspace immediately.
   * @returns {void}
   */
  _scheduleActivityWorkspaceRefresh() {
    const generation = this.inter.execution?.generation;
    const pending = this._activity_workspace_refresh_pending;
    if(pending && pending.generation === generation) return;
    this._cancelActivityWorkspaceRefresh();
    const refresh = this._activity_workspace_refresh_pending = { generation };
    refresh.timer = this._setTimeout(() => {
      if(this._activity_workspace_refresh_pending !== refresh) return;
      this._activity_workspace_refresh_pending = undefined;
      if(!this.no_stats && generation === this.inter.execution?.generation) {
        this.env.setWorkspace();
      }
    }, 500);
  }

  /**
   * Retires a queued background snapshot before publishing newer workspace data.
   * @returns {void}
   */
  _cancelActivityWorkspaceRefresh() {
    const pending = this._activity_workspace_refresh_pending;
    this._activity_workspace_refresh_pending = undefined;
    if(pending?.timer !== undefined) this._clearTimeout(pending.timer);
  }

  /**
   * Clears the current workspace, stopping any ongoing operations and removing any dynamic properties.
   * @returns {void}
   */
  clear() {
    this.inter.execution.clearWorkspaceResources();
    this.onStatsChange();

    for(const property of this.getWorkspaceProperties()) {
      const original = this._initial_function_descriptors?.get(property);
      if(original) {
        Reflect.defineProperty(this.context, property, original);
      } else {
        Reflect.deleteProperty(this.context, property);
      }
    }
    this.previous_properties = [];
    this.previous_workspace = {};
    this.no_ans = true;
    this.ignore_output = true;
  }

  /**
   * Sets the current path in the environment, adjusting how file paths are resolved.
   * @param {String} new_path The new path to set as the current working directory.
   * @returns {void}
   */
  setPath(new_path) {
    this.current_path = this.env.addPathSep(new_path);
  }

  /**
   * Retrieves user globals, including values that replace initial functions.
   * Compares descriptors without invoking getters.
   * @returns {Array} User variable and shadowed function names.
   */
  getWorkspaceProperties() {
    const initial_names = this._initial_workspace_names;
    // Timer registration can refresh the workspace before startup records
    // the initial globals. There are no user variables to publish yet.
    if(!initial_names) {
      return [];
    }
    const preserve = this.inter.env._preserveContextGlobal;
    const originals = this._initial_function_descriptors;
    const workspace = [];
    for(const name of Object.getOwnPropertyNames(this.context)) {
      if(initial_names.has(name)) {
        const original = originals?.get(name);
        if(!original) continue;
        const current = Object.getOwnPropertyDescriptor(this.context, name);
        if(!current || (Object.hasOwn(current, 'value') && current.value === original.value)) continue;
      }
      if(!preserve?.(name)) workspace.push(name);
    }
    return workspace;
  }

  /**
   * Constructs a detailed view of the current workspace, including the types and names of properties.
   * @returns {Array} An array of arrays, each containing the name, type, and constructor name (if applicable) of each property.
   */
  getWorkspace() {
    var current_prop_list = this.getWorkspaceProperties();
    var workspace = [];
    const isProxy = this.inter?.env?._isWorkspaceProxy;
    const constructor_names = new Map();

    for(var i = 0, l = current_prop_list.length; i < l; ++i) {
      var prop_name = current_prop_list[i];
      try {
        const descriptor = Object.getOwnPropertyDescriptor(this.context, prop_name);
        if(!descriptor) {
          continue;
        }
        if(!Object.hasOwn(descriptor, 'value')) {
          workspace.push([prop_name, 'accessor', '/']);
          continue;
        }
        const value = descriptor.value;
        if(isProxy?.(value)) {
          workspace.push([prop_name, typeof value, 'Proxy']);
          continue;
        }
        const prototype = value != null ? Object.getPrototypeOf(value) : null;
        let label = constructor_names.get(prototype);
        if(label === undefined) {
          const constructor = prototype && !isProxy?.(prototype) && Object.getOwnPropertyDescriptor(prototype, 'constructor');
          const name = typeof constructor?.value === 'function' &&
            !isProxy?.(constructor.value) &&
            Object.getOwnPropertyDescriptor(constructor.value, 'name')?.value;
          label = typeof name === 'string' ? name : '/';
          constructor_names.set(prototype, label);
        }
        workspace.push([prop_name, typeof value, label]);
      } catch(error) {
        workspace.push([prop_name, 'unavailable', '/']);
      }
    }

    return workspace;
  }

  /**
   * Sends workspace metadata only when it differs from the last published rows.
   * @param {Array<Array<string>>} rows Workspace metadata in display order.
   * @param {Function} publish Delivers rows to the workspace display.
   * @returns {void}
   */
  _publishWorkspaceSnapshot(rows, publish) {
    const previous = this._published_workspace;
    if(previous?.length === rows.length && previous.every((row, index) => {
      const next = rows[index];
      return row.length === next.length && row.every((value, column) => Object.is(value, next[column]));
    })) return;
    publish(rows);
    this._published_workspace = rows;
  }

  /**
   * Generates the initialization script for the worker environment.
   * @returns {string} - The worker initialization script as a string.
   */
  getWorkerInit() {
    return this.env._getWorkerInit();
  }

  /**
   * Resolves the absolute path for a file, searching through predefined directories and optionally using module context.
   * @param {string} file_path - The file path to resolve.
   * @param {object} [this_module] - Optional module context for resolution.
   * @returns {string|boolean} - The resolved path, or `false` if not found.
   */
  pathResolve(file_path, this_module) {
    if(typeof file_path == 'string') {
      if(!this.env.pathIsAbsolute(file_path)) {
        const checked = new Set();
        if(this_module) {
          var module_base_path;
          if(typeof this_module.path == 'string' && this_module.path.length) {
            module_base_path = this_module.path;
          } else if(typeof this_module.filename == 'string' &&
              this_module.filename.length) {
            module_base_path = this.env.pathDirName(this_module.filename);
          }
          if(typeof module_base_path == 'string' && module_base_path.length) {
            var module_path_temp = this.env.pathJoin(module_base_path, file_path);
            checked.add(module_path_temp);
            if(this.env.checkFile(module_path_temp)) {
              return module_path_temp;
            }
          }
        }

        const file_paths = [];
        const directories = [this.current_path, this.includes_path].concat(Array.isArray(this.saved_paths) ? this.saved_paths : []);
        for(const directory of directories) {
          if(typeof directory !== 'string' || !directory.length) continue;
          const candidate = this.env.pathJoin(directory, file_path);
          if(checked.has(candidate)) continue;
          checked.add(candidate);
          if(this.env.checkFile(candidate)) file_paths.push(candidate);
        }
        if(file_paths.length > 2) {
          var N = file_paths.length;
          var str = '@pathResolve: ' + this.lang.string(106) + ' ' + file_paths[0] + ' ' + this.lang.string(107) + ': [\n';
          for(var i = 1; i < N - 1; i++) {
            str += '  ' + file_paths[i] + ',\n';
          }
          str += '  ' + file_paths[N - 1] + '\n]';
          this.env.disp(str);
        } else if(file_paths.length > 1) {
          this.env.disp('@pathResolve: ' + this.lang.string(106) + ' ' + file_paths[0] + ' ' + this.lang.string(108) + ': [\n  ' + file_paths[1] + '\n]');
        } else if(file_paths.length == 0) {
          try {
            if(this_module) {
              return this.override._Module._resolveFilename(file_path, this_module, false);
            } else {
              return require.resolve(file_path);
            }
          } catch(err) {
            this._console.log(err);
            this.env.error('@pathResolve: ' + this.lang.string(109) + ' ' + file_path + ' ' + this.lang.string(110) + '.');
            return false;
          }
        }
        file_path = file_paths[0];
      }
    } else {
      this.env.error('@pathResolve: ' + this.lang.string(111) + '.');
      return false;
    }
    return file_path;
  }

  /**
   * Loads a WebAssembly module via the configured environment.
   * @param {string} module_path - Path to the `.wasm` module.
   * @param {Object} [import_object] - Optional import object to provide to the module.
   * @returns {WebAssembly.Instance|boolean}
   */
  requireWasm(module_path, import_object) {
    return this.env.requireWasm(module_path, import_object);
  }

  /**
   * Disables workspace stats tracking
   * @returns {void}
   */
  disableWorkspaceStats() {
    this.no_stats = true;
  }

  /**
   * Enables workspace stats tracking
   * @returns {void}
   */
  enableWorkspaceStats() {
    this.no_stats = false;
    this.onStatsChange();
  }

  /**
   * Sets the paths saved in the environment for easier access to files and modules.
   * @param {Array} data An array of paths to be saved for future use.
   * @returns {void}
   */
  setSavedPaths(data) {
    this.saved_paths = data;
  }

  /**
   * Registers a class definition and its source location for later restoration.
   * @param {string} class_name - The class name.
   * @param {Function} class_ref - The class constructor reference.
   * @param {string} [class_path=this.current_script] - Source script path.
   * @returns {boolean}
   */
  registerClassDefinition(class_name, class_ref, class_path = this.current_script) {
    if(typeof class_name !== 'string' || !class_name.length) {
      return false;
    }
    if(typeof class_ref !== 'function') {
      return false;
    }

    // Keep class reachable from sandbox global scope.
    try {
      this.context[class_name] = class_ref;
    } catch{}

    var resolved_path = class_path;
    if(typeof resolved_path === 'string' && this.env.pathIsAbsolute(resolved_path)) {
      resolved_path = this.env.pathNormalize(resolved_path);
    }

    try {
      Object.defineProperty(class_ref, '__jslab_class_name', {
        value: class_name,
        configurable: true
      });
      Object.defineProperty(class_ref, '__jslab_class_path', {
        value: resolved_path,
        configurable: true
      });
    } catch{
      class_ref.__jslab_class_name = class_name;
      class_ref.__jslab_class_path = resolved_path;
    }

    this.class_registry[class_name] = {
      name: class_name,
      path: resolved_path,
      updated_at: Date.now()
    };
    return true;
  }

  /**
   * Gets the latest known source path for a class.
   * @param {string} class_name - The class name.
   * @returns {string|undefined} Latest known class path.
   */
  getClassDefinitionPath(class_name) {
    if(typeof class_name !== 'string' || !class_name.length) {
      return undefined;
    }

    if(Object.hasOwn(this.class_registry, class_name)) {
      return this.class_registry[class_name].path;
    }

    var ctor = this.context[class_name];
    if(typeof ctor === 'function' && typeof ctor.__jslab_class_path === 'string') {
      return ctor.__jslab_class_path;
    }
    return undefined;
  }

  /**
   * Placeholder function for features that have not been implemented.
   * @returns {void}
   */
  notImplemented() {
    this.env.error(this.lang.string(115));
  }

  /**
   * Clears all modules that have been required during the session.
   * @returns {void}
   */
  unrequireAll() {
    if(this.inter.execution.module_cache) {
      this.inter.execution.module_cache.clear();
      this.required_modules = [];
      return;
    }
    const had_modules = this.required_modules.length > 0;
    this.inter.env._clearNativeModuleCache?.();
    this.required_modules = [];
    if(had_modules && this.ready) this.onStatsChange();
  }

  /**
   * Releases promise accounting and adoption links for the retired workspace.
   * @returns {void}
   */
  stopPromises() {
    for(const id of Object.keys(this.started_promises)) {
      const state = this.started_promises[id];
      state.settled = true;
      state.followers = undefined;
      this._promise_finalizer.unregister(state);
      delete this.started_promises[id];
    }
    this.promises_number = 0;
  }

  /**
   * Registers an object and its independent cleanup function.
   * @param {Object} obj - The object to be registered for cleanup.
   * @param {Function} fun - The function to execute during cleanup.
   * @returns {Function} Removes this registration once the resource is closed.
   */
  addForCleanup(obj, fun) {
    const entry = {obj, fun};
    this.cleanup_registry.push(entry);
    return () => {
      const index = this.cleanup_registry.indexOf(entry);
      if(index >= 0) {
        this.cleanup_registry.splice(index, 1);
      }
    };
  }

  /**
   * Starts all registered releases in registration order and waits for them to settle.
   * @returns {Promise<void>}
   */
  async doCleanup() {
    const NativePromise = this._Promise || Promise;
    const entries = this.cleanup_registry.splice(0);
    const results = await NativePromise.allSettled(entries.map(async entry => {
      if(typeof entry.fun === 'function') {
        return entry.fun();
      } else if(typeof entry.obj?._jslabCleanup === 'function') {
        return entry.obj._jslabCleanup();
      }
    }));
    const errors = results.filter(result => result.status === 'rejected');
    if(errors.length) {
      throw new Error(errors.map(({ reason }) => String(reason?.message || reason)).join('; '));
    }
  }

  /**
   * Counts a pending promise without keeping it alive.
   * @param {Promise} promise The pending promise.
   * @param {Object} state Its accounting record.
   * @returns {void}
   */
  _trackPromise(promise, state) {
    this._promise_finalizer.register(promise, state.id, state);
    this.started_promises[state.id] = state;
    this.promises_number++;
    this.onStatsChange();
  }

  /**
   * Removes a settled or collected promise from workspace accounting.
   * @param {Number} id The ID of the promise to remove.
   * @returns {void}
   */
  clearPromise(id) {
    if(!Object.hasOwn(this.started_promises, id)) return;
    this._promise_finalizer.unregister(this.started_promises[id]);
    delete this.started_promises[id];
    this.promises_number = Math.max(0, this.promises_number - 1);
    this.onStatsChange();
  }

  /**
   * Clears all timeouts that have been set within the environment.
   * @returns {void}
   */
  clearTimeouts() {
    var obj = this;
    this.started_timeouts.forEach(function(timeout) {
      obj._clearTimeout(timeout);
    });
    this.started_timeouts = new Set();
  }

  /**
   * Clears all intervals that have been set within the environment.
   * @returns {void}
   */
  clearIntervals() {
    var obj = this;
    this.started_intervals.forEach(function(interval) {
      obj._clearInterval(interval);
    });
    this.started_intervals = new Set();
  }

  /**
   * Cancels all animation frames that have been requested within the environment.
   * @returns {void}
   */
  clearAnimationFrames() {
    var obj = this;
    this.started_animation_frames.forEach(function(animation_frames) {
      obj._cancelAnimationFrame(animation_frames);
    });
    this.started_animation_frames = new Set();
  }

  /**
   * Cancels all idle callbacks that have been requested within the environment.
   * @returns {void}
   */
  clearIdleCallbacks() {
    var obj = this;
    this.started_idle_callbacks.forEach(function(idle_callback) {
      obj._cancelIdleCallback(idle_callback);
    });
    this.started_idle_callbacks = new Set();
  }

  /**
   * Clears all immediate executions that have been set within the environment.
   * @returns {void}
   */
  clearImmediates() {
    var obj = this;
    this.started_immediates.forEach(function(immediate) {
      obj._clearImmediate(immediate);
    });
    this.started_immediates = new Set();
  }

  /**
   * Removes all event listeners that have been added to the document body, effectively clearing any remaining event bindings.
   * @returns {void}
   */
  clearEventListeners() {
    if(this.inter.execution?.remote_ui) {
      this.inter.execution.remote_ui.clearListeners();
      return;
    }
    if(typeof document == 'undefined' ||
        !document.body ||
        !document.body.parentNode) {
      return;
    }
    document.body.parentNode.replaceChild(document.body.cloneNode(true), document.body);
  }

  /**
   * Lists all subprocesses.
   * @returns {*}
   */
  stopSubprocesses() {
    return this.inter.env.stopSubprocesses();
  }

  /**
   * Sets the safe stringify depth for the given data.
   * @param {Object} data - The data object to modify.
   * @param {number} depth - The depth level for safe stringification.
   * @returns {Object} The modified data object with the set depth.
   */
  setDepthSafeStringify(data, depth) {
    var formatter = this.inter && this.inter.format;
    if(formatter && typeof formatter._setSafeStringifyDepth === 'function') {
      return formatter._setSafeStringifyDepth(data, depth);
    }
    return data;
  }

  /**
   * Lists all subprocesses.
   * @returns {*}
   */
  listSubprocesses() {
    return this.inter.env.listSubprocesses(this.inter.env.process_pid);
  }

  /**
   * Gets properties missing documentation.
   * @param {Array|string} [workspace=this.initial_workspace] - Workspace to check.
   * @param {boolean} [without_builtin=true] - Exclude built-in properties.
   * @returns {Array<string>} Missing property names.
   */
  _getMissingDocs(workspace = this.initial_workspace, without_builtin = true) {
    var missing = [];
    for(var prop of workspace) {
      if(!prop.startsWith('_') &&
          (!without_builtin ||
           !this.builtin_workspace.includes(prop))) {
        try {
          this.inter.help(prop);
        } catch{
          missing.push(prop);
        }
      }
    }
    return missing;
  }

  /**
   * Writes templates for missing docs to a file.
   * @param {string} path - File path for missing docs.
   * @param {Array|string} [workspace=this.initial_workspace] - Workspace to check.
   * @returns {void}
   */
  _writeMissingDocsToFile(path, workspace = this.initial_workspace) {
    var workspace_array = workspace;
    if(!Array.isArray(workspace)) {
      workspace_array = Object.keys(workspace);
    }

    var missing = this._getMissingDocs(workspace_array);
    var str = '';
    for(var prop of missing) {
      var kind = 'function member';
      if(!Array.isArray(workspace)) {
        kind = typeof workspace[prop] === 'function' ? 'function' : 'member';
      }
      str += `
  /**
   * Description
   * @name ${prop}
   * @kind ${kind}
   * @param {}
   * @returns {}
   * @memberof PRDC_JSLAB_LIB_
   */

`;
    }
    this.env.writeFileSync(path, str);
  }

  /**
   * Awaits a resource while honoring the evaluation's cancellation lifetime.
   * @param {Promise} promise Resource readiness.
   * @returns {Promise<*>} Resource result.
   */
  async awaitResource(promise) {
    return this.inter.execution.wait(promise);
  }

}

exports.PRDC_JSLAB_LIB = PRDC_JSLAB_LIB;
