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

Run the unit tests without a browser:

```sh
npm run test:unit
```

Optional full test suite (including axe in Chromium):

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
| Production branch | `main` (required for the automation below) |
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
npm run daily -- --any
```

`--any` allows single-source articles from any approved evidence publisher, tries
stories matching a trending term first, and writes them as `draft: false` with an
"not reviewed by a person" note. Terms, robots.txt, topic blocks, copy checks and
AI claim verification still apply. Preview with `npm run daily -- --any --dry-run`.
The scheduled GitHub workflow does not use this flag.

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

Bing News and Yahoo News are listed as **disabled discovery candidates**:
their feed endpoints and permission for this automated publication workflow
have not been verified. Neither is fetched or counted as evidence.
See the source review for the requirements to enable them.

The publisher list also has explicit reuse categories:

- `adapt-with-credit`: Global Voices (CC BY 3.0), Chrome for Developers and
  Our World in Data (CC BY 4.0 for qualifying text) are configured as evidence,
  subject to runtime access and article checks. Original author, source link,
  licence and adaptation credit are rendered at the top of accepted posts.
  An article without a confirmed byline and date is skipped; Chrome also
  requires its explicit page licence notice.
- `republish-unchanged`: The Conversation and The New Humanitarian are disabled
  discovery candidates; this explainer generator does not republish articles.
- `facts-links-only`: eight Nepal and three tech publishers are disabled
  discovery candidates until automated access permission and feeds are verified.
  They cannot supply full-text AI evidence even if enabled for discovery.
  Android Developers is separately enabled for title/link discovery only.

See [source review](docs/daily-sources.md) for individual terms and verification
limitations. Global Voices is listed for collection but direct live feed and
article verification remains outstanding; run a live dry run before relying
on it. Two independent eligible publishers are normally required, with exceptions
for explicitly marked official sources and the trending-topic fallback below.
This does not guarantee daily posts.

### Daily news coverage

The expanded source list is organized around reader interests (see the
[coverage and permission review](docs/daily-sources.md#expanded-daily-coverage)):

| Interest | Main collection sources | Existing site topic |
| --- | --- | --- |
| Finance, stocks, crypto, commodities, banks | Federal Reserve, SEC, ECB, EIA, USGS, Trends/GDELT | Business |
| Economy | BLS CPI and jobs, BEA, Statistics Canada, central banks | Business |
| Tech, AI, phones, computers, internet | Chrome for Developers, Android Developers (discovery), NSF, NIST, Hacker News and Trends/GDELT | Technology, AI |
| Government, legislation, policies | GOV.UK, SEC, central banks, Statistics Canada, Global Voices | World & Climate, Business where appropriate |
| Environment and nature | NOAA, USGS, EIA, NSF, NASA, Our World in Data | World & Climate |
| Fitness and health research | NIH, NSF, Statistics Canada, Our World in Data, Trends/GDELT | Health |
| Space and Earth | NASA, USGS, NOAA, NSF | Science & Space |
| Popular daily searches | Google Trends, Hacker News, GDELT, Global Voices | Existing relevant topics |

Edit `config/feeds.json` to change the feed list or the single
`discovery.gdelt.query`. GDELT remains title/link discovery only; it does not
provide permission to ingest publishers' articles. The broader query includes
market, device, policy, fitness, health, environment, space, sports and culture
terms. Market news is factual coverage, not a live gold/silver/stock/crypto quote
service; exchange quote redistribution would require its own verified data
provider and licence. Medical, legal or investment advice is not the goal.

The 16 additional entries include 14 evidence feeds, one discovery-only
(Android Developers) and one disabled candidate (CFTC). There are 35 publisher
entries in total, 19 enabled including the previous sources. All newly enabled
feeds have reviewed first-party reuse guidance or an official reader feed;
direct collection from this workspace failed with DNS errors. Run a live dry
run on a networked machine or review the next Actions logs before relying on
them. No new site routes or styles are introduced; the daily cap and human approval stay in force.

An `official: true` evidence publisher may produce a labeled single-source
draft when its article passes all the usual permission, robots, freshness,
content and claim checks. NASA is the only source currently marked. Such drafts
have `singleSource: true`, link to the original, and cannot be published with
one source: add independent corroboration and remove the flag during editorial
review. The trend fallback is the only other single-source draft exception. The per-run summary
counts pre-article-check eligible items and clusters by owner groups; these are
not counts of verified articles. GDELT uses a 30-second connection timeout,
a 45-second total timeout and at most two backoff retries for transient
connection errors, including robots retrieval. Rate-limit responses are not retried.

If no regular draft passes, the generator tries matching Google Trends topics
in feed order using one approved evidence publisher. A trend is a discovery
signal, not evidence: the publisher article must pass the same rights, robots,
freshness, content and claim checks. This fallback writes at most one labeled
single-source draft, and may write none. It does not publish the draft.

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
stale lock, confirm no daily process is running before removing it. The CLI itself does not publish, commit, push or deploy. The GitHub Actions workflow described below runs it and opens a review PR.

## GitHub Actions automation

### One-time setup

1. **Use `main` as the production and default GitHub branch.** The original
   repository used `master`; if that is still the case, rename the branch in
   GitHub (or create `main` from it and change the default branch), then update
   your local tracking branch and Cloudflare Pages production branch. Verify
   the branch at GitHub before changing it. Both workflows are deliberately
   restricted to `main`; scheduled runs on another default branch will not
   generate PRs. Commit these workflow files to the default branch to enable
   scheduling.
2. In the repository's **Settings → Actions → General**, enable GitHub Actions
   and **Allow GitHub Actions to create and approve pull requests**. This
   setting is needed to create PRs; the workflow never approves or merges one.
   Keep default workflow token permissions restricted; the YAML grants the
   specific permissions each job needs. No personal access token is required.
   Enable GitHub Issues in repository settings for failure reporting.
3. In **Settings → Secrets and variables → Actions → Repository secrets**,
   add at least one of these:

   | Secret | Purpose |
   | --- | --- |
   | `GEMINI_API_KEY` | Google Gemini draft writer / verifier |
   | `GROQ_API_KEY` | Groq fallback |
   | `OPENROUTER_API_KEY` | OpenRouter free-model fallback |

   Providers are tried in the order listed, with the model IDs in
   `config/models.json`. Configure all desired fallbacks and verify model
   availability, quotas and billing limits before enabling the schedule.
   Missing keys are skipped locally, but the scheduled job requires at least
   one. Do not put real keys in `.env.example`, Git, workflow YAML, PRs or
   screenshots. The workflow passes these secrets only to the generation step;
   the build and tests do not need them. GitHub provides the short-lived
   `GITHUB_TOKEN` automatically.
4. Confirm the Git-connected Cloudflare Pages setup above builds `main` and
   serves `https://news.pawanregmi.com.np` publicly. Protect `main` using
   GitHub branch rules (require PR review and prevent direct pushes and
   force-pushes), and leave auto-merge disabled. Cloudflare deployment is
   independent of GitHub Actions; no Cloudflare API token is needed here.
