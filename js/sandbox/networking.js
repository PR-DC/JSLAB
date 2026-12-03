/**
 * @file JSLAB library networking submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

var { PRDC_JSLAB_TCP_CLIENT, PRDC_JSLAB_TCP_SERVER } = require('./networking-tcp');
var { PRDC_JSLAB_UDP, PRDC_JSLAB_UDP_SERVER } = require('./networking-udp');
var { PRDC_JSLAB_VIDEOCALL } = require('./networking-videocall');

/**
 * Class for JSLAB networking submodule.
 */
class PRDC_JSLAB_LIB_NETWORKING {

  /**
   * Create submodule object.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;

    /**
     * XMODEM CRC table
     * @type {Array}
     */
    this.CRC_TABLE_XMODEM = [
      0x0000, 0x1021, 0x2042, 0x3063, 0x4084, 0x50a5, 0x60c6, 0x70e7,
      0x8108, 0x9129, 0xa14a, 0xb16b, 0xc18c, 0xd1ad, 0xe1ce, 0xf1ef,
      0x1231, 0x0210, 0x3273, 0x2252, 0x52b5, 0x4294, 0x72f7, 0x62d6,
      0x9339, 0x8318, 0xb37b, 0xa35a, 0xd3bd, 0xc39c, 0xf3ff, 0xe3de,
      0x2462, 0x3443, 0x0420, 0x1401, 0x64e6, 0x74c7, 0x44a4, 0x5485,
      0xa56a, 0xb54b, 0x8528, 0x9509, 0xe5ee, 0xf5cf, 0xc5ac, 0xd58d,
      0x3653, 0x2672, 0x1611, 0x0630, 0x76d7, 0x66f6, 0x5695, 0x46b4,
      0xb75b, 0xa77a, 0x9719, 0x8738, 0xf7df, 0xe7fe, 0xd79d, 0xc7bc,
      0x48c4, 0x58e5, 0x6886, 0x78a7, 0x0840, 0x1861, 0x2802, 0x3823,
      0xc9cc, 0xd9ed, 0xe98e, 0xf9af, 0x8948, 0x9969, 0xa90a, 0xb92b,
      0x5af5, 0x4ad4, 0x7ab7, 0x6a96, 0x1a71, 0x0a50, 0x3a33, 0x2a12,
      0xdbfd, 0xcbdc, 0xfbbf, 0xeb9e, 0x9b79, 0x8b58, 0xbb3b, 0xab1a,
      0x6ca6, 0x7c87, 0x4ce4, 0x5cc5, 0x2c22, 0x3c03, 0x0c60, 0x1c41,
      0xedae, 0xfd8f, 0xcdec, 0xddcd, 0xad2a, 0xbd0b, 0x8d68, 0x9d49,
      0x7e97, 0x6eb6, 0x5ed5, 0x4ef4, 0x3e13, 0x2e32, 0x1e51, 0x0e70,
      0xff9f, 0xefbe, 0xdfdd, 0xcffc, 0xbf1b, 0xaf3a, 0x9f59, 0x8f78,
      0x9188, 0x81a9, 0xb1ca, 0xa1eb, 0xd10c, 0xc12d, 0xf14e, 0xe16f,
      0x1080, 0x00a1, 0x30c2, 0x20e3, 0x5004, 0x4025, 0x7046, 0x6067,
      0x83b9, 0x9398, 0xa3fb, 0xb3da, 0xc33d, 0xd31c, 0xe37f, 0xf35e,
      0x02b1, 0x1290, 0x22f3, 0x32d2, 0x4235, 0x5214, 0x6277, 0x7256,
      0xb5ea, 0xa5cb, 0x95a8, 0x8589, 0xf56e, 0xe54f, 0xd52c, 0xc50d,
      0x34e2, 0x24c3, 0x14a0, 0x0481, 0x7466, 0x6447, 0x5424, 0x4405,
      0xa7db, 0xb7fa, 0x8799, 0x97b8, 0xe75f, 0xf77e, 0xc71d, 0xd73c,
      0x26d3, 0x36f2, 0x0691, 0x16b0, 0x6657, 0x7676, 0x4615, 0x5634,
      0xd94c, 0xc96d, 0xf90e, 0xe92f, 0x99c8, 0x89e9, 0xb98a, 0xa9ab,
      0x5844, 0x4865, 0x7806, 0x6827, 0x18c0, 0x08e1, 0x3882, 0x28a3,
      0xcb7d, 0xdb5c, 0xeb3f, 0xfb1e, 0x8bf9, 0x9bd8, 0xabbb, 0xbb9a,
      0x4a75, 0x5a54, 0x6a37, 0x7a16, 0x0af1, 0x1ad0, 0x2ab3, 0x3a92,
      0xfd2e, 0xed0f, 0xdd6c, 0xcd4d, 0xbdaa, 0xad8b, 0x9de8, 0x8dc9,
      0x7c26, 0x6c07, 0x5c64, 0x4c45, 0x3ca2, 0x2c83, 0x1ce0, 0x0cc1,
      0xef1f, 0xff3e, 0xcf5d, 0xdf7c, 0xaf9b, 0xbfba, 0x8fd9, 0x9ff8,
      0x6e17, 0x7e36, 0x4e55, 0x5e74, 0x2e93, 0x3eb2, 0x0ed1, 0x1ef0,
    ];
  }

  /**
   * Checks if the environment is currently online.
   * @returns {boolean} `true` if online, otherwise `false`.
   */
  isOnline() {
    return this.jsl.inter.env.online;
  }

  /**
   * Calculates the CRC-16/XMODEM checksum of a byte array.
   * @param {Uint8Array} byte_array - The input data as a byte array.
   * @returns {number} The CRC-16/XMODEM checksum as a numeric value.
   */
  crc16xmodem(byte_array) {
    let crc = 0x0000;
    for(let i = 0; i < byte_array.length; i++) {
      crc = (crc << 8) ^ this.CRC_TABLE_XMODEM[((crc >> 8) ^ byte_array[i]) & 0xFF];
    }
    return crc & 0xFFFF;
  }

  /**
   * Retrieves the primary IPv4 address of the current machine.
   * @returns {string} The IP address if found, otherwise an empty string.
   */
  getIP() {
    return Object.values(this.jsl.inter.env.os.networkInterfaces())
      .reduce(function(r, list) {
        return r.concat(
          list.reduce(function(rr, i) {
            return rr.concat(
              i.family === 'IPv4' && !i.internal && i.address || []);
          }, []));
      }, [])[0] || '';
  }

  /**
   * Attempts to establish a TCP connection to the specified host and port to check reachability.
   * @param {string} host - The IP address or hostname to ping.
   * @param {number} port - The port number to use for the connection.
   * @param {number} [timeout=1000] - The timeout in milliseconds before the attempt is considered failed.
   * @returns {Promise<boolean>} A promise that resolves to `true` if the connection is successful, `false` otherwise.
   */
  async pingAddressTCP(host, port, timeout = 1000) {
    const result = await this._probeTCP(host, port, timeout);
    return result.connected;
  }

  /**
   * Opens a one-shot TCP socket owned by the current workspace.
   * @param {string} host Hostname or address.
   * @param {number} port TCP port.
   * @param {number} timeout Socket timeout in milliseconds, or zero to disable it.
   * @returns {Promise<Object>} Connection outcome, including cancellation or socket error.
   */
  _probeTCP(host, port, timeout) {
    const NativePromise = this.jsl._Promise || Promise;
    return new NativePromise((resolve, reject) => {
      const socket = this.jsl.inter.env.net.createConnection(port, host);
      let finished = false;
      const finish = result => {
        if(finished) return;
        finished = true;
        unregister();
        socket.removeListener('connect', connected);
        socket.removeListener('timeout', disconnected);
        try {
          socket.destroy();
          resolve(result);
        } catch(error) {
          reject(error);
        }
      };
      const connected = () => finish({ connected: true });
      const disconnected = () => finish({ connected: false });
      const failed = error => finish({ connected: false, error });
      const unregister = this.jsl.addForCleanup(socket, () => finish({ connected: false, canceled: true }));
      socket.once('connect', connected);
      socket.once('timeout', disconnected);
      // A destroyed socket can still emit an error before close.
      socket.on('error', failed);
      socket.once('close', () => {
        socket.removeListener('error', failed);
        disconnected();
      });
      try {
        socket.setTimeout(timeout);
      } catch(error) {
        reject(error);
        disconnected();
      }
    });
  }

  /**
   * Executes a ping command to check if an IP address is reachable.
   * @param {string} host - The IP address or hostname to ping.
   * @param {number} timeout - The timeout in milliseconds for the ping command.
   * @returns {Promise<boolean>} Whether a reply was received before workspace cleanup.
   */
  async pingAddress(host, timeout) {
    const { execution, env } = this.jsl.inter;
    const signal = execution?.signal();
    if(signal?.aborted) return false;
    const NativePromise = this.jsl._Promise || Promise;
    return new NativePromise((resolve, reject) => {
      const finish = result => {
        signal?.removeEventListener('abort', canceled);
        resolve(result);
      };
      const canceled = () => finish(false);
      signal?.addEventListener('abort', canceled, { once: true });
      try {
        const child = env._execFile('ping.exe', ['-n', '1', '-w', String(timeout), String(host)], (error, stdout, stderr) => {
          finish(!error && !stderr && this._hasIcmpEchoReply(stdout));
        });
        if(child === false) finish(false);
      } catch(error) {
        signal?.removeEventListener('abort', canceled);
        reject(error);
      }
    });
  }

  /**
   * Executes a ping command synchronized to check if an IP address is reachable.
   * @param {string} host - The IP address or hostname to ping.
   * @param {number} timeout - The timeout in milliseconds for the ping command.
   * @returns {boolean} Whether the host sent an echo reply.
   */
  pingAddressSync(host, timeout) {
    try {
      const result = this.jsl.inter.env.spawnSync('ping.exe', ['-n', '1', '-w', String(timeout), String(host)],
        { windowsHide: true });
      return result.status === 0 && this._hasIcmpEchoReply(result.stdout);
    } catch{
      return false;
    }
  }

  /**
   * Identifies echo replies by the round-trip time on the Windows ping reply line.
   * @param {string|Buffer} output Standard output from ping.exe.
   * @returns {boolean} Whether the output contains an echo reply.
   */
  _hasIcmpEchoReply(output) {
    return /^Reply from .+:[^\r\n]*\btime[=<]\d+ms\b/im.test(output);
  }

  /**
   * Finds the first unused port within a specified range, checking sequentially from `port` to `max_port`.
   * @param {number} port - The starting port number to check.
   * @param {number} min_port - The minimum port number in the range.
   * @param {number} max_port - The maximum port number in the range.
   * @returns {Promise<number|false>} First confirmed unused port, or false when no port can be confirmed.
   */
  async findFirstUnusedPort(port, min_port, max_port) {
    if(!Number.isInteger(min_port) || !Number.isInteger(max_port) ||
        min_port < 1 || min_port > max_port || max_port > 65535) {
      return false;
    }
    const count = max_port - min_port + 1;
    const start = Number.isInteger(port) && port >= min_port && port <= max_port ? port : min_port;
    const signal = this.jsl.inter.execution?.signal();
    for(let offset = 0; offset < count; offset++) {
      if(signal?.aborted) return false;
      const candidate = min_port + (start - min_port + offset) % count;
      const result = await this._probeTCP('127.0.0.1', candidate, 1000);
      if(result.canceled || signal?.aborted) return false;
      if(result.error?.code === 'ECONNREFUSED') return candidate;
      if(result.error) throw result.error;
      if(!result.connected) return false;
    }
    return false;
  }

  /**
   * Converts an IPv4 address to its decimal equivalent.
   * @param {string} ip - The IPv4 address in dot-decimal notation.
   * @param {number} [subnets=4] - The number of subnets in the IP address, default is 4.
   * @returns {number} The decimal equivalent of the IPv4 address.
   */
  ip2dec(ip, subnets = 4) {
    const octets = ip.split('.').map(Number).reverse();
    let value = 0;
    for(let i = 0; i < subnets; i++) {
      value += octets[i] * Math.pow(256, i);
    }
    return value;
  }

  /**
   * Creates a TCP client for communication with a specified host and port.
   * @param {string} host - The hostname or IP address to connect to.
   * @param {number} port - The port number on the host to connect to.
   * @param {function} onConnectCallback - A callback function that is called when the connection is successfully established.
   * @returns {PRDC_JSLAB_TCP_CLIENT} An instance of the TCP client with event handlers set up.
   */
  tcp(host, port, onConnectCallback) {
    return new PRDC_JSLAB_TCP_CLIENT(this.jsl, host, port, onConnectCallback);
  }

  /**
   * Creates a TCP server to listen on a specified port.
   * @param {string} host - The hostname or IP address.
   * @param {number} port - The port number.
   * @param {function} onConnectCallback - A callback function that is called when the connection is successfully established.
   * @param {...*} args
   * @returns {PRDC_JSLAB_TCP_SERVER} An instance of the TCP server.
   */
  tcpServer(...args) {
    return new PRDC_JSLAB_TCP_SERVER(this.jsl, ...args);
  }

  /**
   * Creates a UDP client for sending data to a specified host and port.
   * @param {string} host - The hostname or IP address to connect to.
   * @param {number} port - The port number to connect to.
   * @returns {PRDC_JSLAB_UDP} An instance of the UDP client.
   */
  udp(host, port) {
    return new PRDC_JSLAB_UDP(this.jsl, host, port);
  }

  /**
   * Creates a UDP server to listen on a specified port.
   * @param {number} port - The port number to listen on.
   * @returns {PRDC_JSLAB_UDP_SERVER} An instance of the UDP server.
   */
  udpServer(port) {
    return new PRDC_JSLAB_UDP_SERVER(this.jsl, port);
  }

  /**
   * Initializes and returns a new video call instance.
   * @param {string} type - The call type ('server' or 'client').
   * @param {string} video_source_type - The video source type ('webcam' or 'desktop').
   * @param {string} video_id - The video device or source ID.
   * @param {string} mic_id - The microphone device ID.
   * @param {string} tcp_host - The TCP host address.
   * @param {number} tcp_port - The TCP port number.
   * @param {object} opts - Additional configuration options.
   * @returns {PRDC_JSLAB_VIDEOCALL} The created video call object.
   */
  videoCall(type, video_source_type, video_id, mic_id, tcp_host, tcp_port, opts) {
    return new PRDC_JSLAB_VIDEOCALL(this.jsl, type, video_source_type,
      video_id, mic_id, tcp_host, tcp_port, opts);
  }
}

exports.PRDC_JSLAB_LIB_NETWORKING = PRDC_JSLAB_LIB_NETWORKING;
