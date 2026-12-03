/**
 * @file JSLAB basic submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for basic test fixtures.
 */
class PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER {

  /**
   * Creates basic diary harness.
   * @param {*} [current_path] Current path.
   * @returns {Object}
   */
  static createBasicDiaryHarness(current_path = path.join('C:', 'work', 'jslab')) {
    var diary_calls = [];
    var error_calls = [];

    var jsl = {
      app_path: path.join('C:', 'Electron', 'JSLAB'),
      current_path: current_path,
      no_ans: false,
      ignore_output: false,
      context: {},
      inter: {
        env: {
          readFileSync: function() {
            return '{}';
          },
          pathIsAbsolute: function(file_path) {
            return path.isAbsolute(file_path);
          },
          pathResolve: function(file_path) {
            return path.resolve(file_path);
          },
          pathJoin: function() {
            return path.join.apply(path, arguments);
          },
          pathNormalize: function(file_path) {
            return path.normalize(file_path);
          },
          diary: function(action, file_path) {
            diary_calls.push({
              action: action,
              file_path: file_path
            });
          },
          error: function(msg) {
            error_calls.push(msg);
          }
        }
      }
    };

    var basic = new PRDC_JSLAB_LIB_BASIC(jsl);
    return { basic, jsl, diary_calls, error_calls };
  }

  /**
   * Creates basic beep harness.
   * @returns {Object}
   */
  static createBasicBeepHarness() {
    var state = { beep_calls: 0 };
    var jsl = {
      no_ans: false,
      ignore_output: false,
      inter: {
        env: {
          beep: function() {
            state.beep_calls += 1;
            return true;
          }
        }
      }
    };

    var basic = Object.create(PRDC_JSLAB_LIB_BASIC.prototype);
    basic.jsl = jsl;
    return { basic, jsl, state };
  }

  /**
   * Creates basic run harness.
   * @param {Object} [options] Options.
   * @returns {Object}
   */
  static createBasicRunHarness(options = {}) {
    var run_calls = [];
    var jsl = {
      current_script: options.current_script || 'jslcmdwindow',
      jsl_file_name: options.jsl_file_name || 'jslcmdwindow',
      last_script_path: undefined,
      last_script_lines: undefined,
      last_script_silent: undefined,
      pending_top_level_script_finish: false,
      inter: {
        env: {
          pathIsAbsolute: function(file_path) {
            return path.isAbsolute(file_path);
          },
          checkScriptDir: function() {
            return false;
          }
        },
        eval: {
          runScript: async function(script_path, lines, silent) {
            run_calls.push([script_path, lines, silent]);
            return 'run-result';
          }
        }
      }
    };

    var basic = Object.create(PRDC_JSLAB_LIB_BASIC.prototype);
    basic.jsl = jsl;
    return { basic, jsl, run_calls };
  }

  /**
   * Creates basic install module harness.
   * @param {*} [system_output] System output.
   * @returns {Object}
   */
  static createBasicInstallModuleHarness(system_output = 'install ok') {
    var errors = [];
    var disp_calls = [];
    var system_calls = [];

    var jsl = {
      app_path: path.join('C:', 'Electron', 'JSLAB'),
      pathResolve: function(file_path) {
        return file_path;
      },
      inter: {
        lang: {
          currentString: function() {
            return '';
          },
          string: function(id) {
            return 'LANG_' + id;
          }
        },
        env: {
          pathResolve: file => path.resolve(file),
          checkDirectory: () => false,
          showOpenDialogSync: function() {
            return undefined;
          },
          error: function(msg) {
            errors.push(msg);
          },
          addPathSep: function(input_path) {
            if(input_path.endsWith('\\') || input_path.endsWith('/')) {
              return input_path;
            }
            return input_path + '\\';
          },
          exe_path: 'C:\\node.exe',
          pathJoin: function() {
            return path.join.apply(path, arguments);
          },
          disp: function(msg) {
            disp_calls.push(msg);
          }
        }
      }
    };

    var basic = Object.create(PRDC_JSLAB_LIB_BASIC.prototype);
    basic.jsl = jsl;
    basic.system = function(command, options) {
      system_calls.push({
        command: command,
        options: options
      });
      return system_output;
    };

    jsl.inter.file_system = new (require('../file-system').PRDC_JSLAB_LIB_FILE_SYSTEM)(jsl);
    return { basic, errors, disp_calls, system_calls };
  }

  /**
   * Creates basic completions harness.
   * @returns {Object}
   */
  static createBasicCompletionsHarness() {
    var jsl = {
      context: {}
    };
    var basic = Object.create(PRDC_JSLAB_LIB_BASIC.prototype);
    basic.jsl = jsl;
    return { basic, jsl };
  }

  /**
   * Creates basic matlab path harness.
   * @returns {Object}
   */
  static createBasicMatlabPathHarness() {
    var save_path_calls = [];
    var remove_path_calls = [];
    var disp_calls = [];
    var disp_monospaced_calls = [];
    var error_calls = [];
    var path_resolve_calls = [];
    var resolved_paths = {};
    var workspace_properties = ['alpha', 'beta'];
    var workspace_rows = [
      ['alpha', 'number', 'Number'],
      ['beta', 'object', 'Array']
    ];
    var files = new Set();
    var directories = new Set();
    var directory_entries = {};
    var docs_map = {};
    var lookfor_results = {};

    function normalizeFsPath(path_in) {
      return path.normalize(path_in);
    }

    function normalizeDirPath(path_in) {
      var normalized = normalizeFsPath(path_in);
      if(normalized.length > 1 &&
          (normalized.endsWith('\\') || normalized.endsWith('/'))) {
        return normalized.slice(0, -1);
      }
      return normalized;
    }

    function ensureDirectory(path_in) {
      var normalized = normalizeDirPath(path_in);
      directories.add(normalized);
      if(!directory_entries.hasOwnProperty(normalized)) {
        directory_entries[normalized] = [];
      }
    }

    var jsl = {
      app_path: path.join('C:', 'Electron', 'JSLAB'),
      current_path: path.join('C:', 'workspace', 'project') + path.sep,
      includes_path: path.join('C:', 'Electron', 'JSLAB', 'includes') + path.sep,
      saved_paths: [],
      initial_workspace: [],
      no_ans: false,
      ignore_output: false,
      context: {},
      pathResolve: function(file_path) {
        path_resolve_calls.push(file_path);
        if(Object.prototype.hasOwnProperty.call(resolved_paths, file_path)) {
          return resolved_paths[file_path];
        }
        return false;
      },
      getWorkspaceProperties: function() {
        return workspace_properties.slice();
      },
      getWorkspace: function() {
        return workspace_rows.map(function(row) {
          return row.slice();
        });
      },
      inter: {
        docs: {
          helpToJSON: function(name) {
            if(Object.prototype.hasOwnProperty.call(docs_map, name)) {
              return JSON.stringify(docs_map[name]);
            }
            return false;
          },
          documentationSearch: function() {
            return Object.assign({}, lookfor_results);
          }
        },
        env: {
          _lstatPath: function(path_in) {
            const is_directory = directories.has(normalizeDirPath(path_in));
            if(is_directory || files.has(normalizeFsPath(path_in))) {
              return { size: is_directory ? 0 : 128, mtime: new Date('2026-02-22T00:00:00Z'),
                isDirectory: () => is_directory };
            }
          },
          readFileSync: function() {
            return '{}';
          },
          pathIsAbsolute: function(path_in) {
            return path.isAbsolute(path_in);
          },
          pathJoin: function() {
            return path.join.apply(path, arguments);
          },
          pathNormalize: function(path_in) {
            return path.normalize(path_in);
          },
          pathDirName: function(path_in) {
            return path.dirname(path_in);
          },
          pathBaseName: function(path_in) {
            return path.basename(path_in);
          },
          checkFile: function(path_in) {
            return files.has(normalizeFsPath(path_in));
          },
          checkDirectory: function(path_in) {
            return directories.has(normalizeDirPath(path_in));
          },
          readDir: function(path_in) {
            var key = normalizeDirPath(path_in);
            if(Object.prototype.hasOwnProperty.call(directory_entries, key)) {
              return directory_entries[key].slice();
            }
            return [];
          },
          listFolderContents: function() {
            var key = normalizeDirPath(jsl.current_path);
            if(Object.prototype.hasOwnProperty.call(directory_entries, key)) {
              return directory_entries[key].slice();
            }
            return [];
          },
          addPathSep: function(path_in) {
            if(path_in && path_in[path_in.length - 1] !== path.sep) {
              return path_in + path.sep;
            }
            return path_in;
          },
          savePath: function(path_in) {
            save_path_calls.push(path_in);
          },
          removePath: function(path_in) {
            remove_path_calls.push(path_in);
          },
          pathSep: function() {
            return path.sep;
          },
          disp: function(msg) {
            disp_calls.push(msg);
          },
          dispMonospaced: function(msg) {
            disp_monospaced_calls.push(msg);
          },
          error: function(msg) {
            error_calls.push(msg);
          }
        }
      }
    };

    ensureDirectory(jsl.current_path);
    ensureDirectory(jsl.includes_path);

    // Getter-based command aliases execute with jsl.context as receiver.
    jsl.context.jsl = jsl;

    var basic = new PRDC_JSLAB_LIB_BASIC(jsl);
    jsl.basic = basic;
    return {
      basic,
      jsl,
      save_path_calls,
      remove_path_calls,
      disp_calls,
      disp_monospaced_calls,
      error_calls,
      path_resolve_calls,
      resolved_paths,
      setWorkspaceProperties: function(values) {
        workspace_properties = values.slice();
      },
      setWorkspaceRows: function(values) {
        workspace_rows = values.map(function(row) {
          return row.slice();
        });
      },
      setFiles: function(values) {
        files = new Set(values.map(normalizeFsPath));
      },
      setDirectories: function(values) {
        directories = new Set(values.map(normalizeDirPath));
        directories.add(normalizeDirPath(jsl.current_path));
        directories.add(normalizeDirPath(jsl.includes_path));
      },
      setDirectoryEntries: function(directory, entries) {
        var key = normalizeDirPath(directory);
        ensureDirectory(key);
        directory_entries[key] = entries.slice();
      }
    };
  }

