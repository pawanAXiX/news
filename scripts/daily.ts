import { readFile, writeFile, open, rename, unlink, mkdir, appendFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { readPosts } from './check-content.mjs';
import { feedsSchema, modelsSchema, seenSchema, type Seen } from './daily/types.ts';
import { PoliteClient } from './daily/network.ts';
import { AIClient } from './daily/ai.ts';
import { runDaily, type Draft } from './daily/pipeline.ts';

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const loadJSON=async(path:string)=>JSON.parse(await readFile(path,'utf8'));
async function automationFailure(message:string):Promise<never> {
  // Only call with fixed, non-secret diagnostics, never raw provider errors.
  if(process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT,'error='+message+'\n');
  throw new Error(message);
}
async function storeDraft(draft:Draft,seen:Seen) {
  const dest=join(ROOT,'src/content/posts',draft.slug+'.md');
  const state=join(ROOT,'data/seen.json');
  const temp=join(ROOT,'data','.seen-'+randomUUID()+'.tmp');
  // Don't overwrite an existing post. The lock prevents competing generators.
  let wroteDraft=false;
  try {
    const file=await open(dest,'wx');
    wroteDraft=true;
    try { await file.writeFile(draft.markdown); } finally { await file.close(); }
    await writeFile(temp,JSON.stringify(seen,null,2)+'\n',{flag:'wx'});
    await rename(temp,state);
  } catch(error) {
    await unlink(temp).catch(()=>{});
    if(wroteDraft) await unlink(dest).catch(()=>{});
    throw error;
  }
}
export async function main(argv=process.argv.slice(2)) {
  if(argv.includes('--help')) {
    console.log('Usage: npm run daily -- [--any] [--dry-run] [--fixtures]\n--dry-run: collect, draft, verify and preview without writing. Live mode may use configured API quota.\n--any: allow single-source articles, try trending stories first, and write them as draft: false.\n--fixtures: requires --dry-run; use saved synthetic responses, no networking or keys.'); return;
  }
  if(argv.some(arg=>arg!=='--dry-run'&&arg!=='--fixtures'&&arg!=='--any')) throw new Error('Unknown flag; use --help');
  const dryRun=argv.includes('--dry-run');
  const fixtures=argv.includes('--fixtures');
  const any=argv.includes('--any');
  if(fixtures&&!dryRun) throw new Error('--fixtures requires --dry-run');
  if(fixtures) {
    const { fixtureRun }=await import('./daily/fixtures.ts');
    console.log('[fixture dry-run] Synthetic test data and mocked AI only. Not real news.');
    await fixtureRun(console.log,{any});
    return;
  }
  console.log(`[daily] ${dryRun?'DRY RUN — no writes':any?'Publish mode (--any)':'Draft-only generation'}`);
  const lockPath=join(ROOT,'data/.daily.lock');
  let lock:Awaited<ReturnType<typeof open>>|undefined;
  try {
    if(!dryRun) {
      await mkdir(join(ROOT,'data'),{recursive:true});
      lock=await open(lockPath,'wx').catch(error=>{
        if(error.code==='EEXIST') throw new Error('Another daily run is active (or a stale lock exists). Check before removing data/.daily.lock.');
        throw error;
      });
      await lock.writeFile(String(process.pid)+'\n');
    }
    const config=feedsSchema.parse(await loadJSON(join(ROOT,'config/feeds.json')));
    const models=modelsSchema.parse(await loadJSON(join(ROOT,'config/models.json')));
    const seen=seenSchema.parse(await loadJSON(join(ROOT,'data/seen.json')));
    const existing=await readPosts(join(ROOT,'src/content/posts'));
    const ai=new AIClient(models,process.env,{log:console.log});
    console.log('[terms] Only reviewed, unexpired endpoints; robots.txt checked before each origin. GDELT metadata credited to https://www.gdeltproject.org/.');
    let persistenceError=false;
    const result=await runDaily({config,client:new PoliteClient(),ai,now:new Date(),seen,existing,dryRun,any,log:console.log,save:dryRun?undefined:async (draft,next)=>{
      try { await storeDraft(draft,next); } catch(error) { persistenceError=true; throw error; }
    }});
    if(persistenceError) await automationFailure('A draft or seen-state file could not be saved.');
    // In automation distinguish a full source/provider outage from a normal
    // successful run that simply finds no eligible story.
    if(process.env.CI==='true'&&!dryRun) {
      if(result.collected.succeeded===0) await automationFailure('No configured collection source succeeded; check source availability and terms review dates.');
      if(!result.drafts.length&&ai.allProvidersUnavailable) await automationFailure('All configured AI providers became unavailable; check model IDs, API keys and quota.');
    }
  } finally {
    if(lock) {
      await lock.close();
      await unlink(lockPath);
    }
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error=>{ console.error('[fatal]',error.message); process.exitCode=1; });
}
