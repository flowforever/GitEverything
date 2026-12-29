import assert from 'node:assert/strict';
import {test} from 'node:test';
import {nativeSecurityCases,verifyPositive,verifyRefused,rejectCanary,unwrapNativeReply,loadedSnapshotMr} from './e2e-native-forge-snapshot-security.mjs';
const c={repo:'/fixture/root/repo',base:'a'.repeat(40),head:'b'.repeat(40),file:'fixture.txt',rawBase:'before\n',rawHead:'after\n'};
test('fixed native invalid comparison requests reject exact path/stale/repo/lens boundaries',()=>{
 const rows=nativeSecurityCases(c,'/fixture/foreign','/fixture/root/FixtureOutside/canary.txt');
 assert.deepEqual(rows.map(x=>x.label),['traversal','absolute','dot-segment','empty-segment','nul-path','stale-head','wrong-repository','wrong-lens']);
 assert.deepEqual(rows.filter(x=>x.metadata).map(x=>x.label),['stale-head']);
 assert.equal(rows[5].args.headSha,c.base);assert.equal(rows[6].args.repoPath,'/fixture/foreign');
 for(const {message} of rows){
  const r={ok:false,error:{kind:'invalidArgument',message:'invalid argument: '+message}};
  verifyRefused(r,message);
  for(const bad of [{...r,ok:true},{...r,value:{base64:'secret'}},{...r,error:{...r.error,kind:'timeout'}},{...r,error:{...r.error,message:'different'}}])assert.throws(()=>verifyRefused(bad,message));
 }
});
test('allowed exact comparison must have immutable base/head and expected actual bytes',()=>{
 const data=v=>({base64:Buffer.from(v).toString('base64'),size:Buffer.byteLength(v),tooLarge:false,mime:null});
 const r={ok:true,value:{baseSha:c.base,headSha:c.head,oldPath:c.file,newPath:c.file,before:data(c.rawBase),after:data(c.rawHead),patch:'@@ -1 +1 @@\n-before\n+after\n'}};
 verifyPositive(r,c);
 for(const change of [{headSha:c.base},{oldPath:'foreign.txt'},{after:data('wrong')},{after:{...data(c.rawHead),tooLarge:true}},{patch:'unrelated'}])assert.throws(()=>verifyPositive({ok:true,value:{...r.value,...change}},c));
});

test("untrusted raw/base64 sentinel and malformed refusal fail without revealing supplied payload",()=>{
 const canary="synthetic-canary-never-log",raw=Buffer.from("prefix:"+canary+":suffix"),encoded=raw.toString("base64"),encodedUrl=raw.toString("base64url");
 for(const row of [{error:canary},{error:"foreign "+encoded},{value:{base64:encodedUrl}},{[encoded]:true},{value:[{data:encoded}]}]){
  assert.throws(()=>rejectCanary(row,canary),e=>!e.message.includes(canary)&&!e.message.includes(encoded)&&!e.message.includes(encodedUrl));
 }
 rejectCanary({error:{kind:"invalidArgument",message:"known refusal"}},canary);
 const bad={ok:false,error:{kind:"foreign",message:canary}};
 assert.throws(()=>verifyRefused(bad,"exact"),e=>!e.message.includes(canary));
 const positive={ok:true,value:{before:{base64:encoded}}};
 assert.throws(()=>verifyPositive(positive,c),e=>!e.message.includes(canary)&&!e.message.includes(encoded));
});

test("native application refusal is not a WebDriver transport error and only exact envelope unwraps",()=>{
 const app={ok:false,error:{kind:"invalidArgument",message:"invalid argument: exact"}};
 const envelope={nativeReply:app};
 assert.equal(envelope.error,undefined);
 verifyRefused(unwrapNativeReply(envelope),"exact");
 for(const bad of [app,{...envelope,error:"transport"},{...envelope,extra:true},null,[]])assert.throws(()=>unwrapNativeReply(bad));
});

let JSDOM;
try{({JSDOM}=await import("jsdom"));}catch(error){if(process.env.GE_E2E_EXPECT_DEPS==="1"||error.code!=="ERR_MODULE_NOT_FOUND")throw error;}
test("native snapshot readiness excludes loading/inert/duplicate navigation and requires exact enabled Changes",{skip:!JSDOM},()=>{
 const fixture=html=>{const d=new JSDOM('<body><span>fixture/change-4</span>'+html+'</body>').window.document;
 Object.defineProperty(d.body,"innerText",{value:"fixture/change-4"});
 for(const n of d.querySelectorAll("*"))n.getClientRects=()=>[{}];return d;};
 const live='<nav aria-label="Review sections" data-review-keyboard><button data-review-section="files" aria-label="Changes (4)">Changes4</button></nav>';
 assert.equal(loadedSnapshotMr(fixture(live),"fixture/change-4"),true);
 for(const invalid of [
  '<nav aria-label="Review sections" data-review-loading-nav><button data-review-section="files" aria-label="Changes (4)">Changes4</button></nav>',
  live.replace("data-review-keyboard","data-review-keyboard data-review-loading-nav"),
  live.replace("data-review-keyboard","data-review-keyboard inert"),
  live.replace("data-review-keyboard","data-review-keyboard hidden"),
  live.replace("<button ","<button disabled "),
  live.replace("</nav>",'<button data-review-section="files" aria-label="Changes (4)">Changes4</button></nav>'),
  live.replace('data-review-section="files"','data-review-section="other"'),live.replace('aria-label="Changes (4)"','aria-label="ChangesOther"'),live+live])assert.equal(loadedSnapshotMr(fixture(invalid),"fixture/change-4"),false);
 assert.equal(loadedSnapshotMr(fixture(live),"foreign-branch"),false);
});
