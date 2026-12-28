// Exact consumer-only source scope; no compiler, build, mutable producer pins or admission.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
export const PARENT="74572e4b63f7620c4315b087ec7f85f652f8ab52";
export const TREE="9e535389c85af6347d9014e06cd482c79b6eca87";
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob 232a6a3e15fbd47a947071f994301396b7e2b5fe\t.github/workflows/e2e-regression.yml",
  "examples/plugins/rust-worktree-status-reference/reference-runner.py": "100644 blob 66988e9f7b5a924586401f34adb6ef7a8f6e6520\texamples/plugins/rust-worktree-status-reference/reference-runner.py",
  "scripts/plugin-worktree-reference-windows-private.ps1": "100644 blob 63edb3d8f3fc9ba221937d096a5cf0936ca5f547\tscripts/plugin-worktree-reference-windows-private.ps1",
  "scripts/plugin-worktree-consumer-pins.json": "100644 blob 6c2728156cb0a44adcd94a65f06060d88d8a75b5\tscripts/plugin-worktree-consumer-pins.json",
  "scripts/plugin-worktree-reference-consumer.py": "100644 blob 2910f5fad4d1d743190d98eb2e80a5ee628c9339\tscripts/plugin-worktree-reference-consumer.py",
  "scripts/plugin-worktree-reference-consumer.test.py": "100644 blob 555159e674a65726862224651f597c63c90f17ef\tscripts/plugin-worktree-reference-consumer.test.py"
});
export const UNCHANGED=Object.freeze({
  "src": "75b32e669c2ef3e744f3bc968d6bdc34704b19ff",
  "src-tauri": "8f79b15ac5ff3ef4a326a7b758384380c507759e",
  "plugin-host": "f1b69e83ed1da227c454949a9fc50719ce27d38e",
  "examples/plugins/rust-worktree-status-reference/contract": "bc1c54c4ad5ce4212e8bb274cb5859cd42c5e2bc",
  "examples/plugins/rust-worktree-status-reference/guest": "dc970b30e1425c32a5bbb79495ade318a452781f",
  "examples/plugins/rust-worktree-status-reference/sidecar": "0a3bc2948655a229995a1f817c0a4b233530dca1",
  "examples/plugins/rust-worktree-status-reference/host": "cb9516be994b5daf8015abf629efa1c53712eec9",
  "examples/plugins/rust-worktree-status-reference/Cargo.lock": "627613b2cfd7bfe66c2592faa44c6bb9a1c98d0c",
  "examples/plugins/rust-worktree-status-reference/Cargo.toml": "a06a5c15dca037bdf5709f73d8a91fea627ec349",
  "examples/plugins/rust-worktree-status-reference/reference-proof.py": "3457412ac37acd62c7ec87761521f62f8379579c"
});
export const GUARDS=["scripts/plugin-worktree-consumer-scope.mjs","scripts/plugin-worktree-consumer-scope.test.mjs"];
const keys=Object.keys(PINS).concat(GUARDS).sort();
const eq=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw new Error("scope:"+label);};
export function validate(o,e){
  for(const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  eq(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),true,"head/tree");eq(o.head,e.GITHUB_SHA,"source");eq(o.parent,PARENT,"parent");eq(o.parentTree,TREE,"parent tree");eq(o.dirty,"","clean");
  eq([...o.paths].sort(),keys,"exact changed paths");
  for(const [p,pin] of Object.entries(PINS))eq(o.entries[p],pin,p);
  for(const [p,pin] of Object.entries(UNCHANGED))eq(o.unchanged[p],pin,"unchanged:"+p);
  for(const p of GUARDS)eq(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,true,"guard mode");
  return {scope:"worktree-reference-consumer",sourceSha:o.head,sourceTree:o.tree,producerParentSha:PARENT,producerParentTree:TREE,consumerTargets:["linux","windows","macos-intel"],expectedNewBuilds:0,sharedComponentSha256:"b70b8364f8dc902291a168dc2658a84a0c5ba7ea5d28bd04525afdef886eb705",producerArtifactIds:[18042610012,18041354488,18041593687],productionAuthority:false,providerExecution:false,expectedFixedSyntheticParityCases:3};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  g("diff","--check",PARENT,"HEAD");
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  return validate({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,
    entries:Object.fromEntries(keys.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
