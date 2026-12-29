// Local real Git fixture contracts, no native GUI proof.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  lstatSync,
  symlinkSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { prepareNativeSyncFailure } from "./e2e-native-sync-failure.mjs";

function fixtureTempRoot() {
  // GitHub Windows may expose os.tmpdir() through a DOS 8.3 alias even
  // after the JS realpath call. Prefer the exact hosted runner temp root;
  // ordinary local tests use only the OS-native canonical temp directory.
  const hostedWindows=process.platform==="win32" && process.env.GITHUB_ACTIONS==="true";
  const supplied=hostedWindows ? process.env.RUNNER_TEMP : os.tmpdir();
  if(hostedWindows) {
    assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
    assert.equal(process.env.RUNNER_OS,"Windows");
    assert.equal(process.env.GITHUB_REPOSITORY,"flowforever/GitEverything");
    assert.equal(process.env.GITHUB_EVENT_NAME,"workflow_dispatch");
    assert.equal(process.env.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen-windows-retry");
    assert.ok(path.isAbsolute(supplied));
  }
  const resolved=realpathSync.native(supplied);
  const st=lstatSync(resolved); assert.ok(st.isDirectory()&&!st.isSymbolicLink());
  if(hostedWindows) {
    const norm=p=>p.replaceAll("\\","/").toLowerCase();
    assert.equal(norm(path.resolve(supplied)),norm(resolved));
    assert.ok(!resolved.includes("~"),"hosted fixture root must not use a DOS short path");
  }
  return resolved;
}
function fixture(run) {
  const root = mkdtempSync(path.join(fixtureTempRoot(), "ge-native-sync-failure-"));
  const env = [
    "GIT_ALLOW_PROTOCOL",
    "GIT_CONFIG_NOSYSTEM",
    "GIT_CONFIG_GLOBAL",
  ];
  const before = env.map((k) => process.env[k]);
  process.env.GIT_ALLOW_PROTOCOL = "file";
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  process.env.GIT_CONFIG_GLOBAL =
    process.platform === "win32" ? "NUL" : "/dev/null";
  const repo = path.join(root, "FixtureCheckout");
  const pub = path.join(root, "FixtureClonePublisher");
  const bare = path.join(root, "FixtureCloneSource.git");
  const dest = path.join(root, "FixtureCloneParent");
  const target = path.join(dest, "FixtureCloneSource");
  const raw = (dir, ...args) =>
    spawnSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      timeout: 10000,
    });
  const git = (dir, ...args) => {
    const r = raw(dir, ...args);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trimEnd();
  };
  try {
    for (const dir of [repo, pub, dest]) mkdirSync(dir);
    for (const [dir, file, text] of [
      [repo, "e2e-file.txt", "Original baseline\n"],
      [pub, "native-clone-proof.txt", "Synthetic independent clone proof\n"],
    ]) {
      git(dir, "init", "-b", "main");
      for (const [k, v] of [
        ["user.name", "Synthetic"],
        ["user.email", "fixture@example.invalid"],
        ["core.autocrlf", "false"],
        ["commit.gpgsign", "false"],
      ])
        git(dir, "config", k, v);
      writeFileSync(path.join(dir, file), text);
      git(dir, "add", "--", file);
      git(dir, "commit", "-m", "fixture baseline");
    }
    git(root, "init", "--bare", "--initial-branch=main", bare);
    git(pub, "remote", "add", "origin", pathToFileURL(bare).href);
    git(pub, "push", "origin", "main");
    git(dest, "clone", "--", pathToFileURL(bare).href, "FixtureCloneSource");
    writeFileSync(
      path.join(repo, "e2e-file.txt"),
      "Protected original dirty bytes\n",
    );
    run({ root, repo, bare, target, git, raw });
  } finally {
    env.forEach((k, i) => {
      if (before[i] === undefined) delete process.env[k];
      else process.env[k] = before[i];
    });
    rmSync(root, { recursive: true, force: true });
  }
}
test("real isolated Git failure, divergent conflict and exact abort restoration", () =>
  fixture((ctx) => {
    const f = prepareNativeSyncFailure(ctx);
    f.disconnect();
    for (const op of ["fetch", "push"]) {
      const r = ctx.raw(f.clone, op, "origin", "main");
      assert.notEqual(r.status, 0);
      assert.match(
        r.stderr,
        /does not appear to be a git repository|could not read from remote repository/i,
      );
      f.guard();
    }
    f.reconnect();
    f.guard();
    const incoming = f.publishIncoming();
    const rejection = ctx.raw(f.clone, "push", "origin", "main");
    assert.notEqual(rejection.status, 0);
    assert.match(rejection.stderr, /fetch first|non-fast-forward/i);
    f.guard();
    ctx.git(f.clone, "fetch", "origin");
    f.acceptFetch();
    assert.equal(f.remoteHead, incoming);
    const conflict = ctx.raw(f.clone, "pull", "--no-rebase", "origin", "main");
    assert.notEqual(conflict.status, 0);
    assert.match(conflict.stdout + "\n" + conflict.stderr, /CONFLICT/);
    assert.equal(f.acceptConflict().stageBlobs.length, 3);
    f.guardConflict();
    ctx.git(f.clone, "merge", "--abort");
    f.acceptAbort();
    f.guard();
  }));
