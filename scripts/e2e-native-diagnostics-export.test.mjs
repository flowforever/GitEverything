import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {boundaryFixture,verifyRetained,verifyExport} from './e2e-native-diagnostics-export.mjs';
const now=1750000000000,start=now-7200000,end=now-60000;
test('strict inclusive edge fixture and retained order',()=>{
 const f=boundaryFixture(start,end,now);
 assert.deepEqual(f.expected.map(r=>r[0]),[start,Math.floor((start+end)/2),end]);
 verifyRetained(f.retained,f);
 assert.throws(()=>verifyRetained(f.records,f));
 assert.throws(()=>verifyRetained(f.retained.slice(1),f));
 assert.throws(()=>verifyRetained([...f.retained].reverse(),f));
});
test('rejects future, reversed, stale or fractional date range',()=>{
 for(const xs of [[start,now+1,now],[end,start,now],[now-5*3600000,end,now],[start+.1,end,now]])assert.throws(()=>boundaryFixture(...xs));
});
test('export reads exact bytes, rejects changed contents and symlink',()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-export-unit-'));
 try{
  const file=path.join(root,'report.txt'),link=path.join(root,'link.txt');
  writeFileSync(file,'synthetic\n');assert.equal(verifyExport(file,'synthetic\n').byteLength,10);
  assert.throws(()=>verifyExport(file,'synthetic'));
  if(process.platform!=='win32'){symlinkSync(file,link);assert.throws(()=>verifyExport(link,'synthetic\n'));}
 }finally{rmSync(root,{recursive:true});}
});
