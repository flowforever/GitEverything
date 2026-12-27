import assert from 'node:assert/strict';
import {test} from 'node:test';
import {newExactHandle,exactDetachedSurface} from './e2e-native-forge-mr-detach.mjs';
test('native MR detach proof requires exact single new handle, no ambiguity',()=>{
 assert.equal(newExactHandle(['main'],['main','detached']),'detached');
 for(const h of [['main'],['other','detached'],['main','detached','foreign'],['main','main']])assert.equal(newExactHandle(['main'],h),null);
 const state={focused:true,title:true,branch:true,draft:'Native private MR handoff draft',dock:1,tabs:0};
 assert.equal(exactDetachedSurface(state,true),true);
 assert.equal(exactDetachedSurface({...state,dock:0,tabs:1},false),true);
 for(const changed of [{focused:false},{title:false},{branch:false},{draft:''},{dock:0},{tabs:2}])assert.equal(exactDetachedSurface({...state,...changed},true),false);
});
