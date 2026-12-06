/**
 * @file Presentation navigation and stopwatch interaction tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

/** Opens the viewer for a real presentation created from the Command Window. */
async function withPresentationViewer(assert, action, project = {}) {
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'create and open a Presentation Viewer project',
    timeout_ms: 25000,
    return_value: true,
    fun: async function(assert, directory, project) {
      const title = 'JSLAB GUI Presentation Viewer';
      assert.equal(await createPresentation(directory, { presentation_mode: 'standalone' }, false), true);
      if(project.assets) {
        const { base, files } = project.assets;
        await Promise.all(files.map(async file => {
          const response = await fetch(base + '/' + file);
          assert.equal(response.status, 200, file);
          const destination = pathJoin(directory, file);
          writeFile(destination, new Uint8Array(await response.arrayBuffer()));
          assert.ok(existFile(destination), file);
        }));
        await updatePresentation(directory);
        const flags = jsl.inter.presentation._readPresentationResourceFlags(directory);
        assert.equal(flags.pdfjs, true, 'The project includes PDF.js');
        assert.equal(flags.plotly, true, 'The project includes Plotly');
        for(const file of files.filter(file => /\.(pdf|json)$/.test(file))) {
          jsl.inter.presentation._fileToBuffer(directory, file);
        }
      }
      if(project.slide) {
        const filename = pathJoin(directory, 'index.html');
        writeFile(filename, readFile(filename, 'utf8').replace(/<slide>[\s\S]*?<\/slide>/, project.slide));
      }
      if(project.script) {
        writeFile(pathJoin(directory, 'main.js'), project.script);
      }
      const context = await openPresentation(directory);
      assert.ok(context);
      const win = context.getWindow();
      try {
        await win.setTitle(title);
        return { wid: win.wid, title };
      } catch(error) {
        await win.close();
        throw error;
      }
    },
    workspace_directory: {
      args: [project],
      verify: async (assert, { wid, title }) => {
        let connected = false;
        const closeViewer = () => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'close the real Presentation Viewer',
          fun: async function(assert, wid) { await closeWindow(wid); }
        }, assert, wid);
        try {
          await PRDC_JSLAB_GUI_TESTER.withManagedWindow(wid, title, async surface => {
            connected = true;
            try {
              const viewer = globalThis.gui_desktop ? surface : surface.frame('body > iframe');
              await viewer.waitFor(() => document.querySelector('#slides-cont slide.active')?.getClientRects().length,
                'the presentation opens on its first slide', 15000);
              await viewer.click('#slides-cont slide.active');
              await action(viewer, wid);
            } finally {
              await closeViewer();
            }
          });
        } finally {
          if(!connected) await closeViewer();
        }
      }
    }
  }, assert);
}

/** Waits for a visible slide and for the outgoing transition to finish. */
function waitForPresentationSlide(viewer, number) {
  return viewer.waitFor(number => {
    const slides = [...document.querySelectorAll('#slides-cont > slide')];
    return slides[number - 1]?.matches('.active') && slides[number - 1].getClientRects().length > 0 &&
      !slides.some(slide => slide.matches('.slide-in, .slide-out'));
  }, 'presentation slide ' + number, 5000, number);
}

/** Publishes a generated project to the fixture server and opens it in a visible browser. */
async function withPublishedPresentation(assert, assets, project, action) {
  const { base, exportPaths, openPublishedViewer } = assets;
  await PRDC_JSLAB_GUI_TESTER.withWorkspaceDirectory({
    name: 'publish the generated presentation to a loopback site',
    timeout_ms: 25000,
    fun: async function(assert, directory, base, files, project) {
      assert.equal(await createPresentation(directory, { presentation_mode: 'standalone' }, false), true);
      const filename = pathJoin(directory, 'index.html');
      const html = readFile(filename, 'utf8');
      const last = html.lastIndexOf('</slide>');
      assert.ok(last >= 0);
      const slides = html.slice(0, last) + (project.last_slide || '') + html.slice(last);
      const content = [project.first_slide, project.second_slide];
      let number = 0;
      writeFile(filename, slides.replace(/<\/slide>/g, tag => (content[number++] || '') + tag));
      if(project.modules) jsl.inter.presentation._writePresentationGlobals(directory, project.modules);
      await Promise.all(files.map(async file => {
        const upload = await fetch(base + '/presentation/' + file, { method: 'POST', body: readFile(pathJoin(directory, file), 'utf8') });
        assert.equal(upload.status, 204, file);
      }));
    },
    workspace_directory: {
      args: [base, exportPaths, project],
      verify: () => openPublishedViewer(project.hash, action)
    }
  }, assert);
}

