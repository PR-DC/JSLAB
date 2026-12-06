/**
 * @file JSLAB desktop path comparisons
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const path = require('node:path');

module.exports = {

  /**
   * Compares lexical paths accepted by the desktop without resolving symlinks.
   * @param {string} left First path.
   * @param {string} right Second path.
   * @returns {boolean} Whether the normalized paths are equal.
   */
  pathEqual(left, right) {
    if(left === right) return true;
    if(typeof left !== 'string' || typeof right !== 'string' || !left || !right) return false;
    const normalize = value => {
      const result = path.normalize(value);
      const root = path.parse(result).root;
      return result.length > root.length && result.endsWith(path.sep) ? result.slice(0, -1) : result;
    };
    return normalize(left) === normalize(right);
  }
};
