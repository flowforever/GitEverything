import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const WORKER_REF = "refs/heads/experiment/plugin-refactor-worker-candidate-linux-macos";
export const CROSS_REF = "refs/heads/experiment/plugin-refactor-worker-candidate-mac-arm-cross";
export const CROSS_TARGET = "aarch64-apple-darwin";
export const CROSS_HOST = "x86_64-apple-darwin";
export const CROSS_GATE = "mac-arm-cross-zero-step-52471913220";
export const WORKER_WORKFLOW = ".github/workflows/push-preview.yml";
export const REF = WORKER_REF;
export const NAME = "GitEverything Refactor Preview V5";
export const ID = "io.github.flowforever.giteverything.refactor-preview-v5";
export const BIN = "giteverything-refactor-preview-v5";

const conflicting = [
  "GITDESKTOP_FORK_STABLE", "VITE_GITDESKTOP_FORK_STABLE",
  "VITE_GITDESKTOP_PREVIEW_UPDATES", "GITDESKTOP_PREVIEW_SIGNING_CHANNEL",
  "GITDESKTOP_PREVIEW_UPDATER_PUBKEY", "GITDESKTOP_PREVIEW_STAGING_ENDPOINT",
  "TAURI_SIGNING_PRIVATE_KEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
  "APPLE_CERTIFICATE", "APPLE_SIGNING_IDENTITY", "APPLE_API_KEY",
];
export function crossRoute(env) {
  if (env.GE_PREVIEW_WORKER_CROSS_TARGET===undefined) {
    assert.equal(env.GE_V5_CROSS_GATE,undefined);
    assert.notEqual(env.GITHUB_REF,CROSS_REF);
    return false;
  }
  assert.equal(env.GE_PREVIEW_WORKER_CROSS_TARGET,CROSS_TARGET);
  assert.equal(env.GE_V5_CROSS_GATE,CROSS_GATE);
  assert.equal(env.GITHUB_REF,CROSS_REF);
  assert.equal(env.GITHUB_WORKFLOW_REF,`flowforever/GitEverything/${WORKER_WORKFLOW}@${CROSS_REF}`);
  assert.equal(env.RUNNER_OS,"macOS");assert.equal(env.RUNNER_ARCH,"X64");
  assert.equal(env.GE_PREVIEW_WORKER_NATIVE_TARGET,undefined);
  return true;
}
export function assertScope(env) {
  assert.equal(env.GITHUB_REPOSITORY, "flowforever/GitEverything");
  assert.equal(env.GITHUB_REPOSITORY_ID, "1460836179");
  assert.equal(env.GITHUB_ACTIONS, "true");
  assert.equal(env.RUNNER_ENVIRONMENT, "github-hosted");
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.GE_PREVIEW_WORKER_CANDIDATE,"1");
  const ref=crossRoute(env)?CROSS_REF:WORKER_REF;
  assert.equal(env.GITHUB_REF,ref);
  assert.equal(env.GITHUB_WORKFLOW_REF,`flowforever/GitEverything/${WORKER_WORKFLOW}@${ref}`);
  assert.equal(env.GE_EXPECTED_SOURCE_SHA,env.GITHUB_SHA);
  assert.match(env.GE_EXPECTED_SOURCE_TREE??"",/^[0-9a-f]{40}$/);
  assert.equal(env.GE_V5_SOURCE_GATE,"partial-linux-macos-52462601834");
  assert.equal(env.GE_V5_PLATFORM_SCOPE,"linux-macos-partial");
  assert.ok(["Linux","macOS"].includes(env.RUNNER_OS),"Windows excluded from partial Preview");
  assert.equal(env.GITDESKTOP_REFACTOR_PREVIEW_V4,undefined);
  assert.equal(env.VITE_GITDESKTOP_REFACTOR_PREVIEW_V4,undefined);
  for (const k of ["GITDESKTOP_REFACTOR_PREVIEW_V5","VITE_GITDESKTOP_REFACTOR_PREVIEW_V5"])
    assert.ok(env[k]===undefined || env[k]==="1");
  assert.match(env.GITHUB_SHA ?? "", /^[0-9a-f]{40}$/);
  assert.equal(env.GITHUB_SHA, env.GITHUB_WORKFLOW_SHA);
  assert.ok(env.GITHUB_ENV && env.RUNNER_TEMP && env.GITHUB_OUTPUT);
  for (const key of conflicting) assert.equal(env[key], undefined, `Conflicting preview build variable: ${key}`);
}

