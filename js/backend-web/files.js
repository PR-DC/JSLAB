/**
 * @file JSLAB browser files services
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TEXT } = require('../other-shared/text');
const { PRDC_JSLAB_EXECUTION } = require('../sandbox/jslab-execution');
const { PRDC_JSLAB_SVG_TO_PDF } = require('../other-shared/svg-to-pdf');
const browser_path = require('./node-compatibility');
const { Minimatch } = require('minimatch');

var WORKSPACE_ROOT = '/workspace';

/**
 * Class for web fs.
 */
class PRDC_JSLAB_WEB_FS {

  /**
   * Initializes the web fs instance.
   */
  constructor() {
    this.mode = 'memory';
    this.opfs_root = null;
    this.workspace_dir = null;
    this.memory_files = new Map();
    this.memory_dirs = new Set([WORKSPACE_ROOT]);
    this.append_jobs = new Map();
    this._write_snapshots = new WeakMap();
    this.write_jobs = new Map();
    this.workspace_revision = 0;
  }

  /**
   * Initializes the storage backend.
   * @returns {Promise<this>}
   */
  async init() {
    if(globalThis.navigator &&
        globalThis.navigator.storage &&
        typeof globalThis.navigator.storage.getDirectory == 'function') {
      try {
        this.opfs_root = await globalThis.navigator.storage.getDirectory();
        this.workspace_dir = await this.opfs_root.getDirectoryHandle('workspace', { create: true });
        this.mode = 'opfs';
        await this._hydrateCacheFromOpfs();
      } catch(err) {
        this.opfs_root = null;
        this.workspace_dir = null;
        this.mode = 'memory';
      }
    }
    return this;
  }

  /**
   * Refreshes the synchronous cache from the active storage backend.
   * @returns {Promise<this>}
   */
  async refresh() {
    if(this.mode == 'opfs' && this.workspace_dir) {
      const revision = this.workspace_revision;
      await this.flushWrites();
      await this._hydrateCacheFromOpfs(revision);
    }
    return this;
  }

  /**
   * Returns a human-readable storage mode label.
   * @returns {string}
   */
  getModeLabel() {
    return this.mode == 'opfs' ? 'Persistent browser storage' : 'Ephemeral memory storage';
  }

  /**
   * Normalizes a virtual workspace path.
   * @param {string} virtual_path
   * @returns {string}
   */
  normalizePath(virtual_path) {
    var path = String(virtual_path || '').replace(/\\/g, '/').trim();
    if(!path.length || path == '/' || path == '/workspace' || path == 'workspace') {
      return WORKSPACE_ROOT;
    }
    if(path.startsWith('workspace/')) {
      path = '/' + path;
    }
    if(!path.startsWith('/')) {
      path = WORKSPACE_ROOT + '/' + path.replace(/^\/+/, '');
    }
    if(!path.startsWith(WORKSPACE_ROOT + '/')) {
      path = WORKSPACE_ROOT + '/' + path.replace(/^\/+/, '');
    }
    const relative = browser_path.normalize(path.slice(WORKSPACE_ROOT.length));
    return relative === '/' ? WORKSPACE_ROOT : WORKSPACE_ROOT + relative;
  }

