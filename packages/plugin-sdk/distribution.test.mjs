import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { distributionArtifacts, packPrivate, writeDistribution } from "./distribution.mjs";
import { validateManifestText } from "./index.mjs";
import { acquirePluginPreview, inspectLocalHarnessPackage, readTgz, verifyPreviewConsent } from "./source-resolver.mjs";
const hash=(b,algo="sha256")=>createHash(algo).update(b).digest("hex");
const appVersion="0.14.0";
const bytes=(p)=>readFileSync(new URL(p,import.meta.url));
const local=(name)=>Object.fromEntries(["manifest.json","README.md"].map(n=>[n,bytes("../../examples/plugins/"+name+"/"+n)]));
const artifact=(name)=>distributionArtifacts().find(a=>a.filename.includes(name));
function digestPackage(files){
  const h=createHash("sha256");
  for(const n of ["manifest.json",...Object.keys(files).filter(k=>k!=="manifest.json").sort()]){
    const key=Buffer.from(n),data=files[n],len=Buffer.alloc(8);
    len.writeBigUInt64BE(BigInt(key.length));h.update(len).update(key);
    len.writeBigUInt64BE(BigInt(data.length));h.update(len).update(data);
  }
  return h.digest("hex");
}
function transport(routes){return async ({url})=>{
  assert.ok(Object.hasOwn(routes,url),"unexpected synthetic URL: "+url);
  const result=routes[url];return Buffer.isBuffer(result)?result:Buffer.from(JSON.stringify(result));
};}
function github(files){
  const base="https://api.github.com/repos/example/demo",commit="a".repeat(40);
  const routes={[base]:{full_name:"example/demo",default_branch:"main"}};
  const entries=Object.entries(files).map(([path,data])=>{
    const sha=hash(Buffer.concat([Buffer.from("blob "+data.length+"\0"),data]),"sha1");
    routes[base+"/git/blobs/"+sha]={sha,size:data.length,encoding:"base64",content:data.toString("base64")};
    return {path,mode:"100644",type:"blob",sha,size:data.length};
  });
  const raw=Buffer.concat([...entries].sort((a,b)=>Buffer.compare(Buffer.from(a.path),Buffer.from(b.path))).map(e=>Buffer.concat([Buffer.from("100644 "+e.path),Buffer.from([0]),Buffer.from(e.sha,"hex")])));
  const tree=hash(Buffer.concat([Buffer.from("tree "+raw.length),Buffer.from([0]),raw]),"sha1");
  routes[base+"/commits/"+commit]={sha:commit,commit:{tree:{sha:tree}}};
  routes[base+"/git/trees/"+tree]={sha:tree,truncated:false,tree:entries};
  return {routes,source:"https://github.com/example/demo/tree/"+commit};
}
function npm(a,name){const pkg="@giteverything/example-"+name,url="https://registry.npmjs.org/"+pkg+"/-/example-"+name+"-1.0.0.tgz";
  return {pkg,routes:{["https://registry.npmjs.org/"+encodeURIComponent(pkg)+"/1.0.0"]:{name:pkg,version:"1.0.0",dist:{tarball:url,integrity:a.receipt.integrity}},[url]:a.bytes},url};}

