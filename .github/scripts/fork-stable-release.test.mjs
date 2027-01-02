import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  automaticNotes, automaticReleaseNotes, compareVersions, configFor, endpoint, identifier, manifestFor, nextAutomaticVersion, nextRelease,
  productName, releasePlan, shipsInApp, stableReleaseNotes, verifyWorkerReceipt, verifyStableConfigScope,
} from "./fork-stable-release.mjs";

const upstream = JSON.parse(readFileSync(new URL("../../src-tauri/tauri.conf.json", import.meta.url)));
const pubkey = Buffer.from("untrusted comment: minisign public key for a synthetic test\n").toString("base64");
const sig = Buffer.from("untrusted comment: signature from synthetic test\n").toString("base64");
const date = "2026-11-20T00:00:00.000Z";
const signatures = { linux: sig, windows: sig, macos: sig };

test("fork releases are strictly monotonic and ignore upstream and preview tags", () => {
  nextRelease("0.15.0", ["v0.15.0", "preview-1.1.1", "preview-channel"]);
  nextRelease("0.15.10", ["fork-v0.15.9"]);
  assert.ok(compareVersions("1.0.0", "0.99.99") > 0);
  for (const version of ["0.14.99", "0.015.0", "v0.15.0", "0.15.0-rc.1", "0.15.0+1"]) {
    assert.throws(() => nextRelease(version, []));
  }
  assert.throws(() => nextRelease("0.15.0", ["fork-v0.15.0"]), /already exists/);
  assert.throws(() => nextRelease("0.15.0", ["fork-v0.16.0"]), /must increase/);
});

test("automatic stable versions carry cumulative releases across legacy and new digits", () => {
  for (const [previous, expected] of [
    ["0.15.117", "1.7.18"], ["1.7.18", "1.7.19"], ["1.7.49", "1.8.0"],
    ["1.9.49", "2.0.0"], ["9999.9.48", "9999.9.49"],
  ]) {
    assert.equal(nextAutomaticVersion(previous), expected);
    assert.ok(compareVersions(expected, previous) > 0);
  }
  for (const previous of ["9999.9.49", "01.7.9", "1.7.9-rc.1", "v1.7.9"]) {
    assert.throws(() => nextAutomaticVersion(previous));
  }
});

test("fork overlay never uses the upstream identity or signing key", () => {
  const mac = configFor("0.15.0", pubkey, "macos");
  assert.equal(mac.identifier, identifier);
  assert.notEqual(identifier, upstream.identifier);
  assert.equal(mac.version, "0.15.0");
  assert.equal(mac.mainBinaryName, "gitdesktop-flowforever");
  assert.equal(mac.bundle.createUpdaterArtifacts, false);
  assert.equal(mac.bundle.macOS.signingIdentity, "-");
  assert.equal(mac.app.windows[0].titleBarStyle, "Overlay");
  assert.equal(mac.app.windows[0].hiddenTitle, true);
  assert.equal(configFor("0.15.0", pubkey, "windows").app.windows[0].titleBarStyle, undefined);
  assert.deepEqual(mac.plugins.updater, { pubkey, endpoints: [endpoint], requireSignedVersion: true });
  assert.equal(configFor("0.15.0", pubkey, "windows").bundle.createUpdaterArtifacts, true);
  assert.throws(() => configFor("0.15.0", upstream.plugins.updater.pubkey, "macos"), /upstream/);
  assert.throws(() => configFor("0.15.0", "", "macos"));
  assert.throws(() => configFor("0.15.0", "not-a-key", "macos"));
});

test("stable rebrand preserves identities and the Windows NSIS install name", () => {
  assert.equal(productName, "GitEverything");
  for (const slot of ["macos", "linux", "windows"]) {
    const config = configFor("0.15.1", pubkey, slot);
    assert.equal(config.identifier, "io.github.flowforever.gitdesktop");
    assert.equal(config.mainBinaryName, "gitdesktop-flowforever");
    assert.equal(config.productName, slot === "windows" ? "GitDesktop Flowforever" : "GitEverything");
    assert.ok(config.app.windows.every((window) => window.title === "GitEverything"));
    assert.deepEqual(config.plugins.updater, { pubkey, endpoints: [endpoint], requireSignedVersion: true });
  }
  assert.throws(() => configFor("0.15.1", pubkey, "other"), /Unknown stable release platform/);
});

