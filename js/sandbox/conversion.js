/**
 * @file JSLAB library conversion submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for JSLAB conversion submodule.
 */
class PRDC_JSLAB_LIB_CONVERSION {

  static #hex_bytes = Array.from({ length: 256 }, (_, byte) => byte.toString(16).toUpperCase().padStart(2, '0'));

  /**
   * Constructs a conversion submodule object with access to JSLAB's conversion functions.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;

    this.speech = this.jsl.inter.env.speech;

    /**
     * Serializes BigInt values to JSON by converting them to strings.
     */
    BigInt.prototype.toJSON = function() {
      return this.toString();
    };
  }

  /**
   * Converts text to speech using the Web Speech API.
   * @param {string} msg - The text message to be spoken.
   * @returns {void}
   */
  speak(msg) {
    const { context, is_worker } = this.jsl.inter.env;
    if(is_worker || !context?.speechSynthesis || typeof context.SpeechSynthesisUtterance !== 'function') return;
    const synthesis = context.speechSynthesis;
    const utterance = new context.SpeechSynthesisUtterance(msg);
    if(this.speech) {
      for(const setting of ['voice', 'lang', 'volume', 'rate', 'pitch']) {
        if(this.speech[setting] !== undefined) utterance[setting] = this.speech[setting];
      }
    }

    if(!this._speech_batch) {
      const pending = new Set();
      const unregister = this.jsl.addForCleanup(pending, () => {
        this._speech_batch = undefined;
        for(const item of pending) item.onend = item.onerror = null;
        pending.clear();
        synthesis.cancel();
      });
      this._speech_batch = { pending, unregister };
    }
    const { pending, unregister } = this._speech_batch;
    pending.add(utterance);
    const finish = () => {
      utterance.onend = utterance.onerror = null;
      if(pending.delete(utterance) && pending.size === 0) {
        this._speech_batch = undefined;
        unregister();
      }
    };
    utterance.onend = utterance.onerror = finish;
    try {
      synthesis.speak(utterance);
    } catch(error) {
      finish();
      throw error;
    }
  }

  /**
   * Converts a number to a string with specified precision.
   * @param {number} num - The number to convert.
   * @param {number} precision - The number of digits after the decimal point.
   * @returns {string} The formatted string.
   */
  num2str(num, precision = 2) {
    if(this.jsl.inter.isNumber(precision)) {
      return num.toFixed(precision);
    } else {
      return this.jsl.inter.sprintf(precision, num);
    }
  }

  /**
   * Changes the extension of a file path.
   * @param {string} path - The original file path.
   * @param {string} ext_new - The new extension without the dot.
   * @returns {string} The file path with the new extension.
   */
  changeExtension(path, ext_new) {
    return this.removeExtension(path) + '.' + ext_new;
  }

  /**
   * Remove the extension of a file path.
   * @param {string} path - The original file path.
   * @returns {string} The file path without extension.
   */
  removeExtension(path) {
    const separator = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
    const dot = path.lastIndexOf('.');
    return dot > separator ? path.slice(0, dot) : path;
  }

  /**
   * Transforms coordinates from NED (North, East, Down) frame to RPY (Roll, Pitch, Yaw) frame.
   * @param {number} roll - The roll angle in radians.
   * @param {number} pitch - The pitch angle in radians.
   * @param {number} yaw - The yaw angle in radians.
   * @param {Array<number>} [A] - Optional matrix to apply transformation to.
   * @returns {Array<Array<number>>} The transformation matrix.
   */
  ned2rpy(roll, pitch, yaw, A) {
    const sin_roll = Math.sin(roll);
    const cos_roll = Math.cos(roll);
    const sin_pitch = Math.sin(pitch);
    const cos_pitch = Math.cos(pitch);
    const sin_yaw = Math.sin(yaw);
    const cos_yaw = Math.cos(yaw);
    const T = [
      [cos_yaw * cos_pitch, sin_yaw * cos_pitch, -sin_pitch],
      [cos_yaw * sin_pitch * sin_roll - sin_yaw * cos_roll,
        sin_yaw * sin_pitch * sin_roll + cos_yaw * cos_roll,
        cos_pitch * sin_roll],
      [cos_yaw * sin_pitch * cos_roll + sin_yaw * sin_roll,
        sin_yaw * sin_pitch * cos_roll - cos_yaw * sin_roll,
        cos_pitch * cos_roll]
    ];

    if(A != undefined) {
      const values = this.jsl.inter.format.isTypedArray(A) ? Array.from(A) : A;
      return this.jsl.inter.env.math.multiply(T, values);
    } else {
      return T;
    }
  }

  /**
   * Converts an array of uint8 numbers to a string.
   * @param {Uint8Array} data - The array of uint8 numbers.
   * @returns {string} The converted string.
   */
  uint8ToString(data) {
    const chunk_size = 8192;
    if(data.length <= chunk_size) return String.fromCharCode(...data);
    const chunks = [];
    const codes = [];
    for(const byte of data) {
      codes.push(byte);
      if(codes.length === chunk_size) {
        chunks.push(String.fromCharCode(...codes));
        codes.length = 0;
      }
    }
    if(codes.length) chunks.push(String.fromCharCode(...codes));
    return chunks.join('');
  }

  /**
   * Converts an array of hexadecimal strings to an array of decimal numbers.
   * @param {Array<string>} hex - The array of hexadecimal strings.
   * @returns {Array<number>} The array of decimal numbers.
   */
  hex2dec(hex) {
    return hex.map(function(e) {
      return parseInt(e, 16);
    });
  }

  /**
   * Converts a number to its ASCII character equivalent.
   * @param {number} num - The number to convert.
   * @returns {string} The ASCII character.
   */
  numToASCII(num) {
    return ('' + num).charCodeAt(0);
  }

  /**
   * Converts a number to a hexadecimal string with a fixed number of digits.
   * @param {number} num - The number to convert.
   * @param {number} dig - The number of digits in the resulting string.
   * @param {boolean} prefix - Whether to add a '0x' prefix.
   * @returns {string} The hexadecimal string.
   */
  numToHexStr(num, dig = 4, prefix = false) {
    var str = ('0000'.repeat(dig) + num.toString(16).toUpperCase()).slice(-dig);
    if(prefix) {
      return '0x' + str;
    }
    return str;
  }

  /**
   * Converts an int8 number to two ASCII characters.
   * @param {number} num - The int8 number.
   * @returns {string} The two ASCII characters.
   */
  int8To2ASCII(num) {
    var data = ("0" + (Uint8Array.from([num])[0]).toString(16)).substr(-2);
    return [data[0].charCodeAt(0), data[1].charCodeAt(0)];
  }

  /**
   * Converts an int16 number to four ASCII characters representing its hexadecimal value.
   * @param {number} num - The int16 number to convert.
   * @returns {string} A string of four ASCII characters.
   */
  int16To4ASCII(num) {
    var data = ("000" + (Uint16Array.from([num])[0]).toString(16).toUpperCase()).substr(-4);
    return [data[0].charCodeAt(0), data[1].charCodeAt(0), data[2].charCodeAt(0), data[3].charCodeAt(0)];
  }

  /**
   * Decodes a big-endian signed 16-bit field.
   * @param {number} part1 - The first uint8 value.
   * @param {number} part2 - The second uint8 value.
   * @returns {number} Signed value, or NaN if a byte is missing.
   */
  uint8sToInt16(part1, part2) {
    if(part1 == null || part2 == null) return NaN;
    part1 &= 0xFF;
    part2 &= 0xFF;

    let result = (part1 << 8) | part2;
    return (result & 0x8000) ? -((result ^ 0xFFFF) + 1) : result;
  }

  /**
   * Decodes a big-endian signed 32-bit field.
   * @param {number} part1 - The first uint8 value.
   * @param {number} part2 - The second uint8 value.
   * @param {number} part3 - The third uint8 value.
   * @param {number} part4 - The fourth uint8 value.
   * @returns {number} Signed value, or NaN if a byte is missing.
   */
  uint8sToInt32(part1, part2, part3, part4) {
    if(part1 == null || part2 == null || part3 == null || part4 == null) return NaN;
    part1 &= 0xFF;
    part2 &= 0xFF;
    part3 &= 0xFF;
    part4 &= 0xFF;

    let result = (part1 << 24) | (part2 << 16) | (part3 << 8) | part4;
    return (result & 0x80000000) ? -((result ^ 0xFFFFFFFF) + 1) : result;
  }

  /**
   * Decodes a little-endian IEEE 754 single-precision field.
   * @param {number} part1 - The first uint8 value.
   * @param {number} part2 - The second uint8 value.
   * @param {number} part3 - The third uint8 value.
   * @param {number} part4 - The fourth uint8 value.
   * @returns {number} Floating-point value, or NaN if a byte is missing.
   */
  uint8sToFloat(part1, part2, part3, part4) {
    if(part1 == null || part2 == null || part3 == null || part4 == null) return NaN;
    const bits = ((part4 & 0xFF) << 24) | ((part3 & 0xFF) << 16) |
      ((part2 & 0xFF) << 8) | (part1 & 0xFF);
    const sign = bits < 0 ? -1 : 1;
    const exponent = (bits >>> 23) & 0xFF;
    const fraction = bits & 0x7FFFFF;
    if(exponent === 0) return sign * fraction * (2 ** -149);
    if(exponent === 0xFF) return fraction ? NaN : sign * Infinity;
    return sign * (0x800000 + fraction) * (2 ** (exponent - 150));
  }

  /**
   * Converts a uint16 value to an int16 value.
   * @param {number} num - The uint16 value to convert.
   * @returns {number} The converted int16 value.
   */
  uint16ToInt16(num) {
    return (num & 0x8000) ? -((num ^ 0xFFFF) + 1) : num;
  }

  /**
   * Converts a uint8 number to two ASCII characters.
   * @param {number} num - The uint8 number to convert.
   * @returns {string} A string containing two ASCII characters representing the hexadecimal value.
   */
  uint8To2ASCII(num) {
    var data = ("0" + (num % 256).toString(16).toUpperCase()).substr(-2);
    return [data[0].charCodeAt(0), data[1].charCodeAt(0)];
  }

  /**
   * Formats a finite duration as minutes and seconds, with a leading minus sign when needed.
   * @param {number} ms - The time in milliseconds.
   * @returns {string} The time string.
   */
  ms2time(ms) {
    const duration = +ms;
    if(!Number.isFinite(duration)) throw new RangeError('Duration must be finite.');
    const seconds = Math.floor(Math.abs(duration) / 1000);
    const minutes = Math.floor(seconds / 60);
    const sign = duration < 0 && seconds > 0 ? '-' : '';
    return sign + String(minutes).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  }

  /**
   * Converts a decimal number to a binary string.
   * @param {number} x - The decimal number.
   * @returns {string} The binary string.
   */
  dec2bin(x) {
    return this.jsl.inter.env.math.bin(x);
  }

  /**
   * Converts a decimal number to a hexadecimal string.
   * @param {number} x - The decimal number.
   * @returns {string} The hexadecimal string.
   */
  dec2hex(x) {
    return this.jsl.inter.env.math.hex(x);
  }

  /**
   * Converts a decimal number to an octal string.
   * @param {number} x - The decimal number.
   * @returns {string} The octal string.
   */
  dec2oct(x) {
    return this.jsl.inter.env.math.oct(x);
  }

  /**
   * Rounds a number to a specified number of decimal places.
   * @param {number} number - The number to round.
   * @param {number} [decimals=2] - The number of decimal places.
   * @param {boolean} [string=false] - Whether to return the result as a string.
   * @returns {number|string} The rounded number.
   */
  round(number, decimals = 2, string = false) {
    var result;
    if(typeof number === 'number') {
      result = number.toFixed(decimals);
    } else {
      result = Number(number).toFixed(decimals);
    }
    if(result == 0) {
      result = '0'; // removes -0
    }
    if(string) {
      return result;
    } else {
      return Number(result);
    }
  }

  /**
   * Rounds a number to a fixed number of decimal places if it is a number.
   * @param {number} value - The value to round.
   * @param {number} p - The number of digits after the decimal point.
   * @returns {number} The rounded number with a fixed number of decimal places, or the original value if it is not a number.
   */
  roundIf(value, p) {
    if(typeof value === 'number') {
      return Number(value.toFixed(p));
    } else {
      return value;
    }
  }

  /**
   * Rounds a number to a fixed number of decimal places if it is a number.
   * @param {number} value - The value to round.
   * @param {number} p - The number of digits after the decimal point.
   * @returns {number} The rounded number with a fixed number of decimal places, or the original value if it is not a number.
   */
  roundIfPrec(value, p) {
    if(typeof p === 'number') {
      return this.round(value, p);
    } else {
      return value;
    }
  }

  /**
   * Converts a uint8_t number to a bit string.
   * @param {number} n - The number to convert.
   * @returns {string} A bit string representing the number.
   */
  bitString(n) {
    return ("000000000" + n.toString(2)).substr(-8);
  }

  /**
   * Generates a set of flags from a bitfield based on a mapping.
   * @param {Object} map - The mapping of bit positions to flag names.
   * @param {string} name_column - The column name in the mapping that contains the flag names.
   * @param {number} val - The bitfield value.
   * @returns {Object} An object with keys as flag names and values indicating the presence (1) or absence (0) of each flag.
   */
  getBitFlags(map, name_column, val) {
    const flags = {};
    const value = val >>> 0;
    for(const key of Object.keys(map)) {
      const bit = Number(key);
      flags[map[key][name_column]] = Number.isInteger(bit) && bit >= 0 && bit < 32 ? (value >>> bit) & 1 : undefined;
    }
    return flags;
  }

  /**
   * Retrieves the enumeration value based on a property match.
   * @param {Object} enum_object - The enumeration object to search.
   * @param {string} prop - The property name to match.
   * @param {*} val - The property value to match.
   * @returns {number} The numeric key of the first match, or -1 if no match exists.
   */
  getEnumVal(enum_object, prop, val) {
    for(const key of Object.keys(enum_object)) {
      if(enum_object[key][prop] == val) {
        return Number(key);
      }
    }
    return -1;
  }

  /**
   * Inverts an enumeration, swapping keys and values, optionally based on a specific property of the enumeration values.
   * @param {Object} enum_object - The enumeration object to invert.
   * @param {string} [prop] - An optional property name to use from the enumeration values.
   * @returns {Object} The inverted enumeration object.
   */
  invertEnum(enum_object, prop) {
    var enum_object_inv = {};
    Object.entries(enum_object).forEach(function([key, value]) {
      var ind = value;
      if(prop) {
        ind = value[prop];
      }
      var num_key = Number(key);
      if(num_key == key) {
        enum_object_inv[ind] = num_key;
      } else {
        enum_object_inv[ind] = key;
      }
    });
    return enum_object_inv;
  }

  /**
   * Converts an array of numbers to a string of hexadecimal values, optionally prefixed with "0x".
   * @param {Array<number>} A - The array to convert.
   * @param {boolean} [prefix=true] - Whether to add a "0x" prefix to each hex value.
   * @returns {string} A string of hexadecimal values.
   */
  arrayToHexStr(A, prefix = true) {
    const length = A.length;
    if(!length) return '';
    const bytes = A instanceof Uint8Array ? A : new Uint8Array(A);
    const parts = new Array(length);
    for(let i = 0; i < length; i++) {
      parts[i] = PRDC_JSLAB_LIB_CONVERSION.#hex_bytes[bytes[i]];
    }
    return prefix ? '0x' + parts.join(' 0x') : parts.join(' ');
  }

  /**
   * Converts an array of numbers to an ASCII string.
   * @param {Array<number>} array - The array of numbers to convert.
   * @param {*} A
   * @returns {string} The ASCII string representation of the array.
   */
  arrayToASCII(A) {
    return this.uint8ToString(A);
  }

  /**
   * Extends an object with properties from additional objects.
   * @param {...Object} objects - The objects to merge into the target object.
   * @returns {Object} The extended object.
   */
  extend(...objects) {
    var target = objects[0] || {}, o, p;

    for(var i = 1, len = objects.length; i < len; i++) {
      o = objects[i];

      if(!this.jsl.inter.format.isObject(o)) {
        continue;
      }

      for(p in o) {
        target[p] = o[p];
      }
    }

    return target;
  }

  /**
   * Normalizes the value of a radio control (RC) input.
   * @param {number} rc - The RC input value.
   * @param {number} [deadzone=0] - The deadzone value below which the output is set to zero.
   * @returns {number} The normalized value.
   */
  normalizeRC(rc, deadzone = 0) {
    var val = rc - 1500;
    if(Math.abs(val) < deadzone) {
      return 0;
    }
    return (val - Math.sign(val) * deadzone) / (500 - deadzone);
  }

  /**
   * Converts a value to its equivalent RC (Radio Control) signal value, accounting for an optional deadzone.
   * @param {number} val The input value to convert.
   * @param {number} [deadzone=0] The deadzone value within which the RC signal should default to 1500.
   * @returns {number} The converted RC signal value.
   */
  toRC(val, deadzone = 0) {
    if(Math.abs(val) < deadzone) {
      return 1500;
    }
    return Number((1500 + val * 500).toFixed(0));
  }

  /**
   * Stores a changed value and treats repeated NaN samples as unchanged.
   * @param {Object} data - An object containing the current value and the last value.
   * @returns {boolean} True if the value has been updated; false otherwise.
   */
  checkValueUpdate(data) {
    const current = data.value;
    const previous = data.last_value;
    if(current == previous || Object.is(current, previous)) return false;
    data.last_value = current;
    return true;
  }

  /**
   * Resets the value and last value properties of an object.
   * @param {Object} data - The object whose value and last value properties will be reset.
   * @returns {void}
   */
  resetValue(data) {
    data.last_value = undefined;
    data.value = undefined;
  }

  /**
   * Converts an ADC count to force in Newtons.
   * @param {number} adc_count - The raw ADC count value.
   * @param {number} load_cell_capacity - The capacity of the load cell in Newtons.
   * @param {number} [adc_resolution=24] - The ADC resolution in bits.
   * @param {number} [adc_gain=128] - The gain applied to the ADC.
   * @param {number} [adc_sensitivity=2] - The ADC sensitivity in mV/V.
   * @param {boolean} [adc_bipolar=true] - Indicates if the ADC is bipolar.
   * @returns {number} The calculated force in Newtons.
   */
  adcToNewtons(adc_count, load_cell_capacity,
    adc_resolution = 24, adc_gain = 128,
    adc_sensitivity = 2, adc_bipolar = true) {
    if(adc_bipolar) {
      adc_resolution = adc_resolution - 1;
    }
    adc_sensitivity = adc_sensitivity / 1000;
    const max_adc_count = Math.pow(2, adc_resolution) - 1;
    const measured_adc = (adc_count / max_adc_count) / adc_gain;
    const force = (measured_adc / adc_sensitivity) * load_cell_capacity;
    return force;
  }

  /**
   * Creates a blob URL for a file and releases it when the workspace is cleared.
   * @param {string} file_path_in Absolute path, workspace-relative path or application-relative path.
   * @returns {string|false} Blob URL, or false if the file could not be read.
   */
  data2blobUrl(file_path_in) {
    const { env } = this.jsl.inter;
    let data = env.readFileSync(file_path_in);
    if(data === false && !env.pathIsAbsolute(file_path_in)) {
      data = env.readFileSync(env.pathJoin(this.jsl.app_path || '/', file_path_in));
    }
    if(data === false) return false;
    const url = URL.createObjectURL(new Blob([data]));
    if(!this._blob_urls) {
      const urls = this._blob_urls = [];
      this.jsl.addForCleanup(urls, () => {
        this._blob_urls = undefined;
        for(const url of urls) URL.revokeObjectURL(url);
      });
    }
    this._blob_urls.push(url);
    return url;
  }

  /**
   * Converts top, right, bottom, and left margins into x and y coordinates.
   * @param {number} cont_width - Container width.
   * @param {number} cont_height - Container height.
   * @param {number} width - Element width.
   * @param {number} height - Element height.
   * @param {number} top - Top margin.
   * @param {number} right - Right margin.
   * @param {number} bottom - Bottom margin.
   * @param {number} left - Left margin.
   * @returns {Array} Array containing x and y coordinates.
   */
  trbl2xy(cont_width, cont_height, width, height, top, right, bottom, left) {
    var x = 0;
    var y = 0;

    if(!this.jsl.inter.isUndefined(left)) {
      x = left;
    } else if(!this.jsl.inter.isUndefined(right)) {
      x = cont_width - width - right;
    }
    if(!this.jsl.inter.isUndefined(top)) {
      y = top;
    } else if(!this.jsl.inter.isUndefined(bottom)) {
      y = cont_height - height - bottom;
    }
    return [x, y];
  }

  /**
   * Generates a CSV string from an simple object containing arrays of values.
   * Each key in the object represents a column in the CSV. This function handles uneven array lengths by filling missing values with an empty string.
   * @param {Object} data - The object containing arrays of data. Each key will be a column header.
   * @param {string} [delimiter=','] - The delimiter to use for separating entries in the CSV (defaults to a comma).
   * @returns {string} The generated CSV as a string, with each row representing an entry and each column representing data from the corresponding key in the input object.
   */
  simpleObj2Csv(data, delimiter = ',') {
    const keys = Object.keys(data);
    const { format } = this.jsl.inter;
    const escape = value => format.csvEscapeCell(value, delimiter);
    let csv_content = keys.map(escape).join(delimiter) + '\n';

    const maxEntries = keys.reduce((max, key) => Math.max(max, data[key].length), 0);
    for(let i = 0; i < maxEntries; i++) {
      let row = keys.map(function(key) {
        return (i < data[key].length) ? escape(data[key][i]) : '';
      }).join(delimiter);
      csv_content += row + '\n';
    }

    return csv_content;
  }

  /**
   * Converts a 2D array into a CSV string format.
   * @param {Array} data - An array of arrays to be converted into CSV format.
   * @param {string} [delimiter=','] - The delimiter to separate the values in the CSV.
   * @returns {string} The formatted CSV string.
   */
  simpleArray2Csv(data, delimiter = ',') {
    if(!Array.isArray(data)) {
      return '';
    }
    const { format } = this.jsl.inter;
    const escape = value => format.csvEscapeCell(value, delimiter);
    let csv_content = '';
    data.forEach(function(row_in) {
      var row = Array.isArray(row_in) ? row_in : [row_in];
      csv_content += row.map(escape).join(delimiter) + '\n';
    });
    return csv_content;
  }

  /**
   * Converts a subset of LaTeX/TeX math syntax into HTML/Unicode.
   * @param {string} latex - LaTeX/TeX input string.
   * @returns {string} HTML/Unicode string.
   */
  latexToHtml(latex) {
    if(latex == null) {
      return "";
    }
    const escaped = String(latex).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return this._formatLatexHtml(escaped);
  }

  /**
   * Formats an already escaped LaTeX expression or group.
   * @param {string} escaped Escaped input text.
   * @returns {string} Formatted HTML and Unicode.
   */
  _formatLatexHtml(escaped) {
    const latexToHtml = input => this._formatLatexHtml(input ?? '');
    let s = escaped;

    // Strip math delimiters
    s = s.replace(/^\s*\$\$?/, "").replace(/\$\$?\s*$/, "");
    s = s.replace(/\$/g, ""); // in case there are multiple $...$ parts

    // Normalize
    s = s.replace(/\\left/g, "").replace(/\\right/g, "");
    s = s.replace(/\\\\/g, "<br>");
    s = s.replace(/\\[,\s!;:]/g, " "); // \, \; \: \! etc -> space
    s = s.replace(/\s+/g, " ").trim();

    // Match braces once per pass, including balanced groups inside incomplete ones.
    function closingBraceLookup(str) {
      let ends;
      return open => {
        if(!ends) {
          ends = new Map();
          const pending = [];
          for(let index = 0; index < str.length; index++) {
            if(str[index] === "{") {
              pending.push(index);
            } else if(str[index] === "}" && pending.length) {
              ends.set(pending.pop(), index);
            }
          }
        }
        return ends.get(open);
      };
    }

    // Helper: replace \cmd{...} with balanced braces
    function replaceOneArgCommand(str, cmd, wrapFn) {
      const closingBrace = closingBraceLookup(str);
      const prefix = "\\" + cmd + "{";
      let out = "";
      for(let i = 0; i < str.length; i++) {
        if(str.startsWith(prefix, i)) {
          const start = i + prefix.length - 1;
          const end = closingBrace(start);
          if(end !== undefined) {
            out += wrapFn(str.slice(start + 1, end));
            i = end;
            continue;
          }
        }
        out += str[i];
      }
      return out;
    }

    // Helper: replace \frac{a}{b} (two args)
    function replaceFrac(str, wrapFn) {
      const closingBrace = closingBraceLookup(str);
      let out = "";
      for(let i = 0; i < str.length; i++) {
        if(str.startsWith("\\frac{", i)) {
          const first_end = closingBrace(i + 5);
          const second_end = first_end === undefined ? undefined : closingBrace(first_end + 1);
          if(second_end !== undefined) {
            out += wrapFn(str.slice(i + 6, first_end), str.slice(first_end + 2, second_end));
            i = second_end;
            continue;
          }
        }
        out += str[i];
      }
      return out;
    }

    // Apply formatting/text commands (repeat a few times for nesting)
    for(let pass = 0; pass < 4; pass++) {
      s = replaceOneArgCommand(s, "mathrm", x => latexToHtml(x));
      s = replaceOneArgCommand(s, "text",   x => latexToHtml(x));
      s = replaceOneArgCommand(s, "operatorname", x => latexToHtml(x));
      s = replaceOneArgCommand(s, "mathbf", x => `<b>${latexToHtml(x)}</b>`);
      s = replaceOneArgCommand(s, "mathit", x => `<i>${latexToHtml(x)}</i>`);
      s = replaceOneArgCommand(s, "sqrt",   x => `√(${latexToHtml(x)})`);
      s = replaceFrac(s, (a, b) => `(${latexToHtml(a)})/(${latexToHtml(b)})`);
    }

    // Symbol mapping (\alpha -> α, \leq -> ≤, etc.)
    const map = {
      // Greek
      "\\alpha": "α", "\\beta": "β", "\\gamma": "γ", "\\delta": "δ", "\\epsilon": "ε", "\\varepsilon": "ε",
      "\\zeta": "ζ", "\\eta": "η", "\\theta": "θ", "\\vartheta": "ϑ", "\\iota": "ι", "\\kappa": "κ",
      "\\lambda": "λ", "\\mu": "µ", "\\nu": "ν", "\\xi": "ξ", "\\pi": "π", "\\varpi": "ϖ", "\\rho": "ρ",
      "\\varrho": "ϱ", "\\sigma": "σ", "\\varsigma": "ς", "\\tau": "τ", "\\upsilon": "υ", "\\phi": "φ",
      "\\varphi": "ϕ", "\\chi": "χ", "\\psi": "ψ", "\\omega": "ω",
      "\\Gamma": "Γ", "\\Delta": "Δ", "\\Theta": "Θ", "\\Lambda": "Λ", "\\Xi": "Ξ", "\\Pi": "Π",
      "\\Sigma": "Σ", "\\Upsilon": "Υ", "\\Phi": "Φ", "\\Psi": "Ψ", "\\Omega": "Ω",

      // Relations / operators
      "\\leq": "≤", "\\geq": "≥", "\\neq": "≠", "\\ne": "≠", "\\approx": "≈", "\\sim": "∼",
      "\\equiv": "≡", "\\propto": "∝", "\\infty": "∞", "\\pm": "±", "\\mp": "∓",
      "\\times": "×", "\\div": "÷", "\\cdot": "·", "\\circ": "∘", "\\bullet": "•",
      "\\sum": "∑", "\\prod": "∏", "\\int": "∫", "\\partial": "∂", "\\nabla": "∇",

      // Sets / logic
      "\\in": "∈", "\\notin": "∉", "\\subset": "⊂", "\\subseteq": "⊆", "\\supset": "⊃", "\\supseteq": "⊇",
      "\\cup": "∪", "\\cap": "∩", "\\emptyset": "∅", "\\varnothing": "∅",
      "\\forall": "∀", "\\exists": "∃", "\\neg": "¬", "\\wedge": "∧", "\\vee": "∨",

      // Arrows
      "\\to": "→", "\\rightarrow": "→", "\\leftarrow": "←", "\\leftrightarrow": "↔",
      "\\Rightarrow": "⇒", "\\Leftarrow": "⇐", "\\Leftrightarrow": "⇔", "\\mapsto": "↦",

      // Misc
      "\\degree": "°", "\\circC": "°C", "\\circF": "°F",
      "\\%": "%", "\\_": "_", "\\#": "#", "\\$": "$", "\\{": "{", "\\}": "}",
      "\\,": " ", "\\;": " ", "\\:": " ", "\\!": ""
    };

    // Replace longest keys first (so \Rightarrow doesn't get hit by \to, etc.)
    const keys = Object.keys(map).sort((a, b)=>b.length - a.length);
    for(const k of keys) {
      s = s.split(k).join(map[k]);
    }

    // Sup/sub parsing with balanced braces
    function applySubSup(str) {
      const closingBrace = closingBraceLookup(str);
      let out = "";
      for(let i = 0; i < str.length; i++) {
        const ch = str[i];
        if((ch === "^" || ch === "_") && i + 1 < str.length) {
          const tag = ch === "^" ? "sup" : "sub";
          let j = i + 1;

          // group: ^{...} or _{...}
          if(str[j] === "{") {
            const end = closingBrace(j);
            if(end !== undefined) {
              const inner = str.slice(j + 1, end);
              out += `<${tag}>${latexToHtml(inner)}</${tag}>`;
              i = end;
              continue;
            }
            j = str.length;
          }

          // single token: ^2 or _n
          const token = str[j];
          out += `<${tag}>${latexToHtml(token)}</${tag}>`;
          i = j;
          continue;
        }
        out += ch;
      }
      return out;
    }
    for(let pass = 0; pass < 3; pass++) {
      s = applySubSup(s);
    }

    // Remove leftover braces used only for grouping
    s = s.replace(/[{}]/g, "");

    // Any remaining \command -> drop the backslash (best-effort)
    s = s.replace(/\\([A-Za-z]+)/g, "$1");

    return s;
  }
}

exports.PRDC_JSLAB_LIB_CONVERSION = PRDC_JSLAB_LIB_CONVERSION;
