/**
 * @file JSLAB library docs submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for JSLAB docs submodule.
 */
class PRDC_JSLAB_LIB_DOCS {

  /**
   * Initializes docs submodule and loads generated documentation index.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    this.jsl = jsl;
    this._docs = JSON.parse(
      this.jsl.inter.env.readFileSync(this.jsl.app_path + '/docs/documentation.json', 'utf8')
    );
  }

  /**
   * Retrieves documentation in JSON format based on the provided name and type.
   * @param {string} [name] - The name of the documentation item.
   * @param {string} [type] - The type of the documentation (e.g., 'category').
   * @returns {string|undefined} The JSON string of the documentation or undefined if not found.
   */
  helpToJSON(name, type) {
    if(!name) {
      return this.jsl.setDepthSafeStringify(this._docs, 4);
    }

    if(type === 'category' && !name.includes('.')) {
      for(const data of Object.values(this._docs)) {
        if(Object.hasOwn(data, name)) return this.jsl.setDepthSafeStringify(data[name], 4);
      }
    } else {
      const entry = this._findDocumentedSymbol(name);
      if(entry) return this.jsl.setDepthSafeStringify({ ...entry.result, type: entry.type, category: entry.category }, Infinity);
    }
    this.jsl.inter.env.error('@help: ' + this.jsl.inter.lang.string(218) + name);
  }

  /** Serializes help for host automation and Assistant requests. */
  _formatHelp(name, type) {
    const help = this.helpToJSON(name, type);
    return String(this.jsl.inter.format.safeStringify(help, undefined, false)).slice(0, 64000);
  }

  /**
   * Retrieves documentation based on the provided name and type.
   * @param {string} name - The name of the documentation item.
   * @param {string} type - The type of the documentation.
   * @returns {string|undefined} The JSON string of the documentation or undefined if not found.
   */
  help(name, type) {
    return this.helpToJSON(name, type);
  }

  /**
   * Retrieves documentation based on the provided name and type.
   * @param {string} name - The name of the documentation item.
   * @param {string} type - The type of the documentation.
   * @returns {string|undefined} The JSON string of the documentation or undefined if not found.
   */
  doc(name, type) {
    return this.help(name, type);
  }

  /**
   * Retrieves documentation based on the provided name and type.
   * @param {string} name - The name of the documentation item.
   * @param {string} type - The type of the documentation.
   * @returns {string|undefined} The JSON string of the documentation or undefined if not found.
   */
  documentation(name, type) {
    return this.help(name, type);
  }

  /**
   * Searches the documentation for methods that match all words in the given query, regardless of order.
   * @param {string} query - The search query containing keywords to match within the documentation.
   * @returns {Array<Object>} Array of matching documentation entries, each entry containing `type` and `category` properties.
   */
  helpSearch(query) {
    var obj = this;
    var query_words = query.toLowerCase().split(' ');
    var results = {};
    Object.keys(this._docs).forEach(function(type) {
      Object.keys(obj._docs[type]).forEach(function(category) {
        Object.keys(obj._docs[type][category]).forEach(function(member) {
          var member_obj = obj._docs[type][category][member];
          var str = JSON.stringify(member_obj).toLowerCase();
          var match = query_words.every((word) => str.includes(word));
          if(match) {
            results[member] = { ...member_obj, type, category };
          }
        });
      });
    });
    return results;
  }

  /**
   * Searches the documentation for methods that match all words in the given query, regardless of order.
   * @param {string} query - The search query containing keywords to match within the documentation.
   * @returns {Array<Object>} Array of matching documentation entries, each entry containing `type` and `category` properties.
   */
  docSearch(query) {
    return this.helpSearch(query);
  }

  /**
   * Searches the documentation for methods that match all words in the given query, regardless of order.
   * @param {string} query - The search query containing keywords to match within the documentation.
   * @returns {Array<Object>} Array of matching documentation entries, each entry containing `type` and `category` properties.
   */
  documentationSearch(query) {
    return this.helpSearch(query);
  }

  /**
   * Searches documentation by keyword and prints matching symbols.
   * MATLAB-compatible alias for documentation search.
   * @param {string} query Search query.
   * @returns {Array<string>} Matching summary lines.
   */
  lookfor(query) {
    if(typeof query !== 'string' || !query.trim().length) {
      this.jsl.inter.env.error('@lookfor: expected a search query.');
      this.jsl.no_ans = true;
      this.jsl.ignore_output = true;
      return [];
    }
    var matches = this.documentationSearch(query.trim());
    var names = Object.keys(matches || {}).sort();
    var lines = names.map(function(name) {
      var item = matches[name] || {};
      var description = item.description || '';
      return description ? (name + ' - ' + description) : name;
    });

    if(lines.length) {
      if(typeof this.jsl.inter.env.dispMonospaced === 'function') {
        this.jsl.inter.env.dispMonospaced(lines.join('\n'));
      } else {
        this.jsl.inter.env.disp(lines.join('\n'));
      }
    } else {
      this.jsl.inter.env.disp('@lookfor: no matches found.');
    }
    this.jsl.no_ans = true;
    this.jsl.ignore_output = true;
    return lines;
  }

