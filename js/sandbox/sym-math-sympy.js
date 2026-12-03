/**
 * @file JSLAB SymPy symbolic backend
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_SYMBOLIC_MATH_RUNTIME } = require('./sym-math-runtime');

/**
 * Class for JSLAB symbolic submodule.
 */
class PRDC_JSLAB_SYMBOLIC_MATH_SYMPY {

  /**
   * Constructs a symbolic submodule object with access to JSLAB's symbolic functions.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   */
  constructor(jsl) {
    this.jsl = jsl;

    this.loaded = false;
    this._runtime = new PRDC_JSLAB_SYMBOLIC_MATH_RUNTIME(jsl, () => this._load());

    this._var_counter = 0;
  }

  /**
   * Initializes the configured symbolic engine on first use.
   * @returns {Promise<void>} A promise that resolves when the libraries are loaded.
   */
  async load() {
    if(this.loaded) return;
    await this._runtime.load(pyodide => {
      if(this.loaded) return;
      this._resetGlobals(pyodide);
      this.pyodide = pyodide;
      this.loaded = true;
    });
  }

  /**
   * Initializes the Python runtime and its symbolic packages.
   * @returns {Promise<Object>} Initialized Python runtime.
   */
  async _load() {
    const pyodide = await this.jsl.inter.loadPyodide({
      indexURL: this.jsl.app_path + '/lib/sympy-0.26.2/'
    });
    await pyodide.loadPackage(['sympy', 'numpy'], { messageCallback: () => {} });
    return pyodide;
  }

  /**
   * Clears Python globals and restores the standard symbolic imports.
   * @param {Object} pyodide Initialized Python runtime.
   * @returns {void}
   */
  _resetGlobals(pyodide) {
    pyodide.runPython('globals().clear()');
    pyodide.runPython('from sympy import *\nimport numpy as np');
  }

  /**
   * Generates the next unique variable name for symbolic expressions.
   * @returns {string} The next unique variable name (e.g., 'jslabVar1').
   */
  _nextVar() {
    this._var_counter += 1;
    return 'jslabVar' + this._var_counter;
  }

  /**
   * Creates a new symbolic variable with an optional name and value.
   * @param {string} [name] - The name of the symbolic variable. If undefined, a unique name is generated.
   * @param {*} [value] - The initial value of the symbolic variable.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The newly created symbolic variable.
   */
  _newSymbol(name, value) {
    if(typeof name == 'undefined') {
      name = this._nextVar();
    }
    return new PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL(this.jsl, name, value, this._runtime.lifetime.signal);
  }

  /**
   * Retrieves the name of a symbolic variable.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} symbol - The symbolic variable or its name.
   * @returns {string} The name of the symbolic variable.
   */
  getSymbolName(symbol) {
    return symbol instanceof PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL ?
      symbol._nameForLifetime(this._runtime.lifetime.signal) : symbol;
  }

  /**
   * Checks if the symbolic libraries are loaded. Throws an error if not.
   * @throws {Error} If the symbolic libraries are not loaded.
   * @returns {void}
   */
  checkLoaded() {
    if(!this.loaded) {
      this.jsl.inter.env.error('@sym: ' + this.jsl.inter.lang.string(175));
    }
  }

  /**
   * Evaluates backend-specific code within the symbolic math environment.
   * @param {string} code - Python for SymPy, or Giac syntax for Giac.
   * @returns {*} The result of the evaluated code.
   * @throws {Error} If there is an error during code evaluation.
   */
  eval(code) {
    this.checkLoaded();
    if(this.jsl.inter.config.DEBUG_SYM_PYTHON_EVAL_CODE) {
      this.jsl._console.log('@sym: eval: ' + code);
    }
    try {
      return this.pyodide.runPython(code);
    } catch(err) {
      this.jsl.inter.env.error('@sym: ' + err);
    }
    return false;
  }

