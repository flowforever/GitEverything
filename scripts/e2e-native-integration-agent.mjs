// Missing Research and local Automation only. Pre-launch private inputs, real
// app-owned CLI boundary/output, no actual web/provider, no Case admission.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync,chmodSync,existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createNativeClick } from "./e2e-native-click.mjs";
import { exactPath,fixtureSnapshot } from "./e2e-native-git-gap-fixtures.mjs";
import { fixtureProcesses,safeProfile } from "./e2e-native-profile-restart.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";
import {canonicalNativePid} from "./e2e-native-integration-terminal.mjs";
const PROFILE="io.github.flowforever.giteverything.e2e",MODEL="fixture-model",TOPIC="Fixture: compare two local design alternatives";
const REPORT="# Fixture Research Result\n\nSynthetic local report (no real web source).";
const REVIEW="### [LOW] [NEW] integration.txt:1 — Fixture Automation Result\nEvidence: fixture-automation-after.\nImpact: synthetic local review only.";
const THREAD="00000000-0000-4000-8000-000000000079",PR_ID="00000000-0000-4000-8000-000000000080",TITLE="Fixture Native Automation PR";
const hash=b=>createHash("sha256").update(b).digest("hex");
const modeFor=()=>({"int003-research":"research","int003-automation":"automation"})[process.env.GE_NATIVE_SCENARIO];
const write=(p,v)=>writeFileSync(p,JSON.stringify(v)+"\n",{flag:"wx",mode:0o600});
const read=p=>{exactPath(p,false);const t=lstatSync(p);assert.ok(t.uid===process.getuid()&&t.nlink===1&&t.size>0&&t.size<1024*1024);return JSON.parse(readFileSync(p,"utf8"));};
export function exactResearchArgv(repo){return ["exec","-s","read-only","-c",'web_search="live"',"--skip-git-repo-check","--json","-m",MODEL,"-"];}
export function exactAutomationArgv(repo){return ["--cd",repo,"--ask-for-approval","never","--sandbox","read-only","-m",MODEL,"exec","--json","-"];}
export function seedDocuments(repo,binary,mode){
 assert.ok(["research","automation"].includes(mode));
 const settings={theme:"light",uiLanguage:"en",analyticsEnabled:false,recordReplay:false,seenAnalyticsNotice:true,autoFetch:false,autoCheckUpdates:false,hideAi:false,closeToTray:false,openClipboardMergeRequests:false,globalInstructions:"",defaultAgent:"codex",agentDefaults:{codex:{model:MODEL,effort:""}},reviewAi:{provider:"codex-cli",model:MODEL,cliPath:binary,cliRepoAware:false,ollamaBaseUrl:"http://127.0.0.1:1",openaiCompatibleBaseUrl:"http://127.0.0.1:1"}};
 const docs={"settings.json":{settings}};
 if(mode==="automation"){
  docs["automations.json"]={config:{schemaVersion:2,lifecycles:{},repos:{[path.join(repo,".git")]:{lifecycles:{"pr-open":{general:{enabled:true}}}}}}};
  docs["local-prs.json"]={[path.join(repo,".git")]:[{id:PR_ID,title:TITLE,body:"Synthetic exact local PR",base:"main",head:"fixture-automation",status:"open",approved:false,labels:[],comments:[],createdAt:"2026-01-01T00:00:00Z"}]};
 }
 return docs;
}
function ctx(){
 const e=process.env,mode=modeFor();assert.ok(mode);assertSupplementalIsolation();
 const root=realpathSync(e.GE_NATIVE_DIR),repo=realpathSync(e.GE_NATIVE_REPO),bin=realpathSync(e.GE_NATIVE_BIN);
 assert.equal(repo,path.join(root,"home","FixtureCheckout"));assert.equal(bin,path.join(root,"gitdesktop"));
 const base=path.join(root,"integration-agent"),binary=path.join(base,"bin","codex"),profile=path.join(root,"data",PROFILE);
 return {root,repo,bin,base,binary,profile,mode};
}
export function prepareIntegrationInputs(c){
 exactPath(c.root);exactPath(c.repo);assert.equal(c.repo,path.join(c.root,"home","FixtureCheckout"));assert.equal(c.base,path.join(c.root,"integration-agent"));assert.equal(c.binary,path.join(c.base,"bin","codex"));assert.equal(c.profile,path.join(c.root,"data",PROFILE));assert.ok(["research","automation"].includes(c.mode));assert.equal(lstatSync(c.root).mode&0o077,0);
 mkdirSync(c.base,{mode:0o700});mkdirSync(path.dirname(c.binary),{mode:0o700});
 copyFileSync(fileURLToPath(new URL("./e2e-native-integration-agent-fixture.py",import.meta.url)),c.binary);chmodSync(c.binary,0o700);
 writeFileSync(path.join(c.base,"mode"),c.mode,{flag:"wx",mode:0o600});mkdirSync(c.profile,{mode:0o700});
 if(c.mode==="automation"){
  // Establish only the local synthetic comparison before the actual app starts.
  // Add the synthetic comparison base before the test baseline is captured;
  // retain the preexisting dirty fixture file and retire the setup worktree.
  const g=(cwd,...args)=>{const r=spawnSync("/usr/bin/git",["-C",cwd,...args],{env:{PATH:"/usr/bin:/bin",HOME:path.join(c.root,"home"),GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_SYSTEM:"/dev/null",GIT_CONFIG_GLOBAL:"/dev/null",GIT_ALLOW_PROTOCOL:"file",GIT_TERMINAL_PROMPT:"0",LANG:"C.UTF-8"},encoding:"utf8",timeout:15000});assert.equal(r.status,0,"fixture Git setup failed");return r.stdout.trim();};
  writeFileSync(path.join(c.repo,"integration.txt"),"fixture-automation-before\n",{flag:"wx",mode:0o600});
  g(c.repo,"add","integration.txt");g(c.repo,"commit","-m","fixture automation base");
  const wt=path.join(c.base,"setup-worktree");
  g(c.repo,"worktree","add","-b","fixture-automation",wt,"main");
  writeFileSync(path.join(wt,"integration.txt"),"fixture-automation-after\n",{flag:"w",mode:0o600});
  g(wt,"add","integration.txt");g(wt,"commit","-m","fixture automation comparison");g(c.repo,"worktree","remove",wt);
 }
 for(const [name,data] of Object.entries(seedDocuments(c.repo,c.binary,c.mode)))write(path.join(c.profile,name),data);
}
export function prepare(){prepareIntegrationInputs(ctx());}
export function exactStart(r,mode,repo,parent,exe){
 const expected={mode,cwd:repo,argv:mode==="research"?exactResearchArgv(repo):exactAutomationArgv(repo),parentPid:canonicalNativePid(parent.pid),parentStart:parent.start,parentExe:exe,resultSha256:hash(mode==="research"?REPORT:REVIEW)};
 assert.match(r.promptSha256,/^[a-f0-9]{64}$/);assert.deepEqual(r,{...expected,promptSha256:r.promptSha256});return true;
}
// Frozen ResearchView composer owns both the textarea and its submit Button.
export const researchSubmitXPath="//textarea[@aria-label='Describe a topic to research']/parent::div//button[not(@role='tab') and not(@disabled) and not(@aria-disabled='true') and not(ancestor-or-self::*[@hidden or @inert]) and normalize-space(.)='Research']";
export function exactResearchSubmit(doc,xpath){
 const nodes=doc.evaluate(xpath,doc,null,7,null);
 if(nodes.snapshotLength!==1)return false;
 const node=nodes.snapshotItem(0), composer=node?.closest("div.border-input");
 if(!node||!composer||node.disabled||node.getAttribute("role")==="tab"||node.getAttribute("aria-disabled")==="true")return false;
 const fields=composer.querySelectorAll('textarea[aria-label="Describe a topic to research"]');
 const style=doc.defaultView.getComputedStyle(node);
 return fields.length===1&&fields[0].parentElement===composer&&doc.activeElement===fields[0]&&doc.hasFocus()&&node.getClientRects().length>0&&style.visibility==="visible"&&style.pointerEvents!=="none";
}
export function exactResearchResult(row,repo){
 return row.repoPath===repo&&row.agent==="codex"&&row.model===MODEL&&row.depth==="brainstorm"&&row.nativeSessionId===THREAD&&row.origin?.topic===TOPIC&&row.report?.title==="Fixture Research Result"&&row.report?.report===REPORT&&row.reportPath==null&&row.error===null&&row.stopped===false;
}
export function exactLocalRows(store,key){
 assert.deepEqual(Object.keys(store),[key]);assert.ok(Array.isArray(store[key])&&store[key].length===1&&store[key][0].id===PR_ID);
 return store[key];
}
export function assertLocalResult(before,after){
 assert.equal(after.comments.length,1);assert.equal(before.comments.length,0);
 const {comments,...rest}=after;const {comments:_old,...old}=before;assert.deepEqual(rest,old);
 const r=comments[0];assert.equal(r.author,"GitDesktop");assert.ok(typeof r.id==="string"&&typeof r.createdAt==="string"&&r.body.includes("Fixture Automation Result")&&r.body.includes("fixture-automation-after"));return true;
}
export async function testNativeInt003Agent({api,dom,until,repo,out,record}){
 const c=ctx();assert.equal(repo,c.repo);
 const exeSha=hash(readFileSync(c.bin)),fixtureSha=hash(readFileSync(c.binary));const prior=fixtureSnapshot(repo,"e2e-file.txt");
 const p=fixtureProcesses({root:c.root,bin:c.bin});assert.equal(p.length,1);const owner={pid:p[0].pid,start:p[0].start};
 const xd=(...args)=>{const r=spawnSync("/usr/bin/xdotool",args,{encoding:"utf8",timeout:10000});assert.equal(r.status,0,"native input failed");return r.stdout.trim();};
 const xid=xd("getactivewindow");assert.equal(xd("getwindowpid",xid),String(owner.pid));
 const guard=()=>{
  const p=fixtureProcesses({root:c.root,bin:c.bin});assert.equal(p.length,1);assert.deepEqual({pid:p[0].pid,start:p[0].start},owner);assert.equal(xd("getactivewindow"),xid);assert.equal(xd("getwindowpid",xid),String(owner.pid));
  assert.equal(hash(readFileSync(c.binary)),fixtureSha);assert.deepEqual(fixtureSnapshot(repo,"e2e-file.txt"),prior);
 };
 const native=createNativeClick({api,dom,until,guard,label:"INT003 private "+c.mode});
 const css=s=>native("css selector",s), xp=s=>native("xpath",s);
 const started=path.join(c.base,"started.json");
 const noRun=()=>{guard();assert.equal(existsSync(started),false,"Unexpected agent start before confirmed action");};
 const visible=(s)=>dom("return [...document.querySelectorAll("+JSON.stringify(s)+")].filter(e=>e.getClientRects().length>0&&getComputedStyle(e).visibility==='visible'&&!e.closest('[hidden]')).length===1");
 const key=async(chord)=>{guard();assert.equal(await dom("return document.hasFocus()"),true);xd("key","--clearmodifiers",chord);};
 const field=async(selector,value)=>{
  await until(()=>visible(selector),"unique actual input");
  const id=await css(selector);guard();
  assert.equal(await dom("return document.hasFocus()&&document.activeElement===document.querySelector("+JSON.stringify(selector)+")"),true);
  await api("POST","/element/"+id+"/value",{text:value,value:[...value]});
  await until(()=>dom("return document.querySelector("+JSON.stringify(selector)+")?.value==="+JSON.stringify(value)),"fixed native input");
 };
 const palette=()=>dom("const visible=n=>n.getClientRects().length>0&&getComputedStyle(n).visibility==='visible'&&!n.closest('[hidden]');const q=[...document.querySelectorAll('[role=dialog] input[aria-label=\"Search commands\"]')].filter(visible);return {count:q.length,focused:q[0]===document.activeElement&&document.hasFocus(),value:q[0]?.value??null,highlighted:[...document.querySelectorAll('[role=dialog] [data-highlighted=true]')].filter(visible).map(n=>n.querySelector('span')?.textContent.trim())}");
 const paletteAction=async(label)=>{
  await key("ctrl+k");await until(async()=>{const q=await palette();return q.count===1&&q.focused&&q.value==="";},"exact command palette");
  guard();xd("type","--clearmodifiers","--",label);
  await until(async()=>{const q=await palette();return q.count===1&&q.focused&&q.value===label&&JSON.stringify(q.highlighted)===JSON.stringify([label]);},"exact highlighted command");
  noRun();await key("Return");await until(async()=>(await palette()).count===0,"actual palette action");
 };
 const profile=safeProfile(c.root,await api("POST","/execute/async",{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]}));
 assert.equal(profile,c.profile);
 const seed=read(path.join(profile,"settings.json")).settings;
 assert.equal(seed.defaultAgent,"codex");assert.equal(seed.agentDefaults?.codex?.model,MODEL);
 assert.equal(seed.reviewAi?.provider,"codex-cli");assert.equal(seed.reviewAi?.cliPath,c.binary);
 noRun();
 let result,actualResult;
 if(c.mode==="research"){
  // Exact repository Agent tab with private fake CLI already pinned by PATH.
  await css('button[aria-label="Repository tools"]');
  await field('input[aria-label="Find a tool"]',"Agent");
  await xp('//*[@role="menuitem"][.//span[normalize-space(.)="Agent"]]');
  await until(()=>visible('[data-repo-tab="agent"]'),"actual Agent surface");
  await xp('//*[@role="tab" and normalize-space(.)="Research"]');
  await until(()=>visible('textarea[aria-label="Describe a topic to research"]'),"actual Research composer");
  await until(()=>dom("return document.querySelector('button[aria-label=Agent]')?.textContent.includes('Codex')&&document.querySelector('input[aria-label=\"Agent model\"]')?.value==="+JSON.stringify(MODEL)),"exact private synthetic CLI/model chosen");
  noRun();
  await field('textarea[aria-label="Describe a topic to research"]',TOPIC);
  noRun();
  const submitReady=()=>dom("return ("+exactResearchSubmit.toString()+")(document,"+JSON.stringify(researchSubmitXPath)+")");
  await until(submitReady,"unique exact visible enabled Research composer submit, not tab");
  noRun();assert.equal(await submitReady(),true);
  await xp(researchSubmitXPath);
  await until(()=>existsSync(started),"actual native Research CLI start");exactStart(read(started),c.mode,repo,owner,c.bin);
  await until(()=>dom("return document.body.innerText.includes('Fixture Research Result')&&document.body.innerText.includes('Synthetic local report (no real web source).')&&Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Save report'&&!b.disabled)"),"actual rendered report ready for explicit Save");
  const research=path.join(profile,"research.json");
  await until(()=>{if(!existsSync(research))return false;const d=read(research);return Array.isArray(d.research)&&d.research.length===1&&exactResearchResult(d.research[0],repo);},"actual persisted Research report exact repo/context");
  const observed=read(research).research[0];
  assert.ok(exactResearchResult(observed,repo));
  actualResult={repoPath:observed.repoPath,agent:observed.agent,model:observed.model,depth:observed.depth,nativeSessionId:observed.nativeSessionId,origin:observed.origin,report:observed.report,reportPath:observed.reportPath,error:observed.error,stopped:observed.stopped};
  result={scope:"research-synthetic-native-subcheck-only",explicitResearchSubmit:true,actualAppOwnedCli:true,exactReadOnlyWebArgv:true,actualSyntheticRenderedAndPersistedReport:true,noImplicitRepoWrite:true,noActualWebProvider:true,caseAdmitted:false};
 }else{
  const storePath=path.join(profile,"local-prs.json"),identity=path.join(repo,".git");
  const before=structuredClone(exactLocalRows(read(storePath),identity)[0]);
  assert.deepEqual(before,seedDocuments(repo,c.binary,"automation")["local-prs.json"][identity][0]);
  // The actual local PR page must be selected before palette Run-now is enabled.
  await xp('//*[@role="tab" and normalize-space(.)="Merge Requests"]');
  await until(()=>visible('[data-repo-tab="pulls"]'),"actual Merge Requests pane");
  await until(()=>visible('[data-row="local:'+PR_ID+'"]'),"exact pre-seeded unique local PR");
  await css('[data-row="local:'+PR_ID+'"]');
  const selected=()=>dom("const n=document.querySelector('[data-row=\"local:"+PR_ID+"\"]');return !!n&&n.classList.contains('bg-accent')&&n.innerText.includes("+JSON.stringify(TITLE)+")");
  await until(selected,"actual exact selected local PR");noRun();
  const confirm=async()=>{
   await paletteAction("Run automations on this pull request");
   await until(()=>dom("const e=[...document.querySelectorAll('[role=dialog]')].filter(n=>n.getClientRects().length>0&&n.innerText.includes('Run automations on this pull request?'));return e.length===1&&e[0].innerText.includes("+JSON.stringify(TITLE+" — runs AI code review. The result is posted as a comment on the pull request.")+")"),"exact PR and mode native confirm");
   noRun();assert.deepEqual(exactLocalRows(read(storePath),identity)[0],before);
  };
  await confirm();await xp('//*[@role="dialog"]//button[normalize-space(.)="Cancel"]');
  await until(()=>dom("return ![...document.querySelectorAll('[role=dialog]')].some(n=>n.getClientRects().length>0)"),"Cancel dismisses actual automation confirm");noRun();assert.deepEqual(exactLocalRows(read(storePath),identity)[0],before);
  await confirm();await xp('//*[@role="dialog"]//button[normalize-space(.)="Run"]');
  await until(()=>existsSync(started),"actual native Automation CLI start");exactStart(read(started),c.mode,repo,owner,c.bin);
  await until(()=>{const a=exactLocalRows(read(storePath),identity)[0];return a.comments.length===1&&assertLocalResult(before,a);},"actual explicit local PR result exactly one posted comment");
  const after=exactLocalRows(read(storePath),identity)[0];assertLocalResult(before,after);
  actualResult={before,after};
  result={scope:"local-automation-synthetic-native-subcheck-only",exactPrAndModeConfirmed:true,cancelBeforeAgentAndComment:true,actualAppOwnedCli:true,exactReadOnlyArgv:true,oneExplicitLocalComment:true,noImplicitRepoWrite:true,noRemoteProviderWrite:true,caseAdmitted:false};
 }
 guard();assert.equal(hash(readFileSync(c.bin)),exeSha);
 write(path.join(out,"native-int003-"+c.mode+"-cli.json"),read(started));
 write(path.join(out,"native-int003-"+c.mode+"-actual-result.json"),actualResult);
 write(path.join(out,"native-int003-"+c.mode+"-receipt.json"),result);
 record("GE-INT-003","actual "+c.mode+" private synthetic native scope and explicit result with Git untouched",result);
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){assert.deepEqual(process.argv.slice(2),["--prepare"]);prepare();}
