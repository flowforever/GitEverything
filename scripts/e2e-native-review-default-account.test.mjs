import test from "node:test";
import assert from "node:assert/strict";
import {validateDefaultFixture,exactExplicitDefault,exactOwnedRoute,verifyAccountDefaultReceipt} from "./e2e-native-review-default-account.mjs";
const root="/tmp/owned/signed-forge-abc",origin="https://gitlab.e2e.test/team/project.git",head="a".repeat(40),sourceBranch="fixture/change-4";
const paths=["Alpha","Beta","Alpha-linked","Beta-linked"].map(x=>root+"/"+x);
const snap=paths.map((dir,i)=>({dir,origin,head,branch:i>=2?sourceBranch:"main",status:i>=2?" M file\n":"",file:String(i)}));
const fixture=validateDefaultFixture({root,repo:paths[0],extraRepos:[paths[1]],linked:paths[2],extraLinked:[paths[3]],localMode:"ambiguous",sourceBranch,head,snapshot:()=>snap});
const recents=fixture.repos.map(p=>({path:p,reviewOrigin:fixture.origin,...(p===fixture.expectedMain?{reviewDefaultFor:fixture.origin}:{})}));
const menu={visible:true,mainCount:1,linkedCount:1,mainPath:fixture.expectedMain,linkedPath:fixture.expectedLinked,sameMr:true};
const accountUI={url:"https://gitlab.e2e.test/team/project/-/merge_requests/5",account:"fixture-next"};
const accounts=["fixture-user","fixture-next"];
const routes=accounts.map(account=>({account,menu:{...menu},active:[JSON.stringify(["repository",fixture.expectedLinked])]}));
const journal=accounts.map(account=>({host:"gitlab.e2e.test",method:"GET",path:"/api/v4/user",account}));
const traces=journal.map(r=>({...r,processes:[{pid:77}]}));
const result={accounts,switchAt:1,accountUI,routes};
test("requires unique actual selected clone identity, exact linked route, two account reads and no changes",()=>{
 assert.ok(exactExplicitDefault(recents,fixture));
 assert.ok(exactOwnedRoute(menu,fixture));
 verifyAccountDefaultReceipt(result,snap,snap,journal,traces,fixture);
});
test("rejects default duplicate/wrong route, account aliasing, missing CLI and mutations",()=>{
 assert.equal(exactExplicitDefault([...recents,{...recents[1]}],fixture),false);
 assert.equal(exactOwnedRoute({...menu,linkedPath:paths[2]},fixture),false);
 for(const mutate of [
 x=>x.routes[1].active=[JSON.stringify(["repository",paths[2]])],
 x=>x.routes[0].menu.sameMr=false,
 x=>x.switchAt=0,
 x=>x.accounts[1]="fixture-user",
 x=>x.accountUI.account="fixture-user"
 ]){const x=structuredClone(result);mutate(x);assert.throws(()=>verifyAccountDefaultReceipt(x,snap,snap,journal,traces,fixture));}
 assert.throws(()=>verifyAccountDefaultReceipt(result,snap,[...snap,{file:"changed"}],journal,traces,fixture));
 assert.throws(()=>verifyAccountDefaultReceipt(result,snap,snap,journal,traces.slice(0,1),fixture));
 assert.throws(()=>verifyAccountDefaultReceipt(result,snap,snap,[...journal,{method:"POST",path:"/bad"}],traces,fixture));
});

test("new account control is scoped only to ambiguous REP007 fixture and exact synthetic viewers",async()=>{
 const {reviewDefaultControlsFor}=await import("./e2e-native-forge-preflight.mjs");
 const viewers=[], backend={setViewer:v=>viewers.push(v)};
 assert.equal(reviewDefaultControlsFor("forge-gui-clipboard",{localMode:"ambiguous"},backend),undefined);
 assert.throws(()=>reviewDefaultControlsFor("forge-gui-review-default-account",{localMode:"unique"},backend));
 const control=reviewDefaultControlsFor("forge-gui-review-default-account",{localMode:"ambiguous"},backend);
 assert.throws(()=>control.setViewer("external-account"));
 control.setViewer("fixture-next");control.setViewer("fixture-user");
 assert.deepEqual(viewers,["fixture-next","fixture-user"]);
});
