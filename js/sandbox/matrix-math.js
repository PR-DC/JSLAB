/**
 * @file JSLAB library matrix math submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for JSLAB matrix math submodule.
 */
class PRDC_JSLAB_MATRIX_MATH {

  /**
   * Constructs a matrix math submodule object with access to JSLAB's math functions.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   */
  constructor(jsl) {
    this.jsl = jsl;
  }

  /**
   * Creates a new matrix.
   * @param {Array} A - The matrix data.
   * @param {number} rows - Number of rows.
   * @param {number} cols - Number of columns.
   * @returns {PRDC_JSLAB_MATRIX} A new matrix instance.
   */
  new(A, rows, cols) {
    return new PRDC_JSLAB_MATRIX(this.jsl, A, rows, cols);
  }

  /**
   * Creates a matrix filled with a specific value.
   * @param {number} v - The value to fill the matrix with.
   * @param {number} rows - Number of rows.
   * @param {number} [cols=rows] - Number of columns.
   * @returns {PRDC_JSLAB_MATRIX} The filled matrix.
   */
  fill(v, rows, cols) {
    cols ??= rows;
    return new PRDC_JSLAB_MATRIX(this.jsl,
      this.jsl.inter.array.createFilledArray(rows * cols, v), rows, cols);
  }

  /**
   * Creates a matrix filled with NaN values.
   * @param {number} rows - Number of rows.
   * @param {number} [cols=rows] - Number of columns.
   * @returns {PRDC_JSLAB_MATRIX} The NaN-filled matrix.
   */
  NaNs(rows, cols) {
    return this.fill(NaN, rows, cols);
  }

  /**
   * Creates a matrix filled with ones.
   * @param {number} rows - Number of rows.
   * @param {number} [cols=rows] - Number of columns.
   * @returns {PRDC_JSLAB_MATRIX} The ones-filled matrix.
   */
  ones(rows, cols) {
    return this.fill(1, rows, cols);
  }

  /**
   * Creates a matrix filled with zeros.
   * @param {number} rows - Number of rows.
   * @param {number} [cols=rows] - Number of columns.
   * @returns {PRDC_JSLAB_MATRIX} The zeros-filled matrix.
   */
  zeros(rows, cols) {
    return this.fill(0, rows, cols);
  }

  /**
   * Creates a diagonal matrix from an array.
   * @param {Array} A - The array to create the diagonal matrix from.
   * @returns {PRDC_JSLAB_MATRIX} The diagonal matrix.
   */
  diag(A) {
    return new PRDC_JSLAB_MATRIX(this.jsl,
      this.jsl.inter.array.diag(A, A.length), A.length, A.length);
  }

  /**
   * Creates an identity matrix of a given size.
   * @param {number} size - The size of the identity matrix.
   * @returns {PRDC_JSLAB_MATRIX} The identity matrix.
   */
  eye(size) {
    return new PRDC_JSLAB_MATRIX(this.jsl,
      this.jsl.inter.array.diag(this.jsl.inter.array.ones(size), size), size, size);
  }

  /**
   * Concatenates multiple matrices vertically (row-wise).
   * @param {...PRDC_JSLAB_MATRIX} args - Matrices to concatenate.
   * @returns {PRDC_JSLAB_MATRIX} The concatenated matrix.
   * @throws {RangeError} If the column counts differ.
   */
  concatRow(...args) {
    const cols = args[0].cols;
    if(args.some(matrix => matrix.cols !== cols)) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
    const rows = args.reduce((total, matrix) => total + matrix.rows, 0);
    const data = cols === 0 ? [] : this.jsl.inter.array.concatRow(cols, ...args.map(matrix => matrix.data));
    return this.new(data, rows, cols);
  }

  /**
   * Concatenates multiple matrices horizontally (column-wise).
   * @param {...PRDC_JSLAB_MATRIX} args - Matrices to concatenate.
   * @returns {PRDC_JSLAB_MATRIX} The concatenated matrix.
   * @throws {RangeError} If the row counts differ.
   */
  concatCol(...args) {
    const rows = args[0].rows;
    if(args.some(matrix => matrix.rows !== rows)) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
    const cols = args.reduce((total, matrix) => total + matrix.cols, 0);
    const data = this.jsl.inter.array.concatCol(rows, ...args.map(matrix => matrix.data));
    return this.new(data, rows, cols);
  }

