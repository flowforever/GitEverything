import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {ISSUE_MARKERS,ISSUE_NEW_TRIGGER,verifyIssueEvidence,observeIssueNewCandidates,ISSUE_NEW_CANDIDATE_DIAGNOSTIC,ISSUE_NEW_NATIVE_ELEMENT,uniqueIssueNewIndex,clickUniqueIssueNew,runNativeIssuesJourney} from './e2e-native-forge-issues-journey.mjs';
import {GL} from './e2e-native-forge-fixture.mjs';
test('native issue proof exact matching read, one explicit synthetic create and untouched Git',()=>{
 const route='/api/v4/projects/team%2Fproject/issues';
 const checks=ISSUE_MARKERS.map(name=>({name,result:'passed'}));
 const journal=[{host:GL,method:'GET',path:route+'/2',status:200},{host:GL,method:'POST',path:route,status:201,mutation:'issue-create',target:300}];
 const git={head:'same'};
 verifyIssueEvidence(checks,journal,git,git);
 for(const mutate of [v=>v.pop(),v=>v[1].target=301,v=>v[1].host='wrong.test',v=>v[1].status=400,v=>v.push(v[1]),v=>v[0].path=route+'/3']){
  const v=structuredClone(journal);mutate(v);assert.throws(()=>verifyIssueEvidence(checks,v,git,git));
 }
 assert.throws(()=>verifyIssueEvidence(checks.slice(1),journal,git,git));
 assert.throws(()=>verifyIssueEvidence(checks,journal,git,{head:'changed'}));
});

test('native exact New menu uses exact source-visible full or compact label, not wrapper attributes',()=>{
 assert.equal(ISSUE_NEW_TRIGGER,'//button[(normalize-space(.)="New" or @aria-label="New")]');
});

const context={focused:true,exactRepoSelected:true,issueBodyVisible:true,issueNoteVisible:true};
const row=(index,overrides={})=>({index,tag:'BUTTON',labelNew:true,ariaLabelNew:false,rect:[280,114,64,32],ancestors:[],
  ready:true,inViewport:true,ownsHit:true,hiddenAncestor:false,disabled:false,ancestorTruncated:false,...overrides});
