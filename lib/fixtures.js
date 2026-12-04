const base = require('@playwright/test');
const { loadConfig } = require('./config');

const config = loadConfig();

// Every test fails on JS errors, same-host 5xx responses or server error output — catches breakage screenshots miss.
const test = base.test.extend({
  isolate: [async ({ context }, use, testInfo) => {
    const blocked = new Set();
    if (config.foreignHosts.length) {
      await context.route((url) => config.foreignHosts.includes(url.host), (route) => {
        blocked.add(route.request().url());
        return route.abort('blockedbyclient');
      });
    }
    await use(blocked);
    // Not a failure (usually a data issue in a DB copy), but worth seeing in the report.
    for (const url of blocked) testInfo.annotations.push({ type: 'blocked foreign request', description: url });
  }, { auto: true }],

  health: [async ({ page }, use) => {
    const problems = [];
    const ignored = (text) => config.ignoreConsole.some((p) => (p instanceof RegExp ? p.test(text) : text.includes(p)));
    page.on('pageerror', (e) => problems.push(`JS: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !ignored(m.text())) problems.push(`console: ${m.text()}`);
    });
    page.on('response', (r) => {
      if (r.status() >= 500 && new URL(r.url()).host === new URL(page.url() || r.url()).host) {
        problems.push(`HTTP ${r.status()}: ${r.url()}`);
      }
    });
    if (config.errorPattern) {
      page.on('load', async () => {
        const html = await page.content().catch(() => '');
        const m = html.match(config.errorPattern);
        if (m) problems.push(`Error output on ${page.url()}: ${m[0]}`);
      });
    }
    await use(problems);
    base.expect(problems, 'page health problems').toEqual([]);
  }, { auto: true }],
});

// Freeze lazy images, scroll-triggered reveals, videos and sliders so screenshots are deterministic.
// Requires page.clock.install() before page.goto().
async function settle(page, { readyWhen = config.readyWhen } = {}) {
  await loadAllImages(page);
  await page.evaluate(async () => {
    // Scroll-triggered reveals only fire when their element is seen: half-viewport steps so none is skipped.
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight / 2) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 150));
    }
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise((r) => setTimeout(r, 150));
    window.scrollTo(0, 0);
    // Autoplay videos show a random frame per run: pin them to their first frame.
    await Promise.all([...document.querySelectorAll('video')].map((v) => new Promise((r) => {
      v.autoplay = false;
      v.pause();
      if (v.readyState === 0 || v.currentTime === 0) return r();
      v.addEventListener('seeked', r, { once: true });
      v.currentTime = 0;
      setTimeout(r, 2000);
    })));
  });
  await page.waitForLoadState('networkidle');
  // Scripts that measure once at init (sliders, clamped heights) are wrong when fonts/images arrive later.
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.dispatchEvent(new Event('resize'));
    document.querySelectorAll('.swiper, .swiper-container').forEach((el) => el.swiper?.update());
    await new Promise((r) => setTimeout(r, 300));
  });
  // Site-specific readiness: fails with a timeout here instead of a vague pixel diff.
  if (readyWhen) await page.waitForFunction(readyWhen, null, { timeout: 10_000 });
  // Lazy loaders may have swapped sources meanwhile.
  await loadAllImages(page);
  // Stop the page clock so autoplay sliders cannot advance, then rewind them to slide 1.
  await page.clock.pauseAt(Date.now() + 1000);
  await page.evaluate(() => {
    document.querySelectorAll('.swiper, .swiper-container').forEach((el) => {
      const sw = el.swiper;
      if (!sw) return;
      sw.autoplay?.stop();
      if (sw.params?.loop) sw.slideToLoop(0, 0, false); else sw.slideTo(0, 0, false);
    });
  });
  // Decoding is timer-free, so safe with the paused clock.
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
}

// Let the site's own lazy loader unveil every image (themes often keep .lazyload at opacity 0 until lazysizes
// marks them, so setting src by hand is not enough). Must run while the page clock is running.
async function loadAllImages(page) {
  await page.evaluate(() => {
    document.querySelectorAll('img[loading="lazy"]').forEach((img) => { img.loading = 'eager'; });
    if (window.lazySizes) document.querySelectorAll('img.lazyload').forEach((img) => window.lazySizes.loader.unveil(img));
  });
  await page.waitForFunction(
    () => !(window.lazySizes && document.querySelector('img.lazyload, img.lazyloading')) && [...document.images].every((i) => i.complete),
    null, { timeout: 15_000 },
  );
}

module.exports = { test, expect: base.expect, settle, config };
