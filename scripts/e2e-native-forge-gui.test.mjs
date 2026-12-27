import assert from 'node:assert/strict';
import {test} from 'node:test';
import {expectedAuthoredUrls,verifyRows,traceRowMatches} from './e2e-native-forge-gui.mjs';
import {GL,GH,startForgeFixture} from './e2e-native-forge-fixture.mjs';
import http from 'node:http';
test('exact four same-number host/repository identities and two per provider, not row count alone',()=>{
 const all=expectedAuthoredUrls();
 const rows=all.map((url,i)=>({url,id:'row'+i,visible:true,text:'Synthetic change 257 @fixture-user'}));
 verifyRows(rows);verifyRows(rows.filter(r=>r.url.includes(GH)),'github');verifyRows(rows.filter(r=>r.url.includes(GL)),'gitlab');
 for(const mutate of [r=>r.pop(),r=>r[1].url=r[0].url,r=>r[0].url=r[0].url.replace('257','258'),
    r=>r[0].url=r[0].url.replace('e2e.test','other.test'),r=>r[1].id=r[0].id,r=>r[0].visible=false,r=>r[0].text='fixture-other']){
  const r=structuredClone(rows);mutate(r);assert.throws(()=>verifyRows(r));
 }
 assert.throws(()=>verifyRows(rows,'github'));assert.throws(()=>expectedAuthoredUrls('unknown'));
});
test('actual process trace must bind exact CLI, app parent, UID, and both namespaces',()=>{
 const expected={netns:'net:[100]',mountns:'mnt:[101]',uid:1000,exe:'/opt/ge-e2e-forge-bin/gh',parentExe:'/tmp/ge-native-fixture/gitdesktop'};
 const row={...expected,parentNetns:expected.netns,pid:10,ppid:9};
 assert.equal(traceRowMatches(row,expected),true);
 for(const [key,value] of Object.entries({netns:'net:[200]',mountns:'mnt:[200]',uid:0,exe:'/usr/bin/gh',parentExe:'/usr/bin/node',parentNetns:'net:[200]',pid:0,ppid:0})){
   assert.equal(traceRowMatches({...row,[key]:value},expected),false,key);
 }
});
test('fixture observes only authenticated synthetic routes, no token/body in evidence',async()=>{
 const seen=[];const f=await startForgeFixture({observeRequest:r=>seen.push(r)});
 const request=token=>new Promise((resolve,reject)=>{
  const req=http.get({hostname:'127.0.0.1',port:f.port,path:'/api/v3/user',headers:{Host:GH,Authorization:'Bearer '+token}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});
  req.on('error',reject);
 });
 try{
   assert.equal(await request('not-a-token'),401);assert.equal(seen.length,0);
   assert.equal(await request('synthetic-e2e-token'),200);
   assert.deepEqual(seen,[{host:GH,method:'GET',path:'/api/v3/user'}]);
 }finally{await f.close();}
});

// The generic installless Node guard runs without dependencies. The E2E
// catalog and native fixture guard jobs install exact locked dependencies
// and require execution; a missing/broken installed dependency cannot pass.
let jsdomPath;
try {
  jsdomPath = import.meta.resolve("jsdom");
} catch (error) {
  if (process.env.GE_E2E_EXPECT_DEPS === "1" || error.code !== "ERR_MODULE_NOT_FOUND") throw error;
}
const JSDOM = jsdomPath ? (await import(jsdomPath)).JSDOM : undefined;
const domTest = (title, fn) => test(title, {skip: JSDOM ? false : "installless guard; E2E catalog enforces installed DOM tests"}, fn);
import { FORGE_GUI_DOM } from "./e2e-native-forge-gui.mjs";

domTest("exact native WebDriver wire predicates compile and observe quoted selectors without interpolation", () => {
 const window = new JSDOM(`
   <select aria-label="Work provider">
    <option value="all">All providers</option>
    <option value="github">GitHub</option>
    <option value="gitlab">GitLab</option>
   </select>
   <input data-work-filter value="Synthetic change 257">
   <button class="work-layout-toggle" data-layout="vertical"></button>
   <div aria-label="Personal merge request scope"></div>
 `, {runScripts:"outside-only"}).window;
 // Compile/evaluate the very wire script and args used by execute/sync.
 const dom=(script,args)=>window.Function(script)(...args);
 const d=FORGE_GUI_DOM;
 assert.equal(dom(d.present, [[d.provider,d.filter]]),true);
 assert.equal(dom(d.present, [[d.personalScope]]),true);
 assert.equal(dom(d.present, [[d.verticalLayout,d.personalScope]]),true);
 assert.equal(dom(d.present, [[d.horizontalLayout]]),false);
 assert.equal(dom(d.value,[d.provider,"all"]),true);
 assert.equal(dom(d.value,[d.provider,"github"]),false);
 assert.equal(dom(d.value,[d.filter,"Synthetic change 257"]),true);
 assert.equal(dom(d.value,[d.filter,"Synthetic change 258"]),false);
 // Negative: no stale/missing selector can be accepted; the old reported
 // wire payload was syntactically invalid even with the correct DOM present.
 window.document.querySelector(d.provider).remove();
 assert.equal(dom(d.present, [[d.provider,d.filter]]),false);
 assert.equal(dom(d.value,[d.provider,"all"]),false);
 assert.throws(()=>window.Function('return document.querySelector("select[aria-label="Work provider"]")'), /missing|Unexpected/);
 window.close();
});
