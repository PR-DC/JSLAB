/**
 * @file JSLAB library file system submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

/**
 * Class for JSLAB file system submodule.
 */
class PRDC_JSLAB_LIB_FILE_SYSTEM {

  /**
   * Initializes a new instance of the file system submodule.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
  }

  /**
   * Reads the content of a file at the specified path.
   * @param {string} file_path Path to the file.
   * @param {...*} args
   * @returns {(Buffer|string|false)} The content of the file or false in case of an error.
   */
  readFile(...args) {
    return this.jsl.inter.env.readFileSync(...args);
  }

  /**
   * Extract substring from file using range
   * @param {string} filepath - Path to file
   * @param {Array} range - Character range [start, end]
   * @returns {string|false} Extracted substring or false if the file could not be read.
   */
  getContentFromCharRange(filepath, range) {
    const fileContent = this.readFile(filepath, "utf8");
    if(fileContent === false) return false;
    const [start, end] = range;
    return fileContent.slice(start, end);
  }

  /**
   * Writes data to a specified file synchronously. This method should overwrite the file if it already exists.
   * @param {string} file_path The path to the file where data will be written.
   * @param {Buffer|string} data The data to write to the file.
   * @param {...*} args
   * @returns {boolean} Returns true if the file was written successfully, false if an error occurred.
   */
  writeFile(...args) {
    return this.jsl.inter.env.writeFileSync(...args);
  }

  /**
   * Deletes a specified file synchronously.
   * @param {string} file_path The path to the file that should be deleted.
   * @returns {boolean} Returns true if the file was deleted successfully, false if an error occurred.
   */
  deleteFile(file_path) {
    return this.jsl.inter.env.rmSync(file_path);
  }

  /**
   * Reads the contents of a directory synchronously.
   * @param {string} folder The path to the directory.
   * @param {...*} args
   * @returns {string[]|false} An array of filenames or false in case of an error.
   */
  readDir(...args) {
    return this.jsl.inter.env.readDir(...args);
  }

  /**
   * Deletes a directory and its contents synchronously.
   * @param {string} file_path The directory path.
   * @returns {boolean} Whether the removal succeeded.
   */
  deleteDir(file_path) {
    return this.jsl.inter.env.rmSync(file_path);
  }

  /**
   * Moves a file from source to destination.
   * @param {string} source - The path to the source file.
   * @param {string} destination - The path to the destination file.
   * @returns {boolean} Whether the file was moved.
   */
  moveFile(source, destination) {
    const { env, path } = this.jsl.inter;
    try {
      if(path.comparePaths(source, destination)) return true;
      const moved = env.moveFileSync?.(source, destination);
      if(moved !== undefined) return moved;
      if(env.copyFileSync(source, destination) === false) return false;
      return env.rmSync(source) !== false;
    } catch(err) {
      env.error('@moveFile: ' + err, false);
      return false;
    }
  }

  /**
   * Copies a file from source to destination.
   * @param {string} source - The path to the source file.
   * @param {string} destination - The path to the destination file.
   * @returns {boolean} Whether the file was copied.
   */
  copyFile(source, destination) {
    const { env, path } = this.jsl.inter;
    try {
      if(path.comparePaths(source, destination)) return true;
      return env.copyFileSync(source, destination) !== false;
    } catch(err) {
      env.error('@copyFile: ' + err, false);
      return false;
    }
  }

  /**
   * Lists files in a specified folder, optionally filtering by extension.
   * @param {string} folder Path to the folder.
   * @param {string} [ext] File extension filter. The default lists filenames containing a dot.
   * @returns {string[]|void} Array of file paths matching the extension in the specified folder.
   */
  filesInFolder(folder, ext) {
    const env = this.jsl.inter.env;
    const entries = env._readDirMetadata?.(folder) ?? env.readDir(folder, { withFileTypes: true });
    if(Array.isArray(entries)) {
      return entries
        .filter(entry => !(entry.isdir ?? entry.isDirectory()) &&
          (ext ? entry.name.endsWith('.' + ext) : entry.name.includes('.')))
        .map(entry => env.pathJoin(folder, entry.name));
    } else {
      this.jsl.inter.env.error('@filesInFolder: ' + this.jsl.inter.lang.string(128) + ': ' + folder);
    }
    return false;
  }

  /**
   * Lists all files in a specified folder
   * @param {string} folder Path to the folder.
   * @returns {string[]|false} Array of file names or false when a directory cannot be read.
   */
  allFilesInFolder(folder) {
    const env = this.jsl.inter.env;
    const files = [];
    const pending = [];
    const openFolder = path => {
      const entries = env._readDirMetadata?.(path) ?? env.readDir(path, { withFileTypes: true });
      if(!Array.isArray(entries)) return false;
      pending.push({ path, entries: entries[Symbol.iterator]() });
      return true;
    };
    if(!openFolder(folder)) return false;
    while(pending.length) {
      const current = pending.at(-1);
      const { done, value: entry } = current.entries.next();
      if(done) {
        pending.pop();
      } else if(entry.isdir ?? entry.isDirectory()) {
        if(!openFolder(env.pathJoin(current.path, entry.name))) return false;
      } else {
        files.push(entry.name);
      }
    }
    return files;
  }

