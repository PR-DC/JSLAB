/**
 * @file JSLAB core tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();

tests.add('JSLAB instance is initialized', function(assert) {
  assert.ok(jsl && typeof jsl === 'object');
  assert.equal(jsl.ready, true);
}, { tags: ['core', 'command-window', 'runtime-workspace-data'] });

tests.add('Core submodules are available through protected workspace references', function(assert) {
  const names = ['array', 'math', 'format', 'path', 'table', 'mat', 'vec', 'basic', 'system',
    'env', 'eval', 'execution', 'override', 'plotter', 'context', 'config', 'lang'];
  assert.equal(Object.isFrozen(jsl.inter), true);
  for(const name of names) {
    const slot = Object.getOwnPropertyDescriptor(jsl, name);
    assert.ok(slot?.value !== undefined && jsl.inter[name] !== undefined, 'Missing internal reference: ' + name);
    assert.equal(slot.configurable, false, 'Configurable internal reference: ' + name);
    assert.equal(Reflect.set(jsl, name, slot.value), false, 'Writable internal reference: ' + name);
  }
}, { tags: ['core', 'command-window', 'runtime-workspace-data'] });

tests.add('Expect tic to be equal to last tic', function(assert) {
  assert.equal(tic, jsl.context.last_tic);
}, { tags: ['core', 'command-window', 'runtime-workspace-data'] });

tests.add('Joining two paths with path separator', function(assert) {
  assert.equal('a' + pathSep() + 'b', jsl.env.pathJoin('a', 'b'));
}, { tags: ['core', 'command-window', 'runtime-workspace-data'] });

tests.add('formatLang replaces placeholders', function(assert) {
  var message = jsl.formatLang(428, { variable: 'x', path: '[0]' });
  assert.ok(typeof message === 'string' && message.length > 0);
  assert.ok(message.indexOf('x') >= 0);
}, { tags: ['core', 'command-window', 'runtime-workspace-data'] });

tests.add('Class registry stores the registered class and normalized source path', function(assert, directory) {
  /** Represents a class registered by a workspace script. */
  class GuiRegistryClass {}

  const name = 'GuiRegistryClass';
  const source = pathJoin(directory, 'subfolder', '..', 'registered.jsl');
  assert.equal(jsl.getClassDefinitionPath('hasOwnProperty'), undefined);
  assert.equal(jsl.getClassDefinitionPath(name), undefined);
  try {
    assert.equal(jsl.registerClassDefinition(name, GuiRegistryClass, source), true);
    assert.equal(jsl.context[name], GuiRegistryClass);
    assert.equal(jsl.getClassDefinitionPath(name), pathJoin(directory, 'registered.jsl'));
  } finally {
    delete jsl.class_registry[name];
    delete jsl.context[name];
  }
  assert.equal(jsl.getClassDefinitionPath(name), undefined);
}, { tags: ['core', 'command-window'], workspace_directory: {} });

tests.add('Workspace property scan tracks newly added globals', function(assert) {
  const key = '__test_workspace_flag__';
  assert.ok(!jsl.getWorkspaceProperties().includes(key));
  try {
    jsl.context[key] = 42;
    const properties = jsl.getWorkspaceProperties();
    assert.ok(Array.isArray(properties));
    assert.ok(properties.includes(key));
  } finally {
    delete jsl.context[key];
  }
  assert.ok(!jsl.getWorkspaceProperties().includes(key));
}, { tags: ['core', 'command-window'] });

exports.MODULE_TESTS = tests;