  /**
   * Checks if the provided object is a matrix.
   * @param {Object} A - The object to check.
   * @returns {boolean} True if A is a matrix, else false.
   */
  isMatrix(A) {
    return A instanceof PRDC_JSLAB_MATRIX;
  }
}

exports.PRDC_JSLAB_MATRIX_MATH = PRDC_JSLAB_MATRIX_MATH;

/**
 * Class for JSLAB matrix.
 */
class PRDC_JSLAB_MATRIX {

  #jsl;
  #rows;
  #cols;

  /**
   * Constructs a JSLAB matrix.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   * @param {Array} A - The matrix data.
   * @param {number} rows - Number of rows.
   * @param {number} cols - Number of columns.
   */
  constructor(jsl, A, rows, cols) {
    this.#jsl = jsl;
    this._set(A, rows, cols);
  }

  /**
   * Sets the matrix data and dimensions.
   * @param {Array} A - The matrix data.
   * @param {number} rows - Number of rows.
   * @param {number} cols - Number of columns.
   * @returns {void}
   */
  _set(A, rows, cols) {
    this.rows = rows ?? A.length;
    this.cols = cols ?? (A.length ? A[0].length : 0);
    if(Array.isArray(A[0])) {
      this.data = this.#jsl.inter.array.transpose(A.flat(), this.rows, this.cols);
    } else {
      this.data = [...A];
    }
  }

  /**
   * Extracts a specific column from a matrix.
   * @param {number} index - The index of the column to extract.
   * @returns {Array} The extracted column as an array.
   */
  column(index) {
    if(!Number.isInteger(index) || index < 0 || index >= this.cols) {
      return Array(this.rows).fill(undefined);
    }
    const start = index * this.rows;
    return this.data.slice(start, start + this.rows);
  }

  /**
   * Extracts a specific row from a matrix.
   * @param {number} index - The index of the row to extract.
   * @returns {Array} The extracted row as an array.
   */
  row(index) {
    if(!Number.isInteger(index) || index < 0 || index >= this.rows) return;
    return Array.from({ length: this.cols }, (_, column) => this.data[column * this.rows + index]);
  }

  /**
   * Gets the length of the matrix along a specified dimension.
   * @param {number} dim - The dimension (0 for rows, 1 for columns).
   * @returns {number} The length along the specified dimension.
   */
  length(dim) {
    return this.size(dim);
  }

  /**
   * Gets the number of elements in the matrix.
   * @returns {number} The number of elements.
   */
  numel() {
    return this.rows * this.cols;
  }

  /**
   * Gets the size of the matrix along a specified dimension.
   * @param {number} dim - The dimension (0 for rows, 1 for columns).
   * @returns {number} The size along the specified dimension.
   */
  size(dim) {
    var s = [this.rows, this.cols];
    if(typeof dim == 'undefined') {
      return s;
    }
    return s[dim];
  }

  /**
   * Reshapes the matrix to the specified dimensions.
   * @param {number|symbol} rows - New number of rows or the workspace inference symbol.
   * @param {number|symbol} cols - New number of columns or the workspace inference symbol.
   * @returns {PRDC_JSLAB_MATRIX} The reshaped matrix.
   */
  reshape(rows, cols) {
    const { array, mat } = this.#jsl.inter;
    const [new_rows, new_cols] = array._resolveReshapeDimensions(this.data.length, rows, cols);
    return mat.new(this.data, new_rows, new_cols);
  }

  /**
   * Replicates the matrix a specified number of times.
   * @param {number} rowReps - Number of row repetitions.
   * @param {number} colReps - Number of column repetitions.
   * @returns {PRDC_JSLAB_MATRIX} The replicated matrix.
   */
  repmat(rowReps, colReps) {
    const row_reps = rowReps > 1 ? rowReps : 1;
    const col_reps = colReps > 1 ? colReps : 1;
    if(row_reps === 1 && col_reps === 1) return this;
    if(!Number.isSafeInteger(row_reps) || !Number.isSafeInteger(col_reps)) {
      throw new RangeError('Invalid array length');
    }

    const source_rows = this.rows;
    const source_cols = this.cols;
    const rows = source_rows * row_reps;
    const cols = source_cols * col_reps;
    const data = new Array(rows * cols);
    if(data.length) {
      for(let col = 0; col < cols; col++) {
        const source = (col % source_cols) * source_rows;
        const target = col * rows;
        for(let row = 0; row < rows; row++) {
          data[target + row] = this.data[source + row % source_rows];
        }
      }
    }
    return this.#jsl.inter.mat.new(data, rows, cols);
  }

