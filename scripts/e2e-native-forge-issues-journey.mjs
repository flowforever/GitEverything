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
export async function runNativeIssuesJourney({dom,click,typeText,actualKey,until,screenshot,comparison,journal}){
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
 const openCreate=async()=>{
  await click('xpath',ISSUE_NEW_TRIGGER);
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
