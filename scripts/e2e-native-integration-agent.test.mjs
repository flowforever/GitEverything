import assert from "node:assert/strict";import test from "node:test";import {spawnSync} from "node:child_process";import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,realpathSync,rmSync} from "node:fs";import path from "node:path";import os from "node:os";
import {exactResearchArgv,exactAutomationArgv,seedDocuments,prepareIntegrationInputs,exactStart,exactResearchResult,exactLocalRows,assertLocalResult,exactResearchSubmit,researchSubmitXPath} from "./e2e-native-integration-agent.mjs";
import {createHash} from "node:crypto";
const repo="/fixture/home/FixtureCheckout",exe="/fixture/gitdesktop",binary="/fixture/integration-agent/bin/codex",parent={pid:"23",start:"123"},h=t=>createHash("sha256").update(t).digest("hex");
test("private seed exact selected provider and only repo-local Automation, no implicit code placement",()=>{
 const r=seedDocuments(repo,binary,"research"),a=seedDocuments(repo,binary,"automation");
 assert.deepEqual(Object.keys(r),["settings.json"]);assert.deepEqual(Object.keys(a),["settings.json","automations.json","local-prs.json"]);
 assert.equal(r["settings.json"].settings.reviewAi.cliPath,binary);assert.equal(r["settings.json"].settings.defaultAgent,"codex");assert.equal(r["settings.json"].settings.autoFetch,false);
 assert.deepEqual(a["automations.json"].config,{schemaVersion:2,lifecycles:{},repos:{[repo+"/.git"]:{lifecycles:{"pr-open":{general:{enabled:true}}}}}});
 const row=exactLocalRows(a["local-prs.json"],repo+"/.git")[0];assert.deepEqual(row.comments,[]);
 const after={...row,comments:[{id:"r",createdAt:"now",author:"GitDesktop",body:"Fixture Automation Result fixture-automation-after"}]};assert.equal(assertLocalResult(row,after),true);
 for(const bad of [{...after,head:"foreign"},{...after,comments:[]},{...after,comments:[...after.comments,...after.comments]},{...after,comments:[{...after.comments[0],body:"wrong"}]}])assert.throws(()=>assertLocalResult(row,bad));
});
test("exact read-only CLI argv, private result and source-owner-bound launch",()=>{
 const text="# Fixture Research Result\n\nSynthetic local report (no real web source).";
 const r={mode:"research",cwd:repo,argv:exactResearchArgv(repo),parentPid:Number(parent.pid),parentStart:parent.start,parentExe:exe,resultSha256:h(text),promptSha256:h("fixture")};
 assert.equal(exactStart(r,"research",repo,parent,exe),true);assert.ok(exactAutomationArgv(repo).includes("read-only"));
 for(const bad of [{...r,argv:["other"]},{...r,cwd:"/other"},{...r,parentExe:"/other"},{...r,parentStart:"456"},{...r,parentPid:"23"},{...r,parentPid:24},{...r,resultSha256:h("other")}])assert.throws(()=>exactStart(bad,"research",repo,parent,exe));
 const row={repoPath:repo,agent:"codex",model:"fixture-model",depth:"brainstorm",nativeSessionId:"00000000-0000-4000-8000-000000000079",origin:{topic:"Fixture: compare two local design alternatives"},report:{title:"Fixture Research Result",report:text},reportPath:null,error:null,stopped:false};
 assert.equal(exactResearchResult(row,repo),true);for(const bad of [{...row,reportPath:"repo.md"},{...row,agent:"claude"},{...row,repoPath:"/other"},{...row,report:{title:"wrong",report:text}}])assert.equal(exactResearchResult(bad,repo),false);
});

