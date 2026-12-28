// Replay raw actual events and receipts from the completed isolated run only.
// No canonical or physical Case admission. No artifact from another run.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,realpathSync,readdirSync,writeFileSync} from "node:fs";
import path from "node:path";
import {sourceIdentity} from "./e2e-source-identity.mjs";
import {EDGE_FILES,EDGE_PHASES,validatePlan,validateTrace,verifyTransition} from "./e2e-native-owned-edge-journey.mjs";
import {validateReceipt} from "./e2e-native-owned-edge-transport.mjs";
import {decodeScreenshot} from "./e2e-native-app-preferences-winmac.mjs";
const platform=process.argv[2],out=path.resolve(process.argv[3]),scenario=platform==="linux"?"repo-edge-native":"desktop-repo-edge-native";
assert.ok(["linux","windows","macos"].includes(platform));
assert.equal(process.env.GITHUB_ACTIONS,"true");assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");assert.equal(process.env.RUNNER_OS,{linux:"Linux",windows:"Windows",macos:"macOS"}[platform]);
assert.equal(process.env.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");assert.equal(process.env.GITHUB_EVENT_NAME,"workflow_dispatch");
assert.equal(process.env.GE_E2E_OUTPUT_DIR,out);assert.equal(path.dirname(realpathSync(out)),realpathSync(process.env.RUNNER_TEMP));assert.equal(path.basename(out),platform==="linux"?"ge-native-frozen-repo-edge-native-evidence":"ge-native-frozen-"+platform+"-desktop-repo-edge-native-evidence");
const read=n=>{const f=path.join(out,n),st=lstatSync(f);assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<5_000_000);return readFileSync(f)};
const json=n=>JSON.parse(read(n));
const r=json(platform==="linux"?"native-case-evidence.json":"owned-edge-native-evidence.json"),i=sourceIdentity();
assert.equal(r.layer,"native");assert.equal(r.scenario,scenario);assert.equal(r.platform,platform);assert.equal(r.sourceSha,i.sourceSha);assert.equal(r.sourceTree,i.sourceTree);assert.deepEqual(r.sourceIdentity,i);assert.equal(String(r.githubRunId),process.env.GITHUB_RUN_ID);assert.ok(i.productEquivalent);assert.equal(r.outcome,"subchecks-passed");
if(platform!=="linux")assert.equal(String(r.attempt),process.env.GITHUB_RUN_ATTEMPT);
assert.equal(r.checks.length,1);const c=r.checks[0];assert.equal(c.id,"GE-DIF-013");assert.equal(c.name,"actual owned native OS wheel shared Repo Diff edge journey");assert.equal(c.result,"passed");
const d=c.details;for(const k of ["fromInsideBurstStops","shortReleaseStops","exactAdjacentNext","reverseCancels","exactAdjacentPrevious"])assert.equal(d[k],true);assert.equal(d.physicalTrackpadVerified,false);assert.equal(d.fullNativeCaseAdmitted,false);
const phases=d.tracePhases;assert.ok(Array.isArray(phases)&&phases.length>=6&&phases.length<=9);assert.equal(new Set(phases).size,phases.length);assert.deepEqual(phases,[...EDGE_PHASES.filter(x=>phases.includes(x))]);for(const n of ["calibration","in-file-approach-1","short-release","next","reverse","previous"])assert.ok(phases.includes(n));
assert.deepEqual(readdirSync(out).filter(x=>/^owned-edge-(calibration|in-file-approach-[123]|short-release|next|reverse|top-restore|previous)\.json$/.test(x)).sort(),phases.map(x=>"owned-edge-"+x+".json").sort());
let calibrated=null,pid=null,windowID=null;
for(const phase of phases){
 const x=json("owned-edge-"+phase+".json");assert.equal(x.phase,phase);assert.equal(x.error,null);validatePlan(phase,x.plan);
 const found=validateTrace(x.trace,x.plan,x.point,calibrated),native=x.receipt;
 assert.ok(native&&native.viewport&&Array.isArray(native.receipt));const os={linux:"linux",windows:"win32",macos:"darwin"}[platform];
 if(pid===null){pid=native.receipt[0].pid;windowID=native.receipt[0].windowID}
 assert.equal(native.receipt[0].windowID,windowID);validateReceipt(native.receipt,x.plan,x.point,native.viewport,os,pid);
 if(phase==="calibration")calibrated=found;
 const from=["reverse","top-restore","previous"].includes(phase)?EDGE_FILES[1]:EDGE_FILES[0],to=phase==="next"?EDGE_FILES[1]:phase==="previous"?EDGE_FILES[0]:from;
 assert.equal(x.from,from);verifyTransition(x.trace,{from,to,mode:calibrated.mode,armed:calibrated.mode===0&&["next","reverse","previous"].includes(phase),reverse:phase==="reverse"});
}
assert.deepEqual(calibrated,d.calibration);assert.equal(d.pixelArmedReversal,calibrated.mode===0);assert.equal(d.discretePendingReversal,calibrated.mode!==0);
const git=json("owned-edge-final-git.json");assert.deepEqual(git.before,git.after);assert.deepEqual(git.before.map(x=>x.file),["e2e-file.txt",...EDGE_FILES]);for(const f of git.before){assert.match(f.snapshot.head,/^[a-f0-9]{40}$/);assert.equal(f.snapshot.status,EDGE_FILES.map(x=>" M "+x).join("\n"));assert.equal(f.snapshot.branch,"main");assert.equal(f.snapshot.stash,"")}
for(const label of ["inside-burst-stops","short-release-stops","exact-next","reverse-cancels","exact-previous"]){const png=read("owned-edge-"+label+".png");assert.equal(png.subarray(0,8).toString("hex"),"89504e470d0a1a0a");assert.ok(png.readUInt32BE(16)>=320&&png.readUInt32BE(20)>=240)}
if(platform==="linux"){
 const p=json("frozen-build-frozen-provenance.json"),proc=json("shadow-process-summary.json");assert.equal(p.currentTest.source,i.sourceSha);assert.equal(p.currentTest.tree,i.sourceTree);assert.equal(p.currentTest.scenario,scenario);assert.equal(p.caseResultsReused,false);assert.equal(p.signedReleaseClaim,false);assert.equal(proc.sha256,p.historicalBuild.binarySha256);assert.equal(proc.allExited,true);assert.equal(proc.binaryUnchanged,true);assert.equal(proc.launches.length,1);assert.equal(proc.launches[0].pid,pid);assert.equal(r.networkIsolation.scenario,scenario);assert.equal(r.networkIsolation.loopbackOnly,true);
}else{
 const p=json("frozen-desktop-provenance.json");assert.equal(p.currentTest.source,i.sourceSha);assert.equal(p.currentTest.tree,i.sourceTree);assert.equal(p.scenario,scenario);assert.equal(p.platform,platform);assert.equal(p.caseResultsReused,false);assert.equal(p.signedReleaseClaim,false);assert.equal(r.runtime.pid,pid);assert.equal(r.runtime.sha256,p.historicalBuild.binarySha256);
}
writeFileSync(path.join(out,"owned-edge-raw-receipt.json"),JSON.stringify({schemaVersion:1,platform,scenario,caseAdmitted:false,physicalTrackpadVerified:false,sourceSha:i.sourceSha,sourceTree:i.sourceTree,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,phases,calibrated,pid,windowID,rawActualValidated:true},null,2)+"\n",{flag:"wx"});
