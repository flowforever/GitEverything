// Actual WebDriver MR Chat user journey with isolated native synthetic Codex CLI.
// No renderer injection, product state writes, real provider or remote writes.
// Runner must call prepareNativeMrChatFixture before launching app and prepend its binDir.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const HOST="gitlab.e2e.test", MR_URL="https://"+HOST+"/team/project/-/merge_requests/4";
const TAB=JSON.stringify([HOST,"team/project",4]), MODEL="fixture-model", THREAD="fixture-native-mr-chat-thread";
const FILE="fixture.txt", ROOT_RE=/^ge-native-e2e\.[A-Za-z0-9]+$/, OID=/^[0-9a-f]{40}$/;
const messages={first:"FIXTURE_CHAT_FIRST", followup:"FIXTURE_CHAT_FOLLOWUP", cancel:"FIXTURE_CHAT_CANCEL", resume:"FIXTURE_CHAT_RESUME"};
const results={first:"Fixture streaming Fixture first complete", resume:"Fixture streaming Fixture resumed complete"};
export const MR_CHAT_MARKERS=[
 "actual MR Chat exact MR/file/revisions and read-only native CLI start",
 "actual MR Chat follows up same live thread and turn, then copies response",
 "actual MR Chat cancels exact resumed native CLI without terminal success",
 "actual MR Chat resumes original thread after cancellation without new chat or remote writes"
];
const hash=v=>createHash("sha256").update(v).digest("hex");
const canonical=p=>{assert.equal(path.resolve(p),p);assert.equal(realpathSync(p),p);return p;};
function privateRoot(root){canonical(root);assert.match(path.basename(root),ROOT_RE);const s=lstatSync(root);assert.ok(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&!(s.mode&0o077));return root;}
function isolated(root){assert.equal(process.platform,"linux");assert.equal(process.env.GITHUB_ACTIONS,"true");assert.equal(process.env.RUNNER_OS,"Linux");assert.equal(process.env.GE_NATIVE_DIR,root);assert.equal(process.env.HOME,path.join(root,"home"));assert.equal(path.dirname(root),canonical(process.env.RUNNER_TEMP));privateRoot(root);assert.deepEqual(readdirSync("/sys/class/net").sort(),["lo"]);assert.ok(readFileSync("/proc/net/route","utf8").split("\n").slice(1).filter(Boolean).every(line=>line.trim().split(/\s+/)[0]==="lo"&&line.trim().split(/\s+/)[1]!=="00000000"));}
function checkedComparison(root,c){assert.equal(c.file,FILE);assert.equal(c.sourceBranch,"fixture/change-4");assert.match(c.base,OID);assert.match(c.head,OID);assert.notEqual(c.base,c.head);for(const p of [c.repo,c.linked]){canonical(p);assert.ok(p.startsWith(root+path.sep));}assert.notEqual(c.repo,c.linked);}
export function nativeMrChatFixtureSource(){return fileURLToPath(new URL("./e2e-native-mr-chat-fixture.py",import.meta.url));}
export function prepareNativeMrChatFixture(root,comparison){
 isolated(root);checkedComparison(root,comparison);
 const dir=path.join(root,"agent-fixture"), binDir=path.join(dir,"bin"), journal=path.join(dir,"journal"), binary=path.join(binDir,"codex");
 for(const p of [dir,binDir,journal])mkdirSync(p,{mode:0o700});
 copyFileSync(nativeMrChatFixtureSource(),binary);chmodSync(binary,0o700);
 return {root,dir,binDir,journal,binary,binarySha256:hash(readFileSync(binary))};
}
export function chatPlan(root,c,cwd,step){
 assert.ok(["first","cancel","resume"].includes(step));assert.ok([c.repo,c.linked].includes(cwd));assert.ok(cwd.startsWith(root+path.sep));assert.match(c.base,OID);assert.match(c.head,OID);assert.notEqual(c.base,c.head);assert.equal(c.file,FILE);
 return {tag:"native-chat-"+step,mode:step==="first"?"chat-steer":step==="cancel"?"chat-cancel-resume":"chat-resume",
  model:MODEL,thread:THREAD,turn:"fixture-turn-"+step,approval:"on-request",reviewer:"auto_review",cwd,base:c.base,head:c.head,
  required:[messages[step]],forbidden:["local-staged","local-unstaged"],followup:messages.followup,mrUrl:MR_URL,expectedFirst:step==="first",
  result:step==="first"?"Fixture first complete":step==="resume"?"Fixture resumed complete":"Fixture forbidden cancelled completion"};
}
function writePlan(f,p){assert.equal(hash(readFileSync(f.binary)),f.binarySha256);assert.ok(!existsSync(path.join(f.journal,p.tag+".native-start.json")));const t=path.join(f.dir,p.tag+".tmp");writeFileSync(t,JSON.stringify(p),{flag:"wx",mode:0o600});renameSync(t,path.join(f.dir,"plan.json"));}
const digestOk=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
function procStart(pid){const raw=readFileSync("/proc/"+pid+"/stat","utf8");assert.ok(raw.startsWith(pid+" ("));const ticks=raw.slice(raw.lastIndexOf(")")+2).split(/\s+/)[19];assert.match(ticks,/^\d+$/);return ticks;}
function assertLive(f,start){
 const p="/proc/"+start.pid;assert.ok(existsSync(p),"real provider child absent");
 const startTicks=procStart(start.pid),executable=realpathSync(p+"/exe"),cwd=realpathSync(p+"/cwd");
 assert.equal(executable,realpathSync("/usr/bin/python3"),"unexpected child executable");assert.equal(cwd,start.cwd,"native provider cwd changed");
 const rawArgs=readFileSync(p+"/cmdline");const args=rawArgs.toString().split("\0").filter(Boolean);
 assert.equal(args.filter(a=>a===f.binary).length,1,"native fixture program not exact");
 let pid=start.pid,appPid=null,appExecutable=null;
 for(let i=0;i<8&&pid>1;i++){const stat=readFileSync("/proc/"+pid+"/status","utf8");const m=/^PPid:\s+(\d+)$/m.exec(stat);assert.ok(m);pid=Number(m[1]);if(pid>1&&realpathSync("/proc/"+pid+"/exe")===path.join(f.root,"gitdesktop")){appPid=pid;appExecutable=path.join(f.root,"gitdesktop");break;}}
 assert.ok(appPid,"native child is not owned by exact app executable");const appStartTicks=procStart(appPid);
 assert.equal(procStart(start.pid),startTicks);assert.equal(procStart(appPid),appStartTicks);assert.equal(realpathSync("/proc/"+appPid+"/exe"),appExecutable);
 return {pid:start.pid,startTicks,executable,fixtureScript:f.binary,fixtureOccurrences:1,cmdlineSha256:hash(rawArgs),cwd,appPid,appStartTicks,appExecutable};
}
function note(f,step,kind){const p=path.join(f.journal,"native-chat-"+step+"."+kind+".json");if(!existsSync(p))return null;canonical(p);const s=lstatSync(p);assert.ok(s.isFile()&&s.uid===process.getuid()&&s.size<32768);return JSON.parse(readFileSync(p,"utf8"));}
const dead=pid=>!existsSync("/proc/"+pid);
export function verifyChatStart(p,start,prompt){
 assert.equal(start.kind,"chat");assert.equal(start.cwd,p.cwd);assert.equal(start.thread,THREAD);assert.equal(start.resumed,!p.expectedFirst);assert.equal(start.approval,"on-request");assert.equal(start.reviewer,"auto_review");assert.equal(start.sandbox,"read-only");assert.ok(Number.isSafeInteger(start.pid)&&start.pid>1);
 assert.match(prompt.sha256,/^[0-9a-f]{64}$/);assert.deepEqual(prompt.matched,p.required);assert.deepEqual(prompt.excluded,p.forbidden);assert.equal(prompt.exactMrLink,p.expectedFirst);assert.equal(prompt.base,p.base);assert.equal(prompt.head,p.head);assert.equal(prompt.workingCheckout,p.cwd);
}
function readChatSnapshot(root){const file=path.join(root,"data","io.github.flowforever.giteverything.e2e","mr-chats.json");if(!existsSync(file))return null;canonical(file);const s=lstatSync(file);assert.ok(s.isFile()&&s.uid===process.getuid()&&s.size<2_000_000);const raw=readFileSync(file);assert.ok(raw.length<2_000_000);const rows=JSON.parse(raw.toString("utf8")).chats;assert.ok(Array.isArray(rows));assert.equal(rows.filter(r=>r.mr?.host!==HOST||r.mr?.repoFullName!=="team/project"||r.mr?.number!==4).length,0);assert.ok(rows.length<=1);return {session:rows[0]??null,sha256:hash(raw),bytes:raw.length};}
const readChats=root=>readChatSnapshot(root)?.session??null;
function exactKeys(o,keys){assert.ok(o&&typeof o==="object"&&!Array.isArray(o));assert.deepEqual(Object.keys(o).sort(),[...keys].sort(),"unexpected receipt field; do not export");}
const receiptKeys={
 "native-start":["kind","cwd","thread","resumed","approval","reviewer","sandbox","pid"],
 prompt:["sha256","matched","excluded","exactMrLink","base","head","workingCheckout"],
 "steer-prompt":["sha256","matched","excluded","exactMrLink","base","head","workingCheckout"],
 steer:["thread","turn","sha256","followup"],ready:["pid"],done:["thread","turn","sha256"]
};
const steps={first:["native-start","prompt","steer-prompt","steer","done"],cancel:["native-start","prompt","ready"],resume:["native-start","prompt","ready","done"]};
const journalNames=Object.entries(steps).flatMap(([step,kinds])=>kinds.map(kind=>"native-chat-"+step+"."+kind+".json")).sort();
function journalSnapshot(f){
 const files=readdirSync(f.journal).sort(),release="native-chat-resume.release";
 assert.deepEqual(files,[...journalNames,release].sort(),"missing or extra native receipt");
 const gate=canonical(path.join(f.journal,release));assert.equal(readFileSync(gate,"utf8"),"release\n");
 const records={};
 for(const name of journalNames){
  const file=canonical(path.join(f.journal,name)),st=lstatSync(file);assert.ok(st.isFile()&&st.uid===process.getuid()&&st.size<32768);
  const raw=readFileSync(file);assert.ok(raw.length<32768);records[name]={rawSha256:hash(raw),bytes:raw.length,metadata:JSON.parse(raw.toString("utf8"))};
 }
 return records;
}
export function validateEvidenceExport({root,fixtureBinary,fixtureBinarySha256,comparison,cwd,records,live,persisted}){
 assert.equal(fixtureBinary,path.join(root,"agent-fixture","bin","codex"));assert.ok(digestOk(fixtureBinarySha256));assert.deepEqual(Object.keys(records).sort(),journalNames);
 assert.deepEqual(Object.keys(live).sort(),Object.keys(steps).sort());
 const validated={};
 for(const [step,kinds] of Object.entries(steps)){
  const plan=chatPlan(root,comparison,cwd,step),v={};
  for(const kind of kinds){
   const name=plan.tag+"."+kind+".json",r=records[name];exactKeys(r,["rawSha256","bytes","metadata"]);assert.ok(digestOk(r.rawSha256)&&Number.isSafeInteger(r.bytes)&&r.bytes>0&&r.bytes<32768);
   exactKeys(r.metadata,receiptKeys[kind]);v[kind]=r.metadata;validated[name]={...r,metadataSha256:hash(JSON.stringify(r.metadata))};
  }
  const start=v["native-start"];verifyChatStart(plan,start,v.prompt);
  const proc=live[step];exactKeys(proc,["pid","startTicks","executable","fixtureScript","fixtureOccurrences","cmdlineSha256","cwd","appPid","appStartTicks","appExecutable"]);
  assert.equal(proc.pid,start.pid);assert.match(proc.startTicks,/^\d+$/);assert.ok(typeof proc.executable==="string"&&proc.executable.startsWith("/usr/bin/python3"));assert.equal(proc.fixtureScript,fixtureBinary);assert.equal(proc.fixtureOccurrences,1);assert.ok(digestOk(proc.cmdlineSha256));assert.equal(proc.cwd,cwd);assert.ok(Number.isSafeInteger(proc.appPid)&&proc.appPid>1&&proc.appPid!==proc.pid);assert.match(proc.appStartTicks,/^\d+$/);assert.equal(proc.appExecutable,path.join(root,"gitdesktop"));
  if(step==="first"){
   assert.equal(v.steer.thread,THREAD);assert.equal(v.steer.turn,plan.turn);assert.equal(v.steer.followup,messages.followup);assert.ok(digestOk(v.steer.sha256));const p=v["steer-prompt"];assert.equal(p.sha256,v.steer.sha256);assert.deepEqual(p.matched,[messages.followup]);assert.deepEqual(p.excluded,plan.forbidden);assert.equal(p.exactMrLink,false);assert.equal(p.base,comparison.base);assert.equal(p.head,comparison.head);assert.equal(p.workingCheckout,cwd);
  }else assert.equal(v.ready.pid,start.pid);
  if(step!=="cancel"){assert.equal(v.done.thread,THREAD);assert.equal(v.done.turn,plan.turn);assert.equal(v.done.sha256,hash(results[step]));}
 }
 const appOwners=new Set(Object.values(live).map(p=>p.appPid+":"+p.appStartTicks));assert.equal(appOwners.size,1,"native app owner changed between turns");assert.equal(new Set(Object.values(live).map(p=>p.pid+":"+p.startTicks)).size,3,"provider child identity reused");
 exactKeys(persisted,["session","sha256","bytes"]);assert.ok(digestOk(persisted.sha256)&&Number.isSafeInteger(persisted.bytes)&&persisted.bytes>0&&persisted.bytes<2_000_000);
 const c=persisted.session;assert.match(c.id,/^[0-9a-f-]{36}$/i);assert.deepEqual(c.mr,{host:HOST,repoFullName:"team/project",number:4});assert.equal(c.repoPath,cwd);assert.equal(c.agent,"codex");assert.equal(c.model,MODEL);assert.equal(c.readOnly,true);assert.equal(c.permissionMode,"read-only");assert.equal(c.codexApproval,"auto-review");assert.equal(c.nativeSessionId,THREAD);assert.equal(c.running,false);assert.equal(c.state,"active");assert.equal(c.turns.length,3);
 assert.deepEqual(c.turns.map(t=>t.prompt),[messages.first,messages.cancel,messages.resume]);assert.deepEqual(c.turns.map(t=>t.status),["done","error","done"]);assert.equal(c.turns[0].narration,results.first);assert.equal(c.turns[1].error,"Cancelled.");assert.equal(c.turns[2].narration,results.resume);
 const f=c.turns[0].followUps;assert.equal(f.length,1);assert.equal(f[0].prompt,messages.followup);assert.ok(c.turns.slice(1).every(t=>(t.followUps??[]).length===0));
 // Never export raw persisted chat, raw CLI argv, prompt text, or arbitrary data.
 return {schemaVersion:1,scope:"native-mr-chat-synthetic-only-non-admission",fixtureBinary,fixtureBinarySha256,live,records:validated,releaseGate:{name:"native-chat-resume.release",bytes:8,sha256:hash("release\n")},
  persisted:{sha256:persisted.sha256,bytes:persisted.bytes,chatId:c.id,mr:c.mr,repoPath:c.repoPath,agent:c.agent,model:c.model,readOnly:c.readOnly,permissionMode:c.permissionMode,codexApproval:c.codexApproval,nativeSessionId:c.nativeSessionId,running:c.running,state:c.state,turns:c.turns.map(t=>({promptSha256:hash(t.prompt),narrationSha256:hash(t.narration??""),status:t.status,followups:(t.followUps??[]).map(x=>hash(x.prompt)),cancelled:t.error==="Cancelled."}))}};
}
export function validReadOnlyTrigger(value,comparison){
 if(value?.label!=="Read-only"||value.approvalTitle!=="Approve for me · Read-only"||typeof value.description!=="string"||!value.description.startsWith("Read-only:"))return null;
 const candidates=[comparison.repo,comparison.linked].filter(p=>value.description.endsWith("Working checkout: "+p));
 return candidates.length===1?candidates[0]:null;
}

