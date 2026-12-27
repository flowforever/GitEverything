import assert from 'node:assert/strict';
import {test} from 'node:test';
import http from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {BRACKET_MARKER,BRACKET_DOM,BRACKET_PATH,bracketVisible,verifyBracketProof} from './e2e-native-forge-account-bracket.mjs';
import {GL} from './e2e-native-forge-fixture.mjs';
import {watchUrl} from './e2e-native-forge-watch-journey.mjs';
import {createSignedForgeGitFixture,startSignedForgeFixture} from './e2e-signed-forge-fixture.mjs';
import {accountBracketControlsFor} from './e2e-native-forge-preflight.mjs';
const request=(f,p)=>new Promise((resolve,reject)=>{
 const req=http.get({host:'127.0.0.1',port:f.port,path:p,headers:{Host:GL,Authorization:'Bearer synthetic-e2e-token'}},res=>{
  let b='';res.on('data',v=>b+=v);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(b)}));
 });req.on('error',reject);req.setTimeout(8000,()=>req.destroy(Error('fixture timeout')));
});
async function withFixture(fn){
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-bracket-test-')),comparison=createSignedForgeGitFixture(root);
 let fixture;
 try{fixture=await startSignedForgeFixture({git:comparison});return await fn(fixture,comparison);}
 finally{if(fixture)await fixture.close();comparison.close();rmSync(root,{recursive:true,force:true});}
}
const exact=BRACKET_PATH+'?with_labels_details=true';
test('real private HTTP fixture brackets exact second Watch detail between different authenticated identities',async()=>withFixture(async(f,g)=>{
 const before=g.snapshot(),remote=f.syntheticState();
 assert.equal(accountBracketControlsFor('forge-gui-clipboard',undefined,g,f),undefined);
 for(const [scenario,flag] of [['forge-gui-watch','1'],['forge-gui-clipboard','0'],['forge-gui-clipboard','true']])assert.throws(()=>accountBracketControlsFor(scenario,flag,g,f));
 const c=accountBracketControlsFor('forge-gui-clipboard','1',g,f);
 assert.throws(()=>c.setViewer('real-user'));const held=c.hold();assert.throws(()=>c.hold());
 assert.equal((await request(f,BRACKET_PATH)).status,200);
 assert.equal((await request(f,BRACKET_PATH+'?with_labels_details=false')).status,200);
 assert.equal((await request(f,exact)).status,200);
 const old=await request(f,'/api/v4/user');assert.equal(old.body.username,'fixture-user');assert.equal(old.body.id,1);
 const pending=request(f,exact);await held.captured;
 const o=held.observation();assert.ok(o.firstIndex<o.beforeIndex&&o.beforeIndex<o.detailIndex);
 assert.equal(o.first.watchDetailSequence,1);assert.equal(o.detail.watchDetailSequence,2);
 assert.equal(o.detail.stage,'captured');assert.equal(o.before.account,'fixture-user');
 assert.throws(()=>held.release());
 c.setViewer('fixture-next');assert.deepEqual(held.observation(),o);
 held.release();assert.equal((await pending).status,200);
 const next=await request(f,'/api/v4/user');assert.equal(next.status,200);assert.equal(next.body.username,'fixture-next');assert.equal(next.body.id,2);
 const j=f.journal();assert.deepEqual(j.filter(x=>x.watchDetailSequence!==undefined).map(x=>[x.watchDetailSequence,x.stage,x.account]),[[1,'released','fixture-user'],[2,'released','fixture-user']]);
 assert.deepEqual(j[o.detailIndex],{...o.detail,stage:'released'});
 assert.equal(j.at(-1).account,'fixture-next');assert.deepEqual(g.snapshot(),before);assert.deepEqual(f.syntheticState(),remote);
}));
test('fixture refuses missing authenticated pre-bracket read and abort refuses successful held reply',async()=>{
 await withFixture(async(f,g)=>{
  const c=accountBracketControlsFor('forge-gui-clipboard','1',g,f),held=c.hold();
  assert.equal((await request(f,exact)).status,200);
  assert.equal((await request(f,exact)).status,500,'without old identity surrounding second query there is no proof');
  assert.throws(()=>held.release());held.abort();
 });
 await withFixture(async(f,g)=>{
  const c=accountBracketControlsFor('forge-gui-clipboard','1',g,f),held=c.hold();
  assert.equal((await request(f,exact)).status,200);await request(f,'/api/v4/user');
  const pending=request(f,exact);await held.captured;
  held.abort();assert.equal((await pending).status,503);
 });
});
function specimen(){
 const detail=watchDetailSequence=>({host:GL,method:'GET',path:BRACKET_PATH,account:'fixture-user',stage:'released',outcome:'normal',status:200,watchDetailSequence});
 const user=account=>({host:GL,method:'GET',path:'/api/v4/user',account,stage:'released',status:200});
 const j=[detail(1),user('fixture-user'),detail(2),user('fixture-next')];
 const held={...j[2],stage:'captured'};
 const check={name:BRACKET_MARKER,result:'passed',saved:[],observation:{iid:16,clipboard:watchUrl(16),originalAccount:'fixture-user',finalAccount:'fixture-next',range:[0,4],order:{firstIndex:0,beforeIndex:1,detailIndex:2,releaseBoundary:3,afterIndex:3},first:j[0],before:j[1],heldBeforeSwitch:held,heldAfterSwitch:held,after:j[3],foregroundUnchanged:true,noProposal:true,sameMrActive:true,heldSamples:2,completedSamples:15,completedTitle:'Synthetic change 16'}};
 return {j,check,before:{head:'exact'}};
}
test('strict fixture proof guards reject missing/early/wrong account, non-held detail, extra Watch, changed focus and Git writes',()=>{
 const {j,check,before}=specimen();
 verifyBracketProof(check,j,before,before);
 for(const mutate of [
  x=>x.saved.push(watchUrl(16)),x=>x.observation.order.beforeIndex=2,x=>x.observation.order.afterIndex=2,
  x=>x.observation.order.releaseBoundary=4,x=>x.observation.finalAccount='fixture-user',
  x=>x.observation.heldBeforeSwitch={...x.observation.heldBeforeSwitch,stage:'released'},
  x=>x.observation.heldAfterSwitch={...x.observation.heldAfterSwitch,account:'fixture-next'},
  x=>x.observation.clipboard=watchUrl(12),x=>x.observation.foregroundUnchanged=false,x=>x.observation.noProposal=false,
  x=>x.observation.sameMrActive=false,x=>x.observation.completedSamples=1,x=>x.observation.completedTitle='Synthetic change 12',
 ]){
  const x=structuredClone(check);mutate(x);assert.throws(()=>verifyBracketProof(x,j,before,before));
 }
 for(const mutate of [
  x=>x[1].account='fixture-next',x=>x[3].account='fixture-user',x=>x[3].status=403,x=>x[2].path=BRACKET_PATH+'/other',x=>x[2].watchDetailSequence=3,
  x=>x.push({host:GL,method:'POST',path:'/api/v4/projects/team%2Fproject/merge_requests/16/notes'})
 ]){
  const x=structuredClone(j);mutate(x);assert.throws(()=>verifyBracketProof(check,x,before,before));
 }
 assert.throws(()=>verifyBracketProof(check,j,before,{head:'changed'}));
});
let jsdomPath;
try{jsdomPath=import.meta.resolve('jsdom');}catch(error){if(process.env.GE_E2E_EXPECT_DEPS==='1'||error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
const JSDOM=jsdomPath?(await import(jsdomPath)).JSDOM:undefined;
test('read-only DOM oracle distinguishes exact active focused MR, title, hidden and actual dialog',{skip:JSDOM?false:'installless guard'},()=>{
 const w=new JSDOM('<button data-work-tab aria-selected="true"></button><h2 class="review-workbench-title">Synthetic change 16</h2>').window;
 const tab=w.document.querySelector('button'),title=w.document.querySelector('h2');
 const key=JSON.stringify([GL,'team/project',16]);tab.dataset.workTab=key;
 tab.getClientRects=title.getClientRects=()=>[{width:10,height:10}];title.innerText='Synthetic change 16';w.document.hasFocus=()=>true;
 const snapshot=()=>new Function('document','key','return function(){'+BRACKET_DOM+'}.call(null,key)')(w.document,key);
 assert.ok(bracketVisible(snapshot(),true));
 title.innerText='Synthetic change 12';assert.equal(bracketVisible(snapshot(),true),false);
 title.innerText='Synthetic change 16';tab.dataset.workTab='other';assert.equal(bracketVisible(snapshot(),true),false);tab.dataset.workTab=key;
 const dialog=w.document.createElement('div');dialog.setAttribute('role','dialog');dialog.getClientRects=()=>[{width:10,height:10}];w.document.body.append(dialog);
 assert.equal(bracketVisible(snapshot(),true),false);dialog.hidden=true;assert.ok(bracketVisible(snapshot(),true));
 w.document.hasFocus=()=>false;assert.equal(bracketVisible(snapshot(),true),false);w.close();
});
