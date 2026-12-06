/**
 * @file Source-wide JSLAB class, header and control-flow style contracts
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const { PRDC_JSLAB_TESTS } = require('../tester');
const script_extension = /\.(js|mjs|cjs|jsl)$/;
var tests = new PRDC_JSLAB_TESTS();

/**
 * Class for checking application source files without executing their runtimes.
 */
class PRDC_JSLAB_SOURCE_STYLE_TEST_HELPER {

  /**
   * Recursively lists application scripts, including each module's tests.
   * @param {string} folder Source directory.
   * @param {RegExp} [extension=script_extension] Source file extensions to include.
   * @returns {Array<string>} Script paths.
   */
  static listScripts(folder, extension = script_extension) {
    const files = [];
    for(const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const filename = path.join(folder, entry.name);
      if(entry.isDirectory()) {
        files.push(...this.listScripts(filename, extension));
      } else if(entry.isFile() && extension.test(entry.name)) {
        files.push(filename);
      }
    }
    return files;
  }

  /**
   * Lists maintained application files across source, configuration, examples, and tests.
   * @param {string} root Repository root.
   * @param {RegExp} [extension=script_extension] File extensions to include.
   * @returns {Array<string>} Matching paths.
   */
  static ownedScripts(root, extension = script_extension) {
    const folders = ['js', 'config', 'examples', 'dev', 'html', 'tester', 'lib/PRDC_APP_LOGGER', 'lib/PRDC_PANEL', 'lib/PRDC_POPUP',
      'lib/PRDC_SVG_VIEWER', 'lib/PRDC_TABS', 'lib/openmodelica-jslab/js', 'lib/openmodelica-jslab/dev'];
    const root_scripts = fs.readdirSync(root, { withFileTypes: true })
      .filter(entry => entry.isFile() && extension.test(entry.name))
      .map(entry => path.join(root, entry.name));
    return root_scripts.concat(folders.flatMap(folder => this.listScripts(path.join(root, folder), extension)));
  }

