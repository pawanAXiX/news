import { execFileSync } from 'node:child_process';
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractFrontmatter } from './check-content.mjs';
import { postSchema } from '../src/lib/schema.mjs';

// A daily run may only add Markdown drafts and update its duplicate-tracking state.
export function dailyChanges(status) {
  const posts = [];
  let seenChanged = false;
  for (const entry of status.split('\0').filter(Boolean)) {
    const code = entry.slice(0, 2);
    const file = entry.slice(3);
    if (code === '??' && /^src\/content\/posts\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(file)) {
      posts.push(file);
    } else if (code === ' M' && file === 'data/seen.json') {
      seenChanged = true;
    } else {
      // Do not echo arbitrary filenames from an unexpected workspace change.
      throw new Error('Unexpected workspace change; refusing to create an automated PR.');
    }
  }
  if (Boolean(posts.length) !== seenChanged) {
    throw new Error('Drafts and data/seen.json must change together.');
  }
  return posts.sort();
}

export async function makePRBody(files, read = file => readFile(file, 'utf8')) {
  const sections = [
    '## Editorial review required',
    'Generated drafts are unpublished. Review every claim, source, rights/independence, and publication date. Set `draft: false` only for approved posts before merging.',
    '## Checks',
    '- Daily generation and its mandatory draft verification: passed\n- `npm run build` (content, Astro build and internal links): passed\n- `npm run test:unit` (unit tests): passed\n- Browser accessibility tests: not run (optional)',
    'AI verification and automated checks do not replace human review.',
  ];
  for (const file of files) {
    const markdown = await read(file);
    const { data } = extractFrontmatter(markdown);
    const post = postSchema.parse(data);
    if (data.draft !== true) throw new Error('Generated posts must explicitly remain drafts.');
    if (file !== `src/content/posts/${post.slug}.md`) throw new Error('Draft filename must match its slug.');
    // Render the complete original Markdown (including all text and source URLs)
    // as inert quoted data, even if it contains a Markdown fence.
    const fence = '~'.repeat(Math.max(3, ...(markdown.match(/~+/g) ?? []).map(s => s.length + 1)));
    sections.push(`## ${file}\n\n${fence}markdown\n${markdown.trimEnd()}\n${fence}`);
  }
  return sections.join('\n\n') + '\n';
}

async function main() {
  const status = execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { encoding: 'utf8' });
  const files = dailyChanges(status);
  if (files.length) {
    const body = await makePRBody(files);
    const runURL = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
    await writeFile(resolve(process.env.RUNNER_TEMP, 'daily-pr.md'), body + `\n[Workflow check results](${runURL})\n`);
  }
  await appendFile(process.env.GITHUB_OUTPUT, `has_posts=${Boolean(files.length)}\ncount=${files.length}\n`);
  console.log(files.length ? `${files.length} new draft(s) ready for editorial review.` : 'No new drafts; no commit or pull request needed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