  /**
   * Normalizes path command output.
   * @param {*} out Out.
   * @returns {*}
   */
  static normalizePathCommandOutput(out) {
    if(Array.isArray(out)) {
      return out.map(function(entry) {
        return String(entry);
      });
    }

    if(typeof out === 'string') {
      var trimmed = out.trim();
      if(!trimmed.length) {
        return [];
      }
      if(trimmed.includes(path.delimiter)) {
        return trimmed.split(path.delimiter).map(function(entry) {
          return entry.trim();
        }).filter(function(entry) {
          return entry.length > 0;
        });
      }
      return trimmed.split(/\r?\n/).map(function(entry) {
        return entry.trim();
      }).filter(function(entry) {
        return entry.length > 0;
      });
    }

    return [];
  }

  /**
   * Handles extract who names.
   * @param {*} out Out.
   * @returns {*}
   */
  static extractWhoNames(out) {
    if(Array.isArray(out)) {
      return out.map(function(entry) {
        if(Array.isArray(entry)) {
          return String(entry[0]);
        }
        return String(entry);
      });
    }

    if(typeof out === 'string') {
      return out.split(/[\s,\r\n]+/).map(function(entry) {
        return entry.trim();
      }).filter(function(entry) {
        return entry.length > 0;
      });
    }

    return [];
  }
}


const path = require('path');
const { PRDC_JSLAB_LIB_BASIC } = require('../basic');
const { PRDC_JSLAB_LIB } = require('../jslab');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('queryObjects limits property inspection and preserves breadth-first results', function(assert) {

  /**
   * Identifies objects to find in the workspace fixture.
   */
  class PRDC_JSLAB_SANDBOX_TESTS_QUERY_OBJECT {}

  const first = new PRDC_JSLAB_SANDBOX_TESTS_QUERY_OBJECT();
  const second = new PRDC_JSLAB_SANDBOX_TESTS_QUERY_OBJECT();
  const data = Array(15000).fill(0);
  data[0] = first;
  data[2] = second;
  data[3] = first;
  data[14999] = new PRDC_JSLAB_SANDBOX_TESTS_QUERY_OBJECT();
  let getter_calls = 0;
  Object.defineProperty(data, '1', { get() { getter_calls++; return second; } });
  let descriptor_reads = 0;
  const wide = new Proxy(data, {
    getOwnPropertyDescriptor(target, key) {
      descriptor_reads++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  jsl.context.wide = wide;
  jsl.context.self = jsl.context;
  assert.deepEqual(basic.queryObjects(PRDC_JSLAB_SANDBOX_TESTS_QUERY_OBJECT), [first, second]);
  assert.equal(getter_calls, 0);
  assert.ok(descriptor_reads <= 10000, `Read ${descriptor_reads} property descriptors.`);
}, { tags: ['unit', 'basic'] });

tests.add('update checks retire their HTTP requests and suppress messages on workspace cleanup', async function(assert) {
  const { basic, jsl, error_calls } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  const messages = [];
  let controller = new AbortController();
  jsl.inter.execution = { signal: () => controller.signal };
  jsl.inter.networking = { isOnline: () => true };
  jsl.inter.lang = { string: id => String(id) };
  jsl.inter.env.version = '1.0.0';
  jsl.inter.env.disp = message => messages.push(message);
  const original_fetch = globalThis.fetch;
  try {
    let complete;
    globalThis.fetch = (_url, { signal }) => {
      assert.equal(signal, controller.signal);
      return new Promise(resolve => { complete = resolve; });
    };
    const first = basic.checkForUpdate();
    controller.abort();
    complete({ ok: true, json: () => { throw Error('Canceled response body was read'); } });
    assert.equal(await first, false);

    controller = new AbortController();
    let start_fallback;
    const fallback_started = new Promise(resolve => { start_fallback = resolve; });
    globalThis.fetch = async (url, { signal }) => {
      assert.equal(signal, controller.signal);
      if(url.endsWith('/releases/latest')) return { status: 404 };
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        start_fallback();
      });
    };
    const fallback = basic.checkForUpdate();
    await fallback_started;
    controller.abort();
    assert.equal(await fallback, false);
    assert.deepEqual(messages, []);
    assert.deepEqual(error_calls, []);

    controller = new AbortController();
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ tag_name: 'v1.1.0' }) });
    assert.equal(await basic.checkForUpdate(), true);
    assert.equal(messages.length, 1);
  } finally {
    globalThis.fetch = original_fetch;
  }
}, { tags: ['unit', 'basic'], timeout_ms: 2000 });

tests.add('clearing the workspace retires a pending load before it can restore old variables', async function(assert) {
  const { basic, jsl, error_calls } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  let lifetime = new AbortController();
  jsl.inter.execution = { signal: () => lifetime.signal };
  jsl.pathResolve = file => file;
  let finish;
  const serializer = basic._workspace_serializer;
  jsl.inter.env.readFileSync = () => JSON.stringify(serializer.serializeWorkspace({ previous: 1 }));
  serializer.deserializeWorkspace = (_payload, options) => {
    assert.equal(options.signal, lifetime.signal);
    return new Promise(resolve => { finish = resolve; });
  };
  const loading = basic.load('workspace.json');
  lifetime.abort();
  const tick = require('node:timers/promises').setImmediate;
  assert.equal(await Promise.race([loading, tick('still loading')]), false);
  lifetime = new AbortController();
  jsl.inter.env.readFileSync = () => JSON.stringify({ current: 2 });
  assert.equal(await basic.load('workspace.json'), true);
  finish({ workspace: { previous: 1 }, warnings: [] });
  await tick();
  assert.equal(jsl.context.current, 2);
  assert.equal(Object.hasOwn(jsl.context, 'previous'), false);
  assert.deepEqual(error_calls, []);
}, { tags: ['unit', 'basic'] });

