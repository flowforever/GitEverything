// Exact hosted private Mac clone-only continuation. No picker, no build, no
// external repository/provider contact. Never count as whole GE-REP-001.
import assert from "node:assert/strict";
import {lstatSync,realpathSync,readFileSync,readdirSync} from "node:fs";
import path from "node:path";
import {assertNativeCloneIsolation} from "./e2e-native-clone.mjs";

export function assertMacRepoRuntime(env=process.env,platform=process.platform,scenario="desktop-repo-clone-macos",phase="seeded") {
 assert.ok((scenario==="desktop-repo-clone-macos"&&phase==="seeded")||(scenario==="desktop-repo-ingress-macos"&&phase==="fresh"));
 assert.equal(platform,"darwin");assert.equal(env.GITHUB_ACTIONS,"true");
 assert.equal(env.RUNNER_ENVIRONMENT,"github-hosted");assert.equal(env.RUNNER_OS,"macOS");
 assert.equal(env.GITHUB_REPOSITORY,"flowforever/GitEverything");
 assert.equal(env.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");
 assert.equal(env.GITHUB_EVENT_NAME,"workflow_dispatch");
 assert.equal(env.GE_FROZEN_DESKTOP_RUNTIME,"1");
 assert.equal(env.GE_FROZEN_DESKTOP_SCENARIO,scenario);
 assert.equal(env.GE_NATIVE_DESKTOP_GIT_SCENARIO,scenario);
 const root=assertNativeCloneIsolation(env);
 assert.equal(root,env.GE_NATIVE_DIR);assert.equal(path.dirname(root),realpathSync(env.RUNNER_TEMP));
 assert.match(path.basename(root),/^ge-native-mac\.[A-Za-z0-9]{6}$/);
 for(const [key,relative] of [["GE_NATIVE_BIN","gitdesktop"],["GE_NATIVE_REPO","home/FixtureCheckout"],["GE_NATIVE_PROFILE","profile"],["HOME","home"],["GLAB_CONFIG_DIR","glab-config"]]) {
  const p=path.join(root,relative);
  assert.equal(env[key],p);assert.equal(realpathSync(p),p);assert.ok(!lstatSync(p).isSymbolicLink());
 }
 assert.equal(env.CFFIXED_USER_HOME,env.HOME);assert.equal(env.GIT_CONFIG_GLOBAL,"/dev/null");
 assert.equal(env.GIT_CONFIG_NOSYSTEM,"1");assert.equal(env.GIT_TERMINAL_PROMPT,"0");
 assert.equal(env.GCM_INTERACTIVE,"never");assert.equal(env.GH_PROMPT_DISABLED,"1");
 assert.deepEqual(readdirSync(env.GLAB_CONFIG_DIR),[]);
 assert.equal(env.HTTP_PROXY,"http://127.0.0.1:1");assert.equal(env.HTTPS_PROXY,env.HTTP_PROXY);
 assert.equal(env.ALL_PROXY,env.HTTP_PROXY);assert.equal(env.NO_PROXY,"127.0.0.1,localhost");
 for(const key of ["GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES","GIT_CONFIG","GIT_CONFIG_PARAMETERS","GIT_CONFIG_COUNT","GH_DEBUG","GH_REPO","GITLAB_HOST","GL_HOST","GITLAB_ACCESS_TOKEN","GLAB_ACCESS_TOKEN","GITHUB_PAT"]) assert.ok(!env[key],key);
 assert.match(env.GE_NATIVE_PID,/^[1-9][0-9]*$/);
 const proof=JSON.parse(readFileSync(path.join(env.GE_E2E_OUTPUT_DIR,"runtime-identity-"+phase+".json"),"utf8"));
 assert.equal(proof.pid,Number(env.GE_NATIVE_PID));assert.equal(proof.listener,"127.0.0.1:4444");
 assert.equal(proof.sha256,"363ac82c61cd18391d78126a4ca773cfb1eea8ed397bb25a391906a9a0770497");
 return root;
}

export const assertMacCloneLane=(env=process.env,platform=process.platform)=>assertMacRepoRuntime(env,platform);
