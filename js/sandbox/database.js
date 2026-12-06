/**
 * @file JSLAB database submodule and SQLite connection
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Exposes SQLite connections and MATLAB-style table operations.
 */
class PRDC_JSLAB_LIB_DATABASE {

  /**
   * Registers the SQLite class with the scientific workspace.
   * @param {Object} jsl Owning JSLAB runtime.
   */
  constructor(jsl) {
    this.jsl = jsl;
  }

  /**
   * Creates a local database or opens an existing local or remote database.
   * @param {string} path Database file, :memory:, or a libSQL/Turso SQL-over-HTTP endpoint.
   * @param {string|Object} [mode='connect'] Use create for a new local file, connect or readonly for an existing database, or pass an options object with a mode property.
   * @param {Object} [options] Remote authToken and timeout in milliseconds. The remote database must already exist. Use a server-issued read-only token for remote readonly access.
   * @returns {Promise<PRDC_JSLAB_SQLITE>} Open connection.
   */
  async sqlite(path, mode = 'connect', options = {}) {
    const { env, execution } = this.jsl.inter;
    if(mode && typeof mode === 'object') {
      options = mode;
      mode = options.mode ?? 'connect';
    }
    if(typeof path !== 'string' || !path.length || !['connect', 'create', 'readonly'].includes(mode)) {
      throw new RangeError(/* lang-fixed */ '@sqlite: Specify a database path and a valid mode');
    }
    const remote = /^(?:libsql|turso|https?):\/\//i.test(path);
    if(!remote && typeof env.openSQLite !== 'function') {
      throw new Error(/* lang-fixed */ '@sqlite: SQLite is unavailable on this host');
    }
    if(!remote && path !== ':memory:' && !env.pathIsAbsolute(path)) path = env.pathJoin(this.jsl.current_path, path);
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    const adapter = remote ? await this._openRemote(path, mode, options) : await env.openSQLite(path, mode);
    if(signal?.aborted) {
      await adapter.close();
      signal.throwIfAborted();
    }
    return new PRDC_JSLAB_SQLITE(this.jsl, adapter, path, mode);
  }

  /**
   * Opens and verifies a SQL-over-HTTP session.
   * @param {string} path Remote endpoint.
   * @param {string} mode Connection mode.
   * @param {Object} options Remote authentication and timeout.
   * @returns {Promise<Object>} Remote session adapter.
   */
  async _openRemote(path, mode, { authToken, timeout = 30000 } = {}) {
    if(mode === 'create') {
      throw new RangeError(/* lang-fixed */ '@sqlite: Create mode requires a local database. Provision the remote database on its server before connecting.');
    }
    const url = new URL(path);
    if(url.username || url.password || url.search || url.hash ||
        (authToken !== undefined && typeof authToken !== 'string') ||
        !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 2147483647) {
      throw new RangeError(/* lang-fixed */ '@sqlite: Use an endpoint URL, an optional authToken, and a positive timeout');
    }
    const { Session } = await import('@tursodatabase/serverless');
    const endpoint = url.href.replace(/^(?:libsql|turso):\/\//, 'https://');
    const session = new Session({ url: endpoint, authToken, defaultQueryTimeout: timeout });
    const readonly = mode === 'readonly';
    const execute = async (sql, args = []) => {
      const [result] = await session.batch([{ sql, args }], undefined, undefined, true, true);
      return result;
    };
    const transact = async (operation, args) => {
      if(operation === 'export') {
        throw new Error(/* lang-fixed */ '@sqlite: Database byte export requires a local connection');
      }
      if(operation === 'commit' || operation === 'rollback') {
        if(session.inTransaction) await execute(operation === 'commit' ? 'COMMIT' : 'ROLLBACK');
        return;
      }
      if(readonly && (operation === 'batch' || (await session.describe(args.sql)).is_readonly !== true)) {
        throw new Error(/* lang-fixed */ '@sqlite: The connection is readonly');
      }
      if(args.autoCommit && !auto_commit && session.inTransaction) await execute('COMMIT');
      if(!args.autoCommit && !session.inTransaction) await execute('BEGIN');
      auto_commit = args.autoCommit;
      if(operation === 'batch') {
        const statements = args.statements.flatMap(({ sql, rows }) => rows.map(params => ({ sql, args: params })));
        if(!statements.length) return 0;
        const savepoint = session.inTransaction;
        if(savepoint) await execute('SAVEPOINT jslab_write');
        try {
          const results = await session.batch(statements, savepoint ? undefined : 'immediate', undefined, true, true);
          if(savepoint) await execute('RELEASE jslab_write');
          return results.reduce((sum, result) => sum + result.rowsAffected, 0);
        } catch(error) {
          if(savepoint && session.inTransaction) {
            await execute('ROLLBACK TO jslab_write');
            await execute('RELEASE jslab_write');
          }
          throw error;
        }
      }
      const result = await execute(args.sql, args.params);
      if(operation === 'query') return result;
      let lastInsertRowid = result.lastInsertRowid;
      if(lastInsertRowid !== undefined && !Number.isSafeInteger(lastInsertRowid)) {
        lastInsertRowid = (await execute('SELECT last_insert_rowid()')).rows[0][0];
      }
      return { changes: result.rowsAffected, lastInsertRowid };
    };
    let queue = Promise.resolve();
    let auto_commit = true;
    const enqueue = callback => {
      const result = queue.then(callback);
      queue = result.catch(() => {});
      return result;
    };
    try {
      await execute('SELECT 1');
    } catch(error) {
      await session.close();
      throw error;
    }
    return {
      request: (operation, args) => enqueue(() => transact(operation, args)),
      close: () => enqueue(() => session.close())
    };
  }

  /**
   * Reads a named SQLite table using a connection.
   * @param {PRDC_JSLAB_SQLITE} connection Active connection.
   * @param {string} name Table name.
   * @returns {Promise<PRDC_JSLAB_TABLE>} Query results.
   */
  sqlread(connection, name) {
    return connection.sqlread(name);
  }

  /**
   * Appends a JSLAB table to a SQLite table.
   * @param {PRDC_JSLAB_SQLITE} connection Active connection.
   * @param {string} name Table name.
   * @param {PRDC_JSLAB_TABLE} table Values to append.
   * @returns {Promise<number>} Inserted row count.
   */
  sqlwrite(connection, name, table) {
    return connection.sqlwrite(name, table);
  }

  /**
   * Updates SQLite rows matched by explicit key columns.
   * @param {PRDC_JSLAB_SQLITE} connection Active connection.
   * @param {string} name Table name.
   * @param {PRDC_JSLAB_TABLE} table Updated values.
   * @param {string|string[]} keys Matching columns.
   * @returns {Promise<number>} Updated row count.
   */
  sqlupdate(connection, name, table, keys) {
    return connection.sqlupdate(name, table, keys);
  }
}

/**
 * Owns one SQLite connection, including its transaction and cleanup state.
 * @property {string} Database Database path, :memory:, or remote endpoint URL.
 * @property {boolean} IsReadOnly Whether writes are disabled.
 */
class PRDC_JSLAB_SQLITE {
  #jsl;
  #adapter;
  #release;
  #closing;
  #auto_commit = 'on';

