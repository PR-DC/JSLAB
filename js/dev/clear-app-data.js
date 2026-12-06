/**
 * @file Clear app data
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 * @version 0.0.1
 */

/**
 * Class for dev clear app data operations.
 */
class PRDC_JSLAB_DEV_CLEAR_APP_DATA_HELPER {

  /**
   * Runs the module entry point.
   * @returns {void}
   */
  static main() {
    var path = os.homedir() + '\\AppData\\Roaming\\' + data.name;
    console.log('Clearing app data from ' + path);
    fs.rmSync(path, { recursive: true, force: true, maxRetries: 3 });

    console.log('[clear-app-data.js] Execution done in ' + ((performance.now() - t) / 1000).toFixed(3) + ' s');
    process.exit();
  }
}


// Import modules
const fs = require('fs');
const os = require('os');
const readline = require('readline').createInterface({
  input: process.stdin,
  output: process.stdout
});

var data = JSON.parse(fs.readFileSync('package.json'));

console.log('[clear-app-data.js] Started');
var t = performance.now();

// Variables
var confirm = process.argv.includes('--confirm');

if(confirm) {
  readline.question("Clear app data? yes/[no]: ", function(answer) {
    if(answer == 'yes') {
      PRDC_JSLAB_DEV_CLEAR_APP_DATA_HELPER.main();
    } else {
      console.log('Action aborted.');
      console.log('[clear-app-data.js] Execution done in ' + ((performance.now() - t) / 1000).toFixed(3) + ' s');
      process.exit();
    }
    readline.close();
  });
} else {
  PRDC_JSLAB_DEV_CLEAR_APP_DATA_HELPER.main();
}
