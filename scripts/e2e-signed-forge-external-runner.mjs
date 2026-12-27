// Dedicated non-admitting signed-package Forge runner. Requires verified
// package inputs and previously-created private Linux namespace and hosts.
// Does not provision network, download, install, alter product, or publish.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,readlinkSync,readdirSync,lstatSync,writeFileSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {GL,GH} from './e2e-native-forge-fixture.mjs';
import {startSignedForgeAuthenticated} from './e2e-signed-forge-auth.mjs';

export function validProcessTrace(row,{app,tool,net,mount,uid}){
 return row.pid>0&&row.ppid===app.pid&&row.uid===uid&&row.net===net&&row.mount===mount&&row.exe===tool&&row.parentExe===app.exe;
}
const appDigests=new Map();
function readAppTrace(host,out,root,binDir){
 // The exact signed package runner writes PID/executable identity only after
 // matching a real foreground X11 window. No command line or environment read.
 try{
  const app=JSON.parse(readFileSync(path.join(out,'actual-forge-window.json'),'utf8'));
  assert.ok(Number.isInteger(app.pid)&&app.pid>0&&app.exe.startsWith(root+'/release/squashfs-root/'));
  assert.equal(readlinkSync('/proc/'+app.pid+'/exe'),app.exe);
  const stat=lstatSync(app.exe);
  const identity=[app.pid,app.exe,app.exeSha256,stat.dev,stat.ino,stat.size,stat.mtimeMs].join('|');
  if(!appDigests.has(identity)){
   assert.equal(createHash('sha256').update(readFileSync(app.exe)).digest('hex'),app.exeSha256);
   appDigests.clear();appDigests.set(identity,true);
  }
  const tool=path.join(binDir,host===GL?'glab':'gh'),net=readlinkSync('/proc/self/ns/net'),mount=readlinkSync('/proc/self/ns/mnt'),uid=process.getuid();
  const found=[];
  for(const pid of readdirSync('/proc').filter(x=>/^\d+$/.test(x))){
   try{
    const proc='/proc/'+pid;
    if(readlinkSync(proc+'/ns/net')!==net||readlinkSync(proc+'/ns/mnt')!==mount||lstatSync(proc).uid!==uid||readlinkSync(proc+'/exe')!==tool)continue;
    const stat=readFileSync(proc+'/stat','utf8'),ppid=Number(stat.slice(stat.lastIndexOf(')')+2).split(' ')[1]);
    const row={pid:Number(pid),ppid,uid,net,mount,exe:tool,parentExe:readlinkSync('/proc/'+ppid+'/exe')};
    if(validProcessTrace(row,{app,tool,net,mount,uid}))found.push(row);
   }catch{/* process disappeared; not evidence */}
  }
  return found;
 }catch{return [];}
}
export function verifyAccountsProof(proof){
 assert.equal(proof.scope,'actual signed Accounts UI positive synthetic account observations');
 assert.equal(proof.syntheticLogin,'fixture-user');assert.equal(proof.gitlabHost,GL);
 assert.equal(proof.actualVisibleAccountBoxes?.length,2);
 assert.equal(new Set(proof.actualVisibleAccountBoxes.map(JSON.stringify)).size,2);
 assert.match(proof.observation?.sha256??'',/^[a-f0-9]{64}$/);
 assert.match(proof.observation?.ocrSha256??'',/^[a-f0-9]{64}$/);
}
export function verifyForgeExternalObservations(lane,traces,journal,before,after,ui){
 assert.ok(['watch','mywork','mr-core'].includes(lane));
 assert.deepEqual(before,after,'read-only signed Watch/MyWork changed exact Git fixture');
 assert.ok(ui.length>0&&ui.every(r=>r.scope==='actual published package external UI; non-admission'&&r.result==='observed-passed-subcheck'),'missing actual signed UI observations');
 assert.ok(journal.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'),'unexpected remote mutation');
 const actual=(host,prefix)=>traces.filter(r=>r.host===host&&r.path.startsWith(prefix)&&r.processes.length>0);
 if(lane==='watch'){
  for(const iid of [4,264,272]){
   const p='/api/v4/projects/team%2Fproject/merge_requests/'+iid;
   const rows=actual(GL,p).filter(r=>r.path===p);
   assert.ok(rows.length>=(iid===272?1:2),'missing actual app-attributed exact Watch preview/revalidation '+iid);
  }
  const checks=[
   'actual signed Watch manual preview and cancel preserve empty Watched queue',
   'actual signed explicit Watch persists exact open MR once',
   'actual signed merged watch appears in Merged status',
   'actual signed closed input refuses Watch, saved open and merged URLs unchanged',
   'actual signed stop watching removes only selected exact open URL'];
  assert.deepEqual(ui.map(r=>[r.caseId,r.check]),checks.map(check=>['GE-MY-005',check]));
  assert.deepEqual(ui.at(-1).details.actualPersistedWatches,['https://'+GL+'/team/project/-/merge_requests/264']);
 }else if(lane==='mr-core'){
  const mr='/api/v4/projects/team%2Fproject/merge_requests/4';
  for(const route of [mr,mr+'/changes']){
   assert.ok(actual(GL,route).some(r=>r.path===route),'missing exact app-attributed MR core read '+route);
   assert.ok(journal.some(r=>r.host===GL&&r.path===route&&r.account==='fixture-user'&&r.method==='GET'&&r.status===200&&r.stage==='released'),'missing actual successful exact MR response');
  }
  const checks=[['GE-MR-001','actual signed exact MR tab and branches via explicit Watch'],['GE-DIF-001','actual signed immutable MR Diff exact before and after source'],['GE-AI-001','actual signed MR Review Quick Run entry only']];
  assert.deepEqual(ui.map(r=>[r.caseId,r.check]),checks);
  const base=before[0]?.head,head=before[1]?.head;
  assert.match(base??'',/^[0-9a-f]{40}$/);assert.match(head??'',/^[0-9a-f]{40}$/);assert.notEqual(base,head);
  assert.ok(ui.every(r=>r.details.base===base&&r.details.head===head&&r.details.interaction==='AX-targeted native X11; no OCR'&&r.observation?.ocrFallback===false&&r.details.AXObservations?.length>0&&r.details.AXObservations.every(a=>a.ocrFallback===false)));
  const url='https://'+GL+'/team/project/-/merge_requests/4';
  assert.deepEqual(ui[0].details.watch.actualPersistedWatches,[url]);
  assert.equal(ui[0].details.previewIdentityScope,'exact URL, app-attributed canonical provider response, observed title, explicit persisted Watch and exact row/tab IDs; inline preview repository/IID/status not visually asserted');
  // Require affirmative app-owned preview/revalidation reads, not a queue
  // response for any same-IID repository or an isolated preflight request.
  assert.ok(actual(GL,mr).filter(r=>r.path===mr&&r.method==='GET').length>=2,'missing genuine MR preview/revalidation');
  assert.ok(journal.filter(r=>r.host===GL&&r.path===mr&&r.account==='fixture-user'&&r.method==='GET'&&r.status===200&&r.stage==='released').length>=2);
  const events=ui[0].details.AXObservations;
  const dialog=n=>n.ancestry?.some(([role,name])=>role==='dialog'&&name==='Add Watch');
  const click=e=>Array.isArray(e.nativeClick)&&e.nativeClick.length===2&&e.nativeClick.every(Number.isFinite);
  const rowId='my-work-'+url.replace(/[^\w-]/g,'_');
  const tabId='work-tab-'+encodeURIComponent(JSON.stringify([GL,'team/project',4]));
  const ordered=[
   e=>e.node?.name==='Merge request URL'&&e.node.text===url&&dialog(e.node),
   e=>e.node?.name==='Verify link'&&dialog(e.node)&&click(e),
   e=>(e.node?.name==='Synthetic change 4'||e.node?.text==='Synthetic change 4')&&dialog(e.node),
   e=>e.node?.name==='Watch MR'&&dialog(e.node)&&click(e),
   e=>e.node?.attrs?.id===rowId&&e.node.attrs['computed-role']==='option'&&click(e),
   e=>e.node?.attrs?.id===tabId&&e.node.attrs['computed-role']==='tab'&&e.node.states?.SELECTED===true,
  ];
  let cursor=0;
  for(const match of ordered){
   const i=events.findIndex((e,j)=>j>=cursor&&match(e));
   assert.ok(i>=cursor,'missing exact ordered native MR identity observation');
   cursor=i+1;
  }
  const d=ui[1].details.diff;assert.equal(d.exactPath,'fixture.txt');assert.equal(d.ocrFallback,false);
  assert.equal(d.observations.length,2);
  for(const [i,token] of ['before','after'].entries()){const t=d.observations[i].node.text;assert.ok(typeof t==='string'&&t.includes(token)&&!t.includes('local-staged')&&!t.includes('local-unstaged'));}
  assert.equal(ui[2].details.noAiRun,true);
 }else{
  assert.ok(actual(GL,'/api/v4/merge_requests').length>0&&actual(GH,'/api/graphql').length>0,'missing genuine attributed two-provider queue reads');
  assert.deepEqual(ui.map(r=>r.caseId),['GE-MY-001','GE-MY-001','GE-MY-001','GE-MY-001']);
  assert.deepEqual(ui.map(r=>r.details.actualDistinctVisibleTitleBoxes?.length),[4,2,2,4]);
 }
 return {scope:'signed release external UI + actual fixture CLI reads; candidate only',lane,observedSubchecks:ui.length,attributedRequestCount:traces.filter(r=>r.processes.length>0).length,gitUnchanged:true,baselineAdmission:false};
}
async function main(){
 assert.equal(process.env.GE_PACKAGED_CONTAINER,'offline-fixture');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_OS,'Linux');
 const lane=process.env.GE_FORGE_LANE;assert.ok(['watch','mywork','mr-core'].includes(lane));
 const root=realpathSync(process.env.GE_FORGE_ROOT);assert.equal(root,process.env.GE_FORGE_ROOT);
 const out=realpathSync('/evidence'),binDir=realpathSync(process.env.GE_FORGE_BIN_DIR);
 const base=path.dirname(fileURLToPath(import.meta.url)),pins=JSON.parse(readFileSync(path.join(base,'../test/e2e/forge/cli-pins.json'),'utf8'));
 const traces=[];
 const auth=await startSignedForgeAuthenticated({root,parentNet:process.env.GE_FORGE_PARENT_NETNS,parentMount:process.env.GE_FORGE_PARENT_MOUNTNS,binDir,pins,observeAuthFailure:r=>{
  writeFileSync(path.join(out,'signed-forge-auth-failure.json'),JSON.stringify(r,null,2)+'\n',{mode:0o600,flag:'wx'});
 },observeRequest:r=>{
  traces.push({...r,processes:readAppTrace(r.host,out,root,binDir)});
 }});
 const before=auth.git.snapshot();
 if(lane==='mr-core'){
  const g=auth.git;writeFileSync(path.join(root,'mr-core-comparison.json'),JSON.stringify({repo:g.repo,linked:g.linked,base:g.base,head:g.head,sourceBranch:g.sourceBranch,file:g.file}),{mode:0o600,flag:'wx'});
 }
 let outcome='failed',summary=null;
 try{
  const env={...auth.environment,GE_PACKAGED_CONTAINER:'offline-fixture',GE_PACKAGED_ROOT:root,GE_UI_ROOT:root,
    GE_UI_CASE:lane,GE_FORGE_LANE:lane,GE_FORGE_ROOT:root,GE_FORGE_PARENT_NETNS:process.env.GE_FORGE_PARENT_NETNS,GE_FORGE_PARENT_MOUNTNS:process.env.GE_FORGE_PARENT_MOUNTNS,GE_UI_EVIDENCE:out,GE_UI_REPO:auth.git.repo,
    GE_UI_PROFILE:path.join(root,'data','io.github.flowforever.gitdesktop'),
    GD_SETTINGS_DIR:path.join(root,'data','io.github.flowforever.gitdesktop'),
    XDG_RUNTIME_DIR:path.join(root,'runtime'),GE_FORGE_SCRIPT_DIR:base};
  const runner=path.join(base,'e2e-packaged-forge-pilot.sh');
  const code=await new Promise((resolve,reject)=>{const child=spawn('/bin/bash',[runner],{cwd:base,env,stdio:'inherit'});child.on('error',reject);child.on('close',resolve);});
  assert.equal(code,0,'actual external signed package subjourney failed');
  if(lane!=='mr-core')verifyAccountsProof(JSON.parse(readFileSync(path.join(out,'signed-forge-accounts-ui.json'),'utf8')));
  const ui=readFileSync(path.join(out,'external-checks.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x));
  summary=verifyForgeExternalObservations(lane,traces,auth.fixture.journal(),before,auth.git.snapshot(),ui);
  if(lane==='mr-core'){
   const stored=JSON.parse(readFileSync(path.join(out,'signed-forge-mr-core-ax-controls.json'),'utf8'));
   assert.deepEqual(stored,ui.at(-1).details.AXObservations,'actual raw AX controls differ from final recorded observations');
   const proofs=[...stored,...ui[1].details.diff.observations];
   for(const p of proofs){
    assert.match(p.screenshot,/^\d{4}-[A-Za-z0-9_-]+\.png$/);
    const file=path.join(out,p.screenshot);assert.equal(realpathSync(file),file);
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),p.screenshotSha256);
   }
  }
  if(lane!=='mr-core'){
   const controls=JSON.parse(readFileSync(path.join(out,'signed-forge-ax-actions.json'),'utf8'));
   assert.ok(Array.isArray(controls)&&controls.length>0&&controls.every(p=>p.ocrFallback===false));
   for(const p of controls){
    assert.match(p.screenshot,/^\d{4}-[A-Za-z0-9_-]+\.png$/);
    const file=path.join(out,p.screenshot);assert.equal(realpathSync(file),file);
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),p.screenshotSha256);
   }
   if(lane==='watch'){
    assert.equal(controls.filter(p=>p.semanticTarget==='Verify link'&&Array.isArray(p.nativeClick)).length,4);
    assert.equal(controls.filter(p=>p.semanticTarget==='Cancel'&&Array.isArray(p.nativeClick)).length,2);
   }
   else{
    assert.equal(controls.filter(p=>p.semanticTarget==='Use vertical tabs'&&Array.isArray(p.nativeClick)).length,1);
    assert.equal(controls.filter(p=>p.semanticTarget==='My MRs'&&Array.isArray(p.nativeClick)).length,1);
    const selected=controls.filter(p=>p.semanticTarget.startsWith('Exact selected provider: '));
    assert.deepEqual(selected.map(p=>p.semanticTarget),['Exact selected provider: All providers','Exact selected provider: GitHub','Exact selected provider: GitLab','Exact selected provider: All providers']);
    for(const p of selected){
     const node=p.node,o=p.selectedValueObservation;assert.equal(node.name,'Work provider');assert.equal(node.attrs.tag,'select');
     const [x,y,w,h]=node.rect;assert.deepEqual(o.region,[x+8,y+4,x+w-22,y+h-4]);assert.equal(o.matches.length,1);
     assert.equal(o.scope,'exact visible native provider select content box');
     assert.equal(o.exactPhrase,p.semanticTarget.slice('Exact selected provider: '.length));
     const [l,t,r,b]=o.matches[0];assert.ok(l>=o.region[0]&&t>=o.region[1]&&r<=o.region[2]&&b<=o.region[3]&&r>l&&b>t);
     for(const [name,digest,suffix] of [[o.screenshot,o.sha256,'png'],[o.ocr,o.ocrSha256,'tsv']]){
      assert.match(name,new RegExp('^\\d{4}-[A-Za-z0-9_-]+\\.'+suffix+'$'));
      const file=path.join(out,name);assert.equal(realpathSync(file),file);assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),digest);
     }
    }
   }
  }
  outcome='subchecks-passed';
 }finally{
  const report={schemaVersion:1,outcome,sourceSha:process.env.GITHUB_SHA,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,
    isolation:auth.isolation,authChecks:auth.checks,appTraces:traces,journal:auth.fixture.journal(),beforeGit:before,afterGit:auth.git.snapshot(),
    summary,baselineAdmission:false};
  writeFileSync(path.join(out,'signed-forge-external-report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
  await auth.close();
 }
}
if(process.argv[1]===fileURLToPath(import.meta.url))await main();
