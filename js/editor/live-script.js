/**
 * @file JSLAB Editor live script document and inline output
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EDITOR_LIVE_FIGURE } = require('./live-figure');
const { PRDC_JSLAB_UI_CONTROL } = require('../windows/ui-control');
const { PRDC_JSLAB_UI_CONTAINER } = require('../windows/ui-container');

const SECTION_MARKER_REGEX = /^\s*\/\/\/(?!\/).*$/;
const NARRATIVE_REGEX = /^\s*\/\/>\s?/;
const COMMENT_PREFIX_REGEX = /^(?:\s|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/)*/;

/** Checks for source after the initial whitespace and comments. */
function hasCode(source) {
  return COMMENT_PREFIX_REGEX.exec(source)[0].length < source.length;
}

/**
 * Manages the saved results and CodeMirror widgets of one live script.
 */
class PRDC_JSLAB_EDITOR_LIVE_SCRIPT {
  constructor(script) {
    this.script = script;
    this.outputs = new Map();
    this.widgets = new Map();
    this.sessions = new Map();
  }

  /**
   * Marks narrative comments as prose while leaving them editable.
   * @param {Object} line CodeMirror line handle.
   * @param {HTMLElement} element Rendered source row.
   */
  styleNarrative(line, element) {
    if(NARRATIVE_REGEX.test(line.text)) element.classList.add('live-script-narrative');
  }

