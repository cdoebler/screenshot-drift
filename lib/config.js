const path = require('path');
const fs = require('fs');
const { devices } = require('@playwright/test');

const CONFIG_FILE = 'screenshot-drift.config.js';

// WordPress/PHP error output; screenshots can miss it when it lands below the fold or in an AJAX fragment.
// Anchored on PHP's exact format (<b>…</b>: with html_errors, line start without) so prose about errors doesn't match.
const DEFAULT_ERROR_PATTERN = /<b>(Fatal error|Parse error|Warning|Notice|Deprecated)<\/b>:|^(Fatal error|Parse error): |critical error on this website|kritischen Fehler auf (deiner|Ihrer|dieser) Website/m;

const DEFAULT_VIEWPORTS = {
  desktop: { device: 'Desktop Chrome', viewport: { width: 1440, height: 900 } },
  mobile: { device: 'Pixel 7' },
};

const SAFE_NAME = /^[\w.-]+$/;
const MAX_NAME = 100;

function fail(msg) {
  throw new Error(`screenshot-drift config: ${msg}`);
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function parseHttpUrl(value, where) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`${where} is not a valid URL: ${JSON.stringify(value)}`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) fail(`${where} must be http(s): ${value}`);
  return url;
}

function stripWww(host) {
  return host.replace(/^www\./, '');
}

function toArray(v, where) {
  if (v === undefined) return [];
  if (typeof v === 'string') return [v];
  if (!Array.isArray(v)) fail(`${where} must be a string or an array`);
  return v;
}

function resolvePages(pages, hasSitemap) {
  if (pages === undefined && hasSitemap) return [];
  if (!isPlainObject(pages) || !(hasSitemap || Object.keys(pages).length)) fail('"pages" must be a non-empty object { name: path }');
  return Object.entries(pages).map(([name, value]) => {
    if (!SAFE_NAME.test(name)) fail(`page name "${name}" may only contain letters, digits, "_", "-" and "." (used as file name)`);
    const page = typeof value === 'string' ? { path: value } : value;
    if (!isPlainObject(page) || typeof page.path !== 'string') fail(`page "${name}" must be a path string or { path, mask }`);
    return { name, path: page.path, mask: toArray(page.mask, `pages.${name}.mask`) };
  });
}

// "/shop/shirt/?c=red" → "shop_shirt_c_red"; "/" → "home".
function pageName(p) {
  return p.replace(/^\/+|\/+$/g, '').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, MAX_NAME) || 'home';
}

// Explicit pages win; sitemap paths already listed are skipped, name clashes get a numeric suffix.
function mergePages(pages, paths) {
  const names = new Set(pages.map((p) => p.name));
  const known = new Set(pages.map((p) => p.path));
  const extra = [];
  for (const p of paths) {
    if (known.has(p)) continue;
    known.add(p);
    const base = pageName(p);
    let name = base;
    for (let i = 2; names.has(name); i++) name = `${base}-${i}`;
    names.add(name);
    extra.push({ name, path: p, mask: [] });
  }
  return [...pages, ...extra];
}

function resolveSitemap(raw) {
  if (raw === undefined || raw === null) return null;
  const s = typeof raw === 'string' ? { path: raw } : raw;
  if (!isPlainObject(s) || typeof s.path !== 'string' || !s.path.startsWith('/')) {
    fail('"sitemap" must be a path like "/sitemap.xml" or { path, limit, include, exclude }');
  }
  const limit = s.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1) fail('"sitemap.limit" must be a positive integer');
  for (const k of ['include', 'exclude']) {
    if (s[k] !== undefined && !(s[k] instanceof RegExp)) fail(`"sitemap.${k}" must be a RegExp`);
  }
  return { path: s.path, limit, include: s.include, exclude: s.exclude };
}

function resolveViewports(viewports = DEFAULT_VIEWPORTS) {
  if (!isPlainObject(viewports) || !Object.keys(viewports).length) fail('"viewports" must be a non-empty object');
  return Object.entries(viewports).map(([name, { device, ...use } = {}]) => {
    if (!SAFE_NAME.test(name)) fail(`viewport name "${name}" may only contain letters, digits, "_", "-" and "."`);
    if (device && !devices[device]) fail(`viewport "${name}": unknown Playwright device "${device}"`);
    return { name, use: { ...(device ? devices[device] : {}), ...use } };
  });
}

