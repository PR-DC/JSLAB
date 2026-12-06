/**
 * @file JSLAB library optim submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

var { PRDC_JSLAB_OPTIM_RCMIGA } = require('./optim-rcmiga');

/**
 * Class for JSLAB optim submodule.
 */
class PRDC_JSLAB_LIB_OPTIM {

  /**
   * Initializes the optim submodule.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
  }

  /**
   * Minimizes an unconstrained function using a coordinate descent-like Powell algorithm.
   * @param {function} fnc Function to be minimized. Accepts an array of size N and returns a scalar.
   * @param {Array} x0 Initial guess for the parameters as an array of size N.
   * @param {Object} [options] Optional parameters:
   * - eps: Convergence threshold (default: 1e-6)
   * - alpha: Initial step size scaling factor (default: 0.001)
   * - stepSize: Finite difference step size for gradient estimation (default: 1e-6)
   * - maxIterations: Maximum number of iterations to prevent infinite loops (default: 1000)
   * - functionTolerance: Optional stopping tolerance for the loss change over one sweep.
   * - parameterTolerance: Optional stopping tolerance for the largest parameter change over one sweep.
   * @return {Object} An object with two fields:
   * - argument: The parameter array that minimizes the function.
   * - fncvalue: The function value at the minimized parameters.
   */
  optimPowell(fnc, x0, options = {}) {
    const {
      eps = 1e-6,
      alpha = 0.001,
      stepSize = 1e-6,
      maxIterations = 1000,
      functionTolerance,
      parameterTolerance
    } = options;

    if(!Number.isSafeInteger(maxIterations) || maxIterations < 0) {
      throw new RangeError('maxIterations must be a nonnegative safe integer.');
    }
    let convergence = false;
    let x = x0.slice(); // Create a copy of the initial guess
    let currentAlpha = alpha; // Current step size scaling factor

    let pfx = Infinity; // Previous function value initialized to Infinity
    let fx = fnc(x); // Current function value

    let iteration = 0;
    let dx;

    while(!convergence && iteration < maxIterations) {
      iteration++;
      const previous_loss = fx;
      const previous_parameters = parameterTolerance === undefined ? undefined : x.slice();
      const indices = this.jsl.inter.array.shuffleIndices(x);
      convergence = true; // Assume convergence until a significant update is found

      // Iterate over each variable in shuffled order
      for(let i = 0; i < indices.length; i++) {
        const idx = indices[i];

        // Estimate the derivative (gradient) using finite differences
        const parameter = x[idx];
        x[idx] = parameter + stepSize;
        const fxi = fnc(x);
        x[idx] = parameter;
        dx = (fxi - fx) / stepSize;

        // Check convergence based on the derivative
        if(Math.abs(dx) > eps) {
          convergence = false;
        }

        // Update the parameter by moving against the gradient
        x[idx] -= currentAlpha * dx;

        // Update the function value after the parameter change
        fx = fnc(x);
      }

      // Adaptive step size adjustment
      if(fx < pfx) {
        currentAlpha *= 1.1; // Increase step size if improvement
      } else {
        currentAlpha *= 0.7; // Decrease step size if no improvement
      }
      pfx = fx;
      if(Number.isFinite(fx) && functionTolerance !== undefined && Math.abs(fx - previous_loss) <= functionTolerance) {
        convergence = true;
      }
      if(Number.isFinite(fx) && previous_parameters &&
          x.every((value, i) => Math.abs(value - previous_parameters[i]) <= parameterTolerance)) {
        convergence = true;
      }

      // Optional: Log progress every 100 iterations
      if(options.disp && iteration % 100 === 0) {
        this.jsl.inter.env.disp(`Iteration ${iteration}: f(x) = ${fx}`);
      }
    }

    return { x, fx };
  }

