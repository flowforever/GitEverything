// Separate Windows/macOS frozen native lane. No kernel no-access proof here;
// the real native Linux inotify case is intentionally not repeated.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,realpathSync,symlinkSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createNativeClick} from './e2e-native-click.mjs';
const FILES=['security-good.txt','security-linked.txt','security-recovery.txt'];
const GOOD='Synthetic allowed initial preview',RECOVERY='Synthetic allowed recovery preview';
const norm=p=>process.platform==='win32'?p.replaceAll('\\','/').toLowerCase():p;
const sha=b=>createHash('sha256').update(b).digest('hex');
function git(repo,...args){
 const r=spawnSync('git',['--no-optional-locks','-C',repo,...args],{encoding:'utf8',timeout:20000});
 assert.equal(r.status,0,'Private fixture Git operation failed');return r.stdout.trimEnd();
}
function snapshot(repo){return {head:git(repo,'rev-parse','HEAD'),index:git(repo,'ls-files','--stage'),status:git(repo,'status','--porcelain=v1'),refs:git(repo,'for-each-ref','--format=%(refname) %(objectname)'),remote:git(repo,'remote'),branch:git(repo,'branch','--show-current')};}
const directory=p=>{const s=lstatSync(p);assert.ok(s.isDirectory()&&!s.isSymbolicLink());assert.equal(norm(realpathSync(p)),norm(path.resolve(p)));if(process.platform!=='win32'){assert.equal(s.uid,process.getuid());assert.equal(s.mode&0o077,0);}};
function privateContext(){
 const e=process.env;
 assert.equal(e.GITHUB_ACTIONS,'true');assert.equal(e.RUNNER_ENVIRONMENT,'github-hosted');
 assert.ok(['darwin','win32'].includes(process.platform));assert.equal(e.RUNNER_OS,process.platform==='win32'?'Windows':'macOS');
 assert.equal(e.GE_NATIVE_DESKTOP_GIT_SCENARIO,'desktop-security-preview');
 assert.equal(e.GIT_ALLOW_PROTOCOL,'file');assert.equal(e.GIT_CONFIG_NOSYSTEM,'1');
 for(const k of ['GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','GITLAB_TOKEN','GLAB_TOKEN','GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_CONFIG_COUNT','GIT_CONFIG_PARAMETERS'])assert.equal(e[k],undefined);
 const root=realpathSync(e.GE_NATIVE_DIR),repo=path.join(root,'home','FixtureCheckout'),out=path.join(root,'home','FixtureSecurityOutside','canary.txt');
 assert.equal(norm(root),norm(path.resolve(e.GE_NATIVE_DIR)));assert.equal(norm(path.dirname(root)),norm(realpathSync(e.RUNNER_TEMP)));
 assert.match(path.basename(root),/^ge-native-(?:e2e-|mac\.)/);
 assert.equal(norm(path.resolve(e.GE_NATIVE_REPO)),norm(repo));
 for(const p of [root,path.join(root,'home'),repo,path.join(repo,'.git')])directory(p);
 assert.equal(norm(realpathSync(git(repo,'rev-parse','--show-toplevel'))),norm(repo));
 assert.equal(norm(realpathSync(git(repo,'rev-parse','--absolute-git-dir'))),norm(path.join(repo,'.git')));
 return {root,repo,out};
}
function absent(p){try{lstatSync(p);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}}
// Match the released repositoryDocumentId contract: normalize Windows path
// BEFORE JSON serialization, not the escaped JSON string itself. POSIX case
// remains significant. Runtime privateContext has already proved the path.
export function exactDesktopRepoTabKey(repo){
 assert.equal(typeof repo,'string');assert.ok(repo.length>0);
 const windows=/^(?:[a-z]:[\\/]|[\\/]{2})/i.test(repo);
 const normalized=(windows?repo.replace(/\\/g,'/').toLowerCase():repo).replace(/\/+$/,'');
 return JSON.stringify(['repository',normalized]);
}
export function verifyExactSelectedRepoTabs(selected,repo){
 return Array.isArray(selected)&&selected.length===1&&selected[0]===exactDesktopRepoTabKey(repo);
}
export function verifyDesktopSecureRefusal(view,secret){
 assert.equal(view.content,false);assert.equal(view.retry,false);assert.equal(view.find,false);
 assert.ok(view.previewText.includes('Couldn’t read this file.'));
 for(const f of [GOOD,RECOVERY,secret])assert.ok(!view.previewText.includes(f),'Stale or outside content visible');
 assert.ok(!view.bodyText.includes(secret),'Outside synthetic content visible');
}
function seed(){
 const {repo,out}=privateContext();
 const initial=snapshot(repo);assert.equal(initial.remote,'');assert.equal(initial.branch,'main');assert.equal(initial.status,' M e2e-file.txt');
 assert.deepEqual(git(repo,'ls-files').split(/\r?\n/),['e2e-file.txt']);
 for(const f of FILES)assert.ok(absent(path.join(repo,f)));assert.ok(absent(path.dirname(out)));
 mkdirSync(path.dirname(out),{mode:0o700});writeFileSync(out,'GE-SYNTHETIC-PRIVATE-'+randomUUID().replaceAll('-','')+'\n',{flag:'wx',mode:0o600});
 writeFileSync(path.join(repo,FILES[0]),GOOD+'\n',{flag:'wx',mode:0o600});
 writeFileSync(path.join(repo,FILES[2]),RECOVERY+'\n',{flag:'wx',mode:0o600});
 // A real symlink is mandatory. Windows EPERM is a blocked scenario, not a
 // reason to grant privilege, use a text surrogate or replace the assertion.
 symlinkSync(out,path.join(repo,FILES[1]),'file');
 assert.ok(lstatSync(path.join(repo,FILES[1])).isSymbolicLink());
 git(repo,'config','--local','core.symlinks','true');
 git(repo,'add','--',...FILES);git(repo,'commit','-m','synthetic security fixtures','--',...FILES);
 assert.equal(snapshot(repo).status,initial.status);
 console.log('PRIVATE_DESKTOP_SECURITY_PREVIEW_FIXTURE_READY');
}
export async function testDesktopSecurePreview({api,dom,until,repo:activeRepo,out:output,record}){
 const {repo,out}=privateContext();assert.equal(norm(activeRepo),norm(repo));
 const link=path.join(repo,FILES[1]);
 const guard=()=>{
  const c=privateContext();assert.deepEqual(c,{root:c.root,repo,out});
  directory(path.dirname(out));const s=lstatSync(out);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1);
  assert.equal(norm(realpathSync(out)),norm(out));assert.ok(lstatSync(link).isSymbolicLink());assert.equal(norm(realpathSync(link)),norm(out));
 };
 guard();const initial=snapshot(repo);assert.equal(initial.status,'');assert.equal(initial.remote,'');
 assert.deepEqual(git(repo,'ls-files').split(/\r?\n/).sort(),['e2e-file.txt',...FILES].sort());
 assert.ok(initial.index.split(/\r?\n/).some(l=>l.startsWith('120000 ')&&l.endsWith('\t'+FILES[1])));
 const bytes=readFileSync(out),secret=bytes.toString('utf8').trim();assert.match(secret,/^GE-SYNTHETIC-PRIVATE-[0-9a-f]{32}$/);
 const active=async()=>verifyExactSelectedRepoTabs(await dom('return [...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(e=>e.getClientRects().length>0).map(e=>e.getAttribute("data-work-tab"));'),repo);
 await until(active,'exact private desktop repo active');
 const click=createNativeClick({api,dom,until,guard,label:'desktop-security-preview'});
 const view=()=>dom(`const p=document.querySelector('section[aria-label="Read-only file preview"]');return p?{previewText:p.innerText,bodyText:document.body.innerText,content:!!p.querySelector('pre,.cm-content,img'),retry:[...p.querySelectorAll('button')].some(b=>b.innerText.trim()==='Retry'),find:!!p.querySelector('[aria-label="Find in file"]')}:null;`);
 const all='button[role="switch"][aria-label="All files"]';
 await until(()=>dom('return !!document.querySelector('+JSON.stringify(all)+')'),'actual All files switch');
 if(await dom('return document.querySelector('+JSON.stringify(all)+')?.getAttribute("aria-checked")')!=='true')await click('css selector',all);
 await until(()=>dom('return document.querySelector('+JSON.stringify(all)+')?.getAttribute("aria-checked")==="true"'),'actual All files scope');
 const activate=async file=>{assert.equal(await active(),true);await click('css selector','[data-inventory-path='+JSON.stringify(file)+'] button[data-inventory-row]');};
 await activate(FILES[0]);await until(async()=>{const v=await view();return v?.content&&v.previewText.includes(GOOD);},'actual initial allowed preview');
 await activate(FILES[1]);const refusal=await until(async()=>{const v=await view();return v?.previewText.includes('Couldn’t read this file.')&&v;},'actual desktop native symlink refusal');
 verifyDesktopSecureRefusal(refusal,secret);
 const png=Buffer.from(await api('GET','/screenshot'),'base64');assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 writeFileSync(path.join(output,'native-desktop-symlink-refusal.png'),png,{flag:'wx'});
 await activate(FILES[2]);await until(async()=>{const v=await view();return v?.content&&v.previewText.includes(RECOVERY)&&!v.previewText.includes(GOOD)&&!v.bodyText.includes(secret);},'actual safe recovery preview');
 guard();assert.deepEqual(snapshot(repo),initial);assert.equal(sha(readFileSync(out)),sha(bytes));
 record('GE-SEC-001','actual desktop native tracked outside symlink refusal and safe recovery preserve exact Git/outside fixture',{realNativeBackend:true,actualTrackedSymlink:true,symlinkTargetNotChanged:true,exactGitUnchanged:true,stalePreviewCleared:true,kernelNoAccessObserved:false,partialCase:true});
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){assert.deepEqual(process.argv.slice(2),['--seed']);seed();}
