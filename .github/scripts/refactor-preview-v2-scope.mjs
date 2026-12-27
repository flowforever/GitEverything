import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertScope, ID, NAME, BIN } from "./refactor-preview-config.mjs";

const manifestPath = new URL("./refactor-preview-v2-scope.json",import.meta.url);
const manifest = JSON.parse(readFileSync(manifestPath,"utf8"));
const packaging = [
  ".github/scripts/refactor-preview-artifact.mjs",
  ".github/scripts/refactor-preview-v2-scope.json",
  ".github/scripts/refactor-preview-v2-scope.mjs",
  ".github/scripts/refactor-preview-v2-scope.test.mjs",
  ".github/scripts/refactor-preview-v2.md",
  ".github/workflows/push-preview.yml",
];
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sorted = (items) => [...items].sort();
const git = (...args) => {
  const r=spawnSync("git",args,{maxBuffer:32*1024*1024});
  assert.equal(r.status,0, "Exact Git source verification failed");
  return r.stdout;
};
export function verifySelection({head,parent,parentTree,changed,blob,dirty}, scope=manifest) {
  assert.match(head,/^[a-f0-9]{40}$/);
  assert.equal(parent,scope.base);
  assert.equal(parentTree,scope.baseTree);
  assert.equal(dirty,false,"Expected exact committed source");
  assert.deepEqual(sorted(changed),sorted([...Object.keys(scope.files),...packaging]),"Unexpected or missing changed paths");
  for (const [path,hash] of Object.entries(scope.files)) {
    assert.match(hash,/^[a-f0-9]{64}$/);
    assert.equal(sha256(blob(path)),hash,`Reviewed source bytes changed: ${path}`);
  }
}
function verify(env) {
  assertScope(env);
  const head=git("rev-parse","HEAD").toString().trim();
  assert.equal(head,env.GITHUB_SHA);
  assert.ok(["Linux","Windows"].includes(env.RUNNER_OS),"Only Linux/Windows v2 preview permitted");
  verifySelection({
    head,parent:git("rev-parse","HEAD^").toString().trim(),
    parentTree:git("rev-parse","HEAD^^{tree}").toString().trim(),
    changed:git("diff","--name-only","HEAD^","HEAD").toString().trim().split("\n"),
    blob:(path)=>git("show",`HEAD:${path}`),
    dirty:git("diff","--name-only","HEAD").length!==0,
  });
}
function annotation(meta,env) {
  assert.equal(meta.commit,env.GITHUB_SHA);
  assert.equal(meta.identifier,ID);
  assert.equal(meta.productName,NAME);
  assert.equal(meta.binary,BIN);
  assert.equal(meta.channel,"refactor-preview");
  assert.equal(meta.updaterEnabled,false);
  assert.equal(meta.externalRegistrationsEnabled,false);
  assert.equal(meta.stableRelease,false);
  assert.equal(meta.signing,"unsigned");
  assert.equal(meta.packageEvidence.workerExecutableAbsent,true);
  return {...meta,productScope:{
    kind:"declarative-source-review-v2",
    reviewedUpstream:manifest.upstream,
    reviewedUpstreamTree:manifest.upstreamTree,
    sourceSelectionSha256:sha256(Buffer.from(JSON.stringify(manifest))),
    reviewedPathCount:Object.keys(manifest.files).length,
    remoteDeclarativeAcquisition:true,
    existingProviderTransportUnchanged:true,
    executablePluginActivation:false,
    workerIncluded:false,
    packageCoexistenceVerified:false,
  }};
}
export { annotation, packaging };
if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  if(process.argv[2]==="verify") verify(process.env);
  else if(process.argv[2]==="annotate"){
    // Revalidate exact committed source after the installer step as well.
    verify(process.env);
    const path=join(process.env.RUNNER_TEMP,"gitdesktop-preview-build.json");
    writeFileSync(path,JSON.stringify(annotation(JSON.parse(readFileSync(path,"utf8")),process.env),null,2)+"\n");
  } else throw new Error("Expected verify or annotate");
}
