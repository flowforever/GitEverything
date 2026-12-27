import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ISSUE_MARKERS,ISSUE_NEW_TRIGGER,verifyIssueEvidence,observeIssueNewCandidates,ISSUE_NEW_CANDIDATE_DIAGNOSTIC,runNativeIssuesJourney} from './e2e-native-forge-issues-journey.mjs';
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
