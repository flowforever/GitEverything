// Complementary native macOS NAT006 candidate: two real owned windows,
// independent real settings mutations against one private legacy profile.
// Never a signed-package rollback, provider run or whole-case admission.
// Activation must use independently reviewed immutable Mac launcher/owner gate.
import assert from 'node:assert/strict';
import path from 'node:path';
import {constants,closeSync,fstatSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
const sha=v=>createHash('sha256').update(v).digest('hex');
const element='element-6066-11e4-a52e-4f735466cecf';
const watch='https://gitlab.e2e.test/team/project/-/merge_requests/4';
function need(ok,msg){if(!ok)throw Error(msg);}
const exact=x=>JSON.stringify(x);
const fixtureNames=['settings.json','pr-review-drafts.json','mr-chats.json','pr-reviews.json'];
const stamp=1798156800000;
const fixedTranscript='sessions/e2e-fixture-kept-session.jsonl';
// Pure fixture data from the original APP002 legacy fixture and packaged
// profile kept-session schema. Only dedicated synthetic root paths are accepted
// by the separate prelaunch seeder.
export function legacySeed(repo,other,linked,head){
  need(typeof head==='string'&&/^[a-f0-9]{40}$/.test(head),'invalid exact Git fixture HEAD');
  need(new Set([repo,other,linked]).size===3,'ambiguous fixture locations');
  return {
    'settings.json':{'legacy-retained':{sentinel:'retain-exact'},settings:{theme:'light',uiLanguage:'en',analyticsEnabled:false,seenAnalyticsNotice:true,recordReplay:false,autoCheckUpdates:false,autoFetch:false,closeToTray:false,diffViewMode:'unified',diffHideWhitespace:false,changesViewMode:'tree',editHistoryOrder:'oldest-first',recentRepos:[{path:repo,name:'FixtureCheckout',alias:'Legacy Fixture Alias',pinned:true,lastOpenedAt:'2026-01-01T00:00:00Z'},{path:other,name:'FixtureSibling',alias:'Legacy Sibling Alias',pinned:false,lastOpenedAt:'2026-01-01T00:00:00Z'}],myWorkWatchedMergeRequests:[watch,' '+watch,1,''],myWorkTeamLabels:[' team ','team',null,'']}},
    'pr-review-drafts.json':{[repo]:{'4':[{id:'legacy-review-draft',path:'e2e-file.txt',line:1,side:'new',body:'Retain exact legacy review',createdAt:'2026-01-01T00:00:00Z'}]}},
    'mr-chats.json':{chats:[{id:'legacy-chat',mr:{host:'gitlab.e2e.test',repoFullName:'team/project',number:4},repoPath:repo,agent:'codex',model:'',effort:'',nativeSessionId:'legacy-native-chat',state:'active',running:false,turns:[{prompt:'Legacy question',narration:'Legacy answer',status:'done',statusText:'',segments:[],commitHash:null,costUsd:null,error:null}]}]},
    'pr-reviews.json':{[repo]:[{schemaVersion:1,id:'e2e-fixture-review-4',kind:'remote',ref:'4',mode:'general',model:'synthetic-model',title:'Synthetic saved review',text:'Private synthetic review text',headSha:head,startedAt:stamp,finishedAt:stamp+1}]},
    [fixedTranscript]:[{t:'session',v:1,id:'e2e-fixture-kept-session',createdAt:stamp,branch:'gd/session/e2e-fixture-kept-session',claudeSessionId:'',model:'synthetic-model',agent:'codex',repoPath:repo,worktreePath:linked,base:head},{t:'turn',seq:1,ts:stamp+1,prompt:'Synthetic historical prompt',model:'synthetic-model'},{t:'result',seq:1,ts:stamp+2,status:'done',narration:'Synthetic historical narration',commitHash:head,costUsd:0,error:null},{t:'status',ts:stamp+3,status:'kept'}].map(x=>JSON.stringify(x)).join('\n')+'\n',
  };
}
export function seedMacConcurrentProfile({root,profile,repo,other,linked,head,assertClosedFixture}){
  need(process.platform==='darwin'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.RUNNER_OS==='macOS'&&process.env.GITHUB_REPOSITORY==='flowforever/GitEverything'&&process.env.GITHUB_EVENT_NAME==='workflow_dispatch'&&process.env.GITHUB_REF==='refs/heads/test/e2e-native-macos-profile-concurrent'&&process.env.GE_MAC_PROFILE_CONCURRENT==='1','wrong exact prelaunch hosted scope');
  need(realpathSync(root)===root&&root===process.env.GE_NATIVE_DIR&&path.basename(root).startsWith('ge-native-mac.')&&profile===path.join(root,'profile')&&repo===path.join(root,'home','FixtureCheckout')&&other===path.join(root,'home','FixtureSibling')&&linked===path.join(root,'home','FixtureSessionWorktree'),'wrong exact fixture paths');
  for(const p of [root,profile,repo,other,linked]){const st=lstatSync(p);need(realpathSync(p)===p&&st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o077)===0,'wrong exact closed private fixture');}
  need(readdirSync(profile).length===0,'refusing any existing profile');
  // Caller must prove no app process and exact genuine fixture Git topology,
  // including main checkout, unrelated sibling and kept session worktree.
  assertClosedFixture();
  const seed=legacySeed(repo,other,linked,head);mkdirSync(path.join(profile,'sessions'),{mode:0o700});
  for(const [name,value] of Object.entries(seed))writeFileSync(path.join(profile,name),typeof value==='string'?value:JSON.stringify(value),{flag:'wx',mode:0o600});
  const actual=readProtected(profile,repo,other);need(actual.diffViewMode==='unified'&&!actual.repositories[1].pinned&&actual.legacyRetained.sentinel==='retain-exact','wrong seeded state');
  return actual;
}
export function ownedBytes(profile,rel){
  need(fixtureNames.includes(rel)||rel===fixedTranscript,'foreign protected profile path');
  const target=path.join(profile,rel),st=lstatSync(target);
  need(realpathSync(target)===target&&target.startsWith(profile+path.sep)&&st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.uid===process.getuid()&&st.size<1024*1024,'protected private profile file identity');
  const fd=openSync(target,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{const actual=fstatSync(fd);need(actual.dev===st.dev&&actual.ino===st.ino&&actual.size===st.size&&actual.nlink===1,'protected file replaced');return readFileSync(fd);}finally{closeSync(fd);}
}
function record(settings,repo){
  const rows=settings.recentRepos.filter(r=>r.path===repo);
  need(rows.length===1,'wrong exact protected repository identity');
  return rows[0];
}
// Actual closed-profile seeded review/chat/history and kept session bytes are
// immutable. Watch/alias/pin and diff mode are observed on the actual settings
// disk file; only the two explicitly named mutations are allowed.
export function readProtected(profile,repo,other){
  const payload=JSON.parse(ownedBytes(profile,'settings.json'));const settings=payload.settings;
  const primary=record(settings,repo),secondary=record(settings,other);
  need(settings.recentRepos.length===2&&primary.alias==='Legacy Fixture Alias'&&secondary.alias==='Legacy Sibling Alias','wrong legacy repo roster');
  need(equal(settings.myWorkWatchedMergeRequests.filter(x=>typeof x==='string').map(x=>x.trim()).filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i),[watch]),'wrong protected Watch identity');
  need(settings.analyticsEnabled===false&&settings.autoCheckUpdates===false&&settings.autoFetch===false&&settings.closeToTray===false,'wrong private offline settings');
  const protectedFiles=Object.fromEntries([...fixtureNames.slice(1),fixedTranscript].map(n=>[n,sha(ownedBytes(profile,n))]));
  return {legacyRetained:payload['legacy-retained'],editHistoryOrder:settings.editHistoryOrder,repositories:[{path:repo,alias:primary.alias,pinned:primary.pinned===true},{path:other,alias:secondary.alias,pinned:secondary.pinned===true}],watch:[watch],theme:settings.theme,changesViewMode:settings.changesViewMode,diffViewMode:settings.diffViewMode,protectedFiles};
}
export function exactEvolution(before,after,{pinned,mode}){
  if(!before||!after||!['unified','split'].includes(mode)||typeof pinned!=='boolean')return false;
  const expected=structuredClone(before);expected.repositories[1].pinned=pinned;expected.diffViewMode=mode;
  return equal(after,expected);
}
export function uniqueDetached(handles,original){
  if(!Array.isArray(handles)||!Array.isArray(original)||original.length!==1||handles.length!==2||new Set(handles).size!==2||!handles.includes(original[0]))return null;
  return handles.find(x=>x!==original[0]);
}
export async function runMacConcurrentProfile({root,profile,repo,other,out,api,dom,until,ownedWindow,gitSnapshot,assertLauncher,recordResult,seedExpected}){
  need(process.platform==='darwin'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.RUNNER_OS==='macOS','wrong native Mac context');
  need(process.env.GITHUB_REPOSITORY==='flowforever/GitEverything'&&process.env.GITHUB_EVENT_NAME==='workflow_dispatch'&&process.env.GITHUB_REF==='refs/heads/test/e2e-native-macos-profile-concurrent'&&process.env.GE_MAC_PROFILE_CONCURRENT==='1','wrong exact isolated lane');
  need(realpathSync(root)===root&&root===process.env.GE_NATIVE_DIR&&profile===path.join(root,'profile')&&realpathSync(profile)===profile&&repo===path.join(root,'home','FixtureCheckout')&&other===path.join(root,'home','FixtureSibling')&&realpathSync(repo)===repo&&realpathSync(other)===other,'wrong exact profile fixture');
  for(const p of [root,profile,repo,other]){const st=lstatSync(p);need(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o077)===0,'wrong private root');}
  // assertLauncher must verify real immutable producer/actual PID/parent/start,
  // binary and native loopback listener; no receipt booleans from caller alone.
  await assertLauncher();const baseline=readProtected(profile,repo,other),beforeGit=await gitSnapshot();
  need(equal(baseline,seedExpected)&&baseline.diffViewMode==='unified'&&!baseline.repositories[1].pinned,'legacy registration, protected bytes or preferences changed during launch');
  const before=await api('GET','/window/handles');need(Array.isArray(before)&&before.length===1,'wrong initial native window count');const main=before[0];
  const active=()=>dom('return [...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]")).map(n=>n.dataset.workTab)');
  const repoTab=exact(['repository',repo]);const tab='[data-work-tab='+JSON.stringify(repoTab)+']';
  const tabRepos='[data-work-tab="repositories"]';const diff='[data-diff-file-path="e2e-file.txt"]';
  const row='[data-row="unstaged:e2e-file.txt"]';const selectedDiff=async()=>dom('const vis=n=>n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]")&&getComputedStyle(n).visibility==="visible";return [...document.querySelectorAll(arguments[0])].filter(n=>vis(n)&&!n.parentElement?.closest(arguments[0])).length===1&&[...document.querySelectorAll("[data-row][aria-selected=true]")].filter(vis).map(n=>n.dataset.row).join(",")==="unstaged:e2e-file.txt";',[diff]);const options='button[aria-label="Diff options"]';
  const selectorFor=(s)=>'[data-repo-path='+JSON.stringify(s)+']';
  let context=main,expectedLabel='main',windowCount=1,priorId=null,identity=null;const observations=[];
  async function guard(phase){
    await assertLauncher();need(equal(await gitSnapshot(),beforeGit),'fixture Git changed');
    const actual=await ownedWindow({handle:context,label:expectedLabel,count:windowCount,priorId,phase});
    need(actual&&actual.handle===context&&(expectedLabel==='main'?actual.label==='main':actual.label.startsWith(expectedLabel))&&actual.identity&&actual.id,'exact actual owned native window missing');
    if(identity)need(equal(actual.identity,identity),'owned native app identity drift');else identity=actual.identity;
    priorId=actual.id;observations.push({phase,window:actual.id,handle:context,label:actual.label,actualWindowCount:windowCount});
    return actual;
  }
  async function visible(s,using='css selector'){
    return dom('const [q,kind]=arguments;const arr=kind==="xpath"?document.evaluate(q,document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null):document.querySelectorAll(q);const xs=kind==="xpath"?Array.from({length:arr.snapshotLength},(_,i)=>arr.snapshotItem(i)):[...arr];return xs.filter(n=>{const r=n.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return getComputedStyle(n).visibility==="visible"&&r.width>0&&r.height>0&&h&&n.contains(h)&&!n.closest("[hidden],[inert],[aria-hidden=true]")&&!n.disabled&&n.getAttribute("aria-disabled")!=="true"}).length;',[s,using]);
  }
  async function find(s,using='css selector'){await until(async()=>await visible(s,using)===1,'unique visible native control');const x=await api('POST','/element',{using,value:s});need(typeof x?.[element]==='string','actual native element unavailable');return x[element];}
  async function click(s,using='css selector'){const id=await find(s,using);await guard('before-action');await api('POST','/element/'+id+'/click',{});}
  async function switchContext(h,label,count,id){await api('POST','/window',{handle:h});context=h;expectedLabel=label;windowCount=count;priorId=id;return guard('context-switch');}
  const mainInitial=await guard('main-start');
  await click(tabRepos);await until(async()=>equal(await active(),['repositories']),'actual main Repositories');
  await click(selectorFor(repo)+' [role="option"]');await until(async()=>equal(await active(),[repoTab]),'actual selected primary checkout');
  await click(row);await until(async()=>await selectedDiff(),'actual dirty two-sided diff');
  const target=await find(tab);await guard('before-detach');
  try{await api('POST','/actions',{actions:[{type:'pointer',id:'native-profile-detach',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',duration:100,origin:{[element]:target},x:0,y:0},{type:'pointerDown',button:2},{type:'pointerUp',button:2}]}]});}finally{await api('DELETE','/actions');}
  await click('//*[@role="menuitem" and normalize-space(.)="Open in New Window"]','xpath');
  const second=await until(async()=>uniqueDetached(await api('GET','/window/handles'),before),'actual second native window');
  const detached=await switchContext(second,'repo-work-',2,null);need(detached.id!==mainInitial.id,'same native window mistaken for detach');
  await until(async()=>await selectedDiff(),'same selected dirty Diff in detached checkout');
  // The detached renderer observes original unified before the main writes.
  await click(options);const modeMatches=(mode)=>dom('const label=[...document.querySelectorAll("label")].filter(n=>n.getClientRects().length>0&&n.textContent.trim()===arguments[0]);if(label.length!==1)return false;const radio=document.getElementById(label[0].htmlFor);return radio?.getAttribute("role")==="radio"&&radio.getAttribute("aria-checked")==="true"&&radio.getClientRects().length>0;',[mode]);await until(()=>modeMatches('Unified'),'detached renderer original persisted diff mode');
  // Close popover using the same visible trigger; not a DOM state setter.
  await click(options);
  await switchContext(main,'main',2,mainInitial.id);await click(tabRepos);await until(async()=>equal(await active(),['repositories']),'main Repositories while detached remains live');
  const otherAction=selectorFor(other)+' button[aria-label="Actions for Legacy Sibling Alias"]';
  await click(otherAction);await click('//*[@role="menuitem" and normalize-space(.)="Pin repository"]','xpath');
  await until(()=>exactEvolution(baseline,readProtected(profile,repo,other),{pinned:true,mode:'unified'}),'real main pin merged with unchanged protected state');
  await switchContext(second,'repo-work-',2,detached.id);
  await click(options);
  const split='//label[normalize-space(.)="Split"]';
  await click(split,'xpath');await until(()=>modeMatches('Split'),'actual selected Split radio');
  await until(()=>exactEvolution(baseline,readProtected(profile,repo,other),{pinned:true,mode:'split'}),'actual detached diff preference retains newer exact main pin and protected data');
  // Verify actual held detached checkout still selected; owner and Git unchanged.
  await until(async()=>await selectedDiff(),'exact detached selected file after preference write');
  await guard('detached-pref-after');
  // Explicit real dock action, no OS/global input or script-set state.
  const dock='button[aria-label="Move to Main Window"]';const dockId=await find(dock);await guard('before-dock');try{await api('POST','/element/'+dockId+'/click',{});}catch(e){if(!String(e.message).includes('/element/'+dockId+'/click')||!/"error"\s*:\s*"no such window"/.test(String(e.message)))throw e;}
  await until(async()=>equal(await api('GET','/window/handles'),before),'exact detached window retirement');
  await switchContext(main,'main',1,mainInitial.id);await until(async()=>equal(await active(),[repoTab])&&await selectedDiff(),'actual same selected checkout returned');
  const after=readProtected(profile,repo,other);need(exactEvolution(baseline,after,{pinned:true,mode:'split'}),'protected state changed after dock');
  const data={caseId:'GE-NAT-006',scope:'actual two owned windows, old synthetic disk records, stale visible window settings merge; no version rollback or full case',caseAdmitted:false,actualSettingsWrites:2,oldProfileSeeded:true,actualNativeWindows:true,gitUnchanged:equal(await gitSnapshot(),beforeGit),before:sha(exact(baseline)),after:sha(exact(after)),protectedRecordDigests:after.protectedFiles,observations,mainSelectedCheckoutReturned:true};
  need(data.gitUnchanged,'fixture Git changed');writeFileSync(path.join(out,'mac-profile-concurrent-result.json'),JSON.stringify(data,null,2),{flag:'wx',mode:0o600});recordResult(data);
}
