import test from "node:test";
import assert from "node:assert/strict";
import {handoffSessionWitness,chatPlan,verifyChatStart,MR_CHAT_MARKERS,prepareNativeMrChatFixture,validateEvidenceExport,nativeMrChatFixtureSource,validReadOnlyTrigger} from "./e2e-native-mr-chat-journey.mjs";
const root="/tmp/ge-native-e2e.ABC123", repo=root+"/signed-forge-X/FixtureCheckout", linked=root+"/signed-forge-X/FixtureLinked";
const cmp={repo,linked,base:"a".repeat(40),head:"b".repeat(40),file:"fixture.txt"};
const make=(p)=>[{kind:"chat",cwd:p.cwd,thread:p.thread,resumed:!p.expectedFirst,approval:"on-request",reviewer:"auto_review",sandbox:"read-only",pid:123},{sha256:"c".repeat(64),matched:p.required,excluded:p.forbidden,exactMrLink:p.expectedFirst,base:p.base,head:p.head,workingCheckout:p.cwd}];
test("fixed native MR identity and exact scope across send/cancel/resume",()=>{const plans=["first","cancel","resume"].map(s=>chatPlan(root,cmp,linked,s));assert.equal(new Set(plans.map(p=>p.thread)).size,1);assert.equal(new Set(plans.map(p=>p.turn)).size,3);assert.equal(new Set(plans.map(p=>p.tag)).size,3);assert.deepEqual(plans.map(p=>p.mode),["chat-steer","chat-cancel-resume","chat-resume"]);assert.deepEqual(plans.map(p=>p.expectedFirst),[true,false,false]);assert.equal(MR_CHAT_MARKERS.length,4);assert.ok(plans.every(p=>p.mrUrl==="https://gitlab.e2e.test/team/project/-/merge_requests/4"&&p.cwd===linked));});
test("foreign checkout, wrong revision and unspecified operation refuse",()=>{assert.throws(()=>chatPlan(root,cmp,"/tmp/foreign","first"));assert.throws(()=>chatPlan(root,{...cmp,head:cmp.base},repo,"first"));assert.throws(()=>chatPlan(root,cmp,repo,"other"));});
test("native process and prompt receipt accepts only exact context, model mode and original thread",()=>{for(const step of ["first","cancel","resume"]){const p=chatPlan(root,cmp,repo,step), [s,d]=make(p);assert.doesNotThrow(()=>verifyChatStart(p,s,d));for(const bad of [{cwd:linked},{thread:"other"},{resumed:p.expectedFirst},{sandbox:"workspace-write"},{reviewer:"user"},{pid:0}])assert.throws(()=>verifyChatStart(p,{...s,...bad},d));for(const bad of [{head:cmp.base},{exactMrLink:!p.expectedFirst},{workingCheckout:linked},{matched:[]},{excluded:[]},{sha256:"missing"}])assert.throws(()=>verifyChatStart(p,s,{...d,...bad}));}});
test("fixture setup refuses local/unverified authority",()=>assert.throws(()=>prepareNativeMrChatFixture(root,cmp)));
import {createHash} from "node:crypto";
const h=v=>createHash("sha256").update(v).digest("hex");
function completeEvidence(){
 const fixtureBinary=root+"/agent-fixture/bin/codex", records={}, live={}, plans=["first","cancel","resume"].map(s=>chatPlan(root,cmp,repo,s));
 const put=(p,kind,metadata)=>{const raw=JSON.stringify(metadata);records[p.tag+"."+kind+".json"]={rawSha256:h(raw),bytes:Buffer.byteLength(raw),metadata};};
 for(const [i,p] of plans.entries()){
  const [start,prompt]=make(p),step=p.tag.replace("native-chat-","");start.pid=100+i;put(p,"native-start",start);put(p,"prompt",prompt);
  live[step]={pid:start.pid,startTicks:String(1000+i),executable:"/usr/bin/python3.12",fixtureScript:fixtureBinary,fixtureOccurrences:1,cmdlineSha256:h("args-"+i),cwd:repo,appPid:91,appStartTicks:"99",appExecutable:root+"/gitdesktop"};
  if(step==="first"){const steer={...prompt,matched:[p.followup],exactMrLink:false,sha256:h("followup")};put(p,"steer-prompt",steer);put(p,"steer",{thread:p.thread,turn:p.turn,sha256:steer.sha256,followup:p.followup});}
  else put(p,"ready",{pid:start.pid});
  if(step!=="cancel")put(p,"done",{thread:p.thread,turn:p.turn,sha256:h("Fixture streaming Fixture "+(step==="first"?"first":"resumed")+" complete")});
 }
 const session={id:"00000000-0000-4000-8000-000000000111",mr:{host:"gitlab.e2e.test",repoFullName:"team/project",number:4},repoPath:repo,agent:"codex",model:"fixture-model",readOnly:true,permissionMode:"read-only",codexApproval:"auto-review",nativeSessionId:plans[0].thread,running:false,state:"active",turns:[
 {prompt:"FIXTURE_CHAT_FIRST",status:"done",narration:"Fixture streaming Fixture first complete",followUps:[{prompt:"FIXTURE_CHAT_FOLLOWUP"}]},
 {prompt:"FIXTURE_CHAT_CANCEL",status:"error",narration:"Fixture streaming ",error:"Cancelled."},
 {prompt:"FIXTURE_CHAT_RESUME",status:"done",narration:"Fixture streaming Fixture resumed complete"}],unrelatedSecret:"DO_NOT_EXPORT"};
 return {root,fixtureBinary,fixtureBinarySha256:h("binary"),comparison:cmp,cwd:repo,records,live,persisted:{sha256:h("app-store-file"),bytes:1000,session}};
}
test("exports all exact synthetic journal metadata, distinct live process identities and sanitized persisted states",()=>{
 const input=completeEvidence(),out=validateEvidenceExport(input);assert.equal(Object.keys(out.records).length,12);assert.equal(Object.keys(out.live).length,3);assert.equal(out.persisted.turns.length,3);assert.deepEqual(out.persisted.turns.map(t=>t.status),["done","error","done"]);assert.equal(out.persisted.turns[1].cancelled,true);assert.ok(!JSON.stringify(out).includes("DO_NOT_EXPORT"));assert.ok(!JSON.stringify(out.persisted).includes("Fixture streaming"));assert.ok(!JSON.stringify(out.persisted).includes("FIXTURE_CHAT"));assert.equal(out.fixtureBinarySha256,input.fixtureBinarySha256);
});
test("rejects missing, extra, wrong process, wrong live app ancestry, unscoped and stale receipts before export",()=>{
 const mutations=[
  x=>delete x.records["native-chat-cancel.ready.json"],
  x=>x.records["native-chat-cancel.done.json"]=x.records["native-chat-first.done.json"],
  x=>x.records["native-chat-first.prompt.json"].metadata.rawPrompt="DO_NOT_EXPORT",
  x=>x.records["native-chat-first.steer-prompt.json"].metadata.head=cmp.base,
  x=>x.records["native-chat-resume.done.json"].metadata.sha256=h("wrong"),
  x=>x.live.resume.appPid++,
  x=>x.live.resume.fixtureScript="/usr/bin/codex",
  x=>x.live.resume.pid=x.live.first.pid,
  x=>x.persisted.session.turns[1].status="done",
  x=>x.persisted.session.turns[2].narration="DO_NOT_EXPORT",
  x=>x.persisted.session.nativeSessionId="wrong",
  x=>x.persisted.session.mr.number=5
 ];
 for(const mutate of mutations){const x=completeEvidence();mutate(x);assert.throws(()=>validateEvidenceExport(x));}
});

