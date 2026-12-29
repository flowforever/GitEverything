// Actual native My Work via genuine fixture TLS and pinned CLI subprocesses.
// No mutations, injected renderer transport or Case admission. Only the separately
// labelled native snapshot-security route directly probes native IPC refusals.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {closeSync,openSync,readFileSync,readlinkSync,readdirSync,realpathSync,lstatSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {prepareNativeForgePreflight} from './e2e-native-forge-preflight.mjs';
import {PIN_SHA256,reviewedPins} from './e2e-native-forge-preflight-run.mjs';
import {GL,GH} from './e2e-native-forge-fixture.mjs';
import {sourceIdentity} from './e2e-source-identity.mjs';
import {createNativeClick} from './e2e-native-click.mjs';
import {runNativeWatchJourney,verifyWatchResult} from './e2e-native-forge-watch-journey.mjs';
import {createSignedForgeGitFixture} from './e2e-signed-forge-fixture.mjs';
import {seedComparisonRepo,verifyNetworkClipboardSeed,runNativeMrJourney,openNativeMrFromWatch} from './e2e-native-forge-mr-journey.mjs';
import {runNativeSecurityClipboard} from './e2e-native-forge-security-clipboard.mjs';
import {runNativeSecurityContent} from './e2e-native-forge-security-content.mjs';
import {runNativeClipboardJourney,CLIPBOARD_DOM,exactNextAuthoredAccount} from './e2e-native-forge-clipboard-journey.mjs';
import {runNativeAccountBracket,BRACKET_PATH} from './e2e-native-forge-account-bracket.mjs';
import {runNativeMrEdge,nativeEdgeTraceLabel,nativeEdgeSnapshot} from './e2e-native-mr-edge.mjs';
import {prepareNativeMrChatFixture,runNativeMrChatJourney} from './e2e-native-mr-chat-journey.mjs';
import {runNativeMrDetach} from './e2e-native-forge-mr-detach.mjs';
import {runNativeQueuesJourney} from './e2e-native-forge-queues-journey.mjs';
import {runNativeIssuesJourney} from './e2e-native-forge-issues-journey.mjs';
import {runNativeLocalMrJourney} from './e2e-native-forge-local-journey.mjs';
import {runNativeReviewDefaultAccount,MINE_QUEUE_DOM,MINE_QUEUE_XPATH,validMineQueue} from './e2e-native-review-default-account.mjs';
import {prepareNativeMrAiReviewFixture,runNativeMrAiReviewJourney} from './e2e-native-mr-ai-review-journey.mjs';
const ASSET=257;
// Each script is the exact WebDriver execute/sync wire payload. Pass selector
// strings through args, never nest JS-escaped selector quotes in JS source.
export const FORGE_GUI_DOM = Object.freeze({
  provider: 'select[aria-label="Work provider"]',
  filter: '[data-work-filter]',
  personalScope: '[aria-label="Personal merge request scope"]',
  verticalLayout: 'button.work-layout-toggle[data-layout="vertical"]',
  horizontalLayout: 'button.work-layout-toggle[data-layout="horizontal"]',
  present: 'return arguments[0].every(selector => Boolean(document.querySelector(selector)));',
  value: 'return document.querySelector(arguments[0])?.value === arguments[1];',
  authoredXPath: '//div[@role="group" and @aria-label="Personal merge request scope"]/button[normalize-space(.)="My MRs"]',
  authoredTarget: `const groups=[...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]"));
    if(groups.length!==1)return {count:groups.length};
    const group=groups[0],buttons=[...group.querySelectorAll("button")].filter(n=>n.getClientRects().length>0),
      matches=buttons.filter(n=>n.textContent.trim()==="My MRs");
    if(matches.length!==1)return {count:groups.length,matches:matches.length};
    const target=matches[0],r=target.getBoundingClientRect(),style=getComputedStyle(target);
    const x=Math.floor((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2),y=Math.floor((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2);
    const hit=document.elementFromPoint(x,y);
    return {count:1,matches:1,focused:document.hasFocus(),ready:r.width>0&&r.height>0&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight&&style.visibility==="visible"&&style.pointerEvents!=="none"&&!target.disabled&&target.getAttribute("aria-disabled")!=="true"&&!!hit&&target.contains(hit),rect:[r.left,r.top,r.width,r.height],hit:hit?.textContent?.trim().slice(0,100),pressed:buttons.filter(b=>b.getAttribute("aria-pressed")==="true").map(b=>b.textContent.trim())};`,
  observeAuthoredClick: `const groups=[...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]"));if(groups.length!==1||window.__geForgeAuthoredClick)return false;const buttons=[...groups[0].querySelectorAll("button")].filter(n=>n.getClientRects().length>0&&n.textContent.trim()==="My MRs");if(buttons.length!==1)return false;const target=buttons[0],nonce=arguments[1],events=[];const listener=e=>{if(events.length<20)events.push({type:e.type,trusted:e.isTrusted,onExactTarget:e.composedPath().includes(target),label:target.textContent.trim(),x:e.clientX,y:e.clientY});};window.__geForgeAuthoredClick={nonce,events,listener,target};for(const type of ["pointerdown","pointerup","mousedown","mouseup","click"])document.addEventListener(type,listener,{capture:true,passive:true});return true;`,
  authoredObservedTarget: `const p=window.__geForgeAuthoredClick;if(p?.nonce!==arguments[0]||!p.target?.isConnected)return false;const nodes=[...document.querySelectorAll(arguments[1])].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]"));if(nodes.length!==1)return false;const b=[...nodes[0].querySelectorAll("button")].filter(n=>n.getClientRects().length>0&&n.textContent.trim()==="My MRs");return b.length===1&&b[0]===p.target;`,
  authoredClickEvidence: `const p=window.__geForgeAuthoredClick;if(p?.nonce!==arguments[0])return null;if(arguments[1]){for(const type of ["pointerdown","pointerup","mousedown","mouseup","click"])document.removeEventListener(type,p.listener,true);delete window.__geForgeAuthoredClick;}return p.events;`,
});

