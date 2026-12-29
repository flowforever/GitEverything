import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {HOSTILE_TITLE,HOSTILE_REPO_ALIAS,HOSTILE_DESCRIPTION,DESCRIPTION_MARKER,DENIAL,metadataSurface,exactMetadataSurface,exactAccountDenial} from './e2e-native-forge-security-content.mjs';
import {createSignedForgeGitFixture,startSignedForgeFixture} from './e2e-signed-forge-fixture.mjs';
let JSDOM;
try{({JSDOM}=await import("jsdom"));}catch(error){if(process.env.GE_E2E_EXPECT_DEPS==="1"||error.code!=="ERR_MODULE_NOT_FOUND")throw error;}
const labels=['GE inline event','GE unsafe script','GE unsafe scheme','GE unsafe authority','GE unsafe encoded authority'];
test('actual metadata oracle rejects executable markup while requiring exact literal hostile content',{skip:!JSDOM},()=>{
 const d=new JSDOM('<body><h1 class="review-workbench-title"></h1><section aria-label="Description"></section></body>').window.document;
 const h=d.querySelector('h1'),r=d.querySelector('section');
 h.textContent=HOSTILE_TITLE;r.textContent=DESCRIPTION_MARKER;for(const name of labels){const n=d.createElement(name==='GE inline event'?'span':'a');n.textContent=name;if(name==='GE unsafe authority')n.setAttribute('href','//untrusted.invalid/path');if(name==='GE unsafe encoded authority')n.setAttribute('href','%2F%2Funtrusted.invalid/path');r.append(n);}
 for(const n of [h,r,...r.children]){n.getClientRects=()=>[{}];Object.defineProperty(n,'innerText',{get:()=>n.textContent});}
 assert.ok(exactMetadataSurface(metadataSurface(d,HOSTILE_TITLE,DESCRIPTION_MARKER,labels)));
 const raw=[...r.querySelectorAll('a')].find(n=>n.textContent==='GE unsafe authority');raw.setAttribute('href','https://untrusted.invalid/path');assert.equal(exactMetadataSurface(metadataSurface(d,HOSTILE_TITLE,DESCRIPTION_MARKER,labels)),false);raw.setAttribute('href','//untrusted.invalid/path');
 const encoded=[...r.querySelectorAll('a')].find(n=>n.textContent==='GE unsafe encoded authority');encoded.setAttribute('href','//untrusted.invalid/path');assert.equal(exactMetadataSurface(metadataSurface(d,HOSTILE_TITLE,DESCRIPTION_MARKER,labels)),false);encoded.setAttribute('href','%2F%2Funtrusted.invalid/path');
 for(const name of ['script','iframe','form']){const n=d.createElement(name);r.append(n);assert.equal(exactMetadataSurface(metadataSurface(d,HOSTILE_TITLE,DESCRIPTION_MARKER,labels)),false);n.remove();}
 r.firstElementChild.setAttribute('onclick','synthetic');assert.equal(exactMetadataSurface(metadataSurface(d,HOSTILE_TITLE,DESCRIPTION_MARKER,labels)),false);r.firstElementChild.removeAttribute('onclick');
 const a=d.createElement('a');a.href='javascript:synthetic';r.append(a);assert.equal(exactMetadataSurface(metadataSurface(d,HOSTILE_TITLE,DESCRIPTION_MARKER,labels)),false);a.remove();
 h.setAttribute('data-ge-hostile-title','1');assert.equal(exactMetadataSurface(metadataSurface(d,HOSTILE_TITLE,DESCRIPTION_MARKER,labels)),false);h.removeAttribute('data-ge-hostile-title');
 d.body.dataset.geMetadataExecuted='yes';assert.equal(exactMetadataSurface(metadataSurface(d,HOSTILE_TITLE,DESCRIPTION_MARKER,labels)),false);
 assert.ok(HOSTILE_REPO_ALIAS.includes('<span data-ge-hostile-repo='));
});
test('exact unauthorized native provider error rejects content or foreign error',()=>{
 exactAccountDenial({ok:false,error:{kind:'glab',message:'HTTP 403 '+DENIAL}});
 for(const row of [{ok:true,value:{}},{ok:false,error:{kind:'glab',message:'403'},value:'secret'},{ok:false,error:{kind:'invalidArgument',message:'403'}},{ok:false,error:{kind:'glab',message:'timeout'}},{ok:false,error:{kind:'glab',message:'HTTP 403 before\n'}},{ok:false,error:{kind:'glab',message:'HTTP 403 '+Buffer.from('after\n').toString('base64')}},{ok:false,error:{kind:'glab',message:'403',payload:'secret'}}])assert.throws(()=>exactAccountDenial(row));
});
test('actual closed local synthetic service serves hostile metadata and protects exact snapshot under second account',async()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'ge-security-content-test-')),git=createSignedForgeGitFixture(dir);let server;
 const request=(p,method='GET',token='Bearer synthetic-e2e-token')=>new Promise((resolve,reject)=>{
   const q=http.request({host:'127.0.0.1',port:server.port,path:p,method,headers:{Host:'gitlab.e2e.test',Authorization:token}},r=>{let raw='';r.on('data',b=>raw+=b);r.on('end',()=>resolve({status:r.statusCode,body:r.headers['content-type']?.startsWith('text/plain')?raw:JSON.parse(raw)}));});q.on('error',reject);q.setTimeout(8000,()=>q.destroy(Error('fixture timeout')));q.end();
 });
 try{
  server=await startSignedForgeFixture({git,securityContent:true});
  const base='/api/v4/projects/team%2Fproject',detail=base+'/merge_requests/4?with_labels_details=true',changes=base+'/merge_requests/4/changes',raw=base+'/repository/files/fixture.txt/raw?ref='+git.head;
  assert.equal((await request('/api/v4/user')).body.id,1);
  const d=(await request(detail)).body;assert.equal(d.title,HOSTILE_TITLE);assert.equal(d.description,HOSTILE_DESCRIPTION);
  assert.equal((await request(changes)).body.sha,git.head);assert.equal((await request(raw)).body,'after\n');
  const before=git.snapshot();server.setViewer('fixture-next');assert.equal((await request('/api/v4/user')).body.id,2);
  assert.equal((await request(detail)).body.iid,4);
  for(const p of [changes,raw,base+'/repository/commits/'+git.head+'/diff'])assert.deepEqual(await request(p),{status:403,body:{message:DENIAL}});
  assert.equal((await request(changes,'POST')).status,404);assert.equal((await request(changes,'GET','Bearer incorrect')).status,401);
  server.setViewer('fixture-user');assert.equal((await request('/api/v4/user')).body.id,1);assert.equal((await request(changes)).body.sha,git.head);assert.deepEqual(git.snapshot(),before);
  assert.ok(server.journal().some(r=>r.account==='fixture-next'&&r.path===changes&&r.status===403));
 }finally{if(server)await server.close();git.close();rmSync(dir,{recursive:true,force:true});}
});

test('exact frozen marked and DOMPurify link shape with retained raw authority and stripped script/data',{skip:!JSDOM},async()=>{
 const {marked}=await import('marked'),{default:createDOMPurify}=await import('dompurify');
 const w=new JSDOM('<body><h1 class="review-workbench-title"></h1><section aria-label="Description"></section></body>').window,d=w.document,h=d.querySelector('h1'),r=d.querySelector('section');h.textContent=HOSTILE_TITLE;
 r.innerHTML=createDOMPurify(w).sanitize(marked.parse(HOSTILE_DESCRIPTION),{FORBID_TAGS:['form','area','map']});
 for(const n of [h,r,...r.querySelectorAll('*')]){n.getClientRects=()=>[{}];Object.defineProperty(n,'innerText',{get:()=>n.textContent});}
 assert.ok(exactMetadataSurface(metadataSurface(d,HOSTILE_TITLE,DESCRIPTION_MARKER,labels)));
});