test("guard rejects unsafe path, changed source refs and uncommitted bytes", () => {
  fixture((ctx) => {
    const f = prepareNativeSyncFailure(ctx);
    mkdirSync(f.parked);
    assert.throws(() => f.disconnect());
  });
  fixture((ctx) => {
    const f = prepareNativeSyncFailure(ctx);
    f.disconnect();
    writeFileSync(
      path.join(f.clone, "native-sync-protected-untracked.txt"),
      "unexpected",
    );
    assert.throws(f.guard);
  });
  fixture((ctx) => {
    const f = prepareNativeSyncFailure(ctx);
    ctx.git(f.bare, "update-ref", "refs/heads/unexpected", f.base);
    assert.throws(f.guard);
  });
});
test("rejects fake Fetch/conflict transition, wrong stages and original modification", () => {
  fixture((ctx) => {
    const f = prepareNativeSyncFailure(ctx);
    f.publishIncoming();
    assert.throws(f.acceptFetch);
  });
  fixture((ctx) => {
    const f = prepareNativeSyncFailure(ctx);
    f.publishIncoming();
    ctx.git(f.clone, "fetch", "origin");
    f.acceptFetch();
    assert.throws(f.acceptConflict);
  });
  fixture((ctx) => {
    const f = prepareNativeSyncFailure(ctx);
    f.publishIncoming();
    ctx.git(f.clone, "fetch", "origin");
    f.acceptFetch();
    assert.notEqual(
      ctx.raw(f.clone, "pull", "--no-rebase", "origin", "main").status,
      0,
    );
    f.acceptConflict();
    ctx.git(f.clone, "add", "--", "native-clone-proof.txt");
    assert.throws(f.guardConflict);
  });
  fixture((ctx) => {
    const f = prepareNativeSyncFailure(ctx);
    writeFileSync(path.join(ctx.repo, "e2e-file.txt"), "unexpected");
    assert.throws(f.guard);
  });
});
test("unsafe config, scope and dirty clone refused before fixture setup", () => {
  fixture((ctx) => {
    ctx.git(
      ctx.target,
      "remote",
      "set-url",
      "origin",
      "https://example.invalid/forbidden",
    );
    assert.throws(() => prepareNativeSyncFailure(ctx));
  });
  fixture((ctx) => {
    writeFileSync(path.join(ctx.target, "native-clone-proof.txt"), "dirty");
    assert.throws(() => prepareNativeSyncFailure(ctx));
  });
  fixture((ctx) =>
    assert.throws(() => prepareNativeSyncFailure({ ...ctx, repo: ctx.target })),
  );
  fixture((ctx) => {
    const alias=path.join(ctx.root,"AliasCheckout");
    symlinkSync(ctx.repo,alias,process.platform==="win32"?"junction":"dir");
    assert.throws(()=>prepareNativeSyncFailure({...ctx,repo:alias}));
  });
  fixture((ctx) => {
    process.env.GIT_ALLOW_PROTOCOL = "https";
    assert.throws(() => prepareNativeSyncFailure(ctx));
  });
});

test("desktop primary file-only fixture has actual unavailable/rejection/three-stage conflict and exact abort",()=>{
  const root=mkdtempSync(path.join(fixtureTempRoot(),"ge-desktop-sync-contract-"));
  const repo=path.join(root,"FixtureCheckout");
  const before=Object.fromEntries(["GIT_ALLOW_PROTOCOL","GIT_CONFIG_NOSYSTEM","GIT_CONFIG_GLOBAL"].map(k=>[k,process.env[k]]));
  process.env.GIT_ALLOW_PROTOCOL="file";process.env.GIT_CONFIG_NOSYSTEM="1";process.env.GIT_CONFIG_GLOBAL=process.platform==="win32"?"NUL":"/dev/null";
  const raw=(...args)=>spawnSync("git",["--no-optional-locks","-C",repo,...args],{encoding:"utf8",timeout:20000});
  const git=(...args)=>{const r=raw(...args);assert.equal(r.status,0,r.stderr);return r.stdout.trimEnd()};
  try{
    mkdirSync(repo);git("init","-b","main");git("config","user.name","Synthetic");git("config","user.email","fixture@example.invalid");git("config","core.autocrlf","false");git("config","commit.gpgsign","false");
    writeFileSync(path.join(repo,"e2e-file.txt"),"desktop baseline\n");git("add",".");git("commit","-m","fixture baseline");
    const f=prepareNativeSyncFailure({root,repo,desktopPrimary:true});assert.equal(f.clone,realpathSync.native(repo));assert.equal(f.tracked,"e2e-file.txt");
    f.disconnect();for(const op of ["fetch","push"]){assert.notEqual(raw(op,"origin","main").status,0);f.guard()}
    f.reconnect();const incoming=f.publishIncoming();assert.notEqual(raw("push","origin","main").status,0);f.guard();
    git("fetch","origin");f.acceptFetch();assert.equal(f.remoteHead,incoming);
    assert.notEqual(raw("pull","--no-rebase","origin","main").status,0);assert.equal(f.acceptConflict().stageBlobs.length,3);f.guardConflict();
    git("merge","--abort");f.acceptAbort();f.guard();
  }finally{for(const[k,v]of Object.entries(before)){if(v===undefined)delete process.env[k];else process.env[k]=v}rmSync(root,{recursive:true,force:true});}
});
