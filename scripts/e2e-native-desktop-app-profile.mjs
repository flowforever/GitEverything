// Actual frozen WebView2/WKWebView, separate private old profile for every mode.
// Seed only documented app data before launch; no product mock, account, picker,
// signed install, physical reader or OS-global keyboard claim.
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {lstatSync,realpathSync,readdirSync,readFileSync,writeFileSync,renameSync,mkdirSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {legacyFixture,readSettingsDamageState,settingsDamageState} from './e2e-native-app-global.mjs';
import {assertExactIsolatedProfile,decodeScreenshot,normalizeFixturePath,paletteReady} from './e2e-native-app-preferences-winmac.mjs';
import {desktopDiagnosticStore,validateWindowsDiagnosticAcl,windowsDiagnosticAclScript} from './e2e-native-diagnostics-privacy.mjs';
import {fixtureGit,fixtureSnapshot} from './e2e-native-git-gap-fixtures.mjs';
import {verifyDesktopInstrumentation} from './e2e-native-desktop-frozen-proof.mjs';
import {sourceIdentity} from './e2e-source-identity.mjs';
import {createNativeClick} from './e2e-native-click.mjs';
export const MODES=Object.freeze(['missing','empty','mixed','damage']);
const scenario='desktop-app-profile-batch',memoryFile='last-checkout.json',files=['settings.json','pr-review-drafts.json','mr-chats.json'];
const badKey='fixture-malformed-record',bad={path:42,mainPath:null,at:'invalid',sentinel:'retain byte-equivalent record'};
const damaged='{"damaged":',torn='{"settings":{"fixture-deliberately-truncated":';
const norm=v=>normalizeFixturePath(v),exact=(a,b)=>JSON.stringify(a)===JSON.stringify(b),sha=b=>createHash('sha256').update(b).digest('hex');
const identity=p=>fixtureGit(p,'rev-parse','--path-format=absolute','--git-common-dir');
const write=(out,name,value)=>writeFileSync(path.join(out,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
function owned(file,missing=false){
 let st;try{st=lstatSync(file);}catch(e){if(missing&&e.code==='ENOENT')return null;throw e;}
 assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size<1024*1024);assert.equal(norm(realpathSync(file)),norm(file));
 if(process.platform==='darwin')assert.equal(st.uid,process.getuid());
 return readFileSync(file);
}
function acl(paths){
 if(process.platform!=='win32'){for(const p of paths){const s=lstatSync(p);assert.equal(s.uid,process.getuid());assert.equal(s.mode&0o077,0);}return;}
 const payload=Buffer.from(windowsDiagnosticAclScript(),'utf16le').toString('base64');
 const r=spawnSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',payload],{encoding:'utf8',timeout:15000,env:{...process.env,GE_DIAGNOSTIC_ACL_PATHS:JSON.stringify(paths)}});
 assert.equal(r.status,0,'actual private owner/ACL refused: '+String(r.stderr).slice(0,500));validateWindowsDiagnosticAcl(JSON.parse(r.stdout),paths);
}
function scope(){
 const e=process.env,win=process.platform==='win32';
 assert.ok(win||process.platform==='darwin');assert.equal(e.GITHUB_ACTIONS,'true');assert.equal(e.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(e.RUNNER_OS,win?'Windows':'macOS');assert.equal(e.GITHUB_REPOSITORY,'flowforever/GitEverything');assert.equal(e.GITHUB_REF,win?'refs/heads/test/e2e-native-functional-frozen-windows-retry':'refs/heads/test/e2e-native-functional-frozen');assert.equal(e.GITHUB_EVENT_NAME,'workflow_dispatch');
 assert.equal(e.GE_FROZEN_DESKTOP_SCENARIO,scenario);assert.equal(e.GE_NATIVE_DESKTOP_GIT_SCENARIO,scenario);assert.equal(e.GE_FROZEN_DESKTOP_RUNTIME,'1');assert.ok(MODES.includes(e.GE_APP_PROFILE_MODE));
 assert.equal(e.GIT_ALLOW_PROTOCOL,'file');assert.equal(e.GIT_CONFIG_NOSYSTEM,'1');
 for(const k of ['GH_TOKEN','GITHUB_TOKEN','GLAB_TOKEN','GITLAB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','GITLAB_ACCESS_TOKEN','GLAB_ACCESS_TOKEN','GITHUB_PAT','GH_HOST','GL_HOST','GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_CONFIG','GIT_CONFIG_COUNT','GIT_CONFIG_PARAMETERS','GIT_CONFIG_SYSTEM'])assert.ok(!e[k],k);
 const root=realpathSync(e.GE_NATIVE_DIR),repo=path.join(root,'home','FixtureCheckout'),profile=path.join(root,'profile'),out=realpathSync(e.GE_E2E_OUTPUT_DIR),mode=e.GE_APP_PROFILE_MODE;
 assert.equal(norm(path.dirname(root)),norm(realpathSync(e.RUNNER_TEMP)));assert.match(path.basename(root),win?/^ge-native-e2e-[a-f0-9]{32}$/:/^ge-native-mac\.[a-zA-Z0-9]+$/);
 assert.equal(norm(repo),norm(e.GE_NATIVE_REPO));assert.equal(norm(profile),norm(e.GE_NATIVE_PROFILE));assert.equal(norm(out),norm(path.join(e.RUNNER_TEMP,'ge-native-frozen-'+(win?'windows':'macos')+'-'+scenario+'-evidence',mode)));
 for(const d of [root,repo,profile,path.join(root,'gh-config'),path.join(root,'glab-config'),out]){const s=lstatSync(d);assert.ok(s.isDirectory()&&!s.isSymbolicLink());assert.equal(norm(realpathSync(d)),norm(d));}
 assert.equal(norm(e.GH_CONFIG_DIR),norm(path.join(root,'gh-config')));assert.equal(norm(e.GLAB_CONFIG_DIR),norm(path.join(root,'glab-config')));assert.ok(!existsSync(path.join(e.GH_CONFIG_DIR,'hosts.yml')));
 assert.equal(norm(e.GIT_CONFIG_GLOBAL),norm(win?path.join(root,'gitconfig'):'/dev/null'));assert.equal(fixtureGit(repo,'remote'),'');
 assert.equal(e.HTTP_PROXY,'http://127.0.0.1:1');assert.equal(e.HTTPS_PROXY,e.HTTP_PROXY);assert.equal(e.ALL_PROXY,e.HTTP_PROXY);assert.equal(e.NO_PROXY,'127.0.0.1,localhost');
 return {root,repo,profile,out,mode,win};
}
export function verifyMemory(raw,seed,final=false,now=Date.now(),normalize=norm){
 assert.ok(raw&&typeof raw==='object'&&!Array.isArray(raw));
 const p=raw[seed.identity];assert.ok(p&&Object.keys(p).sort().join(',')==='at,mainPath,path');assert.equal(normalize(p.path),normalize(seed.repo));assert.equal(normalize(p.mainPath),normalize(seed.repo));assert.ok(Number.isSafeInteger(p.at)&&p.at>=seed.start&&p.at<=now);
 if(seed.sibling){const s=seed.sibling,r=raw[s.id];assert.deepEqual(Object.keys(raw).sort(),[seed.identity,s.id,badKey].sort());assert.deepEqual(raw[badKey],bad);assert.ok(r&&Object.keys(r).sort().join(',')==='at,mainPath,path');
  assert.equal(normalize(r.path),normalize(s.linked));assert.equal(normalize(r.mainPath),normalize(s.main));if(final)assert.ok(Number.isSafeInteger(r.at)&&r.at>=seed.start&&r.at<=now);else assert.deepEqual(r,s.entry);
 }else assert.deepEqual(Object.keys(raw),[seed.identity]);
 return true;
}
function sibling(f){
 const main=path.join(f.root,'home','FixtureSibling'),linked=path.join(f.root,'home','FixtureSiblingLinked');
 mkdirSync(main,{mode:0o700});fixtureGit(main,'init','-b','main');fixtureGit(main,'config','user.name','GitEverything Test');fixtureGit(main,'config','user.email','test@example.invalid');fixtureGit(main,'config','commit.gpgsign','false');fixtureGit(main,'config','core.autocrlf','false');
 writeFileSync(path.join(main,'sibling.txt'),'independent fixture sibling\n',{flag:'wx'});fixtureGit(main,'add','sibling.txt');fixtureGit(main,'commit','-m','sibling fixture');fixtureGit(main,'worktree','add','-b','remembered-sibling',linked);
 const id=identity(main);assert.equal(identity(linked),id);
 return {main,linked,id,entry:{path:linked,mainPath:main,at:Date.now()-60_000},mainGit:fixtureSnapshot(main,'sibling.txt'),linkedGit:fixtureSnapshot(linked,'sibling.txt')};
}
function seed(){
 const f=scope();assert.deepEqual(readdirSync(f.profile),[]);desktopDiagnosticStore(process.env,f.profile);
 const value=legacyFixture(f.repo),s=f.mode==='mixed'?sibling(f):null;
 if(s)value['settings.json'].settings.recentRepos.push({path:s.main,name:'FixtureSibling',alias:'Legacy Sibling Alias',pinned:false,lastOpenedAt:'2026-01-01T00:00:00Z'});
 for(const n of files)writeFileSync(path.join(f.profile,n),JSON.stringify(value[n]),{flag:'wx',mode:0o600});
 const optional=path.join(f.profile,memoryFile);
 if(f.mode==='empty')writeFileSync(optional,'',{flag:'wx',mode:0o600});
 if(f.mode==='damage')writeFileSync(optional,damaged,{flag:'wx',mode:0o600});
 if(s)writeFileSync(optional,JSON.stringify({[s.id]:s.entry,[badKey]:bad}),{flag:'wx',mode:0o600});
 const bytes=owned(optional,true);acl([f.root,f.profile,...files.map(n=>path.join(f.profile,n)),...(bytes!==null?[optional]:[])]);
 const r={mode:f.mode,root:f.root,repo:f.repo,profile:f.profile,identity:identity(f.repo),start:Date.now(),primaryGit:fixtureSnapshot(f.repo,'e2e-file.txt'),sibling:s,memoryHash:bytes===null?null:sha(bytes),otherHashes:Object.fromEntries(files.map(n=>[n,sha(owned(path.join(f.profile,n)))]))};
 write(f.out,'desktop-profile-seed.json',r);
}
function verifyOld(f,s,afterSibling=false){
 const v=JSON.parse(owned(path.join(f.profile,'settings.json'))),x=v.settings;
 assert.deepEqual(v['legacy-retained'],{sentinel:'retain-exact'});assert.equal(x.theme,'dark');assert.equal(x.analyticsEnabled,false);assert.equal(x.uiLanguage,'en');
 const expected=[norm(f.repo),...(s.sibling?[norm(s.sibling.main)]:[])],rows=x.recentRepos.map(r=>norm(r.path));
 assert.equal(rows.length,new Set(rows).size);assert.ok(expected.every(p=>rows.includes(p)));assert.ok(rows.every(p=>expected.includes(p)||(afterSibling&&s.sibling&&p===norm(s.sibling.linked))));
 assert.ok(x.recentRepos.some(r=>norm(r.path)===norm(f.repo)&&r.alias==='Legacy Fixture Alias'&&r.pinned===true));if(s.sibling)assert.ok(x.recentRepos.some(r=>norm(r.path)===norm(s.sibling.main)&&r.alias==='Legacy Sibling Alias'));
 assert.deepEqual([...new Set(x.myWorkWatchedMergeRequests.filter(v=>typeof v==='string').map(v=>v.trim()).filter(Boolean))],['https://gitlab.e2e.test/team/project/-/merge_requests/4']);
 const hashes=Object.fromEntries(files.slice(1).map(n=>[n,sha(owned(path.join(f.profile,n)))]));for(const [n,h] of Object.entries(hashes))assert.equal(h,s.otherHashes[n]);
 return {hashes,retained:v['legacy-retained'],theme:x.theme,language:x.uiLanguage,analytics:x.analyticsEnabled,hideAi:x.hideAi===true,watch:x.myWorkWatchedMergeRequests,recent:x.recentRepos.map(({path,alias,pinned})=>({path,alias,pinned}))};
}
function replaceSettings(f,expected,replacement){
 desktopDiagnosticStore(process.env,f.profile);const file=path.join(f.profile,'settings.json');acl([file]);assert.equal(owned(file).toString(),expected);
 const temp=path.join(f.profile,'.fixture-settings-'+randomUUID());writeFileSync(temp,replacement,{flag:'wx',mode:0o600});acl([temp]);renameSync(temp,file);assert.equal(owned(file).toString(),replacement);acl([file]);
}
function assertRuntimeProcess(f,r){
 const expected=process.env.GE_NATIVE_BIN;
 if(f.win){
  const command='$ErrorActionPreference="Stop";$p=Get-Process -Id '+r.pid+';$s=@(Get-NetTCPConnection -LocalPort 4444 -State Listen);@{path=$p.Path;pid=$p.Id;listeners=@($s|ForEach-Object {@{pid=$_.OwningProcess;address=$_.LocalAddress}})}|ConvertTo-Json -Depth 4 -Compress';
  const read=spawnSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8',timeout:15000});
  assert.equal(read.status,0);const p=JSON.parse(read.stdout);assert.equal(p.pid,r.pid);assert.equal(norm(p.path),norm(expected));assert.deepEqual(p.listeners,[{pid:r.pid,address:'127.0.0.1'}]);
 }else{
  const p=spawnSync('ps',['-p',String(r.pid),'-o','comm='],{encoding:'utf8',timeout:10000});assert.equal(p.status,0);assert.equal(p.stdout.trim(),expected);
  const l=spawnSync('lsof',['-nP','-a','-p',String(r.pid),'-iTCP:4444','-sTCP:LISTEN','-Fn'],{encoding:'utf8',timeout:10000});assert.equal(l.status,0);assert.deepEqual(l.stdout.split(/\r?\n/).filter(x=>x.startsWith('n')),['n127.0.0.1:4444']);
 }
}
function actualRuntime(f){
 const r=JSON.parse(readFileSync(path.join(f.out,f.win?'runtime-identity.json':'runtime-identity-seeded.json'),'utf8')),p=JSON.parse(readFileSync(path.join(f.out,'frozen-desktop-provenance.json'),'utf8'));
 verifyDesktopInstrumentation(f.out,JSON.parse(readFileSync(path.join(f.out,'test-instrumentation.json'),'utf8')));
 assert.equal(p.scenario,scenario);assert.equal(r.pid,Number(process.env.GE_NATIVE_PID));assert.equal(r.sha256,p.historicalBuild.binarySha256);assert.equal(r.listener,'127.0.0.1:4444');
 if(f.win){assert.equal(norm(r.path),norm(process.env.GE_NATIVE_BIN));assert.equal(norm(r.profile),norm(f.profile));}
 else{const id=readFileSync(path.join(f.out,'test-webview-id.txt'),'utf8').trim();assert.match(id,/^[0-9a-f]{32}$/);assert.equal(id,process.env.GE_NATIVE_WEBVIEW_ID);const log=readFileSync(path.join(f.out,'app-seeded.log'),'utf8').split(/\r?\n/);assert.ok(log.includes('GE_NATIVE_RUNTIME_PROFILE_APPLIED='+f.profile)&&log.includes('GE_NATIVE_WEBVIEW_ID_APPLIED='+id));}
 assertRuntimeProcess(f,r);return r;
}
async function run(){
 const f=scope(),src=sourceIdentity(),runtime=actualRuntime(f),s=JSON.parse(owned(path.join(f.out,'desktop-profile-seed.json')));
 assert.equal(s.mode,f.mode);assert.equal(norm(s.root),norm(f.root));assert.equal(norm(s.profile),norm(f.profile));assert.equal(norm(s.repo),norm(f.repo));assert.equal(s.identity,identity(f.repo));
 const guard=()=>{scope();assert.deepEqual(fixtureSnapshot(f.repo,'e2e-file.txt'),s.primaryGit);if(s.sibling){assert.equal(norm(s.sibling.main),norm(path.join(f.root,'home','FixtureSibling')));assert.equal(norm(s.sibling.linked),norm(path.join(f.root,'home','FixtureSiblingLinked')));assert.equal(identity(s.sibling.main),s.sibling.id);assert.equal(identity(s.sibling.linked),s.sibling.id);assert.deepEqual(fixtureSnapshot(s.sibling.main,'sibling.txt'),s.sibling.mainGit);assert.deepEqual(fixtureSnapshot(s.sibling.linked,'sibling.txt'),s.sibling.linkedGit);}};
 const report={schemaVersion:1,platform:f.win?'windows':'macos',scenario,mode:f.mode,layer:'native',scope:'actual frozen desktop native profile partial APP002, no signed installer or OS-global input claim',sourceSha:src.sourceSha,sourceTree:src.sourceTree,sourceIdentity:src,githubRunId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,runtime,checks:[]};
 let session;
 const call=async(method,endpoint,body)=>{const r=await fetch('http://127.0.0.1:4444'+endpoint,{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});if(r.status===204)return null;const j=await r.json();assert.ok(r.ok&&!j.value?.error,JSON.stringify(j.value));return j.value;};
 const api=(m,e,b)=>call(m,'/session/'+session+e,b);
 const until=async(fn,label,timeout=35000)=>{const deadline=Date.now()+timeout;let last;while(Date.now()<deadline){try{const v=await fn();if(v)return v;}catch(e){last=e;}await delay(150);}throw Error('Timed out '+label+(last?': '+last.message:''));};
 try{
  await until(async()=>(await call('GET','/status'))?.ready,'actual embedded driver',120000);
  const init=await call('POST','/session',{capabilities:{alwaysMatch:{browserName:'tauri','wdio:tauriServiceOptions':{windowLabel:'main'}}}});assert.ok(init.sessionId);session=init.sessionId;
  const dom=(script,args=[])=>api('POST','/execute/sync',{script,args});await until(()=>dom("return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'"),'actual native WebView',120000);
  const resolved=await api('POST','/execute/async',{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});assertExactIsolatedProfile(f.root,f.profile,resolved);desktopDiagnosticStore(process.env,resolved);
  const nativeClick=createNativeClick({api,dom,until,guard,label:'desktop old profile '+f.mode}),click=async(u,v)=>{assert.equal(await dom('return document.hasFocus()'),true);return nativeClick(u,v);},css=x=>click('css selector',x);
  const shot=async n=>writeFileSync(path.join(f.out,n+'.png'),decodeScreenshot(await api('GET','/screenshot')),{flag:'wx'});
  const active=()=>dom('return [...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]")).map(n=>n.dataset.workTab)');
  const tab=p=>JSON.stringify(['repository',norm(p)]),repos=async()=>{await css('[data-work-tab="repositories"]');await until(async()=>exact(await active(),['repositories']),'actual Repositories');};
  const row=async p=>{const rows=await dom("return [...document.querySelectorAll('#repo-list-listbox [data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.repoPath)");const matches=rows.filter(q=>norm(q)===norm(p));return matches.length===1?'[data-repo-path='+JSON.stringify(matches[0])+']':null;};
  const initial=verifyOld(f,s);await repos();
  const primary=await until(()=>row(f.repo),'exact legacy repo row');await until(()=>dom('return document.querySelector(arguments[0])?.innerText.includes("Legacy Fixture Alias")',[primary]),'retained actual legacy alias');await shot('desktop-profile-legacy-owner');
  await css(primary+' [role="option"]');await until(async()=>exact(await active(),[tab(f.repo)])&&await dom('return !!document.querySelector(\'[data-row="unstaged:e2e-file.txt"]\')'),'actual primary exact old repo opens');
  const optional=path.join(f.profile,memoryFile),read=()=>{const b=owned(optional,true);if(!b?.length)return null;try{return JSON.parse(b);}catch(e){if(e instanceof SyntaxError)return null;throw e;}};
  let loaded=null,final=null,damageReceipt=null;const observations=[];
  if(f.mode!=='damage'){loaded=await until(()=>{const raw=read();if(!raw)return false;verifyMemory(raw,s);return raw;},'actual optional memory persisted');final=loaded;}
  else {assert.equal(owned(optional).toString(),damaged);}
  if(s.sibling){
   const sib=s.sibling;await repos();const filter='input[aria-label="Filter repositories"]',id=await css(filter);
   await api('POST','/element/'+id+'/value',{text:sib.main,value:[...sib.main]});const target=await until(()=>row(sib.main),'exact filtered sibling');
   await until(()=>dom('const f=document.querySelector(arguments[0]),id=f?.getAttribute("aria-activedescendant");return document.activeElement===f&&document.hasFocus()&&!!id&&document.getElementById(id)?.closest("[data-repo-path]")===document.querySelector(arguments[1])&&document.querySelector(arguments[1])?.innerText.includes("Legacy Sibling Alias")',[filter,target]),'actual exact sibling filter focus');
   await until(()=>dom('return [...document.querySelectorAll(arguments[0]+" [title]")].filter(n=>n.getClientRects().length>0).some(n=>n.getAttribute("title")?.startsWith("Opens in worktree "+arguments[1]+". ")&&n.getAttribute("title")?.endsWith("opens the main workspace."))',[target,path.basename(sib.linked)]),'actual remembered valid sibling hint');await shot('desktop-profile-sibling-hint');
   guard();await api('POST','/element/'+id+'/value',{text:'\uE007',value:['\uE007']});await until(async()=>exact(await active(),[tab(sib.linked)]),'actual embedded Enter opens exact linked Worktree');
   final=await until(()=>{const raw=read();if(!raw||raw[sib.id]?.at===sib.entry.at)return false;verifyMemory(raw,s,true);return raw;},'valid sibling landing without malformed loss');await shot('desktop-profile-sibling-open');
  }
  if(f.mode==='damage'){
   // Use actual palette affordance, as in existing Win/Mac native preferences.
   const layouts=['horizontal','vertical','compact'];let mode=await dom('return document.querySelector("button.work-layout-toggle")?.dataset.layout');assert.ok(layouts.includes(mode));
   for(let i=0;i<3&&mode!=='vertical';i++){await css('button.work-layout-toggle[data-layout='+JSON.stringify(mode)+']');mode=layouts[(layouts.indexOf(mode)+1)%3];await until(()=>dom('return document.querySelector("button.work-layout-toggle")?.dataset.layout===arguments[0]',[mode]),'actual layout before palette');}
   assert.equal(mode,'vertical');await css('button[aria-label="Command palette"]');
   const search='[role="dialog"] input[aria-label="Search commands"]';
   const palette=()=>dom('const n=document.querySelector(arguments[0]);return {visibleInputs:[...document.querySelectorAll(arguments[0])].filter(x=>x.getClientRects().length>0).length,focused:document.activeElement===n,documentFocused:document.hasFocus(),value:n?.value,highlighted:[...document.querySelectorAll(\'[role="dialog"] [data-highlighted=true]\')].filter(x=>x.getClientRects().length>0).map(b=>b.querySelector("span")?.textContent.trim())}',[search]);
   await until(async()=>paletteReady(await palette(),''),'actual palette focus');const id=await css(search);await api('POST','/element/'+id+'/value',{text:'open settings',value:[...'open settings']});
   await until(async()=>{const p=await palette();return paletteReady(p,'open settings')&&exact(p.highlighted,['Open settings']);},'exact highlighted Settings command');
   guard();await api('POST','/element/'+id+'/value',{text:'\uE007',value:['\uE007']});await until(async()=>exact(await active(),['settings']),'actual Settings active');
   const general='nav[aria-label="Settings sections"] button[data-rail-item="general"]';await css(general);
   const state=async stage=>{const snap=await dom(`return (${readSettingsDamageState.toString()})(document,arguments[0])`,[general]);observations.push({stage,snapshot:snap});writeFileSync(path.join(f.out,'desktop-profile-damage-states.json'),JSON.stringify(observations,null,2));return snap;};
   const off=await until(async()=>{const a=await state('initial');return settingsDamageState(a,false,false)?a:false;},'actual clean original draft');
   await css('[id='+JSON.stringify(off.switchId)+'][role="switch"][data-slot="switch"]');await until(async()=>settingsDamageState(await state('draft'),true,true),'actual dirty changed draft');
   const before=owned(path.join(f.profile,'settings.json')).toString();verifyOld(f,s);replaceSettings(f,before,torn);
   const button='//button[normalize-space(.)="Save changes"]';await click('xpath',button);
   const error=await until(async()=>{const msg=await dom(`return [...document.querySelectorAll('[data-sonner-toast]')].filter(n=>n.getClientRects().length>0).map(n=>n.textContent.trim()).find(t=>t.startsWith("Couldn't save settings:")&&t.includes("Your changes are still here. Save again to retry."))??null`);return msg&&settingsDamageState(await state('failed-save'),true,true)?msg:null;},'actual visible failed save and retained unsaved draft');
   const failed=owned(path.join(f.profile,'settings.json')).toString();assert.equal(failed,torn);assert.equal(owned(optional).toString(),damaged);for(const n of files.slice(1))assert.equal(sha(owned(path.join(f.profile,n))),s.otherHashes[n]);await shot('desktop-profile-damage-refused');
   replaceSettings(f,torn,before);await click('xpath',button);
   await until(async()=>JSON.parse(owned(path.join(f.profile,'settings.json'))).settings.hideAi===true&&settingsDamageState(await state('retry'),true,false),'actual explicit Retry saves preserved old profile');
   const after=owned(path.join(f.profile,'settings.json')).toString();assert.equal(JSON.parse(after).settings.hideAi,true);assert.equal(owned(optional).toString(),damaged);await shot('desktop-profile-damage-retry');
   damageReceipt={before:sha(before),deliberateDamage:sha(torn),failed:sha(failed),after:sha(after),optionalHash:sha(owned(optional)),error,explicitFixtureRestore:true,explicitRetry:true};
  }
  const old=verifyOld(f,s,!!s.sibling);guard();assertRuntimeProcess(f,runtime);
  write(f.out,'desktop-profile-result.json',{mode:f.mode,initial,old,loaded,final,damageReceipt,actualSeededRegistrationOpened:true,actualRememberedSiblingOpened:!!s.sibling,gitSnapshots:{primary:fixtureSnapshot(f.repo,'e2e-file.txt'),...(s.sibling?{main:fixtureSnapshot(s.sibling.main,'sibling.txt'),linked:fixtureSnapshot(s.sibling.linked,'sibling.txt')}:{})}});
  report.checks.push({id:'GE-APP-002',name:'actual desktop retained legacy profile '+f.mode,details:{partial:true,mode:f.mode,actualNativeWebView:true,notInstaller:true,seededRegistrationOnly:true,gitUnchanged:true},result:'passed'});report.outcome='subchecks-passed';
 }catch(e){report.outcome='failed';report.error=String(e.message);if(session)try{writeFileSync(path.join(f.out,'native-profile-failure.png'),decodeScreenshot(await api('GET','/screenshot')),{flag:'wx'});}catch{}throw e;}
 finally{report.completedAt=new Date().toISOString();write(f.out,'native-case-evidence.json',report);if(session)await call('DELETE','/session/'+session).catch(()=>{});}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){if(process.argv[2]==='seed')seed();else if(process.argv[2]==='run')await run();else throw Error('unknown mode');}
