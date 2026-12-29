import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, lstatSync, mkdirSync, writeFileSync, rmSync, symlinkSync, chmodSync, readFileSync, existsSync, linkSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {diagnosticStore,desktopDiagnosticStore,validateWindowsDiagnosticAcl,windowsDiagnosticAclScript,fixtureStoreSession,fixtureRecords,verifyReport} from './e2e-native-diagnostics-privacy.mjs';
test('only private hosted fixture path, no symlink redirection or local computer', {skip:process.platform!=='linux'},()=>{
  const temp=mkdtempSync(path.join(realpathSync(os.tmpdir()),'native-diagnostics-test-'));
  try {
    const root=path.join(temp,'ge-native-e2e.fixture');
    const home=path.join(root,'home'), data=path.join(root,'data');
    const dir=path.join(data,'io.github.flowforever.giteverything.e2e');
    mkdirSync(home,{recursive:true}); mkdirSync(dir,{recursive:true}); chmodSync(root,0o700);
    const store=path.join(dir,'support-diagnostics.json'); writeFileSync(store,'[]');
    const env={GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',GE_NATIVE_NETWORK_ISOLATED:'1',DISPLAY:':fixture',GE_NATIVE_DIR:root,RUNNER_TEMP:temp,HOME:home,XDG_DATA_HOME:data};
    assert.equal(diagnosticStore(env,dir),store);
    const alias=path.join(temp,'ge-native-e2e.alias');symlinkSync(root,alias,'dir');
    assert.throws(()=>diagnosticStore({...env,GE_NATIVE_DIR:alias},dir),/No redirected fixture root/);
    rmSync(alias);
    assert.throws(()=>diagnosticStore(env,temp),/Unexpected Tauri/);
    const session=fixtureStoreSession(env,dir);
    session.replace('[1]');assert.equal(readFileSync(store,'utf8'),'[1]');
    session.restore();assert.equal(readFileSync(store,'utf8'),'[]');
    rmSync(store);
    const absent=fixtureStoreSession(env,dir);
    assert.equal(existsSync(store),false);
    absent.replace('[2]');assert.equal(readFileSync(store,'utf8'),'[2]');
    absent.restore();assert.equal(existsSync(store),false);
    rmSync(dir,{recursive:true});
    const absentDir=fixtureStoreSession(env,dir);
    absentDir.replace('[3]');assert.equal(readFileSync(store,'utf8'),'[3]');
    absentDir.restore();assert.equal(existsSync(store),false);
    writeFileSync(store,'[]');
    assert.throws(()=>diagnosticStore({...env,GE_NATIVE_NETWORK_ISOLATED:''},dir));
    assert.throws(()=>diagnosticStore({...env,GITHUB_ACTIONS:'false'},dir));
    assert.throws(()=>diagnosticStore({...env,HOME:temp},dir));
    rmSync(store);const external=path.join(temp,'different.json');writeFileSync(external,'[]');symlinkSync(external,store);
    assert.throws(()=>diagnosticStore(env,dir),/regular fixture/);
    rmSync(store);linkSync(external,store);
    assert.throws(()=>diagnosticStore(env,dir),/regular fixture/);
    rmSync(dir,{recursive:true});symlinkSync(temp,dir,'dir');
    assert.throws(()=>diagnosticStore(env,dir),/Private directory/);
    assert.equal(readFileSync(external,'utf8'),'[]');
  }finally{rmSync(temp,{recursive:true,force:true});}
});
// The live Windows ownership check is independent of Git fixtures. Keep it
// required exactly once in the dedicated native diagnostics job, and retain
// the pure ACL validator in every scenario. Missing/mismatched scope fails.
function desktopDiagnosticGuardRequired(platform,scenario,mode){
  if(['win32','darwin'].includes(platform) && scenario){
    const required=['desktop-diagnostics','desktop-diagnostics-export'].includes(scenario);
    assert.equal(mode,required?'required':'not-applicable',
      'Desktop diagnostic live-guard scope must match the dedicated lane');
    return required;
  }
  assert.equal(mode,undefined,'Unexpected diagnostic live-guard declaration');
  return ['win32','darwin'].includes(platform);
}
const macDiagnosticRetryRef='refs/heads/test/e2e-native-functional-frozen-macos-diagnostics-retry';
function assertHostedMacDiagnosticRetry(env,platform){
  assert.equal(platform,'darwin');assert.equal(env.GITHUB_ACTIONS,'true');
  assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(env.RUNNER_OS,'macOS');
  assert.equal(env.GITHUB_REPOSITORY,'flowforever/GitEverything');assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(env.GITHUB_REF,macDiagnosticRetryRef);
  assert.equal(env.GITHUB_WORKFLOW_REF,'flowforever/GitEverything/.github/workflows/e2e-regression.yml@'+macDiagnosticRetryRef);
  assert.equal(env.GE_FROZEN_DESKTOP_SCENARIO,'desktop-diagnostics');
  assert.equal(env.GE_E2E_DESKTOP_DIAGNOSTIC_GUARD,'required');
}
test('exact Mac diagnostic retry live guard refuses original and foreign routes',()=>{
  const env={GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'macOS',GITHUB_REPOSITORY:'flowforever/GitEverything',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:macDiagnosticRetryRef,GITHUB_WORKFLOW_REF:'flowforever/GitEverything/.github/workflows/e2e-regression.yml@'+macDiagnosticRetryRef,GE_FROZEN_DESKTOP_SCENARIO:'desktop-diagnostics',GE_E2E_DESKTOP_DIAGNOSTIC_GUARD:'required'};
  assert.doesNotThrow(()=>assertHostedMacDiagnosticRetry(env,'darwin'));
  for(const change of [{GITHUB_REF:'refs/heads/test/e2e-native-functional-frozen'},{GITHUB_REF:'refs/heads/master'},{GITHUB_WORKFLOW_REF:'foreign'},{GE_FROZEN_DESKTOP_SCENARIO:'desktop-diagnostics-export'},{GE_E2E_DESKTOP_DIAGNOSTIC_GUARD:'not-applicable'},{RUNNER_ENVIRONMENT:'self-hosted'}])assert.throws(()=>assertHostedMacDiagnosticRetry({...env,...change},'darwin'));
  assert.throws(()=>assertHostedMacDiagnosticRetry(env,'win32'));
});
test('Desktop live diagnostic guard is required in exactly the dedicated diagnostics lane',()=>{
  assert.equal(desktopDiagnosticGuardRequired('win32','desktop-diagnostics','required'),true);
  assert.equal(desktopDiagnosticGuardRequired('win32','desktop-diagnostics-export','required'),true);
  assert.equal(desktopDiagnosticGuardRequired('darwin','desktop-diagnostics-export','required'),true);
  assert.throws(()=>desktopDiagnosticGuardRequired('win32','desktop-diagnostics-export','not-applicable'));
  assert.equal(desktopDiagnosticGuardRequired('win32','core','not-applicable'),false);
  assert.equal(desktopDiagnosticGuardRequired('win32',undefined,undefined),true);
  assert.equal(desktopDiagnosticGuardRequired('darwin','desktop-diagnostics','required'),true);
  assert.equal(desktopDiagnosticGuardRequired('darwin','core','not-applicable'),false);
  assert.throws(()=>desktopDiagnosticGuardRequired('darwin','desktop-diagnostics','not-applicable'));
  assert.equal(desktopDiagnosticGuardRequired('linux',undefined,undefined),false);
  for(const mode of [undefined,'not-applicable'])assert.throws(()=>desktopDiagnosticGuardRequired('win32','desktop-diagnostics',mode));
  assert.throws(()=>desktopDiagnosticGuardRequired('win32','core','required'));
});
test('actual desktop diagnostic fixture has exact user ownership, restores bytes and rejects wrong paths, aliases and links',
  {skip:!desktopDiagnosticGuardRequired(process.platform,process.env.GE_FROZEN_DESKTOP_SCENARIO,process.env.GE_E2E_DESKTOP_DIAGNOSTIC_GUARD)||(process.platform==='win32'&&!process.env.GE_FROZEN_DESKTOP_SCENARIO)},()=>{
  let parent=realpathSync.native(os.tmpdir());
  if(process.platform==='darwin'&&process.env.GE_FROZEN_DESKTOP_SCENARIO)assertHostedMacDiagnosticRetry(process.env,process.platform);
  if(process.platform==='win32'){
    // The dedicated disposable CI process creates this protected root before
    // launching Node with exact TokenUser as default owner. No local user
    // token or ACL mutation; missing hosted setup fails, not skips.
    assert.equal(process.env.GITHUB_ACTIONS,'true');
    assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
    assert.equal(process.env.RUNNER_OS,'Windows');
    assert.equal(process.env.GITHUB_REPOSITORY,'flowforever/GitEverything');
    assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
    assert.equal(process.env.GITHUB_REF,'refs/heads/test/e2e-native-functional-frozen');
    assert.ok(['desktop-diagnostics','desktop-diagnostics-export'].includes(process.env.GE_FROZEN_DESKTOP_SCENARIO),'exact hosted diagnostic lane required');
    const fold=p=>p.replaceAll('\\','/').toLowerCase();
    parent=realpathSync.native(process.env.GE_DIAGNOSTIC_UT_PARENT);
    assert.equal(fold(path.resolve(process.env.GE_DIAGNOSTIC_UT_PARENT)),fold(parent));
    assert.equal(fold(path.dirname(parent)),fold(realpathSync.native(process.env.RUNNER_TEMP)));
    assert.match(path.basename(parent),/^ge-native-diag-ut-[a-f0-9]{32}$/);
    const st=lstatSync(parent);assert.ok(st.isDirectory()&&!st.isSymbolicLink());
  }
  const temp=mkdtempSync(path.join(parent,'native-desktop-diagnostics-test-'));
  try{
    const root=path.join(temp,process.platform==='win32'?'ge-native-e2e-fixture':'ge-native-mac.fixture');
    const profile=path.join(root,'profile'), store=path.join(profile,'support-diagnostics.json');
    mkdirSync(root,{mode:0o700});mkdirSync(profile,{mode:0o700});
    const env={GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:process.platform==='win32'?'Windows':'macOS',RUNNER_TEMP:temp,GE_NATIVE_DIR:root,GE_NATIVE_PROFILE:profile};
    writeFileSync(store,'[]',{mode:0o600});
    assert.equal(desktopDiagnosticStore(env,profile),store);
    assert.throws(()=>diagnosticStore({...env,RUNNER_OS:'Linux',GE_NATIVE_NETWORK_ISOLATED:'1'},profile),/actual POSIX\/Linux owner guard/);
    assert.throws(()=>desktopDiagnosticStore({...env,GITHUB_ACTIONS:'false'},profile));
    assert.throws(()=>desktopDiagnosticStore({...env,GE_NATIVE_PROFILE:temp},profile));
    assert.throws(()=>desktopDiagnosticStore(env,temp));
    assert.throws(()=>desktopDiagnosticStore({...env,GH_TOKEN:'synthetic-test-token'},profile));
    const session=fixtureStoreSession(env,profile,desktopDiagnosticStore);
    session.replace('[1]');assert.equal(readFileSync(store,'utf8'),'[1]');
    session.restore();assert.equal(readFileSync(store,'utf8'),'[]');
    rmSync(store);
    const absent=fixtureStoreSession(env,profile,desktopDiagnosticStore);
    absent.replace('[2]');assert.equal(readFileSync(store,'utf8'),'[2]');
    absent.restore();assert.equal(existsSync(store),false);
    const other=path.join(temp,'foreign.json');writeFileSync(other,'untouched',{mode:0o600});
    linkSync(other,store);
    assert.throws(()=>desktopDiagnosticStore(env,profile));
    rmSync(store);assert.equal(readFileSync(other,'utf8'),'untouched');
    // An actual Windows directory junction (or POSIX symlink) must not be
    // accepted as the private fixture profile. No symlink privilege needed
    // for junctions, and never create a link outside this owned temp root.
    rmSync(profile,{recursive:true});symlinkSync(temp,profile,process.platform==='win32'?'junction':'dir');
    assert.throws(()=>desktopDiagnosticStore(env,profile));
  }finally{rmSync(temp,{recursive:true,force:true});}
});
test('Windows owner ACL proof rejects wrong owner, wrong path, broad user grant or non-template CREATOR OWNER',()=>{
  const sid='S-1-5-21-1-2-3-1001',paths=['C:/private/profile'];
  const proof={sid,entries:[{path:paths[0],owner:sid,rules:[{sid,type:'Allow'},{sid:'S-1-5-18',type:'Allow'},{sid:'S-1-3-0',type:'Allow',inheritOnly:true}]}]};
  validateWindowsDiagnosticAcl(proof,paths);
  for(const mutate of [
    p=>p.entries[0].owner='S-1-5-32-544',
    p=>p.entries[0].path='C:/wrong',
    p=>p.entries[0].rules.push({sid:'S-1-5-32-545',type:'Allow'}),
    p=>p.entries[0].rules[2].inheritOnly=false,
    p=>p.entries[0].rules=[],
  ]){const invalid=structuredClone(proof);mutate(invalid);assert.throws(()=>validateWindowsDiagnosticAcl(invalid,paths));}
});
test('exact inside-range event and canary negative checks never pass a blank or leaked report',()=>{
  const now=1800000000000;
  const records=fixtureRecords(now);
  assert.deepEqual(records.map(r=>now-r.at),[60000,10800000,2678400000]);
  const good='GitEverything diagnostic report\n2026-01-01  shell_folder.open_failed\n';
  verifyReport(good,'private-canary');
  for(const invalid of ['',good+'private-canary',good+'browser.handoff_failed',good+'review_workbench.finding_draft_added','GitEverything diagnostic report\n'])assert.throws(()=>verifyReport(invalid,'private-canary'));
});

import { revealDiagnosticAbout, DIAGNOSTIC_RAIL_SNAPSHOT } from './e2e-native-diagnostics-privacy.mjs';
test('diagnostic About waits for actual wheel progress and settles before sending another input',async()=>{
  const calls=[];
  const clipped=(scrollTop)=>({ready:false,canScrollDown:true,x:130,y:450,scrollTop});
  // Original tenth observed failure: wheel had not landed when runner
  // checked again. Stale geometry must not consume another wheel.
  const rows=[clipped(0),clipped(0),clipped(0),clipped(20),clipped(40),clipped(40),clipped(40),{ready:true,canScrollDown:false,scrollTop:82}];
  await revealDiagnosticAbout({
    dom:async(script)=>{assert.equal(script,DIAGNOSTIC_RAIL_SNAPSHOT);assert.ok(!script.includes('.scrollIntoView('));return rows.shift();},
    until:async(fn)=>{for(let i=0;i<20;i++){const value=await fn();if(value)return value;}throw new Error('no observed progress');},
    guard:()=>calls.push('guard'),
    wheel:(x,y)=>calls.push([x,y]),
  });
  assert.deepEqual(calls,['guard',[130,450],'guard',[130,450]]);
  assert.equal(rows.length,0);
});
test('diagnostic About fails closed on hidden, blocked, no movement, wrong direction or bad point',async()=>{
  for(const entry of [null,{ready:false,canScrollDown:false},{ready:false,canScrollDown:true,x:-1,y:3,scrollTop:0},{ready:false,canScrollDown:true,x:130,y:450,scrollTop:10}]){
    let calls=0,reads=0;
    await assert.rejects(revealDiagnosticAbout({
      dom:async()=>entry&&{...entry,scrollTop:reads++===0?entry.scrollTop:entry.scrollTop-1},
      until:async(fn)=>{for(let i=0;i<12;i++){const v=await fn();if(v)return v;}throw new Error('no observed progress');},
      guard:()=>{},
      wheel:()=>calls++,
    }));
    assert.equal(calls,entry?.x===130?1:0);
  }
});
test('diagnostic About wheel budget remains bounded even when rail scrolls but hit never arrives',async()=>{
  let top=0,calls=0;
  await assert.rejects(revealDiagnosticAbout({
    dom:async()=>({ready:false,canScrollDown:true,x:130,y:450,scrollTop:top}),
    until:async(fn)=>{for(let i=0;i<20;i++){const v=await fn();if(v)return v;}throw new Error('no progress');},
    guard:()=>{},
    wheel:()=>{calls++;top+=12;},
  }),/bounded rail scroll/);
  assert.equal(calls,8);
});

test('strict native report checks exact platform, version, UTC bounds and ordered events',async()=>{
  const {verifyStrictDiagnosticReport}=await import('./e2e-native-diagnostics-privacy.mjs');
  const start=Date.parse('2026-12-27T00:00:00.000Z'),end=start+86400000;
  const early=start+60000,late=start+7200000;
  const iso=t=>new Date(t).toISOString();
  const report='GitEverything diagnostic report\nApp version at export: 0.14.0\nPlatform: linux (x86_64)\nRange (UTC): '+iso(start)+' to '+iso(end)+'\n\n'+iso(early)+'  browser.handoff_failed\n'+iso(late)+'  shell_folder.open_failed\n';
  const expected={version:'0.14.0',os:'linux',arch:'x86_64',startMin:start,startMax:start,endMin:end,endMax:end,expected:[[early,'browser.handoff_failed'],[late,'shell_folder.open_failed']],canary:'SYNTHETIC-PRIVATE'};
  assert.equal(verifyStrictDiagnosticReport(report,expected).rows.length,2);
  for(const bad of [report.replace('0.14.0','0.0.0'),report.replace('linux','windows'),report.replace(iso(start),iso(start-1)),report.replace('browser.handoff_failed','wrong.event'),report+'SYNTHETIC-PRIVATE\n',report.replace(iso(early),iso(end+1))])assert.throws(()=>verifyStrictDiagnosticReport(bad,expected));
});

test("Windows private ACL reader is read-only .NET owner/DACL access, not module autoload",()=>{
 const source=windowsDiagnosticAclScript();
 assert.match(source,/DirectoryInfo.*?\.GetAccessControl\(\$sections\)/);
 assert.match(source,/FileInfo.*?\.GetAccessControl\(\$sections\)/);
 assert.match(source,/AccessControlSections\]::Access -bor .*?::Owner/);
 assert.match(source,/GetAccessRules\(\$true,\$true,\$sidType\)/);
 assert.match(source,/GetOwner\(\$sidType\)/);
 assert.doesNotMatch(source,/\b(?:Get-Acl|Set-Acl|SetAccessControl|icacls)\b/);
});

