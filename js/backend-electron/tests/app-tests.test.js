/**
 * @file Electron application test coordination contracts
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const options = { tags: ['gui', 'native-test-mode'], gui_overrides: ['native-app-test-report'], timeout_ms: 80000 };

tests.add('Electron test mode collects real Main Window, Editor, and sandbox startup reports', async function(assert, fixtures) {
  const folders = ['backend-electron', 'other-shared', 'main', 'editor', 'code', 'sandbox'];
  const { status, report, suites } = await fixtures['native-app-test-report']();
  assert.equal(status, 0, JSON.stringify(report.failed_suite_names));
  assert.deepEqual(report.expected_suites, folders);
  assert.deepEqual(report.suites.map(({ folder, ok, error }) => ({ folder, ok, error })),
    folders.map(folder => ({ folder, ok: true, error: '' })));
  assert.deepEqual(suites.map(suite => suite.folder), folders);
  for(const [index, suite] of suites.entries()) {
    assert.equal(suite.options.list_only, true);
    assert.equal(suite.summary.module_load_failures, 0);
    assert.equal(suite.summary.total, report.suites[index].summary.total);
    assert.deepEqual(suite.tests, []);
  }
}, options);

tests.add('Electron normalizes the first suite report and ignores duplicate and unknown reports', async function(assert, fixtures) {
  const { status, report } = await fixtures['native-app-test-report']({ reportFlow: 'duplicate' });
  assert.equal(status, 0, JSON.stringify(report.failed_suite_names));
  assert.deepEqual(report.failed_suite_names, []);
  assert.equal(report.summary.passed_suites, 6);
  const editor = report.suites.find(suite => suite.folder === 'editor');
  assert.equal(editor.error, '');
  const { total, passed, failed, skipped } = editor.summary;
  assert.deepEqual({ total, passed, failed, skipped }, { total: 3, passed: 2, failed: 0, skipped: 0 });
  assert.ok(report.suites.every(suite => suite.folder !== 'unregistered'));
}, options);

tests.add('Electron test mode times out a missing suite report and preserves a completed failure', async function(assert, fixtures) {
  const { status, report, suites } = await fixtures['native-app-test-report']({ reportFlow: 'missing' });
  assert.equal(status, 1);
  assert.equal(report.timeout_ms, 15000);
  assert.ok(report.duration_ms >= report.timeout_ms);
  assert.deepEqual(report.failed_suite_names, ['editor', 'code']);
  const editor = report.suites.find(suite => suite.folder === 'editor');
  const code = report.suites.find(suite => suite.folder === 'code');
  assert.equal(editor.error, '');
  assert.equal(editor.summary.failed, 2);
  assert.equal(editor.summary.module_load_failures, 1);
  assert.equal(code.summary.report_latest, '');
  assert.equal(code.error, 'Timed out waiting for suite result.');
  assert.ok(suites.some(suite => suite.folder === 'code' && suite.summary.module_load_failures === 0));
}, options);
