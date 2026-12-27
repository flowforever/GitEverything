import assert from 'node:assert/strict';
import http from 'node:http';
import {test} from 'node:test';
import {GL, GH, startForgeFixture} from './e2e-native-forge-fixture.mjs';
async function call(f, host, path, {method='GET',body,auth=true}={}) {
  return new Promise((resolve,reject)=>{
    const headers={Host:host,...(auth?{Authorization:'Bearer synthetic-e2e-token'}:{}),'Content-Type':'application/json'};
    const req=http.request({host:'127.0.0.1',port:f.port,path,method,headers},res=>{
      let data='';res.on('data',d=>data+=d);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:JSON.parse(data)}));
    });req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
  });
}
test('strict authority, synthetic token, unsupported routes and no secret journal',async()=>{
  const f=await startForgeFixture();
  try{
    assert.equal((await call(f,'github.com','/api/v3/user')).status,421);
    assert.equal((await call(f,GL,'/api/v4/user',{auth:false})).status,401);
    assert.equal((await call(f,GL,'/api/v4/user')).body.username,'fixture-user');
    assert.equal((await call(f,GH,'/api/v3/user')).body.login,'fixture-user');
    assert.equal((await call(f,GL,'/api/v4/user',{method:'DELETE'})).status,404);
    assert.doesNotMatch(JSON.stringify(f.journal()),/synthetic-e2e-token/);
  }finally{await f.close();}
});
test('GitLab project identity role state pagination and failure',async()=>{
  const f=await startForgeFixture({fail:[GL+'/api/v4/projects/team%2Fother/merge_requests']});
  try{
    const base='/api/v4/projects/team%2Fproject/merge_requests';
    const pages=await Promise.all([1,2,3].map(p=>call(f,GL,base+'?state=opened&page='+p)));
    assert.deepEqual(pages.map(p=>p.body.length),[100,100,60]);
    assert.deepEqual(pages.map(p=>p.headers['x-next-page']),['2','3','']);
    assert.equal(new Set(pages.flatMap(p=>p.body.map(r=>r.web_url))).size,260);
    const roles=await Promise.all([1,2,3,4].map(n=>call(f,GL,base+'/'+n)));
    assert.equal(roles[0].body.author.username,'fixture-user');
    assert.equal(roles[1].body.assignees[0].username,'fixture-user');
    assert.equal(roles[2].body.reviewers[0].username,'fixture-user');
    assert.equal(roles[3].body.author.username,'fixture-other');
    assert.deepEqual(roles[3].body.assignees.concat(roles[3].body.reviewers),[]);
    assert.equal((await call(f,GL,base+'?state=merged')).body.length,10);
    assert.equal((await call(f,GL,base+'?page=0')).status,400);
    assert.equal((await call(f,GL,'/api/v4/projects/team%2Fother/merge_requests')).status,503);
  }finally{await f.close();}
});
test('GitHub scoped GraphQL cursor and role, rejects unrelated viewer',async()=>{
 const f=await startForgeFixture({viewer:'fixture-next'});
 try{
  const request=variables=>call(f,GH,'/api/graphql',{method:'POST',body:{query:'query { repository { pullRequests(states:[$state]) {} }}',variables}});
  const vars={owner:'team',name:'project',state:'OPEN'};
  const a=(await request(vars)).body.data.repository.pullRequests;
  const b=(await request({...vars,cursor:a.pageInfo.endCursor})).body.data.repository.pullRequests;
  const c=(await request({...vars,cursor:b.pageInfo.endCursor})).body.data.repository.pullRequests;
  assert.deepEqual([a.nodes.length,b.nodes.length,c.nodes.length],[100,100,60]);
  assert.equal(c.pageInfo.hasNextPage,false);
  assert.equal(a.nodes[0].author.login,'fixture-next');
  assert.equal((await request({...vars,cursor:'bogus'})).status,400);
  const search=q=>call(f,GH,'/api/graphql',{method:'POST',body:{query:'query { search(query:$q) {} }',variables:{q}}});
  assert.equal((await search('is:pr is:open author:fixture-user sort:updated-desc')).status,400);
  const s=(await search('is:pr is:open author:fixture-next sort:updated-desc')).body.data.search;
  assert.equal(s.nodes.length,100);
  assert.equal(s.pageInfo.hasNextPage,true);
  assert.ok(s.nodes.every(r=>r.author.login==='fixture-next'));
 }finally{await f.close();}
});
test('refuses standard-port cleartext and arbitrary viewer',async()=>{
 await assert.rejects(startForgeFixture({port:443}),/TLS/);
 await assert.rejects(startForgeFixture({viewer:'actual-user'}),/Synthetic/);
});

test('account-wide exact roles, project ids and read-only detail routes',async()=>{
 const f=await startForgeFixture({viewer:'fixture-next'});
 try{
  const base='/api/v4/merge_requests?state=opened&scope=assigned_to_me&per_page=100';
  const a=await call(f,GL,base+'&page=1');
  const b=await call(f,GL,base+'&page=2');
  assert.deepEqual([a.body.length,b.body.length],[100,30]);
  const rows=a.body.concat(b.body);
  assert.ok(rows.every(row=>row.assignees.some(p=>p.username==='fixture-next')));
  assert.equal(new Set(rows.map(r=>r.web_url)).size,130);
  assert.ok(rows.some(r=>r.web_url.includes('/team/other/')));
  assert.equal((await call(f,GL,'/api/v4/merge_requests?scope=all&reviewer_username=fixture-user')).status,400);
  const mentions=await call(f,GL,'/api/v4/todos?type=MergeRequest&per_page=100&action=mentioned&state=pending&project_id=2');
  assert.deepEqual(mentions.body.map(m=>m.target.iid),[2,3,4]);
  assert.ok(mentions.body.every(m=>m.project.id===2));
  const detail=(await call(f,GL,'/api/v4/projects/2/merge_requests/4/changes')).body;
  assert.equal(detail.web_url,'https://'+GL+'/team/other/-/merge_requests/4');
  assert.equal(detail.head_pipeline,null);
  assert.equal(detail.changes[0].diff,'@@ -1 +1 @@\n-before\n+after\n');
  assert.equal(detail.diff_refs.head_sha,detail.sha);
  const failed=(await call(f,GL,'/api/v4/projects/team%2Fother/merge_requests/2')).body;
  assert.equal(failed.head_pipeline.status,'failed');
  assert.equal((await call(f,GL,'/api/v4/projects/2/merge_requests/4/notes',{method:'POST',body:{body:'deny'}})).status,404);
  const statuses=await call(f,GL,'/api/graphql',{method:'POST',body:{query:'query { currentUser { id } slot0: project(fullPath: "team/project") { fullPath mergeRequest(iid: "2") { iid approved headPipeline { status } }} slot1: project(fullPath: "team/other") { fullPath mergeRequest(iid: "2") { iid approved headPipeline { status } }} }'}});
  assert.equal(statuses.body.data.slot0.fullPath,'team/project');
  assert.equal(statuses.body.data.slot1.fullPath,'team/other');
  assert.equal(statuses.body.data.slot1.mergeRequest.headPipeline.status,'FAILED');
 }finally{await f.close();}
});