  /**
   * Creates a single symbolic variable.
   * @param {string} name - The name of the symbolic variable.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The created symbolic variable.
   */
  sym(name) {
    this.checkLoaded();

    this.eval(`${name} = Symbol('${name}')`);
    return this._newSymbol(name, name);
  }

  /**
   * Creates multiple symbolic variables.
   * @param {string[]} names - An array of names for the symbolic variables.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL[]} An array of created symbolic variables.
   */
  syms(names) {
    var obj = this;
    this.checkLoaded();

    this.eval(`${names.join(', ')} = symbols('${names.join(' ')}')`);

    var symbols = [];
    names.forEach(function(name) {
      symbols.push(obj._newSymbol(name, name));
    });
    return symbols;
  }

  /**
   * Creates a symbolic matrix from a nested array expression.
   * @param {Array<Array<PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string|number>>} expr - The nested array representing the matrix.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The symbolic matrix.
   */
  mat(expr) {
    this.checkLoaded();

    expr = JSON.stringify(expr.map(row => row.map(el => this.getSymbolName(el)))).replaceAll('"', '');

    var symbol = this._newSymbol();
    symbol.setValue(this.eval(`
      ${symbol.name} = Matrix(${expr})
      ${symbol.name}
    `));
    return symbol;
  }

  /**
   * Multiplies multiple symbolic expressions.
   * @param {...PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string|number} args - The symbolic expressions to multiply.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The resulting symbolic expression after multiplication.
   */
  mul(...args) {
    return this._arithmetic('*', args);
  }

  /**
   * Divides multiple symbolic expressions.
   * @param {...PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string|number} args - The symbolic expressions to divide.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The resulting symbolic expression after division.
   */
  div(...args) {
    return this._arithmetic('/', args);
  }

  /**
   * Adds multiple symbolic expressions.
   * @param {...PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string|number} args - The symbolic expressions to add.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The resulting symbolic expression after addition.
   */
  plus(...args) {
    return this._arithmetic('+', args);
  }

  /**
   * Subtracts multiple symbolic expressions.
   * @param {...PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string|number} args - The symbolic expressions to subtract.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The resulting symbolic expression after subtraction.
   */
  minus(...args) {
    return this._arithmetic('-', args);
  }

  /**
   * Raises a symbolic expression to a power.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string|number} expr - The base expression.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string|number} n - The exponent.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The resulting symbolic expression after exponentiation.
   */
  pow(expr, n) {
    return this._arithmetic('**', [expr, n]);
  }

  /**
   * Evaluates an operator with each supplied expression grouped as one operand.
   * @param {string} operator Python arithmetic operator.
   * @param {Array<PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string|number>} operands Input expressions.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} Result owned by this symbolic workspace.
   */
  _arithmetic(operator, operands) {
    this.checkLoaded();
    const expr = operands.map(value => '(' + this.getSymbolName(value) + ')').join(' ' + operator + ' ');
    const symbol = this._newSymbol();
    symbol.setValue(this.eval(`
      ${symbol.name} = ${expr}
      ${symbol.name}
    `));
    return symbol;
  }

  /**
   * Transposes a symbolic matrix expression.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} expr - The matrix expression to transpose.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The transposed matrix expression.
   */
  transp(expr) {
    this.checkLoaded();

    expr = this.getSymbolName(expr);

    var symbol = this._newSymbol();
    symbol.setValue(this.eval(`
      ${symbol.name} = (${expr}).T
      ${symbol.name}
    `));
    return symbol;
  }

  /**
   * Computes the inverse of a symbolic matrix expression.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} expr - The matrix expression to invert.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The inverse of the matrix expression.
   */
  inv(expr) {
    this.checkLoaded();

    expr = this.getSymbolName(expr);

    var symbol = this._newSymbol();
    symbol.setValue(this.eval(`
      ${symbol.name} = (${expr}).inv()
      ${symbol.name}
    `));
    return symbol;
  }

