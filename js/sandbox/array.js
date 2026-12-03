/**
 * @file JSLAB library array submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for JSLAB array submodule.
 * Column-major order for matrix operation
 */
class PRDC_JSLAB_LIB_ARRAY {

  /**
   * Constructs an array submodule object for JSLAB.
   * @param {Object} jsl - Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
  }

  /**
   * Converts an iterable or array-like object into a standard array.
   * @param {Iterable|ArrayLike} A - The iterable or array-like object to convert.
   * @returns {Array} A new array containing the elements from the input.
   */
  array(A) {
    return Array.from(A);
  }

  /**
   * Retrieves the last element from the provided array.
   * @param {Array} A - The array from which the last element is to be retrieved.
   * @returns {*} The last element of the array. If the array is empty, returns undefined.
   */
  end(A) {
    return A[A.length - 1];
  }

  /**
   * Returns the index of the last element in the array.
   * @param {Array} A - The array to evaluate.
   * @returns {number} The index of the last element.
   */
  endi(A) {
    return A.length - 1;
  }

  /**
   * Retrieves a specific column from the provided matrix.
   * @param {Array} A - The matrix array.
   * @param {number} col - The column index to retrieve.
   * @returns {Array} The specified column as an array.
   */
  column(A, col) {
    return A.map(function(x) {
      return x[col];
    });
  }

  /**
   * Retrieves a specific row from the provided matrix.
   * @param {Array} A - The matrix array.
   * @param {number} row - The row index to retrieve.
   * @returns {Array} The specified row as an array.
   */
  row(A, row) {
    return A[row];
  }

  /**
   * Returns the first N elements from an array.
   * @param {Array} A - The input array.
   * @param {number} [N=1] - The number of elements to return from the start.
   * @returns {Array} - An array containing the first N elements.
   */
  first(A, N = 1) {
    return A.slice(0, N);
  }

  /**
   * Returns the last N elements from an array.
   * @param {Array} A - The input array.
   * @param {number} [N=1] - The number of elements to return from the end.
   * @returns {Array} - An array containing the last N elements.
   */
  last(A, N = 1) {
    const start = -N;
    return A.slice(start === 0 ? A.length : start);
  }

  /**
   * Generates an array of indices based on rows and columns.
   * @param {number|number[]} rows - The row index or array of row indices.
   * @param {number|number[]} cols - The column index or array of column indices.
   * @param {number} rows_max - The maximum number of rows.
   * @returns {number[]} An array of calculated indices.
   */
  index(rows, cols, rows_max) {
    if(!Array.isArray(rows)) {
      rows = [rows];
    }
    if(!Array.isArray(cols)) {
      cols = [cols];
    }
    var A = this.zeros(rows.length * cols.length);

    var k = 0;
    for(var j = 0; j < cols.length; j++) {
      for(var i = 0; i < rows.length; i++) {
        A[k++] = rows[i] + cols[j] * rows_max;
      }
    }

    return A;
  }

  /**
   * Finds all indices of a specified value in the array.
   * @param {Array} A - The array to search.
   * @param {*} value - The value to find.
   * @returns {number[]} An array of indices where the value is found.
   */
  indexOfAll(A, value) {
    return A.reduce(function(a, e, i) {
      if(e === value) {
        a.push(i);
      }
      return a;
    }, []);
  }

  /**
   * Returns the index of a value in an array.
   * @param {Array} A - Array to search.
   * @param {*} value - Value to locate.
   * @returns {number} Index of value or -1.
   */
  indexOf(A, value) {
    return A.indexOf(value);
  }

  /**
   * Finds the index of a sequence of elements in the array.
   * @param {Array} A - The array to search.
   * @param {Array} search_elements - The sequence of elements to find.
   * @param {number} [from_index=0] - The index to start the search from.
   * @returns {number} The starting index of the found sequence, or -1 if not found.
   */
  indexOfMulti(A, search_elements, from_index) {
    const first = search_elements[0];
    const length = search_elements.length;
    const index = Array.prototype.indexOf.call(A, first, from_index || 0);
    if(length <= 1) return index;
    if(index < 0 || index + length > A.length) return -1;

    // Record prefix lengths so a mismatch does not restart the buffer scan.
    const prefixes = new Uint32Array(length);
    for(let i = 1, prefix = 0; i < length; i++) {
      const value = search_elements[i];
      while(prefix && value !== search_elements[prefix]) prefix = prefixes[prefix - 1];
      if(value === search_elements[prefix]) prefix++;
      prefixes[i] = prefix;
    }

    for(let i = index, matched = 0; i < A.length; i++) {
      const value = A[i];
      while(matched && value !== search_elements[matched]) matched = prefixes[matched - 1];
      if(value !== search_elements[matched] || ++matched < length) continue;
      const start = i - length + 1;
      // Native indexOf skips holes at the start of a match.
      if(first !== undefined || start in Object(A)) return start;
      matched = prefixes[matched - 1];
    }
    return -1;
  }

