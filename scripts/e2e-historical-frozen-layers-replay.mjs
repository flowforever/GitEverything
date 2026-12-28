import fs from "node:fs";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import {evaluateContract} from "./scripts/run-e2e-contract.mjs";
import {evaluateBackend} from "./scripts/e2e-backend-contract.mjs";
import {evaluateRenderer} from "./scripts/e2e-renderer-evidence.mjs";
import {isTestOnlyDelta} from "./scripts/e2e-source-identity.mjs";
import * as a from "./scripts/e2e-case-admission.mjs";
import * as w from "./scripts/e2e-work-layer-policy.mjs";
import * as mr from "./scripts/e2e-mr-entry-layer-policy.mjs";
import * as mrc from "./scripts/e2e-mr-metadata-contract-policy.mjs";
import * as app from "./scripts/e2e-app-layer-policy.mjs";
import * as git from "./scripts/e2e-git-layer-policy.mjs";
import * as ai from "./scripts/e2e-ai-integration-layer-policy.mjs";
import * as dc from "./scripts/e2e-diff-layer-policy.mjs";
import * as dr from "./scripts/e2e-diff-renderer-policy.mjs";
import * as nr from "./scripts/e2e-nat-renderer-policy.mjs";
import * as nc from "./scripts/e2e-nat-contract-policy.mjs";
import * as sc from "./scripts/e2e-sec-contract-policy.mjs";
import * as s2c from "./scripts/e2e-sec002-contract-policy.mjs";
import * as sr from "./scripts/e2e-sec-renderer-policy.mjs";
import * as pr from "./scripts/e2e-privacy-renderer-policy.mjs";
import * as g3 from "./scripts/e2e-git-003-contract-policy.mjs";
import * as wt from "./scripts/e2e-wt-001-contract-policy.mjs";
const read=(n)=>JSON.parse(fs.readFileSync(new URL(n,import.meta.url),"utf8"));
const contract=read("contract.json"),renderer=read("renderer.json"),catalog=read("master-cases.json"),backend=read("backend.json"),art=read("artifact-info.json");
const rawBackend=fs.readFileSync(new URL("backend.json",import.meta.url),"utf8");
const sha=(x)=>crypto.createHash("sha256").update(x,"utf8").digest("hex");
const proof=read("proof.json");
assert.equal(proof.canonicalAdmissionChanged,false);assert.equal(proof.caseAdmitted,false);assert.equal(proof.wholeWorkflowConclusion,"failure");
assert.deepEqual(evaluateContract(read("frozen-assertions.json"),read("vitest-report.json"),"/home/runner/work/GitEverything/GitEverything","linux"),contract.cases);
const rawBack=evaluateBackend(fs.readFileSync(new URL("backend-contract.log",import.meta.url),"utf8"),0);
assert.deepEqual(rawBack.cases,backend.cases);assert.deepEqual(rawBack.summaries,backend.summaries);assert.equal(rawBack.outcome,backend.outcome);
const actualRenderer=evaluateRenderer(read("frozen-renderer-assertions.json"),read("frozen-cases.json").cases,read("suites.json"));
assert.deepEqual(actualRenderer.checks,renderer.checks);assert.deepEqual(actualRenderer.errors,renderer.errors);assert.equal(actualRenderer.outcome,renderer.outcome);
const paths=read("source-equivalence-paths.json");assert.ok(paths.length>0&&isTestOnlyDelta(paths),"Frozen source must be exact reviewed test-only product delta");
const maps={contract:new Map(),"renderer-e2e":new Map()};
function add(layer,id,fn,policy,needBackend=false){if(!maps[layer].has(id))maps[layer].set(id,{fn,policy,needBackend});}
// Exact branch precedence of #351 verifyCaseAdmission. Run only semantic
// report validators, never fabricate an official landed/admitted envelope.
function many(layer,p,fn,label,needs=()=>false){for(const [id] of Object.entries(p))add(layer,id,fn,label,needs(id))}
many("renderer-e2e",w.WORK_RENDERER_POLICIES,w.verifyWorkRendererCase,"work-layer",id=>id==="GE-MY-006");
many("contract",w.WORK_CONTRACT_POLICIES,a.verifyWorkContractCase,"work-layer",id=>["GE-MY-006","GE-MR-009"].includes(id));
many("contract",mrc.MR_METADATA_CONTRACT_POLICIES,mrc.verifyMrMetadataContractCase,"mr-metadata");
many("renderer-e2e",mr.MR_ENTRY_RENDERER_POLICIES,mr.verifyMrEntryRendererCase,"mr-entry");
many("renderer-e2e",app.APP_LAYER_RENDERER_POLICIES,app.verifyAppLayerRendererCase,"app-layer");
many("contract",app.APP_LAYER_CONTRACT_POLICIES,app.verifyAppLayerContractCase,"app-layer");
many("contract",dc.DIFF_LAYER_CONTRACT_POLICIES,dc.verifyDiffLayerContractCase,"diff-layer");
many("renderer-e2e",dr.DIFF_RENDERER_POLICIES,dr.verifyDiffRendererCase,"diff-layer");
many("renderer-e2e",ai.AI_INTEGRATION_RENDERER_POLICIES,ai.verifyAiIntegrationRendererCase,"ai-integration");
many("contract",ai.AI_INTEGRATION_CONTRACT_POLICIES,ai.verifyAiIntegrationContractCase,"ai-integration",id=>["GE-INT-002","GE-INT-003"].includes(id));
many("renderer-e2e",git.GIT_LAYER_RENDERER_POLICIES,git.verifyGitLayerRendererCase,"git-layer");
many("contract",git.GIT_LAYER_CONTRACT_POLICIES,git.verifyGitLayerContractCase,"git-layer");
add("contract","GE-GIT-003",g3.verifyGit003ContractCase,"git003");
add("contract","GE-WT-001",wt.verifyWt001ContractCase,"wt001");
add("contract","GE-NAT-007",nc.verifyNat007ContractCase,"nat007",true);
add("contract","GE-SEC-002",s2c.verifySec002ContractCase,"sec002",true);
add("contract","GE-SEC-001",sc.verifySec001ContractCase,"sec001",true);
many("renderer-e2e",nr.NAT_RENDERER_POLICIES,nr.verifyNatRendererCase,"nat-renderer");
add("renderer-e2e","GE-SEC-001",sr.verifySec001RendererCase,"sec001-renderer");
add("renderer-e2e","GE-SEC-002",pr.verifySec002RendererCase,"sec002-renderer");
for(const [id,suffix] of [["GE-DIF-009","Markdown"],["GE-GIT-001","Git"],["GE-REP-003","RepoGrid"],["GE-REP-004","RepoPins"],["GE-REP-005","RepoNavigation"],["GE-REP-007","RepoIdentity"],["GE-REP-006","RepoActions"],["GE-MY-004","MyWorkIssue"],["GE-MY-005","WatchedMr"],["GE-MR-006","MrLocal"]]){
 add("renderer-e2e",id,a["verifyRenderer"+suffix+"Case"],"case-admission");
 add("contract",id,a["verifyContract"+suffix+"Case"],"case-admission",id==="GE-MY-005");
}
const native=read("master-historical-native.json"),native357=read("proposal357-historical-native.json"),signed=read("master-signed-core.json"),it=read("master-historical-business-it-153-candidates.json"),diff=read("proposal357-historical-diff-layers-candidates.json");
const canonical=new Set(catalog.cases.flatMap(c=>(c.verified_results??[]).map(r=>[c.id,r.level,r.platform].join("/"))));
const historic=new Set(native.verifiedResults.map(r=>[r.id,"native",r.platform].join("/"))),hist357=new Set(native357.verifiedResults.map(r=>[r.id,"native",r.platform].join("/")));
const itKeys=new Set(it.records.map(r=>[r.caseId,r.layer,r.platform].join("/"))),diffKeys=new Set(diff.eligibleLayers.map(r=>[r.case,r.level,r.platform].join("/")));
const signedRows=signed.cells.flatMap(c=>c.platforms.map(platform=>({id:c.id,platform,functionalCases:c.functionalCases,verified:c.verifiedResults?.some(r=>r.platform===platform&&r.conclusion==="passed")??false})));
const rows=[];
for(const c of catalog.cases.filter(c=>c.scope==="existing-product")){
 const row={id:c.id,area:c.area,journey:c.journey,required:c.required_matrix,cells:[],signed:signedRows.filter(s=>s.functionalCases.includes(c.id))};
 for(const m of c.required_matrix){
  const key=[c.id,m.level,m.platform].join("/"),cell={...m,canonical:canonical.has(key),historicalNative:historic.has(key),prospective357Native:hist357.has(key)&&!historic.has(key),historicalITCandidate:itKeys.has(key),prospective357DiffCandidate:diffKeys.has(key)};
  if(m.platform==="linux"&&maps[m.level]){
   const policy=maps[m.level].get(c.id);
   const raw=m.level==="contract"?contract.cases.find(x=>x.id===c.id)?.assertions??[]:renderer.checks.filter(x=>x.id===c.id);
   cell.rawNamed=raw.length;
   cell.rawPassed=raw.filter(x=> (x.status??x.result)==="passed").length;
   cell.policy=policy?.policy??null;
   if(policy){
    try{
     if(typeof policy.fn!=="function")throw Error("policy function missing");
     policy.fn(m.level==="contract"?contract:renderer,m.platform,c.id);
     cell.frontendPolicyPassed=true;
     if(policy.needBackend){
      const main=art[m.level==="contract"?"contract":"renderer"],b=art.backend;
      a.verifyWatchedMrBackendProof({caseId:c.id,level:m.level,platform:m.platform,runId:52089505285,attempt:1,jobId:main[1],artifactId:main[0],testedSourceSha:contract.sourceSha,testedTree:contract.sourceTree,baselineSha:contract.sourceIdentity.baselineSha,baselineTree:contract.sourceIdentity.baselineTree,backendProof:{runId:52089505285,attempt:1,jobId:b[1],artifactId:b[0],jobConclusion:"success",artifactSha256:b[3],reportSha256:sha(rawBackend),reportText:rawBackend}});
      cell.backendPolicyPassed=true;
     }
     cell.frozenPolicyPassed=true;
    }catch(e){cell.frozenPolicyPassed=false;cell.policyFailure=e.message;}
   }else cell.frozenPolicyPassed=false;
  }
  row.cells.push(cell);
 }
 rows.push(row);
}
const cells=rows.flatMap(r=>r.cells.map(c=>({caseId:r.id,area:r.area,...c})));
const report={scope:"Historical frozen source #351 policy replay only; no canonical admission, no native or signed new credit",sourceSha:contract.sourceSha,sourceTree:contract.sourceTree,runId:52089505285,canonicalBaselineChanged:false,rows,summary:{
 required:cells.length,canonical:cells.filter(x=>x.canonical).length,native:cells.filter(x=>x.level==="native").length,contract:cells.filter(x=>x.level==="contract").length,renderer:cells.filter(x=>x.level==="renderer-e2e").length,
 historicalNative:cells.filter(x=>x.historicalNative).length,prospective357Native:cells.filter(x=>x.prospective357Native).length,existingITCandidate:cells.filter(x=>x.historicalITCandidate).length,prospective357DiffCandidate:cells.filter(x=>x.prospective357DiffCandidate).length,
 frozenPolicyPass:cells.filter(x=>x.frozenPolicyPassed).length,frozenPolicyNewNonDiff:cells.filter(x=>x.frozenPolicyPassed&&!x.canonical&&!x.historicalITCandidate&&!x.prospective357DiffCandidate&&x.area!=="dif").length,
 frozenPolicyPassContract:cells.filter(x=>x.level==="contract"&&x.frozenPolicyPassed).length,frozenPolicyPassRenderer:cells.filter(x=>x.level==="renderer-e2e"&&x.frozenPolicyPassed).length,
 signedVerified:signedRows.filter(x=>x.verified).length,signedTotal:signedRows.length,
 candidatesWholeUsingNA:rows.filter(r=>r.cells.every(c=>c.canonical||c.frozenPolicyPassed||c.historicalNative||c.prospective357Native)).map(r=>r.id)
}};
const key=c=>[c.caseId,c.level,c.platform].join("/");
const incremental=cells.filter(c=>c.frozenPolicyPassed&&!c.canonical&&!c.historicalITCandidate&&!c.prospective357DiffCandidate).map(key).sort();
assert.deepEqual(incremental,proof.expectedNew89,"Exact nonoverlapping 89-cell roster changed");
assert.equal(report.summary.frozenPolicyPassContract,proof.expectedPolicyPass.contract);
assert.equal(report.summary.frozenPolicyPassRenderer,proof.expectedPolicyPass["renderer-e2e"]);
for(const [name,flag] of [["canonical","canonical"],["historical-IT-candidate-current","historicalITCandidate"],["prospective-357-Diff-layer-candidate","prospective357DiffCandidate"]])
 assert.deepEqual(cells.filter(c=>c.frozenPolicyPassed&&c[flag]).map(key).sort(),[...proof.excludedPolicyOverlap[name]].sort());
assert.equal(report.summary.canonical,15);assert.equal(report.summary.required,288);
report.summary.exactNew89=incremental;
report.caseAdmitted=false;report.nativeCredit=false;report.signedCredit=false;report.physicalCredit=false;
fs.writeFileSync(new URL("matrix.json",import.meta.url),JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(report.summary,null,2));
for(const r of rows){
 const p=r.cells.filter(c=>c.level==="contract"||c.level==="renderer-e2e");
 console.log(r.id,r.area,p.map(c=>`${c.level}:${c.rawPassed??0}/${c.rawNamed??0} ${c.frozenPolicyPassed?"policy-pass":c.policy?"POLICY-FAIL":"partial/no-policy"}${c.policyFailure?":"+c.policyFailure:""}${c.canonical?" canonical":""}${c.historicalITCandidate?" #356":""}${c.prospective357DiffCandidate?" #357":""}`).join(" | "));
}
