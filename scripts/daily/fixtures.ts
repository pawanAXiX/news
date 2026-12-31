import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { feedsSchema, modelsSchema, type Feeds, type Fetcher, type Log, type Seen, type Models } from './types.ts';
import { AIClient } from './ai.ts';
import { PoliteClient } from './network.ts';
import { runDaily } from './pipeline.ts';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const DIR=join(ROOT,'tests/fixtures/daily');
export const FIXTURE_NOW=new Date('2026-12-29T12:00:00.000Z');
const text=(name:string)=>readFile(join(DIR,name),'utf8');
export const jsonFixture=async(name:string)=>JSON.parse(await text(name));
export async function fixtureConfig():Promise<{config:Feeds;models:Models}> {
  const base=JSON.parse(await readFile(join(ROOT,'config/feeds.json'),'utf8'));
  // The baseline fixture has no social API responses; opt in explicitly in tests.
  delete base.discovery.bluesky;
  delete base.discovery.mastodon;
  delete base.discovery.xRssHub;
  for(const policy of Object.values(base.discovery) as {enabled:boolean;reviewedOn:string}[]) { policy.enabled=true; policy.reviewedOn='2026-12-29'; }
  const models=modelsSchema.parse(JSON.parse(await readFile(join(ROOT,'config/models.json'),'utf8')));
  const publisher=(name:string,host:string,region:string,owner:string)=>({
    name,owner,region,enabled:true,mode:'evidence',feed:`https://${host}/feed`,
    articlePrefixes:[`https://${host}/news/`],reviewedOn:'2026-12-29',
    termsUrls:[`https://${host}/terms`],permissionNote:'Synthetic fixture authored for this test; no real publisher or permission claim.',
  });
  return {config:feedsSchema.parse({...base,publishers:[
    publisher('Example Research Desk','publisher-a.example','US','fixture-a'),
    publisher('Example Standards Journal','publisher-b.example','GB','fixture-b'),
    publisher('Unavailable Fixture','publisher-offline.example','FR','fixture-offline'),
  ]}),models};
}
export type FixtureOptions={
  articleBStatus?:number;
  feedBStatus?:number;
  articleBHTML?:string;
  articleAHTML?:string;
  denyB?:boolean;
  any?:boolean;
  draft?:unknown;
  verification?:unknown;
  retryGemini?:boolean;
  onRequest?:(url:string,request?:RequestInit)=>void;
};
export async function fixtureFetcher(options:FixtureOptions={}):Promise<Fetcher> {
  const saved={
    trends:await text('trends.xml'),a:await text('publisher-a.xml'),b:await text('publisher-b.xml'),
    articleA:await text('article-a.html'),articleB:await text('article-b.html'),robots:await text('robots.txt'),
    hn:await text('hn-top.json'),hnItem:await text('hn-item.json'),gdelt:await text('gdelt.json'),
    draft:options.draft??await jsonFixture('ai-draft.json'),verify:options.verification??await jsonFixture('ai-verification.json'),
  };
  const response=(body:string,status=200,type='text/plain',extra:Record<string,string>={})=>new Response(body,{status,headers:{'content-type':type,...extra}});
  const mocked=async(input:string|URL|Request, init?:RequestInit)=>{
    const u=new URL(input instanceof Request?input.url:String(input));
    options.onRequest?.(u.href,init);
    if(init?.method==='POST') {
      const raw=JSON.parse(String(init.body));
      if(u.hostname==='generativelanguage.googleapis.com') {
        if(options.retryGemini) return response('rate limited',429,'application/json',{'retry-after':'0'});
        const verify=JSON.parse(raw.contents[0].parts[0].text).units!==undefined;
        return response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(verify?saved.verify:saved.draft)}]}}]}),200,'application/json');
      }
      if(u.hostname==='api.groq.com'||u.hostname==='openrouter.ai') {
        const verify=JSON.parse(raw.messages[1].content).units!==undefined;
        return response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(verify?saved.verify:saved.draft)}}]}),200,'application/json');
      }
      throw new Error('Unexpected mocked AI endpoint');
    }
    if(u.hostname==='publisher-offline.example') throw new Error('Synthetic network failure');
    if(u.pathname==='/robots.txt') {
      if(options.denyB&&u.hostname==='publisher-b.example') return response('User-agent: *\nDisallow: /news/');
      return response(saved.robots);
    }
    if(u.hostname==='trends.google.com') return response(saved.trends,200,'application/rss+xml');
    if(u.hostname==='hacker-news.firebaseio.com') {
      if(u.pathname.endsWith('/topstories.json')) return response(saved.hn,200,'application/json');
      if(u.pathname.endsWith('/1.json')) return response(saved.hnItem,200,'application/json');
      return response('unavailable',503);
    }
    if(u.hostname==='api.gdeltproject.org') return response(saved.gdelt,200,'application/json');
    if(u.hostname==='publisher-a.example') {
      if(u.pathname==='/feed') return response(saved.a,200,'application/rss+xml');
      if(u.pathname==='/news/aurora') return response(options.articleAHTML??saved.articleA,200,'text/html');
    }
    if(u.hostname==='publisher-b.example') {
      if(u.pathname==='/feed') return response(saved.b,options.feedBStatus??200,'application/atom+xml');
      if(u.pathname==='/news/aurora') return response(options.articleBHTML??saved.articleB,options.articleBStatus??200,'text/html');
    }
    return response('not found',404);
  };
  return mocked as Fetcher;
}
export async function fixtureRun(log:Log=()=>{},options:FixtureOptions={},seen:Seen={version:1,stories:[]},override?:Partial<Feeds>) {
  const {config,models}=await fixtureConfig();
  const fetcher=await fixtureFetcher(options);
  const pause=async()=>{};
  const client=new PoliteClient(fetcher,pause,0);
  const ai=new AIClient(models,{GEMINI_API_KEY:'synthetic-key',GROQ_API_KEY:'synthetic-key',OPENROUTER_API_KEY:'synthetic-key'},{fetcher,pause,log});
  return runDaily({config:{...config,...override},client,ai,now:FIXTURE_NOW,seen,existing:[],dryRun:true,any:options.any,log});
}
