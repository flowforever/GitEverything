import assert from 'node:assert/strict';
import test from 'node:test';
import {exactInventoryScope,exactInventoryObservedRow,exactInventoryCurrent,followInventoryRow,followInventoryFilter} from './e2e-native-follow-inventory.mjs';
const p='e2e-follow-a.txt';
const observed={all:true,filterCount:1,focused:true,rowCount:1,stageCount:1,stageEnabled:true,badge:['Observed Git change'],current:[{path:p,key:'file:'+p,title:p,file:true}],diffCount:1,diffContent:true};
test('exact All Files inventory mode, observed badge and separate unstaged diff',()=>{
 assert.equal(exactInventoryScope(observed),true);assert.equal(exactInventoryObservedRow(observed),true);assert.equal(exactInventoryCurrent(observed,p),true);
 // Actual native click telemetry demonstrates alphabetically ordered map keys.
 const wire=JSON.parse(JSON.stringify(observed,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v));
 assert.deepEqual(Object.keys(wire.current[0]),['file','key','path','title']);
 assert.notEqual(JSON.stringify(wire.current),JSON.stringify(observed.current));assert.equal(exactInventoryCurrent(wire,p),true);
 assert.equal(exactInventoryCurrent({...wire,current:[{...wire.current[0],foreign:true}]},p),false);
 assert.equal(exactInventoryCurrent({...wire,current:[{...wire.current[0],file:'true'}]},p),false);
 assert.equal(followInventoryFilter,'input[aria-label="Filter repository files"][placeholder="Filter files by path"]');assert.match(followInventoryRow(p),/data-inventory-row="file:e2e-follow-a.txt"/);
 for(const invalid of [{all:false},{filterCount:0},{rowCount:2},{stageCount:0},{stageEnabled:false},{badge:['Agent reported · Git change']},{badge:['Observed Git change','Observed Git change']}])assert.equal(exactInventoryObservedRow({...observed,...invalid}),false);
 for(const invalid of [{current:[]},{current:[{path:p,key:'unstaged:'+p,title:p,file:true}]},{current:[{path:p,key:'file:'+p,title:'foreign',file:true}]},{current:[{path:p,key:'file:'+p,title:p,file:false}]},{current:[...observed.current,...observed.current]},{diffCount:2},{diffContent:false}])assert.equal(exactInventoryCurrent({...observed,...invalid},p),false);
});