  /**
   * Owns one SQLite connection and releases it when its workspace is cleared.
   * @param {Object} jsl Owning JSLAB runtime.
   * @param {Object} adapter Host database connection.
   * @param {string} path Local path, remote URL, or in-memory database name.
   * @param {string} mode Connection mode used to open the database.
   */
  constructor(jsl, adapter, path, mode) {
    this.#jsl = jsl;
    this.#adapter = adapter;
    Object.defineProperties(this, {
      Database: { enumerable: true, value: path },
      IsReadOnly: { enumerable: true, value: mode === 'readonly' }
    });
    this.#release = jsl.addForCleanup(this, () => this.close());
  }

  /**
   * Reads the connection's automatic commit setting.
   * @returns {string} Whether commands commit automatically.
   */
  get AutoCommit() {
    return this.#auto_commit;
  }

  /**
   * Selects automatic commits or manual transactions.
   * @param {string} value Use on or off.
   * @returns {void} No result is returned.
   */
  set AutoCommit(value) {
    if(value !== 'on' && value !== 'off') throw new RangeError(/* lang-fixed */ 'AutoCommit must be on or off');
    this.#auto_commit = value;
  }

  /**
   * Reports whether the underlying connection is available.
   * @returns {boolean} Connection state.
   */
  isopen() {
    return !this.#closing && !this.#adapter.failure;
  }

  /**
   * Executes a query and returns its results as a JSLAB table.
   * @param {string} sql Parameterized SQL statement.
   * @param {Array|Object} [params] Positional or named parameters.
   * @returns {Promise<PRDC_JSLAB_TABLE>} Query result.
   */
  async fetch(sql, params = []) {
    const { columns, rows } = await this.#request('query', { sql, params });
    const names = this.#uniqueNames(columns);
    const result = rows.map(row => Object.fromEntries(row.map((value, index) => {
      if(typeof value === 'bigint' && Number.isSafeInteger(Number(value))) value = Number(value);
      return [names[index], value];
    })));
    return this.#jsl.inter.table.struct2table(result, { VariableNames: names });
  }

  /**
   * Executes a single parameterized SQL statement.
   * @param {string} sql SQL statement.
   * @param {Array|Object} [params] Positional or named parameters.
   * @returns {Promise<Object>} Change count and most recent insert row ID.
   */
  async execute(sql, params = []) {
    const { changes, lastInsertRowid } = await this.#request('execute', { sql, params });
    const row_id = Number(lastInsertRowid);
    return { changes: Number(changes), lastInsertRowid: Number.isSafeInteger(row_id) ? row_id : lastInsertRowid };
  }