  /**
   * Joins a base virtual directory with a relative path.
   * @param {string} base_path
   * @param {string} relative_path
   * @returns {string}
   */
  join(base_path, relative_path) {
    var base = this.normalizePath(base_path);
    var rel = String(relative_path || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if(!rel.length) {
      return base;
    }
    return this.normalizePath(base + '/' + rel);
  }

  /**
   * Resolves one stored file path with Windows-like case-insensitive fallback.
   * @param {string} virtual_path
   * @returns {string}
   */
  _resolveStoredFilePath(virtual_path) {
    var normalized = this.normalizePath(virtual_path);
    var lower_path;
    var stored_path;
    if(this.memory_files.has(normalized)) {
      return normalized;
    }
    lower_path = normalized.toLowerCase();
    for(stored_path of this.memory_files.keys()) {
      if(stored_path.toLowerCase() == lower_path) {
        return stored_path;
      }
    }
    return '';
  }

  /**
   * Resolves one stored directory path with Windows-like case-insensitive fallback.
   * @param {string} virtual_path
   * @returns {string}
   */
  _resolveStoredDirectoryPath(virtual_path) {
    var normalized = this.normalizePath(virtual_path);
    var lower_path;
    var stored_path;
    if(this.memory_dirs.has(normalized)) {
      return normalized;
    }
    lower_path = normalized.toLowerCase();
    for(stored_path of this.memory_dirs.values()) {
      if(stored_path.toLowerCase() == lower_path) {
        return stored_path;
      }
    }
    return '';
  }

  /**
   * Writes a text file.
   * @param {string} virtual_path
   * @param {string} text
   * @returns {Promise<void>}
   */
  async writeTextFile(virtual_path, text) {
    var encoder = new TextEncoder();
    await this.writeBytes(virtual_path, encoder.encode(String(text)));
  }

  /**
   * Opens a workspace transcript for ordered append writes.
   * @param {string} virtual_path Transcript path.
   * @returns {Object} Writable stream used by the Command Window.
   */
  createAppendTextStream(virtual_path) {
    const filename = this._resolveStoredFilePath(virtual_path) || this.normalizePath(virtual_path);
    if(this.existsDirectorySync(filename) || !this.existsDirectorySync(this.dirname(filename))) {
      throw new Error('Cannot open diary file: ' + filename);
    }
    const encoder = new TextEncoder();
    let on_error, observed;
    const stream = {
      destroyed: false,
      writableEnded: false,
      on: (event, callback) => {
        if(event === 'error') on_error = callback;
      },
      write: text => {
        if(stream.writableEnded || stream.destroyed) return false;
        const bytes = encoder.encode(text);
        const path = this._resolveStoredFilePath(filename) || filename;
        const previous = this.memory_files.get(path)?.data;
        if(!bytes.length && previous) return true;
        const offset = previous?.length ?? 0;
        const length = offset + bytes.length;
        const reuse = previous?.byteOffset === 0 && previous.buffer.byteLength >= length;
        const backing = reuse ? previous.buffer : new ArrayBuffer(Math.max(length, offset * 2));
        // Earlier snapshots keep their own lengths; append only beyond their last byte.
        const data = new Uint8Array(backing, 0, length);
        if(!reuse && previous) data.set(previous);
        data.set(bytes, offset);
        this._cacheBytes(path, data, false);
        if(this.mode !== 'opfs') return true;
        const pending = this._scheduleWrite(path, data, 'append');
        if(pending === observed) return true;
        observed = pending;
        const job = pending.catch(error => {
          stream.destroyed = true;
          on_error?.(error);
        }).finally(() => {
          if(this.append_jobs.get(filename) === job) this.append_jobs.delete(filename);
        });
        this.append_jobs.set(filename, job);
        return true;
      },
      end: () => { stream.writableEnded = true; }
    };
    stream.write('');
    return stream;
  }

  /**
   * Reads a text file.
   * @param {string} virtual_path
   * @returns {Promise<string>}
   */
  async readTextFile(virtual_path) {
    var decoder = new TextDecoder();
    return decoder.decode(await this.readBytes(virtual_path));
  }

  /**
   * Writes bytes to a file path.
   * @param {string} virtual_path
   * @param {Uint8Array|ArrayBuffer} bytes
   * @returns {Promise<void>}
   */
  async writeBytes(virtual_path, bytes) {
    var { path, data } = this._cacheBytes(virtual_path, bytes);
    if(this.mode == 'opfs') {
      await this._scheduleWrite(path, data);
      return;
    }
  }

  /**
   * Reads a current file snapshot from the backing workspace, if present.
   * @param {string} virtual_path Workspace path.
   * @returns {Promise<Uint8Array|undefined>} File bytes or undefined for a missing file.
   */
  async readFileSnapshot(virtual_path) {
    const path = this._resolveStoredFilePath(virtual_path) || this.normalizePath(virtual_path);
    if(this.mode !== 'opfs') return this.existsFileSync(path) ? this.readBytesSync(path) : undefined;
    await Promise.all(this._pendingStorageOperations([path]));
    return this._readOpfsSnapshot(path);
  }

  /**
   * Opens a Blob for slicing a scientific file without reading its entire OPFS contents.
   * @param {string} virtual_path Workspace path.
   * @returns {Promise<Blob>} File or cached in-memory bytes.
   */
  async openFileBlob(virtual_path) {
    const path = this._resolveStoredFilePath(virtual_path) || this.normalizePath(virtual_path);
    if(this.mode === 'opfs') {
      await Promise.all(this._pendingStorageOperations([path]));
      return (await this._getFileHandle(path, false)).getFile();
    }
    const entry = this.memory_files.get(path);
    if(!entry) throw new Error(/* lang-fixed */ 'File not found: ' + path);
    return new Blob([entry.data]);
  }

  /**
   * Reads a bounded byte range without copying the rest of the file.
   * @param {string} virtual_path Workspace path.
   * @param {number} offset Starting byte offset.
   * @param {number} count Maximum bytes to return.
   * @returns {Promise<Object>} Current file size and selected bytes.
   */
  async readFileRange(virtual_path, offset, count) {
    if(!Number.isSafeInteger(offset) || !Number.isSafeInteger(count) || offset < 0 || count < 0 ||
        !Number.isSafeInteger(offset + count)) throw new RangeError('Invalid workspace file range');
    const path = this._resolveStoredFilePath(virtual_path) || this.normalizePath(virtual_path);
    if(this.mode === 'opfs') {
      await Promise.all(this._pendingStorageOperations([path]));
      const file = await (await this._getFileHandle(path, false)).getFile();
      const bytes = count ? new Uint8Array(await file.slice(offset, offset + count).arrayBuffer()) : new Uint8Array(0);
      return { size: file.size, bytes };
    }
    const stored = this.memory_files.get(path)?.data;
    if(!stored) throw new Error('File not found: ' + path);
    return { size: stored.length, bytes: stored.slice(offset, offset + count) };
  }

  /**
   * Reads file bytes directly from OPFS.
   * @param {string} path Workspace path.
   * @returns {Promise<Uint8Array|undefined>} Stored bytes or undefined.
   */
  async _readOpfsSnapshot(path) {
    try {
      const file = await (await this._getFileHandle(path, false)).getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch(error) {
      if(error.name !== 'NotFoundError') throw error;
    }
  }

  /**
   * Replaces a file snapshot and publishes the workspace cache after persistence succeeds.
   * @param {string} virtual_path Workspace path.
   * @param {Uint8Array} bytes New file contents.
   * @param {Uint8Array|undefined} expected Previously opened or written snapshot.
   * @returns {Promise<void>} Completion of the replacement.
   */
  async replaceFileSnapshot(virtual_path, bytes, expected) {
    const path = this._resolveStoredFilePath(virtual_path) || this.normalizePath(virtual_path);
    const replace = async () => {
      const previous = this.mode === 'opfs' ? await this._readOpfsSnapshot(path) :
        (this.existsFileSync(path) ? this.readBytesSync(path) : undefined);
      if(previous?.length !== expected?.length || previous?.some((byte, index) => byte !== expected[index])) {
        throw new Error('Workspace file changed after it was opened: ' + path);
      }
      if(this.mode === 'opfs') {
        try {
          await this._persistBytesToOpfs(path, bytes);
        } catch(error) {
          if(!previous) await this._deleteStoredPath(path).catch(() => {});
          throw error;
        }
      }
      this._cacheBytes(path, bytes);
    };
    if(this.mode === 'opfs') return this._scheduleStorageOperation([path], replace);
    return replace();
  }

  /**
   * Updates a file atomically through an OPFS writable stream with retained data.
   * @param {string} virtual_path Workspace file path.
   * @param {Object} change New length, patches, and file ranges seen by the codec.
   * @returns {Promise<void>} Completion of the update.
   */
  async patchFileRanges(virtual_path, { size, patches, reads, expectedSize, modified }) {
    const path = this._resolveStoredFilePath(virtual_path) || this.normalizePath(virtual_path);
    if(this.mode !== 'opfs' || !Number.isSafeInteger(expectedSize) || expectedSize < 0 ||
        !Number.isSafeInteger(size) || size < expectedSize ||
        patches.some(({ position, data }) => !Number.isSafeInteger(position) || position < 0 || position + data.length > size) ||
        reads.some(({ position, data }) => !Number.isSafeInteger(position) || position < 0 || position + data.length > expectedSize)) {
      throw new Error(/* lang-fixed */ 'Invalid workspace file patch');
    }
    const cached = this.memory_files.get(path);
    await this._scheduleStorageOperation([path], async () => {
      const handle = await this._getFileHandle(path, false);
      const output = await handle.createWritable({ keepExistingData: true, mode: 'exclusive' });
      try {
        const previous = await handle.getFile();
        const conflict = () => new Error(/* lang-fixed */ 'Workspace file changed after it was opened: ' + path);
        if(previous.size !== expectedSize || previous.lastModified !== modified) throw conflict();
        let use_cache = cached?.data.length === expectedSize;
        for(const { position, data } of reads) {
          const current = new Uint8Array(await previous.slice(position, position + data.length).arrayBuffer());
          if(current.length !== data.length || current.some((byte, index) => byte !== data[index])) throw conflict();
          if(use_cache && data.some((byte, index) => byte !== cached.data[position + index])) use_cache = false;
        }
        const updated = new Uint8Array(size);
        updated.set(use_cache ? cached.data : new Uint8Array(await previous.arrayBuffer()));
        await output.truncate(size);
        for(const { position, data } of patches) {
          await output.write({ type: 'write', position, data });
          updated.set(data, position);
        }
        await output.close();
        // Synchronous workspace writes can publish a newer cache entry before their queued write runs.
        if(this.memory_files.get(path) === cached) this._cacheBytes(path, updated, false);
      } catch(error) {
        await output.abort().catch(() => {});
        throw error;
      }
    });
  }

  /**
   * Reads bytes from a file path.
   * @param {string} virtual_path
   * @returns {Promise<Uint8Array>}
   */
  async readBytes(virtual_path) {
    var path = this._resolveStoredFilePath(virtual_path) || this.normalizePath(virtual_path);
    var cached_entry = this.memory_files.get(path);
    if(cached_entry) {
      return Uint8Array.from(cached_entry.data);
    }

    if(this.mode == 'opfs') {
      await Promise.allSettled(this._pendingStorageOperations([path]));
      const current = this.memory_files.get(path);
      if(current) return Uint8Array.from(current.data);
      const revision = this.workspace_revision;
      var file_handle = await this._getFileHandle(path, false);
      var file = await file_handle.getFile();
      var bytes = new Uint8Array(await file.arrayBuffer());
      if(this.workspace_revision === revision) {
        this._ensureMemoryDirectory(this.dirname(path));
        this.workspace_revision++;
        this.memory_files.set(path, {
          data: Uint8Array.from(bytes),
          lastModified: file.lastModified || Date.now()
        });
      }
      return Uint8Array.from(bytes);
    }

    throw new Error('File not found: ' + path);
  }

  /**
   * Imports selected browser files into the workspace.
   * @param {FileList|Array<File>} files
   * @param {string} base_dir
   * @param {AbortSignal} [signal] Lifetime of the selection.
   * @returns {Promise<Array<Object>>}
   */
  async importFiles(files, base_dir, signal) {
    var imported = [];
    var target_dir = this.normalizePath(base_dir || WORKSPACE_ROOT);
    var list = Array.from(files || []);

    for(var file of list) {
      signal?.throwIfAborted();
      var relative_path = file.webkitRelativePath || file.name;
      var virtual_path = this.join(target_dir, relative_path);
      await this._writeImportedFile(virtual_path, file, signal);
      imported.push({
        name: this.basename(virtual_path),
        path: virtual_path,
        size: file.size || 0,
        lastModified: file.lastModified || Date.now()
      });
    }

    return imported;
  }

  /**
   * Imports file handles into the workspace.
   * @param {Array<FileSystemFileHandle>} handles
   * @param {string} base_dir
   * @param {AbortSignal} [signal] Lifetime of the selection.
   * @returns {Promise<Array<Object>>}
   */
  async importFileHandles(handles, base_dir, signal) {
    var imported = [];
    var target_dir = this.normalizePath(base_dir || WORKSPACE_ROOT);
    var list = Array.from(handles || []);

    for(var handle of list) {
      signal?.throwIfAborted();
      if(!handle || handle.kind != 'file') {
        continue;
      }
      var file = await PRDC_JSLAB_EXECUTION.waitForOperation(handle.getFile(), signal, Promise);
      signal?.throwIfAborted();
      var virtual_path = this.join(target_dir, handle.name || file.name);
      await this._writeImportedFile(virtual_path, file, signal);
      imported.push({
        name: this.basename(virtual_path),
        path: virtual_path,
        size: file.size || 0,
        lastModified: file.lastModified || Date.now()
      });
    }

    return imported;
  }

  /**
   * Imports one directory handle into the workspace.
   * @param {FileSystemDirectoryHandle} handle
   * @param {string} base_dir
   * @param {AbortSignal} [signal] Lifetime of the selection.
   * @returns {Promise<Array<Object>>}
   */
  async importDirectoryHandle(handle, base_dir, signal) {
    var imported = [];
    var root_dir;

    if(!handle || handle.kind != 'directory') {
      return imported;
    }

    signal?.throwIfAborted();
    root_dir = this.join(base_dir || WORKSPACE_ROOT, handle.name || 'folder');
    this.makeDirectorySync(root_dir);
    await this._importDirectoryEntries(handle, root_dir, imported, signal);
    return imported;
  }

  /**
   * Lists the workspace as a flat sorted entry set.
   * @returns {Promise<Array<Object>>}
   */
  async listWorkspace() {
    var entries = this.listWorkspaceSync();

    entries.sort(function(a, b) {
      if(a.kind != b.kind) {
        return a.kind == 'directory' ? -1 : 1;
      }
      return a.path.localeCompare(b.path);
    });
    return entries;
  }

  /**
   * Returns the parent directory for a virtual path.
   * @param {string} virtual_path
   * @returns {string}
   */
  dirname(virtual_path) {
    var path = this.normalizePath(virtual_path);
    if(path == WORKSPACE_ROOT) {
      return WORKSPACE_ROOT;
    }
    var idx = path.lastIndexOf('/');
    if(idx <= 0) {
      return WORKSPACE_ROOT;
    }
    return path.slice(0, idx) || WORKSPACE_ROOT;
  }

  /**
   * Returns the basename for a virtual path.
   * @param {string} virtual_path
   * @returns {string}
   */
  basename(virtual_path) {
    var path = this.normalizePath(virtual_path);
    if(path == WORKSPACE_ROOT) {
      return 'workspace';
    }
    var idx = path.lastIndexOf('/');
    return idx >= 0 ? path.slice(idx + 1) : path;
  }

  /**
   * Returns true if a file path exists.
   * @param {string} virtual_path
   * @returns {Promise<boolean>}
   */
  async existsFile(virtual_path) {
    return this.existsFileSync(virtual_path);
  }

  /**
   * Reads bytes synchronously from the in-memory cache.
   * @param {string} virtual_path
   * @returns {Uint8Array}
   */
  readBytesSync(virtual_path) {
    var path = this._resolveStoredFilePath(virtual_path) || this.normalizePath(virtual_path);
    var entry = this.memory_files.get(path);
    if(!entry) {
      throw new Error('File not found: ' + path);
    }
    return Uint8Array.from(entry.data);
  }

  /**
   * Matches a workspace wildcard against cached file paths.
   * @param {string} pattern Absolute workspace pattern.
   * @returns {string[]} Matching files.
   */
  globFilesSync(pattern) {
    const matcher = new Minimatch(pattern, { platform: 'linux', nocomment: true, nonegate: true });
    return Array.from(this.memory_files.keys()).filter(path => matcher.match(path));
  }

  /**
   * Validates access and prepares a binary file in the workspace cache.
   * @param {string} virtual_path File path.
   * @param {string} mode Access mode.
   * @returns {boolean} Whether a file was created or truncated.
   */
  prepareBinaryFileSync(virtual_path, mode) {
    const existing = this._resolveStoredFilePath(virtual_path);
    const path = existing || this.normalizePath(virtual_path);
    if(!['r', 'r+', 'w', 'w+', 'a', 'a+'].includes(mode) || this.existsDirectorySync(path) ||
        (!existing && (mode.startsWith('r') || !this.existsDirectorySync(this.dirname(path))))) {
      throw new Error(/* lang-fixed */ 'Cannot open binary file: ' + path);
    }
    if(existing && !mode.startsWith('w')) return false;
    this.writeBytesSync(path, new Uint8Array());
    return true;
  }

  /**
   * Reads a bounded slice of cached bytes for the synchronous workspace bridge.
   * @param {string} virtual_path File path.
   * @param {number} offset Starting byte.
   * @param {number} count Requested bytes.
   * @returns {string} Slice serialized for the worker bridge.
   */
  readBinaryRangeSync(virtual_path, offset, count) {
    const path = this._resolveStoredFilePath(virtual_path);
    if(!path) throw new Error(/* lang-fixed */ 'Binary file is no longer available');
    if(!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(count) || count < 0) {
      throw new RangeError(/* lang-fixed */ 'Invalid binary file range');
    }
    const bytes = this.memory_files.get(path).data.subarray(offset, offset + Math.min(count, 8192));
    return JSON.stringify(Array.from(bytes));
  }

  /**
   * Writes bytes to a cached file and queues persistence through the normal file service.
   * @param {string} virtual_path File path.
   * @param {Uint8Array} bytes Bytes to write.
   * @param {number} offset Starting byte, or -1 to append.
   * @returns {number} Starting byte used for the write.
   */
  writeBinaryRangeSync(virtual_path, bytes, offset) {
    const path = this._resolveStoredFilePath(virtual_path);
    if(!path) throw new Error(/* lang-fixed */ 'Binary file is no longer available');
    const previous = this.memory_files.get(path).data;
    if(offset === -1) offset = previous.length;
    if(!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(offset + bytes.length)) {
      throw new RangeError(/* lang-fixed */ 'Invalid binary file range');
    }
    const length = Math.max(previous.length, offset + bytes.length);
    // Pending snapshots can share capacity for appends, because their lengths stay fixed.
    const reuse = offset >= previous.length && previous.byteOffset === 0 && previous.buffer.byteLength >= length;
    const backing = reuse ? previous.buffer : new ArrayBuffer(offset >= previous.length ? Math.max(length, previous.length * 2) : length);
    const data = new Uint8Array(backing, 0, length);
    if(!reuse) data.set(previous);
    data.set(bytes, offset);
    this._writeBytesSync(path, data, false);
    return offset;
  }

  /**
   * Reads a text file synchronously from the in-memory cache.
   * @param {string} virtual_path
   * @returns {string}
   */
  readTextFileSync(virtual_path) {
    var decoder = new TextDecoder();
    return decoder.decode(this.readBytesSync(virtual_path));
  }

  /**
   * Writes bytes synchronously to the in-memory cache and schedules persistence.
   * @param {string} virtual_path
   * @param {Uint8Array|ArrayBuffer} bytes
   * @returns {boolean} Whether the write created a file entry.
   */
  writeBytesSync(virtual_path, bytes) {
    return this._writeBytesSync(virtual_path, bytes, true);
  }

  /**
   * Updates cached workspace bytes and queues persistence to the origin-private filesystem.
   * @param {string} virtual_path Workspace file path.
   * @param {Uint8Array} bytes File contents.
   * @param {boolean} copy Whether to copy the supplied bytes before caching them.
   * @returns {void} No result is returned.
   */
  _writeBytesSync(virtual_path, bytes, copy) {
    const { path, data, created } = this._cacheBytes(virtual_path, bytes, copy);
    if(this.mode == 'opfs') {
      const previous = this.write_jobs.get(path);
      const pending = this._scheduleWrite(path, data, 'overwrite');
      if(pending !== previous) void pending.catch(error => console.error(error));
    }
    return created;
  }

  /**
   * Writes a text file synchronously to the in-memory cache and schedules persistence.
   * @param {string} virtual_path
   * @param {string} text
   * @returns {boolean} Whether the write created a file entry.
   */
  writeTextFileSync(virtual_path, text) {
    var encoder = new TextEncoder();
    return this.writeBytesSync(virtual_path, encoder.encode(String(text)));
  }

  /**
   * Returns true if a cached file exists.
   * @param {string} virtual_path
   * @returns {boolean}
   */
  existsFileSync(virtual_path) {
    return !!this._resolveStoredFilePath(virtual_path);
  }

  /**
   * Returns true if a cached directory exists.
   * @param {string} virtual_path
   * @returns {boolean}
   */
  existsDirectorySync(virtual_path) {
    return !!this._resolveStoredDirectoryPath(virtual_path);
  }

  /**
   * Gets cached metadata for a workspace entry without reading file contents.
   * @param {string} virtual_path Workspace path.
   * @returns {Object|undefined} Size, modification time and directory flag, if the entry exists.
   */
  statSync(virtual_path) {
    const entry = this.memory_files.get(this._resolveStoredFilePath(virtual_path));
    if(entry) return { size: entry.data.length, mtimeMs: entry.lastModified, isdir: false };
    if(this.existsDirectorySync(virtual_path)) return { size: 0, isdir: true };
  }

  /**
   * Creates a directory synchronously in the cache and schedules persistence.
   * @param {string} virtual_path
   * @returns {void}
   */
  makeDirectorySync(virtual_path) {
    var path = this.normalizePath(virtual_path);
    this.workspace_revision++;
    this._ensureMemoryDirectory(path);
    if(this.mode == 'opfs') {
      this._scheduleStorageOperation([path], () => this._getDirectoryHandle(path, true)).catch(function(err) {
        console.error(err);
      });
    }
  }

  /**
   * Removes a cached file or directory and schedules persistence.
   * @param {string} virtual_path File or directory to remove.
   * @param {boolean} [include_details=false] Whether to describe the removed path and its scope.
   * @returns {boolean|Object} Removal result or the resolved path and whether descendants need evicting.
   */
  removeSync(virtual_path, include_details = false) {
    if(typeof virtual_path !== 'string' || !virtual_path.trim()) return false;
    var normalized = this.normalizePath(virtual_path);
    var path = this._resolveStoredFilePath(normalized) ||
      this._resolveStoredDirectoryPath(normalized) ||
      normalized;
    const directory = this.memory_dirs.has(path);
    const result = include_details ? { path, recursive: directory || !this.memory_files.has(path) } : true;
    this.workspace_revision++;
    if(path == WORKSPACE_ROOT) {
      this.memory_files.clear();
      this.memory_dirs = new Set([WORKSPACE_ROOT]);
      if(this.mode == 'opfs') {
        this._scheduleStorageOperation([path], () => this._clearOpfsWorkspace()).catch(function(err) {
          console.error(err);
        });
      }
      return result;
    }

    this.memory_files.delete(path);
    if(directory) {
      this.memory_dirs.delete(path);
      const prefix = path + '/';
      for(const file_path of this.memory_files.keys()) {
        if(file_path.startsWith(prefix)) this.memory_files.delete(file_path);
      }
      for(const dir_path of this.memory_dirs) {
        if(dir_path.startsWith(prefix)) this.memory_dirs.delete(dir_path);
      }
    }

    if(this.mode == 'opfs') {
      this._scheduleStorageOperation([path], () => this._deleteStoredPath(path)).catch(function(err) {
        console.error(err);
      });
    }
    return result;
  }

  /**
   * Copies a cached file synchronously and schedules persistence.
   * @param {string} source_path
   * @param {string} destination_path
   * @returns {boolean}
   */
  copyFileSync(source_path, destination_path) {
    var source = this._resolveStoredFilePath(source_path) || this.normalizePath(source_path);
    if(!this.memory_files.has(source) || this.existsDirectorySync(destination_path)) {
      return false;
    }
    this.writeBytesSync(destination_path, this.memory_files.get(source).data);
    return true;
  }

  /**
   * Moves a cached file and retains the original on disk until its replacement is written.
   * @param {string} source_path Source workspace file.
   * @param {string} destination_path Destination workspace file.
   * @returns {boolean} Whether the move was accepted by the workspace cache.
   */
  moveFileSync(source_path, destination_path) {
    const source = this._resolveStoredFilePath(source_path);
    if(!source || this.existsDirectorySync(destination_path)) return false;
    const destination = this._resolveStoredFilePath(destination_path) || this.normalizePath(destination_path);
    if(source === destination) return true;

    const entry = this.memory_files.get(source);
    const old_destination = this.memory_files.get(destination);
    const { data } = this._cacheBytes(destination, entry.data);
    const moved_entry = this.memory_files.get(destination);
    this.memory_files.delete(source);
    if(this.mode === 'opfs') {
      const job = this._scheduleStorageOperation([source, destination], async () => {
        try {
          await this._persistBytesToOpfs(destination, data);
        } catch(error) {
          if(!this.memory_files.has(source) &&
              this._pendingStorageOperations([source]).every(pending => pending === job)) {
            this.memory_files.set(source, entry);
            this.workspace_revision++;
          }
          if(this.memory_files.get(destination) === moved_entry) {
            if(old_destination) this.memory_files.set(destination, old_destination);
            else this.memory_files.delete(destination);
            this.workspace_revision++;
          }
          throw error;
        }
        if(!this.memory_files.has(source)) {
          await this._deleteStoredPath(source);
        }
      });
      job.catch(error => console.error(error));
    }
    return true;
  }

  /**
   * Returns a synchronous directory listing from the cache.
   * @param {string} virtual_path
   * @param {Object} [options]
   * @returns {Array}
   */
  readDirSync(virtual_path, options) {
    var normalized = this._resolveStoredDirectoryPath(virtual_path) ||
      this.normalizePath(virtual_path);
    if(!this.existsDirectorySync(normalized)) {
      throw new Error('Directory not found: ' + normalized);
    }

    var with_file_types = !!options?.withFileTypes;
    const with_metadata = !!options?.withMetadata;
    var children = new Map();
    var prefix = normalized == WORKSPACE_ROOT ? WORKSPACE_ROOT + '/' : normalized + '/';

    [...this.memory_dirs].forEach((dir_path) => {
      if(dir_path == normalized || !dir_path.startsWith(prefix)) {
        return;
      }
      var relative = dir_path.slice(prefix.length);
      if(relative.includes('/')) {
        return;
      }
      children.set(relative, { kind: 'directory' });
    });

    this.memory_files.forEach((entry, file_path) => {
      if(!file_path.startsWith(prefix)) {
        return;
      }
      var relative = file_path.slice(prefix.length);
      if(relative.includes('/')) {
        return;
      }
      children.set(relative, with_metadata ?
        { kind: 'file', size: entry.data.length, mtimeMs: entry.lastModified } : { kind: 'file' });
    });

    var names = [...children.keys()].sort();
    if(with_metadata) {
      return names.map(name => {
        const entry = children.get(name);
        return { name, size: entry.size ?? 0, mtimeMs: entry.mtimeMs, isdir: entry.kind === 'directory' };
      });
    }
    if(!with_file_types) {
      return names;
    }
    return names.map(function(name) {
      var kind = children.get(name).kind;
      return {
        name: name,
        isDirectory: function() {
          return kind == 'directory';
        },
        isFile: function() {
          return kind == 'file';
        }
      };
    });
  }

  /**
   * Returns the cached workspace as a flat sorted entry set.
   * @returns {Array<Object>}
   */
  listWorkspaceSync() {
    var entries = [];
    this.memory_dirs.forEach((dir_path) => {
      if(dir_path != WORKSPACE_ROOT) {
        entries.push({
          kind: 'directory',
          name: this.basename(dir_path),
          path: dir_path
        });
      }
    });
    this.memory_files.forEach((entry, file_path) => {
      entries.push({
        kind: 'file',
        name: this.basename(file_path),
        path: file_path,
        size: entry.data.length,
        lastModified: entry.lastModified
      });
    });
    return entries;
  }

  /**
   * Recursively walks an OPFS directory.
   * @param {FileSystemDirectoryHandle} dir_handle
   * @param {string} current_path
   * @param {Array<Object>} out
   * @returns {Promise<void>}
   */
  async _walkDirectory(dir_handle, current_path, out) {
    for await (var [name, handle] of dir_handle.entries()) {
      var path = current_path + '/' + name;
      if(handle.kind == 'directory') {
        out.push({
          kind: 'directory',
          name: name,
          path: path
        });
        await this._walkDirectory(handle, path, out);
      } else {
        var file = await handle.getFile();
        out.push({
          kind: 'file',
          name: name,
          path: path,
          size: file.size,
          lastModified: file.lastModified
        });
      }
    }
  }

  /**
   * Recursively imports a browser directory handle into the workspace.
   * @param {FileSystemDirectoryHandle} dir_handle
   * @param {string} current_path
   * @param {Array<Object>} imported
   * @param {AbortSignal} [signal] Lifetime of the selection.
   * @returns {Promise<void>}
   */
  async _importDirectoryEntries(dir_handle, current_path, imported, signal) {
    const entries = dir_handle.entries();
    const wait = value => PRDC_JSLAB_EXECUTION.waitForOperation(value, signal, Promise);
    try {
      while(true) {
        signal?.throwIfAborted();
        const entry = await wait(entries.next());
        signal?.throwIfAborted();
        if(entry.done) return;
        const [name, handle] = entry.value;
        const path = this.join(current_path, name);
        if(handle.kind == 'directory') {
          this.makeDirectorySync(path);
          await this._importDirectoryEntries(handle, path, imported, signal);
        } else {
          const file = await wait(handle.getFile());
          await this._writeImportedFile(path, file, signal);
          imported.push({
            name: this.basename(path),
            path: path,
            size: file.size || 0,
            lastModified: file.lastModified || Date.now()
          });
        }
      }
    } catch(error) {
      // The iterator may queue return() behind an unfinished next().
      try { await wait(entries.return?.()); } catch{}
      throw error;
    }
  }

  /**
   * Reads a selected file and commits its content only while the import is live.
   * @param {string} path Workspace destination.
   * @param {File} file File selected by the picker.
   * @param {AbortSignal} [signal] Lifetime of the selection.
   * @returns {Promise<void>} File write completion.
   */
  async _writeImportedFile(path, file, signal) {
    signal?.throwIfAborted();
    const bytes = await PRDC_JSLAB_EXECUTION.waitForOperation(file.arrayBuffer(), signal, Promise);
    signal?.throwIfAborted();
    await this.writeBytes(path, new Uint8Array(bytes));
  }

  /**
   * Resolves a directory handle for the given virtual path.
   * @param {string} virtual_path
   * @param {boolean} create
   * @returns {Promise<FileSystemDirectoryHandle>}
   */
  async _getDirectoryHandle(virtual_path, create) {
    var path = this.normalizePath(virtual_path);
    var current = this.workspace_dir;
    var parts = path.split('/').filter(Boolean).slice(1);

    for(var part of parts) {
      current = await current.getDirectoryHandle(part, { create: !!create });
    }

    return current;
  }

  /**
   * Resolves a file handle for the given virtual path.
   * @param {string} virtual_path
   * @param {boolean} create
   * @returns {Promise<FileSystemFileHandle>}
   */
  async _getFileHandle(virtual_path, create) {
    var path = this.normalizePath(virtual_path);
    var dir_handle = await this._getDirectoryHandle(this.dirname(path), create);
    return await dir_handle.getFileHandle(this.basename(path), { create: !!create });
  }

  /**
   * Ensures an in-memory directory path exists.
   * @param {string} dir_path
   * @returns {void}
   */
  _ensureMemoryDirectory(dir_path) {
    var normalized = this.normalizePath(dir_path);
    var segments = normalized.split('/').filter(Boolean);
    var current = '';

    segments.forEach((segment) => {
      current += '/' + segment;
      this.memory_dirs.add(current);
    });
  }

  /**
   * Loads the OPFS workspace into a separate snapshot before replacing the cache.
   * @param {number} [revision] Cache revision that must still be current.
   * @returns {Promise<void>}
   */
  async _hydrateCacheFromOpfs(revision = this.workspace_revision) {
    const snapshot = { files: new Map(), dirs: new Set([WORKSPACE_ROOT]) };
    await this._hydrateDirectoryHandle(this.workspace_dir, WORKSPACE_ROOT, snapshot);
    if(this.workspace_revision === revision) {
      this.memory_files = snapshot.files;
      this.memory_dirs = snapshot.dirs;
      this.workspace_revision++;
    }
  }

  /**
   * Recursively hydrates the sync cache from OPFS handles.
   * @param {FileSystemDirectoryHandle} dir_handle
   * @param {string} current_path
   * @param {Object} snapshot Destination for the disk entries being read.
   * @returns {Promise<void>}
   */
  async _hydrateDirectoryHandle(dir_handle, current_path, snapshot) {
    for await (var [name, handle] of dir_handle.entries()) {
      var child_path = current_path + '/' + name;
      if(handle.kind == 'directory') {
        snapshot.dirs.add(child_path);
        await this._hydrateDirectoryHandle(handle, child_path, snapshot);
      } else {
        var file = await handle.getFile();
        snapshot.files.set(child_path, {
          data: new Uint8Array(await file.arrayBuffer()),
          lastModified: file.lastModified || Date.now()
        });
      }
    }
  }

  /**
   * Waits for data already queued for workspace storage before navigation.
   * @returns {Promise<void>} Completion of pending writes.
   */
  async flushWrites() {
    const results = await Promise.allSettled(new Set([...this.append_jobs.values(), ...this.write_jobs.values()]));
    const failure = results.find(result => result.status === 'rejected');
    if(failure) throw failure.reason;
  }

  /**
   * Finds pending storage operations that overlap the requested paths.
   * @param {string[]} paths Workspace paths affected by the operation.
   * @returns {Promise[]} Pending operations for those paths and their relatives.
   */
  _pendingStorageOperations(paths) {
    const pending = new Set();
    for(const [queued_path, job] of this.write_jobs) {
      if(paths.some(path => path === queued_path || path.startsWith(queued_path + '/') || queued_path.startsWith(path + '/'))) {
        pending.add(job);
      }
    }
    return [...pending];
  }

  /**
   * Orders persistent operations on intersecting paths, including whole-directory removals.
   * @param {string[]} paths Paths affected by the operation.
   * @param {Function} operation Storage operation to run.
   * @returns {Promise<*>} Operation completion.
   */
  _scheduleStorageOperation(paths, operation) {
    const pending = this._pendingStorageOperations(paths);
    // An intervening operation must see the snapshot as it stood when it was queued.
    for(const predecessor of pending) this._write_snapshots.delete(predecessor);
    const job = Promise.allSettled(pending).then(operation).finally(() => {
      for(const path of paths) {
        if(this.write_jobs.get(path) === job) this.write_jobs.delete(path);
      }
    });
    for(const path of paths) this.write_jobs.set(path, job);
    return job;
  }

  /**
   * Persists writes to the same file in the order in which they were made.
   * @param {string} path Workspace file path.
   * @param {Uint8Array} data File bytes.
   * @param {string} [coalesce_group] Write type that can replace a queued snapshot of the same type.
   * @returns {Promise<void>} Completion of the write.
   */
  _scheduleWrite(path, data, coalesce_group) {
    if(!coalesce_group) return this._scheduleStorageOperation([path], () => this._persistBytesToOpfs(path, data));
    const pending = this.write_jobs.get(path);
    const queued = this._write_snapshots.get(pending);
    if(queued?.group === coalesce_group) {
      queued.data = data;
      return pending;
    }
    const snapshot = { data, group: coalesce_group };
    const job = this._scheduleStorageOperation([path], () => {
      this._write_snapshots.delete(job);
      return this._persistBytesToOpfs(path, snapshot.data);
    });
    this._write_snapshots.set(job, snapshot);
    return job;
  }

  /**
   * Persists cached bytes to OPFS.
   * @param {string} virtual_path
   * @param {Uint8Array} data
   * @returns {Promise<void>}
   */
  async _persistBytesToOpfs(virtual_path, data) {
    var dir_handle = await this._getDirectoryHandle(this.dirname(virtual_path), true);
    var file_handle = await dir_handle.getFileHandle(this.basename(virtual_path), { create: true });
    var writable = await file_handle.createWritable();
    try {
      await writable.write(data);
      await writable.close();
    } catch(error) {
      try { await writable.abort(); } catch {}
      throw error;
    }
  }

  /**
   * Removes a file or directory from OPFS.
   * @param {string} virtual_path
   * @returns {Promise<void>}
   */
  async _removeFromOpfs(virtual_path) {
    var path = this.normalizePath(virtual_path);
    var parent_dir = await this._getDirectoryHandle(this.dirname(path), false);
    await parent_dir.removeEntry(this.basename(path), { recursive: true });
  }

  /**
   * Deletes a stored entry if it is still present.
   * @param {string} path Workspace file or directory.
   * @returns {Promise<void>}
   */
  async _deleteStoredPath(path) {
    try {
      await this._removeFromOpfs(path);
    } catch(error) {
      if(error.name !== 'NotFoundError') throw error;
    }
  }

  /**
   * Clears the OPFS workspace directory.
   * @returns {Promise<void>}
   */
  async _clearOpfsWorkspace() {
    for await (var [name] of this.workspace_dir.entries()) {
      await this.workspace_dir.removeEntry(name, { recursive: true });
    }
  }

  /**
   * Updates the common file cache before either persistence strategy runs.
   * @param {string} virtual_path Workspace path.
   * @param {Uint8Array|ArrayBuffer} bytes File content.
   * @param {boolean} [copy=true] Copy bytes unless the caller owns the buffer.
   * @returns {Object} Normalized path, bytes and whether the file entry is new.
   */
  _cacheBytes(virtual_path, bytes, copy = true) {
    var path = this.normalizePath(virtual_path);
    var dir_path = this.dirname(path);
    const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const data = copy ? Uint8Array.from(source) : source;
    const created = !this.memory_files.has(path);
    this._ensureMemoryDirectory(dir_path);
    this.workspace_revision++;
    this.memory_files.set(path, {
      data,
      lastModified: Date.now()
    });

    return { path, data, created };
  }

}

exports.PRDC_JSLAB_WEB_FS = PRDC_JSLAB_WEB_FS;


/**
 * Implements files services for the application host.
 */
class PRDC_JSLAB_WEB_FILES {

  /**
   * Connects host services to the owning application.
   * @param {Object} application Application host controller.
   */
  constructor(application) {
    this.application = application;
    this._local_save_handles = new WeakMap();
    this._file_input_dialogs = new WeakMap();
  }

  /**
   * Wires import pickers.
   * @returns {void}
   */
  _bindImportActions() {
    document.getElementById('file-browser-import-button').addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this._openFileBrowserImportMenu(event.currentTarget);
    });
    document.getElementById('file-browser-import-url-button').addEventListener('click', async () => {
      await this._promptImportUrl();
    });

    this.application.file_picker.addEventListener('change', async () => {
      await this._importSelection(this.application.file_picker.files);
    });

    this.application.folder_picker.addEventListener('change', async () => {
      await this._importSelection(this.application.folder_picker.files);
    });
  }

