/**
 * @file Records a test link at the native shell or browser popup boundary
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { randomUUID } = require('node:crypto');

/** Records selected external links without launching a browser outside the test profile. */
async function installExternalLink(app, restore) {
  const key = 'jslab-test-external-' + randomUUID();
  const url = 'https://example.invalid/' + key;
  const desktop = Boolean(globalThis.gui_desktop);
  restore(() => app.main.evaluate(key => globalThis[key]?.restore(), key));
  await app.main.evaluate((desktop, key, url) => {
    const target = desktop ? require('electron').shell : window;
    const method = desktop ? 'openExternal' : 'open';
    const original = target[method];
    const calls = [];
    const expected = new Set([url]);
    globalThis[key] = {
      calls,
      expect: urls => urls.forEach(url => expected.add(url)),
      restore() {
        target[method] = original;
        delete globalThis[key];
      }
    };
    target[method] = function(...args) {
      if(!expected.has(args[0])) return Reflect.apply(original, this, args);
      calls.push(args);
      return desktop ? Promise.resolve() : null;
    };
  }, desktop, key, url);
  return { desktop, url,
    expect: urls => app.main.evaluate((key, urls) => globalThis[key].expect(urls), key, urls),
    calls: () => app.main.evaluate(key => globalThis[key].calls, key) };
}

exports.installExternalLink = installExternalLink;
