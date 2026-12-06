/**
 * @file JSLAB library presentation editor script
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_CODE_EDITOR } = require('../code/editor');
const { PRDC_JSLAB_UI_CLOSE_DIALOG } = require('../windows/ui');
const { PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES } = require('./presentation-editor-slides');

const { PRDC_PANEL } = require('../../lib/PRDC_PANEL/PRDC_PANEL');

const { PRDC_JSLAB_CODE_LINT } = require('../code/lint');

const { PRDC_JSLAB_PRESENTATION_EDITOR_NOTES } = require('./presentation-editor-notes');

const { PRDC_JSLAB_TEXT } = require('../other-shared/text');


const { PRDC_JSLAB_EDITOR_SEARCH_ALL } = require('../editor/search-all');

const { PRDC_POPUP } = require('../../lib/PRDC_POPUP/PRDC_POPUP');


/**
 * Class for JSLAB presentation editor code tab.
 */
class PRDC_JSLAB_PRESENTATION_EDITOR_CODE_TAB {

  /**
   * Initializes an instance of the PRDC_JSLAB_PRESENTATION_EDITOR class.
   * @param {*} editor
   * @param {*} name
   * @param {*} file
   */
  constructor(editor, name, file) {
    var obj = this;
    this.editor = editor;
    this.name = name;

    this.tab = this.editor.tabs.addTab({
      title: name,
      favicon: false
    });
    this.tab.tab_obj = this;

    this.code_editor = CodeMirror(document.getElementById("code"), PRDC_JSLAB_CODE_EDITOR.options());
    this.code_editor.setOption('hintOptions', {
      includeBrowserCompletions: true,
      requestCompletions: request => editor.platform.host.invoke('get-completions', request)
    });

    PRDC_JSLAB_CODE_EDITOR.bindShortcuts(CodeMirror);

    // Keypress events
    PRDC_JSLAB_CODE_EDITOR.bindCompletion(CodeMirror, this.code_editor);

    this.code_editor.getInputField().setAttribute('title', name);

    if(name == 'html') {
      this.code_editor.setOption("mode", "htmlmixed");
      this.code_editor.setOption("lint", {});

      this.slide_highlight_lines = [];
      this.slide_highlight_key = '';

      this.clearSlideHighlight = function() {
        obj.slide_highlight_lines.forEach(function(line) {
          obj.code_editor.removeLineClass(line, 'background', 'CodeMirror-presentation-slide-line');
        });
        obj.slide_highlight_lines = [];
        obj.slide_highlight_key = '';
      };

      this.updateSlideHighlight = function() {
        var txt = obj.code_editor.getValue();
        var ranges = PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.collect(txt);
        var pos = obj.code_editor.indexFromPos(obj.code_editor.getCursor());
        var index = PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.indexAtOffset(ranges, pos);
        if(index < 0) {
          obj.clearSlideHighlight();
          return;
        }

        var r = ranges[index];
        var start = obj.code_editor.posFromIndex(r.start);
        var end = obj.code_editor.posFromIndex(r.end);
        var key = index + ':' + r.start + ':' + r.end + ':' + start.line + ':' + end.line;
        if(obj.slide_highlight_key == key) {
          return;
        }

        obj.code_editor.operation(function() {
          obj.clearSlideHighlight();
          for(var line = start.line; line <= end.line; line++) {
            var handle = obj.code_editor.getLineHandle(line);
            if(handle) {
              obj.code_editor.addLineClass(handle, 'background', 'CodeMirror-presentation-slide-line');
              obj.slide_highlight_lines.push(handle);
            }
          }
        });
        obj.slide_highlight_key = key;
      };

      this.getSlide = function() {
        var pos = obj.code_editor.indexFromPos(obj.code_editor.getCursor());
        var txt = obj.code_editor.getValue();
        var ranges = PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.collect(txt);
        return PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.indexAtOffset(ranges, pos);
      };
      this.setSlide = function(index) {
        var txt = obj.code_editor.getValue();
        var rngs = PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.collect(txt);
        if(index >= 0 && index < rngs.length) {
          var r = rngs[index];
          var gt = txt.indexOf('>', r.start);
          var offset = gt !== -1 && gt < r.end ? gt + 1 : r.start;
          var pos = obj.code_editor.posFromIndex(offset);
          obj.code_editor.setCursor(pos);
          obj.code_editor.scrollIntoView({ line: pos.line, ch: pos.ch }, 80);
          obj.updateSlideHighlight();
        }
      };
      this.code_editor.on("cursorActivity", function() {
        obj.updateSlideHighlight();
      });
      this.code_editor.on("change", function() {
        obj.updateSlideHighlight();
      });
      this.foldSlides = function() {
        var cursor = obj.code_editor.getSearchCursor(/<\s*slide\b[^>]*>/ig, CodeMirror.Pos(0, 0));
        obj.code_editor.operation(() => {
          while(cursor.findNext()) {
            const pos = cursor.from();
            obj.code_editor.foldCode(pos, null, 'fold');
          }
        });
      };
      this.unfoldSlides = function() {
        var cursor = obj.code_editor.getSearchCursor(/<\s*slide\b[^>]*>/ig, CodeMirror.Pos(0, 0));
        obj.code_editor.operation(() => {
          while(cursor.findNext()) {
            const pos = cursor.from();
            obj.code_editor.foldCode(pos, null, 'unfold');
          }
        });
      };
    } else if(name == 'css') {
      this.code_editor.setOption("mode", "css");
      this.code_editor.setOption("lint", {});
    } else if(name == 'js') {
      this.code_editor.setOption("mode", "javascript");
      this.code_editor.setOption("lint", PRDC_JSLAB_CODE_LINT.createCodeMirrorLintOptions(CodeMirror, obj.editor.eslint));
    }
  }

  /**
   * On code changed
   * @returns {void}
   */
  codeChanged() {
    this.tab.classList.add("changed");
    if(this.name == 'html' &&
        this.editor &&
        !this.editor.updating_slide_notes_from_input &&
        typeof this.editor.updateSlideNotes == 'function') {
      this.editor.updateSlideNotes();
    }
  }

  /**
   * Activates this tab and shows code
   * @returns {void}
   */
  show() {
    $(".CodeMirror").hide();
    this.editor.tabs.setCurrentTab(this.tab);
    $(this.code_editor.display.wrapper).show();
    this.code_editor.focus();
    this.code_editor.refresh();
    if(typeof this.updateSlideHighlight == 'function') {
      this.updateSlideHighlight();
    }
  }

  /**
   * Save code
   * @param {Number} timeout_ms
   * @returns {Promise<void>}
   */
  async save(timeout_ms = 10000) {
    var code = this.code_editor.getValue();
    if(this.tab.classList.contains("changed")) {
      await this.writeFileWithTimeout(this.file_path, code, timeout_ms);
      this.tab.classList.remove("changed");
    }
    this.code = code;
  }

