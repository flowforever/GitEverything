import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {REF,NAME,ID,BIN,assertScope,configV4,prepareConfigDraft,PREPARED_BASE_SOURCE,PREPARED_BASE_TREE} from "./refactor-preview-v4-config.mjs";
import {ID as OLD,NAME as OLD_NAME,BIN as OLD_BIN} from "./refactor-preview-config.mjs";
const sha="a".repeat(40),read=p=>readFileSync(new URL(`../../${p}`,import.meta.url),"utf8");
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:REF,GITHUB_WORKFLOW_REF:`flowforever/GitEverything/.github/workflows/push-preview.yml@${REF}`,GITHUB_SHA:sha,GITHUB_WORKFLOW_SHA:sha,GITHUB_ENV:"env",GITHUB_OUTPUT:"out",RUNNER_TEMP:"tmp",RUNNER_OS:"macOS",RUNNER_ARCH:"X64"};
test("exact manually scoped Intel cross-ARM preview; no stable/V3/credentials",()=>{
 assert.doesNotThrow(()=>assertScope(env));
 for(const patch of [{GITHUB_REF:"refs/heads/master"},{GITHUB_REF:"refs/heads/experiment/plugin-refactor-preview"},{GITHUB_EVENT_NAME:"push"},{RUNNER_OS:"Linux"},{RUNNER_ARCH:"ARM64"},{GITHUB_WORKFLOW_SHA:"b".repeat(40)},{GITDESKTOP_FORK_STABLE:"1"},{GITDESKTOP_REFACTOR_PREVIEW:"1"},{GITDESKTOP_REFACTOR_PREVIEW_V4:"1"},{TAURI_SIGNING_PRIVATE_KEY:"fixture"},{TAURI_CONFIG:"{}"},{CARGO_FEATURE_NATIVE_COMPANION_FIXTURE:"1"},{GE_FIXTURE_PEER_SHA256:"fixture"},{VITE_POSTHOG_KEY:"fixture"},{APPLE_API_KEY_PATH:"fixture"}])assert.throws(()=>assertScope({...env,...patch}));
});
test("separate V4 config and no updater/host registration",()=>{
 const generic={version:"4.0.1",bundle:{createUpdaterArtifacts:false},plugins:{updater:{endpoints:[]}}};
 const c=prepareConfigDraft(generic);
 assert.equal(c.identifier,ID);assert.equal(c.productName,NAME);assert.equal(c.mainBinaryName,BIN);
 assert.notEqual(ID,OLD);assert.notEqual(NAME,OLD_NAME);assert.notEqual(BIN,OLD_BIN);assert.notEqual(ID,"io.github.flowforever.gitdesktop");
 assert.deepEqual(c.plugins.updater,{endpoints:[],pubkey:"",requireSignedVersion:true});
 assert.equal(c.bundle.createUpdaterArtifacts,false);assert.equal(c.bundle.macOS.signingIdentity,"-");
 assert.deepEqual(c.bundle.resources,{"../LICENSE":"LICENSE","../NOTICE":"NOTICE"});
 assert.ok(c.app.windows.every(w=>w.title===NAME));
 assert.throws(()=>configV4({...generic,bundle:{createUpdaterArtifacts:true}},[{}]));
 assert.throws(()=>configV4({...generic,version:"3.44.1"},[{}]));
});
test("runtime/frontend/app-owned storage identity, original external registration gates remain",()=>{
 const identity=read("src-tauri/src/app_identity.rs");
 assert.ok(identity.includes(ID)&&identity.includes(OLD));assert.match(identity,/if REFACTOR_PREVIEW \{\s*REFACTOR_PREVIEW_IDENTIFIER/);
 assert.match(identity,/preview_identity_matches\(identifier, REFACTOR_PREVIEW, REFACTOR_PREVIEW_V4\)/);
 assert.match(read("src-tauri/build.rs"),/GITDESKTOP_REFACTOR_PREVIEW_V4[\s\S]*GITDESKTOP_REFACTOR_PREVIEW/);
 assert.ok(read("src/lib/app-display-name.ts").includes(NAME));assert.ok(read("src-tauri/src/tray.rs").includes(NAME));
 assert.match(read("src-tauri/src/lib.rs"),/preview_bundle_matches\(&context.config_mut\(\).identifier\)/);
 assert.match(read("src-tauri/src/secrets.rs"),/APP_IDENTIFIER as SERVICE/);
 assert.match(read("src-tauri/src/extensions/mod.rs"),/app\.path\(\).app_data_dir\(\)/);
 assert.equal(PREPARED_BASE_SOURCE,"f1924b2b5791e9cf7c0064bea6fa8fa010a58808");assert.equal(PREPARED_BASE_TREE,"d6811420e199678d83cc76e1ac71d473010c33ad");
});

test("V4 preparation has no build or worker authority and exact updated product surfaces remain host-owned",()=>{
 const workflow=read(".github/workflows/push-preview.yml");
 assert.ok(workflow.includes("v4-bundle:")); assert.ok(workflow.includes(REF)); // dedicated manual-only job
 const build=read("src-tauri/build.rs");
 assert.match(build,/GITDESKTOP_REFACTOR_PREVIEW_V4[\s\S]*CARGO_FEATURE_NATIVE_COMPANION_FIXTURE[^;]*is_none/);
 const application=read("src-tauri/src/lib.rs");
 const ipc=application.slice(application.indexOf("tauri::generate_handler!["));
 const exposed=[...ipc.matchAll(/extensions::(?:broker|worker_readiness|confinement_probe)::[^,;\n]+(?=,)/g)].map(x=>x[0]);
 const context="extensions::broker::harness_selection::host_context::live_target::";
 assert.deepEqual(exposed,["preview_prepare_companion_context","preview_companion_context_status","preview_revoke_companion_context"].map(x=>context+x));
 assert.match(read("src/features/extensions/HostContextProjection.tsx"),/never retain the/);
 assert.match(read("src/features/extensions/ExtensionsSection.tsx"),/Update replaces only the exact installed snapshot/);
 assert.match(read("src-tauri/src/extensions/mod.rs"),/never starts a/);
});
