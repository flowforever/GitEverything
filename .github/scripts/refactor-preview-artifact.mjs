import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, copyFileSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { ID, NAME, BIN, REF, WORKER_REF, CROSS_REF, CROSS_HOST, CROSS_TARGET, crossRoute, assertScope } from "./refactor-preview-config.mjs";
const candidate = process.env.GE_PREVIEW_WORKER_CANDIDATE === "1";
assert.ok(candidate,"V5 package candidate only");assertScope(process.env);
const cross=crossRoute(process.env);
assert.equal(process.env.GITHUB_REF,cross?CROSS_REF:(candidate?WORKER_REF:REF));
assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
assert.equal(process.env.GITDESKTOP_REFACTOR_PREVIEW,"1");
assert.equal(process.env.VITE_GITDESKTOP_REFACTOR_PREVIEW,"1");
assert.equal(process.env.GITDESKTOP_REFACTOR_PREVIEW_V5,"1");
assert.equal(process.env.VITE_GITDESKTOP_REFACTOR_PREVIEW_V5,"1");
const paths=globSync(process.env.INSTALLER_PATH);
assert.equal(paths.length,1);
const installer=paths[0];
assert.ok(statSync(installer).isFile() && statSync(installer).size>0);
assert.match(basename(installer), /GitEverything[ _-]Refactor[ _-]Preview[ _-]V5/i);
const config=JSON.parse(readFileSync(join(process.env.RUNNER_TEMP,"gitdesktop-preview.json"),"utf8"));
assert.equal(config.identifier,ID);assert.equal(config.productName,NAME);assert.equal(config.mainBinaryName,BIN);
assert.deepEqual(config.plugins.updater.endpoints,[]);assert.equal(config.bundle.createUpdaterArtifacts,false);
assert.ok(!config.bundle.macOS?.infoPlist && !config.bundle.windows?.nsis?.installerHooks);
assert.ok(candidate || process.env.GE_PREVIEW_WORKER_CANDIDATE === undefined, "invalid candidate opt-in");
if (!candidate) assert.deepEqual(config.bundle.resources,{"../LICENSE":"LICENSE","../NOTICE":"NOTICE"});
// The present Preview DMG is universal; a single-architecture Worker
// manifest cannot truthfully describe both slices. No thin fallback.

