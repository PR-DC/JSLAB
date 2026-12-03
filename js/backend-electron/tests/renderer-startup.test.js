/**
 * @file JSLAB shared helper tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Fixtures for Electron renderer startup and helper tests.
 */
class PRDC_JSLAB_ELECTRON_TESTS_RENDERER_STARTUP_HELPER {

  /**
   * Runs helper in context.
   * @param {Object} options Options.
   * @returns {Object}
   */
  static runHelperInContext(options) {
    options = options || {};
    var source = fs.readFileSync(path.join(__dirname, '..', 'renderer-startup.js'), 'utf8');
    var document_handlers = {};

    var context = {
      module: { exports: {} },
      exports: {},
      process: {
        type: options.process_type,
        argv: options.argv || []
      },
      is_worker: !!options.is_worker,
      document: options.document || {
        readyState: 'loading',
        addEventListener: function(name, cb) {
          document_handlers[name] = cb;
        }
      },
      console: options.console || console,
      $: options.$ || function() {
        return {
          each: function() {},
          hasClass: function() {
            return false;
          },
          addClass: function() {},
          click: function() {}
        };
      },
      require: function(module_path) {
        if(module_path === '../other-shared/text') {
          return require('../../other-shared/text');
        }
        if(module_path === 'electron') {
          return options.electron || {
            shell: { openExternal: function() {} },
            ipcRenderer: {
              sendSync: function() {
                return options.ipc_return || [];
              }
            }
          };
        }
        throw new Error('Unexpected require path: ' + module_path);
      }
    };

    context.global = context;
    context.globalThis = context;
    vm.runInNewContext(source, context, { filename: 'renderer-startup.js' });
    return {
      context: context,
      document_handlers: document_handlers
    };
  }
}


const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { PRDC_JSLAB_CLI_SESSION } = require('../../cli/session');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('helper sets process arguments from process.argv in browser context', function(assert) {
  var run = PRDC_JSLAB_ELECTRON_TESTS_RENDERER_STARTUP_HELPER.runHelperInContext({
    process_type: 'browser',
    argv: ['node', 'a', 'b']
  });

  assert.deepEqual(run.context.process_arguments, ['node', 'a', 'b']);
}, { tags: ['unit', 'shared', 'helper'] });

tests.add('helper sets process arguments from ipcRenderer in renderer context', function(assert) {
  var run = PRDC_JSLAB_ELECTRON_TESTS_RENDERER_STARTUP_HELPER.runHelperInContext({
    process_type: 'renderer',
    argv: ['node'],
    electron: {
      shell: { openExternal: function() {} },
      ipcRenderer: {
        sendSync: function(channel, action) {
          assert.equal(channel, 'sync-message');
          assert.equal(action, 'get-process-arguments');
          return ['electron', '--test-app'];
        }
      }
    }
  });

  assert.deepEqual(run.context.process_arguments, ['electron', '--test-app']);
}, { tags: ['unit', 'shared', 'helper'] });

tests.add('renderer suppresses only the legacy VM warning emitted by Electron', function(assert) {
  const warnings = [];
  const { context } = PRDC_JSLAB_ELECTRON_TESTS_RENDERER_STARTUP_HELPER.runHelperInContext({
    process_type: 'renderer',
    console: { warn: (...args) => warnings.push(args) }
  });
  const legacy = 'The vm module of Node.js is deprecated in the renderer process and will be removed.';
  vm.runInNewContext('console.warn(' + JSON.stringify(legacy) + ')', context, {
    filename: 'node:electron/js2c/renderer_init'
  });
  context.console.warn(legacy);
  context.console.warn('Other warning', 42);
  assert.deepEqual(warnings, [[legacy], ['Other warning', 42]]);
}, { tags: ['unit', 'shared', 'helper'] });

tests.add('Electron CSP diagnostics stay in DevTools while ordinary warnings reach the Command Window', function(assert) {
  const warnings = [], diagnostics = [];
  const { context } = PRDC_JSLAB_ELECTRON_TESTS_RENDERER_STARTUP_HELPER.runHelperInContext({
    process_type: 'renderer',
    console: { warn: (...args) => diagnostics.push(args) }
  });
  const target = { warn: (...args) => warnings.push(args) };
  const Startup = context.exports.PRDC_JSLAB_ELECTRON_RENDERER_STARTUP;
  Startup.filterElectronWarnings(target, context.console);
  const csp = '%cElectron Security Warning (Insecure Content-Security-Policy) renderer diagnostic';
  const other = '%cElectron Security Warning (Unexpected setting) another diagnostic';
  vm.runInNewContext('target.warn(csp, style); target.warn(other, style);',
    { target, csp, other, style: 'font-weight: bold;' }, { filename: 'node:electron/js2c/renderer_init' });
  target.warn(csp, 'font-weight: bold;');
  target.warn('Ordinary script warning');
  assert.deepEqual(diagnostics, [[csp, 'font-weight: bold;']]);
  assert.deepEqual(warnings, [[other, 'font-weight: bold;'], [csp, 'font-weight: bold;'], ['Ordinary script warning']]);
}, { tags: ['unit', 'shared', 'helper'] });