  /**
   * Performs optimization using the Nelder-Mead algorithm.
   * @param {Function} f - The objective function to minimize. It should accept an array of numbers and return a scalar value.
   * @param {number[]} x0 - An initial guess for the parameters as an array of numbers.
   * @param {Object} [parameters] - Optional parameters to control the optimization process.
   * @param {number} [parameters.maxIterations=x0.length * 200] - Maximum number of iterations to perform.
   * @param {number} [parameters.nonZeroDelta=1.05] - Scaling factor for non-zero initial steps in the simplex.
   * @param {number} [parameters.zeroDelta=0.001] - Initial step size for parameters that are initially zero.
   * @param {number} [parameters.minErrorDelta=1e-6] - Minimum change in function value to continue iterations.
   * @param {number} [parameters.minTolerance=1e-5] - Minimum change in parameters to continue iterations.
   * @param {number} [parameters.rho=1] - Reflection coefficient.
   * @param {number} [parameters.chi=2] - Expansion coefficient.
   * @param {number} [parameters.psi=-0.5] - Contraction coefficient.
   * @param {number} [parameters.sigma=0.5] - Reduction coefficient.
   * @param {Array<Object>} [parameters.history] - Optional array to store the history of simplex states for analysis.
   *
   * @param {...*} args
   * @returns {{ fx: number, x: number[] }} An object containing:
   * - `fx`: The minimum function value found.
   * - `x`: The parameters corresponding to the minimum function value.
   */
  optimNelderMead(...args) {
    return this.jsl.inter.env.fmin.nelderMead(...args);
  }

  /**
   * Performs optimization using the Conjugate Gradient method.
   * @param {Function} f - The objective function to minimize. It should accept an array of numbers and return a scalar value and its gradient.
   * @param {number[]} initial - An initial guess for the parameters as an array of numbers.
   * @param {Object} [params] - Optional parameters to control the optimization process.
   * @param {number} [params.maxIterations=initial.length * 20] - Maximum number of iterations to perform.
   * @param {Array<Object>} [params.history] - Optional array to store the history of optimization steps for analysis.
   *
   * @param {...*} args
   * @returns {{ fx: number, x: number[], fxprime: number[] }} An object containing:
   * - `fx`: The minimum function value found.
   * - `x`: The parameters corresponding to the minimum function value.
   * - `fxprime`: The gradient of the function at the minimum.
   */
  optimConjugateGradient(...args) {
    return this.jsl.inter.env.fmin.conjugateGradient(...args);
  }

  /**
   * Performs optimization using the Gradient Descent method.
   * @param {Function} f - The objective function to minimize. It should accept an array of numbers and return a scalar value and its gradient.
   * @param {number[]} initial - An initial guess for the parameters as an array of numbers.
   * @param {Object} [params] - Optional parameters to control the optimization process.
   * @param {number} [params.maxIterations=initial.length * 100] - Maximum number of iterations to perform.
   * @param {number} [params.learnRate=0.001] - Learning rate or step size for each iteration.
   * @param {Array<Object>} [params.history] - Optional array to store the history of optimization steps for analysis.
   *
   * @param {...*} args
   * @returns {{ fx: number, x: number[], fxprime: number[] }} An object containing:
   * - `fx`: The minimum function value found.
   * - `x`: The parameters corresponding to the minimum function value.
   * - `fxprime`: The gradient of the function at the minimum.
   */
  optimGradientDescent(...args) {
    return this.jsl.inter.env.fmin.gradientDescent(...args);
  }

  /**
   * Performs optimization using the Gradient Descent method with Wolfe Line Search.
   * @param {Function} f - The objective function to minimize. It should accept an array of numbers and return a scalar value and its gradient.
   * @param {number[]} initial - An initial guess for the parameters as an array of numbers.
   * @param {Object} [params] - Optional parameters to control the optimization process.
   * @param {number} [params.maxIterations=initial.length * 100] - Maximum number of iterations to perform.
   * @param {number} [params.learnRate=1] - Initial learning rate or step size for the line search.
   * @param {number} [params.c1=1e-3] - Parameter for the Armijo condition in Wolfe Line Search.
   * @param {number} [params.c2=0.1] - Parameter for the curvature condition in Wolfe Line Search.
   * @param {Array<Object>} [params.history] - Optional array to store the history of optimization steps for analysis, including line search details.
   * @param {...*} args
   * @returns {{ fx: number, x: number[], fxprime: number[] }} An object containing:
   * - `fx`: The minimum function value found.
   * - `x`: The parameters corresponding to the minimum function value.
   * - `fxprime`: The gradient of the function at the minimum.
   */
  optimGradientDescentLineSearch(...args) {
    return this.jsl.inter.env.fmin.gradientDescentLineSearch(...args);
  }

