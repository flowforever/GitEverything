import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CLIPBOARD_MARKERS,verifyClipboardProof} from './e2e-native-forge-clipboard-journey.mjs';
import {watchUrl} from './e2e-native-forge-watch-journey.mjs';
import {GL} from './e2e-native-forge-fixture.mjs';
test('clipboard candidate proof exact explicit persistence, role and repeat identities; no remote write',()=>{
 const saved=[[],[watchUrl(4)],[watchUrl(4)],[watchUrl(4)]];
 const checks=CLIPBOARD_MARKERS.map((name,i)=>({name,result:'passed',saved:saved[i]}));
 const journal=[4,5,6,7,272].map(id=>({host:GL,path:'/api/v4/projects/team%2Fproject/merge_requests/'+id,method:'GET',status:200}));
 const git={head:'fixed'};
 verifyClipboardProof(checks,journal,git,git);
 for(const change of [v=>v.pop(),v=>v[0].host='other.test',v=>v[2].status=401,v=>v[1].path=v[0].path,v=>v[0].method='POST']){
  const v=structuredClone(journal);change(v);assert.throws(()=>verifyClipboardProof(checks,v,git,git));
 }
 const automatic=structuredClone(checks);automatic[0].saved=[watchUrl(4)];assert.throws(()=>verifyClipboardProof(automatic,journal,git,git));
 assert.throws(()=>verifyClipboardProof(checks,journal,git,{head:'changed'}));
});
