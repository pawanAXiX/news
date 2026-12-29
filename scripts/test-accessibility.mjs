import { createServer } from 'node:http';
import { existsSync, createReadStream } from 'node:fs';
import { cp, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, extname, sep } from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { stringify } from 'yaml';
import { walk, readPosts } from './check-content.mjs';
import { htmlPath } from './check-links.mjs';
import { PAGE_SIZE } from '../src/lib/site.mjs';

const root = resolve('.');
const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain' };

async function serve(directory) {
  const base = resolve(directory);
  const server = createServer((req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      let file = resolve(base, '.' + path);
      if (file !== base && !file.startsWith(base + sep)) {
        res.writeHead(403).end();
        return;
      }
      if (path.endsWith('/')) file = join(file, 'index.html');
      if (!existsSync(file) || (!extname(file) && !existsSync(join(file, 'index.html')))) {
        file = join(base, '404.html');
        res.statusCode = 404;
      } else if (!extname(file)) file = join(file, 'index.html');
      if (!existsSync(file)) { res.writeHead(404).end(); return; }
      res.setHeader('Content-Type', mime[extname(file)] ?? 'application/octet-stream');
      createReadStream(file).on('error', () => res.end()).pipe(res);
    } catch { res.writeHead(400).end(); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

async function allRoutes(directory) {
  return (await walk(directory)).filter(file => file.endsWith('.html'))
    .map(file => htmlPath(file.slice(directory.length + 1).split(sep).join('/')));
}

async function scan(browser, directory, label, mobileRoutes) {
  const server = await serve(directory);
  const routes = await allRoutes(resolve(directory));
  const failures = [];
  let scanned = 0;
  try {
    for (const scheme of ['light', 'dark']) {
      const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 900 } });
      try {
        const page = await context.newPage();
        for (const route of routes) {
          const response = await page.goto(server.url + route);
          assert.equal(response?.status(), 200, route);
          await page.addScriptTag({ path: axePath });
          const results = await page.evaluate(async runTags => globalThis.axe.run({
            runOnly: { type: 'tag', values: runTags },
          }), tags);
          scanned++;
          for (const violation of results.violations) {
            failures.push(`${label} ${scheme} ${route}: ${violation.id} — ${violation.help}; ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`);
          }
        }
      } finally { await context.close(); }
    }

    for (const scheme of ['light', 'dark']) {
      const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 320, height: 720 }, isMobile: true, deviceScaleFactor: 1, hasTouch: true });
      try {
        const page = await context.newPage();
        for (const route of mobileRoutes) {
          await page.goto(server.url + route);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
          assert.equal(overflow, false, `${label} ${scheme} ${route}: horizontal overflow at 320px`);
          await page.addScriptTag({ path: axePath });
          const result = await page.evaluate(async runTags => globalThis.axe.run({ runOnly: { type: 'tag', values: runTags } }), tags);
          scanned++;
          for (const violation of result.violations) failures.push(`${label} mobile ${scheme} ${route}: ${violation.id} — ${violation.help}`);
        }
      } finally { await context.close(); }
    }

    const page = await browser.newPage();
    try {
      await page.goto(server.url + '/');
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(':focus').textContent(), 'Skip to content', 'Skip link should be first in tab order');
      await page.keyboard.press('Enter');
      assert.equal(await page.locator(':focus').getAttribute('id'), 'main-content', 'Skip link should focus main content');
    } finally { await page.close(); }
    assert.deepEqual(failures, [], failures.join('\n'));
    console.log(`axe: ${label}: ${scanned} scans passed; keyboard skip-link and 320px layout passed.`);
  } finally { await server.close(); }
}

async function createPublishedFixture() {
  const directory = await mkdtemp(join(tmpdir(), 'news-axe-fixture-'));
  try {
    for (const name of ['src', 'config', 'scripts', 'public', 'astro.config.mjs', 'package.json', 'tsconfig.json']) {
      await cp(join(root, name), join(directory, name), { recursive: true });
    }
    // The fixture uses the original installed dependencies without changing the production project.
    await symlink(join(root, 'node_modules'), join(directory, 'node_modules'), 'junction');
    const [sample] = await readPosts();
    assert.ok(sample, 'At least one sample post is required for the test fixture');
    const fixture = (i, topic) => ({
      ...sample.data,
      title: `Test fixture ${topic} ${i + 1}`,
      description: `Accessibility test fixture ${topic} ${i + 1} — not for publication.`,
      slug: `test-fixture-${topic}-${i + 1}`,
      topic,
      draft: false,
    });
    for (const [topic, count] of [['ai', PAGE_SIZE + 1], ['science-space', 1]]) {
      for (let i = 0; i < count; i++) {
        const data = fixture(i, topic);
        await writeFile(join(directory, 'src/content/posts', data.slug + '.md'), `---\n${stringify(data)}---\n\n## Fixture details\n\nThis content is only used in the accessibility test.\n`);
      }
    }
    const result = process.env.npm_execpath
      ? spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], { cwd: directory, stdio: 'inherit' })
      : spawnSync('npm', ['run', 'build'], { cwd: directory, stdio: 'inherit' });
    assert.equal(result.status, 0, 'Published fixture build failed');
    const dist = join(directory, 'dist');
    assert.ok(existsSync(join(dist, 'ai/page/2/index.html')), 'Pagination fixture missing');
    assert.ok(existsSync(join(dist, 'ai/test-fixture-ai-1/index.html')), 'Article fixture missing');
    return { directory, dist };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

let browser;
let fixture;
try {
  const production = join(root, 'dist');
  assert.ok(existsSync(join(production, 'index.html')), 'Build the site with npm run build before running axe tests');
  browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
  await scan(browser, production, 'production', ['/', '/about/', '/404.html']);
  fixture = await createPublishedFixture();
  await scan(browser, fixture.dist, 'published fixture', ['/', '/ai/', '/ai/page/2/', '/ai/test-fixture-ai-1/', '/404.html']);
  console.log('Accessibility tests passed. Manual WCAG review is still required.');
} finally {
  if (browser) await browser.close();
  if (fixture) await rm(fixture.directory, { recursive: true, force: true });
}
