/**
 * @file Isolated clipboard for GUI tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');

/** Supplies a private clipboard while running real Editor and workspace commands. */
class PRDC_JSLAB_GUI_TEST_CLIPBOARD {

  /**
   * Installs the clipboard fixture in the real Editor window.
   * @param {Object} app Tester clients for the main window and Editor.
   * @param {Function} restore Registers cleanup before the override is installed.
   * @returns {Promise<void>} Completion of clipboard setup.
   */
  static async install({ main, editor }, restore) {
    await main.click('#editor-menu');
    await editor.waitFor(() => !!globalThis.win_editor, 'Editor ready');
    const key = 'jslab-test-editor-clipboard-' + randomUUID();
    if(globalThis.gui_desktop) {
      const control = (action, text) => main.evaluate((action, key, text) =>
        require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_TEST_EDITOR_CLIPBOARD', action, key, text), action, key, text);
      restore(() => control('stop'));
      await control('start');
      return { readText: () => control('read'), writeText: text => control('write', text) };
    }
    restore(() => editor.evaluate(key => globalThis[key]?.restore(), key));
    await editor.evaluate(key => {
      let content = '';
      const private_clipboard = {
        readText() { return content; },
        writeText(value) { content = value; }
      };
      const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      globalThis[key] = { ...private_clipboard, restore() {
        if(previous) Object.defineProperty(navigator, 'clipboard', previous);
        else delete navigator.clipboard;
        delete globalThis[key];
      } };
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: private_clipboard });
    }, key);
    return {
      readText: () => editor.evaluate(key => globalThis[key].readText(), key),
      writeText: value => editor.evaluate((key, value) => globalThis[key].writeText(value), key, value)
    };
  }

  /** Controls the native clipboard in the isolated desktop test process. */
  static installEditorHost(ipcMain, clipboard) {
    let active;
    ipcMain.handle('JSLAB_DESKTOP_TEST_EDITOR_CLIPBOARD', (event, action, key, text) => {
      if(!event.sender.getURL().endsWith('/main.html') || event.senderFrame !== event.sender.mainFrame) {
        throw Error('Expected the isolated main window');
      }
      if(action === 'start') {
        if(active) throw Error('An Editor clipboard fixture is already active');
        const original = { readText: clipboard.readText, writeText: clipboard.writeText };
        let content = '';
        active = { key, original };
        clipboard.readText = () => content;
        clipboard.writeText = value => { content = value; };
      } else if(active?.key === key) {
        if(action === 'read') return clipboard.readText();
        if(action === 'write') clipboard.writeText(text);
        if(action === 'stop') {
          Object.assign(clipboard, active.original);
          active = undefined;
        }
      }
    });
  }

  /**
   * Installs a private workspace clipboard at the native or browser boundary.
   * @param {Object} app Visible application.
   * @param {Function} restore Registers cleanup.
   * @returns {Promise<Object>} Workspace fixture.
   */
  static async installWorkspace({ main }, restore) {
    const key = 'jslab-test-workspace-clipboard-' + randomUUID();
    const desktop = Boolean(globalThis.gui_desktop);
    if(desktop) {
      const control = action => main.evaluate((action, key) =>
        require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_TEST_CLIPBOARD', action, key), action, key);
      restore(() => control('stop'));
      await control('start');
    } else {
      restore(() => main.evaluate(key => globalThis[Symbol.for(key)]?.(), key));
      await main.evaluate(key => {
        const slot = Symbol.for(key);
        const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
        const previous_copy = Object.getOwnPropertyDescriptor(document, 'execCommand');
        const original_copy = document.execCommand;
        const channel = new BroadcastChannel(key);
        const replies = [];
        globalThis[slot] = () => {
          for(const { resolve } of replies) resolve();
          if(previous) Object.defineProperty(navigator, 'clipboard', previous);
          else delete navigator.clipboard;
          if(previous_copy) Object.defineProperty(document, 'execCommand', previous_copy);
          else delete document.execCommand;
          channel.close();
          delete globalThis[slot];
        };
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
          writeText(text) {
            return new Promise((resolve, reject) => {
              const index = replies.push({ resolve, reject }) - 1;
              channel.postMessage({ index, text });
            });
          }
        } });
        document.execCommand = function(command, ...args) {
          if(command === 'copy') {
            channel.postMessage({ fallback: true });
            return true;
          }
          return Reflect.apply(original_copy, this, [command, ...args]);
        };
        channel.onmessage = ({ data }) => {
          const reply = replies[data.index];
          if(data.deny) reply?.reject(new DOMException('JSLAB test clipboard permission denied', 'NotAllowedError'));
          else reply?.resolve();
        };
      }, key);
    }
    return { run: withWorkspaceClipboard, args: [key, desktop] };
  }

  /**
   * Registers the native clipboard boundary for the isolated Electron test host.
   * @param {Object} ipcMain Electron main-process IPC.
   * @param {Object} clipboard Electron clipboard API.
   * @returns {void}
   */
  static installWorkspaceHost(ipcMain, clipboard) {
    let session;
    ipcMain.handle('JSLAB_DESKTOP_TEST_CLIPBOARD', (event, action, key, index, deny) => {
      const url = new URL(event.sender.getURL());
      if(event.senderFrame !== event.sender.mainFrame) throw Error('Expected a test window');
      if(url.pathname.endsWith('/main.html')) {
        if(action === 'start') {
          if(session) throw Error('A private clipboard is already active');
          const previous = Object.getOwnPropertyDescriptor(clipboard, 'writeText');
          const writes = [];
          const restore = () => {
            for(const { resolve } of writes) resolve();
            if(previous) Object.defineProperty(clipboard, 'writeText', previous);
            else delete clipboard.writeText;
            session = undefined;
          };
          session = { key, writes, restore };
          Object.defineProperty(clipboard, 'writeText', {
            ...(previous || { configurable: true, writable: true }),
            value: text => new Promise((resolve, reject) => { writes.push({ text, resolve, reject }); })
          });
          return;
        }
        if(action === 'stop' && session?.key === key) session.restore();
        return;
      }
      if(!url.pathname.endsWith('/sandbox.html') || session?.key !== key) throw Error('Expected the isolated workspace');
      const write = session.writes[index];
      if(action === 'read') return write?.text;
      if(action === 'release' && write) {
        if(deny) write.reject(Error('JSLAB test clipboard write denied'));
        else write.resolve();
      }
    });
  }
}

