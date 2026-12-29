// Candidate native Linux subcheck. Invoke only in the dedicated, network-isolated
// hosted desktop with a fresh profile. Never run on a user's desktop/profile.
import assert from 'node:assert/strict';
import { spawnSync, execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {createNativeClick} from './e2e-native-click.mjs';
import {prepareDesktopFixedInput} from './e2e-native-desktop-fixed-input.mjs';
import {clipboardCommand} from './e2e-native-repo-clipboard.mjs';
import {assertExactIsolatedProfile} from './e2e-native-app-preferences-winmac.mjs';

const identifier='io.github.flowforever.giteverything.e2e';
function statOrAbsent(file) {
  try { return lstatSync(file); }
  catch(error) { if(error.code==='ENOENT')return null; throw error; }
}
export function diagnosticStore(env, resolvedAppLocalData) {
  assert.equal(env.GITHUB_ACTIONS,'true');
  assert.equal(env.RUNNER_OS,'Linux');
  assert.equal(process.platform,'linux','Linux diagnostics require the actual POSIX/Linux owner guard');
  assert.equal(env.GE_NATIVE_NETWORK_ISOLATED,'1','Requires independently enforced egress isolation');
  assert.ok(env.DISPLAY && env.GE_NATIVE_DIR && env.RUNNER_TEMP);
  const root=realpathSync(env.GE_NATIVE_DIR);
  assert.equal(path.resolve(env.GE_NATIVE_DIR),root,'No redirected fixture root');
  const rootStat=lstatSync(root);
  assert.ok(rootStat.isDirectory()&&rootStat.uid===process.getuid()&&(rootStat.mode&0o077)===0,'Private owner-only fixture root required');
  assert.equal(path.dirname(root),realpathSync(env.RUNNER_TEMP));
  assert.match(path.basename(root),/^ge-native-e2e\.[a-zA-Z0-9]+$/);
  const home=path.join(root,'home'), data=path.join(root,'data');
  assert.equal(env.HOME,home);
  assert.equal(env.XDG_DATA_HOME,data);
  assert.equal(realpathSync(home),home);
  assert.equal(realpathSync(data),data);
  const dir=path.join(data,identifier);
  // Compare the actual Tauri AppLocalData result, not just a guessed path.
  assert.equal(resolvedAppLocalData,dir,'Unexpected Tauri AppLocalData directory');
  const dirStat=statOrAbsent(dir);
  if(dirStat){
    assert.ok(dirStat.isDirectory()&&!dirStat.isSymbolicLink(),'Private directory required');
    assert.equal(realpathSync(dir),dir,'No redirected data directory');
  }
  const store=path.join(dir,'support-diagnostics.json');
  const stat=statOrAbsent(store);
  if(stat){
    assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1,'Private regular fixture file required');
    assert.equal(realpathSync(store),store);
  }
  return store;
}
// Windows has no POSIX uid/mode. Read the actual NT security descriptor
// and compare immutable SIDs rather than the account display name. No ACL
// modifications, inherited broad-user grants or synthetic ownership evidence.
export function validateWindowsDiagnosticAcl(proof, paths){
  assert.match(proof?.sid??'',/^S-1-5-[0-9-]+$/);
  assert.equal(proof.entries?.length,paths.length);
  const allowed=new Set([proof.sid,'S-1-5-18','S-1-5-32-544']);
  for(let i=0;i<paths.length;i++){
    const e=proof.entries[i];
    assert.equal(e.path,paths[i]);
    assert.equal(e.owner,proof.sid,'Current Windows user must own private fixture');
    assert.ok(Array.isArray(e.rules)&&e.rules.length>0,'Actual Windows DACL required');
    for(const r of e.rules){
      assert.ok(r.type==='Allow'||r.type==='Deny');
      if(r.type==='Allow'){
        // CREATOR OWNER is a placeholder for descendants, never a current
        // principal. Only allow its explicitly inherit-only template.
        assert.ok(allowed.has(r.sid)||(r.sid==='S-1-3-0'&&r.inheritOnly===true),
          'Foreign Windows allow ACL on private fixture');
      }
    }
  }
}
export function windowsDiagnosticAclScript(){
  return `
    $ErrorActionPreference='Stop'
    [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
    $sidType=[System.Security.Principal.SecurityIdentifier]
    $identity=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $entries=@(foreach($p in (ConvertFrom-Json $env:GE_DIAGNOSTIC_ACL_PATHS)){
      # Read owner and actual DACL directly from the .NET Framework. The hosted
      # legacy PowerShell Security module autoload failed before app launch.
      $sections=[System.Security.AccessControl.AccessControlSections]::Access -bor [System.Security.AccessControl.AccessControlSections]::Owner
      if ([System.IO.Directory]::Exists($p)) {
        $acl=([System.IO.DirectoryInfo]::new($p)).GetAccessControl($sections)
      } elseif ([System.IO.File]::Exists($p)) {
        $acl=([System.IO.FileInfo]::new($p)).GetAccessControl($sections)
      } else { throw 'Missing exact private ACL path' }
      $rules=@(foreach($r in $acl.GetAccessRules($true,$true,$sidType)){
        @{sid=$r.IdentityReference.Value;type=$r.AccessControlType.ToString();inheritOnly=[bool]($r.PropagationFlags -band [System.Security.AccessControl.PropagationFlags]::InheritOnly)}
      })
      @{path=$p;owner=$acl.GetOwner($sidType).Value;rules=$rules}
    })
    @{sid=$identity;entries=$entries}|ConvertTo-Json -Depth 6 -Compress
  `;
}
function windowsDiagnosticOwnership(paths){
  const script=windowsDiagnosticAclScript();
  // Pass exact PowerShell source via the documented UTF-16LE encoded command
  // path rather than relying on Win32 child argv quoting of multiline syntax.
  const payload=Buffer.from(script,'utf16le').toString('base64');
  const result=spawnSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',payload],{
    encoding:'utf8',timeout:15000,env:{...process.env,GE_DIAGNOSTIC_ACL_PATHS:JSON.stringify(paths)}
  });
  assert.equal(result.status,0,'Read-only Windows owner/ACL verification failed: '+String(result.stderr||result.error?.message||'no stderr').slice(0,1200));
  validateWindowsDiagnosticAcl(JSON.parse(result.stdout),paths);
}
export function desktopDiagnosticStore(env,resolved){
  assert.equal(env.GITHUB_ACTIONS,'true');assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');
  assert.ok(['win32','darwin'].includes(process.platform));
  assert.equal(env.RUNNER_OS,process.platform==='win32'?'Windows':'macOS');
  const fold=p=>process.platform==='win32'?p.replaceAll('\\','/').toLowerCase():p;
  const root=realpathSync.native(env.GE_NATIVE_DIR);
  assert.equal(fold(path.resolve(env.GE_NATIVE_DIR)),fold(root),'No redirected fixture root');
  assert.equal(fold(path.dirname(root)),fold(realpathSync(env.RUNNER_TEMP)));
  assert.match(path.basename(root),/^ge-native-(?:e2e-|mac\.)/);
  for(const k of ['GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','GITLAB_TOKEN','GLAB_TOKEN'])assert.equal(env[k],undefined);
  const expected=path.join(root,'profile');
  for(const p of [root,expected]){const st=lstatSync(p);assert.ok(st.isDirectory()&&!st.isSymbolicLink());assert.equal(fold(realpathSync(p)),fold(path.resolve(p)));}
  assert.equal(fold(path.resolve(env.GE_NATIVE_PROFILE)),fold(expected));
  assert.equal(fold(realpathSync(resolved)),fold(expected));assert.equal(fold(path.resolve(resolved)),fold(expected));
  assertExactIsolatedProfile(root,expected,resolved);
  const store=path.join(expected,'support-diagnostics.json'),st=statOrAbsent(store);
  if(st){assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1);assert.equal(fold(realpathSync(store)),fold(store));}
  const guarded=[root,expected,...(st?[store]:[])];
  if(process.platform==='win32')windowsDiagnosticOwnership(guarded);
  else for(const p of guarded){
    const stat=lstatSync(p);
    assert.equal(stat.uid,process.getuid(),'Current POSIX user must own private fixture');
    assert.equal(stat.mode&0o077,0,'Private owner-only fixture required');
  }
  return store;
}
export function verifyStrictDiagnosticReport(text,{version,os,arch,startMin,startMax,endMin,endMax,expected,canary}){
  assert.equal(typeof text,'string');assert.ok(Buffer.byteLength(text)<=512*1024&&!text.includes(canary));
  const lines=text.split('\n');assert.equal(lines.pop(),'');assert.equal(lines.length,5+expected.length);
  assert.deepEqual(lines.slice(0,3),['GitEverything diagnostic report','App version at export: '+version,'Platform: '+os+' ('+arch+')']);
  assert.equal(lines[4],'');const range=/^Range \(UTC\): (\S+) to (\S+)$/.exec(lines[3]);assert.ok(range);
  const a=Date.parse(range[1]),b=Date.parse(range[2]);assert.ok(a>=startMin&&a<=startMax&&b>=endMin&&b<=endMax&&a<b);
  const rows=lines.slice(5).map(l=>{const m=/^(\S+)  ([a-z_.]+)$/.exec(l);assert.ok(m);const n=Date.parse(m[1]);assert.ok(n>=a&&n<=b);return [n,m[2]];});
  assert.deepEqual(rows,expected);return {startMs:a,endMs:b,rows};
}
export function fixtureRecords(now) {
  return [{at:now-60_000,event:'shell_folder_open_failed'},
    {at:now-3*60*60*1000,event:'browser_handoff_failed'},
    {at:now-31*24*60*60*1000,event:'review_finding_draft_added'}];
}
export function verifyReport(report,canary) {
  // Errors must not include report bytes, especially when testing leakage.
  assert.ok(typeof report==='string'&&report.startsWith('GitEverything diagnostic report\n'),'Actual diagnostic report required');
  assert.ok(report.includes('shell_folder.open_failed'),'Expected within-range event absent');
  assert.ok(!report.includes('browser.handoff_failed'),'Outside-range event included');
  assert.ok(!report.includes(canary),'Synthetic private canary exposed');
  assert.ok(!report.includes('review_workbench.finding_draft_added'),'Expired event included');
}
function clipboard(operation, value) {
  const [program,args]=clipboardCommand(process.platform,operation);
  const proc=spawnSync(program,args,{encoding:'utf8',timeout:10000,...(operation==='write'?{input:value,stdio:['pipe','ignore','ignore']}:{})});
  assert.equal(proc.status,0,'Isolated clipboard operation failed');
  return operation==='read'?proc.stdout:undefined;
}
function replace(store,bytes) {
  // Atomic replacement inside an already-validated private fixture directory.
  const temp=store+'.e2e-'+randomUUID();
  writeFileSync(temp,bytes,{flag:'wx',mode:0o600});
  renameSync(temp,store);
}

