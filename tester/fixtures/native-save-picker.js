/**
 * @file Isolated native file save picker for live desktop GUI scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const path = require('node:path');
const { randomUUID } = require('node:crypto');
const channel = 'JSLAB_GUI_TEST_NATIVE_SAVE_PICKER';

/**
 * Installs controls for selecting files within the isolated desktop profile.
 * @param {Object} ipcMain Electron main-process IPC.
 * @param {Object} dialog Electron dialog service.
 * @param {string} profile Isolated desktop profile.
 * @returns {void}
 */
function installNativeSavePickerHost(ipcMain, dialog, profile) {
  let active;
  const original = dialog.showSaveDialog;
  ipcMain.handle(channel, (event, action, name, type = 'terminal') => {
    if(action === 'start' && event.sender.getURL().endsWith('/main.html')) {
      if(active || !/^jslab-gui-save-[\w-]+$/.test(name) || !['terminal', 'recording'].includes(type)) {
        throw Error('Invalid native GUI save fixture');
      }
      const current = active = { name, requests: [] };
      dialog.showSaveDialog = (...args) => {
        const options = args.at(-1);
        const matches = type === 'terminal' ? /^terminal_.*\.log$/.test(options?.defaultPath || '') :
          options?.filters?.some(filter => filter.extensions?.includes('webm'));
        if(!matches) return original.apply(dialog, args);
        const extension = type === 'terminal' ? '.log' : '.webm';
        const filePath = path.join(profile, name + '-' + (current.requests.length + 1) + extension);
        return new Promise(resolve => current.requests.push({ filePath, resolve }));
      };
      return;
    }
    if(action === 'stop' && event.sender.getURL().endsWith('/main.html')) {
      if(active?.name !== name) return;
      for(const { resolve } of active.requests) resolve({ canceled: true });
      dialog.showSaveDialog = original;
      active = undefined;
      return;
    }
    if(!active || active.name !== name) throw Error('Unknown native GUI save fixture');
    if(!event.sender.getURL().endsWith('/sandbox.html')) throw Error('Expected the test workspace window');
    if(action === 'paths') return active.requests.map(request => request.filePath);
    if(action === 'select') {
      const request = active.requests.at(-1);
      request.resolve({ canceled: false, filePath: request.filePath });
      return request.filePath;
    }
    throw Error('Unknown native GUI save action');
  });
}

/**
 * Selects an isolated native picker for one scenario.
 * @param {Object} app Isolated GUI application.
 * @param {Function} restore Registers cleanup.
 * @param {string} [type='terminal'] Application dialog handled by this scenario.
 * @returns {Promise<string>} Fixture key used by test commands.
 */
async function installNativeSavePicker(app, restore, type = 'terminal') {
  const name = 'jslab-gui-save-' + randomUUID();
  const invoke = (action, name, channel, type) => require('electron').ipcRenderer.invoke(channel, action, name, type);
  restore(() => app.main.evaluate(invoke, 'stop', name, channel));
  await app.main.evaluate(invoke, 'start', name, channel, type);
  return name;
}

exports.installNativeSavePickerHost = installNativeSavePickerHost;
exports.installNativeSavePicker = installNativeSavePicker;
