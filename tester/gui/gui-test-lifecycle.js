/**
 * @file Per-scenario cleanup and error reporting for GUI tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const path = require('path');
const fs = require('fs');
const { randomUUID } = require('node:crypto');
const { StringDecoder } = require('node:string_decoder');
const { PRDC_JSLAB_TESTER, PRDC_JSLAB_TEST, PRDC_TEST_ASSERT, PRDC_JSLAB_TEST_SKIP } = require('../../js/other-shared/tester');
const { PRDC_JSLAB_TEST_CONFIG } = require('../config');
const { PRDC_JSLAB_GUI_TEST_BROWSER } = require('./gui-test-browser');

/**
 * Reports cleanup failures, renderer exceptions and Command Window errors with their scenario.
 */
class PRDC_JSLAB_GUI_TESTER extends PRDC_JSLAB_TESTER {

  /**
   * Enters and submits code through the application's Command Window.
   * @param {Object} main Main-window DevTools client.
   * @param {string} command Source for the attached JSLAB runtime.
   * @param {Object} [options] Whether to send the command to a paused debugger.
   * @returns {Promise<void>} Completion of the submit action.
   */
  static async submitCommand(main, command, { paused = false } = {}) {
    await main.waitFor(paused => paused ? win_main.debug_paused : !win_main.evaluating,
      paused ? 'Command Window debugger paused' : 'Command Window idle', 20000, paused);
    await main.evaluate(command => {
      win_main.command_window.code_input.setValue(command);
      document.getElementById('command-window-input-submit-cont').click();
    }, command);
  }

  /**
   * Runs a Command Window command and waits for its completion message.
   * @param {Object} main Main-window DevTools client.
   * @param {string} command Source for the attached JSLAB runtime.
   * @param {string} marker Completion message expected in the output.
   * @returns {Promise<void>} Completion of the command.
   */
  static async runCommand(main, command, marker) {
    await this.captureCommandOutput(async lines => {
      await this.submitCommand(main, command + '\ndisp(' + JSON.stringify(marker) + ');');
      const timeout = 20000;
      const deadline = Date.now() + timeout;
      await PRDC_TEST_ASSERT.waitFor(() => lines.includes(marker), 'Command Window output ' + marker, timeout);
      await main.waitFor(() => !win_main.evaluating, 'Command Window command finishes', Math.max(1, deadline - Date.now()));
    }, main);
  }

  /**
   * Captures Command Window output emitted while a GUI action runs.
   * @param {Function} action Command Window action receiving the live output lines.
   * @param {Object} [main=gui_test_app.main] Client with an attached Command Window monitor.
   * @returns {Promise<string[]>} Text emitted by the application during the action.
   */
  static async captureCommandOutput(action, main = gui_test_app.main) {
    const lines = [];
    const listener = entry => {
      if(entry.type === 'data-in') lines.push(entry.text);
    };
    main.command_window_listeners.add(listener);
    try {
      await action(lines);
      return lines;
    } finally {
      main.command_window_listeners.delete(listener);
    }
  }

  /**
   * Interrupts a running Command Window command after it reaches a visible checkpoint.
   * @param {Object} main Main-window DevTools client.
   * @param {string} marker Output emitted by the command before it blocks.
   * @returns {Promise<void>} Completion of the interruption.
   */
  static async interruptAtOutput(main, marker) {
    await main.waitFor(marker => win_main.evaluating && [...document.querySelectorAll('#command-window-messages .data-in')]
      .some(entry => entry.textContent.includes(marker)), 'the running Command Window checkpoint', 20000, marker);
    await main.evaluate(() => win_main.command_window.code_input.focus());
    await main.press('c', 2);
    await main.waitFor(() => !win_main.evaluating, 'Command Window evaluation interrupted');
  }

