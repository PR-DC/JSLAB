/**
 * @file Numerical worker bridge and debugger descriptor tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  tests.add('Web worker UI flush reports the first request failure and releases completed replies', async function(assert, fixtures) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const gate = fixtures['browser-worker-ui-reply-gate'];
    const earlierError = 'Unsupported worker figure operation.';
    const laterError = 'Unknown remote plot method.';
    const marker = 'browser-ui-later-reply-received';
    await command.withWorkspaceDirectory({
      name: 'write a file for real browser UI request batches', return_value: true,
      fun: function(assert, directory) {
        const path = pathJoin(directory, 'worker-ui.txt');
        writeFile(path, 'worker UI payload');
        assert.ok(existFile(path));
        return path;
      },
      workspace_directory: {
        verify: async (assert, path) => {
          await gate.hold(earlierError);
          const scenario = command.runWorkspaceTest({
            name: 'deliver real file payloads and receive worker UI failures out of order',
            timeout_ms: 20000,
            fun: async function(assert, path, earlierError, laterError, marker) {
              const ui = jsl.inter.execution.web_ui;
              const sizes = () => [ui.tasks.size, ui.pending.size];
              const before = sizes();
              const results = await jsl._Promise.all(Array.from({ length: 40 }, () =>
                ui.request({ kind: 'read-workspace-selection', paths: [path] })));
              assert.ok(results.every(result => result[path] === 'worker UI payload'));
              assert.deepEqual(sizes(), before);
              const first = ui.request({ kind: 'figure-method', fid: 0, method: 'unsupported_method' }).catch(error => error);
              const second = ui.request({ kind: 'plot-method', handle: 'missing', method: 'unsupported_method' }).catch(error => error);
              assert.equal((await second).message, laterError);
              disp(marker);
              const flushing = assert.rejects(ui.flush(), earlierError);
              assert.equal((await first).message, earlierError);
              await flushing;
              assert.deepEqual(sizes(), before);
              assert.equal(ui.first_task_failure, undefined);
            }
          }, assert, path, earlierError, laterError, marker);
          void scenario.catch(() => {});
          try {
            await gate.wait();
            await main.waitFor(marker => [...document.querySelectorAll('#command-window-messages .data-in')]
              .some(row => row.textContent.includes(marker)), 'the later UI failure reaches the live worker first', 10000, marker);
          } finally {
            await gate.release();
          }
          await scenario;
          await gate.replay();
          await command.runWorkspaceTest({
            name: 'a replayed failure reply does not poison the next UI flush',
            fun: async function(assert, path) {
              const ui = jsl.inter.execution.web_ui;
              const result = await ui.request({ kind: 'read-workspace-selection', paths: [path] });
              assert.equal(result[path], 'worker UI payload');
              await ui.flush();
              assert.equal(ui.pending.size, 0);
              assert.equal(ui.tasks.size, 0);
            }
          }, assert, path);
        }
      }
    }, assert);
  }, { tags: ['gui', 'web', 'debugger'], gui_overrides: ['browser-worker-ui-reply-gate'], timeout_ms: 45000 });

  tests.add('Web scheduled callbacks reuse source maps and the next evaluation releases their checkpoint metadata', async function(assert) {
    const { main } = gui_test_app;
    const command = PRDC_JSLAB_GUI_TESTER;
    const source = [
      'globalThis.gui_web_record_source_frame = function recordSourceFrame() {',
      '  const { debugger_runtime: runtime } = jsl.inter.execution;',
      '  const stack = new Error().stack;',
      '  const { debug_sources, source_errors } = jsl.inter.eval;',
      '  const state = gui_web_source_frames;',
      '  const generated = stack.split("\\n").map(line => source_errors.parseFrame(line))',
      '    .find(frame => frame && debug_sources.get(frame.path)?.path === state.path);',
      '  state.frames.push(runtime._frames(stack).find(frame => frame.path === state.path));',
      '  state.maps.push(runtime._source_maps.get(debug_sources.get(generated.path)));',
      '};'
    ].join('\n');
    try {
      await command.withWorkspaceDirectory({
        name: 'run a saved script and resolve real scheduled callback stacks',
        return_value: true,
        fun: async function(assert, directory, source) {
          const path = pathJoin(directory, 'frame-source.jsl');
          const state = globalThis.gui_web_source_frames = { path, frames: [], maps: [] };
          writeFile(path, source);
          await run(path, undefined, true, true);
          for(let i = 0; i < 25; i++) setTimeout(gui_web_record_source_frame, 0);
          await assert.waitFor(() => state.frames.length === 25, 'all real scheduled callbacks record their stack');
          assert.ok(state.frames.every(frame => frame.path === path && frame.line === 3 && frame.column > 0));
          assert.ok(state.maps[0]);
          assert.ok(state.maps.every(map => map === state.maps[0]));
          assert.ok([...jsl.inter.execution.debugger_runtime.metadata.values()].some(location => location.path === path));
          return path;
        },
        workspace_directory: {
          args: [source],
          verify: async (assert, path) => {
            await command.runWorkspaceTest({
              name: 'check a fresh evaluation uses an updated source map and current checkpoint locations',
              fun: async function(assert, path, source) {
                const { metadata } = jsl.inter.execution.debugger_runtime;
                assert.ok(![...metadata.values()].some(location => location.path === path));
                const state = gui_web_source_frames;
                const previous = state.maps[0];
                state.maps = [];
                state.frames = [];
                writeFile(path, '\n\n\n' + source);
                await run(path, undefined, true, true);
                setTimeout(gui_web_record_source_frame, 0);
                await assert.waitFor(() => state.frames.length === 1, 'the edited script records its new callback stack');
                assert.equal(state.frames[0].line, 6);
                assert.ok(state.maps[0] && state.maps[0] !== previous);
                assert.ok([...metadata.values()].some(location => location.path === path && location.line === 6));
              }
            }, assert, path, source);
          }
        }
      }, assert);
    } finally {
      await command.runCommand(main, 'delete globalThis.gui_web_source_frames; delete globalThis.gui_web_record_source_frame;',
        'browser-scheduled-source-fixture-removed');
    }
  }, { tags: ['gui', 'web', 'debugger'], timeout_ms: 45000 });
}
