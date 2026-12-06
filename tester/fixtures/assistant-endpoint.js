/**
 * @file Loopback provider endpoint for Assistant GUI tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { createServer } = require('node:http');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { PRDC_TEST_ASSERT } = require('../../js/other-shared/tester');
const channel = 'JSLAB_GUI_TEST_ASSISTANT_ENDPOINT';
const confirmationChannel = 'JSLAB_GUI_TEST_ASSISTANT_CONFIRMATION';

/** Redirects only Assistant provider calls, preserving real fetch and abort behavior. */
function routeAssistantEndpoint(service, endpoint) {
  const fetch = service.fetch;
  service.fetch = function(url, options) {
    const target = url === 'https://api.openai.com/v1/responses' ? endpoint : url;
    return Reflect.apply(fetch, this, [target, options]);
  };
  return () => { service.fetch = fetch; };
}

/** Registers the provider override in the isolated desktop main process. */
function installAssistantEndpointHost(ipcMain, getAssistant) {
  let restore;
  ipcMain.handle(channel, (event, endpoint) => {
    if(!event.sender.getURL().endsWith('/main.html')) throw Error('Expected the isolated main renderer');
    if(!endpoint) {
      restore?.();
      restore = undefined;
      return;
    }
    if(restore || !/^http:\/\/127\.0\.0\.1:\d+\/assistant-test-[\w-]+$/.test(endpoint)) {
      throw Error('Invalid Assistant test endpoint');
    }
    restore = routeAssistantEndpoint(getAssistant(), endpoint);
  });
}

