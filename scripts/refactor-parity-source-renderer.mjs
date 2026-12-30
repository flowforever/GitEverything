import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, lstat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
const sha = b=>createHash("sha256").update(b).digest("hex");
const git=(...args)=>{const r=spawnSync("git",args,{encoding:"utf8",timeout:30000});assert.equal(r.status,0);return r.stdout.trim()};
const sourceSha=git("rev-parse","HEAD"),sourceTree=git("rev-parse","HEAD^{tree}");
assert.equal(sourceSha,process.env.GE_PARITY_EXPECTED_SOURCE);assert.equal(sourceTree,process.env.GE_PARITY_EXPECTED_TREE);
assert.equal(process.env.GITHUB_REF,"refs/heads/test/refactor-current-parity-only");
assert.equal(process.env.GITHUB_EVENT_NAME,"workflow_dispatch");
assert.equal(process.platform,"linux");assert.equal(process.env.CHROME_BIN,"google-chrome");
assert.equal(process.env.VITE_POSTHOG_KEY,"");assert.equal(process.env.VITE_POSTHOG_HOST,"");
// Match the established source-serving renderer workflow; still no release or App build.
process.env.VITE_GITDESKTOP_FORK_STABLE="1";
const group=process.argv[2], suiteMatrix={
 "palette-focus": {inputs:["test/apple-repo-browser/tools-integrations-journey-fixture.html"], suites:[["palette-focus","test/apple-repo-browser/palette-focus-regression.mjs","GE_APP008"]]},
 "tray-activity-semantic":{inputs:["test/apple-repo-browser/tray-activity-semantic.html","test/apple-repo-browser/agent-observation-scope-fixture.html"],suites:[["tray-activity-semantic","test/apple-repo-browser/tray-activity-semantic-check.mjs","APPLE_REPO"]]},
 "mr-refresh":{inputs:["test/apple-review-browser/mr-refresh/fixture.html"],suites:[["mr-refresh","test/apple-review-browser/mr-refresh/check.mjs","GE_MR_REFRESH"]]},
 "review":{inputs:["test/apple-review-browser/fixture.html"],suites:[["review","test/apple-review-browser/check.mjs","GE_REVIEW"],["preferences","test/apple-review-browser/check-preferences.mjs","GE_REVIEW"],["two-code-hunks","test/apple-review-browser/two-code-hunks-check.mjs","GE_TWO_CODE_HUNKS"]]}
};
const spec=suiteMatrix[group];assert.ok(spec,"unknown exact source-only suite group");
const mapping=JSON.parse(await readFile("scripts/refactor-parity-criteria-map.json","utf8"));
const names=new Set(spec.suites.map(x=>x[0]));
const required=mapping.rows.flatMap(x=>x.markers).filter(m=>names.has(m.suite));
assert.equal(required.length, {"palette-focus":8,"tray-activity-semantic":2,"mr-refresh":4,"review":14}[group]);
const key=(suite,row)=>JSON.stringify([suite,row.id,row.check,row.variant]);
const wanted=new Set(required.map(m=>key(m.suite,m)));assert.equal(wanted.size,required.length);
const output=process.env.GE_E2E_OUTPUT_DIR;assert.ok(output);await mkdir(output,{recursive:true});
const scratch=await mkdtemp(path.join(os.tmpdir(),"ge-refactor-parity-"));const dist=path.join(scratch,"fixtures");
const inputs=spec.inputs.map(p=>path.resolve(p));
const rollInput=inputs.length===1?inputs[0]:{trayActivity:inputs[0],observationScope:inputs[1]};
function fixtureEnv(prefix){return {[prefix+"_FIXTURE_DIST"]:dist,[prefix+"_REUSE"]:"1"};}
async function digestDir(dir,prefix=""){const result=[];for(const n of (await readdir(dir)).sort()){
 const child=path.join(dir,n),rel=prefix+n,st=await lstat(child);assert.ok(!st.isSymbolicLink(),"unexpected fixture symlink");
 if(st.isDirectory())result.push(...await digestDir(child,rel+"/"));
 else{assert.ok(st.isFile(),"unexpected fixture member");result.push({path:rel,bytes:st.size,sha256:sha(await readFile(child))});}
}return result}
const startedAt=new Date().toISOString();
let buildOk=false,before=[],after=[],results=[],error=null;
try{
 await build({base:"./",build:{outDir:dist,emptyOutDir:true,copyPublicDir:false,rolldownOptions:{input:rollInput}}});
 before=await digestDir(dist);assert.ok(before.length);buildOk=true;
 async function run([suite,script,prefix]){
  const env={...process.env,VITE_GITDESKTOP_FORK_STABLE:"1",...fixtureEnv(prefix)};
  delete env.GE_REVIEW_PERF_OUTPUT; delete env.GE_PERF_PAIR_ID;
  const logs=[];let runError=null;
  const proc=spawn(process.execPath,[script],{env,stdio:["ignore","pipe","pipe"]});
  proc.stdout.on("data",b=>logs.push(b));proc.stderr.on("data",b=>logs.push(b));
  const done=await new Promise(resolve=>{const timer=setTimeout(()=>{runError="timeout";proc.kill("SIGTERM")},suite==="preferences"?600000:360000);proc.on("error",err=>{runError=err.message;clearTimeout(timer);resolve({code:null,signal:null})});proc.on("close",(code,signal)=>{clearTimeout(timer);resolve({code,signal})})});
  const bytes=Buffer.concat(logs),log=bytes.toString("utf8");await writeFile(path.join(output,suite+".log"),bytes);
  const actual=[],bad=[];
  for(const line of log.split(/\r?\n/))if(line.startsWith("GE_RENDERER_CHECK ")){try{const row=JSON.parse(line.slice("GE_RENDERER_CHECK ".length));assert.deepEqual(Object.keys(row).sort(),["check","id","variant"]);actual.push({suite,...row})}catch{bad.push(line)}}
  return {suite,script,code:done.code,signal:done.signal,error:runError,logSha256:sha(bytes),markers:actual,badMarkers:bad};
 }
 results=await Promise.all(spec.suites.map(run));
 after=await digestDir(dist);assert.deepEqual(after,before,"shared Vite fixture build changed during consumers");
}catch(e){error=String(e)}
const observed=new Map();
for(const result of results)for(const row of result.markers){const k=key(result.suite,row);observed.set(k,(observed.get(k)??0)+1)}
const missing=required.filter(row=>observed.get(key(row.suite,row))!==1);
const passed=buildOk&&error===null&&results.length===spec.suites.length&&results.every(r=>r.code===0&&r.signal===null&&r.error===null&&r.badMarkers.length===0)&&missing.length===0;
const receipt={schemaVersion:1,sourceSha,sourceTree,githubRunId:process.env.GITHUB_RUN_ID,runAttempt:process.env.GITHUB_RUN_ATTEMPT,group,startedAt,completedAt:new Date().toISOString(),scope:"actual current-source Chromium fixture only; no native/package/provider/release evidence",fixtureInputs:spec.inputs,fixtureDigests:before,fixtureUnchanged:JSON.stringify(before)===JSON.stringify(after),sourceFixtureBuild:true,appBuild:false,results,missing,passed,error,caseAdmitted:false,historicalCredit:0};
await writeFile(path.join(output,"parity-renderer-group.json"),JSON.stringify(receipt,null,2)+"\n");
console.log(JSON.stringify({group,passed,required:required.length,matched:required.length-missing.length}));
if(!passed)process.exitCode=1;
