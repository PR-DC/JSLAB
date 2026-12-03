/**
 * @file Figure menu and serial-terminal renderer controls
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for gui auxiliary windows test fixtures.
 */
class PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER {

  /**
   * Connects the real figure controller to its fixture window.
   * @param {Object} f Fixture.
   * @returns {Promise<Object>} Figure instance.
   */
  static async figure(f) {
    const { PRDC_JSLAB_LIB_FIGURES } = f.load(path.join(root, 'js/sandbox/figures.js'));
    const lifetime = new AbortController();
    const win = { ready: Promise.resolve(), context: f.window, _closedSignal: () => lifetime.signal };
    const jsl = { app_path: root, inter: {
      lang: { string: () => 'Fixture figure closed' },
      windows: { openWindow: () => 1, open_windows: { 1: win } },
      plotter: { updatePlotLayout: id => f.calls.push(['figure', 'reset', id]) }
    } };
    const figures = jsl.inter.figures = new PRDC_JSLAB_LIB_FIGURES(jsl);
    figures.saveFigureDialog = id => f.calls.push(['figure', 'save', id]);
    f.figure_runtime = jsl;
    const result = figures.getFigure(figures.figure(1));
    await result.ready;
    result.plot = { fid: 1 };
    return result;
  }

  /**
   * Connects real serial-terminal UI wiring to an in-memory serial transport.
   * @param {Object} f Fixture.
   * @returns {Promise<Object>} Terminal controller.
   */
  static async serial(f) {
    f.window.PRDC_JSLAB_TERMINAL_BUFFER = f.load(path.join(root, 'js/other-shared/terminal-buffer.js')).PRDC_JSLAB_TERMINAL_BUFFER;
    f.window.terminal = f.load(path.join(root, 'js/windows/serial-terminal.js'), ['terminal']).terminal;
    f.window.setTitle = function() {};
    f.window.setSize = function() {};
    const lifetime = new AbortController();
    var host = {
      ready: Promise.resolve(), context: f.window, addUI() {}, addScript() {}, _updateLanguage() {},
      _closedSignal: () => lifetime.signal,
      _rejectClosed: () => lifetime.abort(),
      close: () => jsl.inter.windows._closedWindow(1),
      onClosed() {}
    };
    var jsl = { awaitResource: pending => pending, addForCleanup: () => {}, inter: {
      lang: f.window.language, time: { getDateTimeStr: () => 'test' },
      env: { error: message => f.calls.push(['serial error', message]),
        showSaveDialog: async () => f.serialSaveDialog ? f.serialSaveDialog() : ({ filePath: 'serial.log' }),
        writeFileSync: (file, content) => f.files.set(file, content) }
    } };
    jsl.inter.windows = new PRDC_JSLAB_LIB_WINDOWS(jsl);
    jsl.inter.windows.openWindow = () => 1;
    jsl.inter.windows.open_windows[1] = host;
    var { PRDC_JSLAB_LIB_FILE_SYSTEM } = f.load(path.join(root, 'js/sandbox/file-system.js'));
    jsl.inter.file_system = new PRDC_JSLAB_LIB_FILE_SYSTEM(jsl);
    var { PRDC_JSLAB_LIB_SERIAL_DEVICE } = f.load(path.join(root, 'js/sandbox/serial-device.js'));
    var device = new PRDC_JSLAB_LIB_SERIAL_DEVICE(jsl);
    jsl.inter.env.SerialPort =

      /**
       * Models a serial port used by the terminal in this fixture.
       */
      class extends EventEmitter {

        /**
         * Records the port opened by the real serial device controller.
         */
        constructor() {
          super();
          this.isOpen = true;
          f.serial_port = this;
        }

        /**
         * Closes the transport and notifies listeners.
         * @returns {void}
         */
        close() {
          this.isOpen = false;
          this.emit('close');
        }

        /**
         * Records outgoing serial input.
         * @param {*} value Serial payload.
         * @returns {void}
         */
        write(value) {
          f.calls.push(['serial', value]);
        }
      };
    f.closeSerialWindow = () => jsl.inter.windows._closedWindow(1);
    await device.openSerialTerminal('TEST_PORT', 9600);
    return f.window.terminal;
  }
}