const repoTab=JSON.stringify(['repository','/private/FixtureCheckout']);
test('Issue New diagnostic enumerates exact ordered XPath candidates and retains hidden vs hit, never chooses one',async()=>{
 const result={candidateCount:2,truncated:false,context,candidates:[row(0,{rect:[0,0,0,0],ready:false,inViewport:false,ownsHit:false,hiddenAncestor:true}),row(1)]};
 let guards=0;
 const proof=await observeIssueNewCandidates({repoTab,guard:()=>{guards++;},dom:async(script,args)=>{
  assert.equal(script,ISSUE_NEW_CANDIDATE_DIAGNOSTIC);
  assert.deepEqual(args,[ISSUE_NEW_TRIGGER,repoTab]);
  assert.match(script,/ORDERED_NODE_SNAPSHOT_TYPE/);assert.match(script,/elementFromPoint/);
  assert.ok(script.includes('replace(/\\s+/g," ")'));
  for(const bad of ['.click(','.dispatchEvent(','.focus(','.scrollIntoView(','.setAttribute('])assert.ok(!script.includes(bad));
  return result;
 }});
 assert.equal(guards,2);assert.deepEqual(proof.candidates,result.candidates);
 assert.equal(proof.foregroundOwnershipVerifiedBeforeAfter,true);
 assert.equal(proof.scope,'actual native Issue New candidates read-only diagnostic; non-admission');
 // An ambiguous pair is retained as diagnostic data, never a selected row.
 const ambiguous={...result,candidates:[row(0),row(1)]};
 assert.equal((await observeIssueNewCandidates({repoTab,guard:()=>{},dom:async()=>ambiguous})).candidateCount,2);
 for(const bad of [{...result,candidateCount:17}, {...result,candidates:[row(0)]},
     {...result,candidates:[row(0,{labelNew:false}),row(1)]}, {...result,candidates:[row(0,{rect:[NaN,0,0,0]}),row(1)]}]){
  await assert.rejects(()=>observeIssueNewCandidates({repoTab,guard:()=>{},dom:async()=>bad}));
 }
 const truncated=await observeIssueNewCandidates({repoTab,guard:()=>{},dom:async()=>({candidateCount:17,truncated:true,context,candidates:[]})});
 assert.equal(truncated.truncated,true);assert.deepEqual(truncated.candidates,[]);
 await assert.rejects(()=>observeIssueNewCandidates({repoTab,guard:()=>{throw Error('wrong foreground')},dom:async()=>result}),/wrong foreground/);
});
test('explicit diagnostic-only journey records exact read-only candidates then stops before New/create',async()=>{
 const calls=[],proofs=[],journal=[];
 const comparison={repo:'/private/FixtureCheckout',snapshot:()=>['exact immutable synthetic fixture']};
 const run=runNativeIssuesJourney({
  dom:async(script,args)=>script===ISSUE_NEW_CANDIDATE_DIAGNOSTIC?{candidateCount:1,truncated:false,context,candidates:[row(0)]}:true,
  click:async(...args)=>calls.push(args),typeText:async(value)=>calls.push(['type',value]),
  until:async(fn)=>assert.ok(await fn()),screenshot:async()=>{},comparison,journal:()=>journal,
  guard:()=>{},observeDiagnostic:async(proof)=>proofs.push(proof),diagnosticOnly:true,
 });
 await assert.rejects(run,/diagnostic-only: no create action attempted/);
 assert.equal(proofs.length,1);assert.equal(proofs[0].candidateCount,1);
 assert.ok(!calls.some(x=>x.includes(ISSUE_NEW_TRIGGER)));
 assert.deepEqual(journal,[]);
});
test('read-only diagnostic program separates hidden first row and hit-visible second row in a synthetic DOM oracle',()=>{
 const attrs=(values,key)=>values[key]??null;
 const ancestor=(display,parentElement=null)=>({
  tagName:'DIV',parentElement,hasAttribute:key=>key==='hidden'&&display==='none',
  getAttribute:key=>attrs({'aria-hidden':display==='none'?'true':'false'},key),
  style:{display,visibility:'visible',pointerEvents:'auto'},
 });
 const hiddenPane=ancestor('none'),visiblePane=ancestor('flex');
 function candidate(hidden,parentElement){
  const box=hidden?{x:0,y:0,width:0,height:0,left:0,right:0,top:0,bottom:0}:
   {x:280,y:114,width:64,height:32,left:280,right:344,top:114,bottom:146};
  return {tagName:'BUTTON',parentElement,disabled:false,textContent:'  New \n ',
    getAttribute:key=>attrs({'aria-haspopup':'menu','data-slot':'button'},key),
    getBoundingClientRect:()=>box,getClientRects:()=>hidden?[]:[box],closest:()=>hidden?parentElement:null,
    style:{display:hidden?'none':'inline-flex',visibility:'visible',pointerEvents:'auto'},
    contains:child=>child?.parentElement===this};
 }
 const hidden=candidate(true,hiddenPane),visible=candidate(false,visiblePane);
 // Hit is the visible button (not a fabricated click or injected event).
 const document={hasFocus:()=>true,body:{innerText:'Synthetic exact issue detail 2\nSynthetic issue note 2'},
  querySelectorAll:()=>[{dataset:{workTab:repoTab},getClientRects:()=>[{}]}],
  evaluate:(path,root,ns,kind)=>{assert.equal(path,ISSUE_NEW_TRIGGER);assert.equal(kind,7);
   return {snapshotLength:2,snapshotItem:i=>[hidden,visible][i]};},
  elementFromPoint:(x,y)=>{assert.equal(x,312);assert.equal(y,130);return visible;}};
 const fn=new Function('arg0','arg1','document','XPathResult','getComputedStyle','innerWidth','innerHeight',ISSUE_NEW_CANDIDATE_DIAGNOSTIC);
 const observed=fn(ISSUE_NEW_TRIGGER,repoTab,document,{ORDERED_NODE_SNAPSHOT_TYPE:7},n=>n.style,1280,800);
 assert.equal(observed.candidateCount,2);assert.equal(observed.candidates[0].ready,false);
 assert.equal(observed.candidates[0].hiddenAncestor,true);assert.equal(observed.candidates[0].ancestors[0].display,'none');
 assert.equal(observed.candidates[1].ready,true);assert.equal(observed.candidates[1].ownsHit,true);
 assert.equal(observed.candidates[1].labelNew,true);
});