  /**
   * Performs root finding using the Bisection method.
   * @param {Function} f - The function for which to find a root. It should accept a number and return a number.
   * @param {number} a - The start of the interval. Must satisfy f(a) and f(b) have opposite signs.
   * @param {number} b - The end of the interval. Must satisfy f(a) and f(b) have opposite signs.
   * @param {Object} [parameters] - Optional parameters to control the root-finding process.
   * @param {number} [parameters.maxIterations=100] - Maximum number of iterations to perform.
   * @param {number} [parameters.tolerance=1e-10] - Tolerance for convergence. The method stops when the interval width is below this value.
   * @param {...*} args
   * @returns {number} The root found within the interval [a, b].
   */
  optimBisect(...args) {
    return this.jsl.inter.env.fmin.bisect(...args);
  }

  /**
   * Performs search using the Nelder-Mead algorithm.
   * @param {Function} f - The objective function to minimize. It should accept an array of numbers and return a scalar value.
   * @param {number[]} x0 - An initial guess for the parameters as an array of numbers.
   * @param {Object} [parameters] - Optional parameters to control the optimization process.
   * @param {number} [parameters.maxIterations=x0.length * 200] - Maximum number of iterations to perform.
   * @param {number} [parameters.nonZeroDelta=1.05] - Scaling factor for non-zero initial steps in the simplex.
   * @param {number} [parameters.zeroDelta=0.001] - Initial step size for parameters that are initially zero.
   * @param {number} [parameters.minErrorDelta=1e-6] - Minimum change in function value to continue iterations.
   * @param {number} [parameters.minTolerance=1e-5] - Minimum change in parameters to continue iterations.
   * @param {number} [parameters.rho=1] - Reflection coefficient.
   * @param {number} [parameters.chi=2] - Expansion coefficient.
   * @param {number} [parameters.psi=-0.5] - Contraction coefficient.
   * @param {number} [parameters.sigma=0.5] - Reduction coefficient.
   * @param {Array<Object>} [parameters.history] - Optional array to store the history of simplex states for analysis.
   *
   * @param {...*} args
   * @returns {{ fx: number, x: number[] }} An object containing:
   * - `fx`: The minimum function value found.
   * - `x`: The parameters corresponding to the minimum function value.
   */
  fminsearch(...args) {
    return this.jsl.inter.env.fmin.nelderMead(...args);
  }

