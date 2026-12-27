// Candidate native Linux subcheck. Invoke only in the dedicated, network-isolated
// hosted desktop with a fresh profile. Never run on a user's desktop/profile.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {createNativeClick} from './e2e-native-click.mjs';

const identifier='io.github.flowforever.giteverything.e2e';
function statOrAbsent(file) {
  try { return lstatSync(file); }
  catch(error) { if(error.code==='ENOENT')return null; throw error; }
}
export function diagnosticStore(env, resolvedAppLocalData) {
  assert.equal(env.GITHUB_ACTIONS,'true');
  assert.equal(env.RUNNER_OS,'Linux');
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
  const args=['-selection','clipboard',operation==='read'?'-o':'-i'];
  const proc=spawnSync('xclip',args,{encoding:'utf8',timeout:10000,...(operation==='write'?{input:value,stdio:['pipe','ignore','ignore']}:{})});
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
export function fixtureStoreSession(env,resolvedAppLocalData){
  const store=diagnosticStore(env,resolvedAppLocalData);
  const original=statOrAbsent(store)?readFileSync(store):null;
  const guard=()=>assert.equal(diagnosticStore(env,resolvedAppLocalData),store);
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
    guard();wheel(row.x,row.y);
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

export async function testNativeDiagnosticsPrivacy({api,dom,until,record}) {
  assert.equal(process.platform,'linux');
  // Read-only native path query; no mock IPC, production path override or writes.
  const appLocalData=await api('POST','/execute/async',{
    script:"const done=arguments[arguments.length-1]; window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:15}).then(done,()=>done(null))",
    args:[],
  });
  const fixture=fixtureStoreSession(process.env,appLocalData);
  const {store}=fixture;
  const canary='SYNTHETIC-PRIVATE-'+randomUUID();
  const sentinel='SYNTHETIC-CLIPBOARD-'+randomUUID();
  // Wait for the actual hit target after the settings tab transition. Only
  // explicit not-dispatched WebDriver interception can retry; no DOM click.
  const click=createNativeClick({api,dom,until,guard:fixture.guard,label:'diagnostics'});
  const button=(label)=>click('xpath','//button[normalize-space(.)='+JSON.stringify(label)+']');
  const preview=()=>dom('return document.querySelector("textarea[aria-label=\\"Diagnostic report preview\\"]")?.value??null');
  const visibleError=()=>dom('return [...document.querySelectorAll("[role=status]")].some(e=>e.textContent.trim()==="Could not generate the local report."&&e.getClientRects().length>0)');
  try {
    // Navigate from the current repo using the real Settings tab or button.
    // WebDriver invokes real clicks; the DOM queries are read-only.
    const settingsActive=()=>dom(`return [...document.querySelectorAll('[data-work-tab="settings"][aria-selected="true"]')].some(e=>e.getClientRects().length>0)`);
    if(!await settingsActive()){
      const settingsEntry=await dom(`const visible=e=>e.getClientRects().length>0&&!e.disabled; return [...document.querySelectorAll('button[data-work-tab="settings"]')].some(visible)?"tab":[...document.querySelectorAll('button[aria-label="Open settings"]')].some(visible)?"button":null`);
      if(settingsEntry==='tab')await click('css selector','button[data-work-tab="settings"]');
      else if(settingsEntry==='button')await click('css selector','button[aria-label="Open settings"]');
      else {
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
    await revealDiagnosticAbout({dom,until,guard:fixture.guard,wheel:actualRailWheel});
    await click('css selector',DIAGNOSTIC_ABOUT);
    await until(()=>dom('return document.querySelector('+JSON.stringify(DIAGNOSTIC_ABOUT)+')?.getAttribute("aria-current")==="page"'),'actual About section selected');
    await until(()=>dom('return [...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Generate log report"&&!b.disabled)'),'actual diagnostics section');
    fixture.replace(JSON.stringify(fixtureRecords(Date.now())));
    clipboard('write',sentinel);
    await until(()=>clipboard('read')===sentinel,'synthetic clipboard seeded');
    await button('Generate log report');
    const report=await until(preview,'report generated from real native backend');
    verifyReport(report,canary);
    assert.ok(clipboard('read')===sentinel,'Generation must not copy automatically');
    await button('Copy report');
    await until(()=>clipboard('read')===report,'actual native explicit copy equals preview');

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
