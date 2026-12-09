/**
 * @file JSLAB editor module
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_DOM } = require('../other-shared/dom');
const { PRDC_JSLAB_EDITOR_LIVE_SCRIPT_EXPORT } = require('./live-script-export');


/**
 * Class for JSLAB editor.
 */
class PRDC_JSLAB_EDITOR {

  /**
   * Initializes the editor, setting up event listeners for UI interactions and window controls.
   * @param {object} win The window object representing the owning window controller.
   */
  constructor(win) {
    const { clipboard, host } = win.platform;
    var obj = this;
    this.win = win;

    this.fullscreen = false;
    this.context_menu = document.getElementById('editor-context-menu');
    this.context_menu_run_line = document.getElementById('editor-context-run-line');
    this.context_menu_run_section = document.getElementById('editor-context-run-section');
    this.context_menu_toggle_comment = document.getElementById('editor-context-toggle-comment');
    this.context_menu_undo = document.getElementById('editor-context-undo');
    this.context_menu_redo = document.getElementById('editor-context-redo');
    this.context_menu_cut = document.getElementById('editor-context-cut');
    this.context_menu_copy = document.getElementById('editor-context-copy');
    this.context_menu_paste = document.getElementById('editor-context-paste');
    this.context_menu_select_all = document.getElementById('editor-context-select-all');

    // On menu click
    $("#save-menu").click(function() {
      obj.win.script_manager.saveScript();
    });
    const saveAs = () => {
      const script = getActiveScript();
      if(script?.live && win.platform.supportsSaveFormatSelection?.() === false) {
        win.editor_save_as_popup.open(document.getElementById('save-as-menu'));
      } else {
        return script?.saveAs();
      }
    };
    $("#save-as-menu").click(saveAs);
    $('#editor-save-as-popup button').click(function() {
      win.editor_save_as_popup.close();
      return getActiveScript()?.saveAs(this.dataset.format);
    });
    $("#open-menu").click(function() {
      obj.win.script_manager.openScriptFile();
    });

    $("#run-menu").click(function() {
      if(!obj.win.debugger_toolbar?.handleRun()) {
        obj.win.script_manager.runScript();
      }
    });
    $("#new-tab").click(function() {
      obj.win.script_manager.createScript();
    });
    $("#new-regular-script").click(function() {
      obj.win.editor_new_popup.close();
      obj.win.script_manager.createScript();
    });
    $("#new-live-script-menu").click(function() {
      obj.win.editor_new_popup.close();
      obj.win.script_manager.createLiveScript();
    });
    $('#new-script, #new-regular-script, #new-live-script-menu').on('keydown', function(event) {
      if(event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.click();
      }
    });
    $("#search-dialog-menu").click(function() {
      obj.win.script_manager.openSearchDialog();
      obj.win.editor_more_popup.close();
    });
    $("#search-all-menu").click(function() {
      obj.win.editor_search_all.open();
      obj.win.editor_more_popup.close();
    });
    $("#symbol-input-menu").click(function() {
      obj.win.editor_more_popup.close();
    });
    $("#compile-dialog-menu").click(function() {
      obj.win.script_manager.compileArduino();
      obj.win.editor_more_popup.close();
    });
    $("#upload-dialog-menu").click(function() {
      obj.win.script_manager.uploadArduino();
      obj.win.editor_more_popup.close();
    });

    function getActiveScript() {
      return obj.win.script_manager.getScriptByTab(obj.win.script_manager.active_tab)[0];
    }

    function getActiveCodeEditor() {
      return getActiveScript()?.code_editor;
    }

    function bindContextAction(element, action) {
      if(!element) {
        return;
      }
      element.addEventListener('click', function(e) {
        e.preventDefault();
        e.stopPropagation();
        Promise.resolve(action()).catch(function(error) {
          obj.errorInternal(error.stack || String(error));
        });
        obj.hideContextMenu();
      });
    }

    bindContextAction(this.context_menu_run_line, function() {
      obj.win.script_manager.runCurrentLine();
    });

    bindContextAction(this.context_menu_run_section, function() {
      obj.win.script_manager.runCurrentSection();
    });

    bindContextAction(document.getElementById('new-live-script'), () => obj.win.script_manager.createLiveScript());
    bindContextAction(document.getElementById('live-run-selection'), () => getActiveScript()?.runSelection());
    bindContextAction(document.getElementById('live-add-section'), () => {
      const script = getActiveScript();
      if(!script?.live) return;
      const cm = script.code_editor;
      const line = cm.getCursor().line;
      cm.replaceRange('/// \n', CodeMirror.Pos(line, 0));
      cm.setCursor(line, 4);
      cm.focus();
    });
    for(const format of ['pdf', 'html', 'tex']) {
      bindContextAction(document.getElementById('live-export-' + format), () => {
        const live = getActiveScript()?.live;
        if(live) return PRDC_JSLAB_EDITOR_LIVE_SCRIPT_EXPORT.save(live, format);
      });
    }

    bindContextAction(this.context_menu_toggle_comment, function() {
      obj.win.script_manager.toggleComment();
    });

    bindContextAction(this.context_menu_undo, function() {
      var cm = getActiveCodeEditor();
      if(cm) {
        cm.execCommand('undo');
      }
    });

    bindContextAction(this.context_menu_redo, function() {
      var cm = getActiveCodeEditor();
      if(cm) {
        cm.execCommand('redo');
      }
    });

    bindContextAction(this.context_menu_cut, async function() {
      var cm = getActiveCodeEditor();
      if(!cm) {
        return;
      }
      cm.focus();
      var selection = cm.getSelection();
      if(selection && selection.length) {
        await clipboard.writeText(selection);
        cm.replaceSelection('', 'start', '+delete');
      }
    });

    bindContextAction(this.context_menu_copy, async function() {
      var cm = getActiveCodeEditor();
      if(!cm) {
        return;
      }
      var selection = cm.getSelection();
      if(selection && selection.length) {
        await clipboard.writeText(selection);
      }
    });

    bindContextAction(this.context_menu_paste, async function() {
      var cm = getActiveCodeEditor();
      if(!cm) {
        return;
      }
      var text = await clipboard.readText();
      if(typeof text === 'string' && text.length) {
        cm.focus();
        cm.replaceSelection(text, 'end', '+input');
      }
    });

    bindContextAction(this.context_menu_select_all, function() {
      var cm = getActiveCodeEditor();
      if(cm) {
        cm.execCommand('selectAll');
      }
    });

    document.addEventListener('click', event => PRDC_JSLAB_DOM.dismissContextMenu(obj, event));

    document.addEventListener('scroll', function() {
      obj.hideContextMenu();
    }, true);

    // Keydown actions
    document.addEventListener("keydown", function(e) {
      if(e.key == 'F11' && obj.win.debugger_toolbar?.state.state !== 'paused') {
        obj.toggleFullscreen();
      }
      if(e.key == 'F12') {
        host.send('MainProcess', 'show-dev-tools');
      } else if(e.ctrlKey && e.key.toLowerCase() === "n") {
        if(e.shiftKey) obj.win.script_manager.createLiveScript();
        else obj.win.script_manager.createScript();
      } else if(e.ctrlKey && e.key === "F4") {
        obj.win.script_manager.removeScriptByTab(obj.win.script_manager.active_tab);
      } else if(e.key === 'Escape') {
        obj.win.editor_new_popup.close();
        obj.win.editor_save_as_popup.close();
        obj.hideContextMenu();
      } else if(e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "f") {
        var selected_text = '';
        var [script] = obj.win.script_manager.getScriptByTab(obj.win.script_manager.active_tab);
        if(script && script.code_editor) {
          selected_text = script.code_editor.getSelection();
        }
        obj.win.editor_search_all.open(selected_text);
        e.stopPropagation();
        e.preventDefault();
      } else if((e.ctrlKey && e.key === "Enter") || (e.shiftKey && e.key === "F5")) {
        obj.win.script_manager.runCurrentSection();
        e.stopPropagation();
        e.preventDefault();
      } else if(e.key === "F5") {
        if(!obj.win.debugger_toolbar?.handleRun()) {
          obj.win.script_manager.runScript();
        }
      } else if(e.ctrlKey && e.key.toLowerCase() === "o") {
        obj.win.script_manager.openScriptFile();
      } else if(e.ctrlKey && e.key.toLowerCase() === "s" && !e.shiftKey) {
        obj.win.script_manager.saveScript();
      } else if(e.ctrlKey && e.key.toLowerCase() === "s" && e.shiftKey) {
        e.preventDefault();
        saveAs();
      }
    });

    this.win.platform.bindWindowControls(this);

    window.dispatchEvent(new Event('resize'));
  }

