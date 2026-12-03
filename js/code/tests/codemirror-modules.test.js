/**
 * @file JSLAB code CodeMirror integration tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for codemirror modules test fixtures.
 */
class PRDC_JSLAB_CODE_TESTS_CODEMIRROR_MODULES_TEST_HELPER {

  /**
   * Runs code mirror module.
   * @param {*} file_name File name.
   * @param {Object} options Options.
   * @returns {Object}
   */
  static runCodeMirrorModule(file_name, options) {
    options = options || {};
    var source = fs.readFileSync(path.join(__dirname, '..', file_name), 'utf8');
    var records = {
      helpers: [],
      options: [],
      ipc_calls: []
    };

    var fake_codemirror = {
      Pos: function(line, ch) {
        return { line: line, ch: ch };
      },
      commands: {},
      keyMap: { default: {} },
      hint: options.hint || {},
      innerMode: function() {
        return { mode: { helperType: 'javascript' }, state: {} };
      },
      registerHelper: function(kind, name, fn) {
        records.helpers.push({ kind: kind, name: name, fn: fn });
      },
      defineOption: function(name, default_value, fn) {
        records.options.push({ name: name, default_value: default_value, fn: fn });
      },
      e_stop: function() {},
      keyName: function() {
        return '';
      }
    };

    var context = {
      module: { exports: {} },
      exports: {},
      CodeMirror: fake_codemirror,
      language: {
        currentString: function() {
          return 'LANG';
        }
      },
      window: {
        jQuery: undefined
      },
      document: {
        querySelector: function() {
          return null;
        }
      },
      ipcRenderer: {
        invoke: function(channel, payload) {
          records.ipc_calls.push({ channel: channel, payload: payload });
          return Promise.resolve(['alpha', 'beta']);
        }
      },
      require: function(module_path) {
        if(module_path === '../../lib/codemirror') {
          return fake_codemirror;
        }
        if(module_path === './searchcursor') {
          return {};
        }
        throw new Error('Unexpected require path: ' + module_path);
      }
    };
    context.global = context;
    context.globalThis = context;

    vm.runInNewContext(source, context, { filename: file_name });
    return {
      context: context,
      CodeMirror: fake_codemirror,
      records: records
    };
  }
}


const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('custom-javascript-hint registers javascript helper and requests completions', async function(assert) {
  var run = PRDC_JSLAB_CODE_TESTS_CODEMIRROR_MODULES_TEST_HELPER.runCodeMirrorModule('custom-javascript-hint.js');
  var helper = run.records.helpers.find(function(entry) {
    return entry.kind === 'hint' && entry.name === 'javascript';
  });
  assert.ok(!!helper);

  var editor = {
    getCursor: function() {
      return { line: 2, ch: 3 };
    },
    getTokenAt: function() {
      return {
        start: 0,
        end: 3,
        string: 'abc',
        state: {},
        type: 'variable'
      };
    },
    getMode: function() {
      return {};
    }
  };

  var out = await helper.fn(editor, null, {});
  assert.equal(Array.isArray(out.list), true);
  assert.equal(out.list.length, 2);
  assert.equal(run.records.ipc_calls[0].channel, 'get-completions');
}, { tags: ['unit', 'code', 'codemirror'] });

tests.add('custom-javascript-hint does not suggest globals for numeric literals', async function(assert) {
  var run = PRDC_JSLAB_CODE_TESTS_CODEMIRROR_MODULES_TEST_HELPER.runCodeMirrorModule('custom-javascript-hint.js');
  var helper = run.records.helpers.find(function(entry) {
    return entry.kind === 'hint' && entry.name === 'javascript';
  });
  var editor = {
    getCursor: function() {
      return { line: 0, ch: 2 };
    },
    getTokenAt: function() {
      return { start: 0, end: 2, string: '12', state: {}, type: 'number' };
    },
    getMode: function() {
      return {};
    }
  };

  var out = await helper.fn(editor, null, {});

  assert.equal(out, undefined);
  assert.equal(run.records.ipc_calls.length, 0);
}, { tags: ['unit', 'code', 'codemirror'] });

tests.add('custom-javascript-hint removes exact no-op completions', async function(assert) {
  var run = PRDC_JSLAB_CODE_TESTS_CODEMIRROR_MODULES_TEST_HELPER.runCodeMirrorModule('custom-javascript-hint.js');
  var helper = run.records.helpers.find(function(entry) {
    return entry.kind === 'hint' && entry.name === 'javascript';
  });
  run.context.ipcRenderer.invoke = function(channel, payload) {
    run.records.ipc_calls.push({ channel: channel, payload: payload });
    return Promise.resolve({ items: ['ans'] });
  };
  var editor = {
    getCursor: function() {
      return { line: 0, ch: 3 };
    },
    getTokenAt: function() {
      return { start: 0, end: 3, string: 'ans', state: {}, type: 'variable' };
    },
    getMode: function() {
      return {};
    }
  };

  var out = await helper.fn(editor, null, {});

  assert.equal(out.list.length, 0);

  run.context.ipcRenderer.invoke = function() {
    return Promise.resolve({ items: ['ans', { text: 'answer' }] });
  };
  out = await helper.fn(editor, null, {});
  assert.equal(out.list.length, 2);
  assert.equal(out.list[0], 'ans');
}, { tags: ['unit', 'code', 'codemirror'] });

