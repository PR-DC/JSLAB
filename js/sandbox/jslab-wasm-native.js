/**
 * @file JSLAB shared numerical WebAssembly bindings
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Constructs numerical WebAssembly modules and their lazy runtime facade.
 */
class PRDC_JSLAB_WASM_NATIVE_LOADER {

  /**
   * Creates the numerical backend from an initialized WebAssembly module.
   * @param {Object} wasm Initialized Emscripten module.
   * @returns {Object} Numerical operations.
   */
  static createNativeModule(wasm) {
    var required = ['_malloc', '_free', '_nm_roots', '_nm_trapz', '_nm_cumtrapz'];
    if(!wasm || !wasm.HEAPF64 || required.some(function(name) {
      return typeof wasm[name] !== 'function';
    })) {
      throw new Error('Numerical WebAssembly module is unavailable. Run npm run build-native-wasm.');
    }

    /**
     * Validates a real numeric array without creating an intermediate copy.
     * @param {string} name Argument name.
     * @param {*} values Input array.
     * @returns {Array<number>|TypedArray} Validated input.
     */
    function numericArray(name, values) {
      if(!Array.isArray(values) && !(ArrayBuffer.isView(values) && !(values instanceof DataView))) {
        throw new TypeError(name + ' must be a numeric array.');
      }
      for(var i = 0; i < values.length; i++) {
        if(typeof values[i] !== 'number' || !Number.isFinite(values[i])) {
          throw new TypeError(name + ' must contain finite numbers.');
        }
      }
      return values;
    }

    /**
     * Allocates temporary arrays and releases every successful allocation.
     * @param {Array<number>} lengths Buffer lengths in doubles.
     * @param {Function} operation Operation receiving buffer pointers.
     * @returns {*} Operation result.
     */
    function withBuffers(lengths, operation) {
      var pointers = [];
      try {
        lengths.forEach(function(length) {
          if(!Number.isSafeInteger(length) || length < 0 || length > 0xffffffff / Float64Array.BYTES_PER_ELEMENT) {
            throw new RangeError('WebAssembly buffer size is out of range.');
          }
          var pointer = wasm._malloc(Math.max(1, length) * Float64Array.BYTES_PER_ELEMENT);
          if(!pointer) {
            throw new RangeError('WebAssembly memory allocation failed.');
          }
          pointers.push(pointer);
        });
        return operation(pointers);
      } finally {
        pointers.forEach(function(pointer) {
          wasm._free(pointer);
        });
      }
    }

    /**
     * Validates integration arguments.
     * @param {*} y Input values.
     * @param {*} x Optional coordinates.
     */
    function integrationArguments(y, x) {
      numericArray('y', y);
      if(x !== undefined) {
        numericArray('x', x);
        if(x.length !== y.length) {
          throw new RangeError('x and y arrays must have the same length.');
        }
      }
    }

    return {
      wasm: true,
      rational: function(values, tolerance) {
        return withBuffers([values.length, values.length * 2], ([input, output]) => {
          wasm.HEAPF64.set(values, input / 8);
          if(!wasm._nm_rational(input, values.length, tolerance, output)) {
            throw new RangeError('The requested rational approximation is not representable.');
          }
          return Array.from(wasm.HEAPF64.subarray(output / 8, output / 8 + values.length * 2));
        });
      },
      pageProduct: function(left, right, rows, shared, columns, scalar_side, complex) {
        const length = rows * columns * (complex ? 2 : 1);
        return withBuffers([left.length, right.length, length], ([a, b, output]) => {
          wasm.HEAPF64.set(left, a / 8);
          wasm.HEAPF64.set(right, b / 8);
          if(!wasm._nm_page_product(a, b, rows, shared, columns, scalar_side, Number(complex), output)) {
            throw new RangeError('Invalid page multiplication dimensions.');
          }
          return wasm.HEAPF64.slice(output / 8, output / 8 + length);
        });
      },
      descriptive: function(values, operation, flag, omit_nan) {
        const count = operation === 3 ? values.length + 2 : (operation === 2 ? 3 : 1);
        return withBuffers([values.length, count], ([input, output]) => {
          wasm.HEAPF64.set(values, input / 8);
          if(!wasm._nm_descriptive(input, values.length, operation, flag, Number(omit_nan), output)) {
            throw new RangeError('Invalid descriptive statistics operation.');
          }
          return Array.from(wasm.HEAPF64.subarray(output / 8, output / 8 + count));
        });
      },
      quantiles: function(values, probabilities, method) {
        return withBuffers([values.length, probabilities.length, probabilities.length], ([input, levels, output]) => {
          wasm.HEAPF64.set(values, input / 8);
          wasm.HEAPF64.set(probabilities, levels / 8);
          wasm._nm_quantiles(input, values.length, levels, probabilities.length, method, output);
          return Array.from(wasm.HEAPF64.subarray(output / 8, output / 8 + probabilities.length));
        });
      },
      distribution: function(operation, x, a, b, upper) {
        return wasm._nm_distribution(operation, x, a, b, Number(upper));
      },
      tTest: function(x, y, center, method, tail, alpha) {
        return withBuffers([x.length, y.length, 7], ([left, right, output]) => {
          wasm.HEAPF64.set(x, left / 8);
          wasm.HEAPF64.set(y, right / 8);
          wasm._nm_t_test(left, x.length, right, y.length, center, method, tail, alpha, output);
          return Array.from(wasm.HEAPF64.subarray(output / 8, output / 8 + 7));
        });
      },
      gaussianDensity: function(values, queries, bandwidth) {
        return withBuffers([values.length], ([input]) => {
          wasm.HEAPF64.set(values, input / 8);
          return queries.map(query => wasm._nm_gaussian_density(input, values.length, query, bandwidth));
        });
      },
      rankCorrelation: function(x, y, rank, inference) {
        if(x.length < 2) return [NaN, NaN];
        return withBuffers([x.length * 2, inference ? 16 : 4], ([input, output]) => {
          wasm.HEAPF64.set(x, input / 8);
          wasm.HEAPF64.set(y, input / 8 + x.length);
          wasm._nm_rank_correlation(input, x.length, Number(rank), inference ? 0.05 : 0, output);
          return [wasm.HEAPF64[output / 8 + 1], inference ? wasm.HEAPF64[output / 8 + 5] : undefined];
        });
      },
      rescale: function(value, low, high, first, last) {
        return wasm._nm_rescale(value, low, high, first, last);
      },
      savitzkyGolay: function(values, order, weights) {
        return withBuffers([values.length, weights.length, values.length], ([input, w, output]) => {
          wasm.HEAPF64.set(values, input / 8);
          wasm.HEAPF64.set(weights, w / 8);
          if(!wasm._nm_sgolay(input, values.length, order, weights.length, w, output)) {
            throw new RangeError('Savitzky-Golay frame is numerically singular.');
          }
          return Array.from(wasm.HEAPF64.subarray(output / 8, output / 8 + values.length));
        });
      },
      decisionTree: function(x, y, columns, classes, leaf, parent, splits, features, priorities) {
        const width = 5, capacity = 2 * splits + 1;
        return withBuffers([x.length, y.length, priorities.length, capacity * width], ([a, b, p, output]) => {
          wasm.HEAPF64.set(x, a / 8);
          wasm.HEAPF64.set(y, b / 8);
          wasm.HEAPF64.set(priorities, p / 8);
          const count = wasm._nm_decision_tree(a, b, y.length, columns, classes, leaf, parent, splits, p, features, output);
          return wasm.HEAPF64.slice(output / 8, output / 8 + count * width);
        });
      },
      gaussianBayes: function(x, y, rows, columns, classes, predict) {
        const length = predict ? rows : classes * (1 + columns * 2);
        return withBuffers([x.length, y.length, length], ([a, b, output]) => {
          wasm.HEAPF64.set(x, a / 8);
          wasm.HEAPF64.set(y, b / 8);
          const run = predict ? wasm._nm_gaussian_bayes_predict : wasm._nm_gaussian_bayes_fit;
          run(a, b, rows, columns, classes, output);
          return wasm.HEAPF64.slice(output / 8, output / 8 + length);
        });
      },
      linkage: function(values, rows, method) {
        return withBuffers([values.length, (rows - 1) * 3], ([input, output]) => {
          wasm.HEAPF64.set(values, input / 8);
          wasm._nm_linkage(input, rows, method, output);
          return Array.from({ length: rows - 1 }, (_, i) =>
            Array.from(wasm.HEAPF64.subarray(output / 8 + i * 3, output / 8 + (i + 1) * 3)));
        });
      },
      roc: function(labels, scores) {
        return withBuffers([labels.length, scores.length, 1 + 3 * (labels.length + 1)], ([y, x, output]) => {
          wasm.HEAPF64.set(labels, y / 8);
          wasm.HEAPF64.set(scores, x / 8);
          const count = wasm._nm_roc(y, x, labels.length, output);
          if(!count) throw new RangeError('ROC requires both positive and negative observations.');
          return [0, 1, 2].map(col => Array.from({ length: count }, (_, i) =>
            wasm.HEAPF64[output / 8 + 1 + 3 * i + col])).concat(wasm.HEAPF64[output / 8]);
        });
      },
      columnAssociation: function(values, rows, columns, correlation, flag, missing, alpha = 0, imaginary) {
        const plane = columns ** 2;
        const inputs = imaginary ? 2 : 1;
        const outputs = (alpha ? 4 : 1) + Number(Boolean(imaginary));
        return withBuffers([values.length * inputs, plane * outputs], ([input, output]) => {
          wasm.HEAPF64.set(values, input / 8);
          const imag_ptr = imaginary ? input + values.length * Float64Array.BYTES_PER_ELEMENT : 0;
          if(imaginary) wasm.HEAPF64.set(imaginary, imag_ptr / 8);
          const status = wasm._nm_column_association(input, imag_ptr, rows, columns, Number(correlation),
            flag, missing, alpha, output);
          if(status < 0) {
            throw new RangeError(/* lang-fixed */ 'Correlation inference requires real coefficients.');
          }
          if(!status) {
            throw new RangeError('Invalid covariance or correlation dimensions.');
          }
          const matrix = offset => Array.from({ length: columns }, (_, index) => {
            const start = output / 8 + offset + index * columns;
            return Array.from(wasm.HEAPF64.subarray(start, start + columns));
          });
          if(alpha) return [matrix(0), matrix(plane), matrix(2 * plane), matrix(3 * plane)];
          return imaginary ? [matrix(0), matrix(plane)] : matrix(0);
        });
      },
      linearModel: function(values, response, rows, columns, intercept) {
        const terms = columns + Number(intercept);
        const length = 7 + 4 * terms + terms * terms + 3 * rows;
        return withBuffers([values.length, response.length, length], ([input, y, output]) => {
          wasm.HEAPF64.set(values, input / 8);
          wasm.HEAPF64.set(response, y / 8);
          if(!wasm._nm_linear_model(input, y, rows, columns, Number(intercept), output)) {
            throw new RangeError('Invalid linear regression dimensions.');
          }
          return wasm.HEAPF64.slice(output / 8, output / 8 + length);
        });
      },
      linearPrediction: function(values, rows, columns, intercept, model, degrees, interval, alpha) {
        if(!rows) return [];
        const length = rows * (interval ? 3 : 1);
        return withBuffers([values.length, model.length, length], ([input, parameters, output]) => {
          wasm.HEAPF64.set(values, input / 8);
          wasm.HEAPF64.set(model, parameters / 8);
          if(!wasm._nm_linear_prediction(input, rows, columns, Number(intercept), parameters, degrees,
              interval, alpha, output)) {
            throw new RangeError('Invalid linear prediction dimensions.');
          }
          return Array.from(wasm.HEAPF64.subarray(output / 8, output / 8 + length));
        });
      },
      kmeans: function(values, rows, columns, k, initial, random, start, empty, iterations) {
        const length = 3 + rows + k * columns + k + rows * k;
        return withBuffers([values.length, initial.length, random.length, length], ([data, seeds, draws, output]) => {
          wasm.HEAPF64.set(values, data / 8);
          wasm.HEAPF64.set(initial, seeds / 8);
          wasm.HEAPF64.set(random, draws / 8);
          if(!wasm._nm_kmeans(data, rows, columns, k, seeds, draws, start, empty, iterations, output)) {
            throw new RangeError('K-means encountered an empty cluster.');
          }
          return wasm.HEAPF64.slice(output / 8, output / 8 + length);
        });
      },
      clusteredKmeans: function(values, k) {
        return withBuffers([values.length, values.length, k], ([input, sorted, boundaries]) => {
          wasm.HEAPF64.set(values, input / 8);
          const count = wasm._nm_clustered_kmeans(input, values.length, k, sorted, boundaries);
          if(!count) throw new RangeError('Invalid number of one-dimensional clusters.');
          const clusters = [];
          let start = 0;
          for(let cluster = 0; cluster < count; cluster++) {
            const end = wasm.HEAPF64[boundaries / 8 + cluster];
            clusters.push(Array.from(wasm.HEAPF64.subarray(sorted / 8 + start, sorted / 8 + end)));
            start = end;
          }
          return clusters;
        });
      },
      partialLeastSquares: function(X, Y, rows, nx, ny, count, intercept) {
        const length = 3 + (2 * nx + ny + 2 * rows + 4) * count + (nx + Number(intercept)) * ny +
          rows * (1 + nx + ny);
        return withBuffers([X.length, Y.length, length], ([x, y, output]) => {
          wasm.HEAPF64.set(X, x / 8);
          wasm.HEAPF64.set(Y, y / 8);
          if(!wasm._nm_partial_least_squares(x, y, rows, nx, ny, count, Number(intercept), output)) {
            throw new RangeError('Invalid partial least squares dimensions.');
          }
          return wasm.HEAPF64.slice(output / 8, output / 8 + length);
        });
      },
      quaternionOperation: function(operation, left, right, weights, count, steps, width, sequence) {
        if(!count) return [];
        const length = count * width;
        return withBuffers([left.length, right.length, weights.length, length], ([a, b, t, output]) => {
          wasm.HEAPF64.set(left, a / 8);
          wasm.HEAPF64.set(right, b / 8);
          wasm.HEAPF64.set(weights, t / 8);
          if(!wasm._nm_quaternion_operation(operation, a, b, t, count, ...steps, width, sequence, output)) {
            throw new RangeError('Invalid rotation or zero quaternion.');
          }
          return Array.from({ length: count }, (_, index) => {
            const offset = output / 8 + width * index;
            return Array.from(wasm.HEAPF64.subarray(offset, offset + width));
          });
        });
      },
      pairwiseDistances: function(left, right, left_rows, right_rows, columns, metric, power, parameter = []) {
        const condensed = right === undefined;
        const length = condensed ? left_rows * (left_rows - 1) / 2 : left_rows * right_rows;
        if(!length) return [];
        return withBuffers([left.length, right?.length ?? 0, parameter.length, length], ([a, b, settings, output]) => {
          wasm.HEAPF64.set(left, a / 8);
          if(condensed) b = a;
          else wasm.HEAPF64.set(right, b / 8);
          wasm.HEAPF64.set(parameter, settings / 8);
          if(!wasm._nm_pairwise_distances(a, b, left_rows, right_rows, columns, metric, power, settings,
              Number(condensed), output)) {
            if(metric === 10) throw new RangeError(/* lang-fixed */ 'Mahalanobis distance requires a symmetric positive definite covariance matrix.');
            throw new Error('Distance calculation failed');
          }
          return Array.from(wasm.HEAPF64.subarray(output / 8, output / 8 + length));
        });
      },

      principalComponents: function(values, rows, columns, count, degrees, centered, eigen, pairwise,
          variance, weights, variable_weights) {
        const length = (columns + rows + 2) * count + columns + rows;
        return withBuffers([values.length, weights.length, variable_weights.length, length], ([input, w, vw, output]) => {
          wasm.HEAPF64.set(values, input / 8);
          wasm.HEAPF64.set(weights, w / 8);
          wasm.HEAPF64.set(variable_weights, vw / 8);
          const status = wasm._nm_principal_components(input, w, vw, rows, columns, count, degrees,
            Number(centered), Number(eigen), Number(pairwise), Number(variance), output);
          if(status === -1) throw new RangeError(/* lang-fixed */ 'Pairwise PCA requires enough observations for each variable pair.');
          if(status === -2) throw new RangeError(/* lang-fixed */ 'Pairwise covariance is not positive semidefinite.');
          if(status === -3) throw new RangeError(/* lang-fixed */ 'Variance weighting requires positive variance in every variable.');
          if(!status) {
            throw new Error('Principal component analysis failed');
          }
          return Array.from(wasm.HEAPF64.subarray(output / 8, output / 8 + length));
        });
      },

      leastSquares: function(evaluate, initial, lower, upper, residual, options, differences, typical, jacobian) {
        const n = initial.length, m = residual.length;
        const inputs = [initial, lower, upper, residual, options, differences, typical, jacobian ?? []];
        const length = n + m + 4 + (jacobian ? n * m : 0);
        return withBuffers([...inputs.map(input => input.length), length], pointers => {
          inputs.forEach((input, index) => wasm.HEAPF64.set(input, pointers[index] / 8));
          let failed = false, callback_error;
          const callback = wasm.addFunction((point, destination, derivatives) => {
            try {
              const { values, jacobian: gradient } =
                evaluate(Array.from(wasm.HEAPF64.subarray(point / 8, point / 8 + n)));
              if(values.length !== m) throw new RangeError('Least-squares residual dimensions changed.');
              if(values.some(value => !Number.isFinite(value))) return 0;
              wasm.HEAPF64.set(values, destination / 8);
              if(derivatives) wasm.HEAPF64.set(gradient, derivatives / 8);
              return 1;
            } catch(error) {
              failed = true;
              callback_error = error;
              return -1;
            }
          }, 'iiii');
          try {
            const [x, lb, ub, r, settings, steps, scale, gradient, output] = pointers;
            const status = wasm._nm_least_squares(callback, x, lb, ub, r, jacobian ? gradient : 0,
              n, m, settings, steps, scale, output);
            if(failed) throw callback_error;
            if(status === -1) throw new Error('Least-squares evaluation failed.');
            const result = Array.from(wasm.HEAPF64.subarray(output / 8, output / 8 + length));
            const summary = n + m;
            const [resnorm, iterations, funcCount, firstorderopt] = result.slice(summary, summary + 4);
            const fit = { x: result.slice(0, n), residual: result.slice(n, n + m), resnorm, exitflag: status,
              output: { iterations, funcCount, firstorderopt } };
            if(jacobian) fit.jacobian = result.slice(summary + 4);
            return fit;
          } finally {
            wasm.removeFunction(callback);
          }
        });
      },
      control: function(operation, inputs, args, length) {
        const kernel = wasm['_control_' + operation] ?? wasm['_nm_control_' + operation];
        if(typeof kernel !== 'function') {
          throw new Error('Control WebAssembly module is unavailable. Run npm run build-native-wasm.');
        }
        inputs.forEach(values => numericArray('Control input', values));
        return withBuffers([...inputs.map(values => values.length), length], pointers => {
          inputs.forEach((values, index) => wasm.HEAPF64.set(values, pointers[index] / 8));
          const output = pointers[inputs.length];
          if(!kernel(...pointers.slice(0, -1), ...args, output)) {
            throw new Error('Control calculation failed in ' + operation + '.');
          }
          return Array.from(wasm.HEAPF64.subarray(output / 8, output / 8 + length));
        });
      },
      minDisksDistance3D: function(O1, n1, r1, O2, n2, r2) {
        [O1, n1, O2, n2].forEach(function(vector) {
          numericArray('Disk vector', vector);
          if(vector.length !== 3) {
            throw new RangeError('Disk vectors must have three components.');
          }
        });
        if(typeof r1 !== 'number' || !Number.isFinite(r1) || r1 < 0 ||
            typeof r2 !== 'number' || !Number.isFinite(r2) || r2 < 0) {
          throw new RangeError('Disk radii must be finite nonnegative numbers.');
        }
        if(typeof wasm._nm_min_disks_distance_3d !== 'function') {
          throw new Error('Disk distance backend is unavailable. Run npm run build-native-wasm.');
        }
        return withBuffers([14, 9], function(pointers) {
          wasm.HEAPF64.set([...O1, ...n1, r1, ...O2, ...n2, r2], pointers[0] / 8);
          var status = wasm._nm_min_disks_distance_3d(pointers[0], pointers[1]);
          if(status === 0) {
            throw new RangeError('Invalid disk geometry; normals must be nonzero.');
          }
          if(status !== 1) {
            throw new Error('Disk distance did not converge within its error bound.');
          }
          var values = Array.from(wasm.HEAPF64.subarray(pointers[1] / 8, pointers[1] / 8 + 9));
          return { L: values[0], lower_bound: values[1], P1: values.slice(2, 5),
            P2: values.slice(5, 8), iterations: values[8] };
        });
      },
      roots: function(coefficients) {
        numericArray('Coefficients', coefficients);
        var start = 0;
        while(start < coefficients.length && coefficients[start] === 0) {
          start++;
        }
        var count = coefficients.length - start;
        if(count < 2) {
          return [];
        }
        var degree = count - 1;
        return withBuffers([count, degree, degree], function(pointers) {
          for(var i = 0; i < count; i++) {
            wasm.HEAPF64[pointers[0] / 8 + i] = coefficients[start + i];
          }
          var returned = wasm._nm_roots(pointers[0], count, pointers[1], pointers[2]);
          if(returned !== degree) {
            throw new Error('Polynomial root calculation did not converge.');
          }
          var result = [];
          for(var j = 0; j < degree; j++) {
            var real = wasm.HEAPF64[pointers[1] / 8 + j];
            var imag = wasm.HEAPF64[pointers[2] / 8 + j];
            result.push(imag === 0 ? real : { real: real, imag: imag });
          }
          return result;
        });
      },
      cumtrapz: function(y, x) {
        integrationArguments(y, x);
        if(!y.length) {
          return [];
        }
        return withBuffers(x === undefined ? [y.length, y.length] : [y.length, y.length, x.length], function(pointers) {
          wasm.HEAPF64.set(y, pointers[0] / 8);
          if(x !== undefined) {
            wasm.HEAPF64.set(x, pointers[2] / 8);
          }
          var returned = wasm._nm_cumtrapz(pointers[0], y.length,
            x === undefined ? 0 : pointers[2], x === undefined ? 0 : 1, pointers[1]);
          if(returned !== y.length) {
            throw new Error('Cumulative integration failed.');
          }
          return Array.from(wasm.HEAPF64.subarray(pointers[1] / 8, pointers[1] / 8 + returned));
        });
      },
      trapz: function(y, x) {
        integrationArguments(y, x);
        if(y.length < 2) {
          throw new RangeError('trapz requires at least two data points.');
        }
        return withBuffers(x === undefined ? [y.length] : [y.length, x.length], function(pointers) {
          wasm.HEAPF64.set(y, pointers[0] / 8);
          if(x !== undefined) {
            wasm.HEAPF64.set(x, pointers[1] / 8);
          }
          return wasm._nm_trapz(pointers[0], y.length,
            x === undefined ? 0 : pointers[1], x === undefined ? 0 : 1);
        });
      }
    };
  }

