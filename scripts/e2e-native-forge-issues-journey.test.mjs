import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ISSUE_MARKERS,ISSUE_NEW_TRIGGER,verifyIssueEvidence} from './e2e-native-forge-issues-journey.mjs';
import {GL} from './e2e-native-forge-fixture.mjs';
test('native issue proof exact matching read, one explicit synthetic create and untouched Git',()=>{
 const route='/api/v4/projects/team%2Fproject/issues';
 const checks=ISSUE_MARKERS.map(name=>({name,result:'passed'}));
 const journal=[{host:GL,method:'GET',path:route+'/2',status:200},{host:GL,method:'POST',path:route,status:201,mutation:'issue-create',target:300}];
 const git={head:'same'};
 verifyIssueEvidence(checks,journal,git,git);
 for(const mutate of [v=>v.pop(),v=>v[1].target=301,v=>v[1].host='wrong.test',v=>v[1].status=400,v=>v.push(v[1]),v=>v[0].path=route+'/3']){
  const v=structuredClone(journal);mutate(v);assert.throws(()=>verifyIssueEvidence(checks,v,git,git));
 }
 assert.throws(()=>verifyIssueEvidence(checks.slice(1),journal,git,git));
 assert.throws(()=>verifyIssueEvidence(checks,journal,git,{head:'changed'}));
});

test('native exact New menu uses source-owned dropdown trigger with full or compact label',()=>{
 assert.equal(ISSUE_NEW_TRIGGER,'//button[(normalize-space(.)="New" or @aria-label="New") and @data-slot="dropdown-menu-trigger"]');
});