  /**
   * Minimizes the sum of squares of a real residual array.
   * @param {Function|Object} residual Residual function or problem with objective and x0 fields.
   * @param {number|Array|TypedArray} [x0] Initial parameters.
   * @param {number|Array|Object} [lb] Lower bounds, or solver options when bounds are omitted.
   * @param {number|Array} [ub] Upper bounds.
   * @param {Object} [options] Termination limits, tolerances, and finite-difference settings.
   * Set SpecifyObjectiveGradient to receive [residual, jacobian] from the function.
   * @returns {Object} Fitted x, residual, resnorm, exitflag, diagnostics, and an analytic Jacobian when supplied.
   */
  lsqnonlin(residual, x0, lb, ub, options = {}) {
    if(arguments.length === 1 && residual && typeof residual === 'object') {
      ({ objective: residual, x0, lb, ub, options = {} } = residual);
    }
    const { array, env, execution } = this.jsl.inter;
    if(lb && typeof lb === 'object' && !array._isNDSequence(lb) && ub === undefined) {
      [options, lb] = [lb, undefined];
    }
    if(typeof residual !== 'function' || options === null || typeof options !== 'object') {
      throw new TypeError(/* lang-fixed */ 'Least squares requires a residual function and solver options.');
    }
    const shape = array._shapeND(x0);
    const initial = this._leastSquaresValues(x0);
    if(!initial.length || initial.some(value => !Number.isFinite(value))) {
      throw new RangeError(/* lang-fixed */ 'Initial parameters must be finite and nonempty.');
    }
    const bound = (value, fallback) => {
      if(value === undefined || value === null || (array._isNDSequence(value) && value.length === 0)) {
        return initial.map(() => fallback);
      }
      const values = this._leastSquaresValues(value);
      const scalar = typeof value === 'number';
      if((!scalar && values.length !== initial.length) || values.some(Number.isNaN)) {
        throw new RangeError(/* lang-fixed */ 'Each bound must be scalar or match the parameter count.');
      }
      return scalar ? initial.map(() => value) : values;
    };
    const lower = bound(lb, -Infinity), upper = bound(ub, Infinity);
    for(let index = 0; index < initial.length; index++) {
      if(lower[index] > upper[index] || lower[index] === Infinity || upper[index] === -Infinity) {
        throw new RangeError(/* lang-fixed */ 'Least-squares bounds must define a nonempty interval.');
      }
      initial[index] = Math.min(upper[index], Math.max(initial[index], lower[index]));
    }
    const {
      MaxIterations = 400, MaxFunctionEvaluations = 100 * initial.length,
      FunctionTolerance = 1e-10, StepTolerance = 1e-10, OptimalityTolerance = 1e-8,
      SpecifyObjectiveGradient = false, TypicalX = 1, FiniteDifferenceType = 'forward',
      FiniteDifferenceStepSize = FiniteDifferenceType === 'central' ? Math.cbrt(Number.EPSILON) : Math.sqrt(Number.EPSILON)
    } = options;
    const tolerances = [FunctionTolerance, StepTolerance, OptimalityTolerance];
    const max_integer = 0x7fffffff;
    const limit = value => Number.isInteger(value) && value >= 0 && value <= max_integer;
    const positive = value => value > 0 && Number.isFinite(value);
    const expand = value => typeof value === 'number' ? initial.map(() => value) : this._leastSquaresValues(value);
    const differences = expand(FiniteDifferenceStepSize);
    const typical = expand(TypicalX);
    if(!limit(MaxIterations) || !limit(MaxFunctionEvaluations) || MaxFunctionEvaluations < 1 ||
        tolerances.some(value => !positive(value)) || !['forward', 'central'].includes(FiniteDifferenceType) ||
        typeof SpecifyObjectiveGradient !== 'boolean' ||
        [differences, typical].some(values => values.length !== initial.length || values.some(value => !positive(value)))) {
      throw new RangeError(/* lang-fixed */ 'Invalid least-squares limits, tolerances, or finite-difference settings.');
    }
    const rebuild = (dimensions, values) => dimensions.length > 1 ? array.reshape(values, dimensions) :
      (dimensions.length ? values : values[0]);
    const signal = execution?.signal?.();
    const evaluate = point => {
      signal?.throwIfAborted();
      const [value, derivative] = this._leastSquaresObjective(residual(rebuild(shape, point)), SpecifyObjectiveGradient);
      const dimensions = array._shapeND(value);
      const values = this._leastSquaresValues(value, dimensions);
      let jacobian;
      if(SpecifyObjectiveGradient && values.every(Number.isFinite)) {
        const derivative_shape = array._shapeND(derivative);
        if(!this._sameLeastSquaresShape(derivative_shape, [values.length, initial.length])) {
          throw new RangeError(/* lang-fixed */ 'The least-squares Jacobian must have one row per residual and one column per parameter.');
        }
        jacobian = this._leastSquaresValues(derivative, derivative_shape);
        if(!jacobian.every(Number.isFinite)) {
          throw new RangeError(/* lang-fixed */ 'The least-squares Jacobian must contain finite values.');
        }
      }
      return { dimensions, values, jacobian };
    };
    const initial_residual = evaluate(initial);
    if(!initial_residual.values.length || initial_residual.values.some(value => !Number.isFinite(value))) {
      throw new RangeError(/* lang-fixed */ 'The initial residual must be finite and nonempty.');
    }
    const result = env.native_module.leastSquares(point => {
      const current = evaluate(point);
      if(!this._sameLeastSquaresShape(current.dimensions, initial_residual.dimensions)) {
        throw new RangeError(/* lang-fixed */ 'Least-squares residual dimensions changed.');
      }
      return current;
    }, initial, lower, upper, initial_residual.values,
    [MaxIterations, MaxFunctionEvaluations, ...tolerances, Number(FiniteDifferenceType === 'central')],
    differences, typical, initial_residual.jacobian);
    result.x = rebuild(shape, result.x);
    result.residual = rebuild(initial_residual.dimensions, result.residual);
    if(result.jacobian) result.jacobian = array.reshape(result.jacobian, [initial_residual.values.length, initial.length]);
    result.output.message = ({
      0: 'Iteration or function evaluation limit reached.',
      1: 'Projected gradient meets the optimality tolerance.',
      2: 'Step meets the parameter tolerance.',
      3: 'Residual improvement meets the function tolerance.',
      [-2]: 'No improving step with a valid residual was found.'
    })[result.exitflag];
    return result;
  }

