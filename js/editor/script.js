/**
 * @file JSLAB editor script module
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_CODE_EDITOR } = require('../code/editor');

const { PRDC_JSLAB_DEBUGGER_DISPATCHER } = require("../other-shared/debugger-dispatcher");

const { PRDC_JSLAB_CODE_LINT } = require('../code/lint');


const { PRDC_JSLAB_CODE_DOC_HOVER } = require('../code/doc-hover');

const { PRDC_JSLAB_EDITOR_BREAKPOINTS } = require("./breakpoints");
const { PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE } = require('./arduino-language');

const { PRDC_JSLAB_EDITOR_LIVE_SCRIPT, SECTION_MARKER_REGEX } = require('./live-script');
const { PRDC_JSLAB_EDITOR_LIVE_SCRIPT_EXPORT } = require('./live-script-export');

/**
 * Class for JSLAB editor script.
 */
class PRDC_JSLAB_EDITOR_SCRIPT {

  /**
   * Initializes a new instance of the editor script, setting up the code editor and loading any specified script.
   * @param {object} win The window object where the editor is embedded.
   * @param {object} script_manager The script manager handling multiple scripts.
   * @param {string} script_path The path to the script file to be loaded into the editor.
   * @param {HTMLElement} tab The tab element associated with this script in the UI.
   */
  constructor(win, script_manager, script_path, tab, live = false) {
    const { path, host } = win.platform;
    var obj = this;
    this.win = win;
    this.script_manager = script_manager;
    this.tab = tab;

    this.code_editor;
    this.code_doc_hover;
    this.code = "";
    this.path;
    this.name;
    this.saved_code = "";
    this.closing = false;
    this.section_line_handles = [];
    this.section_refresh_timer = undefined;
    this.live = (live || /\.ljsl$/i.test(script_path || '')) ? new PRDC_JSLAB_EDITOR_LIVE_SCRIPT(this) : null;
    this.live_output_dirty = false;

    if(script_path !== undefined) {
      this.path = script_path;
      this.name = path.basename(this.path);
      this.loadCode(script_path);
    } else {
      this.path = undefined;
      this.name = this.live ? 'script.ljsl' : "Unknown";
    }

    this.tab.setAttribute("title", this.path);
    this.script_manager.setScriptNameByTab(this.tab, this.name);

    this.code_editor = CodeMirror(document.getElementById("code"), PRDC_JSLAB_CODE_EDITOR.options({ jslabStorage: win.platform.store }));
    this.code_editor.on('renderLine', (cm, line, element) => this.live?.styleNarrative(line, element));

    this.debugger = new PRDC_JSLAB_EDITOR_BREAKPOINTS(this.code_editor, {
      path: () => this.path,
      error: message => this.win.editor.disp(message),
      request: (method, args) => PRDC_JSLAB_DEBUGGER_DISPATCHER.invoke(host, method, args)
    });
    if(this.win.debugger_state) {
      this.debugger.update(this.win.debugger_state);
    }
    host.invoke('JSLAB_DEBUGGER', 'get_debug_state').then(result => {
      if(result.success) {
        this.debugger.update(result.value);
      }
    }).catch(() => {});

    this.code_editor.setOption("foldOptions", {
      rangeFinder: CodeMirror.fold.combine(
        function(cm, start_pos) {
          return obj.getSectionFoldRange(cm, start_pos);
        },
        CodeMirror.fold.auto
      ),
      scanUp: true,
    });

    PRDC_JSLAB_CODE_EDITOR.bindShortcuts(CodeMirror);
    CodeMirror.keyMap.default['Ctrl-Space'] = function(cm) {
      CodeMirror.commands.autocomplete(cm, null, { completeSingle: false });
    };

    // Request completion after CodeMirror has applied typed input.
    this.code_editor.on("inputRead", function(cm, change) {
      var inserted = change && Array.isArray(change.text) ? change.text.join("\n") : "";
      if(!cm.state.completionActive && change.origin === "+input" &&
          inserted.length && !/[;\s{}\)\]]$/.test(inserted)) {
        CodeMirror.commands.autocomplete(cm, null, { completeSingle: false });
      }
    });

    // Drop events
    this.code_editor.on("drop", function(data, e) {
      e.preventDefault();
    });

    this.code_editor.on('contextmenu', function(cm, e) {
      e.preventDefault();
      e.stopPropagation();
      var pos = cm.coordsChar({ left: e.clientX, top: e.clientY }, 'window');
      if(pos && isFinite(pos.line) && !cm.listSelections().some(range =>
        CodeMirror.cmpPos(range.from(), pos) <= 0 && CodeMirror.cmpPos(pos, range.to()) <= 0)) {
        cm.setCursor(pos);
      }
      if(obj.win &&
        obj.win.editor &&
        typeof obj.win.editor.openContextMenu === 'function') {
        obj.win.editor.openContextMenu(e.clientX, e.clientY);
      }
    });

    this.code_editor.on('scroll', function() {
      if(obj.win &&
        obj.win.editor &&
        typeof obj.win.editor.hideContextMenu === 'function') {
        obj.win.editor.hideContextMenu();
      }
    });

    this.code_editor.setValue(this.code);
    this.code_editor.clearHistory();
    this.refreshSectionDecorations();
    this.live?.refresh();
    this.code_editor.on("change", function() {
      obj.codeChanged();
      obj.scheduleSectionDecorationsRefresh();
    });

    // Hover documentation for tokens in editor
    this.code_doc_hover = new PRDC_JSLAB_CODE_DOC_HOVER({
      get_docs: () => this.win.platform.getDocumentation(),
      on_print_doc: function(entry) {
        var query = entry && entry.doc_query ? entry.doc_query : '';
        if(!query.length) {
          return;
        }
        host.send("MainWindow", "eval-command-preserve-input",
          ['documentation(' + JSON.stringify(query) + ')']);
      }
    });
    this.show();
  }

  /**
   * Loads the code from the specified script path into the editor.
   * @param {string} script_path The path to the script file to be loaded.
   * @returns {void}
   */
  loadCode(script_path) {
    const { fs } = this.win.platform;
    try {
      var data = fs.readFileSync(script_path);
      const text = data.toString();
      this.code = this.live ? this.live.load(text) : text;
    } catch(err) {
      this.win.editor.errorInternal(err.stack);
    }
    this.saved_code = this.code;
  }

  /**
   * Displays the editor for this script, focusing it and hiding other scripts' editors.
   * @returns {void}
   */
  show() {
    $("#code > .CodeMirror").hide();
    this.win.editor_save_as_popup?.close();
    if(this.win &&
      this.win.editor &&
      typeof this.win.editor.hideContextMenu === 'function') {
      this.win.editor.hideContextMenu();
    }
    $(this.code_editor.display.wrapper).show();
    this.updateEditorMode();
    this.code_editor.refresh();
    this.code_editor.focus();
    if(this.closing) this.win.script_manager.close_dialog.show(this.name);
  }

  /**
   * Updates the editor's stored code value based on the current content in the editor.
   * @returns {void}
   */
  update() {
    this.code = this.code_editor.getValue();
  }

  /**
   * Saves the current script to its associated file path. If the script does not have a path, prompts for one.
   * @returns {boolean|Promise<boolean>} True if the save operation was successful, false otherwise.
   */
  save() {
    const { fs } = this.win.platform;
    if(this.path !== undefined) {
      if(this.isActive()) {
        this.update();
      }
      if(this.code != this.saved_code || this.live_output_dirty) {
        try {
          fs.writeFileSync(this.path, this.live ? this.live.serialize(this.code) : this.code);
        } catch(err) {
          this.win.editor.errorInternal(err.stack);
          return false;
        }
        this.saved_code = this.code;
        this.live_output_dirty = false;
        this.arduino_document?.save(this.saved_code);
        this.tab.classList.remove("changed");
        return true;
      } else {
        this.tab.classList.remove("changed");
        return true;
      }
    } else {
      return this.saveAs('ljsl');
    }
  }

  /**
   * Saves the current script to a new file, prompting the user for the file path.
   * @param {string} [format] Requested Live Script format for a single-format picker.
   * @returns {Promise<boolean>} True if the save operation was successful, false otherwise.
   */
  async saveAs(format) {
    const platform = this.win.platform;
    const filters = this.live ? [
      { name: language.currentString(806), extensions: ['ljsl'] },
      { name: language.currentString(811), extensions: ['pdf'] },
      { name: language.currentString(813), extensions: ['tex'] }
    ].filter(filter => !format || filter.extensions.includes(format)) :
      [{ name: language.currentString(345), extensions: ['*'] }];
    const filename = this.path || (this.live ? 'script.ljsl' : 'script.jsl');
    const options = {
      title: language.currentString(144),
      defaultPath: this.live && format ? filename.replace(/\.ljsl$/i, '') + '.' + format : filename,
      buttonLabel: language.currentString(145),
      filters
    };
    const target = await platform.chooseSaveTarget(options);
    if(!target || !this.tab.isConnected) {
      return false;
    }
    const extension = platform.path.extname(target.path || target.local?.filePath || '').slice(1).toLowerCase();
    const export_format = this.live && format !== 'ljsl' &&
      (format || (extension === 'pdf' || extension === 'tex' ? extension : undefined));
    if(export_format) {
      try {
        return await PRDC_JSLAB_EDITOR_LIVE_SCRIPT_EXPORT.save(this.live, export_format, target);
      } catch(error) {
        if(this.tab.isConnected) this.win.editor.errorInternal(error.stack || String(error));
        return false;
      }
    }
    if(this.live && target.path && extension !== 'ljsl') {
      target.path += '.ljsl';
    }
    if(target.path && target.path != this.path && this.script_manager.checkScriptOpenByPath(target.path)) {
      this.win.editor.errorInternal(language.string(130));
      return false;
    }
    this.update();
    const written_code = this.code;
    const live_data = this.live?.serialize(written_code);
    try {
      if(await platform.writeSaveTarget(target, live_data ?? written_code) === false) return false;
    } catch(error) {
      if(this.tab.isConnected) this.win.editor.errorInternal(error.stack || String(error));
      return false;
    }
    if(!this.tab.isConnected) return false;
    if(this.live && live_data === this.live.serialize(written_code)) {
      this.live_output_dirty = false;
    }
    if(target.path) {
      this.path = target.path;
      this.name = platform.path.basename(this.path);
      this.tab.setAttribute('title', this.path);
      this.tab.querySelector('.tab-title').textContent = this.name;
      if(!this.live && /\.ljsl$/i.test(this.path)) {
        this.live = new PRDC_JSLAB_EDITOR_LIVE_SCRIPT(this);
      }
      this.update();
      this.saved_code = written_code;
      this.tab.classList.toggle('changed', this.isDirty());
      this.updateEditorMode();
    }
    return true;
  }

  /**
   * Prepares the script for removal, checking if changes are unsaved and potentially prompting the user.
   * @returns {boolean} True if the script can be safely removed, false if there are unsaved changes.
   */
  remove() {
    const { host } = this.win.platform;
    this.closing = true;
    if(this.isActive()) {
      this.update();
    }
    if(this.isDirty()) {
      host.send("MainProcess", "focus-win");
      if(this.isActive()) {
        this.win.script_manager.close_dialog.show(this.name);
      }
      return false;
    } else {
      return true;
    }
  }

  /**
   * Checks for unsaved source or live results.
   * @returns {boolean}
   */
  isDirty() {
    return this.live_output_dirty ||
      this.code_editor.getValue().replace(/\r/g, '') !== this.saved_code.replace(/\r/g, '');
  }

  /**
   * Removes the code editor associated with this script from the DOM.
   * @returns {void}
   */
  removeCodeEditor() {
    this.live?.dispose();
    this.arduino_document?.close();
    if(this.section_refresh_timer) {
      clearTimeout(this.section_refresh_timer);
      this.section_refresh_timer = undefined;
    }
    if(this.win &&
      this.win.editor &&
      typeof this.win.editor.hideContextMenu === 'function') {
      this.win.editor.hideContextMenu();
    }
    if(this.code_doc_hover) {
      this.code_doc_hover.destroy();
      this.code_doc_hover = undefined;
    }
    $(this.code_editor.display.wrapper).remove();
  }

  /**
   * Checks if the script's tab is currently active in the UI.
   * @returns {boolean} True if this script's tab is active, false otherwise.
   */
  isActive() {
    return this.tab == this.script_manager.active_tab;
  }

  /**
   * Activates this script's tab in the UI, showing its editor and hiding others.
   * @returns {void}
   */
  activate() {
    if(!this.isActive()) {
      this.script_manager.activateScriptByTab(this.tab);
      this.show();
    }
  }

  /**
   * Sets the cursor in the code editor to the specified line number.
   * @param {number} lineno - The line number to navigate to (1-based index).
   * @param {number} charpos - The char position to navigate to in the newly created script.
   * @returns {void}
   */
  setLine(lineno, charpos = 0) {
    if(isFinite(lineno)) {
      this.code_editor.setCursor({ line: lineno - 1, ch: charpos - 1 });
    }
  }

  /**
   * Saves the script and then runs it, typically in an external execution environment.
   * @param {array} lines The specific lines or sections of the script to execute, if applicable.
   * @returns {Promise<boolean>} Whether execution was queued successfully.
   */
  async run(lines) {
    if(this.live) {
      const range = Array.isArray(lines) ? lines.map(line => line - 1) :
        lines === undefined ? undefined : [lines - 1, lines - 1];
      return this.live.run(range);
    }
    const { host } = this.win.platform;
    if(await this.save()) {
      host.send("MainWindow", "run", [this.path, lines]);
      return true;
    } else {
      this.win.editor.disp("@editor/run: " + language.string(131));
      return false;
    }
  }

  /**
   * Runs only the current code section delimited by lines that start with "///".
   * @returns {boolean|Promise<boolean>} True when a runnable section was found and sent for execution.
   */
  runCurrentSection() {
    var lines = this.getCurrentSectionLines();
    if(lines === undefined) {
      this.win.editor.disp('@editor/runCurrentSection: ' + language.string(380));
      return false;
    }
    this.run(lines);
    return true;
  }

  /**
   * Runs only the line under the current cursor.
   * @returns {boolean} True when line run is dispatched.
   */
  runCurrentLine() {
    var doc = this.code_editor.getDoc();
    var line = doc.getCursor().line + 1;
    this.run(line);
    return true;
  }

  /**
   * Runs the selected code in the live script workspace.
   * @returns {Promise<boolean>|undefined}
   */
  runSelection() {
    const cm = this.code_editor;
    if(this.live && cm.somethingSelected()) {
      const from = cm.getCursor('from');
      const to = cm.getCursor('to');
      const last_line = to.line > from.line && to.ch === 0 ? to.line - 1 : to.line;
      return this.live.run([from.line, last_line], ' '.repeat(from.ch) + cm.getSelection());
    }
  }

  /**
   * Marks the script as having unsaved changes, updating the UI accordingly.
   * @returns {void}
   */
  codeChanged() {
    this.tab.classList.add("changed");
  }

  /**
   * Toggles the comment state of the currently selected lines in the code editor.
   * @returns {void}
   */
  toggleComment() {
    this.code_editor.execCommand('toggleComment');
  }

  /**
   * Inserts text at the current cursor or selection in the code editor.
   * @param {string} text Text to insert.
   * @returns {void}
   */
  insertText(text) {
    PRDC_JSLAB_CODE_EDITOR.insertText(this.code_editor, text);
  }

  /**
   * Update editor mode based on script extension
   * @returns {void}
   */
  updateEditorMode() {
    const { path } = this.win.platform;
    this.script_manager.updateActiveExtension(this);
    if(this.editor_mode_path === this.path && this.editor_mode_initialized) return;
    this.editor_mode_initialized = true;
    this.editor_mode_path = this.path;
    this.arduino_document?.close();
    this.arduino_document = undefined;
    const extension = typeof this.name === 'string' ? path.extname(this.name).toLowerCase() : '';
    const mode = PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE.mode(extension);
    if(mode) {
      this.code_editor.setOption('mode', mode);
      this.code_editor.setOption('lint', false);
      this.code_doc_hover?.detach();
      if(this.path) this.arduino_document = this.win.arduino_language?.attach(this.path, this.code_editor, this.saved_code);
      return;
    }
    this.code_editor.setOption("mode", "javascript");
    this.code_editor.setOption("lint", PRDC_JSLAB_CODE_LINT.createCodeMirrorLintOptions(CodeMirror, this.script_manager.eslint));
    this.code_doc_hover?.attach(this.code_editor);
  }

  /**
   * Opens search dialog in the code editor.
   * @returns {void}
   */
  openSearchDialog() {
    this.code_editor.execCommand('showSearchDialog');
  }

  /**
   * Compiles arduino code.
   * @returns {void}
   */
  compileArduino() {
    const { path, host } = this.win.platform;
    if(typeof this.path === 'string' || this.path instanceof String) {
      host.send("MainWindow", "eval-command", [`compileArduino('${path.dirname(this.path).replace(/\\(?!\\)/g, "\\\\")}')`]);
    } else {
      this.win.editor.disp("@editor/compileArduino: " + language.string(229));
    }
  }

  /**
   * Uploads arduino code.
   * @returns {void}
   */
  uploadArduino() {
    const { path, host } = this.win.platform;
    if(typeof this.path === 'string' || this.path instanceof String) {
      host.send("MainWindow", "eval-command", [`uploadArduino('${path.dirname(this.path).replace(/\\(?!\\)/g, "\\\\")}')`]);
    } else {
      this.win.editor.disp("@editor/uploadArduino: " + language.string(229));
    }
  }

  /**
   * Checks whether a given line is a section marker.
   * @param {string} line_text Line content.
   * @returns {boolean}
   */
  isSectionMarkerLine(line_text) {
    return SECTION_MARKER_REGEX.test(String(line_text || ""));
  }

  /**
   * Fold range finder for sections delimited by lines that start with "///".
   * @param {object} cm CodeMirror instance.
   * @param {{line:number, ch:number}} start_pos Fold start position.
   * @returns {{from:{line:number,ch:number},to:{line:number,ch:number}}|undefined}
   */
  getSectionFoldRange(cm, start_pos) {
    var start_line = start_pos.line;
    if(!this.isSectionMarkerLine(cm.getLine(start_line))) {
      return undefined;
    }

    var line_count = cm.lineCount();
    var end_line = line_count - 1;
    for(var i = start_line + 1; i < line_count; i++) {
      if(this.isSectionMarkerLine(cm.getLine(i))) {
        end_line = i - 1;
        break;
      }
    }

    if(end_line <= start_line) {
      return undefined;
    }

    return {
      from: CodeMirror.Pos(start_line, cm.getLine(start_line).length),
      to: CodeMirror.Pos(end_line, cm.getLine(end_line).length)
    };
  }

  /**
   * Resolves 1-based [startLine, endLine] for the section at the current cursor.
   * @returns {Array<number>|undefined} Inclusive line bounds, or undefined when empty.
   */
  getCurrentSectionLines() {
    var doc = this.code_editor.getDoc();
    var line_count = doc.lineCount();
    if(line_count < 1) {
      return undefined;
    }

    var cursor_line = doc.getCursor().line;
    var is_marker = (line_index) => {
      return this.isSectionMarkerLine(doc.getLine(line_index));
    };

    var prev_marker = -1;
    for(var i = cursor_line; i >= 0; i--) {
      if(is_marker(i)) {
        prev_marker = i;
        break;
      }
    }

    var next_marker = line_count;
    for(var j = cursor_line + 1; j < line_count; j++) {
      if(is_marker(j)) {
        next_marker = j;
        break;
      }
    }

    var start_line = prev_marker >= 0 ? prev_marker + 1 : 0;
    if(is_marker(cursor_line)) {
      start_line = cursor_line + 1;
    }
    var end_line = next_marker - 1;

    while(start_line <= end_line && !doc.getLine(start_line).trim().length) {
      start_line++;
    }
    while(end_line >= start_line && !doc.getLine(end_line).trim().length) {
      end_line--;
    }

    if(start_line > end_line) {
      return undefined;
    }

    return [start_line + 1, end_line + 1];
  }

  /**
   * Schedules section marker styling refresh (debounced).
   * @returns {void}
   */
  scheduleSectionDecorationsRefresh() {
    if(this.section_refresh_timer) {
      clearTimeout(this.section_refresh_timer);
    }
    var obj = this;
    this.section_refresh_timer = setTimeout(function() {
      obj.section_refresh_timer = undefined;
      obj.refreshSectionDecorations();
      obj.live?.refresh();
    }, 40);
  }

  /**
   * Applies visual styling to section marker lines.
   * @returns {void}
   */
  refreshSectionDecorations() {
    if(!this.code_editor) {
      return;
    }

    var cm = this.code_editor;
    for(var i = 0; i < this.section_line_handles.length; i++) {
      var handle = this.section_line_handles[i];
      cm.removeLineClass(handle, 'text', 'jslab-section-marker-line');
      cm.removeLineClass(handle, 'background', 'jslab-section-marker-bg');
    }
    this.section_line_handles = [];

    var line_count = cm.lineCount();
    for(var line_i = 0; line_i < line_count; line_i++) {
      var line_text = cm.getLine(line_i);
      if(!this.isSectionMarkerLine(line_text)) {
        continue;
      }
      var line_handle = cm.getLineHandle(line_i);
      cm.addLineClass(line_handle, 'text', 'jslab-section-marker-line');
      cm.addLineClass(line_handle, 'background', 'jslab-section-marker-bg');
      this.section_line_handles.push(line_handle);
    }
  }
}

exports.PRDC_JSLAB_EDITOR_SCRIPT = PRDC_JSLAB_EDITOR_SCRIPT;
