// Genuine native local worktree association; actual Rust diagnostics read from
// the fixture profile establish missing/ambiguous completion, not mere absence.
import assert from 'node:assert/strict';
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {openNativeMrFromWatch} from './e2e-native-forge-mr-journey.mjs';
export function readAssociation(root){
 assert.equal(realpathSync(root),root);assert.match(path.basename(root),/^ge-native-e2e\.[A-Za-z0-9]+$/);
 const st=lstatSync(root);assert.ok(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o077)===0);
 const file=path.join(root,'data','io.github.flowforever.giteverything.e2e','support-diagnostics.json');
 let fs;try{fs=lstatSync(file);}catch(e){if(e.code==='ENOENT')return [];throw e;}
 assert.equal(realpathSync(file),file);assert.ok(fs.isFile()&&!fs.isSymbolicLink()&&fs.uid===process.getuid()&&fs.size<=512*1024);
 const allowed=['mr_local_association_started','mr_local_association_matched','mr_local_association_missing','mr_local_association_ambiguous','mr_local_association_unavailable','mr_local_diff_loaded'];
 return JSON.parse(readFileSync(file,'utf8')).filter(r=>allowed.includes(r.event)).map(r=>({at:r.at,event:r.event}));
}
export function assertAssociation(events,mode){
 const wanted=mode==='unique'?'matched':mode;
 assert.ok(['matched','missing','ambiguous'].includes(wanted));
 const lastStart=events.findLastIndex(r=>r.event==='mr_local_association_started');
 assert.ok(lastStart>=0);assert.ok(events.slice(lastStart+1).some(r=>r.event==='mr_local_association_'+wanted));
 const outcomes=events.slice(lastStart+1).filter(r=>r.event.startsWith('mr_local_association_'));
 assert.ok(outcomes.every(r=>r.event==='mr_local_association_'+wanted),'wrong or mixed local association outcomes');
}
export async function runNativeLocalMrJourney({dom,click,typeText,until,screenshot,root,comparison,journal}){
 const before=comparison.snapshot(),mode=comparison.localMode;
 assert.ok(['unique','missing','ambiguous'].includes(mode));
 await openNativeMrFromWatch({dom,click,typeText,until,root});
 await click('xpath','//nav[@aria-label="Review sections"]//button[starts-with(normalize-space(.),"Changes")]');
 const remote='[role="treeitem"][data-path="fixture.txt"]',local='section[aria-label="Local Changes"]',localPane='[data-mr-local-diff]';
 const unique=selector=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length===1;',[selector]);
 const remoteDiff=()=>dom('const x=document.querySelector(arguments[0]);return !!x&&x.innerText.includes("before")&&x.innerText.includes("after")&&!x.innerText.includes("local-staged")&&!x.innerText.includes("local-unstaged");',['[data-diff-file-path="fixture.txt"]']);
 await until(()=>unique(remote),'real MR remote file');await click('css selector',remote);await until(remoteDiff,'actual immutable MR remote comparison');
 const diagnostic=await until(()=>{const events=readAssociation(root);assertAssociation(events,mode);return events;},'actual Rust persisted exact local association diagnostic');
 if(mode==='unique'){
   const linkedHeader=local+' button[title='+JSON.stringify(comparison.linked)+']';
   await until(()=>unique(linkedHeader),'real unique linked Worktree exact path');
   await click('css selector',local+' button[aria-label="Local change: fixture.txt"]');
   const localContent=terms=>dom('const x=document.querySelector(arguments[0]);return !!x&&arguments[1].every(t=>x.innerText.includes(t));',[localPane,terms]);
   await click('xpath','//*[@aria-label="Local diff side"]//button[normalize-space(.)="Staged"]');
   await until(()=>localContent(['after','local-staged']),'real staged local comparison');
   await screenshot('native-mr-local-staged.png');
   await click('xpath','//*[@aria-label="Local diff side"]//button[normalize-space(.)="Unstaged"]');
   await until(()=>localContent(['local-staged','local-unstaged']),'real unstaged local comparison');
   await screenshot('native-mr-local-unstaged.png');
   await click('xpath','//*[@data-mr-local-diff]//button[normalize-space(.)="Back to MR changes"]');await until(remoteDiff,'actual remote comparison restored');
 }else{
   // The real persisted outcome proves the discovery completed; positive
   // immutable remote Diff stays visible and neither local UI nor guessed path exists.
   assert.equal(await dom('return document.querySelectorAll(arguments[0]).length+document.querySelectorAll(arguments[1]).length;',[local,localPane]),0);
   await until(remoteDiff,'remote comparison unaffected by absent or ambiguous match');
 }
 await screenshot('native-mr-local-'+mode+'.png');
 assert.deepEqual(before,comparison.snapshot());assert.ok(journal().every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
 return [{name:'actual native MR Local Changes '+mode+' association and remote Diff isolation',result:'passed',mode,diagnostic,base:comparison.base,head:comparison.head}];
}
