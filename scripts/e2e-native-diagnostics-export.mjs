// Supplemental frozen native scenario; run after actual Settings > About is
// active, inside the same private hosted fixture guard as diagnostics privacy.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {lstatSync,mkdirSync,readFileSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {verifyStrictDiagnosticReport} from './e2e-native-diagnostics-privacy.mjs';
import {clipboardCommand} from './e2e-native-repo-clipboard.mjs';
const DAY=86400000;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function boundaryFixture(start,end,now){
 assert.ok(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&Number.isSafeInteger(now));
 assert.ok(start<end&&end+1<=now&&start>now-3*3600000&&end-start>=60_000);
 const records=[
  {at:start-1,event:'browser_handoff_failed'},
  {at:start,event:'shell_folder_open_failed'},
  {at:Math.floor((start+end)/2),event:'review_finding_draft_added'},
  {at:end,event:'browser_handoff_failed'},
  {at:end+1,event:'shell_folder_open_failed'},
  {at:now-30*DAY-60_000,event:'review_finding_draft_added'},
  {at:now-30*DAY+120_000,event:'shell_folder_open_failed'},
  {at:now+60_000,event:'browser_handoff_failed'},
 ];
 return {records,expected:[[records[1].at,'shell_folder.open_failed'],[records[2].at,'review_workbench.finding_draft_added'],[records[3].at,'browser.handoff_failed']],retained:[records[6],...records.slice(0,5)]};
}
export function verifyRetained(value,fixture){
 assert.ok(Array.isArray(value));assert.deepEqual(value,fixture.retained);
}
// The Save dialogs change focus; #121 recorded exactly these two typed
// GitHub-account refresh events after the already verified custom report.
// They are not fixture rows and must not replace, reorder, or leak into it.
export function verifyRetainedAfterSave(value,fixture,observedAt,completedAt,requestedEnd){
 assert.ok(Array.isArray(value));
 assert.ok([observedAt,completedAt,requestedEnd].every(Number.isSafeInteger));
 assert.ok(requestedEnd<observedAt&&observedAt<=completedAt);
 assert.deepEqual(value.slice(0,fixture.retained.length),fixture.retained);
 const extra=value.slice(fixture.retained.length);
 if(extra.length===0)return 0;
 assert.equal(extra.length,2,'Unexpected post-save diagnostic event count');
 for(const [i,event] of ['github_work_accounts_started','github_work_accounts_loaded'].entries()){
  const row=extra[i];
  assert.ok(row&&Number.isSafeInteger(row.at)&&row.at>=observedAt&&row.at<=completedAt);
  assert.deepEqual(row,{at:row.at,event},'Unexpected post-save event type or payload');
 }
 assert.ok(extra[0].at<=extra[1].at,'Post-save refresh pair out of order');
 return extra.length;
}
export function verifyExport(file,report){
 const st=lstatSync(file);assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1);
 assert.equal(realpathSync(file),file);
 const bytes=readFileSync(file);
 assert.ok(bytes.equals(Buffer.from(report,'utf8')),'Export exact UTF-8 bytes differ from preview');
 return {byteLength:bytes.length,sha256:sha(bytes)};
}
const absent=file=>{try{lstatSync(file);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}};
function clipboard(op,text){
 const [program,args]=clipboardCommand(process.platform,op);
 const r=spawnSync(program,args,{encoding:'utf8',timeout:10000,...(op==='write'?{input:text,stdio:['pipe','ignore','ignore']}:{})});
 assert.equal(r.status,0,'Private clipboard operation failed');return r.stdout;
}
// Exact emitted tokens only. Never accept arbitrary stdout or raw filename.
export function parseWindowsSaveQualification(stdout,mode){
 assert.ok(typeof stdout==='string'&&['cancel','save'].includes(mode));
 const lines=stdout.trim().split(/\r?\n/);
 if(mode==='cancel'){assert.deepEqual(lines,['ACTUAL_OWNED_SAVE_DIALOG_CANCEL']);return null;}
 assert.equal(lines.length,2);assert.equal(lines[1],'ACTUAL_OWNED_SAVE_DIALOG_SAVE');
 const match=/^ACTUAL_SAVE_FILENAME_QUALIFIED kind=(full|stem-labelled)$/.exec(lines[0]);
 assert.ok(match,'unqualified Windows Save completion');return match[1];
}
// Exact UI path, no value injection. The default custom local range is read
// from the two actual rendered date controls to seed inclusive edge fixtures.
export async function testDiagnosticExportAbout({api,dom,until,record,fixture,button,rangeButton,version,os,arch,saveDialog,saveOnly=false}){
 if(saveOnly)assert.ok(process.platform==='win32'&&process.env.GE_NATIVE_DIAGNOSTIC_SAVE_ONLY==='1'&&typeof saveDialog==='function');
 const sentinel='GE-SYNTHETIC-EXPORT-CLIPBOARD-'+randomUUID(),canary='GE-SYNTHETIC-EXPORT-PRIVATE-'+randomUUID();
 const preview=()=>dom('return document.querySelector("textarea[aria-label=\\"Diagnostic report preview\\"]")?.value??null');
 const status=()=>dom('return [...document.querySelectorAll("[role=status]")].filter(e=>e.getClientRects().length>0).map(e=>e.textContent.trim())');
 fixture.guard();await rangeButton('Custom range');
 const bounds=await until(()=>dom(`const a=[...document.querySelectorAll('input[type="datetime-local"]')].filter(e=>e.getClientRects().length>0&&!e.disabled);if(a.length!==2||a.some(e=>!e.value))return null;return a.map(e=>new Date(e.value).getTime());`),'actual custom diagnostic date fields');
 assert.ok(Array.isArray(bounds)&&bounds.length===2);
 // Wait for a genuinely elapsed millisecond; no clock mocking.
 await until(()=>Date.now()>bounds[1]+1,'custom upper bound elapsed');
 const f=boundaryFixture(...bounds,Date.now());fixture.replace(JSON.stringify(f.records));
 clipboard('write',sentinel);await until(()=>clipboard('read')===sentinel,'private clipboard sentinel');
 await button('Generate log report');
 const report=await until(preview,'actual custom diagnostic report');
 verifyStrictDiagnosticReport(report,{version,os,arch,startMin:bounds[0],startMax:bounds[0],endMin:bounds[1],endMax:bounds[1],expected:f.expected,canary});
 const observedAt=Date.now();
 verifyRetained(JSON.parse(readFileSync(fixture.store,'utf8')),f);
 assert.equal(clipboard('read'),sentinel,'Generation unexpectedly copied');
 if(!saveOnly)record('GE-NAT-007','actual native custom range inclusive boundary and 30-day retention fixture',{realNativeBackend:true,exactCustomRange:true,exactRetentionRows:true,partialCase:true});
 if(!saveDialog)return; // explicit platform gap; no false export credit
 fixture.guard();
 const root=realpathSync(process.env.GE_NATIVE_DIR),dir=path.join(root,'diagnostic-export'),file=path.join(dir,'fixture-report.txt');
 assert.ok(absent(dir));mkdirSync(dir,{mode:0o700});assert.equal(realpathSync(dir),dir);
 assert.ok(absent(file));
 const save=async mode=>{
  fixture.guard();
  const pending=button('Save as .txt');pending.catch(()=>{});
  const qualification=await saveDialog(mode);await pending;fixture.guard();return qualification;
 };
 await save('cancel');assert.ok(absent(file),'Canceled dialog wrote export');
 assert.equal(await preview(),report);assert.equal(clipboard('read'),sentinel);
 assert.ok(!(await status()).includes('Report saved.'));
 const qualification=await save('save');if(saveOnly)assert.ok(['full','stem-labelled'].includes(qualification));await until(async()=> (await status()).includes('Report saved.'),'actual report saved status');
 const exported=verifyExport(file,report);
 assert.equal(await preview(),report);assert.equal(clipboard('read'),sentinel);
 const persisted=JSON.parse(readFileSync(fixture.store,'utf8'));
 const postSaveTypedRefreshRows=verifyRetainedAfterSave(persisted,f,observedAt,Date.now(),bounds[1]);
 record('GE-NAT-007','actual native Save dialog cancellation and exact private UTF-8 export',{realNativeBackend:true,actualOsSaveDialog:true,canceledNoFile:true,exactBytes:true,clipboardUnchanged:true,postSaveTypedRefreshRows,...exported,...(saveOnly?{nativeFilenameQualification:qualification,previousRangeRetentionProofRetained:true}:{}),partialCase:true});
 record('GE-SEC-002','actual native explicit private diagnostic export contains only typed range rows',{actualOsSaveDialog:true,noAutomaticCopy:true,exactTypedRows:true,...exported,...(saveOnly?{nativeFilenameQualification:qualification}:{}),partialCase:true});
}
