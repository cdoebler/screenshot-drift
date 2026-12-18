const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { resolveConfig, DEFAULT_ERROR_PATTERN } = require('../lib/config');

const raw = (over = {}) => ({
  targets: { local: 'http://shop.test', prod: 'https://www.shop.com' },
  pages: { home: '/', product: { path: '/p/1', mask: '.price' } },
  ...over,
});

test('defaults to first target and applies defaults', () => {
  const c = resolveConfig(raw(), { configDir: '/proj' });
  assert.equal(c.target, 'local');
  assert.equal(c.baseURL, 'http://shop.test');
  assert.equal(c.errorPattern, DEFAULT_ERROR_PATTERN);
  assert.equal(c.maxDiffPixelRatio, 0);
  assert.equal(c.outDir, path.resolve('/proj/.screenshot-drift'));
  assert.deepEqual(c.viewports.map((v) => v.name), ['desktop', 'mobile']);
  assert.equal(c.viewports[0].use.viewport.width, 1440);
  assert.ok(c.viewports[1].use.isMobile);
});

test('normalizes pages', () => {
  assert.deepEqual(resolveConfig(raw()).pages, [
    { name: 'home', path: '/', mask: [] },
    { name: 'product', path: '/p/1', mask: ['.price'] },
  ]);
});

test('selects target by name or defaultTarget', () => {
  assert.equal(resolveConfig(raw(), { target: 'prod' }).baseURL, 'https://www.shop.com');
  assert.equal(resolveConfig(raw({ defaultTarget: 'prod' })).target, 'prod');
  assert.throws(() => resolveConfig(raw(), { target: 'stage' }), /unknown target "stage"/);
});

test('blocks other targets incl. www variants, never own host', () => {
  assert.deepEqual(resolveConfig(raw()).foreignHosts.sort(), ['shop.com', 'www.shop.com']);
  assert.deepEqual(resolveConfig(raw(), { target: 'prod' }).foreignHosts.sort(), ['shop.test', 'www.shop.test']);
  assert.deepEqual(resolveConfig(raw({ blockOtherTargets: false })).foreignHosts, []);
});

test('--url overrides targets and names baseline after host', () => {
  const c = resolveConfig(raw(), { url: 'http://localhost:4000/ignored/path' });
  assert.equal(c.baseURL, 'http://localhost:4000');
  assert.equal(c.target, 'localhost_4000');
  assert.ok(c.foreignHosts.includes('shop.test'));
});

test('resolves file paths relative to config dir', () => {
  const c = resolveConfig(raw({ specs: './smoke.spec.js', css: ['a.css'], outDir: 'out' }), { configDir: '/proj' });
  assert.deepEqual(c.specs, [path.resolve('/proj/smoke.spec.js')]);
  assert.deepEqual(c.css, [path.resolve('/proj/a.css')]);
  assert.equal(c.outDir, path.resolve('/proj/out'));
});

test('viewport merges device with overrides', () => {
  const c = resolveConfig(raw({ viewports: { wide: { device: 'Desktop Chrome', viewport: { width: 1920, height: 1080 } }, bare: {} } }));
  assert.equal(c.viewports[0].use.viewport.width, 1920);
  assert.match(c.viewports[0].use.userAgent, /Chrome/);
  assert.deepEqual(c.viewports[1].use, {});
});

test('ignoreConsole always keeps blocked-request noise filter', () => {
  assert.deepEqual(resolveConfig(raw({ ignoreConsole: /favicon/ })).ignoreConsole, ['ERR_BLOCKED_BY_CLIENT', /favicon/]);
});

test('sitemap: string or object, pages optional, fetched paths merged after explicit pages', () => {
  assert.deepEqual(resolveConfig(raw({ sitemap: '/sitemap.xml' })).sitemap, { path: '/sitemap.xml', limit: 50, include: undefined, exclude: undefined });
  const c = resolveConfig(raw({ pages: undefined, sitemap: { path: '/s.xml', limit: 5, include: /blog/ } }), { sitemapPages: ['/blog/x/'] });
  assert.equal(c.sitemap.limit, 5);
  assert.deepEqual(c.pages, [{ name: 'blog_x', path: '/blog/x/', mask: [] }]);
  assert.deepEqual(resolveConfig(raw({ pages: {}, sitemap: '/s.xml' })).pages, []);
  assert.equal(resolveConfig(raw()).sitemap, null);
});

test('default errorPattern matches real error output', () => {
  for (const html of [
    '<br />\n<b>Fatal error</b>:  Uncaught Error: x in <b>/a.php</b> on line <b>3</b><br />',
    '<b>Parse error</b>:  syntax error',
    '<b>Warning</b>:  Undefined variable $x',
    '<b>Notice</b>:  Undefined index',
    '<b>Deprecated</b>:  Function x() is deprecated',
    '<body>\nFatal error: Uncaught Error: x in /a.php:3',
    '<p>There has been a critical error on this website.</p>',
    '<p>Es gab einen kritischen Fehler auf deiner Website.</p>',
  ]) assert.match(html, DEFAULT_ERROR_PATTERN);
});

test('default errorPattern ignores prose about errors', () => {
  for (const html of [
    '<p>A plugin throws a fatal error in the footer.</p>',
    '<p>während ein Plugin einen Fatal Error wirft.</p>',
    '<p>Ein kritischer Fehler fällt nicht immer auf.</p>',
    '<p>Warning: this step deletes data.</p>',
    '<pre><code>&lt;b&gt;Fatal error&lt;/b&gt;: example</code></pre>',
  ]) assert.doesNotMatch(html, DEFAULT_ERROR_PATTERN);
});

test('errorPattern null disables', () => {
  assert.equal(resolveConfig(raw({ errorPattern: null })).errorPattern, null);
});

for (const [label, bad, msg] of [
  ['non-object', null, /must be an object/],
  ['no targets', { pages: { a: '/' } }, /"targets"/],
  ['bad target url', raw({ targets: { a: 'not a url' } }), /not a valid URL/],
  ['ftp target', raw({ targets: { a: 'ftp://x' } }), /must be http/],
  ['no pages', raw({ pages: {} }), /"pages"/],
  ['unsafe page name', raw({ pages: { '../evil': '/' } }), /page name/],
  ['page without path', raw({ pages: { a: { mask: [] } } }), /page "a"/],
  ['unknown device', raw({ viewports: { x: { device: 'Nokia 3310' } } }), /unknown Playwright device/],
  ['readyWhen string', raw({ readyWhen: '.ready' }), /"readyWhen"/],
  ['errorPattern string', raw({ errorPattern: 'Fatal' }), /"errorPattern"/],
  ['ratio > 1', raw({ maxDiffPixelRatio: 5 }), /maxDiffPixelRatio/],
  ['mask object', raw({ mask: { a: 1 } }), /"?mask"? must be/],
  ['no pages, no sitemap', raw({ pages: undefined }), /"pages"/],
  ['sitemap full URL', raw({ sitemap: 'https://x/sitemap.xml' }), /"sitemap" must be a path/],
  ['sitemap limit 0', raw({ sitemap: { path: '/s.xml', limit: 0 } }), /sitemap\.limit/],
  ['sitemap include string', raw({ sitemap: { path: '/s.xml', include: 'blog' } }), /sitemap\.include/],
]) {
  test(`rejects ${label}`, () => assert.throws(() => resolveConfig(bad), msg));
}

test('rejects bad --url', () => {
  assert.throws(() => resolveConfig(raw(), { url: 'nope' }), /--url is not a valid URL/);
});
