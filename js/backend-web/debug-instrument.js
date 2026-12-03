/**
 * @file Automatic source checkpoints for the isolated browser worker debugger
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Instruments scientific source for browser debugger pauses and source mapping.
 */
class PRDC_JSLAB_WEB_DEBUG_INSTRUMENT {

  /**
   * Reads the original source embedded in a debugger-instrumented method.
   * @param {string} source Function source including generated checkpoints.
   * @param {Object} parser JavaScript parser for the debugger runtime.
   * @returns {string|undefined} Original method source when marked by the debugger.
   */
  static originalMethodSource(source, parser) {
    const marker = 'JSLAB_ORIGINAL_METHOD:';
    if(!source.includes('/*' + marker)) return;
    try {
      const method = parser.parseExpression('({' + source + '\n})').properties?.[0];
      const frame = method?.body?.body[0];
      const comment = frame?.leadingComments?.find(item => item.type === 'CommentBlock' && item.value.startsWith(marker));
      if(comment && /^__jslab_frame_\d+__$/.test(frame.declarations?.[0]?.id.name || '')) {
        return JSON.parse(comment.value.slice(marker.length));
      }
    } catch(error) {
      return undefined;
    }
  }

  /**
   * Adds synchronous checkpoints without changing function return conventions.
   * @param {*} ast
   * @param {*} recast
   * @param {*} runtime_identifier
   * @param {*} script
   * @returns {void}
   */
  static instrumentWebDebug(ast, recast, runtime_identifier, script) {
    const b = recast.types.builders;
    const function_ids = new WeakMap();
    const function_sources = new WeakMap();
    let sequence = 0;
    recast.types.visit(ast, {
      visitCatchClause(path) {
        // The scope analyser expects a pattern even for an optional catch binding.
        if(!path.node.param) path.node.param = b.identifier('__jslab_caught_' + (++sequence) + '__');
        this.traverse(path);
      },
      visitFunction(path) {
        if(path.node.loc) {
          function_ids.set(path.node, b.identifier('__jslab_frame_' + (++sequence) + '__'));
          const node = path.node;
          const callable = node.type === 'ClassMethod' && node.static ? { ...node, static: false } : node;
          function_sources.set(node, recast.print(callable).code);
        }
        this.traverse(path);
      }
    });
    function frameId(path) {
      for(let parent = path.parentPath; parent; parent = parent.parentPath) {
        if(function_ids.has(parent.value)) {
          return function_ids.get(parent.value);
        }
      }
      return b.nullLiteral();
    }
    const receiver = () => b.memberExpression(b.memberExpression(b.memberExpression(
      b.identifier(runtime_identifier), b.identifier('inter')), b.identifier('execution')), b.identifier('debugger_runtime'));
    const call = (method, args) => b.callExpression(b.memberExpression(receiver(), b.identifier(method)), args);
    const evaluator = () => b.arrowFunctionExpression([b.identifier('__jslab_debug_expression__')],
      b.callExpression(b.identifier('eval'), [b.identifier('__jslab_debug_expression__')]));
    function metadata(path, force = false, stop = false) {
      const names = new Set();
      for(let scope = path.scope; scope; scope = scope.parent) {
        for(const name of Object.keys(scope.getBindings())) {
          if(name !== runtime_identifier && !name.startsWith('__jslab_')) {
            names.add(name);
          }
        }
      }
      let caught = false;
      for(let parent = path; parent?.parentPath; parent = parent.parentPath) {
        if(/Function|Method/.test(parent.value?.type || '')) {
          break;
        }
        if(parent.name === 'block' && parent.parentPath.value?.type === 'TryStatement' && parent.parentPath.value.handler) {
          caught = true;
        }
      }
      const location = path.node.loc?.start || { line: 1, column: 0 };
      return { path: script, line: location.line, column: location.column + 1,
        end_line: path.node.loc?.end.line || location.line, names: Array.from(names), caught, force, stop };
    }
    function checkpoint(path, force = false, stop = false) {
      return b.expressionStatement(call('checkpoint', [b.stringLiteral(JSON.stringify(metadata(path, force, stop))), evaluator(), frameId(path)]));
    }
    function loop(path) {
      const point = checkpoint(path);
      this.traverse(path);
      const body = path.node.body;
      if(body.type === 'BlockStatement') {
        body.body.unshift(point);
      } else {
        path.node.body = b.blockStatement([point, body]);
      }
      return false;
    }
    recast.types.visit(ast, {
      visitCatchClause(path) {
        this.traverse(path);
        if(path.node.param?.type === 'Identifier') {
          path.node.body.body.unshift(
            b.expressionStatement(call('caught', [path.node.param])));
        }
        return false;
      },
      visitThrowStatement(path) {
        const data = metadata(path);
        this.traverse(path);
        path.node.argument = call('raise', [path.node.argument, b.stringLiteral(JSON.stringify(data)), evaluator(), frameId(path)]);
        return false;
      },
      visitForStatement: loop, visitWhileStatement: loop, visitDoWhileStatement: loop,
      visitForInStatement: loop, visitForOfStatement: loop,
      visitDebuggerStatement(path) {
        path.replace(checkpoint(path, true));
        return false;
      },
      visitStatement(path) {
        const node = path.node;
        const alias = node.type === 'ExpressionStatement' && node.expression.type === 'Identifier' &&
          ['pause', 'debug', 'breakpoint', 'stoppoint', 'keyboard'].includes(node.expression.name) &&
          !path.scope.lookup(node.expression.name) ? node.expression.name : null;
        const point = checkpoint(path, !!alias, alias === 'stoppoint');
        this.traverse(path);
        if(alias) {
          path.replace(point);
          return false;
        }
        if(!node.loc || ['BlockStatement', 'EmptyStatement', 'LabeledStatement', 'FunctionDeclaration', 'ClassBody'].includes(node.type) ||
            path.parentPath?.parentPath?.value?.type === 'ClassBody') {
          return false;
        }
        if(node.type === 'VariableDeclaration' && ['init', 'left'].includes(path.name)) {
          return false;
        }
        if(Array.isArray(path.parentPath.value)) {
          path.replace(point, node);
        } else if(['consequent', 'alternate', 'body'].includes(path.name)) {
          path.replace(b.blockStatement([point, node]));
        }
        return false;
      }
    });
    // Retain real lexical closures for live functions, including synchronous callers.
    // Generated debugger closures have no source location and must not be wrapped.
    recast.types.visit(ast, {
      visitFunction(path) {
        if(!path.node.loc) {
          return false;
        }
        const data = metadata(path);
        this.traverse(path);
        const node = path.node;
        if(node.body.type !== 'BlockStatement') {
          node.body = b.blockStatement([b.returnStatement(node.body)]);
        }
        const body = node.body.body;
        const id = function_ids.get(node);
        const error = b.identifier(id.name.replace('frame', 'error'));
        const enter = b.expressionStatement(b.assignmentExpression('=', id,
          call('enter', [b.stringLiteral(JSON.stringify(data)), evaluator()])));
        const handler = b.catchClause(error, null, b.blockStatement([
          b.expressionStatement(call('exception', [error, id])), b.throwStatement(error)
        ]));
        const frame = b.variableDeclaration('let', [b.variableDeclarator(id, b.nullLiteral())]);
        if(['ClassMethod', 'ObjectMethod'].includes(node.type) && node.kind === 'method') {
          const source = JSON.stringify(function_sources.get(node)).replaceAll('*', '\\u002a');
          const comment = b.commentBlock('JSLAB_ORIGINAL_METHOD:' + source, true, false);
          frame.comments = [comment];
        }
        node.body.body = [frame, b.tryStatement(b.blockStatement([enter, ...body]), handler,
            b.blockStatement([b.expressionStatement(call('leave', [id]))]))];
      }
    });

    const registrations = new Map();
    recast.types.visit(ast, {
      visitFunction(path) {
        const source = function_sources.get(path.node);
        if(!source) {
          return false;
        }
        this.traverse(path);
        const node = path.node;
        if(node.type === 'FunctionDeclaration' && node.id && Array.isArray(path.parentPath.value)) {
          const list = path.parentPath.value;
          if(!registrations.has(list)) {
            registrations.set(list, []);
          }
          registrations.get(list).push(b.expressionStatement(call('rememberFunction', [b.identifier(node.id.name), b.stringLiteral(source)])));
        } else if(['FunctionExpression', 'ArrowFunctionExpression'].includes(node.type)) {
          const parent = path.parentPath.value;
          const name = parent.type === 'VariableDeclarator' ? parent.id?.name : parent.type === 'ObjectProperty' ? parent.key?.name || parent.key?.value : '';
          path.replace(call('rememberFunction', [node, b.stringLiteral(source), b.stringLiteral(String(name || ''))]));
        }
        return false;
      }
    });
    for(const [list, statements] of registrations) {
      list.unshift(...statements);
    }

  }
}


exports.instrumentWebDebug = PRDC_JSLAB_WEB_DEBUG_INSTRUMENT.instrumentWebDebug;
exports.PRDC_JSLAB_WEB_DEBUG_INSTRUMENT = PRDC_JSLAB_WEB_DEBUG_INSTRUMENT;