tests.add('saving named workspace variables tolerates a variable named hasOwnProperty', async function(assert) {
  const { basic, jsl, error_calls } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  Object.assign(jsl.context, { hasOwnProperty: 7, reading: 42, skipped: 9 });
  let saved;
  jsl.pathResolve = file => file;
  jsl.inter.env.pathDirName = path.dirname;
  jsl.inter.env.writeFileSync = (_file, contents) => { saved = contents; };
  jsl.inter.env.readFileSync = () => saved;
  basic.save('workspace.json', 'reading', 'hasOwnProperty', 'missing');
  const restored = {};
  assert.equal(await basic.load(restored, 'workspace.json'), true);
  assert.deepEqual(restored, { reading: 42, hasOwnProperty: 7 });
  assert.deepEqual(error_calls, []);
}, { tags: ['unit', 'basic'] });

tests.add('workspace save and load preserve a variable literally named __proto__', async function(assert) {
  const { basic, jsl, error_calls } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  const data = { reading: 42 };
  Object.defineProperty(jsl.context, '__proto__', { value: data, enumerable: true, configurable: true });
  let saved;
  jsl.pathResolve = file => file;
  jsl.inter.format = { isTypedArray: () => false };
  jsl.inter.env.pathDirName = path.dirname;
  jsl.inter.env.writeFileSync = (_file, contents) => { saved = contents; };
  jsl.inter.env.readFileSync = () => saved;

  basic.save('workspace.json', '__proto__');
  assert.equal(Object.hasOwn(JSON.parse(saved).root, '__proto__'), true);
  for(const contents of [saved, JSON.stringify({ ['__proto__']: data })]) {
    saved = contents;
    const restored = {};
    assert.equal(await basic.load(restored, 'workspace.json'), true);
    assert.equal(Object.hasOwn(restored, '__proto__'), true);
    assert.equal(Object.getPrototypeOf(restored), Object.prototype);
    assert.deepEqual(restored.__proto__, data);
  }
  assert.deepEqual(error_calls, []);
});

tests.add('command getters retain their runtime when global jsl is replaced', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  var jsl = harness.jsl;
  var calls = [];
  jsl.jsl_file_name = 'getter-test.jsl';
  Object.assign(jsl.inter.env, {
    version: 'test-version', platform: 'test-platform', debug: true
  });
  var values = {
    pwd: jsl.current_path, jsl_file_name: 'getter-test.jsl',
    version: 'test-version', platform: 'test-platform', debug_flag: true
  };
  for(const global_jsl of [undefined, null, { context: {} }]) {
    jsl.context.jsl = global_jsl;
    for(const name of Object.keys(values)) {
      assert.equal(jsl.context[name], values[name]);
    }
  }

  jsl.clear = function() {
    calls.push('clear');
  };
  jsl.inter.env.clc = function() {
    calls.push('clc');
  };
  jsl.inter.env.setWorkspace = function() {
    calls.push('workspace');
  };
  void jsl.context.clear;
  void jsl.context.clc;
  void jsl.context.cls;
  assert.equal(Object.hasOwn(jsl.context, "checkStop"), false);
  void jsl.context.updatepoint;
  assert.deepEqual(calls, ['clear', 'clc', 'clc', 'workspace']);
  assert.equal(jsl.no_ans, true);
  assert.equal(jsl.ignore_output, true);
}, { tags: ['unit', 'basic'] });

tests.add('diary without args toggles logging through environment bridge', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  var ok = harness.basic.diary();

  assert.equal(ok, true);
  assert.equal(harness.diary_calls.length, 1);
  assert.equal(harness.diary_calls[0].action, 'toggle');
  assert.equal(typeof harness.diary_calls[0].file_path, 'undefined');
  assert.equal(harness.jsl.no_ans, true);
  assert.equal(harness.jsl.ignore_output, true);
}, { tags: ['unit', 'basic'] });

tests.add('assistant command opens the Assistant window without producing ans', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  var calls = 0;
  harness.jsl.inter.env.assistant = function() {
    calls++;
  };
  harness.basic.assistant();
  assert.equal(calls, 1);
  assert.equal(harness.jsl.no_ans, true);
  assert.equal(harness.jsl.ignore_output, true);
}, { tags: ['unit', 'basic', 'assistant'] });

tests.add('simulate command opens and controls Simulate without producing ans', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  var opened;
  harness.jsl.pathResolve = function(file) {
    return 'C:\\work\\' + file;
  };
  harness.jsl.inter.env.simulate = function(file) {
    opened = file;
    return Promise.resolve({ success: true });
  };
  await harness.basic.simulate('Plant.mo', { run: true });
  assert.equal(opened, 'C:\\work\\Plant.mo');
  assert.equal(harness.jsl.no_ans, true);
  assert.equal(harness.jsl.ignore_output, true);
}, { tags: ['unit', 'basic', 'simulate', 'modelica'] });

tests.add('late Simulate results cannot suppress output in a newer command or workspace', async function(assert) {
  const { jsl, basic } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  const controller = new AbortController();
  const execution = jsl.inter.execution = { signal: () => controller.signal, current: {} };
  let finish;
  jsl.inter.env.simulate = () => new Promise(resolve => { finish = resolve; });
  jsl.no_ans = false;
  jsl.ignore_output = false;
  const background = basic.simulate();
  execution.current = {};
  const result = { success: true };
  finish(result);
  assert.equal(await background, result);
  assert.equal(jsl.no_ans, false);
  assert.equal(jsl.ignore_output, false);

  const pending = basic.simulate();
  controller.abort();
  try {
    assert.equal(await Promise.race([pending, new Promise(resolve => setImmediate(() => resolve('pending')))]), false);
  } finally {
    finish({ success: true });
    await pending;
  }
  assert.equal(jsl.no_ans, false);
  assert.equal(jsl.ignore_output, false);
}, { tags: ['unit', 'basic', 'simulate'] });

tests.add('late clipboard writes cannot suppress output in a newer command or workspace', async function(assert) {
  const { jsl, basic } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  const workspace = new AbortController();
  const execution = jsl.inter.execution = { signal: () => workspace.signal, current: {} };
  let finish, reject_write;
  jsl.inter.env.copyText = text => {
    assert.equal(text, 'copied');
    return new Promise((resolve, reject) => { finish = resolve; reject_write = reject; });
  };
  jsl.no_ans = false;
  jsl.ignore_output = false;
  const old_command = basic.copy('copied');
  execution.current = {};
  finish();
  await old_command;
  assert.equal(jsl.no_ans, false);
  assert.equal(jsl.ignore_output, false);

  const active = basic.copy('copied');
  finish();
  await active;
  assert.equal(jsl.no_ans, true);
  assert.equal(jsl.ignore_output, true);
  jsl.no_ans = false;
  jsl.ignore_output = false;
  const pending = basic.copy('copied');
  workspace.abort();
  try {
    const { setImmediate: nextTurn } = require('node:timers/promises');
    assert.equal(await Promise.race([pending, nextTurn('pending')]), undefined);
    assert.equal(jsl.no_ans, false);
    assert.equal(jsl.ignore_output, false);
  } finally {
    const observed = pending.catch(() => {});
    reject_write(Error('Late clipboard failure'));
    await observed;
  }
}, { tags: ['unit', 'basic'] });

tests.add('terminal command returns an independently controllable window handle', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  var calls = [];
  harness.jsl.inter.env.terminal = function(action, data) {
    calls.push({ action: action, data: data });
    if(action === 'create') {
      return { id: 7, name: data.name };
    }
    return true;
  };
  var terminal_window = harness.basic.terminal('Codex', { cwd: 'C:\\work' });
  terminal_window.writeln('codex').clear().focus().restart().setName('Agent');
  assert.equal(terminal_window.id, 7);
  assert.equal(terminal_window.name, 'Agent');
  assert.deepEqual(Object.keys(terminal_window), ['id', 'name']);
  assert.deepEqual(calls.map(function(call) {
    return call.action;
  }),
  ['create', 'write', 'clear', 'focus', 'restart', 'set-name']);
  assert.equal(calls[0].data.name, 'Codex');
  assert.equal(calls[0].data.options.cwd, 'C:\\work');
  assert.equal(calls[1].data.value, 'codex\r');
  assert.equal(terminal_window.isOpen(), true);
  assert.equal(terminal_window.close(), true);
  assert.equal(harness.jsl.no_ans, true);
  assert.equal(harness.jsl.ignore_output, true);
}, { tags: ['unit', 'basic', 'terminal'] });

