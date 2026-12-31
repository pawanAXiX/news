import { z } from 'zod';

export type Log = (message: string) => void;
export type Fetcher = typeof fetch;
export type Sleep = (milliseconds: number) => Promise<void>;
export const sleep: Sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export const DAY = 86_400_000;
export const MAX_CALLS = 20;
export const MAX_POSTS = 2;
export const MAX_AGE = 72 * 60 * 60 * 1000;
export const MAX_EVIDENCE = 4;
export const MAX_CANDIDATES = 8;
export const MAX_EVIDENCE_CHARS = 15_000;

const clean = z.string().trim().min(1).max(500);
export function secureURL(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !url.hostname.includes('.') || /^[\d.]+$/.test(url.hostname) || url.hostname.endsWith('.local')) {
    throw new Error('Only reviewed public HTTPS origins are permitted');
  }
  return url;
}
const https = clean.refine(value => { try { secureURL(value); return true; } catch { return false; } }, 'Require a public HTTPS URL');
const date = z.iso.date();
const approval = z.object({
  enabled: z.boolean(),
  reviewedOn: date,
  termsUrls: z.array(https).min(1),
  permissionNote: clean,
});
const service = approval.extend({ endpoint: https }).strict();
export const publisherSchema = approval.extend({
  name: clean, owner: clean, region: z.string().regex(/^[A-Z]{2}$/).optional(),
  feed: https.optional(), articlePrefixes: z.array(https).max(12),
  mode: z.enum(['discovery', 'evidence']),
  official: z.boolean().optional(),
  reuse: z.enum(['adapt-with-credit', 'republish-unchanged', 'facts-links-only']).optional(),
  authorCredit: z.object({ licenseURL: https, requiredNotice: clean.optional() }).strict().optional(),
  attribution: z.object({ text: clean, url: https }).strict().optional(),
}).strict().superRefine((p, ctx) => {
  if (p.official && p.mode !== 'evidence') ctx.addIssue({ code:'custom', message:'Official single-source eligibility requires evidence mode', path:['official'] });
  if (p.enabled && !p.feed) ctx.addIssue({ code: 'custom', message: 'Enabled publisher requires a reviewed feed URL', path: ['feed'] });
  if (p.mode === 'evidence' && p.reuse && p.reuse !== 'adapt-with-credit') ctx.addIssue({ code: 'custom', message: 'Unchanged republication and facts-only sources cannot provide AI evidence', path: ['mode'] });
  if (p.mode === 'evidence' && p.reuse === 'adapt-with-credit' && !p.authorCredit) ctx.addIssue({ code: 'custom', message: 'Adaptation requires author and license credit', path: ['authorCredit'] });
  if (p.mode === 'evidence' && !p.articlePrefixes.length) ctx.addIssue({ code: 'custom', message: 'Evidence requires reviewed article URL prefixes', path: ['articlePrefixes'] });
  for (const prefix of p.articlePrefixes) {
    try {
      const u = secureURL(prefix);
      if (!u.pathname.endsWith('/') || u.search || u.hash) throw Error();
    } catch { ctx.addIssue({ code: 'custom', message: 'Use an HTTPS path prefix ending in / without query or fragment', path: ['articlePrefixes'] }); }
  }
});
export type Publisher = z.infer<typeof publisherSchema>;
export const feedsSchema = z.object({
  reviewMaxAgeDays: z.number().int().min(1).max(180),
  discovery: z.object({
    trends: service.extend({ regions: z.array(z.enum(['US','GB','DE','FR','IN'])).length(5).refine(r => new Set(r).size === 5) }).strict(),
    hackerNews: service,
    gdelt: service.extend({ query: z.string().trim().min(3).max(250) }).strict(),
    bluesky: service.extend({ queries: z.array(clean).min(1).max(5), accounts:z.array(z.string().regex(/^[a-zA-Z0-9.-]+$/)).max(20).default([]) }).strict().optional(),
    mastodon: service.strict().optional(),
    xRssHub: service.extend({ accounts:z.array(z.string().regex(/^[A-Za-z0-9_]{1,15}$/)).max(20) }).strict().optional(),
  }).strict(),
  publishers: z.array(publisherSchema).max(40),
}).strict().superRefine((config, ctx) => {
  const expected = {
    trends: 'https://trends.google.com/trending/rss',
    hackerNews: 'https://hacker-news.firebaseio.com/v0',
    gdelt: 'https://api.gdeltproject.org/api/v2/doc/doc',
  };
  for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
    if (config.discovery[key].endpoint !== expected[key]) ctx.addIssue({ code: 'custom', message: 'Only the documented discovery endpoint is allowed', path: ['discovery',key,'endpoint'] });
  }
  const social = {bluesky:'https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts',mastodon:'https://mastodon.social/api/v1/trends/links',xRssHub:'https://rsshub.app/twitter/user'} as const;
  for (const key of Object.keys(social) as (keyof typeof social)[]) {
    if (config.discovery[key] && config.discovery[key]!.endpoint !== social[key]) ctx.addIssue({code:'custom',message:'Only the reviewed discovery endpoint is allowed',path:['discovery',key,'endpoint']});
  }
});
export type Feeds = z.infer<typeof feedsSchema>;
const model = (keyEnv: string) => z.object({
  model: z.string().regex(/^[A-Za-z0-9._:/-]{1,120}$/),
  docs: https, keyEnv: z.literal(keyEnv),
}).strict();
export const modelsSchema = z.object({
  reviewedOn: date, gemini: model('GEMINI_API_KEY'), groq: model('GROQ_API_KEY'),
  openrouter: model('OPENROUTER_API_KEY').refine(v => v.model.endsWith(':free'), 'OpenRouter must use a :free model'),
}).strict();
export type Models = z.infer<typeof modelsSchema>;

