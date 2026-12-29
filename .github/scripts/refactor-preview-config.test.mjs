import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { REF, CROSS_REF, CROSS_TARGET, CROSS_GATE, NAME, ID, BIN, assertScope, assertNoHostRegistrationConfig, isolatedConfig } from "./refactor-preview-config.mjs";
const read=(path)=>readFileSync(new URL(`../../${path}`,import.meta.url),"utf8");
const sha="a".repeat(40);
const good={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:REF,GITHUB_WORKFLOW_REF:`flowforever/GitEverything/.github/workflows/push-preview.yml@${REF}`,GITHUB_SHA:sha,GITHUB_WORKFLOW_SHA:sha,GE_PREVIEW_WORKER_CANDIDATE:"1",GE_EXPECTED_SOURCE_SHA:sha,GE_EXPECTED_SOURCE_TREE:"c".repeat(40),GE_V5_SOURCE_GATE:"partial-linux-macos-52462601834",GE_V5_PLATFORM_SCOPE:"linux-macos-partial",RUNNER_OS:"macOS",GITHUB_ENV:"env",RUNNER_TEMP:"temp",GITHUB_OUTPUT:"out"};
test("exact manual preview identity; no stable event or credential flags",()=>{
  assert.doesNotThrow(()=>assertScope(good));
  for(const mismatch of [{GITHUB_REF:"refs/heads/master"},{GITHUB_EVENT_NAME:"push"},{GITHUB_WORKFLOW_SHA:"b".repeat(40)},{GITHUB_REPOSITORY_ID:"1"},{RUNNER_ENVIRONMENT:"self-hosted"},{GITDESKTOP_FORK_STABLE:"1"},{GITDESKTOP_FORK_STABLE:""},{VITE_GITDESKTOP_PREVIEW_UPDATES:"1"},{TAURI_SIGNING_PRIVATE_KEY:"fixture"},{GITDESKTOP_PREVIEW_SIGNING_CHANNEL:"production"},{GE_V5_SOURCE_GATE:"0"},{RUNNER_OS:"Windows"},{GE_V5_PLATFORM_SCOPE:"full"},{GITDESKTOP_REFACTOR_PREVIEW_V4:"1"},{GITDESKTOP_REFACTOR_PREVIEW_V5:"0"}])assert.throws(()=>assertScope({...good,...mismatch}));
});
test("two isolated platform installer overlays, no updater endpoints/keys or stable registration templates",()=>{
  const generic={version:"8.0.1",bundle:{createUpdaterArtifacts:false},plugins:{updater:{endpoints:[]}}};
  for(const platform of ["Linux","macOS"]){
    const windows=JSON.parse(read(platform==="macOS"?"src-tauri/tauri.macos.conf.json":"src-tauri/tauri.conf.json")).app.windows;
    const config=isolatedConfig(generic,windows,platform);
    assert.equal(config.productName,NAME);assert.equal(config.identifier,ID);assert.equal(config.mainBinaryName,BIN);
    assert.deepEqual(config.app.windows,windows.map(w=>({...w,title:NAME})));
    assert.deepEqual(config.plugins.updater,{endpoints:[],pubkey:"",requireSignedVersion:true});assert.equal(config.bundle.createUpdaterArtifacts,false);
    assert.ok(!config.bundle.macOS?.infoPlist&&!config.bundle.windows?.nsis?.installerHooks);
    if(platform==="macOS")assert.equal(config.bundle.macOS.signingIdentity,"-");

  }
  assert.throws(()=>isolatedConfig({...generic,bundle:{createUpdaterArtifacts:true}},[{}],"Windows"));
  assert.throws(()=>isolatedConfig({...generic,plugins:{updater:{endpoints:["https://example.test/stable"]}}},[{}],"Linux"));
});
test("build flags align Rust and frontend identities, reject accidental mixed Tauri profile",()=>{
  const rust=read("src-tauri/src/app_identity.rs");assert.ok(rust.includes(ID));assert.match(rust,/if REFACTOR_PREVIEW\s*\{\s*REFACTOR_PREVIEW_IDENTIFIER/);
  assert.match(read("src-tauri/build.rs"),/GITDESKTOP_REFACTOR_PREVIEW[\s\S]*Preview cannot use stable identity/);
  assert.match(read("src-tauri/src/lib.rs"),/app_identity::preview_bundle_matches\(&context.config_mut\(\).identifier\)/);
  assert.match(read("src-tauri/src/lib.rs"),/if !app_identity::REFACTOR_PREVIEW \{\s*app.handle\(\).plugin\(tauri_plugin_updater/);
  assert.ok(read("src/lib/app-display-name.ts").includes(NAME));assert.match(rust,/REFACTOR_PREVIEW_V4_IDENTIFIER/); assert.match(read("src-tauri/build.rs"),/GITDESKTOP_REFACTOR_PREVIEW_V5/);
});
test("shared host registrations blocked before side effects, no inherited profile overrides",()=>{
  for(const [file,fn] of [["agent_progress","agent_progress_configure"],["mcp","mcp_json_write"],["mcp","mcp_global_install"],["mcp","mcp_global_remove"],["path_launcher","path_launcher_install"],["path_launcher","path_launcher_remove"]]){
    assert.match(read(`src-tauri/src/${file}.rs`),new RegExp(`fn ${fn}\\([^]*?\\{\\s*crate::app_identity::require_external_registration\\(\\)\\?;`));
  }
  assert.match(read("src-tauri/src/browser_integration.rs"),/fn main_only[^]*?REFACTOR_PREVIEW/);
  assert.match(read("src-tauri/src/browser_integration.rs"),/fn run_native_host[^]*?REFACTOR_PREVIEW/);
  assert.match(read("src-tauri/src/shell_open.rs"),/fn open_from_args[^]*?REFACTOR_PREVIEW/);
  assert.match(read("src-tauri/src/shell_open.rs"),/fn register_finder_service[^]*?REFACTOR_PREVIEW/);
  assert.match(read("src-tauri/src/mcp_launcher.rs"),/managed_bin_dir\(\)[^]*?REFACTOR_PREVIEW/);
  for(const file of ["app_store","oplog","review_notes"])assert.match(read(`src-tauri/src/${file}.rs`),/if crate::app_identity::REFACTOR_PREVIEW \{ None \} else/);
});
test("existing preview workflow dispatch uses distinct direct artifact, read-only permissions",()=>{
  const workflow=read(".github/workflows/push-preview.yml");assert.match(workflow,/permissions:\s*contents: read/);assert.ok(workflow.includes(CROSS_REF));assert.match(workflow,/refactor-preview-config.mjs/);assert.match(workflow,/refactor-preview-artifact.mjs/);assert.match(workflow,/GitEverything-Refactor-Preview/);assert.doesNotMatch(workflow,/gh release|secrets\.|contents: write/);
});

test("reject accidental inherited OS installer hooks, resources or host associations",()=>{
  for (const config of [{bundle:{macOS:{infoPlist:"native/FinderInfo.plist"}}},{bundle:{windows:{nsis:{installerHooks:"windows/folder-menu.nsh"}}}},{bundle:{windows:{nsis:{template:"installer.nsi"}}}},{bundle:{fileAssociations:[{}]}},{bundle:{resources:{"evil":"shared"}}},{plugins:{"deep-link":{desktop:{schemes:["stable"]}}}}]) assert.throws(()=>assertNoHostRegistrationConfig(config));
  for (const file of ["src-tauri/tauri.conf.json","src-tauri/tauri.macos.conf.json"]) assert.doesNotThrow(()=>assertNoHostRegistrationConfig(JSON.parse(read(file))));
});
test("preview automatic startup/listing housekeeping cannot mutate shared worktree registry or shell profiles",()=>{
  const app=read("src-tauri/src/lib.rs");
  for (const call of ["sweep_review_worktree_husks","sweep_stale_persistent_review_worktrees","prime_shell_path"]) assert.match(app,new RegExp(`if !app_identity::REFACTOR_PREVIEW \\{[^}]*?${call}\\(`));
  assert.match(read("src-tauri/src/git/worktree.rs"),/fn prune_worktrees_if_free[^]*?REFACTOR_PREVIEW \{ return false; \}/);
  assert.match(read("src-tauri/src/git/ops.rs"),/fn git_cleanup_orphaned_resolve_worktrees[^]*?REFACTOR_PREVIEW \{ return Ok\(\(\)\); \}/);
  assert.match(read("src/features/sessions/store.ts"),/if \(!isRefactorPreview\)\s*await pruneWorktrees/);
  assert.match(read(".github/workflows/push-preview.yml"),/candidate_only == true/);
});
test("Worker Preview manual branch exact source, no stable or generic fallback",()=>{
  const ref="refs/heads/experiment/plugin-refactor-worker-candidate-linux-macos";
  const expected={...good,GITHUB_REF:ref,GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/push-preview.yml@"+ref,GE_PREVIEW_WORKER_CANDIDATE:"1",GE_EXPECTED_SOURCE_SHA:sha,GE_EXPECTED_SOURCE_TREE:"c".repeat(40)};
  assert.doesNotThrow(()=>assertScope(expected));
  for(const patch of [{GE_PREVIEW_WORKER_CANDIDATE:"0"},{GE_EXPECTED_SOURCE_SHA:"b".repeat(40)},{GE_EXPECTED_SOURCE_TREE:"foreign"},{GITHUB_REF:"refs/heads/experiment/plugin-refactor-preview"},{GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/refactor-worker-preview-candidate.yml@"+ref},{GITHUB_EVENT_NAME:"push"},{TAURI_SIGNING_PRIVATE_KEY:"fixture"}])assert.throws(()=>assertScope({...expected,...patch}));
  const workflow=read(".github/workflows/push-preview.yml");
  assert.match(workflow,/workflow_dispatch:/);assert.ok(workflow.includes(CROSS_REF));
  assert.doesNotMatch(workflow,/gh release|secrets\.|contents: write|universal-apple-darwin|^  push:/m);
  assert.equal((workflow.match(/preview_worker_package.py stage/g)||[]).length,1);
  assert.equal((workflow.match(/pnpm tauri build/g)||[]).length,1);
  assert.doesNotMatch(workflow,/musl-tools|unknown-linux-musl/);assert.match(workflow,/needs: \[source-gate\]/);assert.match(workflow,/source_gate == 'partial-linux-macos-52462601834'/);
  assert.match(read("plugin-host/ci/preview_worker_resources.py"),/dynamic fallback refused/);
});

test("partial platform source package never claims Windows/physical coexistence and copies only isolated fixtures",()=>{
 const workflow=read(".github/workflows/push-preview.yml"),artifact=read(".github/scripts/refactor-preview-artifact.mjs");
 assert.equal((workflow.match(/            target:/g)||[]).length,1);assert.doesNotMatch(workflow,/runner: windows-|runner: ubuntu-|runner: macos-26\s*$/m);assert.match(workflow,/runner: macos-26-intel/);assert.match(workflow,/target: aarch64-apple-darwin/);
 assert.match(artifact,/actualNativeFilePlacement:true/);assert.match(artifact,/physicalCoexistenceVerified:false/);
 assert.match(artifact,/systemInstallNotTested:true/);assert.match(artifact,/actualAppLaunch:false/);
 assert.match(artifact,/dpkg-deb",\["-x"/);assert.match(artifact,/\/usr\/bin\/ditto/);assert.match(artifact,/copyFileSync\(installer,dest\)/);
 assert.doesNotMatch(artifact,/run\("open"|run\("sudo"|dpkg -i/);
});

test("exact Intel ARM cross gate excludes wrong host, native route and signing",()=>{
 const e={...good,GITHUB_REF:CROSS_REF,GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/push-preview.yml@"+CROSS_REF,RUNNER_ARCH:"X64",GE_PREVIEW_WORKER_CROSS_TARGET:CROSS_TARGET,GE_V5_CROSS_GATE:CROSS_GATE};
 assert.doesNotThrow(()=>assertScope(e));
 for(const patch of [{RUNNER_ARCH:"ARM64"},{RUNNER_OS:"Linux"},{GITHUB_REF:REF},{GE_V5_CROSS_GATE:"other"},{GE_PREVIEW_WORKER_NATIVE_TARGET:CROSS_TARGET},{GE_PREVIEW_WORKER_CROSS_TARGET:undefined},{APPLE_SIGNING_IDENTITY:"fixture"}])assert.throws(()=>assertScope({...e,...patch}));
});
