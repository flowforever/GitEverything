// Actual native My Work scope/status/facets across genuine synthetic providers.
import assert from 'node:assert/strict';
import {GL,GH} from './e2e-native-forge-fixture.mjs';
export const QUEUE_MARKERS=[
 'actual native open authored cross-provider pagination exact identities',
 'actual native assigned and reviewing role scopes exact identities',
 'actual native merged and closed authored status exact rows',
 'actual native author and label facets preserve exact identities',
 'actual native GitLab Team label queue excludes GitHub'
];
export function queueUrls(iid,hosts=[GH,GL]){
 return hosts.flatMap(host=>['team/project','team/other'].map(repo=>'https://'+host+'/'+repo+(host===GL?'/-/merge_requests/':'/pull/')+iid)).sort();
}
export function verifyQueueRows(rows,iid,hosts=[GH,GL]){
 assert.deepEqual(rows.map(r=>r.url).sort(),queueUrls(iid,hosts));
 assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
 assert.ok(rows.every(r=>r.visible&&r.text.includes('Synthetic change '+iid)));
}
export function verifyQueueEvidence(checks,journal){
 assert.deepEqual(checks.map(x=>x.name),QUEUE_MARKERS);assert.ok(checks.every(x=>x.result==='passed'));
 for(const host of [GL,GH]){
  for(const [state,role] of [['opened','author'],['opened','assignee'],['opened','reviewer'],['merged','author'],['closed','author']]){
   assert.ok(journal.some(r=>r.host===host&&r.queue?.state===state&&r.queue.role===role&&r.status===200),'missing exact provider scope '+host+state+role);
  }
  assert.ok(journal.some(r=>r.host===host&&r.queue?.state==='opened'&&r.queue.role==='author'&&r.queue.page>=2&&r.status===200),'missing genuine subsequent authored provider page '+host);
 }
 assert.ok(journal.some(r=>r.host===GL&&r.queue?.label==='TeamFixture'&&r.status===200),'missing genuine Team labeled provider request');
 assert.ok(journal.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
}
export async function runNativeQueuesJourney({dom,click,typeText,until,screenshot,journal}){
 const checks=[];
 const scope='[aria-label="Personal merge request scope"]';
 const rows=()=>dom('return [...document.querySelectorAll("[data-my-work-url]")].map(n=>({url:n.dataset.myWorkUrl,id:n.id,visible:!!n.getClientRects().length,text:n.innerText}));');
 const exact=async(iid,hosts)=>until(async()=>{const r=await rows();verifyQueueRows(r,iid,hosts);return r;},'exact row set '+iid);
 const field='[data-work-filter]';
 const query=async iid=>{await click('css selector',field);await typeText('Synthetic change '+iid);await until(()=>dom('return document.querySelector(arguments[0])?.value===arguments[1];',[field,'Synthetic change '+iid]),'actual native search value');};
 const selectScope=async label=>{
  await click('xpath','//*[@aria-label="Personal merge request scope"]//button[normalize-space(.)='+JSON.stringify(label)+']');
  await until(()=>dom('const group=document.querySelector(arguments[0]);return [...(group?.querySelectorAll("button[aria-pressed=true]")??[])].map(n=>n.textContent.trim()).join()===arguments[1];',[scope,label]),'exact scope pressed '+label);
 };
 const selectStatus=async state=>{
  await click('xpath','//*[@aria-label="MR status"]//button[normalize-space(.)='+JSON.stringify(state)+']');
  await until(()=>dom('return [...document.querySelectorAll(arguments[0])].some(n=>n.textContent.trim()===arguments[1]&&(n.getAttribute("aria-pressed")==="true"||n.getAttribute("data-state")==="on"||n.getAttribute("aria-checked")==="true"));',['[aria-label="MR status"] button',state]),'exact status selected '+state);
 };
 const record=async(index,observations)=>{await screenshot('forge-queues-'+(index+1)+'.png');checks.push({name:QUEUE_MARKERS[index],result:'passed',observations});};
 if(!await dom('return !!document.querySelector(arguments[0]);',[scope])){
   await click('css selector','button.work-layout-toggle[data-layout="horizontal"]');
   await until(()=>dom('return !!document.querySelector(arguments[0]);',[scope]),'real vertical Work overview');
 }
 await selectScope('My MRs');await query(257);await record(0,await exact(257));
 await selectScope('Assigned to me');await query(258);const assigned=await exact(258);
 await selectScope('Reviewing');await query(259);const reviewing=await exact(259);await record(1,{assigned,reviewing});
 await selectScope('My MRs');await selectStatus('Merged');await query(261);const merged=await exact(261);
 await selectStatus('Closed');await query(273);const closed=await exact(273);await record(2,{merged,closed});
 await selectStatus('Open');await query(257);
 // The actual hosted 1280x800 Vertical workspace clipped Label offscreen.
 // Compact is an existing user layout, with the same overview and enough
 // horizontal space. Keep the exact already selected scope and search.
 const vertical='button.work-layout-toggle[data-layout="vertical"]',compact='button.work-layout-toggle[data-layout="compact"]';
 const visible=selector=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length===1;',[selector]);
 if(await visible(vertical)){
   await click('css selector',vertical);
   await until(()=>visible(compact),'actual compact workspace for native facets');
 }
 await until(()=>dom('const g=document.querySelector(arguments[0]);return [...(g?.querySelectorAll("button[aria-pressed=true]")??[])].map(n=>n.textContent.trim()).join()==="My MRs"&&document.querySelector(arguments[1])?.value==="Synthetic change 257";',[scope,field]),'actual authored scope and query retained on compact switch');
 await exact(257);
 const facet=async(name,value)=>{await click('css selector','[aria-label='+JSON.stringify('Filter by '+name)+']');await click('xpath','//*[@role="option" and normalize-space(.)='+JSON.stringify(value)+']');};
 await facet('author','@fixture-user');const filteredAuthor=await exact(257);
 await facet('label','Synthetic');const filteredLabel=await exact(257);await record(3,{filteredAuthor,filteredLabel});
 await facet('author','All authors');await facet('label','All labels');
 await selectScope('Team');await query(4);await record(4,await exact(4,[GL]));
 verifyQueueEvidence(checks,journal());
 return checks;
}
