// Proposal for an already-created disposable hosted Linux namespace. Does not
// create namespaces, modify hosts/trust, elevate privileges, download tools,
// or contact external addresses. Never invoke on the developer's machine.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {lookup} from 'node:dns/promises';
import {lstatSync,readFileSync,realpathSync,readdirSync,readlinkSync,writeFileSync,unlinkSync} from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import {GL,GH,startForgeFixture} from './e2e-native-forge-fixture.mjs';
import {createFixtureTls} from './e2e-native-forge-tls.mjs';
import {startSignedForgeFixture} from './e2e-signed-forge-fixture.mjs';

export const VERSIONS=Object.freeze({gh:'2.94.0',glab:'1.105.0'});
const TOKEN='synthetic-e2e-token';
const viewer='fixture-user';
const fixtureScope='disposable hosted Linux loopback-only network namespace';
const expectedTrue=['capabilitiesDropped','noNewPrivileges','credentialEnvironmentAllowlistOnly','freshGhConfig','freshGlabConfig','loopbackOnly','noNonLoopbackRoutes'];
const SHA=/^[a-f0-9]{40}$/;
const RUN=/^\d+$/;
export function validateProof(proof,observed){
  assert.equal(proof.schemaVersion,1);assert.equal(proof.scope,fixtureScope);assert.equal(proof.result,'running');
  assert.match(observed.sourceSha,SHA);assert.match(observed.githubRunId,RUN);
  assert.equal(proof.sourceSha,observed.sourceSha);assert.equal(proof.githubRunId,observed.githubRunId);
  assert.equal(proof.scenario,observed.scenario);assert.equal(proof.fixtureRoot,observed.fixtureRoot);
  assert.ok(observed.uid>0);assert.equal(observed.uid,proof.uid);assert.equal(observed.gid,proof.gid);
  assert.deepEqual(proof.supplementaryGroups,[]);assert.deepEqual(observed.groups,[observed.gid]);
  for(const flag of expectedTrue)assert.equal(proof[flag],true);
  assert.equal(proof.defaultRoute,false);
  for(const [key,parent] of [['privateNetns','parentNetns'],['privateMountns','parentMountns']]){
    assert.equal(proof[key],observed[key]);assert.notEqual(proof[key],proof[parent]);assert.match(proof[key],/^(net|mnt):\[\d+\]$/);
  }
  assert.deepEqual(observed.interfaces,['lo']);
  assert.deepEqual(proof.networkBefore.interfaces,['lo']);
  assert.deepEqual(proof.networkBefore.sysfsInterfaces,['lo']);
  assert.equal(proof.networkBefore.nonLoopbackRoutes,0);assert.equal(proof.networkBefore.defaultRoute,false);
  assert.ok(proof.networkBefore.loopbackAddresses.includes('127.0.0.1'));
  assert.match(observed.procStatus,/^NoNewPrivs:\s+1$/m);
  for(const cap of ['CapInh','CapPrm','CapEff','CapBnd','CapAmb'])assert.match(observed.procStatus,new RegExp('^'+cap+':\\s+0+$','m'));
}
export function validateHosts(text){
  const rows=text.split(/\r?\n/).map(l=>l.split('#')[0].trim().split(/\s+/)).filter(r=>r[0]);
  for(const row of rows){
    assert.ok(['127.0.0.1','::1'].includes(row[0]),'Only loopback hosts entries');
    assert.ok(row.slice(1).every(h=>[GL,GH,'localhost'].includes(h)),'Unexpected hosts alias');
  }
  for(const host of [GL,GH]){
    const found=rows.filter(r=>r.slice(1).includes(host));
    assert.deepEqual(found.map(r=>r[0]),['127.0.0.1'],'Exact fixture IPv4 alias required');
  }
}
export function validateHostsMount(mountInfo,staged,actual){
 const mounts=mountInfo.split('\n').filter(line=>line.split(' ')[4]==='/etc/hosts');
 assert.equal(mounts.length,1,'A single exact private /etc/hosts mount is required');
 assert.ok(mounts[0].split(' ')[5].split(',').includes('ro'),'Private hosts mount must be read-only');
 assert.ok(staged.isFile()&&actual.isFile()&&!staged.isSymbolicLink()&&!actual.isSymbolicLink());
 assert.equal(actual.dev,staged.dev);assert.equal(actual.ino,staged.ino,'Hosts mount is not the staged fixture inode');
}
export function commandPlan(){
 const ghQuery='query($q:String!,$cursor:String) { search(query:$q,type:ISSUE,first:100,after:$cursor) { nodes { ... on PullRequest { number title url state author { login } repository { nameWithOwner } } } pageInfo { hasNextPage endCursor } } }';
 return [
  {tool:'gh',kind:'version',args:['--version']},
  {tool:'glab',kind:'version',args:['--version']},
  {tool:'gh',kind:'user',args:['api','--hostname',GH,'user']},
  {tool:'glab',kind:'user',args:['api','--hostname',GL,'user']},
  {tool:'glab',kind:'auth',args:['auth','status','--hostname',GL]},
  {tool:'gh',kind:'queue',args:['api','--hostname',GH,'graphql','-f','query='+ghQuery,'-f','q=is:pr is:open author:'+viewer+' sort:updated-desc']},
  {tool:'glab',kind:'queue',args:['api','--hostname',GL,'merge_requests?state=opened&order_by=updated_at&sort=desc&per_page=100&with_labels_details=true&scope=created_by_me&page=1']},
 ];
}
export function verifyToolVersion(tool,output){
 assert.ok(Object.hasOwn(VERSIONS,tool));
 const match=/^(gh|glab)(?: version)? (\d+\.\d+\.\d+)(?:\s|$)/.exec(output);
 assert.equal(match?.[1],tool);assert.equal(match?.[2],VERSIONS[tool],'Unexpected genuine CLI version');
}
export function verifyReply(step,text){
 if(step.kind==='version')return verifyToolVersion(step.tool,text);
 // glab auth status reports success on stderr; the runner checks its genuine
 // exit status and exact authenticated user request, never raw stderr.
 if(step.kind==='auth'){assert.equal(step.tool,'glab');assert.equal(typeof text,'string');return;}
 const body=JSON.parse(text);
 if(step.kind==='user'){
  assert.equal(body[step.tool==='gh'?'login':'username'],viewer);
  assert.equal(body.id,1);
  return;
 }
 const host=step.tool==='gh'?GH:GL;
 const rows=step.tool==='gh'?body.data?.search?.nodes:body;
 assert.equal(rows?.length,100);
 assert.equal(new Set(rows.map(r=>r[step.tool==='gh'?'url':'web_url'])).size,100);
 for(const row of rows){
   const url=new URL(row[step.tool==='gh'?'url':'web_url']);
   assert.equal(url.origin,'https://'+host);
   assert.match(url.pathname,step.tool==='gh'?/^\/team\/(project|other)\/pull\/\d+$/:/^\/team\/(project|other)\/-\/merge_requests\/\d+$/);
   assert.equal(row.author[step.tool==='gh'?'login':'username'],viewer);
   assert.equal(row.state,step.tool==='gh'?'OPEN':'opened');
 }
 assert.ok(rows.some(r=>(r.url??r.web_url).includes('/team/other/')));
 if(step.tool==='gh')assert.equal(body.data.search.pageInfo.hasNextPage,true);
}
function executable(tool,pin){
 // Pinned trusted root-owned binary from reviewed hosted provisioning.
 assert.ok(pin&&typeof pin.path==='string'&&/^[a-f0-9]{64}$/.test(pin.sha256));
 assert.equal(path.dirname(pin.path),'/opt/ge-e2e-forge-bin');
 const parent=lstatSync(path.dirname(pin.path));assert.ok(parent.isDirectory()&&parent.uid===0&&!(parent.mode&0o022));assert.equal(path.basename(pin.path),tool);
 assert.equal(realpathSync(pin.path),pin.path);
 const stat=lstatSync(pin.path);assert.ok(stat.isFile()&&stat.uid===0&&!(stat.mode&0o022)&&(stat.mode&0o111)&&stat.size===pin.bytes);
 assert.equal(createHash('sha256').update(readFileSync(pin.path)).digest('hex'),pin.sha256,'Pinned CLI binary hash mismatch');
 return pin.path;
}
// glab v1.105.0 auth/status checks cfg.Hosts() before querying CurrentUser;
// an environment token alone can authenticate `glab api user` yet cannot
// make auth status succeed on an absent config host. Seed only the fixture's
// exact private host; the sole credential remains the isolated env token.
// No real configuration or host is read, copied, or modified.
export function seedSyntheticGlabHost(root){
 const stat=lstatSync(root);assert.ok(stat.isDirectory()&&!stat.isSymbolicLink()&&stat.uid===process.getuid()&&(stat.mode&0o077)===0);assert.equal(realpathSync(root),root);assert.match(path.basename(root),/^ge-native-/);
 const dir=path.join(root,'glab-config');const d=lstatSync(dir);assert.equal(realpathSync(dir),dir);assert.ok(d.isDirectory()&&!d.isSymbolicLink()&&d.uid===process.getuid()&&(d.mode&0o077)===0);
 assert.deepEqual(readdirSync(dir),[],'Fresh exact private glab config required');
 const file=path.join(dir,'config.yml');
 const yaml='host: '+GL+'\nhosts:\n  '+GL+':\n    api_protocol: https\n    git_protocol: https\n    user: '+viewer+'\n';
 writeFileSync(file,yaml,{mode:0o600,flag:'wx'});
 return {host:GL,account:viewer,source:'synthetic-private-host-config',tokenStored:false,sha256:createHash('sha256').update(yaml).digest('hex')};
}
export function verifySyntheticGlabAuth(step,requests){
 assert.equal(step.tool,'glab');assert.equal(step.kind,'auth');
 assert.deepEqual(step.args,['auth','status','--hostname',GL]);
 assert.ok(requests.length>0&&requests.every(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/user'&&r.account===viewer&&r.stage==='released'&&r.status===200),'Actual pinned glab auth status must read the authenticated fixture user only');
}
function fixtureEnvironment(env,root,caPath,tool){
 const privateDirs={HOME:'home',XDG_CONFIG_HOME:'config',XDG_CACHE_HOME:'cache',XDG_DATA_HOME:'data',GH_CONFIG_DIR:'gh-config',GLAB_CONFIG_DIR:'glab-config',TMPDIR:'tmp'};
 const next={PATH:'/usr/bin:/bin',LANG:'C.UTF-8',LC_ALL:'C.UTF-8',SSL_CERT_FILE:caPath,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_ALLOW_PROTOCOL:'file',NO_PROXY:'*',GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1',GH_NO_EXTENSION_UPDATE_NOTIFIER:'1',GLAB_CHECK_UPDATE:'false',GITLAB_HOST:GL,GH_HOST:GH};
 for(const [key,subdir] of Object.entries(privateDirs)){
   const value=path.join(root,subdir);assert.equal(env[key],value);assert.equal(realpathSync(value),value);
   assert.ok(lstatSync(value).isDirectory());next[key]=value;
 }
 // Exactly one provider receives exactly one synthetic token, not inherited credentials.
 if(tool==='gh')next.GH_ENTERPRISE_TOKEN=TOKEN;
 else next.GITLAB_TOKEN=TOKEN;
 return next;
}
function tlsProbe(ca,host,port){
 return new Promise((resolve,reject)=>{
  const req=https.get({host:'127.0.0.1',port,servername:host,ca,path:host===GL?'/api/v4/user':'/api/v3/user',headers:{Host:host,Authorization:'Bearer '+TOKEN},timeout:5000},res=>{
   const authorized=res.socket?.authorized;let text='';res.on('data',d=>text+=d);res.on('end',()=>{
    try{assert.equal(authorized,true);assert.equal(res.statusCode,200);verifyReply({kind:'user',tool:host===GH?'gh':'glab'},text);resolve();}catch(e){reject(e);}
   });
  });req.on('timeout',()=>req.destroy(new Error('TLS fixture probe timeout')));req.on('error',reject);
 });
}
// Do NOT spawnSync: the TLS fixture server runs in this Node process and
// needs an unblocked event loop to service the genuine CLI request. No shell.
export function runBoundedCli(binary,args,{cwd,env,timeout=15000,maxBytes=2*1024*1024}){
 return new Promise((resolve,reject)=>{
  const child=spawn(binary,args,{cwd,env,stdio:['ignore','pipe','pipe'],shell:false});
  const chunks=[];let bytes=0,failed=false;
  const fail=()=>{if(failed)return;failed=true;child.kill('SIGKILL');};
  const timer=setTimeout(fail,timeout);
  child.stdout.on('data',d=>{bytes+=d.length;if(bytes>maxBytes)fail();else chunks.push(d);});
  child.stderr.on('data',d=>{bytes+=d.length;if(bytes>maxBytes)fail();}); // never log token/CLI stderr
  child.on('error',()=>{clearTimeout(timer);reject(new Error('Genuine CLI could not start'));});
  child.on('close',(code,signal)=>{
   clearTimeout(timer);
   if(failed||signal||code!==0)return reject(new Error('Genuine CLI failed, timed out or exceeded bounded output'));
   resolve(Buffer.concat(chunks).toString('utf8'));
  });
 });
}

export async function prepareNativeForgePreflight({pins,env=process.env,observeRequest,comparison,writeComparison=false,aiReviewOnly=false,issueCreateOnly=false,securityContent=false}={}){
 assert.equal(process.platform,'linux');assert.equal(env.GITHUB_ACTIONS,'true');assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(env.RUNNER_OS,'Linux');assert.equal(env.GITHUB_REPOSITORY,'flowforever/GitEverything');
 assert.equal(env.GE_NATIVE_NETWORK_ISOLATED,'1');assert.ok(['forge','forge-gui','forge-gui-watch','forge-gui-mr','forge-gui-clipboard','forge-gui-security-clipboard','forge-gui-edge','forge-gui-mr-chat','forge-gui-mr-detach','forge-gui-queues','forge-gui-issues','forge-gui-mr-local','forge-gui-mr-local-missing','forge-gui-mr-local-ambiguous','forge-gui-mr-ai-review','forge-gui-review-default-account'].includes(env.GE_NATIVE_SCENARIO));
 const root=realpathSync(env.GE_NATIVE_DIR),rootStat=lstatSync(root);
 assert.equal(root,env.GE_NATIVE_DIR);assert.equal(path.dirname(root),realpathSync(env.RUNNER_TEMP));assert.match(path.basename(root),/^ge-native-/);
 assert.ok(rootStat.uid===process.getuid()&&rootStat.isDirectory()&&(rootStat.mode&0o077)===0);
 const proofPath=path.join(root,'network-isolation.json');
 const proofStat=lstatSync(proofPath);assert.ok(proofStat.isFile()&&!proofStat.isSymbolicLink()&&proofStat.nlink===1);
 validateProof(JSON.parse(readFileSync(proofPath,'utf8')),{sourceSha:env.GITHUB_SHA,githubRunId:env.GITHUB_RUN_ID,scenario:env.GE_NATIVE_SCENARIO,fixtureRoot:root,uid:process.getuid(),gid:process.getgid(),groups:process.getgroups(),privateNetns:readlinkSync('/proc/self/ns/net'),privateMountns:readlinkSync('/proc/self/ns/mnt'),interfaces:readdirSync('/sys/class/net'),procStatus:readFileSync('/proc/self/status','utf8')});
 const hostsPath=path.join(root,'forge-hosts');
 assert.equal(realpathSync(hostsPath),hostsPath);
 validateHostsMount(readFileSync('/proc/self/mountinfo','utf8'),lstatSync(hostsPath),lstatSync('/etc/hosts'));
 validateHosts(readFileSync('/etc/hosts','utf8'));
 const firstUnprivilegedPort=Number(readFileSync('/proc/sys/net/ipv4/ip_unprivileged_port_start','utf8').trim());
 assert.ok(Number.isInteger(firstUnprivilegedPort)&&firstUnprivilegedPort>=0&&firstUnprivilegedPort<=443,'Namespace must permit genuine unprivileged port 443 before privilege drop');
 // Require actual hosts mount resolution, never a DNS/host rewrite at runtime.
 for(const host of [GL,GH]){
  const hits=await lookup(host,{all:true,verbatim:true});assert.ok(hits.length>0&&hits.every(h=>h.address==='127.0.0.1'&&h.family===4));
 }
 const binaries={gh:executable('gh',pins?.gh),glab:executable('glab',pins?.glab)};
 for(const dir of ['gh-config','glab-config'])assert.deepEqual(readdirSync(path.join(root,dir)),[],'Fresh empty CLI configs required');
 const syntheticGlabHost=seedSyntheticGlabHost(root);
 const cert=createFixtureTls();
 const caPath=path.join(root,'forge-ca.pem');
 let f,caCreated=false;
 try{
  writeFileSync(caPath,cert.ca,{mode:0o600,flag:'wx'});caCreated=true;
  if(comparison){
   assert.ok(['forge-gui-mr','forge-gui-clipboard','forge-gui-security-clipboard','forge-gui-edge','forge-gui-mr-chat','forge-gui-mr-detach','forge-gui-queues','forge-gui-issues','forge-gui-mr-local','forge-gui-mr-local-missing','forge-gui-mr-local-ambiguous','forge-gui-mr-ai-review','forge-gui-review-default-account'].includes(env.GE_NATIVE_SCENARIO));
   assert.ok(comparison.repo.startsWith(root+'/')&&comparison.linked.startsWith(root+'/'));
   assert.ok(!issueCreateOnly||env.GE_NATIVE_SCENARIO==='forge-gui-issues');
   assert.ok(!securityContent||env.GE_NATIVE_SCENARIO==='forge-gui-security-clipboard');
   f=await startSignedForgeFixture({git:comparison,port:443,tls:cert.tls,standardPortIsolation:true,allowSyntheticWrites:writeComparison,allowAiReviewNote:aiReviewOnly,allowIssueCreate:issueCreateOnly,securityContent,observeRequest});
  }else f=await startForgeFixture({port:443,tls:cert.tls,observeRequest});
  await tlsProbe(cert.ca,GL,443);await tlsProbe(cert.ca,GH,443);
  const checks=[];
  for(const step of commandPlan()){
   const before=f.journal().length;
   const output=await runBoundedCli(binaries[step.tool],step.args,{cwd:path.join(root,'home'),env:fixtureEnvironment(env,root,caPath,step.tool)});
   verifyReply(step,output);
   const requests=f.journal().slice(before);
   if(step.kind==='version') assert.deepEqual(requests,[],'Version command must not make a fixture request');
   else if(step.kind==='auth')verifySyntheticGlabAuth(step,requests);
   else{
    const host=step.tool==='gh'?GH:GL;
    const route=step.kind==='user'?(step.tool==='gh'?'/api/v3/user':'/api/v4/user'):(step.tool==='gh'?'/api/graphql':'/api/v4/merge_requests');
    assert.ok(requests.some(r=>r.host===host&&r.path===route&&r.method===(route==='/api/graphql'?'POST':'GET')),'Missing actual CLI-specific fixture request');
    assert.ok(requests.every(r=>r.host===host),'Provider crossed fixture host');
   }
   checks.push({tool:step.tool,kind:step.kind,version:VERSIONS[step.tool],stdoutSha256:createHash('sha256').update(output).digest('hex'),
     verifiedRows:step.kind==='queue'?100:step.kind==='user'||step.kind==='auth'?1:0,requests,...(step.kind==='auth'?{syntheticHostConfig:syntheticGlabHost}: {})});
  }
  const journal=f.journal();
  for(const [host,route,method] of [[GL,'/api/v4/user','GET'],[GH,'/api/v3/user','GET'],[GL,'/api/v4/merge_requests','GET'],[GH,'/api/graphql','POST']])assert.ok(journal.some(r=>r.host===host&&r.path===route&&r.method===method));
  // Native app launcher must use these synthetic-only configs, and reuse the
  // same server, CA, and namespace. No real app scenario is implemented here.
  const childEnvironment={...fixtureEnvironment(env,root,caPath,'gh'),GITLAB_TOKEN:TOKEN};
  // Only the actual private clipboard lane receives in-process synthetic controls.
  // No network endpoint, app IPC or real credentials can call these.
  const clipboardControls=clipboardControlsFor(env.GE_NATIVE_SCENARIO,comparison,f);
  const accountBracketControls=accountBracketControlsFor(env.GE_NATIVE_SCENARIO,env.GE_NATIVE_CLIPBOARD_BRACKET_ONLY,comparison,f);
  const reviewDefaultControls=reviewDefaultControlsFor(env.GE_NATIVE_SCENARIO,comparison,f);
  const securityContentControls=securityContent?Object.freeze({setViewer(viewer){assert.ok(["fixture-user","fixture-next"].includes(viewer));f.setViewer(viewer);}}):undefined;
  return {childEnvironment,checks,journal:()=>f.journal(),clipboardControls,accountBracketControls,reviewDefaultControls,securityContentControls,close:async()=>{await f.close();cert.close();unlinkSync(caPath);}};
 }catch(e){if(f)await f.close();cert.close();if(caCreated)unlinkSync(caPath);throw e;}
}

// In-process disposable fixture adapter; deliberately no general provider or
// mutation access. Only exact actual clipboard lane may receive it.
export function clipboardControlsFor(scenario,comparison,f){
 if(scenario!=='forge-gui-clipboard'||!comparison)return undefined;
 assert.ok(f&&typeof f.setMrOutcome==='function'&&typeof f.holdMr==='function'&&typeof f.setViewer==='function');
 return Object.freeze({
  setOutcome(id,outcome){assert.ok(id===8&&['normal','missing-reviewers'].includes(outcome));f.setMrOutcome(id,outcome);},
  hold(id){assert.equal(id,12);return f.holdMr(id);},
  setViewer(viewer){assert.ok(['fixture-user','fixture-next'].includes(viewer));f.setViewer(viewer);}
 });
}

// Distinct account-bracket lane is opt-in only within the exact reviewed namespace.
export function accountBracketControlsFor(scenario,flag,comparison,f){
 if(flag===undefined)return undefined;
 assert.equal(scenario,'forge-gui-clipboard');assert.equal(flag,'1');assert.ok(comparison);
 assert.ok(f&&typeof f.holdAccountBracket==='function'&&typeof f.setViewer==='function');
 return Object.freeze({hold:()=>f.holdAccountBracket(),setViewer(viewer){assert.ok(['fixture-user','fixture-next'].includes(viewer));f.setViewer(viewer);}});
}

export function reviewDefaultControlsFor(scenario,comparison,f){
 if(scenario!=="forge-gui-review-default-account")return undefined;
 assert.ok(comparison&&comparison.localMode==="ambiguous"&&typeof f.setViewer==="function");
 return Object.freeze({setViewer(viewer){assert.ok(["fixture-user","fixture-next"].includes(viewer));f.setViewer(viewer);}});
}
