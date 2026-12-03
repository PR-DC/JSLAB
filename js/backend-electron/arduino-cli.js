/**
 * @file JSLAB Arduino CLI launcher for language-server project build properties
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { spawn } = require('child_process');

// Keep Arduino CLI's output streams and exit status intact for the language server.
const args = process.argv.slice(2);
const property = process.env.JSLAB_ARDUINO_BUILD_PROPERTY;
const command_index = args[0] === '--config-file' ? 2 : 0;
if(args[command_index] === 'compile' && property) args.splice(command_index + 1, 0, '--build-property', property);

const child = spawn(process.env.JSLAB_ARDUINO_REAL_CLI, args, { stdio: 'inherit', windowsHide: true });
child.on('error', error => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on('exit', code => { process.exitCode = code ?? 1; });
