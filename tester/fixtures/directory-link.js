/**
 * @file Real directory link fixture for native workspace tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { randomUUID } = require('node:crypto');
const { mkdir, rm, rmdir, symlink } = require('node:fs/promises');
const path = require('node:path');

/** Creates a directory symlink or junction inside the test profile. */
class PRDC_JSLAB_GUI_TEST_DIRECTORY_LINK {

  /**
   * Creates the fixture and registers cleanup of its known filesystem entries.
   * @param {Object} app Isolated application session.
   * @param {Function} restore Registers the cleanup callback.
   * @returns {Promise<string>} Directory containing the link.
   */
  static async install(app, restore) {
    const workspace = app.scriptPath('gui-directory-link-' + randomUUID());
    const target = path.join(workspace, 'target');
    const link = path.join(workspace, 'report.txt');
    let created = false;
    restore(async () => {
      if(!created) return;
      await rm(link, { force: true });
      await rmdir(target).catch(error => {
        if(error.code !== 'ENOENT') throw error;
      });
      await rmdir(workspace);
    });
    await mkdir(workspace);
    created = true;
    await mkdir(target);
    await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir');
    return workspace;
  }
}

exports.PRDC_JSLAB_GUI_TEST_DIRECTORY_LINK = PRDC_JSLAB_GUI_TEST_DIRECTORY_LINK;
