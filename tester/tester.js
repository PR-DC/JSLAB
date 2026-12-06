/**
 * @file Entry point for the JSLAB tester
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const path = require('path');
const { spawnSync } = require('child_process');
const { PRDC_JSLAB_TEST_CONFIG } = require('./config');
const root = path.resolve(__dirname, '..');

/** Launches the requested suites and forwards test filters to their runners. */
class PRDC_JSLAB_TEST_LAUNCHER {

  /**
   * Runs one child process and records its exit status.
   * @param {string} executable Node or Electron executable.
   * @param {string[]} args Child process arguments.
   * @returns {boolean} Whether the child completed successfully.
   */
  static run(executable, args) {
    const result = spawnSync(executable, args, { cwd: root, stdio: 'inherit', windowsHide: true });
    if(result.error) console.error(result.error);
    const ok = !result.error && result.status === 0;
    if(!ok) process.exitCode = 1;
    return ok;
  }

  /**
   * Selects requested backends or a specialist suite.
   * @param {string[]} args Command-line arguments.
   * @returns {void}
   */
  static start(args) {
    const requested = args.find(arg => arg.startsWith('--suite='))?.slice('--suite='.length) || 'gui';
    const debugger_suite = requested === 'debugger';
    const simulate_gui = requested === 'simulate-runtime' && !args.some(arg => /^--(?:bundle|result|reference)=/.test(arg));
    const electron_default = requested === 'application' || debugger_suite;
    const suite = electron_default || simulate_gui ? 'gui' : requested;
    const backend = args.find(arg => arg.startsWith('--backend='))?.slice('--backend='.length) || (electron_default ? 'electron' : 'both');
    const continue_index = args.findIndex(arg => arg === '--continue-from' || arg.startsWith('--continue-from='));
    const continue_arg = args[continue_index];
    const next_arg = args[continue_index + 1];
    const separate_selector = continue_arg === '--continue-from' && !next_arg?.startsWith('--') ? next_arg : undefined;
    const filters = args.filter((arg, index) => !arg.startsWith('--backend=') && !arg.startsWith('--suite=') &&
        index !== continue_index && !(separate_selector !== undefined && index === continue_index + 1))
      .map(arg => arg === '--shared' ? '--test-shared' : arg);
    const { GUI_RUNNERS, DIAGNOSTIC_SUITES } = PRDC_JSLAB_TEST_CONFIG;
    if(args.includes('--help')) {
      console.log('npm test -- [--backend=both|electron|web] [--shared] [--test-module=NAME] [--test-name=NAME]');
      console.log('npm test -- --continue-from=electron:NUMBER|web:NUMBER');
      console.log('npm test -- --backend=electron|web --continue-from=NUMBER|NAME');
      console.log('npm test -- --suite=' + ['application', 'debugger', ...Object.keys(DIAGNOSTIC_SUITES)].join('|'));
      return;
    }
    if(debugger_suite) {
      if(backend !== 'electron') {
        console.error('The MCP debugger suite requires the Electron backend.');
        process.exitCode = 1;
        return;
      }
      filters.push('--test-module=debugger.integration');
    }
    if(simulate_gui) filters.push('--test-tag=simulate');
    if(continue_arg && suite !== 'gui') {
      console.error('--continue-from requires the GUI suite.');
      process.exitCode = 1;
      return;
    }
    if(Object.hasOwn(DIAGNOSTIC_SUITES, suite)) {
      const [runner, ...defaults] = DIAGNOSTIC_SUITES[suite];
      this.run(process.execPath, [path.join(root, runner), ...defaults, ...filters]);
      return;
    }
    if(suite !== 'gui' || (backend !== 'both' && !Object.hasOwn(GUI_RUNNERS, backend))) {
      console.error('Unknown test suite or backend. Run npm test -- --help.');
      process.exitCode = 1;
      return;
    }
    const backends = backend === 'both' ? Object.keys(GUI_RUNNERS) : [backend];
    let first_backend = backends[0];
    let resume = '';
    if(continue_arg) {
      const selector = (separate_selector ?? continue_arg.slice('--continue-from='.length)).trim();
      const qualified = /^(electron|web):(.*)$/.exec(selector);
      first_backend = qualified?.[1] || (backend === 'both' ? '' : backend);
      resume = (qualified?.[2] ?? selector).trim();
      if(!resume || !backends.includes(first_backend)) {
        console.error('Use --continue-from=electron:NUMBER or --continue-from=web:NUMBER, or specify --backend with a test number or exact name.');
        process.exitCode = 1;
        return;
      }
    }
    if(backend === 'both' && !filters.length && !resume &&
        !this.run(process.execPath, [path.join(root, 'js/dev/check-ui-translations.js')])) return;
    if(!filters.length && !resume && backends.includes('web')) {
      const [runner, ...defaults] = DIAGNOSTIC_SUITES['runtime-audit'];
      if(!this.run(process.execPath, [path.join(root, runner), ...defaults])) return;
    }
    for(const host of backends.slice(backends.indexOf(first_backend))) {
      const runner_args = [path.join(root, GUI_RUNNERS[host]), ...filters];
      if(resume && host === first_backend) runner_args.push('--test-continue-from=' + resume);
      if(!this.run(process.execPath, runner_args)) return;
    }
  }
}

PRDC_JSLAB_TEST_LAUNCHER.start(process.argv.slice(2));
