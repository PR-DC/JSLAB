/**
 * @file JSLAB Electron SMTP delivery and credential storage
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { stat } = require('node:fs/promises');
const path = require('node:path');

/**
 * Sends email with host-managed SMTP credentials and file access.
 */
class PRDC_JSLAB_ELECTRON_MAIL {

  /**
   * Delivers one message using an explicit server or a saved profile.
   * @param {Object} request Message and transport options.
   * @param {Object} storage Injected application storage.
   * @param {Function} text Localized error messages.
   * @param {AbortSignal} signal Sandbox lifetime and cancellation signal.
   * @returns {Promise<Object>} SMTP delivery result.
   */
  static async send(request, storage, text, signal) {
    const { to, subject, text: body, attachments, options } = request ?? {};
    const header = value => typeof value === 'string' && !/[\r\n\0]/.test(value);
    if(!Array.isArray(to) || !to.length || !to.every(value => header(value) && value.trim()) ||
        !header(subject) || typeof body !== 'string' || !Array.isArray(attachments) ||
        !options || typeof options !== 'object' || Array.isArray(options)) {
      throw new TypeError(text(794));
    }
    const { profile, saveProfile, ...inline } = options;
    for(const name of [profile, saveProfile]) {
      if(name !== undefined && (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(name))) {
        throw new TypeError(text(796));
      }
    }
    let settings = inline;
    if(profile !== undefined) {
      if(Object.keys(inline).length || saveProfile !== undefined) throw new TypeError(text(796));
      const saved = storage.getSecret('smtp-profile-' + profile);
      if(!saved) throw new Error(text(796));
      settings = JSON.parse(saved);
    }
    const { host, from, user, password, port, secure = port === 465,
      requireTLS = !secure, timeout = 30000 } = settings;
    if(typeof host !== 'string' || !host.trim() || /[\s/@?#\\]/.test(host) || !header(from) || !from.trim() ||
        (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) ||
        typeof secure !== 'boolean' || typeof requireTLS !== 'boolean' ||
        !Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647 ||
        (user !== undefined && (!header(user) || !user.trim() || typeof password !== 'string')) ||
        (password !== undefined && user === undefined)) {
      throw new TypeError(text(795));
    }
    signal.throwIfAborted();
    const files = await Promise.all(attachments.map(async file => {
      if(!header(file) || !path.isAbsolute(file) || !(await stat(file).catch(() => null))?.isFile()) {
        throw new Error(text(797) + ' ' + (header(file) ? file : ''));
      }
      return { path: file, filename: path.basename(file) };
    }));
    signal.throwIfAborted();
    if(saveProfile !== undefined) {
      storage.setSecret('smtp-profile-' + saveProfile, JSON.stringify({ host, from, user, password,
        port, secure, requireTLS, timeout }));
    }
    const { createTransport } = require('nodemailer');
    const delivery = createTransport({
      host,
      port: port ?? (secure ? 465 : 587),
      secure,
      requireTLS: !secure && requireTLS,
      auth: user === undefined ? undefined : { user, pass: password },
      disableUrlAccess: true
    });
    try {
      const result = await delivery.sendMail({ to, from, subject, text: body, attachments: files,
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) });
      return { messageId: result.messageId, accepted: result.accepted, rejected: result.rejected,
        response: result.response };
    } catch(error) {
      if(password && error.message.includes(password)) error.message = error.message.replaceAll(password, '[redacted]');
      throw error;
    } finally {
      delivery.close();
    }
  }
}

exports.PRDC_JSLAB_ELECTRON_MAIL = PRDC_JSLAB_ELECTRON_MAIL;
