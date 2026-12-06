/**
 * @file Shared generated-window tab controls
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

for(const active of [-1, 1]) {
  tests.add('generated UI tabs initialize with ' + (active < 0 ? 'default' : 'selected') + ' tab and switch panels', async function(assert) {
    const title = 'JSLAB GUI tabs ' + randomUUID();
    const wid = await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'open a blank managed window with tab markup',
      return_value: true,
      fun: async function(assert, active, title) {
        const wid = openWindow('blank.html');
        try {
          const win = getWindow(wid);
          await win.ready;
          const container = win.dom.createElement('div');
          container.className = 'ui tabs-cont';
          container.innerHTML = [0, 1, 2].map(i => '<button class="ui tab-name' + (i === active ? ' active' : '') +
            '">Tab ' + i + '</button>').join('') + [0, 1, 2].map(i => '<div class="ui tab">Panel ' + i + '</div>').join('');
          win.dom.body.appendChild(container);
          win.dom.title = title;
          await win.setTitle(title);
          win.addUI();
          return wid;
        } catch(error) {
          await closeWindow(wid);
          throw error;
        }
      }
    }, assert, active, title);
    try {
      await PRDC_JSLAB_GUI_TESTER.withManagedWindow(wid, title, async driver => {
        const header = index => '.tabs-cont .tab-name:nth-child(' + (index + 1) + ')';
        await driver.waitFor(() => typeof globalThis.ui?.animation === 'function', 'generated UI initializes');
        const state = () => driver.evaluate(() => ({
          active: [...document.querySelectorAll('.tabs-cont .tab-name')].map(header => header.classList.contains('active')),
          visible: [...document.querySelectorAll('.tabs-cont .tab')].map(panel => getComputedStyle(panel).display !== 'none')
        }));
        const selected = index => [0, 1, 2].map(i => i === index);
        assert.deepEqual(await state(), { active: selected(Math.max(0, active)), visible: selected(Math.max(0, active)) });
        for(let index = 0; index < 3; index++) {
          await driver.click(header(index));
          assert.deepEqual(await state(), { active: selected(index), visible: selected(index) });
        }
      });
    } finally {
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'close the generated tab window',
        fun: async function(assert, wid) { await closeWindow(wid); }
      }, assert, wid);
    }
  }, { tags: ['gui', 'ui-tabs'], timeout_ms: 30000 });
}
