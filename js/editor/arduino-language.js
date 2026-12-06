/**
 * @file Arduino project discovery and live language features in the JSLAB editor
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_CODE_DOC_HOVER } = require('../code/doc-hover');

const CPP_EXTENSIONS = new Set(['.ino', '.cpp', '.cc', '.cxx', '.h', '.hpp', '.hh', '.hxx', '.tpp', '.ipp']);

/** Opens one language-server session per Arduino sketch, shared by its editor tabs. */
class PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE {

  /**
   * Stores the host services used to discover sketches and start language servers.
   * @param {Object} platform Editor host with filesystem and Arduino adapter services.
   */
  constructor(platform) {
    this.platform = platform;
    this.projects = new Map();
  }

  /**
   * Identifies files that use the C or C++ editor mode.
   * @param {string} extension Lowercase filename extension including its leading dot.
   * @returns {string|undefined} CodeMirror language mode for supported files.
   */
  static mode(extension) {
    if(extension === '.c') return 'text/x-csrc';
    if(CPP_EXTENSIONS.has(extension)) return 'text/x-c++src';
  }

  /**
   * Finds a sketch root and its configured board without blocking the editor.
   * @param {string} file Absolute path of a candidate sketch document.
   * @returns {Promise<Object|undefined>} Sketch root, selected board, and optional build property.
   */
  async findProject(file) {
    const { fs, path } = this.platform;
    const directory = path.dirname(file);
    const extension = path.extname(file).toLowerCase();
    if(!PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE.mode(extension)) return undefined;
    for(let root = directory; ; root = path.dirname(root)) {
      const relative = path.relative(root, directory);
      if(relative && (extension === '.ino' || relative.split(path.sep)[0] !== 'src')) {
        if(root === path.dirname(root)) return undefined;
        continue;
      }
      let primary;
      try {
        primary = await fs.promises.stat(path.join(root, path.basename(root) + '.ino'));
      } catch(error) {
        if(error.code !== 'ENOENT' && error.code !== 'ENOTDIR') return undefined;
      }
      if(primary?.isFile()) {
        let config;
        try {
          config = JSON.parse(await fs.promises.readFile(path.join(root, 'config.json'), 'utf8'));
        } catch(error) {
          if(error.code !== 'ENOENT') return undefined;
        }
        const board = config?.b || await this.platform.arduino_language.readSketchBoard?.(root).catch(() => undefined);
        if(typeof board !== 'string' || !board.trim()) return undefined;
        return { root, board: board.trim(), build_property: config?.build_property };
      }
      if(root === path.dirname(root)) return undefined;
    }
  }

  /**
   * Attaches a supported file, or leaves its editor available while discovery runs.
   * @param {string} file Path of the document to attach.
   * @param {Object} cm CodeMirror editor for the document.
   * @param {string} saved_text Last saved document contents.
   * @returns {PRDC_JSLAB_EDITOR_ARDUINO_DOCUMENT} Document adapter available during discovery.
   */
  attach(file, cm, saved_text) {
    const doc = new PRDC_JSLAB_EDITOR_ARDUINO_DOCUMENT(this, cm, file, saved_text);
    this.findProject(file).then(project => {
      if(!project || doc.closed || this.closed) return;
      let session = this.projects.get(project.root);
      if(!session) {
        session = new PRDC_JSLAB_EDITOR_ARDUINO_PROJECT(this, project);
        this.projects.set(project.root, session);
      }
      session.add(doc);
    }).catch(error => console.debug(error));
    return doc;
  }

  /**
   * Closes native sessions when the editor window unloads.
   * @returns {void} No result is returned.
   */
  unload() {
    this.closed = true;
    for(const session of this.projects.values()) session.close(true);
  }
}

/** Synchronizes the open files of one sketch with its language server. */
class PRDC_JSLAB_EDITOR_ARDUINO_PROJECT {

