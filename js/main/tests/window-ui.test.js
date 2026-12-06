/**
 * @file Main window fullscreen scenario
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const scenario = { tags: ['gui', 'integration', 'main-controls-migration'], timeout_ms: 45000 };

tests.add('GUI F11 sends fullscreen requests to the native window', async function(assert) {
  const { main, fullscreenRequests } = gui_test_app;
  const before = await fullscreenRequests();
  try {
    await main.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F11' })));
    assert.equal(await main.evaluate(() => win_main.gui.fullscreen), true);
  } finally {
    await main.evaluate(() => win_main.gui.toggleFullscreen(false));
    await fullscreenRequests();
    await main.evaluate(() => win_main.platform.host.send('MainProcess', 'restore-win'));
    await main.waitFor(() => !win_main.platform.host.sendSync('sync-message', 'is-maximized-win'), 'restore window after fullscreen', 3000);
  }
  assert.deepEqual((await fullscreenRequests()).slice(before.length), [true, false]);
}, { ...scenario, gui_requires: ['native-fullscreen-ipc'] });