tests.add('live renderer filters the Electron VM warning and preserves an identical script warning', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  const legacy = 'The vm module of Node.js is deprecated in the renderer process and will be removed.';
  try {
    await session.start();
    const fixture = path.join(session.profile, 'renderer-warning-module.js');
    fs.writeFileSync(fixture, 'module.exports = 42;');
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const warning = ${JSON.stringify(legacy)};
      const warn = console.warn;
      let unfiltered;
      console.warn = message => { unfiltered = message; };
      try {
        jsl._require('vm');
      } finally {
        console.warn = warn;
      }
      if(unfiltered !== warning) throw Error('Electron did not emit the legacy warning.');
      const vm = jsl._require('vm');
      if(typeof vm.runInThisContext !== 'function') throw Error('Node VM module did not load.');
      console.warn(warning);
      return require(${JSON.stringify(fixture)});
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, '42');
    const warnings = result.output.filter(entry => entry.text === legacy);
    assert.deepEqual(warnings, [{ type: 'warn', text: legacy }]);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'renderer'], timeout_ms: 45000 });

tests.add('Electron scientific worker startup keeps source-map setup diagnostics out of command output', async function(assert) {
  const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 15 });
  try {
    await session.start();
    const result = await session.execute('evaluate_code', { code: `await (async () => {
      const parallel = jsl.inter.parallel;
      try {
        return await parallel.run({}, null, [], () => 42);
      } finally {
        parallel.terminate();
      }
    })();` });
    assert.ok(result.success, result.error);
    assert.equal(result.value.preview, '42');
    assert.deepEqual(result.output.filter(entry => entry.text.includes('SourceMapConsumer.initialize is a no-op')), []);
  } finally {
    await session.close();
  }
}, { tags: ['integration', 'renderer'], timeout_ms: 45000 });

tests.add('application logs preserve errors with no Error object in both Electron processes', function(assert) {
  const source = fs.readFileSync(path.join(__dirname, '../../../lib/PRDC_APP_LOGGER/PRDC_APP_LOGGER.js'), 'utf8');
  for(const renderer of [true, false]) {
    const handlers = new Map();
    const written = [];
    const context = {
      exports: {},
      require: () => ({ openSync: () => 1, write: (_fd, message) => written.push(message) }),
      console: { log() {} },
      ipcRenderer: { send() {} }
    };
    if(renderer) context.window = { addEventListener() {} };
    else context.process = { on: (event, handler) => handlers.set(event, handler) };
    vm.runInNewContext(source, context);
    new context.exports.PRDC_APP_LOGGER('fixture.log');
    const reject = renderer ? reason => context.window.onunhandledrejection({ reason }) : handlers.get('unhandledRejection');
    reject(null);
    reject('startup failure');
    if(renderer) context.window.onerror('script load failed', 'fixture.js', 1, 1);
    else handlers.get('uncaughtException')(null, 'main');
    assert.deepEqual(written.map(entry => entry.match(/Error: ([^\n]*)/)[1]),
      ['null', 'startup failure', renderer ? 'script load failed' : 'null']);
  }
}, { tags: ['unit', 'shared', 'helper'] });

tests.add('ready helper runs callback immediately or on DOMContentLoaded', function(assert) {
  var immediate_called = 0;
  var delayed_called = 0;

  var immediate = PRDC_JSLAB_ELECTRON_TESTS_RENDERER_STARTUP_HELPER.runHelperInContext({
    process_type: 'browser',
    document: {
      readyState: 'complete',
      addEventListener: function() {}
    }
  });
  immediate.context.ready(function() {
    immediate_called += 1;
  });
  assert.equal(immediate_called, 1);

  var delayed_handlers = {};
  var delayed = PRDC_JSLAB_ELECTRON_TESTS_RENDERER_STARTUP_HELPER.runHelperInContext({
    process_type: 'browser',
    document: {
      readyState: 'loading',
      addEventListener: function(name, cb) {
        delayed_handlers[name] = cb;
      }
    }
  });

  delayed.context.ready(function() {
    delayed_called += 1;
  });
  assert.equal(delayed_called, 0);
  delayed_handlers.DOMContentLoaded();
  assert.equal(delayed_called, 1);
}, { tags: ['unit', 'shared', 'helper'] });

tests.add('preventRedirect marks non-external links and forwards click to shell.openExternal', function(assert) {
  var opened = [];
  var links = [
    { href: 'https://a.example', _classes: {}, _click: null },
    { href: 'https://b.example', _classes: { 'external-link': true }, _click: null }
  ];

  function wrapLink(link) {
    return {
      hasClass: function(cls) {
        return !!link._classes[cls];
      },
      addClass: function(cls) {
        link._classes[cls] = true;
      },
      click: function(fn) {
        link._click = fn;
      }
    };
  }

  var run = PRDC_JSLAB_ELECTRON_TESTS_RENDERER_STARTUP_HELPER.runHelperInContext({
    process_type: 'browser',
    electron: {
      shell: {
        openExternal: function(url) {
          opened.push(url);
        }
      }
    },
    $: function(selector_or_link) {
      if(selector_or_link === 'a') {
        return {
          each: function(cb) {
            links.forEach(function(link) {
              cb.call(link);
            });
          }
        };
      }
      return wrapLink(selector_or_link);
    }
  });

  run.context.preventRedirect();

  assert.equal(!!links[0]._classes['external-link'], true);
  assert.equal(typeof links[0]._click, 'function');
  assert.equal(!!links[1]._classes['external-link'], true);
  assert.equal(links[1]._click, null);

  var prevent_default_calls = 0;
  links[0]._click({
    preventDefault: function() {
      prevent_default_calls += 1;
    }
  });
  assert.equal(prevent_default_calls, 1);
  assert.deepEqual(opened, ['https://a.example']);
}, { tags: ['unit', 'shared', 'helper'] });

exports.MODULE_TESTS = tests;
