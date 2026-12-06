/**
 * @file Startup diagnostics from the visible application and the Electron loggers
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const native = !!globalThis.gui_desktop;
tests.add('The Main Window reports stackless startup errors and persists them on Electron', async function(assert) {
  const { main } = gui_test_app;
  await main.waitVisible('#settings-menu');
  const startup = await main.evaluate(async native => {
    let startup;
    if(native) {
      let ready_now = false;
      ready(() => { ready_now = true; });
      const filename = app_logger.file;
      const offset = require('node:fs').statSync(filename).size;
      const process_args = await require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_STARTUP_LOG');
      startup = { filename, offset, ready_now, process_args, renderer_args: process_arguments };
    }
    const reject = reason => window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', {
      promise: Promise.resolve(), reason, cancelable: true
    }));
    reject(null);
    reject('GUI renderer startup rejection');
    window.dispatchEvent(new ErrorEvent('error', { message: 'GUI renderer startup script error',
      filename: 'gui-startup.js', lineno: 1, colno: 1, cancelable: true }));
    return startup;
  }, native);

  if(!native) return;
  assert.ok(startup.ready_now);
  assert.deepEqual(startup.renderer_args, startup.process_args);
  assert.ok(startup.process_args.includes('--user-data-dir=' + gui_desktop_profile));
  const { readFile } = require('node:fs/promises');
  const expected = ['null', 'GUI main startup rejection', 'null', 'null',
    'GUI renderer startup rejection', 'GUI renderer startup script error'];
  const errors = await assert.waitFor(async () => {
    const appended = (await readFile(startup.filename)).subarray(startup.offset).toString('utf8');
    const entries = [...appended.matchAll(/\[CODE-0\] Error: ([^\r\n]+)/g)].map(entry => entry[1]);
    return entries.length >= expected.length && entries;
  }, 'both native application loggers write the stackless startup errors');
  assert.deepEqual(errors.sort(), expected.sort());
}, { tags: ['gui', 'renderer-startup'],
  expected_command_errors: ['null', 'GUI renderer startup rejection', 'GUI renderer startup script error'],
  expected_runtime_errors: native ? [
    /\[CODE-0\].* Error: null$/, /\[CODE-0\].* Error: GUI main startup rejection$/, /\[CODE-0\].* Error: null$/
  ] : [] });
