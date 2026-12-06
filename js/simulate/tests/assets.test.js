/**
 * @file Simulate integration with the packaged OpenModelicaJSLAB compiler library
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const fs = require('fs');
const path = require('path');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_SIMULATE_COMPILER } = require('./compiler-fixture');
const bundleRoot = PRDC_JSLAB_SIMULATE_COMPILER.getBundleRoot();
const { readMetadata } = PRDC_JSLAB_SIMULATE_COMPILER.getLibrary();
var tests = new PRDC_JSLAB_TESTS();

tests.add('The compiler bundle ships readable catalogs in their documented directories', function(assert) {
  var names = ['lang.json', 'class-labels.json', 'description-labels.json', 'component-schema.json',
    'library-catalog.json', 'library-graphics.json', 'library-assets.json', 'repository-libraries.json',
    'custom-icons.json', 'property-labels.json', 'choice-labels.json'];
  names.forEach(function(name) {
    assert.equal(fs.existsSync(path.join(bundleRoot, name == 'lang.json' ? 'config/' + name : 'metadata/' + name)), true);
    assert.ok(Object.keys(readMetadata(name)).length);
  });
  assert.equal(fs.existsSync(path.resolve(__dirname, '../../modelica')), false);
  assert.equal(fs.existsSync(path.resolve(__dirname, '../lang.json')), false);
}, { tags: ['unit', 'simulate', 'assets'] });

exports.MODULE_TESTS = tests;
