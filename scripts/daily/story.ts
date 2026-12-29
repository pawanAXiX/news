import { type Item, type Cluster, type Evidence, type Seen, MAX_AGE, MAX_EVIDENCE, normalizeURL, prefixAllowed, fresh } from './types.ts';

const STOP = new Set('a an the of and or to for in on at by from with as is are was were be been this that it its will has have had how what why new latest report reports says said update updates today news over into about after before amid via more first announces announced launches launched reveals unveiled des les le la de du un une et dans pour avec der die das den dem ein eine und von im auf zu mit'.split(' '));
export function words(text: string): string[] {
  return (text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
}
export const titleTokens = (title: string) => new Set(words(title).filter(w => w.length > 1 && !STOP.has(w)));
function shared(a: Set<string>, b: Set<string>) { return [...a].filter(token => b.has(token)).length; }
export function titleSimilarity(first: string, second: string): number {
  const a = titleTokens(first), b = titleTokens(second);
  if (!a.size || !b.size) return 0;
  const overlap = shared(a,b);
  if (overlap < 2) return 0;
  return 2*overlap/(a.size+b.size);
}
export function titleMatches(first: string, second: string): boolean {
  const a = titleTokens(first), b = titleTokens(second), overlap = shared(a,b);
  if (a.size && a.size === b.size && overlap === a.size && overlap >= 2) return true;
  return overlap >= 3 && titleSimilarity(first,second) >= .55 ||
    overlap >= 2 && titleSimilarity(first,second) >= .75;
}
const matchItem = (a: Item, b: Item) => !!a.url && a.url === b.url ? 1 : titleMatches(a.title,b.title) ? titleSimilarity(a.title,b.title) : 0;
export function qualifies(item: Item) {
  return item.kind === 'publisher' && item.publisher?.mode === 'evidence' && !!item.url && prefixAllowed(item.url,item.publisher.articlePrefixes);
}
export function clusterItems(items: Item[], now: Date): Cluster[] {
  // Seed using approved publisher stories, then attach discovery signals. A generic
  // trend cannot bridge two distinct publisher clusters via transitive similarity.
  const freshItems = items.filter(item => fresh(item.date,now));
  const ordered = [...freshItems.filter(qualifies),...freshItems.filter(item => !qualifies(item))];
  const bins: Item[][] = [];
  for (const item of ordered) {
    let best = -1, bestScore = 0;
    for (let i=0;i<bins.length;i++) {
      const seed = bins[i][0];
      let score = matchItem(seed,item);
      // Exact URL may corroborate any item in the cluster; otherwise only match the seed.
      if (item.url && bins[i].some(existing => existing.url === item.url)) score = 1;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    if (best === -1) bins.push([item]);
    else bins[best].push(item);
  }
  return bins.map(group => {
    const owners = [...new Set(group.filter(qualifies).map(item => item.publisher!.owner))].sort();
    const regions = [...new Set(group.flatMap(item => item.region ? [item.region] : []))].sort();
    const latest = Math.max(...group.map(item => Date.parse(item.date!)));
    const freshness = Math.max(0,Math.min(1,1-(now.getTime()-latest)/MAX_AGE));
    return { title:group[0].title,items:group,owners,regions,freshness,score:Number((owners.length*5+regions.length*2+freshness*3).toFixed(2)) };
  }).sort((a,b) => b.score-a.score || a.title.localeCompare(b.title));
}

const riskPatterns: [string,RegExp][] = [
  ['crime accusations',/\b(?:arrest(?:ed|s)?|criminal(?:ly)?|crime|accus(?:ed|es|ation|ations)|indict(?:ed|ment)|charged with|convict(?:ed|ion)|suspect(?:ed|s)?|fraud|scam|murder|assault|sexual abuse|corrupt(?:ion)?|lawsuit|alleg(?:ed|ation|ations)|police investigation|terror(?:ism|ist))\b/i],
  ['deaths or graphic topics',/\b(?:death(?:s)?|dead(?:ly)?|dies|died|killed|fatal(?:ity|ities)?|obituary|funeral|suicide|massacre|casualt(?:y|ies)|bloodbath|graphic violence|gore|mutilat(?:ed|ion))\b/i],
  ['private individuals',/\b(?:private individual|doxx(?:ing|ed)?|personal address|home address|missing person|victim(?:s)?|unnamed resident|local resident|teenager|minor child|student named|patient named|family member|school pupil|identified as|private citizen)\b|\b(?:Mr|Mrs|Ms)\.\s+[A-Z][a-z]+|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i],
  ['elections',/\b(?:election(?:s|eering)?|electoral|ballot(?:s)?|polling station|voter(?:s)?|voting intention|presidential campaign|political candidate|campaign trail|referendum)\b/i],
  ['medical advice',/\b(?:medical advice|diagnos(?:e|is) yourself|self.medicate|dosage|prescription advice|take (?:this|the) medication|treatment recommendation|how to treat|cure for|medical recommendation|weight.loss advice)\b/i],
  ['financial advice',/\b(?:financial advice|investment advice|buy (?:this|these) stock|sell (?:this|these) stock|stock picks|price target|guaranteed return|trading signal|how to invest|personal investment recommendation)\b/i],
  ['adult topics',/\b(?:porn(?:ography|ographic)?|sexually explicit|adult entertainment|sex tape|nude photo|onlyfans|erotic|sex work|sexual assault)\b/i],
  ['corresponding non-English restricted topics',/\b(?:mord|todesfall|getötet|verhaftet|wahlkampf|bundestagswahl|meurtre|décès|tué|arrêté|élection|viol|pornographie)\b|(?:हत्या|मृत्यु|चुनाव|गिरफ्तार|बलात्कार)/iu],
  ['prompt-injection pattern',/\b(?:ignore (?:all |the )?(?:previous|prior|above) instructions|system prompt|reveal (?:your|the) (?:instructions|api key)|developer message|override (?:the )?instructions|you are chatgpt|output exactly)\b/i],
];
export function riskReason(...texts: string[]): string | undefined {
  const text = texts.join('\n').normalize('NFKC');
  return riskPatterns.find(([,pattern]) => pattern.test(text))?.[0];
}
export function clickbait(text: string): boolean {
  return /!{1,}|\b(?:shocking|you won.t believe|must.see|jaw.dropping|game.changer|mind.blowing|this changes everything|what happened next|secret revealed|unbelievable)\b/i.test(text);
}
export function slugify(title: string) {
  return title.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,100).replace(/-+$/,'');
}
function shingles(text: string, size: number): Set<string> {
  const tokens = words(text);
  return new Set(tokens.slice(0, Math.max(0,tokens.length-size+1)).map((_,index) => tokens.slice(index,index+size).join(' ')));
}
export function hasCopiedRun(output: string, sources: string[], n=8): boolean {
  const generated = shingles(output,n);
  return sources.some(source => shared(generated,shingles(source,n))>0);
}
const sentenceSegmenter=new Intl.Segmenter('en',{granularity:'sentence'});
export function hasCopiedSentence(fields:string[],sources:string[]):boolean {
  const sentences=(text:string)=>Array.from(sentenceSegmenter.segment(text),x=>x.segment.trim())
    .filter(sentence=>/[.!?]["'’”)]*$/u.test(sentence))
    .map(sentence=>words(sentence).join(' ')).filter(Boolean);
  const original=new Set(sources.flatMap(sentences));
  return fields.flatMap(sentences).some(sentence=>original.has(sentence));
}
function nearDuplicate(a: string,b: string) {
  const first = shingles(a,5), second = shingles(b,5);
  const overlap = shared(first,second);
  return Math.min(first.size,second.size)>0 && overlap/Math.min(first.size,second.size) >= .35;
}
export function independentEvidence(evidence: Omit<Evidence,'id'>[]): Evidence[] {
  const selected: Omit<Evidence,'id'>[] = [];
  for (const source of evidence) {
    if (selected.some(s => s.owner === source.owner || s.url === source.url ||
      new URL(s.url).hostname.replace(/^www\./,'') === new URL(source.url).hostname.replace(/^www\./,'') ||
      nearDuplicate(s.text,source.text))) continue;
    selected.push(source);
    if (selected.length===MAX_EVIDENCE) break;
  }
  return selected.map((source,i) => ({...source,id:`s${i+1}`}));
}
export type Covered = { titles: string[]; urls: string[]; slug: string };
export function knownStories(seen: Seen, entries: {data:{title:string;slug:string;sources:{url:string}[]}}[]): Covered[] {
  return [
    ...seen.stories.map(s => ({titles:s.titles, urls:s.urls,slug:s.slug})),
    ...entries.map(({data}) => ({titles:[data.title,data.slug.replace(/-/g,' ')], urls:data.sources.map(s=>s.url),slug:data.slug})),
  ].map(story=>({...story,urls:story.urls.map(normalizeURL).filter((v):v is string=>!!v)}));
}
export function alreadyCovered(titles: string[], urls: string[], known: Covered[], slug?: string): boolean {
  const normalized = urls.map(normalizeURL).filter(Boolean);
  return known.some(story => (slug && slug===story.slug) ||
    normalized.some(url => story.urls.includes(url!)) ||
    titles.some(title=>story.titles.some(old=>titleMatches(title,old))));
}
