// Actual frozen Windows WebView2 fresh lifecycle, no seeded profile, no app build.
// Same real Create/Settings/reopen journey previously proved on WKWebView.
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync,writeFileSync,realpathSync,lstatSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {createNativeClick} from './e2e-native-click.mjs';
import {decodeScreenshot,paletteReady,normalizeFixturePath} from './e2e-native-app-preferences-winmac.mjs';
import {canonicalLocalWindowsPath as norm,exactWindowsProfileMarker} from './e2e-native-windows-fresh-repo.mjs';
import {validateFrozenDesktopProof} from './e2e-native-desktop-frozen-proof.mjs';
import {sourceIdentity} from './e2e-source-identity.mjs';
import {readSettingsDamageState,settingsDamageState} from './e2e-native-app-global.mjs';
const name='FreshLifecycleRepo',scenario='desktop-app-restart-windows',ref='refs/heads/test/e2e-native-functional-frozen-windows-app-lifecycle';
const exact=(a,b)=>JSON.stringify(a)===JSON.stringify(b),hash=b=>createHash('sha256').update(b).digest('hex');
export function durableSettings(s,repo,close=false){return Boolean(norm(repo))&&Array.isArray(s?.recentRepos)&&s.recentRepos.length===1&&norm(s.recentRepos[0]?.path)===norm(repo)&&(!close||s.closeToTray===false);}
export function restoredSurface(s,repo){return Boolean(norm(repo))&&exact(s?.active,['repositories'])&&Array.isArray(s.rows)&&s.rows.length===1&&norm(s.rows[0])===norm(repo)&&s.options===1&&s.repoTabCount===0;}
export function exactOpened(s,repo){return Boolean(norm(repo))&&exact(s?.active,[JSON.stringify(['repository',normalizeFixturePath(repo,'win32')])])&&s.repoTabs===1&&s.cleaned===true;}
function ps(command){const r=spawnSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8',timeout:15000});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
function scope(){
 const e=process.env;assert.equal(process.platform,'win32');assert.equal(e.GITHUB_ACTIONS,'true');assert.equal(e.RUNNER_OS,'Windows');assert.equal(e.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(e.GITHUB_REPOSITORY,'flowforever/GitEverything');assert.equal(e.GITHUB_REF,ref);assert.equal(e.GITHUB_EVENT_NAME,'workflow_dispatch');assert.equal(e.GITHUB_RUN_ATTEMPT,'1');assert.equal(e.GE_FROZEN_DESKTOP_SCENARIO,scenario);assert.equal(e.GE_FROZEN_DESKTOP_RUNTIME,'1');
 const root=realpathSync(e.GE_NATIVE_DIR),profile=path.join(root,'profile'),home=path.join(root,'home'),repo=path.join(home,name),out=realpathSync(e.GE_E2E_OUTPUT_DIR),bin=path.join(root,'gitdesktop.exe');
 assert.equal(norm(root),norm(e.GE_NATIVE_DIR));assert.equal(norm(path.dirname(root)),norm(realpathSync(e.RUNNER_TEMP)));assert.match(path.basename(root),/^ge-native-e2e-[a-f0-9]{32}$/);for(const [a,b] of [[e.GE_NATIVE_PROFILE,profile],[e.GD_SETTINGS_DIR,profile],[e.GE_NATIVE_BIN,bin],[e.WEBVIEW2_USER_DATA_FOLDER,path.join(root,'webview2')],[out,path.join(realpathSync(e.RUNNER_TEMP),'ge-native-frozen-windows-app-restart-evidence')]])assert.equal(norm(a),norm(b));
 for(const q of [root,profile,home,bin]){const st=lstatSync(q);assert.ok(!st.isSymbolicLink());assert.equal(norm(realpathSync(q)),norm(q));}
 assert.equal(e.GIT_ALLOW_PROTOCOL,'file');assert.equal(norm(e.GIT_CONFIG_GLOBAL),norm(path.join(root,'gitconfig')));assert.equal(e.HTTP_PROXY,'http://127.0.0.1:1');assert.equal(e.HTTPS_PROXY,e.HTTP_PROXY);assert.equal(e.ALL_PROXY,e.HTTP_PROXY);
 for(const k of ['GH_TOKEN','GITHUB_TOKEN','GLAB_TOKEN','GITLAB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','GITHUB_PAT','GH_HOST','GL_HOST','GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR'])assert.ok(!e[k]);
 const pid=Number(e.GE_NATIVE_PID),generation=e.GE_NATIVE_GENERATION;assert.ok(Number.isSafeInteger(pid)&&pid>1);assert.match(generation,/^[0-9]+$/);
 const p=ps('$ErrorActionPreference="Stop";$p=Get-Process -Id '+pid+';$s=@(Get-NetTCPConnection -LocalPort 4444 -State Listen);@{path=$p.Path;pid=$p.Id;generation=$p.StartTime.ToUniversalTime().Ticks.ToString();listeners=@($s|ForEach-Object {@{pid=$_.OwningProcess;address=$_.LocalAddress}})}|ConvertTo-Json -Depth 4 -Compress');
 assert.equal(p.pid,pid);assert.equal(norm(p.path),norm(bin));assert.equal(p.generation,generation);assert.deepEqual(p.listeners,[{pid,address:'127.0.0.1'}]);return {root,profile,home,repo,out,bin,pid,generation};
}
function verify(f,identity,instrumentation){const raw=readFileSync(path.join(f.out,'frozen-desktop-manifest.json'));const proof=JSON.parse(readFileSync(path.join(f.out,'frozen-desktop-provenance.json'),'utf8'));assert.equal(proof.scenario,scenario);assert.equal(proof.historicalBuild.artifact.artifactId,17978790862);assert.equal(proof.historicalBuild.binarySha256,'cf056fa4bb7f0815376585847ff4e2e02315fc60af6494b797da86d5739dcfb0');validateFrozenDesktopProof(proof,JSON.parse(raw),raw,instrumentation,identity,hash(readFileSync(f.bin)));const log=readFileSync(path.join(f.out,'app-'+(process.argv[2]==='duplicate'?'first':process.argv[2])+'-err.log'),'utf8');assert.ok(exactWindowsProfileMarker(log,f.profile));}
function git(f,...args){const r=spawnSync('git',['--no-optional-locks','-C',f.repo,...args],{encoding:'utf8',timeout:15000});assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
function snapshot(f){assert.equal(norm(realpathSync(f.repo)),norm(f.repo));assert.equal(norm(git(f,'rev-parse','--show-toplevel')),norm(f.repo));assert.equal(git(f,'remote'),'');const head=git(f,'rev-parse','HEAD');assert.match(head,/^[0-9a-f]{40}$/);assert.equal(git(f,'branch','--show-current'),'main');assert.equal(git(f,'status','--porcelain'),'');assert.equal(git(f,'show','HEAD:README.md'),'# '+name);const readme=readFileSync(path.join(f.repo,'README.md'),'utf8');assert.equal(readme,'# '+name+'\n');return {head,tree:git(f,'rev-parse','HEAD^{tree}'),branch:'main',status:'',readme};}
const readSettings=f=>JSON.parse(readFileSync(path.join(f.profile,'settings.json'),'utf8')).settings;
const write=(f,n,data)=>writeFileSync(path.join(f.out,n+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
async function run(phase){
 assert.ok(['first','restored','duplicate'].includes(phase));
 const f=scope(),identity=sourceIdentity(),instrumentation=JSON.parse(readFileSync(path.join(f.out,'test-instrumentation.json'),'utf8'));verify(f,identity,instrumentation);
 const call=async(method,url,body)=>{const r=await fetch('http://127.0.0.1:4444'+url,{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});if(r.status===204)return null;const j=await r.json();assert.ok(r.ok&&!j.value?.error,JSON.stringify(j.value));return j.value;};
 const until=async(fn,label,ms=35000)=>{const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e}await delay(125);}throw Error('Timed out '+label+(last?': '+last.message:''));};
 await until(async()=>(await call('GET','/status'))?.ready,'actual native driver',120000);
 const s=await call('POST','/session',{capabilities:{alwaysMatch:{browserName:'tauri','wdio:tauriServiceOptions':{windowLabel:'main'}}}});assert.ok(s.sessionId);const api=(m,u,b)=>call(m,'/session/'+s.sessionId+u,b),dom=(script,args=[])=>api('POST','/execute/sync',{script,args});

 try{
  await until(()=>dom("return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'"),'native main window',120000);
  const resolved=await api('POST','/execute/async',{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});assert.equal(norm(resolved),norm(f.profile));assert.equal(norm(realpathSync(resolved)),norm(f.profile));
  const handles=await api('GET','/window/handles');assert.equal(handles.length,1);assert.equal(await api('GET','/window'),handles[0]);
  const click=createNativeClick({api,dom,until,guard:()=>scope(),label:'actual Windows restart '+phase}),css=x=>click('css selector',x),text=x=>click('xpath','//button[normalize-space(.)='+JSON.stringify(x)+']');
  const shot=async n=>writeFileSync(path.join(f.out,n+'.png'),decodeScreenshot(await api('GET','/screenshot')),{flag:'wx'});
  const active=()=>dom('return [...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]")).map(n=>n.dataset.workTab)');
  const repos=async()=>{if(!exact(await active(),['repositories']))await css('[data-work-tab="repositories"]');await until(async()=>exact(await active(),['repositories'])&&await dom('return [...document.querySelectorAll("button")].filter(b=>b.getClientRects().length>0&&!b.disabled&&b.textContent.trim()==="Open repository").length===1'),'actual Repositories/Welcome');};
  const rows=()=>dom('return [...document.querySelectorAll("#repo-list-listbox [data-repo-path]")].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.repoPath)');
  const tabs=()=>dom('return [...document.querySelectorAll("[data-work-tab]")].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.workTab)');
  const opened=async()=>({active:await active(),repoTabs:(await tabs()).filter(x=>x===JSON.stringify(['repository',normalizeFixturePath(f.repo,'win32')])).length,cleaned:git(f,'status','--porcelain')===''});
  const fill=async(selector,value)=>{const id=await css(selector);await until(()=>dom('return document.hasFocus()&&document.activeElement===document.querySelector(arguments[0])&&document.activeElement.value===""',[selector]),'exact empty input focus');await api('POST','/element/'+id+'/value',{text:value,value:[...value]});await until(()=>dom('return document.querySelector(arguments[0])?.value===arguments[1]',[selector,value]),'exact input readback');};
  if(phase==='duplicate'){
   const first=JSON.parse(readFileSync(path.join(f.out,'first.json'),'utf8'));assert.equal(first.pid,f.pid);assert.equal(first.generation,f.generation);assert.equal(first.root,f.root);assert.equal(first.profile,f.profile);
   await until(async()=>exact(await active(),['settings'])&&durableSettings(readSettings(f),f.repo,true),'same actual primary Settings and durable single registration after duplicate');
   assert.deepEqual(snapshot(f),first.git);await shot('after-duplicate-primary');write(f,'duplicate-primary',{phase,source:identity,pid:f.pid,generation:f.generation,registration:true,active:['settings'],git:snapshot(f)});return;
  }
  await repos();
  if(phase==='first'){
   assert.deepEqual(await rows(),[]);assert.ok(!existsSync(f.repo));await shot('fresh-welcome');
   await text('Create');const dlg='[role="dialog"]';
   await until(()=>dom('return document.querySelector(arguments[0])?.innerText.includes("Create a new repository")',[dlg]),'actual Create dialog');
   await fill(dlg+' input[placeholder="repository name"]',name);
   await fill(dlg+' input[placeholder="Type, paste, or choose a folder…"]',f.home);
   assert.ok(!existsSync(f.repo));await shot('fresh-create-form');await text('Create repository');
   await until(async()=>existsSync(path.join(f.repo,'.git'))&&exactOpened(await opened(),f.repo),'actual created repo active');
   const initial=snapshot(f);await until(()=>durableSettings(readSettings(f),f.repo),'actual durable registration');await shot('fresh-repo-open');
   // Navigate via actual palette; choose close-to-tray=false and persist via Save.
   const modes=['horizontal','vertical','compact'];let mode=await dom('return document.querySelector("button.work-layout-toggle")?.dataset.layout');assert.ok(modes.includes(mode));
   for(let i=0;i<3&&mode!=='vertical';i++){await css('button.work-layout-toggle[data-layout='+JSON.stringify(mode)+']');mode=modes[(modes.indexOf(mode)+1)%3];await until(()=>dom('return document.querySelector("button.work-layout-toggle")?.dataset.layout===arguments[0]',[mode]),'actual layout before palette');}
   assert.equal(mode,'vertical');await css('button[aria-label="Command palette"]');const search='[role="dialog"] input[aria-label="Search commands"]';
   const palette=()=>dom('const n=document.querySelector(arguments[0]);return {visibleInputs:[...document.querySelectorAll(arguments[0])].filter(x=>x.getClientRects().length>0).length,focused:document.activeElement===n,documentFocused:document.hasFocus(),value:n?.value,highlighted:[...document.querySelectorAll(\'[role="dialog"] [data-highlighted=true]\')].filter(x=>x.getClientRects().length>0).map(b=>b.querySelector("span")?.textContent.trim())}',[search]);
   await until(async()=>paletteReady(await palette(),''),'actual palette focus');const id=await css(search);await api('POST','/element/'+id+'/value',{text:'open settings',value:[...'open settings']});
   await until(async()=>{const p=await palette();return paletteReady(p,'open settings')&&exact(p.highlighted,['Open settings']);},'exact settings command');await api('POST','/element/'+id+'/value',{text:'\uE007',value:['\uE007']});
   await until(async()=>exact(await active(),['settings']),'actual Settings active');await css('nav[aria-label="Settings sections"] button[data-rail-item="general"]');
   // Use the exact already-proven BaseUI hidden-input/visible-switch pairing.
   // The label's .control is not itself a visible switch on the actual app.
   const selector='nav[aria-label="Settings sections"] button[data-rail-item="general"]';
   const readControl=readSettingsDamageState.toString().replace("'Hide AI features'","'Keep running in the tray when the window is closed'");
   assert.ok(readControl.includes('Keep running in the tray when the window is closed'));
   const control=()=>dom(`return (${readControl})(document,arguments[0])`,[selector]);
   const before=await until(async()=>{const a=await control();return settingsDamageState(a,true,false)?a:false;},'actual clean close-to-tray switch');
   await css('[id='+JSON.stringify(before.switchId)+'][role="switch"][data-slot="switch"]');
   await until(async()=>settingsDamageState(await control(),false,true),'actual close preference draft');
   await text('Save changes');
   await until(async()=>durableSettings(readSettings(f),f.repo,true)&&settingsDamageState(await control(),false,false),'actual close preference persisted');assert.deepEqual(snapshot(f),initial);await shot('fresh-close-pref-saved');
   write(f,'first',{phase,source:identity,root:f.root,profile:f.profile,repo:f.repo,pid:f.pid,handle:handles[0],generation:f.generation,git:initial,registration:true,closeToTray:false});
  }else{
   const first=JSON.parse(readFileSync(path.join(f.out,'first.json'),'utf8'));assert.equal(first.root,f.root);assert.equal(first.profile,f.profile);assert.notEqual(first.pid,f.pid);assert.notEqual(first.generation,f.generation);assert.ok(durableSettings(readSettings(f),f.repo,true));
   const surface=()=>dom('const rows=[...document.querySelectorAll("#repo-list-listbox [data-repo-path]")].filter(n=>n.getClientRects().length>0);return {active:[...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.workTab),rows:rows.map(n=>n.dataset.repoPath),options:rows.flatMap(n=>[...n.querySelectorAll("[role=option]")]).length,repoTabCount:[...document.querySelectorAll("[data-work-tab]")].filter(n=>n.getClientRects().length>0&&n.dataset.workTab===arguments[0]).length}',[JSON.stringify(['repository',normalizeFixturePath(f.repo,'win32')])]);
   await until(async()=>restoredSurface(await surface(),f.repo),'actual durable exact registration after restart');await shot('restored-registration');
   const actualPath=await dom('const r=[...document.querySelectorAll("#repo-list-listbox [data-repo-path]")].filter(n=>n.getClientRects().length>0);return r.length===1?r[0].dataset.repoPath:null');assert.equal(norm(actualPath),norm(f.repo));await css('[data-repo-path='+JSON.stringify(actualPath)+'] [role=option]');await until(async()=>exactOpened(await opened(),f.repo),'actual reopened exact checkout');assert.deepEqual(snapshot(f),first.git);await shot('restored-repo-open');
   write(f,'restored',{phase,source:identity,root:f.root,profile:f.profile,repo:f.repo,pid:f.pid,handle:handles[0],generation:f.generation,git:snapshot(f),registration:true,closeToTray:false});
  }
 }catch(e){try{writeFileSync(path.join(f.out,phase+'-failure.png'),decodeScreenshot(await api('GET','/screenshot')),{flag:'wx'});}catch{}throw e;}
 finally{await call('DELETE','/session/'+s.sessionId);}
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1]))await run(process.argv[2]);
