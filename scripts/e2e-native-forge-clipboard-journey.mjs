// Actual X11 clipboard owner and real app focus transitions within the same
// disposable hosted namespace. No reading real desktop state, DOM focus
// simulation, renderer events, or injected transport.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readlinkSync,realpathSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {GL} from './e2e-native-forge-fixture.mjs';
import {readNativeWatches,watchUrl} from './e2e-native-forge-watch-journey.mjs';
const target=id=>JSON.stringify([GL,'team/project',id]);
export const CLIPBOARD_MARKERS=[
 'nonparticipant clipboard opens exact MR proposal and no automatic Watch',
 'explicit clipboard Watch persists one exact URL',
 'author assignee reviewer and closed MR open without Watch proposal',
 'already watched exact MR does not reoffer proposal'
];
export function verifyClipboardProof(checks,journal,before,after){
 assert.deepEqual(checks.map(x=>x.name),CLIPBOARD_MARKERS);
 assert.ok(checks.every(x=>x.result==='passed'));
 assert.deepEqual(checks.map(x=>x.saved),[[],[watchUrl(4)],[watchUrl(4)],[watchUrl(4)]]);
 assert.deepEqual(before,after);
 assert.ok(journal.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
 for(const iid of [4,5,6,7,272])assert.ok(journal.some(r=>r.host===GL&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/'+iid&&r.status===200));
}
function xdotool(...args){
 const r=spawnSync('/usr/bin/xdotool',args,{encoding:'utf8',timeout:10000});
 assert.equal(r.status,0,'private actual X11 operation failed');return r.stdout.trim();
}
function copyFixture(text){
 assert.ok(text===''||[4,5,6,7,272].some(id=>text===watchUrl(id)));
 const r=spawnSync('/usr/bin/xclip',['-selection','clipboard'],{input:text,stdio:['pipe','ignore','ignore'],timeout:5000});
 assert.equal(r.status,0,'private X11 clipboard update failed');
}
export async function runNativeClipboardJourney({app,root,dom,click,until,screenshot,comparison,journal}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED,'1');
 assert.ok(process.env.DISPLAY&&process.env.XAUTHORITY);
 const currentWindow=xdotool('getactivewindow'),pid=xdotool('getwindowpid',currentWindow);
 assert.equal(readlinkSync('/proc/'+pid+'/exe'),app,'foreground window is not exact app');
 const before=comparison.snapshot(),checks=[];
 const focusExe=realpathSync('/usr/bin/xterm');
 const other=spawn(focusExe,['-T','GE disposable focus target','-e','/bin/sleep','180'],{stdio:'ignore'});
 let otherWindow;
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
  const record=async index=>{await screenshot('forge-clipboard-'+(index+1)+'.png');checks.push({name:CLIPBOARD_MARKERS[index],result:'passed',saved:readNativeWatches(root)});};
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
  verifyClipboardProof(checks,journal(),before,comparison.snapshot());
  return checks;
 }finally{
  copyFixture('');other.kill('SIGTERM');
  if(otherWindow)xdotool('windowactivate','--sync',currentWindow);
 }
}
