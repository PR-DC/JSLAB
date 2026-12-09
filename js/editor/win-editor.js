/**
 * @file JSLAB Editor
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_DEBUGGER_DISPATCHER } = require("../other-shared/debugger-dispatcher");

const { PRDC_PANEL } = require('../../lib/PRDC_PANEL/PRDC_PANEL');

const { PRDC_JSLAB_ASSISTANT } = require('../windows/assistant');
const { isInternalDebugFrame } = require('../other-shared/debugger-frames');

// Modules
// --------------------


const { PRDC_JSLAB_EDITOR_DEBUGGER_PANE } = require("./debugger-pane");
const { PRDC_JSLAB_EDITOR_DEBUGGER_TOOLBAR } = require("./debugger-toolbar");
const { PRDC_JSLAB_EDITOR } = require('./editor');
const { PRDC_JSLAB_EDITOR_SCRIPT_MANAGER } = require('./script-manager');
const { PRDC_JSLAB_EDITOR_SYMBOL_INPUT } = require('./symbol-input');
const { PRDC_JSLAB_EDITOR_SEARCH_ALL } = require('./search-all');
const { PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE } = require('./arduino-language');

const { PRDC_POPUP } = require('./../../lib/PRDC_POPUP/PRDC_POPUP');


/**
 * Class for JSLAB editor win.
 */
class PRDC_JSLAB_WIN_EDITOR {

  /**
   * Create editor win.
   * @param {*} platform
   */
  constructor(platform) {
    this.platform = platform;
    const { host, webUtils, fs } = this.platform;
    var obj = this;

    // Classes
    if(platform.arduino_language) {
      this.arduino_language = new PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE(platform);
      window.addEventListener('unload', () => this.arduino_language.unload(), { once: true });
    }
    this.editor = new PRDC_JSLAB_EDITOR(this);
    this.script_manager = new PRDC_JSLAB_EDITOR_SCRIPT_MANAGER(this);
    const debugger_host = {
      platform: platform.kind,
      closeMenu: () => this.editor_more_popup?.close(),
      currentString: id => language.currentString(id),
      open: () => this.debugger_pane.toggle(), error: message => this.editor.errorInternal(message),
      request: (method, args) => PRDC_JSLAB_DEBUGGER_DISPATCHER.invoke(host, method, args),
      createPanel: (container, cells, refresh) => new PRDC_PANEL('editor-debugger', 'horizontal', container, cells, [70, 30], refresh, this.platform.panel_store),
      refresh: () => {
        const [script] = this.script_manager.getScriptByTab(this.script_manager.active_tab);
        script?.code_editor.refresh();
      },
    };
    this.debugger_toolbar = new PRDC_JSLAB_EDITOR_DEBUGGER_TOOLBAR(document, debugger_host);
    this.debugger_pane = new PRDC_JSLAB_EDITOR_DEBUGGER_PANE(document, debugger_host);
    host.invoke('JSLAB_DEBUGGER_VIEW_STATE').then(state => {
      if(state?.state) {
        this.debugger_toolbar.update(state);
        this.debugger_pane.update(state);
      }
    }).catch(error => this.editor.errorInternal(error.message));
    this.editor_symbol_input = new PRDC_JSLAB_EDITOR_SYMBOL_INPUT(this);
    this.editor_search_all = new PRDC_JSLAB_EDITOR_SEARCH_ALL(this);
    this.editor_new_popup = new PRDC_POPUP(document.getElementById('new-script'),
      document.getElementById('editor-new-popup'), (trigger, event) => {
        if(trigger.getAttribute('aria-expanded') === 'true') {
          this.editor_new_popup.close();
          return;
        }
        const bounds = trigger.getBoundingClientRect();
        this.editor_new_popup.dom.style.left = bounds.left + 'px';
        this.editor_new_popup.dom.style.top = bounds.bottom + 'px';
        trigger.setAttribute('aria-expanded', 'true');
        if(event.detail === 0) document.getElementById('new-regular-script').focus();
      }, trigger => trigger.setAttribute('aria-expanded', 'false'));
    this.editor_save_as_popup = new PRDC_POPUP([], document.getElementById('editor-save-as-popup'), trigger => {
      const bounds = trigger.getBoundingClientRect();
      const popup = this.editor_save_as_popup.dom;
      popup.style.left = Math.min(bounds.left, window.innerWidth - popup.offsetWidth) + 'px';
      popup.style.top = bounds.bottom + 'px';
      popup.querySelector('button').focus();
    });
    this.editor_more_popup = new PRDC_POPUP(document.getElementById('editor-more-icon'),
      document.getElementById('editor-more-popup'),
      function() {
        if(obj.editor_symbol_popup) {
          obj.editor_symbol_popup.close();
        }
      });
    this.editor_symbol_popup = new PRDC_POPUP(document.getElementById('symbol-input-menu'),
      document.getElementById('editor-symbol-popup'));

    // Prevent redirects
    this.platform.preventRedirect();

    // Events
    // --------------------
    // Interrupt execution when Ctrl+C has no selected text to copy.
    document.addEventListener("keydown", function(e) {
      if(e.ctrlKey && e.key.toLowerCase() == 'c') {
        if(obj.getSelectionText() == "") {
          // No selected text
          obj.editor.dispInternal(language.string(89));
          host.send('SandboxWindow', 'interrupt-execution', true);
          e.stopPropagation();
          e.preventDefault();
        }
      }
    });

    // Error handle
    // --------------------
    window.addEventListener("unhandledrejection", function(e) {
      obj.editor.errorInternal(e.reason.stack);
      e.preventDefault();
    });

    window.addEventListener("error", function(e) {
      obj.editor.errorInternal(e.error.stack);
      e.preventDefault();
    });

    // On IPC message
    host.on("EditorWindow", function(event, action, data) {
      switch(action) {
        case 'debugger-state':
          obj.debugger_state = data;
          obj.debugger_toolbar.update(data);
          obj.debugger_pane.update(data);
          for(const script of obj.script_manager.scripts) {
            script.debugger?.update(data);
          }
          break;
        case 'debugger-view-state':
          obj.debugger_pane.update(data);
          for(const script of obj.script_manager.scripts) {
            script.debugger?.update(data, data.frames?.[data.frame_index]);
          }
          break;
        case 'open-debugger':
          obj.debugger_pane.update(data); obj.debugger_pane.show();
          break;
        case 'debug-location':
          if(data && !isInternalDebugFrame(data) && fs.existsSync(data.path)) {
            obj.script_manager.openScript([data.path, data.line, data.column || 1]);
            for(const script of obj.script_manager.scripts) {
              script.debugger?.update(obj.debugger_state || { state: 'paused' }, data);
            }
          }
          break;
        case "open-script":
          // On open script
          obj.script_manager.openScript(data);
          break;
        case "close-all":
          // On close all
          obj.script_manager.closeAllScripts();
          break;
        case "set-language":
          language.set(data);
          obj.debugger_pane.view.update(obj.debugger_pane.view.state);
          for(const script of obj.script_manager.scripts) {
            script.live?.updateLanguage();
            if(script.debugger) {
              script.debugger.update(script.debugger.state, script.debugger.selected_frame);
            }
          }
          if(obj.editor_symbol_input) {
            obj.editor_symbol_input.render();
          }
          if(obj.editor_search_all) {
            obj.editor_search_all.refreshLanguage();
          }
          break;
        case "toggle-comment":
          obj.script_manager.toggleComment();
          break;
      }
    });

    // On file drop
    document.addEventListener("drop", function(e) {
      e.stopPropagation();
      e.preventDefault();
      for(const f of e.dataTransfer && e.dataTransfer.files || []) {
        obj.script_manager.openScript([webUtils.getPathForFile(f)]);
      }
    }, false);
    document.addEventListener('dragover', function(e) {
      e.preventDefault();
    });
  }

