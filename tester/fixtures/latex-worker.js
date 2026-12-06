/**
 * @file Observes real TeX builds and PDF.js worker requests from GUI tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const fs = require('node:fs');

/** Finds a clickable text span in the rendered LaTeX PDF preview. */
function findLatexPdfText(editor, words) {
  return editor.waitFor(words => {
    const layer = document.querySelector('#pdf-scroll .textLayer');
    const spans = [...(layer?.querySelectorAll('span:not(.markedContent)') || [])];
    const span = spans.find(node => node.textContent.includes(words));
    if(!span) return;
    const parts = [];
    for(let element = span; element !== layer; element = element.parentElement) {
      parts.unshift(':nth-child(' + ([...element.parentElement.children].indexOf(element) + 1) + ')');
    }
    return '#pdf-scroll .textLayer > ' + parts.join(' > ');
  }, 'PDF text for ' + words, 12000, words);
}

exports.findLatexPdfText = findLatexPdfText;

/**
 * Finds child processes and compiler commands tied to one Windows LaTeX build.
 * @param {number} root Process ID of the launcher started by the application.
 * @param {string} directory Unique directory passed as the compiler's output path.
 * @returns {Promise<Array<{id: number, name: string}>>} Processes belonging to the build.
 */
async function readLatexProcesses(root, directory) {
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await promisify(execFile)(powershell, ['-NoProfile', '-NonInteractive', '-Command',
    'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine | ForEach-Object { ' +
    '$matched = $_.CommandLine -and $_.CommandLine.Contains($env:JSLAB_GUI_LATEX_BUILD_TOKEN); ' +
    '"{0},{1},{2},{3}" -f $_.ProcessId,$_.ParentProcessId,$_.Name,[int]$matched }'],
  { windowsHide: true, timeout: 8000, env: { ...process.env, JSLAB_GUI_LATEX_BUILD_TOKEN: path.basename(directory) } });
  const children = new Map();
  const processes = [];
  const pending = [root];
  const seen = new Set(pending);
  for(const line of stdout.trim().split(/\r?\n/)) {
    const [id, parent, name, matchesDirectory] = line.split(',');
    if(!name) continue;
    const process = { id: Number(id), name };
    const siblings = children.get(Number(parent)) || [];
    siblings.push(process);
    children.set(Number(parent), siblings);
    if(matchesDirectory === '1' && process.id !== root) {
      processes.push(process);
      pending.push(process.id);
      seen.add(process.id);
    }
  }
  while(pending.length) {
    for(const child of children.get(pending.pop()) || []) {
      if(seen.has(child.id)) continue;
      seen.add(child.id);
      processes.push(child);
      pending.push(child.id);
    }
  }
  return processes;
}

exports.readLatexProcesses = readLatexProcesses;

/** Observes a real native workspace build and holds its cleanup acknowledgement. */
function installNativeLatexResetHost(ipcMain, application, profile) {
  let probe;
  ipcMain.handle('JSLAB_GUI_TEST_LATEX_RESET', async (event, action, file) => {
    const app = application();
    if(event.sender !== app.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'detect') {
      const { PRDC_JSLAB_LATEX } = require('../../js/backend-electron/latex');
      const project = new PRDC_JSLAB_LATEX();
      try {
        return (await project.detect(app.store.get('latex-toolchain-bin'))).missing;
      } finally {
        await project.dispose();
      }
    }
    if(action === 'arm' && !probe && path.dirname(file) === profile && path.extname(file) === '.tex') {
      const { PRDC_JSLAB_LATEX } = require('../../js/backend-electron/latex');
      const prototype = PRDC_JSLAB_LATEX.prototype;
      const { run, build, dispose } = prototype;
      const gate = Promise.withResolvers();
      const owner = app._liveContents(app.win_sandbox);
      let project, child, directory, cleanup = false, output = '';
      prototype.build = function(executable, args, options, dir) {
        if(path.resolve(this.root, this.main) === file) {
          project = this;
          directory = dir;
        }
        return build.call(this, executable, args, options, dir);
      };
      prototype.run = function(...args) {
        const result = run.apply(this, args);
        if(this === project && this.child) {
          child = this.child;
          const record = chunk => { output = (output + chunk).slice(-2000); };
          child.stdout.on('data', record);
          child.stderr.on('data', record);
        }
        return result;
      };
      prototype.dispose = function(...args) {
        const result = dispose.apply(this, args);
        if(this !== project) return result;
        return result.then(() => {
          cleanup = true;
          return gate.promise;
        });
      };
      probe = {
        release: gate.resolve,
        lateCompile: () => {
          if(!app.sandbox_reload_active || app._liveContents(app.win_sandbox) !== owner) throw Error('Expected a resetting workspace.');
          return owner.executeJavaScript('require("electron").ipcRenderer.invoke("JSLAB_LATEX_SCRIPT", "compile", ' +
            JSON.stringify(file) + ', "gui-late-latex-reset")');
        },
        status: () => ({ pid: child?.pid, cleanup, directory, output, directoryExists: Boolean(directory && fs.existsSync(directory)),
          processExited: Boolean(child && (child.exitCode !== null || child.signalCode !== null)),
          aborted: [...(app.workspace_latex_builds?.values() ?? [])].some(build => build.owner === owner && build.controller.signal.aborted),
          owner: app._liveContents(app.win_sandbox)?.id, resetting: Boolean(app.sandbox_reload_active) }),
        restore() {
          prototype.run = run;
          prototype.build = build;
          prototype.dispose = dispose;
          gate.resolve();
        }
      };
      return;
    }
    if(action === 'restore') {
      probe?.restore();
      probe = undefined;
      return;
    }
    if(probe && ['status', 'release', 'lateCompile'].includes(action)) return probe[action]();
    throw Error('Unexpected native LaTeX reset action.');
  });
}

