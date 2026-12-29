/** Exact storage-only subset of distribution.test.mjs; no TypeScript rerun.
 * The source gate pins the complete product tree, including original test.
 * This uses a private offline dependency-free SDK tar from exact source only.
 */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync,lstatSync,realpathSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {spawnSync} from "node:child_process";
import {test} from "node:test";
import {distributionArtifacts,writeDistribution} from "../packages/plugin-sdk/distribution.mjs";
const hash=b=>createHash("sha256").update(b).digest("hex");
const original=readFileSync(new URL("../packages/plugin-sdk/distribution.test.mjs",import.meta.url));
assert.equal(hash(original),"e5aea625e28bd2c74fa42456f605d063e09f960bda1a9c5d04daf597952c2e76");
const appVersion="0.14.0";
const theme=readFileSync(new URL("../examples/plugins/theme-resource/manifest.json",import.meta.url),"utf8");
test("actual offline SDK storage install and exact export import; TypeScript not rerun",()=>{
  const temp=realpathSync(tmpdir()),root=mkdtempSync(join(temp,"ge-sdk-pack-storage-"));
  assert.equal(dirname(root),temp);assert.equal(realpathSync(root),root);
  const identity=lstatSync(root);let receipt;
  try{
    const npmTemp=join(root,"npm-tmp");mkdirSync(npmTemp,{mode:0o700});
    const out=join(root,"artifacts"),consumer=join(root,"consumer"),home=join(root,"home");mkdirSync(consumer,{mode:0o700});mkdirSync(home,{mode:0o700});
    const receipts=writeDistribution(out);assert.throws(()=>writeDistribution(out));assert.equal(receipts.length,4);
    writeFileSync(join(consumer,"package.json"),JSON.stringify({name:"ge-private-sdk-storage-test",version:"1.0.0",private:true,type:"module"}),{flag:"wx",mode:0o600});
    const blank=join(home,"npmrc"),global=join(home,"global-npmrc");for(const p of [blank,global])writeFileSync(p,"",{flag:"wx",mode:0o600});
    const npm=join(dirname(process.execPath),"npm");assert.ok(lstatSync(npm).isSymbolicLink()||lstatSync(npm).isFile());assert.ok(realpathSync(npm).startsWith(dirname(dirname(process.execPath))+"/"));
    const env={PATH:dirname(process.execPath)+":/usr/bin:/bin",HOME:home,USERPROFILE:home,TMPDIR:npmTemp,NPM_CONFIG_USERCONFIG:blank,NPM_CONFIG_GLOBALCONFIG:global,NPM_CONFIG_CACHE:join(home,"cache"),NPM_CONFIG_OFFLINE:"true",NPM_CONFIG_IGNORE_SCRIPTS:"true",NPM_CONFIG_AUDIT:"false",NPM_CONFIG_FUND:"false",LANG:"C.UTF-8"};
    const sdk=distributionArtifacts()[0];assert.deepEqual(receipts[0],sdk.receipt);
    const tar=join(out,sdk.filename);assert.equal(hash(readFileSync(tar)),sdk.receipt.sha256);
    const child=spawnSync(npm,["install","--ignore-scripts","--offline","--no-audit","--no-fund","--no-package-lock",tar],{cwd:consumer,env,encoding:"utf8",timeout:30000,maxBuffer:1024*1024});
    assert.equal(child.status,0,"exact offline local SDK install failed");
    const installed=join(consumer,"node_modules/@giteverything/plugin-sdk");
    const walk=(dir,prefix="")=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name),prefix+e.name+"/"):[prefix+e.name]);
    assert.deepEqual(walk(installed).sort(),sdk.receipt.members.map(m=>m.path.slice(8)).sort());
    for(const m of sdk.receipt.members){const p=join(installed,m.path.slice(8));assert.ok(lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink());assert.equal(hash(readFileSync(p)),m.sha256);}
    const pkg=JSON.parse(readFileSync(join(installed,"package.json")));assert.equal(pkg.private,true);assert.equal(pkg.scripts,undefined);assert.equal(pkg.dependencies,undefined);assert.equal(pkg.optionalDependencies,undefined);assert.equal(pkg.peerDependencies,undefined);
    const imports=Object.keys(pkg.exports).map(p=>"@giteverything/plugin-sdk"+(p==="."?"":p.slice(1)));
    // Import the actual installed module and check exact original theme smoke plus
    // one newly fixed ZIP/gzip rejection from the installed resolver.
    const smokeText=`import assert from "node:assert/strict";\nimport {gzipSync} from "node:zlib";\n${imports.map((id,i)=>`import * as m${i} from ${JSON.stringify(id)}; assert.ok(Object.keys(m${i}).length);`).join("\n")}\nassert.ok(m0.validateManifestText);\nconst themeManifest=${JSON.stringify(JSON.parse(theme))};\nconst result=m0.validateManifestText(JSON.stringify(themeManifest),{appVersion:${JSON.stringify(appVersion)}});assert.equal(result.ok,true);assert.equal(result.manifest.contributes.themes.length,2);\nthemeManifest.contributes.themes[0].tokens.primary="url(https://invalid)";assert.equal(m0.validateManifestText(JSON.stringify(themeManifest),{appVersion:${JSON.stringify(appVersion)}}).ok,false);\nconst resolver=await import("@giteverything/plugin-sdk/source-resolver");const valid=gzipSync(Buffer.alloc(1024));assert.deepEqual(resolver.readTgz(valid),[]);assert.throws(()=>resolver.readTgz(Buffer.concat([valid,gzipSync(Buffer.alloc(0))])));\n`;
    writeFileSync(join(consumer,"smoke.mjs"),smokeText,{flag:"wx",mode:0o600});
    const smoke=spawnSync(process.execPath,["smoke.mjs"],{cwd:consumer,env,encoding:"utf8",timeout:15000,maxBuffer:1024*1024});assert.equal(smoke.status,0,"actual installed SDK import/strict parser smoke failed");
    assert.ok(Object.values(pkg.exports).every(v=>readFileSync(join(installed,v.types)).length>0));
    receipt={sdkArchiveSha256:sdk.receipt.sha256,memberCount:sdk.receipt.members.length,exportCount:imports.length,parserMemberSha256:sdk.receipt.members.find(m=>m.path==="package/sdk/source-resolver.mjs").sha256,sdkOfflineInstall:true,importAllExports:true,typescriptRerun:false,published:false,applicationPackage:false,productionAuthority:false};
  }finally{const actual=lstatSync(root);assert.ok(actual.isDirectory()&&!actual.isSymbolicLink()&&actual.dev===identity.dev&&actual.ino===identity.ino&&realpathSync(root)===root,"fixture root identity changed");rmSync(root,{recursive:true,force:false});}
  assert.throws(()=>lstatSync(root),{code:"ENOENT"},"owned fixture root cleanup incomplete");
  console.log(JSON.stringify({...receipt,ownedFixtureCleanup:true}));
});
