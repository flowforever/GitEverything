import assert from 'node:assert/strict';
import {test} from 'node:test';
import http from 'node:http';
import https from 'node:https';
import {createFixtureTls} from './e2e-native-forge-tls.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {GL,GH} from './e2e-native-forge-fixture.mjs';
import {edgeMrChanges,edgeMrFileContents,EDGE_MR,nativeEdgeSnapshot} from './e2e-native-mr-edge.mjs';
import {createSignedForgeGitFixture,startSignedForgeFixture} from './e2e-signed-forge-fixture.mjs';
const root='/api/v4/projects/team%2Fproject',mr=n=>root+'/merge_requests/'+n+'?with_labels_details=true';
function req(f,p,{host=GL,token='Bearer synthetic-e2e-token',method='GET',body}={}){
  return new Promise((resolve,reject)=>{
    const q=http.request({host:'127.0.0.1',port:f.port,path:p,method,headers:{Host:host,Authorization:token,'Content-Type':'application/json'}},res=>{
      let v='';res.on('data',x=>v+=x);res.on('end',()=>resolve({status:res.statusCode,body:res.headers['content-type']?.startsWith('text/plain')?v:JSON.parse(v),headers:res.headers}));
    });q.on('error',reject);q.setTimeout(8000,()=>q.destroy(Error('fixture timeout')));q.end(body?JSON.stringify(body):undefined);
  });
}
async function withFixture(body){
  const parent=mkdtempSync(path.join(os.tmpdir(),'signed-forge-test-')),git=createSignedForgeGitFixture(parent);let f;
  try{f=await startSignedForgeFixture({git});return await body(f,git);}
  finally{if(f)await f.close();git.close();rmSync(parent,{recursive:true,force:true});}
}
test('real local Git exact object identity matches list, details, remote diff, raw files and independent dirty layers',async()=>withFixture(async(f,g)=>{
  const before=g.snapshot();
  assert.equal(before[0].status,'');assert.equal(before[1].status,'MM fixture.txt\n');
  const detail=(await req(f,mr(4))).body;
  assert.equal(detail.iid,4);assert.equal(detail.source_branch,g.sourceBranch);assert.deepEqual(detail.diff_refs,{base_sha:g.base,start_sha:g.base,head_sha:g.head});assert.equal(detail.sha,g.head);
  const list=(await req(f,root+'/merge_requests?state=opened&page=1')).body;assert.deepEqual(list.find(r=>r.iid===4).diff_refs,detail.diff_refs);
  const changes=(await req(f,root+'/merge_requests/4/changes')).body;assert.deepEqual(changes.diff_refs,detail.diff_refs);assert.equal(changes.changes[0].diff,g.hunk);
  const commits=(await req(f,root+'/merge_requests/4/commits')).body;assert.equal(commits[0].id,g.head);
  for(const [sha,value] of [[g.base,'before\n'],[g.head,'after\n']])assert.deepEqual((await req(f,root+'/repository/files/fixture.txt/raw?ref='+sha)).body,value);
  assert.equal((await req(f,root+'/repository/files/fixture.txt/raw?ref='+('f'.repeat(40)))).status,404);
  assert.equal((await req(f,root+'/repository/commits/'+g.head+'/diff?per_page=100')).body[0].diff,g.hunk);
  assert.deepEqual(g.snapshot(),before); // no local staged/unstaged or remote comparison changes
}));
test('actual HTTP two-provider identity, exact paging and account roles',async()=>withFixture(async(f)=>{
  const pages=await Promise.all([1,2,3].map(page=>req(f,root+'/merge_requests?state=opened&page='+page)));
  assert.deepEqual(pages.map(p=>p.body.length),[100,100,60]);
  assert.equal(new Set(pages.flatMap(p=>p.body.map(r=>r.url))).size,260);
  const a=(await req(f,'/api/v4/user')).body;assert.equal(a.id,1);
  assert.equal((await req(f,mr(1))).body.author.id,1);assert.equal((await req(f,mr(2))).body.assignees[0].id,1);assert.equal((await req(f,mr(3))).body.reviewers[0].id,1);
  f.setViewer('fixture-next');assert.equal((await req(f,'/api/v4/user')).body.id,2);
  assert.equal((await req(f,'/api/v3/user',{host:GH})).body.id,2);
  const g=(await req(f,'/api/graphql',{host:GH,method:'POST',body:{query:'query { search(query:$q) {} }',variables:{q:'is:pr is:open author:fixture-next sort:updated-desc'}}})).body;
  assert.equal(g.data.search.nodes.length,100);assert.ok(g.data.search.nodes.every(row=>row.author.id===2));
  assert.equal(new Set(g.data.search.nodes.map(row=>row.url)).size,100);
}));
test('actual held watch qualification A/B, account switch, missing roles and closed revalidation', {timeout:12000}, async()=>withFixture(async(f)=>{
  assert.equal((await req(f,'/api/v4/user')).body.id,1);
  const hold=f.holdMr(4),a=req(f,mr(4));await hold.captured;
  f.setViewer('fixture-next');assert.equal((await req(f,mr(8))).body.iid,8);hold.release();assert.equal((await a).body.iid,4);
  assert.equal((await req(f,'/api/v4/user')).body.id,2);
  assert.equal(f.journal().find(row=>row.path.endsWith('/4')).account,'fixture-user');
  f.setMrOutcome(4,'missing-reviewers');assert.ok(!Object.hasOwn((await req(f,mr(4))).body,'reviewers'));
  f.setMrOutcome(4,'invalid-assignee');assert.ok(!Object.hasOwn((await req(f,mr(4))).body.assignees[0],'id'));
  f.setMrOutcome(4,'participant');assert.equal((await req(f,mr(4))).body.reviewers[0].id,2);
  f.setMrOutcome(4,'closed');assert.equal((await req(f,mr(4))).body.state,'closed');
  f.setMrOutcome(4,'merged');assert.equal((await req(f,mr(4))).body.state,'merged');
  f.setMrOutcome(4,'unavailable');assert.equal((await req(f,mr(4))).status,503);
  f.setMrOutcome(4,'normal');assert.equal((await req(f,mr(4))).body.state,'opened');
}));
test('authority, credentials, arbitrary mutation, arbitrary read and private standard port fail closed',async()=>withFixture(async(f,g)=>{
  assert.equal((await req(f,mr(4),{host:'github.com'})).status,421);
  assert.equal((await req(f,mr(4),{token:'unknown'})).status,401);
  assert.equal((await req(f,mr(4),{method:'PUT',body:{state_event:'merge'}})).status,404);
  assert.equal((await req(f,'/api/v4/projects/actual%2Frepo/merge_requests/4')).status,404);
  assert.throws(()=>f.setViewer('actual-user'));
  assert.throws(()=>f.setMrOutcome(999,'closed'));
  await assert.rejects(startSignedForgeFixture({git:g,port:443}),/isolated runner/);
  assert.doesNotMatch(JSON.stringify(f.journal()),/synthetic-e2e-token/);
}));
test('normal synthetic auth negotiation routes and scopes are read-only',async()=>withFixture(async(f)=>{
 // gh v2.94.0 auth login: GetScopes GETs RESTPrefix, then
 // GetCurrentLogin posts the exact named GraphQL viewer operation.
 const scopes=await req(f,'/api/v3/',{host:GH,token:'token synthetic-e2e-token'});
 assert.equal(scopes.status,200);assert.equal(scopes.headers['x-oauth-scopes'],'repo, read:org, gist');
 assert.equal(scopes.body.current_user_url,'https://'+GH+'/api/v3/user');
 assert.notEqual((await req(f,'/api/v3/?unexpected=1',{host:GH})).status,200);
 assert.notEqual((await req(f,'/api/v3/',{host:GL})).status,200);
 assert.equal((await req(f,'/api/v3/',{host:GH,token:'token incorrect'})).status,401);
 assert.equal((await req(f,'/api/v3/',{host:GH,method:'POST',body:{}})).status,404);
 const user=await req(f,'/api/v3/user',{host:GH});
 assert.equal(user.body.login,'fixture-user');assert.equal(user.headers['x-oauth-scopes'],'repo, read:org, gist');
 const viewer=await req(f,'/api/graphql',{host:GH,method:'POST',body:{query:'query UserCurrent{viewer{login}}'}});
 assert.equal(viewer.body.data.viewer.login,'fixture-user');
 assert.equal((await req(f,'/api/v4/version')).body.revision,'synthetic');
 const denied=await req(f,'/api/graphql',{host:GH,method:'POST',body:{query:'mutation { viewer { login } }'}});
 assert.notEqual(denied.status,200);
}));
test('opt-in actual stateful synthetic Todo, notes, approvals, exact revision and refusal',async()=>{
 const parent=mkdtempSync(path.join(os.tmpdir(),'signed-forge-write-test-')),g=createSignedForgeGitFixture(parent);
 let f;
 try{
  f=await startSignedForgeFixture({git:g,allowSyntheticWrites:true});const before=g.snapshot();
  const todos='/api/v4/todos?state=pending&per_page=100&page=1';
  assert.deepEqual((await req(f,todos)).body.map(x=>x.id),[1004,1008]);
  assert.equal((await req(f,'/api/v4/todos/1004/mark_as_done',{method:'POST'})).body.state,'done');
  assert.deepEqual((await req(f,todos)).body.map(x=>x.id),[1008]);
  f.setViewer('fixture-next');assert.deepEqual((await req(f,todos)).body.map(x=>x.id),[1004,1008]);f.setViewer('fixture-user');
  const note=root+'/merge_requests/4/notes';
  assert.equal((await req(f,note,{method:'POST',body:{body:'arbitrary text'}})).status,400);
  assert.ok(!(await req(f,note)).body.some(x=>x.id===9001));
  const posted=await req(f,note,{method:'POST',body:{body:'Synthetic signed review note'}});
  assert.equal(posted.status,201);assert.equal(posted.body.id,9001);
  assert.equal((await req(f,note+'/9001',{method:'PUT',body:{body:'Synthetic signed review note edited'}})).body.body,'Synthetic signed review note edited');
  assert.equal((await req(f,note)).body.find(x=>x.id===9001).body,'Synthetic signed review note edited');
  const approve=root+'/merge_requests/4/approve',unapprove=root+'/merge_requests/4/unapprove',approval=root+'/merge_requests/4/approvals';
  assert.equal((await req(f,approve,{method:'POST'})).status,200);
  assert.equal((await req(f,approval)).body.user_has_approved,true);
  assert.equal((await req(f,unapprove,{method:'POST'})).status,200);
  assert.equal((await req(f,approval)).body.user_has_approved,false);
  const merge=root+'/merge_requests/4/merge',fields={sha:'f'.repeat(40),squash:false,should_remove_source_branch:false};
  assert.equal((await req(f,merge,{method:'PUT',body:fields})).status,409);
  assert.equal((await req(f,mr(4))).body.state,'opened');
  assert.equal((await req(f,root+'/merge_requests/4',{method:'PUT',body:{state_event:'close'}})).body.state,'closed');
  assert.equal((await req(f,merge,{method:'PUT',body:{...fields,sha:g.head}})).status,405);
  assert.equal((await req(f,root+'/merge_requests/4',{method:'PUT',body:{state_event:'reopen'}})).body.state,'opened');
  assert.equal((await req(f,merge,{method:'PUT',body:{...fields,sha:g.head}})).body.state,'merged');
  assert.equal((await req(f,mr(4))).body.state,'merged');
  assert.deepEqual(f.syntheticState(),{mrState:'merged',notes:[{id:9001,authorId:1,bodyKind:'edited-fixture-body'}],approvalAccountIds:[],completedTodos:[{accountId:1,ids:[1004]}]});
  assert.deepEqual(f.journal().filter(x=>x.mutation).map(x=>x.mutation),['todo-done','note-post','note-edit','approve','unapprove','merge-refused-stale','close','merge-refused-state','reopen','merge']);
  assert.deepEqual(g.snapshot(),before);
 }finally{if(f)await f.close();g.close();rmSync(parent,{recursive:true,force:true});}
});

