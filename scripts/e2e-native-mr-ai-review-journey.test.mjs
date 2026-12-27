import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {reviewPlan,validateReviewStart,validateReviewRecord,verifyAiReviewPost,prepareNativeMrAiReviewFixture,NATIVE_AI_REVIEW_MARKERS,REVIEW_PROVIDER_TRIGGER,REVIEW_PROVIDER_SELECT_DOM,reviewProviderPlan,exactReviewProviderFocus,selectCodexReviewProvider,REVIEW_PROMPT_EDITOR_DOM,dismissCompletedReviewPrompt} from "./e2e-native-mr-ai-review-journey.mjs";
import {NATIVE_AI_REVIEW_POST_BODY as BODY,NATIVE_REVIEW_SKILL as SKILL,NATIVE_REVIEW_PROMPT_NAME as NAME,NATIVE_REVIEW_PROMPT as PROMPT} from "./e2e-native-mr-ai-review-contract.mjs";
const c={base:"a".repeat(40),head:"b".repeat(40)},h=v=>createHash("sha256").update(v).digest("hex");
test("three exact synthetic review plans: skill, held cancel and editable prompt",()=>{const a=["skill","cancel","prompt"].map(s=>reviewPlan(c,s));assert.deepEqual(a.map(p=>p.focus),[SKILL,SKILL,PROMPT]);assert.deepEqual(a.map(p=>p.mode),["review-ok","review-cancel","review-ok"]);assert.ok(a.every(p=>p.model==="fixture-model"&&p.head===c.head));assert.equal(NATIVE_AI_REVIEW_MARKERS.length,4);assert.throws(()=>reviewPlan({...c,head:c.base},"skill"));assert.throws(()=>reviewPlan(c,"unknown"));});
test("receipts refuse wrong focus, writable process, unrelated title, dirty data, arbitrary raw prompt and wrong PID",()=>{const p=reviewPlan(c,"skill"),s={kind:"review",cwd:"/tmp/fixture",pid:123,model:"fixture-model",sandbox:"read-only",argvSha256:h("argv")},r={sha256:h("prompt"),exactFocus:SKILL,mrTitle:"Synthetic change 4",file:"fixture.txt",diffVerified:true,excludedDirtyBytes:true},ready={pid:123};assert.doesNotThrow(()=>validateReviewStart(p,s,r,ready));for(const x of [{sandbox:"workspace-write"},{model:"different"},{pid:0},{rawArgv:"secret"}])assert.throws(()=>validateReviewStart(p,{...s,...x},r,ready));for(const x of [{exactFocus:PROMPT},{mrTitle:"Synthetic change 5"},{excludedDirtyBytes:false},{rawPrompt:"secret"}])assert.throws(()=>validateReviewStart(p,s,{...r,...x},ready));assert.throws(()=>validateReviewStart(p,s,r,{pid:124}));});
test("durable review exact head/base/file/provider and selected skill or prompt; stale and foreign refusal",()=>{for(const step of ["skill","prompt"]){const p=reviewPlan(c,step),r={kind:"remote",ref:"4",mode:"general",model:"fixture-model",headSha:c.head,text:p.result,id:"00000000-0000-4000-8000-000000000111",workbench:{provider:"codex-cli",format:"finding-headings-v1",eligiblePaths:["fixture.txt"],comparisonKey:JSON.stringify({headSha:c.head,refs:{baseSha:c.base,startSha:c.base,headSha:c.head}}),focus:step==="skill"?{kind:"skill",name:SKILL,scope:"global"}:{kind:"prompt",name:NAME}}};assert.equal(validateReviewRecord(c,p,r).private,true);assert.equal(validateReviewRecord(c,p,{...r,postedAt:10},true).private,false);for(const x of [{ref:"5"},{headSha:c.base},{phase:"error"},{text:"other"},{postedAt:10}])assert.throws(()=>validateReviewRecord(c,p,{...r,...x}));assert.throws(()=>validateReviewRecord(c,p,{...r,workbench:{...r.workbench,eligiblePaths:["foreign.ts"]}}));}});
test("only exact one explicit branded note receipt; rejects foreign, duplicate, absent or altered body",()=>{const r={host:"gitlab.e2e.test",method:"POST",path:"/api/v4/projects/team%2Fproject/merge_requests/4/notes",mutation:"ai-review-note-post",status:201,target:9001,bodySha256:h(BODY)};assert.equal(verifyAiReviewPost([r]).noteId,9001);for(const rows of [[],[r,r],[{...r,target:9002}],[{...r,path:r.path.replace("/4/","/5/")}],[{...r,bodySha256:h("foreign")}],[{...r,host:"gitlab.com"}]])assert.throws(()=>verifyAiReviewPost(rows));});
test("native fixture setup refuses non-hosted local path",()=>assert.throws(()=>prepareNativeMrAiReviewFixture("/tmp/real",c)));

