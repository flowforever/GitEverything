import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {newExactHandle,exactSessionHandoffSurface,exactDetachedSurface,exactNewForeground,exactDetachedCandidate,expectedDockClosureError,expectedCloseClosureError,exactReturnedWindows,observeNativeDockReturn} from './e2e-native-forge-mr-detach.mjs';
test('native MR detach proof requires exact single new handle, no ambiguity',()=>{
 assert.equal(newExactHandle(['main'],['main','detached']),'detached');
 for(const h of [['main'],['other','detached'],['main','detached','foreign'],['main','main']])assert.equal(newExactHandle(['main'],h),null);
 const state={focused:true,title:true,branch:true,draft:'Native private MR handoff draft',dock:1,tabs:0,tabSelected:false};
 assert.equal(exactDetachedSurface(state,true),true);
 assert.equal(exactDetachedSurface({...state,title:true,nativeTitleExact:false,dock:0,tabs:1,tabSelected:true},false),true);
 for(const changed of [{focused:false},{title:false},{branch:false},{draft:''},{dock:0},{tabs:2}])assert.equal(exactDetachedSurface({...state,...changed},true),false);
});

test('detached foreground is a distinct same-process exact title XID, not just a new WebDriver handle',()=>{
 const main={win:'4194307',pid:'123'},detached={win:'6291457',pid:'123'};
 assert.equal(exactNewForeground(main,detached,'open · Synthetic change 4 #4 — GitEverything'),true);
 for(const [current,title] of [[main,'open · Synthetic change 4 #4 — GitEverything'],[{...detached,pid:'124'},'open · Synthetic change 4 #4 — GitEverything'],[detached,'Other window'],[detached,'Synthetic change 4'],[{...detached,win:'anything'},'open · Synthetic change 4 #4 — GitEverything']]){
  assert.equal(exactNewForeground(main,current,title),false);
 }
});

test('native OS activation target is one exact title distinct XID of the same isolated process',()=>{
 const main={win:'4194307',pid:'123'},target={win:'6291457',pid:'123',title:'open · Synthetic change 4 #4 — GitEverything',owned:true};
 assert.equal(exactDetachedCandidate(main,[{...main,title:'open · Synthetic change 4 #4 — GitEverything',owned:true},target]),target);
 for(const bad of [{...target,owned:false},{...target,pid:'321'},{...target,title:'Other window'},{...target,win:'bad'}])
  assert.equal(exactDetachedCandidate(main,[bad]),null);
 assert.throws(()=>exactDetachedCandidate(main,[target,{...target,win:'6291458'}]),/ambiguous/);
});

const mainWindow={win:'4194307',pid:'19652'},detached={win:'4195105',pid:'19652'};
const main='main',second='second',dock='button[aria-label="Move to Main Window"]';
const sourceError='Native WebDriver failed: /session/7c7efc6f-5a79-4757-83f5-bdc88d254525/element/node-24327D9C-BBCD-4B5F-8545-CF7A496A686E/click {"error":"no such window","message":""}';
const closureError=(cause=sourceError,selector=dock)=>new Error('Real Forge mr-detach click failed for '+selector+': '+cause,{cause:new Error(cause)});
test('only exact native click endpoint no-such-window is potentially expected',()=>{
 assert.equal(expectedDockClosureError(closureError()),true);
 for(const bad of [new Error(sourceError),closureError(sourceError.replace('/click','/text')),closureError(sourceError.replace('no such window','unknown error')),closureError(sourceError,'other button'),closureError(sourceError.replace('""','"unrelated"'))])assert.equal(expectedDockClosureError(bad),false);
});
test('one original same-owned visible native XID and genuine distinct closed XID',()=>{
 const row={...mainWindow,owned:true};
 assert.equal(exactReturnedWindows([row],mainWindow,detached),true);
 for(const rows of [[],[row,{...detached,owned:true}],[{...row,owned:false}],[{...row,win:'100'}],[{...row,pid:'999'}]])assert.equal(exactReturnedWindows(rows,mainWindow,detached),false);
});
function observerFixture({error=closureError(),handlesAfter=[main],windowsAfter=[{...mainWindow,owned:true}],foregroundAfter=mainWindow,surfaceAfter={focused:true,title:true,branch:true,draft:'Native private MR handoff draft',dock:0,tabs:1,tabSelected:true}}={}){
 let clicked=0,switched=0;
 return {args:{main,second,mainWindow,detached,
   click:async(using,selector)=>{assert.equal(using,'css selector');assert.equal(selector,dock);clicked++;if(error)throw error;},
   api:async(method,route,body)=>{
     if(method==='GET'&&route==='/window/handles')return clicked?handlesAfter:[main,second];
     if(method==='GET'&&route==='/window')return switched?main:second;
     assert.equal(method,'POST');assert.equal(route,'/window');assert.deepEqual(body,{handle:main});switched++;
   },
   until:async(fn)=>{assert.ok(await fn(),'exact return observation missing');},
   windows:()=>windowsAfter,foreground:()=>clicked?foregroundAfter:detached,surface:async()=>surfaceAfter
 },counts:()=>({clicked,switched})};
}
test('exact ambiguous click observes original main through single action; no reclick',async()=>{
 for(const [error,expected] of [[closureError(),'no-such-window-during-exact-click'],[null,'acknowledged']]){
  const fixture=observerFixture({error});
  assert.equal(await observeNativeDockReturn(fixture.args),expected);
  assert.deepEqual(fixture.counts(),{clicked:1,switched:1});
 }
});
test('failure cannot be accepted without exact original handle, native foreground, selected MR and draft',async()=>{
 for(const options of [
  {error:closureError(sourceError.replace('no such window','unknown error'))},
  {handlesAfter:[main,second]},{handlesAfter:['other']},
  {windowsAfter:[{...mainWindow,owned:false}]},{windowsAfter:[{...detached,owned:true}]},
  {foregroundAfter:detached},
  {surfaceAfter:{focused:true,title:true,branch:true,draft:'wrong',dock:0,tabs:1,tabSelected:true}},
  {surfaceAfter:{focused:true,title:true,branch:true,draft:'Native private MR handoff draft',dock:0,tabs:1,tabSelected:false}}
 ]){
  const fixture=observerFixture(options);
  await assert.rejects(observeNativeDockReturn(fixture.args));
  assert.equal(fixture.counts().clicked,1);
 }
});

