// Actual native WebDriver + owned X11 windows on the immutable instrumented build.
// No mocked product IPC or direct UI-state writes. Legacy seed exists before launch; explicit damaged-settings fixture writes are guarded.
import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createNativeClick } from './e2e-native-click.mjs';
import { fixtureProcesses, safeProfile } from './e2e-native-profile-restart.mjs';
import { decodeNativeScreenshot } from './e2e-native-app-preferences.mjs';
const PROFILE='io.github.flowforever.giteverything.e2e';
const file='e2e-file.txt',draft='Native exact private unsubmitted draft',alias='Legacy Fixture Alias';
const watch='https://gitlab.e2e.test/team/project/-/merge_requests/4';
const damaged='{"damaged":';
// Frozen RepositoryView uses display + headLabel + app title in its owned OS window.
export const REPO_HANDOFF_TITLE='FixtureCheckout • main — GitEverything';
export const APP_SCENARIOS=['app-window-handoff','app-lifecycle','app-legacy-profile','app-keyboard-focus','app-settings-damage'];
const tabId=repo=>JSON.stringify(['repository',repo]);
const exact=(arr,wanted)=>JSON.stringify(arr)===JSON.stringify(wanted);
const shaGit=git=>[git('--no-optional-locks','rev-parse','HEAD'),git('--no-optional-locks','diff','--cached','--binary'),git('--no-optional-locks','status','--porcelain'),git('--no-optional-locks','branch','--show-current')];
export function assertOwnedRoot(root,repo){
 assert.equal(realpathSync(root),root);assert.equal(realpathSync(repo),repo);
 assert.match(path.basename(root),/^ge-native-e2e\.[a-zA-Z0-9]+$/);assert.equal(repo,path.join(root,'home','FixtureCheckout'));
 const st=lstatSync(root);assert.ok(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&!(st.mode&0o077));
 assert.equal(realpathSync(path.join(root,'data')),path.join(root,'data'));
}
export function legacyFixture(repo){
 return {
  'settings.json':{'legacy-retained':{sentinel:'retain-exact'},settings:{theme:'dark',uiLanguage:'en',analyticsEnabled:false,seenAnalyticsNotice:true,recordReplay:false,autoCheckUpdates:false,autoFetch:false,closeToTray:false,recentRepos:[{path:repo,name:'FixtureCheckout',alias,pinned:true,lastOpenedAt:'2026-01-01T00:00:00Z'}],myWorkWatchedMergeRequests:[watch,' '+watch,1,''],myWorkTeamLabels:[' team ','team',null,'']}},
  'pr-review-drafts.json':{[repo]:{'4':[{id:'legacy-review-draft',path:file,line:1,side:'new',body:'Retain exact legacy review',createdAt:'2026-01-01T00:00:00Z'}]}},
  'mr-chats.json':{chats:[{id:'legacy-chat',mr:{host:'gitlab.e2e.test',repoFullName:'team/project',number:4},repoPath:repo,agent:'codex',model:'',effort:'',nativeSessionId:'legacy-native-chat',state:'active',running:false,turns:[{prompt:'Legacy question',narration:'Legacy answer',status:'done',statusText:'',segments:[],commitHash:null,costUsd:null,error:null}]}]},
  'last-checkout.json':damaged,
 };
}
export function seedLegacy(root,repo){
 assertOwnedRoot(root,repo);const profile=path.join(root,'data',PROFILE);
 mkdirSync(profile,{mode:0o700});
 for(const [name,value] of Object.entries(legacyFixture(repo)))writeFileSync(path.join(profile,name),typeof value==='string'?value:JSON.stringify(value),{flag:'wx',mode:0o600});
 return profile;
}
export function readLegacyProfile(root,repo,profile){
 assertOwnedRoot(root,repo);assert.equal(realpathSync(profile),path.join(root,'data',PROFILE));
 const all={};for(const name of Object.keys(legacyFixture(repo))){const p=path.join(profile,name),st=lstatSync(p);assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&st.size<1024*1024);all[name]=readFileSync(p,'utf8');}return all;
}
export function assertLegacyPreserved(raw,repo){
 const prior=legacyFixture(repo),current=JSON.parse(raw['settings.json']);
 assert.deepEqual(current['legacy-retained'],prior['settings.json']['legacy-retained']);
 const s=current.settings;assert.ok(s.theme==='dark'&&s.analyticsEnabled===false);
 assert.equal(s.recentRepos.length,1);const r=s.recentRepos[0];assert.equal(r.path,repo);assert.equal(r.alias,alias);assert.equal(r.pinned,true);
 assert.deepEqual(s.myWorkWatchedMergeRequests.filter(x=>typeof x==='string').map(x=>x.trim()).filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i),[watch]);
 assert.deepEqual(JSON.parse(raw['pr-review-drafts.json']),prior['pr-review-drafts.json']);
 assert.deepEqual(JSON.parse(raw['mr-chats.json']),prior['mr-chats.json']);
 assert.equal(raw['last-checkout.json'],damaged,'malformed optional store must not be cleared/replaced by another operation');
}
const damageBytes='{"settings":{"fixture-deliberately-truncated":';
const digest=s=>createHash('sha256').update(s).digest('hex');
export function replaceOwnedSettings(root,repo,profile,expected,replacement){
 assertOwnedRoot(root,repo);assert.equal(realpathSync(profile),path.join(root,'data',PROFILE));
 const file=path.join(profile,'settings.json'),st=lstatSync(file);
 assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&st.nlink===1&&st.size<1024*1024);
 assert.equal(realpathSync(file),file);
 assert.equal(readFileSync(file,'utf8'),expected,'exact synthetic settings bytes changed unexpectedly');
 const temp=path.join(profile,'.fixture-settings-'+randomUUID());
 writeFileSync(temp,replacement,{flag:'wx',mode:0o600});
 renameSync(temp,file);
 assert.equal(readFileSync(file,'utf8'),replacement);
}
export function assertOtherLegacyBytes(before,after){
 for(const file of ['pr-review-drafts.json','mr-chats.json','last-checkout.json']){
  assert.equal(after[file],before[file],'independent durable record changed: '+file);
 }
}
// Base UI Switch v1.9 default nativeButton=false renders a hidden labelable
// checkbox and a visible sibling span role=switch. The associated checkbox
// has a .checked property, not aria-checked; verify BOTH representations.
export function readSettingsDamageState(doc,general){
 const vis=n=>n&&n.getClientRects().length>0&&!n.closest('[hidden]')&&doc.defaultView.getComputedStyle(n).visibility==='visible';
 const labels=[...doc.querySelectorAll('label')].filter(n=>vis(n)&&n.textContent.trim()==='Hide AI features');
 const label=labels[0], input=label?.control;
 const switches=[...(input?.parentElement?.querySelectorAll('[role="switch"][data-slot="switch"]')??[])].filter(vis);
 const sw=switches[0];
 const inputIdUnique=!!input?.id&&[...doc.querySelectorAll('[id]')].filter(n=>n.id===input.id).length===1;
 const switchIdUnique=!!sw?.id&&[...doc.querySelectorAll('[id]')].filter(n=>n.id===sw.id).length===1;
 const active=[...doc.querySelectorAll('[data-work-tab][aria-selected=true]')].filter(vis).map(n=>n.dataset.workTab);
 const rails=[...doc.querySelectorAll(general)].filter(vis);
 const footer=[...doc.querySelectorAll('footer[role=status]')].filter(vis);
 const saves=footer.flatMap(n=>[...n.querySelectorAll('button')]).filter(n=>vis(n)&&n.textContent.trim()==='Save changes');
 return {labels:labels.length,labelFor:label?.htmlFor??null,inputId:input?.id??null,inputTag:input?.tagName??null,inputType:input?.type??null,inputHidden:input?.getAttribute('aria-hidden')??null,inputChecked:input?.checked??null,inputIdUnique,
   switches:switches.length,switchId:sw?.id??null,switchIdUnique,switchParent:!!sw&&sw.parentElement===input?.parentElement,checked:sw?.getAttribute('aria-checked')??null,
   active,rails:rails.length,general:rails[0]?.getAttribute('aria-current')==='page',saveButtons:saves.length,dirty:footer.some(n=>n.textContent.includes('You have unsaved changes'))};
}
export function settingsDamageState(s,checked,dirty){
 return s?.labels===1&&s.labelFor===s.inputId&&s.inputTag==='INPUT'&&s.inputType==='checkbox'&&s.inputHidden==='true'&&s.inputIdUnique===true&&s.inputChecked===checked&&s.switches===1&&typeof s.switchId==='string'&&s.switchId!==s.inputId&&s.switchIdUnique===true&&s.switchParent===true&&s.checked===String(checked)&&exact(s.active,['settings'])&&s.rails===1&&s.general===true&&s.saveButtons===(dirty?1:0)&&s.dirty===dirty;
}
export function uniqueNewHandle(before,after){
 if(!Array.isArray(before)||!Array.isArray(after)||before.length!==1||after.length!==2||new Set(after).size!==2||!after.includes(before[0]))return null;
 return after.find(x=>x!==before[0])??null;
}
// Frozen ChangesPanel distinguishes ephemeral bulk selection (aria-selected)
// from selectedFile, the active Diff. The latter is the handoff contract.
export function readRepoHandoffSurface(doc,row,diffSelector,title,file){
 const visible=n=>n.getClientRects().length>0&&!n.closest('[hidden],[inert],[aria-hidden=true]');
 const rows=[...doc.querySelectorAll(row)].filter(visible);
 const cards=[...doc.querySelectorAll('[data-review-flow-path][data-flow-current="true"]')].filter(visible);
 const headers=[...doc.querySelectorAll('[data-review-file-header]')].filter(visible);
 const panes=[...doc.querySelectorAll('[data-repo-search-staging][data-diff-file-path]')].filter(visible);
 const paths=headers.length===1?[...headers[0].querySelectorAll('.diff-file-path > span')].filter(visible):[];
 const sides=headers.length===1?[...headers[0].children].filter(n=>visible(n)&&n.tagName==='SPAN'&&n.innerText.trim()==='Unstaged'):[];
 const inputs=[...doc.querySelectorAll(title)].filter(visible);
 return {rows:rows.length,cards:cards.map(n=>n.dataset.reviewFlowPath),headers:headers.length,headerPath:paths.length===1&&paths[0].textContent===file,headerSide:sides.length===1,
  diffs:panes.length,diffContent:panes.length===1&&panes[0].matches(diffSelector)&&panes[0].dataset.repoSearchStaging==='unstaged'&&cards.length===1&&cards[0].getAttribute('data-review-flow-body')==='true'&&cards[0].contains(panes[0])&&panes[0].innerText.includes('base')&&panes[0].innerText.includes('changed'),
  repoName:doc.body.innerText.includes('FixtureCheckout')||doc.querySelector('button[aria-label="Move to Main Window"]')!==null,draft:inputs.length===1?inputs[0].value:null,docks:[...doc.querySelectorAll('button[aria-label="Move to Main Window"]')].filter(visible).length,active:[...doc.querySelectorAll('[data-work-tab][aria-selected=true]')].filter(visible).map(n=>n.dataset.workTab)};
}
export function exactRepoSurface(s,repo,withDock){
 return s?.rows===1&&exact(s.cards,[`unstaged:${file}`])&&s.headers===1&&s.headerPath===true&&s.headerSide===true&&s.diffs===1&&s.diffContent===true&&s.repoName===true&&s.draft===draft&&s.docks===(withDock?1:0)&&(!withDock?exact(s.active,[tabId(repo)]):s.active.length===0);
}
export function sameProcess(before,after){return before.length===1&&after.length===1&&before[0].pid===after[0].pid&&before[0].start===after[0].start;}
// A native window handle can appear before the new WebView receives focus.
// Observe exact foreground/handle/process readback until the product finishes
// activating the window. Never activate it ourselves or weaken ownership.
export function handoffForegroundReady(s,{handle,pid,mainWindow,detached,title}){
 return s?.handle===handle&&s.sameProcess===true&&s.owner===String(pid)&&s.documentFocused===true&&typeof s.window==='string'&&s.window.length>0&&(detached?s.window!==mainWindow&&s.title===title:s.window===mainWindow);
}
export function focusRestored(s,before){return s?.palette===0&&s.documentFocused===true&&s.active===before.active&&s.row===before.row&&s.row===`unstaged:${file}`;}
function visibleWindows(pid){const r=spawnSync('xdotool',['search','--onlyvisible','--pid',String(pid)],{encoding:'utf8',timeout:10000});assert.ok(r.status===0||r.status===1,r.stderr);return r.status===0?r.stdout.trim().split(/\s+/).filter(Boolean):[];}
function xd(...args){const r=spawnSync('xdotool',args,{encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
export async function runNativeAppGlobal(scenario,{api,dom,until,git,repo,out,record}){
 assert.equal(scenario,'app-window-handoff');assert.equal(process.env.GITHUB_REF,'refs/heads/test/e2e-current-linux-fresh-host-app006-app008-47b85579-lean-v3');assert.equal(process.env.GE_CURRENT_NATIVE_RETURN_MODE,'dock');assert.equal(process.env.GE_CURRENT_FORWARD_ROW,'repo-dock');assert.equal(process.platform,'linux');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED,'1');assert.ok(process.env.DISPLAY);
 const root=realpathSync(process.env.GE_NATIVE_DIR);assertOwnedRoot(root,repo);const bin=realpathSync(process.env.GE_NATIVE_BIN);assert.equal(bin,path.join(root,'gitdesktop'));
 const before=shaGit(git),data=readFileSync(path.join(repo,file));const guard=()=>{assertOwnedRoot(root,repo);assert.deepEqual(shaGit(git),before);assert.deepEqual(readFileSync(path.join(repo,file)),data);};
 const processes=()=>fixtureProcesses({root,bin});const processBefore=processes();assert.equal(processBefore.length,1);const pid=processBefore[0].pid;
 const ownedForeground=async()=>{guard();assert.ok(sameProcess(processBefore,processes()));const w=xd('getactivewindow');assert.equal(xd('getwindowpid',w),String(pid));assert.equal(await dom('return document.hasFocus()'),true);return w;};
 const waitHandoffForeground=async(expected,label)=>{
   const samples=[];
   try {
     const window=await until(async()=>{
       guard();const w=xd('getactivewindow');const sample={handle:await api('GET','/window'),sameProcess:sameProcess(processBefore,processes()),owner:xd('getwindowpid',w),window:w,title:xd('getwindowname',w),documentFocused:await dom('return document.hasFocus()')};
       samples.push(sample);return handoffForegroundReady(sample,expected)?w:false;
     },'actual product activates exact '+label+' native window and focused WebView',35000);
     assert.equal(await ownedForeground(),window);return window;
   } finally {writeFileSync(path.join(out,'native-handoff-'+label+'-focus.json'),JSON.stringify(samples,null,2),{flag:'wx'});}
 };
 const click=createNativeClick({api,dom,until,guard,label:scenario});const css=x=>click('css selector',x);
 const shot=async name=>writeFileSync(path.join(out,name+'.png'),decodeNativeScreenshot(await api('GET','/screenshot')),{flag:'wx'});
 const key=async chord=>{await ownedForeground();xd('key','--clearmodifiers',chord);};
 const visible=(selector)=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]")&&getComputedStyle(n).visibility==="visible").length',[selector]);
 const active=()=>dom('return [...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]")).map(n=>n.dataset.workTab)');
 const selected=()=>dom('return [...document.querySelectorAll("[data-row][aria-selected=true]")].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]")).map(n=>n.dataset.row)');
 const diffSelector=`[data-diff-file-path="${file}"]`;
 const row=`[data-row="unstaged:${file}"]`;
 if(['app-legacy-profile','app-settings-damage'].includes(scenario)){
   const profile=safeProfile(root,await api('POST','/execute/async',{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]}));
   assertLegacyPreserved(readLegacyProfile(root,repo,profile),repo);
   await css('[data-work-tab="repositories"]');await until(async()=>exact(await active(),['repositories']),'actual Repositories destination');
   await until(async()=>await dom('return [...document.querySelectorAll("[data-repo-path]")].filter(n=>n.dataset.repoPath===arguments[0]&&n.getClientRects().length>0&&n.innerText.includes(arguments[1])).length===1',[repo,alias]),'exact retained alias and repo registration');
   assertLegacyPreserved(readLegacyProfile(root,repo,profile),repo);guard();await shot('native-legacy-repository-preserved');
   record('GE-APP-002','actual old private profile startup retains registered repo, alias, watched links and optional damaged bytes',{partial:true,legacyProfile:true,visibleAlias:alias,damagedOptionalStorePreserved:true});
   record('GE-NAT-006','actual old private profile preserves review draft and chat records while normal repo registration loads',{partial:true,exactDiskRecords:true,notConcurrentOrRollback:true});
   if(scenario==='app-legacy-profile')return;
   // Real native keyboard opens Settings exactly as in preferences lane.
   await key('ctrl+k');
   const palette='[role="dialog"] input[aria-label="Search commands"]';
   await until(async()=>await visible(palette)===1,'actual command palette');
   for(const k of ['o','p','e','n','space','s','e','t','t','i','n','g','s'])await key(k);
   await until(()=>dom(`return JSON.stringify([...document.querySelectorAll('[role="dialog"] [data-highlighted="true"]')].filter(n=>n.getClientRects().length>0).map(b=>b.querySelector("span")?.textContent.trim()))===JSON.stringify(["Open settings"])`),'exact Settings command');
   await key('Return');await until(async()=>exact(await active(),['settings']),'actual Settings active');
   const general='nav[aria-label="Settings sections"] button[data-rail-item="general"]';
   await ownedForeground();await css(general);
   const samples=[];
   const state=async stage=>{
    const snapshot=await dom(`return (${readSettingsDamageState.toString()})(document,arguments[0])`,[general]);
    samples.push({stage,snapshot});
    writeFileSync(path.join(out,'native-settings-damage-state-observations.json'),JSON.stringify(samples,null,2));
    return snapshot;
   };
   const button='//button[normalize-space(.)="Save changes"]';
   const initial=await until(async()=>{const s=await state('initial');return settingsDamageState(s,false,false)?s:false;},'legacy draft initially clean and AI visible');
   // Click the genuine visible role=switch, not a hidden checkbox or label.
   await ownedForeground();await css('[id='+JSON.stringify(initial.switchId)+'][role="switch"][data-slot="switch"]');
   await until(async()=>settingsDamageState(await state('draft'),true,true),'explicit local settings draft pending');
   // Deliberately corrupt only this exact private test store after the real
   // renderer has loaded it. No store IPC, no app state injection, no public data.
   const before=readLegacyProfile(root,repo,profile);
   assertLegacyPreserved(before,repo);
   replaceOwnedSettings(root,repo,profile,before['settings.json'],damageBytes);
   await ownedForeground();await click('xpath',button);
   const error=await until(async()=>{
    const msg=await dom(`const a=[...document.querySelectorAll('[data-sonner-toast]')].filter(n=>n.getClientRects().length>0).map(n=>n.textContent.trim());
    return a.find(t=>t.startsWith("Couldn't save settings:")&&t.includes("Your changes are still here. Save again to retry."))??null;`);
    return msg&&settingsDamageState(await state('failed-save'),true,true)?msg:null;
   },'visible actual settings persistence error; exact unsaved draft retained');
   const failed=readLegacyProfile(root,repo,profile);assert.equal(failed['settings.json'],damageBytes);
   assertOtherLegacyBytes(before,failed);guard();await shot('native-settings-damage-refused');
   // The fixture author restores the original exact bytes. The user's actual
   // Retry is still required; no post-failure rebaseline or product repair claim.
   replaceOwnedSettings(root,repo,profile,damageBytes,before['settings.json']);
   await ownedForeground();await click('xpath',button);
   await until(async()=>{const raw=readLegacyProfile(root,repo,profile);return JSON.parse(raw['settings.json']).settings.hideAi===true&&settingsDamageState(await state('retry'),true,false);},'actual retry saves original preserved profile with explicit change');
   const after=readLegacyProfile(root,repo,profile);assertLegacyPreserved(after,repo);assertOtherLegacyBytes(before,after);
   assert.equal(JSON.parse(after['settings.json']).settings.hideAi,true);
   guard();await shot('native-settings-damage-retry');
   writeFileSync(path.join(out,'native-settings-damage-receipt.json'),JSON.stringify({before:digest(before['settings.json']),deliberateDamage:digest(damageBytes),failed:digest(failed['settings.json']),after:digest(after['settings.json']),error,otherDurableBytesUnchanged:true,explicitFixtureRestore:true,explicitRetry:true},null,2),{flag:'wx'});
   record('GE-APP-002','actual legacy profile remains intact; nonempty truncated whole settings refusal preserves bytes and unsaved draft, explicit restoration and Retry saves exact change',{partial:true,actualSettingsSaveError:true,bytePreservation:true,explicitFixtureRestore:true,explicitRetry:true,independentDraftChatWatchPreserved:true,notUpgradeInstaller:true});return;
 }
 await css(row);await until(async()=>exact(await selected(),[`unstaged:${file}`])&&await visible(diffSelector)>0,'exact selected changed file and actual diff');
 if(scenario==='app-keyboard-focus'){
   const focus=()=>dom('const n=document.activeElement;return {active:document.activeElement?.tagName,row:n?.closest("[data-row]")?.dataset.row,palette:[...document.querySelectorAll(\'[role="dialog"] input[aria-label="Search commands"]\')].filter(n=>n.getClientRects().length>0).length,documentFocused:document.hasFocus()};');
   const f=await focus();assert.equal(f.row,`unstaged:${file}`);assert.ok(f.documentFocused);
   await key('ctrl+k');await until(async()=> (await focus()).palette===1,'actual palette open');await key('Escape');await until(async()=> (await focus()).palette===0,'actual palette dismissed');
   const end=await focus();writeFileSync(path.join(out,'native-palette-focus-restore.json'),JSON.stringify({before:f,after:end},null,2));await shot('native-palette-focus-after');
   assert.ok(focusRestored(end,f),'actual Escape did not restore exact prior file focus');guard();record('GE-APP-008','actual native command palette Escape restores exact prior visible file focus',{partial:true,keyboard:true});return;
 }
 if(scenario==='app-lifecycle'){
   const window=await ownedForeground();await shot('native-lifecycle-before');xd('windowminimize',window);
   await until(()=>!visibleWindows(pid).includes(window),'same actual owned window minimized');
   assert.ok(sameProcess(processBefore,processes()));xd('windowactivate','--sync',window);
   await until(async()=>xd('getactivewindow')===window&&await dom('return document.hasFocus()')===true,'real foreground returns to original owned window');
   assert.ok(sameProcess(processBefore,processes()));await until(async()=>exact(await active(),[tabId(repo)])&&exact(await selected(),[`unstaged:${file}`])&&await visible(diffSelector)>0,'same exact repo and file after foreground');
   guard();await shot('native-lifecycle-after');record('GE-NAT-003','real native Linux background and foreground in offline namespace preserve exact process checkout and selected file',{partial:true,actualMinimize:true,offlineNamespace:true,notOsSleepOrReconnect:true});return;
 }
 // Actual right-click tab, OS second window + WebDriver handle, and genuine
 // Move to Main Window control. No direct IPC, no mock handoff. Retain draft.
 const form='section[aria-label="Commit form"]',title=form+' input[placeholder="Commit title"]',toggle=form+' button[aria-label="Commit"]';
 const openDraft=async()=>{await until(async()=>await visible(toggle)===1,'exact commit disclosure');if(await dom('return document.querySelector(arguments[0])?.getAttribute("aria-expanded")==="false"',[toggle]))await css(toggle);await until(async()=>await visible(title)===1,'one actual commit draft input');};
 await openDraft();await css(title);
 const input=await api('POST','/element',{using:'css selector',value:title});const id=input?.['element-6066-11e4-a52e-4f735466cecf'];assert.ok(id);
 await api('POST','/element/'+id+'/value',{text:draft,value:[...draft]});await until(()=>dom('return document.querySelector(arguments[0])?.value===arguments[1]',[title,draft]),'actual draft entered');
 // Handoff selection uses real diff path; draft and diff remain the same.
 const surface=()=>dom(`return (${readRepoHandoffSurface.toString()})(document,...arguments);`,[row,diffSelector,title,file]);
 const waitRepoSurface=async(withDock,stage)=>{let last=null;try{await until(async()=>{last=await surface();return exactRepoSurface(last,repo,withDock)&& (withDock||await visible(selector)===1);},stage,35000);}finally{if(last)writeFileSync(path.join(out,`native-repo-${withDock?'detached':'returned'}-surface.json`),JSON.stringify({stage,exact:exactRepoSurface(last,repo,withDock),uniqueRow:last.rows===1,exactCurrentCard:exact(last.cards,[`unstaged:${file}`]),uniqueHeader:last.headers===1,exactHeaderPath:last.headerPath===true,exactHeaderSide:last.headerSide===true,uniquePane:last.diffs===1,exactRenderedDiff:last.diffContent===true,exactDraft:last.draft===draft,repoName:last.repoName===true,expectedDock:last.docks===(withDock?1:0),expectedTab:withDock?last.active.length===0:exact(last.active,[tabId(repo)])},null,2),{flag:'wx'});}};
 const beforeHandles=await api('GET','/window/handles');assert.equal(beforeHandles.length,1);const main=await api('GET','/window');assert.equal(main,beforeHandles[0]);const mainWindow=await ownedForeground();
 const selector='[data-work-tab='+JSON.stringify(tabId(repo))+']';assert.equal(await visible(selector),1);const tab=await api('POST','/element',{using:'css selector',value:selector});const element=tab?.['element-6066-11e4-a52e-4f735466cecf'];assert.ok(element);
 await api('POST','/actions',{actions:[{type:'pointer',id:'native-app-handoff',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',duration:100,origin:{'element-6066-11e4-a52e-4f735466cecf':element},x:0,y:0},{type:'pointerDown',button:2},{type:'pointerUp',button:2}]}]});await api('DELETE','/actions');
 await click('xpath','//*[@role="menuitem" and normalize-space(.)="Open in New Window"]');
 const detached=await until(async()=>uniqueNewHandle(beforeHandles,await api('GET','/window/handles')),'exact second native WebDriver window handle',35000);
 await api('POST','/window',{handle:detached});const detachedWindow=await waitHandoffForeground({handle:detached,pid,mainWindow,detached:true,title:REPO_HANDOFF_TITLE},'detached');
 await openDraft();await waitRepoSurface(true,'detached actual repo selected diff and unsent draft');await shot('native-app-detached-repo');
 assert.equal(scenario,'app-window-handoff');
 assert.equal(process.env.GITHUB_REF,'refs/heads/test/e2e-current-linux-fresh-host-app006-app008-47b85579-lean-v3');
 const returnMode=process.env.GE_CURRENT_NATIVE_RETURN_MODE;
 assert.equal(returnMode,'dock','exact failed-only current Repo dock mode');assert.equal(process.env.GE_CURRENT_FORWARD_ROW,'repo-dock');
 if(returnMode==='close'){assert.equal(await ownedForeground(),detachedWindow);xd('key','--clearmodifiers','alt+F4');}
 else{await ownedForeground();await css('button[aria-label="Move to Main Window"]');}
 await until(async()=>exact(await api('GET','/window/handles'),beforeHandles)&&exact(visibleWindows(pid),[mainWindow]),'detached native handle and XID close');await api('POST','/window',{handle:main});assert.equal(await waitHandoffForeground({handle:main,pid,mainWindow,detached:false},'restored'),mainWindow);
 await openDraft();await waitRepoSurface(false,'one exact restored main repo tab, diff and draft');guard();await shot('native-app-docked-repo');
 record('GE-APP-006','actual current detached Repo return preserves main checkout selected diff and unsubmitted commit draft',{partial:true,currentOnly:true,returnMode,actualTwoWindows:true,mainWindow,detachedWindow,notMrSession:true,gitUnchanged:true});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
 assert.equal(process.argv[2],'--seed');assert.ok(['app-legacy-profile','app-settings-damage'].includes(process.env.GE_NATIVE_SCENARIO));assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');seedLegacy(process.env.GE_NATIVE_DIR,process.env.GE_NATIVE_REPO);
}
