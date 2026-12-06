/**
 * @file JSLAB database submodule integration tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

/**
 * Runs a SQLite scenario with paths in the test profile or browser workspace.
 * @param {Object} assert Test assertions.
 * @param {string} name Name used in the runner transcript.
 * @param {string[]} files Filenames owned by the scenario.
 * @param {Function} fun Command Window scenario.
 * @param {...*} args Additional workspace arguments.
 * @returns {Promise<void>}
 */
async function withDatabaseFiles(assert, name, files, fun, ...args) {
  const { main, scriptPath } = gui_test_app;
  const paths = files.map(scriptPath);
  try {
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name, fun, timeout_ms: 30000 }, assert, paths, ...args);
  } finally {
    const cleanup = paths.map(file => {
      const encoded = JSON.stringify(file);
      return 'if(existFile(' + encoded + ') && deleteFile(' + encoded + ') === false) throw Error("SQLite fixture cleanup failed");';
    });
    await PRDC_JSLAB_GUI_TESTER.runCommand(main, cleanup.join('\n'), 'sqlite-fixtures-removed-' + files[0]);
  }
}

tests.add('SQLite workspace connections preserve values, transactions and cleanup', async function(assert) {
  const conn = await sqlite(':memory:');
  try {
    const registered = jsl.cleanup_registry.find(entry => entry.obj === conn);
    assert.ok(registered);
    assert.equal(conn.isopen(), true);
    assert.equal(conn.Database, ':memory:');
    await conn.execute('CREATE TABLE "run log" (id INTEGER PRIMARY KEY, note TEXT, payload BLOB)');
    await conn.execute('INSERT INTO "run log" VALUES (?, ?, ?)', [9007199254740993n, null, new Uint8Array([0, 255])]);
    const result = await conn.fetch('SELECT id, note, payload, id as id FROM "run log"');
    assert.deepEqual(result.VariableNames, ['id', 'note', 'payload', 'id_1']);
    assert.deepEqual(result.getVariable('id'), [9007199254740993n]);
    assert.deepEqual(result.getVariable('note'), [null]);
    assert.deepEqual(Array.from(result.getVariable('payload')[0]), [0, 255]);

    const empty = await conn.fetch('SELECT id, note FROM "run log" WHERE 0');
    assert.deepEqual(empty.VariableNames, ['id', 'note']);
    assert.equal(empty.height(), 0);
    await assert.rejects(() => sqlwrite(conn, 'run log', struct2table([
      { id: 1, note: 'inserted first' }, { id: 9007199254740993n, note: 'duplicate' }
    ])), /UNIQUE/);
    assert.equal((await conn.sqlread('run log')).height(), 1);

    conn.AutoCommit = 'off';
    await sqlwrite(conn, 'run log', struct2table([{ id: 1, note: 'transient' }]));
    await conn.rollback();
    assert.equal((await conn.sqlread('run log')).height(), 1);
    await sqlwrite(conn, 'run log', struct2table([{ id: 1, note: 'persistent' }]));
    await sqlupdate(conn, 'run log', struct2table([{ id: 1, note: 'updated' }]), 'id');
    await conn.commit();
    assert.deepEqual((await conn.fetch('SELECT note FROM "run log" WHERE id = :id', { id: 1 })).getVariable('note'),
      ['updated']);

    await registered.fun();
    assert.equal(conn.isopen(), false);
    assert.equal(jsl.cleanup_registry.some(entry => entry.obj === conn), false);
    await assert.rejects(() => conn.fetch('SELECT 1'), /connection is closed/);
  } finally {
    await conn.close();
  }
}, { tags: ['command-window', 'matlab-parity-sqlite'], timeout_ms: 30000 });

if(!globalThis.gui_test_app) return;

tests.add('SQLite file modes open existing files without creating them in connect mode', async function(assert) {
  await withDatabaseFiles(assert, 'SQLite file modes', ['gui-sqlite-modes.db', 'gui-sqlite-invalid.db'], async (assert, files) => {
    const [file, invalid] = files;
    await assert.rejects(() => sqlite(file));
    assert.equal(existFile(file), false);
    const malformed = 'This is not a SQLite database.';
    assert.ok(writeFile(invalid, malformed) !== false);
    for(const mode of ['connect', 'readonly', 'create']) {
      await assert.rejects(() => sqlite(invalid, mode), /file is not a database/i);
    }
    assert.equal(readFile(invalid, 'utf8'), malformed);

    const writer = await sqlite(file, 'create');
    try {
      await writer.execute('CREATE TABLE "data table" (n INT)');
      await writer.execute('INSERT INTO "data table" VALUES (?)', [21]);
      await assert.rejects(() => writer.execute('DELETE FROM "data table"; INSERT INTO "data table" VALUES (99)'),
        /one SQL statement/i);
    } finally {
      await writer.close();
    }

    const reader = await sqlite(file, 'readonly');
    try {
      assert.equal(reader.IsReadOnly, true);
      assert.equal(reader.Database, file);
      assert.deepEqual((await reader.sqlread('data table')).getVariable('n'), [21]);
      await assert.rejects(() => reader.execute('DELETE FROM "data table"'), /read.?only/i);
    } finally {
      await reader.close();
    }
  });
}, { tags: ['gui', 'matlab-parity-sqlite'], timeout_ms: 45000 });

