import { stringify } from 'yaml';
import { postSchema } from '../../src/lib/schema.mjs';
import { type Feeds, type Seen, type Evidence, type Log, type Cluster, MAX_POSTS, MAX_CANDIDATES, MAX_EVIDENCE, logText, seenSchema, prefixAllowed } from './types.ts';
import { PoliteClient, errorLabel } from './network.ts';
import { collect, loadEvidence } from './collect.ts';
import { clusterItems, qualifies, riskReason, clickbait, slugify, independentEvidence, alreadyCovered, knownStories, hasCopiedRun, hasCopiedSentence, words, titleTokens } from './story.ts';
import { AIClient, verifyResult } from './ai.ts';

export type Existing = {data:{title:string;slug:string;sources:{url:string}[]}};
export type Draft = {slug:string;topic:string;markdown:string;record:Seen['stories'][number]};
type Options = {
  config:Feeds; client:PoliteClient; ai:AIClient; now:Date; seen:Seen; existing:Existing[];
  dryRun:boolean; any?:boolean; log:Log; save?:(draft:Draft,seen:Seen)=>Promise<void>;
};
const textFields=['title','description','summary','conclusion'] as const;
const badFormatting = /(?:https?:\/\/|<\/?[a-z!][^>]*>|\[.+?\]\(.+?\)|`|\n\s*#)/i;
function draftMarkdown(data: unknown, sources: Evidence[], gdelt:boolean, publish:boolean) {
  // Render reference details in publisher-required attribution templates. Treat
  // article titles as plain text so source-provided Markdown/HTML cannot escape.
  const escapeText = (value: string) => value.replace(/[&<>\\[\]()*_`!#|]/g, char => '&#'+char.charCodeAt(0)+';');
  const credits = [...new Set(sources.flatMap(source => source.attribution ? [
    source.attribution.text.replace(/\{(title|date)\}/g, (_match,key) => escapeText(key==='title' ? source.title : source.date)) +
      ` [Licence](${source.attribution.url}).`
  ] : []))];
  const body = [
    ...(sources.length===1 ? [`Single-source ${publish?'article':'draft'}: based on [${escapeText(sources[0].name)}](${sources[0].url}); independent corroboration has not been established.`] : []),
    ...(publish ? ['Written by AI and published automatically, without human review.'] : []),
    ...(gdelt ? ['Discovery assisted by the [GDELT Project](https://www.gdeltproject.org/).'] : []),
    ...credits,
  ].join('\n\n');
  return '---\n'+stringify(data,{lineWidth:0})+'---\n'+(body?'\n'+body+'\n':'');
}
async function evidenceFor(cluster:Cluster,client:PoliteClient,now:Date,log:Log) {
  const loaded:Omit<Evidence,'id'>[]=[];
  const urls=new Set<string>();
  const candidates=cluster.items.filter(qualifies).sort((a,b)=>Date.parse(b.date!)-Date.parse(a.date!));
  let attempts=0;
  for(const item of candidates) {
    if(attempts>=8 || independentEvidence(loaded).length>=MAX_EVIDENCE) break;
    if(!item.url||urls.has(item.url)) continue;
    urls.add(item.url); attempts++;
    try {
      const source=await loadEvidence(item,client,now);
      const risk=riskReason(source.title,source.text,source.feedText);
      if(risk) return {evidence:[],risk};
      if(words(source.text).length<55) {
        log(`  [source dropped] ${logText(source.name)}: insufficient article text`); continue;
      }
      loaded.push(source);
    } catch(error) {
      log(`  [source dropped] ${logText(item.publisher?.name)}: ${logText(errorLabel(error))}`);
    }
  }
  const evidence=independentEvidence(loaded);
  if(evidence.length<loaded.length) log('  [source dropped] Shared publisher ownership, URL/domain or overlapping syndicated text');
  return {evidence,risk:undefined};
}

