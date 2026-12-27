// Distinct missing native MY006 qualification race. Actual private X11
// clipboard + WebDriver observations, real app-owned pinned glab, no app IPC,
// cache manipulation, provider writes or previous seven marker repetitions.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readlinkSync,realpathSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {GL} from './e2e-native-forge-fixture.mjs';
import {readNativeWatches,watchUrl} from './e2e-native-forge-watch-journey.mjs';
export const BRACKET_MARKER='in-flight clipboard qualification rejects mismatched authenticated pre/post accounts without stale proposal or automatic Watch';
export const BRACKET_IID=16,BRACKET_PATH='/api/v4/projects/team%2Fproject/merge_requests/16';
const accountRow=(r,account)=>r?.host===GL&&r.method==='GET'&&r.path==='/api/v4/user'&&r.account===account&&r.stage==='released'&&r.status===200;
const detail=(r,sequence,stage)=>r?.host===GL&&r.method==='GET'&&r.path===BRACKET_PATH&&r.account==='fixture-user'&&r.outcome==='normal'&&r.watchDetailSequence===sequence&&r.stage===stage&&r.status===200;
export function verifyBracketProof(check,journal,before,after){
 assert.equal(check.name,BRACKET_MARKER);assert.equal(check.result,'passed');assert.deepEqual(check.saved,[]);
 const x=check.observation;
 assert.equal(x.iid,BRACKET_IID);assert.equal(x.clipboard,watchUrl(BRACKET_IID));
 assert.equal(x.originalAccount,'fixture-user');assert.equal(x.finalAccount,'fixture-next');
 assert.ok(Array.isArray(x.range)&&x.range.length===2&&x.range.every(Number.isInteger)&&x.range[0]>=0&&x.range[1]<=journal.length);
 const {firstIndex,beforeIndex,detailIndex,releaseBoundary,afterIndex}=x.order;
 assert.ok([firstIndex,beforeIndex,detailIndex,releaseBoundary,afterIndex].every(Number.isInteger)&&
   x.range[0]<=firstIndex&&firstIndex<beforeIndex&&beforeIndex<detailIndex&&detailIndex<releaseBoundary&&releaseBoundary<=afterIndex&&afterIndex<x.range[1]);
 assert.ok(detail(journal[firstIndex],1,'released'));assert.ok(accountRow(journal[beforeIndex],'fixture-user'));
 assert.ok(detail(journal[detailIndex],2,'released'));assert.ok(accountRow(journal[afterIndex],'fixture-next'));
 assert.deepEqual(x.first,journal[firstIndex]);assert.deepEqual(x.before,journal[beforeIndex]);
 assert.ok(detail(x.heldBeforeSwitch,2,'captured'));assert.deepEqual(x.heldAfterSwitch,x.heldBeforeSwitch);
 assert.deepEqual({...x.heldBeforeSwitch,stage:'released'},journal[detailIndex]);
 assert.deepEqual(x.after,journal[afterIndex]);
 const queries=journal.slice(...x.range).filter(r=>r.path===BRACKET_PATH&&r.watchDetailSequence!==undefined);
 assert.deepEqual(queries.map(r=>r.watchDetailSequence),[1,2],'exact initial and qualifying Watch detail queries only');
 assert.ok(x.foregroundUnchanged===true&&x.noProposal===true&&x.sameMrActive===true&&x.heldSamples>=2&&x.completedSamples>=10);
 assert.ok(x.completedTitle==='Synthetic change 16');
 assert.deepEqual(before,after);
 assert.ok(journal.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
}
function xdotool(...args){
 const r=spawnSync('/usr/bin/xdotool',args,{encoding:'utf8',timeout:10000});
 assert.equal(r.status,0,'private actual X11 operation failed');return r.stdout.trim();
}
function clipboard(write){
 const value=watchUrl(BRACKET_IID);
 if(write!==undefined){
  assert.ok(write===value||write==='');
  const r=spawnSync('/usr/bin/xclip',['-selection','clipboard'],{input:write,stdio:['pipe','ignore','ignore'],timeout:5000});
  assert.equal(r.status,0,'private actual X11 clipboard update failed');
  if(write==='')return;
 }
 const r=spawnSync('/usr/bin/xclip',['-selection','clipboard','-o'],{encoding:'utf8',timeout:5000});
 assert.equal(r.status,0,'private actual X11 clipboard read failed');assert.equal(r.stdout,value,'exact clipboard changed');return r.stdout;
}
export const BRACKET_DOM=`const visible=n=>n.getClientRects().length>0&&!n.closest('[hidden]');
 const tabs=[...document.querySelectorAll('[data-work-tab]')].filter(n=>visible(n)&&n.dataset.workTab===arguments[0]);
 const active=tabs.length===1&&tabs[0].getAttribute('aria-selected')==='true';
 const dialogs=[...document.querySelectorAll('[role=dialog]')].filter(visible).length;
 const titles=[...document.querySelectorAll('.review-workbench-title')].filter(visible).map(n=>n.innerText.trim());
 return {active,dialogs,focused:document.hasFocus(),title:titles.length===1?titles[0]:null};`;
export function bracketVisible(state,completed=false){
 return state?.active===true&&state.dialogs===0&&state.focused===true&&(!completed||state.title==='Synthetic change 16');
}
export async function runNativeAccountBracket({app,root,dom,until,screenshot,comparison,journal,journalOffset,controls}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED,'1');
 assert.equal(process.env.GE_NATIVE_SCENARIO,'forge-gui-clipboard');assert.equal(process.env.GE_NATIVE_CLIPBOARD_BRACKET_ONLY,'1');
 assert.ok(process.env.DISPLAY&&process.env.XAUTHORITY&&Number.isInteger(journalOffset)&&journalOffset>=0);
 assert.ok(controls&&typeof controls.hold==='function'&&typeof controls.setViewer==='function');
 const win=xdotool('getactivewindow'),pid=xdotool('getwindowpid',win);
 assert.equal(readlinkSync('/proc/'+pid+'/exe'),app,'exact foreground app executable required');
 const current=()=>dom(BRACKET_DOM,[JSON.stringify([GL,'team/project',BRACKET_IID])]);
 const ownership=()=>{assert.equal(xdotool('getactivewindow'),win);assert.equal(xdotool('getwindowpid',win),pid);
  assert.equal(readlinkSync('/proc/'+pid+'/exe'),app);assert.equal(readlinkSync('/proc/'+pid+'/ns/net'),readlinkSync('/proc/self/ns/net'));};
 const ownAndObserve=async completed=>{ownership();clipboard();const s=await current();assert.ok(bracketVisible(s,completed),'exact MR/foreground/no proposal changed');assert.deepEqual(readNativeWatches(root),[]);return s;};
 assert.equal((await current()).active,false);assert.deepEqual(readNativeWatches(root),[]);
 const before=comparison.snapshot(),start=journal().length;
 const focusExe=realpathSync('/usr/bin/xterm'),other=spawn(focusExe,['-T','GE private bracket focus target','-e','/bin/sleep','180'],{stdio:'ignore'});
 let otherWin,hold;
 try {
  otherWin=await until(()=>{const rows=xdotool('search','--onlyvisible','--name','^GE private bracket focus target$').split('\n').filter(Boolean);
   return rows.length===1&&xdotool('getwindowpid',rows[0])===String(other.pid)&&readlinkSync('/proc/'+other.pid+'/exe')===focusExe?rows[0]:false;},'exact disposable focus target');
  hold=controls.hold();
  xdotool('windowactivate','--sync',otherWin);assert.equal(xdotool('getactivewindow'),otherWin);
  const copied=clipboard(watchUrl(BRACKET_IID));xdotool('windowactivate','--sync',win);ownership();
  // Do not use another focus event, navigation, dialog close or input from
  // this point until the bracket completes. The native Watch qualifier reads
  // old /user, then second exact ?with_labels_details=true detail is held.
  await until(()=>journal().some(r=>detail(r,2,'captured')),'actual second exact Watch detail captured after old account');
  const fixtureObservation=hold.observation();
  const firstIndex=fixtureObservation.firstIndex-journalOffset,beforeIndex=fixtureObservation.beforeIndex-journalOffset,detailIndex=fixtureObservation.detailIndex-journalOffset;
  assert.ok(start<=firstIndex&&firstIndex<beforeIndex&&beforeIndex<detailIndex);
  assert.deepEqual(journal()[firstIndex],fixtureObservation.first);assert.deepEqual(journal()[beforeIndex],fixtureObservation.before);
  const held=fixtureObservation.detail;assert.deepEqual(journal()[detailIndex],held);
  await until(async()=>{ownership();return bracketVisible(await current());},'exact MR !16 selected while qualifying response held',10000);
  let heldSamples=0;await ownAndObserve(false);heldSamples++;
  await screenshot('forge-clipboard-account-bracket-held.png');
  controls.setViewer('fixture-next');await ownAndObserve(false);heldSamples++;
  const heldAfterSwitch=hold.observation().detail;assert.deepEqual(heldAfterSwitch,held);
  const releaseBoundary=journal().length;hold.release();
  // The old detail is released, then the exact new identity must actually
  // return through app-owned native glab. No focus invalidation is used.
  await until(()=>detail(journal()[detailIndex],2,'released'),'actual old-account detail released',10000);
  const afterIndex=await until(()=>{const pos=journal().findIndex((r,i)=>i>=releaseBoundary&&accountRow(r,'fixture-next'));return pos<0?false:pos;},'actual post-release new authenticated GitLab identity',10000);
  const after=journal()[afterIndex];assert.ok(accountRow(after,'fixture-next'));
  let completedSamples=0,completedTitle;
  await until(async()=>{ownership();const s=await current();assert.ok(s.active&&s.focused&&s.dialogs===0);return bracketVisible(s,true);},'actual same MR title visible after account bracket',10000);
  const started=Date.now(),deadline=started+2000,limit=started+6000;
  while(Date.now()<deadline||completedSamples<10){assert.ok(Date.now()<limit,'bounded no-proposal observation exceeded limit');const s=await ownAndObserve(true);completedTitle=s.title;completedSamples++;await delay(100);}
  await screenshot('forge-clipboard-account-bracket-completed.png');await ownAndObserve(true);
  const check={name:BRACKET_MARKER,result:'passed',saved:readNativeWatches(root),observation:{iid:BRACKET_IID,clipboard:copied,
   originalAccount:'fixture-user',finalAccount:'fixture-next',range:[start,journal().length],
   order:{firstIndex,beforeIndex,detailIndex,releaseBoundary,afterIndex},first:fixtureObservation.first,before:fixtureObservation.before,
   heldBeforeSwitch:held,heldAfterSwitch,after,foregroundUnchanged:true,noProposal:true,sameMrActive:true,heldSamples,completedSamples,completedTitle}};
  verifyBracketProof(check,journal(),before,comparison.snapshot());return [check];
 }finally{
  hold?.abort();controls.setViewer('fixture-user');clipboard('');other.kill('SIGTERM');
  if(otherWin)xdotool('windowactivate','--sync',win);
 }
}
