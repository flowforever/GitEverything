import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {WATCH_MARKERS,watchUrl,readNativeWatches,verifyWatchResult} from './e2e-native-forge-watch-journey.mjs';
import {GL,startForgeFixture} from './e2e-native-forge-fixture.mjs';
import http from 'node:http';
test('exact private test-build saved Watch profile rejects duplicate, foreign and symlink',()=>{
  const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.'));const data=path.join(root,'data'),dir=path.join(data,'io.github.flowforever.giteverything.e2e'),file=path.join(dir,'settings.json');
  try{
    mkdirSync(data);assert.deepEqual(readNativeWatches(root),[]);
    mkdirSync(dir);assert.deepEqual(readNativeWatches(root),[]);
    const write=urls=>writeFileSync(file,JSON.stringify({settings:{myWorkWatchedMergeRequests:urls}}));
    write([watchUrl(4),watchUrl(264)]);assert.deepEqual(readNativeWatches(root),[watchUrl(4),watchUrl(264)]);
    for(const urls of [[watchUrl(4),watchUrl(4)],['https://other.test/team/project/-/merge_requests/4'],[watchUrl(272)]]){
      write(urls);assert.throws(()=>readNativeWatches(root));
    }
    rmSync(file);symlinkSync('/nonexistent',file);assert.throws(()=>readNativeWatches(root));
  }finally{rmSync(root,{recursive:true,force:true});}
});
test('candidate proof requires all exact UI observations, local Git and app-owned remote identity',()=>{
 const saves=[[],[watchUrl(4)],[watchUrl(4),watchUrl(264)],[watchUrl(4),watchUrl(264)],[watchUrl(264)]];
 const checks=WATCH_MARKERS.map((name,i)=>({name,result:'passed',saved:saves[i]}));
 const requests=[4,4,264,264,272].map(i=>({host:GL,method:'GET',path:'/api/v4/projects/team%2Fproject/merge_requests/'+i,processes:[{pid:1}]}));
 const git={head:'exact'};
 verifyWatchResult(checks,requests,git,git);
 for(const make of [r=>r.pop(),r=>r[0].processes=[],r=>r[0].host='other.test',r=>r[0].path='/api/v4/projects/team%2Fother/merge_requests/4',r=>r[0].method='PUT']){
   const mutated=structuredClone(requests);make(mutated);assert.throws(()=>verifyWatchResult(checks,mutated,git,git));
 }
 const bad=structuredClone(checks);bad[4].saved=[];assert.throws(()=>verifyWatchResult(bad,requests,git,git));
 assert.throws(()=>verifyWatchResult(checks,requests,git,{head:'changed'}));
});

test('actual synthetic provider fixture has exact Watch URL identity and open/merged/closed states',async()=>{
 const fixture=await startForgeFixture();
 try{
   for(const [iid,state] of [[4,'opened'],[264,'merged'],[272,'closed']]){
     const actual=await new Promise((resolve,reject)=>{
       const req=http.get({hostname:'127.0.0.1',port:fixture.port,path:'/api/v4/projects/team%2Fproject/merge_requests/'+iid,headers:{Host:GL,Authorization:'Bearer synthetic-e2e-token'}},res=>{
         let text='';res.on('data',d=>text+=d);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(text)}));
       });req.on('error',reject);
     });
     assert.equal(actual.status,200);assert.equal(actual.body.web_url,watchUrl(iid));assert.equal(actual.body.state,state);
     assert.equal(actual.body.title,'Synthetic change '+iid);
   }
 }finally{await fixture.close();}
});
