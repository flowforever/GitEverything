// Native desktop Follow Latest through actual synthetic shell observation.
// No real provider, credentials, arbitrary hook execution, direct store writes,
// fake watch event, or product rebuild. The exact shipped hook observes a
// separate owned process's real file modifications; the renderer must follow
// only Git-confirmed changes. This candidate is not a hosted result.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { assertHostedDesktopGit, normalizeFixturePath } from "./e2e-native-desktop-git-fixtures.mjs";
import { createNativeClick } from "./e2e-native-click.mjs";
import { fixtureSnapshot } from "./e2e-native-git-gap-fixtures.mjs";
import { assertHookSilent } from "./e2e-native-agent-progress.mjs";
import { assertFollowHookConfig } from "./e2e-native-follow-hook-config.mjs";
import {parseShellReceipt,actualBeforeSnapshot,exactScopedShellReceipt} from "./e2e-native-follow-shell-receipt.mjs";
import {followInventoryFilter,followInventoryRow,readFollowInventory,exactInventoryScope,exactInventoryObservedRow,exactInventoryCurrent} from "./e2e-native-follow-inventory.mjs";
import { exactFollowStatus, followFiles } from "./e2e-native-worktree-follow.mjs";
const session="00000000-0000-4000-8000-000000000093";
const names=["io.github.flowforever.gitdesktop","com.thebguy.gitdesktop"];
const norm=normalizeFixturePath;
const textFor=p=>"Synthetic observed "+p+"\n";
const plain=(p,dir=true)=>{
  const s=lstatSync(p);assert.ok(!s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()));
  assert.equal(norm(realpathSync(p)),norm(path.resolve(p)));
};
const isAbsent=p=>{try{lstatSync(p);return false}catch(e){if(e.code==="ENOENT")return true;throw e}};
export function exactFreshProgressCandidates(base) {
  plain(base);
  const candidates=names.map(n=>path.join(base,n,"agent-progress-v1"));
  for(const dir of candidates){
    const parent=path.dirname(dir);if(!isAbsent(parent))plain(parent);
    assert.equal(isAbsent(dir),true,"Existing progress profile, refuse all access");
  }
  return candidates;
}
export function externalFixtureEdit(repo,file){
  assert.ok(followFiles.includes(file));
  plain(repo);assert.equal(isAbsent(path.join(repo,file)),true);
  // A fresh owned child, actual filesystem write, not a simulated event in
  // the WebView. No shell, no arbitrary command or file path.
  const script=`const a=require("node:assert/strict"),f=require("node:fs"),p=require("node:path");
    const [root,name]=process.argv.slice(1);a.ok(/^e2e-follow-[a-f]\\.txt$/.test(name));
    const norm=s=>process.platform==="win32"?s.replaceAll("\\\\","/").toLowerCase():s;
    a.equal(norm(f.realpathSync(root)),norm(p.resolve(root)));a.equal(norm(f.realpathSync(process.cwd())),norm(root));
    const file=p.join(root,name);f.writeFileSync(file,"Synthetic observed "+name+"\\n",{flag:"wx",mode:0o600});`;
  const r=spawnSync(process.execPath,["-e",script,repo,file],{cwd:repo,encoding:"utf8",timeout:10000,windowsHide:true});
  assert.equal(r.status,0,r.stderr);assert.equal(r.signal,null);assert.equal(r.stdout,"");
  plain(path.join(repo,file),false);assert.equal(readFileSync(path.join(repo,file),"utf8"),textFor(file));
}
export function exactObservedEvent(events,call,file,repo){
  const matching=events.filter(e=>e?.toolUseId===call&&e.sessionId===session&&e.provider==="codex");
  return matching.length===1&&matching[0].status==="observed"&&typeof matching[0].worktreePath==="string"&&norm(matching[0].worktreePath)===norm(repo)&&
    JSON.stringify(matching[0].paths)===JSON.stringify([file])&&Number.isSafeInteger(matching[0].timestamp)&&matching[0].timestamp>0;
}
function progressBase(root){
  assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
  if(process.platform==="win32"){
    // dirs::data_local_dir is a real Windows Known Folder, not GD_SETTINGS_DIR.
    // Read the actual OS location; only an absent progress subdirectory on the
    // dedicated disposable GitHub runner is eligible. Never touch an existing
    // profile or modify the Known Folder mapping.
    const r=spawnSync("pwsh",["-NoProfile","-NonInteractive","-Command","[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)"],{encoding:"utf8",timeout:10000,windowsHide:true});
    assert.equal(r.status,0,r.stderr);const base=r.stdout.trim();
    assert.ok(path.isAbsolute(base));assert.equal(norm(base),norm(process.env.LOCALAPPDATA));plain(base);return base;
  }
  assert.equal(process.platform,"darwin");
  const home=path.join(root,"home");assert.equal(norm(process.env.HOME),norm(home));assert.equal(norm(os.homedir()),norm(home));assert.equal(norm(process.env.CFFIXED_USER_HOME),norm(home));
  const lib=path.join(home,"Library"),base=path.join(lib,"Application Support");
  for(const d of [lib,base]){if(!existsSync(d))mkdirSync(d,{mode:0o700});plain(d)}
  return base;
}
import { readFollowLeaveState, exactFollowSavePrompt } from "./e2e-native-follow-leave-state.mjs";
export { exactFollowSavePrompt } from "./e2e-native-follow-leave-state.mjs";
export async function testNativeDesktopFollow({api,dom,until,repo,out,record}){
  assert.equal(process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,"desktop-worktree-follow");
  assert.equal(process.env.GE_FROZEN_DESKTOP_RUNTIME,"1");
  const f=assertHostedDesktopGit({repo,out}),root=f.root;
  f.guard();
  const candidates=exactFreshProgressCandidates(progressBase(root));
  const providerHome=path.join(root,"desktop-follow-codex-home"),hookfile=path.join(providerHome,"hooks.json");
  assert.equal(isAbsent(providerHome),true);mkdirSync(providerHome,{mode:0o700});plain(providerHome);
  // Settings performs read-only discovery of both provider config files. Do
  // not even open it if a preexisting real provider configuration is present.
  assert.ok(!process.env.CODEX_HOME || norm(process.env.CODEX_HOME)===norm(providerHome));
  for(const h of [os.homedir(),process.env.USERPROFILE,process.env.HOME].filter(Boolean)){
    assert.equal(isAbsent(path.join(h,".codex","hooks.json")),true);
    assert.equal(isAbsent(path.join(h,".claude","settings.json")),true);
  }
  const before=fixtureSnapshot(repo,"e2e-file.txt"),created=[];
  assert.equal(before.status,"");
  const guard=()=>{
    plain(repo);plain(path.join(repo,".git"));plain(providerHome);
    const now=fixtureSnapshot(repo,"e2e-file.txt");
    for(const k of ["branch","head","refs","index","stash","config","bytes"])assert.equal(now[k],before[k],"unexpected Git "+k);
    assert.ok(exactFollowStatus(now.status,before.status,created));
    for(const file of created){plain(path.join(repo,file),false);assert.equal(readFileSync(path.join(repo,file),"utf8"),textFor(file))}
  };
  const click=createNativeClick({api,dom,until,guard,label:"desktop Follow Latest"});
  const css=s=>click("css selector",s), text=s=>click("xpath","//button[normalize-space(.)="+JSON.stringify(s)+"]");
  const settings='[data-work-tab="settings"]',repoTab="[data-work-tab="+JSON.stringify(JSON.stringify(["repository",norm(repo)]))+"]";
  const activity="summary[data-agent-follow-control]",toggle='[role="switch"][data-agent-follow-control]',filter=followInventoryFilter;
  const row=followInventoryRow;
  const visible=s=>dom("const n=document.querySelector("+JSON.stringify(s)+");return !!n&&n.getClientRects().length>0");
  const inventory=p=>dom(`return (${readFollowInventory.toString()})(document,${JSON.stringify(p)})`);
  let selectAttempt=0;
  const exactSelect=async p=>{
    let last;const attempt=++selectAttempt;
    return until(async()=>{last=await inventory(p);return exactInventoryCurrent(last,p)},"exact native selected inventory file and unstaged diff "+p,35000).catch(error=>{
      // Only bounded fixture-specific projected fields, no arbitrary DOM or
      // private provider contents. Retain the exact failing predicate state.
      writeFileSync(path.join(out,"desktop-follow-selected-"+attempt+"-"+p+".json"),JSON.stringify(last??null,null,2),{flag:"wx"});throw error;
    });
  };
  const focused=async()=>{const v=await inventory(followFiles[0]);return exactInventoryScope(v)&&v.focused===true};
  const oldFocus=()=>until(focused,"exact actual filter focus");
  const shot=async name=>{
    const png=Buffer.from(await api("GET","/screenshot"),"base64");assert.ok(png.length>1000&&png.subarray(0,8).toString("hex")==="89504e470d0a1a0a");
    writeFileSync(path.join(out,"desktop-follow-"+name+".png"),png,{flag:"wx"});
  };
  // Use a real visible Settings control when available, else the normal
  // WebDriver keyboard chord on the existing owned repo. No synthetic events,
  // no generic OS input helper or permission change.
  if(await visible(settings))await css(settings);
  else if(await visible('button[aria-label="Open settings"]'))await css('button[aria-label="Open settings"]');
  else{
    const id=await css(repoTab);assert.equal(await dom("return document.hasFocus()"),true);
    const keys=(process.platform==="darwin"?"\uE03D":"\uE009")+",\uE000";
    await api("POST","/element/"+id+"/value",{text:keys,value:[...keys]});
  }
  await until(()=>dom("return document.querySelector('[data-work-tab=settings]')?.getAttribute('aria-selected')==='true'"),"actual Settings active");
  await css('nav[aria-label="Settings sections"] button[data-rail-item="agent-integrations"]');
  const scope='button[aria-label="Track repository: FixtureCheckout"]';
  await css(scope);
  await until(()=>dom("return document.querySelector('button[aria-label=\"Stop tracking: FixtureCheckout\"]')?.getAttribute('aria-pressed')==='true'"),"exact manual repository scope");
  const data=await until(()=>{
    const found=candidates.filter(existsSync);if(found.length!==1)return false;
    plain(found[0]);return found[0];
  },"one exact newly created native progress root");
  const readPrefs=()=>{
    const p=path.join(data,"preferences.json");plain(p,false);assert.ok(lstatSync(p).size<65536);
    const v=JSON.parse(readFileSync(p,"utf8"));assert.equal(v.auto_track_registered,false);assert.equal(v.scopes.length,1);
    assert.equal(norm(v.scopes[0].root),norm(repo));assert.equal(norm(v.scopes[0].common),norm(path.join(repo,".git")));return v;
  };
  assert.deepEqual(readPrefs().installed,{});
  const input='input#agent-codex-home',id=await css(input);
  await api("POST","/element/"+id+"/value",{text:providerHome,value:[...providerHome]});
  await until(()=>dom("return document.querySelector("+JSON.stringify(input)+")?.value==="+JSON.stringify(providerHome)),"exact synthetic Codex Home entered");
  await click("xpath",'//p[normalize-space(.)="Codex"]/ancestor::div[.//button[normalize-space(.)="Connect"]][1]//button[normalize-space(.)="Connect"]');
  await until(()=>dom("return [...document.querySelectorAll('[role=dialog]')].some(n=>n.innerText.includes('Install local hooks')&&n.innerText.includes("+JSON.stringify(hookfile)+"))"),"exact synthetic hook install preview");
  await text("Install hooks");
  await until(()=>existsSync(hookfile)&&!!readPrefs().installed.codex,"actual synthetic hook installed and ownership persisted");
  plain(hookfile,false);const installed=readPrefs().installed;assert.deepEqual(Object.keys(installed),["codex"]);
  assert.equal(norm(installed.codex.configPath),norm(hookfile));
  const verifyInstalled=()=>{plain(hookfile,false);assert.ok(lstatSync(hookfile).size<65536);plain(process.env.GE_NATIVE_BIN,false);
    assertFollowHookConfig({doc:JSON.parse(readFileSync(hookfile,"utf8")),command:installed.codex.command,binary:process.env.GE_NATIVE_BIN});};
  verifyInstalled();
  const hookBytes=readFileSync(hookfile);
  const repoActive=()=>dom("return document.querySelector("+JSON.stringify(repoTab)+")?.getAttribute('aria-selected')==='true'");
  const leaveState=()=>dom(`return (${readFollowLeaveState.toString()})(document,${JSON.stringify(repoTab)},${JSON.stringify(input)})`);
  await css(repoTab);
  // A healthy direct switch is allowed only with the exact original active
  // checkout. If Settings holds the move, use its actual Save and close.
  let lastLeaveState;
  const leaving=await until(async()=>{const v=await leaveState();lastLeaveState=v;return exactFollowSavePrompt(v,providerHome)||v.repoActive&&v.dialogs.length===0?v:false},"exact repo switch or Settings unsaved prompt").catch(error=>{
    // Retain exact fixture-only state at the failure boundary instead of
    // another blind selector retry. No UI write or product API invocation.
    writeFileSync(path.join(out,"desktop-follow-leave-state.json"),JSON.stringify(lastLeaveState??null,null,2),{flag:"wx"});throw error;
  });
  if(exactFollowSavePrompt(leaving,providerHome)){
    guard();assert.deepEqual(readPrefs().installed,installed);assert.deepEqual(readFileSync(hookfile),hookBytes);
    await click("xpath",'//*[@role="dialog"][.//*[@data-slot="dialog-title"][normalize-space(.)="Unsaved changes"]]//*[@data-slot="dialog-footer"]//button[normalize-space(.)="Save and close"]');
  }
  await until(async()=>await repoActive()&&(await leaveState()).dialogs.length===0,"exact repository active after Settings leave");
  guard();plain(hookfile,false);assert.deepEqual(readFileSync(hookfile),hookBytes);assert.deepEqual(readPrefs().installed,installed);
  assert.equal(norm(readPrefs().installed.codex.configPath),norm(hookfile));
  // Keep the actual default All Files view; do not change the user's scope to
  // make the obsolete Changes-only selector pass.
  await until(async()=>exactInventoryScope(await inventory(followFiles[0])),"actual All Files repository inventory and exact filter");
  // No fake event; the binary's actual shell snapshot detects changes made by
  // the external fixture process between PreToolUse and PostToolUse.
  const hook=(event,call)=>{
    guard();verifyInstalled();assert.deepEqual(readPrefs().installed,installed);
    const result=spawnSync(process.env.GE_NATIVE_BIN,["agent-progress","codex","giteverything-agent-progress-v1"],{
      cwd:repo,env:process.env,input:JSON.stringify({cwd:repo,session_id:session,tool_use_id:call,hook_event_name:event,tool_name:"Bash",tool_input:{command:"synthetic owned external fixture writer"},tool_response:{}}),encoding:"utf8",timeout:12000,maxBuffer:65536,windowsHide:true
    });assertHookSilent(result);
  };
  const readReceipts=()=>{
    const d=path.join(data,"events");if(!existsSync(d))return [];
    plain(d);const files=readdirSync(d).filter(n=>n.endsWith(".json"));assert.ok(files.length<=10);
    return files.map(n=>{assert.match(n,/^[a-f0-9]{40}\.json$/);const p=path.join(d,n);plain(p,false);assert.ok(lstatSync(p).size<262144);return parseShellReceipt(readFileSync(p,"utf8"))});
  };
  const readEvents=()=>readReceipts().map(x=>x.event);
  const receiptProof=async(call,phase,expected)=>{
    let latest=[];const matching=rows=>rows.filter(x=>x?.event?.toolUseId===call&&x.event.provider==="codex"&&x.event.sessionId===session&&typeof x.event.worktreePath==="string"&&norm(x.event.worktreePath)===norm(repo));
    const save=()=>writeFileSync(path.join(out,"desktop-follow-shell-"+call+"-"+phase+".json"),JSON.stringify({expected,actual:matching(latest)},null,2),{flag:"wx"});
    await until(()=>{latest=readReceipts();return exactScopedShellReceipt(latest,{repo,session,call,now:Date.now(),...expected})},"actual native "+phase+" shell receipt").catch(error=>{save();throw error});
    save();
  };
  const edit=p=>{guard();externalFixtureEdit(repo,p);created.push(p);guard()};
  const batch=async(p,call)=>{
    guard();const before=actualBeforeSnapshot(repo,created),since=Date.now();
    hook("PreToolUse",call);
    await receiptProof(call,"before",{since,before});
    assert.deepEqual(actualBeforeSnapshot(repo,created),before);guard();
    edit(p);const postSince=Date.now();hook("PostToolUse",call);
    await receiptProof(call,"after",{since:postSince,file:p});
    await until(()=>exactObservedEvent(readEvents(),call,p,repo),"real shipped hook observed exact external Git file");
    let last;
    await until(async()=>{last=await inventory(p);return exactInventoryObservedRow(last)},"actual Git watcher inventory row and observed badge "+p,35000).catch(error=>{
      writeFileSync(path.join(out,"desktop-follow-inventory-"+p+".json"),JSON.stringify(last??null,null,2),{flag:"wx"});throw error;
    });
  };
  const openFollow=async()=>{
    if(!await dom("return document.querySelector("+JSON.stringify(activity)+")?.parentElement?.open===true"))await css(activity);
    await until(()=>visible(toggle),"actual Follow latest switch");
  };
  const followState=v=>dom("return document.querySelector("+JSON.stringify(toggle)+")?.getAttribute('aria-checked')==="+JSON.stringify(String(v)));
  const [manual,a,b,c,d]=followFiles;
  // A disposable shell-observed probe establishes the real Activity strip.
  await batch(manual,"fixture-follow-probe");await exactSelect(manual);
  await openFollow();assert.equal(await followState(true),true);
  await css(row(manual));await css(filter);await oldFocus();
  await batch(a,"fixture-follow-first");await exactSelect(a);assert.equal(await focused(),true);await shot("first");
  await batch(b,"fixture-follow-second");await exactSelect(b);assert.equal(await focused(),true);await shot("second");
  guard();record("GE-WT-003","actual desktop shipped shell hook and external fixture process yield ordered real Git-confirmed Follow latest without stealing filter focus",{files:[a,b],actualExternalWriter:true,syntheticHookPayload:true,noProviderClaim:true});
  await openFollow();await css(toggle);await until(()=>followState(false),"actual Follow latest off");
  await css(row(a));await exactSelect(a);
  await batch(c,"fixture-follow-paused");await delay(3000);assert.equal(exactInventoryCurrent(await inventory(a),a),true);await shot("paused");
  await openFollow();await css(toggle);await until(()=>followState(true),"actual Follow latest resumed");
  await delay(3000);assert.equal(exactInventoryCurrent(await inventory(a),a),true);
  await css(filter);await oldFocus();await batch(d,"fixture-follow-new");await exactSelect(d);assert.equal(await focused(),true);await shot("resumed");
  guard();record("GE-WT-003","actual desktop Follow latest disabled retains manual selection and re-enable follows only new external Git-observed file",{paused:c,followed:d,noOldReplay:true,actualExternalWriter:true,noProviderClaim:true});
  // Only synthetic metadata from the fresh exact progress directory is kept.
  writeFileSync(path.join(out,"desktop-follow-observed.json"),JSON.stringify(readEvents(),null,2),{flag:"wx"});
}