// Snapshot and restore only the private fixture, including its absent state.
export function fixtureStoreSession(env,resolvedAppLocalData,resolveStore=diagnosticStore){
  const store=resolveStore(env,resolvedAppLocalData);
  const original=statOrAbsent(store)?readFileSync(store):null;
  const guard=()=>assert.equal(resolveStore(env,resolvedAppLocalData),store);
  return {
    store,guard,
    replace(bytes){
      guard();
      if(!statOrAbsent(path.dirname(store)))mkdirSync(path.dirname(store),{mode:0o700});
      guard();
      replace(store,bytes);
    },
    restore(){
      guard();
      if(original===null){
        if(statOrAbsent(store))unlinkSync(store);
      }else replace(store,original);
    },
  };
}

export const DIAGNOSTIC_ABOUT='nav[aria-label="Settings sections"] button[data-rail-item="about"]';
export const DIAGNOSTIC_RAIL_SNAPSHOT=`const rail=document.querySelector('nav[aria-label="Settings sections"]');
  const target=rail?.querySelector('button[data-rail-item="about"]');
  if(!rail||!target||rail.closest('[inert],[hidden],[aria-hidden=true]'))return null;
  const r=rail.getBoundingClientRect(),t=target.getBoundingClientRect();
  const x=Math.floor((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2);
  const y=Math.floor((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2);
  const hit=document.elementFromPoint(x,y);
  const tx=Math.floor(t.left+t.width/2),ty=Math.floor(t.top+t.height/2);
  const targetHit=document.elementFromPoint(tx,ty);
  return {ready:t.width>0&&t.height>0&&ty>=Math.max(0,r.top)&&ty<Math.min(r.bottom,innerHeight)&&!!targetHit&&target.contains(targetHit),
    canScrollDown:!!hit&&rail.contains(hit)&&r.width>0&&r.height>0&&t.top+t.height/2>=Math.min(r.bottom,innerHeight)&&rail.scrollHeight-rail.clientHeight-rail.scrollTop>1,
    scrollTop:rail.scrollTop,x,y};`;