  /**
   * Normalizes open dialog return values across Electron sync/async APIs.
   * @param {*} result Return value from an open dialog call.
   * @param {string} caller Name of the caller for error reporting.
   * @returns {*} File path list/string, or an empty array when canceled.
   */
  _normalizeOpenDialogResult(result, caller) {
    if(result === undefined || result === false || result === null) {
      if(caller) {
        this.jsl.inter.env.error(caller + ': ' + this.jsl.inter.lang.string(126));
      }
      return [];
    }
    if(typeof result === 'object' && !Array.isArray(result)) {
      if(result.canceled || !Array.isArray(result.filePaths)) {
        if(caller) {
          this.jsl.inter.env.error(caller + ': ' + this.jsl.inter.lang.string(126));
        }
        return [];
      }
      return result.filePaths;
    }
    return result;
  }

  /**
   * Opens a file picker, using an asynchronous picker when required by the host.
   * @param {Object} options Configuration options for the dialog.
   * @returns {string|string[]|Promise<string|string[]>} Selected paths or an empty array after cancellation.
   */
  chooseFile(options) {
    return this._choosePath(options, '@chooseFile');
  }

  /**
   * Opens a directory picker, using an asynchronous picker when required by the host.
   * @param {Object} [options_in] Picker configuration.
   * @returns {string|string[]|Promise<string|string[]>} Selected paths or an empty array after cancellation.
   */
  chooseFolder(options_in) {
    return this._choosePath({ properties: ['openDirectory'], ...options_in }, '@chooseFolder');
  }

  /**
   * Retrieves a default path based on a specified type.
   * @param {string} type Type of the default path (e.g., 'root', 'documents').
   * @returns {string} The default path for the specified type.
   */
  getDefaultPath(type) {
    return this.jsl.inter.env.getDefaultPath(type);
  }

  /**
   * Opens the specified folder in the system's file manager.
   * @param {string} filepath Path to the folder.
   * @returns {void}
   */
  openFolder(filepath) {
    this.jsl.inter.env.openFolder(filepath);
  }

  /**
   * Creates a directory at the specified path if it does not already exist.
   * This method delegates the directory creation task to the environment's makeDirectory function.
   * @param {string} directory - The path where the directory will be created.
   * @returns {boolean} True if the directory was successfully created or already exists, false if an error occurred.
   */
  makeDirectory(directory) {
    return this.jsl.inter.env.makeDirectory(directory);
  }

  /**
   * Alias for makeDirectory. Creates a directory at the specified path if it does not already exist.
   * This method delegates the directory creation task to the environment's makeDirectory function.
   * @param {string} directory - The path where the directory will be created.
   * @returns {boolean} True if the directory was successfully created or already exists, false if an error occurred.
   */
  mkdir(directory) {
    return this.jsl.inter.env.makeDirectory(directory);
  }

  /**
   * Opens the specified directory in the system's file manager. Alias for `openFolder`.
   * @param {string} filepath Path to the directory.
   * @returns {void}
   */
  openDir(filepath) {
    this.jsl.inter.env.openDir(filepath);
  }

  /**
   * Shows the specified folder in the system's file manager. Alias for `openFolder`.
   * @param {string} filepath Path to the folder.
   * @returns {void}
   */
  showFolder(filepath) {
    this.jsl.inter.env.openFolder(filepath);
  }

  /**
   * Shows the specified directory in the system's file manager. Alias for `openDir`.
   * @param {string} filepath Path to the directory.
   * @returns {void}
   */
  showDir(filepath) {
    this.jsl.inter.env.openDir(filepath);
  }

  /**
   * Opens the program's root folder in the system's file manager.
   * @returns {void}
   */
  openProgramFolder() {
    this.jsl.inter.env.openFolder(this.jsl.inter.env.getDefaultPath('root'));
  }

  /**
   * Shows the specified file in its containing folder within the system's file manager.
   * @param {string} filepath Path to the file.
   * @returns {void}
   */
  showFileInFolder(filepath) {
    this.jsl.inter.env.showFileInFolder(filepath);
  }

  /**
   * Shows the specified file in its containing directory within the system's file manager. Alias for `showFileInFolder`.
   * @param {string} filepath Path to the file.
   * @returns {void}
   */
  showFileInDir(filepath) {
    this.jsl.inter.env.showFileInDir(filepath);
  }

