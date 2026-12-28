// New REP007 anchor only: a previously selected explicit Review clone is
// consumed by the actual MR UI, across a real app-owned synthetic Forge
// account identity transition. Existing native menu tests prove selection,
// not consumption. No external network, real credentials, Git or Forge writes.
import assert from "node:assert/strict";
import path from "node:path";
import {lstatSync,realpathSync,readFileSync} from "node:fs";
import {GL} from "./e2e-native-forge-fixture.mjs";
import {MR_ID,openNativeMrFromWatch} from "./e2e-native-forge-mr-journey.mjs";
const ORIGIN=JSON.stringify([GL,"team/project"]);
const USER="/api/v4/user";
const SCENARIO="forge-gui-review-default-account";
export const MR4_URL="https://"+GL+"/team/project/-/merge_requests/4";
const NEXT5_URL="https://"+GL+"/team/project/-/merge_requests/5";

export function validateDefaultFixture(comparison){
  assert.equal(comparison.localMode,"ambiguous");
  assert.equal(comparison.extraRepos.length,1);
  assert.equal(comparison.extraLinked.length,1);
  const repos=[comparison.repo,...comparison.extraRepos];
  const linked=[comparison.linked,...comparison.extraLinked];
  assert.equal(new Set([...repos,...linked]).size,4);
  const snapshots=comparison.snapshot();
  for (const p of [...repos,...linked]){
    assert.ok(path.isAbsolute(p)&&p.startsWith(comparison.root+path.sep));
    const row=snapshots.filter(x=>x.dir===p);
    assert.equal(row.length,1);
    assert.equal(row[0].origin,"https://"+GL+"/team/project.git");
  }
  for(const p of linked){
    const row=snapshots.find(x=>x.dir===p);
    assert.equal(row.branch,comparison.sourceBranch);
    assert.equal(row.head,comparison.head);
    assert.ok(row.status.length>0);
  }
  assert.notEqual(snapshots.find(x=>x.dir===linked[0]).file,snapshots.find(x=>x.dir===linked[1]).file);
  return {repos,linked,expectedMain:repos[1],expectedLinked:linked[1],origin:ORIGIN};
}
export function exactExplicitDefault(recents,fixture){
  if(!Array.isArray(recents))return false;
  const selected=recents.filter(r=>r.reviewDefaultFor===fixture.origin);
  return selected.length===1&&selected[0].path===fixture.expectedMain&&fixture.repos.every(p=>recents.filter(r=>r.path===p&&r.reviewOrigin===fixture.origin).length===1);
}
export function exactOwnedRoute(menu,fixture){
  return menu?.visible===true&&menu?.mainCount===1&&menu?.linkedCount===1&&menu.mainPath===fixture.expectedMain&&menu.linkedPath===fixture.expectedLinked&&menu.sameMr===true;
}
export function verifyAccountDefaultReceipt(result,before,after,journal,cliTraces,fixture){
  assert.deepEqual(before,after,"no Git mutation across either account");
  assert.deepEqual(result.accounts,["fixture-user","fixture-next"]);
  assert.equal(result.accountUI.url,NEXT5_URL);
  assert.equal(result.accountUI.account,"fixture-next");
  assert.deepEqual(result.routes.map(x=>x.account),result.accounts);
  for(const r of result.routes){
    assert.ok(exactOwnedRoute(r.menu,fixture));
    assert.deepEqual(r.active,[JSON.stringify(["repository",fixture.expectedLinked])]);
  }
  assert.ok(Number.isInteger(result.switchAt)&&result.switchAt>=0&&result.switchAt<=journal.length);
  for(const [account,rows] of [["fixture-user",journal.slice(0,result.switchAt)],["fixture-next",journal.slice(result.switchAt)]]){
    assert.ok(rows.some(r=>r.host===GL&&r.method==="GET"&&r.path===USER&&r.account===account),"actual Forge account read");
    assert.ok(cliTraces.some(r=>r.host===GL&&r.method==="GET"&&r.path===USER&&r.account===account&&Array.isArray(r.processes)&&r.processes.length>0),"actual app-owned CLI account read");
  }
  assert.ok(journal.every(r=>r.method==="GET"||r.method==="POST"&&r.path==="/api/graphql"),"no remote writes");
}
// A Watch-opened MR returns to the Watched queue, which has no provider
// selector. Select the real personal queue before requiring its toolbar.
export const MINE_QUEUE_XPATH='//aside[@aria-label="Work queues"]//*[@role="tab" and .//span[@title="My Merge Requests" and normalize-space(.)="My Merge Requests"]]';
export const MINE_QUEUE_DOM=`const visible=n=>n.getClientRects().length>0&&!n.closest("[hidden]");
 const asides=[...document.querySelectorAll('aside[aria-label="Work queues"]')].filter(visible);
 const tabs=asides.length===1?[...asides[0].querySelectorAll('[role=tab]')].filter(visible):[];
 const matches=tabs.filter(t=>[...t.querySelectorAll('span[title="My Merge Requests"]')].filter(visible).some(n=>n.textContent.trim()==="My Merge Requests"));
 return {asideCount:asides.length,count:matches.length,selected:matches.length===1&&matches[0].getAttribute("aria-selected")==="true",focused:document.hasFocus(),enabled:matches.length===1&&!matches[0].disabled&&matches[0].getAttribute("aria-disabled")!=="true"};`;
