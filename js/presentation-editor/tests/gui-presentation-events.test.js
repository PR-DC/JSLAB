/**
 * @file Presentation event lifecycle, resource failures and thumbnail interactions
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

if(globalThis.gui_test_app) {
  const { withPresentationEditor, selectSource } = require('./gui-presentation-editor.test');
  const native = globalThis.gui_desktop;

  tests.add('Presentation Editor closes while a real thumbnail is still pending', async function(assert, fixtures) {
    const pendingImage = fixtures['presentation-assets']?.thumbnailImage;
    await withPresentationEditor(assert, async (editor, _directory, wid) => {
      if(native) await editor.waitFor(() => !presentation_editor.thumb_render_in_flight, 'initial thumbnails finish');
      const capture = native ? await fixtures['presentation-capture'](editor) : undefined;
      let captureReleased = false;
      let abortedRequests;
      try {
        const source = '#code .CodeMirror:not([style*="display: none"]) .CodeMirror-lines';
        if(capture) {
          await selectSource(editor, 'css');
          await editor.click(source);
          await editor.press('End', 2);
          await editor.type('\nslide { background-color: rgb(120, 40, 80); }');
          await editor.waitFor(() => presentation_editor.hasUnsavedChanges(), 'the edited stylesheet is a draft');
          await editor.click('#tab-save');
          await editor.waitFor(() => !presentation_editor.hasUnsavedChanges(), 'saving refreshes the presentation preview');
          await assert.waitFor(capture.ready, 'Electron captures a real thumbnail bitmap', 15000);
          await capture.observeClose();
        } else {
          await assert.waitFor(pendingImage.requested, 'Chromium requests the thumbnail image');
          await editor.waitFor(url => document.querySelector('.slide-thumb[data-index="1"].loading iframe')?.srcdoc.includes(url),
            'the second browser thumbnail still awaits its image', 15000, pendingImage.url);
        }
        await selectSource(editor, 'js');
        await editor.click(source);
        await editor.press('End', 2);
        await editor.type('\n// Unsaved presentation draft');
        await editor.waitFor(() => presentation_editor.hasUnsavedChanges(), 'the script draft will require a close decision');
        if(pendingImage) {
          assert.ok(pendingImage.pending(), 'the thumbnail image request is still open');
          abortedRequests = pendingImage.aborted();
        }

        await PRDC_JSLAB_GUI_TESTER.runCommand(gui_test_app.main, 'await closeWindow(' + wid + ');', 'close-pending-thumbnail');
        await editor.click('#close-dialog-discard');
        if(capture) {
          await editor.waitFor(() => presentation_editor.thumbnail_view_closed, 'the editor starts thumbnail cleanup');
          captureReleased = true;
          await capture.release();
          const result = await assert.waitFor(capture.report, 'the retiring editor reports the completed capture');
          assert.deepEqual(result, { thumbnailsUnchanged: true, closed: true, pendingTimer: false });
        } else {
          await gui_test_app.main.waitVisible('[data-window-id="' + wid + '"]', false);
          await assert.waitFor(() => pendingImage.aborted() > abortedRequests, 'closing the editor aborts its pending image request');
        }
      } finally {
        if(capture && !captureReleased && editor.socket.readyState === WebSocket.OPEN) await capture.release();
      }
    }, pendingImage?.url);
  }, { tags: ['gui', 'presentation-editor-thumbnail-close'],
    gui_overrides: [native ? 'presentation-capture' : 'presentation-assets'], timeout_ms: 65000 });

  tests.add('Presentation Editor cancels a native thumbnail frame when delivery is delayed', async function(assert, fixtures) {
    await withPresentationEditor(assert, async editor => {
      const result = await fixtures['presentation-paint-gate'](editor);
      assert.ok(result.elapsed >= 280, 'the thumbnail wait settles on its timer');
      assert.equal(result.requested.length, 1);
      assert.deepEqual(result.canceled, result.requested);
      assert.equal(result.pending, 0);
    });
  }, { tags: ['gui', 'presentation-editor-thumbnail-paint'], gui_overrides: ['presentation-paint-gate'],
    gui_requires: ['native-presentation-thumbnail-capture'], timeout_ms: 65000 });

  tests.add('Presentation Viewer recovers from broken media and remembers failed script loads', async function(assert, fixtures) {
    const { withPresentationViewer } = require('../../windows/tests/gui-presentation-viewer.test');
    const { base, invalidMedia, scriptRequests } = fixtures['presentation-assets'];
    const project = {
      slide: `<slide style="padding: 48px">
        <button id="load-media" style="font-size: 36px">Load slide media</button>
        <button id="probe-media-timeout" style="font-size: 36px">Wait again for slide media</button>
        <button id="load-scripts" style="font-size: 36px">Load slide library</button>
        <img id="broken-image" width="80" height="80">
        <video id="broken-video" width="100" height="80" preload="auto"></video>
        <output id="media-state"></output>
        <output id="timeout-state"></output>
        <output id="script-state"></output>
      </slide>`,
      script: `
        document.querySelector('#load-media').addEventListener('click', async () => {
          const state = document.querySelector('#media-state');
          const image = document.querySelector('#broken-image');
          const video = document.querySelector('#broken-video');
          image.addEventListener('error', () => { image.dataset.failed = 'true'; }, { once: true });
          image.src = ${JSON.stringify(base + '/invalid-image.png')};
          video.src = ${JSON.stringify(base + '/invalid-video.webm')};
          video.load();
          state.textContent = 'Waiting for image and video';
          await presentation._waitForSlideAssets(image.closest('slide'), 20000);
          const capture = await presentation.prepareSlideForCapture(0);
          state.textContent = capture.ready ? 'Slide ready' : 'Capture not ready';
        }, { once: true });
        document.querySelector('#probe-media-timeout').addEventListener('click', async () => {
          const video = document.querySelector('#broken-video');
          const slide = video.closest('slide');
          for(let i = 0; i < 3; i++) await presentation._waitForSlideAssets(slide, 100);
          document.querySelector('#timeout-state').textContent = video.readyState === 0 && !video.error ? 'Timed out' : 'Media settled';
        }, { once: true });
        document.querySelector('#load-scripts').addEventListener('click', async () => {
          const missing = ${JSON.stringify(base + '/missing-library.js')};
          const available = ${JSON.stringify(base + '/viewer-library.js')};
          const fallback = await presentation._loadScriptCandidatesOnce('loader-fallback', [missing, available]);
          const failed = await presentation._loadScriptOnce('loader-failure', missing);
          const retried = await presentation._loadScriptOnce('loader-failure', available);
          document.querySelector('#script-state').textContent = JSON.stringify({ fallback, failed, retried });
        }, { once: true });
      `
    };
    await withPresentationViewer(assert, async viewer => {
      const output = () => viewer.evaluate(() => document.querySelector('#media-state').textContent);
      await viewer.click('#load-media');
      await assert.waitFor(() => invalidMedia.requested('image.png') && invalidMedia.requested('video.webm'),
        'the browser requests both assets');
      assert.equal(await output(), 'Waiting for image and video');
      const videoListeners = () => Promise.all(['loadeddata', 'error']
        .map(type => viewer.eventListenerCount('#broken-video', type)));
      const loadingListeners = await videoListeners();
      assert.ok(loadingListeners.every(count => count >= 1), JSON.stringify(loadingListeners));
      await viewer.click('#probe-media-timeout');
      await viewer.waitFor(() => document.querySelector('#timeout-state').textContent === 'Timed out',
        'three waits time out while the actual media is pending');
      assert.deepEqual(await videoListeners(), loadingListeners);
      invalidMedia.release('image.png');
      await viewer.waitFor(() => document.querySelector('#broken-image').dataset.failed === 'true', 'the image decoder reports failure');
      assert.equal(await output(), 'Waiting for image and video');
      invalidMedia.release('video.webm');
      await viewer.waitFor(() => document.querySelector('#media-state').textContent === 'Slide ready' &&
        Boolean(document.querySelector('#broken-video').error) && Boolean(document.querySelector('#broken-image[data-failed]')),
      'both decoder errors settle before the asset timeout', 5000);
      assert.deepEqual(await videoListeners(), [0, 0]);
      await viewer.click('#load-scripts');
      const scriptResult = await viewer.waitFor(() => {
        const state = document.querySelector('#script-state');
        if(state.dataset.executed && state.textContent) return JSON.parse(state.textContent);
      }, 'the browser executes the fallback script and keeps the failed load cached');
      assert.deepEqual(scriptResult, { fallback: true, failed: false, retried: false });
      assert.deepEqual(scriptRequests(), { '/missing-library.js': 2, '/viewer-library.js': 1 });
      assert.equal(await viewer.evaluate(() => [...document.scripts].some(script => script.src.endsWith('/missing-library.js'))), false);
      await viewer.click('#slides-cont slide.active');
      await viewer.press('ArrowRight');
      await viewer.waitFor(() => document.querySelector('#slides-cont slide:nth-of-type(2)').matches('.active'),
        'the viewer can still advance to the next slide');
    }, project);
  }, { tags: ['gui', 'presentation-asset-errors'], gui_overrides: ['presentation-assets'], timeout_ms: 60000 });
}

exports.MODULE_TESTS = tests;
