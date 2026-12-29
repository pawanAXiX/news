import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { stringify } from 'yaml';
import { postSchema } from '../src/lib/schema.mjs';
import { extractFrontmatter, readPosts, checkConfig } from '../scripts/check-content.mjs';
import { publishedEntries, topicPages, sitemapEntries, PAGE_SIZE } from '../src/lib/site.mjs';

const entries = await readPosts();
const sample = entries[0].data;

test('config and sample drafts are valid', () => {
  checkConfig();
  assert.ok(entries.length >= 2);
  assert.ok(entries.every(entry => postSchema.safeParse(entry.data).success));
});

test('schema rejects unknown topics, invalid dates, missing fields, word counts and incomplete conclusions', () => {
  const invalid = [
    { topic: 'unknown' }, { slug: 'bad slug' }, { updated: '2025-02-30' },
    { updated: '2000-01-01' }, { title: '' }, { description: undefined },
    { summary: 'Too short' }, { summary: 'word '.repeat(151) },
    { conclusion: 'One sentence.' }, { conclusion: 'One. Two. Incomplete' },
    { conclusion: 'One. Two. Three. Four. Five.' }, { sources: [] },
    { sources: [sample.sources[0], sample.sources[0]] },
    { sources: [{ ...sample.sources[0], url: 'javascript:alert(1)' }, sample.sources[1]] },
    { draft: 'false' }, { unexpected: true },
  ];
  for (const patch of invalid) assert.equal(postSchema.safeParse({ ...sample, ...patch }).success, false, JSON.stringify(patch));
});

test('a missing draft flag defaults to private', () => {
  const { draft, ...rest } = sample;
  assert.equal(postSchema.parse(rest).draft, true);
});

test('bad YAML and duplicate YAML keys fail', () => {
  assert.throws(() => extractFrontmatter('no frontmatter'), /frontmatter/);
  assert.throws(() => extractFrontmatter('---\ntitle: first\ntitle: second\n---\n'), /unique|duplicate/i);
});

test('duplicate slugs fail across topics even when both entries are drafts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'news-content-'));
  try {
    await writeFile(join(dir, 'a.md'), `---\n${stringify(sample)}---\n`);
    await writeFile(join(dir, 'b.md'), `---\n${stringify({ ...sample, topic: 'health' })}---\n`);
    await assert.rejects(readPosts(dir), /duplicate slug/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('publication and pagination exclude drafts; topic pages only exist for published topics', () => {
  const drafts = [{ id: 'draft', data: { ...sample, draft: true, topic: 'sports' } }];
  const items = Array.from({ length: PAGE_SIZE + 1 }, (_, i) => ({
    id: String(i), data: { ...sample, slug: `fixture-${i}`, draft: false, topic: 'ai' },
  }));
  const published = publishedEntries([...drafts, ...items]);
  assert.equal(published.length, PAGE_SIZE + 1);
  const pages = topicPages(published);
  assert.deepEqual(pages.map(page => page.path), ['/ai/', '/ai/page/2/']);
  assert.deepEqual(pages.map(page => page.items.length), [PAGE_SIZE, 1]);
  assert.ok(sitemapEntries(published).every(entry => !entry.path.startsWith('/sports/')));
  assert.ok(sitemapEntries(published).some(entry => entry.path === '/ai/fixture-0/' && entry.lastmod === sample.updated));
  assert.equal(topicPages(publishedEntries(drafts)).length, 0);
});
