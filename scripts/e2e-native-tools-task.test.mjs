import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createTaskFixture,readTaskReceipt} from './e2e-native-tools-task.mjs';
test('actual local synthetic task receipt guards exact path and literal argv; never a GUI pass',()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-task-unit-'));
 try{
  const repo=path.join(root,'home','FixtureCheckout');mkdirSync(repo,{recursive:true});
  const f=createTaskFixture(root,repo);
  assert.throws(()=>createTaskFixture(root,repo));
  assert.throws(()=>readTaskReceipt(f,repo));
  const wrong=spawnSync('/bin/bash',[f.file,'--label','hello world','|','$FIXTURE'],{cwd:root,encoding:'utf8'});assert.notEqual(wrong.status,0);
  const result=spawnSync('/bin/bash',[f.file,'--label','hello world','|','$FIXTURE'],{cwd:repo,encoding:'utf8'});assert.equal(result.status,0);
  assert.deepEqual(readTaskReceipt(f,repo),{cwd:repo,argv:['--label','hello world','|','$FIXTURE']});
  assert.notEqual(spawnSync('/bin/bash',[f.file,'--label','hello world','|','$FIXTURE'],{cwd:repo,encoding:'utf8'}).status,0);
  writeFileSync(f.receipt,repo+'\0wrong\0');assert.throws(()=>readTaskReceipt(f,repo));
 }finally{rmSync(root,{recursive:true,force:true});}
});