tests.add('custom-javascript-hint sends unfiltered browser properties for fuzzy matching', async function(assert) {
  var requested;
  var run = PRDC_JSLAB_CODE_TESTS_CODEMIRROR_MODULES_TEST_HELPER.runCodeMirrorModule('custom-javascript-hint.js', {
    hint: {
      javascript: function(editor) {
        var token = editor.getTokenAt(editor.getCursor());
        assert.equal(token.string, '');
        return { list: ['querySelector', 'releasePointerCapture'] };
      }
    }
  });
  var helper = run.records.helpers.find(function(entry) {
    return entry.kind === 'hint' && entry.name === 'javascript';
  });
  var editor = {
    getCursor: function() {
      return { line: 0, ch: 15 };
    },
    getTokenAt: function(position) {
      if(position.ch === 15) {
        return { start: 9, end: 15, string: 'lector', state: {}, type: 'property' };
      }
      if(position.ch === 9) {
        return { start: 8, end: 9, string: '.', state: {}, type: null };
      }
      return { start: 0, end: 8, string: 'document', state: {}, type: 'variable' };
    },
    getMode: function() {
      return {};
    },
    getValue: function() {
      return 'document.lector';
    },
    getLine: function() {
      return 'document.lector';
    },
    hasFocus: function() {
      return true;
    }
  };
  var out = await helper.fn(editor, null, {
    includeBrowserCompletions: true,
    requestCompletions: function(request) {
      requested = request;
      return request.editorNames.filter(function(name) {
        return name === 'querySelector';
      });
    }
  });

  assert.ok(requested.editorNames.includes('querySelector'));
  assert.ok(out.list.includes('querySelector'));
}, { tags: ['unit', 'code', 'codemirror'] });

tests.add('custom-javascript-hint falls back to web bridge completions', async function(assert) {
  var source = fs.readFileSync(path.join(__dirname, '..', 'custom-javascript-hint.js'), 'utf8');
  var records = {
    helpers: [],
    bridge_calls: []
  };

  var fake_codemirror = {
    Pos: function(line, ch) {
      return { line: line, ch: ch };
    },
    commands: {},
    keyMap: { default: {} },
    innerMode: function() {
      return { mode: { helperType: 'javascript' }, state: {} };
    },
    registerHelper: function(kind, name, fn) {
      records.helpers.push({ kind: kind, name: name, fn: fn });
    }
  };

  var context = {
    module: { exports: {} },
    exports: {},
    CodeMirror: fake_codemirror,
    require: function(module_path) {
      if(module_path === '../../lib/codemirror') {
        return fake_codemirror;
      }
      throw new Error('Unexpected require path: ' + module_path);
    }
  };
  context.global = context;
  context.globalThis = context;
  context.globalThis.__JSLAB_WEB_getBridge = function() {
    return {
      getCompletions: function(payload) {
        records.bridge_calls.push(payload);
        return ['bridge-alpha', 'bridge-beta'];
      }
    };
  };

  vm.runInNewContext(source, context, { filename: 'custom-javascript-hint.js' });
  var helper = records.helpers.find(function(entry) {
    return entry.kind === 'hint' && entry.name === 'javascript';
  });
  assert.ok(!!helper);

  var editor = {
    getCursor: function() {
      return { line: 0, ch: 2 };
    },
    getTokenAt: function() {
      return {
        start: 0,
        end: 2,
        string: 'si',
        state: {},
        type: 'variable'
      };
    },
    getMode: function() {
      return {};
    }
  };

  var out = await helper.fn(editor, null, {});
  assert.equal(Array.isArray(out.list), true);
  assert.equal(out.list[0], 'bridge-alpha');
  assert.equal(records.bridge_calls.length, 1);
}, { tags: ['unit', 'code', 'codemirror'] });


tests.add('dialog-search defines searchDialog option on CodeMirror', function(assert) {
  var run = PRDC_JSLAB_CODE_TESTS_CODEMIRROR_MODULES_TEST_HELPER.runCodeMirrorModule('dialog-search.js');
  var option = run.records.options.find(function(entry) {
    return entry.name === 'searchDialog';
  });

  assert.ok(!!option);
  assert.equal(option.default_value, false);
  assert.equal(typeof option.fn, 'function');
}, { tags: ['unit', 'code', 'codemirror'] });

tests.add('all code scripts parse as valid JavaScript modules', function(assert) {
  var files = [
    'custom-javascript-hint.js',
    'dialog-search.js',
    'doc-hover.js'
  ];

  files.forEach(function(file_name) {
    var source = fs.readFileSync(path.join(__dirname, '..', file_name), 'utf8');
    try {
      new vm.Script(source, { filename: file_name });
    } catch(err) {
      assert.fail(file_name + ' should parse: ' + (err && err.message ? err.message : String(err)));
    }
  });
}, { tags: ['unit', 'code', 'codemirror'] });

exports.MODULE_TESTS = tests;