// Pure: raw config object + CLI selection → normalized config. No I/O, so it is unit-testable.
// sitemapPages: paths the CLI already fetched from the sitemap (fetching is async, this is not).
function resolveConfig(raw, { configDir = process.cwd(), target, url, sitemapPages = [] } = {}) {
  if (!isPlainObject(raw)) fail('module.exports must be an object');
  const { targets } = raw;
  if (!isPlainObject(targets) || !Object.keys(targets).length) fail('"targets" must be a non-empty object { name: url }');
  for (const [name, u] of Object.entries(targets)) {
    if (!SAFE_NAME.test(name)) fail(`target name "${name}" may only contain letters, digits, "_", "-" and "."`);
    parseHttpUrl(u, `targets.${name}`);
  }

  let targetName;
  let baseURL;
  if (url) {
    baseURL = parseHttpUrl(url, '--url').origin;
    targetName = new URL(baseURL).host.replace(/:/g, '_');
  } else {
    targetName = target || raw.defaultTarget || Object.keys(targets)[0];
    if (!targets[targetName]) fail(`unknown target "${targetName}". Use one of: ${Object.keys(targets).join(', ')} or --url`);
    baseURL = targets[targetName];
  }

  const ownHost = stripWww(new URL(baseURL).host);
  // Hosts of the *other* targets: requests there get aborted, so a local run can never touch prod
  // (DB copies often contain hardcoded prod URLs).
  const foreignHosts = raw.blockOtherTargets === false ? [] : [...new Set(Object.values(targets)
    .map((u) => stripWww(new URL(u).host))
    .filter((h) => h !== ownHost)
    .flatMap((h) => [h, `www.${h}`]))];

  if (raw.readyWhen !== undefined && typeof raw.readyWhen !== 'function') fail('"readyWhen" must be a function evaluated in the page');
  if (raw.errorPattern !== undefined && raw.errorPattern !== null && !(raw.errorPattern instanceof RegExp)) {
    fail('"errorPattern" must be a RegExp or null');
  }
  const ratio = raw.maxDiffPixelRatio ?? 0;
  if (typeof ratio !== 'number' || ratio < 0 || ratio > 1) fail('"maxDiffPixelRatio" must be a number between 0 and 1');

  const sitemap = resolveSitemap(raw.sitemap);
  const rel = (p) => path.resolve(configDir, p);
  return {
    target: targetName,
    baseURL,
    foreignHosts,
    pages: mergePages(resolvePages(raw.pages, !!sitemap), sitemapPages),
    sitemap,
    viewports: resolveViewports(raw.viewports),
    mask: toArray(raw.mask, 'mask'),
    readyWhen: raw.readyWhen,
    errorPattern: raw.errorPattern === undefined ? DEFAULT_ERROR_PATTERN : raw.errorPattern,
    ignoreConsole: ['ERR_BLOCKED_BY_CLIENT', ...toArray(raw.ignoreConsole instanceof RegExp ? [raw.ignoreConsole] : raw.ignoreConsole, 'ignoreConsole')],
    maxDiffPixelRatio: ratio,
    css: toArray(raw.css, 'css').map(rel),
    specs: toArray(raw.specs, 'specs').map(rel),
    outDir: rel(raw.outDir || '.screenshot-drift'),
    workers: raw.workers ?? 1,
    retries: raw.retries ?? 1,
    use: raw.use || {},
  };
}

function configPath(env = process.env) {
  return path.resolve(env.SCREENSHOT_DRIFT_CONFIG || CONFIG_FILE);
}

function readConfig(env = process.env) {
  const file = configPath(env);
  let raw;
  try {
    raw = require(file);
  } catch (e) {
    if (e.code === 'MODULE_NOT_FOUND' && e.message.includes(file)) fail(`${file} not found. Run "screenshot-drift init" first.`);
    throw e;
  }
  // A file, not the env var itself: a large sitemap would exceed the per-variable size limit (128 KiB on Linux).
  const pagesFile = env.SCREENSHOT_DRIFT_SITEMAP_PAGES;
  const sitemapPages = pagesFile ? JSON.parse(fs.readFileSync(pagesFile, 'utf8')) : [];
  return resolveConfig(raw, { configDir: path.dirname(file), target: env.SCREENSHOT_DRIFT_TARGET, url: env.SCREENSHOT_DRIFT_URL, sitemapPages });
}

let cached;
// Called in the Playwright main process and every worker; the CLI passes the selection via env.
function loadConfig(env = process.env) {
  cached ??= readConfig(env);
  return cached;
}

module.exports = { CONFIG_FILE, DEFAULT_ERROR_PATTERN, resolveConfig, pageName, mergePages, readConfig, loadConfig, configPath };