tests.add('Terminal handle returns false when the host rejects a queued command', function(assert) {
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  jsl.inter.env.terminal = action => action === 'create' ? { id: 7 } : false;
  const terminal = basic.terminal();
  assert.equal(terminal.write('input'), false);
  assert.equal(terminal.writeln('input'), false);
  assert.equal(terminal.clear(), false);
  assert.equal(terminal.focus(), false);
  assert.equal(terminal.restart(), false);
}, { tags: ['unit', 'basic', 'terminal'] });

tests.add('Terminal waits release listeners on interruption and settle when their window closes', async function(assert) {
  const { PRDC_JSLAB_LIB_NON_BLOCKING } = require('../non-blocking');
  const { jsl, basic } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  const registered = new Map();
  const listeners = { data: new Set(), exit: new Set(), state: new Set() };
  let open = true;
  Object.assign(jsl, {
    _Promise: Promise,
    addForCleanup(object, fn) {
      registered.set(object, fn);
      return () => registered.delete(object);
    }
  });
  Object.assign(jsl.context, { setTimeout, clearTimeout });
  Object.assign(jsl.inter, { Promise, setTimeout, clearTimeout, non_blocking: new PRDC_JSLAB_LIB_NON_BLOCKING(jsl) });
  Object.assign(jsl.inter.env, {
    terminal(action) {
      if(action === 'create') return { id: 7, name: 'Terminal' };
      if(action === 'status') return { open, running: open };
      if(action === 'read') return '';
      if(action === 'is-open') return open;
      if(action === 'close') {
        open = false;
        return true;
      }
      return false;
    },
    terminalOn(_id, type, callback) {
      listeners[type].add(callback);
      return callback;
    },
    terminalOff(_id, type, callback) {
      listeners[type].delete(callback);
    }
  });
  const terminal = basic.terminal();
  const pending = terminal.waitFor('output', 300);
  jsl.inter.non_blocking._cancelWaits();
  await assert.rejects(pending, /Wait cancelled/);
  assert.equal(listeners.data.size + listeners.exit.size + listeners.state.size, 0);
  assert.equal(registered.size, 0);

  const env = jsl.inter.env;
  const add = env.terminalOn;
  const remove = env.terminalOff;
  env.terminalOn = (id, type, callback) => {
    if(type === 'state') throw Error('Terminal listener setup failed');
    return add(id, type, callback);
  };
  await assert.rejects(() => terminal.waitFor('unreachable'), /Terminal listener setup failed/);
  assert.equal(listeners.exit.size, 0);
  assert.equal(registered.size, 0);

  env.terminalOn = () => false;
  await assert.rejects(terminal.waitFor('unreachable', 40), /Terminal window closed/);
  assert.equal((await terminal.waitForExit(40)).closed, true);
  assert.equal(registered.size, 0);

  env.terminalOn = (id, type, callback) => {
    const subscribed = add(id, type, callback);
    if(type === 'data') subscribed('immediate');
    return subscribed;
  };
  assert.equal(await terminal.waitFor('immediate'), 'immediate');
  assert.equal(listeners.data.size + listeners.exit.size + listeners.state.size, 0);
  assert.equal(registered.size, 0);

  env.terminalOn = add;
  env.terminalOff = (id, type, callback) => {
    remove(id, type, callback);
    if(type === 'exit') throw Error('Terminal listener release failed');
  };
  const release_failure = terminal.waitFor('release');
  for(const callback of listeners.data) callback('release');
  await assert.rejects(release_failure, /Terminal listener release failed/);
  assert.equal(listeners.data.size + listeners.exit.size + listeners.state.size, 0);
  assert.equal(registered.size, 0);
  env.terminalOff = remove;

  const output = terminal.waitFor('text');
  for(const callback of listeners.data) callback('text');
  assert.equal(await output, 'text');

  const marker = '[terminal ready]';
  const chunk = 'x'.repeat(1024);
  const matching = terminal.waitFor(marker);
  const includes = String.prototype.includes;
  let largest_search = 0;
  try {
    String.prototype.includes = function(value, ...args) {
      if(value === marker) largest_search = Math.max(largest_search, this.length);
      return includes.call(this, value, ...args);
    };
    for(let index = 0; index < 64; index++) {
      for(const callback of listeners.data) callback(chunk);
    }
    for(const text of ['[terminal ', 'rea', 'dy]\n']) {
      for(const callback of listeners.data) callback(text);
    }
  } finally {
    String.prototype.includes = includes;
  }
  assert.equal(await matching, chunk.repeat(64) + marker + '\n');
  assert.ok(largest_search <= chunk.length + marker.length - 1, 'Scanned ' + largest_search + ' characters');

  const exit = terminal.waitForExit(300);
  const abandoned = terminal.waitFor('missing', 300);
  const rejected = assert.rejects(abandoned, /Terminal window closed/);
  assert.equal(terminal.close(), true);
  assert.equal((await exit).closed, true);
  await rejected;
  assert.equal(listeners.data.size + listeners.exit.size + listeners.state.size, 0);
  assert.equal(registered.size, 0);
}, { tags: ['unit', 'basic', 'terminal'] });

tests.add('diary accepts explicit on/off tokens', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  harness.basic.diary('on');
  harness.basic.diary('off');

  assert.equal(harness.diary_calls.length, 2);
  assert.equal(harness.diary_calls[0].action, 'on');
  assert.equal(harness.diary_calls[1].action, 'off');
}, { tags: ['unit', 'basic'] });

tests.add('diary path argument resolves relative path against current path', function(assert) {
  var current_path = path.join('C:', 'workspace', 'project');
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness(current_path);
  harness.basic.diary(path.join('logs', 'session.log'));

  assert.equal(harness.diary_calls.length, 1);
  assert.equal(harness.diary_calls[0].action, 'on');
  assert.equal(
    harness.diary_calls[0].file_path,
    path.normalize(path.join(current_path, path.join('logs', 'session.log')))
  );
}, { tags: ['unit', 'basic'] });

tests.add('diary rejects invalid argument type and reports error', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  var ok = harness.basic.diary(123);

  assert.equal(ok, false);
  assert.equal(harness.diary_calls.length, 0);
  assert.equal(harness.error_calls.length, 1);
  assert.ok(harness.error_calls[0].includes('@diary:'));
  assert.equal(harness.jsl.no_ans, true);
  assert.equal(harness.jsl.ignore_output, true);
}, { tags: ['unit', 'basic'] });


tests.add('beep delegates to environment bridge and suppresses ans output', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicBeepHarness();
  var out = harness.basic.beep();

  assert.equal(out, true);
  assert.equal(harness.state.beep_calls, 1);
  assert.equal(harness.jsl.no_ans, true);
  assert.equal(harness.jsl.ignore_output, true);
}, { tags: ['unit', 'basic'] });


tests.add('run marks absolute top-level scripts for finish attention', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicRunHarness();
  var script_path = path.join('C:', 'temp', 'outer.jsl');

  var out = await harness.basic.run(script_path, [1, 3], true);

  assert.equal(out, 'run-result');
  assert.equal(harness.jsl.last_script_path, script_path);
  assert.deepEqual(harness.run_calls[0], [script_path, [1, 3], true]);
  assert.equal(harness.jsl.pending_top_level_script_finish, true);
}, { tags: ['unit', 'basic'] });

