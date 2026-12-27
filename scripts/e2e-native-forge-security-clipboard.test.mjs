import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyHostNegative} from './e2e-native-forge-security-clipboard.mjs';
test('no tab/watch/dialog mutation or denied network connection',()=>{
 const a={tabs:[['exact','true']],watch:[],dialogs:0};
 verifyHostNegative(a,a,0);
 for(const delta of [{tabs:[['foreign','true']]},{watch:['foreign']},{dialogs:1}])assert.throws(()=>verifyHostNegative(a,{...a,...delta},0));
 assert.throws(()=>verifyHostNegative(a,a,1));
});
