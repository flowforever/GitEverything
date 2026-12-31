/** Developer-only offline contract qualification. No plugin or provider runs,
 * no native launch/install, no writes, no signing or permission authority. */
import { createHash } from "node:crypto";
import { validateManifestText } from "../plugin-sdk/index.mjs";
import { MANIFEST_LIMIT_BYTES } from "../plugin-api/index.mjs";
import {
  inspectLocalHarnessPackage,
  readGepluginZip,
} from "../plugin-sdk/source-resolver.mjs";
import { packGeplugin } from "./pack.mjs";

const scope = "offline-package-contract-test-only";
const boundary = {
  scope, runtimeTests: "not-run", nativeAppTests: "not-run",
  signed: false, published: false, installed: false, runtimeAuthority: false,
};
const stages = ["packageLayout", "manifestAndCompatibility", "deterministicArchive", "archiveReadback"];
const status = (completed, failed) => Object.fromEntries(stages.map((name) =>
  [name, name === failed ? "fail" : completed.includes(name) ? "pass" : "not-run"]));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const failureHints = Object.freeze({
  "invalid-package-directory": "Use a canonical, readable local directory, not a link.",
  "unexpected-package-entry": "Keep only manifest.json, optional README.md, and one LICENSE or LICENSE.txt. Executable Rust/WASM/native-sidecar packages are not supported by this test.",
  "duplicate-license": "Keep only one of LICENSE and LICENSE.txt.",
  "invalid-package-file": "Use bounded regular non-executable UTF-8 files without NUL, links or aliases.",
  "local-io-error": "Check that the local directory is readable and remains unchanged during inspection.",
  "manifest-contract-failed": "Correct the listed manifest fields using the v1 declarative or v2 inert Harness descriptor schema and the target app/API versions. Executable packages are not supported.",
  "deterministic-archive-failed": "The validated bytes could not produce identical inert archives. Do not publish the archive; check the toolchain and package contract.",
  "archive-readback-failed": "The strict reader or exact digest did not reproduce the captured package bytes. Do not publish the archive.",
});
export function packageLayoutFailure(error) {
  const code = Object.hasOwn(failureHints, error?.message) &&
    ["invalid-package-directory", "unexpected-package-entry", "duplicate-license", "invalid-package-file"].includes(error.message)
    ? error.message : "local-io-error";
  return failed("packageLayout", [], code);
}
function failed(stage, completed, code, issues) {
  return {ok:false,...boundary,checks:status(completed,stage),code,hint:failureHints[code],
    ...(issues === undefined ? {} : {
      issueCount:issues.length,
      issuesTruncated:issues.length > 32,
      // SDK diagnostics contain schema field names and indices only; never
      // emit package values, unknown names, local paths or exception strings.
      issues:issues.slice(0,32).map(({path,code})=>({
        path:typeof path==="string" && path.length<=256 && /^\$(?:\.[A-Za-z][A-Za-z0-9]*|\[[0-9]+\])*$/.test(path)?path:"$",
        code:typeof code==="string" && /^[a-z][a-z-]{0,63}$/.test(code)?code:"invalid-manifest",
      })),
    }),
  };
}
function check(ok) { if(!ok)throw new Error("archive-readback-failed"); }
function contentDigest(entries) {
  // Independently verify the reader's emitted bytes using the existing Core
  // content digest contract: manifest first, remaining names sorted, u64 BE
  // lengths for names and bytes. Not a signature or publisher authentication.
  const hash=createHash("sha256");
  const ordered=[...entries].sort((a,b)=>a.name==="manifest.json"?-1:b.name==="manifest.json"?1:a.name<b.name?-1:a.name>b.name?1:0);
  for(const entry of ordered){
    const name=Buffer.from(entry.name), length=Buffer.alloc(8);
    length.writeBigUInt64BE(BigInt(name.length));hash.update(length).update(name);
    length.writeBigUInt64BE(BigInt(entry.data.length));hash.update(length).update(entry.data);
  }
  return hash.digest("hex");
}
/** Check exact roundtrip independently of the packer's own self-check.
 * Internal helper used by this CLI only; no executable/package authority. */
