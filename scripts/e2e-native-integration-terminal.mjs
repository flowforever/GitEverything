// Missing GE-INT-003 Linux subcheck only: actual Settings + exact repository
// menu + private synthetic Terminal child. No real shell/IDE/provider or Case
// admission. Existing actual Tools PTY confirmation is not repeated.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";
import { exactPath, fixtureSnapshot } from "./e2e-native-git-gap-fixtures.mjs";
import { fixtureProcesses, safeProfile } from "./e2e-native-profile-restart.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";

const hash = b => createHash("sha256").update(b).digest("hex");
export const literalArgs=repo=>["--fixture-target",repo,"hello world","|","$FIXTURE"];
export function createTerminalFixture(root,repo){
  exactPath(root);exactPath(repo);
  assert.equal(repo,path.join(root,"home","FixtureCheckout"));
  assert.equal(process.env.GIT_ALLOW_PROTOCOL,"file");
  const dir=path.join(root,"native-int003-terminal");
  mkdirSync(dir,{mode:0o700});
  const program=path.join(dir,"Fixture Terminal"),receipt=path.join(dir,"receipt.json");
  const body=[
    "#!/usr/bin/python3 -I",
    "import json, os, sys",
    "pid=os.getppid()",
    "raw=open('/proc/%d/stat'%pid).read()",
    "start=raw.rsplit(')',1)[1].strip().split()[19]",
    "with open("+JSON.stringify(receipt)+",'x') as f:",
    "    json.dump({'argv':sys.argv[1:],'cwd':os.getcwd(),'parentPid':pid,'parentStart':start,'parentExe':os.readlink('/proc/%d/exe'%pid)},f)",
    "",
  ].join("\n");
  writeFileSync(program,body,{flag:"wx",mode:0o700});
  exactPath(program,false);
  assert.equal(program.includes('"'),false);
  return {program,receipt,body,command:'"'+program+'" --fixture-target "{path}" "hello world" | $FIXTURE'};
}
export function canonicalNativePid(pid){
  assert.equal(typeof pid,"string","Owned /proc PID must be canonical decimal text");
  assert.match(pid,/^[1-9][0-9]{0,9}$/);
  const n=Number(pid);
  assert.ok(Number.isSafeInteger(n)&&n>0&&n<=0x7fffffff&&String(n)===pid,"Owned PID is out of native integer range");
  return n;
}
export function exactReceipt(value, repo, parent, exe){
  const expected={argv:literalArgs(repo),cwd:repo,parentPid:canonicalNativePid(parent.pid),parentStart:parent.start,parentExe:exe};
  assert.deepEqual(value,expected);
  return true;
}
function readReceipt(f){
  exactPath(f.receipt,false);
  const stat=lstatSync(f.receipt);
  assert.ok(stat.size>0&&stat.size<8192&&stat.uid===process.getuid()&&stat.nlink===1);
  return JSON.parse(readFileSync(f.receipt,"utf8"));
}
export async function testNativeInt003Terminal({api,dom,until,repo,out,record}){
  assert.equal(process.env.GE_NATIVE_SCENARIO,"int003-terminal");
  const isolation=assertSupplementalIsolation();
  const root=realpathSync(process.env.GE_NATIVE_DIR),bin=realpathSync(process.env.GE_NATIVE_BIN);
  assert.equal(bin,path.join(root,"gitdesktop"));assert.equal(isolation.fixtureRoot,root);
  const f=createTerminalFixture(root,repo),before=fixtureSnapshot(repo,"e2e-file.txt");
  const exeSha=hash(readFileSync(bin)),programSha=hash(readFileSync(f.program));
  const owners=fixtureProcesses({root,bin});assert.equal(owners.length,1);
  const owner={pid:owners[0].pid,start:owners[0].start};
  const xd=(...args)=>{
    const r=spawnSync("/usr/bin/xdotool",args,{encoding:"utf8",timeout:10000});
    assert.equal(r.status,0,"native input ownership query failed");return r.stdout.trim();
  };
  const initialXid=xd("getactivewindow");
  assert.equal(xd("getwindowpid",initialXid),String(owner.pid));
  const guard=()=>{
    const now=fixtureProcesses({root,bin});assert.equal(now.length,1);
    assert.deepEqual({pid:now[0].pid,start:now[0].start},owner);
    assert.equal(xd("getactivewindow"),initialXid);
    assert.equal(xd("getwindowpid",initialXid),String(owner.pid));
    exactPath(f.program,false);assert.equal(hash(readFileSync(f.program)),programSha);
    assert.deepEqual(fixtureSnapshot(repo,"e2e-file.txt"),before);
  };
  const click=createNativeClick({api,dom,until,guard,label:"INT003 exact Terminal"});
  const css=(s)=>click("css selector",s);
  const xp=(s)=>click("xpath",s);
  const profile=safeProfile(root,await api("POST","/execute/async",{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]}));
  const settingsPath=path.join(profile,"settings.json");
  const settings=()=>{exactPath(settingsPath,false);return JSON.parse(readFileSync(settingsPath,"utf8")).settings;};
  const noRun=()=>{guard();assert.equal(existsSync(f.receipt),false,"Terminal launched before exact explicit action");};
  const key=async (chord)=>{
    guard();assert.equal(await dom("return document.hasFocus()"),true);
    xd("key","--clearmodifiers",chord);
  };
  const ready=(s)=>dom("return [...document.querySelectorAll("+JSON.stringify(s)+")].filter(e=>e.getClientRects().length>0&&getComputedStyle(e).visibility==='visible').length===1");
  noRun();
  await key("ctrl+comma");
  await until(()=>dom("return document.querySelector('[data-work-tab=settings]')?.getAttribute('aria-selected')==='true'"),"actual Settings");
  await css('nav[aria-label="Settings sections"] button[data-rail-item="terminal"]');
  await css("#terminal-select");
  await xp("//*[@data-slot='select-item' and normalize-space(.)='Custom command…']");
  const input="#custom-terminal-command";
  await until(()=>ready(input),"exact actual command field");
  const id=await css(input);
  guard();assert.equal(await dom("return document.hasFocus()&&document.activeElement===document.querySelector('#custom-terminal-command')"),true);
  await api("POST","/element/"+id+"/value",{text:f.command,value:[...f.command]});
  await until(()=>dom("return document.querySelector('#custom-terminal-command')?.value==="+JSON.stringify(f.command)),"exact configured literal command");
  noRun();
  await xp("//button[normalize-space(.)='Save changes']");
  await until(()=>{try{return settings().terminal==="custom-command"&&settings().terminalCommand===f.command;}catch(e){if(e.code==="ENOENT"||e instanceof SyntaxError)return false;throw e;}},"explicit persisted Terminal config");
  noRun();
  await key("ctrl+t");
  await until(()=>dom("return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'"),"actual Repositories");
  const action="[data-repo-path="+JSON.stringify(repo)+"] button[aria-label=\"Actions for FixtureCheckout\"]";
  await until(()=>ready(action),"unique exact native repo action");
  await css(action);
  const menu="//*[@data-slot='dropdown-menu-item' and translate(normalize-space(.),' ','')='Openinterminal']";
  await until(()=>dom("return document.evaluate("+JSON.stringify(menu)+",document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null).snapshotLength===1"),"one exact Terminal action");
  noRun();
  await xp(menu);
  await until(()=>{
    if(!existsSync(f.receipt))return false;
    try{return readReceipt(f);}catch(e){if(e instanceof SyntaxError)return false;throw e;}
  },"actual private Terminal process receipt");
  const observed=readReceipt(f);exactReceipt(observed,repo,owner,bin);
  guard();assert.equal(hash(readFileSync(bin)),exeSha);
  const result={scope:"historical-frozen-terminal-subcheck-only",actualRepositoryMenu:true,explicitSaveThenLaunch:true,noLaunchBeforeAction:true,exactChildArgvCwd:true,exactParentPidStartExe:true,gitUnchanged:true,caseAdmitted:false,syntheticTerminalNotRealTerminal:true};
  writeFileSync(path.join(out,"native-int003-terminal-child.json"),JSON.stringify(observed,null,2)+"\n",{flag:"wx",mode:0o600});
  writeFileSync(path.join(out,"native-int003-terminal-receipt.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx",mode:0o600});
  record("GE-INT-003","actual native Settings and exact repository Terminal action launch only fixed synthetic child with literal argv/cwd and unchanged Git",result);
}
