/**
 * @file Build static web scaffold for JSLAB
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for dev build web operations.
 */
class PRDC_JSLAB_DEV_BUILD_WEB_HELPER {

  /**
   * Limits optional GUI instrumentation to application interaction code.
   * @param {string} filename Source filename.
   * @returns {boolean}
   */
  static isGuiSource(filename) {
    var relative = path.relative(app_root, filename).replace(/\\/g, '/');
    // Worker protocols and sandbox startup run outside the GUI handler inventory.
    if(/^js\/backend-web\/(init-(sandbox|worker)|worker-(children|modules|ui|debugger-runtime)|sandbox-(modules|startup)|remote-ui|debug-instrument)\.js$/.test(relative)) {
      return false;
    }
    return /^(js\/(backend-web|main|editor|code|windows|presentation-editor)\/.*\.js|lib\/PRDC_(TABS|PANEL|POPUP)\/.*\.js)$/.test(relative) &&
      !relative.endsWith('node-compatibility.js') && !relative.endsWith('presentation-viewer.js');
  }

  /**
   * Handles inject scripts before body close.
   * @param {*} html Html.
   * @param {*} scripts Scripts.
   * @returns {*}
   */
  static injectScriptsBeforeBodyClose(html, scripts) {
    if(!Array.isArray(scripts) || !scripts.length) {
      return html;
    }
    return html.replace('</body>', scripts.join('\n') + '\n</body>');
  }

  /**
   * Prepares an HTML document for iframe srcdoc usage from the web shell.
   * @param {string} html
   * @param {string[]} [scripts]
   * @returns {string}
   */
  static createSrcdocTemplate(html, scripts) {
    return PRDC_JSLAB_DEV_BUILD_WEB_HELPER.injectScriptsBeforeBodyClose(
      String(html || '').replace('<head>', '<head>\n  <base href="%WEB_HTML_BASE%">'),
      scripts
    );
  }

  /**
   * Prepares an HTML document for iframe srcdoc usage with a custom base href.
   * @param {string} html
   * @param {string} base_href
   * @param {string[]} [scripts]
   * @returns {string}
   */
  static createSrcdocTemplateWithBase(html, base_href, scripts) {
    return PRDC_JSLAB_DEV_BUILD_WEB_HELPER.injectScriptsBeforeBodyClose(
      String(html || '').replace('<head>', '<head>\n  <base href="' + base_href + '">'),
      scripts
    );
  }

  /**
   * Converts the Electron URL window template into a browser iframe wrapper.
   * @param {string} html
   * @returns {string}
   */
  static createWebUrlWindowTemplate(html) {
    var out = html
      .replace(/<webview\b/g, '<iframe')
      .replace(/<\/webview>/g, '</iframe>');
    return PRDC_JSLAB_DEV_BUILD_WEB_HELPER.injectScriptsBeforeBodyClose(out, [
      '<script type="text/javascript">',
      '(function() {',
      '  var iframe = document.getElementById("webview");',
      '  window.webview = iframe;',
      '  if(iframe && typeof iframe.send != "function") {',
      '    iframe.send = function(_channel, payload) {',
      '      try {',
      '        if(this.contentWindow && typeof this.contentWindow.postMessage == "function") {',
      '          this.contentWindow.postMessage(payload, "*");',
      '        }',
      '      } catch {}',
      '    };',
      '  }',
      '})();',
      '</script>'
    ]);
  }

  /**
   * Creates a simple placeholder window for unsupported web-only windows.
   * @param {string} title
   * @param {string} message
   * @returns {string}
   */
  static createUnsupportedWindowTemplate(title, message) {
    return [
      '<!DOCTYPE html>',
      '<html>',
      '<head>',
      '  <meta charset="UTF-8">',
      '  <title>' + title + '</title>',
      '  <link rel="stylesheet" type="text/css" href="../css/basic.css" />',
      '  <link rel="stylesheet" type="text/css" href="../font/roboto.css" />',
      '  <style>',
      '    html, body { height: 100%; margin: 0; }',
      '    body { display: flex; align-items: center; justify-content: center; background: #fff; font-family: Roboto, Arial; }',
      '    .message { max-width: 520px; padding: 24px 28px; color: #333; border: 1px solid #ddd; box-shadow: 0 2px 12px rgba(0,0,0,0.08); }',
      '    .message h1 { margin: 0 0 12px; font-size: 20px; font-weight: 600; }',
      '    .message p { margin: 0; font-size: 14px; line-height: 1.5; }',
      '  </style>',
      '</head>',
      '<body>',
      '  <div class="message">',
      '    <h1>' + title + '</h1>',
      '    <p>' + message + '</p>',
      '  </div>',
      '</body>',
      '</html>'
    ].join('\n');
  }

  /**
   * Serializes JSON for safe generated script embedding.
   * @param {*} value
   * @returns {string}
   */
  static stringifyForInlineScript(value) {
    return JSON.stringify(value)
      .replace(/<\/script/gi, '<\\/script')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }

  /**
   * Extracts a complete root div block by id from an HTML document.
   * @param {string} html
   * @param {string} id
   * @returns {string}
   */
  static extractDivById(html, id) {
    var marker = `id="${id}"`;
    var marker_index = html.indexOf(marker);
    if(marker_index < 0) {
      throw new Error('Missing HTML block #' + id);
    }

    var start_index = html.lastIndexOf('<div', marker_index);
    if(start_index < 0) {
      throw new Error('Missing start div for #' + id);
    }

    var div_tag = /<\/?div\b[^>]*>/gi;
    div_tag.lastIndex = start_index;
    var depth = 0;
    var match;
    while((match = div_tag.exec(html))) {
      if(match[0][1] == '/') {
        depth--;
        if(depth === 0) {
          return html.slice(start_index, div_tag.lastIndex);
        }
      } else {
        depth++;
      }
    }

    throw new Error('Unclosed div for #' + id);
  }

  /**
   * Rewrites local relative paths for dist-web root HTML.
   * @param {string} html
   * @returns {string}
   */
  static rebaseWebRootPaths(html) {
    return String(html || '').replace(/\.\.\//g, './');
  }

  /**
   * Builds shared web fragments from the Electron main window HTML.
   * @param {string} main_html
   * @returns {Object<string, string>}
   */
  static buildSharedMainFragments(main_html) {
    var info_block = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'info-container'))
      .replace(/<div class=['"]app-version['"]><\/div>/, '<div class="app-version"><str sid="8"></str> %APP_VERSION%</div>');

    var settings_block = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'settings-container'))
      .replace('<select name="set-language" class="set-language">', '<select id="language-select" name="set-language" class="set-language">')
      .replace("<input autocomplete=\"off\" type=\"text\" name=\"N-history-max\" class=\"N-history-max\" str=\"535\" value=\"20\">", "<input id=\"history-max-input\" autocomplete=\"off\" type=\"text\" name=\"N-history-max\" class=\"N-history-max\" str=\"535\" value=\"20\">")
      .replace('<button class="change-settings">', '<button id="settings-apply-button" class="change-settings">')
      .replace(/for="set-language"/g, 'for="language-select"')
      .replace(/for="N-history-max"/g, 'for="history-max-input"');

