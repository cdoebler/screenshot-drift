// Internal: the CLI points Playwright here; users configure screenshot-drift.config.js instead.
const path = require('path');
const { defineConfig } = require('@playwright/test');
const { loadConfig } = require('./lib/config');

const cfg = loadConfig();

module.exports = defineConfig({
  testDir: path.join(__dirname, 'specs'),
  outputDir: path.join(cfg.outDir, 'test-results'),
  // One baseline set per target: content of local and prod differs.
  snapshotPathTemplate: path.join(cfg.outDir, 'baselines', cfg.target, '{projectName}', '{arg}{ext}'),
  // ponytail: serial by default — session/cart state on one site makes parallel runs interfere; raise via "workers"
  workers: cfg.workers,
  retries: cfg.retries,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: path.join(cfg.outDir, 'report') }],
    // Machine-readable result incl. diff image paths, for CI and AI agents.
    ['json', { outputFile: path.join(cfg.outDir, 'results.json') }],
  ],
  use: { trace: 'retain-on-failure', ...cfg.use, baseURL: cfg.baseURL },
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: cfg.maxDiffPixelRatio,
      animations: 'disabled',
      caret: 'hide',
      stylePath: [path.join(__dirname, 'screenshot.css'), ...cfg.css],
    },
  },
  projects: cfg.viewports.map(({ name, use }) => ({ name, use })),
});
