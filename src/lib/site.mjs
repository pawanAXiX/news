import site from '../../config/site.json' with { type: 'json' };
import topics from '../../config/topics.json' with { type: 'json' };

export { site, topics };
export const topicKeys = Object.keys(topics);
export const PAGE_SIZE = 12;
export const siteURL = (path = '/') => new URL(path, site.url).href;
export const topicURL = (topic, page = 1) => page === 1 ? `/${topic}/` : `/${topic}/page/${page}/`;
export const postURL = (post) => `/${post.data.topic}/${post.data.slug}/`;
export const latestDate = (...dates) => dates.filter(Boolean).sort().at(-1);
export const formatDate = (date) => new Intl.DateTimeFormat('en', {
  year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
}).format(new Date(`${date}T00:00:00Z`));
export const xmlEscape = (value) => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[char]);
export const jsonLD = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
export const footerLinks = [
  { name: 'About', href: '/about/' },
  { name: 'Editorial policy', href: '/editorial-policy/' },
  { name: 'Corrections', href: '/corrections/' },
  { name: 'Contact', href: '/contact/' },
  { name: 'Privacy', href: '/privacy/' },
  { name: 'RSS', href: '/rss.xml' },
];

export function publishedEntries(entries) {
  return entries.filter(({ data }) => data.draft === false).sort((a, b) =>
    b.data.date.localeCompare(a.data.date) || a.data.slug.localeCompare(b.data.slug));
}

export function topicPages(posts) {
  return topicKeys.flatMap(topic => {
    const entries = posts.filter(post => post.data.topic === topic);
    const totalPages = Math.ceil(entries.length / PAGE_SIZE);
    return Array.from({ length: totalPages }, (_, index) => {
      const page = index + 1;
      const items = entries.slice(index * PAGE_SIZE, page * PAGE_SIZE);
      return {
        topic, page, totalPages, items, count: entries.length,
        path: topicURL(topic, page),
        lastmod: latestDate(site.topicTemplateUpdated,
          ...entries.map(entry => entry.data.date),
          ...items.map(entry => entry.data.updated)),
      };
    });
  });
}

export function sitemapEntries(posts) {
  return [
    ...Object.entries(site.pageUpdated).map(([path, lastmod]) => ({
      path,
      lastmod: path === '/' ? latestDate(lastmod,
        ...posts.map(post => post.data.date),
        ...posts.slice(0, PAGE_SIZE).map(post => post.data.updated)) : lastmod,
    })),
    ...topicPages(posts).map(({ path, lastmod }) => ({ path, lastmod })),
    ...posts.map(post => ({ path: postURL(post), lastmod: post.data.updated })),
  ];
}
