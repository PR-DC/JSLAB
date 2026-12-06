/**
 * @file JSLAB path submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

tests.add('Workspace paths use the host separator when joining, normalizing and comparing paths', function(assert) {
  const separator = pathSep();
  assert.equal(separator, jsl.inter.env.pathSep());
  assert.equal(pathJoin('a', 'b', 'c'), ['a', 'b', 'c'].join(separator));
  assert.ok(pathNormalize(['a', 'b', '..', 'c'].join(separator)).endsWith(['a', 'c'].join(separator)));
  const workspace = pathResolve('.');
  const file = pathJoin(workspace, 'jslab-test', 'file.txt');
  assert.equal(isAbsolutePath(file), true);
  assert.equal(isAbsolutePath('file.txt'), false);
  assert.equal(isAbsolutePath(), true);
  assert.equal(comparePaths([workspace, 'jslab-test', '..', 'jslab-test', 'file.txt'].join(separator), file), true);
}, { tags: ['unit', 'path', 'command-window'] });

tests.add('Workspace paths extract final components, including mixed separators and long paths', function(assert) {
  assert.equal(getDirName('C:\\\\folder\\\\child\\\\'), 'child');
  assert.equal(getDirName('/tmp/demo/file.txt'), 'file.txt');
  assert.equal(getDirName('parent\\child/\\'), 'child');
  assert.equal(getDirName('/\\'), '');
  assert.equal(getDirName(''), '');
  assert.equal(pathExtName('file.tar.gz'), '.gz');
  assert.equal(pathFileExt('file.tar.gz'), '.gz');
  const long_path = 'folder'.repeat(10000) + '/leaf';
  const started = performance.now();
  assert.equal(getDirName(long_path), 'leaf');
  assert.ok(performance.now() - started < 2000, 'A long preceding segment delayed path lookup');
}, { tags: ['unit', 'path', 'command-window'] });

if(!globalThis.gui_test_app) return;

tests.add('public path helpers resolve relative files against the workspace directory', function(assert, workspace) {
  const previous = pathResolve('.');
  const file = pathJoin(workspace, 'flight.csv');
  try {
    cd(workspace);
    assert.ok(writeFile('flight.csv', 'altitude\n340') !== false);
    assert.equal(pathResolve('flight.csv'), file);
    assert.equal(pathResolve('.'), workspace);
    assert.equal(pathResolve(file), file);
    assert.equal(pathRelative('.', file), 'flight.csv');
    assert.equal(comparePaths('flight.csv', file), true);
    assert.equal(comparePaths('flight.csv', pathJoin(workspace, '..', 'flight.csv')), false);
    assert.equal(getDir(file), workspace);
    assert.equal(pathBaseName(file), 'flight.csv');
    assert.equal(pathFileName(file), 'flight');
    assert.equal(readFile(file, 'utf8'), 'altitude\n340');
  } finally {
    cd(previous);
  }
}, { tags: ['command-window', 'path'], workspace_directory: {} });

tests.add('Workspace paths select available names for existing directories and files', function(assert, directory) {
  const existing = pathJoin(directory, 'folder');
  assert.equal(mkdir(existing), true);
  assert.equal(mkdir(existing + '1'), true);
  const availableDirectory = getUniquePath(existing);
  assert.equal(availableDirectory, existing + '2');
  assert.equal(existDirectory(availableDirectory), false);

  const base = pathJoin(directory, 'report');
  for(const filename of [base + '.txt', base + '1.txt']) {
    assert.ok(writeFile(filename, 'x') !== false);
  }
  const availableFile = getUniqueFilename(base, 'txt');
  assert.equal(availableFile, base + '2.txt');
  assert.equal(existFile(availableFile), false);
}, { tags: ['command-window', 'path'], workspace_directory: {} });

tests.add('Workspace paths recognize a native directory link and reject recursive copies through it', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'detect and resolve a native directory link',
    fun: function(assert, workspace) {
      const previous = pathResolve('.');
      try {
        cd(workspace);
        assert.equal(getUniqueFilename('report', 'txt'), 'report1.txt');
        const destination = pathJoin('report.txt', 'nested', 'copy');
        assert.throws(() => copyDir('target', destination), /Cannot copy a directory into one of its subdirectories/);
        assert.deepEqual(readDir('target'), []);
      } finally {
        cd(previous);
      }
    }
  }, assert, fixtures['native-directory-link']);
}, {
  tags: ['gui', 'path'],
  gui_requires: ['native-directory-link'],
  gui_overrides: ['native-directory-link'],
  timeout_ms: 30000
});
