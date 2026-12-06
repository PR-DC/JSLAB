/**
 * @file JSLAB spreadsheet link tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

  const exerciseWorkbook = async function(assert, directory, kind) {
    const excel = kind === 'excel';
    const link = excel ? jsl.context.excel_link : jsl.context.calc_link;
    const file = pathJoin(directory, excel ? 'formatted.xlsx' : 'formatted.ods');
    let stage = 'start the COM host';
    try {
      assert.equal(await link.start(), true);
      stage = 'create and edit a workbook';
      const startingSheets = await link.new();
      assert.ok(startingSheets >= 1);
      assert.equal(link.opened, true);
      assert.equal(link.sheet_count, startingSheets);
      await assert.rejects(link.new(), /already open/);
      if(excel) {
        await assert.rejects(link.quit(true), /Call saveAs\(\) before saving/);
        assert.equal(link.active, true);
        assert.equal(link.opened, true);
      }
      const sheet = await link.addSheet('JSLAB integration');
      const extra = await link.addSheet('Remove this sheet');
      assert.equal(link.sheet_count, startingSheets + 2);
      await link.removeSheet(extra);
      assert.equal(link.sheet_count, startingSheets + 1);
      await link.write(sheet, [1, 2], [1, 1], [21, '=A1*2']);
      await link.write(sheet, [1, 2], [2, 2], 9);
      const cells = await link.read(sheet, [1, 2], [1, 1]);
      assert.deepEqual(cells.map(cell => cell.Value), [21, 42]);
      assert.equal(cells[1].Formula, '=A1*2');
      assert.equal((await link.read(sheet, 2, 2)).Value, 9);
      await link.setColumnWidth(sheet, [1, 2], [8, 12]);
      await link.setRowHeight(sheet, [1, 2], [10, 15]);
      await assert.rejects(link.write(sheet, [1, 2], [1], [1, 2]), /same number of values/);
      await assert.rejects(link.setRowHeight(sheet, [1, 2], [10]), /same number of values/);
      await assert.rejects(link.read(link.sheet_count + 1, 1, 1), /does not exist/);

      if(excel) {
        assert.equal(link.XlBordersIndex.InsideHorizontal, 12);
        assert.equal(link.XlBordersIndex.InsideVertical, 11);
        assert.equal(link.XlBorderWeight.Medium, -4138);
        assert.equal(link.XlHAlign.Center, -4108);
        assert.ok(Object.isFrozen(link.XlLineStyle));
        await link.format(sheet, 2, 1, { CharBold: 'yes', CharColor: [10, 20, 30],
          HorizontalAlignment: 'Center', Borders: ['Thin', [1, 2, 3], 'Continuous'] });
        await link.format(sheet, 1, 1, { Borders: [null, null, null] });
        await assert.rejects(link.format(sheet, 1, 1, { CharColor: [1, 2, 300] }), /RGB array/);
        await assert.rejects(link.format(sheet, 1, 1, { Unknown: true }), /Unknown formatting option/);
      } else {
        assert.equal(link.FontWeight.BOLD, 150);
        assert.equal(link.FontSlant.ITALIC, 2);
        assert.equal(link.CellHoriJustify.REPEAT, 5);
        assert.equal(link.CellVertJustify.BOTTOM, 3);
        assert.equal(link.CellOrientation.STACKED, 3);
        await link.format(sheet, 2, 1, { CharWeight: 'BOLD', CharPosture: 'italic', CharColor: [10, 20, 30],
          HoriJustify: 'CENTER', VertJustify: 'BOTTOM', Orientation: 'STACKED', BottomBorder: [0.5, 255, 0, 10] });
        await link.format(sheet, 1, 1, { Borders: [0, 0, 0, 0] });
        await assert.rejects(link.format(sheet, 1, 1, { Orientation: 'SIDEWAYS' }), /enumeration value/);
      }
      stage = 'save, inspect and reopen the workbook';
      assert.equal(await link.saveAs(file), true);
      assert.equal(await link.close(false), true);
      assert.equal(link.opened, false);
      const archive = pathJoin(directory, 'archive');
      copyDir7z(file, archive);
      const styles = readFile(pathJoin(archive, excel ? 'xl/styles.xml' : 'content.xml'), 'utf8');
      assert.ok(/0A141E/i.test(styles), 'the saved workbook contains the COM-formatted font color');
      const alignment = excel ? /horizontal="center"/ : /fo:text-align="center"/;
      assert.ok(alignment.test(styles), 'the saved workbook contains the requested center alignment');
      assert.equal(await link.open(file), startingSheets + 1);
      assert.equal((await link.read(sheet, 2, 1)).Value, 42);

      const host = link._host;
      stage = 'clear the workspace while the COM host shuts down';
      assert.ok(host.pid > 0 && host.exitCode === null);
      let shutdownOutput = '';
      const appendShutdown = chunk => { shutdownOutput += chunk; };
      host.stdout.on('data', appendShutdown);
      host.stderr.on('data', appendShutdown);
      const closing = link._cleanup(host);
      assert.ok(link._shutdown);
      jsl.clear();
      await closing;
      assert.equal(host.exitCode, 0, 'The COM host did not exit cleanly: ' + shutdownOutput);
      assert.equal(link.active, false);
      assert.equal(link._host, null);
      assert.equal(link._shutdown, null);
      assert.equal(link._pending.size, 0);
      assert.equal(jsl.cleanup_registry.some(entry => entry.obj === host), false);
    } catch(error) {
      throw Error('Could not ' + stage + ': ' + error.message, { cause: error });
    } finally {
      if(link.active) await link._cleanup();
    }
  };
  for(const [application, kind] of [['Excel', 'excel'], ['Calc', 'calc']]) {
    tests.add(application + ' formats and reopens a real workbook and releases its COM host on workspace clear', async function(assert) {
      await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
        name: 'Automate ' + application + ' through its native COM host',
        timeout_ms: 55000,
        fun: exerciseWorkbook,
        workspace_directory: { args: [kind] }
      }, assert);
    }, { tags: ['gui', 'spreadsheet-links'], gui_requires: ['native-' + kind + '-com'], timeout_ms: 65000 });
  }
  if(globalThis.gui_desktop) {
    tests.add('Excel drains a timed-out COM command and ignores a retired host after restart', async function(assert, fixtures) {
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'block and drain the live Excel COM pipe',
        workspace_fixture: fixtures['native-spreadsheet-pipe'],
        timeout_ms: 30000,
        fun: async function(assert, pipe) {
          const link = jsl.context.excel_link;
          try {
            await link.start();
            await link.new();
            const host = link._host;
            const capacity = pipe.hold(link);
            const sample = 'spreadsheet-pipe-data '.repeat(80);
            const count = Math.ceil(capacity / sample.length) + 1;
            const columns = Array.from({ length: count }, (_, index) => index + 1);
            const rows = Array(count).fill(1);
            const values = Array(count).fill(sample);
            await assert.rejects(link._request('write', [1, columns, rows, values], 80), /timed out.*may still complete/);
            assert.equal(host.stdin.writableNeedDrain, true);
            assert.equal(link._pending.size, 0);
            await assert.rejects(link.read(1, 1, 1), /pipe is busy/);
            pipe.release();
            await assert.waitFor(() => !host.stdin.writableNeedDrain, 'the native command pipe drains');
            assert.equal((await link.read(1, 1, 1)).Value, sample);
            assert.equal((await link.read(1, count, 1)).Value, sample);
            assert.equal(link._pending.size, 0);

            const exit = pipe.holdExit(link);
            pipe.hold(link);
            const pending = assert.rejects(link.read(1, 1, 1), /link was closed/i);
            const closing = link._cleanup(host);
            await pending;
            pipe.release();
            await closing;
            await exit.wait;
            assert.equal(host.exitCode, 0);
            assert.equal(jsl.cleanup_registry.some(entry => entry.obj === host), false);

            await jsl._Promise.all([link.start(), link.start(false)]);
            assert.notEqual(link._host.pid, host.pid);
            assert.equal(link.visible_state, false);
            const replacement = link._host;
            const visible = link.visible(true);
            exit.release();
            assert.equal(await visible, true);
            assert.equal(link.active, true);
            assert.equal(link._host, replacement);
            assert.equal(link._pending.size, 0);
          } finally {
            pipe.release();
            if(link.active) await link.quit(false);
          }
        }
      }, assert);
    }, { tags: ['gui', 'spreadsheet-links'], gui_requires: ['native-excel-com'], gui_overrides: ['native-spreadsheet-pipe'],
      timeout_ms: 40000 });
  }
}