  /**
   * Computes the determinant of a symbolic matrix expression.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} expr - The matrix expression whose determinant is to be computed.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The determinant of the matrix expression.
   */
  det(expr) {
    this.checkLoaded();

    expr = this.getSymbolName(expr);

    var symbol = this._newSymbol();
    symbol.setValue(this.eval(`
      ${symbol.name} = (${expr}).det()
      ${symbol.name}
    `));
    return symbol;
  }

  /**
   * Differentiates a symbolic expression with respect to a variable.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} expr - The expression to differentiate.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} x - The variable with respect to which differentiation is performed.
   * @param {number} [n=1] - The order of differentiation.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The differentiated expression.
   */
  diff(expr, x, n = 1) {
    this.checkLoaded();

    expr = this.getSymbolName(expr);
    x = this.getSymbolName(x);

    var symbol = this._newSymbol();
    symbol.setValue(this.eval(`
      ${symbol.name} = diff(${expr}, ${x}, ${n})
      ${symbol.name}
    `));
    return symbol;
  }

  /**
   * Integrates a symbolic expression with respect to a variable.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} expr - The expression to integrate.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} x - The variable with respect to which integration is performed.
   * @param {Array<PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string>|undefined} lims - The limits of integration as [lower, upper]. If undefined, indefinite integration is performed.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The integrated expression.
   */
  intg(expr, x, lims) {
    this.checkLoaded();

    expr = this.getSymbolName(expr);
    x = this.getSymbolName(x);

    var symbol = this._newSymbol();
    if(lims) {
      var [lower, upper] = lims.map(limit => this.getSymbolName(limit));
      symbol.setValue(this.eval(`
        ${symbol.name} = integrate(${expr}, (${x}, ${lower}, ${upper}))
        ${symbol.name}
      `));
    } else {
      symbol.setValue(this.eval(`
        ${symbol.name} = integrate(${expr}, ${x})
        ${symbol.name}
      `));
    }
    return symbol;
  }

  /**
   * Substitutes a value into a symbolic expression.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} expr - The expression in which to substitute.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} x - The variable to substitute.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string|number|Array} val - The value or array of values to substitute.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The expression after substitution.
   */
  subs(expr, x, val) {
    this.checkLoaded();

    expr = this.getSymbolName(expr);
    x = this.getSymbolName(x);

    var symbol = this._newSymbol();
    if(Array.isArray(val)) {
      val = JSON.stringify(val);
      symbol.setValue(this.eval(`
        ${symbol.name} = [(${expr}).subs(${x}, val).evalf() for val in ${val}]
        ${symbol.name}
      `));
    } else {
      val = this.getSymbolName(val);
      if(this.jsl.inter.isNumber(val)) {
        symbol.setValue(this.eval(`
          ${symbol.name} = (${expr}).subs(${x}, ${val}).evalf()
          ${symbol.name}
        `));
      } else {
        symbol.setValue(this.eval(`
          ${symbol.name} = (${expr}).subs(${x}, ${val})
          ${symbol.name}
        `));
      }
    }
    return symbol;
  }

  /**
   * Simplifies a symbolic expression.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} expr - The expression to simplify.
   * @returns {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL} The simplified expression.
   */
  simplify(expr) {
    this.checkLoaded();

    expr = this.getSymbolName(expr);

    var symbol = this._newSymbol();
    symbol.setValue(this.eval(`
      ${symbol.name} = simplify(${expr})
      ${symbol.name}
    `));
    return symbol;
  }

  /**
   * Displays the LaTeX representation of a symbolic expression.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} expr - The expression to display in LaTeX format.
   * @returns {void}
   */
  showLatex(expr) {
    expr = this.getSymbolName(expr);
    this.jsl.inter.env.dispLatex(this.eval(`latex(${expr})`));
  }

  /**
   * Displays the LaTeX string of a symbolic expression.
   * @param {PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL|string} expr - The expression to convert to a LaTeX string.
   * @returns {void}
   */
  dispLatex(expr) {
    expr = this.getSymbolName(expr);
    this.jsl.inter.env.disp(this.eval(`latex(${expr})`));
  }

