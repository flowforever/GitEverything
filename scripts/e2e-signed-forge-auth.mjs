// Normal saved synthetic CLI auth in a disposable Linux loopback namespace.
// No host trust store, actual user account, keychain, public network or
// product modification. The app receives private saved CLI configs, not
// credential environment overrides. Actual signed launch remains external.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {lookup} from 'node:dns/promises';
import {lstatSync,readFileSync,realpathSync,readdirSync,readlinkSync,mkdirSync,writeFileSync,unlinkSync} from 'node:fs';
import path from 'node:path';
import {GL,GH} from './e2e-native-forge-fixture.mjs';
import {createFixtureTls} from './e2e-native-forge-tls.mjs';
import {createSignedForgeGitFixture,startSignedForgeFixture} from './e2e-signed-forge-fixture.mjs';

const TOKEN='synthetic-e2e-token',viewer='fixture-user',sha=/^[a-f0-9]{64}$/;
export const cliAuthPlan=Object.freeze([
 {tool:'gh',login:['auth','login','--hostname',GH,'--with-token','--git-protocol','https','--insecure-storage'],identity:['api','--hostname',GH,'user']},
 {tool:'glab',login:['auth','login','--hostname',GL,'--stdin','--api-protocol','https','--git-protocol','https','--use-keyring=false'],identity:['api','--hostname',GL,'user']}
]);