/**
 * Exposes test-owned clipboard delivery without writing to the system clipboard.
 * @param {Object} assert Workspace assertions.
 * @param {Function} run Scenario using the clipboard.
 * @param {string} key Fixture identifier.
 * @param {boolean} desktop Whether writes go to Electron's native clipboard.
 * @returns {Promise<void>} Scenario completion.
 */
const withWorkspaceClipboard = async function(assert, run, key, desktop) {
  if(desktop) {
    const { ipcRenderer } = require('electron');
    const control = (action, index, deny) => ipcRenderer.invoke('JSLAB_DESKTOP_TEST_CLIPBOARD', action, key, index, deny);
    return run(assert, {
      requested: index => assert.waitFor(() => control('read', index), 'native clipboard write ' + index),
      release: (index, deny = false) => control('release', index, deny),
      waitForFallback: () => true
    });
  }
  const writes = [];
  let fallback = false;
  const channel = new BroadcastChannel(key);
  channel.onmessage = ({ data }) => {
    if(data.fallback) fallback = true;
    else writes[data.index] = data.text;
  };
  try {
    await run(assert, {
      requested: index => assert.waitFor(() => writes[index], 'clipboard write ' + index),
      release: (index, deny = false) => channel.postMessage({ index, deny }),
      waitForFallback: () => assert.waitFor(() => fallback, 'the browser clipboard fallback')
    });
  } finally {
    channel.close();
  }
};

exports.PRDC_JSLAB_GUI_TEST_CLIPBOARD = PRDC_JSLAB_GUI_TEST_CLIPBOARD;
