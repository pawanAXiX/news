import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dailyChanges, makePRBody } from '../scripts/daily-pr.mjs';
import { newURLs, waitForDeployment, submitURLs } from '../scripts/indexnow.mjs';
import { stringify } from 'yaml';
// Independent synthetic fixture; removing a real article must not break automation tests.
const fixture = JSON.parse(await readFile(new URL('./fixtures/daily/ai-draft.json', import.meta.url), 'utf8')).post;
const template = {
  title: fixture.title, description: fixture.description, topic: fixture.topic,
  summary: fixture.summary, conclusion: fixture.conclusion,
  date: '2026-12-29', updated: '2026-12-29',
  sources: [
    { name: 'Fixture A', url: 'https://publisher-a.example/news/aurora', date: '2026-12-29' },
    { name: 'Fixture B', url: 'https://publisher-b.example/news/aurora', date: '2026-12-29' },
  ],
};
const post = (slug, draft = false, extra = {}) => `---\n${stringify({ ...template, slug, draft, ...extra })}---\n`;
const host = 'https://news.pawanregmi.com.np';
const article = slug => `${host}/${template.topic}/${slug}/`;
const key = '200f290724f0400481342408ebb2e910';
const keyURL = `${host}/${key}.txt`;
const html = url => `<html><head><link rel="canonical" href="${url}"><meta property="og:type" content="article"></head></html>`;

test('daily changes only accept new draft paths and synchronized seen state', () => {
  assert.deepEqual(dailyChanges(''), []);
  assert.deepEqual(dailyChanges(' M data/seen.json\0?? src/content/posts/a-post.md\0'), ['src/content/posts/a-post.md']);
  assert.throws(() => dailyChanges(' M data/seen.json\0'), /must change together/);
  assert.throws(() => dailyChanges('?? src/content/posts/a-post.md\0'), /must change together/);
  assert.throws(() => dailyChanges(' M src/content/posts/a-post.md\0'), /Unexpected/);
  assert.throws(() => dailyChanges('?? .env\0'), /Unexpected/);
});

test('review PR includes the complete draft and sources, checks and safe fence', async () => {
  const file = 'src/content/posts/a-post.md';
  const markdown = post('a-post', true) + '~~~~\nbody text\n';
  const body = await makePRBody([file], async () => markdown);
  assert.ok(body.includes(markdown.trimEnd()));
  assert.ok(body.includes(template.sources[0].url));
  assert.ok(body.includes('~~~~~markdown'));
  assert.ok(body.includes('npm run build'));
  assert.ok(body.includes('npm run test:unit'));
  assert.ok(body.includes('Browser accessibility tests: not run'));
  await assert.rejects(makePRBody([file], async () => post('a-post')), /remain drafts/);
  await assert.rejects(makePRBody([file], async () => post('other-slug', true)), /filename/);
});

test('IndexNow selects new public URLs only, including draft promotions and URL changes', () => {
  const before = [post('old'), post('draft', true), post('removed'), post('renamed')];
  const after = [post('old', false, { title: 'Corrected title' }), post('draft'), post('new'), post('unpublished', true), post('new-name')];
  assert.deepEqual(newURLs(before, after), ['draft', 'new', 'new-name'].map(article).sort());
  assert.deepEqual(newURLs(after, after), []);
  assert.deepEqual(newURLs([post('old')], [post('old', true)]), []);
});

test('deployment waits for the public key and real canonical article, then succeeds', async () => {
  let tick = 0;
  let waits = 0;
  const url = article('new');
  const fetcher = async (requested, options) => {
    assert.equal(options.redirect, 'manual');
    if (requested === keyURL) return new Response(key);
    if (waits === 0) return new Response(null, { status: 302, headers: { Location: '/' } });
    if (waits === 1) return new Response(html(host + '/')); // Soft 404/placeholder.
    return new Response(html(url));
  };
  await waitForDeployment([url], { fetcher, now: () => tick, pause: async ms => { waits++; tick += ms; }, timeoutMs: 100, intervalMs: 10, log: () => {} });
  assert.equal(waits, 2);
});

test('deployment times out without accepting a wrong key or noindex article', async () => {
  let tick = 0;
  const url = article('new');
  await assert.rejects(waitForDeployment([url], {
    fetcher: async requested => new Response(requested === keyURL ? 'incorrect' : html(url).replace('</head>', '<meta name="robots" content="noindex"></head>')),
    now: () => tick, pause: async ms => { tick += ms; }, timeoutMs: 20, intervalMs: 10, log: () => {},
  }), /Deployment readiness timed out/);
});

test('IndexNow sends only supplied URLs, accepts 200/202 and never submits another host', async () => {
  const urls = [article('new'), article('other')];
  let calls = 0;
  for (const status of [200, 202]) {
    await submitURLs(urls, {
      fetcher: async (endpoint, options) => {
        calls++;
        assert.equal(endpoint, 'https://api.indexnow.org/indexnow');
        assert.equal(options.method, 'POST');
        assert.deepEqual(JSON.parse(options.body), { host: new URL(host).hostname, key, keyLocation: keyURL, urlList: urls });
        return new Response(null, { status });
      }, log: () => {},
    });
  }
  await submitURLs([], { fetcher: () => { throw new Error('Should not submit'); } });
  assert.equal(calls, 2);
  await assert.rejects(submitURLs(['https://example.com/wrong'], { fetcher: () => { throw new Error('Should not submit'); } }), /another host/);
  await assert.rejects(submitURLs(urls, { fetcher: async () => new Response('private response body', { status: 403 }) }), /HTTP 403/);
});

test('key file is present and has exactly the public verification value', async () => {
  assert.equal((await readFile(new URL(`../public/${key}.txt`, import.meta.url), 'utf8')).trim(), key);
});
