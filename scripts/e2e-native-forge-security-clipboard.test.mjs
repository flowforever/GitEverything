import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyHostNegative,verifyCumulativeNetworkCounts} from './e2e-native-forge-security-clipboard.mjs';
test('no tab/watch/dialog mutation or denied network connection',()=>{
 const a={tabs:[['exact','true']],watch:[],dialogs:0};
 verifyHostNegative(a,a,0);
 for(const delta of [{tabs:[['foreign','true']]},{watch:['foreign']},{dialogs:1}])assert.throws(()=>verifyHostNegative(a,{...a,...delta},0));
 assert.throws(()=>verifyHostNegative(a,a,1));
});

test('only exactly two independent probes and unchanged cumulative count at every boundary',()=>{
 const receipt={beforeProbe:0,afterFirstProbe:1,afterFirstPositive:1,phases:[1,2,3].map(input=>({input,before:1,afterFocus:1,afterObservation:1,afterScreenshot:1})),beforeSecondProbe:1,afterSecondProbe:2,afterSecondPositive:2,afterClose:2};
 assert.equal(verifyCumulativeNetworkCounts(receipt),0);
 for(const k of ['beforeProbe','afterFirstProbe','afterFirstPositive','beforeSecondProbe','afterSecondProbe','afterSecondPositive','afterClose']){
  const bad=structuredClone(receipt);bad[k]++;assert.throws(()=>verifyCumulativeNetworkCounts(bad));
 }
 for(let i=0;i<3;i++)for(const key of ['before','afterFocus','afterObservation','afterScreenshot']){
  const bad=structuredClone(receipt);bad.phases[i][key]++;assert.throws(()=>verifyCumulativeNetworkCounts(bad));
 }
 const truncated=structuredClone(receipt);truncated.phases.pop();assert.throws(()=>verifyCumulativeNetworkCounts(truncated));
});
