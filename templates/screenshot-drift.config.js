// screenshot-drift configuration. Docs: https://www.npmjs.com/package/screenshot-drift
module.exports = {
  // Environments to compare. Each gets its own baseline. Requests to the *other* targets' hosts are blocked.
  targets: {
    local: 'http://localhost:8080',
    prod: 'https://www.example.com',
  },
  // defaultTarget: 'local',

  // Pages to screenshot: name (used as file name) → path, or { path, mask: ['.selector'] }.
  pages: {
    home: '/',
    // contact: { path: '/contact/', mask: ['.captcha'] },
  },

  // Optional: add pages from the target's sitemap (indexes are followed). Explicit pages win; "pages" may then be empty.
  // sitemap: { path: '/sitemap.xml', limit: 50, include: /\/(blog|shop)\//, exclude: /\/page\/\d+\// },

  // Selectors masked on every page: content that changes between runs regardless of your change.
  mask: [],

  // Default: desktop 1440×900 + Pixel 7. Keys: Playwright "device" name and/or any Playwright "use" option.
  // viewports: { desktop: { device: 'Desktop Chrome', viewport: { width: 1440, height: 900 } } },

  // Optional: page function that must return true before the screenshot, e.g. scroll reveals finished.
  // readyWhen: () => [...document.querySelectorAll('.reveal')].every((el) => el.classList.contains('is-visible')),

  // Playwright "use" options for all viewports.
  // use: { locale: 'de-DE', timezoneId: 'Europe/Berlin', ignoreHTTPSErrors: true },

  // Custom functional tests; each file exports ({ test, expect, settle, config }) => { test(...) }.
  // specs: ['./smoke.spec.js'],

  // maxDiffPixelRatio: 0,        // share of pixels allowed to differ; raise for noisy pages, or use mask
  // errorPattern: /Fatal error/i,   // server error text that fails a page; null disables
  // ignoreConsole: ['favicon.ico'], // console errors to ignore (string or RegExp)
  // css: ['./screenshot.css'],      // extra CSS injected only while screenshotting
  // workers: 1, retries: 1, outDir: '.screenshot-drift',
};
