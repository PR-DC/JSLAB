/**
 * @file Presentation editor navigation, source tabs, notes and document actions
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

/** Creates a real project from the Command Window and opens its Presentation Editor. */
async function withPresentationEditor(assert, action, secondSlideImage) {
  const tester = PRDC_JSLAB_GUI_TESTER;
  await tester.withWorkspaceDirectory({
    name: 'create and open a presentation project',
    timeout_ms: 25000,
    return_value: true,
    fun: async function(assert, directory, secondSlideImage) {
      assert.equal(await createPresentation(directory, {}, false), true);
      const filename = pathJoin(directory, 'index.html');
      let index = 0;
      writeFile(filename, readFile(filename, 'utf8').replace(/<notes><\/notes>/g, () => {
        const notes = '<notes>Original notes ' + ++index + '</notes>';
        return index === 2 && secondSlideImage ? `<img src="${secondSlideImage}" width="40" height="40" alt="">` + notes : notes;
      }));
      assert.equal(index, 3);
      const context = await editPresentation(directory);
      assert.ok(context);
      const win = context.getWindow();
      const title = 'JSLAB GUI Presentation Editor';
      try {
        await win.setTitle(title);
        return { directory, wid: win.wid, title };
      } catch(error) {
        await win.close();
        throw error;
      }
    },
    workspace_directory: {
      args: [secondSlideImage || null],
      verify: async (assert, { directory, wid, title }) => {
        const closeProject = () => tester.runWorkspaceTest({
          name: 'close the presentation project',
          fun: async function(assert, wid) {
            if(getWindow(wid)) await closeWindow(wid);
            await assert.waitFor(() => !getWindow(wid), 'the presentation workspace window is retired');
          }
        }, assert, wid);
        let connected = false;
        try {
          await tester.withManagedWindow(wid, title, async (editor, connection) => {
            connected = true;
            try {
              await editor.waitFor(holdImage => document.querySelectorAll('#slide-thumbnails .slide-thumb').length === 3 &&
                document.querySelector(holdImage ? '.slide-thumb.active iframe[srcdoc]' :
                  '.slide-thumb.active:not(.loading) img[src], .slide-thumb.active:not(.loading) iframe[srcdoc]'),
              'the editor creates the selected slide thumbnail', 20000, Boolean(secondSlideImage));
              if(editor === connection) {
                if(!secondSlideImage) {
                  await editor.waitFor(() => !presentation_editor.thumb_render_in_flight && !presentation_editor.thumb_render_timer &&
                    !document.querySelector('.slide-thumb.loading'), 'the native thumbnail viewers finish their initial renders', 15000);
                }
                await editor.send('Page.bringToFront');
                await editor.waitFor(() => document.hasFocus(), 'the native Presentation Editor receives focus');
              }
              await action(editor, directory, wid, connection);
            } catch(error) {
              if(await editor.evaluate(() => presentation_editor.hasUnsavedChanges()).catch(() => false)) {
                try {
                  await tester.runCommand(gui_test_app.main, 'await closeWindow(' + wid + ');', 'request-discard-test-project');
                  await editor.click('#close-dialog-discard');
                } catch(cleanup) {
                  throw new AggregateError([error, cleanup], 'Presentation Editor scenario and cleanup failed');
                }
              }
              throw error;
            } finally {
              await closeProject();
              if(editor === connection) {
                await assert.waitFor(() => connection.socket.readyState === WebSocket.CLOSED, 'the native editor window closes');
              } else {
                await gui_test_app.main.waitVisible('[data-window-id="' + wid + '"]', false);
              }
            }
          });
        } finally {
          if(!connected) await closeProject();
        }
      }
    }
  }, assert);
}

/** Selects the visible source tab through its real tab handle. */
async function selectSource(editor, name, text = '') {
  const selector = await editor.evaluate(name => {
    const tab = presentation_editor[name + '_editor'].tab;
    return '.tabs-content .tab:nth-child(' + ([...tab.parentNode.children].indexOf(tab) + 1) + ') .tab-drag-handle';
  }, name);
  await editor.click(selector);
  await editor.waitFor((name, text) => {
    const tab = presentation_editor[name + '_editor'];
    return presentation_editor.active_tab === tab.tab && tab.code_editor.getWrapperElement().getClientRects().length > 0 &&
      tab.code_editor.getValue().includes(text);
  }, name + ' source tab is visible with its own content', 5000, name, text);
}