  /**
   * Wires modal dialog behavior.
   * @returns {void}
   */
  _bindBrowserFileActions() {
    var obj = this;
    if(this.application.file_browser_import_menu) {
      document.getElementById('file-browser-import-files-action').addEventListener('click', async function(e) {
        e.preventDefault();
        e.stopPropagation();
        await obj._importFilesFromPicker();
      });
      document.getElementById('file-browser-import-folder-action').addEventListener('click', async function(e) {
        e.preventDefault();
        e.stopPropagation();
        await obj._importFolderFromPicker();
      });
      document.addEventListener('click', function(e) {
        if(obj.application.file_browser_import_menu.style.display === 'none') {
          return;
        }
        if(!obj.application.file_browser_import_menu.contains(e.target) &&
            e.target.id != 'file-browser-import-button') {
          obj._hideFileBrowserImportMenu();
        }
      });
      document.addEventListener('keydown', function(e) {
        if(e.key == 'Escape') {
          obj._hideFileBrowserImportMenu();
        }
      });
      document.getElementById('file-browser').addEventListener('scroll', function() {
        obj._hideFileBrowserImportMenu();
      });
    }
  }

  /**
   * Imports files into the workspace.
   * @param {FileList|Array<File>} files
   * @returns {Promise<void>}
   */
  async _importSelection(files) {
    var imported = await this.application.fs.importFiles(files, '/workspace');
    this.application._appendCommandWindowMessage('system-in', '<span class="log">' + PRDC_JSLAB_TEXT.escapeHTML('Imported ' + imported.length + ' file(s) into browser storage.') + '</span>', 'Imported ' + imported.length + ' file(s) into browser storage.');
    await this.application._refreshWorkspaceList();
  }

