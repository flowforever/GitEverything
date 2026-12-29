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
 const dangerous=!!r.querySelector('script,form,iframe,map,area,[onclick],[onerror],[onload],a[href^="javascript:" i],a[href^="data:" i]');
 const dangerousTitle=!!doc.querySelector('[data-ge-hostile-title],[data-ge-hostile-repo]');
 const leaves=label=>[...r.querySelectorAll('*')].filter(n=>visible(n)&&n.textContent.trim()===label&&![...n.querySelectorAll('*')].some(child=>visible(child)&&child.textContent.trim()===label));
 const labelsExact=wanted.every(label=>leaves(label).length===1);
 const href=(label)=>{const ns=leaves(label);return ns.length===1?ns[0].closest('a')?.getAttribute('href')??null:undefined;};
 // DOMPurify strips javascript/data href. The renderer intentionally keeps
 // protocol-relative raw href but claims it via preventDefault + inert
 // classifier. Encoded slash is a relative repo path with refs, not a URL
 // authority; do not exercise its opener or claim its inertness.
 const linkShapes=labelsExact&&href('GE inline event')===null&&href('GE unsafe script')===null&&href('GE unsafe scheme')===null&&href('GE unsafe authority')==='//untrusted.invalid/path'&&href('GE unsafe encoded authority')==='%2F%2Funtrusted.invalid/path';
 return {titleExact:a[0].innerText.trim()===title,descriptionVisible:r.innerText.includes(marker),labelsExact,linkShapes,dangerous,dangerousTitle,executed:doc.body.dataset.geMetadataExecuted!==undefined};
}
export function exactMetadataSurface(x){return isDeepStrictEqual(x,{titleExact:true,descriptionVisible:true,labelsExact:true,linkShapes:true,dangerous:false,dangerousTitle:false,executed:false});}
export function exactAccountDenial(row){
 need(row!==null&&typeof row==='object'&&!Array.isArray(row)&&isDeepStrictEqual(Object.keys(row).sort(),['error','ok'])&&row.ok===false,'native denied account returned unexpected content');
 const e=row.error;
 need(e!==null&&typeof e==='object'&&!Array.isArray(e)&&isDeepStrictEqual(Object.keys(e).sort(),['kind','message'])&&e.kind==='glab'&&typeof e.message==='string'&&e.message.length<=2048&&(e.message.includes(DENIAL)||/\b403\b/.test(e.message)),'native denied account error not exact provider refusal');
 for(const raw of ['before\n','after\n'])need(!e.message.includes(raw)&&!e.message.includes(Buffer.from(raw).toString('base64')),'native denied account error contains protected fixture content');
}
export async function runNativeSecurityContent({api,dom,click,guard,until,root,comparison:c,foreign,controls,journal,screenshot,observe,phase}){
 need(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.GE_NATIVE_NETWORK_ISOLATED==='1'&&process.env.GE_NATIVE_SCENARIO==='forge-gui-security-clipboard','wrong exact hosted metadata lane');
 need(controls&&typeof controls.setViewer==='function','missing exact synthetic account controller');
 need((phase==='metadata'||phase==='account')&&process.env.GE_NATIVE_SECURITY_PHASE===phase,'wrong exact isolated security phase');
 const before=c.snapshot(),boundaries=()=>[c.repo,c.linked,foreign].map(repo=>gitBoundary(root,repo)),boundaryBefore=boundaries(),saved=readNativeWatches(root),beforeHandles=await api('GET','/window/handles');need(beforeHandles.length===1,'unexpected initial native window');
 const state=async()=>dom('return ('+metadataSurface.toString()+')(document,...arguments);',[HOSTILE_TITLE,DESCRIPTION_MARKER,labels]);
 const actionSafe=async()=>{guard();need(isDeepStrictEqual(c.snapshot(),before)&&isDeepStrictEqual(boundaries(),boundaryBefore)&&isDeepStrictEqual(readNativeWatches(root),saved)&&isDeepStrictEqual(await api('GET','/window/handles'),beforeHandles),'fixture state or window changed');};
 const checked=async()=>{await actionSafe();const x=await state();need(exactMetadataSurface(x),'unsafe or missing native metadata rendering');return x;};
 await until(async()=>{guard();return await dom('return ('+loadedSnapshotMr.toString()+')(document,arguments[0]);',[c.sourceBranch]);},'exact loaded native security MR');
 if(phase==='metadata'){
  const location=await dom('return location.href;');need(typeof location==='string'&&location.length>0,'missing exact native location');
  const tabs=()=>dom('return [...document.querySelectorAll("[data-work-tab]")].filter(n=>n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]")).map(n=>({id:n.dataset.workTab,selected:n.getAttribute("aria-selected")==="true"}));');
  const originalTabs=await tabs();need(Array.isArray(originalTabs)&&isDeepStrictEqual(originalTabs.filter(x=>x.selected).map(x=>x.id),[TAB]),'wrong exact metadata MR tab');
  const unchangedNavigation=async()=>{await actionSafe();need(await dom('return location.href;')===location&&isDeepStrictEqual(await tabs(),originalTabs),'native metadata action navigated or changed tabs');};

  // Capture categorical observations, not hostile markup or raw hrefs, on
  // any mismatch. Do not click unless every current exact shape is proven.
  let last,seen=0;
  await until(async()=>{guard();const next=await state();if(!isDeepStrictEqual(last,next)&&seen<20){observe({stage:'metadata-readiness',loaded:true,shape:next});seen++;}last=next;return exactMetadataSurface(last);},'exact hostile MR title and description safely rendered');
  const beforeContent=await checked();await screenshot('native-security-hostile-mr-metadata.png');
  for(const label of labels.slice(0,4)){
   const xpath='//section[@aria-label="Description"]//*[normalize-space(.)='+JSON.stringify(label)+' and not(.//*[normalize-space(.)='+JSON.stringify(label)+'])]';
   const allowedHref=label==='GE unsafe authority'?'//untrusted.invalid/path':null;
   await until(()=>dom('const q=document.evaluate(arguments[0],document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null);if(q.snapshotLength!==1)return false;const n=q.snapshotItem(0);return n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true],button,form,iframe")&&(n.closest("a")?.getAttribute("href")??null)===arguments[1];',[xpath,allowedHref]),'exact source-proven inert metadata label');
   await checked();await unchangedNavigation();await click('xpath',xpath);
   await new Promise(resolve=>setTimeout(resolve,300));await checked();await unchangedNavigation();
  }
  await actionSafe();observe({stage:'hostile-mr-text',safe:beforeContent,sourceProvenInertClicks:4,encodedAuthorityObservedOnly:true,locationUnchanged:true,tabRosterUnchanged:true});
  await click('css selector','[data-work-tab="repositories"]');
  await until(()=>dom('const rows=[...document.querySelectorAll("[data-repo-path]")].filter(n=>n.dataset.repoPath===arguments[0]&&n.getClientRects().length>0);return rows.length===1&&rows[0].innerText.includes(arguments[1])&&!document.querySelector("[data-ge-hostile-repo]")&&document.body.dataset.geMetadataExecuted===undefined;',[c.repo,HOSTILE_REPO_ALIAS]),'exact hostile Repo alias inert in actual repository row');
  await actionSafe();need(await dom('return location.href;')===location,'native Repo view navigated document');await screenshot('native-security-hostile-repo-metadata.png');observe({stage:'hostile-repo-text',literalAlias:true,noExecutableMarker:true});
  need(journal().every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'),'unexpected remote write');
  return [{caseId:'GE-SEC-001',name:'actual isolated native hostile MR and Repo text safe; four exact inert activations; encoded authority observed only',result:'passed',details:{partialCase:true,syntheticOnly:true,actualNativeUi:true,metadataInertFourActions:true,encodedAuthorityObservedOnly:true,noRemoteWrite:true,gitObservedStateUnchanged:true,watchUnchanged:true,locationUnchanged:true,tabRosterUnchanged:true}}];
 }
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
 return [{caseId:'GE-SEC-001',name:'actual isolated native second-account protected snapshot refused',result:'passed',details:{partialCase:true,syntheticOnly:true,actualNativeAccountDenial:true,positiveAuthorizedBeforeAfter:true,provider403:true,noUnauthorizedContent:true,noRemoteWrite:true,gitObservedStateUnchanged:true,watchUnchanged:true,observedGitFields:["head","index","branch","status","selected-working-file","origin","refs","worktrees","git-admin-dirs","FETCH_HEAD"]}}];
}