  /**
   * Reads a named table.
   * @param {string} name SQL table name.
   * @returns {Promise<PRDC_JSLAB_TABLE>} Table contents.
   */
  sqlread(name) {
    return this.fetch('SELECT * FROM ' + this.#identifier(name));
  }

  /**
   * Creates a table if needed and appends rows in one transaction.
   * @param {string} name SQL table name.
   * @param {PRDC_JSLAB_TABLE} table Data to append.
   * @returns {Promise<number>} Inserted row count.
   */
  sqlwrite(name, table) {
    const target = this.#identifier(name);
    const { names, rows } = this.#tableData(table);
    const fields = names.map(name => this.#identifier(name)).join(', ');
    const placeholders = names.map(() => '?').join(', ');
    return this.#request('batch', { statements: [
      { sql: 'CREATE TABLE IF NOT EXISTS ' + target + ' (' + fields + ')', rows: [[]] },
      { sql: 'INSERT INTO ' + target + ' (' + fields + ') VALUES (' + placeholders + ')', rows }
    ] });
  }

  /**
   * Updates rows matched by key columns in a single transaction.
   * @param {string} name SQL table name.
   * @param {PRDC_JSLAB_TABLE} table Replacement values.
   * @param {string|string[]} keys Matching columns.
   * @returns {Promise<number>} Updated row count.
   */
  sqlupdate(name, table, keys) {
    const target = this.#identifier(name);
    const { names, rows } = this.#tableData(table);
    const key_names = Array.isArray(keys) ? keys : [keys];
    const key_indices = key_names.map(key => names.indexOf(key));
    const update_indices = names.map((_, index) => index).filter(index => !key_indices.includes(index));
    if(!key_indices.length || !update_indices.length || key_indices.includes(-1) || new Set(key_indices).size !== key_indices.length) {
      throw new RangeError(/* lang-fixed */ 'Provide distinct key columns and at least one column to update');
    }
    const assigns = update_indices.map(index => this.#identifier(names[index]) + ' = ?').join(', ');
    const match = key_indices.map(index => this.#identifier(names[index]) + ' IS ?').join(' AND ');
    const sql = 'UPDATE ' + target + ' SET ' + assigns + ' WHERE ' + match;
    return this.#request('batch', { statements: [{ sql, rows: rows.map(row =>
      [...update_indices, ...key_indices].map(index => row[index])) }] });
  }

  /**
   * Commits pending writes in the current manual transaction.
   * @returns {Promise<void>} Completion of the manual transaction commit.
   */
  commit() {
    return this.#request('commit');
  }

  /**
   * Discards pending writes in the current manual transaction.
   * @returns {Promise<void>} Completion of the manual transaction rollback.
   */
  rollback() {
    return this.#request('rollback');
  }

  /**
   * Exports the main database as a standalone SQLite file.
   * @returns {Promise<Uint8Array>} Database bytes. Commit or roll back any active transaction first.
   */
  async export() {
    return Uint8Array.from(await this.#request('export'));
  }

  /**
   * Closes the connection and releases its workspace cleanup registration.
   * @returns {Promise<void>} Completion of connection shutdown.
   */
  close() {
    if(!this.#closing) this.#closing = this.#adapter.close().finally(this.#release);
    return this.#closing;
  }

  /**
   * Sends an operation with the connection's current transaction settings.
   * @param {string} operation Operation name.
   * @param {Object} args Operation arguments.
   * @returns {Promise<*>} Operation result.
   */
  #request(operation, args) {
    if(!this.isopen()) return Promise.reject(new Error(/* lang-fixed */ 'The SQLite connection is closed'));
    return this.#adapter.request(operation, { ...args, autoCommit: this.#auto_commit === 'on' });
  }

  /**
   * Quotes an SQLite identifier and escapes embedded quotation marks.
   * @param {string} name Identifier to quote.
   * @returns {string} Quoted SQL identifier.
   */
  #identifier(name) {
    if(typeof name !== 'string' || !name.length || name.includes('\0')) {
      throw new TypeError(/* lang-fixed */ 'Expected a nonempty SQLite identifier');
    }
    return '"' + name.replaceAll('"', '""') + '"';
  }

  /**
   * Disambiguates duplicate result column names for table construction.
   * @param {string[]} columns Names returned by SQLite.
   * @returns {string[]} Unique names in result order.
   */
  #uniqueNames(columns) {
    const used = new Set();
    return columns.map((column, index) => {
      const base = column || 'Var' + (index + 1);
      let name = base;
      let suffix = 1;
      while(used.has(name)) name = base + '_' + suffix++;
      used.add(name);
      return name;
    });
  }

  /**
   * Extracts names and row values for a SQL table write or update.
   * @param {Object} table JSLAB table.
   * @returns {Object} Column names and rows.
   */
  #tableData(table) {
    const names = table?.VariableNames;
    if(!Array.isArray(names) || !names.length) {
      throw new TypeError(/* lang-fixed */ 'A SQLite table requires named columns');
    }
    const rows = this.#jsl.inter.table.table2array(table).map(row => row.map(value => {
      if(value instanceof Date) return value.toISOString();
      if(typeof value === 'boolean') return Number(value);
      return value ?? null;
    }));
    return { names, rows };
  }
}

exports.PRDC_JSLAB_LIB_DATABASE = PRDC_JSLAB_LIB_DATABASE;
exports.PRDC_JSLAB_SQLITE = PRDC_JSLAB_SQLITE;
