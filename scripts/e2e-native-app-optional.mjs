// Three isolated old-profile optional last-checkout fixtures; real WebDriver
// landing and file readback, not an installed upgrade or whole Case admission.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {assertOwnedRoot,legacyFixture} from './e2e-native-app-global.mjs';
import {safeProfile,fixtureProcesses} from './e2e-native-profile-restart.mjs';
import {createNativeClick} from './e2e-native-click.mjs';
import {assertSupplementalIsolation} from './e2e-native-supplemental.mjs';
const name='last-checkout.json',PROFILE='io.github.flowforever.giteverything.e2e';
export const SCENARIOS=Object.freeze(['app-optional-missing','app-optional-empty','app-optional-mixed']);
const marker='actual legacy optional checkout memory';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const malformedKey='fixture-malformed-record',malformed={path:42,mainPath:null,at:'invalid',sentinel:'retain byte-equivalent record'};
const exact=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ownedFiles=['settings.json','pr-review-drafts.json','mr-chats.json'];
function readOwned(file,allowMissing=false){
 let st;try{st=lstatSync(file);}catch(e){if(allowMissing&&e.code==='ENOENT')return null;throw e;}
 assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&st.nlink===1&&st.size<1024*1024);
 assert.equal(realpathSync(file),file);return readFileSync(file);
}
const git=(repo,...args)=>{const r=spawnSync('git',['-C',repo,...args],{encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
const identity=repo=>git(repo,'--no-optional-locks','rev-parse','--path-format=absolute','--git-common-dir');
const gitSnapshot=repo=>[git(repo,'--no-optional-locks','rev-parse','HEAD'),git(repo,'--no-optional-locks','status','--porcelain'),git(repo,'--no-optional-locks','diff','--cached','--binary'),git(repo,'--no-optional-locks','branch','--show-current')];
function siblingFixture(root){
 const main=path.join(root,'home','FixtureSibling'),linked=path.join(root,'home','FixtureSiblingLinked');
 mkdirSync(main,{mode:0o700});git(main,'init','-b','main');git(main,'config','user.name','GitEverything Test');git(main,'config','user.email','test@example.invalid');git(main,'config','commit.gpgsign','false');
 writeFileSync(path.join(main,'sibling.txt'),'independent synthetic sibling\n',{flag:'wx'});
 git(main,'add','sibling.txt');git(main,'commit','-m','sibling fixture');
 git(main,'worktree','add','-b','remembered-sibling',linked);
 assert.equal(realpathSync(main),main);assert.equal(realpathSync(linked),linked);assert.equal(identity(main),identity(linked));
 return {main,linked,id:identity(main),entry:{path:linked,mainPath:main,at:Date.now()-60_000},mainGit:gitSnapshot(main),linkedGit:gitSnapshot(linked)};
}
export function seedOptional(root,repo,scenario,out){
 assert.ok(SCENARIOS.includes(scenario));assertOwnedRoot(root,repo);
 const profile=path.join(root,'data',PROFILE);mkdirSync(profile,{mode:0o700});
 const seed=legacyFixture(repo),sibling=scenario==='app-optional-mixed'?siblingFixture(root):null;
 if(sibling)seed['settings.json'].settings.recentRepos.push({path:sibling.main,name:'FixtureSibling',alias:'Legacy Sibling Alias',pinned:false,lastOpenedAt:'2026-01-01T00:00:00Z'});
 for(const f of ownedFiles)writeFileSync(path.join(profile,f),JSON.stringify(seed[f]),{flag:'wx',mode:0o600});
 const memory=path.join(profile,name);
 if(scenario==='app-optional-empty')writeFileSync(memory,'',{flag:'wx',mode:0o600});
 if(sibling)writeFileSync(memory,JSON.stringify({[sibling.id]:sibling.entry,[malformedKey]:malformed}),{flag:'wx',mode:0o600});
 const before=readOwned(memory,true);
 const receipt={scenario,root,repo,profile,identity:identity(repo),start:Date.now(),git:gitSnapshot(repo),sibling,
  memoryState:before===null?'missing':before.length===0?'empty':'mixed',memoryHash:before===null?null:hash(before),otherHashes:Object.fromEntries(ownedFiles.map(f=>[f,hash(readOwned(path.join(profile,f)))]))};
 assert.equal(receipt.memoryState,scenario.slice('app-optional-'.length));
 writeFileSync(path.join(out,'native-optional-seed.json'),JSON.stringify(receipt,null,2),{flag:'wx',mode:0o600});
 return receipt;
}
export function verifyMemory(raw,seed,afterSibling=false,now=Date.now()){
 assert.ok(raw&&typeof raw==='object'&&!Array.isArray(raw));
 const r=raw[seed.identity];assert.ok(r&&Object.keys(r).sort().join(',')==='at,mainPath,path');
 assert.equal(r.path,seed.repo);assert.equal(r.mainPath,seed.repo);assert.ok(Number.isSafeInteger(r.at)&&r.at>=seed.start&&r.at<=now);
 if(seed.sibling){
  const s=seed.sibling,entry=raw[s.id];
  assert.deepEqual(Object.keys(raw).sort(),[seed.identity,s.id,malformedKey].sort());
  assert.deepEqual(raw[malformedKey],malformed);
  assert.ok(entry&&Object.keys(entry).sort().join(',')==='at,mainPath,path');
  assert.equal(entry.path,s.linked);assert.equal(entry.mainPath,s.main);
  if(afterSibling)assert.ok(Number.isSafeInteger(entry.at)&&entry.at>=seed.start&&entry.at<=now);
  else assert.deepEqual(entry,s.entry);
 }else assert.deepEqual(Object.keys(raw),[seed.identity]);
 return true;
}
function verifyOther(profile,seed,afterSibling=false){
 for(const f of ownedFiles.slice(1))assert.equal(hash(readOwned(path.join(profile,f))),seed.otherHashes[f]);
 const parsed=JSON.parse(readOwned(path.join(profile,'settings.json'))),old=legacyFixture(seed.repo)['settings.json'];
 assert.deepEqual(parsed['legacy-retained'],old['legacy-retained']);
 const s=parsed.settings;
 assert.equal(s.theme,'dark');assert.equal(s.uiLanguage,'en');assert.equal(s.analyticsEnabled,false);
 const wanted=[seed.repo,...(seed.sibling?[seed.sibling.main]:[])];
 const actual=s.recentRepos.map(r=>r.path);assert.equal(actual.length,new Set(actual).size);assert.ok(wanted.every(p=>actual.includes(p)));assert.ok(actual.every(p=>wanted.includes(p)||(afterSibling&&seed.sibling&&p===seed.sibling.linked)));
 const own=s.recentRepos.find(r=>r.path===seed.repo);assert.equal(own.alias,'Legacy Fixture Alias');assert.equal(own.pinned,true);
 if(seed.sibling)assert.equal(s.recentRepos.find(r=>r.path===seed.sibling.main).alias,'Legacy Sibling Alias');
 assert.deepEqual([...new Set(s.myWorkWatchedMergeRequests.filter(x=>typeof x==='string').map(x=>x.trim()).filter(Boolean))],['https://gitlab.e2e.test/team/project/-/merge_requests/4']);
 return {recent:s.recentRepos.map(({path,alias,pinned})=>({path,alias,pinned})),watch:s.myWorkWatchedMergeRequests,theme:s.theme,language:s.uiLanguage,analytics:s.analyticsEnabled,retained:parsed['legacy-retained']};
}
export async function runNativeOptional(scenario,{api,dom,until,repo,out,record}){
 assertSupplementalIsolation();assert.ok(SCENARIOS.includes(scenario));assert.equal(process.env.GE_NATIVE_SCENARIO,scenario);
 const root=realpathSync(process.env.GE_NATIVE_DIR),bin=realpathSync(process.env.GE_NATIVE_BIN);assertOwnedRoot(root,repo);assert.equal(bin,path.join(root,'gitdesktop'));
 const profile=safeProfile(root,await api('POST','/execute/async',{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]}));
 const seed=JSON.parse(readOwned(path.join(out,'native-optional-seed.json')));assert.equal(seed.scenario,scenario);assert.equal(seed.root,root);assert.equal(seed.repo,repo);assert.equal(seed.profile,profile);assert.equal(seed.identity,identity(repo));assert.equal(profile,path.join(root,'data',PROFILE));
 const before=fixtureProcesses({root,bin});assert.equal(before.length,1);
 const guard=()=>{assert.deepEqual(gitSnapshot(repo),seed.git);assert.equal(identity(repo),seed.identity);assert.deepEqual(fixtureProcesses({root,bin}).map(({pid,start})=>({pid,start})),before.map(({pid,start})=>({pid,start})));if(seed.sibling){const s=seed.sibling;assert.equal(s.main,path.join(root,'home','FixtureSibling'));assert.equal(s.linked,path.join(root,'home','FixtureSiblingLinked'));assert.equal(identity(s.main),s.id);assert.equal(identity(s.linked),s.id);assert.deepEqual(gitSnapshot(s.main),s.mainGit);assert.deepEqual(gitSnapshot(s.linked),s.linkedGit);}};
 const read=()=>{const b=readOwned(path.join(profile,name),true);if(!b?.length)return null;try{return JSON.parse(b);}catch(e){if(e instanceof SyntaxError)return null;throw e;}};
 const loaded=await until(()=>{const r=read();if(!r)return false;verifyMemory(r,seed);return r;},'actual landing rebuilds/checks optional memory for registered old profile');
 verifyOther(profile,seed);guard();
 const click=createNativeClick({api,dom,until,guard,label:scenario});
 const css=s=>click('css selector',s);
 const active=()=>dom('return [...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]")).map(n=>n.dataset.workTab)');
 const shot=async n=>{const b=Buffer.from(await api('GET','/screenshot'),'base64');assert.ok(b.length>1000&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a');writeFileSync(path.join(out,n+'.png'),b,{flag:'wx'});};
 const tab=p=>JSON.stringify(['repository',p]);
 assert.ok(exact(await active(),[tab(repo)]));
 await css('[data-work-tab="repositories"]');await until(async()=>exact(await active(),['repositories']),'actual Repositories active');
 const row=p=>'[data-repo-path='+JSON.stringify(p)+']';
 await until(()=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&n.innerText.includes("Legacy Fixture Alias")).length===1',[row(repo)]),'exact retained legacy owner row');
 await shot('native-optional-legacy-owner');
 let final=loaded;
 if(seed.sibling){
  const s=seed.sibling,filter='input[aria-label="Filter repositories"]';
  const id=await css(filter);await api('POST','/element/'+id+'/value',{text:s.main,value:[...s.main]});
  await until(()=>dom('const f=document.querySelector(arguments[0]);const id=f?.getAttribute("aria-activedescendant");const rows=[...document.querySelectorAll("#repo-list-listbox [data-repo-path]")].filter(n=>n.getClientRects().length>0);return document.activeElement===f&&!!id&&document.getElementById(id)?.closest("[data-repo-path]")?.dataset.repoPath===arguments[1]&&rows.length===1&&rows[0].dataset.repoPath===arguments[1]&&rows[0].innerText.includes("Legacy Sibling Alias")',[filter,s.main]),'exact legacy sibling row filter and keyboard focus');
  await until(()=>dom('return [...document.querySelectorAll(arguments[0]+" [title]")].filter(n=>n.getClientRects().length>0).some(n=>n.getAttribute("title")?.startsWith("Opens in worktree "+arguments[1]+". ")&&n.getAttribute("title")?.endsWith("opens the main workspace."))',[row(s.main),path.basename(s.linked)]),'actual valid remembered Worktree hint despite malformed sibling record');
  await shot('native-optional-remembered-sibling');
  guard();assert.equal(await dom('return document.hasFocus()'),true);
  const xd=(...args)=>{const r=spawnSync('xdotool',args,{encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  assert.equal(xd('getwindowpid',xd('getactivewindow')),before[0].pid);xd('key','--clearmodifiers','Return');
  await until(async()=>exact(await active(),[tab(s.linked)]),'actual Enter lands exact remembered independent linked checkout');
  final=await until(()=>{const r=read();if(!r||r[s.id]?.at===s.entry.at)return false;verifyMemory(r,seed,true);return r;},'actual remembered sibling updated without losing malformed record');
  // The product also registers the linked checkout as a recent entry only if
  // its canonical owner differs; existing registered main/sibling must remain.
  await shot('native-optional-sibling-open');
 }else{
  guard();
 }
 // Byte-identical review/chat; exact old settings identity/watch preservation
 // is already checked before the independent remembered reopen.
 const legacySettings=verifyOther(profile,seed,!!seed.sibling);
 guard();writeFileSync(path.join(out,'native-optional-result.json'),JSON.stringify({scenario,seedMemoryState:seed.memoryState,loaded,final,legacyOwnerVisible:true,legacyReviewChatBytesUnchanged:true,finalOtherHashes:Object.fromEntries(ownedFiles.slice(1).map(f=>[f,hash(readOwned(path.join(profile,f)))])),legacySettings,gitSnapshots:{primary:gitSnapshot(repo),...(seed.sibling?{main:gitSnapshot(seed.sibling.main),linked:gitSnapshot(seed.sibling.linked)}:{})},gitUnchanged:true,actualRememberedSiblingOpened:!!seed.sibling},null,2),{flag:'wx'});
 record('GE-APP-002',marker+' '+scenario,{partial:true,missingOrEmptyRebuilt:!seed.sibling,validSiblingRetained:!!seed.sibling,malformedRecordRetained:!!seed.sibling,legacyReviewChatBytesUnchanged:true,gitUnchanged:true,notUpgradeInstaller:true});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
 assert.deepEqual(process.argv.slice(2),['--seed']);assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(process.env.RUNNER_OS,'Linux');
 seedOptional(process.env.GE_NATIVE_DIR,process.env.GE_NATIVE_REPO,process.env.GE_NATIVE_SCENARIO,process.env.GE_E2E_OUTPUT_DIR);
}
