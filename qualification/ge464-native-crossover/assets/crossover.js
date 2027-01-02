"use strict";
const invoke=window.__TAURI__.core.invoke;
const title=document.querySelector("#title"), draft=document.querySelector("#draft"),
  viewport=document.querySelector("#code-scroll"), code=document.querySelector("#code"),
  tabs=document.querySelector("#tabs");
let sequence=0, configured=false, isShell=false;
const send=(kind,token,text=null,scroll=null)=>invoke("fixture_report",{
  kind,token,faultEpoch:0,faultPhase:0,faultElapsedMs:0,eventSequence:++sequence,
  checkpointText:text,checkpointScroll:scroll
});
const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
const proof=()=>[draft.value,title.textContent,code.firstElementChild?.textContent,code.lastElementChild?.textContent].join("|");
window.crossShell=async(token,n)=>{
  if(configured||isShell||!Number.isInteger(n)||n<1||n>20)throw new Error("invalid synthetic shell");
  isShell=true;title.textContent="Synthetic logical tabs";
  for(let i=0;i<n;i++){const tab=document.createElement("span");tab.textContent="File "+i;tabs.append(tab)}
  await frame();
  if(tabs.childElementCount!==n)throw new Error("logical tab render mismatch");
  await send("bench_shell_ready",token);
};
window.crossConfigure=async(token,doc,scroll)=>{
  if(configured||isShell||!Number.isInteger(doc)||doc<0||doc>=20)throw new Error("invalid synthetic fresh doc");
  configured=true;title.textContent="file-"+doc+".ts@revision-1";draft.value="draft-"+doc+"-v1";
  const rows=document.createDocumentFragment();
  for(let i=0;i<2000;i++){const row=document.createElement("div");row.textContent="doc-"+doc+" line-"+i;rows.append(row)}
  code.append(rows);draft.hidden=false;viewport.hidden=false;
  viewport.scrollTop=scroll;
  await frame();
  if(code.childElementCount!==2000)throw new Error("synthetic row count mismatch");
  await send("bench_applied",token,proof(),viewport.scrollTop);
};
window.crossRead=async(token,kind)=>{
  if(!configured||isShell||!["bench_checkpoint","bench_resumed"].includes(kind))throw new Error("invalid synthetic checkpoint");
  await frame();
  // No writes on warm resume: prove exact retained DOM and scroll.
  await send(kind,token,proof(),viewport.scrollTop);
};
window.crossPulse=async token=>{
  if(!isShell)throw new Error("not synthetic shell");
  await send("bench_pulse",token);
};
void send("bench_ready",0);