test('exact gh scope and viewer endpoints over actual TLS with scoped CA, no disabled verification',async()=>{
 const parent=mkdtempSync(path.join(os.tmpdir(),'signed-forge-tls-test-')),git=createSignedForgeGitFixture(parent),cert=createFixtureTls();
 let f;
 const probe=(method,pathname,body,ca,servername=GH)=>new Promise((resolve,reject)=>{
   const r=https.request({host:'127.0.0.1',port:f.port,servername,path:pathname,method,ca,rejectUnauthorized:true,
     headers:{Host:GH,Authorization:'token synthetic-e2e-token','Content-Type':'application/json'}},res=>{
       let data='';res.on('data',c=>data+=c);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:JSON.parse(data)}));
     });
   r.on('error',reject);r.end(body?JSON.stringify(body):undefined);
 });
 try {
   f=await startSignedForgeFixture({git,tls:cert.tls});
   const scopes=await probe('GET','/api/v3/',null,cert.ca);
   assert.equal(scopes.status,200);assert.equal(scopes.headers['x-oauth-scopes'],'repo, read:org, gist');
   const user=await probe('POST','/api/graphql',{query:'query UserCurrent{viewer{login}}'},cert.ca);
   assert.equal(user.body.data.viewer.login,'fixture-user');
   await assert.rejects(probe('GET','/api/v3/',null,undefined),/unable to verify|self-signed|unable to get local issuer/i);
   await assert.rejects(probe('GET','/api/v3/',null,cert.ca,'wrong.e2e.test'),/does not match|not in the cert/i);
   assert.deepEqual(f.journal().map(({method,path,status})=>({method,path,status})),[
     {method:'GET',path:'/api/v3/',status:200},{method:'POST',path:'/api/graphql',status:200}
   ]);
 } finally {if(f)await f.close();cert.close();git.close();rmSync(parent,{recursive:true,force:true});}
});

