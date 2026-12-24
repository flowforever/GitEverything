import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mrIdentity } from "../browser-extension/protocol.js";

test("unpacked extension has a stable native messaging identity", () => {
  const manifest = JSON.parse(readFileSync(new URL("../browser-extension/manifest.json", import.meta.url), "utf8"));
  const hash = createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest("hex");
  const id = [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + Number.parseInt(c, 16))).join("");
  assert.equal(id, "ehafmphjmifdaihbdjbahajaaffebdja");
  assert.equal(manifest.manifest_version, 3);
  assert.ok(!manifest.host_permissions && !manifest.permissions.includes("tabs") && !manifest.permissions.includes("cookies"));
});

test("MR navigation canonicalizes nested namespaces and strips metadata", () => {
  assert.deepEqual(mrIdentity("https://git.example.test/team/sub/project/-/merge_requests/42/diffs?private=x#note_42"), {
    url: "https://git.example.test/team/sub/project/-/merge_requests/42",
    origin: "https://git.example.test",
  });
  for (const value of ["https://git.example.test/team/project/-/issues/42","https://x:y@git.example.test/team/project/-/merge_requests/42","file:///team/project/-/merge_requests/42","https://git.example.test:8443/team/project/-/merge_requests/42","https://git.example.test/team/project/-/merge_requests/42/evil","https://git.example.test/team/project/-/merge_requests/0","https://git.example.test/team/project/-/merge_requests/9007199254740992"]) assert.equal(mrIdentity(value), null);
});
