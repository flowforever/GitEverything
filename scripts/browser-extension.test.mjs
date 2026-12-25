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
  assert.ok(!manifest.host_permissions && !manifest.optional_host_permissions && !manifest.permissions.includes("tabs") && !manifest.permissions.includes("cookies"));
});

test("MR navigation canonicalizes nested namespaces and strips metadata", () => {
  assert.deepEqual(mrIdentity("https://git.example.test/team/sub/project/-/merge_requests/42/diffs?private=x#note_42"), {
    url: "https://git.example.test/team/sub/project/-/merge_requests/42",
    origin: "https://git.example.test",
  });
  for (const value of ["https://git.example.test/team/project/-/issues/42","https://x:y@git.example.test/team/project/-/merge_requests/42","file:///team/project/-/merge_requests/42","https://git.example.test:8443/team/project/-/merge_requests/42","https://git.example.test/team/project/-/merge_requests/42/evil","https://git.example.test/team/project/-/merge_requests/0","https://git.example.test/team/project/-/merge_requests/9007199254740992"]) assert.equal(mrIdentity(value), null);
});


test("installation connects and opens the current MR without a popup; later navigation remains scoped", async () => {
  const handlers = {};
  const event = (name) => ({ addListener: (handler) => { handlers[name] = handler; } });
  const sent = [];
  const origin = "https://git.example.test";
  const mr = `${origin}/team/project/-/merge_requests/42`;
  const other = `${origin}/team/project/-/merge_requests/43`;
  let active = {id: 1, url: `${mr}/diffs?private=x#note`};
  globalThis.chrome = {
    permissions: { contains: async ({origins}) => origins[0] === `${origin}/*` },
    tabs: {
      query: async () => [active], get: async () => active,
      onUpdated: event("updated"), onActivated: event("activated"), onRemoved: event("removed"),
    },
    runtime: {
      sendNativeMessage: async (_host, req) => { sent.push(req); return { ok: true }; },
      onInstalled: event("installed"), onStartup: event("startup"),
    }
  };
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  try {
    await import("../browser-extension/background.js");
    handlers.installed(); await settle();
    assert.deepEqual(sent.map(({action,url,automatic}) => ({action,url,automatic})), [
      {action:"ping",url:undefined,automatic:undefined},
      {action:"open",url:mr,automatic:true},
    ]);
    handlers.updated(1, {status:"complete"}, active); await settle();
    assert.equal(sent.length, 2);
    active = {id: 2, url: other}; handlers.activated({tabId:2}); await settle();
    assert.equal(sent.at(-1).url, other);
    handlers.updated(3,{url:"https://unrelated.test/team/project/-/merge_requests/9"},{}); await settle();
    assert.equal(sent.length, 3);
    handlers.updated(4,{url:`${origin}/team/project/-/issues/9`},{}); await settle();
    assert.equal(sent.length, 3);
  } finally { delete globalThis.chrome; }
});