  /**
   * Clears all symbolic variables and resets the symbolic math environment.
   * @returns {void}
   */
  clear() {
    this._runtime.clear();
    if(this.loaded) {
      this.loaded = false;
      this._var_counter = 0;
      this._resetGlobals(this.pyodide);
      this.loaded = true;
    }
  }
}

exports.PRDC_JSLAB_SYMBOLIC_MATH_SYMPY = PRDC_JSLAB_SYMBOLIC_MATH_SYMPY;

/**
 * Class for JSLAB symbolic math symbol.
 */
class PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL {
  #jsl;
  #lifetime;

  /**
   * Constructs a symbolic math symbol with a name and initial value.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   * @param {string} name - The name of the symbolic variable.
   * @param {*} value - The initial value of the symbolic variable.
   * @param {AbortSignal} lifetime Symbolic session that owns the variable name.
   */
  constructor(jsl, name, value, lifetime) {
    this.#jsl = jsl;
    this.#lifetime = lifetime;
    this.name = name;
    this.value = value;
  }

  /**
   * Returns the engine name only in the session that created the handle.
   * @param {AbortSignal} lifetime Session evaluating the expression.
   * @returns {string} Current engine variable name.
   */
  _nameForLifetime(lifetime) {
    if(this.#lifetime !== lifetime) throw new Error(this.#jsl.inter.lang.string(792));
    return this.name;
  }

  /**
   * Sets the value of the symbolic variable.
   * @param {*} value - The new value to assign to the symbolic variable.
   * @returns {void}
   */
  setValue(value) {
    this.value = value;
    this.parsed_value = PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL._parse(String(value));
  }

  /**
   * Decodes symbolic engine output, retaining nested lists and symbolic entries.
   * @param {*} result
   * @returns {*}
   */
  static _parse(result) {
    result = result.trim().replace(/^matrix(?=\[)/, '');
    if(result.startsWith('Matrix([') && result.endsWith(')')) {
      return this._parse(result.slice(7, -1));
    }
    if(/^Matrix\(0, \d+, \[\]\)$/.test(result)) {
      return [];
    }
    if(!result.startsWith('[') || !result.endsWith(']')) {
      return result && !isNaN(result) ? Number(result) : result;
    }
    const values = [];
    let start = 1;
    let depth = 0;
    let quoted = false;
    for(let index = 1; index < result.length - 1; index++) {
      const character = result[index];
      if(character === '\\' && quoted) {
        index++;
      } else if(character === '"') {
        quoted = !quoted;
      } else if(!quoted) {
        if('([{'.includes(character)) {
          depth++;
        } else if(')]}'.includes(character)) {
          depth--;
        } else if(character === ',' && depth === 0) {
          values.push(this._parse(result.slice(start, index)));
          start = index + 1;
        }
      }
    }
    if(start < result.length - 1) {
      values.push(this._parse(result.slice(start, -1)));
    }
    return values;
  }

  /**
   * Returns a string representation of the vector.
   * @returns {string} The string representation in the format 'Vector(x:, y:, z:)'.
   */
  toString() {
    return 'Symbolic(' + this.#jsl.inter.format.safeStringify(this.toJSON(), 3) + ')';
  }

  /**
   * Converts the symbolic value to a numeric value.
   * @returns {*} The numeric representation of the symbolic value.
   */
  toNumeric() {
    return this.parsed_value;
  }

  /**
   * Converts the symbolic value to a JSON string.
   * @returns {string} The JSON string representation of the symbolic value.
   */
  toJSON() {
    if(typeof this.parsed_value === 'undefined') {
      return this.name;
    }
    return this.parsed_value;
  }

  /**
   * Converts the object to a safe JSON representation.
   * @returns {Object} The safe JSON representation of the object.
   */
  toSafeJSON() {
    return this.toJSON();
  }

  /**
   * Converts the object to a pretty string representation.
   * @returns {string} The pretty string representation of the object.
   */
  toPrettyString() {
    return this.toString();
  }
}

exports.PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL = PRDC_JSLAB_SYMBOLIC_MATH_SYMBOL;
