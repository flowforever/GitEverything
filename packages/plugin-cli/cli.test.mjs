import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, chmod, rm, readFile, link, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readGepluginZip, acquirePluginPreview, verifyPreviewConsent } from "../plugin-sdk/source-resolver.mjs";
import { CAPABILITIES, MANIFEST_LIMIT_BYTES, versionSatisfies } from "../plugin-api/index.mjs";
import { validateManifestText } from "../plugin-sdk/index.mjs";
import { HARNESS_CAPABILITIES } from "../plugin-sdk/harness-reference.mjs";
import schema from "../plugin-api/manifest.schema.json" with { type:"json" };
import { makeTemplate } from "./templates.mjs";
const cli=fileURLToPath(new URL("./cli.mjs",import.meta.url));
const appVersion="0.15.111";
const make=()=>makeTemplate("example.test","review-skill");
const check=value=>validateManifestText(JSON.stringify(value),{appVersion});
const run=(...args)=>spawnSync(process.execPath,[cli,...args],{encoding:"utf8"});
async function fixture(fn){
  const root=await mkdtemp(join(tmpdir(),"ge-plugin-cli-test-"));
  try {await fn(root);} finally{await rm(root,{recursive:true,force:true});}
}
test("all committed declarative example directories pass the actual CLI",()=>{
  for(const name of ["review-skill-pack","repo-dashboard","mywork-dashboard","structured-dashboard"]){
    const path=fileURLToPath(new URL("../../examples/plugins/"+name,import.meta.url));
    const result=run("validate",path,"--app-version",appVersion);
    assert.equal(result.status,0,result.stderr);
    const nativePreviewEngine=run("validate",path,"--app-version","0.14.0");
    assert.equal(nativePreviewEngine.status,0,nativePreviewEngine.stderr);
    assert.deepEqual(JSON.parse(result.stdout),{ok:true,id:"example."+name,version:"1.0.0",enableEligible:true,scope:"declarative-preview-validation-only"});
  }
});
test("template init creates only an inert manifest and refuses overwrite",()=>fixture(async root=>{
  const dir=join(root,"new");
  const result=run("init","acme.demo","--template","review-skill","--directory",dir);
  assert.equal(result.status,0,result.stderr);
  const original=await readFile(join(dir,"manifest.json"),"utf8");
  assert.equal(run("validate",dir,"--app-version",appVersion).status,0);
  assert.notEqual(run("init","acme.demo","--template","repo-dashboard","--directory",dir).status,0);
  assert.equal(await readFile(join(dir,"manifest.json"),"utf8"),original);
}));
test("no unimplemented commands pretend to install, run, sign or publish",()=>{
  for(const name of ["dev","test","sign","publish","install","run"])
    assert.equal(run(name).status,2);
});
test("root symlink and nested symlink, JS entries, executable files, malformed UTF8 refused",()=>fixture(async root=>{
  const pkg=join(root,"pkg");await mkdir(pkg);
  const manifest=join(pkg,"manifest.json");await writeFile(manifest,JSON.stringify(make()));
  const valid=()=>run("validate",pkg,"--app-version",appVersion);
  assert.equal(valid().status,0);
  const link=join(root,"link");await symlink(pkg,link,"dir");
  assert.notEqual(run("validate",link,"--app-version",appVersion).status,0);
  const extra=join(pkg,"README.md");await symlink(manifest,extra);
  assert.notEqual(valid().status,0);await rm(extra);
  await writeFile(join(pkg,"index.js"),"throw new Error('never executed')");
  assert.notEqual(valid().status,0);await rm(join(pkg,"index.js"));
  await chmod(manifest,0o755);assert.notEqual(valid().status,0);await chmod(manifest,0o644);
  await writeFile(extra,Buffer.from([0xff]));assert.notEqual(valid().status,0);
}));
test("manifest text is bounded, strict JSON duplicate (including escaped keys), no invalid Unicode",()=>{
  assert.equal(validateManifestText(" ".repeat(MANIFEST_LIMIT_BYTES+1),{appVersion}).ok,false);
  const duplicate=JSON.stringify(make()).replace('"schemaVersion":1','"schemaVersion":1,"schema\\u0056ersion":1');
  assert.deepEqual(validateManifestText(duplicate,{appVersion}),{ok:false,issues:[{path:"$",code:"duplicate-key"}]});
  const value=make();value.displayName="\ud800";assert.equal(check(value).ok,false);
  assert.equal(validateManifestText("[".repeat(100)+"0"+"]".repeat(100),{appVersion}).ok,false);
});
test("strict publisher identity, stable versions, Unicode byte lengths, no controls",()=>{
  for(const [key,value] of [["id","other.test"],["id","example.test.extra"],["version","1.0.0-beta"],["version","01.0.0"],["displayName","é".repeat(61)],["displayName","title\n"],["displayName"," "]]) {
    const m=make();m[key]=value;assert.equal(check(m).ok,false,key+":"+value);
  }
});
test("compatible exact, caret incl zero-major and bounded pair; no wildcard or prerelease manifest",()=>{
  for(const [v,r,expected] of [["0.15.111",">=0.14.0 <1.0.0",true],["1.0.0","^1.0.0",true],["2.0.0","^1.0.0",false],["0.15.111","^0.14.0",false],["0.0.1","^0.0.1",true],["0.0.2","^0.0.1",false],["1.0.0","*",false],["1.0.0","1.0.0",true],["1.0.0","1.0.0\n",false]])assert.equal(versionSatisfies(v,r),expected);
  const m=make();m.engines.gitEverything="^1.0.0";assert.equal(check(m).ok,false);
  m.engines.gitEverything=">=0.14.0 <1.0.0";m.engines.pluginApi="^2.0.0";assert.equal(check(m).ok,false);
  assert.equal(validateManifestText(JSON.stringify(make()),{appVersion:"0.15.111-preview.1"}).ok,true);
});
test("recognized requested permissions are metadata only and block preview enabling",()=>{
  for(const capability of CAPABILITIES){
    const m=make();m.permissions=[{capability,scope:"activeRevision"}];const result=check(m);assert.equal(result.ok,true,capability);assert.equal(result.enableEligible,false);
  }
  const m=make();m.permissions=[{capability:"snapshot.read",scope:"../path"}];assert.equal(check(m).ok,false);
  m.permissions=[{capability:"unknown",scope:"activeRevision"}];assert.equal(check(m).ok,false);
  m.permissions=[{capability:"snapshot.read",scope:"activeRevision"},{scope:"activeRevision",capability:"snapshot.read"}];assert.equal(check(m).ok,false);
});
test("runtime and executable/DOM action injection rejected, never execute prompt",()=>{
  for(const mutate of [
    m=>m.runtime={kind:"wasm-component",entry:"component.wasm"},
    m=>m.runtime={kind:"declarative",entry:"index.js"},
    m=>m.activationEvents=["onStartup"],
    m=>m.contributes.commands=[{id:"run",command:"anything"}],
    m=>m.contributes.reviewProfiles[0].handler="script.js",
    m=>m.__proto__=null,
  ].slice(0,5)){const m=make();mutate(m);assert.equal(check(m).ok,false);}
  const m=make();m.contributes.reviewProfiles.push(m.contributes.reviewProfiles[0]);assert.equal(check(m).ok,false);
  const dashboard=makeTemplate("example.test","repo-dashboard");
  dashboard.contributes.views[0].sections[0].items[0].href="https://example.com";
  assert.equal(check(dashboard).ok,false);
});
test("documentation files inert and no live status claim in dashboard",()=>fixture(async root=>{
  await writeFile(join(root,"manifest.json"),JSON.stringify(makeTemplate("example.test","repo-dashboard")));
  await writeFile(join(root,"README.md"),"# static docs");
  assert.equal(run("validate",root,"--app-version",appVersion).status,0);
  await mkdir(join(root,"assets"));
  assert.notEqual(run("validate",root,"--app-version",appVersion).status,0);
}));

