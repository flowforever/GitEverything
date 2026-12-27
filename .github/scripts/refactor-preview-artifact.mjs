import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, globSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { ID, NAME, BIN, REF } from "./refactor-preview-config.mjs";
assert.equal(process.env.GITHUB_REF, REF);
assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
assert.equal(process.env.GITDESKTOP_REFACTOR_PREVIEW,"1");
assert.equal(process.env.VITE_GITDESKTOP_REFACTOR_PREVIEW,"1");
const paths=globSync(process.env.INSTALLER_PATH);
assert.equal(paths.length,1);
const installer=paths[0];
assert.ok(statSync(installer).isFile() && statSync(installer).size>0);
assert.match(basename(installer), /GitEverything[ _-]Refactor[ _-]Preview/i);
const config=JSON.parse(readFileSync(join(process.env.RUNNER_TEMP,"gitdesktop-preview.json"),"utf8"));
assert.equal(config.identifier,ID);assert.equal(config.productName,NAME);assert.equal(config.mainBinaryName,BIN);
assert.deepEqual(config.plugins.updater.endpoints,[]);assert.equal(config.bundle.createUpdaterArtifacts,false);
assert.ok(!config.bundle.macOS?.infoPlist && !config.bundle.windows?.nsis?.installerHooks);
const metaPath=join(process.env.RUNNER_TEMP,"gitdesktop-preview-build.json");
const meta=JSON.parse(readFileSync(metaPath,"utf8"));
assert.equal(meta.commit,process.env.GITHUB_SHA);assert.equal(meta.identifier,ID);assert.equal(meta.channel,"refactor-preview");
const forbiddenWorker=(path)=>/(?:^|[\\/])(?:workers(?:[\\/]|$)|ge-plugin-host(?:[.-]|$)|worker-manifest\.json$)/i.test(path);
const run=(cmd,args,options={})=>{
  const r=spawnSync(cmd,args,{encoding:"utf8",timeout:120000,maxBuffer:16*1024*1024,...options});
  assert.equal(r.status,0,`${cmd} failed: ${r.stderr}`);return r.stdout;
};
const temp=mkdtempSync(join(process.env.RUNNER_TEMP,"refactor-preview-package-"));
let packageEvidence;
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
      const arch=run("lipo",["-archs",exe]).trim().split(/\s+/).sort();
      const expected=process.env.PREVIEW_MAC_ARCH||"";
      if(expected){
        assert.ok(["arm64","x86_64"].includes(expected),"Unknown native Mac artifact architecture");
        const native=run("uname",["-m"]).trim();
        assert.equal(native,expected,"Not the requested actual native Mac runner");
        assert.deepEqual(arch,[expected],"Expected single native architecture, never universal");
        run("codesign",["--verify","--deep","--strict",app]);
        packageEvidence={identifier:ID,binary:BIN,architectures:arch,finderService:false,nativeRunnerArchitecture:native,architectureScope:"single-native",adHocSignatureIntegrityVerified:true};
      }else{
        assert.deepEqual(arch,["arm64","x86_64"]);
        packageEvidence={identifier:ID,binary:BIN,architectures:arch,finderService:false};
      }
    } finally { run("hdiutil",["detach",temp]); }
  } else if (process.env.RUNNER_OS === "Windows") {
    const listing=run("C:\\Program Files\\7-Zip\\7z.exe",["l","-slt",resolve(installer)]);
    const entries=listing.split(/\r?\n/).filter(x=>x.startsWith("Path = ")).map(x=>x.slice(7));
    assert.ok(!entries.some(forbiddenWorker),"Executable plugin worker present in NSIS");
    const names=entries.map(x=>x.split(/[\\/]/).at(-1).toLowerCase());
    assert.ok(names.includes(`${BIN}.exe`),"NSIS does not contain independent executable");
    assert.ok(!names.includes("gitdesktop.exe")&&!names.includes("gitdesktop-flowforever.exe"),"NSIS contains stable executable");
    packageEvidence={binary:`${BIN}.exe`,stableExecutableAbsent:true,installMode:"currentUser",actualInstallNotTested:true,workerExecutableAbsent:true};
  } else if (process.env.RUNNER_OS === "Linux") {
    run(resolve(installer),["--appimage-extract"],{cwd:temp});
    const root=join(temp,"squashfs-root");const bin=join(root,"usr","bin",BIN);assert.ok(statSync(bin).isFile());
    assert.ok(!globSync("**/*",{cwd:root}).some(forbiddenWorker),"Executable plugin worker present in AppImage");
    const names=readdirSync(join(root,"usr","bin"));assert.ok(!names.includes("gitdesktop")&&!names.includes("gitdesktop-flowforever"));
    const desktops=globSync("usr/share/applications/*.desktop",{cwd:root});assert.equal(desktops.length,1);
    const entry=readFileSync(join(root,desktops[0]),"utf8");assert.ok(entry.includes(`Name=${NAME}\n`));assert.match(entry,new RegExp(`^Exec=${BIN}(?:\\s|$)`,"m"));
    packageEvidence={binary:BIN,desktopEntry:desktops[0],stableExecutableAbsent:true,workerExecutableAbsent:true};
  } else throw new Error("Unknown platform");
} finally { rmSync(temp,{recursive:true,force:true}); }
const hash=createHash("sha256");for await(const data of createReadStream(installer))hash.update(data);
writeFileSync(metaPath,JSON.stringify({...meta,packageEvidence,installer:{filename:basename(installer),bytes:statSync(installer).size,sha256:hash.digest("hex")}},null,2)+"\n");