test("Review provider keyboard selection proves exact linked visible list focus, never a clipped pointer click or wrong selection",async()=>{
 const labels=["Anthropic","OpenAI","Google AI Studio","Claude Code (CLI)","Codex (CLI)","opencode (CLI)"];
 const make=(index=0)=>({expanded:true,label:"Anthropic",items:labels.map((label,i)=>({label,disabled:false,selected:i===0,highlighted:i===index,focused:i===index}))});
 assert.deepEqual(reviewProviderPlan(make()),labels);
 assert.equal(exactReviewProviderFocus(make(4),"Codex (CLI)",labels),true);
 for(const bad of [{...make(4),label:"Other"},{...make(4),items:[...make(4).items,make(4).items[4]]},{...make(4),items:make(4).items.map((i,j)=>j===4?{...i,focused:false}:i)},{...make(4),items:make(4).items.map((i,j)=>j===4?{...i,disabled:true}:i)},null])assert.equal(exactReviewProviderFocus(bad,"Codex (CLI)",labels),false);
 let index=0,closed=false;const keys=[];
 const dom=async(script,args)=>{assert.equal(script,REVIEW_PROVIDER_SELECT_DOM);assert.deepEqual(args,[REVIEW_PROVIDER_TRIGGER]);return closed?{expanded:false,label:"Codex (CLI)",items:[]}:make(index);};
 const actualKey=(...args)=>{assert.deepEqual(args.slice(0,2),["key","--clearmodifiers"]);const key=args[2];keys.push(key);if(key==="Home")index=0;else if(key==="Down")index++;else if(key==="Return"){assert.equal(index,4);closed=true;}else assert.fail("unexpected native key");};
 const until=async(fn)=>{const v=await fn();assert.ok(v);return v;};
 assert.deepEqual(await selectCodexReviewProvider({dom,actualKey,until}),{selected:"Codex (CLI)",navigation:"native-keyboard",steps:4});
 assert.deepEqual(keys,["Home","Down","Down","Down","Down","Return"]);
});
test("read-only DOM observer binds selected option to exact trigger aria-controls, ignoring other menus",async()=>{
 const {JSDOM}=await import("jsdom");
 const d=new JSDOM('<div class="review-center-advanced"><button data-confirm-fallback role="combobox" aria-haspopup="listbox" aria-expanded="true" aria-controls="owned"><span data-slot="select-value">Anthropic</span></button></div><div id="owned" role="listbox"><div id="opt-1" role="option" data-slot="select-item" aria-selected="true" tabindex="-1">Anthropic</div><div id="opt-2" role="option" data-slot="select-item" data-highlighted tabindex="0">Codex (CLI)</div></div><div id="other" role="listbox"><div role="option" data-slot="select-item" data-highlighted tabindex="0">Codex (CLI)</div></div>');
 const doc=d.window.document;
 for(const n of doc.querySelectorAll("*")){n.getClientRects=()=>[{width:100,height:20}];Object.defineProperty(n,"innerText",{get:()=>n.textContent,configurable:true});}
 const observe=new Function("document", "return function(){"+REVIEW_PROVIDER_SELECT_DOM+"}")(doc);
 doc.getElementById("opt-2").focus();
 assert.deepEqual(reviewProviderPlan(observe(REVIEW_PROVIDER_TRIGGER)),["Anthropic","Codex (CLI)"]);
 assert.equal(exactReviewProviderFocus(observe(REVIEW_PROVIDER_TRIGGER),"Codex (CLI)",["Anthropic","Codex (CLI)"]),true);
 doc.querySelector("#other [role=option]").focus();
 assert.equal(exactReviewProviderFocus(observe(REVIEW_PROVIDER_TRIGGER),"Codex (CLI)",["Anthropic","Codex (CLI)"]),false);
 doc.querySelector("[data-confirm-fallback]").setAttribute("aria-controls","foreign");
 assert.equal(observe(REVIEW_PROVIDER_TRIGGER),null);
 d.window.close();
});

