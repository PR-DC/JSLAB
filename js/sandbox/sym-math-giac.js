/**
 * @file JSLAB Giac symbolic backend
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL } = require('./sym-math-sympy');
const { PRDC_JSLAB_SYMBOLIC_MATH_RUNTIME } = require('./sym-math-runtime');

/**
 * Implements the symbolic API using Giac.
 */
class PRDC_JSLAB_SYMBOLIC_MATH_GIAC {

  /**
   * Stores the workspace and initializes the Giac backend state.
   * @param {Object} jsl JSLAB workspace.
   */
  constructor(jsl) {
    this.jsl = jsl;
    this.loaded = false;
    this._runtime = new PRDC_JSLAB_SYMBOLIC_MATH_RUNTIME(jsl, () => this.jsl.inter.env._loadGiac());
    this._var_counter = 0;
  }

  /**
   * Initializes Giac once, retrying on a subsequent call after a failure.
   * @returns {Promise<void>}
   */
  async load() {
    if(this.loaded) return;
    await this._runtime.load(module => {
      if(this.loaded) return;
      this._evaluate = module.cwrap('caseval', 'string', ['string']);
      if(this._restart_pending) this._run('restart');
      this._run('shell off');
      this._restart_pending = false;
      this.loaded = true;
    });
  }

  /**
   * Reports an error if an operation is attempted before Giac loads.
   * @returns {void}
   */
  checkLoaded() {
    if(!this.loaded) {
      const message = '@sym: ' + this.jsl.inter.lang.string(175);
      this.jsl.inter.env.error(message);
      throw new Error(message);
    }
  }

  /**
   * Evaluates a Giac expression or command in this workspace's CAS context.
   * @param {*} code
   * @returns {*}
   */
  eval(code) {
    this.checkLoaded();
    return this._run(code);
  }

  /**
   * Runs a command and converts a Giac failure to a JavaScript error.
   * @param {string} code Giac source.
   * @returns {string} Giac result text.
   */
  _run(code) {
    const result = this._evaluate(code);
    if(result.startsWith('GIAC_ERROR:')) {
      throw new Error('@sym: ' + result.slice('GIAC_ERROR:'.length).trim());
    }
    return result;
  }

  /**
   * Extracts the Giac identifier from a wrapped symbol.
   * @param {*} symbol Wrapped symbol or value to pass through.
   * @returns {*}
   */
  getSymbolName(symbol) {
    return symbol instanceof PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL ?
      symbol._nameForLifetime(this._runtime.lifetime.signal) : symbol;
  }

  /**
   * Creates a symbolic variable after checking for reserved Giac identifiers.
   * @param {string} name Identifier to create.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  sym(name) {
    this.checkLoaded();
    if(typeof name !== 'string' || !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name)) {
      throw new Error('Invalid symbolic identifier: ' + name);
    }
    this.eval(this._expression('purge', [name]));
    if(this.eval(this._expression('type', [name])) !== 'identifier') {
      throw new Error('Giac reserves this symbolic identifier: ' + name);
    }
    return new PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL(this.jsl, name, name, this._runtime.lifetime.signal);
  }

  /**
   * Creates each symbolic variable in the supplied order.
   * @param {Array<string>} names Symbol identifiers.
   * @returns {Array<PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL>}
   */
  syms(names) {
    return names.map(name => this.sym(name));
  }

