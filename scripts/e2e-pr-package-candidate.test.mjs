import assert from "node:assert/strict";
import { readFileSync,mkdtempSync,mkdirSync,symlinkSync,rmSync,realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { candidateContext,candidateConfig,pairManifest,packageSourceMode,canonicalRunnerChild,reuseSelected } from "./e2e-pr-package-candidate.mjs";
const a="a".repeat(40),b="b".repeat(40),c="c".repeat(40),d="d".repeat(40);
const repo={id:1460836179,full_name:"flowforever/GitEverything"};
const env={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:repo.full_name,GITHUB_REPOSITORY_ID:String(repo.id),GITHUB_EVENT_NAME:"pull_request",GITHUB_REF:"refs/pull/355/merge",GITHUB_SHA:a,GITHUB_JOB:"packaged-linux",GITHUB_RUN_ID:"123",GITHUB_RUN_ATTEMPT:"1"};
const event={number:355,pull_request:{base:{sha:b,ref:"master",repo},head:{sha:c,repo}}};
const identity={sourceSha:a,sourceTree:d,productEquivalent:false,releaseVerified:false,nonTestChanges:["src/App.tsx"]};
const context=()=>candidateContext(env,event,identity,[b,c],true);
test("exact same-repository PR merge candidate cannot claim stable updater continuity",()=>{
 const x=context();assert.equal(x.sourceSha,a);assert.equal(x.sourceTree,d);assert.equal(x.baseSha,b);assert.equal(x.headSha,c);
 assert.equal(x.oldVersion,"0.15.111");assert.equal(x.candidateVersion,"0.15.112");
 assert.equal(x.channel,"unpublished-disposable-pr-candidate");assert.equal(x.releaseVerified,false);assert.equal(x.stableUpdaterContinuity,false);assert.equal(x.caseAdmitted,false);
});
test("rejects wrong host, event, repository, ref, run, head, or self-hosted candidate",()=>{
 for(const [k,v] of Object.entries({RUNNER_ENVIRONMENT:"self-hosted",GITHUB_EVENT_NAME:"schedule",GITHUB_REPOSITORY:"other/GitEverything",GITHUB_REPOSITORY_ID:"0",GITHUB_REF:"refs/heads/master",GITHUB_SHA:b,GITHUB_RUN_ID:"no",GITHUB_RUN_ATTEMPT:"0",GITHUB_ACTIONS:"false"})){
  assert.throws(()=>candidateContext({...env,[k]:v},event,identity,[b,c],true));
 }
 const wrong=structuredClone(event);wrong.pull_request.head.repo.id=123;assert.throws(()=>candidateContext(env,wrong,identity,[b,c],true));
 for(const p of [[c,b],[b],[b,a]])assert.throws(()=>candidateContext(env,event,identity,p,true));
 assert.throws(()=>candidateContext(env,event,identity,[b,c],false));
 assert.throws(()=>candidateContext(env,event,{...identity,productEquivalent:true},[b,c],true));
 assert.throws(()=>candidateContext(env,event,{...identity,nonTestChanges:null},[b,c],true));
});
test("both package routes require the approved immutable baseline, exact current source and proof shape",()=>{
 const old="12e765ef63790bd41900bcd0164e088ae2a8b520",tree="bdaa0a50a89c8b4f76e02c0655bef056438c1043";
 const frozen={...identity,baselineSha:old,baselineTree:tree,checkedBase:old,productEquivalent:true,nonTestChanges:[],sourceRelation:"exact-product-test-only-delta"};
 const candidate={...frozen,productEquivalent:false,nonTestChanges:["src/App.tsx"],sourceRelation:"unproven-or-product-changed"};
 const route=(id,e=env,bt=tree,head=a,t=d,clean=true)=>packageSourceMode(e,id,head,t,bt,clean);
 assert.equal(route(frozen),"frozen");assert.equal(route(candidate),"candidate");
 assert.equal(route(frozen,{...env,GITHUB_EVENT_NAME:"schedule"}),"frozen");
 assert.throws(()=>route(candidate,{...env,GITHUB_EVENT_NAME:"schedule"}));
 for(const id of [frozen,candidate]){
  for(const [k,v] of Object.entries({baselineSha:b,baselineTree:c,checkedBase:null,sourceSha:b,sourceTree:c,releaseVerified:true,nonTestChanges:null,sourceRelation:"local-replay-equivalent-tree"})){
   assert.throws(()=>route({...id,[k]:v}));
  }
  assert.throws(()=>route(id,env,c));assert.throws(()=>route(id,env,tree,b));
  assert.throws(()=>route(id,env,tree,a,c));assert.throws(()=>route(id,env,tree,a,d,false));
 }
 assert.throws(()=>route({...frozen,nonTestChanges:["src/App.tsx"]}));
 assert.throws(()=>route({...candidate,nonTestChanges:[]}));
});
test("direct canonical runner child accepts real parent aliases and refuses nested, external or symlink children",()=>{
 const base=mkdtempSync(path.join(os.tmpdir(),"ge-candidate-root-"));
 try{
  const runner=path.join(base,"runner"),alias=path.join(base,"runner-alias"),outside=path.join(base,"outside");
  mkdirSync(runner);mkdirSync(outside);mkdirSync(path.join(runner,"build"));
  const type=process.platform==="win32"?"junction":"dir";
  symlinkSync(runner,alias,type);symlinkSync(outside,path.join(runner,"redirect"),type);
  const physical=realpathSync(runner);
  assert.equal(canonicalRunnerChild(path.join(alias,"build"),alias,true),path.join(physical,"build"));
  assert.equal(canonicalRunnerChild(path.join(alias,"new"),alias,false),path.join(physical,"new"));
  for(const [dir,exists] of [[runner,true],[outside,true],[path.join(runner,"build","nested"),false],[path.join(runner,"build"),false],[path.join(runner,"redirect"),true],[path.join(runner,"redirect"),false],[path.join(runner,"missing"),true]]){
   assert.throws(()=>canonicalRunnerChild(dir,alias,exists));
  }
 }finally{rmSync(base,{recursive:true,force:true});}
});
test("stable shaped config but ephemeral key and isolated loopback, never production identity",()=>{
 const fake=Buffer.from("untrusted comment: minisign public key fixture\nfixture\n").toString("base64"),other=Buffer.from("other").toString("base64");
 for(const slot of ["linux","windows","macos"]){
  const v=candidateConfig(slot,fake,other);assert.equal(v.identifier,"io.github.flowforever.gitdesktop");assert.equal(v.mainBinaryName,"gitdesktop-flowforever");assert.equal(v.version,"0.15.112");
  assert.equal(v.productName,slot==="windows"?"GitDesktop Flowforever":"GitEverything");
  assert.deepEqual(v.plugins.updater.endpoints,["https://127.0.0.1:18443/latest.json"]);
  assert.equal(v.plugins.updater.pubkey,fake);assert.equal(v.plugins.updater.requireSignedVersion,true);
 }
 assert.throws(()=>candidateConfig("linux",fake,fake));assert.throws(()=>candidateConfig("unknown",fake,other));
});
test("candidate receipt requires distinct installer and verified old/candidate signature digest",()=>{
 const name="GitDesktop-Flowforever-linux-x86_64.AppImage";
 const asset={name,bytes:123,sha256:"a".repeat(64),signatureSha256:"b".repeat(64)};
 const newer={...asset,sha256:"c".repeat(64)};
 const signing={oldStableSignatureVerified:true,ephemeralCandidateSignatureVerified:true,candidatePublicKeySha256:"d".repeat(64),candidateConfigSha256:"e".repeat(64)};
 assert.equal(pairManifest(context(),"linux",asset,newer,signing).caseAdmitted,false);
 assert.throws(()=>pairManifest(context(),"linux",asset,asset,signing));
 assert.throws(()=>pairManifest(context(),"linux",asset,newer,{...signing,ephemeralCandidateSignatureVerified:false}));
 assert.throws(()=>pairManifest(context(),"linux",asset,{...newer,name:"unverified.AppImage"},signing));
});
function assertPackageGates(raw) {
 const workflow=raw.replace(/\r\n/g,"\n");
 for(const platform of ["linux","windows","macos"]){
  const matches=workflow.split(`  packaged-${platform}:\n`);
  assert.equal(matches.length,2,`Expected one exact ${platform} job`);
  const part=matches[1].split(/^  [a-z-]+:\s*$/m)[0];
  assert.match(part,/package-candidate\.mjs route/);assert.match(part,/if: steps\.package-source\.outputs\.mode == 'frozen'/);
  assert.match(part,/node scripts\/e2e-source-identity\.mjs/);assert.match(part,new RegExp(`e2e-packaged-download\\.mjs ${platform}`));
  assert.equal(part.match(new RegExp(`e2e-pr-package-candidate\\.sh ${platform}`,"g")).length,1);
  assert.doesNotMatch(part,/secrets\.|continue-on-error/);
  {
   assert.match(part,/actions: read/);
   assert.match(part,new RegExp(`e2e-pr-package-candidate-reuse\\.py ${platform}`));
   assert.match(part,new RegExp(`e2e-pr-package-candidate\\.mjs reuse ${platform}`));
   assert.match(part,/steps\.package-source\.outputs\.reuse == 'true'/);
   assert.match(part,/steps\.package-source\.outputs\.reuse != 'true'/);
  }
 }
 assert.match(workflow,/test "\$PACKAGED_LINUX_RESULT" = success/);
 assert.match(workflow,/node scripts\/check-e2e-catalog\.mjs --require-complete/);
}
test("ordinary three platform package gates keep frozen guard, exact candidate build and native runtime",()=>{
 const workflow=readFileSync(new URL("../.github/workflows/e2e-regression.yml",import.meta.url),"utf8");
 const lf=workflow.replace(/\r\n/g,"\n");
 assertPackageGates(lf);
 assertPackageGates(lf.replace(/\n/g,"\r\n"));
 assert.throws(()=>assertPackageGates(lf.replace("  packaged-windows:\n","  wrong-windows:\n")));
 assert.throws(()=>assertPackageGates(lf.replace("node scripts/e2e-source-identity.mjs","echo unverified")));
});

test("only the exact #361 same-product base selects sealed package reuse; no fresh fallback",()=>{
 const ctx={...context(),prNumber:361,baseSha:"def4cfaa2b3bb49619be2dfc78d7d120d5e56a08"};
 for(const slot of ["linux","windows","macos"])assert.equal(reuseSelected({...ctx,job:`packaged-${slot}`}),true);
 assert.throws(()=>reuseSelected({...ctx,baseSha:a}));assert.throws(()=>reuseSelected({...ctx,job:"packaged-other"}));
 assert.equal(reuseSelected({...ctx,prNumber:363}),false);
});

test("only exact #362 registry-only product base selects new sealed producer reuse",()=>{
 const ctx={...context(),prNumber:362,baseSha:"e40b43774b5e29bbb8bbe375f2233ae5c8b0d407"};
 for(const slot of ["linux","windows","macos"])assert.equal(reuseSelected({...ctx,job:`packaged-${slot}`}),true);
 assert.throws(()=>reuseSelected({...ctx,baseSha:a}));assert.throws(()=>reuseSelected({...ctx,job:"packaged-other"}));
 assert.equal(reuseSelected({...ctx,prNumber:363}),false);
});


test("post362 evidence route selects only exact branch/base and same repository live-event candidate",()=>{
 const base="a3561f64e70c341bf88a2aac978aeb42d7605a43",branch="test/e2e-historical-ten-additional-layers",ctx={...context(),prNumber:999,baseSha:base};
 const e={number:999,pull_request:{base:{sha:base,ref:"master",repo},head:{sha:ctx.headSha,ref:branch,repo}}};
 for(const slot of ["linux","windows","macos"])assert.equal(reuseSelected({...ctx,job:`packaged-${slot}`},e),true);
 assert.throws(()=>reuseSelected({...ctx,baseSha:a},e));assert.throws(()=>reuseSelected({...ctx,prNumber:998},e));assert.throws(()=>reuseSelected({...ctx,job:"packaged-other"},e));
 const other=structuredClone(e);other.pull_request.head.repo.id=123;assert.throws(()=>reuseSelected(ctx,other));
 const old=structuredClone(e);old.pull_request.head.ref="test/other";assert.equal(reuseSelected(ctx,old),false);
});


test("post363 maintenance route requires exact branch/base and same repository PR event",()=>{
 const base="fbfb7e081b4f180fd20bb7cbbcc634606b1d193e",branch="test/e2e-historical-diagnostics-restart-maintenance",ctx={...context(),prNumber:999,baseSha:base};
 const e={number:999,pull_request:{base:{sha:base,ref:"master",repo},head:{sha:ctx.headSha,ref:branch,repo}}};
 for(const slot of ["linux","windows","macos"])assert.equal(reuseSelected({...ctx,job:`packaged-${slot}`},e),true);
 assert.throws(()=>reuseSelected({...ctx,baseSha:a},e));assert.throws(()=>reuseSelected({...ctx,prNumber:998},e));assert.throws(()=>reuseSelected({...ctx,job:"packaged-other"},e));
 const other=structuredClone(e);other.pull_request.head.repo.id=123;assert.throws(()=>reuseSelected(ctx,other));
 const old=structuredClone(e);old.pull_request.head.ref="test/other";assert.equal(reuseSelected(ctx,old),false);
});