  /**
   * Opens editor context menu at cursor position.
   * @param {number} left Cursor X in viewport.
   * @param {number} top Cursor Y in viewport.
   * @returns {void}
   */
  openContextMenu(left, top) {
    if(this.context_menu) {
      PRDC_JSLAB_DOM.openContextMenu(this.context_menu, left, top);
    }
  }

  /**
   * Hides editor context menu.
   * @returns {void}
   */
  hideContextMenu() {
    if(this.context_menu) {
      this.context_menu.style.display = 'none';
    }
  }

  /**
   * Toggles the fullscreen state of the editor window, or sets it explicitly if a parameter is provided.
   * @param {boolean} [fullscreen] Optional. If specified, sets the fullscreen state to the provided value. If omitted, toggles the current state.
   * @returns {void}
   */
  toggleFullscreen(fullscreen) {
    const { host } = this.win.platform;
    if(fullscreen == null) {
      fullscreen = !this.fullscreen;
    }
    if(fullscreen) {
      host.send('MainProcess', 'set-fullscreen', true);
    } else {
      host.send('MainProcess', 'set-fullscreen', false);
    }
    this.fullscreen = fullscreen;
  }

  /**
   * Displays a message to the user through the application's main window. Can optionally request to focus the window.
   * @param {string} msg The message to display.
   * @param {boolean} [focus=true] Optional. Whether to focus the application window when displaying the message. Defaults to true.
   * @returns {void}
   */
  disp(msg, focus = true) {
    const { host } = this.win.platform;
    host.send("MainWindow", "editor-disp", [msg, focus]);
  }

  /**
   * Displays an internal message within the application's main window. Can optionally request to focus the window.
   * @param {string} msg - The internal message to display.
   * @param {boolean} [focus=true] - Optional. Whether to focus the application window when displaying the message. Defaults to true.
   * @returns {void}
   */
  dispInternal(msg, focus = true) {
    const { host } = this.win.platform;
    host.send("MainWindow", "disp-internal", [msg, focus]);
  }

  /**
   * Displays an error message through the application's main window. Typically used for internal errors.
   * @param {string} msg The error message to display.
   * @returns {void}
   */
  errorInternal(msg) {
    const { host } = this.win.platform;
    host.send("MainWindow", "internal-error", msg);
  }
}

exports.PRDC_JSLAB_EDITOR = PRDC_JSLAB_EDITOR;
