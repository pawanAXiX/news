import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkLinks } from '../scripts/check-links.mjs';
import { siteURL } from '../src/lib/site.mjs';

const html = (path, title, content) => `<!doctype html><html lang="en"><head><title>${title}</title><meta name="description" content="${title} description"><link rel="canonical" href="${siteURL(path)}"></head><body>${content}</body></html>`;

test('HTML checker accepts root-relative, relative, absolute, asset and fragment links', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'news-links-'));
  try {
    await mkdir(join(dir, 'about'));
    await writeFile(join(dir, 'asset.css'), '');
    await writeFile(join(dir, 'index.html'), html('/', 'Home', '<a href="/about/#intro">About</a><link href="/asset.css" rel="stylesheet">'));
    await writeFile(join(dir, 'about/index.html'), html('/about/', 'About', '<h1 id="intro">About</h1><a href="../">Home</a><a href="https://news.pawanregmi.com.np/">Home</a>'));
    await assert.doesNotReject(checkLinks(dir));
    await writeFile(join(dir, 'index.html'), html('/', 'Home', '<a href="/missing/">Missing</a>'));
    await assert.rejects(checkLinks(dir), /broken internal link/);
    await writeFile(join(dir, 'index.html'), html('/', 'Home', '<a href="/about/#not-found">Missing anchor</a>'));
    await assert.rejects(checkLinks(dir), /missing fragment/);
    await writeFile(join(dir, 'index.html'), html('/', 'Home', '<script>alert(1)</script>'));
    await assert.rejects(checkLinks(dir), /unexpected executable client script/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('publication check verifies generated routes, lastmod, RSS and rejects draft leakage', async () => {
  const { checkPublication } = await import('../scripts/check-links.mjs');
  const { readPosts } = await import('../scripts/check-content.mjs');
  const { sitemapEntries, publishedEntries, postURL, xmlEscape } = await import('../src/lib/site.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'news-publication-'));
  try {
    const [sample] = await readPosts();
    const draft = { ...sample, data: { ...sample.data, draft: true } };
    const published = { ...sample, id: 'fixture', data: { ...sample.data, slug: 'publication-fixture', draft: false } };
    const entries = [draft, published];
    const sitemap = sitemapEntries(publishedEntries(entries));
    const htmlFiles = [...sitemap.map(({ path }) => path === '/' ? 'index.html' : path.slice(1) + 'index.html'), '404.html'];
    const articleDir = join(dir, postURL(published).slice(1));
    await mkdir(articleDir, { recursive: true });
    const articleSchema = { '@type': 'BlogPosting', url: siteURL(postURL(published)), datePublished: published.data.date, dateModified: published.data.updated };
    await writeFile(join(articleDir, 'index.html'), html(postURL(published), 'Publication fixture',
      `<script type="application/ld+json">${JSON.stringify(articleSchema)}</script><script type="application/ld+json">{"@type":"BreadcrumbList"}</script>`));
    await writeFile(join(dir, 'robots.txt'), `Sitemap: ${siteURL('/sitemap.xml')}\n`);
    await writeFile(join(dir, 'sitemap.xml'), '<urlset>' + sitemap.map(({ path, lastmod }) => `<url><loc>${xmlEscape(siteURL(path))}</loc><lastmod>${lastmod}</lastmod></url>`).join('') + '</urlset>');
    const rss = `<rss><channel><item><guid isPermaLink="true">${siteURL(postURL(published))}</guid></item></channel></rss>`;
    await writeFile(join(dir, 'rss.xml'), rss);
    await assert.doesNotReject(checkPublication(dir, htmlFiles, entries));
    await writeFile(join(dir, 'rss.xml'), rss.replace('</channel>', `<item><link>${siteURL(postURL(draft))}</link></item></channel>`));
    await assert.rejects(checkPublication(dir, htmlFiles, entries), /Draft leaked/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
