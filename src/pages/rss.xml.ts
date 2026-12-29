import type { APIRoute } from 'astro';
import { getPublishedPosts } from '../lib/posts';
import { site, siteURL, postURL, topics, xmlEscape, latestDate } from '../lib/site.mjs';
export const GET: APIRoute = async () => {
  const posts = await getPublishedPosts();
  const lastBuild = latestDate(site.pageUpdated['/'], ...posts.map(post => post.data.updated));
  const toRFC822 = (date: string) => new Date(`${date}T00:00:00Z`).toUTCString();
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xmlEscape(site.name)}</title>
    <link>${xmlEscape(siteURL('/'))}</link>
    <description>${xmlEscape(site.description)}</description>
    <language>en</language>
    <lastBuildDate>${toRFC822(lastBuild)}</lastBuildDate>
    <atom:link href="${siteURL('/rss.xml')}" rel="self" type="application/rss+xml" />
    ${posts.map(({ data, ...rest }) => {
      const url = siteURL(postURL({ data, ...rest }));
      return `<item><title>${xmlEscape(data.title)}</title><link>${xmlEscape(url)}</link><guid isPermaLink="true">${xmlEscape(url)}</guid><pubDate>${toRFC822(data.date)}</pubDate><category>${xmlEscape(topics[data.topic])}</category><description>${xmlEscape(data.summary)}</description></item>`;
    }).join('\n    ')}
  </channel>
</rss>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
