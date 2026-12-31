// Linux Native E2E observations must not hold the real application's index
// lock. Git status refresh is optional; write-tree itself takes the index lock
// even when used just as a snapshot. Preserve the exact tree identity of our
// deliberately flat, synthetic fixture using read-only index entries instead.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

export function linuxNativeObserverOptions(options = {}) {
  return {
    ...options,
    env: { ...process.env, ...options.env, GIT_OPTIONAL_LOCKS: "0" },
  };
}

export function nativeFixtureIndexTree(raw, syncFiles = false) {
  assert.equal(typeof raw, "string");
  assert.ok(raw.endsWith("\0"), "malformed native fixture index");
  const files = new Map();
  const allowed = syncFiles
    ? ["e2e-file.txt", "sync-local.txt", "sync-remote.txt"]
    : ["e2e-file.txt"];
  for (const row of raw.slice(0, -1).split("\0")) {
    const entry = /^100644 ([0-9a-f]{40}) 0\t([a-z0-9.-]+)$/.exec(row);
    assert.ok(
      entry && allowed.includes(entry[2]),
      "unexpected native fixture index entry",
    );
    assert.ok(!files.has(entry[2]), "duplicate native fixture index path");
    files.set(entry[2], entry[1]);
  }
  assert.ok(files.has("e2e-file.txt"), "missing native fixture index file");
  const ordered = [...files].sort(([a], [b]) =>
    Buffer.compare(Buffer.from(a), Buffer.from(b)),
  );
  const body = Buffer.concat(
    ordered.map(([name, oid]) =>
      Buffer.concat([
        Buffer.from("100644 " + name + "\0"),
        Buffer.from(oid, "hex"),
      ]),
    ),
  );
  return {
    tree: createHash("sha1")
      .update("tree " + body.length + "\0")
      .update(body)
      .digest("hex"),
    blobs: ordered.map(([, oid]) => oid),
  };
}

export function readLinuxNativeFixtureGit(repo, args, syncFiles = false) {
  const read = (...command) => {
    const r = spawnSync(
      "git",
      ["-C", repo, ...command],
      linuxNativeObserverOptions({
        encoding: "utf8",
        timeout: 30000,
      }),
    );
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  if (args[0] !== "write-tree") return read(...args);
  assert.deepEqual(args, ["write-tree"]);
  const snapshot = nativeFixtureIndexTree(
    read("ls-files", "--stage", "-z"),
    syncFiles,
  );
  // write-tree also validates referenced objects; keep that fail-closed check
  // without writing an object or the index/cache-tree.
  for (const oid of snapshot.blobs)
    assert.equal(read("cat-file", "-t", oid).trim(), "blob");
  return snapshot.tree + "\n";
}
