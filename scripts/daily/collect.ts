import { SaxesParser } from 'saxes';
import { parse, parseFragment } from 'parse5';
import { type Feeds, type Item, type Publisher, type Evidence, type Log, approved, isoDate, fresh, normalizeURL, prefixAllowed, logText, sleep, MAX_EVIDENCE_CHARS } from './types.ts';
import { PoliteClient, endpointScope, errorLabel } from './network.ts';
import { titleMatches, titleSimilarity } from './story.ts';

type XMLNode = { name: string; attrs: Record<string,string>; parts: (XMLNode | string)[] };
export function parseXML(xml: string): XMLNode {
  const root: XMLNode = { name: '$root', attrs: {}, parts: [] };
  const stack = [root];
  let count = 0;
  const parser = new SaxesParser({ xmlns: false });
  parser.on('doctype', () => { throw new Error('DTD/entity declarations are not allowed in RSS'); });
  parser.on('opentag', tag => {
    if (++count > 20_000 || stack.length > 50) throw new Error('RSS XML complexity limit exceeded');
    const node: XMLNode = { name: tag.name.toLowerCase(), attrs: Object.fromEntries(Object.entries(tag.attributes).map(([key,value]) => [key.toLowerCase(), String(value)])), parts: [] };
    stack.at(-1)!.parts.push(node);
    stack.push(node);
  });
  parser.on('text', text => stack.at(-1)!.parts.push(text));
  parser.on('cdata', text => stack.at(-1)!.parts.push(text));
  parser.on('closetag', () => stack.pop());
  parser.on('error', error => { throw error; });
  parser.write(xml).close();
  if (stack.length !== 1) throw new Error('Invalid RSS XML');
  return root;
}
const children = (node: XMLNode, name?: string) => node.parts.filter((part): part is XMLNode => typeof part !== 'string' && (!name || part.name.split(':').at(-1) === name));
const child = (node: XMLNode, name: string) => children(node, name)[0];
const xmlText = (node?: XMLNode): string => node ? node.parts.map(part => typeof part === 'string' ? part : xmlText(part)).join(' ') : '';
const value = (node: XMLNode, name: string) => xmlText(child(node,name)).trim();
function rssEntries(xml: string): XMLNode[] {
  const root = parseXML(xml);
  const rss = children(root).find(n => n.name === 'rss' || n.name === 'rdf:rdf');
  const channel = rss && child(rss,'channel');
  const atom = child(root, 'feed');
  if (!rss && !atom) throw new Error('Not an RSS or Atom feed');
  return atom ? children(atom,'entry') : [...(channel ? children(channel,'item') : []), ...(rss ? children(rss,'item') : [])];
}
type HtmlNode = { nodeName: string; tagName?: string; value?: string; attrs?: {name:string;value:string}[]; childNodes?: HtmlNode[] };
const attributes = (node: HtmlNode) => Object.fromEntries((node.attrs ?? []).map(a => [a.name.toLowerCase(), a.value]));
const normalizeText = (text: string) => text.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim();
function hidden(node: HtmlNode) {
  const a = attributes(node);
  return ['script','style','template','noscript','svg','iframe','nav','footer','aside','figure','figcaption','blockquote','form','button','header'].includes(node.tagName ?? '') ||
    'hidden' in a || a['aria-hidden'] === 'true' || /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(a.style ?? '');
}
function visibleText(node: HtmlNode): string {
  if (hidden(node)) return '';
  if (node.nodeName === '#text') return node.value ?? '';
  return (node.childNodes ?? []).map(visibleText).join(' ');
}
function* walkHTML(node: HtmlNode, visibleOnly = false): Generator<HtmlNode> {
  if (visibleOnly && hidden(node)) return;
  yield node;
  for (const child of node.childNodes ?? []) yield* walkHTML(child, visibleOnly);
}
export function plainText(raw: string): string {
  return normalizeText(visibleText(parseFragment(raw) as HtmlNode));
}
const string = (v: unknown): v is string => typeof v === 'string';
const safeTitle = (v: unknown) => string(v) ? plainText(v).slice(0, 500) : '';
const feedLink = (node: XMLNode) => {
  const link = children(node,'link').find(n => (!n.attrs.rel || n.attrs.rel === 'alternate') && (n.attrs.href || xmlText(n).trim()));
  return normalizeURL(link?.attrs.href ?? xmlText(link).trim());
};
export function parsePublisher(xml: string, publisher: Publisher, now: Date): Item[] {
  const out: Item[] = [];
  for (const entry of rssEntries(xml).slice(0, 30)) {
    const title = safeTitle(value(entry,'title'));
    const url = feedLink(entry);
    const publication = isoDate(value(entry,'pubdate') || value(entry,'published') || value(entry,'date'));
    const date = publication ?? isoDate(value(entry,'updated'));
    if (!title || !url || !fresh(date, now)) continue;
    // Discovery-only feeds never contribute excerpt text to AI or evidence.
    // Attribution-licensed text must also pass the original article's rights and author checks.
    const excerpt = publisher.mode === 'evidence' && !publisher.authorCredit
      ? plainText(value(entry,'encoded') || value(entry,'content') || value(entry,'description') || value(entry,'summary')) : undefined;
    out.push({ kind:'publisher', title, url, date, rawDate: publication, region: publisher.region, publisher, excerpt });
  }
  return out;
}
export function parseTrends(xml: string, region: string, now: Date): Item[] {
  const out: Item[] = [];
  for (const entry of rssEntries(xml).slice(0, 25)) {
    const title = safeTitle(value(entry,'title'));
    const date = isoDate(value(entry,'pubdate') || value(entry,'published'));
    if (!title || !fresh(date, now)) continue;
    out.push({ kind:'trends', title, date, region });
    for (const news of children(entry,'news_item').slice(0, 5)) {
      const headline = safeTitle(value(news,'news_item_title'));
      const url = normalizeURL(value(news,'news_item_url'));
      if (headline && url) out.push({ kind:'trends', title:headline, url, date, region });
    }
  }
  return out;
}
export function parseXFeed(xml:string, account:string, now:Date):Item[] {
  return rssEntries(xml).slice(0,30).flatMap(entry=>{
    const title=safeTitle(value(entry,'title'));
    const url=feedLink(entry);
    const date=isoDate(value(entry,'pubdate') || value(entry,'published'));
    if(!title || !url || !fresh(date,now)) return [];
    const link=new URL(url);
    // Do not trust an RSS service to supply unrelated URLs or another account.
    if(!['x.com','www.x.com','twitter.com','www.twitter.com'].includes(link.hostname) ||
      !new RegExp(`^/${account}/status/[0-9]+/?$`,'i').test(link.pathname)) return [];
    return [{kind:'social' as const,title,url,date}];
  });
}
export function parseHN(value: unknown, now: Date): Item | undefined {
  if (!value || typeof value !== 'object') return;
  const row = value as Record<string, unknown>;
  if (row.type !== 'story' || row.deleted || row.dead || typeof row.time !== 'number' || !Number.isFinite(row.time)) return;
  const date = isoDate(new Date(Math.max(0, Math.min(row.time * 1000, 8.64e15))).toISOString());
  const title = safeTitle(row.title), url = normalizeURL(row.url);
  if (title && url && fresh(date, now)) return { kind:'hn', title, url, date };
}
const countries: Record<string,string> = { 'united states':'US','united kingdom':'GB','germany':'DE','france':'FR','india':'IN','canada':'CA','australia':'AU','japan':'JP','spain':'ES','italy':'IT','brazil':'BR','south korea':'KR','netherlands':'NL' };
function gdeltDate(raw: unknown) {
  if (typeof raw !== 'string') return;
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(raw);
  return isoDate(m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : raw);
}
export function parseGdelt(value: unknown, now: Date): Item[] {
  if (!value || typeof value !== 'object' || !Array.isArray((value as {articles?: unknown}).articles)) throw new Error('Invalid GDELT article list');
  return (value as {articles: Record<string,unknown>[]}).articles.slice(0,75).flatMap(row => {
    if (!row || typeof row !== 'object') return [];
    const title = safeTitle(row.title), url = normalizeURL(row.url), date = gdeltDate(row.seendate);
    const country = string(row.sourcecountry) ? row.sourcecountry.trim() : '';
    const region = countries[country.toLowerCase()] ?? (/^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : undefined);
    return title && url && fresh(date, now) ? [{kind:'gdelt' as const,title,url,date,region}] : [];
  });
}
export async function collect(config: Feeds, client: PoliteClient, now: Date, log: Log) {
  const items: Item[] = [];
  let succeeded = 0, failed = 0, skipped = 0;
  const run = async (label: string, policy: {enabled:boolean;reviewedOn:string}, task: () => Promise<Item[]>) => {
    if (!approved(policy, now, config.reviewMaxAgeDays)) {
      skipped++; log(`[skip] ${label}: ${policy.enabled ? 'terms review expired or date is too far in the future' : 'disabled'} (reviewed ${policy.reviewedOn})`); return;
    }
    try {
      const result = await task();
      items.push(...result); succeeded++; log(`[ok] ${label}: ${result.length} fresh item(s)`);
    } catch (error) {
      failed++; log(`[source failed] ${label}: ${logText(errorLabel(error))}`);
    }
  };
  const { trends, hackerNews, gdelt } = config.discovery;
  for (const region of trends.regions) await run(`Google Trends (${region})`, trends, async () => {
    const url = new URL(trends.endpoint); url.searchParams.set('geo',region);
    const response = await client.get(url.href, endpointScope(url.href));
    return parseTrends(response.text,region,now);
  });
  await run('Hacker News', hackerNews, async () => {
    const top = hackerNews.endpoint + '/topstories.json';
    const response = await client.get(top,endpointScope(top));
    const ids = JSON.parse(response.text);
    if (!Array.isArray(ids) || !ids.every(id => Number.isSafeInteger(id) && id > 0)) throw new Error('Invalid HN topstories response');
    const out: Item[] = [];
    for (const id of ids.slice(0,15)) {
      const url = hackerNews.endpoint + '/item/' + id + '.json';
      try {
        const row = await client.get(url,endpointScope(url));
        const item = parseHN(JSON.parse(row.text), now);
        if (item) out.push(item);
      } catch (error) { log(`[item failed] Hacker News ${id}: ${logText(errorLabel(error))}`); }
    }
    return out;
  });
  const {bluesky,mastodon,xRssHub}=config.discovery;
  if(xRssHub) for(const account of xRssHub.accounts) await run(`RSSHub X (@${account})`,xRssHub,async()=>{
    const url=`${xRssHub.endpoint}/${account}`;
    const response=await client.get(url,endpointScope(url));
    return parseXFeed(response.text,account,now);
  });
  if(xRssHub && !xRssHub.accounts.length) log('[skip] RSSHub X: no accounts configured');
  if(bluesky) for(const query of bluesky.queries) await run(`Bluesky (${logText(query)})`,bluesky,async()=>{
    const url=new URL(bluesky.endpoint); url.search=new URLSearchParams({q:query,sort:'latest',limit:'25',lang:'en'}).toString();
    const data=JSON.parse((await client.get(url.href,endpointScope(bluesky.endpoint))).text);
    if(!Array.isArray(data.posts)) throw new Error('Invalid Bluesky response');
    return data.posts.slice(0,25).flatMap((post:any)=>{
      const title=safeTitle(post?.record?.text),date=isoDate(post?.record?.createdAt);
      const uri=typeof post?.uri==='string' ? /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(post.uri) : null;
      const link=uri ? normalizeURL(`https://bsky.app/profile/${encodeURIComponent(uri[1])}/post/${encodeURIComponent(uri[2])}`) : undefined;
      return title&&link&&fresh(date,now) ? [{kind:'social' as const,title,url:link,date}] : [];
    });
  });
  if(bluesky) for(const actor of bluesky.accounts) await run(`Bluesky account (${logText(actor)})`,bluesky,async()=>{
    const endpoint='https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed';
    const url=new URL(endpoint); url.search=new URLSearchParams({actor,filter:'posts_no_replies',limit:'25'}).toString();
    const data=JSON.parse((await client.get(url.href,endpointScope(endpoint))).text);
    if(!Array.isArray(data.feed)) throw new Error('Invalid Bluesky author feed');
    return data.feed.slice(0,25).flatMap((entry:any)=>{
      const post=entry?.post;
      // Exclude reposts and replies; only the requested account's own posts count.
      if(entry?.reason || post?.author?.handle?.toLowerCase()!==actor.toLowerCase()) return [];
      const title=safeTitle(post?.record?.text),date=isoDate(post?.record?.createdAt);
      const uri=typeof post?.uri==='string' ? /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(post.uri) : null;
      const link=uri ? normalizeURL(`https://bsky.app/profile/${encodeURIComponent(uri[1])}/post/${encodeURIComponent(uri[2])}`) : undefined;
      return title&&link&&fresh(date,now) ? [{kind:'social' as const,title,url:link,date}] : [];
    });
  });
  if(mastodon) await run('Mastodon trending links',mastodon,async()=>{
    const data=JSON.parse((await client.get(mastodon.endpoint,endpointScope(mastodon.endpoint))).text);
    if(!Array.isArray(data)) throw new Error('Invalid Mastodon response');
    return data.slice(0,30).flatMap((row:any)=>{
      const title=safeTitle(row?.title),url=normalizeURL(row?.url);
      // A trend's observation time is not an article publication date.
      return title&&url ? [{kind:'social' as const,title,url,date:now.toISOString()}] : [];
    });
  });
  for (const publisher of config.publishers) await run(`RSS ${logText(publisher.name)}`, publisher, async () => {
    if (!publisher.feed) throw new Error('No reviewed feed URL');
    const response = await client.get(publisher.feed,endpointScope(publisher.feed),{forAI:publisher.mode==='evidence'});
    return parsePublisher(response.text,publisher,now);
  });
  await run('GDELT Project (https://www.gdeltproject.org/)', gdelt, async () => {
    const url = new URL(gdelt.endpoint);
    url.search = new URLSearchParams({ query:gdelt.query, mode:'artlist', format:'json', timespan:'24h', maxrecords:'75', sort:'datedesc' }).toString();
    for (let attempt=0; ; attempt++) {
      try {
        const response = await client.get(url.href,endpointScope(url.href));
        return parseGdelt(JSON.parse(response.text),now);
      } catch (error) {
        const code = error instanceof Error ? (error.cause as {code?:string}|undefined)?.code : undefined;
        if (attempt >= 2 || !['UND_ERR_CONNECT_TIMEOUT','ETIMEDOUT','ECONNRESET','EAI_AGAIN'].includes(code ?? '')) throw error;
        const delay=1000*2**attempt;
        log(`[retry] GDELT: ${code}; retrying in ${delay}ms`);
        await sleep(delay);
      }
    }
  });
  // A discovery service grants no article rights. Promote a link only when it
  // matches a separately reviewed publisher's exact article scope. Require the
  // publisher page itself to confirm publication date and headline.
  const rssURLs=new Set(items.filter(item=>item.publisher?.mode==='evidence').map(item=>item.url));
  const promoted:Item[]=[];
  for(const item of items) {
    if(item.kind==='publisher'||!item.url||rssURLs.has(item.url)) continue;
    const matches=config.publishers.filter(p=>p.mode==='evidence'&&approved(p,now,config.reviewMaxAgeDays)&&prefixAllowed(item.url!,p.articlePrefixes));
    if(!matches.length||new Set(matches.map(p=>p.owner)).size!==1) continue;
    promoted.push({...item,kind:'publisher',publisher:matches[0],region:matches[0].region,rawDate:undefined,excerpt:undefined});
    rssURLs.add(item.url);
  }
  if(promoted.length) log(`[collect] ${promoted.length} discovery URL(s) matched independently reviewed publisher scopes`);
  items.push(...promoted);
  return { items, succeeded, failed, skipped };
}

