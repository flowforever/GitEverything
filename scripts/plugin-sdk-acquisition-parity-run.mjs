/** Actual selected CLI storage tests and isolated SDK install/export proof. */
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdirSync,writeFileSync,readdirSync,realpathSync,rmSync,lstatSync,existsSync} from "node:fs";
import {dirname,join} from "node:path";
const proof=process.argv[2],temp=realpathSync(process.env.RUNNER_TEMP);
assert.equal(process.argv.length,3);assert.equal(proof,join(temp,"ge-sdk-acquisition-parity-proof"));assert.equal(realpathSync(proof),proof);assert.ok(lstatSync(proof).isDirectory());
const privateRoot=join(temp,"ge-sdk-acquisition-storage-fixtures");
mkdirSync(privateRoot,{mode:0o700});const rootIdentity=lstatSync(privateRoot);assert.equal(realpathSync(privateRoot),privateRoot);const fixtures=join(privateRoot,"fixtures"),home=join(privateRoot,"home");mkdirSync(fixtures,{mode:0o700});mkdirSync(home,{mode:0o700});
const env={PATH:dirname(process.execPath)+":/usr/bin:/bin",HOME:home,USERPROFILE:home,TMPDIR:fixtures,NO_COLOR:"1",FORCE_COLOR:"0",LANG:"C.UTF-8"};
const names=[
 "pack produces byte-reproducible strict .geplugin archives with exact raw contents and inert receipt",
 "actual produced archive converges with immutable GitHub asset acquisition and exact Core content digest",
 "pack never creates output on unrecognized, incompatible or redirected inputs; refuses output aliases",
 "offline contract test checks exact eight supported samples against deterministic pack without source writes",
 "offline test passes valid requested-permission manifest but never grants or claims enablement",
 "offline test emits bounded schema and compatibility diagnostics without raw package values",
 "offline test rejects executable and unsupported resources, aliases and malformed docs without running or writing anything",
 "independent test roundtrip verifier rejects tampered archive bytes, mismatched snapshot/digest and authority flags"
];
const escaped=s=>s.replace(/[.*+?^\${}()|[\]\\]/g,"\\$&");
function run(file,expected,label){
 const pattern="^(?:"+expected.map(escaped).join("|")+")$";
 const r=spawnSync(process.execPath,["--test","--test-reporter=spec","--test-name-pattern="+pattern,file],{env,encoding:"utf8",timeout:180000,maxBuffer:2*1024*1024});
 const log=(r.stdout??"")+(r.stderr??"");writeFileSync(join(proof,label+".log"),log,{flag:"wx",mode:0o600});
 assert.equal(r.status,0,"exact selected test failed: "+label);
 const rows=log.split(/\r?\n/);assert.ok(rows.includes("ℹ tests "+expected.length)&&rows.includes("ℹ pass "+expected.length)&&rows.includes("ℹ fail 0")&&rows.includes("ℹ skipped 0"));
 const passed=rows.filter(x=>x.startsWith("✔ "));assert.equal(passed.length,expected.length);
 for(const n of expected)assert.equal(passed.filter(x=>x.startsWith("✔ "+n+" (")).length,1);
 assert.deepEqual(readdirSync(fixtures),[],"isolated fixture cleanup incomplete");
 return rows;
}
let storageReceipt;
try{
 run("packages/plugin-cli/cli.test.mjs",names,"cli-storage");
 const rows=run("scripts/plugin-sdk-acquisition-parity-storage.mjs",["actual offline SDK storage install and exact export import; TypeScript not rerun"],"sdk-storage");
 const actual=rows.filter(x=>x.startsWith("{")&&x.endsWith("}"));assert.equal(actual.length,1);
 const receipt=JSON.parse(actual[0]);assert.ok(/^[a-f0-9]{64}$/.test(receipt.sdkArchiveSha256));assert.equal(receipt.memberCount,34);assert.equal(receipt.exportCount,8);assert.equal(receipt.parserMemberSha256,"0c3926121f4b2586e4d11d9f9d605b4595eddda98db36869ebb6834602e2ee40");assert.equal(receipt.sdkOfflineInstall,true);assert.equal(receipt.importAllExports,true);assert.equal(receipt.typescriptRerun,false);assert.equal(receipt.published,false);assert.equal(receipt.applicationPackage,false);assert.equal(receipt.productionAuthority,false);
 storageReceipt=receipt;
}finally{const current=lstatSync(privateRoot);assert.ok(current.isDirectory()&&!current.isSymbolicLink()&&current.dev===rootIdentity.dev&&current.ino===rootIdentity.ino&&realpathSync(privateRoot)===privateRoot,"fixture root identity changed");rmSync(privateRoot,{recursive:true,force:true});}
assert.equal(existsSync(privateRoot),false,"fixture cleanup incomplete");
 writeFileSync(join(proof,"receipt.json"),JSON.stringify({scope:"offline-sdk-storage-only",cliStorageChecks:8,offlineSdkStorageChecks:1,typescriptRerun:false,nativeTests:false,applicationPackage:false,workerLaunch:false,providerLaunch:false,productionAuthority:false,priorLocalResolverChecks:14,priorLocalDistributionConvergence:3,priorLocalInertExampleReadback:8,unrelatedRerun:false,privateFixtureCleanup:true,storageReceipt},null,2)+"\n",{flag:"wx",mode:0o600});
