/**
 * @file Panel divider dragging, constraints, persistence and resize propagation
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const options = { tags: ['gui', 'panels'], timeout_ms: 20000 };

  tests.add('window resizing refreshes nested panel bounds', async function() {
    const { main } = gui_test_app;
    const size = await main.evaluate(() => [innerWidth, innerHeight]);
    const before = await main.evaluate(() => ['left_rows', 'workspace_columns'].map(name =>
      win_main.panels[name].container.getBoundingClientRect().width));
    try {
      await main.resizeViewport(size[0] > 1000 ? size[0] - 100 : size[0] + 100, size[1]);
      await main.waitFor(before => {
        const measured = ['left_rows', 'workspace_columns'].map(name => {
          const panel = win_main.panels[name];
          return [panel.container_bcr?.width, panel.container.getBoundingClientRect().width];
        });
        return measured.every(([cached, rendered], index) => rendered > 0 && rendered !== before[index] && cached === rendered);
      }, 'nested panel sizes follow the resized viewport', 5000, before);
    } finally {
      await main.restoreViewport();
    }
  }, options);

  tests.add('Command Window panel fills the space below its title', async function(assert) {
    const { main } = gui_test_app;
    await main.waitVisible('#command-window');
    const layout = await main.evaluate(() => {
      const command = document.getElementById('command-window');
      const frame = command.closest('.panel-container');
      const bounds = command.getBoundingClientRect();
      return {
        position: getComputedStyle(command).position,
        top: bounds.top - frame.getBoundingClientRect().top - frame.clientTop,
        bottom: frame.clientHeight - bounds.height,
        overlays: ['command-window-settings', 'command-window-log'].map(id => getComputedStyle(document.getElementById(id)).top)
      };
    });
    assert.equal(layout.position, 'absolute');
    assert.approx(layout.top, 23, 0.5);
    assert.approx(layout.bottom, 23, 0.5);
    assert.deepEqual(layout.overlays, ['23px', '23px']);
  }, options);

  for(const name of ['columns', 'left_rows', 'workspace_columns']) {
    for(const divider of (name === 'columns' ? [0] : [0, 1])) {
      tests.add(name + ' divider ' + divider + ' drags, persists, clamps and stops on mouseup', async function(assert) {
        const { main } = gui_test_app;
        const state = () => main.evaluate((name, divider) => {
          const panel = win_main.panels[name];
          const element = panel.elements[divider];
          const cell = typeof element === 'string' ? document.querySelector(element) : element;
          return {
            sizes: panel.cells_size.slice(),
            saved: panel.storage.get('panel-' + panel.id),
            stored_key: 'panel-' + panel.id,
            css_size: parseFloat(cell.style[panel.attr_size]),
            dragging: document.body.classList.contains('dragging'),
            min: config.PANEL_MIN_SIZE,
            container: panel.container.id,
            vertical: panel.orientation === 'vertical'
          };
        }, name, divider);
        const original = await state();
        const selector = '#' + original.container + ' > [index="' + divider + '"]';
        const start = original.sizes.slice(0, divider).reduce((sum, size) => sum + size, 0);
        const total = original.sizes[divider] + original.sizes[divider + 1];
        const drag = async action => {
          const geometry = await main.evaluate((selector, container, vertical) => {
            const bounds = document.getElementById(container).getBoundingClientRect();
            const center = document.querySelector(selector).getBoundingClientRect();
            const size = document.getElementById(container);
            return vertical ? { width: size.clientWidth, center: center.left + center.width / 2 - bounds.left } :
              { width: size.clientHeight, center: center.top + center.height / 2 - bounds.top };
          }, selector, original.container, original.vertical);
          await main.withPointerDrag(selector, move => action(percent => {
            const offset = geometry.width * percent / 100 - geometry.center;
            return original.vertical ? move(offset, 0) : move(0, offset);
          }, 100 / geometry.width));
        };
        try {
          await drag(async (move, precision) => {
            assert.equal((await state()).dragging, true);
            await move(start + total * 0.6);
            const current = await state();
            assert.approx(current.sizes[divider], total * 0.6, precision + 0.01);
            assert.approx(current.sizes.reduce((sum, size) => sum + size, 0), 100, 0.01);
            assert.deepEqual(current.saved, current.sizes);
            for(const [index, size] of original.sizes.entries()) {
              if(index !== divider && index !== divider + 1) assert.equal(current.sizes[index], size);
            }
            await move(1);
            assert.approx((await state()).sizes[divider], original.min, 0.001);
            await move(99);
            assert.approx((await state()).sizes[divider + 1], original.min, 0.001);
          });
          const stopped = await state();
          assert.equal(stopped.dragging, false);
          await main.hover(selector);
          assert.deepEqual((await state()).sizes, stopped.sizes);
          assert.approx(stopped.css_size, stopped.sizes[divider], 0.001);
        } finally {
          await drag(move => move(start + original.sizes[divider]));
          await main.evaluate(({ stored_key, saved }) => {
            const store = win_main.platform.panel_store;
            if(saved === undefined) store.delete(stored_key);
            else store.set(stored_key, saved);
          }, original);
        }
      }, options);
    }
  }

  tests.add('search panel resize persists its height and enforces limits', async function(assert) {
    await PRDC_JSLAB_GUI_TESTER.withEditorScript('gui-search-panel-resize', '42;', async editor => {
      const selector = '#editor-search-all-resizer';
      const state = () => editor.evaluate(() => {
        const search = win_editor.editor_search_all;
        return {
          height: search.panel_height,
          percent: search.panel_height_percent,
          saved: win_editor.platform.store.get(search.storage_height_percent_key),
          dragging: document.body.classList.contains('dragging'),
          ...search.getPanelHeightBounds()
        };
      });
      await editor.press('f', 10);
      await editor.waitVisible(selector);
      const original = await state();
      try {
        await editor.withPointerDrag(selector, async move => {
          assert.equal((await state()).dragging, true);
          await move(0, original.height - original.min + 6);
          await editor.waitFor(height => win_editor.editor_search_all.panel_height === height,
            'minimum search panel height', 5000, original.min);
          await move(0, original.height - original.max - 6);
          await editor.waitFor(height => win_editor.editor_search_all.panel_height === height,
            'maximum search panel height', 5000, original.max);
        });
        const stopped = await state();
        assert.equal(stopped.dragging, false);
        assert.equal(stopped.saved, stopped.percent);
        await editor.hover(selector);
        assert.equal((await state()).height, stopped.height);
      } finally {
        await editor.evaluate(original => {
          const search = win_editor.editor_search_all;
          const { store } = win_editor.platform;
          search.setPanelHeight(original.height, false);
          if(original.saved === undefined) store.delete(search.storage_height_percent_key);
          else store.set(search.storage_height_percent_key, original.saved);
        }, original);
        await editor.click('#editor-search-all-close');
      }
    });
  }, { ...options, timeout_ms: 30000 });
}