// A categorical digest over the exact native session, not its raw prompt or
// provider metadata. Any replacement thread/turn/checkout must fail closed.
export function handoffSessionWitness(saved,cwd){
 assert.ok(saved&&typeof saved.id==="string"&&/^[0-9a-f-]{36}$/i.test(saved.id));
 assert.deepEqual(saved.mr,{host:HOST,repoFullName:"team/project",number:4});
 assert.equal(saved.repoPath,cwd);assert.equal(saved.nativeSessionId,THREAD);
 assert.equal(saved.agent,"codex");assert.equal(saved.model,MODEL);
 assert.equal(saved.readOnly,true);assert.equal(saved.permissionMode,"read-only");
 assert.equal(saved.codexApproval,"auto-review");assert.equal(saved.running,false);
 assert.equal(saved.state,"active");assert.equal(saved.turns.length,1);
 const turn=saved.turns[0];assert.equal(turn.prompt,messages.first);
 assert.equal(turn.narration,results.first);assert.equal(turn.status,"done");
 assert.equal(turn.followUps.length,1);assert.equal(turn.followUps[0].prompt,messages.followup);
 return {chatIdSha256:hash(saved.id),threadSha256:hash(saved.nativeSessionId),
  checkoutSha256:hash(cwd),turnSha256:hash(JSON.stringify(turn)),turns:1,readOnly:true};
}

