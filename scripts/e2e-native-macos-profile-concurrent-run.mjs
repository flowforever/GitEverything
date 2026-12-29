// Dedicated immutable native Mac concurrent-profile partial journey. No app
// compilation. Activation requires separate exact scope + immutable producer
// fetch/stage before launch. Never use on an ordinary desktop or user profile.
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,realpathSync,lstatSync,mkdirSync,readFileSync,writeFileSync,openSync,closeSync,rmSync,existsSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {seedMacConcurrentProfile,runMacConcurrentProfile} from './e2e-native-macos-profile-concurrent.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const pin='363ac82c61cd18391d78126a4ca773cfb1eea8ed397bb25a391906a9a0770497';
const branch='refs/heads/test/e2e-native-macos-profile-concurrent';
const scenario='desktop-profile-concurrent';
function host(){const e=process.env;assert.equal(process.platform,'darwin');for(const [k,v] of Object.entries({GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'macOS',GITHUB_REPOSITORY:'flowforever/GitEverything',GITHUB_REPOSITORY_ID:'1460836179',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:branch,GITHUB_WORKFLOW_REF:'flowforever/GitEverything/.github/workflows/e2e-regression.yml@'+branch,GE_FROZEN_DESKTOP_SCENARIO:scenario,GE_MAC_PROFILE_CONCURRENT:'1',GE_MAC_RUNTIME_REUSE_PILOT:'true'}))assert.equal(e[k],v,k);assert.ok(!e.GH_TOKEN&&!e.GITHUB_TOKEN);}
function callExe(bin,args,env=process.env){return execFileSync(bin,args,{env,encoding:'utf8',timeout:15000,maxBuffer:1024*1024});}
function noListener(){try{callExe('/usr/sbin/lsof',['-nP','-iTCP:4444','-sTCP:LISTEN']);return false;}catch(e){if(e.status!==1||String(e.stdout||'').trim()||String(e.stderr||'').trim())throw e;return true;}}
function exactPids(bin){return callExe('/bin/ps',['-axo','pid=,comm=']).split('\n').flatMap(line=>{const m=/^\s*(\d+)\s+(.+)$/.exec(line);return m?.[2]===bin?[Number(m[1])]:[];});}
function until(fn,label,ms=35000){return (async()=>{const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await delay(125);}throw Error('Timed out '+label+(last?': '+last.message:''));})();}
function privateDir(p){mkdirSync(p,{mode:0o700});assert.equal(realpathSync(p),p);}
function readOwned(p){const s=lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.uid===process.getuid()&&realpathSync(p)===p);return readFileSync(p);}
function gitRaw(repo,...args){return callExe('/usr/bin/git',['--no-optional-locks','-C',repo,...args]);}
function git(repo,...args){return gitRaw(repo,...args).trim();}
function gitState(repo){assert.equal(git(repo,'rev-parse','--show-toplevel'),repo);assert.equal(git(repo,'remote'),'');const common=git(repo,'rev-parse','--path-format=absolute','--git-common-dir'),admin=git(repo,'rev-parse','--absolute-git-dir');assert.equal(realpathSync(common),common);assert.equal(realpathSync(admin),admin);return {head:git(repo,'rev-parse','HEAD'),tree:git(repo,'rev-parse','HEAD^{tree}'),branch:git(repo,'branch','--show-current'),refs:sha(gitRaw(repo,'show-ref')),status:gitRaw(repo,'status','--porcelain=v1','--untracked-files=all'),worktrees:sha(gitRaw(repo,'worktree','list','--porcelain')),cached:sha(gitRaw(repo,'diff','--cached','--binary')),workdiff:sha(gitRaw(repo,'diff','--binary')),common,admin,bytes:sha(readOwned(path.join(repo,'e2e-file.txt')))};}
function writeNew(out,name,obj){writeFileSync(path.join(out,name+'.json'),JSON.stringify(obj,null,2),{flag:'wx',mode:0o600});}
async function run(){
 host();callExe('/usr/bin/env',['python3','-B','scripts/e2e-native-macos-profile-concurrent-scope.py','row']);process.umask(0o077);const temp=realpathSync(process.env.RUNNER_TEMP),root=realpathSync(mkdtempSync(path.join(temp,'ge-native-mac.'))),home=path.join(root,'home'),profile=path.join(root,'profile'),bin=path.join(root,'gitdesktop'),repo=path.join(home,'FixtureCheckout'),other=path.join(home,'FixtureSibling'),linked=path.join(home,'FixtureSessionWorktree'),out=path.join(temp,'ge-native-frozen-macos-desktop-profile-concurrent-evidence');
 assert.equal(process.env.GE_E2E_OUTPUT_DIR,out);assert.equal(realpathSync(out),out);for(const p of [home,profile,repo,other])privateDir(p);
 Object.assign(process.env,{GE_NATIVE_DIR:root,GE_NATIVE_BIN:bin,GE_NATIVE_PROFILE:profile,GD_SETTINGS_DIR:profile,GE_FROZEN_DESKTOP_RUNTIME:'1',GE_NATIVE_PARENT_PID:String(process.pid)});
 let child,helper,held,normal=false,retired=false,forced=false,seedExpected,initialGit,session;
 try{
  // The separate authenticated acquisition step must leave this exact staged
  // immutable artifact; stage independently rechecks its original producer.
  callExe('/usr/bin/env',['python3','-B','scripts/e2e-native-macos-profile-concurrent-frozen.py','stage',path.join(temp,'ge-frozen-desktop-input-macos'),root,out]);
  assert.equal(sha(readOwned(bin)),pin);const proof=JSON.parse(readOwned(path.join(out,'frozen-desktop-provenance.json')));assert.equal(proof.historicalBuild.artifact.artifactId,17978399962);assert.equal(proof.historicalBuild.binarySha256,pin);assert.equal(proof.scenario,scenario);assert.equal(proof.currentTest.source,process.env.GITHUB_SHA);
  for(const k of Object.keys(process.env))if(/^(GH|GLAB|GITLAB|GITHUB_ENTERPRISE|CODEX|OPENAI|ANTHROPIC|OPENCODE|PI_AGENT)_/.test(k)||/^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG.*)$/.test(k)||/^(SSH_AUTH_SOCK|GITHUB_TOKEN|GITHUB_PAT|GIT_ASKPASS|SSH_ASKPASS|AWS_.*|AZURE_.*|GOOGLE_APPLICATION_CREDENTIALS)$/.test(k))delete process.env[k];
  const gh=path.join(root,'gh-config'),glab=path.join(root,'glab-config');privateDir(gh);privateDir(glab);
  Object.assign(process.env,{HOME:home,CFFIXED_USER_HOME:home,GH_CONFIG_DIR:gh,GLAB_CONFIG_DIR:glab,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_ALLOW_PROTOCOL:'file',GIT_AUTHOR_NAME:'GitEverything Test',GIT_COMMITTER_NAME:'GitEverything Test',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_EMAIL:'test@example.invalid',GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GH_PROMPT_DISABLED:'1',HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1',ALL_PROXY:'http://127.0.0.1:1',NO_PROXY:'127.0.0.1,localhost',GD_SETTINGS_DIR:profile,TAURI_WEBDRIVER_PORT:'4444',LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8',GE_NATIVE_WEBVIEW_ID:randomBytes(16).toString('hex')});
  for(const p of [repo,other]){git(p,'init','-b','main');writeFileSync(path.join(p,'e2e-file.txt'),'old exact fixture\nsecond line\n',{flag:'wx',mode:0o600});git(p,'add','e2e-file.txt');git(p,'commit','-m','synthetic initial fixture');}
  const head=git(repo,'rev-parse','HEAD');git(repo,'worktree','add','-b','gd/session/e2e-fixture-kept-session',linked);writeFileSync(path.join(repo,'e2e-file.txt'),'new exact fixture\nsecond line\n');
  const snapshot=()=>({primary:gitState(repo),sibling:gitState(other),kept:gitState(linked)});initialGit=snapshot();
  assert.equal(initialGit.kept.head,head);assert.equal(initialGit.kept.common,initialGit.primary.common);assert.notEqual(initialGit.sibling.common,initialGit.primary.common);assert.equal(initialGit.kept.branch,'gd/session/e2e-fixture-kept-session');assert.equal(initialGit.primary.status,' M e2e-file.txt\n');assert.equal(initialGit.sibling.status,'');assert.equal(initialGit.kept.status,'');
  seedExpected=seedMacConcurrentProfile({root,profile,repo,other,linked,head,assertClosedFixture:()=>{assert.deepEqual(exactPids(bin),[]);assert.ok(noListener());assert.deepEqual(snapshot(),initialGit);}});
  helper=path.join(root,'profile-owned-observer');const src='test/e2e/native/portable/e2e-native-macos-profile-concurrent-observer';
  // Only native helper compilation needs more time on a fresh Intel runner.
  execFileSync('/usr/bin/swiftc',['-import-objc-header',src+'.h','-framework','AppKit','-framework','CoreGraphics',src+'.swift','-o',helper],{env:process.env,encoding:'utf8',timeout:120000,maxBuffer:1024*1024});assert.equal(realpathSync(helper),helper);
  // Product child gets only exact clean synthetic runtime variables. In
  // particular no ambient GitHub Actions, auth, cloud or remote credentials.
  const appEnv={PATH:'/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin'};
  for(const k of ['HOME','CFFIXED_USER_HOME','GH_CONFIG_DIR','GLAB_CONFIG_DIR','GIT_CONFIG_NOSYSTEM','GIT_CONFIG_GLOBAL','GIT_ALLOW_PROTOCOL','GIT_AUTHOR_NAME','GIT_COMMITTER_NAME','GIT_AUTHOR_EMAIL','GIT_COMMITTER_EMAIL','GIT_TERMINAL_PROMPT','GCM_INTERACTIVE','GH_PROMPT_DISABLED','HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','GD_SETTINGS_DIR','TAURI_WEBDRIVER_PORT','LANG','LC_ALL','GE_NATIVE_WEBVIEW_ID','GE_FROZEN_DESKTOP_RUNTIME','GITHUB_ACTIONS','RUNNER_OS','RUNNER_TEMP','GE_MAC_RUNTIME_REUSE_PILOT','GE_NATIVE_DIR','GE_NATIVE_PROFILE'])appEnv[k]=process.env[k];
  const fd=openSync(path.join(out,'app.log'),'wx',0o600);try{child=spawn(bin,[],{cwd:root,env:appEnv,stdio:['ignore',fd,fd]});}finally{closeSync(fd);}
  assert.ok(Number.isSafeInteger(child.pid));process.env.GE_NATIVE_PID=String(child.pid);
  const identity=()=>JSON.parse(callExe(helper,['identity']));
  held=await until(()=>identity(),'exact direct child/kernel identity');
  function alive(){assert.deepEqual(identity(),held);assert.equal(held.parent,String(process.pid));assert.equal(held.pid,String(child.pid));assert.equal(held.binary,bin);assert.equal(sha(readOwned(bin)),pin);assert.deepEqual(exactPids(bin),[child.pid]);}
  const assertLauncher=()=>{alive();const matches=callExe('/usr/sbin/lsof',['-nP','-a','-p',String(child.pid),'-iTCP:4444','-sTCP:LISTEN','-Fn']).split('\n').filter(x=>x.startsWith('n'));assert.deepEqual(matches,['n127.0.0.1:4444']);const log=readOwned(path.join(out,'app.log')).toString('utf8').split('\n');assert.ok(log.includes('GE_NATIVE_RUNTIME_PROFILE_APPLIED='+profile)&&log.includes('GE_NATIVE_WEBVIEW_ID_APPLIED='+process.env.GE_NATIVE_WEBVIEW_ID));};
  await until(()=>{assertLauncher();return true;},'owned actual loopback listener',120000);
  const driver=async(method,url,body)=>{assertLauncher();const response=await fetch('http://127.0.0.1:4444'+url,{method,redirect:'error',headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});if(response.status===204)return null;const j=await response.json();if(!response.ok||j.value?.error)throw Error(url+' '+JSON.stringify(j.value));return j.value;};
  await until(async()=>(await driver('GET','/status'))?.ready,'actual native driver');session=await driver('POST','/session',{capabilities:{alwaysMatch:{browserName:'tauri','wdio:tauriServiceOptions':{windowLabel:'main'}}}});assert.match(session.sessionId,/^[a-zA-Z0-9-]+$/);
  const api=(m,u,b)=>driver(m,'/session/'+session.sessionId+u,b),dom=(script,args=[])=>api('POST','/execute/sync',{script,args});
  const resolved=await api('POST','/execute/async',{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});assert.equal(typeof resolved,'string');assert.equal(realpathSync(resolved),profile);
  const observe=()=>JSON.parse(callExe(helper,[]));
  const geometry=()=>api('POST','/execute/async',{args:[],script:"const done=arguments[arguments.length-1],w=window.__TAURI_INTERNALS__,label=w?.metadata?.currentWindow?.label;if(!label||!document.hasFocus()){done(null);return;}const q=k=>w.invoke('plugin:window|'+k,{label});Promise.all([q('outer_position'),q('outer_size')]).then(([p,s])=>done(document.hasFocus()&&w.metadata.currentWindow.label===label?{label,bounds:[p.x,p.y,p.x+s.width,p.y+s.height]}:null),()=>done(null));"});
  const ownedWindow=({handle,label,count,priorId})=>until(async()=>{assertLauncher();const a=observe(),h=await api('GET','/window'),g=await geometry(),b=observe();assertLauncher();if(!same(a,b)||h!==handle||!g||!same(a.identity,held)||a.windows.length!==count||a.readOnly!==true||a.nativeInputPosted!==false)return false;if(label==='main'?g.label!=='main':!g.label.startsWith(label))return false;const rows=a.windows.filter(w=>same(w.bounds,g.bounds)&&w.pid===held.pid);if(rows.length!==1||rows[0].id!==a.foreground||(priorId&&rows[0].id!==priorId))return false;return {handle,label:g.label,id:rows[0].id,identity:held};},'exact current owned foreground/window');
  let receipt;await runMacConcurrentProfile({root,profile,repo,other,out,api,dom,until,ownedWindow,gitSnapshot:snapshot,assertLauncher,seedExpected,recordResult:r=>{receipt=r;}});
  assert.ok(receipt&&receipt.caseAdmitted===false);assert.deepEqual(snapshot(),initialGit);
  const last=receipt.observations.at(-1);assertLauncher();await driver('DELETE','/session/'+session.sessionId);session=null;assertLauncher();
  const quit=JSON.parse(callExe(helper,['quit',held.start,last.window]));assert.equal(quit.normalQuitRequested,true);assert.equal(quit.forceTerminate,false);
  await until(()=>child.exitCode!==null||child.signalCode!==null,'actual normal owned app exit');assert.equal(child.exitCode,0);assert.equal(child.signalCode,null);normal=true;
  assert.deepEqual(exactPids(bin),[]);assert.ok(noListener());retired=true;
  assert.deepEqual(snapshot(),initialGit);
  writeNew(out,'normal-exit',{normal,retired,forced:false,identity:held,caseAdmitted:false});rmSync(root,{recursive:true,force:false});assert.ok(!existsSync(root));writeNew(out,'cleanup-complete',{normal:true,retired:true,forced:false,rootRemoved:true,caseAdmitted:false});
 }catch(e){
  // Never destroy the private fixture or signal a recycled PID. A failure may
  // retain private synthetic bytes only on the disposable runner.
  if(child&&child.exitCode===null&&child.signalCode===null){if(held){try{const current=JSON.parse(callExe(helper,['identity']));if(same(current,held)&&held.parent===String(process.pid)){forced=true;child.kill('SIGTERM');await until(()=>child.exitCode!==null||child.signalCode!==null,'owned child cleanup',5000);}}catch{}}child.unref();}
  writeNew(out,'failure-cleanup',{normal,retired,forced,rootRetained:existsSync(root),caseAdmitted:false});throw e;
 }
}
await run();
