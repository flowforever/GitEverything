import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {boundaryFixture,verifyRetained,verifyRetainedAfterSave,verifyExport} from './e2e-native-diagnostics-export.mjs';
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
 const root=realpathSync(mkdtempSync(path.join(os.tmpdir(),'ge-export-unit-')));
 try{
  const file=path.join(root,'report.txt'),link=path.join(root,'link.txt');
  writeFileSync(file,'synthetic\n');assert.equal(verifyExport(file,'synthetic\n').byteLength,10);
  assert.throws(()=>verifyExport(file,'synthetic'));
  if(process.platform!=='win32'){symlinkSync(file,link);assert.throws(()=>verifyExport(link,'synthetic\n'));}
 }finally{rmSync(root,{recursive:true});}
});

test('post-save real refresh pair is narrowly scoped; fixture and original exact proof remain unchanged',()=>{
 const f=boundaryFixture(start,end,now);
 const pair=[{at:now+100,event:'github_work_accounts_started'},{at:now+101,event:'github_work_accounts_loaded'}];
 const check=rows=>verifyRetainedAfterSave(rows,f,now,now+200,end);
 assert.equal(check(f.retained),0);
 assert.equal(check([...f.retained,...pair]),2);
 for(const rows of [
  f.retained.slice(1),[...f.retained].reverse(),[...f.retained,pair[0]],
  [...f.retained,...pair].reverse(),[...f.retained,...pair,pair[1]],
  [...f.retained,{...pair[0],at:now-1},pair[1]],
  [...f.retained,pair[0],{...pair[1],at:now+201}],
  [...f.retained,{...pair[0],payload:'private-canary'},pair[1]],
  [...f.retained,pair[0],{...pair[1],event:'other_event'}],
  [...f.retained,{...pair[0],at:now+102},pair[1]],
 ])assert.throws(()=>check(rows));
 assert.throws(()=>verifyRetained([...f.retained,...pair],f),'Initial exact retained proof must never allow extras');
});

import {parseWindowsSaveQualification} from './e2e-native-diagnostics-export.mjs';
test('Windows native Save only accepts exact qualification and completion, no raw values',()=>{
 assert.equal(parseWindowsSaveQualification('ACTUAL_OWNED_SAVE_DIALOG_CANCEL\r\n','cancel'),null);
 for(const kind of ['full','stem-labelled'])assert.equal(parseWindowsSaveQualification('ACTUAL_SAVE_FILENAME_QUALIFIED kind='+kind+'\r\nACTUAL_OWNED_SAVE_DIALOG_SAVE\r\n','save'),kind);
 for(const x of ['ACTUAL_OWNED_SAVE_DIALOG_SAVE','ACTUAL_SAVE_FILENAME_QUALIFIED kind=other\nACTUAL_OWNED_SAVE_DIALOG_SAVE','ACTUAL_SAVE_FILENAME_QUALIFIED kind=full\nraw-private-text\nACTUAL_OWNED_SAVE_DIALOG_SAVE','ACTUAL_SAVE_FILENAME_QUALIFIED kind=stem-labelled\nACTUAL_OWNED_SAVE_DIALOG_CANCEL','ACTUAL_SAVE_FILENAME_QUALIFIED kind=full\nACTUAL_SAVE_FILENAME_QUALIFIED kind=full\nACTUAL_OWNED_SAVE_DIALOG_SAVE'])assert.throws(()=>parseWindowsSaveQualification(x,'save'));
 assert.throws(()=>parseWindowsSaveQualification('ACTUAL_SAVE_FILENAME_QUALIFIED kind=full\nACTUAL_OWNED_SAVE_DIALOG_CANCEL','cancel'));
});
