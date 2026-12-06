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
    this._mavlink_dialects = new WeakMap();
    this._mavlink_logs = new WeakMap();
    this._mavlink_clients = new WeakMap();
    this._mavlink_subscribers = new WeakMap();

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
   * Opens a bundled MAVLink message dialect.
   * @param {string} [name='common.xml'] Name of the minimal, common, or ardupilotmega dialect.
   * @param {number} [version=2] MAVLink protocol version.
   * @returns {Object} Dialect handle.
   */
  mavlinkdialect(name = 'common.xml', version = 2) {
    const codec = this.jsl.inter.env._mavlinkCodec?.();
    if(!codec) throw new Error(/* lang-fixed */ 'MAVLink requires the desktop workspace.');
    const key = typeof name === 'string' && name.toLowerCase().replace(/\.xml$/, '');
    if(!['minimal', 'common', 'ardupilotmega'].includes(key)) {
      throw new RangeError(/* lang-fixed */ 'Use the bundled minimal, common, or ardupilotmega MAVLink dialect.');
    }
    if(![1, 2].includes(version)) throw new RangeError(/* lang-fixed */ 'MAVLink version must be 1 or 2.');
    const definitions = { ...codec.minimal.REGISTRY };
    if(key !== 'minimal') Object.assign(definitions, codec.common.REGISTRY);
    if(key === 'ardupilotmega') {
      Object.assign(definitions, codec.uavionix.REGISTRY, codec.icarous.REGISTRY, codec.ardupilotmega.REGISTRY);
    }
    const names = new Map(Object.values(definitions).map(definition => [definition.MSG_NAME, definition]));
    const handle = Object.freeze({
      DialectXML: key + '.xml', Version: version,
      createmsg: id => this.createmsg(handle, id),
      msginfo: id => this.msginfo(handle, id)
    });
    this._mavlink_dialects.set(handle, { codec, definitions, names });
    return handle;
  }

  /**
   * Creates a blank message from its dialect.
   * @param {Object} dialect MAVLink dialect handle.
   * @param {number|string} id Message ID or name.
   * @returns {Object} Message ID and editable default payload.
   */
  createmsg(dialect, id) {
    const definition = this._mavlinkDefinition(dialect, id);
    return { MsgID: definition.MSG_ID, Payload: this._mavlinkPayload(definition, new definition()) };
  }

  /**
   * Returns the field definitions for a MAVLink message.
   * @param {Object} dialect MAVLink dialect handle.
   * @param {number|string} id Message ID or name.
   * @returns {Object} Message metadata and its wire fields.
   */
  msginfo(dialect, id) {
    const definition = this._mavlinkDefinition(dialect, id);
    return {
      MessageID: definition.MSG_ID,
      MessageName: definition.MSG_NAME,
      PayloadLength: definition.PAYLOAD_LENGTH,
      Fields: definition.FIELDS.map(field => ({
        Name: field.source, Type: field.type, Units: field.units, Length: field.length || 1, Extension: field.extension
      }))
    };
  }

  /**
   * Opens a recorded MAVLink telemetry log and indexes its messages.
   * @param {string} filename TLOG file path.
   * @param {Object|string} [dialect='common.xml'] Bundled name or dialect handle.
   * @returns {Promise<Object>} Log summary and readmsg handle.
   */
  async mavlinktlog(filename, dialect = 'common.xml') {
    if(typeof dialect === 'string') dialect = this.mavlinkdialect(dialect);
    const state = this._mavlinkState(this._mavlink_dialects, dialect);
    const { env, execution } = this.jsl.inter;
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    const bytes = env.readFileSync(filename);
    if(!ArrayBuffer.isView(bytes)) throw new Error(/* lang-fixed */ 'Unable to read the MAVLink telemetry file.');
    const messages = [];
    await new Promise((resolve, reject) => {
      const streams = this._mavlinkDecoder(state, true, packet => {
        signal?.throwIfAborted();
        const message = this._mavlinkMessage(state, packet);
        if(message) messages.push(message);
      }, reject);
      streams.parser.once('end', resolve);
      streams.splitter.end(bytes);
    });
    if(bytes.length && !messages.length) throw new Error(/* lang-fixed */ 'The file contains no readable MAVLink messages.');
    const start = messages[0]?.Timestamp;
    const stop = messages.at(-1)?.Timestamp;
    const keys = ['MessageID', 'MessageName', 'SystemID', 'ComponentID'];
    const topics = new Map(), sequences = new Map();
    let lost = 0;
    for(const message of messages) {
      const channel = message.SystemID + ':' + message.ComponentID;
      const previous = sequences.get(channel);
      const advance = previous === undefined ? 1 : (message.Sequence - previous + 256) % 256;
      if(advance > 0 && advance < 128) {
        lost += advance - 1;
        sequences.set(channel, message.Sequence);
      }
      const topic = channel + ':' + message.MessageID;
      if(!topics.has(topic)) {
        topics.set(topic, { ...Object.fromEntries(keys.map(key => [key, message[key]])), NumMessages: 0 });
      }
      topics.get(topic).NumMessages++;
    }
    const handle = Object.freeze({
      FileName: env.pathBaseName(filename),
      Dialect: dialect,
      StartTime: start === undefined ? null : new Date(start),
      EndTime: stop === undefined ? null : new Date(stop),
      NumMessages: messages.length,
      AvailableTopics: this._mavlinkTable([...topics.values()], [...keys, 'NumMessages']),
      NumPacketsLost: lost,
      readmsg: (...args) => this.readmsg(handle, ...args)
    });
    this._mavlink_logs.set(handle, { messages, start });
    return handle;
  }

  /**
   * Returns messages grouped by type, system, component and MAVLink version.
   * @param {Object} log MAVLink telemetry log returned by mavlinktlog.
   * @param {...*} args MessageID, MessageName, SystemID, ComponentID and Time filters.
   * @returns {Object} Table containing one payload timetable per group.
   */
  readmsg(log, ...args) {
    const { messages, start } = this._mavlinkState(this._mavlink_logs, log);
    const { table } = this.jsl.inter;
    const { Time, ...filters } = this._mavlinkOptions(args, {
      MessageID: undefined, MessageName: undefined, SystemID: undefined, ComponentID: undefined, Time: undefined
    });
    if(Time !== undefined && (!Array.isArray(Time) || Time.length !== 2 ||
        Time.some(value => typeof value !== 'number' || Number.isNaN(value)) || Time[0] > Time[1])) {
      throw new RangeError(/* lang-fixed */ 'Time must be an ordered interval in seconds from the start of the log.');
    }
    const selected = Object.entries(filters).filter(([, value]) => value !== undefined);
    const groups = new Map();
    for(const message of messages) {
      const seconds = (message.Timestamp - start) / 1000;
      if(Time && (seconds < Time[0] || seconds > Time[1])) continue;
      if(selected.some(([key, value]) => !(Array.isArray(value) || ArrayBuffer.isView(value) ? Array.from(value) : [value])
        .some(item => key === 'MessageName' && typeof item === 'string' ? item.toUpperCase() === message[key] :
          item === message[key]))) continue;
      const key = [message.MessageID, message.SystemID, message.ComponentID, message.Version].join(':');
      if(!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ ...message, seconds });
    }
    const columns = { MessageID: [], MessageName: [], SystemID: [], ComponentID: [], Messages: [], Version: [] };
    for(const entries of groups.values()) {
      const payload = Object.fromEntries(Object.keys(entries[0].Payload).map(field =>
        [field, entries.map(row => structuredClone(row.Payload[field]))]));
      for(const key of Object.keys(columns)) {
        columns[key].push(key === 'Messages' ? table.timetable(entries.map(row => row.seconds), payload) : entries[0][key]);
      }
    }
    return table.table(columns);
  }

  /**
   * Creates a local MAVLink client without opening a connection.
   * @param {Object|string} [dialect='common.xml'] Dialect handle or bundled name.
   * @param {...*} args Optional protocol version, SystemID, ComponentID, ComponentType, and AutopilotType.
   * @returns {Object} Client with connection and message methods.
   */
  mavlinkio(dialect = 'common.xml', ...args) {
    if(typeof dialect === 'string') dialect = this.mavlinkdialect(dialect);
    const definition = this._mavlinkState(this._mavlink_dialects, dialect);
    const version = typeof args[0] === 'number' ? args.shift() : dialect.Version;
    const { SystemID, ComponentID, MAVLinkVersion, ComponentType, AutopilotType } = this._mavlinkOptions(args, {
      SystemID: 255, ComponentID: 1, MAVLinkVersion: version,
      ComponentType: 'MAV_TYPE_GCS', AutopilotType: 'MAV_AUTOPILOT_INVALID'
    });
    this._mavlinkIdentifiers(SystemID, ComponentID);
    if(![1, 2].includes(MAVLinkVersion)) throw new RangeError(/* lang-fixed */ 'MAVLink version must be 1 or 2.');
    const { MavType, MavAutopilot } = definition.codec.minimal;
    if(typeof ComponentType !== 'string' || typeof AutopilotType !== 'string' ||
        !Number.isInteger(MavType[ComponentType.replace(/^MAV_TYPE_/, '')]) ||
        !Number.isInteger(MavAutopilot[AutopilotType.replace(/^MAV_AUTOPILOT_/, '')])) {
      throw new RangeError(/* lang-fixed */ 'Unknown MAVLink component or autopilot type.');
    }
    const Protocol = MAVLinkVersion === 1 ? definition.codec.MavLinkProtocolV1 : definition.codec.MavLinkProtocolV2;
    const state = { definition, protocol: new Protocol(SystemID, ComponentID), sequence: 0,
      connections: new Set(), clients: new Map(), topics: new Map(), subscribers: new Set(), release: undefined,
      next_connection: 1 };
    const handle = Object.freeze({
      Dialect: dialect, SystemID, ComponentID, MAVLinkVersion, ComponentType, AutopilotType,
      connect: (...options) => this.connect(handle, ...options),
      disconnect: connection => this.disconnect(handle, connection),
      sendmsg: (...message) => this.sendmsg(handle, ...message),
      listConnections: () => this.listConnections(handle),
      listClients: () => this.listClients(handle),
      listTopics: () => this.listTopics(handle)
    });
    this._mavlink_clients.set(handle, state);
    return handle;
  }

  /**
   * Opens a MAVLink UDP or serial connection.
   * @param {Object} client Local MAVLink client.
   * @param {string} type UDP or Serial.
   * @param {...*} args Transport options.
   * @returns {Promise<Object>} Connection details, including the bound local port.
   */
  async connect(client, type, ...args) {
    const state = this._mavlinkState(this._mavlink_clients, client);
    const { env, execution } = this.jsl.inter;
    const key = typeof type === 'string' && type.toLowerCase();
    if(!['udp', 'serial'].includes(key)) throw new RangeError(/* lang-fixed */ 'MAVLink supports UDP and Serial connections.');
    type = key === 'udp' ? 'UDP' : 'Serial';
    const options = this._mavlinkOptions(args, type === 'UDP' ?
      { LocalPort: 14550, LocalHost: '0.0.0.0', RemotePort: undefined, RemoteHost: '127.0.0.1' } :
      { SerialPort: undefined, BaudRate: 57600 });
    const validPort = port => Number.isInteger(port) && port >= 0 && port <= 65535;
    if(type === 'UDP' && (typeof options.LocalHost !== 'string' || typeof options.RemoteHost !== 'string' ||
        !validPort(options.LocalPort) ||
        (options.RemotePort !== undefined && (!validPort(options.RemotePort) || options.RemotePort === 0))) ||
        type === 'Serial' && (typeof options.SerialPort !== 'string' || !options.SerialPort ||
          !Number.isSafeInteger(options.BaudRate) || options.BaudRate <= 0)) {
      throw new RangeError(/* lang-fixed */ 'Invalid MAVLink connection options.');
    }
    const controller = new AbortController();
    const execution_signal = execution?.signal?.();
    const signal = execution_signal ? AbortSignal.any([controller.signal, execution_signal]) : controller.signal;
    const connection = { controller, type, transport: undefined, handle: undefined, decoder: undefined, remote: undefined };
    const report = error => this.jsl._console?.error?.(error);
    state.connections.add(connection);
    state.release ??= this.jsl.addForCleanup(client, () => this.disconnect(client));
    const accept = (bytes, remote) => {
      if(controller.signal.aborted) return;
      const decode = packet => this._mavlinkReceive(state, connection, remote, packet);
      if(type === 'UDP') this._mavlinkDecoder(state.definition, false, decode, report).splitter.end(bytes);
      else {
        connection.decoder ??= this._mavlinkDecoder(state.definition, false, decode, report);
        connection.decoder.splitter.write(bytes);
      }
    };
    try {
      const onClosed = () => {
        if(state.connections.has(connection)) void this._closeMavlinkConnection(state, connection).catch(report);
      };
      connection.opening = env._openMavlinkTransport(type, options, accept, report, onClosed, signal);
      connection.transport = await connection.opening;
      signal.throwIfAborted();
      if(options.RemotePort !== undefined) connection.remote = { port: options.RemotePort, address: options.RemoteHost };
      connection.handle = Object.freeze({ Type: type, ConnectionName: type + state.next_connection++,
        LocalPort: type === 'UDP' ? connection.transport.address.port : undefined,
        LocalHost: connection.transport.address.address, RemotePort: options.RemotePort, RemoteHost: options.RemoteHost,
        SerialPort: options.SerialPort, BaudRate: options.BaudRate });
      return connection.handle;
    } catch(error) {
      await this._closeMavlinkConnection(state, connection);
      throw error;
    }
  }

  /**
   * Closes one MAVLink transport or all transports owned by the client.
   * @param {Object} client Local MAVLink client.
   * @param {Object|string} [connection] Connection handle or name to close.
   * @returns {Promise<void>} Resolves after the native transports close.
   */
  async disconnect(client, connection) {
    const state = this._mavlinkState(this._mavlink_clients, client);
    const selected = Array.from(state.connections).filter(entry =>
      connection === undefined || entry.handle === connection || entry.handle?.ConnectionName === connection);
    await Promise.all(selected.map(entry => this._closeMavlinkConnection(state, entry)));
  }

  /**
   * Sends a prepared MAVLink message through the client's open connections.
   * @param {Object} client Local MAVLink client.
   * @param {Object} message Message returned by createmsg.
   * @param {Object} [remote] Target client identity for a learned UDP endpoint.
   * @returns {Promise<void>} Resolves when transports accept the message.
   */
  async sendmsg(client, message, remote) {
    const state = this._mavlinkState(this._mavlink_clients, client);
    const definition = this._mavlinkDefinition(client.Dialect, message?.MsgID);
    if(client.MAVLinkVersion === 1 && definition.MSG_ID > 255) {
      throw new RangeError(/* lang-fixed */ 'MAVLink v1 requires a message ID below 256.');
    }
    if(!message.Payload || typeof message.Payload !== 'object') {
      throw new TypeError(/* lang-fixed */ 'A MAVLink message requires a payload.');
    }
    const data = new definition();
    const fields = client.MAVLinkVersion === 1 ? definition.FIELDS.filter(field => !field.extension) : definition.FIELDS;
    for(const field of fields) {
      if(Object.hasOwn(message.Payload, field.source)) data[field.name] = message.Payload[field.source];
    }
    if(fields.length !== definition.FIELDS.length) {
      Object.defineProperty(data, 'constructor', { value: {
        MSG_ID: definition.MSG_ID, MAGIC_NUMBER: definition.MAGIC_NUMBER, FIELDS: fields,
        PAYLOAD_LENGTH: fields.reduce((end, field) => Math.max(end, field.offset + field.size * (field.length || 1)), 0)
      } });
    }
    const target = remote && state.clients.get(remote.SystemID + ':' + remote.ComponentID);
    const ready = Array.from(state.connections).filter(entry => entry.handle &&
      (target ? entry === target.connection : remote === undefined));
    const sends = ready.flatMap(connection => {
      if(connection.type === 'Serial') return [[connection, undefined]];
      const endpoint = target?.remote ?? connection.remote;
      const destinations = endpoint ? [endpoint] :
        Array.from(state.clients.values()).filter(entry => entry.connection === connection).map(entry => entry.remote);
      const unique = new Map(destinations.filter(Boolean).map(entry => [entry.address + ':' + entry.port, entry]));
      return Array.from(unique.values(), endpoint => [connection, endpoint]);
    });
    if(!sends.length) throw new Error(/* lang-fixed */ 'No MAVLink connection can reach the specified recipient.');
    const bytes = state.protocol.serialize(data, state.sequence);
    state.sequence = (state.sequence + 1) & 255;
    await Promise.all(sends.map(([entry, endpoint]) => entry.transport.send(bytes, endpoint)));
  }

  /**
   * Creates an identity for a remote MAVLink client.
   * @param {Object} client Local MAVLink client.
   * @param {number} system_id Remote system ID.
   * @param {number} component_id Remote component ID.
   * @returns {Object} Remote identity.
   */
  mavlinkclient(client, system_id, component_id) {
    const { clients } = this._mavlinkState(this._mavlink_clients, client);
    this._mavlinkIdentifiers(system_id, component_id);
    const identity = () => clients.get(system_id + ':' + component_id)?.identity;
    return Object.freeze({
      SystemID: system_id, ComponentID: component_id,
      get ComponentType() { return identity()?.ComponentType; },
      get AutopilotType() { return identity()?.AutopilotType; }
    });
  }

  /**
   * Subscribes to messages from a client, by optional remote and topic.
   * @param {Object} client Local MAVLink client.
   * @param {...*} args Remote client, topic name or ID, and BufferSize or NewMessageFcn options.
   * @returns {Object} Subscription handle with latestmsgs and close.
   */
  mavlinksub(client, ...args) {
    const state = this._mavlinkState(this._mavlink_clients, client);
    const remote = args[0] && typeof args[0] === 'object' && Object.hasOwn(args[0], 'SystemID') ? args.shift() : undefined;
    const topic = typeof args[0] === 'number' ||
      (typeof args[0] === 'string' && !['buffersize', 'newmessagefcn'].includes(args[0].toLowerCase())) ?
      args.shift() : undefined;
    const { BufferSize, NewMessageFcn } = this._mavlinkOptions(args, { BufferSize: 1, NewMessageFcn: undefined });
    if(!Number.isSafeInteger(BufferSize) || BufferSize < 1 ||
        (NewMessageFcn !== undefined && typeof NewMessageFcn !== 'function')) throw new RangeError(this.jsl.inter.lang.string(178));
    const id = topic === undefined || topic === 'Any' ? undefined : this._mavlinkDefinition(client.Dialect, topic).MSG_ID;
    const callback = NewMessageFcn && (this.jsl.inter.execution?.wrap?.(NewMessageFcn) ?? NewMessageFcn);
    const subscription = { id, remote, buffer: [], capacity: BufferSize, callback };
    const handle = Object.freeze({
      BufferSize, Client: remote ?? 'Any', Topic: topic ?? 'Any',
      latestmsgs: count => this.latestmsgs(handle, count),
      close: () => state.subscribers.delete(subscription)
    });
    subscription.handle = handle;
    state.subscribers.add(subscription);
    this._mavlink_subscribers.set(handle, subscription);
    return handle;
  }

  /**
   * Returns the latest messages with the most recent first without consuming the buffer.
   * @param {Object} subscriber MAVLink subscription.
   * @param {number} [count] Maximum number of messages, defaulting to the entire buffer.
   * @returns {Object[]} Received messages.
   */
  latestmsgs(subscriber, count = Infinity) {
    const { buffer } = this._mavlinkState(this._mavlink_subscribers, subscriber);
    if(count !== Infinity && (!Number.isSafeInteger(count) || count < 0)) throw new RangeError(this.jsl.inter.lang.string(178));
    return structuredClone(buffer.slice(Math.max(0, buffer.length - count)).reverse());
  }

  /**
   * Lists the open transports owned by a MAVLink client.
   * @param {Object} client Local MAVLink client.
   * @returns {Object} Table of open connections.
   */
  listConnections(client) {
    const connections = [...this._mavlinkState(this._mavlink_clients, client).connections].flatMap(entry =>
      entry.handle ? [entry.handle] : []);
    return this.jsl.inter.table.table({
      ConnectionName: connections.map(entry => entry.ConnectionName),
      ConnectionInfo: connections
    });
  }

  /**
   * Lists remote system and component IDs seen on open transports.
   * @param {Object} client Local MAVLink client.
   * @returns {Object} Table of remote identities.
   */
  listClients(client) {
    return this._mavlinkTable([...this._mavlinkState(this._mavlink_clients, client).clients.values()].map(entry =>
      entry.identity), ['SystemID', 'ComponentID', 'ComponentType', 'AutopilotType']);
  }

  /**
   * Lists MAVLink message names received by a client.
   * @param {Object} client Local MAVLink client.
   * @returns {Object} Table of topics and average message frequencies in Hz.
   */
  listTopics(client) {
    const rows = [...this._mavlinkState(this._mavlink_clients, client).topics.values()].map(topic => ({
      ...topic, MessageFrequency: topic.last > topic.first ? (topic.count - 1) * 1000 / (topic.last - topic.first) : NaN
    }));
    return this._mavlinkTable(rows, ['SystemID', 'ComponentID', 'MessageID', 'MessageName', 'MessageFrequency']);
  }

  /**
   * Builds a table with stable variables, including when no rows match.
   * @param {Object[]} rows Record rows.
   * @param {string[]} names Table variable names.
   * @returns {Object} Workspace table.
   */
  _mavlinkTable(rows, names) {
    return this.jsl.inter.table.table(Object.fromEntries(names.map(name => [name, rows.map(row => row[name])])));
  }

  /**
   * Looks up a message by ID or case-insensitive name.
   * @param {Object} dialect Dialect handle.
   * @param {number|string} id Message ID or name.
   * @returns {Function} Message constructor.
   */
  _mavlinkDefinition(dialect, id) {
    const { definitions, names } = this._mavlinkState(this._mavlink_dialects, dialect);
    const definition = typeof id === 'string' ? names.get(id.toUpperCase()) :
      Number.isInteger(id) ? definitions[id] : undefined;
    if(!definition) throw new RangeError(/* lang-fixed */ 'The MAVLink message is absent from this dialect.');
    return definition;
  }

  /**
   * Reads a MAVLink handle's private state.
   * @param {WeakMap} handles Handles of one kind.
   * @param {Object} handle Public handle.
   * @returns {Object} Private state.
   */
  _mavlinkState(handles, handle) {
    const state = handles.get(handle);
    if(!state) throw new TypeError(/* lang-fixed */ 'Expected a MAVLink handle from this workspace.');
    return state;
  }

  /**
   * Reads an options record or case-insensitive name-value pairs.
   * @param {Array} args Command arguments.
   * @param {Object} defaults Supported option names.
   * @returns {Object} Options with defaults.
   */
  _mavlinkOptions(args, defaults) {
    const object = args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0]);
    if(!object && args.length % 2) throw new RangeError(this.jsl.inter.lang.string(178));
    const entries = object ? Object.entries(args[0]) :
      Array.from({ length: args.length / 2 }, (_, index) => args.slice(2 * index, 2 * index + 2));
    for(const [option, value] of entries) {
      const key = typeof option === 'string' && Object.keys(defaults).find(name => name.toLowerCase() === option.toLowerCase());
      if(!key) throw new RangeError(this.jsl.inter.lang.string(178));
      defaults[key] = value;
    }
    return defaults;
  }

  /**
   * Validates system and component identifiers.
   * @param {number} system_id System ID.
   * @param {number} component_id Component ID.
   * @returns {void}
   */
  _mavlinkIdentifiers(system_id, component_id) {
    if([system_id, component_id].some(id => !Number.isInteger(id) || id < 0 || id > 255)) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
  }

  /**
   * Decodes the library's field names into original MAVLink payload names.
   * @param {Function} definition Message constructor.
   * @param {Object} data Decoded data.
   * @returns {Object} Message payload.
   */
  _mavlinkPayload(definition, data) {
    return Object.fromEntries(definition.FIELDS.map(field => [field.source, data[field.name]]));
  }

  /**
   * Connects MAVLink framing and decoding streams.
   * @param {Object} dialect Internal dialect.
   * @param {boolean} logged Whether packets include TLOG timestamps.
   * @param {Function} receive Callback accepting parsed packets.
   * @param {Function} reportError Callback accepting stream errors.
   * @returns {Object} Decoder input and output streams.
   */
  _mavlinkDecoder(dialect, logged, receive, reportError) {
    const { codec, definitions } = dialect;
    const Splitter = logged ? codec.MavLinkTLogPacketSplitter : codec.MavLinkPacketSplitter;
    const magicNumbers = Object.fromEntries(Object.values(definitions).map(item => [item.MSG_ID, item.MAGIC_NUMBER]));
    const splitter = new Splitter({}, { magicNumbers });
    const parser = new codec.MavLinkPacketParser();
    const fail = error => {
      splitter.destroy();
      parser.destroy();
      reportError(error);
    };
    splitter.on('error', fail);
    parser.on('error', fail);
    parser.on('data', packet => {
      try { receive(packet); } catch(error) { fail(error); }
    });
    splitter.pipe(parser);
    return { splitter, parser };
  }

  /**
   * Converts a packet into workspace message fields.
   * @param {Object} dialect Internal dialect.
   * @param {Object} packet Decoded wire packet.
   * @returns {Object|undefined} Message when recognized by the dialect.
   */
  _mavlinkMessage(dialect, packet) {
    const { header } = packet;
    const definition = dialect.definitions[header.msgid];
    if(!definition) return;
    return {
      MsgID: header.msgid, MessageID: header.msgid, MessageName: definition.MSG_NAME,
      SystemID: header.sysid, ComponentID: header.compid, Sequence: header.seq, Version: packet.buffer[0] === 0xfe ? 1 : 2,
      Timestamp: header.timestamp == null ? Date.now() : Number(header.timestamp),
      Payload: this._mavlinkPayload(definition, packet.protocol.data(packet.payload, definition))
    };
  }

  /**
   * Updates discovered clients and delivers a message to matching subscribers.
   * @param {Object} state Local client state.
   * @param {Object} connection Receiving connection.
   * @param {Object|undefined} remote Sending UDP endpoint.
   * @param {Object} packet Decoded packet.
   * @returns {void}
   */
  _mavlinkReceive(state, connection, remote, packet) {
    const message = this._mavlinkMessage(state.definition, packet);
    if(!message || connection.controller.signal.aborted) return;
    const { SystemID, ComponentID, MessageName, MessageID } = message;
    const key = SystemID + ':' + ComponentID;
    const identity = { SystemID, ComponentID, ...state.clients.get(key)?.identity };
    if(MessageName === 'HEARTBEAT') {
      const { MavType, MavAutopilot } = state.definition.codec.minimal;
      const { type, autopilot } = message.Payload;
      identity.ComponentType = MavType[type] === undefined ? type : 'MAV_TYPE_' + MavType[type];
      identity.AutopilotType = MavAutopilot[autopilot] === undefined ? autopilot : 'MAV_AUTOPILOT_' + MavAutopilot[autopilot];
    }
    state.clients.set(key, { identity, connection, remote });
    const topic_key = key + ':' + MessageID;
    const topic = state.topics.get(topic_key) ?? {
      SystemID, ComponentID, MessageID, MessageName, first: message.Timestamp, count: 0
    };
    topic.connection = connection;
    topic.last = message.Timestamp;
    topic.count++;
    state.topics.set(topic_key, topic);
    for(const subscription of state.subscribers) {
      if(subscription.id !== undefined && subscription.id !== MessageID ||
          subscription.remote && (subscription.remote.SystemID !== SystemID ||
            subscription.remote.ComponentID !== ComponentID)) continue;
      subscription.buffer.push(message);
      if(subscription.buffer.length > subscription.capacity) subscription.buffer.shift();
      if(subscription.callback) {
        void Promise.resolve().then(() => {
          if(state.subscribers.has(subscription) && !connection.controller.signal.aborted) {
            return subscription.callback(subscription.handle, structuredClone(message));
          }
        }).catch(error => this.jsl._console?.error?.(error));
      }
    }
  }

  /**
   * Releases a connection and its learned endpoints.
   * @param {Object} state Local client state.
   * @param {Object} connection Connection state.
   * @returns {Promise<void>} Closes the native transport when available.
   */
  async _closeMavlinkConnection(state, connection) {
    if(connection.closing) return connection.closing;
    connection.controller.abort();
    state.connections.delete(connection);
    connection.decoder?.splitter.destroy();
    connection.decoder?.parser.destroy();
    for(const [key, entry] of state.clients) {
      if(entry.connection === connection) state.clients.delete(key);
    }
    for(const [key, entry] of state.topics) {
      if(entry.connection === connection) state.topics.delete(key);
    }
    if(!state.connections.size) {
      state.release?.();
      state.release = undefined;
    }
    connection.closing = (async () => {
      const transport = connection.transport ?? await connection.opening?.catch(() => undefined);
      connection.transport = undefined;
      if(transport) await transport.close();
    })();
    return connection.closing;
  }

  /**
   * Sends a plain-text email with optional local file attachments.
   * @param {string|string[]} recipients Recipient addresses.
   * @param {string} subject Subject line.
   * @param {string|string[]} [message=''] Message text or one string per line.
   * @param {string|string[]|Object} [attachments=[]] Local file paths or SMTP options.
   * @param {Object} [options] SMTP settings or a stored profile.
   * @param {string} [options.host] SMTP server.
   * @param {string} [options.from] Sender address.
   * @param {number} [options.port] SMTP port, default 587 or 465 for implicit TLS.
   * @param {boolean} [options.secure] Use implicit TLS.
   * @param {boolean} [options.requireTLS] Require STARTTLS when using a regular SMTP port.
   * @param {string} [options.user] SMTP username.
   * @param {string} [options.password] SMTP password.
   * @param {number} [options.timeout] Delivery timeout in milliseconds.
   * @param {string} [options.profile] Use a saved SMTP profile.
   * @param {string} [options.saveProfile] Save the supplied settings under this profile name.
   * @returns {Promise<Object>} SMTP response, accepted and rejected recipients, and message ID.
   */
  async sendmail(recipients, subject, message = '', attachments = [], options = {}) {
    const { env, lang } = this.jsl.inter;
    if(typeof env.sendMail !== 'function' || env.is_worker) throw new Error(lang.string(793));
    if(attachments && typeof attachments === 'object' && !Array.isArray(attachments)) {
      options = attachments;
      attachments = [];
    }
    const to = Array.isArray(recipients) ? [...recipients] : [recipients];
    const body = Array.isArray(message) ? [...message] : [message];
    const paths = Array.isArray(attachments) ? [...attachments] : [attachments];
    if(!to.length || !to.every(value => typeof value === 'string' && value.trim() && !/[\r\n]/.test(value)) ||
        typeof subject !== 'string' || /[\r\n]/.test(subject) || body.some(value => typeof value !== 'string') ||
        paths.some(value => typeof value !== 'string' || !value.trim() || /[\r\n\0]/.test(value)) ||
        !options || typeof options !== 'object' || Array.isArray(options)) {
      throw new TypeError(lang.string(794));
    }
    return env.sendMail({ to, subject, text: body.join('\n'), attachments: paths, options });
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