  /**
   * Retrieves selected text within the application, if any.
   * @return {string} The currently selected text.
   */
  getSelectionText() {
    const script = this.script_manager.getScriptByTab(this.script_manager.active_tab)[0];
    const selection = script?.code_editor?.getSelection();
    if(selection) {
      return selection;
    }
    var text = "";
    if(window.getSelection) {
      text = window.getSelection().toString();
    } else if(document.selection && document.selection.type != "Control") {
      text = document.selection.createRange().text;
    }
    return text;
  }

  /**
   * Method used to execute code when gui is ready.
   * @returns {void}
   */
  onReady() {
    const { host } = this.platform;
    // Fade in window
    host.send('MainProcess', 'fade-in-win');
  }

  /**
   * Show editor
   * @returns {void}
   */
  showEditor() {
    const { host } = this.platform;
    host.send("MainProcess", "show-editor");
  }

  /**
 * Returns this controller's bounded context for Assistant tools.
 * @returns {*}
 */
  getAssistantContext() {
    return PRDC_JSLAB_ASSISTANT.editorContext(this);
  }

  /**
 * Applies a host-approved Assistant edit to the active document.
 * @param {string} text
 * @returns {*}
 */
  replaceAssistantSelection(text) {
    return PRDC_JSLAB_ASSISTANT.replaceSelection(this, text);
  }
}
exports.PRDC_JSLAB_WIN_EDITOR = PRDC_JSLAB_WIN_EDITOR;