  /**
   * Fits a model by minimizing its difference from observations.
   * @param {Function|Object} model Function of parameters and xdata, or a problem object.
   * @param {number|Array|TypedArray} [x0] Initial parameters.
   * @param {*} [xdata] Input data passed to the model.
   * @param {number|Array|TypedArray} [ydata] Real observations matching the model output.
   * @param {number|Array|Object} [lb] Lower bounds or solver options.
   * @param {number|Array} [ub] Upper bounds.
   * @param {Object} [options] Options for lsqnonlin.
   * @returns {Object} Fitted parameters and least-squares diagnostics.
   */
  lsqcurvefit(model, x0, xdata, ydata, lb, ub, options = {}) {
    if(arguments.length === 1 && model && typeof model === 'object') {
      ({ objective: model, x0, xdata, ydata, lb, ub, options = {} } = model);
    }
    if(typeof model !== 'function') throw new TypeError(/* lang-fixed */ 'Curve fitting requires a model function.');
    const { array } = this.jsl.inter;
    if(lb && typeof lb === 'object' && !array._isNDSequence(lb) && ub === undefined) {
      [options, lb] = [lb, undefined];
    }
    const shape = array._shapeND(ydata);
    const observed = this._leastSquaresValues(ydata, shape);
    if(!observed.length || observed.some(value => !Number.isFinite(value))) {
      throw new RangeError(/* lang-fixed */ 'Curve-fitting observations must be finite and nonempty.');
    }
    return this.lsqnonlin(parameters => {
      const [prediction, derivative] = this._leastSquaresObjective(model(parameters, xdata), options?.SpecifyObjectiveGradient);
      if(!this._sameLeastSquaresShape(array._shapeND(prediction), shape)) {
        throw new RangeError(/* lang-fixed */ 'Model output must match the observation dimensions.');
      }
      const predicted = this._leastSquaresValues(prediction, shape);
      const differences = predicted.map((value, index) => value - observed[index]);
      const residual = shape.length > 1 ? array.reshape(differences, shape) :
        (shape.length ? differences : differences[0]);
      return options?.SpecifyObjectiveGradient ? [residual, derivative] : residual;
    }, x0, lb, ub, options);
  }

  /**
   * Minimizes the squared residual of a linear system with nonnegative coefficients.
   * @param {Array} C Coefficient matrix.
   * @param {Array} d Observations.
   * @param {Object} [options] Least-squares options, including ReturnStats.
   * @returns {Array|Object} Coefficients or solver diagnostics with ReturnStats.
   */
  lsqnonneg(C, d, options = {}) {
    const { array, env, lang } = this.jsl.inter;
    const [rows, columns, ...rest] = array._shapeND(C);
    const shape = array._shapeND(d);
    const observed = this._leastSquaresValues(d, shape);
    if(!rows || !columns || rest.length || shape.length > 2 || (shape.length === 2 && !shape.includes(1)) ||
        observed.length !== rows || observed.some(value => !Number.isFinite(value))) {
      throw new RangeError(lang.string(178));
    }
    const coefficients = this._leastSquaresValues(C, [rows, columns]);
    if(coefficients.some(value => !Number.isFinite(value))) throw new RangeError(lang.string(178));
    const y = env.math.matrix(observed);
    const matrix = env.math.matrix(C.map(row => Array.from(row)));
    const fit = this.lsqnonlin(x => [
      env.math.subtract(env.math.multiply(matrix, x), y).valueOf(), C
    ], Array(columns).fill(0), 0, undefined, { ...options, SpecifyObjectiveGradient: true });
    if(!options.ReturnStats) return fit.x;
    const residual = fit.residual.map(value => -value);
    const lambda = env.math.multiply(env.math.transpose(matrix), residual).valueOf();
    return { ...fit, residual, lambda };
  }

  /**
   * Copies real values out of the workspace array representation.
   * @param {*} input Numeric scalar or array.
   * @param {number[]} [shape] Previously validated input shape.
   * @returns {number[]} Values in column-major order.
   */
  _leastSquaresValues(input, shape = this.jsl.inter.array._shapeND(input)) {
    const { array } = this.jsl.inter;
    const values = shape.length > 1 ? array.reshape(input, 1, array._countND(shape)) :
      (shape.length ? Array.from(input) : [input]);
    if(values.some(value => typeof value !== 'number')) {
      throw new TypeError(/* lang-fixed */ 'Least-squares data must contain real numbers.');
    }
    return values;
  }