5. Run `npm run daily -- --dry-run --fixtures` locally, then a live dry run
   with keys and reviewed sources. In GitHub, select **Actions → Daily news
   drafts → Run workflow → main → Run workflow** to test the real automation.
   This can consume provider quota. Review the logs and any generated PR.

The [GitHub Actions settings documentation](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)
explains the PR permission setting. Organization/enterprise restrictions may
override it.

### Daily scheduling and review

`.github/workflows/daily.yml` runs at **02:15 UTC (08:00 Nepal time)** each
day and supports manual dispatch on `main`. GitHub cron schedules can be
delayed. It uses a concurrency group (no overlapping active daily runs),
a 60-minute job timeout, locked npm dependencies, and official actions pinned
to full commit SHAs. After `npm run daily`, it runs `npm run build` (including
content and internal link checks) and `npm run test:unit`. Playwright/Chromium
accessibility tests are optional and are not run by this workflow.

- **No qualifying posts:** all checks still run. A clean workspace ends
  successfully without a commit or PR.
- **New drafts and passing checks:** only new Markdown draft files and
  `data/seen.json` are committed to a unique
  `automation/daily-<run-id>-<attempt>` branch. The PR targets `main` and
  contains every draft's complete Markdown, source names, URLs and dates, the
  checks that passed, and a link to the Actions run. No direct push to `main`,
  approval, auto-merge or automatic publication is performed.
- **Failure:** a failed generation, build, test or PR operation fails the job.
  Absence of any configured provider key, complete collection outage or complete configured
  provider outage without drafts also fails automation. Individual unavailable
  sources and ordinary editorial rejections remain acceptable; no content is
  preferable to unsafe or insufficiently supported content.

Open the PR and read the text against the original sources, confirm permissions
and source independence, correct anything necessary and set the actual dates.
For each approved article, explicitly change `draft: true` to `draft: false`
on that PR branch. Re-run the build and unit tests on the final proposed
content (the generation checks were run before your review edits). Then merge
the PR manually. Merging drafts unchanged does **not** publish them.

Review/close pending daily PRs promptly. New runs start from the current
`main`, so unmerged drafts are not in its duplicate history. If multiple
review PRs accumulate, check for duplicate stories and reconcile
`data/seen.json` conflicts before merging. If PR creation fails after the
branch was pushed, inspect the branch and either open its PR manually after
checks or delete the unused branch before retrying.

### IndexNow after publication