test("versioned inert Harness descriptor validates through actual CLI without enable eligibility",()=>fixture(async root=>{
  const manifest=JSON.parse(await readFile(new URL("../../examples/plugins/harness-descriptor/manifest.json",import.meta.url),"utf8"));
  assert.deepEqual(schema.$defs.harnessDescriptor.properties.capabilities.items.enum,[...HARNESS_CAPABILITIES]);
  for(const provider of ["opencode","pi"]){
    const m=structuredClone(manifest);m.contributes.agentAdapters[0].provider=provider;
    const valid=check(m);assert.equal(valid.ok,true);assert.equal(valid.enableEligible,false);
    await writeFile(join(root,"manifest.json"),JSON.stringify(m));
    const out=run("validate",root,"--app-version",appVersion);assert.equal(out.status,0,out.stderr);
    assert.deepEqual(JSON.parse(out.stdout),{ok:true,id:m.id,version:m.version,enableEligible:false,scope:"harness-descriptor-validation-only"});
  }
  for(const mutate of [
    m=>m.contributes.agentAdapters[0].provider="python",
    m=>m.schemaVersion=1,m=>m.contributes.agentAdapters=null,m=>m.contributes.agentAdapters=[],
    m=>m.contributes.agentAdapters.push(m.contributes.agentAdapters[0]),
    m=>m.contributes.views=makeTemplate("example.test","repo-dashboard").contributes.views,
    m=>m.permissions=[{capability:"ai.run",scope:"activeRepo"}],
    m=>m.contributes.agentAdapters[0].provider="codex",
    m=>m.contributes.agentAdapters[0].providerVersion="latest",
    m=>m.contributes.agentAdapters[0].providerVersion="1.2.4294967296",
    m=>m.contributes.agentAdapters[0].protocolVersion=2,
    m=>m.contributes.agentAdapters[0].transport="https",
    m=>m.contributes.agentAdapters[0].declaredProfileSha256="A".repeat(64),
    m=>m.contributes.agentAdapters[0].capabilities=["sendMessage","sendMessage"],
    m=>m.contributes.agentAdapters[0].capabilities=["process.launch"],
    m=>m.contributes.agentAdapters[0].endpoint="http://localhost:1234",
    m=>m.contributes.agentAdapters[0].binPath="/bin/sh",
    m=>m.contributes.agentAdapters[0].grant="approved",
  ]){const bad=structuredClone(manifest);mutate(bad);assert.equal(check(bad).ok,false,JSON.stringify(bad));}
}));