    var command_window_settings = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'command-window-settings'))
      .replace("<input autocomplete=\"off\" type=\"text\" name=\"N-messages-max\" class=\"N-messages-max\" str=\"509\" value=\"\">", "<input id=\"command-window-messages-max-input\" autocomplete=\"off\" type=\"text\" name=\"N-messages-max\" class=\"N-messages-max\" str=\"509\" value=\"\">")
      .replace('<button class="change-settings">', '<button id="command-window-settings-apply" class="change-settings">')
      .replace(/for="N-messages-max"/g, 'for="command-window-messages-max-input"');

    var command_window_log = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'command-window-log'))
      .replace('<input class="write-timestamps" type="checkbox" name="write-timestamps" value="1" checked>', '<input id="command-window-write-timestamps" class="write-timestamps" type="checkbox" name="write-timestamps" value="1" checked>')
      .replace('<button class="save-log">', '<button id="command-window-save-log" class="save-log">');

    var command_window_history = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'command-window-history'))
      .replace('<ul class="history-panel panel" tabindex="0">', '<ul id="command-window-history-list" class="history-panel panel" tabindex="0">');

    var inspector_input_block = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'inspector-input-container'))
      .replace(
        /<label id="inspector-input-label-1" for="inspector-input-field-1"><\/label>\s*<input id="inspector-input-field-1" type="text" autocomplete="off" spellcheck="false">/,
        '<div id="inspector-input-row-1" class="float-input">\n          <input id="inspector-input-field-1" type="text" autocomplete="off" spellcheck="false" placeholder=" ">\n          <label class="float-label" id="inspector-input-label-1" for="inspector-input-field-1"></label>\n          </div>'
      )
      .replace(
        /<div id="inspector-input-row-2">\s*<label id="inspector-input-label-2" for="inspector-input-field-2"><\/label>\s*<input id="inspector-input-field-2" type="text" autocomplete="off" spellcheck="false">\s*<\/div>/,
        '<div id="inspector-input-row-2" class="float-input">\n            <input id="inspector-input-field-2" type="text" autocomplete="off" spellcheck="false" placeholder=" ">\n            <label class="float-label" id="inspector-input-label-2" for="inspector-input-field-2"></label>\n          </div>'
      );

    return {
      '%WEB_FOLDER_NAVIGATION%': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'folder-navigation-container')),
      '%WEB_PATHS_DIALOGS%': ['paths-container', 'script-path-container'].map(id => PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, id))).join('\n'),
      '%WEB_COMMAND_WINDOW_DIALOGS%': [
        command_window_settings,
        command_window_log,
        command_window_history
      ].join('\n\n'),
      '%WEB_WORKSPACE_CONTEXT_MENU%': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'workspace-context-menu')),
      '%WEB_FILE_BROWSER_CONTEXT_MENU%': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'file-browser-context-menu')),
      '%WEB_HELP_CONTAINER%': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'help-container')),
      '%WEB_INFO_CONTAINER%': info_block,
      '%WEB_INSPECTOR_INPUT_CONTAINER%': inspector_input_block,
      '%WEB_SETTINGS_CONTAINER%': settings_block,
      '%WEB_SANDBOX_STATS_POPUP%': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.rebaseWebRootPaths(PRDC_JSLAB_DEV_BUILD_WEB_HELPER.extractDivById(main_html, 'sandbox-stats-popup'))
    };
  }

  /**
   * Builds the browser editor HTML from the Electron editor source.
   * @param {string} editor_html
   * @returns {string}
   */
  static buildWebEditorHtml(editor_html) {
    var web_editor_layout_style = [
      '    <style id="web-editor-layout-overrides">',
      '      body {',
      '        position: relative;',
      '        min-height: 100vh;',
      '        overflow: hidden;',
      '      }',
      '      #code {',
      '        position: absolute;',
      '        top: 74px;',
      '        left: 0;',
      '        right: 0;',
      '        bottom: 0;',
      '      }',
      '      html.editor-search-all-open #code {',
      '        bottom: calc(var(--editor-search-all-panel-height) + 17px);',
      '      }',
      '    </style>'
    ].join('\n');

    var script_tail = [
      '    <script>',
      '      window.__JSLAB_WEB_EDITOR_FILE__ = %WEB_EDITOR_FILE%;',
      '      window.__JSLAB_WEB_EDITOR_LINE__ = %WEB_EDITOR_LINE%;',
      '    </script>',
      '',
      '    <script type="text/javascript" src="../lib/draggabilly-2.3.0/draggabilly-2.3.0.min.js"></script>',
      '    <script type="text/javascript" src="../lib/PRDC_TABS/PRDC_TABS.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/lib/codemirror.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/selection/active-line.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/foldcode.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/foldgutter.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/brace-fold.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/indent-fold.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/comment-fold.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/display/rulers.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/edit/matchbrackets.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/lint/lint.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/hint/show-hint.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/search/searchcursor.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/scroll/annotatescrollbar.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/search/matchesonscrollbar.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/search/jump-to-line.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/search/match-highlighter.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/comment/comment.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/mode/javascript/javascript.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/mode/clike/clike.js"></script>',
      '',
      '    <script type="text/javascript" src="../lib/jquery-3.7.0/jquery-3.7.0.min.js"></script>',
      '    <script type="text/javascript" src="../js/code/custom-javascript-hint.js"></script>',
      '    <script type="text/javascript" src="../js/code/dialog-search.js"></script>',
      '',
      '    <script type="text/javascript" src="../js/init-frame.js"></script>',
      '    <script type="text/javascript" src="../js/init-editor.js"></script>',
      '  </body>'
    ].join('\n');

    return editor_html
      .replace('<style id="dynamic-style-rules"></style>', '<style id="dynamic-style-rules"></style>\n' + web_editor_layout_style)
      .replace(/\s*<ul id="window-controls">[\s\S]*?<\/ul>/, '\n')
      .replace('<div class="tabs-content"></div>', '<div class="tabs-content" id="editor-tabs-content"></div>')
      .replace(/\s*<script>if \(typeof module === 'object'\) \{window\.module = module; module = undefined;\}<\/script>\s*/, '\n\n')
      .replace(/<script type="text\/javascript" src="\.\.\/lib\/draggabilly-2\.3\.0\/draggabilly-2\.3\.0\.min\.js"><\/script>[\s\S]*?<\/body>/, script_tail);
  }

  /**
   * Builds the browser presentation editor HTML from the Electron source.
   * @param {string} presentation_editor_html
   * @returns {string}
   */
  static buildWebPresentationEditorHtml(presentation_editor_html) {
    var web_presentation_editor_style = [
      '    <style id="web-presentation-editor-overrides">',
      '      #preview {',
      '        border: 0;',
      '        width: 100%;',
      '        height: 100%;',
      '      }',
      '      .slide-thumb-preview {',
      '        display: flex;',
      '        align-items: center;',
      '        justify-content: center;',
      '        padding: 8px;',
      '        color: #666;',
      '        font-size: 11px;',
      '        line-height: 1.25;',
      '        text-align: center;',
      '      }',
      '      .slide-thumb-preview-body {',
      '        display: -webkit-box;',
      '        -webkit-box-orient: vertical;',
      '        -webkit-line-clamp: 5;',
      '        overflow: hidden;',
      '      }',
      '      .slide-thumb-frame {',
      '        display: block;',
      '        width: 100%;',
      '        height: 100%;',
      '        border: 0;',
      '        background: #fff;',
      '        pointer-events: none;',
      '      }',
      '      .presentation-slide-menu {',
      '        display: none;',
      '        z-index: 60;',
      '        position: fixed;',
      '        min-width: 180px;',
      '        background: #fff;',
      '        border: 1px solid #cfcfcf;',
      '        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);',
      '      }',
      '      .presentation-slide-menu button {',
      '        display: block;',
      '        width: 100%;',
      '        padding: 8px 12px;',
      '        border: 0;',
      '        background: transparent;',
      '        color: #444;',
      '        font: 14px Roboto, Arial;',
      '        text-align: left;',
      '        cursor: pointer;',
      '      }',
      '      .presentation-slide-menu button:hover {',
      '        background: #2e85c7;',
      '        color: #fff;',
      '      }',
      '    </style>'
    ].join('\n');

    var script_tail = [
      '    <script type="text/javascript" src="../lib/draggabilly-2.3.0/draggabilly-2.3.0.min.js"></script>',
      '    <script type="text/javascript" src="../lib/PRDC_TABS/PRDC_TABS.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/lib/codemirror.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/selection/active-line.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/foldcode.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/foldgutter.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/xml-fold.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/brace-fold.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/indent-fold.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/fold/comment-fold.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/display/rulers.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/edit/matchbrackets.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/lint/lint.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/hint/show-hint.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/search/searchcursor.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/scroll/annotatescrollbar.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/search/matchesonscrollbar.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/search/jump-to-line.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/search/match-highlighter.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/comment/comment.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/mode/xml/xml.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/mode/css/css.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/mode/javascript/javascript.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/mode/htmlmixed/htmlmixed.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/hint/xml-hint.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/hint/javascript-hint.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/hint/css-hint.js"></script>',
      '    <script type="text/javascript" src="../lib/codemirror-5.49.2/addon/hint/html-hint.js"></script>',
      '    <script type="text/javascript" src="../lib/jquery-3.7.0/jquery-3.7.0.min.js"></script>',
      '    <script type="text/javascript" src="../js/code/custom-javascript-hint.js"></script>',
      '    <script type="text/javascript" src="../js/code/dialog-search.js"></script>',
      '    <script type="text/javascript" src="../js/init-frame.js"></script>',
      '    <script type="text/javascript" src="../js/init-presentation-editor.js"></script>',
      '  </body>'
    ].join('\n');

    return presentation_editor_html
      .replace('<style id="dynamic-style-rules"></style>', '<style id="dynamic-style-rules"></style>\n' + web_presentation_editor_style)
      .replace(/<webview id="preview"[^>]*><\/webview>/, '<iframe id="preview"></iframe>')
      .replace(/\s*<div id="thumbnail-preview-host">[\s\S]*?<\/div>\s*/m, '\n')
      .replace(/\s*<script>if \(typeof module === 'object'\) \{window\.module = module; module = undefined;\}<\/script>\s*/, '\n\n')
      .replace(/<script type="text\/javascript" src="\.\.\/lib\/draggabilly-2\.3\.0\/draggabilly-2\.3\.0\.min\.js"><\/script>[\s\S]*?<\/body>/, script_tail);
  }

  /**
   * Builds the generated runtime data startup for the web app.
   * @param {Object} package_json
   * @param {*} docs_index
   * @param {Object<string, string>} window_templates
   * @param {Object<string, string>} app_assets
   * @param {string} sandbox_frame_source
   * @param {*} native_wasm_info
   * @param {*} optional_assets
   * @returns {string}
   */
  static buildWebRuntimeDataScript(package_json, docs_index, window_templates, app_assets, sandbox_frame_source, native_wasm_info, optional_assets) {
    return [
      '/**',
      ' * @file Generated runtime data startup for JSLAB web',
      ' * Generated by js/dev/build-web.js',
      ' */',
      '',
      'window.__JSLAB_WEB_APP_VERSION__ = ' + JSON.stringify(String(package_json.version || '')) + ';',
      'window.__JSLAB_WEB_DOCS__ = ' + PRDC_JSLAB_DEV_BUILD_WEB_HELPER.stringifyForInlineScript(docs_index) + ';',
      'window.__JSLAB_WEB_WINDOW_TEMPLATES__ = ' + PRDC_JSLAB_DEV_BUILD_WEB_HELPER.stringifyForInlineScript(window_templates) + ';',
      'window.__JSLAB_WEB_APP_ASSETS__ = ' + PRDC_JSLAB_DEV_BUILD_WEB_HELPER.stringifyForInlineScript(app_assets) + ';',
      'window.__JSLAB_WEB_NATIVE_WASM__ = ' + PRDC_JSLAB_DEV_BUILD_WEB_HELPER.stringifyForInlineScript(native_wasm_info) + ';',
      'window.__JSLAB_WEB_OPTIONAL_ASSETS__ = ' + PRDC_JSLAB_DEV_BUILD_WEB_HELPER.stringifyForInlineScript(optional_assets) + ';',
      'window.__JSLAB_WEB_SANDBOX_FRAME_SOURCE__ = ' + PRDC_JSLAB_DEV_BUILD_WEB_HELPER.stringifyForInlineScript(sandbox_frame_source) + ';',
      ''
    ].join('\n');
  }

  /**
   * Builds a cache-first service worker for versioned browser libraries.
   * @param {Array<string>} library_roots Versioned library root paths.
   * @param {string} wasm_version Build identifier for native WASM requests.
   * @returns {string} Generated service worker source.
   */
  static buildWebServiceWorker(library_roots, wasm_version) {
    return [
      '/** Generated by js/dev/build-web.js. */',
      "const CACHE_SCHEMA = 'jslab-web-versioned-libraries-v1:';",
      'const LIBRARY_ROOTS = new Set(' + JSON.stringify(library_roots) + ');',
      'const WASM_VERSION = ' + JSON.stringify(wasm_version) + ';',
      'function cacheName() { return CACHE_SCHEMA+self.registration.scope; }',
      'function relativePath(url) {',
      '  var scope = new URL(self.registration.scope);',
      '  if(url.origin != scope.origin || !url.pathname.startsWith(scope.pathname)) return null;',
      "  return url.pathname.slice(scope.pathname.length).replace(/^\\/+/, '');",
      '}',
      'function libraryRoot(url) {',
      '  var relative = relativePath(url);',
      "  if(!relative || (!relative.startsWith('lib/') && !relative.startsWith('wasm/'))) return null;",
      "  return relative.split('/').slice(0, 2).join('/');",
      '}',
      'function cacheable(url) {',
      '  var root = libraryRoot(url);',
      "  return LIBRARY_ROOTS.has(root) || (root === 'wasm/native' && WASM_VERSION && url.searchParams.get('v') === WASM_VERSION);",
      '}',
      "self.addEventListener('install', function(event) { event.waitUntil(self.skipWaiting()); });",
      "self.addEventListener('activate', function(event) {",
      '  event.waitUntil((async function() {',
      '    var cache = await caches.open(cacheName());',
      '    var requests = await cache.keys();',
      '    await Promise.all(requests.map(function(request) {',
      '      var url = new URL(request.url);',
      '      return libraryRoot(url) && !cacheable(url) ? cache.delete(request) : Promise.resolve(false);',
      '    }));',
      '    await self.clients.claim();',
      '  })());',
      '});',
      "self.addEventListener('fetch', function(event) {",
      "  if(event.request.method != 'GET') return;",
      '  if(!cacheable(new URL(event.request.url))) return;',
      '  event.respondWith((async function() {',
      '    var cache = await caches.open(cacheName());',
      '    var cached = await cache.match(event.request);',
      '    if(cached) return cached;',
      '    var response = await fetch(event.request);',
      "    if(response && response.ok && response.type != 'opaque') {",
      '      await cache.put(event.request, response.clone());',
      '    }',
      '    return response;',
      '  })());',
      '});',
      ''
    ].join('\n');
  }

  /**
   * Sanitizes the generated documentation HTML for browser embedding.
   * @param {string} html
   * @returns {string}
   */
  static sanitizeDocumentationHtml(html) {
    return String(html || '')
      .replace(
        /<li><strong>Discourse:<\/strong> Write a New Topic at \\url\{<a href="https:\/\/discourse\.jsl\.pr-dc\.com\/">https:\/\/discourse\.jsl\.pr-dc\.com\/<\/a>/,
        '<li><strong>Discourse:</strong> Write a New Topic at <a href="https://discourse.jsl.pr-dc.com/">https://discourse.jsl.pr-dc.com/</a>.</li>'
      )
      .replace(/\\url\{/g, '\\\\url{');
  }

  /**
   * Ensures a directory exists.
   * @param {string} dir_path
   * @returns {void}
   */
  static ensureDirectory(dir_path) {
    fs.mkdirSync(dir_path, { recursive: true });
  }

  /**
   * Removes all children from a directory while keeping the root folder.
   * @param {string} dir_path
   * @returns {void}
   */
  static emptyDirectory(dir_path) {
    if(!fs.existsSync(dir_path)) {
      fs.mkdirSync(dir_path, { recursive: true });
      return;
    }
    fs.readdirSync(dir_path).forEach(function(entry_name) {
      try {
        fs.rmSync(path.join(dir_path, entry_name), { recursive: true, force: true });
      } catch{}
    });
  }

  /**
   * Copies a file while creating parent directories.
   * @param {string} from_path
   * @param {string} to_path
   * @returns {void}
   */
  static copyFile(from_path, to_path) {
    fs.mkdirSync(path.dirname(to_path), { recursive: true });
    if(gui_test_build && PRDC_JSLAB_DEV_BUILD_WEB_HELPER.isGuiSource(from_path)) {
      fs.writeFileSync(to_path, gui_handler_coverage.instrument(fs.readFileSync(from_path, 'utf8'), from_path));
    } else {
      fs.copyFileSync(from_path, to_path);
    }
  }

  /**
   * Copies a directory recursively.
   * @param {string} from_path
   * @param {string} to_path
   * @returns {void}
   */
  static copyFolder(from_path, to_path) {
    fs.mkdirSync(to_path, { recursive: true });
    var entries = fs.readdirSync(from_path, { withFileTypes: true });
    entries.forEach(function(entry) {
      var src = path.join(from_path, entry.name);
      var dest = path.join(to_path, entry.name);
      if(entry.isDirectory()) {
        PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFolder(src, dest);
      } else {
        PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(src, dest);
      }
    });
  }

  /**
   * Reads the native wasm manifest when available.
   * @returns {Object}
   */
  static readNativeWasmInfo() {
    var manifest_path = path.join(native_wasm_root, 'manifest.json');
    var info = {
      version: '',
      native_module: {
        available: false,
        entry: 'native_module.js'
      },
      alpha_shape_3d: {
        available: false
      }
    };

    if(fs.existsSync(manifest_path)) {
      try {
        var manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf8'));
        info.version = String(manifest.generated_at || manifest.version || '');
        if(manifest && manifest.targets) {
          if(manifest.targets.native_module) {
            info.native_module = Object.assign({}, info.native_module, manifest.targets.native_module);
          }
          if(manifest.targets.alpha_shape_3d) {
            info.alpha_shape_3d = Object.assign({}, info.alpha_shape_3d, manifest.targets.alpha_shape_3d);
          }
        }
      } catch(err) {
        console.warn('Failed to parse native wasm manifest:', err.message);
      }
    }

    info.native_module.available = !!(info.native_module.available &&
      fs.existsSync(path.join(native_wasm_root, info.native_module.entry || 'native_module.js')));
    info.alpha_shape_3d.available = !!(info.alpha_shape_3d.available &&
      fs.existsSync(path.join(native_wasm_root, info.alpha_shape_3d.entry || 'alpha_shape_3d.js')));

    return info;
  }

  /**
   * Builds the static dist-web bundle.
   * @returns {Promise<void>}
   */
  static async buildWeb() {
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.emptyDirectory(dist_root);
    const { TEXLIVE_BUNDLE: texlive, GIAC_BUNDLE: giac } = PRDC_APP_CONFIG;
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFolder(path.join(app_root, 'lib', texlive), path.join(dist_root, 'lib', texlive));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.ensureDirectory(dist_root);
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.ensureDirectory(js_root);
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.ensureDirectory(js_code_root);
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.ensureDirectory(js_shared_root);
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.ensureDirectory(js_windows_root);
    var package_json = JSON.parse(fs.readFileSync(path.join(app_root, 'package.json'), 'utf8'));
    const web_examples = [
      'plot2D.jsl', 'plot3D.jsl', 'plotPlotlyjs.jsl', 'basicVectorMatrixMath.jsl',
      'liveScript.ljsl', 'liveScript3D.ljsl', 'liveScriptControls.ljsl', 'figureControls.jsl',
      'animation-controls.jsl', 'animateSimulateExample.jsl', 'exampleDebugger.jsl', 'openLatexEditor.jsl', 'openSimulateExample.jsl',
      'animPlot2D.jsl', 'animPlotById2D.jsl', 'exampleParallel.jsl', 'exampleWorkspaceSaveLoad.jsl', 'showGridData.jsl',
      'plotVectors3D.jsl', 'exampleVectorMatrixMath.jsl', 'exampleSymMath.jsl', 'showAvailablePorts.jsl',
      'window3D.jsl', 'window3DFromJson.jsl', 'codebaseMerge.jsl', 'compileLaTeX.jsl',
      'sanitizeLatexUnicode.jsl', 'simulateMP6DOF.jsl', 'showGamepad.jsl', 'tests/test_audio_waveform.jsl',
      'resources/plotdata.json', 'resources/workspaceSaveLoadClass.jsl', 'resources/window-3d.json',
      'resources/simulate-6dof.jslmo', 'resources/latex-project/main.tex', 'resources/latex-project/sections/figures.tex',
      'resources/latex-project/images/example.pdf', 'resources/latex-project/images/example.png',
      'resources/latex-project/images/example.jpg'
    ];
    const examples_root = path.join(dist_root, 'examples');
    for(const file of web_examples) {
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'examples', file), path.join(examples_root, file));
    }
    fs.writeFileSync(path.join(examples_root, 'manifest.json'), JSON.stringify(web_examples), 'utf8');
    var pdfkit_version = JSON.parse(fs.readFileSync(
      path.join(app_root, 'node_modules', 'pdfkit', 'package.json'), 'utf8')).version;
    var svg_to_pdfkit_version = JSON.parse(fs.readFileSync(
      path.join(app_root, 'node_modules', 'svg-to-pdfkit', 'package.json'), 'utf8')).version;
    var optional_assets = {
      html2canvas: './lib/html2canvas/html2canvas.min.js',
      pdfkit: './lib/pdfkit-' + pdfkit_version + '/pdfkit.standalone.js',
      svg_to_pdfkit: './lib/svg-to-pdfkit-' + svg_to_pdfkit_version + '/source.js',
      mathjax_config: './js/windows/mathjax-config.js?v=' + String(package_json.version || ''),
      mathjax: './lib/MathJax-3.2.0/tex-mml-chtml.js'
    };

    await esbuild.build({
      absWorkingDir: app_root,
      alias: {
        os: path.join(app_root, 'js', 'backend-web', 'node-compatibility.js'),
        path: path.join(app_root, 'js', 'backend-web', 'node-compatibility.js'),
        'node:path': path.join(app_root, 'js', 'backend-web', 'node-compatibility.js'),
        'node:util': path.join(app_root, 'js', 'backend-web', 'node-compatibility.js')
      },
      bundle: true,
      plugins: [{
        name: 'jslab-remote-sqlite-browser-buffers',
        setup(build) {
          build.onLoad({ filter: /[\\/]@tursodatabase[\\/]serverless[\\/]dist[\\/]index\.js$/ }, args => {
            const compatibility = JSON.stringify(path.join(app_root, 'js/backend-web/node-compatibility.js'));
            const source = fs.readFileSync(args.path, 'utf8');
            return { contents: 'const { sqliteBuffer: Buffer } = require(' + compatibility + ');\n' + source,
              loader: 'js' };
          });
        }
      }, ...(gui_test_build ? [{
        name: 'jslab-gui-handler-coverage',
        setup(build) {
          build.onLoad({ filter: /\.js$/ }, function(args) {
            if(!PRDC_JSLAB_DEV_BUILD_WEB_HELPER.isGuiSource(args.path)) {
              return;
            }
            let source = gui_handler_coverage.instrument(fs.readFileSync(args.path, 'utf8'), args.path);
            if(args.path === path.join(app_root, 'js/backend-web/database.js')) {
              source = `if(typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
                const coverage = new BroadcastChannel('jslab-gui-handler-coverage');
                const recorded = new Set();
                globalThis.__JSLAB_GUI_HIT__ = id => {
                  if(recorded.has(id)) return;
                  recorded.add(id);
                  coverage.postMessage(id);
                };
              }\n` + source;
            }
            return { contents: source, loader: 'js' };
          });
        }
      }] : [])],
      entryPoints: {
        'init-main': 'js/backend-web/init-main.js',
        'sandbox-frame': 'js/backend-web/init-sandbox.js',
        'debug-worker': 'js/backend-web/init-worker.js',
        'sqlite-worker': 'js/backend-web/database.js',
        'init-frame': 'js/backend-web/init-frame.js',
        'init-editor': 'js/backend-web/init-editor.js',
        'init-assistant': 'js/backend-web/init-assistant.js',
        'init-figure': 'js/backend-web/init-figure.js',
        'init-simulate': 'js/backend-web/init-simulate.js',
        'init-latex-editor': 'js/backend-web/init-latex-editor.js',
        'init-latex-host': 'js/backend-web/init-latex-host.js',
        'init-presentation-editor': 'js/backend-web/init-presentation-editor.js'
      },
      format: 'iife',
      outdir: js_root,
      platform: 'browser',
      target: ['es2020']
    });

    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.ensureDirectory(css_root);
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.ensureDirectory(html_root);
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'css', 'main.css'), path.join(css_root, 'main.css'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'css', 'terminal.css'), path.join(css_root, 'terminal.css'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'css', 'web.css'), path.join(css_root, 'web.css'));
    [
      'basic.css',
      'ui.css',
      'figure.css',
      'three.css',
      'panel.css',
      'editor.css',
      'editor-debugger.css',
      'symbol-input.css',
      'latex-editor.css',
      'presentation-editor.css',
      'tabs.css',
      'codemirror-notepadpp-theme.css',
      'codemirror-main-custom.css',
      'codemirror-editor-custom.css',
      'codemirror-presentation-editor-custom.css',
      'highlight-notepadpp-theme.css',
      'context-menu.css',
      'svg-viewer.css',
      'mermaid-graph.css'
    ].forEach(function(file_name) {
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'css', file_name), path.join(css_root, file_name));
    });
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'css', 'simulate.css'), path.join(css_root, 'simulate.css'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFolder(path.join(app_root, 'font'), font_root);
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFolder(path.join(app_root, 'img'), img_root);
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFolder(path.join(app_root, 'docs', 'resources'), path.join(dist_root, 'docs', 'resources'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.ensureDirectory(path.join(dist_root, 'docs'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'node_modules', 'pdfkit', 'js', 'pdfkit.standalone.js'),
      path.join(dist_root, 'lib', 'pdfkit-' + pdfkit_version, 'pdfkit.standalone.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'node_modules', 'html2canvas', 'dist', 'html2canvas.min.js'),
      path.join(dist_root, 'lib', 'html2canvas', 'html2canvas.min.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'node_modules', 'geotiff', 'dist-browser', 'geotiff.js'),
      path.join(dist_root, 'lib', 'geotiff', 'geotiff.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'lib', 'luxon-3.4.4', 'luxon-3.4.4.min.js'),
      path.join(dist_root, 'lib', 'luxon-3.4.4', 'luxon-3.4.4.min.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'node_modules', 'h5wasm', 'dist', 'iife', 'h5wasm.js'),
      path.join(dist_root, 'lib', 'h5wasm', 'h5wasm.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'node_modules', 'h5wasm', 'LICENSE.txt'),
      path.join(dist_root, 'lib', 'h5wasm', 'LICENSE.txt'));
    const netcdf_root = path.join(app_root, 'node_modules', '@earthyscience', 'netcdf4-wasm');
    const netcdf_build = path.join(app_root, 'build', 'wasm', 'netcdf');
    const rebuilt_netcdf = ['netcdf4-wasm.mjs', 'netcdf4-wasm.wasm'].every(file => fs.existsSync(path.join(netcdf_build, file)));
    for(const file of ['netcdf4-wasm.js', 'netcdf4-wasm.wasm', 'wasm-module.js', 'constants.js']) {
      const source = rebuilt_netcdf && file.startsWith('netcdf4-wasm.') ?
        path.join(netcdf_build, file === 'netcdf4-wasm.js' ? 'netcdf4-wasm.mjs' : file) : path.join(netcdf_root, 'dist', file);
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(source, path.join(dist_root, 'lib', 'netcdf4-wasm', file));
    }
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(netcdf_root, 'LICENSE'), path.join(dist_root, 'lib', 'netcdf4-wasm', 'LICENSE'));
    if(rebuilt_netcdf) PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(netcdf_build, 'LICENSES.txt'),
      path.join(dist_root, 'lib', 'netcdf4-wasm', 'LICENSES.txt'));
    for(const file of ['parquet_wasm.js', 'parquet_wasm_bg.wasm']) {
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'node_modules', 'parquet-wasm', 'esm', file),
        path.join(dist_root, 'lib', 'parquet', file));
    }
    for(const file of ['LICENSE_APACHE', 'LICENSE_MIT']) {
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'node_modules', 'parquet-wasm', file),
        path.join(dist_root, 'lib', 'parquet', file));
    }
    for(const file of ['Arrow.es2015.min.js', 'LICENSE.txt', 'NOTICE.txt']) {
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'node_modules', 'apache-arrow', file),
        path.join(dist_root, 'lib', 'parquet', file));
    }
    const fits_root = path.join(app_root, 'node_modules', 'jsfitsio');
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(fits_root, 'dist', 'jsfitsio.min.js'),
      path.join(dist_root, 'lib', 'jsfitsio', 'jsfitsio.min.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(fits_root, 'LICENSE.md'), path.join(dist_root, 'lib', 'jsfitsio', 'LICENSE.md'));
    for(const file of ['index.mjs', 'sqlite3.wasm', 'sqlite3-opfs-async-proxy.js']) {
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(
        path.join(app_root, 'node_modules', '@sqlite.org', 'sqlite-wasm', 'dist', file),
        path.join(dist_root, 'lib', 'sqlite-wasm', file));
    }
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'node_modules', 'svg-to-pdfkit', 'source.js'),
      path.join(dist_root, 'lib', 'svg-to-pdfkit-' + svg_to_pdfkit_version, 'source.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'js', 'other-shared', 'terminal-buffer.js'), path.join(js_shared_root, 'terminal-buffer.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'js', 'windows', 'mathjax-config.js'), path.join(js_windows_root, 'mathjax-config.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'js', 'windows', 'map-view.js'), path.join(js_windows_root, 'map-view.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'js', 'windows', 'plot.js'), path.join(js_windows_root, 'plot.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'js', 'windows', 'plot-3d-vector-export.js'), path.join(js_windows_root, 'plot-3d-vector-export.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'js', 'windows', 'serial-terminal.js'), path.join(js_windows_root, 'serial-terminal.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'js', 'windows', 'ui.js'), path.join(js_windows_root, 'ui.js'));

    [
      'sympy-0.26.2',
      'MathJax-3.2.0',
      'plotly-3.3.0',
      'd3-7.8.5',
      'leaflet-1.9.4',
      'leaflet.rotatedMarker-0.2.0',
      'Cesium-1.124',
      'three.js-r162',
      'hammer-2.0.8',
      'anime-3.2.1',
      'tween.js-23.1.1',
      'inflate-0.3.1',
      'jquery-3.7.0',
      'highlight-11.0.1',
      'jstree-3.3.17',
      'draggabilly-2.3.0',
      'PRDC_TABS',
      'PRDC_SVG_VIEWER',
      'mermaid-11.4.1',
      'codemirror-5.49.2'
    ].forEach(function(folder_name) {
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFolder(path.join(app_root, 'lib', folder_name), path.join(dist_root, 'lib', folder_name));
    });
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFolder(path.join(app_root, 'lib', giac), path.join(dist_root, 'lib', giac));

    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'js', 'code', 'dialog-search.js'), path.join(js_code_root, 'dialog-search.js'));
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'js', 'code', 'custom-javascript-hint.js'), path.join(js_code_root, 'custom-javascript-hint.js'));
    var native_wasm_info = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.readNativeWasmInfo();
    if(!native_wasm_info.native_module.available || !native_wasm_info.alpha_shape_3d.available) {
      throw new Error('Required WebAssembly bundles are missing. Run npm run build-native-wasm before building the web application.');
    }
    if(native_wasm_info.native_module.available || native_wasm_info.alpha_shape_3d.available) {
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFolder(native_wasm_root, path.join(dist_root, 'wasm', 'native'));
    }
    const { packWebLibrary } = require(path.join(openmodelica_wasm_root, 'dev/build-web'));
    await packWebLibrary(openmodelica_wasm_root, path.join(dist_root, 'lib', openmodelica_wasm_folder));

    var frame_init_script = '<script type="text/javascript" src="../js/init-frame.js"></script>';
    var figure_frame_script = '<script type="text/javascript" src="../js/init-figure.js"></script>';
    var main_html = fs.readFileSync(path.join(app_root, 'html', 'main.html'), 'utf8');
    var editor_html = fs.readFileSync(path.join(app_root, 'html', 'editor.html'), 'utf8');
    var presentation_editor_html = fs.readFileSync(path.join(app_root, 'html', 'presentation-editor.html'), 'utf8');
    var shared_main_fragments = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.buildSharedMainFragments(main_html);
    const simulate_html = fs.readFileSync(path.join(app_root, 'html/simulate.html'), 'utf8')
      .replace('../js/backend-electron/init-simulate.js', '../js/init-simulate.js')
      .replace('</head>', '<style>#window-controls,#app-title,#app-logo{display:none}</style></head>');
    fs.writeFileSync(path.join(html_root, 'simulate-web.html'), simulate_html, 'utf8');
    const latex_html = fs.readFileSync(path.join(app_root, 'html/latex-editor.html'), 'utf8')
      .replace('../node_modules/pdfjs-dist/web/pdf_viewer.css', '../lib/pdfjs/pdf_viewer.css')
      .replace('../js/backend-electron/latex-editor-renderer.js', '../js/init-latex-editor.js');
    fs.writeFileSync(path.join(html_root, 'latex-editor-web.html'), latex_html, 'utf8');
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'js/other-shared/latex-wasm-worker.js'),
      path.join(dist_root, 'js/other-shared/latex-wasm-worker.js'));
    for(const file of ['build/pdf.mjs', 'build/pdf.worker.mjs', 'web/pdf_viewer.css']) {
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFile(path.join(app_root, 'node_modules/pdfjs-dist', file),
        path.join(dist_root, 'lib/pdfjs', path.basename(file)));
    }
    PRDC_JSLAB_DEV_BUILD_WEB_HELPER.copyFolder(path.join(app_root, 'node_modules/pdfjs-dist/web/images'),
      path.join(dist_root, 'lib/pdfjs/images'));
    const assistant_html = fs.readFileSync(path.join(app_root, 'html/assistant.html'), 'utf8')
      .replace('../js/backend-electron/init-assistant.js', '../js/init-assistant.js')
      .replace('</body>', '<script src="../js/init-frame.js"></script></body>');
    var editor_web_template = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.buildWebEditorHtml(editor_html);
    var presentation_editor_web_template = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.buildWebPresentationEditorHtml(presentation_editor_html);

    fs.writeFileSync(
      path.join(html_root, 'editor-web.html'),
      editor_web_template
        .replace(/%WEB_EDITOR_FILE%/g, '""')
        .replace(/%WEB_EDITOR_LINE%/g, '0'),
      'utf8'
    );
    ['blank.html', 'plotlyjs.html', 'd3.html', 'leaflet.html', 'three.html', 'serial_terminal.html', 'cesium.html'].forEach(function(file_name) {
      fs.writeFileSync(
        path.join(html_root, file_name),
        PRDC_JSLAB_DEV_BUILD_WEB_HELPER.injectScriptsBeforeBodyClose(
          fs.readFileSync(path.join(app_root, 'html', file_name), 'utf8'),
          [frame_init_script]
        ),
        'utf8'
      );
    });

    for(const name of ['html_figure.html', 'i_html_figure.html', 'io_html_figure.html']) {
      fs.copyFileSync(path.join(app_root, 'html', name), path.join(html_root, name));
    }
    fs.writeFileSync(
      path.join(html_root, 'figure.html'),
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.injectScriptsBeforeBodyClose(
        fs.readFileSync(path.join(app_root, 'html', 'figure.html'), 'utf8'),
        [frame_init_script, figure_frame_script]
      ),
      'utf8'
    );
    fs.writeFileSync(
      path.join(html_root, 'mermaid_graph.html'),
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.injectScriptsBeforeBodyClose(
        fs.readFileSync(path.join(app_root, 'html', 'mermaid_graph.html'), 'utf8'),
        [frame_init_script]
      ),
      'utf8'
    );
    fs.writeFileSync(
      path.join(html_root, 'url.html'),
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.injectScriptsBeforeBodyClose(
        PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createWebUrlWindowTemplate(fs.readFileSync(path.join(app_root, 'html', 'url.html'), 'utf8')),
        [frame_init_script]
      ),
      'utf8'
    );
    fs.writeFileSync(
      path.join(html_root, 'presentation-editor.html'),
      presentation_editor_web_template,
      'utf8'
    );

    var html_template = fs.readFileSync(path.join(app_root, 'html', 'web.html'), 'utf8');
    var docs_index = JSON.parse(fs.readFileSync(path.join(app_root, 'docs', 'documentation.json'), 'utf8'));
    var documentation_html = PRDC_JSLAB_DEV_BUILD_WEB_HELPER.sanitizeDocumentationHtml(fs.readFileSync(path.join(app_root, 'docs', 'documentation.html'), 'utf8'));
    var sandbox_frame_source = [
      fs.readFileSync(path.join(js_root, 'sandbox-frame.js'), 'utf8')
    ].join('\n');
    Object.keys(shared_main_fragments).forEach(function(placeholder) {
      html_template = html_template.replace(placeholder, shared_main_fragments[placeholder]);
    });
    html_template = html_template
      .replace(
        /<label id="inspector-input-label-1" for="inspector-input-field-1"><\/label>\s*<input id="inspector-input-field-1" type="text" autocomplete="off" spellcheck="false">/,
        '<div id="inspector-input-row-1" class="float-input">\n          <input id="inspector-input-field-1" type="text" autocomplete="off" spellcheck="false" placeholder=" ">\n          <label class="float-label" id="inspector-input-label-1" for="inspector-input-field-1"></label>\n          </div>'
      )
      .replace(
        /<div id="inspector-input-row-2">\s*<label id="inspector-input-label-2" for="inspector-input-field-2"><\/label>\s*<input id="inspector-input-field-2" type="text" autocomplete="off" spellcheck="false">\s*<\/div>/,
        '<div id="inspector-input-row-2" class="float-input">\n            <input id="inspector-input-field-2" type="text" autocomplete="off" spellcheck="false" placeholder=" ">\n            <label class="float-label" id="inspector-input-label-2" for="inspector-input-field-2"></label>\n          </div>'
      );
    var window_templates = {
      'blank.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        fs.readFileSync(path.join(app_root, 'html', 'blank.html'), 'utf8'),
        [frame_init_script]
      ),
      'plotlyjs.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        fs.readFileSync(path.join(app_root, 'html', 'plotlyjs.html'), 'utf8'),
        [frame_init_script]
      ),
      'd3.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        fs.readFileSync(path.join(app_root, 'html', 'd3.html'), 'utf8'),
        [frame_init_script]
      ),
      'leaflet.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        fs.readFileSync(path.join(app_root, 'html', 'leaflet.html'), 'utf8'),
        [frame_init_script]
      ),
      'cesium.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        fs.readFileSync(path.join(app_root, 'html', 'cesium.html'), 'utf8'),
        [frame_init_script]
      ),
      'three.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        fs.readFileSync(path.join(app_root, 'html', 'three.html'), 'utf8'),
        [frame_init_script]
      ),
      'figure.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        fs.readFileSync(path.join(app_root, 'html', 'figure.html'), 'utf8'),
        [frame_init_script]
      ),
      'mermaid_graph.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        fs.readFileSync(path.join(app_root, 'html', 'mermaid_graph.html'), 'utf8'),
        [frame_init_script]
      ),
      'serial_terminal.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        fs.readFileSync(path.join(app_root, 'html', 'serial_terminal.html'), 'utf8'),
        [frame_init_script]
      ),
      'url.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createWebUrlWindowTemplate(fs.readFileSync(path.join(app_root, 'html', 'url.html'), 'utf8')),
        [frame_init_script]
      ),
      'documentation.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplateWithBase(
        documentation_html,
        '%WEB_DOCS_BASE%'
      ),
      'presentation-editor.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(
        presentation_editor_web_template
      ),
      'assistant-web.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(assistant_html),
      'editor-web.html': PRDC_JSLAB_DEV_BUILD_WEB_HELPER.createSrcdocTemplate(editor_web_template)
    };
    var app_assets = {};
    Object.keys(window_templates).forEach(function(file_name) {
      app_assets['/html/' + file_name] = window_templates[file_name];
    });
    app_assets['/docs/documentation.html'] = window_templates['documentation.html'];
    app_assets['/docs/documentation.json'] = JSON.stringify(docs_index);
    app_assets['/html/presentation.html'] = fs.readFileSync(path.join(app_root, 'html', 'presentation.html'), 'utf8');
    app_assets['/css/presentation.css'] = fs.readFileSync(path.join(app_root, 'css', 'presentation.css'), 'utf8');
    app_assets['/js/windows/presentation-content.js'] = fs.readFileSync(path.join(app_root, 'js', 'windows', 'presentation-content.js'), 'utf8');
    app_assets['/js/windows/presentation-viewer.js'] = fs.readFileSync(path.join(app_root, 'js', 'windows', 'presentation-viewer.js'), 'utf8');
    app_assets['/js/windows/mathjax-config.js'] = fs.readFileSync(path.join(app_root, 'js', 'windows', 'mathjax-config.js'), 'utf8');
    fs.writeFileSync(path.join(dist_root, 'docs', 'documentation.html'), documentation_html, 'utf8');
    fs.writeFileSync(
      path.join(js_root, 'web-runtime-data.js'),
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.buildWebRuntimeDataScript(package_json, docs_index, window_templates, app_assets,
        sandbox_frame_source, native_wasm_info, optional_assets),
      'utf8'
    );
    var html = html_template
      .replace(/%APP_VERSION%/g, String(package_json.version || ''));
    fs.writeFileSync(path.join(dist_root, 'index.html'), html, 'utf8');
    var versioned_library_roots = fs.readdirSync(path.join(dist_root, 'lib'), {
      withFileTypes: true
    }).filter(function(entry) {
      return entry.isDirectory() && /-(?:v|r)?\d/i.test(entry.name);
    }).map(function(entry) {
      return 'lib/' + entry.name;
    }).sort();
    fs.writeFileSync(path.join(dist_root, 'service-worker.js'),
      PRDC_JSLAB_DEV_BUILD_WEB_HELPER.buildWebServiceWorker(versioned_library_roots, native_wasm_info.version), 'utf8');
    // Static hosts supporting _headers can enable the isolated worker debugger.
    fs.writeFileSync(path.join(dist_root, '_headers'),
      '/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n' +
      '/service-worker.js\n  Cache-Control: no-cache\n', 'utf8');
    // Apache/cPanel reads .htaccess rather than the static-host _headers file.
    fs.writeFileSync(path.join(dist_root, '.htaccess'),
      '# JSLAB: upload this hidden file beside index.html; merge with existing rules.\n' +
      '<IfModule mod_headers.c>\n' +
      '  Header always set Cross-Origin-Opener-Policy "same-origin"\n' +
      '  Header always set Cross-Origin-Embedder-Policy "require-corp"\n' +
      '  <Files "service-worker.js">\n' +
      '    Header set Cache-Control "no-cache"\n' +
      '  </Files>\n' +
      '</IfModule>\n', 'utf8');

    console.log('Built JSLAB web scaffold to ' + dist_root);
    if(gui_test_build) {
      gui_handler_coverage.writeReport(path.join(app_root, 'temp/gui-handler-inventory-web.json'));
    }
  }
}