  /**
   * Extracts executable inline scripts while retaining their original line numbers.
   * @param {string} html Application page or documentation template.
   * @returns {Array<Object>} Script bodies and their starting lines.
   */
  static inlineScripts(html) {
    const scripts = [];
    const tags = /<!--[\s\S]*?-->|(<script\b((?:"[^"]*"|'[^']*'|[^'">])*)>)([\s\S]*?)<\/script\s*>/gi;
    for(const match of html.matchAll(tags)) {
      const [, opening_tag, attributes, source] = match;
      if(!opening_tag) continue;
      const parsed_attributes = new Map(Array.from(attributes.matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g),
        ([, name, double_quoted, single_quoted, unquoted]) => [name.toLowerCase(), double_quoted ?? single_quoted ?? unquoted ?? '']));
      const type = (parsed_attributes.get('type') || '').trim().toLowerCase();
      if(parsed_attributes.has('src') || (type && !/^(module|(?:text|application)\/(?:java|ecma)script)$/.test(type))) continue;
      const start = html.slice(0, match.index + opening_tag.length).split(/\r\n?|\n/).length;
      scripts.push({ source, start });
    }
    return scripts;
  }

  /**
   * Identifies declarations and function-valued bindings outside a class or function.
   * @param {string} source JavaScript source or the presentation viewer template.
   * @returns {Array<Object>} Function names and locations for the source audit.
   */
  static freestandingFunctions(source) {
    const ast = parser.parse(source.replace(/%(?:presentation_config|figure_data)%/g, token => '_'.repeat(token.length)),
      { sourceType: 'unambiguous', allowReturnOutsideFunction: true });
    const functions = [];
    traverse(ast, {
      Function(member) {
        if(member.isObjectMethod() || member.getFunctionParent() || member.findParent(parent => parent.isClass())) return;
        let value = member;
        let parent = value.parentPath;
        if(parent.isMemberExpression() && value.key === 'object' && parent.get('property').isIdentifier({ name: 'bind' }) &&
            !parent.node.computed && parent.parentPath.isCallExpression() && parent.key === 'callee') {
          value = parent.parentPath;
          parent = value.parentPath;
        }
        while(parent.isLogicalExpression() ||
            (parent.isConditionalExpression() && value.key !== 'test') ||
            (parent.isSequenceExpression() && value.key === parent.node.expressions.length - 1)) {
          value = parent;
          parent = parent.parentPath;
        }
        let name;
        if(member.isFunctionDeclaration()) {
          name = member.node.id?.name || 'default export';
        } else if(parent.isVariableDeclarator() && value.key === 'init') {
          name = source.slice(parent.node.id.start, parent.node.id.end);
        } else if(parent.isExportDefaultDeclaration()) {
          name = 'default export';
        } else if((parent.isAssignmentExpression() || parent.isAssignmentPattern()) && value.key === 'right') {
          const target = parent.get('left');
          let owner = target;
          while(owner.isMemberExpression()) owner = owner.get('object');
          if(target.isIdentifier() || owner.isThisExpression() ||
              ['exports', 'module', 'globalThis', 'global', 'window', 'self'].includes(owner.node.name)) {
            name = source.slice(target.node.start, target.node.end);
          }
        }
        if(name) functions.push({ name, line: member.node.loc.start.line });
      }
    });
    return functions;
  }

  /**
   * Finds the JSDoc attached to a class, including its declaration wrapper.
   * @param {Object} member Babel path for a class or class member.
   * @returns {Object|undefined} JSDoc comment.
   */
  static findDoc(member) {
    const wrappers = new Set(['ExportDefaultDeclaration', 'ExportNamedDeclaration', 'VariableDeclarator',
      'VariableDeclaration', 'AssignmentExpression', 'ExpressionStatement', 'ObjectProperty', 'ReturnStatement']);
    do {
      const comment = member.node.leadingComments?.findLast(comment =>
        comment.type === 'CommentBlock' && comment.value.startsWith('*') && !/@file\b/.test(comment.value));
      if(comment) return comment;
      member = member.parentPath;
    } while(member && wrappers.has(member.node.type));
  }

  /**
   * Detects documentation missing from a class or method.
   * @param {Object} member Babel path for the declaration.
   * @param {Array<string|undefined>} params Parameter names, with unnamed entries for destructured arguments.
   * @param {boolean} is_method Whether the member supports parameter and return tags.
   * @returns {Array<string>} Missing documentation details.
   */
  static requiredDoc(member, params, is_method) {
    const doc = this.findDoc(member);
    const lines = (doc?.value || '').split(/\r?\n/).map(line => line.replace(/^\s*\*?\s*/, ''));
    const first_tag = lines.findIndex(line => line.startsWith('@'));
    const description = lines.slice(0, first_tag < 0 ? lines.length : first_tag).some(line => line.trim()) ||
      lines.some((line, index) => /^@(?:description|classdesc)\b/.test(line) &&
        (line.replace(/^@\S+/, '').trim() || /^\S/.test(lines[index + 1] || '') && !lines[index + 1].startsWith('@')));
    const missing = [];
    if(!description) missing.push('description');
    if(is_method) {
      const names = lines.flatMap(line => {
        const match = /^@param\s+(?:\{.+\}\s+)?(?:\[|\.\.\.)?([^\s\]=]+)/.exec(line);
        return match ? [match[1]] : [];
      });
      const unnamed = [...new Set(names)].filter(name => !name.includes('.') && !params.includes(name));
      for(const param of params) {
        if(param ? !names.includes(param) : !unnamed.pop()) {
          missing.push(param ? '@param ' + param : '@param for a destructured argument');
        }
      }
      if(member.node.kind !== 'constructor' && !lines.some(line => /^@returns?\s+\S/.test(line))) {
        missing.push('@returns');
      }
    }
    return missing;
  }

  /**
   * Audits parsed declarations and JSDoc spacing in one source file.
   * @param {string} source JavaScript source or the presentation viewer template.
   * @returns {Array<string>} Line-numbered documentation violations.
   */
  static checkJSDoc(source) {
    const lines = source.split(/\r?\n/);
    const ast = parser.parse(source.replace(/%presentation_config%/g, token => '_'.repeat(token.length)),
      { sourceType: 'unambiguous', allowReturnOutsideFunction: true });
    const findings = [];
    for(const comment of ast.comments) {
      const { line, column } = comment.loc.start;
      if(comment.type === 'CommentBlock' && comment.value.startsWith('*') && line !== 1 &&
          (lines[line - 2].trim() || lines[line - 1].slice(0, column).trim())) {
        findings.push(line + ': insert a blank line before JSDoc');
      }
    }
    traverse(ast, {
      'Class|ClassMethod|ClassPrivateMethod|ClassProperty|ClassPrivateProperty': member => {
        const node = member.node;
        const is_method = !member.isClass();
        const params = (node.params || node.value?.params)?.map(param => {
          if(param.type === 'AssignmentPattern') param = param.left;
          if(param.type === 'RestElement') param = param.argument;
          return param.name;
        });
        if(is_method && !params) return;
        const missing = this.requiredDoc(member, params, is_method);
        if(missing.length) {
          const name = node.id?.name || node.key?.name || node.key?.id?.name || node.key?.value || '<anonymous>';
          findings.push(node.loc.start.line + ': ' + name + ' needs ' + missing.join(', '));
        }
      }
    });
    return findings;
  }
}