test('Windows diagnostic owner setup only selects existing own token user for fresh protected roots; strict reader unchanged',()=>{
 const setup=readFileSync(new URL('./e2e-native-windows-diagnostic-owner.ps1',import.meta.url),'utf8');
 const run=readFileSync(new URL('./e2e-native-windows-frozen.ps1',import.meta.url),'utf8');
 assert.match(setup,/TOKEN_QUERY\|TOKEN_ADJUST_DEFAULT/);
 assert.match(setup,/user!=expectedUser/);
 assert.match(setup,/SetOwner\(t,user\)/);
 assert.match(setup,/Sid\(t,TokenOwner\)!=user/);
 assert.match(setup,/SetOwner\(t,previous\)/);
 assert.match(setup,/D:P\(A;OICI;FA/);
 assert.match(setup,/CreateDirectoryW\(path,ref a\)/);
 assert.match(setup,/Test-Path -LiteralPath \$full/);
 assert.doesNotMatch(setup,/AdjustTokenPrivileges|SetNamedSecurityInfo|SetAccessControl|icacls|Set-Acl|takeown/i);
 assert.ok(run.indexOf('Enter-HostedDiagnosticOwner')<run.indexOf('New-HostedDiagnosticPrivateRoot'));
 assert.ok(run.indexOf('New-HostedDiagnosticPrivateRoot')<run.indexOf('Start-Process -FilePath'));
 assert.match(run,/Restore-HostedDiagnosticOwner \$diagnosticToken/);
});

import {revealDiagnosticAboutByArrow,DIAGNOSTIC_RAIL_FOCUS} from './e2e-native-diagnostics-privacy.mjs';
import {verifyFixedDesktopInputProof} from './e2e-native-desktop-fixed-input.mjs';
test("desktop ArrowDown route requires every exact selected and focused rail item before About hit",async()=>{
 const items=["general","appearance","about"];let step=0,calls=[];
 const opts={dom:async s=>s===DIAGNOSTIC_RAIL_FOCUS?{items,focused:items[step],active:[items[step]],tabbable:[items[step]]}:{ready:step===2,canScrollDown:step<2},
  until:async f=>{for(let i=0;i<4;i++){const result=await f();if(result)return result;}throw Error("no exact observation");},
  guard:()=>calls.push("guard"),click:async(...args)=>calls.push(args),arrow:async()=>{calls.push("arrow");step++;}};
 await revealDiagnosticAboutByArrow(opts);assert.equal(step,2);assert.equal(calls.filter(c=>c==="arrow").length,2);
 step=0;await assert.rejects(revealDiagnosticAboutByArrow({...opts,arrow:async()=>{step+=2;}}),/no exact observation/);
 step=0;await assert.rejects(revealDiagnosticAboutByArrow({...opts,arrow:async()=>{}}),/no exact observation/);
 step=0;await assert.rejects(revealDiagnosticAboutByArrow({...opts,dom:async s=>s===DIAGNOSTIC_RAIL_FOCUS?{items,focused:items[step],active:["general"],tabbable:["general"]}:{ready:false,canScrollDown:true}}),/no exact observation/);
 step=0;await assert.rejects(revealDiagnosticAboutByArrow({...opts,dom:async s=>s===DIAGNOSTIC_RAIL_FOCUS?{items:step===0?items:["general","appearance","unexpected","about"],focused:items[step],active:[items[step]],tabbable:[items[step]]}:{ready:false,canScrollDown:true}}),/no exact observation/);
});
test("fixed desktop diagnostic ArrowDown proof fails closed wrong mode or stale target",()=>{
 const proof={pid:123,operation:"fixed native diagnostic rail ArrowDown",keys:["Down"],...(process.platform==="win32"?{hwnd:321,focusForced:false}:{windowID:321,globalInputPosted:false,permissionsChanged:false})};
 verifyFixedDesktopInputProof(proof,123,"desktop-diagnostics","diagnostic-rail-down");
 for(const [p,pid,scenario,mode] of [[proof,456,"desktop-diagnostics","diagnostic-rail-down"],[proof,123,"desktop-diagnostics","diagnostic-rail-tab"],[proof,123,"desktop-global-worktrees","diagnostic-rail-down"],[{...proof,keys:["Tab"]},123,"desktop-diagnostics","diagnostic-rail-down"]])assert.throws(()=>verifyFixedDesktopInputProof(p,pid,scenario,mode));
});