  /**
   * Opens the source file and navigates to the specified line based on the provided name.
   * @param {string} name - The name of the source to locate.
   * @returns {void}
   */
  source(name) {
    const entry = this._findDocumentedSymbol(name);
    if(entry?.result.source_filename) {
      const { result, member } = entry;
      const method = this._readDocumentedMethod(result, member);
      this.jsl.inter.env.editor(this.jsl.app_path + '/js/sandbox/' + result.source_filename,
        method?.loc.start.line ?? result.source_lineno);
      return;
    }
    this.jsl.inter.env.error('@source: ' + this.jsl.inter.lang.string(220) + name);
  }

  /**
   * Resolves global commands and qualified library methods in the generated index.
   * @param {string} name Command name or qualified library method.
   * @returns {Object|undefined} Matched entry and its category.
   */
  _findDocumentedSymbol(name) {
    if(typeof name !== 'string') return;
    const parts = name.split('.');
    if(parts.length === 2) {
      const [category, member] = parts;
      const data = this._docs.lib[category];
      if(data && Object.hasOwn(data, member) && data[member]) {
        return { result: data[member], type: 'lib', category, member };
      }
    } else {
      for(const [category, data] of Object.entries(this._docs.global)) {
        if(Object.hasOwn(data, name) && data[name]) {
          return { result: data[name], type: 'global', category, member: name };
        }
      }
    }
  }

  /**
   * Resolves the current source method even when generated documentation offsets are stale.
   * @param {Object} result Documentation entry.
   * @param {string} name Documented method name.
   * @returns {Object|undefined} Parsed method, if its source is available.
   */
  _readDocumentedMethod(result, name) {
    const env = this.jsl.inter.env;
    const filename = result.source_filename;
    if(!filename || !env.babel_parser || !env.recast) return;
    const source = env.readFileSync(this.jsl.app_path + '/js/sandbox/' + filename, 'utf8');
    if(typeof source !== 'string' || !source.length) return;
    let cached = this._source_methods;
    if(cached?.filename !== filename || cached.source !== source) {
      let ast;
      try {
        ast = env.babel_parser.parse(source, { sourceType: 'unambiguous' });
      } catch(error) {
        if(!(error instanceof SyntaxError) && error.name !== 'SyntaxError') throw error;
        return;
      }
      const methods = new Map();
      env.recast.visit(ast, {
        visitClassMethod(path) {
          const node = path.node;
          const key = node.key.name || node.key.value;
          if(!methods.has(key)) methods.set(key, []);
          methods.get(key).push(node);
          return false;
        }
      });
      cached = this._source_methods = { filename, source, methods };
    }
    let method;
    for(const node of cached.methods.get(name) || []) {
      if(!method || Math.abs(node.loc.start.line - result.source_lineno) <
                    Math.abs(method.loc.start.line - result.source_lineno)) {
        method = node;
      }
    }
    return method;
  }

  /**
   * Showing graph of function.
   * @param {string} name - The name of the function.
   * @returns {Promise<void>}
   */
  async docGraph(name) {
    var obj = this;
    function _docGraph(name) {
      const entry = obj._findDocumentedSymbol(name);
      var called = new Set();
      if(entry) {
        const method = entry.result.kind === 'function' && obj._readDocumentedMethod(entry.result, entry.member);
        if(method) {
          obj.jsl.inter.env.recast.visit(method, {
            visitCallExpression(path) {
              var { callee } = path.node;
              var fn_name;

              if(callee.type === 'Identifier') {
                fn_name = callee.name;
              } else if(
                callee.type === 'MemberExpression' &&
                callee.property.type === 'Identifier'
              ) {
                fn_name = callee.property.name;
              }

              if(fn_name) {
                called.add(fn_name);
              }
              this.traverse(path);
            },
          });
        }

        var lines = ['graph TD', `  root["${name}"]`];
        var id = 0;
        for(var fn of called) {
          id = id + 1;
          lines.push(`  root --> id${id}["${fn}"]`);
        }
        return lines.join('\n');
      }
      obj.jsl.inter.env.error('@docGraph: ' + obj.jsl.inter.lang.string(218) + name);
      return false;
    }

    var graph = _docGraph(name);
    if(graph) {
      const signal = this.jsl.inter.execution?.signal();
      var graph_win = await this.jsl.inter.windows.showMermaidGraph(graph);
      const { gui } = this.jsl.inter;
      if(signal?.aborted || gui._getWindowLifetime(graph_win).closed) return;
      const document = graph_win.document;
      document.custom_style.textContent += '.node { cursor: pointer; }';
      gui._listenInput(document, 'click', async (e) => {
        var node = e.target?.closest?.('.node');
        if(!node) {
          return;
        }
        const labelEl = node.querySelector('.nodeLabel');
        if(!labelEl) {
          return;
        }
        const new_graph = _docGraph(labelEl.textContent.trim());
        if(new_graph) {
          await graph_win.showGraph(new_graph);
        }
      });
    }
  }
}

exports.PRDC_JSLAB_LIB_DOCS = PRDC_JSLAB_LIB_DOCS;