  /**
   * Stores a matrix expression in the Giac workspace.
   * @param {Array<Array<*>>} rows Matrix rows.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  mat(rows) {
    return this._store(this._source(rows));
  }

  /**
   * Multiplies the operands in their supplied order.
   * @param {...*} args Operands to multiply.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  mul(...args) {
    return this._arithmetic('*', args);
  }

  /**
   * Divides the operands in their supplied order.
   * @param {...*} args Dividend followed by divisors.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  div(...args) {
    return this._arithmetic('/', args);
  }

  /**
   * Adds the supplied operands.
   * @param {...*} args Operands to add.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  plus(...args) {
    return this._arithmetic('+', args);
  }

  /**
   * Subtracts the later operands from the first.
   * @param {...*} args Minuend followed by subtrahends.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  minus(...args) {
    return this._arithmetic('-', args);
  }

  /**
   * Raises a symbolic expression to the supplied power.
   * @param {*} expr Operand or symbolic expression.
   * @param {*} n Exponent.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  pow(expr, n) {
    return this._arithmetic('^', [expr, n]);
  }

  /**
   * Transposes a symbolic matrix.
   * @param {*} expr Matrix to transpose.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  transp(expr) {
    return this._call('tran', [expr]);
  }

  /**
   * Computes the inverse of a symbolic matrix.
   * @param {*} expr Matrix to invert.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  inv(expr) {
    return this._call('inv', [expr]);
  }

  /**
   * Computes the determinant of a symbolic matrix.
   * @param {*} expr Matrix whose determinant is evaluated.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  det(expr) {
    return this._call('det', [expr]);
  }

  /**
   * Differentiates an expression to the selected order.
   * @param {*} expr Operand or symbolic expression.
   * @param {*} x Differentiation variable.
   * @param {number} [n=1] Order of differentiation.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  diff(expr, x, n = 1) {
    return this._call('diff', [expr, x, n]);
  }

  /**
   * Integrates a symbolic expression with optional bounds.
   * @param {*} expr Operand or symbolic expression.
   * @param {*} x Integration variable.
   * @param {Array<*>} [limits] Lower and upper integration bounds.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  intg(expr, x, limits) {
    return this._call('integrate', [expr, x, ...(limits || [])]);
  }

  /**
   * Substitutes a value or evaluates a set of numeric samples.
   * @param {*} expr Operand or symbolic expression.
   * @param {*} x Variable to replace.
   * @param {*} val Replacement value or sample values.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  subs(expr, x, val) {
    const substitute = value => this._expression('subst', [expr, x, value]);
    if(Array.isArray(val)) {
      const samples = val.map(value => 'evalf(' + substitute(value) + ')');
      return this._store('[' + samples.join(',') + ']');
    }
    const result = substitute(val);
    return this._store(typeof val === 'number' ? 'evalf(' + result + ')' : result);
  }

  /**
   * Asks Giac to simplify a symbolic expression.
   * @param {*} expr Operand or symbolic expression.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  simplify(expr) {
    return this._call('simplify', [expr]);
  }

  /**
   * Renders the LaTeX form of an expression in the command window.
   * @param {*} expr Operand or symbolic expression.
   * @returns {void}
   */
  showLatex(expr) {
    this.jsl.inter.env.dispLatex(this._latex(expr));
  }

  /**
   * Prints the LaTeX source of an expression as text.
   * @param {*} expr Operand or symbolic expression.
   * @returns {void}
   */
  dispLatex(expr) {
    this.jsl.inter.env.disp(this._latex(expr));
  }

  /**
   * Restarts the loaded Giac interpreter and resets generated variable names.
   * @returns {void}
   */
  clear() {
    this._runtime.clear();
    this._var_counter = 0;
    if(this.loaded) {
      this.loaded = false;
      this._restart_pending = true;
      this._run('restart');
      this._restart_pending = false;
      this.loaded = true;
    }
  }

  /**
   * Converts wrapper objects and nested arrays to Giac argument syntax.
   * @param {*} value
   * @returns {*}
   */
  _source(value) {
    if(Array.isArray(value)) {
      return '[' + value.map(entry => this._source(entry)).join(',') + ']';
    }
    return String(this.getSymbolName(value));
  }

  /**
   * Combines parenthesized operands with a Giac arithmetic operator.
   * @param {string} operator Giac operator.
   * @param {Array<*>} args Operands to combine.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  _arithmetic(operator, args) {
    return this._store(args.map(arg => '(' + this._source(arg) + ')').join(operator));
  }

  /**
   * Builds Giac call syntax from a name and converted arguments.
   * @param {string} name Giac function name.
   * @param {Array<*>} args Function arguments.
   * @returns {string}
   */
  _expression(name, args) {
    return name + '(' + args.map(arg => this._source(arg)).join(',') + ')';
  }

  /**
   * Evaluates and stores a Giac function call.
   * @param {string} name Giac function name.
   * @param {Array<*>} args Function arguments.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL}
   */
  _call(name, args) {
    return this._store(this._expression(name, args));
  }

  /**
   * Extracts the LaTeX string from the Giac response.
   * @param {*} expr Operand or symbolic expression.
   * @returns {string}
   */
  _latex(expr) {
    const result = this.eval(this._expression('latex', [expr]));
    return result.slice(1, -1);
  }

  /**
   * Stores the CAS expression for subsequent operations and captures its display value.
   * @param {*} expression
   * @returns {*}
   */
  _store(expression) {
    const name = 'jslabVar' + (++this._var_counter);
    const result = this.eval(name + ':=(' + expression + ')');
    const symbol = new PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL(this.jsl, name, undefined, this._runtime.lifetime.signal);
    symbol.setValue(result);
    return symbol;
  }
}

exports.PRDC_JSLAB_SYMBOLIC_MATH_GIAC = PRDC_JSLAB_SYMBOLIC_MATH_GIAC;
