import assert from "node:assert/strict";
import {test} from "node:test";
import {assertMacCloneLane} from "./e2e-native-macos-clone-scope.mjs";

test("Mac clone-only exact hosted scenario refuses non-Mac, wrong branch, release or uninstrumented scope before reading fixture",()=>{
 const fixed={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",RUNNER_OS:"macOS",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REF:"refs/heads/test/e2e-native-functional-frozen",GITHUB_EVENT_NAME:"workflow_dispatch",GE_FROZEN_DESKTOP_RUNTIME:"1",GE_FROZEN_DESKTOP_SCENARIO:"desktop-repo-clone-macos",GE_NATIVE_DESKTOP_GIT_SCENARIO:"desktop-repo-clone-macos"};
 for(const bad of [{GITHUB_ACTIONS:"false"},{RUNNER_ENVIRONMENT:"self-hosted"},{RUNNER_OS:"Windows"},{GITHUB_REPOSITORY:"example/foreign"},{GITHUB_REF:"refs/heads/master"},{GITHUB_EVENT_NAME:"push"},{GE_FROZEN_DESKTOP_RUNTIME:"0"},{GE_FROZEN_DESKTOP_SCENARIO:"desktop-picker-clone"},{GE_NATIVE_DESKTOP_GIT_SCENARIO:"core"}])assert.throws(()=>assertMacCloneLane({...fixed,...bad},"darwin"));
 assert.throws(()=>assertMacCloneLane(fixed,"linux"));
});
