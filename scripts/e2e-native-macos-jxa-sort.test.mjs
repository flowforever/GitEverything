import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {exactJxaScope,exactJxaProof,nextJxaMode} from "./e2e-native-macos-jxa-sort.mjs";
const scope={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",RUNNER_OS:"macOS",
  GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REF:"refs/heads/test/e2e-native-functional-frozen",
  GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ATTEMPT:"1",
  GE_NATIVE_DESKTOP_GIT_SCENARIO:"desktop-global-worktrees",
  GE_NATIVE_MAC_SORT_JXA:"1",GE_NATIVE_MAC_SORT_KEYBOARD_ONLY:"1"};
test("fixed exact hosted scope and no second attempt",()=>{
  assert.equal(exactJxaScope(scope),true);
  for(const k of Object.keys(scope))assert.equal(exactJxaScope({...scope,[k]:"wrong"}),false,k);
  assert.equal(exactJxaScope({...scope,GE_NATIVE_MAC_SORT_PASSIVE_ONLY:"1"}),false);
});
test("read-only actual preflight proof is not input proof",()=>{
  const host={operation:"read-only JXA CoreGraphics preflight",existingGrant:true,globalInputPosted:false,permissionsChanged:false,keyPosted:false,eventObjectsQualified:true,windowListDecodable:true};
  assert.equal(exactJxaProof(host,"host-preflight"),true);
  for(const [k,v] of [["existingGrant",false],["permissionsChanged",true],["globalInputPosted",true],["keyPosted",true],["eventObjectsQualified",false],["windowListDecodable",false],["foreign",0]])assert.equal(exactJxaProof({...host,[k]:v},"host-preflight"),false);
  const {eventObjectsQualified,windowListDecodable,...base}=host;
  const own={...base,pid:123,windowID:100,operation:"read-only exact owner preflight"};
  assert.equal(exactJxaProof(own,"owner-preflight",123,0),true);
  assert.equal(exactJxaProof(own,"owner-preflight",124,0),false);
  assert.equal(exactJxaProof(own,"owner-preflight",123,100),false);
  assert.equal(exactJxaProof(own,"global-tab",123,100),false);
});
test("exact held process, window and fixed native key; no extra dispatch",()=>{
  const base={pid:123,windowID:100,existingGrant:true,globalInputPosted:false,permissionsChanged:false,keyPosted:true};
  const tab={...base,operation:"fixed native worktree Tab",keys:["Tab"]};
  const down={...base,operation:"fixed native worktree ArrowDown",keys:["Down"]};
  assert.equal(exactJxaProof(tab,"global-tab",123,100),true);
  assert.equal(exactJxaProof(down,"global-down",123,100),true);
  for(const [k,v] of [["windowID",101],["pid",124],["keyPosted",false],["keys",["Down","Enter"]],["existingGrant",false],["globalInputPosted",true],["permissionsChanged",true]])assert.equal(exactJxaProof({...tab,[k]:v},"global-tab",123,100),false);
  assert.equal(exactJxaProof(tab,"global-down",123,100),false);
  assert.equal(exactJxaProof(tab,"global-tab",123,0),false);
  assert.deepEqual([0,1,2,3,4].map(n=>nextJxaMode(n,"global-tab")),[true,true,true,false,false]);
  assert.deepEqual([0,1,2,3,4].map(n=>nextJxaMode(n,"global-down")),[false,false,false,true,false]);
  assert.equal(nextJxaMode(3,"global-sort"),false);
});

test("exact actual JXA source has strict native termination getter and read-only bridge preflight",()=>{
  const script=readFileSync(new URL("../test/e2e/native/macos-jxa-sort.js",import.meta.url),"utf8");
  const called={created:0,flags:0,windows:0,posts:0};
  const ptr={isNil:()=>false};
  const api={CGWindowListCopyWindowInfo:()=>{called.windows++;return ptr;},
    CGEventCreateKeyboardEvent:()=>{called.created++;return ptr;},
    CGEventSetFlags:()=>{called.flags++;},
    CGEventPostToPid:()=>{called.posts++;}};
  const sandbox={ObjC:{import(){},deepUnwrap:()=>[]},$:api};
  runInNewContext(script,sandbox);
  const live=sandbox.exactLiveApplication;
  assert.equal(live({isNil:()=>false,isTerminated:false}),true);
  for(const bad of [null,{}, {isNil:()=>false}, {isNil:()=>false,isTerminated:true},
    {isNil:()=>false,isTerminated:0},{isNil:()=>true,isTerminated:false},
    {isNil:()=>undefined,isTerminated:false},{isNil:()=>false,terminated:false}])
    assert.equal(live(bad),false);
  const proof=sandbox.preflightRepresentations();
  assert.equal(proof.eventObjectsQualified,true);
  assert.equal(proof.windowListDecodable,true);
  assert.deepEqual(called,{created:4,flags:4,windows:1,posts:0});
  api.CGEventCreateKeyboardEvent=()=>null;
  assert.throws(()=>sandbox.preflightRepresentations(),/cannot create fixed key pair/);
  assert.equal(called.posts,0);
});