  /**
   * Reads a saved live document or a plain JavaScript live script.
   * @param {string} text File contents.
   * @returns {string} Editable source.
   */
  load(text) {
    text = text.replace(/^\uFEFF/, '');
    if(!/^\s*\{\s*"jslabLiveScript"\s*:/.test(text)) return text;
    const document = JSON.parse(text);
    if(document.jslabLiveScript !== 1 || typeof document.source !== 'string' ||
        !Array.isArray(document.outputs)) {
      throw new Error(language.currentString(810));
    }
    const executable = new Set(this.sections(document.source).filter(section => section.executable)
      .map(section => section.key));
    this.outputs = new Map(document.outputs.filter(entry => Array.isArray(entry) &&
      executable.has(entry[0]) && Array.isArray(entry[1])));
    return document.source;
  }

  /**
   * Saves source and the results that still match it.
   * @param {string} source Live script source.
   * @returns {string} File contents.
   */
  serialize(source) {
    const outputs = this.sections(source).filter(section => this.outputs.has(section.key))
      .map(section => [section.key, this.outputs.get(section.key)]);
    return JSON.stringify({ jslabLiveScript: 1, source, outputs }, (key, value) =>
      ArrayBuffer.isView(value) && !(value instanceof DataView) ? Array.from(value) : value) + '\n';
  }

  /**
   * Evaluates the entire document or a range in the existing JSLAB workspace.
   * @param {number[]} [range] Zero-based inclusive start and end lines.
   * @param {string} [selection] Selected source, if running a selection.
   * @returns {Promise<boolean>} Whether all requested code ran successfully.
   */
  async run(range, selection) {
    const script = this.script;
    const manager = script.script_manager;
    if(manager.running_live_script) return false;
    const source = script.code_editor.getValue();
    const lines = source.split('\n');
    const filename = script.path || script.name;
    const sections = this.sections(source).filter(section => section.executable);
    const present_keys = new Set(sections.map(section => section.key));
    for(const key of this.outputs.keys()) {
      if(!present_keys.has(key)) this.outputs.delete(key);
    }
    const jobs = range ? sections.filter(section => section.start <= range[1] && section.end >= range[0]) : sections;
    if(!jobs.length || (selection !== undefined && !hasCode(selection))) return true;
    manager.running_live_script = this;
    script.tab.classList.add('live-script-running');
    let pending_key;
    try {
      for(const section of selection === undefined ? jobs : jobs.slice(-1)) {
        if(!script.tab.isConnected) return false;
        const start = Math.max(section.start + Number(section.marker), range?.[0] ?? 0);
        const end = Math.min(section.end, range?.[1] ?? section.end);
        const code = selection ?? lines.slice(start, end + 1).join('\n');
        if(range && selection === undefined && !hasCode(code)) continue;
        this.releaseSection(section.key);
        const id = Array.from(crypto.getRandomValues(new Uint32Array(4)),
          word => word.toString(16).padStart(8, '0')).join('');
        this.sessions.set(section.key, id);
        pending_key = section.key;
        const request = { code: '\n'.repeat(selection === undefined ? start : range[0]) + code, filename, id };
        const result = await script.win.platform.host.invoke('JSLAB_LIVE_SECTION', request);
        pending_key = undefined;
        if(!script.tab.isConnected) return false;
        if(!result?.interactive) this.releaseSection(section.key);
        const output = result?.output || [];
        if(!result?.success && !output.some(entry => entry.type === 'error')) {
          output.push({ type: 'error', text: result?.error || language.currentString(131) });
        }
        this.outputs.set(section.key, output);
        script.live_output_dirty = true;
        script.codeChanged();
        this.refresh();
        if(!result?.success) return false;
      }
      return true;
    } catch(error) {
      script.win.editor.errorInternal(error.stack || String(error));
      return false;
    } finally {
      if(pending_key !== undefined) this.releaseSection(pending_key);
      script.tab.classList.remove('live-script-running');
      manager.running_live_script = null;
    }
  }

  /** Releases callbacks when a section is edited, rerun or closed. */
  releaseSection(key) {
    const id = this.sessions.get(key);
    if(!id) return;
    this.sessions.delete(key);
    void this.script.win.platform.host.invoke('JSLAB_LIVE_SECTION', { id, release: true }).catch(() => {});
  }

  /**
   * Evaluates a committed control value in its owning section.
   * @returns {boolean} Whether the event was sent to the workspace.
   */
  runControl(key, control, value) {
    const { script } = this;
    const manager = script.script_manager;
    const id = this.sessions.get(key);
    if(!id || manager.running_live_script ||
        !this.sections(script.code_editor.getValue()).some(section => section.key === key)) return false;
    manager.running_live_script = this;
    script.tab.classList.add('live-script-running');
    const request = { id, control, value, filename: script.path || script.name, code: '' };
    const apply = (result = {}) => {
      if(this.sessions.get(key) !== id) return;
      if(result.unavailable || result.interrupted || result.interactive === false) this.releaseSection(key);
      const output = (!result.interrupted && result.output) || this.outputs.get(key) || [];
      const messages = result.success || result.output?.some(item => item.type === 'error') ? [] :
        [{ type: 'error', text: result.error || language.currentString(131) }];
      this.outputs.set(key, output.concat(messages));
      script.live_output_dirty = true;
      script.codeChanged();
      this.refresh();
    };
    void script.win.platform.host.invoke('JSLAB_LIVE_SECTION', request)
      .then(apply, error => apply({ success: false, error: String(error.message || error) }))
      .finally(() => {
        manager.running_live_script = null;
        script.tab.classList.remove('live-script-running');
      });
    return true;
  }

  /**
   * Finds sections with zero-based inclusive editor coordinates.
   * @param {string} source Live script source.
   * @returns {Object[]} Ordered sections.
   */
  sections(source) {
    const lines = source.split('\n');
    const sections = [];
    const counts = new Map();
    let start = 0;
    const add = end => {
      const marker = SECTION_MARKER_REGEX.test(lines[start]);
      const code = lines.slice(start + Number(marker), end + 1).join('\n');
      const title = marker ? lines[start].trim().slice(3).trim() : '';
      const identity = JSON.stringify([title, code.trimEnd()]);
      const occurrence = counts.get(identity) || 0;
      counts.set(identity, occurrence + 1);
      sections.push({ start, end, code, title, marker, executable: hasCode(code), key: JSON.stringify([identity, occurrence]) });
    };
    for(let line = 1; line < lines.length; line++) {
      if(SECTION_MARKER_REGEX.test(lines[line])) {
        if(line > 1 || lines[0].trim()) add(line - 1);
        start = line;
      }
    }
    add(lines.length - 1);
    return sections;
  }

  /**
   * Groups source and narrative comment lines for publication.
   * @param {string} source Section source.
   * @returns {Object[]} Code and prose blocks in document order.
   */
  contentBlocks(source) {
    const blocks = [];
    for(const line of source.split('\n')) {
      const type = NARRATIVE_REGEX.test(line) ? 'prose' : 'code';
      const text = type === 'prose' ? line.replace(NARRATIVE_REGEX, '') : line;
      if(blocks.at(-1)?.type === type) blocks.at(-1).lines.push(text);
      else blocks.push({ type, lines: [text] });
    }
    return blocks.map(({ type, lines }) => ({ type, text: lines.join('\n').trimEnd() }))
      .filter(block => block.text.trim());
  }

  /**
   * Displays persisted or newly produced results below their source.
   */
  refresh() {
    const editor = this.script.code_editor;
    const sections = this.sections(editor.getValue());
    const section_keys = new Set(sections.map(section => section.key));
    for(const key of this.sessions.keys()) {
      if(!section_keys.has(key)) this.releaseSection(key);
    }
    editor.operation(() => {
      const active = new Set();
      for(const section of sections) {
        const outputs = this.outputs.get(section.key);
        if(!outputs?.length) continue;
        active.add(section.key);
        const previous = this.widgets.get(section.key);
        const last = section.end === editor.lastLine();
        const session = this.sessions.get(section.key);
        if(previous && previous.session === session && editor.getLineNumber(previous.widget.line) === section.end) {
          previous.widget.node.classList.toggle('live-script-last-output', last);
          if(previous.outputs !== outputs) this.renderOutputs(previous, section.key, outputs);
        } else {
          if(previous) this.retireWidget(previous);
          const container = document.createElement('div');
          container.className = 'live-script-output';
          container.classList.toggle('live-script-last-output', last);
          const widget = editor.addLineWidget(section.end, container, { noHScroll: true });
          const record = { widget, rows: [], session };
          this.widgets.set(section.key, record);
          this.renderOutputs(record, section.key, outputs);
        }
      }
      for(const [key, record] of this.widgets) {
        if(active.has(key)) continue;
        this.retireWidget(record);
        this.widgets.delete(key);
      }
    });
  }

  /** Updates output rows while retaining their control and Figure surfaces. */
  renderOutputs(record, key, outputs) {
    const container = record.widget.node;
    const rows = [];
    const figures = new Set(outputs.filter(output => output?.type === 'figure' &&
      Array.isArray(output.figure?.data)).map(output => output.id));
    const floating_controls = [];
    const figure_controls = new Map();
    for(const output of outputs) {
      if(output?.type !== 'control' && output?.type !== 'layout') continue;
      const figure = (output.control || output.layout)?.figure;
      if(!figures.has(figure)) {
        floating_controls.push(output);
      } else {
        if(!figure_controls.has(figure)) figure_controls.set(figure, []);
        figure_controls.get(figure).push(output);
      }
    }
    const ordered = floating_controls.concat(outputs.flatMap(output => {
      if(output?.type === 'control' || output?.type === 'layout') return [];
      if(output?.type === 'figure' && figure_controls.has(output.id)) {
        return [...figure_controls.get(output.id), output];
      }
      return [output];
    }));
    const layouts = new Map();
    const counts = new Map();
    ordered.forEach(output => {
      const previous = record.rows[rows.length];
      const parent_id = (output?.control || output?.layout)?.parent;
      const parent = layouts.get(parent_id);
      if(parent_id !== undefined && !parent) return;
      let row;
      if(output?.type === 'figure' && Array.isArray(output.figure?.data)) {
        if(previous instanceof PRDC_JSLAB_EDITOR_LIVE_FIGURE) {
          row = previous;
          if(output.revision === undefined || row.figure_id !== output.id || row.revision !== output.revision) {
            row.updateFigure(output.figure);
          }
        } else {
          row = new PRDC_JSLAB_EDITOR_LIVE_FIGURE(this.script.win.platform, output.figure, error => {
            row.element.textContent = String(error.message || error);
          });
          void row.ready.catch(() => {});
        }
        row.figure_id = output.id;
        row.revision = output.revision;
      } else if(output?.type === 'control' && PRDC_JSLAB_UI_CONTROL.supports(output.control)) {
        if(previous instanceof PRDC_JSLAB_UI_CONTROL && previous.control.id === output.control.id) {
          row = previous;
        } else {
          row = new PRDC_JSLAB_UI_CONTROL(document, output.control, value => this.runControl(key, output.control.id, value));
          row.element.classList.add('live-script-control');
        }
        row.update(output.control, Boolean(record.session), language.currentString(818));
      } else if(output?.type === 'layout' && Number.isSafeInteger(output.layout?.id) &&
          typeof output.layout.title === 'string' && ['panel', 'tabgroup', 'tab'].includes(output.layout.type)) {
        const { layout } = output;
        if((layout.type === 'tab') !== (parent?.layout.type === 'tabgroup')) return;
        row = previous instanceof PRDC_JSLAB_UI_CONTAINER && previous.layout.id === layout.id &&
          previous.layout.type === layout.type && previous.layout.title === layout.title ?
          previous : new PRDC_JSLAB_UI_CONTAINER(document, layout, undefined, () => record.widget.changed());
        if(layout.type === 'tab') parent.addTab(row);
        layouts.set(layout.id, row);
      } else if(typeof output?.text === 'string') {
        row = previous?.element.tagName === 'PRE' ? previous : { element: document.createElement('pre') };
        row.element.textContent = output.text;
        row.element.classList.toggle('live-script-error', output.type === 'error');
      } else {
        return;
      }
      const mount = parent?.content || container;
      const index = counts.get(mount) ?? 0;
      const before = mount.children[index];
      if(row.element !== before) mount.insertBefore(row.element, before || null);
      counts.set(mount, index + 1);
      if(row !== previous) {
        previous?.close?.();
        previous?.element.remove();
      }
      rows.push(row);
    });
    for(const row of record.rows.slice(rows.length)) {
      row.close?.();
      row.element.remove();
    }
    record.rows = rows;
    record.outputs = outputs;
    record.widget.changed();
  }

  /** Updates the Figure toolbar labels on each loaded inline surface. */
  updateLanguage() {
    for(const record of this.widgets.values()) {
      for(const row of record.rows) row.updateLanguage?.();
    }
  }

  /**
   * Releases display resources when replacing or closing a live document.
   */
  dispose() {
    for(const key of this.sessions.keys()) this.releaseSection(key);
    for(const record of this.widgets.values()) this.retireWidget(record);
    this.widgets.clear();
  }

  /** Retires an output widget and its Plotly resources. */
  retireWidget({ widget, rows }) {
    for(const row of rows) row.close?.();
    widget.clear();
  }
}

exports.PRDC_JSLAB_EDITOR_LIVE_SCRIPT = PRDC_JSLAB_EDITOR_LIVE_SCRIPT;
exports.SECTION_MARKER_REGEX = SECTION_MARKER_REGEX;