test("stable installer config includes the repository license and notice on every platform", () => {
  const expected = { "../LICENSE": "LICENSE", "../NOTICE": "NOTICE" };
  for (const slot of ["macos", "linux", "windows"]) {
    assert.deepEqual(configFor("0.15.0", pubkey, slot).bundle.resources, expected);
  }
  for (const source of Object.keys(expected)) {
    const file = new URL(source, new URL("../../src-tauri/", import.meta.url));
    assert.ok(readFileSync(file).length > 0);
  }
});

test("stable menu registration is platform-specific and ships real source files", () => {
  const mac = configFor("0.15.0", pubkey, "macos");
  const windows = configFor("0.15.0", pubkey, "windows");
  const linux = configFor("0.15.0", pubkey, "linux");
  assert.equal(mac.bundle.macOS.infoPlist, "native/FinderInfo.plist");
  assert.equal(windows.bundle.windows.nsis.installerHooks, "windows/folder-menu.nsh");
  assert.equal(mac.bundle.windows, undefined);
  assert.equal(windows.bundle.macOS, undefined);
  assert.equal(linux.bundle.macOS, undefined);
  assert.equal(linux.bundle.windows, undefined);
  const source = new URL("../../src-tauri/", import.meta.url);
  assert.match(readFileSync(new URL(mac.bundle.macOS.infoPlist, source), "utf8"), /NSServices/);
  assert.match(readFileSync(new URL(windows.bundle.windows.nsis.installerHooks, source), "utf8"), /NSIS_HOOK_POSTUNINSTALL/);
});