tests.add('run leaves nested script executions without top-level finish attention', async function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicRunHarness({
    current_script: path.join('C:', 'temp', 'parent.jsl'),
    jsl_file_name: 'parent.jsl'
  });
  var script_path = path.join('C:', 'temp', 'child.jsl');

  await harness.basic.run(script_path);

  assert.equal(harness.jsl.pending_top_level_script_finish, false);
}, { tags: ['unit', 'basic'] });

tests.add('workspace clear stops browser example commands waiting for files', async function(assert) {
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicRunHarness();
  const workspace = new AbortController();
  let current = workspace;
  jsl.inter.execution = { signal: () => current.signal };
  const env = jsl.inter.env;
  const effects = [];
  let prepare;
  const folder = '/workspace/examples';
  env.prepareExamples = () => new Promise(resolve => { prepare = resolve; });
  env.pathIsAbsolute = () => false;
  env.pathJoin = (...parts) => parts.join('/');
  env.cd = value => effects.push(['directory', value]);
  basic.edit = value => effects.push(['editor', value]);
  const opened = basic.openExample('plot2D.jsl');
  const finish_open = prepare;
  const navigated = basic.openExamplesFolder();
  const finish_navigation = prepare;
  const afterTurn = require('node:timers/promises').setImmediate;
  try {
    workspace.abort();
    assert.deepEqual(await Promise.race([Promise.all([opened, navigated]), afterTurn('pending')]), [undefined, undefined]);
  } finally {
    finish_open(folder);
    finish_navigation(folder);
    await Promise.allSettled([opened, navigated]);
  }
  assert.deepEqual(effects, []);

  current = new AbortController();
  env.prepareExamples = async () => folder;
  assert.equal(await basic.goToExamplesFolder(), folder);
  await basic.openExample('plot2D.jsl');
  assert.deepEqual(effects, [['directory', folder], ['editor', folder + '/plot2D.jsl']]);
}, { tags: ['unit', 'basic'] });


tests.add('installModule runs npm install in a workspace-relative module directory', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicInstallModuleHarness('install done');
  const directory = path.resolve('workspace-fixture', 'module');
  const { env } = harness.basic.jsl.inter;
  env._resolveFsPath = file => path.resolve('workspace-fixture', file);
  env.checkDirectory = candidate => candidate === directory;
  env.showOpenDialogSync = () => assert.fail('An explicit module directory must not open a picker');
  harness.basic.jsl.pathResolve = () => false;

  harness.basic.installModule('module', true);

  assert.equal(harness.system_calls.length, 1);
  assert.equal(harness.system_calls[0].options.cwd, directory + '\\');
  assert.ok(harness.system_calls[0].command.includes('npm-cli.js'));
  assert.ok(harness.system_calls[0].command.includes(' install '));
  assert.deepEqual(harness.disp_calls, ['install done']);
}, { tags: ['unit', 'basic'] });

tests.add('installModule in basic reports npm errors', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicInstallModuleHarness('...\nnpm error broken');

  harness.basic.installModule('C:\\work\\module');

  assert.equal(harness.errors.length, 1);
  assert.ok(harness.errors[0].includes('@installModule:'));
}, { tags: ['unit', 'basic'] });


tests.add('getCompletions prioritizes exact match and includes context symbols', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicCompletionsHarness();
  harness.jsl.context.customKeyword2 = true;
  harness.jsl.context.customAction = function() {};

  var completions = harness.basic.getCompletions([
    'customKeyword',
    '',
    ['customKeyword']
  ]);

  assert.equal(completions[0], 'customKeyword');
  assert.ok(completions.includes('customKeyword2'));
}, { tags: ['unit', 'basic'] });

tests.add('global autocomplete ranks prefixes above case-insensitive substring matches', function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicCompletionsHarness();
  for(const name of ['presentations', 'makeOnlinePresentation', 'editPresentation', 'plot']) {
    harness.jsl.context[name] = function() {};
  }
  const { items } = harness.basic.getCompletions({ start: 'presentation' });
  assert.deepEqual(items, ['presentations', 'editPresentation', 'makeOnlinePresentation']);
}, { tags: ['unit', 'basic'] });

tests.add('getCompletions ranks property prefixes before substring and fuzzy matches', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicCompletionsHarness();
  var prototype = { prop10: true, prop2: true, _private: true };
  var value = Object.create(prototype);
  value.prop1 = true;
  value.unrelatedProp = true;
  value.printOnlyProperties = true;
  harness.jsl.context.value = value;
  harness.jsl.inter = { env: { babel_parser: require('@babel/parser') } };
  var context = JSON.stringify([{ type: 'variable', string: 'value' }]);

  var completions = harness.basic.getCompletions(['prop', context, []]);

  assert.deepEqual(completions.slice(0, 3), ['prop1', 'prop2', 'prop10']);
  assert.ok(completions.includes('unrelatedProp'));
  assert.ok(harness.basic.getCompletions(['pop', context, []]).includes('printOnlyProperties'));
  assert.equal(harness.basic.getCompletions(['u', context, []]).includes('unrelatedProp'), true);
  assert.equal(harness.basic.getCompletions(['n', context, []]).includes('unrelatedProp'), false);
  assert.deepEqual(harness.basic.getCompletions({ expression: 'value', start: 'related' }).items, ['unrelatedProp']);
}, { tags: ['unit', 'basic'] });

tests.add('console completion and eager preview do not invoke accessors', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicCompletionsHarness();
  var getter_calls = 0;
  var value = { alpha: 1 };
  Object.defineProperty(value, 'computed', {
    enumerable: true,
    get: function() {
      getter_calls++;
      return 2;
    }
  });
  harness.jsl.context.value = value;
  harness.jsl.inter = {
    env: {
      babel_parser: {
        parseExpression: function(source) {
          assert.equal(source, 'value');
          return { type: 'Identifier', name: 'value' };
        }
      }
    },
    format: {
      _consoleValue: function(result) {
        return { description: result === value ? 'Object' : String(result) };
      }
    }
  };

  var completions = harness.basic.getCompletions({
    start: '', expression: 'value', input: 'value.', keywords: []
  });
  assert.equal(completions.items.includes('computed'), true);
  assert.equal(harness.basic._getConsolePreview('value').success, true);
  assert.equal(getter_calls, 0);
}, { tags: ['unit', 'basic', 'console'] });

tests.add('console suggestions and previews tolerate revoked workspace proxies', function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicCompletionsHarness();
  const revoked = Proxy.revocable({}, {});
  const retired_function = Proxy.revocable(() => {}, {});
  harness.jsl.context.retired = revoked.proxy;
  harness.jsl.context.retiredFunction = retired_function.proxy;
  harness.jsl.context.local = Object.assign(Object.create(revoked.proxy), { own: 1 });
  harness.jsl.inter = {
    env: { babel_parser: require('@babel/parser') },
    format: { _consoleValue: value => String(value) }
  };
  revoked.revoke();
  retired_function.revoke();

  assert.deepEqual(harness.basic.getCompletions({ expression: 'retired', input: 'retired.' }).items, []);
  assert.deepEqual(harness.basic.getCompletions({ expression: 'local', input: 'local.' }).items, ['own']);
  assert.deepEqual(harness.basic.getCompletions({ start: 'retired', input: 'retired.get(' }).items,
    ['retired', 'retiredFunction']);
  assert.equal(harness.basic._getConsolePreview('retired').success, false);
  assert.equal(harness.basic._getConsolePreview('retired.member').success, false);
  assert.equal(harness.basic.getCompletions({ input: 'retiredFunction(' }).argument_hint, null);
}, { tags: ['unit', 'basic', 'console'] });

tests.add('console member completion and preview stop at a repeated prototype', function(assert) {
  const vm = require('node:vm');
  const harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicCompletionsHarness();
  const value = new Proxy({ own: 1 }, { getPrototypeOf: () => value });
  harness.jsl.context.value = value;
  harness.jsl.inter = { env: { babel_parser: require('@babel/parser') } };
  const { basic } = harness;
  assert.deepEqual(vm.runInNewContext('basic.getCompletions({ expression: "value" }).items',
    { basic }, { timeout: 100 }), ['own']);
  assert.equal(vm.runInNewContext('basic._getConsolePreview("value.missing").success',
    { basic }, { timeout: 100 }), false);
}, { tags: ['unit', 'basic', 'console'] });

