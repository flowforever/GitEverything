import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,copyFileSync,realpathSync,rmSync,linkSync,symlinkSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync,execFileSync} from "node:child_process";
import {createHash,generateKeyPairSync,sign} from "node:crypto";
import {inspectHarnessTrustInputs} from "./harness-trust.mjs";

const cli=fileURLToPath(new URL("./harness-release-cli.mjs",import.meta.url));
const sha=b=>createHash("sha256").update(b).digest("hex");
const key=()=>{const {privateKey,publicKey}=generateKeyPairSync("ed25519");return {privateKey,publicKey:publicKey.export({type:"spki",format:"der"}).subarray(-32).toString("hex")};};
function signed(role,body,key){
  const domain=role==="profile"?"GitEverything External Harness Provider Profile V2\0":"GitEverything External Harness Package Binding V1\0";
  const bytes=Buffer.from(body),len=Buffer.alloc(4);len.writeUInt32BE(bytes.length);
  return sign(null,Buffer.concat([Buffer.from(domain),len,bytes]),key.privateKey);
}
const launch=(mode,root,...other)=>spawnSync(process.execPath,[cli,mode,root,...other],{timeout:5000,maxBuffer:1024*1024,encoding:"utf8"});
const success=result=>{assert.equal(result.error,undefined);assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,"");return JSON.parse(result.stdout);};
function deny(result){
  assert.equal(result.error,undefined);assert.equal(result.status,1);assert.equal(result.stdout,"");assert.match(result.stderr,/^harness-release(?:-cli)?:/);
}
function fixture(t,provider="opencode",expired=false){
  const parent=realpathSync(mkdtempSync(join(tmpdir(),"ge-reference-release-")));
  t.after(()=>rmSync(parent,{recursive:true,force:true}));
  const root=join(parent,"dossier"),stage=join(parent,"reference-stage");mkdirSync(root);mkdirSync(stage);mkdirSync(join(root,"package"));
  // Execute actual exact copied fixed generic reference source. This is a
  // synthetic script artifact, NOT an authenticated native executable image.
  const ref=join(stage,"adapter.mjs");
  copyFileSync(fileURLToPath(new URL("./harness-reference-fixture.mjs",import.meta.url)),ref);
  copyFileSync(fileURLToPath(new URL("./harness-reference.fixture.json",import.meta.url)),join(stage,"harness-reference.fixture.json"));
  copyFileSync(fileURLToPath(new URL("./harness-reference.mjs",import.meta.url)),join(stage,"harness-reference.mjs"));
  const result=execFileSync(process.execPath,[ref,"--emit-fixture"],{timeout:5000,maxBuffer:4*1024*1024});
  assert.equal(execFileSync(process.execPath,[ref,"--verify-fixture"],{input:result,timeout:5000,maxBuffer:1024}).toString().trim(),"synthetic-fixture-verified");
  const executable=readFileSync(ref),now=Math.floor(Date.now()/1000),p=key(),b=key(),builder=key();
  const os=({win32:"windows",darwin:"macos",linux:"linux"})[process.platform],arch=({x64:"x86_64",arm64:"aarch64"})[process.arch];
  assert.ok(os&&arch);
  const profile={schemaVersion:2,signer:"fixture-provider",catalogEpoch:17,profileId:"fixture.profile",provider,providerVersion:"1.2.3",appRelease:"1.0.0-preview.1",os,arch,protocol:1,transport:"local-companion",capabilities:["subscribe_events","send_message","cancel_run"],executableSha256:sha(executable),notBeforeUnix:now-3600,notAfterUnix:expired?now-60:now+3600};
  const profileBody=JSON.stringify(profile);
  const manifest={schemaVersion:2,id:"fixture.reference-release",publisher:"fixture",displayName:"Fixture descriptor",version:"1.0.0",engines:{gitEverything:">=0.14.0 <1.0.0",pluginApi:"^1.0.0"},runtime:{kind:"declarative"},activationEvents:[],permissions:[],contributes:{agentAdapters:[{id:"adapter",provider,providerVersion:profile.providerVersion,protocolVersion:1,transport:"local-companion",declaredProfileSha256:sha(profileBody),capabilities:["subscribeEvents","sendMessage","cancelRun"]}]}};
  const manifestBytes=Buffer.from(JSON.stringify(manifest));
  const i=inspectHarnessTrustInputs({profileBody,files:{"manifest.json":manifestBytes},appVersion:"0.14.0"});
  const {authority,enableEligible,...context}=i;
  const binding={schemaVersion:1,signer:"fixture-publisher",catalogEpoch:29,...context,notBeforeUnix:now-3600,notAfterUnix:expired?now-60:now+3600};
  const bindingBody=JSON.stringify(binding);
  const pin=(key,body,signer,epoch)=>({publicKey:key.publicKey,bodySha256:sha(body),signer,epoch,minimumEpoch:epoch,revoked:false});
  const input={appVersion:"0.14.0",source:{commit:"a".repeat(40),tree:"b".repeat(40),dependencyLockSha256:"c".repeat(64)},expected:{profileId:profile.profileId,publisher:manifest.publisher,provider,providerVersion:profile.providerVersion,appRelease:profile.appRelease,os,arch,executableSha256:sha(executable),requestedCapabilities:["subscribe_events","cancel_run"]},
    providerPin:pin(p,profileBody,profile.signer,17),packagePin:pin(b,bindingBody,binding.signer,29),builder:{signer:"fixture-builder",publicKey:builder.publicKey}};
  const files={"input.json":Buffer.from(JSON.stringify(input)),"profile.json":Buffer.from(profileBody),"profile.sig":signed("profile",profileBody,p),"binding.json":Buffer.from(bindingBody),"binding.sig":signed("binding",bindingBody,b),"executable.bin":executable,"build-recipe.txt":Buffer.from("synthetic reference adapter copied byte-for-byte then invoked in fixed test"),"reference.jsonl":result,"package/manifest.json":manifestBytes};
  for(const [name,body] of Object.entries(files))writeFileSync(join(root,name),body);
  const prepare=()=>success(launch("prepare",root));
  const externalSign=(request)=>{writeFileSync(join(root,"build.json"),request.body);writeFileSync(join(root,"build.sig"),sign(null,Buffer.from(request.signingMessageBase64,"base64"),builder.privateKey));};
  return {root,input,files,builder,prepare,externalSign};
}
test("actual local reference artifact bytes, real subprocess transcript and three external signatures through CLI prepare/verify across providers",t=>{
  for(const provider of ["opencode","pi"]){
    const status=success(launch("status",provider,"1.2.3"));assert.equal(status.providerVersion,"1.2.3");assert.equal(status.releaseEligible,false);assert.equal(Object.values(status.capabilities).filter(c=>c.status==="unverified").length,15);
    const f=fixture(t,provider),before=readdirSync(f.root).sort(),request=f.prepare();
    assert.deepEqual(readdirSync(f.root).sort(),before);assert.equal(request.scope,"synthetic-reference-only");assert.equal(request.releaseEligible,false);
    assert.equal(JSON.parse(request.body).executableSha256,sha(f.files["executable.bin"]));
    assert.deepEqual(JSON.parse(request.body).requestedWireCapabilities,["subscribe_events","cancel_run"]);
    f.externalSign(request);
    const proof=success(launch("verify",f.root));
    assert.equal(proof.buildSignatureConsistent,true);assert.equal(proof.buildBodySha256,request.bodySha256);assert.equal(proof.actualBuildIndependentlyVerified,false);
    assert.equal(proof.providerInteropVerified,false);assert.equal(proof.productionAuthority,false);assert.equal(proof.releaseEligible,false);
    assert.equal(readFileSync(join(f.root,"build.sig")).length,64);
  }
});
test("CLI fails closed on extra files, malformed config, capability escalation, changed byte artifacts and signature mismatch",t=>{
  const f=fixture(t);const p=n=>join(f.root,n),request=f.prepare();
  writeFileSync(p("private.key"),"not allowed");deny(launch("prepare",f.root));rmSync(p("private.key"));
  writeFileSync(p("input.json"),'{"appVersion":"0.14.0","appVersion":"0.14.0"}');deny(launch("prepare",f.root));writeFileSync(p("input.json"),f.files["input.json"]);
  writeFileSync(p("input.json"),JSON.stringify({...f.input,expected:{...f.input.expected,requestedCapabilities:["subscribe_events","usage"]}}));deny(launch("prepare",f.root));writeFileSync(p("input.json"),f.files["input.json"]);
  for(const name of ["executable.bin","reference.jsonl","profile.json","binding.json","package/manifest.json"]){
    writeFileSync(p(name),Buffer.concat([f.files[name],Buffer.from(" ")]));deny(launch("prepare",f.root));writeFileSync(p(name),f.files[name]);
  }
  f.externalSign(request);writeFileSync(p("build-recipe.txt"),"changed");deny(launch("verify",f.root));writeFileSync(p("build-recipe.txt"),f.files["build-recipe.txt"]);
  writeFileSync(p("build.sig"),Buffer.alloc(64));deny(launch("verify",f.root));
  deny(launch("prepare",f.root,"unexpected"));deny(launch("status",f.root));
});
test("single-link regular inputs only, no symlink/hardlink path substitution",t=>{
  const f=fixture(t),target=join(f.root,"executable.bin"),outside=join(f.root,"..","outside.bin");
  copyFileSync(target,outside);rmSync(target);linkSync(outside,target);deny(launch("prepare",f.root));rmSync(target);
  if(process.platform!=="win32"){symlinkSync(outside,target);deny(launch("prepare",f.root));rmSync(target);}
  writeFileSync(target,f.files["executable.bin"]);assert.equal(f.prepare().releaseEligible,false);
});

test("currently expired correctly signed dual metadata cannot prepare a release request",t=>{const f=fixture(t,"pi",true);deny(launch("prepare",f.root));});
