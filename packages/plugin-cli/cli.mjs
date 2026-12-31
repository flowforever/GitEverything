#!/usr/bin/env node
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, writeFile } from "node:fs/promises";
import { resolve, join, dirname, extname, relative, isAbsolute } from "node:path";
import { MANIFEST_LIMIT_BYTES } from "../plugin-api/index.mjs";
import { validateManifestText } from "../plugin-sdk/index.mjs";
import { makeTemplate } from "./templates.mjs";
import { packGeplugin } from "./pack.mjs";
import { packageLayoutFailure, testPackageFiles } from "./test-contract.mjs";

const samePath=(a,b)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
const sameFile=(a,b)=>a.ino===b.ino&&a.dev===b.dev&&a.mode===b.mode&&a.size===b.size&&a.nlink===b.nlink&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
async function readInert(path, maxBytes) {
  const before=await lstat(path);
  if(!before.isFile() || before.isSymbolicLink() || before.size>maxBytes || before.nlink!==1 || (before.mode&0o111)!==0 || !samePath(await realpath(path),path))
    throw new Error("invalid-package-file");
  const handle=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try {
    const stat=await handle.stat();
    if(!stat.isFile() || !sameFile(stat,before)) throw new Error("invalid-package-file");
    const buffer=Buffer.alloc(maxBytes+1);
    let read=0;
    while(read<buffer.length){
      const {bytesRead}=await handle.read(buffer,read,buffer.length-read,null);
      if(!bytesRead)break;
      read+=bytesRead;
    }
    if(read>maxBytes || read!==stat.size || !sameFile(stat,await handle.stat()) || !sameFile(stat,await lstat(path)) || !samePath(await realpath(path),path))throw new Error("invalid-package-file");
    const result=buffer.subarray(0,read);
    let text;
    try { text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(result); }
    catch { throw new Error("invalid-package-file"); }
    if(text.includes("\0"))throw new Error("invalid-package-file");
    return result;
  } finally { await handle.close(); }
}
async function readDirectory(path) {
  const root=await lstat(path);
  if(!root.isDirectory() || root.isSymbolicLink() || !samePath(await realpath(path),path))throw new Error("invalid-package-directory");
  const entries=(await readdir(path)).sort();
  if(!entries.includes("manifest.json") || entries.some(name=>!["manifest.json","README.md","LICENSE","LICENSE.txt"].includes(name)))
    throw new Error("unexpected-package-entry");
  if(entries.includes("LICENSE")&&entries.includes("LICENSE.txt"))throw new Error("duplicate-license");
  const files=Object.create(null);
  for(const name of entries)files[name]=await readInert(join(path,name),name==="manifest.json"?MANIFEST_LIMIT_BYTES:64*1024);
  const finalEntries=(await readdir(path)).sort(),finalRoot=await lstat(path);
  if(!samePath(await realpath(path),path)||!sameFile(root,finalRoot)||entries.length!==finalEntries.length||entries.some((name,i)=>name!==finalEntries[i]))throw new Error("invalid-package-directory");
  return files;
}
async function validateDirectory(path, appVersion) {
  const files=await readDirectory(path);
  const manifest=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(files["manifest.json"]);
  return validateManifestText(manifest,{appVersion});
}
async function packDirectory(source, appVersion, output) {
  if(extname(output)!==".geplugin" || !samePath(await realpath(dirname(output)),dirname(output)))throw new Error("invalid-package-output");
  const rel=relative(source,output);
  if(rel==="" || (!isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+(process.platform==="win32"?"\\":"/"))))throw new Error("invalid-package-output");
  const files=await readDirectory(source);
  const {archive,receipt}=packGeplugin(files,appVersion);
  // The exact requested file is created exclusively, with no overwrite.
  // No package scripts, network, install or publication route is invoked.
  const handle=await open(output,constants.O_RDWR|constants.O_CREAT|constants.O_EXCL|(constants.O_NOFOLLOW??0),0o600);
  try {
    const created=await handle.stat();
    if(!created.isFile()||created.nlink!==1||created.size!==0||!sameFile(created,await lstat(output))||!samePath(await realpath(output),output))throw new Error("invalid-package-output");
    await handle.writeFile(archive);await handle.sync();
    const before=await handle.stat();
    if(!before.isFile()||before.ino!==created.ino||before.dev!==created.dev||before.nlink!==1||before.size!==archive.length||!sameFile(before,await lstat(output)))throw new Error("invalid-package-output");
    // Verify the complete bytes through the exact still-held output object.
    const buffer=Buffer.alloc(archive.length+1);let total=0;
    while(total<buffer.length){const {bytesRead}=await handle.read(buffer,total,buffer.length-total,total);if(!bytesRead)break;total+=bytesRead;}
    if(total!==archive.length||!buffer.subarray(0,total).equals(archive)||!sameFile(before,await handle.stat())||!sameFile(before,await lstat(output))||!samePath(await realpath(output),output))throw new Error("invalid-package-output");
  } finally { await handle.close(); }
  return receipt;
}
function usage() {
  console.error("Usage: ge-plugin validate <directory> --app-version <version>\n       ge-plugin init <publisher.name> --template <review-skill|repo-dashboard|mywork-dashboard|structured-dashboard> --directory <new-directory>\n       ge-plugin pack <directory> --app-version <version> --out <new.geplugin>\n       ge-plugin test <directory> --app-version <version>\nPreview only: no installation, signing, activation, code execution or package publishing.");
}
async function main(args) {
  const [verb,first,...flags]=args;
  if(verb==="validate" && first && flags.length===2 && flags[0]==="--app-version"){
    const result=await validateDirectory(resolve(first),flags[1]);
    if(!result.ok){console.error(JSON.stringify(result));return 1;}
    console.log(JSON.stringify({ok:true,id:result.manifest.id,version:result.manifest.version,enableEligible:result.enableEligible,scope:result.manifest.schemaVersion===2?"harness-descriptor-validation-only":"declarative-preview-validation-only"}));
    return 0;
  }
  if(verb==="test" && first && flags.length===2 && flags[0]==="--app-version"){
    let files;
    try { files=await readDirectory(resolve(first)); }
    catch(error){console.error(JSON.stringify(packageLayoutFailure(error)));return 1;}
    const result=testPackageFiles(files,flags[1]);
    if(!result.ok){console.error(JSON.stringify(result));return 1;}
    console.log(JSON.stringify(result));return 0;
  }
  if(verb==="pack" && first && flags.length===4 && flags[0]==="--app-version" && flags[2]==="--out"){
    const receipt=await packDirectory(resolve(first),flags[1],resolve(flags[3]));
    console.log(JSON.stringify({ok:true,...receipt}));return 0;
  }
  if(verb==="init" && first && flags.length===4 && flags[0]==="--template" && flags[2]==="--directory"){
    const manifest=makeTemplate(first,flags[1]);
    const json=JSON.stringify(manifest,null,2)+"\n";
    const result=validateManifestText(json,{appVersion:"0.15.111"});
    if(!result.ok){console.error(JSON.stringify(result));return 1;}
    const root=resolve(flags[3]);
    await mkdir(root); // never overwrite an existing directory
    await writeFile(join(root,"manifest.json"),json,{flag:"wx",mode:0o644});
    console.log(JSON.stringify({ok:true,id:first,scope:"local-template-created"}));return 0;
  }
  usage();return 2;
}
try {process.exitCode=await main(process.argv.slice(2));}
catch(error){
  // Unexpected filesystem errors may contain local paths; keep CLI diagnostics coarse.
  console.error(JSON.stringify({ok:false,code:["invalid-package-file","invalid-package-directory","unexpected-package-entry","duplicate-license","invalid-template","invalid-package-layout","invalid-package-output","invalid-or-incompatible-manifest","archive-roundtrip-failed"].includes(error?.message)?error.message:"local-io-error"}));
  process.exitCode=1;
}