export function verifyPackedSnapshot(files,archive,receipt) {
  const names=Object.keys(files).sort(), entries=readGepluginZip(archive);
  check(entries.length===names.length&&entries.every((entry,i)=>
    !entry.isDir&&entry.name===names[i]&&Buffer.isBuffer(files[entry.name])&&entry.data.equals(files[entry.name])));
  check(receipt.bytes===archive.length&&receipt.archiveSha256===sha(archive)&&receipt.packageDigest===contentDigest(entries));
  check(receipt.scope==="inert-package-archive-only"&&receipt.signed===false&&receipt.published===false&&receipt.installed===false&&receipt.runtimeAuthority===false);
}
/** The caller has captured one exact, read-only directory snapshot with the
 * existing bounded CLI reader. Compare two in-memory packs of those bytes
 * (including reverse input enumeration), then strict-read both archives. */
export function testPackageFiles(files,appVersion) {
  // Repeat the byte-layout boundary for this internal in-memory entry point.
  // File identity/no-links were checked by the CLI directory reader.
  const names=files&&typeof files==="object"?Object.keys(files):[];
  if(!names.includes("manifest.json")||names.some(n=>!["manifest.json","README.md","LICENSE","LICENSE.txt"].includes(n)))
    return packageLayoutFailure(new Error("unexpected-package-entry"));
  if(names.includes("LICENSE")&&names.includes("LICENSE.txt"))return packageLayoutFailure(new Error("duplicate-license"));
  const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true});
  try{
    for(const name of names){
      const bytes=files[name];
      if(!Buffer.isBuffer(bytes)||bytes.length>(name==="manifest.json"?MANIFEST_LIMIT_BYTES:64*1024)||decoder.decode(bytes).includes("\0"))
        throw new Error("invalid-package-file");
    }
  }catch{return packageLayoutFailure(new Error("invalid-package-file"));}
  const completed=["packageLayout"];
  let valid;
  try{
    const raw=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(files["manifest.json"]);
    valid=validateManifestText(raw,{appVersion});
  }catch{return failed("manifestAndCompatibility",completed,"manifest-contract-failed");}
  if(!valid.ok)return failed("manifestAndCompatibility",completed,"manifest-contract-failed",valid.issues);
  completed.push("manifestAndCompatibility");
  let first,second;
  try{
    first=packGeplugin(files,appVersion);
    const reversed=Object.fromEntries(Object.entries(files).reverse());
    second=packGeplugin(reversed,appVersion);
    if(!first.archive.equals(second.archive)||JSON.stringify(first.receipt)!==JSON.stringify(second.receipt))
      throw new Error("deterministic-archive-failed");
  }catch{return failed("deterministicArchive",completed,"deterministic-archive-failed");}
  completed.push("deterministicArchive");
  try{
    verifyPackedSnapshot(files,first.archive,first.receipt);
    verifyPackedSnapshot(files,second.archive,second.receipt);
    if(valid.manifest.schemaVersion===2){
      const inert=inspectLocalHarnessPackage(files,{appVersion});
      check(inert.packageDigest===first.receipt.packageDigest&&!inert.enableEligible&&!inert.authority);
    }
    check(first.receipt.id===valid.manifest.id&&first.receipt.version===valid.manifest.version&&first.receipt.enableEligible===valid.enableEligible);
  }catch{return failed("archiveReadback",completed,"archive-readback-failed");}
  completed.push("archiveReadback");
  const warnings=valid.manifest.schemaVersion===2?["inert-harness-descriptor-not-enable-eligible"]:
    valid.enableEligible?[]:["requested-permissions-not-enable-eligible"];
  return {ok:true,...boundary,checks:status(completed),id:valid.manifest.id,
    version:valid.manifest.version,schemaVersion:valid.manifest.schemaVersion,
    enableEligible:valid.enableEligible,warnings,archive:{
      bytes:first.receipt.bytes,sha256:first.receipt.archiveSha256,packageDigest:first.receipt.packageDigest,
    }};
}