var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');

var app_root = path.resolve(__dirname, '..', '..');
var gui_test_build = process.argv.includes('--gui-test-build');
var web_preview = process.argv.includes('--preview');
var gui_handler_coverage = gui_test_build ? require('./gui-test-coverage') : null;
var dist_root = path.join(app_root, gui_test_build ? 'temp/gui-web-build' : web_preview ? 'temp/web-preview' : 'dist-web');
var js_root = path.join(dist_root, 'js');
var js_code_root = path.join(js_root, 'code');
var js_shared_root = path.join(js_root, 'other-shared');
var js_windows_root = path.join(js_root, 'windows');
var css_root = path.join(dist_root, 'css');
var font_root = path.join(dist_root, 'font');
var html_root = path.join(dist_root, 'html');
var img_root = path.join(dist_root, 'img');
var wasm_root = path.join(app_root, 'build', 'wasm');
var native_wasm_root = path.join(wasm_root, 'native');
const { PRDC_APP_CONFIG } = require('../../config/config');
var config = new PRDC_APP_CONFIG();
var openmodelica_wasm_folder = config.SIMULATE_BUNDLE;
var openmodelica_wasm_root = path.join(app_root, 'lib', openmodelica_wasm_folder);


PRDC_JSLAB_DEV_BUILD_WEB_HELPER.buildWeb().catch(function(err) {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