tests.add('every application script has a header and follows declaration and control flow style', function(assert) {
  const root = path.resolve(__dirname, '../../..');
  const findings = [];
  const files = PRDC_JSLAB_SOURCE_STYLE_TEST_HELPER.listScripts(path.join(root, 'js'));
  files.push(...PRDC_JSLAB_SOURCE_STYLE_TEST_HELPER.listScripts(path.join(root, 'tester')));
  for(const folder of ['js', 'dev']) {
    files.push(...PRDC_JSLAB_SOURCE_STYLE_TEST_HELPER.listScripts(path.join(root, 'lib/openmodelica-jslab', folder)));
  }
  for(const filename of files) {
    const source = fs.readFileSync(filename, 'utf8');
    const relative = path.relative(root, filename);
    if(path.basename(filename).includes('-platform.')) {
      findings.push(relative + ': name the host service directly');
    }
    if(!/@file\b/.test(source.slice(0, 700))) {
      findings.push(relative + ': missing file header');
    }
    // Presentation output contains a source-template token, not executable input yet.
    const parsed = source.replace(/%presentation_config%/g, token => '_'.repeat(token.length));
    const ast = parser.parse(parsed, { sourceType: 'unambiguous', allowReturnOutsideFunction: true });
    traverse(ast, {
      Class(p) {
        const name = p.node.id?.name || '';
        if(relative.startsWith('lib' + path.sep + 'openmodelica-jslab' + path.sep) && name && !name.startsWith('PRDC_OMJSL_')) {
          findings.push(relative + ':' + p.node.loc.start.line + ': library classes must use the PRDC_OMJSL_ prefix');
        }
        if(name.endsWith('_PLATFORM') || /_HELPER_\d+$/.test(name) || name === 'PRDC_JSLAB_HELPER') {
          findings.push(relative + ':' + p.node.loc.start.line + ': class needs a descriptive service or adapter name');
        }
      },
      IfStatement(p) {
        if(source.slice(p.node.start, p.node.start + 3) != 'if(') {
          findings.push(relative + ':' + p.node.loc.start.line + ': use if(...) formatting');
        }
      }
    });
  }
  assert.ok(files.length >= 350);
  assert.deepEqual(findings, []);
}, { tags: ['unit', 'shared', 'style'], timeout_ms: 30000 });

