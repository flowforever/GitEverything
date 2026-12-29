/** Exact immutable SDK-only test source gate; no application or runtime. */
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFileSync,lstatSync,realpathSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
const ROOT=realpathSync(fileURLToPath(new URL("../",import.meta.url)));
const BASE="284c994eb3ba18fbd7a9ecd66d4b5dd985606452",PRODUCT="d57a7285f1432c3021add6d38d1de92c1d357bcf",PRODUCT_TREE="5be89c5001ead7853ea4ac9c580827f866ba1259";
const SELF="scripts/plugin-sdk-acquisition-parity-scope.mjs",WORKFLOW=".github/workflows/e2e-regression.yml",REF="refs/heads/test/plugin-sdk-acquisition-parity-storage";
const PINS={".github/workflows/e2e-regression.yml":"1d78e658ad36d6445e8ceda35ec675ff2ad7dcd32f4ca7356c949cc84c5344fc","scripts/plugin-sdk-acquisition-parity-storage.mjs":"5d1e21eaaa4c8dff7489209de0955a49aab169bc3c5a90820535d596dcfa6e37","scripts/plugin-sdk-acquisition-parity-run.mjs":"5b305e9498a503c509b31fed20d08d678752f6852443ceecc4444ef4e5b456b9"};
const BLOBS={"packages/plugin-sdk/source-resolver.mjs":"a8e1759626c5fe08530c1d0ad1a88c15c960d70a","packages/plugin-sdk/source-resolver.test.mjs":"a813c365cfef2b5165cce698b078d548b4b192e3","packages/plugin-sdk/distribution.test.mjs":"ab3ac634aebf3d2fb23a3b51e57daabfb692816f","packages/plugin-sdk/README.md":"fbb51728348cc4fcf34b2fef316180085d053e8e"};
const require=(v,m)=>{if(!v)throw new Error(m);};
const sha=b=>createHash("sha256").update(b).digest("hex");
const git=(...args)=>execFileSync("git",["-C",ROOT,...args],{maxBuffer:16*1024*1024,timeout:30000}).toString("utf8").trim();
function raw(path,head){
 const p=join(ROOT,path),st=lstatSync(p),bytes=readFileSync(p);
 require(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&realpathSync(p)===p,"aliased source file");
 const blob=createHash("sha1").update(Buffer.from("blob "+bytes.length+"\0")).update(bytes).digest("hex");
 require(git("ls-tree",head,"--",path)==="100644 blob "+blob+"\t"+path,"exact blob or mode mismatch");
 return bytes;
}
const env=process.env;
require(env.GITHUB_ACTIONS==="true"&&env.RUNNER_ENVIRONMENT==="github-hosted"&&env.RUNNER_OS==="Linux"&&env.GITHUB_REPOSITORY==="flowforever/GitEverything"&&env.GITHUB_REPOSITORY_ID==="1460836179"&&env.GITHUB_REPOSITORY_OWNER_ID==="1191872"&&env.GITHUB_EVENT_NAME==="workflow_dispatch"&&env.GITHUB_REF===REF&&env.GITHUB_RUN_ATTEMPT==="1"&&env.GITHUB_WORKFLOW_REF==="flowforever/GitEverything/"+WORKFLOW+"@"+REF&&env.GITHUB_WORKFLOW_SHA===env.GITHUB_SHA,"wrong hosted scope");
const e=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,"utf8"));
require((e.ref===REF||e.ref===REF.slice(11))&&e.inputs&&Object.keys(e.inputs).length===1&&e.inputs.profile==="refactor-baseline"&&e.repository?.id===1460836179&&e.repository?.owner?.id===1191872,"wrong event");
const head=git("rev-parse","HEAD"),tree=git("rev-parse","HEAD^{tree}");
require(head===env.GITHUB_SHA&&git("show","-s","--format=%P",head)===PRODUCT&&git("rev-parse",PRODUCT+"^{tree}")===PRODUCT_TREE&&git("show","-s","--format=%P",PRODUCT)===BASE,"wrong product ancestry");
const paths=git("diff","--name-only","--no-renames",PRODUCT,head).split("\n").sort();
require(JSON.stringify(paths)===JSON.stringify([SELF,...Object.keys(PINS)].sort()),"wrong control scope");
const productPaths=git("diff","--name-only","--no-renames",BASE,PRODUCT).split("\n").sort();
require(JSON.stringify(productPaths)===JSON.stringify(Object.keys(BLOBS).sort()),"wrong product scope");
for(const [p,blob] of Object.entries(BLOBS)){require(git("ls-tree",head,"--",p)==="100644 blob "+blob+"\t"+p,"wrong product blob");raw(p,head);}
const own=sha(raw(SELF,head));
for(const [p,pin] of Object.entries(PINS)){
 let b=raw(p,head);
 if(p===WORKFLOW){const marker=own+"  "+SELF;const text=b.toString("utf8");require(text.split(marker).length===2,"scope digest missing");b=Buffer.from(text.replace(marker,"__SCOPE_SHA__  "+SELF));}
 require(sha(b)===pin,"wrong exact control pin: "+p);
}
require(git("status","--porcelain","--untracked-files=all")==="","dirty source");
git("diff","--check",PRODUCT,head);
console.log(JSON.stringify({sourceSha:head,sourceTree:tree,product:PRODUCT,productTree:PRODUCT_TREE,base:BASE,scope:"offline-sdk-storage-only",applicationPackage:false,workerLaunch:false,providerLaunch:false,productionAuthority:false,nativeTests:false,typescriptRerun:false,productChanges:productPaths,controlChanges:paths}));
