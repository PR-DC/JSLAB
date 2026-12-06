/**
 * @file Filesystem condition for MCP session publication and retry
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

/** Connects the real stdio adapter to the visible Electron workspace. */
async function installNativeMcpDebugger(app, pid, restore, logRuntime, sandbox) {
  const { main } = app;
  const settings = '#settings-container';
  const sharing = '#mcp-sharing-toggle';
  const setSharing = async enabled => {
    if(!await main.evaluate(settings => $(settings).is(':visible'), settings)) await main.click('#settings-menu');
    const state = () => main.evaluate(sharing => document.querySelector(sharing + ' str').getAttribute('sid') === '635', sharing);
    try {
      await main.waitFor(sharing => !document.querySelector(sharing).disabled, 'MCP sharing is available', 5000, sharing);
      if(await state() !== enabled) await main.click(sharing);
      await main.waitFor((sharing, enabled) => {
        const toggle = document.querySelector(sharing);
        return !toggle.disabled && (toggle.querySelector('str').getAttribute('sid') === '635') === enabled;
      }, 'MCP sharing is ' + (enabled ? 'on' : 'off'), 5000, sharing, enabled);
    } finally {
      await main.click('#settings-close');
      await main.waitVisible(settings, false);
    }
  };
  const sharingWasEnabled = await main.evaluate(sharing =>
    document.querySelector(sharing + ' str').getAttribute('sid') === '635', sharing);
  if(!sharingWasEnabled) {
    restore(() => setSharing(false));
    await setSharing(true);
  }

  const folder = fs.mkdtempSync(app.scriptPath('mcp-debugger-'));
  restore(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }));
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [path.resolve(__dirname, '../../js/mcp/server.js'), '--pid', String(pid)], stderr: 'pipe' });
  const client = new Client({ name: 'jslab-gui-debugger-tests', version: '1' });
  restore(() => client.close());
  const diagnostics = logRuntime.fork();
  transport.stderr?.on('data', chunk => diagnostics(chunk, 'stderr'));
  transport.stderr?.on('end', () => diagnostics.finish('stderr'));
  await client.connect(transport);
  return {
    client, folder,
    replayResult: ({ execution_id, result }) => sandbox.evaluate((id, result) => {
      const { ipcRenderer } = require('electron');
      ipcRenderer.send('JSLAB_AUTOMATION_RESULT', { id, result });
      ipcRenderer.sendSync('sync-message', 'get-process-arguments');
    }, execution_id, result)
  };
}

/** Temporarily occupies the isolated test process's descriptor path. */
class PRDC_JSLAB_GUI_TEST_MCP_SESSION_FILE {

  /**
   * Makes publishing the test process's descriptor fail until the fixture is released.
   * @param {number} pid Process ID of the isolated Electron host.
   * @param {Function} restore Registers cleanup before occupying the descriptor path.
   * @returns {Object} Handle that releases the path for the next application retry.
   */
  static install(pid, restore) {
    if(!Number.isSafeInteger(pid) || pid <= 0) throw Error('Invalid Electron test process');
    const filename = path.join(os.tmpdir(), 'jslab-mcp-' + pid + '.json');
    let installed = false;
    const release = () => {
      if(!installed) return;
      fs.rmdirSync(filename);
      installed = false;
    };
    restore(release);
    fs.mkdirSync(filename);
    installed = true;
    return { release };
  }
}

exports.PRDC_JSLAB_GUI_TEST_MCP_SESSION_FILE = PRDC_JSLAB_GUI_TEST_MCP_SESSION_FILE;
exports.installNativeMcpDebugger = installNativeMcpDebugger;

/** Observes actual descriptor publication and triggers cleanup at a selected startup boundary. */
function installNativeMcpPublicationHost(ipcMain, getHost) {
  let probe;
  ipcMain.handle('JSLAB_DESKTOP_GUI_TEST_MCP_PUBLICATION', (event, action, mode) => {
    const host = getHost();
    if(event.sender !== host.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'restore') {
      probe?.restore();
      probe = undefined;
      return;
    }
    const { automation } = host;
    if(action === 'status' && probe) return probe.status();
    if(action !== 'arm' || probe || automation.server || !['retry', 'stop-retry', 'stop-listening'].includes(mode)) {
      throw Error('Expected an inactive test bridge and a publication mode.');
    }
    const { session_file } = automation;
    const rename = fs.renameSync;
    const start = automation.start;
    let blocked = mode !== 'stop-listening';
    if(blocked) fs.mkdirSync(session_file);
    let server, pending_file, attempts = 0, failures = 0, reused = 0, listening = false;
    const unblock = () => {
      if(!blocked) return;
      fs.rmdirSync(session_file);
      blocked = false;
    };
    probe = {
      status: () => ({ attempts, failures, reused, listening, server_reused: !!server && automation.server === server,
        running: !!automation.server?.listening, published: fs.existsSync(session_file),
        pending: !!pending_file && fs.existsSync(pending_file) }),
      restore() {
        fs.renameSync = rename;
        delete automation.start;
        unblock();
      }
    };
    automation.start = function() {
      const result = start.call(this);
      if(!server && this.server) {
        server = this.server;
        server.prependOnceListener('listening', () => {
          listening = true;
          if(mode === 'stop-listening') this.stopSharing();
        });
      }
      return result;
    };
    fs.renameSync = function(source, target) {
      if(target !== session_file) return rename(source, target);
      pending_file = source;
      attempts++;
      try {
        return rename(source, target);
      } catch(error) {
        failures++;
        if(mode === 'retry' && failures === 1) {
          for(let index = 0; index < 2; index++) {
            automation.start().then(() => { if(automation.server === server) reused++; }, () => {});
          }
        }
        if(mode === 'retry' && failures === 2) unblock();
        if(mode === 'stop-retry') {
          unblock();
          automation.stopSharing();
        }
        throw error;
      }
    };
  });
}

/** Drives a bounded publication probe in the isolated Electron host. */
function installNativeMcpPublication({ main }, restore) {
  const invoke = (action, mode) => main.evaluate((action, mode) =>
    require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_MCP_PUBLICATION', action, mode), action, mode);
  const reset = () => invoke('restore');
  restore(reset);
  return { arm: mode => invoke('arm', mode), status: () => invoke('status'), reset };
}

exports.installNativeMcpPublicationHost = installNativeMcpPublicationHost;
exports.installNativeMcpPublication = installNativeMcpPublication;
