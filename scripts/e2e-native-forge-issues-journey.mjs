// Real native My Work Issue entry into exact repo, and explicit local synthetic
// Issue creation. No actual public forge or direct product state injection.
import assert from 'node:assert/strict';
import {GL} from './e2e-native-forge-fixture.mjs';
import {replaceExactNativeText} from './e2e-native-forge-mr-journey.mjs';
const ISSUE='https://'+GL+'/team/project/-/issues/2';
// Source ConversationListPanel renders an actual DropdownMenuTrigger Button
// with exact text New or its compact aria-label. #85 observed the visible
// button after exact repo/issue route; ARIA and data-slot wrapper implementation
// both differed in #85/#94, so use only the exact source-visible label.
// Click still requires one foreground hit target and the exact GitLab menu item.
export const ISSUE_NEW_TRIGGER='//button[(normalize-space(.)="New" or @aria-label="New")]';
// Diagnostic only. Collect every EXACT existing New XPath candidate and
// preserve source-specific hidden/geometry/hit evidence. Never select one,
// mutate DOM, dispatch an event, or pass any Issue Case from these data.
export const ISSUE_NEW_CANDIDATE_DIAGNOSTIC=String.raw`const locator=arguments[0],repoTab=arguments[1];
const result=document.evaluate(locator,document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null);
const count=result.snapshotLength;
const selected=[...document.querySelectorAll("[data-work-tab][aria-selected='true']")].filter(n=>n.getClientRects().length>0);
const context={focused:document.hasFocus(),exactRepoSelected:selected.length===1&&selected[0].dataset.workTab===repoTab,
  issueBodyVisible:document.body.innerText.includes("Synthetic exact issue detail 2"),
  issueNoteVisible:document.body.innerText.includes("Synthetic issue note 2")};
if(count>16)return {candidateCount:count,truncated:true,context,candidates:[]};
const candidates=[];
for(let index=0;index<count;index++){
  const node=result.snapshotItem(index),r=node.getBoundingClientRect(),style=getComputedStyle(node);
  const inViewport=r.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight;
  const x=Math.floor((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2),y=Math.floor((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2);
  const target=inViewport&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight?document.elementFromPoint(x,y):null;
  const ownsHit=!!target&&(target===node||node.contains(target));
  const ancestors=[];let parent=node.parentElement;
  for(;parent&&ancestors.length<24;parent=parent.parentElement){
    const cs=getComputedStyle(parent);
    ancestors.push({tag:parent.tagName,role:parent.getAttribute("role"),slot:parent.getAttribute("data-slot"),
      panelPortal:parent.hasAttribute("data-panel-portal"),hidden:parent.hasAttribute("hidden"),
      ariaHidden:parent.getAttribute("aria-hidden"),display:cs.display,visibility:cs.visibility});
  }
  candidates.push({index,tag:node.tagName,labelNew:(node.textContent??"").trim().replace(/\s+/g," ")==="New",
    ariaLabelNew:node.getAttribute("aria-label")==="New",slot:node.getAttribute("data-slot"),
    role:node.getAttribute("role"),hasPopup:node.getAttribute("aria-haspopup"),
    disabled:!!node.disabled||node.getAttribute("aria-disabled")==="true",hiddenAncestor:!!node.closest("[hidden]"),
    display:style.display,visibility:style.visibility,pointerEvents:style.pointerEvents,
    rect:[r.x,r.y,r.width,r.height],clientRects:node.getClientRects().length,inViewport,
    center:inViewport?[x,y]:null,hitTag:target?.tagName??null,ownsHit,
    ready:inViewport&&style.visibility==="visible"&&style.pointerEvents!=="none"&&!node.disabled&&node.getAttribute("aria-disabled")!=="true"&&ownsHit,
    ancestors,ancestorTruncated:!!parent});
}
return {candidateCount:count,truncated:false,context,candidates};`;

