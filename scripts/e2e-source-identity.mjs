// A test-only commit and the immutable signed-app source may have different
// Git SHAs. Only an exact baseline tree plus a reviewed test-only delta can
// associate the run with that baseline. Merely matching a version is not proof.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAFE = [
  /^test\/e2e\//, /^src\/test\//, /^test\/(?:apple-review-browser|apple-repo-browser|desktop-layout-browser|modal-layout-browser)\//,
  /^docs\/quality\//, /^\.github\/workflows\/e2e-[a-z-]+\.yml$/,
  /^scripts\/e2e-native-macos-input-preflight\.swift$/,
  /^scripts\/e2e-native-macos-context-target\.swift$/,
  /^scripts\/e2e-native-file-manager-macos\.swift$/,
  /^test\/theme-surface-probe\.(?:mjs|d\.mts)$/,
  /^scripts\/e2e-packaged-macos-arm64-proof(?:\.test)?\.py$/,
  /^scripts\/e2e-packaged-macos-arm64-smoke\.sh$/,
  /^scripts\/e2e-sec002-contract-policy(?:\.test)?\.(?:mjs|py)$/,
  /^scripts\/e2e-(?:git-003|wt-001)-contract-policy(?:\.test)?\.(?:mjs|py)$/,
  /^scripts\/(?:audit-e2e-schedule|check-e2e-catalog|check-e2e-pr-scope|e2e-[a-z-]+|run-e2e-[a-z-]+)(?:\.test)?\.(?:mjs|sh|py|ps1)$/
];
export const isTestOnlyDelta = (paths) => paths.every((p) => SAFE.some((r) => r.test(p)));
function git(repo,args) { const r=spawnSync("git",args,{cwd:repo,encoding:"utf8",maxBuffer:8*1024*1024}); if(r.status!==0) return null; return r.stdout.trimEnd(); }
export function sourceIdentity(repo=root, localEquivalent=null) {
  const baseline=JSON.parse(readFileSync(path.join(repo,"test/e2e/catalog/cases.json"),"utf8")).baseline;
  assert.match(baseline.merged_sha,/^[a-f0-9]{40}$/); assert.match(baseline.tree,/^[a-f0-9]{40}$/);
  const sourceSha=git(repo,["rev-parse","HEAD"]), sourceTree=git(repo,["rev-parse","HEAD^{tree}"]);
  assert.match(sourceSha??"",/^[a-f0-9]{40}$/); assert.match(sourceTree??"",/^[a-f0-9]{40}$/);
  const actual=git(repo,["rev-parse",baseline.merged_sha+"^{tree}"]);
  const local=localEquivalent && git(repo,["rev-parse",localEquivalent+"^{tree}"]);
  const base=actual===baseline.tree ? baseline.merged_sha : local===baseline.tree ? localEquivalent : null;
  const paths=base ? git(repo,["diff","--name-only","--no-renames","-z",base,sourceSha])?.split("\0").filter(Boolean) : null;
  const equivalent=Array.isArray(paths)&&isTestOnlyDelta(paths);
  return {sourceSha,sourceTree,baselineSha:baseline.merged_sha,baselineTree:baseline.tree,checkedBase:base,
    sourceRelation:equivalent ? (base===baseline.merged_sha ? "exact-product-test-only-delta" : "local-replay-equivalent-tree") : "unproven-or-product-changed",
    productEquivalent:equivalent, nonTestChanges:paths?.filter((p)=>!isTestOnlyDelta([p]))??null,
    // Official release artifacts and all Case-specific passing evidence remain separate gates.
    releaseVerified:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const r=sourceIdentity(root,process.env.GE_E2E_LOCAL_EQUIVALENT??null);console.log(JSON.stringify(r,null,2));if(!r.productEquivalent)process.exitCode=1;
}