tests.add('console eager preview safely evaluates primitive expressions', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicCompletionsHarness();
  var getter_calls = 0;
  Object.defineProperty(harness.jsl.context, 'dangerous', {
    configurable: true,
    get: function() {
      getter_calls++;
      return 99;
    }
  });
  harness.jsl.inter = {
    env: { babel_parser: require('@babel/parser') },
    format: { _consoleValue: function(value) {
      return { description: String(value), value: value };
    } }
  };

  assert.equal(harness.basic._getConsolePreview('1 + 2 * 3').value.value, 7);
  assert.equal(harness.basic._getConsolePreview('`value ${2 + 3}`').value.value, 'value 5');
  assert.equal(harness.basic._getConsolePreview('false && dangerous').value.value, false);
  assert.equal(harness.basic._getConsolePreview('true ? 4 : dangerous').value.value, 4);
  assert.equal(harness.basic._getConsolePreview('dangerous + 1').success, false);
  assert.equal(getter_calls, 0);
}, { tags: ['unit', 'basic', 'console'] });

tests.add('console Map completion limits the key preview without invoking a user key method', function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicCompletionsHarness();
  const map = new Map(Array.from({ length: 1200 }, (_, index) => ['key' + index, index]));
  let custom_calls = 0;
  map.keys = () => {
    custom_calls++;
    return Map.prototype.keys.call(map);
  };
  harness.jsl.context.entries = map;
  harness.jsl.inter = { env: { babel_parser: require('@babel/parser') } };

  const result = harness.basic.getCompletions({ input: 'entries.get(' });
  assert.equal(custom_calls, 0);
  assert.equal(result.items.length, 1000);
  assert.equal(result.items.at(-1), '"key999"');
}, { tags: ['unit', 'basic', 'console'] });

tests.add('console history completions are ordered and deduplicated', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicCompletionsHarness();
  var completions = harness.basic.getCompletions({
    start: 'pri', input: 'pri', keywords: [], history: ['print(1)', 'print(1)', 'print(2)']
  });
  var history = completions.items.filter(function(item) {
    return item && item.history;
  });
  assert.deepEqual(history.map(function(item) {
    return item.text;
  }), ['print(1)', 'print(2)']);
}, { tags: ['unit', 'basic', 'console'] });


tests.add('addpath normalizes path separator and deduplicates saved paths', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  var new_path = path.join('C:', 'workspace', 'libs');

  if(typeof harness.basic.addpath !== 'function') {
    assert.fail('addpath is not implemented on PRDC_JSLAB_LIB_BASIC.');
  }

  harness.basic.addpath(new_path);
  harness.basic.addpath(new_path + path.sep);

  assert.equal(harness.jsl.saved_paths.length, 1);
  assert.equal(harness.jsl.saved_paths[0], new_path + path.sep);
  assert.ok(harness.save_path_calls.length >= 1);
  assert.equal(harness.save_path_calls[harness.save_path_calls.length - 1], new_path + path.sep);
}, { tags: ['unit', 'basic'] });

tests.add('rmpath removes normalized path and forwards call to environment', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  var new_path = path.join('C:', 'workspace', 'libs') + path.sep;

  if(typeof harness.basic.rmpath !== 'function') {
    assert.fail('rmpath is not implemented on PRDC_JSLAB_LIB_BASIC.');
  }

  harness.jsl.saved_paths = [new_path];
  harness.basic.rmpath(path.join('C:', 'workspace', 'libs'));

  assert.equal(harness.jsl.saved_paths.length, 0);
  assert.equal(harness.remove_path_calls.length, 1);
  assert.equal(harness.remove_path_calls[0], new_path);
}, { tags: ['unit', 'basic'] });

tests.add('path exposes current/includes/saved search paths', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();

  if(typeof harness.basic.path !== 'function') {
    assert.fail('path is not implemented on PRDC_JSLAB_LIB_BASIC.');
  }

  harness.jsl.saved_paths = [
    path.join('C:', 'workspace', 'libA') + path.sep,
    path.join('C:', 'workspace', 'libB') + path.sep
  ];

  var out = harness.basic.path();
  if(typeof out === 'undefined' && harness.disp_calls.length) {
    out = harness.disp_calls[harness.disp_calls.length - 1];
  }
  var entries = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.normalizePathCommandOutput(out);

  assert.ok(entries.includes(harness.jsl.current_path));
  assert.ok(entries.includes(harness.jsl.includes_path));
  assert.ok(entries.includes(harness.jsl.saved_paths[0]));
  assert.ok(entries.includes(harness.jsl.saved_paths[1]));
}, { tags: ['unit', 'basic'] });

tests.add('which delegates file resolution to jsl.pathResolve', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();

  if(typeof harness.basic.which !== 'function') {
    assert.fail('which is not implemented on PRDC_JSLAB_LIB_BASIC.');
  }

  harness.resolved_paths['demo-file.jsl'] = path.join('C:', 'workspace', 'project', 'demo-file.jsl');
  var out = harness.basic.which('demo-file.jsl');

  assert.equal(out, harness.resolved_paths['demo-file.jsl']);
  assert.equal(harness.path_resolve_calls.length, 1);
  assert.equal(harness.path_resolve_calls[0], 'demo-file.jsl');
}, { tags: ['unit', 'basic'] });

tests.add('who returns workspace variable names', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();

  if(typeof harness.basic.who !== 'function') {
    assert.fail('who is not implemented on PRDC_JSLAB_LIB_BASIC.');
  }

  harness.setWorkspaceProperties(['alpha', 'beta', 'gamma']);
  var out = harness.basic.who();
  var names = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.extractWhoNames(out);

  assert.ok(names.includes('alpha'));
  assert.ok(names.includes('beta'));
  assert.ok(names.includes('gamma'));
}, { tags: ['unit', 'basic'] });

tests.add('who supports wildcard filters', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  harness.setWorkspaceProperties(['alpha', 'beta', 'gamma1', 'delta']);

  var out = harness.basic.who('a*', '*1');
  var names = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.extractWhoNames(out);

  assert.equal(names.includes('alpha'), true);
  assert.equal(names.includes('gamma1'), true);
  assert.equal(names.includes('beta'), false);
}, { tags: ['unit', 'basic'] });

tests.add('workspace wildcard searches finish when repeated fragments nearly match a name', function(assert) {
  const vm = require('node:vm');
  const { basic, setWorkspaceProperties } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  const name = 'a'.repeat(60);
  setWorkspaceProperties([name, name + 'b']);
  const pattern = '*a'.repeat(12) + 'b';
  const matches = vm.runInNewContext('basic.who(pattern)', { basic, pattern }, { timeout: 100 });
  assert.deepEqual(matches, [name + 'b']);
}, { tags: ['unit', 'basic'] });

tests.add('whos exposes workspace rows with type details', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();

  if(typeof harness.basic.whos !== 'function') {
    assert.fail('whos is not implemented on PRDC_JSLAB_LIB_BASIC.');
  }

  harness.setWorkspaceRows([
    ['mass', 'number', 'Number'],
    ['samples', 'object', 'Array']
  ]);

  var out = harness.basic.whos();
  if(Array.isArray(out)) {
    assert.equal(out.length, 2);
    assert.equal(out[0][0], 'mass');
    assert.equal(out[0][1], 'number');
    assert.equal(out[1][0], 'samples');
    assert.equal(out[1][2], 'Array');
    return;
  }

  var rendered = String(out);
  assert.ok(rendered.includes('mass'));
  assert.ok(rendered.includes('samples'));
  assert.ok(rendered.includes('number'));
}, { tags: ['unit', 'basic'] });

