import test from "node:test";
import assert from "node:assert/strict";
import { qualifiesDiscardTarget, qualifiesDiscardClick } from "./e2e-native-branch-discard-diagnostic.mjs";
const exact = {
  dialogCount:1,buttonCount:1,title:"Discard all changes?",
  body:"All uncommitted changes are discarded: tracked files reset to the last commit, untracked files move to the recycle bin.",
  label:"Discard all",activeRepo:true,branchReady:true,focus:true,visible:true,enabled:true,hit:true,connected:true,
};
test("accept only the exact owned live synthetic Discard confirmation",()=>{
  assert.equal(qualifiesDiscardTarget(exact),true);
  for(const k of ["activeRepo","branchReady","focus","visible","enabled","hit","connected"])assert.equal(qualifiesDiscardTarget({...exact,[k]:false}),false,k);
  for(const [k,v] of [["dialogCount",2],["buttonCount",2],["title","Discard changes?"],["body","Different destructive scope"],["label","Cancel"]])assert.equal(qualifiesDiscardTarget({...exact,[k]:v}),false,k);
});
test("accept exactly one trusted clicked held control, never cross-dialog/duplicate",()=>{
  const e={trusted:true,sameNode:true,label:"Discard all",title:"Discard all changes?"};
  assert.equal(qualifiesDiscardClick([e]),true);
  for(const v of [[],[e,e],[{...e,trusted:false}],[{...e,sameNode:false}],[{...e,label:"Cancel"}],[{...e,title:"Discard changes?"}]])assert.equal(qualifiesDiscardClick(v),false);
});