export function validMineQueue(state,selected){
 return state?.asideCount===1&&state?.count===1&&state.focused===true&&state.enabled===true&&state.selected===selected;
}
const activeScript='return [...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.workTab)';
const menuScript=`const visible=n=>n.getClientRects().length>0&&!n.closest("[hidden]");
 const menus=[...document.querySelectorAll('[role=menu]')].filter(visible);
 const sameMr=[...document.querySelectorAll('[data-work-tab][aria-selected=true]')].filter(visible).every(n=>n.dataset.workTab===arguments[0])&&[...document.querySelectorAll('[data-work-tab][aria-selected=true]')].filter(visible).length===1;
 if(menus.length!==1)return {visible:false};
 const groups=[...menus[0].querySelectorAll('[role=group]')].filter(visible);
 const group=title=>groups.filter(g=>[...g.querySelectorAll('[data-slot=dropdown-menu-label]')].some(n=>n.innerText.trim().startsWith(title)));
 const mains=group("Main Worktree"),linked=group("MR Worktree");
 const paths=g=>g.length===1?[...g[0].querySelectorAll('p[title]')].filter(visible):[];
 const a=paths(mains),b=paths(linked);return {visible:true,sameMr,mainCount:a.length,linkedCount:b.length,mainPath:a[0]?.getAttribute("title"),linkedPath:b[0]?.getAttribute("title")};`;
export async function runNativeReviewDefaultAccount({root,comparison,dom,click,typeText,until,screenshot,guard,journal,controls,verifyAccountUI,verifyCliTraces,onRoute=()=>{}}){
  assert.equal(process.platform,"linux");
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
  assert.equal(process.env.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");
  assert.equal(process.env.GITHUB_EVENT_NAME,"workflow_dispatch");
  assert.equal(process.env.GE_NATIVE_SCENARIO,SCENARIO);
  assert.equal(root,realpathSync(process.env.GE_NATIVE_DIR));
  assert.equal(realpathSync(root),root);
  assert.ok(lstatSync(root).uid===process.getuid()&&(lstatSync(root).mode&0o077)===0);
  const f=validateDefaultFixture(comparison);
  for(const p of [...f.repos,...f.linked])assert.equal(realpathSync(p),p);
  const settingsPath=path.join(root,"data/io.github.flowforever.giteverything.e2e/settings.json");
  assert.equal(realpathSync(settingsPath),settingsPath);
  const readSettings=()=>JSON.parse(readFileSync(settingsPath,"utf8")).settings;
  assert.ok(exactExplicitDefault(readSettings().recentRepos,f),"exact pre-existing explicit Review default");
  const before=comparison.snapshot(),routes=[];
  const inspectAndOpen=async account=>{
    guard();
    await click("css selector",'button[aria-label="Open locally"]');
    const menu=await until(async()=>{const m=await dom(menuScript,[MR_ID]);return exactOwnedRoute(m,f)?m:false;},"actual exact default Review main and matching linked paths");
    await screenshot("review-default-"+account+"-menu.png");
    // Only the MR Worktree group, not the separate Main Worktree action.
    const xpath='//*[@role="menu"]//*[@role="group" and .//*[starts-with(normalize-space(.),"MR Worktree")]]//*[@role="menuitem" and normalize-space(.)="Open in GitEverything"]';
    await click("xpath",xpath);
    const selected=await until(async()=>{const a=await dom(activeScript);return JSON.stringify(a)===JSON.stringify([JSON.stringify(["repository",f.expectedLinked])])?a:false;},"actual default Review linked checkout selected");
    await screenshot("review-default-"+account+"-landing.png");
    assert.ok(exactExplicitDefault(readSettings().recentRepos,f),"default selection must not move across accounts");
    const route={account,menu,active:selected};routes.push(route);onRoute(structuredClone(route));guard();
  };
  try{
    await openNativeMrFromWatch({root,dom,click,typeText,until});
    await inspectAndOpen("fixture-user");
    const switchAt=journal().length;
    controls.setViewer("fixture-next");
    await click("css selector",'[data-work-tab="home"]');
    const accountUI=await verifyAccountUI();
    assert.deepEqual(accountUI,{url:NEXT5_URL,account:"fixture-next"});
    // The earlier MR tab remains available; selecting it is a real tab action.
    await click("css selector",'[data-work-tab='+JSON.stringify(MR_ID)+']');
    await until(async()=>JSON.stringify(await dom(activeScript))===JSON.stringify([MR_ID]),"exact existing MR after account transition");
    await inspectAndOpen("fixture-next");
    const after=comparison.snapshot(), result={accounts:["fixture-user","fixture-next"],switchAt,accountUI,routes};
    verifyAccountDefaultReceipt(result,before,after,journal(),verifyCliTraces(),f);
    return {result,before,after,fixture:f,checks:[{name:"actual MR default clone consumption across exact synthetic account identities",result:"passed"}]};
  } finally{controls.setViewer("fixture-user");}
}