  /**
   * Reads a CSV file as trimmed strings, including quoted fields.
   * @param {string} filePath - Path to the CSV file.
   * @param {string} delimiter - Delimiter used in the CSV file (e.g., ',', ';', '\t').
   * @param {boolean} [hasHeader]
   * @returns {Array<Object|Array<string>>|false} Parsed rows or false if the file could not be read.
   */
  readcsv(filePath, delimiter = ',', hasHeader = false) {
    const { env, format } = this.jsl.inter;
    const data = env.readFileSync(filePath, 'utf-8');
    if(data === false) return false;
    const rows = format.parseCsvText(data, delimiter);
    for(const row of rows) {
      for(let i = 0; i < row.length; i++) row[i] = row[i].trim();
    }
    if(!hasHeader || !rows.length) return rows;
    const headers = rows.shift();
    return rows.map(row => Object.fromEntries(headers.map((header, index) => [header, row[index]])));
  }

  /**
   * Checks if the specified file exists.
   * @param {string} file - The path to the file to check.
   * @returns {*}
   */
  checkFile(file) {
    return this.jsl.inter.env.checkFile(file);
  }

  /**
   * Checks if the specified file exists.
   * @param {string} file - The path to the file to check.
   * @returns {*}
   */
  existFile(file) {
    return this.checkFile(file);
  }

  /**
   * Checks if the specified directory exists.
   * @param {string} directory - The path to the directory to check.
   * @returns {*}
   */
  checkDirectory(directory) {
    return this.jsl.inter.env.checkDirectory(directory);
  }

  /**
   * Checks if the specified directory exists.
   * @param {string} directory - The path to the directory to check.
   * @returns {*}
   */
  existDirectory(directory) {
    return this.checkDirectory(directory);
  }

  /**
   * Recursively copies a directory from the source path to the destination path.
   * @param {string} src - The source directory path.
   * @param {string} dest - The destination directory path.
   * @returns {void|false} False if the source or target could not be copied.
   */
  copyDir(src, dest) {
    // Check if the source directory exists
    const env = this.jsl.inter.env;
    if(!env.checkDirectory(src)) {
      env.error('@copyDir: ' + this.jsl.inter.lang.string(173));
      return false;
    }
    const relative = env.pathRelative(env._pathForDirectoryCopy?.(src) ?? src,
      env._pathForDirectoryCopy?.(dest) ?? dest);
    if(!relative) return;
    if(!env.pathIsAbsolute(relative) && relative !== '..' && !/^\.\.[\\/]/.test(relative)) {
      env.error('@copyDir: ' + this.jsl.inter.lang.string(789));
      return false;
    }
    const entries = env.readDir(src, { withFileTypes: true });
    if(!Array.isArray(entries) || env.makeDirectory(dest) === false) return false;

    // Iterate through each entry (file or directory)
    for(const entry of entries) {
      const src_path = this.jsl.inter.env.pathJoin(src, entry.name);
      const dest_path = this.jsl.inter.env.pathJoin(dest, entry.name);

      if(entry.isDirectory()) {
        // Recursively copy directories
        if(this.copyDir(src_path, dest_path) === false) return false;
      } else {
        // Copy files
        if(env.copyFileSync(src_path, dest_path) === false) return false;
      }
    }
  }

  /**
   * Copies a folder from the source path to the destination path.
   * @param {string} src - The source folder path.
   * @param {string} dest - The destination folder path.
   * @returns {*}
   */
  copyFolder(src, dest) {
    return this.copyDir(src, dest);
  }

  /**
   * Copies a directory from the source path to the destination path.
   * @param {string} src - The source directory path.
   * @param {string} dest - The destination directory path.
   * @returns {*}
   */
  cp(src, dest) {
    return this.copyDir(src, dest);
  }

  /**
   * Extracts a 7z archive into the destination directory.
   * @param {string} src - The source 7z archive path.
   * @param {string} dest - The destination directory path.
   * @returns {void|false} False if extraction fails.
   */
  copyDir7z(src, dest) {
    const env = this.jsl.inter.env;
    const source = env._resolveFsPath?.(src) ?? src;
    const destination = env._resolveFsPath?.(dest) ?? dest;
    const result = env.spawnSync(env.bin7zip, ['x', '-o' + destination, '-y', '--', source],
      { stdio: 'ignore', windowsHide: true });
    if(result?.status !== 0) {
      if(result) env.error('@copyDir7z: ' + this.jsl.inter.lang.string(790) + (result.error ? ' ' + result.error.message : ''));
      return false;
    }
  }

