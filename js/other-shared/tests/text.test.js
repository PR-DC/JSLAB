/**
 * @file Shared text encoding contracts for UI, serializer and search consumers
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

/**
 * Opens Search All on a temporary script and reads its rendered matches.
 * @param {string} fixture Name of the temporary script.
 * @param {string} source Text to search.
 * @param {string} query Literal search term.
 * @returns {Promise<Array<Object>>} Matches rendered for the temporary script.
 */
async function searchEditor(fixture, source, query) {
  let matches;
  await PRDC_JSLAB_GUI_TESTER.withEditorScript(fixture, source, async (editor, filename) => {
    await editor.click('#editor-more-icon');
    await editor.click('#search-all-menu');
    try {
      await editor.fill('#editor-search-all-input', query);
      await editor.click('#editor-search-all-run');
      await editor.waitFor(file => Array.from(document.querySelectorAll('.editor-search-all-item'))
        .some(item => item.dataset.scriptPath === file), 'search result for the temporary script', 5000, filename);
      matches = await editor.evaluate(file => Array.from(document.querySelectorAll('.editor-search-all-item'))
        .filter(item => item.dataset.scriptPath === file)
        .map(item => {
          const code = item.querySelector('code');
          return { line: Number(item.dataset.line), text: code.textContent, html: code.innerHTML };
        }), filename);
    } finally {
      await editor.click('#editor-search-all-close');
      await editor.waitVisible('#editor-search-all-panel', false);
    }
  });
  return matches;
}

tests.add('shared HTML encoding preserves the distinct text and attribute contracts', async function(assert) {
  const input = '<tag title="x">&\'`=/';
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({ name: 'workspace HTML encoding', fun: function(assert, input) {
    const { format } = jsl.inter;
    const preview = format.safeStringify({ text: input }, 3);
    assert.ok(preview.includes('&lt;tag title=\\"x\\"&gt;&amp;\'`=/'));
    assert.equal(format.escapeHTML(input), '&lt;tag title&#x3D;&quot;x&quot;&gt;&amp;&#39;&#x60;&#x3D;&#x2F;');
    assert.equal(format.escapeHTML(0), '0');
    assert.equal(format.escapeHTML(null), 'null');
  } }, assert, input);
  const source = '// ' + input;
  const matches = await searchEditor('gui-text-html', source, 'title');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].text, source);
  assert.ok(matches[0].html.includes('&lt;tag'));
  assert.ok(matches[0].html.includes('&gt;&amp;'));
}, { tags: ['gui', 'shared', 'text'], timeout_ms: 30000 });

tests.add('literal regex escaping matches metacharacters and Unicode without broadening a search', async function(assert) {
  const text = 'a[b].*+?^${x}()|\\Č';
  const source = '// ' + text;
  const matches = await searchEditor('gui-text-literal-search', ['// ab', source, '// a[b] x Č'].join('\n'), text);
  assert.deepEqual(matches.map(({ line, text }) => ({ line, text })), [{ line: 2, text: source }]);
}, { tags: ['gui', 'shared', 'text'], timeout_ms: 30000 });

exports.MODULE_TESTS = tests;
