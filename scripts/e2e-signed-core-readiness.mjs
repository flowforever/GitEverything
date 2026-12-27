import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import path from "node:path";
import {verifyHistoricalSigned,expectedRecord,ROOT as HISTORICAL_ROOT} from "./e2e-historical-admissions.mjs";

export const RELEASE = {version:"0.15.111",tag:"fork-v0.15.111",sourceSha:"12e765ef63790bd41900bcd0164e088ae2a8b520",sourceTree:"bdaa0a50a89c8b4f76e02c0655bef056438c1043"};
export const PLATFORMS = ["linux","windows","macos"];
export const CORE = {
  "delivery-authenticity": ["GE-NAT-004","GE-NAT-005"],
  "delivery-install-launch-remove": ["GE-NAT-004"],
  "delivery-upgrade-old-profile-rollback": ["GE-NAT-004","GE-NAT-006"],
  "core-open-restart-identity": ["GE-APP-001","GE-REP-001"],
  "core-git-index-commit": ["GE-GIT-001"],
  "core-git-local-sync": ["GE-GIT-002"],
  "core-worktree-repo": ["GE-REP-001","GE-WT-001","GE-WT-002"],
  "core-mr-review-diff": ["GE-MR-001","GE-MR-008","GE-DIF-001"],
  "core-agent-session": ["GE-AG-001","GE-AI-005","GE-AI-006"],
};
export const REQUIRED_EVIDENCE = {
  "delivery-authenticity":["release-build-manifest-exact","payload-and-trusted-comment-signatures-both-versions"],
  "delivery-install-launch-remove":["platform-supported-install-or-portable-runtime","actual-versioned-native-launch-clean-exit","actual-removal-own-registration-if-present"],
  "delivery-upgrade-old-profile-rollback":["old-new-old-fallback-actual-launch","exact-private-repo-watch-review-session-preferences","profile-privacy-opt-out-preserved"],
  "core-open-restart-identity":["real-user-entry-exact-checkout","restart-restores-exact-checkout-no-duplicate-instance"],
  "core-git-index-commit":["stage-unstage-exact-index-working-bytes","commit-exact-parent-tree-message-clean-index"],
  "core-git-local-sync":["file-remote-fetch-pull-push-exact-refs","cancel-dirty-protection-no-write"],
  "core-worktree-repo":["actual-linked-checkout-exact-common-git-dir","same-branch-other-repo-no-cross-selection","actual-open-linked-worktree"],
  "core-mr-review-diff":["actual-private-forge-host-repo-iid","changes-diff-exact-head-line-content","review-entry-retains-mr-scope"],
  "core-agent-session":["actual-local-synthetic-harness-session-identity","resume-exact-prior-session-context-no-extra-process","no-real-account-provider-or-unapproved-write"],
};
export function blankCatalog() {
  return structuredClone({schemaVersion:1,scope:"signed-production-package-core",release:RELEASE,functionalCoverageSeparate:true,pilotEvidenceAdmissible:false,
    cells:Object.entries(CORE).map(([id,functionalCases])=>({id,functionalCases,platforms:PLATFORMS,requiredEvidence:REQUIRED_EVIDENCE[id],admissionPolicy:"not-implemented",verifiedResults:[]}))});
}
export function validate(catalog, cases, root=HISTORICAL_ROOT) {
  assert.equal(catalog.schemaVersion,1);
  assert.equal(catalog.scope,"signed-production-package-core");
  assert.deepEqual(catalog.release,RELEASE);
  assert.equal(catalog.functionalCoverageSeparate,true);
  assert.equal(catalog.pilotEvidenceAdmissible,false);
  assert.deepEqual(catalog.cells.map(x=>x.id),Object.keys(CORE));
  const admitted = new Map();
  for(const c of catalog.cells) {
    assert.deepEqual(c.functionalCases,CORE[c.id]);
    assert.deepEqual(c.requiredEvidence,REQUIRED_EVIDENCE[c.id]);
    assert.deepEqual(c.platforms,PLATFORMS);
    if(cases) for(const id of c.functionalCases) assert.ok(cases.some(x=>x.id===id&&x.scope==="existing-product"),"Unknown existing functional Case: "+id);
    assert.ok(Array.isArray(c.verifiedResults));
    if(c.verifiedResults.length){
      assert.equal(c.admissionPolicy,expectedRecord("signed",c.id,c.verifiedResults[0].platform).policy);
      admitted.set(c.id,new Set(verifyHistoricalSigned(c.id,c.verifiedResults,root)));
    } else assert.equal(c.admissionPolicy,"not-implemented");
  }
  const missing = catalog.cells.flatMap(c=>c.platforms.filter(platform=>!admitted.get(c.id)?.has(platform)).map(platform=>({id:c.id,platform,status:"not-verified"})));
  const required=catalog.cells.length*PLATFORMS.length, verified=required-missing.length;
  return {schemaVersion:1,release:RELEASE,scope:catalog.scope,required,verified,complete:missing.length===0,missing,functionalCoverageSeparate:true};
}
function main() {
  const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
  const read=(p)=>JSON.parse(readFileSync(path.join(root,p),"utf8"));
  const manifest=read("docs/quality/baseline/manifest.json"), pins=read("test/e2e/packaged/releases.json");
  assert.equal(manifest.merged_sha,RELEASE.sourceSha);assert.equal(manifest.release_sha,RELEASE.sourceSha);
  assert.equal(manifest.tree,RELEASE.sourceTree);assert.equal(manifest.release_tag,RELEASE.tag);
  assert.equal(pins.repository,"flowforever/GitEverything");assert.equal(pins.repositoryId,1460836179);
  assert.equal(pins.baseline.commit,RELEASE.sourceSha);assert.equal(pins.baseline.tag,RELEASE.tag);assert.equal(pins.baseline.version,RELEASE.version);
  assert.deepEqual(pins.baseline.assets,manifest.package_digests);
  const report=validate(read("test/e2e/catalog/signed-core.json"),read("test/e2e/catalog/cases.json").cases);
  if(process.argv.includes("--json")) console.log(JSON.stringify(report,null,2));
  else console.log(`Signed production package critical E2E: ${report.verified}/${report.required} independently admitted core cells; only fixed independently audited historical receipts may qualify.`);
  if(process.argv.includes("--require-complete")&&!report.complete) {
    console.error("Signed critical production package cells not fully verified. Functional catalog remains independent.");
    process.exitCode=1;
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
