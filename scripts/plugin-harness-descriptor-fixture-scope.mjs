import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
export const PARENT="04d4374706e30fd4f31b1fbf26470069127e7f37";
export const PARENT_TREE="204a4dacc3b30a4b2a1a9647599be3522ea7be0a";
export const MODE="harness-descriptor-fixture-windows";
export const TEST_PATH="src-tauri/src/extensions/acquisition/tests.rs";
export const TEST_BLOB="5b3499407575d8facecd572cc98fb39c308be610";
export const CI_PATHS=[".github/workflows/e2e-regression.yml","scripts/plugin-harness-descriptor-fixture-scope.mjs","scripts/plugin-harness-descriptor-fixture-scope.test.mjs"];
export const UNCHANGED={
  "src-tauri/src/extensions/package.rs":"ee15e3c31e762541f03f6d7df0f34a02369923c6",
  "src-tauri/src/extensions/acquisition/mod.rs":"9a7475b4e5a0033d5a720f06884808221f84f221",
  "examples/plugins/harness-descriptor/manifest.json":"89f8181f730d887a5c28934a1515a16ce3606ffe",
  "src-tauri/Cargo.lock":"430fdd83159ea46a392586d8dc3e7900ea2e3b9e"
};
export const ROSTER=["extensions::acquisition::tests::github_harness_descriptor_crlf_bytes_are_not_lf_approval","extensions::acquisition::tests::github_harness_descriptor_exact_source_token_and_install"];
const sha=/^[a-f0-9]{40}$/;
function requireExact(a,b,label){if(a!==b)throw new Error("Harness fixture scope: "+label);}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))requireExact(e[k],v,k);
  if(!sha.test(e.GITHUB_SHA??"")||!sha.test(o.tree??""))throw new Error("Harness fixture scope: SHA/tree");
  requireExact(o.head,e.GITHUB_SHA,"checkout");
  requireExact(o.parent,PARENT,"direct parent");
  requireExact(o.parentTree,PARENT_TREE,"parent tree");
  requireExact(o.dirty,"","tracked clean");
  const paths=[TEST_PATH,...CI_PATHS].sort();
  requireExact(JSON.stringify([...o.paths].sort()),JSON.stringify(paths),"changed paths");
  requireExact(o.entries[TEST_PATH],"100644 blob "+TEST_BLOB+"\t"+TEST_PATH,"reviewed test blob/mode");
  for(const p of CI_PATHS)if(!/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")||o.entries[p].split("\t").length!==2||o.entries[p].split("\t")[1]!==p)throw new Error("Harness fixture scope: CI file mode");
  for(const [p,v] of Object.entries(UNCHANGED))requireExact(o.unchanged[p],v,"unchanged "+p);
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,priorRun:52198218073,priorSource:PARENT,priorTree:PARENT_TREE,changedPaths:paths,testBlob:TEST_BLOB,nativePlatform:"windows",nativeTests:ROSTER,frontendTests:0,priorProofReusedAsCurrent:false,packageByteHashUnchanged:true,productionBuildRequested:false,descriptorPairingAvailable:false,nativeConsentActivationAvailable:false,externalExecutionAuthorized:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--name-only","--no-renames","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries([TEST_PATH,...CI_PATHS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateLog(raw){
  const l=raw.replaceAll("\r","").split("\n");
  requireExact(JSON.stringify(l.filter(x=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(x)).sort()),JSON.stringify(ROSTER.map(n=>"test "+n+" ... ok")),"exact test roster");
  requireExact(JSON.stringify(l.filter(x=>/^running \d+ tests?$/.test(x))),JSON.stringify(["running 2 tests"]),"exact start");
  const ends=l.filter(x=>/^test result: /.test(x));
  if(ends.length!==1||!/^test result: ok\. 2 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in [0-9.]+s$/.test(ends[0]))throw new Error("Harness fixture scope: exact successful native summary");
  return {platform:"windows",passed:2,names:ROSTER,packageByteHashUnchanged:true,externalExecutionAuthorized:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
