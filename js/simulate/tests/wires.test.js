/**
 * @file Simulate wire route persistence tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { withSimulateProject } = require('../../../tester/fixtures/simulate');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  tests.add('Simulate adds wire bends while preserving existing annotations and unrelated connections', async function(assert) {
    const rows = [-88, -44, 0, 44, 88];
    const declarations = rows.flatMap((y, index) => [['left', -80], ['right', 80]].map(([side, x]) =>
      `  Modelica.Blocks.Math.Gain ${side}${index} annotation(Placement(transformation(origin={${x},${y}},extent={{-10,-10},{10,10}})));`));
    const annotations = ['', ' annotation(Line(color={0,0,127}))', ' annotation(__Test=3)',
      ' annotation(Line(points={{-70,44},{-30,44},{-30,36},{30,36},{30,44},{70,44}}, color={30,60,90}))', ''];
    const wires = annotations.map((annotation, index) => `  connect(left${index}.y,right${index}.u)${annotation};`);
    const source = ['model WireAnnotations', ...declarations, 'equation', ...wires, 'end WireAnnotations;', ''].join('\n');

    await withSimulateProject(assert, 'WireAnnotations', source, async open => {
      const readDiagram = editor => editor.evaluate(() => ({
        source: win_simulate.editor.getValue(),
        routes: win_simulate.model.connections.map(({ points }) => points || []),
        endpoints: [...document.querySelectorAll('.simulate-connection')].map(wire => {
          const start = wire.getPointAtLength(0);
          const end = wire.getPointAtLength(wire.getTotalLength());
          return [[start.x, start.y], [end.x, end.y]];
        })
      }));
      let saved;
      await open(async (editor, { requestClose, waitClosed }) => {
        await editor.click('#simulate-diagram-fit');
        await editor.waitVisible('#simulate-wire-layer .simulate-connection-hit');
        const initial = await readDiagram(editor);
        assert.equal(initial.endpoints.length, wires.length);
        for(let index = 0; index < wires.length - 1; index++) {
          const hit = '#simulate-wire-layer path.simulate-connection-hit:nth-of-type(' + (2 * index + 2) + ')';
          await editor.withPointerDrag(hit, move => move(0, 21));
          await editor.waitFor((index, initial) => {
            const current = win_simulate.editor.getValue();
            return win_simulate.parsed_model_source === current &&
              JSON.stringify(win_simulate.model.connections[index].points || []) !== JSON.stringify(initial);
          }, 'the edited connection has a new persisted route', 10000, index, initial.routes[index]);
        }
        saved = await readDiagram(editor);
        assert.deepEqual(saved.endpoints, initial.endpoints);
        assert.ok(saved.routes.slice(0, -1).every(points => points.length >= 4));
        assert.deepEqual(saved.routes.at(-1), []);
        assert.ok(saved.source.includes(wires.at(-1)));
        assert.ok(saved.source.includes('color={0,0,127}') && saved.source.includes('color={30,60,90}') && saved.source.includes('__Test=3'));
        await editor.click('#simulate-save');
        await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the edited wire annotations are saved');
        await requestClose();
        await waitClosed();
      });
      await open(async editor => {
        await editor.waitVisible('#simulate-wire-layer .simulate-connection-hit');
        assert.deepEqual(await readDiagram(editor), saved);
      });
    });
  }, { tags: ['gui', 'simulate', 'simulate-wire-annotations'], timeout_ms: 90000 });

  tests.add('Simulate places labels clear of a diagonal wire connected to a rotated block', async function(assert) {
    const source = `model DiagonalWire
  Modelica.Blocks.Math.Gain leftBlock annotation(Placement(transformation(origin={-80,0},extent={{-10,-10},{10,10}},rotation=90)));
  Modelica.Blocks.Math.Gain rightBlock annotation(Placement(transformation(origin={80,20},extent={{-10,-10},{10,10}})));
  Modelica.Blocks.Math.Gain centerLabel annotation(Placement(transformation(origin={0,28},extent={{-10,-10},{10,10}})));
equation
  connect(leftBlock.y,rightBlock.u);
  connect(missingBlock.y,rightBlock.u);
end DiagonalWire;
`;
    await withSimulateProject(assert, 'DiagonalWire', source, open => open(async editor => {
      await editor.click('#simulate-diagram-fit');
      await editor.waitVisible('.simulate-connection');
      const diagram = await editor.evaluate(() => {
        const wire = document.querySelector('.simulate-connection');
        const component = document.querySelector('.simulate-component[data-component="centerLabel"]');
        const label = component.querySelector('.component-name');
        const matrix = wire.getScreenCTM();
        const center = reference => {
          const port = document.querySelector('.simulate-port[data-reference=' + JSON.stringify(reference) + ']');
          const { x, y, width, height } = port.getBBox();
          return new DOMPoint(x + width / 2, y + height / 2).matrixTransform(port.getScreenCTM()).matrixTransform(matrix.inverse());
        };
        const first = wire.getPointAtLength(0);
        const last = wire.getPointAtLength(wire.getTotalLength());
        const left = first.matrixTransform(matrix);
        const right = last.matrixTransform(matrix);
        const { top, bottom, left: x1, right: x2 } = label.getBoundingClientRect();
        const y = x => left.y + (x - left.x) * (right.y - left.y) / (right.x - left.x);
        const nearest = [y(x1), y(x2)];
        return {
          endpoints: [[first.x, first.y], [last.x, last.y]],
          ports: ['leftBlock.y', 'rightBlock.u'].map(reference => {
            const point = center(reference);
            return [Math.round(point.x), Math.round(point.y)];
          }),
          connections: win_simulate.model.connections.length,
          displayedWires: document.querySelectorAll('.simulate-connection').length,
          spansLabel: left.x < x1 && x2 < right.x,
          overlapsLabel: Math.min(...nearest) <= bottom && Math.max(...nearest) >= top
        };
      });
      assert.deepEqual(diagram.endpoints, diagram.ports);
      const [[fromX, fromY], [toX, toY]] = diagram.endpoints;
      assert.ok(fromX === -80 && fromY < 0 && toX < 80 && toY === -20 && fromY !== toY, JSON.stringify(diagram.endpoints));
      assert.equal(diagram.connections, 2);
      assert.equal(diagram.displayedWires, 1);
      assert.equal(diagram.spansLabel, true);
      assert.equal(diagram.overlapsLabel, false);
    }));
  }, { tags: ['gui', 'simulate', 'simulate-wire-labels'], timeout_ms: 75000 });
}
