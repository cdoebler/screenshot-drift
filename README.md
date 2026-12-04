# screenshot-drift

Check that a website still **looks** and **works** the same after updates (CMS core, plugins, theme, deps).

- Full-page screenshots of your key pages per viewport, compared to a baseline — **one baseline per environment** (local, staging, prod).
- Every page also fails on **JS errors, console errors, same-host 5xx, and server error output** (PHP/WordPress by default).
- **Deterministic screenshots**: unveils lazy images (native + lazysizes), walks the page for scroll-triggered reveals,
  pins videos to frame 0, resets Swiper sliders, freezes the page clock, disables CSS animations.
- **Environment isolation**: requests to the hosts of your *other* targets are blocked — a local DB copy with hardcoded
  prod URLs can never touch prod. Blocked URLs are listed in the report.
- Optional custom functional tests (Playwright) in the same run.

Built on [Playwright](https://playwright.dev).

## Install

```sh
npm i -D screenshot-drift        # per project (recommended: pins the version for your team)
npm i -g screenshot-drift        # or globally
npx screenshot-drift install     # downloads Chromium once per machine
```

Browsers go to Playwright's shared cache. Set `PLAYWRIGHT_BROWSERS_PATH=0` for both `install` and runs to keep them in `node_modules` instead.

## Quick start

```sh
npx screenshot-drift init                  # writes screenshot-drift.config.js
echo ".screenshot-drift/" >> .gitignore
npx screenshot-drift baseline              # before your change
# … update plugins / deploy …
npx screenshot-drift test                  # after your change
npx screenshot-drift report                # HTML report: diff / actual / expected / side by side / slider (passing pages too)
```

## Workflow

```mermaid
flowchart LR
  A[baseline --target local] --> B[update locally] --> C[test --target local]
  C -- diffs --> D{intended?}
  D -- yes --> A
  D -- no --> F[fix / roll back]
  C -- green --> G[baseline --target prod] --> H[update prod] --> I[test --target prod]
```

## CLI

```
screenshot-drift <command> [--target <name> | --url <url>] [--config <file>] [playwright args...]

init       create screenshot-drift.config.js
install    download Chromium
baseline   take reference screenshots for the target
test       compare against baseline + health checks + custom specs
report     open the HTML report
```

Exit code: `0` all good, `1` differences or failures, `2` usage/config error.
Every other argument goes to Playwright:

```sh
screenshot-drift test --target prod --project=mobile -g "home"
screenshot-drift test --last-failed           # resume: re-run only what failed last time
screenshot-drift baseline -g "visual: home"   # accept one intended change
screenshot-drift test --url https://pr-42.preview.example.com   # ad-hoc URL, baseline named after the host
```

## Config

`screenshot-drift.config.js` (CommonJS):

```js
module.exports = {
  targets: { local: 'http://shop.test', prod: 'https://www.shop.com' },   // required
  pages: {                                                                // required unless sitemap
    home: '/',
    product: { path: '/shop/shirt/', mask: ['.stock-count'] },
  },
  sitemap: { path: '/wp-sitemap.xml', limit: 30, exclude: /\/page\/\d+\// },
  mask: ['.posted-on', '.cart-count'],          // masked on every page
  readyWhen: () => document.querySelectorAll('.reveal:not(.is-visible)').length === 0,
  use: { locale: 'de-DE', timezoneId: 'Europe/Berlin', ignoreHTTPSErrors: true },
  specs: ['./smoke.spec.js'],
};
```

| Key | Default | Purpose |
|---|---|---|
| `targets` | — | `name → base URL`. Each has its own baseline. |
| `defaultTarget` | first target | Used without `--target`. |
| `pages` | — | `name → path` or `{ path, mask }`. Name = screenshot file name. Optional if `sitemap` is set. |
| `sitemap` | — | `'/sitemap.xml'` or `{ path, limit: 50, include, exclude }` (RegExps on the path). Adds the sitemap's pages, see below. |
| `viewports` | `desktop` 1440×900, `mobile` Pixel 7 | `name → { device?, ...Playwright use options }` |
| `mask` | `[]` | Selectors masked on all pages (dates, counters, random content). |
| `readyWhen` | — | Page function; must return true before the screenshot. Timeout = clear error instead of a vague diff. |
| `use` | `{}` | Playwright `use` options for all viewports. |
| `specs` | `[]` | Custom test files, see below. |
| `maxDiffPixelRatio` | `0` | Allowed share of differing pixels, relative to the full page. Anti-aliasing noise is absorbed by Playwright's per-pixel threshold. Prefer `mask` over raising it: on long pages even `0.01` hides a changed paragraph. |
| `errorPattern` | PHP/WP errors | RegExp on page HTML that fails the page; `null` disables. |
| `ignoreConsole` | `[]` | Console errors to ignore (substring or RegExp). |
| `blockOtherTargets` | `true` | Block requests to the other targets' hosts. |
| `css` | `[]` | Extra CSS injected only while screenshotting. |
| `workers` / `retries` | `1` / `1` | Serial by default: carts/sessions on one site interfere in parallel. |
| `outDir` | `.screenshot-drift` | Baselines, report, `results.json`. |

## Sitemap

With `sitemap` set, `baseline` fetches it from the selected target (sitemap indexes are followed) and adds its pages
to `pages`. The resulting list is stored with the baselines in `.screenshot-drift/baselines/<target>/sitemap.json`;
`test` checks exactly that list and does not read the sitemap.

- Only path + query of each `<loc>` are used, on the target's own origin: a local DB copy listing prod URLs still
  screenshots the local site.
- Explicit `pages` win (same path → skipped). Names come from the path: `/shop/shirt/` → `shop_shirt`, `/` → `home`.
- Paths are sorted before `limit` applies, so the same subset is picked every time.
- A page removed after the baseline fails the test (HTTP status); new pages are picked up by the next `baseline`.
  Every `baseline` run re-reads the sitemap, including `baseline -g …`.

Keep the set small: one or two pages per template catch the same regressions as hundreds of posts, and run faster.

## Custom specs

A spec file exports a function, so it works for local, global and `npx` installs alike:

```js
// smoke.spec.js
module.exports = ({ test, expect, settle, config }) => {
  test('checkout renders payment methods', async ({ page }) => {
    await page.goto('/checkout/');
    await expect(page.locator('#payment li').first()).toBeVisible();
  });
};
```

Health checks and host blocking apply to these tests too. For own screenshots call
`await page.clock.install()` before `page.goto()`, then `await settle(page)`.

## Output

```
.screenshot-drift/
├── baselines/<target>/<viewport>/<page>.png
├── baselines/<target>/sitemap.json   # page list fixed at baseline (with "sitemap")
├── report/            # screenshot-drift report
├── results.json       # Playwright JSON: status, errors, attachment paths (diff/actual/expected PNGs)
└── test-results/      # per-test diffs and traces of failures
```

## Using it from an AI agent

No MCP server needed: the CLI is non-interactive, exits non-zero on problems, and writes `results.json` with every
failure message and the paths of `*-diff.png` / `*-actual.png` / `*-expected.png`, which an agent can open directly.
Typical loop: `screenshot-drift test` → read `results.json` → view the diff images → fix or `screenshot-drift baseline -g "<page>"`.

The HTML report shows Playwright's **Copy prompt** button on each failed test. The same text is saved as
`test-results/<test>/error-context.md` (an `error-context` attachment in `results.json`): error message, accessibility
snapshot of the page, test source. It is useful for health failures (JS, console, 5xx, server errors). Two caveats:
it asks to fix *the test*, but the test is screenshot-drift's own; the cause is on the site. For visual diffs it only contains
the pixel count, so give the agent the `*-diff.png` / `*-actual.png` / `*-expected.png` as well.

## Development

```sh
npm run setup      # deps + Chromium into node_modules
npm test           # unit tests + end-to-end run against a throwaway local site
npm run coverage
```

## License

MIT

---

This software was created with the help of [Claude](https://claude.ai) by Anthropic.