const path = require('path');
const { EventEmitter } = require('node:events');
const { PRDC_JSLAB_LIB_WINDOWS } = require('../../sandbox/windows');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { guiTest } = require('../../dev/component-test-utils');
const { root } = require('../../dev/gui-test-fixture');
var tests = new PRDC_JSLAB_TESTS();
// These scenarios require their isolated GUI runner; ordinary module tests stay headless.
if(!globalThis.__JSLAB_GUI_COMPONENT__) {
  exports.MODULE_TESTS = tests;
  return;
}


for(const [selector, attr, value] of [
  ['#zoom-menu', 'dragmode', 'zoom'], ['#zoom-in-menu', 'zoom', 'in'],
  ['#zoom-out-menu', 'zoom', 'out'], ['#pan-menu', 'dragmode', 'pan'],
  ['#rotate-menu', 'dragmode', 'orbit'], ['#fit-menu', 'zoom', 'auto'],
  ['#pan-menu-3d', 'scene.dragmode', 'pan'], ['#rotate-menu-3d', 'scene.dragmode', 'orbit'],
  ['#fit-menu-3d', 'resetDefault', null]
]) {
  guiTest(tests, 'figure', 'figure ' + selector + ' forwards to the plotting control', [selector], async function(assert, f) {
    await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.figure(f);
    var clicked = 0;
    var target = f.document.createElement('button');
    target.setAttribute('data-attr', attr);
    if(value) {
      target.setAttribute('data-val', value);
    }
    target.addEventListener('click', () => clicked++);
    f.query('#figure-content').appendChild(target);
    f.click(selector);
    assert.equal(clicked, 1);
  });
}
for(const [selector, action] of [['#save-as-menu', 'save'], ['#reset-menu', 'reset'], ['#reset-menu-3d', 'reset']]) {
  guiTest(tests, 'figure', 'figure ' + selector + ' requests ' + action, [selector], async function(assert, f) {
    await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.figure(f);
    f.click(selector);
    assert.deepEqual(f.calls.at(-1), ['figure', action, 1]);
  });
}

