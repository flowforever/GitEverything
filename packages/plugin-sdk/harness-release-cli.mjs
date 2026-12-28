#!/usr/bin/env node
// Offline developer CLI. Never opens a socket, invokes an adapter/signer,
// searches credentials or authorizes executable bytes. All inputs explicit.
import {constants,openSync,readSync,closeSync,fstatSync,lstatSync,realpathSync,readdirSync} from "node:fs";
import {join,resolve} from "node:path";
import {assertUniqueKeys} from "./index.mjs";
import {prepareHarnessReleaseBuild,inspectHarnessReleaseBuild,harnessReleaseCapabilityStatus} from "@giteverything/plugin-sdk/harness-release";

const check=(ok,reason)=>{if(!ok)throw new Error("harness-release-cli:"+reason);};
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
const stat=p=>lstatSync(p,{bigint:true});
const allowedDocs=["README.md","LICENSE","LICENSE.txt"];
const baseNames=["input.json","profile.json","profile.sig","binding.json","binding.sig","executable.bin","build-recipe.txt","reference.jsonl","package"];
const exact=(v,keys)=>{check(v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),"input-fields");};
function directory(path){
  const s=stat(path);
  check(s.isDirectory()&&!s.isSymbolicLink(),"real-directory-required");
  check(realpathSync(path)===path,"canonical-directory-required");
  return s;
}
function file(path,limit){
  const before=stat(path);
  check(before.isFile()&&!before.isSymbolicLink()&&before.nlink===1n&&before.size>0n&&before.size<=BigInt(limit),"bounded-single-link-file-required");
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  try{
    const opened=fstatSync(fd,{bigint:true});
    check(opened.isFile()&&opened.nlink===1n&&same(before,opened),"file-identity");
    const b=Buffer.alloc(Number(opened.size));let cursor=0;
    while(cursor<b.length){
      const got=readSync(fd,b,cursor,b.length-cursor,null);
      check(got>0,"file-truncated");cursor+=got;
    }
    check(readSync(fd,Buffer.alloc(1),0,1,null)===0,"file-grew");
    check(same(opened,fstatSync(fd,{bigint:true}))&&same(opened,stat(path)),"file-changed");
    return b;
  }finally{closeSync(fd);}
}
const utf8=b=>new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(b);
const json=b=>{const s=utf8(b);assertUniqueKeys(s);return JSON.parse(s);};
const sig=b=>{check(b.length===64,"signature-size");return b.toString("hex");};
const inventory=(path,required,optional=[])=>{const items=readdirSync(path);check(required.every(s=>items.includes(s))&&items.every(s=>required.includes(s)||optional.includes(s)),"input-inventory");return items;};
function dossier(path,mode){
  const root=resolve(path), before=directory(root);
  const buildNames=mode==="verify"?["build.json","build.sig"]:[];
  inventory(root,[...baseNames,...buildNames]);
  const load=(name,limit)=>file(join(root,name),limit);
  const c=json(load("input.json",16384));
  exact(c,["appVersion","source","expected","providerPin","packagePin","builder"]);
  for(const pin of [c.providerPin,c.packagePin])exact(pin,["publicKey","bodySha256","signer","epoch","minimumEpoch","revoked"]);
  exact(c.expected,["profileId","publisher","provider","providerVersion","appRelease","os","arch","executableSha256","requestedCapabilities"]);
  const pkg=join(root,"package"),pkgBefore=directory(pkg);
  const names=inventory(pkg,["manifest.json"],allowedDocs);
  const files=Object.fromEntries(names.map(name=>[name,file(join(pkg,name),65536)]));
  check(same(pkgBefore,directory(pkg)),"package-directory-changed");
  const inputs={pair:{appVersion:c.appVersion,expected:c.expected,providerPin:c.providerPin,packagePin:c.packagePin,
    profileBody:utf8(load("profile.json",4096)),profileSignature:sig(load("profile.sig",64)),
    bindingBody:utf8(load("binding.json",4096)),bindingSignature:sig(load("binding.sig",64)),files,
    nowUnix:Math.floor(Date.now()/1000)},source:c.source,builder:c.builder,executable:load("executable.bin",256*1024*1024),
    buildRecipe:load("build-recipe.txt",1024*1024),referenceTrace:load("reference.jsonl",4*1024*1024)};
  let output;
  if(mode==="prepare"){
    const {signingMessage,...request}=prepareHarnessReleaseBuild(inputs);
    output={...request,signingMessageBase64:signingMessage.toString("base64"),scope:"synthetic-reference-only",providerInteropVerified:false};
  }else{
    output=inspectHarnessReleaseBuild({...inputs,body:utf8(load("build.json",4096)),signature:sig(load("build.sig",64))});
  }
  check(same(before,directory(root)),"input-directory-changed");
  return output;
}
try{
  const [mode,root,...extra]=process.argv.slice(2);
  let output;
  if(mode==="status"){check(extra.length===1,"usage: ge-harness-release status <provider> <version>");output=harnessReleaseCapabilityStatus(root,extra[0]);}
  else{check(["prepare","verify"].includes(mode)&&typeof root==="string"&&root.length>0&&extra.length===0,"usage: ge-harness-release prepare|verify <dossier-directory>");output=dossier(root,mode);}
  process.stdout.write(JSON.stringify(output)+"\n");
}catch(error){
  // Never include untrusted file path, manifest content, signature or secret.
  const message=error instanceof Error&&/^harness-release(?:-cli)?:[a-zA-Z0-9: |<>.-]+$/.test(error.message)?error.message:"harness-release-cli:input-rejected";
  process.stderr.write(message+"\n");process.exitCode=1;
}
