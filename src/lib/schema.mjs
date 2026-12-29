import { z } from 'zod';
import { topicKeys } from './site.mjs';

export const wordCount = text => text.trim().split(/\s+/u).filter(Boolean).length;
const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
export const sentenceCount = text => Array.from(sentenceSegmenter.segment(text.trim()))
  .filter(({ segment }) => /[.!?]["'’”)]*$/u.test(segment.trim())).length;

const text = z.string().trim().min(1);
const isCalendarDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
export const dateSchema = z.preprocess(value => {
  // YAML frontmatter may represent an unquoted ISO date as a Date object.
  if (value instanceof Date && !Number.isNaN(value.getTime()) &&
      value.toISOString().endsWith('T00:00:00.000Z')) return value.toISOString().slice(0, 10);
  return value;
}, z.string().refine(isCalendarDate, 'Use a real calendar date in YYYY-MM-DD format'));

const sourceURL = text.refine(value => {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}, 'Use an absolute HTTP or HTTPS URL');

export const postSchema = z.object({
  title: text,
  slug: text.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase words separated by hyphens'),
  topic: z.enum(topicKeys),
  date: dateSchema,
  updated: dateSchema,
  description: text,
  summary: text.refine(value => {
    const count = wordCount(value);
    return count >= 80 && count <= 150;
  }, 'Summary must contain 80–150 words'),
  conclusion: text.refine(value => {
    const count = sentenceCount(value);
    const segments = Array.from(sentenceSegmenter.segment(value.trim()));
    return count >= 2 && count <= 4 && count === segments.length;
  }, 'Conclusion must contain 2–4 complete sentences'),
  sources: z.array(z.object({ name: text, url: sourceURL, date: dateSchema, credit: z.object({ author: text.max(500), licenseURL: sourceURL }).strict().optional() }).strict()).min(1),
  singleSource: z.boolean().optional(),
  unreviewed: z.boolean().optional(),
  // Opt-in publication: missing draft flags are treated as drafts.
  draft: z.boolean().default(true),
}).strict().superRefine((data, ctx) => {
  if (data.sources.length < 2 && !(data.singleSource === true && (data.draft || data.unreviewed))) ctx.addIssue({code:'custom',path:['sources'],message:'One source is allowed only when labeled single-source'});
  if (data.singleSource && (data.sources.length !== 1 || !(data.draft || data.unreviewed))) ctx.addIssue({code:'custom',path:['singleSource'],message:'Single-source posts must have one source and stay drafts unless written with --any'});
  if (data.updated < data.date) {
    ctx.addIssue({ code: 'custom', path: ['updated'], message: 'Updated must be on or after publication date' });
  }
  const seen = new Set();
  data.sources.forEach((source, i) => {
    let url;
    try {
      url = new URL(source.url);
      url.hash = '';
    } catch { return; }
    if (seen.has(url.href)) ctx.addIssue({ code: 'custom', path: ['sources', i, 'url'], message: 'Source URLs must be distinct' });
    seen.add(url.href);
  });
});