guiTest(tests, 'figure', 'figure save reports an export error while the owner is current', [], async function(assert, f) {
  await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.figure(f);
  const { inter } = f.figure_runtime;
  const errors = [];
  inter.env = { error: (...args) => errors.push(args) };
  let fail;
  inter.figures.saveFigureDialog = () => new Promise((_resolve, reject) => { fail = reject; });
  f.click('#save-as-menu');
  fail(Error('Export failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(errors, [['Error: Export failed', false]]);
  f.click('#save-as-menu');
  delete inter.figures.open_figures[1];
  fail(Error('Retired export failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(errors, [['Error: Export failed', false]]);
});

guiTest(tests, 'figure', 'closing an animated figure restores its Plotly drawing methods', [], function(assert, f) {
  const { PRDC_JSLAB_PLOT_MESH_ANIMATION } = f.load(path.join(root, 'js/windows/plot-mesh-animation.js'),
    ['PRDC_JSLAB_PLOT_MESH_ANIMATION']);
  f.window.PRDC_JSLAB_PLOT_MESH_ANIMATION = PRDC_JSLAB_PLOT_MESH_ANIMATION;
  f.window.Plotly = { version: '3.3.0' };
  const { plot } = f.load(path.join(root, 'js/windows/plot.js'), ['plot']);
  const draw = () => {};
  const mesh = { draw, drawTransparent: draw, drawPick: draw };
  const linear = { type: 'linear' };
  plot.plot_cont = Object.assign(f.document.createElement('div'), {
    data: [{ uid: 'mesh' }],
    _fullData: [{ uid: 'mesh' }],
    _fullLayout: { scene: { _scene: {
      fullSceneLayout: { xaxis: linear, yaxis: linear, zaxis: linear },
      traces: { mesh: { mesh } }
    } } }
  });
  assert.equal(plot.initMeshAnimation(() => []), true);
  assert.notEqual(mesh.draw, draw);
  f.window.dispatchEvent(new f.window.Event('beforeunload'));
  assert.equal(mesh.draw, draw);
  assert.equal(mesh.drawTransparent, draw);
  assert.equal(mesh.drawPick, draw);
});

guiTest(tests, 'figure', 'figure menu opens, closes outside and supports hiding', ['#figure-menu-button'], async function(assert, f) {
  var controller = await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.figure(f);
  f.click('#figure-menu-button');
  assert.equal(f.query('#figure-menu-container').classList.contains('active'), true);
  f.document.body.click();
  assert.equal(f.query('#figure-menu-container').classList.contains('active'), false);
  controller.hideMenu();
  assert.equal(f.visible('#figure-menu-button'), false);
  controller.showMenu();
  assert.equal(f.visible('#figure-menu-button'), true);
});

guiTest(tests, 'figure', 'closing a figure cancels the pending menu hover timeout', [], async function(assert, f) {
  const controller = await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.figure(f);
  const menu = f.query('#figure-menu-container');
  const inter = f.figure_runtime.inter;
  let pending;
  inter.setTimeout = callback => {
    pending = callback;
    return 1;
  };
  inter.clearTimeout = id => {
    assert.equal(id, 1);
    pending = undefined;
  };
  menu.dispatchEvent(new f.window.MouseEvent('mouseenter'));
  menu.dispatchEvent(new f.window.MouseEvent('mouseleave'));
  assert.equal(typeof pending, 'function');
  controller.plot = undefined;
  controller._rejectClosed();
  assert.equal(pending, undefined);
});

guiTest(tests, 'leaflet', 'unloading the map window removes its Leaflet map exactly once', [], function(assert, f) {
  const { map_view } = f.load(path.join(root, 'js/windows/map-view.js'), ['map_view']);
  const tile = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
  const map = map_view.createLeaflet('map-cont', [0, 0], 1, tile);
  let unloads = 0;
  map.on('unload', () => { unloads++; });
  f.window.dispatchEvent(new f.window.Event('beforeunload'));
  f.window.__JSLAB_RENDERER_CLOSE__();
  assert.equal(unloads, 1);
  assert.equal(f.query('#map-cont').children.length, 0);
  assert.equal(map_view.createLeaflet('map-cont', [0, 0], 1, tile), false);
});


for(const method of ['button', 'enter']) {
  guiTest(tests, 'serial_terminal', 'serial input sends via ' + method, ['#send-button', '#message-input'], async function(assert, f) {
    await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f);
    f.input('#message-input', 'outgoing');
    if(method === 'button') {
      f.click('#send-button');
    } else {
      f.key('#message-input', 'Enter');
    }
    assert.deepEqual(f.calls.at(-1), ['serial', 'outgoing']);
    assert.equal(f.query('#message-input').value, '');
  });
}
guiTest(tests, 'serial_terminal', 'serial terminal displays incoming text literally and preserves the saved log', [], async function(assert, f) {
  const terminal = await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f);
  const message = '<strong>ready</strong> & waiting';
  terminal.setWriteTimestamps(false);
  try {
    f.serial_port.emit('data', Buffer.from(message));
    assert.equal(terminal.messages.querySelector('strong'), null);
    assert.ok(terminal.messages.textContent.includes(message));
    assert.equal(terminal.getLog(), message + '\r\n');
  } finally {
    f.closeSerialWindow();
  }
});

guiTest(tests, 'serial_terminal', 'serial terminal reports live errors and closes a port that opens after its window closes', [], async function(assert, f) {
  await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f);
  f.serial_port.emit('error', new Error('live error'));
  f.serial_port.isOpen = false;
  f.closeSerialWindow();
  f.serial_port.emit('error', new Error('late error'));
  f.serial_port.isOpen = true;
  f.serial_port.emit('open');
  assert.equal(f.serial_port.isOpen, false);
  assert.deepEqual(f.calls.filter(call => call[0] === 'serial error'), [['serial error', 'Error: live error']]);
});

for(const [selector, property] of [['#timestamp', 'show_timestamp'], ['#autoscroll', 'autoscroll']]) {
  guiTest(tests, 'serial_terminal', 'serial ' + selector + ' toggles its state', [selector], async function(assert, f) {
    var terminal = await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f), original = terminal[property];
    f.click(selector);
    assert.equal(terminal[property], !original);
    f.click(selector);
    assert.equal(terminal[property], original);
  });
}
for(const name of ['settings', 'log']) {
  guiTest(tests, 'serial_terminal', 'serial ' + name + ' opens and closes', ['#' + name, '#' + name + '-dialog .options-close'], async function(assert, f) {
    await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f);
    f.click('#' + name);
    assert.equal(f.visible('#' + name + '-dialog'), true);
    f.click('#' + name + '-dialog .options-close');
    assert.equal(f.visible('#' + name + '-dialog'), false);
  });
  guiTest(tests, 'serial_terminal', 'serial ' + name + ' closes with Escape', [], async function(assert, f) {
    await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f);
    f.click('#' + name);
    f.key('#' + name + '-dialog', 'Escape');
    assert.equal(f.visible('#' + name + '-dialog'), false);
  });
}
guiTest(tests, 'serial_terminal', 'serial message limit applies the minimum', ['#N-messages-max', '#settings-dialog .change-settings'], async function(assert, f) {
  var terminal = await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f);
  f.click('#settings');
  f.input('#N-messages-max', '1');
  f.click('#settings-dialog .change-settings');
  assert.equal(terminal.N_messages_max, terminal.min_messages_max);
});
guiTest(tests, 'serial_terminal', 'serial log checkbox and export affect the saved log', ['#write-timestamps', '#save-log'], async function(assert, f) {
  var terminal = await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f);
  terminal.addMessage('', 'received');
  f.click('#log');
  f.click('#write-timestamps');
  assert.equal(terminal.write_timestamps, false);
  f.click('#save-log');
  await f.tick();
  assert.ok(f.files.get('serial.log').includes('received'));
});
guiTest(tests, 'serial_terminal', 'serial log keeps continuous input intact across display rows', ['#save-log'], async function(assert, f) {
  const terminal = await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f);
  terminal.message_merge_interval_ms = Number.MAX_SAFE_INTEGER;
  terminal.message_buffer.get_timestamp = () => '12:34:56';
  const chunk = 'x'.repeat(1024);
  for(let i = 0; i < 20; i++) terminal.addMessage('', chunk);
  terminal.addMessage('', 'next message', undefined, false);
  assert.ok(terminal.log.length > 2);
  const continuous = chunk.repeat(20);
  assert.ok(terminal.getLog() === '[12:34:56] ' + continuous + '\r\n[12:34:56] next message\r\n',
    'A display row split altered the timestamped log');
  terminal.setWriteTimestamps(false);
  f.click('#save-log');
  await f.tick();
  assert.ok(f.files.get('serial.log') === continuous + '\r\nnext message\r\n',
    'A display row split altered the saved log');
});