  /**
   * Writes a file without blocking the renderer indefinitely.
   * @param {String} file_path
   * @param {String} code
   * @param {Number} timeout_ms
   * @returns {Promise<void>}
   */
  writeFileWithTimeout(file_path, code, timeout_ms) {
    const { fs } = this.editor.platform;
    return new Promise(function(resolve, reject) {
      var settled = false;
      var timer = setTimeout(function() {
        if(settled) {
          return;
        }
        settled = true;
        reject(new Error('Save timed out: ' + file_path));
      }, timeout_ms);

      fs.promises.writeFile(file_path, code).then(function() {
        if(settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve();
      }).catch(function(err) {
        if(settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  /**
   * Opens search dialog in the code editor.
   * @returns {void}
   */
  openSearchDialog() {
    this.code_editor.execCommand('showSearchDialog');
  }

  /**
   * Sets file path for code
   * @param {String} file_path - Absolute path to the code file
   * @returns {void}
   */
  setPath(file_path) {
    const { fs } = this.editor.platform;
    var obj = this;
    this.file_path = file_path;
    this.code = fs.readFileSync(file_path).toString();
    this.code_editor.setValue(this.code);
    this.code_editor.clearHistory();

    this.code_editor.on("change", function() {
      obj.codeChanged();
    });
  }
}

/**
 * Class for JSLAB presentation editor.
 */
class PRDC_JSLAB_PRESENTATION_EDITOR extends PRDC_JSLAB_PRESENTATION_EDITOR_NOTES {

  /**
   * Initializes an instance of the PRDC_JSLAB_PRESENTATION_EDITOR class.
   * @param {*} platform
   */
  constructor(platform) {
    super();
    this.platform = platform;
    const { host: ipcRenderer } = this.platform;
    var obj = this;

    this.webview = this.platform.getPresentationView('preview');
    this.thumbnail_preview_host = document.getElementById('thumbnail-preview-host');
    this.thumbview = this.platform.getPresentationView('thumbnail-preview');
    this.webview_wrap = document.getElementById('webview-wrap');
    this.preview_panel = document.getElementById('preview-panel');
    this.preview_stage = document.getElementById('preview-stage');
    this.presentation_title = document.getElementById('presentation-title');
    this.slide_notes = document.getElementById('slide-notes');
    this.slide_notes_body = document.getElementById('slide-notes-body');
    this.slide_controls = document.getElementById('slide-controls');
    this.slide_thumbnails = document.getElementById('slide-thumbnails');
    this.close_dialog = new PRDC_JSLAB_UI_CLOSE_DIALOG(document, choice => this.closeDialogButton(choice));
    this.left = document.getElementById('left-panel-cont');

    this.eslint = new PRDC_JSLAB_CODE_LINT();
    this.editor_more_popup = new PRDC_POPUP(document.getElementById('editor-more-icon'),
      document.getElementById('editor-more-popup'));
    this.current_slide = 0;
    this.total_slides = 0;
    this.updating_slide_notes_from_input = false;
    this.pending_slide_after_reload = undefined;
    this.thumb_worker_count = 2;
    this.thumb_workers = [];
    this.thumb_ready = false;
    this.thumb_render_token = 0;
    this.thumb_render_timer = undefined;
    this.thumb_render_in_flight = false;
    this.thumb_rerun_requested = false;
    this.thumb_dirty_indexes = new Set();
    this.thumbnail_cache = new Map();
    this.thumbnail_cache_limit = 400;
    this.full_thumb_refresh_on_ready = true;
    this.pending_thumb_render_indexes = undefined;
    this.pending_thumb_slide_after_reload = undefined;
    this.drag_slide_index = undefined;
    this.drop_slide_index = undefined;
    this.drop_slide_after = false;
    this.close_requested = false;
    this.thumbnail_view_closed = false;
    window.__JSLAB_RENDERER_CLOSE__ = () => this.closePresentationViews();
    window.addEventListener('pagehide', event => {
      this.thumbnail_view_closed = !event.persisted;
      this.cancelThumbnailRenderWork();
    });
    this.initThumbnailWorkers();
    if(this.slide_notes_body) {
      this.slide_notes_body.addEventListener('input', function() {
        obj.updateSlideNotesFromInput();
      });
    }

    this.columns = new PRDC_PANEL('presentation-editor-columns', 'vertical', document.body, [document.getElementById('left-panel'), document.getElementById('right-panel')], [60, 40], function() {
      obj.scaleSlide();
    }, this.platform.panel_store);

    // Initialize panels
    window.addEventListener('resize', function() {
      obj.columns.onResize();
    });

    // Tabs
    this.tabs_cont = document.querySelector(".tabs");
    this.tabs = new PRDC_TABS();
    this.tabs.init(this.tabs_cont);
    this.tabs_cont.addEventListener('tabNew', function(event) {
      event.preventDefault();
    });

    // On tab change
    this.tabs_cont.addEventListener("activeTabChange", function({ detail }) {
      obj.active_tab = detail.tabEl;
      if(obj.script_manager) {
        obj.script_manager.active_tab = detail.tabEl;
      }
      if(obj.active_tab.hasOwnProperty('tab_obj')) {
        obj.active_tab.tab_obj.show();
      }
    });

    this.html_editor = new PRDC_JSLAB_PRESENTATION_EDITOR_CODE_TAB(this, 'html');
    this.js_editor = new PRDC_JSLAB_PRESENTATION_EDITOR_CODE_TAB(this, 'js');
    this.css_editor = new PRDC_JSLAB_PRESENTATION_EDITOR_CODE_TAB(this, 'css');

    this.html_editor.show();
    this.script_manager = this.createSearchAllScriptManager();
    this.editor_search_all = new PRDC_JSLAB_EDITOR_SEARCH_ALL(this);
    if(this.editor_search_all) {
      this.editor_search_all.layout_offset = 100;
      this.editor_search_all.setPanelHeight(
        this.editor_search_all.percentToPanelHeight(this.editor_search_all.panel_height_percent),
        false
      );
    }

    document.addEventListener("keydown", function(e) {
      if(obj.close_requested) return;
      if(e.ctrlKey && e.key.toLowerCase() === "s" && !e.shiftKey) {
        obj.saveCode().catch(function(err) {
          console.error(err);
        });
      } else if(e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "f") {
        var selected_text = '';
        if(obj.active_tab &&
            obj.active_tab.tab_obj &&
            obj.active_tab.tab_obj.code_editor) {
          selected_text = obj.active_tab.tab_obj.code_editor.getSelection();
        }
        if(obj.editor_search_all) {
          obj.editor_search_all.open(selected_text);
        }
        e.stopPropagation();
        e.preventDefault();
      }
    });

    this.webview.addEventListener('ipc-message', function(e) {
      if(obj.thumbnail_view_closed) return;
      if(e.args[0].ready !== undefined) {
        obj.updateSlidesCount(e.args[0].ready);
        if(typeof obj.pending_slide_after_reload == 'number') {
          var target_slide = Math.max(0, Math.min(obj.pending_slide_after_reload,
            Math.max(0, obj.total_slides - 1)));
          obj.pending_slide_after_reload = undefined;
          obj.current_slide = target_slide;
          document.getElementById('set-slide').value = target_slide + 1;
          obj.setActiveThumbnail(target_slide);
          obj.updateSlideNotes(target_slide);
          obj.webview.send('data', { show: target_slide });
        }
      } else if(e.args[0].slide !== undefined) {
        obj.current_slide = e.args[0].slide;
        document.getElementById('set-slide').value = obj.current_slide + 1;
        obj.setActiveThumbnail(obj.current_slide);
        obj.updateSlideNotes(obj.current_slide);
      }
    });
    $("#tab-save").click(function() {
      obj.saveCode().catch(function(err) {
        console.error(err);
      });
    });
    $("#search-dialog-menu").click(function() {
      obj.active_tab.tab_obj.openSearchDialog();
      obj.editor_more_popup.close();
    });
    $("#search-all-menu").click(function() {
      var selected_text = '';
      if(obj.active_tab &&
          obj.active_tab.tab_obj &&
          obj.active_tab.tab_obj.code_editor) {
        selected_text = obj.active_tab.tab_obj.code_editor.getSelection();
      }
      if(obj.editor_search_all) {
        obj.editor_search_all.open(selected_text);
      }
      obj.editor_more_popup.close();
    });
    $("#fold-slides").click(function() {
      obj.html_editor.show();
      obj.html_editor.foldSlides();
      obj.editor_more_popup.close();
    });
    $("#unfold-slides").click(function() {
      obj.html_editor.show();
      obj.html_editor.unfoldSlides();
      obj.editor_more_popup.close();
    });

    $("#first-slide").click(function() {
      obj.webview.send('data', { show: 0 });
    });
    $("#prev-slide").click(function() {
      obj.webview.send('data', { show: obj.current_slide - 1 });
    });
    $("#next-slide").click(function() {
      obj.webview.send('data', { show: obj.current_slide + 1 });
    });
    $("#last-slide").click(function() {
      obj.webview.send('data', { show: obj.total_slides - 1 });
    });
    $("#set-slide").on("change", function() {
      obj.webview.send('data', { show: $(this).val() - 1 });
    });
    this.slide_thumbnails.addEventListener('click', function(e) {
      var item = e.target.closest('.slide-thumb');
      if(!item) {
        return;
      }
      obj.webview.send('data', { show: Number(item.dataset.index) });
    });
    this.slide_thumbnails.addEventListener('contextmenu', function(e) {
      var item = e.target.closest('.slide-thumb');
      if(!item) {
        return;
      }
      e.preventDefault();
      ipcRenderer.send('MainProcess', 'show-presentation-editor-slide-context-menu', {
        index: Number(item.dataset.index),
        x: Math.round(e.clientX),
        y: Math.round(e.clientY)
      });
    });
    this.slide_thumbnails.addEventListener('dragstart', function(e) {
      var item = e.target.closest('.slide-thumb');
      if(!item) {
        return;
      }
      obj.drag_slide_index = Number(item.dataset.index);
      item.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(obj.drag_slide_index));
    });
    this.slide_thumbnails.addEventListener('dragover', function(e) {
      if(typeof obj.drag_slide_index != 'number') {
        return;
      }
      e.preventDefault();
      var drop_data = obj.getThumbnailDropData(e.clientY);
      if(!drop_data) {
        obj.clearThumbnailDropState();
        return;
      }
      obj.setThumbnailDropState(drop_data);
    });
    this.slide_thumbnails.addEventListener('drop', function(e) {
      if(typeof obj.drag_slide_index != 'number') {
        return;
      }
      e.preventDefault();
      var item = e.target.closest('.slide-thumb');
      var has_drop_target = typeof obj.drop_slide_index == 'number';
      var target_index = has_drop_target ?
        obj.drop_slide_index :
        item ? Number(item.dataset.index) : obj.total_slides - 1;
      var place_after = has_drop_target ? obj.drop_slide_after : true;
      obj.moveSlide(obj.drag_slide_index, target_index, place_after);
      obj.clearThumbnailDropState();
    });
    this.slide_thumbnails.addEventListener('dragend', function() {
      obj.clearThumbnailDropState();
    });
    this.slide_thumbnails.addEventListener('scroll', function() {
      obj.scheduleThumbnailRender();
    });

    // On IPC message
    ipcRenderer.on("PresentationEditorWindow", function(event, action, data) {
      switch(action) {
        case "request-close":
          obj.requestClose();
          break;
        case "go-to-code":
          obj.html_editor.show();
          obj.html_editor.setSlide(obj.getActionSlideIndex(data));
          break;
        case "go-to-slide":
          obj.webview.send('data', { show: obj.html_editor.getSlide() });
          break;
        case "insert-slide-after":
          obj.insertSlideAfter(obj.getActionSlideIndex(data));
          break;
        case "duplicate-slide":
          obj.duplicateSlide(obj.getActionSlideIndex(data));
          break;
        case "delete-slide":
          obj.deleteSlide(obj.getActionSlideIndex(data));
          break;
      }
    });
  }

  /**
   * Initializes hidden webviews used for parallel thumbnail capture.
   * @returns {void}
   */
  initThumbnailWorkers() {
    this.thumb_workers = [{
      id: 0,
      view: this.thumbview,
      ready: false,
      current_slide: undefined
    }];
    this.thumbview.classList.add('thumbnail-preview-worker');
    for(var i = 1; i < this.thumb_worker_count; i++) {
      var view = this.platform.createPresentationView('thumbnail-preview-' + i);
      view.className = 'thumbnail-preview-worker';
      this.thumbnail_preview_host.appendChild(view);
      this.thumb_workers.push({
        id: i,
        view: view,
        ready: false,
        current_slide: undefined
      });
    }
    this.thumb_workers.forEach((worker) => this.bindThumbnailWorker(worker));
  }

  /**
   * Binds runtime events for a hidden thumbnail worker.
   * @param {Object} worker
   * @returns {void}
   */
  bindThumbnailWorker(worker) {
    worker.view.addEventListener('ipc-message', (e) => {
      if(this.thumbnail_view_closed || !e.args?.[0]) return;
      if(e.args[0].ready !== undefined) {
        worker.ready = true;
        this.thumb_ready = this.getReadyThumbnailWorkers().length > 0;
        if(this.total_slides != e.args[0].ready) {
          this.updateSlidesCount(e.args[0].ready);
        }
        if(typeof this.pending_thumb_slide_after_reload == 'number') {
          worker.view.send('data', { show: this.pending_thumb_slide_after_reload });
        }
      } else if(e.args[0].slide !== undefined) {
        worker.current_slide = e.args[0].slide;
        this.thumb_ready = this.getReadyThumbnailWorkers().length > 0;
        if(Array.isArray(this.pending_thumb_render_indexes) &&
            this.pending_thumb_render_indexes.length) {
          var indexes = this.pending_thumb_render_indexes;
          this.pending_thumb_render_indexes = undefined;
          this.pending_thumb_slide_after_reload = undefined;
          this.requestThumbnailRender(indexes);
        } else if(this.full_thumb_refresh_on_ready) {
          this.full_thumb_refresh_on_ready = false;
          this.requestAllThumbnailRender();
        } else if(this.thumb_dirty_indexes.size) {
          this.scheduleThumbnailRender();
        }
      }
    });
  }

  /**
   * Returns every hidden thumbnail worker.
   * @returns {Object[]}
   */
  getThumbnailWorkers() {
    return this.thumb_workers;
  }

  /**
   * Returns thumbnail workers whose runtimes are ready.
   * @returns {Object[]}
   */
  getReadyThumbnailWorkers() {
    return this.thumb_workers.filter(function(worker) {
      return worker.ready;
    });
  }

  /**
   * Returns all hidden thumbnail webviews.
   * @returns {Electron.WebviewTag[]}
   */
  getThumbnailViews() {
    return this.thumb_workers.map(function(worker) {
      return worker.view;
    });
  }

  /**
   * Returns whether the editor contains unsaved changes.
   * @returns {Boolean}
   */
  hasUnsavedChanges() {
    return this.isTabChanged(this.html_editor) ||
      this.isTabChanged(this.js_editor) ||
      this.isTabChanged(this.css_editor);
  }

  /**
   * Shows close confirmation dialog.
   * @returns {void}
   */
  showCloseDialog() {
    this.close_requested = true;
    this.close_dialog.show(this.presentation_title.innerText || '');
  }

  /**
   * Hides close confirmation dialog.
   * @returns {void}
   */
  hideCloseDialog() {
    this.close_requested = false;
    this.close_dialog.hide();
  }

  /**
   * Requests presentation editor close.
   * @returns {void}
   */
  requestClose() {
    if(this.hasUnsavedChanges()) {
      this.platform.host.send("MainProcess", "focus-win");
      this.showCloseDialog();
    } else {
      this.confirmCloseWindow();
    }
  }

  /**
   * Completes close request in the main process.
   * @returns {void}
   */
  confirmCloseWindow() {
    const { host: ipcRenderer } = this.platform;
    this.closeThumbnailRenderer();
    this.hideCloseDialog();
    ipcRenderer.send("MainProcess", "close-presentation-editor");
  }

  /**
   * Uses the editor's close dialog to approve relaunch without closing its window.
   * @returns {Promise<boolean>} Whether reloading is approved.
   */
  async confirmReload() {
    if(!this.hasUnsavedChanges()) return true;
    if(this.close_requested) return false;
    this.platform.host.send('MainProcess', 'focus-win');
    const choice = await new Promise(resolve => {
      this.reload_answer = resolve;
      this.showCloseDialog();
    });
    if(choice === 'save') await this.saveCode(this.current_slide);
    return choice !== 'cancel';
  }

  /**
   * Handles close dialog buttons.
   * @param {string} choice Selected dialog action.
   * @returns {Promise<void>}
   */
  async closeDialogButton(choice) {
    if(this.reload_answer) {
      const answer = this.reload_answer;
      this.reload_answer = null;
      this.hideCloseDialog();
      answer(choice);
      return;
    }
    if(choice === 'save') {
      try {
        // Closing will release the preview server, so persist the sources without reloading its views.
        await Promise.all(PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.save(this));
      } catch(err) {
        console.error(err);
        return;
      }
      this.confirmCloseWindow();
    } else if(choice === 'discard') {
      this.confirmCloseWindow();
    } else {
      this.hideCloseDialog();
      this.platform.host.send("MainProcess", "keep-presentation-editor-open");
    }
  }

  /**
   * Sets file path for presentation editor
   * @param {String} file_path - Absolute path to the presentation directory.
   * @param {string} url
   * @returns {void}
   */
  setPath(file_path, url) {
    const { fs, path } = this.platform;
    this.file_path = file_path;
    this.url = url;
    var name = path.basename(file_path);
    ;

    this.exe_file = name;
    this.html_editor.setPath(path.join(file_path, 'index.html'));
    this.js_editor.setPath(path.join(file_path, 'main.js'));
    this.css_editor.setPath(path.join(file_path, 'main.css'));
    this.updateSearchAllScriptPaths();

    document.getElementById('presentation-title').innerText = name;
    this.presentation_config = JSON.parse(fs.readFileSync(path.join(file_path, 'res/internal/config.json')).toString());
    this.slide_thumbnails.style.setProperty('--slide-thumbnail-aspect-ratio',
      this.presentation_config.slide_width + ' / ' + this.presentation_config.slide_height);
    var thumb_height = Math.max(1, Math.round(
      this.presentation_config.slide_height / this.presentation_config.slide_width * 320
    )) + 'px';
    this.getThumbnailViews().forEach(function(view) {
      view.style.width = '320px';
      view.style.height = thumb_height;
    });
    this.resetThumbnails(true);
    this.webview.src = this.addUrlParams(url, ['lazy', 'preload']);
    var thumbnail_url = this.addUrlParams(url, ['lazy']);
    this.getThumbnailViews().forEach(function(view) {
      view.src = thumbnail_url;
    });
    this.updateSlideNotes(this.current_slide);

    // Slide scale
    this.scaleSlide();
  }

  /**
   * Adds query parameters without assuming a URL scheme.
   * @param {String} url
   * @param {String[]} params
   * @returns {String}
   */
  addUrlParams(url, params) {
    url = String(url || '');
    var hash = '';
    var hash_index = url.indexOf('#');
    if(hash_index > -1) {
      hash = url.slice(hash_index);
      url = url.slice(0, hash_index);
    }
    var separator = url.includes('?') ? '&' : '?';
    return url + separator + params.map(function(param) {
      return encodeURIComponent(param);
    }).join('&') + hash;
  }

  /**
   * Saves code and triggers frame update
   * @param {*} [target_slide]
   * @returns {Promise<void>}
   */
  async saveCode(target_slide = this.current_slide) {
    var html_changed = this.isTabChanged(this.html_editor);
    var js_changed = this.isTabChanged(this.js_editor);
    var css_changed = this.isTabChanged(this.css_editor);
    var previous_html_data;
    var html_data;
    var render_indexes = [];
    if(!html_changed && !js_changed && !css_changed) {
      return;
    }

    if(target_slide < 0) {
      target_slide = 0;
    }

    if(html_changed) {
      previous_html_data = this.getSlideSourceData(this.html_editor.code || '');
      html_data = this.getSlideSourceData();
    }
    if(html_changed || js_changed || css_changed) {
      this.cancelThumbnailRenderWork();
    }

    await Promise.all(PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.save(this));

    if(js_changed) {
      this.reloadViews(target_slide);
      return;
    }

    if(html_changed) {
      var data = html_data || this.getSlideSourceData();
      target_slide = Math.max(0, Math.min(target_slide, Math.max(0, data.blocks.length - 1)));
      if(data.blocks.length != this.total_slides) {
        this.updateSlidesCount(data.blocks.length);
        this.cancelThumbnailRenderWork();
        render_indexes = this.getThumbnailRange(0);
        await this.syncAllSlidesToMainView(target_slide, data);
        this.syncAllSlidesToThumbnailViews(target_slide, data)
          .then(() => this.requestThumbnailRender(render_indexes))
          .catch((err) => console.warn('thumbnail sync:', err));
      } else {
        var changed_slide_indexes = this.getChangedSlideIndexes(previous_html_data, data);
        if(changed_slide_indexes.length) {
          render_indexes = changed_slide_indexes;
          await this.syncSlidesToMainView(changed_slide_indexes, target_slide, data);
          this.syncSlidesToThumbnailViews(changed_slide_indexes, target_slide, data)
            .then(() => this.requestThumbnailRender(render_indexes))
            .catch((err) => console.warn('thumbnail sync:', err));
        }
      }
    }
    if(css_changed) {
      await this.applyCssToMainView();
      render_indexes = this.getThumbnailRange(0);
      this.applyCssToThumbnailViews()
        .then(() => this.requestThumbnailRender(render_indexes))
        .catch((err) => console.warn('thumbnail css sync:', err));
    }
    if(html_changed) {
      this.updateSlideNotes(this.current_slide);
    }
    if(render_indexes.length && !html_changed && !css_changed) {
      this.requestThumbnailRender(render_indexes);
    }
  }

  /**
   * Resets thumbnail rendering state.
   * @param {boolean} [clear_list]
   * @returns {void}
   */
  resetThumbnails(clear_list = false) {
    this.thumb_ready = false;
    this.cancelThumbnailRenderWork();
    this.thumb_dirty_indexes = new Set();
    this.full_thumb_refresh_on_ready = true;
    this.pending_thumb_render_indexes = undefined;
    this.pending_thumb_slide_after_reload = undefined;
    this.thumb_workers.forEach(function(worker) {
      worker.ready = false;
      worker.current_slide = undefined;
    });
    if(clear_list) {
      this.slide_thumbnails.innerHTML = '';
    }
  }

  /**
   * Updates slide count UI and thumbnail placeholders.
   * @param {Number} total_slides
   * @returns {void}
   */
  updateSlidesCount(total_slides) {
    this.setSlidesCount(total_slides);
    this.buildThumbnails();
  }

  /**
   * Updates slide count UI without rebuilding thumbnails.
   * @param {Number} total_slides
   * @returns {void}
   */
  setSlidesCount(total_slides) {
    this.total_slides = total_slides;
    document.getElementById('total-slides').innerText = '/ ' + total_slides;
    document.getElementById('set-slide').max = Math.max(total_slides, 1);
  }

  /**
   * Returns whether the supplied tab contains unsaved changes.
   * @param {PRDC_JSLAB_PRESENTATION_EDITOR_CODE_TAB} tab_obj
   * @returns {Boolean}
   */
  isTabChanged(tab_obj) {
    return !!(tab_obj && tab_obj.tab && tab_obj.tab.classList.contains('changed'));
  }

  /**
   * Creates a thumbnail DOM item.
   * @param {Number} index
   * @param {String} data_url
   * @returns {HTMLDivElement}
   */
  createThumbnailItem(index, data_url = '') {
    var item = document.createElement('div');
    item.className = 'slide-thumb';
    if(!data_url) {
      item.classList.add('loading');
    }
    item.draggable = true;
    item.dataset.index = index;
    item.innerHTML = '<div class="slide-thumb-preview"><img alt="" draggable="false"></div>' +
      '<span class="slide-thumb-number">' + (index + 1) + '</span>';
    if(data_url) {
      item.querySelector('img').src = data_url;
    }
    return item;
  }

  /**
   * Builds the thumbnail list.
   * @returns {void}
   */
  buildThumbnails() {
    if(this.slide_thumbnails.childElementCount == this.total_slides) {
      this.renumberThumbnails();
      this.markAllThumbnailsDirty();
      this.scheduleThumbnailRender(true);
      return;
    }
    this.slide_thumbnails.innerHTML = '';
    for(var i = 0; i < this.total_slides; i++) {
      this.slide_thumbnails.appendChild(this.createThumbnailItem(i));
    }
    this.markAllThumbnailsDirty();
    this.setActiveThumbnail(this.current_slide);
    this.scheduleThumbnailRender(true);
  }

  /**
   * Renumbers thumbnail indices and labels.
   * @returns {void}
   */
  renumberThumbnails() {
    this.slide_thumbnails.querySelectorAll('.slide-thumb').forEach(function(item, index) {
      item.dataset.index = index;
      item.querySelector('.slide-thumb-number').innerText = index + 1;
    });
    this.setActiveThumbnail(this.current_slide);
  }

  /**
   * Returns thumbnail DOM item by slide index.
   * @param {Number} index
   * @returns {HTMLDivElement|null}
   */
  getThumbnailItem(index) {
    return this.slide_thumbnails.querySelector('.slide-thumb[data-index="' + index + '"]');
  }

  /**
   * Sets a thumbnail loading state.
   * @param {Number} index
   * @param {Boolean} loading
   * @returns {void}
   */
  setThumbnailLoading(index, loading) {
    var item = this.getThumbnailItem(index);
    if(item) {
      item.classList.toggle('loading', !!loading);
    }
  }

  /**
   * Marks supplied thumbnails as dirty and pending re-render.
   * @param {Number|Number[]} indexes
   * @param {Boolean} clear_image
   * @returns {void}
   */
  markThumbnailDirty(indexes, clear_image = false) {
    indexes = this.normalizeThumbnailIndexes(indexes);
    indexes.forEach((index) => {
      this.thumb_dirty_indexes.add(index);
      var item = this.getThumbnailItem(index);
      if(item) {
        item.classList.add('loading');
        if(clear_image) {
          item.querySelector('img').removeAttribute('src');
        }
      }
    });
  }

  /**
   * Marks every thumbnail as dirty.
   * @param {Boolean} clear_image
   * @returns {void}
   */
  markAllThumbnailsDirty(clear_image = false) {
    this.markThumbnailDirty(this.getThumbnailRange(0), clear_image);
  }

  /**
   * Returns a normalized thumbnail index list.
   * @param {Number|Number[]} indexes
   * @returns {Number[]}
   */
  normalizeThumbnailIndexes(indexes) {
    if(!Array.isArray(indexes)) {
      indexes = [indexes];
    }
    var out = [];
    var seen = new Set();
    indexes.forEach((index) => {
      index = Number(index);
      if(!Number.isFinite(index) || index < 0 || index >= this.total_slides ||
          seen.has(index)) {
        return;
      }
      seen.add(index);
      out.push(index);
    });
    return out;
  }

  /**
   * Returns thumbnail indices from start to the last slide.
   * @param {Number} start_index
   * @returns {Number[]}
   */
  getThumbnailRange(start_index = 0) {
    var indexes = [];
    start_index = Math.max(0, start_index);
    for(var i = start_index; i < this.total_slides; i++) {
      indexes.push(i);
    }
    return indexes;
  }

  /**
   * Returns a compact hash for thumbnail source signatures.
   * @param {String} value
   * @returns {String}
   */
  hashThumbnailSource(value) {
    value = String(value || '');
    var hash = 2166136261;
    for(var i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash += (hash << 1) + (hash << 4) + (hash << 7) +
        (hash << 8) + (hash << 24);
    }
    return String(hash >>> 0);
  }

  /**
   * Returns cache signature for the rendered thumbnail.
   * @param {Number} index
   * @param {Object} data
   * @returns {String}
   */
  getThumbnailSignature(index, data = this.getSlideSourceData()) {
    var block = data.blocks[index] || '';
    return [
      this.presentation_config ? this.presentation_config.slide_width : '',
      this.presentation_config ? this.presentation_config.slide_height : '',
      this.hashThumbnailSource(block),
      this.hashThumbnailSource(this.css_editor.code_editor.getValue()),
      this.hashThumbnailSource(this.js_editor.code_editor.getValue())
    ].join(':');
  }

  /**
   * Stores a thumbnail image in the signature cache.
   * @param {Number} index
   * @param {String} data_url
   * @returns {void}
   */
  cacheThumbnailImage(index, data_url) {
    if(!data_url) {
      return;
    }
    this.thumbnail_cache.set(this.getThumbnailSignature(index), data_url);
    while(this.thumbnail_cache.size > this.thumbnail_cache_limit) {
      var first_key = this.thumbnail_cache.keys().next().value;
      this.thumbnail_cache.delete(first_key);
    }
  }

  /**
   * Applies cached thumbnails and returns indexes still requiring render.
   * @param {Number[]} indexes
   * @returns {Number[]}
   */
  applyCachedThumbnailImages(indexes) {
    var data = this.getSlideSourceData();
    var remaining = [];
    indexes.forEach((index) => {
      var cached = this.thumbnail_cache.get(this.getThumbnailSignature(index, data));
      if(cached) {
        this.setThumbnailImage(index, cached, false);
      } else {
        remaining.push(index);
      }
    });
    return remaining;
  }

  /**
   * Requests full thumbnail rendering.
   * @returns {void}
   */
  requestAllThumbnailRender() {
    this.markAllThumbnailsDirty();
    this.scheduleThumbnailRender(true);
  }

  /**
   * Requests thumbnail rendering for the supplied slide indices.
   * @param {Number|Number[]} indexes
   * @returns {void}
   */
  requestThumbnailRender(indexes) {
    indexes = this.normalizeThumbnailIndexes(indexes);
    if(!indexes.length) {
      return;
    }
    indexes = this.applyCachedThumbnailImages(indexes);
    if(!indexes.length) {
      return;
    }
    this.markThumbnailDirty(indexes);
    if(!this.getReadyThumbnailWorkers().length) {
      this.pending_thumb_render_indexes = indexes;
      return;
    }
    this.pending_thumb_render_indexes = undefined;
    this.scheduleThumbnailRender(true);
  }

  /**
   * Sets active thumbnail styling.
   * @param {Number} index
   * @returns {void}
   */
  setActiveThumbnail(index) {
    var items = this.slide_thumbnails.querySelectorAll('.slide-thumb');
    var active_item;
    items.forEach(function(item) {
      var is_active = Number(item.dataset.index) == index;
      item.classList.toggle('active', is_active);
      if(is_active) {
        active_item = item;
      }
    });
    if(active_item) {
      active_item.scrollIntoView({ block: 'nearest' });
    }
    if(Number.isFinite(index) && index >= 0 && active_item) {
      var img = active_item.querySelector('img');
      var has_image = !!(img && img.getAttribute('src'));
      if(has_image && !this.thumb_dirty_indexes.has(index)) {
        return;
      }
      this.markThumbnailDirty([index]);
      this.scheduleThumbnailRender(true);
    }
  }

  /**
   * Returns thumbnail indices that are currently visible.
   * Includes a small overscan so scrolling does not immediately show blanks.
   * @param {Number} overscan_items
   * @returns {Number[]}
   */
  getVisibleThumbnailIndexes(overscan_items = 1) {
    var indexes = [];
    var view_top = this.slide_thumbnails.scrollTop;
    var view_bottom = view_top + this.slide_thumbnails.clientHeight;
    this.slide_thumbnails.querySelectorAll('.slide-thumb').forEach(function(item) {
      var item_top = item.offsetTop;
      var item_bottom = item_top + item.offsetHeight;
      var overscan = item.offsetHeight * overscan_items;
      if(item_bottom >= view_top - overscan && item_top <= view_bottom + overscan) {
        indexes.push(Number(item.dataset.index));
      }
    });
    return indexes;
  }

  /**
   * Returns dirty thumbnail indices ordered by UI priority.
   * Active slide is first, then currently visible thumbnails, then the rest.
   * @returns {Number[]}
   */
  getThumbnailRenderQueue() {
    var queue = [];
    var seen = new Set();
    var add = (index) => {
      if(!this.thumb_dirty_indexes.has(index) || seen.has(index)) {
        return;
      }
      seen.add(index);
      queue.push(index);
    };

    add(this.current_slide);
    this.getVisibleThumbnailIndexes(1).forEach(add);
    this.slide_thumbnails.querySelectorAll('.slide-thumb').forEach(function(item) {
      add(Number(item.dataset.index));
    });
    return queue;
  }

  /**
   * Schedules throttled thumbnail rendering.
   * @param {Boolean} immediate
   * @returns {void}
   */
  scheduleThumbnailRender(immediate = false) {
    if(this.thumbnail_view_closed) return;
    if(this.thumb_render_timer) {
      clearTimeout(this.thumb_render_timer);
    }
    if(this.thumb_render_in_flight) {
      this.thumb_render_token += 1;
      this.thumb_rerun_requested = true;
    }
    var delay = immediate ? 0 : 120;
    this.thumb_render_timer = setTimeout(() => {
      this.thumb_render_timer = undefined;
      if(this.thumb_render_in_flight) {
        this.thumb_rerun_requested = true;
        return;
      }
      this.thumb_render_task = this.runThumbnailRenderLoop();
    }, delay);
  }

  /**
   * Stops scheduling thumbnail work and lets the host wait for any active webview request.
   * @returns {Promise<void>|undefined} The current thumbnail render's completion.
   */
  closeThumbnailRenderer() {
    this.thumbnail_view_closed = true;
    this.cancelThumbnailRenderWork();
    return this.thumb_render_task;
  }

  /** Releases the guest webviews while their owning renderer is still alive. */
  async closePresentationViews() {
    try {
      await this.closeThumbnailRenderer();
    } finally {
      for(const view of [this.webview, ...this.getThumbnailViews()]) view.remove();
    }
  }

  /**
   * Cancels scheduled or in-flight thumbnail render work.
   * @returns {void}
   */
  cancelThumbnailRenderWork() {
    this.thumb_render_token += 1;
    if(this.thumb_render_timer) {
      clearTimeout(this.thumb_render_timer);
      this.thumb_render_timer = undefined;
    }
    this.thumb_rerun_requested = false;
  }

  /**
   * Runs thumbnail rendering for dirty items in UI-priority order.
   * @returns {Promise<void>}
   */
  async runThumbnailRenderLoop() {
    if(this.thumbnail_view_closed) return;
    if(!this.getReadyThumbnailWorkers().length &&
        !this.thumb_dirty_indexes.has(this.current_slide)) {
      return;
    }
    if(this.thumb_render_in_flight) {
      this.thumb_rerun_requested = true;
      return;
    }
    this.thumb_render_in_flight = true;
    try {
      do {
        this.thumb_rerun_requested = false;
        var indexes = this.getThumbnailRenderQueue();
        if(!indexes.length) {
          break;
        }
        var token = ++this.thumb_render_token;
        await this.renderSlideThumbnails(token, indexes);
      } while(this.thumb_rerun_requested);
    } finally {
      this.thumb_render_in_flight = false;
    }
  }

  /**
   * Renders slide thumbnails from the hidden preview webview.
   * @param {Number} token
   * @param {Number[]} indexes
   * @returns {Promise<void>}
   */
  async renderSlideThumbnails(token, indexes) {
    indexes = this.applyCachedThumbnailImages(indexes);
    if(!indexes.length) {
      return;
    }
    if(indexes.includes(this.current_slide) &&
        await this.captureActiveThumbnailFromMainPreview(this.current_slide, token)) {
      indexes = indexes.filter((index) => index != this.current_slide);
      if(!indexes.length) {
        return;
      }
    }
    var workers = this.getReadyThumbnailWorkers();
    if(token !== this.thumb_render_token) return;
    if(!workers.length) {
      return;
    }
    var next_index = 0;
    await Promise.all(workers.map(async (worker) => {
      while(next_index < indexes.length) {
        if(token != this.thumb_render_token) {
          return;
        }
        var slide_index = indexes[next_index++];
        this.setThumbnailLoading(slide_index, true);
        try {
          var image = await this.captureThumbnailImage(slide_index, token, worker);
          if(token != this.thumb_render_token) {
            return;
          }
          this.setThumbnailImage(slide_index, image.toDataURL());
        } catch(err) {
          if(token != this.thumb_render_token) {
            return;
          }
          console.warn('thumbnail:', err);
          try {
            var fallback_image = await this.captureThumbnailFallback(slide_index,
              token, worker);
            if(token != this.thumb_render_token) {
              return;
            }
            if(fallback_image) {
              this.setThumbnailImage(slide_index, fallback_image.toDataURL());
              continue;
            }
          } catch(fallback_err) {
            if(token != this.thumb_render_token) {
              return;
            }
            console.warn('thumbnail fallback:', fallback_err);
          }
          this.setThumbnailLoading(slide_index, false);
          this.thumb_dirty_indexes.delete(slide_index);
        }
      }
    }));
  }

  /**
   * Captures one thumbnail image with a retry when the first capture is empty
   * or the runtime has not settled on the requested slide yet.
   * @param {Number} index
   * @param {Number} token
   * @param {*} worker
   * @returns {Promise<Electron.NativeImage>}
   */
  async captureThumbnailImage(index, token, worker) {
    var last_image;
    for(var attempt = 0; attempt < 6; attempt++) {
      if(token !== this.thumb_render_token) throw new Error('Thumbnail capture canceled.');
      var prepared = await this.prepareThumbnailCapture(index, worker);
      if(token != this.thumb_render_token) {
        throw new Error('Thumbnail capture canceled.');
      }
      var prepared_index = prepared.current_slide;
      worker.current_slide = prepared_index;
      if(prepared_index != index) {
        await new Promise(resolve => setTimeout(resolve, 40));
        continue;
      }
      if(!prepared.ready) {
        await new Promise(resolve => setTimeout(resolve, 120));
        continue;
      }

      var image = await worker.view.capturePage();
      if(token != this.thumb_render_token) {
        throw new Error('Thumbnail capture canceled.');
      }
      if(typeof image.isEmpty == 'function' && image.isEmpty()) {
        await new Promise(resolve => setTimeout(resolve, 60));
        continue;
      }
      last_image = image;

      await this.waitForThumbnailStability(worker, token);
      if(token !== this.thumb_render_token) throw new Error('Thumbnail capture canceled.');
      var stable_image = await worker.view.capturePage();
      if(token != this.thumb_render_token) {
        throw new Error('Thumbnail capture canceled.');
      }
      if(typeof stable_image.isEmpty == 'function' && stable_image.isEmpty()) {
        await new Promise(resolve => setTimeout(resolve, 60));
        continue;
      }
      last_image = stable_image;
      await this.waitForThumbnailStability(worker, token);
      if(token !== this.thumb_render_token) throw new Error('Thumbnail capture canceled.');
      var final_image = await worker.view.capturePage();
      if(token != this.thumb_render_token) {
        throw new Error('Thumbnail capture canceled.');
      }
      if(typeof final_image.isEmpty == 'function' && final_image.isEmpty()) {
        await new Promise(resolve => setTimeout(resolve, 60));
        continue;
      }
      last_image = final_image;
      if(this.sameThumbnailImage(image, stable_image) &&
          this.sameThumbnailImage(stable_image, final_image)) {
        return final_image;
      }
      await new Promise(resolve => setTimeout(resolve, 120));
    }
    if(last_image) {
      return last_image;
    }
    throw new Error('Thumbnail capture failed.');
  }

  /**
   * Captures the active slide from the visible main preview when possible.
   * @param {Number} index
   * @param {Number} token
   * @returns {Promise<Boolean>}
   */
  async captureActiveThumbnailFromMainPreview(index, token) {
    if(index != this.current_slide || token !== this.thumb_render_token) {
      return false;
    }
    try {
      await this.prepareMainPreviewThumbnailCapture(index);
      if(token != this.thumb_render_token) {
        throw new Error('Thumbnail capture canceled.');
      }
      await this.waitForMainPreviewStability(token);
      if(token != this.thumb_render_token) {
        throw new Error('Thumbnail capture canceled.');
      }
      var image = await this.webview.capturePage();
      if(token !== this.thumb_render_token || index !== this.current_slide) return false;
      if(typeof image.isEmpty == 'function' && image.isEmpty()) {
        return false;
      }
      this.setThumbnailImage(index, image.toDataURL());
      return true;
    } catch(err) {
      if(token == this.thumb_render_token) {
        console.warn('main preview thumbnail:', err);
      }
      return false;
    }
  }

  /**
   * Prepares the currently visible main preview slide for capture.
   * @param {Number} index
   * @returns {Promise<Object>}
   */
  async prepareMainPreviewThumbnailCapture(index) {
    return await this.webview.executeJavaScript(`(async function() {
      if(typeof presentation == 'undefined') {
        return { current_slide: -1, ready: false };
      }
      if(presentation.current_slide != ${index}) {
        return { current_slide: presentation.current_slide, ready: false };
      }
      var withTimeout = function(promise, timeout_ms) {
        return new Promise(function(resolve) {
          var done = false;
          var timer = setTimeout(function() {
            if(done) return;
            done = true;
            resolve(false);
          }, timeout_ms);
          Promise.resolve(promise).then(function(value) {
            if(done) return;
            done = true;
            clearTimeout(timer);
            resolve(value);
          }).catch(function() {
            if(done) return;
            done = true;
            clearTimeout(timer);
            resolve(false);
          });
        });
      };
      var settleFailedAsyncElements = function(slide) {
        if(!slide || typeof slide.querySelectorAll != 'function') return;
        slide.querySelectorAll('img-pdf, plot-json, scene-3d-json').forEach(function(el) {
          if(el._render_promise) return;
          if(!el._finished_loading) {
            el._render_failed = true;
            el._finished_loading = true;
          }
        });
      };
      var slide = presentation.slides && presentation.slides[${index}];
      if(slide && typeof presentation._lazyRender == 'function') {
        await withTimeout(presentation._lazyRender(slide), 1500);
      }
      settleFailedAsyncElements(slide);
      if(slide && typeof presentation._waitForSlideAssets == 'function') {
        await withTimeout(presentation._waitForSlideAssets(slide), 1500);
      }
      await ${this._thumbnailPaintWaitSource()};
      return { current_slide: presentation.current_slide, ready: true };
    })();`);
  }

  /**
   * Captures the thumbnail webview even when readiness checks fail.
   * @param {Number} index
   * @param {Number} token
   * @param {Object} worker
   * @returns {Promise<Electron.NativeImage|undefined>}
   */
  async captureThumbnailFallback(index, token, worker) {
    try {
      var prepared = await this.prepareThumbnailCapture(index, worker);
      if(token === this.thumb_render_token && prepared && typeof prepared.current_slide == 'number') {
        worker.current_slide = prepared.current_slide;
      }
    } catch(err) {}
    if(token != this.thumb_render_token) {
      throw new Error('Thumbnail capture canceled.');
    }
    try {
      await this.waitForThumbnailStability(worker, token);
    } catch(err) {}
    if(token != this.thumb_render_token) {
      throw new Error('Thumbnail capture canceled.');
    }
    var image = await worker.view.capturePage();
    if(token !== this.thumb_render_token) return undefined;
    if(typeof image.isEmpty == 'function' && image.isEmpty()) {
      return undefined;
    }
    return image;
  }

  /**
   * Waits for the hidden thumbnail webview to settle before another capture.
   * @param {*} worker
   * @param {number} token Active thumbnail render identifier.
   * @returns {Promise<void>}
   */
  async waitForThumbnailStability(worker, token) {
    await new Promise(resolve => setTimeout(resolve, 80));
    if(token === this.thumb_render_token) await worker.view.executeJavaScript(this._thumbnailPaintWaitSource());
  }

  /**
   * Waits briefly for the main preview to settle before capture.
   * @param {number} token Active thumbnail render identifier.
   * @returns {Promise<void>}
   */
  async waitForMainPreviewStability(token) {
    await new Promise(resolve => setTimeout(resolve, 80));
    if(token === this.thumb_render_token) await this.webview.executeJavaScript(this._thumbnailPaintWaitSource());
  }

  /**
   * Builds a bounded paint wait for a preview whose frames may be throttled.
   * @returns {string} Promise expression executed within a preview.
   */
  _thumbnailPaintWaitSource() {
    return `new Promise(resolve => {
      let frame;
      const finish = () => {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        resolve();
      };
      const timer = setTimeout(finish, 300);
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(finish); });
    })`;
  }

  /**
   * Returns whether two captured thumbnail bitmaps match exactly.
   * @param {Electron.NativeImage} image_a
   * @param {Electron.NativeImage} image_b
   * @returns {Boolean}
   */
  sameThumbnailImage(image_a, image_b) {
    if(!image_a || !image_b) {
      return false;
    }
    var size_a = image_a.getSize();
    var size_b = image_b.getSize();
    if(size_a.width != size_b.width || size_a.height != size_b.height) {
      return false;
    }
    return image_a.toBitmap().equals(image_b.toBitmap());
  }

  /**
   * Prepares the thumbnail webview for slide capture.
   * Falls back to legacy presentation runtimes that do not expose
   * prepareSlideForCapture().
   * @param {Number} index
   * @param {*} worker
   * @returns {Promise<number>}
   */
  async prepareThumbnailCapture(index, worker) {
    return await worker.view.executeJavaScript(`(async function() {
      if(typeof presentation == 'undefined') {
        throw new Error('Presentation runtime is not ready.');
      }
      window.__JSLAB_PRESENTATION_THUMBNAIL_MODE__ = true;
      if(!window.__JSLAB_PRESENTATION_THUMBNAIL_CONSOLE_PATCHED__) {
        window.__JSLAB_PRESENTATION_THUMBNAIL_CONSOLE_PATCHED__ = true;
        var original_error = console.error.bind(console);
        var original_warn = console.warn.bind(console);
        var suppress = function(args) {
          var label = args && args.length ? String(args[0] || '') : '';
          return label == 'img-pdf:' ||
            label == 'plot-json:' ||
            label == 'scene-3d-json:';
        };
        console.error = function() {
          if(suppress(arguments)) return;
          original_error.apply(console, arguments);
        };
        console.warn = function() {
          if(suppress(arguments)) return;
          original_warn.apply(console, arguments);
        };
      }
      var withTimeout = function(promise, timeout_ms) {
        return new Promise(function(resolve) {
          var done = false;
          var timer = setTimeout(function() {
            if(done) return;
            done = true;
            resolve(false);
          }, timeout_ms);
          Promise.resolve(promise).then(function(value) {
            if(done) return;
            done = true;
            clearTimeout(timer);
            resolve(value);
          }).catch(function() {
            if(done) return;
            done = true;
            clearTimeout(timer);
            resolve(false);
          });
        });
      };
      var settleFailedAsyncElements = function(slide) {
        if(!slide || typeof slide.querySelectorAll != 'function') return;
        slide.querySelectorAll('img-pdf, plot-json, scene-3d-json').forEach(function(el) {
          if(el._render_promise) return;
          if(!el._finished_loading) {
            el._render_failed = true;
            el._finished_loading = true;
          }
        });
      };
      if(typeof presentation.prepareSlideForCapture == 'function') {
        var prepared = await withTimeout(
          presentation.prepareSlideForCapture(${index}, 15000),
          16000
        );
        if(prepared && typeof prepared.current_slide == 'number') {
          return prepared;
        }
      }
      if(typeof presentation.setSlide == 'function') {
        presentation.setSlide(${index});
      } else if(typeof presentation.showSlide == 'function') {
        presentation.showSlide(${index});
      } else {
        throw new Error('Presentation runtime does not support slide capture.');
      }
      if(presentation.slides && presentation.slides[${index}] &&
          typeof presentation._lazyRender == 'function') {
        try {
          await withTimeout(presentation._lazyRender(presentation.slides[${index}]), 1500);
        } catch(err) {}
      }
      if(presentation.slides && presentation.slides[${index}]) {
        settleFailedAsyncElements(presentation.slides[${index}]);
      }
      if(presentation.slides && presentation.slides[${index}] &&
          typeof presentation._waitForSlideAssets == 'function') {
        try {
          await withTimeout(presentation._waitForSlideAssets(presentation.slides[${index}]), 1500);
        } catch(err) {}
      }
      await ${this._thumbnailPaintWaitSource()};
      var ready = true;
      if(presentation.slides && presentation.slides[${index}] &&
          typeof presentation._isSlideReadyForCapture == 'function') {
        ready = presentation._isSlideReadyForCapture(presentation.slides[${index}]);
      }
      return {
        current_slide: presentation.current_slide,
        ready: ready
      };
    })();`);
  }

  /**
   * Stores rendered thumbnail image.
   * @param {Number} index
   * @param {String} data_url
   * @param {boolean} [update_cache]
   * @returns {void}
   */
  setThumbnailImage(index, data_url, update_cache = true) {
    var item = this.getThumbnailItem(index);
    if(!item) {
      return;
    }
    var img = item.querySelector('img');
    if(data_url) {
      img.src = data_url;
    }
    item.classList.remove('loading');
    this.thumb_dirty_indexes.delete(index);
    if(update_cache) {
      this.cacheThumbnailImage(index, data_url);
    }
  }

  /**
   * Inserts a thumbnail placeholder.
   * @param {Number} index
   * @param {String} data_url
   * @returns {void}
   */
  insertThumbnail(index, data_url = '') {
    var item = this.createThumbnailItem(index, data_url);
    var before = this.slide_thumbnails.children[index] || null;
    this.slide_thumbnails.insertBefore(item, before);
    this.renumberThumbnails();
  }

  /**
   * Duplicates a thumbnail item.
   * @param {Number} source_index
   * @param {Number} insert_index
   * @returns {void}
   */
  duplicateThumbnail(source_index, insert_index) {
    var source_item = this.getThumbnailItem(source_index);
    var source_image = '';
    if(source_item) {
      source_image = source_item.querySelector('img').getAttribute('src') || '';
    }
    this.insertThumbnail(insert_index, source_image);
  }

  /**
   * Moves a thumbnail item.
   * @param {Number} from_index
   * @param {Number} to_index
   * @returns {void}
   */
  moveThumbnail(from_index, to_index) {
    var item = this.slide_thumbnails.querySelector('.slide-thumb[data-index="' + from_index + '"]');
    if(!item) {
      return;
    }
    item.remove();
    var before = this.slide_thumbnails.children[to_index] || null;
    this.slide_thumbnails.insertBefore(item, before);
    this.renumberThumbnails();
  }

  /**
   * Removes a thumbnail item.
   * @param {Number} index
   * @returns {void}
   */
  removeThumbnail(index) {
    var item = this.getThumbnailItem(index);
    if(!item) {
      return;
    }
    item.remove();
    this.renumberThumbnails();
  }

  /**
   * Clears drag-and-drop thumbnail state.
   * @returns {void}
   */
  clearThumbnailDropState() {
    this.drag_slide_index = undefined;
    this.drop_slide_index = undefined;
    this.drop_slide_after = false;
    this.slide_thumbnails.classList.remove('drop-active');
    this.slide_thumbnails.style.removeProperty('--slide-thumbnail-drop-y');
    this.slide_thumbnails.querySelectorAll('.slide-thumb').forEach(function(item) {
      item.classList.remove('dragging');
    });
  }

  /**
   * Returns thumbnail drag target data for the current pointer position.
   * @param {Number} client_y
   * @returns {Object|undefined}
   */
  getThumbnailDropData(client_y) {
    var items = Array.from(this.slide_thumbnails.querySelectorAll('.slide-thumb'));
    if(!items.length) {
      return;
    }

    var rect = this.slide_thumbnails.getBoundingClientRect();
    var local_y = client_y - rect.top + this.slide_thumbnails.scrollTop;
    var insert_index = items.length;
    for(var i = 0; i < items.length; i++) {
      var item = items[i];
      if(local_y < item.offsetTop + item.offsetHeight / 2) {
        insert_index = i;
        break;
      }
    }

    var previous_item = insert_index > 0 ? items[insert_index - 1] : undefined;
    var next_item = insert_index < items.length ? items[insert_index] : undefined;
    var indicator_y;
    if(previous_item && next_item) {
      indicator_y = previous_item.offsetTop + previous_item.offsetHeight +
        (next_item.offsetTop - previous_item.offsetTop - previous_item.offsetHeight) / 2;
    } else if(next_item) {
      indicator_y = Math.max(4, next_item.offsetTop / 2);
    } else {
      indicator_y = previous_item.offsetTop + previous_item.offsetHeight +
        Math.max(6, (this.slide_thumbnails.scrollHeight - previous_item.offsetTop -
          previous_item.offsetHeight) / 2);
    }

    if(insert_index <= 0) {
      return { index: 0, after: false, y: indicator_y };
    }
    if(insert_index >= items.length) {
      return { index: items.length - 1, after: true, y: indicator_y };
    }
    return { index: insert_index, after: false, y: indicator_y };
  }

  /**
   * Sets current thumbnail drop target.
   * @param {Object} data
   * @returns {void}
   */
  setThumbnailDropState(data) {
    this.drop_slide_index = data.index;
    this.drop_slide_after = data.after;
    this.slide_thumbnails.style.setProperty('--slide-thumbnail-drop-y',
      Math.round(data.y) + 'px');
    this.slide_thumbnails.classList.add('drop-active');
  }

  /**
   * Returns current slide index for an editor action.
   * @param {Object} data
   * @returns {Number}
   */
  getActionSlideIndex(data) {
    var index;
    if(data && data.source == 'code') {
      index = this.html_editor.getSlide();
    } else if(data && typeof data.index == 'number') {
      index = data.index;
    } else {
      index = this.current_slide;
    }
    if(index < 0 || !Number.isFinite(index)) {
      index = this.current_slide;
    }
    return Math.max(0, Math.min(index, Math.max(0, this.total_slides - 1)));
  }

  /**
   * Collects slide blocks from the HTML editor.
   * @param {String} [source]
   * @returns {Object}
   */
  getSlideSourceData(source) {
    source = arguments.length ?
      String(source) :
      this.html_editor.code_editor.getValue();
    var ranges = PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.collect(source);
    var eol = source.includes('\r\n') ? '\r\n' : '\n';
    var separator = ranges.length > 1 ? source.slice(ranges[0].end, ranges[1].start) : eol + eol;
    if(!separator) {
      separator = eol + eol;
    }
    return {
      source: source,
      prefix: ranges.length ? source.slice(0, ranges[0].start) : source,
      suffix: ranges.length ? source.slice(ranges[ranges.length - 1].end) : '',
      ranges: ranges,
      blocks: ranges.map(function(range) {
        return source.slice(range.start, range.end);
      }),
      separator: separator,
      eol: eol
    };
  }

  /**
   * Returns slide indexes whose source changed between two editor snapshots.
   * @param {Object} previous_data
   * @param {Object} data
   * @returns {Number[]}
   */
  getChangedSlideIndexes(previous_data, data) {
    if(!previous_data || !data ||
        previous_data.blocks.length != data.blocks.length) {
      return [];
    }
    var indexes = [];
    for(var i = 0; i < data.blocks.length; i++) {
      if(previous_data.blocks[i] != data.blocks[i]) {
        indexes.push(i);
      }
    }
    return indexes;
  }

  /**
   * Returns slide HTML joined with the editor separator.
   * @param {Object} data
   * @returns {String}
   */
  getSlidesHtml(data) {
    if(!data.blocks.length) {
      return '';
    }
    return data.blocks.join(data.separator);
  }

  /**
   * Returns speaker notes HTML for a slide block.
   * @param {Number} index
   * @param {Object} data
   * @returns {String}
   */
  getSlideNotesHtml(index = this.current_slide, data = this.getSlideSourceData()) {
    index = Number(index);
    if(!Number.isFinite(index) || index < 0 || index >= data.blocks.length) {
      return '';
    }
    return this.getSlideBlockNotes(data.blocks[index]) ?? '';
  }


  /**
   * Returns speaker notes text for a slide block.
   * @param {Number} index
   * @param {Object} data
   * @returns {String}
   */
  getSlideNotesText(index = this.current_slide, data = this.getSlideSourceData()) {
    return this.decodeSlideNotesHtml(this.getSlideNotesHtml(index, data));
  }

  /**
   * Returns whether a slide block contains a notes element.
   * @param {Number} index
   * @param {Object} data
   * @returns {Boolean}
   */
  hasSlideNotes(index = this.current_slide, data = this.getSlideSourceData()) {
    index = Number(index);
    return Number.isFinite(index) &&
      index >= 0 &&
      index < data.blocks.length &&
      this.getSlideBlockNotes(data.blocks[index]) !== null;
  }


  /**
   * Stores notes text in the HTML editor for a slide.
   * @param {Number} index
   * @param {String} notes_text
   * @returns {Boolean}
   */
  setSlideNotesText(index = this.current_slide, notes_text = '') {
    var data = this.getSlideSourceData();
    index = Number(index);
    if(!Number.isFinite(index) || index < 0 || index >= data.blocks.length) {
      return false;
    }
    var next_block = this.setSlideBlockNotesText(data.blocks[index], notes_text,
      data.eol);
    if(next_block == data.blocks[index]) {
      return false;
    }
    var range = data.ranges[index];
    var code_editor = this.html_editor.code_editor;
    this.updating_slide_notes_from_input = true;
    try {
      code_editor.replaceRange(next_block, code_editor.posFromIndex(range.start),
        code_editor.posFromIndex(range.end));
    } finally {
      this.updating_slide_notes_from_input = false;
    }
    return true;
  }


  /**
   * Updates the editor notes panel for the active slide.
   * @param {Number} index
   * @returns {void}
   */
  updateSlideNotes(index = this.current_slide) {
    if(!this.slide_notes || !this.slide_notes_body) {
      return;
    }
    this.slide_notes_body.dataset.slideIndex = String(index);
    this.slide_notes_body.value = this.getSlideNotesText(index);
    this.slide_notes.classList.remove('empty');
    this.scaleSlide();
  }

  /**
   * Creates a new blank slide block.
   * @param {Object} data
   * @returns {String}
   */
  createSlideBlock(data) {
    return '<slide>' + data.eol + '  <notes></notes>' + data.eol + '</slide>';
  }

  /**
   * Replaces all slides in a view without reloading the page.
   * @param {Electron.WebviewTag} view
   * @param {String} slides_html
   * @param {Number} active_index
   * @returns {Promise<void>}
   */
  async syncAllSlidesToView(view, slides_html, active_index) {
    await view.executeJavaScript('presentation.replaceSlides(' +
      JSON.stringify(slides_html) + ', ' + active_index + ');');
  }

  /**
   * Syncs the full slide list to the main preview webview.
   * @param {Number} active_index
   * @param {Object} data
   * @returns {Promise<void>}
   */
  async syncAllSlidesToMainView(active_index, data = this.getSlideSourceData()) {
    var slides_html = this.getSlidesHtml(data);
    await this.syncAllSlidesToView(this.webview, slides_html, active_index);
  }

  /**
   * Syncs the full slide list to the thumbnail worker webviews.
   * @param {Number} active_index
   * @param {Object} data
   * @returns {Promise<void>}
   */
  async syncAllSlidesToThumbnailViews(active_index, data = this.getSlideSourceData()) {
    var slides_html = this.getSlidesHtml(data);
    await Promise.all(this.getThumbnailViews().map((view) =>
      this.syncAllSlidesToView(view, slides_html, active_index)));
    this.thumb_workers.forEach(function(worker) {
      worker.current_slide = active_index;
    });
  }

  /**
   * Replaces one slide in a view without reloading the page.
   * @param {Electron.WebviewTag} view
   * @param {Number} index
   * @param {String} slide_html
   * @returns {Promise<void>}
   */
  async syncSlideToView(view, index, slide_html) {
    await view.executeJavaScript('presentation.replaceSlide(' +
      index + ', ' + JSON.stringify(slide_html) + ');');
  }

  /**
   * Replaces changed slides in a view without reloading the page.
   * @param {Electron.WebviewTag} view
   * @param {Number[]} indexes
   * @param {Object} data
   * @param {Number} active_index
   * @returns {Promise<void>}
   */
  async syncSlidesToView(view, indexes, data, active_index) {
    var slide_map = {};
    indexes.forEach(function(index) {
      slide_map[index] = data.blocks[index];
    });
    await view.executeJavaScript('(function() {' +
      'var slide_map = ' + JSON.stringify(slide_map) + ';' +
      'Object.keys(slide_map).map(function(key) {' +
      'return Number(key);' +
      '}).sort(function(a, b) {' +
      'return a - b;' +
      '}).forEach(function(index) {' +
      'presentation.replaceSlide(index, slide_map[index]);' +
      '});' +
      'presentation.setSlide(' + JSON.stringify(active_index) + ');' +
      'return presentation.current_slide;' +
      '})();');
  }

  /**
   * Syncs the full slide list to the loaded preview and thumbnail views.
   * @param {Number} active_index
   * @returns {Promise<void>}
   */
  async syncAllSlidesToViews(active_index) {
    var data = this.getSlideSourceData();
    await this.syncAllSlidesToMainView(active_index, data);
    await this.syncAllSlidesToThumbnailViews(active_index, data);
  }

  /**
   * Syncs selected slides to the loaded preview and thumbnail views.
   * @param {Number[]} indexes
   * @param {Number} active_index
   * @param {Object} data
   * @returns {Promise<void>}
   */
  normalizeSyncSlideIndexes(indexes, active_index, data = this.getSlideSourceData()) {
    indexes = this.normalizeSlideIndexes(indexes, data.blocks.length);
    if(!indexes.length) {
      return { indexes: [], active_index: active_index, data: data };
    }
    active_index = Math.max(0, Math.min(active_index, Math.max(0, data.blocks.length - 1)));
    return { indexes: indexes, active_index: active_index, data: data };
  }

  /**
   * Syncs selected slides to the main preview webview.
   * @param {Number[]} indexes
   * @param {Number} active_index
   * @param {Object} data
   * @returns {Promise<void>}
   */
  async syncSlidesToMainView(indexes, active_index, data = this.getSlideSourceData()) {
    var sync = this.normalizeSyncSlideIndexes(indexes, active_index, data);
    if(!sync.indexes.length) {
      return;
    }
    await this.syncSlidesToView(this.webview, sync.indexes, sync.data,
      sync.active_index);
  }

  /**
   * Syncs selected slides to the thumbnail worker webviews.
   * @param {Number[]} indexes
   * @param {Number} active_index
   * @param {Object} data
   * @returns {Promise<void>}
   */
  async syncSlidesToThumbnailViews(indexes, active_index, data = this.getSlideSourceData()) {
    var sync = this.normalizeSyncSlideIndexes(indexes, active_index, data);
    if(!sync.indexes.length) {
      return;
    }
    await Promise.all(this.getThumbnailViews().map((view) =>
      this.syncSlidesToView(view, sync.indexes, sync.data, sync.active_index)));
    this.thumb_workers.forEach(function(worker) {
      worker.current_slide = sync.active_index;
    });
  }

  /**
   * Syncs selected slides to the loaded preview and thumbnail views.
   * @param {Number[]} indexes
   * @param {Number} active_index
   * @param {Object} data
   * @returns {Promise<void>}
   */
  async syncSlidesToViews(indexes, active_index, data = this.getSlideSourceData()) {
    await this.syncSlidesToMainView(indexes, active_index, data);
    await this.syncSlidesToThumbnailViews(indexes, active_index, data);
  }

  /**
   * Syncs the currently edited slide to the loaded preview and thumbnail views.
   * @param {Number} index
   * @returns {Promise<void>}
   */
  async syncCurrentSlideToViews(index) {
    await this.syncSlidesToViews([index], index);
  }

  /**
   * Returns a normalized slide index list.
   * @param {Number|Number[]} indexes
   * @param {Number} slide_count
   * @returns {Number[]}
   */
  normalizeSlideIndexes(indexes, slide_count = this.total_slides) {
    if(!Array.isArray(indexes)) {
      indexes = [indexes];
    }
    var out = [];
    var seen = new Set();
    indexes.forEach((index) => {
      index = Number(index);
      if(!Number.isFinite(index) || index < 0 || index >= slide_count ||
          seen.has(index)) {
        return;
      }
      seen.add(index);
      out.push(index);
    });
    return out;
  }

  /**
   * Applies CSS overrides to a loaded view.
   * @param {Electron.WebviewTag} view
   * @param {String} css_text
   * @returns {Promise<void>}
   */
  async applyCssToView(view, css_text) {
    await view.executeJavaScript(
      'document.getElementById("dynamic-style-rules").textContent = ' +
      JSON.stringify(css_text) + ';'
    );
  }

  /**
   * Applies editor CSS to the main preview webview.
   * @returns {Promise<void>}
   */
  async applyCssToMainView() {
    var css_text = this.css_editor.code_editor.getValue();
    await this.applyCssToView(this.webview, css_text);
  }

  /**
   * Applies editor CSS to thumbnail worker webviews.
   * @returns {Promise<void>}
   */
  async applyCssToThumbnailViews() {
    var css_text = this.css_editor.code_editor.getValue();
    await Promise.all(this.getThumbnailViews().map((view) =>
      this.applyCssToView(view, css_text)));
  }

  /**
   * Applies editor CSS to both loaded views.
   * @returns {Promise<void>}
   */
  async applyCssToViews() {
    await this.applyCssToMainView();
    await this.applyCssToThumbnailViews();
  }

  /**
   * Reloads both views and restores the current slide afterwards.
   * @param {Number} target_slide
   * @returns {void}
   */
  reloadViews(target_slide) {
    var render_indexes = this.getThumbnailRange(0);
    this.pending_slide_after_reload = target_slide;
    this.pending_thumb_slide_after_reload = target_slide;
    this.pending_thumb_render_indexes = render_indexes;
    this.thumb_ready = false;
    this.thumb_render_token += 1;
    this.full_thumb_refresh_on_ready = false;
    this.markThumbnailDirty(render_indexes);
    this.thumb_workers.forEach(function(worker) {
      worker.ready = false;
      worker.current_slide = undefined;
    });
    this.webview.reload();
    this.getThumbnailViews().forEach(function(view) {
      view.reload();
    });
  }

  /**
   * Applies updated slide blocks to the HTML editor.
   * @param {Object} data
   * @param {String[]} blocks
   * @param {Number} active_index
   * @returns {void}
   */
  applySlideBlocks(data, blocks, active_index) {
    var new_source;
    if(blocks.length) {
      new_source = data.prefix + blocks[0];
      for(var i = 1; i < blocks.length; i++) {
        new_source += data.separator + blocks[i];
      }
      new_source += data.suffix;
    } else {
      new_source = data.source;
    }
    this.html_editor.code_editor.setValue(new_source);
    this.current_slide = Math.max(0, Math.min(active_index, blocks.length - 1));
    this.setSlidesCount(blocks.length);
    document.getElementById('set-slide').value = this.current_slide + 1;
    this.setActiveThumbnail(this.current_slide);
    this.html_editor.setSlide(this.current_slide);
    this.updateSlideNotes(this.current_slide);
  }

  /**
   * Inserts a new slide after the supplied index.
   * @param {Number} index
   * @returns {Promise<void>}
   */
  async insertSlideAfter(index) {
    this.cancelThumbnailRenderWork();
    var data = this.getSlideSourceData();
    var insert_index = PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.insert(data.blocks, index, this.createSlideBlock(data));
    this.applySlideBlocks(data, data.blocks, insert_index);
    this.insertThumbnail(insert_index);
    this.markThumbnailDirty([insert_index]);
    this.setActiveThumbnail(this.current_slide);
    await this.syncAllSlidesToViews(this.current_slide);
    this.scheduleThumbnailRender(true);
  }

  /**
   * Duplicates the slide at the supplied index.
   * @param {Number} index
   * @returns {Promise<void>}
   */
  async duplicateSlide(index) {
    this.cancelThumbnailRenderWork();
    var data = this.getSlideSourceData();
    var insert_index = PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.duplicate(data.blocks, index);
    if(insert_index === null) return;
    this.applySlideBlocks(data, data.blocks, insert_index);
    this.duplicateThumbnail(index, insert_index);
    this.markThumbnailDirty([insert_index]);
    this.setActiveThumbnail(this.current_slide);
    await this.syncAllSlidesToViews(this.current_slide);
    this.scheduleThumbnailRender(true);
  }

  /**
   * Deletes the slide at the supplied index.
   * @param {Number} index
   * @returns {Promise<void>}
   */
  async deleteSlide(index) {
    this.cancelThumbnailRenderWork();
    var data = this.getSlideSourceData();
    var last = data.blocks.length === 1;
    if(!PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.remove(data.blocks, index, () => this.createSlideBlock(data))) return;

    if(last) {
      this.applySlideBlocks(data, data.blocks, 0);
      this.markThumbnailDirty([0], true);
      await this.syncAllSlidesToViews(0);
      this.scheduleThumbnailRender(true);
      return;
    }

    var active_index = Math.max(0, Math.min(index, data.blocks.length - 1));
    this.applySlideBlocks(data, data.blocks, active_index);
    this.removeThumbnail(index);
    this.setActiveThumbnail(this.current_slide);
    await this.syncAllSlidesToViews(this.current_slide);
  }

  /**
   * Moves a slide to a new position.
   * @param {Number} from_index
   * @param {Number} target_index
   * @param {Boolean} place_after
   * @returns {Promise<void>}
   */
  async moveSlide(from_index, target_index, place_after) {
    this.cancelThumbnailRenderWork();
    var data = this.getSlideSourceData();
    if(from_index < 0 || from_index >= data.blocks.length ||
        target_index < 0 || target_index >= data.blocks.length) {
      return;
    }
    var insert_index = target_index + (place_after ? 1 : 0);
    if(insert_index > from_index) {
      insert_index -= 1;
    }
    if(!PRDC_JSLAB_PRESENTATION_EDITOR_SLIDES.move(data.blocks, from_index, insert_index)) return;
    this.applySlideBlocks(data, data.blocks, insert_index);
    this.moveThumbnail(from_index, insert_index);
    this.setActiveThumbnail(this.current_slide);
    await this.syncAllSlidesToViews(this.current_slide);
  }

  /**
   * Scale slide
   * @returns {void}
   */
  scaleSlide() {
    if(!this.presentation_config || !this.preview_stage) {
      return;
    }
    const width = this.preview_stage.clientWidth - 20;
    const height = this.preview_stage.clientHeight - 20;
    if(width <= 0 || height <= 0) {
      return;
    }
    const scale = Math.min(width / this.presentation_config.slide_width,
      height / this.presentation_config.slide_height);
    this.webview_wrap.style.width = `${this.presentation_config.slide_width * scale}px`;
    this.webview_wrap.style.height = `${this.presentation_config.slide_height * scale}px`;
    if(this.slide_notes) {
      this.slide_notes.style.width = this.webview_wrap.style.width;
    }
  }

  /**
   * Creates adapter expected by editor search-all module.
   * @returns {object}
   */
  createSearchAllScriptManager() {
    var obj = this;
    var manager = {
      scripts: [],
      active_tab: this.active_tab,
      getScriptByTab: function(tab) {
        var i = this.scripts.findIndex(function(script) {
          return script.tab == tab;
        });
        if(i > -1) {
          return [this.scripts[i], i];
        }
        return [undefined, -1];
      },
      getScriptByPath: function(script_path) {
        var i = this.scripts.findIndex(function(script) {
          return script.path == script_path;
        });
        if(i > -1) {
          return [this.scripts[i], i];
        }
        return [undefined, -1];
      }
    };

    function makeScript(tab_obj, name) {
      return {
        tab: tab_obj.tab,
        path: '',
        name: name,
        code_editor: tab_obj.code_editor,
        activate: function() {
          tab_obj.show();
        }
      };
    }

    manager.scripts = [
      makeScript(this.html_editor, 'index.html'),
      makeScript(this.js_editor, 'main.js'),
      makeScript(this.css_editor, 'main.css')
    ];

    manager.active_tab = obj.active_tab;
    return manager;
  }

  /**
   * Updates search-all script paths after files are opened.
   * @returns {void}
   */
  updateSearchAllScriptPaths() {
    if(!this.script_manager || !this.script_manager.scripts) {
      return;
    }
    if(this.script_manager.scripts[0]) {
      this.script_manager.scripts[0].path = this.html_editor.file_path || '';
    }
    if(this.script_manager.scripts[1]) {
      this.script_manager.scripts[1].path = this.js_editor.file_path || '';
    }
    if(this.script_manager.scripts[2]) {
      this.script_manager.scripts[2].path = this.css_editor.file_path || '';
    }
  }
}

exports.PRDC_JSLAB_PRESENTATION_EDITOR = PRDC_JSLAB_PRESENTATION_EDITOR;
exports.PRDC_JSLAB_PRESENTATION_EDITOR_CODE_TAB = PRDC_JSLAB_PRESENTATION_EDITOR_CODE_TAB;
