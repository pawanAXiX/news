import { readFile } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'parse5';
import { readPosts, walk } from './check-content.mjs';
import { site, siteURL, postURL, publishedEntries, sitemapEntries, xmlEscape } from '../src/lib/site.mjs';

function* nodes(node) {
  yield node;
  for (const child of node.childNodes ?? []) yield* nodes(child);
}
const attrs = node => Object.fromEntries((node.attrs ?? []).map(attr => [attr.name, attr.value]));
const textContent = node => node.nodeName === '#text' ? node.value : (node.childNodes ?? []).map(textContent).join('');

export function htmlPath(file) {
  return file === 'index.html' ? '/' : file.endsWith('/index.html') ? '/' + file.slice(0, -'index.html'.length) : '/' + file;
}

export async function checkLinks(dist) {
  const files = (await walk(dist)).map(file => relative(dist, file).split(sep).join('/'));
  const knownFiles = new Set(files);
  const html = files.filter(file => file.endsWith('.html'));
  if (!html.length) throw new Error('No generated HTML found in ' + dist);
  const parsed = new Map();
  const errors = [];
  const titles = new Map();
  const descriptions = new Map();

  for (const file of html) {
    const doc = parse(await readFile(resolve(dist, file), 'utf8'));
    const elements = [...nodes(doc)];
    const ids = new Set(elements.flatMap(node => {
      const { id, name } = attrs(node);
      return [id, node.tagName === 'a' ? name : undefined].filter(Boolean);
    }));
    parsed.set(file, { elements, ids });
  }

  function lookup(url, from) {
    if (url.origin !== site.url) return;
    let pathname;
    try { pathname = decodeURIComponent(url.pathname).replace(/^\/+/, ''); }
    catch { errors.push(`${from}: invalid URL encoding in ${url.href}`); return; }
    const candidates = pathname.endsWith('/') || !pathname
      ? [pathname + 'index.html']
      : [pathname, pathname + '/index.html', pathname + '.html'];
    const found = candidates.find(path => knownFiles.has(path));
    if (!found) {
      errors.push(`${from}: broken internal link ${url.pathname}${url.search}${url.hash}`);
      return;
    }
    if (url.hash && parsed.has(found)) {
      let anchor;
      try { anchor = decodeURIComponent(url.hash.slice(1)).split(':~:text=')[0]; }
      catch { errors.push(`${from}: invalid fragment in ${url.href}`); return; }
      if (anchor && anchor !== 'top' && !parsed.get(found).ids.has(anchor)) {
        errors.push(`${from}: missing fragment #${anchor} in ${found}`);
      }
    }
  }

  for (const [file, { elements }] of parsed) {
    const current = siteURL(htmlPath(file));
    const title = elements.find(node => node.tagName === 'title');
    const description = elements.find(node => node.tagName === 'meta' && attrs(node).name === 'description');
    const canonical = elements.filter(node => node.tagName === 'link' && attrs(node).rel === 'canonical');
    const titleText = title && textContent(title).trim();
    const descriptionText = description && attrs(description).content?.trim();
    for (const [label, value, seen] of [
      ['title', titleText, titles], ['meta description', descriptionText, descriptions],
    ]) {
      if (!value) errors.push(`${file}: missing ${label}`);
      else if (seen.has(value)) errors.push(`${file}: duplicate ${label} with ${seen.get(value)}`);
      else seen.set(value, file);
    }
    if (canonical.length !== 1 || attrs(canonical[0]).href !== current) errors.push(`${file}: expected self canonical ${current}`);
    for (const node of elements) {
      const attr = attrs(node);
      if (node.tagName === 'script' && attr.type !== 'application/ld+json') {
        errors.push(`${file}: unexpected executable client script`);
      }
      if (node.tagName === 'script' && attr.type === 'application/ld+json') {
        try { JSON.parse(textContent(node)); } catch { errors.push(`${file}: invalid JSON-LD`); }
      }
      if (Object.keys(attr).some(name => /^on[a-z]+$/i.test(name))) {
        errors.push(`${file}: unexpected inline event handler`);
      }
      const values = [attr.href, attr.src, attr.poster];
      if (node.tagName === 'meta' && ['og:url', 'og:image'].includes(attr.property)) values.push(attr.content);
      for (const value of values) {
        if (value === undefined || !value.trim()) continue;
        try {
          const url = new URL(value, current);
          if (url.protocol === 'javascript:') errors.push(`${file}: unexpected javascript: URL`);
          else if (['http:', 'https:'].includes(url.protocol)) lookup(url, file);
        } catch { errors.push(`${file}: malformed URL ${value}`); }
      }
    }
  }
  if (errors.length) throw new Error(`Generated HTML validation failed:\n- ${errors.join('\n- ')}`);
  return { files, html };
}

