/**
 * @file Function source serialization for isolated JSLAB workers
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Prepares callable source that can be evaluated in a separate workspace.
 */
class PRDC_JSLAB_WORKER_FUNCTION {
  static #sources = new WeakMap();

  /**
   * Serializes a function expression or a standalone method body.
   * @param {Object} jsl Runtime that owns the function.
   * @param {Function|string} operation Function, method, or supplied expression.
   * @returns {string} JavaScript expression yielding the worker callable.
   */
  static serialize(jsl, operation) {
    if(typeof operation === 'string' && operation.trim()) return operation;
    if(typeof operation !== 'function') throw new TypeError('Expected a worker function or function source.');

    const original = jsl.inter.execution.debugger_runtime?.originalFunctionSource(operation);
    const source = original || Function.prototype.toString.call(operation);
    const cached = this.#sources.get(operation);
    if(cached?.source === source) return cached.expression;

    const parser = jsl.inter.env.babel_parser;
    let expression = source;
    try {
      parser.parseExpression(source);
    } catch(error) {
      expression = this.#serializeMethod(parser, source);
    }
    this.#sources.set(operation, { source, expression });
    return expression;
  }

  /**
   * Recreates a method without evaluating its original property key.
   * @param {Object} parser Runtime JavaScript parser.
   * @param {string} source Original method source.
   * @returns {string} Expression referencing a method in a new class.
   */
  static #serializeMethod(parser, source) {
    const wrapped = '({' + source + '\n})';
    let method;
    try {
      const { properties } = parser.parseExpression(wrapped);
      if(properties?.length === 1) method = properties[0];
    } catch(error) {
      throw new TypeError('Cannot serialize this worker function. Use a JavaScript function or method with source code.', { cause: error });
    }
    if(method?.type !== 'ObjectMethod' || method.kind !== 'method') {
      throw new TypeError('Cannot serialize this worker function. Use a JavaScript function or method with source code.');
    }
    const parameters = method.params.map(param => wrapped.slice(param.start, param.end)).join(', ');
    const body = wrapped.slice(method.body.start, method.body.end);
    const modifiers = (method.async ? 'async ' : '') + (method.generator ? '*' : '');
    return '(class { static ' + modifiers + 'work(' + parameters + ') ' + body + ' }).work';
  }
}

exports.PRDC_JSLAB_WORKER_FUNCTION = PRDC_JSLAB_WORKER_FUNCTION;
