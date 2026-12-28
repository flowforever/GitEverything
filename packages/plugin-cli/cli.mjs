#!/usr/bin/env node
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { MANIFEST_LIMIT_BYTES } from "../plugin-api/index.mjs";
import { validateManifestText } from "../plugin-sdk/index.mjs";
import { makeTemplate } from "./templates.mjs";

async function readInert(path, maxBytes) {
  const before=await lstat(path);
  if(!before.isFile() || before.isSymbolicLink() || before.size>maxBytes || before.nlink!==1 || (before.mode&0o111)!==0)
    throw new Error("invalid-package-file");
  const handle=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try {
    const stat=await handle.stat();
    if(!stat.isFile() || stat.ino!==before.ino || stat.dev!==before.dev || stat.size>maxBytes || stat.nlink!==1)
      throw new Error("invalid-package-file");
    const buffer=Buffer.alloc(maxBytes+1);
    let read=0;
    while(read<buffer.length){
      const {bytesRead}=await handle.read(buffer,read,buffer.length-read,null);
      if(!bytesRead)break;
      read+=bytesRead;
    }
    if(read>maxBytes)throw new Error("invalid-package-file");
    const result=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(buffer.subarray(0,read));
    if(result.includes("\0"))throw new Error("invalid-package-file");
    return result;
  } finally { await handle.close(); }
}
async function validateDirectory(path, appVersion) {
  const root=await lstat(path);
  if(!root.isDirectory() || root.isSymbolicLink() || (process.platform==="win32" ? (await realpath(path)).toLowerCase()!==path.toLowerCase() : (await realpath(path))!==path))throw new Error("invalid-package-directory");
  const entries=await readdir(path);
  if(!entries.includes("manifest.json") || entries.some(name=>!["manifest.json","README.md","LICENSE","LICENSE.txt"].includes(name)))
    throw new Error("unexpected-package-entry");
  if(entries.includes("LICENSE")&&entries.includes("LICENSE.txt"))throw new Error("duplicate-license");
  const manifest=await readInert(join(path,"manifest.json"),MANIFEST_LIMIT_BYTES);
  for(const name of entries.filter(name=>name!=="manifest.json")) await readInert(join(path,name),64*1024);
  return validateManifestText(manifest,{appVersion});
}
function usage() {
  console.error("Usage: ge-plugin validate <directory> --app-version <version>\n       ge-plugin init <publisher.name> --template <review-skill|repo-dashboard|mywork-dashboard|structured-dashboard> --directory <new-directory>\nPreview only: no installation, signing, activation, code execution or package publishing.");
}
async function main(args) {
  const [verb,first,...flags]=args;
  if(verb==="validate" && first && flags.length===2 && flags[0]==="--app-version"){
    const result=await validateDirectory(resolve(first),flags[1]);
    if(!result.ok){console.error(JSON.stringify(result));return 1;}
    console.log(JSON.stringify({ok:true,id:result.manifest.id,version:result.manifest.version,enableEligible:result.enableEligible,scope:result.manifest.schemaVersion===2?"harness-descriptor-validation-only":"declarative-preview-validation-only"}));
    return 0;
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
  console.error(JSON.stringify({ok:false,code:["invalid-package-file","invalid-package-directory","unexpected-package-entry","duplicate-license","invalid-template"].includes(error?.message)?error.message:"local-io-error"}));
  process.exitCode=1;
}
