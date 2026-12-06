/**
 * @file Controls delivery of native Presentation Editor captures and paint callbacks
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { randomUUID } = require('node:crypto');

/** Observes whether a captured bitmap changes the thumbnail list after close starts. */
function installPresentationCapture(restore) {
  const binding = '__jslabPresentationCapture' + randomUUID().replaceAll('-', '');
  let report, restoreView;
  restore(() => restoreView?.());
  return async editor => {
    await editor.watchBinding(binding, data => { report = JSON.parse(data); }, restore);
    const evaluate = (action, ...args) => editor.evaluate(action, binding, ...args);
    restoreView = () => {
      if(editor.socket.readyState === WebSocket.OPEN) return evaluate(key => window[key].restore());
    };
    await evaluate(key => {
      const controller = presentation_editor;
      const view = controller.webview;
      const capturePage = view.capturePage;
      const descriptor = Object.getOwnPropertyDescriptor(view, 'capturePage');
      const state = { ready: false };
      const hold = new Promise(resolve => { state.release = resolve; });
      Object.assign(window[key], {
        state,
        restore() {
          state.release();
          if(descriptor) Object.defineProperty(view, 'capturePage', descriptor);
          else delete view.capturePage;
        }
      });
      view.capturePage = async function(...args) {
        const image = await capturePage.apply(this, args);
        if(state.ready) return image;
        state.ready = !image.isEmpty();
        if(state.ready) await hold;
        return image;
      };
    });
    return {
      ready: () => evaluate(key => window[key].state.ready),
      observeClose: () => evaluate(key => {
        const controller = presentation_editor;
        const images = () => [...document.querySelectorAll('#slide-thumbnails img')].map(image => image.getAttribute('src'));
        const original = JSON.stringify(images());
        void controller.thumb_render_task.then(() => {
          window[key](JSON.stringify({ thumbnailsUnchanged: original === JSON.stringify(images()),
            closed: controller.thumbnail_view_closed, pendingTimer: Boolean(controller.thumb_render_timer) }));
        });
      }),
      release: () => evaluate(key => window[key].state.release()),
      report: () => report
    };
  };
}

exports.installPresentationCapture = installPresentationCapture;

/** Holds delivery of real animation frame callbacks inside a disposable preview. */
function installPresentationPaintGate(restore) {
  const id = 'gui-paint-preview-' + randomUUID();
  let dispose;
  restore(() => dispose?.());
  return async editor => {
    dispose = () => editor.evaluate(id => document.getElementById(id)?.remove(), id);
    try {
      return await editor.evaluate(async id => {
        const frame = document.createElement('iframe');
        frame.id = id;
        frame.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;border:0';
        document.body.appendChild(frame);
        const preview = frame.contentWindow;
        const requested = [];
        const canceled = [];
        const held = new Map();
        const request = preview.requestAnimationFrame.bind(preview);
        const cancel = preview.cancelAnimationFrame.bind(preview);
        preview.requestAnimationFrame = callback => {
          const id = request(time => held.set(id, () => callback(time)));
          requested.push(id);
          return id;
        };
        preview.cancelAnimationFrame = id => {
          canceled.push(id);
          held.delete(id);
          cancel(id);
        };
        const started = preview.performance.now();
        await preview.eval(presentation_editor._thumbnailPaintWaitSource());
        return { requested, canceled, pending: held.size, elapsed: preview.performance.now() - started };
      }, id);
    } finally {
      await dispose();
      dispose = undefined;
    }
  };
}

exports.installPresentationPaintGate = installPresentationPaintGate;
