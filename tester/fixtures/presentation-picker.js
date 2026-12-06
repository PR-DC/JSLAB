/**
 * @file Browser directory picker delivery for Presentation GUI tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');

/**
 * Supplies one canceled selection and one deferred browser directory handle.
 * @param {Object} app Isolated browser application.
 * @param {Function} restore Registers fixture cleanup.
 * @returns {Promise<string>} Fixture channel and directory name.
 */
async function installPresentationPicker(app, restore) {
  const name = 'jslab-gui-picker-' + randomUUID();
  restore(() => app.main.evaluate(async name => { await globalThis[name]?.(); }, name));
  await app.main.evaluate(async name => {
    const root = await navigator.storage.getDirectory();
    const original = Object.getOwnPropertyDescriptor(globalThis, 'showDirectoryPicker');
    const channel = new BroadcastChannel(name);
    let release, calls = 0;
    globalThis[name] = async () => {
      release?.();
      channel.close();
      if(original) Object.defineProperty(globalThis, 'showDirectoryPicker', original);
      else delete globalThis.showDirectoryPicker;
      try {
        await root.removeEntry(name, { recursive: true });
      } catch(error) {
        if(error.name !== 'NotFoundError') throw error;
      } finally {
        delete globalThis[name];
      }
    };
    const folder = await root.getDirectoryHandle(name, { create: true });
    const file = await folder.getFileHandle('index.html', { create: true });
    const writer = await file.createWritable();
    await writer.write('<!doctype html><title>Selected presentation</title>');
    await writer.close();

    channel.onmessage = event => {
      if(event.data === 'release') release?.();
    };
    globalThis.showDirectoryPicker = async () => {
      if(++calls === 1) throw new DOMException('Directory selection canceled', 'AbortError');
      await new Promise(resolve => {
        release = resolve;
        channel.postMessage('requested');
      });
      channel.postMessage('released');
      return folder;
    };
  }, name);
  return name;
}

exports.installPresentationPicker = installPresentationPicker;
