import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {existsSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {isolatedConfig,assertNoHostRegistrationConfig} from "./refactor-preview-config.mjs";

export const REF="refs/heads/experiment/plugin-refactor-preview-v4";
export const NAME="GitEverything Refactor Preview V4";
export const ID="io.github.flowforever.giteverything.refactor-preview-v4";
export const BIN="giteverything-refactor-preview-v4";
export const PREPARED_BASE_SOURCE="f1924b2b5791e9cf7c0064bea6fa8fa010a58808";
export const PREPARED_BASE_TREE="d6811420e199678d83cc76e1ac71d473010c33ad";
const DENIED_ENV=[
 "GITDESKTOP_FORK_STABLE","VITE_GITDESKTOP_FORK_STABLE","GITDESKTOP_REFACTOR_PREVIEW","VITE_GITDESKTOP_REFACTOR_PREVIEW",
 "GITDESKTOP_REFACTOR_PREVIEW_V4","VITE_GITDESKTOP_REFACTOR_PREVIEW_V4","VITE_GITDESKTOP_PREVIEW_UPDATES","GITDESKTOP_PREVIEW_SIGNING_CHANNEL",
 "GITDESKTOP_PREVIEW_UPDATER_PUBKEY","GITDESKTOP_PREVIEW_STAGING_ENDPOINT","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
 "APPLE_CERTIFICATE","APPLE_CERTIFICATE_PASSWORD","APPLE_SIGNING_IDENTITY","APPLE_API_KEY","APPLE_API_KEY_PATH","APPLE_API_ISSUER",
 "APPLE_ID","APPLE_PASSWORD","APPLE_TEAM_ID","TAURI_CONFIG","CARGO_FEATURE_NATIVE_COMPANION_FIXTURE","GE_FIXTURE_PEER_SHA256",
 "VITE_POSTHOG_KEY","VITE_POSTHOG_HOST",
];
export function assertScope(env){
 for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:REF,GITHUB_WORKFLOW_REF:`flowforever/GitEverything/.github/workflows/push-preview.yml@${REF}`,RUNNER_OS:"macOS",RUNNER_ARCH:"X64"}))assert.equal(env[k],v,k);
 assert.match(env.GITHUB_SHA??"",/^[0-9a-f]{40}$/);assert.equal(env.GITHUB_SHA,env.GITHUB_WORKFLOW_SHA);
 assert.ok(env.GITHUB_ENV&&env.GITHUB_OUTPUT&&env.RUNNER_TEMP);
 for(const k of DENIED_ENV)assert.equal(env[k],undefined,k);
}
export function configV4(generic,windows){
 assert.match(generic.version, /^4\.\d+\.\d+$/);
 const c=isolatedConfig(generic,windows,"macOS");
 return {...c,productName:NAME,identifier:ID,mainBinaryName:BIN,app:{windows:c.app.windows.map(w=>({...w,title:NAME}))}};
}
// No build authority yet. These are exact prepared source paths. A later
// reviewed promotion must pin the final source tree, workflow and producer
// receipt and deliberately wire a manual branch; this source cannot dispatch.
export const PREPARED_SOURCE_PATHS=Object.freeze([
 ".github/scripts/refactor-preview-config.test.mjs",
 ".github/scripts/refactor-preview-v4-config.mjs",
 ".github/scripts/refactor-preview-v4-config.test.mjs",
 ".github/scripts/refactor-preview-v4-samples.py",
 ".github/scripts/refactor-preview-v4-samples.test.py",
 "docs/preview/refactor-preview-v4.md",
 "src-tauri/build.rs","src-tauri/src/app_identity.rs","src-tauri/src/lib.rs","src-tauri/src/tray.rs","src/lib/app-display-name.ts",
]);
export function verifyPreparedSource(cwd=process.cwd()){
 const git=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
 assert.equal(git("rev-parse",PREPARED_BASE_SOURCE+"^{tree}"),PREPARED_BASE_TREE);
 assert.equal(git("rev-list","--parents","-n","1","HEAD").split(" ")[1],PREPARED_BASE_SOURCE);
 assert.equal(git("rev-list","--parents","-n","1","HEAD").split(" ").length,2);
 assert.equal(git("status","--porcelain","--untracked-files=no"),"");
 const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PREPARED_BASE_SOURCE,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean).sort();
 assert.deepEqual(paths,[...PREPARED_SOURCE_PATHS].sort());
 return {source:git("rev-parse","HEAD"),tree:git("rev-parse","HEAD^{tree}"),preparedBaseSource:PREPARED_BASE_SOURCE,preparedBaseTree:PREPARED_BASE_TREE,hostedGateVerified:false,
   paths:paths.map(path=>({path,blob:git("rev-parse",`HEAD:${path}`)})),stableRelease:false,packageBuildAuthorized:false,workerBundled:false,actualProviderVerified:false};
}
export function prepareConfigDraft(generic){
 const read=p=>JSON.parse(readFileSync(new URL("../../"+p,import.meta.url),"utf8"));
 const base=read("src-tauri/tauri.conf.json"),mac=read("src-tauri/tauri.macos.conf.json");
 assertNoHostRegistrationConfig(base);assertNoHostRegistrationConfig(mac);
 assert.ok(!existsSync(new URL("../../src-tauri/Info.plist",import.meta.url)));
 return configV4(generic,mac.app.windows);
}
// Only emit a reviewed local source receipt; no config writes or build.
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 if(process.argv.length!==3||process.argv[2]!=="--source-receipt")throw Error("prepare-only");
 console.log(JSON.stringify(verifyPreparedSource(),null,2));
}
