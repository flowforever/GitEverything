import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,mkdirSync,readFileSync,rmSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {seedComparisonRepo,verifyNetworkClipboardSeed,exactMrMutationProof,MR_MARKERS,MR_ID,replaceExactNativeText,revealNativeOwnNoteAction,EXACT_OWN_NOTE_ACTION,jumpNativeConversation,exactEditAction} from './e2e-native-forge-mr-journey.mjs';
import {createSignedForgeGitFixture} from './e2e-signed-forge-fixture.mjs';
import {GL} from './e2e-native-forge-fixture.mjs';
test('real fixture Git base/head and private seed point only to exact matching checkout, never seed outcome',()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.'));const fixture=createSignedForgeGitFixture(root);
 try{
   mkdirSync(path.join(root,'data'));seedComparisonRepo(root,fixture);
   const state=JSON.parse(readFileSync(path.join(root,'data','io.github.flowforever.giteverything.e2e','settings.json')));
   assert.deepEqual(state.settings.recentRepos.map(x=>x.path),[fixture.repo]);
   const [recent]=state.settings.recentRepos;assert.equal(recent.reviewOrigin,JSON.stringify([GL,"team/project"]));assert.equal(recent.owner,"team");assert.equal(recent.repoName,"project");assert.equal(recent.provider,"gitlab");
   assert.equal(state.settings.myWorkWatchedMergeRequests,undefined);
   assert.equal(state.settings.openClipboardMergeRequests,false);
   assert.equal(MR_ID,JSON.stringify([GL,'team/project',4]));
   const rows=fixture.snapshot();assert.equal(rows[0].head,fixture.base);assert.equal(rows[1].head,fixture.head);
   assert.equal(rows[1].status,'MM fixture.txt\n');
   assert.throws(()=>seedComparisonRepo(root,{...fixture,repo:'/tmp'}));
   assert.throws(()=>seedComparisonRepo(root,fixture));
 }finally{fixture.close();rmSync(root,{recursive:true,force:true});}
});
test('MR candidate requires exact writes and markers, refuses missing or wrong identity/revision and local changes',()=>{
 const target='/api/v4/projects/team%2Fproject/merge_requests/4';
 const journal=[
  {host:GL,method:'GET',path:target,status:200},
  {host:GL,method:'POST',path:target+'/notes',mutation:'note-post',status:201,target:9001},
  {host:GL,method:'PUT',path:target+'/notes/9001',mutation:'note-edit',status:200,target:9001},
  {host:GL,method:'POST',path:target+'/notes',mutation:'lgtm-comment',status:201,target:9002},
  {host:GL,method:'POST',path:target+'/approve',mutation:'approve',status:200,target:4},
  {host:GL,method:'POST',path:target+'/unapprove',mutation:'unapprove',status:200,target:4},
  {host:GL,method:'PUT',path:target,mutation:'close',status:200,target:4},
  {host:GL,method:'PUT',path:target,mutation:'reopen',status:200,target:4}
 ];
 const checks=MR_MARKERS.map(name=>({name,result:'passed'}));const git=[{head:'fixed',index:'fixed',status:'MM',file:'local'}];
 exactMrMutationProof(journal,checks,git,git);
 for(const mutate of [j=>j.pop(),j=>j[1].host='other.test',j=>j[2].path=target.replace('/4','/5'),j=>j[1].target=9002,j=>j[2].status=409,j=>j[2].mutation='reopen',j=>j.push(j[1])]){
  const v=structuredClone(journal);mutate(v);assert.throws(()=>exactMrMutationProof(v,checks,git,git));
 }
 assert.throws(()=>exactMrMutationProof(journal,checks.slice(1),git,git));
 assert.throws(()=>exactMrMutationProof(journal,checks,git,[{...git[0],file:'changed'}]));
});

test('native text guard refuses truncated, unfocused or ambiguous input before action',async()=>{
 const calls=[];let good=true;
 const deps={
   click:async(using,selector)=>calls.push([using,selector]),
   typeText:async(value)=>calls.push(value),
   until:async(fn)=>{assert.equal(await fn(),true)},
   dom:async(source,args)=>{assert.match(source,/document\.activeElement===ns\[0\]/);assert.match(source,/ns\.length===1/);assert.match(source,/value===arguments\[1\]/);assert.deepEqual(args,['textarea','Synthetic signed review note']);return good;}
 };
 await replaceExactNativeText(deps,'textarea','Synthetic signed review note');
 assert.deepEqual(calls,[['css selector','textarea'],'Synthetic signed review note']);
 good=false;await assert.rejects(replaceExactNativeText(deps,'textarea','Synthetic signed review note'));
});

