import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, chmodSync, readFileSync, existsSync, linkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {diagnosticStore,fixtureStoreSession,fixtureRecords,verifyReport} from './e2e-native-diagnostics-privacy.mjs';
test('only private hosted fixture path, no symlink redirection or local computer',()=>{
  const temp=mkdtempSync(path.join(os.tmpdir(),'native-diagnostics-test-'));
  try {
    const root=path.join(temp,'ge-native-e2e.fixture');
    const home=path.join(root,'home'), data=path.join(root,'data');
    const dir=path.join(data,'io.github.flowforever.giteverything.e2e');
    mkdirSync(home,{recursive:true}); mkdirSync(dir,{recursive:true}); chmodSync(root,0o700);
    const store=path.join(dir,'support-diagnostics.json'); writeFileSync(store,'[]');
    const env={GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',GE_NATIVE_NETWORK_ISOLATED:'1',DISPLAY:':fixture',GE_NATIVE_DIR:root,RUNNER_TEMP:temp,HOME:home,XDG_DATA_HOME:data};
    assert.equal(diagnosticStore(env,dir),store);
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
test('exact inside-range event and canary negative checks never pass a blank or leaked report',()=>{
  const now=1800000000000;
  const records=fixtureRecords(now);
  assert.deepEqual(records.map(r=>now-r.at),[60000,10800000,2678400000]);
  const good='GitEverything diagnostic report\n2026-01-01  shell_folder.open_failed\n';
  verifyReport(good,'private-canary');
  for(const invalid of ['',good+'private-canary',good+'browser.handoff_failed',good+'review_workbench.finding_draft_added','GitEverything diagnostic report\n'])assert.throws(()=>verifyReport(invalid,'private-canary'));
});

import { revealDiagnosticAbout, DIAGNOSTIC_RAIL_SNAPSHOT } from './e2e-native-diagnostics-privacy.mjs';
test('diagnostic About waits for real visible rail target and only exact guarded wheel input may reveal clipped target',async()=>{
  const calls=[];
  const rows=[{ready:false,canScrollDown:true,x:130,y:450},{ready:false,canScrollDown:true,x:130,y:450},{ready:true,canScrollDown:false}];
  await revealDiagnosticAbout({
    dom:async(script)=>{assert.equal(script,DIAGNOSTIC_RAIL_SNAPSHOT);assert.ok(!script.includes('.scrollIntoView('));return rows.shift();},
    until:async(fn)=>{const value=await fn();assert.ok(value);return value;},
    guard:()=>calls.push('guard'),
    wheel:(x,y)=>calls.push([x,y]),
  });
  assert.deepEqual(calls,['guard',[130,450],'guard',[130,450]]);
});
test('diagnostic About fails closed on hidden or blocked rail, bad point, or exhausted wheel budget',async()=>{
  for(const entry of [null,{ready:false,canScrollDown:false},{ready:false,canScrollDown:true,x:-1,y:3},{ready:false,canScrollDown:true,x:130,y:450}]){
    let calls=0;
    await assert.rejects(revealDiagnosticAbout({
      dom:async()=>entry,
      until:async(fn)=>{const v=await fn();assert.ok(v);return v;},
      guard:()=>{},
      wheel:()=>calls++,
    }));
    assert.equal(calls,entry?.x===130?3:0);
  }
});
