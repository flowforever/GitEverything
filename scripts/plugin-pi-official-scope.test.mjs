import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {PINS,UNCHANGED,PARENT,TREE,DIRECT_PARENT,DIRECT_TREE,TEST_NAMES,FILES,validateScope,validateTests,wire,validateRaw,validateNamespace} from "./plugin-pi-official-scope.mjs";
import {COMPONENT_ROSTER} from "./plugin-dynamic-worktree-adapters-scope.mjs";
const e={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"1".repeat(40)};
const guards=["scripts/plugin-pi-official-scope.mjs","scripts/plugin-pi-official-scope.test.mjs"];
const obs=()=>({head:e.GITHUB_SHA,tree:"2".repeat(40),parent:DIRECT_PARENT,directTree:DIRECT_TREE,parentTree:TREE,dirty:"",paths:Object.keys(PINS).concat(guards),entries:{...PINS,...Object.fromEntries(guards.map(x=>[x,"100644 blob "+"3".repeat(40)+"\t"+x]))},unchanged:{...UNCHANGED}});
test("exact Pi-only scope pins direct parent and every affected source, no new Cargo/app or producer/consumer build",()=>{
  const x=obs();const s=validateScope(x,e);assert.equal(s.expectedFreshPiCases,4);assert.equal(s.expectedSdkCliTests,68);assert.equal(s.expectedCoreTests,31);assert.equal(s.expectedCargoBuilds,0);assert.equal(s.expectedAppBuilds,0);
  for(const change of [x=>x.paths.push("src/lib/agent.ts"),x=>x.parent="0".repeat(40),x=>x.unchanged.src="0".repeat(40),x=>x.entries[Object.keys(PINS)[0]]="wrong",x=>x.dirty=" M source"]){const y=obs();change(y);assert.throws(()=>validateScope(y,e));}
  assert.throws(()=>validateScope(x,{...e,PROFILE:"daily"}));
});
test("exact fresh 68 SDK and 31 Core test roster rejects skipped or replaced tests",()=>{
  const sdk=TEST_NAMES.map(x=>"✔ "+x+" (1ms)").concat(["ℹ tests 68","ℹ pass 68","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"]).join("\n");
  const c={success:true,numTotalTests:31,numPassedTests:31,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:FILES.map(name=>({name,status:"passed",assertionResults:COMPONENT_ROSTER[name].map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))};
  assert.deepEqual(validateTests(sdk,c),{sdkCliTests:68,coreTests:31,coreSuites:3});
  assert.throws(()=>validateTests(sdk.replace(TEST_NAMES[0],"foreign"),c));assert.throws(()=>validateTests(sdk.replace("ℹ skipped 0","ℹ skipped 1"),c));
  c.testResults[0].assertionResults[0].status="skipped";assert.throws(()=>validateTests(sdk,c));
});
test("wire exact bytes and EOF reject digest, encoding, missing EOF, unknown roster or authority",()=>{
  const make=raw=>({rawStdoutBase64:Buffer.from(raw).toString("base64"),rawStdoutSha256:createHash("sha256").update(raw).digest("hex")});
  const a=make('{"type":"response"}\n');assert.deepEqual(wire(a),[{type:"response"}]);
  assert.throws(()=>wire({...a,rawStdoutSha256:"0".repeat(64)}));assert.throws(()=>wire({...a,rawStdoutBase64:a.rawStdoutBase64+"\n"}));assert.throws(()=>wire(make('{"type":"response"}')));
  assert.throws(()=>validateRaw({scope:"official-pi-isolated-local-fixture",externalInference:false,productionAuthority:true,cases:[]},{}));
  assert.throws(()=>validateRaw({scope:"official-pi-isolated-local-fixture",externalInference:false,productionAuthority:false,cases:[]},{}));
});
test("actual workflow only fixed Pi Linux lane, exact Node and preflight before acquisition, all historical lanes skipped",()=>{
  const root=execFileSync("git",["rev-parse","--show-toplevel"],{encoding:"utf8"}).trim();
  const w=readFileSync(root+"/.github/workflows/e2e-regression.yml","utf8");
  const b=w.split("  plugin-platform-forward-pi-official:\n")[1].split("  plugin-platform-forward-result:\n")[0];
  assert.match(b,/runs-on: ubuntu-22\.04/);assert.match(b,/node-version: '24\.24\.0'/);assert.ok(b.indexOf("plugin-pi-official-scope.mjs namespace")<b.indexOf("bash packages/plugin-sdk/pi-official-fixture/run.sh all"));
  assert.match(b,/core-replay\.mjs/);assert.match(b,/plugin-pi-official-scope\.mjs raw/);assert.doesNotMatch(b,/cargo |pnpm build|tauri build|provider credential/);
  const gate=w.split("  plugin-platform-compile-gate:\n")[1].split("  plugin-platform-forward-frontend:\n")[0];assert.match(gate,/scope=pi-official-local-conformance/);
  assert.equal(w.split("\n").filter(line=>line.trimStart().startsWith("PI_OFFICIAL:")).length,1);
  const end=w.split("  plugin-platform-forward-result:\n")[1];assert.match(end,/test "\$WORKTREE_PRODUCER" = skipped/);assert.match(end,/test "\$WORKTREE_CONSUMER" = skipped/);assert.match(end,/test "\$PI_OFFICIAL" = success/);
});

test("actual namespace diagnostic accepts empty or exact header-only route, rejects routes and non-isolated namespace",()=>{
  const parent={net:"net:[1]",mnt:"mnt:[2]",pid:"pid:[3]"};
  const child={net:"net:[4]",mnt:"mnt:[5]",pid:"pid:[6]",dev:"Inter-| Receive | Transmit\n face |bytes packets\n lo: "+Array(16).fill("0").join(" ")+"\n",route:""};
  const header="Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\t\n";
  assert.equal(validateNamespace(parent,child).routeRepresentation,"empty");
  assert.equal(validateNamespace(parent,{...child,route:header}).routeRepresentation,"header-only");
  for(const change of [x=>x.route=header+"eth0 00000000 01000000 0003 0 0 0 00000000 0 0 0\n",x=>x.route="not a standard table\n",x=>x.dev+= " eth0: "+Array(16).fill("0").join(" ")+"\n",x=>x.dev=x.dev.replace("lo:","eth0:"),x=>x.net=parent.net,x=>x.pid=parent.pid,x=>x.mnt=parent.mnt,x=>delete x.route]){const y={...child};change(y);assert.throws(()=>validateNamespace(parent,y));}
});