tests.add('SQLite exports committed data as a portable database file', async function(assert) {
  await withDatabaseFiles(assert, 'SQLite export', ['gui-sqlite-export.db'], async (assert, files) => {
    const conn = await sqlite(':memory:');
    let bytes;
    try {
      await conn.execute('CREATE TABLE items (n INTEGER)');
      conn.AutoCommit = 'off';
      await conn.execute('INSERT INTO items VALUES (8)');
      await assert.rejects(() => conn.export(), /before exporting/);
      await conn.commit();
      bytes = await conn.export();
    } finally {
      await conn.close();
    }

    assert.ok(bytes instanceof Uint8Array);
    assert.equal(String.fromCharCode(...bytes.slice(0, 16)), 'SQLite format 3\0');
    assert.ok(writeFile(files[0], bytes) !== false);
    const imported = await sqlite(files[0], 'readonly');
    try {
      assert.deepEqual((await imported.fetch('SELECT n FROM items')).getVariable('n'), [8]);
    } finally {
      await imported.close();
    }
  });
}, { tags: ['gui', 'matlab-parity-sqlite-export'], timeout_ms: 45000 });

tests.add('SQLite connects to an authenticated SQL-over-HTTP service with transaction parity', async function(assert, fixtures) {
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'remote SQLite transactions',
    timeout_ms: 30000,
    fun: async function(assert, server) {
      await assert.rejects(() => sqlite(server.url, { authToken: 'incorrect' }), /401|denied/i);
      const conn = await sqlite(server.url, { authToken: server.authToken });
      try {
        await conn.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, label TEXT, data BLOB)');
        const inserted = await conn.execute('INSERT INTO t VALUES (:id, :label, :data)', {
          data: new Uint8Array([3, 5]), label: 'remote', id: 9223372036854775807n
        });
        assert.equal(inserted.lastInsertRowid, 9223372036854775807n);
        assert.equal(inserted.changes, 1);
        conn.AutoCommit = 'off';
        await conn.execute('INSERT INTO t VALUES (?, ?, ?)', [1, 'discarded', null]);
        await conn.rollback();
        await assert.rejects(() => conn.sqlwrite('t', struct2table([
          { id: 2, label: 'extra' }, { id: 9223372036854775807n, label: 'duplicate' }
        ])), /UNIQUE/);
        await conn.commit();
        const result = await conn.fetch('SELECT id, label, data FROM t');
        assert.equal(result.height(), 1);
        assert.deepEqual(result.getVariable('id'), [9223372036854775807n]);
        assert.deepEqual(Array.from(result.getVariable('data')[0]), [3, 5]);
      } finally {
        await conn.close();
      }

      const reader = await sqlite(server.url, 'readonly', { authToken: server.authToken });
      try {
        assert.equal(reader.IsReadOnly, true);
        assert.deepEqual((await reader.fetch('SELECT label FROM t')).getVariable('label'), ['remote']);
        await assert.rejects(() => reader.execute('DELETE FROM t'), /read.?only/i);
      } finally {
        await reader.close();
      }
    }
  }, assert, fixtures['remote-sqlite']);
}, { tags: ['gui', 'matlab-parity-remote-sqlite'], gui_overrides: ['remote-sqlite'], timeout_ms: 45000 });

tests.add('workspace creates and reopens a relative SQLite file and connects to a remote database', async function(assert, fixtures) {
  await withDatabaseFiles(assert, 'relative and remote SQLite paths', ['gui-sqlite-relative.db'], async (assert, files, server) => {
    const file = files[0];
    const original = jsl.current_path;
    const relative = pathBaseName(file);
    cd(getDir(file));
    try {
      const writer = await sqlite(relative, 'create');
      try {
        await writer.execute('CREATE TABLE t (v INTEGER)');
        await writer.execute('INSERT INTO t VALUES (?)', [17]);
        assert.ok((await writer.export()).byteLength >= 512);
      } finally {
        await writer.close();
      }

      const reopened = await sqlite(relative);
      try {
        assert.equal(reopened.Database, file);
        await reopened.execute('INSERT INTO t VALUES (?)', [19]);
        const rows = await reopened.fetch('SELECT v FROM t ORDER BY v');
        assert.deepEqual(rows.getVariable('v'), [17, 19]);
      } finally {
        await reopened.close();
      }
      assert.equal(existFile(file), true);
    } finally {
      cd(original);
    }

    await assert.rejects(() => sqlite(server.url, 'create'), /Create mode requires a local database/);
    const remote = await sqlite(server.url, { authToken: server.authToken });
    try {
      await remote.execute('CREATE TABLE t (v INTEGER)');
      await remote.execute('INSERT INTO t VALUES (?)', [9]);
    } finally {
      await remote.close();
    }

    const remoteReader = await sqlite(server.url, { mode: 'readonly', authToken: server.authToken });
    try {
      assert.equal(remoteReader.IsReadOnly, true);
      assert.deepEqual((await remoteReader.fetch('SELECT v FROM t WHERE v = ?', [9])).getVariable('v'), [9]);
    } finally {
      await remoteReader.close();
    }
  }, fixtures['remote-sqlite']);
}, { tags: ['gui', 'matlab-parity-desktop-sqlite-workspace'], gui_overrides: ['remote-sqlite'], timeout_ms: 45000 });
