/**
 * @file Delivers a real browser file handle to the figure save picker
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

/**
 * Holds the first picker result and supplies a real writable handle for subsequent saves.
 * @param {Object} app Isolated browser application.
 * @param {Function} restore Registers fixture cleanup.
 * @param {boolean|string} [hold_writer=false] Hold stream delivery, or pass "write" to hold the first write.
 * @param {string} [extension='json'] Extension of the isolated test file.
 * @returns {Promise<string>} Fixture channel and output filename.
 */
async function installFigureSavePicker(app, restore, hold_writer = false, extension = 'json') {
  const name = 'jslab-gui-figure-picker-' + randomUUID() + '.' + extension;
  restore(() => app.main.evaluate(async name => { await globalThis[name]?.(); }, name));
  await app.main.evaluate(async (name, hold_writer) => {
    const root = await navigator.storage.getDirectory();
    const original = Object.getOwnPropertyDescriptor(globalThis, 'showSaveFilePicker');
    const channel = new BroadcastChannel(name);
    const anchor = HTMLAnchorElement.prototype;
    const click = anchor.click;
    const click_descriptor = Object.getOwnPropertyDescriptor(anchor, 'click');
    let active = true;
    let first = true, release, held;
    globalThis[name] = async () => {
      active = false;
      release?.();
      await held?.catch(() => {});
      channel.close();
      if(original) Object.defineProperty(globalThis, 'showSaveFilePicker', original);
      else delete globalThis.showSaveFilePicker;
      if(click_descriptor) Object.defineProperty(anchor, 'click', click_descriptor);
      else delete anchor.click;
      try {
        await root.removeEntry(name);
      } catch(error) {
        if(error.name !== 'NotFoundError') throw error;
      } finally {
        delete globalThis[name];
      }
    };
    const handle = await root.getFileHandle(name, { create: true });
    anchor.click = function(...params) {
      if(this.download === name) channel.postMessage('download');
      return click.apply(this, params);
    };
    channel.onmessage = event => {
      if(event.data === 'release' || event.data === 'fail') release?.(event.data === 'fail');
    };
    if(hold_writer) {
      const create = handle.createWritable.bind(handle);
      handle.createWritable = (...params) => {
        if(!first) return create(...params);
        first = false;
        held = (async () => {
          const writer = await create(...params);
          const abort = writer.abort.bind(writer);
          if(hold_writer === 'write') {
            const write = writer.write.bind(writer);
            writer.abort = async (...args) => {
              await abort(...args);
              if(active) channel.postMessage('aborted');
            };
            writer.write = (...args) => {
              held = (async () => {
                const failed = await new Promise(resolve => {
                  release = resolve;
                  channel.postMessage('writing');
                });
                if(failed) throw Error('JSLAB test figure file write failed');
                return write(...args);
              })().finally(() => {
                if(active) channel.postMessage('write-settled');
              });
              return held;
            };
            return writer;
          }
          const failed = active && await new Promise(resolve => {
            release = resolve;
            channel.postMessage('opened');
          });
          if(!active || failed) {
            await abort();
            if(active) channel.postMessage('failed');
            throw new DOMException('Browser file writer delivery failed', 'AbortError');
          }
          writer.abort = async (...params) => {
            await abort(...params);
            if(active) channel.postMessage('aborted');
          };
          return writer;
        })();
        return held;
      };
    }
    globalThis.showSaveFilePicker = async () => {
      if(first && !hold_writer) {
        first = false;
        await new Promise(resolve => {
          release = resolve;
          channel.postMessage('requested');
        });
        if(active) channel.postMessage('released');
      }
      return handle;
    };
  }, name, hold_writer);
  return name;
}

exports.installFigureSavePicker = installFigureSavePicker;

/** Holds a browser save and observes the real writer's delivery, write, and abort events. */
async function installLocalSaveGate(app, restore, mode) {
  const { main } = app;
  const name = await installFigureSavePicker(app, restore, mode, 'txt');
  const key = name + '-events';
  restore(() => main.evaluate(key => {
    globalThis[key]?.channel.close();
    delete globalThis[key];
  }, key));
  await main.evaluate((name, key) => {
    const channel = new BroadcastChannel(name);
    const events = [];
    globalThis[key] = { channel, events };
    channel.onmessage = ({ data }) => { events.push(data); };
  }, name, key);
  return {
    name,
    wait: event => main.waitFor((key, event) => globalThis[key].events.includes(event),
      'the browser save reports ' + event, 8000, key, event),
    release: () => main.evaluate(key => globalThis[key].channel.postMessage('release'), key),
    events: () => main.evaluate(key => globalThis[key].events, key),
    read: () => main.evaluate(async name => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(name);
      return (await handle.getFile()).text();
    }, name)
  };
}

exports.installLocalSaveGate = installLocalSaveGate;

/** Holds a real local file write and records any actual browser download in an isolated folder. */
async function installFigureSaveWriteGate(app, restore) {
  const { main } = app;
  const name = await installFigureSavePicker(app, restore, 'write');
  const temp = await fs.realpath(path.resolve(__dirname, '../../temp'));
  const directory = await fs.mkdtemp(path.join(temp, 'gui-figure-download-'));
  restore(async () => {
    try {
      await main.evaluate(() => globalThis.__JSLAB_GUI_TEST_DOWNLOAD__(null));
    } finally {
      const target = await fs.realpath(directory);
      if(path.dirname(target) !== temp || !path.basename(target).startsWith('gui-figure-download-')) {
        throw Error('Unexpected GUI download directory');
      }
      await fs.rm(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
  await main.evaluate((directory, name) => globalThis.__JSLAB_GUI_TEST_DOWNLOAD__(directory, name), directory, name);
  return {
    name,
    async readDownload(assert) {
      return await assert.waitFor(async () => {
        try { return await fs.readFile(path.join(directory, name), 'utf8'); }
        catch(error) { if(error.code !== 'ENOENT') throw error; return false; }
      }, 'the browser saves the figure download');
    },
    downloads: () => fs.readdir(directory)
  };
}

exports.installFigureSaveWriteGate = installFigureSaveWriteGate;

/** Observes a browser Save As operation and holds its real local file writer. */
async function installEditorSaveWriter(app, restore) {
  const filename = await installFigureSavePicker(app, restore, true, 'jsl');
  const { main } = app;
  restore(() => main.evaluate(filename => {
    globalThis[filename + '-monitor']?.channel.close();
    delete globalThis[filename + '-monitor'];
  }, filename));
  await main.evaluate(filename => {
    const channel = new BroadcastChannel(filename);
    const state = globalThis[filename + '-monitor'] = { channel, opened: false };
    channel.onmessage = event => { if(event.data === 'opened') state.opened = true; };
  }, filename);
  return {
    waitForWrite: () => main.waitFor(filename => globalThis[filename + '-monitor'].opened,
      'the browser opens the Save As file writer', 8000, filename),
    release: () => main.evaluate(filename => globalThis[filename + '-monitor'].channel.postMessage('release'), filename),
    waitForContents: text => main.waitFor(async (filename, text) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(filename);
      return (await (await handle.getFile()).text()) === text;
    }, 'Save As writes the captured text to the local file', 8000, filename, text)
  };
}

exports.installEditorSaveWriter = installEditorSaveWriter;
