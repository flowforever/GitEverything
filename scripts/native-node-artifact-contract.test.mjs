import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {decodeArtifactText,decodeOpenedArtifact,artifactSourcePath} from "../src/features/project-tools/native-project-artifact-contract.ts";
const src=(p)=>readFileSync(new URL(p,import.meta.url),"utf8");
const owner=src("../src-tauri/src/extensions/broker/project_context/native_issuer.rs");
const artifact=src("../src-tauri/src/extensions/broker/project_context/native_issuer/artifact.rs");
const zip=src("../src-tauri/src/extensions/broker/project_context/native_issuer/artifact/zip.rs");
const app=src("../src-tauri/src/lib.rs");
const activation={registrationId:"00000000-0000-0000-0000-000000000001",worktreeId:"00000000-0000-0000-0000-000000000002",leaseId:"00000000-0000-0000-0000-000000000003",repoPath:"/fixture"};
const request={revision:"00000000-0000-0000-0000-000000000004",issuerPath:"src/main.ts",issuerDigest:"a".repeat(64),
manifestPath:"package.json",manifestDigest:"b".repeat(64),lockPath:"package-lock.json",lockDigest:"c".repeat(64),packageName:"demo",locator:"node_modules/demo",version:"1.0.0"};
const identity={checkoutId:activation.registrationId,worktreeId:activation.worktreeId,generation:activation.leaseId,revision:request.revision,locator:request.locator,artifactDigest:"d".repeat(64)};
const opened={grantId:"00000000-0000-0000-0000-000000000005",identity,manager:"npm",name:"demo",version:"1.0.0",files:["package.json","index.js","index.js.map"]};
test("exact native artifact identity and allowed members only",()=>{
  assert.deepEqual(decodeOpenedArtifact(opened,activation,request),opened);
  assert.equal(decodeOpenedArtifact({...opened,identity:{...identity,revision:"old"}},activation,request),null);
  assert.equal(decodeOpenedArtifact({...opened,version:"2.0.0"},activation,request),null);
  assert.equal(decodeOpenedArtifact({...opened,files:["package.json","../secret.ts"]},activation,request),null);
  assert.equal(decodeOpenedArtifact({...opened,files:["package.json","package.json"]},activation,request),null);
  for (const p of ["/secret.ts","../file.ts","node_modules/x/index.js",".env","x\\y.ts","x%2f.ts"]) assert.equal(artifactSourcePath(p),false);
  const text={identity,path:"index.js",digest:"e".repeat(64),text:"export const x=1"};
  assert.deepEqual(decodeArtifactText(text,activation,opened,"index.js"),text);
  assert.equal(decodeArtifactText({...text,identity:{...identity,artifactDigest:"f".repeat(64)}},activation,opened,"index.js"),null);
  assert.equal(decodeArtifactText(text,activation,opened,"index.js.map"),null);
});
test("native exact active observation, owned grant and explicit external picker",()=>{
  for(const command of ["open_artifact","read_artifact","close_artifact"]){
    assert.match(app,new RegExp("native_issuer::project_tools_"+command+","));
  }
  for(const pattern of [/artifact_current\(/,/lease.verify_current\(epoch\)/,/require_registered\(/,/Candidate::prepare\(/,/candidate.requires_consent\(/,/candidate.matches_path\(/,/pick_file\(/,/pick_folder\(/,/candidate.summary\(/,/show\(move\|approved\|/,/publish_artifact\(/,/state.artifacts.clear\(\)/,/state.artifacts.len\(\)>=4/]) assert.match(owner,pattern);
  assert.match(artifact,/requires_consent&&!external.as_ref\(\).is_some_and/);
  assert.match(artifact,/evidence\(root,&self.request,deadline,live\)\?!=self.evidence/);
});
test("native independently checks npm/pnpm/PnP metadata and no loader execution",()=>{
  for(const pattern of [/fn nearest\(/,/fn npm\(/,/fn pnpm\(/,/fn pnp\(/,/loc!=request.locator/,/source.digest!=request.issuer_digest/,/manifest.digest!=request.manifest_digest/,/lock.digest!=request.lock_digest/,/declared\(importer_row/,/pnpm installed package link/,/PnP ZIP member prefix mismatch/,/read_relative\(root,&join\(lock_dir,"yarn.lock"\)/,/package_manifest\(/]) assert.match(artifact,pattern);
  assert.doesNotMatch(artifact,/std::process|Command::new|tokio::process|\.spawn\(/);
  assert.match(artifact,/collector::open_regular/);
  assert.match(artifact,/tree.files.get\(path\)!=Some\(&stamp\)/);
  assert.match(artifact,/ArtifactData::Archive/);
});
test("ZIP member verification is bounded and memory-only",()=>{
  for(const pattern of [/MAX_ENTRIES/,/MAX_FILE/,/unsafe or duplicate ZIP member/,/entry.flags&!/,/DeflateDecoder::new/,/output.len\(\)\+n>entry.size/,/decoder.total_in\(\)/,/crc32\(&output\)/]) assert.match(zip,pattern);
  assert.doesNotMatch(zip,/std::fs|OpenOptions|Command::new/);
});


test("hardlinks admitted only for explicitly approved exact pnpm folder",()=>{
  const collector=src("../src-tauri/src/extensions/broker/project_manifest_snapshot.rs");
  assert.match(collector,/stamp_policy\(file,regular,false\)/);
  assert.match(collector,/stamp_approved_pnpm_file\(file:&File\).*stamp_policy\(file,true,true\)/);
  assert.match(collector,/!allow_hardlinks&&meta.nlink\(\)!=1/);
  assert.match(collector,/!allow_hardlinks&&links.nNumberOfLinks!=1/);
  assert.match(artifact,/self.external\(root\)\|\|self.evidence.provider=="pnpm"/);
  assert.match(artifact,/approved_pnpm=self.evidence.provider=="pnpm"&&external.as_ref\(\).is_some_and/);
  assert.match(artifact,/if approved_pnpm\{collector::stamp_approved_pnpm_file\(file\)\}else\{collector::stamp\(file,true\)\}/);
  assert.match(artifact,/read_relative_policy\(package,path,SOURCE_MAX,\*approved_pnpm/);
  assert.match(artifact,/tree.files.get\(path\)!=Some\(&stamp\)/);
});


test("pnpm peer variants require exact installed metadata, lock edge and computed actual symlink target",()=>{
  const layout=src("../src-tauri/src/extensions/broker/project_context/native_issuer/artifact/pnpm_layout.rs");
  for(const pattern of [/fn peer_install_proof/,/node_modules\/\.modules\.yaml/,/layoutVersion/,/nodeLinker/,/virtualStoreDirMaxLength/,/store_held.path\(\).join\("lock.yaml"\)/,/pnpm_edge\(&installed/,/pnpm_snapshot\(&installed/,/pnpm_layout::filename\(&request.locator/,/pnpm_installed:Option<PnpmInstalledProof>/,/!same_path\(&target,&proof.expected\)/]) assert.match(artifact,pattern);
  assert.match(layout,/HashFormat::V9=>base32\(&md5/);
  assert.match(layout,/HashFormat::V10=>sha\(encoded.as_bytes\(\)\)\[\.\.32\]/);
  assert.match(layout,/"11" if v=="11.25.0"/);
  assert.match(layout,/!valid_ref\("1.2.3\(patch_hash=abcd\)"/);
});