export type Item = {
  kind: 'trends' | 'hn' | 'gdelt' | 'publisher' | 'social';
  title: string;
  url?: string;
  date?: string; // ISO timestamp; only RSS published dates are usable as source dates
  region?: string;
  publisher?: Publisher;
  excerpt?: string;
  rawDate?: string; // publication date, not observation/update date
};
export type Evidence = {
  id: string; title: string; name: string; owner: string; url: string; date: string;
  text: string; feedText: string; region?: string;
  credit?: { author: string; licenseURL: string };
  attribution?: Publisher['attribution'];
};
export type Cluster = { title: string; items: Item[]; owners: string[]; regions: string[]; freshness: number; score: number };
export const seenSchema = z.object({
  version: z.literal(1),
  stories: z.array(z.object({
    slug: clean, topic: clean, titles: z.array(clean).min(1).max(30),
    urls: z.array(https).min(1).max(30), createdAt: z.iso.datetime(),
  }).strict()),
}).strict();
export type Seen = z.infer<typeof seenSchema>;

export function approved(policy: { enabled: boolean; reviewedOn: string }, now: Date, maxAgeDays: number): boolean {
  const age = now.getTime() - Date.parse(policy.reviewedOn + 'T00:00:00Z');
  return policy.enabled && age >= -DAY && age <= maxAgeDays * DAY;
}
export function logText(value: unknown): string {
  return String(value).normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
}
export function isoDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return;
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) ? new Date(stamp).toISOString() : undefined;
}
export function fresh(date: string | undefined, now: Date): boolean {
  if (!date) return false;
  const age = now.getTime() - Date.parse(date);
  return age >= -5 * 60_000 && age <= MAX_AGE;
}
export function normalizeURL(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return;
  try {
    const url = secureURL(raw.trim());
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    return url.href.length <= 500 ? url.href : undefined;
  } catch { return; }
}
export function prefixAllowed(raw: string, prefixes: string[]): boolean {
  try {
    const url = secureURL(raw);
    // Reject ambiguous encoded separators and traversal segments rather than normalizing them into a permitted prefix.
    if (/%(?:2f|5c|2e|25)/i.test(url.pathname) || url.pathname.includes('\\')) return false;
    return prefixes.some(prefix => {
      const p = secureURL(prefix);
      return url.origin === p.origin && url.pathname.startsWith(p.pathname);
    });
  } catch { return false; }
}
