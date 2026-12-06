/**
 * @file JSLAB library file system submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');
const { XMLBuilder, XMLParser, XMLValidator } = require('fast-xml-parser');

const struct_json_prefix = '\\u0000';
const struct_xml_name = /^[:_\p{L}][:_\p{L}\p{N}\p{M}.\-]*$/u;

const mat_numeric = new Map([
  [Float64Array, [6, 9]], [Float32Array, [7, 7]], [Int8Array, [8, 1]], [Uint8Array, [9, 2]],
  [Int16Array, [10, 3]], [Uint16Array, [11, 4]], [Int32Array, [12, 5]], [Uint32Array, [13, 6]],
  [BigInt64Array, [14, 12]], [BigUint64Array, [15, 13]]
]);
const mat_numeric_class = new Map(Array.from(mat_numeric, ([type, [code]]) => [code, type]));
const mat_classes = ['empty', 'cell', 'struct', 'object', 'char', 'sparse', 'double', 'single',
  'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64', 'function', 'opaque'];
const mat_complex_flag = 0x800;
const mat_logical_flag = 0x200;
const mat_time_classes = new Set(['datetime', 'duration', 'calendarDuration']);
const mat_tabular_classes = new Set(['table', 'timetable']);
const h5_types = {
  double: ['<d', Float64Array], single: ['<f', Float32Array], int8: ['<b', Int8Array],
  uint8: ['<B', Uint8Array], int16: ['<h', Int16Array], uint16: ['<H', Uint16Array],
  int32: ['<i', Int32Array], uint32: ['<I', Uint32Array], int64: ['<q', BigInt64Array],
  uint64: ['<Q', BigUint64Array], string: ['S', Array]
};
const h5_classes = ['H5T_INTEGER', 'H5T_FLOAT', 'H5T_TIME', 'H5T_STRING', 'H5T_BITFIELD', 'H5T_OPAQUE',
  'H5T_COMPOUND', 'H5T_REFERENCE', 'H5T_ENUM', 'H5T_VLEN', 'H5T_ARRAY'];
const netcdf_types = [null, ['int8', 'schar', Int8Array], ['char', 'text', Uint8Array],
  ['int16', 'short', Int16Array], ['int32', 'int', Int32Array], ['single', 'float', Float32Array],
  ['double', 'double', Float64Array], ['uint8', 'uchar', Uint8Array], ['uint16', 'ushort', Uint16Array],
  ['uint32', 'uint', Uint32Array], ['int64', 'longlong', BigInt64Array], ['uint64', 'ulonglong', BigUint64Array],
  ['string', 'string', Array]];
const netcdf_formats = { classic: 0, '64bit': 0x200, '64bit_data': 0x20, cdf5: 0x20, netcdf4: 0x1000, netcdf4_classic: 0x1100 };
const cdf5_accessors = [null, 'Int8', 'Uint8', 'Int16', 'Int32', 'Float32', 'Float64', 'Uint8', 'Uint16', 'Uint32', 'BigInt64', 'BigUint64'];
const cdf5_default_fill = [null, -127, 0, -32767, -2147483647, 9.969209968386869e36, 9.969209968386869e36,
  255, 65535, 4294967295, -9223372036854775806n, 18446744073709551614n];
const tdms_types = new Map([
  [1, ['int8', 1, 'Int8']], [2, ['int16', 2, 'Int16']], [3, ['int32', 4, 'Int32']], [4, ['int64', 8, 'BigInt64']],
  [5, ['uint8', 1, 'Uint8']], [6, ['uint16', 2, 'Uint16']], [7, ['uint32', 4, 'Uint32']], [8, ['uint64', 8, 'BigUint64']],
  [9, ['single', 4, 'Float32']], [10, ['double', 8, 'Float64']], [25, ['single', 4, 'Float32']], [26, ['double', 8, 'Float64']],
  [11, ['extended', 16]], [27, ['extended', 16]],
  [0x20, ['string', 0]], [0x21, ['logical', 1, 'Uint8']], [0x44, ['datetime', 16]],
  [0x8000c, ['complex single', 8, 'Float32']], [0x10000d, ['complex double', 16, 'Float64']]
]);
const tdms_epoch = 2082844800000n;
const tdms_extended_bit = 1n << 112n;
const tdms_daqmx_raw = 0xffffffff;
const tdms_raw_input = 0xffffffff;
const tdms_daqmx_types = [5, 1, 6, 2, 7, 3, 8, 4, 9, 10];
// NIST ITS-90 SRD 60 ranges and coefficients in descending polynomial order.
// https://doi.org/10.18434/T4S888
const tdms_thermocouples = new Map([
  // Type B
  [10047, { forward: [
    [0, 630.615, [
      6.2990347094e-19, -1.694452924e-15, 1.5668291901e-12, -1.3257931636e-09, 5.9040421171e-06,
      -0.00024650818346, 0
    ]],
    [630.615, 1820, [
      -9.3791330289e-25, 9.8975640821e-21, -4.4515431033e-17, 1.1109794013e-13, -1.6835344864e-10,
      1.5785280164e-07, -8.4885104785e-05, 0.02857174747, -3.8938168621
    ]],
  ], inverse: [
    [0.291, 2.431, [
      -2.474286, 29.88675, -155.23037, 455.08542, -833.45952, 1005.2644, -847.65304, 699.715, 98.423321
    ]],
    [2.431, 13.82, [
      -2.4878585e-06, 0.00018661696, -0.0060625199, 0.1119587, -1.2965303, 9.9160804, -52.742887, 285.10504,
      213.15071
    ]],
  ] }],
  // Type E
  [10055, { forward: [
    [-270, 0, [
      -3.4657842013e-29, -5.5827328721e-26, -3.9673619516e-23, -1.6414776355e-20, -4.3979497391e-18,
      -8.0370123621e-16, -1.0287605534e-13, -9.3214058667e-12, -5.9452583057e-10, -2.5800160843e-08,
      -7.7998048686e-07, 4.5410977124e-05, 0.058665508708, 0
    ]],
    [0, 1000, [
      3.5960899481e-28, -1.4388041782e-24, 2.1489217569e-21, -1.2536600497e-18, -1.9197495504e-16,
      6.502440327e-13, -3.3056896652e-10, 2.8908407212e-08, 4.5032275582e-05, 0.05866550871, 0
    ]],
  ], inverse: [
    [-8.825, 0, [
      -1.156489e-05, -0.0003403403, -0.0041360199, -0.026084314, -0.092502871, -0.15859697, -0.4351497,
      16.977288, 0
    ]],
    [0, 76.373, [
      -3.2447087e-14, 1.0629823e-11, -1.3735879e-09, 8.4036165e-08, -1.7896001e-06, -7.3562749e-05,
      0.0065435585, -0.23301759, 17.057035, 0
    ]],
  ] }],
  // Type J
  [10072, { forward: [
    [-210, 760, [
      1.5631725697e-23, -1.2538395336e-19, 2.0948090697e-16, -1.7052958337e-13, 1.3228195295e-10,
      -8.568106572e-08, 3.047583693e-05, 0.050381187815, 0
    ]],
    [760, 1200, [
      -3.0691369056e-13, 1.5720819004e-09, -3.1847686701e-06, 0.0031787103924, -1.4976127786, 296.45625681
    ]],
  ], inverse: [
    [-8.095, 0, [
      -8.3823321e-05, -0.002396337, -0.028131513, -0.17256713, -0.59086933, -1.0752178, -1.2286185, 19.528268,
      0
    ]],
    [0, 42.919, [
      5.09989e-10, -5.344285e-08, 3.585153e-06, -0.0002549687, 0.01036969, -0.2001204, 19.78425, 0
    ]],
    [42.919, 69.553, [
      4.73886084e-06, -0.00143033468, 0.17027663, -9.9477323, 300.543684, -3113.58187
    ]],
  ] }],
  // Type K
  [10073, { forward: [
    [-270, 0, [
      -1.6322697486e-23, -1.9889266878e-20, -1.0451609365e-17, -3.1088872894e-15, -5.7410327428e-13,
      -6.7509059173e-11, -4.9904828777e-09, -3.2858906784e-07, 2.3622373598e-05, 0.039450128025, 0
    ]],
    [0, 1372, [
      -1.2104721275e-26, 9.7151147152e-23, -3.2020720003e-19, 5.6075059059e-16, -5.6072844889e-13,
      3.1840945719e-10, -9.9457592874e-08, 1.8558770032e-05, 0.038921204975, -0.017600413686
    ], [0.1185976, -0.0001183432, 126.9686]],
  ], inverse: [
    [-5.891, 0, [
      -0.00051920577, -0.010450598, -0.086632643, -0.37342377, -0.8977354, -1.0833638, -1.1662878, 25.173462,
      0
    ]],
    [0, 20.644, [
      -1.052755e-08, 1.057734e-06, -4.41303e-05, 0.0009804036, -0.01228034, 0.0831527, -0.2503131, 0.07860106,
      25.08355, 0
    ]],
    [20.644, 54.886, [
      -3.11081e-08, 8.802193e-06, -0.0009650715, 0.05464731, -1.646031, 48.30222, -131.8058
    ]],
  ] }],
  // Type N
  [10077, { forward: [
    [-270, 0, [
      -9.3419667835e-20, -7.6089300791e-17, -2.2653438003e-14, -2.6303357716e-12, -4.6412039759e-11,
      -9.3841111554e-08, 1.0957484228e-05, 0.026159105962, 0
    ]],
    [0, 1300, [
      -3.0682196151e-29, 2.0849229339e-25, -6.0863245607e-22, 9.9745338992e-19, -1.0063471519e-15,
      6.4311819339e-13, -2.5261169794e-10, 4.3825627237e-08, 1.571014188e-05, 0.025929394601, 0
    ]],
  ], inverse: [
    [-3.99, 0, [
      0.0073138868, 0.11582665, 0.77075166, 2.7754916, 5.8488586, 7.2060525, 5.2229312, 1.1010485, 38.436847,
      0
    ]],
    [0, 20.613, [
      -7.98156e-08, 5.3928e-06, -0.000117272, -2.12169e-06, 0.0470205, -1.08267, 38.6896, 0
    ]],
    [20.613, 47.513, [
      7.767022e-07, -0.0001274371, 0.009855391, -0.3915159, 33.00943, 19.72485
    ]],
  ] }],
  // Type R
  [10082, { forward: [
    [-50, 1064.18, [
      -2.81038625251e-27, 1.57716482367e-23, -3.73105886191e-20, 5.00777441034e-17, -4.62347666298e-14,
      3.56916001063e-11, -2.38855693017e-08, 1.39166589782e-05, 0.00528961729765, 0
    ]],
    [1064.18, 1664.5, [
      -2.93359668173e-16, 2.05305291024e-12, -7.64085947576e-09, 1.59564501865e-05, -0.00252061251332,
      2.95157925316
    ]],
    [1664.5, 1768.1, [
      -9.34633971046e-15, -3.45895706453e-08, 0.000171280280471, -0.268819888545, 152.232118209
    ]],
  ], inverse: [
    [-0.226, 1.923, [
      -3.3187769, 31.353611, -126.07281, 282.39471, -389.539, 351.45659, -227.0358, 130.68619, -93.83529,
      188.9138, 0
    ]],
    [1.923, 13.228, [
      6.481976217e-08, -5.31340179e-06, 0.0001994710149, -0.004458750426, 0.06468412046, -0.624942836,
      4.031129726, -18.44024844, 147.2644573, 13.34584505
    ]],
    [11.361, 19.739, [
      0.0001492290091, -0.0119157791, 0.4279433549, -8.342197663, 155.3962042, -81.99599416
    ]],
    [19.739, 21.103, [
      0.2560740231, -19.52394635, 558.2903813, -7023.729171, 34061.77836
    ]],
  ] }],
  // Type S
  [10085, { forward: [
    [-50, 1064.18, [
      2.71443176145e-24, -1.25068871393e-20, 2.55744251786e-17, -3.31465196389e-14, 3.22028823036e-11,
      -2.32477968689e-08, 1.2593428974e-05, 0.00540313308631, 0
    ]],
    [1064.18, 1664.5, [
      1.29989605174e-14, -1.64856259209e-09, 6.54805192818e-06, 0.00334509311344, 1.32900444085
    ]],
    [1664.5, 1768.1, [
      -9.43223690612e-15, -3.30439046987e-08, 0.000163693574641, -0.258430516752, 146.628232636
    ]],
  ], inverse: [
    [-0.235, 1.874, [
      2.7978626, -23.4181944, 82.302788, -159.085941, 188.821343, -152.248592, 102.23743, -80.0504062,
      184.94946, 0
    ]],
    [1.874, 11.95, [
      8.211272125e-09, -1.447379511e-07, 2.183475087e-05, -0.0012916375, 0.03187963771, -0.4163257839,
      3.145945973, -15.34713402, 146.6298863, 12.91507177
    ]],
    [10.332, 17.536, [
      0.000208161889, -0.01441693666, 0.4719686976, -8.536869453, 162.1573104, -80.87801117
    ]],
    [17.536, 18.693, [
      0.624720542, -42.65693686, 1092.657613, -12358.92298, 53338.75126
    ]],
  ] }],
  // Type T
  [10086, { forward: [
    [-270, 0, [
      7.9795153927e-31, 1.3945027062e-27, 1.079553927e-24, 4.8768662286e-22, 1.4251594779e-19,
      2.8213521925e-17, 3.8493939883e-15, 3.6071154205e-13, 2.2651156593e-11, 9.0138019559e-10,
      2.0032973554e-08, 1.1844323105e-07, 4.4194434347e-05, 0.038748106364, 0
    ]],
    [0, 400, [
      -2.7512901673e-20, 4.547913529e-17, -3.0815758772e-14, 1.0996880928e-11, -2.1882256846e-09,
      2.0618243404e-07, 3.329222788e-05, 0.038748106364, 0
    ]],
  ], inverse: [
    [-5.603, 0, [
      0.0012668171, 0.020241446, 0.13304473, 0.42527777, 0.79018692, -0.21316967, 25.949192, 0
    ]],
    [0, 20.872, [
      -7.293422e-07, 6.048144e-05, -0.002165394, 0.04637791, -0.7602961, 25.928, 0
    ]],
  ] }],
]);
const fits_pixels = new Map([[8, ['uint8', 'Uint8']], [16, ['int16', 'Int16']], [32, ['int32', 'Int32']],
  [64, ['int64', 'BigInt64']], [-32, ['single', 'Float32']], [-64, ['double', 'Float64']]]);
const fits_columns = { L: [1, 'logical'], X: [0, 'bit'], B: [1, 'uint8', 'Uint8'], I: [2, 'int16', 'Int16'],
  J: [4, 'int32', 'Int32'], K: [8, 'int64', 'BigInt64'], A: [1, 'char'], E: [4, 'single', 'Float32'],
  D: [8, 'double', 'Float64'], C: [8, 'complex single', 'Float32'], M: [16, 'complex double', 'Float64'],
  P: [8, 'variable array'], Q: [16, 'variable array'] };

/**
 * Class for JSLAB file system submodule.
 */
class PRDC_JSLAB_LIB_FILE_SYSTEM {

  /**
   * Initializes a new instance of the file system submodule.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
    this._binary_files = new WeakMap();
    this._datastore_readers = new WeakMap();
    this._mat_types = new WeakMap();
    this._mat73_object_files = new WeakMap();
    this._mat73_objects = new WeakMap();
    this._mat73_string_arrays = new WeakMap();
    this._mat73_string_slots = new WeakMap();
  }

  /**
   * Opens typed records over a file. Desktop handles expose lazy, zero-based Data indexing.
   * @param {string} path File to open.
   * @param {Object} [options] Format, Offset, Repeat, Writable and MachineFormat.
   * @returns {Promise<Object>} Map handle with read, write, flush, and close operations.
   */
  async memmapfile(path, { Format = 'uint8', Offset = 0, Repeat = Infinity, Writable = false, MachineFormat = 'native' } = {}) {
    const { env, execution, lang } = this.jsl.inter;
    const structured = Array.isArray(Format);
    const [fields, width] = this._mappedFields(Format);
    const little = this._binaryByteOrder(MachineFormat);
    const limit = Repeat * width;
    if(!Number.isSafeInteger(Offset) || Offset < 0 || Repeat !== Infinity &&
        (!Number.isSafeInteger(Repeat) || Repeat < 0 || !Number.isSafeInteger(Offset + limit)) || typeof Writable !== 'boolean') {
      throw new RangeError(lang.string(178));
    }
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    const filename = this._sciencePath(path);
    if(typeof env.openMappedFile !== 'function') throw new Error(/* lang-fixed */ 'File mapping is unavailable on this host');
    const adapter = await env.openMappedFile(filename, Offset, limit, Writable);
    let release;
    try {
      signal?.throwIfAborted();
      if(adapter.length < limit && Repeat !== Infinity) throw new RangeError(/* lang-fixed */ 'Requested records exceed the file size');
      const length = Math.floor(adapter.length / width);
      let closed = false;
      const check = (start, count) => {
        if(closed) throw new Error(/* lang-fixed */ 'The file mapping is closed');
        if(!Number.isSafeInteger(start) || !Number.isSafeInteger(count) || start < 0 || count < 0 || count > length - start) {
          throw new RangeError(/* lang-fixed */ 'Record index exceeds the mapped range');
        }
      };
      const close = () => {
        if(closed) return;
        closed = true;
        try { return adapter.close(); } finally { release?.(); }
      };
      const read = (start = 0, count = length - start) => {
        check(start, count);
        const decode = bytes => {
          const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          return Array.from({ length: count }, (_, index) => {
            const position = index * width;
            if(!structured) return this._mappedDecode(view, position, fields[0], little);
            return Object.fromEntries(fields.map(field =>
              [field.name, this._mappedDecode(view, position + field.offset, field, little)]));
          });
        };
        const bytes = adapter.read(start * width, count * width);
        return adapter.native ? decode(bytes) : bytes.then(decode);
      };
      const write = (start, input) => {
        if(!Writable) throw new Error(/* lang-fixed */ 'The file mapping is read-only');
        const values = Array.isArray(input) || ArrayBuffer.isView(input) ? input : [input];
        check(start, values.length);
        const bytes = new Uint8Array(values.length * width);
        const view = new DataView(bytes.buffer);
        for(let i = 0; i < values.length; i++) {
          const record = values[i];
          for(const field of fields) {
            if(structured && (!record || !Object.hasOwn(record, field.name))) throw new TypeError(lang.string(178));
            this._mappedEncode(view, i * width + field.offset, field, little, structured ? record[field.name] : record);
          }
        }
        adapter.write(start * width, bytes);
        return values.length;
      };
      const field_access = (index, field, assign, value) => {
        check(index, 1);
        const offset = index * width + field.offset;
        if(assign && !Writable) throw new Error(/* lang-fixed */ 'The file mapping is read-only');
        const bytes = assign ? new Uint8Array(field.size) : adapter.read(offset, field.size);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if(!assign) return this._mappedDecode(view, 0, field, little);
        this._mappedEncode(view, 0, field, little, value);
        adapter.write(offset, bytes);
      };
      const data = adapter.native ? this._mappedData(length, structured, fields, read, write, field_access) : undefined;
      const format = structured ? Object.freeze(fields.map(field => Object.freeze([field.type, field.shape, field.name]))) : Format;
      const handle = Object.freeze({ Filename: filename, Format: format, Offset, Repeat, Writable, IsNative: adapter.native, length,
        get Data() {
          if(!adapter.native) throw new Error(/* lang-fixed */ 'Use await read() with browser file views');
          return data;
        },
        set Data(values) {
          if(!values || values.length !== length) throw new RangeError(/* lang-fixed */ 'Data must supply every mapped record');
          write(0, values);
        },
        read, write, close,
        flush: () => { check(0, 0); return adapter.flush?.(); }
      });
      release = this.jsl.addForCleanup(handle, close);
      return handle;
    } catch(error) {
      await adapter.close();
      throw error;
    }
  }

  /**
   * Parses a simple storage type or a list of typed record fields.
   * @param {string|Array} format Storage format.
   * @returns {Array} Fields with byte offsets and record size.
   */
  _mappedFields(format) {
    const entries = Array.isArray(format) ? format : [[format, [], undefined]];
    const names = new Set();
    let offset = 0;
    const fail = () => new RangeError(/* lang-fixed */ 'Invalid mapped record format');
    if(!entries.length) throw fail();
    const fields = entries.map(entry => {
      if(!Array.isArray(entry) || entry.length !== 3) throw fail();
      const [type, shape, name] = entry;
      if(typeof type !== 'string' || !/^[a-z][a-z0-9]*$/.test(type) || !Array.isArray(shape) || shape.length > 32 ||
          shape.some(size => !Number.isSafeInteger(size) || size < 1) ||
          Array.isArray(format) && (typeof name !== 'string' || !name || names.has(name))) throw fail();
      names.add(name);
      const precision = this._binaryPrecision('*' + type);
      const count = shape.reduce((size, dim) => size * dim, 1);
      const size = count * precision.bytes;
      const field = { name, type, shape: Object.freeze(shape.slice()), size, count, offset, precision };
      offset += size;
      if(!Number.isSafeInteger(offset)) throw fail();
      return field;
    });
    return [fields, offset];
  }

  /**
   * Decodes a mapped field using MATLAB's column-major field layout.
   * @param {DataView} view Record data.
   * @param {number} offset Field byte offset.
   * @param {Object} field Field metadata.
   * @param {boolean} little Byte order.
   * @returns {*} Scalar or shaped field value.
   */
  _mappedDecode(view, offset, { shape, count, precision }, little) {
    if(count === 1) return view[precision.read](offset, little);
    return this.jsl.inter.array._buildND(shape, indices => {
      let index = 0, stride = 1;
      for(let axis = 0; axis < shape.length; axis++) {
        index += indices[axis] * stride;
        stride *= shape[axis];
      }
      return view[precision.read](offset + index * precision.bytes, little);
    });
  }

  /**
   * Encodes a field in column-major order before writing the mapped bytes.
   * @param {DataView} view Destination copy.
   * @param {number} offset Field byte offset.
   * @param {Object} field Field metadata.
   * @param {boolean} little Byte order.
   * @param {*} value New field value.
   * @returns {void}
   */
  _mappedEncode(view, offset, field, little, value) {
    const { shape, values } = this._scienceArrayData(value);
    if(values.length !== field.count || shape.length > 1 &&
        (shape.length !== field.shape.length || shape.some((size, axis) => size !== field.shape[axis])) ||
        values.some(value => typeof value !== 'number' && typeof value !== 'bigint')) {
      throw new TypeError(/* lang-fixed */ 'Value does not match the mapped field');
    }
    const { precision } = field;
    values.forEach((value, index) => view[precision.write](offset + index * precision.bytes, precision.source(value), little));
  }

  /**
   * Provides lazy desktop indexing over mapped records without exposing native pointers.
   * @param {number} length Record count.
   * @param {boolean} structured Whether records have named fields.
   * @param {Object[]} fields Format metadata.
   * @param {Function} read Record reader.
   * @param {Function} write Record writer.
   * @param {Function} field_access Single-field reader and writer.
   * @returns {Object} Zero-based mapped data view.
   */
  _mappedData(length, structured, fields, read, write, field_access) {
    const record = index => {
      if(!structured) return read(index, 1)[0];
      const result = Object.create(null);
      for(const field of fields) Object.defineProperty(result, field.name, { enumerable: true,
        get: () => field_access(index, field, false), set: value => field_access(index, field, true, value) });
      return Object.freeze(result);
    };
    const index_of = key => typeof key === 'string' && /^(?:0|[1-9]\d*)$/.test(key) ? Number(key) : -1;
    const field_of = key => structured && length === 1 ? fields.find(field => field.name === key) : undefined;
    return new Proxy(Object.create(null), {
      get: (_, key) => {
        if(key === 'length') return length;
        if(key === Symbol.iterator) return function*() { for(let i = 0; i < length; i++) yield record(i); };
        const index = index_of(key);
        if(index >= 0 && index < length) return record(index);
        const field = field_of(key);
        if(field) return field_access(0, field, false);
      },
      set: (_, key, value) => {
        const index = index_of(key), field = field_of(key);
        if(index >= 0) write(index, [value]);
        else if(field) field_access(0, field, true, value);
        else return false;
        return true;
      }
    });
  }

  /**
   * Lists FITS headers, image geometry, and table schemas without decoding payloads.
   * @param {string} path Workspace file path.
   * @returns {Promise<Object>} File and header-data unit descriptions.
   */
  async fitsinfo(path) {
    const { filename, bytes, units } = await this._fitsSource(path);
    const categories = { IMAGE: 'Image', COMPRESSED: 'Image', TABLE: 'AsciiTable', BINTABLE: 'BinaryTable' };
    const categories_by_unit = units.map((unit, index) => index === 0 ? 'Primary' : categories[unit.kind] ?? 'Unknown');
    const table_labels = { AsciiTable: 'ASCII Table', BinaryTable: 'Binary Table' };
    const Contents = categories_by_unit.map(category => table_labels[category] ?? category);
    const info = { Filename: filename, FileSize: bytes.byteLength, Contents };
    const mapped = units.map((unit, index) => {
      const { cards, keywords, axes, start, length, kind, groups } = unit;
      const result = { Index: index + 1, Name: keywords.get('EXTNAME') ?? '', Offset: start, DataSize: length, Keywords: cards };
      if(kind === 'BINTABLE' || kind === 'TABLE') {
        const Columns = this._fitsColumns(unit);
        Object.assign(result, { Rows: axes[1], RowSize: axes[0], NFields: Columns.length, Columns,
          FieldFormat: Columns.map(field => field.Format), FieldPrecision: Columns.map(field => field.DataType),
          Intercept: Columns.map(field => field.Intercept), Slope: Columns.map(field => field.Slope),
          MissingDataValue: Columns.map(field => field.MissingDataValue), CompressedImage: keywords.get('ZIMAGE') === true });
      } else {
        const image = this._fitsImageLayout(unit);
        Object.assign(result, { Size: this._fitsShape(image.axes), DataType: fits_pixels.get(image.bitpix)[0],
          MissingDataValue: keywords.get('BLANK') ?? keywords.get('ZBLANK') ?? null,
          Slope: keywords.get('BSCALE') ?? 1, Intercept: keywords.get('BZERO') ?? 0 });
        if(kind === 'COMPRESSED') Object.assign(result, { CompressedImage: true, Compression: keywords.get('ZCMPTYPE'),
          TileSize: this._fitsShape(image.tiles) });
        if(groups) Object.assign(result, { RandomGroups: true, GroupCount: unit.gcount, Parameters: this._fitsGroupParameters(unit) });
      }
      if(index > 0) (info[categories_by_unit[index]] ??= []).push(result);
      return result;
    });
    info.PrimaryData = mapped[0];
    return info;
  }

  /**
   * Reads a FITS image or a selected ASCII or binary table extension.
   * @param {string} path Workspace file path.
   * @param {string|Object} [extension='primary'] Extension type, EXTNAME, or options.
   * @param {number} [index=1] One-based index among matching extensions.
   * @param {Object|string} [options] Raw, PixelRegion, GroupIndices, TableRows and TableColumns, or the raw flag.
   * @returns {Promise<Array>} Image data or an array of table columns.
   */
  async fitsread(path, extension = 'primary', index = 1, options = {}) {
    if(extension && typeof extension === 'object') {
      options = extension;
      extension = options.Extension ?? 'primary';
      index = options.Index ?? 1;
    } else if(typeof index === 'string' || index && typeof index === 'object') {
      options = index;
      index = 1;
    }
    if(extension === 'raw') {
      extension = 'primary';
      options = 'raw';
    }
    if(options === 'raw') options = { Raw: true };
    const { Raw = false, PixelRegion, GroupIndices, TableRows, TableColumns } = options;
    const { codec, view, bytes, units } = await this._fitsSource(path);
    if(typeof extension !== 'string' || !Number.isSafeInteger(index) || index < 1) throw new RangeError(this.jsl.inter.lang.string(178));
    const selector = extension.toUpperCase();
    const alias = { PRIMARY: 'PRIMARY', IMAGE: 'IMAGE', ASCIITABLE: 'TABLE', BINARYTABLE: 'BINTABLE', UNKNOWN: 'UNKNOWN' };
    let unit = units.filter(unit => {
      if(selector === 'IMAGE') return unit.kind === 'IMAGE' || unit.kind === 'COMPRESSED';
      if(selector === 'RANDOMGROUPS') return unit.groups;
      return Object.hasOwn(alias, selector) ? unit.kind === alias[selector] :
        String(unit.keywords.get('EXTNAME') ?? '').toUpperCase() === selector;
    })[index - 1];
    if(selector === 'PRIMARY' && unit && !unit.axes.length && units[1]?.kind === 'COMPRESSED' &&
        units[1].keywords.get('ZSIMPLE') === true) unit = units[1];
    if(!unit) throw new Error(/* lang-fixed */ '@fitsread: Extension not found ' + extension);
    if(GroupIndices !== undefined && !unit.groups) throw new RangeError(this.jsl.inter.lang.string(178));
    if(unit.kind === 'PRIMARY' || unit.kind === 'IMAGE' || unit.kind === 'COMPRESSED') {
      if(TableRows !== undefined || TableColumns !== undefined) throw new RangeError(this.jsl.inter.lang.string(178));
      if(unit.kind === 'COMPRESSED') return this._fitsReadCompressed(bytes, units.indexOf(unit) + 1, unit, PixelRegion, Raw);
      if(unit.groups) return this._fitsReadGroups(codec, bytes, view, unit, PixelRegion, Raw, GroupIndices);
      return this._fitsReadImage(codec, bytes, view, unit, PixelRegion, Raw);
    }
    if(unit.kind === 'TABLE' || unit.kind === 'BINTABLE') {
      if(PixelRegion !== undefined) throw new RangeError(this.jsl.inter.lang.string(178));
      const rows = this._fitsIndices(TableRows, unit.axes[1]);
      const columns = this._fitsColumns(unit);
      return this._fitsIndices(TableColumns, columns.length).map(index => {
        const column = columns[index];
        return rows.map(row => this._fitsTableCell(view, unit, column, row, Raw));
      });
    }
    return bytes.slice(unit.start, unit.start + unit.length);
  }

  /**
   * Loads a FITS snapshot and indexes its header-data units.
   * @param {string} path Workspace file path.
   * @returns {Promise<Object>} Codec, path and indexed data.
   */
  async _fitsSource(path) {
    const { env, execution } = this.jsl.inter;
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    const filename = this._sciencePath(path);
    const [codec, bytes] = await Promise.all([env.getFITSCodec(), this._scienceSnapshot(filename)]);
    signal?.throwIfAborted();
    if(!bytes) throw new Error(/* lang-fixed */ '@fits: File not found ' + filename);
    return { codec, filename, bytes, units: this._fitsIndex(codec, bytes),
      view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
  }

  /**
   * Scans FITS logical blocks using each HDU's declared layout.
   * @param {Object} codec FITS codec.
   * @param {Uint8Array} bytes File bytes.
   * @returns {Object[]} Indexed header-data units.
   */
  _fitsIndex(codec, bytes) {
    const units = [], decoder = new TextDecoder('ascii');
    for(let offset = 0; offset < bytes.length;) {
      const header_size = codec.ParseHeader.getHeaderByteLength(bytes, offset);
      const start = offset + header_size;
      if(start > bytes.length) throw new RangeError(/* lang-fixed */ '@fits: Truncated header block');
      const cards = [], keywords = new Map();
      for(let position = offset; position < start; position += 80) {
        const card = decoder.decode(bytes.subarray(position, position + 80));
        const name = card.slice(0, 8).trim();
        if(name === 'END') break;
        if(!name) continue;
        const value = card[8] === '=' ? this._fitsCardValue(card.slice(10)) : [card.slice(8).trimEnd(), ''];
        cards.push([name, ...value]);
        keywords.set(name, value[0]);
      }
      const extension = keywords.get('XTENSION');
      if(!units.length ? cards[0]?.[0] !== 'SIMPLE' || keywords.get('SIMPLE') !== true :
        cards[0]?.[0] !== 'XTENSION' || typeof extension !== 'string') throw new Error(/* lang-fixed */ '@fits: Invalid HDU header');
      const bitpix = keywords.get('BITPIX'), rank = keywords.get('NAXIS');
      const pcount = keywords.get('PCOUNT') ?? 0, gcount = keywords.get('GCOUNT') ?? 1;
      if(!fits_pixels.has(bitpix) || !Number.isInteger(rank) || rank < 0 || rank > 999 ||
          !Number.isSafeInteger(pcount) || pcount < 0 || !Number.isSafeInteger(gcount) || gcount < 1) {
        throw new RangeError(/* lang-fixed */ '@fits: Invalid HDU dimensions or pixel format');
      }
      const axes = Array.from({ length: rank }, (_, axis) => keywords.get('NAXIS' + (axis + 1)));
      if(axes.some(size => !Number.isSafeInteger(size) || size < 0)) throw new RangeError(/* lang-fixed */ '@fits: Invalid axis length');
      const groups = keywords.get('GROUPS') === true;
      if(groups && (units.length || axes[0] !== 0 || axes.length < 2)) {
        throw new RangeError(/* lang-fixed */ '@fits: Invalid random groups layout');
      }
      const dimensions = groups ? axes.slice(1) : axes;
      const elements = dimensions.length ? dimensions.reduce((total, axis) => total * axis, 1) : 0;
      const length = (elements + pcount) * gcount * Math.abs(bitpix) / 8;
      const next = start + Math.ceil(length / 2880) * 2880;
      if(!Number.isSafeInteger(length) || next > bytes.length) throw new RangeError(/* lang-fixed */ '@fits: Truncated data unit');
      const kind = units.length === 0 ? 'PRIMARY' : extension === 'BINTABLE' && keywords.get('ZIMAGE') === true ? 'COMPRESSED' :
        ['IMAGE', 'TABLE', 'BINTABLE'].includes(extension) ? extension : 'UNKNOWN';
      units.push({ kind, start, length, bitpix, axes, cards, keywords, groups, gcount, pcount });
      offset = next;
    }
    if(!units.length) throw new Error(/* lang-fixed */ '@fits: File contains no header-data units');
    return units;
  }

  /**
   * Parses a FITS keyword value, preserving escaped strings and large integers.
   * @param {string} text Value and optional comment.
   * @returns {Array} Value and comment.
   */
  _fitsCardValue(text) {
    const source = text.trimStart();
    if(source.startsWith("'")) {
      const quoted = /^'((?:[^']|'')*)'\s*(?:\/\s*(.*))?$/.exec(source.trimEnd());
      if(!quoted) throw new Error(/* lang-fixed */ '@fits: Invalid quoted header value');
      return [quoted[1].replaceAll("''", "'").trimEnd(), quoted[2] ?? ''];
    }
    const divider = source.indexOf('/');
    const raw = (divider < 0 ? source : source.slice(0, divider)).trim();
    const comment = divider < 0 ? '' : source.slice(divider + 1).trim();
    if(raw === 'T' || raw === 'F') return [raw === 'T', comment];
    if(/^[+-]?\d+$/.test(raw)) {
      const integer = BigInt(raw);
      return [Number.isSafeInteger(Number(integer)) ? Number(integer) : integer, comment];
    }
    const number = raw && Number(raw.replace(/[Dd]/, 'E'));
    return [raw && !Number.isNaN(number) ? number : raw, comment];
  }

  /**
   * Converts FITS X-Y axes to the workspace's row-column image order.
   * @param {number[]} axes FITS axes.
   * @returns {number[]} Image shape.
   */
  _fitsShape(axes) {
    return axes.length <= 1 ? axes.slice() : [axes[1], axes[0], ...axes.slice(2)];
  }

  /**
   * Returns the MATLAB image array shape, omitting trailing singleton axes beyond rows and columns.
   * @param {number[][]} ranges Pixel indices selected for each image axis.
   * @returns {number[]} Result dimensions in MATLAB order.
   */
  _fitsImageResultShape(ranges) {
    const shape = ranges.map(range => range.size);
    while(shape.length > 2 && shape.at(-1) === 1) shape.pop();
    return shape;
  }

  /**
   * Determines the image axes and pixel type from a FITS HDU.
   * @param {Object} unit Parsed FITS header and data metadata.
   * @returns {Object} Logical image dimensions, independent of compressed storage or group parameters.
   */
  _fitsImageLayout(unit) {
    const { keywords, kind, groups } = unit;
    if(kind !== 'COMPRESSED') return { axes: groups ? unit.axes.slice(1) : unit.axes, bitpix: unit.bitpix };
    const rank = keywords.get('ZNAXIS');
    const bitpix = keywords.get('ZBITPIX');
    if(!fits_pixels.has(bitpix) || !Number.isSafeInteger(rank) || rank < 1 || rank > 6) {
      throw new RangeError(/* lang-fixed */ '@fits: Invalid compressed image format');
    }
    const axes = Array.from({ length: rank }, (_, index) => keywords.get('ZNAXIS' + (index + 1)));
    const tiles = axes.map((size, index) => keywords.get('ZTILE' + (index + 1)) ?? (index === 0 ? size : 1));
    if(axes.some(size => !Number.isSafeInteger(size) || size < 1) || tiles.some(size => !Number.isSafeInteger(size) || size < 1)) {
      throw new RangeError(/* lang-fixed */ '@fits: Invalid compressed image dimensions');
    }
    return { axes, bitpix, tiles };
  }

  /**
   * Normalizes a pixel region to a zero-based start and a positive step and size on each axis.
   * @param {number[]} shape Workspace image shape.
   * @param {Array} [region] One-based inclusive region per dimension.
   * @returns {Object[]} Normalized ranges in workspace axis order.
   */
  _fitsPixelRanges(shape, region) {
    const { array, lang } = this.jsl.inter;
    if(region === undefined) return shape.map(size => ({ first: 0, step: 1, size }));
    if(!Array.isArray(region) || region.length !== shape.length) throw new RangeError(lang.string(178));
    return region.map((input, axis) => {
      const vector = typeof input === 'number' ? [input] : input;
      if(!array._isNDSequence(vector) || vector.length < 1 || vector.length > 3) throw new RangeError(lang.string(178));
      const first = vector[0], step = vector.length === 3 ? vector[1] : 1;
      const end = vector.length === 1 ? shape[axis] : vector[vector.length - 1];
      if(!Number.isSafeInteger(first) || !Number.isSafeInteger(step) || !Number.isSafeInteger(end) ||
          first < 1 || step < 1 || end < first || end > shape[axis]) throw new RangeError(lang.string(178));
      return { first: first - 1, step, size: Math.floor((end - first) / step) + 1 };
    });
  }

  /**
   * Extracts random-group parameter names, scales, and offsets from the FITS header.
   * @param {Object} unit Parsed FITS parameter count and header keywords.
   * @returns {Object[]} Ordered group parameters and their independently applied scales.
   */
  _fitsGroupParameters({ pcount, keywords }) {
    return Array.from({ length: pcount }, (_, index) => ({
      Name: keywords.get('PTYPE' + (index + 1)) ?? '',
      Slope: keywords.get('PSCAL' + (index + 1)) ?? 1,
      Intercept: keywords.get('PZERO' + (index + 1)) ?? 0
    }));
  }

  /**
   * Reads selected random groups, preserving repeated parameter names by position.
   * @param {Object} codec FITS pixel conversion helpers.
   * @param {Uint8Array} bytes Entire FITS snapshot.
   * @param {DataView} view View over the snapshot.
   * @param {Object} unit Parsed random-group HDU.
   * @param {Array|undefined} pixel_region Pixel indices selected along each axis.
   * @param {boolean} raw Whether to return unscaled values.
   * @param {Array|undefined} selection Requested random-group indices.
   * @returns {Object[]} Selected groups and their parameters and pixels.
   */
  _fitsReadGroups(codec, bytes, view, unit, pixel_region, raw, selection) {
    const { start, length, bitpix, gcount, pcount } = unit;
    const axes = this._fitsImageLayout(unit).axes;
    const [, getter] = fits_pixels.get(bitpix);
    const width = Math.abs(bitpix) / 8;
    const names = this._fitsGroupParameters(unit);
    const group_bytes = length / gcount;
    return this._fitsIndices(selection, gcount).map(index => {
      const offset = start + index * group_bytes;
      const parameters = names.map(({ Slope, Intercept }, parameter) => {
        const value = view['get' + getter](offset + parameter * width, false);
        return raw ? value : this._fitsScale(value, Slope, Intercept);
      });
      const image = { ...unit, axes, start: offset + pcount * width, length: group_bytes - pcount * width };
      return { Index: index + 1, Parameters: parameters, Data: this._fitsReadImage(codec, bytes, view, image, pixel_region, raw) };
    });
  }

  /**
   * Decompresses and reshapes only the requested pixels through the shared CFITSIO codec.
   * @param {Uint8Array} bytes FITS snapshot.
   * @param {number} hdu One-based HDU index.
   * @param {Object} unit Parsed compressed image HDU.
   * @param {Array|undefined} pixel_region Requested pixel ranges.
   * @param {boolean} raw Whether to return unscaled pixels.
   * @returns {Promise<Array>} Selected image in MATLAB order.
   */
  async _fitsReadCompressed(bytes, hdu, unit, pixel_region, raw) {
    const { env, array, execution } = this.jsl.inter;
    const { keywords } = unit;
    const { axes, bitpix } = this._fitsImageLayout(unit);
    const ranges = this._fitsPixelRanges(this._fitsShape(axes), pixel_region);
    const fits_ranges = this._fitsShape(ranges);
    const count = array._countND(ranges.map(range => range.size));
    const Data = { '8': Uint8Array, '16': Int16Array, '32': Int32Array, '64': BigInt64Array,
      '-32': Float32Array, '-64': Float64Array }[bitpix];
    const size = count * Data.BYTES_PER_ELEMENT;
    if(size > 0x7fffffff || bytes.length > 0x7fffffff || axes.some(axis => axis > 0x7fffffff) ||
        fits_ranges.some(range => range.step > 0x7fffffff)) throw new RangeError(/* lang-fixed */ '@fitsread: Image selection exceeds WASM limits');
    const signal = execution?.signal?.();
    const wasm = await env.getFitsFileWasm();
    signal?.throwIfAborted();
    const allocations = [];
    const allocate = length => {
      const pointer = wasm._malloc(length);
      if(!pointer) throw new RangeError(/* lang-fixed */ '@fitsread: Cannot allocate image decoder memory');
      allocations.push(pointer);
      return pointer;
    };
    try {
      const input = allocate(bytes.length), region = allocate(axes.length * 12), output = allocate(size);
      wasm.HEAPU8.set(bytes, input);
      const values = new Int32Array(wasm.HEAPU8.buffer, region, axes.length * 3);
      fits_ranges.forEach(({ first, step, size }, index) => {
        values[index] = first + 1;
        values[axes.length + index] = first + (size - 1) * step + 1;
        values[axes.length * 2 + index] = step;
      });
      const status = wasm._jsl_fits_read_region(input, bytes.length, hdu, bitpix, region, region + axes.length * 4,
        region + axes.length * 8, output);
      if(status) throw new Error(/* lang-fixed */ '@fitsread: CFITSIO could not decode image (status ' + status + ')');
      signal?.throwIfAborted();
      const pixels = new Data(wasm.HEAPU8.buffer, output, count);
      const scale = keywords.get('BSCALE') ?? 1, zero = keywords.get('BZERO') ?? 0;
      const blank = bitpix > 0 ? keywords.get('BLANK') ?? keywords.get('ZBLANK') : undefined;
      return array._buildND(this._fitsImageResultShape(ranges), indices => {
        let address = 0, multiplier = 1;
        this._fitsShape(indices).forEach((index, axis) => {
          address += index * multiplier;
          multiplier *= fits_ranges[axis].size;
        });
        return raw ? pixels[address] : this._fitsScale(pixels[address], scale, zero, blank);
      });
    } finally {
      for(const pointer of allocations) wasm._free(pointer);
    }
  }

  /**
   * Reads a FITS image in workspace row-column order with optional pixel subsampling.
   * @param {Object} codec FITS codec.
   * @param {Uint8Array} bytes File bytes.
   * @param {DataView} view File data view.
   * @param {Object} unit Image header and offset.
   * @param {Array} [pixel_region] One-based inclusive region per workspace dimension.
   * @param {boolean} raw Whether to bypass scaling and missing-value conversion.
   * @returns {Array} Image data.
   */
  _fitsReadImage(codec, bytes, view, unit, pixel_region, raw) {
    const { array } = this.jsl.inter;
    const { axes, bitpix, keywords, start, length } = unit;
    const shape = this._fitsShape(axes);
    if(!shape.length) return [];
    const width = Math.abs(bitpix) / 8;
    const [, getter] = fits_pixels.get(bitpix);
    const scale = keywords.get('BSCALE') ?? 1, zero = keywords.get('BZERO') ?? 0, blank = keywords.get('BLANK');
    const ranges = this._fitsPixelRanges(shape, pixel_region);
    const flat = pixel_region === undefined ? codec.ParsePayload.createTypedArray(bytes.subarray(start, start + length), bitpix) : undefined;
    const result_shape = unit.groups ? ranges.map(range => range.size) : this._fitsImageResultShape(ranges);
    return array._buildND(result_shape, indices => {
      const pixel = this._fitsShape(ranges.map(({ first, step }, axis) => first + (indices[axis] ?? 0) * step));
      let address = 0, multiplier = 1;
      for(let axis = 0; axis < axes.length; axis++) {
        address += pixel[axis] * multiplier;
        multiplier *= axes[axis];
      }
      const value = flat ? flat[address] : view['get' + getter](start + address * width, false);
      return raw ? value : this._fitsScale(value, scale, zero, blank);
    });
  }

  /**
   * Applies FITS scale and offset while preserving exact integral 64-bit values.
   * @param {number|bigint} value Stored value.
   * @param {number|bigint} scale Scale factor.
   * @param {number|bigint} zero Offset.
   * @param {number|bigint} [blank] Missing value marker.
   * @returns {number|bigint} Physical value or NaN.
   */
  _fitsScale(value, scale, zero, blank) {
    if(blank !== undefined && (typeof value === 'bigint' ?
      (typeof blank === 'bigint' || Number.isSafeInteger(blank)) && value === BigInt(blank) : value === blank)) return NaN;
    if(typeof value === 'bigint' && (typeof scale === 'bigint' || Number.isSafeInteger(scale)) &&
        (typeof zero === 'bigint' || Number.isSafeInteger(zero))) return value * BigInt(scale) + BigInt(zero);
    return Number(value) * Number(scale) + Number(zero);
  }

  /**
   * Describes fixed-width FITS table columns and heap descriptors.
   * @param {Object} unit Indexed table extension.
   * @returns {Object[]} Column types, offsets, and scaling metadata.
   */
  _fitsColumns(unit) {
    const { keywords, axes, kind } = unit;
    const count = keywords.get('TFIELDS');
    if(!Number.isSafeInteger(count) || count < 0 || count > 999) throw new RangeError(/* lang-fixed */ '@fits: Invalid table field count');
    let next = 0;
    return Array.from({ length: count }, (_, i) => {
      const column = i + 1, format = keywords.get('TFORM' + column);
      const binary = kind === 'BINTABLE';
      const match = typeof format === 'string' && (binary ? /^(\d*)([LXBIJKAEDCMPQ])([LXBIJKAEDCM])?(?:\(\d*\))?$/ :
        /^([AIFED])(\d+)(?:\.(\d+))?$/).exec(format);
      if(!match) throw new Error(/* lang-fixed */ '@fits: Unsupported table field format ' + format);
      const code = binary ? match[2] : match[1];
      const heap_type = binary ? match[3] : undefined;
      if(binary && ((code === 'P' || code === 'Q') !== Boolean(heap_type))) {
        throw new Error(/* lang-fixed */ '@fits: Invalid binary table field format ' + format);
      }
      const repeat = binary ? Number(match[1] || 1) : 1;
      const width = binary ? code === 'X' ? Math.ceil(repeat / 8) : repeat * fits_columns[code][0] : Number(match[2]);
      const offset = binary ? next : Number(keywords.get('TBCOL' + column)) - 1;
      if(!Number.isSafeInteger(width) || width < 0 || !Number.isSafeInteger(offset) || offset < 0 || offset + width > axes[0]) {
        throw new RangeError(/* lang-fixed */ '@fits: Table field exceeds row width');
      }
      next = offset + width;
      return { Name: keywords.get('TTYPE' + column) ?? '', Format: format, Code: code, Repeat: repeat, Offset: offset,
        Width: width, HeapType: heap_type, Decimals: !binary && match[3] !== undefined ? Number(match[3]) : undefined,
        DataType: binary ? fits_columns[code][1] : { A: 'char', I: 'integer', E: 'single', F: 'double', D: 'double' }[code],
        Unit: keywords.get('TUNIT' + column) ?? '', Slope: keywords.get('TSCAL' + column) ?? 1,
        Intercept: keywords.get('TZERO' + column) ?? 0, MissingDataValue: keywords.get('TNULL' + column) };
    });
  }

  /**
   * Validates FITS table row or column indices and converts them to zero-based offsets.
   * @param {number|number[]} [indices] One-based indices.
   * @param {number} size Axis length.
   * @returns {number[]} Zero-based indices.
   */
  _fitsIndices(indices, size) {
    if(indices === undefined) return Array.from({ length: size }, (_, index) => index);
    const selection = typeof indices === 'number' ? [indices] : indices;
    if(!this.jsl.inter.array._isNDSequence(selection) ||
        Array.from(selection).some((index, i) => !Number.isSafeInteger(index) || index < 1 || index > size ||
          i > 0 && index <= selection[i - 1])) throw new RangeError(this.jsl.inter.lang.string(178));
    return Array.from(selection, index => index - 1);
  }

  /**
   * Decodes one FITS ASCII or binary table cell.
   * @param {DataView} view File data view.
   * @param {Object} unit Indexed table extension.
   * @param {Object} column Column format and scaling.
   * @param {number} row Zero-based row index.
   * @param {boolean} raw Whether to bypass scaling and missing values.
   * @returns {*} FITS cell value.
   */
  _fitsTableCell(view, unit, column, row, raw) {
    const { Code, Repeat, Offset, Width, Slope, Intercept, MissingDataValue, Decimals } = column;
    const pos = unit.start + row * unit.axes[0] + Offset;
    if(unit.kind === 'TABLE' || Code === 'A') {
      const text = new TextDecoder('ascii').decode(new Uint8Array(view.buffer, view.byteOffset + pos, Width));
      const field = text.trim();
      if(Code === 'A') return !raw && MissingDataValue !== undefined && field === String(MissingDataValue).trim() ? '' : text.trimEnd();
      const missing = MissingDataValue !== undefined && field === String(MissingDataValue).trim();
      if(!field || missing) return raw ? field : NaN;
      const normalized = field.replace(/\s/g, '').replace(/[Dd]/, 'E');
      let number = Number(normalized);
      if(Decimals !== undefined && !normalized.split(/[Ee]/)[0].includes('.')) number *= 10 ** -Decimals;
      const value = Code === 'I' && /^[+-]?\d+$/.test(field) && !Number.isSafeInteger(number) ? BigInt(field) : number;
      return raw ? value : this._fitsScale(value, Slope, Intercept);
    }
    if(Code === 'P' || Code === 'Q') {
      const descriptor_size = Code === 'P' ? 4 : 8;
      const getter = Code === 'P' ? 'getInt32' : 'getBigInt64';
      const rows_end = unit.axes[0] * unit.axes[1];
      const heap = unit.keywords.get('THEAP') ?? rows_end;
      if(!Number.isSafeInteger(heap) || heap < rows_end || heap > unit.length) throw new RangeError(/* lang-fixed */ '@fits: Invalid table heap');
      const arrays = Array.from({ length: Repeat }, (_, i) => {
        const descriptor = pos + i * descriptor_size * 2;
        const count = Number(view[getter](descriptor, false));
        const offset = Number(view[getter](descriptor + descriptor_size, false));
        const type = column.HeapType;
        const length = type === 'X' ? Math.ceil(count / 8) : count * fits_columns[type][0];
        if(!Number.isSafeInteger(count) || !Number.isSafeInteger(offset) || count < 0 || offset < 0 ||
            offset + length > unit.length - heap) throw new RangeError(/* lang-fixed */ '@fits: Invalid variable-length array descriptor');
        return this._fitsBinaryCell(view, unit.start + heap + offset, type, count, column, raw, false);
      });
      return Repeat === 1 ? arrays[0] : arrays;
    }
    return this._fitsBinaryCell(view, pos, Code, Repeat, column, raw, true);
  }

  /**
   * Reads binary FITS fields from the table row or from its heap.
   * @param {DataView} view File data view.
   * @param {number} pos Field byte offset.
   * @param {string} code FITS element code.
   * @param {number} repeat Number of elements.
   * @param {Object} column Scale and missing-value metadata.
   * @param {boolean} raw Whether to bypass scale and missing-value conversion.
   * @param {boolean} scalar Whether one-element fields become scalars.
   * @returns {*} Field value.
   */
  _fitsBinaryCell(view, pos, code, repeat, column, raw, scalar) {
    const { Slope, Intercept, MissingDataValue } = column;
    if(code === 'A') return new TextDecoder('ascii').decode(new Uint8Array(view.buffer, view.byteOffset + pos, repeat)).trimEnd();
    if(code === 'X') return Array.from({ length: repeat }, (_, index) => {
      const value = Boolean(view.getUint8(pos + Math.floor(index / 8)) & (128 >> (index % 8)));
      return raw ? value : Number(value);
    });
    const [width, , getter] = fits_columns[code];
    const values = Array.from({ length: repeat }, (_, index) => {
      const address = pos + index * width;
      if(code === 'L') {
        const value = view.getUint8(address);
        return value === 84 ? true : value === 70 ? false : null;
      }
      const value = view['get' + getter](address, false);
      const real = raw ? value : this._fitsScale(value, Slope, Intercept, MissingDataValue);
      if(code !== 'C' && code !== 'M') return real;
      const imaginary = view['get' + getter](address + width / 2, false);
      return this.jsl.inter.env.math.complex(real, raw ? imaginary : Number(Slope) * imaginary);
    });
    return scalar && repeat === 1 ? values[0] : values;
  }

  /**
   * Writes a FITS image or appends it as an image extension.
   * @param {*} data One-dimensional spectrum, image or data cube in workspace order.
   * @param {string} path Workspace file path.
   * @param {Object} [options] WriteMode, Datatype, Header, ExtensionName, Compression, TileSize and QuantizeLevel.
   * @returns {Promise<boolean>} Whether the data were saved.
   */
  async fitswrite(data, path, { WriteMode = 'overwrite', Datatype, Header = {}, ExtensionName, Compression = 'none',
    TileSize, QuantizeLevel = 0 } = {}) {
    const { env, execution, lang } = this.jsl.inter;
    if(!['overwrite', 'append'].includes(WriteMode)) throw new RangeError(lang.string(178));
    const algorithms = { NONE: 0, RICE_1: 11, GZIP_1: 21, GZIP_2: 22, PLIO_1: 31, HCOMPRESS_1: 41 };
    const algorithm = typeof Compression === 'string' ? algorithms[Compression.toUpperCase()] : undefined;
    if(!Number.isInteger(algorithm) || !Number.isFinite(QuantizeLevel) || QuantizeLevel < 0 ||
        !algorithm && (TileSize !== undefined || QuantizeLevel)) throw new RangeError(lang.string(178));
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    const filename = this._sciencePath(path);
    const [codec, previous] = await Promise.all([env.getFITSCodec(), WriteMode === 'append' ? this._scienceSnapshot(filename) : undefined]);
    const append = Boolean(previous);
    if(append) this._fitsIndex(codec, previous);
    const { axes, bitpix, bytes, zero } = this._fitsEncodeImage(data, Datatype);
    if(algorithm && (axes.some(axis => axis > 0x7fffffff) || !axes.length || axes.length > 6 || axes.includes(0) ||
        TileSize !== undefined && (!Array.isArray(TileSize) || TileSize.length !== axes.length ||
          this._fitsShape(TileSize).some((value, index) => !Number.isSafeInteger(value) || value < 1 || value > axes[index])))) {
      throw new RangeError(lang.string(178));
    }
    if(algorithm && bitpix < 0 && !QuantizeLevel && algorithm !== 21 && algorithm !== 22) {
      throw new Error(/* lang-fixed */ '@fitswrite: Lossless floating-point compression requires GZIP_1 or GZIP_2');
    }
    const extra = new Map();
    for(const [key, value] of Object.entries(Header)) {
      const name = key.toUpperCase();
      if(!/^[A-Z0-9_-]{1,8}$/.test(name) || /^(?:SIMPLE|BITPIX|NAXIS\d*|XTENSION|END|PCOUNT|GCOUNT|EXTEND|CHECKSUM|DATASUM)$/.test(name) ||
          extra.has(name)) throw new RangeError(lang.string(178));
      extra.set(name, value);
    }
    if(zero !== undefined) {
      if(extra.has('BZERO') || extra.has('BSCALE')) throw new Error(/* lang-fixed */ '@fitswrite: Unsigned storage already defines its scaling');
      extra.set('BZERO', zero);
    }
    if(ExtensionName !== undefined) extra.set('EXTNAME', ExtensionName);
    const model = new codec.FITSHeaderManager(false);
    const insert = (header, key, value) => header.insert(new codec.FITSHeaderItem(key, value, ''));
    insert(model, append ? 'XTENSION' : 'SIMPLE', append ? 'IMAGE' : 'T');
    insert(model, 'BITPIX', bitpix);
    insert(model, 'NAXIS', axes.length);
    axes.forEach((size, axis) => insert(model, 'NAXIS' + (axis + 1), size));
    if(append) {
      insert(model, 'PCOUNT', 0);
      insert(model, 'GCOUNT', 1);
    } else insert(model, 'EXTEND', 'T');
    for(const name of extra.keys()) insert(model, name, 0);
    const units = [];
    if(append) {
      const primary = new codec.FITSHeaderManager(false);
      for(const [name, value] of [['SIMPLE', 'T'], ['BITPIX', 8], ['NAXIS', 0], ['EXTEND', 'T']]) insert(primary, name, value);
      units.push(new codec.PrimaryHDU(primary, null, 0, 0, 8, [], null));
    }
    const HDU = append ? codec.ImageHDU : codec.PrimaryHDU;
    units.push(new HDU(model, bytes, 0, bytes.length, bitpix, axes, null));
    let serialized = codec.FITSWriter.createFITSFile(new codec.FITSFile(units));
    this._fitsWriteHeaderValues(append ? serialized.subarray(2880) : serialized, extra);
    if(algorithm) {
      serialized = await this._fitsCompressImage(serialized, append ? 2 : 1, algorithm,
        TileSize ? this._fitsShape(TileSize) : [], QuantizeLevel, signal);
    }
    const unit = append ? serialized.subarray(2880) : serialized;
    let output = unit;
    if(append) {
      output = new Uint8Array(previous.length + unit.length);
      output.set(previous);
      output.set(unit, previous.length);
    }
    signal?.throwIfAborted();
    const saved = typeof env.writeScientificFile === 'function' ?
      await env.writeScientificFile(filename, output, previous, WriteMode === 'append' ? 'update' : 'create') : env.writeFileSync(filename, output);
    if(saved === false) throw new Error(/* lang-fixed */ '@fitswrite: Could not save the file');
    return true;
  }

  /**
   * Compresses a serialized image while preserving the originating FITS header.
   * @param {Uint8Array} bytes Serialized FITS snapshot.
   * @param {number} hdu One-based image HDU index.
   * @param {string} algorithm Compression algorithm.
   * @param {number[]} tiles Tile dimensions.
   * @param {number} quantize Floating-point quantization level.
   * @param {AbortSignal|undefined} signal Cancellation signal for the native conversion.
   * @returns {Promise<Uint8Array>} Compressed FITS snapshot.
   */
  async _fitsCompressImage(bytes, hdu, algorithm, tiles, quantize, signal) {
    if(bytes.length > 0x7fffffff) throw new RangeError(/* lang-fixed */ '@fitswrite: Image exceeds WASM limits');
    const wasm = await this.jsl.inter.env.getFitsFileWasm();
    signal?.throwIfAborted();
    const input = wasm._malloc(bytes.length);
    const settings = wasm._malloc((tiles.length + 2) * 4);
    let output;
    try {
      if(!input || !settings) throw new RangeError(/* lang-fixed */ '@fitswrite: Cannot allocate image encoder memory');
      wasm.HEAPU8.set(bytes, input);
      new Int32Array(wasm.HEAPU8.buffer, settings, tiles.length).set(tiles);
      const result = settings + tiles.length * 4;
      const status = wasm._jsl_fits_compress_image(input, bytes.length, hdu, algorithm, tiles.length, tiles.length ? settings : 0,
        quantize, result, result + 4);
      if(status) throw new Error(/* lang-fixed */ '@fitswrite: CFITSIO could not encode image (status ' + status + ')');
      const refs = new Uint32Array(wasm.HEAPU8.buffer, result, 2);
      output = refs[0];
      signal?.throwIfAborted();
      return wasm.HEAPU8.slice(output, output + refs[1]);
    } finally {
      wasm._free(input);
      wasm._free(settings);
      if(output) wasm._free(output);
    }
  }

  /**
   * Encodes workspace data in big-endian FITS pixel order.
   * @param {*} data Workspace image data.
   * @param {string} [requested] Storage type override.
   * @returns {Object} FITS axes, pixel type, data and optional unsigned offset.
   */
  _fitsEncodeImage(data, requested) {
    const { shape, values } = this._scienceArrayData(data);
    const classes = new Map([[Int8Array, 'int8'], [Uint8Array, 'uint8'], [Int16Array, 'int16'], [Uint16Array, 'uint16'],
      [Int32Array, 'int32'], [Uint32Array, 'uint32'], [BigInt64Array, 'int64'], [BigUint64Array, 'uint64'],
      [Float32Array, 'single'], [Float64Array, 'double']]);
    const type = requested ?? classes.get(data?.constructor) ?? (values.some(value => typeof value === 'bigint') ?
      values.some(value => value > 0x7fffffffffffffffn) ? 'uint64' : 'int64' : 'double');
    const unsigned = { int8: [8, -128], uint16: [16, 32768], uint32: [32, 2147483648], uint64: [64, 9223372036854775808n] };
    const [bitpix, zero] = Object.hasOwn(unsigned, type) ? unsigned[type] :
      [Array.from(fits_pixels).find(([, definition]) => definition[0] === type)?.[0], undefined];
    const invalid = () => new RangeError(/* lang-fixed */ '@fitswrite: Invalid image shape or pixel value');
    if(bitpix === undefined || !shape.length || shape.length > 999) throw invalid();
    const axes = this._fitsShape(shape);
    const width = Math.abs(bitpix) / 8;
    const bytes = new Uint8Array(values.length * width), view = new DataView(bytes.buffer);
    const [, setter] = fits_pixels.get(bitpix);
    const start = bitpix === 8 ? 0n : -(1n << BigInt(bitpix > 0 ? bitpix - 1 : 0));
    const end = bitpix === 8 ? 256n : -start;
    const plane = axes[0] * (axes[1] ?? 1);
    for(let index = 0; index < values.length; index++) {
      const within = index % plane;
      const order = axes.length < 2 ? index : index - within + Math.floor(within / axes[0]) + (within % axes[0]) * axes[1];
      const pixel = values[order];
      if(bitpix > 0) {
        if(typeof pixel !== 'bigint' && !Number.isSafeInteger(pixel)) throw invalid();
        const stored = BigInt(pixel) - BigInt(zero ?? 0);
        if(stored < start || stored >= end) throw invalid();
        view['set' + setter](index * width, bitpix === 64 ? stored : Number(stored), false);
      } else {
        if(typeof pixel !== 'number') throw invalid();
        view['set' + setter](index * width, pixel, false);
      }
    }
    return { axes, bitpix, bytes, zero };
  }

  /**
   * Writes exact optional keyword values into their reserved cards.
   * @param {Uint8Array} unit Serialized FITS HDU.
   * @param {Map} values Extra FITS keyword values.
   * @returns {void}
   */
  _fitsWriteHeaderValues(unit, values) {
    const decoder = new TextDecoder('ascii'), encoder = new TextEncoder();
    for(let offset = 0; offset + 80 <= unit.length; offset += 80) {
      const name = decoder.decode(unit.subarray(offset, offset + 8)).trim();
      if(name === 'END') break;
      if(!values.has(name)) continue;
      const value = values.get(name);
      let card;
      if(name === 'HISTORY' || name === 'COMMENT') card = name.padEnd(8) + String(value);
      else if(typeof value === 'string') card = name.padEnd(8) + "= '" + value.replaceAll("'", "''") + "'";
      else if(typeof value === 'bigint' || Number.isFinite(value) || typeof value === 'boolean') {
        const lexical = typeof value === 'boolean' ? value ? 'T' : 'F' : String(value).toUpperCase();
        card = name.padEnd(8) + '= ' + lexical.padStart(20);
      }
      if(!card || card.length > 80 || /[^\x20-\x7e]/.test(card)) throw new RangeError(/* lang-fixed */ '@fitswrite: Invalid header card ' + name);
      unit.set(encoder.encode(card.padEnd(80)), offset);
    }
  }

  /**
   * Lists TDMS groups, channels, sample counts, units, and file properties.
   * IsIncomplete is true when only the recoverable portion of the final segment was indexed.
   * @param {string} path Workspace file path.
   * @returns {Promise<Object>} TDMS file information.
   */
  async tdmsinfo(path) {
    const { filename, version, root, groups, repair } = await this._tdmsSource(path);
    const fields = ['ChannelGroupName', 'ChannelName', 'DataType', 'NumSamples', 'Unit'];
    const columns = Object.fromEntries(fields.map(name => [name, []]));
    for(const [group, { channels }] of groups) {
      for(const [channel, entry] of channels) {
        columns.ChannelGroupName.push(group);
        columns.ChannelName.push(channel);
        columns.DataType.push(entry.type === tdms_daqmx_raw ? 'DAQmx raw' : tdms_types.get(entry.type)?.[0] ?? 'unknown');
        columns.NumSamples.push(entry.count);
        columns.Unit.push(entry.properties.get('unit_string') ?? '');
      }
    }
    return { Filename: filename, Version: version, IsIncomplete: Boolean(repair), ChannelGroupNames: Array.from(groups.keys()),
      Properties: Object.fromEntries(root.properties), ChannelList: this.jsl.inter.table.table(columns, { VariableNames: fields }) };
  }

  /**
   * Reads one workspace table per selected TDMS group.
   * @param {string} path Workspace file path.
   * @param {Object} [options] ChannelGroupName, ChannelNames, RowTimes, UseWaveformTime and Raw.
   * Raw DAQmx samples with scaler IDs are returned as objects keyed by ID. Digital-line polarity is applied before scaling.
   * @returns {Promise<PRDC_JSLAB_TABLE[]>} Tables or timetables in file order.
   */
  async tdmsread(path, options = {}) {
    const { ChannelGroupName, ChannelNames, RowTimes, UseWaveformTime = false, Raw = false } = options;
    const { view, groups, root } = await this._tdmsSource(path);
    const { table, lang } = this.jsl.inter;
    const selected = ChannelGroupName === undefined ? Array.from(groups) : [[ChannelGroupName, groups.get(ChannelGroupName)]];
    if(ChannelNames !== undefined && ChannelGroupName === undefined && selected.length !== 1 ||
        RowTimes !== undefined && UseWaveformTime) throw new RangeError(lang.string(178));
    return selected.map(([group, entry]) => {
      if(!entry) throw new Error(/* lang-fixed */ '@tdmsread: Unknown group ' + group);
      const names = this._tdmsNames(ChannelNames, Array.from(entry.channels.keys()));
      const channels = names.map(name => {
        const channel = entry.channels.get(name);
        if(!channel) throw new Error(/* lang-fixed */ '@tdmsread: Unknown channel ' + name);
        return channel;
      });
      const columns = Object.fromEntries(names.map((name, index) => {
        const channel = channels[index];
        const values = this._tdmsValues(view, channel);
        return [name, Raw ? values : this._tdmsScale(values, [channel.properties, entry.properties, root.properties],
          channel.type === tdms_daqmx_raw)];
      }));
      const length = channels.reduce((max, channel) => Math.max(max, channel.count), 0);
      for(const values of Object.values(columns)) while(values.length < length) values.push(null);
      if(typeof RowTimes === 'string') {
        if(!Object.hasOwn(columns, RowTimes)) throw new Error(/* lang-fixed */ '@tdmsread: Unknown time channel ' + RowTimes);
        const times = columns[RowTimes];
        delete columns[RowTimes];
        return table.timetable(times, columns, { VariableNames: names.filter(name => name !== RowTimes), RowTimesName: RowTimes });
      }
      const times = UseWaveformTime ? this._tdmsWaveformTimes(channels, length) : RowTimes;
      return times === undefined ? table.table(columns, { VariableNames: names }) :
        table.timetable(times, columns, { VariableNames: names });
    });
  }

  /**
   * Returns file, group, or channel properties as one row of a table.
   * @param {string} path Workspace file path.
   * @param {Object} [options] ChannelGroupName, ChannelName and PropertyNames.
   * @returns {Promise<PRDC_JSLAB_TABLE>} Selected properties.
   */
  async tdmsreadprop(path, { ChannelGroupName, ChannelName, PropertyNames } = {}) {
    const { root, groups } = await this._tdmsSource(path);
    if(ChannelName !== undefined && ChannelGroupName === undefined) throw new RangeError(this.jsl.inter.lang.string(178));
    const group = groups.get(ChannelGroupName);
    const object = ChannelName !== undefined ? group?.channels.get(ChannelName) : ChannelGroupName === undefined ? root : group;
    if(!object) throw new Error(/* lang-fixed */ '@tdmsreadprop: Unknown group or channel');
    const names = this._tdmsNames(PropertyNames, Array.from(object.properties.keys()));
    const columns = Object.fromEntries(names.map(name => {
      if(!object.properties.has(name)) throw new Error(/* lang-fixed */ '@tdmsreadprop: Unknown property ' + name);
      return [name, [object.properties.get(name)]];
    }));
    return names.length ? this.jsl.inter.table.table(columns, { VariableNames: names }) : new this.jsl.inter.table.Table(this.jsl, {}, {}, 1);
  }

  /**
   * Writes JSLAB tables or timetables as TDMS groups, appending to an existing file.
   * @param {string} path Workspace file path.
   * @param {PRDC_JSLAB_TABLE|PRDC_JSLAB_TABLE[]} data One or more groups of channel data.
   * @param {Object} [options] ChannelGroupNames, ChannelTypes, TimeChannel, FileProperties, and DAQmxChannels.
   * DAQmxChannels maps a channel name to { Scalers: [{ ID, DataType }], Digital, Properties, PropertyTypes }.
   * Digital lines use raw storage and receive an identity scale when a single scaler has no explicit scaling.
   * A channel accepts sample records keyed by scaler ID, or scalar samples when it has one scaler.
   * @returns {Promise<boolean>} Whether the file was written.
   */
  async tdmswrite(path, data, { ChannelGroupNames, ChannelTypes = {}, TimeChannel, FileProperties = {}, DAQmxChannels = {} } = {}) {
    const { env, execution, lang } = this.jsl.inter;
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    const filename = this._sciencePath(path);
    const previous = await this._scienceSnapshot(filename);
    const existing = previous ? this._tdmsIndex(previous) : { groups: new Map(), version: 4713 };
    const tables = Array.isArray(data) ? data : [data];
    if(!tables.length || tables.some(table => !Array.isArray(table?.VariableNames) || typeof table.getVariable !== 'function')) {
      throw new TypeError(lang.string(178));
    }
    const occupied = new Set(existing.groups.keys());
    let suffix = 0;
    const names = ChannelGroupNames === undefined ? tables.map(() => {
      let name;
      do { name = 'ChanGrp' + ++suffix; } while(occupied.has(name));
      return name;
    }) : this._tdmsNames(ChannelGroupNames, []);
    if(names.length !== tables.length) throw new RangeError(lang.string(178));
    const path_part = name => "/'" + name.replaceAll("'", "''") + "'";
    const objects = [{ path: '/', properties: FileProperties }];
    if(!DAQmxChannels || typeof DAQmxChannels !== 'object' || Array.isArray(DAQmxChannels)) throw new TypeError(lang.string(178));
    const daqmx_channels = [], daqmx_buffers = [], daqmx_widths = [];
    const unassigned = new Set(Object.keys(DAQmxChannels));
    const has_scaling = properties => Array.from(properties ?? []).some(([name, value]) =>
      name === 'NI_Number_Of_Scales' || /^NI_Scale\[\d+\]_/.test(name) || name === 'NI_Scaling_Status' && value === 'scaled');
    const file_has_scaling = has_scaling(existing.root?.properties) || has_scaling(Object.entries(FileProperties));
    for(let index = 0; index < tables.length; index++) {
      const table = tables[index], group = names[index], group_path = path_part(group);
      const old = existing.groups.get(group);
      const group_has_scaling = file_has_scaling || has_scaling(old?.properties);
      const columns = table.VariableNames.map(name => [name, table.getVariable(name)]);
      if(Array.isArray(table.RowTimes) && TimeChannel !== 'none') {
        const name = TimeChannel ?? table.RowTimesName ?? 'Time';
        if(typeof name !== 'string' || !name || name.includes('\0') || table.VariableNames.includes(name)) {
          throw new RangeError(lang.string(178));
        }
        columns.unshift([name, table.RowTimes]);
      }
      objects.push({ path: group_path, properties: {} });
      for(const [name, values] of columns) {
        if(!name || name.includes('\0')) throw new RangeError(lang.string(178));
        const previous_channel = old?.channels.get(name);
        const old_type = previous_channel?.type;
        const channel_path = group_path + path_part(name);
        if(Object.hasOwn(DAQmxChannels, name)) {
          const type = Object.hasOwn(ChannelTypes, name) ? this._tdmsWriteType(values[0], ChannelTypes[name]) :
            old_type ?? tdms_daqmx_raw;
          const channel = this._tdmsPackDaqmxChannel(channel_path, values, type, DAQmxChannels[name], previous_channel,
            daqmx_buffers, daqmx_widths, existing.little);
          if(channel.daqmx.digital && channel.daqmx.scalers.length === 1 && !group_has_scaling &&
              !has_scaling(previous_channel?.properties) && !has_scaling(Object.entries(channel.properties))) {
            this._tdmsSetDigitalIdentityScale(channel);
          }
          daqmx_channels.push(channel);
          unassigned.delete(name);
          continue;
        }
        if(old_type === tdms_daqmx_raw) {
          throw new TypeError(/* lang-fixed */ '@tdmswrite: Cannot write DAQmx raw channel ' + name);
        }
        const type = Object.hasOwn(ChannelTypes, name) ? this._tdmsWriteType(values[0], ChannelTypes[name]) :
          old_type ?? (values.some(value => typeof value === 'bigint' && value > 0x7fffffffffffffffn) ? 8 : this._tdmsWriteType(values[0]));
        if(old_type !== undefined && type !== old_type) throw new TypeError(/* lang-fixed */ '@tdmswrite: Channel type changed for ' + name);
        objects.push({ path: channel_path, properties: {}, type, values });
      }
    }
    if(unassigned.size) throw new Error(/* lang-fixed */ '@tdmswrite: Unknown DAQmx channel ' + [...unassigned][0]);
    const repair = existing.repair;
    const preserved = repair?.end ?? previous?.length ?? 0;
    let parts = previous ? [previous.subarray(0, preserved)] : [];
    if(repair?.channels?.length) {
      const recovered = repair.channels.map(({ recovered, ...object }) => ({ ...object, samples: recovered.samples,
        raw_parts: this._tdmsRecoveredBytes(previous, recovered) }));
      parts = parts.concat(this._tdmsPackSegment(recovered, existing.version, repair.little));
    }
    if(repair?.daqmx) {
      const { channels, buffers } = repair.daqmx;
      const blocks = buffers.map(({ start, available, size }) => {
        const source = previous.subarray(start, start + available);
        if(available === size) return source;
        // Tail padding belongs to unused bytes in a stride, outside every recovered scaler value.
        const padded = new Uint8Array(size);
        padded.set(source);
        return padded;
      });
      parts = parts.concat(this._tdmsPackSegment(channels, existing.version, repair.little, blocks));
    }
    parts = parts.concat(this._tdmsPackSegment(objects, existing.version, existing.little));
    if(daqmx_channels.length) {
      parts = parts.concat(this._tdmsPackSegment(daqmx_channels, existing.version, existing.little, daqmx_buffers));
    }
    const snapshot = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
    let position = 0;
    for(const part of parts) {
      snapshot.set(part, position);
      position += part.length;
    }
    if(repair?.segment !== undefined) {
      new DataView(snapshot.buffer).setBigUint64(repair.segment + 12, BigInt(preserved - repair.segment - 28), repair.little);
    }
    signal?.throwIfAborted();
    const saved = typeof env.writeScientificFile === 'function' ?
      await env.writeScientificFile(filename, snapshot, previous, 'update') : env.writeFileSync(filename, snapshot);
    if(saved === false) throw new Error(/* lang-fixed */ '@tdmswrite: Could not save the file');
    return true;
  }

  /**
   * Packs raw DAQmx scalers into acquisition buffers and a segment-local channel layout.
   * @param {string} path Escaped channel path.
   * @param {Array} values Channel samples.
   * @param {number} type TDMS channel type.
   * @param {Object} options Scaler list, digital mode and channel properties.
   * @param {Object} previous Earlier channel definition when appending.
   * @param {Uint8Array[]} buffers Acquisition buffers in raw data order.
   * @param {number[]} widths Shared buffer strides.
   * @param {boolean} [little=true] Segment byte order.
   * @returns {Object} Encoded channel metadata.
   */
  _tdmsPackDaqmxChannel(path, values, type, options, previous, buffers, widths, little = true) {
    const invalid = () => new TypeError(/* lang-fixed */ '@tdmswrite: Invalid DAQmx channel layout ' + path);
    const { Scalers, Digital = false, Properties = {}, PropertyTypes = {} } = options ?? {};
    if(typeof Digital !== 'boolean' || !Array.isArray(Scalers) || !Scalers.length ||
        !Properties || typeof Properties !== 'object' || Array.isArray(Properties) ||
        !PropertyTypes || typeof PropertyTypes !== 'object' || Array.isArray(PropertyTypes)) throw invalid();
    if(Digital && type !== tdms_daqmx_raw) {
      throw new TypeError(/* lang-fixed */ '@tdmswrite: DAQmx digital-line channels use raw storage. Omit ChannelTypes when creating ' + path);
    }
    const ids = new Set();
    const scalers = Scalers.map(scaler => {
      const { ID, DataType } = scaler ?? {};
      if(!Number.isSafeInteger(ID) || ID < 0 || ID > 0xffffffff || ids.has(ID)) throw invalid();
      ids.add(ID);
      const default_type = type === tdms_daqmx_raw ? Digital ? 'uint8' : 'int16' : tdms_types.get(type)[0];
      const data_type = this._tdmsWriteType(undefined, DataType ?? default_type);
      const code = data_type === 0x44 ? 0xffffffff : tdms_daqmx_types.indexOf(data_type);
      if(code < 0 || Digital && data_type !== 5) throw invalid();
      return { id: ID, code, type: data_type };
    });
    if(type !== tdms_daqmx_raw && (scalers.length !== 1 || type !== scalers[0].type)) throw invalid();
    if(previous && (previous.type !== type || previous.layout?.digital !== Digital ||
        previous.layout.scalers?.length !== scalers.length || scalers.some(scaler =>
          !previous.layout.scalers.some(old => old.id === scaler.id && old.type === scaler.type)))) {
      throw invalid();
    }
    for(const scaler of scalers) {
      const samples = values.map(value => {
        const record = value && typeof value === 'object' && Object.hasOwn(value, scaler.id);
        if(!record && scalers.length !== 1) throw invalid();
        const sample = record ? value[scaler.id] : value;
        if(!Digital) return sample;
        if(sample !== false && sample !== true && sample !== 0 && sample !== 1) throw invalid();
        return Number(sample);
      });
      const [bytes] = this._tdmsEncodeValues(scaler.type, samples, little);
      scaler.buffer = buffers.length;
      scaler.position = 0;
      scaler.bitmap = 0;
      widths.push(tdms_types.get(scaler.type)[1]);
      buffers.push(bytes);
    }
    return { path, type, samples: values.length, properties: Properties, property_types: PropertyTypes,
      daqmx: { digital: Digital, scalers, widths } };
  }

  /**
   * Gives NI readers an explicit route from a single digital scaler to the logical line.
   * @param {Object} channel Parsed DAQmx digital channel metadata.
   * @returns {void}
   */
  _tdmsSetDigitalIdentityScale(channel) {
    const [{ id }] = channel.daqmx.scalers;
    if(id > tdms_raw_input - 2) {
      throw new RangeError(/* lang-fixed */ '@tdmswrite: Digital scaler ID leaves no room for the identity scale');
    }
    const scale = 'NI_Scale[' + (id + 1) + ']_';
    channel.properties = { ...channel.properties, NI_Number_Of_Scales: id + 2,
      [scale + 'Scale_Type']: 'Linear', [scale + 'Linear_Input_Source']: id,
      [scale + 'Linear_Slope']: 1, [scale + 'Linear_Y_Intercept']: 0 };
    channel.property_types = { ...channel.property_types, NI_Number_Of_Scales: 'uint32',
      [scale + 'Linear_Input_Source']: 'uint32', [scale + 'Linear_Slope']: 'double', [scale + 'Linear_Y_Intercept']: 'double' };
  }

  /**
   * Encodes a standard segment or copies a recovered DAQmx acquisition chunk.
   * @param {Object[]} objects File, group and channel objects to encode.
   * @param {number} version TDMS version.
   * @param {boolean} [little=true] Byte order of the new segment.
   * @param {Uint8Array[]} [daqmx_buffers] Recovered acquisition data in buffer order.
   * @returns {Uint8Array[]} Lead-in, metadata and raw data parts in file order.
   */
  _tdmsPackSegment(objects, version, little = true, daqmx_buffers) {
    const metadata = [], blocks = daqmx_buffers ?? [], encoder = new TextEncoder();
    const uint = value => {
      const bytes = new Uint8Array(4);
      new DataView(bytes.buffer).setUint32(0, value, little);
      return bytes;
    };
    const uint64 = value => {
      const bytes = new Uint8Array(8);
      new DataView(bytes.buffer).setBigUint64(0, BigInt(value), little);
      return bytes;
    };
    const string = value => {
      const bytes = encoder.encode(value);
      metadata.push(uint(bytes.length), bytes);
    };
    metadata.push(uint(objects.length));
    for(const object of objects) {
      string(object.path);
      if(object.daqmx) {
        const { digital, scalers, widths } = object.daqmx;
        metadata.push(uint(digital ? 0x126a : 0x1269), uint(object.type), uint(1), uint64(object.samples), uint(scalers.length));
        for(const { code, buffer, position, bitmap, id } of scalers) {
          metadata.push(uint(code), uint(buffer), uint(position), digital ? Uint8Array.of(bitmap) : uint(bitmap), uint(id));
        }
        metadata.push(uint(widths.length));
        for(const width of widths) metadata.push(uint(width));
      } else if(object.values || object.raw_parts) {
        const values = object.raw_parts ?? this._tdmsEncodeValues(object.type, object.values, little);
        const size = values.reduce((sum, part) => sum + part.length, 0);
        const strings = object.type === 0x20;
        metadata.push(uint(strings ? 28 : 20), uint(object.type), uint(1), uint64(object.samples ?? object.values.length));
        if(strings) metadata.push(uint64(size));
        blocks.push(...values);
      } else metadata.push(uint(0xffffffff));
      const properties = Object.entries(object.properties);
      metadata.push(uint(properties.length));
      for(const [name, value] of properties) {
        if(!name || name.includes('\0')) throw new RangeError(this.jsl.inter.lang.string(178));
        const type = this._tdmsWriteType(value, object.property_types && Object.hasOwn(object.property_types, name) ?
          object.property_types[name] : undefined);
        string(name);
        metadata.push(uint(type));
        if(type === 0x20) string(value);
        else metadata.push(...this._tdmsEncodeValues(type, [value], little));
      }
    }
    const meta_bytes = metadata.reduce((sum, part) => sum + part.length, 0);
    const raw_bytes = blocks.reduce((sum, part) => sum + part.length, 0);
    const lead = new DataView(new ArrayBuffer(28));
    lead.setUint32(0, 0x5444536d, false);
    lead.setUint32(4, (raw_bytes ? 14 : 6) | (little ? 0 : 64) | (daqmx_buffers ? 128 : 0), true);
    lead.setUint32(8, version, little);
    lead.setBigUint64(12, BigInt(meta_bytes + raw_bytes), little);
    lead.setBigUint64(20, BigInt(meta_bytes), little);
    return [new Uint8Array(lead.buffer)].concat(metadata, blocks);
  }

  /**
   * Selects the TDMS storage type for a workspace value.
   * @param {*} value Sample or property value.
   * @param {string} [type_name] Explicit channel type.
   * @returns {number} TDMS type code.
   */
  _tdmsWriteType(value, type_name) {
    if(type_name !== undefined) {
      const match = Array.from(tdms_types).find(([, definition]) => definition[0] === type_name);
      if(match) return match[0];
    } else {
      if(value === undefined || typeof value === 'number') return 10;
      if(typeof value === 'boolean') return 0x21;
      if(typeof value === 'string') return 0x20;
      if(typeof value === 'bigint') return value > 0x7fffffffffffffffn ? 8 : 4;
      if(this.jsl.inter.env.math.isBigNumber(value)) return 11;
      if(Object.prototype.toString.call(value) === '[object Date]') return 0x44;
      if(value?.isComplex) return 0x10000d;
    }
    throw new TypeError(/* lang-fixed */ '@tdmswrite: Unsupported data type');
  }

  /**
   * Encodes fixed-width data or the offset table and UTF-8 content of a string channel.
   * @param {number} type TDMS type code.
   * @param {Array} values Data values.
   * @param {boolean} little Byte order of the new segment.
   * @returns {Uint8Array[]} Contiguous byte buffers for the channel.
   */
  _tdmsEncodeValues(type, values, little) {
    const [, width, writer] = tdms_types.get(type);
    const fail = () => new TypeError(/* lang-fixed */ '@tdmswrite: A value is incompatible with the channel type');
    if(type === 0x20) {
      const offsets = new Uint8Array(values.length * 4), view = new DataView(offsets.buffer), encoder = new TextEncoder();
      let size = 0;
      const strings = values.map((value, index) => {
        if(typeof value !== 'string') throw fail();
        const bytes = encoder.encode(value);
        size += bytes.length;
        if(size > 0xffffffff) throw fail();
        view.setUint32(index * 4, size, little);
        return bytes;
      });
      const text = new Uint8Array(size);
      let offset = 0;
      for(const bytes of strings) {
        text.set(bytes, offset);
        offset += bytes.length;
      }
      return [offsets, text];
    }
    const bytes = new Uint8Array(width * values.length), view = new DataView(bytes.buffer);
    for(let i = 0; i < values.length; i++) {
      const value = values[i], offset = i * width;
      if(type === 0x44) {
        if(Object.prototype.toString.call(value) !== '[object Date]' || !Number.isFinite(Number(value))) throw fail();
        const ms = BigInt(Number(value)) + tdms_epoch;
        const remainder = (ms % 1000n + 1000n) % 1000n;
        view.setBigUint64(offset + (little ? 0 : 8), (remainder << 64n) / 1000n, little);
        view.setBigInt64(offset + (little ? 8 : 0), (ms - remainder) / 1000n, little);
      } else if(type === 0x8000c || type === 0x10000d) {
        if(!value?.isComplex || typeof value.re !== 'number' || typeof value.im !== 'number') throw fail();
        view['set' + writer](offset, value.re, little);
        view['set' + writer](offset + width / 2, value.im, little);
      } else if(type === 11 || type === 27) {
        if(typeof value !== 'number' && typeof value !== 'bigint' && !this.jsl.inter.env.math.isBigNumber(value)) throw fail();
        this._tdmsWriteExtended(view, offset, value, little);
      } else if(type === 0x21) {
        if(typeof value !== 'boolean') throw fail();
        view.setUint8(offset, Number(value));
      } else if(type <= 8) {
        if(typeof value !== 'bigint' && !Number.isSafeInteger(value)) throw fail();
        const integer = BigInt(value), signed = type <= 4;
        const limit = 1n << BigInt(width * 8 - Number(signed));
        if(integer < (signed ? -limit : 0n) || integer >= limit) throw fail();
        view['set' + writer](offset, width === 8 ? integer : Number(integer), little);
      } else {
        if(typeof value !== 'number') throw fail();
        view['set' + writer](offset, value, little);
      }
    }
    return [bytes];
  }

  /**
   * Loads the file and indexes TDMS segments and channel data locations.
   * @param {string} path Workspace file path.
   * @returns {Promise<Object>} File path and parsed index.
   */
  async _tdmsSource(path) {
    const signal = this.jsl.inter.execution?.signal?.();
    signal?.throwIfAborted();
    const filename = this._sciencePath(path);
    const bytes = await this._scienceSnapshot(filename);
    signal?.throwIfAborted();
    if(!bytes) throw new Error(/* lang-fixed */ '@tdms: File not found ' + filename);
    return { filename, ...this._tdmsIndex(bytes) };
  }

  /**
   * Indexes TDMS lead-ins and channel data blocks without decoding raw samples.
   * @param {Uint8Array} bytes File snapshot.
   * @returns {Object} Data view, objects and version.
   */
  _tdmsIndex(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const root = { properties: new Map() }, groups = new Map(), objects = new Map([['/', root]]);
    let list = new Map(), offset = 0, version, little, repair;
    do {
      if(offset && bytes.length - offset < 28 &&
          bytes.subarray(offset, offset + 4).every((byte, index) => byte === 'TDSm'.charCodeAt(index))) {
        repair = { end: offset };
        break;
      }
      if(bytes.length - offset < 28 || view.getUint32(offset, false) !== 0x5444536d) {
        throw new Error(/* lang-fixed */ '@tdms: Expected a TDMS segment at byte ' + offset);
      }
      const flags = view.getUint32(offset + 4, true);
      const segment_little = !(flags & 64);
      const daqmx = Boolean(flags & 128);
      const segment_version = view.getUint32(offset + 8, segment_little);
      if(segment_version !== 4712 && segment_version !== 4713) throw new Error(/* lang-fixed */ '@tdms: Unknown TDMS version ' + segment_version);
      const base = offset + 28;
      const length = view.getBigUint64(offset + 12, segment_little);
      const metadata_size = view.getBigUint64(offset + 20, segment_little);
      if(metadata_size > length) throw new RangeError(/* lang-fixed */ '@tdms: Invalid segment offsets');
      const available = BigInt(bytes.length - base);
      const incomplete = length > available;
      if(metadata_size > available) {
        if(!offset) throw new RangeError(/* lang-fixed */ '@tdms: Truncated metadata in the first segment');
        repair = { end: offset };
        break;
      }
      const next = incomplete ? bytes.length : base + Number(length);
      const raw = base + Number(metadata_size);
      version = segment_version;
      little = segment_little;
      if(flags & 2) list = this._tdmsMetadata(view, base, raw, little, flags & 4 ? new Map() : list, objects, groups, daqmx);
      if(incomplete) repair = { segment: offset, little };
      const end = flags & 8 ? this._tdmsBlocks(view, list, raw, next, little, Boolean(flags & 32), repair, daqmx) : raw;
      if(repair) repair.end = end;
      else if(end !== next) throw new RangeError(/* lang-fixed */ '@tdms: Unexpected data in a metadata-only segment');
      offset = next;
    } while(offset < bytes.length);
    return { view, root, groups, version, little, repair };
  }

  /**
   * Parses TDMS metadata and updates active channel layouts across segments.
   * @param {DataView} view File data view.
   * @param {number} start Metadata offset.
   * @param {number} end End of metadata.
   * @param {boolean} little Byte order.
   * @param {Map} list Active objects and layouts in file order.
   * @param {Map} objects All known objects by path.
   * @param {Map} groups Known groups by name.
   * @param {boolean} daqmx Whether the segment stores DAQmx raw data.
   * @returns {Map} Updated active object layouts.
   */
  _tdmsMetadata(view, start, end, little, list, objects, groups, daqmx) {
    let offset = start;
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const take = count => {
      if(count > end - offset) throw new RangeError(/* lang-fixed */ '@tdms: Truncated metadata');
      const position = offset;
      offset += count;
      return position;
    };
    const uint = () => view.getUint32(take(4), little);
    const string = () => {
      const size = uint();
      return decoder.decode(new Uint8Array(view.buffer, view.byteOffset + take(size), size));
    };
    const count = uint();
    if(count > (end - offset) / 12) throw new RangeError(/* lang-fixed */ '@tdms: Invalid object count');
    for(let i = 0; i < count; i++) {
      const path = string(), index_length = uint();
      const object = this._tdmsObject(objects, groups, path);
      let layout;
      if(index_length === 0) {
        layout = object.layout;
        if(!layout) throw new Error(/* lang-fixed */ '@tdms: Raw data index has no earlier definition');
      } else if(index_length !== 0xffffffff) {
        const daqmx_index = daqmx && (index_length === 0x1269 || index_length === 0x126a);
        if(!daqmx_index && index_length < 20) throw new RangeError(/* lang-fixed */ '@tdms: Invalid raw data index');
        const limit = offset + index_length - 4;
        const type = uint(), dimension = uint();
        const samples = Number(view.getBigUint64(take(8), little));
        const definition = tdms_types.get(type);
        if(dimension !== 1 || !(definition || daqmx_index && type === tdms_daqmx_raw) || !Number.isSafeInteger(samples) || !object.blocks ||
            object.type !== undefined && object.type !== type) throw new Error(/* lang-fixed */ '@tdms: Unsupported channel layout ' + path);
        if(daqmx_index) {
          layout = this._tdmsDaqmxLayout(view, uint, take, little, index_length === 0x126a, samples, type);
        } else {
          const width = definition[1];
          const bytes = type === 0x20 ? Number(view.getBigUint64(take(8), little)) : samples * width;
          if(!Number.isSafeInteger(bytes) || offset > limit || type === 0x20 && bytes < samples * 4) {
            throw new RangeError(/* lang-fixed */ '@tdms: Invalid raw data size');
          }
          take(limit - offset);
          layout = { samples, width, bytes };
        }
        object.type = type;
        object.layout = layout;
      }
      list.set(object, layout);
      const properties = uint();
      for(let property = 0; property < properties; property++) {
        const name = string(), type = uint();
        if(type === 0x20) object.properties.set(name, string());
        else {
          const definition = tdms_types.get(type);
          if(!definition) throw new Error(/* lang-fixed */ '@tdms: Unsupported property type ' + type);
          object.properties.set(name, this._tdmsValue(view, take(definition[1]), type, little));
        }
      }
    }
    if(offset !== end) {
      // NI streaming files can zero-fill the metadata before the next sector boundary.
      const padding = new Uint8Array(view.buffer, view.byteOffset + offset, end - offset);
      if(padding.some(byte => byte !== 0)) {
        throw new RangeError(/* lang-fixed */ '@tdms: Metadata does not match the declared size');
      }
    }
    return list;
  }

  /**
   * Reads the scaler and acquisition buffer definitions from a DAQmx raw index.
   * @param {DataView} view File data view.
   * @param {Function} uint Reads an unsigned metadata word.
   * @param {Function} take Reserves bytes from the bounded metadata section.
   * @param {boolean} little Byte order.
   * @param {boolean} digital Whether the index uses digital-line scalers.
   * @param {number} samples Samples per chunk.
   * @param {number} type TDMS channel type.
   * @returns {Object} Raw layout in acquisition buffer order.
   */
  _tdmsDaqmxLayout(view, uint, take, little, digital, samples, type) {
    const count = uint(), size = digital ? 17 : 20, start = take(count * size);
    const scalers = Array.from({ length: count }, (_, index) => {
      const offset = start + index * size;
      const code = view.getUint32(offset, little);
      const data_type = code === 0xffffffff ? 0x44 : tdms_daqmx_types[code];
      const buffer = view.getUint32(offset + 4, little);
      const position = view.getUint32(offset + 8, little);
      const bitmap = digital ? view.getUint8(offset + 12) : view.getUint32(offset + 12, little);
      return { id: view.getUint32(offset + size - 4, little), type: data_type, code, buffer, position, bitmap,
        byte: digital ? Math.floor(position / 8) : position, bit: digital ? position % 8 : undefined };
    });
    const buffer_count = uint(), buffer_start = take(buffer_count * 4);
    const widths = Array.from({ length: buffer_count }, (_, index) => view.getUint32(buffer_start + index * 4, little));
    if(!scalers.length || new Set(scalers.map(({ id }) => id)).size !== count ||
        type !== tdms_daqmx_raw && (count !== 1 || scalers[0].type !== type) || scalers.some(scaler => {
          const width = tdms_types.get(scaler.type)?.[1];
          return !width || scaler.buffer >= widths.length || scaler.byte + width > widths[scaler.buffer] ||
            digital && ![1, 2, 3, 4, 5, 6, 7, 8].includes(scaler.type);
        })) throw new RangeError(/* lang-fixed */ '@tdms: Invalid DAQmx raw layout');
    return { samples, scalers, widths, digital };
  }

  /**
   * Gets or creates an object in a TDMS file hierarchy.
   * @param {Map} objects Objects indexed by escaped path.
   * @param {Map} groups Groups indexed by name.
   * @param {string} path TDMS object path.
   * @returns {Object} File, group, or channel object.
   */
  _tdmsObject(objects, groups, path) {
    if(objects.has(path)) return objects.get(path);
    const parts = /^\/'((?:[^']|'')*)'(?:\/'((?:[^']|'')*)')?$/.exec(path);
    if(!parts) throw new Error(/* lang-fixed */ '@tdms: Invalid object path ' + path);
    const group_name = parts[1].replaceAll("''", "'");
    const channel_name = parts[2]?.replaceAll("''", "'");
    if(!groups.has(group_name)) groups.set(group_name, { properties: new Map(), channels: new Map() });
    const group = groups.get(group_name);
    if(channel_name !== undefined && !group.channels.has(channel_name)) {
      group.channels.set(channel_name, { path, properties: new Map(), count: 0, blocks: [] });
    }
    const object = channel_name === undefined ? group : group.channels.get(channel_name);
    objects.set(path, object);
    return object;
  }

  /**
   * Records offsets and strides for channel blocks in a segment.
   * @param {DataView} view File data view.
   * @param {Map} list Active objects in raw data order.
   * @param {number} start Raw data offset.
   * @param {number} end End of raw data.
   * @param {boolean} little Byte order.
   * @param {boolean} interleaved Whether the samples are interleaved.
   * @param {Object} [repair] Recovery details for an interrupted final segment.
   * @param {boolean} daqmx Whether raw samples are interleaved by acquisition buffer.
   * @returns {number} Boundary after the final complete chunk.
   */
  _tdmsBlocks(view, list, start, end, little, interleaved, repair, daqmx) {
    if(start === end) return end;
    const channels = Array.from(list).filter(([, layout]) => layout?.samples);
    const buffers = daqmx ? this._tdmsDaqmxBuffers(channels) : undefined;
    const chunk_bytes = daqmx ? buffers.reduce((total, buffer) => total + buffer.bytes, 0) :
      channels.reduce((total, [, layout]) => total + layout.bytes, 0);
    const chunks = Math.floor((end - start) / chunk_bytes);
    const boundary = start + chunks * chunk_bytes;
    if(!Number.isSafeInteger(chunks) || !repair && boundary !== end) {
      throw new RangeError(/* lang-fixed */ '@tdms: Incomplete raw data chunk');
    }
    if(daqmx) {
      if(chunks) {
        for(const [channel, { samples, scalers }] of channels) {
          this._tdmsDaqmxBlock(channel, buffers, { start, little, chunks, chunk_bytes, samples }, scalers);
        }
      }
      if(boundary < end) this._tdmsDaqmxPartial(channels, buffers, boundary, end, repair);
      return boundary;
    }
    const stride = interleaved ? channels.reduce((total, [, layout]) => total + layout.width, 0) : 0;
    if(interleaved && channels.some(([, layout]) => !layout.width || layout.samples !== channels[0][1].samples)) {
      throw new Error(/* lang-fixed */ '@tdms: Unsupported interleaved channel layout');
    }
    let channel_offset = 0;
    const recovered = [];
    for(const [channel, layout] of channels) {
      const step = stride || layout.width;
      if(chunks) {
        channel.blocks.push({ start: start + channel_offset, little, chunks, chunk_bytes, ...layout, stride: step });
        channel.count += chunks * layout.samples;
      }
      if(boundary < end) {
        const partial = this._tdmsPartialBlock(view, boundary + channel_offset, end, layout, step, little);
        if(partial) {
          channel.blocks.push(partial);
          channel.count += partial.samples;
          recovered.push({ path: channel.path, type: channel.type, properties: {}, recovered: partial });
        }
      }
      channel_offset += interleaved ? layout.width : layout.bytes;
    }
    if(recovered.length) repair.channels = recovered;
    return boundary;
  }

  /**
   * Records DAQmx samples with their original buffer offsets and strides.
   * @param {Object} channel Target DAQmx channel.
   * @param {Object[]} buffers Recorded raw buffers.
   * @param {number} block Block index.
   * @param {Object[]} scalers DAQmx scaler descriptors.
   * @returns {void}
   */
  _tdmsDaqmxBlock(channel, buffers, block, scalers) {
    block.scalers = scalers.map(scaler => ({ ...scaler, start: buffers[scaler.buffer].start + scaler.byte,
      stride: buffers[scaler.buffer].width }));
    channel.blocks.push(block);
    channel.count += block.chunks * block.samples;
  }

  /**
   * Finds recoverable DAQmx samples and the source byte ranges needed to preserve them.
   * @param {Object[]} channels Channels in the DAQmx segment.
   * @param {Object[]} buffers Raw acquisition buffers.
   * @param {number} start Start byte offset of the available block.
   * @param {number} end End byte offset of the available block.
   * @param {Object} repair Recovery state to update with the usable samples.
   * @returns {void}
   */
  _tdmsDaqmxPartial(channels, buffers, start, end, repair) {
    const available = buffers.map(buffer => Math.max(0, Math.min(buffer.bytes, end - start - buffer.start)));
    const recovered = [];
    const rows = buffers.map(() => 0);
    for(const [channel, layout] of channels) {
      let samples = layout.samples;
      for(const { buffer, byte, type } of layout.scalers) {
        const width = tdms_types.get(type)[1];
        samples = Math.min(samples, 1 + Math.floor((available[buffer] - byte - width) / buffers[buffer].width));
      }
      if(samples <= 0) continue;
      this._tdmsDaqmxBlock(channel, buffers, { start, little: repair.little, chunks: 1, chunk_bytes: 0, samples }, layout.scalers);
      for(const { buffer } of layout.scalers) rows[buffer] = Math.max(rows[buffer], samples);
      recovered.push({ path: channel.path, type: channel.type, samples, properties: {}, daqmx: layout });
    }
    if(recovered.length) repair.daqmx = { channels: recovered, buffers: buffers.map((buffer, index) => {
      const size = rows[index] * buffer.width;
      return { start: start + buffer.start, available: Math.min(size, available[index]), size };
    }) };
  }

  /**
   * Finds samples whose complete raw representation is present at the end of an interrupted file.
   * @param {DataView} view File data view.
   * @param {number} start Channel position in the partial chunk.
   * @param {number} end Physical end of the file.
   * @param {Object} layout Channel layout in a complete chunk.
   * @param {number} stride Distance between samples for fixed-width channels.
   * @param {boolean} little Byte order.
   * @returns {Object|undefined} Partial block, if any samples survive.
   */
  _tdmsPartialBlock(view, start, end, layout, stride, little) {
    if(start >= end) return;
    const block = { start, little, chunks: 1, chunk_bytes: 0, stride, width: layout.width };
    if(layout.width) {
      const samples = Math.min(layout.samples, 1 + Math.floor((end - start - layout.width) / stride));
      if(samples > 0) return { ...block, samples };
    } else {
      const text = start + layout.samples * 4;
      const text_bytes = Math.min(end, start + layout.bytes) - text;
      let samples = 0, last = 0;
      while(samples < layout.samples && text_bytes >= 0) {
        const next = view.getUint32(start + samples * 4, little);
        if(next < last || next > text_bytes) break;
        samples++;
        last = next;
      }
      if(samples) return { ...block, samples, text, bytes: text - start + last };
    }
  }

  /**
   * Copies recovered samples without changing the precision of their on-disk representation.
   * @param {Uint8Array} source Original file bytes.
   * @param {Object} block Recovered channel block.
   * @returns {Uint8Array[]} Contiguous byte buffers for the channel.
   */
  _tdmsRecoveredBytes(source, block) {
    const { start, samples, width, stride, text, bytes } = block;
    if(text !== undefined) return [source.subarray(start, start + samples * 4), source.subarray(text, start + bytes)];
    if(stride === width) return [source.subarray(start, start + samples * width)];
    const data = new Uint8Array(samples * width);
    for(let index = 0; index < samples; index++) {
      const offset = start + index * stride;
      data.set(source.subarray(offset, offset + width), index * width);
    }
    return [data];
  }

  /**
   * Computes the byte ranges of the interleaved acquisition buffers in a raw chunk.
   * @param {Array} channels Active channels and layouts.
   * @returns {Object[]} Buffer offsets and widths.
   */
  _tdmsDaqmxBuffers(channels) {
    const widths = channels[0]?.[1].widths ?? [];
    const samples = widths.map(() => 0);
    for(const [, layout] of channels) {
      if(!layout.widths || layout.widths.length !== widths.length || widths.some((width, index) => width !== layout.widths[index])) {
        throw new RangeError(/* lang-fixed */ '@tdms: Inconsistent DAQmx buffer widths');
      }
      for(const { buffer } of layout.scalers) samples[buffer] = Math.max(samples[buffer], layout.samples);
    }
    let offset = 0;
    return widths.map((width, index) => {
      const bytes = width * samples[index];
      const start = offset;
      offset += bytes;
      if(!Number.isSafeInteger(offset)) throw new RangeError(/* lang-fixed */ '@tdms: Invalid DAQmx raw size');
      return { start, width, bytes };
    });
  }

  /**
   * Decodes the indexed raw samples for one channel.
   * @param {DataView} view File data.
   * @param {Object} channel Indexed channel.
   * @returns {Array} Data in sample order.
   */
  _tdmsValues(view, channel) {
    const values = [];
    const type = channel.type;
    const decoder = type === 0x20 ? new TextDecoder('utf-8', { fatal: true }) : undefined;
    for(const block of channel.blocks) {
      for(let chunk = 0; chunk < block.chunks; chunk++) {
        const start = block.start + chunk * block.chunk_bytes;
        let previous = 0;
        for(let sample = 0; sample < block.samples; sample++) {
          if(block.scalers) {
            const entries = block.scalers.map(scaler => {
              const value = this._tdmsValue(view, start + scaler.start + sample * scaler.stride, scaler.type, block.little);
              // NI decodes format-changing samples from their type and byte offset.
              if(scaler.bit === undefined) return [scaler.id, value];
              const low_byte = typeof value === 'bigint' ? Number(value & 255n) : value;
              const bit = (low_byte >>> scaler.bit) & 1;
              // The NI reader treats the digital-line bitmap as a polarity flag.
              return [scaler.id, scaler.bitmap === 0 ? bit : 1 - bit];
            });
            values.push(type === tdms_daqmx_raw ? Object.fromEntries(entries) : entries[0][1]);
          } else if(decoder) {
            const end = view.getUint32(start + sample * 4, block.little);
            const text = block.text ?? start + block.samples * 4;
            if(end < previous || text + end > start + block.bytes) throw new RangeError(/* lang-fixed */ '@tdms: Invalid string offset');
            values.push(decoder.decode(new Uint8Array(view.buffer, view.byteOffset + text + previous, end - previous)));
            previous = end;
          } else values.push(this._tdmsValue(view, start + sample * block.stride, type, block.little));
        }
      }
    }
    return values;
  }

  /**
   * Reads one fixed-width property or channel sample.
   * @param {DataView} view File data.
   * @param {number} offset Value offset.
   * @param {number} type TDMS type ID.
   * @param {boolean} little Byte order.
   * @returns {*} Workspace value.
   */
  _tdmsValue(view, offset, type, little) {
    if(type === 0x44) {
      const seconds = view.getBigInt64(offset + (little ? 8 : 0), little);
      const fractions = view.getBigUint64(offset + (little ? 0 : 8), little);
      return new Date(Number(seconds * 1000n - tdms_epoch + ((fractions * 1000n + (1n << 63n)) >> 64n)));
    }
    if(type === 11 || type === 27) return this._tdmsReadExtended(view, offset, little);
    const [, width, reader] = tdms_types.get(type);
    const value = view['get' + reader](offset, little);
    if(type === 0x21) return Boolean(value);
    if(type === 0x8000c || type === 0x10000d) return this.jsl.inter.env.math.complex(value,
      view['get' + reader](offset + width / 2, little));
    return value;
  }

  /**
   * Creates the decimal arithmetic used for IEEE binary128 conversion.
   * @returns {Function} Decimal constructor configured for binary128 arithmetic.
   */
  _tdmsExtended() {
    if(!this._tdms_extended) {
      const Decimal = this.jsl.inter.env.math.BigNumber.clone({ precision: 64, rounding: 6 });
      const two = new Decimal(2);
      this._tdms_extended = { Decimal, two, min_normal: two.pow(-16382), max_exclusive: two.pow(16384),
        underflow: two.pow(-16496) };
    }
    return this._tdms_extended;
  }

  /**
   * Reads LabVIEW's platform-independent IEEE 754 binary128 extended value.
   * @param {DataView} view View containing the encoded value.
   * @param {number} offset Starting byte offset.
   * @param {boolean} little Whether to read little-endian values.
   * @returns {Object} Decimal value retaining binary128 precision.
   */
  _tdmsReadExtended(view, offset, little) {
    const { Decimal, two } = this._tdmsExtended();
    const high = view.getBigUint64(offset + (little ? 8 : 0), little);
    const low = view.getBigUint64(offset + (little ? 0 : 8), little);
    const sign = high >> 63n ? '-' : '';
    const exponent = Number((high >> 48n) & 0x7fffn);
    const fraction = ((high & 0xffffffffffffn) << 64n) | low;
    if(exponent === 0x7fff) return new Decimal(fraction ? 'NaN' : sign + 'Infinity');
    if(!exponent && !fraction) return new Decimal(sign + '0');
    const significand = fraction + (exponent ? tdms_extended_bit : 0n);
    return new Decimal(sign + significand.toString()).times(two.pow(Math.max(exponent, 1) - 16383 - 112));
  }

  /**
   * Writes an IEEE 754 binary128 extended value with round-to-nearest-even.
   * @param {DataView} view Destination view.
   * @param {number} offset Starting byte offset.
   * @param {number|bigint|string|Object} value Value convertible to an exact decimal.
   * @param {boolean} little Whether to write in little-endian byte order.
   * @returns {void}
   */
  _tdmsWriteExtended(view, offset, value, little) {
    const { Decimal, min_normal, max_exclusive, underflow } = this._tdmsExtended();
    // Widen Number from its binary representation so no precision is lost through a decimal string.
    const finite_number = typeof value === 'number' && Number.isFinite(value);
    const input = new Decimal(finite_number ? (value < 0 || Object.is(value, -0) ? '-0b' : '0b') + Math.abs(value).toString(2) :
      typeof value === 'bigint' ? value.toString() : value);
    const magnitude = input.abs();
    let exponent = 0n, fraction = 0n;
    if(input.isNaN()) {
      exponent = 0x7fffn;
      fraction = tdms_extended_bit >> 1n;
    } else if(!input.isFinite() || magnitude.gte(max_exclusive)) {
      exponent = 0x7fffn;
    } else if(magnitude.gte(underflow)) {
      if(magnitude.lt(min_normal)) {
        // Round the exact decimal ratio in units of the smallest binary128 subnormal.
        const [mantissa, power] = magnitude.toExponential().split('e');
        const [whole, decimal = ''] = mantissa.split('.');
        const numerator = BigInt(whole + decimal) << 16494n;
        const denominator = 10n ** BigInt(decimal.length - Number(power));
        fraction = numerator / denominator;
        const remainder = (numerator % denominator) * 2n;
        if(remainder > denominator || remainder === denominator && (fraction & 1n)) fraction++;
        if(fraction === tdms_extended_bit) {
          exponent = 1n;
          fraction = 0n;
        }
      } else {
        const [, bits = '', power] = /^0b1(?:\.([01]+))?p([+-]?\d+)$/.exec(magnitude.toBinary(113, Decimal.ROUND_HALF_EVEN));
        exponent = BigInt(power) + 16383n;
        if(exponent < 0x7fffn) fraction = BigInt('0b' + bits.padEnd(112, '0'));
      }
    }
    const high = (input.isNeg() ? 1n << 63n : 0n) | (exponent << 48n) | (fraction >> 64n);
    view.setBigUint64(offset + (little ? 8 : 0), high, little);
    view.setBigUint64(offset + (little ? 0 : 8), fraction & 0xffffffffffffffffn, little);
  }

  /**
   * Normalizes an optional TDMS name filter.
   * @param {string|string[]} selection Selected names.
   * @param {string[]} defaults Default names.
   * @returns {string[]} Selected names in user order.
   */
  _tdmsNames(selection, defaults) {
    if(selection === undefined) return defaults;
    const names = typeof selection === 'string' ? [selection] : selection;
    if(!Array.isArray(names) || names.some(name => typeof name !== 'string' || !name || name.includes('\0')) ||
        new Set(names).size !== names.length) throw new RangeError(this.jsl.inter.lang.string(178));
    return names;
  }

  /**
   * Builds row times from matching waveform timing properties on the selected channels.
   * @param {Object[]} channels Indexed channels.
   * @param {number} length Number of samples.
   * @returns {number[]|Date[]} Relative milliseconds or absolute times.
   */
  _tdmsWaveformTimes(channels, length) {
    const timing = channels.map(channel => channel.properties);
    const first = timing[0];
    const step = first?.get('wf_increment');
    const offset = first?.get('wf_start_offset') ?? 0;
    const start = first?.get('wf_start_time');
    if(!Number.isFinite(step) || step <= 0 || !Number.isFinite(offset) || start !== undefined && !Number.isFinite(Number(start)) ||
        timing.some(props => props.get('wf_increment') !== step || (props.get('wf_start_offset') ?? 0) !== offset ||
          Number(props.get('wf_start_time') ?? 0) !== Number(start ?? 0))) {
      throw new Error(/* lang-fixed */ '@tdmsread: Select channels with a common waveform time base');
    }
    return Array.from({ length }, (_, index) => {
      const elapsed = (offset + index * step) * 1000;
      return start === undefined ? elapsed : new Date(Number(start) + elapsed);
    });
  }

  /**
   * Applies stored NI calibration scales in dependency order.
   * @param {Array} values Raw samples.
   * @param {Map[]} scopes Channel, group and file properties.
   * @param {boolean} daqmx Whether the stored samples contain DAQmx scaler values.
   * @returns {Array} Scaled samples or the original unscaled array when no scale is present.
   */
  _tdmsScale(values, scopes, daqmx) {
    const type_key = /^NI_Scale\[(\d+)\]_Scale_Type$/;
    const properties = scopes.find(props => props.get('NI_Scaling_Status') !== 'scaled' &&
      (Number(props.get('NI_Number_Of_Scales')) > 0 || [...props.keys()].some(key => type_key.test(key))));
    const unscale = row => {
      const entries = Object.values(row);
      return entries.length === 1 ? entries[0] : row;
    };
    if(!properties) return daqmx ? values.map(unscale) : values;
    const indices = Array.from(properties.keys(), key => type_key.exec(key)?.[1])
      .filter(index => index !== undefined).map(Number);
    const count = Number(properties.get('NI_Number_Of_Scales') ?? indices.reduce((max, index) => Math.max(max, index + 1), 0));
    const invalid = () => new Error(/* lang-fixed */ '@tdmsread: Invalid NI scaling chain');
    if(!Number.isSafeInteger(count) || count < 1 || count > tdms_raw_input) throw invalid();
    const nodes = new Map(), active = new Set(), consumers = new Map(), order = [];
    const final = count - 1, stack = [{ id: final }];
    while(stack.length) {
      const frame = stack.pop(), { id } = frame;
      if(frame.exit) {
        active.delete(id);
        order.push(id);
        continue;
      }
      if(active.has(id) || id !== tdms_raw_input && (!Number.isSafeInteger(id) || id < 0 || id >= count)) throw invalid();
      if(nodes.has(id)) continue;
      const node = id === tdms_raw_input ? { inputs: [], scale: () => daqmx ? values.map(unscale) : values } :
        this._tdmsScaleNode(values, properties, id, daqmx);
      nodes.set(id, node);
      active.add(id);
      stack.push({ id, exit: true });
      for(const input of node.inputs) {
        consumers.set(input, (consumers.get(input) ?? 0) + 1);
        stack.push({ id: input });
      }
    }
    const results = new Map();
    for(const id of order) {
      const { inputs, scale } = nodes.get(id);
      results.set(id, scale(...inputs.map(input => results.get(input))));
      for(const input of inputs) {
        const remaining = consumers.get(input) - 1;
        if(!remaining) results.delete(input);
        consumers.set(input, remaining);
      }
    }
    return results.get(final);
  }

  /**
   * Resolves the input sources and conversion for one stored NI scale.
   * @param {Object[]} values Available raw sample series.
   * @param {Object} properties Stored NI scale properties.
   * @param {number} id Scale index to resolve.
   * @param {boolean} daqmx Whether the channel uses DAQmx raw scaler inputs.
   * @returns {Object} Input indices and scale evaluation function.
   */
  _tdmsScaleNode(values, properties, id, daqmx) {
    const prefix = 'NI_Scale[' + id + ']_';
    const type = properties.get(prefix + 'Scale_Type');
    const get = key => properties.get(prefix + type + '_' + key);
    const source = value => Number(value) === -1 ? tdms_raw_input : Number(value);
    const numeric = data => {
      if(data.some(value => typeof value !== 'number' && typeof value !== 'bigint' && !this.jsl.inter.env.math.isBigNumber(value))) {
        throw new Error(/* lang-fixed */ '@tdmsread: NI scaling requires numeric samples; use Raw to read the stored samples');
      }
      return data;
    };
    if(type === undefined && daqmx) {
      return { inputs: [], scale: () => {
        if(values.some(row => !Object.hasOwn(row, id))) throw new Error(/* lang-fixed */ '@tdmsread: Missing DAQmx scaler ' + id);
        return values.map(row => row[id]);
      } };
    }
    if(type === 'Add' || type === 'Subtract') {
      const add = type === 'Add';
      const inputs = ['Left', 'Right'].map(side => source(get(side + '_Operand_Input_Source')));
      return { inputs, scale: (left, right) => {
        numeric(right);
        // NI's TDMS Excel reader subtracts the stored left input from the right input.
        return numeric(left).map((value, index) => {
          const other = right[index];
          if(typeof value === 'bigint' && typeof other === 'bigint') return add ? value + other : other - value;
          return add ? Number(value) + Number(other) : Number(other) - Number(value);
        });
      } };
    }
    const inputs = [source(get('Input_Source') ?? tdms_raw_input)];
    if(type === 'AdvancedAPI') return { inputs, scale: data => data };
    let convert;
    if(type === 'Linear') {
      const slope = get('Slope'), intercept = get('Y_Intercept');
      if(!Number.isFinite(slope) || !Number.isFinite(intercept)) throw new Error(/* lang-fixed */ '@tdmsread: Invalid linear scale');
      convert = data => data.map(value => value * slope + intercept);
    } else if(type === 'Polynomial') {
      const size = Number(get('Coefficients_Size') ?? 4);
      if(!Number.isInteger(size) || size < 0 || size > properties.size) throw new Error(/* lang-fixed */ '@tdmsread: Invalid polynomial scale');
      const coefficients = Array.from({ length: size }, (_, index) => get('Coefficients[' + index + ']')).reverse();
      if(!coefficients.every(Number.isFinite)) throw new Error(/* lang-fixed */ '@tdmsread: Invalid polynomial coefficients');
      convert = data => coefficients.length ? this.jsl.inter.math.polyval(coefficients, data) : data.map(() => 0);
    } else if(type === 'Table') {
      convert = this._tdmsTableScale(get, properties.size);
    } else if(type === 'Reciprocal') {
      convert = data => data.map(value => value === 0 ? 0 : 1 / value);
    } else if(type === 'RTD' || type === 'Thermistor') {
      convert = this._tdmsResistanceScale(type, get);
    } else if(type === 'Strain') {
      convert = this._tdmsStrainScale(get);
    } else if(type === 'Thermocouple') {
      convert = this._tdmsThermocoupleScale(get);
    } else throw new Error(/* lang-fixed */ '@tdmsread: Unsupported scale ' + type + '; use Raw to read the stored samples');
    return { inputs, scale: data => convert(numeric(data).map(Number)) };
  }

  /**
   * Creates an NI thermocouple conversion between Celsius and microvolts.
   * @param {Function} get Reads a property of the current scale.
   * @returns {Function} Array conversion within the published ITS-90 ranges.
   */
  _tdmsThermocoupleScale(get) {
    const model = tdms_thermocouples.get(Number(get('Thermocouple_Type') ?? 10072));
    const direction = Number(get('Scaling_Direction') ?? 0);
    if(!model || ![0, 1].includes(direction)) throw new RangeError(/* lang-fixed */ '@tdmsread: Invalid NI thermocouple scale');
    const ranges = direction ? model.forward : model.inverse;
    return data => {
      const input = direction ? data : data.map(value => value / 1000);
      const output = Array(input.length).fill(NaN);
      // In overlapping inverse ranges, the higher interval has the smaller stated error.
      for(const [low, high, coefficients, exponential] of ranges) {
        const indices = [], values = [];
        for(let index = 0; index < input.length; index++) {
          const value = input[index];
          if(value >= low && value <= high) {
            indices.push(index);
            values.push(value);
          }
        }
        const converted = this.jsl.inter.math.polyval(coefficients, values);
        for(let index = 0; index < values.length; index++) {
          let value = converted[index];
          if(exponential) {
            const [a, b, center] = exponential;
            value += a * Math.exp(b * (values[index] - center) ** 2);
          }
          output[indices[index]] = direction ? value * 1000 : value;
        }
      }
      return output;
    };
  }

  /**
   * Creates a scale from monotone NI calibration breakpoints.
   * @param {Function} get Reads a property of the current scale.
   * @param {number} property_count Bounds the number of stored breakpoints.
   * @returns {Function} Array conversion with endpoint clipping.
   */
  _tdmsTableScale(get, property_count) {
    const size = Number(get('Pre_Scaled_Values_Size'));
    const invalid = () => new RangeError(/* lang-fixed */ '@tdmsread: Invalid NI table scale');
    if(!Number.isInteger(size) || size < 1 || size > property_count || size !== Number(get('Scaled_Values_Size'))) throw invalid();
    const read = name => Array.from({ length: size }, (_, index) => Number(get(name + '[' + index + ']')));
    // TDMS stores the input breakpoints under Scaled_Values.
    const x = read('Scaled_Values'), y = read('Pre_Scaled_Values');
    if(!x.every(Number.isFinite) || !y.every(Number.isFinite)) throw invalid();
    if(x[0] > x.at(-1)) {
      x.reverse();
      y.reverse();
    }
    if(x.some((value, index) => index > 0 && value <= x[index - 1])) throw invalid();
    return data => this.jsl.inter.math.interp(x, y, data.map(value => Math.max(x[0], Math.min(x.at(-1), value))));
  }

  /**
   * Creates a temperature conversion for an NI RTD or thermistor scale.
   * @param {string} type NI scale type.
   * @param {Function} get Reads a property of the current scale.
   * @returns {Function} Array conversion from measured voltage to temperature.
   */
  _tdmsResistanceScale(type, get) {
    const rtd = type === 'RTD';
    const current_excitation = 10134, voltage_excitation = 10322;
    const excitation_type = rtd ? current_excitation : Number(get('Excitation_Type'));
    const excitation = Number(get(rtd ? 'Current_Excitation' : 'Excitation_Value'));
    const reference = Number(get(rtd ? 'R0_Nominal_Resistance' : 'R1_Reference_Resistance'));
    const lead = Number(get('Lead_Wire_Resistance')), wires = Number(get('Resistance_Configuration'));
    const a = Number(get('A')), b = Number(get('B')), c = Number(get('C'));
    const offset = rtd ? 0 : Number(get('Temperature_Offset'));
    if(![excitation, lead, a, b, c, offset].every(Number.isFinite) || excitation <= 0 || lead < 0 ||
        ![2, 3, 4].includes(wires) || ![current_excitation, voltage_excitation].includes(excitation_type) ||
        (rtd || excitation_type === voltage_excitation) && !(Number.isFinite(reference) && reference > 0) || rtd && a <= 0) {
      throw new RangeError(/* lang-fixed */ '@tdmsread: Invalid NI ' + type + ' scale');
    }
    const lead_correction = wires === 3 ? lead : wires === 2 && excitation_type === current_excitation ? 2 * lead : 0;
    const resistance = excitation_type === current_excitation ? voltage => voltage / excitation - lead_correction :
      voltage => reference * voltage / (excitation - voltage) - lead_correction;
    if(!rtd) {
      return data => {
        const log_resistance = data.map(voltage => Math.log(resistance(voltage)));
        const denominators = this.jsl.inter.math.polyval([c, 0, b, a], log_resistance);
        return denominators.map(value => 1 / value - offset);
      };
    }
    return data => data.map(voltage => {
      const ratio = resistance(voltage) / reference;
      if(!Number.isFinite(ratio)) return NaN;
      if(ratio >= 1 || c === 0) return 2 * (ratio - 1) / (a + Math.sqrt(a * a + 4 * b * (ratio - 1)));
      // Below zero the Callendar–Van Dusen equation includes a fourth-degree term.
      const roots = this.jsl.inter.math.roots([c, -100 * c, b, a, 1 - ratio]);
      const negative = roots.filter(root => typeof root === 'number' ? root < 0 :
        root.re < 0 && Math.abs(root.im) <= 1e-9 * Math.max(1, Math.abs(root.re)));
      if(negative.length !== 1) throw new RangeError(/* lang-fixed */ '@tdmsread: RTD scale requires one negative real root');
      return typeof negative[0] === 'number' ? negative[0] : negative[0].re;
    });
  }

  /**
   * Creates a strain conversion for the seven NI Wheatstone bridge configurations.
   * @param {Function} get Reads a property of the current scale.
   * @returns {Function} Array conversion from bridge voltage to strain.
   */
  _tdmsStrainScale(get) {
    const configuration = Number(get('Configuration'));
    const offset = Number(get('Initial_Bridge_Voltage')), excitation = Number(get('Voltage_Excitation'));
    const gage_factor = Number(get('Gage_Factor')), gain = Number(get('Bridge_Shunt_Calibration_Gain_Adjustment'));
    const gage = Number(get('Gage_Resistance')), lead = Number(get('Lead_Wire_Resistance'));
    const poisson = Number(get('Poisson_Ratio'));
    const uses_lead = [10188, 10189, 10271, 10272].includes(configuration);
    const uses_poisson = [10184, 10185, 10188].includes(configuration);
    const invalid = () => new RangeError(/* lang-fixed */ '@tdmsread: Invalid NI strain scale');
    if(![offset, excitation, gage_factor, gain].every(Number.isFinite) || excitation === 0 || gage_factor === 0 ||
        uses_lead && !(Number.isFinite(gage) && gage > 0 && Number.isFinite(lead) && lead >= 0) ||
        uses_poisson && !(Number.isFinite(poisson) && poisson > -1)) throw invalid();
    const lead_factor = uses_lead ? 1 + lead / gage : 1;
    const factor = -gain * lead_factor / gage_factor;
    let numerator, intercept, slope;
    switch(configuration) {
      case 10183: [numerator, intercept, slope] = [1, 1, 0]; break;
      case 10184: [numerator, intercept, slope] = [2, 1 + poisson, 0]; break;
      case 10185: [numerator, intercept, slope] = [2, 1 + poisson, 1 - poisson]; break;
      case 10188: [numerator, intercept, slope] = [4, 1 + poisson, 2 * (1 - poisson)]; break;
      case 10189: [numerator, intercept, slope] = [2, 1, 0]; break;
      case 10271:
      case 10272: [numerator, intercept, slope] = [4, 1, 2]; break;
      default: throw invalid();
    }
    return data => data.map(voltage => {
      const ratio = (voltage - offset) / excitation;
      return factor * numerator * ratio / (slope ? intercept + slope * ratio : intercept);
    });
  }

  /**
   * Inspects a Parquet file's schema and row groups without decoding its rows.
   * @param {string} path Workspace file path.
   * @returns {Promise<Object>} Schema, file attributes, and row group information.
   */
  async parquetinfo(path) {
    const { wasm, arrow, filename, source, close } = await this._parquetSource(path);
    let metadata;
    try {
      const schema = arrow.tableFromIPC(source.schema().intoIPCStream()).schema;
      metadata = source.metadata();
      const file = metadata.fileMetadata();
      try {
        const row_groups = Array.from({ length: metadata.numRowGroups() }, (_, index) => {
          const group = metadata.rowGroup(index);
          try {
            const columns = Array.from({ length: group.numColumns() }, (_, i) => {
              const column = group.column(i);
              try {
                return { Path: column.columnPath(), Compression: wasm.Compression[column.compression()].toLowerCase(),
                  NumValues: column.numValues(), CompressedSize: column.compressedSize(), UncompressedSize: column.uncompressedSize() };
              } finally {
                column.free();
              }
            });
            return { Index: index + 1, NumRows: group.numRows(), CompressedSize: group.compressedSize(),
              UncompressedSize: group.totalByteSize(), Columns: columns };
          } finally {
            group.free();
          }
        });
        return { Filename: filename, Version: file.version(), CreatedBy: file.createdBy(), NumRows: file.numRows(),
          NumRowGroups: row_groups.length, RowGroups: row_groups, VariableNames: schema.fields.map(field => field.name),
          Schema: schema.fields.map(field => ({ Name: field.name, Type: String(field.type), Nullable: field.nullable,
            Metadata: Object.fromEntries(field.metadata) })), Metadata: Object.fromEntries(file.keyValueMetadata()) };
      } finally {
        file.free();
      }
    } finally {
      metadata?.free();
      await close();
    }
  }

  /**
   * Reads a Parquet file or a projection of its columns and row groups.
   * @param {string} path Workspace file path.
   * @param {Object} [options] SelectedVariableNames and one-based RowGroups.
   * @returns {Promise<PRDC_JSLAB_TABLE>} Workspace table.
   */
  async parquetread(path, options = {}) {
    const selection = this._parquetReadOptions(options);
    const { arrow, source, signal, close } = await this._parquetSource(path);
    try {
      if(selection.rowGroups) this._parquetCheckGroups(source.metadata(), selection.rowGroups);
      const ipc = (await source.read(selection)).intoIPCStream();
      signal?.throwIfAborted();
      return this._parquetTable(arrow, arrow.tableFromIPC(ipc), selection.columns);
    } finally {
      await close();
    }
  }

  /**
   * Writes a JSLAB table in Parquet format.
   * @param {string} path Workspace file path.
   * @param {PRDC_JSLAB_TABLE} table Data to write.
   * @param {Object} [options] VariableCompression, scalar RowGroupHeights, Version, and optional VariableTypes by name.
   * @returns {Promise<boolean>} Whether the file was written.
   */
  async parquetwrite(path, table, options = {}) {
    const { env, execution, lang } = this.jsl.inter;
    const { VariableCompression = 'snappy', RowGroupHeights, Version = '2.0', VariableTypes = {} } = options;
    const names = table?.VariableNames;
    if(!names?.length || typeof table.getVariable !== 'function' || !['1.0', '2.0'].includes(Version) ||
        RowGroupHeights !== undefined && (!Number.isSafeInteger(RowGroupHeights) || RowGroupHeights < 1) ||
        Object.keys(VariableTypes).some(name => !names.includes(name))) throw new RangeError(lang.string(178));
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    const { wasm, arrow } = await env.getParquetCodecs();
    const compression = Array.isArray(VariableCompression) ? VariableCompression : names.map(() => VariableCompression);
    const codecs = compression.map(value => typeof value === 'string' && wasm.Compression[value.toUpperCase()]);
    if(codecs.length !== names.length || codecs.some(value => !Number.isInteger(value) || value === wasm.Compression.LZO)) {
      throw new RangeError(lang.string(178));
    }
    const vectors = Object.fromEntries(names.map(name => [name, this._parquetVector(arrow, table.getVariable(name),
      Object.hasOwn(VariableTypes, name) ? VariableTypes[name] : undefined, name)]));
    const schema = new arrow.Schema(names.map(name => new arrow.Field(name, vectors[name].type, true)));
    const ipc = arrow.tableToIPC(new arrow.Table(schema, vectors), 'stream');
    let builder = new wasm.WriterPropertiesBuilder().setWriterVersion(Version === '1.0' ? wasm.WriterVersion.V1 : wasm.WriterVersion.V2);
    if(Array.isArray(VariableCompression)) names.forEach((name, index) => {
      builder = builder.setColumnCompression(name, codecs[index]);
    });
    else builder = builder.setCompression(codecs[0]);
    if(RowGroupHeights !== undefined) builder = builder.setMaxRowGroupSize(RowGroupHeights);
    const properties = builder.build();
    let input;
    try {
      input = wasm.Table.fromIPCStream(ipc);
    } catch(error) {
      properties.free();
      throw error;
    }
    const bytes = wasm.writeParquet(input, properties);
    signal?.throwIfAborted();
    const filename = this._sciencePath(path);
    const saved = typeof env.writeScientificFile === 'function' ?
      await env.writeScientificFile(filename, bytes, undefined, 'create') : env.writeFileSync(filename, bytes);
    if(saved === false) throw new Error(/* lang-fixed */ '@parquetwrite: Could not save the file');
    return true;
  }

  /**
   * Creates a datastore that decodes selected Parquet columns in record batches.
   * @param {string|string[]} location Files, directories or patterns.
   * @param {Object} [options] ReadSize, SelectedVariableNames, RowGroups and IncludeSubfolders.
   * @returns {Object} Table datastore.
   */
  parquetDatastore(location, options = {}) {
    const read_size = options.ReadSize ?? 20000;
    if(!Number.isInteger(read_size) || read_size < 1 || read_size > 0xffffffff) throw new RangeError(this.jsl.inter.lang.string(178));
    const selection = { ...this._parquetReadOptions(options), batchSize: read_size };
    const files = this._datastoreFiles(location, { FileExtensions: ['.parquet', '.parq'], ...options });
    return this._createDatastore(files, paths => this._readParquetDatastore(paths, selection), chunks => this._mergeDatastoreTables(chunks));
  }

  /**
   * Opens one random-access Parquet reader with the shared libraries.
   * @param {string} path Workspace file path.
   * @returns {Promise<Object>} Libraries, absolute path, and codec reader.
   */
  async _parquetSource(path) {
    const { env, execution } = this.jsl.inter;
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    const filename = this._sciencePath(path);
    const codecs = await env.getParquetCodecs();
    const blob = await env.openScientificFileBlob(filename);
    let source;
    const close = async () => {
      try {
        source?.free();
      } finally {
        await blob.close?.();
      }
    };
    try {
      signal?.throwIfAborted();
      source = await codecs.wasm.ParquetFile.fromFile(blob);
      signal?.throwIfAborted();
      return { ...codecs, filename, signal, source, close };
    } catch(error) {
      await close();
      throw error;
    }
  }

  /**
   * Converts workspace projection options to the Parquet reader's zero-based options.
   * @param {Object} options Workspace read options.
   * @returns {Object} Codec read options.
   */
  _parquetReadOptions({ SelectedVariableNames, RowGroups } = {}) {
    const selection = {};
    if(SelectedVariableNames !== undefined) {
      const names = typeof SelectedVariableNames === 'string' ? [SelectedVariableNames] : SelectedVariableNames;
      if(!Array.isArray(names) || !names.length || new Set(names).size !== names.length ||
          names.some(name => typeof name !== 'string' || !name.length)) throw new RangeError(this.jsl.inter.lang.string(178));
      selection.columns = names.slice();
    }
    if(RowGroups !== undefined) {
      const groups = typeof RowGroups === 'number' ? [RowGroups] : RowGroups;
      if(!this.jsl.inter.array._isNDSequence(groups) || !groups.length || new Set(groups).size !== groups.length ||
          Array.from(groups).some(group => !Number.isSafeInteger(group) || group < 1 || group > 0xffffffff)) {
        throw new RangeError(this.jsl.inter.lang.string(178));
      }
      selection.rowGroups = Array.from(groups, group => group - 1);
    }
    return selection;
  }

  /**
   * Validates row group indices and releases the temporary metadata handle.
   * @param {Object} metadata WASM metadata handle owned by this call.
   * @param {number[]} groups Zero-based indices.
   * @returns {void}
   */
  _parquetCheckGroups(metadata, groups) {
    try {
      const count = metadata.numRowGroups();
      if(groups.some(group => group >= count)) throw new RangeError(/* lang-fixed */ '@parquet: Row group index is out of range');
    } finally {
      metadata.free();
    }
  }

  /**
   * Copies Arrow columns into an independent workspace table.
   * @param {Object} arrow Apache Arrow JS.
   * @param {Object} table Decoded Arrow table.
   * @param {string[]} [selected] Requested column order.
   * @returns {PRDC_JSLAB_TABLE} Workspace table.
   */
  _parquetTable(arrow, table, selected) {
    const names = selected ?? table.schema.fields.map(field => field.name);
    const columns = Object.fromEntries(names.map(name => {
      const vector = table.getChild(name);
      if(!vector) throw new Error(/* lang-fixed */ '@parquetread: Unknown variable ' + name);
      const values = [];
      for(const chunk of vector.data) {
        const read = this._parquetColumnReader(arrow, chunk);
        for(let index = 0; index < chunk.length; index++) values.push(read(index));
      }
      return [name, values];
    }));
    return this.jsl.inter.table.table(columns, { VariableNames: names });
  }

  /**
   * Reads Arrow values without losing precision or retaining Arrow-owned buffers.
   * @param {Object} arrow Apache Arrow JS.
   * @param {Object} data Arrow array chunk.
   * @returns {Function} Reads one row by its local index.
   */
  _parquetColumnReader(arrow, data) {
    const { DataType, TimeUnit } = arrow;
    const { type } = data;
    let read;
    if(DataType.isDictionary(type) && data.dictionary) {
      const readers = data.dictionary.data.map(chunk => [chunk.length, this._parquetColumnReader(arrow, chunk)]);
      read = index => {
        let key = Number(data.values[index]);
        for(const [length, read_entry] of readers) {
          if(key < length) return read_entry(key);
          key -= length;
        }
        throw new RangeError(/* lang-fixed */ 'Invalid Parquet dictionary index');
      };
    } else if(DataType.isDecimal(type)) {
      read = index => {
        let bits = 0n;
        for(let word = data.stride - 1; word >= 0; word--) {
          bits = bits << 32n | BigInt(data.values[index * data.stride + word]);
        }
        const unscaled = BigInt.asIntN(type.bitWidth, bits);
        const sign = unscaled < 0n ? '-' : '';
        const digits = String(unscaled < 0n ? -unscaled : unscaled).padStart(type.scale + 1, '0');
        if(type.scale < 0) return sign + digits + '0'.repeat(-type.scale);
        return type.scale ? sign + digits.slice(0, -type.scale) + '.' + digits.slice(-type.scale) : sign + digits;
      };
    } else if(DataType.isTimestamp(type) && type.unit >= TimeUnit.MICROSECOND) {
      const Unit = TimeUnit[type.unit].toLowerCase();
      read = index => ({ Ticks: data.values[index], Unit, TimeZone: type.timezone ?? null });
    } else if(DataType.isStruct(type)) {
      const fields = type.children.map((field, index) => [field.name, this._parquetColumnReader(arrow, data.children[index])]);
      read = index => Object.fromEntries(fields.map(([name, get]) => [name, get(index)]));
    } else if(DataType.isList(type) || DataType.isLargeList(type) || DataType.isFixedSizeList(type) || DataType.isMap(type)) {
      const map = DataType.isMap(type);
      const entry = this._parquetColumnReader(arrow, data.children[0]);
      const [key, value] = map ? type.children[0].type.children.map(field => field.name) : [];
      read = index => {
        const start = data.valueOffsets ? Number(data.valueOffsets[index]) : index * type.listSize;
        const end = data.valueOffsets ? Number(data.valueOffsets[index + 1]) : start + type.listSize;
        return Array.from({ length: end - start }, (_, offset) => {
          const item = entry(start + offset);
          return map ? [item[key], item[value]] : item;
        });
      };
    } else {
      const vector = arrow.makeVector(data);
      const date = DataType.isTimestamp(type) || DataType.isDate(type);
      read = index => {
        const value = vector.get(index);
        return value === null ? null : date ? new Date(value) : ArrayBuffer.isView(value) ? value.slice() : value;
      };
    }
    return index => data.getValid(index) ? read(index) : null;
  }

  /**
   * Infers or applies a supported Arrow type for a workspace table column.
   * @param {Object} arrow Apache Arrow JS.
   * @param {Array} column Workspace values.
   * @param {string|Object} [requested] Explicit column type or nested type description.
   * @param {string} name Column name for error messages.
   * @returns {Object} Typed Arrow vector.
   */
  _parquetVector(arrow, column, requested, name) {
    const kind = value => Object.prototype.toString.call(value) === '[object Date]' ? 'timestamp' :
      ArrayBuffer.isView(value) && value.BYTES_PER_ELEMENT === 1 ? 'binary' : typeof value;
    const values = column.map(value => value ?? null);
    const first = values.find(value => value !== null);
    const fail = () => new TypeError(/* lang-fixed */ '@parquetwrite: Values do not match the column type for ' + name);
    if(requested && typeof requested === 'object') return this._parquetExtendedVector(arrow, values, requested, fail);
    if(requested === undefined && typeof first?.Ticks === 'bigint') {
      return this._parquetExtendedVector(arrow, values, { Type: 'timestamp', Unit: first.Unit, TimeZone: first.TimeZone }, fail);
    }
    const inferred = { number: 'double', boolean: 'logical', string: 'string', timestamp: 'timestamp', binary: 'binary',
      bigint: values.some(value => typeof value === 'bigint' && value > 0x7fffffffffffffffn) ? 'uint64' : 'int64' };
    const type = requested ?? (first === undefined ? 'null' : inferred[kind(first)]);
    const definitions = { double: arrow.Float64, single: arrow.Float32, logical: arrow.Bool, string: arrow.Utf8,
      timestamp: arrow.TimestampMillisecond, binary: arrow.Binary, int8: arrow.Int8, uint8: arrow.Uint8,
      int16: arrow.Int16, uint16: arrow.Uint16, int32: arrow.Int32, uint32: arrow.Uint32, int64: arrow.Int64,
      uint64: arrow.Uint64, null: arrow.Null };
    const Type = Object.hasOwn(definitions, type) && definitions[type];
    if(!Type) throw fail();
    const schema_type = type === 'timestamp' ? new Type('UTC') : new Type();
    const cast = value => {
      if(value === null) return value;
      if(arrow.DataType.isInt(schema_type)) {
        if(typeof value !== 'bigint' && !Number.isSafeInteger(value)) throw fail();
        const integer = BigInt(value), width = BigInt(schema_type.bitWidth);
        const limit = 1n << (width - BigInt(schema_type.isSigned));
        if(integer < (schema_type.isSigned ? -limit : 0n) || integer >= limit) throw fail();
        return width === 64n ? integer : Number(integer);
      }
      if(kind(value) !== ({ double: 'number', single: 'number', logical: 'boolean' }[type] ?? type) ||
          type === 'timestamp' && !Number.isFinite(Number(value))) throw fail();
      return type === 'binary' ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : value;
    };
    return arrow.vectorFromArray(values.map(cast), schema_type);
  }

  /**
   * Builds precise and nested Arrow columns from explicit workspace data types.
   * @param {Object} arrow Apache Arrow JS.
   * @param {Array} values Column values with missing values normalized to null.
   * @param {Object} description Column type and its parameters.
   * @param {Function} fail Creates a type error identifying the column.
   * @returns {Object} Typed Arrow vector.
   */
  _parquetExtendedVector(arrow, values, description, fail) {
    const { Type, Unit, TimeZone = null, Precision, Scale, Fields, Element, Key, Value } = description;
    const bitmap = new Uint8Array(Math.ceil(values.length / 8));
    let null_count = 0;
    values.forEach((value, index) => {
      if(value === null) null_count++;
      else bitmap[index >> 3] |= 1 << (index & 7);
    });
    const vector = (type, buffers) => arrow.makeVector(new arrow.Data(type, 0, values.length, null_count,
      [buffers.offsets, buffers.values, bitmap], buffers.children));
    if(Type === 'timestamp') {
      const Timestamp = { microsecond: arrow.TimestampMicrosecond, nanosecond: arrow.TimestampNanosecond }[Unit];
      if(typeof Timestamp !== 'function' || (TimeZone !== null && typeof TimeZone !== 'string')) throw fail();
      const ticks = BigInt64Array.from(values, value => {
        if(value === null) return 0n;
        const exact = typeof value === 'bigint' ? value : value.Unit === Unit && (value.TimeZone ?? null) === TimeZone && value.Ticks;
        if(typeof exact !== 'bigint' || BigInt.asIntN(64, exact) !== exact) throw fail();
        return exact;
      });
      return vector(new Timestamp(TimeZone ?? undefined), { values: ticks });
    }
    if(Type === 'decimal') {
      if(!Number.isInteger(Precision) || Precision < 1 || Precision > 76 || !Number.isInteger(Scale) || Scale < 0 || Scale > Precision) throw fail();
      const width = Precision <= 38 ? 128 : 256;
      const words = width / 32;
      const data = new Uint32Array(values.length * words);
      values.forEach((value, index) => {
        if(value === null) return;
        const parts = typeof value === 'string' && /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
        if(!parts || (parts[3]?.length ?? 0) > Scale) throw fail();
        const digits = (parts[2] + (parts[3] ?? '').padEnd(Scale, '0')).replace(/^0+(?=\d)/, '');
        if(digits.length > Precision) throw fail();
        let bits = BigInt.asUintN(width, BigInt(parts[1] + digits));
        for(let word = 0; word < words; word++, bits >>= 32n) data[index * words + word] = Number(bits & 0xffffffffn);
      });
      return vector(new arrow.Decimal(Scale, Precision, width), { values: data });
    }
    if(Type === 'struct') {
      if(!Fields || typeof Fields !== 'object' || Array.isArray(Fields) || !Object.keys(Fields).length ||
          values.some(value => value !== null && (Object.prototype.toString.call(value) !== '[object Object]' ||
            Object.keys(value).some(key => !Object.hasOwn(Fields, key))))) throw fail();
      const entries = Object.entries(Fields).map(([name, spec]) =>
        [name, this._parquetVector(arrow, values.map(value => value && Object.hasOwn(value, name) ? value[name] : null), spec, name)]);
      return vector(new arrow.Struct(entries.map(([name, child]) => new arrow.Field(name, child.type, true))),
        { children: entries.map(([, child]) => child.data[0]) });
    }
    if(Type !== 'list' && Type !== 'map') throw fail();
    const map = Type === 'map';
    const offsets = new Int32Array(values.length + 1);
    const entries = [];
    for(let index = 0; index < values.length; index++) {
      const row = values[index];
      if(row !== null) {
        if(!Array.isArray(row) || entries.length + row.length > 0x7fffffff) throw fail();
        for(const item of row) {
          if(map && (!Array.isArray(item) || item.length !== 2 || item[0] == null)) throw fail();
          entries.push(item);
        }
      }
      offsets[index + 1] = entries.length;
    }
    if(!map) {
      const child = this._parquetVector(arrow, entries, Element, 'element');
      return vector(new arrow.List(new arrow.Field('element', child.type, true)), { offsets, children: child.data });
    }
    const keys = this._parquetVector(arrow, entries.map(item => item[0]), Key, 'key');
    const items = this._parquetVector(arrow, entries.map(item => item[1]), Value, 'value');
    const type = new arrow.Struct([new arrow.Field('key', keys.type, false), new arrow.Field('value', items.type, true)]);
    const child = arrow.makeData({ type, length: entries.length, children: [keys.data[0], items.data[0]] });
    return vector(new arrow.Map_(new arrow.Field('entries', type, false)), { offsets, children: [child] });
  }

  /**
   * Iterates one Arrow record batch at a time from each Parquet file.
   * @param {string[]} paths Workspace file paths.
   * @param {Object} selection Validated projection and batch size.
   * @yields {Object} Table and source information.
   * @returns {AsyncGenerator<Object>} Batches with their source metadata, delivered in file order.
   */
  async *_readParquetDatastore(paths, selection) {
    for(const path of paths) {
      const { arrow, signal, source, close } = await this._parquetSource(path);
      let reader;
      try {
        if(selection.rowGroups) this._parquetCheckGroups(source.metadata(), selection.rowGroups);
        reader = (await source.stream(selection)).getReader();
        let row = 1;
        for(;;) {
          const next = await reader.read();
          signal?.throwIfAborted();
          if(next.done) break;
          const table = this._parquetTable(arrow, arrow.tableFromIPC(next.value.intoIPCStream()), selection.columns);
          yield { data: table, info: { Filename: path, RowRange: [row, row + table.height() - 1] } };
          row += table.height();
        }
      } finally {
        try {
          if(reader) {
            try {
              await reader.cancel();
            } finally {
              reader.releaseLock();
            }
          }
        } finally {
          await close();
        }
      }
    }
  }

  /**
   * Inspects a NetCDF file, group or variable.
   * @param {string} path Workspace file path.
   * @param {string} [location='/'] NetCDF group or variable path.
   * @returns {Promise<Object>} File or variable dimensions, groups and attributes.
   */
  ncinfo(path, location = '/') {
    return this._withNetCDF(path, (codec, root, format, hdf5) => {
      const { group, variable } = this._ncLocation(codec, root, location);
      if(variable !== -1) return this._ncVariable(codec, group, variable, format, hdf5);
      const describe = (id, depth) => {
        if(depth > 64) throw new RangeError(this.jsl.inter.lang.string(178));
        const dims = this._ncCheck(codec.nc_inq_dimids(id), 'inspect dimensions').dimids ?? [];
        const count = this._ncCheck(codec.nc_inq_nvars(id), 'inspect variables').nvars;
        const groups = format === 'netcdf4' ? this._ncCheck(codec.nc_inq_grps(id), 'inspect groups').grpids ?? [] : [];
        const native = hdf5 && hdf5.file.get(this._ncGroupPath(codec, id));
        const UserTypes = native ? native.keys().flatMap(name => {
          const entry = native.get(name);
          return entry instanceof hdf5.codec.Datatype ? [{ Name: name, ...this._h5Datatype(entry.metadata) }] : [];
        }) : [];
        return { Name: id === root ? '/' : this._ncCheck(codec.nc_inq_grpname(id), 'read group name').name,
          Dimensions: Array.from(dims, dim => this._ncDimension(codec, id, dim, hdf5)),
          Variables: Array.from({ length: count }, (_, varid) => this._ncVariable(codec, id, varid, format, hdf5)),
          Attributes: this._ncAttributes(codec, id, -1, this._ncCheck(codec.nc_inq_natts(id), 'inspect attributes').natts, native),
          Groups: Array.from(groups, child => describe(child, depth + 1)), UserTypes };
      };
      const model = hdf5?.file.attrs._nc3_strict?.value ? 'netcdf4_classic' : format;
      return { Filename: this._sciencePath(path), Format: model, ...describe(group, 0) };
    }, { inspect: true });
  }

  /**
   * Reads NetCDF variables and one-based strided selections in MATLAB dimension order.
   * @param {string} path Workspace file path.
   * @param {string} variable NetCDF variable path.
   * @param {number[]} [start] Starting indices per dimension.
   * @param {number[]} [count] Number of values per dimension, or Infinity to read to the end.
   * @param {number[]} [stride] Step per dimension.
   * @returns {Promise<*>} Scalar or array with unpacking attributes applied.
   */
  ncread(path, variable, start, count, stride) {
    return this._withNetCDF(path, (codec, root, format) => {
      const { group, variable: id } = this._ncLocation(codec, root, variable, true);
      const { name, type, dimids } = this._ncCheck(codec.nc_inq_var(group, id), 'inspect variable');
      if(!netcdf_types[type]) {
        if(format !== 'netcdf4') throw new Error(/* lang-fixed */ '@ncread: Unsupported NetCDF type ' + type);
        const group_path = this._ncGroupPath(codec, group);
        return this._withHdf5(path, 'read', (hdf5_codec, file) => {
          const entry = this._ncHdf5Variable({ codec: hdf5_codec, file }, group_path, name);
          const selection = this._h5Selection(entry.shape, start, count, stride);
          if(selection.shape.includes(0)) return this.jsl.inter.array._buildND(selection.shape, () => undefined);
          const value = entry.shape.length ? entry.slice(selection.ranges) : entry.value;
          return this._ncHdf5Values(value, entry.metadata, selection.shape.slice().reverse());
        });
      }
      const dimensions = Array.from(dimids ?? [], dim => this._ncCheck(codec.nc_inq_dimlen(group, dim), 'read dimension length').len);
      const selection = this._h5Selection(dimensions, start, count, stride);
      if(selection.shape.includes(0)) return this.jsl.inter.array._buildND(selection.shape, () => undefined);
      const offsets = selection.ranges.map(range => range[0]);
      const steps = selection.ranges.map(range => range[2]);
      const shape = selection.shape.slice().reverse();
      const { data } = this._ncCheck(type === 2 ? codec.nc_get_vars_text(group, id, offsets, shape, steps) :
        codec.nc_get_vars_generic(group, id, offsets, shape, steps, type), 'read data');
      const { _FillValue, scale_factor, add_offset } = this._ncPacking(codec, group, id);
      const packed = _FillValue !== undefined || scale_factor !== undefined || add_offset !== undefined;
      const unpack = value => {
        if(!packed || typeof value === 'string') return value;
        const floating = type === 5 || type === 6;
        if(_FillValue !== undefined && (value === _FillValue || Number.isNaN(value))) value = floating ? NaN : 0;
        return Number(value) * (scale_factor ?? 1) + (add_offset ?? 0);
      };
      return shape.length ? this._h5Output(data, shape, unpack) : unpack(data[0]);
    });
  }

  /**
   * Reads an attribute of a NetCDF file, group or variable.
   * @param {string} path Workspace file path.
   * @param {string} location NetCDF group or variable path, or / for global attributes.
   * @param {string} name Attribute name.
   * @returns {Promise<*>} Text, scalar or array attribute value.
   */
  ncreadatt(path, location, name) {
    return this._withNetCDF(path, (codec, root) => {
      const { group, variable } = this._ncLocation(codec, root, location);
      return this._ncAttribute(codec, group, variable, name, len => {
        const group_path = this._ncGroupPath(codec, group);
        const variable_name = variable < 0 ? undefined : this._ncCheck(codec.nc_inq_var(group, variable), 'inspect variable').name;
        return this._withHdf5(path, 'read', (hdf5_codec, file) => {
          const entity = variable_name === undefined ? file.get(group_path) :
            this._ncHdf5Variable({ codec: hdf5_codec, file }, group_path, variable_name);
          return this._ncHdf5Attribute(entity, name, len);
        });
      });
    });
  }

  /**
   * Defines a new NetCDF variable and creates its file when necessary.
   * @param {string} path Workspace file path.
   * @param {string} variable Variable name or path within an existing group.
   * @param {Object} [options] Dimensions in MATLAB order, Datatype, Format, ChunkSize, FillValue, DeflateLevel and Shuffle.
   * @returns {Promise<boolean>} Whether the variable was created.
   */
  nccreate(path, variable, options = {}) {
    const { lang } = this.jsl.inter;
    const { Dimensions = [], Datatype = 'double', Format = typeof variable === 'string' && variable.lastIndexOf('/') > 0 ?
      'netcdf4' : 'netcdf4_classic', ChunkSize, FillValue,
      DeflateLevel = 0, Shuffle = false } = options;
    const type = netcdf_types.findIndex(definition => definition?.[0] === Datatype);
    if(type < 1 || !Object.hasOwn(netcdf_formats, Format) || !Array.isArray(Dimensions) ||
        Dimensions.length % 2 !== 0 || Dimensions.length > 64 ||
        typeof variable !== 'string' || !variable || variable.includes('\0') ||
        !Number.isInteger(DeflateLevel) || DeflateLevel < 0 || DeflateLevel > 9 ||
        ![true, false, 0, 1].includes(Shuffle)) throw new RangeError(lang.string(178));
    const filtered = DeflateLevel > 0 || Boolean(Shuffle);
    const slash = variable.lastIndexOf('/');
    const name = variable.slice(slash + 1);
    const group_path = slash > 0 ? '/' + variable.slice(0, slash).replace(/^\//, '') : undefined;
    if(!name || name === '.' || name === '..' || group_path?.slice(1).split('/').some(part => !part || part === '.' || part === '..')) {
      throw new RangeError(lang.string(178));
    }
    const rank = Dimensions.length / 2;
    if(filtered && (!rank || type === 12)) {
      throw new RangeError(/* lang-fixed */ '@nccreate: Filters require a non-scalar variable with a fixed-length data type');
    }
    if(ChunkSize !== undefined && (!this.jsl.inter.array._isNDSequence(ChunkSize) || ChunkSize.length !== rank || !rank ||
        Array.from(ChunkSize).some(size => !Number.isInteger(size) || size <= 0 || size > 0x7fffffff))) {
      throw new RangeError(lang.string(178));
    }
    return this._withNetCDF(path, (codec, root, format) => {
      if(filtered && format !== 'netcdf4') throw new RangeError(/* lang-fixed */ '@nccreate: Filters require NetCDF-4');
      if(filtered && typeof codec._nc_def_var_deflate !== 'function') {
        throw new Error(/* lang-fixed */ '@nccreate: Compression and shuffle are unavailable in the current NetCDF bindings');
      }
      if(codec._cdf5 && ChunkSize !== undefined) throw new Error(/* lang-fixed */ '@nccreate: CDF-5 variables do not have chunks');
      let group = root;
      if(group_path) group = this._ncCheck(codec.nc_inq_grp_full_ncid(root, group_path), 'find variable group').grp_ncid;
      this._ncDefine(codec, root);
      const dimids = [];
      for(let axis = 0; axis < Dimensions.length; axis += 2) {
        const dim_path = Dimensions[axis], length = Dimensions[axis + 1];
        if(typeof dim_path !== 'string' || !dim_path || dim_path.includes('\0') ||
            length !== undefined && length !== Infinity && (!Number.isInteger(length) || length < 0 || length > 0x7fffffff)) {
          throw new RangeError(lang.string(178));
        }
        const separator = dim_path.lastIndexOf('/');
        const dim_name = dim_path.slice(separator + 1);
        const owner = separator < 0 ? group : separator === 0 ? root : this._ncCheck(codec.nc_inq_grp_full_ncid(root,
          '/' + dim_path.slice(0, separator).replace(/^\//, '')), 'find dimension group').grp_ncid;
        const existing = codec.nc_inq_dimid(owner, dim_name);
        const unlimited = length === Infinity || length === 0;
        if(existing.result === 0) {
          const dimension = this._ncDimension(codec, owner, existing.dimid);
          if(length !== undefined && (unlimited ? !dimension.Unlimited : dimension.Length !== length)) {
            throw new RangeError(/* lang-fixed */ '@nccreate: Dimension length conflicts with ' + dim_path);
          }
          dimids.push(existing.dimid);
        } else {
          if(length === undefined) this._ncCheck(existing, 'find dimension ' + dim_path);
          dimids.push(this._ncCheck(codec.nc_def_dim(owner, dim_name, unlimited ? 0 : length), 'define dimension ' + dim_path).dimid);
        }
      }
      const { varid } = this._ncCheck(codec.nc_def_var(group, name, type, rank, dimids.reverse()), 'define variable ' + name);
      if(ChunkSize !== undefined) this._ncBuffers(codec, [Uint32Array.from(ChunkSize).reverse()], chunks =>
        this._ncCheck(codec._nc_def_var_chunking_wrapper(group, varid, 0, chunks), 'set chunk size'));
      if(filtered) this._ncCheck(codec._nc_def_var_deflate(group, varid, Number(Shuffle), Number(DeflateLevel > 0), DeflateLevel),
        'configure variable filters');
      if(FillValue !== undefined) {
        const disable = FillValue === 'disable';
        const values = disable ? [] : [this._ncWriteValues(type, [FillValue])];
        if(codec._cdf5) codec._cdf5.setFill(varid, disable, values[0]);
        else this._ncBuffers(codec, values, (pointer = 0) =>
          this._ncCheck(codec._nc_def_var_fill_wrapper(group, varid, Number(disable), pointer), 'set fill value'));
      }
      this._ncCheck(codec.nc_enddef(root), 'finish variable definition');
      return true;
    }, { write: true, create: netcdf_formats[Format], groupPath: group_path });
  }

  /**
   * Writes NetCDF data starting at one-based indices, extending unlimited dimensions as needed.
   * @param {string} path Workspace file path.
   * @param {string} variable Variable path.
   * @param {*} data Data in MATLAB dimension order.
   * @param {number[]} [start] Starting indices.
   * @param {number[]} [stride] Step per dimension.
   * @returns {Promise<boolean>} Whether the data were written.
   */
  ncwrite(path, variable, data, start, stride) {
    return this._withNetCDF(path, (codec, root) => {
      const { group, variable: id } = this._ncLocation(codec, root, variable, true);
      const { type, dimids } = this._ncCheck(codec.nc_inq_var(group, id), 'inspect variable');
      const dimensions = Array.from(dimids ?? [], dim => this._ncCheck(codec.nc_inq_dimlen(group, dim), 'read dimension length').len);
      const input = type === 2 && typeof data === 'string' && dimensions.length ? Array.from(data) : data;
      const { shape, values } = this._scienceArrayData(input);
      const rank = dimensions.length;
      if(shape.length > rank) throw new RangeError(this.jsl.inter.lang.string(178));
      const count = Array.from({ length: rank }, (_, axis) => shape[axis] ?? 1);
      const selection = this._h5Selection(dimensions, start, count, stride, Array(rank).fill(null));
      if(selection.required.some(size => size > 0x7fffffff)) throw new RangeError(this.jsl.inter.lang.string(178));
      if(!values.length) return true;
      const { _FillValue, scale_factor, add_offset } = this._ncPacking(codec, group, id);
      const unpacked = _FillValue !== undefined || scale_factor !== undefined || add_offset !== undefined;
      const packed = unpacked ? values.map(value => {
        if(Number.isNaN(value) && _FillValue !== undefined) return _FillValue;
        if(scale_factor === undefined && add_offset === undefined) return value;
        return (Number(value) - (add_offset ?? 0)) / (scale_factor ?? 1);
      }) : values;
      this._ncWriteSlab(codec, group, id, type, this._ncWriteValues(type, packed), selection);
      return true;
    }, { write: true });
  }

  /**
   * Writes a file, group or variable attribute.
   * @param {string} path Workspace file path.
   * @param {string} location Group or variable path, or / for a global attribute.
   * @param {string} name Attribute name.
   * @param {*} value Text or numeric value or array.
   * @param {Object} [options] Optional Datatype override.
   * @returns {Promise<boolean>} Whether the attribute was written.
   */
  ncwriteatt(path, location, name, value, { Datatype } = {}) {
    if(typeof name !== 'string' || !name || name.includes('\0')) throw new RangeError(this.jsl.inter.lang.string(178));
    const { values } = this._scienceArrayData(value);
    const type = Datatype === undefined ? this._ncAttributeType(value, values) :
      netcdf_types.findIndex(definition => definition?.[0] === Datatype);
    if(type === 2 && values.some(text => typeof text !== 'string')) throw new RangeError(this.jsl.inter.lang.string(178));
    const typed = type === 2 ? new TextEncoder().encode(values.join('')) : this._ncWriteValues(type, values);
    const exact = type === 12 || (type === 10 || type === 11) && typed.some(value => !Number.isSafeInteger(Number(value)));
    const write_hdf5 = exact ? (filename, bytes) => this._ncWriteHdf5Attribute(filename, bytes, location, name, type, typed) : undefined;
    return this._withNetCDF(path, (codec, root) => {
      const { group, variable } = this._ncLocation(codec, root, location);
      if(codec._cdf5) return codec._cdf5.writeAttribute(variable, name, type, typed);
      this._ncDefine(codec, root);
      if(type === 2) {
        this._ncBuffers(codec, [typed], pointer => this._ncCheck(codec.ccall('nc_put_att_text_wrapper', 'number',
          ['number', 'number', 'string', 'number', 'number'], [group, variable, name, typed.length, pointer]), 'write text attribute'));
      } else {
        const numeric = Float64Array.from(typed, Number);
        this._ncBuffers(codec, [numeric], pointer => this._ncCheck(codec.ccall('nc_put_att_double_wrapper', 'number',
          ['number', 'number', 'string', 'number', 'number', 'number'], [group, variable, name, type, numeric.length, pointer]),
        'write numeric attribute'));
      }
      this._ncCheck(codec.nc_enddef(root), 'finish attribute definition');
      return true;
    }, { write: true, writeHdf5: write_hdf5 });
  }

  /**
   * Writes exact NetCDF-4 attribute types through the existing HDF5 codec and validates with NetCDF-C before publishing.
   * @param {string} filename NetCDF workspace file path.
   * @param {Uint8Array} bytes Existing file snapshot.
   * @param {Object} location Logical group or variable location.
   * @param {string} name Attribute name.
   * @param {string} type Requested NetCDF datatype name.
   * @param {*} values Attribute values to encode.
   * @returns {Promise<boolean>} Whether the validated update was published.
   */
  async _ncWriteHdf5Attribute(filename, bytes, location, name, type, values) {
    const { env, execution } = this.jsl.inter;
    const signal = execution?.signal?.();
    if(name === '_FillValue') throw new Error(/* lang-fixed */ '@ncwriteatt: Set an exact 64-bit fill value with nccreate');
    if(/^_Netcdf4|^_NCProperties$|^_nc3_strict$|^(CLASS|NAME|DIMENSION_LIST|REFERENCE_LIST)$/.test(name)) {
      throw new Error(/* lang-fixed */ '@ncwriteatt: Reserved NetCDF-4 storage attribute');
    }
    if(bytes?.[0] !== 137 || bytes[1] !== 72 || bytes[2] !== 68 || bytes[3] !== 70) {
      throw new Error(/* lang-fixed */ '@ncwriteatt: This attribute type requires a NetCDF-4 file');
    }
    const codec = await env.getNetCDFWasm();
    signal?.throwIfAborted();
    const { result: target } = this._ncRunSnapshot(codec, bytes, undefined, false, 'netcdf4', (codec, root) => {
      const { group, variable } = this._ncLocation(codec, root, location);
      return { group_path: this._ncGroupPath(codec, group), variable_name: variable < 0 ? undefined :
        this._ncCheck(codec.nc_inq_var(group, variable), 'inspect variable').name };
    });
    await this._withHdf5(filename, 'update', (hdf5_codec, file) => {
      if(file.attrs._nc3_strict?.value) throw new Error(/* lang-fixed */ '@ncwriteatt: This attribute type requires the NetCDF-4 enhanced model');
      const group = file.get(target.group_path);
      const entry = target.variable_name === undefined ? group :
        this._ncHdf5Variable({ codec: hdf5_codec, file }, target.group_path, target.variable_name);
      if(Object.hasOwn(entry.attrs, name)) entry.delete_attribute(name);
      const dtype = type === 12 ? 'S' : type === 10 ? '<q' : '<Q';
      entry.create_attribute(name, values, [values.length], dtype);
    }, { bytes, validate: snapshot => this._ncRunSnapshot(codec, snapshot, undefined, false, 'netcdf4', (codec, root) => {
      const { group, variable } = this._ncLocation(codec, root, location);
      const info = this._ncCheck(codec.nc_inq_att(group, variable, name), 'verify new attribute');
      const value = this._ncAttribute(codec, group, variable, name);
      const items = values.length === 1 ? [value] : value;
      if(info.type !== type || info.len !== values.length || values.some((item, index) => item !== items[index])) {
        throw new Error(/* lang-fixed */ '@ncwriteatt: Could not verify the new attribute');
      }
    }) });
    return true;
  }

  /**
   * Reads optional numeric packing attributes for a variable.
   * @param {Object} codec NetCDF-C bindings.
   * @param {number} group Group ID.
   * @param {number} id Variable ID.
   * @returns {Object} Packing attributes that exist on the variable.
   */
  _ncPacking(codec, group, id) {
    return Object.fromEntries(['_FillValue', 'scale_factor', 'add_offset']
      .filter(name => codec.nc_inq_att(group, id, name).result === 0)
      .map(name => [name, this._ncAttribute(codec, group, id, name)]));
  }

  /**
   * Enters define mode, including files that were just created in define mode.
   * @param {Object} codec NetCDF-C bindings.
   * @param {number} root Root group ID.
   * @returns {void}
   */
  _ncDefine(codec, root) {
    const status = codec._nc_redef_wrapper(root);
    if(status !== -39) this._ncCheck(status, 'enter define mode');
  }

  /**
   * Determines a NetCDF attribute type from the workspace value.
   * @param {*} input Original scalar or array.
   * @param {Array} values Flattened values.
   * @returns {number} Native type ID.
   */
  _ncAttributeType(input, values) {
    if(typeof input === 'string') return 2;
    if(values.length && values.every(value => typeof value === 'string')) return 12;
    if(ArrayBuffer.isView(input)) return netcdf_types.findIndex((definition, id) => id !== 2 && definition?.[2] === input.constructor);
    if(values.some(value => typeof value === 'bigint')) return values.some(value => value > 0x7fffffffffffffffn) ? 11 : 10;
    return 6;
  }

  /**
   * Converts variable or attribute data to the requested NetCDF storage type.
   * @param {number} type Native type ID.
   * @param {Array} values Column-major values.
   * @returns {TypedArray|string[]} Data ready for the codec.
   */
  _ncWriteValues(type, values) {
    const Type = netcdf_types[type]?.[2];
    const invalid = () => new RangeError(this.jsl.inter.lang.string(178));
    if(!Type) throw invalid();
    if(type === 12) {
      if(values.some(value => typeof value !== 'string' || value.includes('\0'))) throw invalid();
      return values;
    }
    if(type === 2) return Type.from(values, value => {
      if(typeof value !== 'string' || value.length !== 1 || value.charCodeAt(0) > 127) throw invalid();
      return value.charCodeAt(0);
    });
    if(type === 10 || type === 11) {
      const min = type === 10 ? -(1n << 63n) : 0n;
      const max = type === 10 ? (1n << 63n) - 1n : (1n << 64n) - 1n;
      return Type.from(values, value => {
        if(typeof value !== 'bigint' && (typeof value !== 'number' || !Number.isSafeInteger(Math.round(value)))) throw invalid();
        const integer = typeof value === 'bigint' ? value : BigInt(Math.round(value));
        if(integer < min || integer > max) throw invalid();
        return integer;
      });
    }
    const floating = type === 5 || type === 6;
    const limit = 2 ** (Type.BYTES_PER_ELEMENT * 8 - Number(type < 5));
    return Type.from(values, value => {
      if(typeof value !== 'number' && typeof value !== 'boolean' && typeof value !== 'bigint') throw invalid();
      if(floating) return Number(value);
      const integer = Math.round(Number(value));
      if(!Number.isFinite(integer) || integer < (type < 5 ? -limit : 0) || integer >= limit) throw invalid();
      return integer;
    });
  }

  /**
   * Allocates temporary WASM buffers, including pointers for strings.
   * @param {Object} codec NetCDF-C bindings.
   * @param {Array} values Typed arrays and arrays of strings to copy.
   * @param {Function} operation Synchronous function receiving buffer pointers.
   * @returns {*} Operation result.
   */
  _ncBuffers(codec, values, operation) {
    const pointers = [];
    const allocate = bytes => {
      if(!bytes.length) return 0;
      const pointer = codec._malloc(bytes.length);
      if(!pointer) throw new RangeError(this.jsl.inter.lang.string(178));
      pointers.push(pointer);
      codec.HEAPU8.set(bytes, pointer);
      return pointer;
    };
    const copy = value => allocate(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    const encoder = new TextEncoder();
    try {
      return operation(...values.map(value => Array.isArray(value) ?
        copy(Uint32Array.from(value, text => allocate(encoder.encode(text + '\0')))) : copy(value)));
    } finally {
      for(const pointer of pointers) codec._free(pointer);
    }
  }

  /**
   * Writes a strided selection as contiguous blocks through the NetCDF-C bindings.
   * @param {Object} codec NetCDF-C bindings.
   * @param {number} group Group ID.
   * @param {number} id Variable ID.
   * @param {number} type Native type ID.
   * @param {TypedArray|string[]} values Column-major data.
   * @param {Object} selection Validated selection.
   * @returns {void}
   */
  _ncWriteSlab(codec, group, id, type, values, selection) {
    if(codec._cdf5) return codec._cdf5.writeSlab(id, values, selection);
    const offsets = Uint32Array.from(selection.ranges, range => range[0]);
    const strides = selection.ranges.map(range => range[2]);
    const shape = selection.shape.slice().reverse();
    const counts = Uint32Array.from(shape);
    let axis = shape.length - 1, block_size = 1;
    while(axis >= 0 && (strides[axis] === 1 || shape[axis] === 1)) block_size *= shape[axis--];
    const outer = axis + 1;
    counts.fill(1, 0, outer);
    const setter = codec['_nc_put_vara_' + netcdf_types[type][1] + '_wrapper'];
    const bytes_per_element = values.BYTES_PER_ELEMENT ?? 4;
    this._ncBuffers(codec, [values, offsets, counts], (data, start, count) => {
      for(let offset = 0; offset < values.length; offset += block_size) {
        let index = offset / block_size;
        for(let dim = outer - 1; dim >= 0; dim--) {
          codec.HEAPU32[start / 4 + dim] = offsets[dim] + (index % shape[dim]) * strides[dim];
          index = Math.floor(index / shape[dim]);
        }
        this._ncCheck(setter(group, id, start, count, data + offset * bytes_per_element), 'write variable data');
      }
    });
  }

  /**
   * Opens a NetCDF snapshot in the shared WASM codec and releases its resources.
   * @param {string} path File path.
   * @param {Function} operation Synchronous operation on the open file.
   * @param {Object} [options] Whether to publish changes and a format flag when creating a file.
   * @returns {Promise<*>} Operation result.
   */
  async _withNetCDF(path, operation, { write = false, create, inspect = false, groupPath, writeHdf5 } = {}) {
    const { env, execution } = this.jsl.inter;
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    path = this._sciencePath(path);
    const bytes = await this._scienceSnapshot(path);
    signal?.throwIfAborted();
    if(!bytes && create === undefined) throw new Error(/* lang-fixed */ '@NetCDF: File not found ' + path);
    const classic = bytes?.[0] === 67 && bytes[1] === 68 && bytes[2] === 70;
    if(classic && bytes[3] === 5 || !bytes && create === netcdf_formats.cdf5) {
      const codec = this._ncOpenCDF5(bytes);
      const result = operation(codec, 0, 'cdf5');
      if(write) await this._ncPublishSnapshot(path, codec._cdf5.serialize(), bytes, signal);
      return result;
    }
    if(writeHdf5) return writeHdf5(path, bytes);
    const codec = await env.getNetCDFWasm();
    signal?.throwIfAborted();
    const format = classic ? (bytes[3] === 2 ? '64bit' : 'classic') :
      !bytes && create === netcdf_formats.classic ? 'classic' : !bytes && create === netcdf_formats['64bit'] ? '64bit' : 'netcdf4';
    if(inspect && format === 'netcdf4') return this._withHdf5(path, 'read', (hdf5_codec, file) =>
      this._ncRunSnapshot(codec, bytes, null, false, format, operation, { codec: hdf5_codec, file }).result, { bytes });
    const prepared = groupPath && format === 'netcdf4' ? await this._ncPrepareGroups(path, codec, bytes, create, groupPath) : bytes;
    signal?.throwIfAborted();
    const { result, snapshot } = this._ncRunSnapshot(codec, prepared, create, write, format, operation);
    signal?.throwIfAborted();
    if(snapshot) await this._ncPublishSnapshot(path, snapshot, bytes, signal);
    return result;
  }

  /**
   * Saves a validated snapshot through the host's existing conflict detection.
   * @param {string} path Destination file path.
   * @param {Uint8Array} snapshot Validated replacement snapshot.
   * @param {Uint8Array|undefined} previous Original bytes used to detect concurrent modifications.
   * @param {AbortSignal|undefined} signal Cancellation signal for the write.
   * @returns {Promise<void>} Completion of publication.
   */
  async _ncPublishSnapshot(path, snapshot, previous, signal) {
    const { env } = this.jsl.inter;
    signal?.throwIfAborted();
    const saved = typeof env.writeScientificFile === 'function' ?
      await env.writeScientificFile(path, snapshot, previous, 'update') : env.writeFileSync(path, snapshot);
    if(saved === false) throw new Error(/* lang-fixed */ '@NetCDF: Could not save the file');
  }

  /**
   * Creates any missing NetCDF-4 groups in a private snapshot before native variable definition.
   * @param {string} path Destination file path.
   * @param {Object} codec NetCDF-C bindings.
   * @param {Uint8Array|undefined} bytes Original file snapshot.
   * @param {boolean} create Whether the file is being created.
   * @param {string} group_path Group path to materialize.
   * @returns {Promise<Uint8Array|undefined>} Input or updated snapshot containing the groups.
   */
  async _ncPrepareGroups(path, codec, bytes, create, group_path) {
    if(!bytes && create !== netcdf_formats.netcdf4) throw new Error(/* lang-fixed */ '@nccreate: Groups require Format netcdf4');
    if(bytes && this._ncRunSnapshot(codec, bytes, undefined, false, 'netcdf4', (codec, root) =>
      codec.nc_inq_grp_full_ncid(root, group_path).result === 0).result) return bytes;
    const previous = bytes ?? this._ncRunSnapshot(codec, undefined, create, true, 'netcdf4', () => {}).snapshot;
    return this._withHdf5(path, 'update', (codec, file) => {
      if(file.attrs._nc3_strict?.value) throw new Error(/* lang-fixed */ '@nccreate: Groups require the NetCDF-4 enhanced model');
      let group = file;
      for(const component of group_path.slice(1).split('/')) {
        const entry = group.get(component);
        if(entry && !(entry instanceof codec.Group)) throw new Error(/* lang-fixed */ '@nccreate: A variable already uses the group name ' + component);
        group = entry ?? group.create_group(component, true);
      }
    }, { bytes: previous, returnSnapshot: true });
  }

  /**
   * Runs one operation with a NetCDF-C snapshot and closes its temporary file.
   * @param {Object} codec NetCDF-C bindings.
   * @param {Uint8Array|undefined} bytes Bytes of an existing file.
   * @param {boolean} create Whether to create the temporary file.
   * @param {boolean} write Whether to export modified bytes.
   * @param {string} format File format for newly created data.
   * @param {Function} operation Operation that uses the opened native handle.
   * @param {Object|undefined} hdf5 Supplemental HDF5 file access.
   * @returns {Object} Operation result and any updated snapshot.
   */
  _ncRunSnapshot(codec, bytes, create, write, format, operation, hdf5) {
    const filename = '/jslab-netcdf-data.nc';
    let session, result, snapshot;
    try {
      if(bytes) codec.FS.writeFile(filename, Uint8Array.from(bytes));
      session = this._ncCheck(bytes ? codec.nc_open(filename, Number(write)) : codec.nc_create(filename, create),
        bytes ? 'open file' : 'create file').ncid;
      result = operation(codec, session, format, hdf5);
      const status = codec.nc_close(session);
      session = undefined;
      this._ncCheck(status, 'close file');
      if(write) snapshot = codec.FS.readFile(filename);
    } finally {
      try {
        if(session !== undefined) this._ncCheck(codec.nc_close(session), 'close file');
      } finally {
        if(codec.FS.analyzePath(filename).exists) codec.FS.unlink(filename);
      }
    }
    return { result, snapshot };
  }

  /**
   * Parses CDF-5 metadata and the original locations of variable data.
   * @param {Uint8Array} bytes File snapshot in external, big-endian representation.
   * @returns {Object} File model used by the CDF-5 adapter.
   */
  _ncParseCDF5(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const decoder = new TextDecoder();
    const invalid = () => new RangeError(/* lang-fixed */ '@NetCDF: Invalid or truncated CDF-5 file');
    let position = 4;
    const advance = length => {
      if(!Number.isSafeInteger(length) || length < 0 || length > bytes.length - position) throw invalid();
      const offset = position;
      position += length;
      return offset;
    };
    const number = value => {
      if(value > BigInt(Number.MAX_SAFE_INTEGER)) throw invalid();
      return Number(value);
    };
    const word = () => view.getUint32(advance(4), false);
    const wide = () => view.getBigUint64(advance(8), false);
    const name = () => {
      const size = number(wide());
      const offset = advance(this._ncCDF5AlignedSize(size));
      const value = decoder.decode(bytes.subarray(offset, offset + size));
      if(!value || value.includes('\0') || value.includes('/')) throw invalid();
      return value;
    };
    const list = (tag, minimum, read) => {
      const kind = word(), size = number(wide());
      if(!(kind === tag || kind === 0 && size === 0) || size > Math.floor((bytes.length - position) / minimum)) throw invalid();
      return Array.from({ length: size }, read);
    };
    const attributes = () => list(12, 24, () => {
      const key = name(), type = word(), len = number(wide());
      if(!cdf5_accessors[type]) throw invalid();
      const Type = netcdf_types[type][2];
      const width = Type.BYTES_PER_ELEMENT;
      const offset = advance(this._ncCDF5AlignedSize(len * width));
      const data = Type.from({ length: len }, (_, index) => view['get' + cdf5_accessors[type]](offset + index * width, false));
      return { name: key, type, len, data };
    });
    const record_field = wide();
    const streaming = record_field === 0xffffffffffffffffn;
    const dimensions = list(10, 20, () => ({ name: name(), len: number(wide()) }));
    const unlimited = dimensions.findIndex(dim => dim.len === 0);
    if(dimensions.findIndex((dim, index) => index > unlimited && dim.len === 0) >= 0) throw invalid();
    const global_attributes = attributes();
    const variables = list(11, 44, () => {
      const key = name(), rank = number(wide());
      if(rank > 1024 || rank > Math.floor((bytes.length - position) / 8)) throw invalid();
      const dimids = Array.from({ length: rank }, () => number(wide()));
      if(dimids.some((dim, index) => !dimensions[dim] || dim === unlimited && index > 0)) throw invalid();
      const attrs = attributes(), type = word();
      if(!cdf5_accessors[type]) throw invalid();
      const vsize = number(wide()), begin = number(wide());
      const is_record = dimids[0] === unlimited;
      const width = netcdf_types[type][2].BYTES_PER_ELEMENT;
      const shape = dimids.slice(is_record ? 1 : 0).map(dim => dimensions[dim].len);
      const size = this.jsl.inter.array._countND(shape) * width;
      if(!Number.isSafeInteger(size) || vsize !== this._ncCDF5AlignedSize(size)) throw invalid();
      return { name: key, dimids, attrs, type, begin, size, is_record, width };
    });
    const record_variables = variables.filter(variable => variable.is_record);
    const record_width = record_variables.length === 1 ? record_variables[0].size :
      record_variables.reduce((total, variable) => total + this._ncCDF5AlignedSize(variable.size), 0);
    const record_begin = record_variables.reduce((first, variable) => Math.min(first, variable.begin), bytes.length);
    const records = streaming ? Math.floor((bytes.length - record_begin) / (record_width || 1)) : number(record_field);
    if(!Number.isSafeInteger(record_width) || records < 0 || variables.some(({ begin, size, is_record }) => begin < position ||
        (!is_record ? begin + size > bytes.length : records > 0 && begin + (records - 1) * record_width + size > bytes.length))) {
      throw invalid();
    }
    if(unlimited >= 0) dimensions[unlimited].len = records;
    return { dimensions, unlimited, global_attributes, variables, record_width, records };
  }

  /**
   * Opens a CDF-5 snapshot through the shared NetCDF command interface.
   * @param {Uint8Array} bytes CDF-5 file contents.
   * @returns {Object} NetCDF command adapter backed by the snapshot.
   */
  _ncOpenCDF5(bytes) {
    const model = bytes ? this._ncParseCDF5(bytes) :
      { dimensions: [], unlimited: -1, global_attributes: [], variables: [], record_width: 0, records: 0 };
    const { dimensions, global_attributes, variables, record_width } = model;
    const original_records = model.records;
    const view = bytes && new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const decoder = new TextDecoder();
    let update;
    const ok = values => ({ result: 0, ...values });
    const unavailable = () => ({ result: -125 });
    const attrs = id => id === -1 ? global_attributes : variables[id].attrs;
    const find_attribute = (id, key) => attrs(id).find(entry => entry.name === key.normalize('NFC'));
    const find_name = (entries, name) => entries.findIndex(entry => entry.name === name.normalize('NFC'));
    const read_slab = (_, id, start, count, stride) => {
      const variable = variables[id];
      const { begin, type } = variable;
      const locate = this._ncCDF5Offsets(variable, dimensions, record_width, start, count, stride);
      const size = this.jsl.inter.array._countND(count);
      const Type = netcdf_types[type][2];
      const values = Type.from({ length: size }, (_, index) => view['get' + cdf5_accessors[type]](begin + locate(index), false));
      return ok({ data: type === 2 ? Array.from(decoder.decode(values), value => value === '\0' ? '' : value) : values });
    };
    const write_attribute = (id, name, type, data) => {
      const key = this._ncCDF5Name(name);
      if(!cdf5_accessors[type]) throw new Error(/* lang-fixed */ '@ncwriteatt: CDF-5 does not support NC_STRING');
      const entry = { name: key, type, len: data.length, data };
      const index = find_name(attrs(id), key);
      if(key === '_FillValue' && id !== -1) {
        const variable = variables[id];
        if(type !== variable.type || data.length !== 1 ||
            variable.begin !== undefined && (!variable.is_record || original_records > 0)) {
          throw new Error(/* lang-fixed */ '@ncwriteatt: Set a scalar fill value of the variable type before writing data');
        }
      }
      if(index < 0) attrs(id).push(entry);
      else attrs(id)[index] = entry;
      return true;
    };
    return {
      _cdf5: {
        writeAttribute: write_attribute,
        setFill: (id, disable, fill) => {
          if(disable) variables[id].no_fill = true;
          else write_attribute(id, '_FillValue', variables[id].type, fill);
        },
        writeSlab: (id, values, selection) => {
          const variable = variables[id];
          selection.required.forEach((length, axis) => {
            const dim = variable.dimids[axis];
            if(length <= dimensions[dim].len) return;
            if(dim !== model.unlimited) throw new RangeError(/* lang-fixed */ '@NetCDF: Could not write variable data outside a fixed dimension');
            dimensions[dim].len = length;
            model.records = length;
          });
          update = { variable, values, selection };
        },
        serialize: () => this._ncEncodeCDF5(bytes, model, original_records, update)
      },
      _nc_redef_wrapper: () => 0,
      nc_enddef: () => 0,
      nc_inq_dimids: () => ok({ dimids: dimensions.map((_, index) => index) }),
      nc_inq_unlimdim: () => ok({ unlimdimid: model.unlimited }),
      nc_inq_dim: (_, dim) => ok(dimensions[dim]),
      nc_inq_dimlen: (_, dim) => ok(dimensions[dim]),
      nc_inq_dimid: (_, key) => {
        const dimid = find_name(dimensions, key);
        return dimid === -1 ? { result: -46 } : ok({ dimid });
      },
      nc_def_dim: (_, name, len) => {
        const key = this._ncCDF5Name(name);
        if(find_name(dimensions, key) >= 0 || !len && model.unlimited >= 0) {
          throw new Error(/* lang-fixed */ '@nccreate: CDF-5 allows one unlimited dimension and unique dimension names');
        }
        const dimid = dimensions.length;
        dimensions.push({ name: key, len });
        if(!len) model.unlimited = dimid;
        return ok({ dimid });
      },
      nc_inq_nvars: () => ok({ nvars: variables.length }),
      nc_inq_varid: (_, key) => {
        const varid = find_name(variables, key);
        return varid === -1 ? { result: -49 } : ok({ varid });
      },
      nc_def_var: (_, name, type, rank, dimids) => {
        const key = this._ncCDF5Name(name);
        if(!cdf5_accessors[type] || find_name(variables, key) >= 0 || dimids.lastIndexOf(model.unlimited) > 0) {
          throw new Error(/* lang-fixed */ '@nccreate: Invalid CDF-5 variable type, duplicate name or misplaced unlimited dimension');
        }
        const is_record = dimids[0] === model.unlimited;
        const width = netcdf_types[type][2].BYTES_PER_ELEMENT;
        const size = dimids.slice(is_record ? 1 : 0).reduce((size, dim) => size * dimensions[dim].len, width);
        if(!Number.isSafeInteger(size)) throw new RangeError(this.jsl.inter.lang.string(178));
        const varid = variables.push({ name: key, type, dimids, attrs: [], width, size, is_record }) - 1;
        return ok({ varid });
      },
      nc_inq_var: (_, id) => ok({ ...variables[id], natts: attrs(id).length }),
      nc_inq_grp_parent: unavailable,
      nc_inq_grp_ncid: unavailable,
      nc_inq_natts: () => ok({ natts: global_attributes.length }),
      nc_inq_attname: (_, id, index) => ok({ name: attrs(id)[index].name }),
      nc_inq_att: (_, id, key) => {
        const attribute = find_attribute(id, key);
        return attribute ? ok(attribute) : { result: -43 };
      },
      nc_get_vars_text: read_slab,
      nc_get_vars_generic: read_slab,
      ...Object.fromEntries(netcdf_types.slice(1, 12).map(([, suffix]) =>
        ['nc_get_att_' + suffix, (_, id, key) => {
          const { data, type } = find_attribute(id, key);
          return ok({ data: type === 2 ? decoder.decode(data) : data });
        }]))
    };
  }

  /**
   * Rounds a byte length up to the external CDF-5 four-byte boundary.
   * @param {number} size Length in bytes before padding.
   * @returns {number} Padded byte length.
   */
  _ncCDF5AlignedSize(size) {
    return 4 * Math.ceil(size / 4);
  }

  /**
   * Validates and normalizes names for the CDF-5 external header.
   * @param {string} name Proposed dimension, variable, or attribute name.
   * @returns {string} Normalized name to write in the external header.
   */
  _ncCDF5Name(name) {
    const key = name.normalize('NFC');
    if(!/^(?:[a-zA-Z0-9_]|[^\x00-\x7f])/.test(key) || /[\x00-\x1f\x7f/]/.test(key) || / $/.test(key) ||
        new TextEncoder().encode(key).length > 256) throw new RangeError(/* lang-fixed */ '@NetCDF: Invalid CDF-5 name ' + name);
    return key;
  }

  /**
   * Returns a locator for strided values in external CDF-5 storage order.
   * @param {Object} variable Parsed variable descriptor.
   * @param {Object[]} dimensions Declared dimensions.
   * @param {number} record_width Bytes per interleaved record.
   * @param {number[]} start Zero-based starting indices.
   * @param {number[]} count Number of requested values along each axis.
   * @param {number[]} stride Sample step along each axis.
   * @returns {Function} Maps a flat selection index to its byte offset.
   */
  _ncCDF5Offsets(variable, dimensions, record_width, start, count, stride) {
    const { width, is_record, dimids } = variable;
    const shape = dimids.map(dim => dimensions[dim].len);
    const steps = shape.map((_, axis) => is_record && axis === 0 ? record_width :
      shape.slice(axis + 1).reduce((total, dimension) => total * dimension, width));
    return index => {
      let offset = 0;
      for(let axis = count.length - 1; axis >= 0; axis--) {
        offset += (start[axis] + (index % count[axis]) * stride[axis]) * steps[axis];
        index = Math.floor(index / count[axis]);
      }
      return offset;
    };
  }

  /**
   * Serializes the CDF-5 header and relocates data, including interleaved record slabs.
   * @param {Uint8Array} bytes Original file snapshot.
   * @param {Object} model Updated CDF-5 model.
   * @param {number} original_records Original number of interleaved records.
   * @param {Object|undefined} update Selected variable and replacement data.
   * @returns {Uint8Array} Serialized file with the updated header and data.
   */
  _ncEncodeCDF5(bytes, model, original_records, update) {
    const { dimensions, unlimited, global_attributes, variables, records, record_width } = model;
    const starts = new Map();
    const header_size = this._ncCDF5Header(model, starts);
    const record_variables = variables.filter(variable => variable.is_record);
    let next = header_size;
    for(const variable of variables) {
      if(variable.is_record) continue;
      starts.set(variable, next);
      next += this._ncCDF5AlignedSize(variable.size);
    }
    let stride = 0;
    for(const variable of record_variables) {
      starts.set(variable, next + stride);
      stride += record_variables.length === 1 ? variable.size : this._ncCDF5AlignedSize(variable.size);
    }
    const length = next + stride * records;
    if(!Number.isSafeInteger(length) || length > 0x7fffffff) {
      throw new RangeError(/* lang-fixed */ '@NetCDF: CDF-5 snapshot is too large to write');
    }
    const output = new Uint8Array(length);
    this._ncCDF5Header({ dimensions, unlimited, global_attributes, variables, records }, starts, output);
    const view = new DataView(output.buffer);
    for(const variable of variables) {
      const { begin, is_record, width, type, size, attrs, no_fill } = variable;
      const start = starts.get(variable);
      const count = is_record ? records : 1;
      const copied = begin === undefined ? 0 : is_record ? original_records : 1;
      for(let index = 0; index < copied; index++) {
        const from = begin + index * record_width;
        output.set(bytes.subarray(from, from + size), start + index * stride);
      }
      if(no_fill || copied === count) continue;
      const fill = attrs.find(attribute => attribute.name === '_FillValue')?.data[0] ?? cdf5_default_fill[type];
      const fill_bytes = new Uint8Array(width);
      new DataView(fill_bytes.buffer)['set' + cdf5_accessors[type]](0, fill, false);
      for(let index = copied; index < count; index++) {
        const offset = start + index * stride;
        if(width === 1) output.fill(fill_bytes[0], offset, offset + size);
        else {
          output.set(fill_bytes, offset);
          for(let filled = width; filled < size;) {
            const chunk = Math.min(filled, size - filled);
            output.copyWithin(offset + filled, offset, offset + chunk);
            filled += chunk;
          }
        }
      }
    }
    if(update) {
      const { variable, values, selection } = update;
      const start = starts.get(variable);
      const locate = this._ncCDF5Offsets(variable, dimensions, stride, selection.ranges.map(range => range[0]),
        selection.shape.slice().reverse(), selection.ranges.map(range => range[2]));
      const setter = 'set' + cdf5_accessors[variable.type];
      values.forEach((value, index) => view[setter](start + locate(index), value, false));
    }
    return output;
  }

  /**
   * Sizes or writes the external CDF-5 header with the same encoding logic.
   * @param {Object} model Dimensions, attributes, variables, and record count.
   * @param {number[]} starts Byte offsets for variable data.
   * @param {Uint8Array} [output] Destination when writing the header.
   * @returns {number} Encoded header length in bytes.
   */
  _ncCDF5Header({ dimensions, unlimited, global_attributes, variables, records }, starts, output) {
    const encoder = new TextEncoder();
    const view = output && new DataView(output.buffer);
    let position = 4;
    output?.set([67, 68, 70, 5]);
    const word = value => { view?.setUint32(position, value, false); position += 4; };
    const wide = value => { view?.setBigUint64(position, BigInt(value), false); position += 8; };
    const field = name => {
      const data = encoder.encode(name);
      wide(data.length);
      output?.set(data, position);
      position += this._ncCDF5AlignedSize(data.length);
    };
    const list = (tag, items, write) => {
      word(items.length ? tag : 0);
      wide(items.length);
      items.forEach(write);
    };
    const attributes = items => list(12, items, ({ name, type, len, data }) => {
      field(name);
      word(type);
      wide(len);
      const setter = 'set' + cdf5_accessors[type];
      const width = netcdf_types[type][2].BYTES_PER_ELEMENT;
      if(view) data.forEach((value, index) => view[setter](position + index * width, value, false));
      position += this._ncCDF5AlignedSize(len * width);
    });
    wide(records);
    list(10, dimensions, ({ name, len }, index) => {
      field(name);
      wide(index === unlimited ? 0 : len);
    });
    attributes(global_attributes);
    list(11, variables, variable => {
      field(variable.name);
      wide(variable.dimids.length);
      variable.dimids.forEach(wide);
      attributes(variable.attrs);
      word(variable.type);
      wide(this._ncCDF5AlignedSize(variable.size));
      wide(starts.get(variable) ?? 0);
    });
    return position;
  }

  /**
   * Validates the status returned by a NetCDF-C call.
   * @param {Object|number} output Result with a status code, or a status code.
   * @param {string} action Operation description.
   * @returns {*} Checked result.
   */
  _ncCheck(output, action) {
    const status = typeof output === 'number' ? output : output.result;
    if(status !== 0) throw new Error(/* lang-fixed */ '@NetCDF: Could not ' + action + ' (error ' + status + ')');
    return output;
  }

  /**
   * Resolves a NetCDF group or variable path.
   * @param {Object} codec NetCDF-C bindings.
   * @param {number} root Root group ID.
   * @param {string} location NetCDF path.
   * @param {boolean} [require_variable=false] Require the final path part to name a variable.
   * @returns {Object} Group and variable IDs. A variable ID of -1 identifies a group.
   */
  _ncLocation(codec, root, location, require_variable = false) {
    if(typeof location !== 'string' || !location || location.includes('\0')) throw new RangeError(this.jsl.inter.lang.string(178));
    if(location === '/' && !require_variable) return { group: root, variable: -1 };
    const parts = location.replace(/^\//, '').split('/');
    if(parts.some(part => !part || part === '.' || part === '..')) throw new RangeError(this.jsl.inter.lang.string(178));
    const name = parts.pop();
    let group = root;
    for(const part of parts) group = this._ncCheck(codec.nc_inq_grp_ncid(group, part), 'find group ' + part).grp_ncid;
    const variable = codec.nc_inq_varid(group, name);
    if(variable.result === 0) return { group, variable: variable.varid };
    if(require_variable) this._ncCheck(variable, 'find variable ' + location);
    return { group: this._ncCheck(codec.nc_inq_grp_ncid(group, name), 'find ' + location).grp_ncid, variable: -1 };
  }

  /**
   * Returns the name, current length and unlimited flag for a dimension.
   * @param {Object} codec NetCDF-C bindings.
   * @param {number} group Group ID.
   * @param {number} dim Dimension ID.
   * @param {Object|undefined} hdf5 Supplemental HDF5 group or dataset context used to resolve dimensions.
   * @returns {Object} Dimension information.
   */
  _ncDimension(codec, group, dim, hdf5) {
    const { name, len } = this._ncCheck(codec.nc_inq_dim(group, dim), 'inspect dimension');
    let unlimited = false;
    for(let id = group; id !== undefined;) {
      if(codec.nc_inq_unlimdim(id).unlimdimid === dim) {
        unlimited = true;
        break;
      }
      if(hdf5) {
        const scope = hdf5.file.get(this._ncGroupPath(codec, id));
        const scale = scope?.get(name);
        if(scale instanceof hdf5.codec.Dataset && scale.attrs.CLASS?.value === 'DIMENSION_SCALE' &&
            (scale.attrs._Netcdf4Dimid?.value ?? dim) === dim) {
          const maximum = scale.metadata.maxshape?.[0];
          return { Name: name, Length: len, Unlimited: maximum === null ||
            typeof maximum === 'number' && !Number.isSafeInteger(maximum) };
        }
      }
      id = codec.nc_inq_grp_parent(id).parent_ncid;
    }
    return { Name: name, Length: len, Unlimited: unlimited };
  }

  /**
   * Resolves the absolute path of an open NetCDF group.
   * @param {Object} codec NetCDF-C bindings.
   * @param {number} group Group handle.
   * @returns {string} Absolute path to a native NetCDF group.
   */
  _ncGroupPath(codec, group) {
    const names = [];
    for(let id = group; id !== undefined;) {
      const parent = codec.nc_inq_grp_parent(id).parent_ncid;
      if(parent === undefined) break;
      names.unshift(this._ncCheck(codec.nc_inq_grpname(id), 'read group name').name);
      id = parent;
    }
    return '/' + names.join('/');
  }

  /**
   * Finds the HDF5 dataset that backs a NetCDF variable.
   * @param {Object} hdf5 HDF5 file handle.
   * @param {string} group_path Absolute group path.
   * @param {string} name NetCDF variable name.
   * @returns {Object} Dataset corresponding to a logical NetCDF variable name.
   */
  _ncHdf5Variable(hdf5, group_path, name) {
    const group = hdf5.file.get(group_path);
    return group?.get('_nc4_non_coord_' + name) ?? group?.get(name);
  }

  /**
   * Collects variable metadata with dimensions arranged in MATLAB order.
   * @param {Object} codec NetCDF-C bindings.
   * @param {number} group Group ID.
   * @param {number} id Variable ID.
   * @param {string} format NetCDF format.
   * @param {Object|undefined} hdf5 Supplemental HDF5 file used to read metadata for user-defined types.
   * @returns {Object} Variable metadata.
   */
  _ncVariable(codec, group, id, format, hdf5) {
    const { name, type, dimids, natts } = this._ncCheck(codec.nc_inq_var(group, id), 'inspect variable');
    const Dimensions = Array.from(dimids ?? [], dim => this._ncDimension(codec, group, dim, hdf5)).reverse();
    const storage = format === 'netcdf4' ? codec.nc_inq_var_chunking(group, id) : undefined;
    const dataset = hdf5 && this._ncHdf5Variable(hdf5, this._ncGroupPath(codec, group), name);
    const Attributes = this._ncAttributes(codec, group, id, natts, dataset);
    const Filters = dataset?.filters ?? [];
    const TypeDetails = !netcdf_types[type] && dataset ? this._h5Datatype(dataset.metadata, dataset.dtype) : undefined;
    return { Name: name, Dimensions, Size: Dimensions.map(dimension => dimension.Length),
      Datatype: netcdf_types[type]?.[0] ?? TypeDetails?.Class?.slice(4).toLowerCase(), TypeDetails,
      Attributes, ChunkSize: storage?.chunking === 0 ? storage.chunkSizes.slice().reverse() : [], Filters,
      DeflateLevel: Filters.find(filter => filter.id === 1)?.cd_values[0] ?? 0, Shuffle: Filters.some(filter => filter.id === 2),
      FillValue: Attributes.find(attribute => attribute.Name === '_FillValue')?.Value };
  }

  /**
   * Reshapes HDF5-backed NetCDF user types, retaining all bytes of each opaque element.
   * @param {*} value Values read from the HDF5 dataset or attribute.
   * @param {Object} metadata HDF5 datatype metadata.
   * @param {number[]} shape Requested MATLAB result shape.
   * @returns {*} Reshaped values retaining compound or opaque elements.
   */
  _ncHdf5Values(value, metadata, shape) {
    if(h5_classes[metadata.type] === 'H5T_OPAQUE') {
      const width = metadata.size;
      if(!shape.length) return value.slice(0, width);
      value = Array.from({ length: this.jsl.inter.array._countND(shape) }, (_, index) =>
        value.slice(index * width, (index + 1) * width));
    }
    const members = metadata.compound_type?.members;
    return this._h5Output(value, shape, members ?
      row => Object.fromEntries(members.map((member, index) => [member.name, row[index]])) : undefined);
  }

  /**
   * Reads a user-defined attribute using the HDF5 datatype and its original storage shape.
   * @param {Object} entity HDF5 group or dataset owning the attribute.
   * @param {string} name Attribute name.
   * @param {number} length Attribute length reported by NetCDF.
   * @returns {*} Decoded scalar or array with the original datatype.
   */
  _ncHdf5Attribute(entity, name, length) {
    const attribute = entity?.attrs[name];
    if(!attribute) throw new Error(/* lang-fixed */ '@NetCDF: Could not find user-defined attribute ' + name);
    const values = this._ncHdf5Values(attribute.value, attribute.metadata, attribute.shape);
    return length === 1 && attribute.shape.length ? values[0] : values;
  }

  /**
   * Reads all attributes attached to a group or variable.
   * @param {Object} codec NetCDF-C bindings.
   * @param {number} group Group ID.
   * @param {number} id Variable ID or -1 for group attributes.
   * @param {number} count Attribute count.
   * @param {Object|undefined} entity HDF5 group or dataset used to decode user-defined attributes.
   * @returns {Object[]} Named attribute values.
   */
  _ncAttributes(codec, group, id, count, entity) {
    return Array.from({ length: count }, (_, i) => {
      const { name } = this._ncCheck(codec.nc_inq_attname(group, id, i), 'read attribute name');
      return { Name: name, Value: this._ncAttribute(codec, group, id, name,
        entity ? length => this._ncHdf5Attribute(entity, name, length) : undefined) };
    });
  }

  /**
   * Reads a NetCDF attribute using its native type, including exact 64-bit integers.
   * @param {Object} codec NetCDF-C bindings.
   * @param {number} group Group ID.
   * @param {number} id Variable ID or -1 for group attributes.
   * @param {string} name Attribute name.
   * @param {Function} [read_user_type] Reads types requiring access to the backing HDF5 attribute.
   * @returns {*} Attribute value.
   */
  _ncAttribute(codec, group, id, name, read_user_type) {
    if(typeof name !== 'string' || !name || name.includes('\0')) throw new RangeError(this.jsl.inter.lang.string(178));
    const { type, len } = this._ncCheck(codec.nc_inq_att(group, id, name), 'find attribute ' + name);
    const definition = netcdf_types[type];
    if(!definition) {
      if(read_user_type) return read_user_type(len);
      throw new Error(/* lang-fixed */ '@NetCDF: Unsupported attribute type ' + type);
    }
    const getter = codec['nc_get_att_' + definition[1]];
    const { data } = this._ncCheck(getter(group, id, name, len), 'read attribute ' + name);
    if(typeof data === 'string') return data;
    return len === 1 ? data[0] : Array.from(data);
  }

  /**
   * Returns HDF5 group or dataset metadata using MATLAB's dimension order.
   * @param {string} path File path.
   * @param {string} [location='/'] Group or dataset path.
   * @returns {Promise<Object>} Group, dataset, and attribute metadata.
   */
  h5info(path, location = '/') {
    return this._withHdf5(path, 'read', (codec, file) => {
      const root = this._h5Entry(file, location);
      const describe = (entry, depth) => {
        if(depth > 48) throw new RangeError(/* lang-fixed */ '@h5info: HDF5 group nesting is too deep');
        const Attributes = Object.entries(entry.attrs).map(([Name, attribute]) => ({
          Name, Datatype: this._h5Datatype(attribute.metadata, attribute.dtype),
          Dataspace: this._h5Dataspace(attribute.metadata), Value: this._h5Output(attribute.value, attribute.shape)
        }));
        if(entry instanceof codec.Dataset) {
          return { Name: entry.path.split('/').at(-1), Dataspace: this._h5Dataspace(entry.metadata),
            Datatype: this._h5Datatype(entry.metadata, entry.dtype), ChunkSize: entry.metadata.chunks?.slice().reverse() ?? [],
            Filters: entry.filters, Attributes };
        }
        if(entry instanceof codec.Datatype) return { Name: entry.path, Datatype: this._h5Datatype(entry.metadata), Attributes };
        const result = { Name: entry.path, Groups: [], Datasets: [], Datatypes: [], Links: [], Attributes };
        for(const name of entry.keys()) {
          const target = entry.get_link(entry.path.replace(/\/$/, '') + '/' + name);
          if(target) {
            result.Links.push({ Name: name, Target: target });
            continue;
          }
          const child = entry.get(name);
          if(child instanceof codec.Dataset) result.Datasets.push(describe(child, depth + 1));
          else if(child instanceof codec.Group) result.Groups.push(describe(child, depth + 1));
          else if(child instanceof codec.Datatype) result.Datatypes.push(describe(child, depth + 1));
          else result.Links.push({ Name: name, Target: child?.obj_path,
            Filename: child?.filename });
        }
        return result;
      };
      const info = describe(root, 0);
      return { Filename: this._sciencePath(path), ...info };
    });
  }

  /**
   * Reads an HDF5 dataset or a one-based MATLAB-style hyperslab.
   * @param {string} path File path.
   * @param {string} dataset Dataset path.
   * @param {number[]} [start] Starting indices per dimension.
   * @param {number[]} [count] Number of values per dimension, or Infinity to read to the end.
   * @param {number[]} [stride] Step per dimension.
   * @returns {Promise<*>} Dataset values arranged in MATLAB dimension order.
   */
  h5read(path, dataset, start, count, stride) {
    return this._withHdf5(path, 'read', (codec, file) => {
      const entry = this._h5Entry(file, dataset, codec.Dataset);
      if(start === undefined && count === undefined && stride === undefined) {
        return this._h5Output(entry.value, entry.shape);
      }
      const selection = this._h5Selection(entry.shape, start, count, stride);
      if(selection.shape.includes(0)) return this.jsl.inter.array._buildND(selection.shape, () => undefined);
      return this._h5Output(entry.slice(selection.ranges), selection.shape.slice().reverse());
    });
  }

  /**
   * Reads an attribute from an HDF5 group or dataset.
   * @param {string} path File path.
   * @param {string} location Object path.
   * @param {string} name Attribute name.
   * @returns {Promise<*>} Attribute value.
   */
  h5readatt(path, location, name) {
    return this._withHdf5(path, 'read', (_, file) => {
      const entry = this._h5Entry(file, location);
      const attributes = entry.attrs;
      if(!Object.hasOwn(attributes, name)) throw new Error(/* lang-fixed */ '@h5readatt: Unknown attribute ' + name);
      const attribute = attributes[name];
      return this._h5Output(attribute.value, attribute.shape);
    });
  }

  /**
   * Creates a numeric or string HDF5 dataset.
   * @param {string} path File path.
   * @param {string} dataset Dataset path.
   * @param {number[]} dims MATLAB dimensions. Infinity marks an initially empty unlimited dimension.
   * @param {Object} [options] Datatype, ChunkSize, Deflate and optional MaxSize.
   * @returns {Promise<boolean>} Whether the dataset was created.
   */
  h5create(path, dataset, dims, options = {}) {
    const { array, lang } = this.jsl.inter;
    const { Datatype = 'double', ChunkSize, Deflate = 0, MaxSize = dims } = options;
    const key = typeof Datatype === 'string' && Datatype.toLowerCase();
    const type = Object.hasOwn(h5_types, key) && h5_types[key];
    if(!type || !array._isNDSequence(dims) || !array._isNDSequence(MaxSize) ||
        dims.length < 1 || dims.length > 32 || MaxSize.length !== dims.length ||
        !Number.isInteger(Deflate) || Deflate < 0 || Deflate > 9) throw new RangeError(lang.string(178));
    const shape = Array.from(dims, value => value === Infinity ? 0 : value);
    const maximum = Array.from(MaxSize, value => value === Infinity ? null : value);
    if(shape.some((value, index) => !Number.isSafeInteger(value) || value < 0 ||
        (maximum[index] !== null && (!Number.isSafeInteger(maximum[index]) || maximum[index] < value))) ||
        (ChunkSize !== undefined && (!array._isNDSequence(ChunkSize) || ChunkSize.length !== shape.length ||
          Array.from(ChunkSize).some((value, index) => !Number.isSafeInteger(value) || value < 1 ||
            maximum[index] !== null && value > maximum[index]))) ||
        (Deflate > 0 && type[1] === Array)) throw new RangeError(lang.string(178));
    const expandable = maximum.some((value, index) => value === null || value > shape[index]);
    return this._withHdf5(path, 'update', (codec, file) => {
      const { group, name } = this._h5Parent(codec, file, dataset);
      if(group.get(name)) throw new Error(/* lang-fixed */ '@h5create: Dataset already exists ' + dataset);
      const chunks = ChunkSize !== undefined ? Array.from(ChunkSize).reverse() :
        (expandable || Deflate ? shape.map(value => Math.max(1, Math.min(value, 16))).reverse() : undefined);
      const deferred = Boolean(chunks) && maximum.every(value => value !== 0);
      const native_shape = shape.slice().reverse();
      const creation_shape = deferred ? native_shape.map(() => 0) : native_shape;
      const length = array._countND(creation_shape);
      const data = type[1] === Array ? Array(length).fill('') : new type[1](length);
      const entry = group.create_dataset({ name, data, shape: creation_shape, dtype: type[0], chunks,
        maxshape: maximum.slice().reverse(), compression: Deflate || undefined });
      if(!(entry instanceof codec.Dataset) || deferred && entry.resize(native_shape) < 0) {
        throw new Error(/* lang-fixed */ '@h5create: Could not create dataset ' + dataset);
      }
      return true;
    });
  }

  /**
   * Writes a whole HDF5 dataset or a one-based hyperslab, extending unlimited dimensions if needed.
   * @param {string} path File path.
   * @param {string} dataset Dataset path.
   * @param {*} data Values in MATLAB dimension order.
   * @param {number[]} [start] Starting indices.
   * @param {number[]} [count] Number of values per dimension.
   * @param {number[]} [stride] Step per dimension.
   * @returns {Promise<boolean>} Whether the data were written.
   */
  h5write(path, dataset, data, start, count, stride) {
    return this._withHdf5(path, 'update', (codec, file) => {
      const entry = this._h5Entry(file, dataset, codec.Dataset);
      const input = this._h5Input(data);
      if(start !== undefined && count === undefined) {
        count = input.shape.length ? input.shape : Array(entry.shape.length).fill(1);
      }
      if(start === undefined && count === undefined && stride === undefined && input.shape.length > 1 &&
          (input.shape.length !== entry.shape.length ||
            input.shape.some((size, axis) => size !== entry.shape[entry.shape.length - axis - 1]))) {
        throw new RangeError(this.jsl.inter.lang.string(178));
      }
      return this._h5WriteData(codec, entry, input.values, start, count, stride);
    });
  }

  /**
   * Creates or replaces an HDF5 attribute.
   * @param {string} path File path.
   * @param {string} location Group or dataset path.
   * @param {string} name Attribute name.
   * @param {*} data Attribute value.
   * @returns {Promise<boolean>} Whether the attribute was stored.
   */
  h5writeatt(path, location, name, data) {
    if(typeof name !== 'string' || !name || name.includes('\0')) throw new RangeError(this.jsl.inter.lang.string(178));
    const input = this._h5Input(data);
    return this._withHdf5(path, 'update', (_, file) => {
      const entry = this._h5Entry(file, location);
      if(Object.hasOwn(entry.attrs, name)) entry.delete_attribute(name);
      entry.create_attribute(name, input.values, input.shape.slice().reverse(), input.dtype);
      if(!Object.hasOwn(entry.attrs, name)) throw new Error(/* lang-fixed */ '@h5writeatt: Could not write attribute ' + name);
      return true;
    });
  }

  /**
   * Resolves a path using the current sandbox directory.
   * @param {string} path File path.
   * @returns {string} Absolute path.
   */
  _sciencePath(path) {
    const { env } = this.jsl.inter;
    return env.pathIsAbsolute(path) ? env.pathResolve(path) : env.pathResolve(env.pathJoin(this.jsl.current_path, path));
  }

  /**
   * Runs a synchronous HDF5 operation on a file-backed reader or private snapshot.
   * @param {string} path File path.
   * @param {string} mode Read, update or create.
   * @param {Function} operation Synchronous file operation.
   * @param {Object} [options] Source bytes, an edited input snapshot, or options for publishing changes.
   * @returns {Promise<*>} Operation result.
   */
  async _withHdf5(path, mode, operation, options = {}) {
    const { env, execution } = this.jsl.inter;
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    path = this._sciencePath(path);
    if(mode === 'read' && options.bytes === undefined) {
      const range = await env.openHdf5Range?.(path, options.blob);
      if(range) {
        try {
          signal?.throwIfAborted();
          const result = this._withOpenHdf5File(range.codec, range.filename, 'r', operation);
          signal?.throwIfAborted();
          return result;
        } finally {
          range.close?.();
        }
      }
    }
    const codec = await env.getHdf5Wasm();
    let bytes = options.bytes;
    if(bytes === undefined && mode !== 'create') {
      bytes = options.blob ? new Uint8Array(await options.blob.arrayBuffer()) : await this._scienceSnapshot(path);
    }
    signal?.throwIfAborted();
    if(!bytes && mode === 'read') throw new Error(/* lang-fixed */ '@h5: File not found ' + path);
    const filename = '/jslab-hdf5-data.h5';
    let result, snapshot;
    try {
      if(bytes) codec.FS.writeFile(filename, Uint8Array.from(options.input ?? bytes));
      result = this._withOpenHdf5File(codec, filename, mode === 'read' ? 'r' : bytes ? 'a' : 'w', operation, bytes);
      if(mode !== 'read') {
        const replacement = options.replacement ? result : undefined;
        snapshot = replacement ?? codec.FS.readFile(filename);
        if(options.header) snapshot = options.header(snapshot, replacement ? undefined : bytes);
      }
    } finally {
      if(codec.FS.analyzePath(filename).exists) codec.FS.unlink(filename);
    }
    signal?.throwIfAborted();
    if(snapshot) {
      if(options.transformSnapshot) snapshot = await options.transformSnapshot(snapshot);
      signal?.throwIfAborted();
      if(options.returnSnapshot) return snapshot;
      options.validate?.(snapshot);
      const saved = typeof env.writeScientificFile === 'function' ?
        await env.writeScientificFile(path, snapshot, bytes, mode) : env.writeFileSync(path, snapshot);
      if(saved === false) throw new Error(/* lang-fixed */ '@h5: Could not save the HDF5 file');
    }
    return result;
  }

  /**
   * Runs an operation while a codec file is open and releases its HDF5 handle.
   * @param {Object} codec h5wasm API.
   * @param {string} filename File path in the codec filesystem.
   * @param {string} mode Codec access mode.
   * @param {Function} operation File operation.
   * @param {Uint8Array} [bytes] Original snapshot for operations that need its header.
   * @returns {*} Operation result.
   */
  _withOpenHdf5File(codec, filename, mode, operation, bytes) {
    const file = new codec.File(filename, mode);
    if(file.file_id < 0n) throw new Error(/* lang-fixed */ '@h5: Could not open the HDF5 file');
    let result;
    try {
      result = operation(codec, file, bytes);
    } catch(error) {
      file.close();
      throw error;
    }
    if(file.close() < 0) throw new Error(/* lang-fixed */ '@h5: Could not close the HDF5 file');
    return result;
  }

  /**
   * Finds an HDF5 entry and optionally checks its type.
   * @param {Object} file Open file.
   * @param {string} location Entry path.
   * @param {Function} [Type] Expected h5wasm type.
   * @returns {Object} Group, dataset, or datatype.
   */
  _h5Entry(file, location, Type) {
    if(typeof location !== 'string' || !location.startsWith('/') || location.includes('\0')) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
    const entry = location === '/' ? file : file.get(location);
    if(!entry || (Type ? !(entry instanceof Type) : !('attrs' in entry))) {
      throw new Error(/* lang-fixed */ '@h5: Object not found or unsupported ' + location);
    }
    return entry;
  }

  /**
   * Creates any missing parent groups of an HDF5 dataset.
   * @param {Object} codec h5wasm API.
   * @param {Object} file Open file.
   * @param {string} path Dataset path.
   * @returns {Object} Parent group and final name.
   */
  _h5Parent(codec, file, path) {
    if(typeof path !== 'string' || !path.startsWith('/') || path.includes('\0')) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
    const components = path.slice(1).split('/');
    if(components.some(name => !name || name === '.' || name === '..')) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
    const name = components.pop();
    let group = file;
    for(const component of components) {
      group = group.get(component) ?? group.create_group(component);
      if(!(group instanceof codec.Group)) throw new Error(/* lang-fixed */ '@h5create: Expected a group ' + component);
    }
    return { group, name };
  }

  /**
   * Computes a one-based hyperslab and the required MATLAB dimensions.
   * @param {number[]} native_shape HDF5 dimensions in file order.
   * @param {number[]} [start] MATLAB start vector.
   * @param {number[]} [count] MATLAB count vector.
   * @param {number[]} [stride] MATLAB stride vector.
   * @param {number[]} [maxshape] Native dimensions allowed during extension.
   * @returns {Object} Hyperslab ranges, selected shape, and required dataset size.
   */
  _h5Selection(native_shape, start, count, stride, maxshape) {
    const { array, lang } = this.jsl.inter;
    if(!native_shape) throw new RangeError(lang.string(178));
    const dims = native_shape.slice().reverse();
    for(const vector of [start, count, stride]) {
      if(vector !== undefined && (!array._isNDSequence(vector) || vector.length !== dims.length)) {
        throw new RangeError(lang.string(178));
      }
    }
    const limits = maxshape ? maxshape.slice().reverse() : dims;
    const shape = [], required = [];
    const ranges = dims.map((dim, axis) => {
      const first = start?.[axis] ?? 1, step = stride?.[axis] ?? 1, amount = count?.[axis] ?? Infinity;
      if(!Number.isSafeInteger(first) || first < 1 || !Number.isSafeInteger(step) || step < 1 ||
          (amount !== Infinity && (!Number.isSafeInteger(amount) || amount < 0))) {
        throw new RangeError(lang.string(178));
      }
      const number = amount === Infinity ? Math.max(0, Math.floor((dim - first) / step) + 1) : amount;
      const end = number ? first + (number - 1) * step : first - 1;
      if(!Number.isSafeInteger(end) || (limits[axis] !== null && end > limits[axis])) {
        throw new RangeError(lang.string(178));
      }
      shape.push(number);
      required.push(Math.max(dim, end));
      return [first - 1, end, step];
    });
    return { ranges: ranges.reverse(), shape, required: required.reverse() };
  }

  /**
   * Writes HDF5 values after checking the hyperslab size and any required extension.
   * @param {Object} codec h5wasm API.
   * @param {Object} entry Dataset.
   * @param {Array|TypedArray} values Flat column-major values.
   * @param {number[]} [start] MATLAB start vector.
   * @param {number[]} [count] MATLAB count vector.
   * @param {number[]} [stride] MATLAB stride vector.
   * @returns {boolean} Whether values were written.
   */
  _h5WriteData(codec, entry, values, start, count, stride) {
    const { array, lang } = this.jsl.inter;
    const native_shape = entry.shape;
    const selection = this._h5Selection(native_shape, start, count, stride, entry.metadata.maxshape);
    if(values.length !== array._countND(selection.shape)) throw new RangeError(lang.string(178));
    if(selection.required.some((size, axis) => size !== native_shape[axis]) && entry.resize(selection.required) < 0) {
      throw new Error(/* lang-fixed */ '@h5write: Could not extend the dataset');
    }
    if(!values.length) return true;
    const { type, size, vlen } = entry.metadata;
    if(type === 3 && vlen) {
      this._h5WriteStrings(codec.Module, entry, values, selection);
    } else {
      if(type === 0 && size === 8 && typeof values[0] === 'number') values = Array.from(values, value => {
        if(!Number.isSafeInteger(value)) throw new RangeError(lang.string(178));
        return BigInt(value);
      });
      entry.write_slice(selection.ranges, values);
    }
    return true;
  }

  /**
   * Writes a hyperslab of UTF-8 strings through the h5wasm WASM binding.
   * @param {Object} module h5wasm WASM module.
   * @param {Object} entry Dataset.
   * @param {string[]} values Column-major strings.
   * @param {Object} selection Validated hyperslab.
   * @returns {void}
   */
  _h5WriteStrings(module, entry, values, selection) {
    const { lang } = this.jsl.inter;
    if(!Array.isArray(values) || values.some(value => value.includes('\0'))) throw new TypeError(lang.string(178));
    const encoder = new TextEncoder();
    const strings = values.map(value => encoder.encode(value));
    const pointer_size = Uint32Array.BYTES_PER_ELEMENT;
    const table_size = values.length * pointer_size;
    const size = strings.reduce((total, value) => total + value.length + 1, table_size);
    const buffer = module._malloc(size);
    if(!buffer) throw new Error(/* lang-fixed */ '@h5write: Could not allocate string data');
    try {
      const pointers = new DataView(module.HEAPU8.buffer, buffer, table_size);
      let offset = buffer + table_size;
      strings.forEach((value, index) => {
        pointers.setUint32(index * pointer_size, offset, true);
        module.HEAPU8.set(value, offset);
        offset += value.length;
        module.HEAPU8[offset++] = 0;
      });
      const count = selection.shape.slice().reverse().map(BigInt);
      const start = selection.ranges.map(range => BigInt(range[0]));
      const stride = selection.ranges.map(range => BigInt(range[2]));
      if(module.set_dataset_data(entry.file_id, entry.path, count, start, stride, BigInt(buffer)) < 0) {
        throw new Error(/* lang-fixed */ '@h5write: Could not write string data');
      }
    } finally {
      module._free(buffer);
    }
  }

  /**
   * Flattens workspace values in MATLAB column-major order.
   * @param {*} data Input data.
   * @returns {Object} Shape and flat values.
   */
  _scienceArrayData(data) {
    const { array } = this.jsl.inter;
    const shape = array._shapeND(data);
    const indexes = Array(shape.length);
    const count = shape.length ? array._countND(shape) : 1;
    const values = Array.from({ length: count }, (_, index) => {
      for(let d = 0; d < shape.length; d++) {
        indexes[d] = index % shape[d];
        index = Math.floor(index / shape[d]);
      }
      return array._readND(data, indexes, shape.length);
    });
    return { shape, values };
  }

  /**
   * Converts flat workspace values to the types accepted by h5wasm.
   * @param {*} data Input data.
   * @returns {Object} Shape, typed values and dtype.
   */
  _h5Input(data) {
    const { lang } = this.jsl.inter;
    const { shape, values } = this._scienceArrayData(data);
    const Type = mat_numeric.has(data?.constructor) ? data.constructor :
      values.length && values.every(value => typeof value === 'string') ? Array :
      values.some(value => typeof value === 'bigint') ? BigInt64Array : Float64Array;
    if(values.some(value => typeof value !== (Type === Array ? 'string' : Type === BigInt64Array ||
      Type === BigUint64Array ? 'bigint' : 'number'))) throw new TypeError(lang.string(178));
    const definition = Object.values(h5_types).find(([, type]) => type === Type);
    return { shape, dtype: definition[0], values: Type.from(values) };
  }

  /**
   * Reconstructs values from native HDF5 row-major data into reversed MATLAB dimensions.
   * @param {*} data h5wasm data.
   * @param {number[]|null} native_shape Native dimensions.
   * @param {Function} [convert] Optional conversion per element.
   * @returns {*} Scalar or nested MATLAB-compatible values.
   */
  _h5Output(data, native_shape, convert = value => value) {
    if(data === null || !native_shape) return data;
    if(!native_shape.length) return convert(data);
    const shape = native_shape.slice().reverse();
    return this.jsl.inter.array._buildND(shape, indices => {
      let offset = 0, step = 1;
      for(let axis = 0; axis < shape.length; axis++) {
        offset += indices[axis] * step;
        step *= shape[axis];
      }
      return convert(data[offset]);
    });
  }

  /**
   * Formats HDF5 dataspace metadata for workspace inspection.
   * @param {Object} metadata h5wasm metadata.
   * @returns {Object} Size, maximum size and dataspace class.
   */
  _h5Dataspace(metadata) {
    const { shape, maxshape } = metadata;
    return { Size: shape?.slice().reverse() ?? [],
      MaxSize: maxshape?.slice().reverse().map(value => value === null || !Number.isSafeInteger(value) ? Infinity : value) ?? [],
      Type: !shape ? 'null' : shape.length ? 'simple' : 'scalar' };
  }

  /**
   * Formats HDF5 datatype metadata for workspace inspection.
   * @param {Object} metadata h5wasm metadata.
   * @param {*} dtype h5wasm dtype.
   * @returns {Object} Datatype description.
   */
  _h5Datatype(metadata, dtype) {
    return { Class: h5_classes[metadata.type], Type: dtype, Size: metadata.size,
      Members: metadata.compound_type?.members ?? metadata.enum_type?.members, VariableLength: metadata.vlen };
  }

  /**
   * Opens a MAT file for named variable and metadata access.
   * @param {string} file_path MAT file path.
   * @param {Object} [options] Set Writable to allow edits, Compression for writes, or Version to create a new v7.3 file.
   * @returns {Object} A handle with who, whos, size, read, and write methods.
   */
  matfile(file_path, options = {}) {
    const path = this._sciencePath(file_path);
    const { Writable = false, Compression = true, Version } = options;
    if(Version !== undefined && !['7.3', '7', '6'].includes(Version)) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
    const read = async (legacy, hdf5) => {
      const source = await this._matReadSource(path);
      return this._isMat73(source.header) ? this._withHdf5(path, 'read', hdf5, source) :
        this._withMatFile(path, 'read', legacy, await this._matSourceBytes(source));
    };
    const whos = (...names) => read((wasm, file) => this._matVariables(wasm, file, names.flat()),
      (codec, file) => this._mat73Variables(codec, file, names.flat()));
    return Object.freeze({
      who: async (...names) => (await whos(...names)).map(variable => variable.name),
      whos,
      size: async (name, dim) => {
        const [variable] = await whos(name);
        if(!variable) throw new Error(/* lang-fixed */ '@matfile: Unknown variable ' + name);
        if(dim === undefined) return variable.size;
        if(!Number.isInteger(dim) || dim < 1) throw new RangeError(this.jsl.inter.lang.string(178));
        return variable.size[dim - 1] ?? 1;
      },
      read: (name, selection) => read((wasm, file) => {
        if(selection !== undefined) throw new Error(/* lang-fixed */ '@matfile: Indexed selections require MAT v7.3');
        return this._matReadVariable(wasm, file, name);
      }, (codec, file) => this._mat73Decode(codec, file, this._mat73Entry(file, name), selection)),
      write: async (name, value, selection) => {
        if(!Writable) throw new Error(/* lang-fixed */ '@matfile: The MAT file is read-only');
        const { env, execution } = this.jsl.inter;
        if(selection !== undefined && typeof env.updateHdf5Range === 'function') {
          const signal = execution?.signal?.();
          signal?.throwIfAborted();
          const updated = await env.updateHdf5Range(path, (codec, filename, header) => {
            signal?.throwIfAborted();
            if(!this._isMat73(header)) throw new Error(/* lang-fixed */ '@matfile: Indexed selections require MAT v7.3');
            this._withOpenHdf5File(codec, filename, 'a', (_, file) =>
              this._mat73WriteSelection(codec, this._mat73Entry(file, name), value, selection));
            signal?.throwIfAborted();
          }, signal);
          if(updated !== false) return true;
        }
        const bytes = await this._scienceSnapshot(path);
        if(this._isMat73(bytes) || !bytes && Version === '7.3') {
          return this._matWrite73(path, { [name]: value }, Compression, true, bytes, selection);
        }
        if(selection !== undefined) throw new Error(/* lang-fixed */ '@matfile: Indexed selections require MAT v7.3');
        return this._matWriteWorkspace(path, { [name]: value }, Version !== '6' && Compression, true);
      }
    });
  }

  /**
   * Detects MAT Level 5 and v7.3 headers without depending on the filename extension.
   * @param {Uint8Array} bytes Data read from disk.
   * @returns {boolean} Whether the input has a MATLAB binary header.
   */
  _isMatFile(bytes) {
    if(!bytes || typeof bytes === 'string' || bytes.length < 128) return false;
    const little = bytes[126] === 73 && bytes[127] === 77;
    const big = bytes[126] === 77 && bytes[127] === 73;
    return little && bytes[124] === 0 && (bytes[125] === 1 || bytes[125] === 2) ||
      big && bytes[125] === 0 && (bytes[124] === 1 || bytes[124] === 2);
  }

  /**
   * Tests the version in the binary MAT header.
   * @param {Uint8Array} bytes File snapshot.
   * @returns {boolean} Whether the file uses v7.3.
   */
  _isMat73(bytes) {
    return this._isMatFile(bytes) && (bytes[124] === 2 || bytes[125] === 2);
  }

  /**
   * Reads a MAT header without copying the complete file when the host exposes slices.
   * @param {string} path File path.
   * @returns {Promise<Object>} Header and file source.
   */
  async _matReadSource(path) {
    const { env } = this.jsl.inter;
    if(typeof env.readScientificFileHeader === 'function') {
      return { path, header: await env.readScientificFileHeader(path, 128) };
    }
    if(typeof env.openScientificFileBlob === 'function') {
      const blob = await env.openScientificFileBlob(path);
      return { blob, header: new Uint8Array(await blob.slice(0, 128).arrayBuffer()) };
    }
    const bytes = await this._scienceSnapshot(path);
    return { bytes, header: bytes };
  }

  /**
   * Materializes the original MAT file from a workspace path, browser Blob, or byte array.
   * @param {Object} source Available path, Blob, or file bytes.
   * @returns {Promise<Uint8Array|undefined>} Complete source bytes for legacy formats.
   */
  async _matSourceBytes({ path, blob, bytes }) {
    if(path !== undefined) return this._scienceSnapshot(path);
    return blob ? new Uint8Array(await blob.arrayBuffer()) : bytes;
  }

  /**
   * Gets the current scientific file bytes, including changes made by other browser workspaces.
   * @param {string} path Absolute file path.
   * @returns {Promise<Uint8Array|undefined>} File bytes when present.
   */
  async _scienceSnapshot(path) {
    const { env } = this.jsl.inter;
    return typeof env.readScientificFileSnapshot === 'function' ? env.readScientificFileSnapshot(path) :
      env.checkFile(path) ? env.readFileSync(path) : undefined;
  }

  /**
   * Reads selected MAT variables as a workspace dictionary.
   * @param {string} path File path.
   * @param {string[]} names Selected names, or all when empty.
   * @param {Object} source Header and file source from the workspace loader.
   * @returns {Promise<Object>} Decoded variables.
   */
  async _matReadWorkspace(path, names, source) {
    if(this._isMat73(source.header)) return this._withHdf5(path, 'read', (codec, file) =>
      Object.fromEntries(this._mat73Names(file, names).map(name => [name, this._mat73Decode(codec, file, file.get(name))])), source);
    return this._withMatFile(path, 'read', (wasm, file) => {
      const variables = this._matVariables(wasm, file, names);
      return Object.fromEntries(variables.map(({ name }) => [name, this._matReadVariable(wasm, file, name)]));
    }, await this._matSourceBytes(source));
  }

  /**
   * Lists MAT v7.3 root variables, excluding internal HDF5 groups.
   * @param {Object} file Open HDF5 file.
   * @param {string[]} names Requested names, or an empty list for all.
   * @returns {string[]} Variable names.
   */
  _mat73Names(file, names) {
    const filter = new Set(names);
    return file.keys().filter(name => !name.startsWith('#') && (!filter.size || filter.has(name)));
  }

  /**
   * Looks up a named MATLAB variable at the root of the file.
   * @param {Object} file Open HDF5 file.
   * @param {string} name Variable name.
   * @returns {Object} HDF5 dataset or group.
   */
  _mat73Entry(file, name) {
    if(typeof name !== 'string' || name.startsWith('#') || !file.keys().includes(name)) {
      throw new Error(/* lang-fixed */ '@matfile: Unknown variable ' + name);
    }
    return file.get(name);
  }

  /**
   * Inspects v7.3 datasets and distinguishes scalar structs from struct arrays.
   * @param {Object} codec h5wasm API.
   * @param {Object} entry HDF5 dataset or group.
   * @returns {Object} MATLAB class, shape, and storage metadata.
   */
  _mat73Info(codec, entry) {
    const attrs = entry.attrs;
    const class_name = attrs.MATLAB_class?.value;
    const empty = Boolean(attrs.MATLAB_empty?.value);
    let shape, fields, field_refs, sparse, object, enumeration;
    const group = entry instanceof codec.Group;
    if(group && attrs.MATLAB_sparse) {
      const rows = Number(attrs.MATLAB_sparse.value);
      const pointers = entry.get('jc'), indices = entry.get('ir'), data = entry.get('data');
      if(!Number.isSafeInteger(rows) || rows < 0 || !(pointers instanceof codec.Dataset) ||
          pointers.shape?.length !== 1 || pointers.shape[0] < 1 ||
          indices && (!(indices instanceof codec.Dataset) || indices.shape?.length !== 1) ||
          data && (!(data instanceof codec.Dataset) || data.shape?.length !== 1)) {
        throw new RangeError(/* lang-fixed */ '@matfile: Invalid MATLAB sparse dimensions');
      }
      shape = [rows, pointers.shape[0] - 1];
      sparse = { pointers, indices, data };
    } else if(group) {
      fields = entry.keys().map(name => [name, entry.get(name)]);
      const tag = fields.find(([name]) => name === 'EnumerationInstanceTag')?.[1];
      const indices = fields.find(([name]) => name === 'ValueIndices')?.[1];
      if(tag instanceof codec.Dataset && tag.value?.[0] === 0xDD000000 && indices instanceof codec.Dataset) {
        enumeration = indices;
      }
      const field = fields.find(([, child]) => child instanceof codec.Dataset && child.metadata.type === 7 &&
        !Object.hasOwn(child.attrs, 'MATLAB_class'));
      field_refs = Boolean(field);
      if(enumeration) {
        shape = enumeration.attrs.MATLAB_empty?.value ? Array.from(enumeration.value, Number) :
          enumeration.shape.slice().reverse();
      } else {
        shape = field ? field[1].shape.slice().reverse() : [1, 1];
      }
    } else if(attrs.MATLAB_object_decode?.value === 3) {
      object = this._mat73ObjectDescriptor(entry.value);
      shape = object.shape;
    } else {
      shape = empty ? Array.from(entry.value, Number) : entry.shape?.slice().reverse() ?? [0, 0];
      if(empty && class_name === 'struct') fields = [];
    }
    const dataset = sparse?.data ?? (group ? undefined : entry);
    const members = dataset?.metadata.compound_type?.members;
    const real = members?.findIndex(member => member.name === 'real') ?? -1;
    const imaginary = members?.findIndex(member => member.name === 'imag') ?? -1;
    return { class_name, empty, shape, fields, field_refs, sparse, object, enumeration, real, imaginary,
      complex: real >= 0 && imaginary >= 0, global: Boolean(attrs.MATLAB_global?.value) };
  }

  /**
   * Maps MAT v7.3 metadata to the workspace variable listing.
   * @param {Object} codec h5wasm API.
   * @param {Object} file Open HDF5 file.
   * @param {string[]} names Requested variable names.
   * @returns {Object[]} Variable metadata.
   */
  _mat73Variables(codec, file, names) {
    return this._mat73Names(file, names).map(name => {
      const entry = file.get(name);
      const info = this._mat73Info(codec, entry);
      const { shape, class_name, complex, global, empty, sparse } = info;
      if(sparse) {
        const bytes = Object.values(sparse).reduce((sum, dataset) => dataset ? sum + dataset.shape[0] * dataset.metadata.size : sum, 0);
        return { name, size: shape, class: class_name, complex, global, bytes, sparse: true };
      }
      const bytes = !empty && entry instanceof codec.Dataset ?
        this.jsl.inter.array._countND(entry.shape ?? []) * entry.metadata.size : 0;
      const decoded = info.object && (class_name === 'string' || class_name === 'categorical' ||
        mat_time_classes.has(class_name) || mat_tabular_classes.has(class_name)) ?
        this._mat73ReadObject(codec, file, info.object, 0) : undefined;
      const size = this._mat_types.get(decoded)?.shape ?? shape;
      return { name, size, class: class_name, complex, global, bytes };
    });
  }

  /**
   * Reads the shape and object IDs from a MATLAB class object descriptor.
   * @param {Uint32Array} words Serialized descriptor.
   * @returns {Object} Logical array dimensions, object IDs and class ID.
   */
  _mat73ObjectDescriptor(words) {
    const rank = words?.[1];
    if(!(words instanceof Uint32Array) || words[0] !== 0xDD000000 || rank < 2 || rank > words.length - 3) {
      throw new RangeError(/* lang-fixed */ '@matfile: Invalid MATLAB object descriptor');
    }
    const shape = Array.from(words.subarray(2, 2 + rank));
    const ids = words.subarray(2 + rank, -1);
    if(this.jsl.inter.array._countND(shape) !== ids.length) {
      throw new RangeError(/* lang-fixed */ '@matfile: Invalid MATLAB object dimensions');
    }
    return { shape, ids, class_id: words[words.length - 1] };
  }

  /**
   * Parses the MATLAB class object subsystem once per open file.
   * The FileWrapper layout is described by matio's MCOS reader.
   * @param {Object} codec h5wasm API.
   * @param {Object} file Open HDF5 file.
   * @param {Object} [wrapper] Saved FileWrapper dataset when replacing its original link.
   * @returns {Object} Subsystem records, property references and decoded objects.
   */
  _mat73ObjectSubsystem(codec, file, wrapper = file.get('/#subsystem#/MCOS')) {
    const cached = this._mat73_object_files.get(file);
    if(cached) return cached;
    const invalid = () => new Error(/* lang-fixed */ '@matfile: Invalid MATLAB class object subsystem');
    if(!(wrapper instanceof codec.Dataset) || wrapper.metadata.type !== 7) throw invalid();
    const refs = wrapper.value;
    const dereference = ref => ref?.ref_data.some(Boolean) ? file.dereference(ref) : undefined;
    const bytes = dereference(refs[0])?.value;
    if(!(bytes instanceof Uint8Array) || bytes.length < 40) throw invalid();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const little_endian = view.getUint32(0, true) <= 4;
    const read = offset => view.getUint32(offset, little_endian);
    const version = read(0);
    if(version < 2 || version > 4) {
      throw new Error(/* lang-fixed */ '@matfile: Unsupported MATLAB class object subsystem version ' + version);
    }
    const offsets = Array.from({ length: 6 }, (_, index) => read(8 + index * 4));
    if(offsets[0] < 40 || offsets.some((offset, index) =>
      offset % 4 || offset > bytes.length || (index && offset < offsets[index - 1]))) throw invalid();
    const names = [undefined];
    const decoder = new TextDecoder();
    const name_count = read(4);
    let position = 40;
    for(let i = 0; i < name_count; i++) {
      const end = bytes.indexOf(0, position);
      if(end < position || end >= offsets[0]) throw invalid();
      names.push(decoder.decode(bytes.subarray(position, end)));
      position = end + 1;
    }
    const rows = (start, end, width) => {
      const length = offsets[end] - offsets[start];
      if(length % (4 * width)) throw invalid();
      return Array.from({ length: length / (4 * width) }, (_, index) =>
        Array.from({ length: width }, (_, column) => read(offsets[start] + 4 * (index * width + column))));
    };
    const records = (region, width) => {
      const start = offsets[region], end = offsets[region + 1];
      const result = [];
      for(let offset = start; offset < end;) {
        const count = read(offset);
        offset += 4;
        if(count > (end - offset) / (4 * width)) throw invalid();
        result.push(Array.from({ length: count }, (_, index) =>
          Array.from({ length: width }, (_, column) => read(offset + 4 * (index * width + column)))));
        offset += count * width * 4;
        offset += (offset - start) % 8;
        if(offset > end) throw invalid();
      }
      return result;
    };
    if(refs.length < version + 1) throw invalid();
    const defaults = dereference(refs[refs.length - 1]);
    const aliases = version >= 3 ? dereference(refs[refs.length - 2])?.value : undefined;
    const classes = rows(0, 1, 4);
    const objects = rows(2, 3, 6);
    const saved = records(1, 3);
    const regular = records(3, 3);
    const dynamic = records(4, 1);
    const trailing = [1, 2, 3][version - 2];
    const values = refs.slice(2, refs.length - trailing);
    const extra = bytes.subarray(offsets[5]);
    const extra_offsets = [read(32), read(36)].map(offset =>
      offset >= offsets[5] && offset <= bytes.length ? offset - offsets[5] : undefined);
    const state = { names, classes, objects, saved, regular, dynamic, values, aliases, little_endian, version, refs,
      extra_offsets, extra,
      defaults: defaults instanceof codec.Dataset && defaults.metadata.type === 7 ? defaults.value : undefined,
      dereference, cache: new Map(), strings: new Map(), invalid };
    this._mat73_object_files.set(file, state);
    return state;
  }

  /**
   * Returns the namespace-qualified name stored in a MATLAB class record.
   * @param {Object} state Parsed class object subsystem.
   * @param {number} id MATLAB class identifier.
   * @returns {string} Class name.
   */
  _mat73ObjectClassName({ names, classes, invalid }, id) {
    const record = classes[id];
    if(!record || !names[record[1]]) throw invalid();
    return [names[record[0]], names[record[1]]].filter(Boolean).join('.');
  }

  /**
   * Decodes the packed uint64 property of a MATLAB string array.
   * @param {Array} property Saved row vector.
   * @param {boolean} little_endian Byte order of the MATLAB subsystem.
   * @returns {*} String, null for a missing scalar, an array, or undefined for an unknown encoding.
   */
  _mat73String(property, little_endian) {
    const words = property?.[0];
    if(!Array.isArray(words) || words[0] !== 1n) return undefined;
    const invalid = () => new RangeError(/* lang-fixed */ '@matfile: Invalid MATLAB string array');
    const rank = Number(words[1]);
    if(!Number.isInteger(rank) || rank < 2 || rank > 64 || rank > words.length - 2) throw invalid();
    const start = rank + 2;
    const shape = words.slice(2, start).map(Number);
    const count = this.jsl.inter.array._countND(shape);
    if(count > words.length - start) throw invalid();
    const text_offset = start + count;
    const bytes = new Uint8Array((words.length - text_offset) * 8);
    const view = new DataView(bytes.buffer);
    for(let i = text_offset; i < words.length; i++) view.setBigUint64(8 * (i - text_offset), words[i], little_endian);
    let offset = 0;
    const values = Array.from({ length: count }, (_, index) => {
      const length = words[start + index];
      if(length === 0xFFFFFFFFFFFFFFFFn) return null;
      if(length > BigInt((bytes.length - offset) / 2)) throw invalid();
      const end = offset + Number(length) * 2;
      let value = '';
      for(let start = offset; start < end; start += 8192) {
        const size = Math.min(8192, end - start) / 2;
        const units = Array.from({ length: size }, (_, index) => view.getUint16(start + 2 * index, little_endian));
        value += String.fromCharCode(...units);
      }
      offset = end;
      return value;
    });
    if(count === 1 && rank === 2) return values[0];
    const result = this._h5Output(values, shape.slice().reverse());
    this._mat_types.set(result, { type: 1, shape });
    return result;
  }

  /**
   * Adds Luxon values to MATLAB time objects while retaining the stored properties.
   * @param {Object} result Saved MATLAB class name and properties.
   * @returns {void}
   */
  _mat73Time(result) {
    const { array, luxon } = this.jsl.inter;
    const { ClassName, Properties } = result;
    const shapeOf = value => this._mat_types.get(value)?.shape ?? [1, 1];
    const components = ClassName === 'calendarDuration' ?
      ['months', 'days', 'millis'].map(name => Properties.components?.[name]) :
      [ClassName === 'datetime' ? Properties.data : Properties.millis];
    if(components.some(value => value === undefined)) return;
    const shape = shapeOf(components.find(Array.isArray));
    if(components.some(value => Array.isArray(value) &&
        (shapeOf(value).length !== shape.length || shapeOf(value).some((size, axis) => size !== shape[axis])))) return;
    const map = convert => {
      if(components.every(value => !Array.isArray(value))) return convert(...components);
      return array._buildND(shape, indices => convert(...components.map(value =>
        Array.isArray(value) ? array._readND(value, indices, shape.length) : value)));
    };
    this._mat_types.set(result, { shape });
    result.Format = Properties.fmt;
    if(!luxon) return;
    if(ClassName === 'datetime') {
      const time_zone = Properties.tz ?? '';
      if(typeof time_zone !== 'string') return;
      result.TimeZone = time_zone;
      if(time_zone === 'UTCLeapSeconds' || Properties.TimeStandard || Properties.timeStandard) return;
      const zone = /^[+-]\d\d:\d\d$/.test(time_zone) ? 'UTC' + time_zone : time_zone || 'UTC';
      if(!luxon.DateTime.fromMillis(0, { zone }).isValid) return;
      const split = value => {
        const milliseconds = value?.isComplex ? value.re : value;
        const rounding_error = value?.isComplex ? value.im : 0;
        if(!Number.isFinite(milliseconds) || !Number.isFinite(rounding_error)) return [null, null];
        const whole = Math.floor(milliseconds);
        const fraction = milliseconds - whole + rounding_error;
        const carry = Math.floor(fraction);
        return [whole + carry, fraction - carry];
      };
      result.Values = map(value => {
        const [whole] = split(value);
        if(whole === null) return null;
        const date = luxon.DateTime.fromMillis(whole, { zone });
        return date.isValid ? date : null;
      });
      result.FractionalMilliseconds = map(value => split(value)[1]);
    } else if(ClassName === 'duration') {
      result.Values = map(millis => Number.isFinite(millis) ? luxon.Duration.fromMillis(millis) : null);
    } else {
      result.Values = map((months, days, milliseconds) => [months, days, milliseconds].every(Number.isFinite) ?
        luxon.Duration.fromObject({ months, days, milliseconds }) : null);
    }
  }

  /**
   * Resolves MATLAB categorical codes into labels while retaining the stored properties.
   * @param {Object} result Saved MATLAB class name and properties.
   * @returns {void}
   */
  _mat73Categorical(result) {
    const { array } = this.jsl.inter;
    const { categoryNames, codes, isOrdinal, isProtected } = result.Properties;
    const categories = typeof categoryNames === 'string' ? [categoryNames] :
      Array.isArray(categoryNames) ? categoryNames.flat() : undefined;
    const dimensions = Array.isArray(codes) ? this._mat_types.get(codes)?.shape : [1, 1];
    if(!categories || categories.some(name => typeof name !== 'string') || !dimensions ||
        !(typeof codes === 'number' || Array.isArray(codes))) return;
    const label = code => {
      if(!Number.isSafeInteger(code) || code < 0 || code > categories.length) {
        throw new RangeError(/* lang-fixed */ '@matfile: Invalid MATLAB categorical code');
      }
      return code === 0 ? null : categories[code - 1];
    };
    result.Values = Array.isArray(codes) ? array._buildND(dimensions, indices =>
      label(array._readND(codes, indices, dimensions.length))) : label(codes);
    result.Categories = categories;
    result.IsOrdinal = Boolean(isOrdinal);
    result.IsProtected = Boolean(isProtected);
    this._mat_types.set(result, { shape: dimensions });
  }

  /**
   * Exposes decoded MATLAB tables through the existing JSLAB table classes.
   * @param {Object} result Imported MATLAB table or timetable.
   * @returns {void}
   */
  _mat73Tabular(result) {
    const { table } = this.jsl.inter;
    const timetable = result.ClassName === 'timetable';
    const saved = timetable ? result.Properties.any : result.Properties;
    if(!saved) return;
    const rows = timetable ? saved.numRows : saved.nrows;
    const width = timetable ? saved.numVars : saved.nvars;
    if(![rows, width].every(size => Number.isSafeInteger(size) && size >= 0)) return;
    this._mat_types.set(result, { shape: [rows, width] });
    if(!table) return;

    const props = saved.props;
    const names = timetable ? (saved.useVarNamesOrig ? saved.varNamesOrig : saved.varNames) :
      (props?.useVariableNamesOriginal ? props.VariableNamesOriginal : saved.varnames);
    const dimensions = timetable ? (saved.useDimNamesOrig ? saved.dimNamesOrig : saved.dimNames) :
      (props?.useDimensionNamesOriginal ? props.DimensionNamesOriginal : props?.DimensionNames);
    const VariableNames = Array.isArray(names) ? names.flat() : [];
    const RowNames = !timetable && Array.isArray(saved.rownames) ? saved.rownames.flat() : [];
    const valid_names = list => list.every(name => typeof name === 'string' && name && name === name.trim()) &&
      new Set(list).size === list.length;
    if(VariableNames.length !== width || !valid_names(VariableNames) ||
        RowNames.length && (RowNames.length !== rows || !valid_names(RowNames))) return;

    const data = Array.isArray(saved.data) ? saved.data.flat() : [];
    if(data.length !== width) return;
    const columns = data.map(value => {
      const class_name = value?.ClassName;
      const values = class_name === 'categorical' || mat_time_classes.has(class_name) ? value.Values : value;
      if(Array.isArray(values)) return values;
      if(this.jsl.inter.format.isTypedArray(values)) return Array.from(values);
      return rows === 1 && values !== undefined ? [values] : undefined;
    });
    if(columns.some(column => column?.length !== rows)) return;
    const options = { VariableNames };
    if(RowNames.length) options.RowNames = RowNames;
    if(Array.isArray(dimensions)) result.DimensionNames = dimensions.flat();
    if(timetable) {
      const times = this._mat73TimetableTimes(saved.rowTimes, rows);
      if(times?.length !== rows) return;
      options.RowTimesName = result.DimensionNames?.[0];
      result.Values = new table.Timetable(this.jsl, times, columns, options);
    } else {
      result.Values = new table.Table(this.jsl, columns, options, rows);
    }
  }

  /**
   * Reads explicit timetable row times or expands a regular timetable's time steps.
   * @param {Object} saved Serialized row times or origin and time step.
   * @param {number} count Number of rows.
   * @returns {Array|undefined} Row times when the encoding is understood.
   */
  _mat73TimetableTimes(saved, count) {
    if(!count) return [];
    if(saved && Object.hasOwn(saved, 'Values')) {
      return Array.isArray(saved.Values) ? saved.Values.flat() : [saved.Values];
    }
    const origin = saved?.origin?.Values;
    const step = saved?.stepSize?.Values;
    if(!origin?.isValid || !step?.isValid || typeof origin.plus !== 'function' || typeof step.mapUnits !== 'function') return;
    return Array.from({ length: count }, (_, index) => index ? origin.plus(step.mapUnits(value => value * index)) : origin);
  }

  /**
   * Exposes MATLAB containers.Map entries with their original primitive key types.
   * @param {Object} result Imported MATLAB containers.Map.
   * @returns {void}
   */
  _mat73Map(result) {
    const saved = result.Properties.serialization;
    if(!Array.isArray(saved?.keys) || !Array.isArray(saved?.values)) return;
    const keys = saved.keys.flat(), values = saved.values.flat();
    if(keys.length !== values.length || new Set(keys).size !== keys.length ||
        keys.some(key => !['string', 'number', 'bigint'].includes(typeof key))) return;
    result.Values = new Map(keys.map((key, index) => [key, values[index]]));
    result.KeyType = saved.keyType;
    result.ValueType = saved.valueType;
    result.UniformValues = saved.uniformity;
  }

  /**
   * Decodes MATLAB enumeration names, properties and optional backing classes.
   * @param {Object} codec h5wasm API.
   * @param {Object} file Open HDF5 file.
   * @param {Object} info Enumeration group metadata.
   * @param {number} depth Container depth.
   * @returns {*} One member or a MATLAB-shaped array of members.
   */
  _mat73ReadEnumeration(codec, file, { fields, shape, enumeration }, depth) {
    const state = this._mat73ObjectSubsystem(codec, file);
    const { names, dereference, invalid } = state;
    const by_name = new Map(fields);
    const data = name => by_name.get(name)?.value;
    const class_id = data('ClassName')?.[0];
    const class_name = this._mat73ObjectClassName(state, class_id);
    const class_alias = names[state.aliases?.[class_id]];
    const builtin_id = data('BuiltinClassName')?.[0];
    const builtin = builtin_id ? this._mat73ObjectClassName(state, builtin_id) : undefined;
    const indices = enumeration.attrs.MATLAB_empty?.value ? [] : enumeration.value;
    const name_ids = data('ValueNames');
    const value_entry = by_name.get('Values');
    const refs = value_entry?.attrs.MATLAB_empty?.value ? [] : value_entry?.value;
    if(!indices || !name_ids || !refs || indices.length !== this.jsl.inter.array._countND(shape)) throw invalid();
    const members = Array.from(indices, (index, position) => {
      const name = names[name_ids[name_ids.length === indices.length ? position : index]];
      if(!name || (refs.length && index >= refs.length)) throw invalid();
      const ref = dereference(refs[index]);
      const value = ref ? this._mat73Decode(codec, file, ref, undefined, depth + 1, false, true) : null;
      const member = { ClassName: class_name, Name: name, Properties: value?.Properties ?? null };
      if(builtin) member.BuiltinClassName = builtin;
      if(class_alias) member.ClassAlias = class_alias;
      this._mat73_objects.set(member, { enumeration: true, shape: [1, 1], backing: value });
      return member;
    });
    if(members.length === 1 && shape.length === 2) return members[0];
    const result = this._h5Output(members, shape.slice().reverse());
    this._mat73_objects.set(result, { enumeration: true, shape, class_name, class_alias, builtin });
    return result;
  }

  /**
   * Exposes saved MATLAB objects as class names and property values.
   * @param {Object} codec h5wasm API.
   * @param {Object} file Open HDF5 file.
   * @param {Object} descriptor Class and object IDs with logical dimensions.
   * @param {number} depth Container depth.
   * @param {Function} [string_loaded] Captures the original class of a decoded MATLAB string.
   * @returns {*} One object or a MATLAB-shaped array of objects.
   */
  _mat73ReadObject(codec, file, { shape, ids, class_id }, depth, string_loaded) {
    const state = this._mat73ObjectSubsystem(codec, file);
    const { names, objects, saved, regular, dynamic, values, defaults, aliases, little_endian, dereference, cache, strings,
      invalid } = state;
    const readObject = (id, level) => {
      if(!id) return null;
      if(cache.has(id)) return cache.get(id);
      if(level > 64 || !objects[id]) throw invalid();
      const [class_index, , , saved_id, regular_id, dynamic_id] = objects[id];
      const result = { ClassName: this._mat73ObjectClassName(state, class_index), Properties: {} };
      const alias = names[aliases?.[class_index]];
      if(alias) result.ClassAlias = alias;
      cache.set(id, result);
      const metadata = { shape: [1, 1], save_object: Boolean(saved_id), inline: new Map() };
      this._mat73_objects.set(result, metadata);
      try {
        const defaults_entry = dereference(defaults?.[class_index]);
        const props = defaults_entry?.attrs.MATLAB_class?.value === 'struct' &&
          !defaults_entry.attrs.MATLAB_empty?.value ?
          this._mat73Decode(codec, file, defaults_entry, undefined, level + 1, false, true) : {};
        const slots = new Map(this._mat73_string_slots.get(props));
        const records = saved_id ? saved[saved_id] : regular[regular_id];
        if((saved_id || regular_id) && !records) throw invalid();
        const entries = (records ?? []).map(([name, type, value]) => {
          if(!names[name] || type > 2 || (type === 0 && !names[value]) ||
              (type === 1 && value >= values.length)) throw invalid();
          const entry = type === 1 ? dereference(values[value]) : undefined;
          const key = names[name];
          slots.delete(key);
          const decoded = type === 0 ? names[value] : type === 2 ? value :
            entry ? this._mat73Decode(codec, file, entry, undefined, level + 1, false, true, source => slots.set(key, source)) : [];
          if(type !== 1) metadata.inline.set(key, { type, value: decoded });
          return [key, decoded];
        });
        Object.defineProperties(result.Properties, Object.getOwnPropertyDescriptors({ ...props, ...Object.fromEntries(entries) }));
        if(slots.size) this._mat73_string_slots.set(result.Properties, slots);
        if(dynamic_id && dynamic.length) {
          if(!dynamic[dynamic_id]) throw invalid();
          if(dynamic[dynamic_id].length) {
            result.DynamicProperties = dynamic[dynamic_id].map(([dependency]) => readObject(dependency, level + 1));
          }
        }
        if(result.ClassName === 'string') {
          const converted = this._mat73String(result.Properties.any, little_endian);
          if(converted !== undefined) {
            strings.set(id, result);
            if(Array.isArray(converted)) this._mat73_string_arrays.set(converted, result);
            cache.set(id, converted);
            return converted;
          }
        }
        if(mat_time_classes.has(result.ClassName)) this._mat73Time(result);
        else if(result.ClassName === 'categorical') this._mat73Categorical(result);
        else if(mat_tabular_classes.has(result.ClassName)) this._mat73Tabular(result);
        else if(result.ClassName === 'containers.Map') this._mat73Map(result);
      } catch(error) {
        cache.delete(id);
        throw error;
      }
      return result;
    };
    const name = this._mat73ObjectClassName(state, class_id);
    if(ids.length === 1 && shape.length === 2) {
      const value = readObject(ids[0], depth);
      if(strings.has(ids[0])) string_loaded?.(strings.get(ids[0]));
      return value;
    }
    const result = ids.length ? this._h5Output(ids, shape.slice().reverse(), id => readObject(id, depth)) :
      { ClassName: name, Properties: null, Size: shape };
    if(!ids.length && names[aliases?.[class_id]]) result.ClassAlias = names[aliases[class_id]];
    this._mat73_objects.set(result, { shape, class_name: name });
    return result;
  }

  /**
   * Decodes MAT v7.3 arrays and follows references used by cells and structs.
   * @param {Object} codec h5wasm API.
   * @param {Object} file Open HDF5 file.
   * @param {Object} entry HDF5 dataset or group.
   * @param {Object} [selection] MATLAB Start, Count and Stride vectors.
   * @param {number} [depth=0] Container depth.
   * @param {boolean} [preserve_types=false] Retain scalar array types when copying a variable.
   * @param {boolean} [object_storage=false] Interpret untagged object descriptors inside subsystem properties.
   * @param {Function} [string_loaded] Captures the original class of a directly decoded MATLAB string.
   * @returns {*} Value in workspace form.
   */
  _mat73Decode(codec, file, entry, selection, depth = 0, preserve_types = false, object_storage = false, string_loaded) {
    const { array, env, lang } = this.jsl.inter;
    if(depth > 64 || !entry) throw new RangeError(lang.string(178));
    const info = this._mat73Info(codec, entry);
    const { class_name, empty, complex, fields, field_refs } = info;
    let descriptor = info.object;
    if(!descriptor && object_storage && entry instanceof codec.Dataset && entry.shape?.length === 2 &&
        entry.shape[0] === 1 && entry.shape[1] >= 5 && (class_name === 'uint32' || !class_name) &&
        entry.metadata.type === 0 && entry.metadata.size === 4) {
      const data = entry.value;
      if(data[0] === 0xDD000000) descriptor = this._mat73ObjectDescriptor(data);
    }
    if(descriptor || info.enumeration) {
      if(selection) throw new Error(/* lang-fixed */ '@matfile: Indexed access requires a dense numeric or logical variable');
      return descriptor ? this._mat73ReadObject(codec, file, descriptor, depth, string_loaded) :
        this._mat73ReadEnumeration(codec, file, info, depth);
    }
    const type = class_name === 'logical' ? 9 : class_name === 'canonical empty' ? 6 : mat_classes.indexOf(class_name);
    const Type = mat_numeric_class.get(type);
    if(!Type && ![1, 2, 4].includes(type)) {
      throw new Error(/* lang-fixed */ '@matfile: Unsupported MATLAB class ' + class_name);
    }
    if(selection && (empty || !Type || info.sparse)) {
      throw new Error(/* lang-fixed */ '@matfile: Indexed access requires a dense numeric or logical variable');
    }
    if(info.sparse) return this._mat73ReadSparse(info, Type);
    const slab = selection && this._h5Selection(entry.shape, selection.Start, selection.Count, selection.Stride);
    const shape = slab ? slab.shape : info.shape;
    const count = array._countND(shape);
    const logical = class_name === 'logical';
    const wrap = result => {
      if(Array.isArray(result)) this._mat_types.set(result, { type, Type, shape, complex, logical });
      return result;
    };
    const assemble = (values, convert, scalar = true) => scalar && count === 1 ? convert(values[0]) :
      wrap(this._h5Output(values, shape.slice().reverse(), convert));
    if(!count) return type === 4 ? '' : wrap(array._buildND(shape, () => undefined));
    const decode = (child, on_string) => this._mat73Decode(codec, file, child, undefined, depth + 1,
      preserve_types, object_storage, on_string);
    const dereference = (ref, on_string) => ref.ref_data.some(Boolean) ? decode(file.dereference(ref), on_string) :
      array._buildND([0, 0], () => undefined);
    const container = read => {
      const slots = new Map();
      const result = read((key, source) => slots.set(key, source));
      if(slots.size) this._mat73_string_slots.set(result, slots);
      return result;
    };
    if(type === 2) {
      if(!field_refs) return container(remember => Object.fromEntries(fields.map(([name, child]) =>
        [name, decode(child, source => remember(name, source))])));
      const columns = fields.map(([name, child]) => [name, child.value]);
      return assemble(Array.from({ length: count }, (_, index) => index), index =>
        container(remember => Object.fromEntries(columns.map(([name, values]) =>
          [name, dereference(values[index], source => remember(name, source))]))));
    }
    const values = slab ? entry.slice(slab.ranges) : entry.value;
    if(type === 1) return container(remember => assemble(
      Array.from({ length: count }, (_, index) => index),
      index => dereference(values[index], source => remember(index, source)), false));
    if(type === 4) {
      const [rows, columns] = shape;
      const lines = Array.from({ length: rows }, (_, row) => {
        let text = '';
        for(let column = 0; column < columns; column++) text += String.fromCodePoint(Number(values[column * rows + row]));
        return text;
      });
      return rows === 1 ? lines[0] : wrap(lines);
    }
    return assemble(values, logical ? Boolean : complex ? value =>
      env.math.complex(value[info.real], value[info.imaginary]) : value => value, !preserve_types);
  }

  /**
   * Validates MATLAB and math.js compressed-column pointers and row indices.
   * @param {number[]} size Matrix dimensions in rows and columns.
   * @param {ArrayLike<number|bigint>} ptr Column start pointers.
   * @param {ArrayLike<number|bigint>} index Stored row indices.
   * @param {number} value_count Number of stored data values.
   * @returns {number} Number of entries addressed by the final column pointer.
   */
  _mat73SparseCount(size, ptr, index, value_count) {
    const [rows, columns] = size;
    const invalid = () => new RangeError(/* lang-fixed */ '@matfile: Invalid sparse matrix storage');
    if(size.length !== 2 || !size.every(n => Number.isSafeInteger(n) && n >= 0) || ptr.length !== columns + 1 || ptr[0] !== 0) {
      throw invalid();
    }
    const count = ptr[columns];
    if(!Number.isSafeInteger(count) || count < 0 || count > value_count || count > index.length) throw invalid();
    for(let column = 1; column <= columns; column++) {
      const start = ptr[column - 1], end = ptr[column];
      if(!Number.isSafeInteger(end) || end < start || end > count) throw invalid();
      let last = -1;
      for(let i = start; i < end; i++) {
        if(!Number.isSafeInteger(index[i]) || index[i] <= last || index[i] >= rows) throw invalid();
        last = index[i];
      }
    }
    return count;
  }

  /**
   * Reads a MAT v7.3 compressed-column matrix using the existing math.js representation.
   * @param {Object} info Sparse group metadata and HDF5 datasets.
   * @param {Function} Type Typed-array constructor for the stored values.
   * @returns {Object} math.js sparse matrix.
   */
  _mat73ReadSparse(info, Type) {
    const { math } = this.jsl.inter.env;
    const { shape, sparse, class_name, complex, real, imaginary } = info;
    const ptr = Array.from(sparse.pointers.value, Number);
    const index = Array.from(sparse.indices?.value ?? [], Number);
    const count = this._mat73SparseCount(shape, ptr, index, sparse.data?.shape[0] ?? 0);
    const logical = class_name === 'logical';
    const data = sparse.data?.value ?? [];
    const values = Array.from({ length: count }, (_, i) => logical ? Boolean(data[i]) : complex ?
      math.complex(data[i][real], data[i][imaginary]) : data[i]);
    const matrix = math.SparseMatrix.fromJSON({ size: shape, ptr, index: index.slice(0, count), values });
    this._mat_types.set(matrix, { Type, logical, complex });
    return matrix;
  }

  /**
   * Writes a new MATLAB v7.3 file or edits an existing private snapshot.
   * @param {string} path File path.
   * @param {Object} variables Named values to write.
   * @param {boolean} compressed Enable deflate for suitable datasets.
   * @param {boolean} [update=false] Preserve other variables.
   * @param {Uint8Array} [bytes] Source snapshot.
   * @param {Object} [selection] MATLAB Start, Count and Stride vectors for one variable.
   * @returns {Promise<boolean>} Whether the snapshot was published.
   */
  async _matWrite73(path, variables, compressed, update = false, bytes, selection) {
    const entries = Object.entries(variables);
    for(const [name] of entries) {
      if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new RangeError(/* lang-fixed */ '@matfile: Invalid variable name ' + name);
    }
    const header = (snapshot, previous) => {
      if(previous) return snapshot;
      const result = new Uint8Array(snapshot.length + 512);
      result.fill(32, 0, 116);
      result.set(new TextEncoder().encode('MATLAB 7.3 MAT-file, Platform: JSLAB, HDF5 schema 1.00 .'));
      result.set([0, 2, 73, 77], 124);
      result.set(snapshot, 512);
      return result;
    };
    const relocation = update && bytes && selection === undefined ?
      await this._mat73RelocateVariables(path, bytes, entries) : undefined;
    const input = relocation?.input;
    const enumerations = [];
    await this._withHdf5(path, update ? 'update' : 'create', (codec, file, previous) => {
      if(previous && !this._isMat73(previous)) throw new Error(/* lang-fixed */ '@matfile: Expected a MAT v7.3 file');
      if(selection !== undefined) {
        const [[name, value]] = entries;
        this._mat73WriteSelection(codec, this._mat73Entry(file, name), value, selection);
        return;
      }
      const old_names = this._mat73Names(file, []);
      const state = { file, index: 0, compressed, ancestors: new Set(), enumerations };
      if(relocation?.wrapper) {
        const archived = file.dereference(relocation.wrapper);
        state.previous_objects = this._mat73ObjectSubsystem(codec, file, archived);
      }
      const has_subsystem = file.keys().includes('#subsystem#');
      const rebuild = !input && !has_subsystem && entries.some(([name, value]) =>
        old_names.includes(name) && !this._mat73CanOverwrite(codec, file.get(name), value));
      if(!rebuild) {
        for(const [name, value] of entries) {
          if(!old_names.includes(name)) {
            this._mat73Encode(file, name, value, state);
            continue;
          }
          const entry = file.get(name);
          if(this._mat73CanOverwrite(codec, entry, value)) {
            this._mat73WriteSelection(codec, entry, value, {});
            continue;
          }
          throw new Error(/* lang-fixed */ '@matfile: This replacement could lose MATLAB subsystem data: ' + name);
        }
        if(relocation?.wrapper && !state.object_writer) {
          throw new Error(/* lang-fixed */ '@matfile: The write did not produce the expected class subsystem');
        }
        this._mat73FinishObjects(state);
        return;
      }
      const replacement = '/jslab-mat-replacement.h5';
      let target;
      try {
        target = new codec.File(replacement, 'w');
        const state = { file: target, index: 0, compressed, ancestors: new Set(), enumerations };
        for(const name of old_names) {
          if(Object.hasOwn(variables, name)) continue;
          const source = file.get(name);
          const value = this._mat73Decode(codec, file, source, undefined, 0, true);
          const copied = this._mat73Encode(target, name, value, state);
          const global = source.attrs.MATLAB_global;
          if(global) copied.create_attribute('MATLAB_global', global.value, global.shape, global.dtype);
        }
        for(const [name, value] of entries) this._mat73Encode(target, name, value, state);
        this._mat73FinishObjects(state);
        const status = target.close();
        target = undefined;
        if(status < 0) throw new Error(/* lang-fixed */ '@matfile: Could not close the replacement file');
        return codec.FS.readFile(replacement);
      } finally {
        if(target?.file_id >= 0n) target.close();
        if(codec.FS.analyzePath(replacement).exists) codec.FS.unlink(replacement);
      }
    }, { bytes, header, input, replacement: true, transformSnapshot: snapshot =>
      enumerations.length ? this._mat73WriteEnumerationFields(snapshot, enumerations) : snapshot });
    return true;
  }

  /**
   * Replaces fixed-width enumeration field attributes with MATLAB's variable-length sequences.
   * @param {Uint8Array} snapshot Private MAT v7.3 snapshot.
   * @param {string[]} paths HDF5 paths of enumeration groups written to the snapshot.
   * @returns {Promise<Uint8Array>} Snapshot with MATLAB field attributes when the native helper is available.
   */
  async _mat73WriteEnumerationFields(snapshot, paths) {
    const codec = await this.jsl.inter.env.getNetCDFWasm?.();
    if(typeof codec?._jsl_mat73_enum_fields !== 'function') return snapshot;
    const filename = '/jslab-mat-enum-fields.h5';
    const data = new TextEncoder().encode(paths.join('\0') + '\0');
    const pointer = codec._malloc(data.byteLength);
    if(!pointer) throw new Error(/* lang-fixed */ '@matfile: Could not allocate enumeration field paths');
    try {
      codec.HEAPU8.set(data, pointer);
      codec.FS.writeFile(filename, Uint8Array.from(snapshot));
      const status = codec.ccall('jsl_mat73_enum_fields', 'number', ['string', 'number', 'number'],
        [filename, pointer, paths.length]);
      if(status !== 0) throw new Error(/* lang-fixed */ '@matfile: Could not write enumeration field attributes');
      return codec.FS.readFile(filename);
    } finally {
      codec._free(pointer);
      if(codec.FS.analyzePath(filename).exists) codec.FS.unlink(filename);
    }
  }

  /**
   * Checks whether a dense variable can be written without replacing its HDF5 object.
   * @param {Object} codec h5wasm API.
   * @param {Object} entry Existing HDF5 entry.
   * @param {*} value Replacement value.
   * @returns {boolean} Whether class, complexity and shape match.
   */
  _mat73CanOverwrite(codec, entry, value) {
    if(!(entry instanceof codec.Dataset) || entry.attrs.MATLAB_object_decode ||
        this._mat73_objects.has(value) || this._mat73_string_arrays.has(value) ||
        this.jsl.inter.env.math.isSparseMatrix(value)) return false;
    const { class_name, complex, empty, shape } = this._mat73Info(codec, entry);
    const description = this._matDescribe(value, true);
    const replacement_class = description.flags & mat_logical_flag ? 'logical' : mat_classes[description.type];
    return Boolean(description.Type) && description.type >= 6 && !empty &&
      class_name === replacement_class && complex === Boolean(description.flags & mat_complex_flag) &&
      shape.length === description.shape.length && shape.every((size, axis) => size === description.shape[axis]);
  }

  /**
   * Stages a snapshot whose incompatible variables can be recreated at their original paths.
   * The previous objects remain linked under #refs# so saved references still resolve.
   * @param {string} path Destination file path.
   * @param {Uint8Array} bytes Original snapshot.
   * @param {Array} entries Variables to write.
   * @returns {Promise<Object|undefined>} Edited snapshot and reference to the previous class subsystem.
   */
  async _mat73RelocateVariables(path, bytes, entries) {
    const { names, wrapper } = await this._withHdf5(path, 'read', (codec, file) => {
      const names = entries.filter(([name, value]) => {
        const entry = file.get(name);
        return entry && !this._mat73CanOverwrite(codec, entry, value);
      }).map(([name]) => name);
      const subsystem = file.get('/#subsystem#');
      const wrapper = subsystem?.get?.('MCOS');
      if(wrapper && entries.some(([, value]) => this._mat73ContainsObject(value))) {
        names.push('/#subsystem#/MCOS');
        return { names, wrapper: wrapper.create_reference() };
      }
      return { names };
    }, { bytes });
    if(!names.length) return;
    const codec = await this.jsl.inter.env.getNetCDFWasm?.();
    if(typeof codec?._jsl_mat73_relocate !== 'function') return;
    const filename = '/jslab-mat-relocate.h5';
    try {
      codec.FS.writeFile(filename, Uint8Array.from(bytes));
      for(const name of names) {
        if(codec.ccall('jsl_mat73_relocate', 'number', ['string', 'string'], [filename, name]) !== 1) {
          throw new Error(/* lang-fixed */ '@matfile: Could not relocate the previous variable ' + name);
        }
      }
      return { input: codec.FS.readFile(filename), wrapper };
    } finally {
      if(codec.FS.analyzePath(filename).exists) codec.FS.unlink(filename);
    }
  }

  /**
   * Checks whether a write contains an imported class object, including inside cells and structs.
   * @param {*} value Value being written.
   * @param {WeakSet} [seen] Visited containers.
   * @returns {boolean} Whether the file needs a class subsystem.
   */
  _mat73ContainsObject(value, seen = new WeakSet()) {
    if(this._mat73_objects.has(value) || this._mat73_string_arrays.has(value)) return true;
    if(!value || typeof value !== 'object' || seen.has(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    if(!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return false;
    seen.add(value);
    const slots = this._mat73_string_slots.get(value);
    if(slots && Array.isArray(value)) {
      const elements = this._mat73ObjectElements(value, this._mat_types.get(value).shape);
      if([...slots.keys()].some(key => this._mat73StringSource(value, key, elements[key]))) return true;
    } else if(slots && [...slots.keys()].some(key => this._mat73StringSource(value, key, value[key]))) {
      return true;
    }
    const items = Array.isArray(value) ? value : Object.values(value);
    return items.some(item => this._mat73ContainsObject(item, seen));
  }

  /**
   * Finds the string class associated with an array or a scalar stored in a container.
   * @param {Object} container Parent array or structure holding the value.
   * @param {string|number} key Element key within the container.
   * @param {*} value Decoded value whose original class is needed.
   * @returns {Object|undefined} Saved MATLAB string class metadata.
   */
  _mat73StringSource(container, key, value) {
    if(typeof value === 'string' || value === null) return this._mat73_string_slots.get(container)?.get(key);
    return this._mat73_string_arrays.get(value);
  }

  /**
   * Writes a dense numeric MAT v7.3 hyperslab with the dataset's storage type.
   * @param {Object} codec h5wasm API.
   * @param {Object} entry Existing HDF5 dataset.
   * @param {*} value Replacement values.
   * @param {Object} selection MATLAB Start, Count and Stride vectors.
   * @returns {void}
   */
  _mat73WriteSelection(codec, entry, value, { Start, Count, Stride }) {
    const { array, lang } = this.jsl.inter;
    const info = this._mat73Info(codec, entry);
    const Type = h5_types[info.class_name]?.[1] ?? (info.class_name === 'logical' ? Uint8Array : undefined);
    if(!Type || Type === Array || info.empty || info.object) {
      throw new Error(/* lang-fixed */ '@matfile: Indexed writes require a dense numeric or logical variable');
    }
    const description = this._matDescribe(value);
    const { values, flags } = description;
    const slab = this._h5Selection(entry.shape, Start, Count, Stride);
    if(!description.Type || description.type === 4 || values.length !== array._countND(slab.shape) ||
        !info.complex && flags & mat_complex_flag) throw new RangeError(lang.string(178));
    if(values.length) {
      const data = info.class_name === 'logical' ? Uint8Array.from(values, Boolean) :
        this._mat73Numeric(values, Type, info.complex);
      entry.write_slice(slab.ranges, data);
    }
  }

  /**
   * Converts column-major values to a numeric HDF5 buffer or complex compound columns.
   * @param {Array} values Flat workspace values.
   * @param {Function} Type Numeric typed-array constructor.
   * @param {boolean} complex Whether to store real and imaginary fields.
   * @returns {TypedArray|Map} HDF5 data.
   */
  _mat73Numeric(values, Type, complex) {
    if(complex) return new Map([['real', Type.from(values, value => value?.isComplex ? value.re : value)],
      ['imag', Type.from(values, value => value?.isComplex ? value.im : 0)]]);
    if(Type === BigInt64Array || Type === BigUint64Array) return Type.from(values, value => BigInt(value));
    return Type.from(values, value => typeof value === 'bigint' ? Number(value) : value);
  }

  /**
   * Creates a privately named HDF5 object and returns a reference to it.
   * @param {Object} state MAT write state.
   * @param {Function} write Creates the entry in the reference group.
   * @returns {Object} HDF5 object reference.
   */
  _mat73Reference(state, write) {
    const refs = state.file.get('/#refs#') ?? state.file.create_group('#refs#');
    let key;
    do { key = 'jslab_' + ++state.index; } while(refs.get(key));
    return write(refs, key).create_reference();
  }

  /**
   * Starts a writer with the previous subsystem IDs and references, when present.
   * @param {Object} state MAT write state.
   * @returns {Object} Mutable MATLAB class and property tables.
   */
  _mat73ObjectWriter(state) {
    const previous = state.previous_objects;
    if(!previous && state.file.get('/#subsystem#')?.get?.('MCOS')) {
      throw new Error(/* lang-fixed */ '@matfile: Updating a MATLAB class subsystem requires the rebuilt HDF5 codec');
    }
    const names = previous?.names.slice(1) ?? [];
    const name_ids = new Map(names.map((name, index) => [name, index + 1]));
    const class_records = previous?.classes.slice() ?? [[0, 0, 0, 0]];
    const aliases = class_records.map((_, id) => previous?.aliases?.[id] ?? 0);
    const classes = new Map();
    for(let id = 1; id < class_records.length; id++) {
      if(!previous.names[class_records[id][1]]) continue;
      const class_name = this._mat73ObjectClassName(previous, id);
      classes.set(JSON.stringify([class_name, names[aliases[id] - 1] ?? '']), id);
    }
    const records = table => table?.length ? table.map(entries => {
      const words = [entries.length, ...entries.flat()];
      if(words.length % 2) words.push(0);
      return words;
    }) : [[0, 0]];
    return { names, name_ids, classes, class_records, aliases, objects: previous?.objects.slice() ?? [[0, 0, 0, 0, 0, 0]],
      ids: new WeakMap(), saved: records(previous?.saved), regular: records(previous?.regular),
      dynamic: records(previous?.dynamic), values: previous?.values.slice() ?? [], version: previous?.version ?? 4,
      little_endian: previous?.little_endian ?? true };
  }

  /**
   * Registers a class, alias, or property name in the FileWrapper name table.
   * @param {Object} writer FileWrapper writer state.
   * @param {string} text Name to register.
   * @returns {number} Index in the FileWrapper name table.
   */
  _mat73NameId(writer, text) {
    if(typeof text !== 'string' || !text.length || /[^\x01-\x7F]/.test(text)) {
      throw new Error(/* lang-fixed */ '@matfile: Invalid MATLAB class or property name');
    }
    if(!writer.name_ids.has(text)) writer.name_ids.set(text, writer.names.push(text));
    return writer.name_ids.get(text);
  }

  /**
   * Registers a namespace-qualified MATLAB class and its optional alias.
   * @param {Object} writer FileWrapper writer state.
   * @param {string} class_name Qualified MATLAB class name.
   * @param {string|undefined} alias Optional serialized alias.
   * @returns {number} Registered class identifier.
   */
  _mat73ClassId(writer, class_name, alias) {
    if(typeof class_name !== 'string') throw new Error(/* lang-fixed */ '@matfile: Invalid MATLAB class name');
    const key = JSON.stringify([class_name, alias ?? '']);
    if(!writer.classes.has(key)) {
      const parts = class_name.split('.');
      const local = this._mat73NameId(writer, parts.pop());
      const namespace = parts.length ? this._mat73NameId(writer, parts.join('.')) : 0;
      writer.classes.set(key, writer.class_records.length);
      writer.class_records.push([namespace, local, 0, 0]);
      writer.aliases.push(alias ? this._mat73NameId(writer, alias) : 0);
      if(alias && writer.version === 2) writer.version = 3;
    }
    return writer.classes.get(key);
  }

  /**
   * Lists the values of a class object array in MATLAB column order.
   * @param {Object|Array} value Scalar class object or multidimensional array.
   * @param {number[]} shape MATLAB array dimensions.
   * @returns {Object[]} Class objects in column-major order.
   */
  _mat73ObjectElements(value, shape) {
    if(!Array.isArray(value)) return this.jsl.inter.array._countND(shape) ? [value] : [];
    const { array } = this.jsl.inter;
    return Array.from({ length: array._countND(shape) }, (_, index) => {
      const indices = shape.map(size => {
        const position = index % size;
        index = Math.floor(index / size);
        return position;
      });
      return array._readND(value, indices, shape.length);
    });
  }

  /**
   * Writes an HDF5 dataset containing one or more MATLAB class object IDs.
   * @param {Object} group Destination HDF5 group.
   * @param {string} name Dataset name.
   * @param {number[]} shape MATLAB object array dimensions.
   * @param {number[]} ids Serialized object identifiers.
   * @param {number} class_id Registered MATLAB class identifier.
   * @param {string} class_name MATLAB class name.
   * @param {boolean} nested Whether the descriptor is stored as a nested reference.
   * @returns {Object} Created HDF5 dataset.
   */
  _mat73WriteObjectDescriptor(group, name, shape, ids, class_id, class_name, nested) {
    const data = Uint32Array.from([0xDD000000, shape.length, ...shape, ...ids, class_id]);
    const entry = group.create_dataset({ name, data, shape: [1, data.length] });
    const storage_class = nested ? 'uint32' : class_name;
    entry.create_attribute('MATLAB_class', storage_class, [], 'S' + storage_class.length);
    if(!nested) entry.create_attribute('MATLAB_object_decode', new Int32Array([3]), []);
    return entry;
  }

  /**
   * Writes enumeration names, backing references, and array indices.
   * @param {Object} group HDF5 parent.
   * @param {string} name Group name.
   * @param {Object|Array} value Imported enumeration members.
   * @param {Object} metadata Enumeration class and dimensions.
   * @param {Object} state MAT write state.
   * @returns {Object} New enumeration group.
   */
  _mat73EncodeEnumeration(group, name, value, metadata, state) {
    const writer = state.object_writer ??= this._mat73ObjectWriter(state);
    const { shape } = metadata;
    const members = this._mat73ObjectElements(value, shape);
    const class_name = metadata.class_name ?? value.ClassName;
    const alias = metadata.class_alias ?? value.ClassAlias;
    const builtin = metadata.builtin ?? value.BuiltinClassName;
    const class_id = this._mat73ClassId(writer, class_name, alias);
    const builtin_id = builtin ? this._mat73ClassId(writer, builtin) : 0;
    const names = members.map(member => {
      if(!this._mat73_objects.get(member)?.enumeration || member.ClassName !== class_name ||
          member.BuiltinClassName !== builtin) {
        throw new Error(/* lang-fixed */ '@matfile: Enumeration array members must have the same class and backing type');
      }
      return this._mat73NameId(writer, member.Name);
    });
    const has_values = members.some(member => member.Properties !== null);
    const refs = [];
    const by_object = new Map();
    const BaseType = Object.hasOwn(h5_types, builtin) ? h5_types[builtin][1] : undefined;
    const indices = members.map((member, index) => {
      if(!has_values) return index;
      const original = this._mat73_objects.get(member).backing;
      const same_properties = original?.Properties === member.Properties;
      const key = member.Properties === null ? null : same_properties ? original : member;
      if(!by_object.has(key)) {
        by_object.set(key, refs.length);
        refs.push(this._mat73Reference(state, (parent, key) => {
          if(member.Properties === null) {
            return this._mat73WriteObjectDescriptor(parent, key, [1, 1], [0], class_id, class_name, true);
          }
          const field = builtin + '.Data';
          const scalar = member.Properties[field];
          const typed = BaseType && BaseType !== Array && (typeof scalar === 'number' || typeof scalar === 'bigint');
          const stored = typed ? BaseType.from([scalar]) : undefined;
          if(stored && BaseType !== Float32Array && BaseType !== Float64Array && stored[0] !== scalar) {
            throw new RangeError(/* lang-fixed */ '@matfile: Enumeration value is outside its backing type');
          }
          const backing = same_properties && !typed ? original : {
            ClassName: class_name, ClassAlias: alias, Properties: typed ?
              { ...member.Properties, [field]: stored } : member.Properties
          };
          state.object_storage = (state.object_storage ?? 0) + 1;
          try {
            return this._mat73EncodeObject(parent, key, backing,
              this._mat73_objects.get(original) ?? { shape: [1, 1] }, state);
          } finally {
            state.object_storage--;
          }
        }));
      }
      return by_object.get(key);
    });
    const entry = group.create_group(name, true);
    const storage_class = state.object_storage ? 'struct' : class_name;
    entry.create_attribute('MATLAB_class', storage_class, [], 'A' + storage_class.length);
    if(!state.object_storage) entry.create_attribute('MATLAB_object_decode', new Int32Array([3]), []);
    const fields = ['EnumerationInstanceTag', 'ClassName', 'ValueNames', 'Values', 'ValueIndices', 'BuiltinClassName'];
    entry.create_attribute('MATLAB_fields', fields, [fields.length], 'A23');
    state.enumerations.push(entry.path);
    const dataset = (field, data, dimensions = [1, 1], storage = 'uint32') => {
      const empty = !data.length;
      const values = empty ? BigUint64Array.from(dimensions, BigInt) : storage === 'cell' ? data : Uint32Array.from(data);
      const shape = empty ? [dimensions.length] : dimensions.slice().reverse();
      const child = entry.create_dataset({ name: field, data: values, shape });
      child.create_attribute('MATLAB_class', storage, [], 'A' + storage.length);
      if(empty) child.create_attribute('MATLAB_empty', new Uint8Array([1]), []);
    };
    dataset('EnumerationInstanceTag', [0xDD000000]);
    dataset('ClassName', [class_id]);
    dataset('BuiltinClassName', [builtin_id]);
    dataset('ValueNames', names, [names.length, 1]);
    dataset('Values', refs, [refs.length, 1], 'cell');
    dataset('ValueIndices', indices, shape);
    return entry;
  }

  /**
   * Writes a class object descriptor and collects its graph for the FileWrapper.
   * @param {Object} group HDF5 parent.
   * @param {string} name Dataset name.
   * @param {Object|Array} value Imported MATLAB class object or object array.
   * @param {Object} metadata Imported class shape and property types.
   * @param {Object} state MAT write state.
   * @returns {Object} Newly created descriptor dataset.
   */
  _mat73EncodeObject(group, name, value, metadata, state) {
    const writer = state.object_writer ??= this._mat73ObjectWriter(state);
    const objectId = (object, object_info, depth) => {
      if(!object) return 0;
      if(writer.ids.has(object)) return writer.ids.get(object);
      if(depth + (state.object_storage ?? 0) > 64 || !object_info || object_info.enumeration ||
          typeof object.ClassName !== 'string' ||
          !object.Properties || Array.isArray(object.Properties) || typeof object.Properties !== 'object') {
        throw new Error(/* lang-fixed */ '@matfile: Invalid imported MATLAB object');
      }
      const id = writer.objects.length;
      const table = object_info.save_object ? writer.saved : writer.regular;
      const record = [this._mat73ClassId(writer, object.ClassName, object.ClassAlias), 0, 0, 0, 0, 0];
      record[object_info.save_object ? 3 : 4] = table.length;
      writer.objects.push(record);
      writer.ids.set(object, id);
      const fields = Object.entries(object.Properties);
      const properties = [fields.length];
      table.push(properties);
      for(const [key, item] of fields) {
        const field = this._mat73NameId(writer, key);
        const inline = object_info.inline?.get(key);
        if(inline && Object.is(inline.value, item)) {
          properties.push(field, inline.type, inline.type === 0 ? this._mat73NameId(writer, item) : item);
        } else {
          const index = writer.values.length;
          properties.push(field, 1, index);
          writer.values.push(undefined);
          state.object_storage = (state.object_storage ?? 0) + 1;
          try {
            const string = this._mat73StringSource(object.Properties, key, item);
            writer.values[index] = this._mat73Reference(state,
              (refs, key) => this._mat73Encode(refs, key, item, state, string));
          } finally {
            state.object_storage--;
          }
        }
      }
      if(properties.length % 2) properties.push(0);
      if(object.DynamicProperties?.length) {
        record[5] = writer.dynamic.length;
        const dependencies = [object.DynamicProperties.length];
        writer.dynamic.push(dependencies);
        for(const dependency of object.DynamicProperties) {
          dependencies.push(objectId(dependency, this._mat73_objects.get(dependency), depth + 1));
        }
        if(dependencies.length % 2) dependencies.push(0);
      }
      return id;
    };
    const { shape } = metadata;
    const class_name = metadata.class_name ?? value.ClassName;
    const class_id = this._mat73ClassId(writer, class_name, value.ClassAlias);
    const ids = this._mat73ObjectElements(value, shape).map(item => {
      if(item !== null && item?.ClassName !== class_name) {
        throw new Error(/* lang-fixed */ '@matfile: MATLAB object array elements must have the same class');
      }
      return objectId(item, item === value ? metadata : this._mat73_objects.get(item), 0);
    });
    return this._mat73WriteObjectDescriptor(group, name, shape, ids, class_id, class_name, state.object_storage);
  }

  /**
   * Encodes MATLAB strings as packed UTF-16 with distinct missing values.
   * @param {Object} source Original class object.
   * @param {string|null|Array} value Current scalar or array value.
   * @param {boolean} little_endian FileWrapper byte order.
   * @returns {Object} String class object for the file writer.
   */
  _mat73SaveString(source, value, little_endian) {
    const array = this.jsl.inter.array;
    const dimensions = Array.isArray(value) ? array._shapeND(value) : [1, 1];
    const shape = dimensions.length === 1 ? [1, dimensions[0]] : dimensions;
    const values = this._mat73ObjectElements(value, dimensions);
    if(values.some(item => item !== null && typeof item !== 'string')) {
      throw new TypeError(/* lang-fixed */ '@matfile: MATLAB string arrays require strings or null values');
    }
    const lengths = values.map(item => item?.length ?? 0);
    const text_size = lengths.reduce((sum, length) => sum + length, 0);
    const offset = 2 + shape.length + values.length;
    const payload = new BigUint64Array(offset + Math.ceil(text_size / 4));
    payload.set([1n, BigInt(shape.length), ...shape.map(BigInt)]);
    payload.set(lengths.map((length, index) => values[index] === null ? 0xFFFFFFFFFFFFFFFFn : BigInt(length)), 2 + shape.length);
    let position = 0;
    for(const text of values) {
      for(let i = 0; i < (text?.length ?? 0); i++, position++) {
        const unit = little_endian ? position % 4 : 3 - position % 4;
        payload[offset + Math.floor(position / 4)] |= BigInt(text.charCodeAt(i)) << BigInt(16 * unit);
      }
    }
    const result = { ClassName: 'string', Properties: { any: payload } };
    this._mat73_objects.set(result, this._mat73_objects.get(source));
    return result;
  }

  /**
   * Writes the MATLAB class subsystem after every referenced value has been encoded.
   * @param {Object} state MAT write state.
   * @returns {void}
   */
  _mat73FinishObjects(state) {
    const writer = state.object_writer;
    if(!writer) return;
    const { names, class_records, aliases, objects, saved, regular, dynamic, values, version, little_endian } = writer;
    const previous = state.previous_objects;
    const regions = [
      class_records.flat(), saved.length > 1 ? saved.flat() : [], objects.flat(), regular.flat(), dynamic.flat()
    ];
    const strings = new TextEncoder().encode(names.join('\0') + '\0');
    const offsets = [40 + 8 * Math.ceil(strings.length / 8)];
    for(const region of regions) offsets.push(offsets[offsets.length - 1] + 4 * region.length);
    const extra = previous?.extra ?? new Uint8Array(8);
    const end = offsets[offsets.length - 1];
    offsets.push(...(previous?.extra_offsets ?? [0, 8]).map(offset => offset === undefined ? 0 : end + offset));
    const metadata = new Uint8Array(end + extra.length);
    const view = new DataView(metadata.buffer);
    [version, names.length, ...offsets].forEach((word, index) => view.setUint32(index * 4, word, little_endian));
    metadata.set(strings, 40);
    regions.forEach((region, i) => region.forEach((word, j) => view.setUint32(offsets[i] + j * 4, word, little_endian)));
    metadata.set(extra, end);

    const dataset = (data, class_name, empty = false) =>
      this._mat73Reference(state, (refs, key) => {
        const entry = refs.create_dataset({ name: key, data, shape: empty ? [2] : [1, data.length] });
        entry.create_attribute('MATLAB_class', class_name, [], 'S' + class_name.length);
        if(empty) entry.create_attribute('MATLAB_empty', new Uint8Array([1]), []);
        return entry;
      });
    const header = dataset(metadata, 'uint8');
    const empty = previous?.refs[1] ?? dataset(new BigUint64Array(2), 'canonical empty', true);
    const empty_struct = dataset(new BigUint64Array([1n, 0n]), 'struct', true);
    const extend = refs => Array.from({ length: Math.max(class_records.length, refs?.length ?? 0) },
      (_, index) => refs?.[index] ?? empty_struct);
    const defaults = dataset(extend(previous?.defaults), 'cell');
    const data = [header, empty, ...values];
    if(version === 4) {
      const ref = previous?.refs.at(-3);
      const unknown = previous?.dereference(ref);
      data.push(unknown?.metadata?.type === 7 ? dataset(extend(unknown.value), 'cell') : ref ?? defaults);
    }
    if(version >= 3) data.push(dataset(Uint32Array.from(aliases), 'uint32'));
    data.push(defaults);
    let subsystem = state.file.get('/#subsystem#');
    if(!subsystem) {
      subsystem = state.file.create_group('#subsystem#', true);
      subsystem.create_attribute('MATLAB_class', 'struct', [], 'S6');
    }
    const wrapper = subsystem.create_dataset({ name: 'MCOS', data, shape: [1, data.length] });
    wrapper.create_attribute('MATLAB_class', 'FileWrapper__', [], 'S13');
    wrapper.create_attribute('MATLAB_object_decode', new Int32Array([3]), []);
  }

  /**
   * Creates one MAT v7.3 variable, using HDF5 object references for containers.
   * @param {Object} group Parent file or group.
   * @param {string} name Dataset or group name.
   * @param {*} value Workspace value.
   * @param {Object} state Current file, reference counter, ancestors and compression option.
   * @param {Object} [string] Original MATLAB string class for a decoded container slot.
   * @returns {Object} New HDF5 entry.
   */
  _mat73Encode(group, name, value, state, string = this._mat73_string_arrays.get(value)) {
    const { ancestors, compressed } = state;
    if(string) {
      const writer = state.object_writer ??= this._mat73ObjectWriter(state);
      value = this._mat73SaveString(string, value, writer.little_endian);
    }
    const object = this._mat73_objects.get(value);
    if(object?.enumeration) return this._mat73EncodeEnumeration(group, name, value, object, state);
    if(object) return this._mat73EncodeObject(group, name, value, object, state);
    if(ancestors.size >= 64 || ancestors.has(value)) throw new RangeError(this.jsl.inter.lang.string(178));
    ancestors.add(value);
    try {
      if(this.jsl.inter.env.math.isSparseMatrix(value)) return this._mat73WriteSparse(group, name, value);
      const description = this._matDescribe(value, true);
      let { shape, values, Type } = description;
      const { type, flags = 0, fields } = description;
      const logical = Boolean(flags & mat_logical_flag);
      const complex = Boolean(flags & mat_complex_flag);
      const class_name = logical ? 'logical' : mat_classes[type];
      const reference = (item, string) => this._mat73Reference(state,
        (refs, key) => this._mat73Encode(refs, key, item, state, string));
      if(type === 4) {
        const lines = typeof value === 'string' ? [value] : value;
        const width = lines.reduce((max, line) => Math.max(max, line.length), 0);
        shape = [lines.length, width];
        values = Array.from({ length: lines.length * width }, (_, index) =>
          lines[index % lines.length][Math.floor(index / lines.length)]?.charCodeAt(0) ?? 32);
        Type = Uint16Array;
      }
      const native_shape = shape.slice().reverse();
      let entry;
      if(!values.length) {
        entry = group.create_dataset({ name, data: BigUint64Array.from(shape, BigInt) });
        entry.create_attribute('MATLAB_empty', new Uint8Array([1]), []);
      } else if(type === 2) {
        entry = group.create_group(name, true);
        for(const field of fields) {
          const at = item => Object.hasOwn(item, field) ? item[field] : undefined;
          if(values.length === 1) {
            const item = at(values[0]);
            this._mat73Encode(entry, field, item, state, this._mat73StringSource(values[0], field, item));
          } else {
            const data = values.map(record => {
              const item = at(record);
              return reference(item, this._mat73StringSource(record, field, item));
            });
            entry.create_dataset({ name: field, data, shape: native_shape });
          }
        }
      } else {
        const data = type === 1 ? values.map((item, index) => reference(item, this._mat73StringSource(value, index, item))) :
          this._mat73Numeric(values, Type, complex);
        const compression = compressed && type !== 1 && values.length * Type.BYTES_PER_ELEMENT >= 1024 ? 4 : undefined;
        let room = 8192;
        const chunks = compression ? native_shape.slice().reverse().map(size => {
          const chunk = Math.min(size, room);
          room = Math.floor(room / chunk);
          return chunk;
        }).reverse() : undefined;
        entry = group.create_dataset({ name, data, shape: native_shape, compression, chunks });
      }
      entry.create_attribute('MATLAB_class', class_name, [], 'S' + class_name.length);
      if(logical || type === 4) entry.create_attribute('MATLAB_int_decode', new Uint32Array([logical ? 1 : 2]), []);
      return entry;
    } finally {
      ancestors.delete(value);
    }
  }

  /**
   * Writes a math.js compressed-column matrix in MATLAB's HDF5 group layout.
   * @param {Object} group Destination HDF5 group.
   * @param {string} name Name for the sparse variable.
   * @param {Object} matrix math.js compressed-column matrix.
   * @returns {Object} Created HDF5 sparse matrix group.
   */
  _mat73WriteSparse(group, name, matrix) {
    const { size, values, index, ptr, datatype } = matrix.toJSON();
    const count = this._mat73SparseCount(size, ptr, index, values?.length ?? 0);
    const data = values?.slice(0, count) ?? [];
    const stored = this._mat_types.get(matrix);
    const logical = stored?.logical || datatype === 'boolean' || count > 0 && data.every(value => typeof value === 'boolean');
    const complex = !logical && (stored?.complex || data.some(value => value?.isComplex));
    const Type = logical ? Uint8Array : stored?.Type ?? Float64Array;
    if(data.some(value => logical ? typeof value !== 'boolean' : typeof value !== 'number' &&
        !(value?.isComplex && typeof value.re === 'number' && typeof value.im === 'number') &&
        !(typeof value === 'bigint' && (Type === BigInt64Array || Type === BigUint64Array)))) {
      throw new TypeError(/* lang-fixed */ '@matfile: Unsupported sparse matrix values');
    }
    const class_name = logical ? 'logical' : mat_classes[mat_numeric.get(Type)[0]];
    const entry = group.create_group(name);
    entry.create_attribute('MATLAB_sparse', BigUint64Array.of(BigInt(size[0])), []);
    entry.create_attribute('MATLAB_class', class_name, [], 'S' + class_name.length);
    if(logical) entry.create_attribute('MATLAB_int_decode', new Uint32Array([1]), []);
    entry.create_dataset({ name: 'jc', data: BigUint64Array.from(ptr, BigInt) });
    if(count) {
      entry.create_dataset({ name: 'ir', data: BigUint64Array.from(index.slice(0, count), BigInt) });
      entry.create_dataset({ name: 'data', data: this._mat73Numeric(data, Type, complex) });
    }
    return entry;
  }

  /**
   * Writes variables to a new MAT file or updates a private copy of an existing one.
   * @param {string} path File path.
   * @param {Object} variables Variables to store.
   * @param {boolean} compressed Use Level 5 zlib compression.
   * @param {boolean} [update=false] Keep existing variables.
   * @returns {Promise<boolean>} Whether all variables were written.
   */
  _matWriteWorkspace(path, variables, compressed, update = false) {
    return this._withMatFile(path, update ? 'update' : 'create', (wasm, file) => {
      for(const [name, value] of Object.entries(variables)) {
        if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new RangeError(/* lang-fixed */ '@matfile: Invalid variable name ' + name);
        const variable = this._matEncode(wasm, name, value, new Set());
        try {
          if(wasm._jsl_mat_replace(file, variable, Number(compressed)) !== 0) {
            throw new Error(/* lang-fixed */ '@matfile: Could not write variable ' + name);
          }
        } finally {
          wasm._Mat_VarFree(variable);
        }
      }
      return true;
    });
  }

  /**
   * Runs a MAT operation inside the codec's virtual filesystem and releases its resources.
   * @param {string} path File path.
   * @param {string} mode Read, create, or update.
   * @param {Function} operation Synchronous codec operation.
   * @param {Uint8Array} [supplied] Optional existing file bytes.
   * @returns {Promise<*>} Operation result.
   */
  async _withMatFile(path, mode, operation, supplied) {
    const { env, execution } = this.jsl.inter;
    const signal = execution?.signal?.();
    signal?.throwIfAborted();
    const wasm = await env.getMatFileWasm();
    signal?.throwIfAborted();
    const filename = '/jslab-mat-data.mat';
    let bytes;
    if(mode === 'update' && typeof env.readScientificFileSnapshot === 'function') {
      bytes = await env.readScientificFileSnapshot(path);
    } else if(mode === 'read' || mode === 'update' && env.checkFile(path)) {
      bytes = supplied ?? env.readFileSync(path);
    }
    signal?.throwIfAborted();
    if(bytes !== undefined) {
      if(!this._isMatFile(bytes)) throw new Error(/* lang-fixed */ '@matfile: Expected a Level 5 MAT file');
      if(this._isMat73(bytes)) throw new Error(/* lang-fixed */ '@matfile: Expected a Level 5 MAT file');
      wasm.FS.writeFile(filename, Uint8Array.from(bytes));
    }
    const filename_pointer = wasm.stringToNewUTF8(filename);
    let file, result, snapshot;
    try {
      file = wasm._jsl_mat_open(filename_pointer, mode === 'read' ? 0 : bytes ? 1 : 2);
      if(!file) throw new Error(/* lang-fixed */ '@matfile: Could not open the MAT file');
      result = operation(wasm, file);
      const status = wasm._Mat_Close(file);
      file = 0;
      if(status !== 0) throw new Error(/* lang-fixed */ '@matfile: Could not close the MAT file');
      signal?.throwIfAborted();
      if(mode !== 'read') snapshot = wasm.FS.readFile(filename);
    } finally {
      if(file) wasm._Mat_Close(file);
      wasm._free(filename_pointer);
      if(wasm.FS.analyzePath(filename).exists) wasm.FS.unlink(filename);
    }
    if(snapshot) {
      const saved = typeof env.writeScientificFile === 'function' ?
        await env.writeScientificFile(path, snapshot, bytes, mode) :
        env.writeFileSync(path, snapshot);
      if(saved === false) throw new Error(/* lang-fixed */ '@matfile: Could not save the MAT file');
    }
    return result;
  }

  /**
   * Reads variable headers without decoding their values.
   * @param {Object} wasm Codec.
   * @param {number} file Open MAT handle.
   * @param {string[]} names Selected variable names.
   * @returns {Object[]} MATLAB variable metadata.
   */
  _matVariables(wasm, file, names) {
    const result = [];
    const filter = new Set(names);
    let variable;
    while((variable = wasm._Mat_VarReadNextInfo(file))) {
      try {
        const info = this._matMetadata(wasm, variable);
        if(!filter.size || filter.has(info.name)) {
          const Type = mat_numeric_class.get(info.type);
          result.push({ name: info.name, size: info.shape, class: info.logical ? 'logical' : mat_classes[info.type],
            bytes: Type ? this.jsl.inter.array._countND(info.shape) * Type.BYTES_PER_ELEMENT * (info.complex ? 2 : 1) :
              info.bytes, complex: info.complex, global: info.global });
        }
      } finally {
        wasm._Mat_VarFree(variable);
      }
    }
    return result;
  }

  /**
   * Reads one variable from a MAT file.
   * @param {Object} wasm Codec.
   * @param {number} file Open MAT handle.
   * @param {string} name Variable name.
   * @returns {*} Decoded value.
   */
  _matReadVariable(wasm, file, name) {
    const name_pointer = wasm.stringToNewUTF8(name);
    let variable;
    try {
      variable = wasm._Mat_VarRead(file, name_pointer);
      if(!variable) throw new Error(/* lang-fixed */ '@matfile: Could not read variable ' + name);
      return this._matDecode(wasm, variable);
    } finally {
      if(variable) wasm._Mat_VarFree(variable);
      wasm._free(name_pointer);
    }
  }

  /**
   * Copies matio metadata from a native variable.
   * @param {Object} wasm Codec.
   * @param {number} variable Native variable pointer.
   * @returns {Object} MATLAB shape, type, flags, and data pointers.
   */
  _matMetadata(wasm, variable) {
    const output = wasm._malloc(40);
    if(!output) throw new RangeError(this.jsl.inter.lang.string(178));
    try {
      wasm._jsl_mat_metadata(variable, output);
      const [rank, dimensions, bytes, type, storage, flags, name, data, imaginary, fields] =
        wasm.HEAPU32.subarray(output / 4, output / 4 + 10);
      if(rank > 32) throw new RangeError(this.jsl.inter.lang.string(178));
      return { shape: Array.from(wasm.HEAPU32.subarray(dimensions / 4, dimensions / 4 + rank)),
        bytes, type, storage, logical: Boolean(flags & mat_logical_flag), complex: Boolean(flags & mat_complex_flag),
        global: Boolean(flags & 0x400), name: name ? wasm.UTF8ToString(name) : '', data, imaginary, fields };
    } finally {
      wasm._free(output);
    }
  }

  /**
   * Decodes a native Level 5 variable into JSLAB arrays and structures.
   * @param {Object} wasm Codec.
   * @param {number} variable Native variable pointer.
   * @param {number} [depth=0] Container depth.
   * @returns {*} MATLAB value.
   */
  _matDecode(wasm, variable, depth = 0) {
    const { array, env, lang } = this.jsl.inter;
    if(depth > 64) throw new RangeError(lang.string(178));
    if(!variable) return array._buildND([0, 0], () => undefined);
    const info = this._matMetadata(wasm, variable);
    const count = array._countND(info.shape);
    const from = (pointer, Type, length = count) => {
      if(!length) return [];
      if(!pointer || pointer + length * Type.BYTES_PER_ELEMENT > wasm.HEAPU8.byteLength) {
        throw new RangeError(lang.string(178));
      }
      return new Type(wasm.HEAPU8.buffer, pointer, length);
    };
    const at = indices => {
      let position = 0, stride = 1;
      for(let axis = 0; axis < indices.length; axis++) {
        position += stride * indices[axis];
        stride *= info.shape[axis];
      }
      return position;
    };
    const assemble = (read, scalar) => scalar && count === 1 ? read(0) :
      array._buildND(info.shape, indices => read(at(indices)));
    const wrap = (result, Type) => {
      if(Array.isArray(result)) this._mat_types.set(result, { type: info.type, Type, shape: info.shape,
        complex: info.complex, logical: info.logical });
      return result;
    };
    if(info.type === 1) {
      return wrap(assemble(index => this._matDecode(wasm, wasm._Mat_VarGetCell(variable, index), depth + 1), false));
    }
    if(info.type === 2) {
      const base = wasm._Mat_VarGetStructFieldnames(variable);
      const names = Array.from({ length: info.fields }, (_, index) => wasm.UTF8ToString(wasm.HEAPU32[base / 4 + index]));
      return wrap(assemble(index => Object.fromEntries(names.map((name, field) => [
        name, this._matDecode(wasm, wasm._Mat_VarGetStructFieldByIndex(variable, field, index), depth + 1)
      ])), true));
    }
    if(info.type === 4) {
      const [rows, columns] = info.shape;
      if(info.shape.length !== 2 || !count) return '';
      const units = info.storage === 17 || info.storage === 4 ? from(info.data, Uint16Array) :
        info.storage === 18 || info.storage === 6 ? from(info.data, Uint32Array) :
          Array.from(new TextDecoder().decode(from(info.data, Uint8Array, info.bytes)), char => char.codePointAt(0));
      const lines = Array.from({ length: rows }, (_, row) => {
        let text = '';
        for(let column = 0; column < columns; column++) text += String.fromCodePoint(units[column * rows + row] ?? 0);
        return text;
      });
      return rows === 1 ? lines[0] : wrap(lines);
    }
    const Type = mat_numeric_class.get(info.type);
    if(!Type) throw new Error(/* lang-fixed */ '@matfile: Unsupported MATLAB class ' + (mat_classes[info.type] ?? info.type));
    const real = from(info.data, Type), imaginary = info.complex ? from(info.imaginary, Type) : undefined;
    const value = index => info.logical ? Boolean(real[index]) :
      imaginary ? env.math.complex(Number(real[index]), Number(imaginary[index])) : real[index];
    return wrap(assemble(value, true), Type);
  }

  /**
   * Writes one JSLAB value into a native MAT variable.
   * @param {Object} wasm Codec.
   * @param {string} name Variable name.
   * @param {*} value JSLAB value.
   * @param {Set} ancestors Ancestors used for cycle detection.
   * @returns {number} Native variable owned by the caller.
   */
  _matEncode(wasm, name, value, ancestors) {
    const { lang } = this.jsl.inter;
    if(ancestors.size >= 64 || ancestors.has(value)) throw new RangeError(lang.string(178));
    const buffers = [];
    const alloc = bytes => {
      if(!bytes.length) return 0;
      const pointer = wasm._malloc(bytes.byteLength);
      if(!pointer) throw new RangeError(lang.string(178));
      buffers.push(pointer);
      wasm.HEAPU8.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), pointer);
      return pointer;
    };
    const pack = string => alloc(new TextEncoder().encode(string + '\0'));
    let variable;
    ancestors.add(value);
    try {
      const description = this._matDescribe(value);
      const { shape, values, Type, type, storage, fields, flags } = description;
      const dimensions = alloc(Uint32Array.from(shape));
      const label = pack(name);
      if(type === 2) {
        const fieldnames = fields.map(pack);
        variable = wasm._Mat_VarCreateStruct2(label, shape.length, dimensions,
          alloc(Uint32Array.from([...fieldnames, 0])));
        if(!variable) throw new RangeError(lang.string(178));
        values.forEach((entry, index) => fields.forEach((field, position) => {
          const part = this._matEncode(wasm, field, entry[field], ancestors);
          wasm._Mat_VarSetStructFieldByIndex(variable, position, index, part);
        }));
      } else if(type === 1) {
        variable = wasm._jsl_mat_array(label, type, storage, shape.length, dimensions, 0, 0, 0);
        if(!variable) throw new RangeError(lang.string(178));
        values.forEach((entry, index) => {
          const part = this._matEncode(wasm, '', entry, ancestors);
          wasm._Mat_VarSetCell(variable, index, part);
        });
      } else {
        const complex = flags & mat_complex_flag;
        const real = alloc(Type.from(values, entry => complex && entry?.isComplex ? entry.re : entry));
        const imaginary = complex ? alloc(Type.from(values, entry => entry?.isComplex ? entry.im : 0)) : 0;
        variable = wasm._jsl_mat_array(label, type, storage, shape.length, dimensions, real, imaginary, flags);
        if(!variable) throw new RangeError(lang.string(178));
      }
      return variable;
    } catch(error) {
      if(variable) wasm._Mat_VarFree(variable);
      throw error;
    } finally {
      ancestors.delete(value);
      for(const pointer of buffers) wasm._free(pointer);
    }
  }

  /**
   * Maps a JSLAB value to a Level 5 type and column-major data.
   * @param {*} value JSLAB value.
   * @param {boolean} [allow_objects=false] Let the v7.3 codec write imported objects within cell arrays.
   * @returns {Object} Native array description.
   */
  _matDescribe(value, allow_objects = false) {
    const { array, lang } = this.jsl.inter;
    if(this._mat73_objects.has(value)) {
      throw new Error(/* lang-fixed */ '@matfile: Writing MATLAB class objects is unsupported');
    }
    const known = this._mat_types.get(value);
    const plain = entry => entry && typeof entry === 'object' &&
      (Object.getPrototypeOf(entry) === Object.prototype || Object.getPrototypeOf(entry) === null);
    const complex = entry => entry?.isComplex === true && typeof entry.re === 'number' && typeof entry.im === 'number';
    const is_array = array._isNDSequence(value);
    let shape = [1, 1], values = [value];
    if(typeof value === 'string' || known?.type === 4) {
      const lines = (typeof value === 'string' ? [value] : value).map(line => Array.from(line));
      const width = lines.reduce((max, line) => Math.max(max, line.length), 0);
      const chars = Array.from({ length: width * lines.length }, (_, i) =>
        lines[i % lines.length][Math.floor(i / lines.length)] ?? ' ');
      const text = new TextEncoder().encode(chars.join(''));
      return { type: 4, storage: 16, shape: [lines.length, width], values: text, Type: Uint8Array, flags: 0 };
    }
    if(value === null || value === undefined) {
      return { type: 6, storage: 9, shape: [0, 0], values: [], Type: Float64Array, flags: 0 };
    }
    if(is_array) {
      let dimensions = known?.shape;
      if(!dimensions) {
        try {
          dimensions = array._shapeND(value);
        } catch(error) {
          if(!(error instanceof RangeError)) throw error;
          dimensions = [value.length];
        }
      }
      shape = dimensions.length === 1 ? (value.length || ArrayBuffer.isView(value) ? [1, value.length] : [0, 0]) : dimensions;
      const indices = Array(dimensions.length);
      values = Array.from({ length: array._countND(shape) }, (_, index) => {
        for(let axis = 0; axis < dimensions.length; axis++) {
          indices[axis] = index % dimensions[axis];
          index = Math.floor(index / dimensions[axis]);
        }
        return array._readND(value, indices, dimensions.length);
      });
    }
    if(known?.type !== 1 && values.length && values.every(plain) && !values.some(complex)) {
      if(!values.some(entry => this._mat73_objects.has(entry))) {
        const fields = Array.from(new Set(values.flatMap(Object.keys)));
        if(fields.some(field => !/^[A-Za-z][A-Za-z0-9_]*$/.test(field))) {
          throw new Error(/* lang-fixed */ '@matfile: Invalid structure field name');
        }
        return { type: 2, shape, values, fields };
      }
      if(!allow_objects) {
        throw new Error(/* lang-fixed */ '@matfile: Writing MATLAB class objects is unsupported');
      }
    }
    if(known?.type === 1 || (is_array && !values.every(entry =>
      typeof entry === 'number' || typeof entry === 'boolean' || typeof entry === 'bigint' || complex(entry)))) {
      return { type: 1, storage: 21, shape, values };
    }
    const logical = values.length ? values.every(entry => typeof entry === 'boolean') : known?.logical;
    const has_complex = values.some(complex) || known?.complex;
    const bigint = values.some(entry => typeof entry === 'bigint');
    if(!values.every(entry => typeof entry === 'number' || typeof entry === 'boolean' || typeof entry === 'bigint' ||
        complex(entry)) || bigint && (!values.every(entry => typeof entry === 'bigint') || has_complex)) {
      throw new TypeError(/* lang-fixed */ '@matfile: Unsupported workspace value');
    }
    const Type = logical ? Uint8Array : has_complex ? (known?.Type === Float32Array ? Float32Array : Float64Array) :
      mat_numeric.has(value?.constructor) ? value.constructor :
        known?.Type ?? (bigint ? (values.some(entry => entry > (1n << 63n) - 1n) ? BigUint64Array : BigInt64Array) : Float64Array);
    if(bigint) {
      const min = Type === BigInt64Array ? -(1n << 63n) : 0n;
      const max = Type === BigInt64Array ? (1n << 63n) - 1n : (1n << 64n) - 1n;
      if(values.some(entry => entry < min || entry > max)) throw new RangeError(lang.string(178));
    }
    const [type, storage] = mat_numeric.get(Type);
    return { type, storage, shape, Type, values,
      flags: (logical ? mat_logical_flag : 0) | (has_complex ? mat_complex_flag : 0) };
  }

  /**
   * Reads the content of a file at the specified path.
   * @param {string} file_path Path to the file.
   * @param {...*} args
   * @returns {(Buffer|string|false)} The content of the file or false in case of an error.
   */
  readFile(...args) {
    return this.jsl.inter.env.readFileSync(...args);
  }

  /**
   * Extract substring from file using range
   * @param {string} filepath - Path to file
   * @param {Array} range - Character range [start, end]
   * @returns {string|false} Extracted substring or false if the file could not be read.
   */
  getContentFromCharRange(filepath, range) {
    const fileContent = this.readFile(filepath, "utf8");
    if(fileContent === false) return false;
    const [start, end] = range;
    return fileContent.slice(start, end);
  }

  /**
   * Writes data to a specified file synchronously. This method should overwrite the file if it already exists.
   * @param {string} file_path The path to the file where data will be written.
   * @param {Buffer|string} data The data to write to the file.
   * @param {...*} args
   * @returns {boolean} Returns true if the file was written successfully, false if an error occurred.
   */
  writeFile(...args) {
    return this.jsl.inter.env.writeFileSync(...args);
  }

  /**
   * Reads a JSON or XML file as a JavaScript structure.
   * @param {string} file_path Path to the structured file.
   * @param {Object} [options] FileType, StructSelector, JSON ParsingMode, or XML ImportAttributes and AttributeSuffix.
   * @returns {*} Parsed structure or false if the host could not read the file.
   */
  readstruct(file_path, options = {}) {
    const type = this._structFileType(file_path, options.FileType);
    const text = this.readFile(file_path, 'utf8');
    if(text === false) return false;
    if(type === 'json') {
      const data = this._parseStructJson(text.replace(/^\uFEFF/, ''), options);
      return this._selectStructJson(data, options.StructSelector ?? '');
    }

    const declaration = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|(<!DOCTYPE\b)/gi;
    for(const match of text.matchAll(declaration)) {
      if(match[1]) throw new SyntaxError(/* lang-fixed */ 'XML document type declarations are unsupported');
    }
    const validation = XMLValidator.validate(text);
    if(validation !== true) throw new SyntaxError(validation.err.msg);
    const parser = new XMLParser({
      ignoreAttributes: options.ImportAttributes === false || options.ImportAttributes === 0,
      ignoreDeclaration: true,
      ignorePiTags: true,
      parseAttributeValue: true
    });
    const suffix = this._structXmlSuffix(options);
    const read_node = fragment => {
      const roots = Object.values(parser.parse(fragment));
      if(roots.length !== 1 || Array.isArray(roots[0])) {
        throw new SyntaxError(/* lang-fixed */ 'XML requires one document root');
      }
      return this._structXmlFields(roots[0], suffix, false);
    };
    const selector = options.StructSelector ?? '';
    if(selector === '' || selector === '/') return read_node(text);
    const selection = this._selectStructXml(text, selector);
    const builder = new XMLBuilder({ preserveOrder: true, ignoreAttributes: false, suppressBooleanAttributes: false });
    const result = selection.map(node => read_node(builder.build([node])));
    return result.length === 1 ? result[0] : result;
  }

  /**
   * Writes a JavaScript structure to a JSON or XML file.
   * @param {Object|Array} value Structure to write.
   * @param {string} file_path Output file path.
   * @param {Object} [options] FileType, PrettyPrint, StructNodeName, AttributeSuffix, and PreserveInfAndNaN options.
   * @returns {boolean} Whether the file was written.
   */
  writestruct(value, file_path, options = {}) {
    const type = this._structFileType(file_path, options.FileType);
    const pretty = options.PrettyPrint !== false && options.PrettyPrint !== 0;
    let text;
    if(type === 'json') {
      text = this._writeStructJson(value, pretty, options.PreserveInfAndNaN === true || options.PreserveInfAndNaN === 1);
      if(text === undefined) throw new TypeError(/* lang-fixed */ 'Value cannot be serialized as JSON');
    } else {
      const root = options.StructNodeName ?? 'struct';
      if(typeof root !== 'string' || !struct_xml_name.test(root) || Array.isArray(value)) {
        throw new SyntaxError(/* lang-fixed */ 'XML requires a valid name and a single document root');
      }
      const entries = this._structXmlFields({ [root]: value }, this._structXmlSuffix(options), true, true);
      const builder = new XMLBuilder({
        ignoreAttributes: false,
        suppressBooleanAttributes: false,
        format: pretty,
        indentBy: '    '
      });
      text = '<?xml version="1.0" encoding="UTF-8"?>' + (pretty ? '\n' : '') + builder.build(entries);
      const validation = XMLValidator.validate(text);
      if(validation !== true) throw new SyntaxError(validation.err.msg);
    }
    return this.writeFile(file_path, text) !== false;
  }

  /**
   * Reads MATLAB's lenient JSON syntax while using the native parser to validate JSON structure.
   * @param {string} text JSON source.
   * @param {Object} options Parsing mode and per-feature overrides.
   * @returns {*} Parsed data.
   */
  _parseStructJson(text, options) {
    const lenient = (options.ParsingMode ?? 'lenient') === 'lenient';
    if(!lenient && options.ParsingMode !== 'strict') {
      throw new RangeError(/* lang-fixed */ 'JSON ParsingMode must be lenient or strict');
    }
    const enabled = option => option === undefined ? lenient : option === true || option === 1;
    const comments = enabled(options.AllowComments);
    const non_finite = enabled(options.AllowInfAndNaN);
    const trailing = enabled(options.AllowTrailingCommas);
    try {
      return JSON.parse(text);
    } catch(error) {
      if(!(comments || non_finite || trailing)) throw error;
    }
    if(comments) {
      text = text.replace(/"(?:[^"\\]|\\[\s\S])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
        token => token[0] === '"' ? token : ' ');
    }
    if(trailing) {
      text = text.replace(/"(?:[^"\\]|\\[\s\S])*"|,([ \t\r\n]*[}\]])/g, (token, closing, index, source) => {
        if(!closing) return token;
        let before = index - 1;
        while(before >= 0 && /[ \t\r\n]/.test(source[before])) before--;
        return before >= 0 && !'[{:,'.includes(source[before]) ? closing : token;
      });
    }
    if(!non_finite) return JSON.parse(text);

    // Double the marker on string values so numeric literals can never collide with user data.
    text = text.replace(/("(?:[^"\\]|\\[\s\S])*")([ \t\r\n]*:)?|(-?Inf(?:inity)?|NaN)\b(?![ \t\r\n]*:)/g,
      (token, string, key, literal) => {
        if(literal) return '"' + struct_json_prefix + literal.replace(/Inf$/, 'Infinity') + '"';
        return !key && string.startsWith('"' + struct_json_prefix) ? '"' + struct_json_prefix + string.slice(1) : token;
      });
    return JSON.parse(text, (_, value) => {
      if(typeof value !== 'string' || value[0] !== '\0') return value;
      return value[1] === '\0' ? value.slice(1) : Number(value.slice(1));
    });
  }

  /**
   * Writes JSON, with optional MATLAB literals for non-finite numbers.
   * @param {*} value Data to write.
   * @param {boolean} pretty Indent nested objects.
   * @param {boolean} preserve Preserve non-finite numbers.
   * @returns {string|undefined} Serialized data.
   */
  _writeStructJson(value, pretty, preserve) {
    const replacer = preserve ? (_, item) => {
      if(typeof item === 'number' && !Number.isFinite(item)) return '\0' + item;
      if(typeof item === 'string' && item[0] === '\0') return '\0' + item;
      return item;
    } : null;
    const text = JSON.stringify(value, replacer, pretty ? 4 : undefined);
    if(!preserve || text === undefined) return text;
    return text.replace(/("(?:[^"\\]|\\[\s\S])*")([ \t\r\n]*:)?/g, (token, string, key) => {
      if(key || !string.startsWith('"' + struct_json_prefix)) return token;
      const tail = string.slice(struct_json_prefix.length + 1);
      return tail.startsWith(struct_json_prefix) ? '"' + tail : tail.slice(0, -1);
    });
  }

  /**
   * Selects a value by RFC 6901 JSON Pointer.
   * @param {*} value Parsed document.
   * @param {string} pointer A zero-based JSON Pointer.
   * @returns {*} Selected value.
   */
  _selectStructJson(value, pointer) {
    if(pointer === '') return value;
    if(typeof pointer !== 'string' || !pointer.startsWith('/') || /~(?:[^01]|$)/.test(pointer)) {
      throw new SyntaxError(/* lang-fixed */ 'Invalid JSON Pointer');
    }
    for(const token of pointer.slice(1).split('/')) {
      const key = token.replaceAll('~1', '/').replaceAll('~0', '~');
      if(!value || typeof value !== 'object' || (Array.isArray(value) && !/^(?:0|[1-9]\d*)$/.test(key)) ||
          !Object.hasOwn(value, key)) {
        throw new RangeError(/* lang-fixed */ 'JSON Pointer did not match a value');
      }
      value = value[key];
    }
    return value;
  }

  /**
   * Selects XML elements by child or descendant paths, with optional one-based indices.
   * @param {string} text Source XML.
   * @param {string} selector Path using named steps, wildcards, or numeric indices.
   * @returns {Object[]} Matched nodes in document order, in the XML codec's ordered representation.
   */
  _selectStructXml(text, selector) {
    const invalid = () => new SyntaxError(/* lang-fixed */ 'XML StructSelector requires an element path with optional numeric indices');
    if(typeof selector !== 'string') throw invalid();
    const group = /^\((.*)\)\[([1-9]\d*)\]$/.exec(selector);
    const path = group?.[1] ?? selector;
    const position = group ? Number(group[2]) : undefined;
    const steps = Array.from(path.matchAll(/(\/{1,2})([^/]+)/g));
    if(!steps.length || steps.map(step => step[0]).join('') !== path ||
        (group && !Number.isSafeInteger(position))) throw invalid();
    const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, ignoreDeclaration: true,
      ignorePiTags: true, parseTagValue: false, trimValues: false });
    const document = { root: parser.parse(text) };
    const names = new Map(), children = new Map();
    const visit = node => {
      const name = Object.keys(node)[0];
      const elements = node[name].filter(child => Array.isArray(child[Object.keys(child)[0]]));
      names.set(node, name);
      children.set(node, elements);
      elements.forEach(visit);
    };
    visit(document);
    if(children.get(document).length !== 1) throw new SyntaxError(/* lang-fixed */ 'XML requires one document root');
    let matches = [document];
    for(const [, separator, step] of steps) {
      const [, name, index] = /^([^\[\]]+)(?:\[([1-9]\d*)\])?$/.exec(step) ?? [];
      const ordinal = Number(index);
      if(!name || (name !== '*' && !struct_xml_name.test(name)) ||
          (index && !Number.isSafeInteger(ordinal))) throw invalid();
      const selected = new Set();
      const select = parent => {
        let count = 0;
        for(const child of children.get(parent)) {
          if(name === '*' || names.get(child) === name) {
            count++;
            if(!index || count === ordinal) selected.add(child);
          }
          if(separator === '//') select(child);
        }
      };
      matches.forEach(select);
      matches = Array.from(names.keys()).filter(node => selected.has(node));
    }
    return group ? matches.slice(position - 1, position) : matches;
  }

  /**
   * Reads the XML attribute suffix from structure options.
   * @param {Object} options Structure options.
   * @returns {string} Attribute suffix.
   */
  _structXmlSuffix(options) {
    const suffix = options.AttributeSuffix ?? 'Attribute';
    if(typeof suffix !== 'string') throw new TypeError(/* lang-fixed */ 'AttributeSuffix must be a string');
    return suffix;
  }

  /**
   * Selects the structured-file codec from an option or the file suffix.
   * @param {string} file_path File name.
   * @param {string} [file_type] Explicit codec.
   * @returns {string} The codec name.
   */
  _structFileType(file_path, file_type) {
    const type = String(file_type ?? file_path.split('.').pop()).toLowerCase();
    if(type === 'json' || type === 'xml') return type;
    throw new RangeError(/* lang-fixed */ 'Structured files require JSON or XML');
  }

  /**
   * Converts between XML codec keys and structure fields.
   * @param {*} value Current value or nested structure.
   * @param {string} suffix Suffix distinguishing attributes from elements.
   * @param {boolean} write Whether to convert to codec keys.
   * @param {boolean} [document_root] Whether the current map holds the root element.
   * @returns {*} Converted value.
   */
  _structXmlFields(value, suffix, write, document_root = false) {
    if(Array.isArray(value)) return value.map(item => this._structXmlFields(item, suffix, write));
    if(write && (value == null || Number.isNaN(value))) return '';
    if(!value || typeof value !== 'object') return value;

    const fields = Object.entries(value).map(([key, item]) => {
      if(write) {
        const attribute = !document_root && suffix.length && key.endsWith(suffix);
        const name = attribute ? key.slice(0, -suffix.length) : key;
        if(!struct_xml_name.test(name) && (name !== '#text' || attribute)) {
          throw new SyntaxError(/* lang-fixed */ 'Invalid XML field name: ' + name);
        }
        if(attribute) {
          if(item && typeof item === 'object') throw new TypeError(/* lang-fixed */ 'XML attributes require scalar values');
          return ['@_' + name, item == null || Number.isNaN(item) ? '' : item];
        }
        return [name, this._structXmlFields(item, suffix, true)];
      }
      if(key.startsWith('@_')) return [key.slice(2) + suffix, item];
      if(key === '#text' && !Object.hasOwn(value, 'Text')) return ['Text', item];
      return [key, this._structXmlFields(item, suffix, false)];
    });
    if(new Set(fields.map(([key]) => key)).size !== fields.length) {
      throw new SyntaxError(/* lang-fixed */ 'XML attributes and elements map to the same structure field');
    }
    return Object.fromEntries(fields);
  }

  /**
   * Opens a binary file with the requested access and byte order.
   * @param {string} path File path.
   * @param {string} [permission='r'] Read, write, or append access.
   * @param {string} [machinefmt='native'] Byte order.
   * @returns {Object} Binary file handle.
   */
  fopen(path, permission = 'r', machinefmt = 'native') {
    const mode = permission.replace('b', '');
    if(!['r', 'r+', 'w', 'w+', 'a', 'a+'].includes(mode)) {
      throw new RangeError(/* lang-fixed */ '@fopen: Unsupported permission');
    }
    const little_endian = this._binaryByteOrder(machinefmt);
    const env = this.jsl.inter.env;
    if(typeof env.openBinaryFile !== 'function') {
      throw new Error(/* lang-fixed */ '@fopen: Binary file handles are unavailable on this host');
    }
    const adapter = env.openBinaryFile(path, mode);
    try {
      const handle = Object.freeze({ Path: path });
      const state = { adapter, mode, little_endian, position: mode === 'a' ? adapter.size() : 0, eof: false, closed: false };
      state.release = this.jsl.addForCleanup(handle, () => this._binaryClose(state));
      this._binary_files.set(handle, state);
      return handle;
    } catch(error) {
      adapter.close();
      throw error;
    }
  }

  /**
   * Reads typed binary values and the number of values read.
   * @param {Object} file Open file.
   * @param {number|number[]} [size] Scalar count or two-dimensional output size.
   * @param {string} [precision] Source and optional output precision.
   * @param {number} [skip] Bytes to skip after a value or precision block.
   * @param {string} [machinefmt] Byte order override.
   * @returns {Array} Values and count.
   */
  fread(file, size, precision, skip, machinefmt) {
    return this._binaryRead(this._binaryState(file), size, precision, skip, machinefmt);
  }

  /**
   * Writes typed binary values in column-major order.
   * @param {Object} file Open file.
   * @param {Array|TypedArray|number} data Values to write.
   * @param {string} [precision] Output precision.
   * @param {number} [skip] Bytes to skip after a value or precision block.
   * @param {string} [machinefmt] Byte order override.
   * @returns {number} Number of values written.
   */
  fwrite(file, data, precision, skip, machinefmt) {
    return this._binaryWrite(this._binaryState(file), data, precision, skip, machinefmt);
  }

  /**
   * Moves a binary file cursor.
   * @param {Object} file Open file.
   * @param {number} offset Byte offset relative to the origin.
   * @param {number|string} [origin='bof'] Beginning, current position, or end.
   * @returns {number} Zero on success.
   */
  fseek(file, offset, origin) {
    return this._binarySeek(this._binaryState(file), offset, origin);
  }

  /**
   * Reads the current byte position of an open binary file.
   * @param {Object} file Open file.
   * @returns {number} Byte position.
   */
  ftell(file) {
    return this._binaryTell(this._binaryState(file));
  }

  /**
   * Moves the binary file cursor to the start and clears its EOF flag.
   * @param {Object} file Open file.
   * @returns {number} Zero on success.
   */
  frewind(file) {
    return this._binarySeek(this._binaryState(file), 0);
  }

  /**
   * Checks whether a read on a binary file encountered end of file.
   * @param {Object} file Open file.
   * @returns {boolean} End-of-file state.
   */
  feof(file) {
    return this._binaryEof(this._binaryState(file));
  }

  /**
   * Closes an open binary file and releases its handle.
   * @param {Object} file File to close.
   * @returns {number} Zero on success.
   */
  fclose(file) {
    return this._binaryClose(this._binaryState(file));
  }

  /**
   * Opens a datastore for delimited text or files with an explicit reader.
   * @param {string|string[]} location Files, folders, or wildcard patterns.
   * @param {Object} [options] Datastore options.
   * @returns {Object} Datastore.
   */
  datastore(location, options = {}) {
    return options.ReadFcn ? this.fileDatastore(location, options) : this.tabularTextDatastore(location, options);
  }

  /**
   * Opens a datastore that reads one file per block through a supplied function.
   * @param {string|string[]} location Files, folders, or wildcard patterns.
   * @param {Object} options ReadFcn and optional file selection options.
   * @returns {Object} File datastore.
   */
  fileDatastore(location, options) {
    if(typeof options?.ReadFcn !== 'function') {
      throw new TypeError(/* lang-fixed */ '@fileDatastore: ReadFcn must be a function');
    }
    const files = this._datastoreFiles(location, options);
    const read = options.ReadFcn;
    return this._createDatastore(files, async function*(paths) {
      for(const path of paths) yield { data: await read(path), info: { Filename: path } };
    });
  }

  /**
   * Opens a streaming datastore for delimited text files.
   * @param {string|string[]} location Files, folders, or wildcard patterns.
   * @param {Object} [options] ReadSize, Delimiter, SelectedVariableNames, and parser options.
   * @returns {Object} Table datastore.
   */
  tabularTextDatastore(location, options = {}) {
    const read_size = options.ReadSize ?? 20000;
    if(!Number.isSafeInteger(read_size) || read_size < 1) {
      throw new RangeError(/* lang-fixed */ '@tabularTextDatastore: ReadSize must be a positive integer');
    }
    const files = this._datastoreFiles(location, { FileExtensions: ['.csv', '.tsv', '.txt'], ...options });
    return this._createDatastore(files, paths => this._readTableDatastore(paths, options, read_size),
      chunks => this._mergeDatastoreTables(chunks));
  }

  /**
   * Concatenates datastore chunks with matching columns.
   * @param {PRDC_JSLAB_TABLE[]} chunks Table blocks.
   * @returns {PRDC_JSLAB_TABLE} Merged table.
   */
  _mergeDatastoreTables(chunks) {
    const table_service = this.jsl.inter.table;
    if(!chunks.length) return table_service.table();
    const names = chunks[0].VariableNames;
    const columns = Object.fromEntries(names.map(name => [name, []]));
    for(const chunk of chunks) {
      if(chunk.VariableNames.length !== names.length || names.some((name, index) => chunk.VariableNames[index] !== name)) {
        throw new Error(/* lang-fixed */ '@readall: Datastore tables must have matching columns');
      }
      for(const name of names) {
        for(const value of chunk.getVariable(name)) columns[name].push(value);
      }
    }
    return table_service.table(columns, { VariableNames: names });
  }

  /**
   * Resolves datastore files in source order.
   * @param {string|string[]} location File or pattern input.
   * @param {Object} options FileExtensions and IncludeSubfolders options.
   * @returns {string[]} Resolved files.
   */
  _datastoreFiles(location, options) {
    const env = this.jsl.inter.env;
    const inputs = Array.isArray(location) ? location : [location];
    const allowed = options.FileExtensions?.map(extension => extension.toLowerCase().replace(/^\.?/, '.'));
    const files = [];
    for(const input of inputs) {
      if(typeof input !== 'string' || !input.length) throw new TypeError(/* lang-fixed */ 'Invalid datastore path');
      const path = env.pathIsAbsolute(input) ? input : env.pathJoin(this.jsl.current_path, input);
      if(env.checkFile(path)) {
        files.push(path);
        continue;
      }
      let matches;
      if(env.checkDirectory(path)) {
        matches = options.IncludeSubfolders ? this.allFilesInFolder(path) : this.filesInFolder(path);
      } else if(/[*?\[]/.test(input) && typeof env.globFiles === 'function') {
        matches = env.globFiles(input);
      }
      if(!Array.isArray(matches)) throw new Error(/* lang-fixed */ 'Datastore location does not exist: ' + input);
      files.push(...matches.sort());
    }
    return [...new Set(files)].filter(path => !allowed || allowed.includes(env.pathExtName(path).toLowerCase()));
  }

  /**
   * Streams UTF-8 text from an injected range reader.
   * @param {string} path Source file.
   * @param {number} max_bytes Chunk size.
   * @returns {Iterable<string>} Decoded chunks.
   */
  *_readDatastoreText(path, max_bytes) {
    const env = this.jsl.inter.env;
    if(typeof env.openBinaryFile !== 'function') {
      throw new Error(/* lang-fixed */ 'Streaming tabular text is unavailable on this host');
    }
    const file = env.openBinaryFile(path, 'r');
    const decoder = new TextDecoder();
    try {
      const chunk = new Uint8Array(max_bytes);
      let position = 0;
      for(let count = file.read(chunk, position); count; count = file.read(chunk, position)) {
        position += count;
        yield decoder.decode(chunk.subarray(0, count), { stream: true });
      }
      yield decoder.decode();
    } finally {
      file.close();
    }
  }

  /**
   * Reads tabular files as bounded table blocks.
   * @param {string[]} paths Source files.
   * @param {Object} options Parsing options.
   * @param {number} read_size Maximum rows per block.
   * @returns {AsyncIterable<Object>} Table blocks and file metadata.
   */
  async *_readTableDatastore(paths, options, read_size) {
    const { format, table } = this.jsl.inter;
    for(const path of paths) {
      let names, selected, delimiter;
      let rows = [];
      const info = { Filename: path };
      const output = () => {
        const columns = Object.fromEntries(selected.map(name => [name, []]));
        for(const name of selected) {
          const column = names.indexOf(name);
          if(column < 0) throw new Error(/* lang-fixed */ 'Datastore variable does not exist: ' + name);
          for(const row of rows) columns[name].push(format.parseCsvScalar(row[column] ?? '', {
            convert: options.Convert !== false, parse_dates: options.ParseDates !== false,
            missing_tokens: options.TreatAsMissing
          }));
        }
        return { data: table.table(columns, { VariableNames: selected }), info };
      };
      for(const record of format._csvRecordChunks(this._readDatastoreText(path, 65536))) {
        if(!record.trim()) continue;
        delimiter ??= options.Delimiter || format.detectDelimiter(record);
        const fields = format.parseCsvLine(record, delimiter);
        if(!names) {
          const has_header = options.ReadVariableNames !== false;
          names = has_header ? fields.map((field, index) => field.trim() || 'Var' + (index + 1)) :
            fields.map((_, index) => 'Var' + (index + 1));
          selected = Array.from(options.SelectedVariableNames ?? names);
          if(has_header) continue;
        }
        if(fields.length > names.length) {
          throw new RangeError(/* lang-fixed */ 'Datastore record has more fields than its header: ' + path);
        }
        rows.push(fields);
        if(rows.length === read_size) {
          yield output();
          rows = [];
        }
      }
      if(rows.length) yield output();
    }
  }

  /**
   * Deletes a specified file synchronously.
   * @param {string} file_path The path to the file that should be deleted.
   * @returns {boolean} Returns true if the file was deleted successfully, false if an error occurred.
   */
  deleteFile(file_path) {
    return this.jsl.inter.env.rmSync(file_path);
  }

  /**
   * Reads the contents of a directory synchronously.
   * @param {string} folder The path to the directory.
   * @param {...*} args
   * @returns {string[]|false} An array of filenames or false in case of an error.
   */
  readDir(...args) {
    return this.jsl.inter.env.readDir(...args);
  }

  /**
   * Deletes a directory and its contents synchronously.
   * @param {string} file_path The directory path.
   * @returns {boolean} Whether the removal succeeded.
   */
  deleteDir(file_path) {
    return this.jsl.inter.env.rmSync(file_path);
  }

  /**
   * Moves a file from source to destination.
   * @param {string} source - The path to the source file.
   * @param {string} destination - The path to the destination file.
   * @returns {boolean} Whether the file was moved.
   */
  moveFile(source, destination) {
    const { env, path } = this.jsl.inter;
    try {
      if(path.comparePaths(source, destination)) return true;
      const moved = env.moveFileSync?.(source, destination);
      if(moved !== undefined) return moved;
      if(env.copyFileSync(source, destination) === false) return false;
      return env.rmSync(source) !== false;
    } catch(err) {
      env.error('@moveFile: ' + err, false);
      return false;
    }
  }

  /**
   * Copies a file from source to destination.
   * @param {string} source - The path to the source file.
   * @param {string} destination - The path to the destination file.
   * @returns {boolean} Whether the file was copied.
   */
  copyFile(source, destination) {
    const { env, path } = this.jsl.inter;
    try {
      if(path.comparePaths(source, destination)) return true;
      return env.copyFileSync(source, destination) !== false;
    } catch(err) {
      env.error('@copyFile: ' + err, false);
      return false;
    }
  }

  /**
   * Lists files in a specified folder, optionally filtering by extension.
   * @param {string} folder Path to the folder.
   * @param {string} [ext] File extension filter. The default lists filenames containing a dot.
   * @returns {string[]|void} Array of file paths matching the extension in the specified folder.
   */
  filesInFolder(folder, ext) {
    const env = this.jsl.inter.env;
    const entries = env._readDirMetadata?.(folder) ?? env.readDir(folder, { withFileTypes: true });
    if(Array.isArray(entries)) {
      return entries
        .filter(entry => !(entry.isdir ?? entry.isDirectory()) &&
          (ext ? entry.name.endsWith('.' + ext) : entry.name.includes('.')))
        .map(entry => env.pathJoin(folder, entry.name));
    } else {
      this.jsl.inter.env.error('@filesInFolder: ' + this.jsl.inter.lang.string(128) + ': ' + folder);
    }
    return false;
  }

  /**
   * Lists all files in a specified folder
   * @param {string} folder Path to the folder.
   * @returns {string[]|false} Array of file names or false when a directory cannot be read.
   */
  allFilesInFolder(folder) {
    const env = this.jsl.inter.env;
    const files = [];
    const pending = [];
    const openFolder = path => {
      try {
        const entries = env._readDirMetadata?.(path) ?? env.readDir(path, { withFileTypes: true });
        if(!Array.isArray(entries)) return false;
        pending.push({ path, entries: entries[Symbol.iterator]() });
        return true;
      } catch {
        return false;
      }
    };
    if(!openFolder(folder)) return false;
    while(pending.length) {
      const current = pending.at(-1);
      const { done, value: entry } = current.entries.next();
      if(done) {
        pending.pop();
      } else if(entry.isdir ?? entry.isDirectory()) {
        if(!openFolder(env.pathJoin(current.path, entry.name))) return false;
      } else {
        files.push(entry.name);
      }
    }
    return files;
  }

  /**
   * Normalizes open dialog return values across Electron sync/async APIs.
   * @param {*} result Return value from an open dialog call.
   * @param {string} caller Name of the caller for error reporting.
   * @returns {*} File path list/string, or an empty array when canceled.
   */
  _normalizeOpenDialogResult(result, caller) {
    if(result === undefined || result === false || result === null) {
      if(caller) {
        this.jsl.inter.env.error(caller + ': ' + this.jsl.inter.lang.string(126));
      }
      return [];
    }
    if(typeof result === 'object' && !Array.isArray(result)) {
      if(result.canceled || !Array.isArray(result.filePaths)) {
        if(caller) {
          this.jsl.inter.env.error(caller + ': ' + this.jsl.inter.lang.string(126));
        }
        return [];
      }
      return result.filePaths;
    }
    return result;
  }

  /**
   * Opens a file picker, using an asynchronous picker when required by the host.
   * @param {Object} options Configuration options for the dialog.
   * @returns {string|string[]|Promise<string|string[]>} Selected paths or an empty array after cancellation.
   */
  chooseFile(options) {
    return this._choosePath(options, '@chooseFile');
  }

  /**
   * Opens a directory picker, using an asynchronous picker when required by the host.
   * @param {Object} [options_in] Picker configuration.
   * @returns {string|string[]|Promise<string|string[]>} Selected paths or an empty array after cancellation.
   */
  chooseFolder(options_in) {
    return this._choosePath({ properties: ['openDirectory'], ...options_in }, '@chooseFolder');
  }

  /**
   * Retrieves a default path based on a specified type.
   * @param {string} type Type of the default path (e.g., 'root', 'documents').
   * @returns {string} The default path for the specified type.
   */
  getDefaultPath(type) {
    return this.jsl.inter.env.getDefaultPath(type);
  }

  /**
   * Opens the specified folder in the system's file manager.
   * @param {string} filepath Path to the folder.
   * @returns {void}
   */
  openFolder(filepath) {
    this.jsl.inter.env.openFolder(filepath);
  }

  /**
   * Creates a directory at the specified path if it does not already exist.
   * This method delegates the directory creation task to the environment's makeDirectory function.
   * @param {string} directory - The path where the directory will be created.
   * @returns {boolean} True if the directory was successfully created or already exists, false if an error occurred.
   */
  makeDirectory(directory) {
    return this.jsl.inter.env.makeDirectory(directory);
  }

  /**
   * Alias for makeDirectory. Creates a directory at the specified path if it does not already exist.
   * This method delegates the directory creation task to the environment's makeDirectory function.
   * @param {string} directory - The path where the directory will be created.
   * @returns {boolean} True if the directory was successfully created or already exists, false if an error occurred.
   */
  mkdir(directory) {
    return this.jsl.inter.env.makeDirectory(directory);
  }

  /**
   * Opens the specified directory in the system's file manager. Alias for `openFolder`.
   * @param {string} filepath Path to the directory.
   * @returns {void}
   */
  openDir(filepath) {
    this.jsl.inter.env.openDir(filepath);
  }

  /**
   * Shows the specified folder in the system's file manager. Alias for `openFolder`.
   * @param {string} filepath Path to the folder.
   * @returns {void}
   */
  showFolder(filepath) {
    this.jsl.inter.env.openFolder(filepath);
  }

  /**
   * Shows the specified directory in the system's file manager. Alias for `openDir`.
   * @param {string} filepath Path to the directory.
   * @returns {void}
   */
  showDir(filepath) {
    this.jsl.inter.env.openDir(filepath);
  }

  /**
   * Opens the program's root folder in the system's file manager.
   * @returns {void}
   */
  openProgramFolder() {
    this.jsl.inter.env.openFolder(this.jsl.inter.env.getDefaultPath('root'));
  }

  /**
   * Shows the specified file in its containing folder within the system's file manager.
   * @param {string} filepath Path to the file.
   * @returns {void}
   */
  showFileInFolder(filepath) {
    this.jsl.inter.env.showFileInFolder(filepath);
  }

  /**
   * Shows the specified file in its containing directory within the system's file manager. Alias for `showFileInFolder`.
   * @param {string} filepath Path to the file.
   * @returns {void}
   */
  showFileInDir(filepath) {
    this.jsl.inter.env.showFileInDir(filepath);
  }

  /**
   * Reads a CSV file as trimmed strings, including quoted fields.
   * @param {string} filePath - Path to the CSV file.
   * @param {string} delimiter - Delimiter used in the CSV file (e.g., ',', ';', '\t').
   * @param {boolean} [hasHeader]
   * @returns {Array<Object|Array<string>>|false} Parsed rows or false if the file could not be read.
   */
  readcsv(filePath, delimiter = ',', hasHeader = false) {
    const { env, format } = this.jsl.inter;
    const data = env.readFileSync(filePath, 'utf-8');
    if(data === false) return false;
    const rows = format.parseCsvText(data, delimiter);
    for(const row of rows) {
      for(let i = 0; i < row.length; i++) row[i] = row[i].trim();
    }
    if(!hasHeader || !rows.length) return rows;
    const headers = rows.shift();
    return rows.map(row => Object.fromEntries(headers.map((header, index) => [header, row[index]])));
  }

  /**
   * Checks if the specified file exists.
   * @param {string} file - The path to the file to check.
   * @returns {*}
   */
  checkFile(file) {
    return this.jsl.inter.env.checkFile(file);
  }

  /**
   * Checks if the specified file exists.
   * @param {string} file - The path to the file to check.
   * @returns {*}
   */
  existFile(file) {
    return this.checkFile(file);
  }

  /**
   * Checks if the specified directory exists.
   * @param {string} directory - The path to the directory to check.
   * @returns {*}
   */
  checkDirectory(directory) {
    return this.jsl.inter.env.checkDirectory(directory);
  }

  /**
   * Checks if the specified directory exists.
   * @param {string} directory - The path to the directory to check.
   * @returns {*}
   */
  existDirectory(directory) {
    return this.checkDirectory(directory);
  }

  /**
   * Recursively copies a directory from the source path to the destination path.
   * @param {string} src - The source directory path.
   * @param {string} dest - The destination directory path.
   * @returns {void|false} False if the source or target could not be copied.
   */
  copyDir(src, dest) {
    // Check if the source directory exists
    const env = this.jsl.inter.env;
    if(!env.checkDirectory(src)) {
      env.error('@copyDir: ' + this.jsl.inter.lang.string(173));
      return false;
    }
    const relative = env.pathRelative(env._pathForDirectoryCopy?.(src) ?? src,
      env._pathForDirectoryCopy?.(dest) ?? dest);
    if(!relative) return;
    if(!env.pathIsAbsolute(relative) && relative !== '..' && !/^\.\.[\\/]/.test(relative)) {
      env.error('@copyDir: ' + this.jsl.inter.lang.string(789));
      return false;
    }
    const entries = env._readDirMetadata?.(src) ?? env.readDir(src, { withFileTypes: true });
    if(!Array.isArray(entries) || env.makeDirectory(dest) === false) return false;

    // Iterate through each entry (file or directory)
    for(const entry of entries) {
      const src_path = this.jsl.inter.env.pathJoin(src, entry.name);
      const dest_path = this.jsl.inter.env.pathJoin(dest, entry.name);

      if(entry.isdir ?? entry.isDirectory()) {
        // Recursively copy directories
        if(this.copyDir(src_path, dest_path) === false) return false;
      } else {
        // Copy files
        if(env.copyFileSync(src_path, dest_path) === false) return false;
      }
    }
  }

  /**
   * Copies a folder from the source path to the destination path.
   * @param {string} src - The source folder path.
   * @param {string} dest - The destination folder path.
   * @returns {*}
   */
  copyFolder(src, dest) {
    return this.copyDir(src, dest);
  }

  /**
   * Copies a directory from the source path to the destination path.
   * @param {string} src - The source directory path.
   * @param {string} dest - The destination directory path.
   * @returns {*}
   */
  cp(src, dest) {
    return this.copyDir(src, dest);
  }

  /**
   * Extracts a 7z archive into the destination directory.
   * @param {string} src - The source 7z archive path.
   * @param {string} dest - The destination directory path.
   * @returns {void|false} False if extraction fails.
   */
  copyDir7z(src, dest) {
    const env = this.jsl.inter.env;
    const source = env._resolveFsPath?.(src) ?? src;
    const destination = env._resolveFsPath?.(dest) ?? dest;
    const result = env.spawnSync(env.bin7zip, ['x', '-o' + destination, '-y', '--', source],
      { stdio: 'ignore', windowsHide: true });
    if(result?.status !== 0) {
      if(result) env.error('@copyDir7z: ' + this.jsl.inter.lang.string(790) + (result.error ? ' ' + result.error.message : ''));
      return false;
    }
  }

  /**
   * Selects paths using the available dialog API and normalizes its result.
   * @param {Object} options Dialog options.
   * @param {string} [caller] Calling command name used for cancellation errors.
   * @returns {*} Selected paths or their promise.
   */
  _choosePath(options, caller) {
    const signal = this.jsl.inter.execution?.signal?.();
    if(signal?.aborted) return [];
    var file_path;
    if(typeof this.jsl.inter.env.showOpenDialogSync == 'function') {
      file_path = this.jsl.inter.env.showOpenDialogSync(options);
    }
    if(signal?.aborted) return [];
    if(file_path === false && typeof this.jsl.inter.env.showOpenDialog == 'function') {
      file_path = this.jsl.inter.env.showOpenDialog(options);
    } else if(typeof file_path === 'undefined' &&
        typeof this.jsl.inter.env.showOpenDialogSync != 'function' &&
        typeof this.jsl.inter.env.showOpenDialog == 'function') {
      file_path = this.jsl.inter.env.showOpenDialog(options);
    }
    const NativePromise = this.jsl._Promise || Promise;
    const completion = PRDC_JSLAB_EXECUTION.callbackCompletion(file_path, NativePromise);
    if(completion) {
      // The evaluation owns the outer wait so interruption rejects even when workspace cleanup aborts the picker.
      const pending = PRDC_JSLAB_EXECUTION.waitForOperation(completion, signal, NativePromise);
      return this.jsl.awaitResource(pending).then(out =>
        signal?.aborted ? [] : this._normalizeOpenDialogResult(out, caller));
    }
    return this._normalizeOpenDialogResult(file_path, caller);
  }

  /**
   * Selects an export target through async dialogs with a synchronous fallback.
   * @param {Object} options Save dialog options.
   * @param {AbortSignal} [signal] Lifetime of the owner, defaulting to the current workspace.
   * @returns {Promise<*>} Selected target or no target after cancellation.
   */
  async _chooseSaveTarget(options, signal = this.jsl.inter.execution?.signal?.()) {
    const env = this.jsl.inter.env;
    if(signal?.aborted) return;
    var save_target = false;
    if(typeof env.showSaveDialog == 'function') {
      const pending = PRDC_JSLAB_EXECUTION.waitForOperation(env.showSaveDialog(options, signal), signal,
        this.jsl._Promise || Promise);
      save_target = await this.jsl.awaitResource(pending);
      if(signal?.aborted || save_target?.canceled) {
        return;
      }
    }
    if(!save_target && typeof env.showSaveDialogSync === 'function') {
      save_target = env.showSaveDialogSync(options);
    }
    return signal?.aborted ? undefined : save_target;
  }

  /**
   * Resolves a directory relative to the active workspace.
   * @param {string} path Candidate directory.
   * @returns {string|false} Resolved path when it is a directory.
   */
  _resolveWorkspaceDirectory(path) {
    const { env } = this.jsl.inter;
    const candidate = env._resolveFsPath?.(path) ?? env.pathResolve(path);
    return env.checkDirectory(candidate) ? candidate : false;
  }

  /**
   * Writes data to a selected browser file handle or a filesystem path.
   * @param {Object|string} save_target Selected save target or file path.
   * @param {*} data Data to write.
   * @param {Object} [options={}] MIME type and fallback path options.
   * @returns {Promise<*>} Host save result.
   */
  async _writeSaveTarget(save_target, data, options = {}) {
    var file_path = typeof save_target == 'object' && save_target !== null
      ? save_target.filePath
      : save_target;
    file_path = options.filePath || file_path;
    if(typeof this.jsl.inter.env.saveLocalFile == 'function' &&
        save_target && typeof save_target == 'object') {
      var result = await this.jsl.inter.env.saveLocalFile(save_target, data,
        { ...options, filePath: file_path });
      if(result !== false) {
        return result;
      }
    }
    return this.jsl.inter.env.writeFileSync(file_path, data);
  }

  /**
   * Resolves a module directory or asks the user to choose one.
   * @param {string} path Candidate module directory.
   * @param {string} caller Calling command name.
   * @returns {string|false} Resolved directory or cancellation.
   */
  _resolveModuleDirectory(path, caller) {
    if(typeof path === 'string' && path.length) {
      path = this._resolveWorkspaceDirectory(path) || this.jsl.pathResolve(path);
      if(!path) return false;
    } else if(!path) {
      var selection = this.jsl.inter.env.showOpenDialogSync({
        title: this.jsl.inter.lang.currentString(141),
        buttonLabel: this.jsl.inter.lang.currentString(142),
        properties: ['openDirectory']
      });
      path = typeof selection === 'string' ? selection : !selection?.canceled && (selection?.filePaths || selection)?.[0];
      if(!path) {
        this.jsl.inter.env.error(caller + ': ' + this.jsl.inter.lang.string(119) + '.');
        return false;
      }
    }
    return this.jsl.inter.env.addPathSep(path);
  }


  /**
   * Resolves a binary file handle issued by this module.
   * @param {Object} file Binary file handle.
   * @returns {Object} Local handle state.
   */
  _binaryState(file) {
    const state = this._binary_files.get(file);
    if(!state) throw new TypeError(/* lang-fixed */ 'Expected a binary file handle');
    return state;
  }

  /**
   * Interprets MATLAB byte-order names.
   * @param {string} machinefmt Byte-order name.
   * @returns {boolean} Whether the file is little-endian.
   */
  _binaryByteOrder(machinefmt) {
    if(['l', 'ieee-le'].includes(machinefmt)) return true;
    if(['b', 'ieee-be'].includes(machinefmt)) return false;
    if(['n', 'native'].includes(machinefmt)) return new Uint8Array(Uint16Array.of(1).buffer)[0] === 1;
    throw new RangeError(/* lang-fixed */ 'Unsupported binary file byte order');
  }

  /**
   * Reads values at the cursor, returning the values and number read.
   * @param {number|number[]} [size=Infinity] Count or column-major matrix dimensions.
   * @param {string} [precision='uint8'] Input and optional output precision.
   * @param {number} [skip=0] Bytes skipped after a complete block.
   * @param {string} [machinefmt] Byte-order override.
   * @param {Object} state Open binary file state and cursor.
   * @returns {Array} Values and count.
   */
  _binaryRead(state, size = Infinity, precision = 'uint8', skip = 0, machinefmt) {
    this._checkBinaryOpen(state);
    if(state.mode !== 'r' && !state.mode.endsWith('+')) {
      throw new Error(/* lang-fixed */ 'The binary file is not open for reading');
    }
    const dimensions = Array.isArray(size) ? size : [1, size];
    const [rows, cols] = dimensions;
    const is_count = value => Number.isSafeInteger(value) && value >= 0;
    if(dimensions.length !== 2 || !is_count(rows) || (!is_count(cols) && cols !== Infinity) || !is_count(skip) ||
        (rows > 0 && cols !== Infinity && !is_count(rows * cols))) {
      throw new RangeError(/* lang-fixed */ 'Invalid binary read count or skip');
    }
    const order = machinefmt === undefined ? state.little_endian : this._binaryByteOrder(machinefmt);
    const { bytes, read, convert, block } = this._binaryPrecision(precision);
    const count = rows === 0 ? 0 : rows * cols;
    const values = [];
    let block_left = block;
    while(values.length < count) {
      const requested = Math.min(count - values.length, 8192, skip ? block_left : Infinity);
      const buffer = new Uint8Array(requested * bytes);
      let read_bytes = 0;
      while(read_bytes < buffer.length) {
        const received = state.adapter.read(buffer.subarray(read_bytes), state.position);
        if(received === 0) break;
        state.position += received;
        read_bytes += received;
      }
      const view = new DataView(buffer.buffer);
      const received = Math.floor(read_bytes / bytes);
      for(let index = 0; index < received; index++) values.push(convert(view[read](index * bytes, order)));
      if(read_bytes < buffer.length) {
        state.eof = true;
        break;
      }
      if(skip) {
        block_left -= received;
        if(block_left === 0) {
          const end = state.adapter.size();
          state.position = Math.min(state.position + skip, end);
          block_left = block;
        }
      }
    }
    if(!Array.isArray(size)) return [values, values.length];
    const width = rows ? Math.ceil(values.length / rows) : 0;
    return [Array.from({ length: rows }, (_, row) =>
      Array.from({ length: width }, (_, col) => values[col * rows + row] ?? convert(0))), values.length];
  }

  /**
   * Writes values at the cursor in column-major order.
   * @param {number|Array|TypedArray} data Values to encode.
   * @param {string} [precision='uint8'] Output precision.
   * @param {number} [skip=0] Bytes skipped before each block.
   * @param {string} [machinefmt] Byte-order override.
   * @param {Object} state Open binary file state and cursor.
   * @returns {number} Count written.
   */
  _binaryWrite(state, data, precision = 'uint8', skip = 0, machinefmt) {
    this._checkBinaryOpen(state);
    if(state.mode === 'r') throw new Error(/* lang-fixed */ 'The binary file is not open for writing');
    if(!Number.isSafeInteger(skip) || skip < 0) throw new RangeError(/* lang-fixed */ 'Invalid binary write skip');
    const order = machinefmt === undefined ? state.little_endian : this._binaryByteOrder(machinefmt);
    const { bytes, write, block, source } = this._binaryPrecision(precision);
    const is_vector = value => Array.isArray(value) || (ArrayBuffer.isView(value) && typeof value.length === 'number');
    const nested = is_vector(data) && is_vector(data[0]);
    const rows = nested ? data.length : 1;
    const cols = nested ? data[0].length : (is_vector(data) ? data.length : 1);
    if(nested && data.some(row => !is_vector(row) || row.length !== cols)) {
      throw new RangeError(/* lang-fixed */ 'Binary write requires rectangular data');
    }
    if(skip && state.mode.startsWith('a')) throw new RangeError(/* lang-fixed */ 'Binary write skips require non-append access');
    let written = 0, block_left = block;
    while(written < rows * cols) {
      if(skip && block_left === block) state.position += skip;
      if(state.mode.startsWith('a')) state.position = state.adapter.size();
      const count = Math.min(rows * cols - written, 8192, skip ? block_left : Infinity);
      const buffer = new Uint8Array(count * bytes);
      const view = new DataView(buffer.buffer);
      for(let index = 0; index < count; index++) {
        const offset = written + index;
        const value = nested ? data[offset % rows][Math.floor(offset / rows)] : (is_vector(data) ? data[offset] : data);
        view[write](index * bytes, source(value), order);
      }
      let sent = 0;
      while(sent < buffer.length) {
        const count_bytes = state.adapter.write(buffer.subarray(sent), state.position);
        if(count_bytes === 0) throw new Error(/* lang-fixed */ 'Binary file write made no progress');
        sent += count_bytes;
        state.position += count_bytes;
      }
      written += count;
      if(skip) {
        block_left -= count;
        if(!block_left) block_left = block;
      }
    }
    return written;
  }

  /**
   * Updates the cursor and clears EOF after a successful seek.
   * @param {number} offset Offset in bytes.
   * @param {number|string} [origin='bof'] Seek origin.
   * @param {Object} state Open binary file state and cursor.
   * @returns {number} Zero on success or -1 for an invalid position.
   */
  _binarySeek(state, offset, origin = 'bof') {
    this._checkBinaryOpen(state);
    const end = state.adapter.size();
    const base = origin === -1 || origin === 'bof' ? 0 : origin === 0 || origin === 'cof' ? state.position :
      (origin === 1 || origin === 'eof' ? end : NaN);
    const next = base + offset;
    if(!Number.isSafeInteger(offset) || !Number.isSafeInteger(next) || next < 0 || next > end ||
        (state.mode.startsWith('a') && next !== end)) return -1;
    state.position = next;
    state.eof = false;
    return 0;
  }

  /**
   * Returns the current position of an open binary file.
   * @param {Object} state Open binary file state and cursor.
   * @returns {number} Current byte position.
   */
  _binaryTell(state) {
    this._checkBinaryOpen(state);
    return state.position;
  }

  /**
   * Returns the end-of-file flag of an open binary file.
   * @param {Object} state Open binary file state and cursor.
   * @returns {boolean} Whether a read encountered EOF.
   */
  _binaryEof(state) {
    this._checkBinaryOpen(state);
    return state.eof;
  }

  /**
   * Closes a binary file through its host adapter.
   * @param {Object} state Open binary file state and cursor.
   * @returns {number} Close status.
   */
  _binaryClose(state) {
    if(!state.closed) {
      state.adapter.close();
      state.closed = true;
      state.release();
    }
    return 0;
  }

  /**
   * Rejects operations on a closed binary file.
   * @param {Object} state Binary file state to validate.
   * @returns {void}
   */
  _checkBinaryOpen(state) {
    if(state.closed) throw new Error(/* lang-fixed */ 'The binary file is closed');
  }

  /**
   * Parses a MATLAB binary precision and selects byte conversions.
   * @param {string} specification Input and optional output type and block size.
   * @returns {Object} Byte width, block length, DataView methods, and value conversion functions.
   */
  _binaryPrecision(specification) {
    const types = {
      int8: ['Int8', 1], uint8: ['Uint8', 1],
      int16: ['Int16', 2], uint16: ['Uint16', 2],
      int32: ['Int32', 4], uint32: ['Uint32', 4],
      int64: ['BigInt64', 8], uint64: ['BigUint64', 8],
      single: ['Float32', 4], double: ['Float64', 8]
    };
    const parts = /^(\*|[1-9]\d*\*)?([a-z0-9]+)(?:=>([a-z0-9]+))?$/.exec(specification);
    const block = parts?.[1] && parts[1] !== '*' ? Number(parts[1].slice(0, -1)) : 1;
    const input_type = parts?.[2], output_type = parts?.[3] ?? (parts?.[1] === '*' ? input_type : 'double');
    if(!Object.hasOwn(types, input_type) || !Object.hasOwn(types, output_type) || !Number.isSafeInteger(block)) {
      throw new RangeError(/* lang-fixed */ 'Unsupported binary precision');
    }
    const [method, bytes] = types[input_type];
    const makeConverter = type => {
      const [kind, width] = types[type];
      if(type === 'double') return Number;
      if(type === 'single') return value => Math.fround(Number(value));
      const signed = kind === 'Int' + (width * 8) || kind === 'BigInt64';
      const limit = 1n << BigInt(width * 8 - Number(signed));
      const lower = signed ? -limit : 0n;
      const upper = limit - 1n;
      return value => {
        let integer;
        if(typeof value === 'bigint') integer = value;
        else if(value === Infinity) integer = upper;
        else if(value === -Infinity) integer = lower;
        else integer = Number.isNaN(Number(value)) ? 0n : BigInt(Math.sign(value) * Math.round(Math.abs(value)));
        integer = integer < lower ? lower : (integer > upper ? upper : integer);
        return width === 8 ? integer : Number(integer);
      };
    };
    return { bytes, block, read: 'get' + method, write: 'set' + method,
      convert: makeConverter(output_type), source: makeConverter(input_type) };
  }

  /**
   * Creates a plain datastore handle backed by a local reader and cursor.
   * @param {string[]} files Input files.
   * @param {Function} factory Factory returning a restartable async iterator.
   * @param {Function} [merge] Combines blocks for readall.
   * @returns {Object} Datastore handle.
   */
  _createDatastore(files, factory, merge = chunks => chunks) {
    const state = { files: Object.freeze(files.slice()), factory, merge, done: false, tail: Promise.resolve() };
    const handle = Object.freeze({
      Files: state.files,
      hasdata: () => this._datastoreHasData(state),
      read: options => this._readDatastore(state, options),
      reset: () => this._resetDatastore(state),
      preview: () => this._previewDatastore(state),
      readall: () => this._readAllDatastore(state),
      subset: indices => this._subsetDatastore(state, indices),
      numpartitions: () => this._datastorePartitions(state),
      partition: (count, index) => this._partitionDatastore(state, count, index),
      transform: operation => this._transformDatastore(state, operation),
      combine: (...others) => this._combineDatastores(state, ...others),
      writeall: (directory, options) => this._writeAllDatastore(state, directory, options)
    });
    this._datastore_readers.set(handle, state);
    return handle;
  }

  /**
   * Resolves a datastore made by this module.
   * @param {Object} handle Datastore handle.
   * @returns {Object} Private reader state.
   */
  _datastoreState(handle) {
    const state = this._datastore_readers.get(handle);
    if(!state) throw new TypeError(/* lang-fixed */ 'Expected a datastore handle');
    return state;
  }

  /**
   * Checks the datastore's lookahead without advancing its cursor.
   * @param {Object} state Datastore state, including its cursor and lookahead.
   * @returns {Promise<boolean>} Whether another block is available.
   */
  _datastoreHasData(state) {
    return this._queueDatastore(state, async () => (await this._peekDatastore(state)) !== undefined);
  }

  /**
   * Reads the next block and advances the datastore.
   * @param {Object} [options] Set ReturnInfo to return data with its source metadata.
   * @param {Object} state Datastore state, including its cursor and lookahead.
   * @returns {Promise<*>} Data, a data/metadata tuple, or undefined at EOF.
   */
  _readDatastore(state, options = {}) {
    return this._queueDatastore(state, async () => {
      const entry = await this._peekDatastore(state);
      state.lookahead = undefined;
      return options.ReturnInfo && entry ? [entry.data, entry.info] : entry?.data;
    });
  }

  /**
   * Disposes the active cursor so the next read starts at the first block.
   * @param {Object} state Datastore state to rewind.
   * @returns {Promise<void>} Completion of rewinding the current cursor.
   */
  _resetDatastore(state) {
    return this._queueDatastore(state, async () => {
      try {
        await this._disposeDatastore(state);
      } finally {
        state.done = false;
      }
    });
  }

  /**
   * Reads a sample from an independent cursor.
   * @param {Object} state Datastore state supplying the source reader.
   * @returns {Promise<*>} Sample from the start, independent of the current cursor.
   */
  async _previewDatastore(state) {
    const data = await this._consumeDatastore(state, async cursor => (await cursor.next()).value?.data);
    return typeof data?.head === 'function' ? data.head(8) : data;
  }

  /**
   * Collects all datastore blocks using an independent cursor.
   * @param {Object} state Datastore state supplying the source reader and merge method.
   * @returns {Promise<*>} Entire data collection from the start.
   */
  _readAllDatastore(state) {
    return this._consumeDatastore(state, async cursor => {
      const chunks = [];
      for await(const entry of cursor) chunks.push(entry.data);
      return state.merge(chunks);
    });
  }

  /**
   * Creates a datastore over selected files with an independent cursor.
   * @param {number[]} indices One-based file positions.
   * @param {Object} state Datastore with the source file list and reader.
   * @returns {Object} Selected files.
   */
  _subsetDatastore(state, indices) {
    const paths = Array.from(indices, index => {
      if(!Number.isSafeInteger(index) || index < 1 || index > state.files.length) {
        throw new RangeError(/* lang-fixed */ 'Invalid datastore file index');
      }
      return state.files[index - 1];
    });
    return this._createDatastore(paths, state.factory, state.merge);
  }

  /**
   * Counts files that can be used for independent datastore partitions.
   * @param {Object} state Datastore state supplying the file list.
   * @returns {number} Number of independently partitionable files.
   */
  _datastorePartitions(state) {
    return state.files.length;
  }

  /**
   * Selects a contiguous partition of the file set.
   * @param {number} count Number of partitions.
   * @param {number} index One-based partition index.
   * @param {Object} state Datastore state supplying the file list.
   * @returns {Object} Partition.
   */
  _partitionDatastore(state, count, index) {
    if(!Number.isSafeInteger(count) || count < 1 || count > this._datastorePartitions(state) ||
        !Number.isSafeInteger(index) || index < 1 || index > count) {
      throw new RangeError(/* lang-fixed */ 'Invalid datastore partition');
    }
    const first = Math.floor((index - 1) * state.files.length / count);
    const end = Math.floor(index * state.files.length / count);
    return this._createDatastore(state.files.slice(first, end), state.factory, state.merge);
  }

  /**
   * Creates a datastore that applies a function to blocks as they are read.
   * @param {Function} operation Function receiving data and source metadata.
   * @param {Object} state Datastore state supplying the source reader.
   * @returns {Object} Transformed datastore.
   */
  _transformDatastore(state, operation) {
    if(typeof operation !== 'function') throw new TypeError(/* lang-fixed */ 'Datastore transform requires a function');
    const reader = state.factory;
    return this._createDatastore(state.files, async function*(files) {
      for await(const { data, info } of reader(files)) yield { data: await operation(data, info), info };
    });
  }

  /**
   * Reads one block from each source and returns the aligned blocks together.
   * @param {...Object} others Additional sources.
   * @param {Object} state First datastore state in the combined read.
   * @returns {Object} Combined datastore.
   */
  _combineDatastores(state, ...others) {
    const sources = [state, ...others.map(handle => this._datastoreState(handle))];
    return this._createDatastore([], async function*() {
      const readers = sources.map(source => source.factory(source.files));
      try {
        while(true) {
          const entries = await Promise.all(readers.map(reader => reader.next()));
          if(entries.every(entry => entry.done)) break;
          if(entries.some(entry => entry.done)) throw new RangeError(/* lang-fixed */ 'Datastores have different block counts');
          yield { data: entries.map(entry => entry.value.data), info: entries.map(entry => entry.value.info) };
        }
      } finally {
        await Promise.all(readers.map(reader => reader.return()));
      }
    });
  }

  /**
   * Writes each block into a directory without materializing the full dataset.
   * @param {string} directory Output directory.
   * @param {Object} [options] FileExtension and optional WriteFcn.
   * @param {Object} state Datastore state supplying the source reader.
   * @returns {Promise<string[]>} Completed output paths.
   */
  async _writeAllDatastore(state, directory, options = {}) {
    const { env, file_system, table } = this.jsl.inter;
    const extension = (options.FileExtension ?? 'csv').replace(/^\./, '');
    if(!/^[a-z0-9]+$/i.test(extension) || (!options.WriteFcn && extension !== 'csv')) {
      throw new RangeError(/* lang-fixed */ 'Provide a writer for the requested extension');
    }
    const write = options.WriteFcn ?? ((data, path) => table.writetable(data, path));
    if(!env.checkDirectory(directory)) file_system.makeDirectory(directory);
    return this._consumeDatastore(state, async cursor => {
      const paths = [];
      for await(const { data, info } of cursor) {
        const path = env.pathJoin(directory, 'part-' + String(paths.length + 1).padStart(6, '0') + '.' + extension);
        if(await write(data, path, info) === false) throw new Error(/* lang-fixed */ 'Datastore write failed: ' + path);
        paths.push(path);
      }
      return paths;
    });
  }

  /**
   * Serializes operations on a datastore's shared cursor.
   * @param {Object} state Datastore state holding the operation queue.
   * @param {Function} operation Queued read or reset operation.
   * @returns {Promise<*>} Result of the queued operation.
   */
  _queueDatastore(state, operation) {
    const result = state.tail.then(operation);
    state.tail = result.catch(() => {});
    return result;
  }

  /**
   * Fetches one lookahead block or reuses the previously fetched block.
   * @param {Object} state Datastore state holding the cursor and lookahead.
   * @returns {Promise<Object|undefined>} Current block and its metadata, or undefined at end of data.
   */
  async _peekDatastore(state) {
    if(state.done || state.lookahead !== undefined) return state.lookahead;
    if(!state.cursor) {
      state.cursor = state.factory(state.files);
      state.release = this.jsl.addForCleanup(state, () => this._resetDatastore(state));
    }
    try {
      const next = await state.cursor.next();
      if(!next.done) state.lookahead = next.value;
      if(next.done) await this._disposeDatastore(state);
      return state.lookahead;
    } catch(error) {
      await this._disposeDatastore(state);
      throw error;
    }
  }

  /**
   * Releases the current reader and clears the lookahead.
   * @param {Object} state Datastore state owning the reader.
   * @returns {Promise<void>} Completion of reader cleanup.
   */
  async _disposeDatastore(state) {
    const cursor = state.cursor;
    state.cursor = undefined;
    state.lookahead = undefined;
    state.done = true;
    state.release?.();
    state.release = undefined;
    await cursor?.return();
  }

  /**
   * Runs a consumer with an independent datastore cursor and closes it on exit.
   * @param {Object} state Datastore state supplying the source reader.
   * @param {Function} operation Operation with an independent async iterator.
   * @returns {Promise<*>} Consumer result.
   */
  async _consumeDatastore(state, operation) {
    const cursor = state.factory(state.files);
    const release = this.jsl.addForCleanup(cursor, () => cursor.return());
    try {
      return await operation(cursor);
    } finally {
      release();
      await cursor.return();
    }
  }
}

exports.PRDC_JSLAB_LIB_FILE_SYSTEM = PRDC_JSLAB_LIB_FILE_SYSTEM;