  /**
   * Runs a scenario with access to Chromium garbage collection for its real workspace.
   * @param {Function} action Receives an asynchronous collection operation.
   * @returns {Promise<*>} Scenario result.
   */
  static async withWorkspaceGarbageCollector(action) {
    if(globalThis.gui_desktop) {
      return action(() => gui_desktop.sandbox.send('HeapProfiler.collectGarbage'));
    }
    const { main } = gui_test_app;
    const first_event = main.eventCheckpoint();
    const attach = autoAttach => main.send('Target.setAutoAttach', {
      autoAttach, waitForDebuggerOnStart: false, flatten: true
    });
    await attach(true);
    try {
      return await action(async () => {
        const worker = main.eventsSince(first_event).findLast(event => event.method === 'Target.attachedToTarget' &&
          event.params.targetInfo.type === 'worker' && event.params.targetInfo.url.includes('/js/debug-worker.js'));
        if(!worker) throw Error('The Web workspace worker was not attached for garbage collection');
        await main.send('HeapProfiler.collectGarbage', {}, 10000, worker.params.sessionId);
        await main.send('HeapProfiler.collectGarbage');
      });
    } finally {
      await attach(false);
    }
  }

  /**
   * Submits an original test body and reports its outcome to the GUI runner.
   * @param {Object} test Workspace test, optional fixture and optional Web UI workspace route.
   * @param {Object} assert Runner assertion service.
   * @param {...*} args JSON-serializable workspace arguments.
   * @returns {Promise<void>} Completion of the test in the real workspace.
   */
  static async runWorkspaceTest(test, assert, ...args) {
    const { main } = gui_test_app;
    const token = 'jslab-workspace-test-' + randomUUID() + ':';
    const fixture = test.workspace_fixture;
    const arguments_source = [...(fixture?.args || []), ...args].map(value => ', ' + JSON.stringify(value)).join('');
    const source = test.fun.toString();
    const result_field = test.return_value || test.workspace_directory?.verify ? ', value' : '';
    // A declaration lets the browser debugger instrument the test separately from its call.
    const declaration = source.replace(/^(async )?function\s*\(/, '$1function runTest(');
    const binding = declaration === source ? 'const runTest = ' + source + ';' : declaration;
    const call = fixture ? '(' + fixture.run.toString() + ')(assertions, runTest' + arguments_source + ')' :
      'runTest(assertions' + arguments_source + ')';
    const request = `await (async () => {
      const PRDC_JSLAB_TEST_SKIP = ${PRDC_JSLAB_TEST_SKIP.toString()};
      const assertions = ${PRDC_TEST_ASSERT.toString()};
      ${binding}
      let outcome;
      try {
        ${result_field ? 'const value = ' : ''}await ${call};
        outcome = { status: 'passed'${result_field} };
      } catch(error) {
        const skipped = error instanceof PRDC_JSLAB_TEST_SKIP;
        outcome = { status: skipped ? 'skipped' : 'failed',
          message: String(skipped ? error.message : error?.stack || error?.message || error) };
      }
      disp(${JSON.stringify(token)} + encodeURIComponent(JSON.stringify(outcome)));
    })();`;
    // Interruption scenarios run from an idle workspace so they can stop resources without cancelling their own assertions.
    const command = test.detached ? `{
      const run = async () => { ${request} };
      const start = () => {
        if(jsl.inter.execution.current) jsl._setTimeout(start, 10);
        else void run();
      };
      jsl._setTimeout(start, 0);
    }` : request;
    let result;
    await this.captureCommandOutput(async lines => {
      if(test.web_ui_workspace) {
        await main.evaluate(async command => {
          await jslab_web.ui_sandbox_api.evaluate(command);
        }, command);
      } else {
        await this.submitCommand(main, command);
      }
      const timeout = test.timeout_ms || 10000;
      const deadline = Date.now() + timeout;
      const line = await PRDC_TEST_ASSERT.waitFor(() => lines.find(text => text.startsWith(token)),
        'workspace assertion result: ' + test.name, timeout);
      result = JSON.parse(decodeURIComponent(line.slice(token.length)));
      if(result.status !== 'failed') {
        await main.waitFor(() => !win_main.evaluating, 'the workspace assertion finishes evaluating', Math.max(1, deadline - Date.now()));
      }
    });
    if(result.status === 'skipped') assert.skip(result.message);
    if(result.status !== 'passed') assert.fail(result.message);
    return result.value;
  }

  /**
   * Drives an actual sandbox-managed window through its rendered controls.
   * @param {number} wid Sandbox window identifier.
   * @param {string} title Unique title of the test-owned window.
   * @param {Function} action Scenario receiving the window's GUI driver and its DevTools connection.
   * @returns {Promise<*>} Scenario result.
   */
  static async withManagedWindow(wid, title, action) {
    if(!globalThis.gui_desktop) {
      const { main } = gui_test_app;
      const selector = '[data-window-id=' + JSON.stringify(String(wid)) + '] iframe';
      await main.waitVisible(selector);
      return action(main.frame(selector), main);
    }
    return this.withElectronWindow('managed Electron window ' + title, entry => entry.title === title, action);
  }

  /**
   * Opens a disposable native Terminal from the Command Window for one scenario.
   * @param {Object} assert Test assertion service.
   * @param {string} title Unique Terminal window title.
   * @param {Function} action Scenario receiving the Terminal's GUI driver.
   * @returns {Promise<*>} Scenario result.
   */
  static async withSystemTerminal(assert, title, action) {
    const { main } = gui_test_app;
    try {
      const id = await this.runWorkspaceTest({
        name: 'open the test System Terminal',
        return_value: true,
        fun: function(assert, title) {
          const view = globalThis.gui_scenario_terminal = terminal(title);
          assert.ok(view.isOpen());
          return view.id;
        }
      }, assert, title);
      return await this.withManagedWindow(id, title, async surface => {
        await surface.waitFor(() => globalThis.win_terminal?.pty_id != null, 'the test Terminal starts its PTY');
        return action(surface, id);
      });
    } finally {
      await this.runCommand(main, 'globalThis.gui_scenario_terminal?.close(); delete globalThis.gui_scenario_terminal;',
        'test-system-terminal-closed');
    }
  }

  /**
   * Allows a native managed window to close before Chromium acknowledges the closing action.
   * @param {Object} surface Driver for the managed window.
   * @param {Object} connection DevTools connection owning the surface.
   * @param {Function} action Operation that can race with window closure.
   * @returns {Promise<*>} Operation result if the renderer acknowledges it.
   */
  static async duringManagedClose(surface, connection, action) {
    try {
      return await action();
    } catch(error) {
      if(surface !== connection && error.code === 'CDP_CONTEXT_CLOSED') return;
      if(surface !== connection || connection.socket?.readyState !== WebSocket.CLOSED ||
          !/^CDP socket closed: /.test(error.message)) throw error;
    }
  }

  /**
   * Drives an actual Electron window selected by its DevTools page metadata.
   * @param {string} description Window description used in wait failures.
   * @param {Function} matches Predicate matching the window's page metadata.
   * @param {Function} action Scenario receiving the window driver and its connection.
   * @param {Object} [options] DevTools port and diagnostic window for isolated sessions.
   * @returns {Promise<*>} Scenario result.
   */
  static async withElectronWindow(description, matches, action, { port = gui_desktop_port, command = gui_test_app.main } = {}) {
    const target = await PRDC_TEST_ASSERT.waitFor(async () => {
      const response = await fetch('http://127.0.0.1:' + port + '/json/list');
      const targets = await response.json();
      return targets.find(entry => entry.type === 'page' && matches(entry));
    }, description);
    const driver = new PRDC_JSLAB_GUI_TEST_BROWSER();
    try {
      await driver.connect(target.webSocketDebuggerUrl);
      return await action(driver, driver);
    } finally {
      await driver.close();
      command.errors.push(...driver.errors);
    }
  }

  /**
   * Opens the Assistant and isolates conversation state and provider credentials.
   * @param {Function} action Scenario receiving the Assistant driver.
   * @param {string} [token] Synthetic credential for a controlled provider endpoint.
   * @returns {Promise<void>} Completion of the scenario and cleanup.
   */
  static async withAssistant(action, token) {
    const { main, assistant } = gui_test_app;
    const clearCredential = () => main.evaluate(async () => {
      await win_main.platform.host.invoke('JSLAB_ASSISTANT_SETTINGS_SET', { clear: true });
    });
    await clearCredential();
    let ready = false;
    try {
      if(token) {
        await main.click('#settings-menu');
        await main.fill('#settings-container .openai-api-key', token);
        await main.click('#settings-container .change-settings');
        await main.waitVisible('#settings-container', false);
      }
      await main.click('#assistant-menu');
      await assistant.waitVisible('#assistant-input');
      await assistant.waitFor(() => globalThis.win_assistant?.input === document.getElementById('assistant-input'),
        'the Assistant controller is connected to its document');
      ready = true;
      await assistant.click('#assistant-clear');
      await action(assistant);
    } finally {
      try {
        if(ready) await assistant.click('#assistant-clear');
      } finally {
        if(token) await clearCredential();
      }
    }
  }

  /**
   * Runs a workspace test with a disposable directory inside the isolated profile.
   * @param {Object} test Test body and workspace directory options.
   * @param {Object} assert Runner assertion service.
   * @returns {Promise<void>}
   */
  static async withWorkspaceDirectory(test, assert) {
    const { main, scriptPath } = gui_test_app;
    const name = 'gui-directory-' + randomUUID();
    const directory = scriptPath(name);
    if(path.dirname(path.resolve(directory)) !== path.resolve(scriptPath(''))) {
      throw Error('Workspace fixture directory escaped the isolated profile');
    }
    const encoded = JSON.stringify(directory);
    const { args = [], verify } = test.workspace_directory || {};
    const fixture_args = typeof args === 'function' ? await args() : args;
    let defer_cleanup = false;
    try {
      await this.runCommand(main,
        'mkdir(' + encoded + '); if(!existDirectory(' + encoded + ')) ' +
        'throw Error("Workspace fixture directory could not be created");',
        name + '-created');
      const value = await this.runWorkspaceTest(test, assert, directory, ...fixture_args);
      await verify?.(assert, value);
    } catch(error) {
      // A failed command can still own files until the runner stops its isolated profile.
      defer_cleanup = await main.evaluate(() => Boolean(win_main.evaluating)).catch(() => true);
      throw error;
    } finally {
      if(!defer_cleanup && globalThis.gui_desktop) {
        await fs.promises.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } else if(!defer_cleanup) {
        await this.runCommand(main,
          'if(existDirectory(' + encoded + ')) deleteDir(' + encoded + '); if(existDirectory(' + encoded + ')) ' +
          'throw Error("Workspace fixture directory could not be removed");', name + '-removed');
      }
    }
  }

  /**
   * Opens an existing file through the real Editor window route.
   * @param {string} filename Workspace file path.
   * @returns {Promise<void>} Resolves when the Editor has opened the file.
   */
  static async openEditorScript(filename) {
    const { main, editor } = gui_test_app;
    await main.evaluate(async filename => {
      await win_main.platform.host.send('EditorWindow', 'open-script', [filename]);
    }, filename);
    await editor.waitFor(filename => !!globalThis.win_editor?.script_manager.getScriptByPath(filename)?.[0],
      'Editor opens ' + filename, 10000, filename);
  }

  /** Activates a specific Editor document and returns its visible CodeMirror selector. */
  static async activateEditorScript(editor, filename) {
    const tab = await editor.waitFor(filename => {
      const manager = globalThis.win_editor?.script_manager;
      const [script] = manager?.getScriptByPath(filename) || [];
      if(!script?.tab.isConnected) return;
      return { active: manager.active_tab === script.tab,
        selector: '.tabs-content .tab[title=' + CSS.escape(filename) + '] .tab-drag-handle' };
    }, 'the Editor document tab is connected', 10000, filename);
    if(!tab.active) await editor.click(tab.selector);
    return editor.waitFor(filename => {
      const manager = globalThis.win_editor?.script_manager;
      const [script] = manager?.getScriptByPath(filename) || [];
      const wrapper = script?.code_editor?.getWrapperElement();
      if(!wrapper || manager.active_tab !== script.tab || !wrapper.getBoundingClientRect().width ||
          !wrapper.querySelector('.CodeMirror-line')?.getClientRects().length) return;
      const index = Array.from(wrapper.parentElement.children).indexOf(wrapper) + 1;
      return '#code > .CodeMirror:nth-child(' + index + ')';
    }, 'the selected Editor document has rendered lines', 10000, filename);
  }

  /** Closes a test-owned Editor document through the active-tab shortcut. */
  static async closeEditorScript(editor, filename) {
    const open = await editor.evaluate(filename => {
      const [script] = globalThis.win_editor?.script_manager.getScriptByPath(filename) || [];
      if(!script) return false;
      if(script.code_editor.getValue() !== script.saved_code) script.code_editor.setValue(script.saved_code);
      script.activate();
      script.code_editor.focus();
      return true;
    }, filename);
    if(!open) return;
    await editor.press('F4', 2);
    await editor.waitFor(filename => !win_editor.script_manager.getScriptByPath(filename)?.[0],
      'Editor closes ' + path.basename(filename), 5000, filename);
  }

  /** Reads the native window state or performs an operating-system recovery action. */
  static nativeWindowState(window, action = 'status') {
    return window.evaluate(action => require('electron').ipcRenderer.invoke('JSLAB_DESKTOP_GUI_TEST_WINDOW_STATE', action), action);
  }

  /** Observes the real main-window flash while changing native window focus. */
  static async installTaskbarAttention({ main }, restore) {
    const control = action => main.evaluate(action =>
      require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_TASKBAR_ATTENTION', action), action);
    restore(() => control('stop'));
    await control('start');
    return { park: () => control('park'), state: () => control('state') };
  }

  /** Selects a visible native menu item through the isolated desktop host. */
  static nativeMenuItem(window, item) {
    return window.evaluate(item => require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_MENU', 'choose', item), item);
  }

  /** Scopes native menu observation to one editor feature. */
  static async installNativeMenu({ main }, restore, feature) {
    const control = action => main.evaluate((action, feature) =>
      require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_NATIVE_MENU', action, feature), action, feature);
    restore(() => control('stop'));
    await control('start');
  }

  /** Waits for a new native Editor document and optionally activates a test script. */
  static async reloadNativeEditor(editor, filename) {
    const previous = await editor.evaluate(() => performance.timeOrigin);
    await editor.send('Page.reload');
    await editor.waitFor(previous => performance.timeOrigin !== previous && !!globalThis.win_editor?.script_manager,
      'the native Editor starts a new document', 10000, previous);
    if(filename) {
      await this.openEditorScript(filename);
      await this.activateEditorScript(editor, filename);
    }
  }

  /** Exercises the native Editor shutdown handoff without stopping the shared test application. */
  static async installEditorShutdown({ editor }, restore) {
    const channel = 'JSLAB_DESKTOP_GUI_TEST_EDITOR_SHUTDOWN';
    const settings = await editor.evaluate(() => {
      const { store } = win_editor.platform;
      return ['last_script_paths', 'last_active_script'].map(key => [key, store.has(key), store.get(key)]);
    });
    const reload = async () => {
      await editor.send('Page.reload');
      await editor.waitFor(() => globalThis.win_editor?.script_manager.close_window === false,
        'a new Editor starts from its saved session');
    };
    restore(async () => {
      try {
        if(await editor.evaluate(() => win_editor.script_manager.close_window)) await reload();
        await editor.evaluate(settings => {
          const { store } = win_editor.platform;
          for(const [key, present, value] of settings) {
            if(present) store.set(key, value);
            else store.delete(key);
          }
        }, settings);
      } finally {
        await editor.evaluate(channel => require('electron').ipcRenderer.invoke(channel, 'restore'), channel);
      }
    });
    return {
      async close() {
        await editor.evaluate(channel => require('electron').ipcRenderer.invoke(channel, 'close-tabs'), channel);
        await editor.waitFor(async channel => win_editor.script_manager.close_window &&
          document.querySelectorAll('.tabs-content .tab').length === 0 &&
          !await require('electron').ipcRenderer.invoke(channel, 'visible'),
        'all Editor tabs close without a replacement', 5000, channel);
      },
      reload
    };
  }

  /**
   * Opens a disposable workspace script and restores the Editor when the test ends.
   * @param {string} name Fixture name used for the path and command markers.
   * @param {string} source Initial script text.
   * @param {Function} action Scenario receiving the Editor, its script path and its CodeMirror selector.
   * @param {string} [extension='.jsl'] Extension used to select the Editor's document mode.
   * @returns {Promise<void>}
   */
  static async withEditorScript(name, source, action, extension = '.jsl') {
    const { main, editor, scriptPath } = gui_test_app;
    const filename = scriptPath(name + extension);
    const file = JSON.stringify(filename);
    await this.runCommand(main,
      'writeFile(' + file + ', ' + JSON.stringify(source) + '); if(readFile(' + file + ', "utf8") !== ' + JSON.stringify(source) +
      ') throw Error("Editor fixture source could not be written");', name + '-created');
    const failures = [];
    try {
      await this.openEditorScript(filename);
      const surface = await this.activateEditorScript(editor, filename);
      await action(editor, filename, surface);
    } catch(error) {
      failures.push(error);
    }
    try {
      await this.closeEditorScript(editor, filename);
    } catch(error) {
      failures.push(error);
    }
    try {
      await this.runCommand(main, 'deleteFile(' + file + ');', name + '-removed');
    } catch(error) {
      failures.push(error);
    }
    if(failures.length > 1) throw new AggregateError(failures, failures.map(error => error?.message || String(error)).join('\n'));
    if(failures.length === 1) throw failures[0];
  }

  /**
   * Confirms execution when the app asks about a script outside its search paths.
   * @param {Object} main Main-window DevTools client.
   * @param {Object} [options] Expected script outcome.
   * @param {boolean} [options.expectPause=false] Wait for the prompt or a debugger pause.
   * @returns {Promise<void>} Completion of the prompt interaction.
   */
  static async confirmScriptDirectory(main, { expectPause = false } = {}) {
    const outcome = await main.waitFor(expectPause => {
      if($('#script-path-container').is(':visible')) return 'prompt';
      if(win_main.debug_paused) return 'paused';
      if(!expectPause && !win_main.evaluating) return 'idle';
    }, 'script directory prompt or script outcome', 20000, expectPause);
    if(outcome === 'prompt') {
      await main.click('#script-path-dialog-run');
    }
  }

  /** Creates fresh transcripts for a backend launch so retrying keeps previous evidence. */
  static createLogs(root, backend) {
    const base = path.join(root, 'temp', 'gui-test-logs');
    fs.mkdirSync(base, { recursive: true });
    const folder = fs.mkdtempSync(path.join(base, backend + '-'));
    return {
      folder,
      logRuntime: this.runtimeLog(path.join(folder, 'runtime.log')),
      logCommand: this.commandWindowLog(path.join(folder, 'command-window.jsonl'))
    };
  }

  /**
   * Records complete runtime output in arrival order and in separate stream logs.
   * @param {string} filename Combined runtime log path for this launch.
   * @returns {Function} Callback that appends output chunks to the log.
   */
  static runtimeLog(filename) {
    const { dir, name, ext } = path.parse(filename);
    const streams = {
      stdout: path.join(dir, name + '.stdout' + ext),
      stderr: path.join(dir, name + '.stderr' + ext)
    };
    fs.writeFileSync(filename, '');
    for(const stream_path of Object.values(streams)) fs.writeFileSync(stream_path, '');
    console.log('Runtime stdout and stderr: ' + filename);
    console.log('Runtime stream logs: ' + streams.stdout + ', ' + streams.stderr);
    const errors = [];
    const inspect = line => {
      if(/ERROR:components[\\/]viz[\\/]service[\\/]display[\\/]display\.cc:\d+\] Frame latency is negative: -[\d.]+ ms$/.test(line)) {
        console.warn('Chromium compositor timing diagnostic: ' + line);
        return;
      }
      if(PRDC_JSLAB_GUI_TEST_BROWSER.isDiagnostic(line) || /^Error occurred in handler|\b(?:ERROR|FATAL):/.test(line) ||
          /\belectron: (?:Failed to load URL|Error sending from webContents):/.test(line)) errors.push(line);
    };
    const createAppender = () => {
      const incomplete = { stdout: '', stderr: '' };
      const decoders = { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') };
      const append = (chunk, stream = 'stderr') => {
        const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        fs.appendFileSync(filename, bytes);
        fs.appendFileSync(streams[stream], bytes);
        const lines = (incomplete[stream] + decoders[stream].write(bytes)).split(/\r?\n/);
        incomplete[stream] = lines.pop();
        lines.forEach(inspect);
      };
      append.finish = stream => {
        inspect(incomplete[stream] + decoders[stream].end());
        incomplete[stream] = '';
      };
      return append;
    };
    const append = createAppender();
    append.fork = createAppender;
    append.errors = errors;
    return append;
  }

  /**
   * Opens a transcript for the isolated application's Command Window.
   * @param {string} filename Command Window transcript path for this launch.
   * @returns {Function} Appends one Command Window entry.
   */
  static commandWindowLog(filename) {
    fs.writeFileSync(filename, '');
    console.log('Command Window transcript: ' + filename);
    let scenario;
    const append = entry => fs.appendFileSync(filename, JSON.stringify({ ...entry, scenario }) + '\n');
    append.setScenario = name => { scenario = name; };
    return append;
  }

  /**
   * Reads the welcome links before a Command Window scenario can clear them.
   * @param {Object} main Main-window browser client.
   * @returns {Promise<Array<Array<string>>>} Startup labels and destinations.
   */
  static startupWelcomeLinks(main) {
    return main.evaluate(() => [...document.querySelectorAll('#command-window-messages .welcome-message p:last-child a')]
      .map(link => [link.innerText.trim(), link.href]));
  }

  /**
   * Connects the tester to its GUI clients and cleanup callbacks.
   * @param {string} folder Root directory containing test modules.
   * @param {Object} options Test discovery and reporting settings.
   * @param {Object} lifecycle Host-specific setup, teardown and error sources.
   */
  constructor(folder, options, lifecycle) {
    super(folder, { ...options, fail_fast: true });
    this.lifecycle = lifecycle;
    this.command_window_errors_seen = 0;
    this.runtime_errors_seen = 0;
    this.renderer_errors_seen = new WeakMap();
  }

  /**
   * Discovers host scenarios and the suite shared by both real application windows.
   * @returns {void}
   */
  _collectModules() {
    const shared_only = this.options.shared_gui && globalThis.process_arguments?.includes('--test-shared');
    if(shared_only) {
      this.modules = [];
    } else if(this.options.gui_files) {
      this.modules = this.options.gui_files.map(file => path.join(this.app_path, 'js', file));
    } else {
      super._collectModules();
    }
    if(this.options.shared_gui) {
      const shared_modules = PRDC_JSLAB_TEST_CONFIG.SHARED_GUI_TESTS.map(file => path.join(this.app_path, 'js', file));
      this.modules = [...new Set([...this.modules, ...shared_modules])];
    }
  }

  /**
   * Runs tagged workspace assertions inside the application when their suite is loaded by a GUI runner.
   * @param {Object} loaded_module Loaded test module.
   * @param {string} module_path Test file.
   * @returns {Array<PRDC_JSLAB_TEST>} Discovered tests with their original metadata.
   */
  _extractModuleTests(loaded_module, module_path) {
    const tests = super._extractModuleTests(loaded_module, module_path);
    if(!this.options.shared_gui) return tests;
    return tests.map(test => {
      if(!test.tags.includes('command-window')) return test;
      const directory = test.workspace_directory;
      const run = directory ? PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory : PRDC_JSLAB_GUI_TESTER.runWorkspaceTest;
      return new PRDC_JSLAB_TEST(test.name, assert => run.call(PRDC_JSLAB_GUI_TESTER, test, assert), {
        ...test,
        tags: ['gui', 'integration', ...test.tags.filter(tag => tag !== 'unit')],
        timeout_ms: (test.timeout_ms || 10000) + (directory ? 20000 : 5000)
      });
    });
  }

  /**
   * Reports diagnostics that arrived outside a scenario, including during shutdown.
   * @returns {void}
   */
  checkRemainingDiagnostics() {
    const messages = this.lifecycle.command_window?.command_window_errors || [];
    const diagnostics = this.lifecycle.runtimeErrors?.() || [];
    const exceptions = this.readRendererErrors(this.lifecycle.clients());
    const errors = [...this.checkDiagnostics('Command Window', messages.slice(this.command_window_errors_seen)),
      ...this.checkDiagnostics('runtime', diagnostics.slice(this.runtime_errors_seen))];
    this.command_window_errors_seen = messages.length;
    this.runtime_errors_seen = diagnostics.length;
    if(exceptions.length) errors.push(new Error(exceptions.join('\n')));
    if(errors.length) throw new AggregateError(errors, errors.map(error => error.message).join('\n'));
  }

  /**
   * Consumes previously unread renderer exceptions, even across scenario boundaries.
   * @param {Iterable<Object>} clients DevTools clients observed by the runner.
   * @returns {string[]} Formatted renderer exceptions.
   */
  readRendererErrors(clients) {
    const exceptions = [];
    for(const client of clients) {
      const first = this.renderer_errors_seen.get(client) ?? 0;
      this.renderer_errors_seen.set(client, client.errors.length);
      exceptions.push(...client.errors.slice(first).map(PRDC_JSLAB_GUI_TEST_BROWSER.formatException));
    }
    return exceptions;
  }

  /**
   * Runs one test and attributes GUI and Command Window errors to it.
   * @param {Object} test Registered test case.
   * @returns {Promise<Object>} Result after cleanup and error checks.
   */
  async _runSingleTest(test) {
    this.lifecycle.logCommand?.setScenario(test.name);
    try {
      return await this._runGuiScenario(test);
    } finally {
      this.lifecycle.logCommand?.setScenario();
    }
  }

  /** Runs and cleans up a scenario while its Command Window transcript is labeled. */
  async _runGuiScenario(test) {
    const clients = new Set(this.lifecycle.clients());
    const restore = [];
    const fixtures = Object.create(null);
    let result;
    try {
      for(const name of test.gui_requires || []) {
        const available = this.lifecycle.capabilities?.[name];
        if(typeof available === 'string' && available) return { status: 'skipped', reason: available };
        if(available !== true) throw Error('Unknown GUI test capability: ' + name);
      }
      await this.lifecycle.before?.(test);
      for(const client of this.lifecycle.clients()) clients.add(client);
      if(!test.skip) {
        for(const name of test.gui_overrides || []) {
          const install = this.lifecycle.overrides?.[name];
          if(typeof install !== 'function') throw Error('Unknown GUI test override: ' + name);
          const registered = restore.length;
          fixtures[name] = await install(cleanup => {
            if(typeof cleanup !== 'function') throw Error('Missing cleanup for GUI test override: ' + name);
            restore.push(cleanup);
          });
          if(restore.length === registered) throw Error('GUI test override did not register its cleanup: ' + name);
        }
      }
      result = await super._runSingleTest(test, Object.freeze(fixtures));
    } catch(error) {
      result = { status: 'failed', error };
    }
    const failures = [];
    if(result.status === 'failed' && globalThis.gui_test_app?.main) {
      const { main } = gui_test_app;
      try {
        const running = await main.evaluate(() => {
          if(!win_main.evaluating) return false;
          const input = win_main.command_window.code_input;
          input.setCursor(input.getCursor());
          window.getSelection()?.removeAllRanges();
          return true;
        });
        if(running) {
          await main.press('c', 2);
          await main.waitFor(() => !win_main.evaluating, 'Command Window idle after interrupting a failed scenario');
        }
      } catch(error) {
        failures.push(error);
      }
    }
    for(const cleanup of restore.reverse()) {
      try {
        await cleanup();
      } catch(error) {
        failures.push(error);
      }
    }
    try {
      await this.lifecycle.after(test, result);
    } catch(error) {
      failures.push(error);
    }
    for(const client of this.lifecycle.clients()) clients.add(client);
    const exceptions = this.readRendererErrors(clients);
    if(exceptions.length) failures.push(Error(exceptions.join('\n')));
    const messages = this.lifecycle.command_window?.command_window_errors || [];
    failures.push(...this.checkDiagnostics('Command Window', messages.slice(this.command_window_errors_seen),
      test.expected_command_errors, result.status === 'passed'));
    this.command_window_errors_seen = messages.length;
    const runtime = this.lifecycle.runtimeErrors?.() || [];
    failures.push(...this.checkDiagnostics('runtime', runtime.slice(this.runtime_errors_seen),
      test.expected_runtime_errors, result.status === 'passed'));
    this.runtime_errors_seen = runtime.length;
    if(failures.length) {
      if(result.error) failures.unshift(result.error);
      const error = failures.length === 1 ? failures[0] : new AggregateError(failures, failures.map(error => error.message).join('\n'));
      return { ...result, status: 'failed', error };
    }
    return result;
  }

  /**
   * Matches observed diagnostics against the scenario's exact declarations.
   * @param {string} source Source of the diagnostics.
   * @param {string[]} messages Observed diagnostics.
   * @param {Array<string|RegExp>} [patterns=[]] Expected diagnostics.
   * @param {boolean} require_expected Whether the scenario passed its assertions.
   * @returns {Error[]} Unexpected or missing diagnostics.
   */
  checkDiagnostics(source, messages, patterns = [], require_expected) {
    const expected = [...patterns];
    const failures = [];
    for(const message of messages) {
      const match = expected.findIndex(pattern => pattern instanceof RegExp ? message.search(pattern) !== -1 : message === pattern);
      if(match === -1) failures.push(Error('Unexpected ' + source + ' error:\n' + message));
      else expected.splice(match, 1);
    }
    if(require_expected && expected.length) failures.push(Error('Missing expected ' + source + ' errors:\n' + expected.join('\n')));
    return failures;
  }
}

exports.PRDC_JSLAB_GUI_TESTER = PRDC_JSLAB_GUI_TESTER;
