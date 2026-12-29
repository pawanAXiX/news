# News Explained

Static Astro news-explainer site for **https://news.pawanregmi.com.np**. It has no runtime server or client-side application JavaScript. Light and dark themes follow the visitor's system preference.

## Development

Use Node.js 24 (the exact local/Pages version is in `.nvmrc`):

```sh
nvm use
npm install
npm run dev
```

Commit the generated `package-lock.json` after the first successful install for reproducible deployments.

Build and run the content/link checks:

```sh
npm run build
npm run preview
```

Run all tests (including axe in Chromium):

```sh
npx playwright install chromium
npm test
```

For an existing Chrome installation: `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome npm test`.
The accessibility suite scans generated production routes in light and dark modes, builds an isolated test-only copy with example published posts to exercise articles, topics and pagination, checks mobile layouts at 320px, and verifies the keyboard skip link. Fixtures are created outside the production repository and deleted afterward. Automated tests do not prove complete WCAG 2.2 AA conformance; also test screen readers, zoom/reflow, keyboard navigation and content accessibility manually.

## Content

Add a Markdown file under `src/content/posts/`. Use either quoted or unquoted ISO calendar dates. The frontmatter schema is shared between the standalone pre-build check and Astro's content collection. Slugs must be unique across all topics and drafts, with lowercase hyphenated words. The `summary` must have 80–150 words; the `conclusion` must have 2–4 complete sentences; include at least two distinct HTTP(S) source URLs with their actual publication dates.

Start with either of the example drafts as a template. Both examples remain unpublished.

```yaml
---
title: "An explanatory article title"
slug: unique-article-slug
topic: technology
date: "2026-12-29"
updated: "2026-12-29"
description: "Write a unique, accurate search description."
summary: >-
  Write 80–150 words of factual short information here.
conclusion: >-
  Write two to four complete sentences here.
sources:
  - name: "First source name"
    url: "https://example.com/first"
    date: "2026-12-28"
  - name: "Second source name"
    url: "https://example.com/second"
    date: "2026-12-29"
draft: true
---
```

The snippet is a structural template, not valid publishable content until the placeholder summary, conclusion and sources have been filled in. After human editorial review, explicitly set `draft: false` (omitting the flag defaults to draft). Use the real publication and last-modified dates. A Markdown body is optional; start body headings at level 2, use descriptive links and image alternative text. Do not include scripts. Drafts never enter the generated article routes, active topic navigation, related posts, RSS or sitemap.

Topics are fixed in `config/topics.json`. Listings use 12 posts per page, newest publication date first, and only nonempty published topics are generated. Pages after the first have URLs such as `/technology/page/2/`. Public post URLs use the explicit topic and slug from frontmatter.

## Launch checklist

- Fill in the publisher name, publisher background and contact email in `config/site.json`. Verify the marked privacy-policy details and editorial policies before launch.
- When editing the content of a permanent page, update its date in `config/site.json` (`pageUpdated`); update `topicTemplateUpdated` when the topic listing template substantively changes. The sitemap uses these editorial dates and actual post modification dates, not the build timestamp. The 404 is noindex and excluded.
- Ensure every non-draft article was genuinely human-reviewed before publishing; the displayed AI-assisted note describes that workflow.
- Never put private material in the site repository or static `public/` folder.

## Cloudflare Pages

| Setting | Value |
| --- | --- |
| Framework preset | Astro |
| Production branch | Your chosen production branch |
| Root directory | Repository root |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node.js | `24.22.2` (set `NODE_VERSION` if necessary) |

Connect the Git repository in Cloudflare Pages, set these values, and configure the custom domain `news.pawanregmi.com.np` through the Pages project's Custom domains settings. No Astro Cloudflare adapter, Workers runtime or Pages Functions are required for this static output. Configure DNS as instructed by Cloudflare.

For a manual deployment to an existing Cloudflare Pages project (instead of Git-connected builds):

