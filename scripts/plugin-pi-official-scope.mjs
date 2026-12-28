// Exact Pi-only experimental source scope and independent raw wire oracle.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync,readlinkSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
import {SDK_ROSTER,COMPONENT_ROSTER} from "./plugin-dynamic-worktree-adapters-scope.mjs";
export const PARENT="29cfbae2cc1cd849982b77cb43d1751961f48827";
export const TREE="d8a197116267146abb8d58564c60d03276e66d0f";
export const DIRECT_PARENT="ef86d36e8f034c3b22c8312914b7d13ea9fff435";
export const DIRECT_TREE="797e0015dd81a659fbe7f5c669b13877c931aece";
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob 001eeed0a2a813ecf8f490d98e7eba3c2d46cbe3\t.github/workflows/e2e-regression.yml",
  "packages/plugin-sdk/pi-official-fixture/README.md": "100644 blob 24dd92209535dbe5f305a5f16d30f53bd86867f0\tpackages/plugin-sdk/pi-official-fixture/README.md",
  "packages/plugin-sdk/pi-official-fixture/core-replay.mjs": "100644 blob 78f2e7c532017e468836a82cf0f72cc37db76433\tpackages/plugin-sdk/pi-official-fixture/core-replay.mjs",
  "packages/plugin-sdk/pi-official-fixture/loopback-up.c": "100644 blob d8642d70b2458b3482cb3735afe3c86c48893284\tpackages/plugin-sdk/pi-official-fixture/loopback-up.c",
  "packages/plugin-sdk/pi-official-fixture/ns-run.sh": "100644 blob cfb2115eafb40628fc584a93e3ef8579828903ea\tpackages/plugin-sdk/pi-official-fixture/ns-run.sh",
  "packages/plugin-sdk/pi-official-fixture/package-lock.json": "100644 blob c0f40b64cf8d39a7873ea881016f2a20c1a99e65\tpackages/plugin-sdk/pi-official-fixture/package-lock.json",
  "packages/plugin-sdk/pi-official-fixture/package.json": "100644 blob 88d499a5ba27af089521871e103eef4f0f9c3e69\tpackages/plugin-sdk/pi-official-fixture/package.json",
  "packages/plugin-sdk/pi-official-fixture/probe.mjs": "100644 blob 1fcf01f08c45ed117a27697fe93d1569f498fb4a\tpackages/plugin-sdk/pi-official-fixture/probe.mjs",
  "packages/plugin-sdk/pi-official-fixture/run.sh": "100644 blob c04c300554755e84c01ff7583e77a2a103746a09\tpackages/plugin-sdk/pi-official-fixture/run.sh",
  "packages/plugin-sdk/pi-official-fixture/stream-probe.mjs": "100644 blob 7c2a09510185909a7ab83194ed7bcc43904a65d0\tpackages/plugin-sdk/pi-official-fixture/stream-probe.mjs",
  "packages/plugin-sdk/pi-rpc-reference.d.mts": "100644 blob c93d9397ac97ba2930b60bc29aafef2ef7431a3d\tpackages/plugin-sdk/pi-rpc-reference.d.mts",
  "packages/plugin-sdk/pi-rpc-reference.mjs": "100644 blob 42dd7d2a95b9f5e2754723fb5eb0bb20e3ef6184\tpackages/plugin-sdk/pi-rpc-reference.mjs",
  "packages/plugin-sdk/pi-rpc-reference.test.mjs": "100644 blob 3d4db38a346c6821a4a98c9bb821d1093c6257b6\tpackages/plugin-sdk/pi-rpc-reference.test.mjs"
});
export const UNCHANGED=Object.freeze({
  "src": "75b32e669c2ef3e744f3bc968d6bdc34704b19ff",
  "src-tauri": "8f79b15ac5ff3ef4a326a7b758384380c507759e",
  "plugin-host": "f1b69e83ed1da227c454949a9fc50719ce27d38e",
  "packages/plugin-api": "f0d26e050339f34ea342911cd4dbb61c1023fc49",
  "packages/plugin-cli": "97ea1e57612370e2530984ad8fea95306f6f719c",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "scripts/plugin-dynamic-worktree-adapters-scope.mjs": "97bf90111728fafe72164a3f4a5caa0cfaf9265d",
  "scripts/plugin-worktree-consumer-pins.json": "6c2728156cb0a44adcd94a65f06060d88d8a75b5",
  "scripts/plugin-worktree-reference-consumer.py": "4eb85bc5523b0c23fb50caa6a0d036405defc71a",
  "examples/plugins/rust-worktree-status-reference": "649666312349c111fefeff405ac578b4e5e2fb8c"
});
const GUARDS=["scripts/plugin-pi-official-scope.mjs","scripts/plugin-pi-official-scope.test.mjs"];
const keys=Object.keys(PINS).concat(GUARDS).sort();
const sorted=a=>[...a].sort();
const need=(x,label)=>{if(!x)throw Error("pi-official-scope:"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sha=v=>createHash("sha256").update(v).digest("hex");
const digest=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
export const TEST_NAMES=[...SDK_ROSTER,"actual Pi idle empty queue_update shape is benign but does not grant, start or settle a run","pinned real Pi system prelude and array text reconcile privately, reject foreign user or changed prelude"];
export const FILES=["agent-harness-adapter-conformance.test.ts","agent-harness-native-route.test.ts","agent-harness-preview.test.ts"];
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"sha");
  eq(o.head,e.GITHUB_SHA,"head");eq(o.parent,DIRECT_PARENT,"direct parent");eq(o.directTree,DIRECT_TREE,"direct parent tree");eq(o.parentTree,TREE,"baseline parent tree");eq(o.dirty,"","tracked clean");eq(sorted(o.paths),keys,"paths");
  for(const [p,pin] of Object.entries(PINS))eq(o.entries[p],pin,p);
  for(const [p,pin] of Object.entries(UNCHANGED))eq(o.unchanged[p],pin,p);
  for(const p of GUARDS)need(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,"guard mode");
  return {scope:"pi-official-local-conformance",sourceSha:o.head,sourceTree:o.tree,parentSha:DIRECT_PARENT,parentTree:DIRECT_TREE,baselineParentSha:PARENT,baselineParentTree:TREE,linuxOnly:true,hostedRunner:"ubuntu-22.04",officialPiVersion:"1.12.0",nodeVersion:"24.24.0",expectedSdkCliTests:68,expectedCoreTests:31,expectedFreshPiCases:4,previousWorktreeProducerConsumerEvidenceHistorical:true,expectedAppBuilds:0,expectedCargoBuilds:0,fixedTestCHelperOnly:true,providerExecution:false,productionAuthority:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  g("diff","--check",PARENT,"HEAD");
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),directTree:g("rev-parse",DIRECT_PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries(keys.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
// Linux can expose /proc/net/route as zero bytes in a fresh netns before
// loopback is up, or as a single standard header. Neither represents a route.
export function validateNamespace(parent,child){
  for(const k of ["net","mnt","pid"]){
    const pattern=new RegExp("^"+k+":\\[[0-9]+\\]$");
    need(pattern.test(parent[k])&&pattern.test(child[k])&&parent[k]!==child[k],"distinct "+k+" namespace");
  }
  need(typeof child.dev==="string"&&child.dev.length<=4096&&child.dev.endsWith("\n"),"net dev read");
  const lines=child.dev.slice(0,-1).split("\n");
  eq(lines.length,3,"exact loopback interface roster");
  need(/^Inter-\|/.test(lines[0])&&/^ face\s+\|/.test(lines[1])&&/^\s*lo:(?:\s+[0-9]+){16}\s*$/.test(lines[2]),"exact loopback");
  need(typeof child.route==="string"&&child.route.length<=4096,"route read");
  if(child.route!==""){
    need(child.route.endsWith("\n")&&child.route.split("\n").length===2,"no route rows");
    eq(child.route.trim().split(/\s+/),["Iface","Destination","Gateway","Flags","RefCnt","Use","Metric","Mask","MTU","Window","IRTT"],"exact no-route header");
  }
  return {routeRepresentation:child.route===""?"empty":"header-only",interfaces:["lo"],distinctNetMountPid:true};
}
export function preflightNamespace(){
  const parent=Object.fromEntries(["net","mnt","pid"].map(k=>[k,readlinkSync("/proc/self/ns/"+k)]));
  // Only first-party diagnostics. No Pi install or privilege/permission change.
  const script='import {execFileSync} from "node:child_process"; import {readlinkSync,readFileSync} from "node:fs"; execFileSync("/usr/bin/mount",["--make-rprivate","/"]); const ids=Object.fromEntries(["net","mnt","pid"].map(k=>[k,readlinkSync("/proc/self/ns/"+k)])); console.log(JSON.stringify({...ids,dev:readFileSync("/proc/net/dev","utf8"),route:readFileSync("/proc/net/route","utf8")}));';
  console.log(JSON.stringify({parent},null,2));
  const raw=execFileSync("/usr/bin/unshare",["-Urnmpf","--kill-child",process.execPath,"--input-type=module","-e",script],{encoding:"utf8",timeout:10000,maxBuffer:16384,env:{PATH:"/usr/bin:/bin"}});
  const child=JSON.parse(raw);console.log(JSON.stringify({child},null,2));
  console.log(JSON.stringify(validateNamespace(parent,child),null,2));
  console.log("Exact Linux namespace capability: PASS");
}
export function validateTests(sdk,component){
  const rows=sdk.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>l.startsWith("✔ ")).map(l=>l.replace(/^✔ /,"").replace(/ \([0-9.]+ms\)$/,""))),sorted(TEST_NAMES),"sdk exact titles");
  for(const x of ["ℹ tests 68","ℹ pass 68","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"])eq(rows.filter(l=>l===x).length,1,x);
  for(const [k,v] of Object.entries({success:true,numTotalTests:31,numPassedTests:31,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(component[k],v,k);
  eq(component.testResults.length,3,"suites");
  const seen=[];
  for(const f of component.testResults){const n=f.name.replaceAll("\\","/").split("/").pop();seen.push(n);need(FILES.includes(n),"foreign suite");eq(f.status,"passed","suite");need(f.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),"assertions");eq(sorted(f.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[n]),"exact Core titles");}
  eq(sorted(seen),sorted(FILES),"Core suite roster");
  return {sdkCliTests:68,coreTests:31,coreSuites:3};
}
export function wire(c){
  need(typeof c.rawStdoutBase64==="string"&&c.rawStdoutBase64.length<=1500000&&digest(c.rawStdoutSha256),"wire shape");
  const b=Buffer.from(c.rawStdoutBase64,"base64");eq(b.toString("base64"),c.rawStdoutBase64,"wire canonical base64");eq(sha(b),c.rawStdoutSha256,"wire digest");
  const t=new TextDecoder("utf-8",{fatal:true}).decode(b);need(t.endsWith("\n"),"wire EOF");
  return t.slice(0,-1).split("\n").map(line=>JSON.parse(line));
}
const LOCK="ecdd9650ce2537e3fb54e2b1f0896e303468bc38210c32707e8c5079a7f9ca56";
const IDLE_FILE="edc0e1676f0472a971362452c7c5852209dd41f2631cf212404e23f15ac37bd3";
const STREAM_FILE="f62fb464f817617a965613bff1782ee6b4baedf47595e135ff01634b1e03b214";
const idleState=(s,id,count)=>need(s.sessionId===id&&/^[0-9a-f-]{36}$/.test(id)&&s.isStreaming===false&&s.isCompacting===false&&s.pendingMessageCount===0&&s.messageCount===count&&!Object.hasOwn(s,"sessionFile"),"session idle exact");
export function validateRaw(proof,replay){
  eq(proof.scope,"official-pi-isolated-local-fixture","proof scope");eq(proof.externalInference,false,"no external inference");eq(proof.productionAuthority,false,"no authority");
  eq(proof.cases.map(c=>c.scenario??"idle"),["complete","cancel","denied","idle"],"case roster");
  const result=[];
  for(const c of proof.cases){
    const scenario=c.scenario??"idle",idle=scenario==="idle",cancel=scenario==="cancel",denied=scenario==="denied",rows=wire(c);
    for(const flag of ["syntheticGitUnchanged","sessionFilesAbsent","deniedFileAbsent"])eq(c[flag],true,flag);
    eq(c.packageLockSha256,LOCK,"exact package lock");eq(c.syntheticFileSha256,idle?IDLE_FILE:STREAM_FILE,"fixture bytes");
    eq(c.syntheticGitHead,idle?"09833bdc26b3a34c2492d0f1f69521069d5ef443":"a303ff47139f622cfb5dd6a525ce6e8f5499f779","fixture commit");
    const first=rows[0],last=rows.at(-1),id=first.data.sessionId;
    idleState(first.data,id,0);idleState(last.data,id,idle?0:5);
    if(idle){
      eq(c.version,"1.12.0","official version");eq(c.nodeVersion,"v24.24.0","node");
      eq(c.packageManifestSha256,"a6fd11b09c565d411230d339989661b3e7a86c9bd7f1cdf1399ebff3d1c4325d","package manifest");eq(c.cliSha256,"e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774","exact official cli");eq(c.cliRuntimeSha256,"3fafe65462d5ebe0e96e98c77a313f26fa93933874b49bb7c7e1ed66349872bc","exact runtime");
      eq(rows.map(r=>r.type),["response","queue_update","response","response","response"],"idle wire");
      const responses=rows.filter(r=>r.type==="response");eq(responses,c.protocolTranscript,"idle decoded");eq(responses.map(r=>r.command),["get_state","clear_queue","abort","get_state"],"idle commands");eq(responses.map(r=>r.id),[1,2,3,4].map(i=>"pi-real-"+i),"idle correlation");need(responses.every(r=>r.success===true),"idle replies");
      eq(rows[1],{type:"queue_update",steering:[],followUp:[]},"only empty idle queue");eq(c.unsolicited,[{beforeCommand:"clear_queue",record:rows[1]}],"idle unsolicited");eq(responses[1].data,{steering:[],followUp:[]},"idle clear");
      eq(first.data.model.provider,"unknown","idle no model");eq(last.data.model.baseUrl,"","no endpoint");eq(c.childExit,0,"idle exit");eq(c.realProviderRun,false,"idle no provider");eq(c.terminalEvent,false,"idle no terminal");
      const stderr=Buffer.from(c.rawStderrBase64,"base64");eq(stderr.toString("base64"),c.rawStderrBase64,"idle stderr encoding");eq(stderr.length,c.stderrBytes,"idle stderr length");need(stderr.length<=65536,"idle stderr bound");
      result.push({scenario,rawSha256:c.rawStdoutSha256,wireRecords:rows.length,terminal:false});continue;
    }
    eq(rows,c.records,"stream captured rows");eq(c.code,0,"exit");eq(c.signal,null,"signal");eq(c.failCause,null,"failure");eq(c.serverError,null,"server error");eq(c.ended,true,"EOF");eq(c.state,"final","final state");eq(c.adapterState,cancel?"cancelled":"completed","outcome");eq(c.cancelIssued,cancel,"cancel sent");eq(c.activeClosed,cancel,"cancel remote close before cleanup");need(c.splitWrites>=2,"real unicode fragmentation");eq(c.stderr,"","stream stderr");
    need(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/v1$/.test(first.data.model.baseUrl)&&first.data.model.baseUrl===last.data.model.baseUrl,"fixed loopback model endpoint");eq(first.data.model.provider,"local-fixture","local provider");eq(first.data.model.id,"fixture-model","local model");
    eq(c.commands.map(r=>r.type),cancel?["get_state","get_state","prompt","clear_queue","abort","get_state"]:["get_state","get_state","prompt","get_state"],"exact stream commands");
    const responses=rows.filter(r=>r.type==="response");eq(responses.map(r=>r.id),c.commands.map(r=>r.id),"correlated stream commands");need(responses.every(r=>r.success===true),"stream responses");
    eq(c.requests.length,2,"actual local requests");for(const request of c.requests){eq(request.model,"fixture-model","request model");eq(request.stream,true,"request stream");eq(request.tools.map(t=>t.function.name),["read"],"read-only tool whitelist");}
    const tools=rows.filter(r=>r.type==="tool_execution_start"||r.type==="tool_execution_end");eq(tools.map(r=>r.type),["tool_execution_start","tool_execution_end"],"tool lifecycle");eq(tools.map(r=>r.toolName),[denied?"write":"read",denied?"write":"read"],"actual tool type");eq(tools.map(r=>r.toolCallId),["call_ge_fixture","call_ge_fixture"],"tool id");eq(tools[1].isError,denied,"denial");eq(tools[1].result.content,[{type:"text",text:denied?"Tool write not found":"Synthetic fixture contents 中文\n"}],"exact tool result");
    eq(c.frames.length,denied?10:9,"frame count");eq(c.frames.at(-1).kind,"run.ended","terminal");eq(c.frames.at(-1).payload.state,c.adapterState,"terminal outcome");
    const settlement=rows.filter(r=>r.type==="agent_settled");eq(settlement.length,1,"settlement count");eq(settlement[0].aborted,cancel,"settlement");
    if(cancel){eq(rows.filter(r=>r.type==="queue_update"),[{type:"queue_update",steering:[],followUp:[]}],"empty cancel queue");eq(responses.find(r=>r.command==="clear_queue").data,{steering:[],followUp:[]},"clear before abort");}
    const receipts=c.frames.filter(r=>r.type==="receipt");eq(receipts.length,cancel?2:1,"receipt count");need(!JSON.stringify(c.frames).match(/Synthetic fixture contents|must not write|You are a coding assistant/),"no raw prompt/tool leakage");
    result.push({scenario,rawSha256:c.rawStdoutSha256,wireRecords:rows.length,outcome:c.adapterState,frames:c.frames.length,receipts:receipts.length});
  }
  eq(replay.externalInference,false,"replay no provider");eq(replay.productionAuthority,false,"replay no authority");
  eq(replay.results,result.slice(0,3).map(({wireRecords,...r})=>({...r,coreReplay:true})),"independent Core replay");
  return {actualOfficialPiCases:4,actualIdleRpc:1,actualLocalSyntheticStreams:3,coreReplayCases:3,externalInference:false,productionAuthority:false,appBuild:false,cases:result};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv[2]==="namespace"){need(process.argv.length===3,"namespace args");preflightNamespace();}
  else if(process.argv[2]==="raw"){need(process.argv.length===5,"raw args");console.log(JSON.stringify(validateRaw(JSON.parse(readFileSync(process.argv[3],"utf8")),JSON.parse(readFileSync(process.argv[4],"utf8"))),null,2));}
  else if(process.argv[2]==="tests"){need(process.argv.length===5,"test args");console.log(JSON.stringify(validateTests(readFileSync(process.argv[3],"utf8"),JSON.parse(readFileSync(process.argv[4],"utf8"))),null,2));}
  else {need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
}
