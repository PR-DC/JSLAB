/**
 * @file Loopback SQL-over-HTTP service for GUI tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Hosts a loopback SQL-over-HTTP endpoint for SQLite integration tests.
 */
class PRDC_JSLAB_GUI_TEST_REMOTE_SQLITE {

  /**
   * Registers cleanup and starts the loopback service for a test.
   * @param {Function} restore Registers the shutdown callback.
   * @returns {Promise<Object>} Connection options for the test.
   */
  static async install(restore) {
    let server;
    restore(async () => { await server?.close(); });
    server = await this.startRemoteSQLite();
    return { url: server.url, authToken: 'jslab-test' };
  }

  /**
   * Starts the loopback fixture using a real in-memory SQLite connection.
   * @returns {Promise<Object>} Endpoint URL and cleanup callback.
   */
  static async startRemoteSQLite() {
    const { createServer } = require('node:http');
    const { once } = require('node:events');
    const { DatabaseSync } = require('node:sqlite');
    const database = new DatabaseSync(':memory:');
    const decode = value => {
      if(value.type === 'blob') return Buffer.from(value.base64, 'base64');
      if(value.type === 'integer') return BigInt(value.value);
      return value.value ?? null;
    };
    const encode = value => {
      if(value instanceof Uint8Array) return { type: 'blob', base64: Buffer.from(value).toString('base64') };
      if(typeof value === 'bigint') return { type: 'integer', value: String(value) };
      if(value === null) return { type: 'null' };
      return { type: typeof value === 'number' ? 'float' : 'text', value };
    };
    const ok = response => ({ type: 'ok', response });
    const matches = (condition, results) => {
      if(!condition) return true;
      if(condition.type === 'ok') return results[condition.step] !== null;
      if(condition.type === 'not') return !matches(condition.cond, results);
      if(condition.type === 'and') return condition.conds.every(item => matches(item, results));
      throw Error('Unexpected batch condition ' + condition.type);
    };
    const server = createServer(async (request, response) => {
      response.setHeader('Access-Control-Allow-Origin', '*');
      response.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
      if(request.method === 'OPTIONS') {
        response.writeHead(204).end();
        return;
      }
      if(request.url !== '/v3/pipeline' || request.headers.authorization !== 'Bearer jslab-test') {
        response.writeHead(401).end('Access denied');
        return;
      }
      try {
        let body = '';
        for await(const chunk of request) body += chunk;
        const { requests } = JSON.parse(body);
        const results = requests.map(operation => {
          if(operation.type === 'get_autocommit') return ok({ type: operation.type, is_autocommit: !database.isTransaction });
          if(operation.type === 'close') return ok({ type: 'close' });
          if(operation.type === 'describe') return ok({ type: 'describe', result: {
            cols: [], params: [], is_explain: false, is_readonly: /^SELECT\b/i.test(operation.sql)
          } });
          if(operation.type !== 'batch') throw Error('Unexpected operation ' + operation.type);
          const step_results = [];
          const step_errors = [];
          for(const { stmt, condition } of operation.batch.steps) {
            let result = null;
            let error = null;
            if(matches(condition, step_results)) {
              try {
                // The standalone libSQL HTTP server rejects this connection-local pragma.
                if(/^PRAGMA\s+query_only\b/i.test(stmt.sql)) throw Error('Unsupported PRAGMA query_only');
                const query = database.prepare(stmt.sql);
                query.setReadBigInts(true);
                query.setReturnArrays(true);
                const positional = (stmt.args ?? []).map(decode);
                const named = Object.fromEntries((stmt.named_args ?? []).map(({ name, value }) => [name, decode(value)]));
                const args = Object.keys(named).length ? [named, ...positional] : positional;
                const cols = query.columns().map(column => ({ name: column.name, decltype: column.type }));
                if(cols.length) {
                  result = { cols, rows: query.all(...args).map(row => row.map(encode)), affected_row_count: 0 };
                } else {
                  const changes = query.run(...args);
                  result = { cols, rows: [], affected_row_count: Number(changes.changes),
                    last_insert_rowid: String(changes.lastInsertRowid) };
                }
              } catch(failure) {
                error = { message: failure.message, code: failure.code };
              }
            }
            step_results.push(result);
            step_errors.push(error);
          }
          return ok({ type: 'batch', result: { step_results, step_errors } });
        });
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ baton: 'jslab-test-stream', results }));
      } catch(error) {
        response.writeHead(500).end(error.message);
      }
    });
    server.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
    } catch(error) {
      database.close();
      throw error;
    }
    return {
      url: 'http://127.0.0.1:' + server.address().port,
      async close() {
        try {
          const closed = once(server, 'close');
          server.close();
          server.closeAllConnections();
          await closed;
        } finally {
          database.close();
        }
      }
    };
  }
}

exports.PRDC_JSLAB_GUI_TEST_REMOTE_SQLITE = PRDC_JSLAB_GUI_TEST_REMOTE_SQLITE;
