/**
 * @file JSLAB Electron application storage
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const Store = require('electron-store');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { PRDC_JSLAB_STORAGE } = require('../other-shared/storage');
const { ipcMain, ipcRenderer, safeStorage } = require('electron');
const channel = 'JSLAB_SETTINGS';

/**
 * Stores application settings and encrypts secrets with operating-system storage.
 */
class PRDC_JSLAB_ELECTRON_STORAGE extends PRDC_JSLAB_STORAGE {

  /**
   * Connects native settings and optional older renderer storage.
   * @param {Object} [options] Native settings options.
   */
  constructor(options) {
    super();
    if(!ipcRenderer || options !== undefined) {
      this._settings = new Store(options);
      if(ipcMain && options === undefined) this._bindRendererSettings();
    }
    try {
      this._legacy = globalThis.localStorage;
    } catch{}
  }

  /**
   * Reads a value from native application settings.
   * @param {string} key Setting name.
   * @returns {*} Stored value.
   */
  _read(key) {
    return this._settings ? this._settings.get(key) : this._request('read', key);
  }

  /**
   * Writes a value to native application settings.
   * @param {string} key Setting name.
   * @param {*} value Setting value.
   * @returns {void}
   */
  _write(key, value) {
    if(this._settings) this._settings.set(key, value);
    else this._request('write', key, value);
  }

  /**
   * Removes a native application setting.
   * @param {string} key Setting name.
   * @returns {void}
   */
  _remove(key) {
    if(this._settings) this._settings.delete(key);
    else this._request('remove', key);
  }

  /**
   * Lists all native application setting names.
   * @returns {Array<string>} Stored setting names.
   */
  _keys() {
    return this._settings ? Object.keys(this._settings.store) : this._request('keys');
  }

  /** Serializes settings operations from native windows through the main process. */
  _bindRendererSettings() {
    const localPages = path.resolve(__dirname, '../../html');
    ipcMain.on(channel, (event, action, key, value) => {
      try {
        const frame = event.senderFrame;
        if(!frame || frame !== event.sender.mainFrame || path.dirname(fileURLToPath(frame.url)) !== localPages) {
          throw Error(/* lang-fixed */ 'Invalid application settings request.');
        }
        if(action === 'keys') {
          event.returnValue = { value: this._keys() };
          return;
        }
        if(typeof key !== 'string') throw Error(/* lang-fixed */ 'Invalid application setting name.');
        if(action === 'read') {
          event.returnValue = { value: this._read(key) };
        } else if(action === 'write') {
          this._write(key, value);
          event.returnValue = {};
        } else if(action === 'remove') {
          this._remove(key);
          event.returnValue = {};
        } else {
          throw Error(/* lang-fixed */ 'Invalid application settings request.');
        }
      } catch(error) {
        event.returnValue = { error: error.message };
      }
    });
  }

  /** Preserves the synchronous settings contract in native renderers. */
  _request(action, key, value) {
    const reply = ipcRenderer.sendSync(channel, action, key, value);
    if(reply.error) throw Error(reply.error);
    return reply.value;
  }

  /**
   * Reports whether an encrypted secret is present without decrypting it.
   * @param {string} key Secret name.
   * @returns {boolean} Whether the secret is stored.
   */
  hasSecret(key) {
    return !!this.get(key + '-encrypted');
  }

  /**
   * Decrypts a stored secret for its caller.
   * @param {string} key Secret name.
   * @returns {string} Secret value, or an empty string when absent.
   */
  getSecret(key) {
    const encoded = this.get(key + '-encrypted');
    return encoded ? this._secureStorage().decryptString(Buffer.from(encoded, 'base64')) : '';
  }

  /**
   * Encrypts a secret before writing application storage.
   * @param {string} key Secret name.
   * @param {string} value Secret value.
   * @returns {void}
   */
  setSecret(key, value) {
    this.set(key + '-encrypted', this._secureStorage().encryptString(value).toString('base64'));
  }

  /**
   * Removes a secret from application storage.
   * @param {string} key Secret name.
   * @returns {void}
   */
  deleteSecret(key) {
    this.delete(key + '-encrypted');
  }

  /**
   * Requires operating-system encryption before accessing secret contents.
   * @returns {Object} Electron secure-storage service.
   */
  _secureStorage() {
    if(!safeStorage || !safeStorage.isEncryptionAvailable()) {
      throw new Error('Secure credential storage is unavailable on this system.');
    }
    return safeStorage;
  }
}

exports.PRDC_JSLAB_ELECTRON_STORAGE = PRDC_JSLAB_ELECTRON_STORAGE;