if(globalThis.gui_test_app) {
  const options = { tags: ['gui', 'presentation-viewer-migration'], timeout_ms: 50000 };

  tests.add('Presentation Viewer navigates with controls, keyboard, wheel and drag and settles transitions', async function(assert) {
    await withPresentationViewer(assert, async viewer => {
      const controls = '#slide-controls';
      const input = '#set-slide';
      const slide = number => waitForPresentationSlide(viewer, number);
      await slide(1);
      await viewer.press('s', 2);
      await viewer.waitVisible(controls);
      for(const [button, number] of [['next', 2], ['prev', 1], ['last', 3], ['first', 1]]) {
        await viewer.click('#' + button + '-slide');
        await slide(number);
      }
      for(const [value, number] of [['2', 2], ['999', 2], ['-10', 2]]) {
        await viewer.fill(input, value);
        await viewer.press('Tab');
        await slide(number);
      }
      await viewer.click('#slides-cont slide.active');
      await viewer.press('s', 2);
      await viewer.waitVisible(controls, false);
      for(const [key, number] of [['ArrowRight', 3], ['ArrowLeft', 2], ['PageUp', 1], ['PageDown', 2]]) {
        await viewer.press(key);
        await slide(number);
      }
      const active = '#slides-cont slide.active';
      await viewer.scroll(active, 125);
      await slide(3);
      await viewer.withPointerDrag(active, move => move(120, 0));
      await slide(2);
      await viewer.evaluate(() => {
        const style = document.createElement('style');
        style.id = 'gui-transition-probe';
        style.textContent = `
          #slides-cont > slide:is(.slide-in, .slide-out) { animation-play-state: paused; }
          @keyframes guiSlideChildAnimation { to { opacity: 0.7; } }
        `;
        document.head.appendChild(style);
      });
      await viewer.press('ArrowRight');
      await viewer.waitVisible('#slides-cont .slide-in');
      const ends = number => viewer.eventListenerCount('#slides-cont > slide:nth-of-type(' + number + ')', 'animationend');
      assert.equal(await ends(2), 1);
      assert.equal(await ends(3), 1);
      await viewer.evaluate(() => window.postMessage({ set: 0 }, location.origin === 'null' ? '*' : location.origin));
      await slide(1);
      assert.equal(await ends(2), 0, 'the jump removes the outgoing animation listener');
      assert.equal(await ends(3), 0, 'the jump removes the incoming animation listener');
      await viewer.waitVisible('#slides-cont > slide:nth-of-type(3)', false);
      await viewer.press('ArrowRight');
      await viewer.waitVisible('#slides-cont .slide-in');
      await viewer.evaluate(() => {
        const child = document.createElement('span');
        child.id = 'gui-slide-child';
        child.textContent = 'Child animation';
        child.style.animation = 'guiSlideChildAnimation 30ms';
        child.addEventListener('animationend', event => {
          child.dataset.animationEnded = String(event.isTrusted);
        }, { once: true });
        document.querySelector('#slides-cont .slide-in').appendChild(child);
      });
      await viewer.waitFor(() => document.querySelector('#gui-slide-child')?.dataset.animationEnded === 'true',
        'the child dispatches a real animationend event');
      assert.equal(await ends(2), 1, 'a bubbling child event does not remove the slide listener');
      assert.ok(await viewer.evaluate(() => document.querySelector('#slides-cont > slide:nth-of-type(2)').matches('.slide-in')));
      await viewer.evaluate(() => document.querySelector('#gui-transition-probe').remove());
      await slide(2);
      assert.equal(await ends(1), 0);
      assert.equal(await ends(2), 0);
      await viewer.evaluate(() => {
        const stage = document.querySelector('#slides-cont');
        for(const type of ['pointerup', 'pointercancel']) {
          stage.addEventListener(type, event => {
            if(event.isTrusted && event.pointerType === 'touch') stage.dataset.lastTouchEvent = event.type;
          });
        }
      });
      const waitForTouch = type => viewer.waitFor(type =>
        document.querySelector('#slides-cont').dataset.lastTouchEvent === type, 'the viewer receives ' + type, 5000, type);
      await viewer.swipeTouch(active, -120, 0, { cancel: true });
      await waitForTouch('pointercancel');
      await slide(2);
      await viewer.swipeTouch(active, -120, 0);
      await waitForTouch('pointerup');
      await slide(3);
    });
  }, { ...options, tags: [...options.tags, 'presentation-viewer-input'] });

  tests.add('Published Presentation Viewer follows slide links and manages keepalive requests', async function(assert, fixtures) {
    const assets = fixtures['presentation-assets'];
    const { keepalive } = assets;
    const project = {
      hash: '#s2',
      first_slide: '<p><a href="./closed.html" id="leave-presentation">Leave presentation</a></p>',
      last_slide: '<p><a href="#s1" id="return-to-start">Return to start</a></p>'
    };
    await withPublishedPresentation(assert, assets, project, async viewer => {
      await waitForPresentationSlide(viewer, 2);
      await viewer.click('#slides-cont slide.active');
      await viewer.press('ArrowRight');
      await waitForPresentationSlide(viewer, 3);
      assert.equal(await viewer.evaluate(() => location.hash), '#s3');
      await viewer.click('#return-to-start');
      await waitForPresentationSlide(viewer, 1);
      assert.equal(await viewer.evaluate(() => location.hash), '#s1');
      await assert.waitFor(() => keepalive.count() > 0, 'the published viewer sends its first keepalive');
      await viewer.advanceVirtualTime(12000);
      assert.equal(keepalive.count(), 1, 'a pending keepalive prevents duplicate requests');
      await viewer.send('Emulation.setVirtualTimePolicy', { policy: 'advance' });
      keepalive.complete(0);
      await viewer.waitFor(() => performance.getEntriesByName(location.origin + '/keepalive', 'resource').length > 0,
        'Chromium receives the completed keepalive response');
      await viewer.advanceVirtualTime(12000);
      await assert.waitFor(() => keepalive.count() > 1, 'the next keepalive follows the completed response');
      assert.equal(keepalive.count(), 2);
      await viewer.send('Emulation.setVirtualTimePolicy', { policy: 'advance' });
      await viewer.click('#leave-presentation');
      await viewer.waitFor(() => location.pathname === '/presentation/closed.html', 'the viewer navigates away');
      await assert.waitFor(() => keepalive.wasAborted(1), 'leaving the viewer cancels the pending keepalive');
      await viewer.advanceVirtualTime(12000);
      assert.equal(keepalive.count(), 2, 'the retired viewer initiates no further requests');
    });
  }, { ...options, tags: [...options.tags, 'presentation-keepalive'], gui_overrides: ['presentation-assets'] });

  tests.add('Published Presentation Viewer typesets its equation after the real MathJax startup', async function(assert, fixtures) {
    const assets = fixtures['presentation-assets'];
    const project = {
      hash: '#s1',
      first_slide: String.raw`<p id="study-equation">\(\frac{1}{2}\)</p>`,
      modules: ['latex']
    };
    await withPublishedPresentation(assert, assets, project, async viewer => {
      await viewer.waitVisible('#study-equation');
      await assert.waitFor(assets.mathStartup.requested, 'MathJax holds startup on the fixture request');
      assert.equal(await viewer.evaluate(() => typeof MathJax.typesetPromise), 'function');
      assert.equal(await viewer.evaluate(() => document.querySelector('#study-equation').textContent.trim()), String.raw`\(\frac{1}{2}\)`);
      await viewer.waitVisible('#study-equation mjx-container', false);
      assets.mathStartup.release();
      await viewer.waitVisible('#study-equation mjx-container mjx-mfrac');
      await viewer.click('#slides-cont slide.active');
      await viewer.press('ArrowRight');
      await waitForPresentationSlide(viewer, 2);
    });
  }, { ...options, tags: [...options.tags, 'presentation-mathjax-startup'], gui_overrides: ['presentation-assets'] });

  tests.add('Published Presentation Viewer cancels a slide equation when closed during MathJax startup', async function(assert, fixtures) {
    const assets = fixtures['presentation-assets'];
    const project = {
      hash: '#s1',
      first_slide: String.raw`<p id="pending-equation">\(\frac{1}{2}\)</p>` +
        '<p><a href="./closed.html" id="leave-pending-equation">Leave presentation</a></p>',
      modules: ['latex']
    };
    await withPublishedPresentation(assert, assets, project, async viewer => {
      await viewer.waitVisible('#pending-equation');
      await assert.waitFor(assets.mathStartup.requested, 'the real MathJax startup reaches its held network request');
      await viewer.waitVisible('#pending-equation mjx-container', false);
      const binding = '__jslabTestMathJaxClose';
      let disposal, restore;
      try {
        await viewer.watchBinding(binding, message => { disposal = message; }, cleanup => { restore = cleanup; });
        await viewer.evaluate(binding => {
          const equation = document.querySelector('#pending-equation');
          const slide = equation.closest('slide');
          const ready = presentation.ensureMathJax();
          const typesetting = presentation._typesetMath(equation);
          const slideRender = presentation._ensureSlideMath(slide);
          void Promise.all([ready, typesetting, slideRender]).then(([ready, typeset]) => {
            window[binding](JSON.stringify({ ready, typeset, output: Boolean(equation.querySelector('mjx-container')),
              pending: Boolean(slide._math_typeset_promise) }));
          });
        }, binding);
        await viewer.click('#leave-pending-equation');
        await viewer.waitFor(() => location.pathname === '/presentation/closed.html', 'the published viewer navigates away');
        const report = await assert.waitFor(() => disposal, 'the retiring viewer reports the canceled startup and equation');
        assert.deepEqual(JSON.parse(report), { ready: false, typeset: false, output: false, pending: false });
      } finally {
        await restore?.();
      }
    });
  }, { ...options, tags: [...options.tags, 'presentation-mathjax-close'], gui_overrides: ['presentation-assets'] });

  tests.add('Published Presentation Viewer retries a failed MathJax render and closes during a later render', async function(assert, fixtures) {
    const assets = fixtures['presentation-assets'];
    const equationError = 'The slide equation asset was unavailable';
    const { mathStartup, mathDependencies } = assets;
    const project = {
      hash: '?lazy#s1',
      modules: ['latex'],
      first_slide: String.raw`<p id="retry-equation" data-equation-asset>\(\frac{1}{2}\)</p>
        <button id="retry-formula">Retry equation</button>
        <script>
          document.querySelector('#retry-formula').addEventListener('click', event => {
            void presentation._ensureSlideMath(event.currentTarget.closest('slide'));
          });
        </script>`,
      second_slide: String.raw`<p id="retire-equation" data-equation-asset>\(\frac{5}{6}\)</p>
        <button id="close-equation">Close viewer</button><output id="equation-close-state"></output>
        <script>
          document.querySelector('#close-equation').addEventListener('click', async event => {
            const slide = event.currentTarget.closest('slide');
            await Promise.all([slide._math_typeset_promise, window.__JSLAB_RENDERER_CLOSE__()]);
            document.querySelector('#equation-close-state').textContent = JSON.stringify({
              typeset: Boolean(slide._math_typeset), pending: Boolean(slide._math_typeset_promise)
            });
          });
        </script>`
    };
    await withPublishedPresentation(assert, assets, project, async viewer => {
      await assert.waitFor(mathStartup.requested, 'MathJax requests its project startup asset');
      mathStartup.release();
      const errors = [];
      const stopObserving = await viewer.observeConsole(({ type, args }) => {
        if(type === 'error') errors.push(args.map(entry => entry.description || entry.value).join(' '));
      });
      try {
        await assert.waitFor(() => mathDependencies.count() === 1, 'typesetting requests the first equation asset');
        mathDependencies.release(0, { error: equationError });
        await viewer.waitFor(() => document.querySelector('#retry-equation').closest('slide')._math_typeset_promise === null,
          'the failed typesetting attempt settles');
        await viewer.waitVisible('#retry-equation mjx-container', false);
        assert.equal(errors.length, 1, JSON.stringify(errors));
        assert.ok(errors[0].includes(equationError), errors[0]);

        await viewer.click('#retry-formula');
        await assert.waitFor(() => mathDependencies.count() === 2, 'retrying requests a new equation asset');
        mathDependencies.release(1, { tex: String.raw`\(\frac{3}{4}\)` });
        await viewer.waitVisible('#retry-equation mjx-mfrac');
        assert.equal(await viewer.evaluate(() => document.querySelector('#retry-equation').closest('slide')._math_typeset), true);

        await viewer.press('ArrowRight');
        await waitForPresentationSlide(viewer, 2);
        await assert.waitFor(() => mathDependencies.count() === 3, 'the second slide starts typesetting before close');
        await viewer.click('#close-equation');
        const closed = await viewer.waitFor(() => {
          const result = document.querySelector('#equation-close-state').textContent;
          return result && JSON.parse(result);
        }, 'the viewer settles the second typeset before its asset responds');
        assert.deepEqual(closed, { typeset: false, pending: false });
        mathDependencies.release(2, { error: 'Equation resource retired before completion' });
        await viewer.waitFor(() => performance.getEntriesByType('resource')
          .filter(entry => entry.name.endsWith('/mathjax-equation.json')).length === 3, 'the browser receives the late response');
        await viewer.waitVisible('#retire-equation mjx-container', false);
        assert.equal(errors.length, 1, JSON.stringify(errors));
      } finally {
        stopObserving();
      }
    });
  }, { tags: ['gui', 'presentation-mathjax-render-retry'], gui_overrides: ['presentation-assets'], timeout_ms: 65000 });

  tests.add('Presentation Viewer stopwatch starts, stops, resets and can be moved and resized', async function(assert) {
    await withPresentationViewer(assert, async viewer => {
      const watch = '#presentation-stopwatch';
      const time = watch + ' .time';
      const box = () => viewer.evaluate(watch => document.querySelector(watch).getBoundingClientRect().toJSON(), watch);
      const choose = async action => {
        await viewer.rightClick(watch);
        await viewer.click('#presentation-stopwatch-menu [data-action=' + action + ']');
      };
      await viewer.waitVisible(watch, false);
      await viewer.press('F9');
      await viewer.waitVisible(watch);
      await choose('start');
      await viewer.waitFor(time => document.querySelector(time).textContent !== '00:00', 'stopwatch advances', 5000, time);
      await choose('stop');
      const stopped = await viewer.evaluate(time => document.querySelector(time).textContent, time);
      const original = await box();
      await viewer.withPointerDrag(watch, move => move(55, 35));
      const moved = await box();
      assert.ok(moved.left > original.left || moved.top > original.top);
      for(const [corner, x, y] of [['se', 25, 20], ['nw', -25, -15], ['ne', 20, -10], ['sw', -20, 15]]) {
        const before = await box();
        await viewer.withPointerDrag(watch + ' .resize-handle.' + corner, move => move(x, y));
        const after = await box();
        assert.ok(after.width > before.width || after.height > before.height);
      }
      const expanded = await box();
      await viewer.withPointerDrag(watch + ' .resize-handle.se', move => move(15 - expanded.width, 15 - expanded.height));
      const collapsed = await box();
      assert.equal(collapsed.width, 80);
      assert.equal(collapsed.height, 36);
      assert.equal(await viewer.evaluate(time => document.querySelector(time).textContent, time), stopped);
      await choose('reset');
      assert.equal(await viewer.evaluate(time => document.querySelector(time).textContent, time), '00:00');
      await viewer.rightClick(watch);
      await viewer.waitVisible('#presentation-stopwatch-menu');
      await viewer.click('#slides-cont slide.active');
      await viewer.waitVisible('#presentation-stopwatch-menu', false);
      await viewer.press('F9');
      await viewer.waitVisible(watch, false);
    });
  }, options);

  tests.add('Presentation Viewer renders buffered assets and releases PDF and Plotly resources when replaced or closed', async function(assert, fixtures) {
    const { base, files, delayedAsset, missingRequested, observeRelease, releasedMedia } = fixtures['presentation-assets'];
    const slowPdf = delayedAsset('/delayed.pdf');
    const slowChart = delayedAsset('/delayed.json');
    const missing = base + '/unavailable.pdf';
    const project = {
      assets: { base, files },
      slide: `<slide style="padding: 48px">
        <button id="load-slow-pdf" style="font-size: 36px">Load slow PDF</button>
        <button id="replace-pdf" style="font-size: 36px">Load another PDF</button>
        <button id="load-plot" style="font-size: 36px">Load slow chart</button>
        <button id="hide-plot" style="font-size: 36px">Hide chart</button>
        <button id="show-plot" style="font-size: 36px">Show another chart</button>
        <button id="missing-pdf" style="font-size: 28px">Open unavailable PDF</button>
        <output id="pdf-status"></output>
        <img-pdf src="res/red.pdf" width="240"></img-pdf>
        <plot-json src="res/first.json" width="600" height="400"></plot-json>
      </slide>`,
      script: `
        const documentPdf = document.querySelector('img-pdf');
        const documentPlot = document.querySelector('plot-json');
        const replacePdf = document.querySelector('#replace-pdf');
        const loadSlowPdf = document.querySelector('#load-slow-pdf');
        const hidePlot = document.querySelector('#hide-plot');
        loadSlowPdf.addEventListener('click', () => {
          loadSlowPdf.previousPdf = documentPdf._pdf_loading;
          documentPdf.setAttribute('src', ${JSON.stringify(slowPdf.url)});
          loadSlowPdf.pendingRender = documentPdf._render_promise;
        });
        replacePdf.addEventListener('click', () => documentPdf.setAttribute('src', 'res/blue.pdf'));
        document.querySelector('#load-plot').addEventListener('click', () => {
          documentPlot.setAttribute('src', ${JSON.stringify(slowChart.url)});
          document.querySelector('#load-plot').pendingRender = documentPlot._render_promise;
        });
        hidePlot.addEventListener('click', () => {
          hidePlot.previousPlot = documentPlot.querySelector('.js-plotly-plot');
          hidePlot.previousRender = documentPlot._render_promise;
          documentPlot.removeAttribute('src');
        });
        document.querySelector('#show-plot').addEventListener('click', () => {
          documentPlot.setAttribute('src', 'res/second.json');
        });
        document.querySelector('#missing-pdf').addEventListener('click', async () => {
          const status = document.querySelector('#pdf-status');
          try {
            await PRDC_JSLAB_PRESENTATION_VIEWER_HELPER.loadFileBuf(${JSON.stringify(missing)});
            status.textContent = 'PDF loaded';
          } catch(error) {
            status.textContent = error.message;
          }
        });`
    };
    await withPresentationViewer(assert, async viewer => {
      const pdfColor = (red, blue) => viewer.waitFor((red, blue) => {
        const canvas = document.querySelector('img-pdf canvas');
        if(!canvas?.width) return false;
        const [r, g, b, alpha] = canvas.getContext('2d').getImageData(8, 8, 1, 1).data;
        return r === red && g === 0 && b === blue && alpha === 255;
      }, 'PDF page renders its expected color', 15000, red, blue);
      const chartValue = value => viewer.waitFor(value =>
        document.querySelector('plot-json .js-plotly-plot')?.data?.[0]?.y?.[1] === value,
      'Plotly displays the expected trace', 15000, value);

      await pdfColor(255, 0);
      await chartValue(4);
      await viewer.click('#missing-pdf');
      await assert.waitFor(missingRequested, 'the unavailable PDF buffer is requested');
      await viewer.waitFor(url => document.querySelector('#pdf-status').textContent === 'Failed to load buffered file: ' + url &&
        ![...document.scripts].some(script => script.src === url + '.buf.js'), 'the missing PDF settles and removes its loader', 10000, missing);
      await viewer.click('#load-slow-pdf');
      await assert.waitFor(slowPdf.requested, 'the real PDF buffer request is pending');
      assert.equal(await viewer.evaluate(() => document.querySelector('#load-slow-pdf').previousPdf?.destroyed), true);
      await viewer.click('#replace-pdf');
      assert.equal(await viewer.evaluate(() => document.querySelector('#load-slow-pdf').pendingRender), false);
      assert.equal(await viewer.evaluate(url => [...document.scripts].some(script => script.src === url + '.buf.js'), slowPdf.url), false);
      slowPdf.release();
      await pdfColor(0, 255);
      await viewer.click('#load-plot');
      await assert.waitFor(slowChart.requested, 'the request for the slow chart reaches the test server');
      for(let visit = 0; visit < 2; visit++) {
        await viewer.press('ArrowRight');
        await waitForPresentationSlide(viewer, 2);
        await viewer.press('ArrowLeft');
        await waitForPresentationSlide(viewer, 1);
        assert.equal(await viewer.evaluate(() => {
          const pending = document.querySelector('#load-plot').pendingRender;
          return Boolean(pending && document.querySelector('plot-json')._render_promise === pending);
        }), true, 'revisiting the slide keeps its in-flight render');
      }
      assert.equal(slowChart.requestCount(), 1, 'revisits do not start another chart resource request');
      await viewer.click('#hide-plot');
      await viewer.waitFor(() => {
        const previous = document.querySelector('#hide-plot').previousPlot;
        return previous && !previous.isConnected && previous._fullLayout === undefined;
      }, 'the removed chart is purged and detached');
      assert.equal(await viewer.evaluate(() => document.querySelector('#hide-plot').previousRender), false);
      assert.equal(await viewer.evaluate(url => [...document.scripts].some(script => script.src === url + '.buf.js'), slowChart.url), false);
      slowChart.release();
      await viewer.click('#show-plot');
      await chartValue(9);
      const binding = await observeRelease(viewer);
      await viewer.evaluate(binding => {
        const pdf = document.querySelector('img-pdf')._pdf_loading;
        const chart = document.querySelector('plot-json .js-plotly-plot');
        presentation._lifetime.signal.addEventListener('abort', () => {
          queueMicrotask(async () => {
            await presentation._close_cleanup;
            window[binding](JSON.stringify({
              pdf: pdf?.destroyed === true,
              chart: Boolean(chart && !chart.isConnected && chart._fullLayout === undefined)
            }));
          });
        }, { once: true });
      }, binding);
    }, project);
    await assert.waitFor(releasedMedia, 'the closing viewer reports release of its active PDF and chart');
    assert.deepEqual(releasedMedia(), { pdf: true, chart: true });
  }, { tags: ['gui', 'presentation-rendering-migration'], gui_overrides: ['presentation-assets'], timeout_ms: 90000 });

  tests.add('A late Plotly draw purges only its retired Viewer container after reconnecting the chart', async function(assert, fixtures) {
    const { base, files } = fixtures['presentation-assets'];
    const project = {
      assets: { base, files },
      slide: `<slide style="padding: 48px">
        <button id="update-plot" style="font-size: 36px">Load second chart</button>
        <button id="detach-plot" style="font-size: 36px">Detach chart</button>
        <button id="reconnect-plot" style="font-size: 36px">Reconnect chart</button>
        <div id="plot-slot"><plot-json src="res/first.json" width="500" height="300"></plot-json></div>
      </slide>`,
      script: `
        const slot = document.querySelector('#plot-slot');
        const chart = slot.querySelector('plot-json');
        document.querySelector('#update-plot').addEventListener('click', event => {
          chart.setAttribute('src', 'res/second.json');
          event.currentTarget.pending = chart._render_promise;
        });
        document.querySelector('#detach-plot').addEventListener('click', () => chart.remove());
        document.querySelector('#reconnect-plot').addEventListener('click', () => slot.appendChild(chart));`
    };
    await withPresentationViewer(assert, async viewer => {
      const chartValue = value => viewer.waitFor(value =>
        document.querySelector('#plot-slot .js-plotly-plot')?.data?.[0]?.y?.[1] === value,
      'the active Plotly chart contains the expected data', 15000, value);
      await chartValue(4);
      const gate = await fixtures['presentation-plot-gate'](viewer);
      try {
        await viewer.click('#update-plot');
        await assert.waitFor(async () => (await gate.status()).pending, 'the second draw is waiting at the real Plotly boundary');
        await viewer.click('#detach-plot');
        assert.equal(await viewer.evaluate(() => document.querySelector('#update-plot').pending), false);
        assert.equal((await gate.status()).clean, true);
        await viewer.click('#reconnect-plot');
        await chartValue(9);
        await gate.release();
        await assert.waitFor(async () => {
          const { drewLate, clean } = await gate.status();
          return drewLate && clean;
        }, 'Plotly finishes the late draw and the Viewer purges its retired container');
        await chartValue(9);
      } finally {
        await gate.restore();
      }
    }, project);
  }, { tags: ['gui', 'presentation-plot-reconnect'], gui_overrides: ['presentation-assets', 'presentation-plot-gate'], timeout_ms: 75000 });

  tests.add('Presentation Viewer retires a pending PDF load on replacement and cancels page rendering on close', async function(assert, fixtures) {
    const { base, files, observeRelease, releasedMedia } = fixtures['presentation-assets'];
    const worker = fixtures['pdf-worker'];
    const project = {
      assets: { base, files },
      slide: `<slide style="padding: 48px">
        <button id="load-red-page" style="font-size: 36px">Open red PDF</button>
        <button id="load-blue-page" style="font-size: 36px">Open blue PDF</button>
        <img-pdf id="worker-pdf" width="240"></img-pdf>
      </slide>`,
      script: `
        const pdf = document.querySelector('#worker-pdf');
        for(const color of ['red', 'blue']) {
          const button = document.querySelector('#load-' + color + '-page');
          button.addEventListener('click', () => {
            pdf.setAttribute('src', 'res/' + color + '.pdf');
            button.pending = pdf._render_promise;
          });
        }`
    };
    let closingWorker;
    await withPresentationViewer(assert, async viewer => {
      const pdf = await worker.observe(viewer);
      await pdf.hold('GetDocRequest');
      await viewer.click('#load-red-page');
      const loadingWorker = await assert.waitFor(pdf.held, 'opening the red PDF starts a real worker');
      await viewer.click('#load-blue-page');
      await assert.waitFor(() => worker.terminated(loadingWorker), 'replacing the source terminates the pending PDF document worker');
      assert.equal(await viewer.evaluate(() => document.querySelector('#load-red-page').pending), false);
      await viewer.waitFor(() => {
        const canvas = document.querySelector('#worker-pdf canvas');
        const [r, g, b, alpha] = canvas.getContext('2d').getImageData(8, 8, 1, 1).data;
        return r === 0 && g === 0 && b === 255 && alpha === 255;
      }, 'the replacement PDF draws the blue page');
      await pdf.hold('GetOperatorList');
      await viewer.click('#load-red-page');
      closingWorker = await assert.waitFor(pdf.held, 'the renderer requests the real red page operators');
      assert.notEqual(closingWorker, loadingWorker);
      const binding = await observeRelease(viewer);
      await viewer.evaluate(binding => {
        const pdf = document.querySelector('#worker-pdf');
        const paint = pdf._pdf_render.promise.then(() => 'finished', error => error.name);
        void Promise.all([paint, pdf._render_promise]).then(([paint, completed]) => {
          window[binding](JSON.stringify({ paint, completed }));
        });
      }, binding);
    }, project);
    await assert.waitFor(() => worker.terminated(closingWorker), 'closing terminates the worker with pending page operators');
    const result = await assert.waitFor(releasedMedia, 'the active page render reports cancellation before the viewer closes');
    assert.deepEqual(result, { paint: 'RenderingCancelledException', completed: false });
  }, { tags: ['gui', 'presentation-pdf-worker-lifetime'], gui_overrides: ['presentation-assets', 'pdf-worker'], timeout_ms: 80000 });

  tests.add('Presentation Viewer releases failed PDF and Plotly renders and accepts replacement assets', async function(assert, fixtures) {
    const { base, files, invalidPdfFile } = fixtures['presentation-assets'];
    const worker = fixtures['pdf-worker'];
    const project = {
      assets: { base, files: [...files, invalidPdfFile] },
      slide: `<slide style="padding: 48px">
        <button id="open-broken-pdf" style="font-size: 36px">Open damaged PDF</button>
        <button id="update-chart" style="font-size: 36px">Load second chart</button>
        <button id="recover-assets" style="font-size: 36px">Load replacement assets</button>
        <img-pdf width="240"></img-pdf>
        <plot-json src="res/first.json" width="500" height="300"></plot-json>
      </slide>`,
      script: `
        const pdf = document.querySelector('img-pdf');
        const chart = document.querySelector('plot-json');
        document.querySelector('#open-broken-pdf').addEventListener('click', () => pdf.setAttribute('src', ${JSON.stringify(invalidPdfFile)}));
        document.querySelector('#update-chart').addEventListener('click', () => chart.setAttribute('src', 'res/second.json'));
        document.querySelector('#recover-assets').addEventListener('click', () => {
          pdf.setAttribute('src', 'res/blue.pdf');
          chart.setAttribute('src', 'res/first.json');
        });`
    };
    await withPresentationViewer(assert, async viewer => {
      await viewer.waitFor(() => document.querySelector('plot-json .js-plotly-plot')?.data?.[0]?.y?.[1] === 4,
        'the initial chart is drawn');
      const pdf = await worker.observe(viewer);
      const gate = await fixtures['presentation-plot-gate'](viewer, true);
      const errors = [];
      const stopObserving = await viewer.observeConsole(({ type, args }) => {
        if(type === 'error') errors.push(args.map(entry => entry.value ?? entry.description).join(' '));
      });
      try {
        await viewer.click('#open-broken-pdf');
        const invalidWorker = await assert.waitFor(pdf.latest, 'PDF.js starts a real worker to read the damaged file');
        await viewer.waitFor(() => {
          const pdf = document.querySelector('img-pdf');
          return pdf._render_failed && !pdf._pdf_loading && !pdf.pdf;
        }, 'the damaged file leaves no active PDF document');
        await assert.waitFor(() => worker.terminated(invalidWorker), 'the failed PDF load terminates its worker');
        await viewer.click('#update-chart');
        await assert.waitFor(async () => (await gate.status()).pending, 'the replacement chart reaches Plotly');
        await gate.release();
        await viewer.waitFor(() => {
          const chart = document.querySelector('plot-json');
          return chart._render_failed && !chart._cont;
        }, 'the failed result retires the chart container');
        const retired = await gate.status();
        assert.equal(retired.drewLate, true);
        assert.equal(retired.clean, true);
        await viewer.click('#recover-assets');
        await viewer.waitFor(() => {
          const pdf = document.querySelector('img-pdf');
          const chart = document.querySelector('plot-json');
          return pdf._finished_loading && !pdf._render_failed && pdf.pdf?.numPages === 1 &&
            chart._cont?.data?.[0]?.y?.[1] === 4 && !chart._render_failed;
        }, 'both replacement assets render');
        assert.equal(errors.length, 2, JSON.stringify(errors));
        assert.ok(errors.some(message => /^img-pdf: .*InvalidPDFException/.test(message)), JSON.stringify(errors));
        assert.ok(errors.some(message => /^plot-json: .*GUI test rejected the completed Plotly draw/.test(message)), JSON.stringify(errors));
      } finally {
        stopObserving();
        await gate.restore();
      }
    }, project);
  }, { tags: ['gui', 'presentation-render-failures'], gui_overrides: ['presentation-assets', 'pdf-worker', 'presentation-plot-gate'], timeout_ms: 85000 });

  tests.add('Closing the Presentation Viewer cancels pending scripts and global lookups', async function(assert, fixtures) {
    const { base, heldScriptRequested, observeRelease, releasedMedia } = fixtures['presentation-assets'];
    const paths = ['/held-viewer-module.js', '/held-viewer-primary.js', '/held-viewer-fallback.js'];
    const project = {
      slide: '<slide style="padding: 48px"><button id="load-pending-scripts" style="font-size: 36px">Load slide libraries</button></slide>',
      script: `
        document.querySelector('#load-pending-scripts').addEventListener('click', async event => {
          const binding = event.currentTarget.dataset.reportBinding;
          const [module, primary, fallback] = ${JSON.stringify(paths.map(path => base + path))};
          const pendingGlobal = 'guiPendingViewerGlobal';
          const result = await Promise.all([
            presentation._loadScriptOnce('held-module', module),
            presentation._loadScriptCandidatesOnce('held-library', [primary, fallback]),
            presentation.waitForGlobal(pendingGlobal).then(() => Object.hasOwn(window, pendingGlobal))
          ]);
          const pending = [...document.scripts].filter(script => [module, primary, fallback].includes(script.src));
          window[binding](JSON.stringify({ result, pending: pending.length }));
        }, { once: true });`
    };
    await withPresentationViewer(assert, async viewer => {
      const binding = await observeRelease(viewer);
      await viewer.evaluate(binding => { document.querySelector('#load-pending-scripts').dataset.reportBinding = binding; }, binding);
      await viewer.click('#load-pending-scripts');
      await assert.waitFor(() => paths.slice(0, 2).every(heldScriptRequested), 'both pending scripts reach the fixture server');
      assert.equal(heldScriptRequested(paths[2]), false);
    }, project);
    await assert.waitFor(releasedMedia, 'the closing viewer reports both canceled script loads and the missing global');
    assert.deepEqual(releasedMedia(), { result: [false, false, false], pending: 0 });
    assert.equal(heldScriptRequested(paths[2]), false);
  }, { tags: ['gui', 'presentation-script-close'], gui_overrides: ['presentation-assets'], timeout_ms: 60000 });

  tests.add('Presentation Viewer preloads waiting video without resetting an already decoded frame', async function(assert, fixtures) {
    const { base, invalidMedia } = fixtures['presentation-assets'];
    const project = {
      slide: `<slide style="padding: 48px">
        <button id="start-buffered-video" style="font-size: 36px">Play buffered video</button>
        <button id="preload-video" style="font-size: 36px">Preload slide video</button>
        <video id="buffered-video" muted playsinline preload="none" width="100" height="80"></video>
        <video id="waiting-video" preload="none" width="100" height="80" src="${base}/invalid-video.webm"></video>
        <output id="preload-video-state"></output>
      </slide>`,
      script: `
        const buffered = document.querySelector('#buffered-video');
        const waiting = document.querySelector('#waiting-video');
        document.querySelector('#start-buffered-video').addEventListener('click', () => {
          const canvas = document.createElement('canvas');
          const context = canvas.getContext('2d');
          const stream = canvas.captureStream(12);
          buffered.srcObject = stream;
          let frame = 0;
          const timer = setInterval(() => {
            context.fillStyle = ++frame % 2 ? '#377eb8' : '#4daf4a';
            context.fillRect(0, 0, canvas.width, canvas.height);
          }, 50);
          presentation._lifetime.signal.addEventListener('abort', () => {
            clearInterval(timer);
            stream.getTracks().forEach(track => track.stop());
          }, { once: true });
          void buffered.play();
        }, { once: true });
        document.querySelector('#preload-video').addEventListener('click', () => {
          presentation._primeSlideAssets(buffered.closest('slide'));
          document.querySelector('#preload-video-state').textContent = JSON.stringify({
            buffered: buffered.readyState >= buffered.HAVE_CURRENT_DATA,
            preload: [buffered.preload, waiting.preload]
          });
        }, { once: true });`
    };
    await withPresentationViewer(assert, async viewer => {
      await viewer.click('#start-buffered-video');
      await viewer.waitFor(() => {
        const buffered = document.querySelector('#buffered-video');
        return buffered.readyState >= buffered.HAVE_CURRENT_DATA;
      }, 'the real media stream supplies a decoded frame');
      assert.equal(invalidMedia.requested('video.webm'), false);
      await viewer.click('#preload-video');
      const result = await viewer.waitFor(() => {
        const state = document.querySelector('#preload-video-state').textContent;
        return state && JSON.parse(state);
      }, 'preloading preserves the decoded frame and starts the waiting video');
      assert.deepEqual(result, { buffered: true, preload: ['none', 'auto'] });
      await assert.waitFor(() => invalidMedia.requested('video.webm'), 'Chromium requests the waiting video');
    }, project);
  }, { tags: ['gui', 'presentation-video-preload'], gui_overrides: ['presentation-assets'], timeout_ms: 60000 });

  tests.add('Published Presentation Viewer runs a preloaded Three.js scene only on its active slide and disposes it on exit', async function(assert, fixtures) {
    const assets = fixtures['presentation-assets'];
    const project = {
      hash: '#s1',
      modules: ['scene-3d-json'],
      second_slide: `<button id="detach-scene">Detach scene</button>
      <button id="reattach-scene">Reattach scene</button>
      <output id="scene-detach-state"></output>
      <div id="scene-slot"><scene-3d-json id="animated-scene" src="res/scene.json" width="250" height="180">
        <script type="x-scene-setup">
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#2970c2' }));
          this.scene.add(mesh);
          this.camera.position.z = 3;
          const renderer = this.renderer;
          this.frames = 0;
          renderer.setAnimationLoop(() => {
            this.frames++;
            mesh.rotation.y += .01;
            renderer.render(this.scene, this.camera);
          });
          const properties = renderer.properties.get(mesh.material);
          properties.guiRenderMarker = true;
          this.hasRenderResources = () => renderer.properties.get(mesh.material).guiRenderMarker === true;
          presentation._lifetime.signal.addEventListener('abort', () => {
            if(this.renderer !== renderer) return;
            queueMicrotask(() => {
              navigator.sendBeacon(${JSON.stringify(assets.releaseUrl)}, JSON.stringify({
                rendererReleased: !this.renderer && !this._scene_loop,
                webglResourcesDisposed: !this.hasRenderResources()
              }));
            });
          }, { once: true });
        </script>
      </scene-3d-json></div>
      <script>
        (() => {
          const slot = document.querySelector('#scene-slot');
          const scene = slot.querySelector('#animated-scene');
          document.querySelector('#detach-scene').addEventListener('click', () => {
            scene.remove();
            document.querySelector('#scene-detach-state').textContent = JSON.stringify({
              rendererReleased: !scene.renderer && !scene._scene_loop,
              webglResourcesDisposed: !scene.hasRenderResources()
            });
          });
          document.querySelector('#reattach-scene').addEventListener('click', () => slot.appendChild(scene));
        })();
      </script>
      <p><a href="./closed.html" id="leave-scene-presentation">Leave presentation</a></p>`
    };
    await withPublishedPresentation(assert, assets, project, async viewer => {
      await waitForPresentationSlide(viewer, 1);
      const read = () => viewer.evaluate(() => {
        const scene = document.querySelector('#animated-scene');
        return { userFrames: scene.frames, triangles: scene.renderer?.info.render.triangles,
          loaded: scene._finished_loading, hasResources: scene.hasRenderResources?.() };
      });
      const preloaded = await assert.waitFor(async () => {
        const observation = await read();
        return observation.loaded && observation.triangles > 0 && observation;
      }, 'the inactive slide builds and renders its real Three.js mesh', 15000);
      assert.equal(preloaded.userFrames, 0, 'preloading draws the scene once without running its animation');
      assert.equal(preloaded.hasResources, true);
      assert.equal(await viewer.eventListenerCount('#animated-scene canvas', 'webglcontextlost'), 1);
      await viewer.click('#slides-cont slide.active');
      await viewer.press('ArrowRight');
      await waitForPresentationSlide(viewer, 2);
      await assert.waitFor(async () => (await read()).userFrames > 0, 'the visible slide starts the animation');
      await viewer.press('ArrowLeft');
      await waitForPresentationSlide(viewer, 1);
      const stopped = await read();
      await viewer.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.deepEqual(await read(), stopped);
      await viewer.press('ArrowRight');
      await waitForPresentationSlide(viewer, 2);
      await assert.waitFor(async () => (await read()).userFrames > stopped.userFrames, 'the animation resumes on its slide');
      await viewer.click('#detach-scene');
      const detached = await viewer.waitFor(() => document.querySelector('#scene-detach-state').textContent,
        'detaching the scene reports the disposed renderer');
      assert.deepEqual(JSON.parse(detached), { rendererReleased: true, webglResourcesDisposed: true });
      await viewer.click('#reattach-scene');
      await assert.waitFor(async () => {
        const reattached = await read();
        return reattached.loaded && reattached.hasResources && reattached.userFrames > 0;
      }, 'reattaching the scene starts a new renderer');
      assert.equal(await viewer.eventListenerCount('#animated-scene canvas', 'webglcontextlost'), 1);
      await viewer.click('#leave-scene-presentation');
      await viewer.waitFor(() => location.pathname.endsWith('/closed.html'), 'the published viewer navigates away');
      await assert.waitFor(assets.releasedMedia, 'the closing viewer reports release of its renderer');
      assert.deepEqual(assets.releasedMedia(), { rendererReleased: true, webglResourcesDisposed: true });
    });
  }, { tags: ['gui', 'presentation-three-lifetime'], gui_overrides: ['presentation-assets'], timeout_ms: 80000 });

  tests.add('Published Presentation Viewer cancels pending 3D imports, rendering, and paint when closed', async function(assert, fixtures) {
    const assets = fixtures['presentation-assets'];
    const three = assets.holdPublishedModule('three');
    const project = {
      hash: '#s1',
      modules: ['scene-3d-json'],
      first_slide: `<button id="load-preview">Load 3D preview</button>
        <button id="close-preview">Close 3D preview</button>
        <a id="leave-preview" href="./closed.html">Leave presentation</a>
        <output id="preview-state"></output>
        <scene-3d-json id="pending-preview" width="250" height="180"></scene-3d-json>
        <script>
          (() => {
            const load = document.querySelector('#load-preview');
            const close = document.querySelector('#close-preview');
            const state = document.querySelector('#preview-state');
            const scene = document.querySelector('#pending-preview');
            const controls = new URLSearchParams(location.search).has('controls');
            let pending;
            load.addEventListener('click', () => {
              state.textContent = 'Loading';
              if(controls) {
                pending = Promise.all([presentation._ensureKnownGlobal('OrbitControls')]);
                return;
              }
              scene.setAttribute('src', 'res/scene.json');
              pending = Promise.all([presentation.ensureThree(), scene._render_promise]);
            });
            close.addEventListener('click', async () => {
              const paint = presentation._waitForPaint(5000);
              const closing = window.__JSLAB_RENDERER_CLOSE__();
              const [loaded, painted] = await Promise.all([pending, paint, closing]);
              state.textContent = JSON.stringify({ loaded, painted, rendererAllocated: Boolean(scene.renderer) });
            });
          })();
        </script>`
    };
    async function closeWhileLoading(viewer, gate, loaded, globalName) {
      await waitForPresentationSlide(viewer, 1);
      await viewer.click('#load-preview');
      await viewer.waitFor(() => document.querySelector('#preview-state').textContent === 'Loading', 'the preview button starts loading');
      await assert.waitFor(gate.requested, 'the viewer requests ' + globalName);
      assert.equal(await viewer.evaluate(name => typeof window[name], globalName), 'undefined');
      if(globalName === 'THREE') {
        await viewer.waitFor(() => document.querySelector('#pending-preview').data?.object.type === 'Scene',
          'the real scene has loaded its data and is waiting for Three.js');
      }
      await viewer.click('#close-preview');
      const closed = await viewer.waitFor(() => {
        const result = document.querySelector('#preview-state').textContent;
        return result.startsWith('{') && JSON.parse(result);
      }, 'the close hook settles the pending import and paint before the resource responds');
      assert.deepEqual(closed, { loaded, painted: false, rendererAllocated: false });
      await gate.release();
    }

    await withPublishedPresentation(assert, assets, project, async viewer => {
      await closeWhileLoading(viewer, three, [false, false], 'THREE');
      assert.deepEqual(await viewer.evaluate(async () => {
        const module = await window.__importPresentationModule('./res/three.js-r162/build/three.module.js');
        const scene = document.querySelector('#pending-preview');
        return [typeof module.WebGLRenderer, typeof window.THREE, Boolean(scene.renderer)];
      }), ['function', 'undefined', false]);
    });
    const orbit = assets.holdPublishedModule('orbit');
    await assets.openPublishedViewer('?controls#s1', async viewer => {
      await closeWhileLoading(viewer, orbit, [false], 'OrbitControls');
      assert.deepEqual(await viewer.evaluate(async () => {
        const modulePath = './res/three.js-r162/examples/jsm/controls/OrbitControls.js';
        await window.__loadPresentationScript(window.__getPresentationStandaloneModulePath(modulePath));
        return [typeof window.__standalone_modules[modulePath]?.OrbitControls, typeof window.OrbitControls];
      }), ['function', 'undefined']);
      await viewer.click('#leave-preview');
      await viewer.waitFor(() => location.pathname.endsWith('/closed.html'), 'the retired viewer can be left');
    });
  }, { tags: ['gui', 'presentation-three-import-close'], gui_overrides: ['presentation-assets'], timeout_ms: 80000 });

  tests.add('Published Presentation Viewer releases an outstanding compositor frame when its paint deadline expires', async function(assert, fixtures) {
    const assets = fixtures['presentation-assets'];
    const project = {
      hash: '#s1',
      first_slide: `<button id="preview-paint">Paint preview</button><output id="paint-state"></output>
        <script>
          document.querySelector('#preview-paint').addEventListener('click', () => requestAnimationFrame(async () => {
            performance.mark('viewer-paint-start');
            const painted = await presentation._waitForPaint(0);
            performance.mark('viewer-paint-finished');
            document.querySelector('#paint-state').textContent = String(painted);
          }));
        </script>`
    };
    await withPublishedPresentation(assert, assets, project, async viewer => {
      await waitForPresentationSlide(viewer, 1);
      const events = await viewer.trace(['devtools.timeline', 'blink.user_timing'], async () => {
        await viewer.click('#preview-paint');
        const painted = await viewer.waitFor(() => document.querySelector('#paint-state').textContent,
          'the viewer settles its paint deadline');
        assert.equal(painted, 'false');
        await viewer.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      });
      const start = events.find(event => event.name === 'viewer-paint-start');
      const finish = events.find(event => event.name === 'viewer-paint-finished');
      assert.ok(start && finish, 'Chromium recorded the paint wait');
      const duringWait = event => event.pid === start.pid && event.tid === start.tid &&
        event.ts >= start.ts && event.ts <= finish.ts;
      const canceled = events.find(event => duringWait(event) && event.name === 'CancelAnimationFrame');
      assert.ok(canceled, 'Chromium canceled a native animation frame during the paint wait');
      const frame = canceled.args.data;
      const sameFrame = event => event.pid === canceled.pid && event.args?.data?.id === frame.id &&
        event.args.data.frame === frame.frame;
      assert.ok(events.some(event => duringWait(event) && event.name === 'RequestAnimationFrame' && sameFrame(event)),
        JSON.stringify(events.filter(event => duringWait(event) && /AnimationFrame/.test(event.name))));
      assert.equal(events.some(event => event.name === 'FireAnimationFrame' && sameFrame(event)), false);
    });
  }, { tags: ['gui', 'presentation-paint-deadline'], gui_overrides: ['presentation-assets'], timeout_ms: 65000 });

  tests.add('Published Presentation Viewer cancels the superseded and closing slide preloads', async function(assert, fixtures) {
    const assets = fixtures['presentation-assets'];
    const project = {
      hash: '#s1',
      first_slide: `<button id="preview-last-slide">Preview two slides and close</button>
        <script>
          document.querySelector('#preview-last-slide').addEventListener('click', async () => {
            presentation.setSlide(1);
            const superseded = presentation._next_slide_preload_job;
            presentation.setSlide(2);
            const closing = presentation._next_slide_preload_job;
            await window.__JSLAB_RENDERER_CLOSE__();
            document.querySelector('#preload-close-state').textContent = JSON.stringify({ superseded, closing,
              current: presentation._next_slide_preload_job ?? null });
          });
        </script>`,
      last_slide: '<output id="preload-close-state"></output>'
    };
    await withPublishedPresentation(assert, assets, project, async viewer => {
      await waitForPresentationSlide(viewer, 1);
      let jobs;
      const events = await viewer.trace(['devtools.timeline'], async () => {
        await viewer.click('#preview-last-slide');
        await waitForPresentationSlide(viewer, 3);
        jobs = await viewer.waitFor(() => {
          const state = document.querySelector('#preload-close-state').textContent;
          return state && JSON.parse(state);
        }, 'the closed viewer reports both preload jobs');
        assert.ok(Number.isInteger(jobs.superseded) && Number.isInteger(jobs.closing));
        assert.ok(jobs.superseded !== jobs.closing);
        assert.equal(jobs.current, null);
        await viewer.advanceVirtualTime(300);
      });
      for(const id of [jobs.superseded, jobs.closing]) {
        const request = events.find(event => event.name === 'RequestIdleCallback' && event.args?.data?.id === id);
        assert.ok(request, `Chromium queued idle callback ${id}`);
        const forJob = event => event.pid === request.pid && event.args?.data?.id === id &&
          event.args.data.frame === request.args.data.frame;
        assert.ok(events.some(event => event.name === 'CancelIdleCallback' && forJob(event)),
          `Chromium canceled idle callback ${id}`);
        assert.equal(events.some(event => event.name === 'FireIdleCallback' && forJob(event)), false);
      }
    });
  }, { tags: ['gui', 'presentation-preload-scheduler'], gui_overrides: ['presentation-assets'], timeout_ms: 65000 });
}

exports.withPresentationViewer = withPresentationViewer;
exports.MODULE_TESTS = tests;
