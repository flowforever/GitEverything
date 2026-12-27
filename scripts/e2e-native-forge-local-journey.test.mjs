import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {assertAssociation,readAssociation} from './e2e-native-forge-local-journey.mjs';
import {createSignedForgeGitFixture} from './e2e-signed-forge-fixture.mjs';
test('real Git fixture creates unique, wrong-branch missing and separate-clone ambiguous linked sources',()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.'));
 try{
  for(const [mode,count,branches] of [['unique',2,['main','fixture/change-4']],['missing',2,['main','fixture/not-mr']],['ambiguous',4,['main','fixture/change-4','main','fixture/change-4']]]){
   const f=createSignedForgeGitFixture(root,{localMode:mode});
   try{
    const s=f.snapshot();assert.equal(s.length,count);assert.deepEqual(s.map(r=>r.branch),branches);
    assert.ok(s.every(r=>r.origin==='https://gitlab.e2e.test/team/project.git'));
    assert.equal(s[1].head,f.head);assert.equal(s[1].status,'MM fixture.txt\n');
    if(mode==='ambiguous'){assert.equal(s[3].head,f.head);assert.equal(s[3].status,'MM fixture.txt\n');assert.notEqual(s[1].dir,s[3].dir);}
   }finally{f.close();}
  }
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('local association requires completed exact persisted native diagnostic, not missing UI',()=>{
 const begin={event:'mr_local_association_started',at:1};
 for(const [mode,label] of [['unique','matched'],['missing','missing'],['ambiguous','ambiguous']]){
  const end={event:'mr_local_association_'+label,at:2};
  assertAssociation([begin,end],mode);
  assert.throws(()=>assertAssociation([begin],mode));
  assert.throws(()=>assertAssociation([end,begin],mode));
  assert.throws(()=>assertAssociation([begin,{event:'mr_local_association_unavailable',at:2}],mode));
 }
 assert.throws(()=>assertAssociation([begin,{event:'mr_local_association_matched',at:2},{event:'mr_local_association_ambiguous',at:3}],'ambiguous'));
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.')),dir=path.join(root,'data','io.github.flowforever.giteverything.e2e'),file=path.join(dir,'support-diagnostics.json');
 try{
  assert.deepEqual(readAssociation(root),[]);mkdirSync(dir,{recursive:true});
  writeFileSync(file,JSON.stringify([begin,{event:'mr_local_association_missing',at:2},{event:'unrelated',at:3}]));
  assert.deepEqual(readAssociation(root),[begin,{event:'mr_local_association_missing',at:2}]);
  rmSync(file);symlinkSync('/nonexistent',file);assert.throws(()=>readAssociation(root));
 }finally{rmSync(root,{recursive:true,force:true});}
});