const thirdParty = /\b(?:all rights reserved|reprinted with permission|republished (?:from|with)|syndicated (?:from|by)|copyright(?:ed)? material|third.party copyright|associated press|reuters|agence france.presse|copyright holder|provided courtesy of|guest (?:post|article))\b|©/i;
const paywall = /\b(?:subscribe to (?:continue reading|read the (?:full|rest of this) article)|(?:sign in|log in|register) to (?:continue reading|read this article|read the full article)|this (?:article|content) is (?:only )?(?:available to|for) (?:subscribers|members)|unlock this article|already a subscriber|subscription required|access denied|enable javascript to continue)\b/i;
const noAI = /\b(?:noai|nosnippet|noarchive)\b|ai-input\s*=\s*no/i;
function structured(node: HtmlNode): Record<string,unknown>[] {
  const out: Record<string,unknown>[] = [];
  function visit(value: unknown, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 12) return;
    if (Array.isArray(value)) for (const item of value.slice(0,100)) visit(item,depth+1);
    else {
      const row = value as Record<string,unknown>;
      out.push(row);
      if (row['@graph']) visit(row['@graph'],depth+1);
      if (row.hasPart) visit(row.hasPart,depth+1);
    }
  }
  for (const script of walkHTML(node)) {
    if (script.tagName === 'script' && attributes(script).type === 'application/ld+json') {
      try { visit(JSON.parse((script.childNodes ?? []).map(child => child.value ?? '').join(''))); } catch {}
    }
  }
  return out;
}
export function readArticleHTML(html: string, requiredNotice?: string): {text:string; title:string; publication?:string; author?:string; licenses:string[]} {
  const doc = parse(html) as HtmlNode;
  const elements = [...walkHTML(doc)];
  const meta = elements.filter(n => n.tagName === 'meta').map(attributes);
  if (requiredNotice && !elements.some(node =>
    ['p','div','section'].includes(node.tagName ?? '') &&
    normalizeText(visibleText(node)).toLowerCase().includes(requiredNotice.toLowerCase())
  )) throw new Error('Required article license notice is missing');
  if (meta.some(a => /^(robots|googlebot|gptbot|claudebot|copyright|rights)$/i.test(a.name ?? '') && noAI.test(a.content ?? ''))) throw new Error('Article meta tags restrict reuse');
  const ld = structured(doc);
  if (ld.some(row => row.isAccessibleForFree === false || row.isAccessibleForFree === 'false') ||
      elements.some(n => {
        const a = attributes(n);
        return /(?:^|[\s_-])(?:paywall|subscriber-only|subscription-required|premium-content)(?:$|[\s_-])/i.test([a.id,a.class].filter(Boolean).join(' '));
      })) throw new Error('Paywall or restricted-access marker');
  const visible=[...walkHTML(doc,true)];
  const articles=visible.filter(n=>n.tagName==='article');
  const articleNodes=articles.length ? articles : visible.filter(n=>n.tagName==='main'||attributes(n).role==='main');
  const paragraphs = articleNodes.map(node => [...walkHTML(node,true)].filter(n => n.tagName === 'p').map(n => normalizeText(visibleText(n))).filter(p => p.length >= 25).join('\n'));
  const text = paragraphs.sort((a,b) => b.length-a.length)[0] ?? '';
  const titleNode = elements.find(n => n.tagName === 'title');
  const headlineNode=visible.find(n=>n.tagName==='h1');
  const title=normalizeText(headlineNode?visibleText(headlineNode):meta.find(a=>a.property==='og:title')?.content??(titleNode?visibleText(titleNode):''));
  const body=elements.find(n=>n.tagName==='body');
  if (paywall.test(text) || paywall.test(title) || (body && paywall.test(visibleText(body))) || !text || text.length < 350) throw new Error('No substantial, freely accessible article text');
  if (text.length > MAX_EVIDENCE_CHARS) throw new Error('Article exceeds full-evidence length limit');
  if (thirdParty.test(text) || meta.some(a => /^(copyright|rights)$/i.test(a.name ?? '') && thirdParty.test(a.content ?? ''))) throw new Error('Possibly third-party or restricted content');
  const publication = isoDate(meta.find(a => a.property === 'article:published_time' || a.name === 'datePublished')?.content) ??
    ld.map(row => isoDate(row.datePublished)).find(Boolean);
  const articleLD = ld.filter(row => [row['@type']].flat().some(type => typeof type === 'string' && /(?:Article|BlogPosting)$/.test(type)));
  const authorNames = articleLD.flatMap(row => [row.author].flat().map(author => typeof author === 'string' ? author : author && typeof author === 'object' && 'name' in author ? author.name : undefined));
  const metadataAuthors = meta.filter(a => /^(author|article:author)$/i.test(a.name ?? a.property ?? '')).map(a => a.content);
  const bylineAuthors = articleNodes.flatMap(node => [...walkHTML(node)].filter(n => (attributes(n).rel ?? '').split(/\s+/).includes('author')).map(visibleText));
  const names = (values:unknown[]) => [...new Set(values.filter(string).map(normalizeText).filter(name => name.length > 1 && name.length <= 150 && !/https?:|@|^(?:staff|admin|editor|guest|anonymous|contributor)$/i.test(name)))];
  const author = ([authorNames, metadataAuthors, bylineAuthors].map(names).find(group => group.length) ?? []).join(', ');
  const licenses = [...new Set([
    ...articleLD.flatMap(row => [row.license].flat()).filter(string),
    ...elements.filter(n => (attributes(n).rel ?? '').split(/\s+/).includes('license')).map(n => attributes(n).href).filter(string),
  ])];
  return { text, title, publication, author: author && author.length <= 500 ? author : undefined, licenses };
}
export async function loadEvidence(item: Item, client: PoliteClient, now: Date): Promise<Omit<Evidence,'id'>> {
  const {publisher, url} = item;
  if (!publisher || publisher.mode !== 'evidence' || !url || !prefixAllowed(url,publisher.articlePrefixes)) throw new Error('Not a reviewed publisher article URL');
  if ((item.excerpt?.length ?? 0) > MAX_EVIDENCE_CHARS || thirdParty.test(item.excerpt ?? '')) throw new Error('Feed text may be restricted or too long');
  const response = await client.get(url, candidate => prefixAllowed(candidate.href,publisher.articlePrefixes),{forAI:true});
  if (!/(?:text\/html|application\/xhtml\+xml)/i.test(response.contentType)) throw new Error('Source is not an HTML article');
  const canonical = normalizeURL(response.url);
  if (!canonical) throw new Error('Invalid final article URL');
  const page = readArticleHTML(response.text,publisher.authorCredit?.requiredNotice);
  if (!page.title || !(page.title.toLowerCase()===item.title.toLowerCase() || titleMatches(page.title,item.title) || titleSimilarity(page.title,item.title)>=.7)) throw new Error('Article headline does not match feed entry (possible soft error or unrelated redirect)');
  let credit: Omit<Evidence,'id'>['credit'];
  if (publisher.authorCredit) {
    if (!page.author || !page.publication) throw new Error('Missing confirmed author or publication date for licensed adaptation');
    const normalizeLicense = (url:string) => url.replace(/^http:/i, 'https:').replace(/\/$/, '');
    if (page.licenses.some(license => normalizeLicense(license) !== normalizeLicense(publisher.authorCredit!.licenseURL))) throw new Error('Article declares a different license');
    credit = {author:page.author, licenseURL:publisher.authorCredit.licenseURL};
  }
  const date = page.publication ?? item.rawDate;
  if (!fresh(date,now)) throw new Error('Missing or stale confirmed publication date');
  if (page.publication && item.rawDate && Math.abs(Date.parse(page.publication)-Date.parse(item.rawDate))>36*60*60*1000) throw new Error('Feed and article publication dates conflict');
  return { title:page.title, name:publisher.name, owner:publisher.owner, url:canonical, date:date!.slice(0,10), text:page.text,
    feedText:item.excerpt ?? '', region:publisher.region, attribution:publisher.attribution, credit };
}