// Exact sanitized #114 native observation, artifact 17988798252 authenticated
// SHA256 f14ccc16804af1d0aad2002c58b14ab85935be8926364dfbf8530ba8f6b9f7fd.
// Replay proves locator logic only; hosted native action remains necessary.
const raw114=JSON.parse(readFileSync(new URL('../test/e2e/forge/issue-new114.fixture.json',import.meta.url),'utf8'));
const elementKey='element-6066-11e4-a52e-4f735466cecf';
test('authenticated native #114 exact all-node proof identifies only ready Issue menu trigger, never hardcodes index',()=>{
 assert.equal(raw114.candidateCount,4);assert.equal(raw114.candidates[0].rect[2],0);
 assert.equal(raw114.candidates[0].ancestors.some(a=>a.display==='none'),true);
 assert.equal(uniqueIssueNewIndex(raw114),1);
 const reordered=structuredClone(raw114);reordered.candidates.reverse();reordered.candidates.forEach((r,i)=>r.index=i);
 assert.equal(uniqueIssueNewIndex(reordered),2);
 for(const mutate of [
  p=>p.context.exactRepoSelected=false,p=>p.context.focused=false,p=>p.context.issueBodyVisible=false,p=>p.context.issueNoteVisible=false,
  p=>p.truncated=true,p=>p.candidates[1].slot='button',p=>p.candidates[1].hasPopup=null,p=>p.candidates[1].labelNew=false,
  p=>p.candidates[1].ancestors=p.candidates[1].ancestors.filter(a=>a.tag!=='ASIDE'),
  p=>p.candidates[1].ancestors=p.candidates[1].ancestors.filter(a=>a.role!=='tabpanel'),
  p=>p.candidates[1].ancestors[4].display='none',p=>p.candidates[1].ancestors[0].ariaHidden='true',
  p=>p.candidates[1].disabled=true,p=>p.candidates[1].hiddenAncestor=true,p=>p.candidates[1].ownsHit=false,
  p=>p.candidates[1].inViewport=false,p=>p.candidates[1].pointerEvents='none',p=>p.candidates[1].rect[2]=0,
  p=>p.candidates[1].ancestorTruncated=true,p=>p.candidates[3].ready=true,p=>p.candidates[1].index=0,
 ]){
  const p=structuredClone(raw114);mutate(p);assert.equal(uniqueIssueNewIndex(p),null);
 }
});
test('exact read-only candidate identity drives native WebDriver element click with ownership guards, no reroute or retry',async()=>{
 let guards=0,calls=[],selected=[];
 const valid={...raw114,element:{[elementKey]:'verified-native-element-1'}};
 const run=overrides=>clickUniqueIssueNew({repoTab,guard:()=>{guards++},
  dom:async(script,args)=>{assert.equal(script,ISSUE_NEW_NATIVE_ELEMENT);assert.deepEqual(args,[ISSUE_NEW_TRIGGER,repoTab]);return valid;},
  api:async(...args)=>calls.push(args),until:async(fn)=>assert.equal(await fn(),true),
  observeSelection:async(p)=>selected.push(p),...overrides});
 await run({});
 assert.equal(guards,4);assert.deepEqual(calls,[['POST','/element/verified-native-element-1/click',{}]]);
 assert.equal(selected[0].selectedIndex,1);assert.equal(selected[0].candidates.length,4);
 calls=[];
 for(const failure of [{...valid,element:null},{...valid,element:{[elementKey]:'wrong/path'}},{...valid,context:{...valid.context,focused:false}},{
  ...valid,candidates:valid.candidates.map((r,i)=>i===3?{...r,ready:true}:r)}]){
  await assert.rejects(()=>run({dom:async()=>failure}));assert.deepEqual(calls,[]);
 }
 await assert.rejects(()=>run({guard:()=>{throw Error('wrong owner')}}),/wrong owner/);assert.deepEqual(calls,[]);
 let clicks=0;await assert.rejects(()=>run({api:async()=>{clicks++;throw Error('uncertain click')}}),/uncertain click/);assert.equal(clicks,1);
 for(const bad of ['.click(','.dispatchEvent(','.focus(','.scrollIntoView(','.setAttribute('])assert.ok(!ISSUE_NEW_NATIVE_ELEMENT.includes(bad));
 assert.match(ISSUE_NEW_NATIVE_ELEMENT,/element:index===null\?null:result.snapshotItem\(index\)/);
});

test('same-read native element program replays exact #114 snapshot and selects actual node object, not positional follow-up',()=>{
 const nodes=raw114.candidates.map(r=>{
  let parent=null;
  for(const a of [...r.ancestors].reverse()){
   const values={'role':a.role,'aria-hidden':a.ariaHidden,'data-slot':a.slot};
   parent={tagName:a.tag,parentElement:parent,style:{display:a.display,visibility:a.visibility},
    hasAttribute:k=>k==='hidden'?a.hidden:k==='data-panel-portal'?a.panelPortal:false,getAttribute:k=>values[k]??null};
  }
  const [x,y,width,height]=r.rect,box={x,y,width,height,left:x,right:x+width,top:y,bottom:y+height};
  const values={'aria-label':r.ariaLabelNew?'New':null,'aria-haspopup':r.hasPopup,'data-slot':r.slot,role:r.role};
  return {tagName:r.tag,parentElement:parent,disabled:r.disabled,textContent:'New',
   getAttribute:k=>values[k]??null,getBoundingClientRect:()=>box,getClientRects:()=>r.clientRects?[box]:[],
   closest:()=>null,style:{display:r.display,visibility:r.visibility,pointerEvents:r.pointerEvents},contains:()=>false};
 });
 const document={hasFocus:()=>true,body:{innerText:'Synthetic exact issue detail 2\nSynthetic issue note 2'},
   querySelectorAll:()=>[{dataset:{workTab:repoTab},getClientRects:()=>[{}]}],
   evaluate:()=>({snapshotLength:nodes.length,snapshotItem:i=>nodes[i]}),
   elementFromPoint:()=>nodes[1]};
 // Function arguments are the genuine script inputs; this is a local oracle,
 // not a browser or native pass. It validates element identity serialization input.
 const fn=new Function('arg0','arg1','document','XPathResult','getComputedStyle','innerWidth','innerHeight',ISSUE_NEW_NATIVE_ELEMENT);
 const run=()=>fn(ISSUE_NEW_TRIGGER,repoTab,document,{ORDERED_NODE_SNAPSHOT_TYPE:7},n=>n.style,1280,800);
 assert.equal(run().element,nodes[1]);
 document.elementFromPoint=()=>nodes[0];assert.equal(run().element,null);
 document.elementFromPoint=()=>nodes[1];nodes[1].disabled=true;assert.equal(run().element,null);
});
