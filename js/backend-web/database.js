/**
 * @file JSLAB browser SQLite worker and transport
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const SQLITE_WORKER_NAME = 'jslab-sqlite';
const SQLiteWorker = globalThis.Worker;

/**
 * Owns the worker for one browser SQLite connection.
 */
class PRDC_JSLAB_WEB_DATABASE_ADAPTER {

  /**
   * Opens a database in a dedicated worker.
   * @param {URL} base Application URL.
   * @param {string} path Database path.
   * @param {string} mode Connection mode.
   * @param {Object} [file] Workspace file snapshot readers and writers.
   * @returns {Promise<PRDC_JSLAB_WEB_DATABASE_ADAPTER>} Open connection.
   */
  static async open(base, path, mode, file) {
    const readonly = mode === 'readonly';
    if(!file && readonly) throw new Error('An in-memory database requires write access.');
    const release = file ? await this._lockFile(path, readonly) : undefined;
    let adapter;
    try {
      const bytes = await file?.read();
      if(file && !bytes && mode !== 'create') throw new Error('SQLite file not found: ' + path);
      adapter = new PRDC_JSLAB_WEB_DATABASE_ADAPTER(new SQLiteWorker(new URL('js/sqlite-worker.js', base), {
        type: 'module',
        name: SQLITE_WORKER_NAME
      }), release, file && !readonly ? file.replace : undefined, bytes);
      const library = new URL('lib/sqlite-wasm/index.mjs', base).href;
      await adapter.request('open', { library, bytes, readonly, file_backed: Boolean(file && !readonly) });
      return adapter;
    } catch(error) {
      adapter?._fail(error);
      await release?.();
      throw error;
    }
  }

  /**
   * Holds a workspace file lock until the caller closes its connection.
   * @param {string} path Workspace path.
   * @param {boolean} readonly Whether to request shared read access.
   * @returns {Promise<Function|undefined>} Releases the file lock.
   */
  static async _lockFile(path, readonly) {
    if(!globalThis.navigator?.locks) {
      if(readonly) return;
      throw new Error('Writable SQLite workspace files require browser file locking.');
    }
    return new Promise((resolve, reject) => {
      const lock = navigator.locks.request('jslab:sqlite:' + path.toLowerCase(),
        { mode: readonly ? 'shared' : 'exclusive', ifAvailable: true }, current => {
          if(!current) throw new Error('SQLite file is already open: ' + path);
          return new Promise(release => {
            resolve(async () => {
              release();
              await lock;
            });
          });
        });
      lock.catch(reject);
    });
  }

  /**
   * Tracks requests and snapshot writes for one browser database worker.
   * @param {Worker} worker Dedicated SQLite worker.
   * @param {Function|undefined} release Callback that releases the workspace file lock.
   * @param {Function|undefined} replace Replaces the persisted snapshot after a committed write.
   * @param {Uint8Array|undefined} snapshot Snapshot read before the connection opened.
   */
  constructor(worker, release, replace, snapshot) {
    this.worker = worker;
    this.release = release;
    this.replace = replace;
    this.snapshot = snapshot;
    this.queue = Promise.resolve();
    this.pending = new Map();
    this.next_id = 0;
    this.failure = null;
    worker.onmessage = ({ data }) => {
      const request = this.pending.get(data.id);
      if(!request) return;
      this.pending.delete(data.id);
      request.resolve(data);
    };
    worker.onerror = event => this._fail(new Error(event.message || 'SQLite worker failed.'));
    worker.addEventListener('messageerror', () => this._fail(new Error('Invalid SQLite worker response.')));
  }

  /**
   * Sends an operation to the connection worker.
   * @param {string} operation Operation name.
   * @param {Object} [args] Operation arguments.
   * @returns {Promise<*>} Operation result.
   */
  request(operation, args = {}) {
    const result = this.queue.then(async () => {
      const { value, snapshot, error } = await this._send(operation, args);
      if(snapshot) {
        try {
          await this.replace(snapshot, this.snapshot);
          this.snapshot = snapshot;
        } catch(failure) {
          this._fail(failure);
          throw failure;
        }
      }
      if(error) throw Object.assign(new Error(error.message), { code: error.code });
      return value;
    });
    this.queue = result.catch(() => {});
    return result;
  }

