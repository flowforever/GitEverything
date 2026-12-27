import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CLIPBOARD_MARKERS,verifyClipboardProof} from './e2e-native-forge-clipboard-journey.mjs';
import {watchUrl} from './e2e-native-forge-watch-journey.mjs';
import {GL} from './e2e-native-forge-fixture.mjs';
const row=(id,outcome='normal')=>({host:GL,path:'/api/v4/projects/team%2Fproject/merge_requests/'+id,method:'GET',status:200,account:'fixture-user',stage:'released',outcome});
function fixture(){
 const saved=[[],...Array.from({length:6},()=>[watchUrl(4)])];
 const checks=CLIPBOARD_MARKERS.map((name,i)=>({name,result:'passed',saved:saved[i]}));
 const journal=[4,5,6,7,272].map(id=>row(id));
 journal.push(row(8,'missing-reviewers'),row(8,'missing-reviewers'));
 const held={...row(12),stage:'captured'};
 checks[4].observation={iid:8,outcome:'missing-reviewers',exactActive:true,noOffer:true,range:[5,7]};
 journal.push(row(12),row(8));
 checks[5].observation={a:12,b:8,heldBeforeB:true,aAbsent:true,bOffer:true,heldSnapshot:held,heldBeforeRelease:held,clipboardB:watchUrl(8),range:[7,9]};
 journal.push({host:GL,method:'GET',path:'/api/v4/user',account:'fixture-user',stage:'released',status:200},{host:GL,method:'GET',path:'/api/v4/user',account:'fixture-next',stage:'released',status:200});
 checks[6].observation={iid:12,oldAccount:'fixture-user',newAccount:'fixture-next',sameAccountOfferRetained:true,oldOfferRetired:true,authoredRow:{url:watchUrl(5),account:'fixture-next'},sameAccountRange:[9,10],range:[10,11]};
 return {checks,journal};
}
test('clipboard candidate guard exact explicit persistence, role/repeat identity and no remote write',()=>{
 const {checks,journal}=fixture();const git={head:'fixed'};
 verifyClipboardProof(checks,journal,git,git);
 for(const change of [v=>v.pop(),v=>v[0].host='other.test',v=>v[2].status=401,v=>v[1].path=v[0].path,v=>v[0].method='POST']){
  const v=structuredClone(journal);change(v);assert.throws(()=>verifyClipboardProof(checks,v,git,git));
 }
 const automatic=structuredClone(checks);automatic[0].saved=[watchUrl(4)];assert.throws(()=>verifyClipboardProof(automatic,journal,git,git));
 assert.throws(()=>verifyClipboardProof(checks,journal,git,{head:'changed'}));
});
test('native candidate guard rejects missing role proof, stale timing, crossed clipboard/account and foreign exact row',()=>{
 const {checks,journal}=fixture(),git={head:'fixed'};
 for(const mutate of [
  x=>x[4].observation.noOffer=false,x=>x[4].observation.range=[6,7],x=>x[5].observation.heldSnapshot={...x[5].observation.heldSnapshot,stage:'released'},
  x=>x[5].observation.heldBeforeRelease={...x[5].observation.heldBeforeRelease,account:'fixture-next'},
  x=>x[5].observation.clipboardB=watchUrl(12),x=>x[5].observation.aAbsent=false,x=>x[5].observation.range=[6,9],
  x=>x[6].observation.newAccount='fixture-user',x=>x[6].observation.oldOfferRetired=false,x=>x[6].observation.authoredRow.url=watchUrl(6),
  x=>x[6].observation.authoredRow.account='fixture-user',x=>x[6].observation.sameAccountOfferRetained=false,x=>x[6].observation.range=[8,10],x=>x[6].saved.push(watchUrl(12))
 ]){
  const v=structuredClone(checks);mutate(v);
  assert.throws(()=>verifyClipboardProof(v,journal,git,git));
 }
 for(const mutate of [
  j=>j[5].outcome='normal',j=>j[6].status=403,j=>[j[7],j[8]]=[j[8],j[7]],j=>j[8].account='fixture-next',j=>j[9].account='fixture-next',j=>j[10].account='fixture-user'
 ]){
  const v=structuredClone(journal);mutate(v);assert.throws(()=>verifyClipboardProof(checks,v,git,git));
 }
});

// As in the native GUI suite, the dependency-free generic runner may skip
// DOM guards; the actual workflow installs the exact lock and requires them.
import {CLIPBOARD_DOM,exactNextAuthoredAccount} from './e2e-native-forge-clipboard-journey.mjs';
let jsdomPath;
try{jsdomPath=import.meta.resolve('jsdom');}catch(error){if(process.env.GE_E2E_EXPECT_DEPS==='1'||error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
const JSDOM=jsdomPath?(await import(jsdomPath)).JSDOM:undefined;
test('exact read-only DOM guards reject same title other URL, hidden dialog, old account and ambiguous visible row',{skip:JSDOM?false:'installless guard'},()=>{
 const w=new JSDOM(`<div role="dialog"><input aria-label="Merge request URL"><div data-watch-preview>Synthetic change 8</div></div>
 <button data-my-work-url="${watchUrl(5)}"><span title="Author: fixture-next">@fixture-next</span>Synthetic change 5</button>`).window;
 const d=w.document.querySelector('[role=dialog]'),preview=d.querySelector('[data-watch-preview]'),input=d.querySelector('input'),row=w.document.querySelector('button'),author=row.querySelector('[title]');
 for(const x of [d,preview,row,author])x.getClientRects=()=>[{width:10,height:10}];
 d.innerText='You are not an author, assignee, or reviewer';preview.innerText='Synthetic change 8';input.value=watchUrl(8);row.innerText='Synthetic change 5 @fixture-next';
 const observe=(code,...args)=>new Function('document','args','return function(){'+code+'}.apply(null,args)')(w.document,args);
 assert.equal(observe(CLIPBOARD_DOM.offer,8,watchUrl(8)),true);
 input.value=watchUrl(12);assert.equal(observe(CLIPBOARD_DOM.offer,8,watchUrl(8)),false);input.value=watchUrl(8);
 d.hidden=true;assert.equal(observe(CLIPBOARD_DOM.offer,8,watchUrl(8)),false);d.hidden=false;
 assert.ok(exactNextAuthoredAccount(observe(CLIPBOARD_DOM.authored,watchUrl(5))));
 author.title='Author: fixture-user';assert.equal(exactNextAuthoredAccount(observe(CLIPBOARD_DOM.authored,watchUrl(5))),false);author.title='Author: fixture-next';
 row.dataset.myWorkUrl=watchUrl(6);assert.ok(!exactNextAuthoredAccount(observe(CLIPBOARD_DOM.authored,watchUrl(5))));row.dataset.myWorkUrl=watchUrl(5);
 const duplicate=row.cloneNode(true);duplicate.getClientRects=row.getClientRects;row.after(duplicate);
 assert.equal(observe(CLIPBOARD_DOM.authored,watchUrl(5)),null);
 duplicate.hidden=true;assert.ok(exactNextAuthoredAccount(observe(CLIPBOARD_DOM.authored,watchUrl(5))));
 w.close();
});
