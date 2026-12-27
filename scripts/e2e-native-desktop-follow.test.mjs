import assert from "node:assert/strict";
import {mkdirSync,mkdtempSync,rmSync,readFileSync,symlinkSync,realpathSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {externalFixtureEdit,exactFreshProgressCandidates,exactObservedEvent} from "./e2e-native-desktop-follow.mjs";
test("real bounded external process edits only the exact fresh named file",()=>{
 const root=mkdtempSync(path.join(realpathSync(os.tmpdir()),"ge-desktop-follow-unit-"));
 try{
  const repo=path.join(root,"repo");mkdirSync(repo);
  assert.throws(()=>externalFixtureEdit(repo,"../foreign.txt"));externalFixtureEdit(repo,"e2e-follow-a.txt");
  assert.equal(readFileSync(path.join(repo,"e2e-follow-a.txt"),"utf8"),"Synthetic observed e2e-follow-a.txt\n");
  assert.throws(()=>externalFixtureEdit(repo,"e2e-follow-a.txt"));
 }finally{rmSync(root,{recursive:true,force:true})}
});
test("refuses existing progress directories and symlink redirection",()=>{
 const root=mkdtempSync(path.join(realpathSync(os.tmpdir()),"ge-desktop-follow-guard-"));
 try{
  const candidates=exactFreshProgressCandidates(root);assert.equal(candidates.length,2);
  mkdirSync(path.dirname(candidates[0]));mkdirSync(candidates[0]);assert.throws(()=>exactFreshProgressCandidates(root));
  rmSync(candidates[0],{recursive:true});assert.equal(exactFreshProgressCandidates(root).length,2);
  if(process.platform!=="win32"){
    symlinkSync(path.join(root,"missing"),candidates[0]);assert.throws(()=>exactFreshProgressCandidates(root));
  }
 }finally{rmSync(root,{recursive:true,force:true})}
});
test("real shell-observed receipt requires exact provider/session/checkout/call/path/status and rejects duplicate",()=>{
 const event={provider:"codex",sessionId:"00000000-0000-4000-8000-000000000093",toolUseId:"fixture-follow-first",worktreePath:"/fixture/checkout",paths:["e2e-follow-a.txt"],status:"observed",timestamp:1};
 const check=events=>exactObservedEvent(events,event.toolUseId,event.paths[0],event.worktreePath);
 assert.equal(check([event]),true);assert.equal(check([event,event]),false);
 for(const patch of [{provider:"claude"},{sessionId:"other"},{toolUseId:"other"},{worktreePath:"/foreign"},{paths:["e2e-follow-b.txt"]},{status:"reported"},{timestamp:0},{worktreePath:null}]){
  assert.equal(check([{...event,...patch}]),false);
 }
});