  /**
   * Opens a prompt for importing one direct URL into the workspace.
   * @returns {Promise<boolean>}
   */
  async _promptImportUrl() {
    var result = await this.application.openInspectorInputDialog({
      title: this.application.language.currentString(542),
      fields: [{
        label: this.application.language.currentString(544),
        value: ''
      }],
      submit_label: this.application.language.currentString(552),
      hide_cancel: true
    });

    if(!result || !Array.isArray(result.values)) {
      return false;
    }

    if(!String(result.values[0] || '').trim().length) {
      return false;
    }

    await this._importFromUrl(result.values[0], {
      open_in_editor: false
    });
    return true;
  }

  /**
   * Builds a ready-to-use ?open=... share URL for the current web app.
   * @param {string} file_url
   * @returns {string}
   */
  _buildShareLink(file_url) {
    var url_text = String(file_url || '').trim();
    var base_url;
    var absolute_url;
    var share_url;

    if(!url_text.length) {
      return '';
    }

    absolute_url = new URL(url_text, globalThis.location.href).href;
    base_url = new URL(globalThis.location.href);
    base_url.search = '';
    base_url.hash = '';
    share_url = new URL(base_url.href);
    share_url.searchParams.append('open', absolute_url);
    return share_url.href;
  }

  /**
   * Copies text to the system clipboard with a DOM fallback for file:// mode.
   * @param {string} text
   * @returns {Promise<boolean>}
   */
  async _copyText(text) {
    var value = String(text || '');
    var textarea;
    var copied = false;

    if(!value.length) {
      return false;
    }

    if(globalThis.navigator &&
        globalThis.navigator.clipboard &&
        typeof globalThis.navigator.clipboard.writeText == 'function') {
      try {
        await globalThis.navigator.clipboard.writeText(value);
        return true;
      } catch{}
    }

    textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', 'readonly');
    textarea.style.position = 'fixed';
    textarea.style.left = '-10000px';
    textarea.style.top = '-10000px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();

    try {
      copied = document.execCommand('copy');
    } catch{
      copied = false;
    }

    document.body.removeChild(textarea);
    return copied === true;
  }