test("actual prompt editor observer requires exact values and one owned enabled Dismiss; it distinguishes truly removed editor",async()=>{
 const {JSDOM}=await import("jsdom");
 const d=new JSDOM('<section class="review-center-quick"><div class="review-center-editor"><input/><textarea aria-label="Review focus"></textarea><button>Done</button><button>Dismiss</button></div></section><button>Dismiss</button>');
 const doc=d.window.document,setup=n=>{n.getClientRects=()=>[{width:100,height:20}];Object.defineProperty(n,"innerText",{get:()=>n.textContent,configurable:true});};
 for(const n of doc.querySelectorAll("*"))setup(n);
 const editor=doc.querySelector(".review-center-editor");
 const field=editor.querySelector("textarea"),name=editor.querySelector("input"),button=editor.querySelector("button:last-child");
 field.value=PROMPT;name.value=NAME;
 const observe=new Function("document","return function(){"+REVIEW_PROMPT_EDITOR_DOM+"}")(doc);
 assert.deepEqual(observe(PROMPT,NAME),{closed:false,exactPrompt:true,exactName:true});
 field.value="truncated";assert.equal(observe(PROMPT,NAME).exactPrompt,false);field.value=PROMPT;
 button.disabled=true;assert.equal(observe(PROMPT,NAME),null);button.disabled=false;
 editor.hidden=true;assert.equal(observe(PROMPT,NAME),null);editor.hidden=false;
 const duplicate=button.cloneNode(true);setup(duplicate);editor.append(duplicate);assert.equal(observe(PROMPT,NAME),null);duplicate.remove();
 editor.remove();assert.deepEqual(observe(PROMPT,NAME),{closed:true});
 d.window.close();
});
test("dismiss uses actual scoped native action only after exact private completed result; refuses changed result or failure to remove editor",async()=>{
 for(const failure of [null,"wrong-prompt","pre-result","unclosed","post-result"]){
  const calls=[];let closed=false,verified=0;
  const deps={
   dom:async(script,args)=>{assert.equal(script,REVIEW_PROMPT_EDITOR_DOM);assert.deepEqual(args,[PROMPT,NAME]);return closed?{closed:true}:{closed:false,exactPrompt:failure!=="wrong-prompt",exactName:true};},
   textBtn:async(scope,label)=>{assert.equal(scope,".review-center-quick");assert.equal(label,"Dismiss");calls.push("click");closed=failure!=="unclosed";},
   until:async fn=>{assert.equal(await fn(),true);},
   verifyPrivate:async()=>{calls.push("verify");verified++;assert.notEqual(failure,verified===1?"pre-result":"post-result");},
  };
  if(failure===null){await dismissCompletedReviewPrompt(deps);assert.deepEqual(calls,["verify","click","verify"]);}
  else {await assert.rejects(dismissCompletedReviewPrompt(deps));if(failure==="wrong-prompt"||failure==="pre-result")assert.ok(!calls.includes("click"));}
 }
});