export async function checkPublication(dist, html, entries) {
  const posts = publishedEntries(entries);
  const expected = new Map(sitemapEntries(posts).map(({ path, lastmod }) => [siteURL(path), lastmod]));
  const actual = new Set(html.map(htmlPath).filter(path => path !== '/404.html').map(siteURL));
  const problems = [];
  for (const url of expected.keys()) if (!actual.has(url)) problems.push(`Missing generated page: ${url}`);
  for (const url of actual) if (!expected.has(url)) problems.push(`Unexpected generated page: ${url}`);
  if (!html.includes('404.html')) problems.push('Missing Cloudflare Pages 404.html');
  const sitemap = await readFile(resolve(dist, 'sitemap.xml'), 'utf8');
  const rss = await readFile(resolve(dist, 'rss.xml'), 'utf8');
  const robots = await readFile(resolve(dist, 'robots.txt'), 'utf8');
  const sitemapMatches = [...sitemap.matchAll(/<loc>(.*?)<\/loc><lastmod>(.*?)<\/lastmod>/g)];
  const actualSitemap = new Map(sitemapMatches.map(match => [match[1], match[2]]));
  if (sitemapMatches.length !== expected.size || actualSitemap.size !== expected.size || [...expected].some(([url, date]) => actualSitemap.get(xmlEscape(url)) !== date)) {
    problems.push('Sitemap URLs or lastmod dates do not match the published routes');
  }
  if (!robots.includes(`Sitemap: ${siteURL('/sitemap.xml')}`)) problems.push('robots.txt lacks the sitemap URL');
  if ((rss.match(/<item>/g) ?? []).length !== posts.length || posts.some(post => !rss.includes(`<guid isPermaLink="true">${xmlEscape(siteURL(postURL(post)))}</guid>`))) {
    problems.push('RSS items do not match published posts');
  }
  for (const post of posts) {
    const path = postURL(post);
    const file = resolve(dist, path.slice(1), 'index.html');
    if (!actual.has(siteURL(path))) continue;
    const doc = parse(await readFile(file, 'utf8'));
    const elements = [...nodes(doc)];
    const schemas = elements.filter(node => node.tagName === 'script' &&
      attrs(node).type === 'application/ld+json').map(node => JSON.parse(textContent(node)));
    const article = schemas.find(schema => schema['@type'] === 'BlogPosting');
    const breadcrumb = schemas.find(schema => schema['@type'] === 'BreadcrumbList');
    if (!article || article.url !== siteURL(path) || article.datePublished !== post.data.date ||
        article.dateModified !== post.data.updated || !breadcrumb) {
      problems.push(`Missing or incorrect article/breadcrumb structured data: ${path}`);
    }
  }
  for (const draft of entries.filter(entry => entry.data.draft)) {
    const url = siteURL(postURL(draft));
    if (actual.has(url) || sitemap.includes(url) || rss.includes(url)) problems.push(`Draft leaked: ${url}`);
  }
  if (problems.length) throw new Error(problems.join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const dist = resolve(process.argv[2] ?? 'dist');
    const { html } = await checkLinks(dist);
    await checkPublication(dist, html, await readPosts());
    console.log(`Site OK: ${html.length} HTML page(s); internal links, metadata, sitemap, RSS and draft exclusion verified.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
