/**
 * @file JSLAB Modelica backend tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  const { withSimulateProject } = require('../../../tester/fixtures/simulate');

  tests.add('Simulate renders every block and routed connection of the bundled 6-DOF diagram', async function(assert) {
    const fs = require('node:fs');
    const path = require('node:path');
    const project = JSON.parse(fs.readFileSync(path.join(app_path, 'examples/resources/simulate-6dof.jslmo'), 'utf8'));
    const name = project.source.match(/\bmodel\s+(\w+)/)[1];
    await withSimulateProject(assert, name, project.source, open => open(async editor => {
      await editor.waitFor(() => document.querySelectorAll('.simulate-component').length === 50 &&
        document.querySelectorAll('.simulate-connection').length > 0, 'the bundled diagram renders on the visible canvas');
      const diagram = await editor.evaluate(() => {
        const { components, connections } = win_simulate.model;
        return {
          blocks: [...document.querySelectorAll('.simulate-component')].map(node => node.dataset.component),
          wires: document.querySelectorAll('.simulate-connection').length,
          components: components.filter(item => !item.parameter).map(({ name, type, placement, modifiers }) =>
            ({ name, type, placement, sphere: modifiers.find(item => item.name === 'sphereDiameter')?.value })),
          connections: connections.map(({ from, to, points }) => ({ from, to, points }))
        };
      });
      const { components, connections, blocks, wires } = diagram;
      assert.deepEqual(blocks.slice().sort(), components.map(item => item.name).sort());
      assert.equal(wires, connections.length);
      assert.equal(components.length, 50);
      assert.ok(components.every(item => item.placement && item.placement.visible !== false));
      assert.equal(new Set(components.map(item => item.placement.x + ':' + item.placement.y)).size, 50);
      assert.ok(connections.every(({ points }) => points?.length >= 2 && points.every((point, index) =>
        !index || point[0] === points[index - 1][0] || point[1] === points[index - 1][1])));
      assert.ok(components.every(item => !item.type.includes('Visualizers.')));
      const rods = components.filter(item => /^(motorHousing|platformEdge)\d$/.test(item.name));
      assert.equal(rods.length, 12);
      assert.ok(rods.every(item => item.type === 'Modelica.Mechanics.MultiBody.Parts.FixedTranslation'));
      const connected = (start, end) => connections.some(({ from, to }) => from === start && to === end);
      for(let index = 1; index <= 6; index++) {
        const joint = components.find(item => item.name === 'leg' + index);
        const rod = components.find(item => item.name === 'lowerRod' + index);
        assert.equal(joint.sphere, 'D_A');
        const clearance = joint.placement.y + joint.placement.extent[1] - rod.placement.y - rod.placement.extent[3];
        assert.ok(clearance >= 16, 'the rendered joint and rod leave space for both labels');
        assert.ok(connected('base' + index + '.frame_b', joint.name + '.frame_b'), 'the base connects to ' + joint.name);
        assert.ok(connected(joint.name + '.frame_a', 'platformPoint' + index + '.frame_a'),
          joint.name + ' connects to its platform point');
      }
      for(const [start, end] of [[1, 2], [2, 3], [3, 4], [4, 5], [6, 1]]) {
        assert.ok(connected('platformEdge' + start + '.frame_b', 'platformEdge' + end + '.frame_a'));
      }
      assert.ok(connected('platformPoint6.frame_a', 'platformEdge6.frame_a'));
    }), project.simulation, { visualization: project.visualization });
  }, { tags: ['gui', 'simulate', 'simulate-project-layout'], timeout_ms: 60000 });

  tests.add('Simulate edits shared declarations and preserves adjacent connections and workspace bindings', async function(assert) {
    const name = 'SharedDeclarations';
    const source = [
      'model ' + name,
      '  parameter Real sourceGain=2, targetGain "Target";',
      '  parameter Real shadowGain=sourceGain;',
      '  parameter Real legacyAngle=0;',
      '  Modelica.Blocks.Math.Gain a(k=1), b[2], c, d;',
      '  Modelica.Blocks.Math.Gain keep(k=sourceGain);',
      '  Modelica.Blocks.Math.Gain anchor(k=9);',
      'equation',
      '  connect(a.y,b[1].u); connect(c.y,keep.u);',
      'end ' + name + ';'
    ].join('\n');
    const visualization = { keep: { color: [0, 128, 255], thickness: 0.04 } };
    const tester = PRDC_JSLAB_GUI_TESTER;
    const { main } = gui_test_app;
    const target = '#simulate-parameters .simulate-parameter:nth-child(3) [data-field="value"]';
    const tree = name => '.simulate-tree-item[data-component="' + name + '"]';
    const applyProperty = async editor => {
      await editor.doubleClick(tree('b'));
      await editor.waitVisible('[data-property="k"] input');
      await editor.fill('[data-property="k"] input', 'sourceGain');
      await editor.click('#simulate-component-apply');
      await editor.waitVisible('#simulate-component-dialog', false);
    };
    await tester.runCommand(main, 'globalThis.sourceGain = 5;', 'gui-shared-declaration-workspace-ready');
    try {
      await withSimulateProject(assert, name, source, async (open, file) => {
        await open(async editor => {
          await editor.click('#simulate-parameters-menu');
          await editor.waitVisible(target);
          await editor.fill(target, 'sourceGain');
          await editor.click('#simulate-parameters-apply');
          await editor.waitVisible('#simulate-parameters-dialog', false);
          await applyProperty(editor);
          const parsed = await editor.evaluate(async () => {
            const savedSource = win_simulate.editor.getValue();
            const compiled = await win_simulate.resolvedCompilerSource();
            return { savedSource, compiled, result: await win_simulate.platform.host.invoke('JSLAB_SIMULATE_PARSE', compiled) };
          });
          assert.equal(parsed.result.success, true, parsed.compiled);
          const { parameters, components } = parsed.result.model;
          assert.deepEqual(parameters.slice(0, 3).map(({ name, value }) => [name, value]),
            [['sourceGain', '2'], ['targetGain', '5'], ['shadowGain', '5']]);
          assert.equal(parameters[3].name, 'legacyAngle');
          assert.approx(Number(parameters[3].value), Math.PI / 12, 1e-10);
          assert.equal(parameters[1].description, 'Target', parsed.savedSource + '\n\n' + parsed.compiled);
          assert.deepEqual(components.filter(item => item.modifiers.length)
            .map(item => [item.name, item.modifiers[0].value]), [['a', '1'], ['b', '5'], ['keep', '5'], ['anchor', '9']]);

          await editor.click(tree('a'));
          await editor.press('Delete');
          await editor.waitVisible(tree('a'), false);
          await editor.waitFor(() => win_simulate.model.connections.length === 1, 'only the adjacent connection survives');
          assert.deepEqual(await editor.evaluate(() => win_simulate.model.connections.map(({ from, to }) => [from, to])),
            [['c.y', 'keep.u']]);
          await editor.click(tree('c'));
          await editor.shiftClick(tree('d'));
          await editor.press('Delete');
          await editor.waitVisible(tree('c'), false);
          await editor.waitVisible(tree('d'), false);
          await editor.waitFor(() => win_simulate.model.connections.length === 0, 'the second selected block loses its own connection');
          await editor.waitVisible(tree('b'));
          await editor.waitVisible(tree('keep'));
          await editor.click('#simulate-save');
          await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the shared declarations and bindings save');
        });
        await tester.runWorkspaceTest({
          name: 'verify both saved bindings, edited source and visualization settings',
          fun: function(assert, file, visualization) {
            const saved = JSON.parse(readFile(file, 'utf8'));
            assert.deepEqual(Object.fromEntries(saved.parameter_bindings),
              { targetGain: 'sourceGain', shadowGain: 'sourceGain', legacyAngle: '((15) * pi / 180)' });
            assert.deepEqual(Object.fromEntries(saved.component_bindings), { 'b\u0000k': 'sourceGain', 'keep\u0000k': 'sourceGain' });
            assert.deepEqual(saved.visualization, visualization);
            assert.ok(/Modelica\.Blocks\.Math\.Gain\s+b\[2\](?:\s*\([^;]*\))?\s*;/.test(saved.source), saved.source);
            assert.ok(!saved.source.includes('connect('), saved.source);
          }
        }, assert, file, visualization);
        await open(async editor => {
          await editor.waitVisible(tree('b'));
          await editor.waitVisible(tree('keep'));
          assert.deepEqual(await editor.evaluate(() => ({
            target: win_simulate.parameter_bindings.get('targetGain'),
            gain: win_simulate.component_bindings.get('b\u0000k'),
            shadow: win_simulate.parameter_bindings.get('shadowGain'),
            keep: win_simulate.component_bindings.get('keep\u0000k')
          })), { target: 'sourceGain', gain: 'sourceGain', shadow: 'sourceGain', keep: 'sourceGain' });
        });
      }, {}, { visualization, component_bindings: [['keep\u0000k', 'sourceGain']],
        parameter_bindings: [['shadowGain', 'sourceGain'], ['legacyAngle', 'deg2rad(15)']] });
    } finally {
      await tester.runCommand(main, 'delete globalThis.sourceGain;', 'gui-shared-declaration-workspace-cleaned');
    }
  }, { tags: ['gui', 'simulate', 'simulate-shared-declarations'], timeout_ms: 90000 });

  tests.add('Simulate saves a string binding without changing indexed connectors or array dimensions', async function(assert) {
    const source = [
      'model IndexedConnections',
      '  parameter Real[2] data[3] = ones(3, 2);',
      '  parameter String label = "value; {x}" "description\\"";',
      '  Block[2] a[3];',
      '  Block b;',
      'equation',
      '  connect(a.ports[1], b.ports[2]);',
      'end IndexedConnections;'
    ].join('\r\n');
    const replacement = '"literal from_deg(30); {x}"';
    const rows = '#simulate-parameters .simulate-parameter:not(.simulate-parameter-head)';
    const label = rows + ':nth-child(3) [data-field="value"]';
    await withSimulateProject(assert, 'IndexedConnections', source, async (open, file) => {
      await open(async editor => {
        const parsed = await editor.evaluate(() => {
          const source = win_simulate.editor.getValue();
          const { parameters, components, connections } = win_simulate.model;
          const [data, label] = parameters;
          return {
            parameterDimensions: data.dimensions,
            componentDimensions: components.find(component => component.name === 'a').dimensions,
            endpoints: [connections[0].from, connections[0].to],
            start: data.source_start,
            declaration: source.slice(data.source_start, data.source_end) === data.declaration,
            stringDefault: source.slice(label.value_start, label.value_end),
            description: label.description,
            descriptionToken: source.slice(label.description_range.start, label.description_range.end)
          };
        });
        assert.deepEqual(parsed, {
          parameterDimensions: ['3', '2'], componentDimensions: ['3', '2'], endpoints: ['a.ports[1]', 'b.ports[2]'],
          start: source.indexOf('  parameter'), declaration: true, stringDefault: '"value; {x}"',
          description: 'description"', descriptionToken: '"description\\""'
        });
        await editor.click('#simulate-parameters-menu');
        await editor.waitVisible(label);
        await editor.fill(label, replacement);
        await editor.click('#simulate-parameters-apply');
        await editor.waitVisible('#simulate-parameters-dialog', false);
        await editor.click('#simulate-save');
        await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the indexed model saves its edited binding');
      });
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'verify only the string binding changes in the saved Modelica project',
        fun: function(assert, file, source, replacement) {
          const project = JSON.parse(readFile(file, 'utf8'));
          assert.equal(project.source, source);
          assert.deepEqual(project.parameter_bindings, [['label', replacement]]);
        }
      }, assert, file, source, replacement);
      await open(async editor => {
        await editor.click('#simulate-parameters-menu');
        await editor.waitFor((label, replacement) => document.querySelector(label)?.value === replacement,
          'the reopened parameters show the unchanged string binding', 5000, label, replacement);
      });
    });
  }, { tags: ['gui', 'simulate', 'simulate-project-parser'], timeout_ms: 80000 });
  return;
}

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

tests.add('Embedded OpenModelica runtime contains only the pinned simulation files', function(assert) {
  var root = require('./compiler-fixture').PRDC_JSLAB_SIMULATE_COMPILER.getBundleRoot();
  var manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.name, 'OpenModelicaJSLAB');
  assert.equal(manifest.bridge_abi, 1);
  assert.equal(manifest.commit, 'dc37f33f4ba739b8e4f145dfcb9a4f40791e804d');
  assert.equal(manifest.files['omc/OpenModelicaCompiler_bg.wasm'],
    'a2912ee6949cf18dedd6321c05ef583f257e0caa6b4e60fffdeb435e2b335732');
  assert.equal(Object.keys(manifest.files).filter(function(name) {
    return ['omc/', 'animation/', 'licenses/', 'packages/', 'wasm-blobs/'].some(prefix => name.startsWith(prefix));
  }).length, 11);
  assert.ok(manifest.files['animation/scene-core.js']);
  assert.ok(manifest.files['animation/scene-core_bg.wasm']);
  assert.ok(manifest.files['licenses/OSMC-License.txt']);
  assert.ok(manifest.files['licenses/OSMC-Runtime-License.txt']);
  assert.equal(manifest.integration.version, 1);
  assert.ok(manifest.files['js/client.js']);
  assert.ok(manifest.files['js/worker.js']);
  assert.ok(manifest.files['config/lang.json']);
  assert.equal(Object.keys(manifest.files).some(function(filename) {
    return filename == 'packages/efd981a1176f124938d6d6759f7c09e0fbf55ddf.zip';
  }), true);
  for(const [filename, expected_hash] of Object.entries(manifest.files)) {
    var bytes = fs.readFileSync(path.join(root, filename));
    var actual_hash = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(actual_hash, expected_hash);
  }
  var files = [];
  var walk = function(folder) {
    fs.readdirSync(folder, { withFileTypes: true }).forEach(function(entry) {
      var entry_path = path.join(folder, entry.name);
      if(entry.isDirectory()) {
        walk(entry_path);
      } else {
        files.push(path.relative(root, entry_path).replace(/\\/g, '/'));
      }
    });
  };
  walk(root);
  assert.deepEqual(files.filter(function(filename) {
    return filename != 'manifest.json';
  }).sort(),
  Object.keys(manifest.files).sort());
  assert.equal(files.some(function(filename) {
    return /OMEdit|OMNotebook|OMPlot|OMShell|symbols|\.d\.ts$|fmu-(aot|loaders)/i.test(filename);
  }), false);
}, { tags: ['unit', 'backend', 'modelica', 'wasm'] });
