const LOC = /<loc>\s*(?:<!\[CDATA\[)?\s*(.*?)\s*(?:\]\]>)?\s*<\/loc>/gs;
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };

const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (e) => ENTITIES[e]);

// Only path + query count: a local DB copy lists prod URLs, the target's own origin is used instead.
function toPath(loc) {
  const u = new URL(decode(loc), 'http://x');
  return u.pathname + u.search;
}

// get(path) → XML text. Injected so the walk is testable without a server.
async function fetchSitemapPaths({ path, limit, include, exclude }, get) {
  const seen = new Set();
  const pages = new Set();
  const walk = async (p) => {
    if (seen.has(p)) return;
    seen.add(p);
    const xml = await get(p);
    const locs = [...xml.matchAll(LOC)].map((m) => toPath(m[1]));
    if (/<sitemapindex[\s>]/.test(xml)) {
      for (const child of locs) await walk(child);
    } else {
      locs.forEach((l) => pages.add(l));
    }
  };
  await walk(path);
  // Sorted so the same subset is picked on every run when "limit" truncates.
  return [...pages]
    .filter((p) => (!include || include.test(p)) && !(exclude && exclude.test(p)))
    .sort()
    .slice(0, limit);
}

// Playwright's request context honours the same TLS/auth/header options as the browser run.
async function loadSitemapPaths({ baseURL, sitemap, use }) {
  const { request } = require('@playwright/test');
  const { ignoreHTTPSErrors, httpCredentials, extraHTTPHeaders } = use;
  const ctx = await request.newContext({ baseURL, ignoreHTTPSErrors, httpCredentials, extraHTTPHeaders });
  try {
    return await fetchSitemapPaths(sitemap, async (p) => {
      const res = await ctx.get(p);
      if (!res.ok()) throw new Error(`screenshot-drift sitemap: GET ${new URL(p, baseURL)} → HTTP ${res.status()}`);
      return res.text();
    });
  } finally {
    await ctx.dispose();
  }
}

module.exports = { fetchSitemapPaths, loadSitemapPaths };
