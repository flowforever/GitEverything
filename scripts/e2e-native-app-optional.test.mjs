import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,existsSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {SCENARIOS,seedOptional,verifyMemory} from './e2e-native-app-optional.mjs';
test('all three exact old-profile seed variants; no missing optional file invented; genuine independent Git worktree preserved',()=>{
 for(const scenario of SCENARIOS){
  const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.'));const old={GIT_CONFIG_GLOBAL:process.env.GIT_CONFIG_GLOBAL,GIT_CONFIG_NOSYSTEM:process.env.GIT_CONFIG_NOSYSTEM};
  try{
   process.env.GIT_CONFIG_GLOBAL=path.join(root,'gitconfig');process.env.GIT_CONFIG_NOSYSTEM='1';
   const repo=path.join(root,'home','FixtureCheckout'),out=path.join(root,'out');mkdirSync(repo,{recursive:true});mkdirSync(out);mkdirSync(path.join(root,'data'));
   const git=(...args)=>{const r=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);};
   git('init','-b','main');git('config','user.name','GitEverything Test');git('config','user.email','test@example.invalid');git('config','commit.gpgsign','false');git('commit','--allow-empty','-m','synthetic fixture');
   const seed=seedOptional(root,repo,scenario,out),file=path.join(seed.profile,'last-checkout.json');
   assert.equal(seed.memoryState,scenario.slice('app-optional-'.length));
   if(scenario.endsWith('-missing'))assert.equal(existsSync(file),false);
   if(scenario.endsWith('-empty'))assert.equal(readFileSync(file).length,0);
   const stamped={path:repo,mainPath:repo,at:seed.start+1};
   const raw={...(seed.sibling?JSON.parse(readFileSync(file)):{}),[seed.identity]:stamped};
   assert.ok(verifyMemory(raw,seed,false,seed.start+2));
   for(const bad of [{...raw,foreign:{}},{...raw,[seed.identity]:{...stamped,path:'/foreign'}},{...raw,[seed.identity]:{...stamped,at:seed.start-1}}])assert.throws(()=>verifyMemory(bad,seed,false,seed.start+2));
   if(seed.sibling){
    assert.throws(()=>verifyMemory({...raw,'fixture-malformed-record':{}},seed,false,seed.start+2));
    const s=seed.sibling;assert.ok(verifyMemory({...raw,[s.id]:{...s.entry,at:seed.start+1}},seed,true,seed.start+2));
    assert.throws(()=>verifyMemory({...raw,[s.id]:{...s.entry,path:s.main,at:seed.start+1}},seed,true,seed.start+2));
   }
   assert.throws(()=>seedOptional(root,repo,scenario,out));
  }finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}rmSync(root,{recursive:true,force:true});}
 }
});
