/**
 * @file LaTeX Editor project and preview workflows
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { filePickerHostCommand } = require('../../../tester/fixtures/file-picker');
const { findLatexPdfText } = require('../../../tester/fixtures/latex-worker');
const catalog = require('../../../config/lang.json');
const tests = new PRDC_JSLAB_TESTS();
const nativeMenu = globalThis.gui_desktop ? ['latex-native-menu'] : [];

/** Selects the primary action in an open native LaTeX Editor menu. */
function chooseLatexMenu(assert) {
  return assert.waitFor(() => PRDC_JSLAB_GUI_TESTER.nativeMenuItem(gui_test_app.main, 0),
    'the LaTeX Editor shows its native action menu');
}

/** Opens the real LaTeX Editor with an isolated workspace project. */
async function withLatexEditor(assert, action, assets = {}, firstPageAdditions = '') {
  const tester = PRDC_JSLAB_GUI_TESTER;
  const primary = '\\documentclass{article}\n\\begin{document}\n\\section{Project introduction}\nHello readers.\\par\n' +
    firstPageAdditions + '\\newpage\n\\input{chapter}\n\\PackageWarning{jslabtest}{Visible test warning}\n' +
    '\\hbox to 1pt{Typesetting sample}\n\\end{document}\n';
  const chapter = '\\section{Chapter heading}\nChapter text.\\par\n\\subsection{More details}\nMore text.\n';
  await tester.withWorkspaceDirectory({
    name: 'create and open a LaTeX project',
    timeout_ms: 25000,
    return_value: true,
    fun: async function(assert, directory, primary, chapter, assets) {
      writeFile(pathJoin(directory, 'main.tex'), primary);
      writeFile(pathJoin(directory, 'chapter.tex'), chapter);
      for(const [name, data] of Object.entries(assets)) {
        writeFile(pathJoin(directory, name), Uint8Array.from(atob(data), character => character.charCodeAt(0)));
      }
      assert.equal(await editLatex(directory, 'chapter.tex'), true);
      return directory;
    },
    workspace_directory: {
      args: [primary, chapter, assets],
      verify: async (assert, directory) => {
        const frame = '[data-window-id="latex-editor-window"]';
        const useEditor = async (editor, connection) => {
          const { main } = gui_test_app;
          const native = editor === connection;
          const closed = () => native ? connection.socket.readyState === WebSocket.CLOSED :
            main.evaluate(frame => !document.querySelector(frame), frame);
          const waitClosed = () => assert.waitFor(closed, 'the LaTeX Editor closes');
          const requestClose = () => native ? main.evaluate(() => require('electron').ipcRenderer.invoke('JSLAB_GUI_TEST_CLOSE_FEATURE', 'latex-editor')) :
            main.click(frame + ' .web-window-system-action.close');
          try {
            await editor.waitFor(() => document.querySelector('#source-title').textContent === 'chapter.tex' &&
              Boolean(document.querySelector('#code .CodeMirror')?.CodeMirror), 'the selected TeX source opens', 20000);
            await action(editor, directory, chapter, { requestClose, waitClosed });
          } finally {
            if(!await closed()) {
              if(native) {
                await tester.duringManagedClose(editor, connection, () =>
                  editor.evaluate(() => { void latexHost.request('close'); }));
              } else {
                await main.evaluate(frame => {
                  const editor = document.querySelector(frame + ' iframe')?.contentWindow;
                  if(editor) void __JSLAB_WEB_BRIDGE__.getLatexEditorHost(editor).request('close');
                }, frame);
              }
              await waitClosed();
            }
          }
        };
        if(globalThis.gui_desktop) {
          await tester.withElectronWindow('the LaTeX Editor window', entry => entry.url.endsWith('/latex-editor.html'), useEditor);
        } else {
          await tester.withManagedWindow('latex-editor-window', undefined, useEditor);
        }
      }
    }
  }, assert);
}

/** Produces a real two-page PDF whose text distinguishes the asset's pages. */
async function latexPreviewAssets() {
  const PDFDocument = require('pdfkit');
  const pdf = new PDFDocument({ size: [180, 240], margin: 20 });
  const pages = new Promise((resolve, reject) => {
    const chunks = [];
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks).toString('base64')));
    pdf.on('error', reject);
  });
  pdf.text('First figure page');
  pdf.addPage().text('Second figure page');
  pdf.end();
  return {
    'figures.pdf': await pages,
    'figure.png': 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
    'main.log': Buffer.from('LaTeX project transcript\n').toString('base64')
  };
}