const candidateArch = cross?"aarch64":{ X64:"x86_64", ARM64:"aarch64" }[process.env.RUNNER_ARCH];
if(cross) assert.equal(process.arch,"x64");
if (candidate) assert.ok(candidateArch,"exact native candidate architecture required");
const metaPath=join(process.env.RUNNER_TEMP,"gitdesktop-preview-build.json");
const meta=JSON.parse(readFileSync(metaPath,"utf8"));
assert.equal(meta.commit,process.env.GITHUB_SHA);assert.equal(meta.identifier,ID);assert.equal(meta.channel,"refactor-preview");assert.equal(meta.previewGeneration,5);assert.equal(meta.sourceCiRun,52462601834);assert.equal(meta.fullSourceGate,false);assert.equal(meta.platformScope,"linux-macos-partial");assert.deepEqual(meta.excludedPlatforms,["windows"]);assert.equal(meta.armRuntimeVerified,false);assert.equal(meta.physicalCoexistenceVerified,false);
if(cross) {assert.equal(meta.buildHost,CROSS_HOST);assert.equal(meta.packageTarget,CROSS_TARGET);assert.equal(meta.crossCompiled,true);}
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
const shaFile=(file)=>createHash("sha256").update(readFileSync(file)).digest("hex");
const legacyBins=["gitdesktop","gitdesktop-flowforever","giteverything-refactor-preview","giteverything-refactor-preview-v4"];
const legacyApps=["GitDesktop.app","GitEverything.app","GitEverything Refactor Preview.app","GitEverything Refactor Preview V4.app"];
const fixtureCoexistence=(platform,installed)=>({platform,installed,syntheticLegacyPathsPreserved:true,actualNativeFilePlacement:true,systemInstallNotTested:true,physicalCoexistenceVerified:false,runtimeProfileCoexistenceNotTested:true,realStableInstallTouched:false,actualAppLaunch:false});
function seedLegacy(root,names,dirs=false){
  mkdirSync(root,{recursive:true});
  return names.map((name,i)=>{const path=join(root,name);if(dirs)mkdirSync(path);const marker=dirs?join(path,"fixture-preserve.txt"):path;const data="synthetic-legacy-sentinel-"+i+"\n";writeFileSync(marker,data,{flag:"wx"});return {marker,data};});
}
function checkLegacy(rows){for(const {marker,data} of rows)assert.equal(readFileSync(marker,"utf8"),data);}
async function checkInstallCoexistence(platform,source,exe){
  const fixture=mkdtempSync(join(process.env.RUNNER_TEMP,"v5-isolated-install-fixture-"));
  try {
    if(platform==="macos"){
      const apps=join(fixture,"Applications"),anchors=seedLegacy(apps,legacyApps,true),dest=join(apps,`${NAME}.app`);
      run("/usr/bin/ditto",[source,dest]);checkLegacy(anchors);
      const copiedExe=join(dest,"Contents","MacOS",BIN),plist=join(dest,"Contents","Info.plist");
      assert.equal(shaFile(copiedExe),shaFile(exe));
      assert.equal(run("/usr/libexec/PlistBuddy",["-c","Print :CFBundleIdentifier",plist]).trim(),ID);
      assert.equal(run("/usr/libexec/PlistBuddy",["-c","Print :CFBundleExecutable",plist]).trim(),BIN);
      run("/usr/bin/codesign",["--verify","--deep","--strict",dest]);
      return {...fixtureCoexistence(platform,"isolated-app-bundle-copy"),appBinarySha256:shaFile(copiedExe),adHocSignatureVerified:true,notarizationVerified:false};
    }
    if(platform==="linux-deb"){
      const anchors=seedLegacy(join(fixture,"usr","bin"),legacyBins);
      anchors.push(...seedLegacy(join(fixture,"usr","share","applications"),legacyBins.map(x=>x+".desktop")));
      run("dpkg-deb",["-x",resolve(installer),fixture]);checkLegacy(anchors);
      const target=join(fixture,"usr","bin",BIN);assert.equal(shaFile(target),shaFile(exe));
      return {...fixtureCoexistence(platform,"isolated-dpkg-deb-data-placement"),appBinarySha256:shaFile(target),packageDatabaseChanged:false,maintainerScriptsExecuted:false};
    }
    assert.equal(platform,"linux-appimage");
    const bin=join(fixture,"bin"),anchors=seedLegacy(bin,legacyBins),dest=join(bin,`${BIN}.AppImage`);
    copyFileSync(installer,dest);checkLegacy(anchors);assert.equal(shaFile(dest),shaFile(installer));
    return {...fixtureCoexistence(platform,"isolated-appimage-file-copy"),installerSha256:shaFile(dest)};
  } finally {rmSync(fixture,{recursive:true,force:true});}
}

