import test from 'node:test';
import assert from 'node:assert/strict';
import { makePlan } from '../scripts/release.mjs';
import { updateFeed, validateFeed, publishFeed } from '../scripts/changelog-feed.mjs';

const empty=()=>({schema_version:1,entries:[]});
const meta={schema_version:1,public:true,release_type:'minor',product_key:'example',product_label:'Example',title:'Faster search',summary:'Search results appear more quickly.',changes:[{type_key:'performance',title:'Faster results'}]};
const plan=(repository='dotcomrow/private-example',metadata=meta)=>makePlan({repository,metadata,tags:[],sha:'a'.repeat(40)});
const evidence=(date='2026-01-01T00:00:00Z')=>({environment:'production',verified:true,source_sha:'a'.repeat(40),available_at:date,artifact_kind:'container',artifact_digest:'sha256:'+'b'.repeat(64),verification_reference:'private-deployment'});
test('public projection excludes private source fields',()=>{
  const r=updateFeed(empty(),plan(),evidence());
  assert.equal(r.changed,true); assert.equal(r.feed.entries.length,1);
  assert.equal(r.feed.entries[0].version,'0.1.0');
  const json=JSON.stringify(r.feed);
  for(const forbidden of ['source_key','source_type','repository','dotcomrow','private-deployment','artifact_digest','verification_reference','sort']) assert.ok(!json.includes(forbidden));
});
test('internal releases are ignored; preview and unverified releases rejected',()=>{
  assert.equal(updateFeed(empty(),plan('dotcomrow/private-example',{schema_version:1,public:false,release_type:'patch'}),evidence()).changed,false);
  assert.throws(()=>updateFeed(empty(),plan(),{...evidence(),environment:'preview'}));
  assert.throws(()=>updateFeed(empty(),plan(),{...evidence(),verified:false}));
});
test('same release retry preserves first release date, rejects changed text',()=>{
  const first=updateFeed(empty(),plan(),evidence()).feed;
  assert.deepEqual(updateFeed(first,plan(),evidence('2026-01-02T00:00:00Z')),{changed:false,feed:first});
  assert.throws(()=>updateFeed(first,plan('dotcomrow/private-example',{...meta,title:'Different'}),evidence()));
});
test('sort newest first, preserve both releases, reject extra fields',()=>{
  const first=updateFeed(empty(),plan(),evidence()).feed;
  const r=updateFeed(first,plan('dotcomrow/another-example'),evidence('2026-01-02T00:00:00Z'));
  assert.equal(r.feed.entries.length,2); assert.equal(r.feed.entries[0].released_at,'2026-01-02T00:00:00Z');
  assert.throws(()=>validateFeed({...r.feed,source_key:'private'}));
  assert.throws(()=>validateFeed({schema_version:1,entries:[first.entries[0],first.entries[0]]}));
});
const response=(status,data)=>({status,ok:status>=200&&status<300,json:async()=>data});
const file=(feed,sha)=>({sha,encoding:'base64',content:Buffer.from(JSON.stringify(feed)).toString('base64')});
test('publisher merges concurrent updates using the current file SHA',async()=>{
  let current=empty(),sha='1'.repeat(40),writes=0;
  const other=updateFeed(empty(),plan('dotcomrow/concurrent'),evidence()).feed;
  const fetcher=async(url,opts)=>{
    if(opts.method!=='PUT') return response(200,file(current,sha));
    writes++;
    const body=JSON.parse(opts.body);
    assert.equal(body.branch,'main');assert.equal(body.sha,sha);
    if(writes===1){current=other;sha='2'.repeat(40);return response(409,{});}
    current=JSON.parse(Buffer.from(body.content,'base64').toString('utf8'));
    sha='3'.repeat(40);return response(200,{});
  };
  const result=await publishFeed({plan:plan(),evidence:evidence(),token:'test',fetcher});
  assert.equal(result.changed,true);assert.equal(writes,2);assert.equal(current.entries.length,2);
  assert.equal((await publishFeed({plan:plan(),evidence:evidence(),token:'test',fetcher})).changed,false);
  assert.equal(writes,2);
});
test('publisher fails closed on denied writes, never requests on internal release',async()=>{
  const fetcher=async(url,opts)=>opts.method==='PUT'?response(403,{}):response(200,file(empty(),'1'.repeat(40)));
  await assert.rejects(publishFeed({plan:plan(),evidence:evidence(),token:'test',fetcher}),/HTTP 403/);
  const result=await publishFeed({plan:plan('dotcomrow/private-example',{schema_version:1,public:false,release_type:'patch'}),evidence:evidence(),fetcher:()=>{throw Error('Unexpected request');}});
  assert.equal(result.reason,'internal');
});