  /**
   * Transposes the matrix.
   * @returns {PRDC_JSLAB_MATRIX} The transposed matrix.
   */
  transpose() {
    var out = new Array(this.rows * this.cols).fill(0);
    for(var i = 0; i < this.rows; i++) {
      for(var j = 0; j < this.cols; j++) {
        out[i * this.cols + j] = this.data[j * this.rows + i];
      }
    }
    return this.#jsl.inter.mat.new(out, this.cols, this.rows);
  }

  /**
   * Computes the inverse of the matrix.
   * @returns {PRDC_JSLAB_MATRIX} The inverse matrix.
   */
  inv() {
    return this.#jsl.inter.mat.new(this.#jsl.inter.env.math.inv(this._toMatrixArray()));
  }

  /**
   * Computes the determinant of the matrix.
   * @returns {number} The determinant.
   */
  det() {
    return this.#jsl.inter.env.math.det(this.toArray());
  }

  /**
   * Computes the trace of the matrix (sum of diagonal elements).
   * @returns {number} The trace of the matrix.
   */
  trace() {
    return this.#jsl.inter.env.math.trace(this.toArray());
  }

  /**
   * Computes the Frobenius norm of the matrix.
   * @param {number} [p]
   * @returns {number} The Frobenius norm.
   */
  norm(p = 2) {
    return this.#jsl.inter.env.math.norm(this.toArray(), p);
  }

  /**
   * Raises the matrix to a power.
   * @param {number} p - The exponent.
   * @returns {PRDC_JSLAB_MATRIX} The resulting matrix.
   */
  powm(p) {
    return this.#jsl.inter.mat.new(this.#jsl.inter.env.math.pow(this._toMatrixArray(), p));
  }

  /**
   * Computes the matrix exponential.
   * @returns {PRDC_JSLAB_MATRIX} The exponential matrix.
   */
  expm() {
    return this.#jsl.inter.mat.new(this.#jsl.inter.env.math.expm(this._toMatrixArray())._data);
  }

