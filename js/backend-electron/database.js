/**
 * @file JSLAB Electron SQLite subprocess and transport
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { fork } = require('node:child_process');

/**
 * Keeps synchronous SQLite work off the interactive sandbox thread.
 */
class PRDC_JSLAB_ELECTRON_DATABASE_ADAPTER {

  /**
   * Opens a connection and waits for its child process to initialize.
   * @param {string} path Absolute path or :memory:.
   * @param {string} mode Connection mode.
   * @returns {Promise<PRDC_JSLAB_ELECTRON_DATABASE_ADAPTER>} Active connection.
   */
  static async open(path, mode) {
    const adapter = new PRDC_JSLAB_ELECTRON_DATABASE_ADAPTER(path, mode);
    try {
      await adapter.request('open');
      return adapter;
    } catch(error) {
      adapter.child.kill();
      await adapter.exited;
      throw error;
    }
  }

  /**
   * Starts the dedicated process for a local SQLite connection.
   * @param {string} path Database filename or the in-memory database name.
   * @param {string} mode Create, connect, or read-only mode.
   */
  constructor(path, mode) {
    const env = { ...process.env };
    if(process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1';
    this.child = fork(__filename, ['--jslab-sqlite', path, mode], {
      env,
      windowsHide: true,
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc']
    });
    this.pending = new Map();
    this.next_id = 0;
    this.failure = null;
    this.exited = new Promise(resolve => this.child.once('close', resolve));
    this.child.on('message', ({ id, value, error }) => {
      const request = this.pending.get(id);
      if(!request) return;
      this.pending.delete(id);
      if(error) request.reject(Object.assign(new Error(error.message), { code: error.code }));
      else request.resolve(value);
    });
    this.child.on('error', error => this._fail(error));
    this.child.on('exit', code => this._fail(new Error('SQLite subprocess exited (' + code + ').')));
  }

  /**
   * Sends one operation. The child process processes requests in submission order.
   * @param {string} operation Operation to run.
   * @param {Object} [args] Operation arguments.
   * @returns {Promise<*>} Operation result.
   */
  request(operation, args = {}) {
    if(this.failure) return Promise.reject(this.failure);
    const id = this.next_id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.child.send({ id, operation, args }, error => {
          if(error && this.pending.delete(id)) reject(error);
        });
      } catch(error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  /**
   * Closes the SQLite database and waits for the child process to exit.
   * @returns {Promise<void>} Completion of the connection shutdown.
   */
  async close() {
    try {
      await this.request('close');
    } catch(error) {
      this.child.kill();
      throw error;
    } finally {
      await this.exited;
    }
  }

  /**
   * Rejects outstanding requests when the database process fails.
   * @param {Error} error Failure reported by the process or transport.
   * @returns {void} No result is returned.
   */
  _fail(error) {
    this.failure ??= error;
    for(const request of this.pending.values()) request.reject(this.failure);
    this.pending.clear();
  }

  /**
   * Owns one database inside its child process.
   * @param {Object} data Path and file mode received from the sandbox adapter.
   * @returns {void} Requests are served asynchronously through process IPC.
   */
  static run({ path, mode }) {
    const { DatabaseSync, backup } = require('node:sqlite');
    const { promises: files, statSync } = require('node:fs');
    const { tmpdir } = require('node:os');
    const { join } = require('node:path');
    let database;
    let auto_commit = true;

    const bind = (statement, method, params) => Array.isArray(params) ?
      statement[method](...params) : statement[method](params);
    const prepare = sql => {
      const statement = database.prepare(sql);
      const rest = sql.slice(statement.sourceSQL.length).replace(/--[^\r\n]*|\/\*[\s\S]*?\*\//g, '').trim();
      if(rest && !/^;+$/.test(rest)) throw new Error('SQLite operations accept one SQL statement at a time.');
      return statement;
    };
    const operations = {
      open: () => {
        if(path !== ':memory:' && mode !== 'create' && !statSync(path).isFile()) {
          throw new Error('SQLite requires a database file.');
        }
        database = new DatabaseSync(path, { readOnly: mode === 'readonly' });
        // Opening a handle alone does not validate an existing SQLite file.
        database.prepare('PRAGMA schema_version').get();
      },
      close: () => {
        database?.close();
        database = undefined;
      },
      query: ({ sql, params }) => {
        const statement = prepare(sql);
        statement.setReadBigInts(true);
        statement.setReturnArrays(true);
        return { columns: statement.columns().map(column => column.name), rows: bind(statement, 'all', params) };
      },
      execute: ({ sql, params }) => {
        const statement = prepare(sql);
        statement.setReadBigInts(true);
        return bind(statement, 'run', params);
      },
      batch: ({ statements }) => {
        database.exec('SAVEPOINT jslab_write');
        try {
          let changes = 0;
          for(const { sql, rows } of statements) {
            const statement = prepare(sql);
            for(const params of rows) changes += bind(statement, 'run', params).changes;
          }
          database.exec('RELEASE jslab_write');
          return changes;
        } catch(error) {
          database.exec('ROLLBACK TO jslab_write; RELEASE jslab_write');
          throw error;
        }
      },
      commit: () => { if(database.isTransaction) database.exec('COMMIT'); },
      rollback: () => { if(database.isTransaction) database.exec('ROLLBACK'); },
      export: async () => {
        if(database.isTransaction) throw new Error('Commit or roll back the SQLite transaction before exporting.');
        const directory = await files.mkdtemp(join(tmpdir(), 'jslab-sqlite-export-'));
        try {
          const target = join(directory, 'database.sqlite');
          await backup(database, target);
          return await files.readFile(target);
        } finally {
          await files.rm(directory, { recursive: true, force: true });
        }
      }
    };
    let queue = Promise.resolve();
    process.once('disconnect', () => { void queue.finally(() => database?.close()); });
    process.on('message', ({ id, operation, args }) => {
      queue = queue.then(async () => {
        let response;
        try {
          if(!['open', 'close', 'export'].includes(operation)) {
            if(args.autoCommit && !auto_commit && database.isTransaction) database.exec('COMMIT');
            if(!args.autoCommit && !database.isTransaction && operation !== 'commit' && operation !== 'rollback') {
              database.exec('BEGIN');
            }
            auto_commit = args.autoCommit;
          }
          response = { id, value: await operations[operation](args) };
        } catch(error) {
          response = { id, error: { message: error.message, code: error.code } };
        }
        if(process.connected) process.send(response, () => {
          if(operation === 'close' && process.connected) process.disconnect();
        });
      });
    });
  }
}

if(process.argv[2] === '--jslab-sqlite' && process.send) {
  PRDC_JSLAB_ELECTRON_DATABASE_ADAPTER.run({ path: process.argv[3], mode: process.argv[4] });
}

exports.PRDC_JSLAB_ELECTRON_DATABASE_ADAPTER = PRDC_JSLAB_ELECTRON_DATABASE_ADAPTER;