  /**
   * Shuffles indices of an array using the Fisher-Yates algorithm.
   * @param {Array} array Array whose indices are to be shuffled.
   * @return {Array} Shuffled array of indices.
   */
  shuffleIndices(array) {
    const idx = Array.from(array.keys());
    for(let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    return idx;
  }

  /**
   * Sets a subset of array elements based on provided indices.
   * @param {Array|TypedArray} A - The target array.
   * @param {number[]} indices - The indices at which to set values.
   * @param {*} B - An array of values or a single value to assign at every index.
   * @returns {void}
   */
  setSub(A, indices, B) {
    const multiple_values = Array.isArray(B);
    for(let i = 0; i < indices.length; i++) {
      A[indices[i]] = multiple_values ? B[i] : B;
    }
  }

  /**
   * Sets a subset of array elements based on provided boolean indices.
   * @param {Array|TypedArray} A - The target array to modify.
   * @param {ArrayLike<boolean|number>} b - A mask selecting elements with nonzero or true values.
   * @param {*} B - An array of values or a single value to assign wherever the mask selects.
   * @returns {void}
   */
  setSubB(A, b, B) {
    this.setSub(A, this.b2i(b), B);
  }

  /**
   * Retrieves a subset of array elements based on provided indices.
   * @param {Array|TypedArray} A - The source array.
   * @param {number[]} indices - The indices of elements to retrieve.
   * @returns {Array} An array containing the retrieved elements.
   */
  getSub(A, indices) {
    const B = new Array(indices.length);
    for(let i = 0; i < indices.length; i++) {
      B[i] = A[indices[i]];
    }
    return B;
  }

  /**
   * Retrieves a subset of array elements based on provided indices.
   * @param {Array|TypedArray} A - The source array.
   * @param {ArrayLike<boolean|number>} b - A mask selecting elements with nonzero or true values.
   * @returns {Array} An array containing the retrieved elements.
   */
  getSubB(A, b) {
    return this.getSub(A, this.b2i(b));
  }

  /**
   * Moves an element within the array from one index to another.
   * @param {Array} A - The array to modify.
   * @param {number} from_index - The index of the element to move.
   * @param {number} to_index - The target index where the element should be moved.
   * @returns {Array} The modified array with the element moved.
   */
  moveElement(A, from_index, to_index) {
    const start_index = from_index < 0 ? A.length + from_index : from_index;

    if(start_index >= 0 && start_index < A.length) {
      const end_index = to_index < 0 ? A.length + to_index : to_index;

      const [item] = A.splice(from_index, 1);
      A.splice(end_index, 0, item);
    }
    return A;
  }

  /**
   * Removes an element from the array at the specified index.
   * @param {Array} A - The array to modify.
   * @param {number} index - The index of the element to remove.
   * @returns {Array} The array after the element has been removed.
   */
  removeElement(A, index) {
    return A.splice(index, 1);
  }

  /**
   * Removes the first occurrence of a specified value from the array.
   * @param {Array} A - The array to modify.
   * @param {*} value - The value to remove.
   * @returns {Array} The array after the value has been removed.
   */
  removeElementByValue(A, value) {
    var index = A.indexOf(value);
    if(index !== -1) {
      A.splice(index, 1);
    }
    return A;
  }

  /**
   * Removes elements from array A that have properties listed in array B.
   * @param {Array<Object>} A - The array to filter.
   * @param {Array} B - The array of properties or values to remove.
   * @param {string} [prop] - The property name to check in objects within A.
   * @returns {Array} The filtered array.
   */
  removeElementProp(A, B, prop) {
    const excluded = new Set(B);
    if(prop) {
      return A.filter(element => !excluded.has(element[prop]));
    }
    return A.filter(element => !excluded.has(element));
  }

  /**
   * Finds the index of the first object in the array where the specified property matches the given value.
   * @param {Array<Object>} A - The array to search.
   * @param {string} property - The property name to compare.
   * @param {*} value - The value to match.
   * @returns {number} The index of the matching object, or -1 if not found.
   */
  findIndexProp(A, property, value) {
    return A.findIndex(function(object) {
      return object[property] == value;
    });
  }

  /**
   * Sets a value at the specified multi-dimensional indices in the array.
   * @param {Array} A - The target array.
   * @param {number[]} indices - An array of indices representing the position.
   * @param {*} value - The value to set.
   * @returns {*} The value that was set.
   */
  setValueAt(A, indices, value) {
    var reference = A;
    for(var i = 0; i < indices.length - 1; i++) {
      reference = reference[indices[i]];
    }
    reference[indices[indices.length - 1]] = value;
    return reference;
  }

  /**
   * Retrieves a value from the array at the specified multi-dimensional indices.
   * @param {Array} A - The source array.
   * @param {number[]} indices - An array of indices representing the position.
   * @returns {*} The value at the specified indices, or undefined if out of bounds.
   */
  getValueAt(A, indices) {
    if(!Array.isArray(A)) return undefined;
    let reference = A;
    for(const index of indices) {
      if(reference == null || !(index >= 0 && index < reference.length)) return undefined;
      reference = reference[index];
    }
    return reference;
  }

  /**
   * Alias for setValueAt.
   * @param {Array} A - The target array.
   * @param {number[]} indices - An array of indices representing the position.
   * @param {*} value - The value to set.
   * @returns {*} The value that was set.
   */
  setVal(A, indices, value) {
    return this.setValueAt(A, indices, value);
  }

  /**
   * Alias for getValueAt.
   * @param {Array} A - The source array.
   * @param {number[]} indices - An array of indices representing the position.
   * @returns {*} The value at the specified indices, or undefined if out of bounds.
   */
  getVal(A, indices) {
    return this.getValueAt(A, indices);
  }

  /**
   * Returns the intersection of two arrays.
   * @param {Array} A - First array.
   * @param {Array} B - Second array.
   * @returns {Array} Common elements.
   */
  arrayIntersect(A, B) {
    if(A.length > B.length) {
      [A, B] = [B, A];
    }
    const set_B = new Set(B);
    return [...A.filter(item => set_B.has(item))];
  }

  /**
   * Creates a shallow copy of the provided array.
   * @param {Array} A - The array to clone.
   * @returns {Array} A new array containing all elements from A.
   */
  cloneArray(A) {
    return structuredClone(A);
  }

  /**
   * Creates an n-dimensional array.
   * @param {number} length - The size of the first dimension.
   * @param {...number} [dimensions] - Sizes of subsequent dimensions.
   * @returns {Array} The newly created n-dimensional array.
   */
  createArray(length, ...dimensions) {
    var A = new Array(length || 0);
    if(dimensions.length > 0) {
      for(var i = 0; i < length; i++) {
        A[i] = this.createArray(...dimensions);
      }
    }

    return A;
  }

  /**
   * Creates an n-dimensional array filled with a specific value.
   * @param {number} length - The size of the first dimension.
   * @param {*} val - The value to fill the array with.
   * @param {...number} [dimensions] - Sizes of subsequent dimensions.
   * @param {...*} rest
   * @returns {Array} The filled n-dimensional array.
   */
  createFilledArray(length, ...rest) {
    var A = new Array(length || 0);
    if(rest.length > 1) {
      for(var i = 0; i < length; i++) {
        A[i] = this.createFilledArray(...rest);
      }
    } else if(rest.length === 1) {
      A.fill(rest[0]);
    }
    return A;
  }

  /**
   * Fills the array with a specific value.
   * @param {*} val - The value to fill the array with.
   * @param {Array} A - The array to fill.
   * @param {number} length - The number of elements to fill.
   * @returns {void}
   */
  fill(val, A, length) {
    for(var i = 0; i < length; i++) {
      A[i] = val;
    }
  }

  /**
   * Creates an n-dimensional array filled with NaN.
   * @param {...number} size - The size of each dimension.
   * @returns {Array} The NaN-filled n-dimensional array.
   */
  NaNs(...size) {
    return this.createFilledArray(...size, NaN);
  }

  /**
   * Creates an n-dimensional array filled with zeros.
   * @param {...number} size - The size of each dimension.
   * @returns {Array} The zero-filled n-dimensional array.
   */
  zeros(...size) {
    return this.createFilledArray(...size, 0);
  }

  /**
   * Creates an n-dimensional array filled with ones.
   * @param {...number} size - The size of each dimension.
   * @returns {Array} The one-filled n-dimensional array.
   */
  ones(...size) {
    return this.createFilledArray(...size, 1);
  }

  /**
   * Creates a 2-dimensional identity matrix.
   * @param {number} size - The size of the identity matrix.
   * @returns {Array} The identity matrix as a 2D array.
   */
  eye(size) {
    return this.diag(this.ones(size), size);
  }

  /**
   * Scales an array by a scalar.
   * @param {Array<number>} A - The array to scale.
   * @param {number} s - The scalar value.
   * @returns {Array<number>} The scaled array.
   */
  scale(A, s) {
    var obj = this;
    return A.map(function(x) {
      if(Array.isArray(x)) {
        return obj.scale(x, s);
      } else {
        return x * s;
      }
    });
  }

  /**
   * Creates a linearly spaced vector.
   * @param {number} x1 - The start value.
   * @param {number} x2 - The end value.
   * @param {number} [rows=100] - The number of points.
   * @returns {Array<number>} The linearly spaced vector, containing only the end value when one point is requested.
   */
  linspace(x1, x2, rows = 100) {
    if(rows === 1) return [x2];
    var A = new Array(rows);
    var dx = (x2 - x1) / (rows - 1);
    for(var i = 0; i < rows; i++) {
      A[i] = x1 + dx * i;
    }
    return A;
  }

  /**
   * Generates an array of numbers within a specified range.
   * @param {...*} args - The start, end, and optional step for the range.
   * @returns {Array<number>} An array containing numbers within the specified range.
   * @throws {RangeError} If bounds are not finite or the step cannot produce a representable sequence.
   */
  range(...args) {
    const { math } = this.jsl.inter.env;
    let bounds = args;
    if(args.length === 1 && typeof args[0] === 'string') {
      const parts = args[0].split(':').map(Number);
      if(!parts.some(Number.isNaN)) {
        if(parts.length === 2) bounds = parts;
        if(parts.length === 3) bounds = [parts[0], parts[2], parts[1]];
        if(bounds !== args && math.config().number === 'BigNumber') {
          bounds = bounds.map(value => math.bignumber(value));
        }
      }
    }
    if(bounds.length === 2 || bounds.length === 3) {
      if(bounds.every(value => typeof value === 'number')) {
        return this._numberRange(bounds, math);
      } else if(bounds.every(value => typeof value === 'number' || math.isBigNumber(value))) {
        return this._bigNumberRange(bounds, math);
      }
    }
    return [...math.range(...args, true).toArray()];
  }

  /**
   * Builds a numeric range with Math.js endpoint comparisons.
   * @param {number[]} bounds Start, end, and optional step.
   * @param {Object} math The owning Math.js instance.
   * @returns {number[]} Values of the inclusive range.
   */
  _numberRange(bounds, math) {
    const [start, end, step = 1] = bounds;
    if(!bounds.every(Number.isFinite)) throw new RangeError('Range requires finite bounds and step.');
    if(step === 0) return [];
    const span = end - start;
    const count = Number.isFinite(span) ? span / step : end / step - start / step;
    const within = step > 0 ? math.smallerEq : math.largerEq;
    if(count >= 0xffffffff || within(start + step * 0xffffffff, end)) {
      throw new RangeError('Range exceeds the maximum array length.');
    }
    const result = [];
    for(let value = start; within(value, end);) {
      const next = value + step;
      if(next === value) throw new RangeError('Range step is too small to advance the sequence.');
      result.push(value);
      value = next;
    }
    return result;
  }

  /**
   * Builds a BigNumber range using Math.js precision and endpoint comparisons.
   * @param {Array} bounds Start, end, and optional step.
   * @param {Object} math The owning Math.js instance.
   * @returns {Array} BigNumber values of the inclusive range.
   */
  _bigNumberRange(bounds, math) {
    const [start, end, step = math.bignumber(1)] = bounds.map(value => math.bignumber(value));
    if(![start, end, step].every(value => value.isFinite())) {
      throw new RangeError('Range requires finite bounds and step.');
    }
    if(step.isZero()) return [];
    const within = step.gt(0) ? math.smallerEq : math.largerEq;
    if(end.minus(start).div(step).gte(0xffffffff) || within(start.plus(step.times(0xffffffff)), end)) {
      throw new RangeError('Range exceeds the maximum array length.');
    }
    const result = [];
    for(let value = start; within(value, end);) {
      const next = value.plus(step);
      if(next.eq(value)) throw new RangeError('Range step is too small to advance the sequence.');
      result.push(value);
      value = next;
    }
    return result;
  }

  /**
   * Generates a sequence of numbers from `x1` to `x2` with increments of `dx`.
   * @param {number} x1 - The starting value of the sequence.
   * @param {number} x2 - The ending value of the sequence.
   * @param {number} dx - The increment between values in the sequence.
   * @returns {number[]} An array of numbers from `x1` to `x2` with step size `dx`.
   * @throws {RangeError} If the inputs are not finite or the sequence cannot be represented as an array.
   */
  colon(x1, x2, dx) {
    if(dx === 0) {
      this.jsl.inter.env.error('@colon: ' + this.jsl.inter.lang.string(189));
      return [];
    }
    if(![x1, x2, dx].every(Number.isFinite)) throw new RangeError('Colon requires finite bounds and step.');
    const span = x2 - x1;
    const steps = Number.isFinite(span) ? span / dx : x2 / dx - x1 / dx;
    if(steps >= 0xffffffff) throw new RangeError('Colon sequence exceeds the maximum array length.');
    const x = [];
    const tolerance = Math.min(1e-14, Math.abs(dx) / 2);
    let n = 0;
    let xi = x1;
    const increasing = dx > 0;

    while(
      (increasing && xi <= x2 + tolerance) ||
      (!increasing && xi >= x2 - tolerance)
    ) {
      x.push(xi);
      if(xi === x2) break;
      const next = x1 + dx * ++n;
      if(next === xi) throw new RangeError('Colon step is too small to advance the sequence.');
      xi = next;
    }

    return x;
  }

  /**
   * Applies a function to corresponding elements of one or more arrays.
   * @param {Function} func - The function to apply to the elements.
   * @param {...Array} arrays - One or more arrays to process.
   * @returns {Array} A new array with the function applied to each corresponding element.
   */
  elementWise(func, ...arrays) {
    const length = arrays[0].length;
    const result = [];
    const values = new Array(arrays.length);
    for(let i = 0; i < length; i++) {
      for(let input = 0; input < arrays.length; input++) {
        values[input] = arrays[input][i];
      }
      result.push(func(...values));
    }

    return result;
  }

  /**
   * Applies a function to each element of an array or matrix along a specified dimension.
   * @param {Array|Matrix} A - The array or matrix to process.
   * @param {number} dim - The dimension along which to apply the function.
   * @param {Function} fun - The function to apply to each element.
   * @returns {Array|Matrix} The result of applying the function to A.
   */
  arrayfun(A, dim, fun) {
    return this.jsl.inter.env.math.apply(A, dim, fun);
  }

  /**
   * Performs element-wise division on two arrays or matrices.
   * @param {Array|Matrix} x - The numerator array or matrix.
   * @param {Array|Matrix} y - The denominator array or matrix.
   * @returns {Array|Matrix} The result of the element-wise division.
   */
  divideEl(x, y) {
    return this.jsl.inter.env.math.dotDivide(x, y);
  }

  /**
   * Performs element-wise multiplication on two arrays or matrices.
   * @param {Array|Matrix} x - The first array or matrix.
   * @param {Array|Matrix} y - The second array or matrix.
   * @returns {Array|Matrix} The result of the element-wise multiplication.
   */
  multiplyEl(x, y) {
    return this.jsl.inter.env.math.dotMultiply(x, y);
  }

  /**
   * Raises elements of an array or matrix to the power of elements in another array or matrix, element-wise.
   * @param {Array|Matrix} x - The base array or matrix.
   * @param {Array|Matrix|number} y - The exponent array, matrix, or scalar.
   * @returns {Array|Matrix} The result of the element-wise exponentiation.
   */
  powEl(x, y) {
    return this.jsl.inter.env.math.dotPow(x, y);
  }

  /**
   * Calculates the dot product of two vectors or of corresponding matrix columns.
   * @param {number[]} x - The first input vector or flat array.
   * @param {number[]} y - The second input vector or flat array.
   * @param {number} [cols] - Number of columns when the inputs store matrices in column-major order.
   * @returns {number|number[]} The vector dot product, or one dot product per column.
   */
  dot(x, y, cols) {
    const { math } = this.jsl.inter.env;
    if(!cols) return math.dot(x, y);
    const columns = Number(cols);
    const rows = x.length / columns;
    if(!Number.isSafeInteger(columns) || columns < 1 || !Number.isInteger(rows) || x.length !== y.length) {
      throw new RangeError('@dot: ' + this.jsl.inter.lang.string(178));
    }
    const result = new Array(columns);
    const x_column = new Array(rows);
    const y_column = new Array(rows);
    for(let col = 0; col < columns; col++) {
      const start = col * rows;
      for(let row = 0; row < rows; row++) {
        x_column[row] = x[start + row];
        y_column[row] = y[start + row];
      }
      result[col] = math.dot(x_column, y_column);
    }
    return result;
  }

  /**
   * Determines if the element is greater than zero.
   * @param {number} e - The element to check.
   * @returns {boolean} True if greater than zero, otherwise false.
   */
  lZero(e) {
    return e > 0;
  }

  /**
   * Converts a boolean or numeric mask into an array of selected indices.
   * @param {ArrayLike<boolean|number>} arr - The mask to read.
   * @returns {number[]} The indices with truthy values in the mask.
   */
  b2i(arr) {
    const indices = [];
    for(let index = 0; index < arr.length; index++) {
      if(arr[index]) indices.push(index);
    }
    return indices;
  }

  /**
   * Calculates the average value of an array.
   * @param {Array<number>} arr - The array to average.
   * @returns {number} The average value.
   */
  average(arr) {
    const sum = arr.reduce((total, value) => total + value, 0);
    if(sum !== Infinity && sum !== -Infinity) return sum / arr.length;

    const scale = arr.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    if(!Number.isFinite(scale)) return sum / arr.length;
    const scaled_sum = arr.reduce((total, value) => total + value / scale, 0);
    return (scaled_sum / arr.length) * scale;
  }

  /**
   * Calculates the Exponential Moving Average of the data.
   * @param {number[]} data - The data array.
   * @param {number} alpha - The smoothing factor between 0 and 1.
   * @returns {number[]} The Exponential Moving Average of the data.
   */
  averageEM(data, alpha) {
    if(data.length === 0) return [];
    var result = [];
    var ema = data[0];
    result.push(ema);
    for(var i = 1; i < data.length; i++) {
      ema = alpha * data[i] + (1 - alpha) * ema;
      result.push(ema);
    }
    return result;
  }

  /**
   * Applies a moving average filter to an input array while keeping the output array the same size.
   * @param {number[]} inputArray - The array of numbers to filter.
   * @param {number} windowSize - The size of the moving window (number of elements to average).
   * @returns {number[]} The filtered array with the same length as the input array.
   */
  averageMoving(inputArray, windowSize) {
    const length = inputArray.length;
    const halfWindow = Math.floor(windowSize / 2);
    const result = new Array(length);
    if(!(halfWindow >= 0)) return result.fill(NaN);

    // Keep sums for both ends of the window so retired samples never need subtracting.
    const left_sums = [];
    let first = 0, after_last = 0, right_sum = 0;
    for(let i = 0; i < length; i++) {
      const start = Math.max(0, i - halfWindow);
      const end = Math.min(length, i + halfWindow + 1);
      while(after_last < end) {
        right_sum += inputArray[after_last++];
      }
      if(first < start) {
        if(!left_sums.length) {
          let sum = 0;
          for(let j = after_last - 1; j >= first; j--) {
            sum += inputArray[j];
            left_sums.push(sum);
          }
          right_sum = 0;
        }
        left_sums.pop();
        first++;
      }
      result[i] = ((left_sums.at(-1) ?? 0) + right_sum) / (after_last - first);
    }
    return result;
  }

  /**
   * Applies a moving average filter to an input array while keeping the output array the same size.
   * @param {number[]} inputArray - The array of numbers to filter.
   * @param {number} windowSize - The size of the moving window (number of elements to average).
   * @returns {number[]} The filtered array with the same length as the input array.
   */
  movmean(inputArray, windowSize) {
    return this.averageMoving(inputArray, windowSize);
  }

  /**
   * Determines if two arrays are equal.
   * @param {Array} A1 - The first array.
   * @param {Array} A2 - The second array.
   * @returns {boolean} True if arrays are equal, otherwise false.
   */
  isequal(A1, A2) {
    let n;
    if((n = A1.length) != A2.length) {
      return false;
    }
    for(let i = 0; i < n; i++) {
      if(A1[i] !== A2[i]) {
        return false;
      }
    }
    return true;
  }

  /**
   * Negates the boolean values in an array.
   * @param {Array<boolean>} A - The array to negate.
   * @returns {Array<boolean>} The negated array.
   */
  neg(A) {
    var B = new Array(A.length);
    for(var i = 0; i < A.length; i++) {
      B[i] = !A[i];
    }
    return B;
  }

  /**
   * Determines if all elements in an array evaluate to true.
   * @param {Array<boolean>} A - The array to check.
   * @returns {boolean} True if all elements are true, otherwise false.
   */
  all(A) {
    let n = A.length;
    for(let i = 0; i < n; i++) {
      if(!A[i]) {
        return false;
      }
    }
    return true;
  }

  /**
   * Determines if any element in an array evaluates to true.
   * @param {Array<boolean>} A - The array to check.
   * @returns {boolean} True if any element is true, otherwise false.
   */
  any(A) {
    let n = A.length;
    for(let i = 0; i < n; i++) {
      if(A[i]) {
        return true;
      }
    }
    return false;
  }

  /**
   * Checks if the array contains a specified item.
   * @param {Array} arr - The array to search.
   * @param {*} item - The item to search for.
   * @returns {boolean} True if the item is found, otherwise false.
   */
  arrayContains(arr, item) {
    if(!Array.prototype.indexOf) {
      var i = arr.length;
      while(i--) {
        if(arr[i] === item) {
          return true;
        }
      }
      return false;
    }
    return arr.indexOf(item) != -1;
  }

  /**
   * Checks if an array contains any duplicate elements.
   * @param {Array} array - The array to check for duplicates.
   * @returns {boolean} True if duplicates are found, false otherwise.
   */
  hasDuplicates(array) {
    return new Set(array).size !== array.length;
  }

  /**
   * Removes duplicate values from an array.
   * @param {Array} arr - The array from which duplicates are to be removed.
   * @returns {Array} An array containing only unique elements from the original array.
   */
  removeDuplicates(arr) {
    const seen = new Set();
    return arr.filter(item => {
      // Preserve the previous strict-equality behavior for NaN.
      if(Number.isNaN(item) || seen.has(item)) return false;
      seen.add(item);
      return true;
    });
  }

  /**
   * Reverses the order of elements in each row of a matrix.
   * @param {Array} array - The matrix array to flip horizontally.
   * @returns {Array} The horizontally flipped matrix.
   */
  fliplr(array) {
    return array.reverse();
  }

  /**
   * Moves the first `n` elements of the array to the end.
   * @param {Array} array - The array to be modified.
   * @param {number} n - The number of elements to move from the start to the end.
   * @returns {Array} The modified array with the first `n` elements moved to the end.
   */
  movelr(array, n) {
    var A = [...array];
    if(A.length === 0 || n <= 0) {
      return array;
    }
    n = n % A.length;
    return A.slice(n).concat(A.slice(0, n));
  }

  /**
   * Adds multiple operands, which can be either scalars or arrays.
   * If multiple operands are arrays, they must be of the same length.
   * @param {...number|Array<number>} args - The operands, scalar or arrays.
   * @returns {number|Array<number>} The result of adding all operands.
   * @throws {Error} If input types are invalid or arrays have different lengths.
   */
  plus(...args) {
    if(args.length === 0) {
      this.jsl.inter.env.error('@plus: ' + this.jsl.inter.lang.string(350));
    }


    // Helper function to add two operands
    const addTwo = (a, b) => {
      // Array + Array
      if(Array.isArray(a) && Array.isArray(b)) {
        if(a.length !== b.length) {
          this.jsl.inter.env.error('@plus: ' + this.jsl.inter.lang.string(176)); // Arrays have different lengths
        }
        return a.map((val, idx) => addTwo(val, b[idx]));
      }

      // Array + Scalar/Complex
      if(Array.isArray(a)) {
        return a.map((val) => addTwo(val, b));
      }
      if(Array.isArray(b)) {
        return b.map((val) => addTwo(a, val));
      }

      // Complex + Complex
      if(this._isComplex(a) && this._isComplex(b)) {
        return { re: a.re + b.re, im: a.im + b.im };
      }

      // Complex + Number
      if(this._isComplex(a) && typeof b === 'number') {
        return { re: a.re + b, im: a.im };
      }
      if(typeof a === 'number' && this._isComplex(b)) {
        return { re: a + b.re, im: b.im };
      }

      // Number + Number
      if(typeof a === 'number' && typeof b === 'number') {
        return a + b;
      }

      this.jsl.inter.env.error('@plus: ' + this.jsl.inter.lang.string(177)); // Invalid type
      return false;
    };

    // Iterate through all arguments and accumulate the result
    return args.reduce((acc, current) => addTwo(acc, current));
  }

  /**
   * Adds multiple operands, which can be either scalars or arrays.
   * If multiple operands are arrays, they must be of the same length.
   * @param {...number|Array<number>} args - The operands, scalar or arrays.
   * @returns {number|Array<number>} The result of adding all operands.
   * @throws {Error} If input types are invalid or arrays have different lengths.
   */
  add(...args) {
    return this.plus(...args);
  }

  /**
   * Subtracts multiple operands from the first one, which can be either scalars or arrays.
   * If multiple operands are arrays, they must be of the same length.
   * @param {...number|Array<number>} args - The operands, scalar or arrays.
   * @returns {number|Array<number>} The result of subtracting all subsequent operands from the first one.
   * @throws {Error} If input types are invalid or arrays have different lengths.
   */
  minus(...args) {
    if(args.length === 0) {
      this.jsl.inter.env.error('@minus: ' + this.jsl.inter.lang.string(351));
    }


    const subtractTwo = (a, b) => {
      // Array - Array
      if(Array.isArray(a) && Array.isArray(b)) {
        if(a.length !== b.length) {
          this.jsl.inter.env.error('@minus: ' + this.jsl.inter.lang.string(176)); // Arrays have different lengths
        }
        return a.map((val, idx) => subtractTwo(val, b[idx]));
      }

      // Array - Scalar/Complex
      if(Array.isArray(a)) {
        return a.map((val) => subtractTwo(val, b));
      }

      // Scalar/Complex - Array  (broadcast scalar/complex over array)
      if(Array.isArray(b)) {
        return b.map((val) => subtractTwo(a, val));
      }

      // Complex - Complex
      if(this._isComplex(a) && this._isComplex(b)) {
        return { re: a.re - b.re, im: a.im - b.im };
      }

      // Complex - Number
      if(this._isComplex(a) && typeof b === 'number') {
        return { re: a.re - b, im: a.im };
      }

      // Number - Complex
      if(typeof a === 'number' && this._isComplex(b)) {
        return { re: a - b.re, im: -b.im };
      }

      // Number - Number
      if(typeof a === 'number' && typeof b === 'number') {
        return a - b;
      }

      this.jsl.inter.env.error('@minus: ' + this.jsl.inter.lang.string(177)); // Invalid type
      return false;
    };

    // Start from the first arg and subtract the rest
    let result = args[0];
    for(let i = 1; i < args.length; i++) {
      result = subtractTwo(result, args[i]);
    }
    return result;
  }

  /**
   * Subtracts multiple operands from the first one, which can be either scalars or arrays.
   * If multiple operands are arrays, they must be of the same length.
   * @param {...number|Array<number>} args - The operands, scalar or arrays.
   * @returns {number|Array<number>} The result of subtracting all subsequent operands from the first one.
   * @throws {Error} If input types are invalid or arrays have different lengths.
   */
  subtract(...args) {
    return this.minus(...args);
  }

  /**
   * Computes the cross product of two 3D vectors.
   * @param {number[]} A - The first 3D vector.
   * @param {number[]} B - The second 3D vector.
   * @param {number} cols - The number of columns (typically 1 for single vectors).
   * @returns {number[]} The cross product vector.
   */
  cross3D(A, B, cols = 1) {
    var C = new Array(3 * cols).fill(0);
    for(var j = 0; j < cols; j++) {
      C[j * 3] = A[j * 3 + 1] * B[j * 3 + 2] - A[j * 3 + 2] * B[j * 3 + 1];
      C[j * 3 + 1] = A[j * 3 + 2] * B[j * 3] - A[j * 3] * B[j * 3 + 2];
      C[j * 3 + 2] = A[j * 3] * B[j * 3 + 1] - A[j * 3 + 1] * B[j * 3];
    }
    return C;
  }

  /**
   * Computes the inverse of a matrix represented as a flat array.
   * @param {number[]} A - The input matrix in a flat array format.
   * @param {number} size - The number of rows and columns in the matrix.
   * @returns {number[]|false} The inverted matrix as a flat array, or `false` if the matrix is non-invertible.
   */
  inv(A, size) {
    var A_mat = this.reshape(A, size, size);
    try {
      return this.reshape(this.jsl.inter.env.math.inv(A_mat), size * size, 1);
    } catch{
      return false;
    }
  }

  /**
   * Concatenates multiple matrices row-wise.
   * @param {number} cols_C - The number of columns in the concatenated matrix.
   * @param {...Array} args - The matrices to concatenate.
   * @returns {Array} The concatenated matrix.
   */
  concatRow(cols_C, ...args) {
    var N = args.length;
    var rows_C = args.reduce((a, e) => a += e.length, 0) / cols_C;

    var C = new Array(rows_C * cols_C).fill(0);

    var p = 0;
    for(var j = 0; j < cols_C; j++) {
      for(var k = 0; k < N; k++) {
        var P = args[k].length / cols_C;
        for(var i = 0; i < P; i++) {
          C[p++] = args[k][j * P + i];
        }
      }
    }
    return C;
  }

  /**
   * Concatenates multiple matrices column-wise.
   * @param {number} rows_C - The number of rows in the concatenated matrix.
   * @param {...Array} args - The matrices to concatenate.
   * @returns {Array} The concatenated matrix.
   */
  concatCol(rows_C, ...args) {
    return args.flat();
  }

  /**
   * Concatenates multiple vectors.
   * @param {...Array} args - The vectors to concatenate.
   * @returns {Array} The concatenated vector.
   */
  concat(...args) {
    return args.flat();
  }

  /**
   * Repeats a row vector multiple times.
   * @param {Array} A - The row vector to repeat.
   * @param {number} rows - The number of times to repeat the row.
   * @returns {Array} The repeated row matrix.
   */
  repRow(A, rows) {
    var cols = A.length;
    var C = new Array(cols * rows).fill(0);
    for(var i = 0; i < cols; i++) {
      for(var j = 0; j < rows; j++) {
        C[i * rows + j] = A[i];
      }
    }
    return C;
  }

  /**
   * Repeats a column vector multiple times.
   * @param {Array} A - The column vector to repeat.
   * @param {number} cols - The number of times to repeat the column.
   * @returns {Array} The repeated column matrix.
   */
  repCol(A, cols) {
    var rows = A.length;
    var C = new Array(cols * rows).fill(0);
    for(var i = 0; i < cols; i++) {
      for(var j = 0; j < rows; j++) {
        C[i * rows + j] = A[j];
      }
    }
    return C;
  }

  /**
   * Sums the elements of each row in a matrix.
   * @param {Array<number>} A - The matrix array.
   * @param {number} rows - The number of rows in the matrix.
   * @param {number} cols - The number of columns in the matrix.
   * @returns {number[]} An array containing the sum of each row.
   */
  sumRow(A, rows, cols) {
    var C = new Array(rows).fill(0);
    for(var i = 0; i < rows; i++) {
      for(var j = 0; j < cols; j++) {
        C[i] += A[i * cols + j];
      }
    }
    return C;
  }

  /**
   * Sums the elements of each column in a matrix.
   * @param {Array<number>} A - The matrix array.
   * @param {number} rows - The number of rows in the matrix.
   * @param {number} cols - The number of columns in the matrix.
   * @returns {number[]} An array containing the sum of each column.
   */
  sumCol(A, rows, cols) {
    var C = new Array(cols).fill(0);
    for(var j = 0; j < cols; j++) {
      for(var i = 0; i < rows; i++) {
        C[j] += A[j * rows + i];
      }
    }
    return C;
  }

  /**
   * Calculates the Euclidean norm of each row in a matrix.
   * @param {Array<number>} A - The matrix array.
   * @param {number} rows - The number of rows in the matrix.
   * @param {number} cols - The number of columns in the matrix.
   * @returns {number[]} An array containing the norm of each row.
   */
  normRow(A, rows, cols) {
    const norms = new Array(rows);
    for(let row = 0; row < rows; row++) norms[row] = this._normSegment(A, row * cols, cols);
    return norms;
  }

  /**
   * Calculates the Euclidean norm of each column in a matrix.
   * @param {Array<number>} A - The matrix array.
   * @param {number} rows - The number of rows in the matrix.
   * @param {number} cols - The number of columns in the matrix.
   * @returns {number[]} An array containing the norm of each column.
   */
  normCol(A, rows, cols) {
    const norms = new Array(cols);
    for(let col = 0; col < cols; col++) norms[col] = this._normSegment(A, col * rows, rows);
    return norms;
  }

  /**
   * Computes the Euclidean norm of a contiguous segment using a scaled sum of squares.
   * @param {ArrayLike<number>} A Matrix data.
   * @param {number} start Index of the first value.
   * @param {number} length Number of values in the segment.
   * @returns {number} Euclidean norm of the segment.
   */
  _normSegment(A, start, length) {
    let scale = 0;
    let squares = 1;
    for(let i = 0; i < length; i++) {
      const value = Math.abs(A[start + i]);
      if(value === Infinity) {
        scale = Infinity;
      } else if(value > scale) {
        const ratio = scale / value;
        squares = 1 + squares * ratio * ratio;
        scale = value;
      } else if(value !== 0) {
        const ratio = value / scale;
        squares += ratio * ratio;
      }
    }
    return scale * Math.sqrt(squares);
  }

  /**
   * Transposes a matrix.
   * @param {Array<number>} A - The matrix array to transpose.
   * @param {number} rows - The number of rows in the original matrix.
   * @param {number} cols - The number of columns in the original matrix.
   * @returns {Array<number>} The transposed matrix array.
   */
  transpose(A, rows, cols) {
    var C = new Array(rows * cols).fill(0);
    for(var i = 0; i < rows; i++) {
      for(var j = 0; j < cols; j++) {
        C[j * rows + i] = A[i * cols + j];
      }
    }
    return C;
  }

  /**
   * Transposes a 2D matrix.
   * @param {Array[]} A - Input matrix.
   * @returns {Array[]} Transposed matrix.
   */
  transpose2D(A) {
    var n = A.length;
    var m = A[0].length;
    var T = Array.from({ length: m }, () => Array(n));
    for(var i = 0; i < n; i++) {
      for(var j = 0; j < m; j++) {
        T[j][i] = A[i][j];
      }
    }
    return T;
  }

  /**
   * Multiplies two matrices.
   * @param {Array<number>} A - The first matrix array.
   * @param {Array<number>} B - The second matrix array.
   * @param {number} rows_A - The number of rows in matrix A.
   * @param {number} cols_A - The number of columns in matrix A.
   * @param {number} cols_B - The number of columns in matrix B.
   * @returns {Array<number>} The resulting matrix array after multiplication.
   */
  multiply(A, B, rows_A, cols_A, cols_B) {
    const C = new Array(rows_A * cols_B).fill(0);
    if(!C.length) return C;
    for(let col = 0; col < cols_B; col++) {
      const output_offset = col * rows_A;
      const right_offset = col * cols_A;
      for(let shared = 0; shared < cols_A; shared++) {
        const left_offset = shared * rows_A;
        const right_value = B[right_offset + shared];
        for(let row = 0; row < rows_A; row++) {
          C[output_offset + row] += A[left_offset + row] * right_value;
        }
      }
    }
    return C;
  }

  /**
   * Performs element-wise dot product on columns of two matrices.
   * @param {Array<number>} A - The first matrix array.
   * @param {Array<number>} B - The second matrix array.
   * @param {number} rows - The number of rows in each matrix.
   * @param {number} cols - The number of columns in each matrix.
   * @returns {Array<number>} An array containing the dot product of each column.
   */
  dotColumn(A, B, rows, cols) {
    var C = new Array(cols).fill(0);
    for(var j = 0; j < cols; j++) {
      for(var i = 0; i < rows; i++) {
        C[j] += A[j * rows + i] * B[j * rows + i];
      }
    }
    return C;
  }

  /**
   * Creates a diagonal matrix from a given array.
   * @param {number[]} A - The array to form the diagonal.
   * @param {number} length - The size of the square matrix.
   * @returns {Array<number>} The diagonal matrix as a 1D array.
   */
  diag(A, length) {
    var B = new Array(length * length).fill(0);
    for(var i = 0; i < length; i++) {
      B[i * length + i] = A[i];
    }
    return B;
  }

  /**
   * Solves a linear system of equations using LU decomposition.
   * @param {Array<number>} A - The coefficient matrix.
   * @param {Array<number>} B - The constant terms.
   * @param {number} N - The size of the matrix (NxN).
   * @returns {Array<number>} The solution vector.
   */
  linsolve(A, B, N) {
    const coefficients = this.reshape(A, N, N);
    // A one-element reshape is flat, but LU solve requires a two-dimensional matrix.
    const matrix = N === 1 ? [coefficients] : coefficients;
    return this.reshape(this.jsl.inter.env.math.lusolve(matrix, B), 1, N);
  }

  /**
   * Computes the reciprocal of each element in the array.
   * @param {Array<number>} A - The array of numbers.
   * @param {number} length - The number of elements in the array.
   * @returns {Array<number>} An array containing the reciprocals of the original elements.
   */
  reciprocal(A, length) {
    var B = new Array(length).fill(0);
    for(var i = 0; i < length; i++) {
      B[i] = 1 / A[i];
    }
    return B;
  }

  /**
   * Reshapes an array into a new dimension.
   * @param {Array} A - The array to reshape.
   * @param {number|symbol} rows Number of rows, or the workspace `_` selector to infer it.
   * @param {number|symbol} cols Number of columns, or the workspace `_` selector to infer it.
   * @returns {Array} The reshaped array.
   * @throws {RangeError} If the input is ragged or the requested dimensions are incompatible.
   */
  reshape(A, rows, cols) {
    const nested = Array.isArray(A[0]);
    const source_rows = A.length;
    const source_cols = nested ? A[0].length : 1;
    if(nested) {
      for(let row = 0; row < source_rows; row++) {
        if(A[row]?.length !== source_cols) {
          throw new RangeError('@reshape: ' + this.jsl.inter.lang.string(178));
        }
      }
    }
    const length = source_rows * source_cols;
    [rows, cols] = this._resolveReshapeDimensions(length, rows, cols);

    const valueAt = nested ? index => A[index % source_rows][Math.floor(index / source_rows)] : index => A[index];
    if(rows === 1 || cols === 1) return Array.from({ length }, (_, index) => valueAt(index));
    const reshaped = Array.from({ length: rows }, () => Array(cols));
    if(length === 0) return reshaped;
    let index = 0;
    for(let col = 0; col < cols; col++) {
      for(let row = 0; row < rows; row++) {
        reshaped[row][col] = valueAt(index++);
      }
    }
    return reshaped;
  }

  /**
   * Resolves an inferred reshape dimension and checks the total number of elements.
   * @param {number} length Number of elements in the original data.
   * @param {number|symbol} rows Requested row count or the workspace inference symbol.
   * @param {number|symbol} cols Requested column count or the workspace inference symbol.
   * @returns {number[]} Validated row and column counts.
   */
  _resolveReshapeDimensions(length, rows, cols) {
    const infer = this.jsl.context._;
    if(rows === infer && Number.isSafeInteger(cols)) rows = length / cols;
    if(cols === infer && Number.isSafeInteger(rows)) cols = length / rows;
    if(!Number.isSafeInteger(rows) || rows < 0 || !Number.isSafeInteger(cols) || cols < 0 || length !== rows * cols) {
      throw new RangeError('@reshape: ' + this.jsl.inter.lang.string(178));
    }
    return [rows, cols];
  }

  /**
   * Finds the maximum element in the array and its index, excluding NaN values.
   * @param {number[]} A - The array to search.
   * @returns {Array} The maximum and its first index, or [NaN, -1] if there is no maximum.
   * @throws {TypeError} If the input is not an array.
   */
  maxi(A) {
    if(!Array.isArray(A)) {
      this.jsl.inter.env.error('@maxi: ' + this.jsl.inter.lang.string(190));
    }

    return this._extremeIndex(A, false);
  }

  /**
   * Finds the minimum element in the array and its index, excluding NaN values.
   * @param {number[]} A - The array to search.
   * @returns {Array} The minimum and its first index, or [NaN, -1] if there is no minimum.
   * @throws {TypeError} If the input is not an array.
   */
  mini(A) {
    if(!Array.isArray(A)) {
      this.jsl.inter.env.error('@mini: ' + this.jsl.inter.lang.string(190));
    }

    return this._extremeIndex(A, true);
  }

  /**
   * Finds the first occurrence of an extreme value in one pass.
   * @param {number[]} A - The array to search.
   * @param {boolean} find_minimum - Whether to look for the minimum.
   * @returns {Array} The extreme value and its index, or [NaN, -1].
   */
  _extremeIndex(A, find_minimum) {
    let best = NaN;
    let index = -1;
    for(let i = 0; i < A.length; i++) {
      const current = A[i];
      if(!isNaN(current) && (index === -1 || (find_minimum ? current < best : current > best))) {
        best = current;
        index = i;
      }
    }
    return [best, index];
  }

  /**
   * Sorts the array in ascending order with indices, placing NaN values last.
   * @param {number[]} A - The array to sort.
   * @returns {Array} An array containing the sorted values and their original indices.
   * @throws {TypeError} If the input is not an array.
   */
  sorti(A) {
    if(!Array.isArray(A)) {
      this.jsl.inter.env.error('@sorti: ' + this.jsl.inter.lang.string(190));
    }

    const scores = A.slice();
    const indices = scores.map((_, idx) => idx);
    indices.sort((i, j) => {
      const left = scores[i];
      const right = scores[j];
      const left_nan = isNaN(left);
      const right_nan = isNaN(right);
      return left_nan || right_nan ? Number(left_nan) - Number(right_nan) : left - right;
    });

    const sorted_scores = indices.map(i => scores[i]);
    return [sorted_scores, indices];
  }

  /**
   * Computes the weighted sum of two vectors and stores the result in the `ret` array.
   * @param {number[]} ret - The array to store the result.
   * @param {number} w1 - Weight for the first vector.
   * @param {number[]} v1 - The first vector.
   * @param {number} w2 - Weight for the second vector.
   * @param {number[]} v2 - The second vector.
   * @returns {void}
   */
  weightedSum(ret, w1, v1, w2, v2) {
    for(let j = 0; j < ret.length; ++j) {
      ret[j] = w1 * v1[j] + w2 * v2[j];
    }
  }

  /**
   * Computes the consecutive differences of elements in an array.
   * @param {number[]} A - The input array of numbers.
   * @returns {number[]} An array containing the differences between consecutive elements of the input array.
   */
  condiff(A) {
    return A.slice(1).map((num, i) => num - A[i]);
  }

  /**
   * Generates an array with random floating-point numbers within a specified range.
   * @param {number} l - The lower bound of the range.
   * @param {number} u - The upper bound of the range.
   * @param {number} rows - The number of rows.
   * @param {number} cols - The number of columns.
   * @param {Function} [randFun=Math.random] - The random function to use.
   * @returns {Array<number>} An array filled with random numbers within the specified range.
   */
  arrayRand(l, u, rows, cols, randFun) {
    if(!this.jsl.inter.format.isFunction(randFun)) {
      randFun = Math.random;
    }
    const scalar_lower = typeof l === 'number';
    const scalar_upper = typeof u === 'number';
    if(!Number.isSafeInteger(rows) || rows < 0 || !Number.isSafeInteger(cols) || cols < 0 ||
        (!scalar_lower && l?.length !== rows) || (!scalar_upper && u?.length !== rows)) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
    const count = rows * cols;
    if(!count) return [];
    if(scalar_lower && scalar_upper) {
      const span = u - l;
      return Array.from({ length: count }, () => l + span * randFun());
    }

    const lower = new Array(rows);
    const span = new Array(rows);
    for(let row = 0; row < rows; row++) {
      lower[row] = scalar_lower ? l : l[row];
      span[row] = (scalar_upper ? u : u[row]) - lower[row];
    }

    const samples = new Array(count);
    let index = 0;
    for(let col = 0; col < cols; col++) {
      for(let row = 0; row < rows; row++) {
        samples[index++] = lower[row] + span[row] * randFun();
      }
    }
    return samples;
  }

  /**
   * Generates an array with random integer numbers within a specified range.
   * @param {number[]} lu - An array containing the lower and upper bounds [lower, upper].
   * @param {number} rows - The number of rows.
   * @param {number} cols - The number of columns.
   * @param {Function} [randFun=Math.random] - The random function to use.
   * @returns {Array<number>} An array filled with random integers within the specified range.
   */
  arrayRandi(lu, rows, cols, randFun) {
    if(!this.jsl.inter.format.isFunction(randFun)) {
      randFun = Math.random;
    }
    return Array.from({ length: rows * cols }, () => Math.floor(randFun() * (lu[1] - lu[0] + 1) + lu[0]));
  }

  /**
   * Normalizes a 3D vector.
   * @param {number[]} v - The vector to normalize.
   * @returns {number[]} The normalized vector.
   */
  normalizeVector(v) {
    const [x, y, z] = v;
    const scale = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
    if(scale === 0) return [0, 0, 0];
    const divisor = Number.isFinite(scale) ? scale : 1;
    const sx = x / divisor, sy = y / divisor, sz = z / divisor;
    const length = Math.hypot(sx, sy, sz);
    return [sx / length, sy / length, sz / length];
  }

  /**
   * Computes the dot product of two 3D vectors.
   * @param {number[]} a - The first vector.
   * @param {number[]} b - The second vector.
   * @returns {number} The dot product of the vectors.
   */
  dotVector(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  /**
   * Calculates the angle between two vectors.
   * @param {number[]} a - The first vector.
   * @param {number[]} b - The second vector.
   * @returns {number} The angle in radians between vectors a and b.
   */
  angleVectors(a, b) {
    const direction_a = this.normalizeVector(a);
    const direction_b = this.normalizeVector(b);
    const sine = Math.hypot(...this.cross3D(direction_a, direction_b));
    const cosine = this.dotVector(direction_a, direction_b);
    return sine === 0 && cosine === 0 ? NaN : Math.atan2(sine, cosine);
  }

  /**
   * Creates a skew-symmetric matrix from a 3D vector.
   * @param {number[]} v - The vector to skew.
   * @returns {number[]} The skew-symmetric matrix as a 1D array.
   */
  skewVector(v) {
    return [
      0, v[2], -v[1],
      -v[2], 0, v[0],
      v[1], -v[0], 0
    ];
  }

  /**
   * Generates coordinate matrices from coordinate vectors for N dimensions.
   * @param {...number[]} args - The coordinate vectors.
   * @returns {Array} The coordinate grids for each dimension.
   */
  meshgrid(...args) {
    var obj = this;
    const ndim = args.length;
    const sizes = args.map(a => a.length);
    // The last coordinate vector varies along the first grid dimension.
    if(ndim > 1) sizes.unshift(sizes.pop());
    const grids = [];

    // Initialize the grids with N-dimensional arrays
    for(let k = 0; k < ndim; k++) {
      grids[k] = this.createArray(...sizes);
    }

    // Recursive function to fill in the grids
    function fillGrid(indices, dim) {
      if(dim === ndim) {
        for(let k = 0; k < ndim; k++) {
          obj.setValueAt(grids[k], indices, args[k][indices[(k + 1) % ndim]]);
        }
      } else {
        for(let i = 0; i < sizes[dim]; i++) {
          indices[dim] = i;
          fillGrid(indices, dim + 1);
        }
      }
    }

    fillGrid(new Array(ndim), 0);

    return grids;
  }

  /**
   * Determines if two arrays are equal by comparing each element.
   * @param {Array} A1 - The first array to compare.
   * @param {Array} A2 - The second array to compare.
   * @returns {boolean} True if the arrays are equal, otherwise false.
   */
  areEqual(A1, A2) {
    return this.isequal(A1, A2);
  }

  /**
   * Displays a matrix with a variable name.
   * @param {string} varname - The name of the variable.
   * @param {number[]} A - The matrix array.
   * @param {number} rows - The number of rows in the matrix.
   * @param {number} cols - The number of columns in the matrix.
   * @returns {string} The string representation of the matrix.
   */
  dispMatrix(varname, A, rows, cols) {
    var str = ' ' + varname + ' = [\n';
    for(var i = 0; i < rows; i++) {
      str += '  ';
      for(var j = 0; j < cols; j++) {
        str += this.jsl.inter.num2str(A[j * rows + i], 8) + ' ';
      }
      str += '\n';
    }
    str += ' ]';
    this.jsl.inter.env.disp(str);
    return str + "\n";
  }

  /**
   * Displays a row vector with a variable name.
   * @param {string} varname - The name of the variable.
   * @param {number[]} A - The row vector array.
   * @param {number} length - The length of the row vector.
   * @returns {string} The string representation of the row vector.
   */
  dispRowVector(varname, A, length) {
    var str = ' ' + varname + ' = [ ';
    for(var i = 0; i < length; i++) {
      str += this.jsl.inter.num2str(A[i], 8) + ' ';
    }
    str += ']';
    this.jsl.inter.env.disp(str);
    return str + "\n";
  }

  /**
   * Displays a column vector with a variable name.
   * @param {string} varname - The name of the variable.
   * @param {number[]} A - The column vector array.
   * @param {number} length - The length of the column vector.
   * @returns {string} The string representation of the column vector.
   */
  dispColumnVector(varname, A, length) {
    var str = ' ' + varname + ' = [\n';
    for(var j = 0; j < length; j++) {
      str += '  ' + this.jsl.inter.num2str(A[j], 8) + '\n';
    }
    str += ' ]';
    this.jsl.inter.env.disp(str);
    return str + "\n";
  }

  /**
   * Recognizes the scalar complex value shape accepted by array operations.
   * @param {*} value Candidate scalar.
   * @returns {boolean} Whether the value contains numeric real and imaginary parts.
   */
  _isComplex(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      typeof value.re === 'number' && typeof value.im === 'number';
  }

}

exports.PRDC_JSLAB_LIB_ARRAY = PRDC_JSLAB_LIB_ARRAY;