  /**
   * Selects paths using the available dialog API and normalizes its result.
   * @param {Object} options Dialog options.
   * @param {string} [caller] Calling command name used for cancellation errors.
   * @returns {*} Selected paths or their promise.
   */
  _choosePath(options, caller) {
    const signal = this.jsl.inter.execution?.signal?.();
    if(signal?.aborted) return [];
    var file_path;
    if(typeof this.jsl.inter.env.showOpenDialogSync == 'function') {
      file_path = this.jsl.inter.env.showOpenDialogSync(options);
    }
    if(signal?.aborted) return [];
    if(file_path === false && typeof this.jsl.inter.env.showOpenDialog == 'function') {
      file_path = this.jsl.inter.env.showOpenDialog(options);
    } else if(typeof file_path === 'undefined' &&
        typeof this.jsl.inter.env.showOpenDialogSync != 'function' &&
        typeof this.jsl.inter.env.showOpenDialog == 'function') {
      file_path = this.jsl.inter.env.showOpenDialog(options);
    }
    const NativePromise = this.jsl._Promise || Promise;
    const completion = PRDC_JSLAB_EXECUTION.callbackCompletion(file_path, NativePromise);
    if(completion) {
      const pending = this.jsl.awaitResource(completion);
      return PRDC_JSLAB_EXECUTION.waitForOperation(pending, signal, NativePromise).then(out =>
        signal?.aborted ? [] : this._normalizeOpenDialogResult(out, caller));
    }
    return this._normalizeOpenDialogResult(file_path, caller);
  }

  /**
   * Selects an export target through async dialogs with a synchronous fallback.
   * @param {Object} options Save dialog options.
   * @param {AbortSignal} [signal] Lifetime of the owner, defaulting to the current workspace.
   * @returns {Promise<*>} Selected target or no target after cancellation.
   */
  async _chooseSaveTarget(options, signal = this.jsl.inter.execution?.signal?.()) {
    const env = this.jsl.inter.env;
    if(signal?.aborted) return;
    var save_target = false;
    if(typeof env.showSaveDialog == 'function') {
      const pending = this.jsl.awaitResource(env.showSaveDialog(options, signal));
      save_target = await PRDC_JSLAB_EXECUTION.waitForOperation(pending, signal, this.jsl._Promise || Promise);
      if(signal?.aborted || save_target?.canceled) {
        return;
      }
    }
    if(!save_target && typeof env.showSaveDialogSync === 'function') {
      save_target = env.showSaveDialogSync(options);
    }
    return signal?.aborted ? undefined : save_target;
  }

  /**
   * Resolves a directory relative to the active workspace.
   * @param {string} path Candidate directory.
   * @returns {string|false} Resolved path when it is a directory.
   */
  _resolveWorkspaceDirectory(path) {
    const { env } = this.jsl.inter;
    const candidate = env._resolveFsPath?.(path) ?? env.pathResolve(path);
    return env.checkDirectory(candidate) ? candidate : false;
  }

  /**
   * Writes data to a selected browser file handle or a filesystem path.
   * @param {Object|string} save_target Selected save target or file path.
   * @param {*} data Data to write.
   * @param {Object} [options={}] MIME type and fallback path options.
   * @returns {Promise<*>} Host save result.
   */
  async _writeSaveTarget(save_target, data, options = {}) {
    var file_path = typeof save_target == 'object' && save_target !== null
      ? save_target.filePath
      : save_target;
    file_path = options.filePath || file_path;
    if(typeof this.jsl.inter.env.saveLocalFile == 'function' &&
        save_target && typeof save_target == 'object') {
      var result = await this.jsl.inter.env.saveLocalFile(save_target, data,
        { ...options, filePath: file_path });
      if(result !== false) {
        return result;
      }
    }
    return this.jsl.inter.env.writeFileSync(file_path, data);
  }

  /**
   * Resolves a module directory or asks the user to choose one.
   * @param {string} path Candidate module directory.
   * @param {string} caller Calling command name.
   * @returns {string|false} Resolved directory or cancellation.
   */
  _resolveModuleDirectory(path, caller) {
    if(typeof path === 'string' && path.length) {
      path = this._resolveWorkspaceDirectory(path) || this.jsl.pathResolve(path);
      if(!path) return false;
    } else if(!path) {
      var selection = this.jsl.inter.env.showOpenDialogSync({
        title: this.jsl.inter.lang.currentString(141),
        buttonLabel: this.jsl.inter.lang.currentString(142),
        properties: ['openDirectory']
      });
      path = typeof selection === 'string' ? selection : !selection?.canceled && (selection?.filePaths || selection)?.[0];
      if(!path) {
        this.jsl.inter.env.error(caller + ': ' + this.jsl.inter.lang.string(119) + '.');
        return false;
      }
    }
    return this.jsl.inter.env.addPathSep(path);
  }

}

exports.PRDC_JSLAB_LIB_FILE_SYSTEM = PRDC_JSLAB_LIB_FILE_SYSTEM;