if(globalThis.gui_test_app) {
  const options = { tags: ['gui', 'latex-editor-migration'], timeout_ms: 70000 };

  if(globalThis.gui_desktop) {
    tests.add('Closing a crashed LaTeX Editor waits for its project and preserves the replacement window', async function(assert, fixtures) {
      const { main } = gui_test_app;
      const retirement = fixtures['native-latex-retirement'];
      const tester = PRDC_JSLAB_GUI_TESTER;
      for(const confirm of [false, true]) {
        await withLatexEditor(assert, async (editor, directory, original, { waitClosed }) => {
          const draft = '% Draft before native renderer retirement\n';
          await editor.click('#code .CodeMirror-lines');
          await editor.press('Home', 2);
          await editor.type(draft);
          await editor.waitVisible('#project-tree [data-file="chapter.tex"].latex-tree-dirty');
          await retirement.arm();
          try {
            assert.equal(await retirement.close(), true);
            await editor.waitVisible('#close-dialog-cont');
            if(confirm) {
              await editor.click('#close-dialog-discard');
              await assert.waitFor(async () => (await retirement.status()).actual_disposals === 1,
                'the original renderer enters real project cleanup');
            }
            await retirement.crash();
            await waitClosed();
            const retired = await assert.waitFor(async () => {
              const state = await retirement.status();
              return state.closed === 1 && state.actual_disposals === (confirm ? 2 : 1) && state;
            }, 'the crashed renderer closes and cleans up its original project');
            assert.ok(retired.renderer_gone);
            assert.equal(retired.settled, undefined);

            await tester.runCommand(main, 'if(!await editLatex(' + JSON.stringify(directory) + ', "chapter.tex")) ' +
              'throw Error("The replacement LaTeX Editor could not open");', 'gui-latex-replacement-requested');
            await tester.withElectronWindow('the replacement LaTeX Editor', entry => entry.url.endsWith('/latex-editor.html'),
              async replacement => {
                await replacement.waitFor(() => document.querySelector('#source-title')?.textContent === 'chapter.tex' &&
                  Boolean(document.querySelector('#code .CodeMirror')?.CodeMirror), 'the replacement reloads the real TeX source');
                try {
                  await retirement.release();
                  await assert.waitFor(async () => (await retirement.status()).settled === true,
                    'the shared close request settles after the original project cleanup releases');
                  const current = await retirement.status();
                  assert.equal(current.closed, 1);
                  assert.equal(current.replacement, true);
                  assert.equal(await replacement.evaluate(() => document.querySelector('#code .CodeMirror').CodeMirror.getValue()), original);
                  await replacement.waitVisible('#close-dialog-cont', false);
                } finally {
                  await tester.duringManagedClose(replacement, replacement, () => replacement.evaluate(() => { void latexHost.request('close'); }));
                  await assert.waitFor(() => replacement.socket.readyState === WebSocket.CLOSED, 'the replacement LaTeX Editor closes');
                }
              });
          } finally {
            await retirement.release();
            await retirement.reset();
          }
        });
      }
    }, { tags: ['gui', 'native-latex-retirement'], gui_overrides: ['native-latex-retirement'], timeout_ms: 80000 });
  }

  tests.add('LaTeX Editor creates and refreshes project files, retains a draft, and opens a selected project', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const picker = (command, ...args) => filePickerHostCommand(main, fixtures['file-picker'], command, ...args);
    const replacement = '\\section{Selected project}\n';
    await picker('seed-directory', 'selected.tex', replacement);
    const selected = (await picker('paths')).directory;
    try {
      await withLatexEditor(assert, async (editor, directory, original) => {
        const title = file => editor.waitFor(file => document.querySelector('#source-title').textContent === file,
          'the Editor shows ' + file, 10000, file);
        const chapter = '#project-tree [data-file="chapter.tex"]';
        const source = () => editor.evaluate(() => document.querySelector('#code .CodeMirror').CodeMirror.getValue());
        await editor.click('#code .CodeMirror-lines');
        await editor.press('Home', 2);
        const draft = '% Project draft\n';
        await editor.type(draft);
        await editor.waitVisible(chapter + '.latex-tree-dirty');
        if(globalThis.gui_desktop) {
          await picker('prepare-window', 'save', 'latex-editor', directory + '/additional');
          await picker('prepare-window', 'directory', 'latex-editor');
          await editor.click('#new-file');
        } else {
          await editor.click('#new-file');
          await editor.waitVisible('#latex-new-source[open]');
          await editor.fill('#latex-new-source-name', 'abandoned');
          await editor.press('Escape');
          await editor.waitFor(() => !document.querySelector('#latex-new-source').open && !document.querySelector('#new-file').disabled,
            'the new-file dialog cancels and releases its control');
          await editor.click('#new-file');
          await editor.waitVisible('#latex-new-source[open]');
          await editor.fill('#latex-new-source-name', 'additional');
          await editor.click('#latex-new-source-save');
        }
        await title('additional.tex');
        assert.ok((await source()).includes('\\documentclass'));
        await editor.click(chapter);
        await title('chapter.tex');
        assert.equal(await source(), draft + original);

        await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'verify the created TeX file and add an external project source',
          fun: function(assert, directory) {
            assert.ok(readFile(pathJoin(directory, 'additional.tex'), 'utf8').includes('\\documentclass'));
            assert.equal(existFile(pathJoin(directory, 'abandoned.tex')), false);
            writeFile(pathJoin(directory, 'external.tex'), '\\section{External file}\n');
          }
        }, assert, directory);
        await editor.click('#refresh-files');
        await editor.click('#project-tree [data-file="external.tex"]');
        await title('external.tex');
        assert.equal(await source(), '\\section{External file}\n');
        if(globalThis.gui_desktop) {
          await editor.rightClick('#project-tree [data-file="external.tex"]');
          await chooseLatexMenu(assert);
          await editor.waitFor(() => document.querySelector('#main-file').value === 'external.tex',
            'the native file menu sets the main document');
        }
        await editor.click('#open-folder');
        await editor.waitVisible('#close-dialog-cont');
        await editor.click('#close-dialog-cancel');
        await editor.waitVisible('#close-dialog-cont', false);
        await editor.waitFor(() => !document.querySelector('#open-folder').disabled, 'the folder picker is available again');
        await title('external.tex');
        await editor.click('#open-folder');
        await editor.waitVisible('#close-dialog-cont');
        await editor.click('#close-dialog-discard');
        await title('selected.tex');
        assert.equal(await source(), replacement);
        await editor.waitVisible(chapter, false);
        assert.equal((await picker('requests')).filter(request => request.kind === 'directory').length, 1);
        await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'verify switching projects discarded the unsaved chapter text',
          fun: function(assert, directory, original) {
            assert.equal(readFile(pathJoin(directory, 'chapter.tex'), 'utf8'), original);
          }
        }, assert, directory, original);
      });
    } finally {
      if(!globalThis.gui_desktop) {
        await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'remove the imported LaTeX project',
          fun: function(assert, directory) { if(existDirectory(directory)) deleteDir(directory); }
        }, assert, selected);
      }
    }
  }, { ...options, tags: ['gui', 'latex-project-picker'], gui_overrides: ['file-picker', ...nativeMenu] });

  tests.add('LaTeX Editor finds and formats source, tracks undo and redo, and saves the selected file', async function(assert) {
    await withLatexEditor(assert, async (editor, directory, original) => {
      const source = () => editor.evaluate(() => document.querySelector('#code .CodeMirror').CodeMirror.getValue());
      const outlineHeight = () => editor.evaluate(() => document.querySelector('#outline-pane').getBoundingClientRect().height);
      const splitHeight = await outlineHeight();
      await editor.click('#toggle-tree');
      await editor.waitVisible('#tree-content', false);
      await assert.waitFor(async () => await outlineHeight() > splitHeight + 1, 'the outline expands into the collapsed tree');
      await editor.click('#toggle-tree');
      await editor.waitVisible('#tree-content');
      await editor.click('#toggle-outline');
      await editor.waitVisible('#file-outline', false);
      await editor.click('#toggle-outline');
      await editor.waitVisible('#file-outline');
      for(const [resizer, pane, dimension, dx, dy] of [
        ['#source-panel > .vertical-resizer', '#project-panel', 'width', 26, 0],
        ['#project-panel > .horizontal-resizer', '#tree-pane', 'height', 0, -24]
      ]) {
        const size = () => editor.evaluate((pane, dimension) =>
          document.querySelector(pane).getBoundingClientRect()[dimension], pane, dimension);
        const originalSize = await size();
        await editor.withPointerDrag(resizer, async move => {
          await move(dx, dy);
          await assert.waitFor(async () => Math.abs(await size() - originalSize) > 10, 'dragging resizes ' + pane);
          await move(0, 0);
        });
        await assert.waitFor(async () => Math.abs(await size() - originalSize) < 3, 'returning the divider restores ' + pane);
      }
      await editor.waitVisible('#file-outline button');
      await editor.click('#file-outline button:last-child');
      await editor.waitFor(() => document.querySelector('#code .CodeMirror').CodeMirror.getCursor().line === 2,
        'the outline jumps to the subsection');

      await editor.click('#search-source');
      await editor.fill('.CodeMirror-search-find', 'Chapter text');
      await editor.click('.CodeMirror-search-find-next-btn');
      await editor.waitFor(() => document.querySelector('#code .CodeMirror').CodeMirror.getSelection() === 'Chapter text',
        'Find selects the chapter text');
      await editor.click('.CodeMirror-search-close-btn');
      await editor.waitVisible('.CodeMirror-search-dialog', false);
      await editor.click('#format-source');
      await editor.waitVisible('#latex-format-menu:popover-open');
      await editor.click('#latex-format-menu [data-format="textbf"]');
      const bold = original.replace('Chapter text', '\\textbf{Chapter text}');
      assert.equal(await source(), bold);
      await editor.waitVisible('#source-dirty');
      await editor.waitVisible('#project-tree [data-file="chapter.tex"].latex-tree-dirty');
      await editor.click('#undo-source');
      await editor.waitVisible('#source-dirty', false);
      assert.equal(await source(), original);
      await editor.click('#redo-source');
      await editor.waitVisible('#source-dirty');
      assert.equal(await source(), bold);

      await editor.press('End');
      await editor.click('#symbol-input');
      await editor.click('#latex-symbol-popup [data-symbol="α"]');
      await editor.waitFor(() => document.querySelector('#code .CodeMirror').CodeMirror.getValue().includes('\\alpha'),
        'the symbol picker inserts a TeX command');
      await editor.press('Escape');
      await editor.waitFor(() => document.querySelector('#symbol-input').getAttribute('aria-expanded') === 'false', 'the symbol picker closes');
      const finalSource = await source();
      await editor.click('#save');
      await editor.waitVisible('#source-dirty', false);
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the saved LaTeX chapter',
        fun: async function(assert, directory, expected) {
          assert.equal(readFile(pathJoin(directory, 'chapter.tex'), 'utf8'), expected);
        }
      }, assert, directory, finalSource);
    });
  }, options);

  tests.add('LaTeX Editor renders real PDF, image and log assets and returns to source', async function(assert) {
    await withLatexEditor(assert, async editor => {
      const select = async file => {
        await editor.click('#project-tree [data-file="' + file + '"]');
        await editor.waitFor(file => document.querySelector('#source-title').textContent === file, 'open ' + file, 10000, file);
      };
      const page = (number, text) => editor.waitFor((number, text) => {
        const source = document.querySelector('#asset-pdf .textLayer')?.textContent || '';
        return document.querySelector('#asset-pages').textContent === number + ' / 2' && source.includes(text);
      }, 'asset PDF renders page ' + number, 15000, number, text);
      await select('figures.pdf');
      await page(1, 'First figure page');
      await editor.click('#asset-next');
      await page(2, 'Second figure page');
      await editor.click('#asset-previous');
      await page(1, 'First figure page');
      await select('figure.png');
      await editor.waitFor(() => document.querySelector('#asset-image').naturalWidth > 0, 'the PNG is decoded');
      await select('main.log');
      await editor.waitFor(() => document.querySelector('#asset-text').textContent === 'LaTeX project transcript\n', 'the log contents render');
      assert.equal(await editor.evaluate(() => document.querySelector('#symbol-input').disabled), true);
      await select('main.tex');
      await editor.waitVisible('#asset-preview', false);
      await editor.waitVisible('#code .CodeMirror');
      await editor.click('#show-messages');
      await editor.waitVisible('#messages-heading');
      await editor.waitVisible('#message-filters');
      await editor.click('#back-to-pdf');
      await editor.waitVisible('#pdf-heading');
    }, await latexPreviewAssets());
  }, options);

  tests.add('LaTeX Editor retires PDF worker requests when switching assets, returning to source, and closing', async function(assert, fixtures) {
    const worker = fixtures['pdf-worker'];
    const assets = await latexPreviewAssets();
    assets['replacement.pdf'] = assets['figures.pdf'];
    await withLatexEditor(assert, async (editor, _directory, _chapter, { requestClose, waitClosed }) => {
      const pdf = await worker.observe(editor);
      const clickFile = file => editor.click('#project-tree [data-file="' + file + '"]');
      const waitForTermination = (id, action) => assert.waitFor(() => worker.terminated(id), action + ' terminates the real PDF worker');

      await pdf.hold('GetDocRequest');
      await clickFile('figures.pdf');
      const first = await assert.waitFor(pdf.held, 'the initial PDF open reaches the worker');
      await clickFile('replacement.pdf');
      await waitForTermination(first, 'replacing the first asset');
      await editor.waitFor(() => document.querySelector('#source-title').textContent === 'replacement.pdf' &&
        document.querySelector('#asset-pdf .textLayer')?.textContent.includes('First figure page'),
      'the replacement PDF renders through the worker', 20000);

      await pdf.hold('GetPage');
      await editor.click('#asset-next');
      const second = await assert.waitFor(pdf.held, 'the replacement PDF requests its next page');
      assert.notEqual(second, first);
      await clickFile('chapter.tex');
      await waitForTermination(second, 'returning to the source editor');
      await editor.waitVisible('#code .CodeMirror');
      await editor.waitVisible('#asset-preview', false);
      const retired = await editor.evaluate(() => document.querySelector('#asset-pdf').childElementCount);
      assert.equal(retired, 0);

      await pdf.hold('GetDocRequest');
      await clickFile('figures.pdf');
      const third = await assert.waitFor(pdf.held, 'opening the PDF again reaches a new worker');
      assert.notEqual(third, second);
      await requestClose();
      try {
        await waitForTermination(third, 'closing the LaTeX Editor');
      } catch(error) {
        const state = await editor.evaluate(() => ({
          asset: document.querySelector('#source-title').textContent,
          disposedPreview: document.querySelector('#asset-pdf').childElementCount === 0,
          compiling: document.querySelector('#compile').getAttribute('aria-busy'),
          closePrompt: !document.querySelector('#close-dialog-cont').hidden
        })).catch(failure => failure.message);
        throw Error(error.message + ' (LaTeX Editor state: ' + JSON.stringify(state) + ')', { cause: error });
      }
      await waitClosed();
    }, assets);
  }, { ...options, tags: ['gui', 'latex-pdf-worker-lifetime'], gui_overrides: ['pdf-worker'] });

  tests.add('LaTeX Editor saves the chosen engine and restores the main document when reopening the project', async function(assert) {
    const files = { 'alternate.tex': Buffer.from('\\documentclass{article}\n\\begin{document}Alternate document.\\end{document}\n').toString('base64') };
    await withLatexEditor(assert, async (editor, directory) => {
      const settings = '#latex-settings';
      const openSettings = async () => {
        await editor.click('#settings');
        await editor.waitVisible(settings + '[open]');
      };
      const closeSettings = async () => {
        await editor.click('#settings-close');
        await editor.waitVisible(settings, false);
      };
      const savedEngine = engine => editor.waitFor(async engine => {
        const host = window.latexHost || parent.__JSLAB_WEB_BRIDGE__.getLatexEditorHost(window);
        return (await host.request('settings')).preferences.engine === engine;
      }, 'the host stores the selected LaTeX engine', 10000, engine);
      await openSettings();
      const original = await editor.evaluate(() => document.querySelector('#engine').value);
      const engine = original === 'xelatex' ? 'pdflatex' : 'xelatex';
      try {
        await editor.selectOption('#main-file', 'alternate.tex');
        await editor.selectOption('#engine', engine);
        await savedEngine(engine);
        await closeSettings();
        await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'reopen the project with its stored main file',
          fun: async function(assert, directory) { assert.equal(await editLatex(directory), true); }
        }, assert, directory);
        await editor.waitFor(() => document.querySelector('#source-title').textContent === 'alternate.tex',
          'the previously selected main document opens');
        await openSettings();
        assert.deepEqual(await editor.evaluate(() => ['engine', 'main-file'].map(id => document.getElementById(id).value)),
          [engine, 'alternate.tex']);
      } finally {
        if(!await editor.evaluate(() => document.querySelector('#latex-settings').open)) await openSettings();
        await editor.selectOption('#engine', original);
        await savedEngine(original);
        await closeSettings();
      }
    }, files);
  }, { ...options, tags: ['gui', 'latex-settings-persistence'] });

  tests.add('LaTeX Editor synchronizes source and PDF, cancels a real build, and links errors to source', async function(assert, fixtures) {
    const workerLog = fixtures['latex-worker-lifetime']?.calls;
    await withLatexEditor(assert, async (editor, directory, chapter, { requestClose, waitClosed }) => {
      await editor.click('#settings');
      await editor.selectOption('#main-file', 'main.tex');
      await editor.click('#settings-close');
      await editor.click('#code .CodeMirror-lines');
      await editor.press('Enter', 2);
      await editor.waitFor(() => !document.querySelector('#compile').disabled &&
        (document.querySelector('#pdf-scroll .textLayer')?.textContent.includes('Hello readers.') ||
          !document.querySelector('#compiler-messages').hidden), 'TeX finishes the first build', 180000);
      const preview = await editor.evaluate(() => ({
        text: document.querySelector('#pdf-scroll .textLayer')?.textContent,
        errors: document.querySelector('#latex-errors').textContent
      }));
      assert.ok(preview.text?.includes('Hello readers.'), preview.errors);
      await editor.click('#show-messages');
      await editor.waitVisible('#latex-warnings');
      assert.ok(await editor.evaluate(() => document.querySelector('#latex-warnings').textContent.includes('Visible test warning')));
      await editor.click('[data-message-filter="typesetting"]');
      await editor.waitVisible('#latex-warnings', false);
      await editor.waitVisible('#latex-typesetting');
      assert.ok(await editor.evaluate(() => document.querySelector('#latex-typesetting').textContent.includes('Overfull')));
      await editor.click('[data-message-filter="warnings"]');
      await editor.waitVisible('#latex-typesetting', false);
      await editor.waitVisible('#latex-warnings');
      await editor.click('#back-to-pdf');
      await editor.click('#next');
      await editor.waitFor(() => document.querySelector('#pdf-scroll .textLayer')?.textContent.includes('Chapter text.'),
        'the compiled PDF includes the chapter');
      const showPage = async (page, words) => {
        await editor.click('#page');
        await editor.press('a', 2);
        await editor.type(String(page));
        await editor.press('Tab');
        await editor.waitFor((page, words) => Number(document.querySelector('#page').value) === page &&
          document.querySelector('#pdf-scroll .textLayer')?.textContent.includes(words),
        'the selected PDF page shows ' + words, 12000, page, words);
      };
      const jumpToSource = async (words, file, line, reverse) => {
        await reverse(await findLatexPdfText(editor, words));
        await editor.waitFor(file => document.querySelector('#source-title').textContent === file &&
          document.querySelector('#code .latex-source-hit'), 'SyncTeX selects and highlights ' + file, 12000, file);
        assert.equal(await editor.evaluate(() => document.querySelector('#code .CodeMirror').CodeMirror.getCursor().line), line);
      };
      await jumpToSource('Chapter text.', 'chapter.tex', 1, async selector => {
        await editor.click(selector);
        await editor.click('#reverse');
      });
      await editor.press('ArrowDown');
      await editor.waitVisible('#code .latex-source-hit', false);
      await editor.press('ArrowUp');
      await editor.click('#forward');
      await editor.waitVisible('#pdf-scroll .latex-pdf-hit');
      const match = await editor.evaluate(() => {
        const page = document.querySelector('#page');
        return { page: Number(page.value), pages: Number(page.max),
          highlightedText: document.querySelector('#pdf-scroll .textLayer')?.textContent };
      });
      assert.equal(match.pages, 3);
      assert.ok([2, 3].includes(match.page) && match.highlightedText?.includes('Chapter text.'));
      await showPage(1, 'Hello readers.');
      await jumpToSource('Hello readers.', 'main.tex', 3, selector => editor.doubleClick(selector));
      if(globalThis.gui_desktop) {
        await editor.rightClick('#code .CodeMirror-code > div:nth-child(4) .CodeMirror-line');
        await chooseLatexMenu(assert);
        await editor.waitVisible('#pdf-scroll .latex-pdf-hit');
        await editor.click('#code .CodeMirror-code > div:nth-child(3) .CodeMirror-line');
        await editor.waitVisible('#code .latex-source-hit', false);
        await jumpToSource('Hello readers.', 'main.tex', 3, async selector => {
          await editor.rightClick(selector);
          await chooseLatexMenu(assert);
        });
      }
      await jumpToSource('Floating illustration.', 'illustration notes.tex', 2, selector => editor.doubleClick(selector));
      await jumpToSource('Hello readers.', 'main.tex', 3, selector => editor.doubleClick(selector));

      await editor.click('#rotate');
      await editor.waitFor(() => {
        const canvas = document.querySelector('#pdf-scroll canvas');
        return canvas && canvas.width > canvas.height;
      }, 'rotation renders the portrait page in landscape');
      const pageWidth = () => editor.evaluate(() => document.querySelector('#pdf-scroll canvas').getBoundingClientRect().width);
      const width = await pageWidth();
      await editor.click('#zoom-in');
      await assert.waitFor(async () => await pageWidth() > width, 'zoom enlarges the real PDF canvas');
      const zoomed = await pageWidth();
      await editor.click('#zoom-out');
      await assert.waitFor(async () => await pageWidth() < zoomed, 'zoom-out reduces the canvas size');
      await showPage(2, 'Chapter text.');

      const output = async (valid) => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the compiled PDF and TeX log',
        return_value: true,
        fun: async function(assert, directory, valid) {
          const pdf = readFile(pathJoin(directory, 'main.pdf'));
          const log = readFile(pathJoin(directory, 'main.log'), 'utf8');
          assert.equal(new TextDecoder().decode(pdf.subarray(0, 5)), '%PDF-');
          assert.ok(log.includes(valid ? 'Output written' : 'Undefined control sequence'));
          return pdf.reduce((checksum, byte) => (Math.imul(checksum, 31) + byte) >>> 0, 0);
        }
      }, assert, directory, valid);
      const pdf = await output(true);
      if(workerLog) assert.deepEqual(await workerLog(), [{ builds: 1, terminated: false }]);

      await editor.click('#project-tree [data-file="chapter.tex"]');
      await editor.waitFor(() => document.querySelector('#source-title').textContent === 'chapter.tex', 'the chapter is active');
      const slow = '\\newcount\\JSLABBuildCounter\n' +
        '\\loop\\advance\\JSLABBuildCounter by 1\\relax\\ifnum\\JSLABBuildCounter<8000000\\relax\\repeat\n';
      const typeAtStart = async text => {
        await editor.click('#code .CodeMirror-lines');
        await editor.press('Home', 2);
        await editor.type(text);
      };
      const waitForBuild = async () => {
        await editor.click('#compile');
        await editor.waitFor(() => document.querySelector('#compile').getAttribute('aria-busy') === 'true' &&
          !document.querySelector('#cancel').disabled, 'the real compiler is running', 30000);
      };
      await typeAtStart(slow);
      await waitForBuild();
      if(workerLog) await assert.waitFor(async () => (await workerLog())[0]?.builds === 2, 'TeX worker receives the second build');
      await editor.click('#cancel');
      await editor.waitFor(labels => !document.querySelector('#status').hidden && labels.includes(document.querySelector('#status').textContent),
        'the compiler reports cancellation', 30000, Object.values(catalog[732]));
      await editor.waitVisible('#cancel', false);
      if(workerLog) assert.deepEqual(await workerLog(), [{ builds: 2, terminated: true }]);
      await editor.waitFor(() => document.querySelector('#pdf-scroll .textLayer')?.textContent.includes('Chapter text.'),
        'the previous PDF preview survives cancellation');
      assert.equal(await output(true), pdf);
      await editor.doubleClick(await findLatexPdfText(editor, 'Chapter text.'));
      await editor.waitFor(labels => labels.includes(document.querySelector('#status').textContent),
        'SyncTeX asks to rebuild before navigating from the previous PDF', 5000, Object.values(catalog[715]));
      await editor.waitVisible('#code .latex-source-hit', false);
      await editor.click('#undo-source');
      assert.equal(await editor.evaluate(() => document.querySelector('#code .CodeMirror').CodeMirror.getValue()), chapter);

      await typeAtStart('\\UnknownJslabTestCommand\n');
      await editor.click('#compile');
      await editor.waitFor(() => !document.querySelector('#compile').disabled &&
        document.querySelector('#latex-errors').textContent.includes('Undefined control sequence'),
      'TeX surfaces the failing command in the Editor', 180000);
      await editor.click('[data-message-filter="errors"]');
      assert.equal(await editor.evaluate(() => document.querySelector('[data-message-filter="errors"]').getAttribute('aria-pressed')), 'true');
      await editor.click('#latex-errors li button');
      await editor.waitFor(() => document.querySelector('#source-title').textContent === 'chapter.tex' &&
        document.querySelector('#code .CodeMirror').CodeMirror.getCursor().line === 0,
      'the compiler diagnostic selects its source line');
      assert.equal(await output(false), pdf);
      if(workerLog) assert.deepEqual((await workerLog())[1], { builds: 1, terminated: false });
      await editor.click('#undo-source');
      await typeAtStart(slow);
      await waitForBuild();
      if(workerLog) await assert.waitFor(async () => (await workerLog())[1]?.builds === 2, 'replacement TeX worker receives another build');
      await requestClose();
      await waitClosed();
      if(workerLog) assert.deepEqual((await workerLog())[1], { builds: 2, terminated: true });
      assert.equal(await output(false), pdf);
    }, { 'illustration notes.tex': Buffer.from('\\begin{figure}[b]\n\\centering\nFloating illustration.\\par\n\\end{figure}\n')
      .toString('base64') }, '\\input{"illustration notes.tex"}\n\\AtEndDocument{\\clearpage\\input{chapter}}\n');
  }, { ...options, tags: [...options.tags, 'latex-compiler-lifecycle'], timeout_ms: 400000,
    gui_overrides: globalThis.gui_desktop ? nativeMenu : ['latex-worker-lifetime'] });

  tests.add('Web workspace clear cancels a real LaTeX worker without publishing its build', async function(assert, fixtures) {
    const tester = PRDC_JSLAB_GUI_TESTER;
    const { main } = gui_test_app;
    const { calls } = fixtures['latex-worker-lifetime'];
    await tester.withWorkspaceDirectory({
      name: 'seed an isolated TeX build that runs until canceled',
      return_value: true,
      fun: function(_assert, directory) {
        writeFile(pathJoin(directory, 'waiting.tex'),
          '\\documentclass{article}\n\\begin{document}\n\\loop\\iftrue\\repeat\n\\end{document}\n');
        writeFile(pathJoin(directory, 'recovery.tex'),
          '\\documentclass{article}\n\\begin{document}\nWorkspace recovered.\n\\end{document}\n');
        return directory;
      },
      workspace_directory: {
        verify: async (assert, directory) => {
          const source = directory + '/waiting.tex';
          try {
            await tester.runCommand(main, 'void compileLatex(' + JSON.stringify(source) + ');', 'gui-web-latex-build-issued');
            await assert.waitFor(async () => (await calls())[0]?.builds === 1, 'the real TeX worker receives the workspace build');
            await tester.runCommand(main, 'void clear;', 'gui-web-latex-workspace-cleared');
            await assert.waitFor(async () => (await calls())[0]?.terminated === true, 'workspace clear stops the real TeX worker');
            await tester.runWorkspaceTest({
              name: 'verify the canceled build leaves no output and compile another document',
              timeout_ms: 120000,
              fun: async function(assert, directory) {
                assert.equal(existFile(pathJoin(directory, 'waiting.pdf')), false);
                assert.equal(existFile(pathJoin(directory, 'waiting.log')), false);
                const result = await compileLatex(pathJoin(directory, 'recovery.tex'));
                assert.equal(result?.ok, true, result?.log);
                assert.equal(result.pdf, pathJoin(directory, 'recovery.pdf'));
              }
            }, assert, directory);
            await tester.runWorkspaceTest({
              name: 'read the new PDF from the next Command Window request',
              fun: function(assert, directory) {
                const output = readFile(pathJoin(directory, 'recovery.pdf'), 'utf8');
                assert.equal(typeof output === 'string' && output.slice(0, 5), '%PDF-');
              }
            }, assert, directory);
            assert.deepEqual(await calls(), [{ builds: 1, terminated: true }, { builds: 1, terminated: true }]);
          } finally {
            await tester.runCommand(main, 'void clear;', 'gui-web-latex-workspace-cleaned');
          }
        }
      }
    }, assert);
  }, { ...options, tags: ['gui', 'latex-workspace-cancellation'], gui_overrides: ['latex-worker-lifetime'],
    gui_requires: ['browser-runtime'], timeout_ms: 175000 });

  tests.add('Web LaTeX Editor closes during a project read without starting the TeX worker', async function(assert, fixtures) {
    const { calls, holdRead, readState, finishRead } = fixtures['latex-worker-lifetime'];
    await withLatexEditor(assert, async (editor, directory, _original, { requestClose, waitClosed }) => {
      await holdRead(directory + '/chapter.tex');
      await editor.click('#compile');
      await assert.waitFor(async () => (await readState()).ready, 'the chapter read is held before the compiler receives it');
      assert.deepEqual(await calls(), []);
      try {
        await requestClose();
        await waitClosed();
      } finally {
        await finishRead();
      }
      await assert.waitFor(async () => (await readState()).delivered, 'the held chapter read completes');
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the closed LaTeX project has no compilation artifacts',
        fun: function(assert, directory) {
          assert.equal(existFile(pathJoin(directory, 'main.pdf')), false);
          assert.equal(existFile(pathJoin(directory, 'main.log')), false);
        }
      }, assert, directory);
      assert.deepEqual(await calls(), []);
    });
  }, { ...options, tags: ['gui', 'latex-pending-browser-snapshot'], gui_overrides: ['latex-worker-lifetime'],
    gui_requires: ['browser-runtime'] });

  tests.add('Web LaTeX Editor reports an unavailable compiler worker and rebuilds when it returns', async function(assert, fixtures) {
    const { calls, withoutWorker } = fixtures['latex-worker-lifetime'];
    await withLatexEditor(assert, async (editor, directory) => {
      await editor.click('#settings');
      await editor.selectOption('#main-file', 'main.tex');
      await editor.click('#settings-close');
      await withoutWorker(async requests => {
        await editor.click('#compile');
        await assert.waitFor(() => requests() > 0, 'the real worker fetch reaches the unavailable asset');
        await editor.waitVisible('#latex-errors li');
        await editor.waitFor(() => !document.querySelector('#compile').disabled, 'the unavailable worker settles the build');
        const message = await editor.evaluate(() => document.querySelector('#latex-errors').textContent);
        assert.ok(/BusyTeX|latex-wasm-worker\.js/i.test(message), message);
        assert.deepEqual(await calls(), [{ builds: 1, terminated: true }]);
        await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
          name: 'verify the unavailable worker writes no PDF or log',
          fun: function(assert, directory) {
            assert.equal(existFile(pathJoin(directory, 'main.pdf')), false);
            assert.equal(existFile(pathJoin(directory, 'main.log')), false);
          }
        }, assert, directory);
      });

      await editor.click('#compile');
      await editor.waitFor(() => !document.querySelector('#compile').disabled &&
        document.querySelector('#pdf-scroll .textLayer')?.textContent.includes('Hello readers.'),
      'the replacement worker renders the project PDF', 180000);
      assert.deepEqual((await calls())[1], { builds: 1, terminated: false });
    });
    assert.deepEqual((await calls())[1], { builds: 1, terminated: true });
  }, { ...options, tags: ['gui', 'latex-worker-recovery'], timeout_ms: 220000,
    gui_overrides: ['latex-worker-lifetime'], gui_requires: ['browser-runtime'] });

  tests.add('LaTeX Editor edits nested lists and completes a citation from the project bibliography', async function(assert) {
    const entries = Buffer.from('@article{sample2026, title={A real project bibliography}}\n@misc{other, title={Other}}\n').toString('base64');
    await withLatexEditor(assert, async editor => {
      const readSource = () => editor.evaluate(() => document.querySelector('#code .CodeMirror').CodeMirror.getValue());
      const replaceSource = async text => {
        await editor.click('#code .CodeMirror-lines');
        await editor.press('a', 2);
        await editor.type(text);
      };
      const format = async command => {
        await editor.click('#format-source');
        await editor.click('#latex-format-menu [data-format="' + command + '"]');
      };
      await replaceSource('First item\nSecond item');
      await editor.press('Home', 2);
      await format('itemize');
      assert.equal(await readSource(), '\\begin{itemize}\n  \\item First item\n\\end{itemize}\nSecond item');
      await format('enumerate');
      assert.equal(await readSource(), '\\begin{enumerate}\n  \\item First item\n\\end{enumerate}\nSecond item');

      const list = '\\begin{itemize}\n  \\item First\n  \\item Second\n\\end{itemize}';
      await replaceSource(list);
      await editor.press('l', 10);
      const goTo = '#code .CodeMirror-dialog input[type="number"]';
      await editor.waitFocused(goTo);
      await editor.type('3');
      await editor.press('Enter');
      await editor.waitFor(() => document.querySelector('#code .CodeMirror').CodeMirror.getCursor().line === 2,
        'Go to Line selects the second list item');
      await format('indentMore');
      assert.ok((await readSource()).includes('  \\begin{itemize}\n    \\item Second\n  \\end{itemize}'));
      await format('indentLess');
      assert.equal(await readSource(), list);

      await replaceSource('\\cite{sam');
      await editor.press(' ', 2);
      const hint = '.CodeMirror-hints .CodeMirror-hint';
      await editor.waitFor(hint => document.querySelector(hint)?.textContent === 'sample2026', 'the bibliographic key is offered', 8000, hint);
      await editor.press('Enter');
      assert.equal(await readSource(), '\\cite{sample2026');
      await editor.click('#project-tree [data-file="main.tex"]');
      await editor.waitFor(() => document.querySelector('#source-title').textContent === 'main.tex', 'the main source opens');
      await editor.click('#project-tree [data-file="chapter.tex"]');
      await editor.waitFor(() => document.querySelector('#source-title').textContent === 'chapter.tex' &&
        document.querySelector('#code .CodeMirror').CodeMirror.getValue() === '\\cite{sample2026', 'the chapter keeps its unsaved changes');
      assert.equal(await editor.evaluate(() => document.querySelector('#code .CodeMirror').CodeMirror.getCursor().ch), '\\cite{sample2026'.length);
    }, { 'references.bib': entries });
  }, options);

  tests.add('LaTeX Editor applies source wrapping and saves a dirty chapter only after confirming close', async function(assert) {
    await withLatexEditor(assert, async (editor, directory, original, { requestClose, waitClosed }) => {
      const wrap = () => editor.evaluate(() => document.querySelector('#code .CodeMirror').CodeMirror.getOption('lineWrapping'));
      const originalWrap = await wrap();
      const wrapLabel = 'label.checkcont:has(#wrap-source)';
      await editor.click('#settings');
      await editor.click(wrapLabel);
      await editor.click('#settings-close');
      assert.equal(await wrap(), !originalWrap);
      await editor.click('#settings');
      assert.equal(await editor.evaluate(() => document.querySelector('#wrap-source').checked), !originalWrap);
      await editor.click(wrapLabel);
      await editor.click('#settings-close');
      assert.equal(await wrap(), originalWrap);

      const prefix = '% Edited before closing\n';
      await editor.click('#code .CodeMirror-lines');
      await editor.press('Home', 2);
      await editor.type(prefix);
      await editor.waitVisible('#source-dirty');
      await requestClose();
      await editor.waitVisible('#close-dialog-cont');
      assert.equal(await editor.evaluate(() => document.querySelector('#close-file').textContent), 'chapter.tex');
      await editor.click('#close-dialog-cancel');
      await editor.waitVisible('#close-dialog-cont', false);
      await editor.waitVisible('#source-dirty');
      const readChapter = () => PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'read the LaTeX chapter from the workspace',
        return_value: true,
        fun: function(assert, directory) { return readFile(pathJoin(directory, 'chapter.tex'), 'utf8'); }
      }, assert, directory);
      assert.equal(await readChapter(), original);
      await requestClose();
      await editor.click('#close-dialog-save');
      await waitClosed();
      assert.equal(await readChapter(), prefix + original);
    });
  }, options);
}

exports.MODULE_TESTS = tests;
