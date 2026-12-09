/**
 * @file Deferred file and directory picker results for the visible GUI suites
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { PRDC_JSLAB_GUI_TESTER } = require('../gui/gui-test-lifecycle');
const ipc_channel = 'JSLAB_GUI_TEST_FILE_PICKER';

/** Registers picker controls in the isolated Electron GUI host. */
function installFilePickerHost(ipcMain, dialog, profile) {
  const originals = Object.fromEntries(['showOpenDialogSync', 'showOpenDialog', 'showSaveDialog', 'showSaveDialogSync']
    .map(method => [method, dialog[method]]));
  let active;
  ipcMain.handle(ipc_channel, async (event, key, command, ...args) => {
    const url = event.sender.getURL();
    if(!/\/(main|sandbox)\.html$/.test(url)) throw Error('Expected a GUI test renderer');
    if(command === 'start' && url.endsWith('/main.html')) {
      const [extension = 'txt', open_extension = 'txt'] = args;
      if(active || !/^jslab-picker-[\w-]+$/.test(key) || ![extension, open_extension].every(value => /^[a-z0-9]+$/.test(value))) {
        throw Error('Invalid GUI file picker request');
      }
      const folder = path.join(profile, key);
      const files = ['first', 'second'].map(name => path.join(folder, name + '.' + open_extension));
      const target = path.join(folder, 'saved.' + extension);
      await fs.mkdir(folder);
      await Promise.all(files.map((file, index) => fs.writeFile(file, ['first file', 'second file'][index])));
      const current = active = { key, requests: [], plans: {}, pending: {}, files, target };
      const select = kind => ({ open: files, directory: [folder], save: target })[kind];
      const makeDialog = (method, saving, sync) => function(...params) {
        const options = params.at(-1);
        const kind = saving ? 'save' : options?.properties?.includes('openDirectory') ? 'directory' : 'open';
        const plan = current.plans[kind];
        const owner = params[0]?.webContents?.getURL();
        const feature = plan?.window && owner?.endsWith('/' + plan.window + '.html');
        if(options?.title !== key && !(plan?.title && options?.title === plan.title) && !feature) {
          return originals[method].apply(this, params);
        }
        const result = plan?.mode || 'select';
        const selected = plan?.destination ? (saving ? plan.destination : [plan.destination]) : select(kind);
        current.requests.push({ kind, sync, options, owner: owner ? path.basename(new URL(owner).pathname) : null });
        if(sync) {
          if(result === 'defer' || result === 'async') return false;
          if(result === 'cancel') return undefined;
          return selected;
        }
        const deliver = accepted => saving ? { canceled: !accepted, filePath: accepted ? selected : undefined } :
          { canceled: !accepted, filePaths: accepted ? selected : [] };
        if(result !== 'defer') return Promise.resolve(result === 'fallback' ? false : deliver(result !== 'cancel'));
        return new Promise((resolve, reject) => {
          current.pending[kind] = (accepted, fail) => {
            delete current.pending[kind];
            if(fail) reject(Error('The selected file became unavailable.'));
            else resolve(deliver(accepted));
          };
        });
      };
      for(const method of Object.keys(originals)) dialog[method] = makeDialog(method, method.includes('Save'), method.endsWith('Sync'));
      return folder;
    }
    if(active?.key !== key) throw Error('Unknown GUI file picker');
    if(command === 'stop' && url.endsWith('/main.html')) {
      Object.values(active.pending).forEach(release => release(false));
      Object.assign(dialog, originals);
      active = undefined;
      return;
    }
    if(command === 'prepare') active.plans[args[0]] = { mode: args[1], title: args[2] };
    if(command === 'prepare-window' && url.endsWith('/main.html')) {
      const [kind, window, file] = args;
      const relative = file && path.relative(profile, file);
      if(!['open', 'directory', 'save'].includes(kind) || !/^[a-z][a-z-]+$/.test(window) ||
        (file && (!path.isAbsolute(file) || !relative || path.isAbsolute(relative) || relative.split(path.sep).includes('..')))) {
        throw Error('Invalid GUI feature picker destination');
      }
      active.plans[kind] = { window, destination: file };
    }
    if(command === 'release') active.pending[args[0]]?.(true, args[1] === 'fail');
    if(command === 'requests') return active.requests;
    if(command === 'paths') return { open: active.files, save: active.target, directory: path.dirname(active.target) };
    if(command === 'seed') return fs.writeFile(active.files[0], args[0]);
    if(command === 'seed-directory') {
      const parts = String(args[0] ?? '').split('/');
      if(!parts.every(part => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..')) {
        throw Error('Invalid picker fixture path');
      }
      const destination = path.join(path.dirname(active.target), ...parts);
      if(args[1] === null) return fs.mkdir(destination, { recursive: true });
      await fs.mkdir(path.dirname(destination), { recursive: true });
      return fs.writeFile(destination, args[1]);
    }
    if(command === 'read-save') {
      try { return await fs.readFile(active.target, 'utf8'); }
      catch(error) {
        if(args[0] !== 'allow-missing' || error.code !== 'ENOENT') throw error;
        return null;
      }
    }
  });
}

/** Supplies real temporary paths or origin-private handles at the picker boundary. */
async function installFilePicker(app, restore, electron = false, extension = 'txt', open_extension = 'txt') {
  const key = 'jslab-picker-' + randomUUID();
  if(electron) {
    const invoke = (channel, key, command, ...args) => require('electron').ipcRenderer.invoke(channel, key, command, ...args);
    restore(() => app.main.evaluate(invoke, ipc_channel, key, 'stop'));
    restore(() => PRDC_JSLAB_GUI_TESTER.runCommand(app.main,
      'globalThis[' + JSON.stringify(key + '-workspace') + ']?.();', key + '-restored'));
    const directory = await app.main.evaluate(invoke, ipc_channel, key, 'start', extension, open_extension);
    return { key, electron, ipc_channel, directory };
  }
  restore(() => app.main.evaluate(key => globalThis[key]?.close(), key));
  await app.main.evaluate(async (key, extension, open_extension) => {
    const root = await navigator.storage.getDirectory();
    const channel = new BroadcastChannel(key);
    const names = { open: ['first', 'second'].map(name => key + '-' + name + '.' + open_extension),
      directory: key + '-folder', save: key + '-saved.' + extension };
    const extra_saves = new Set();
    const originals = {};
    const requests = [];
    const plans = {};
    const pending = {};
    let saveWrites = 0;
    let saveCommits = 0;
    let io;
    const remove = async (name, root) => {
      try { await root.removeEntry(name, { recursive: true }); }
      catch(error) { if(error.name !== 'NotFoundError') throw error; }
    };
    const control = async (command, args) => {
      if(command === 'prepare') plans[args[0]] = args[1];
      if(command === 'release') pending[args[0]]?.(true);
      if(command === 'paths') return { open: handles.open.map(handle => '/workspace/' + handle.name),
        directory: '/workspace/' + handles.directory.name };
      if(command === 'save-writes') return saveWrites;
      if(command === 'save-commits') return saveCommits;
      if(command === 'hold-io') {
        if(!['open', 'directory'].includes(args[0])) throw Error('Invalid picker I/O gate');
        io?.restore();
        const state = io = { waiting: false, returns: 0, reads: 0 };
        const gate = Promise.withResolvers();
        if(args[0] === 'open') {
          const handle = handles.open[0];
          const getFile = handle.getFile;
          state.restore = () => { gate.resolve(); delete handle.getFile; };
          handle.getFile = async function(...args) {
            state.reads++;
            const file = await Reflect.apply(getFile, this, args);
            state.waiting = true;
            await gate.promise;
            return file;
          };
        } else {
          const handle = handles.directory;
          const entries = handle.entries;
          const return_gate = Promise.withResolvers();
          state.restore = () => {
            gate.resolve();
            return_gate.resolve();
            delete handle.entries;
          };
          handle.entries = function(...args) {
            const original = Reflect.apply(entries, this, args);
            return {
              async next() {
                const entry = await original.next();
                const file_handle = entry.value?.[1];
                if(file_handle?.kind === 'file') {
                  const getFile = file_handle.getFile;
                  file_handle.getFile = function(...args) {
                    state.reads++;
                    return Reflect.apply(getFile, this, args);
                  };
                }
                state.waiting = true;
                await gate.promise;
                return entry;
              },
              async return() {
                state.returns++;
                await return_gate.promise;
                return await original.return?.() ?? { done: true };
              }
            };
          };
        }
      }
      if(command === 'io-state') return { waiting: io.waiting, returns: io.returns, reads: io.reads };
      if(command === 'release-io') {
        io?.restore();
        io = undefined;
      }
      if(command === 'seed') {
        const writer = await handles.open[0].createWritable();
        await writer.write(args[0]);
        await writer.close();
      }
      if(command === 'seed-directory') {
        const parts = String(args[0] ?? '').split('/');
        if(!parts.every(part => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..')) {
          throw Error('Invalid picker fixture path');
        }
        const file = args[1] === null ? null : parts.pop();
        let directory = handles.directory;
        for(const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
        if(file) await makeFile(directory, file, args[1]);
        return;
      }
      if(command === 'read-save') return (await handles.save.getFile()).text();
      if(command === 'prepare-save-extension') {
        if(!/^[a-z0-9]+$/.test(args[0])) throw Error('Invalid save extension');
        const name = key + '-saved.' + args[0];
        extra_saves.add(name);
        handles.save = await makeFile(root, name, '');
        observeSave();
        return;
      }
      return requests;
    };
    globalThis[key] = {
      control,
      async close() {
        Object.values(pending).forEach(release => release(false));
        io?.restore();
        for(const [method, descriptor] of Object.entries(originals)) {
          if(descriptor) Object.defineProperty(globalThis, method, descriptor);
          else delete globalThis[method];
        }
        channel.close();
        for(const name of new Set([...names.open, names.directory, names.save, ...extra_saves])) await remove(name, root);
        delete globalThis[key];
      }
    };
    const makeFile = async (folder, name, text) => {
      const handle = await folder.getFileHandle(name, { create: true });
      const writer = await handle.createWritable();
      await writer.write(text);
      await writer.close();
      return handle;
    };
    const folder = await root.getDirectoryHandle(names.directory, { create: true });
    await makeFile(folder, 'first.txt', 'first file');
    const handles = { directory: folder, save: await makeFile(root, names.save, ''),
      open: await Promise.all(names.open.map((name, i) => makeFile(root, name, ['first file', 'second file'][i]))) };
    const observeSave = () => {
      const createWritable = handles.save.createWritable.bind(handles.save);
      handles.save.createWritable = async (...args) => {
        saveWrites++;
        const writer = await createWritable(...args);
        const close = writer.close.bind(writer);
        writer.close = async () => {
          await close();
          saveCommits++;
        };
        return writer;
      };
    };
    observeSave();
    channel.onmessage = async ({ data: { id, command, args } }) => {
      try {
        channel.postMessage({ id, result: await control(command, args) });
      } catch(error) {
        channel.postMessage({ id, error: String(error.message || error) });
      }
    };
    for(const [method, kind] of [['showOpenFilePicker', 'open'], ['showDirectoryPicker', 'directory'], ['showSaveFilePicker', 'save']]) {
      originals[method] = Object.getOwnPropertyDescriptor(globalThis, method);
      globalThis[method] = async options => {
        const request = { kind, sync: false, options, delivered: false };
        requests.push(request);
        const plan = plans[kind];
        const selected = plan === 'defer' ? await new Promise(resolve => { pending[kind] = resolve; }) : plan !== 'cancel';
        request.delivered = true;
        if(!selected) throw new DOMException('Test selection canceled', 'AbortError');
        return kind === 'open' && !options.multiple ? handles.open.slice(0, 1) : handles[kind];
      };
    }
  }, key, extension, open_extension);
  return { key, electron, directory: '/workspace' };
}

/** Controls a picker from the runner while the Command Window has an outstanding evaluation. */
function filePickerHostCommand(main, fixture, command, ...args) {
  return main.evaluate(({ key, electron, ipc_channel }, command, args) => electron ?
    require('electron').ipcRenderer.invoke(ipc_channel, key, command, ...args) :
    globalThis[key].control(command, args), fixture, command, args);
}

/** Runs one picker scenario with the same controls in the real workspace. */
const withFilePicker = async function(assert, run, fixture, ...args) {
  const { key, electron, ipc_channel } = fixture;
  const channel = electron ? undefined : new BroadcastChannel(key);
  const restore = [];
  const cleanup = () => {
    while(restore.length) restore.pop()();
    channel?.close();
    delete globalThis[key + '-workspace'];
  };
  globalThis[key + '-workspace'] = cleanup;
  let request_id = 0;
  const replies = new Map();
  if(channel) channel.onmessage = ({ data }) => replies.set(data.id, data);
  const call = electron ? (command, ...args) => require('electron').ipcRenderer.invoke(ipc_channel, key, command, ...args) :
    async (command, ...args) => {
      const id = ++request_id;
      channel.postMessage({ id, command, args });
      const response = await assert.waitFor(() => replies.get(id), 'the browser picker to answer ' + command);
      replies.delete(id);
      if(response.error) throw Error(response.error);
      return response.result;
    };
  const observeNativeOpenThen = () => {
    const { ipcRenderer } = require('electron');
    const descriptor = Object.getOwnPropertyDescriptor(ipcRenderer, 'invoke');
    const invoke = ipcRenderer.invoke;
    let reads = 0;
    restore.push(() => descriptor ? Object.defineProperty(ipcRenderer, 'invoke', descriptor) : delete ipcRenderer.invoke);
    ipcRenderer.invoke = function(...args) {
      const reply = Reflect.apply(invoke, this, args);
      if(args[0] !== 'dialog' || args[1] !== 'showOpenDialog' || args[2]?.title !== key) return reply;
      return {
        get then() {
          reads++;
          if(reads > 1) throw Error('The native open-picker reply was inspected more than once');
          return reply.then.bind(reply);
        }
      };
    };
    return () => reads;
  };
  try {
    await run(assert, { ...fixture, call, observeNativeOpenThen }, ...args);
  } finally {
    cleanup();
  }
};

/** Registers a Command Window scenario that uses real file picker targets. */
function addFilePickerTest(tests, name, fun, settings = {}, ...args) {
  const { tags = [], ...options } = settings;
  tests.add(name, (assert, fixtures) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name, fun, workspace_fixture: { run: withFilePicker, args: [fixtures['file-picker']] }, timeout_ms: 20000
  }, assert, ...args), { tags: ['gui', 'file-system', 'file-picker', ...tags],
    gui_overrides: ['file-picker'], timeout_ms: 25000, ...options });
}

exports.installFilePickerHost = installFilePickerHost;
exports.installFilePicker = installFilePicker;
exports.addFilePickerTest = addFilePickerTest;
exports.filePickerHostCommand = filePickerHostCommand;

/** Provides real files to a Chromium file input from a test-owned directory. */
async function installFileInputSources(restore) {
  const temp = path.resolve(__dirname, '../../temp');
  await fs.mkdir(temp, { recursive: true });
  const directory = await fs.mkdtemp(path.join(temp, 'gui-file-input-'));
  restore(async () => {
    const target = await fs.realpath(directory);
    if(path.dirname(target) !== await fs.realpath(temp) || !path.basename(target).startsWith('gui-file-input-')) {
      throw Error('Unexpected GUI file input directory');
    }
    await fs.rm(target, { recursive: true, force: true });
  });
  const resolve = name => {
    const segments = name.split('/');
    if(!segments.every(segment => /^[\w.-]+$/.test(segment) && segment !== '.' && segment !== '..')) {
      throw Error('Invalid GUI input path');
    }
    return path.join(directory, ...segments);
  };
  return {
    directory: resolve,
    async write(name, content) {
      const file = resolve(name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content);
      return file;
    },
    withReadGate: withFileReadGate
  };
}

exports.installFileInputSources = installFileInputSources;

/** Holds a real browser file read before the operation or after its bytes have been captured. */
async function withFileReadGate(surface, relativePath, action, { after_read = false } = {}) {
  const key = 'jslab-test-input-read-' + randomUUID();
  await surface.evaluate((key, relativePath, after_read) => {
    const own = Object.getOwnPropertyDescriptor(File.prototype, 'arrayBuffer');
    const read = File.prototype.arrayBuffer;
    const state = globalThis[key] = { waiting: false };
    const gate = new Promise(resolve => { state.release = resolve; });
    Object.defineProperty(File.prototype, 'arrayBuffer', {
      configurable: true, writable: true,
      async value(...args) {
        if((this.webkitRelativePath || this.name) !== relativePath) return Reflect.apply(read, this, args);
        const bytes = after_read ? await Reflect.apply(read, this, args) : undefined;
        state.waiting = true;
        await gate;
        return after_read ? bytes : Reflect.apply(read, this, args);
      }
    });
    state.restore = () => {
      state.release();
      if(own) Object.defineProperty(File.prototype, 'arrayBuffer', own);
      else delete File.prototype.arrayBuffer;
      delete globalThis[key];
    };
  }, key, relativePath, after_read);
  try {
    await action({
      waitForRead: () => surface.waitFor(key => globalThis[key]?.waiting, 'the browser file reaches its held read', 10000, key),
      release: () => surface.evaluate(key => { globalThis[key].release(); }, key)
    });
  } finally {
    await surface.evaluate(key => { globalThis[key]?.restore(); }, key);
  }
}

exports.withFileReadGate = withFileReadGate;

/** Exercises the real browser file and directory inputs when native pickers are unavailable. */
async function installBrowserFileInputFallback({ main }, restore) {
  const capabilities = await main.evaluate(() => {
    const { supports_open_picker, supports_directory_picker } = jslab_web.runtime_info;
    return { supports_open_picker, supports_directory_picker };
  });
  restore(() => main.evaluate(capabilities => { Object.assign(jslab_web.runtime_info, capabilities); }, capabilities));
  await main.evaluate(() => {
    Object.assign(jslab_web.runtime_info, { supports_open_picker: false, supports_directory_picker: false });
  });
  return {};
}

exports.installBrowserFileInputFallback = installBrowserFileInputFallback;
