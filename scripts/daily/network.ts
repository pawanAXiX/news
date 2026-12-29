import { secureURL, sleep, type Fetcher, type Sleep } from './types.ts';
import { Agent, fetch as undiciFetch } from 'undici';

const gdeltAgent = new Agent({ connect: { timeout: 30_000 } });

export const USER_AGENT = 'NewsExplainedDaily/1.0 (+https://news.pawanregmi.com.np/contact/)';
const PRODUCT = 'newsexplaineddaily';
const AI_AGENTS = ['gptbot', 'google-extended', 'claudebot', 'ccbot', 'meta-externalagent', 'bytespider'];
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const NO_AI = /(?:\bnoai\b|\bai-input\s*=\s*no\b|\bai-train\s*=\s*no\b)/i;
export class HttpError extends Error {
  status: number;
  retryAfter: string | null;
  constructor(status: number, retryAfter: string | null = null) {
    super('HTTP ' + status);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
export function errorLabel(error: unknown): string {
  if (error instanceof HttpError) return error.message;
  if (error instanceof Error) {
    const code = (error.cause as { code?: string } | undefined)?.code;
    return code ? `${error.message} (${code})` : error.message;
  }
  return 'Unknown error';
}
export async function readBounded(response: Response, maxBytes: number): Promise<string> {
  const length = Number(response.headers.get('content-length'));
  if (length > maxBytes) {
    await response.body?.cancel();
    throw new Error('Response exceeds size limit');
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new Error('Response exceeds size limit');
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
}

type Rule = { allow: boolean; pattern: string };
type Group = { agents: string[]; rules: Rule[]; delay: number; noAI: boolean };
export type Robots = { groups: Group[]; noAI: boolean };
export function parseRobots(text: string): Robots {
  if (/^\s*<(?:!doctype|html|\?xml)/i.test(text)) throw new Error('Unexpected robots.txt response');
  const groups: Group[] = [];
  let current: Group | undefined;
  let startedRules = false;
  let noAI = false;
  for (const line of text.split(/\r?\n/)) {
    const clean = line.replace(/#.*$/, '').trim();
    const match = /^([^:]+):\s*(.*)$/.exec(clean);
    if (!match) continue;
    const field = match[1].trim().toLowerCase(), value = match[2].trim();
    if (field === 'content-signal' && NO_AI.test(value)) {
      // Treat an explicit AI usage restriction conservatively, including a site-wide one.
      noAI = true;
    }
    if (field === 'user-agent' && value) {
      if (!current || startedRules) {
        current = { agents: [], rules: [], delay: 0, noAI: false };
        groups.push(current);
        startedRules = false;
      }
      current.agents.push(value.toLowerCase());
    } else if (current && ['allow', 'disallow', 'crawl-delay', 'content-signal'].includes(field)) {
      startedRules = true;
      if ((field === 'allow' || field === 'disallow') && (value.startsWith('/') || value === '*')) {
        current.rules.push({ allow: field === 'allow', pattern: value === '*' ? '/' : value });
      } else if (field === 'crawl-delay' && /^[0-9]+(?:\.[0-9]+)?$/.test(value)) {
        current.delay = Math.max(current.delay, Number(value) * 1000);
      } else if (field === 'content-signal' && NO_AI.test(value)) current.noAI = true;
    }
  }
  return { groups, noAI };
}
function standardPath(value: string): string {
  return value.replace(/%([0-9a-f]{2})/gi, (_, octet) => {
    const c = String.fromCharCode(parseInt(octet, 16));
    return /[A-Za-z0-9._~-]/.test(c) ? c : '%' + octet.toUpperCase();
  });
}
function matchingGroups(robots: Robots, agent: string, onlyExplicit = false): Group[] {
  const matches = robots.groups.flatMap(group => group.agents.filter(a =>
    a !== '*' && agent.includes(a)).map(a => ({ group, size: a.length })));
  if (matches.length) {
    const best = Math.max(...matches.map(m => m.size));
    return [...new Set(matches.filter(m => m.size === best).map(m => m.group))];
  }
  return onlyExplicit ? [] : robots.groups.filter(g => g.agents.includes('*'));
}
function evaluate(groups: Group[], target: string): { allowed: boolean; delay: number } {
  let winning: { score: number; allow: boolean } | undefined;
  for (const group of groups) {
    for (const rule of group.rules) {
      const pattern = standardPath(rule.pattern);
      const anchored = pattern.endsWith('$');
      const value = anchored ? pattern.slice(0, -1) : pattern;
      const escaped = value.split('*').map(piece => piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      if (!new RegExp('^' + escaped + (anchored ? '$' : '')).test(target)) continue;
      const score = Buffer.byteLength(value.replace(/\*/g, ''));
      if (!winning || score > winning.score || (score === winning.score && rule.allow)) winning = { score, allow: rule.allow };
    }
  }
  return { allowed: winning?.allow ?? true, delay: Math.max(0, ...groups.map(group => group.delay)) };
}
export function robotsDecision(robots: Robots, url: URL, forAI = false) {
  const path = standardPath(url.pathname + url.search);
  const own = evaluate(matchingGroups(robots, PRODUCT), path);
  if (!own.allowed) return { ...own, reason: 'robots.txt disallows URL' };
  if (forAI && (robots.noAI || AI_AGENTS.some(agent => {
    const groups = matchingGroups(robots, agent, true);
    return groups.some(group => group.noAI) || !evaluate(groups, path).allowed;
  }))) return { allowed: false, delay: own.delay, reason: 'robots.txt AI-use restriction' };
  return { ...own, reason: '' };
}

type Scope = (url: URL) => boolean;
export const endpointScope = (address: string): Scope => {
  const expected = secureURL(address);
  return url => url.origin === expected.origin && url.pathname.replace(/\/$/, '') === expected.pathname.replace(/\/$/, '');
};
export class PoliteClient {
  private robots = new Map<string, Promise<Robots>>();
  private last = new Map<string, number>();
  private blocked = new Set<string>();
  private fetcher: Fetcher;
  private pause: Sleep;
  private minimumDelay: number;
  constructor(fetcher: Fetcher = fetch, pause: Sleep = sleep, minimumDelay = 750) {
    this.fetcher = fetcher;
    this.pause = pause;
    this.minimumDelay = minimumDelay;
  }
  private async raw(url: URL, delay: number): Promise<Response> {
    if (this.blocked.has(url.origin)) throw new Error('Origin rate-limited; skipped for this run');
    if (delay > 15_000) throw new Error('Crawl-delay exceeds run budget; skipped');
    const wait = Math.max(0, (this.last.get(url.origin) ?? 0) + Math.max(delay, this.minimumDelay) - Date.now());
    if (wait) await this.pause(wait);
    this.last.set(url.origin, Date.now());
    const isGdelt = url.origin === 'https://api.gdeltproject.org';
    // Node's built-in fetch may bundle a different Undici dispatcher version.
    // Pair the custom agent with the matching package's fetch implementation.
    const fetcher = isGdelt && this.fetcher === fetch ? undiciFetch as unknown as Fetcher : this.fetcher;
    const response = await fetcher(url.href, {
      method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(isGdelt ? 45_000 : 12_000),
      ...(isGdelt ? { dispatcher: gdeltAgent } : {}),
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/rss+xml, application/atom+xml, application/json, text/xml, application/xml, text/plain, text/html;q=0.8' },
      credentials: 'omit',
    });
    if (response.status === 429 || (response.status === 503 && response.headers.has('retry-after'))) this.blocked.add(url.origin);
    return response;
  }
  private async loadRobots(origin: string): Promise<Robots> {
    let url = secureURL(origin + '/robots.txt');
    for (let hop = 0; hop <= 3; hop++) {
      const response = await this.raw(url, 0);
      if (REDIRECTS.has(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location || hop === 3) throw new Error('Unresolved robots.txt redirect');
        url = secureURL(new URL(location, url).href);
        if (url.origin !== origin) throw new Error('Cross-origin robots.txt redirect denied');
        continue;
      }
      if (response.status === 404 || response.status === 410) {
        await response.body?.cancel();
        return { groups: [], noAI: false };
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('Could not confirm robots.txt: HTTP ' + response.status);
      }
      return parseRobots(await readBounded(response, 512_000));
    }
    throw new Error('Could not verify robots.txt');
  }
  private async rules(url: URL) {
    if (!this.robots.has(url.origin)) this.robots.set(url.origin, this.loadRobots(url.origin).catch(error => { this.robots.delete(url.origin); throw error; }));
    return this.robots.get(url.origin)!;
  }
  async get(address: string, scope: Scope, options: { maxBytes?: number; forAI?: boolean } = {}) {
    let url = secureURL(address);
    for (let hop = 0; hop <= 3; hop++) {
      if (!scope(url)) throw new Error('URL is outside the reviewed terms allowlist');
      const rules = await this.rules(url);
      const decision = robotsDecision(rules, url, options.forAI);
      if (!decision.allowed) throw new Error(decision.reason);
      const response = await this.raw(url, decision.delay);
      if (REDIRECTS.has(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location || hop === 3) throw new Error('Unresolved redirect');
        url = secureURL(new URL(location, url).href);
        continue;
      }
      if (!response.ok) {
        const error = new HttpError(response.status, response.headers.get('retry-after'));
        await response.body?.cancel();
        throw error;
      }
      const robotsHeader = response.headers.get('x-robots-tag') ?? '';
      if (options.forAI && (NO_AI.test(robotsHeader) || /\b(?:nosnippet|noarchive)\b/i.test(robotsHeader))) {
        await response.body?.cancel();
        throw new Error('Response restricts AI or text reuse');
      }
      return {
        url: url.href, contentType: response.headers.get('content-type') ?? '',
        text: await readBounded(response, options.maxBytes ?? 1_500_000),
      };
    }
    throw new Error('Too many redirects');
  }
}