export function verifyCliIdentity(tool,body){
 assert.ok(['gh','glab'].includes(tool));
 assert.equal(body[tool==='gh'?'login':'username'],viewer);
 assert.equal(body.id,1);
}
export function exactPinnedBinary(tool,pin,p){
 assert.ok(['gh','glab'].includes(tool)&&sha.test(pin.sha256)&&Number.isSafeInteger(pin.bytes)&&pin.bytes>0);
 assert.equal(realpathSync(p),p);assert.equal(path.basename(p),tool);
 const st=lstatSync(p);
 assert.ok(st.isFile()&&(st.mode&0o111)&&!(st.mode&0o022)&&st.size===pin.bytes);
 assert.equal(createHash('sha256').update(readFileSync(p)).digest('hex'),pin.sha256,'Exact genuine CLI pin mismatch');
 return p;
}
export function privateAuthEnvironment(root,binDir,ca){
 // Exact allowlist, no real GH/GitLab token, proxy, keychain DBus, netrc,
 // credential helper or global/system CA changes. A private Git config is
 // required because normal CLI login may configure its own credential helper.
 const dirs={HOME:'home',XDG_CONFIG_HOME:'config',XDG_CACHE_HOME:'cache',XDG_DATA_HOME:'data',
  GH_CONFIG_DIR:'gh-config',GLAB_CONFIG_DIR:'glab-config',TMPDIR:'tmp',SSL_CERT_DIR:'empty-certs'};
 const env={PATH:binDir+':/usr/bin:/bin',LANG:'C.UTF-8',LC_ALL:'C.UTF-8',SSL_CERT_FILE:ca,
  GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(root,'fixture.gitconfig'),
  GIT_TERMINAL_PROMPT:'0',GIT_ALLOW_PROTOCOL:'file',NO_PROXY:'*',GH_PROMPT_DISABLED:'1',
  GH_NO_UPDATE_NOTIFIER:'1',GH_NO_EXTENSION_UPDATE_NOTIFIER:'1',GLAB_CHECK_UPDATE:'false'};
 for(const [key,rel] of Object.entries(dirs)){
   const p=path.join(root,rel);assert.equal(realpathSync(p),p);
   const st=lstatSync(p);assert.ok(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o077)===0);
   env[key]=p;
 }
 assert.equal(realpathSync(ca),ca);
 assert.ok(lstatSync(ca).isFile()&&(lstatSync(ca).mode&0o077)===0);
 return env;
}
export function verifyNamespace({root,parentNet,parentMount}){
 assert.equal(process.platform,'linux');assert.equal(realpathSync(root),root);
 const st=lstatSync(root);assert.ok(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o077)===0);
 assert.match(parentNet,/^net:\[\d+\]$/);assert.match(parentMount,/^mnt:\[\d+\]$/);
 const net=readlinkSync('/proc/self/ns/net'),mount=readlinkSync('/proc/self/ns/mnt');
 assert.notEqual(net,parentNet,'not private network namespace');assert.notEqual(mount,parentMount,'not private mount namespace');
 // Reject on inability to inspect. Only fixture loopback, exact private
 // hosts file mounted read-only, and no non-loopback routes.
 assert.deepEqual(readdirSync('/sys/class/net').sort(),['lo']);
 assert.ok(!readFileSync('/proc/net/route','utf8').split('\n').some(l=>/^\S+\s+00000000/.test(l)));
 const hosts=readFileSync('/etc/hosts','utf8').split('\n').map(l=>l.split('#')[0].trim().split(/\s+/)).filter(r=>r[0]);
 assert.ok(hosts.every(r=>['127.0.0.1','::1'].includes(r[0])));
 for(const h of [GL,GH])assert.deepEqual(hosts.filter(r=>r.slice(1).includes(h)).map(r=>r[0]),['127.0.0.1']);
 const mountInfo=readFileSync('/proc/self/mountinfo','utf8').split('\n').filter(l=>l.split(' ')[4]==='/etc/hosts');
 assert.equal(mountInfo.length,1);assert.ok(mountInfo[0].split(' ')[5].split(',').includes('ro'));
 const staged=lstatSync(path.join(root,'forge-hosts')),actual=lstatSync('/etc/hosts');
 assert.ok(staged.isFile()&&!staged.isSymbolicLink()&&staged.dev===actual.dev&&staged.ino===actual.ino,'hosts bind not exact fixture');
 return {net,mount,onlyLoopback:true,privateReadOnlyHosts:true};
}
// Categorize only; never persist arbitrary CLI output, tokens or URLs.
export function classifyCliFailure(stderr,{killed=false,code=null,signal=null}={}){
 if(killed)return 'bounded-time-or-output-limit';
 if(/x509:|certificate (?:signed by unknown authority|verify failed)|tls handshake/i.test(stderr))return 'tls-trust-or-handshake';
 if(/no such host|lookup .*?:|name resolution/i.test(stderr))return 'dns-resolution';
 if(/connection refused|network is unreachable|i\/o timeout/i.test(stderr))return 'connection';
 if(/HTTP 401|401 Unauthorized/i.test(stderr))return 'http-401';
 if(/HTTP 403|403 Forbidden/i.test(stderr))return 'http-403';
 if(/HTTP 404|404 Not Found/i.test(stderr))return 'http-404';
 if(/missing required scopes?/i.test(stderr))return 'missing-token-scopes';
 if(/error retrieving current user/i.test(stderr))return 'current-user';
 if(/error validating token/i.test(stderr))return 'token-validation';
 return signal?'signal':Number.isInteger(code)?'cli-nonzero':'unknown';
}
// Pinned glab 1.105.0 login.go token branch writes configuration
// and returns without an HTTP call (commit 45c9976d, lines203–252).
// gh 2.94.0 validates scopes and viewer during its own login. Both
// still require a separate genuine saved-token online identity read.
export function verifyLoginProtocol(tool,requests){
 assert.ok(['gh','glab'].includes(tool));
 assert.ok(Array.isArray(requests));
 if(tool==='glab'){
   assert.deepEqual(requests,[],'glab pinned noninteractive token login must be config-only');
   return 'config-only';
 }
 assert.ok(requests.every(x=>x.host===GH),'CLI login crossed provider');
 assert.ok(requests.some(x=>x.path==='/api/v3/'&&x.method==='GET'&&x.status===200),'missing actual gh scope discovery');
 assert.ok(requests.some(x=>x.path==='/api/graphql'&&x.method==='POST'&&x.status===200),'missing actual gh viewer discovery');
 return 'scope-and-viewer-validated';
}
export function verifySavedIdentityProtocol(tool,body,requests){
 verifyCliIdentity(tool,body);
 const host=tool==='gh'?GH:GL;
 assert.ok(requests.some(x=>x.host===host&&x.method==='GET'&&x.path===(tool==='gh'?'/api/v3/user':'/api/v4/user')&&x.status===200),'missing actual saved identity HTTP request');
 assert.ok(requests.every(x=>x.host===host),'identity crossed provider');
}
function privateConfigDigest(config,allowMissing=false){
 try{
   const st=lstatSync(config);
   assert.equal(realpathSync(config),config);
   assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&st.size<1024*1024);
   return createHash('sha256').update(readFileSync(config)).digest('hex');
 }catch(e){if(allowMissing&&e.code==='ENOENT')return null;throw e;}
}
function runCli(binary,args,{cwd,env,input,timeout=15000}){
 return new Promise((resolve,reject)=>{
  const child=spawn(binary,args,{cwd,env,stdio:['pipe','pipe','pipe'],shell:false});
  let size=0,failed=false,out=[],err=[];
  const stop=()=>{failed=true;child.kill('SIGKILL');};
  const timer=setTimeout(stop,timeout);
  child.stdout.on('data',chunk=>{size+=chunk.length;if(size>1024*1024)stop();else out.push(chunk);});
  child.stderr.on('data',chunk=>{size+=chunk.length;if(size>1024*1024)stop();else err.push(chunk);});
  child.stdin.on('error',()=>{});child.stdin.end(input??'');
  child.on('error',()=>{clearTimeout(timer);reject(Error('Genuine CLI could not start'));});
  child.on('close',(code,signal)=>{clearTimeout(timer);if(failed||code!==0||signal)reject(Object.assign(Error('Genuine CLI auth/read failed without exposing credentials'),{category:classifyCliFailure(Buffer.concat(err).toString('utf8'),{killed:failed,code,signal}),exitCode:code}));else resolve(Buffer.concat(out).toString('utf8'));});
 });
}
export async function startSignedForgeAuthenticated({root,parentNet,parentMount,binDir,pins,observeRequest,observeAuthFailure}={}){
 const isolation=verifyNamespace({root,parentNet,parentMount});
 for(const host of [GL,GH]){
  const resolved=await lookup(host,{all:true,verbatim:true});
  assert.ok(resolved.length&&resolved.every(x=>x.address==='127.0.0.1'&&x.family===4));
 }
 const binaries=Object.fromEntries(cliAuthPlan.map(row=>[row.tool,exactPinnedBinary(row.tool,pins[row.tool],path.join(binDir,row.tool))]));
 // Do not reuse existing CLI identity/profile. Every directory created
 // exclusively in the disposable root. User's global files are never read.
 for(const n of ['home','config','cache','data','gh-config','glab-config','tmp','empty-certs'])mkdirSync(path.join(root,n),{mode:0o700});
 const cert=createFixtureTls(),ca=path.join(root,'forge-ca.pem');
 let fixture,git,phase="fixture";
 try{
   writeFileSync(ca,cert.ca,{mode:0o600,flag:'wx'});
   const env=privateAuthEnvironment(root,binDir,ca);
   git=createSignedForgeGitFixture(root);
   fixture=await startSignedForgeFixture({git,port:443,tls:cert.tls,standardPortIsolation:true,observeRequest});
   const checks=[];
   for(const row of cliAuthPlan){
     phase=row.tool+'-version-and-options';
     const binary=binaries[row.tool],host=row.tool==='gh'?GH:GL;
     const version=await runCli(binary,['--version'],{cwd:env.HOME,env});
     assert.match(version,new RegExp('^'+row.tool+'(?: version)? '+pins[row.tool].version.replaceAll('.','\\.')+'(?:\\s|$)'));
     // Read actual flags from the exact pinned binary (no network) instead
     // of assuming an older version implements supported CLI options.
     const help=await runCli(binary,['auth','login','--help'],{cwd:env.HOME,env});
     for(const flag of row.login.filter(x=>x.startsWith('--')))assert.ok(help.includes(flag.split('=')[0]),'Pinned CLI lacks reviewed login option '+flag);
     phase=row.tool+'-saved-login';
     const config=path.join(env[row.tool==='gh'?'GH_CONFIG_DIR':'GLAB_CONFIG_DIR'],row.tool==='gh'?'hosts.yml':'config.yml');
     const beforeConfig=privateConfigDigest(config,true);
     const start=fixture.journal().length;
     await runCli(binary,row.login,{cwd:env.HOME,env,input:TOKEN+'\n'});
     const loginRequests=fixture.journal().slice(start);
     const loginProtocol=verifyLoginProtocol(row.tool,loginRequests);
     assert.notEqual(privateConfigDigest(config),beforeConfig,'genuine saved CLI login did not create/update exact private config');
     phase=row.tool+'-saved-identity';
     const startRead=fixture.journal().length;
     // Same actual config and unchanged process-local CA, NO token provided
     // through environment/arguments/stdin on subsequent identity read.
     const result=await runCli(binary,row.identity,{cwd:env.HOME,env});
     const requests=fixture.journal().slice(startRead);
     verifySavedIdentityProtocol(row.tool,JSON.parse(result),requests);
     privateConfigDigest(config);
     // Never export or print the config: contains only disposable token.
     checks.push({tool:row.tool,host,version:pins[row.tool].version,account:viewer,id:1,
       savedLogin:true,loginProtocol,identityWithoutTokenEnv:true,loginRequests,requests});
   }
   return {isolation,fixture,git,environment:env,checks,async close(){await fixture.close();git.close();cert.close();unlinkSync(ca);}};
 }catch(e){if(observeAuthFailure)observeAuthFailure({phase,category:e.category??"fixture-assertion",exitCode:e.exitCode??null,journal:fixture?.journal()??[],outcome:"failed",baselineAdmission:false});if(fixture)await fixture.close();if(git)git.close();cert.close();try{unlinkSync(ca);}catch{}throw e;}
}
