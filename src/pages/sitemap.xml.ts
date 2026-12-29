import type { APIRoute } from 'astro';
import { getPublishedPosts } from '../lib/posts';
import { sitemapEntries, siteURL, xmlEscape } from '../lib/site.mjs';

export const GET: APIRoute = async () => {
  const entries = sitemapEntries(await getPublishedPosts());
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    entries.map(({ path, lastmod }) =>
      `  <url><loc>${xmlEscape(siteURL(path))}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n') +
    '\n</urlset>\n';
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
