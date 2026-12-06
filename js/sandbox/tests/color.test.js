/**
 * @file JSLAB color submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('Workspace colors resolve names and wrap numeric indices through the palette', function(assert) {
  const { color } = jsl.inter;
  assert.equal(color.color(0), '#0072BD');
  assert.equal(color.color(7), '#0072BD');
  assert.equal(color.color('r'), '#FF0000');
  assert.equal(color.color('blue'), '#0000FF');
  const palette = color.colororder;
  assert.ok(palette.length > 1);
  for(const [index, expected] of palette.entries()) {
    assert.equal(color.color(index), expected);
    assert.equal(color.color(index + 3 * palette.length), expected);
  }
}, { tags: ['color', 'command-window', 'runtime-numeric'] });

tests.add('Workspace RGB conversions clamp channels and use one scale for the whole color', function(assert) {
  const { color } = jsl.inter;
  assert.equal(color.color([1, 0.5, 0]), '#FF8000');
  assert.equal(color.rgb2hex(0, 0.5, 1), '#0080FF');
  assert.equal(color.rgb2hex([300, -10, 127]), '#FF007F');
  assert.equal(color.rgb2hex(1, 2, 3), '#010203');
  assert.equal(color.color([1, 128, 0]), '#018000');
  assert.equal(color.rgb2hex(1, 0.5, 0), '#FF8000');
}, { tags: ['color', 'command-window', 'runtime-numeric'] });

tests.add('Workspace HSL conversion and gradients preserve known colors, limits and endpoints', function(assert) {
  const { color } = jsl.inter;
  const hsl = color.rgbToHsl(255, 0, 0);
  const rgb = color.hslToRgb(hsl[0], hsl[1], hsl[2]);
  assert.approx(hsl[0], 0, 1e-9);
  assert.approx(hsl[1], 100, 1e-9);
  assert.approx(hsl[2], 50, 1e-9);
  assert.deepEqual(rgb, [255, 0, 0]);
  const from = [255, 0, 0];
  const to = [0, 0, 255];
  assert.deepEqual(color.colourGradientor(0, from, to), to);
  assert.deepEqual(color.colourGradientor(1, from, to), from);
  assert.equal(color.getColorG2R(-2), 'hsl(0,100%,50%)');
  assert.equal(color.getColorG2R(0.15, 0.3), 'hsl(60,100%,50%)');
  assert.equal(color.getColorG2R(0.6, 0.3), 'hsl(120,100%,50%)');
}, { tags: ['color', 'command-window', 'runtime-numeric'] });

exports.MODULE_TESTS = tests;
