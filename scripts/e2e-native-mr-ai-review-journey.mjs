// Actual native Review Quick Run against the genuine isolated synthetic Forge.
// All clicks are WebDriver user input and all DOM observations read only.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {chmodSync,copyFileSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,renameSync,writeFileSync} from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {NATIVE_REVIEW_SKILL as SKILL,NATIVE_REVIEW_PROMPT_NAME as PROMPT_NAME,NATIVE_REVIEW_PROMPT as PROMPT,NATIVE_REVIEW_SKILL_RESULT as SKILL_RESULT,NATIVE_REVIEW_PROMPT_RESULT as PROMPT_RESULT,NATIVE_AI_REVIEW_POST_BODY as BODY} from "./e2e-native-mr-ai-review-contract.mjs";
const HOST="gitlab.e2e.test", TAB=JSON.stringify([HOST,"team/project",4]), MODEL="fixture-model", FILE="fixture.txt";
const sha=v=>createHash("sha256").update(v).digest("hex");
const OID=/^[0-9a-f]{40}$/;
const canonical=p=>{assert.equal(realpathSync(p),p);assert.equal(path.resolve(p),p);return p;};
export const NATIVE_AI_REVIEW_MARKERS=[
 "actual MR Quick Run global skill exact immutable review checkout and private result",
 "actual MR Quick Run cancels exact isolated child, retains prior completed result",
 "actual MR Quick Run editable custom prompt private exact comparison result and history",
 "actual MR AI review confirmation cancel writes nothing; explicit branded note posts once"
];
function isolated(root,c){
 assert.equal(process.platform,"linux");assert.equal(process.env.GITHUB_ACTIONS,"true");assert.equal(process.env.RUNNER_OS,"Linux");assert.equal(process.env.GE_NATIVE_SCENARIO,"forge-gui-mr-ai-review");
 assert.equal(root,process.env.GE_NATIVE_DIR);assert.equal(path.dirname(root),canonical(process.env.RUNNER_TEMP));assert.equal(process.env.HOME,path.join(root,"home"));canonical(root);
 assert.match(path.basename(root),/^ge-native-e2e\.[A-Za-z0-9]+$/);const st=lstatSync(root);assert.ok(st.isDirectory()&&st.uid===process.getuid()&&!(st.mode&0o077));
 assert.deepEqual(readdirSync("/sys/class/net").sort(),["lo"]);assert.ok(readFileSync("/proc/net/route","utf8").split("\n").slice(1).filter(Boolean).every(l=>l.trim().split(/\s+/)[0]==="lo"&&l.trim().split(/\s+/)[1]!=="00000000"));
 assert.equal(c.file,FILE);assert.equal(c.sourceBranch,"fixture/change-4");assert.match(c.head,OID);assert.match(c.base,OID);assert.notEqual(c.head,c.base);for(const p of [c.repo,c.linked]){canonical(p);assert.ok(p.startsWith(root+path.sep));}
}
export function prepareNativeMrAiReviewFixture(root,c){
 isolated(root,c);const dir=path.join(root,"agent-review-fixture"),binDir=path.join(dir,"bin"),journal=path.join(dir,"journal"),binary=path.join(binDir,"codex");
 for(const p of [dir,binDir,journal])mkdirSync(p,{mode:0o700});
 copyFileSync(fileURLToPath(new URL("./e2e-native-mr-ai-review-fixture.py",import.meta.url)),binary);chmodSync(binary,0o700);
 const skill=path.join(root,"home",".codex","skills","fixture-review");mkdirSync(skill,{recursive:true,mode:0o700});
 writeFileSync(path.join(skill,"SKILL.md"),"---\nname: "+SKILL+"\ndescription: Fixture readonly code review\n---\nReview synthetic fixture diff only. Never modify files.\n",{flag:"wx",mode:0o600});
 return {root,dir,binDir,journal,binary,binarySha256:sha(readFileSync(binary))};
}
export function reviewPlan(c,step){
 assert.ok(["skill","cancel","prompt"].includes(step));assert.match(c.head,OID);assert.match(c.base,OID);assert.notEqual(c.head,c.base);
 return {tag:"native-review-"+step,mode:step==="cancel"?"review-cancel":"review-ok",model:MODEL,head:c.head,base:c.base,focus:step==="prompt"?PROMPT:SKILL,result:step==="prompt"?PROMPT_RESULT:SKILL_RESULT};
}
function installPlan(f,p){assert.equal(sha(readFileSync(f.binary)),f.binarySha256);assert.ok(!existsSync(path.join(f.journal,p.tag+".native-start.json")));const tmp=path.join(f.dir,p.tag+".tmp");writeFileSync(tmp,JSON.stringify(p),{flag:"wx",mode:0o600});renameSync(tmp,path.join(f.dir,"plan.json"));}
function receipt(f,p,kind){const file=path.join(f.journal,p.tag+"."+kind+".json");if(!existsSync(file))return null;canonical(file);const raw=readFileSync(file),s=lstatSync(file);assert.ok(s.isFile()&&s.uid===process.getuid()&&raw.length<32768);return {sha256:sha(raw),bytes:raw.length,metadata:JSON.parse(raw.toString("utf8"))};}
function keys(v,expected){assert.deepEqual(Object.keys(v).sort(),[...expected].sort(),"unexpected receipt fields");}
export function validateReviewStart(p,start,prompt,ready){
 keys(start,["kind","cwd","pid","model","sandbox","argvSha256"]);assert.equal(start.kind,"review");assert.equal(start.model,MODEL);assert.equal(start.sandbox,"read-only");assert.ok(Number.isSafeInteger(start.pid)&&start.pid>1&&path.isAbsolute(start.cwd));assert.match(start.argvSha256,/^[0-9a-f]{64}$/);
 keys(prompt,["sha256","exactFocus","mrTitle","file","diffVerified","excludedDirtyBytes"]);assert.match(prompt.sha256,/^[0-9a-f]{64}$/);assert.equal(prompt.exactFocus,p.focus);assert.equal(prompt.mrTitle,"Synthetic change 4");assert.equal(prompt.file,FILE);assert.equal(prompt.diffVerified,true);assert.equal(prompt.excludedDirtyBytes,true);keys(ready,["pid"]);assert.equal(ready.pid,start.pid);
}
function procStart(pid){const raw=readFileSync("/proc/"+pid+"/stat","utf8");assert.ok(raw.startsWith(pid+" ("));const n=raw.slice(raw.lastIndexOf(")")+2).split(/\s+/)[19];assert.match(n,/^\d+$/);return n;}
function proveLive(f,c,start){
 const proc="/proc/"+start.pid,started=procStart(start.pid),exe=realpathSync(proc+"/exe"),cwd=realpathSync(proc+"/cwd");assert.equal(exe,realpathSync("/usr/bin/python3"));assert.equal(cwd,start.cwd);assert.ok(cwd.startsWith(f.root+path.sep)&&![c.repo,c.linked].includes(cwd),"review must use isolated exact checkout");
 const cmdline=readFileSync(proc+"/cmdline"),args=cmdline.toString().split("\0").filter(Boolean);assert.equal(args.filter(a=>a===f.binary).length,1);
 let pid=start.pid,appPid;for(let i=0;i<8&&pid>1;i++){const m=/^PPid:\s+(\d+)$/m.exec(readFileSync("/proc/"+pid+"/status","utf8"));assert.ok(m);pid=Number(m[1]);if(pid>1&&realpathSync("/proc/"+pid+"/exe")===path.join(f.root,"gitdesktop")){appPid=pid;break;}}
 assert.ok(appPid);const appStartTicks=procStart(appPid);
 const git=(...a)=>{const r=spawnSync("/usr/bin/git",["--no-optional-locks","-C",cwd,...a],{encoding:"utf8",timeout:10000,env:{HOME:path.join(f.root,"home"),PATH:"/usr/bin:/bin",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",GIT_ALLOW_PROTOCOL:"file"}});assert.equal(r.status,0,"read-only Git observation failed");return r.stdout.trim();};
 assert.equal(git("rev-parse","HEAD"),c.head);const common=realpathSync(path.resolve(cwd,git("rev-parse","--git-common-dir")));assert.equal(common,realpathSync(path.join(c.repo,".git")));assert.equal(git("show","HEAD:"+FILE),"after");assert.equal(git("status","--porcelain"),"");
 assert.equal(procStart(start.pid),started);assert.equal(procStart(appPid),appStartTicks);
 return {pid:start.pid,startTicks:started,appPid,appStartTicks,appExecutable:path.join(f.root,"gitdesktop"),executable:exe,fixtureScript:f.binary,cmdlineSha256:sha(cmdline),cwd,commonGitDir:common,head:c.head,clean:true,fileSha256:sha("after\n")};
}
function allRecords(o){if(!o||typeof o!=="object")return [];return [...((o.kind==="remote"||o.kind==="local")&&typeof o.text==="string"&&typeof o.ref==="string"?[o]:[]),...Object.values(o).flatMap(allRecords)];}
function reviewRecords(root){
 const file=path.join(root,"data","io.github.flowforever.giteverything.e2e","pr-reviews.json");if(!existsSync(file))return {rows:[],sha256:null};
 canonical(file);const raw=readFileSync(file);assert.ok(raw.length<2_000_000);const rows=allRecords(JSON.parse(raw.toString("utf8")));assert.ok(rows.every(r=>r.kind==="remote"&&r.ref==="4"&&r.mode==="general"));assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
 return {rows,sha256:sha(raw)};
}
export function validateReviewRecord(c,p,r,posted=false){
 assert.equal(r.kind,"remote");assert.equal(r.ref,"4");assert.equal(r.mode,"general");assert.equal(r.model,MODEL);assert.equal(r.headSha,c.head);assert.equal(r.text,p.result);assert.notEqual(r.phase,"error");
 const w=r.workbench;assert.equal(w.provider,"codex-cli");assert.equal(w.format,"finding-headings-v1");assert.deepEqual(w.eligiblePaths,[FILE]);
 const key=JSON.parse(w.comparisonKey);assert.equal(key.headSha,c.head);assert.deepEqual(key.refs,{baseSha:c.base,startSha:c.base,headSha:c.head});
 assert.deepEqual(w.focus,p.focus===SKILL?{kind:"skill",name:SKILL,scope:"global"}:{kind:"prompt",name:PROMPT_NAME});
 assert.equal(Boolean(r.postedAt),posted);assert.match(r.id,/^[0-9a-f-]{36}$/i);
 return {id:r.id,head:r.headSha,comparisonKey:w.comparisonKey,focus:w.focus,model:r.model,private:!posted,postedAt:r.postedAt??null,textSha256:sha(r.text)};
}
export function verifyAiReviewPost(rows){const writes=rows.filter(r=>r.method!=="GET"&&r.path!=="/api/graphql");assert.equal(writes.length,1);const r=writes[0];assert.equal(r.host,HOST);assert.equal(r.method,"POST");assert.equal(r.path,"/api/v4/projects/team%2Fproject/merge_requests/4/notes");assert.equal(r.mutation,"ai-review-note-post");assert.equal(r.status,201);assert.equal(r.target,9001);assert.equal(r.bodySha256,sha(BODY));return {host:r.host,path:r.path,method:r.method,mutation:r.mutation,status:r.status,noteId:r.target,bodySha256:r.bodySha256};}
// The actual provider picker is a scrollable Base UI listbox. A rendered
// option outside the visible popup is not a native mouse hit target.
// Observe only the list owned by this exact trigger; use genuine keyboard
// focus navigation and require the exact focused target before pressing Return.
export const REVIEW_PROVIDER_TRIGGER='.review-center-advanced button[data-confirm-fallback]';
export const REVIEW_PROVIDER_SELECT_DOM=`const visible=n=>!!n&&n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]");
 const triggers=[...document.querySelectorAll(arguments[0])].filter(visible);
 if(triggers.length!==1)return null;
 const trigger=triggers[0],values=[...trigger.querySelectorAll('[data-slot="select-value"]')];
 if(values.length!==1||trigger.getAttribute("role")!=="combobox"||trigger.getAttribute("aria-haspopup")!=="listbox")return null;
 const expanded=trigger.getAttribute("aria-expanded"),label=values[0].textContent.trim();
 if(expanded==="false")return {expanded:false,label,items:[]};
 if(expanded!=="true")return null;
 const id=trigger.getAttribute("aria-controls");
 if(!id)return null;
 const lists=[...document.querySelectorAll("[id]")].filter(n=>n.id===id&&n.getAttribute("role")==="listbox"&&visible(n));
 if(lists.length!==1)return null;
 const list=lists[0],active=document.activeElement;
 const items=[...list.querySelectorAll('[role="option"][data-slot="select-item"]')].filter(visible).map(n=>{
   const focused=active===n||n.contains(active)||(!!n.id&&(active===trigger||active===list||list.contains(active))&&active?.getAttribute("aria-activedescendant")===n.id);
   return {label:n.innerText.trim(),disabled:n.getAttribute("aria-disabled")==="true"||n.hasAttribute("data-disabled"),selected:n.getAttribute("aria-selected")==="true",highlighted:n.hasAttribute("data-highlighted"),focused};
 });
 return {expanded:true,label,items};`;
export function reviewProviderPlan(snapshot){
 if(snapshot?.expanded!==true||typeof snapshot.label!=="string"||!Array.isArray(snapshot.items)||snapshot.items.length<2||snapshot.items.length>24)return null;
 if(snapshot.items.some(i=>!i||typeof i!=="object"||["disabled","selected","highlighted","focused"].some(k=>typeof i[k]!=="boolean")))return null;
 const labels=snapshot.items.map(i=>i.label);
 if(labels.some(label=>typeof label!=="string"||!label)||new Set(labels).size!==labels.length)return null;
 const enabled=snapshot.items.filter(i=>i.disabled===false);
 if(enabled.filter(i=>i.label==="Codex (CLI)").length!==1)return null;
 const selected=snapshot.items.filter(i=>i.selected===true);
 if(selected.length!==1||selected[0].label!==snapshot.label||selected[0].disabled)return null;
 return enabled.map(i=>i.label);
}
export function exactReviewProviderFocus(snapshot,expected,plan){
 if(!Array.isArray(plan)||JSON.stringify(reviewProviderPlan(snapshot))!==JSON.stringify(plan))return false;
 const highlighted=snapshot.items.filter(i=>i.highlighted===true);
 const focused=snapshot.items.filter(i=>i.focused===true);
 return highlighted.length===1&&focused.length===1&&highlighted[0]===focused[0]&&focused[0].label===expected&&focused[0].disabled===false;
}
export async function selectCodexReviewProvider({dom,actualKey,until}){
 const observe=()=>dom(REVIEW_PROVIDER_SELECT_DOM,[REVIEW_PROVIDER_TRIGGER]);
 const snapshot=await until(async()=>{const state=await observe();return reviewProviderPlan(state)?state:null;},"exact linked Review provider listbox");
 const plan=reviewProviderPlan(snapshot),index=plan.indexOf("Codex (CLI)");
 assert.ok(index>=0);
 actualKey("key","--clearmodifiers","Home");
 await until(async()=>exactReviewProviderFocus(await observe(),plan[0],plan),"native focus first provider");
 for(let i=1;i<=index;i++){
   actualKey("key","--clearmodifiers","Down");
   await until(async()=>exactReviewProviderFocus(await observe(),plan[i],plan),"native focus exact provider "+plan[i]);
 }
 assert.ok(exactReviewProviderFocus(await observe(),"Codex (CLI)",plan),"exact Codex native focus required before selection");
 actualKey("key","--clearmodifiers","Return");
 await until(async()=>{const state=await observe();return state?.expanded===false&&state.label==="Codex (CLI)";},"exact selected Codex provider");
 return {selected:"Codex (CLI)",navigation:"native-keyboard",steps:index};
}

// The completed prompt editor remains open by design. At the tested 1280x800
// viewport it pushes the Advanced Post button below the actual visible area.
// Use the product's Dismiss action (not Done, which only toggles text editing).
// Retain the exact completed review and prove no write before/after dismissal.
export const REVIEW_PROMPT_EDITOR_DOM=`const roots=[...document.querySelectorAll('.review-center-quick')].filter(n=>n.getClientRects().length>0&&!n.closest('[hidden],[inert],[aria-hidden=true]'));
 if(roots.length!==1)return null;
 const editors=[...roots[0].querySelectorAll('.review-center-editor')];
 if(editors.length===0)return {closed:true};
 if(editors.length!==1)return null;
 const editor=editors[0],fields=[...editor.querySelectorAll('textarea[aria-label="Review focus"]')],names=[...editor.querySelectorAll('input')];
 const dismiss=[...editor.querySelectorAll('button')].filter(n=>n.innerText.trim()==='Dismiss'&&n.getClientRects().length>0&&!n.closest('[hidden],[inert],[aria-hidden=true]')&&!n.disabled&&n.getAttribute('aria-disabled')!=='true');
 if(!editor.getClientRects().length||editor.closest('[hidden],[inert],[aria-hidden=true]')||fields.length!==1||names.length!==1||dismiss.length!==1)return null;
 return {closed:false,exactPrompt:fields[0].value===arguments[0],exactName:names[0].value===arguments[1]};`;
export async function dismissCompletedReviewPrompt({dom,textBtn,until,verifyPrivate}){
 const observe=()=>dom(REVIEW_PROMPT_EDITOR_DOM,[PROMPT,PROMPT_NAME]);
 await until(async()=>{const v=await observe();return v?.closed===false&&v.exactPrompt===true&&v.exactName===true;},'actual completed exact editable prompt before Dismiss');
 await verifyPrivate();
 await textBtn('.review-center-quick','Dismiss');
 await until(async()=>{const v=await observe();return v?.closed===true;},'actual prompt editor removed after Dismiss');
 await verifyPrivate();
}

export async function runNativeMrAiReviewJourney({dom,click,typeText,actualKey,until,screenshot,root,comparison,journal,reviewFixture}){
 isolated(root,comparison);assert.equal(reviewFixture.root,root);const before=comparison.snapshot(),checks=[],receipts={};
 const writes=()=>journal().filter(r=>r.method!=="GET"&&r.path!=="/api/graphql");
 const active=()=>dom('const n=[...document.querySelectorAll("[data-work-tab]")].filter(x=>x.dataset.workTab===arguments[0]);return n.length===1&&n[0].getAttribute("aria-selected")==="true";',[TAB]);
 assert.ok(await active());assert.deepEqual(writes(),[]);assert.equal(reviewRecords(root).rows.length,0);
 const visible=selector=>dom('const n=[...document.querySelectorAll(arguments[0])];return n.length===1&&n[0].getClientRects().length>0&&!n[0].closest("[hidden],[inert],[aria-hidden=true]")?{text:n[0].innerText,value:n[0].value??null,enabled:!n[0].disabled&&n[0].getAttribute("aria-disabled")!=="true"}:null;',[selector]);
 const safeClick=async s=>{await until(async()=>(await visible(s))?.enabled===true,"exact enabled "+s);await click("css selector",s);};
 const textBtn=async(scope,label)=>{await until(()=>dom('const root=document.querySelector(arguments[0]);const n=root?[...root.querySelectorAll("button")].filter(b=>b.innerText.trim()===arguments[1]&&b.getClientRects().length&&!b.closest("[hidden],[inert],[aria-hidden=true]")&&!b.disabled&&b.getAttribute("aria-disabled")!=="true"):[];return n.length===1;',[scope,label]),"exact scoped "+label);const x=scope===".review-center-quick"?'//section[contains(concat(" ",normalize-space(@class)," ")," review-center-quick ")]':scope===".review-center-advanced"?'//div[contains(concat(" ",normalize-space(@class)," ")," review-center-advanced ")]':scope==='[role="dialog"]'?'//*[@role="dialog"]':'//section[contains(concat(" ",normalize-space(@class)," ")," review-center-history ")]';await click("xpath",x+'//button[normalize-space(.)='+JSON.stringify(label)+' and not(ancestor::*[@hidden or @inert])]');};
 const text=t=>dom('return document.body.innerText.includes(arguments[0]);',[t]);
 const record=async(i,detail)=>{assert.ok(await active());assert.deepEqual(before,comparison.snapshot());if(i!==3)assert.deepEqual(writes(),[]);await screenshot("forge-ai-review-"+(i+1)+".png");checks.push({caseId:["GE-AI-001","GE-AI-002","GE-AI-001","GE-AI-004"][i],name:NATIVE_AI_REVIEW_MARKERS[i],result:"passed",...detail});};
 await until(()=>visible(".review-center-quick"),"actual AI Quick Run");
 await textBtn(".review-center-quick","Advanced");
 await safeClick(REVIEW_PROVIDER_TRIGGER);
 const providerSelection=await selectCodexReviewProvider({dom,actualKey,until});
 const model=".review-center-advanced input[role=combobox]";await safeClick(model);await typeText(MODEL);actualKey("key","--clearmodifiers","Escape");await until(async()=>(await visible(model))?.value===MODEL,"exact model");
 const clickSkill=async()=>{await until(()=>dom('const rows=[...document.querySelectorAll(".review-center-quick .review-center-row")].filter(r=>r.innerText.includes(arguments[0])&&r.innerText.includes("Global"));return rows.length===1&&[...rows[0].querySelectorAll("button")].filter(b=>b.innerText.trim()==="Run"&&!b.disabled&&b.getAttribute("aria-disabled")!=="true").length===1;',[SKILL]),"exact real global skill");await click("xpath",'//section[contains(@class,"review-center-quick")]//div[contains(@class,"review-center-row") and contains(normalize-space(.),'+JSON.stringify(SKILL)+') and contains(normalize-space(.),"Global")]//button[normalize-space(.)="Run"]');};
 const prove=async(p)=>{const start=await until(()=>receipt(reviewFixture,p,"native-start"),"native review child started");const prompt=await until(()=>receipt(reviewFixture,p,"prompt"),"real focus prompt receipt");const ready=await until(()=>receipt(reviewFixture,p,"ready"),"held native review process");validateReviewStart(p,start.metadata,prompt.metadata,ready.metadata);const live=proveLive(reviewFixture,comparison,start.metadata);receipts[p.tag]={start,prompt,ready,live};return live;};
 const finish=async(p,live)=>{writeFileSync(path.join(reviewFixture.journal,p.tag+".release"),"release\n",{flag:"wx",mode:0o600});const done=await until(()=>receipt(reviewFixture,p,"done"),"native terminal receipt");keys(done.metadata,["sha256"]);assert.equal(done.metadata.sha256,sha(p.result));receipts[p.tag].done=done;await until(()=>!existsSync("/proc/"+live.pid),"native reviewer child reaped");const row=await until(()=>reviewRecords(root).rows.find(r=>r.text===p.result),"actual completed durable review");return row;};
 const skill=reviewPlan(comparison,"skill");installPlan(reviewFixture,skill);await clickSkill();const skillLive=await prove(skill);await until(()=>text("Running new review"),"actual running UI");const skillRow=await finish(skill,skillLive);const first=validateReviewRecord(comparison,skill,skillRow);await until(()=>text("Fixture native skill result"),"actual rendered finding");await record(0,{review:first,receipt:receipts[skill.tag],providerSelection});
 const cancel=reviewPlan(comparison,"cancel");installPlan(reviewFixture,cancel);await clickSkill();const cancelLive=await prove(cancel);await textBtn(".review-center-advanced","Cancel");await until(()=>!existsSync("/proc/"+cancelLive.pid),"actual Cancel reaps exact child");assert.equal(receipt(reviewFixture,cancel,"done"),null);
 await until(()=>dom('return document.body.innerText.includes("Fixture native skill result")&&!document.body.innerText.includes("Running new review");'),"prior completed result remains visible");assert.deepEqual(reviewRecords(root).rows.filter(r=>r.phase!=="error").map(r=>r.id),[first.id]);await record(1,{priorReviewId:first.id,cancelledPid:cancelLive.pid,noTerminal:true,receipt:receipts[cancel.tag]});
 await textBtn(".review-center-quick","New prompt");const promptField=".review-center-quick textarea[aria-label=\"Review focus\"]",name=".review-center-quick .review-center-editor input";
 await safeClick(name);await typeText(PROMPT_NAME);await until(async()=>(await visible(name))?.value===PROMPT_NAME,"exact prompt name");await safeClick(promptField);await typeText(PROMPT);await until(async()=>(await visible(promptField))?.value===PROMPT,"exact editable prompt");
 const p=reviewPlan(comparison,"prompt");installPlan(reviewFixture,p);await textBtn(".review-center-quick","Run prompt");const promptLive=await prove(p);const row=await finish(p,promptLive);const second=validateReviewRecord(comparison,p,row);assert.notEqual(first.id,second.id);
 await until(()=>text("Fixture native prompt result"),"actual prompt result");assert.equal(reviewRecords(root).rows.filter(r=>r.phase!=="error").length,2);await record(2,{review:second,priorReviewId:first.id,receipt:receipts[p.tag]});
 await dismissCompletedReviewPrompt({dom,textBtn,until,verifyPrivate:async()=>{
   assert.ok(await active());assert.ok(await text("Fixture native prompt result"));
   assert.deepEqual(writes(),[]);assert.deepEqual(before,comparison.snapshot());
   const rows=reviewRecords(root).rows.filter(r=>r.phase!=="error");
   assert.equal(rows.length,2);
   assert.deepEqual(validateReviewRecord(comparison,p,rows.find(r=>r.id===second.id)),second);
   assert.deepEqual(validateReviewRecord(comparison,skill,rows.find(r=>r.id===first.id)),first);
 }});
 await screenshot("forge-ai-review-editor-dismissed.png");
 await textBtn(".review-center-advanced","Post as comment");await until(()=>dom('const n=document.querySelector("[role=dialog]");return !!n&&n.innerText.includes("Post review with live references?")&&n.innerText.includes("!272");'),"actual reference confirmation");
 assert.deepEqual(writes(),[]);await textBtn('[role="dialog"]',"Cancel");await until(()=>dom('return !document.querySelector("[role=dialog]")'),"actual confirmation cancelled");assert.deepEqual(writes(),[]);
 await textBtn(".review-center-advanced","Post as comment");await until(()=>dom('const n=document.querySelector("[role=dialog]");return !!n&&n.innerText.includes("Post review with live references?")&&n.innerText.includes("!272");'),"actual confirmation reopened");
 await textBtn('[role="dialog"]',"Post anyway");const post=await until(()=>{try{return verifyAiReviewPost(journal());}catch{return null;}},"exact branded synthetic post acknowledgement");
 const posted=await until(()=>reviewRecords(root).rows.find(r=>r.id===second.id&&r.postedAt),"posted review stamp persisted");validateReviewRecord(comparison,p,posted,true);
 await click("css selector",'nav[data-review-keyboard][aria-label="Review sections"] button[data-review-section="conversation"]');await until(()=>text("Fixture native prompt result"),"actual Forge conversation displays acknowledged AI result");assert.deepEqual(post,verifyAiReviewPost(journal()));assert.equal(sha(readFileSync(reviewFixture.binary)),reviewFixture.binarySha256);
 await record(3,{review:validateReviewRecord(comparison,p,posted,true),post,fixtureBinarySha256:reviewFixture.binarySha256,reviewStoreSha256:reviewRecords(root).sha256,receipts});
 assert.deepEqual(checks.map(x=>x.name),NATIVE_AI_REVIEW_MARKERS);return checks;
}
