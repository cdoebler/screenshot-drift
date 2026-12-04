# screenshot-drift

npm CLI wrapping Playwright: full-page screenshot baselines per target + page health checks (JS/console errors, same-host 5xx, server error output). Published name `screenshot-drift` (`site-compare` is taken on npm). Origin: `../gm/tests/e2e`.

## Commands

```sh
npm run setup      # deps + Chromium into node_modules (PLAYWRIGHT_BROWSERS_PATH=0, nothing outside the project)
npm test           # unit + e2e (real Chromium against a throwaway local server), ~15 s
npm run test:unit  # no browser needed
npm run coverage   # must not decrease
npm pack --dry-run # check published files before release
```

Always run with `PLAYWRIGHT_BROWSERS_PATH=0` (the npm scripts set it), otherwise Playwright looks in the global cache.

## Layout

```
bin/screenshot-drift.js        entry; exit 0 ok / 1 failures / 2 usage-config error
lib/cli.js                     parseArgs (pure) + run: own flags --target/--url/--config, everything else → Playwright
lib/config.js                  resolveConfig (pure, all validation, page merge) + readConfig/loadConfig (SCREENSHOT_DRIFT_* env; loadConfig cached)
lib/sitemap.js                 CLI-only: baseline fetches sitemap → baselines/<target>/sitemap.json → SCREENSHOT_DRIFT_SITEMAP_PAGES
lib/fixtures.js                auto fixtures isolate/health, settle(), loadAllImages()
lib/imagediff.js               exact diff PNG for passing pages (report image tabs); pngjs via playwright-core/lib/utilsBundle
playwright.config.js           internal; built from the user config
specs/screenshot-drift.spec.js visual test per page + registers user specs
templates/                     file written by `screenshot-drift init`
```

```mermaid
flowchart LR
  CLI[bin → lib/cli] -- SCREENSHOT_DRIFT_CONFIG/TARGET/URL env --> PW[playwright test --config playwright.config.js]
  PW --> W[workers: specs/screenshot-drift.spec.js → lib/fixtures → loadConfig]
```

## Rules

- Config reaches Playwright workers only via env vars; `loadConfig` runs in the main process and in every worker.
- Async I/O (sitemap) happens in the CLI before Playwright starts, only on `baseline`; workers only read the stored page list. Don't require `lib/sitemap.js` from code workers load: Node's coverage merge counts code a worker loads but never runs as uncovered.
- New config keys: validate in `resolveConfig`, add a unit test in `test/config.unit.test.js`, add to the README table and the template.
- User specs export `({ test, expect, settle, config }) => {}` and never `require('screenshot-drift')`. That keeps global, local and `npx` installs working. Keep it that way.
- Keep gm-specific logic out of the package; site specifics belong in user config (`readyWhen`, `mask`, `css`). Only generic settling stays in `settle()` (lazysizes, native lazy, videos, Swiper, clock).
- Code inside `page.evaluate`/`waitForFunction` runs in the browser and is not counted by Node coverage; the e2e test covers it.
- Temp files for tests go under `.tmp/` (gitignored), never outside the project.
- No MCP server: AI agents use the CLI + `.screenshot-drift/results.json` + diff PNGs (see README). Revisit only if agents need it where no shell is available.
