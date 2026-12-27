// Developer-only fixed Python reference transport. Not imported into the
// desktop UI/native runtime. No arbitrary command, interpreter, path or
// message input. OS isolation is mandatory; unsupported hosts fail closed.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { HarnessJsonlReader, refKey } from "../src/lib/extensions/agent-harness-contract.ts";
import { HarnessPreviewConnection } from "../src/lib/extensions/agent-harness-preview.ts";

const SOURCE_SHA256 = "5c994682bfe8168bd6260f0835f10440dcb34f509dd668159b362c7264ed9b5b";
const sourcePath = fileURLToPath(new URL("../src/lib/extensions/agent-harness-reference.py",import.meta.url));
const CAPABILITIES = ["startSession","subscribeEvents","editActivity","usage","sendMessage","cancelRun"];
const CWD = "/fixture";
const MAX_STDERR = 8192;
const MAX_STDOUT = 128*1024;
const WAIT_MS = 5000;
const LIFETIME_MS = 20000;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const namespace = kind => readlinkSync("/proc/self/ns/"+kind);

function assertSystemRuntime(file, directory=false) {
  const real=realpathSync(file);
  const stat=lstatSync(real);
  assert.ok(directory?stat.isDirectory():stat.isFile(),"fixed runtime object missing");
  assert.ok(stat.uid!==process.getuid() && !(stat.mode&0o022),"runtime cannot be writable/owned by caller");
  if(!directory)assert.ok(stat.mode&0o111,"runtime not executable");
  return real;
}
function sandboxPlan(sourceBytes) {
  assert.equal(process.platform,"linux","reference sandbox requires Linux");
  assert.equal(process.arch,"x64","reference sandbox requires Linux x64");
  assert.ok(typeof process.getuid==="function"&&process.getuid()>0,"reference must run as normal user");
  const unshare=assertSystemRuntime("/usr/bin/unshare");
  const bwrap=assertSystemRuntime("/usr/bin/bwrap");
  const python=assertSystemRuntime("/usr/bin/python3");
  assert.match(python,/^\/usr\/bin\/python3\.\d+$/);
  assert.equal(unshare,"/usr/bin/unshare");
  assert.equal(bwrap,"/usr/bin/bwrap");
  const stdlib=assertSystemRuntime(python.replace("/usr/bin/","/usr/lib/"),true);
  const libs=assertSystemRuntime("/lib/x86_64-linux-gnu",true);
  assert.equal(stdlib,python.replace("/usr/bin/","/usr/lib/"));
  assert.equal(libs,"/usr/lib/x86_64-linux-gnu");
  const loader=assertSystemRuntime("/lib64",true);
  assert.equal(loader,"/usr/lib64");
  assert.equal(hash(sourceBytes),SOURCE_SHA256,"unreviewed Python fixture bytes");
  // Pre-create a fresh network namespace with no configured interfaces; bwrap
  // cannot configure loopback in some restricted hosts. No network fallback.
  // Only fixed interpreter, stdlib, shared system libs and exact source bytes
  // are mounted. FD3 transports reviewed bytes into a read-only file.
  const args=["-Urn","--",bwrap,
    "--unshare-user","--unshare-pid","--unshare-ipc","--unshare-uts","--disable-userns",
    "--die-with-parent","--new-session","--cap-drop","ALL","--clearenv",
    "--setenv","HOME","/tmp","--setenv","LANG","C.UTF-8",
    "--ro-bind",python,python,"--ro-bind",stdlib,stdlib,
    "--ro-bind",libs,"/lib/x86_64-linux-gnu","--ro-bind",loader,"/lib64",
    "--proc","/proc","--dev","/dev","--tmpfs","/tmp",
    "--dir",CWD,"--ro-bind-data","3",CWD+"/reference.py","--chdir",CWD,
    python,"-I","-S",CWD+"/reference.py"];
  return {binary:unshare,args};
}
function proofShape(value,parent) {
  assert.ok(value&&typeof value==="object");
  assert.deepEqual(Object.keys(value).sort(),["kind","fixtureReadOnly","runtimeReadOnly","netns","pidns","mountns","userns","capabilities","noNewPrivileges","environmentKeys","rootEntries","cwd","interfaces","ipv4RouteCount","ipv6RouteInterfaces"].sort());
  assert.equal(value.kind,"fixed-fixture-sandbox-proof");
  for(const [field,kind] of [["netns","net"],["pidns","pid"],["mountns","mnt"],["userns","user"]]) {
    assert.match(value[field],new RegExp("^"+kind+":\\[\\d+\\]$"));
    assert.notEqual(value[field],parent[kind],field+" must be independent");
  }
  assert.deepEqual(value.capabilities,Object.fromEntries(["CapInh","CapPrm","CapEff","CapBnd","CapAmb"].map(k=>[k,"0000000000000000"])));
  assert.equal(value.noNewPrivileges,true);
  assert.equal(value.fixtureReadOnly,true);assert.equal(value.runtimeReadOnly,true);
  assert.deepEqual(value.environmentKeys,["HOME","LANG","PWD"]);
  assert.deepEqual(value.rootEntries,["dev","fixture","lib","lib64","proc","tmp","usr"]);
  assert.equal(value.cwd,CWD);
  assert.deepEqual(value.interfaces,["lo"]);
  assert.equal(value.ipv4RouteCount,0);
  assert.ok(Array.isArray(value.ipv6RouteInterfaces)&&value.ipv6RouteInterfaces.every(name=>name==="lo"));
  return value;
}
/** Launch exactly one approved synthetic reference. "profile" selects one of
 * two fixture contexts, never a user directory or actual provider account.
 * faultExitAfterStart is a fixed test-only fixture failure, not a command hook. */
