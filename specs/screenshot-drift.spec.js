const fs = require('fs');
const path = require('path');
const api = require('../lib/fixtures');
const { imageDiff } = require('../lib/imagediff');

const { test, expect, settle, config } = api;

// Same CSS toHaveScreenshot injects (playwright.config.js stylePath), so the attached "actual" matches what was compared.
const screenshotCss = () => [path.join(__dirname, '..', 'screenshot.css'), ...config.css].map((f) => fs.readFileSync(f, 'utf8')).join('\n');

for (const { name, path: urlPath, mask } of config.pages) {
  test(`visual: ${name}`, async ({ page }, testInfo) => {
    await page.clock.install();
    const res = await page.goto(urlPath);
    expect(res.status(), `HTTP status of ${urlPath}`).toBeLessThan(400);
    await settle(page);
    const selectors = [...config.mask, ...mask];
    const options = { fullPage: true, mask: selectors.length ? [page.locator(selectors.join(', '))] : [] };
    await expect(page).toHaveScreenshot(`${name}.png`, options);
    // Playwright attaches images only on failure. "-expected"/"-actual"/"-diff" names make the HTML report show
    // its image tabs for passing pages too (Slider needs the diff), so changes below maxDiffPixelRatio stay visible.
    if (testInfo.config.updateSnapshots === 'all' || testInfo.config.updateSnapshots === 'changed') return;
    const expected = testInfo.snapshotPath(`${name}.png`, { kind: 'screenshot' });
    // Files, not bodies: the JSON reporter would inline the PNGs as base64 into results.json.
    const actual = testInfo.outputPath(`${name}-actual.png`);
    await page.screenshot({ ...options, path: actual, animations: 'disabled', caret: 'hide', style: screenshotCss() });
    const diff = imageDiff(fs.readFileSync(expected), fs.readFileSync(actual));
    fs.writeFileSync(testInfo.outputPath(`${name}-diff.png`), diff.png);
    if (diff.changed) testInfo.annotations.push({ type: 'changed pixels below tolerance', description: String(diff.changed) });
    await testInfo.attach(`${name}-expected.png`, { path: expected, contentType: 'image/png' });
    await testInfo.attach(`${name}-actual.png`, { path: actual, contentType: 'image/png' });
    await testInfo.attach(`${name}-diff.png`, { path: testInfo.outputPath(`${name}-diff.png`), contentType: 'image/png' });
  });
}

// User specs export a function instead of importing screenshot-drift: works the same for local, global and npx installs.
for (const file of config.specs) {
  const register = require(file);
  if (typeof register !== 'function') throw new Error(`${file} must export a function ({ test, expect, settle, config }) => {}`);
  test.describe(path.basename(file), () => register(api));
}
