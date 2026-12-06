/**
 * @file Scalar and array property-choice conversion tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  const { withSimulateProject } = require('../../../tester/fixtures/simulate');
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');

  tests.add('Simulate resolves typed choice expressions, including quoted enums and nested arrays', async function(assert) {
    const { main } = gui_test_app;
    const source = `model TypedChoices
  parameter Boolean flags[2] = {false,false};
  parameter Modelica.Mechanics.MultiBody.Types.GravityTypes modes[2,1] =
    {{Modelica.Mechanics.MultiBody.Types.GravityTypes.NoGravity},{Modelica.Mechanics.MultiBody.Types.GravityTypes.NoGravity}};
  Modelica.Electrical.Digital.Sources.Set scalar
    annotation(Placement(transformation(origin={-25,0},extent={{-10,-10},{10,10}})));
  Modelica.Electrical.Digital.Sources.Table lookup(t={0,0.2})
    annotation(Placement(transformation(origin={25,0},extent={{-10,-10},{10,10}})));
  output Real selected;
equation
  selected = if flags[1] and not flags[2] and
    modes[1,1] == Modelica.Mechanics.MultiBody.Types.GravityTypes.PointGravity and
    modes[2,1] == Modelica.Mechanics.MultiBody.Types.GravityTypes.UniformGravity and
    scalar.x == Modelica.Electrical.Digital.Interfaces.Logic.'0' and
    lookup.x[1] == Modelica.Electrical.Digital.Interfaces.Logic.'0' and
    lookup.x[2] == Modelica.Electrical.Digital.Interfaces.Logic.'1' then 1 else 0;
end TypedChoices;
`;
    const command = (expression, ready) => PRDC_JSLAB_GUI_TESTER.runCommand(main, expression, ready);
    await command('var gui_simulate_choices = { flags: [true,false], modes: [["PointGravity"],[2]], scalar: "0", values: [3,"1"] };',
      'simulate-typed-choices-ready');
    try {
      await withSimulateProject(assert, 'TypedChoices', source, open => open(async editor => {
        const row = '[data-property="x"]';
        const choice = row + ' .simulate-property-choice';
        const show = async name => {
          await editor.doubleClick('.simulate-tree-item[data-component="' + name + '"]');
          await editor.waitVisible('#simulate-component-dialog');
        };
        const apply = async expression => {
          await editor.fill(row + ' input', expression);
          await editor.click('#simulate-component-apply');
          await editor.waitVisible('#simulate-component-dialog', false);
        };
        await show('scalar');
        await editor.selectOption(choice, '__expression__');
        await apply('gui_simulate_choices.scalar');
        await show('lookup');
        await editor.waitVisible(row + ' input');
        assert.equal(await editor.evaluate(selector => document.querySelector(selector) === null, choice), true);
        await apply('gui_simulate_choices.values');

        for(const [ordinal, state] of [[0, 'low'], [10, 'high']]) {
          await command('gui_simulate_choices.scalar = ' + ordinal + ';', 'simulate-invalid-' + state + '-ordinal');
          await editor.click('#simulate-check');
          const message = await editor.waitFor(() => !win_simulate.busy &&
            document.querySelector('#simulate-output .error .simulate-output-text')?.textContent,
          'the compiler messages reject the ' + state + ' enumeration ordinal');
          assert.ok(message.includes('scalar.x'), message);
        }
        await command('gui_simulate_choices.scalar = "0";', 'simulate-valid-logic-choice');
        await editor.click('#simulate-simulate');
        const result = await editor.waitFor(() => {
          if(win_simulate.busy) return false;
          const error = document.querySelector('#simulate-output .error .simulate-output-text')?.textContent;
          const values = win_simulate.result?.data?.selected;
          return error || (values && Array.from(values));
        }, 'the solver returns the evaluated choice bindings', 120000);
        assert.ok(Array.isArray(result) && result.length > 1 && result.every(value => value === 1), JSON.stringify(result));
      }), { stop_time: 0.5, intervals: 10 }, {
        parameter_bindings: [['flags', 'gui_simulate_choices.flags'], ['modes', 'gui_simulate_choices.modes']]
      });
    } finally {
      await command('delete globalThis.gui_simulate_choices;', 'simulate-typed-choices-removed');
    }
  }, { tags: ['gui', 'simulate', 'simulate-choice-fields'], timeout_ms: 175000 });
  return;
}

const library = require('./compiler-fixture').PRDC_JSLAB_SIMULATE_COMPILER.getLibrary();
const schemas = library.readMetadata('component-schema.json');
const labels = library.readMetadata('choice-labels.json');
const strings = library.readMetadata('lang.json');

tests.add('Every bundled enumeration literal has a localized label', function(assert) {
  var types = new Set();
  Object.values(schemas).forEach(function(schema) {
    schema.properties.forEach(function(property) {
      if(!property.choices) {
        return;
      }
      var type = property.type.replace(/^\./, '');
      if(type != 'Boolean') {
        types.add(type);
      }
      property.choices.forEach(function(choice) {
        var id = labels[type + '.' + choice];
        assert.ok(id, 'Missing choice label: ' + type + '.' + choice);
        ['en', 'rs', 'rsc'].forEach(function(language) {
          assert.ok(strings[id][language].trim());
        });
      });
    });
  });
  assert.equal(types.size, 25);
}, { tags: ['unit', 'simulate', 'choices', 'translations'] });
