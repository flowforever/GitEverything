import assert from 'node:assert/strict';
import test from 'node:test';
import {exactInventoryScope,exactInventoryObservedRow,exactInventoryCurrent,followInventoryRow,followInventoryFilter} from './e2e-native-follow-inventory.mjs';
const p='e2e-follow-a.txt';
const observed={all:true,filterCount:1,focused:true,rowCount:1,stageCount:1,stageEnabled:true,badge:['Observed Git change'],current:[{path:p,key:'file:'+p,title:p,file:true}],diffCount:1,diffContent:true};
test('exact All Files inventory mode, observed badge and separate unstaged diff',()=>{
 assert.equal(exactInventoryScope(observed),true);assert.equal(exactInventoryObservedRow(observed),true);assert.equal(exactInventoryCurrent(observed,p),true);
 assert.equal(followInventoryFilter,'input[aria-label="Filter repository files"][placeholder="Filter files by path"]');assert.match(followInventoryRow(p),/data-inventory-row="file:e2e-follow-a.txt"/);
 for(const invalid of [{all:false},{filterCount:0},{rowCount:2},{stageCount:0},{stageEnabled:false},{badge:['Agent reported · Git change']},{badge:['Observed Git change','Observed Git change']}])assert.equal(exactInventoryObservedRow({...observed,...invalid}),false);
 for(const invalid of [{current:[]},{current:[{path:p,key:'unstaged:'+p,title:p,file:true}]},{current:[{path:p,key:'file:'+p,title:'foreign',file:true}]},{current:[{path:p,key:'file:'+p,title:p,file:false}]},{current:[...observed.current,...observed.current]},{diffCount:2},{diffContent:false}])assert.equal(exactInventoryCurrent({...observed,...invalid},p),false);
});
