import assert from 'node:assert/strict';
import {test} from 'node:test';
import {GL,GH} from './e2e-native-forge-fixture.mjs';
import {QUEUE_MARKERS,queueUrls,verifyQueueRows,verifyQueueEvidence} from './e2e-native-forge-queues-journey.mjs';
test('native scope rows require exact same-number cross-host full repo identities',()=>{
 const r=queueUrls(257).map((url,i)=>({url,id:String(i),text:'Synthetic change 257',visible:true}));
 verifyQueueRows(r,257);
 for(const edit of [x=>x.pop(),x=>x[0].url=x[1].url,x=>x[0].visible=false,x=>x[0].text='Synthetic change 258',x=>x[0].id=x[1].id]){
   const x=structuredClone(r);edit(x);assert.throws(()=>verifyQueueRows(x,257));
 }
 assert.throws(()=>verifyQueueRows(r,257,[GL]));
});
test('queue evidence requires successful genuine provider role/status and continuation rather than row count alone',()=>{
 const journal=[];
 for(const h of [GL,GH])for(const [state,role] of [['opened','author'],['opened','assignee'],['opened','reviewer'],['merged','author'],['closed','author']])journal.push({host:h,method:h===GL?'GET':'POST',path:h===GL?'/api/v4/merge_requests':'/api/graphql',status:200,queue:{state,role,page:state==='opened'&&role==='author'?2:1,label:null}});
 journal.push({host:GL,method:'GET',path:'/api/v4/merge_requests',status:200,queue:{state:'opened',role:'all',page:1,label:'TeamFixture'}});
 const checks=QUEUE_MARKERS.map(name=>({name,result:'passed'}));
 verifyQueueEvidence(checks,journal);
 for(const mutate of [j=>j.pop(),j=>j[0].queue.page=1,j=>j[0].status=401,j=>j[5].host=GL,j=>j[1].queue.role='author',j=>j[2].method='PUT']){
  const v=structuredClone(journal);mutate(v);assert.throws(()=>verifyQueueEvidence(checks,v));
 }
 assert.throws(()=>verifyQueueEvidence(checks.slice(1),journal));
});