  /**
   * Adds two matrices.
   * @param {PRDC_JSLAB_MATRIX} A - The matrix to add.
   * @returns {PRDC_JSLAB_MATRIX} The resulting matrix.
   */
  add(A) {
    this._requireSameShape(A);
    return this.#jsl.inter.mat.new(this.#jsl.inter.array.plus(this.data, A.data),
      this.rows, this.cols);
  }

  /**
   * Adds two matrices (alias for add).
   * @param {PRDC_JSLAB_MATRIX} A - The matrix to add.
   * @returns {PRDC_JSLAB_MATRIX} The resulting matrix.
   */
  plus(A) {
    return this.add(A);
  }

  /**
   * Subtracts matrix A from the current matrix.
   * @param {PRDC_JSLAB_MATRIX} A - The matrix to subtract.
   * @returns {PRDC_JSLAB_MATRIX} The resulting matrix.
   */
  subtract(A) {
    this._requireSameShape(A);
    return this.#jsl.inter.mat.new(this.#jsl.inter.array.minus(this.data, A.data),
      this.rows, this.cols);
  }

  /**
   * Subtracts matrix A from the current matrix (alias for subtract).
   * @param {PRDC_JSLAB_MATRIX} A - The matrix to subtract.
   * @returns {PRDC_JSLAB_MATRIX} The resulting matrix.
   */
  minus(A) {
    return this.subtract(A);
  }

  /**
   * Multiplies two matrices.
   * @param {PRDC_JSLAB_MATRIX} A - The matrix to multiply with.
   * @returns {PRDC_JSLAB_MATRIX} The resulting matrix.
   */
  multiply(A) {
    if(this.cols !== A.rows) throw new RangeError(this.#jsl.inter.lang.string(178));
    return this.#jsl.inter.mat.new(this.#jsl.inter.array.multiply(this.data, A.data, this.rows, this.cols, A.cols), this.rows, A.cols);
  }

  /**
   * Solves a linear system.
   * @param {PRDC_JSLAB_MATRIX} B - The right-hand side matrix.
   * @returns {PRDC_JSLAB_MATRIX} The solution matrix.
   */
  linsolve(B) {
    return this.#jsl.inter.mat.new(this.#jsl.inter.array.linsolve(this.data, B.data, this.cols), this.rows, 1);
  }

  /**
   * Divides each element by another matrix or scalar.
   * @param {PRDC_JSLAB_MATRIX|number} A - The matrix or scalar to divide by.
   * @returns {PRDC_JSLAB_MATRIX} The resulting matrix.
   */
  divideEl(A) {
    if(this.#jsl.inter.mat.isMatrix(A)) {
      this._requireSameShape(A);
      return this.#jsl.inter.mat.new(this.#jsl.inter.array.divideEl(this.data, A.data),
        this.rows, this.cols);
    } else {
      return this.#jsl.inter.mat.new(this.#jsl.inter.array.scale(this.data, 1 / A),
        this.rows, this.cols);
    }
  }

  /**
   * Multiplies each element by another matrix or scalar.
   * @param {PRDC_JSLAB_MATRIX|number} A - The matrix or scalar to multiply by.
   * @returns {PRDC_JSLAB_MATRIX} The resulting matrix.
   */
  multiplyEl(A) {
    if(this.#jsl.inter.mat.isMatrix(A)) {
      this._requireSameShape(A);
      return this.#jsl.inter.mat.new(this.#jsl.inter.array.multiplyEl(this.data, A.data),
        this.rows, this.cols);
    } else {
      return this.#jsl.inter.mat.new(this.#jsl.inter.array.scale(this.data, A),
        this.rows, this.cols);
    }
  }

  /**
   * Validates the dimensions of another operand before element-wise arithmetic.
   * @param {PRDC_JSLAB_MATRIX} A The other matrix.
   * @returns {void}
   */
  _requireSameShape(A) {
    if(this.rows !== A.rows || this.cols !== A.cols) {
      throw new RangeError(this.#jsl.inter.lang.string(178));
    }
  }

  /**
   * Raises each element to a power.
   * @param {number} p - The exponent.
   * @returns {PRDC_JSLAB_MATRIX} The resulting matrix.
   */
  powEl(p) {
    return this.#jsl.inter.mat.new(this.#jsl.inter.array.powEl(this.data, p),
      this.rows, this.cols);
  }

  /**
   * Applies a function to each element of the matrix.
   * @param {function} func - The function to apply.
   * @returns {PRDC_JSLAB_MATRIX} The resulting matrix.
   */
  elementWise(func) {
    return this.#jsl.inter.mat.new(this.#jsl.inter.array.elementWise((a) => func(a), this.data),
      this.rows, this.cols);
  }

  /**
   * Computes the reciprocal of each element in the matrix.
   * @returns {PRDC_JSLAB_MATRIX} The matrix with reciprocals.
   */
  reciprocal() {
    return this.#jsl.inter.mat.new(this.#jsl.inter.array.reciprocal(this.data, this.rows * this.cols),
      this.rows, this.cols);
  }

  /**
   * Computes the sum of all elements in the matrix.
   * @returns {number} The sum of all elements.
   */
  sum() {
    return this.#jsl.inter.env.math.sum(this.toArray());
  }

  /**
   * Sorts the elements of the matrix.
   * @param {string} [order='asc'] - The order of sorting ('asc' or 'desc').
   * @returns {PRDC_JSLAB_MATRIX} The sorted matrix.
   */
  sort() {
    return this.#jsl.inter.env.math.sort(this.data);
  }

  /**
   * Finds the minimum element in the matrix.
   * @returns {number} The minimum value.
   */
  min() {
    return this.#jsl.inter.env.math.min(this.toArray());
  }

  /**
   * Finds the maximum element in the matrix.
   * @returns {number} The maximum value.
   */
  max() {
    return this.#jsl.inter.env.math.max(this.toArray());
  }

  /**
   * Creates a clone of the current matrix.
   * @returns {PRDC_JSLAB_MATRIX} A cloned matrix instance.
   */
  clone() {
    return this.#jsl.inter.mat.new(this.data, this.rows, this.cols);
  }

  /**
   * Retrieves elements based on row and column indices.
   * @param {...(number|_)} args - Row and column indices.
   * @param {*} rows_in
   * @param {*} cols_in
   * @returns {Array} The selected elements.
   */
  index(rows_in, cols_in) {
    var rows;
    var cols;
    if(rows_in === this.#jsl.context._) {
      rows = this.#jsl.inter.array.range(0, this.rows - 1);
    } else {
      rows = rows_in;
    }
    if(cols_in === this.#jsl.context._) {
      cols = this.#jsl.inter.array.range(0, this.cols - 1);
    } else {
      cols = cols_in;
    }
    if(!Array.isArray(rows)) {
      rows = [rows];
    }
    if(!Array.isArray(cols)) {
      cols = [cols];
    }
    var A = this.#jsl.inter.array.zeros(rows.length * cols.length);

    var k = 0;
    for(var j = 0; j < cols.length; j++) {
      for(var i = 0; i < rows.length; i++) {
        A[k++] = rows[i] + cols[j] * this.rows;
      }
    }

    return A;
  }

  /**
   * Sets a subset of the matrix elements.
   * @param {...*} args - Indices and values to set.
   * @returns {void}
   */
  setSub(...args) {
    var all_index = this.#jsl.context._;
    var A = args.map(function(a) {
      if(!Array.isArray(a) && a !== all_index) {
        a = [a];
      }
      return a;
    });

    var indices;
    var B;
    if(A.length == 3) {
      indices = this.index(A[0], A[1]);
      B = A[2];
    } else {
      indices = A[0];
      if(indices == all_index) {
        indices = this.#jsl.inter.array.range(0, this.rows * this.cols - 1);
      }
      B = A[1];
    }

    var j = 0;
    for(var i = 0; i < indices.length; i++) {
      if(this.#jsl.inter.mat.isMatrix(B[0])) {
        this.data[indices[i]] = B[0].data[j++];
      } else if(Array.isArray(B) && B.length == indices.length) {
        this.data[indices[i]] = B[j++];
      } else {
        this.data[indices[i]] = B[0];
      }
    }
  }

  /**
   * Gets a subset of the matrix elements.
   * @param {...*} args - Indices to retrieve.
   * @returns {PRDC_JSLAB_MATRIX} The subset matrix.
   */
  getSub(...args) {
    var all_index = this.#jsl.context._;
    var indices;
    var rows;
    var cols;
    var A = args.map(function(a) {
      if(!Array.isArray(a) && a !== all_index) {
        a = [a];
      }
      return a;
    });

    if(A.length == 1) {
      indices = A[0];
      if(indices === all_index) {
        return this.#jsl.inter.mat.new(this.data, this.numel(), 1);
      }
      rows = indices.length;
      cols = 1;
    } else {
      if(A[0] === all_index) {
        rows = this.rows;
      } else {
        rows = A[0].length;
      }
      if(A[1] === all_index) {
        cols = this.cols;
      } else {
        cols = A[1].length;
      }
      indices = this.index(A[0], A[1]);
    }

    var B = this.#jsl.inter.array.createFilledArray(indices.length, 0);
    var j = 0;
    for(var i = 0; i < indices.length; i++) {
      B[j++] = this.data[indices[i]];
    }
    return this.#jsl.inter.mat.new(B, rows, cols);
  }

  /**
   * Converts the matrix to a two-dimensional array.
   * @returns {Array} The matrix data as a two-dimensional array.
   */
  toArray() {
    return this.#jsl.inter.array.reshape(this.data, this.rows, this.cols);
  }

  /**
   * Returns matrix rows for operations that require two-dimensional input.
   * @returns {Array<Array<*>>} Matrix rows, including singleton dimensions.
   */
  _toMatrixArray() {
    const values = this.toArray();
    if(this.rows === 1) return [values];
    if(this.cols === 1) return values.map(value => [value]);
    return values;
  }

  /**
   * Converts the matrix to a one-dimensional array.
   * @returns {Array} The matrix data as a one-dimensional array.
   */
  toFlatArray() {
    return this.data;
  }

  /**
   * Returns a string representation of the matrix.
   * @returns {string} The string representation of the matrix.
   */
  toString() {
    var str = 'Matrix([ \n';
    for(var i = 0; i < this.rows; i++) {
      str += '  [';
      for(var j = 0; j < this.cols; j++) {
        str += this.data[j * this.rows + i] + ', ';
      }
      str = str.slice(0, -2);
      str += '],\n';
    }
    str = str.slice(0, -2);
    str += '\n])';
    return str;
  }

  /**
   * Returns a JSON representation of the matrix.
   * @returns {Array} The matrix data as a two-dimensional array.
   */
  toJSON() {
    return this.toArray();
  }

  /**
   * Returns a safe JSON representation of the matrix.
   * @returns {Array} The matrix data as a two-dimensional array.
   */
  toSafeJSON() {
    return this.toJSON();
  }

  /**
   * Returns a pretty string representation of the matrix.
   * @returns {string} The pretty string representation of the matrix.
   */
  toPrettyString() {
    return this.toString();
  }
}
