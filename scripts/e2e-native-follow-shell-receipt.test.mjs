import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,realpathSync,writeFileSync,rmSync,lstatSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {parseShellReceipt,actualBeforeSnapshot,exactScopedShellReceipt} from './e2e-native-follow-shell-receipt.mjs';
const repo=path.resolve('fixture-repo'),session='00000000-0000-4000-8000-000000000093',call='fixture-follow-probe',file='e2e-follow-a.txt';
const ev={provider:'codex',sessionId:session,toolUseId:call,worktreePath:repo,paths:[],status:'uncertain',timestamp:100};
const item={common:path.join(repo,'.git'),event:ev,before:{}};
const expected={repo,session,call,since:99,now:101,before:{}};
test('actual Bash opaque before receipt is uncertain with exact scope and empty snapshot, not Pending',()=>{
 assert.equal(exactScopedShellReceipt([item],expected),true);
 for(const row of [{...item,event:{...ev,status:'pending'}},{...item,event:{...ev,paths:[file]}},{...item,event:{...ev,timestamp:102}},{...item,event:{...ev,worktreePath:path.resolve('foreign')}},{...item,event:{...ev,provider:'claude'}},{...item,event:{...ev,sessionId:'other'}},{...item,event:{...ev,toolUseId:'other'}},{...item,common:path.resolve('foreign')},{common:item.common,event:ev},{...item,before:{[file]:{status:'??',size:1,modified_ns:'1'}}},{...item,registered_anchors:['foreign']}])assert.equal(exactScopedShellReceipt([row],expected),false);
 assert.equal(exactScopedShellReceipt([item,item],expected),false);
 const post={common:item.common,event:{...ev,status:'observed',paths:[file],timestamp:101}};
 const postExpected={repo,session,call,since:100,now:102,file};
 assert.equal(exactScopedShellReceipt([post],postExpected),true);
 for(const row of [item,{...post,before:{}},{...post,event:{...post.event,paths:[file,'other']}},{...post,event:{...post.event,status:'reported'}}])assert.equal(exactScopedShellReceipt([row],postExpected),false);
});
test('real owned fixture bytes and nanosecond metadata are exact above Number-safe range',()=>{
 const root=mkdtempSync(path.join(realpathSync.native(os.tmpdir()),'ge-follow-shell-receipt-'));
 try{
  writeFileSync(path.join(root,file),'Synthetic observed '+file+'\n');
  const before=actualBeforeSnapshot(root,[file]);const ns=lstatSync(path.join(root,file),{bigint:true}).mtimeNs;assert.equal(before[file].modified_ns,ns.toString());assert.ok(ns>BigInt(Number.MAX_SAFE_INTEGER));
  const parsed=parseShellReceipt('{"common":'+JSON.stringify(path.join(root,'.git'))+',"event":'+JSON.stringify({...ev,worktreePath:root})+',"before":{"'+file+'":{"status":"??","size":'+before[file].size+',"modified_ns":'+ns+'}}}');
  const expected={repo:root,session,call,since:99,now:101,before};assert.equal(exactScopedShellReceipt([parsed],expected),true);
  for(const v of [{...before[file],modified_ns:(ns+1n).toString()},{...before[file],size:before[file].size+1},{...before[file],status:' M'}])assert.equal(exactScopedShellReceipt([parsed],{...expected,before:{[file]:v}}),false);
  assert.throws(()=>parseShellReceipt('{"modified_ns":1.1}'));assert.throws(()=>parseShellReceipt('{"modified_ns":"123"}'));assert.throws(()=>actualBeforeSnapshot(root,['../escape']));
 }finally{rmSync(root,{recursive:true,force:true});}
});
