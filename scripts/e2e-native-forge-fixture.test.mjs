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
  assert.equal(s.nodes.length,65);
  assert.ok(s.nodes.every(r=>r.author.login==='fixture-next'));
 }finally{await f.close();}
});
test('refuses standard-port cleartext and arbitrary viewer',async()=>{
 await assert.rejects(startForgeFixture({port:443}),/TLS/);
 await assert.rejects(startForgeFixture({viewer:'actual-user'}),/Synthetic/);
});