  /**
   * Creates synchronous bindings that initialize numerical WASM on first use.
   * @param {Function} get_wasm Returns the compiled numerical backend.
   * @returns {Object} Lazy numerical operations.
   */
  static createLazyNativeModule(get_wasm) {
    var native_module = null;
    function getNativeModule() {
      if(!native_module) {
        native_module = PRDC_JSLAB_WASM_NATIVE_LOADER.createNativeModule(get_wasm());
      }
      return native_module;
    }
    return {
      wasm: true,
      rational: function(...args) {
        return getNativeModule().rational(...args);
      },
      pageProduct: function(...args) {
        return getNativeModule().pageProduct(...args);
      },
      descriptive: function(...args) {
        return getNativeModule().descriptive(...args);
      },
      quantiles: function(...args) {
        return getNativeModule().quantiles(...args);
      },
      distribution: function(...args) {
        return getNativeModule().distribution(...args);
      },
      tTest: function(...args) {
        return getNativeModule().tTest(...args);
      },
      gaussianDensity: function(...args) {
        return getNativeModule().gaussianDensity(...args);
      },
      rankCorrelation: function(...args) {
        return getNativeModule().rankCorrelation(...args);
      },
      rescale: function(...args) {
        return getNativeModule().rescale(...args);
      },
      savitzkyGolay: function(...args) {
        return getNativeModule().savitzkyGolay(...args);
      },
      decisionTree: function(...args) {
        return getNativeModule().decisionTree(...args);
      },
      gaussianBayes: function(...args) {
        return getNativeModule().gaussianBayes(...args);
      },
      linkage: function(...args) {
        return getNativeModule().linkage(...args);
      },
      roc: function(...args) {
        return getNativeModule().roc(...args);
      },
      columnAssociation: function(...args) {
        return getNativeModule().columnAssociation(...args);
      },
      linearModel: function(...args) {
        return getNativeModule().linearModel(...args);
      },
      linearPrediction: function(...args) {
        return getNativeModule().linearPrediction(...args);
      },
      kmeans: function(...args) {
        return getNativeModule().kmeans(...args);
      },
      clusteredKmeans: function(...args) {
        return getNativeModule().clusteredKmeans(...args);
      },
      partialLeastSquares: function(...args) {
        return getNativeModule().partialLeastSquares(...args);
      },
      quaternionOperation: function(...args) {
        return getNativeModule().quaternionOperation(...args);
      },
      pairwiseDistances: function(...args) {
        return getNativeModule().pairwiseDistances(...args);
      },
      principalComponents: function(...args) {
        return getNativeModule().principalComponents(...args);
      },
      leastSquares: function(...args) {
        return getNativeModule().leastSquares(...args);
      },
      control: function(...args) {
        return getNativeModule().control(...args);
      },
      minDisksDistance3D: function(...args) {
        return getNativeModule().minDisksDistance3D(...args);
      },
      roots: function(...args) {
        return getNativeModule().roots(...args);
      },
      cumtrapz: function(...args) {
        return getNativeModule().cumtrapz(...args);
      },
      trapz: function(...args) {
        return getNativeModule().trapz(...args);
      }
    };
  }
}


exports.createNativeModule = PRDC_JSLAB_WASM_NATIVE_LOADER.createNativeModule;
exports.createLazyNativeModule = PRDC_JSLAB_WASM_NATIVE_LOADER.createLazyNativeModule;