test("My Work dashboard template and exact contribution slot stay inert",()=>fixture(async root=>{
  const dir=join(root,"mywork");
  const out=run("init","example.work","--template","mywork-dashboard","--directory",dir);
  assert.equal(out.status,0,out.stderr);
  const manifest=JSON.parse(await readFile(join(dir,"manifest.json"),"utf8"));
  assert.deepEqual(manifest.permissions,[]);assert.deepEqual(manifest.activationEvents,[]);
  assert.equal(manifest.contributes.views[0].location,"myWork.queue");
  assert.equal(manifest.contributes.views[0].kind,"dashboard");
  assert.equal(check(manifest).enableEligible,true);
  assert.equal(run("validate",dir,"--app-version","0.14.0").status,0);
  const old=makeTemplate("example.work","repo-dashboard");
  const combined=structuredClone(manifest);combined.contributes.views.push(old.contributes.views[0]);
  assert.equal(check(old).enableEligible,true);assert.equal(check(combined).ok,true);
  for(const location of ["mywork.queue","myWork.tab","mr.tab","repo.toolbar","commandPalette",null]){
    const bad=structuredClone(manifest);bad.contributes.views[0].location=location;
    assert.equal(check(bad).ok,false,String(location));
  }
  for(const [key,value] of [["kind","queue-provider"],["handler","run"],["url","https://example.invalid"],["query",{account:"all"}]]){
    const bad=structuredClone(manifest);bad.contributes.views[0][key]=value;assert.equal(check(bad).ok,false,key);
  }
  const duplicate=structuredClone(combined);duplicate.contributes.views[1].id=duplicate.contributes.views[0].id;
  assert.equal(check(duplicate).ok,false);
  const requested=structuredClone(manifest);requested.permissions=[{capability:"forge.read",scope:"activeAccount"}];
  assert.equal(check(requested).ok,true);assert.equal(check(requested).enableEligible,false);
  const descriptor=JSON.parse(await readFile(new URL("../../examples/plugins/harness-descriptor/manifest.json",import.meta.url),"utf8"));
  descriptor.contributes.views=manifest.contributes.views;assert.equal(check(descriptor).ok,false);
}));