export async function observeIssueNewCandidates({dom,guard,repoTab}){
 assert.equal(typeof guard,'function','actual foreground ownership guard required');
 assert.equal(typeof dom,'function');
 assert.equal(typeof repoTab,'string');
 const identity=JSON.parse(repoTab);assert.equal(identity.length,2);assert.equal(identity[0],'repository');
 assert.ok(typeof identity[1]==='string'&&identity[1].endsWith('/FixtureCheckout'));
 await guard();
 const result=await dom(ISSUE_NEW_CANDIDATE_DIAGNOSTIC,[ISSUE_NEW_TRIGGER,repoTab]);
 await guard();
 assert.ok(Number.isSafeInteger(result?.candidateCount)&&result.candidateCount>=0);
 assert.ok(typeof result.truncated==='boolean'&&Array.isArray(result.candidates));
 assert.equal(result.truncated,result.candidateCount>16);
 assert.equal(result.candidates.length,result.truncated?0:result.candidateCount);
 for(const key of ['focused','exactRepoSelected','issueBodyVisible','issueNoteVisible'])
   assert.equal(typeof result.context?.[key],'boolean');
 for(const [i,row] of result.candidates.entries()){
   assert.equal(row.index,i);assert.equal(row.tag,'BUTTON');
   assert.ok(row.labelNew===true||row.ariaLabelNew===true);
   assert.ok(Array.isArray(row.rect)&&row.rect.length===4&&row.rect.every(Number.isFinite));
   assert.ok(Array.isArray(row.ancestors)&&row.ancestors.length<=24);
   for(const key of ['ready','inViewport','ownsHit','hiddenAncestor','disabled','ancestorTruncated'])
     assert.equal(typeof row[key],'boolean');
 }
 return {schemaVersion:1,scope:"actual native Issue New candidates read-only diagnostic; non-admission",
   foregroundOwnershipVerifiedBeforeAfter:true,selector:ISSUE_NEW_TRIGGER,candidateCount:result.candidateCount,
   truncated:result.truncated,context:result.context,candidates:result.candidates};
}
// #114 actual native diagnostic: four exact candidates, only one owned hit.
// Never pick by fixed index: reject any additional ready candidate, hidden or
// incomplete ancestry, non-menu trigger, missing exact Issue/Repo context.
export function uniqueIssueNewIndex(proof){
 const {context,candidates,candidateCount,truncated}=proof??{};
 if(!context||!['focused','exactRepoSelected','issueBodyVisible','issueNoteVisible'].every(k=>context[k]===true)||
   truncated!==false||!Array.isArray(candidates)||candidateCount!==candidates.length||candidateCount<1||candidateCount>16)return null;
 const ready=candidates.filter(r=>r.ready===true);
 if(ready.length!==1)return null;
 const r=ready[0];
 if(!Number.isSafeInteger(r.index)||candidates[r.index]!==r||r.tag!=='BUTTON'||r.labelNew!==true||
   r.ariaLabelNew!==false||r.slot!=='dropdown-menu-trigger'||r.hasPopup!=='menu'||r.role!==null||
   r.disabled!==false||r.hiddenAncestor!==false||r.ancestorTruncated!==false||r.ownsHit!==true||
   r.inViewport!==true||r.visibility!=='visible'||r.pointerEvents==='none'||r.display==='none'||r.hitTag!=='BUTTON'||
   r.clientRects!==1||!Array.isArray(r.rect)||r.rect.length!==4||!r.rect.every(Number.isFinite)||r.rect[2]<=0||r.rect[3]<=0||
   !Array.isArray(r.center)||r.center.length!==2||!r.center.every(Number.isFinite)||!Array.isArray(r.ancestors)||
   !r.ancestors.some(a=>a.tag==='ASIDE')||!r.ancestors.some(a=>a.role==='tabpanel')||
   r.ancestors.some(a=>a.hidden!==false||a.ariaHidden==='true'||a.display==='none'||a.visibility!=='visible'))return null;
 return r.index;
}
// Resolve the actually observed exact element in the SAME read-only script,
// preserving its W3C identity rather than re-querying a stale index or XPath.
// No DOM click, label fallback, coordinate injection, or selector retry.
export const ISSUE_NEW_NATIVE_ELEMENT=ISSUE_NEW_CANDIDATE_DIAGNOSTIC.replace(
 'return {candidateCount:count,truncated:false,context,candidates};',
 `const proof={candidateCount:count,truncated:false,context,candidates};
 const index=(${uniqueIssueNewIndex.toString()})(proof);
 return {...proof,element:index===null?null:result.snapshotItem(index)};`);