/** Waits for the selected thumbnail, notes, and rendered preview to agree. */
function waitForSlide(editor, number, notes) {
  return editor.waitFor(async (number, notes) => {
    const active = document.querySelector('#slide-thumbnails .slide-thumb.active');
    if(active?.dataset.index !== String(number - 1) || document.querySelector('#set-slide').value !== String(number) ||
        document.querySelector('#slide-notes-body').value !== notes) return false;
    const preview = document.querySelector('#preview');
    if(preview.localName === 'iframe') {
      const viewer = preview.contentWindow.presentation;
      return viewer?.current_slide === number - 1 && !viewer._animating &&
        preview.contentDocument.querySelector('slide.active notes')?.textContent === notes;
    }
    return preview.executeJavaScript('typeof presentation !== "undefined" && !presentation._animating && ' +
      'presentation.current_slide === ' + (number - 1) + ' && ' +
      'document.querySelector("slide.active notes")?.textContent === ' + JSON.stringify(notes));
  }, 'preview and notes select slide ' + number, 10000, number, notes);
}

if(globalThis.gui_test_app) {
  const options = { tags: ['gui', 'presentation-editor-migration'], timeout_ms: 85000 };
  const sourceInput = '#code .CodeMirror:not([style*="display: none"]) .CodeMirror-lines';

  tests.add('Presentation Editor navigates the preview and saves independent source tabs and slide notes', async function(assert) {
    await withPresentationEditor(assert, async (editor, directory) => {
      const notes = '#slide-notes-body';
      const waitSlide = number => waitForSlide(editor, number, 'Original notes ' + number);

      await waitSlide(1);
      await editor.doubleClick('.tabs', { background: true });
      assert.deepEqual(await editor.evaluate(() => [...document.querySelectorAll('.tabs-content .tab')]
        .map(tab => tab.querySelector('.tab-title').textContent)), ['html', 'js', 'css']);
      await editor.waitFor(() => document.querySelector(
        '.slide-thumb:not(.active):not(.loading) img[src], .slide-thumb:not(.active):not(.loading) iframe[srcdoc]'),
      'the editor renders a background thumbnail', 15000);
      for(const [button, number] of [['next', 2], ['last', 3], ['prev', 2], ['first', 1]]) {
        await editor.click('#' + button + '-slide');
        await waitSlide(number);
      }
      await editor.fill('#set-slide', '3');
      await editor.press('Tab');
      await waitSlide(3);
      await editor.click('.slide-thumb[data-index="1"]');
      await waitSlide(2);
      await editor.fill(notes, 'Updated notes for slide two');
      await editor.waitFor(() => presentation_editor.html_editor.code_editor.getValue().includes('Updated notes for slide two') &&
        presentation_editor.html_editor.tab.classList.contains('changed'), 'editing notes marks HTML as changed');

      const javascript = '// Presentation script';
      const stylesheet = 'slide { color: blue; }';
      for(const [name, text] of [['js', javascript], ['css', stylesheet]]) {
        await selectSource(editor, name);
        await editor.click(sourceInput);
        await editor.type(text);
      }
      await selectSource(editor, 'js', javascript);
      await editor.click(sourceInput);
      await editor.press('a', 2);
      await editor.type('document.lecto');
      await editor.press('r', 0, 'r');
      await editor.waitFor(() => [...document.querySelectorAll('.CodeMirror-hint')]
        .some(hint => hint.textContent === 'querySelector'), 'the JavaScript tab offers fuzzy property completion');
      await editor.press('Escape');
      await editor.press('a', 2);
      await editor.type(javascript);

      await selectSource(editor, 'js', javascript);
      await selectSource(editor, 'css', stylesheet);
      await selectSource(editor, 'html', 'Updated notes for slide two');
      await editor.click('#tab-save');
      await editor.waitFor(() => !presentation_editor.hasUnsavedChanges(), 'saving clears the source tab changes');

      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'check the saved presentation project files',
        fun: async function(assert, directory, javascript, stylesheet) {
          const source = readFile(pathJoin(directory, 'index.html'), 'utf8');
          assert.deepEqual([...source.matchAll(/<notes>([\s\S]*?)<\/notes>/g)].map(match => match[1].trim()),
            ['Original notes 1', 'Updated notes for slide two', 'Original notes 3']);
          assert.equal(readFile(pathJoin(directory, 'main.js'), 'utf8'), javascript);
          assert.equal(readFile(pathJoin(directory, 'main.css'), 'utf8'), stylesheet);
        }
      }, assert, directory, javascript, stylesheet);
    });
  }, { ...options, tags: [...options.tags, 'presentation-editor-source-tabs'] });

  tests.add('Presentation Editor drag-and-drop reorders thumbnails, preview slides and saved source', async function(assert) {
    await withPresentationEditor(assert, async (editor, directory) => {
      const thumbnail = index => '.slide-thumb[data-index="' + index + '"]';
      const drag = cancel => editor.dragElement(thumbnail(0), thumbnail(2), {
        vertical: 0.75,
        cancel,
        onDragOver: () => editor.waitVisible('#slide-thumbnails.drop-active')
      });
      await drag(true);
      await editor.waitFor(() => presentation_editor.drag_slide_index === undefined &&
        !document.querySelector('#slide-thumbnails.drop-active, .slide-thumb.dragging'), 'canceling a drag clears the thumbnail indicators');
      await waitForSlide(editor, 1, 'Original notes 1');
      assert.equal(await editor.evaluate(() => presentation_editor.hasUnsavedChanges()), false);

      await drag(false);
      await editor.waitVisible('#slide-thumbnails.drop-active', false);
      await editor.waitVisible('.slide-thumb.dragging', false);
      await waitForSlide(editor, 3, 'Original notes 1');
      await editor.click(thumbnail(0));
      await waitForSlide(editor, 1, 'Original notes 2');
      await editor.click(thumbnail(1));
      await waitForSlide(editor, 2, 'Original notes 3');
      await editor.click('#tab-save');
      await editor.waitFor(() => !presentation_editor.hasUnsavedChanges(), 'the reordered slides are saved');
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the saved slide order',
        fun: async function(assert, directory) {
          const source = readFile(pathJoin(directory, 'index.html'), 'utf8');
          assert.deepEqual([...source.matchAll(/<notes>([^<]+)<\/notes>/g)].map(match => match[1]),
            ['Original notes 2', 'Original notes 3', 'Original notes 1']);
        }
      }, assert, directory);
    });
  }, { ...options, tags: ['gui', 'presentation-editor-thumbnail-migration'] });

  tests.add('Presentation Editor thumbnail menu opens source and inserts, duplicates and deletes slides', async function(assert) {
    await withPresentationEditor(assert, async (editor, directory) => {
      const menu = '.presentation-slide-menu';
      const native = globalThis.gui_desktop;
      const openMenu = async index => editor.rightClick('.slide-thumb[data-index="' + index + '"]');
      const sendNative = item => assert.waitFor(() => PRDC_JSLAB_GUI_TESTER.nativeMenuItem(editor, item),
        'the test window opens the native thumbnail context menu');
      const choose = async (index, action, nativeIndex) => {
        await openMenu(index);
        if(native) {
          try {
            await sendNative(nativeIndex);
          } catch(error) {
            await PRDC_JSLAB_GUI_TESTER.nativeMenuItem(editor, null);
            throw error;
          }
        } else {
          await editor.click(menu + ' [data-action=' + action + ']');
          await editor.waitVisible(menu, false);
        }
      };
      const checkOrder = order => editor.waitFor(order => {
        const source = presentation_editor.html_editor.code_editor.getValue();
        const notes = [...source.matchAll(/<notes>([^<]*)<\/notes>/g)].map(match => match[1].trim());
        return document.querySelectorAll('#slide-thumbnails .slide-thumb').length === order.length &&
          notes.length === order.length && order.every((note, index) => note === notes[index]);
      }, 'thumbnail list and source have the edited slide order', 10000, order);

      if(native) {
        await editor.evaluate(() => presentation_editor.platform.host.send('MainProcess', 'focus-win'));
        await editor.waitFor(() => document.hasFocus(), 'the native presentation window has focus');
      }
      await openMenu(0);
      if(native) {
        await sendNative(null);
      } else {
        await editor.waitVisible(menu);
        await editor.click('#presentation-title');
        await editor.waitVisible(menu, false);
        await openMenu(0);
        await editor.waitVisible(menu);
        await editor.press('Escape');
        await editor.waitVisible(menu, false);
      }
      await selectSource(editor, 'css');
      await choose(1, 'go-to-code', 0);
      await editor.waitFor(() => {
        const project = presentation_editor;
        return project.active_tab === project.html_editor.tab &&
          project.html_editor.slide_highlight_lines.some(line => line.text.includes('Original notes 2'));
      }, 'Go To Code highlights the chosen slide in the HTML tab');
      await editor.press('End', 2);
      await editor.waitFor(() => !presentation_editor.html_editor.slide_highlight_lines.length,
        'moving past the slide source clears the highlight');
      await choose(0, 'insert-after', 1);
      await checkOrder(['Original notes 1', '', 'Original notes 2', 'Original notes 3']);
      await choose(2, 'duplicate', 2);
      await checkOrder(['Original notes 1', '', 'Original notes 2', 'Original notes 2', 'Original notes 3']);
      await choose(1, 'delete', 3);
      let order = ['Original notes 1', 'Original notes 2', 'Original notes 2', 'Original notes 3'];
      await checkOrder(order);

      if(native) {
        await editor.click('.slide-thumb[data-index="3"]');
        await waitForSlide(editor, 4, 'Original notes 3');
        const remove = await editor.evaluate(() => language.currentString(387));
        await editor.rightClick('#preview');
        try {
          await sendNative(remove);
        } catch(error) {
          await PRDC_JSLAB_GUI_TESTER.nativeMenuItem(editor, null);
          throw error;
        }
        order = order.slice(0, -1);
        await checkOrder(order);
      } else {
        await choose(3, 'move-up');
        await checkOrder(['Original notes 1', 'Original notes 2', 'Original notes 3', 'Original notes 2']);
        await choose(2, 'move-down');
        await checkOrder(order);
      }
      await editor.click('#tab-save');
      await editor.waitFor(() => !presentation_editor.hasUnsavedChanges(), 'the thumbnail edits are saved');
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the saved thumbnail actions',
        fun: async function(assert, directory, order) {
          const source = readFile(pathJoin(directory, 'index.html'), 'utf8');
          assert.deepEqual([...source.matchAll(/<notes>([^<]*)<\/notes>/g)].map(match => match[1].trim()), order);
        }
      }, assert, directory, order);
    });
  }, { ...options, tags: ['gui', 'presentation-editor-thumbnail-menu-migration'],
    gui_overrides: globalThis.gui_desktop ? ['presentation-native-menu'] : [] });

  tests.add('Presentation Editor folds and unfolds the generated slide source from its menu', async function(assert) {
    await withPresentationEditor(assert, async editor => {
      for(const [control, count] of [['#fold-slides', 3], ['#unfold-slides', 0]]) {
        await editor.hover('#editor-more-icon');
        await editor.click('#editor-more-icon');
        await editor.hover(control);
        await editor.click(control);
        await editor.waitFor(count => presentation_editor.html_editor.code_editor.getAllMarks()
          .filter(mark => mark.collapsed).length === count, 'slide code has ' + count + ' collapsed blocks', 5000, count);
      }
    });
  }, { ...options, gui_requires: ['presentation-editor-slide-folding'] });

  tests.add('Presentation Editor finds, navigates and replaces text in the active source document', async function(assert) {
    await withPresentationEditor(assert, async (editor, directory) => {
      const find = '.CodeMirror:not([style*="display: none"]) .CodeMirror-search-';
      const match = () => editor.evaluate(() => {
        const source = presentation_editor.html_editor.code_editor;
        return { text: source.getSelection(), line: source.getCursor('from').line };
      });
      if(globalThis.gui_desktop) {
        await editor.hover('#editor-more-icon');
        await editor.click('#editor-more-icon');
        await editor.waitVisible('#editor-more-popup');
        await editor.hover('#search-dialog-menu');
        await editor.click('#search-dialog-menu');
      } else {
        await editor.click(sourceInput);
        await editor.press('f', 2);
      }
      await editor.waitVisible(find + 'dialog');
      await editor.waitFor(selector => !window.jQuery?.(selector).is(':animated'),
        'the document search dialog finishes opening', 5000, find + 'dialog');
      await editor.fill(find + 'find', 'Original notes');
      await editor.click(find + 'find-next-btn');
      const first = await match();
      assert.equal(first.text, 'Original notes');
      await editor.click(find + 'find-next-btn');
      const next = await match();
      assert.equal(next.text, first.text);
      assert.notEqual(next.line, first.line);
      await editor.click(find + 'find-prev-btn');
      assert.deepEqual(await match(), first);

      const count = async () => editor.evaluate(selector => document.querySelector(selector).textContent.trim(), find + 'total-matchs');
      await editor.click(find + 'case-btn');
      await editor.waitVisible(find + 'case-btn.active');
      await editor.fill(find + 'find', 'original notes');
      await editor.press('End');
      await editor.press('Enter');
      assert.equal(await count(), '0');
      await editor.click(find + 'regex-btn');
      await editor.fill(find + 'find', '/Original note[s]/');
      await editor.press('End');
      assert.equal(await count(), '3');
      const replaced = () => editor.evaluate(() =>
        [...presentation_editor.html_editor.code_editor.getValue().matchAll(/<notes>Updated notes/g)].length);
      await editor.fill(find + 'replace', 'Updated notes');
      await editor.click(find + 'replace-btn');
      assert.equal(await replaced(), 1);
      await editor.click(find + 'replace-all-btn');
      assert.equal(await replaced(), 3);
      await editor.click(find + 'close-btn');
      await editor.waitVisible(find + 'dialog', false);
      await editor.press('s', 2);
      await editor.waitFor(() => !presentation_editor.hasUnsavedChanges(), 'document replacements are saved');
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify the presentation document replacements on disk',
        fun: async function(assert, directory) {
          const source = readFile(pathJoin(directory, 'index.html'), 'utf8');
          assert.deepEqual([...source.matchAll(/<notes>([^<]+)<\/notes>/g)].map(match => match[1]),
            ['Updated notes 1', 'Updated notes 2', 'Updated notes 3']);
        }
      }, assert, directory);
    });
  }, { ...options, tags: ['gui', 'presentation-editor-search-migration'] });

  tests.add('Presentation Editor searches across source tabs and resizes its search and preview panes', async function(assert) {
    await withPresentationEditor(assert, async editor => {
      for(const [name, source] of [['js', '// Original notes'], ['css', '/* ORIGINAL NOTES */']]) {
        await selectSource(editor, name);
        await editor.click(sourceInput);
        await editor.type(source);
      }
      await editor.click('#editor-more-icon');
      await editor.waitVisible('#editor-more-popup');
      await editor.click('#search-all-menu');
      const control = part => '#editor-search-all-' + part;
      await editor.waitVisible(control('panel'));
      const count = () => editor.evaluate(selector => document.querySelector(selector).textContent.trim(), control('summary'));
      await editor.fill(control('input'), 'Original notes');
      await editor.click(control('run'));
      assert.equal(await count(), '5 / 3');
      await editor.click(control('case-btn'));
      assert.equal(await count(), '4 / 2');
      await editor.fill(control('input'), 'Original note[s]');
      await editor.click(control('regex-btn'));
      assert.equal(await count(), '4 / 2');
      await editor.fill(control('replace-input'), 'Project notes');
      await editor.click(control('replace-btn'));
      assert.ok((await count()).startsWith('3 /'));
      await editor.click(control('replace-all-btn'));
      assert.equal(await count(), '0 / 0');
      const sources = await editor.evaluate(() => ['html', 'js', 'css'].map(name =>
        presentation_editor[name + '_editor'].code_editor.getValue()));
      assert.equal(sources[0].match(/<notes>Project notes/g)?.length, 3);
      assert.equal(sources[1], '// Project notes');
      assert.equal(sources[2], '/* ORIGINAL NOTES */');

      const size = (selector, dimension) => editor.evaluate((selector, dimension) =>
        document.querySelector(selector).getBoundingClientRect()[dimension], selector, dimension);
      for(const [handle, pane, dimension, x, y] of [
        ['body > .vertical-resizer', '#left-panel', 'width', 45, 0],
        [control('resizer'), control('panel'), 'height', 0, -36]
      ]) {
        const before = await size(pane, dimension);
        await editor.withPointerDrag(handle, move => move(x, y));
        const after = await size(pane, dimension);
        assert.ok(after > before + 10, 'The ' + dimension + ' increases with the divider drag');
        await editor.withPointerDrag(handle, move => move(-x, -y));
      }
      await editor.click(control('close'));
      await editor.waitVisible(control('panel'), false);
      await editor.click(sourceInput);
      await editor.press('f', 10);
      await editor.waitFocused(control('input'));
      await editor.press('Escape');
      await editor.waitVisible(control('panel'), false);
      await editor.click(sourceInput);
      await editor.press('s', 2);
      await editor.waitFor(() => !presentation_editor.hasUnsavedChanges(), 'cross-tab replacements are saved');
    });
  }, { ...options, tags: ['gui', 'presentation-editor-search-migration'], gui_requires: ['presentation-editor-project-search'] });

  for(const choice of ['save', 'discard']) {
    tests.add('Presentation Editor can ' + choice + ' source changes when closing', async function(assert) {
      await withPresentationEditor(assert, async (editor, directory, wid, connection) => {
        const draft = '// Presentation draft';
        const tester = PRDC_JSLAB_GUI_TESTER;
        const keepalive = choice === 'discard' ? await tester.runWorkspaceTest({
          name: 'open and close a real viewer while the same project remains open in the editor',
          return_value: true,
          fun: async function(assert, directory, wid) {
            const owner = getWindow(wid);
            const view = await openPresentation(directory, 'online');
            const preview = view.getWindow();
            try {
              if(jsl.inter.env.platform === 'web') return null;
              const url = new URL('keepalive', view.document.getElementById('webview').src);
              const editorUrl = new URL('keepalive', owner.context.presentation_editor.webview.src);
              assert.equal(url.hostname, '127.0.0.1');
              assert.equal(url.href, editorUrl.href);
              return url.href;
            } finally {
              assert.equal(await preview.close(), true);
              assert.equal(getWindow(wid), owner);
            }
          }
        }, assert, directory, wid) : null;
        const checkServer = async () => {
          if(keepalive) assert.equal((await fetch(keepalive, { signal: AbortSignal.timeout(2000) })).status, 204);
        };
        await checkServer();
        if(keepalive) {
          await editor.send('Page.bringToFront');
          await editor.waitFor(() => document.hasFocus(), 'the editor regains focus after the viewer closes');
        }
        const requestClose = async () => {
          await tester.runCommand(gui_test_app.main, 'await closeWindow(' + wid + ');', 'presentation-editor-close-request');
          await editor.waitVisible('#close-dialog-cont');
          if(globalThis.gui_desktop) {
            await editor.send('Page.bringToFront');
            await editor.waitFor(() => document.hasFocus(), 'the native Presentation Editor receives focus');
          }
          await editor.waitFocused('#close-dialog-cancel');
        };
        await selectSource(editor, 'js');
        await editor.click(sourceInput);
        await editor.type(draft);
        await editor.waitFor(() => presentation_editor.hasUnsavedChanges(), 'the edited script has unsaved changes');
        await requestClose();
        if(choice === 'discard') {
          await editor.press('Escape');
          await editor.waitVisible('#close-dialog-cont', false);
          assert.equal(await editor.evaluate(() => presentation_editor.js_editor.code_editor.getValue()), draft);
          await tester.runWorkspaceTest({
            name: 'canceling dismissal keeps the original Presentation Editor registered',
            fun: function(assert, wid) {
              const owner = getWindow(wid);
              assert.equal(owner.wid, wid);
              assert.equal(owner.context.presentation_editor.close_requested, false);
            }
          }, assert, wid);
          await checkServer();
          await requestClose();
        }
        const errors = [];
        const stopObserving = await editor.observeConsole(event => {
          if(event.type === 'error') errors.push(event.args.map(arg => arg.description || arg.value).join(' '));
        });
        try {
          await editor.press('Tab', 8);
          if(choice === 'save') await editor.press('Tab', 8);
          await editor.waitFocused('#close-dialog-' + choice);
          await tester.duringManagedClose(editor, connection, () => editor.press('Enter', 0, '\r'));
          await tester.runWorkspaceTest({
            name: 'check the presentation closes with the selected save policy',
            timeout_ms: 16000,
            fun: async function(assert, wid, directory, expected) {
              const script = pathJoin(directory, 'main.js');
              await assert.waitFor(() => readFile(script, 'utf8') === expected, 'the script contains the selected version', 12000);
              await assert.waitFor(() => !getWindow(wid), 'the Presentation Editor closes');
            }
          }, assert, wid, directory, choice === 'save' ? draft : '');
          if(keepalive) {
            await assert.waitFor(() => fetch(keepalive, { signal: AbortSignal.timeout(1500) })
              .then(() => false, error => error.cause?.code === 'ECONNREFUSED'),
            'the loopback server stops after its final editor closes');
          }
        } catch(error) {
          const state = await editor.evaluate(() => ({
            activeControl: document.activeElement?.id,
            focused: document.hasFocus(),
            modal: presentation_editor.close_requested,
            dirty: presentation_editor.hasUnsavedChanges()
          })).catch(() => null);
          throw new AggregateError([error], 'Presentation Editor close state: ' + JSON.stringify({ state, errors }));
        } finally {
          stopObserving();
        }
      });
    }, { ...options, tags: ['gui', 'presentation-editor-close-migration'] });
  }
}

exports.MODULE_TESTS = tests;
exports.withPresentationEditor = withPresentationEditor;
exports.selectSource = selectSource;
