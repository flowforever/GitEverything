// Test-only product-PR delivery. Never grants stable signing trust or admission.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, globSync, lstatSync, mkdirSync, readFileSync, realpathSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { configFor } from "../.github/scripts/fork-stable-release.mjs";
import { sourceIdentity } from "./e2e-source-identity.mjs";
import { installers, validateReleasePins, validateBuild, fetchAsset } from "./e2e-packaged-download.mjs";
const SHA=/^[0-9a-f]{40}$/;
const D=/^[0-9a-f]{64}$/;
const repo="flowforever/GitEverything";
const stableKeyPath="docs/quality/baseline/evidence/historical-signature-proof-015110-015111/fork-public-key.b64";
const platformNames={linux:"Linux",windows:"Windows",macos:"macOS"};
const globs={linux:"src-tauri/target/release/bundle/appimage/*.AppImage",windows:"src-tauri/target/release/bundle/nsis/*.exe",macos:"src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg"};
const oldVersion="0.15.111", candidateVersion="0.15.112", oldSourceSha="12e765ef63790bd41900bcd0164e088ae2a8b520", oldSourceTree="bdaa0a50a89c8b4f76e02c0655bef056438c1043";
// Exact reviewed public stable receipt, not mutable candidate-supplied trust.
const PINNED={
  [stableKeyPath]:"804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91",
  "test/e2e/packaged/releases.json":"7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7",
  "docs/quality/baseline/manifest.json":"3e3d30519c616a68e8af5a5a6d49159faa900432b629ca7c4e1b823188471a8f",
};
function pinned(file) {
  const blob=execFileSync("git",["show","HEAD:"+file]);
  assert.equal(createHash("sha256").update(blob).digest("hex"),PINNED[file],"Reviewed stable pair changed; re-review required");
  assert.equal(readFileSync(file,"utf8").replace(/\r\n/g,"\n"),blob.toString("utf8"),"Stable pin working bytes changed");
  return blob.toString("utf8");
}
const json=(file)=>JSON.parse(readFileSync(file,"utf8"));
const write=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2)+"\n",{flag:"wx"});
const git=(...args)=>execFileSync("git",args,{encoding:"utf8"}).trim();
const hash=(file)=>{
  const s=lstatSync(file);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.size>0&&s.size<=200*1024*1024,"Invalid regular package input");
  return {bytes:s.size,sha256:createHash("sha256").update(readFileSync(file)).digest("hex")};
};
// Both routes must be anchored to the independently approved original
// frozen source, not whatever baseline a mutable PR catalog declares.
export function packageSourceMode(env,identity,actualHead,actualTree,actualBaselineTree,trackedClean) {
  assert.equal(env.GITHUB_ACTIONS,"true");
  assert.equal(env.RUNNER_ENVIRONMENT,"github-hosted");
  assert.equal(env.GITHUB_REPOSITORY,repo);
  assert.equal(env.GITHUB_REPOSITORY_ID,"1460836179");
  assert.match(env.GITHUB_JOB,/^packaged-(linux|windows|macos)$/);
  assert.match(env.GITHUB_RUN_ID,/^[1-9]\d*$/);assert.match(env.GITHUB_RUN_ATTEMPT,/^[1-9]\d*$/);
  assert.equal(trackedClean,true);
  assert.match(actualHead,SHA);assert.match(actualTree,SHA);
  assert.equal(actualHead,env.GITHUB_SHA);
  assert.equal(identity.sourceSha,actualHead);assert.equal(identity.sourceTree,actualTree);
  assert.equal(identity.baselineSha,oldSourceSha);assert.equal(identity.baselineTree,oldSourceTree);
  assert.equal(identity.checkedBase,oldSourceSha);assert.equal(actualBaselineTree,oldSourceTree);
  assert.equal(identity.releaseVerified,false);
  assert.ok(Array.isArray(identity.nonTestChanges)&&identity.nonTestChanges.every(p=>typeof p==="string"&&p.length>0));
  if(identity.productEquivalent===true){
    assert.equal(identity.sourceRelation,"exact-product-test-only-delta");
    assert.equal(identity.nonTestChanges.length,0);
    return "frozen";
  }
  assert.equal(identity.productEquivalent,false);
  assert.equal(identity.sourceRelation,"unproven-or-product-changed");
  assert.ok(identity.nonTestChanges.length>0);
  assert.equal(env.GITHUB_EVENT_NAME,"pull_request");
  return "candidate";
}
export function candidateContext(env,event,identity,parents,trackedClean) {
  assert.equal(env.GITHUB_ACTIONS,"true");
  assert.equal(env.RUNNER_ENVIRONMENT,"github-hosted");
  assert.equal(env.GITHUB_REPOSITORY,repo);
  assert.equal(env.GITHUB_REPOSITORY_ID,"1460836179");
  assert.equal(env.GITHUB_EVENT_NAME,"pull_request");
  assert.ok(/^refs\/pull\/[1-9]\d*\/merge$/.test(env.GITHUB_REF??""));
  assert.ok(event.pull_request?.head?.repo?.full_name===repo&&event.pull_request?.base?.repo?.full_name===repo);
  assert.equal(event.pull_request.head.repo.id,1460836179);
  assert.equal(event.pull_request.base.repo.id,1460836179);
  assert.equal(event.pull_request.base.ref,"master");
  assert.equal(env.GITHUB_REF,`refs/pull/${event.number}/merge`);
  assert.equal(identity.sourceSha,env.GITHUB_SHA);
  assert.match(identity.sourceSha,SHA);assert.match(identity.sourceTree,SHA);
  assert.equal(identity.productEquivalent,false);
  assert.ok(Array.isArray(identity.nonTestChanges)&&identity.nonTestChanges.length>0);
  assert.equal(identity.releaseVerified,false);
  assert.deepEqual(parents,[event.pull_request.base.sha,event.pull_request.head.sha]);
  for(const p of parents) assert.match(p,SHA);
  assert.equal(trackedClean,true);
  assert.match(env.GITHUB_JOB,/^packaged-(linux|windows|macos)$/);
  assert.match(env.GITHUB_RUN_ID,/^[1-9]\d*$/);assert.match(env.GITHUB_RUN_ATTEMPT,/^[1-9]\d*$/);
  return {schemaVersion:1,sourceSha:identity.sourceSha,sourceTree:identity.sourceTree,baseSha:parents[0],headSha:parents[1],prNumber:event.number,job:env.GITHUB_JOB,runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,oldVersion,oldSourceSha,oldReleaseTag:"fork-v"+oldVersion,candidateVersion,channel:"unpublished-disposable-pr-candidate",releaseVerified:false,stableUpdaterContinuity:false,caseAdmitted:false};
}
function current() {
  const identity=sourceIdentity();
  const clean=git("status","--porcelain","--untracked-files=no")==="";
  const mode=packageSourceMode(process.env,identity,git("rev-parse","HEAD"),git("rev-parse","HEAD^{tree}"),git("rev-parse",oldSourceSha+"^{tree}"),clean);
  // Verify reviewed published key and pins before either frozen or candidate
  // route, so changes to catalog/pins cannot route a product PR onto old bytes.
  for(const file of Object.keys(PINNED))pinned(file);
  if(mode==="frozen")return {identity,mode};
  const event=json(process.env.GITHUB_EVENT_PATH);
  const ctx=candidateContext(process.env,event,identity,git("show","-s","--format=%P","HEAD").split(" "),clean);
  return {identity,mode,ctx,event};
}
export function canonicalRunnerChild(dir,runnerTemp,exists) {
  assert.ok(path.isAbsolute(dir)&&path.isAbsolute(runnerTemp));
  assert.ok(typeof exists==="boolean");
  const parent=realpathSync(runnerTemp),full=path.resolve(dir);
  // Accept a legitimate runner lexical alias (macOS /var -> /private/var),
  // but require the exact direct canonical parent; never follow a child link.
  assert.ok(lstatSync(parent).isDirectory()&&!lstatSync(parent).isSymbolicLink());
  assert.equal(realpathSync(path.dirname(full)),parent);
  const target=path.join(parent,path.basename(full));
  if(exists){
    const stat=lstatSync(target);
    assert.ok(stat.isDirectory()&&!stat.isSymbolicLink());
    assert.equal(realpathSync(target),target);
  }else{
    assert.throws(()=>lstatSync(target),{code:"ENOENT"});
  }
  return target;
}
function rootDir(dir,exists){return canonicalRunnerChild(dir,process.env.RUNNER_TEMP,exists);}
function key(file){hash(file);const k=readFileSync(file,"utf8").trim();assert.equal(k,Buffer.from(k,"base64").toString("base64"));return k;}
export function candidateConfig(slot,pubkey,stableKey) {
  assert.ok(Object.hasOwn(platformNames,slot));assert.notEqual(pubkey,stableKey);
  const cfg=configFor(candidateVersion,pubkey,slot);
  cfg.plugins.updater.endpoints=["https://127.0.0.1:18443/latest.json"];
  return cfg;
}
function verifySig(file,version,pubkey) {
  execFileSync("cargo",["run","--locked","--quiet","--manifest-path",".github/test-fixtures/preview-signature/Cargo.toml","--","verify",file,file+".sig",version],{
    stdio:"inherit",env:{...process.env,GITDESKTOP_PREVIEW_UPDATER_PUBKEY:pubkey}
  });
}
function requireCandidate(slot) {
  assert.equal(platformNames[slot],process.env.RUNNER_OS);
  const r=current();assert.equal(r.mode,"candidate");assert.equal(r.ctx.job,"packaged-"+slot);return r.ctx;
}
function prep(slot,dir) {
  const ctx=requireCandidate(slot);const build=rootDir(dir,true);
  assert.deepEqual(readdirSync(build).sort(),["candidate.key","candidate.key.pub"]);
  const pubkey=key(path.join(build,"candidate.key.pub"));
  const stableKey=pinned(stableKeyPath).trim();
  const cfg=candidateConfig(slot,pubkey,stableKey);
  write(path.join(build,"config.json"),cfg);
  write(path.join(build,"source.json"),{...ctx,platform:slot,configDigest:hash(path.join(build,"config.json")).sha256});
}
export function pairManifest(ctx,slot,oldAsset,candidateAsset,signing) {
  assert.ok(Object.hasOwn(platformNames,slot));assert.equal(ctx.job,"packaged-"+slot);
  for(const item of [oldAsset,candidateAsset]){
    assert.equal(item.name,installers[slot]);assert.match(item.sha256,D);assert.match(item.signatureSha256,D);assert.ok(Number.isSafeInteger(item.bytes)&&item.bytes>0);}
  assert.notEqual(oldAsset.sha256,candidateAsset.sha256);
  assert.equal(signing.oldStableSignatureVerified,true);assert.equal(signing.ephemeralCandidateSignatureVerified,true);
  assert.match(signing.candidatePublicKeySha256,D);assert.match(signing.candidateConfigSha256,D);
  return {...ctx,platform:slot,oldAsset,candidateAsset,signing};
}
// For new disposable Mac builds, require the exact same-job direct DMG
// receipt in addition to the existing signature/source/config checks. Existing
// retained candidate installers use their own reviewed predecessor route.
export function verifyMacDmgReceipt(receipt,ctx,sourceReceiptSha256,configSha256,dmg) {
  assert.deepEqual(receipt,{
    schemaVersion:1,scope:"disposable-pr-candidate-dmg-no-stable-layout-claim",
    recipe:"one-signed-tauri-app-direct-read-only-dmg-v1",
    sourceSha:ctx.sourceSha,runId:ctx.runId,attempt:ctx.attempt,
    sourceReceiptSha256,configSha256,appTreeSha256:receipt.appTreeSha256,
    dmgSha256:dmg.sha256,dmgBytes:dmg.bytes,appBuildReusedWithinJob:true,
    mountedAppVerified:true,ownedMountDetached:true,releaseVerified:false,caseAdmitted:false
  });
  for(const digest of [receipt.appTreeSha256,sourceReceiptSha256,configSha256,dmg.sha256])assert.match(digest,D);
  assert.ok(Number.isSafeInteger(dmg.bytes)&&dmg.bytes>0);
}
async function seal(slot,dir) {
  const ctx=requireCandidate(slot),build=rootDir(dir,true),pkg=rootDir(process.env.GE_PACKAGED_DIR,false);
  const source=json(path.join(build,"source.json"));
  const configFile=path.join(build,"config.json"),cfg=json(configFile);
  assert.deepEqual(source,{...ctx,platform:slot,configDigest:hash(configFile).sha256});
  const pubkey=key(path.join(build,"candidate.key.pub")),stableKey=pinned(stableKeyPath).trim();
  assert.deepEqual(cfg,candidateConfig(slot,pubkey,stableKey));
  // Key must already be destroyed; only the exact public half survives.
  assert.ok(!readdirSync(build).includes("candidate.key"));
  const [asset,...extra]=globSync(globs[slot]);assert.ok(asset&&extra.length===0,"Exactly one candidate installer required");
  if(slot==="macos"){
    const evidence=rootDir(process.env.GE_E2E_OUTPUT_DIR,true);
    const receiptFile=path.join(evidence,"mac-candidate-dmg-receipt.json");
    hash(receiptFile);
    verifyMacDmgReceipt(json(receiptFile),ctx,hash(path.join(build,"source.json")).sha256,hash(configFile).sha256,hash(asset));
  }
  const pins=JSON.parse(pinned("test/e2e/packaged/releases.json"));
  validateReleasePins(pins,JSON.parse(pinned("docs/quality/baseline/manifest.json")));
  assert.equal(pins.baseline.version,oldVersion);assert.equal(pins.baseline.commit,oldSourceSha);
  mkdirSync(pkg);assert.equal(rootDir(pkg,true),pkg);const oldDir=path.join(pkg,oldVersion),newDir=path.join(pkg,candidateVersion);
  mkdirSync(oldDir);mkdirSync(newDir);
  const name=installers[slot];
  for(const a of pins.baseline.assets.filter(a=>["BUILD.json","fork-stable.json",name,name+".sig"].includes(a.name))){
    await fetchAsset(pins.baseline,a,path.join(oldDir,a.name));
  }
  validateBuild(json(path.join(oldDir,"BUILD.json")),pins.baseline);
  const old=path.join(oldDir,name),candidate=path.join(newDir,name);
  for(const suffix of ["",".sig"]){hash(asset+suffix);copyFileSync(asset+suffix,candidate+suffix);}
  verifySig(old,oldVersion,stableKey);
  verifySig(candidate,candidateVersion,pubkey);
  const mk=(p)=>({name,...hash(p),signatureSha256:hash(p+".sig").sha256});
  const pair=pairManifest(ctx,slot,mk(old),mk(candidate),{oldStableSignatureVerified:true,ephemeralCandidateSignatureVerified:true,candidatePublicKeySha256:hash(path.join(build,"candidate.key.pub")).sha256,candidateConfigSha256:hash(configFile).sha256});
  write(path.join(pkg,"pr-candidate-pair.json"),pair);
  const evidence=rootDir(process.env.GE_E2E_OUTPUT_DIR,true);
  copyFileSync(path.join(pkg,"pr-candidate-pair.json"),path.join(evidence,"pr-candidate-pair.json"));
  copyFileSync(path.join(build,"candidate.key.pub"),path.join(evidence,"candidate-public-key.b64"));
  copyFileSync(configFile,path.join(evidence,"candidate-config.json"));
  copyFileSync(candidate+".sig",path.join(evidence,"candidate-installer.sig"));
  // Retain immutable candidate bytes for separate exact future replay audit.
  // This is not a current stable release and contains no private signing key.
  const archive=path.join(build,"sealed-candidate");
  mkdirSync(archive);
  for(const file of [candidate,candidate+".sig",path.join(pkg,"pr-candidate-pair.json"),path.join(build,"candidate.key.pub"),configFile,path.join(build,"source.json")]) {
    copyFileSync(file,path.join(archive,path.basename(file)));
  }
  const {appendFileSync}=await import("node:fs");
  appendFileSync(process.env.GITHUB_OUTPUT,`sealed_directory=${archive}\n`);
}
// Explicit one-time route for the reviewed #355 repair. A missing pin is
// always fresh; an invalid selected pin fails closed, never rebuilds silently.
const REUSE_PINS="test/e2e/packaged/pr-candidate-reuse.json";
const REUSE_PINS_362="test/e2e/packaged/pr362-candidate-reuse.json";
const POST362_BASE="a3561f64e70c341bf88a2aac978aeb42d7605a43",POST362_BRANCH="test/e2e-historical-ten-additional-layers",POST362_PINS="test/e2e/packaged/post362-evidence-reuse.json";
export function post362Selected(ctx,event=null) {
  const pr=event?.pull_request;
  if(pr?.head?.ref!==POST362_BRANCH)return false;
  assert.equal(ctx.baseSha,POST362_BASE,"wrong exact post362 evidence base");
  assert.equal(pr.base.sha,POST362_BASE);assert.equal(pr.base.ref,"master");assert.equal(pr.head.sha,ctx.headSha);
  assert.equal(ctx.prNumber,event.number);assert.ok(Number.isSafeInteger(event.number)&&event.number>362);
  for(const side of [pr.base,pr.head]){assert.equal(side.repo.id,1460836179);assert.equal(side.repo.full_name,repo);}
  return true;
}
const POST363_BASE="fbfb7e081b4f180fd20bb7cbbcc634606b1d193e",POST363_BRANCH="test/e2e-historical-diagnostics-restart-maintenance",POST363_PINS="test/e2e/packaged/post363-evidence-reuse.json";
export function post363Selected(ctx,event=null) {
  const pr=event?.pull_request;
  if(pr?.head?.ref!==POST363_BRANCH)return false;
  assert.equal(ctx.baseSha,POST363_BASE,"wrong exact post363 evidence base");
  assert.equal(pr.base.sha,POST363_BASE);assert.equal(pr.base.ref,"master");assert.equal(pr.head.sha,ctx.headSha);
  assert.equal(ctx.prNumber,event.number);assert.ok(Number.isSafeInteger(event.number)&&event.number>363);
  for(const side of [pr.base,pr.head]){assert.equal(side.repo.id,1460836179);assert.equal(side.repo.full_name,repo);}
  return true;
}
const POST365_BASE="a005f610b14ff1d3afe0f501bdf67b56d5bc3951",POST365_BRANCH="test/e2e-current-mr-wt-diff-maintenance",POST365_PINS="test/e2e/packaged/post365-evidence-reuse.json";
const POST365_POLICY="post365-exact-current-test-maintenance-package-reuse";
const POST365_SOURCE={sourceSha:"dd4289fac3b111c38632e111d16d74f0f466e07e",sourceTree:"67909d9214391424c2f5fffd7ec6cc2a0d32262c",baseSha:"f47453c72a499c6abba8c74979ade7cf51e90cc8",headSha:"8b3dd0e84426b51929d914abd39e8bdbdba8d50a",prNumber:365,runId:"52312487471",attempt:"1"};
// Exact #365 successful consumer receipts, independently replayed against raw archive bytes.
const POST365_RECEIPTS={
  "linux": {
    "producerJobId": 161786301765,
    "artifact": {
      "artifactId": 18057457526,
      "name": "unpublished-pr-candidate-linux-52312487471-attempt-1",
      "metadataSize": 105630909,
      "sha256": "fde12e3e14c82446a7e248f1b61939898aa93160f2399ad30ea0a122270a0305"
    },
    "consumer": {
      "artifactId": 18058670829,
      "name": "e2e-packaged-linux-52312487471-attempt-1",
      "metadataSize": 905172,
      "sha256": "6d370315aac4d3e6f251df7ec350ae510933ae0484758138eac15ade5ac30891"
    },
    "checks": 3,
    "priorPairSha256": "dee26dbde0d41e7d8c9acc483afce20637db23976d91abbed071c92d519af008",
    "candidateAsset": {
      "name": "GitDesktop-Flowforever-linux-x86_64.AppImage",
      "bytes": 106306040,
      "sha256": "e782dc6be50a31ba26f6eeb4d7afe6c17462fde8b219efd172cc7ec4203093b7",
      "signatureSha256": "1493387a472a238225608343bf0e4962291a7f35b42cccb7d13f8305cc0125e4"
    },
    "oldAsset": {
      "name": "GitDesktop-Flowforever-linux-x86_64.AppImage",
      "bytes": 106289656,
      "sha256": "cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2",
      "signatureSha256": "cf6850fb560314c9fff2af8b94bf66f33938469fb6746c2b171c5f8a7c4b0f0f"
    },
    "signing": {
      "oldStableSignatureVerified": true,
      "ephemeralCandidateSignatureVerified": true,
      "candidatePublicKeySha256": "52ef6158fce5263373fd8584686c38b077069e09ab63297ee886ab7dc15e9879",
      "candidateConfigSha256": "9cd5b731be4c438799eb8f09794948df57da7b565b6188dacf9996949e4cbc59"
    }
  },
  "windows": {
    "producerJobId": 161786301376,
    "artifact": {
      "artifactId": 18058042962,
      "name": "unpublished-pr-candidate-windows-52312487471-attempt-1",
      "metadataSize": 20643267,
      "sha256": "39233fc9d0c64e2ae7447074ce9d2a277bd6be3665e76831a1542e70c76cc5a5"
    },
    "consumer": {
      "artifactId": 18057629043,
      "name": "e2e-packaged-windows-52312487471-attempt-1",
      "metadataSize": 131433,
      "sha256": "777dd4eca97b7e36e3d7d0826756f44c5b58d05c446ff77dfdca4ac509633c5d"
    },
    "checks": 5,
    "priorPairSha256": "6d179b0572bd4174d20d8fb62d31b47233508c913fce88e6c88fc18859db4b42",
    "candidateAsset": {
      "name": "GitDesktop-Flowforever-windows-x86_64.exe",
      "bytes": 20653187,
      "sha256": "a095bf7e6e9bfcc2ff794808b706de090201ce15951497ddf20dc4ed549b9ec5",
      "signatureSha256": "175e05b85bc0c695353e1756ec93c72594e2aed93d8ffaee8e9cdf11f0d5533f"
    },
    "oldAsset": {
      "name": "GitDesktop-Flowforever-windows-x86_64.exe",
      "bytes": 20805855,
      "sha256": "c2a39084d1592c0a514ec2c2b710b895c1e2caebdc625547d8ee2e2bde3325ea",
      "signatureSha256": "9b1d66612625faa2424b065d4bb4cfe8ede7c10f086f4fc18dedf4a4c2608719"
    },
    "signing": {
      "oldStableSignatureVerified": true,
      "ephemeralCandidateSignatureVerified": true,
      "candidatePublicKeySha256": "502a969aeccd5aa15e63cb6af836b8151c1b42dbfeed30781513d3d45060ee72",
      "candidateConfigSha256": "95a50a4dc3a8e58bab64e6445275f68e98ca3996c1e957402181f3e0cc2ed2df"
    }
  },
  "macos": {
    "producerJobId": 161786301664,
    "artifact": {
      "artifactId": 18063695826,
      "name": "unpublished-pr-candidate-macos-52312487471-attempt-1",
      "metadataSize": 54452350,
      "sha256": "ad74acf334a0f4a03f2a461b4d8c6f238ecd7a3afe7bcb10bd175123434a1590"
    },
    "consumer": {
      "artifactId": 18062222652,
      "name": "e2e-packaged-macos-52312487471-attempt-1",
      "metadataSize": 345721,
      "sha256": "e074b7ec4194f4c467f6917f1e7f3899845ac57fbf17d180625ee6175deeacfd"
    },
    "checks": 3,
    "priorPairSha256": "4c14669f6f5703ad524eb140bfa88978c1507b87f01b3963b5658e20f15dc728",
    "candidateAsset": {
      "name": "GitDesktop-Flowforever-macos-universal.dmg",
      "bytes": 54888635,
      "sha256": "6b02f4444de341b05b233f2d213d4944499f7062ffa304e4696b944043eff3ea",
      "signatureSha256": "64f2938823945c1f83aa492191b5296f28b95acd29af2f5293b833b9972babf4"
    },
    "oldAsset": {
      "name": "GitDesktop-Flowforever-macos-universal.dmg",
      "bytes": 54890104,
      "sha256": "5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83",
      "signatureSha256": "0f3714a9b6b5871f3930148d3800e79395333f583cdd61c6b400c35e6f6d026c"
    },
    "signing": {
      "oldStableSignatureVerified": true,
      "ephemeralCandidateSignatureVerified": true,
      "candidatePublicKeySha256": "15a3deebba4c3746b06e6bf28675a830108ad2a0857a6a7511bbe25376165689",
      "candidateConfigSha256": "32eeb4c6c972eec60922e9955b94a2b05d900fc01a07e84e8e9688c0a895f48e"
    }
  }
};
export function post365Selected(ctx,event=null) {
  const pr=event?.pull_request;
  if(pr?.head?.ref!==POST365_BRANCH)return false;
  assert.equal(ctx.baseSha,POST365_BASE,"wrong exact post365 evidence base");
  assert.equal(pr.base.sha,POST365_BASE);assert.equal(pr.base.ref,"master");assert.equal(pr.head.sha,ctx.headSha);
  assert.equal(ctx.prNumber,event.number);assert.ok(Number.isSafeInteger(event.number)&&event.number>365);
  for(const side of [pr.base,pr.head]){assert.equal(side.repo.id,1460836179);assert.equal(side.repo.full_name,repo);}
  return true;
}
export function verifyPost365Proof(ctx,slot,proof,prior,priorPairSha256) {
  const pin=POST365_RECEIPTS[slot];assert.ok(pin&&ctx.job==="packaged-"+slot);
  assert.equal(ctx.baseSha,POST365_BASE);assert.ok(Number.isSafeInteger(ctx.prNumber)&&ctx.prNumber>365);
  assert.equal(proof.schemaVersion,1);assert.equal(proof.policy,POST365_POLICY);
  assert.equal(proof.producerRunId,Number(POST365_SOURCE.runId));assert.equal(proof.producerAttempt,1);
  assert.equal(proof.producerHeadSha,POST365_SOURCE.headSha);assert.equal(proof.producerSourceSha,POST365_SOURCE.sourceSha);assert.equal(proof.producerSourceTree,POST365_SOURCE.sourceTree);
  assert.equal(proof.producerJobId,pin.producerJobId);assert.deepEqual(proof.artifact,pin.artifact);
  assert.equal(proof.priorPairSha256,pin.priorPairSha256);assert.equal(priorPairSha256,pin.priorPairSha256);
  const source={...POST365_SOURCE,job:ctx.job};
  for(const [k,v] of Object.entries(source))assert.equal(prior[k],v);
  assert.deepEqual(prior.candidateAsset,pin.candidateAsset);assert.deepEqual(prior.oldAsset,pin.oldAsset);assert.deepEqual(prior.signing,pin.signing);
  assert.deepEqual(proof.priorCandidateAsset,pin.candidateAsset);
  assert.deepEqual(proof.priorConsumer,{historicalOnly:true,source,artifact:pin.consumer,checks:pin.checks,originalProducer:pin.artifact,candidateAsset:pin.candidateAsset});
  for(const k of ["caseResultsReused","releaseVerified","stableUpdaterContinuity","caseAdmitted"])assert.equal(proof[k],false);
  for(const k of ["sourceSha","sourceTree","headSha","baseSha","prNumber","job","runId","attempt"])assert.equal(proof.currentSource[k],ctx[k]);
  assert.match(proof.currentSource.inputFingerprint,D);assert.equal(proof.currentSource.inputFingerprint,proof.currentSource.priorInputFingerprint);
}
export function reuseSelected(ctx,event=null) {
  if(post365Selected(ctx,event)){
    const pins=json(POST365_PINS),slot=ctx.job.replace(/^packaged-/,""),pin=POST365_RECEIPTS[slot];
    assert.equal(pins.base,POST365_BASE);assert.equal(pins.branch,POST365_BRANCH);
    assert.ok(pin,"missing exact post365 seal/consumer pin");
    assert.deepEqual(pins.entries[slot],pin.artifact);
    const c=pins.consumers[slot];
    assert.deepEqual({artifactId:c.artifactId,name:c.name,metadataSize:c.metadataSize,sha256:c.sha256},pin.consumer);
    assert.equal(c.checks,pin.checks);
    return true;
  }
  if(post363Selected(ctx,event)){
    const pins=json(POST363_PINS),slot=ctx.job.replace(/^packaged-/,"");assert.equal(pins.base,POST363_BASE);assert.equal(pins.branch,POST363_BRANCH);assert.ok(Object.hasOwn(pins.entries,slot)&&Object.hasOwn(pins.consumers,slot),"missing exact post363 seal/consumer pin");return true;
  }
  if(post362Selected(ctx,event)){
    const pins=json(POST362_PINS),slot=ctx.job.replace(/^packaged-/,"");assert.equal(pins.base,POST362_BASE);assert.equal(pins.branch,POST362_BRANCH);assert.ok(Object.hasOwn(pins.entries,slot)&&Object.hasOwn(pins.consumers,slot),"missing exact post362 seal/consumer pin");return true;
  }
  if(![355,361,362].includes(ctx.prNumber))return false;
  if(ctx.prNumber===362)assert.equal(ctx.baseSha,"e40b43774b5e29bbb8bbe375f2233ae5c8b0d407","wrong exact #362 product base");
  const pins=json(ctx.prNumber===362?REUSE_PINS_362:REUSE_PINS),slot=ctx.job.replace(/^packaged-/,"");
  if(ctx.prNumber===362)assert.ok(Object.hasOwn(pins.entries,slot),"missing exact #362 sealed producer pin");
  if(ctx.prNumber===361){
    assert.equal(ctx.baseSha,"def4cfaa2b3bb49619be2dfc78d7d120d5e56a08","wrong exact #361 product base");
    assert.ok(Object.hasOwn(pins.entries,slot),"missing exact #361 sealed producer pin");
  }
  return Object.hasOwn(pins.entries,slot);
}
async function reuse(slot,dir) {
  const ctx=requireCandidate(slot),event=json(process.env.GITHUB_EVENT_PATH);assert.ok(reuseSelected(ctx,event));
  const stage=rootDir(dir,true),pkg=rootDir(process.env.GE_PACKAGED_DIR,false);
  const name=installers[slot],receipt=path.join(stage,"reuse-provenance.json"),originalPair=path.join(stage,"pr-candidate-pair.json");
  assert.deepEqual(readdirSync(stage).sort(),[name,name+".sig","candidate.key.pub","config.json","source.json","pr-candidate-pair.json","reuse-provenance.json"].sort());
  for(const file of readdirSync(stage))hash(path.join(stage,file));
  const post365=post365Selected(ctx,event),post363=post363Selected(ctx,event),post362=post362Selected(ctx,event),exact362=ctx.prNumber===362||post362||post363;
  const proof=json(receipt),prior=json(originalPair),pins=json(post365?POST365_PINS:exact362?REUSE_PINS_362:REUSE_PINS);
  assert.equal(proof.schemaVersion,1);assert.equal(proof.policy,post365?POST365_POLICY:post363?"post363-exact-evidence-maintenance-package-reuse":post362?"post362-exact-evidence-only-package-reuse":exact362?"pr362-exact-registry-only-package-reuse":"app008-one-time-reviewed-test-only-package-reuse");
  const producer=slot==="windows"&&!exact362&&!post365?pins.windowsProducer:pins;
  assert.equal(proof.producerRunId,producer.run);assert.equal(proof.producerAttempt,producer.attempt);
  assert.equal(proof.producerHeadSha,producer.head);assert.equal(proof.producerSourceSha,producer.source);assert.equal(proof.producerSourceTree,producer.tree);
  assert.deepEqual(proof.artifact,pins.entries[slot]);assert.equal(proof.priorPairSha256,hash(originalPair).sha256);
  assert.equal(proof.caseResultsReused,false);assert.equal(proof.releaseVerified,false);assert.equal(proof.stableUpdaterContinuity,false);assert.equal(proof.caseAdmitted,false);
  const now=proof.currentSource;
  for(const k of ["sourceSha","sourceTree","headSha","baseSha","prNumber","job","runId","attempt"])assert.equal(now[k],ctx[k]);
  assert.match(now.inputFingerprint,D);assert.equal(now.inputFingerprint,now.priorInputFingerprint);
  assert.deepEqual(prior.candidateAsset,proof.priorCandidateAsset);
  if(post365){
    verifyPost365Proof(ctx,slot,proof,prior,hash(originalPair).sha256);
  }else if(ctx.prNumber===361){
    const c=proof.priorConsumer;
    assert.ok(c&&c.historicalOnly===true);
    assert.equal(c.source.sourceSha,"f3d10d67807fa7d07dd10f0da013e18a3325f18f");
    assert.equal(c.source.sourceTree,"fc68d5de619eb22fc9c4d6d5bc1860c8e9fd1d0c");
    assert.equal(c.source.headSha,"2b19ab9c39c0178d31bec7b39fabbc51fdd5656e");
    assert.equal(c.source.runId,"52223607786");
    assert.equal(c.source.job,ctx.job);
    assert.deepEqual(c.originalProducer,proof.artifact);assert.deepEqual(c.candidateAsset,prior.candidateAsset);
  }else if(post363){
    const p=json(POST363_PINS),c=proof.priorConsumer,raw=p.consumers[slot];assert.ok(c&&c.historicalOnly===true);
    assert.equal(c.source.prNumber,363);assert.equal(c.source.sourceSha,p.latestSource);assert.equal(c.source.sourceTree,p.tree);assert.equal(c.source.headSha,p.latestHead);assert.equal(c.source.baseSha,POST362_BASE);assert.equal(c.source.runId,String(p.latestRun));assert.equal(c.source.job,ctx.job);assert.equal(c.source.attempt,"1");
    assert.deepEqual(c.artifact,{artifactId:raw.artifactId,name:raw.name,sha256:raw.sha256,metadataSize:raw.metadataSize});assert.equal(c.checks,raw.checks);assert.deepEqual(c.originalProducer,proof.artifact);assert.deepEqual(c.candidateAsset,prior.candidateAsset);
  }else if(post362){
    const p=json(POST362_PINS),c=proof.priorConsumer,raw=p.consumers[slot];assert.ok(c&&c.historicalOnly===true);
    assert.equal(c.source.prNumber,362);assert.equal(c.source.sourceSha,p.latestSource);assert.equal(c.source.sourceTree,p.tree);assert.equal(c.source.headSha,p.latestHead);assert.equal(c.source.baseSha,producer.base);assert.equal(c.source.runId,String(p.latestRun));assert.equal(c.source.job,ctx.job);assert.equal(c.source.attempt,"1");
    assert.deepEqual(c.artifact,{artifactId:raw.artifactId,name:raw.name,sha256:raw.sha256,metadataSize:raw.metadataSize});assert.equal(c.checks,raw.checks);assert.deepEqual(c.originalProducer,proof.artifact);assert.deepEqual(c.candidateAsset,prior.candidateAsset);
  }else if(exact362){
    const c=proof.priorConsumer,raw=pins.consumers[slot];assert.ok(c&&c.historicalOnly===true);
    assert.equal(c.source.prNumber,362);assert.equal(c.source.sourceSha,producer.source);assert.equal(c.source.sourceTree,producer.tree);assert.equal(c.source.headSha,producer.head);assert.equal(c.source.baseSha,producer.base);assert.equal(c.source.runId,String(producer.run));assert.equal(c.source.job,ctx.job);
    assert.deepEqual(c.artifact,{artifactId:raw.artifactId,name:raw.name,sha256:raw.sha256,metadataSize:raw.metadataSize});assert.equal(c.checks,raw.checks);assert.deepEqual(c.candidateAsset,prior.candidateAsset);
  }else assert.equal(proof.priorConsumer,undefined);
  const configFile=path.join(stage,"config.json"),pubFile=path.join(stage,"candidate.key.pub"),pubkey=key(pubFile),stableKey=pinned(stableKeyPath).trim();
  assert.deepEqual(json(configFile),candidateConfig(slot,pubkey,stableKey));
  assert.equal(hash(configFile).sha256,prior.signing.candidateConfigSha256);assert.equal(hash(pubFile).sha256,prior.signing.candidatePublicKeySha256);
  const released=JSON.parse(pinned("test/e2e/packaged/releases.json"));validateReleasePins(released,JSON.parse(pinned("docs/quality/baseline/manifest.json")));
  assert.equal(released.baseline.version,oldVersion);assert.equal(released.baseline.commit,oldSourceSha);
  mkdirSync(pkg);assert.equal(rootDir(pkg,true),pkg);
  const oldDir=path.join(pkg,oldVersion),newDir=path.join(pkg,candidateVersion);mkdirSync(oldDir);mkdirSync(newDir);
  for(const a of released.baseline.assets.filter(a=>["BUILD.json","fork-stable.json",name,name+".sig"].includes(a.name)))await fetchAsset(released.baseline,a,path.join(oldDir,a.name));
  validateBuild(json(path.join(oldDir,"BUILD.json")),released.baseline);
  const old=path.join(oldDir,name),candidate=path.join(newDir,name);
  for(const suffix of ["",".sig"])copyFileSync(path.join(stage,name+suffix),candidate+suffix);
  // Real detached signature verification again against the original public
  // ephemeral key, not a new key and never the production updater lineage.
  verifySig(old,oldVersion,stableKey);verifySig(candidate,candidateVersion,pubkey);
  const mk=p=>({name,...hash(p),signatureSha256:hash(p+".sig").sha256});
  assert.deepEqual(mk(old),prior.oldAsset);assert.deepEqual(mk(candidate),prior.candidateAsset);
  const pair={...pairManifest(ctx,slot,mk(old),mk(candidate),{oldStableSignatureVerified:true,ephemeralCandidateSignatureVerified:true,candidatePublicKeySha256:hash(pubFile).sha256,candidateConfigSha256:hash(configFile).sha256}),reuse:proof};
  write(path.join(pkg,"pr-candidate-pair.json"),pair);
  const evidence=rootDir(process.env.GE_E2E_OUTPUT_DIR,true);
  for(const [file,label] of [[path.join(pkg,"pr-candidate-pair.json"),"pr-candidate-pair.json"],[originalPair,"prior-producer-pair.json"],[receipt,"reuse-provenance.json"],[pubFile,"candidate-public-key.b64"],[configFile,"candidate-config.json"],[candidate+".sig","candidate-installer.sig"]])copyFileSync(file,path.join(evidence,label));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const [command,slot,dir]=process.argv.slice(2);
  if(command==="route"){
    const r=current();console.log(JSON.stringify(r.identity,null,2));
    assert.match(process.env.GITHUB_OUTPUT??"",/.+/);
    const {appendFileSync}=await import("node:fs");appendFileSync(process.env.GITHUB_OUTPUT,`mode=${r.mode}\nreuse=${r.mode==="candidate"&&reuseSelected(r.ctx,r.event)?"true":"false"}\n`);
  }else if(command==="configure")prep(slot,dir);
  else if(command==="seal")await seal(slot,dir);
  else if(command==="reuse")await reuse(slot,dir);
  else throw new Error("Invalid candidate operation");
}