  /**
   * Creates the editor-side session for one sketch project.
   * @param {PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE} editor Owning editor service.
   * @param {Object} project Sketch root, board, and build settings.
   */
  constructor(editor, project) {
    this.editor = editor;
    this.project = project;
    this.host = editor.platform.arduino_language;
    this.documents = new Map();
    this.ready = false;
    this.closed = false;
    this.start().catch(() => this.close());
  }

  /**
   * Starts and initializes the sketch language-server session.
   * @returns {Promise<void>} Completion of initialization and document registration.
   */
  async start() {
    const connection = await this.host.connect(this.project,
      (method, params) => this.notification(method, params), () => this.close());
    if(this.closed || !connection) {
      connection?.unload();
      this.close();
      return;
    }
    this.connection = connection;
    const root = this.host.toURI(this.project.root);
    const result = await connection.request('initialize', {
      processId: null, rootUri: root,
      workspaceFolders: [{ uri: root, name: this.editor.platform.path.basename(this.project.root) }],
      capabilities: { window: { workDoneProgress: true }, textDocument: {
        completion: { completionItem: { snippetSupport: false } }, hover: { contentFormat: ['plaintext'] }
      } }
    }, 60000);
    if(this.closed || !result?.capabilities) {
      this.close();
      return;
    }
    this.capabilities = result.capabilities;
    connection.notify('initialized', {});
    this.ready = true;
    for(const doc of this.documents.values()) doc.open();
  }

  /**
   * Registers a document and opens it when the server is ready.
   * @param {PRDC_JSLAB_EDITOR_ARDUINO_DOCUMENT} doc Document to attach.
   * @returns {void} No result is returned.
   */
  add(doc) {
    doc.session = this;
    doc.uri = this.host.toURI(doc.file);
    this.documents.set(this.fileKey(doc.file), doc);
    if(this.ready) doc.open();
  }

  /**
   * Removes a document and closes the session when no documents remain.
   * @param {PRDC_JSLAB_EDITOR_ARDUINO_DOCUMENT} doc Document to detach.
   * @returns {void} No result is returned.
   */
  remove(doc) {
    this.documents.delete(this.fileKey(doc.file));
    if(!this.documents.size) this.close();
  }

  /**
   * Routes diagnostics to the document identified in a server notification.
   * @param {string} method Language Server Protocol method.
   * @param {Object} params Notification payload.
   * @returns {void} No result is returned.
   */
  notification(method, params) {
    if(method !== 'textDocument/publishDiagnostics' || typeof params?.uri !== 'string') return;
    let filename;
    try {
      filename = this.host.fromURI(params.uri);
    } catch(error) {
      return;
    }
    this.documents.get(this.fileKey(filename))?.diagnostics(params);
  }

  /**
   * Normalizes the document path used as the session lookup key.
   * @param {string} file Local document path.
   * @returns {string} Platform-normalized lookup key.
   */
  fileKey(file) {
    const { path } = this.editor.platform;
    const normalized = path.normalize(file);
    return path.sep === '\\' ? normalized.toLowerCase() : normalized;
  }

  /**
   * Disconnects the project and disables its document integrations.
   * @param {boolean} [unloading] Whether the renderer is already unloading.
   * @returns {void} No result is returned.
   */
  close(unloading = false) {
    if(this.closed) return;
    this.closed = true;
    this.editor.projects.delete(this.project.root);
    if(unloading) this.connection?.unload();
    else this.connection?.close();
    for(const doc of this.documents.values()) doc.disable();
    this.documents.clear();
  }
}

/** Connects an individual CodeMirror document to its sketch's language features. */
class PRDC_JSLAB_EDITOR_ARDUINO_DOCUMENT {

