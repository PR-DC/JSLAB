/**
 * @file Simulate display-unit expression tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
const { withSimulateProject } = require('../../../tester/fixtures/simulate');
const tests = new PRDC_JSLAB_TESTS();
exports.MODULE_TESTS = tests;

if(globalThis.gui_test_app) {
  tests.add('Simulate displays compatible units and saves converted scalar and array bindings', async function(assert, fixtures) {
    const model = 'model DisplayUnits\nequation\nend DisplayUnits;\n';
    const library = `block UnitProbe
  package External
    type Voltage = Real;
    type Angle_deg = Real;
  end External;
  parameter Modelica.SIunits.Position distances[2,2]={{1,2},{3,4}};
  parameter .Modelica.SIunits.Length spacing=0;
  parameter Modelica.SIunits.Temperature temperatures[2]={273.15,373.15};
  parameter Modelica.SIunits.Temperature room=273.15;
  parameter Modelica.SIunits.TemperatureDifference change=0;
  parameter Modelica.Units.SI.Voltage voltage=0;
  parameter Modelica.SIunits.ActivePower activePower=0;
  parameter Modelica.SIunits.ReactivePower reactivePower=0;
  parameter Modelica.SIunits.ApparentPower apparentPower=0;
  parameter Modelica.SIunits.Conversions.NonSIunits.Angle_deg bearing=0;
  parameter Modelica.SIunits.Temp_C centigrade=0;
  parameter Modelica.Units.NonSI.Temperature_degF fahrenheit=32;
  parameter External.Voltage customVoltage=0;
  parameter External.Angle_deg customAngle=0;
  parameter Real scalar=0;
end UnitProbe;
`;
    const imported = await fixtures['file-input-sources'].write('UnitProbe.mo', library);
    const updates = [
      ['distances', 'm', 'mm', '[[10,20],[30,40]]', [[.01, .02], [.03, .04]]],
      ['spacing', 'm', 'mm', '50', .05],
      ['temperatures', 'K', 'degC', '[0,100]', [273.15, 373.15]],
      ['room', 'K', 'degF', '32', 273.15],
      ['change', 'K', 'degC', '100', 100],
      ['voltage', 'V', 'kV', '2', 2000],
      ['bearing', 'deg', 'rad', '1', 180 / Math.PI],
      ['centigrade', 'degC', 'K', '273.15', 0],
      ['fahrenheit', 'degF', 'degC', '0', 32]
    ];
    await withSimulateProject(assert, 'DisplayUnits', model, async (open, file) => {
      await open(async editor => {
        const row = name => '[data-property=' + JSON.stringify(name) + ']';
        const selection = name => row(name) + ' .simulate-property-type select';
        const field = name => row(name) + ' input.jslab-binding';
        await editor.click('#simulate-library-open');
        await editor.chooseFiles('#simulate-library-import-file', [imported]);
        await editor.click('#simulate-library-items [data-library-type="UnitProbe"]');
        await editor.doubleClick('#simulate-tree .simulate-tree-item[data-component="unitProbe"]');
        await editor.waitVisible(field('room'));
        const untouched = [['activePower', 'W'], ['reactivePower', 'var'], ['apparentPower', 'VA'],
          ['customVoltage', null], ['customAngle', null], ['scalar', null]];
        for(const [name, base] of [...updates.map(([name, base]) => [name, base]), ...untouched]) {
          const actual = await editor.evaluate(selector => document.querySelector(selector)?.value ?? null, selection(name));
          assert.equal(actual, base, name + ' starts with the declared unit');
        }
        await editor.selectOption(selection('room'), 'degC');
        const room = await editor.evaluate(selector => {
          const input = document.querySelector(selector);
          return { value: input.value, placeholder: input.placeholder };
        }, field('room'));
        assert.deepEqual(room, { value: '', placeholder: '0' });
        for(const [name, , unit, input] of updates) {
          await editor.fill('#simulate-property-search', name);
          await editor.selectOption(selection(name), unit);
          await editor.fill(field(name), input);
        }
        await editor.click('#simulate-component-apply');
        await editor.waitVisible('#simulate-component-dialog', false);
        await editor.click('#simulate-save');
        await editor.waitFor(() => !win_simulate.hasUnsavedProjectChanges(), 'the edited unit bindings are saved');
      });
      await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
        name: 'evaluate the serialized bindings in the real workspace',
        fun: async function(assert, file, expected) {
          const project = JSON.parse(readFile(file, 'utf8'));
          const bindings = new Map(project.component_bindings);
          assert.equal(bindings.size, expected.length);
          for(const [name, value] of expected) {
            const expression = bindings.get('unitProbe\u0000' + name);
            assert.ok(expression, name + ' has a saved binding');
            const actual = await jsl.inter.eval.evalString('(' + expression + ')');
            if(Array.isArray(value)) assert.deepEqual(actual, value, name);
            else assert.approx(actual, value, 1e-10, name);
          }
        }
      }, assert, file, updates.map(([name, , , , value]) => [name, value]));
    });
  }, { tags: ['gui', 'simulate', 'simulate-display-units'], gui_overrides: ['file-input-sources'], timeout_ms: 100000 });
}