export function assertNoHostRegistrationConfig(config) {
  assert.ok(!config.bundle?.macOS?.infoPlist, "Inherited Finder Info.plist is not allowed");
  assert.ok(!config.bundle?.windows?.nsis?.installerHooks && !config.bundle?.windows?.nsis?.template && !config.bundle?.windows?.wix?.template, "Inherited installer registration hook/template is not allowed");
  assert.ok(!config.bundle?.fileAssociations?.length, "Inherited file associations are not allowed");
  assert.ok(!config.plugins?.["deep-link"], "Inherited URL protocol registration is not allowed");
  assert.ok(!config.bundle?.resources || Object.keys(config.bundle.resources).length===0, "Inherited bundle resources are not allowed");
}

export function isolatedConfig(generic, windows, platform) {
  assert.ok(["Linux","macOS"].includes(platform),"Windows excluded from partial Preview");
  assert.ok(Array.isArray(windows) && windows.length > 0);
  assert.equal(generic.bundle.createUpdaterArtifacts, false);
  assert.deepEqual(generic.plugins.updater.endpoints, []);
  assert.match(generic.version, /^\d+\.\d+\.\d+$/);
  return {
    productName: NAME, identifier: ID, mainBinaryName: BIN,
    version: generic.version,
    app: { windows: windows.map((window) => ({ ...window, title: NAME })) },
    bundle: {
      createUpdaterArtifacts: false,
      resources: { "../LICENSE": "LICENSE", "../NOTICE": "NOTICE" },
      ...(platform === "macOS" ? { macOS: { bundleVersion: generic.version, signingIdentity: "-" } } : {}),
      ...(platform === "Windows" ? { windows: { nsis: { installMode: "currentUser" } } } : {}),
    },
    plugins: { updater: { endpoints: [], pubkey: "", requireSignedVersion: true } },
  };
}

function prepare(env) {
  assertScope(env);
  const current = spawnSync("git", ["rev-parse", "HEAD"], {encoding:"utf8"});
  assert.equal(current.status, 0); assert.equal(current.stdout.trim(), env.GITHUB_SHA);
  if(env.GE_PREVIEW_WORKER_CANDIDATE==="1"){
    const tree=spawnSync("git",["rev-parse","HEAD^{tree}"],{encoding:"utf8"});
    assert.equal(tree.status,0);assert.equal(tree.stdout.trim(),env.GE_EXPECTED_SOURCE_TREE);
  }
  const diff = spawnSync("git", ["diff", "--name-only", "HEAD"], {encoding:"utf8"});
  assert.equal(diff.status,0); assert.equal(diff.stdout.trim(), "");
  const child = spawnSync(process.execPath, [fileURLToPath(new URL("./preview-config.mjs", import.meta.url))], { env, stdio: "inherit" });
  assert.equal(child.status, 0);
  const file = join(env.RUNNER_TEMP, "gitdesktop-preview.json");
  const manifestFile = join(env.RUNNER_TEMP, "gitdesktop-preview-build.json");
  const read = (path) => JSON.parse(readFileSync(path, "utf8"));
  const base = read(new URL("../../src-tauri/tauri.conf.json", import.meta.url));
  assertNoHostRegistrationConfig(base);
  const suffix = {macOS:"macos",Windows:"windows",Linux:"linux"}[env.RUNNER_OS];
  const platformConfig = new URL(`../../src-tauri/tauri.${suffix}.conf.json`, import.meta.url);
  const override = existsSync(platformConfig) ? read(platformConfig) : {};
  assertNoHostRegistrationConfig(override);
  assert.ok(!existsSync(new URL("../../src-tauri/Info.plist", import.meta.url)), "Implicit Finder Info.plist is not allowed");
  const config = isolatedConfig(read(file), override.app?.windows ?? base.app.windows, env.RUNNER_OS);
  writeFileSync(file, JSON.stringify(config, null, 2)+"\n");
  writeFileSync(manifestFile, JSON.stringify({ ...read(manifestFile), channel:"refactor-preview", identifier:ID, productName:NAME, binary:BIN, updaterEnabled:false, externalRegistrationsEnabled:false, signing: env.RUNNER_OS === "macOS" ? "ad-hoc-not-notarized" : "unsigned", stableRelease:false, previewGeneration:5, sourceCiRun:52462601834,fullSourceGate:false,platformScope:"linux-macos-partial",excludedPlatforms:["windows"],armRuntimeVerified:false,physicalCoexistenceVerified:false, ...(crossRoute(env)?{buildHost:CROSS_HOST,packageTarget:CROSS_TARGET,crossCompiled:true}:{}) },null,2)+"\n");
  appendFileSync(env.GITHUB_ENV, "GITDESKTOP_REFACTOR_PREVIEW=1\nVITE_GITDESKTOP_REFACTOR_PREVIEW=1\nGITDESKTOP_REFACTOR_PREVIEW_V5=1\nVITE_GITDESKTOP_REFACTOR_PREVIEW_V5=1\nVITE_POSTHOG_KEY=\nVITE_POSTHOG_HOST=\n");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) prepare(process.env);
