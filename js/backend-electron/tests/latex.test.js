/**
 * @file JSLAB LaTeX toolchain regression checks
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_LATEX } = require('../latex');
const { PRDC_JSLAB_LATEX_COMPILER } = require('../../other-shared/latex-compiler');
const fs = require('node:fs/promises');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const { once } = require('node:events');

const tests = new PRDC_JSLAB_TESTS();

tests.add('LaTeX disposal stops non-streaming tools and prevents new tool launches', async function(assert) {
  const latex = new PRDC_JSLAB_LATEX();
  const options = { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
  const run = latex.run(process.execPath, ['-e', 'console.log("READY"); setInterval(() => {}, 1000)'], options, 5000);
  try {
    const child = latex._tools.keys().next().value;
    const [ready] = await Promise.race([once(child.stdout, 'data'), run.then(result => {
      throw Error('Tool fixture exited before it was ready: ' + result.output);
    })]);
    assert.equal(ready.trim(), 'READY');
    assert.equal(process.kill(child.pid, 0), true);
    const started = Date.now();
    const disposing = latex.dispose();
    assert.equal(latex.dispose(), disposing);
    await disposing;
    await run;
    assert.throws(() => process.kill(child.pid, 0), /ESRCH/);
    assert.equal(latex._tools.size, 0);
    assert.ok(Date.now() - started < 4000, 'Disposal must stop the active tool before its deadline.');
    const after = await latex.run(process.execPath, ['-e', 'console.log("unexpected tool launch")'], options, 1500);
    assert.deepEqual(after, { code: null, output: '' });
  } finally {
    await run;
  }
});

tests.add('canceling a workspace LaTeX build stops a running native tool probe', async function(assert) {
  const directory = path.join(app_path, 'temp');
  await fs.mkdir(directory, { recursive: true });
  const root = await fs.mkdtemp(path.join(directory, 'latex-workspace-test-'));
  const source = path.join(root, 'main.tex');
  const controller = new AbortController();
  const detect = PRDC_JSLAB_LATEX.prototype.detect;
  let release, build, project;
  const started = new Promise(resolve => { release = resolve; });
  PRDC_JSLAB_LATEX.prototype.detect = async function() {
    project = this;
    const options = { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
    const running = this.run(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], options, 2000);
    release(this._tools.keys().next().value);
    await running;
    return { engine: 'pdflatex', missing: ['pdflatex'] };
  };
  try {
    await fs.writeFile(source, '');
    build = PRDC_JSLAB_LATEX.compileFile(source, undefined, undefined, controller.signal);
    const child = await Promise.race([started, build.then(() => { throw Error('Tool probe never started.'); })]);
    assert.equal(process.kill(child.pid, 0), true);
    controller.abort();
    assert.equal((await build).cancelled, true);
    assert.throws(() => process.kill(child.pid, 0), /ESRCH/);
    assert.equal(project._tools.size, 0);
  } finally {
    PRDC_JSLAB_LATEX.prototype.detect = detect;
    await project?.dispose();
    await build?.catch(() => {});
    await fs.rm(root, { recursive: true, force: true });
  }
});

tests.add('canceling a workspace LaTeX build terminates a pending WebAssembly worker', async function(assert) {
  const controller = new AbortController();
  let posted, stopped = 0, published = 0;
  const started = new Promise(resolve => { posted = resolve; });
  const worker = { postMessage: () => posted(), terminate: () => { stopped++; } };
  const build = PRDC_JSLAB_LATEX_COMPILER.compileWasmFile('main.tex', {
    createWorker: () => worker,
    snapshot: () => ({ main: 'main.tex', project: 'fixture', files: [] }),
    publish: () => { published++; }
  }, controller.signal);
  try {
    await started;
    controller.abort();
    assert.deepEqual(await Promise.race([build, require('node:timers/promises').setImmediate('pending')]),
      { ok: false, cancelled: true, missing: [], log: '' });
    assert.equal(stopped, 1);
    assert.equal(published, 0);
  } finally {
    worker.onmessage?.({ data: { error: 'Test cleanup' } });
    await build.catch(() => {});
  }
});

tests.add('LaTeX toolchain discovery extends configured and PATH directories with MiKTeX support tools', function(assert) {
  const latex = new PRDC_JSLAB_LATEX();
  const configured = path.resolve('configured-tex');
  const inherited = path.resolve('inherited-tools');
  const program = path.parse(process.cwd()).root + path.join('Program Files');
  const local = path.resolve('local-app-data');
  const result = latex.toolchainDirectories(configured, {
    Path: inherited + path.delimiter + configured,
    LOCALAPPDATA: local,
    ProgramFiles: program
  });

  assert.equal(result.path_key, 'Path');
  assert.deepEqual(result.dirs.slice(0, 2), [configured, inherited]);
  assert.equal(result.dirs.filter(dir => path.normalize(dir).toLowerCase() ===
    path.normalize(configured).toLowerCase()).length, 1);
  if(process.platform === 'win32') {
    assert.ok(result.dirs.includes(path.join(program, 'MiKTeX', 'miktex', 'bin', 'x64')));
    assert.ok(result.dirs.includes(path.join(program, 'Git', 'usr', 'bin')));
  }
}, { tags: ['unit', 'backend', 'latex'] });

tests.add('LaTeX reverse jumps prefer the clicked text over a float elsewhere on the page', async function(assert) {
  const directory = path.join(app_path, 'temp');
  await fs.mkdir(directory, { recursive: true });
  const root = await fs.mkdtemp(path.join(directory, 'latex-synctex-'));
  const latex = new PRDC_JSLAB_LATEX();
  const main = path.join(root, 'main.tex');
  const figures = path.join(root, 'figures.tex');
  const pdf = path.join(root, 'main.pdf');
  const sp = points => Math.round(points * 65536 * 72.27 / 72);
  try {
    await Promise.all([fs.writeFile(main, ''), fs.writeFile(figures, '')]);
    await latex.open(main);
    latex.preview = { pdf };
    await fs.writeFile(path.join(root, 'main.synctex.gz'), gzipSync([
      'SyncTeX Version:1', 'Input:1:' + main, 'Input:2:' + figures,
      'Output:pdf', 'Magnification:1000', 'Unit:1', 'X Offset:0', 'Y Offset:0',
      'Content:', '{1', '(1,12:' + sp(140) + ',' + sp(265) + ':0,0,0',
      'x1,10:' + sp(200) + ',' + sp(265), ')',
      '(2,5:' + sp(150) + ',' + sp(332) + ':0,0,0', 'x2,4:' + sp(230) + ',' + sp(332),
      ')', '}1', 'Postamble:', 'Post scriptum:'
    ].join('\n')));
    let queries = 0;
    latex.query = async () => {
      queries++;
      return { Input: figures, Line: '14', Column: '-1' };
    };
    assert.deepEqual(await latex.reverse(1, 168, 262), { file: 'main.tex', line: 10, column: -1 });
    assert.deepEqual(await latex.reverse(1, 190, 329), { file: 'figures.tex', line: 4, column: -1 });
    assert.equal(queries, 0);
    assert.equal((await latex.reverse(1, 192, 450)).line, 14);
    assert.equal(queries, 1);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

tests.add('LaTeX lists the project hierarchy and previews assets under its root', async function(assert) {
  const latex = new PRDC_JSLAB_LATEX();
  const folder = path.join(app_path, 'examples', 'resources', 'latex-project');
  const opened = await latex.open(folder);
  assert.equal(opened.main, 'main.tex');
  const images = opened.tree.find(entry => entry.name === 'images');
  assert.equal(images.children.length, 3);
  for(const asset of images.children) {
    const result = await latex.readAsset(asset.file);
    assert.equal(result.type, asset.preview);
    assert.ok(result.data.length > 0);
  }
  const chapter = path.join('sections', 'figures.tex');
  assert.equal((await latex.open(folder, chapter)).main, chapter);
  assert.equal((await latex.open(path.join(folder, 'main.tex'))).main, 'main.tex');
  assert.equal(await latex.open(folder, path.join('..', 'hello_world.tex')), null);
  assert.equal(await latex.resolvePath('..'), null);
});

tests.add('LaTeX parses SyncTeX locations without splitting drive letters and ignores secondary matches', async function(assert) {
  const latex = new PRDC_JSLAB_LATEX();
  const input = path.resolve('chapter.tex');
  latex.root = path.dirname(input);
  latex.preview = { pdf: path.resolve('main file.pdf') };
  latex.toolchain = { bin: { synctex: 'synctex' }, env: {} };
  latex.resolve = async file => {
    if(file === 'chapter.tex' || file === input) return input;
    return null;
  };
  latex.run = async (executable, args) => {
    assert.equal(executable, 'synctex');
    if(args[0] === 'view') {
      assert.equal(args[2], '8:2:' + input);
      assert.equal(args[4], latex.preview.pdf);
      return { output: 'SyncTeX result begin\r\nOutput:main file.pdf\r\nPage:2\r\nx:32.5\r\ny:42\r\n' +
        'h:31\r\nv:44\r\nW:10\r\nH:12\r\nOutput:main file.pdf\r\nPage:3\r\nSyncTeX result end' };
    }
    assert.equal(args[2], '2:32.500:42.000:' + latex.preview.pdf);
    return { output: 'SyncTeX result begin\r\nOutput:main file.pdf\r\nInput:' + input +
      '\r\nLine:8\r\nColumn:-1\r\nSyncTeX result end' };
  };
  const hit = await latex.forward('chapter.tex', 8, 2);
  assert.equal(hit.page, 2);
  assert.equal(hit.width, 10);
  const result = await latex.reverse(hit.page, hit.x, hit.y);
  assert.equal(result.file, 'chapter.tex');
  assert.equal(result.line, 8);
  assert.equal(result.column, -1);
  let complete;
  latex.run = () => new Promise(resolve => { complete = resolve; });
  const late = latex.query('view', '-i', '8:2:' + input);
  await latex.dispose();
  complete({ output: 'SyncTeX result begin\nOutput:main file.pdf\nPage:2\nSyncTeX result end' });
  assert.equal(await late, null);
});

tests.add('LaTeX retains the successful build when a later build fails or is cancelled', async function(assert) {
  const directory = path.join(app_path, 'temp');
  await fs.mkdir(directory, { recursive: true });
  const root = await fs.mkdtemp(path.join(directory, 'latex-project-'));
  const latex = new PRDC_JSLAB_LATEX();
  const build_dirs = [];
  let state = 'success';
  let finish_publication, start_publication;
  const publishing = new Promise(resolve => { start_publication = resolve; });
  const copyOutput = latex.copyOutput.bind(latex);
  latex.copyOutput = async (source, destination) => {
    if(state === 'publishing' && destination.endsWith('.pdf')) {
      await new Promise(resolve => { finish_publication = resolve; start_publication(); });
    }
    await copyOutput(source, destination);
  };
  latex.toolchain = { bin: { latexmk: 'latexmk', pdflatex: path.join(root, 'TeX engine', 'pdflatex') }, env: {}, miktex: true };
  latex.build = async (_, args) => {
    const dir = args.find(arg => arg.startsWith('-outdir=')).slice(8);
    build_dirs.push(dir);
    const config = await fs.readFile(args[args.indexOf('-r') + 1], 'utf8');
    assert.ok(config.includes('TeX engine/pdflatex" --disable-installer -no-shell-escape'));
    assert.ok(args.includes('-norc'));
    if(state === 'cancel') latex.cancel();
    if(state === 'success' || state === 'publishing') {
      await fs.writeFile(path.join(dir, 'main file.pdf'), state === 'success' ? 'first build' : 'cancelled build');
      await fs.writeFile(path.join(dir, 'main file.synctex.gz'), 'first map');
    }
    if(state !== 'cancel') await fs.writeFile(path.join(dir, 'main file.log'), 'Compiler transcript: ' + state);
    return { code: state === 'fail' ? 1 : 0, output: 'Tool output: ' + state };
  };
  try {
    const folder = path.join(root, 'source');
    await fs.mkdir(folder);
    const main = path.join(folder, 'main file.tex');
    await fs.writeFile(main, 'source');
    const file = path.join('source', 'main file.tex');
    await latex.open(root, file);
    const success = await latex.compile(file, undefined, true);
    assert.equal(success.ok, true);
    assert.equal(success.log, 'Compiler transcript: success');
    assert.equal(await fs.readFile(path.join(folder, 'main file.pdf'), 'utf8'), 'first build');
    assert.equal(await fs.readFile(path.join(folder, 'main file.log'), 'utf8'), 'Compiler transcript: success');
    const previous = latex.preview.pdf;
    state = 'fail';
    const failed = await latex.compile(file, undefined, true);
    assert.equal(failed.ok, false);
    assert.equal(failed.log, 'Compiler transcript: fail');
    assert.equal(failed.output, 'Tool output: fail');
    state = 'cancel';
    assert.equal((await latex.compile(file, undefined, true)).cancelled, true);
    assert.equal(latex.preview.pdf, previous);
    assert.equal(await fs.readFile(previous, 'utf8'), 'first build');
    assert.equal(await fs.readFile(path.join(folder, 'main file.pdf'), 'utf8'), 'first build');
    assert.equal(await fs.readFile(path.join(folder, 'main file.log'), 'utf8'), 'Compiler transcript: fail');
    state = 'publishing';
    const late = latex.compile(file, undefined, true);
    await publishing;
    latex.cancel();
    finish_publication();
    assert.equal((await late).cancelled, true);
    assert.equal(latex.preview.pdf, previous);
    assert.equal(await fs.readFile(path.join(folder, 'main file.pdf'), 'utf8'), 'first build');
    assert.ok((await fs.readdir(folder)).every(name => !name.startsWith('.jslab-latex-')));
    for(const dir of build_dirs.slice(1)) {
      assert.equal(await fs.stat(dir).catch(error => error.code), 'ENOENT');
    }
  } finally {
    finish_publication?.();
    await latex.dispose();
    await fs.rm(root, { recursive: true, force: true });
  }
});

tests.add('Windows native LaTeX cancellation retires the compiler and its descendants', async function(assert) {
  if(process.platform !== 'win32') assert.skip('Windows LaTeX process ownership test.');
  const directory = path.join(app_path, 'temp');
  await fs.mkdir(directory, { recursive: true });
  const root = await fs.mkdtemp(path.join(directory, 'latex-job-test-'));
  const latex = new PRDC_JSLAB_LATEX();
  const fixture = path.join(root, 'compiler.ps1');
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  let running, timeout, toolPid;
  try {
    await fs.writeFile(fixture, [
      "$ErrorActionPreference = 'Stop'",
      "$child = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -WindowStyle Hidden -PassThru " +
        "-ArgumentList @('-NoProfile', '-NonInteractive', '-Command', '\"Start-Sleep -Seconds 120\"')",
      "[Console]::WriteLine('OWNED_PID=' + $child.Id)",
      "Wait-Process -Id $child.Id"
    ].join('\n'));
    const started = new Promise((resolve, reject) => {
      let output = '';
      latex.onLog = chunk => {
        output += chunk;
        const match = /OWNED_PID=(\d+)\s/.exec(output);
        if(match) resolve(Number(match[1]));
      };
      timeout = setTimeout(() => reject(Error('The Windows compiler fixture did not start.')), 10000);
    });
    latex.building = true;
    running = latex.build(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fixture],
      { cwd: root, env: process.env }, root);
    toolPid = await Promise.race([started, running.then(result => {
      throw Error('Compiler fixture exited before reporting its child. Exit code: ' + result.code + '. ' + result.output);
    })]);
    assert.equal(process.kill(toolPid, 0), true);
    latex.cancel();
    await running;
    let exited = false;
    for(let attempt = 0; attempt < 20 && !exited; attempt++) {
      try {
        process.kill(toolPid, 0);
      } catch(error) {
        if(error.code !== 'ESRCH') throw error;
        exited = true;
      }
      if(!exited) await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(exited, true);
  } finally {
    clearTimeout(timeout);
    latex.cancel();
    if(toolPid) {
      try { process.kill(toolPid); } catch {}
    }
    await running?.catch(() => {});
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}, { tags: ['integration', 'backend', 'latex', 'windows'], timeout_ms: 20000 });

exports.MODULE_TESTS = tests;
