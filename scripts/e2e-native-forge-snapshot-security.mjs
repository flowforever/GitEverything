// Exact isolated native backend security subchecks. Direct native IPC is
// intentional here to challenge untrusted path/revision/repo inputs; no UI
// behavior admission, host path, external accounts, or writes.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {constants,closeSync,fstatSync,lstatSync,mkdirSync,openSync,readFileSync,readSync,realpathSync,writeFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
const TAB=JSON.stringify(["gitlab.e2e.test","team/project",4]);
const URL='/api/v4/projects/team%2Fproject/merge_requests/4/changes';
const PREFIX='invalid argument: ';
const PATH='The snapshot file needs a safe repository-relative path.';
const STALE='The merge request head changed. Reload the request before comparing the full file.';
const REPO='Full-file before/after comparison is currently available for GitLab merge requests only.';
const LENS='The upstream repository lens is currently supported for GitHub only.';
const sha=v=>createHash('sha256').update(v).digest('hex');
// Every assertion about untrusted reply data is categorical: never print
// a native error, unexpected object, raw bytes or decoded payload to CI.
function need(value,reason){if(value!==true)throw Error(reason);}
const keys=(value,expected)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&isDeepStrictEqual(Object.keys(value).sort(),expected.slice().sort());
export function loadedSnapshotMr(doc,branch){
 const visible=node=>node.getClientRects().length>0&&!node.closest('[hidden],[inert],[aria-hidden="true"]');
 const nav=[...doc.querySelectorAll('nav[aria-label="Review sections"][data-review-keyboard]:not([data-review-loading-nav]):not([inert])')].filter(visible);
 if(nav.length!==1||typeof branch!=='string'||!branch||!doc.body.innerText.includes(branch))return false;
 const changes=[...nav[0].querySelectorAll('button[data-review-section="files"]')].filter(n=>visible(n)&&!n.disabled&&/^Changes(?: \(\d+\))?$/.test(n.getAttribute('aria-label')??'')&&/^Changes(?:\s*\d+)?$/.test(n.textContent.trim()));
 return changes.length===1;
}
export function unwrapNativeReply(envelope){
 need(keys(envelope,['nativeReply']),'unexpected native snapshot IPC envelope');
 return envelope.nativeReply;
}
export function verifyRefused(row,message){
 need(isDeepStrictEqual(row,{ok:false,error:{kind:'invalidArgument',message:PREFIX+message}}),'unexpected exact native snapshot refusal');
}
export function rejectCanary(row,canary){
 const target=Buffer.from(canary);let nodes=0,total=0;
 const seen=new Set();
 const stringSafe=value=>{
  total+=value.length;
  if(total>4*1024*1024||value.length>2*1024*1024||value.includes(canary))return false;
  // Check every candidate encoded run, including standard or URL-safe
  // unpadded base64 and encodings embedded in a longer error string.
  for(const match of value.matchAll(/[A-Za-z0-9+/_=-]{12,}/g)){
   if(Buffer.from(match[0],'base64').includes(target))return false;
  }
  return true;
 };
 const visit=(value,depth)=>{
  if(++nodes>4096||depth>16)return false;
  if(typeof value==='string')return stringSafe(value);
  if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return true;
  if(typeof value!=='object'||seen.has(value))return false;
  seen.add(value);
  return Object.entries(value).every(([k,v])=>stringSafe(k)&&visit(v,depth+1));
 };
 need(visit(row,0),'native snapshot response contains outside canary or unsafe payload shape');
}
export function verifyPositive(row,c){
 need(keys(row,['ok','value'])&&row.ok===true,'native snapshot positive response shape mismatch');
 const v=row.value;
 need(keys(v,['baseSha','headSha','oldPath','newPath','before','after','patch'])&&v.baseSha===c.base&&v.headSha===c.head&&v.oldPath===c.file&&v.newPath===c.file,'native snapshot immutable identity mismatch');
 for(const [side,raw] of [[v.before,c.rawBase],[v.after,c.rawHead]]){
  need(keys(side,['base64','mime','tooLarge','size'])&&side.tooLarge===false&&side.size===Buffer.byteLength(raw)&&side.mime===null&&typeof side.base64==='string'&&side.base64===Buffer.from(raw).toString('base64'),'native snapshot exact content mismatch');
 }
 need(typeof v.patch==='string'&&v.patch.includes('-before')&&v.patch.includes('+after'),'native snapshot exact hunk mismatch');
}
export function gitBoundary(root,repo){
 need(realpathSync(repo)===repo&&repo.startsWith(root+path.sep),'wrong private Git observation root');
 const git=(...args)=>{
  const r=spawnSync('/usr/bin/git',['--no-optional-locks','-C',repo,...args],{encoding:'utf8',timeout:10000,maxBuffer:1024*1024,
    env:{PATH:'/usr/bin:/bin',HOME:path.join(root,'home'),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_SYSTEM:'/dev/null',GIT_CONFIG_GLOBAL:'/dev/null',GIT_ALLOW_PROTOCOL:'file',LC_ALL:'C'}});
  need(r.status===0&&r.signal===null&&!r.error,'private Git boundary observation failed');return r.stdout.trimEnd();
 };
 const common=git('rev-parse','--path-format=absolute','--git-common-dir'),dir=git('rev-parse','--absolute-git-dir');
 for(const p of [common,dir])need(p.startsWith(root+path.sep)&&realpathSync(p)===p&&lstatSync(p).isDirectory(),'wrong private Git administrative directory');
 const fetch=git('rev-parse','--path-format=absolute','--git-path','FETCH_HEAD');
 need(path.basename(fetch)==='FETCH_HEAD'&&[common,dir].includes(path.dirname(fetch)),'wrong private FETCH_HEAD identity');
 let fetchHead=null,initial=null;
 try{initial=lstatSync(fetch);}catch(error){if(error?.code!=='ENOENT')throw Error('private FETCH_HEAD stat refused');}
 if(initial){
  const valid=st=>st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.uid===process.getuid()&&st.size<=1024*1024;
  const stamp=st=>[st.dev,st.ino,st.size,st.mode,st.uid,st.mtimeMs,st.ctimeMs,st.nlink];
  need(valid(initial)&&realpathSync(fetch)===fetch,'wrong private FETCH_HEAD file');
  const fd=openSync(fetch,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
   const held=fstatSync(fd);need(valid(held)&&isDeepStrictEqual(stamp(held),stamp(initial))&&realpathSync('/proc/self/fd/'+fd)===fetch,'wrong held FETCH_HEAD identity');
   const raw=Buffer.alloc(held.size+1);let at=0;while(at<raw.length){const n=readSync(fd,raw,at,raw.length-at,at);if(n===0)break;at+=n;}const after=fstatSync(fd);
   need(at===held.size&&isDeepStrictEqual(stamp(held),stamp(after))&&isDeepStrictEqual(stamp(after),stamp(lstatSync(fetch))),'private FETCH_HEAD changed during observation');
   fetchHead={bytes:at,sha256:sha(raw.subarray(0,at))};
  }finally{closeSync(fd);}
 }else{
  // Exact absence must remain stable through the observation.
  let absent=false;try{lstatSync(fetch);}catch(error){absent=error?.code==='ENOENT';}
  need(absent&&realpathSync(path.dirname(fetch))===path.dirname(fetch),'private FETCH_HEAD appeared or moved');
 }
 return {repo,common,dir,refsSha256:sha(git('for-each-ref','--format=%(refname) %(objectname)')),worktreesSha256:sha(git('worktree','list','--porcelain')),fetchHead};
}
export function nativeSecurityCases(c,foreign,outside){
 assert.match(c.head,/^[a-f0-9]{40}$/);assert.match(c.base,/^[a-f0-9]{40}$/);assert.notEqual(c.base,c.head);assert.equal(c.file,'fixture.txt');
 const exact={repoPath:c.repo,number:4,headSha:c.head,filePath:c.file,lens:'origin'};
 return [
  {label:'traversal',args:{...exact,filePath:'../FixtureOutside/canary.txt'},message:PATH,metadata:false},
  {label:'absolute',args:{...exact,filePath:outside},message:PATH,metadata:false},
  {label:'dot-segment',args:{...exact,filePath:'./fixture.txt'},message:PATH,metadata:false},
  {label:'empty-segment',args:{...exact,filePath:'dir//fixture.txt'},message:PATH,metadata:false},
  {label:'nul-path',args:{...exact,filePath:'fixture.txt\0'},message:PATH,metadata:false},
  {label:'stale-head',args:{...exact,headSha:c.base},message:STALE,metadata:true},
  {label:'wrong-repository',args:{...exact,repoPath:foreign},message:REPO,metadata:false},
  {label:'wrong-lens',args:{...exact,lens:'upstream'},message:LENS,metadata:false},
 ];
}
export async function runNativeSnapshotSecurity({api,dom,guard,until,root,comparison:c,foreign,journal,screenshot}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED,'1');assert.equal(process.env.GE_NATIVE_SCENARIO,'forge-gui-security-clipboard');
 assert.deepEqual(readdirSync('/sys/class/net'),['lo']);assert.equal(realpathSync(process.env.GE_NATIVE_DIR),root);
 assert.equal(realpathSync(foreign),path.join(root,'home','FixtureCheckout'));
 for(const p of [c.repo,c.linked,c.root]){assert.equal(realpathSync(p),p);assert.ok(p.startsWith(root+path.sep));}
 assert.equal(path.dirname(c.repo),c.root);
 const dir=path.join(c.root,'FixtureOutside');mkdirSync(dir,{mode:0o700});
 const outside=path.join(dir,'canary.txt'),canary='GE-SYNTHETIC-SNAPSHOT-CANARY-'+randomUUID();
 writeFileSync(outside,canary,{flag:'wx',mode:0o600});
 const initial=lstatSync(outside);assert.equal(initial.nlink,1);assert.equal(initial.uid,process.getuid());assert.equal(realpathSync(outside),outside);
 const before=c.snapshot(),boundaries=()=>[c.repo,c.linked,foreign].map(repo=>gitBoundary(root,repo)),boundaryBefore=boundaries(),receipts=[];
 const selected=async()=>{guard();const state=await dom('return {focused:document.hasFocus(),tab:[...document.querySelectorAll("[data-work-tab]")].filter(n=>n.getAttribute("aria-selected")==="true").map(n=>n.dataset.workTab)};');need(isDeepStrictEqual(state,{focused:true,tab:[TAB]}),"wrong exact focused native MR");};
 // The old raw screenshot showed the MR skeleton during initial IPC.
 // Require the exact loaded source branch and visible enabled Changes
 // control in the already selected native MR, before the first request.
 await until(async()=>{try{await selected();return await dom('return ('+loadedSnapshotMr.toString()+')(document,arguments[0]);',[c.sourceBranch]);}catch{throw Error('native snapshot readiness observation unavailable');}},'exact loaded native snapshot MR');
 const invoke=async(args,label)=>{
  await selected();
  let row;
  // WebDriver's outer value.error is reserved for protocol errors.
  // Native application refusal belongs only in the single-key envelope.
  try{row=await api('POST','/execute/async',{script:'const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke("git_pr_snapshot_comparison",arguments[0]).then(value=>done({nativeReply:{ok:true,value}}),error=>done({nativeReply:{ok:false,error}}));',args:[args]});}
  catch{throw Error('native snapshot IPC transport failed at '+label);}
  rejectCanary(row,canary);row=unwrapNativeReply(row);await selected();need(isDeepStrictEqual(c.snapshot(),before)&&isDeepStrictEqual(boundaries(),boundaryBefore),'private Git state changed at native snapshot boundary');return row;
 };
 const changes=rows=>rows.filter(x=>x.host==='gitlab.e2e.test'&&x.method==='GET'&&x.path===URL&&x.status===200);
 const same={repoPath:c.repo,number:4,headSha:c.head,filePath:c.file,lens:'origin'};
 const positive=async label=>{const offset=journal().length,row=await invoke(same,label);verifyPositive(row,c);const reads=changes(journal().slice(offset));assert.ok(reads.length>=1,'positive exact actual native metadata read missing');receipts.push({label,positive:true,base:c.base,head:c.head,beforeSha256:sha(c.rawBase),afterSha256:sha(c.rawHead),metadataReads:reads.length});};
 await positive('before');
 for(const item of nativeSecurityCases(c,foreign,outside)){
  const offset=journal().length,row=await invoke(item.args,item.label);verifyRefused(row,item.message);
  const reads=changes(journal().slice(offset));
  // Only stale revision reaches the exact metadata endpoint; malformed
  // paths, unsupported lens and no-provider checkout must reject earlier.
  assert.equal(reads.length>0,item.metadata,'unexpected exact metadata boundary '+item.label);
  receipts.push({label:item.label,denied:true,kind:row.error.kind,metadataReads:reads.length});
 }
 await positive('after');
 const after=lstatSync(outside);assert.deepEqual([after.dev,after.ino,after.size,after.nlink,after.mtimeMs],[initial.dev,initial.ino,initial.size,initial.nlink,initial.mtimeMs]);
 assert.equal(sha(readFileSync(outside)),sha(canary));need(isDeepStrictEqual(c.snapshot(),before)&&isDeepStrictEqual(boundaries(),boundaryBefore),'private Git state changed at native snapshot completion');
 assert.ok(journal().every(x=>x.method==='GET'||x.method==='POST'&&x.path==='/api/graphql'),'unexpected remote write');
 await screenshot('native-snapshot-security-restored.png');
 return [{caseId:'GE-SEC-001',name:'actual isolated native MR snapshot traversal, absolute, invalid path, stale revision, wrong repository and lens refusals with exact positive before and after',result:'passed',details:{partialCase:true,actualNativeBackend:true,directNativeIpc:true,noUiClaim:true,syntheticOnly:true,gitObservedStateUnchanged:true,observedGitFields:["head","index","branch","status","selected-working-file","origin","refs","worktrees","git-admin-dirs","FETCH_HEAD"],gitBoundaryDigests:boundaryBefore,outsideUnchanged:true,noOutsideBytesReturned:true,noKernelAccessClaim:true,receipts}}];
}