  /**
   * Imports a remote file URL into the workspace.
   * @param {string} file_url
   * @param {Object} [options]
   * @returns {Promise<(string|false)>}
   */
  async _importFromUrl(file_url, options) {
    var url_text = String(file_url || '').trim();
    var absolute_url;
    var response;
    var content_type;
    var content_disposition;
    var filename;
    var target_path;
    var bytes;
    var raw_error;
    var message;

    if(!url_text.length) {
      return false;
    }

    try {
      absolute_url = new URL(url_text, globalThis.location.href).href;
      response = await fetch(absolute_url, {
        mode: 'cors',
        credentials: 'omit'
      });

      if(!response.ok) {
        throw new Error('HTTP ' + response.status + ' ' + response.statusText);
      }

      content_type = String(response.headers.get('content-type') || '');
      content_disposition = String(response.headers.get('content-disposition') || '');
      filename = this._resolveImportedUrlFileName(absolute_url, content_disposition, content_type);
      target_path = this.application.fs.normalizePath('/workspace/' + filename);
      bytes = new Uint8Array(await response.arrayBuffer());

      await this.application.fs.writeBytes(target_path, bytes);
      await this.application._refreshWorkspaceList();

      this.application._appendCommandWindowMessage(
        'system-in',
        '<span class="log">' + PRDC_JSLAB_TEXT.escapeHTML(this.application.language.currentString(545) + ' ' + target_path) + '</span>',
        this.application.language.currentString(545) + ' ' + target_path
      );

      if(options && options.open_in_editor &&
          this._shouldOpenImportedFileInEditor(target_path, content_type)) {
        await this.application.windows._openEditorWindow(target_path);
      }

      return target_path;
    } catch(err) {
      raw_error = err && err.message ? err.message : String(err);
      message = this.application.language.currentString(546) + ' ' + raw_error;
      this.application.handleSandboxRuntimeLog(message, 'error');
      return false;
    }
  }