tests.add('each class and method has complete, separated JSDoc', function(assert) {
  const root = path.resolve(__dirname, '../../..');
  const helper = PRDC_JSLAB_SOURCE_STYLE_TEST_HELPER;
  const files = helper.ownedScripts(root);
  const findings = [];
  for(const filename of files) {
    const source = fs.readFileSync(filename, 'utf8');
    const relative = path.relative(root, filename).replaceAll(path.sep, '/');
    findings.push(...helper.checkJSDoc(source).map(finding => relative + ':' + finding));
  }
  assert.equal(findings.length, 0, findings.join('\n'));
}, { tags: ['unit', 'shared', 'style'], timeout_ms: 30000 });

tests.add('maintained scripts use class or object methods instead of freestanding functions', function(assert) {
  const root = path.resolve(__dirname, '../../..');
  const helper = PRDC_JSLAB_SOURCE_STYLE_TEST_HELPER;
  const exceptions = new Map([
    ['examples/exampleDebugger.jsl#debugWorkflow', 'Demonstrates stepping into a named workspace function.'],
    ['examples/exampleDebugger.jsl#debugCalculation', 'Demonstrates a nested debugger frame.'],
    ['examples/tests/test_async_fun.jsl#f', 'Exercises a named asynchronous workspace function.'],
    ['examples/tests/test_await_while.jsl#f', 'Exercises awaited calls inside a rewritten loop.'],
    ['examples/tests/test_errors.jsl#a', 'Exercises asynchronous workspace stack traces.'],
    ['examples/tests/test_errors.jsl#b', 'Exercises synchronous workspace stack traces.'],
    ['examples/tests/test_errors.jsl#c', 'Exercises asynchronous workspace stack traces.'],
    ['examples/tests/test_functions.jsl#a', 'Exercises persistence of named workspace functions.'],
    ['examples/tests/test_functions.jsl#b', 'Exercises calls between named workspace functions.'],
    ['examples/tests/test_rewriter.jsl#testFun', 'Exercises rewriting a top-level workspace function.'],
    ['js/backend-electron/latex-editor-renderer.js#window.confirmLatexReload', 'Invoked by the native LaTeX window.'],
    ['js/other-shared/latex-wasm-worker.js#self.fetch', 'Intercepts compiler asset requests inside the LaTeX worker.'],
    ['js/other-shared/latex-wasm-worker.js#self.onmessage', 'Receives compilation requests from the browser.'],
    ['js/windows/presentation-viewer.js#window.registerFile', 'Called by generated standalone asset scripts.'],
    ['lib/openmodelica-jslab/js/worker.js#self.onmessage', 'Receives compiler requests in the OpenModelica worker.']
  ]);
  const findings = [];
  for(const filename of helper.ownedScripts(root, /\.(js|mjs|cjs|jsl|html)$/)) {
    const relative = path.relative(root, filename).replaceAll(path.sep, '/');
    const source = fs.readFileSync(filename, 'utf8');
    const scripts = filename.endsWith('.html') ? helper.inlineScripts(source) : [{ source, start: 1 }];
    for(const script of scripts) {
      // The offline figure template embeds the distributed Plotly bundle.
      if(relative === 'html/io_html_figure.html' && /^\s*\/\*\*\s*\* plotly\.js v/.test(script.source)) continue;
      for(const { name, line } of helper.freestandingFunctions(script.source)) {
        if(!exceptions.delete(relative + '#' + name)) {
          findings.push(relative + ':' + (script.start + line - 1) + ': freestanding function ' + name);
        }
      }
    }
  }
  for(const key of exceptions.keys()) findings.push('Remove unused freestanding function exception ' + key);
  assert.equal(findings.length, 0, findings.join('\n'));
}, { tags: ['unit', 'shared', 'style'], timeout_ms: 30000 });

