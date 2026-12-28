// A test-only commit and the immutable signed-app source may have different
// Git SHAs. Only an exact baseline tree plus a reviewed test-only delta can
// associate the run with that baseline. Merely matching a version is not proof.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAFE = [
  /^test\/e2e\//, /^src\/test\//, /^test\/(?:apple-review-browser|apple-repo-browser|desktop-layout-browser|modal-layout-browser)\//,
  /^docs\/quality\//, /^\.github\/workflows\/e2e-[a-z-]+\.yml$/,
  /^scripts\/(?:audit-e2e-schedule|check-e2e-catalog|check-e2e-pr-scope|e2e-[a-z-]+|run-e2e-[a-z-]+)(?:\.test)?\.(?:mjs|sh|py|ps1)$/
];
export const isTestOnlyDelta = (paths) => paths.every((p) => SAFE.some((r) => r.test(p)));
// This single, immutable preview workflow delta only changes the routing of
// historical proof-only builds. It is verified by exact Git BLOB bytes and
// regular-file mode, never by trusting the workflow pathname or worktree.
// The generic isTestOnlyDelta(paths) API must continue to refuse this path.
const PREVIEW_WORKFLOW = ".github/workflows/push-preview.yml";
const ORIGINAL_PREVIEW_SHA256 = "6933248d812880f49ad7fa8ebbbd5f51ab69709c706783dcb1ff84656d806436";
const HISTORICAL_ROUTING_SHA256 = "901631c2e1ef594cdd0faf937f00ba5d74961ed750d2d3f0850955d874e4e580";
export function isReviewedPreviewWorkflowDelta(before, after) {
  return before?.mode === "100644" && before?.type === "blob" &&
    before?.sha256 === ORIGINAL_PREVIEW_SHA256 &&
    after?.mode === "100644" && after?.type === "blob" &&
    after?.sha256 === HISTORICAL_ROUTING_SHA256;
}
export function readPreviewWorkflowBlob(repo, ref) {
  if (!/^[a-f0-9]{40}$/.test(ref ?? "")) return null;
  const tree=spawnSync("git",["ls-tree","-z",ref,"--",PREVIEW_WORKFLOW],{cwd:repo,encoding:"utf8",maxBuffer:1024*1024});
  if(tree.status!==0) return null;
  const match=/^(100644) (blob) ([a-f0-9]{40})\t\.github\/workflows\/push-preview\.yml\0$/.exec(tree.stdout);
  if(!match) return null;
  const blob=spawnSync("git",["cat-file","blob",match[3]],{cwd:repo,maxBuffer:1024*1024});
  if(blob.status!==0 || !Buffer.isBuffer(blob.stdout)) return null;
  return {mode:match[1],type:match[2],sha256:createHash("sha256").update(blob.stdout).digest("hex")};
}
// A single reviewed Vitest harness exercises the real usePush gate against
// synthetic Tauri IPC and local temporary Git. Its exact reasoned scanner
// test roster entry changes no application/route code. Do not broaden SAFE.
const PUBLISH_HOLD_TEST = "scripts/publish-hold-routes.test.mjs";
const ORIGINAL_HOLD_TEST_SHA256 = "8c4e03b677343208d2e3df3886963de99164320541edda65f820b2bcdb156f95";
const REVIEWED_HOLD_TEST_SHA256 = "540a04689efc8a27223f6c0b91515e2c99f5e96f1a595ad65c1d3db24ae2c3d4";
export function isReviewedPublishHoldTestDelta(before, after) {
  return before?.mode === "100644" && before?.type === "blob" &&
    before?.sha256 === ORIGINAL_HOLD_TEST_SHA256 &&
    after?.mode === "100644" && after?.type === "blob" &&
    after?.sha256 === REVIEWED_HOLD_TEST_SHA256;
}
export function readPublishHoldTestBlob(repo, ref) {
  if (!/^[a-f0-9]{40}$/.test(ref ?? "")) return null;
  const tree=spawnSync("git",["ls-tree","-z",ref,"--",PUBLISH_HOLD_TEST],{cwd:repo,encoding:"utf8",maxBuffer:1024*1024});
  if(tree.status!==0) return null;
  const match=/^(100644) (blob) ([a-f0-9]{40})\tscripts\/publish-hold-routes\.test\.mjs\0$/.exec(tree.stdout);
  if(!match) return null;
  const blob=spawnSync("git",["cat-file","blob",match[3]],{cwd:repo,maxBuffer:1024*1024});
  if(blob.status!==0 || !Buffer.isBuffer(blob.stdout)) return null;
  return {mode:match[1],type:match[2],sha256:createHash("sha256").update(blob.stdout).digest("hex")};
}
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
  const reviewedPreview=Array.isArray(paths)&&paths.includes(PREVIEW_WORKFLOW)&&
    isReviewedPreviewWorkflowDelta(readPreviewWorkflowBlob(repo,base),readPreviewWorkflowBlob(repo,sourceSha));
  const reviewedHoldTest=Array.isArray(paths)&&paths.includes(PUBLISH_HOLD_TEST)&&
    isReviewedPublishHoldTestDelta(readPublishHoldTestBlob(repo,base),readPublishHoldTestBlob(repo,sourceSha));
  const nonTestChanges=paths?.filter(p=>!isTestOnlyDelta([p])&&!(p===PREVIEW_WORKFLOW&&reviewedPreview)&&!(p===PUBLISH_HOLD_TEST&&reviewedHoldTest))??null;
  const equivalent=Array.isArray(nonTestChanges)&&nonTestChanges.length===0;
  return {sourceSha,sourceTree,baselineSha:baseline.merged_sha,baselineTree:baseline.tree,checkedBase:base,
    sourceRelation:equivalent ? (base===baseline.merged_sha ? "exact-product-test-only-delta" : "local-replay-equivalent-tree") : "unproven-or-product-changed",
    productEquivalent:equivalent, nonTestChanges,
    // Official release artifacts and all Case-specific passing evidence remain separate gates.
    releaseVerified:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const r=sourceIdentity(root,process.env.GE_E2E_LOCAL_EQUIVALENT??null);console.log(JSON.stringify(r,null,2));if(!r.productEquivalent)process.exitCode=1;
}
