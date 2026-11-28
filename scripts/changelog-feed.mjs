import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeOutputs, validateMetadata } from './release.mjs';

const ENDPOINT = 'https://api.github.com/repos/dotcomrow/.github/contents/changelog/feed.json';
const LIMIT = 750_000;
function assert(condition, message) { if (!condition) throw new Error(message); }
function fields(obj, keys) {
  assert(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).every(k => keys.includes(k)), 'Invalid public feed fields');
}
function publicEntry(e) {
  fields(e, ['slug','product_key','product_label','version','title','summary','released_at','changes']);
  assert(typeof e.slug === 'string' && e.slug.length <= 140 && /^[a-z0-9]+(?:-[a-z0-9]+)*-[a-f0-9]{12}$/.test(e.slug), 'Invalid release slug');
  assert(typeof e.version === 'string' && /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/.test(e.version), 'Invalid release version');
  assert(typeof e.released_at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(e.released_at) &&
    Number.isFinite(Date.parse(e.released_at)), 'Invalid release date');
  validateMetadata({schema_version:1,public:true,release_type:'patch',
    product_key:e.product_key,product_label:e.product_label,title:e.title,summary:e.summary,changes:e.changes});
  return {slug:e.slug,product_key:e.product_key,product_label:e.product_label,version:e.version,
    title:e.title,summary:e.summary,released_at:e.released_at,changes:e.changes.map(c=>({
      type_key:c.type_key,title:c.title,...(c.description===undefined?{}:{description:c.description})
    }))};
}
export function validateFeed(feed) {
  fields(feed,['schema_version','entries']);
  assert(feed.schema_version===1 && Array.isArray(feed.entries),'Invalid feed version or entries');
  const entries=feed.entries.map(publicEntry);
  assert(new Set(entries.map(e=>e.slug)).size===entries.length,'Duplicate release slug in feed');
  return {schema_version:1,entries};
}
function project(plan,evidence) {
  const result=makeOutputs(plan,evidence).changelog;
  if(result===null) return null;
  const {entry,changes}=result;
  return publicEntry({slug:entry.slug,product_key:entry.product_key,product_label:entry.product_label,
    version:entry.version,title:entry.title,summary:entry.summary,released_at:entry.released_at,
    changes:changes.map(({type_key,title,description})=>({type_key,title,...(description===undefined?{}:{description})}))});
}
export function updateFeed(feed,plan,evidence) {
  const current=validateFeed(feed), entry=project(plan,evidence);
  if(!entry) return {changed:false,feed:current};
  const existing=current.entries.find(e=>e.slug===entry.slug);
  if(existing) {
    assert(JSON.stringify(existing)===JSON.stringify({...entry,released_at:existing.released_at}),
      'Published release differs from retry; explicit correction required');
    return {changed:false,feed:current};
  }
  return {changed:true,feed:{schema_version:1,entries:[...current.entries,entry]
    .sort((a,b)=>Date.parse(b.released_at)-Date.parse(a.released_at)||a.slug.localeCompare(b.slug))}};
}
const format = feed => JSON.stringify(feed,null,2)+'\n';
export async function publishFeed({plan,evidence,token,fetcher=fetch}) {
  // Never require publishing credentials for an internal release.
  if(project(plan,evidence)===null) return {changed:false,reason:'internal'};
  assert(typeof token==='string' && token.length>0,'Missing feed publisher credential');
  const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
  const request=(url,options={})=>fetcher(url,{...options,headers:{...headers,...options.headers},signal:AbortSignal.timeout(15000)});
  async function readCurrent() {
    const response=await request(ENDPOINT+'?ref=main');
    assert(response.ok,'Feed read failed: HTTP '+response.status);
    const file=await response.json();
    assert(file.encoding==='base64' && typeof file.content==='string' &&
      /^[a-f0-9]{40}$/.test(file.sha),'Invalid GitHub feed response');
    const bytes=Buffer.from(file.content,'base64');
    assert(bytes.length<=LIMIT,'Feed exceeds configured size limit');
    return {sha:file.sha,feed:JSON.parse(bytes.toString('utf8'))};
  }
  for(let attempt=0;attempt<5;attempt++) {
    const current=await readCurrent(), updated=updateFeed(current.feed,plan,evidence);
    if(!updated.changed) return {changed:false,reason:'already-published'};
    const body=format(updated.feed);
    assert(Buffer.byteLength(body)<=LIMIT,'Feed exceeds configured size limit; review archival strategy');
    const response=await request(ENDPOINT,{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({branch:'main',sha:current.sha,message:'chore(changelog): publish verified release',
        content:Buffer.from(body).toString('base64')})});
    if(response.ok) return {changed:true};
    // Another writer may have advanced the file; re-read and merge without losing its entry.
    if(response.status===409 || response.status===422) {
      const latest=await readCurrent();
      assert(latest.sha!==current.sha,'Feed write rejected: HTTP '+response.status);
      continue;
    }
    throw new Error('Feed write failed: HTTP '+response.status);
  }
  throw new Error('Concurrent feed updates exceeded retry limit');
}

function parse(args,allowed) {
  const out={};
  assert(args.length%2===0,'Expected --option value pairs');
  for(let i=0;i<args.length;i+=2){
    const key=args[i].slice(2);
    assert(args[i].startsWith('--')&&allowed.includes(key)&&out[key]===undefined&&args[i+1],'Invalid option');
    out[key]=args[i+1];
  }
  return out;
}
const read=path=>JSON.parse(readFileSync(path,'utf8'));
async function main() {
  const [mode,...args]=process.argv.slice(2);
  assert(['update','publish'].includes(mode),'Use update or publish');
  const o=parse(args,['plan','evidence','feed']);
  assert(o.plan&&o.evidence,'Plan and verified evidence required');
  const plan=read(o.plan),evidence=read(o.evidence);
  if(mode==='update'){
    assert(o.feed,'Feed file required');
    const result=updateFeed(read(o.feed),plan,evidence);
    if(result.changed) writeFileSync(o.feed,format(result.feed));
    console.log(result.changed?'Updated local feed':'No feed change');
  } else {
    assert(!o.feed,'Publish uses the fixed public feed destination');
    assert(plan.repository===process.env.GITHUB_REPOSITORY&&process.env.SUNCOAST_PRODUCTION_BRANCH&&
      process.env.GITHUB_REF_NAME===process.env.SUNCOAST_PRODUCTION_BRANCH&&process.env.GITHUB_EVENT_NAME!=='pull_request'&&
      process.env.GITHUB_EVENT_NAME!=='pull_request_target','Not an authorized production workflow context');
    const result=await publishFeed({plan,evidence,token:process.env.SUNCOAST_CHANGELOG_TOKEN});
    console.log(result.changed?'Public changelog updated':'No public feed change: '+result.reason);
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  main().catch(e=>{console.error('Changelog update failed: '+e.message);process.exitCode=1;});
}
