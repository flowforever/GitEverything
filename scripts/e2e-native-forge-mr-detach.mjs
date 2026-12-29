// Real native MR separate window and return, preserving exact private draft
// and immutable comparison. Fail closed if WebDriver multi-window unsupported.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {lstatSync,readlinkSync} from 'node:fs';
import {MR_ID,openNativePrivateComment} from './e2e-native-forge-mr-journey.mjs';
export function currentMrReturnScope(mode){
 if(mode==='close')return 'Current Native MR affirmative close and explicit reopen: exact same Session, selected immutable Diff and private draft under test';
 if(mode==='dock')return 'Current Native MR close cancellation and Move to Main Window: exact same Session, selected immutable Diff and private draft under test';
 throw new Error('exact reviewed current MR return mode required');
}
export function verifyCurrentMrReturn(mode,checks){
 currentMrReturnScope(mode);
 assert.equal(checks.length,1);const check=checks[0];
 assert.equal(check.caseId,'GE-APP-006');assert.equal(check.result,'passed');
 const close=mode==='close',expected=close?['main-before','detached-before','affirmative-close','reopened-draft','reopened-state']:['main-before','detached-before','close-canceled','detached-draft','detached-after','returned-before','returned-draft','returned-after'];
 assert.deepEqual(check.proof.map(row=>row.stage),expected,'cross-mode MR return evidence refused');
 const response=close?'closeResponse':'dockClickResponse',other=close?'dockClickResponse':'closeResponse';
 assert.ok(['acknowledged','no-such-window-during-exact-click'].includes(check[response])&&!Object.hasOwn(check,other),'exact mode response required');
 if(close){
  const [, ,closed,draft,reopened]=check.proof;
  assert.equal(closed.closeResponse,check.closeResponse);assert.equal(closed.exactRetired,true);assert.equal(closed.notAutoReopened,true);
  assert.equal(draft.draftMatches,true);assert.equal(reopened.sessionExact,true);assert.equal(reopened.selectionExact,true);
 }else{
  const [, ,canceled,detachedDraft, , ,returnedDraft]=check.proof;
  assert.equal(canceled.sameWindow,true);assert.equal(canceled.closeGuard,true);
  assert.equal(detachedDraft.draftMatches,true);assert.equal(returnedDraft.draftMatches,true);
 }
}
export function newExactHandle(before,after){
 if(!Array.isArray(before)||!Array.isArray(after)||before.length!==1||after.length!==2||new Set(after).size!==2||!after.includes(before[0]))return null;
 return after.find(x=>x!==before[0])??null;
}
const DRAFT='Native private MR handoff draft';
const DOCK='button[aria-label="Move to Main Window"]';
const CLOSE_CONFIRM='//*[@role="dialog" or @role="alertdialog"]//button[normalize-space(.)="Close window"]';
const WATCH_MR='[data-my-work-url="https://gitlab.e2e.test/team/project/-/merge_requests/4"]';
// Frozen MyWorkScreen renders the selected queue as an explicitly named
// section. The Watch button is Add Watch in this already selected queue;
// reopening must activate the existing row, never open an add dialog.
export function existingWatchedMr(doc,selector){
 const visible=n=>n.getClientRects().length>0&&!n.closest('[hidden],[inert],[aria-hidden=true]');
 const home=[...doc.querySelectorAll('[data-work-tab="home"][aria-selected="true"]')].filter(visible);
 const sections=[...doc.querySelectorAll('section[data-watched-work="true"][aria-label="Watched merge requests"]')].filter(visible);
 const rows=[...doc.querySelectorAll(selector)].filter(visible);
 return doc.hasFocus()&&home.length===1&&sections.length===1&&rows.length===1&&sections[0].contains(rows[0])&&rows[0].matches('button[role=option]')&&!rows[0].disabled&&rows[0].getAttribute('aria-disabled')!=='true'&&rows[0].getAttribute('aria-busy')!=='true';
}
const NODE_UUID='[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const CLOSED_DURING_CLICK=new RegExp('^Native WebDriver failed: /session/'+NODE_UUID+'/element/node-'+NODE_UUID+'/click \{"error":"no such window","message":""\}$');
export function expectedCloseClosureError(error){
 const cause=error?.cause?.message;
 return typeof cause==='string'&&CLOSED_DURING_CLICK.test(cause)&&error?.message==='Real Forge mr-detach click failed for '+CLOSE_CONFIRM+': '+cause;
}
export function expectedDockClosureError(error){
 // Only the actual native element click response in #100, never a missing
 // window during preflight, lookup, unrelated click or a subsequent command.
 const cause=error?.cause?.message;
 return typeof cause==='string'&&CLOSED_DURING_CLICK.test(cause)
   &&error?.message==='Real Forge mr-detach click failed for '+DOCK+': '+cause;
}
export function exactReturnedWindows(candidates,mainWindow,detached){
 return Array.isArray(candidates)&&candidates.length===1
   &&candidates[0].owned===true&&candidates[0].win===mainWindow.win
   &&candidates[0].pid===mainWindow.pid&&detached.win!==mainWindow.win
   &&detached.pid===mainWindow.pid;
}
export async function observeNativeDockReturn({click,api,until,windows,foreground,surface,main,second,mainWindow,detached,matchesSurface=exactDetachedSurface}){
 assert.ok(typeof main==='string'&&main&&typeof second==='string'&&second&&main!==second);
 assert.deepEqual((await api('GET','/window/handles')).slice().sort(),[main,second].sort());
 assert.equal(await api('GET','/window'),second);
 assert.deepEqual(foreground(),detached);
 let response='acknowledged';
 try{await click('css selector',DOCK);}catch(error){
   if(!expectedDockClosureError(error))throw error;
   // The native click may have closed its own context before the driver could
   // reply. This is not a pass: read-only closure and destination oracles
   // must all succeed. Never reclick or activate another native window.
   response='no-such-window-during-exact-click';
 }
 await until(async()=>{
   const handles=await api('GET','/window/handles');
   return JSON.stringify(handles)===JSON.stringify([main])
     &&exactReturnedWindows(windows(),mainWindow,detached);
 },'detached MR handle and owned native XID closed; only original main remains',30000);
 await api('POST','/window',{handle:main});
 await until(async()=>await api('GET','/window')===main
   &&exactReturnedWindows(windows(),mainWindow,detached)
   &&JSON.stringify(foreground())===JSON.stringify(mainWindow)
   &&matchesSurface(await surface(),false),'actual original native main foreground and active MR private draft restored',30000);
 const returnedHandle=await api('GET','/window'),returnedHandles=await api('GET','/window/handles');
 const returnedForeground=foreground(),returnedWindows=windows(),returnedSurface=await surface();
 assert.equal(returnedHandle,main);assert.deepEqual(returnedHandles,[main]);
 assert.deepEqual(returnedForeground,mainWindow);
 assert.ok(exactReturnedWindows(returnedWindows,mainWindow,detached));
 assert.ok(matchesSurface(returnedSurface,false));
 console.log('Native MR dock return observation '+JSON.stringify({response,main,second,returnedHandle,returnedHandles,returnedForeground,returnedWindows,focused:returnedSurface.focused,tabSelected:returnedSurface.tabSelected,draftMatches:returnedSurface.draft===DRAFT}));
 return response;
}