```sh
nvm use
npm ci
npm run deploy
```

This builds and validates `dist/`, then runs `wrangler pages deploy dist`. Select your existing Pages project if prompted. Do not use `wrangler build` or `wrangler deploy` directly; those target Workers. For a Git-connected Pages project, use the build settings above; no deploy command is needed.

The build fails for invalid frontmatter, duplicate slugs, missing/broken internal HTML links or fragments, unexpected executable scripts, missing or duplicate titles/descriptions, inconsistent canonicals, sitemap/feed inconsistencies or draft routes. External source availability and factual accuracy require editorial review.

## Daily draft generator

This is a separate Node 24 CLI, **not** part of the Astro build, so it has no
effect on site design, performance or deployment.

```sh
npm install
cp .env.example .env   # add your own keys; never commit .env
npm run daily -- --dry-run
npm run daily
```

- `--dry-run` performs the real collection, source checks and AI generation
  and verification, printing accepted Markdown without creating files or
  changing `data/seen.json`. With API keys, it can consume quota or incur costs.
- `npm run daily -- --dry-run --fixtures` uses saved **synthetic** RSS/Atom,
  HTML, HN, GDELT and mocked AI responses. It makes no real network requests
  and never writes production drafts or the seen file.
- `npm run test:daily` runs the generator-specific offline tests.

`config/feeds.json` is the editable list of source permissions, ownership
groups, feed URLs and reviewed article scopes. `config/models.json` contains
provider model IDs. [Source and provider review](docs/daily-sources.md) records
the terms and live-verification limitations; complete a live dry run in a
networked environment before scheduling this tool.

The CLI operates on fresh items (up to 72 hours old) and clusters titles
conservatively using keyword overlap and matching normalized URLs. Google
Trends regions, the GDELT publishing country and configured publisher regions
are geographic **signals**, not measurements of audience size. The initial
score is `5 × eligible publisher ownership groups + 2 × unique regions +
3 × freshness`, where freshness is 0–1 based on the newest timestamp. Up to
eight promising clusters receive permitted, accessible article checks and are
re-ranked by verified independent source count. A discovery service itself is
never a publisher; an article found via discovery is eligible only if its URL
matches a separate reviewed publisher scope. Article publication dates must be
confirmed by the publisher; GDELT observation timestamps are never substituted.

The tool limits article fetching and excludes unusable/short evidence,
same-owner and near-duplicate reporting, paywalls, restricted topics, repeated
stories (existing drafts **and** published posts, plus `data/seen.json`), copied
sentences and eight-word overlap. It sends approved article text as untrusted
data to the models without tools. Generated source IDs are mapped to actual
loaded articles. The first call may decline to draft. The separate second call
checks every title/description/sentence unit, atomic claims, exact evidence
quotes, independence, safety, category, neutrality, disagreements and value.
Local schema validation and copy checks are mandatory; any failure drops the
draft. Only the top two accepted candidates can be saved, with
`draft: true` and a UTC creation date.

No automated classifier or lexical clustering guarantees detection of every
private individual, restricted subject, semantic duplicate, shared reporting
origin, paywall, unsupported inference or rights restriction. **Human
editorial and permissions review remains mandatory**: inspect every claim and
source, confirm independence and originality, and set actual publication and
updated dates before changing a draft to `draft: false`. The initial narrow
publisher allowlist may yield no posts in many runs; that is expected and
preferable to weak or unauthorized evidence. Add only reviewed, suitable
publishers; do not broaden access merely to produce a daily quota.

The generator writes a new Markdown file under `src/content/posts/` with no
overwrite and then atomically replaces `data/seen.json`. Both should be tracked
in Git. It uses a lock (`data/.daily.lock`) for write runs; if a crash leaves a
stale lock, confirm no daily process is running before removing it. The tool
does not publish, commit, push or deploy automatically. A cron job, if desired,
should execute from the repository with Node 24 and the appropriate keys.
