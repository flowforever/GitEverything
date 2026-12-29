// Real product-equivalent test build + private Forge TLS + exact Git objects.
// Seed only initial local repository membership (not UI outcomes, data or writes).
import assert from 'node:assert/strict';
import {lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {GL} from './e2e-native-forge-fixture.mjs';
import {watchUrl,readNativeWatches} from './e2e-native-forge-watch-journey.mjs';
import {HOSTILE_REPO_ALIAS} from './e2e-native-forge-security-content.mjs';
export const MR_ID=JSON.stringify([GL,'team/project',4]);
export const MR_MARKERS=[
 'exact synthetic repository MR opened from actual Watched queue',
 'MR Conversation and exact source/target branch metadata',
 'MR Changes shows exact immutable base/head file without local staged bytes',
 'MR linked Worktree retains real index and unstaged bytes',
 'private normal comment submits exactly once to synthetic MR',
 'own note edit cancel preserves original then exact saved edit',
 'LGTM is comment only, explicit approve and withdrawal separate',
 'Close cancellation writes nothing; confirmed close and reopen exact MR'
];
export function seedComparisonRepo(root,comparison,{clipboard=false,teamLabels=false,reviewDefault=false,securityContent=false}={}){
 assert.equal(realpathSync(root),root);
 assert.ok(lstatSync(root).uid===process.getuid()&&(lstatSync(root).mode&0o077)===0);
 assert.ok(comparison.repo.startsWith(root+path.sep)&&comparison.linked.startsWith(root+path.sep));
 assert.equal(realpathSync(comparison.repo),comparison.repo);assert.equal(realpathSync(comparison.linked),comparison.linked);
 const snap=comparison.snapshot();
 const knownRepos=[comparison.repo,...(comparison.extraRepos??[])].map((repo,i)=>{
   const proof=snap.filter(x=>x.dir===repo);
   assert.equal(proof.length,1);assert.equal(proof[0].origin,'https://'+GL+'/team/project.git');
   assert.equal(realpathSync(repo),repo);
   return {path:repo,name:'FixtureCheckout'+(i?i:''),lastOpenedAt:'2026-12-25T00:00:00Z',owner:'team',host:GL,repoName:'project',provider:'gitlab',reviewOrigin:JSON.stringify([GL,'team/project'])};
 });
 if(securityContent){assert.equal(process.env.GE_NATIVE_SCENARIO,'forge-gui-security-clipboard');assert.equal(knownRepos.length,1);knownRepos[0].alias=HOSTILE_REPO_ALIAS;}
 if(reviewDefault){
  assert.equal(comparison.localMode,"ambiguous");assert.equal(knownRepos.length,2);
  knownRepos[1].reviewDefaultFor=knownRepos[1].reviewOrigin;
 }
 const dir=path.join(root,'data','io.github.flowforever.giteverything.e2e');
 assert.equal(realpathSync(path.dirname(dir)),path.dirname(dir));
 mkdirSync(dir,{mode:0o700});
 writeFileSync(path.join(dir,'settings.json'),JSON.stringify({settings:{recentRepos:knownRepos,theme:'light',uiLanguage:'en',autoFetch:false,openClipboardMergeRequests:clipboard,...(teamLabels?{myWorkTeamLabels:["TeamFixture"]}:{}),analyticsEnabled:false,recordReplay:false,seenAnalyticsNotice:true}}),{mode:0o600,flag:'wx'});
}
// Read only the actual freshly seeded disposable native profile before UI launch.
export function verifyNetworkClipboardSeed(root){
 assert.equal(realpathSync(root),root);const rs=lstatSync(root);
 assert.ok(rs.isDirectory()&&!rs.isSymbolicLink()&&rs.uid===process.getuid()&&(rs.mode&0o077)===0);
 const file=path.join(root,'data','io.github.flowforever.giteverything.e2e','settings.json');
 assert.equal(realpathSync(file),file);const st=lstatSync(file);
 assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size<=64*1024&&st.uid===process.getuid()&&(st.mode&0o077)===0);
 const config=JSON.parse(readFileSync(file,'utf8')).settings;
 assert.equal(config.openClipboardMergeRequests,true,'exact isolated network fixture must enable clipboard MR opening');
 assert.equal(config.autoFetch,false);assert.equal(config.analyticsEnabled,false);assert.equal(config.recordReplay,false);
 return {openClipboardMergeRequests:true,exactPrivateSeed:true,autoFetch:false,analyticsEnabled:false,recordReplay:false};
}
export function exactMrMutationProof(journal,checks,before,after){
 assert.deepEqual(checks.map(x=>x.name),MR_MARKERS);
 assert.ok(checks.every(x=>x.result==='passed'));
 assert.deepEqual(before,after,'MR review changed local Git bytes/index');
 const writes=journal.filter(r=>r.method!=='GET'&&r.path!=='/api/graphql');
 assert.deepEqual(writes.map(r=>({host:r.host,path:r.path,method:r.method,mutation:r.mutation,status:r.status,target:r.target})),[
   {host:GL,path:'/api/v4/projects/team%2Fproject/merge_requests/4/notes',method:'POST',mutation:'note-post',status:201,target:9001},
   {host:GL,path:'/api/v4/projects/team%2Fproject/merge_requests/4/notes/9001',method:'PUT',mutation:'note-edit',status:200,target:9001},
   {host:GL,path:'/api/v4/projects/team%2Fproject/merge_requests/4/notes',method:'POST',mutation:'lgtm-comment',status:201,target:9002},
   {host:GL,path:'/api/v4/projects/team%2Fproject/merge_requests/4/approve',method:'POST',mutation:'approve',status:200,target:4},
   {host:GL,path:'/api/v4/projects/team%2Fproject/merge_requests/4/unapprove',method:'POST',mutation:'unapprove',status:200,target:4},
   {host:GL,path:'/api/v4/projects/team%2Fproject/merge_requests/4',method:'PUT',mutation:'close',status:200,target:4},
   {host:GL,path:'/api/v4/projects/team%2Fproject/merge_requests/4',method:'PUT',mutation:'reopen',status:200,target:4}
 ]);
}
const button=t=>'//button[normalize-space(.)='+JSON.stringify(t)+']';
const dialogButton=t=>'//*[@role="dialog"]//button[normalize-space(.)='+JSON.stringify(t)+']';
const section=t=>'//nav[@aria-label="Review sections"]//button[starts-with(normalize-space(.),'+JSON.stringify(t)+')]';
export async function openNativeMrFromWatch({dom,click,typeText,until,root}){
 const visible=async selector=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length===1;',[selector]);
 const exactTab=()=>dom('const tabs=[...document.querySelectorAll("[data-work-tab]")].filter(x=>x.dataset.workTab===arguments[0]);return tabs.length===1&&tabs[0].getAttribute("aria-selected")==="true";',[MR_ID]);
 await click('xpath',button('Watch MR'));await click('css selector','button[aria-label="Add Watch"]');
 await until(()=>visible('[role="dialog"] input[aria-label="Merge request URL"]'),'real Add Watch input');
 await click('css selector','[role="dialog"] input[aria-label="Merge request URL"]');await typeText(watchUrl(4));
 await until(()=>dom('return document.querySelector("[role=dialog] input")?.value===arguments[0];',[watchUrl(4)]),'exact MR URL input');
 await click('xpath',dialogButton('Verify link'));
 await until(()=>dom('const x=document.querySelector("[data-watch-preview]");return x?.innerText.includes("Synthetic change 4")&&x.innerText.includes("team/project")&&x.innerText.includes(arguments[0]);',[GL]),'exact MR preview');
 await click('xpath',dialogButton('Watch MR'));
 await until(async()=>JSON.stringify(readNativeWatches(root))===JSON.stringify([watchUrl(4)]),'actual Watch persisted');
 await click('css selector','[data-my-work-url='+JSON.stringify(watchUrl(4))+']');
 await until(exactTab,'one exact active MR native tab');
 // A selected tab appears while RemotePrView is still in its skeleton. Wait for
 // actual MR header identity and enabled section, never click skeleton controls.
 await until(()=>dom('const t=document.body.innerText;return t.includes("Synthetic change 4")&&t.includes("fixture/change-4")&&t.includes("main")&&[...document.querySelectorAll(arguments[0])].some(b=>!b.disabled&&b.getAttribute("aria-disabled")!=="true"&&b.textContent.includes("Changes"));',['nav[aria-label="Review sections"] button']),'actual loaded MR identity and enabled Review sections');
}
export async function openNativePrivateComment({dom,click,until}){
 const editor='[aria-label="Leave a comment"]';
 const visible=()=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]")).length===1;',[editor]);
 if(!await visible()){
   await click('xpath','//button[@aria-expanded="false" and @aria-controls and normalize-space(.)="Leave a comment…"]');
 }
 await until(visible,'actual expanded private comment composer');
 return editor;
}
export async function replaceExactNativeText({dom,click,typeText,until},selector,value){
 await click('css selector',selector);
 await typeText(value);
 await until(()=>dom('const ns=[...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]"));return ns.length===1&&document.activeElement===ns[0]&&ns[0].value===arguments[1];',[selector,value]),'exact focused native draft bytes before action');
}
export const EXACT_OWN_NOTE_ACTION='//div[contains(concat(" ",normalize-space(@class)," ")," group ") and contains(concat(" ",normalize-space(@class)," ")," space-y-1 ") and .//*[normalize-space(.)="Synthetic signed review note"]]//button[@aria-label="Comment actions"]';
export async function jumpNativeConversation({dom,click},direction){
 assert.ok(direction==='top'||direction==='bottom');
 // #94 actual draft input grows the edit row below the fixed composer;
 // the real Jump to bottom control is exposed again. For header controls
 // after subsequent discussion actions, use the source-defined Jump to top.
 const jump='button[aria-label="Jump to '+direction+'"]';
 if(await dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden]")).length===1;',[jump]))
   await click('css selector',jump);
}
export async function revealNativeOwnNoteAction({dom,click}){
 await jumpNativeConversation({dom,click},'bottom');
 await click('xpath',EXACT_OWN_NOTE_ACTION);
}
export function exactEditAction(action){
 assert.ok(action==='Cancel'||action==='Save');
 return '//div[contains(concat(" ",normalize-space(@class)," ")," group ") and contains(concat(" ",normalize-space(@class)," ")," space-y-1 ") and .//textarea[@aria-label="Edit comment"]]//button[normalize-space(.)='+JSON.stringify(action)+']';
}
export async function runNativeMrJourney({dom,click,typeText,until,screenshot,root,comparison,journal}){
 const checks=[],before=comparison.snapshot();
 const record=async(i,details={})=>{await screenshot('forge-mr-'+(i+1)+'.png');checks.push({name:MR_MARKERS[i],result:'passed',...details});};
 const visible=async selector=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length===1;',[selector]);
 const count=selector=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length;',[selector]);
 const text=t=>dom('return document.body.innerText.includes(arguments[0]);',[t]);
 const writes=()=>journal().filter(r=>r.method!=='GET'&&r.path!=='/api/graphql');
 const btnVisible=t=>dom('return [...document.querySelectorAll("button")].filter(b=>b.getClientRects().length>0&&b.textContent.trim()===arguments[0]&&!b.disabled&&b.getAttribute("aria-disabled")!=="true").length===1;',[t]);
 const exactTab=()=>dom('const tabs=[...document.querySelectorAll("[data-work-tab]")].filter(x=>x.dataset.workTab===arguments[0]);return tabs.length===1&&tabs[0].getAttribute("aria-selected")==="true";',[MR_ID]);
 await openNativeMrFromWatch({dom,click,typeText,until,root});
 await record(0,{tab:MR_ID});
 await until(async()=>await text('Synthetic change 4')&&await text(comparison.sourceBranch)&&await text('main')&&await visible('nav[aria-label="Review sections"]'),'actual MR metadata');
 await click('xpath',section('Conversation'));await until(()=>text('Synthetic comment'),'actual remote Conversation note');
 await record(1,{source:comparison.sourceBranch,target:'main'});
 await click('xpath',section('Changes'));await until(()=>visible('[role="treeitem"][data-path="fixture.txt"]'),'actual remote file tree');
 await click('css selector','[role="treeitem"][data-path="fixture.txt"]');
 await until(()=>dom('const n=document.querySelector(arguments[0]);return !!n&&n.innerText.includes("before")&&n.innerText.includes("after")&&!n.innerText.includes("local-staged")&&!n.innerText.includes("local-unstaged");',['[aria-label="Diff of fixture.txt"]']),'exact immutable remote diff');
 await record(2,{base:comparison.base,head:comparison.head,path:comparison.file});
 const gitAfterRead=comparison.snapshot();assert.deepEqual(gitAfterRead,before);
 assert.equal(gitAfterRead[1].status,'MM fixture.txt\n');assert.equal(gitAfterRead[1].head,comparison.head);
 await record(3,{linked:comparison.linked,stagedIndex:gitAfterRead[1].index,localBytes:gitAfterRead[1].file});
 await click('xpath',section('Conversation'));
 await replaceExactNativeText({dom,click,typeText,until},await openNativePrivateComment({dom,click,until}),'Synthetic signed review note');
 assert.deepEqual(writes(),[],'private typing performed a provider write');
 await until(()=>btnVisible('Comment'),'explicit Comment enabled');
 await click('xpath',button('Comment'));
 await until(()=>writes().some(r=>r.mutation==='note-post'&&r.status===201&&r.target===9001),'actual fixture normal comment acknowledgement');
 await until(()=>text('Synthetic signed review note'),'actual acknowledged comment visible');
 assert.equal(writes().length,1);await record(4,{noteId:9001});
 const editNote=async()=>{
   await revealNativeOwnNoteAction({dom,click});
   await click('xpath','//*[@role="menuitem" and normalize-space(.)="Edit"]');
   await until(()=>visible('[aria-label="Edit comment"]'),'actual own editable comment');
 };
 await editNote();await replaceExactNativeText({dom,click,typeText,until},'[aria-label="Edit comment"]','Synthetic cancelled edit');
 await jumpNativeConversation({dom,click},'bottom');
 await click('xpath',exactEditAction('Cancel'));assert.equal(writes().length,1);
 await until(()=>text('Synthetic signed review note'),'original own note preserved');
 await editNote();await replaceExactNativeText({dom,click,typeText,until},'[aria-label="Edit comment"]','Synthetic signed review note edited');
 await jumpNativeConversation({dom,click},'bottom');
 await click('xpath',exactEditAction('Save'));
 await until(()=>writes().some(r=>r.mutation==='note-edit'&&r.status===200&&r.target===9001),'actual exact own note edit acknowledgement');
 await until(()=>text('Synthetic signed review note edited'),'actual edited own note visible');
 assert.equal(writes().length,2);await record(5,{noteId:9001});
 await until(()=>btnVisible('LGTM'),'actual LGTM available');
 const approvalState=label=>dom('return [...document.querySelectorAll("button")].some(b=>b.textContent.trim()===arguments[0]&&b.getAttribute("aria-pressed")===arguments[1]);',[label,label==='Approved'?'true':'false']);
 await until(()=>approvalState('Approve'),'initial approval off');
 await click('xpath',button('LGTM'));await until(()=>writes().some(r=>r.mutation==='lgtm-comment'&&r.status===201&&r.target===9002),'actual LGTM comment receipt');
 assert.equal(writes().length,3);assert.equal(await approvalState('Approve'),true,'LGTM must not approve');
 await click('xpath',button('Approve'));await until(()=>approvalState('Approved'),'actual formal approval');
 await until(()=>writes().some(r=>r.mutation==='approve'&&r.status===200&&r.target===4),'exact native approval request');
 await click('xpath',button('Approved'));await until(()=>approvalState('Approve'),'actual withdrawal');
 await until(()=>writes().some(r=>r.mutation==='unapprove'&&r.status===200&&r.target===4),'exact native withdrawal request');
 assert.equal(writes().length,5);await record(6);
 await jumpNativeConversation({dom,click},'top');
 await until(()=>btnVisible('Close'),'actual Close available');await click('xpath',button('Close'));
 await until(()=>visible('[role="dialog"]'),'actual Close confirmation');
 assert.equal(writes().length,5);await click('xpath',dialogButton('Cancel'));
 await until(async()=>(await count('[role="dialog"]'))===0,'Close cancelled');assert.equal(writes().length,5);
 await click('xpath',button('Close'));await until(()=>visible('[role="dialog"]'),'Close confirmation reopened');
 await click('xpath',dialogButton('Close merge request'));
 await until(()=>writes().some(r=>r.mutation==='close'&&r.status===200&&r.target===4),'actual closed exact MR');
 await until(()=>btnVisible('Reopen'),'actual Reopen available');await click('xpath',button('Reopen'));
 await until(()=>writes().some(r=>r.mutation==='reopen'&&r.status===200&&r.target===4),'actual reopened exact MR');
 await until(()=>btnVisible('Close'),'actual Close restored');
 await record(7,{target:4});
 exactMrMutationProof(journal(),checks,before,comparison.snapshot());
 return checks;
}
