import assert from 'node:assert/strict';
import {test} from 'node:test';
import {GL,GH,startForgeFixture} from './e2e-native-forge-fixture.mjs';
import {VERSIONS,validateProof,validateHosts,validateHostsMount,commandPlan,verifyReply,verifyToolVersion,prepareNativeForgePreflight,seedSyntheticGlabHost,verifySyntheticGlabAuth} from './e2e-native-forge-preflight.mjs';
import http from 'node:http';
import {mkdtempSync,mkdirSync,readFileSync,lstatSync,rmSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const flags=['capabilitiesDropped','noNewPrivileges','credentialEnvironmentAllowlistOnly','freshGhConfig','freshGlabConfig','loopbackOnly','noNonLoopbackRoutes'];
function evidence(){
 const common={sourceSha:'a'.repeat(40),githubRunId:'1234',scenario:'forge',fixtureRoot:'/tmp/ge-native-fixture',uid:1001,gid:1001,privateNetns:'net:[11]',privateMountns:'mnt:[12]'};
 const observed={...common,groups:[1001],interfaces:['lo'],procStatus:'NoNewPrivs:\t1\n'+['CapInh','CapPrm','CapEff','CapBnd','CapAmb'].map(n=>n+':\t0000000000000000').join('\n')};
 const proof={...common,schemaVersion:1,scope:'disposable hosted Linux loopback-only network namespace',result:'running',parentNetns:'net:[1]',parentMountns:'mnt:[2]',supplementaryGroups:[],defaultRoute:false,networkBefore:{interfaces:['lo'],sysfsInterfaces:['lo'],nonLoopbackRoutes:0,defaultRoute:false,loopbackAddresses:['127.0.0.1']},...Object.fromEntries(flags.map(f=>[f,true]))};
 return {proof,observed};
}
test('wrapper proof matches actual observed namespaces, UID, capabilities and source',()=>{
 const {proof,observed}=evidence();validateProof(proof,observed);
 for(const patch of [{sourceSha:'b'.repeat(40)},{githubRunId:'777'},{privateNetns:'net:[1]'},{privateMountns:'mnt:[2]'},{uid:0},{groups:[1001,1002]},{interfaces:['lo','eth0']},{procStatus:observed.procStatus.replace('CapBnd:\t0000000000000000','CapBnd:\t0000000000000001')}]){
  assert.throws(()=>validateProof(proof,{...observed,...patch}));
 }
 for(const patch of [{result:'passed'},{defaultRoute:true},{loopbackOnly:false},{networkBefore:{...proof.networkBefore,nonLoopbackRoutes:1}}])assert.throws(()=>validateProof({...proof,...patch},observed));
});
test('private hosts only, exact names and no public aliases or duplicate destinations',()=>{
 const good='127.0.0.1 localhost '+GL+' '+GH+'\n::1 localhost\n';
 validateHosts(good);
 const stat={isFile:()=>true,isSymbolicLink:()=>false,dev:1,ino:2};
 const info='12 2 0:2 /some/fixture /etc/hosts ro - ext4 /dev/fixture rw';
 validateHostsMount(info,stat,stat);
 assert.throws(()=>validateHostsMount(info.replace(' ro ',' rw '),stat,stat));
 assert.throws(()=>validateHostsMount(info,stat,{...stat,ino:3}));
 assert.throws(()=>validateHostsMount('',stat,stat));
 for(const bad of [good+'127.0.0.1 github.com\n',good+'192.0.2.1 '+GL+'\n',good+'127.0.0.1 '+GL+'\n',good.replace(GH,'unknown.test'),good.replace('127.0.0.1','::1')])assert.throws(()=>validateHosts(bad));
});
test('fixed genuine CLI versions, argv scope and fail closed for local caller',async()=>{
 const plan=commandPlan();
 assert.deepEqual(plan.map(s=>s.tool+':'+s.kind),['gh:version','glab:version','gh:user','glab:user','glab:auth','gh:queue','glab:queue']);
 for(const step of plan){
  assert.ok(step.args.every(a=>!a.includes('github.com')&&!a.includes('gitlab.com')));
  if(step.kind==='auth')assert.deepEqual(step.args,['auth','status','--hostname',GL]);
  else if(step.kind!=='version')assert.equal(step.args[2],step.tool==='gh'?GH:GL);
 }
 verifyToolVersion('gh','gh version '+VERSIONS.gh+' (fixture)');
 verifyToolVersion('glab','glab version '+VERSIONS.glab+' (fixture)');
 assert.throws(()=>verifyToolVersion('gh','gh version 2.46.0'));
 assert.throws(()=>verifyToolVersion('glab','gh version '+VERSIONS.glab));
 assert.throws(()=>verifyReply({tool:'gh',kind:'user'},JSON.stringify({login:'someone',id:1})));
 await assert.rejects(prepareNativeForgePreflight({env:{GITHUB_ACTIONS:'false'}}));
});
function request(f,host,path,body){
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port:f.port,method:body?'POST':'GET',path,headers:{Host:host,Authorization:'Bearer synthetic-e2e-token','Content-Type':'application/json'}},res=>{
    let text='';res.on('data',d=>text+=d);res.on('end',()=>{if(res.statusCode!==200)reject(new Error('Fixture protocol rejected'));else resolve(text);});
  });req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
 });
}
test('command reply contracts against fixture data, wrong origin, duplicate and role negative',async()=>{
 const f=await startForgeFixture();
 try{
  const plan=commandPlan();
  const gh=plan.find(s=>s.tool==='gh'&&s.kind==='queue');
  const gl=plan.find(s=>s.tool==='glab'&&s.kind==='queue');
  const ghBody=Object.fromEntries(gh.args.slice(4).filter(a=>a!=='-f').map(a=>[a.slice(0,a.indexOf('=')),a.slice(a.indexOf('=')+1)]));
  const replies=[await request(f,GH,'/api/graphql',ghBody),await request(f,GL,'/api/v4/'+gl.args[3])];
  verifyReply(gh,replies[0]);verifyReply(gl,replies[1]);
  const before=f.journal().length;
  const actualUser=await request(f,GL,'/api/v4/user');
  verifyReply({tool:'glab',kind:'user'},actualUser);
  verifySyntheticGlabAuth(plan.find(s=>s.kind==='auth'),f.journal().slice(before));
  const parsed=JSON.parse(replies[0]);parsed.data.search.nodes[0].url='https://unknown.test/team/project/pull/1';
  assert.throws(()=>verifyReply(gh,JSON.stringify(parsed)));
  const wrong=JSON.parse(replies[1]);wrong[0].author.username='fixture-other';
  assert.throws(()=>verifyReply(gl,JSON.stringify(wrong)));
  const duplicate=JSON.parse(replies[1]);duplicate[0]=duplicate[1];
  assert.throws(()=>verifyReply(gl,JSON.stringify(duplicate)));
 }finally{await f.close();}
});

