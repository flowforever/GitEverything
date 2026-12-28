import assert from "node:assert/strict";
import {test} from "node:test";
import {SORT_SEQUENCE,exactSortFocus,exactTrustedTransition} from "./e2e-native-macos-sort-keyboard.mjs";

test("closed Mac sort sequence exact control focus and one trusted key/change",()=>{
 const [search,repos,status,sort]=SORT_SEQUENCE;
 assert.deepEqual([search,repos,status,sort],["Search repo, branch or path","Filter repositories","Filter worktree status","Sort worktrees"]);
 const f={pageCount:1,controlCount:1,label:sort,focused:true,enabled:true,visible:true,value:"newest"};
 assert.equal(exactSortFocus(f,sort,"newest"),true);
 for(const d of [{pageCount:2},{controlCount:2},{label:status},{focused:false},{enabled:false},{visible:false},{value:"oldest"}])assert.equal(exactSortFocus({...f,...d},sort,"newest"),false);
 const tab=[{type:"keydown",trusted:true,key:"Tab",label:search},{type:"focusin",trusted:true,label:repos}];
 assert.equal(exactTrustedTransition(tab,search,repos,"Tab"),true);
 for(const d of [[{...tab[0],trusted:false},tab[1]],[tab[0],{...tab[1],label:status}],[...tab,tab[0]],[...tab,{type:"change",trusted:true,label:repos,value:"other"}]])assert.equal(exactTrustedTransition(d,search,repos,"Tab"),false);
 const down=[{type:"keydown",trusted:true,key:"ArrowDown",label:sort},{type:"change",trusted:true,label:sort,value:"oldest"}];
 assert.equal(exactTrustedTransition(down,sort,sort,"ArrowDown",true),true);
 for(const d of [down.slice(0,1),[down[0],{...down[1],trusted:false}],[down[0],{...down[1],value:"newest"}],[down[0],{...down[1],label:status}],[...down,down[1]]])assert.equal(exactTrustedTransition(d,sort,sort,"ArrowDown",true),false);
});