test("manifest binds every platform to an immutable fork-version tag", () => {
  const manifest = manifestFor("0.15.0", signatures, date);
  assert.equal(Object.keys(manifest.platforms).length, 8);
  assert.ok(manifest.platforms["darwin-aarch64"].url.endsWith("/GitDesktop-Flowforever-macos-universal.dmg"));
  assert.equal(manifest.platforms["darwin-aarch64"].url, manifest.platforms["darwin-x86_64-app"].url);
  for (const value of Object.values(manifest.platforms)) {
    assert.match(value.url, /^https:\/\/github\.com\/flowforever\/GitDesktop\/releases\/download\/fork-v0\.15\.0\//);
    assert.equal(value.signature, sig);
  }
  assert.throws(() => manifestFor("0.15.0", { linux: sig, windows: sig }, date));
  assert.throws(() => manifestFor("0.15.0", { ...signatures, linux: "garbage" }, date));
});

test("publish CLI rejects any run without explicit publication and OS disclosure", () => {
  const script = fileURLToPath(new URL("./fork-stable-release.mjs", import.meta.url));
  for (const [publish, ack] of [["false", "true"], ["true", "false"]]) {
    const result = spawnSync(process.execPath, [script, "publish", "/not-used"], {
      encoding: "utf8",
      env: { ...process.env, FORK_STABLE_AUTOMATIC: "false", FORK_STABLE_PUBLISH: publish, FORK_STABLE_ACCEPT_OS_SIGNING: ack },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /AssertionError/);
    assert.doesNotMatch(result.stderr, /ENOENT/);
  }
});

test("stable config is exact plan scoped and must never receive a signing secret", () => {
  const env = {
    GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",
    GITHUB_REPOSITORY_ID:"1460836179",GITHUB_REPOSITORY_OWNER_ID:"1191872",GITHUB_ACTOR_ID:"1191872",
    GITHUB_REF:"refs/heads/master",GITHUB_EVENT_NAME:"workflow_dispatch",
    GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/fork-stable-release.yml@refs/heads/master",
    GE_STABLE_USER_WORKER_SLOT:"macos",RUNNER_OS:"macOS",FORK_STABLE_SOURCE_TREE:"b".repeat(40),
    FORK_STABLE_WORKFLOW_BLOB:"c".repeat(40),
  };
  const observed={commit:"a".repeat(40),tree:env.FORK_STABLE_SOURCE_TREE,workflow:env.FORK_STABLE_WORKFLOW_BLOB};
  assert.doesNotThrow(()=>verifyStableConfigScope(env,"macos",observed.commit,observed));
  for (const [key,value] of [["GITHUB_ACTOR_ID","2"],["GITHUB_REF","refs/heads/other"],["GE_STABLE_USER_WORKER_SLOT","windows"],
    ["TAURI_SIGNING_PRIVATE_KEY","fixture-forbidden"],["TAURI_SIGNING_PRIVATE_KEY_PASSWORD","fixture-forbidden"]]) {
    assert.throws(()=>verifyStableConfigScope({...env,[key]:value},"macos",observed.commit,observed));
  }
  assert.throws(()=>verifyStableConfigScope(env,"macos",observed.commit,{...observed,tree:"d".repeat(40)}));
  assert.throws(()=>verifyStableConfigScope(env,"macos",observed.commit,{...observed,workflow:"d".repeat(40)}));
});

test("stable release notes must be specific to the version", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "fork-release-notes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "0.15.18.md");
  assert.throws(() => stableReleaseNotes("0.15.18", dir), /Missing release-notes\/0\.15\.18\.md/);
  for (const notes of ["", "# GitEverything 0.15.17\n- Old change", "# GitEverything 0.15.18\n\n## Changes", "# GitEverything 0.15.18\n- " + "x".repeat(12_000)]) {
    writeFileSync(path, notes);
    assert.throws(() => stableReleaseNotes("0.15.18", dir), /change bullet/);
  }
  writeFileSync(path, "# GitEverything 0.15.18\r\n\r\n- Open merge request links in a dedicated Review tab.\r\n");
  const notes = stableReleaseNotes("0.15.18", dir);
  assert.ok(notes.startsWith("# GitEverything 0.15.18\n\n- Open merge request links in a dedicated Review tab."));
  assert.match(notes, /not Apple-notarized/);
  assert.match(notes, /not Authenticode-signed/);
  assert.throws(() => stableReleaseNotes("0.15.19", dir), /Missing release-notes\/0\.15\.19\.md/);
});

test("manual publishing plan refuses missing notes before querying GitHub", (t) => {
  const { cwd, base } = fixture(t);
  const script = fileURLToPath(new URL("./fork-stable-release.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script, "plan"], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GITHUB_REPOSITORY: "flowforever/GitDesktop", GITHUB_REPOSITORY_ID: "1460836179",
      GITHUB_REF: "refs/heads/master",
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_SHA: base,
      FORK_STABLE_AUTOMATIC: "false",
      FORK_STABLE_ACCEPT_OS_SIGNING: "true",
      FORK_STABLE_VERSION: "9999.0.0",
      PUBLISH: "true",
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing release-notes\/9999\.0\.0\.md/);
});

test("manual release plan rejects new out-of-range digits before remote checks", (t) => {
  const { cwd, base } = fixture(t);
  const script = fileURLToPath(new URL("./fork-stable-release.mjs", import.meta.url));
  for (const version of ["1.10.0", "1.7.50", "0.15.118"]) {
    const result = spawnSync(process.execPath, [script, "plan"], {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        GITHUB_REPOSITORY: "flowforever/GitEverything", GITHUB_REPOSITORY_ID: "1460836179",
        GITHUB_REF: "refs/heads/master", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_SHA: base,
        FORK_STABLE_AUTOMATIC: "false", FORK_STABLE_VERSION: version,
      },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /New stable release requires minor/);
  }
});

function fixture(t, initialVersion = "1.7.20") {
  const cwd = mkdtempSync(join(tmpdir(), "stable-release-plan-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, {
    cwd, env: { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid" }, encoding: "utf8",
  }).trim();
  git("init", "-q");
  const commit = (title, files) => {
    for (const [name, body] of Object.entries(files)) {
      const path = join(cwd, name);
      if (body === null) rmSync(path);
      else {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, body);
      }
    }
    git("add", "-A");
    git("commit", "-qm", title);
    return git("rev-parse", "HEAD");
  };
  const tag = `fork-v${initialVersion}`;
  const base = commit("Known stable release", { "src/feature.ts": "old" });
  git("tag", tag);
  return { cwd, git, commit, tag, base };
}

test("product scope excludes tests, documents, docs media and workflow-only edits", () => {
  for (const path of [
    "AGENTS.md", ".github/workflows/fork-stable-release.yml", "user-manual/assets/screenshot.webp",
    "site/public/preview.png", "src/guide.md", "src/test/feature.ts", "src/example.test.tsx",
    "src-tauri/src/fixtures/sample.json", "changelog.d/fixed-label.md", "plugin-host/ci/stable_user_worker_package.py",
    "plugin-host/tests/fixtures/user-mode-host.wat", "plugin-host/README.md",
    "examples/plugins/rust-worktree-status-reference/guest/src/lib.rs", "examples/plugins/rust-worktree-status-reference/sidecar/tests/reference.rs",
    "src-tauri/native/opencode-repo-context-plugin.test.mjs",
  ]) assert.equal(shipsInApp(path), false, path);
  for (const path of ["src/App.tsx", "src-tauri/tauri.conf.json", "src-tauri/src/main.rs", "pnpm-lock.yaml",
    "src/features/action/labels.json", "src-tauri/icons/icon.icns", "plugin-host/src/runtime.rs",
    "plugin-host/wit/user-mode-host/plugin.wit", "plugin-host/Cargo.toml", "plugin-host/Cargo.lock",
    "src-tauri/native/opencode-repo-context-plugin.mjs", "src-tauri/native/opencode-peer.macos.c",
    "examples/plugins/rust-worktree-status-reference/Cargo.lock", "examples/plugins/rust-worktree-status-reference/sidecar/src/linux_confined.rs",
    "examples/plugins/rust-worktree-status-reference/contract/src/lib.rs"]) {
    assert.equal(shipsInApp(path), true, path);
  }
});

test("docs, tests, workflow, and internal-only edits do not consume a version", (t) => {
  const { cwd, tag, commit } = fixture(t);
  const docs = commit("Docs and test change", {
    "README.md": "New description", "src/sample.test.ts": "new test",
    "user-manual/assets/screen.png": "data", ".github/workflows/release.yml": "on: push",
    "changelog.d/changed-docs.md": "- Explain the same feature.",
  });
  assert.equal(releasePlan(tag, docs, cwd).release, false);
  const refactor = commit("Refactor without a user-facing difference", { "src/feature.ts": "same behavior" });
  assert.equal(releasePlan(tag, refactor, cwd).release, false);
});

test("legacy published tag migrates on the next shipped change, not on docs", (t) => {
  const { cwd, tag, commit } = fixture(t, "0.15.117");
  const docs = commit("Update docs", { "README.md": "documentation" });
  assert.equal(releasePlan(tag, docs, cwd).release, false);
  const head = commit("Add feature", {
    "src/feature.ts": "new", "changelog.d/added-feature.md": "- Add feature.",
  });
  const plan = releasePlan(tag, head, cwd);
  assert.equal(plan.version, "1.7.18");
  assert.match(automaticNotes(plan, cwd), /^# GitEverything 1\.7\.18/);
});

test("queue includes earlier pending feature merges and keeps their specific release notes", (t) => {
  const { cwd, tag, git, commit } = fixture(t);
  const one = commit("Add feature (#12)", {
    "src/feature.ts": "new", "changelog.d/added-feature.md": "- Add a feature.\n  It does useful work.\n",
  });
  commit("Improve the manual", { "user-manual/en/index.md": "new instructions" });
  const two = commit("Fix native behavior (#13)", {
    "src-tauri/src/button.rs": "fix", "changelog.d/fixed-button.md": "- Fix the button.",
  });
  const firstPlan = releasePlan(tag, one, cwd);
  const plan = releasePlan(tag, two, cwd);
  assert.equal(plan.version, "1.7.21");
  assert.deepEqual(firstPlan.fragments, ["changelog.d/added-feature.md"]);
  assert.deepEqual(plan.fragments, ["changelog.d/added-feature.md", "changelog.d/fixed-button.md"]);
  assert.equal(automaticNotes(plan, cwd),
    "# GitEverything 1.7.21\n\n## Added\n\n- Add a feature.\n  It does useful work.\n\n## Fixed\n\n- Fix the button.");
  git("tag", "fork-v1.7.21", one);
  const pending = releasePlan("fork-v1.7.21", two, cwd);
  assert.equal(pending.version, "1.7.22");
  assert.deepEqual(pending.fragments, ["changelog.d/fixed-button.md"]);
  git("tag", "fork-v1.7.22", two);
  assert.equal(releasePlan("fork-v1.7.22", two, cwd).release, false);
});

test("reverted code and changelog removal do not publish or appear in a later version", (t) => {
  const { cwd, tag, commit } = fixture(t);
  commit("Temporary feature", { "src/feature.ts": "new", "changelog.d/added-feature.md": "- Add feature." });
  const revoked = commit("Revert feature", { "src/feature.ts": "old", "changelog.d/added-feature.md": null });
  assert.equal(releasePlan(tag, revoked, cwd).release, false);
  const other = commit("Fix another issue", { "src/fix.ts": "new", "changelog.d/fixed-issue.md": "- Fix issue." });
  const plan = releasePlan(tag, other, cwd);
  assert.deepEqual(plan.fragments, ["changelog.d/fixed-issue.md"]);
  assert.doesNotMatch(automaticNotes(plan, cwd), /Add feature/);
});

test("release planner fails closed on an invalid stable base or malformed changelog bullet", (t) => {
  const { cwd, tag, git, commit, base } = fixture(t);
  const head = commit("Feature with invalid changelog", {
    "src/a.ts": "feature", "changelog.d/added-a.md": "Missing Markdown bullet.",
  });
  assert.throws(() => releasePlan("preview-channel", head, cwd), /not fork stable/);
  const plan = releasePlan(tag, head, cwd);
  assert.throws(() => automaticNotes(plan, cwd), /Invalid release bullet/);
  git("tag", "fork-v1.7.21", head);
  assert.throws(() => releasePlan("fork-v1.7.21", base, cwd));
});

test("automatic dispatch skips unchanged/docs-only ranges and pins the selected master commit", (t) => {
  if (process.platform === "win32") return t.skip("fixture uses a POSIX gh executable");
  const { cwd, tag, base, commit } = fixture(t, "0.15.117");
  const helper = join(cwd, "gh");
  const output = join(cwd, "outputs");
  writeFileSync(helper, `#!/bin/sh
case "$*" in
  *repos/"$GITHUB_REPOSITORY"/*) ;;
  *) exit 92;;
esac
case "$*" in
  *actions/workflows/*) if [ -n "$MOCK_EARLIER_RUN" ]; then echo "$MOCK_EARLIER_RUN"; fi;;
  *releases/latest*) echo '{"draft":false,"prerelease":false,"tag_name":"${tag}"}';;
  *commits/${tag}*) echo '${base}';;
  *git/matching-refs/tags/fork-v*|*releases?per_page=100*) echo '${tag}';;
  *) exit 91;;
esac
`, { mode: 0o700 });
  const env = { ...process.env, PATH: `${cwd}:${process.env.PATH}`,
    GITHUB_REPOSITORY: "flowforever/GitDesktop", GITHUB_REPOSITORY_ID: "1460836179", GITHUB_REF: "refs/heads/master",
    GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_SHA: base, GITHUB_OUTPUT: output,
    GITHUB_ACTOR_ID: "1191872", GITHUB_RUN_ID: "300",
    FORK_STABLE_AUTOMATIC: "true", FORK_STABLE_RELEASE_SLOT: "2026-12-11T12:11+08:00" };
  const entry = fileURLToPath(new URL("./fork-stable-release.mjs", import.meta.url));
  execFileSync(process.execPath, [entry, "plan"], { cwd, env });
  assert.equal(readFileSync(output, "utf8"), "release=false\n");
  rmSync(output);
  commit("Update docs only", { "README.md": "documentation" });
  execFileSync(process.execPath, [entry, "plan"], { cwd, env });
  assert.equal(readFileSync(output, "utf8"), "release=false\n");
  rmSync(output);
  const sha = commit("Add shipped feature", {
    "src/feature.ts": "new", "changelog.d/added-feature.md": "- Add a shipped feature.",
  });
  execFileSync(process.execPath, [entry, "plan"], { cwd, env });
  assert.equal(readFileSync(output, "utf8"), `release=true\ncommit=${sha}\nversion=1.7.18\nbase_tag=${tag}\n`);
  rmSync(output);
  execFileSync(process.execPath, [entry, "plan"], { cwd, env: {
    ...env, GITHUB_REPOSITORY: "flowforever/GitEverything",
  } });
  assert.equal(readFileSync(output, "utf8"), `release=true\ncommit=${sha}\nversion=1.7.18\nbase_tag=${tag}\n`);
  rmSync(output);
  execFileSync(process.execPath, [entry, "plan"], { cwd, env: { ...env, MOCK_EARLIER_RUN: "299" } });
  assert.equal(readFileSync(output, "utf8"), "release=false\n");
  for (const override of [
    { GITHUB_ACTOR_ID: "42" },
    { GITHUB_REPOSITORY_ID: "42" },
    { GITHUB_REPOSITORY: "another-owner/GitEverything" },
    { FORK_STABLE_RELEASE_SLOT: "2026-02-30T12:11+08:00" },
    { FORK_STABLE_RELEASE_SLOT: "2026-12-11T13:11+08:00" },
    { GITHUB_EVENT_NAME: "schedule" },
  ]) {
    const failure = spawnSync(process.execPath, [entry, "plan"], { cwd, env: { ...env, ...override } });
    assert.equal(failure.status, 1);
  }
  const curated = commit("Leave a stale curated draft", {
    "release-notes/1.7.18.md": "# GitEverything 1.7.18\n\n- A change that is not in the build.",
  });
  const notes = automaticReleaseNotes(releasePlan(tag, curated, cwd), cwd);
  assert.match(notes, /Add a shipped feature/);
  assert.doesNotMatch(notes, /A change that is not in the build/);

});


test("release workflow is dispatch-only and requires exact-source CI for both modes", () => {
  const workflow = readFileSync(new URL("../workflows/fork-stable-release.yml", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  assert.doesNotMatch(workflow, /^  schedule:/m);
  assert.match(workflow, /automatic:\n        description:/);
  assert.match(workflow, /release_slot:\n        description:/);
  assert.match(workflow, /github\.actor_id == '1191872'/);
  assert.match(workflow, /^  workflow_dispatch:$/m);
  assert.doesNotMatch(workflow, /^  (push|pull_request|pull_request_target):$/m);
  assert.match(workflow, /verify-source:\n    needs: plan\n    if: needs\.plan\.outputs\.release == 'true'/);
  assert.match(workflow, /source_sha: \$\{\{ needs\.plan\.outputs\.commit \}\}/);
  // A skipped reusable-workflow job still participates in GitHub's permission validation.
  assert.match(workflow, /verify-source:\n[\s\S]*?permissions:\n      contents: read\n      actions: read\n    uses: \.\/\.github\/workflows\/frontend\.yml/);
  assert.match(workflow, /if: >-\n\s+\$\{\{ !cancelled\(\) && !inputs\.qualify_mac_workers && needs\.plan\.result == 'success' && needs\.plan\.outputs\.release == 'true' &&\n\s+needs\.verify-source\.result == 'success' \}\}/);
  assert.doesNotMatch(workflow, /needs\.verify-source\.result == 'skipped'/);
  assert.match(workflow, /bundle-macos:\n[\s\S]*?needs: \[plan, verify-source, mac-worker-x64, mac-worker-arm64\][\s\S]*?needs\.verify-source\.result == 'success'[\s\S]*?needs\.mac-worker-x64\.result == 'success' && needs\.mac-worker-arm64\.result == 'success'/);
  assert.match(workflow, /inputs\.automatic \|\| \(inputs\.publish && inputs\.accept_os_signing_status\)/);
});

test("the renamed release job still generates the exact legacy updater URLs", () => {
  const module = new URL("./fork-stable-release.mjs", import.meta.url);
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", `
    import { repository, endpoint, manifestFor } from ${JSON.stringify(module.href)};
    console.log(JSON.stringify({ repository, endpoint, feed: manifestFor(
      "0.15.99", ${JSON.stringify(signatures)}, ${JSON.stringify(date)},
    ) }));
  `], { encoding: "utf8", env: { ...process.env, GITHUB_REPOSITORY: "flowforever/GitEverything" } });
  const result = JSON.parse(out);
  assert.equal(result.repository, "flowforever/GitEverything");
  assert.equal(result.endpoint, "https://github.com/flowforever/GitDesktop/releases/latest/download/fork-stable.json");
  for (const { url } of Object.values(result.feed.platforms)) {
    assert.match(url, /^https:\/\/github\.com\/flowforever\/GitDesktop\/releases\/download\/fork-v0\.15\.99\//);
  }
});

test("stable Worker inclusion receipt binds exact source/run/installer and all thin Mac targets", () => {
  const binding = { commit: "a".repeat(40), tree: "b".repeat(40), version: "0.15.112",
    slot: "macos", runId: 123, attempt: 1, installerSha: "c".repeat(64), installerBytes: 1000 };
  const row = (arch, target, m, i, b) => ({ platform: "macos", arch, nativeTarget: target,
    manifestSha256: m.repeat(64), identitySha256: i.repeat(64), binarySha256: b.repeat(64), binaryBytes: 100 });
  const receipt = { schemaVersion: 1, scope: "fork-stable-user-worker-inclusion-v1",
    sourceSha: binding.commit, sourceTree: binding.tree, slot: binding.slot, version: binding.version,
    runId: binding.runId, attempt: binding.attempt, appConfigSha256: "d".repeat(64), installerSha256: binding.installerSha,
    installerBytes: binding.installerBytes, targets: [row("x86_64", "x86_64-apple-darwin", "1", "2", "3"),
      row("aarch64", "aarch64-apple-darwin", "4", "5", "6")],
    linuxSidecar: null, packageInclusionVerified: true, compileInputPinsVerified: true, nativeRuntimeVerified: false,
    protectedTrust: false, executionAuthorizedByReceipt: false };
  assert.doesNotThrow(() => verifyWorkerReceipt(receipt, binding));
  for (const replacement of [
    { sourceTree: "e".repeat(40) }, { installerSha256: "f".repeat(64) }, { runId: 124 }, { attempt: 2 },
    { packageInclusionVerified: 1 }, { nativeRuntimeVerified: true }, { protectedTrust: true },
    { executionAuthorizedByReceipt: true }, { targets: [receipt.targets[0]] },
    { targets: [receipt.targets[1], receipt.targets[0]] },
    { targets: [receipt.targets[0], { ...receipt.targets[1], manifestSha256: receipt.targets[0].manifestSha256 }] },
    { extra: "forbidden" },
  ]) assert.throws(() => verifyWorkerReceipt({ ...receipt, ...replacement }, binding));
  assert.throws(() => verifyWorkerReceipt(receipt, { ...binding, installerBytes: 1001 }));
  const linuxBinding={...binding,slot:"linux"};
  const sidecar={target:"linux-x86_64",nativeTarget:"x86_64-unknown-linux-musl",manifestSha256:"7".repeat(64),binarySha256:"8".repeat(64),binaryBytes:100};
  const linux={...receipt,slot:"linux",targets:[{...receipt.targets[0],platform:"linux",nativeTarget:"x86_64-unknown-linux-musl"}],linuxSidecar:sidecar};
  assert.doesNotThrow(()=>verifyWorkerReceipt(linux,linuxBinding));
  for(const bad of [null,{...sidecar,target:"windows-x86_64"},{...sidecar,binaryBytes:16*1024*1024+1},{...sidecar,manifestSha256:"0".repeat(64)}])assert.throws(()=>verifyWorkerReceipt({...linux,linuxSidecar:bad},linuxBinding));
  assert.throws(()=>verifyWorkerReceipt({...receipt,linuxSidecar:sidecar},binding));
});
test("stable Worker release keeps one protected App build and separate compile-only authorities", () => {
  const workflow = readFileSync(new URL("../workflows/fork-stable-release.yml", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  assert.equal((workflow.match(/pnpm tauri build --bundles/g) ?? []).length, 1);
  assert.match(workflow, /environment: fork-stable-signing/);
  const bundle = workflow.slice(workflow.indexOf("  bundle:\n"), workflow.indexOf("  validate:\n"));
  assert.match(bundle, /GE_RELEASE_PYTHON: .*\/usr\/bin\/python3/);
  assert.match(bundle, /Verify Linux system Python and unmodified static compiler environment[\s\S]*?m\.check_env\(os\.environ\)/);
  assert.match(bundle, /uses: actions\/setup-python@[^\n]+\n        if: runner\.os != 'Linux'/);
  assert.match(bundle, /run: \|\n\s+"\$GE_RELEASE_PYTHON" -B plugin-host\/ci\/stable_user_worker_package\.py stage/);
  assert.match(bundle, /Preserve exact source bytes on Windows before checkout[\s\S]*?git config --global core\.autocrlf false\n      - uses: actions\/checkout@/);
  assert.match(bundle, /Verify exact checked-out release compilation inputs[\s\S]*?git hash-object --no-filters[\s\S]*?git rev-parse/);
  assert.match(workflow, /environment: fork-stable-publish/);
  assert.match(workflow, /FORK_STABLE_SOURCE_TREE: \$\{\{ needs\.plan\.outputs\.source_tree \}\}/);
  assert.match(workflow, /stable_user_worker_package\.py stage/);
  assert.match(workflow, /Generate exact canonical stable App config without signing secrets\n\s+run: node/);
  assert.match(workflow, /Build pinned fork stable installer and updater signature[\s\S]*test -n "\$\{TAURI_SIGNING_PRIVATE_KEY/);
  assert.match(workflow, /GITDESKTOP_USER_LOCAL_HARNESS: '1'/);
  assert.match(workflow, /GE_USER_WORKER_MANIFEST_SHA256_MACOS_X64/);
  assert.match(workflow, /GE_USER_WORKER_MANIFEST_SHA256_MACOS_ARM64/);
  assert.match(workflow, /linux\) pin "\$GE_USER_WORKER_MANIFEST_SHA256_LINUX_X64"; pin "\$GE_USER_SIDECAR_MANIFEST_SHA256_LINUX_X64"/);
  assert.match(workflow, /stable_user_worker_package\.py inspect[\s\S]*Sign the verified existing universal DMG/);
  assert.doesNotMatch(workflow, /stable_user_worker_package\.py (?:launch|install|publish|execute)/);
});


test("Mac transport qualification uses exact producers and never requests signing or publication", () => {
  const w = readFileSync(new URL("../workflows/fork-stable-release.yml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const windowsLinux = w.slice(w.indexOf("  bundle:\n"), w.indexOf("  bundle-macos:\n"));
  const mac = w.slice(w.indexOf("  bundle-macos:\n"), w.indexOf("  mac-worker-qualification:\n"));
  const qualify = w.slice(w.indexOf("  mac-worker-qualification:\n"), w.indexOf("  validate:\n"));
  assert.match(windowsLinux, /needs: \[plan, verify-source\]/);
  assert.doesNotMatch(windowsLinux, /needs\.mac-worker/);
  assert.match(windowsLinux, /steps: &stable_bundle_steps/);
  assert.match(mac, /steps: \*stable_bundle_steps/);
  assert.match(mac, /environment: fork-stable-signing/);
  assert.match(qualify, /inputs\.qualify_mac_workers && !inputs\.automatic && !inputs\.publish/);
  assert.match(qualify, /!inputs\.accept_os_signing_status/);
  assert.doesNotMatch(qualify, /environment:|\$\{\{ secrets\.|pnpm tauri build|signer sign/);
  assert.match(qualify, /stable_mac_worker_transport\.py fetch[\s\S]*stable_mac_worker_transport\.py consume[\s\S]*stable_mac_worker_transport\.py qualify/);
  assert.match(w, /validate:\n    needs: \[plan, bundle, bundle-macos\]\n    if: \$\{\{ !inputs\.qualify_mac_workers \}\}/);
  assert.match(w, /publish:\n    needs: \[plan, validate\]\n    if: \$\{\{ !inputs\.qualify_mac_workers &&/);
});