const ELEMENT='element-6066-11e4-a52e-4f735466cecf';
export async function clickUniqueIssueNew({dom,api,guard,repoTab,until,observeSelection=()=>{}}){
 assert.equal(typeof api,'function');assert.equal(typeof guard,'function');
 let selected;
 await until(async()=>{
  await guard();
  const proof=await dom(ISSUE_NEW_NATIVE_ELEMENT,[ISSUE_NEW_TRIGGER,repoTab]);
  await guard();
  const index=uniqueIssueNewIndex(proof);
  const id=proof?.element?.[ELEMENT];
  if(index===null||typeof id!=='string'||!id||!/^[-a-zA-Z0-9_.:]+$/.test(id))return false;
  selected={id,proof:{candidateCount:proof.candidateCount,context:proof.context,candidates:proof.candidates,selectedIndex:index,
   foregroundOwnershipVerifiedBeforeAfter:true}};
  return true;
 },'unique visible exact Issue New owned native menu trigger');
 await guard();
 // Native WebDriver element click; failure is terminal, never retried.
 await api('POST','/element/'+selected.id+'/click',{});
 await guard();
 await observeSelection(selected.proof);
}
export const ISSUE_MARKERS=[
 'actual My Work exact Issue routes to matching native Repo tab and remote detail',
 'actual Repo issue create dialog Cancel creates nothing',
 'explicit native Issue create acknowledged exact synthetic issue once'
];
export function verifyIssueEvidence(checks,journal,before,after){
 assert.deepEqual(checks.map(x=>x.name),ISSUE_MARKERS);assert.ok(checks.every(x=>x.result==='passed'));
 assert.deepEqual(before,after);
 assert.ok(journal.some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/projects/team%2Fproject/issues/2'&&r.status===200));
 const writes=journal.filter(r=>r.method!=='GET'&&r.path!=='/api/graphql');
 assert.deepEqual(writes.map(r=>({host:r.host,path:r.path,method:r.method,status:r.status,mutation:r.mutation,target:r.target})),[{host:GL,path:'/api/v4/projects/team%2Fproject/issues',method:'POST',status:201,mutation:'issue-create',target:300}]);
}
export async function runNativeIssuesJourney({dom,click,typeText,actualKey,until,screenshot,comparison,journal,guard,api,observeSelection,observeDiagnostic,diagnosticOnly=false}){
 const checks=[],before=comparison.snapshot(),repoTab=JSON.stringify(['repository',comparison.repo]);
 const record=async(index,details={})=>{await screenshot('forge-issues-'+(index+1)+'.png');checks.push({name:ISSUE_MARKERS[index],result:'passed',...details});};
 const visible=selector=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length===1;',[selector]);
 const text=t=>dom('return document.body.innerText.includes(arguments[0]);',[t]);
 const writes=()=>journal().filter(r=>r.method!=='GET'&&r.path!=='/api/graphql');
 // At 1280x800 the native select's Home/Down sequence selected Mentioned
 // Me on the actual hosted run. Use the source's exact visible horizontal
 // queue tab instead; no value assignment or hidden DOM action.
 const issueTab='//button[@role="tab" and .//span[@title="Issues"]]';
 const horizontal=()=>dom(`return [...document.querySelectorAll('button.work-layout-toggle[data-layout="horizontal"]')].filter(n=>n.getClientRects().length>0).length===1;`);
 for(const current of ['vertical','compact']){
   if(await horizontal())break;
   const switcher='button.work-layout-toggle[data-layout='+JSON.stringify(current)+']';
   if(await visible(switcher)){
     await click('css selector',switcher);
     const next=current==='vertical'?'compact':'horizontal';
     await until(()=>visible('button.work-layout-toggle[data-layout='+JSON.stringify(next)+']'),'actual layout toggle to '+next);
   }
 }
 await until(horizontal,'actual horizontal layout for Issues queue');
 await click('xpath',issueTab);
 await until(()=>dom(`return [...document.querySelectorAll('button[role="tab"][aria-selected="true"]')].filter(n=>n.getClientRects().length>0&&n.querySelector('span[title="Issues"]')).length===1;`),'actual selected Issues queue');
 await click('css selector','[data-work-filter]');await typeText('Synthetic change 2');
 const row='[data-my-work-url='+JSON.stringify(ISSUE)+']';await until(()=>visible(row),'exact local matching Issue row');await click('css selector',row);
 await until(()=>dom('const t=[...document.querySelectorAll("[data-work-tab]")].filter(x=>x.dataset.workTab===arguments[0]);return t.length===1&&t[0].getAttribute("aria-selected")==="true";',[repoTab]),'exact matching Repo tab rather than MR');
 await until(async()=>await text('Synthetic exact issue detail 2')&&await text('Synthetic issue note 2'),'actual remote exact issue detail and note');
 await record(0,{repoTab,issue:ISSUE});
 const diagnose=async()=>{
  assert.deepEqual(writes(),[],'Issue diagnostic must precede every mutation');
  assert.equal(typeof observeDiagnostic,'function');
  const report=await observeIssueNewCandidates({dom,guard,repoTab});
  assert.deepEqual(writes(),[],'read-only Issue diagnostic changed remote state');
  await observeDiagnostic(report);
 };
 if(diagnosticOnly){
  await diagnose();
  throw new Error('Issue New diagnostic-only: no create action attempted; native Case remains unverified');
 }
 const openCreate=async()=>{
  try{await clickUniqueIssueNew({dom,api,guard,repoTab,until,observeSelection});}
  catch(error){
   // Never retry an uncertain click, change the original failed result, or
   // attempt another action. Capture read-only diagnostics only when no
   // provider writes have occurred, then rethrow the original failure.
   if(writes().length===0&&guard&&observeDiagnostic){
    try{await diagnose();}catch{/* original failure remains authoritative */}
   }
   throw error;
  }
  await click('xpath','//*[@role="menuitem" and normalize-space(.)="Issue on GitLab…"]');
  await until(()=>visible('[role="dialog"] input[placeholder="Summarize the issue"]'),'actual remote Issue create dialog');
  await replaceExactNativeText({dom,click,typeText,until},'[role="dialog"] input[placeholder="Summarize the issue"]','Synthetic native issue');
  await replaceExactNativeText({dom,click,typeText,until},'[role="dialog"] textarea[placeholder="Jot down rough notes, then draft with AI"]','Synthetic exact issue body');
 };
 await openCreate();assert.deepEqual(writes(),[]);
 await click('xpath','//*[@role="dialog"]//button[normalize-space(.)="Cancel"]');
 await until(()=>dom('return [...document.querySelectorAll("[role=dialog]")].filter(n=>n.getClientRects().length>0).length===0;'),'actual cancelled private issue draft');
 assert.deepEqual(writes(),[]);await record(1);
 await openCreate();await click('xpath','//*[@role="dialog"]//button[normalize-space(.)="Create issue"]');
 await until(()=>writes().some(r=>r.mutation==='issue-create'&&r.status===201&&r.target===300),'exact synthetic Issue create receipt');
 await until(async()=>await text('Synthetic native issue')&&await text('Synthetic exact issue body'),'actual created issue visible');
 await record(2,{issue:'https://'+GL+'/team/project/-/issues/300'});
 verifyIssueEvidence(checks,journal(),before,comparison.snapshot());return checks;
}
