/**
 * @file JSLAB Electron presentation file serving and bundle transport
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const cp = require('child_process');
const { pipeline } = require('node:stream');

/**
 * Adapts native files, HTTP previews and the standalone module compiler.
 */
class PRDC_JSLAB_ELECTRON_PRESENTATION_TRANSPORT {

  /**
   * Connects the presentation controller to native resources.
   * @param {Object} presentation Shared presentation controller.
   */
  constructor(presentation) {
    this.presentation = presentation;
    this.jsl = presentation.jsl;
    this.files = fs;
    this.paths = path;
    this.presentation_servers = new Map();
    this.embedded_preview = false;
    this.standalone_bundles = true;
  }

  /**
   * Creates a temporary native directory for standalone module compilation.
   * @returns {string} Temporary directory.
   */
  createTempDirectory() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'jslab-presentation-esbuild-'));
  }

  /**
   * Runs the standalone module compiler with the prepared shared arguments.
   * @param {Array<string>} args Compiler arguments.
   * @returns {void}
   */
  bundle(args) {
    cp.execFileSync(this._getEsbuildExecutable(), args, { windowsHide: true });
  }

  /**
   * Starts or reuses the internal HTTP server that serves the presentation.
   * @param {String} file_path - Absolute path to the presentation directory.
   * @param {AbortSignal} [signal] Lifetime of the window using the server.
   * @returns {Promise<String>} Resolves to the presentation URL.
   */
  _startPresentation(file_path, signal) {
    if(signal?.aborted) return (this.jsl._Promise || Promise).reject(signal.reason);
    const key = path.resolve(file_path);
    const entry = this.presentation_servers.get(key) ?? this._listenForPresentation(key);
    if(signal) {
      entry.owners++;
      signal.addEventListener('abort', () => {
        if(--entry.owners === 0 && this.presentation_servers.get(key) === entry) {
          this._stopPresentationServer(key);
        }
      }, { once: true });
    }
    return entry.promise;
  }

  /**
   * Starts a loopback listener for a presentation directory.
   * @param {string} key Resolved presentation directory.
   * @returns {Object} Server and startup promise.
   */
  _listenForPresentation(key) {
    const NativePromise = this.jsl._Promise || Promise;
    const server = http.createServer(this._handlePresentationRequest.bind(this, key));
    const entry = { server, owners: 0 };
    const isCurrent = () => this.presentation_servers.get(key) === entry;
    this.presentation_servers.set(key, entry);
    entry.promise = new NativePromise((resolve, reject) => {
      entry.rejectReady = reject;
      const fail = error => {
        if(isCurrent()) this.presentation_servers.delete(key);
        entry.rejectReady = undefined;
        reject(error);
      };
      server.once('error', fail);
      try {
        server.listen(0, '127.0.0.1', () => {
          if(!isCurrent()) {
            if(server.listening) server.close();
            return;
          }
          entry.rejectReady = undefined;
          resolve('http://127.0.0.1:' + server.address().port + '/');
        });
      } catch(error) {
        fail(error);
      }
    });
    return entry;
  }

  /**
   * Stops the internal HTTP server for one presentation.
   * @param {String} file_path - Absolute or relative path to the presentation directory.
   * @returns {void}
   */
  _stopPresentationServer(file_path) {
    const key = path.resolve(file_path);
    const cached = this.presentation_servers.get(key);
    if(!cached) return;
    this.presentation_servers.delete(key);
    cached.rejectReady?.(Object.assign(Error('Presentation server startup cancelled.'), { name: 'AbortError' }));
    cached.rejectReady = undefined;
    if(cached.server.listening) {
      cached.server.close();
      cached.server.closeAllConnections();
    }
  }

  /**
   * Handles one internal presentation HTTP request.
   * @param {String} root_path - Absolute path to the presentation directory.
   * @param {Object} req
   * @param {Object} res
   * @returns {void}
   */
  _handlePresentationRequest(root_path, req, res) {
    if(req.method != 'GET' && req.method != 'HEAD') {
      res.writeHead(405, { 'Allow': 'GET, HEAD' });
      res.end();
      return;
    }

    var req_url;
    try {
      req_url = new URL(req.url, 'http://127.0.0.1');
    } catch(err) {
      res.writeHead(400);
      res.end();
      return;
    }

    if(req_url.pathname == '/keepalive') {
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return;
    }

    var rel_path = req_url.pathname == '/' ? '/index.html' : req_url.pathname;
    var file_path;
    try {
      file_path = path.resolve(root_path, '.' + decodeURIComponent(rel_path));
    } catch(err) {
      res.writeHead(400);
      res.end();
      return;
    }

    var root_norm = path.resolve(root_path);
    var file_norm = path.resolve(file_path);
    if(file_norm != root_norm &&
        !file_norm.toLowerCase().startsWith((root_norm + path.sep).toLowerCase())) {
      res.writeHead(403);
      res.end();
      return;
    }

    this._servePresentationPath(req, res, root_norm, file_norm);
  }

  /**
   * Serves one static file from the internal presentation HTTP server.
   * @param {Object} req
   * @param {Object} res
   * @param {String} root_path
   * @param {String} file_path
   * @returns {void}
   */
  _servePresentationPath(req, res, root_path, file_path) {
    fs.stat(file_path, (err, stats) => {
      if(res.destroyed) return;
      if(err) {
        res.writeHead(404);
        res.end();
        return;
      }

      if(stats.isDirectory()) {
        this._servePresentationPath(req, res, root_path,
          path.join(file_path, 'index.html'));
        return;
      }

      var headers = {
        'Content-Type': this._getPresentationContentType(file_path),
        'Cache-Control': 'no-store',
        'Accept-Ranges': 'bytes'
      };

      var start = 0;
      var end = stats.size - 1;
      var status = 200;
      var range = req.headers.range;
      if(typeof range == 'string') {
        var match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if(match) {
          if(match[1]) {
            start = parseInt(match[1], 10);
          } else if(match[2]) {
            start = Math.max(0, stats.size - parseInt(match[2], 10));
          }
          if(match[2]) {
            end = parseInt(match[2], 10);
          }
          if(!match[1]) {
            end = stats.size - 1;
          }
          if(start > end || start >= stats.size) {
            res.writeHead(416, {
              'Content-Range': 'bytes */' + stats.size,
              'Cache-Control': 'no-store'
            });
            res.end();
            return;
          }
          end = Math.min(end, stats.size - 1);
          status = 206;
          headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + stats.size;
        }
      }

      headers['Content-Length'] = String(end - start + 1);
      res.writeHead(status, headers);
      if(req.method == 'HEAD' || stats.size === 0) {
        res.end();
        return;
      }

      const stream = fs.createReadStream(file_path, { start, end });
      // The response owns the file stream, including when the client disconnects.
      pipeline(stream, res, () => {});
    });
  }

  /**
   * Returns the HTTP content type for one served presentation asset.
   * @param {String} file_path
   * @returns {String}
   */
  _getPresentationContentType(file_path) {
    var ext = path.extname(file_path).toLowerCase();
    var types = {
      '.css': 'text/css; charset=utf-8',
      '.gif': 'image/gif',
      '.htm': 'text/html; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.ico': 'image/x-icon',
      '.jpeg': 'image/jpeg',
      '.jpg': 'image/jpeg',
      '.js': 'text/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.map': 'application/json; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.mp3': 'audio/mpeg',
      '.mp4': 'video/mp4',
      '.ogg': 'audio/ogg',
      '.otf': 'font/otf',
      '.pdf': 'application/pdf',
      '.png': 'image/png',
      '.svg': 'image/svg+xml',
      '.txt': 'text/plain; charset=utf-8',
      '.ttf': 'font/ttf',
      '.wasm': 'application/wasm',
      '.webm': 'video/webm',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2'
    };
    return types[ext] || 'application/octet-stream';
  }

  /**
   * Returns the esbuild executable path for the current platform.
   * @returns {String}
   */
  _getEsbuildExecutable() {
    var pkg_dir = path.dirname(require.resolve(
      '@esbuild/' + process.platform + '-' + process.arch + '/package.json'));
    if(process.platform == 'win32') {
      return path.join(pkg_dir, 'esbuild.exe');
    }
    return path.join(pkg_dir, 'bin', 'esbuild');
  }

  /**
   * Opens a native file preview or a served presentation in its managed window.
   * @param {string} file_path Presentation directory.
   * @param {string} type Optional mode override.
   * @param {AbortSignal} [signal] Lifetime of the workspace opening the preview.
   * @returns {Promise<Window|false>} Preview context or false when opening is cancelled.
   */
  async open(file_path, type, signal) {
    const windows = this.jsl.inter.windows;
    const standalone = (type || this.presentation._getPresentationMode(file_path)) === 'standalone';
    const wid = windows.openWindow(standalone ? this.jsl.inter.env.pathJoin(file_path, 'index.html') : 'url.html');
    const win = windows.open_windows[wid];
    const isCurrent = () => windows._isWindowCurrent(wid, win);
    let url;
    try {
      await this.presentation._waitForCapture(win.ready, signal);
      if(signal?.aborted) return false;
      windows._requireCurrentWindow(wid, win);
      if(standalone) {
        await this.presentation._waitForCapture(
          windows._waitForWindowCondition(wid, () => !!win.context.presentation), signal);
      } else {
        url = await this.presentation._waitForCapture(this.presentation._startPresentation(file_path, win._closedSignal()), signal);
      }
      if(signal?.aborted) return false;
      windows._requireCurrentWindow(wid, win);
      const context = win.context;
      var fullscreen = false;
      if(standalone) {
        context.document.addEventListener('keydown', (event) => {
          if(event.key == 'F11' && isCurrent()) {
            fullscreen = !fullscreen;
            win.setFullscreen(fullscreen);
          }
        });
      } else {
        context.document.getElementById('webview').src = url;
        context.document.addEventListener('keydown', function(event) {
          if(!isCurrent()) return;
          var key = event.key ? event.key.toLowerCase() : '';
          if(event.ctrlKey && !event.altKey && !event.shiftKey &&
              key === 's') {
            event.preventDefault();
            context.webview.send('data', { toggle_slide_nav: true });
          } else if(!event.ctrlKey && !event.altKey && !event.shiftKey &&
              event.key == 'F9') {
            event.preventDefault();
            context.webview.send('data', { toggle_stopwatch: true });
          }
        });
        context.webview.addEventListener('ipc-message', (e) => {
          if(isCurrent() && e.args?.[0]?.key === 'F11') {
            fullscreen = !fullscreen;
            win.setFullscreen(fullscreen);
          }
        });
      }
      var presentation_title = this.jsl.inter.lang.currentString(514);
      await this.presentation._waitForCapture(win.setTitle(file_path + ' - ' + presentation_title), signal);
      if(signal?.aborted) return false;
      windows._requireCurrentWindow(wid, win);
      return context;
    } catch(error) {
      if(!signal?.aborted && isCurrent()) await win.close();
      throw error;
    } finally {
      if(signal?.aborted && isCurrent()) await win.close();
    }
  }

  /**
   * Resolves the URL accepted by the native editor preview element.
   * @param {string} file_path Presentation directory.
   * @param {string} type Optional mode override.
   * @param {AbortSignal} signal Lifetime of the editor using the server.
   * @returns {Promise<string>} File path or loopback URL.
   */
  async editorLocation(file_path, type, signal) {
    return (type || this.presentation._getPresentationMode(file_path)) === 'standalone'
      ? this.jsl.inter.env.pathJoin(file_path, 'index.html')
      : this.presentation._startPresentation(file_path, signal);
  }

  /**
   * Relays fullscreen requests from the native embedded preview.
   * @param {Window} context Editor context.
   * @param {Function} toggle Toggle fullscreen.
   * @returns {void}
   */
  bindEditor(context, toggle) {
    context.preview.addEventListener('ipc-message', event => {
      if(event.args[0].key === 'F11') {
        toggle();
      }
    });
  }

}

exports.PRDC_JSLAB_ELECTRON_PRESENTATION_TRANSPORT = PRDC_JSLAB_ELECTRON_PRESENTATION_TRANSPORT;