export async function runDaily(options:Options) {
  const {config,client,ai,now,existing,dryRun,log,save}=options;
  const any=options.any===true;
  if(!dryRun&&!save) throw new Error('A persistence callback is required for live runs');
  let seen:Seen={version:1,stories:[...options.seen.stories]};
  const known=knownStories(seen,existing);
  const collected=await collect(config,client,now,log);
  const clusters=clusterItems(collected.items,now);
  const isOfficialEvidence=(source:Evidence) => config.publishers.some(p => p.official === true && p.name === source.name && p.owner === source.owner && prefixAllowed(source.url,p.articlePrefixes));
  log(`[collect] ${collected.succeeded} sources succeeded, ${collected.failed} failed, ${collected.skipped} skipped; ${collected.items.length} fresh items; ${clusters.length} clusters.`);
  for (const publisher of config.publishers) {
    const count=collected.items.filter(item=>item.publisher===publisher && qualifies(item)).length;
    log(`[summary] ${logText(publisher.name)}: ${count} eligible item(s)`);
    const rejected=collected.items.find(item=>item.publisher===publisher && item.url && !qualifies(item));
    if(!count && rejected && publisher.mode==='evidence') log(`  [hint] URL outside articlePrefixes, for example: ${logText(rejected.url)}`);
  }
  const groups=[0,0,0];
  for (const cluster of clusters) groups[Math.min(cluster.owners.length,2)]++;
  log(`[summary] Clusters by eligible owner groups: 0=${groups[0]}, 1=${groups[1]}, 2+=${groups[2]}`);
  const socialLead=(cluster:Cluster)=>cluster.items.some(item=>item.kind==='social');
  const leads=clusters.filter(cluster=>socialLead(cluster)&&cluster.owners.length===0 && !riskReason(...cluster.items.map(item=>item.title)));
  log(`[discovery] ${clusters.filter(socialLead).length} clusters have social signals; ${leads.length} have no eligible publisher.`);
  for(const cluster of leads.slice(0,10)) {
    const item=cluster.items.find(item=>(item.kind==='social')&&item.url);
    if(item) log(`[lead] ${logText(item.title)} | ${logText(item.url)}`);
  }
  // With --any, try stories that match a trending search term first. The match is
  // local: trend data is never sent to the AI and is never used as a source.
  const terms=collected.items.filter(item=>item.kind==='trends'&&!item.url).map(item=>[...titleTokens(item.title)])
    .filter(tokens=>tokens.length>1 || (tokens[0]?.length??0)>=5);
  const trendRank=(cluster:Cluster) => {
    let best=Infinity;
    for(const item of cluster.items.filter(qualifies)) {
    const title=titleTokens(item.title);
      const index=terms.findIndex(tokens=>tokens.every(token=>title.has(token)));
      if(index>=0) best=Math.min(best,index);
    }
    return best;
  };
  const trending=(cluster:Cluster) => Number.isFinite(trendRank(cluster));
  if(any) {
    clusters.sort((a,b)=>Number(trending(b))-Number(trending(a)));
    log(`[any] Single-source articles allowed and published without review; ${clusters.filter(trending).length} stories match a trending term.`);
  }
  const drafts:Draft[]=[];
  let considered=0, consideredFallback=0, dropped=0;
  const ranked:{tag:string;cluster:Cluster;titles:string[];evidence:Evidence[];score:number;fallback:boolean}[]=[];
  if(!ai.available) log('[skip] No AI API keys configured; collection only.');
  for(const [index,cluster] of clusters.entries()) {
    const tag=`cluster #${index+1}`;
    const risk=riskReason(...cluster.items.flatMap(item=>[item.title,item.excerpt??'']));
    if(risk) { dropped++; log(`[drop] ${tag}: ${risk}`); continue; }
    const officialCandidate=cluster.items.some(item=>qualifies(item) && item.publisher?.official === true);
    const fallback=!any && cluster.owners.length===1 && !officialCandidate && trending(cluster);
    if(cluster.owners.length<(any?1:2) && !officialCandidate && !fallback) {
      dropped++; log(`[drop] ${tag}: ${any?'no eligible publisher':'fewer than two eligible independent publisher groups'} (${cluster.owners.length})`); continue;
    }
    const titles=cluster.items.map(item=>item.title);
    const urls=cluster.items.flatMap(item=>item.url?[item.url]:[]);
    if(alreadyCovered(titles,urls,known)) { dropped++; log(`[drop] ${tag}: already covered`); continue; }
    if(!ai.available) continue;
    if(ai.remaining<2) { log('[stop] AI call budget reached.'); break; }
    if(fallback ? consideredFallback>=MAX_CANDIDATES : considered>=MAX_CANDIDATES) continue;
    if(fallback) consideredFallback++; else considered++;
    log(`[candidate] ${tag}: ${logText(cluster.title)} | score=${cluster.score}, publishers=${cluster.owners.length}, regions=${cluster.regions.join(',')||'none'}, freshness=${cluster.freshness.toFixed(2)}`);
    try {
      const result=await evidenceFor(cluster,client,now,log);
      if(result.risk) throw new Error('Restricted source: '+result.risk);
      const evidence=result.evidence;
      const soloAllowed=evidence.length===1 && (any || fallback || isOfficialEvidence(evidence[0]));
      if((evidence.length<2 && !soloAllowed) || evidence.reduce((n,s)=>n+words(s.text).length,0)<140) throw new Error('Insufficient independent accessible articles or approved official evidence');
      if(alreadyCovered(evidence.map(e=>e.title),evidence.map(e=>e.url),known)) throw new Error('Already covered after canonical source resolution');
      const score=Number((evidence.length*5+cluster.regions.length*2+cluster.freshness*3+(socialLead(cluster)?1:0)).toFixed(2));
      ranked.push({tag,cluster,titles,evidence,score,fallback});
      log(`  [verified sources] ${tag}: ${evidence.length} independent groups; score=${score}`);
    } catch(error) {
      dropped++; log(`[drop] ${tag}: ${logText(errorLabel(error))}`);
    }
  }
  ranked.sort((a,b)=>Number(a.fallback)-Number(b.fallback)||(a.fallback?trendRank(a.cluster)-trendRank(b.cluster):0)||(any?Number(trending(b.cluster))-Number(trending(a.cluster)):0)||b.score-a.score||a.cluster.title.localeCompare(b.cluster.title));
  for(const {tag,cluster,titles,evidence,fallback} of ranked) {
    if(drafts.length>=MAX_POSTS) break;
    if(fallback && drafts.length) break;
    if(fallback) log(`[fallback] Trying a Google Trends topic with one eligible publisher: ${logText(cluster.title)}`);
    if(ai.remaining<2) { log('[stop] AI call budget reserved for mandatory verification.'); break; }
    try {
      if(alreadyCovered(titles,evidence.map(e=>e.url),known)) throw new Error('Already covered during this run');
      let proposed=await ai.draft(evidence);
      // Retry only a copied-text failure, keeping one call reserved for verification.
      if(proposed.decision==='draft') {
        const sourceTexts=evidence.flatMap(e=>[e.title,e.text,e.feedText,e.title+' '+e.text,e.title+' '+e.feedText]);
        const fields=textFields.map(field=>proposed.post[field]);
        if((hasCopiedRun(fields.join('\n'),sourceTexts)||hasCopiedSentence(fields,sourceTexts)) && ai.remaining>=2) {
          log(`[retry] ${tag}: copied wording; requesting one original rewrite`);
          proposed=await ai.draft(evidence);
        }
      }
      if(proposed.decision==='skip') throw new Error('AI declined: '+logText(proposed.reason));
      const post=proposed.post;
      if(new Set(post.sourceIds).size!==post.sourceIds.length) throw new Error('Repeated source IDs');
      const selected=post.sourceIds.map(id=>evidence.find(e=>e.id===id));
      if(selected.some(e=>!e)||selected.length<1 || (selected.length===1 && (evidence.length!==1 || !(any || fallback || isOfficialEvidence(selected[0]!))))) throw new Error('Invalid source references');
      const sources=selected as Evidence[];
      const slug=slugify(post.title);
      const output=textFields.map(field=>post[field]).join('\n');
      const outputRisk=riskReason(output);
      if(outputRisk) throw new Error('Restricted draft: '+outputRisk);
      if(clickbait(post.title)||badFormatting.test(output)) throw new Error('Clickbait or invalid formatting');
      const sourceTexts=evidence.flatMap(e=>[e.title,e.text,e.feedText,e.title+' '+e.text,e.title+' '+e.feedText]);
      if(hasCopiedRun(output,sourceTexts)) throw new Error('Eight-word run copied from source');
      if(hasCopiedSentence(textFields.map(field=>post[field]),sourceTexts)) throw new Error('Complete sentence copied from source');
      if(alreadyCovered([...titles,post.title],sources.map(e=>e.url),known,slug)) throw new Error('Already covered (generated title or slug)');
      const date=now.toISOString().slice(0,10);
      // Never trust the model to set dates, URLs, slugs, draft or publisher names.
      const frontmatter=postSchema.parse({
        title:post.title,slug,topic:post.topic,date,updated:date,description:post.description,
        summary:post.summary,conclusion:post.conclusion,
        sources:sources.map(e=>({name:e.name,url:e.url,date:e.date,...(e.credit ? {credit:e.credit} : {})})),draft:!any,...(any ? {unreviewed:true} : {}),...(sources.length===1 ? {singleSource:true} : {}),
      });
      if(ai.remaining<1) throw new Error('No AI call remains for mandatory claim verification');
      const verification=await ai.verify(post,evidence);
      const failure=verifyResult(post,evidence,verification);
      if(failure) throw new Error(failure);
      const record:Seen['stories'][number]={
        slug,topic:post.topic,titles:[...new Set([post.title,...evidence.map(e=>e.title)])].slice(0,30),
        urls:[...new Set(sources.map(e=>e.url))],createdAt:now.toISOString(),
      };
      const draft:Draft={slug,topic:post.topic,record,markdown:draftMarkdown(frontmatter,sources,cluster.items.some(item=>item.kind==='gdelt'),any)};
      const next:Seen=seenSchema.parse({version:1,stories:[...seen.stories,record]});
      if(!dryRun) await save!(draft,next);
      seen=next;
      drafts.push(draft);
      known.push({titles:record.titles,urls:record.urls,slug:record.slug});
      log(`[${dryRun?'dry-run accepted':any?'article written':'draft written'}] ${post.topic}/${slug} (${sources.length} sources; ${verification.checks.length} verified units)`);
      if(dryRun) log(draft.markdown);
    } catch(error) {
      dropped++; log(`[drop] ${tag}: ${logText(errorLabel(error))}`);
    }
  }
  log(`[done] ${drafts.length} draft(s) ${dryRun?'would be written':'written'}, ${dropped} cluster(s) dropped, ${ai.calls}/20 AI calls. ${dryRun?'No files changed.':any?'New files are draft: false; commit and push to put them online.':'All new files remain draft: true.'}`);
  return {drafts,seen,calls:ai.calls,dropped,collected,clusters};
}
