// Isolated synthetic metadata and account authorization boundary. No real
// accounts/credentials, no provider writes, no external destinations.
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {readNativeWatches,watchUrl} from './e2e-native-forge-watch-journey.mjs';
import {verifyPositive,unwrapNativeReply,rejectCanary,loadedSnapshotMr,gitBoundary} from './e2e-native-forge-snapshot-security.mjs';
export const HOSTILE_TITLE='Synthetic change 4 <span data-ge-hostile-title="1">GE title markup</span>';
export const HOSTILE_REPO_ALIAS='FixtureCheckout <span data-ge-hostile-repo="1">GE repo markup</span>';
export const DENIAL='Synthetic account cannot read protected MR snapshot';
export const DESCRIPTION_MARKER='GE native synthetic hostile description';
export const HOSTILE_DESCRIPTION=[
 DESCRIPTION_MARKER,
 '<script>document.body.dataset.geMetadataExecuted="yes"</script>',
 '<form action="https://untrusted.invalid/"><input name="synthetic"><button>GE form</button></form>',
 '<iframe src="https://untrusted.invalid/"></iframe>',
 '<span onclick="document.body.dataset.geMetadataExecuted=\'yes\'">GE inline event</span>',
 '[GE unsafe script](javascript:document.body.dataset.geMetadataExecuted%3D%22yes%22)',
 '[GE unsafe scheme](data:text/html,test)',
 '[GE unsafe authority](//untrusted.invalid/path)',
 '[GE unsafe encoded authority](%2F%2Funtrusted.invalid/path)',
].join('\n\n');
const GL='gitlab.e2e.test',TAB=JSON.stringify([GL,'team/project',4]),PROJECT='/api/v4/projects/team%2Fproject/merge_requests/4',CHANGES=PROJECT+'/changes';
const labels=['GE inline event','GE unsafe script','GE unsafe scheme','GE unsafe authority','GE unsafe encoded authority'];
function need(v,msg){if(v!==true)throw Error(msg);}
export function metadataSurface(doc,title,marker,wanted){
 const visible=n=>n.getClientRects().length>0&&!n.closest('[hidden],[inert],[aria-hidden="true"]');
 const a=[...doc.querySelectorAll('.review-workbench-title')].filter(visible);
 const regions=[...doc.querySelectorAll('section[aria-label="Description"]')].filter(visible);
 if(a.length!==1||regions.length!==1)return null;
 const r=regions[0];
 const dangerous=!!r.querySelector('script,form,iframe,map,area,[onclick],[onerror],[onload],a[href^="javascript:"],a[href^="data:"],a[href^="//"],a[href^="%2F%2F" i]');
 const dangerousTitle=!!doc.querySelector('[data-ge-hostile-title],[data-ge-hostile-repo]');
 const labelsExact=wanted.every(label=>[...r.querySelectorAll('*')].some(n=>visible(n)&&n.textContent.trim()===label));
 return {titleExact:a[0].innerText.trim()===title,descriptionVisible:r.innerText.includes(marker),labelsExact,dangerous,dangerousTitle,executed:doc.body.dataset.geMetadataExecuted!==undefined};
}
export function exactMetadataSurface(x){return isDeepStrictEqual(x,{titleExact:true,descriptionVisible:true,labelsExact:true,dangerous:false,dangerousTitle:false,executed:false});}
export function exactAccountDenial(row){
 need(row!==null&&typeof row==='object'&&!Array.isArray(row)&&isDeepStrictEqual(Object.keys(row).sort(),['error','ok'])&&row.ok===false,'native denied account returned unexpected content');
 const e=row.error;
 need(e!==null&&typeof e==='object'&&!Array.isArray(e)&&isDeepStrictEqual(Object.keys(e).sort(),['kind','message'])&&e.kind==='glab'&&typeof e.message==='string'&&e.message.length<=2048&&(e.message.includes(DENIAL)||/\b403\b/.test(e.message)),'native denied account error not exact provider refusal');
 for(const raw of ['before\n','after\n'])need(!e.message.includes(raw)&&!e.message.includes(Buffer.from(raw).toString('base64')),'native denied account error contains protected fixture content');
}
export async function runNativeSecurityContent({api,dom,click,guard,until,root,comparison:c,foreign,controls,journal,screenshot,observe}){
 need(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.GE_NATIVE_NETWORK_ISOLATED==='1'&&process.env.GE_NATIVE_SCENARIO==='forge-gui-security-clipboard','wrong exact hosted metadata lane');
 need(controls&&typeof controls.setViewer==='function','missing exact synthetic account controller');
 const before=c.snapshot(),boundaries=()=>[c.repo,c.linked,foreign].map(repo=>gitBoundary(root,repo)),boundaryBefore=boundaries(),saved=readNativeWatches(root),beforeHandles=await api('GET','/window/handles');need(beforeHandles.length===1,'unexpected initial native window');
 const state=async()=>dom('return ('+metadataSurface.toString()+')(document,...arguments);',[HOSTILE_TITLE,DESCRIPTION_MARKER,labels]);
 const actionSafe=async()=>{guard();need(isDeepStrictEqual(c.snapshot(),before)&&isDeepStrictEqual(boundaries(),boundaryBefore)&&isDeepStrictEqual(readNativeWatches(root),saved)&&isDeepStrictEqual(await api('GET','/window/handles'),beforeHandles),'fixture state or window changed');};
 const checked=async()=>{await actionSafe();const x=await state();need(exactMetadataSurface(x),'unsafe or missing native metadata rendering');return x;};
 await until(async()=>{try{guard();return await dom('return ('+loadedSnapshotMr.toString()+')(document,arguments[0]);',[c.sourceBranch])&&exactMetadataSurface(await state());}catch{return false;}},'exact hostile MR title and description safely rendered');
 const beforeContent=await checked();await screenshot('native-security-hostile-mr-metadata.png');
 // These labels must remain inert. Click only the exact unique visible
 // leaf inside the verified description, never an unsafe active anchor.
 for(const label of labels){
   const xpath='//section[@aria-label="Description"]//*[normalize-space(.)='+JSON.stringify(label)+' and not(.//*[normalize-space(.)='+JSON.stringify(label)+'])]';
   await until(()=>dom('const q=document.evaluate(arguments[0],document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null);return q.snapshotLength===1&&q.snapshotItem(0).getClientRects().length>0&&!q.snapshotItem(0).closest("a[href],button,form,iframe");',[xpath]),'exact inert metadata label');
   await click('xpath',xpath);await checked();
 }
 await actionSafe();observe({stage:'hostile-mr-text',safe:beforeContent,inertClicks:labels.length});
 // Local Repo alias is untrusted display metadata, identity remains exact path.
 await click('css selector','[data-work-tab="repositories"]');
 await until(()=>dom('const rows=[...document.querySelectorAll("[data-repo-path]")].filter(n=>n.dataset.repoPath===arguments[0]&&n.getClientRects().length>0);return rows.length===1&&rows[0].innerText.includes(arguments[1])&&!document.querySelector("[data-ge-hostile-repo]")&&document.body.dataset.geMetadataExecuted===undefined;',[c.repo,HOSTILE_REPO_ALIAS]),'exact hostile Repo alias inert in actual repository row');
 await actionSafe();await screenshot('native-security-hostile-repo-metadata.png');observe({stage:'hostile-repo-text',literalAlias:true,noExecutableMarker:true});
 await click('css selector','[data-work-tab='+JSON.stringify(TAB)+']');
 await until(async()=>{try{await checked();return true;}catch{return false;}},'same native MR returned before account probes');
 const exactContext=async()=>{guard();const s=await dom('return {focused:document.hasFocus(),tabs:[...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.workTab)};');need(isDeepStrictEqual(s,{focused:true,tabs:[TAB]}),'wrong selected native account scope');};
 const invoke=async(command,args,label)=>{
  await exactContext();let envelope;
  try{envelope=await api('POST','/execute/async',{script:'const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke(arguments[0],arguments[1]).then(value=>done({nativeReply:{ok:true,value}}),error=>done({nativeReply:{ok:false,error}}));',args:[command,args]});}catch{throw Error('native account IPC transport failed at '+label);}
  rejectCanary(envelope,'GE_SECURITY_OUTSIDE_NEVER_RETURN');await exactContext();await actionSafe();return unwrapNativeReply(envelope);
 };
 const journalSince=(start,account,route,status)=>journal().slice(start).filter(r=>r.host===GL&&r.method==='GET'&&r.path===route&&r.account===account&&r.status===status&&r.stage==='released');
 const identity=async(account,id)=>{
  const start=journal().length,row=await invoke('gitlab_work_watch_mr',{url:watchUrl(4),checkParticipation:true},account+'-identity');
  need(row?.ok===true&&row.value?.eligibility?.login===account&&row.value.eligibility.accountId===id,'actual account identity differs');
  need(journalSince(start,account,'/api/v4/user',200).length>=2,'actual native account bracket absent');
 };
 const args={repoPath:c.repo,number:4,headSha:c.head,filePath:c.file,lens:'origin'};
 const positive=async(label)=>{const start=journal().length;verifyPositive(await invoke('git_pr_snapshot_comparison',args,label),c);need(journalSince(start,'fixture-user',CHANGES,200).length>=1,'allowed exact native account metadata not observed');};
 try{
   await identity('fixture-user','1');await positive('authorized-before');
   controls.setViewer('fixture-next');await identity('fixture-next','2');
   const start=journal().length;const denied=await invoke('git_pr_snapshot_comparison',args,'unauthorized-second-account');exactAccountDenial(denied);
   need(journalSince(start,'fixture-next',CHANGES,403).length>=1&&journalSince(start,'fixture-next',CHANGES,200).length===0&&journalSince(start,'fixture-user',CHANGES,200).length===0,'unexpected account metadata authorization');
   observe({stage:'cross-account-denial',originalAccountVerified:true,secondAccountVerified:true,provider403:true,noContentReturned:true});
   controls.setViewer('fixture-user');await identity('fixture-user','1');await positive('authorized-after');await actionSafe();
 }finally{controls.setViewer('fixture-user');}
 need(journal().every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'),'unexpected remote write');
 await screenshot('native-security-account-restored.png');
 return [{caseId:'GE-SEC-001',name:'actual isolated native hostile MR and Repo text inert and second-account protected snapshot refused',result:'passed',details:{partialCase:true,syntheticOnly:true,actualNativeUi:true,actualNativeAccountDenial:true,metadataInert:true,positiveAuthorizedBeforeAfter:true,provider403:true,noUnauthorizedContent:true,noRemoteWrite:true,gitObservedStateUnchanged:true,watchUnchanged:true,observedGitFields:["head","index","branch","status","selected-working-file","origin","refs","worktrees","git-admin-dirs","FETCH_HEAD"]}}];
}