guiTest(tests, 'serial_terminal', 'serial log export is cancelled when the terminal closes during the save dialog', ['#save-log'], async function(assert, f) {
  const terminal = await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f);
  terminal.addMessage('', 'captured before close');
  let select;
  f.serialSaveDialog = () => new Promise(resolve => { select = resolve; });
  f.click('#save-log');
  assert.equal(f.files.has('serial.log'), false);
  f.closeSerialWindow();
  terminal.getLog = () => { throw Error('Window is closed'); };
  select({ filePath: 'serial.log' });
  await f.tick();
  assert.equal(f.files.has('serial.log'), false);
});
guiTest(tests, 'serial_terminal', 'serial clear and to-bottom update output and input focus', ['#clear', '#to-bottom'], async function(assert, f) {
  var terminal = await PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial(f);
  terminal.addMessage('', 'transient');
  f.click('#clear');
  assert.equal(f.query('#messages-container').textContent.includes('transient'), false);
  f.click('#to-bottom');
  assert.equal(f.document.activeElement, f.query('#message-input'));
});

exports.MODULE_TESTS = tests;
exports.figure = PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.figure;
exports.serial = PRDC_JSLAB_WINDOWS_TESTS_GUI_AUXILIARY_WINDOWS_TEST_HELPER.serial;
