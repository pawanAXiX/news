import { readdir, readFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseDocument } from 'yaml';
import { postSchema, dateSchema } from '../src/lib/schema.mjs';
import { site, topicKeys } from '../src/lib/site.mjs';

export async function walk(root) {
  const result = [];
  for (const item of await readdir(root, { withFileTypes: true })) {
    const path = resolve(root, item.name);
    if (item.isDirectory()) result.push(...await walk(path));
    else if (item.isFile()) result.push(path);
  }
  return result.sort();
}

export function extractFrontmatter(markdown) {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown);
  if (!match) throw new Error('Markdown must start with a YAML frontmatter block');
  const doc = parseDocument(match[1], { uniqueKeys: true });
  if (doc.errors.length) throw new Error(doc.errors.map(error => error.message).join('; '));
  return { data: doc.toJS(), body: markdown.slice(match[0].length) };
}

export async function readPosts(root = resolve('src/content/posts')) {
  const files = (await walk(root)).filter(path => path.endsWith('.md'));
  const issues = [];
  const entries = [];
  const slugs = new Map();
  for (const file of files) {
    const name = relative(root, file);
    try {
      const { data, body } = extractFrontmatter(await readFile(file, 'utf8'));
      const validated = postSchema.safeParse(data);
      if (!validated.success) {
        issues.push(...validated.error.issues.map(issue => `${name}: ${issue.path.join('.') || 'frontmatter'} — ${issue.message}`));
        continue;
      }
      if (slugs.has(validated.data.slug)) {
        issues.push(`${name}: duplicate slug "${validated.data.slug}" (also in ${slugs.get(validated.data.slug)})`);
      } else slugs.set(validated.data.slug, name);
      entries.push({ id: name, data: validated.data, body });
    } catch (error) {
      issues.push(`${name}: ${error.message}`);
    }
  }
  if (issues.length) throw new Error(`Content validation failed:\n- ${issues.join('\n- ')}`);
  return entries;
}

export function checkConfig() {
  const expected = ['technology', 'ai', 'business', 'science-space', 'health', 'sports', 'entertainment-culture', 'world-climate'];
  if (JSON.stringify(topicKeys) !== JSON.stringify(expected)) throw new Error('config/topics.json must contain the eight fixed topic keys in order');
  const pages = ['/', '/about/', '/editorial-policy/', '/corrections/', '/contact/', '/privacy/'];
  for (const path of pages) dateSchema.parse(site.pageUpdated[path]);
  if (Object.keys(site.pageUpdated).length !== pages.length) throw new Error('Unexpected static sitemap route in config/site.json');
  dateSchema.parse(site.topicTemplateUpdated);
  if (site.url !== 'https://news.pawanregmi.com.np') throw new Error('Unexpected canonical site URL');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    checkConfig();
    const entries = await readPosts();
    console.log(`Content OK: ${entries.length} Markdown file(s), ${entries.filter(entry => entry.data.draft).length} draft(s).`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