export function exactSessionHandoffSurface(state,detached,witness,path){
 if(!["src/edge/b.ts","src/edge/c.ts"].includes(path))return false;
 return state?.focused===true&&(detached?state?.nativeTitleExact===true:state?.title===true)&&state?.branch===true
   &&state?.dock===(detached?1:0)&&state?.tabs===(detached?0:1)
   &&state?.tabSelected===(detached?false:true)
   &&Array.isArray(state?.selected?.paths)&&state.selected.paths.length===1
   &&state.selected.paths[0]===path&&state.selected.diff===true
   &&state.session!==null&&JSON.stringify(state.session)===JSON.stringify(witness);
}

export function exactDetachedSurface(s,detached){
 return s?.focused===true&&s?.title===true&&s?.branch===true&&s?.draft===DRAFT&&s?.dock===(detached?1:0)&&s?.tabs===(detached?0:1)&&s?.tabSelected===(detached?false:true);
}
function xd(...args){const r=spawnSync('/usr/bin/xdotool',args,{encoding:'utf8',timeout:10000});assert.equal(r.status,0);return r.stdout.trim();}
export function exactNewForeground(main,current,title){
 return current?.pid===main.pid&&typeof current.win==='string'&&/^\d+$/.test(current.win)&&current.win!==main.win&&title==='open · Synthetic change 4 #4 — GitEverything';
}
export function exactDetachedCandidate(main,candidates){
 const matching=candidates.filter(c=>exactNewForeground(main,c,c.title)&&c.owned===true);
 assert.ok(matching.length<=1,'ambiguous same-process exact detached MR X11 windows');
 return matching[0]??null;
}
function sameIsolatedExecutable(pid,app){
 return /^\d+$/.test(pid)&&readlinkSync('/proc/'+pid+'/exe')===app&&
   readlinkSync('/proc/'+pid+'/ns/net')===readlinkSync('/proc/self/ns/net')&&
   readlinkSync('/proc/'+pid+'/ns/mnt')===readlinkSync('/proc/self/ns/mnt')&&
   lstatSync('/proc/'+pid).uid===process.getuid();
}
function ownedVisibleWindows(main,app){
 const r=spawnSync('/usr/bin/xdotool',['search','--onlyvisible','--pid',main.pid],{encoding:'utf8',timeout:10000});
 if(r.status===1&&!r.stdout.trim())return [];
 assert.equal(r.status,0,'actual visible native window enumeration failed');
 const ids=r.stdout.trim().split(/\s+/).filter(Boolean);
 assert.ok(ids.length<=32&&new Set(ids).size===ids.length);
 return ids.map(win=>{
   assert.match(win,/^\d+$/);
   const pid=xd('getwindowpid',win),title=xd('getwindowname',win);
   return {win,pid,title,owned:pid===main.pid&&sameIsolatedExecutable(pid,app)};
 });
}
export async function runNativeMrDetach({api,dom,click,typeText,until,screenshot,app,comparison,journal,sessionHandoff=null,closeOnly=false,recordCloseObservation=()=>{}}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED,'1');
 const before=comparison.snapshot(),tab='[data-work-tab='+JSON.stringify(MR_ID)+']',composer='[aria-label="Leave a comment"]',dock=DOCK;
 const nav=t=>'//nav[@aria-label="Review sections"]//button[starts-with(normalize-space(.),'+JSON.stringify(t)+')]';
 const foreground=()=>{
   const win=xd('getactivewindow'),pid=xd('getwindowpid',win);
   assert.ok(sameIsolatedExecutable(pid,app),'not actual frozen application window');return {win,pid};
 };
 const surface=()=>dom('const vis=n=>n.getClientRects().length>0&&!n.closest("[hidden]");const c=document.querySelector(arguments[0]);return {focused:document.hasFocus(),title:document.body.innerText.includes("Synthetic change 4"),branch:document.body.innerText.includes(arguments[1]),draft:c?.value??c?.innerText,dock:[...document.querySelectorAll(arguments[2])].filter(vis).length,tabs:[...document.querySelectorAll(arguments[3])].filter(vis).length,tabSelected:[...document.querySelectorAll(arguments[3])].filter(vis).some(n=>n.getAttribute("aria-selected")==="true")};',[composer,comparison.sourceBranch,dock,tab]);
 const proof=[];
 let mainWindow=null;
 const matchesSurface=(state,detached)=>sessionHandoff
   ? exactSessionHandoffSurface(state,detached,sessionHandoff.witness,sessionHandoff.selectedPath)
   : exactDetachedSurface(state,detached);
 const observeSurface=async()=>{
  const state=await surface();
  if(!sessionHandoff)return state;
  const expected=sessionHandoff.selectedPath,marker=expected==="src/edge/b.ts"?"1":"2";
  const selected=await dom('const visible=n=>n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]");const selected=[...document.querySelectorAll(\'[role="treeitem"][data-path][aria-selected="true"]\')].filter(visible);const diff=[...document.querySelectorAll(arguments[0])].filter(visible);return {paths:selected.map(n=>n.dataset.path),diff:diff.length===1&&diff[0].innerText.includes("EDGE BEFORE "+arguments[1]+" ROW")&&diff[0].innerText.includes("EDGE AFTER "+arguments[1]+" ROW")&&!diff[0].innerText.includes("local-staged")&&!diff[0].innerText.includes("local-unstaged")};',['[data-diff-file-path='+JSON.stringify(expected)+']',marker]);
  // Detached Changes omits the tab label (MR title lives in native
  // chrome). Bind the exact title to the foreground distinct owned XID,
  // while main still requires the exact visible MR tab title.
  const candidate=state.dock===1&&mainWindow?exactDetachedCandidate(mainWindow,ownedVisibleWindows(mainWindow,app)):null;
  const nativeTitleExact=candidate!==null&&xd('getactivewindow')===candidate.win;
  return {...state,nativeTitleExact,selected,session:await sessionHandoff.observe()};
 };
 const checkSession=async(stage,detached)=>{
  const state=await until(async()=>{const v=await observeSurface();return matchesSurface(v,detached)?v:null;},stage+' exact selected file, immutable comparison and same completed UI session');
  proof.push({stage,selected:state.selected,session:state.session});
  await screenshot('native-mr-handoff-'+stage+'.png');
 };
 const checkDraft=async(stage)=>{
  await click('xpath',nav('Conversation'));
  await until(async()=>{const v=await surface();return v.focused===true&&v.draft===DRAFT;},stage+' original unsent conversation draft');
  proof.push({stage,draftMatches:true});
  await click('xpath',nav('Changes')); // do not select a file or recreate chat
 };
 await click('xpath',nav('Conversation'));
 await openNativePrivateComment({dom,click,until});
 await click('css selector',composer);await typeText(DRAFT);
 await until(async()=>exactDetachedSurface(await surface(),false),'exact main MR private draft');
 if(sessionHandoff){await click('xpath',nav('Changes'));await checkSession('main-before',false);}
 const handles=await api('GET','/window/handles');assert.equal(handles.length,1);const main=await api('GET','/window');assert.equal(main,handles[0]);
 mainWindow=foreground();
 const el=await api('POST','/element',{using:'css selector',value:tab});const id=el?.['element-6066-11e4-a52e-4f735466cecf'];assert.ok(id);
 try{await api('POST','/actions',{actions:[{type:'pointer',id:'native-mr-detach',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',duration:100,origin:{'element-6066-11e4-a52e-4f735466cecf':id},x:0,y:0},{type:'pointerDown',button:2},{type:'pointerUp',button:2}]}]});}finally{await api('DELETE','/actions');}
 await click('xpath','//*[@role="menuitem" and normalize-space(.)="Open in New Window"]');
 const second=await until(async()=>newExactHandle(handles,await api('GET','/window/handles')),'actual unique detached MR window handle');
 await api('POST','/window',{handle:second});
 // WebDriver switched to the actual second handle in #85, whose raw
 // screenshot already showed the detached draft and dock action. Switching
 // a browsing context need not activate its X11 window. Explicitly select
 // the unique owned exact title window (normal OS focus action), never
 // change DOM focus or weaken the distinct XID / draft / title assertions.
 let previousDiagnostic='';
 const detached=await until(async()=>{
   const candidates=ownedVisibleWindows(mainWindow,app);
   const exact=exactDetachedCandidate(mainWindow,candidates);
   const observed=await observeSurface();
   const diagnostic=JSON.stringify({windows:candidates,expectedHandle:second,
     actualHandle:await api('GET','/window'),focus:observed.focused,
     title:observed.title,nativeTitleExact:observed.nativeTitleExact??null,branch:observed.branch,draftMatches:observed.draft===DRAFT,
     selectedExact:sessionHandoff?observed.selected?.diff===true&&JSON.stringify(observed.selected.paths)===JSON.stringify([sessionHandoff.selectedPath]):null,sessionExact:sessionHandoff?JSON.stringify(observed.session)===JSON.stringify(sessionHandoff.witness):null,
     dock:observed.dock,tabs:observed.tabs});
   if(diagnostic!==previousDiagnostic){console.log('Native MR detach observation '+diagnostic);previousDiagnostic=diagnostic;}
   if(!exact)return null;
   assert.equal(await api('GET','/window'),second,'unexpected WebDriver window switched');
   if(xd('getactivewindow')!==exact.win)xd('windowactivate','--sync',exact.win);
   const current=foreground();
   if(!exactNewForeground(mainWindow,current,xd('getwindowname',current.win))||current.win!==exact.win)return null;
   return matchesSurface(await observeSurface(),true)?current:null;
 },'actual detached MR distinct same-process focused window with exact loaded private draft');
 assert.notEqual(detached.win,mainWindow.win);assert.equal(detached.pid,mainWindow.pid);
 await until(async()=>matchesSurface(await observeSurface(),true),'actual detached MR exact selected native surface');
 if(sessionHandoff){
   await checkSession('detached-before',true);
   // Real native window close is routed through the draft guard. Cancel once
   // and prove exact owner/window/session/selected file survives.
   assert.deepEqual(foreground(),detached);
   xd('key','--clearmodifiers','alt+F4');
   await until(()=>dom('const ds=[...document.querySelectorAll("[role=dialog],[role=alertdialog]")].filter(n=>n.getClientRects().length>0);return ds.length===1&&ds[0].innerText.includes("Close MR window?")&&ds[0].innerText.includes("Your unfinished draft stays available if you reopen the review in this session.")&&[...ds[0].querySelectorAll("button")].some(n=>n.textContent.trim()==="Close window"&&!n.disabled);'),'actual native close draft confirmation');
   await screenshot('native-mr-handoff-close-confirm.png');
   if(closeOnly){
     // Affirmative close differs from Move to Main: main receives private
     // draft/chat/scroll but must not land the MR until explicit reopen.
     let closeResponse='acknowledged';
     try{await click('xpath',CLOSE_CONFIRM);}catch(error){if(!expectedCloseClosureError(error))throw error;closeResponse='no-such-window-during-exact-click';}
     await until(async()=>JSON.stringify(await api('GET','/window/handles'))===JSON.stringify([main])&&exactReturnedWindows(ownedVisibleWindows(mainWindow,app),mainWindow,detached),'affirmative close retires exact detached handle and XID');
     await api('POST','/window',{handle:main});
     // Closing intentionally does not navigate the main view. Explicitly
     // focus the already-held original main native window for reopen only.
     if(xd('getactivewindow')!==mainWindow.win)xd('windowactivate','--sync',mainWindow.win);
     assert.deepEqual(foreground(),mainWindow);
     const visibleMr=()=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]")).length;',[tab]);
     await until(async()=>await api('GET','/window')===main&&await visibleMr()===0,'closed MR not automatically reopened');
     proof.push({stage:'affirmative-close',closeResponse,exactRetired:true,notAutoReopened:true});recordCloseObservation(proof);
     await click('css selector','[data-work-tab="home"]');
     const existing=()=>dom('return ('+existingWatchedMr.toString()+')(document,arguments[0]);',[WATCH_MR]);
     await until(existing,'existing exact row in selected Watched queue');
     assert.deepEqual(foreground(),mainWindow);
     assert.equal(await api('GET','/window'),main);
     assert.ok(await existing(),'existing exact focused Watch row changed before click');
     await click('css selector',WATCH_MR);
     await until(async()=>await visibleMr()===1&&await api('GET','/window')===main,'explicit reopen one exact MR tab');
     await until(async()=>{const q=await surface();return q.focused&&q.title&&q.branch&&q.tabSelected;},'exact reopened MR metadata');
     await click('xpath',nav('Conversation'));
     await openNativePrivateComment({dom,click,until});
     await until(async()=>{const q=await surface();return q.focused&&q.draft===DRAFT;},'reopened documented private draft');
     proof.push({stage:'reopened-draft',draftMatches:true});recordCloseObservation(proof);await screenshot('native-mr-close-reopened-draft.png');
     await click('xpath',nav('Changes'));
     // Do not select a path after reopen. Capture settled actual selection
     // and same session independently; catalog preservation may fail.
     let stablePath=null,stableSince=0;
     const settled=await until(async()=>{
       const q=await observeSurface();
       if(!q.focused||!q.title||!q.branch||!q.tabSelected||!Array.isArray(q.selected.paths)||q.selected.paths.length!==1)return null;
       const observedPath=q.selected.paths[0];
       const files=['fixture.txt','src/edge/a.ts','src/edge/b.ts','src/edge/c.ts'];if(!files.includes(observedPath))return null;
       const exact=await dom('const p=arguments[0],i=arguments[1],rows=[...document.querySelectorAll("[data-diff-file-path]")].filter(n=>n.dataset.diffFilePath===p&&n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]"));if(rows.length!==1)return false;const t=rows[0].innerText;return !t.includes("local-staged")&&!t.includes("local-unstaged")&&(i===0?t.includes("before")&&t.includes("after"):t.includes("EDGE BEFORE "+(i-1)+" ROW")&&t.includes("EDGE AFTER "+(i-1)+" ROW"));',[observedPath,files.indexOf(observedPath)]);
       if(!exact){stablePath=null;return null;}
       if(stablePath!==observedPath){stablePath=observedPath;stableSince=Date.now();return null;}
       return Date.now()-stableSince>=300?q:null;
     },'reopened actual settled selected path, exact immutable diff and session');
     let sessionExact=false;try{await until(async()=>JSON.stringify(await sessionHandoff.observe())===JSON.stringify(sessionHandoff.witness),'reopened documented exact selected Session',30000);sessionExact=true;}catch{/* preserve diagnostic below; never count missing Session as pass */}
     const selectionExact=settled.selected.paths[0]===sessionHandoff.selectedPath&&settled.selected.diff===true;
     proof.push({stage:'reopened-state',sessionExact,selectionExact,selected:sessionHandoff.initialSelection.includes(settled.selected.paths[0])?'initial-default':settled.selected.paths[0]===sessionHandoff.selectedPath?'expected-nondefault':'other-known-path'});
     recordCloseObservation(proof);await screenshot('native-mr-close-reopened-state.png');
     assert.ok(sessionExact,'documented reopened selected Session did not persist');
     assert.ok(selectionExact,'catalog affirmative close/reopen nondefault immutable selection did not persist');
     assert.deepEqual(comparison.snapshot(),before);assert.ok(journal().every(r=>r.method==='GET'||r.path==='/api/graphql'&&r.method==='POST'));
     return [{caseId:'GE-APP-006',name:'actual affirmative native MR close then explicit reopen preserves same session, draft and immutable nondefault selection',result:'passed',mainWindow,detached,closeResponse,base:comparison.base,head:comparison.head,proof,initialSelection:sessionHandoff.initialSelection,selectedPath:sessionHandoff.selectedPath,sessionProof:sessionHandoff.sessionProof}];
   }
   await click('xpath','//*[@role="dialog" or @role="alertdialog"]//button[normalize-space(.)="Cancel"]');
   await until(()=>dom('return ![...document.querySelectorAll("[role=dialog],[role=alertdialog]")].some(n=>n.getClientRects().length>0);'),'actual native close canceled');
   assert.deepEqual((await api('GET','/window/handles')).slice().sort(),[main,second].sort());
   assert.deepEqual(foreground(),detached);proof.push({stage:'close-canceled',sameWindow:true,closeGuard:true});
   await checkDraft('detached-draft');await checkSession('detached-after',true);
 }
 await screenshot('native-mr-detached.png');assert.deepEqual(comparison.snapshot(),before);
 const dockClickResponse=await observeNativeDockReturn({click,api,until,windows:()=>ownedVisibleWindows(mainWindow,app),foreground,surface:observeSurface,matchesSurface,main,second,mainWindow,detached});
 if(sessionHandoff){
   await checkSession('returned-before',false);await checkDraft('returned-draft');await checkSession('returned-after',false);
   assert.deepEqual(comparison.snapshot(),before);
   assert.ok(journal().every(r=>r.method==='GET'||r.path==='/api/graphql'&&r.method==='POST'),'unsubmitted MR draft wrote remotely');
   return [{caseId:'GE-APP-006',name:'actual native MR session, selected immutable Diff and private draft survive detach and return with no extra session or write',result:'passed',mainWindow,detached,dockClickResponse,base:comparison.base,head:comparison.head,proof,initialSelection:sessionHandoff.initialSelection,selectedPath:sessionHandoff.selectedPath,sessionProof:sessionHandoff.sessionProof}];
 }
 await click('xpath',nav('Changes'));await until(()=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length===1;',['[role="treeitem"][data-path="fixture.txt"]']),'restored actual exact file path');
 await click('css selector','[role="treeitem"][data-path="fixture.txt"]');
 await until(()=>dom('const x=document.querySelector(arguments[0]);return !!x&&x.innerText.includes("before")&&x.innerText.includes("after")&&!x.innerText.includes("local-staged")&&!x.innerText.includes("local-unstaged");',['[data-diff-file-path="fixture.txt"]']),'restored exact immutable comparison');
 await screenshot('native-mr-docked.png');
 assert.deepEqual(comparison.snapshot(),before);
 assert.ok(journal().every(r=>r.method==='GET'||r.path==='/api/graphql'&&r.method==='POST'),'unsubmitted MR draft wrote remotely');
 return [{name:'actual detached native MR return preserves exact tab, private draft and immutable comparison',result:'passed',mainWindow,detached,dockClickResponse,base:comparison.base,head:comparison.head}];
}