tests.add('whos supports wildcard filters', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  harness.setWorkspaceRows([
    ['alpha', 'number', 'Number'],
    ['beta', 'object', 'Array'],
    ['gamma1', 'number', 'Number']
  ]);

  var out = harness.basic.whos('*1', 'a*');
  assert.equal(out.length, 2);
  assert.equal(out[0][0], 'alpha');
  assert.equal(out[1][0], 'gamma1');
}, { tags: ['unit', 'basic'] });

tests.add('workspace name filters work with more names than one JavaScript call can accept', function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  const names = Array.from({ length: 150000 }, (_, index) => 'variable' + index);
  harness.setWorkspaceProperties(['other', names.at(-1), names[0]]);
  assert.deepEqual(harness.basic.who(names), [names.at(-1), names[0]]);
}, { tags: ['unit', 'basic'] });

tests.add('who and whos compile each wildcard once and keep literal filters exact', function(assert) {
  const harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  const names = ['literal.name', 'literalXname', 'alpha1', 'alpha10', 'other'];
  harness.setWorkspaceProperties(names);
  harness.setWorkspaceRows(names.map(name => [name, 'number', 'Number']));
  const compile = harness.basic._wildcardMatcher.bind(harness.basic);
  const patterns = [];
  harness.basic._wildcardMatcher = pattern => { patterns.push(pattern); return compile(pattern); };
  const filters = ['alpha?', 'alpha?', 'literal.name'];
  assert.deepEqual(harness.basic.who(filters), ['literal.name', 'alpha1']);
  assert.deepEqual(harness.basic.whos(filters).map(row => row[0]), ['literal.name', 'alpha1']);
  assert.deepEqual(patterns, ['alpha?', 'alpha?']);
}, { tags: ['unit', 'basic'] });

tests.add('which supports -all option and returns all matches from search paths', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  var shared_name = 'demo-file.jsl';
  var saved = path.join('C:', 'workspace', 'saved') + path.sep;
  harness.jsl.saved_paths = [saved];
  harness.setDirectories([
    harness.jsl.current_path,
    harness.jsl.includes_path,
    saved
  ]);
  harness.setFiles([
    path.join(harness.jsl.current_path, shared_name),
    path.join(harness.jsl.includes_path, shared_name),
    path.join(saved, shared_name)
  ]);

  var out = harness.basic.which(shared_name, '-all');
  assert.ok(Array.isArray(out));
  assert.equal(out.length, 3);
  assert.ok(out.includes(path.normalize(path.join(harness.jsl.current_path, shared_name))));
  assert.ok(out.includes(path.normalize(path.join(harness.jsl.includes_path, shared_name))));
  assert.ok(out.includes(path.normalize(path.join(saved, shared_name))));
}, { tags: ['unit', 'basic'] });

tests.add('isfile and isfolder detect entries through relative inputs', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  var folder = path.join(harness.jsl.current_path, 'logs');
  var file = path.join(folder, 'run.log');

  harness.setDirectories([
    harness.jsl.current_path,
    harness.jsl.includes_path,
    folder
  ]);
  harness.setFiles([file]);

  assert.equal(harness.basic.isfolder('logs'), true);
  assert.equal(harness.basic.isfile(path.join('logs', 'run.log')), true);
  assert.equal(harness.basic.isfile('missing.log'), false);
  assert.equal(harness.basic.isfolder('missing-folder'), false);
}, { tags: ['unit', 'basic'] });

tests.add('dir and ls list directory contents and wildcard matches', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  var folder = path.join(harness.jsl.current_path, 'logs');
  var txt_file = path.join(folder, 'a.txt');
  var bin_file = path.join(folder, 'b.bin');

  harness.setDirectories([
    harness.jsl.current_path,
    harness.jsl.includes_path,
    folder
  ]);
  harness.setDirectoryEntries(harness.jsl.current_path, ['logs']);
  harness.setDirectoryEntries(folder, ['a.txt', 'b.bin']);
  harness.setFiles([txt_file, bin_file]);

  var ls_out = harness.basic.ls('logs');
  assert.deepEqual(ls_out, ['a.txt', 'b.bin']);

  var dir_out = harness.basic.dir(path.join('logs', '*.txt'));
  assert.equal(dir_out.length, 1);
  assert.equal(dir_out[0].name, 'a.txt');
  assert.equal(dir_out[0].isdir, false);
}, { tags: ['unit', 'basic'] });

if(globalThis.jsl && process.versions.electron) {
  tests.add('desktop dir reports metadata for workspace files under a wildcard', function(assert) {
    const fs = require('node:fs');
    const { tmpdir } = require('node:os');
    const root = fs.mkdtempSync(path.join(tmpdir(), 'jslab-dir-fixture-'));
    const file = path.join(root, 'readings.csv');
    try {
      fs.writeFileSync(file, '1,2\n');
      const [item] = jsl.inter.basic.dir(path.join(root, '*.csv'));
      assert.equal(item?.name, 'readings.csv');
      assert.equal(item.folder, root);
      assert.equal(item.bytes, 4);
      assert.equal(item.isdir, false);
      assert.equal(item.date.getTime(), fs.lstatSync(file).mtime.getTime());
    } finally {
      fs.rmSync(file, { force: true });
      fs.rmdirSync(root);
    }
  }, { tags: ['integration', 'basic'] });
}

tests.add('exist returns MATLAB-like codes and supports typed checks', function(assert) {
  var harness = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicMatlabPathHarness();
  var folder = path.join(harness.jsl.current_path, 'data');
  var file = path.join(harness.jsl.current_path, 'data.txt');

  harness.jsl.context.mass = 10;
  harness.jsl.context.sin = function() {};
  harness.jsl.initial_workspace = ['sin'];
  harness.setDirectories([
    harness.jsl.current_path,
    harness.jsl.includes_path,
    folder
  ]);
  harness.setFiles([file]);

  assert.equal(harness.basic.exist('mass'), 1);
  assert.equal(harness.basic.exist('data.txt'), 2);
  assert.equal(harness.basic.exist('data'), 7);
  assert.equal(harness.basic.exist('sin', 'builtin'), 5);
  assert.equal(harness.basic.exist('mass', 'var'), 1);
  assert.equal(harness.basic.exist('data.txt', 'file'), 2);
  assert.equal(harness.basic.exist('data', 'dir'), 7);
  assert.equal(harness.basic.exist('missing'), 0);
}, { tags: ['unit', 'basic'] });

tests.add('dbstop dbclear and dbstatus validate and forward every configuration form', async assert => {
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  const calls = [];
  jsl.pathResolve = value => '/workspace/' + value;
  jsl.inter.env.debugCommand = (method, args) => {
    calls.push({ method, args });
    return { success: true };
  };
  basic.dbstop('sample.jsl', 4, 'x > 2', false);
  assert.equal(calls.at(-1).args.path, '/workspace/sample.jsl');
  assert.equal(calls.at(-1).args.enabled, false);
  basic.dbstop('error');
  assert.equal(calls.at(-1).args.state, 'uncaught');
  basic.dbstop('caught error');
  assert.equal(calls.at(-1).args.state, 'all');
  basic.dbclear('sample.jsl', 4);
  assert.equal(calls.at(-1).args.id, '/workspace/sample.jsl:4');
  basic.dbclear('error');
  assert.equal(calls.at(-1).args.state, 'none');
  basic.dbclear();
  assert.equal(calls.at(-1).method, 'clear_breakpoints');
  basic.dbstatus();
  assert.equal(calls.at(-1).method, 'get_debug_state');
  assert.throws(() => basic.dbstop('file', 0));
  assert.throws(() => basic.dbstop('file', 2, 3));
  assert.throws(() => basic.dbclear('file', 0));
  assert.equal(Object.getOwnPropertyDescriptor(jsl.context, 'keyboard').get instanceof Function, true);
}, { tags: ['unit', 'basic', 'debugger'] });