test("structured view template validates exact host nodes, bounds, surface routes and refuses executable/ambiguous input",()=>fixture(async root=>{
  const dir=join(root,"structured");const result=run("init","example.structured","--template","structured-dashboard","--directory",dir);
  assert.equal(result.status,0,result.stderr);
  const manifest=JSON.parse(await readFile(join(dir,"manifest.json"),"utf8"));
  assert.equal(check(manifest).enableEligible,true);assert.deepEqual(manifest.permissions,[]);
  assert.equal(run("validate",dir,"--app-version","0.14.0").status,0);
  for(const mutate of [
    m=>m.contributes.views[0].sections=[],
    m=>m.contributes.views[0].nodes=null,
    m=>m.contributes.views[0].nodes=[],
    m=>m.contributes.views[0].nodes.push(...Array.from({length:17},(_,i)=>({type:"progress",id:"p"+i,label:"Progress",value:1}))),
    m=>m.contributes.views[0].nodes[0].type="html",
    m=>m.contributes.views[0].nodes[0].rows[0].cells=["wrong"],
    m=>m.contributes.views[0].nodes[0].rows.push(m.contributes.views[0].nodes[0].rows[0]),
    m=>m.contributes.views[0].nodes[0].columns.push(m.contributes.views[0].nodes[0].columns[0]),
    m=>m.contributes.views[0].nodes[0].rows[0].cells[0]="é".repeat(257),
    m=>m.contributes.views[0].nodes[0].rows[0].cells[0]="x\u0000",
    m=>m.contributes.views[0].nodes[1].id=m.contributes.views[0].nodes[0].id,
    m=>m.contributes.views[0].nodes[1].value=101,
    m=>m.contributes.views[0].nodes[1].value=0.5,
    m=>m.contributes.views[0].nodes[1].value="50",
    m=>m.contributes.views[0].nodes[2].enabled="true",
    m=>m.contributes.views[0].nodes[2].commandId="https://example.invalid",
    m=>m.contributes.views[0].nodes[2].commandId="myWork.mine",
    m=>m.contributes.views[0].nodes[2].handler="execute",
    m=>m.contributes.views[1].nodes[1].commandId="repo.history",
  ]){const bad=structuredClone(manifest);mutate(bad);assert.equal(check(bad).ok,false,JSON.stringify(bad).slice(0,200));}
  const requested=structuredClone(manifest);requested.permissions=[{capability:"command.register",scope:"activeRepo"}];assert.equal(check(requested).enableEligible,false);
}));

