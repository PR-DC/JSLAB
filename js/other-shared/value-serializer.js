/**
 * @file Shared safe value serializer for terminal and inspector display
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TEXT } = require('./text');

/**
 * Class for shared value serializer operations.
 */
class PRDC_JSLAB_VALUE_SERIALIZER {

  static #map_size = Object.getOwnPropertyDescriptor(Map.prototype, 'size').get;
  static #set_size = Object.getOwnPropertyDescriptor(Set.prototype, 'size').get;
  static #typed_array_prototype = Object.getPrototypeOf(Uint8Array.prototype);
  static #typed_array_tag = Object.getOwnPropertyDescriptor(this.#typed_array_prototype, Symbol.toStringTag).get;
  static #typed_array_length = Object.getOwnPropertyDescriptor(this.#typed_array_prototype, 'length').get;
  static #date_iso = Date.prototype.toISOString;
  static #date_string = Date.prototype.toString;
  static #regexp_source = Object.getOwnPropertyDescriptor(RegExp.prototype, 'source').get;
  static #regexp_flags = Object.entries({
    d: 'hasIndices', g: 'global', i: 'ignoreCase', m: 'multiline',
    s: 'dotAll', u: 'unicode', v: 'unicodeSets', y: 'sticky'
  }).map(([flag, property]) => [flag, Object.getOwnPropertyDescriptor(RegExp.prototype, property)?.get]);

  /**
   * Escapes serialized text before insertion into HTML.
   */


  /**
   * Returns a constructor name from data descriptors without invoking accessors.
   * @param {*} value
   * @param {*} fallback
   * @returns {*}
   */
  static className(value, fallback) {
    try {
      var prototype = Object.getPrototypeOf(value);
      var constructor = prototype && Object.getOwnPropertyDescriptor(prototype, 'constructor');
      var registered = constructor?.value && Object.getOwnPropertyDescriptor(constructor.value, '__jslab_class_name');
      if(typeof registered?.value === 'string' && registered.value.length) return registered.value;
      var name = constructor?.value && Object.getOwnPropertyDescriptor(constructor.value, 'name');
      return name?.value || fallback;
    } catch(err) {
      return fallback;
    }
  }

  /**
   * Reads a data property through the prototype chain without invoking accessors.
   * @param {*} value Value being inspected.
   * @param {string} name Property name.
   * @returns {*} Data value or undefined for an accessor or missing property.
   */
  static dataProperty(value, name) {
    if(value === null || (typeof value !== 'object' && typeof value !== 'function')) return;
    try {
      for(let current = value; current; current = Object.getPrototypeOf(current)) {
        const descriptor = Object.getOwnPropertyDescriptor(current, name);
        if(descriptor) return Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
      }
    } catch{}
  }

  /**
   * Reads the native size of a Map or Set without invoking overrides.
   * @param {Map|Set} collection Collection to inspect.
   * @returns {number} Number of entries.
   */
  static collectionSize(collection) {
    const get_size = collection instanceof Map
      ? PRDC_JSLAB_VALUE_SERIALIZER.#map_size : PRDC_JSLAB_VALUE_SERIALIZER.#set_size;
    return get_size.call(collection);
  }

  /**
   * Detects an indexed typed array using its native brand.
   * @param {*} value Value to inspect.
   * @returns {boolean} Whether the value is a typed array.
   */
  static isTypedArray(value) {
    return PRDC_JSLAB_VALUE_SERIALIZER.#typed_array_tag.call(value) !== undefined;
  }

  /**
   * Reads a typed array's native length without consulting user-defined properties.
   * @param {*} value Value to inspect.
   * @returns {number|undefined} Indexed length, if available.
   */
  static typedArrayLength(value) {
    if(PRDC_JSLAB_VALUE_SERIALIZER.isTypedArray(value)) {
      return PRDC_JSLAB_VALUE_SERIALIZER.#typed_array_length.call(value);
    }
  }

  /**
   * Formats the native timestamp without calling methods on the inspected object.
   * @param {Date} value Date to describe.
   * @returns {string} ISO timestamp or the native invalid-date label.
   */
  static dateText(value) {
    try {
      return this.#date_iso.call(value);
    } catch {
      return this.#date_string.call(value);
    }
  }

  /**
   * Formats the native pattern and flags without reading overridden properties.
   * @param {RegExp} value Regular expression to describe.
   * @returns {string} Pattern and flags in standard order.
   */
  static regExpText(value) {
    const source = this.#regexp_source.call(value);
    let flags = '';
    for(const [flag, get] of this.#regexp_flags) {
      if(get?.call(value)) flags += flag;
    }
    return '/' + source + '/' + flags;
  }

  /**
   * Returns a short type label without invoking user accessors.
   * @param {*} value
   * @returns {*}
   */
  static typeLabel(value) {
    if(Array.isArray(value)) {
      return 'Array(' + value.length + ')';
    }
    if(ArrayBuffer.isView(value)) {
      const length = PRDC_JSLAB_VALUE_SERIALIZER.typedArrayLength(value);
      if(length === undefined) return PRDC_JSLAB_VALUE_SERIALIZER.className(value, 'DataView');
      return PRDC_JSLAB_VALUE_SERIALIZER.className(value, 'TypedArray') + '(' + length + ')';
    }
    if(value instanceof Map) {
      return 'Map(' + PRDC_JSLAB_VALUE_SERIALIZER.collectionSize(value) + ')';
    }
    if(value instanceof Set) {
      return 'Set(' + PRDC_JSLAB_VALUE_SERIALIZER.collectionSize(value) + ')';
    }
    return PRDC_JSLAB_VALUE_SERIALIZER.className(value, 'Object');
  }

  /**
   * Converts an arbitrary runtime value into a bounded JSON-safe tree.
   * Getters and toJSON hooks are never invoked. Only references in the active
   * ancestor chain are circular. Repeated references share the display limit.
   * @param {*} value Runtime value.
   * @param {Object} [options={}] Limits and formatting options.
   * @returns {*} JSON-safe value.
   */
  static normalizeValue(value, options = {}) {
    var max_depth = Number(options.max_depth);
    if(!isFinite(max_depth) || max_depth < 0) {
      max_depth = 3;
    }
    var max_properties = Number(options.max_properties);
    if(!isFinite(max_properties) || max_properties < 1) {
      max_properties = 1000;
    }
    var max_array_length = Number(options.max_array_length);
    if(!isFinite(max_array_length) || max_array_length < 1) {
      max_array_length = 1000;
    }
    var max_string_length = Number(options.max_string_length);
    if(!isFinite(max_string_length) || max_string_length < 8) {
      max_string_length = 10000;
    }
    var ancestors = new WeakMap();
    let remaining_values = 10000;

    function primitive(input) {
      if(input === undefined) {
        return '[undefined]';
      }
      if(typeof input === 'bigint') {
        return String(input) + 'n';
      }
      if(typeof input === 'symbol') {
        return String(input);
      }
      if(typeof input === 'function') {
        var function_name;
        try {
          function_name = Object.getOwnPropertyDescriptor(input, 'name')?.value;
        } catch(err) {}
        return '[Function' + (function_name ? ': ' + function_name : '') + ']';
      }
      if(typeof input === 'number') {
        if(Object.is(input, -0)) {
          return '-0';
        }
        if(Number.isNaN(input)) {
          return 'NaN';
        }
        if(input === Infinity) {
          return 'Infinity';
        }
        if(input === -Infinity) {
          return '-Infinity';
        }
      }
      if(typeof input === 'string' && input.length > max_string_length) {
        return input.slice(0, max_string_length) + '… [truncated; ' + input.length + ' characters]';
      }
      return input;
    }

    function visit(input, depth, path) {
      if(depth > 0) {
        if(!remaining_values) return '[Truncated]';
        remaining_values--;
      }
      if(input === null || (typeof input !== 'object' && typeof input !== 'function')) {
        return primitive(input);
      }
      if(typeof input === 'function') {
        return primitive(input);
      }
      if(ancestors.has(input)) {
        return '[Circular *' + ancestors.get(input) + ']';
      }
      if(depth > max_depth) {
        return '[' + PRDC_JSLAB_VALUE_SERIALIZER.typeLabel(input) + ']';
      }
      if(input instanceof Date) {
        return PRDC_JSLAB_VALUE_SERIALIZER.dateText(input);
      }
      if(input instanceof RegExp) {
        return PRDC_JSLAB_VALUE_SERIALIZER.regExpText(input);
      }
      ancestors.set(input, path);
      try {
        if(input instanceof Error) {
          const name = Object.getOwnPropertyDescriptor(input, 'name')?.value ||
            PRDC_JSLAB_VALUE_SERIALIZER.className(input, 'Error');
          const message = Object.getOwnPropertyDescriptor(input, 'message')?.value || '';
          const stack = Object.getOwnPropertyDescriptor(input, 'stack')?.value || '';
          return {
            name: visit(name, depth + 1, path + '.name'),
            message: visit(message, depth + 1, path + '.message'),
            stack: visit(stack, depth + 1, path + '.stack')
          };
        }
        if(input instanceof Map) {
          var map_entries = [];
          var map_index = 0;
          for(const [key, entry_value] of Map.prototype.entries.call(input)) {
            if(map_index >= max_properties || !remaining_values) {
              break;
            }
            map_entries.push([
              visit(key, depth + 1, path + '.<key:' + map_index + '>'),
              visit(entry_value, depth + 1, path + '.<value:' + map_index + '>')
            ]);
            map_index++;
          }
          var map_result = { type: PRDC_JSLAB_VALUE_SERIALIZER.typeLabel(input), entries: map_entries };
          const overflow = PRDC_JSLAB_VALUE_SERIALIZER.collectionSize(input) - map_entries.length;
          if(overflow > 0) map_result.overflow = overflow;
          return map_result;
        }
        if(input instanceof Set) {
          var set_values = [];
          var set_index = 0;
          for(const entry_value of Set.prototype.values.call(input)) {
            if(set_index >= max_properties || !remaining_values) {
              break;
            }
            set_values.push(visit(entry_value, depth + 1, path + '.<entry:' + set_index + '>'));
            set_index++;
          }
          var set_result = { type: PRDC_JSLAB_VALUE_SERIALIZER.typeLabel(input), values: set_values };
          const overflow = PRDC_JSLAB_VALUE_SERIALIZER.collectionSize(input) - set_values.length;
          if(overflow > 0) set_result.overflow = overflow;
          return set_result;
        }
        const array = Array.isArray(input);
        if(array || ArrayBuffer.isView(input)) {
          const total = array ? input.length : PRDC_JSLAB_VALUE_SERIALIZER.typedArrayLength(input) ?? 0;
          var length = Math.min(total, max_array_length);
          var array_result = [];
          for(var index = 0; index < length && remaining_values; index++) {
            var indexed = Object.getOwnPropertyDescriptor(input, String(index));
            if(indexed && 'value' in indexed) {
              array_result.push(visit(indexed.value, depth + 1, path + '[' + index + ']'));
            } else {
              remaining_values--;
              array_result.push('[empty]');
            }
          }
          if(total > array_result.length) {
            array_result.push('… ' + (total - array_result.length) + ' more items');
          }
          return array_result;
        }

        var keys = Reflect.ownKeys(input);
        var result = Object.create(null);
        var shown = Math.min(keys.length, max_properties);
        for(var key_index = 0; key_index < shown && remaining_values; key_index++) {
          var key = keys[key_index];
          var name = typeof key === 'symbol' ? '[' + String(key) + ']' : String(key);
          var descriptor = Object.getOwnPropertyDescriptor(input, key);
          if(!descriptor) continue;
          if('value' in descriptor) {
            result[name] = visit(descriptor.value, depth + 1, path + '.' + name);
          } else {
            remaining_values--;
            if(descriptor.get && descriptor.set) result[name] = '[Getter/Setter]';
            else result[name] = descriptor.get ? '[Getter]' : '[Setter]';
          }
        }
        if(keys.length > key_index) {
          result['…'] = keys.length - key_index + ' more properties';
        }
        return result;
      } catch(err) {
        return '[Uninspectable: ' + String(err?.message || err) + ']';
      } finally {
        ancestors.delete(input);
      }
    }

    return visit(value, 0, '$');
  }

  /**
   * Safely stringifies an arbitrary value for human-readable display.
   * @param {*} value Runtime value.
   * @param {Object} [options={}] Normalization and output options.
   * @returns {string} Bounded serialized text.
   */
  static safeStringify(value, options = {}) {
    var normalized = PRDC_JSLAB_VALUE_SERIALIZER.normalizeValue(value, options);
    var indent = options.indent === undefined ? 2 : options.indent;
    var text;
    try {
      text = JSON.stringify(normalized, null, indent);
    } catch(err) {
      text = JSON.stringify('[Unserializable: ' + String(err?.message || err) + ']');
    }
    if(text === undefined) {
      text = String(normalized);
    }
    return options.escape_html ? PRDC_JSLAB_TEXT.escapeHTML(text, 'text') : text;
  }
}


exports.normalizeValue = PRDC_JSLAB_VALUE_SERIALIZER.normalizeValue;
exports.safeStringify = PRDC_JSLAB_VALUE_SERIALIZER.safeStringify;

exports.escapeHTML = PRDC_JSLAB_TEXT.escapeHTML;

exports.PRDC_JSLAB_VALUE_SERIALIZER = PRDC_JSLAB_VALUE_SERIALIZER;
