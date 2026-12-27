// Real native MR separate window and return, preserving exact private draft
// and immutable comparison. Fail closed if WebDriver multi-window unsupported.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readlinkSync} from 'node:fs';
import {MR_ID,openNativePrivateComment} from './e2e-native-forge-mr-journey.mjs';
export function newExactHandle(before,after){
 if(!Array.isArray(before)||!Array.isArray(after)||before.length!==1||after.length!==2||new Set(after).size!==2||!after.includes(before[0]))return null;
 return after.find(x=>x!==before[0])??null;
}
const DRAFT='Native private MR handoff draft';
export function exactDetachedSurface(s,detached){
 return s?.focused===true&&s?.title===true&&s?.branch===true&&s?.draft===DRAFT&&s?.dock===(detached?1:0)&&s?.tabs===(detached?0:1);
}
function xd(...args){const r=spawnSync('/usr/bin/xdotool',args,{encoding:'utf8',timeout:10000});assert.equal(r.status,0);return r.stdout.trim();}
export function exactNewForeground(main,current,title){
 return current?.pid===main.pid&&typeof current.win==='string'&&/^\d+$/.test(current.win)&&current.win!==main.win&&title==='Synthetic change 4';
}
export async function runNativeMrDetach({api,dom,click,typeText,until,screenshot,app,comparison,journal}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED,'1');
 const before=comparison.snapshot(),tab='[data-work-tab='+JSON.stringify(MR_ID)+']',composer='[aria-label="Leave a comment"]',dock='button[aria-label="Move to Main Window"]';
 const nav=t=>'//nav[@aria-label="Review sections"]//button[starts-with(normalize-space(.),'+JSON.stringify(t)+')]';
 const foreground=()=>{
   const win=xd('getactivewindow'),pid=xd('getwindowpid',win);
   assert.equal(readlinkSync('/proc/'+pid+'/exe'),app,'not actual frozen application window');return {win,pid};
 };
 const surface=()=>dom('const vis=n=>n.getClientRects().length>0&&!n.closest("[hidden]");const c=document.querySelector(arguments[0]);return {focused:document.hasFocus(),title:document.body.innerText.includes("Synthetic change 4"),branch:document.body.innerText.includes(arguments[1]),draft:c?.value??c?.innerText,dock:[...document.querySelectorAll(arguments[2])].filter(vis).length,tabs:[...document.querySelectorAll(arguments[3])].filter(vis).length};',[composer,comparison.sourceBranch,dock,tab]);
 await click('xpath',nav('Conversation'));
 await openNativePrivateComment({dom,click,until});
 await click('css selector',composer);await typeText(DRAFT);
 await until(async()=>exactDetachedSurface(await surface(),false),'exact main MR private draft');
 const handles=await api('GET','/window/handles');assert.equal(handles.length,1);const main=await api('GET','/window');assert.equal(main,handles[0]);
 const mainWindow=foreground();
 const el=await api('POST','/element',{using:'css selector',value:tab});const id=el?.['element-6066-11e4-a52e-4f735466cecf'];assert.ok(id);
 try{await api('POST','/actions',{actions:[{type:'pointer',id:'native-mr-detach',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',duration:100,origin:{'element-6066-11e4-a52e-4f735466cecf':id},x:0,y:0},{type:'pointerDown',button:2},{type:'pointerUp',button:2}]}]});}finally{await api('DELETE','/actions');}
 await click('xpath','//*[@role="menuitem" and normalize-space(.)="Open in New Window"]');
 const second=await until(async()=>newExactHandle(handles,await api('GET','/window/handles')),'actual unique detached MR window handle');
 await api('POST','/window',{handle:second});
 const detached=await until(async()=>{
   const current=foreground();
   if(!exactNewForeground(mainWindow,current,xd('getwindowname',current.win)))return null;
   return await exactDetachedSurface(await surface(),true)?current:null;
 },'actual detached MR distinct same-process focused window with exact loaded private draft');
 assert.notEqual(detached.win,mainWindow.win);assert.equal(detached.pid,mainWindow.pid);
 await until(async()=>exactDetachedSurface(await surface(),true),'actual detached MR exact private draft');
 await screenshot('native-mr-detached.png');assert.deepEqual(comparison.snapshot(),before);
 await click('css selector',dock);await until(async()=>JSON.stringify(await api('GET','/window/handles'))===JSON.stringify(handles),'detached MR native handle closed');
 await api('POST','/window',{handle:main});await until(()=>{const current=foreground();return current.win===mainWindow.win&&current.pid===mainWindow.pid;},'actual original native main foreground restored');assert.deepEqual(foreground(),mainWindow);
 await until(async()=>exactDetachedSurface(await surface(),false),'restored one exact main MR tab private draft');
 await click('xpath',nav('Changes'));await until(()=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length===1;',['[role="treeitem"][data-path="fixture.txt"]']),'restored actual exact file path');
 await click('css selector','[role="treeitem"][data-path="fixture.txt"]');
 await until(()=>dom('const x=document.querySelector(arguments[0]);return !!x&&x.innerText.includes("before")&&x.innerText.includes("after")&&!x.innerText.includes("local-staged")&&!x.innerText.includes("local-unstaged");',['[data-diff-file-path="fixture.txt"]']),'restored exact immutable comparison');
 await screenshot('native-mr-docked.png');
 assert.deepEqual(comparison.snapshot(),before);
 assert.ok(journal().every(r=>r.method==='GET'||r.path==='/api/graphql'&&r.method==='POST'),'unsubmitted MR draft wrote remotely');
 return [{name:'actual detached native MR return preserves exact tab, private draft and immutable comparison',result:'passed',mainWindow,detached,base:comparison.base,head:comparison.head}];
}
