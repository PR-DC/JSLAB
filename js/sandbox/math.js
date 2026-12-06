/**
 * @file JSLAB library math submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for JSLAB math submodule.
 */
class PRDC_JSLAB_LIB_MATH {

  /**
   * Constructs the math submodule, initializing mathematical constants and functions.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;

    // Additional math constants
    if(this.jsl.inter.env.math) {

      /**
       * Pi number.
       * @type {number}
       */
      this.Pi = this.jsl.inter.env.math.pi;

      /**
       * Coefficient for converting degrees to radians.
       * @type {number}
       */
      this.d2r = this.jsl.inter.env.math.pi / 180;

      /**
       * Coefficient for converting radians to degrees.
       * @type {number}
       */
      this.r2d = 1 / this.d2r;
    }

    /**
     * Floating-point relative accuracy
     * @type {number}
     */
    this.eps = 1E-7;

    /**
     * Floating-point relative accuracy
     * @type {number}
     */
    this.EPS = this.eps;
  }

  /**
   * Seeds the random number generator with the provided arguments.
   * @param {...any} args - Arguments used to seed the random generator.
   * @returns {any} The result from the seeded random generator.
   */
  seedRandom(...args) {
    return this.jsl.inter.env.seedRandom(...args);
  }

  /**
   * Approximates real or complex entries of a scalar or array by rational fractions.
   * @param {number|Object|Array|TypedArray} X Input values.
   * @param {number} [tol] Absolute tolerance, defaulting to 1e-6 times the input 1-norm.
   * @returns {Array} Numerators and real denominators in the input shape.
   */
  rat(X, tol) {
    const values = [];
    this._mapRationalValues(X, value => { values.push(value); }, true);
    if(tol === undefined) tol = this._rationalNorm(values, 1e-6);
    const parts = this._rationalParts(values, tol);
    const fractions = parts.map(([real, imaginary], index) => {
      if(!imaginary) return real;
      const value = values[index];
      const [nr, dr] = real;
      const [ni, di] = imaginary;
      const complex = this.jsl.inter.env.math.complex;
      if(!Number.isFinite(value.re) || !Number.isFinite(value.im)) return [complex(value.re, value.im), 1];
      let a = BigInt(dr), b = BigInt(di);
      while(b) [a, b] = [b, a % b];
      const denominator = Number(BigInt(dr) / a * BigInt(di));
      const re = Number(BigInt(nr) * (BigInt(di) / a));
      const im = Number(BigInt(ni) * (BigInt(dr) / a));
      if(!Number.isFinite(denominator) ||
          Math.hypot(re / denominator - value.re, im / denominator - value.im) > tol) {
        throw new RangeError(/* lang-fixed */ '@rat: Complex fraction exceeds numeric range or precision');
      }
      return [complex(re, im), denominator];
    });
    let index = 0;
    const numerator = this._mapRationalValues(X, () => fractions[index++][0], true);
    index = 0;
    const denominator = this._mapRationalValues(X, () => fractions[index++][1], true);
    return [numerator, denominator];
  }

  /**
   * Approximates real and imaginary components with the shared continued-fraction kernel.
   * @param {Array} values Flattened numeric input.
   * @param {number} tol Absolute tolerance for each value.
   * @returns {Array} Real fractions and optional imaginary fractions for each value.
   */
  _rationalParts(values, tol) {
    if(typeof tol !== 'number' || !Number.isFinite(tol) || tol < 0) {
      throw new RangeError(/* lang-fixed */ '@rat: Tolerance must be finite and nonnegative');
    }
    const { native_module } = this.jsl.inter.env;
    const components = values.flatMap(value => typeof value === 'number' ? [value] : [value.re, value.im]);
    const fractions = native_module.rational(components, tol);
    let offset = 0;
    return values.map(value => {
      const real = fractions.slice(offset, offset + 2);
      offset += 2;
      if(typeof value === 'number') return [real];
      const imaginary = fractions.slice(offset, offset + 2);
      offset += 2;
      const error = Math.hypot(real[0] / real[1] - value.re, imaginary[0] / imaginary[1] - value.im);
      if(error <= tol || !Number.isFinite(value.re) || !Number.isFinite(value.im)) return [real, imaginary];
      const precise = native_module.rational([value.re, value.im], tol * Math.SQRT1_2);
      return [precise.slice(0, 2), precise.slice(2)];
    });
  }

  /**
   * Maps the numeric leaves of a scalar or nested array.
   * @param {*} input Scalar, array, or typed array.
   * @param {Function} operation Operation applied to each value.
   * @param {boolean} [allow_complex=false] Allow complex scalars.
   * @returns {*} Mapped structure.
   */
  _mapRationalValues(input, operation, allow_complex = false) {
    if(Array.isArray(input) || ArrayBuffer.isView(input) && typeof input.length === 'number') {
      return Array.from(input, value => this._mapRationalValues(value, operation, allow_complex));
    }
    if(typeof input !== 'number' && !(allow_complex && this.jsl.inter.array?._isComplex(input))) {
      throw new TypeError(/* lang-fixed */ '@rat: Expected numeric values');
    }
    return operation(input);
  }

  /**
   * Computes a scaled 1-norm without overflowing before applying the scale.
   * @param {Array} values Flattened numeric values.
   * @param {number} scale Norm multiplier.
   * @returns {number} Scaled norm of the finite values.
   */
  _rationalNorm(values, scale) {
    return values.reduce((sum, value) => {
      if(typeof value === 'number') return Number.isFinite(value) ? sum + Math.abs(value) * scale : sum;
      if(!Number.isFinite(value.re) || !Number.isFinite(value.im)) return sum;
      return sum + Math.hypot(value.re * scale, value.im * scale);
    }, 0);
  }

  /**
   * Computes the geometric mean along a dimension.
   * @param {Array|TypedArray|number} X Data.
   * @param {number|Array|TypedArray|string} [dim] One-based dimensions, all, or missing-value policy.
   * @param {string} [missing='includenan'] Missing-value policy.
   * @returns {number|Array} Geometric means.
   */
  geomean(X, dim, missing = 'includenan') {
    if(dim === 'omitnan' || dim === 'includenan') [dim, missing] = [undefined, dim];
    return this._reduceStatistic(X, dim, 0, 1, missing)[0];
  }

  /**
   * Computes the harmonic mean along a dimension.
   * @param {Array|TypedArray|number} X Data.
   * @param {number|Array|TypedArray|string} [dim] One-based dimensions, all, or missing-value policy.
   * @param {string} [missing='includenan'] Missing-value policy.
   * @returns {number|Array} Harmonic means.
   */
  harmmean(X, dim, missing = 'includenan') {
    if(dim === 'omitnan' || dim === 'includenan') [dim, missing] = [undefined, dim];
    return this._reduceStatistic(X, dim, 1, 1, missing)[0];
  }

  /**
   * Computes the difference between the third and first quartiles.
   * @param {Array|TypedArray|number} X Data.
   * @param {number|Array|TypedArray|string} [dim] One-based dimensions or all.
   * @param {Object} [options] Set ReturnQuartiles to return the first and third quartiles.
   * @returns {number|Array} Interquartile ranges, or a tuple of ranges and quartiles.
   */
  iqr(X, dim, options = {}) {
    if(dim && typeof dim === 'object' && !this.jsl.inter.array._isNDSequence(dim)) [dim, options] = [undefined, dim];
    const result = this._reduceStatistic(X, dim, 2, 1, 'omitnan', options.ReturnQuartiles);
    return options.ReturnQuartiles ? result : result[0];
  }

  /**
   * Returns sample quantiles, omitting NaN values.
   * @param {*} X Numeric data.
   * @param {number|number[]} p Probabilities between zero and one.
   * @param {...*} args Optional one-based dimension, dimensions vector or all, followed by Method.
   * @returns {*} Quantiles with the probability dimension in place of the reduced dimension.
   */
  quantile(X, p, ...args) {
    return this._quantiles(X, p, args, 1);
  }

  /**
   * Returns sample percentiles, omitting NaN values.
   * @param {*} X Numeric data.
   * @param {number|number[]} p Percentages between zero and one hundred.
   * @param {...*} args Optional one-based dimension, dimensions vector or all, followed by Method.
   * @returns {*} Percentiles.
   */
  prctile(X, p, ...args) {
    return this._quantiles(X, p, args, 100);
  }

  /**
   * Selects numerical slices and delegates quantile interpolation to the shared kernel.
   * @param {number|Array} X Input values.
   * @param {number|number[]} p Quantile probabilities.
   * @param {Array} args Dimension and missing-data options.
   * @param {number} divisor Interpolation mode passed to the shared kernel.
   * @returns {number|Array} Quantiles in slice order.
   */
  _quantiles(X, p, args, divisor) {
    const { array, env, lang } = this.jsl.inter;
    const dim = args.length && (args[0] === undefined || args[0] === 'all' || typeof args[0] === 'number' ||
      array._isNDSequence(args[0])) ? args.shift() : undefined;
    const { Method } = this._statOptions(args, { Method: 'midpoint' });
    const sequence = array._isNDSequence(p);
    const probabilities = sequence ? Array.from(p) : [p];
    const method = ['midpoint', 'inclusive', 'exclusive'].indexOf(Method === 'exact' ? 'midpoint' : Method);
    const shape = array._shapeND(X);
    const dimensions = dim === 'all' ? shape.map((_, axis) => axis + 1) :
      array._isNDSequence(dim) ? Array.from(dim) : [dim ?? Math.max(0, shape.findIndex(size => size !== 1)) + 1];
    if(method < 0 || probabilities.some(value => typeof value !== 'number' || !(value >= 0 && value <= divisor)) ||
        (!dimensions.length && dim !== 'all') || new Set(dimensions).size !== dimensions.length ||
        dimensions.some(value => !Number.isSafeInteger(value) || value < 1)) throw new RangeError(lang.string(178));
    const probabilities_normalized = probabilities.map(value => value / divisor);
    const selected = new Set(dimensions.map(value => value - 1));
    const select_shape = shape.map((size, axis) => selected.has(axis) ? size : 1);
    const base_shape = shape.map((size, axis) => selected.has(axis) ? 1 : size);
    const count = array._countND(select_shape);
    const slices = array._buildND(base_shape, index => {
      const values = Array.from({ length: count }, (_, offset) => {
        const coordinate = index.slice();
        select_shape.forEach((size, axis) => {
          if(selected.has(axis)) coordinate[axis] = offset % size;
          offset = Math.floor(offset / size);
        });
        const value = array._readND(X, coordinate, shape.length);
        if(typeof value !== 'number') throw new TypeError(lang.string(178));
        return value;
      });
      return env.native_module.quantiles(values, probabilities_normalized, method);
    });
    if(dim === 'all' || shape.length === 0 || (shape.length === 1 && selected.has(0))) {
      const values = array._readND(slices, base_shape.map(() => 0), shape.length);
      return sequence ? values : values[0];
    }
    const axis = Math.min(...selected);
    const output = base_shape.slice();
    if(probabilities.length !== 1 && sequence && axis >= output.length) {
      if(axis > 1023) throw new RangeError(lang.string(178));
      while(output.length <= axis) output.push(1);
    }
    if(axis < output.length) output[axis] = probabilities.length;
    return array._buildND(output, index => {
      const coordinate = index.slice(0, shape.length);
      if(axis < coordinate.length) coordinate[axis] = 0;
      return array._readND(slices, coordinate, shape.length)[index[axis] ?? 0];
    });
  }

  /**
   * Samples a population vector or the integers from one to a population size.
   * @param {number|Array} population Population size or vector.
   * @param {number} k Number of samples.
   * @param {boolean} [replacement=false] Allow repeated indices.
   * @param {number[]} [weights] Optional sampling weights with replacement.
   * @returns {Array} Samples.
   */
  randsample(population, k, replacement = false, weights) {
    const { array, lang } = this.jsl.inter;
    const shape = array._shapeND(population);
    if((shape.length && !this._sampleVectorShape(shape)) || (weights !== undefined && !replacement)) {
      throw new RangeError(lang.string(178));
    }
    const vector = shape.length === 2 ? (shape[0] === 1 ? population[0] : population.map(row => row[0])) : population;
    return this._sampleIndices(shape.length ? vector.length : population, k, replacement, weights)
      .map(index => shape.length ? vector[index] : index + 1);
  }

  /**
   * Samples array slices along an axis.
   * @param {*} X Input data.
   * @param {number} k Number of slices.
   * @param {...*} args Optional one-based axis followed by Replace, Weights and ReturnIndices.
   * @returns {*} Samples, or samples and one-based indices with ReturnIndices.
   */
  datasample(X, k, ...args) {
    const { array, lang } = this.jsl.inter;
    const dim = args.length && (args[0] === undefined || typeof args[0] === 'number') ? args.shift() : undefined;
    const { Replace, Weights, ReturnIndices } = this._statOptions(args,
      { Replace: true, Weights: undefined, ReturnIndices: false });
    const shape = array._shapeND(X);
    const axis = (dim ?? Math.max(0, shape.findIndex(size => size !== 1)) + 1) - 1;
    if(!Number.isSafeInteger(axis) || axis < 0 || axis > 1023 ||
        typeof ReturnIndices !== 'boolean') throw new RangeError(lang.string(178));
    const indices = this._sampleIndices(shape[axis] ?? 1, k, Replace, Weights);
    const result = shape.slice();
    while(result.length <= axis) result.push(1);
    result[axis] = k;
    const samples = array._buildND(result, index => {
      const source = index.slice();
      source[axis] = indices[index[axis]];
      return array._readND(X, source, shape.length);
    });
    return ReturnIndices ? [samples, indices.map(index => index + 1)] : samples;
  }

  /**
   * Checks whether an input shape describes a vector.
   * @param {number[]} shape Input array dimensions.
   * @returns {boolean} Whether the shape is a vector.
   */
  _sampleVectorShape(shape) {
    return shape.length === 1 || (shape.length === 2 && shape.includes(1));
  }

  /**
   * Selects indices using the workspace's random stream.
   * @param {number} size Number of source observations.
   * @param {number} k Number of requested indices.
   * @param {boolean} replace Whether an observation can be selected repeatedly.
   * @param {number[]|undefined} weights Sampling weights in input order.
   * @returns {number[]} Selected zero-based indices.
   */
  _sampleIndices(size, k, replace, weights) {
    const { array, lang } = this.jsl.inter;
    if(!Number.isSafeInteger(size) || size < 0 || !Number.isSafeInteger(k) || k < 0 || k > 0xffffffff ||
        typeof replace !== 'boolean' || (!replace && k > size) || (k && !size)) throw new RangeError(lang.string(178));
    if(weights !== undefined) {
      if(!array._isNDSequence(weights)) throw new RangeError(lang.string(178));
      const values = this._statVector(weights);
      if(values.length !== size) throw new RangeError(lang.string(178));
      const positive = values.filter(value => value > 0).length;
      if(values.some(value => !Number.isFinite(value) || value < 0) || !positive || (!replace && k > positive)) {
        throw new RangeError(lang.string(178));
      }
      return Array.from({ length: k }, () => {
        const scale = values.reduce((max, value) => Math.max(max, value), 0);
        const total = values.reduce((sum, value) => sum + value / scale, 0);
        let threshold = Math.random() * total, chosen = 0;
        for(let index = 0; index < values.length; index++) {
          if(!values[index]) continue;
          chosen = index;
          threshold -= values[index] / scale;
          if(threshold < 0) break;
        }
        if(!replace) values[chosen] = 0;
        return chosen;
      });
    }
    if(replace) return Array.from({ length: k }, () => Math.floor(Math.random() * size));
    const swaps = new Map();
    return Array.from({ length: k }, (_, index) => {
      const pick = index + Math.floor(Math.random() * (size - index));
      const selected = swaps.get(pick) ?? pick;
      swaps.set(pick, swaps.get(index) ?? index);
      swaps.delete(index);
      return selected;
    });
  }

  /**
   * Centers and scales each sample slice.
   * @param {Array|TypedArray|number} X Data.
   * @param {number} [flag=0] Zero for sample scaling, one for population scaling.
   * @param {number|Array|TypedArray|string} [dim] One-based dimensions or all.
   * @param {Object} [options] Set ReturnStats to get scores, means, and standard deviations.
   * @returns {number|Array} Standardized values or a tuple of values and fitted statistics.
   */
  zscore(X, flag = 0, dim, options = {}) {
    if(dim && typeof dim === 'object' && !this.jsl.inter.array._isNDSequence(dim)) [dim, options] = [undefined, dim];
    const [means, deviations, scores] = this._reduceStatistic(X, dim, 3, flag, 'includenan');
    return options.ReturnStats ? [scores, means, deviations] : scores;
  }

  /**
   * Computes sample skewness, ignoring missing values.
   * @param {Array|TypedArray|number} X Data.
   * @param {number|boolean} [flag=1] Use zero or false for bias correction.
   * @param {number|Array|TypedArray|string} [dim] One-based dimensions or all.
   * @returns {number|Array} Skewness values.
   */
  skewness(X, flag = 1, dim) {
    return this._reduceStatistic(X, dim, 4, typeof flag === 'boolean' ? Number(flag) : flag, 'omitnan')[0];
  }

  /**
   * Computes Pearson kurtosis, ignoring missing values.
   * @param {Array|TypedArray|number} X Data.
   * @param {number|boolean} [flag=1] Use zero or false for bias correction.
   * @param {number|Array|TypedArray|string} [dim] One-based dimensions or all.
   * @returns {number|Array} Kurtosis values.
   */
  kurtosis(X, flag = 1, dim) {
    return this._reduceStatistic(X, dim, 5, typeof flag === 'boolean' ? Number(flag) : flag, 'omitnan')[0];
  }

  /**
   * Computes variance or a covariance matrix for columns of observations.
   * @param {Array|TypedArray|number|Object} X Real or complex data.
   * @param {Array|TypedArray|number|Object|string} [second=0] Second variable or normalization flag.
   * @param {number|string} [third] Normalization flag or missing-row policy.
   * @param {string} [missing='includenan'] Missing-row policy for two input variables.
   * @returns {number|Array} Covariance values.
   */
  cov(X, second = 0, third, missing = 'includenan') {
    const { array } = this.jsl.inter;
    const paired = array._isNDSequence(second) || array._isComplex(second);
    const flag = paired ? (typeof third === 'number' ? third : 0) : (typeof second === 'string' ? 0 : second);
    const policy = typeof second === 'string' ? second : (typeof third === 'string' ? third : missing);
    return this._columnAssociation(X, paired ? second : undefined, flag, policy, false);
  }

  /**
   * Computes Pearson correlation coefficients for columns of real or complex observations.
   * @param {Array|TypedArray|number|Object} X Data.
   * @param {...*} args Optional second variable followed by an options object or name-value pairs.
   * Options include Rows (all, complete, or pairwise), Alpha (default 0.05), and ReturnStats.
   * @returns {number|Array} Pearson coefficients, or [R, P, RL, RU] with ReturnStats. Off-diagonal
   * inference requires real coefficients and gives two-sided p-values with at least three observations
   * and Fisher bounds with at least four.
   */
  corrcoef(X, ...args) {
    const { array, lang } = this.jsl.inter;
    const second = args[0];
    const Y = array._isNDSequence(second) || array._isComplex(second) || typeof second === 'number' ?
      args.shift() : undefined;
    let entries;
    if(args.length <= 1 && typeof args[0] === 'object') {
      entries = args[0] ? Object.entries(args[0]) : [];
    } else if(args.length <= 1) {
      entries = [['Rows', args[0]]];
    } else {
      if(args.length % 2) throw new RangeError(lang.string(178));
      entries = Array.from({ length: args.length / 2 }, (_, index) => args.slice(2 * index, 2 * index + 2));
    }
    const options = { rows: 'all', alpha: 0.05, returnstats: false };
    for(const [name, value] of entries) {
      const key = typeof name === 'string' ? name.toLowerCase() : '';
      if(!Object.hasOwn(options, key)) throw new RangeError(lang.string(178));
      if(value != null) options[key] = value;
    }
    const { rows, alpha, returnstats } = options;
    if(typeof alpha !== 'number' || !(alpha > 0 && alpha < 1) || typeof returnstats !== 'boolean') {
      throw new RangeError(lang.string(178));
    }
    return this._columnAssociation(X, Y, 0, rows, true, returnstats ? alpha : 0);
  }

  /**
   * Computes Pearson or Spearman correlations between observation columns.
   * @param {Array} X First set of observations.
   * @param {...*} args Optional second matrix and Type, Rows, Tail or ReturnStats options.
   * @returns {Array} Correlation matrix, or a tuple with the p-value matrix. Spearman p-values use a t approximation.
   */
  corr(X, ...args) {
    const { array, env, lang } = this.jsl.inter;
    const Y = array._isNDSequence(args[0]) ? args.shift() : undefined;
    const { Type, Rows, Tail, ReturnStats } = this._statOptions(args,
      { Type: 'Pearson', Rows: 'all', Tail: 'both', ReturnStats: false });
    const type = String(Type).toLowerCase();
    const row_policy = String(Rows).toLowerCase();
    const tail = ['left', 'both', 'right'].indexOf(String(Tail).toLowerCase()) - 1;
    if(!['pearson', 'spearman'].includes(type) || !['all', 'complete', 'pairwise'].includes(row_policy) ||
        tail < -1 || typeof ReturnStats !== 'boolean') throw new RangeError(lang.string(178));
    const left = this._observationMatrix(X), right = Y === undefined ? left : this._observationMatrix(Y);
    if(left.rows !== right.rows) throw new RangeError(lang.string(178));
    const column = (data, index) => Array.from({ length: data.rows }, (_, row) => data.values[row * data.columns + index]);
    const a = Array.from({ length: left.columns }, (_, index) => column(left, index));
    const b = Y === undefined ? a : Array.from({ length: right.columns }, (_, index) => column(right, index));
    const complete = row_policy === 'complete' ? Array.from({ length: left.rows }, (_, i) =>
      a.every(col => !Number.isNaN(col[i])) && b.every(col => !Number.isNaN(col[i]))) : undefined;
    const probability = [];
    const result = a.map((first, row) => {
      probability[row] = [];
      return b.map((second, col) => {
        const x = [], y = [];
        for(let index = 0; index < left.rows; index++) {
          if(complete && !complete[index]) continue;
          if(row_policy === 'pairwise' && (Number.isNaN(first[index]) || Number.isNaN(second[index]))) continue;
          x.push(first[index]);
          y.push(second[index]);
        }
        const [value, two_sided] = env.native_module.rankCorrelation(x, y, type === 'spearman', ReturnStats);
        if(ReturnStats) probability[row][col] = tail === 0 ? two_sided :
          value * tail >= 0 ? two_sided / 2 : 1 - two_sided / 2;
        return value;
      });
    });
    return ReturnStats ? [result, probability] : result;
  }

  /**
   * Tests a sample mean or the mean difference between paired samples.
   * @param {number|Array} X Sample values.
   * @param {...*} args Null mean, paired sample, or named test options.
   * @returns {boolean|Array} Hypothesis decision, or decision with statistics when requested.
   */
  ttest(X, ...args) {
    const { array } = this.jsl.inter;
    const second = typeof args[0] === 'number' || array._isNDSequence(args[0]) ? args.shift() : 0;
    return this._tTests(X, second, 0, args);
  }

  /**
   * Tests equality of independent sample means under pooled or unequal variances.
   * @param {Array} X First independent sample.
   * @param {Array} Y Second independent sample.
   * @param {...*} args Named test options such as variance assumption and significance level.
   * @returns {boolean|Array} Hypothesis decision, or decision with statistics when requested.
   */
  ttest2(X, Y, ...args) {
    return this._tTests(X, Y, 1, args);
  }

  /**
   * Applies a t test to each slice along the selected dimension.
   * @param {Array} X First sample.
   * @param {number|Array} Y Second sample or reference mean.
   * @param {number} mode Kernel mode for paired or independent samples.
   * @param {Array} args Dimension and other test options.
   * @returns {boolean|Array} Decisions or decisions with statistics for each slice.
   */
  _tTests(X, Y, mode, args) {
    const { array, env, lang } = this.jsl.inter;
    const defaults = { Alpha: 0.05, Tail: 'both', Dim: undefined, ReturnStats: false };
    if(mode) defaults.Vartype = 'equal';
    const { Alpha, Tail, Dim, Vartype, ReturnStats } = this._statOptions(args, defaults);
    const tail = ['left', 'both', 'right'].indexOf(String(Tail).toLowerCase()) - 1;
    const kind = mode && Vartype === 'unequal' ? 2 : mode;
    const x_shape = array._shapeND(X);
    const y_shape = array._shapeND(Y);
    const axis = (Dim ?? Math.max(0, x_shape.findIndex(size => size !== 1)) + 1) - 1;
    const paired = !mode && y_shape.length > 0;
    if(!(Alpha > 0 && Alpha < 1) || tail < -1 || typeof ReturnStats !== 'boolean' ||
        !Number.isSafeInteger(axis) || axis < 0 || (mode && !['equal', 'unequal'].includes(Vartype)) ||
        (!mode && !paired && !Number.isFinite(Y))) throw new RangeError(lang.string(178));
    const rank = Math.max(x_shape.length, y_shape.length);
    for(let dim = 0; (mode || paired) && dim < rank; dim++) {
      if((dim !== axis || paired) && (x_shape[dim] ?? 1) !== (y_shape[dim] ?? 1)) {
        throw new RangeError(lang.string(178));
      }
    }
    const shape = x_shape.map((size, dim) => dim === axis ? 1 : size);
    const scalar = shape.length <= 1 && (shape[0] ?? 1) === 1;
    const getSlice = (data, dimensions, coordinate) => Array.from({ length: dimensions[axis] ?? 1 }, (_, j) => {
      const position = coordinate.slice(0, dimensions.length);
      position[axis] = j;
      const value = array._readND(data, position, dimensions.length);
      if(typeof value !== 'number' || Math.abs(value) === Infinity) throw new TypeError(lang.string(178));
      return value;
    });
    const evaluate = coordinate => {
      let x = getSlice(X, x_shape, coordinate);
      const y = mode || paired ? getSlice(Y, y_shape, coordinate) : [];
      if(paired) x = x.map((value, index) => value - y[index]);
      const [tstat, p, lo, hi, df, first, second] = env.native_module.tTest(x, mode ? y : [],
        mode || paired ? 0 : Y, kind, tail, Alpha);
      const h = Number.isNaN(p) ? NaN : p <= Alpha;
      return { h, p, lo, hi, tstat, df, sd: kind === 2 ? [first, second] : first };
    };
    const reduced = scalar ? evaluate(shape.map(() => 0)) : array._buildND(shape, evaluate);
    const take = key => scalar ? reduced[key] : array._buildND(shape,
      index => array._readND(reduced, index, shape.length)[key]);
    return ReturnStats ? [take('h'), take('p'), [take('lo'), take('hi')],
      { tstat: take('tstat'), df: take('df'), sd: take('sd') }] : take('h');
  }

  /**
   * Evaluates the normal cumulative distribution function.
   * @param {number|Array} X Evaluation points.
   * @param {number|Array} [mu] Mean of the distribution.
   * @param {number|Array} [sigma] Standard deviation.
   * @param {string} [tail] Select upper-tail probabilities when set to upper.
   * @returns {number|Array} Cumulative probabilities.
   */
  normcdf(X, mu = 0, sigma = 1, tail) {
    if(mu === 'upper') [mu, tail] = [0, mu];
    else if(sigma === 'upper') [sigma, tail] = [1, sigma];
    return this._distribution(0, X, mu, sigma, tail);
  }

  /**
   * Evaluates the inverse normal cumulative distribution function.
   * @param {number|Array} P Cumulative probabilities.
   * @param {number|Array} [mu] Mean of the distribution.
   * @param {number|Array} [sigma] Standard deviation.
   * @returns {number|Array} Quantiles at the supplied probabilities.
   */
  norminv(P, mu = 0, sigma = 1) { return this._distribution(1, P, mu, sigma); }

  /**
   * Evaluates the binomial probability mass function.
   * @param {number|Array} X Number of successes.
   * @param {number|Array} N Number of trials.
   * @param {number|Array} P Per-trial success probability.
   * @returns {number|Array} Point probabilities.
   */
  binopdf(X, N, P) { return this._distribution(2, X, N, P); }

  /**
   * Evaluates the binomial cumulative distribution function.
   * @param {number|Array} X Success count thresholds.
   * @param {number|Array} N Number of trials.
   * @param {number|Array} P Per-trial success probability.
   * @param {string} [tail] Select upper-tail probabilities when set to upper.
   * @returns {number|Array} Cumulative probabilities.
   */
  binocdf(X, N, P, tail) { return this._distribution(3, X, N, P, tail); }

  /**
   * Evaluates the Poisson probability mass function.
   * @param {number|Array} X Event counts.
   * @param {number|Array} lambda Expected number of events.
   * @returns {number|Array} Point probabilities.
   */
  poisspdf(X, lambda) { return this._distribution(4, X, lambda, 0); }

  /**
   * Evaluates the Poisson cumulative distribution function.
   * @param {number|Array} X Event count thresholds.
   * @param {number|Array} lambda Expected number of events.
   * @param {string} [tail] Select upper-tail probabilities when set to upper.
   * @returns {number|Array} Cumulative probabilities.
   */
  poisscdf(X, lambda, tail) { return this._distribution(5, X, lambda, 0, tail); }

  /**
   * Applies a probability kernel to scalar-expanded input arrays.
   * @param {number} operation Probability kernel selector.
   * @param {number|Array} X Evaluation points or probabilities.
   * @param {number|Array} a First distribution parameter.
   * @param {number|Array} b Second distribution parameter.
   * @param {string|undefined} tail Optional tail selection.
   * @returns {number|Array} Scalar or broadcast array of results.
   */
  _distribution(operation, X, a, b, tail) {
    const { array, env, lang } = this.jsl.inter;
    if(tail !== undefined && tail !== 'upper') throw new RangeError(lang.string(178));
    const inputs = [X, a, b];
    const shapes = inputs.map(value => array._shapeND(value));
    const shape = shapes.find(dimensions => dimensions.length) ?? [];
    if(shapes.some(dimensions => dimensions.length &&
        (shape.length !== dimensions.length || shape.some((size, axis) => size !== dimensions[axis])))) {
      throw new RangeError(lang.string(178));
    }
    return array._buildND(shape, index => {
      const values = inputs.map((value, position) => array._readND(value, index, shapes[position].length));
      if(values.some(value => typeof value !== 'number')) throw new TypeError(lang.string(178));
      return env.native_module.distribution(operation, ...values, tail === 'upper');
    });
  }

  /**
   * Estimates univariate density with a Gaussian kernel at specified or automatic points.
   * @param {Array} X Univariate observations.
   * @param {...*} args Evaluation points and named density-estimation options.
   * @returns {Array} Estimated values, optionally with points and bandwidth.
   */
  ksdensity(X, ...args) {
    const { array, env, lang } = this.jsl.inter;
    const xi = typeof args[0] === 'number' || array._isNDSequence(args[0]) ? args.shift() : undefined;
    const { Bandwidth, NumPoints, ReturnStats } = this._statOptions(args,
      { Bandwidth: undefined, NumPoints: 100, ReturnStats: false });
    const values = this._statVector(X).filter(value => !Number.isNaN(value));
    if(!values.length || !Number.isSafeInteger(NumPoints) || NumPoints < 2 || typeof ReturnStats !== 'boolean') {
      throw new RangeError(lang.string(178));
    }
    const [first, lower, upper, last] = env.native_module.quantiles(values, [0, 0.25, 0.75, 1], 0);
    const sd = env.native_module.descriptive(values, 3, 0, true)[1];
    const spread = (upper - lower) / 1.349;
    const bandwidth = Bandwidth ?? 0.9 * (Math.min(spread || sd, sd) || 1) * values.length ** -0.2;
    if(!Number.isFinite(bandwidth) || bandwidth <= 0) throw new RangeError(lang.string(178));
    const points = xi === undefined ? Array.from({ length: NumPoints }, (_, index) =>
      first - 3 * bandwidth + (last - first + 6 * bandwidth) * index / (NumPoints - 1)) :
      typeof xi === 'number' ? [xi] : this._statVector(xi);
    const density = env.native_module.gaussianDensity(values, points, bandwidth);
    const output = typeof xi === 'number' ? density[0] :
      xi === undefined ? density : array._buildND(array._shapeND(xi), index => density[index.find(value => value) ?? 0]);
    return ReturnStats ? [output, xi ?? points, bandwidth] : output;
  }

  /**
   * Tests whether observed counts agree with expected counts or a specified distribution.
   * @param {Array} X Data vector.
   * @param {...*} args Optional binning, expected counts, distribution and test options.
   * @returns {boolean|Array} Test decision, or decision, p-value and statistics with ReturnStats.
   */
  chi2gof(X, ...args) {
    const { env, lang } = this.jsl.inter;
    const { Alpha, NBins, Edges, Ctrs, Expected, CDF, EMin, Frequency, NParams, ReturnStats } =
      this._statOptions(args, { Alpha: 0.05, NBins: 10, Edges: undefined, Ctrs: undefined, Expected: undefined,
        CDF: undefined, EMin: 5, Frequency: undefined, NParams: undefined, ReturnStats: false });
    const values = this._statVector(X);
    const frequency = Frequency === undefined ? values.map(() => 1) : this._statVector(Frequency);
    const parameters = NParams ?? (Array.isArray(CDF) ? CDF.length - 1 : Expected === undefined && CDF === undefined ? 2 : 0);
    if(!(Alpha > 0 && Alpha < 1) || !Number.isSafeInteger(NBins) || NBins < 1 ||
        !Number.isSafeInteger(EMin) || EMin < 0 || !Number.isSafeInteger(parameters) || parameters < 0 ||
        frequency.length !== values.length || frequency.some(value => !Number.isSafeInteger(value) || value < 0) ||
        (Edges !== undefined && Ctrs !== undefined) || (Expected !== undefined && CDF !== undefined)) {
      throw new RangeError(lang.string(178));
    }
    const samples = values.flatMap((value, index) => frequency[index] && !Number.isNaN(value) ?
      [[value, frequency[index]]] : []);
    if(!samples.length) throw new RangeError(lang.string(178));
    const sorted = samples.sort((a, b) => a[0] - b[0]);
    let edges = Edges === undefined ? undefined : Array.from(Edges);
    if(Ctrs !== undefined) {
      const centers = this._statVector(Ctrs);
      if(!centers.length) throw new RangeError(lang.string(178));
      edges = [-Infinity, ...centers.slice(1).map((value, index) => (value + centers[index]) / 2), Infinity];
    }
    if(edges === undefined) {
      const minimum = sorted[0][0], maximum = sorted[sorted.length - 1][0];
      const bins = minimum === maximum ? 1 : NBins;
      edges = [-Infinity, ...Array.from({ length: bins - 1 }, (_, index) =>
        minimum + (maximum - minimum) * (index + 1) / bins), Infinity];
    }
    if(edges.length < 2 || edges.some((value, index) => typeof value !== 'number' ||
        Number.isNaN(value) || (index && value <= edges[index - 1]))) throw new RangeError(lang.string(178));
    const observed = Array(edges.length - 1).fill(0);
    let bin = 0, total = 0, mean = 0, squared = 0;
    for(const [value, count] of sorted) {
      if(value < edges[0] || value > edges[edges.length - 1]) continue;
      while(bin < observed.length - 1 && value >= edges[bin + 1]) bin++;
      observed[bin] += count;
      const delta = value - mean;
      total += count;
      mean += count * delta / total;
      squared += count * delta * (value - mean);
    }
    const sigma = Math.sqrt(squared / total);
    const [distribution, ...distribution_args] = Array.isArray(CDF) ? CDF : [CDF];
    const cumulative = value => {
      if(value === -Infinity) return 0;
      if(value === Infinity) return 1;
      if(distribution === undefined) return sigma ? this.normcdf(value, mean, sigma) : Number(value >= mean);
      if(typeof distribution === 'function') return distribution(value, ...distribution_args);
      if(typeof distribution?.cdf === 'function') return distribution.cdf(value);
      throw new TypeError(lang.string(178));
    };
    const expected = Expected === undefined ? observed.map((_, index) =>
      total * (cumulative(edges[index + 1]) - cumulative(edges[index]))) : this._statVector(Expected);
    if(expected.length !== observed.length || expected.some(value => !Number.isFinite(value) || value < 0)) {
      throw new RangeError(lang.string(178));
    }
    while(expected.length > 1 && expected[0] < EMin) {
      const leading_expected = expected.shift(), leading_observed = observed.shift();
      expected[0] += leading_expected;
      observed[0] += leading_observed;
      edges.splice(1, 1);
    }
    while(expected.length > 1 && expected[expected.length - 1] < EMin) {
      const trailing_expected = expected.pop(), trailing_observed = observed.pop();
      expected[expected.length - 1] += trailing_expected;
      observed[observed.length - 1] += trailing_observed;
      edges.splice(-2, 1);
    }
    const df = observed.length - 1 - parameters;
    const chi2stat = observed.reduce((sum, count, index) => {
      const exp = expected[index];
      return sum + (exp === 0 ? count === 0 ? 0 : Infinity : (count - exp) ** 2 / exp);
    }, 0);
    const p = env.native_module.distribution(6, chi2stat, df, 0, true);
    const h = Number.isNaN(p) ? NaN : p <= Alpha;
    return ReturnStats ? [h, p, { chi2stat, df, edges, O: observed, E: expected }] : h;
  }

  /**
   * Scales a numeric array to a target range, with optional clipping limits.
   * @param {number|Array} A Inputs to rescale.
   * @param {...*} args Optional output bounds and named input limits.
   * @returns {number|Array} Rescaled values in the input shape.
   */
  rescale(A, ...args) {
    const { array, env, lang } = this.jsl.inter;
    const has_bounds = typeof args[0] === 'number' || array._isNDSequence(args[0]);
    const [lower, upper] = has_bounds ? args.splice(0, 2) : [0, 1];
    const { InputMin, InputMax } = this._statOptions(args, { InputMin: undefined, InputMax: undefined });
    const shape = array._shapeND(A);
    const inputs = [lower, upper, InputMin, InputMax];
    const shapes = inputs.map(value => array._shapeND(value));
    if(shapes.some(dimensions => dimensions.some((size, axis) => size !== 1 && size !== (shape[axis] ?? 1)))) {
      throw new RangeError(lang.string(178));
    }
    let min = Infinity, max = -Infinity;
    array._buildND(shape, index => {
      const value = array._readND(A, index, shape.length);
      if(typeof value !== 'number') throw new TypeError(lang.string(178));
      if(!Number.isNaN(value)) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
    });
    return array._buildND(shape, index => {
      const value = array._readND(A, index, shape.length);
      const [low, high, first, last] = inputs.map((entry, i) => array._readND(entry,
        shapes[i].map((size, axis) => size === 1 ? 0 : index[axis]), shapes[i].length));
      const start = first ?? min, end = last ?? max;
      if(typeof low !== 'number' || typeof high !== 'number' || !(low < high) ||
          (first !== undefined && typeof first !== 'number') || (last !== undefined && typeof last !== 'number') ||
          (!Number.isNaN(value) && !(start <= end))) throw new RangeError(lang.string(178));
      return env.native_module.rescale(value, low, high, start, end);
    });
  }

  /**
   * Smooths each signal with a weighted local polynomial, including the boundary samples.
   * @param {Array} X Samples to smooth.
   * @param {number} order Polynomial degree.
   * @param {number} frameLength Odd length of the fitting window.
   * @param {number[]} [weights] Optional fitting weights.
   * @param {number} [dim] One-based operating dimension.
   * @returns {Array} Filtered values with the original shape.
   */
  sgolayfilt(X, order, frameLength, weights, dim) {
    const { array, env, lang } = this.jsl.inter;
    const shape = array._shapeND(X);
    const axis = (dim ?? Math.max(0, shape.findIndex(size => size !== 1)) + 1) - 1;
    if(!Number.isSafeInteger(order) || order < 0 || !Number.isSafeInteger(frameLength) ||
        frameLength % 2 !== 1 || frameLength <= order || !Number.isSafeInteger(axis) || axis < 0 ||
        frameLength > (shape[axis] ?? 1)) throw new RangeError(lang.string(178));
    const window = weights === undefined || weights.length === 0 ?
      Array(frameLength).fill(1) : this._statVector(weights);
    if(window.length !== frameLength || window.some(weight => !(weight > 0))) throw new RangeError(lang.string(178));
    const base = shape.map((size, i) => i === axis ? 1 : size);
    const slices = array._buildND(base, index => {
      const source = index.slice();
      const values = Array.from({ length: shape[axis] ?? 1 }, (_, j) => {
        source[axis] = j;
        const value = array._readND(X, source, shape.length);
        if(typeof value !== 'number') throw new TypeError(lang.string(178));
        return value;
      });
      return env.native_module.savitzkyGolay(values, order, window);
    });
    return array._buildND(shape, index => {
      const source = index.slice();
      source[axis] = 0;
      return array._readND(slices, source, shape.length)[index[axis] ?? 0];
    });
  }

  /**
   * Validates and copies a numerical vector.
   * @param {Array} input Numeric values to validate.
   * @returns {number[]} Independent copy of the input vector.
   */
  _statVector(input) {
    const { array, lang } = this.jsl.inter;
    const shape = array._shapeND(input);
    if(!this._sampleVectorShape(shape)) throw new RangeError(lang.string(178));
    const values = shape.length === 1 ? Array.from(input) :
      shape[0] === 1 ? Array.from(input[0]) : input.map(row => row[0]);
    if(values.some(value => typeof value !== 'number' || Math.abs(value) === Infinity)) throw new TypeError(lang.string(178));
    return values;
  }

  /**
   * Reads case-insensitive options from a record or MATLAB-style name-value pairs.
   * @param {Array} args Supplied option object or name-value arguments.
   * @param {Object} defaults Defaults to update with recognized options.
   * @returns {Object} Updated options.
   */
  _statOptions(args, defaults) {
    if(args.length % 2 && !(args.length === 1 && args[0] && typeof args[0] === 'object')) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
    const entries = args.length === 1 && args[0] && typeof args[0] === 'object' ? Object.entries(args[0]) :
      Array.from({ length: Math.ceil(args.length / 2) }, (_, index) => args.slice(2 * index, 2 * index + 2));
    const keys = new Map(Object.keys(defaults).map(key => [key.toLowerCase(), key]));
    for(const [name, value] of entries) {
      const key = typeof name === 'string' && keys.get(name.toLowerCase());
      if(!key) throw new RangeError(this.jsl.inter.lang.string(178));
      defaults[key] = value;
    }
    return defaults;
  }

  /**
   * Computes pairwise distances between rows in condensed upper-triangle order.
   * @param {Array|TypedArray} X Observation matrix.
   * @param {string|Function} [metric='euclidean'] Distance metric or a function of one row and a matrix of other rows.
   * @param {number|Array|TypedArray} [parameter] Minkowski exponent, coordinate scales, or covariance matrix.
   * @returns {number[]} Distances, ordered by the first row and then the second row.
   */
  pdist(X, metric = 'euclidean', parameter) {
    return this._pairwiseDistances(X, undefined, metric, parameter);
  }

  /**
   * Computes distances from each row of X to each row of Y.
   * @param {Array|TypedArray} X First observation matrix.
   * @param {Array|TypedArray} Y Second observation matrix.
   * @param {string|Function} [metric='euclidean'] Distance metric or a function of one row and a matrix of other rows.
   * @param {number|Array|TypedArray} [parameter] Minkowski exponent, coordinate scales, or covariance matrix.
   * @param {Object|string} [options] Smallest or Largest count, with ReturnIndices for one-based row indices.
   * @param {number} [count] Count when using a positional Smallest or Largest option.
   * @returns {Array} Distance matrix or a tuple of distances and indices.
   */
  pdist2(X, Y, metric = 'euclidean', parameter, options, count) {
    const { array, lang } = this.jsl.inter;
    if(Y === undefined) throw new TypeError(lang.string(178));
    if(typeof parameter === 'string') [parameter, options, count] = [undefined, parameter, options];
    if(parameter && typeof parameter === 'object' && !array._isNDSequence(parameter) && options === undefined) {
      [parameter, options] = [undefined, parameter];
    }
    if(typeof options === 'string') {
      if((options !== 'Smallest' && options !== 'Largest') || !Number.isSafeInteger(count)) {
        throw new RangeError(lang.string(178));
      }
      options = { [options]: count };
    }
    const { Smallest, Largest, ReturnIndices = false } = options ?? {};
    const limit = Smallest ?? Largest;
    if(typeof ReturnIndices !== 'boolean' || (Smallest !== undefined && Largest !== undefined) ||
        (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) ||
        (ReturnIndices && limit === undefined)) throw new RangeError(lang.string(178));
    const { rows, columns, distances } = this._pairwiseDistances(X, Y, metric, parameter);
    if(limit === undefined) {
      return Array.from({ length: rows }, (_, row) => distances.slice(row * columns, (row + 1) * columns));
    }
    const k = Math.min(rows, limit);
    const indices = Array.from({ length: k }, () => Array(columns));
    const result = Array.from({ length: k }, () => Array(columns));
    for(let column = 0; column < columns; column++) {
      const ranked = Array.from({ length: rows }, (_, row) => row);
      ranked.sort((a, b) => {
        const x = distances[a * columns + column], y = distances[b * columns + column];
        if(Number.isNaN(x) || Number.isNaN(y)) return Number(Number.isNaN(x)) - Number(Number.isNaN(y));
        return Largest === undefined ? (x > y) - (x < y) : (y > x) - (y < x);
      });
      for(let rank = 0; rank < k; rank++) {
        indices[rank][column] = ranked[rank] + 1;
        result[rank][column] = distances[ranked[rank] * columns + column];
      }
    }
    return ReturnIndices ? [result, indices] : result;
  }

  /**
   * Computes principal components of a real observation matrix.
   * @param {Array|TypedArray} X Observations in rows, variables in columns.
   * @param {Object} [options] Supports Algorithm, Centered, Economy, NumComponents, Rows,
   * Weights and VariableWeights.
   * @returns {Object} Coefficients, scores, variances, explained percentages, means and Hotelling statistics.
   */
  pca(X, options = {}) {
    const { array, env, lang } = this.jsl.inter;
    const { rows, columns, values } = this._observationMatrix(X);
    const { Algorithm = 'svd', Centered = true, Economy = true, NumComponents, Rows = 'complete',
      Weights, VariableWeights } = options;
    if(![false, true, 'on', 'off'].includes(Centered) || typeof Economy !== 'boolean' ||
        !['svd', 'eig'].includes(Algorithm) || !['all', 'complete', 'pairwise'].includes(Rows) ||
        (NumComponents !== undefined && (!Number.isInteger(NumComponents) || NumComponents < 1 ||
          NumComponents > columns)) || values.some(value => Math.abs(value) === Infinity)) {
      throw new RangeError(lang.string(178));
    }
    const centered = Centered === true || Centered === 'on';
    const pairwise = Rows === 'pairwise';
    const variance = VariableWeights === 'variance';
    const vector = (value, length) => {
      if(value === undefined) return Array(length).fill(1);
      const shape = array._shapeND(value);
      let entries = [];
      if(typeof value === 'number') entries = [value];
      else if(shape.length === 1) entries = Array.from(value);
      else if(shape.length === 2 && shape.includes(1)) entries = array.reshape(value, 1, array._countND(shape));
      if(entries.length !== length || entries.some(weight => !Number.isFinite(weight) || weight <= 0)) {
        throw new RangeError(lang.string(178));
      }
      return entries;
    };
    const weights = vector(Weights, rows);
    const variable_weights = vector(variance ? undefined : VariableWeights, columns);
    const available_by_column = Array(columns).fill(0);
    let complete = 0;
    for(let row = 0; row < rows; row++) {
      let observed = 0;
      for(let column = 0; column < columns; column++) {
        if(Number.isNaN(values[row * columns + column])) continue;
        available_by_column[column]++;
        observed++;
      }
      if(observed === columns) complete++;
      else if(Rows === 'all') throw new RangeError(lang.string(178));
    }
    const observations = pairwise ? available_by_column.reduce((max, length) => Math.max(max, length), 0) : complete;
    const degrees = observations - Number(centered);
    const available = Math.min(columns, degrees);
    if(available < 1) throw new RangeError(lang.string(178));
    const requested = NumComponents ?? columns;
    const count = Economy ? Math.min(requested, available) : (requested < degrees ? requested : columns);
    const output = env.native_module.principalComponents(values, rows, columns, count, degrees, centered,
      Algorithm === 'eig' || pairwise, pairwise, variance, weights, variable_weights);
    let offset = 0;
    const take = length => {
      const values = output.slice(offset, offset + length);
      offset += length;
      return values;
    };
    const coeff = Array.from({ length: columns }, () => take(count));
    const score = Array.from({ length: rows }, () => take(count));
    const latent = take(count);
    const explained = take(count);
    const mu = take(columns);
    const tsquared = take(rows);
    return { coeff, score, latent, explained, mu, tsquared };
  }

  /**
   * Counts actual and predicted label pairs by class.
   * @param {Array|TypedArray} actual Actual labels.
   * @param {Array|TypedArray} predicted Predicted labels.
   * @param {Object|string} [options] Order and ReturnOrder options, or the first option name.
   * @param {...*} args Remaining values and names when using name-value options.
   * @returns {Array} Count matrix or a tuple of count matrix and labels when ReturnOrder is set.
   */
  confusionmat(actual, predicted, options = {}, ...args) {
    const { array, lang } = this.jsl.inter;
    if(typeof options === 'string') {
      const pairs = [options, ...args];
      if(pairs.length % 2) throw new RangeError(lang.string(178));
      options = {};
      for(let index = 0; index < pairs.length; index += 2) {
        const name = typeof pairs[index] === 'string' ? pairs[index].toLowerCase() : '';
        if(name === 'order') options.Order = pairs[index + 1];
        else if(name === 'returnorder') options.ReturnOrder = pairs[index + 1];
        else throw new RangeError(lang.string(178));
      }
    }
    if(!options || typeof options !== 'object') throw new TypeError(lang.string(178));
    const read = input => {
      const shape = array._shapeND(input);
      if(!shape.length || shape.length > 2 || (shape.length === 2 && !shape.includes(1))) {
        throw new TypeError(lang.string(178));
      }
      return shape.length === 1 ? Array.from(input) : Array.from(input, row => Array.from(row)).flat();
    };
    const a = read(actual);
    const b = read(predicted);
    const missing = label => label === undefined || label === null || label === '' ||
      label === 'undefined' || Number.isNaN(label);
    const labels = [...new Set([...a, ...b].filter(label => !missing(label)))];
    const type = typeof labels[0];
    if(a.length !== b.length || labels.some(label => typeof label !== type ||
        !['string', 'number', 'boolean'].includes(type))) throw new TypeError(lang.string(178));
    let sorted = labels;
    if(options.Order !== undefined) sorted = read(options.Order);
    else if(type === 'boolean') sorted = [false, true];
    else if(type === 'number') sorted.sort((x, y) => (x > y) - (x < y));
    const positions = new Map(sorted.map((label, index) => [label, index]));
    const order_type = labels.length ? type : typeof sorted[0];
    if(positions.size !== sorted.length || labels.some(label => !positions.has(label)) ||
        sorted.some(label => missing(label) || typeof label !== order_type ||
          !['string', 'number', 'boolean'].includes(order_type))) throw new RangeError(lang.string(178));
    const counts = sorted.map(() => Array(sorted.length).fill(0));
    a.forEach((label, index) => {
      if(!missing(label) && !missing(b[index])) counts[positions.get(label)][positions.get(b[index])]++;
    });
    return options.ReturnOrder ? [counts, sorted] : counts;
  }

  /**
   * Fits a k-nearest neighbor classifier to numeric predictors and class labels.
   * @param {Array|TypedArray} X Training observations.
   * @param {Array|TypedArray} labels Class labels in training row order.
   * @param {Object} [options] Supports NumNeighbors, Distance, Exponent, Scale, Cov, DistanceWeight,
   * Standardize, IncludeTies and BreakTies.
   * @returns {Object} Fitted classifier with class names, preprocessing statistics and predict.
   */
  fitcknn(X, labels, options = {}) {
    const { array, lang } = this.jsl.inter;
    const { rows, columns, values } = this._observationMatrix(X);
    const { NumNeighbors = 1, Distance = 'euclidean', Exponent = 2, Scale, Cov, DistanceWeight = 'equal',
      Standardize = false, IncludeTies = false, BreakTies = 'smallest' } = options;
    const method = this._distanceMetric(Distance);
    const shape = array._shapeND(labels);
    const classes = shape.length === 1 ? Array.from(labels) :
      (shape.length === 2 && shape.includes(1) ? Array.from(labels, row => Array.from(row)).flat() : []);
    const type = typeof classes[0];
    if(!rows || !columns || classes.length !== rows || values.some(value => !Number.isFinite(value)) ||
        !['string', 'number', 'boolean'].includes(type) || classes.some(value => typeof value !== type ||
          value === '' || Number.isNaN(value)) || !Number.isInteger(NumNeighbors) || NumNeighbors < 1 ||
        NumNeighbors > rows || typeof Standardize !== 'boolean' || typeof IncludeTies !== 'boolean' ||
        !['smallest', 'nearest', 'random'].includes(BreakTies) ||
        !['equal', 'inverse', 'squaredinverse'].includes(DistanceWeight) ||
        (method === 8 && (typeof Exponent !== 'number' || !(Exponent > 0)))) throw new RangeError(lang.string(178));
    const classNames = [...new Set(classes)];
    classNames.sort(type === 'number' ? (a, b) => (a > b) - (a < b) : undefined);
    const classIndices = new Map(classNames.map((label, index) => [label, index]));
    const indices = classes.map(label => classIndices.get(label));
    const samples = Array.from({ length: rows }, (_, row) => values.slice(row * columns, (row + 1) * columns));
    let mu = Array(columns).fill(0);
    let sigma = Array(columns).fill(1);
    if(Standardize) {
      const [, means, deviations] = this.zscore(samples, 0, 1, { ReturnStats: true });
      mu = columns === 1 ? [means] : means;
      sigma = (columns === 1 ? [deviations] : deviations).map(value => value === 0 ? 1 : value);
    }
    const transform = row => row.map((value, column) => (value - mu[column]) / sigma[column]);
    const training = samples.map(transform);
    let parameter;
    if(method === 8) parameter = Exponent;
    if(method === 9 || method === 10) {
      parameter = this._distanceParameter(this._observationMatrix(training), method, method === 9 ? Scale : Cov);
    }
    if(method === 10) this.pdist2(training, [training[0]], Distance, parameter);
    return {
      ClassNames: classNames.slice(),
      NumNeighbors,
      Distance,
      DistanceWeight,
      Mu: Standardize ? mu.slice() : [],
      Sigma: Standardize ? sigma.slice() : [],
      predict: queries => {
        const observations = this._observationMatrix(queries);
        if(!observations.rows) return [];
        if(observations.columns !== columns ||
            observations.values.some(value => !Number.isFinite(value))) throw new RangeError(lang.string(178));
        const predictors = Array.from({ length: observations.rows }, (_, row) =>
          transform(observations.values.slice(row * columns, (row + 1) * columns)));
        const distances = this.pdist2(training, predictors, Distance, parameter);
        return predictors.map((_, query) => {
          const neighbors = distances.map((row, index) => ({ distance: row[query], group: indices[index], index }))
            .filter(neighbor => neighbor.distance >= 0)
            .sort((a, b) => (a.distance > b.distance) - (a.distance < b.distance) || a.index - b.index);
          if(!neighbors.length) return undefined;
          const cutoff = neighbors[Math.min(NumNeighbors, neighbors.length) - 1].distance;
          const nearest = IncludeTies ? neighbors.filter(neighbor => neighbor.distance <= cutoff) :
            neighbors.slice(0, NumNeighbors);
          const votes = Array(classNames.length).fill(0);
          const shortest = nearest[0].distance;
          nearest.forEach(({ group, distance }) => {
            const weight = DistanceWeight === 'equal' || distance === shortest ? 1 : shortest / distance;
            votes[group] += DistanceWeight === 'squaredinverse' ? weight ** 2 : weight;
          });
          const most = votes.reduce((count, value) => Math.max(count, value), 0);
          const tied = votes.flatMap((count, index) => count === most ? [index] : []);
          if(BreakTies === 'nearest') return classNames[nearest.find(neighbor => votes[neighbor.group] === most).group];
          if(BreakTies === 'random') return classNames[tied[Math.floor(Math.random() * tied.length)]];
          return classNames[tied[0]];
        });
      }
    };
  }

  /**
   * Fits a classification tree to numeric predictors.
   * @param {Array} X Numeric predictor rows.
   * @param {Array} Y Class labels in observation order.
   * @param {...*} args Named options controlling tree growth.
   * @returns {Object} Classification model with a prediction method.
   */
  fitctree(X, Y, ...args) {
    return this._fitDecisionTree(X, Y, true, args);
  }

  /**
   * Fits a regression tree to numeric predictors.
   * @param {Array} X Numeric predictor rows.
   * @param {number[]} Y Responses in observation order.
   * @param {...*} args Named options controlling tree growth.
   * @returns {Object} Regression model with a prediction method.
   */
  fitrtree(X, Y, ...args) {
    return this._fitDecisionTree(X, Y, false, args);
  }

  /**
   * Fits Gaussian naive Bayes with empirical, uniform or explicitly supplied class priors.
   * @param {Array} X Numeric predictor rows.
   * @param {Array} Y Class labels in observation order.
   * @param {...*} args Named options including class order and prior probabilities.
   * @returns {Object} Naive Bayes model with a prediction method.
   */
  fitcnb(X, Y, ...args) {
    const { env, lang } = this.jsl.inter;
    const { Prior } = this._statOptions(args, { Prior: 'empirical' });
    const { rows, columns, values, responses, classNames } = this._learningData(X, Y, true);
    const count = classNames.length;
    const parameters = env.native_module.gaussianBayes(values, responses, rows, columns, count, false);
    const stride = 1 + 2 * columns;
    if(Prior !== 'empirical') {
      const priors = Prior === 'uniform' ? classNames.map(() => 1) : this._statVector(Prior);
      if(priors.length !== count || priors.some(value => !Number.isFinite(value) || value < 0)) {
        throw new RangeError(lang.string(178));
      }
      const total = priors.reduce((sum, value) => sum + value, 0);
      if(!Number.isFinite(total) || total <= 0) throw new RangeError(lang.string(178));
      priors.forEach((value, index) => { parameters[index * stride] = value / total; });
    }
    return {
      ClassNames: classNames.slice(),
      Prior: classNames.map((_, index) => parameters[index * stride]),
      NumPredictors: columns,
      predict: query => {
        const data = this._learningPredictors(query, columns);
        return Array.from(env.native_module.gaussianBayes(data.values, parameters, data.rows, columns, count, true),
          index => classNames[index]);
      }
    };
  }

  /**
   * Fits a bootstrap ensemble of classification or regression trees.
   * @param {number} numTrees Number of trees to grow.
   * @param {Array} X Numeric predictor rows.
   * @param {Array} Y Class labels or numerical responses.
   * @param {...*} args Named ensemble and split options.
   * @returns {Object} Trained ensemble with a prediction method.
   */
  TreeBagger(numTrees, X, Y, ...args) {
    const { env, lang } = this.jsl.inter;
    const { Method, MinLeafSize, NumPredictorsToSample, InBagFraction, Seed } = this._statOptions(args,
      { Method: 'classification', MinLeafSize: undefined, NumPredictorsToSample: undefined, InBagFraction: 1, Seed: undefined });
    const classification = Method === 'classification';
    if((!classification && Method !== 'regression') || !Number.isSafeInteger(numTrees) || numTrees < 1 ||
        !(InBagFraction > 0 && InBagFraction <= 1)) throw new RangeError(lang.string(178));
    const data = this._learningData(X, Y, classification);
    const { rows, columns, values, responses, classNames } = data;
    const leaf = MinLeafSize ?? (classification ? 1 : 5);
    const num_features = NumPredictorsToSample === 'all' ? columns :
      NumPredictorsToSample ?? Math.max(1, classification ? Math.floor(Math.sqrt(columns)) : Math.floor(columns / 3));
    if(!Number.isSafeInteger(num_features) || num_features < 1 || num_features > columns) {
      throw new RangeError(lang.string(178));
    }
    const random = Seed === undefined ? Math.random : env.seedRandom(Seed);
    const sample_size = Math.max(1, Math.round(InBagFraction * rows));
    const trees = Array.from({ length: numTrees }, () => {
      const training = { ...data, rows: sample_size, values: [], responses: [] };
      for(let i = 0; i < sample_size; i++) {
        const row = Math.floor(random() * rows);
        training.responses.push(responses[row]);
        for(let col = 0; col < columns; col++) training.values.push(values[row * columns + col]);
      }
      return this._trainDecisionTree(training, leaf, Math.max(2, leaf * 2), sample_size - 1, num_features, random);
    });
    return {
      NumTrees: numTrees,
      NumPredictors: columns,
      Method,
      ...(classNames.length ? { ClassNames: classNames.slice() } : {}),
      predict: query => {
        const data = this._learningPredictors(query, columns);
        const predictions = trees.map(tree => this._predictDecisionTree(tree, data));
        return Array.from({ length: data.rows }, (_, i) => {
          if(!classification) return predictions.reduce((mean, row) => mean + row[i] / numTrees, 0);
          const votes = classNames.map(() => 0);
          predictions.forEach(row => { votes[row[i]]++; });
          return classNames[votes.indexOf(votes.reduce((max, value) => Math.max(max, value), 0))];
        });
      }
    };
  }

  /**
   * Fits a tree and returns a model with a prediction method.
   * @param {Array} X Numeric predictor rows.
   * @param {Array} Y Response values or class labels.
   * @param {boolean} classification Whether to fit a classification tree.
   * @param {Array} args Named tree training options.
   * @returns {Object} Trained tree with a prediction method.
   */
  _fitDecisionTree(X, Y, classification, args) {
    const { MinLeafSize, MinParentSize, MaxNumSplits } = this._statOptions(args,
      { MinLeafSize: classification ? 1 : 4, MinParentSize: undefined, MaxNumSplits: undefined });
    const data = this._learningData(X, Y, classification);
    const { rows, columns, classNames } = data;
    const tree = this._trainDecisionTree(data, MinLeafSize, MinParentSize ?? Math.max(10, MinLeafSize * 2),
      MaxNumSplits ?? rows - 1, columns);
    return {
      NumPredictors: columns,
      NumNodes: tree.length / 5,
      ...(classification ? { ClassNames: classNames.slice() } : {}),
      predict: query => this._predictDecisionTree(tree, this._learningPredictors(query, columns))
        .map(value => classification ? classNames[value] : value)
    };
  }

  /**
   * Validates training inputs and maps class labels to stable one-dimensional indices.
   * @param {Array} X Numeric predictor rows.
   * @param {Array} Y Response values or labels.
   * @param {boolean} classification Whether responses represent classes.
   * @returns {Object} Validated training data and encoded responses.
   */
  _learningData(X, Y, classification) {
    const { array, lang } = this.jsl.inter;
    const shape = array._shapeND(Y);
    const training = this._learningPredictors(X);
    if(!this._sampleVectorShape(shape) || !training.rows || !training.columns) throw new RangeError(lang.string(178));
    const labels = shape.length === 1 ? Array.from(Y) : shape[0] === 1 ? Array.from(Y[0]) : Y.map(row => row[0]);
    const valid = label => typeof label === 'number' ? Number.isFinite(label) :
      classification && (typeof label === 'string' || typeof label === 'boolean');
    if(labels.length !== training.rows || !labels.every(valid)) throw new RangeError(lang.string(178));
    const classNames = classification ? Array.from(new Set(labels)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0) : [];
    const class_index = new Map(classNames.map((label, index) => [label, index]));
    return { ...training, labels, classNames, responses: classification ? labels.map(label => class_index.get(label)) : labels };
  }

  /**
   * Validates a rectangular numeric predictor matrix.
   * @param {Array} X Numeric predictor rows.
   * @param {number} [columns] Expected predictor count when validating prediction input.
   * @returns {Object} Flattened predictors and dimensions.
   */
  _learningPredictors(X, columns) {
    const { lang } = this.jsl.inter;
    const data = this._observationMatrix(X);
    if((data.rows && columns !== undefined && data.columns !== columns) ||
        data.values.some(value => !Number.isFinite(value))) throw new RangeError(lang.string(178));
    return data;
  }

  /**
   * Supplies split limits and optional random feature priorities to the shared tree kernel.
   * @param {Object} training Validated dimensions, predictors, responses, and class names.
   * @param {number} leaf Minimum leaf size.
   * @param {number} parent Minimum parent size.
   * @param {number} limit Maximum number of splits.
   * @param {number} features Number of candidate predictors per split.
   * @param {Function|undefined} rand Random number source for feature selection.
   * @returns {Array} Packed decision-tree nodes.
   */
  _trainDecisionTree({ rows, columns, values, responses, classNames }, leaf, parent, limit, features, rand) {
    if([leaf, parent, limit].some(value => !Number.isSafeInteger(value)) || leaf < 1 || parent < 2 || limit < 0) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
    const splits = Math.min(rows - 1, Math.max(0, Math.floor(rows / leaf) - 1), limit);
    const priority = features < columns ? Array.from({ length: (2 * splits + 1) * columns }, () => rand()) : [];
    return this.jsl.inter.env.native_module.decisionTree(values, responses, columns, classNames.length,
      leaf, parent, splits, features, priority);
  }

  /**
   * Traverses each trained tree for each observation.
   * @param {Array} tree Packed decision-tree nodes.
   * @param {Object} predictors Observation count, predictor width, and flattened values.
   * @returns {number[]} Predicted numerical values or encoded class indices.
   */
  _predictDecisionTree(tree, { rows, columns, values }) {
    return Array.from({ length: rows }, (_, i) => {
      let node = 0;
      while(tree[node] >= 0) {
        const col = tree[node];
        const child = values[i * columns + col] < tree[node + 2] ? node + 3 : node + 4;
        node = tree[child] * 5;
      }
      return tree[node + 1];
    });
  }

  /**
   * Cross-validates a prediction model or computes a custom statistic over held-out folds.
   * @param {string|Function} loss 'mcr', 'mse', or a function receiving training predictors and labels, then test predictors and labels.
   * @param {Array} X Predictors.
   * @param {Array} Y Responses.
   * @param {...*} args Predfun, KFold, Holdout, Leaveout, CVPartition or Seed.
   * @returns {number|Array} Pooled loss or one custom result per fold.
   */
  crossval(loss, X, Y, ...args) {
    const { env, lang } = this.jsl.inter;
    const custom = typeof loss === 'function';
    const { Predfun, KFold, Holdout, Leaveout, CVPartition, Seed } = this._statOptions(args,
      { Predfun: undefined, KFold: undefined, Holdout: undefined, Leaveout: false, CVPartition: undefined, Seed: undefined });
    if(!custom && (!['mcr', 'mse'].includes(loss) || typeof Predfun !== 'function')) throw new TypeError(lang.string(178));
    const { labels, rows, columns, values } = this._learningData(X, Y, loss !== 'mse');
    if(rows < 2 || [KFold !== undefined, Holdout !== undefined, Boolean(Leaveout), CVPartition !== undefined]
      .filter(Boolean).length > 1) throw new RangeError(lang.string(178));
    const random = Seed === undefined ? Math.random : env.seedRandom(Seed);
    const indices = Array.from({ length: rows }, (_, i) => i);
    for(let i = rows - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    let folds;
    if(CVPartition !== undefined) {
      const assignment = this._statVector(CVPartition);
      if(assignment.length !== rows || assignment.some(value => !Number.isSafeInteger(value) || value < 1)) {
        throw new RangeError(lang.string(178));
      }
      folds = Array.from(new Set(assignment)).sort((a, b) => a - b)
        .map(group => assignment.flatMap((value, index) => value === group ? [index] : []));
    } else if(Holdout !== undefined) {
      if(!(Holdout > 0 && Holdout < 1)) throw new RangeError(lang.string(178));
      folds = [indices.slice(0, Math.max(1, Math.min(rows - 1, Math.round(Holdout * rows))))];
    } else {
      const k = Leaveout ? rows : KFold ?? Math.min(rows, 10);
      if(!Number.isSafeInteger(k) || k < 2 || k > rows) throw new RangeError(lang.string(178));
      folds = Array.from({ length: k }, (_, i) =>
        indices.slice(Math.floor(i * rows / k), Math.floor((i + 1) * rows / k)));
    }
    const predictors = subset => subset.map(index => values.slice(index * columns, (index + 1) * columns));
    const responses = subset => subset.map(index => labels[index]);
    let count = 0, total = 0;
    const results = folds.map(fold => {
      if(!fold.length || fold.length === rows) throw new RangeError(lang.string(178));
      const excluded = new Set(fold);
      const train = labels.flatMap((_, index) => excluded.has(index) ? [] : [index]);
      const test_y = responses(fold);
      const args = [predictors(train), responses(train), predictors(fold), test_y];
      if(custom) return loss(...args);
      const predicted = Predfun(...args.slice(0, 3));
      if(predicted?.length !== fold.length) throw new RangeError(lang.string(178));
      fold.forEach((_, i) => { total += loss === 'mcr' ? Number(predicted[i] !== test_y[i]) : (predicted[i] - test_y[i]) ** 2; });
      count += fold.length;
    });
    return custom ? results : total / count;
  }

  /**
   * Builds a hierarchical linkage tree from observations or condensed distances.
   * @param {Array} X Observation matrix or condensed distance vector.
   * @param {string} [method='single'] Linkage method.
   * @param {string|Function} [metric='euclidean'] Observation distance metric.
   * @param {*} [parameter] Optional metric parameter.
   * @returns {Array[]} Rows with one-based child IDs and merge distances.
   */
  linkage(X, method = 'single', metric = 'euclidean', parameter) {
    const { array, env, lang } = this.jsl.inter;
    const shape = array._shapeND(X);
    const operation = ['single', 'complete', 'average', 'weighted', 'centroid', 'median', 'ward']
      .indexOf(String(method).toLowerCase());
    if(operation < 0 || !shape.length || shape.length > 2) throw new RangeError(lang.string(178));
    const distances = shape.length === 1 ? Array.from(X) : this.pdist(X, metric, parameter);
    const rows = shape.length === 1 ? (1 + Math.sqrt(1 + 8 * distances.length)) / 2 : shape[0];
    if(!Number.isSafeInteger(rows) || rows < 1 || distances.some(value => !Number.isFinite(value) || value < 0) ||
        (shape.length === 2 && operation >= 4 && metric !== 'euclidean')) throw new RangeError(lang.string(178));
    return env.native_module.linkage(distances, rows, operation);
  }

  /**
   * Cuts a linkage tree by merge distance, inconsistency or maximum group count.
   * @param {Array[]} Z Linkage matrix.
   * @param {...*} args Cutoff, MaxClust, Criterion and Depth.
   * @returns {Array} One-based group assignments, with one column per requested threshold.
   */
  cluster(Z, ...args) {
    const { array, lang } = this.jsl.inter;
    const { Cutoff, MaxClust, Criterion, Depth } = this._statOptions(args,
      { Cutoff: undefined, MaxClust: undefined, Criterion: undefined, Depth: 2 });
    const criterion = Criterion ?? (Cutoff === undefined ? 'distance' : 'inconsistent');
    const { rows: merges, columns } = this._observationMatrix(Z);
    const leaves = merges + 1;
    if((Cutoff === undefined) === (MaxClust === undefined) || (merges && columns !== 3) ||
        !['distance', 'inconsistent'].includes(criterion) || !Number.isSafeInteger(Depth) || Depth < 1) {
      throw new RangeError(lang.string(178));
    }
    const used = new Set();
    const nodes = Array.from(Z, ([a, b, distance], i) => {
      if(!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 1 || b < 1 || a === b ||
          a >= leaves + i + 1 || b >= leaves + i + 1 || used.has(a) || used.has(b) ||
          !Number.isFinite(distance) || distance < 0) throw new RangeError(lang.string(178));
      used.add(a);
      used.add(b);
      return [a - 1, b - 1, distance];
    });
    const height = [];
    nodes.forEach(([a, b, distance], index) => {
      let score = distance;
      if(criterion === 'inconsistent') {
        const pending = [[index, 1]], sample = [];
        while(pending.length) {
          const [current, depth] = pending.pop();
          const [left, right, value] = nodes[current];
          sample.push(value);
          if(depth < Depth) {
            if(left >= leaves) pending.push([left - leaves, depth + 1]);
            if(right >= leaves) pending.push([right - leaves, depth + 1]);
          }
        }
        const [mean, sd] = this.jsl.inter.env.native_module.descriptive(sample, 3, 0, true);
        score = sd > 0 ? (distance - mean) / sd : 0;
      }
      height.push(Math.max(score, height[a - leaves] ?? -Infinity, height[b - leaves] ?? -Infinity));
    });
    const cut = cutoff => {
      const reps = Array.from({ length: leaves }, (_, i) => i);
      const parents = reps.slice();
      const find = i => {
        while(i !== parents[i]) {
          parents[i] = parents[parents[i]];
          i = parents[i];
        }
        return i;
      };
      nodes.forEach(([a, b], i) => {
        const first = find(reps[a]), second = find(reps[b]);
        if(height[i] <= cutoff) parents[second] = first;
        reps.push(first);
      });
      const labels = new Map();
      return parents.map((_, index) => {
        const root = find(index);
        if(!labels.has(root)) labels.set(root, labels.size + 1);
        return labels.get(root);
      });
    };
    const argument = Cutoff ?? MaxClust;
    const vector = array._isNDSequence(argument);
    const limits = vector ? this._statVector(argument) : [argument];
    const heights = MaxClust === undefined ? [] : height.slice().sort((a, b) => a - b);
    const groups = limits.map(value => {
      if(typeof value !== 'number' || Number.isNaN(value) ||
          (MaxClust !== undefined && (!Number.isSafeInteger(value) || value < 1))) throw new RangeError(lang.string(178));
      return cut(MaxClust === undefined ? value : value >= leaves ? -Infinity : heights[leaves - value - 1]);
    });
    return vector ? Array.from({ length: leaves }, (_, i) => groups.map(group => group[i])) : groups[0];
  }

  /**
   * Computes binary ROC false-positive rates, true-positive rates, thresholds and area.
   * @param {Array} labels True binary class labels.
   * @param {number[]} scores Scores for the positive class.
   * @param {*} positiveClass Label identifying the positive class.
   * @returns {Array} False-positive rates, true-positive rates, thresholds, and area under the curve.
   */
  perfcurve(labels, scores, positiveClass) {
    const { array, env, lang } = this.jsl.inter;
    const shape = array._shapeND(labels);
    const values = this._statVector(scores);
    if(!this._sampleVectorShape(shape)) throw new RangeError(lang.string(178));
    const response = shape.length === 1 ? Array.from(labels) :
      shape[0] === 1 ? Array.from(labels[0]) : labels.map(row => row[0]);
    if(values.length !== response.length || values.some(value => !Number.isFinite(value))) throw new RangeError(lang.string(178));
    return env.native_module.roc(response.map(value => Number(value === positiveClass)), values);
  }

  /**
   * Fits an ordinary least-squares linear model to numeric predictors.
   * @param {Array|TypedArray} X One predictor per column.
   * @param {Array|TypedArray} y Response vector.
   * @param {Object} [options] Intercept, PredictorNames and Exclude (logical mask or one-based row indices).
   * @returns {Object} Coefficients, residuals, fit diagnostics, and a prediction function.
   */
  fitlm(X, y, options = {}) {
    const { array, env, lang, table } = this.jsl.inter;
    const { rows, columns, values } = this._observationMatrix(X);
    const { Intercept = true, PredictorNames = Array.from({ length: columns }, (_, index) => 'x' + (index + 1)),
      Exclude = [] } = options;
    const response_shape = array._shapeND(y);
    const response = response_shape.length === 1 ? Array.from(y) :
      (response_shape.length === 2 && response_shape.includes(1) ? Array.from(y, row => Array.from(row)).flat() : []);
    const term_names = Intercept ? ['(Intercept)', ...PredictorNames] : Array.from(PredictorNames);
    if(!rows || !columns || response.length !== rows || typeof Intercept !== 'boolean' ||
        !Array.isArray(PredictorNames) || PredictorNames.length !== columns ||
        PredictorNames.some(name => typeof name !== 'string' || !name.trim()) ||
        new Set(term_names).size !== term_names.length || !array._isNDSequence(Exclude) ||
        response.some(value => typeof value !== 'number' || Math.abs(value) === Infinity) ||
        values.some(value => Math.abs(value) === Infinity)) throw new RangeError(lang.string(178));
    const logical = Exclude.length > 0 && Array.from(Exclude).every(value => typeof value === 'boolean');
    if(logical ? Exclude.length !== rows : Array.from(Exclude).some(value =>
      !Number.isInteger(value) || value < 1 || value > rows)) throw new RangeError(lang.string(178));
    const excluded = new Set(logical ? Array.from(Exclude).flatMap((value, index) => value ? [index + 1] : []) : Exclude);
    const predictors = [], observations = [], positions = [];
    for(let row = 0; row < rows; row++) {
      const sample = values.slice(row * columns, (row + 1) * columns);
      if(excluded.has(row + 1) || Number.isNaN(response[row]) || sample.some(Number.isNaN)) continue;
      positions.push(row);
      observations.push(response[row]);
      for(const value of sample) predictors.push(value);
    }
    if(!positions.length) throw new RangeError(lang.string(178));
    const statistics = env.native_module.linearModel(predictors, observations, positions.length, columns, Intercept);
    const [rank, rmse, scale, SSE, SST, ordinary, adjusted] = statistics;
    const degrees = positions.length - rank, terms = term_names.length;
    const covariance_start = 7 + 2 * terms;
    const t_start = covariance_start + terms * terms;
    const fitted_start = t_start + 2 * terms;
    const prediction_model = statistics.slice(0, t_start);
    const covariance = term_names.map((_, row) => term_names.map((_, column) => {
      const normalized = statistics[covariance_start + row * terms + column];
      const left = (rmse / statistics[7 + terms + row]) * scale;
      const right = (rmse / statistics[7 + terms + column]) * scale;
      return (normalized * left) * right;
    }));
    const coefficients = term_names.map((_, term) => ({
      Estimate: (statistics[7 + term] / statistics[7 + terms + term]) * scale,
      SE: Math.sqrt(covariance[term][term]),
      tStat: statistics[t_start + term],
      pValue: statistics[t_start + terms + term]
    }));
    const fitted = Array(rows).fill(NaN);
    const residuals = Array.from({ length: rows }, () => ({ Raw: NaN, Standardized: NaN }));
    positions.forEach((row, index) => {
      fitted[row] = statistics[fitted_start + index];
      residuals[row] = {
        Raw: statistics[fitted_start + positions.length + index],
        Standardized: statistics[fitted_start + 2 * positions.length + index]
      };
    });
    return {
      CoefficientNames: term_names,
      Coefficients: table.struct2table(coefficients, { RowNames: term_names }),
      CoefficientCovariance: covariance,
      Fitted: fitted,
      Residuals: table.struct2table(residuals),
      NumObservations: positions.length,
      NumPredictors: columns,
      Rank: rank,
      DFE: degrees,
      RMSE: rmse * scale,
      SSE,
      SST,
      SSR: SST - SSE,
      Rsquared: { Ordinary: ordinary, Adjusted: adjusted },
      predict: (samples, prediction_options = {}) => {
        const { Prediction, Alpha = 0.05 } = prediction_options;
        const shape = array._shapeND(samples);
        const input = columns > 1 && shape.length === 1 && shape[0] === columns ? [samples] : samples;
        const data = this._observationMatrix(input);
        const interval = [undefined, 'curve', 'observation'].indexOf(Prediction);
        if((data.rows && data.columns !== columns) || data.values.some(value => Math.abs(value) === Infinity) ||
            interval < 0 || !Number.isFinite(Alpha) || Alpha <= 0 || Alpha >= 1) {
          throw new RangeError(lang.string(178));
        }
        const output = env.native_module.linearPrediction(data.values, data.rows, columns, Intercept,
          prediction_model, degrees, interval, Alpha);
        if(!interval) return output;
        return {
          y: Array.from({ length: data.rows }, (_, index) => output[3 * index]),
          intervals: Array.from({ length: data.rows }, (_, index) => output.slice(3 * index + 1, 3 * index + 3))
        };
      }
    };
  }

  /**
   * Clusters observations using squared Euclidean distance.
   * @param {Array|TypedArray} X Observations in rows.
   * @param {number} k Number of clusters, inferred for numeric starting centroids when omitted.
   * @param {Object} [options] Start, Replicates, Seed, EmptyAction and MaxIter.
   * @returns {Object} One-based indices, centers, within-cluster sums, distances and convergence status.
   */
  kmeans(X, k, options = {}) {
    const { array, env, lang } = this.jsl.inter;
    const { rows, columns, values } = this._observationMatrix(X);
    const { Start = 'plus', Seed, EmptyAction = 'singleton', MaxIter = 100, Distance = 'sqeuclidean' } = options;
    const empty = ['singleton', 'error', 'drop'].indexOf(EmptyAction);
    const method = typeof Start === 'string' ? ['plus', 'sample', 'uniform'].indexOf(Start) + 1 : 0;
    if(!rows || !columns || !['sqeuclidean', 'squaredeuclidean'].includes(Distance) ||
        (typeof Start === 'string' && !method) || empty < 0 || !Number.isInteger(MaxIter) ||
        MaxIter < 1 || MaxIter > 0x7fffffff || values.some(value => Math.abs(value) === Infinity)) {
      throw new RangeError(lang.string(178));
    }
    const starting_shape = method ? [] : array._shapeND(Start);
    const [initial_rows, initial_columns, initial_pages = 1] = starting_shape;
    if(!method && (starting_shape.length < 2 || starting_shape.length > 3 || initial_columns !== columns)) {
      throw new RangeError(lang.string(178));
    }
    if((k === undefined || k === null || Array.isArray(k) && k.length === 0) && !method) k = initial_rows;
    const replicates = options.Replicates ?? initial_pages;
    const usable = [], positions = [];
    for(let row = 0; row < rows; row++) {
      const observation = values.slice(row * columns, (row + 1) * columns);
      if(observation.some(Number.isNaN)) continue;
      positions.push(row);
      for(const entry of observation) usable.push(entry);
    }
    if(!Number.isInteger(k) || k < 1 || k > positions.length || !Number.isInteger(replicates) ||
        replicates < 1 || replicates > 0x7fffffff ||
        (!method && (k !== initial_rows || replicates !== initial_pages))) throw new RangeError(lang.string(178));
    const rng = Seed === undefined ? Math.random : env.seedRandom(Seed);
    let best;
    for(let replicate = 0; replicate < replicates; replicate++) {
      const start = [];
      if(!method) {
        for(let row = 0; row < k; row++) {
          for(let column = 0; column < columns; column++) {
            const value = starting_shape.length === 2 ? Start[row][column] : Start[row][column][replicate];
            if(!Number.isFinite(value)) throw new RangeError(lang.string(178));
            start.push(value);
          }
        }
      }
      const random = method ? Array.from({ length: method === 3 ? k * columns : k }, () => rng()) : [];
      const candidate = env.native_module.kmeans(usable, positions.length, columns, k, start, random, method, empty,
        MaxIter);
      if(!best || candidate.at(-1) < best.at(-1)) best = candidate;
    }
    const idx = Array(rows).fill(NaN);
    const D = Array.from({ length: rows }, () => Array(k).fill(NaN));
    const centers_start = 2 + positions.length;
    const sums_start = centers_start + k * columns;
    const distances_start = sums_start + k;
    positions.forEach((row, index) => {
      idx[row] = best[2 + index];
      D[row] = Array.from(best.subarray(distances_start + k * index, distances_start + k * (index + 1)));
    });
    const C = Array.from({ length: k }, (_, row) =>
      Array.from(best.subarray(centers_start + columns * row, centers_start + columns * (row + 1))));
    return {
      idx, C, D,
      sumd: Array.from(best.subarray(sums_start, distances_start)),
      iterations: best[0],
      converged: Boolean(best[1])
    };
  }

  /**
   * Finds an optimal partition of finite one-dimensional values by within-cluster squared error.
   * @param {Array|TypedArray} X Numeric vector.
   * @param {number} k Maximum cluster count. A constant vector forms one cluster.
   * @returns {number[][]} Sorted clusters in ascending order.
   */
  ckmeans(X, k) {
    const { array, env, lang } = this.jsl.inter;
    const shape = array._shapeND(X);
    const values = shape.length === 1 ? Array.from(X) :
      (shape.length === 2 && shape.includes(1) ? Array.from(X, row => Array.from(row)).flat() : []);
    if(!Number.isInteger(k) || k < 1 || k > values.length || values.some(value => !Number.isFinite(value))) {
      throw new RangeError(lang.string(178));
    }
    return env.native_module.clusteredKmeans(values, k);
  }

  /**
   * Fits partial least squares regression by SIMPLS with optional centering.
   * @param {Array|TypedArray} X Numeric predictor observations.
   * @param {Array|TypedArray} Y Numeric response observations with the same row count.
   * @param {number} [ncomp] Number of components, defaulting to the smaller of the predictor count and available degrees.
   * @param {Object} [options] Set Intercept to false to fit without column centering.
   * @returns {Object} Predictor and response loadings, scores, coefficients, explained variance, and fit statistics.
   */
  plsregress(X, Y, ncomp, options = {}) {
    const { env, lang } = this.jsl.inter;
    if(ncomp && typeof ncomp === 'object') [ncomp, options] = [undefined, ncomp];
    const { Intercept = true } = options;
    const x = this._observationMatrix(X), y = this._observationMatrix(Y);
    const max_components = Math.min(x.columns, x.rows - Number(Intercept));
    const count = ncomp ?? max_components;
    if(typeof Intercept !== 'boolean' || x.rows !== y.rows || !x.columns || !y.columns ||
        !Number.isInteger(count) || count < 1 || count > max_components ||
        x.values.some(value => !Number.isFinite(value)) || y.values.some(value => !Number.isFinite(value))) {
      throw new RangeError(lang.string(178));
    }
    const output = env.native_module.partialLeastSquares(x.values, y.values, x.rows, x.columns, y.columns, count,
      Intercept);
    let offset = 1;
    const vector = length => {
      const values = Array.from(output.subarray(offset, offset + length));
      offset += length;
      return values;
    };
    const matrix = (rows, columns) => Array.from({ length: rows }, () => vector(columns));
    const XL = matrix(x.columns, count);
    const YL = matrix(y.columns, count);
    const XS = matrix(x.rows, count);
    const YS = matrix(y.rows, count);
    const BETA = matrix(x.columns + Number(Intercept), y.columns);
    const PCTVAR = matrix(2, count);
    const MSE = matrix(2, count + 1);
    const stats = {
      W: matrix(x.columns, count),
      T2: vector(x.rows),
      Xresiduals: matrix(x.rows, x.columns),
      Yresiduals: matrix(y.rows, y.columns),
      Rank: output[0]
    };
    return { XL, YL, XS, YS, BETA, PCTVAR, MSE, stats };
  }

  /**
   * Validates and flattens a real observation matrix in row order.
   * @param {Array|TypedArray} X Observations.
   * @returns {Object} Row count, column count and values.
   */
  _observationMatrix(X) {
    const { array, lang } = this.jsl.inter;
    const shape = array._shapeND(X);
    if(!shape.length || shape.length > 2) throw new TypeError(lang.string(178));
    const [rows, columns = 1] = shape;
    const values = [];
    for(let row = 0; row < rows; row++) {
      for(let column = 0; column < columns; column++) {
        const value = shape.length === 1 ? X[row] : X[row][column];
        if(typeof value !== 'number') throw new TypeError(lang.string(178));
        values.push(value);
      }
    }
    return { rows, columns, values };
  }

  /**
   * Dispatches condensed and rectangular distance calculations through the shared WASM kernel.
   * @param {Array|TypedArray} X First observation matrix.
   * @param {Array|TypedArray|undefined} Y Optional second matrix.
   * @param {string|Function} metric Distance metric.
   * @param {*} parameter Metric-specific parameter.
   * @returns {Array|Object} Condensed distances or a rectangular result and dimensions.
   */
  _pairwiseDistances(X, Y, metric, parameter) {
    const { array, env, lang } = this.jsl.inter;
    const method = this._distanceMetric(metric);
    const left = this._observationMatrix(X);
    const right = Y === undefined ? left : this._observationMatrix(Y);
    if(left.rows > 0 && right.rows > 0 && left.columns !== right.columns) {
      throw new RangeError(lang.string(178));
    }
    const condensed = Y === undefined;
    const { columns } = left;
    const power = method === 8 ? parameter ?? 2 : 2;
    if(typeof power !== 'number' || !(power > 0)) throw new RangeError(lang.string(178));
    let distances = [];
    if(method === -1 && left.rows && right.rows) {
      const candidates = Array.from({ length: right.rows }, (_, row) =>
        right.values.slice(row * columns, (row + 1) * columns));
      for(let row = 0; row < left.rows; row++) {
        const others = condensed ? candidates.slice(row + 1) : candidates;
        if(!others.length) continue;
        const values = metric(left.values.slice(row * columns, (row + 1) * columns), others.map(candidate => candidate.slice()));
        if(!array._isNDSequence(values) || values.length !== others.length ||
            values.some(value => typeof value !== 'number')) throw new RangeError(lang.string(178));
        for(const value of values) distances.push(value);
      }
    } else if(left.rows && right.rows && (!condensed || left.rows > 1)) {
      const extra = this._distanceParameter(left, method, parameter);
      const settings = method === 10 ? this._observationMatrix(extra).values : extra;
      distances = env.native_module.pairwiseDistances(left.values, condensed ? undefined : right.values,
        left.rows, right.rows, columns, method, power, settings);
    }
    return condensed ? distances : { rows: left.rows, columns: right.rows, distances };
  }

  /**
   * Resolves the shared numeric metric identifier or identifies a custom callback.
   * @param {string|Function} metric Requested distance.
   * @returns {number} Numeric identifier or -1 for a custom callback.
   */
  _distanceMetric(metric) {
    if(typeof metric === 'function') return -1;
    const metrics = ['euclidean', 'squaredeuclidean', 'cityblock', 'chebychev', 'cosine', 'correlation',
      'hamming', 'jaccard', 'minkowski', 'seuclidean', 'mahalanobis', 'spearman'];
    const method = typeof metric === 'string' ? metrics.indexOf(metric.toLowerCase()) : -1;
    if(method < 0) throw new RangeError(this.jsl.inter.lang.string(178));
    return method;
  }

  /**
   * Resolves distance scales or covariance from the reference observations.
   * @param {Object} reference Flattened reference matrix and shape.
   * @param {number} method Numeric metric identifier.
   * @param {*} parameter Explicit metric parameter.
   * @returns {Array} Coordinate scales, covariance, or an empty parameter list.
   */
  _distanceParameter(reference, method, parameter) {
    const { array, env, lang } = this.jsl.inter;
    const { values, rows, columns } = reference;
    if(method === 9) {
      if(parameter === undefined) {
        return Array.from({ length: columns }, (_, column) => {
          const sample = Array.from({ length: rows }, (_, row) => values[row * columns + column]);
          return env.native_module.descriptive(sample, 3, 0, true)[1];
        });
      }
      if(!array._isNDSequence(parameter) || parameter.length !== columns ||
          parameter.some(value => !Number.isFinite(value) || value < 0)) throw new RangeError(lang.string(178));
      return Array.from(parameter);
    }
    if(method === 10) {
      if(parameter === undefined) {
        const sample = Array.from({ length: rows }, (_, row) => values.slice(row * columns, (row + 1) * columns));
        parameter = rows > 1 ? this.cov(sample, 0, 'omitrows') : 0;
      }
      if(columns === 1 && typeof parameter === 'number') parameter = [[parameter]];
      const shape = array._shapeND(parameter);
      if(shape.length !== 2 || shape[0] !== columns || shape[1] !== columns) throw new RangeError(lang.string(178));
      return parameter;
    }
    return [];
  }

  /**
   * Applies a shared WASM reduction to slices of a rectangular array.
   * @param {*} X Data.
   * @param {number|Array|TypedArray|string} dim Axes or all.
   * @param {number} operation Native operation.
   * @param {number} flag Bias or normalization flag.
   * @param {string} missing Missing-data policy.
   * @param {boolean} [quartiles=false] Return the first and third quartiles with the interquartile range.
   * @returns {Array} Reduced values or standardization statistics.
   */
  _reduceStatistic(X, dim, operation, flag, missing, quartiles = false) {
    const { array, env, lang } = this.jsl.inter;
    const shape = array._shapeND(X);
    const shape_axes = shape.map((_, index) => index);
    const default_axis = Math.max(0, shape.findIndex(size => size !== 1));
    let dimensions;
    if(dim === 'all') dimensions = shape_axes.map(axis => axis + 1);
    else if(dim === undefined) dimensions = [default_axis + 1];
    else dimensions = array._isNDSequence(dim) ? Array.from(dim) : [dim];
    if((flag !== 0 && flag !== 1) || !['omitnan', 'includenan'].includes(missing) ||
        (dim !== 'all' && !dimensions.length) || new Set(dimensions).size !== dimensions.length ||
        dimensions.some(axis => !Number.isSafeInteger(axis) || axis < 1)) {
      throw new RangeError(lang.string(178));
    }
    const selected = new Set(dimensions.map(axis => axis - 1));
    const axes = shape_axes.filter(axis => selected.has(axis));
    const kept = shape_axes.filter(axis => !selected.has(axis));
    const kept_shape = kept.map(axis => shape[axis]);
    const count = array._countND(axes.map(axis => shape[axis]));
    const slices = array._buildND(kept_shape, index => {
      const element = Array(shape.length).fill(0);
      kept.forEach((axis, i) => { element[axis] = index[i]; });
      const values = Array.from({ length: count }, (_, offset) => {
        for(const axis of axes) {
          element[axis] = offset % shape[axis];
          offset = Math.floor(offset / shape[axis]);
        }
        const value = array._readND(X, element, shape.length);
        if(typeof value !== 'number') throw new TypeError(lang.string(178));
        return value;
      });
      return env.native_module.descriptive(values, operation, flag, missing === 'omitnan');
    });
    const scalar_result = !kept.length || (axes.length && shape.length <= 2 && kept_shape.every(size => size === 1));
    const result_shape = scalar_result ? [] :
      (shape.length > 2 ? shape.map((size, axis) => selected.has(axis) ? 1 : size) : kept_shape);
    const sliceAt = index => array._readND(slices, index, kept.length);
    const measure = channel => array._buildND(result_shape, index => {
      const at = scalar_result ? kept.map(() => 0) : (shape.length > 2 ? kept.map(axis => index[axis]) : index);
      return sliceAt(at)[channel];
    });
    if(quartiles) {
      const first_axis = axes[0] ?? shape.length;
      const quartile_shape = shape.map((size, axis) => selected.has(axis) ? 1 : size);
      quartile_shape[first_axis] = 2;
      const bounds = array._buildND(quartile_shape, index => sliceAt(kept.map(axis => index[axis]))[index[first_axis] + 1]);
      return [measure(0), bounds];
    }
    if(operation !== 3) return [measure(0)];
    const scores = array._buildND(shape, index => {
      const offset = axes.reduceRight((position, axis) => position * shape[axis] + index[axis], 0);
      return sliceAt(kept.map(axis => index[axis]))[offset + 2];
    });
    return [measure(0), measure(1), scores];
  }

  /**
   * Prepares covariance/correlation input in column-major observation order.
   * @param {*} X Data.
   * @param {*} Y Optional second variable.
   * @param {number} flag Normalization flag.
   * @param {string} policy Missing rows mode.
   * @param {boolean} correlation Whether to calculate Pearson coefficients.
   * @param {number} [alpha=0] Positive significance level requests correlation inference outputs.
   * @returns {number|Array} Association matrix or scalar.
   */
  _columnAssociation(X, Y, flag, policy, correlation, alpha = 0) {
    const { array, env, lang } = this.jsl.inter;
    const modes = correlation ? ['all', 'complete', 'pairwise'] : ['includenan', 'omitrows', 'partialrows'];
    if((flag !== 0 && flag !== 1) || !modes.includes(policy)) throw new RangeError(lang.string(178));
    const collect = value => {
      const values = [];
      const shape = array._shapeND(value);
      if(shape.length > 2 && Y === undefined) throw new RangeError(lang.string(178));
      const coordinates = Array(shape.length);
      const visit = (axis) => {
        if(axis < 0) {
          const entry = array._readND(value, coordinates, shape.length);
          if(typeof entry !== 'number' && !array._isComplex(entry)) throw new TypeError(lang.string(178));
          values.push(entry);
        } else {
          for(let index = 0; index < shape[axis]; index++) {
            coordinates[axis] = index;
            visit(axis - 1);
          }
        }
      };
      visit(shape.length - 1);
      return { values, shape };
    };
    const { values, shape } = collect(X);
    let columns = shape.length === 2 && shape[0] !== 1 ? shape[1] : 1;
    if(Y !== undefined) {
      const right = collect(Y).values;
      if(right.length !== values.length) throw new RangeError(lang.string(178));
      for(const value of right) values.push(value);
      columns = 2;
    }
    if(!columns) return alpha ? [[], [], [], []] : [];
    const complex = values.some(value => typeof value !== 'number');
    const real = complex ? values.map(value => typeof value === 'number' ? value : value.re) : values;
    const imaginary = complex ? values.map(value => typeof value === 'number' ? 0 : value.im) : undefined;
    let result = env.native_module.columnAssociation(real, real.length / columns, columns,
      correlation, flag, modes.indexOf(policy), alpha, imaginary);
    if(alpha) return columns === 1 ? result.map(matrix => matrix[0][0]) : result;
    if(complex) {
      const [re, im] = result;
      result = re.map((row, i) => row.map((value, j) => im[i][j] === 0 ? value : env.math.complex(value, im[i][j])));
    }
    return columns === 1 ? result[0][0] : result;
  }

  /**
   * Performs linear interpolation on a set of data points.
   * @param {Array} x The x-values of the data points.
   * @param {Array} y The y-values of the data points, corresponding to each x-value.
   * @param {Number|Array} xq The x-value(s) for which to interpolate a y-value.
   * @param {String} mode The mode of interpolation. Use 'extrap' for extrapolation.
   * @returns {Number|Array} The interpolated y-value(s) at xq.
   */
  interp(x, y, xq, mode = 'none') {
    const indexed_samples = Array.isArray(x) || (ArrayBuffer.isView(x) && typeof x.every === 'function');
    const ordered = Array.isArray(xq) && xq.length > 1 && indexed_samples &&
      x.every((value, index) => Number.isFinite(value) && (!index || value >= x[index - 1]));
    let after_start, before_end;
    const adjacent = (edge, direction) => {
      let neighbor = -1, distance = Infinity;
      for(let i = 0; i < x.length; i++) {
        const offset = direction * (x[i] - x[edge]);
        if(offset > 0 && (neighbor < 0 || offset < distance || (direction < 0 && offset === distance))) {
          neighbor = i;
          distance = offset;
        }
      }
      return neighbor;
    };
    const interpolate = (xqi) => {
      let left = -1, right = x.length;
      if(ordered && typeof xqi === 'number') {
        // Find the first greater sample. The preceding sample is the last exact match.
        let lo = 0, hi = x.length;
        while(lo < hi) {
          const mid = Math.floor((lo + hi) / 2);
          if(x[mid] <= xqi) lo = mid + 1;
          else hi = mid;
        }
        right = lo;
        left = lo - 1;
        if(left >= 0 && x[left] === xqi) return y[left];
      } else {
        const exact = x.lastIndexOf(xqi);
        if(exact >= 0) return y[exact];
        let x1 = null, x2 = null;
        for(const v of x) {
          if(v < xqi && (x1 === null || v > x1)) x1 = v;
          if(v > xqi && (x2 === null || v < x2)) x2 = v;
        }
        if(x1 !== null) left = x.lastIndexOf(x1);
        if(x2 !== null) right = x.indexOf(x2);
      }

      // Use the nearest distinct pair only when the query lies outside the samples.
      if(mode === 'extrap' && (left < 0 || right === x.length)) {
        const lower = left < 0;
        const edge = lower ? right : left;
        if(edge === x.length) return NaN;
        const neighbor = lower ? (after_start ??= adjacent(edge, 1)) : (before_end ??= adjacent(edge, -1));
        if(neighbor < 0) return NaN;
        const gradient = (y[neighbor] - y[edge]) / (x[neighbor] - x[edge]);
        return y[edge] + (xqi - x[edge]) * gradient;
      }

      // Interpolate between x1 and x2
      if(left >= 0 && right < x.length) {
        const x1 = x[left], x2 = x[right];
        const span = x2 - x1;
        const y1 = y[left], y2 = y[right];
        const change = y2 - y1;
        const offset = xqi - x1;
        const product = offset * change;
        if(Number.isFinite(span) && Number.isFinite(product) && (product !== 0 || change === 0)) {
          return y1 + product / span;
        }
        const fraction = span === Infinity ? (xqi / 2 - x1 / 2) / (x2 / 2 - x1 / 2) : offset / span;
        if(!Number.isFinite(change) && Number.isFinite(y1) && Number.isFinite(y2)) {
          return (1 - fraction) * y1 + fraction * y2;
        }
        return y1 + fraction * change;
      }

      // Return NaN if no valid interpolation point is found
      return NaN;
    };

    // If xq is an array, map over each element
    return Array.isArray(xq) ? xq.map(interpolate) : interpolate(xq);
  }

  /**
   * Computes the gradient of a 2D grid.
   * @param {Array} x - X coordinates.
   * @param {Array} y - Y coordinates.
   * @param {Array[]} z - 2D data array.
   * @param {number} [N_a=11] - Neighborhood size.
   * @returns {Array[]} Gradient components [dz_x, dz_y].
   */
  gridGradient(x, y, z, N_a = 11) {
    const rows = z.length;
    const cols = z[0]?.length ?? 0;
    const { array } = this.jsl.inter;
    const dz_x = array.zeros(rows, cols);
    const dz_y = array.zeros(rows, cols);
    const mean_x = array.zeros(rows, cols);
    const mean_y = array.zeros(rows, cols);

    const difference = (first, last, first_coordinate, last_coordinate) => {
      const distance = last_coordinate - first_coordinate;
      return Number.isFinite(distance) && distance !== 0 ? (last - first) / distance : 0;
    };
    const gradient = (previous, current, next, axis, index) => {
      if(Number.isFinite(previous) && Number.isFinite(next)) {
        return difference(previous, next, axis[index - 1], axis[index + 1]);
      }
      if(!Number.isFinite(current)) return 0;
      if(Number.isFinite(next)) return difference(current, next, axis[index], axis[index + 1]);
      if(Number.isFinite(previous)) return difference(previous, current, axis[index - 1], axis[index]);
      return 0;
    };

    for(let row = 0; row < rows; row++) {
      for(let col = 0; col < cols; col++) {
        const value = z[row][col];
        dz_x[row][col] = gradient(z[row][col - 1], value, z[row][col + 1], x, col);
        dz_y[row][col] = gradient(z[row - 1]?.[col], value, z[row + 1]?.[col], y, row);
      }
    }

    const before = Math.floor(N_a / 2);
    const after = N_a === Infinity ? Infinity : Math.ceil(N_a) - before - 1;
    const max_offset = Math.max(rows, cols) - 1;
    const whole_grid = rows > 0 && cols > 0 && before >= max_offset && after >= max_offset;
    const output_rows = whole_grid ? 1 : rows;
    const output_cols = whole_grid ? 1 : cols;
    for(let row = 0; row < output_rows; row++) {
      const first_row = Math.max(0, row - before);
      const last_row = Math.min(rows - 1, row + after);
      for(let col = 0; col < output_cols; col++) {
        const first_col = Math.max(0, col - before);
        const last_col = Math.min(cols - 1, col + after);
        let sum_x = 0, sum_y = 0, count_x = 0, count_y = 0;
        for(let neighbor_row = first_row; neighbor_row <= last_row; neighbor_row++) {
          for(let neighbor_col = first_col; neighbor_col <= last_col; neighbor_col++) {
            const gx = dz_x[neighbor_row][neighbor_col];
            const gy = dz_y[neighbor_row][neighbor_col];
            if(gx !== 0) {
              sum_x += gx;
              count_x++;
            }
            if(gy !== 0) {
              sum_y += gy;
              count_y++;
            }
          }
        }
        mean_x[row][col] = count_x ? sum_x / count_x : 0;
        mean_y[row][col] = count_y ? sum_y / count_y : 0;
      }
    }

    if(whole_grid) {
      const gx = mean_x[0][0];
      const gy = mean_y[0][0];
      for(let row = 0; row < rows; row++) {
        mean_x[row].fill(gx);
        mean_y[row].fill(gy);
      }
    }

    return [mean_x, mean_y];
  }

  /**
   * Interpolates grid data using the specified method.
   * @param {Array} x - X coordinates.
   * @param {Array} y - Y coordinates.
   * @param {Array} z - Data values.
   * @param {Array} xq - Query X coordinates in output column order.
   * @param {Array} yq - Query Y coordinates in output row order.
   * @param {string} [method="linear"] - Interpolation method.
   * @param {Object} [opts_in] - Optional settings.
   * @returns {Array[]} Interpolated grid [xq, yq, zq].
   */
  gridData(x, y, z, xq, yq, method = "linear", opts_in) {
    var opts = {
      N_a: 11,
      k_e: 0.05,
      Ngx: 5,
      Ngy: 1,
      extrap: true,
      ...opts_in
    };

    function isBetween(A, lower, upper) {
      var B = [];
      for(var i = 0; i < A.length; i += 1) {
        const value = A[i];
        if(value >= lower && value <= upper) {
          B.push(i);
        }
      }
      return B;
    }

    const partitionLimits = (queries, count) => {
      let lower = Infinity, upper = -Infinity;
      for(let index = 0; index < queries.length; index++) {
        const value = queries[index];
        if(value < lower) lower = value;
        if(value > upper) upper = value;
      }
      return this.jsl.inter.array.linspace(lower, upper, count + 1);
    };

    var q_ids = [];
    var i_ids = [];

    var limits_x = partitionLimits(xq, opts.Ngx);
    var limits_y = partitionLimits(yq, opts.Ngy);

    const y_partitions = [];
    for(let j = 0; j < opts.Ngy; j++) {
      const lower = limits_y[j];
      const upper = limits_y[j + 1];
      const padding = (upper - lower) * opts.k_e;
      y_partitions.push({ samples: isBetween(y, lower - padding, upper + padding), query: isBetween(yq, lower, upper) });
    }
    for(let i = 0; i < opts.Ngx; i++) {
      const lower = limits_x[i];
      const upper = limits_x[i + 1];
      const padding = (upper - lower) * opts.k_e;
      const samples_x = isBetween(x, lower - padding, upper + padding);
      const query_x = isBetween(xq, lower, upper);
      for(const partition of y_partitions) {
        i_ids.push(this.jsl.inter.array.arrayIntersect(samples_x, partition.samples));
        const query_indices = [];
        for(const column of query_x) {
          for(const row of partition.query) query_indices.push([column, row]);
        }
        q_ids.push(query_indices);
      }
    }

    // Interpolation
    var zq = this.jsl.inter.array.NaNs(yq.length, xq.length);
    if(method == 'nearest') {
      for(var i = 0; i < q_ids.length; i++) {
        var gc_q_ids = q_ids[i];
        var gc_i_ids = i_ids[i];
        for(var j = 0; j < gc_q_ids.length; j++) {
          const [column, row] = gc_q_ids[j];
          const query_x = xq[column];
          const query_y = yq[row];
          var L_min;
          for(var k = 0; k < gc_i_ids.length; k++) {
            var L = Math.sqrt(Math.pow(x[gc_i_ids[k]] - query_x, 2) + Math.pow(y[gc_i_ids[k]] - query_y, 2));
            if(k == 0 || L < L_min) {
              L_min = L;
              zq[row][column] = z[gc_i_ids[k]];
            }
          }
        }
      }
    } else if(method == 'linear') {
      for(var i = 0; i < q_ids.length; i++) {
        var gc_q_ids = q_ids[i];
        var gc_i_ids = i_ids[i];

        // Delaunay triangulation
        var points = [];
        for(var j = 0; j < gc_i_ids.length; j++) {
          points.push([x[gc_i_ids[j]], y[gc_i_ids[j]], z[gc_i_ids[j]]]);
        }
        var triangles = this.jsl.inter.geometry.delaunayTriangulation(points);

        // Locate point (xq, yq) in triangle and calculate zq
        for(var j = 0; j < gc_q_ids.length; j++) {
          var point = [xq[gc_q_ids[j][0]], yq[gc_q_ids[j][1]], 0];
          for(var k = 0; k < triangles.length; k++) {
            if(triangles[k].contains(point)) {
              zq[gc_q_ids[j][1]][gc_q_ids[j][0]] = triangles[k].valueAt(point);
              break;
            }
          }
        }
      }

      if(opts.extrap) {
        // Extrapolation
        var zq0 = structuredClone(zq);

        // Calculate dz/dx and dz/dy for grid
        var [dz_x, dz_y] = this.gridGradient(xq, yq, zq, opts.N_a);

        for(var i = 0; i < q_ids.length; i++) {
          var gc_q_ids = q_ids[i];

          // Find nearest point with dz/dx and dz/dy
          for(var j = 0; j < gc_q_ids.length; j++) {
            var point = [
              xq[gc_q_ids[j][0]],
              yq[gc_q_ids[j][1]],
              zq[gc_q_ids[j][1]][gc_q_ids[j][0]]
            ];
            if(this.jsl._isNaN(point[2])) {
              var L_min;
              var k_min = -1;
              for(var k = 0; k < gc_q_ids.length; k++) {
                if(!this.jsl._isNaN(zq0[gc_q_ids[k][1]][gc_q_ids[k][0]])) {
                  var L = Math.sqrt(Math.pow(point[0] - xq[gc_q_ids[k][0]], 2) +
                                   Math.pow(point[1] - yq[gc_q_ids[k][1]], 2));
                  if(k_min == -1 || L < L_min) {
                    L_min = L;
                    k_min = k;
                  }
                }
              }
              if(k_min >= 0) {
                // Calculate dz and z
                var dz_x_i = dz_x[gc_q_ids[k_min][1]][gc_q_ids[k_min][0]];
                var dz_y_i = dz_y[gc_q_ids[k_min][1]][gc_q_ids[k_min][0]];

                var dx = xq[gc_q_ids[k_min][0]] - point[0];
                var dy = yq[gc_q_ids[k_min][1]] - point[1];
                zq[gc_q_ids[j][1]][gc_q_ids[j][0]] =
                  zq[gc_q_ids[k_min][1]][gc_q_ids[k_min][0]] -
                  dx * dz_x_i - dy * dz_y_i;
              }
            }
          }
        }
      }
    } else {
      this.jsl.inter.env.error('@gridData: ' + this.jsl.inter.lang.string(235));
    }
    return [xq, yq, zq];
  }

  /**
   * Builds a rectilinear grid (xAxis, yAxis, Z[y][x]) from flattened grid arrays.
   * Ordering can be arbitrary. Values that are NaN/Inf are ignored.
   * @param {Array} xFlat - Flattened x coordinates (length N).
   * @param {Array} yFlat - Flattened y coordinates (length N).
   * @param {Array} zFlat - Flattened z values (length N).
   * @param {Object} [tolIn] - Optional tolerance settings.
   * @param {number} [tolIn.tolX] - Quantization tolerance for x axis detection.
   * @param {number} [tolIn.tolY] - Quantization tolerance for y axis detection.
   * @returns {Object} Grid object: { xAxis, yAxis, Z, m, n, filled }.
   * @throws {Error} If inputs are invalid or the detected grid is too small.
   */
  buildGridFromFlat(xFlat, yFlat, zFlat, tolIn) {
    return this._buildGridFromFlat(xFlat, yFlat, zFlat, tolIn, 0);
  }

  /**
   * Builds a grid only when the flattened samples meet the required fill ratio.
   * @param {number[]|TypedArray} xFlat Flattened X coordinates.
   * @param {number[]|TypedArray} yFlat Flattened Y coordinates.
   * @param {number[]|TypedArray} zFlat Flattened values.
   * @param {Object|undefined} tolIn Optional axis quantization tolerances.
   * @param {number} minFill Minimum fraction of cells with finite samples.
   * @returns {Object|undefined} Reconstructed grid, or undefined below the required fill ratio.
   */
  _buildGridFromFlat(xFlat, yFlat, zFlat, tolIn, minFill) {
    const obj = this;
    const N = xFlat.length;
    if(yFlat.length !== N || zFlat.length !== N) {
      throw new Error(this.jsl.inter.lang.string(267));
    }

    const isBad = (v) => obj.jsl._isNaN(v) || !Number.isFinite(v);

    function deriveTol(arr) {
      const s = [...arr].filter(v => !isBad(v)).sort((a, b) => a - b);
      let minPos = Infinity;
      for(let i = 1; i < s.length; i++) {
        const d = s[i] - s[i - 1];
        if(d > 0 && d < minPos) {
          minPos = d;
        }
      }
      if(!isFinite(minPos)) {
        return 1e-9;
      }
      return Math.max(minPos * 1e-6, 1e-12);
    }

    const tolX = (tolIn && tolIn.hasOwnProperty('tolX')) ? tolIn.tolX : deriveTol(xFlat);
    const tolY = (tolIn && tolIn.hasOwnProperty('tolY')) ? tolIn.tolY : deriveTol(yFlat);

    const kx = (v) => Math.round(v / tolX);
    const ky = (v) => Math.round(v / tolY);

    function uniqueSortedByKey(arr, keyFn) {
      const map = new Map();
      for(const v of arr) {
        if(isBad(v)) {
          continue;
        }
        const k = keyFn(v);
        if(!map.has(k)) {
          map.set(k, v);
        }
      }
      return [...map.values()].sort((a, b) => a - b);
    }

    const xAxis = uniqueSortedByKey(xFlat, kx);
    const yAxis = uniqueSortedByKey(yFlat, ky);

    const m = xAxis.length;
    const n = yAxis.length;
    if(m < 2 || n < 2) {
      throw new Error(this.jsl.inter.lang.string(268));
    }
    // Even distinct finite samples cannot fill more cells than the input contains.
    const cell_count = m * n;
    if(N / cell_count < minFill) return;

    const xIndex = new Map(xAxis.map((v, i) => [kx(v), i]));
    const yIndex = new Map(yAxis.map((v, i) => [ky(v), i]));

    const Z = Array.from({ length: n }, () => Array(m).fill(NaN));
    const filled = Array.from({ length: n }, () => Array(m).fill(false));
    let filled_count = 0;

    for(let i = 0; i < N; i++) {
      const xv = xFlat[i], yv = yFlat[i], zv = zFlat[i];
      if(isBad(xv) || isBad(yv) || isBad(zv)) {
        continue;
      }
      const xi = xIndex.get(kx(xv));
      const yi = yIndex.get(ky(yv));
      if(xi == null || yi == null) {
        continue;
      }
      Z[yi][xi] = zv;
      if(!filled[yi][xi]) filled_count++;
      filled[yi][xi] = true;
    }

    if(filled_count / cell_count < minFill) return;
    return { xAxis, yAxis, Z, m, n, filled };
  }

  /**
   * Internal shared solver for 1D roots on a rectilinear grid.
   * Supports solving either:
   * - knownAxis = 0: known x0, solve y where z(x0, y) == z0
   * - knownAxis = 1: known y0, solve x where z(x, y0) == z0
   *
   * If z is a flat array, the function tries to rebuild a grid automatically.
   * Returns an array of solutions (can be empty or multiple).
   *
   * @param {Array} x - X axis (grid) OR flattened x coordinates.
   * @param {Array} y - Y axis (grid) OR flattened y coordinates.
   * @param {Array|Array[]} z - Z grid (2D) OR flattened z values.
   * @param {number} knownAxis - 0 => known x0 (solve y), 1 => known y0 (solve x).
   * @param {number} known0 - Known axis value (x0 if knownAxis=0, y0 if knownAxis=1).
   * @param {number} z0 - Target z value.
   * @param {Object} [opts] - Optional settings.
   * @param {boolean} [opts.extrap=false] - Allow known0 outside known-axis range by clamping to edge.
   * @param {number} [opts.eps=1e-12] - Tolerance for root detection.
   * @param {Object} [opts.tolIn] - Optional tolerances for grid rebuild (passed to buildGridFromFlat).
   * @param {number} [opts.minFill=0.98] - Minimum filled ratio to accept as grid.
   * @param {boolean} [opts.allowMissing=false] - If true, allow lower fill ratio.
   * @param {number} [opts.minFillIfMissing=0.50] - Minimum filled ratio when allowMissing is true.
   * @returns {Array} Array of solutions (y values if knownAxis=0, x values if knownAxis=1).
   */
  _gridSolve1D(x, y, z, knownAxis, known0, z0, opts = {}) {
    const obj = this;

    const eps = (opts.eps ?? 1e-12);
    const extrap = !!opts.extrap;

    const minFill = (opts.minFill ?? 0.98);
    const allowMissing = !!opts.allowMissing;
    const minFillIfMissing = (opts.minFillIfMissing ?? 0.50);

    // Normalize to (xAxis, yAxis, Z2D)
    let xAxis, yAxis, Z;

    const first_row = z[0];
    const zIs2D = Array.isArray(z) && (Array.isArray(first_row) ||
      (ArrayBuffer.isView(first_row) && typeof first_row.length === 'number'));

    if(zIs2D) {
      xAxis = x;
      yAxis = y;
      Z = z;
    } else {
      const required = allowMissing ? minFillIfMissing : minFill;
      const g = obj._buildGridFromFlat(x, y, z, opts.tolIn, required);
      if(!g) return [];
      xAxis = g.xAxis;
      yAxis = g.yAxis;
      Z = g.Z;
    }

    const n = Z.length;
    const m = Z[0].length;
    if(m < 2 || n < 2) {
      return [];
    }

    const knownAxisArr = (knownAxis === 0) ? xAxis : yAxis;
    const solveAxisArr = (knownAxis === 0) ? yAxis : xAxis;

    const knownLen = knownAxisArr.length;
    const solveLen = solveAxisArr.length;

    // Find bracketing indices k0, k1=k0+1 along known axis
    const first = knownAxisArr[0];
    const last = knownAxisArr[knownLen - 1];
    let k0 = -1;
    let t;
    if(known0 <= first) {
      if(!extrap && known0 < first) {
        return [];
      }
      k0 = 0;
      t = 0;
    } else if(known0 >= last) {
      if(!extrap && known0 > last) {
        return [];
      }
      k0 = knownLen - 2;
      t = 1;
    } else {
      // binary search
      let lo = 0, hi = knownLen - 2;
      while(lo <= hi) {
        const mid = (lo + hi) >> 1;
        if(knownAxisArr[mid] <= known0 && known0 <= knownAxisArr[mid + 1]) {
          k0 = mid;
          break;
        }
        if(known0 < knownAxisArr[mid]) {
          hi = mid - 1;
        } else {
          lo = mid + 1;
        }
      }
      if(k0 < 0) {
        return [];
      }
    }

    const k1 = k0 + 1;
    const d = knownAxisArr[k1] - knownAxisArr[k0];
    t ??= d !== 0 ? (known0 - knownAxisArr[k0]) / d : 0;

    function isBad(v) {
      return obj.jsl._isNaN(v) || !Number.isFinite(v);
    }
    function isFiniteNumber(v) {
      return (typeof v === "number") && isFinite(v) && !Number.isNaN(v);
    }

    // Build zslice(solveAxis) at known0
    const zslice = new Array(solveLen);

    if(knownAxis === 0) {
      // known x -> slice over y: zslice[j] from Z[j][k0..k1]
      for(let j = 0; j < solveLen; j++) {
        const zA = Z[j][k0];
        const zB = Z[j][k1];

        const Abad = isBad(zA);
        const Bbad = isBad(zB);

        if(!Abad && !Bbad) {
          zslice[j] = zA + t * (zB - zA);
        } else if(!Abad)     {
          zslice[j] = zA;
        } else if(!Bbad)     {
          zslice[j] = zB;
        } else               {
          zslice[j] = NaN;
        }
      }
    } else {
      // known y -> slice over x: zslice[i] from Z[k0..k1][i]
      for(let i = 0; i < solveLen; i++) {
        const zA = Z[k0][i];
        const zB = Z[k1][i];

        const Abad = isBad(zA);
        const Bbad = isBad(zB);

        if(!Abad && !Bbad) {
          zslice[i] = zA + t * (zB - zA);
        } else if(!Abad)     {
          zslice[i] = zA;
        } else if(!Bbad)     {
          zslice[i] = zB;
        } else               {
          zslice[i] = NaN;
        }
      }
    }

    // Find crossings zslice(s) = z0
    const sols = [];
    for(let k = 0; k < solveLen; k++) {
      const a = zslice[k];
      if(!isFiniteNumber(a)) continue;
      const fa = a - z0;
      if(Math.abs(fa) <= eps) {
        sols.push(solveAxisArr[k]);
      }
      const b = zslice[k + 1];
      if(!isFiniteNumber(b)) continue;
      const fb = b - z0;

      if(fa * fb < 0) {
        const denom = (b - a);
        if(Math.abs(denom) > eps) {
          const u = (z0 - a) / denom;
          sols.push(solveAxisArr[k] + u * (solveAxisArr[k + 1] - solveAxisArr[k]));
        }
      }
    }

    // sort + dedupe
    sols.sort((p, q) => p - q);
    const out = [];
    for(let k = 0; k < sols.length; k++) {
      if(k === 0 || Math.abs(sols[k] - sols[k - 1]) > 1e-9) {
        out.push(sols[k]);
      }
    }
    return out;
  }

  /**
   * Finds y values where z(x0, y) == z0 on a rectilinear grid.
   * If z is a flat array, the function tries to rebuild a grid automatically.
   * Returns an array of solutions (can be empty or multiple).
   * @param {Array} x - X axis (grid) OR flattened x coordinates.
   * @param {Array} y - Y axis (grid) OR flattened y coordinates.
   * @param {Array|Array[]} z - Z grid (2D) OR flattened z values.
   * @param {number} x0 - Known x.
   * @param {number} z0 - Known z.
   * @param {Object} [opts] - Optional settings.
   * @param {boolean} [opts.extrap=false] - Allow x0 outside x-range by clamping to edge.
   * @param {number} [opts.eps=1e-12] - Tolerance for root detection.
   * @param {Object} [opts.tolIn] - Optional tolerances for grid rebuild (passed to buildGridFromFlat).
   * @param {number} [opts.minFill=0.98] - Minimum filled ratio to accept as grid.
   * @param {boolean} [opts.allowMissing=false] - If true, allow lower fill ratio.
   * @param {number} [opts.minFillIfMissing=0.50] - Minimum filled ratio when allowMissing is true.
   * @returns {Array} Array of y solutions.
   */
  gridSolveYforXZ(x, y, z, x0, z0, opts = {}) {
    return this._gridSolve1D(x, y, z, 0, x0, z0, opts);
  }

  /**
   * Finds x values where z(x, y0) == z0 on a rectilinear grid.
   * If z is a flat array, the function tries to rebuild a grid automatically.
   * Returns an array of solutions (can be empty or multiple).
   * @param {Array} x - X axis (grid) OR flattened x coordinates.
   * @param {Array} y - Y axis (grid) OR flattened y coordinates.
   * @param {Array|Array[]} z - Z grid (2D) OR flattened z values.
   * @param {number} y0 - Known Y.
   * @param {number} z0 - Known z.
   * @param {Object} [opts] - Optional settings.
   * @param {boolean} [opts.extrap=false] - Allow y0 outside y-range by clamping to edge.
   * @param {number} [opts.eps=1e-12] - Tolerance for root detection.
   * @param {Object} [opts.tolIn] - Optional tolerances for grid rebuild (passed to buildGridFromFlat).
   * @param {number} [opts.minFill=0.98] - Minimum filled ratio to accept as grid.
   * @param {boolean} [opts.allowMissing=false] - If true, allow lower fill ratio.
   * @param {number} [opts.minFillIfMissing=0.50] - Minimum filled ratio when allowMissing is true.
   * @returns {*}
   */
  gridSolveXforYZ(x, y, z, y0, z0, opts = {}) {
    return this._gridSolve1D(x, y, z, 1, y0, z0, opts);
  }

  /**
   * Calculates the output of a bilinear function based on input value, midpoint, and mid-value.
   * @param {number} x - The input value for the function.
   * @param {number} midPoint - The midpoint of the function where the slope changes.
   * @param {number} midValue - The value of the function at the midpoint.
   * @returns {number} The output value of the bilinear function.
   */
  bilinearFunction(x, midPoint, midValue) {
    var sign = 1;
    if(x < 0) {
      sign = -1;
    }
    x = Math.abs(x);
    if(x <= midPoint) {
      return sign * (midValue / midPoint) * x;
    } else {
      return sign * (((1 - midValue) / (1 - midPoint)) * (x - midPoint) + midValue);
    }
  }

  /**
   * Generates a random number between a specified range.
   * @param {Number} [min=0] The lower bound of the range.
   * @param {Number} [max] The upper bound of the range.
   * @returns {Number} A random number within the specified range.
   */
  random(min, max) {
    if(isNaN(Number(max))) {
      return Math.random();
    }
    if(isNaN(Number(min))) {
      min = 0;
    }
    return Math.random() * (max - min) + min;
  }

  /**
   * Generates a random integer within a specified range.
   * @param {Number} [min=0] The lower bound of the range.
   * @param {Number} [max] The upper bound of the range.
   * @returns {Number} A random integer within the specified range.
   */
  randInt(min, max) {
    if(isNaN(Number(max))) {
      return NaN;
    }
    if(isNaN(Number(min))) {
      min = 0;
    }
    return Math.floor(Math.random() * (max - min + 1) + min);
  }

  /**
   * Computes the arc cosine of x, with the result in degrees.
   * @param {Number} x The value to compute the arc cosine for.
   * @returns {Number} The arc cosine of x in degrees.
   */
  acosd(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.acos(x), this.r2d);
  }

  /**
   * Computes the arc cotangent of x, with the result in degrees.
   * @param {Number} x The value to compute the arc cotangent for.
   * @returns {Number} The arc cotangent of x in degrees.
   */
  acotd(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.acot(x), this.r2d);
  }

  /**
   * Computes the arc cosecant of x, with the result in degrees.
   * @param {Number} x The value to compute the arc cosecant for.
   * @returns {Number} The arc cosecant of x in degrees.
   */
  acscd(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.acsc(x), this.r2d);
  }

  /**
   * Computes the arc secant of x, with the result in degrees.
   * @param {Number} x The value to compute the arc secant for.
   * @returns {Number} The arc secant of x in degrees.
   */
  asecd(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.asec(x), this.r2d);
  }

  /**
   * Computes the arc sine of x, with the result in degrees.
   * @param {Number} x The value to compute the arc sine for.
   * @returns {Number} The arc sine of x in degrees.
   */
  asind(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.asin(x), this.r2d);
  }

  /**
   * Computes the arc tangent of x, with the result in degrees.
   * @param {Number} x The value to compute the arc tangent for.
   * @returns {Number} The arc tangent of x in degrees.
   */
  atand(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.atan(x), this.r2d);
  }

  /**
   * Computes the arc tangent of the quotient of its arguments, with the result in degrees.
   * @param {Number} y The y coordinate.
   * @param {Number} x The x coordinate.
   * @returns {Number} The arc tangent of y/x in degrees.
   */
  atan2d(y, x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.atan2(y, x), this.r2d);
  }

  /**
   * Computes the cosine of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The cosine of x in degrees.
   */
  cosd(x) {
    return this.jsl.inter.env.math.cos(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the cotangent of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The cotangent of x.
   */
  cotd(x) {
    return this.jsl.inter.env.math.cot(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the cosecant of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The cosecant of x.
   */
  cscd(x) {
    return this.jsl.inter.env.math.csc(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the secant of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The secant of x.
   */
  secd(x) {
    return this.jsl.inter.env.math.sec(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the sine of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The sine of x.
   */
  sind(x) {
    return this.jsl.inter.env.math.sin(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the tangent of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The tangent of x.
   */
  tand(x) {
    return this.jsl.inter.env.math.tan(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the characteristic polynomial of a matrix or the polynomial from roots.
   * @param {Array} A - If `A` is a matrix (2D array), computes its characteristic polynomial.
   * If `A` is an array of roots, computes the polynomial with those roots.
   * @returns {Array} - Coefficients of the resulting polynomial.
   */
  poly(A) {
    if(Array.isArray(A[0]) || A[0]?.length) {
      return this.charpoly(A);
    }

    const p = [1];

    for(const root of A) {
      p.push(0);
      // Update from the constant term so each product uses the previous coefficients.
      for(let i = p.length - 1; i > 0; i--) {
        p[i] -= p[i - 1] * root;
      }
    }

    return p;
  }

  /**
   * Fits a polynomial of degree n to the given data points and returns the coefficients (highest degree first).
   * @param {number[]} x - The array of x-values.
   * @param {number[]} y - The array of y-values corresponding to each x-value.
   * @param {number|number[]} n - Polynomial degree or the powers to fit.
   * @returns {number[]} Coefficients in descending degree order, or reverse order of the supplied powers.
   */
  polyfit(x, y, n) {
    const { env, lang } = this.jsl.inter;
    const samples = this._statVector(x), response = this._statVector(y);
    if(samples.length !== response.length || response.some(value => !Number.isFinite(value))) {
      throw new RangeError(lang.string(178));
    }
    const powers = Array.isArray(n) ? this._statVector(n) :
      Number.isSafeInteger(n) && n >= 0 && n < samples.length ? Array.from({ length: n + 1 }, (_, k) => k) : [];
    const terms = powers.length;
    if(!terms || terms > samples.length || powers.some(value => !Number.isFinite(value)) ||
        samples.some(value => !Number.isFinite(value))) {
      throw new RangeError(lang.string(178));
    }
    const design = samples.flatMap(value => powers.map(power => value ** power));
    if(design.some(value => !Number.isFinite(value))) throw new RangeError(lang.string(178));
    const model = env.native_module.linearModel(design, response, samples.length, terms, false);
    if(model[0] !== terms) throw new RangeError(/* lang-fixed */ 'The polynomial fit does not have full rank.');
    const scale = model[2];
    return Array.from({ length: terms }, (_, i) => {
      const term = terms - 1 - i;
      return model[7 + term] / model[7 + terms + term] * scale;
    });
  }

  /**
   * Evaluates a polynomial with given coefficients at specified x-values.
   * @param {number[]} p - The coefficients of the polynomial in descending order.
   * @param {number[]} x_in - The array of x-values at which to evaluate the polynomial.
   * @returns {number[]} The resulting y-values after evaluating the polynomial at x_in.
   */
  polyval(p, x_in) {
    const count = x_in.length;
    const y_out = [];
    y_out.length = count;
    if(!count) return y_out;
    const coefficients = p.length;
    if(coefficients <= 1) return y_out.fill(p[0]);

    for(let k = 0; k < count; k++) {
      const x = x_in[k];
      let y = p[0];
      for(let i = 1; i < coefficients; i++) {
        y = y * x + p[i];
      }
      y_out[k] = y;
    }
    return y_out;
  }

  /**
   * Computes the roots of a polynomial with the given coefficients.
   * @param {number[]} p - Array of polynomial coefficients, ordered from highest degree to constant term.
   * @returns {number[]} Array of roots (real or complex) of the polynomial.
   */
  roots(p) {
    return this.jsl.inter.env.native_module.roots(p);
  }

  /**
   * Generates a string representation of a polynomial based on the provided coefficients and options.
   * @param {number[]} p - An array of polynomial coefficients, ordered from highest degree to constant term.
   * @param {Object} [opts] - Optional settings for the polynomial string.
   * @param {string} [opts.x_symbol='x'] - The symbol to use for the variable x.
   * @param {string} [opts.y_symbol='y'] - The symbol to use for the variable y.
   * @param {number} [opts.precision=7] - The number of decimal places for coefficients.
   * @param {string} [opts.lang] - The language format for the output ('tex', 'c', etc.).
   * @returns {string} The formatted polynomial string.
   */
  polystr(p, opts) {
    let degree = p.length - 1;
    let x_symbol = 'x';
    let y_symbol = 'y';
    let precision = 7;
    let lang;
    if(opts) {
      if(opts.hasOwnProperty('x_symbol')) {
        x_symbol = opts.x_symbol;
      }
      if(opts.hasOwnProperty('y_symbol')) {
        y_symbol = opts.y_symbol;
      }
      if(opts.hasOwnProperty('precision')) {
        precision = opts.precision;
      }
      if(opts.hasOwnProperty('lang')) {
        lang = opts.lang;
      }
    }
    let str = y_symbol + ' = ';

    for(let i = 0; i < p.length; i++) {
      let current_power = degree - i;
      let coef = p[i];

      // Skip terms with zero coefficient
      if(coef === 0) {
        continue;
      }

      // Handle the sign
      let sign_str = '';
      if(coef > 0 && i !== 0) {
        sign_str = ' + ';
      } else if(coef < 0) {
        sign_str = ' - ';
        coef = -coef; // Convert to positive for display
      }

      // Form the term based on the power of x
      let term_str;
      if(current_power > 1) {
        if(lang == 'tex') {
          term_str = `${sign_str}\\num\{${coef.toExponential(precision)}\}\\, ${x_symbol}^\{${current_power}\}`;
        } else if(lang == 'c') {
          term_str = `${sign_str}${coef.toExponential(precision)}*pow(${x_symbol}, ${current_power})`;
        } else {
          term_str = `${sign_str}${coef.toExponential(precision)}*${x_symbol}^${current_power}`;
        }
      } else if(current_power === 1) {
        if(lang == 'tex') {
          term_str = `${sign_str}\\num\{${coef.toExponential(precision)}\}\\, ${x_symbol}`;
        } else {
          term_str = `${sign_str}${coef.toExponential(precision)}*${x_symbol}`;
        }

      } else {
        if(lang == 'tex') {
          term_str = `${sign_str}\\num\{${coef.toExponential(precision)}\}`;
        } else {
          term_str = `${sign_str}${coef.toExponential(precision)}`;
        }
      }

      // Append the term to the polynomial string
      str += term_str;
    }

    return str;
  }

  /**
   * Generates a C language formatted string representation of a polynomial.
   * @param {number[]} p - An array of polynomial coefficients, ordered from highest degree to constant term.
   * @param {Object} [opts] - Optional settings for the polynomial string.
   * @returns {string} The polynomial string formatted for C syntax.
   */
  polystrc(p, opts) {
    if(opts) {
      opts.lang = 'c';
    } else {
      opts = {lang: 'c'};
    }
    return this.polystr(p, opts);
  }

  /**
   * Generates a LaTeX formatted string representation of a polynomial.
   * @param {number[]} p - An array of polynomial coefficients, ordered from highest degree to constant term.
   * @param {Object} [opts] - Optional settings for the polynomial string.
   * @returns {string} The polynomial string formatted for LaTeX.
   */
  polystrtex(p, opts) {
    if(opts) {
      opts.lang = 'tex';
    } else {
      opts = {lang: 'tex'};
    }
    return this.polystr(p, opts);
  }

  /**
   * Filters out spikes in a sequence by replacing sudden large changes with the previous value.
   * @param {number[]} x - The input sequence of numbers.
   * @param {number} dx_max - The maximum allowed difference between consecutive elements before considering it a spike.
   * @param {number} n - The maximum number of consecutive spikes to correct.
   * @returns {number[]} The filtered sequence with spikes removed.
   */
  spikeFilter(x, dx_max, n) {
    var c = 0;
    if(x.length > 1) {
      for(var i = 1; i < x.length; i++) {
        if(Math.abs(x[i] - x[i - 1]) > dx_max && c < n) {
          c = c + 1;
          x[i] = x[i - 1];
        } else {
          c = 0;
        }
      }
    }
    return x;
  }

  /**
   * Calculates the magnitude (absolute value) of a complex number or a real number.
   *
   * @param {number|Object} num - A real number or an object with 'real' and 'imag' properties.
   * @returns {number} The magnitude of the number.
   */
  magnitude(num) {
    if(typeof num === 'object' && num.real !== undefined && num.imag !== undefined) {
      return Math.hypot(num.real, num.imag);
    } else {
      return Math.abs(num);
    }
  }

  /**
   * Compares two numbers (real or complex) according to Octave's rules.
   *
   * @param {number|Object} a - First number to compare.
   * @param {number|Object} b - Second number to compare.
   * @returns {number} -1 if a < b, 1 if a > b, 0 if equal.
   */
  compareComplex(a, b) {
    const mag_A = this.magnitude(a);
    const mag_B = this.magnitude(b);

    if(mag_A < mag_B) {
      return -1;
    }
    if(mag_A > mag_B) {
      return 1;
    }

    // Magnitudes are equal; compare real parts
    const real_A = (typeof a === 'object') ? a.real : a;
    const real_B = (typeof b === 'object') ? b.real : b;

    if(real_A < real_B) {
      return -1;
    }
    if(real_A > real_B) {
      return 1;
    }

    // Real parts are equal; compare imaginary parts
    const imag_A = (typeof a === 'object') ? a.imag : 0;
    const imag_B = (typeof b === 'object') ? b.imag : 0;

    if(imag_A < imag_B) {
      return -1;
    }
    if(imag_A > imag_B) {
      return 1;
    }

    // Numbers are equal
    return 0;
  }

  /**
   * Finds the minimum value in an array of numbers, which can include both real numbers and complex numbers.
   * Complex numbers are represented as objects with 'real' and 'imag' properties.
   * When complex values are present, the comparison follows Octave's rules:
   * 1. Compare magnitudes (absolute values) of the numbers.
   * 2. If magnitudes are equal, compare real parts.
   * 3. If real parts are equal, compare imaginary parts.
   *
   * @param {Array<number|Object>} arr - An array of numbers or complex number objects.
   * @returns {number|Object} The minimum value found in the array.
   * @throws {TypeError} If the input is not an array.
   */
  min(arr) {
    return this._extreme(arr, 'min', -1);
  }

  /**
   * Finds the maximum value in an array of numbers, which can include both real numbers and complex numbers.
   * Complex numbers are represented as objects with 'real' and 'imag' properties.
   * When complex values are present, the comparison follows Octave's rules:
   * 1. Compare magnitudes (absolute values) of the numbers.
   * 2. If magnitudes are equal, compare real parts.
   * 3. If real parts are equal, compare imaginary parts.
   *
   * @param {Array<number|Object>} arr - An array of numbers or complex number objects.
   * @returns {number|Object} The maximum value found in the array.
   * @throws {TypeError} If the input is not an array.
   */
  max(arr) {
    return this._extreme(arr, 'max', 1);
  }

  /**
   * Clamps a value to the inclusive range [a, b].
   * Assumes a <= b.
   *
   * @param {number} v - The value to clamp.
   * @param {number} a - The lower bound.
   * @param {number} b - The upper bound.
   * @returns {number} The clamped value.
   */
  clamp(v, a, b) {
    return Math.min(b, Math.max(a, v));
  }

  /**
   * Extracts the real part of a number or an array of numbers.
   * Handles mixed inputs containing both real numbers and complex numbers.
   *
   * @param {number|Object|Array<number|Object>} input - A number, complex number object, or array thereof.
   * @returns {number|Array<number>} The real part(s) of the input.
   * @throws {TypeError} If the input is not a number, complex number object, or array.
   */
  real(input) {
    if(Array.isArray(input)) {
      return input.map((value) => this.real(value));
    } else if(typeof input === 'object' && input !== null &&
        (('real' in input) || ('imag' in input))) {
      return Number(input.real || 0);
    } else if(typeof input === 'object' && input !== null &&
        (('re' in input) || ('im' in input))) {
      return Number(input.re || 0);
    } else if(typeof input === 'number') {
      return input;
    } else {
      this.jsl.inter.env.error('@real: ' + this.jsl.inter.lang.string(192));
    }
  }

  /**
   * Extracts the imaginary part of a number or an array of numbers.
   * Handles mixed inputs containing both real numbers and complex numbers.
   *
   * @param {number|Object|Array<number|Object>} input - A number, complex number object, or array thereof.
   * @returns {number|Array<number>} The imaginary part(s) of the input.
   * @throws {TypeError} If the input is not a number, complex number object, or array.
   */
  imag(input) {
    if(Array.isArray(input)) {
      return input.map((value) => this.imag(value));
    } else if(typeof input === 'object' && input !== null &&
        (('real' in input) || ('imag' in input))) {
      return Number(input.imag || 0);
    } else if(typeof input === 'object' && input !== null &&
        (('re' in input) || ('im' in input))) {
      return Number(input.im || 0);
    } else if(typeof input === 'number') {
      return 0;
    } else {
      this.jsl.inter.env.error('@imag: ' + this.jsl.inter.lang.string(192));
    }
    return false;
  }

  /**
   * Performs cumulative trapezoidal integration on the provided data.
   * @param {...any} args - Arguments required for cumulative trapezoidal integration.
   * @returns {any} The result of the cumulative trapezoidal integration.
   */
  cumtrapz(...args) {
    return this.jsl.inter.env.native_module.cumtrapz(...args);
  }

  /**
   * Performs trapezoidal integration on the provided data.
   * @param {...any} args - Arguments required for trapezoidal integration.
   * @returns {any} The result of the trapezoidal integration.
   */
  trapz(...args) {
    return this.jsl.inter.env.native_module.trapz(...args);
  }

  /**
   * Compute the mean squared error (MSE) between two arrays.
   * @param {Array<number>} A - The first array.
   * @param {Array<number>} B - The second array.
   * @returns {number} - The mean squared error between A and B.
   * @throws {Error} - If A and B have different lengths or are not arrays.
   */
  mse(A, B) {
    if(!Array.isArray(A) || !Array.isArray(B)) {
      throw new Error(this.jsl.inter.lang.string(269));
    }

    if(A.length !== B.length) {
      throw new Error(this.jsl.inter.lang.string(270));
    }

    const n = A.length;
    const mse = A.reduce((sum, a, i) => {
      const diff = a - B[i];
      return sum + diff * diff;
    }, 0) / n;

    return mse;
  }

  /**
   * Calculates the coefficients of the characteristic polynomial of a square matrix.
   * @param {number[][]} matrix - A square matrix (2D array) for which the characteristic polynomial is computed.
   * @returns {number[]} - An array of coefficients of the characteristic polynomial.
   * @throws {Error} - Throws an error if the input is not a square matrix or has less than 2 rows/columns.
   */
  charpoly(matrix) {
    const n = matrix.length;
    if(!n) {
      throw new Error(this.jsl.inter.lang.string(271));
    }
    for(const row of matrix) {
      if(row?.length !== n) {
        throw new Error(this.jsl.inter.lang.string(271));
      }
    }

    if(n == 1) {
      return [1, -matrix[0][0]];
    }

    let p = this.jsl.inter.array.ones(n + 1);
    let a1 = [...matrix];
    for(let k = 2; k <= n; k++) {
      p[k - 1] = -1 * this.jsl.inter.env.math.sum(this.jsl.inter.env.math.diag(a1)) / (k - 1);
      a1 = this.jsl.inter.env.math.multiply(matrix, this.jsl.inter.array.plus(a1,
        this.jsl.inter.env.math.multiply(p[k - 1],
          this.jsl.inter.env.math.diag(this.jsl.inter.array.ones(n)))));
    }

    p[n] = -1 * this.jsl.inter.env.math.sum(this.jsl.inter.env.math.diag(a1)) / n;

    return p;
  }

  /**
   * Reduces mixed real and complex values using the selected ordering direction.
   * @param {Array} arr Input values.
   * @param {string} operation Numerical backend operation.
   * @param {number} direction Comparison direction.
   * @returns {*} Selected extreme value.
   */
  _extreme(arr, operation, direction) {
    if(!Array.isArray(arr)) {
      this.jsl.inter.env.error('@' + operation + ': ' + this.jsl.inter.lang.string(190));
      return;
    }
    const real_numbers = [];
    let extreme = null;
    for(const num of arr) {
      if(num == null) continue;
      if(typeof num === 'object' && num.real !== undefined && num.imag !== undefined) {
        if(!isNaN(num.real) && !isNaN(num.imag) &&
            (extreme === null || this.compareComplex(num, extreme) * direction > 0)) {
          extreme = num;
        }
      } else if(!isNaN(num)) {
        real_numbers.push(num);
      }
    }
    if(extreme === null) {
      return real_numbers.length ? this.jsl.inter.env.math[operation](real_numbers) : null;
    }
    // In a mixed array, real numbers participate in the same magnitude ordering.
    for(const num of real_numbers) {
      if(this.compareComplex(num, extreme) * direction > 0) extreme = num;
    }
    return extreme;
  }

}

exports.PRDC_JSLAB_LIB_MATH = PRDC_JSLAB_LIB_MATH;
