// Exact system JXA input adapter for frozen Mac global Worktrees only.
// No compiler, no global input, no access request, no fallback. Host preflight
// is separately run before artifact acquisition. Actual owner preflight is
// repeated with the exact fixture process before any fixed keyboard input.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const SCRIPT_SHA="d6498da10576823bd12d3691e4086f75d57558d3183a7db316cb98a0b37c6941";
const BINARY_SHA="363ac82c61cd18391d78126a4ca773cfb1eea8ed397bb25a391906a9a0770497";
const SCRIPT=fileURLToPath(new URL("../test/e2e/native/macos-jxa-sort.js",import.meta.url));
const SCOPE=Object.freeze({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",RUNNER_OS:"macOS",
  GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REF:"refs/heads/test/e2e-native-functional-frozen",
  GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ATTEMPT:"1",
  GE_NATIVE_DESKTOP_GIT_SCENARIO:"desktop-global-worktrees",
  GE_NATIVE_MAC_SORT_JXA:"1",GE_NATIVE_MAC_SORT_KEYBOARD_ONLY:"1"});
const hex=bytes=>createHash("sha256").update(bytes).digest("hex");
const sha=file=>hex(readFileSync(file));
const pos=x=>Number.isSafeInteger(x)&&x>0&&x<=2147483647;
export function exactJxaScope(env) {
  return Object.entries(SCOPE).every(([k,v])=>env[k]===v)&&env.GE_NATIVE_MAC_SORT_PASSIVE_ONLY!=="1";
}
export function exactJxaProof(proof,mode,pid,windowID) {
  if(!proof||proof.existingGrant!==true||proof.globalInputPosted!==false||proof.permissionsChanged!==false)return false;
  if(mode==="host-preflight")return proof.operation==="read-only JXA CoreGraphics preflight"&&proof.keyPosted===false&&proof.eventObjectsQualified===true&&proof.windowListDecodable===true&&Object.keys(proof).length===7;
  if(!pos(pid)||proof.pid!==pid||!pos(proof.windowID)||(windowID!==0&&proof.windowID!==windowID))return false;
  if(mode==="owner-preflight")return windowID===0&&proof.operation==="read-only exact owner preflight"&&proof.keyPosted===false&&Object.keys(proof).length===7;
  if(!["global-tab","global-down"].includes(mode)||!pos(windowID)||proof.keyPosted!==true||Object.keys(proof).length!==8)return false;
  const tab=mode==="global-tab";
  return proof.operation===(tab?"fixed native worktree Tab":"fixed native worktree ArrowDown")&&
    JSON.stringify(proof.keys)===JSON.stringify(tab?["Tab"]:["Down"]);
}
export function nextJxaMode(count,mode) {
  return Number.isInteger(count)&&count>=0&&count<4&&mode===(count<3?"global-tab":"global-down");
}
function plain(file,owner) {
  const s=lstatSync(file);assert.ok(!s.isSymbolicLink()&&realpathSync(file)===file&&s.uid===owner&&(s.mode&0o022)===0,"untrusted exact path");
  return s;
}
function run(command,args,env) {
  const r=spawnSync(command,args,{env,encoding:"utf8",timeout:15000,maxBuffer:64*1024,windowsHide:true});
  if(r.status!==0){
    const known=String(r.stderr||"").match(/Blocked JXA sort: (missing fixed CoreGraphics function: CG(?:PreflightPostEventAccess|WindowListCopyWindowInfo|EventCreateKeyboardEvent|EventSetFlags|EventPostToPid)|no existing post-event grant|wrong exact hosted scope|exact app not running|exact app not foreground|exact executable URL mismatch|no on-screen window list|invalid bounded window list|no unique owning normal window|owning window changed|invalid held app identity|invalid held window identity|unapproved operation|cannot create fixed key pair|owner changed before key|owner changed after key)/);
    throw new Error("exact hosted command failed: "+path.basename(command)+(known?": "+known[1]:""));
  }
  return (r.stdout||"").trim();
}
function cleanEnv(base,extra={}) {
  const env={...SCOPE,HOME:base,TMPDIR:base,PATH:"/usr/bin:/bin",LANG:"C",LC_ALL:"C",...extra};
  assert.ok(!Object.keys(env).some(k=>/TOKEN|SECRET|DYLD|LD_PRELOAD/.test(k)));
  return env;
}
function systemAndScript(env) {
  assert.equal(process.platform,"darwin");assert.ok(exactJxaScope(process.env));
  for(const f of ["/usr/bin/osascript","/usr/bin/codesign","/bin/ps"])assert.ok(plain(f,0).isFile());
  const tool="/usr/bin/osascript";
  // Verify Apple's exact system executable. Do not permit any alternate
  // signer, interpreter path, extension, or package.
  run("/usr/bin/codesign",["--verify","--strict","-R=anchor apple and identifier \"com.apple.osascript\"",tool],env);
  const p=plain(SCRIPT,process.getuid());assert.ok(p.isFile());
  assert.equal(sha(SCRIPT),SCRIPT_SHA);
  return {tool,toolSha256:sha(tool),scriptSha256:SCRIPT_SHA};
}
function invoke(identity,env,mode,pid=0,bin="",windowID=0) {
  assert.equal(sha(identity.tool),identity.toolSha256);assert.equal(sha(SCRIPT),SCRIPT_SHA);
  const args=["-l","JavaScript",SCRIPT,mode];
  if(mode!=="host-preflight")args.push(String(pid),bin,String(windowID));
  const proof=JSON.parse(run(identity.tool,args,env));
  assert.equal(sha(identity.tool),identity.toolSha256);assert.equal(sha(SCRIPT),SCRIPT_SHA);
  assert.ok(exactJxaProof(proof,mode,pid,windowID),"invalid exact JXA observation");
  return proof;
}
function observeProcess(pid,bin,uid,env) {
  const rows=run("/bin/ps",["-p",String(pid),"-o","uid=","-o","lstart=","-o","comm="],env).split("\n");
  assert.equal(rows.length,1);
  const m=rows[0].match(/^(\d+)\s+([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d\d:\d\d:\d\d\s+\d{4})\s+(.+)$/);
  assert.ok(m);assert.equal(Number(m[1]),uid);assert.equal(m[3],bin);
  assert.ok(plain(bin,uid).isFile());assert.equal(sha(bin),BINARY_SHA);
  return {pid,uid,start:m[2],bin,binarySha256:BINARY_SHA};
}
export function preflightJxaHost(privateRoot,out) {
  assert.equal(process.platform,"darwin");assert.ok(exactJxaScope(process.env));
  assert.equal(realpathSync(privateRoot),privateRoot);
  assert.equal(path.dirname(privateRoot),realpathSync(process.env.RUNNER_TEMP));
  assert.ok(plain(privateRoot,process.getuid()).isDirectory());
  assert.equal(plain(privateRoot,process.getuid()).mode&0o077,0);
  assert.equal(realpathSync(out),out);assert.equal(path.dirname(out),realpathSync(process.env.RUNNER_TEMP));
  assert.ok(plain(out,process.getuid()).isDirectory());
  const dest=path.join(out,"mac-jxa-host-preflight.json");
  let identity;
  try {
    const env=cleanEnv(privateRoot);identity=systemAndScript(env);
    const proof=invoke(identity,env,"host-preflight");
    writeFileSync(dest,JSON.stringify({outcome:"qualified",identity,proof},null,2)+"\n",{flag:"wx"});
  } catch(error) {
    const message=String(error?.message||"");
    const exact=message.match(/^exact hosted command failed: (?:osascript|codesign)(?:: (?:missing fixed CoreGraphics function: CG[A-Za-z]+|no existing post-event grant|wrong exact hosted scope))?$/);
    writeFileSync(dest,JSON.stringify({outcome:"blocked",identity:identity??null,reason:exact?message:"system interpreter or exact source qualification failed",noInput:true},null,2)+"\n",{flag:"wx"});
    throw error;
  }
}
export function prepareMacJxaSort(root) {
  assert.equal(process.platform,"darwin");assert.ok(exactJxaScope(process.env));
  assert.equal(process.env.GE_FROZEN_DESKTOP_RUNTIME,"1");
  const uid=process.getuid(),pid=Number(process.env.GE_NATIVE_PID);
  assert.ok(pos(pid));assert.equal(String(pid),process.env.GE_NATIVE_PID);
  assert.equal(root,realpathSync(root));assert.equal(root,process.env.GE_NATIVE_DIR);
  assert.equal(path.dirname(root),realpathSync(process.env.RUNNER_TEMP));
  assert.match(path.basename(root),/^ge-native-mac\.[A-Za-z0-9]+$/);
  assert.ok(plain(root,uid).isDirectory());assert.equal(plain(root,uid).mode&0o077,0);
  const repo=path.join(root,"home","FixtureCheckout"),bin=path.join(root,"gitdesktop");
  assert.equal(process.env.GE_NATIVE_REPO,repo);assert.equal(process.env.GE_NATIVE_BIN,bin);
  for(const dir of [path.join(root,"home"),repo,path.join(repo,".git")])assert.ok(plain(dir,uid).isDirectory());
  const env=cleanEnv(path.join(root,"home"),{GE_NATIVE_PID:String(pid),GE_NATIVE_BIN:bin,GE_NATIVE_DIR:root,GE_FROZEN_DESKTOP_RUNTIME:"1"});
  const identity=systemAndScript(env),first=observeProcess(pid,bin,uid,env);
  const owned=invoke(identity,env,"owner-preflight",pid,bin);
  assert.deepEqual(observeProcess(pid,bin,uid,env),first);
  const held=owned.windowID;
  const out=process.env.GE_E2E_OUTPUT_DIR;
  assert.equal(realpathSync(out),out);assert.equal(path.dirname(out),realpathSync(process.env.RUNNER_TEMP));
  assert.ok(plain(out,uid).isDirectory());
  writeFileSync(path.join(out,"mac-jxa-owner-preflight.json"),JSON.stringify({identity,process:first,proof:owned},null,2)+"\n",{flag:"wx"});
  let count=0;
  return mode=>{
    assert.ok(nextJxaMode(count,mode),"only exact three Tabs and one ArrowDown");
    assert.deepEqual(observeProcess(pid,bin,uid,env),first);
    const proof=invoke(identity,env,mode,pid,bin,held);
    assert.deepEqual(observeProcess(pid,bin,uid,env),first);
    count++;
    return proof;
  };
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  assert.equal(process.argv.length,4);assert.equal(process.env.GE_E2E_OUTPUT_DIR,process.argv[3]);
  preflightJxaHost(process.argv[2],process.argv[3]);
}
