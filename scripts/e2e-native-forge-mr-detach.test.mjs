import assert from 'node:assert/strict';
import {test} from 'node:test';
import {newExactHandle,exactDetachedSurface,exactNewForeground,exactDetachedCandidate} from './e2e-native-forge-mr-detach.mjs';
test('native MR detach proof requires exact single new handle, no ambiguity',()=>{
 assert.equal(newExactHandle(['main'],['main','detached']),'detached');
 for(const h of [['main'],['other','detached'],['main','detached','foreign'],['main','main']])assert.equal(newExactHandle(['main'],h),null);
 const state={focused:true,title:true,branch:true,draft:'Native private MR handoff draft',dock:1,tabs:0};
 assert.equal(exactDetachedSurface(state,true),true);
 assert.equal(exactDetachedSurface({...state,dock:0,tabs:1},false),true);
 for(const changed of [{focused:false},{title:false},{branch:false},{draft:''},{dock:0},{tabs:2}])assert.equal(exactDetachedSurface({...state,...changed},true),false);
});

test('detached foreground is a distinct same-process exact title XID, not just a new WebDriver handle',()=>{
 const main={win:'4194307',pid:'123'},detached={win:'6291457',pid:'123'};
 assert.equal(exactNewForeground(main,detached,'open · Synthetic change 4 #4 — GitEverything'),true);
 for(const [current,title] of [[main,'open · Synthetic change 4 #4 — GitEverything'],[{...detached,pid:'124'},'open · Synthetic change 4 #4 — GitEverything'],[detached,'Other window'],[detached,'Synthetic change 4'],[{...detached,win:'anything'},'open · Synthetic change 4 #4 — GitEverything']]){
  assert.equal(exactNewForeground(main,current,title),false);
 }
});

test('native OS activation target is one exact title distinct XID of the same isolated process',()=>{
 const main={win:'4194307',pid:'123'},target={win:'6291457',pid:'123',title:'open · Synthetic change 4 #4 — GitEverything',owned:true};
 assert.equal(exactDetachedCandidate(main,[{...main,title:'open · Synthetic change 4 #4 — GitEverything',owned:true},target]),target);
 for(const bad of [{...target,owned:false},{...target,pid:'321'},{...target,title:'Other window'},{...target,win:'bad'}])
  assert.equal(exactDetachedCandidate(main,[bad]),null);
 assert.throws(()=>exactDetachedCandidate(main,[target,{...target,win:'6291458'}]),/ambiguous/);
});
