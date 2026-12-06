/**
 * @file Modelica graphical annotation tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { withSimulateProject } = require('../../../tester/fixtures/simulate');

  tests.add('Simulate renders compiler icon defaults, gradients, hatching and alignment', async function(assert) {
    const source = `model CompilerIcons
  Modelica.ComplexBlocks.ComplexMath.Bode bode annotation(Placement(transformation(origin={-60,40},extent={{-20,-10},{20,10}})));
  Modelica.Mechanics.MultiBody.Parts.BodyShape body annotation(Placement(transformation(origin={60,40},extent={{-20,-20},{20,20}})));
  Modelica.Blocks.Continuous.Filter filter annotation(Placement(transformation(origin={-60,-40},extent={{-20,-20},{20,20}})));
  Modelica.Electrical.Analog.Examples.Utilities.Conductor conductor annotation(Placement(transformation(origin={60,-40},extent={{-20,-20},{20,20}})));
  Modelica.Mechanics.MultiBody.Examples.Loops.Utilities.GasForce2 gasSpring annotation(Placement(transformation(origin={0,45},extent={{-15,-15},{15,15}})));
  Modelica.Mechanics.Rotational.Examples.Utilities.SpringDamper damper(c=12,d=3) annotation(Placement(transformation(origin={0,0},extent={{-15,-15},{15,15}})));
  Modelica.Electrical.Analog.Examples.Utilities.RealSwitch relay annotation(Placement(transformation(origin={0,-45},extent={{-15,-15},{15,15}})));
end CompilerIcons;
`;
    await withSimulateProject(assert, 'CompilerIcons', source, open => open(async editor => {
      const icon = name => '.simulate-component[data-component="' + name + '"] .component-icon';
      await editor.waitVisible(icon('bode'));
      await editor.waitFor(selector => Boolean(document.querySelector(selector)),
        'the body icon defines a radial gradient', 10000, icon('body') + ' radialGradient');
      await editor.waitVisible(icon('filter') + ' path[d*=" Q"]');
      await editor.waitVisible(icon('conductor') + ' text');
      await editor.waitVisible(icon('gasSpring') + ' path[d$=" Z"]');
      await editor.waitVisible(icon('damper') + ' text[data-text-extent]');
      await editor.waitVisible(icon('relay') + ' text');
      const results = await editor.evaluate(selectors => {
        const groups = selectors.map(selector => [...document.querySelectorAll(selector)]);
        const [bode, body, filter, conductor, gasSpring, damper, relay] = groups;
        const has = (groups, selector) => groups.some(group => group.querySelector(selector));
        const descendants = (groups, selector) => groups.flatMap(group => [...group.querySelectorAll(selector)]);
        const ids = groups.flat().flatMap(group =>
          [...group.querySelectorAll('[id]')].map(node => node.id));
        const dampingLabel = descendants(damper, 'text[data-text-extent]').find(text =>
          [...text.querySelectorAll('tspan')].map(line => line.textContent).join('\n') === 'c=12\nd=3');
        const bounds = dampingLabel?.getBBox();
        const [width, height] = dampingLabel ? JSON.parse(dampingLabel.dataset.textExtent) : [];
        return {
          defaultExtent: bode.some(group => {
            const transforms = group.transform.baseVal;
            if(transforms.numberOfItems !== 2) return false;
            const scale = transforms.getItem(0).matrix;
            const offset = transforms.getItem(1).matrix;
            return scale.a > 0 && scale.a === -scale.d && offset.e === 0 && offset.f === 0;
          }),
          radial: has(body, 'radialGradient stop'),
          linear: has(body, 'linearGradient stop'),
          hatch: has(filter, 'pattern'),
          openCurve: has(filter, 'path[d="M-83.333,34.667 L-29.333,34.667 Q24.667,34.667 33.667,-18.333 L42.667,-71.333"]'),
          closedCurve: has(gasSpring, 'path[d^="M-31,-13 Q-30,-22 "][d$="-31,-13 Z"]'),
          left: has(conductor, 'text[text-anchor="start"]'),
          right: has(conductor, 'text[text-anchor="end"]'),
          multilineFits: Boolean(bounds && bounds.width <= width + 1 && bounds.height <= height + 1 && bounds.height > 0),
          fixedSize: descendants(relay, 'text').some(text => text.textContent === 'R' && text.getAttribute('font-size') === '16'),
          uniquePaintIds: ids.length > 0 && new Set(ids).size === ids.length
        };
      }, ['bode', 'body', 'filter', 'conductor', 'gasSpring', 'damper', 'relay'].map(icon));
      assert.deepEqual(results, { defaultExtent: true, radial: true, linear: true, hatch: true, openCurve: true,
        closedCurve: true, left: true, right: true, multilineFits: true, fixedSize: true, uniquePaintIds: true });
    }));
  }, { tags: ['gui', 'simulate', 'annotations'], timeout_ms: 95000 });
  return;
}

const library = require('./compiler-fixture').PRDC_JSLAB_SIMULATE_COMPILER.getLibrary();
const { parseAnnotation } = library;
const catalog = library.readMetadata('library-catalog.json');
const graphics = library.readMetadata('library-graphics.json');
const assets = library.readMetadata('library-assets.json');
const custom_icons = library.readMetadata('custom-icons.json');

tests.add('Graphical annotations preserve nested constructors, empty fields and quoted text', function(assert) {
  var value = parseAnnotation('{-100,-100,100,100,true,-,-,,{Polygon(true,{0,0},0,{0,0,127},{255,255,255},LinePattern.Solid,FillPattern.Solid,0.25,{{-100,-100},{100,0}},Smooth.None),Text("k=%k")}}');
  assert.equal(value[8][0].kind, 'Polygon');
  assert.deepEqual(value[8][0].values[8], [[-100, -100], [100, 0]]);
  assert.equal(value[8][1].values[0], 'k=%k');
  assert.throws(function() {
    parseAnnotation('{Polygon(true)');
  });
}, { tags: ['unit', 'simulate', 'annotations'] });

tests.add('Every bundled block and base class has offline compiler graphics and resolved raster assets', function(assert) {
  var classes = Object.values(catalog.classes).filter(function(item) {
    return ['model', 'block'].includes(item.restriction);
  });
  assert.equal(Object.keys(graphics).length, classes.length);
  var kinds = new Set();
  classes.forEach(function(item) {
    var metadata = graphics[item.type];
    assert.ok(metadata, item.type);
    metadata.icons.forEach(function(icon) {
      var value = parseAnnotation(icon.annotation);
      (Array.isArray(value) ? value.flat() : []).forEach(function(shape) {
        if(!shape || !shape.kind) {
          return;
        }
        kinds.add(shape.kind);
        if(shape.kind == 'Bitmap' && !shape.values[5]) {
          assert.ok(assets[shape.values[4]], shape.values[4]);
        }
      });
    });
  });
  assert.deepEqual(Array.from(kinds).sort(), ['Bitmap', 'Ellipse', 'Line', 'Polygon', 'Rectangle', 'Text']);
}, { tags: ['unit', 'simulate', 'annotations', 'coverage'] });

tests.add('Explicit custom icons cover only the named upstream classes with empty icon definitions', function(assert) {
  assert.equal(Object.keys(custom_icons).length, 26);
  Object.keys(custom_icons).forEach(function(type) {
    assert.ok(catalog.classes[type], 'Unknown custom icon class: ' + type);
    assert.ok(custom_icons[type].kind);
    assert.ok(parseAnnotation(custom_icons[type].annotation)[8].length > 0);
    graphics[type].icons.forEach(function(icon) {
      assert.deepEqual(parseAnnotation(icon.annotation), [], 'Upstream now has artwork; review the custom icon for ' + type);
    });
  });
}, { tags: ['unit', 'simulate', 'annotations', 'coverage'] });