export function validAuthoredTarget(state, selected=false) {
 return state?.count===1&&state.matches===1&&state.focused===true&&state.ready===true&&Array.isArray(state.rect)&&state.rect.length===4&&state.rect.every(Number.isFinite)&&state.rect[2]>0&&state.rect[3]>0&&Array.isArray(state.pressed)&&state.pressed.length===1&&(selected?state.pressed[0]==="My MRs":state.pressed[0]!=="My MRs");
}
export function hasTrustedAuthoredClick(events) {
 return Array.isArray(events)&&events.some(e=>e.type==="click"&&e.trusted===true&&e.onExactTarget===true&&e.label==="My MRs");
}
export function expectedAuthoredUrls(provider='all'){
 const hosts=provider==='github'?[GH]:provider==='gitlab'?[GL]:[GH,GL];
 assert.ok(['all','github','gitlab'].includes(provider));
 return hosts.flatMap(host=>['team/other','team/project'].map(repo=>
   'https://'+host+'/'+repo+(host===GH?'/pull/':'/-/merge_requests/')+ASSET)).sort();
}
export function verifyRows(rows,provider='all'){
 assert.deepEqual(rows.map(r=>r.url).sort(),expectedAuthoredUrls(provider),'exact same-number provider/repository rows differ');
 assert.ok(rows.every(r=>r.visible===true&&r.text.includes('Synthetic change '+ASSET)&&r.text.includes('fixture-user')),
   'wrong visible title/author identity');
 assert.equal(new Set(rows.map(r=>r.id)).size,rows.length,'duplicate DOM identity');
}
export function traceRowMatches(entry,expected){
 return entry.netns===expected.netns&&entry.mountns===expected.mountns&&entry.uid===expected.uid&&
   entry.exe===expected.exe&&entry.parentExe===expected.parentExe&&entry.parentNetns===expected.netns&&
   entry.ppid>0&&entry.pid>0;
}
// Read only candidate process metadata (no argv/environment, no host process
// contents). Only exact private namespace + same UID can be meaningful.
function findAppCli(host,app,pins){
 const tool=host===GH?'gh':host===GL?'glab':null;
 if(!tool)return [];
 const expected={netns:readlinkSync('/proc/self/ns/net'),mountns:readlinkSync('/proc/self/ns/mnt'),uid:process.getuid(),
   exe:pins[tool].path,parentExe:app};
 const found=[];
 for(const entry of readdirSync('/proc')){
  if(!/^\d+$/.test(entry))continue;
  const proc='/proc/'+entry;
  try{
    if(readlinkSync(proc+'/ns/net')!==expected.netns||readlinkSync(proc+'/ns/mnt')!==expected.mountns)continue;
    if(lstatSync(proc).uid!==expected.uid||readlinkSync(proc+'/exe')!==expected.exe)continue;
    // stat's comm can contain spaces/parentheses; fields after last ')' begin
    // with state, then parent pid. No command line is read.
    const raw=readFileSync(proc+'/stat','utf8');
    const parent=Number(raw.slice(raw.lastIndexOf(')')+2).split(' ')[1]);
    const row={pid:Number(entry),ppid:parent,uid:lstatSync(proc).uid,exe:readlinkSync(proc+'/exe'),
      netns:readlinkSync(proc+'/ns/net'),mountns:readlinkSync(proc+'/ns/mnt'),
      parentExe:readlinkSync('/proc/'+parent+'/exe'),parentNetns:readlinkSync('/proc/'+parent+'/ns/net')};
    if(traceRowMatches(row,expected)) found.push(row);
  }catch{/* disappearing or inaccessible process is not evidence */}
 }
 return found;
}
async function until(fn,label,timeout=90000){
 const deadline=Date.now()+timeout;let last;
 while(Date.now()<deadline){try{const val=await fn();if(val)return val;}catch(e){last=e.message;}await delay(250);}
 throw Error('Timed out: '+label+(last?' / '+last:''));
}
function actualKey(...args){
 const r=spawnSync('/usr/bin/xdotool',args,{timeout:10000,encoding:'utf8'});
 assert.equal(r.status,0,'native keyboard input failed');
}
async function main(){
 const journey=process.argv[2]??'authored';assert.ok(['authored','watch','mr','clipboard','security-clipboard','edge','mr-chat','mr-detach','queues','issues','mr-local','mr-local-missing','mr-local-ambiguous','mr-ai-review','review-default-account'].includes(journey));
 assert.equal(process.env.GE_NATIVE_SCENARIO,journey==='authored'?'forge-gui':'forge-gui-'+journey);assert.equal(process.platform,'linux');
 const securityNetworkOnly=journey==='security-clipboard'&&process.env.GE_NATIVE_SECURITY_PHASE==='network';
 const issueDiagnosticOnly=process.env.GE_NATIVE_ISSUE_NEW_DIAGNOSTIC_ONLY==='1';
 assert.ok(process.env.GE_NATIVE_ISSUE_NEW_DIAGNOSTIC_ONLY===undefined||journey==='issues'&&issueDiagnosticOnly,
   'Issue diagnostic flag confined to exact isolated lane');
 const root=realpathSync(process.env.GE_NATIVE_DIR),out=realpathSync(process.env.GE_E2E_OUTPUT_DIR),app=realpathSync(process.env.GE_NATIVE_BIN);
 assert.equal(app,path.join(root,'gitdesktop'));assert.equal(root,process.env.GE_NATIVE_DIR);
 assert.equal(path.dirname(out),realpathSync(process.env.RUNNER_TEMP));assert.ok(process.env.DISPLAY);
 const pins=reviewedPins(readFileSync(new URL('../test/e2e/forge/cli-pins.json',import.meta.url)));
 const identity=sourceIdentity();assert.equal(identity.sourceSha,process.env.GITHUB_SHA);
 const repo=realpathSync(process.env.GE_NATIVE_REPO);
 assert.equal(repo,path.join(root,'home','FixtureCheckout'));
 function localGit(...args){
  const r=spawnSync('/usr/bin/git',['-C',repo,...args],{encoding:'utf8',timeout:10000,
    env:{PATH:'/usr/bin:/bin',HOME:path.join(root,'home'),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_ALLOW_PROTOCOL:'file'}});
  assert.equal(r.status,0,'fixture Git observation failed');return r.stdout;
 }
 const localSnapshot=()=>({head:localGit('rev-parse','HEAD'),index:localGit('write-tree'),
   status:localGit('status','--porcelain'),remotes:localGit('remote'),fileSha256:createHash('sha256').update(readFileSync(path.join(repo,'e2e-file.txt'))).digest('hex')});
 const beforeGit=localSnapshot();assert.equal(beforeGit.remotes,'');
 const appSha256=createHash('sha256').update(readFileSync(app)).digest('hex');
 const traces=[];let guiPhase=false;
 const comparison=['mr','clipboard','security-clipboard','edge','mr-chat','mr-detach','queues','issues','mr-local','mr-local-missing','mr-local-ambiguous','mr-ai-review','review-default-account'].includes(journey)?createSignedForgeGitFixture(root,{includeEdge:journey==='edge'||journey==='mr-detach',localMode:journey==='mr-local-missing'?'missing':(journey==='mr-local-ambiguous'||journey==='review-default-account')?'ambiguous':'unique'}):null;
 if(comparison)seedComparisonRepo(root,comparison,{clipboard:journey==='clipboard'||securityNetworkOnly,securityContent:journey==='security-clipboard'&&!securityNetworkOnly,teamLabels:journey==='queues',reviewDefault:journey==='review-default-account'});
 const securityNetworkSeedProof=securityNetworkOnly?verifyNetworkClipboardSeed(root):undefined;
 const chatFixture=['mr-chat','mr-detach'].includes(journey)?prepareNativeMrChatFixture(root,comparison):null;
 const reviewFixture=journey==='mr-ai-review'?prepareNativeMrAiReviewFixture(root,comparison):null;
 const fixture=await prepareNativeForgePreflight({pins,comparison,aiReviewOnly:journey==='mr-ai-review',writeComparison:journey==='mr',issueCreateOnly:journey==='issues'&&!issueDiagnosticOnly,securityContent:journey==='security-clipboard'&&!securityNetworkOnly,observeRequest:row=>{
   if(guiPhase){const exe=findAppCli(row.host,app,pins);traces.push({...row,processes:exe});}
 }});
 const preflight=fixture.checks;assert.equal(preflight.length,7);
 const start=fixture.journal().length;
 const report={schemaVersion:1,journey,layer:'native-forge-gui-candidate',platform:'linux',scenario:process.env.GE_NATIVE_SCENARIO,
   scope:journey==='security-clipboard'?'Actual native hostile MR/Repo metadata and exact second-account snapshot refusal; partial only':journey==='mr-ai-review'?'Actual native MR AI Review with isolated synthetic CLI and one exact synthetic posted result':journey.startsWith('mr-local')?'Actual native exact MR local worktree association and remote Diff isolation':journey==='issues'?'Actual native exact MyWork Issue to Repo, cancel and exact synthetic create; non-admission':journey==='queues'?'Actual native MyWork queue role/status/paging/filter with genuine synthetic Forge':journey==='mr-chat'?'Actual native MR Chat with private synthetic Codex CLI and exact comparison':journey==='mr-detach'?'Actual affirmative native MR close and explicit reopen preserves session, selected immutable Diff and private draft':journey==='edge'?'Actual native MR W3C pixel wheel case on exact immutable synthetic Git comparison':journey==='clipboard'?'Actual native X11 clipboard and genuine synthetic Forge role qualification; not signed package or complete Case admission':journey==='mr'?'Actual native MR read/review/comment/state workflow against exact synthetic fixture; not signed package or Case admission':journey==='watch'?'Actual native Watch WebDriver functional journey; not signed package or Case admission':'Actual native My Work read-only authored identity and provider filtering; not complete native Case/admission',
   githubRunId:process.env.GITHUB_RUN_ID,sourceSha:identity.sourceSha,sourceTree:identity.sourceTree,sourceIdentity:identity,
   pinsSha256:PIN_SHA256,applicationSha256:appSha256,preflight,checks:[],caseAdmitted:false,realAccountUsed:false,diagnosticOnly:issueDiagnosticOnly,remoteWrites:'not-verified'};
 const call=async(method,endpoint,body)=>{
 const r=await fetch('http://127.0.0.1:4444'+endpoint,{method,headers:{'content-type':'application/json'},
  ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});
 if(r.status===204)return null;const j=await r.json();assert.ok(r.ok&&!j.value?.error,'Native WebDriver failed: '+endpoint+' '+JSON.stringify({error:j.value?.error??null,message:String(j.value?.message??'').slice(0,300)}));return j.value;
 };
 let wd,session,driverLog;
 try{
  // Namespace wrapper already scrubbed the parent env. Rebuild the driver/app
  // environment explicitly: synthetic credentials only, same private CA and
  // exact root-owned Forge binary directory first on PATH. Display/DBus
  // variables are created by the private Xvfb/dbus-run-session above.
  // The frozen launch wrapper executes the attested checkout's Python
  // launcher and validates its private root/evidence paths and isolation.
  // Keep the child allowlist: never spread process.env into app/CLI.
  const workspace=realpathSync(process.env.GITHUB_WORKSPACE);
  assert.equal(workspace,process.env.GITHUB_WORKSPACE);
  assert.equal(workspace,realpathSync(process.cwd()));
  const shadowLauncher=path.join(workspace,'scripts','e2e-native-build-shadow-launch.py');
  assert.equal(realpathSync(shadowLauncher),shadowLauncher);
  assert.ok(lstatSync(shadowLauncher).isFile());
  const runnerTemp=realpathSync(process.env.RUNNER_TEMP);
  assert.equal(path.dirname(root),runnerTemp);
  assert.equal(path.dirname(out),runnerTemp);
  assert.equal(process.env.GITHUB_ACTIONS,'true');
  assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED,'1');
  const env={...fixture.childEnvironment,PATH:(chatFixture?chatFixture.binDir+':':reviewFixture?reviewFixture.binDir+':':'')+'/opt/ge-e2e-forge-bin:'+process.env.PATH,
    GITHUB_WORKSPACE:workspace,RUNNER_TEMP:runnerTemp,GE_E2E_OUTPUT_DIR:out,
    GITHUB_ACTIONS:'true',GE_NATIVE_NETWORK_ISOLATED:'1',
    GE_NATIVE_SCENARIO:process.env.GE_NATIVE_SCENARIO,
    GE_NATIVE_DIR:root,GE_NATIVE_BIN:app,XDG_RUNTIME_DIR:path.join(root,'runtime'),
    DISPLAY:process.env.DISPLAY,XAUTHORITY:process.env.XAUTHORITY,DBUS_SESSION_BUS_ADDRESS:process.env.DBUS_SESSION_BUS_ADDRESS,
    NO_AT_BRIDGE:'0',GH_NO_UPDATE_NOTIFIER:'1',GLAB_CHECK_UPDATE:'false'};
  assert.equal(env.GH_HOST,GH);assert.equal(env.GITLAB_HOST,GL);
  assert.ok(env.XAUTHORITY&&env.DBUS_SESSION_BUS_ADDRESS);
  driverLog=openSync(path.join(out,'forge-gui-driver.log'),'wx',0o600);
  guiPhase=true;
  wd=spawn('tauri-driver',['--port','4444','--native-port','4445','--native-driver','/usr/bin/WebKitWebDriver'],
      {cwd:process.cwd(),env,stdio:['ignore',driverLog,driverLog]});
  let driverError=null;wd.on('error',e=>{driverError=e;});
  await until(async()=>{if(driverError)throw driverError;return (await call('GET','/status'))?.ready;},'native driver',30000);
  session=(await call('POST','/session',{capabilities:{alwaysMatch:{'tauri:options':{application:path.join(root,'launch')}}}})).sessionId;
  assert.ok(session);
  const api=(method,payload,body)=>call(method,'/session/'+session+payload,body);
  const dom=(script,args=[])=>api('POST','/execute/sync',{script,args});
  const exactForeground=()=>{
    const q=(...args)=>{const r=spawnSync('/usr/bin/xdotool',args,{encoding:'utf8',timeout:10000});assert.equal(r.status,0,'fixture window identity unavailable');return r.stdout.trim();};
    const owner=q('getwindowpid',q('getactivewindow'));
    assert.match(owner,/^[1-9][0-9]*$/);
    assert.equal(readlinkSync('/proc/'+owner+'/exe'),app,'not the exact isolated app foreground');
    assert.equal(readlinkSync('/proc/'+owner+'/ns/net'),readlinkSync('/proc/self/ns/net'));
    assert.equal(lstatSync('/proc/'+owner).uid,process.getuid());
  };
  const nativeClick=createNativeClick({api,dom,until,guard:exactForeground,label:'Forge '+journey});
  const click=async(using,value)=>{
    await until(async()=>{exactForeground();return await dom('return document.hasFocus()');},'owned focused native Forge WebView');
    return nativeClick(using,value);
  };
  const rows=()=>dom('return Array.from(document.querySelectorAll("[data-my-work-url]")).map(e=>({url:e.dataset.myWorkUrl,id:e.id,text:e.innerText,visible:!!e.getClientRects().length}))');
  const screenshot=async(name)=>{const bytes=await api('GET','/screenshot');assert.equal(typeof bytes,'string');const png=Buffer.from(bytes,'base64');assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.ok(png.readUInt32BE(16)>=320&&png.readUInt32BE(20)>=240);writeFileSync(path.join(out,name),png);};
  await until(()=>dom('return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==="complete"'),'real native WebView');
  if(!await dom(FORGE_GUI_DOM.present, [[FORGE_GUI_DOM.filter]])){
    await click('css selector','[data-work-tab="home"]');
  }
  await until(()=>dom(FORGE_GUI_DOM.present, [[FORGE_GUI_DOM.provider, FORGE_GUI_DOM.filter]]),'both configured native My Work sources');
  if(journey==="review-default-account"){
    const typeText=async value=>{actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers','--delay','75',value);};
    const verifyAccountUI=async()=>{
      // A Watch-opened MR returns to Watched, not the personal queue.
      await click('css selector','[data-work-tab="home"]');
      const mine=await until(async()=>{const state=await dom(MINE_QUEUE_DOM);return validMineQueue(state,false)||validMineQueue(state,true)?state:false;},"actual visible personal My Merge Requests queue");
      if(!validMineQueue(mine,true))await click("xpath",MINE_QUEUE_XPATH);
      await until(async()=>validMineQueue(await dom(MINE_QUEUE_DOM),true),"actual personal queue selected");
      await until(()=>dom(FORGE_GUI_DOM.present,[[FORGE_GUI_DOM.filter,FORGE_GUI_DOM.provider]]),'actual My Work after account transition');
      await click('css selector','button[aria-label="Refresh"]');
      if(!await dom(FORGE_GUI_DOM.present,[[FORGE_GUI_DOM.personalScope]])){
        await click('css selector',FORGE_GUI_DOM.horizontalLayout);
        await until(()=>dom(FORGE_GUI_DOM.present,[[FORGE_GUI_DOM.verticalLayout,FORGE_GUI_DOM.personalScope]]),'actual vertical authored scope');
      }
      let scopeState=await until(async()=>{const state=await dom(FORGE_GUI_DOM.authoredTarget,[FORGE_GUI_DOM.personalScope]);return validAuthoredTarget(state,false)||validAuthoredTarget(state,true)?state:false;},'visible exact authored scope');
      if(!validAuthoredTarget(scopeState,true))await click('xpath',FORGE_GUI_DOM.authoredXPath);
      await until(async()=>validAuthoredTarget(await dom(FORGE_GUI_DOM.authoredTarget,[FORGE_GUI_DOM.personalScope]),true),'real My MRs scope selected');
      await click('css selector',FORGE_GUI_DOM.filter);
      actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers','--delay','75','Synthetic change 5');
      await until(()=>dom(FORGE_GUI_DOM.value,[FORGE_GUI_DOM.filter,'Synthetic change 5']),'exact authored filter');
      const url='https://'+GL+'/team/project/-/merge_requests/5';
      const observed=await until(async()=>{
        const r=await dom(CLIPBOARD_DOM.authored,[url]);
        return exactNextAuthoredAccount(r)?r:false;
      },'actual exact authored MR row shows new GitLab account');
      return {url:observed.url,account:'fixture-next'};
    };
    report.reviewDefaultPartialRoutes=[];
    report.comparisonBefore=comparison.snapshot();
    let result;
    try {
      result=await runNativeReviewDefaultAccount({root,comparison,dom,click,typeText,until,screenshot,guard:exactForeground,journal:()=>fixture.journal().slice(start),controls:fixture.reviewDefaultControls,verifyAccountUI,verifyCliTraces:()=>traces.filter(r=>r.processes.length>0),onRoute:route=>report.reviewDefaultPartialRoutes.push(route)});
    } finally {
      report.comparisonAfter=comparison.snapshot();
    }
    report.scope="Actual native exact MR Review default clone consumption across synthetic account identities; partial REP007 anchor";
    report.checks=result.checks;report.reviewDefault=result.result;report.comparisonBefore=result.before;report.comparisonAfter=result.after;report.fixture=result.fixture;
    report.appRequests=fixture.journal().slice(start);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
    report.localGitUnchanged=true;report.remoteWrites=false;report.outcome='subchecks-passed';return;
  }
  if(journey.startsWith('mr-local')){
    const compareBefore=comparison.snapshot();
    const typeText=async value=>{actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers',value);};
    report.checks=await runNativeLocalMrJourney({dom,click,typeText,until,screenshot,root,comparison,journal:()=>fixture.journal().slice(start)});
    report.appRequests=fixture.journal().slice(start);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/4/changes'));
    report.comparisonBefore=compareBefore;report.comparisonAfter=comparison.snapshot();assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
    report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
    report.localGitUnchanged=true;report.remoteWrites=false;report.outcome='subchecks-passed';return;
  }
  if(journey==='issues'){
    const compareBefore=comparison.snapshot();
    const typeText=async value=>{actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers','--delay','75',value);};
    report.checks=await runNativeIssuesJourney({dom,click,typeText,actualKey,until,screenshot,comparison,journal:()=>fixture.journal().slice(start),guard:exactForeground,api,
      observeSelection:proof=>{
        (report.issueNewSelections??=[]).push(proof);
      },
      diagnosticOnly:issueDiagnosticOnly,
      observeDiagnostic:proof=>{
        const requests=fixture.journal().slice(start),owned=traces.filter(r=>r.processes.length>0);
        assert.ok(requests.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'),'diagnostic attempted remote write');
        for(const suffix of ['', '/notes']){
          const route='/api/v4/projects/team%2Fproject/issues/2'+suffix;
          assert.ok(requests.some(r=>r.host===GL&&r.method==='GET'&&r.path===route&&r.account==='fixture-user'&&r.status===200));
          assert.ok(owned.some(r=>r.host===GL&&r.method==='GET'&&r.path===route),'diagnostic requires actual app-owned exact Issue read');
        }
        report.comparisonBefore=compareBefore;report.comparisonAfter=comparison.snapshot();assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
        report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
        report.localGitUnchanged=true;report.remoteWrites=false;report.issueDiagnosticReached=true;
        writeFileSync(path.join(out,'forge-issue-new-candidates-diagnostic.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx',mode:0o600});
      }});
    assert.equal(issueDiagnosticOnly,false,'Issue diagnostic-only may not return success');
    report.appRequests=fixture.journal().slice(start);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    for(const [method,route] of [['GET','/api/v4/projects/team%2Fproject/issues/2'],['POST','/api/v4/projects/team%2Fproject/issues']])assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method===method&&r.path===route),'missing actual app-owned exact Issue route '+route);
    report.comparisonBefore=compareBefore;report.comparisonAfter=comparison.snapshot();assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
    report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
    report.localGitUnchanged=true;report.remoteWrites='exact synthetic fixture only';report.outcome='subchecks-passed';return;
  }
  if(journey==='queues'){
    const compareBefore=comparison.snapshot();
    const typeText=async value=>{actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers',value);};
    report.checks=await runNativeQueuesJourney({dom,click,typeText,until,screenshot,journal:()=>fixture.journal().slice(start)});
    report.appRequests=fixture.journal().slice(start);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    for(const host of [GL,GH])assert.ok(report.cliProcessTraces.some(r=>r.host===host&&r.queue?.page>=2&&r.queue.role==='author'),'missing actual app-owned native provider continuation '+host);
    report.comparisonBefore=compareBefore;report.comparisonAfter=comparison.snapshot();assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
    report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
    report.localGitUnchanged=true;report.remoteWrites=false;report.outcome='subchecks-passed';return;
  }
  if(journey==='mr-ai-review'){
    const compareBefore=comparison.snapshot();
    const typeText=async value=>{actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers',value);};
    await openNativeMrFromWatch({dom,click,typeText,until,root});
    await click('css selector','nav[data-review-keyboard][aria-label="Review sections"] button[data-review-section="review"][aria-label="Review"]');
    report.checks=await runNativeMrAiReviewJourney({dom,click,typeText,actualKey,until,screenshot,root,comparison,journal:()=>fixture.journal().slice(start),reviewFixture});
    report.appRequests=fixture.journal().slice(start);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    const note='/api/v4/projects/team%2Fproject/merge_requests/4/notes';
    assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='POST'&&r.path===note),'missing actual app-owned native AI Review POST');
    report.comparisonBefore=compareBefore;report.comparisonAfter=comparison.snapshot();assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
    report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
    report.localGitUnchanged=true;report.remoteWrites='one exact synthetic AI Review note only';report.outcome='subchecks-passed';return;
  }
  if(journey==='mr-chat'||journey==='mr-detach'){
    const compareBefore=comparison.snapshot();
    const typeText=async value=>{actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers',value);};
    await openNativeMrFromWatch({dom,click,typeText,until,root});
    await click('xpath','//nav[@aria-label="Review sections"]//button[starts-with(normalize-space(.),"Changes")]');
    await until(()=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length===1;',['[role="treeitem"][data-path="fixture.txt"]']),'exact changed file row');
    const initialSelection=journey==='mr-detach'?await until(()=>dom('const visible=n=>n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]");const rows=[...document.querySelectorAll(\'[role="treeitem"][data-path][aria-selected="true"]\')].filter(visible);if(rows.length!==1)return null;const p=rows[0].dataset.path;const allowed=["fixture.txt","src/edge/a.ts","src/edge/b.ts","src/edge/c.ts"];const n=allowed.indexOf(p);if(n<0)return null;const diffs=[...document.querySelectorAll("[data-diff-file-path]")].filter(d=>d.dataset.diffFilePath===p&&visible(d));if(diffs.length!==1)return null;const t=diffs[0].innerText;return (n===0?t.includes("before")&&t.includes("after"):t.includes("EDGE BEFORE "+(n-1)+" ROW")&&t.includes("EDGE AFTER "+(n-1)+" ROW"))?[p]:null;'),'settled default selected immutable MR file before explicit session fixture seed'):null;
    if(initialSelection!==null)assert.equal(initialSelection.length,1);
    await click('css selector','[role="treeitem"][data-path="fixture.txt"]');
    const session=await runNativeMrChatJourney({dom,click,typeText,actualKey,until,screenshot,root,comparison,journal:()=>fixture.journal().slice(start),chatFixture,handoffOnly:journey==='mr-detach'});
    if(journey==='mr-chat')report.checks=session;
    else{
      // Choose an exact nondefault file *after* session seed on fixture.txt.
      // A reopened default fixture or alternate initial selection cannot pass.
      const selectedPath=initialSelection.includes("src/edge/b.ts")?"src/edge/c.ts":"src/edge/b.ts";
      const selectedRow='[role="treeitem"][data-path='+JSON.stringify(selectedPath)+']';
      await until(()=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length===1;',[selectedRow]),'exact nondefault changed file');
      await click('css selector',selectedRow);
      await until(()=>dom('return document.querySelector(arguments[0])?.getAttribute("aria-selected")==="true";',[selectedRow]),'actual nondefault file selected');
      report.checks=await runNativeMrDetach({api,dom,click,typeText,until,screenshot,app,comparison,journal:()=>fixture.journal().slice(start),sessionHandoff:{...session,selectedPath,initialSelection},closeOnly:true,recordCloseObservation:proof=>{report.closeObservation=proof.slice();}});
    }
    report.appRequests=fixture.journal().slice(start);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/4/changes'));
    assert.ok(report.appRequests.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
    report.comparisonBefore=compareBefore;report.comparisonAfter=comparison.snapshot();assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
    report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
    report.localGitUnchanged=true;report.remoteWrites=false;report.outcome='subchecks-passed';return;
  }
  if(journey==='edge'){
    const comparisonBefore=nativeEdgeSnapshot(comparison);
    const typeText=async value=>{actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers',value);};
    await openNativeMrFromWatch({dom,click,typeText,until,root});
    const guard=async()=>{
      const active=spawnSync('/usr/bin/xdotool',['getactivewindow'],{encoding:'utf8',timeout:10000});assert.equal(active.status,0);
      const owner=spawnSync('/usr/bin/xdotool',['getwindowpid',active.stdout.trim()],{encoding:'utf8',timeout:10000});assert.equal(owner.status,0);
      assert.equal(readlinkSync('/proc/'+owner.stdout.trim()+'/exe'),app);
      assert.equal(await dom('return document.hasFocus()'),true);
    };
    await runNativeMrEdge({api,dom,click,guard,until,screenshot:name=>screenshot(name+'.png'),
      record:(caseId,name,details)=>report.checks.push({caseId,name,details,result:'passed'}),comparison,journal:()=>fixture.journal().slice(start),
      observeTrace:trace=>{const label=nativeEdgeTraceLabel(trace.label);writeFileSync(path.join(out,'native-mr-edge-trace-'+label+'.json'),JSON.stringify(trace,null,2)+'\n',{flag:'wx',mode:0o600});}});
    report.appRequests=fixture.journal().slice(start);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/4/changes'));
    assert.ok(report.appRequests.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
    report.comparisonBefore=comparisonBefore;report.comparisonAfter=nativeEdgeSnapshot(comparison);
    assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
    report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
    report.localGitUnchanged=true;report.remoteWrites=false;report.outcome='subchecks-passed';return;
  }
  if(journey==='security-clipboard'){
    const phase=process.env.GE_NATIVE_SECURITY_PHASE;
    assert.ok(phase==='metadata'||phase==='account'||phase==='network','wrong isolated security phase');
    report.securityPhase=phase;
    const compareBefore=comparison.snapshot();
    if(phase==='network'){
      report.securityNetworkSeedProof=securityNetworkSeedProof;
      report.scope='Actual SEC002 cumulative denied-loopback counter gap only; prior security metadata/account/diagnostic/hook not replayed; synthetic fixture no signed claim';
      report.checks=await runNativeSecurityClipboard({app,root,dom,until,screenshot,comparison,journal:()=>fixture.journal().slice(start),observe:proof=>{const rows=(report.securityNetworkObservations??=[]);assert.ok(rows.length<20);rows.push(proof);}});
      report.appRequests=fixture.journal().slice(start);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
      for(const iid of [5,6])assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/'+iid),'missing genuine app-owned positive clipboard qualification '+iid);
      assert.ok(report.appRequests.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
      report.comparisonBefore=compareBefore;report.comparisonAfter=comparison.snapshot();assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
      report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
      report.localGitObservedStateUnchanged=true;report.remoteWrites=false;report.outcome='subchecks-passed';return;
    }
    const typeText=async value=>{actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers',value);};
    await openNativeMrFromWatch({dom,click,typeText,until,root});
    report.checks=await runNativeSecurityContent({api,dom,click,guard:exactForeground,until,root,comparison,foreign:repo,controls:fixture.securityContentControls,journal:()=>fixture.journal().slice(start),screenshot,phase,observe:proof=>{(report.securityObservations??=[]).push(proof);}});
    report.appRequests=fixture.journal().slice(start);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/4/changes'),'missing genuine app-owned native MR metadata');
    if(phase==='account')for(const account of ['fixture-user','fixture-next'])for(const endpoint of ['/api/v4/user','/api/v4/projects/team%2Fproject/merge_requests/4/changes'])assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path===endpoint&&r.account===account),'missing exact app-owned native account request');
    assert.ok(report.appRequests.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
    report.comparisonBefore=compareBefore;report.comparisonAfter=comparison.snapshot();assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
    report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
    report.localGitObservedStateUnchanged=true;report.remoteWrites=false;report.outcome='subchecks-passed';return;
  }
  if(journey==='clipboard'){
    const compareBefore=comparison.snapshot();
    if(process.env.GE_NATIVE_CLIPBOARD_BRACKET_ONLY!==undefined){
      assert.equal(process.env.GE_NATIVE_CLIPBOARD_BRACKET_ONLY,'1');
      report.scope='Actual native isolated in-flight account-bracketing clipboard qualification only; no previous Case or signed/package claim';
      report.accountBracketOnly=true;
      report.comparisonBefore=compareBefore;report.beforeGit=beforeGit;
      try {
        report.checks=await runNativeAccountBracket({app,root,dom,until,screenshot,comparison,
          journal:()=>fixture.journal().slice(start),journalOffset:start,controls:fixture.accountBracketControls});
      }finally{report.comparisonAfter=comparison.snapshot();report.afterGit=localSnapshot();}
      report.appRequests=fixture.journal().slice(start);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
      for(const sequence of [1,2])assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path===BRACKET_PATH&&r.account==='fixture-user'&&r.watchDetailSequence===sequence),'missing exact app-owned native Watch detail '+sequence);
      for(const account of ['fixture-user','fixture-next'])assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/user'&&r.account===account),'missing genuine app-owned authenticated account '+account);
      assert.deepEqual(report.comparisonBefore,report.comparisonAfter);assert.deepEqual(report.beforeGit,report.afterGit);
      assert.ok(report.appRequests.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
      report.localGitUnchanged=true;report.remoteWrites=false;report.outcome='subchecks-passed';return;
    }
    const verifyAccountUI=async()=>{
      // Only after the original proposal has actually retired with MR !12
      // still selected: verify the new account through the authored queue.
      await click('css selector','[data-work-tab="home"]');
      await until(()=>dom(FORGE_GUI_DOM.present,[[FORGE_GUI_DOM.filter,FORGE_GUI_DOM.provider]]),'actual My Work after account transition');
      if(!await dom(FORGE_GUI_DOM.present,[[FORGE_GUI_DOM.personalScope]])){
        await click('css selector',FORGE_GUI_DOM.horizontalLayout);
        await until(()=>dom(FORGE_GUI_DOM.present,[[FORGE_GUI_DOM.verticalLayout,FORGE_GUI_DOM.personalScope]]),'actual vertical authored scope');
      }
      let scopeState=await until(async()=>{const state=await dom(FORGE_GUI_DOM.authoredTarget,[FORGE_GUI_DOM.personalScope]);return validAuthoredTarget(state,false)||validAuthoredTarget(state,true)?state:false;},'visible exact authored scope');
      if(!validAuthoredTarget(scopeState,true))await click('xpath',FORGE_GUI_DOM.authoredXPath);
      await until(async()=>validAuthoredTarget(await dom(FORGE_GUI_DOM.authoredTarget,[FORGE_GUI_DOM.personalScope]),true),'real My MRs scope selected');
      await click('css selector',FORGE_GUI_DOM.filter);
      actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers','--delay','75','Synthetic change 5');
      await until(()=>dom(FORGE_GUI_DOM.value,[FORGE_GUI_DOM.filter,'Synthetic change 5']),'exact authored filter');
      const url='https://'+GL+'/team/project/-/merge_requests/5';
      const observed=await until(async()=>{
        const r=await dom(CLIPBOARD_DOM.authored,[url]);
        return exactNextAuthoredAccount(r)?r:false;
      },'actual exact authored MR row shows new GitLab account');
      return {url:observed.url,account:'fixture-next'};
    };
    report.comparisonBefore=compareBefore;report.beforeGit=beforeGit;
    let checks;
    try{
      checks=await runNativeClipboardJourney({app,root,dom,click,until,screenshot,comparison,journal:()=>fixture.journal().slice(start),
        controls:fixture.clipboardControls,verifyAccountUI,onCheck:row=>report.checks.push(row)});
    }finally{
      // Preserve exact partial before/after snapshots on failure without
      // declaring unchanged or passed until all full assertions below succeed.
      report.comparisonAfter=comparison.snapshot();report.afterGit=localSnapshot();
    }
    assert.deepEqual(report.checks,checks);
    report.appRequests=fixture.journal().slice(start);
    report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    for(const iid of [4,5,6,7,8,12,272])assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/'+iid),'missing genuine app-owned clipboard qualification '+iid);
    assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/user'&&r.account==='fixture-next'),'new account identity must be observed from real app-owned glab request');
    report.comparisonBefore=compareBefore;report.comparisonAfter=comparison.snapshot();
    assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
    report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
    report.localGitUnchanged=true;report.remoteWrites=false;report.outcome='subchecks-passed';return;
  }
  if(journey==='mr'){
    const compareBefore=comparison.snapshot();
    const typeText=async value=>{actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers','--delay','75',value);};
    report.checks=await runNativeMrJourney({dom,click,typeText,until,screenshot,root,comparison,journal:()=>fixture.journal().slice(start)});
    report.appRequests=fixture.journal().slice(start);
    report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    const writes=report.appRequests.filter(r=>r.method!=='GET'&&r.path!=='/api/graphql');
    for(const r of writes)assert.ok(report.cliProcessTraces.some(x=>x.host===r.host&&x.method===r.method&&x.path===r.path),'missing exact native app-owned mutation trace');
    assert.ok(report.cliProcessTraces.filter(r=>r.host===GL&&r.method==='PUT'&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/4').length>=2,'missing two distinct app-owned close/reopen CLI requests');
    for(const route of ['/api/v4/projects/team%2Fproject/merge_requests/4','/api/v4/projects/team%2Fproject/merge_requests/4/changes','/api/v4/projects/team%2Fproject/merge_requests/4/notes']){
      assert.ok(report.cliProcessTraces.some(r=>r.host===GL&&r.method==='GET'&&r.path===route),'missing actual exact MR app-owned read '+route);
    }
    report.comparisonBefore=compareBefore;report.comparisonAfter=comparison.snapshot();
    assert.deepEqual(report.comparisonBefore,report.comparisonAfter);
    report.beforeGit=beforeGit;report.afterGit=localSnapshot();assert.deepEqual(report.beforeGit,report.afterGit);
    report.localGitUnchanged=true;report.remoteWrites='exact synthetic fixture only';report.outcome='subchecks-passed';
    return;
  }
  if(journey==='watch'){
    const rightClick=async(using,value)=>{
      const id=await until(async()=>{const e=await api('POST','/element',{using,value});return e?.['element-6066-11e4-a52e-4f735466cecf'];},value);
      try {await api('POST','/actions',{actions:[{type:'pointer',id:'watch-mouse',parameters:{pointerType:'mouse'},actions:[
        {type:'pointerMove',duration:100,origin:{'element-6066-11e4-a52e-4f735466cecf':id},x:0,y:0},{type:'pointerDown',button:2},{type:'pointerUp',button:2}
      ]}]});} finally {await api('DELETE','/actions');}
    };
    const typeText=async value=>{actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers',value);};
    report.checks=await runNativeWatchJourney({dom,click,rightClick,typeText,until,screenshot,root});
    report.appRequests=fixture.journal().slice(start);
    report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
    const afterGit=localSnapshot();
    verifyWatchResult(report.checks,report.cliProcessTraces,beforeGit,afterGit);
    assert.ok(report.appRequests.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
    report.localGitUnchanged=true;report.beforeGit=beforeGit;report.afterGit=afterGit;report.remoteWrites=false;report.outcome='subchecks-passed';
    return;
  }
  // Fresh profile defaults horizontal; Overview and its authored scopes
  // intentionally appear in vertical mode. Enter via actual layout button.
  if(!await dom(FORGE_GUI_DOM.present, [[FORGE_GUI_DOM.personalScope]])){
    await click('css selector',FORGE_GUI_DOM.horizontalLayout);
    await until(()=>dom(FORGE_GUI_DOM.present, [[FORGE_GUI_DOM.verticalLayout, FORGE_GUI_DOM.personalScope]]),'vertical workspace and real personal scopes');
  }
  // Exact user-visible "My MRs" authored scope; enough matching rows in both
  // native provider responses to disambiguate equal IID and repository name.
  // Twelfth raw artifact 17960585091 showed the old unscoped click returned
  // but All my work stayed selected. The layout switch mounts this section
  // asynchronously; mere DOM existence does not prove a real hit target.
  const scopeSnapshot=()=>dom(FORGE_GUI_DOM.authoredTarget,[FORGE_GUI_DOM.personalScope]);
  const nonce=String(Date.now())+"-authored";
  const scopeObservations=[];
  let previous=null, before=null, installed=false;
  try {
    before=await until(async()=>{
      const current=await scopeSnapshot();
      if(!scopeObservations.length||JSON.stringify(scopeObservations.at(-1))!==JSON.stringify(current))scopeObservations.push(current);
      if(!validAuthoredTarget(current)){previous=null;return false;}
      const same=previous!==null&&JSON.stringify(previous)===JSON.stringify(current);
      previous=current;
      return same?current:false;
    },"stable visible exact native My MRs hit target after layout switch");
    installed=await dom(FORGE_GUI_DOM.observeAuthoredClick,[FORGE_GUI_DOM.personalScope,nonce]);
    assert.equal(installed,true,"passive native click observer not installed");
    // The actual R2 target moved 16px after observation while still the same
    // exact button. Re-observe stabilization without clicking or targeting a
    // replacement element: the passive listener remains bound to original node.
    previous=null;
    before=await until(async()=>{
      if(!await dom(FORGE_GUI_DOM.authoredObservedTarget,[nonce,FORGE_GUI_DOM.personalScope]))return false;
      const current=await scopeSnapshot();if(!scopeObservations.length||JSON.stringify(scopeObservations.at(-1))!==JSON.stringify(current))scopeObservations.push(current);
      if(!validAuthoredTarget(current)){previous=null;return false;}
      const same=previous!==null&&JSON.stringify(previous)===JSON.stringify(current);previous=current;return same?current:false;
    },"exact observed authored target stable before real click");
    // Only one user click, scoped to the exact real visible overview group.
    // Never retry a potentially dispatched action or set DOM/application state.
    await click('xpath',FORGE_GUI_DOM.authoredXPath);
    await until(async()=>{
      const events=await dom(FORGE_GUI_DOM.authoredClickEvidence,[nonce,false]);
      return hasTrustedAuthoredClick(events);
    },"trusted native click delivered to exact My MRs button",15000);
    await until(async()=>validAuthoredTarget(await scopeSnapshot(),true),"authored scope active");
  } finally {
    const after=await scopeSnapshot().catch(()=>null);
    const events=installed?await dom(FORGE_GUI_DOM.authoredClickEvidence,[nonce,true]).catch(()=>null):null;
    writeFileSync(path.join(out,"forge-gui-authored-scope-observation.json"),JSON.stringify({before,after,scopeObservations,events},null,2)+"\n",{flag:"wx",mode:0o600});
  }
  const setQuery=async(text)=>{
    await click('css selector',FORGE_GUI_DOM.filter);
    actualKey('key','--clearmodifiers','ctrl+a');actualKey('type','--clearmodifiers',text);
    await until(()=>dom(FORGE_GUI_DOM.value,[FORGE_GUI_DOM.filter,text]),'real native filter value');
  };
  const waitRows=async(provider,label)=>until(async()=>{const current=await rows();verifyRows(current,provider);return current;},label);
  await setQuery('Synthetic change '+ASSET);
  const both=await waitRows('all','four authored same-number native rows');
  await screenshot('forge-gui-both-providers.png');
  report.checks.push({name:'authored exact same-number cross-host and cross-repository rows',result:'passed',rows:both});
  const setProvider=async(provider,index)=>{
    // Native select gets real keyboard input, not DOM value assignment.
    await click('css selector',FORGE_GUI_DOM.provider);
    actualKey('key','--clearmodifiers','Home',...Array.from({length:index},()=> 'Down'),'Return');
    await until(()=>dom(FORGE_GUI_DOM.value,[FORGE_GUI_DOM.provider,provider]),'provider select '+provider);
    const current=await waitRows(provider,'exact '+provider+' visible rows');
    report.checks.push({name:'provider filter '+provider,result:'passed',rows:current});
  };
  await setProvider('github',1);await screenshot('forge-gui-github.png');
  await setProvider('gitlab',2);await screenshot('forge-gui-gitlab.png');
  await setProvider('all',0);
  // Same fixture publishes 258 as assigned, not authored. In this established
  // authored scope it must not become a matching row; restore positive query.
  await setQuery('Synthetic change 258');
  await until(async()=>{const r=await rows();return r.length===0;},'assigned-only row absent from authored list');
  await setQuery('Synthetic change '+ASSET);await waitRows('all','original four rows restored');
  report.checks.push({name:'assigned-only excluded from authored view and positive rows restored',result:'passed'});
  // Real authenticated requests after preflight, attributable to pinned CLI
  // children of the exact fixture app, not the preflight subprocesses.
  report.appRequests=fixture.journal().slice(start);
  report.cliProcessTraces=traces.filter(r=>r.processes.length>0);
  for(const [host,route] of [[GH,'/api/v3/user'],[GH,'/api/graphql'],[GL,'/api/v4/user'],[GL,'/api/v4/merge_requests']]){
    assert.ok(report.cliProcessTraces.some(r=>r.host===host&&r.path===route),'missing actual app-child CLI request: '+host+route);
  }
  assert.ok(report.appRequests.every(r=>r.method==='GET'||(r.method==='POST'&&r.path==='/api/graphql')),'unexpected remote mutation');
  const afterGit=localSnapshot();assert.deepEqual(afterGit,beforeGit,'read-only My Work changed local fixture Git');
  report.localGitUnchanged=true;report.beforeGit=beforeGit;report.afterGit=afterGit;
  report.remoteWrites=false;report.outcome='subchecks-passed';
 }catch(e){report.outcome='failed';report.error=String(e.message);report.cliProcessTraces=traces.filter(r=>r.processes.length>0);report.appRequests=fixture.journal().slice(start);process.exitCode=1;
  if(session)try{const shot=await call('GET','/session/'+session+'/screenshot');writeFileSync(path.join(out,'forge-gui-failure.png'),Buffer.from(shot,'base64'));}catch{}
 }finally{
  guiPhase=false;
  if(session)await call('DELETE','/session/'+session).catch(()=>{process.exitCode=1;});
  if(wd){wd.kill('SIGTERM');await Promise.race([new Promise(r=>wd.once('close',r)),delay(3000)]);if(wd.exitCode===null&&wd.signalCode===null)wd.kill('SIGKILL');}
  if(driverLog!==undefined)closeSync(driverLog);
  await fixture.close();
  if(comparison)comparison.close();
  writeFileSync(path.join(out,'forge-gui-evidence.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)await main();