tests.add('freestanding function validation catches exported, assigned, and block-scoped helpers', function(assert) {
  const helper = PRDC_JSLAB_SOURCE_STYLE_TEST_HELPER;
  assert.deepEqual(helper.freestandingFunctions([
    'export function declared() {}',
    'export default () => 1;',
    'const arrow = flag ? () => 2 : null;',
    'let assigned;',
    'assigned = function() {};',
    'if(flag) { function insideBlock() {} }',
    'module.exports.handler = async function() {};',
    'window["hook"] = () => {};',
    'const bound = (function() {}).bind(this);',
    'this.install = () => {};',
    'const { method: helper = () => {} } = options;',
    'let fallback;',
    '[fallback = function() {}] = handlers;'
  ].join('\n')), [
    { name: 'declared', line: 1 },
    { name: 'default export', line: 2 },
    { name: 'arrow', line: 3 },
    { name: 'assigned', line: 5 },
    { name: 'insideBlock', line: 6 },
    { name: 'module.exports.handler', line: 7 },
    { name: 'window["hook"]', line: 8 },
    { name: 'bound', line: 9 },
    { name: 'this.install', line: 10 },
    { name: 'helper', line: 11 },
    { name: 'fallback', line: 13 }
  ]);
  assert.deepEqual(helper.freestandingFunctions([
    'class Service { run = () => {}; static runOnce() { function local() {} } }',
    'const service = { run() {} };',
    'const runner = { run(task = () => {}) { return task(); } };',
    'service.stop = function() {};',
    'port.on("message", () => {});',
    'const filtered = items.filter(value => value);',
    '(function initializePackage() { function internal() {} })();'
  ].join('\n')), []);
}, { tags: ['unit', 'shared', 'style'] });

tests.add('inline script validation preserves HTML line numbers and ignores scripts loaded by URL', function(assert) {
  const helper = PRDC_JSLAB_SOURCE_STYLE_TEST_HELPER;
  const scripts = helper.inlineScripts([
    '<!-- <script>ignored()</script> -->',
    '<script type="importmap">{}</script>',
    '<script src="external.js">ignored()</script>',
    '<script type="module" data-label="a > b">',
    '  function inlineHelper() {}',
    '</script>',
    '<SCRIPT>const inlineArrow = () => {};</SCRIPT>'
  ].join('\r\n'));
  const findings = scripts.flatMap(({ source, start }) => helper.freestandingFunctions(source)
    .map(({ name, line }) => ({ name, line: start + line - 1 })));
  assert.deepEqual(findings, [{ name: 'inlineHelper', line: 5 }, { name: 'inlineArrow', line: 7 }]);
}, { tags: ['unit', 'shared', 'style'] });

tests.add('JSDoc validation detects undocumented declarations, missing tags, and inline comments', function(assert) {
  const check = PRDC_JSLAB_SOURCE_STYLE_TEST_HELPER.checkJSDoc.bind(PRDC_JSLAB_SOURCE_STYLE_TEST_HELPER);
  assert.deepEqual(check([
    '/** @file Fixture */',
    'class Fixture {',
    '  /** Merges a named input with options. */',
    '  #merge(value, { mode }) { return { value, mode }; }',
    '',
    '  /**',
    '   * Runs the callback.',
    '   * @param {Function} callback Callback to invoke.',
    '   */',
    '  run = callback => callback();',
    '}'
  ].join('\n')), [
    '3: insert a blank line before JSDoc',
    '2: Fixture needs description',
    '4: merge needs @param value, @param for a destructured argument, @returns',
    '10: run needs @returns'
  ]);

  assert.deepEqual(check([
    '/** Holds a normalized value. */',
    'class Fixture {',
    '',
    '  /**',
    '   * Initializes the value.',
    '   * @param {number} [value=1] Starting value.',
    '   */',
    '  constructor(value = 1) { this.value = value; }',
    '',
    '  /**',
    '   * Returns the result.',
    '   * @param {number} value Number to add.',
    '   * @param {Object} options Additional operands.',
    '   * @returns {number} Sum.',
    '   */',
    '  sum(value, { offset }) { return this.value + value + offset; }',
    '}'
  ].join('\r\n')), []);
}, { tags: ['unit', 'shared', 'style'] });

exports.MODULE_TESTS = tests;
