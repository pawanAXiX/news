import { execFileSync } from 'node:child_process';
import { readFile, appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'parse5';
import { extractFrontmatter } from './check-content.mjs';
import { postSchema } from '../src/lib/schema.mjs';
import { siteURL, postURL } from '../src/lib/site.mjs';

const HOST = 'news.pawanregmi.com.np';
const KEY = '200f290724f0400481342408ebb2e910';
const KEY_PATH = `/${KEY}.txt`;
const KEY_LOCATION = `https://${HOST}${KEY_PATH}`;
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX_BATCH = 10_000;

export function publishedURLs(markdowns) {
  const urls = new Set();
  for (const markdown of markdowns) {
    const { data } = extractFrontmatter(markdown);
    const post = postSchema.parse(data);
    if (post.draft !== false) continue;
    const url = siteURL(postURL({ data: post }));
    if (new URL(url).origin !== `https://${HOST}`) throw new Error('Unexpected article origin.');
    if (urls.has(url)) throw new Error('Duplicate published article URL.');
    urls.add(url);
  }
  return urls;
}

export function newURLs(before, after) {
  const previous = publishedURLs(before);
  return [...publishedURLs(after)].filter(url => !previous.has(url)).sort();
}

function commitMarkdowns(sha) {
  if (!/^[a-f0-9]{40}$/.test(sha) || /^0+$/.test(sha)) {
    throw new Error('No valid previous/current commit; cannot determine new URLs safely.');
  }
  const git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const files = git(['ls-tree', '-r', '--name-only', '-z', sha, '--', 'src/content/posts'])
    .split('\0').filter(file => file.endsWith('.md'));
  return files.map(file => git(['show', `${sha}:${file}`]));
}

function canonicalArticle(html, url) {
  const stack = [parse(html)];
  let canonical = false;
  let article = false;
  while (stack.length) {
    const node = stack.pop();
    const attrs = Object.fromEntries((node.attrs ?? []).map(({ name, value }) => [name, value]));
    if (node.tagName === 'link' && attrs.rel === 'canonical' && attrs.href === url) canonical = true;
    if (node.tagName === 'meta' && attrs.property === 'og:type' && attrs.content === 'article') article = true;
    if (node.tagName === 'meta' && attrs.name === 'robots' && /\bnoindex\b/i.test(attrs.content ?? '')) return false;
    stack.push(...(node.childNodes ?? []));
  }
  return canonical && article;
}

async function readiness(url, isKey, fetcher) {
  try {
    const response = await fetcher(url, {
      redirect: 'manual',
      headers: { 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      return `HTTP ${response.status}`;
    }
    const body = await response.text();
    if (isKey) return body.trim() === KEY ? null : 'key file has unexpected contents';
    return canonicalArticle(body, url) ? null : 'HTTP 200 but not the expected indexable article';
  } catch {
    return 'network or response error';
  }
}

export async function waitForDeployment(urls, {
  fetcher = fetch, now = Date.now, pause = ms => new Promise(r => setTimeout(r, ms)),
  timeoutMs = 30 * 60_000, intervalMs = 30_000, log = console.log,
} = {}) {
  const deadline = now() + timeoutMs;
  const pending = new Map([[KEY_LOCATION, 'not checked'], ...urls.map(url => [url, 'not checked'])]);
  while (pending.size) {
    const keys = [...pending.keys()];
    // Check small batches in parallel, with a deadline and per-request timeout.
    for (let i = 0; i < keys.length && now() < deadline; i += 10) {
      await Promise.all(keys.slice(i, i + 10).map(async url => {
        const result = await readiness(url, url === KEY_LOCATION, fetcher);
        if (result === null) pending.delete(url);
        else pending.set(url, result);
      }));
    }
    if (!pending.size) return;
    if (now() >= deadline) break;
    log(`Waiting for deployment: ${pending.size} article/key check(s) pending.`);
    await pause(Math.min(intervalMs, deadline - now()));
  }
  const details = [...pending].map(([url, reason]) => `${url === KEY_LOCATION ? 'IndexNow key file' : url}: ${reason}`);
  throw new Error(`Deployment readiness timed out:\n${details.join('\n')}`);
}

export async function submitURLs(urls, { fetcher = fetch, log = console.log } = {}) {
  for (let i = 0; i < urls.length; i += MAX_BATCH) {
    const urlList = urls.slice(i, i + MAX_BATCH);
    if (urlList.some(url => new URL(url).origin !== `https://${HOST}`)) throw new Error('Refusing to submit another host.');
    let response;
    try {
      response = await fetcher(ENDPOINT, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(30_000),
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ host: HOST, key: KEY, keyLocation: KEY_LOCATION, urlList }),
      });
    } catch {
      throw new Error('IndexNow request failed (network error).');
    }
    await response.body?.cancel();
    // Never log the outbound payload or remote response body.
    if (![200, 202].includes(response.status)) throw new Error(`IndexNow rejected the request (HTTP ${response.status}).`);
    log(`IndexNow accepted ${urlList.length} URL(s) (HTTP ${response.status}).`);
  }
}

async function main() {
  const { before, after, created, forced } = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8'));
  if (created) {
    console.log('Initial main branch creation is not a merge; skipping IndexNow.');
    return;
  }
  if (forced) throw new Error('Main was force-pushed; refusing to guess which URLs are new.');
  const urls = newURLs(commitMarkdowns(before), commitMarkdowns(after));
  if (!urls.length) {
    console.log('No newly published article URLs; skipping IndexNow.');
    return;
  }
  console.log(`Found ${urls.length} newly published article URL(s).`);
  await waitForDeployment(urls);
  await submitURLs(urls);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main().catch(async error => {
    console.error(error.message);
    // Only bounded diagnostic text; never include a request payload or response body.
    if (process.env.GITHUB_OUTPUT) {
      await appendFile(process.env.GITHUB_OUTPUT, 'error=' + error.message.replace(/[\r\n]+/g, ' ').slice(0, 2000) + '\n');
    }
    process.exitCode = 1;
  });
}
