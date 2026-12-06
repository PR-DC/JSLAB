/**
 * @file Delivers real browser file handles to the figure import picker
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');

/**
 * Holds two open picker results and allows subsequent selections of a real figure file.
 * @param {Object} app Isolated browser application.
 * @param {Function} restore Registers fixture cleanup.
 * @returns {Promise<string>} Picker channel and selected filename.
 */
async function installFigureOpenPicker(app, restore) {
  const name = 'jslab-gui-figure-import-' + randomUUID() + '.json';
  restore(() => app.main.evaluate(async name => { await globalThis[name]?.(); }, name));
  await app.main.evaluate(async name => {
    const root = await navigator.storage.getDirectory();
    const original = Object.getOwnPropertyDescriptor(globalThis, 'showOpenFilePicker');
    const channel = new BroadcastChannel(name);
    const pending = [];
    let active = true;
    globalThis[name] = async () => {
      active = false;
      pending.forEach(release => release(false));
      channel.close();
      if(original) Object.defineProperty(globalThis, 'showOpenFilePicker', original);
      else delete globalThis.showOpenFilePicker;
      try {
        await root.removeEntry(name);
      } catch(error) {
        if(error.name !== 'NotFoundError') throw error;
      } finally {
        delete globalThis[name];
      }
    };
    const handle = await root.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify({ data: [{ x: [0, 1], y: [5, 8] }], layout: { title: { text: 'Imported figure' } } }));
    await writable.close();
    channel.onmessage = event => {
      if(event.data === 'release') pending.forEach((release, index) => release(index === 1));
    };
    globalThis.showOpenFilePicker = async () => {
      if(pending.length < 2) {
        const failed = await new Promise(resolve => {
          pending.push(resolve);
          channel.postMessage({ state: 'requested', index: pending.length });
        });
        if(!active) throw new DOMException('Figure picker closed', 'AbortError');
        channel.postMessage({ state: 'delivered', failed });
        if(failed) throw new DOMException('Late figure picker failed', 'NotReadableError');
      }
      return [handle];
    };
  }, name);
  return name;
}

exports.installFigureOpenPicker = installFigureOpenPicker;
