/**
 * @file Workflows run through the Electron and Web main windows
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const fs = require('node:fs');
const path = require('node:path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(!globalThis.gui_test_app) return;

const scenario = { tags: ['gui', 'integration'], timeout_ms: 45000 };

tests.add('Resizing the main window keeps the app fitted to the native window', async function(assert) {
  const { main } = gui_test_app;
  const geometry = () => main.evaluate(() => ({
    outerWidth,
    outerHeight,
    width: innerWidth,
    height: innerHeight,
    menu: document.getElementById('main-menu-container').getBoundingClientRect().width,
    commandRight: document.getElementById('right-panel').getBoundingClientRect().right,
    status: document.getElementById('status-container').getBoundingClientRect().toJSON()
  }));
  const assertFitted = async bounds => {
    assert.deepEqual([bounds.width, bounds.height], await main.nativeContentSize());
    assert.approx(bounds.menu, bounds.width, 1);
    assert.approx(bounds.commandRight, bounds.width, 1);
    assert.approx(bounds.status.right, bounds.width, 1);
    assert.approx(bounds.status.bottom, bounds.height, 1);
  };
  const original = await geometry();
  await assertFitted(original);
  const width = Math.min(1040, original.width - 140);
  const height = Math.min(740, original.height - 100);
  try {
    await main.resizeViewport(width, height);
    const resized = await geometry();
    assert.equal(resized.width, width);
    assert.equal(resized.height, height);
    assert.ok(resized.outerWidth <= original.outerWidth - 80, JSON.stringify({ original, resized }));
    await assertFitted(resized);
  } finally {
    await main.restoreViewport();
  }
  assert.deepEqual(await geometry(), original);
}, { tags: ['gui', 'native-viewport'], timeout_ms: 30000 });

tests.add('The Command Window startup links match the README', function(assert) {
  const readme = fs.readFileSync(path.join(__dirname, '../../../README.md'), 'utf8');
  const quickLinks = readme.split(/\r?\n/).find(line => line.startsWith('**Quick links:**'));
  const publishedDocs = 'https://pr-dc.com/jslab/doc/';
  const expected = [...quickLinks.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)]
    .map(([, label, url]) => [label, url.replace(/^docs\/documentation\.md/, publishedDocs)]);
  assert.ok(expected.length > 0);
  assert.deepEqual(gui_test_app.welcomeLinks, expected);
}, { tags: ['gui', 'console-startup'] });

tests.add('GUI sandbox runs the reference numerical calculations', async function() {
  const source = fs.readFileSync(path.join(__dirname, '../../sandbox/tests/matlab-numerical-reference.jsl'), 'utf8');
  await PRDC_JSLAB_GUI_TESTER.runCommand(gui_test_app.main, source, 'gui-shared-numerical-reference-verified');
}, scenario);

tests.add('GUI opens a real SQLite database and shows query results', async function() {
  await PRDC_JSLAB_GUI_TESTER.runCommand(gui_test_app.main, `await (async () => {
    const database = await sqlite(":memory:");
    try {
      await database.execute("CREATE TABLE readings (value INTEGER)");
      await database.execute("INSERT INTO readings VALUES (17), (25)");
      const values = table2array(await database.fetch("SELECT SUM(value) FROM readings"));
      if(values[0][0] !== 42) throw Error("Unexpected SQLite result");
    } finally {
      await database.close();
    }
  })();`, 'gui-shared-sqlite-verified');
}, scenario);

tests.add('The workspace activity popup counts a module once and removes it on unload', async function(assert) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const id = 'sandbox-required-modules-num';
  const baseline = await main.evaluate(id => Number(document.getElementById(id).textContent), id);
  const waitForCount = expected => main.waitFor((id, expected) => Number(document.getElementById(id).textContent) === expected,
    'the activity popup shows ' + expected + ' cached modules', 10000, id, expected);
  await command.withWorkspaceDirectory({
    name: 'Create real workspace module files',
    fun: function(assert, directory) {
      const module = pathJoin(directory, 'activity.js');
      const invalid = pathJoin(directory, 'invalid.json');
      assert.equal(writeFile(module, 'module.exports = { value: 42 };'), true);
      assert.equal(writeFile(invalid, '{'), true);
      return { module, invalid };
    },
    workspace_directory: {
      async verify(assert, files) {
        try {
          await command.runWorkspaceTest({
            name: 'Load the same module by both paths and reject the invalid module',
            fun: function(assert, files) {
              const loaded = require(files.module.slice(0, -3));
              assert.equal(loaded.value, 42);
              assert.equal(require(files.module), loaded);
              assert.throws(() => require(files.invalid), error => error.name === 'SyntaxError');
            }
          }, assert, files);
          await main.click('#sandbox-stats-icon');
          await main.waitVisible('#sandbox-stats-popup');
          await waitForCount(baseline + 1);
        } finally {
          await main.click('#command-window-input-container .CodeMirror');
          await main.waitVisible('#sandbox-stats-popup', false);
          await command.runCommand(main, 'unrequire(' + JSON.stringify(files.module) + ');', 'activity-module-unloaded');
        }
        await waitForCount(baseline);
      }
    }
  }, assert);
}, { ...scenario, tags: [...scenario.tags, 'module-activity'] });

tests.add('GUI Help, Info, Settings and Paths open and close from the main window', async function() {
  const { main } = gui_test_app;
  const input = '#command-window-input-container .CodeMirror textarea';
  for(const name of ['help', 'info', 'settings', 'paths']) {
    const menu = '#' + name + '-menu';
    const dialog = '#' + name + '-container';
    const close = '#' + name + '-close';
    try {
      await main.click('#command-window-input-container .CodeMirror');
      await main.waitFocused(input);
      await main.click(menu);
      await main.waitFocused(dialog);
      await main.click(close);
      await main.waitVisible(dialog, false);
      await main.waitFocused(input);
      await main.click(menu);
      await main.waitFocused(dialog);
      await main.press('Escape');
      await main.waitVisible(dialog, false);
      await main.waitFocused(input);
      if(name !== 'paths') {
        await main.evaluate(() => document.activeElement.blur());
        await main.press(name[0], 2);
        await main.waitFocused(dialog);
        await main.press('Escape');
        await main.waitVisible(dialog, false);
      }
    } finally {
      await main.evaluate((dialog, close) => {
        if($(dialog).is(':visible')) document.querySelector(close).click();
      }, dialog, close);
      await main.waitVisible(dialog, false);
    }
  }
  try {
    await main.click('#help-menu');
    await main.waitFocused('#help-container');
    await main.click('#settings-menu');
    await main.waitVisible('#help-container', false);
    await main.waitFocused('#settings-container');
    await main.press('Escape');
    await main.waitVisible('#settings-container', false);
    await main.waitFocused(input);
  } finally {
    if(await main.evaluate(() => $('#settings-container').is(':visible'))) {
      await main.click('#settings-close');
    } else if(await main.evaluate(() => $('#help-container').is(':visible'))) {
      await main.click('#help-close');
    }
    await main.waitVisible('#settings-container', false);
    await main.waitVisible('#help-container', false);
    await main.click('#command-window-input-container .CodeMirror');
  }
}, { ...scenario, tags: [...scenario.tags, 'main-controls'] });

tests.add('Sandbox activity popup shows live work and workspace rows update when it settles', async function(assert) {
  const { main } = gui_test_app;
  const command = PRDC_JSLAB_GUI_TESTER;
  const icon = '#sandbox-stats-icon';
  const popup = '#sandbox-stats-popup';
  const outside = '#command-window-input-container .CodeMirror';
  const row = '#workspace .row[variable="gui_activity_popup_value"]';
  const before = await main.evaluate(() => Number(document.getElementById('sandbox-intervals-num').textContent));
  try {
    await command.runCommand(main, 'var gui_activity_popup_timer = setInterval(() => {}, 60000);',
      'gui-activity-popup-timer-started');
    await main.waitFor(before => Number(document.getElementById('sandbox-intervals-num').textContent) > before,
      'one more workspace interval', 10000, before);
    await main.waitVisible(icon + '.async-busy');
    await main.click(icon);
    await main.waitVisible(popup);
    await main.click(outside);
    await main.waitVisible(popup, false);
    const changes = main.evaluate(() => new Promise((resolve, reject) => {
      const intervals = document.getElementById('sandbox-intervals-num');
      const timeouts = document.getElementById('sandbox-timeouts-num');
      const count = Number(timeouts.textContent);
      let intervalWrites = 0;
      const observer = new MutationObserver(records => {
        intervalWrites += records.filter(record => record.target === intervals).length;
        if(Number(timeouts.textContent) > count) {
          clearTimeout(expiration);
          observer.disconnect();
          resolve(intervalWrites);
        }
      });
      const expiration = setTimeout(() => {
        observer.disconnect();
        reject(Error('The Workspace timeout count did not update.'));
      }, 8000);
      observer.observe(intervals, { childList: true });
      observer.observe(timeouts, { childList: true });
    }));
    const [intervalWrites] = await Promise.all([changes, command.runCommand(main,
      'var gui_activity_popup_timeout = setTimeout(() => {}, 60000);', 'gui-activity-popup-timeout-started')]);
    assert.equal(intervalWrites, 0, 'Changing the timeout count redrew the unchanged interval count.');

    const promises = await main.evaluate(() => Number(document.getElementById('sandbox-promises-num').textContent));
    await command.runCommand(main, [
      'var gui_activity_popup_value = 1;',
      'var gui_activity_popup_gate = new Promise(resolve => { globalThis.gui_activity_popup_resume = resolve; });',
      'var gui_activity_popup_callback = setTimeout(async () => { await gui_activity_popup_gate; gui_activity_popup_value = "finished"; }, 0);'
    ].join('\n'), 'gui-activity-popup-promise-started');
    await main.waitFor((row, promises) => document.querySelector(row)?.children[1].textContent === 'number' &&
      Number(document.getElementById('sandbox-promises-num').textContent) > promises,
      'a pending promise and its existing numeric row', 10000, row, promises);
    await main.evaluate(row => { document.querySelector(row).dataset.guiActivityOwned = 'true'; }, row);
    await command.runCommand(main, 'gui_activity_popup_resume();', 'gui-activity-popup-promise-released');
    await main.waitFor((row, promises) => document.querySelector(row)?.children[1].textContent === 'string' &&
      Number(document.getElementById('sandbox-promises-num').textContent) === promises,
      'the promise settles and the row changes type', 10000, row, promises);
    assert.equal(await main.evaluate(row => document.querySelector(row).dataset.guiActivityOwned, row), 'true');
  } finally {
    if(await main.evaluate(popup => $(popup).is(':visible'), popup)) await main.click(outside);
    await command.runCommand(main,
      'if(typeof gui_activity_popup_timer !== "undefined") clearInterval(gui_activity_popup_timer); delete globalThis.gui_activity_popup_timer;\n' +
      'if(typeof gui_activity_popup_timeout !== "undefined") clearTimeout(gui_activity_popup_timeout); delete globalThis.gui_activity_popup_timeout;\n' +
      'if(typeof gui_activity_popup_callback !== "undefined") clearTimeout(gui_activity_popup_callback);\n' +
      'globalThis.gui_activity_popup_resume?.(); if(typeof gui_activity_popup_gate !== "undefined") await gui_activity_popup_gate;\n' +
      'delete globalThis.gui_activity_popup_resume; delete globalThis.gui_activity_popup_gate; delete globalThis.gui_activity_popup_callback;\n' +
      'delete globalThis.gui_activity_popup_value;',
      'gui-activity-popup-timer-cleared');
    await main.waitFor(before => Number(document.getElementById('sandbox-intervals-num').textContent) === before,
      'the Workspace interval count is restored', 10000, before);
  }
}, { ...scenario, tags: [...scenario.tags, 'main-controls', 'activity-popup'] });
