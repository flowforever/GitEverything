// Narrow consumer-independent correction of the failed Windows proof mkdir.
// Complete changed path list and pinned bytes; unchanged product/guest/worker
// inputs inherit exact reviewed producer parent, no other lane dispatched.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
export const PARENT="1b02ea865bf2599a94f2da8892f63db9d7ac1e02";
export const TREE="31b7781043753f1a89d5daff4a02bf1e890bd616";
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob 969640c87cc2f7d6b5a45dac486d5a31f477a05d\t.github/workflows/e2e-regression.yml",
  "scripts/plugin-worktree-reference-producer.py": "100644 blob b5f1725540026f4dad5d61e7ed19121d02e40462\tscripts/plugin-worktree-reference-producer.py",
  "scripts/plugin-worktree-reference-producer.sh": "100644 blob 5db420fcb7a3a4ddaf467b5b9cd4c05d102f85b5\tscripts/plugin-worktree-reference-producer.sh",
  "scripts/plugin-worktree-reference-producer.test.py": "100644 blob 6796d7815e2356c4956e2357a936eeeb921249d4\tscripts/plugin-worktree-reference-producer.test.py",
  "scripts/plugin-worktree-reference-windows-private.ps1": "100644 blob 0e065b8b4df3c8190718f8b5f6ae4611b635a2ce\tscripts/plugin-worktree-reference-windows-private.ps1"
});
export const GUARDS=["scripts/plugin-worktree-windows-producer-scope.mjs","scripts/plugin-worktree-windows-producer-scope.test.mjs"];
const keys=Object.keys(PINS).concat(GUARDS).sort();
const eq=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw new Error("scope:"+label);};
export function validate(o,e){
  for(const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  eq(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),true,"head/tree");
  eq(o.head,e.GITHUB_SHA,"source");eq(o.parent,PARENT,"parent");eq(o.parentTree,TREE,"parentTree");eq(o.dirty,"","clean");
  eq([...o.paths].sort(),keys,"exact scope");
  for(const [p,pin] of Object.entries(PINS))eq(o.entries[p],pin,p);
  for(const p of GUARDS)eq(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,true,"guard mode");
  return {scope:"worktree-windows-producer-repair",sourceSha:o.head,sourceTree:o.tree,producerParentSha:PARENT,producerParentTree:TREE,onlyWindowsProducer:true,expectedNativeRustTests:8,newAppBuilds:0,newSharedGuestBuilds:0,productionAuthority:false,providerExecution:false,actualConsumerParity:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  g("diff","--check",PARENT,"HEAD");
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  return validate({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,
    entries:Object.fromEntries(keys.map(p=>[p,g("ls-tree","HEAD","--",p)]))},e);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