// At smaller real window heights About can sit just below the settings rail.
// Scroll via actual input only, with a verified visible rail hit and a bounded
// number of wheel steps; a blocked/absent control never counts as revealed.
export async function revealDiagnosticAbout({dom,until,guard,wheel}){
  let row=await until(async()=>{const v=await dom(DIAGNOSTIC_RAIL_SNAPSHOT);return v&&(v.ready||v.canScrollDown)&&v;},'actual settings rail/About hit target');
  // Real WebKit wheel input is asynchronous. Previously the loop consumed
  // all three attempts on the same stale geometry, reporting failure while
  // the final screenshot visibly showed About. Require actual scroll progress
  // and two stable observations before another input. No DOM scroll or click.
  for(let step=0;step<=8;step++){
    if(row.ready)return;
    assert.ok(step<8,'About did not become visible after bounded rail scroll');
    assert.ok(row.canScrollDown&&Number.isFinite(row.scrollTop));
    assert.ok(Number.isInteger(row.x)&&row.x>=0&&Number.isInteger(row.y)&&row.y>=0);
    guard();await wheel(row.x,row.y);
    const before=row.scrollTop;
    let last=null;
    row=await until(async()=>{
      const v=await dom(DIAGNOSTIC_RAIL_SNAPSHOT);
      if(!v||!Number.isFinite(v.scrollTop)){last=null;return false;}
      if(v.ready)return v;
      if(!v.canScrollDown||v.scrollTop<=before+1){last=null;return false;}
      const settled=last!==null&&Math.abs(last-v.scrollTop)<0.5;
      last=v.scrollTop;
      return settled&&v;
    },'actual About rail wheel progress and stable hit geometry',6000);
  }
}
export const DIAGNOSTIC_RAIL_FOCUS=`const rail=document.querySelector('nav[aria-label="Settings sections"]');
  const focused=document.activeElement;
  const buttons=rail?[...rail.querySelectorAll('button[data-rail-item]')].filter(n=>!n.disabled&&n.getClientRects().length>0):[];
  const id=n=>n.getAttribute('data-rail-item');
  return {focused:document.hasFocus()&&buttons.includes(focused)?id(focused):null,items:buttons.map(id),active:buttons.filter(n=>n.getAttribute('aria-current')==='page').map(id),tabbable:buttons.filter(n=>n.tabIndex===0).map(id)};`;
