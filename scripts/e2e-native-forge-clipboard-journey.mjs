// Actual X11 clipboard owner and real app focus transitions within the same
// disposable hosted namespace. No reading real desktop state, DOM focus
// simulation, renderer events, or injected transport.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readlinkSync,realpathSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {GL} from './e2e-native-forge-fixture.mjs';
import {readNativeWatches,watchUrl} from './e2e-native-forge-watch-journey.mjs';
export const CLIPBOARD_DOM=Object.freeze({
 offer:`const rows=[...document.querySelectorAll('[role=dialog]')].filter(n=>n.getClientRects().length>0&&!n.closest('[hidden]'));const d=rows[0];return rows.length===1&&d?.innerText.includes("You are not an author, assignee, or reviewer")&&d.querySelector('[data-watch-preview]')?.innerText.includes("Synthetic change "+arguments[0])&&d.querySelector('input[aria-label="Merge request URL"]')?.value===arguments[1];`,
 authored:`const visible=n=>n.getClientRects().length>0&&!n.closest("[hidden]");const rows=[...document.querySelectorAll("[data-my-work-url]")].filter(n=>visible(n)&&n.dataset.myWorkUrl===arguments[0]);if(rows.length!==1)return null;const node=rows[0],authors=[...node.querySelectorAll('[title="Author: fixture-next"]')].filter(visible);return {url:node.dataset.myWorkUrl,text:node.innerText,authors:authors.map(x=>x.title)};`,
});
export function exactNextAuthoredAccount(row){
 return row?.url===watchUrl(5)&&row.text.includes('Synthetic change 5')&&row.text.includes('@fixture-next')&&!row.text.includes('@fixture-user')&&JSON.stringify(row.authors)===JSON.stringify(['Author: fixture-next']);
}
const target=id=>JSON.stringify([GL,'team/project',id]);
const detailPath=id=>'/api/v4/projects/team%2Fproject/merge_requests/'+id;
const readReleased=(row,id,outcome='normal',account='fixture-user')=>row.host===GL&&row.method==='GET'&&row.path===detailPath(id)&&row.account===account&&row.stage==='released'&&row.outcome===outcome&&row.status===200;
function exactRange(range,journal){
 assert.ok(Array.isArray(range)&&range.length===2&&range.every(Number.isInteger)&&range[0]>=0&&range[1]>range[0]&&range[1]<=journal.length);
 return journal.slice(...range);
}
export function verifyRaceMarkers(checks,journal){
 const {observation:unknown}=checks[4],{observation:race}=checks[5],{observation:account}=checks[6];
 const {range:unknownRange,...u}=unknown;
 assert.deepEqual(u,{iid:8,outcome:'missing-reviewers',exactActive:true,noOffer:true});
 assert.ok(exactRange(unknownRange,journal).filter(r=>readReleased(r,8,'missing-reviewers')).length>=2);
 const {range:raceRange,heldSnapshot,heldBeforeRelease,clipboardB,...b}=race;
 assert.deepEqual(b,{a:12,b:8,heldBeforeB:true,aAbsent:true,bOffer:true});
 assert.equal(clipboardB,watchUrl(8));
 const heldRow={host:GL,method:'GET',path:detailPath(12),account:'fixture-user',stage:'captured',outcome:'normal',status:200};
 assert.deepEqual(heldSnapshot,heldRow);assert.deepEqual(heldBeforeRelease,heldRow);
 const raceRows=exactRange(raceRange,journal),i=raceRows.findIndex(r=>readReleased(r,12)),j=raceRows.findIndex(r=>readReleased(r,8));
 assert.ok(unknownRange[1]<=raceRange[0]&&i>=0&&j>i,'stale response and replacement ordering');
 const {range:accountRange,sameAccountRange,...a}=account;
 assert.deepEqual(a,{iid:12,oldAccount:'fixture-user',newAccount:'fixture-next',sameAccountOfferRetained:true,oldOfferRetired:true,authoredRow:{url:watchUrl(5),account:'fixture-next'}});
 assert.ok(raceRange[1]<=sameAccountRange[0]&&sameAccountRange[1]<=accountRange[0]&&exactRange(sameAccountRange,journal).some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/user'&&r.account==='fixture-user'&&r.stage==='released'&&r.status===200));
 assert.ok(exactRange(accountRange,journal).some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/user'&&r.account==='fixture-next'&&r.stage==='released'&&r.status===200));
}
export const CLIPBOARD_MARKERS=[
 'nonparticipant clipboard opens exact MR proposal and no automatic Watch',
 'explicit clipboard Watch persists one exact URL',
 'author assignee reviewer and closed MR open without Watch proposal',
 'already watched exact MR does not reoffer proposal',
 'unknown reviewers never create an automatic or explicit clipboard Watch offer',
 'held clipboard A cannot open or offer after actual B focus; exact B offer only',
 'previous account offer retires after genuine new account read and exact authored UI identity'
];
export function verifyClipboardProof(checks,journal,before,after){
 assert.deepEqual(checks.map(x=>x.name),CLIPBOARD_MARKERS);
 assert.ok(checks.every(x=>x.result==='passed'));
 assert.deepEqual(checks.map(x=>x.saved),[[],...Array.from({length:6},()=>[watchUrl(4)])]);
 verifyRaceMarkers(checks,journal);
 assert.deepEqual(before,after);
 assert.ok(journal.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
 for(const iid of [4,5,6,7,272])assert.ok(journal.some(r=>r.host===GL&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/'+iid&&r.status===200));
}
function xdotool(...args){
 const r=spawnSync('/usr/bin/xdotool',args,{encoding:'utf8',timeout:10000});
 assert.equal(r.status,0,'private actual X11 operation failed');return r.stdout.trim();
}
function copyFixture(text){
 assert.ok(text===''||[4,5,6,7,8,12,272].some(id=>text===watchUrl(id)));
 const r=spawnSync('/usr/bin/xclip',['-selection','clipboard'],{input:text,stdio:['pipe','ignore','ignore'],timeout:5000});
 assert.equal(r.status,0,'private X11 clipboard update failed');
 if(!text)return;
 const read=spawnSync('/usr/bin/xclip',['-selection','clipboard','-o'],{encoding:'utf8',timeout:5000});
 assert.equal(read.status,0,'private X11 clipboard verification failed');
 assert.equal(read.stdout,text,'actual private clipboard changed');return read.stdout;
}
export async function runNativeClipboardJourney({app,root,dom,click,until,screenshot,comparison,journal,controls,verifyAccountUI,onCheck=()=>{}}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED,'1');
 assert.ok(process.env.DISPLAY&&process.env.XAUTHORITY);
 const currentWindow=xdotool('getactivewindow'),pid=xdotool('getwindowpid',currentWindow);
 assert.equal(readlinkSync('/proc/'+pid+'/exe'),app,'foreground window is not exact app');
 const before=comparison.snapshot(),checks=[];
 assert.ok(controls&&typeof controls.setOutcome==='function'&&typeof controls.hold==='function'&&typeof controls.setViewer==='function'&&typeof verifyAccountUI==='function');
 const focusExe=realpathSync('/usr/bin/xterm');
 const other=spawn(focusExe,['-T','GE disposable focus target','-e','/bin/sleep','600'],{stdio:'ignore'});
 let otherWindow,held;
 const dialogCount=()=>dom('return [...document.querySelectorAll("[role=dialog]")].filter(n=>n.getClientRects().length>0).length;');
 const active=id=>dom('const a=[...document.querySelectorAll("[data-work-tab]")].filter(n=>n.dataset.workTab===arguments[0]);return a.length===1&&a[0].getAttribute("aria-selected")==="true";',[target(id)]);
 const detailRows=(id,start)=>journal().slice(start).filter(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/'+id&&r.stage==='released'&&r.status===200);
 try{
  otherWindow=await until(()=>{
   const candidates=xdotool('search','--onlyvisible','--name','^GE disposable focus target$').split('\n').filter(Boolean);
   return candidates.length===1&&xdotool('getwindowpid',candidates[0])===String(other.pid)&&readlinkSync('/proc/'+other.pid+'/exe')===focusExe?candidates[0]:false;
  },'exact disposable blur window');
  const copyAndOpen=async (id,n=1)=>{
    xdotool('windowactivate','--sync',otherWindow);assert.equal(xdotool('getactivewindow'),otherWindow);
    const start=journal().length;
    copyFixture(watchUrl(id));
    xdotool('windowactivate','--sync',currentWindow);assert.equal(xdotool('getactivewindow'),currentWindow);
    await until(()=>active(id),'exact active MR from actual clipboard focus '+id);
    await until(()=>detailRows(id,start).length>=n,'actual authenticated qualification MR reads '+id);
    return start;
  };
  const record=async (index,observation)=>{await screenshot('forge-clipboard-'+(index+1)+'.png');const row={name:CLIPBOARD_MARKERS[index],result:'passed',saved:readNativeWatches(root),...(observation?{observation}:{})};checks.push(row);onCheck(row);};
  const offer=async id=>dom(CLIPBOARD_DOM.offer,[id,watchUrl(id)]);
  const tabExists=id=>dom('return [...document.querySelectorAll("[data-work-tab]")].some(n=>n.dataset.workTab===arguments[0]);',[target(id)]);
  const blur=()=>{xdotool('windowactivate','--sync',otherWindow);assert.equal(xdotool('getactivewindow'),otherWindow);};
  const focus=()=>{xdotool('windowactivate','--sync',currentWindow);assert.equal(xdotool('getactivewindow'),currentWindow);};
  await copyAndOpen(4,2);
  await until(()=>dom('const d=document.querySelector("[role=dialog]");return d?.innerText.includes("You are not an author, assignee, or reviewer")&&d.querySelector("[data-watch-preview]")?.innerText.includes("Synthetic change 4");'),'actual nonparticipant explicit prompt');
  assert.deepEqual(readNativeWatches(root),[]);await record(0);
  await click('xpath','//*[@role="dialog"]//button[normalize-space(.)="Watch MR"]');
  await until(async()=>JSON.stringify(readNativeWatches(root))===JSON.stringify([watchUrl(4)])&&(await dialogCount())===0,'explicit Watch persisted');
  await record(1);
  // Negative checks are anchored to successful exact MR navigation and real
  // qualification completion, plus bounded observation of the visible dialog.
  const noPrompt=async id=>{
    const start=Date.now();while(Date.now()-start<1200){assert.ok(await active(id));assert.equal(await dialogCount(),0);assert.deepEqual(readNativeWatches(root),[watchUrl(4)]);await delay(100);}
  };
  for(const id of [5,6,7,272]){await copyAndOpen(id,id===272?1:2);await noPrompt(id);}
  await record(2);
  await copyAndOpen(4,1);await noPrompt(4);await record(3);
  // Unknown is not inferred from absence: real MR is active, both detail
  // reads returned exact intentionally incomplete reviewer metadata, no offer.
  controls.setOutcome(8,'missing-reviewers');
  const unknownStart=await copyAndOpen(8,2);
  await until(()=>journal().slice(unknownStart).filter(r=>readReleased(r,8,'missing-reviewers')).length>=2,'both unknown-role native MR reads completed');
  await noPrompt(8);await record(4,{iid:8,outcome:'missing-reviewers',exactActive:true,noOffer:true,range:[unknownStart,journal().length]});
  controls.setOutcome(8,'normal');
  // Consume a distinct already-Watched URL before testing stale A/B. The
  // previous unknown B URL would otherwise be intentionally deduplicated.
  await copyAndOpen(4,1);await noPrompt(4);
  // A genuinely started native resolver is held at the synthetic HTTP service.
  // B reaches actual OS clipboard and foreground BEFORE releasing A.
  assert.equal(await tabExists(12),false);
  held=controls.hold(12);const raceStart=journal().length;
  blur();copyFixture(watchUrl(12));focus();
  const heldSnapshot=await until(()=>journal().slice(raceStart).find(r=>r.host===GL&&r.method==='GET'&&r.path===detailPath(12)&&r.account==='fixture-user'&&r.stage==='captured'),'exact stale A response held');
  assert.equal(await tabExists(12),false);assert.equal(await dialogCount(),0);
  blur();const clipboardB=copyFixture(watchUrl(8));focus();
  const heldBeforeRelease=journal().slice(raceStart).find(r=>r.host===GL&&r.path===detailPath(12)&&r.stage==='captured');assert.deepEqual(heldBeforeRelease,heldSnapshot);
  held.release();held=null;
  await until(()=>journal().slice(raceStart).some(r=>readReleased(r,12)),'actual stale A reply released');
  await until(()=>active(8),'actual B MR active');
  await until(()=>offer(8),'exact B proposal from genuine requalification');
  assert.ok(journal().slice(raceStart).some(r=>readReleased(r,8)));
  const raceEnd=Date.now()+1200;
  while(Date.now()<raceEnd){assert.equal(await tabExists(12),false);assert.ok(await active(8)&&await offer(8));assert.deepEqual(readNativeWatches(root),[watchUrl(4)]);await delay(100);}
  await record(5,{a:12,b:8,heldBeforeB:true,aAbsent:true,bOffer:true,heldSnapshot,heldBeforeRelease,clipboardB,range:[raceStart,journal().length]});
  await click('xpath','//*[@role="dialog"]//button[normalize-space(.)="Not now"]');
  await until(async()=>await dialogCount()===0,'B proposal explicitly dismissed, no Watch');
  assert.deepEqual(readNativeWatches(root),[watchUrl(4)]);
  // Existing eligible A proposal is visible for the old account. Change
  // solely the synthetic upstream identity (no DOM or app cache mutation).
  // A separate focus cycle must retain A until the real account refetch,
  // then retire the old-account proposal BEFORE any app navigation.
  await copyAndOpen(12,2);await until(()=>offer(12),'exact old account A proposal');
  await screenshot('forge-clipboard-old-account.png');
  // Positive control: unchanged identity survives the identical real focus
  // cycle, so modal disappearance on a switch isn't just a blur/focus effect.
  const sameAccountStart=journal().length;blur();
  assert.ok(await offer(12),'old same-account offer vanished on blur');focus();
  await until(()=>journal().slice(sameAccountStart).some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/user'&&r.account==='fixture-user'&&r.status===200&&r.stage==='released'),'real same-account control identity response');
  const controlEnd=Date.now()+1200;
  while(Date.now()<controlEnd){assert.ok(await active(12)&&await offer(12));assert.deepEqual(readNativeWatches(root),[watchUrl(4)]);await delay(100);}
  await screenshot('forge-clipboard-account-unchanged.png');const sameAccountRange=[sameAccountStart,journal().length];
  const accountStart=journal().length;blur();
  assert.ok(await offer(12),'old offer already vanished on blur, cannot prove account guard');
  controls.setViewer('fixture-next');focus();
  await until(()=>journal().slice(accountStart).some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/user'&&r.account==='fixture-next'&&r.status===200&&r.stage==='released'),'real application new GitLab account identity response');
  await until(async()=>await active(12)&&await dialogCount()===0,'prior account offer retired while same MR active');
  assert.deepEqual(readNativeWatches(root),[watchUrl(4)]);
  await screenshot('forge-clipboard-account-retired.png');
  // Strong positive account oracle: actual authored UI row uses fixture-next
  // on exact host and MR identity, not only service control or empty modal.
  const authoredRow=await verifyAccountUI();
  assert.deepEqual(authoredRow,{url:watchUrl(5),account:'fixture-next'});
  assert.deepEqual(readNativeWatches(root),[watchUrl(4)]);
  await record(6,{iid:12,oldAccount:'fixture-user',newAccount:'fixture-next',sameAccountOfferRetained:true,oldOfferRetired:true,authoredRow,sameAccountRange,range:[accountStart,journal().length]});
  verifyClipboardProof(checks,journal(),before,comparison.snapshot());
  return checks;
 }finally{
  held?.release();controls.setViewer('fixture-user');controls.setOutcome(8,'normal');copyFixture('');other.kill('SIGTERM');
  if(otherWindow)xdotool('windowactivate','--sync',currentWindow);
 }
}