  /**
   * Stores a sketch editor document and its initial synchronized content.
   * @param {PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE} editor Owning editor service.
   * @param {Object} cm CodeMirror editor.
   * @param {string} file Document path.
   * @param {string} saved_text Last saved document contents.
   */
  constructor(editor, cm, file, saved_text) {
    this.editor = editor;
    this.cm = cm;
    this.file = file;
    this.text = saved_text.replace(/\r\n?/g, '\n');
    this.version = 0;
    this.annotations = [];
    this.closed = false;
    this.opened = false;
    this.on_change = () => this.changed();
  }

  /**
   * Opens the document in the language server and installs editor handlers.
   * @returns {void} No result is returned.
   */
  open() {
    if(this.closed || this.opened) return;
    this.opened = true;
    const { cm } = this;
    this.session.connection.notify('textDocument/didOpen', { textDocument: {
      uri: this.uri, languageId: this.file.toLowerCase().endsWith('.c') ? 'c' : 'cpp',
      version: this.version, text: this.text
    } });
    cm.on('change', this.on_change);
    cm.setOption('lint', { lintOnChange: false, getAnnotations: () => this.annotations });
    if(this.session.capabilities.completionProvider) cm.setOption('hintOptions', { hint: () => this.complete() });
    if(this.session.capabilities.hoverProvider) {
      this.hover = new PRDC_JSLAB_CODE_DOC_HOVER({ get_hover: position => this.getHover(position) });
      this.hover.attach(cm);
    }
    this.flush();
  }

  /**
   * Clears outdated diagnostics and queues the next incremental edit.
   * @returns {void} No result is returned.
   */
  changed() {
    this.annotations = [];
    this.cm.performLint();
    clearTimeout(this.change_timer);
    this.change_timer = setTimeout(() => this.flush(), 60);
  }

  /**
   * Sends a ranged edit because the Arduino server requires incremental synchronization.
   * @returns {void} No result is returned.
   */
  flush() {
    clearTimeout(this.change_timer);
    const next = this.cm.getValue();
    if(!this.opened || this.text === next) return;
    const change = PRDC_JSLAB_EDITOR_ARDUINO_DOCUMENT.getChange(this.text, next);
    this.text = next;
    this.session.connection.notify('textDocument/didChange', {
      textDocument: { uri: this.uri, version: ++this.version }, contentChanges: [change]
    });
  }