// #85 actual Windows embedded wheel never moved the Settings rail, and
// actual Mac native Tab left the rail before Appearance. The released
// NavRail explicitly has roving tabindex: ArrowDown changes the selected
// item, focus and nearest scroll position; Tab is intentionally rail exit.
// Use only this supported user interaction on both native desktop platforms.
export async function revealDiagnosticAboutByArrow({dom,until,guard,click,arrow,observe=()=>{}}){
  const initial=await dom(DIAGNOSTIC_RAIL_SNAPSHOT);
  observe({phase:"initial-hit",value:initial});
  if(initial?.ready)return;
  assert.ok(initial?.canScrollDown,"About must be a real clipped rail item");
  guard();await click('css selector','nav[aria-label="Settings sections"] button[data-rail-item="general"]');
  const selected=(v,id)=>v?.focused===id&&JSON.stringify(v.active)===JSON.stringify([id])&&JSON.stringify(v.tabbable)===JSON.stringify([id]);
  let current=await until(async()=>{
    const v=await dom(DIAGNOSTIC_RAIL_FOCUS);
    observe({phase:"focus-selection",expected:"general",value:v});
    return selected(v,"general")&&v;
  },"actual General selected and focused rail item");
  const items=current.items;
  assert.ok(Array.isArray(items)&&items.length<=32&&new Set(items).size===items.length&&items[0]==="general"&&items.includes("about"),"unexpected rail traversal");
  for(let i=1;i<=items.indexOf("about");i++){
    // One fixed real key from the preceding observed active/focused control,
    // never a synthetic DOM focus/scroll/click or input into another surface.
    guard();await arrow();
    current=await until(async()=>{
      const v=await dom(DIAGNOSTIC_RAIL_FOCUS);
      observe({phase:"focus-selection",expected:items[i],value:v});
      return selected(v,items[i])&&JSON.stringify(v.items)===JSON.stringify(items)&&v;
    },"actual next selected and focused rail item "+items[i]);
  }
  assert.equal(current.focused,"about");
  await until(async()=>{const v=await dom(DIAGNOSTIC_RAIL_SNAPSHOT);observe({phase:"final-hit",value:v});return v?.ready&&v;},"actual visible About hit after keyboard traversal");
}
function actualRailWheel(x,y){
  const run=(...args)=>{
    const r=spawnSync('xdotool',args,{encoding:'utf8',timeout:10000});
    assert.equal(r.status,0,'Native rail wheel input failed');
    return r.stdout.trim();
  };
  const win=run('getactivewindow');
  assert.match(win,/^\d+$/);
  const pid=run('getwindowpid',win);
  assert.match(pid,/^\d+$/);
  assert.equal(realpathSync('/proc/'+pid+'/exe'),realpathSync(process.env.GE_NATIVE_BIN),'Only exact isolated native App receives wheel input');
  run('mousemove','--window',win,String(x),String(y));
  assert.equal(run('getactivewindow'),win);
  run('click','5');
  assert.equal(run('getactivewindow'),win);
}