export async function openReferenceAdapter(options) {
  assert.ok(options&&typeof options==="object");
  assert.ok(Object.keys(options).every(k=>["approved","profile","faultExitAfterStart"].includes(k)),"unknown reference option");
  assert.equal(options.approved,true,"explicit synthetic reference launch approval required");
  assert.ok(["A","B"].includes(options.profile),"only fixed fixture profiles");
  assert.ok(options.faultExitAfterStart===undefined||typeof options.faultExitAfterStart==="boolean");
  // Never follow an arbitrary fixture symlink or read an unbounded file.
  assert.equal(realpathSync(sourcePath),sourcePath,"redirected reference source");
  const sourceFd=openSync(sourcePath,constants.O_RDONLY|constants.O_NOFOLLOW);
  let bytes;
  try {
    const stat=fstatSync(sourceFd);
    assert.ok(stat.isFile()&&stat.size>0&&stat.size<=16384,"reference source shape");
    bytes=readFileSync(sourceFd);
  }finally{closeSync(sourceFd);}

  const {binary,args}=sandboxPlan(bytes);
  const parent=Object.fromEntries(["net","pid","mnt","user"].map(k=>[k,namespace(k)]));
  const nonce=randomBytes(16).toString("hex"),profile=options.profile;
  const scope=Object.freeze({adapterId:"fixture.python",connectionId:"connection-"+nonce,
    accountId:"fixture-account-"+profile,repoId:"fixture-repo-"+profile,worktreeId:"fixture-tree-"+profile,generation:"generation-"+nonce});
  const ref=Object.freeze({...scope,sessionId:"fixture-session-"+profile});
  const runId="fixture-run-"+nonce,transportId="transport-"+nonce;
  const ledger=new HarnessPreviewConnection({scope,transportId,capabilities:CAPABILITIES,consent:true,expiresAt:Date.now()+LIFETIME_MS});
  const reader=new HarnessJsonlReader();
  const child=spawn(binary,[...args,options.faultExitAfterStart?"--fixture-stdio-fault-exit":"--fixture-stdio"],
    {env:{},cwd:"/tmp",stdio:["pipe","pipe","pipe","pipe"],shell:false});
  let stderr=Buffer.alloc(0),proof=null,frames=[],outputBytes=0;
  let error=null,closed=false,expectedExit=false,exit=null,connected=false;
  const setFailure=(message)=>{
    if(!error)error=new Error(message);
    ledger.disconnect();
    if(!closed&&child.exitCode===null&&child.signalCode===null)child.kill("SIGKILL");
  };
  const lifetime=setTimeout(()=>setFailure("reference process deadline exceeded"),LIFETIME_MS);
  lifetime.unref();
  child.on("error",()=>setFailure("reference sandbox process unavailable"));
  child.stdin.on("error",()=>{if(!expectedExit)setFailure("reference stdin failed");});
  child.stdio[3].on("error",()=>setFailure("reviewed fixture FD failed"));
  child.stderr.on("data",chunk=>{
    try {
      if(proof)throw new Error("unexpected sandbox stderr");
      stderr=Buffer.concat([stderr,chunk]);
      assert.ok(stderr.length<=MAX_STDERR,"sandbox stderr limit");
      const nl=stderr.indexOf(10);
      if(nl<0)return;
      assert.equal(nl,stderr.length-1,"unexpected extra sandbox stderr");
      const value=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(stderr.subarray(0,nl)));
      proof=proofShape(value,parent);
      stderr=Buffer.alloc(0);
    }catch{setFailure("reference sandbox proof invalid or unavailable");}
  });
  child.stdout.on("data",chunk=>{
    try {
      outputBytes+=chunk.length;assert.ok(outputBytes<=MAX_STDOUT,"reference output budget");
      assert.ok(connected&&proof,"fixture output before verified sandbox/connect");
      for(const frame of reader.push(chunk)) {
        if(frame.type==="hello"){
          assert.equal(frames.length,0,"duplicate/out-of-order hello");
          const caps=ledger.handshake(frame,transportId);
          assert.deepEqual(caps,CAPABILITIES);
          ledger.registerVerifiedSession(ref,"host-launched","2026-01-01T00:00:00.000Z");
        }else{
          assert.ok(frames[0]?.type==="hello","missing handshake");
          assert.equal(refKey(frame),refKey(ref),"cross-session event");
          assert.equal(frame.runId,runId,"cross-run event");
          const result=frame.type==="event"?ledger.accept(frame,transportId):ledger.acceptReceipt(frame,transportId);
          assert.equal(result,"accepted","unexpected fixture frame disposition");
        }
        frames.push(frame);assert.ok(frames.length<=64,"reference frame count limit");
      }
    }catch{setFailure("reference protocol frame rejected");}
  });
  child.on("close",(code,signal)=>{
    closed=true;clearTimeout(lifetime);exit={code,signal};
    try{reader.finish();}catch{if(!error)error=new Error("reference stream ended with partial frame");}
    if(!expectedExit||code!==0||signal!==null||ledger.read(ref)?.session.state!=="cancelled"){
      ledger.disconnect();
      if(!error)error=new Error("reference process exited without exact terminal completion");
    }
  });
  // Exact verified content, never a path chosen by the program being launched.
  child.stdio[3].end(bytes);
  async function waitFor(test,label,allowFailure=false) {
    const deadline=Date.now()+WAIT_MS;
    while(Date.now()<deadline){
      if(error&&!allowFailure)throw error;
      const result=test();if(result)return result;
      await delay(10);
    }
    if(!allowFailure)setFailure(label+" timed out");
    throw new Error(label+" timed out");
  }
  function send(frame) {
    assert.ok(proof&&connected&&!closed&&!error,"reference transport unavailable");
    const line=JSON.stringify(frame)+"\n";
    assert.ok(Buffer.byteLength(line)<=8192,"reference input budget");
    child.stdin.write(line);
  }
  async function abort() {
    if(!closed){setFailure("reference connection aborted");await waitFor(()=>closed,"reference process cleanup",true);}
    return {exit,session:ledger.read(ref)?.session??null};
  }
  try {
    await waitFor(()=>proof,"verified isolated process");
    connected=true;
    send({type:"connect",protocolVersion:1,transportId,scope,profile,sessionId:ref.sessionId,runId});
    await waitFor(()=>frames.length===4,"exact synthetic startup");
    assert.deepEqual(frames.map(f=>f.type==="hello"?f.type:f.kind),["hello","run.started","edit.intent","usage.updated"]);
    assert.equal(ledger.read(ref)?.session.state,"working");
    assert.equal(ledger.read(ref)?.usage?.[0]?.input,12);
    assert.equal(ledger.read(ref)?.usage?.[0]?.output,null);
  }catch(e){await abort();throw e;}
  function receipt(requestId) {return ledger.receipt(ref,requestId);}
  const base={...ref,runId};
  let sent=false,cancelRequested=false,released=false;
  return Object.freeze({
    fixture:true,sourceSha256:SOURCE_SHA256,processPid:child.pid,
    scope,ref,runId,transportId,proof:structuredClone(proof),
    snapshot:()=>ledger.read(ref),
    async sendFixtureMessage(approved) {
      assert.equal(approved,true,"explicit approved fixture message required");
      assert.ok(!sent&&!cancelRequested,"duplicate or late fixture message");
      const requestId="send-"+nonce,draftSha256=hash("FIXTURE_MESSAGE_"+profile);
      ledger.authorizeIntent(ref,"sendMessage",runId,requestId,approved,draftSha256);
      sent=true;
      send({type:"request",...base,requestId,operation:"sendMessage",draftSha256});
      await waitFor(()=>receipt(requestId)?.state==="handled","exact message handled");
      const replies=frames.filter(f=>f.type==="event"&&f.kind==="message.delta");
      assert.equal(replies.length,1,"exact fixture reply count");
      assert.equal(replies[0].payload.text,"Synthetic fixture reply "+profile);
      return {receipt:receipt(requestId),draftSha256,responseSha256:hash(replies[0].payload.text)};
    },
    async requestCancellation(approved) {
      assert.equal(approved,true,"explicit reference cancellation approval required");
      assert.ok(!cancelRequested,"duplicate fixture cancel");
      const requestId="cancel-"+nonce;
      ledger.authorizeIntent(ref,"cancelRun",runId,requestId,approved,null);
      cancelRequested=true;
      send({type:"request",...base,requestId,operation:"cancelRun",draftSha256:null});
      await waitFor(()=>receipt(requestId)?.state==="received","exact cancel receipt");
      assert.equal(ledger.read(ref)?.session.state,"working","cancel acknowledgment is not terminal");
      return receipt(requestId);
    },
    async releaseFixtureCancellation() {
      assert.ok(cancelRequested&&!released,"fixture cancel not pending");
      released=true;
      const requestId="cancel-"+nonce;
      send({type:"fixture-release-cancel",...base,requestId});
      await waitFor(()=>receipt(requestId)?.state==="handled"&&ledger.read(ref)?.session.state==="cancelled","actual fixture terminal");
      return {receipt:receipt(requestId),session:ledger.read(ref)?.session};
    },
    async close() {
      assert.ok(released&&ledger.read(ref)?.session.state==="cancelled","normal close requires actual fixture terminal");
      expectedExit=true;
      send({type:"fixture-exit",...base});child.stdin.end();
      await waitFor(()=>closed,"exact fixture process exit");
      if(error)throw error;
      assert.deepEqual(exit,{code:0,signal:null});
      return {exit,finalState:ledger.read(ref)?.session.state,frameCount:frames.length,outputBytes};
    },
    abort,
  });
}

async function main(){
  // A human must explicitly select the fixed profile and authorize this
  // developer fixture. There is no default invocation from the desktop app.
  const [flag,profile,...rest]=process.argv.slice(2);
  assert.ok(flag==="--approve-fixed-fixture"&&["A","B"].includes(profile)&&rest.length===0,
    "usage: node scripts/agent-harness-stdio-reference.mjs --approve-fixed-fixture A|B");
  const adapter=await openReferenceAdapter({approved:true,profile});
  try {
    const send=await adapter.sendFixtureMessage(true);
    const cancellation=await adapter.requestCancellation(true);
    const beforeRelease=adapter.snapshot()?.session.state;
    const terminal=await adapter.releaseFixtureCancellation();
    const closed=await adapter.close();
    process.stdout.write(JSON.stringify({scope:"synthetic isolated developer reference only",fixture:true,
      sourceSha256:adapter.sourceSha256,identity:adapter.ref,runId:adapter.runId,proof:adapter.proof,
      messageDisposition:send.receipt.state,cancelReceipt:cancellation.state,beforeRelease,terminalState:terminal.session.state,closed},null,2)+"\n");
  }finally{await adapter.abort();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)await main();