test('posted own note reveal uses only actual visible jump and exact guarded action',async()=>{
 const seen=[];
 for(const present of [true,false]){
  seen.length=0;
  await revealNativeOwnNoteAction({dom:async(script,args)=>{
   assert.deepEqual(args,['button[aria-label="Jump to bottom"]']);
   assert.ok(script.includes('getClientRects'));return present;
  },click:async(...args)=>seen.push(args)});
  assert.deepEqual(seen,[...(present?[['css selector','button[aria-label="Jump to bottom"]']]:[]),['xpath',EXACT_OWN_NOTE_ACTION]]);
  assert.ok(EXACT_OWN_NOTE_ACTION.includes('Synthetic signed review note')&&EXACT_OWN_NOTE_ACTION.includes('Comment actions'));
 }
});

test('each edit action and header operation use genuine source jump if visible, then exact private editor action',async()=>{
 const seen=[];
 await jumpNativeConversation({dom:async(script,args)=>{assert.deepEqual(args,['button[aria-label="Jump to bottom"]']);return true;},click:async(...args)=>seen.push(args)},'bottom');
 await jumpNativeConversation({dom:async(script,args)=>{assert.deepEqual(args,['button[aria-label="Jump to top"]']);return true;},click:async(...args)=>seen.push(args)},'top');
 assert.deepEqual(seen,[['css selector','button[aria-label="Jump to bottom"]'],['css selector','button[aria-label="Jump to top"]']]);
 for(const action of ['Cancel','Save']){
  assert.ok(exactEditAction(action).includes('textarea[@aria-label="Edit comment"]'));
  assert.ok(exactEditAction(action).endsWith('normalize-space(.)='+JSON.stringify(action)+']'));
 }
 assert.throws(()=>exactEditAction('Comment'));
});

test('network-only clipboard seed reads exact enabled private settings while metadata/account stay disabled',()=>{
 const gui=readFileSync(new URL('./e2e-native-forge-gui.mjs',import.meta.url),'utf8');
 assert.ok(gui.includes("clipboard:journey==='clipboard'||securityNetworkOnly,securityContent:journey==='security-clipboard'&&!securityNetworkOnly"));
 assert.ok(gui.indexOf('seedComparisonRepo(root,comparison')<gui.indexOf('securityNetworkOnly?verifyNetworkClipboardSeed(root)')&&gui.indexOf('securityNetworkOnly?verifyNetworkClipboardSeed(root)')<gui.indexOf('await prepareNativeForgePreflight'));
 const old=process.env.GE_NATIVE_SCENARIO;process.env.GE_NATIVE_SCENARIO='forge-gui-security-clipboard';
 try{
  for(const phase of ['network','metadata','account']){
   const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.'));const fixture=createSignedForgeGitFixture(root);
   try{
    mkdirSync(path.join(root,'data'));seedComparisonRepo(root,fixture,{clipboard:phase==='network',securityContent:phase!=='network'});
    const state=JSON.parse(readFileSync(path.join(root,'data','io.github.flowforever.giteverything.e2e','settings.json')));
    assert.equal(state.settings.openClipboardMergeRequests,phase==='network');
    assert.equal(state.settings.recentRepos.length,1);assert.equal(state.settings.recentRepos[0].path,fixture.repo);
    if(phase==='network'){
     assert.equal(state.settings.recentRepos[0].alias,undefined);
     assert.deepEqual(verifyNetworkClipboardSeed(root),{openClipboardMergeRequests:true,exactPrivateSeed:true,autoFetch:false,analyticsEnabled:false,recordReplay:false});
    }else{assert.equal(typeof state.settings.recentRepos[0].alias,'string');assert.throws(()=>verifyNetworkClipboardSeed(root));}
   }finally{fixture.close();rmSync(root,{recursive:true,force:true});}
  }
 }finally{if(old===undefined)delete process.env.GE_NATIVE_SCENARIO;else process.env.GE_NATIVE_SCENARIO=old;}
});