export async function testNativeDiagnosticsPrivacy({api,dom,until,record,exportOnly=false,saveOnly=false}) {
  const desktop=process.platform!=='linux';
  assert.ok(['linux','win32','darwin'].includes(process.platform));
  // Read-only native path query; no mock IPC, production path override or writes.
  const appLocalData=await api('POST','/execute/async',{
    script:"const done=arguments[arguments.length-1]; window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:15}).then(done,()=>done(null))",
    args:[],
  });
  const fixture=fixtureStoreSession(process.env,appLocalData,desktop?desktopDiagnosticStore:diagnosticStore);
  const {store}=fixture;
  const canary='SYNTHETIC-PRIVATE-'+randomUUID();
  const sentinel='SYNTHETIC-CLIPBOARD-'+randomUUID();
  // Wait for the actual hit target after the settings tab transition. Only
  // explicit not-dispatched WebDriver interception can retry; no DOM click.
  const click=createNativeClick({api,dom,until,guard:fixture.guard,label:'diagnostics'});
  const button=(label)=>click('xpath','//button[normalize-space(.)='+JSON.stringify(label)+']');
  const preview=()=>dom('return document.querySelector("textarea[aria-label=\\"Diagnostic report preview\\"]")?.value??null');
  const visibleError=()=>dom('return [...document.querySelectorAll("[role=status]")].some(e=>e.textContent.trim()==="Could not generate the local report."&&e.getClientRects().length>0)');
  let nativeSettings;
  try {
    // Navigate from the current repo using the real Settings tab or button.
    // WebDriver invokes real clicks; the DOM queries are read-only.
    const settingsActive=()=>dom(`return [...document.querySelectorAll('[data-work-tab="settings"][aria-selected="true"]')].some(e=>e.getClientRects().length>0)`);
    if(!await settingsActive()){
      const settingsEntry=await dom(`const visible=e=>e.getClientRects().length>0&&!e.disabled; return [...document.querySelectorAll('button[data-work-tab="settings"]')].some(visible)?"tab":[...document.querySelectorAll('button[aria-label="Open settings"]')].some(visible)?"button":null`);
      if(settingsEntry==='tab')await click('css selector','button[data-work-tab="settings"]');
      else if(settingsEntry==='button')await click('css selector','button[aria-label="Open settings"]');
      else if(desktop) {
        // Actual native shortcut. The Command palette button is not visible
        // in the released desktop Repo layout (Mac #70 failed before opening).
        nativeSettings=prepareDesktopFixedInput(process.env.GE_NATIVE_DIR,exportOnly?'desktop-diagnostics-export':'desktop-diagnostics');
        assert.equal(await dom('return document.hasFocus()'),true);
        fixture.guard();
        const proof=nativeSettings();
        assert.equal(proof.operation,'fixed native settings shortcut');
        fixture.guard();
      } else {
        // Ctrl+K opens the global command palette in every layout.
        assert.equal(await dom('return document.hasFocus()'),true);
        const key=(chord)=>{
          fixture.guard();
          const result=spawnSync('xdotool',['key','--clearmodifiers',chord],{encoding:'utf8',timeout:10000});
          assert.equal(result.status,0,'Native keyboard operation failed');
        };
        key('ctrl+k');
        await until(()=>dom(`const n=document.querySelector('[role="dialog"] input[aria-label="Search commands"]');return !!n&&n===document.activeElement&&document.hasFocus()&&n.value===""`),'native command palette');
        for(const letter of ['o','p','e','n','space','s','e','t','t','i','n','g','s'])key(letter);
        await until(()=>dom(`const n=document.querySelector('[role="dialog"] input[aria-label="Search commands"]');const selected=[...document.querySelectorAll('[role="dialog"] [data-highlighted="true"]')].filter(e=>e.getClientRects().length>0);return n===document.activeElement&&n?.value==="open settings"&&selected.length===1&&selected[0].querySelector("span")?.textContent.trim()==="Open settings"`),'exact Open settings palette result');
        key('Return');
      }
      await until(settingsActive,'real Settings tab active');
    }
    if(desktop){
      const trace=[];
      const observe=v=>{if(trace.length>=300)trace.shift();trace.push(v);};
      try{
        await revealDiagnosticAboutByArrow({dom,until,guard:fixture.guard,click,observe,arrow:()=>{
          nativeSettings??=prepareDesktopFixedInput(process.env.GE_NATIVE_DIR,exportOnly?'desktop-diagnostics-export':'desktop-diagnostics');
          const proof=nativeSettings("diagnostic-rail-down");
          assert.equal(proof.operation,"fixed native diagnostic rail ArrowDown");
          observe({phase:"native-key",proof});
        }});
      }finally{
        // Actual read-only diagnostics of the dedicated synthetic Settings
        // navigation only; never report/store diagnostic text or canary here.
        const out=realpathSync(process.env.GE_E2E_OUTPUT_DIR);
        const runner=realpathSync(process.env.RUNNER_TEMP);
        assert.ok(path.relative(runner,out)&&!path.relative(runner,out).startsWith("..")&&!path.isAbsolute(path.relative(runner,out)),"wrong private evidence output");
        writeFileSync(path.join(out,"diagnostic-rail-proof.json"),JSON.stringify(trace,null,2)+"\n",{flag:"wx"});
      }
    }else await revealDiagnosticAbout({dom,until,guard:fixture.guard,wheel:actualRailWheel});
    await click('css selector',DIAGNOSTIC_ABOUT);
    await until(()=>dom('return document.querySelector('+JSON.stringify(DIAGNOSTIC_ABOUT)+')?.getAttribute("aria-current")==="page"'),'actual About section selected');
    await until(()=>dom('return [...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Generate log report"&&!b.disabled)'),'actual diagnostics section');
    const version=JSON.parse(readFileSync('package.json','utf8')).version;
    const os={linux:'linux',win32:'windows',darwin:'macos'}[process.platform],arch={x64:'x86_64',arm64:'aarch64'}[process.arch];
    assert.ok(version&&os&&arch);
    const rangeButton=label=>click('xpath','//label[normalize-space(.)='+JSON.stringify(label)+']/input[@type="radio"]');
    if(exportOnly){
      const {testDiagnosticExportAbout,parseWindowsSaveQualification}=await import('./e2e-native-diagnostics-export.mjs');
      const saveDialog=process.platform==='darwin'?undefined:mode=>new Promise((resolve,reject)=>{
        assert.ok(['cancel','save'].includes(mode));
        const command=process.platform==='win32'?'pwsh':'/usr/bin/python3';
        const args=process.platform==='win32'?['-NoProfile','-NonInteractive','-STA','-File','scripts/e2e-native-diagnostic-save-windows.ps1',mode]:['-B','scripts/e2e-native-diagnostic-save-linux.py',mode];
        execFile(command,args,{encoding:'utf8',timeout:45000,windowsHide:true},(error,stdout,stderr)=>{
          if(error)return reject(new Error('Exact native Save dialog failed: '+String(error.message)+' '+stderr));
          const expected=mode==='cancel'?'ACTUAL_OWNED_SAVE_DIALOG_CANCEL':'ACTUAL_OWNED_SAVE_DIALOG_SAVE';
          try{
            if(process.platform==='win32')resolve(parseWindowsSaveQualification(stdout,mode));
            else {assert.equal(stdout.trim(),expected);resolve(null);}
          }catch(e){reject(e);}
        });
      });
      await testDiagnosticExportAbout({api,dom,until,record,fixture,button,rangeButton,version,os,arch,saveDialog,saveOnly});
      return;
    }

    for(const [label,hours] of [['Last 2 hours',2],['Last 24 hours',24]]){
      const t=Date.now(),records=fixtureRecords(t);fixture.replace(JSON.stringify(records));
      await rangeButton(label);
      clipboard('write',sentinel);
      await until(()=>clipboard('read')===sentinel,'synthetic clipboard seeded');
      const before=Date.now();await button('Generate log report');
      const report=await until(preview,'report generated from real native backend');
      const after=Date.now(),expected=(hours===2?[[records[0].at,'shell_folder.open_failed']]:[[records[1].at,'browser.handoff_failed'],[records[0].at,'shell_folder.open_failed']]);
      verifyStrictDiagnosticReport(report,{version,os,arch,startMin:before-hours*3600000,startMax:after-hours*3600000,endMin:before,endMax:after,expected,canary});
      assert.ok(clipboard('read')===sentinel,'Generation must not copy automatically');
      await button('Copy report');
      await until(()=>clipboard('read')===report,'actual native explicit copy equals preview');
      assert.ok(!readFileSync(store,'utf8').includes('review_finding_draft_added'),'expired fixture record not pruned');
    }
    await rangeButton('Last 2 hours');

    // This is malformed synthetic serialized storage, never a real secret.
    // The real backend should reject the schema and UI suppress raw errors.
    fixture.replace(JSON.stringify([{at:Date.now()-1000,event:'ui_error',payload:canary}]));
    clipboard('write',sentinel);
    await until(()=>clipboard('read')===sentinel,'synthetic clipboard reset');
    await button('Generate log report');
    await until(visibleError,'generic visible native backend error');
    assert.ok((await preview())===null,'Stale diagnostic content remained after error');
    const leaked=await dom('const c=arguments[0]; return document.body.innerText.includes(c)||[...document.querySelectorAll("textarea")].some(e=>e.value.includes(c))',[canary]);
    assert.equal(leaked,false,'Synthetic private canary appeared in UI');
    assert.ok(clipboard('read')===sentinel,'Error must not copy automatically');
    assert.ok(readFileSync(store,'utf8').includes(canary),'Rejected malformed fixture must not be silently replaced');

    // Repair in the isolated fixture and prove retry reaches the actual backend.
    fixture.replace(JSON.stringify(fixtureRecords(Date.now())));
    await button('Generate log report');
    verifyReport(await until(preview,'actual native retry succeeds'),canary);
    assert.ok(clipboard('read')===sentinel,'Retry must not copy automatically');
    record('GE-SEC-002','native diagnostics malformed storage private error and explicit copy only',{realNativeBackend:true,actualOsClipboard:true,malformedSyntheticStorageRejected:true,exactTimeRange:true,retry:true,noRawCanaryInVisibleReport:true});
    record('GE-NAT-007','native diagnostics generated report and explicit exact clipboard copy',{realNativeBackend:true,actualOsClipboard:true,exactPreview:true,rangeAndRetry:true});
  } finally {
    // Do not return or log raw original/report/canary bytes.
    fixture.restore();
    clipboard('write','SYNTHETIC-DIAGNOSTICS-FIXTURE-COMPLETE');
  }
}