/** Listens for provider requests and lets scenarios reply or observe cancellation. */
async function installAssistantEndpoint(app, restore) {
  const key = 'assistant-test-' + randomUUID();
  const requests = [];
  const replies = [];
  let expected_authorization;
  const server = createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.setHeader('Content-Type', 'application/json');
    if(request.url !== '/' + key) {
      response.writeHead(404).end();
    } else if(request.method === 'OPTIONS') {
      response.setHeader('Access-Control-Allow-Methods', 'POST');
      response.writeHead(204).end();
    } else {
      let body = '';
      const entry = { disconnected: false,
        credentialMatches: expected_authorization !== undefined && request.headers.authorization === expected_authorization };
      response.on('close', () => { entry.disconnected = !response.writableFinished; });
      request.setEncoding('utf8');
      request.on('data', text => { body += text; });
      request.on('end', () => {
        try {
          entry.body = JSON.parse(body);
          requests.push(entry);
          if(replies.length) {
            const { value, status } = replies.shift();
            response.writeHead(status).end(JSON.stringify(value));
          }
        } catch(error) {
          response.writeHead(400).end(JSON.stringify({ error: { message: error.message } }));
        }
      });
    }
  });
  restore(async () => {
    server.closeAllConnections();
    if(server.listening) await new Promise(resolve => server.close(resolve));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/' + key;
  if(globalThis.gui_desktop) {
    const invoke = (channel, endpoint) => require('electron').ipcRenderer.invoke(channel, endpoint);
    restore(() => app.main.evaluate(invoke, channel, null));
    await app.main.evaluate(invoke, channel, endpoint);
  } else {
    restore(() => app.main.evaluate(key => {
      globalThis[key]?.();
      delete globalThis[key];
    }, key));
    await app.main.evaluate((source, key, endpoint) => {
      globalThis[key] = window.eval('(' + source + ')')(jslab_web.assistant, endpoint);
    }, routeAssistantEndpoint.toString(), key, endpoint);
  }
  return { requests, reply: (value, status = 200) => replies.push({ value, status }),
    expectCredential: value => { expected_authorization = 'Bearer ' + value; } };
}

exports.installAssistantEndpoint = installAssistantEndpoint;
exports.installAssistantEndpointHost = installAssistantEndpointHost;

/** Supplies a test response to the operating-system confirmation owned by the native Assistant. */
function installAssistantConfirmationHost(ipcMain, dialog) {
  let active;
  ipcMain.handle(confirmationChannel, (event, action, value) => {
    if(event.senderFrame !== event.sender.mainFrame || !event.sender.getURL().endsWith('/main.html')) {
      throw Error('Expected the isolated main renderer');
    }
    if(action === 'arm') {
      if(active) throw Error('An Assistant confirmation is already armed.');
      const show = dialog.showMessageBox;
      const state = active = { show };
      dialog.showMessageBox = function(owner, options) {
        if(options?.type !== 'question' || options.message !== value || !owner?.webContents?.getURL().endsWith('/assistant.html')) {
          return Reflect.apply(show, this, arguments);
        }
        return new Promise(resolve => {
          state.pending = () => ({ message: options.message, defaultId: options.defaultId, cancelId: options.cancelId });
          state.respond = accept => {
            state.pending = undefined;
            resolve({ response: accept ? 0 : options.cancelId });
          };
        });
      };
    } else if(action === 'pending') {
      return active?.pending?.();
    } else if(action === 'respond') {
      active?.respond?.(value === true);
    } else if(action === 'stop' && active) {
      active.respond?.(false);
      dialog.showMessageBox = active.show;
      active = undefined;
    }
  });
}

/** Acts on the browser confirmation or the native Assistant's operating-system dialog boundary. */
function installAssistantConfirmation({ main }, restore) {
  if(globalThis.gui_desktop) {
    const invoke = (action, value) => main.evaluate((channel, action, value) =>
      require('electron').ipcRenderer.invoke(channel, action, value), confirmationChannel, action, value);
    restore(() => invoke('stop', null));
    return async (accept, action, duringPrompt) => {
      const message = await main.evaluate(() => language.currentString(660));
      await invoke('arm', message);
      try {
        const [details] = await Promise.all([
          (async () => {
            const pending = await PRDC_TEST_ASSERT.waitFor(() => invoke('pending', null), 'the native Assistant requests edit confirmation');
            await duringPrompt?.();
            await invoke('respond', accept);
            return pending;
          })(),
          action()
        ]);
        return details;
      } finally {
        await invoke('stop', null);
      }
    };
  }
  let checkpoint;
  const pending = () => checkpoint === undefined ? undefined : main.eventsSince(checkpoint)
    .find(event => event.method === 'Page.javascriptDialogOpening');
  restore(async () => {
    if(pending()) await main.send('Page.handleJavaScriptDialog', { accept: false });
    checkpoint = undefined;
  });
  return async (accept, action) => {
    checkpoint = main.eventCheckpoint();
    const [prompt] = await Promise.all([
      (async () => {
        const event = await PRDC_TEST_ASSERT.waitFor(pending, 'Chromium opens the Assistant confirmation');
        await main.send('Page.handleJavaScriptDialog', { accept });
        checkpoint = undefined;
        return event.params;
      })(),
      action()
    ]);
    return { message: prompt.message, type: prompt.type };
  };
}

exports.installAssistantConfirmation = installAssistantConfirmation;
exports.installAssistantConfirmationHost = installAssistantConfirmationHost;

/** Holds the response to a real Assistant request for Editor context. */
function installNativeAssistantContextHost(ipcMain, getApplication) {
  let probe;
  ipcMain.handle('JSLAB_GUI_TEST_ASSISTANT_CONTEXT', (event, action) => {
    const application = getApplication();
    if(event.sender !== application.win_main.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw Error('Expected the main test renderer.');
    }
    if(action === 'restore') {
      probe?.restore();
      probe = undefined;
      return;
    }
    if(action === 'status') return probe?.status();
    if(action === 'release') return probe?.release();
    if(action !== 'hold' || probe) throw Error('Expected a new Assistant context observation.');
    const contents = application._liveContents(application.win_editor);
    if(!contents) throw Error('Expected a live script Editor.');
    const execute = contents.executeJavaScript;
    const descriptor = Object.getOwnPropertyDescriptor(contents, 'executeJavaScript');
    const gate = Promise.withResolvers();
    let held;
    const restore = () => {
      if(contents.isDestroyed()) return;
      if(descriptor) Object.defineProperty(contents, 'executeJavaScript', descriptor);
      else delete contents.executeJavaScript;
    };
    contents.executeJavaScript = async function(source, ...args) {
      if(source !== 'win_editor.getAssistantContext()') return execute.call(this, source, ...args);
      restore();
      const context = await execute.call(this, source, ...args);
      held = { path: context?.path };
      await gate.promise;
      return context;
    };
    probe = {
      status: () => held,
      release: gate.resolve,
      restore() {
        if(!held) restore();
        gate.resolve();
      }
    };
  });
}

/** Coordinates a held Editor context reply from the visible test application. */
function installNativeAssistantContext({ main }, restore) {
  const invoke = action => main.evaluate(action =>
    require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_ASSISTANT_CONTEXT', action), action);
  restore(() => invoke('restore'));
  return { hold: () => invoke('hold'), status: () => invoke('status'), release: () => invoke('release') };
}

exports.installNativeAssistantContextHost = installNativeAssistantContextHost;
exports.installNativeAssistantContext = installNativeAssistantContext;