export async function runNativeMrChatJourney({dom,click,typeText,actualKey,until,screenshot,root,comparison,journal,chatFixture,handoffOnly=false}){
 isolated(root);checkedComparison(root,comparison);assert.equal(chatFixture.root,root);assert.equal(hash(readFileSync(chatFixture.binary)),chatFixture.binarySha256);
 assert.equal(typeof actualKey,"function");assert.equal(typeof typeText,"function");const before=comparison.snapshot(), checks=[];
 const writes=()=>journal().filter(r=>r.method!=="GET"&&r.path!=="/api/graphql");assert.deepEqual(writes(),[]);
 const exactTab=()=>dom('const t=[...document.querySelectorAll("[data-work-tab]")].filter(x=>x.dataset.workTab===arguments[0]);return t.length===1&&t[0].getAttribute("aria-selected")==="true";',[TAB]);
 const pane='[aria-label="MR chat pane"]:not([data-chat-collapsed])';
 const query=selector=>dom('const n=[...document.querySelectorAll(arguments[0])];const visible=n.filter(x=>x.getClientRects().length&&!x.closest("[hidden],[inert],[aria-hidden=true]"));return n.length===1&&visible.length===1?{text:n[0].innerText,value:n[0].value??null,title:n[0].getAttribute("aria-description"),checked:n[0].getAttribute("aria-checked"),enabled:!n[0].disabled&&n[0].getAttribute("aria-disabled")!=="true"}:null;',[selector]);
 const safeClick=async s=>{await until(async()=>(await query(s))?.enabled===true,"exact visible enabled "+s);await click("css selector",s);};
 const btn=label=>pane+' button[aria-label='+JSON.stringify(label)+']';
 const textContains=t=>dom('const n=document.querySelector(arguments[0]);return n?.innerText.includes(arguments[1]);',[pane,t]);
 const record=async(i,details)=>{assert.ok(await exactTab());assert.deepEqual(before,comparison.snapshot());assert.deepEqual(writes(),[]);await screenshot("forge-chat-"+(i+1)+".png");checks.push({caseId:i===0?"GE-AI-005":"GE-AI-006",name:MR_CHAT_MARKERS[i],result:"passed",...details});};
 assert.ok(await exactTab());assert.equal(readChats(root),null,"fresh no chat expected");
 // Caller already opened exact immutable changed fixture file in the real MR.
 await until(()=>dom('const n=document.querySelector(arguments[0]);return !!n&&n.innerText.includes("before")&&n.innerText.includes("after")&&!n.innerText.includes("local-staged")&&!n.innerText.includes("local-unstaged");',['[data-diff-file-path="fixture.txt"]']),"exact MR file visible");
 if(!await query(pane+' textarea[aria-label="Message about this MR"]'))await safeClick('button[aria-label="Expand MR chat"]');
 const composer=pane+' textarea[aria-label="Message about this MR"]';
 await until(()=>query(composer),"real MR chat composer");
 const picker=btn("Agent");
 if(await query(picker)){
  const current=await query(picker);
  if(current.text!=="Codex"){await safeClick(picker);await until(()=>dom('const n=[...document.querySelectorAll("[role=option]")].filter(n=>n.innerText.trim()==="Codex");return n.length===1&&n[0].getClientRects().length>0;'),"exact Codex option");await click("xpath",'//*[@role="option" and normalize-space(.)="Codex"]');}
 }
 const approval=btn("Codex action approvals");await until(()=>query(approval),"actual Codex approval control");
 await safeClick(approval);
 const auto='[role="menuitemradio"][aria-label="Approve for me"]';
 const autoState=await until(()=>query(auto),"actual Approve for me option");
 if(autoState.checked!=="true"){await safeClick(auto);if(!await query('[role="menuitemcheckbox"][aria-label="Read-only"]'))await safeClick(approval);}
 const ro='[role="menuitemcheckbox"][aria-label="Read-only"]';
 if((await until(()=>query(ro),"actual Read-only option")).checked!=="true")await safeClick(ro);
 // The actual hosted screenshot showed the Read-only pill, but the
 // trigger's whole innerText check did not settle. Verify the real checked
 // menu states before dismissal, then the exact rendered label span, native
 // aria-description and selected approval title instead of whitespace.
 if(!await query(ro))await safeClick(approval);
 await until(async()=>{const a=await query(auto),r=await query(ro);return a?.checked==="true"&&r?.checked==="true";},"exact selected approval and read-only menu states");
 actualKey("key","--clearmodifiers","Escape");
 const selected=await until(async()=>{const v=await dom('const n=[...document.querySelectorAll(arguments[0])].filter(x=>x.getClientRects().length&&!x.closest("[hidden],[inert],[aria-hidden=true]"));if(n.length!==1)return null;const labels=[...n[0].querySelectorAll("span.truncate")];return labels.length===1?{label:labels[0].textContent.trim(),description:n[0].getAttribute("aria-description"),approvalTitle:n[0].getAttribute("title")}:null;',[approval]);return validReadOnlyTrigger(v,comparison)?v:null;},"exact visible Read-only and approval selection");
 const cwd=validReadOnlyTrigger(selected,comparison);assert.ok(cwd,"exact visible checkout not identified");
 const model=pane+' input[aria-label="Agent model"]';await safeClick(model);await typeText(MODEL);actualKey("key","--clearmodifiers","Escape");
 await until(async()=>(await query(model))?.value===MODEL,"exact fixture model selected");
 const send=async message=>{await safeClick(composer);await typeText(message);await until(async()=>(await query(composer))?.value===message,"exact synthetic message editable");await safeClick(btn("Send message"));};
 const started=async(step,p)=>{const start=await until(()=>note(chatFixture,step,"native-start"),"native Codex start "+step);const prompt=await until(()=>note(chatFixture,step,"prompt"),"provider prompt attestation "+step);verifyChatStart(p,start,prompt);const live=assertLive(chatFixture,start);return {start,prompt,live};};
 const finished=async(step,start,result)=>{const done=await until(()=>note(chatFixture,step,"done"),"native Codex terminal "+step);assert.equal(done.thread,THREAD);assert.equal(done.sha256,hash(result));await until(()=>dead(start.pid),"native fixture child reaped");await until(()=>textContains(result),"completed actual UI transcript");return done;};
 const first=chatPlan(root,comparison,cwd,"first");writePlan(chatFixture,first);await send(messages.first);const firstEvidence=await started("first",first);
 await until(()=>textContains("Fixture streaming"),"live streaming UI response");await record(0,{thread:THREAD,head:comparison.head,...firstEvidence});
 // Exact same native live thread/turn, actual visible enabled send action.
 await send(messages.followup);
 const steer=await until(()=>note(chatFixture,"first","steer"),"same-turn steering acknowledgement");assert.equal(steer.thread,THREAD);assert.equal(steer.turn,first.turn);assert.equal(steer.followup,messages.followup);const steeringPrompt=await until(()=>note(chatFixture,"first","steer-prompt"),"exact native followup context");assert.deepEqual(steeringPrompt.matched,[messages.followup]);assert.deepEqual(steeringPrompt.excluded,first.forbidden);assert.equal(steeringPrompt.base,first.base);assert.equal(steeringPrompt.head,first.head);assert.equal(steeringPrompt.workingCheckout,cwd);assert.equal(steeringPrompt.exactMrLink,false);
 const firstDone=await finished("first",firstEvidence.start,results.first);
 await safeClick(btn("Copy response"));
 const clipboard=await until(()=>{const r=spawnSync("/usr/bin/xclip",["-selection","clipboard","-o"],{encoding:"utf8",timeout:2000});return r.status===0&&r.stdout===results.first?r.stdout:null;},"actual clipboard response");
 const saved=await until(()=>{const v=readChats(root);return v?.nativeSessionId===THREAD&&v.turns?.[0]?.followUps?.[0]?.prompt===messages.followup&&v.turns[0].status==="done"?v:null;},"same durable session and followup");
 const chatId=saved.id;await record(1,{chatId,steer,steeringPrompt,clipboardSha256:hash(clipboard)});
 if(handoffOnly){
  assert.equal(saved.turns.length,1);assert.equal(saved.nativeSessionId,THREAD);
  assert.equal(saved.running,false);assert.equal(saved.readOnly,true);assert.equal(saved.repoPath,cwd);
  assert.equal(saved.turns[0].narration,results.first);
  const witness=handoffSessionWitness(saved,cwd);
  const names=steps.first.map(kind=>first.tag+"."+kind+".json").sort();
  const exactFirstRecords=()=>{
   assert.deepEqual(readdirSync(chatFixture.journal).sort(),names);
   return Object.fromEntries(names.map(name=>{
    const file=canonical(path.join(chatFixture.journal,name)),st=lstatSync(file);assert.ok(st.isFile()&&st.uid===process.getuid()&&st.size>0&&st.size<32768);
    const raw=readFileSync(file),metadata=JSON.parse(raw.toString("utf8"));const kind=name.slice(first.tag.length+1,-5);exactKeys(metadata,receiptKeys[kind]);
    return [name,{rawSha256:hash(raw),bytes:raw.length,metadata}];
   }));
  };
  const records=exactFirstRecords(),initialSnapshot=readChatSnapshot(root);
  assert.equal(initialSnapshot?.session?.id,saved.id);
  const sessionProof={fixtureBinarySha256:chatFixture.binarySha256,live:firstEvidence.live,start:firstEvidence.start,prompt:firstEvidence.prompt,steer,steeringPrompt,done:firstDone,records,persistedSha256:initialSnapshot.sha256};
  // Read-only observer reused in each native window; never create or resume
  // another session to make restoration appear successful.
  const observe=async()=>{
   assert.deepEqual(exactFirstRecords(),records,"native session relaunched or changed");
   assert.equal(hash(readFileSync(chatFixture.binary)),chatFixture.binarySha256);
   const current=readChats(root);
   if(!current||JSON.stringify(handoffSessionWitness(current,cwd))!==JSON.stringify(witness))return null;
   const visible=await query(pane);
   if(!visible||!visible.text.includes(results.first)||!visible.text.includes(messages.first))return null;
   if(!await query(composer)||!await query(approval))return null;
   return witness;
  };
  await until(observe,"exact completed live UI session before handoff");
  return {witness,observe,sessionProof};
 }
 const cancel=chatPlan(root,comparison,cwd,"cancel");writePlan(chatFixture,cancel);await send(messages.cancel);const cancelEvidence=await started("cancel",cancel);
 const ready=await until(()=>note(chatFixture,"cancel","ready"),"cancellable native child actually alive");assert.equal(ready.pid,cancelEvidence.start.pid);assert.ok(!dead(ready.pid));
 await safeClick(btn("Stop response"));await until(()=>dead(ready.pid),"native cancel reaped exact process");
 assert.equal(note(chatFixture,"cancel","done"),null);
 await until(()=>textContains("Cancelled."),"actual cancellation UI");
 await until(()=>{const v=readChats(root);return v?.id===chatId&&v.nativeSessionId===THREAD&&v.turns?.[1]?.status==="error"&&v.running===false;}, "cancel persisted on original session");
 await record(2,{chatId,cancelledPid:ready.pid,noTerminal:true,originalNativeThread:THREAD,...cancelEvidence});
 const resume=chatPlan(root,comparison,cwd,"resume");writePlan(chatFixture,resume);await send(messages.resume);const resumeEvidence=await started("resume",resume);
 const resumedReady=await until(()=>note(chatFixture,"resume","ready"),"held native resumed child");assert.equal(resumedReady.pid,resumeEvidence.start.pid);assertLive(chatFixture,resumeEvidence.start);writeFileSync(path.join(chatFixture.journal,resume.tag+".release"),"release\n",{flag:"wx",mode:0o600});await finished("resume",resumeEvidence.start,results.resume);
 const final=await until(()=>{const v=readChats(root);return v?.id===chatId&&v.nativeSessionId===THREAD&&v.turns?.length===3&&v.turns[2].status==="done"&&!v.running?v:null;},"original durable session resumed after cancel");
 assert.deepEqual(final.turns.map(t=>t.prompt),[messages.first,messages.cancel,messages.resume]);
 assert.equal(hash(readFileSync(chatFixture.binary)),chatFixture.binarySha256);const persisted=readChatSnapshot(root);assert.equal(persisted?.session?.id,chatId);const nativeEvidence=validateEvidenceExport({root,fixtureBinary:chatFixture.binary,fixtureBinarySha256:chatFixture.binarySha256,comparison,cwd,records:journalSnapshot(chatFixture),live:{first:firstEvidence.live,cancel:cancelEvidence.live,resume:resumeEvidence.live},persisted});
 await record(3,{chatId,thread:THREAD,turns:3,checkout:cwd,...resumeEvidence,nativeEvidence});
 // Return to Changes unchanged so native Forge caller can continue its normal journey.
 assert.deepEqual(checks.map(r=>r.name),MR_CHAT_MARKERS);
 return checks;
}
