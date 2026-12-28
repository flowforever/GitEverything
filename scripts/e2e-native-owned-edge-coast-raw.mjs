// Replay the new Windows-only declining boundary native trace independently.
// No canonical or physical Case admission. No artifact from another run.
import assert from "node:assert/strict";
import {readFileSync,lstatSync,realpathSync,readdirSync,writeFileSync} from "node:fs";
import path from "node:path";
import {sourceIdentity} from "./e2e-source-identity.mjs";
import {EDGE_FILES,COAST_PHASES,validatePlan,validateTrace,verifyTransition,verifyBoundaryCoast} from "./e2e-native-owned-edge-journey.mjs";
import {validateReceipt} from "./e2e-native-owned-edge-transport.mjs";
const platform=process.argv[2],out=path.resolve(process.argv[3]),scenario="desktop-repo-edge-native";
assert.equal(platform,"windows");assert.equal(process.env.GE_OWNED_EDGE_COAST_ONLY,"1");
assert.equal(process.env.GITHUB_ACTIONS,"true");assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");assert.equal(process.env.RUNNER_OS,"Windows");
assert.equal(process.env.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");assert.equal(process.env.GITHUB_EVENT_NAME,"workflow_dispatch");
assert.equal(process.env.GE_E2E_OUTPUT_DIR,out);assert.equal(path.dirname(realpathSync(out)),realpathSync(process.env.RUNNER_TEMP));assert.equal(path.basename(out),"ge-native-frozen-windows-desktop-repo-edge-native-evidence");
const read=n=>{const f=path.join(out,n),st=lstatSync(f);assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<5_000_000);return readFileSync(f)};
const json=n=>JSON.parse(read(n));
const r=json("owned-edge-native-evidence.json"),i=sourceIdentity();
assert.equal(r.layer,"native");assert.equal(r.scenario,scenario);assert.equal(r.platform,platform);assert.equal(r.sourceSha,i.sourceSha);assert.equal(r.sourceTree,i.sourceTree);assert.deepEqual(r.sourceIdentity,i);assert.equal(String(r.githubRunId),process.env.GITHUB_RUN_ID);assert.ok(i.productEquivalent);assert.equal(r.outcome,"subchecks-passed");
assert.equal(String(r.attempt),process.env.GITHUB_RUN_ATTEMPT);
assert.equal(r.checks.length,1);const c=r.checks[0];assert.equal(c.id,"GE-DIF-013");assert.equal(c.name,"actual Windows native declining boundary tail and deliberate contrast");assert.equal(c.result,"passed");
const d=c.details;for(const k of ["startedAtAlreadyReachedBoundary","decliningNativeTailStayed","actualDeliberateContrastNext"])assert.equal(d[k],true);assert.equal(d.physicalTrackpadVerified,false);assert.equal(d.fullNativeCaseAdmitted,false);
const phases=d.tracePhases;assert.ok(Array.isArray(phases)&&phases.length>=4&&phases.length<=6);assert.equal(new Set(phases).size,phases.length);assert.deepEqual(phases,[...COAST_PHASES.filter(x=>phases.includes(x))]);for(const n of ["calibration","in-file-approach-1","boundary-coast","next"])assert.ok(phases.includes(n));assert.ok(phases.every(n=>["calibration","boundary-coast","next"].includes(n)||/^in-file-approach-[123]$/.test(n)));
assert.deepEqual(readdirSync(out).filter(x=>/^owned-edge-(calibration|in-file-approach-[123]|boundary-coast|next)\.json$/.test(x)).sort(),phases.map(x=>"owned-edge-"+x+".json").sort());
let calibrated=null,pid=null,windowID=null;
for(const phase of phases){
 const x=json("owned-edge-"+phase+".json");assert.equal(x.phase,phase);assert.equal(x.error,null);validatePlan(phase,x.plan);
 const found=validateTrace(x.trace,x.plan,x.point,calibrated),native=x.receipt;
 assert.ok(native&&native.viewport&&Array.isArray(native.receipt));const os="win32";
 if(pid===null){pid=native.receipt[0].pid;windowID=native.receipt[0].windowID}
 assert.equal(native.receipt[0].windowID,windowID);validateReceipt(native.receipt,x.plan,x.point,native.viewport,os,pid);
 if(phase==="calibration")calibrated=found;
 const from=EDGE_FILES[0],to=phase==="next"?EDGE_FILES[1]:from;
 assert.equal(x.from,from);assert.deepEqual(x.point,{x:x.trace.samples[0].x,y:x.trace.samples[0].y});
 if(phase==="boundary-coast")verifyBoundaryCoast(x.trace,from,calibrated);
 else verifyTransition(x.trace,{from,to,mode:calibrated.mode,armed:phase==="next"});
 if(phase==="calibration"){assert.ok(x.trace.samples[0].top===0&&x.trace.samples.at(-1).top>1&&x.trace.samples.at(-1).top<x.trace.samples.at(-1).max,"true native calibration interior movement");}
 if(phase==="next"){assert.ok(Math.abs(x.trace.samples[0].max-x.trace.samples[0].top)<=2&&Math.abs(x.trace.samples.at(-1).top)<=2,"contrast must start at edge and arrive at next file top");}

}
assert.deepEqual(calibrated,d.calibration);assert.equal(calibrated.mode,0);
const git=json("owned-edge-final-git.json");assert.deepEqual(git.before,git.after);assert.deepEqual(git.before.map(x=>x.file),["e2e-file.txt",...EDGE_FILES]);for(const f of git.before){assert.match(f.snapshot.head,/^[a-f0-9]{40}$/);assert.equal(f.snapshot.status,EDGE_FILES.map(x=>" M "+x).join("\n"));assert.equal(f.snapshot.branch,"main");assert.equal(f.snapshot.stash,"")}
for(const label of ["coast-before","coast-after","coast-contrast-next"]){const png=read("owned-edge-"+label+".png");assert.equal(png.subarray(0,8).toString("hex"),"89504e470d0a1a0a");assert.ok(png.readUInt32BE(16)>=320&&png.readUInt32BE(20)>=240)}
const p=json("frozen-desktop-provenance.json");assert.equal(p.currentTest.source,i.sourceSha);assert.equal(p.currentTest.tree,i.sourceTree);assert.equal(p.scenario,scenario);assert.equal(p.platform,platform);assert.equal(p.caseResultsReused,false);assert.equal(p.signedReleaseClaim,false);assert.equal(r.runtime.pid,pid);assert.equal(r.runtime.sha256,p.historicalBuild.binarySha256);
writeFileSync(path.join(out,"owned-edge-coast-raw-receipt.json"),JSON.stringify({schemaVersion:1,platform,scenario,caseAdmitted:false,physicalTrackpadVerified:false,sourceSha:i.sourceSha,sourceTree:i.sourceTree,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,phases,calibrated,pid,windowID,rawActualValidated:true,decliningNativeScriptedOnly:true,priorWholeCellUnionRequired:true},null,2)+"\n",{flag:"wx"});