  /**
   * Reads an objective result and the optional analytic Jacobian.
   * @param {*} result Value returned by the objective.
   * @param {boolean} analytic Whether the objective returns a Jacobian.
   * @returns {Array} Objective values and optional Jacobian.
   */
  _leastSquaresObjective(result, analytic) {
    if(!analytic) return [result];
    if(!Array.isArray(result) || result.length !== 2) {
      throw new TypeError(/* lang-fixed */ 'With SpecifyObjectiveGradient, return [values, jacobian].');
    }
    return result;
  }

  /**
   * Checks dimension equality for a model result.
   * @param {number[]} a First shape.
   * @param {number[]} b Second shape.
   * @returns {boolean} Whether all dimensions agree.
   */
  _sameLeastSquaresShape(a, b) {
    return a.length === b.length && a.every((dimension, index) => dimension === b[index]);
  }

  /**
   * Finds the minimum of a univariate function within a specified interval using a bracketing method.
   * @param {function} func - The function to minimize. Should accept a single number and return a number.
   * @param {number} a - The lower bound of the interval.
   * @param {number} b - The upper bound of the interval.
   * @param {number} [tol=1e-5] - Absolute tolerance in the units of the search interval.
   * @returns {{ fx: number, x: number}} An object containing:
   * - `fx`: The minimum function value found.
   * - `x`: The x-value where the function attains its minimum within [a, b].
   */
  fminbnd(func, a, b, tol = 1e-5) {
    if(!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(b - a) ||
        a > b || !Number.isFinite(tol) || tol <= 0) {
      throw new RangeError(this.jsl.inter.lang.string(788));
    }
    const eps = 1e-10;  // A small value to prevent division by zero or to avoid precision issues.
    const golden_ratio = (3 - Math.sqrt(5)) / 2;

    let x = a + golden_ratio * (b - a);
    let w = x;
    let v = w;
    let fx = func(x);
    let fw = fx;
    let fv = fw;

    let d = 0;
    let e = 0;

    while(Math.abs(b - a) > tol) {
      const m = a + 0.5 * (b - a);
      const tol1 = Math.max(tol / 4, Number.EPSILON * Math.abs(x));
      const tol2 = 2 * tol1;

      // Check for convergence
      if(Math.abs(x - m) <= tol2 - 0.5 * (b - a)) {
        break;
      }

      let u;
      let useGolden = true;

      // Try parabolic interpolation
      if(Math.abs(e) > tol1) {
        const r = (x - w) * (fx - fv);
        const q = (x - v) * (fx - fw);
        const p = (x - v) * q - (x - w) * r;
        const q2 = 2 * (q - r);
        const q2abs = Math.abs(q2);
        if(q2abs > eps) {
          u = x - p / q2;
          if(a + tol1 <= u && u <= b - tol1 && Math.abs(u - x) < 0.5 * Math.abs(e)) {
            useGolden = false;
          }
        }
      }

      // If parabolic interpolation is not used, fall back to golden section
      if(useGolden) {
        if(x < m) {
          u = x + golden_ratio * (b - x);
        } else {
          u = x - golden_ratio * (x - a);
        }
      }
      if(u === x || u <= a || u >= b) {
        break;
      }
      e = d;
      d = u - x;
      const fu = func(u);

      // Update a, b, v, w, x
      if(fu <= fx) {
        if(u < x) {
          b = x;
        } else {
          a = x;
        }
        v = w;
        fv = fw;
        w = x;
        fw = fx;
        x = u;
        fx = fu;
      } else {
        if(u < x) {
          a = u;
        } else {
          b = u;
        }
        if(fu <= fw || w === x) {
          v = w;
          fv = fw;
          w = u;
          fw = fu;
        } else if(fu <= fv || v === x || v === w) {
          v = u;
          fv = fu;
        }
      }
    }

    return { x, fx };
  }

  /**
   * Creates an instance of PRDC_JSLAB_LIB_OPTIM_RCMIGA.
   * @param {Object} problem - The optimization problem definition.
   * @param {Object} opts - Configuration options for the algorithm.
   * @param {...*} args
   * @returns {PRDC_JSLAB_OPTIM_RCMIGA}
   */
  rcmiga(...args) {
    return new PRDC_JSLAB_OPTIM_RCMIGA(this.jsl, ...args);
  }

}

exports.PRDC_JSLAB_LIB_OPTIM = PRDC_JSLAB_LIB_OPTIM;
