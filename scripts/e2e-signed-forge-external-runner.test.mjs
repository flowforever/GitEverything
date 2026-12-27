import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validProcessTrace,verifyAccountsProof,verifyForgeExternalObservations} from './e2e-signed-forge-external-runner.mjs';
test('rejects ambiguous actual process or synthetic no-op and requires real signed fixture observations',()=>{
 const expect={app:{pid:5,exe:'/fixture/release/app'},tool:'/fixture/bin/glab',net:'net:[1]',mount:'mnt:[2]',uid:1000};
 const row={pid:7,ppid:5,exe:expect.tool,parentExe:expect.app.exe,net:expect.net,mount:expect.mount,uid:expect.uid};
 assert.equal(validProcessTrace(row,expect),true);
 for(const bad of [{ppid:6},{exe:'/other/glab'},{parentExe:'/other/app'},{net:'net:[3]'},{uid:0}])assert.equal(validProcessTrace({...row,...bad},expect),false);
 assert.throws(()=>verifyForgeExternalObservations('watch',[],[],[],[],[]),/missing actual signed UI observations/);
 assert.throws(()=>verifyForgeExternalObservations('mywork',[],[],[1],[2],[{result:'observed-passed-subcheck',scope:'actual published package external UI; non-admission'}]),/changed exact Git/);
 assert.throws(()=>verifyForgeExternalObservations('mywork',[],[],[],[],[{result:'observed-passed-subcheck',scope:'actual published package external UI; non-admission'}]),/attributed/);
});

test('Accounts proof requires two distinct actual visible synthetic account boxes and raw screenshot/OCR digests',()=>{
 const proof={scope:'actual signed Accounts UI positive synthetic account observations',syntheticLogin:'fixture-user',gitlabHost:'gitlab.e2e.test',actualVisibleAccountBoxes:[[1,2,3,4],[1,20,3,24]],observation:{sha256:'a'.repeat(64),ocrSha256:'b'.repeat(64)}};
 assert.doesNotThrow(()=>verifyAccountsProof(proof));
 assert.throws(()=>verifyAccountsProof({...proof,actualVisibleAccountBoxes:[[1,2,3,4],[1,2,3,4]]}));
 assert.throws(()=>verifyAccountsProof({...proof,syntheticLogin:'actual-user'}));
});

test('signed MR core policy refuses missing exact provider request, error, OCR fallback, wrong revision or wrong immutable text',()=>{
 const host='gitlab.e2e.test',p='/api/v4/projects/team%2Fproject/merge_requests/4';
 const base='a'.repeat(40),head='b'.repeat(40),git=[{head:base},{head}];
 const routes=[p,p,p+'/changes'],journal=routes.map(path=>({host,path,method:'GET',status:200,stage:'released',account:'fixture-user'}));
 const traces=journal.map(r=>({...r,processes:[{syntheticUnitOnly:true}]}));
 const url='https://'+host+'/team/project/-/merge_requests/4';
 const ancestry=[['dialog','Add Watch']];
 const proof=(node,nativeClick)=>({ocrFallback:false,node,...(nativeClick?{nativeClick:[5,5]}:{})});
 const identity=[
  proof({name:'Merge request URL',text:url,ancestry}),
  proof({name:'Verify link',ancestry},true),
  proof({text:'Synthetic change 4',ancestry}),
  proof({name:'Watch MR',ancestry},true),
  proof({attrs:{id:'my-work-'+url.replace(/[^\w-]/g,'_'),'computed-role':'option'}},true),
  proof({attrs:{id:'work-tab-'+encodeURIComponent(JSON.stringify([host,'team/project',4])),'computed-role':'tab'},states:{SELECTED:true}}),
 ];
 const ui=[
  ['GE-MR-001','actual signed exact MR tab and branches via explicit Watch',{watch:{actualPersistedWatches:[url]},previewIdentityScope:'exact URL, app-attributed canonical provider response, observed title, explicit persisted Watch and exact row/tab IDs; inline preview repository/IID/status not visually asserted',AXObservations:identity}],
  ['GE-DIF-001','actual signed immutable MR Diff exact before and after source',{diff:{exactPath:'fixture.txt',ocrFallback:false,observations:[{node:{text:'before'}},{node:{text:'after'}}]}}],
  ['GE-AI-001','actual signed MR Review Quick Run entry only',{noAiRun:true}]
 ].map(([caseId,check,d])=>({caseId,check,scope:'actual published package external UI; non-admission',result:'observed-passed-subcheck',observation:{ocrFallback:false},details:{base,head,interaction:'AX-targeted native X11; no OCR',AXObservations:[{ocrFallback:false}],...d}}));
 const verify=(t,j,u)=>verifyForgeExternalObservations('mr-core',t,j,git,git,u);
 assert.doesNotThrow(()=>verify(traces,journal,ui)); // units of policy only, no admission
 assert.throws(()=>verify(traces.slice(0,1),journal,ui));
 assert.throws(()=>verify(traces,[journal[0],{...journal[1],status:503},journal[2]],ui));
 for(const mutate of [
  v=>v[0].observation.ocrFallback=true,
  v=>v[0].details.head=base,
  v=>v[1].details.diff.observations[1].node.text='after local-unstaged',
  v=>v[2].details.noAiRun=false,
  v=>v[0].details.watch.actualPersistedWatches=['https://example.invalid/4'],
  v=>v[0].details.previewIdentityScope="all visual labels proven",
  v=>v[0].details.AXObservations[0].node.text="https://gitlab.e2e.test/team/other/-/merge_requests/4",
  v=>v[0].details.AXObservations[2].node.text="Synthetic change 8",
  v=>v[0].details.AXObservations[4].node.attrs.id="my-work-wrong-repository",
  v=>v[0].details.AXObservations[5].node.states.SELECTED=false,
  v=>[v[0].details.AXObservations[1],v[0].details.AXObservations[3]]=[v[0].details.AXObservations[3],v[0].details.AXObservations[1]],

 ]){const invalid=structuredClone(ui);mutate(invalid);assert.throws(()=>verify(traces,journal,invalid));}
});