  /**
   * Computes a single ranged edit between two versions of a document.
   * @param {string} before Previously synchronized source.
   * @param {string} after Current source.
   * @returns {Object} Edit containing an LSP range and replacement text.
   */
  static getChange(before, after) {
    let start = 0;
    while(start < before.length && start < after.length && before[start] === after[start]) start++;
    // LSP offsets are UTF-16, but the inserted text must contain complete characters.
    const splitsPair = (text, index) => /[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(text.slice(index - 1, index + 1));
    if(start > 0 && (splitsPair(before, start) || splitsPair(after, start))) start--;
    let old_end = before.length;
    let new_end = after.length;
    while(old_end > start && new_end > start && before[old_end - 1] === after[new_end - 1]) {
      old_end--;
      new_end--;
    }
    if((old_end > 0 && splitsPair(before, old_end)) || (new_end > 0 && splitsPair(after, new_end))) {
      old_end++;
      new_end++;
    }
    const position = offset => {
      const lines = before.slice(0, offset).split('\n');
      return { line: lines.length - 1, character: lines[lines.length - 1].length };
    };
    return { range: { start: position(start), end: position(old_end) }, text: after.slice(start, new_end) };
  }

  /**
   * Flushes unsent edits and notifies the server that a document was saved.
   * @param {string} text Saved source text.
   * @returns {void} No result is returned.
   */
  save(text) {
    if(!this.opened) {
      this.text = text.replace(/\r\n?/g, '\n');
      return;
    }
    this.flush();
    this.session.connection.notify('textDocument/didSave', { textDocument: { uri: this.uri }, text: this.text });
  }

  /**
   * Converts current server diagnostics into editor annotations.
   * @param {Object} params Notification containing diagnostics and an optional document version.
   * @returns {void} No result is returned.
   */
  diagnostics(params) {
    if(!this.opened || this.cm.getValue() !== this.text ||
        (Number.isInteger(params.version) && params.version !== this.version)) return;
    this.annotations = (params.diagnostics || []).filter(item => item.range?.start && item.range.end)
      .map(item => ({ from: this.position(item.range.start), to: this.position(item.range.end),
        severity: item.severity === 1 ? 'error' : 'warning', message: item.message }));
    this.cm.performLint();
  }

  /**
   * Maps a server position to a valid CodeMirror position.
   * @param {Object} position LSP line and character offsets.
   * @returns {Object} CodeMirror line and column.
   */
  position(position) {
    const line = Math.max(0, Math.min(this.cm.lineCount() - 1, position.line));
    return { line, ch: Math.max(0, Math.min(this.cm.getLine(line).length, position.character)) };
  }

  /**
   * Flushes pending edits and sends a position-based language request.
   * @param {string} method Language Server Protocol method.
   * @param {Object} position CodeMirror position.
   * @returns {Promise<*>} Response if the document still matches the request.
   */
  async requestAt(method, position) {
    if(!this.opened) return undefined;
    this.flush();
    const version = this.version;
    const result = await this.session.connection.request(method, { textDocument: { uri: this.uri }, position });
    if(this.opened && this.version === version && this.cm.getValue() === this.text) return result;
  }

  /**
   * Requests hover information and extracts its display text.
   * @param {Object} position CodeMirror position.
   * @returns {Promise<string>} Hover text, or an empty string when unavailable.
   */
  async getHover(position) {
    const result = await this.requestAt('textDocument/hover', position);
    const contents = result?.contents;
    return (Array.isArray(contents) ? contents : [contents]).map(item =>
      typeof item === 'string' ? item : item?.value).filter(Boolean).join('\n\n');
  }

  /**
   * Requests completions and converts them to CodeMirror hints.
   * @returns {Promise<Object|null>} Suggestions and their replacement range.
   */
  async complete() {
    const { cm } = this;
    const to = cm.getCursor();
    const result = await this.requestAt('textDocument/completion', { line: to.line, character: to.ch });
    if(!result || cm.getCursor().line !== to.line || cm.getCursor().ch !== to.ch) return null;
    const prefix = /[\w]*$/.exec(cm.getLine(to.line).slice(0, to.ch))[0];
    const from = { line: to.line, ch: to.ch - prefix.length };
    const list = (Array.isArray(result) ? result : result.items || [])
      .filter(item => item.insertTextFormat !== 2 && item.label)
      .map(item => {
        const range = item.textEdit?.range || item.textEdit?.replace;
        const text = item.textEdit?.newText ?? item.insertText ?? item.label;
        return { text, displayText: item.label, from: range ? this.position(range.start) : from,
          to: range ? this.position(range.end) : to };
      });
    return { list, from, to };
  }

  /**
   * Removes language-server handlers and restores the document's editor options.
   * @returns {void} No result is returned.
   */
  disable() {
    clearTimeout(this.change_timer);
    if(!this.opened) return;
    this.opened = false;
    this.cm.off('change', this.on_change);
    this.cm.setOption('lint', false);
    this.cm.setOption('hintOptions', null);
    this.hover?.destroy();
  }

  /**
   * Closes the document and detaches it from its sketch session.
   * @returns {void} No result is returned.
   */
  close() {
    if(this.closed) return;
    this.closed = true;
    if(this.opened && this.session.documents.size > 1) {
      this.session.connection.notify('textDocument/didClose', { textDocument: { uri: this.uri } });
    }
    this.disable();
    this.session?.remove(this);
  }
}

exports.PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE = PRDC_JSLAB_EDITOR_ARDUINO_LANGUAGE;
exports.PRDC_JSLAB_EDITOR_ARDUINO_DOCUMENT = PRDC_JSLAB_EDITOR_ARDUINO_DOCUMENT;