test('optional native MR Edge fixture serves real exact Git base/head, all three extra paths and immutable raw bytes',async()=>{
 const parent=mkdtempSync(path.join(os.tmpdir(),'signed-forge-edge-integration-')),g=createSignedForgeGitFixture(parent,{includeEdge:true});
 let f;
 try {
   const before=nativeEdgeSnapshot(g),changes=edgeMrChanges(g);
   f=await startSignedForgeFixture({git:g});
   const detail=await req(f,root+'/merge_requests/4/changes');
   assert.equal(detail.status,200);
   assert.deepEqual(detail.body.diff_refs,{base_sha:g.base,start_sha:g.base,head_sha:g.head});
   assert.deepEqual(detail.body.changes.slice(1),changes);
   for(const file of EDGE_MR.paths){
     const route=root+'/repository/files/'+encodeURIComponent(file)+'/raw?ref=';
     for(const [ref,phase] of [[g.base,'base'],[g.head,'head']]){
       const reply=await req(f,route+ref);assert.equal(reply.status,200);assert.equal(reply.body,edgeMrFileContents(phase)[file]);
     }
     assert.equal((await req(f,route+'f'.repeat(40))).status,404);
   }
   assert.deepEqual(nativeEdgeSnapshot(g),before);
 } finally {if(f)await f.close();g.close();rmSync(parent,{recursive:true,force:true});}
});
test('actual bounded queue journal records successful role/state/pagination without raw input or credentials',async()=>withFixture(async(f)=>{
 const gl=await req(f,'/api/v4/merge_requests?state=opened&scope=created_by_me&page=2');
 assert.equal(gl.status,200);assert.ok(gl.body.length>0);
 const query='query($q:String!,$cursor:String) { search(query:$q,type:ISSUE,first:100,after:$cursor) { nodes { ... on PullRequest { number title url } } pageInfo { hasNextPage endCursor } } }';
 const gh=await req(f,'/api/graphql',{host:GH,method:'POST',body:{query,variables:{q:'is:pr is:open author:fixture-user sort:updated-desc',cursor:'fixture-page-2'}}});
 assert.equal(gh.status,200);assert.ok(gh.body.data.search.nodes.length>0);
 const reads=f.journal().filter(x=>x.queue);
 assert.deepEqual(reads.map(x=>({host:x.host,queue:x.queue,status:x.status})),[GL,GH].map(host=>({host,queue:{state:'opened',role:'author',page:2,label:null},status:200})));
 assert.doesNotMatch(JSON.stringify(reads),/synthetic-e2e-token|is:pr is:open|query\(/);
}));
test('actual exact Issue fixture detail, 200+ paging and single explicit synthetic create; no arbitrary issue write',async()=>{
 const parent=mkdtempSync(path.join(os.tmpdir(),'signed-forge-issue-integration-')),g=createSignedForgeGitFixture(parent);
 let f;
 try {
  f=await startSignedForgeFixture({git:g,allowIssueCreate:true});
  const before=g.snapshot(),route=root+'/issues';
  assert.equal((await req(f,root+'/merge_requests/4/notes',{method:'POST',body:{body:'LGTM'}})).status,404);
  assert.equal((await req(f,root+'/merge_requests/4/approve',{method:'POST',body:{}})).status,404);
  await assert.rejects(startSignedForgeFixture({git:g,allowIssueCreate:true,allowSyntheticWrites:true}));
  const detail=await req(f,route+'/2');assert.equal(detail.status,200);assert.equal(detail.body.web_url,'https://'+GL+'/team/project/-/issues/2');
  assert.equal(detail.body.description,'Synthetic exact issue detail 2');
  assert.equal((await req(f,route+'/2/notes')).body[0].body,'Synthetic issue note 2');
  const third=await req(f,route+'?state=opened&page=3&per_page=100');assert.equal(third.status,200);assert.equal(third.body.length,15);
  assert.equal((await req(f,route,{method:'POST',body:{title:'arbitrary',description:'arbitrary'}})).status,400);
  const body={title:'Synthetic native issue',description:'Synthetic exact issue body'};
  const posted=await req(f,route,{method:'POST',body});assert.equal(posted.status,201);assert.equal(posted.body.iid,300);
  assert.equal((await req(f,route+'/300')).body.description,body.description);
  assert.equal((await req(f,route,{method:'POST',body})).status,400);
  assert.deepEqual(f.journal().filter(x=>x.mutation).map(x=>[x.mutation,x.target,x.status]),[['issue-create',300,201]]);
  assert.deepEqual(g.snapshot(),before);
 }finally{if(f)await f.close();g.close();rmSync(parent,{recursive:true,force:true});}
});
test('actual LGTM remains normal note, exact approve and revoke, and merge attribute/no-delete scope',async()=>{
 const parent=mkdtempSync(path.join(os.tmpdir(),'signed-forge-actions-')),g=createSignedForgeGitFixture(parent);let f;
 try{
   f=await startSignedForgeFixture({git:g,allowSyntheticWrites:true});
   const before=g.snapshot(),route=root+'/merge_requests/4';
   const note=await req(f,route+'/notes',{method:'POST',body:{body:'Synthetic signed review note'}});
   assert.equal(note.status,201);assert.equal(note.body.id,9001);
   const edit=await req(f,route+'/notes/9001',{method:'PUT',body:{body:'Synthetic signed review note edited'}});
   assert.equal(edit.status,200);assert.equal(edit.body.id,9001);
   const lgtm=await req(f,route+'/notes',{method:'POST',body:{body:'LGTM'}});
   assert.equal(lgtm.status,201);assert.equal(lgtm.body.id,9002);
   assert.equal((await req(f,route+'/approvals')).body.user_has_approved,false);
   assert.equal((await req(f,route+'/notes',{method:'POST',body:{body:'LGTM'}})).status,400);
   assert.equal((await req(f,route+'/approve',{method:'POST'})).status,200);
   assert.equal((await req(f,route+'/approvals')).body.user_has_approved,true);
   assert.equal((await req(f,route+'/unapprove',{method:'POST'})).status,200);
   assert.equal((await req(f,route+'/approvals')).body.user_has_approved,false);
   assert.equal((await req(f,route,{method:'PUT',body:{squash:false,remove_source_branch:true}})).status,400);
   assert.equal((await req(f,route,{method:'PUT',body:{squash:false,remove_source_branch:false}})).status,200);
   const merge=await req(f,route+'/merge',{method:'PUT',body:{squash:false,should_remove_source_branch:false,sha:g.head}});
   assert.equal(merge.status,200);assert.equal(f.journal().find(r=>r.mutation==='merge').revision,g.head);
   assert.deepEqual(g.snapshot(),before);
 }finally{if(f)await f.close();g.close();rmSync(parent,{recursive:true,force:true});}
});

test('AI Review-only isolated fixture accepts one exact branded body and no other write',async()=>{
 const {NATIVE_AI_REVIEW_POST_BODY}=await import('./e2e-native-mr-ai-review-contract.mjs');
 const {createHash}=await import('node:crypto');
 const parent=mkdtempSync(path.join(os.tmpdir(),'signed-forge-ai-test-')),git=createSignedForgeGitFixture(parent);let f;
 try{
   await assert.rejects(startSignedForgeFixture({git,allowSyntheticWrites:true,allowAiReviewNote:true}));
   f=await startSignedForgeFixture({git,allowAiReviewNote:true});const before=git.snapshot(),note=root+'/merge_requests/4/notes';
   assert.equal((await req(f,note,{method:'POST',body:{body:'LGTM'}})).status,400);
   assert.equal((await req(f,note,{method:'POST',body:{body:NATIVE_AI_REVIEW_POST_BODY,extra:true}})).status,400);
   assert.equal((await req(f,root+'/merge_requests/4/approve',{method:'POST',body:{}})).status,404);
   assert.equal((await req(f,root+'/merge_requests/8/notes',{method:'POST',body:{body:NATIVE_AI_REVIEW_POST_BODY}})).status,404);
   f.setViewer('fixture-next');assert.equal((await req(f,note,{method:'POST',body:{body:NATIVE_AI_REVIEW_POST_BODY}})).status,400);f.setViewer('fixture-user');
   assert.equal((await req(f,note,{method:'POST',body:{body:NATIVE_AI_REVIEW_POST_BODY}})).status,201);
   assert.equal((await req(f,note,{method:'POST',body:{body:NATIVE_AI_REVIEW_POST_BODY}})).status,400);
   const writes=f.journal().filter(x=>x.mutation);
   assert.equal(writes.length,1);assert.equal(writes[0].mutation,'ai-review-note-post');assert.equal(writes[0].target,9001);
   assert.equal(writes[0].bodySha256,createHash('sha256').update(NATIVE_AI_REVIEW_POST_BODY).digest('hex'));
   assert.deepEqual(git.snapshot(),before);
 }finally{if(f)await f.close();git.close();rmSync(parent,{recursive:true,force:true});}
});

test('Team unique synthetic label includes exactly both cross-repo !4s, unlike generic title search',async()=>withFixture(async(f,g)=>{
 const endpoint='/api/v4/merge_requests?state=opened&scope=all&labels=TeamFixture&per_page=100&page=1';
 const r=await req(f,endpoint);assert.equal(r.status,200);
 assert.deepEqual(r.body.map(x=>x.web_url).sort(),['https://'+GL+'/team/other/-/merge_requests/4','https://'+GL+'/team/project/-/merge_requests/4']);
 assert.equal(r.headers['x-next-page'],'');assert.ok(r.body.every(x=>x.labels.includes('TeamFixture')&&x.labels.includes('Synthetic')));
 assert.deepEqual((await req(f,endpoint.replace('TeamFixture','NotTeam'))).body,[]);
 assert.equal(f.journal().find(x=>x.queue?.label==='TeamFixture')?.status,200);
 assert.equal((await req(f,root+'/members/all/1')).status,404);
}));
test('synthetic writable fixture reports one exact authenticated project membership, not arbitrary membership',async()=>{
 const parent=mkdtempSync(path.join(os.tmpdir(),'signed-forge-member-test-')),git=createSignedForgeGitFixture(parent);let f;
 try{
  f=await startSignedForgeFixture({git,allowSyntheticWrites:true});
  const endpoint=root+'/members/all/1';const r=await req(f,endpoint);
  assert.equal(r.status,200);assert.deepEqual(r.body,{id:1,username:'fixture-user',name:'fixture-user',login:'fixture-user',access_level:40});
  for(const wrong of [root+'/members/all/2','/api/v4/projects/team%2Fother/members/all/1',endpoint+'?extra=yes'])assert.equal((await req(f,wrong)).status,404);
  assert.equal((await req(f,endpoint,{token:'wrong'})).status,401);
  f.setViewer('fixture-next');assert.equal((await req(f,endpoint)).status,404);
  assert.deepEqual(f.syntheticState().notes,[]);
 }finally{if(f)await f.close();git.close();rmSync(parent,{recursive:true,force:true});}
});

test('clipboard-only control proves genuine held A response, replacement B, unknown role and exact next account over private synthetic HTTP',async()=>withFixture(async(f,g)=>{
 const {clipboardControlsFor}=await import('./e2e-native-forge-preflight.mjs');
 assert.equal(clipboardControlsFor('forge-gui-watch',g,f),undefined);
 assert.equal(clipboardControlsFor('forge-gui-clipboard',null,f),undefined);
 const c=clipboardControlsFor('forge-gui-clipboard',g,f);
 assert.deepEqual(Object.keys(c).sort(),['hold','setOutcome','setViewer']);
 assert.throws(()=>c.setOutcome(4,'missing-reviewers'));
 assert.throws(()=>c.setOutcome(8,'participant'));
 assert.throws(()=>c.hold(4));
 assert.throws(()=>c.setViewer('real-account'));
 const before=g.snapshot(),remote=f.syntheticState();
 c.setOutcome(8,'missing-reviewers');
 const unknown=await req(f,mr(8));assert.equal(unknown.status,200);assert.equal(unknown.body.iid,8);assert.ok(!Object.hasOwn(unknown.body,'reviewers'));
 c.setOutcome(8,'normal');
 const hold=c.hold(12),a=req(f,mr(12));
 await hold.captured;
 const captured=f.journal().find(x=>x.path.endsWith('/12')&&x.stage==='captured');assert.equal(captured.account,'fixture-user');
 const b=await req(f,mr(8));assert.equal(b.status,200);assert.equal(b.body.iid,8);assert.ok(Array.isArray(b.body.reviewers));
 c.setViewer('fixture-next');
 const next=await req(f,'/api/v4/user');assert.equal(next.status,200);assert.equal(next.body.id,2);assert.equal(next.body.username,'fixture-next');
 assert.equal(f.journal().find(x=>x.path.endsWith('/12')).stage,'captured');
 hold.release();const old=await a;assert.equal(old.status,200);assert.equal(old.body.iid,12);
 assert.equal(f.journal().find(x=>x.path.endsWith('/12')).account,'fixture-user');
 const author=await req(f,mr(5));assert.equal(author.body.author.username,'fixture-next');
 assert.deepEqual(g.snapshot(),before);assert.deepEqual(f.syntheticState(),remote);
}));