  /**
   * Posts one operation and tracks its response by request ID.
   * @param {string} operation Database operation name.
   * @param {Object} args Operation arguments.
   * @returns {Promise<Object>} Worker response envelope.
   */
  _send(operation, args) {
    if(this.failure) return Promise.reject(this.failure);
    const id = this.next_id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.worker.postMessage({ id, operation, args });
      } catch(error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  /**
   * Closes the database and releases the worker.
   * @returns {Promise<void>} Completion of shutdown.
   */
  async close() {
    try {
      await this.request('close');
    } finally {
      this._fail(new Error('SQLite worker closed.'));
      await this.release?.();
    }
  }

  /**
   * Retires a failed worker and rejects all pending requests.
   * @param {Error} error Worker or snapshot persistence failure.
   * @returns {void} No result is returned.
   */
  _fail(error) {
    if(this.failure) return;
    this.failure = error;
    this.worker.terminate();
    void this.release?.();
    for(const request of this.pending.values()) request.reject(this.failure);
    this.pending.clear();
  }

  /**
   * Handles SQLite calls inside the named dedicated worker.
   * @returns {void} Requests are served asynchronously through worker messages.
   */
  static run() {
    let sqlite;
    let database;
    let auto_commit = true;
    let file_backed = false;
    let dirty = false;

    const statement = (sql, action) => {
      if(typeof sql !== 'string' || sql.includes('\0')) throw new TypeError('Expected an SQLite statement.');
      for(let end = sql.indexOf(';'); end !== -1; end = sql.indexOf(';', end + 1)) {
        if(!sqlite.capi.sqlite3_complete(sql.slice(0, end + 1))) continue;
        const rest = sql.slice(end + 1).replace(/--[^\r\n]*|\/\*[\s\S]*?\*\//g, '').trim();
        if(rest && !/^;+$/.test(rest)) throw new Error('SQLite operations accept one SQL statement at a time.');
        break;
      }
      const prepared = database.prepare(sql);
      try {
        dirty ||= file_backed && !sqlite.capi.sqlite3_stmt_readonly(prepared.pointer);
        return action(prepared);
      } finally {
        prepared.finalize();
      }
    };
    const bind = (prepared, params) => {
      if(Array.isArray(params)) return params.length ? prepared.bind(params) : prepared;
      for(const [name, value] of Object.entries(params)) {
        const candidates = /^[:@$?]/.test(name) ? [name] : [':' + name, '@' + name, '$' + name];
        const matches = candidates.map(candidate => prepared.getParamIndex(candidate)).filter(Boolean);
        if(matches.length !== 1) throw new Error('Unknown or ambiguous SQLite parameter: ' + name);
        prepared.bind(matches[0], value);
      }
      return prepared;
    };
    const execute = (sql, params) => statement(sql, prepared => {
      const total = database.changes(true, true);
      bind(prepared, params);
      while(prepared.step()) {}
      return {
        changes: database.changes(true, true) === total ? 0n : database.changes(false, true),
        lastInsertRowid: sqlite.capi.sqlite3_last_insert_rowid(database.pointer)
      };
    });
    const inTransaction = () => !sqlite.capi.sqlite3_get_autocommit(database.pointer);
    const operations = {
      async open({ library, bytes, readonly, file_backed: persistent }) {
        const { default: initialize } = await import(library);
        sqlite = await initialize();
        database = new sqlite.oo1.DB(':memory:', 'c');
        file_backed = persistent;
        if(bytes) {
          const { capi, wasm } = sqlite;
          const buffer = capi.sqlite3_malloc(bytes.byteLength);
          if(!buffer) throw new Error('Could not allocate a SQLite import buffer.');
          wasm.heap8u().set(bytes, Number(buffer));
          const flags = capi.SQLITE_DESERIALIZE_FREEONCLOSE |
            (readonly ? capi.SQLITE_DESERIALIZE_READONLY : capi.SQLITE_DESERIALIZE_RESIZEABLE);
          const result = capi.sqlite3_deserialize(database.pointer, 'main', buffer, bytes.byteLength, bytes.byteLength, flags);
          database.checkRc(result);
          database.selectValue('PRAGMA schema_version');
        } else {
          database.exec('PRAGMA user_version = 0');
          dirty = file_backed;
        }
        database.exec('PRAGMA foreign_keys = ON');
      },
      close() {
        database?.close();
        database = undefined;
      },
      query({ sql, params }) {
        return statement(sql, prepared => {
          bind(prepared, params);
          const columns = prepared.getColumnNames();
          const rows = [];
          while(prepared.step()) rows.push(prepared.get([]));
          return { columns, rows };
        });
      },
      execute: ({ sql, params }) => execute(sql, params),
      batch({ statements }) {
        const was_dirty = dirty;
        database.exec('SAVEPOINT jslab_write');
        try {
          let changes = 0;
          for(const { sql, rows } of statements) {
            for(const params of rows) changes += Number(execute(sql, params).changes);
          }
          database.exec('RELEASE jslab_write');
          return changes;
        } catch(error) {
          database.exec('ROLLBACK TO jslab_write; RELEASE jslab_write');
          dirty = was_dirty;
          throw error;
        }
      },
      commit() { if(inTransaction()) database.exec('COMMIT'); },
      rollback() {
        if(inTransaction()) database.exec('ROLLBACK');
        dirty = false;
      },
      export() {
        if(inTransaction()) throw new Error('Commit or roll back the SQLite transaction before exporting.');
        return sqlite.capi.sqlite3_js_db_export(database.pointer);
      }
    };
    let queue = Promise.resolve();
    globalThis.onmessage = ({ data: { id, operation, args } }) => {
      queue = queue.then(async () => {
        const response = { id };
        try {
          if(!['open', 'close', 'export'].includes(operation)) {
            if(args.autoCommit && !auto_commit && inTransaction()) database.exec('COMMIT');
            if(!args.autoCommit && !inTransaction() && operation !== 'commit' && operation !== 'rollback') {
              database.exec('BEGIN');
            }
            auto_commit = args.autoCommit;
          }
          response.value = await operations[operation](args);
        } catch(error) {
          response.error = { message: error.message, code: error.code ?? error.resultCode };
        }
        try {
          if(dirty && database && !inTransaction()) {
            response.snapshot = sqlite.capi.sqlite3_js_db_export(database.pointer);
            dirty = false;
          }
        } catch(error) {
          response.error = { message: error.message, code: error.code ?? error.resultCode };
        }
        const transfers = [];
        if(response.snapshot) transfers.push(response.snapshot.buffer);
        if(operation === 'export' && response.value) transfers.push(response.value.buffer);
        globalThis.postMessage(response, transfers);
      });
    };
  }
}

if(typeof DedicatedWorkerGlobalScope !== 'undefined' && globalThis instanceof DedicatedWorkerGlobalScope &&
    globalThis.name === SQLITE_WORKER_NAME) {
  PRDC_JSLAB_WEB_DATABASE_ADAPTER.run();
}

exports.PRDC_JSLAB_WEB_DATABASE_ADAPTER = PRDC_JSLAB_WEB_DATABASE_ADAPTER;