tests.add('explicit workspace refresh publishes current sandbox data', function(assert) {
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  const snapshots = [];
  jsl.inter.env.setWorkspace = () => snapshots.push(jsl.context.recent);
  jsl.inter.env.updateWorkspace = () => { throw Error('Workspace redraw used cached data'); };
  jsl.context.recent = 1;
  basic.updateWorkspace();
  assert.deepEqual(snapshots, [1]);
  assert.equal(jsl.no_ans, true);
  assert.equal(jsl.ignore_output, true);
}, { tags: ['unit', 'sandbox', 'workspace'] });

tests.add('saved function monitors stop logging after interruption or unmonitoring', function(assert) {
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  const execution = jsl.inter.execution = { generation: 0 };
  const reports = [];
  jsl.inter.env.disp = (message, args) => reports.push([message, args]);
  const original = jsl.context.compute = function compute(value) { return this.offset + value; };
  jsl.context.alias = original;
  const old = basic.monitor(original);
  assert.equal(old.call({ offset: 1 }, 2), 3);
  assert.equal(reports.length, 1);

  execution.generation++;
  assert.equal(old.call({ offset: 2 }, 3), 5);
  assert.equal(reports.length, 1);

  Object.defineProperty(jsl.context, 'alias', {
    configurable: true, get() { throw Error('Do not read a replacement getter'); }
  });
  const current = basic.monitor(jsl.context.compute);
  assert.ok(current !== old);
  assert.equal(jsl.context.compute, current);
  assert.equal(current.call({ offset: 4 }, 3), 7);
  assert.equal(reports.length, 2);
  assert.equal(basic.unmonitor(current), true);
  assert.equal(jsl.context.compute, original);
  assert.equal(current.call({ offset: 5 }, 3), 8);
  assert.equal(reports.length, 2);
}, { tags: ['unit', 'basic'] });

tests.add('function monitoring preserves constructor behavior and can change modes in place', function(assert) {
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  const messages = [];
  jsl.inter.env.disp = message => messages.push(message);
  const Reading = jsl.context.Reading = function Reading(value) {
    this.value = value;
  };
  Reading.unit = () => 'V';
  Reading.prototype.sample = function() { return this.value; };
  const wrapped = basic.monitor(Reading);
  const instance = new wrapped(3);
  assert.ok(instance instanceof Reading);
  assert.equal(instance.sample(), 3);
  assert.equal(wrapped.unit(), 'V');
  assert.equal(messages.length, 1);
  assert.equal(basic.debugFunction(Reading), wrapped);
  assert.equal(basic._monitored_functions.get(wrapped).break_on_call, true);
  assert.equal(basic.monitor(wrapped), wrapped);
  assert.equal(basic._monitored_functions.get(wrapped).break_on_call, false);
  basic.unmonitor(wrapped);
  assert.equal(jsl.context.Reading, Reading);
});

tests.add('event monitors retire at workspace cleanup without removing other listeners', async function(assert) {
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  const execution = jsl.inter.execution = { generation: 0 };
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  const reports = [];
  jsl.inter.env.disp = event => reports.push(event.type);
  const target = new EventTarget();
  let external_calls = 0;
  target.addEventListener('click', () => { external_calls++; });

  basic.monitorEvents(target, ['click', 'input']);
  basic.monitorEvents(target, 'click');
  assert.equal(jsl.cleanup_registry.length, 1);
  const old_click = basic.getEventListeners(target).click[0].listener;
  const old_cleanup = jsl.cleanup_registry[0].fun;
  basic.unmonitorEvents(target, 'input');
  target.dispatchEvent(new Event('input'));
  target.dispatchEvent(new Event('click'));
  assert.deepEqual(reports, ['click']);

  execution.generation++;
  target.dispatchEvent(new Event('click'));
  assert.deepEqual(reports, ['click']);
  await PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
  assert.deepEqual(basic.getEventListeners(target), {});

  basic.monitorEvents(target, 'click');
  old_cleanup();
  old_click(new Event('click'));
  target.dispatchEvent(new Event('click'));
  assert.deepEqual(reports, ['click', 'click']);
  assert.equal(external_calls, 3);
  basic.unmonitorEvents(target);
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'basic'] });

tests.add('unmonitorEvents stops logging the selected event groups', function(assert) {
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  const reports = [];
  jsl.inter.env.disp = event => reports.push(event.type);
  const target = new EventTarget();
  let moves = 0;
  target.addEventListener('mousemove', () => { moves++; });

  basic.monitorEvents(target, ['mouse', 'key', 'resize']);
  target.dispatchEvent(new Event('mousemove'));
  basic.unmonitorEvents(target, 'mouse');
  target.dispatchEvent(new Event('mousemove'));
  target.dispatchEvent(new Event('keydown'));
  basic.unmonitorEvents(target, ['key', 'resize']);
  target.dispatchEvent(new Event('keydown'));
  target.dispatchEvent(new Event('resize'));
  assert.deepEqual(reports, ['mousemove', 'keydown']);
  assert.equal(moves, 2);
  assert.deepEqual(basic.getEventListeners(target), {});
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'basic'] });

tests.add('a failed event listener removal retires the whole monitor and still detaches other handlers', async function(assert) {
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  const reports = [];
  jsl.inter.env.disp = event => reports.push(event.type);
  const removed = [];
  let listeners;
  const target = {
    addEventListener(type) {
      if(type === 'disabled') throw Error('Listener registration failed');
    },
    removeEventListener(type) {
      removed.push(type);
      if(type === 'click') {
        listeners.input[0].listener(new Event('input'));
        throw Error('Listener release failed');
      }
    }
  };
  assert.throws(() => basic.monitorEvents(target, 'disabled'), /Listener registration failed/);
  assert.equal(jsl.cleanup_registry.length, 0);
  basic.monitorEvents(target, ['click', 'input']);
  listeners = basic.getEventListeners(target);
  await assert.rejects(PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl), /Listener release failed/);
  assert.deepEqual(removed, ['click', 'input']);
  assert.deepEqual(basic.getEventListeners(target), {});
  listeners.click[0].listener(new Event('click'));
  listeners.input[0].listener(new Event('input'));
  assert.deepEqual(reports, []);
  basic.monitorEvents(target, 'input');
  assert.equal(jsl.cleanup_registry.length, 1);
  basic.unmonitorEvents(target);
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'basic'] });

tests.add('event monitor releases a native listener registered after workspace cleanup', async function(assert) {
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  const registrations = new Set(), attempted = [];
  let retired;
  const target = {
    addEventListener(type, callback) {
      attempted.push(type);
      retired = PRDC_JSLAB_LIB.prototype.doCleanup.call(jsl);
      registrations.add(callback);
    },
    removeEventListener(_type, callback) { registrations.delete(callback); }
  };
  basic.monitorEvents(target, ['click', 'input']);
  await retired;
  assert.deepEqual(attempted, ['click']);
  assert.equal(registrations.size, 0);
  assert.equal(jsl.cleanup_registry.length, 0);
  assert.deepEqual(basic.getEventListeners(target), {});
}, { tags: ['unit', 'basic'] });

tests.add('collected event targets release monitor cleanup registrations', async function(assert) {
  if(typeof globalThis.gc !== 'function') return;
  const { basic, jsl } = PRDC_JSLAB_SANDBOX_TESTS_BASIC_TEST_HELPER.createBasicDiaryHarness();
  jsl.cleanup_registry = [];
  jsl.addForCleanup = PRDC_JSLAB_LIB.prototype.addForCleanup;
  const retained = new EventTarget();
  basic.monitorEvents(retained, 'input');
  try {
    for(let index = 0; index < 200; index++) basic.monitorEvents(new EventTarget(), 'input');
    assert.equal(jsl.cleanup_registry.length, 201);
    for(let attempt = 0; attempt < 40 && jsl.cleanup_registry.length > 1; attempt++) {
      await new Promise(setImmediate);
      globalThis.gc();
    }
    assert.equal(jsl.cleanup_registry.length, 1);
    assert.equal(basic.getEventListeners(retained).input.length, 1);
  } finally {
    basic.unmonitorEvents(retained);
  }
  assert.equal(jsl.cleanup_registry.length, 0);
}, { tags: ['unit', 'basic'] });

exports.MODULE_TESTS = tests;
