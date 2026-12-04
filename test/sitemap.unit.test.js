const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchSitemapPaths } = require('../lib/sitemap');
const { pageName, mergePages } = require('../lib/config');

const index = `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://prod.example/posts.xml</loc></sitemap>
  <sitemap><loc><![CDATA[ https://prod.example/pages.xml ]]></loc></sitemap>
  <sitemap><loc>https://prod.example/sitemap.xml</loc></sitemap>
</sitemapindex>`;
const site = {
  '/sitemap.xml': index,
  '/posts.xml': '<urlset><url><loc>https://prod.example/blog/b/</loc></url><url><loc>https://prod.example/blog/a/</loc></url></urlset>',
  '/pages.xml': '<urlset><url><loc>https://prod.example/</loc></url><url><loc>https://prod.example/list/?x=1&amp;y=2</loc></url></urlset>',
};
const get = async (p) => {
  if (!(p in site)) throw new Error(`404 ${p}`);
  return site[p];
};

test('walks nested index once, rebases onto own origin, sorts, decodes entities', async () => {
  assert.deepEqual(await fetchSitemapPaths({ path: '/sitemap.xml', limit: 50 }, get), ['/', '/blog/a/', '/blog/b/', '/list/?x=1&y=2']);
});

test('include, exclude and limit apply to paths', async () => {
  assert.deepEqual(await fetchSitemapPaths({ path: '/sitemap.xml', limit: 1, include: /^\/blog\// }, get), ['/blog/a/']);
  assert.deepEqual(await fetchSitemapPaths({ path: '/sitemap.xml', limit: 50, exclude: /blog|\?/ }, get), ['/']);
});

test('fetch errors propagate', async () => {
  await assert.rejects(fetchSitemapPaths({ path: '/missing.xml', limit: 5 }, get), /404 \/missing\.xml/);
});

test('pageName is file-safe', () => {
  assert.equal(pageName('/'), 'home');
  assert.equal(pageName('/shop/shirt/'), 'shop_shirt');
  assert.equal(pageName('/list/?x=1&y=2'), 'list_x_1_y_2');
  assert.equal(pageName('/über/'), 'ber');
  assert.equal(pageName(`/${'a'.repeat(300)}/`).length, 100);
});

test('mergePages keeps explicit pages, skips known paths, suffixes clashing names', () => {
  const explicit = [{ name: 'home', path: '/', mask: ['.x'] }, { name: 'a_b', path: '/custom', mask: [] }];
  assert.deepEqual(mergePages(explicit, ['/', '/a/b/', '/a_b/', '/c/']), [
    ...explicit,
    { name: 'a_b-2', path: '/a/b/', mask: [] },
    { name: 'a_b-3', path: '/a_b/', mask: [] },
    { name: 'c', path: '/c/', mask: [] },
  ]);
});
