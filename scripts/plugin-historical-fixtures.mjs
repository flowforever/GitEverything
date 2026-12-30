// Exact offline fixtures from immutable historical source objects. This is
// test data, not a provenance issuer, execution grant or live Git fallback.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const raw = readFileSync(new URL("../test/fixtures/plugin-historical-source-snapshots.json", import.meta.url));
assert.equal(sha(raw), "0af0608345a5194b001e3127646eebb6e22cc94ab9ac314cddae2f610836f344", "historical fixture index changed");
const fixture = JSON.parse(raw);
assert.equal(fixture.schemaVersion, 1);
const gitBlob = (bytes) => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

export function readHistoricalFixture(revision, path) {
  const key = revision + ":" + path;
  assert.ok(Object.hasOwn(fixture.revisionPaths, key), "unreviewed historical revision/path");
  const blob = fixture.revisionPaths[key];
  assert.match(blob, /^[a-f0-9]{40}$/);
  assert.ok(Object.hasOwn(fixture.blobs, blob), "missing historical blob");
  const record = fixture.blobs[blob];
  assert.ok(Number.isSafeInteger(record.bytes) && record.bytes > 0 && record.bytes <= 512 * 1024);
  assert.match(record.sha256, /^[a-f0-9]{64}$/);
  assert.ok(typeof record.gzipBase64 === "string" && record.gzipBase64.length <= 512 * 1024);
  const compressed = Buffer.from(record.gzipBase64, "base64");
  assert.equal(compressed.toString("base64"), record.gzipBase64);
  const bytes = gunzipSync(compressed, { maxOutputLength: record.bytes });
  assert.equal(bytes.length, record.bytes);
  assert.equal(sha(bytes), record.sha256);
  assert.equal(gitBlob(bytes), blob);
  return bytes;
}

export function verifyHistoricalFixtures() {
  const keys = Object.keys(fixture.revisionPaths);
  for (const key of keys) {
    const i = key.indexOf(":");
    assert.ok(i > 0);
    readHistoricalFixture(key.slice(0, i), key.slice(i + 1));
  }
  return keys.length;
}