exports.installNativeLatexResetHost = installNativeLatexResetHost;

/** Observes real worker operations and can hold a project-file read before it reaches the compiler. */
async function installLatexWorker({ main, withUnavailableAsset }, restore) {
  const key = 'jslab.gui.latexWorker';
  restore(() => main.evaluate(key => globalThis[Symbol.for(key)]?.restore(), key));
  await main.evaluate(key => {
    const slot = Symbol.for(key);
    const files = jslab_web.files;
    const fs = jslab_web.fs;
    const createWorker = files.createAssetWorker;
    const readBytes = fs.readBytes;
    const calls = [];
    const release = [];
    let pendingRead;
    files.createAssetWorker = function(source) {
      const worker = createWorker.call(this, source);
      if(!source.endsWith('/latex-wasm-worker.js')) return worker;
      const state = { builds: 0, terminated: false };
      const { postMessage, terminate } = worker;
      calls.push(state);
      worker.postMessage = function(...args) {
        postMessage.apply(this, args);
        state.builds++;
      };
      worker.terminate = function() {
        terminate.call(this);
        state.terminated = true;
      };
      release.push(() => {
        delete worker.postMessage;
        delete worker.terminate;
      });
      return worker;
    };
    fs.readBytes = async function(path, ...args) {
      const blocked = pendingRead;
      if(!blocked || path !== blocked.path || blocked.started) return readBytes.call(this, path, ...args);
      blocked.started = true;
      const bytes = await readBytes.call(this, path, ...args);
      blocked.ready = true;
      await blocked.held;
      blocked.delivered = true;
      return bytes;
    };
    globalThis[slot] = {
      calls,
      holdRead(path) {
        pendingRead = { path, ready: false, delivered: false };
        pendingRead.held = new Promise(resolve => { pendingRead.release = resolve; });
      },
      readState: () => ({ ready: pendingRead?.ready, delivered: pendingRead?.delivered }),
      finishRead: () => pendingRead?.release(),
      restore() {
        pendingRead?.release();
        delete fs.readBytes;
        delete files.createAssetWorker;
        for(const undo of release) undo();
        delete globalThis[slot];
      }
    };
  }, key);
  return {
    calls: () => main.evaluate(key => globalThis[Symbol.for(key)].calls, key),
    withoutWorker: action => withUnavailableAsset('/js/other-shared/latex-wasm-worker.js', action),
    holdRead: path => main.evaluate((key, path) => globalThis[Symbol.for(key)].holdRead(path), key, path),
    readState: () => main.evaluate(key => globalThis[Symbol.for(key)].readState(), key),
    finishRead: () => main.evaluate(key => globalThis[Symbol.for(key)].finishRead(), key)
  };
}

exports.installLatexWorker = installLatexWorker;

/** Withholds one PDF.js worker request and observes explicit worker termination. */
function installPdfWorker(restore) {
  const terminated = new Set();
  const slot = 'jslab-test-pdf-worker';
  const binding = '__jslabPdfWorker' + randomUUID().replaceAll('-', '');
  let removeBinding;
  restore(() => removeBinding?.());
  return {
    async observe(surface) {
      await surface.watchBinding(binding, id => terminated.add(Number(id)), cleanup => { removeBinding = cleanup; });
      await surface.evaluate((slot, binding) => {
        const NativeWorker = window.Worker;
        const state = window[Symbol.for(slot)] = { next: 0 };
        window.addEventListener('pagehide', () => {
          window.Worker = NativeWorker;
          delete window[Symbol.for(slot)];
        }, { once: true });
        window.Worker = class extends NativeWorker {
          postMessage(message, ...args) {
            if(message?.sourceName === 'main' && message.targetName === 'worker' && message.action === 'GetDocRequest') {
              this.pdfTestId ??= ++state.next;
            }
            if(this.pdfTestId && state.hold === message?.action) {
              state.held = this.pdfTestId;
              state.hold = null;
              return;
            }
            super.postMessage(message, ...args);
          }

          terminate() {
            super.terminate();
            if(this.pdfTestId) window[binding](String(this.pdfTestId));
          }
        };
      }, slot, binding);
      return {
        hold: action => surface.evaluate((slot, action) => {
          const state = window[Symbol.for(slot)];
          state.held = null;
          state.hold = action;
        }, slot, action),
        held: () => surface.evaluate(slot => window[Symbol.for(slot)].held, slot),
        latest: () => surface.evaluate(slot => window[Symbol.for(slot)].next, slot)
      };
    },
    terminated: id => terminated.has(id)
  };
}

exports.installPdfWorker = installPdfWorker;