const sha256=b=>createHash("sha256").update(b).digest("hex");
const pack=(dir,out,version=appVersion)=>run("pack",dir,"--app-version",version,"--out",out);
test("pack produces byte-reproducible strict .geplugin archives with exact raw contents and inert receipt",()=>fixture(async root=>{
  for(const name of ["review-skill-pack","repo-dashboard","mywork-dashboard","structured-dashboard","theme-resource","passive-workflow-guide","harness-descriptor","markdown-stack-guide"]){
    const dir=fileURLToPath(new URL("../../examples/plugins/"+name,import.meta.url)),a=join(root,name+".geplugin"),b=join(root,name+"-2.geplugin");
    const first=pack(dir,a),second=pack(dir,b);
    assert.equal(first.status,0,first.stderr);assert.equal(second.status,0,second.stderr);
    const bytes=await readFile(a),other=await readFile(b),receipt=JSON.parse(first.stdout);
    assert.deepEqual(bytes,other);assert.deepEqual(receipt,JSON.parse(second.stdout));
    assert.equal(receipt.archiveSha256,sha256(bytes));assert.equal(receipt.bytes,bytes.length);
    assert.equal(receipt.scope,"inert-package-archive-only");
    for(const field of ["signed","published","installed","runtimeAuthority"])assert.equal(receipt[field],false);
    assert.equal(receipt.enableEligible,name!=="harness-descriptor");
    const files=(await readdir(dir)).sort(),entries=readGepluginZip(bytes);
    assert.deepEqual(entries.map(e=>e.name),files);
    for(const entry of entries){assert.equal(entry.isDir,false);assert.deepEqual(entry.data,await readFile(join(dir,entry.name)));}
    assert.notEqual(pack(dir,a).status,0);assert.deepEqual(await readFile(a),bytes);
  }
}));
test("actual produced archive converges with immutable GitHub asset acquisition and exact Core content digest",()=>fixture(async root=>{
  const dir=join(root,"source");await mkdir(dir);
  const manifest=Buffer.from(JSON.stringify(make())+"\n"),doc=Buffer.from("# Exact UTF-8 文档\r\n");
  await writeFile(join(dir,"manifest.json"),manifest);await writeFile(join(dir,"README.md"),doc);
  const out=join(root,"review.geplugin"),result=pack(dir,out);
  assert.equal(result.status,0,result.stderr);const receipt=JSON.parse(result.stdout),archive=await readFile(out);
  const base="https://api.github.com/repos/example/demo",commit="a".repeat(40),tree="b".repeat(40);
  const routes={
    [base+"/releases/tags/v1"]:{id:77,tag_name:"v1",assets:[{id:99,name:"review.geplugin",state:"uploaded",size:archive.length,digest:"sha256:"+receipt.archiveSha256}]},
    [base+"/commits/v1"]:{sha:commit,commit:{tree:{sha:tree}}},
    [base+"/releases/assets/99"]:archive,
  };
  const transport=async({url})=>{assert.ok(Object.hasOwn(routes,url));const data=routes[url];return Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data));};
  const preview=await acquirePluginPreview("https://github.com/example/demo/releases/download/v1/review.geplugin",{appVersion,transport});
  assert.equal(preview.sourceLock.packageDigest,receipt.packageDigest);
  assert.equal(preview.sourceLock.signatureState,"unverified");assert.deepEqual({...preview.files},{"manifest.json":manifest,"README.md":doc});
  assert.throws(()=>verifyPreviewConsent(preview,{approved:false,expectedLockDigest:preview.lockDigest,expectedPackageDigest:receipt.packageDigest}));
  const damaged=Buffer.from(archive);damaged[40]^=1;assert.throws(()=>readGepluginZip(damaged));
}));
test("pack never creates output on unrecognized, incompatible or redirected inputs; refuses output aliases",()=>fixture(async root=>{
  const pkg=join(root,"pkg");await mkdir(pkg);const manifest=join(pkg,"manifest.json"),out=join(root,"new.geplugin");
  await writeFile(manifest,JSON.stringify(make()));
  const rejected=async()=>{assert.notEqual(pack(pkg,out).status,0);assert.ok(!(await readdir(root)).includes("new.geplugin"));};
  await writeFile(join(pkg,"index.js"),"never execute");await rejected();await rm(join(pkg,"index.js"));
  const extra=join(pkg,"README.md");
  await writeFile(extra,Buffer.from([0xff]));await rejected();await rm(extra);
  await writeFile(extra,Buffer.alloc(64*1024+1));await rejected();await rm(extra);
  await link(manifest,extra);await rejected();await rm(extra);
  await symlink(manifest,extra);await rejected();await rm(extra);
  if(process.platform!=="win32"){await chmod(manifest,0o755);await rejected();await chmod(manifest,0o644);}
  await writeFile(join(pkg,"LICENSE"),"one");await writeFile(join(pkg,"LICENSE.txt"),"two");await rejected();await rm(join(pkg,"LICENSE"));await rm(join(pkg,"LICENSE.txt"));
  assert.notEqual(pack(pkg,out,"2.0.0").status,0);assert.ok(!(await readdir(root)).includes("new.geplugin"));
  const linked=join(root,"link");await symlink(pkg,linked,"dir");assert.notEqual(pack(linked,out).status,0);
  assert.notEqual(pack(pkg,join(pkg,"inside.geplugin")).status,0);assert.notEqual(pack(pkg,join(root,"wrong.zip")).status,0);
  assert.notEqual(pack(pkg,join(linked,"redirected.geplugin")).status,0);
  await writeFile(out,"already exists");assert.notEqual(pack(pkg,out).status,0);assert.equal(await readFile(out,"utf8"),"already exists");
  const outputLink=join(root,"alias.geplugin");await symlink(out,outputLink);assert.notEqual(pack(pkg,outputLink).status,0);assert.equal(await readFile(out,"utf8"),"already exists");
}));