  /**
   * Infers a workspace filename for a remote import.
   * @param {string} file_url
   * @param {string} content_disposition
   * @param {string} content_type
   * @returns {string}
   */
  _resolveImportedUrlFileName(file_url, content_disposition, content_type) {
    var filename = '';
    var parsed_url;
    var path_parts;
    var match;

    if(typeof content_disposition == 'string' && content_disposition.length) {
      match = /filename\*=UTF-8''([^;]+)/i.exec(content_disposition);
      if(match && match[1]) {
        try {
          filename = decodeURIComponent(match[1]);
        } catch{
          filename = match[1];
        }
      }
      if(!filename.length) {
        match = /filename=\"?([^\";]+)\"?/i.exec(content_disposition);
        if(match && match[1]) {
          filename = match[1];
        }
      }
    }

    if(!filename.length) {
      try {
        parsed_url = new URL(file_url);
        path_parts = parsed_url.pathname.split('/').filter(function(part) {
          return part.length > 0;
        });
        filename = path_parts.length ? path_parts[path_parts.length - 1] : '';
      } catch{}
    }

    if(!filename.length) {
      filename = 'remote-file';
    }

    filename = filename.replace(/[?#].*$/, '').trim();
    filename = filename.replace(/[<>:\"/\\\\|?*]+/g, '-');
    if(!filename.length) {
      filename = 'remote-file';
    }

    if(filename.indexOf('.') < 0) {
      if(content_type.indexOf('javascript') > -1) {
        filename += '.js';
      } else if(content_type.indexOf('json') > -1) {
        filename += '.json';
      } else if(content_type.indexOf('html') > -1) {
        filename += '.html';
      } else if(content_type.indexOf('css') > -1) {
        filename += '.css';
      } else if(content_type.indexOf('markdown') > -1) {
        filename += '.md';
      } else if(content_type.indexOf('text/plain') > -1) {
        filename += '.txt';
      }
    }

    return filename;
  }

  /**
   * Returns true if an imported file should open in the editor automatically.
   * @param {string} file_path
   * @param {string} content_type
   * @returns {boolean}
   */
  _shouldOpenImportedFileInEditor(file_path, content_type) {
    var lower_path = String(file_path || '').toLowerCase();
    var allowed_extensions = [
      '.jsl', '.js', '.json', '.txt', '.md', '.html', '.css',
      '.xml', '.csv', '.ts', '.mjs', '.cjs', '.c', '.cpp', '.h', '.hpp', '.py'
    ];

    if(allowed_extensions.some(function(extension) {
      return lower_path.endsWith(extension);
    })) {
      return true;
    }

    return typeof content_type == 'string' && (
      content_type.startsWith('text/') ||
      content_type.indexOf('json') > -1 ||
      content_type.indexOf('javascript') > -1 ||
      content_type.indexOf('xml') > -1
    );
  }

  /**
   * Imports files requested through ?open=... query parameters.
   * @returns {Promise<void>}
   */
  async _handleStartupOpenUrls() {
    var params;
    var urls;
    var i;

    try {
      params = new URLSearchParams(globalThis.location.search || '');
    } catch{
      return;
    }

    urls = params.getAll('open').map(function(value) {
      return String(value || '').trim();
    }).filter(function(value) {
      return value.length > 0;
    });

    for(i = 0; i < urls.length; i++) {
      await this._importFromUrl(urls[i], {
        open_in_editor: true
      });
    }
  }

  /**
   * Opens the merged import menu under the import icon.
   * @param {HTMLElement} anchor
   * @returns {void}
   */
  _openFileBrowserImportMenu(anchor) {
    if(!this.application.file_browser_import_menu || !anchor) {
      return;
    }
    this.application._hideFileBrowserContextMenu();
    this.application._hideWorkspaceContextMenu();
    var rect = anchor.getBoundingClientRect();
    this.application.file_browser_import_menu.style.left = Math.round(rect.left) + 'px';
    this.application.file_browser_import_menu.style.top = Math.round(rect.bottom + 4) + 'px';
    this.application.file_browser_import_menu.style.display = 'block';
  }

  /**
   * Hides the merged import menu.
   * @returns {void}
   */
  _hideFileBrowserImportMenu() {
    if(this.application.file_browser_import_menu) {
      this.application.file_browser_import_menu.style.display = 'none';
    }
  }

  /**
   * Imports files through the browser picker.
   * @returns {Promise<void>}
   */
  async _importFilesFromPicker() {
    var result = false;
    this._hideFileBrowserImportMenu();
    if(this.application.runtime_info.supports_open_picker) {
      result = await this._showOpenDialog({
        title: this.application.language.currentString(598),
        buttonLabel: 'Import files',
        properties: ['openFile', 'multiSelections']
      });
    }
    if(!result) {
      this._openPicker(document.getElementById('file-picker'));
    }
  }

  /**
   * Imports one folder through the browser picker.
   * @returns {Promise<void>}
   */
  async _importFolderFromPicker() {
    var result = false;
    this._hideFileBrowserImportMenu();
    if(this.application.runtime_info.supports_directory_picker) {
      result = await this._showOpenDialog({
        title: this.application.language.currentString(599),
        buttonLabel: 'Import folder',
        properties: ['openDirectory']
      });
    }
    if(!result) {
      this._openPicker(document.getElementById('folder-picker'));
    }
  }

  /**
   * Resolves a default save extension from dialog options.
   * @param {Object} options
   * @param {string} default_path
   * @returns {string}
   */
  _getSaveDialogDefaultExtension(options, default_path) {
    var path_value = String(default_path || '');
    if(path_value.endsWith('.i.html')) {
      return '.i.html';
    }
    if(path_value.endsWith('.io.html')) {
      return '.io.html';
    }
    var base_name = path_value.split('/').pop() || '';
    var last_dot = base_name.lastIndexOf('.');
    if(last_dot > 0) {
      return base_name.slice(last_dot);
    }
    var filters = options && Array.isArray(options.filters) ? options.filters : [];
    for(var i = 0; i < filters.length; i++) {
      var extensions = filters[i] && Array.isArray(filters[i].extensions) ? filters[i].extensions : [];
      if(extensions.length && typeof extensions[0] == 'string' && extensions[0].length) {
        return '.' + extensions[0];
      }
    }
    return '';
  }

  /**
   * Resolves a local file name suggestion for browser save flows.
   * @param {string} file_path
   * @param {Object} [options]
   * @returns {string}
   */
  _sanitizeSaveDialogFileName(file_path, options) {
    var value = String(file_path || '').trim().replace(/\\/g, '/');
    if(value.includes('/')) {
      value = value.split('/').pop();
    }
    value = value.replace(/[:*?"<>|]/g, '_');
    if(!value.length) {
      value = 'file';
    }
    var ext = this._getSaveDialogDefaultExtension(options, file_path || value);
    if(ext && value.indexOf('.') < 0) {
      value += ext;
    }
    return value;
  }

  /**
   * Builds browser file picker types from dialog filters.
   * @param {Object} [options]
   * @returns {Array}
   */
  _getSaveDialogFileTypes(options) {
    var types = [];
    var filters = options && Array.isArray(options.filters) ? options.filters : [];
    filters.forEach(function(filter) {
      var extensions = filter && Array.isArray(filter.extensions) ? filter.extensions : [];
      var accept_extensions = [];
      extensions.forEach(function(extension) {
        var value = String(extension || '').trim();
        if(!value.length || value == '*') {
          return;
        }
        if(!value.startsWith('.')) {
          value = '.' + value;
        }
        accept_extensions.push(value);
      });
      if(accept_extensions.length) {
        types.push({
          description: filter && filter.name ? String(filter.name) : 'Files',
          accept: {
            'application/octet-stream': accept_extensions
          }
        });
      }
    });
    return types;
  }

  /**
   * Builds browser file picker types from open-dialog filters.
   * @param {Object} [options]
   * @returns {Array}
   */
  _getOpenDialogFileTypes(options) {
    return this._getSaveDialogFileTypes(options);
  }

  /**
   * Creates a local save target that owns its optional file handle.
   * @param {string} file_name
   * @param {FileSystemFileHandle|null} handle
   * @returns {Object}
   */
  _rememberLocalSaveTarget(file_name, handle) {
    const target = {
      canceled: false,
      filePath: this._sanitizeSaveDialogFileName(file_name)
    };
    if(handle) this._local_save_handles.set(target, handle);
    return target;
  }

  /**
   * Displays the browser save dialog and returns a local save target.
   * @param {Object} [options]
   * @param {AbortSignal} [signal] Lifetime of the save request.
   * @returns {Promise<Object|false>}
   */
  async _showSaveDialog(options, signal) {
    if(signal?.aborted) return false;
    var default_name = this._sanitizeSaveDialogFileName(
      options && options.defaultPath ? options.defaultPath : 'file.txt',
      options
    );

    if(this.application.runtime_info.supports_save_picker) {
      try {
        var picker_options = {
          suggestedName: default_name
        };
        var picker_types = this._getSaveDialogFileTypes(options);
        if(picker_types.length) {
          picker_options.types = picker_types;
        }
        var handle = await globalThis.showSaveFilePicker(picker_options);
        if(signal?.aborted) return false;
        return this._rememberLocalSaveTarget(handle && handle.name ? handle.name : default_name, handle);
      } catch(err) {
        if(signal?.aborted || err?.name === 'AbortError') {
          return false;
        }
        if(!err || (err.name != 'SecurityError' && err.name != 'NotAllowedError')) {
          console.warn(err);
        }
      }
    }

    return this._rememberLocalSaveTarget(default_name, null);
  }

  /**
   * Resolves a stored local save target entry.
   * @param {Object|string} target
   * @param {Object} [options]
   * @returns {Object|false}
   */
  _resolveLocalSaveTarget(target, options) {
    if(target && typeof target == 'object') {
      if(typeof target.filePath == 'string' && target.filePath.length) {
        return {
          name: this._sanitizeSaveDialogFileName(target.filePath, options),
          handle: this._local_save_handles.get(target) || null
        };
      }
    }
    if(typeof target == 'string' && target.length) {
      return {
        name: this._sanitizeSaveDialogFileName(target, options),
        handle: null
      };
    }
    return false;
  }

  /**
   * Displays the browser open dialog and imports the selected entries into workspace storage.
   * Returned paths point to workspace files/directories, not original OS paths.
   * @param {Object} [options]
   * @param {AbortSignal} [signal] Lifetime of the selection.
   * @returns {Promise<Array|false>}
   */
  async _showOpenDialog(options, signal) {
    if(signal?.aborted) return false;
    const revision = this.application.fs.workspace_revision;
    var props = options && Array.isArray(options.properties) ? options.properties : ['openFile'];
    var allow_directory = props.includes('openDirectory');
    var allow_file = props.includes('openFile') || !allow_directory;
    var allow_multi = props.includes('multiSelections');
    var imported = [];
    var result = [];
    var dir_handle;
    var file_handles;
    var imported_root_path = '';

    try {
      if(allow_directory && !allow_file && this.application.runtime_info.supports_directory_picker) {
        dir_handle = await globalThis.showDirectoryPicker({
          id: 'jslab-open-directory',
          mode: 'read'
        });
        imported = await this.application.fs.importDirectoryHandle(dir_handle, '/workspace', signal);
        imported_root_path = this.application.fs.join('/workspace', dir_handle && dir_handle.name ? dir_handle.name : 'folder');
      } else if(this.application.runtime_info.supports_open_picker) {
        file_handles = await globalThis.showOpenFilePicker({
          id: 'jslab-open-file',
          multiple: !!allow_multi,
          excludeAcceptAllOption: false,
          types: this._getOpenDialogFileTypes(options)
        });
        imported = await this.application.fs.importFileHandles(file_handles, '/workspace', signal);
      } else if(allow_directory && this.application.runtime_info.supports_directory_picker) {
        dir_handle = await globalThis.showDirectoryPicker({
          id: 'jslab-open-directory',
          mode: 'read'
        });
        imported = await this.application.fs.importDirectoryHandle(dir_handle, '/workspace', signal);
        imported_root_path = this.application.fs.join('/workspace', dir_handle && dir_handle.name ? dir_handle.name : 'folder');
      } else {
        const input = allow_directory ? this.application.folder_picker : this.application.file_picker;
        const files = await this._pickFiles(input, signal);
        imported = await this.application.fs.importFiles(files, '/workspace', signal);
        if(allow_directory && files[0]?.webkitRelativePath) {
          imported_root_path = this.application.fs.join('/workspace', files[0].webkitRelativePath.split('/')[0]);
        }
      }
    } catch(err) {
      if(signal?.aborted || err?.name === 'AbortError') {
        return false;
      }
      if(!err || (err.name != 'SecurityError' && err.name != 'NotAllowedError')) {
        console.warn(err);
      }
      return false;
    } finally {
      if(signal?.aborted && this.application.fs.workspace_revision !== revision) {
        await this.application._refreshWorkspaceList();
      }
    }

    if(signal?.aborted || !imported.length) {
      return false;
    }

    await this.application._refreshWorkspaceList();
    if(signal?.aborted) return false;
    if(imported_root_path.length) {
      return [imported_root_path];
    }
    imported.forEach(function(entry) {
      if(entry && entry.path) {
        result.push(entry.path);
      }
    });
    return result;
  }

  /**
   * Converts file payloads to a browser Blob.
   * @param {*} data
   * @param {Object} [options]
   * @returns {Blob}
   */
  _createSaveBlob(data, options) {
    var mime_type = options && typeof options.mimeType == 'string' && options.mimeType.length
      ? options.mimeType
      : 'application/octet-stream';
    if(typeof Blob != 'undefined' && data instanceof Blob) {
      return data;
    }
    if(typeof data == 'string') {
      return new Blob([data], { type: mime_type || 'text/plain;charset=utf-8' });
    }
    if(typeof ArrayBuffer != 'undefined' && data instanceof ArrayBuffer) {
      return new Blob([data], { type: mime_type });
    }
    if(typeof ArrayBuffer != 'undefined' && ArrayBuffer.isView(data)) {
      return new Blob([data], { type: mime_type });
    }
    return new Blob([String(data == null ? '' : data)], { type: mime_type });
  }

  /**
   * Triggers a browser download for the provided Blob.
   * @param {string} file_name
   * @param {Blob} blob
   * @returns {boolean}
   */
  _downloadBlob(file_name, blob) {
    var link = document.createElement('a');
    var url = globalThis.URL.createObjectURL(blob);
    link.href = url;
    link.download = this._sanitizeSaveDialogFileName(file_name);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function() {
      globalThis.URL.revokeObjectURL(url);
    }, 1000);
    return true;
  }

  /**
   * Saves a payload to local disk using a picker handle or download fallback.
   * @param {Object|string} target
   * @param {*} data
   * @param {Object} [options]
   * @param {AbortSignal} [signal] Lifetime of the save request.
   * @returns {Promise<boolean>}
   */
  async _saveLocalFile(target, data, options, signal) {
    if(signal?.aborted) return false;
    var entry = this._resolveLocalSaveTarget(target, options);
    if(!entry) {
      return false;
    }
    var blob = this._createSaveBlob(data, options);
    if(entry.handle && typeof entry.handle.createWritable == 'function') {
      let writable;
      const wait = operation => PRDC_JSLAB_EXECUTION.waitForOperation(operation, signal, Promise);
      const abort = async stream => {
        try {
          await stream?.abort();
        } catch(error) {
          if(!signal?.aborted) console.warn(error);
        }
      };
      try {
        const opening = Promise.resolve(entry.handle.createWritable()).then(stream => {
          if(signal?.aborted) void abort(stream);
          else writable = stream;
        });
        await wait(opening);
        signal?.throwIfAborted();
        await wait(writable.write(blob));
        signal?.throwIfAborted();
        await writable.close();
        return true;
      } catch(err) {
        await wait(abort(writable));
        if(!signal?.aborted) console.warn(err);
      }
    }
    return !signal?.aborted && this._downloadBlob(entry.name, blob);
  }

  /**
   * Saves a payload to local disk without opening a picker.
   * @param {string} file_path
   * @param {*} data
   * @param {Object} [options]
   * @returns {boolean}
   */
  _downloadLocalFileSync(file_path, data, options) {
    var entry = this._resolveLocalSaveTarget(file_path, options);
    if(!entry) {
      return false;
    }
    return this._downloadBlob(entry.name, this._createSaveBlob(data, options));
  }

  /**
   * Converts SVG data to PDF in the browser runtime.
   * @param {string} svg_data SVG source.
   * @param {number} width PDF page width.
   * @param {number} height PDF page height.
   * @param {Object} [fonts] Font sources for the figure.
   * @param {AbortSignal} [signal] Lifetime of the figure export.
   * @returns {Promise<Uint8Array|false>} Converted bytes or an unavailable result.
   */
  async _svgToPdf(svg_data, width, height, fonts, signal) {
    if(signal?.aborted) return false;
    var optional_assets = globalThis.__JSLAB_WEB_OPTIONAL_ASSETS__ || {};
    try {
      const loading = PRDC_JSLAB_WEB_FILES.loadScripts([
        {
          source: optional_assets.pdfkit || './lib/pdfkit/pdfkit.standalone.js',
          available: function() {
            return typeof globalThis.PDFDocument == 'function';
          }
        },
        {
          source: optional_assets.svg_to_pdfkit || './lib/svg-to-pdfkit/source.js',
          available: function() {
            return typeof globalThis.SVGtoPDF == 'function';
          }
        }
      ]);
      await PRDC_JSLAB_EXECUTION.waitForOperation(loading, signal, Promise);
      if(signal?.aborted || typeof globalThis.PDFDocument != 'function' ||
          typeof globalThis.SVGtoPDF != 'function') {
        return false;
      }
      const result = await PRDC_JSLAB_SVG_TO_PDF.convert(globalThis.PDFDocument,
        globalThis.SVGtoPDF, svg_data, width, height, fonts, signal);
      return result?.byteLength ? result : false;
    } catch(err) {
      if(!signal?.aborted) console.warn(err);
      return false;
    }
  }

  /**
   * Renders a managed window in page-sized tiles and returns its PDF bytes.
   * @param {Document} document Managed window document.
   * @param {Object} options Print page and scaling options.
   * @param {AbortSignal} [signal] Lifetime of the managed window.
   * @returns {Promise<Uint8Array|false>} Generated PDF or false for an empty or retired document.
   */
  async _printWindowToPdf(document, options = {}, signal) {
    if(signal?.aborted || !document?.body) return false;
    const wait = value => PRDC_JSLAB_EXECUTION.waitForOperation(value, signal, Promise);
    const assets = globalThis.__JSLAB_WEB_OPTIONAL_ASSETS__;
    await wait(PRDC_JSLAB_WEB_FILES.loadScripts([
      { source: assets.pdfkit, available: () => typeof globalThis.PDFDocument === 'function' },
      { source: assets.html2canvas, available: () => typeof globalThis.html2canvas === 'function' }
    ]));
    if(signal?.aborted) return false;
    await wait(document.fonts?.ready);
    if(signal?.aborted) return false;
    const { pageSize = 'Letter', landscape = false, margins = {}, scale = 1, pageRanges, printBackground } = options;
    const slides = options.presentation ? [...document.querySelectorAll('#slides-cont > slide')] : null;
    if(slides && !slides.length) return false;
    const size = typeof pageSize === 'object' ? [pageSize.width * 72, pageSize.height * 72] : pageSize;
    const inset = Object.fromEntries(['top', 'right', 'bottom', 'left'].map(side => [side, (margins[side] ?? 0.4) * 72]));
    const doc = new globalThis.PDFDocument({ size, layout: landscape ? 'landscape' : 'portrait', margins: inset });
    const abort = () => doc.destroy();
    signal?.addEventListener('abort', abort, { once: true });
    try {
      const width = doc.page.width - inset.left - inset.right;
      const height = doc.page.height - inset.top - inset.bottom;
      if(width <= 0 || height <= 0 || scale <= 0 || !Number.isFinite(scale)) throw Error('Invalid PDF page or scale.');
      const root = document.documentElement;
      const source_width = slides ? Math.round(doc.page.width * 96 / 72) : Math.max(root.scrollWidth, 1);
      const ratio = width / source_width * scale;
      const source_height = slides ? Math.round(doc.page.height * 96 / 72) : Math.max(1, Math.floor(height / ratio));
      const source_tile_width = Math.max(1, Math.min(source_width, Math.floor(width / ratio)));
      const ranges = pageRanges?.split(',').map(range => range.trim().split('-').map(Number));
      const pages = slides ? slides.length : Math.max(1, Math.ceil(root.scrollHeight / source_height));
      let rendered = 0;
      for(let page = 1; page <= pages; page++) {
        if(ranges?.length && !ranges.some(([first, last = first]) => page >= first && page <= last)) continue;
        if(rendered++) doc.addPage();
        const offset = slides ? 0 : (page - 1) * source_height;
        const tile = await wait(globalThis.html2canvas(slides ? slides[page - 1] : root, {
          y: offset, width: source_tile_width,
          height: slides ? source_height : Math.min(source_height, Math.max(1, root.scrollHeight - offset)),
          scale: Math.min(2, 2048 / source_tile_width), logging: false, useCORS: true,
          backgroundColor: printBackground === false ? null : '#ffffff',
          ...(slides ? {
            windowWidth: source_width,
            windowHeight: source_height,
            onclone: (document, slide) => {
              document.documentElement.style.overflow = 'visible';
              slide.parentElement.style.setProperty('transform', 'none', 'important');
              slide.parentElement.style.setProperty('position', 'static', 'important');
              slide.style.setProperty('display', 'block', 'important');
              slide.style.setProperty('position', 'relative', 'important');
              slide.style.setProperty('animation', 'none', 'important');
            }
          } : {})
        }));
        if(signal?.aborted) return false;
        doc.image(tile.toDataURL('image/png'), inset.left, inset.top, {
          width: source_tile_width * ratio,
          height: tile.height / tile.width * source_tile_width * ratio
        });
      }
      if(!rendered) return false;
      const chunks = [];
      const finished = new Promise((resolve, reject) => {
        doc.on('data', chunk => chunks.push(chunk));
        doc.on('end', () => resolve(PRDC_JSLAB_SVG_TO_PDF.mergeChunks(chunks)));
        doc.on('error', reject);
        doc.end();
      });
      const result = await wait(finished);
      return signal?.aborted ? false : result;
    } catch(error) {
      if(signal?.aborted) return false;
      throw error;
    } finally {
      signal?.removeEventListener('abort', abort);
      doc.destroy();
    }
  }

  /**
   * Triggers a file input picker.
   * @param {HTMLInputElement} input
   * @returns {void}
   */
  _openPicker(input) {
    if(input) {
      input.value = '';
      input.click();
    }
  }

  /**
   * Waits for a file-input selection or cancellation used by a window dialog.
   * @param {HTMLInputElement} template Host file or folder picker to clone.
   * @param {AbortSignal} [signal] Lifetime of this selection.
   * @returns {Promise<File[]>} Selected files, or an empty list on cancellation.
   */
  _pickFiles(template, signal) {
    if(signal?.aborted) return Promise.resolve([]);
    const existing = this._file_input_dialogs.get(template);
    const request = existing || this._createFileInputDialog(template);
    const pending = new Promise((resolve, reject) => {
      const settle = (files, error) => {
        request.waiters.delete(settle);
        signal?.removeEventListener('abort', abort);
        if(error) reject(error);
        else resolve(files);
      };
      const abort = () => {
        settle([]);
        if(!request.waiters.size) request.finish([]);
      };
      request.waiters.add(settle);
      signal?.addEventListener('abort', abort, { once: true });
    });
    if(!existing) {
      try {
        this._openPicker(request.input);
      } catch(error) {
        request.finish([], error);
      }
    }
    return pending;
  }

  /**
   * Creates one input for a selection shared by overlapping dialog callers.
   * @param {HTMLInputElement} template Host input with the required picker settings.
   * @returns {Object} Dialog input and its active callers.
   */
  _createFileInputDialog(template) {
    const input = template.cloneNode(false);
    input.removeAttribute('id');
    const listeners = new AbortController();
    const waiters = new Set();
    const finish = (files, error) => {
      this._file_input_dialogs.delete(template);
      listeners.abort();
      input.remove();
      for(const settle of waiters) settle(files, error);
    };
    const options = { signal: listeners.signal };
    input.addEventListener('change', () => finish(Array.from(input.files || [])), options);
    input.addEventListener('cancel', () => finish([]), options);
    template.after(input);
    const request = { input, waiters, finish };
    this._file_input_dialogs.set(template, request);
    return request;
  }

  /** Script requests shared by file and renderer services within one page. */
  static _asset_requests = new Map();

  /**
   * Resolves an asset path against the web application root.
   * @param {string} source Asset path or URL.
   * @returns {string} Absolute asset URL.
   */
  static resolveAssetUrl(source) {
    return new URL(String(source), globalThis.document && globalThis.document.baseURI
      ? globalThis.document.baseURI
      : globalThis.location.href).href;
  }

  /**
   * Starts a worker from a browser application asset.
   * @param {string} source Worker asset path.
   * @returns {Worker} Asset worker.
   */
  createAssetWorker(source) {
    return new Worker(PRDC_JSLAB_WEB_FILES.resolveAssetUrl(source));
  }

  /**
   * Loads one browser script once per page.
   * @param {string} source Asset path or URL.
   * @param {Function} [available] Optional loaded-state predicate.
   * @returns {Promise<string>} Loaded absolute URL.
   */
  static loadScript(source, available) {
    if(typeof available == 'function' && available()) {
      return Promise.resolve(PRDC_JSLAB_WEB_FILES.resolveAssetUrl(source));
    }
    var url = PRDC_JSLAB_WEB_FILES.resolveAssetUrl(source);
    if(PRDC_JSLAB_WEB_FILES._asset_requests.has(url)) {
      return PRDC_JSLAB_WEB_FILES._asset_requests.get(url);
    }

    var promise = new Promise(function(resolve, reject) {
      if(typeof globalThis.importScripts === 'function') {
        globalThis.importScripts(url);
        if(typeof available === 'function' && !available()) {
          reject(new Error('The web asset loaded without exposing its expected API: ' + url));
          return;
        }
        resolve(url);
        return;
      }
      var script = globalThis.document.createElement('script');
      script.type = 'text/javascript';
      script.src = url;
      script.async = true;
      script.dataset.jslabLazyAsset = 'true';
      script.onload = function() {
        if(typeof available == 'function' && !available()) {
          reject(new Error('The web asset loaded without exposing its expected API: ' + url));
          return;
        }
        resolve(url);
      };
      script.onerror = function() {
        reject(new Error('Unable to load web asset: ' + url));
      };
      (globalThis.document.head || globalThis.document.documentElement).appendChild(script);
    }).catch(function(error) {
      PRDC_JSLAB_WEB_FILES._asset_requests.delete(url);
      throw error;
    });
    PRDC_JSLAB_WEB_FILES._asset_requests.set(url, promise);
    return promise;
  }

  /**
   * Loads scripts sequentially when later scripts depend on earlier globals.
   * @param {Array<Object|string>} assets Script descriptors or paths.
   * @returns {Promise<Array<string>>} Loaded absolute URLs.
   */
  static async loadScripts(assets) {
    var loaded = [];
    for(var asset of assets || []) {
      if(typeof asset == 'string') {
        loaded.push(await PRDC_JSLAB_WEB_FILES.loadScript(asset));
      } else {
        loaded.push(await PRDC_JSLAB_WEB_FILES.loadScript(asset.source, asset.available));
      }
    }
    return loaded;
  }
}

exports.PRDC_JSLAB_WEB_FILES = PRDC_JSLAB_WEB_FILES;
