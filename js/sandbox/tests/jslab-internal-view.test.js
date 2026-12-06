/**
 * @file JSLAB internal module view tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
var tests = new PRDC_JSLAB_TESTS();


tests.add('Internal views preserve constructor static methods and instances', function(assert) {
  const view = jsl._createInternalModuleView({ URL });
  const address = new view.URL('/scene', 'https://example.test');
  assert.equal(address.pathname, '/scene');
  assert.ok(address instanceof view.URL);
  assert.ok(address instanceof URL);
  assert.equal(view.URL.prototype, URL.prototype);
  assert.ok(view.URL.canParse('/scene', 'https://example.test'));
  assert.equal(view.URL.canParse('/scene'), false);
}, { tags: ['command-window', 'runtime-promises'] });

tests.add('Internal views retain method receivers and snapshots', function(assert) {
  var target = { value: 7, read() {
    return this.value;
  } };
  var view = jsl._createInternalModuleView(target);
  var read = view.read;
  target.read = () => -1;
  assert.equal(read(), 7);
  assert.equal(view.read, read);
  target.value = 8;
  assert.equal(view.read(), 8);
  target.later = function() {
    return this.value;
  };
  target.later.marker = 'static';
  var later = view.later;
  assert.equal(later(), 8);
  assert.equal(later.marker, 'static');
}, { tags: ['command-window', 'runtime-promises'] });

exports.MODULE_TESTS = tests;