test("private distributables are byte reproducible, exact allowlist, no arbitrary paths",()=>{
  const a=distributionArtifacts(),b=distributionArtifacts();assert.deepEqual(a,b);assert.equal(a.length,6);
  const sdk=a[0];assert.equal(sdk.receipt.members.length,47);
  for(const name of ["DISTRIBUTION.md","examples/distribution-smoke.mjs","examples/distribution-smoke.mts"]){assert.ok(sdk.receipt.members.some(m=>m.path==="package/"+name));}
  for(const name of ["theme-resource.mjs","theme-resource.d.mts","capability-manifest.mjs","capability-manifest.d.mts","capability-manifest.schema.json"]){const path="package/plugin-api/"+name;assert.equal(sdk.receipt.members.find(m=>m.path===path).sha256,hash(bytes("../plugin-api/"+name)));}
  for(const name of ["capability-services.mjs","capability-services.d.mts","user-mode-host.mjs","user-mode-host.d.mts"]){const path="package/sdk/"+name;assert.equal(sdk.receipt.members.find(m=>m.path===path).sha256,hash(bytes("./"+name)));}
  assert.ok(sdk.receipt.members.every(m=>!/(?:test|fixture|demo|probe|node_modules|\.env|\.git)/.test(m.path)));
  assert.deepEqual(sdk.receipt.members.filter(m=>m.mode===0o755).map(m=>m.path),["package/sdk/harness-release-cli.mjs"]);
  const cli=a[1],api=a[2];
  assert.ok(cli.filename.startsWith("giteverything-plugin-cli-1.0.0-preview.2"));
  assert.ok(api.filename.startsWith("giteverything-plugin-api-1.0.0-preview.2"));
  for(const name of ["cli.mjs","pack.mjs","templates.mjs","test-contract.mjs"]){assert.equal(cli.receipt.members.find(m=>m.path==="package/cli/"+name).sha256,hash(bytes("../plugin-cli/"+name)));}
  assert.deepEqual(cli.receipt.members.filter(m=>m.mode===0o755).map(m=>m.path),["package/cli/cli.mjs"]);
  for(const name of ["index.mjs","index.d.mts","user-mode-host.schema.json"]){assert.equal(api.receipt.members.find(m=>m.path==="package/"+name).sha256,hash(bytes("../plugin-api/"+name)));}
  for(const item of a.slice(3)){
    const entries=readTgz(item.bytes);assert.deepEqual(entries.map(e=>e.name),["package/README.md","package/manifest.json","package/package.json"]);
    for(const e of entries){const m=item.receipt.members.find(m=>m.path===e.name);assert.equal(hash(e.data),m.sha256);assert.equal(e.data.length,m.size);}
    const pkg=JSON.parse(entries.find(e=>e.name.endsWith("package.json")).data);assert.equal(pkg.private,true);assert.equal(pkg.scripts,undefined);
  }
  for(const name of ["../bad","/root","x/../y","x/./y","x\\y"])assert.throws(()=>packPrivate([{name,bytes:Buffer.from("x"),mode:0o644}]));
  assert.throws(()=>packPrivate([{name:"Foo",bytes:Buffer.from("x"),mode:0o644},{name:"foo",bytes:Buffer.from("x"),mode:0o644}]));
});
for(const name of ["structured-dashboard","harness-descriptor","passive-workflow-guide"])test(`exact ${name} local, synthetic GitHub and npm sources converge on bytes`,async()=>{
  const files=local(name),a=artifact("example-"+name),g=github(files),n=npm(a,name);
  const validated=validateManifestText(files["manifest.json"].toString(),{appVersion});assert.ok(validated.ok);
  const githubPreview=await acquirePluginPreview(g.source,{appVersion,transport:transport(g.routes)});
  const npmPreview=await acquirePluginPreview("npm:"+n.pkg+"@1.0.0",{appVersion,transport:transport(n.routes)});
  for(const preview of [githubPreview,npmPreview]){
    assert.equal(preview.sourceLock.packageDigest,digestPackage(files));assert.equal(preview.sourceLock.signatureState,"unverified");
    assert.deepEqual({...preview.files},files);assert.equal(preview.manifest.permissions.length,0);
    const consent={approved:true,expectedLockDigest:preview.lockDigest,expectedPackageDigest:preview.sourceLock.packageDigest};
    assert.throws(()=>verifyPreviewConsent(preview,{...consent,approved:false}));
    assert.throws(()=>verifyPreviewConsent(preview,{...consent,expectedLockDigest:"0".repeat(64)}));
    assert.deepEqual({...verifyPreviewConsent(preview,consent).files},files);
  }
  assert.notEqual(githubPreview.lockDigest,npmPreview.lockDigest); // provenance differs
  if(name==="harness-descriptor"){
    const inspected=inspectLocalHarnessPackage(files,{appVersion});assert.equal(inspected.packageDigest,npmPreview.sourceLock.packageDigest);assert.equal(inspected.enableEligible,false);assert.equal(inspected.authority,false);
  }
  const tampered=Buffer.from(a.bytes);tampered[20]^=1;await assert.rejects(()=>acquirePluginPreview("npm:"+n.pkg+"@1.0.0",{appVersion,transport:transport({...n.routes,[n.url]:tampered})}),/npm-tarball-integrity/);
});
test("actual offline local npm install imports every existing SDK export; no scripts or credentials",()=>{
  const root=mkdtempSync(join(tmpdir(),"ge-sdk-pack-test-"));
  try{
    const out=join(root,"artifacts"),consumer=join(root,"consumer"),home=join(root,"home");mkdirSync(consumer);mkdirSync(home);
    writeDistribution(out);assert.throws(()=>writeDistribution(out));
    writeFileSync(join(consumer,"package.json"),JSON.stringify({name:"ge-private-sdk-test",version:"1.0.0",private:true,type:"module"}));
    const blank=join(home,"npmrc");writeFileSync(blank,"");const global=join(home,"global-npmrc");writeFileSync(global,"");
    const env={PATH:process.env.PATH,HOME:home,USERPROFILE:home,NPM_CONFIG_USERCONFIG:blank,NPM_CONFIG_GLOBALCONFIG:global,NPM_CONFIG_CACHE:join(home,"cache"),NPM_CONFIG_OFFLINE:"true",NPM_CONFIG_IGNORE_SCRIPTS:"true",NPM_CONFIG_AUDIT:"false",NPM_CONFIG_FUND:"false"};
    const sdk=distributionArtifacts()[0];const child=spawnSync("npm",["install","--ignore-scripts","--offline","--no-audit","--no-fund","--no-package-lock",join(out,sdk.filename)],{cwd:consumer,env,encoding:"utf8",timeout:30000});
    assert.equal(child.status,0,child.stderr||String(child.error));
    const installed=join(consumer,"node_modules/@giteverything/plugin-sdk");
    const walk=(dir,prefix="")=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name),prefix+e.name+"/"):[prefix+e.name]);
    const names=walk(installed).sort();assert.deepEqual(names,sdk.receipt.members.map(m=>m.path.slice(8)).sort());
    for(const m of sdk.receipt.members)assert.equal(hash(readFileSync(join(installed,m.path.slice(8)))),m.sha256);
    const pkg=JSON.parse(readFileSync(join(installed,"package.json")));assert.equal(pkg.private,true);assert.equal(pkg.scripts,undefined);
    const imports=Object.keys(pkg.exports).map(p=>"@giteverything/plugin-sdk"+(p==="."?"":p.slice(1)));
    writeFileSync(join(consumer,"smoke.mjs"),`import assert from 'node:assert/strict';\n${imports.map((id,i)=>`import * as m${i} from ${JSON.stringify(id)}; assert.ok(Object.keys(m${i}).length);`).join("\n")}\nassert.ok(m0.validateManifestText);\nimport {createCapabilityClient, projectCapabilityToolCatalog} from "@giteverything/plugin-sdk/capability-services";\nconst op = {name:"read-summary",kind:"request",request:{type:"null"},response:{type:"string",maxBytes:64},maxRequestBytes:16,maxResponseBytes:128,timeoutMs:1000};\nconst catalog = projectCapabilityToolCatalog([{capabilityId:"example.review",version:"1.0.0",operation:op,risk:"read"}]);\nassert.equal(catalog.tools.length,1);\nassert.equal(catalog.tools[0].name,"example.review.read-summary");\nassert.equal(catalog.tools[0].annotations.readOnlyHint,true);\nassert.equal(catalog.events.length,0);\nassert.throws(()=>createCapabilityClient(undefined,[]), /transport is unavailable/);\nconst client = createCapabilityClient({async discover(request){assert.deepEqual(request,{capabilityId:"example.review",versionRange:"1.0.0"});return {status:"unavailable",reason:"inactive"};},async invoke(){throw new Error("unexpected invoke");},async subscribe(){throw new Error("unexpected subscribe");}},[{capabilityId:"example.review",versionRange:"1.0.0",optional:true,operations:[{name:"read-summary",kind:"request"}]}]);\nassert.deepEqual(await client.discover("example.review","1.0.0"),{status:"unavailable",reason:"inactive",optional:true});\nconst themeManifest = ${JSON.stringify(JSON.parse(local("theme-resource")["manifest.json"]))};\nconst result = m0.validateManifestText(JSON.stringify(themeManifest), {appVersion: ${JSON.stringify(appVersion)}});\nassert.equal(result.ok, true);\nassert.equal(result.manifest.contributes.themes.length, 2);\nthemeManifest.contributes.themes[0].tokens.primary = "url(https://invalid)";\nassert.equal(m0.validateManifestText(JSON.stringify(themeManifest), {appVersion: ${JSON.stringify(appVersion)}}).ok,false);\n`);
    const smoke=spawnSync(process.execPath,["smoke.mjs"],{cwd:consumer,env,encoding:"utf8",timeout:15000});assert.equal(smoke.status,0,smoke.stderr||String(smoke.error));
    assert.ok(Object.values(pkg.exports).every(v=>readFileSync(join(installed,v.types)).length>0));
    // Compile a real consumer of the installed SDK tar, not the checkout's
    // source-relative declarations. No network or additional package install.
    writeFileSync(join(consumer,"theme-types.mts"),`import {validateManifestText, type ThemeResource, type DeclarativeManifest, type PassiveViewLocation, type ViewLocation, type PassiveViewNode, type StructuredView} from "@giteverything/plugin-sdk";\nimport {createCapabilityClient, projectCapabilityToolCatalog, type CapabilityClient, type CapabilityHostTransport, type CapabilityToolCatalogEntry} from "@giteverything/plugin-sdk/capability-services";\nconst host: CapabilityHostTransport = {async discover(){return {status:"unavailable",reason:"inactive"};},async invoke(){throw new Error("no authority");},async subscribe(){throw new Error("no authority");}};\nconst client: CapabilityClient = createCapabilityClient(host, []);\nconst entry: CapabilityToolCatalogEntry = {capabilityId:"example.review",version:"1.0.0",operation:{name:"read-summary",kind:"request",request:{type:"null"},response:{type:"string",maxBytes:64},maxRequestBytes:16,maxResponseBytes:128,timeoutMs:1000},risk:"read"};\nprojectCapabilityToolCatalog([entry]);\n// @ts-expect-error no provider ID in consumer-facing API\nclient.discover("example.review","1.0.0","provider-id");\nvoid client;\nconst palette: ThemeResource = ${JSON.stringify(JSON.parse(local("theme-resource")["manifest.json"]).contributes.themes[0])};\nconst check = (manifest: DeclarativeManifest): ThemeResource[] | undefined => manifest.contributes.themes;\nvalidateManifestText(JSON.stringify(palette), {appVersion: "0.14.0"});\nvoid check;\nconst slot: PassiveViewLocation = "mr.diff";\nconst location: ViewLocation = slot;\nconst node: PassiveViewNode = { id:"progress",type:"progress",label:"Progress",value:50 };\nconst passive: StructuredView = { id:"fixture",title:"Guide",kind:"structured",location:slot,nodes:[node] };\n// @ts-expect-error passive view command buttons are forbidden\nconst bad: StructuredView = { id:"fixture",title:"Guide",kind:"structured",location:slot,nodes:[{id:"command",type:"button",label:"Command",enabled:false,commandId:"repo.changes"}] };\nvoid location;void passive;void bad;\n`);
    const compiler=fileURLToPath(new URL("../../node_modules/typescript/bin/tsc",import.meta.url));
    const types=spawnSync(process.execPath,[compiler,"--strict","--noEmit","--target","ES2023","--module","NodeNext","--moduleResolution","NodeNext","theme-types.mts"],{cwd:consumer,env,encoding:"utf8",timeout:30000});
    assert.equal(types.status,0,types.stdout+types.stderr||String(types.error));

  }finally{rmSync(root,{recursive:true,force:true});}
});