const verifyCandidate=async()=>{
  assert.ok(candidateRoot,"missing exact native extraction root");
  const after=await hashInstaller();assert.deepEqual(after,beforeInstaller,"installer changed during native inspection");
  writeFileSync(metaPath,JSON.stringify({...meta,packageEvidence,installer:after},null,2)+"\n");
  run(process.env.RUNNER_OS==="Windows"?"python":"python3",["-B","plugin-host/ci/preview_worker_resources.py","inspect-candidate","--extracted",candidateRoot,"--installer",resolve(installer)]);
  assert.deepEqual(await hashInstaller(),beforeInstaller,"installer changed after Worker comparison");
};
try {
  if (process.env.RUNNER_OS === "macOS") {
    run("hdiutil",["attach","-readonly","-nobrowse","-mountpoint",temp,resolve(installer)]);
    try {
      const apps=readdirSync(temp).filter(x=>x.endsWith(".app"));assert.deepEqual(apps,[`${NAME}.app`]);
      const app=join(temp,apps[0]);const plist=join(app,"Contents","Info.plist");
      const read=(key)=>run("/usr/libexec/PlistBuddy",["-c",`Print :${key}`,plist]).trim();
      assert.equal(read("CFBundleIdentifier"),ID);assert.equal(read("CFBundleExecutable"),BIN);
      assert.equal(read("CFBundleShortVersionString"),config.version);
      const finder=spawnSync("/usr/libexec/PlistBuddy",["-c","Print :NSServices",plist],{encoding:"utf8"});
      assert.notEqual(finder.status,0,"Unexpected Finder Services registration");
      const exe=join(app,"Contents","MacOS",BIN);assert.ok(statSync(exe).isFile());
      const arch=run("lipo",["-archs",exe]).trim().split(/\s+/).sort();assert.deepEqual(arch,candidate?[candidateArch==="aarch64"?"arm64":"x86_64"]:["arm64","x86_64"]);
      packageEvidence={identifier:ID,binary:BIN,architectures:arch,finderService:false,installCoexistence:await checkInstallCoexistence("macos",app,exe)};
      if(cross) {const worker=join(app,"Contents","Resources","workers","ge-plugin-host-macos-aarch64");
        assert.equal(run("/usr/bin/lipo",["-archs",worker]).trim(),"arm64");
        run("/usr/bin/codesign",["--verify","--deep","--strict",app]);
        run("/usr/bin/codesign",["--verify","--strict",worker]);
        for(const signed of [app,worker]) {
          const signature=spawnSync("/usr/bin/codesign",["-d","--verbose=4",signed],{encoding:"utf8",timeout:30000,maxBuffer:1024*1024});
          assert.equal(signature.status,0);
          assert.match(signature.stderr,/^Signature=adhoc$/m);
          assert.match(signature.stderr,/^TeamIdentifier=not set$/m);
          assert.doesNotMatch(signature.stderr,/^Authority=/m);
        }
        packageEvidence={...packageEvidence,buildHost:CROSS_HOST,packageTarget:CROSS_TARGET,crossCompiled:true,armRuntimeVerified:false,appBinarySha256:shaFile(exe),appBinaryBytes:statSync(exe).size,workerArchitectures:["arm64"],workerBinarySha256:shaFile(worker),adHocAppAndWorkerSignaturesVerified:true};
      }
      if(candidate){candidateRoot=temp;await verifyCandidate();}
    } finally { run("hdiutil",["detach",temp]); }
  } else if (process.env.RUNNER_OS === "Linux" && candidateArch === "aarch64") {
    assert.equal(process.env.GE_PREVIEW_WORKER_NATIVE_TARGET,"aarch64-unknown-linux-gnu");
    assert.ok(installer.endsWith(".deb"));
    packageEvidence=JSON.parse(run("python3",["-B","plugin-host/ci/preview_worker_v5_deb.py",resolve(installer),temp,config.version]));
    assert.equal(packageEvidence.packageFormat,"deb");assert.equal(packageEvidence.architecture,"arm64");
    candidateRoot=temp;packageEvidence.installCoexistence=await checkInstallCoexistence("linux-deb",temp,join(temp,"usr","bin",BIN));
  } else if (process.env.RUNNER_OS === "Linux") {
    assert.equal(candidateArch,"x86_64");
    run(resolve(installer),["--appimage-extract"],{cwd:temp});
    const root=join(temp,"squashfs-root");const bin=join(root,"usr","bin",BIN);assert.ok(statSync(bin).isFile());
    const names=readdirSync(join(root,"usr","bin"));assert.ok(!["gitdesktop","gitdesktop-flowforever","giteverything-refactor-preview","giteverything-refactor-preview-v4"].some(x=>names.includes(x)));
    const desktops=globSync("usr/share/applications/*.desktop",{cwd:root});assert.equal(desktops.length,1);
    const entry=readFileSync(join(root,desktops[0]),"utf8");assert.ok(entry.includes(`Name=${NAME}\n`));assert.match(entry,new RegExp(`^Exec=${BIN}(?:\\s|$)`,"m"));
    packageEvidence={binary:BIN,desktopEntry:desktops[0],stableExecutableAbsent:true,installCoexistence:await checkInstallCoexistence("linux-appimage",root,bin)};
    if(candidate) candidateRoot=root;
  } else throw new Error("Unknown platform");
  if(candidate && process.env.RUNNER_OS!=="macOS") await verifyCandidate();
} finally { rmSync(temp,{recursive:true,force:true}); }
writeFileSync(metaPath,JSON.stringify({...meta,packageEvidence,installer:await hashInstaller()},null,2)+"\n");
