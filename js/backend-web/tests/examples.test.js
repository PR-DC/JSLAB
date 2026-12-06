/**
 * @file JSLAB Web examples folder integration
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { win32 } = require('node:path');
const tests = new PRDC_JSLAB_TESTS();

tests.add('MATLAB enumeration fields and indexed writes from a worker can be read from the Command Window', async function(assert, directory, encoded, native_fields) {
  const source = pathJoin(directory, 'source.mat');
  const output = pathJoin(directory, 'output.mat');
  assert.ok(writeFile(source, Uint8Array.from(atob(encoded), char => char.charCodeAt(0))) !== false);
  try {
    parallel.init(1);
    const written = await parallel.run({}, null, [source, output], async (input, destination) => {
      const states = await matfile(input).read('states');
      const file = matfile(destination, { Writable: true, Version: '7.3' });
      return [
        await file.write('states', states),
        await file.write('samples', [[1, 2], [3, 4]]),
        await file.write('samples', [[7], [9]], { Start: [1, 2], Count: [2, 1] })
      ];
    });
    assert.deepEqual(written, [true, true, true]);
    const file = matfile(output);
    const states = await file.read('states');
    const fields = (await h5info(output, '/states')).Attributes.find(field => field.Name === 'MATLAB_fields');
    assert.equal(states[1][0].Name, 'Active');
    assert.deepEqual(await file.read('samples'), [[1, 7], [3, 9]]);
    assert.equal(fields.Datatype.Class, native_fields ? 'H5T_VLEN' : 'H5T_STRING');
    assert.deepEqual(fields.Value.map(field => native_fields ? field.join('') : field),
      ['EnumerationInstanceTag', 'ClassName', 'ValueNames', 'Values', 'ValueIndices', 'BuiltinClassName']);
  } finally {
    parallel.terminate();
  }
}, {
  tags: ['gui', 'command-window', 'matlab-parity-web-mat73-enum-fields'],
  timeout_ms: 60000,
  workspace_directory: {
    async args() {
      const fs = require('node:fs');
      const os = require('node:os');
      const path = require('node:path');
      const { createMat73ObjectFixture } = require('../../sandbox/tests/file-system.test');
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jslab-mat73-enum-'));
      const filename = path.join(folder, 'source.mat');
      try {
        await createMat73ObjectFixture(filename);
        const bindings = path.join(__dirname, '../../../build/wasm/netcdf/netcdf4-wasm.mjs');
        const native_fields = fs.existsSync(bindings) && fs.readFileSync(bindings, 'utf8').includes('_jsl_mat73_enum_fields');
        return [fs.readFileSync(filename).toString('base64'), native_fields];
      } finally {
        if(fs.existsSync(filename)) fs.unlinkSync(filename);
        fs.rmdirSync(folder);
      }
    }
  }
});

if(globalThis.gui_browser) {
  tests.add('Web JSON scene example attaches its mesh and animates without a late error', async function(assert) {
    const opened = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(
      'var example_root = await getExamplesFolder(); cd(example_root); await run("window3DFromJson.jsl"); true;'));
    assert.equal(opened.value, true);
    try {
      await gui_browser.waitFor(() => {
        const figure = [...jslab_web.window_manager.windows.values()].find(window =>
          window.iframe.contentWindow.scene?.children?.length);
        const cube = figure?.iframe.contentWindow.scene?.children[0];
        if(!cube) return false;
        if(figure.json_scene_initial_angle === undefined) figure.json_scene_initial_angle = cube.rotation.y;
        return cube.rotation.y !== figure.json_scene_initial_angle;
      }, 'the loaded cube changes rotation', 10000);
    } catch(error) {
      const state = await gui_browser.evaluate(() => ({
        figures: [...jslab_web.window_manager.windows.values()].map(({ iframe }) => ({
          title: iframe.contentDocument.title, scene: iframe.contentWindow.scene?.type,
          rotation: iframe.contentWindow.scene?.children?.[0]?.rotation.y
        })), messages: jslab_web.main.command_window.log.slice(-8).map(entry => entry.data)
      }));
      throw Error(error.message + ' ' + JSON.stringify(state));
    } finally {
      await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('closeWindows("all");'));
    }
  }, { tags: ['gui', 'web', 'integration'], timeout_ms: 25000 });

  tests.add('Web path commands match desktop for names, extensions and identical paths', async function(assert) {
    const files = ['project/chapter.tex', '/workspace/photos/archive.tar.gz', '/workspace/.gitignore', 'file.', 'folder/..'];
    const result = await gui_browser.evaluate(paths => jslab_web.sandbox_api.evaluate(`(() => {
      const previous = jsl.current_path;
      try {
        jsl.current_path = '/workspace/figures';
        return JSON.stringify({
          files: ${JSON.stringify(paths)}.map(file => [pathBaseName(file), pathFileName(file), pathExtName(file)]),
          relative: pathRelative('/workspace/figures', '/workspace/./figures'),
          resolved: pathResolve('flight.csv')
        });
      } finally {
        jsl.current_path = previous;
      }
    })()`), files);
    assert.equal(result.ok, true);
    assert.deepEqual(JSON.parse(result.value), {
      files: files.map(file => [win32.basename(file), win32.parse(file).name, win32.extname(file)]),
      relative: win32.relative('/workspace/figures', '/workspace/./figures'),
      resolved: '/workspace/figures/flight.csv'
    });
  }, { tags: ['gui', 'web', 'integration'] });

  tests.add('Web examples open from the Command Window and launch LaTeX Editor and Simulate', async function(assert) {
    const root = '/workspace/examples';
    const legacy = await gui_browser.evaluate(() => {
      jslab_web._setCurrentPath('/workspace');
      return jslab_web.sandbox_api.evaluate('await editLatex("resources/latex-project")');
    });
    assert.equal(legacy.value, true);
    const opened = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate('await openExamplesFolder()'));
    assert.equal(opened.value, root);
    const state = await gui_browser.evaluate(async root => {
      const fs = jslab_web.fs;
      const project = root + '/resources/latex-project/';
      const pdf_image = await fs.readBytes(project + 'images/example.pdf');
      return {
        directory: jslab_web.current_path,
        latex: fs.existsFileSync(project + 'sections/figures.tex'),
        images: fs.readDirSync(project + 'images').sort(),
        pdf_image: new TextDecoder().decode(pdf_image.slice(0, 5)),
        generated: ['main.pdf', 'main.log'].some(file => fs.existsFileSync(project + file)),
        simulation: fs.existsFileSync(root + '/resources/simulate-6dof.jslmo')
      };
    }, root);
    assert.deepEqual(state, { directory: root + '/', latex: true,
      images: ['example.jpg', 'example.pdf', 'example.png'], pdf_image: '%PDF-', generated: false, simulation: true });

    const relative = await gui_browser.evaluate(() =>
      jslab_web.sandbox_api.evaluate('await editLatex("resources/latex-project")'));
    assert.equal(relative.value, true, JSON.stringify(relative));
    const launch = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(
      'await run("openLatexEditor.jsl"); await run("openSimulateExample.jsl"); true;'));
    assert.equal(launch.ok, true, JSON.stringify(launch));
    await gui_browser.waitFor(() => {
      const windows = jslab_web.window_manager.windows;
      const latex_window = windows.get('latex-editor-window');
      const simulate_window = windows.get('simulate-window');
      const latex = latex_window?.iframe.contentDocument;
      const simulate = simulate_window?.iframe.contentWindow.win_simulate;
      return latex?.getElementById('source-title').textContent === 'main.tex' &&
        simulate?.file_path?.endsWith('/examples/resources/simulate-6dof.jslmo') &&
        [latex_window, simulate_window].every(win => win.element.querySelector('.web-window-icon')?.naturalWidth > 0);
    }, 'both bundled example projects are open', 30000);
    const snippet = await gui_browser.evaluate(async () => {
      jslab_web._setCurrentPath('/workspace');
      const code = jslab_web.fs.readTextFileSync('/workspace/examples/openLatexEditor.jsl');
      return jslab_web.sandbox_api.evaluate(code);
    });
    assert.equal(snippet.ok, true, JSON.stringify(snippet));
    const invalid = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(
      'JSON.stringify([await compileLatex("missing-project/main.tex"), await editLatex("missing-project")])'));
    assert.deepEqual(JSON.parse(invalid.value), [false, false]);

    const preserved = await gui_browser.evaluate(async root => {
      const filename = root + '/animation-controls.jsl';
      const original = jslab_web.fs.readTextFileSync(filename);
      const edited = original + '\n// Workspace edit.\n';
      await jslab_web.fs.writeTextFile(filename, edited);
      try {
        const listing = await jslab_web.sandbox_api.evaluate('JSON.stringify(await getExamples())');
        return { files: listing.ok ? JSON.parse(listing.value) : listing,
          edited: jslab_web.fs.readTextFileSync(filename) === edited };
      } finally {
        await jslab_web.fs.writeTextFile(filename, original);
      }
    }, root);
    if(Array.isArray(preserved.files)) preserved.files.sort();
    assert.deepEqual(preserved, { edited: true, files: ['plot2D.jsl', 'plot3D.jsl', 'plotPlotlyjs.jsl',
      'basicVectorMatrixMath.jsl', 'animation-controls.jsl', 'animateSimulateExample.jsl',
      'exampleDebugger.jsl', 'openLatexEditor.jsl', 'openSimulateExample.jsl', 'animPlot2D.jsl', 'animPlotById2D.jsl',
      'exampleParallel.jsl', 'exampleWorkspaceSaveLoad.jsl', 'showGridData.jsl', 'plotVectors3D.jsl',
      'exampleVectorMatrixMath.jsl', 'exampleSymMath.jsl', 'showAvailablePorts.jsl', 'window3D.jsl',
      'window3DFromJson.jsl', 'codebaseMerge.jsl', 'compileLaTeX.jsl', 'sanitizeLatexUnicode.jsl',
      'simulateMP6DOF.jsl', 'showGamepad.jsl'].sort().map(file => root + '/' + file) });
    const simulate_window = '[data-window-id="simulate-window"]';
    const simulate_frame = simulate_window + ' iframe';
    await gui_browser.evaluate(() => {
      jslab_web.window_manager.focus('simulate-window');
      const frame = jslab_web.window_manager.windows.get('simulate-window').iframe.contentDocument;
      frame.getElementById('simulate-stop-time').value = '123';
    });
    const close_button = simulate_window + ' .web-window-action.close';
    await gui_browser.click(close_button);
    await gui_browser.waitFor(selector => !document.querySelector(selector).contentDocument
      .getElementById('close-dialog-cont').hidden, 'modified Simulate project prompt', 5000, simulate_frame);
    const layout = await gui_browser.evaluate(selector => {
      const frame = document.querySelector(selector);
      const doc = frame.contentDocument;
      const overlay = doc.getElementById('close-dialog-cont');
      const bounds = overlay.getBoundingClientRect();
      const window = frame.parentElement;
      const content_height = window.clientHeight - window.querySelector('.web-window-header').offsetHeight;
      return {
        dialog: overlay.tagName,
        filename: doc.getElementById('close-file').textContent,
        viewport: Math.abs(bounds.left) < 1 && Math.abs(bounds.top) < 1 &&
          Math.abs(bounds.width - frame.contentWindow.innerWidth) < 1 &&
          Math.abs(bounds.height - frame.contentWindow.innerHeight) < 1,
        document: Math.abs(frame.getBoundingClientRect().height - content_height) < 1 &&
          doc.getElementById('simulate-diagram').clientHeight === doc.getElementById('simulate-workspace').clientHeight,
        inert: doc.getElementById('simulate-workspace').inert,
        dimensions: [bounds.left, bounds.top, bounds.width, bounds.height,
          frame.contentWindow.innerWidth, frame.contentWindow.innerHeight]
      };
    }, simulate_frame);
    const { dimensions, ...dialog } = layout;
    assert.ok(dialog.viewport, JSON.stringify(dimensions));
    assert.deepEqual(dialog, { dialog: 'DIV', filename: 'simulate-6dof.jslmo', viewport: true, document: true, inert: true });
    await gui_browser.click('#close-dialog-cancel', simulate_frame);
    await gui_browser.waitFor(selector => document.querySelector(selector)?.contentDocument
      .getElementById('close-dialog-cont').hidden, 'cancel keeps Simulate open', 5000, simulate_frame);
    await gui_browser.click(close_button);
    await gui_browser.waitFor(selector => !document.querySelector(selector).contentDocument
      .getElementById('close-dialog-cont').hidden, 'second modified project prompt', 5000, simulate_frame);
    await gui_browser.click('#close-dialog-discard', simulate_frame);
    await gui_browser.evaluate(() => {
      const manager = jslab_web.window_manager;
      manager.close('latex-editor-window');
      jslab_web._setCurrentPath('/workspace');
    });
    await gui_browser.waitFor(() => !jslab_web.window_manager.windows.has('latex-editor-window') &&
      !jslab_web.window_manager.windows.has('simulate-window'), 'the example editors closed');
  }, { tags: ['gui', 'web', 'integration'], timeout_ms: 45000 });

  tests.add('Web examples render live plots and round-trip parallel and workspace data', async function(assert) {
    const evaluate = code => gui_browser.evaluate(code => jslab_web.sandbox_api.evaluate(code), code);
    const run = (file, expression) => evaluate('await run(' + JSON.stringify(file) + '); ' + expression);
    await evaluate('await openExamplesFolder()');
    try {
      for(const file of ['animPlot2D.jsl', 'animPlotById2D.jsl']) {
        assert.equal((await run(file, 'true;')).value, true);
        await gui_browser.waitFor(() => jslab_web.sandbox_api.evaluate('Number.isFinite(x.at(-1)) && x.at(-1) > t')
          .then(result => result.value === true), 'animated data updates');
        await evaluate('clearInterval(plot_timer); close("all");');
      }
      assert.equal((await run('showGridData.jsl', 'zi.some(row => row.some(Number.isFinite));')).value, true);
      await gui_browser.waitFor(() => [...jslab_web.window_manager.windows.values()].some(win =>
        win.iframe.contentWindow.plot?.plot_cont?.data?.some(trace => trace.type === 'heatmap')), 'grid heatmap renders');
      assert.equal((await run('exampleParallel.jsl', 'results.length === 21 && results[20] === 400;')).value, true);
      assert.equal((await run('exampleWorkspaceSaveLoad.jsl',
        'restored_object.peer.peer === restored_object && restored_object.tags.includes("seed");')).value, true);
    } finally {
      await evaluate('parallel.terminate(); close("all"); cd("/workspace");');
    }
  }, { tags: ['gui', 'web', 'integration'], timeout_ms: 90000 });

  tests.add('Web runs the bundled plotting and vector examples', async function(assert) {
    const run = code => gui_browser.evaluate(code => jslab_web.sandbox_api.evaluate(code), code);
    const plot2d = await run('await openExamplesFolder(); await run("plot2D.jsl"); true;');
    assert.equal(plot2d.ok, true, JSON.stringify(plot2d));
    const exports = await gui_browser.evaluate(async () => {
      const root = '/workspace/examples/out/plot2D';
      const png = await jslab_web.fs.readBytes(root + '.png');
      const pdf = await jslab_web.fs.readBytes(root + '.pdf');
      return { png: Array.from(png.slice(0, 4)), pdf: new TextDecoder().decode(pdf.slice(0, 5)) };
    });
    assert.deepEqual(exports, { png: [137, 80, 78, 71], pdf: '%PDF-' });
    const plot3d = await run('await run("/workspace/examples/plot3D.jsl"); true;');
    assert.equal(plot3d.ok, true, JSON.stringify(plot3d));
    await gui_browser.waitFor(() => Array.from(jslab_web.window_manager.windows.values()).some(win =>
      win.iframe.contentWindow.plot?.plot_cont?.data?.some(trace => trace.type === 'scatter3d' && trace.z?.length > 0)),
    'The 3D helix was rendered');
    const plotly = await run('await run("/workspace/examples/plotPlotlyjs.jsl"); true;');
    assert.equal(plotly.ok, true, JSON.stringify(plotly));
    await gui_browser.waitFor(() => Array.from(jslab_web.window_manager.windows.values()).some(win => {
      const plot = win.iframe.contentDocument?.getElementById('plot-cont');
      return plot?.layout?.title?.text === 'Example plot' && plot.data?.some(trace => trace.yaxis === 'y2');
    }), 'dual-axis Plotly figure rendered');
    const vectors = await run('await run("/workspace/examples/basicVectorMatrixMath.jsl"); JSON.stringify([vector_dot, matrix_sum.toArray()]);');
    assert.equal(vectors.ok, true, JSON.stringify(vectors));
    assert.deepEqual(JSON.parse(vectors.value), [38, [[6, 8], [10, 12]]]);
    await run('cd("/workspace")');
  }, { tags: ['gui', 'web', 'integration'], timeout_ms: 45000 });

  tests.add('Web uses desktop math libraries and resolves CommonJS modules from the script and saved paths', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const app = jslab_web;
      const root = '/workspace/example-modules';
      await app.fs.writeTextFile(root + '/helpers/local.jsl', 'module.exports = [__filename, __dirname];');
      await app.fs.writeTextFile(root + '/helpers/saved.jsl', 'module.exports = 42;');
      await app.fs.writeTextFile(root + '/scripts/main.jsl',
        'var moduleAudit = [...require("../helpers/local.jsl"), require("saved.jsl"), ' +
        'mat.new([[1, 2], [3, 4]]).det(), optimNelderMead(x => x[0] * x[0], [2]).x[0]]; ' +
        'unrequire("saved.jsl");');
      try {
        app.main.folder_navigation.savePath(root + '/helpers');
        return (await app.sandbox_api.evaluate('await run("' + root + '/scripts/main.jsl", undefined, false, true); JSON.stringify(moduleAudit);')).value;
      } finally {
        app.main.folder_navigation.removePath(root + '/helpers');
      }
    });
    const [filename, dirname, saved, determinant, minimum] = JSON.parse(result);
    assert.equal(filename, '/workspace/example-modules/helpers/local.jsl');
    assert.equal(dirname, '/workspace/example-modules/helpers');
    assert.equal(saved, 42);
    assert.equal(determinant, -2);
    assert.ok(Math.abs(minimum) < 1e-4);
  }, { tags: ['gui', 'web', 'integration'], timeout_ms: 45000 });

  tests.add('Web scripts can read a newly selected file before the command completes', async function(assert) {
    const value = await gui_browser.evaluate(async () => {
      const app = jslab_web;
      const picker = window.showOpenFilePicker;
      const support = app.runtime_info.supports_open_picker;
      try {
        app.runtime_info.supports_open_picker = true;
        window.showOpenFilePicker = async () => [{ name: 'script-picker.txt', kind: 'file',
          getFile: async () => new File(['picker data'], 'script-picker.txt') }];
        return (await app.sandbox_api.evaluate('var [scriptPickerPath] = await chooseFile(); readFile(scriptPickerPath, { encoding: "utf8" });')).value;
      } finally {
        window.showOpenFilePicker = picker;
        app.runtime_info.supports_open_picker = support;
      }
    });
    assert.equal(value, 'picker data');
  }, { tags: ['gui', 'web', 'integration'], timeout_ms: 45000 });

  tests.add('Web parity APIs load the GeoTIFF and Cesium assets and solve least squares', async function(assert) {
    const { writeArrayBuffer } = await import('geotiff');
    const image = writeArrayBuffer(new Uint8Array([7, 8]), {
      width: 2, height: 1, GeographicTypeGeoKey: 4326, GTModelTypeGeoKey: 2, GTRasterTypeGeoKey: 1,
      ModelTiepoint: [0, 0, 0, 10, 32, 0], ModelPixelScale: [1, 1, 0]
    });
    const result = await gui_browser.evaluate(async bytes => {
      const file = '/workspace/matlab-parity-smoke.tif';
      const fixture = new Uint8Array(bytes.length + 128 * 1024);
      fixture.set(bytes);
      const fs = jslab_web.fs;
      await fs.writeBytes(file, fixture);
      const original = fs.readFileRange;
      let raster_bytes_read = 0;
      fs.readFileRange = async function(path, offset, count) {
        const result = await original.call(this, path, offset, count);
        if(path === file) raster_bytes_read += result.bytes.length;
        return result;
      };
      try {
        const evaluation = await jslab_web.sandbox_api.evaluate(
          'await (async () => { ' +
          'const [raster, ref] = await readgeoraster("/workspace/matlab-parity-smoke.tif"); ' +
          'const sun = await sunPosition("2024-03-20T12:00Z", 0, 0, {Refraction:false}); ' +
          'const fit = lsqnonlin(x => [x[0] - 3, x[0] - 3], [0]); ' +
          'return JSON.stringify([raster, ref.CoordinateReferenceSystem.Code, sun.altitude, fit.x[0]]); ' +
          '})();'
        );
        return { ...evaluation, raster_bytes_read, file_size: fixture.length };
      } finally {
        fs.readFileRange = original;
        fs.removeSync(file);
      }
    }, Array.from(new Uint8Array(image)));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.ok(result.raster_bytes_read > 0 && result.raster_bytes_read < result.file_size);
    const [raster, epsg, sun_altitude, parameter] = JSON.parse(result.value);
    assert.deepEqual(raster, [[7, 8]]);
    assert.equal(epsg, 4326);
    assert.ok(sun_altitude > 87 && sun_altitude < 90);
    assert.approx(parameter, 3, 1e-8);
  }, { tags: ['gui', 'web', 'matlab-parity-web-geography'], timeout_ms: 45000 });
  tests.add('Web parity APIs load the data analysis kernels through workspace commands', async function(assert) {
    const result = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(
      '(() => { ' +
      'const fit = fitcknn([[0,0],[2,2]],["low","high"]); ' +
      'const fitPca = pca([[1,2],[2,4],[3,6]], {NumComponents:1}); ' +
      'return JSON.stringify([pdist([[0,0],[3,4]]), fitPca.latent, fit.predict([[1.5,1.5]]), ' +
      'confusionmat([1,2],[2,2])]); ' +
      '})();'
    ));
    assert.equal(result.ok, true, JSON.stringify(result));
    const [distances, variance, labels, counts] = JSON.parse(result.value);
    assert.deepEqual(distances, [5]);
    assert.approx(variance[0], 5);
    assert.deepEqual(labels, ['high']);
    assert.deepEqual(counts, [[0, 1], [0, 1]]);
  }, { tags: ['gui', 'web', 'matlab-parity-web-data-analysis'], timeout_ms: 45000 });

  tests.add('published MATLAB numerical results match browser and numerical worker .jsl execution', async function(assert) {
    const fs = require('node:fs');
    const path = require('node:path');
    const fixture = fs.readFileSync(path.join(__dirname, '../../sandbox/tests/matlab-numerical-reference.jsl'), 'utf8');
    const result = await gui_browser.evaluate(async source => {
      const file = '/workspace/matlab-numerical-reference.jsl';
      try {
        await jslab_web.fs.writeTextFile(file, source);
        const command = 'await run(' + JSON.stringify(file) + ', undefined, true, true)';
        const frame = await jslab_web.sandbox_api.evaluate(command);
        const worker = await jslab_web.worker_debugger.evaluate(command);
        return { frame, worker };
      } finally {
        if(jslab_web.fs.existsFileSync(file)) jslab_web.fs.removeSync(file);
      }
    }, fixture);
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-numerical-reference-browser'], timeout_ms: 45000 });

  tests.add('browser SQLite workspace connections use a dedicated worker', async function(assert) {
    const result = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(
      'await (async () => { ' +
      'const conn = await sqlite(":memory:"); ' +
      'try { ' +
      'await conn.execute("CREATE TABLE readings (id INTEGER PRIMARY KEY, value TEXT)"); ' +
      'const inserted = await conn.execute("INSERT INTO readings VALUES (?, ?)", [1, "hello"]); ' +
      'conn.AutoCommit = "off"; ' +
      'await conn.execute("INSERT INTO readings VALUES (:id, :value)", { id: 2, value: "discarded" }); ' +
      'await conn.rollback(); ' +
      'const T = await conn.sqlread("readings"); ' +
      'let multipleRejected = false; ' +
      'try { await conn.execute("SELECT 1; SELECT 2"); } catch(error) { multipleRejected = true; } ' +
      'const special = table2array(await conn.fetch("SELECT ?, ?, NULL", [9223372036854775807n, new Uint8Array([3,4])])); ' +
      'return JSON.stringify([inserted.changes, table2array(T), conn.isopen(), multipleRejected, ' +
      'String(special[0][0]), Array.from(special[0][1]), special[0][2]]); ' +
      '} finally { await conn.close(); } ' +
      '})();'
    ));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(JSON.parse(result.value), [1, [[1, 'hello']], true, true, '9223372036854775807', [3, 4], null]);
  }, { tags: ['gui', 'web', 'matlab-parity-web-sqlite'], timeout_ms: 45000 });

  tests.add('browser SQLite retires a connection on worker errors and invalid responses', async function(assert) {
    const result = await gui_browser.evaluate(() => jslab_web.sandbox_api.evaluate(`await (async () => {
      const failures = [];
      for(const event of [new ErrorEvent('error', { message: 'fixture worker error' }), new MessageEvent('messageerror')]) {
        const adapter = await jsl.inter.env.openSQLite(':memory:', 'create');
        try {
          const result = new jsl._Promise((resolve, reject) => adapter.pending.set(-1, { resolve, reject }))
            .then(() => 'unexpected success', error => error.message);
          adapter.worker.dispatchEvent(event);
          failures.push(adapter.failure ? await result : 'error event did not retire the worker');
        } finally {
          adapter._fail(new Error('Closing the worker test fixture.'));
          await adapter.close().catch(() => {});
        }
      }
      return JSON.stringify(failures);
    })();`));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(JSON.parse(result.value), ['fixture worker error', 'Invalid SQLite worker response.']);
  }, { tags: ['gui', 'web', 'matlab-parity-web-sqlite'], timeout_ms: 45000 });

  tests.add('browser SQLite opens a desktop database file read-only', async function(assert) {
    const fs = require('node:fs');
    const path = require('node:path');
    const { DatabaseSync } = require('node:sqlite');
    const dir = fs.mkdtempSync(path.join(global.app_path, 'temp', 'matlab-parity-web-sqlite-'));
    const fixture = path.join(dir, 'snapshot.sqlite');
    let bytes;
    try {
      const database = new DatabaseSync(fixture);
      try {
        database.exec("CREATE TABLE t (value TEXT); INSERT INTO t VALUES ('from desktop')");
      } finally {
        database.close();
      }
      bytes = Array.from(fs.readFileSync(fixture));
    } finally {
      if(fs.existsSync(fixture)) fs.unlinkSync(fixture);
      fs.rmdirSync(dir);
    }
    const result = await gui_browser.evaluate(async data => {
      const file = '/workspace/matlab-parity-web.sqlite';
      await jslab_web.fs.writeBytes(file, new Uint8Array(data));
      try {
        return await jslab_web.sandbox_api.evaluate(
          'await (async () => { ' +
          'const conn = await sqlite("/workspace/matlab-parity-web.sqlite", "readonly"); ' +
          'try { ' +
          'let writeRejected = false; ' +
          'try { await conn.execute("DELETE FROM t"); } catch(error) { writeRejected = /readonly/.test(error.message); } ' +
          'return JSON.stringify([conn.IsReadOnly, writeRejected, table2array(await conn.sqlread("t"))]); ' +
          '} finally { await conn.close(); } ' +
          '})();'
        );
      } finally {
        jslab_web.fs.removeSync(file);
      }
    }, bytes);
    assert.deepEqual(JSON.parse(result.value), [true, true, [['from desktop']]]);
  }, { tags: ['gui', 'web', 'matlab-parity-web-sqlite'], timeout_ms: 45000 });
  tests.add('browser SQLite persists commits, rejects concurrent writers, and exports a desktop database file', async function(assert) {
    const fs = require('node:fs');
    const path = require('node:path');
    const { DatabaseSync } = require('node:sqlite');
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-writable.sqlite';
      try {
        const result = await jslab_web.sandbox_api.evaluate(
          'await (async () => { ' +
          'const file = "/workspace/matlab-parity-writable.sqlite"; ' +
          'const db = await sqlite(file, "create"); ' +
          'let locked = false; ' +
          'try { ' +
          'try { await sqlite(file); } catch(error) { locked = /already open/.test(error.message); } ' +
          'await db.execute("CREATE TABLE t (value INTEGER UNIQUE)"); ' +
          'await db.execute("INSERT INTO t VALUES (10)"); ' +
          'db.AutoCommit = "off"; ' +
          'await db.execute("INSERT INTO t VALUES (20)"); ' +
          'await db.commit(); ' +
          'await db.execute("INSERT INTO t VALUES (30)"); ' +
          'await db.rollback(); ' +
          'await db.execute("INSERT INTO t VALUES (40)"); ' +
          '} finally { await db.close(); } ' +
          'const reopened = await sqlite(file, "connect"); ' +
          'try { await reopened.execute("INSERT INTO t VALUES (50)"); } finally { await reopened.close(); } ' +
          'return locked; ' +
          '})();'
        );
        return { result, storage: jslab_web.fs.mode, bytes: Array.from(await jslab_web.fs.readFileSnapshot(file)) };
      } finally {
        jslab_web.fs.removeSync(file);
      }
    });
    assert.equal(result.result.ok, true, JSON.stringify(result.result));
    assert.equal(result.result.value, true);
    assert.equal(result.storage, 'opfs');
    const dir = fs.mkdtempSync(path.join(global.app_path, 'temp', 'matlab-parity-web-sqlite-'));
    const file = path.join(dir, 'snapshot.sqlite');
    try {
      fs.writeFileSync(file, Uint8Array.from(result.bytes));
      const database = new DatabaseSync(file, { readOnly: true });
      try {
        assert.deepEqual(database.prepare('SELECT value FROM t ORDER BY value').all().map(row => row.value), [10, 20, 50]);
      } finally {
        database.close();
      }
    } finally {
      if(fs.existsSync(file)) fs.unlinkSync(file);
      fs.rmdirSync(dir);
    }
  }, { tags: ['gui', 'web', 'matlab-parity-web-sqlite-files'], timeout_ms: 45000 });

  tests.add('browser SQLite detects when another writer replaces its workspace file', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const path = '/workspace/matlab-parity-sqlite-conflict.sqlite';
      try {
        return await jslab_web.sandbox_api.evaluate(
          'await (async () => { ' +
          'const path = "/workspace/matlab-parity-sqlite-conflict.sqlite"; ' +
          'const conn = await sqlite(path, "create"); ' +
          'try { ' +
          'await conn.execute("CREATE TABLE t (n INTEGER)"); ' +
          'const replacement = await sqlite(":memory:"); ' +
          'try { ' +
          'await replacement.execute("CREATE TABLE t (n INTEGER)"); ' +
          'await replacement.execute("INSERT INTO t VALUES (99)"); ' +
          'writeFile(path, await replacement.export()); ' +
          '} finally { await replacement.close(); } ' +
          'let conflict = false; ' +
          'try { await conn.execute("INSERT INTO t VALUES (4)"); } catch(error) { conflict = /changed after/.test(error.message); } ' +
          'if(!conflict || conn.isopen()) throw Error("Conflicting write was not rejected"); ' +
          '} finally { await conn.close().catch(() => {}); } ' +
          'const reopened = await sqlite(path, "readonly"); ' +
          'try { return table2array(await reopened.sqlread("t"))[0][0]; } finally { await reopened.close(); } ' +
          '})();'
        );
      } finally {
        if(jslab_web.fs.existsFileSync(path)) jslab_web.fs.removeSync(path);
      }
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.value, 99);
  }, { tags: ['gui', 'web', 'matlab-parity-web-sqlite-files'], timeout_ms: 45000 });
  tests.add('browser SQLite connects to remote SQL-over-HTTP with bound BLOBs', async function(assert, fixtures) {
    const result = await gui_browser.evaluate(({ url, authToken }) => jslab_web.sandbox_api.evaluate(
      'await (async () => { ' +
      'const db = await sqlite(' + JSON.stringify(url) + ', ' + JSON.stringify({ authToken }) + '); ' +
      'try { ' +
      'await db.execute("CREATE TABLE t (payload BLOB)"); ' +
      'await db.execute("INSERT INTO t VALUES (?)", [new Uint8Array([8, 13, 21])]); ' +
      'const T = await db.sqlread("t"); ' +
      'return JSON.stringify(Array.from(table2array(T)[0][0])); ' +
      '} finally { await db.close(); } })();'
    ), fixtures['remote-sqlite']);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(JSON.parse(result.value), [8, 13, 21]);
  }, { tags: ['gui', 'web', 'matlab-parity-web-remote-sqlite'], gui_overrides: ['remote-sqlite'], timeout_ms: 45000 });

  tests.add('a browser numerical worker can create, export, and reload a SQLite workspace file', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const path = '/workspace/matlab-parity-worker.sqlite';
      try {
        return await jslab_web.worker_debugger.evaluate(
          'await (async () => { ' +
          'const file = "/workspace/matlab-parity-worker.sqlite"; ' +
          'const db = await sqlite(file, "create"); ' +
          'try { ' +
          'await db.execute("CREATE TABLE t (value TEXT)"); ' +
          'await db.execute("INSERT INTO t VALUES (?)", ["from worker"]); ' +
          'const bytes = await db.export(); ' +
          'if(String.fromCharCode(...bytes.slice(0, 15)) !== "SQLite format 3") throw Error("Invalid export"); ' +
          '} finally { await db.close(); } ' +
          'const reader = await sqlite(file, "readonly"); ' +
          'try { if(table2array(await reader.sqlread("t"))[0][0] !== "from worker") throw Error("Missing row"); ' +
          '} finally { await reader.close(); } ' +
          'return true; ' +
          '})();'
        );
      } finally {
        if(jslab_web.fs.existsFileSync(path)) jslab_web.fs.removeSync(path);
      }
    });
    assert.equal(result.success, true, result.error);
    assert.equal(result.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-sqlite-worker'], timeout_ms: 45000 });
  tests.add('browser workspace and numerical worker load quaternion WASM through public commands', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const code = '(() => { ' +
        'const q = quaternion([0, 0, 90], "rotvecd"); ' +
        'const e = quat2eul(q); ' +
        'const r = quat2rotm(rotm2quat(quat2rotm(q))); ' +
        'return Math.abs(q.rotatepoint([1,0,0])[1]-1) < 1e-12 && ' +
        'Math.abs(e[0]-Math.PI/2) < 1e-12 && Math.abs(r[1][0]-1) < 1e-12; ' +
        '})();';
      const frame = await jslab_web.sandbox_api.evaluate(code);
      const worker = await jslab_web.worker_debugger.evaluate(code);
      return { frame, worker };
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-quaternion'], timeout_ms: 45000 });
  tests.add('browser workspace and numerical worker fit linear and k-means models through public commands', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const code = '(() => { ' +
        'const model = fitlm([0,1,2,3,4], [1,2,1,4,4]); ' +
        'const pred = model.predict([2], {Prediction:"curve"}); ' +
        'const cluster = kmeans([[0,0],[0,2],[10,1],[10,3]], 2, {Start:[[0,0],[10,1]]}); ' +
        'const optimal = ckmeans([10,1,9,2], 2); ' +
        'const polynomial = polyfit([-1,0,1], [3,2,3], 2); ' +
        'const pls = plsregress([[1,2],[1,-2],[-1,2],[-1,-2]], [6,4,2,0], 1); ' +
        'return Math.abs(pred.y[0]-2.4)<1e-10 && Math.abs(pred.intervals[0][1]-3.774973953)<1e-9 && ' +
        'cluster.idx.join(",")==="1,1,2,2" && Math.abs(cluster.sumd[0]-2)<1e-10 && ' +
        'optimal[0].join(",")==="1,2" && Math.abs(pls.PCTVAR[1][0]-0.64)<1e-10 && ' +
        'polynomial.every((value,i)=>Math.abs(value-[1,0,2][i])<1e-12); ' +
        '})();';
      const frame = await jslab_web.sandbox_api.evaluate(code);
      const worker = await jslab_web.worker_debugger.evaluate(code);
      return { frame, worker };
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-linear-model-and-kmeans'], timeout_ms: 45000 });
  tests.add('browser and numerical worker share the MAT-file codec through workspace file commands', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const frame_path = '/workspace/matlab-parity-frame.mat';
      const worker_path = '/workspace/matlab-parity-worker.mat';
      const code = path => 'await (async () => { ' +
        'const file = matfile(' + JSON.stringify(path) + ', {Writable:true}); ' +
        'await file.write("M", [[1,2,3],[4,5,6]]); ' +
        'await file.write("tag", "browser"); ' +
        'const scope = {}; ' +
        'return await load(scope, ' + JSON.stringify(path) + ', "M") && scope.M[1][2] === 6 && ' +
        '(await file.size("M", 2)) === 3 && (await file.who()).join(",") === "M,tag" && !("tag" in scope); ' +
        '})();';
      try {
        const frame = await jslab_web.sandbox_api.evaluate(code(frame_path));
        const worker = await jslab_web.worker_debugger.evaluate(code(worker_path));
        const fresh = await Promise.all([frame_path, worker_path].map(path => jslab_web.fs.readFileSnapshot(path)));
        return { frame, worker, persisted: fresh.every(bytes => bytes?.byteLength > 128) };
      } finally {
        for(const path of [frame_path, worker_path]) {
          if(jslab_web.fs.existsFileSync(path)) jslab_web.fs.removeSync(path);
        }
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.equal(result.persisted, true);
  }, { tags: ['gui', 'web', 'matlab-parity-web-mat-file'], timeout_ms: 45000 });
  tests.add('browser and numerical worker share HDF5 workspace files', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-browser.h5';
      try {
        const frame = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const file = ${JSON.stringify(file)};
          await h5create(file, '/sample/values', [2, 3], { Datatype: 'single' });
          await h5write(file, '/sample/values', [[1, 2, 3], [4, 5, 6]]);
          await h5create(file, '/sample/labels', [2], { Datatype: 'string' });
          await h5write(file, '/sample/labels', ['α', 'β']);
          return await h5writeatt(file, '/sample', 'units', 'm');
        })();`);
        const worker = await jslab_web.worker_debugger.evaluate(`await (async () => {
          const file = ${JSON.stringify(file)};
          const selection = await h5read(file, '/sample/values', [2, 1], [1, 2], [1, 2]);
          const labels = await h5read(file, '/sample/labels');
          return selection[0].join(',') === '4,6' && labels.join(',') === 'α,β' &&
            await h5readatt(file, '/sample', 'units') === 'm';
        })();`);
        return { frame, worker };
      } finally {
        if(jslab_web.fs.existsFileSync(file)) jslab_web.fs.removeSync(file);
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-hdf5'], timeout_ms: 45000 });
  tests.add('browser and numerical worker exchange MAT v7.3 data through the workspace', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-browser-v73.mat';
      const source = JSON.stringify(file);
      const fs = jslab_web.fs;
      const open = fs.openFileBlob;
      const snapshot = fs.readFileSnapshot;
      const patch = fs.patchFileRanges;
      let opened_files = 0, patched_bytes = 0, compared_bytes = 0, stale_update = false;
      try {
        const frame = await jslab_web.sandbox_api.evaluate(`
          var web73_values = [[1, 2, 3], [4, 5, 6]];
          var web73_record = { label: 'frame', values: [true, false] };
          var web73_large = new Float64Array(100000).fill(91);
          await save(${source}, 'web73_values', 'web73_record', 'web73_large', '-v7.3', { Format: 'mat', Compression: false });
        `);
        const size = fs.statSync(file)?.size;
        fs.openFileBlob = async function(path) {
          const blob = await open.call(this, path);
          if(path === file && blob instanceof File) opened_files++;
          return blob;
        };
        fs.readFileSnapshot = function(path) {
          if(path === file) throw Error('MAT v7.3 requested a full workspace snapshot');
          return snapshot.call(this, path);
        };
        fs.patchFileRanges = async function(path, change) {
          if(path === file) {
            patched_bytes += change.patches.reduce((total, item) => total + item.data.length, 0);
            compared_bytes += change.reads.reduce((total, item) => total + item.data.length, 0);
            if(stale_update) change = { ...change, modified: change.modified - 1 };
          }
          return patch.call(this, path, change);
        };
        const worker = await jslab_web.worker_debugger.evaluate(`await (async () => {
          const handle = matfile(${source}, { Writable: true });
          const selection = await handle.read('web73_values', { Start: [2, 1], Count: [1, 2], Stride: [1, 2] });
          await handle.write('web73_values', [[20], [50]], { Start: [1, 2], Count: [2, 1] });
          const [record, shape] = await Promise.all([handle.read('web73_record'), handle.size('web73_values')]);
          return selection[0].join(',') === '4,6' && record.label === 'frame' && record.values[0][1] === false &&
            shape.join(',') === '2,3';
        })();`);
        stale_update = true;
        const rejected = await jslab_web.worker_debugger.evaluate(`await (async () => {
          try {
            await matfile(${source}, { Writable: true }).write('web73_values', 99, { Start: [1, 2], Count: [1, 1] });
            return false;
          } catch(error) { return /changed after it was opened/.test(error.message); }
        })();`);
        const reopened = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const scope = {};
          await load(scope, ${source}, 'web73_values');
          const tail = await matfile(${source}).read('web73_large', { Start: [1, 100000], Count: [1, 1] });
          return scope.web73_values[0][1] === 20 && scope.web73_values[1][1] === 50 && tail === 91;
        })();`);
        return { frame, worker, rejected, reopened, size, opened_files, patched_bytes, compared_bytes };
      } finally {
        fs.openFileBlob = open;
        fs.readFileSnapshot = snapshot;
        fs.patchFileRanges = patch;
        if(fs.existsFileSync(file)) fs.removeSync(file);
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.equal(result.rejected.success, true, result.rejected.error);
    assert.equal(result.rejected.preview, 'true');
    assert.equal(result.reopened.ok, true, JSON.stringify(result.reopened));
    assert.equal(result.reopened.value, true);
    assert.ok(result.size >= 800000 && result.opened_files >= 5, JSON.stringify(result));
    assert.ok(result.patched_bytes > 0 && result.patched_bytes < result.size, JSON.stringify(result));
    assert.ok(result.compared_bytes > 0 && result.compared_bytes < result.size, JSON.stringify(result));
  }, { tags: ['gui', 'web', 'matlab-parity-web-mat73'], timeout_ms: 45000 });
  tests.add('browser frame and numerical worker exchange MAT v7.3 sparse matrices', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-browser-sparse.mat';
      const source = JSON.stringify(file);
      try {
        const frame = await jslab_web.sandbox_api.evaluate(`await matfile(${source}, { Writable: true, Version: '7.3' })
          .write('frame', sparse([[0, 3], [4, 0]]));`);
        const worker = await jslab_web.worker_debugger.evaluate(`await (async () => {
          const handle = matfile(${source}, { Writable: true });
          const input = await handle.read('frame');
          await handle.write('worker', sparse([[0, complex(1, 2)], [0, 0], [9, 0]]));
          return isSparseMatrix(input) && input.get([1, 0]) === 4;
        })();`);
        const reopened = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const handle = matfile(${source});
          const [info] = await handle.whos('worker');
          const input = await handle.read('worker');
          return info.sparse && info.complex && input.size().join() === '3,2' && input.get([0, 1]).im === 2;
        })();`);
        return { frame, worker, reopened };
      } finally {
        if(jslab_web.fs.existsFileSync(file)) jslab_web.fs.removeSync(file);
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.equal(result.reopened.ok, true, JSON.stringify(result.reopened));
    assert.equal(result.reopened.value, true);
  }, { tags: ['gui', 'web', 'matlab-parity-web-mat73-sparse'], timeout_ms: 45000 });
  tests.add('browser frame and numerical worker replace MAT v7.3 links in a file with a subsystem', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-browser-links.mat';
      const path = JSON.stringify(file);
      try {
        const frame = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const file = ${path};
          const handle = matfile(file, { Writable: true, Version: '7.3' });
          await handle.write('samples', [[4, 5, 6]]);
          await h5create(file, '/#subsystem#/marker', [1, 1], { Datatype: 'uint32' });
          await h5write(file, '/#subsystem#/marker', new Uint32Array([123]));
          await handle.write('samples', new Int16Array([7, 8]));
          return (await handle.whos('samples'))[0].class === 'int16';
        })();`);
        const worker = await jslab_web.worker_debugger.evaluate(`await (async () => {
          const handle = matfile(${path}, { Writable: true });
          if((await handle.read('samples'))[0].join() !== '7,8') return false;
          await handle.write('samples', 'worker');
          return true;
        })();`);
        const reopened = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const file = ${path};
          const marker = await h5read(file, '/#subsystem#/marker');
          return marker[0][0] === 123 && await matfile(file).read('samples') === 'worker';
        })();`);
        return { frame, worker, reopened };
      } finally {
        if(jslab_web.fs.existsFileSync(file)) jslab_web.fs.removeSync(file);
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.equal(result.reopened.ok, true, JSON.stringify(result.reopened));
    assert.equal(result.reopened.value, true);
  }, { tags: ['gui', 'web', 'matlab-parity-web-mat73-links'], timeout_ms: 45000,
    skip: !require('node:fs').existsSync(require('node:path').join(__dirname, '../../../build/wasm/netcdf/netcdf4-wasm.mjs')) });

  tests.add('browser and numerical worker read NetCDF workspace files', async function(assert) {
    const { netCDFClassicFixture, netCDF5RecordFixture, netCDFUserTypesFixture } = require('../../sandbox/tests/file-system.test');
    const result = await gui_browser.evaluate(async files => {
      const file = '/workspace/matlab-parity-browser.nc';
      const cdf5 = '/workspace/matlab-parity-browser-cdf5.nc';
      const types = '/workspace/matlab-parity-browser-nc-types.nc';
      try {
        await jslab_web.fs.writeBytes(file, Uint8Array.from(files.classic));
        await jslab_web.fs.writeBytes(cdf5, Uint8Array.from(files.cdf5));
        await jslab_web.fs.writeBytes(types, Uint8Array.from(files.types));
        const code = `await (async () => {
          const file = ${JSON.stringify(file)};
          const cdf5 = ${JSON.stringify(cdf5)};
          const types = ${JSON.stringify(types)};
          const data = await ncread(file, '/temperature', [2, 1], [1, Infinity], [1, 2]);
          const info = await ncinfo(file, '/temperature');
          return data[0].join() === '12,13' && info.Size.join() === '2,3' &&
            await ncreadatt(file, '/', 'source') === 'classic' && (await ncinfo(cdf5)).Format === 'cdf5' &&
            (await ncread(cdf5, 'ticks', [2], [2], [2])).join() === '2,4' &&
            (await ncread(types, 'payload', [3], [1]))[0].join() === '7,8,9' &&
            (await ncreadatt(types, '/', 'ragged'))[0].join() === '4,6';
        })();`;
        const frame = await jslab_web.sandbox_api.evaluate(code);
        const worker = await jslab_web.worker_debugger.evaluate(code);
        return { frame, worker };
      } finally {
        for(const path of [file, cdf5, types]) if(jslab_web.fs.existsFileSync(path)) jslab_web.fs.removeSync(path);
      }
    }, { classic: Array.from(netCDFClassicFixture), cdf5: Array.from(netCDF5RecordFixture), types: Array.from(netCDFUserTypesFixture) });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-netcdf-read'], timeout_ms: 45000 });
  tests.add('browser and numerical worker update the same NetCDF workspace file', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-netcdf-update.nc';
      const cdf5 = '/workspace/matlab-parity-netcdf-cdf5-write.nc';
      const argument = JSON.stringify(file);
      try {
        const created = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const file = ${argument};
          await nccreate(file, 'samples', { Format: 'netcdf4', Datatype: 'int32', Dimensions: ['n', Infinity] });
          await ncwriteatt(file, '/', 'source', 'frame');
          return await ncwrite(file, 'samples', [1, 2, 3]);
        })();`);
        const worker = await jslab_web.worker_debugger.evaluate(`await (async () => {
          const file = ${argument};
          await ncwrite(file, 'samples', [20, 40], [2], [2]);
          await nccreate(file, '/mission/nested/code', { Datatype: 'int32' });
          await ncwriteatt(file, '/mission/nested/code', 'raw_id', 18446744073709551615n);
          await ncwriteatt(file, '/mission/nested', 'labels', ['alpha','beta']);
          await nccreate(${JSON.stringify(cdf5)}, 'sequence', { Format: 'cdf5', Datatype: 'uint64', Dimensions: ['event', Infinity] });
          await ncwrite(${JSON.stringify(cdf5)}, 'sequence', 18446744073709551615n, [2]);
          return (await ncread(file, 'samples')).join() === '1,20,3,40';
        })();`);
        const read = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const file = ${argument};
          return (await ncread(file, 'samples')).join() === '1,20,3,40' && await ncreadatt(file, '/', 'source') === 'frame' &&
            (await ncreadatt(file, '/mission/nested', 'labels')).join() === 'alpha,beta' &&
            await ncreadatt(file, '/mission/nested/code', 'raw_id') === 18446744073709551615n &&
            (await ncread(${JSON.stringify(cdf5)}, 'sequence')).join() === '18446744073709551614,18446744073709551615';
        })();`);
        return { created, worker, read };
      } finally {
        for(const path of [file, cdf5]) if(jslab_web.fs.existsFileSync(path)) jslab_web.fs.removeSync(path);
      }
    });
    assert.equal(result.created.ok, true, JSON.stringify(result.created));
    assert.equal(result.created.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.equal(result.read.ok, true, JSON.stringify(result.read));
    assert.equal(result.read.value, true);
  }, { tags: ['gui', 'web', 'matlab-parity-web-netcdf-write'], timeout_ms: 45000 });

  tests.add('browser and numerical worker exchange compressed NetCDF variables', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-compressed.nc';
      const source = JSON.stringify(file);
      try {
        const frame = await jslab_web.sandbox_api.evaluate(`await nccreate(${source}, 'nested/sample',
          { Datatype: 'int16', Dimensions: ['station', 2, 'time', Infinity], ChunkSize: [2, 2], DeflateLevel: 5, Shuffle: true });`);
        const worker = await jslab_web.worker_debugger.evaluate(`await (async () => {
          await ncwrite(${source}, 'nested/sample', [[1, 2], [3, 4]]);
          const info = await ncinfo(${source}, 'nested/sample');
          return info.DeflateLevel === 5 && info.Shuffle && info.ChunkSize.join() === '2,2';
        })();`);
        const reopened = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const data = await ncread(${source}, 'nested/sample');
          return data[0].join() === '1,2' && data[1].join() === '3,4';
        })();`);
        return { frame, worker, reopened };
      } finally {
        if(jslab_web.fs.existsFileSync(file)) jslab_web.fs.removeSync(file);
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.equal(result.reopened.ok, true, JSON.stringify(result.reopened));
    assert.equal(result.reopened.value, true);
  }, { tags: ['gui', 'web', 'matlab-parity-web-netcdf-filters'], timeout_ms: 45000,
    skip: !require('node:fs').existsSync(require('node:path').join(__dirname, '../../../build/wasm/netcdf/netcdf4-wasm.mjs')),
    skip_reason: 'Requires the NetCDF WASM build with variable filter exports' });
  tests.add('browser frame and numerical worker exchange Parquet tables', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-browser.parquet';
      const fs = jslab_web.fs;
      const argument = JSON.stringify(file);
      const open = fs.openFileBlob;
      const snapshot = fs.readFileSnapshot;
      let file_reads = 0;
      try {
        const frame = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const values = table({ code: [9223372036854775815n, null, 2n], label: ['one', '∆', 'three'],
            time: [-100001n, null, 1709528767123456n], items: [['-123456789012345.25', null], [], null] });
          return await parquetwrite(${argument}, values, { RowGroupHeights: 2, VariableTypes: {
            time: { Type: 'timestamp', Unit: 'microsecond' },
            items: { Type: 'list', Element: { Type: 'decimal', Precision: 24, Scale: 2 } }
          } });
        })();`);
        fs.openFileBlob = async function(path) {
          const blob = await open.call(this, path);
          if(path === file && blob instanceof File) file_reads++;
          return blob;
        };
        fs.readFileSnapshot = function(path) {
          if(path === file) throw Error('Parquet requested a full workspace snapshot');
          return snapshot.call(this, path);
        };
        const worker = await jslab_web.worker_debugger.evaluate(`await (async () => {
          const file = ${argument};
          const stream = parquetDatastore(file, { SelectedVariableNames: 'code', ReadSize: 1 });
          const row = await stream.read();
          const rest = await stream.readall();
          const info = await parquetinfo(file);
          await stream.reset();
          const selected = await parquetread(file, { SelectedVariableNames: ['time', 'items'] });
          const time = selected.getVariable('time');
          const items = selected.getVariable('items');
          return row.getVariable('code')[0] === 9223372036854775815n && rest.height() === 3 &&
            rest.getVariable('code')[1] === null && info.NumRowGroups === 2 && time[0].Ticks === -100001n &&
            time[2].Ticks === 1709528767123456n && time[2].Unit === 'microsecond' && time[2].TimeZone === null &&
            items[0][0] === '-123456789012345.25' && items[0][1] === null && items[1].length === 0 && items[2] === null;
        })();`);
        const child_source = '/workspace/matlab-parity-parquet-child.jsl';
        const child = await jslab_web.worker_debugger.evaluate(`await (async () => {
          const worker = new Worker(${JSON.stringify(child_source)});
          try {
            return await new Promise((resolve, reject) => {
              worker.onerror = event => reject(event.error || Error(event.message));
              worker.onmessage = event => resolve(event.data);
              worker.postMessage(null);
            });
          } finally { worker.terminate(); }
        })();`, { files: { [child_source]: `
          const T = await parquetread(${argument}, { SelectedVariableNames: 'time', RowGroups: 2 });
          self.onmessage = () => postMessage(T.getVariable('time')[0].Ticks === 1709528767123456n);
        ` } });
        return { frame, worker, child, file_reads, mode: fs.mode };
      } finally {
        fs.openFileBlob = open;
        fs.readFileSnapshot = snapshot;
        if(fs.existsFileSync(file)) fs.removeSync(file);
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.equal(result.child.success, true, result.child.error);
    assert.equal(result.child.preview, 'true');
    assert.equal(result.mode, 'opfs');
    assert.ok(result.file_reads >= 4);
  }, { tags: ['gui', 'web', 'matlab-parity-web-parquet'], timeout_ms: 45000 });
  tests.add('browser TDMS worker repairs an interrupted file written by the workspace frame', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-browser.tdms';
      const argument = JSON.stringify(file);
      try {
        const frame = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const T = table({ value: [1, -2], label: ['測定', '∆'], index: [1n, 9223372036854775815n] });
          return await tdmswrite(${argument}, T, { ChannelGroupNames: 'DAQ', ChannelTypes: { value: 'int16' } });
        })();`);
        if(!frame.ok) return { frame };
        const source = await jslab_web.fs.readFileSnapshot(file);
        const interrupted = new Uint8Array(source.length + 3);
        interrupted.set(source);
        const lead = new DataView(interrupted.buffer);
        lead.setBigUint64(12, 0xffffffffffffffffn, true);
        lead.setInt16(source.length, 7, true);
        await jslab_web.fs.replaceFileSnapshot(file, interrupted, source);
        const worker = await jslab_web.worker_debugger.evaluate(`await (async () => {
          const file = ${argument};
          if(!(await tdmsinfo(file)).IsIncomplete) return false;
          await tdmswrite(file, table({ value: [3] }), { ChannelGroupNames: 'DAQ' });
          const [T] = await tdmsread(file, { ChannelGroupName: 'DAQ' });
          return T.getVariable('value').join() === '1,-2,7,3' && T.getVariable('label')[0] === '測定' &&
            T.getVariable('index')[1] === 9223372036854775815n;
        })();`);
        const read = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const info = await tdmsinfo(${argument});
          return !info.IsIncomplete && info.ChannelList.getVariable('NumSamples').join() === '4,2,2';
        })();`);
        return { frame, worker, read };
      } finally {
        if(jslab_web.fs.existsFileSync(file)) jslab_web.fs.removeSync(file);
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.equal(result.read.ok, true, JSON.stringify(result.read));
    assert.equal(result.read.value, true);
  }, { tags: ['gui', 'web', 'matlab-parity-web-tdms'], timeout_ms: 45000 });
  tests.add('browser TDMS worker writes a digital line with NI identity metadata', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-digital-line.tdms';
      const path = JSON.stringify(file);
      try {
        const worker = await jslab_web.worker_debugger.evaluate(`await tdmswrite(${path}, table({ line: [false, true] }), {
          ChannelGroupNames: 'Acquisition', DAQmxChannels: { line: { Digital: true, Scalers: [{ ID: 3 }] } }
        });`);
        const frame = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const metadata = await tdmsreadprop(${path}, { ChannelGroupName: 'Acquisition', ChannelName: 'line' });
          const [data] = await tdmsread(${path}, { Raw: true });
          return metadata.getVariable('NI_Scale[4]_Linear_Input_Source')[0] === 3 &&
            data.getVariable('line').map(value => value[3]).join() === '0,1';
        })();`);
        return { worker, frame };
      } finally {
        if(jslab_web.fs.existsFileSync(file)) jslab_web.fs.removeSync(file);
      }
    });
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
  }, { tags: ['gui', 'web', 'matlab-parity-web-tdms-digital-line'], timeout_ms: 45000 });
  tests.add('browser frame and numerical worker exchange FITS images', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-browser.fits';
      const argument = JSON.stringify(file);
      try {
        const frame = await jslab_web.sandbox_api.evaluate(`await fitswrite([[1,2,3],[4,5,6]], ${argument}, { Datatype: 'int16' });`);
        const worker = await jslab_web.worker_debugger.evaluate(`await (async () => {
          const file = ${argument};
          const pixels = await fitsread(file, { PixelRegion: [[2,2],[1,2,3]] });
          await fitswrite([[1n, 18446744073709551615n]], file, { Datatype: 'uint64', WriteMode: 'append', ExtensionName: 'EXACT' });
          await fitswrite([[1,2,3],[4,5,6]], file, { Datatype: 'int16', Compression: 'GZIP_2', TileSize: [2,2],
            WriteMode: 'append', ExtensionName: 'TILED' });
          return pixels[0].join() === '4,6';
        })();`);
        const read = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const hdus = await fitsinfo(${argument});
          const exact = await fitsread(${argument}, 'EXACT');
          const tiled = await fitsread(${argument}, 'TILED', { PixelRegion: [[2,2],[1,2,3]] });
          return hdus.Contents.join() === 'Primary,Image,Image' && exact[0][1] === 18446744073709551615n &&
            hdus.Image[1].Compression === 'GZIP_2' && hdus.Image[1].TileSize.join() === '2,2' && tiled[0].join() === '4,6';
        })();`);
        return { frame, worker, read };
      } finally {
        if(jslab_web.fs.existsFileSync(file)) jslab_web.fs.removeSync(file);
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.equal(result.read.ok, true, JSON.stringify(result.read));
    assert.equal(result.read.value, true);
  }, { tags: ['gui', 'web', 'matlab-parity-web-fits'], timeout_ms: 45000 });
  tests.add('browser file views read only the requested bytes from the workspace', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const file = '/workspace/matlab-parity-map.bin';
      const data = new Uint8Array(256);
      new DataView(data.buffer).setUint32(13, 0xfedcba98, true);
      await jslab_web.fs.writeBytes(file, data);
      const read_range = jslab_web.fs.readFileRange;
      const ranges = [];
      jslab_web.fs.readFileRange = function(path, offset, count) {
        if(path === file) ranges.push([offset, count]);
        return read_range.call(this, path, offset, count);
      };
      try {
        const argument = JSON.stringify(file);
        const code = `await (async () => {
          const file = ${argument};
          const map = await memmapfile(file, { Offset: 5, Format: 'uint32', Repeat: 4, MachineFormat: 'ieee-le' });
          try {
            const [value] = await map.read(2, 1);
            let readonly = false;
            try { await memmapfile(file, { Writable: true }); } catch(error) { readonly = /read-only/.test(error.message); }
            return value === 0xfedcba98 && readonly && !map.IsNative && map.length === 4;
          } finally {
            map.close();
          }
        })();`;
        const frame = await jslab_web.sandbox_api.evaluate(code);
        const worker = await jslab_web.worker_debugger.evaluate(code);
        return { frame, worker, ranges };
      } finally {
        jslab_web.fs.readFileRange = read_range;
        jslab_web.fs.removeSync(file);
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.deepEqual(result.ranges, [[5, 0], [13, 4], [5, 0], [13, 4]]);
  }, { tags: ['gui', 'web', 'matlab-parity-web-memory-map'], timeout_ms: 45000 });
  tests.add('browser frame and numerical worker load Cesium orientation data for astronomy', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const code = `await (async () => {
        const date = '2024-03-20T08:00Z';
        const sun = await sunPosition(date, 51.4779, 0, { Refraction:false });
        const solar = await sunTimes(date, 51.4779, 0);
        const lunar = await moonTimes(date, 51.4779, 0);
        return Math.abs(sun.azimuth - 112.676) < 0.08 && Math.abs(sun.altitude - 17.157) < 0.08 &&
          Math.abs(solar.solarNoon?.getTime() - Date.parse('2024-03-20T12:07:18Z')) < 60000 &&
          Math.abs(lunar.rise?.getTime() - Date.parse('2024-03-20T12:49:22Z')) < 90000;
      })();`;
      const frame = await jslab_web.sandbox_api.evaluate(code);
      const worker = await jslab_web.worker_debugger.evaluate(code);
      return { frame, worker };
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-astronomy'], timeout_ms: 45000 });

  tests.add('corrcoef returns complex coefficients and real inference in the browser frame and numerical worker', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const code = `(() => {
        const [r, p, lower, upper] = corrcoef([[1,2], [2,1], [3,NaN], [4,2], [5,7], [6,3]],
          'Rows', 'pairwise', 'Alpha', 0.01, 'ReturnStats', true);
        const z = [{ re: 0, im: 1 }, { re: 0, im: 2 }, { re: 0, im: 3 }];
        const R = corrcoef([1, 2, 3], z);
        const C = cov([1, 2, 3], z, 1);
        return R[0][1].isComplex && Math.abs(R[0][1].im - 1) < 1e-12 &&
          Math.abs(C[1][0].im + 2 / 3) < 1e-12 &&
          Math.abs(r[0][1] - 0.5654798332924571) < 1e-12 &&
          Math.abs(p[1][0] - 0.320471247212772) < 1e-12 &&
          Math.abs(lower[0][1] + 0.8276198303817991) < 1e-12 &&
          Math.abs(upper[1][0] - 0.9855718064418886) < 1e-12;
      })();`;
      const frame = await jslab_web.sandbox_api.evaluate(code);
      const worker = await jslab_web.worker_debugger.evaluate(code);
      return { frame, worker };
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-correlation'], timeout_ms: 45000 });

  tests.add('complex rat and rats run in the browser frame and numerical worker', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const code = `(() => {
        const [n, d] = rat({ re: 0.5, im: Math.PI });
        const text = rats({ re: 0.5, im: -1 / 3 }, 7);
        return n.isComplex && n.re === 113 && n.im === 710 && d === 226 &&
          text.length === 17 && text.replace(/\\s/g, '') === '1/2-1/3i';
      })();`;
      const frame = await jslab_web.sandbox_api.evaluate(code);
      const worker = await jslab_web.worker_debugger.evaluate(code);
      return { frame, worker };
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-rational'], timeout_ms: 45000 });

  tests.add('vector-dimension statistics run in the browser frame and numerical worker', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const code = `(() => {
        const pages = [[[1, 2], [3, 6]], [[5, 10], [7, 14]]];
        const [r, q] = iqr(pages, [1, 2], { ReturnQuartiles: true });
        const [, means] = zscore(pages, 0, [3, 1], { ReturnStats: true });
        return r[0][0][1] === 8 && q[0][0][1] === 4 && q[1][0][1] === 12 &&
          means[0][1][0] === 7.5 && Math.abs(kurtosis(pages, 0, [1, 2])[0][0][1] - 1.8) < 1e-12;
      })();`;
      const frame = await jslab_web.sandbox_api.evaluate(code);
      const worker = await jslab_web.worker_debugger.evaluate(code);
      return { frame, worker };
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-statistic-dimensions'], timeout_ms: 45000 });

  tests.add('N-D reshape and page products compose in the browser frame and numerical worker', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const code = `(() => {
        const A = reshape([1,2,3,4,5,6,7,8], 2, 2, []);
        const [x, y] = ndgrid([[1], [3]], { Dimensions: 2 });
        const C = pagemtimes(pagetranspose(A), [[1], [1]]);
        return reshape(A, 1, 8).join(',') === '1,2,3,4,5,6,7,8' &&
          pagemtimes(x, y)[1][1] === 18 && C[1][0][1] === 15;
      })();`;
      const frame = await jslab_web.sandbox_api.evaluate(code);
      const worker = await jslab_web.worker_debugger.evaluate(code);
      return { frame, worker };
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-array-shapes'], timeout_ms: 45000 });

  tests.add('analytic least squares runs in the browser frame and numerical worker', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const code = `(() => {
        const model = ([a, b], x) => [x.map(t => a * t + b), x.map(t => [t, 1])];
        const fit = lsqcurvefit({
          objective: model, x0: [1, 0], xdata: [0, 1, 2], ydata: [-2, 0, 2],
          options: { SpecifyObjectiveGradient: true, OptimalityTolerance: 1e-12 }
        });
        return Math.abs(fit.x[0] - 2) < 1e-9 && Math.abs(fit.x[1] + 2) < 1e-9 &&
          fit.jacobian[2][0] === 2 && fit.jacobian[2][1] === 1;
      })();`;
      const frame = await jslab_web.sandbox_api.evaluate(code);
      const worker = await jslab_web.worker_debugger.evaluate(code);
      return { frame, worker };
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-analytic-least-squares'], timeout_ms: 45000 });

  tests.add('structured I/O exchanges selected JSON and XML values across browser workspaces', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const xml = '/workspace/matlab-parity-struct-options.xml';
      const json = '/workspace/matlab-parity-struct-options.json';
      try {
        const write = await jslab_web.sandbox_api.evaluate(`writestruct({
          entry: [{ idAttribute: 1, Text: 'A & B' }, { idAttribute: 2, Text: 6 }]
        }, ${JSON.stringify(xml)});`);
        const worker = await jslab_web.worker_debugger.evaluate(`(() => {
          const selected = readstruct(${JSON.stringify(xml)}, { StructSelector: '//entry[2]' });
          return writestruct({ values: [selected.Text, NaN] }, ${JSON.stringify(json)}, { PreserveInfAndNaN: true });
        })();`);
        const read = await jslab_web.sandbox_api.evaluate(`(() => {
          const values = readstruct(${JSON.stringify(json)}, { StructSelector: '/values' });
          return values[0] === 6 && Number.isNaN(values[1]);
        })();`);
        return { write, worker, read };
      } finally {
        for(const path of [xml, json]) {
          if(jslab_web.fs.existsFileSync(path)) jslab_web.fs.removeSync(path);
        }
      }
    });
    assert.equal(result.write.ok, true, JSON.stringify(result.write));
    assert.equal(result.write.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
    assert.equal(result.read.ok, true, JSON.stringify(result.read));
    assert.equal(result.read.value, true);
  }, { tags: ['gui', 'web', 'matlab-parity-web-struct-options'], timeout_ms: 45000 });

  tests.add('reference distance metrics and one-based nearest rows are available in browser workers', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const code = `(() => {
        const X = [[0,0], [2,0], [0,3], [2,4]];
        const [distances, indices] = pdist2(X, [[1,2]], 'mahalanobis', { Smallest: 2, ReturnIndices: true });
        const model = fitcknn(X, ['a','b','c','d'], { Distance: 'seuclidean' });
        return Math.abs(distances[0][0] - 1.0606601717798212) < 1e-12 && indices[0][0] === 3 &&
          model.predict([[1.9,0.1]])[0] === 'b';
      })();`;
      const frame = await jslab_web.sandbox_api.evaluate(code);
      const worker = await jslab_web.worker_debugger.evaluate(code);
      return { frame, worker };
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-distances'], timeout_ms: 45000 });

  tests.add('pairwise PCA and confusion labels work in browser numerical workers', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const code = `(() => {
        const X = [[0,0], [2,0], [0,3], [2,4], [1,NaN], [NaN,1.75]];
        const p = pca(X, { Rows: 'pairwise' });
        const [counts, labels] = confusionmat(['b','a'], ['a','a'], 'Order', ['b','a','c'], 'ReturnOrder', true);
        const expected = (4.1875 + Math.hypot(2.1875, 2/3)) / 2;
        return counts[0][1] === 1 && labels[2] === 'c' && Math.abs(p.latent[0] - expected) < 1e-12 &&
          Number.isNaN(p.score[4][0]);
      })();`;
      const frame = await jslab_web.sandbox_api.evaluate(code);
      const worker = await jslab_web.worker_debugger.evaluate(code);
      return { frame, worker };
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-pca-weighting'], timeout_ms: 45000 });

  tests.add('browser binary files and text datastores use bounded workspace ranges', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const paths = ['/workspace/matlab-parity-binary-frame.bin', '/workspace/matlab-parity-binary-worker.bin',
        '/workspace/matlab-parity-binary-frame.csv', '/workspace/matlab-parity-binary-worker.csv'];
      const code = (binary, csv) => `await (async () => {
        const file = fopen(${JSON.stringify(binary)}, 'w+', 'ieee-be');
        try {
          fwrite(file, new Uint16Array(12000).fill(0x1234), 'uint16');
          if(ftell(file) !== 24000 || fseek(file, -2, 'eof') !== 0) return false;
          fwrite(file, 0x5678, 'uint16');
          frewind(file);
          const [values, count] = fread(file, Infinity, 'uint16');
          if(count !== 12000 || values[0] !== 0x1234 || values.at(-1) !== 0x5678 || !feof(file)) return false;
        } finally {
          fclose(file);
        }
        const append = fopen(${JSON.stringify(binary)}, 'a');
        try { fwrite(append, 9); } finally { fclose(append); }
        if(readFile(${JSON.stringify(binary)}).at(-1) !== 9) return false;
        const input = fopen(${JSON.stringify(binary)}, 'r');
        try {
          if(fseek(input, -1, 'eof') !== 0 || fread(input, 1)[0][0] !== 9) return false;
        } finally { fclose(input); }
        const ds = datastore(${JSON.stringify(csv.replace(/\.csv$/, '.c?v'))}, { ReadSize: 1 });
        const result = await ds.readall();
        return result.getVariable('label')[0] === 'a'.repeat(8177) + '😀' && result.getVariable('value')[1] === 2;
      })();`;
      const fs = jslab_web.fs;
      try {
        await fs.writeTextFile(paths[2], 'label,value\n"' + 'a'.repeat(8177) + '😀",1\nend,2\n');
        await fs.writeTextFile(paths[3], 'label,value\n"' + 'a'.repeat(8177) + '😀",1\nend,2\n');
        const frame = await jslab_web.sandbox_api.evaluate(code(paths[0], paths[2]));
        const worker = await jslab_web.worker_debugger.evaluate(code(paths[1], paths[3]));
        return { frame, worker };
      } finally {
        for(const path of paths) if(fs.existsFileSync(path)) fs.removeSync(path);
      }
    });
    assert.equal(result.frame.ok, true, JSON.stringify(result.frame));
    assert.equal(result.frame.value, true);
    assert.equal(result.worker.success, true, result.worker.error);
    assert.equal(result.worker.preview, 'true');
  }, { tags: ['gui', 'web', 'matlab-parity-web-binary'], timeout_ms: 45000 });

  tests.add('browser child worker can write and reopen binary workspace files', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const fs = jslab_web.fs;
      const source = '/workspace/matlab-parity-binary-child.jsl';
      const output = '/workspace/matlab-parity-binary-child.bin';
      try {
        await fs.writeTextFile(source, `
          const output = ${JSON.stringify(output)};
          const file = fopen(output, 'w+', 'ieee-le');
          try {
            fwrite(file, [0x1234, 0x5678], 'uint16');
            frewind(file);
            const [values, count] = fread(file, 2, 'uint16');
            if(count !== 2 || values[0] !== 0x1234 || values[1] !== 0x5678) throw Error('Child binary read failed');
          } finally { fclose(file); }
          self.onmessage = () => postMessage(readFile(output).join(','));
        `);
        const run = await jslab_web.sandbox_api.evaluate(`await (async () => {
          const child = new Worker(${JSON.stringify(source)});
          try {
            const bytes = await new Promise((resolve, reject) => {
              child.onmessage = event => resolve(event.data);
              child.onerror = event => reject(event.error || Error(event.message));
              child.postMessage(null);
            });
            const file = fopen(${JSON.stringify(output)}, 'r', 'ieee-le');
            try { return bytes === '52,18,120,86' && fread(file, 2, 'uint16')[0].join(',') === '4660,22136'; }
            finally { fclose(file); }
          } finally { child.terminate(); }
        })();`);
        const bytes = fs.existsFileSync(output) ? Array.from(await fs.readFileSnapshot(output)) : [];
        return { run, bytes };
      } finally {
        for(const path of [source, output]) if(fs.existsFileSync(path)) fs.removeSync(path);
      }
    });
    assert.equal(result.run.ok, true, JSON.stringify(result.run));
    assert.equal(result.run.value, true);
    assert.deepEqual(result.bytes, [52, 18, 120, 86]);
  }, { tags: ['gui', 'web', 'matlab-parity-web-binary'], timeout_ms: 45000 });

  tests.add('browser workspace runs BLE commands with a granted test peripheral', async function(assert) {
    const result = await gui_browser.evaluate(async () => {
      const original = Object.getOwnPropertyDescriptor(navigator, 'bluetooth');
      const peripheral = new EventTarget();
      const channel = new EventTarget();
      channel.uuid = 'test-characteristic';
      channel.readValue = async () => new DataView(Uint8Array.of(7, 9).buffer);
      const service = { uuid: 'test-service', getCharacteristic: async () => channel };
      peripheral.id = 'test-peripheral';
      peripheral.name = 'Browser fixture';
      peripheral.gatt = {
        connected: false,
        async connect() { this.connected = true; },
        getPrimaryServices: async () => [service],
        getPrimaryService: async () => service,
        disconnect() { this.connected = false; }
      };
      Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { getDevices: async () => [peripheral] } });
      try {
        return await jslab_web.sandbox_api.evaluate(`await (async () => {
          const rows = await blelist();
          const b = await ble('test-peripheral');
          try {
            const ch = await characteristic(b, '180F', '2A19');
            const value = await ch.read();
            return rows.getVariable('Id')[0] === 'test-peripheral' && b.Connected &&
              b.Services[0].UUID === 'test-service' && value.join(',') === '7,9';
          } finally {
            b.disconnect();
          }
        })();`);
      } finally {
        if(original) Object.defineProperty(navigator, 'bluetooth', original);
        else delete navigator.bluetooth;
      }
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.value, true);
  }, { tags: ['gui', 'web', 'matlab-parity-web-bluetooth'], timeout_ms: 45000 });
}

exports.MODULE_TESTS = tests;
