/**
 * @file Real loopback TCP peer for desktop GUI scenarios
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { createServer } = require('node:net');
const { once } = require('node:events');

/** Owns test connections on an ephemeral loopback port. */
class PRDC_JSLAB_GUI_TEST_TCP_LOOPBACK {

  /**
   * Opens and registers a loopback peer for a single test.
   * @param {Function} restore Registers connection and server cleanup.
   * @param {boolean} [echo=true] Whether to reply immediately or let the scenario inspect pending bytes.
   * @returns {Promise<Object>} Local port and a bounded connection wait.
   */
  static async install(restore, echo = true) {
    const peers = new Set();
    const failures = [];
    const requests = new Map();
    const server = createServer(socket => {
      peers.add(socket);
      socket.on('close', () => peers.delete(socket));
      socket.on('error', error => failures.push(error));
      socket.on('data', data => {
        if(echo) socket.write(data);
        else {
          const chunks = requests.get(socket) || [];
          chunks.push(data);
          requests.set(socket, chunks);
        }
      });
    });
    const close = async () => {
      for(const socket of peers) socket.destroy();
      if(server.listening) await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
    };
    restore(async () => {
      await close();
      if(failures.length) throw new AggregateError(failures, 'Loopback TCP fixture errors');
    });
    const listening = once(server, 'listening', { signal: AbortSignal.timeout(5000) });
    server.listen(0, '127.0.0.1');
    await listening;
    return {
      port: server.address().port,
      close,
      connected: () => peers.size,
      requests: () => Array.from(requests, ([socket, chunks]) => ({ socket, bytes: Buffer.concat(chunks) })),
      async connection() {
        const existing = peers.values().next();
        if(!existing.done) return existing.value;
        const [peer] = await once(server, 'connection', { signal: AbortSignal.timeout(5000) });
        return peer;
      }
    };
  }
}

exports.PRDC_JSLAB_GUI_TEST_TCP_LOOPBACK = PRDC_JSLAB_GUI_TEST_TCP_LOOPBACK;