`.github/workflows/indexnow.yml` reacts to pushes to `main`, including manual
PR merges. It compares all published article URLs from the exact previous
and resulting commits, so it handles merge commits, squash merges, rebase
merges, new posts and previously drafted posts becoming public. It does not
submit unchanged URLs, drafts, deleted articles, topic pages or the entire
sitemap. A change of an article's canonical topic/slug creates a new URL and
that new URL is eligible. Initial creation of the `main` branch is skipped;
force-pushes fail safely because they may rewrite history.

When there are new article URLs, the workflow waits up to 30 minutes,
checking every 30 seconds for HTTP 200 from the public site without following
redirects. It also checks the returned HTML is an indexable article with the
expected canonical URL, and that the public IndexNow key file returns its
correct value. Only after every check passes does it send the new URLs to
`https://api.indexnow.org/indexnow`. HTTP 200 and 202 are accepted per the
[IndexNow protocol](https://www.indexnow.org/documentation); acceptance does
not guarantee indexing. If there are no new URLs, it exits without a request.

The verification file (`public/200f290724f0400481342408ebb2e910.txt`) is copied
by Astro to the site root. It is deliberately public, not an API credential
that needs storing in GitHub Secrets. For a key rotation, change both the
public filename and contents, the key constant in `scripts/indexnow.mjs`,
and the corresponding test, then merge and deploy the change.

### Failures, retries and pausing

Both workflows update the same open GitHub issue, **News automation failure**,
with the failed step, Actions run/attempt link, and available safe diagnostic
details. If no such issue is open, the workflow creates one. Do not rename it
while troubleshooting. Fix the problem and close the issue when resolved.
If permissions prevent issue creation, the workflow still fails and its logs
are available under Actions; enable Issues and check organization restrictions.

- For a daily failure, check source terms-review dates, model configuration,
  quotas, secrets and build/test output. Retry from Actions after fixing.
- For an IndexNow failure, first check the Cloudflare Pages production
  deployment and the actual public article/key URLs. Re-run the **original**
  failed Actions run after fixing the problem; a later unrelated merge has a
  different before/after commit range and will not automatically resubmit
  older URLs. A retry can resend URLs previously accepted by IndexNow.
- To pause generation, go to **Actions → Daily news drafts → … → Disable
  workflow**. To pause IndexNow notifications, disable **Index newly published
  posts** separately. Cancel any active runs if desired. Pausing Actions does
  not pause Cloudflare Pages deployment or publish/unpublish content. Re-enable
  the workflow in the same menu when ready. Merges made while IndexNow is
  disabled are not automatically backfilled.

### Correcting or removing an article

1. Create a branch and edit the relevant Markdown file under
   `src/content/posts/`. Correct the article, its sources and any affected
   summary/description/conclusion. Keep its slug and topic stable to preserve
   the public URL unless a URL change is necessary.
2. For a published correction, set `updated` to the actual modification date,
   retain the original publication date, and add a correction note when
   warranted by the editorial policy. For withdrawal, set `draft: true` or
   delete the Markdown file. Do not remove its record from `data/seen.json`
   unless you intentionally want the generator to consider that story again.
3. Run `npm run build` and `npm run test:unit`, review the result and merge a PR to
   `main`. Cloudflare Pages will rebuild; a withdrawn article disappears from
   public routes, feeds, listings and sitemap. Verify the public URL after
   deployment. A deleted or unpublished URL should return HTTP 404.
4. The automatic IndexNow workflow deliberately submits only newly published
   URLs, not corrections at the same URL or deleted URLs. For those cases,
   use the relevant search engine's webmaster tools or manually notify
   IndexNow if appropriate. Removing content does not guarantee immediate
   removal from search-engine caches or third-party copies.

### Social discovery candidates

`config/feeds.json` has optional Bluesky search and account feeds, Mastodon
trending links, an RSSHub X account feed, and an Apple Newsroom discovery feed. They are
initially disabled: verify each endpoint, robots response and terms for your
intended use before enabling it, and update its terms review date only after
that review. Set `bluesky.accounts` to the exact Bluesky handles you have
verified; an empty list monitors no specific accounts. The keyword queries are configurable.

For RSSHub, configure handles without `@` in `xRssHub.accounts`. The prototype
uses the public `rsshub.app` instance and accepts only fresh links to posts by
the configured account. It does not fetch reposts or replies, log in, or use
cookies. RSSHub reports that its logged-out feed may contain only a few recent
posts and may miss updates. Its own endpoint, robots policy and availability
must be checked; X's terms require prior written permission for scraping. The
prototype does not grant or establish that permission.

The collectors run when `npm run daily` runs. Discovery entries are not AI
sources: they only help match and rank independently eligible publisher stories.
The first ten unmatched, unrestricted leads appear as `[lead]` in the run log;
they are not persisted for later runs. The existing workflow is scheduled once
per day, and does not calculate engagement growth over time. New social sources
do not fetch X or Reddit, and do not themselves provide eligible article text.
Use `npm run daily -- --dry-run` to preview without saving; it may use AI quota.
