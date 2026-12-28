// Actual native WKWebView journey, existing no-bundle immutable profile-neutral
// Mac binary. Real user UI Create with editable local path, no picker/TCC, no
// seeded profile or fake app state. Targeted native Cmd+Q is separate from WD; no IPC/kill substitute.
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync,writeFileSync,realpathSync,lstatSync,existsSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {createNativeClick} from './e2e-native-click.mjs';
import {decodeScreenshot,assertExactIsolatedProfile,paletteReady} from './e2e-native-app-preferences-winmac.mjs';
import {verifyDesktopInstrumentation} from './e2e-native-desktop-frozen-proof.mjs';
import {sourceIdentity} from './e2e-source-identity.mjs';
import {readSettingsDamageState,settingsDamageState} from './e2e-native-app-global.mjs';
const scenario='desktop-app-restart',name='FreshLifecycleRepo';
const exact=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function durableSettings(s,repo,close=false){return Array.isArray(s?.recentRepos)&&s.recentRepos.length===1&&s.recentRepos[0]?.path===repo&&(close?s.closeToTray===false:true);}
export function restoredSurface(s,repo){return exact(s?.active,['repositories'])&&exact(s.rows,[repo])&&s.options===1&&s.repoTabCount===0;}
export function exactOpened(s,repo){const id=JSON.stringify(['repository',repo]);return exact(s?.active,[id])&&s.repoTabs===1&&s.cleaned===true;}
export function exactQuitReady(s,repo){return s?.layout==='horizontal'&&exact(s.active,['repositories'])&&exact(s.rows,[repo])&&s.repoTabs===1&&s.documentFocused===true;}
// Read actual Tauri native geometry, not WebKit screenX/Y or outerWidth/Height
// (known unusable on this runner). Native outer coordinates bind to AX/Quartz.
// #189 actual whole-window WD screenshot 1280×800, Tauri inner/outer
// 1280×800, CSS viewport 1280×768, all scale 1. For a targeted process
// keyboard Quit, no content-origin conversion is necessary or claimed.
export const quitGeometryRelation='whole-native-window-capture-css-size-contained-no-pointer-origin';
export function validQuitViewport(v,pid){
 const n=v?.nativeWindow;
 return v?.pid===pid&&v?.geometryRelation===quitGeometryRelation&&v?.devicePixelRatio===1&&n?.label==='main'&&n.scale===1&&
 [v.cssWidth,v.cssHeight,n.innerX,n.innerY,n.innerWidth,n.innerHeight,n.outerX,n.outerY,n.outerWidth,n.outerHeight].every(Number.isSafeInteger)&&
 v.cssWidth>=320&&v.cssHeight>=240&&v.cssWidth<=4096&&v.cssHeight<=4096&&
 n.innerWidth>=v.cssWidth&&n.innerHeight>=v.cssHeight&&n.outerWidth<=4096&&n.outerHeight<=4096&&
 n.innerX>=n.outerX&&n.innerY>=n.outerY&&n.innerX+n.innerWidth<=n.outerX+n.outerWidth&&n.innerY+n.innerHeight<=n.outerY+n.outerHeight;
}
export function exactDuplicate(p,primary){return p?.exit===0&&p.primary===primary&&Number.isInteger(p.child)&&p.child>1&&p.child!==primary&&p.listener==='127.0.0.1:4444'&&p.onlyPrimary===true;}
function scope(){
 const e=process.env;assert.equal(process.platform,'darwin');assert.equal(e.GITHUB_ACTIONS,'true');assert.equal(e.RUNNER_OS,'macOS');assert.equal(e.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(e.GITHUB_REPOSITORY,'flowforever/GitEverything');assert.equal(e.GITHUB_REF,'refs/heads/test/e2e-native-functional-frozen');assert.equal(e.GITHUB_EVENT_NAME,'workflow_dispatch');assert.equal(e.GE_FROZEN_DESKTOP_SCENARIO,scenario);assert.equal(e.GE_FROZEN_DESKTOP_RUNTIME,'1');
 const root=realpathSync(e.GE_NATIVE_DIR),profile=path.join(root,'profile'),home=path.join(root,'home'),repo=path.join(home,name),out=realpathSync(e.GE_E2E_OUTPUT_DIR),bin=path.join(root,'gitdesktop');
 assert.equal(root,e.GE_NATIVE_DIR);assert.equal(path.dirname(root),realpathSync(e.RUNNER_TEMP));assert.match(path.basename(root),/^ge-native-mac\.[a-zA-Z0-9]{6}$/);assert.equal(e.GE_NATIVE_PROFILE,profile);assert.equal(e.GD_SETTINGS_DIR,profile);assert.equal(e.HOME,home);assert.equal(e.CFFIXED_USER_HOME,home);assert.equal(e.GE_NATIVE_BIN,bin);assert.equal(out,path.join(realpathSync(e.RUNNER_TEMP),'ge-native-frozen-macos-desktop-app-restart-evidence'));
 for(const p of [root,profile,home,bin]){const st=lstatSync(p);assert.ok(!st.isSymbolicLink()&&st.uid===process.getuid()&&!(st.mode&0o077));assert.equal(realpathSync(p),p);}
 assert.equal(e.GIT_ALLOW_PROTOCOL,'file');assert.equal(e.GIT_CONFIG_GLOBAL,'/dev/null');assert.equal(e.HTTP_PROXY,'http://127.0.0.1:1');assert.equal(e.HTTPS_PROXY,e.HTTP_PROXY);assert.equal(e.ALL_PROXY,e.HTTP_PROXY);
 for(const k of ['GH_TOKEN','GITHUB_TOKEN','GLAB_TOKEN','GITLAB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','GITHUB_PAT','GH_HOST','GL_HOST','GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR'])assert.ok(!e[k]);
 const pid=Number(e.GE_NATIVE_PID);assert.ok(Number.isSafeInteger(pid)&&pid>1);
 const ps=spawnSync('/bin/ps',['-p',String(pid),'-o','comm='],{encoding:'utf8'});assert.equal(ps.status,0);assert.equal(ps.stdout.trim(),bin);
 const l=spawnSync('/usr/sbin/lsof',['-nP','-a','-p',String(pid),'-iTCP:4444','-sTCP:LISTEN','-Fn'],{encoding:'utf8'});assert.equal(l.status,0);assert.deepEqual(l.stdout.split('\n').filter(x=>x.startsWith('n')),['n127.0.0.1:4444']);
 return {root,profile,home,repo,out,bin,pid};
}
function git(f,...args){const r=spawnSync('git',['--no-optional-locks','-C',f.repo,...args],{encoding:'utf8',timeout:15000});assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
function snapshot(f){assert.equal(realpathSync(f.repo),f.repo);assert.equal(git(f,'rev-parse','--show-toplevel'),f.repo);assert.equal(git(f,'remote'),'');const head=git(f,'rev-parse','HEAD');assert.match(head,/^[0-9a-f]{40}$/);assert.equal(git(f,'branch','--show-current'),'main');assert.equal(git(f,'status','--porcelain'),'');assert.equal(git(f,'show','HEAD:README.md'),'# '+name);assert.equal(readFileSync(path.join(f.repo,'README.md'),'utf8'),'# '+name+'\n');return {head,tree:git(f,'rev-parse','HEAD^{tree}'),branch:'main',status:'',readme:readFileSync(path.join(f.repo,'README.md'),'utf8')};}
const readSettings=f=>JSON.parse(readFileSync(path.join(f.profile,'settings.json'),'utf8')).settings;
const write=(f,n,data)=>writeFileSync(path.join(f.out,n+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
async function run(phase){
 assert.ok(['first','restored','close-first','close-restored'].includes(phase));
 const f=scope(),identity=sourceIdentity(),instrumentation=JSON.parse(readFileSync(path.join(f.out,'test-instrumentation.json'),'utf8'));verifyDesktopInstrumentation(f.out,instrumentation);
 const call=async(method,url,body)=>{const r=await fetch('http://127.0.0.1:4444'+url,{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});if(r.status===204)return null;const j=await r.json();assert.ok(r.ok&&!j.value?.error,JSON.stringify(j.value));return j.value;};
 const until=async(fn,label,ms=35000)=>{const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e}await delay(125);}throw Error('Timed out '+label+(last?': '+last.message:''));};
 await until(async()=>(await call('GET','/status'))?.ready,'actual native driver',120000);
 const s=await call('POST','/session',{capabilities:{alwaysMatch:{browserName:'tauri','wdio:tauriServiceOptions':{windowLabel:'main'}}}});assert.ok(s.sessionId);const api=(m,u,b)=>call(m,'/session/'+s.sessionId+u,b),dom=(script,args=[])=>api('POST','/execute/sync',{script,args});

 try{
  await until(()=>dom("return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'"),'native main window',120000);
  const resolved=await api('POST','/execute/async',{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});assertExactIsolatedProfile(f.root,f.profile,resolved);
  const handles=await api('GET','/window/handles');assert.equal(handles.length,1);assert.equal(await api('GET','/window'),handles[0]);
  const click=createNativeClick({api,dom,until,guard:()=>scope(),label:'actual Mac restart '+phase}),css=x=>click('css selector',x),text=x=>click('xpath','//button[normalize-space(.)='+JSON.stringify(x)+']');
  const shot=async n=>writeFileSync(path.join(f.out,n+'.png'),decodeScreenshot(await api('GET','/screenshot')),{flag:'wx'});
  const active=()=>dom('return [...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]")).map(n=>n.dataset.workTab)');
  const repos=async()=>{if(!exact(await active(),['repositories']))await css('[data-work-tab="repositories"]');await until(async()=>exact(await active(),['repositories'])&&await dom('return [...document.querySelectorAll("button")].filter(b=>b.getClientRects().length>0&&!b.disabled&&b.textContent.trim()==="Open repository").length===1'),'actual Repositories/Welcome');};
  const rows=()=>dom('return [...document.querySelectorAll("#repo-list-listbox [data-repo-path]")].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.repoPath)');
  const tabs=()=>dom('return [...document.querySelectorAll("[data-work-tab]")].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.workTab)');
  const opened=async()=>({active:await active(),repoTabs:(await tabs()).filter(x=>x===JSON.stringify(['repository',f.repo])).length,cleaned:git(f,'status','--porcelain')===''});
  const fill=async(selector,value)=>{const id=await css(selector);await until(()=>dom('return document.hasFocus()&&document.activeElement===document.querySelector(arguments[0])&&document.activeElement.value===""',[selector]),'exact empty input focus');await api('POST','/element/'+id+'/value',{text:value,value:[...value]});await until(()=>dom('return document.querySelector(arguments[0])?.value===arguments[1]',[selector,value]),'exact input readback');};
  if(phase.startsWith('close-')){
   assert.ok(durableSettings(readSettings(f),f.repo,true));const gitBefore=snapshot(f);
   // The actual #183 screenshot showed Settings+vertical. The previously
   // successful #175 native AXRadioButton proof used the horizontal
   // Repositories surface. First return through real user UI to that exact
   // context, without relaxing the native helper's existing role/grant checks.
   const modes=['horizontal','vertical','compact'];let mode=await dom('return document.querySelector("button.work-layout-toggle")?.dataset.layout');assert.ok(modes.includes(mode));
   for(let i=0;i<3&&mode!=='horizontal';i++){await css('button.work-layout-toggle[data-layout='+JSON.stringify(mode)+']');mode=modes[(modes.indexOf(mode)+1)%3];await until(()=>dom('return document.querySelector("button.work-layout-toggle")?.dataset.layout===arguments[0]',[mode]),'real layout before native Quit');}
   assert.equal(mode,'horizontal');await repos();
   const readySnapshot=async()=>({layout:await dom('return document.querySelector("button.work-layout-toggle")?.dataset.layout'),active:await active(),rows:await rows(),repoTabs:(await tabs()).filter(x=>x===JSON.stringify(['repository',f.repo])).length,documentFocused:await dom('return document.hasFocus()')});
   const ready=await until(async()=>{const v=await readySnapshot();return exactQuitReady(v,f.repo)?v:false;},'exact foreground horizontal Repositories and one durable repo row');
   assert.ok(durableSettings(readSettings(f),f.repo,true));assert.deepEqual(snapshot(f),gitBefore);
   const viewportSnapshot=()=>api('POST','/execute/async',{args:[],script:`
    const done=arguments[arguments.length-1],t=window.__TAURI_INTERNALS__,label=t?.metadata?.currentWindow?.label;
    if(label!=="main"||!document.hasFocus()){done(null);return;}
    const before=[window.innerWidth,window.innerHeight,window.devicePixelRatio];
    const read=name=>t.invoke("plugin:window|"+name,{label});
    Promise.all(["inner_position","inner_size","outer_position","outer_size","scale_factor"].map(read)).then(([ip,is,op,os,scale])=>{
      if(!document.hasFocus()||JSON.stringify(before)!==JSON.stringify([window.innerWidth,window.innerHeight,window.devicePixelRatio])){done(null);return;}
      done({geometryRelation:"whole-native-window-capture-css-size-contained-no-pointer-origin",cssWidth:before[0],cssHeight:before[1],devicePixelRatio:before[2],nativeWindow:{label,scale,innerX:ip?.x,innerY:ip?.y,innerWidth:is?.width,innerHeight:is?.height,outerX:op?.x,outerY:op?.y,outerWidth:os?.width,outerHeight:os?.height}});
    },e=>done({error:String(e)}));`});
   const rawViewport=await viewportSnapshot(),viewport={...rawViewport,pid:f.pid};
   // Preserve precise raw diagnostics even if native/DOM geometry fails,
   // without substituting unreliable browser global screen coordinates.
   write(f,phase+'-viewport',{rawViewport,pid:f.pid,ready});
   assert.ok(validQuitViewport(viewport,f.pid),'actual native whole-window/CSS size containment mismatch');
   assert.equal(await api('GET','/window'),handles[0]);assert.deepEqual(await readySnapshot(),ready);
   const png=decodeScreenshot(await api('GET','/screenshot'));
   assert.equal(png.readUInt32BE(16),viewport.nativeWindow.outerWidth);assert.equal(png.readUInt32BE(20),viewport.nativeWindow.outerHeight);
   writeFileSync(path.join(f.out,phase+'-before.png'),png,{flag:'wx'});
   assert.deepEqual(await viewportSnapshot(),rawViewport);assert.deepEqual(await readySnapshot(),ready);scope();
   // Actual WebDriver context and native viewport are independently tied to
   // the same owned native AXWindow and Quartz window by the Cmd+Q helper.
   write(f,phase,{phase,pid:f.pid,handle:handles[0],nativePreQuitReady:true,ready,viewport,screenshot:{width:png.readUInt32BE(16),height:png.readUInt32BE(20)}});

   return;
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
   write(f,'first',{phase,source:identity,root:f.root,profile:f.profile,repo:f.repo,pid:f.pid,handle:handles[0],webview:process.env.GE_NATIVE_WEBVIEW_ID,git:initial,registration:true,closeToTray:false});
  }else{
   const first=JSON.parse(readFileSync(path.join(f.out,'first.json'),'utf8'));assert.equal(first.root,f.root);assert.equal(first.profile,f.profile);assert.notEqual(first.pid,f.pid);assert.notEqual(first.webview,process.env.GE_NATIVE_WEBVIEW_ID);assert.ok(durableSettings(readSettings(f),f.repo,true));
   const surface=()=>dom('const rows=[...document.querySelectorAll("#repo-list-listbox [data-repo-path]")].filter(n=>n.getClientRects().length>0);return {active:[...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.workTab),rows:rows.map(n=>n.dataset.repoPath),options:rows.flatMap(n=>[...n.querySelectorAll("[role=option]")]).length,repoTabCount:[...document.querySelectorAll("[data-work-tab]")].filter(n=>n.getClientRects().length>0&&n.dataset.workTab===arguments[0]).length}',[JSON.stringify(['repository',f.repo])]);
   await until(async()=>restoredSurface(await surface(),f.repo),'actual durable exact registration after restart');await shot('restored-registration');
   await css('[data-repo-path='+JSON.stringify(f.repo)+'] [role=option]');await until(async()=>exactOpened(await opened(),f.repo),'actual reopened exact checkout');assert.deepEqual(snapshot(f),first.git);await shot('restored-repo-open');
   write(f,'restored',{phase,source:identity,root:f.root,profile:f.profile,repo:f.repo,pid:f.pid,handle:handles[0],webview:process.env.GE_NATIVE_WEBVIEW_ID,git:snapshot(f),registration:true,closeToTray:false});
  }
 }catch(e){try{writeFileSync(path.join(f.out,phase+'-failure.png'),decodeScreenshot(await api('GET','/screenshot')),{flag:'wx'});}catch{}throw e;}
 finally{await call('DELETE','/session/'+s.sessionId);}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1]))await run(process.argv[2]);
