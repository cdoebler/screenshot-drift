// Runs the real CLI + Chromium against a throwaway local site. Needs "npm run setup" once.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const BIN = path.join(__dirname, '..', 'bin', 'screenshot-drift.js');
const DIR = path.join(__dirname, '..', '.tmp', 'e2e');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const site = { color: 'rebeccapurple', script: '', about: true };
const html = () => `<!doctype html><html><head><title>t</title></head><body style="margin:0">
  <div style="height:300px;background:${site.color}"></div>
  <div style="height:2000px">spacer</div>
  <img src="/img.png" loading="lazy" width="50" height="50">
  <img src="https://prod.invalid/tracker.png" width="1" height="1">
  ${site.script}</body></html>`;

function cli(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd: DIR, env: { ...process.env, CI: '1' } });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => resolve({ code, out }));
  });
}

const results = () => JSON.parse(fs.readFileSync(path.join(DIR, '.screenshot-drift', 'results.json'), 'utf8'));
const allTests = (suite) => [...(suite.specs || []).flatMap((s) => s.tests), ...(suite.suites || []).flatMap(allTests)];

test('baseline → pass → visual diff → health failure', async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === '/img.png') return res.end(PNG);
    // Index + child listing prod URLs, like a DB copy would: must be rebased onto the local target.
    if (req.url === '/sitemap.xml') return res.end('<sitemapindex><sitemap><loc>https://prod.invalid/pages.xml</loc></sitemap></sitemapindex>');
    if (req.url === '/pages.xml') {
      return res.end(`<urlset><url><loc>https://prod.invalid/</loc></url>${site.about ? '<url><loc>https://prod.invalid/about/</loc></url>' : ''}</urlset>`);
    }
    res.setHeader('content-type', 'text/html');
    res.end(html());
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const { port } = server.address();

  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, 'screenshot-drift.config.js'), `module.exports = {
    targets: { local: 'http://127.0.0.1:${port}', prod: 'https://prod.invalid' },
    pages: { home: '/' },
    sitemap: '/sitemap.xml',
    viewports: { desktop: { viewport: { width: 800, height: 600 } } },
    retries: 0,
    specs: ['./custom.spec.js'],
  };`);
  fs.writeFileSync(path.join(DIR, 'custom.spec.js'), `module.exports = ({ test, expect }) => {
    test('title', async ({ page }) => { await page.goto('/'); await expect(page).toHaveTitle('t'); });
  };`);

  const baseline = await cli(['baseline']);
  assert.equal(baseline.code, 0, baseline.out);
  assert.ok(fs.existsSync(path.join(DIR, '.screenshot-drift', 'baselines', 'local', 'desktop', 'home.png')));
  assert.ok(fs.existsSync(path.join(DIR, '.screenshot-drift', 'baselines', 'local', 'desktop', 'about.png')), 'sitemap page added');
  assert.match(baseline.out, /2 pages/, '"/" from sitemap deduplicated against explicit home');

  site.about = false;
  const same = await cli(['test']);
  assert.equal(same.code, 0, same.out);
  assert.match(same.out, /2 pages/, 'test keeps the page list fixed at baseline');
  const visual = allTests(results()).find((x) => x.annotations.some((a) => a.type === 'blocked foreign request'));
  assert.ok(visual, 'request to other target host is blocked and annotated');
  assert.ok(allTests(results()).some((x) => x.status === 'expected'), 'custom spec ran');
  const passedImages = visual.results[0].attachments.map((a) => a.name).join();
  assert.match(passedImages, /-expected\.png.*-actual\.png.*-diff\.png/, 'passing visual test attaches images for the report tabs');

  fs.writeFileSync(path.join(DIR, 'empty.config.js'), `module.exports = {
    targets: { local: 'http://127.0.0.1:${port}' },
    sitemap: { path: '/sitemap.xml', include: /nothing-matches/ },
    outDir: '.screenshot-drift-empty',
  };`);
  const noList = await cli(['test', '--config', 'empty.config.js']);
  assert.equal(noList.code, 2, noList.out);
  assert.match(noList.out, /Run "screenshot-drift baseline" first/);
  const empty = await cli(['baseline', '--config', 'empty.config.js']);
  assert.equal(empty.code, 2, empty.out);
  assert.match(empty.out, /gave no pages/);

  site.color = 'tomato';
  const diff = await cli(['test', '-g', 'visual']);
  assert.notEqual(diff.code, 0, 'color change must fail');
  assert.match(diff.out, /toHaveScreenshot/);

  site.color = 'rebeccapurple';
  site.script = '<script>throw new Error("boom")</script>';
  const broken = await cli(['test', '-g', 'title']);
  assert.notEqual(broken.code, 0, 'JS error must fail');
  assert.match(broken.out, /JS: boom/);
});
