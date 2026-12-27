import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const pins={
 mr:['GE_NATIVE85_MR_RAW','f1506a804001a0850ee1dc432cbf3a928e603de5cb7a3724726806cbdd919942'],
 detach:['GE_NATIVE85_DETACH_RAW','3ee1493cc92324bf623900399a6770d7d057b4a8143d6decdc6479dde1f1a63d'],
 issues:['GE_NATIVE85_ISSUES_RAW','e700f3651b451444fda574eb35fcb72ace2b3665c6fa56699e5e8e0329084823'],
};
function obtain(kind){
 const [env,digest]=pins[kind],file=process.env[env];
 assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),digest);
 const read=name=>{const r=spawnSync('unzip',['-p',file,name],{maxBuffer:2*1024*1024});assert.equal(r.status,0);return r.stdout;};
 const report=JSON.parse(read('forge-gui-evidence.json'));
 assert.equal(report.sourceSha,'4b2bca4d5e44b5231947ca51c24a9f9ad0453a38');
 assert.equal(report.sourceTree,'d52a5cbbd638fdb1c90833037e26cc679a6541cd');
 assert.equal(report.outcome,'failed');assert.equal(report.caseAdmitted,false);assert.equal(report.realAccountUsed,false);
 const shot=read('forge-gui-failure.png');assert.equal(shot.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 return {report,read,shot};
}
test('authenticated r85 MR partial native trace proves exactly one note POST, not edit/approval or whole Case',
 {skip:!process.env.GE_NATIVE85_MR_RAW},()=>{
 const {report,read}=obtain('mr');
 assert.match(report.error,/actual visible hit target Forge mr .*Comment actions/);
 assert.ok(read('forge-mr-5.png').length>1000);
 const writes=report.appRequests.filter(r=>r.method!=='GET'&&r.path!=='/api/graphql');
 assert.deepEqual(writes.map(x=>[x.host,x.path,x.method,x.mutation,x.target,x.status]),[
   ['gitlab.e2e.test','/api/v4/projects/team%2Fproject/merge_requests/4/notes','POST','note-post',9001,201]]);
});
test('authenticated r85 detached surface screenshot is distinct but focus guards not verified',
 {skip:!process.env.GE_NATIVE85_DETACH_RAW},()=>{
 const {report,shot}=obtain('detach');
 assert.match(report.error,/actual detached MR distinct same-process focused window with exact loaded private draft/);
 assert.equal(shot.readUInt32BE(16),1050);assert.equal(shot.readUInt32BE(20),740);
 assert.ok(report.appRequests.every(r=>r.method==='GET'||r.path==='/api/graphql'&&r.method==='POST'));
});
test('authenticated r85 issue partial native trace proves exact issue GET and notes, no create',
 {skip:!process.env.GE_NATIVE85_ISSUES_RAW},()=>{
 const {report,read}=obtain('issues');
 assert.match(report.error,/actual visible hit target Forge issues .*aria-haspopup/);
 assert.ok(read('forge-issues-1.png').length>1000);
 for(const suffix of ['', '/notes'])assert.ok(report.appRequests.some(r=>
   r.host==='gitlab.e2e.test'&&r.path==='/api/v4/projects/team%2Fproject/issues/2'+suffix&&r.method==='GET'&&r.status===200));
 assert.ok(report.appRequests.every(r=>r.method==='GET'||r.path==='/api/graphql'&&r.method==='POST'));
});