const contractTest=(dir,version=appVersion)=>run("test",dir,"--app-version",version);
const noAuthority=receipt=>{
  assert.equal(receipt.scope,"offline-package-contract-test-only");
  assert.equal(receipt.runtimeTests,"not-run");
  assert.equal(receipt.nativeAppTests,"not-run");
  for(const key of ["signed","published","installed","runtimeAuthority"])assert.equal(receipt[key],false);
};
test("offline contract test checks exact eight supported samples against deterministic pack without source writes",()=>fixture(async root=>{
  for(const name of ["review-skill-pack","repo-dashboard","mywork-dashboard","structured-dashboard","theme-resource","passive-workflow-guide","harness-descriptor","markdown-stack-guide"]){
    const dir=fileURLToPath(new URL("../../examples/plugins/"+name,import.meta.url));
    const names=(await readdir(dir)).sort();
    const before=await Promise.all(names.map(async n=>[n,await readFile(join(dir,n))]));
    const first=contractTest(dir),second=contractTest(dir);
    assert.equal(first.status,0,first.stderr);assert.equal(second.status,0,second.stderr);
    assert.equal(first.stdout,second.stdout);assert.equal(first.stderr,"");
    const receipt=JSON.parse(first.stdout);assert.ok(receipt.ok);noAuthority(receipt);
    assert.deepEqual(receipt.checks,{packageLayout:"pass",manifestAndCompatibility:"pass",deterministicArchive:"pass",archiveReadback:"pass"});
    assert.equal(receipt.enableEligible,name!=="harness-descriptor");
    assert.deepEqual(receipt.warnings,name==="harness-descriptor"?["inert-harness-descriptor-not-enable-eligible"]:[]);
    assert.deepEqual((await readdir(dir)).sort(),names);
    for(const [n,raw] of before)assert.deepEqual(await readFile(join(dir,n)),raw);
    assert.deepEqual(await readdir(root),[]);
    const out=join(root,name+".geplugin"),packed=pack(dir,out);assert.equal(packed.status,0,packed.stderr);
    const p=JSON.parse(packed.stdout);assert.deepEqual(receipt.archive,{bytes:p.bytes,sha256:p.archiveSha256,packageDigest:p.packageDigest});
    await rm(out);
  }
}));
test("offline test passes valid requested-permission manifest but never grants or claims enablement",()=>fixture(async root=>{
  const manifest=make();manifest.permissions=[{capability:"snapshot.read",scope:"activeRepo"}];
  await writeFile(join(root,"manifest.json"),JSON.stringify(manifest));
  const result=contractTest(root);assert.equal(result.status,0,result.stderr);
  const receipt=JSON.parse(result.stdout);noAuthority(receipt);
  assert.equal(receipt.enableEligible,false);assert.deepEqual(receipt.warnings,["requested-permissions-not-enable-eligible"]);
  assert.deepEqual(await readdir(root),["manifest.json"]);
}));
test("offline test emits bounded schema and compatibility diagnostics without raw package values",()=>fixture(async root=>{
  const p=join(root,"manifest.json");
  const denied=async(raw,expected,version=appVersion)=>{
    await writeFile(p,raw);
    const result=contractTest(root,version);assert.notEqual(result.status,0);assert.equal(result.stdout,"");
    const r=JSON.parse(result.stderr);assert.equal(r.ok,false);noAuthority(r);
    assert.equal(r.code,"manifest-contract-failed");
    assert.deepEqual(r.checks,{packageLayout:"pass",manifestAndCompatibility:"fail",deterministicArchive:"not-run",archiveReadback:"not-run"});
    assert.match(r.hint,/Correct the listed manifest fields/);
    assert.ok(r.issues.some(x=>x.code===expected));assert.ok(!result.stderr.includes("DO_NOT_LEAK_TEST_CANARY"));
    assert.deepEqual(await readFile(p),Buffer.from(raw));assert.deepEqual(await readdir(root),["manifest.json"]);
    return r;
  };
  await denied('{"schemaVersion":1,"schemaVersion":2}',"duplicate-key");
  await denied(JSON.stringify(make()),"incompatible-engine","2.0.0");
  const malformed={...make(),unknownSecret:"DO_NOT_LEAK_TEST_CANARY"};
  await denied(JSON.stringify(malformed),"unknown-field");
  const many=make();many.contributes.reviewProfiles=Array.from({length:16},()=>({id:"DO_NOT_LEAK_TEST_CANARY",title:"",prompt:""}));
  const r=await denied(JSON.stringify(many),"string-format");
  assert.ok(r.issueCount>32);assert.equal(r.issuesTruncated,true);assert.equal(r.issues.length,32);
  const rust={...make(),runtime:{kind:"wasm-component"}};
  await denied(JSON.stringify(rust),"invalid-literal");
}));
test("offline test rejects executable and unsupported resources, aliases and malformed docs without running or writing anything",()=>fixture(async root=>{
  const pkg=join(root,"pkg"),manifest=join(pkg,"manifest.json"),readme=join(pkg,"README.md");
  await mkdir(pkg);await writeFile(manifest,JSON.stringify(make()));
  const denied=async(code,input=pkg)=>{
    const before=(await readdir(pkg)).sort(),result=contractTest(input);
    assert.notEqual(result.status,0);assert.equal(result.stdout,"");
    const r=JSON.parse(result.stderr);assert.equal(r.code,code);assert.equal(r.ok,false);noAuthority(r);
    assert.deepEqual(r.checks,{packageLayout:"fail",manifestAndCompatibility:"not-run",deterministicArchive:"not-run",archiveReadback:"not-run"});
    assert.ok(r.hint.length>0);assert.ok(!result.stderr.includes(root));
    assert.deepEqual((await readdir(pkg)).sort(),before);
    assert.ok(!(await readdir(root)).includes("ran"));
    return r;
  };
  const script=join(pkg,"package.json");
  await writeFile(script,JSON.stringify({scripts:{test:"touch ../ran"}}));
  const r=await denied("unexpected-package-entry");assert.match(r.hint,/Executable Rust\/WASM\/native-sidecar/);
  await rm(script);
  await writeFile(join(pkg,"component.wasm"),Buffer.from([0,97,115,109]));
  await denied("unexpected-package-entry");await rm(join(pkg,"component.wasm"));
  await writeFile(readme,Buffer.from([0xff]));await denied("invalid-package-file");await rm(readme);
  await writeFile(readme,Buffer.alloc(64*1024+1));await denied("invalid-package-file");await rm(readme);
  await link(manifest,readme);await denied("invalid-package-file");await rm(readme);
  await symlink(manifest,readme);await denied("invalid-package-file");await rm(readme);
  if(process.platform!=="win32"){await chmod(manifest,0o755);await denied("invalid-package-file");await chmod(manifest,0o644);}
  await writeFile(join(pkg,"LICENSE"),"one");await writeFile(join(pkg,"LICENSE.txt"),"two");await denied("duplicate-license");
  await rm(join(pkg,"LICENSE"));await rm(join(pkg,"LICENSE.txt"));
  const alias=join(root,"alias");await symlink(pkg,alias,"dir");await denied("invalid-package-directory",alias);
  const reference=fileURLToPath(new URL("../../examples/plugins/rust-worktree-status-reference",import.meta.url));
  assert.notEqual(contractTest(reference).status,0);
  assert.equal(run("test",pkg,"--out",join(root,"new.geplugin")).status,2);
  assert.deepEqual((await readdir(root)).sort(),["alias","pkg"]);
}));
test("independent test roundtrip verifier rejects tampered archive bytes, mismatched snapshot/digest and authority flags",async()=>{
  const {packGeplugin}=await import("./pack.mjs");
  const {verifyPackedSnapshot,testPackageFiles}=await import("./test-contract.mjs");
  const files={"manifest.json":Buffer.from(JSON.stringify(make())),"README.md":Buffer.from("Exact notes")};
  const {archive,receipt}=packGeplugin(files,appVersion);
  assert.doesNotThrow(()=>verifyPackedSnapshot(files,archive,receipt));
  for(const [invalid,code] of [[{},"unexpected-package-entry"],[{...files,"component.wasm":Buffer.from([0])},"unexpected-package-entry"],[{...files,"README.md":Buffer.from([0xff])},"invalid-package-file"]]){
    const result=testPackageFiles(invalid,appVersion);assert.equal(result.ok,false);assert.equal(result.code,code);assert.equal(result.checks.packageLayout,"fail");noAuthority(result);
  }
  const damaged=Buffer.from(archive);damaged[40]^=1;
  assert.throws(()=>verifyPackedSnapshot(files,damaged,receipt));
  assert.throws(()=>verifyPackedSnapshot({...files,"README.md":Buffer.from("other")},archive,receipt));
  assert.throws(()=>verifyPackedSnapshot(files,archive,{...receipt,packageDigest:"b".repeat(64)}));
  assert.throws(()=>verifyPackedSnapshot(files,archive,{...receipt,archiveSha256:"a".repeat(64)}));
  assert.throws(()=>verifyPackedSnapshot(files,archive,{...receipt,runtimeAuthority:true}));
});
