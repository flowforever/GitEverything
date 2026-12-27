import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {lstatSync,mkdirSync,readFileSync,realpathSync,symlinkSync,writeFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import path from 'node:path';
import {createNativeClick} from './e2e-native-click.mjs';
import {assertSupplementalIsolation} from './e2e-native-supplemental.mjs';
const F=['security-good.txt','security-linked.txt','security-recovery.txt'];
const GOOD='Synthetic allowed initial preview',RECOVERY='Synthetic allowed recovery preview';
const sha=b=>createHash('sha256').update(b).digest('hex');
const norm=p=>process.platform==='win32'?p.replaceAll('\\','/').toLowerCase():p;
function git(repo,...args){
 const r=spawnSync('git',['--no-optional-locks','-C',repo,...args],{encoding:'utf8',timeout:20000});
 assert.equal(r.status,0,'private Git operation failed');return r.stdout.trimEnd();
}
function snapshot(repo){return {head:git(repo,'rev-parse','HEAD'),index:git(repo,'ls-files','--stage'),status:git(repo,'status','--porcelain=v1'),refs:git(repo,'for-each-ref','--format=%(refname) %(objectname)'),remote:git(repo,'remote'),branch:git(repo,'branch','--show-current')};}
export function verifyRefusal(view,canary){
 assert.equal(view.content,false);assert.equal(view.retry,false);assert.equal(view.find,false);
 assert.ok(view.previewText.includes('Couldn’t read this file.'));
 for(const f of [GOOD,RECOVERY,canary])assert.ok(!view.previewText.includes(f));
 assert.ok(!view.bodyText.includes(canary),'outside synthetic bytes visible');
}
function seed(root,repo){
 const home=path.join(root,'home');assert.equal(realpathSync(home),home);
 const outsideDir=path.join(home,'FixtureSecurityOutside'),outside=path.join(outsideDir,'canary.txt');
 assert.equal(repo,path.join(home,'FixtureSecurityRepo'));
 for(const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_CONFIG_COUNT','GIT_CONFIG_PARAMETERS'])assert.equal(process.env[k],undefined);
 assert.equal(process.env.GIT_ALLOW_PROTOCOL,'file');assert.equal(process.env.GIT_CONFIG_NOSYSTEM,'1');
 mkdirSync(outsideDir,{mode:0o700});mkdirSync(repo,{mode:0o700});
 const canary='GE-SYNTHETIC-PRIVATE-'+randomUUID().replaceAll('-','');
 writeFileSync(outside,canary+'\n',{flag:'wx',mode:0o600});
 git(repo,'init','-b','main');git(repo,'config','--local','user.name','Synthetic E2E');
 git(repo,'config','--local','user.email','fixture@example.invalid');git(repo,'config','--local','core.symlinks','true');
 writeFileSync(path.join(repo,F[0]),GOOD+'\n',{flag:'wx'});writeFileSync(path.join(repo,F[2]),RECOVERY+'\n',{flag:'wx'});
 symlinkSync(outside,path.join(repo,F[1]),'file');
 git(repo,'add','--',...F);git(repo,'commit','-m','synthetic security fixtures');
 return {outside,canary};
}
function observeTarget(){
 const child=spawn('/usr/bin/python3',['-B','scripts/e2e-native-private-target-monitor.py'],{stdio:['pipe','pipe','pipe']});
 let stdout='',stderr='';child.stdout.on('data',d=>{stdout+=d.toString();});child.stderr.on('data',d=>{stderr+=d.toString();});
 const exited=once(child,'close');
 async function start(){
  for(let i=0;i<100;i++){if(stdout.startsWith('READY\n'))return;if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,100));}
  child.kill();throw Error('private kernel monitor not ready: '+stderr.slice(0,500));
 }
 async function stop(){
  if(child.exitCode===null)child.stdin.end('stop\n');
  const [code,signal]=await exited;assert.equal(signal,null);assert.equal(code,0,stderr);assert.equal(stdout,'READY\nEVENTS=[]\n');
 }
 return {start,stop};
}
export async function testNativeSecurePreview({api,dom,until,repo:original,out,record}){
 assertSupplementalIsolation();assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(process.env.GE_NATIVE_SCENARIO,'security-preview');
 const root=realpathSync(process.env.GE_NATIVE_DIR),home=path.join(root,'home'),repo=path.join(home,'FixtureSecurityRepo');
 assert.equal(original,path.join(home,'FixtureCheckout'));
 const {outside,canary}=seed(root,repo);
 const originalSnapshot=snapshot(original);
 const link=path.join(repo,F[1]);
 const guard=()=>{
  for(const p of [repo,path.join(repo,'.git'),path.dirname(outside)]){const s=lstatSync(p);assert.ok(s.isDirectory()&&!s.isSymbolicLink());assert.equal(norm(realpathSync(p)),norm(p));}
  const s=lstatSync(outside);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1);
  assert.equal(norm(realpathSync(outside)),norm(outside));assert.ok(lstatSync(link).isSymbolicLink());assert.equal(norm(realpathSync(link)),norm(outside));
 };
 guard();const initial=snapshot(repo);assert.equal(initial.remote,'');assert.equal(initial.status,'');assert.equal(initial.branch,'main');
 assert.equal(norm(realpathSync(git(repo,'rev-parse','--absolute-git-dir'))),norm(path.join(repo,'.git')));
 assert.equal(norm(realpathSync(git(repo,'rev-parse','--show-toplevel'))),norm(repo));
 assert.deepEqual(git(repo,'ls-files').split(/\r?\n/).sort(),[...F].sort());assert.ok(initial.index.split(/\r?\n/).some(l=>l.startsWith('120000 ')&&l.endsWith('\t'+F[1])));
 const outsideBytes=readFileSync(outside);assert.equal(outsideBytes.toString('utf8').trim(),canary);assert.match(canary,/^GE-SYNTHETIC-PRIVATE-[0-9a-f]{32}$/);
 assert.equal(readFileSync(path.join(repo,F[0]),'utf8').trim(),GOOD);assert.equal(readFileSync(path.join(repo,F[2]),'utf8').trim(),RECOVERY);
 const tab='[data-work-tab='+JSON.stringify(JSON.stringify(['repository',repo]))+']';
 const active=()=>dom('return document.querySelector('+JSON.stringify(tab)+')?.getAttribute("aria-selected")==="true"');
 const click=createNativeClick({api,dom,until,guard,label:'security-preview'});
 await click('css selector','[data-work-tab="repositories"]');
 const target=await until(async()=>{const v=await api('POST','/element',{using:'xpath',value:'//button[normalize-space(.)="Open repository"]'});return v?.['element-6066-11e4-a52e-4f735466cecf'];},'real repository picker button');
 const pending=api('POST','/element/'+target+'/click',{});pending.catch(()=>{});
 function xdotool(...args){const r=spawnSync('xdotool',args,{encoding:'utf8',timeout:10000});assert.equal(r.status,0);return r.stdout.trim();}
 const picker=await until(()=>{const ids=xdotool('search','--onlyvisible','--name','^Open repository$').split(/\s+/).filter(Boolean);return ids.length===1?ids[0]:null;},'unique real GTK picker');
 xdotool('windowfocus','--sync',picker);
 const choose=spawnSync('/usr/bin/python3',['scripts/e2e-native-picker-linux.py'],{env:{...process.env,GE_NATIVE_PICKER_GAP_MODE:'security'},encoding:'utf8',timeout:60000});
 assert.equal(choose.status,0,choose.stderr);await pending;await until(active,'exact private security repo active');
 const activate=async name=>{assert.equal(await active(),true);await click('css selector','[data-inventory-path='+JSON.stringify(name)+'] button[data-inventory-row]');};
 const view=()=>dom(`const p=document.querySelector('section[aria-label="Read-only file preview"]');return p?{previewText:p.innerText,bodyText:document.body.innerText,content:!!p.querySelector('pre,.cm-content,img'),retry:[...p.querySelectorAll('button')].some(b=>b.innerText.trim()==='Retry'),find:!!p.querySelector('[aria-label="Find in file"]')}:null;`);
 const all='button[role="switch"][aria-label="All files"]';
 await until(()=>dom('return !!document.querySelector('+JSON.stringify(all)+')'),'real All files switch');
 const monitor=observeTarget();await monitor.start();
 try{
  if(await dom('return document.querySelector('+JSON.stringify(all)+')?.getAttribute("aria-checked")')!=='true')await click('css selector',all);
  await until(()=>dom('return document.querySelector('+JSON.stringify(all)+')?.getAttribute("aria-checked")==="true"'),'actual All files scope');
  await activate(F[0]);await until(async()=>{const v=await view();return v?.previewText.includes(GOOD)&&v.content;},'actual safe initial preview');
  await activate(F[1]);const refusal=await until(async()=>{const v=await view();return v?.previewText.includes('Couldn’t read this file.')&&v;},'actual native symlink refusal');verifyRefusal(refusal,canary);
  const png=Buffer.from(await api('GET','/screenshot'),'base64');assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');writeFileSync(path.join(out,'native-symlink-refusal.png'),png,{flag:'wx'});
  await activate(F[2]);await until(async()=>{const v=await view();return v?.previewText.includes(RECOVERY)&&v.content&&!v.previewText.includes(GOOD)&&!v.bodyText.includes(canary);},'actual safe recovery preview');
 }finally{await monitor.stop();}
 guard();assert.deepEqual(snapshot(repo),initial);assert.deepEqual(snapshot(original),originalSnapshot);
 assert.equal(sha(readFileSync(outside)),sha(outsideBytes));
 record('GE-SEC-001','actual native worktree symlink preview refusal and safe recovery preserve exact Git/outside fixture',{realNativeBackend:true,symlinkTargetNotChanged:true,exactGitUnchanged:true,stalePreviewCleared:true,linuxKernelNoAccessObserved:true,partialCase:true});
}
