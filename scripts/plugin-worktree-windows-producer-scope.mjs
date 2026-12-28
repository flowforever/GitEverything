// Narrow consumer-independent correction of the failed Windows proof mkdir.
// Complete changed path list and pinned bytes; unchanged product/guest/worker
// inputs inherit exact reviewed producer parent, no other lane dispatched.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
export const PARENT="43195337c8fd0a11f0376f37b76172c84af2a3f2";
export const TREE="9571b52d11b8e0e38e50d74b9c3556a1329f3404";
export const ORIGINAL="1b02ea865bf2599a94f2da8892f63db9d7ac1e02";
export const ORIGINAL_TREE="31b7781043753f1a89d5daff4a02bf1e890bd616";
export const PINS=Object.freeze({
  "scripts/plugin-worktree-reference-producer.py": "100644 blob ee9553a13f1d170d22a4ce85ed5553d8506305b1\tscripts/plugin-worktree-reference-producer.py",
  "scripts/plugin-worktree-reference-windows-private.ps1": "100644 blob 326639bb68917728e18c1ec4931fb0d695f7ba48\tscripts/plugin-worktree-reference-windows-private.ps1"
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
  return {scope:"worktree-windows-producer-repair",sourceSha:o.head,sourceTree:o.tree,producerParentSha:ORIGINAL,producerParentTree:ORIGINAL_TREE,repairParentSha:PARENT,repairParentTree:TREE,onlyWindowsProducer:true,expectedNativeRustTests:8,newAppBuilds:0,newSharedGuestBuilds:0,productionAuthority:false,providerExecution:false,actualConsumerParity:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  g("diff","--check",PARENT,"HEAD");
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  return validate({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,
    entries:Object.fromEntries(keys.map(p=>[p,g("ls-tree","HEAD","--",p)]))},e);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
