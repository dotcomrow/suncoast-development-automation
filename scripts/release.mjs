import { readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const fail = message => { throw new Error(message); };
const assert = (condition, message) => { if (!condition) fail(message); };
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const kinds = ['feature','improvement','fix','security','performance','breaking','other'];
const bumps = ['major','minor','patch'];
const prefixPattern = /^(?:[A-Za-z][A-Za-z0-9._-]{0,49})?$/;
const versionPattern = /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/;
const shaPattern = /^[0-9a-f]{40}$/;
const repositoryPattern = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const safeDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) && Number.isFinite(Date.parse(value));
function text(value, max, label) {
  assert(typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value), 'Invalid ' + label);
}
function fields(value, allowed, label) {
  assert(object(value) && Object.keys(value).every(key => allowed.includes(key)), 'Invalid ' + label + ' fields');
}
export function validateMetadata(m) {
  fields(m, ['schema_version','public','release_type','product_key','product_label','title','summary','changes'], 'release metadata');
  assert(m.schema_version === 1 && typeof m.public === 'boolean' && bumps.includes(m.release_type), 'Invalid release metadata version, public flag or release_type');
  if (m.public || m.product_key !== undefined) { text(m.product_key,80,'product_key'); assert(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(m.product_key),'Invalid product_key'); }
  for (const [key,max] of [['product_label',100],['title',160],['summary',1000]]) {
    if (m.public || m[key] !== undefined) text(m[key],max,key);
  }
  if (m.public || m.changes !== undefined) {
    assert(Array.isArray(m.changes) && m.changes.length >= 1 && m.changes.length <= 50,'Expected 1–50 changes');
    for (const c of m.changes) {
      fields(c,['type_key','title','description'],'change');
      assert(kinds.includes(c.type_key),'Invalid change type');
      text(c.title,200,'change title');
      if (c.description !== undefined) text(c.description,1500,'change description');
    }
  }
  return m;
}
function parts(version) {
  assert(typeof version === 'string' && versionPattern.test(version),'Invalid stable semantic version: ' + version);
  return version.split('.').map(Number);
}
const compare = (a,b) => { for(let i=0;i<3;i++) if(a[i]!==b[i]) return a[i]-b[i]; return 0; };
function versions(tags,prefix) {
  assert(prefixPattern.test(prefix),'Invalid tag prefix');
  return tags.filter(tag => tag.startsWith(prefix) && versionPattern.test(tag.slice(prefix.length))).map(tag => tag.slice(prefix.length));
}
export function nextVersion(tags,prefix,bump,baseline='0.0.0',headTags=[]) {
  assert(bumps.includes(bump),'Invalid release bump');
  const base = parts(baseline);
  const known = versions(tags,prefix);
  const atHead = versions(headTags,prefix);
  assert(atHead.length <= 1,'Multiple stable version tags at this source revision; resolve explicitly');
  if (atHead.length === 1) {
    assert(known.includes(atHead[0]),'HEAD tag missing from full tag list');
    return atHead[0];
  }
  const latest = known.map(parts).reduce((a,b)=>compare(a,b)>=0?a:b,base);
  const [major,minor,patch] = latest;
  const candidate = (bump==='major'?[major+1,0,0]:bump==='minor'?[major,minor+1,0]:[major,minor,patch+1]).join('.');
  parts(candidate);
  return candidate;
}
export function makePlan({metadata,tags,headTags=[],prefix='v',baseline='0.0.0',sha,repository}) {
  validateMetadata(metadata);
  assert(shaPattern.test(sha),'Expected full lowercase git commit SHA');
  assert(repositoryPattern.test(repository),'Expected owner/repository');
  const version = nextVersion(tags,prefix,metadata.release_type,baseline,headTags);
  return {schema_version:1,repository,source_sha:sha,tag_prefix:prefix,version,tag:prefix+version,metadata};
}
export function validatePlan(plan) {
  fields(plan,['schema_version','repository','source_sha','tag_prefix','version','tag','metadata'],'plan');
  assert(plan.schema_version===1 && repositoryPattern.test(plan.repository) && shaPattern.test(plan.source_sha) && typeof plan.tag_prefix==='string' && prefixPattern.test(plan.tag_prefix),'Invalid plan');
  parts(plan.version);
  assert(plan.tag===plan.tag_prefix+plan.version,'Tag and version do not match');
  validateMetadata(plan.metadata);
  return plan;
}
export function verifyEvidence(plan,evidence) {
  validatePlan(plan);
  fields(evidence,['environment','verified','source_sha','available_at','artifact_kind','artifact_digest','verification_reference'],'deployment evidence');
  assert(evidence.environment==='production' && evidence.verified===true,'Production availability has not been verified');
  assert(evidence.source_sha===plan.source_sha,'Deployed source revision does not match release');
  assert(safeDate(evidence.available_at) && Date.parse(evidence.available_at)<=Date.now()+60000,'Invalid production availability timestamp');
  assert(['container','web','package'].includes(evidence.artifact_kind),'Unsupported artifact kind');
  if (evidence.artifact_kind==='container') assert(/^sha256:[0-9a-f]{64}$/.test(evidence.artifact_digest??''),'Container verification requires the actual artifact digest');
  if (evidence.artifact_digest!==undefined) assert(/^sha256:[0-9a-f]{64}$/.test(evidence.artifact_digest),'Invalid digest');
  text(evidence.verification_reference,250,'verification reference');
  return evidence;
}
export function makeOutputs(plan,evidence) {
  verifyEvidence(plan,evidence);
  const m=plan.metadata;
  if (!m.public) return {release_notes:'Internal release. No public changelog entry.\n',changelog:null};
  const sourceKey='github:'+plan.repository+':'+plan.tag;
  const suffix=createHash('sha256').update(sourceKey).digest('hex').slice(0,12);
  const entry={
    status:'published',
    slug:m.product_key+'-'+plan.version.replaceAll('.','-')+'-'+suffix,
    product_key:m.product_key,
    product_label:m.product_label,
    version:plan.version,
    title:m.title,
    summary:m.summary,
    released_at:evidence.available_at,
    source_type:'github',
    source_key:sourceKey
  };
  const changes=m.changes.map((c,i)=>({...c,sort:(i+1)*10}));
  const release_notes=m.title+'\n\n'+m.summary+'\n\n'+changes.map(c=>'- '+c.type_key+': '+c.title+(c.description?' — '+c.description:'')).join('\n')+'\n';
  return {release_notes,changelog:{entry,changes}};
}
const git = (args, cwd) => execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const gh = (args, cwd) => execFileSync('gh',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const readJSON = path => JSON.parse(readFileSync(path,'utf8'));
function write(path,value) { mkdirSync(dirname(resolve(path)),{recursive:true});writeFileSync(path,value,'utf8'); }
const lines = s => s ? s.split(/\r?\n/) : [];
function options(args,allowed) {
  assert(args.length%2===0,'Expected --option value pairs');
  const out={};
  for(let i=0;i<args.length;i+=2) {
    const key=args[i].replace(/^--/,'');
    assert(args[i].startsWith('--') && allowed.includes(key) && out[key]===undefined && args[i+1],'Invalid or duplicate option');
    out[key]=args[i+1];
  }
  return out;
}
function required(o,key){assert(o[key],'Missing --'+key);return o[key];}
export function publishGitHub(plan,evidence,notesPath,cwd) {
  verifyEvidence(plan,evidence);
  assert(git(['rev-parse','HEAD'],cwd)===plan.source_sha,'Checkout must match release source revision');
  assert(process.env.GITHUB_REPOSITORY===plan.repository,'Release repository does not match GitHub Actions context');
  assert(process.env.GITHUB_REF_NAME===process.env.SUNCOAST_PRODUCTION_BRANCH && !!process.env.SUNCOAST_PRODUCTION_BRANCH,'Release checkout is not the configured production branch');
  const ref='refs/tags/'+plan.tag;
  const remote=()=>lines(git(['ls-remote','--tags','origin',ref,ref+'^{}'],cwd)).map(line=>line.split(/\s+/));
  const verifyTag=records=>{
    const target=records.find(r=>r[1]===ref+'^{}')??records.find(r=>r[1]===ref);
    assert(target && target[0]===plan.source_sha,'Existing release tag targets another source revision');
  };
  let records=remote();
  if (!records.length) {
    try { git(['push','origin',plan.source_sha+':'+ref],cwd); }
    catch (e) { if (!remote().length) throw e; }
    records=remote();
  }
  verifyTag(records);
  const view=()=>JSON.parse(gh(['release','view',plan.tag,'--repo',plan.repository,'--json','tagName,isDraft,isPrerelease'],cwd));
  let existing;
  try { existing=view(); } catch { /* create may be needed; failures still fail closed */ }
  if (!existing) {
    try { gh(['release','create',plan.tag,'--repo',plan.repository,'--verify-tag','--title',plan.tag,'--notes-file',resolve(notesPath)],cwd); }
    catch(e) { try { existing=view(); } catch { throw e; } }
  }
  existing=existing??view();
  assert(existing.tagName===plan.tag && !existing.isDraft && !existing.isPrerelease,'Existing release is not a stable published release');
  verifyTag(remote());
}
function main() {
  const [command,...args]=process.argv.slice(2);
  if (command==='prepare') {
    const o=options(args,['metadata','output','prefix','baseline','repository','cwd']);
    const cwd=resolve(o.cwd??'.');
    const plan=makePlan({metadata:readJSON(resolve(cwd,required(o,'metadata'))),tags:lines(git(['tag','--list'],cwd)),headTags:lines(git(['tag','--points-at','HEAD'],cwd)),prefix:o.prefix??'v',baseline:o.baseline??'0.0.0',sha:git(['rev-parse','HEAD'],cwd),repository:o.repository??process.env.GITHUB_REPOSITORY});
    write(required(o,'output'),JSON.stringify(plan,null,2)+'\n');
    if(process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,'version='+plan.version+'\ntag='+plan.tag+'\nsource_sha='+plan.source_sha+'\npublic='+plan.metadata.public+'\n');
    console.log('Prepared '+plan.tag+' for '+plan.source_sha);
  } else if (command==='finalize' || command==='publish-github') {
    const o=options(args,['plan','evidence','notes','changelog','cwd']);
    const plan=readJSON(required(o,'plan')), evidence=readJSON(required(o,'evidence'));
    const result=makeOutputs(plan,evidence);
    const notes=required(o,'notes');
    write(notes,result.release_notes);
    write(required(o,'changelog'),JSON.stringify(result.changelog,null,2)+'\n');
    if(command==='publish-github') publishGitHub(plan,evidence,notes,resolve(o.cwd??'.'));
    console.log((command==='publish-github'?'GitHub release verified: ':'Finalized release payload: ')+plan.tag);
  } else fail('Use prepare, finalize, or publish-github');
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); } catch(e) { console.error('Release automation failed: '+e.message); process.exitCode=1; }
}