test('async CLI harness services same-process fixture while child runs and bounds timeout/output',async()=>{
 const {runBoundedCli}=await import('./e2e-native-forge-preflight.mjs');
 const f=await startForgeFixture();
 try{
   const code='require("node:http").get(process.argv[1],{headers:{Host:process.argv[2],Authorization:"Bearer synthetic-e2e-token"}},r=>{if(r.statusCode!==200)process.exit(1);r.pipe(process.stdout)}).on("error",()=>process.exit(1))';
   const reply=await runBoundedCli(process.execPath,['-e',code,'http://127.0.0.1:'+f.port+'/api/v3/user',GH],{cwd:process.cwd(),env:{PATH:process.env.PATH},timeout:3000});
   verifyReply({tool:'gh',kind:'user'},reply);
   await assert.rejects(runBoundedCli(process.execPath,['-e','setTimeout(()=>{},5000)'],{cwd:process.cwd(),env:{},timeout:50}));
   await assert.rejects(runBoundedCli(process.execPath,['-e','console.log("a".repeat(5000))'],{cwd:process.cwd(),env:{},maxBytes:10}));
 }finally{await f.close();}
});
test('standalone preflight runner requires exact observed official package and binary pins',async()=>{
 const {reviewedPins}=await import('./e2e-native-forge-preflight-run.mjs');
 const {readFileSync}=await import('node:fs');
 const raw=readFileSync(new URL('../test/e2e/forge/cli-pins.json',import.meta.url));
 assert.equal(reviewedPins(raw).gh.version,VERSIONS.gh);
 assert.equal(reviewedPins(raw).glab.version,VERSIONS.glab);
 assert.throws(()=>reviewedPins(Buffer.concat([raw,Buffer.from(' ')])));
});

test('private fixture host registration enables genuine glab status without persisting a credential or touching another host',()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.'));try{
  const dir=path.join(root,'glab-config');mkdirSync(dir,{mode:0o700});
  const proof=seedSyntheticGlabHost(root),file=path.join(dir,'config.yml'),raw=readFileSync(file,'utf8');
  assert.equal(raw,'host: '+GL+'\nhosts:\n  '+GL+':\n    api_protocol: https\n    git_protocol: https\n    user: fixture-user\n');
  assert.equal(proof.tokenStored,false);assert.equal(proof.account,'fixture-user');assert.equal(proof.host,GL);assert.equal(lstatSync(file).mode&0o777,0o600);
  assert.doesNotMatch(raw,/token|gitlab\.com|github/);assert.throws(()=>seedSyntheticGlabHost(root));
  const step=commandPlan().find(s=>s.kind==='auth');
  const good={host:GL,method:'GET',path:'/api/v4/user',account:'fixture-user',stage:'released',status:200};
  verifyReply(step,'');verifySyntheticGlabAuth(step,[good]);
  for(const bad of [[],[{...good,host:GH}],[{...good,status:401}],[{...good,account:'fixture-next'}],[{...good,path:'/api/graphql'}],[good,{...good,method:'POST'}]]) assert.throws(()=>verifySyntheticGlabAuth(step,bad));
 }finally{rmSync(root,{recursive:true});}
});
