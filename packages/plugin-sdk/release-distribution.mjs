/** Official-source developer SDK artifact builder. No registry or release mutation. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeDistribution } from "./distribution.mjs";

const ROOT = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
const WORKFLOW = ".github/workflows/plugin-worker-tests.yml";
const SDK = "@giteverything/plugin-sdk";
const CLI = "@giteverything/plugin-cli";
const API = "@giteverything/plugin-api";
const EXAMPLES = ["structured-dashboard", "harness-descriptor", "passive-workflow-guide"];
const digest = (bytes, algorithm = "sha256", encoding = "hex") => createHash(algorithm).update(bytes).digest(encoding);
const hex40 = /^[0-9a-f]{40}$/;
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-preview\.(0|[1-9]\d*)$/;
const safeInt = (value) => Number.isSafeInteger(value) && value > 0;
const regular = (path) => {
  const info = lstatSync(path, { bigint: true });
  assert.ok(info.isFile() && !info.isSymbolicLink() && info.nlink === 1n && realpathSync(path) === path);
  return info;
};
const directory = (path) => {
  const info=lstatSync(path);
  assert.ok(info.isDirectory()&&!info.isSymbolicLink()&&realpathSync(path)===path);
};
function run(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { encoding:"utf8", timeout:60000, maxBuffer:4*1024*1024, ...options });
  assert.equal(r.status,0,"Exact SDK release command failed: " + (r.stderr || r.error || "").toString().slice(0, 2000));
  return r.stdout.trim();
}
const git=(...args)=>run("git",args,{cwd:ROOT});
export function releaseScope(env, source, tree, version) {
  assert.ok(hex40.test(source)&&hex40.test(tree)&&versionPattern.test(version));
  assert.equal(env.GITHUB_ACTIONS,"true");
  assert.equal(env.RUNNER_ENVIRONMENT,"github-hosted");
  assert.equal(env.RUNNER_OS,"Linux");
  assert.equal(env.GITHUB_REPOSITORY,"flowforever/GitEverything");
  assert.equal(env.GITHUB_REPOSITORY_ID,"1460836179");
  assert.equal(env.GITHUB_REPOSITORY_OWNER_ID,"1191872");
  assert.equal(env.GITHUB_SHA,source);
  assert.equal(env.GITHUB_WORKFLOW_REF,`flowforever/GitEverything/${WORKFLOW}@${env.GITHUB_REF}`);
  assert.ok(safeInt(Number(env.GITHUB_RUN_ID))&&safeInt(Number(env.GITHUB_RUN_ATTEMPT)));
  assert.ok(!env.NPM_TOKEN&&!env.NODE_AUTH_TOKEN&&!env.GH_TOKEN&&!env.GITHUB_TOKEN&&!env.TAURI_SIGNING_PRIVATE_KEY,
    "No publication or signing credentials belong in SDK build");
  if(env.GITHUB_EVENT_NAME==="pull_request"){
    assert.match(env.GITHUB_REF,/^refs\/pull\/[1-9]\d*\/merge$/);
    assert.equal(env.GITHUB_BASE_REF,"master");
    return "candidate-pr";
  }
  assert.equal(env.GITHUB_REF,"refs/heads/master");
  if(env.GITHUB_EVENT_NAME==="push")return "verified-master";
  assert.equal(env.GITHUB_EVENT_NAME,"workflow_dispatch");
  assert.equal(env.GITHUB_ACTOR_ID,"1191872");
  assert.equal(env.GITHUB_WORKFLOW_SHA,source);
  assert.equal(env.GE_SDK_EXPECTED_SOURCE,source);
  assert.equal(env.GE_SDK_EXPECTED_TREE,tree);
  assert.equal(env.GE_SDK_EXPECTED_VERSION,version);
  return "verified-master";
}
export function verifyArchive(bytes, receipt) {
  assert.ok(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length===receipt.size);
  assert.equal(digest(bytes),receipt.sha256);
  assert.equal("sha512-"+digest(bytes,"sha512","base64"),receipt.integrity);
}
function installedRoster(path, prefix="") {
  directory(path);
  const rows=[];
  for(const name of readdirSync(path).sort()){
    assert.match(name,/^[A-Za-z0-9._-]+$/);
    assert.ok(name!=="."&&name!=="..");
    const p=join(path,name),rel=prefix+name,info=lstatSync(p);
    if(info.isDirectory()&&!info.isSymbolicLink())rows.push(...installedRoster(p,rel+"/"));
    else{regular(p);rows.push(rel);}
  }
  return rows;
}
function checkInstalled(consumer, receipt, packageName) {
  const packageRoot=join(consumer,"node_modules",...packageName.split("/"));
  directory(packageRoot);
  const expected=receipt.members.map(row=>row.path.slice("package/".length)).sort();
  assert.ok(receipt.members.every(row=>row.path.startsWith("package/")&&!row.path.includes("..")));
  assert.deepEqual(installedRoster(packageRoot).sort(),expected,"Installed package roster differs from exact tarball");
  for(const row of receipt.members){
    const path=join(packageRoot,row.path.slice("package/".length));const before=regular(path);const raw=readFileSync(path);const after=regular(path);
    assert.equal(before.ino,after.ino);assert.equal(before.dev,after.dev);assert.equal(before.mtimeNs,after.mtimeNs);
    assert.equal(raw.length,row.size);assert.equal(digest(raw),row.sha256);
    if(row.mode===0o755)assert.ok((Number(after.mode)&0o111)!==0,"Executable CLI mode lost");
  }
  return packageRoot;
}
function verifyTools() {
  assert.equal(process.platform,"linux");
  const trustedTool=(path)=>{const info=lstatSync(path);assert.ok(realpathSync(path)===path&&info.isFile()&&!info.isSymbolicLink()&&info.nlink>=1);};
  const node=realpathSync(process.execPath);trustedTool(node);
  const npm=join(dirname(dirname(node)),"lib","node_modules","npm","bin","npm-cli.js");
  trustedTool(npm);
  const tsc=realpathSync(join(ROOT,"node_modules","typescript","bin","tsc"));
  assert.ok(tsc.startsWith(join(ROOT,"node_modules")+"/"),"Foreign TypeScript tool");
  // pnpm may legitimately hard-link its locked TypeScript tool into the store.
  trustedTool(tsc);
  const typescriptVersion=JSON.parse(readFileSync(join(dirname(dirname(tsc)),"package.json"),"utf8")).version;
  assert.equal(typescriptVersion,"6.0.3");
  assert.equal(JSON.parse(readFileSync(join(ROOT,"package.json"),"utf8")).devDependencies.typescript,"~6.0.3");
  assert.match(readFileSync(join(ROOT,"pnpm-lock.yaml"),"utf8"),/      typescript:\r?\n        specifier: ~6\.0\.3\r?\n        version: 6\.0\.3(?:\r?\n|$)/);
  return {node,npm,tsc,typescriptVersion};
}
function smoke(out,artifacts,version) {
  // Only newly created, private and synthetic developer directories. No
  // project install, no scripts, registry credentials, network or native App.
  const work=mkdtempSync(join(realpathSync(process.env.RUNNER_TEMP),"ge-sdk-offline-"));
  const consumer=join(work,"consumer"),home=join(work,"home"),cache=join(work,"cache");
  try{
    for(const p of [consumer,home,cache])mkdirSync(p,{mode:0o700});
    const config=join(work,"npmrc"),globalConfig=join(work,"global-npmrc");
    for(const p of [config,globalConfig])writeFileSync(p,"",{flag:"wx",mode:0o600});
    const {node,npm,tsc,typescriptVersion}=verifyTools();
    const env={PATH:dirname(node)+":/usr/bin:/bin",HOME:home,TMPDIR:work,
      NPM_CONFIG_USERCONFIG:config,NPM_CONFIG_GLOBALCONFIG:globalConfig,NPM_CONFIG_CACHE:cache,
      NPM_CONFIG_OFFLINE:"true",NPM_CONFIG_IGNORE_SCRIPTS:"true",NPM_CONFIG_UPDATE_NOTIFIER:"false",CI:"true"};
    writeFileSync(join(consumer,"package.json"),JSON.stringify({name:"ge-sdk-artifact-consumer",version:"0.0.0",private:true,type:"module"}),{flag:"wx"});
    const files=artifacts.map(r=>join(out,r.filename));
    for(let i=0;i<files.length;i++)verifyArchive(readFileSync(files[i]),artifacts[i]);
    run(node,[npm,"install","--offline","--ignore-scripts","--no-audit","--no-fund","--no-package-lock","--cache",cache,...files],{cwd:consumer,env});
    const names=[SDK,CLI,API,...EXAMPLES.map(name=>"@giteverything/example-"+name)];
    assert.equal(artifacts.length,names.length);
    const roots=artifacts.map((receipt,i)=>checkInstalled(consumer,receipt,names[i]));
    for(let i=0;i<files.length;i++)verifyArchive(readFileSync(files[i]),artifacts[i]);
    const pkg=JSON.parse(readFileSync(join(roots[0],"package.json"),"utf8"));
    const cliPkg=JSON.parse(readFileSync(join(roots[1],"package.json"),"utf8"));
    const apiPkg=JSON.parse(readFileSync(join(roots[2],"package.json"),"utf8"));
    assert.equal(cliPkg.name,CLI);assert.equal(apiPkg.name,API);
    for(const p of [cliPkg,apiPkg]){assert.equal(p.version,version);assert.equal(p.private,true);assert.ok(!p.scripts&&!p.dependencies&&!p.optionalDependencies&&!p.peerDependencies);}
    assert.deepEqual(cliPkg.bin,{"ge-plugin":"./cli/cli.mjs"});
    for(const target of Object.values(apiPkg.exports))for(const value of typeof target==="string"?[target]:Object.values(target)){
      assert.match(value,/^\.\/[A-Za-z0-9._-]+$/);regular(join(roots[2],value));
    }
    assert.equal(pkg.name,SDK);assert.equal(pkg.version,version);assert.equal(pkg.private,true);
    assert.ok(!pkg.scripts&&!pkg.dependencies&&!pkg.optionalDependencies&&!pkg.peerDependencies);
    // Exact exports and .d.mts targets must reside inside this installed tarball.
    for(const value of Object.values(pkg.exports)){
      for(const key of ["types","default"]){assert.match(value[key],/^\.\/sdk\/[A-Za-z0-9._-]+$/);regular(join(roots[0],value[key]));}
    }
    const appVersion=JSON.parse(readFileSync(join(ROOT,"package.json"),"utf8")).version;
    for(const file of ["distribution-smoke.mjs","distribution-smoke.mts"])
      copyFileSync(join(ROOT,"packages/plugin-sdk",file),join(consumer,file));
    const result=JSON.parse(run(node,["distribution-smoke.mjs",appVersion,version],{cwd:consumer,env}));
    assert.deepEqual(result,{sdkVersion:version,exports:Object.keys(pkg.exports).length,inertExamples:3,typedHostCodec:true,typedActionCodec:true,apiSchema:true,nativeRuntimeVerified:false});
    run(node,[tsc,"--strict","--noEmit","--target","ES2023","--module","NodeNext","--moduleResolution","NodeNext","distribution-smoke.mts"],{cwd:consumer,env});
    const cli=join(roots[0],"sdk","harness-release-cli.mjs");regular(cli);
    assert.equal(realpathSync(join(consumer,"node_modules",".bin","ge-harness-release")),cli);
    const status=JSON.parse(run(node,[cli,"status","pi","1.12.0"],{cwd:consumer,env}));
    assert.equal(status.provider,"pi");assert.equal(status.providerVersion,"1.12.0");assert.equal(status.providerInteropVerified,false);assert.equal(status.releaseEligible,false);
    const gePlugin=join(roots[1],"cli","cli.mjs");regular(gePlugin);
    assert.equal(realpathSync(join(consumer,"node_modules",".bin","ge-plugin")),gePlugin);
    const synthetic=join(consumer,"synthetic-plugin");
    const cliRun=(...args)=>JSON.parse(run(node,[gePlugin,...args],{cwd:consumer,env}));
    const created=cliRun("init","example.distribution-smoke","--template","structured-dashboard","--directory",synthetic);
    assert.equal(created.ok,true);assert.equal(created.id,"example.distribution-smoke");
    const validation=cliRun("validate",synthetic,"--app-version",appVersion);
    assert.equal(validation.ok,true);assert.equal(validation.id,created.id);
    const offline=cliRun("test",synthetic,"--app-version",appVersion);
    assert.equal(offline.ok,true);assert.equal(offline.runtimeTests,"not-run");assert.equal(offline.nativeAppTests,"not-run");assert.equal(offline.runtimeAuthority,false);
    const output1=join(consumer,"one.geplugin"),output2=join(consumer,"two.geplugin");
    const r1=cliRun("pack",synthetic,"--app-version",appVersion,"--out",output1);
    const r2=cliRun("pack",synthetic,"--app-version",appVersion,"--out",output2);
    assert.equal(r1.ok,true);assert.equal(r2.ok,true);assert.equal(r1.archiveSha256,digest(readFileSync(output1)));
    assert.equal(r2.archiveSha256,r1.archiveSha256);assert.deepEqual(readFileSync(output1),readFileSync(output2));
    assert.equal(r1.runtimeAuthority,false);assert.equal(r1.published,false);
    for(let i=0;i<files.length;i++)verifyArchive(readFileSync(files[i]),artifacts[i]);
    return {...result,typescript:true,cliStatus:true,gePluginInitValidateTestPack:true,actualOfflineNpmInstall:true,npmVersion:run(node,[npm,"--version"],{cwd:consumer,env}),
      nodeVersion:process.version,typescriptVersion,registryPublished:false};
  }finally{rmSync(work,{recursive:true,force:false});}
}
function main() {
  assert.equal(process.argv.length,4);assert.equal(process.argv[2],"--out");
  const out=resolve(process.argv[3]),temp=realpathSync(process.env.RUNNER_TEMP);
  assert.equal(dirname(out),temp,"SDK output must be new direct runner temp child");
  assert.equal(realpathSync(ROOT),ROOT);assert.equal(git("status","--porcelain","--untracked-files=all"),"");
  const source=git("rev-parse","HEAD"),tree=git("rev-parse","HEAD^{tree}");
  const version=JSON.parse(readFileSync(join(ROOT,"packages/plugin-sdk/package.json"),"utf8")).version;
  const channel=releaseScope(process.env,source,tree,version);
  const artifacts=writeDistribution(out),result=smoke(out,artifacts,version);
  assert.equal(git("rev-parse","HEAD"),source);assert.equal(git("rev-parse","HEAD^{tree}"),tree);
  assert.equal(git("status","--porcelain","--untracked-files=all"),"");
  const privateReceipt=readFileSync(join(out,"distribution-receipt.json"));
  const manifest={schemaVersion:1,channel,sourceSha:source,sourceTree:tree,sdkVersion:version,workflow:WORKFLOW,
    runId:Number(process.env.GITHUB_RUN_ID),runAttempt:Number(process.env.GITHUB_RUN_ATTEMPT),
    artifacts,workspaceLockSha256:digest(readFileSync(join(ROOT,"pnpm-lock.yaml"))),distributionReceiptSha256:digest(privateReceipt),smoke:result,registryPublished:false,githubReleasePublished:false,
    applicationReleaseAsset:false,nativeRuntimeAuthority:false};
  writeFileSync(join(out,"sdk-distribution.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
  assert.ok(process.env.GITHUB_OUTPUT);
  writeFileSync(process.env.GITHUB_OUTPUT,`version=${version}\nchannel=${channel}\nsource=${source}\n`,{flag:"a"});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main();