test("actual private Git setup preserves existing dirty fixture while creating exact local comparison; no provider launched",()=>{
 const root=mkdtempSync(path.join(realpathSync(os.tmpdir()),"ge-int003-setup-")),repo=path.join(root,"home","FixtureCheckout"),base=path.join(root,"integration-agent"),binary=path.join(base,"bin","codex"),profile=path.join(root,"data","io.github.flowforever.giteverything.e2e");
 const env={PATH:"/usr/bin:/bin",HOME:path.join(root,"home"),GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_SYSTEM:"/dev/null",GIT_CONFIG_GLOBAL:"/dev/null",GIT_ALLOW_PROTOCOL:"file"};
 const git=(...args)=>{const r=spawnSync("/usr/bin/git",["-C",repo,...args],{env,encoding:"utf8",timeout:10000});assert.equal(r.status,0);return r.stdout.trim();};
 try{
  mkdirSync(repo,{recursive:true});mkdirSync(path.join(root,"data"),{mode:0o700});git("init","-b","main");git("config","user.name","Fixture");git("config","user.email","fixture@example.invalid");git("config","commit.gpgsign","false");
  writeFileSync(path.join(repo,"e2e-file.txt"),"base\n");git("add","e2e-file.txt");git("commit","-m","base");writeFileSync(path.join(repo,"e2e-file.txt"),"base\nchanged\n");
  prepareIntegrationInputs({root,repo,base,binary,profile,mode:"automation"});
  assert.equal(git("branch","--show-current"),"main");assert.equal(git("status","--porcelain"),"M e2e-file.txt");assert.equal(readFileSync(path.join(repo,"e2e-file.txt"),"utf8"),"base\nchanged\n");
  assert.equal(git("diff","--name-only","main...fixture-automation"),"integration.txt");assert.match(git("diff","main...fixture-automation"),/-fixture-automation-before[\s\S]*\+fixture-automation-after/);assert.equal(git("worktree","list","--porcelain").split("worktree ").length-1,1);
  assert.deepEqual(JSON.parse(readFileSync(path.join(profile,"local-prs.json"))),seedDocuments(repo,binary,"automation")["local-prs.json"]);
  assert.throws(()=>prepareIntegrationInputs({root,repo,base,binary,profile,mode:"automation"}));
 }finally{rmSync(root,{recursive:true,force:true});}
});

test("exact Research composer submit rejects tab, duplicates, hidden, disabled, wrong field or focus",()=>{
 const f={};const composer={querySelectorAll:()=>[f]};f.parentElement=composer;
 const node={disabled:false,getAttribute:()=>null,closest:()=>composer,getClientRects:()=>[{}]};
 let rows=[node];const style={visibility:"visible",pointerEvents:"auto"};
 const doc={evaluate:(x,d,res,kind)=>{assert.equal(x,researchSubmitXPath);assert.equal(kind,7);return {snapshotLength:rows.length,snapshotItem:()=>rows[0]};},activeElement:f,hasFocus:()=>true,defaultView:{getComputedStyle:()=>style}};
 assert.match(researchSubmitXPath,/textarea.*parent::div.*not\(@role='tab'\).*not\(@disabled\).*normalize-space/);
 assert.equal(exactResearchSubmit(doc,researchSubmitXPath),true);
 rows=[node,node];assert.equal(exactResearchSubmit(doc,researchSubmitXPath),false);rows=[];assert.equal(exactResearchSubmit(doc,researchSubmitXPath),false);rows=[node];
 node.getAttribute=k=>k==="role"?"tab":null;assert.equal(exactResearchSubmit(doc,researchSubmitXPath),false);node.getAttribute=()=>null;node.disabled=true;assert.equal(exactResearchSubmit(doc,researchSubmitXPath),false);node.disabled=false;
 style.visibility="hidden";assert.equal(exactResearchSubmit(doc,researchSubmitXPath),false);style.visibility="visible";doc.activeElement={};assert.equal(exactResearchSubmit(doc,researchSubmitXPath),false);doc.activeElement=f;composer.querySelectorAll=()=>[f,{}];assert.equal(exactResearchSubmit(doc,researchSubmitXPath),false);
});