import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
test("positive fixture source path resolves the actual sibling Python CLI without URL shadowing",()=>{assert.equal(nativeMrChatFixtureSource(),fileURLToPath(new URL("./e2e-native-mr-chat-fixture.py",import.meta.url)));assert.ok(readFileSync(nativeMrChatFixtureSource()).length>1000);});

test("exact actual Read-only trigger semantics and checkout identity, never text-only or wrong permission",()=>{
 const good={label:"Read-only",approvalTitle:"Approve for me · Read-only",description:"Read-only: Inspect files without changing them. Working checkout: "+linked};
 assert.equal(validReadOnlyTrigger(good,cmp),linked);
 for(const v of [{...good,label:"Auto"},{...good,approvalTitle:"Ask me · Read-only"},{...good,description:"Auto: Working checkout: "+linked},{...good,description:"Read-only: Working checkout: /foreign"},{...good,description:null},null])assert.equal(validReadOnlyTrigger(v,cmp),null);
});

test("handoff witness binds original exact chat/thread/turn checkout and rejects changed state",()=>{
 const row={id:"00000000-0000-4000-8000-000000000001",mr:{host:"gitlab.e2e.test",repoFullName:"team/project",number:4},repoPath:linked,nativeSessionId:"fixture-native-mr-chat-thread",agent:"codex",model:"fixture-model",readOnly:true,permissionMode:"read-only",codexApproval:"auto-review",running:false,state:"active",turns:[{prompt:"FIXTURE_CHAT_FIRST",narration:"Fixture streaming Fixture first complete",status:"done",followUps:[{prompt:"FIXTURE_CHAT_FOLLOWUP"}]}]};
 const witness=handoffSessionWitness(row,linked);
 assert.equal(witness.turns,1);assert.equal(witness.readOnly,true);
 assert.notEqual(handoffSessionWitness({...row,id:"00000000-0000-4000-8000-000000000002"},linked).chatIdSha256,witness.chatIdSha256);
 for(const change of [{repoPath:"/foreign"},{nativeSessionId:"foreign"},{running:true},{readOnly:false},{turns:[...row.turns,...row.turns]},{mr:{...row.mr,number:5}}])assert.throws(()=>handoffSessionWitness({...row,...change},linked));
});
