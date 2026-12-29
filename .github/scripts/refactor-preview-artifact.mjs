import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, globSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { ID, NAME, BIN, REF, WORKER_REF, assertScope } from "./refactor-preview-config.mjs";
const candidate = process.env.GE_PREVIEW_WORKER_CANDIDATE === "1";
if(candidate)assertScope(process.env);
assert.equal(process.env.GITHUB_REF,candidate?WORKER_REF:REF);
assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
assert.equal(process.env.GITDESKTOP_REFACTOR_PREVIEW,"1");
assert.equal(process.env.VITE_GITDESKTOP_REFACTOR_PREVIEW,"1");
assert.equal(process.env.GITDESKTOP_REFACTOR_PREVIEW_V5,"1");assert.equal(process.env.VITE_GITDESKTOP_REFACTOR_PREVIEW_V5,"1");
const paths=globSync(process.env.INSTALLER_PATH);
assert.equal(paths.length,1);
const installer=paths[0];
assert.ok(statSync(installer).isFile() && statSync(installer).size>0);
assert.match(basename(installer), /GitEverything[ _-]Refactor[ _-]Preview[ _-]V5/i);
const config=JSON.parse(readFileSync(join(process.env.RUNNER_TEMP,"gitdesktop-preview.json"),"utf8"));
assert.equal(config.identifier,ID);assert.equal(config.productName,NAME);assert.equal(config.mainBinaryName,BIN);
assert.deepEqual(config.plugins.updater.endpoints,[]);assert.equal(config.bundle.createUpdaterArtifacts,false);
assert.ok(!config.bundle.macOS?.infoPlist && !config.bundle.windows?.nsis?.installerHooks && !config.bundle.windows?.nsis?.template);assert.equal(config.bundle.windows.nsis.installMode,"currentUser");
assert.ok(candidate && process.env.RUNNER_OS==="Windows" && process.env.RUNNER_ARCH==="X64", "exact Windows x64 candidate only");
if (!candidate) assert.deepEqual(config.bundle.resources,{"../LICENSE":"LICENSE","../NOTICE":"NOTICE"});
// The present Preview DMG is universal; a single-architecture Worker
// manifest cannot truthfully describe both slices. No thin fallback.

const candidateArch = { X64:"x86_64", ARM64:"aarch64" }[process.env.RUNNER_ARCH];
if (candidate) assert.ok(candidateArch,"exact native candidate architecture required");
const metaPath=join(process.env.RUNNER_TEMP,"gitdesktop-preview-build.json");
const meta=JSON.parse(readFileSync(metaPath,"utf8"));
assert.equal(meta.commit,process.env.GITHUB_SHA);assert.equal(meta.previewGeneration,5);assert.equal(meta.sourceCiRun,52478968251);assert.equal(meta.fullSourceGate,false);assert.equal(meta.platformScope,"windows-x64-differential-preview");assert.deepEqual(meta.excludedPlatforms,["linux","macos","windows-arm64"]);assert.equal(meta.windowsDifferentialNativeProof,true);assert.equal(meta.fullWindowsRegression,false);assert.equal(meta.physicalCoexistenceVerified,false);assert.equal(meta.identifier,ID);assert.equal(meta.channel,"refactor-preview");
const run=(cmd,args,options={})=>{
  const r=spawnSync(cmd,args,{encoding:"utf8",timeout:120000,maxBuffer:16*1024*1024,...options});
  assert.equal(r.status,0,`${cmd} failed: ${r.stderr}`);return r.stdout;
};
const temp=mkdtempSync(join(process.env.RUNNER_TEMP,"refactor-preview-package-"));
let packageEvidence, candidateRoot;
const hashInstaller=async()=>{
  const hash=createHash("sha256");
  for await(const data of createReadStream(installer)) hash.update(data);
  return {filename:basename(installer),bytes:statSync(installer).size,sha256:hash.digest("hex")};
};
const beforeInstaller=candidate?await hashInstaller():null;
const verifyCandidate=async()=>{
  assert.ok(candidateRoot,"missing exact native extraction root");
  const after=await hashInstaller();assert.deepEqual(after,beforeInstaller,"installer changed during native inspection");
  writeFileSync(metaPath,JSON.stringify({...meta,packageEvidence,installer:after},null,2)+"\n");
  run(process.env.RUNNER_OS==="Windows"?"python":"python3",["-B","plugin-host/ci/preview_worker_resources.py","inspect-candidate","--extracted",candidateRoot,"--installer",resolve(installer)]);
  assert.deepEqual(await hashInstaller(),beforeInstaller,"installer changed after Worker comparison");
};
try {
  if (process.env.RUNNER_OS === "Windows") {
    const listing=run("C:\\Program Files\\7-Zip\\7z.exe",["l","-slt",resolve(installer)]);
    const names=listing.split(/\r?\n/).filter(x=>x.startsWith("Path = ")).map(x=>x.slice(7).split(/[\\/]/).at(-1).toLowerCase());
    assert.ok(names.includes(`${BIN}.exe`),"NSIS does not contain independent executable");
    assert.ok(!["gitdesktop.exe","gitdesktop-flowforever.exe","giteverything-refactor-preview.exe","giteverything-refactor-preview-v4.exe"].some(x=>names.includes(x)),"NSIS contains existing stable/older Preview executable");
    packageEvidence={binary:`${BIN}.exe`,stableExecutableAbsent:true,installMode:"currentUser",actualInstallNotTested:true,physicalCoexistenceVerified:false,actualAppLaunch:false,workerLaunch:false,installerExecuted:false};
    if(candidate){
      const expected=[`${BIN}.exe`,"app-identity.json","worker-manifest.json",
        `workers/ge-plugin-host-windows-${candidateArch}.exe`];
      const paths=listing.split(/\r?\n/).filter(x=>x.startsWith("Path = ")).map(x=>x.slice(7).replaceAll("\\","/"));
      for(const name of expected){
        assert.deepEqual(paths.filter(x=>x.toLowerCase()===name.toLowerCase()),[name],"missing/duplicate/aliased exact NSIS resource");
      }
      // Only the four already observed literal entries. No wildcard, no
      // installer execution, and no extracting arbitrary archive members.
      run("C:\\Program Files\\7-Zip\\7z.exe",["x","-y","-spd",`-o${temp}`,resolve(installer),...expected.map(x=>x.replaceAll("/","\\"))]);
      const app=join(temp,`${BIN}.exe`),appHash=createHash("sha256");
      for await(const data of createReadStream(app)) appHash.update(data);
      packageEvidence.appBinarySha256=appHash.digest("hex");packageEvidence.appBinaryBytes=statSync(app).size;
      candidateRoot=temp;
    }
  } else throw new Error("Unknown platform");
  if(candidate && process.env.RUNNER_OS!=="macOS") await verifyCandidate();
} finally { rmSync(temp,{recursive:true,force:true}); }
writeFileSync(metaPath,JSON.stringify({...meta,packageEvidence,installer:await hashInstaller()},null,2)+"\n");