test('authenticated #100 native click error raw replay, not a completed result',
 {skip:!process.env.GE_NATIVE_DETACH_R100_ZIP},()=>{
 const path=process.env.GE_NATIVE_DETACH_R100_ZIP;
 assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),'0aa928955b9e42319dc6e05ebef8c09ba4204ed7b27ea00435860951793387f7');
 const raw=JSON.parse(execFileSync('unzip',['-p',path,'forge-gui-evidence.json'],{encoding:'utf8'}));
 assert.equal(raw.sourceSha,'d560e431dd6d9bd633ea9fda1c1ff379865aa26d');
 assert.equal(raw.sourceTree,'3aa18e4f376f46d4fe613f0dd6bde4ac02972803');
 assert.equal(raw.outcome,'failed');assert.deepEqual(raw.checks,[]);
 assert.equal(raw.caseAdmitted,false);
 assert.equal(raw.error,closureError().message);
 assert.equal(expectedDockClosureError(new Error(raw.error,{cause:new Error(sourceError)})),true);
});

test("session handoff requires exact native window, one selected immutable path and original session",()=>{
 const witness={chatIdSha256:"a".repeat(64),threadSha256:"b".repeat(64),checkoutSha256:"c".repeat(64),turnSha256:"d".repeat(64),turns:1,readOnly:true};
 const state={focused:true,title:false,nativeTitleExact:true,branch:true,dock:1,tabs:0,tabSelected:false,selected:{paths:["src/edge/b.ts"],diff:true},session:witness};
 assert.ok(exactSessionHandoffSurface(state,true,witness,"src/edge/b.ts"));
 assert.ok(exactSessionHandoffSurface({...state,title:true,nativeTitleExact:false,dock:0,tabs:1,tabSelected:true},false,witness,"src/edge/b.ts"));
 for(const change of [{focused:false},{nativeTitleExact:false},{nativeTitleExact:false,title:true},{selected:{paths:["src/edge/a.ts"],diff:true}},{selected:{paths:["src/edge/b.ts","src/edge/a.ts"],diff:true}},{selected:{paths:["src/edge/b.ts"],diff:false}},{session:null},{session:{...witness,chatIdSha256:"e".repeat(64)}},{session:{...witness,threadSha256:"e".repeat(64)}},{session:{...witness,turns:2}},{session:{...witness,readOnly:false}},{dock:0},{tabSelected:true}])assert.equal(exactSessionHandoffSurface({...state,...change},true,witness,"src/edge/b.ts"),false);
});

test("affirmative close only accepts exact Close Window click ambiguity, not dock or other action",()=>{
 const close='//*[@role="dialog" or @role="alertdialog"]//button[normalize-space(.)="Close window"]';
 assert.ok(expectedCloseClosureError(closureError(sourceError,close)));
 for(const bad of [closureError(),closureError(sourceError,close.replace("Close window","Cancel")),closureError(sourceError.replace("/click","/text"),close),closureError(sourceError.replace("no such window","unknown error"),close)])assert.equal(expectedCloseClosureError(bad),false);
});
