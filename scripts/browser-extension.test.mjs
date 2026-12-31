import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

// Exercise the real worker and popup entry points under both browser kinds.
const browser = process.env.GE_EXTENSION_TEST_BROWSER === "edge" ? "edge" : "chrome";
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { userAgent: browser === "edge" ? "Chrome/143 Edg/143" : "Chrome/143" },
});
const { mrIdentity, mrPageIdentity, nativeHost } = await import("../browser-extension/protocol.js");

if (browser === "chrome") {
  test("the same worker/popup scenarios pass with an Edge user agent", () => {
    const result = spawnSync(process.execPath, ["--test", import.meta.filename], {
      env: { ...process.env, GE_EXTENSION_TEST_BROWSER: "edge" }, encoding: "utf8", timeout: 30000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
}

test("unpacked extension has a stable native messaging identity and narrow permissions", () => {
  const manifest = JSON.parse(readFileSync(new URL("../browser-extension/manifest.json", import.meta.url), "utf8"));
  const hash = createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest("hex");
  const id = [...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + Number.parseInt(c, 16))).join("");
  assert.equal(id, "ehafmphjmifdaihbdjbahajaaffebdja");
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, "1.1.1");
  assert.deepEqual(manifest.permissions, ["activeTab", "nativeMessaging", "storage"]);
  assert.ok(!manifest.host_permissions && !manifest.optional_host_permissions);
});

const origin = "https://git.example.test";
const secondOrigin = "https://git-other.example.test";
const mr = `${origin}/team/project/-/merge_requests/42`;
const other = `${origin}/team/project/-/merge_requests/43`;
const issue = `${origin}/team/project/-/issues/9`;
const unknown = "https://unrelated.test/team/project/-/merge_requests/9";

test("MR navigation canonicalizes only supported views and strips metadata", () => {
  assert.deepEqual(mrIdentity(`${origin}/team/sub/project/-/merge_requests/42/diffs?private=x#note_42`), {
    url: `${origin}/team/sub/project/-/merge_requests/42`, origin,
  });
  for (const view of ["", "/", "/diffs", "/diffs/", "/commits", "/pipelines"]) {
    assert.deepEqual(mrIdentity(`${mr}${view}?private=x#note_42`), { url: mr, origin });
  }
  for (const value of [issue,"https://x:y@git.example.test/team/project/-/merge_requests/42","file:///team/project/-/merge_requests/42","https://git.example.test:8443/team/project/-/merge_requests/42",`${mr}/evil`,`${mr}/edit`,"https://git.example.test/team/project/-/merge_requests/0","https://git.example.test/team/project/-/merge_requests/9007199254740992"]) assert.equal(mrIdentity(value), null);
  // An edit/deep path may retain the current identity but cannot authorize a send.
  assert.deepEqual(mrPageIdentity(`${mr}/edit?private=x#note`), { url: mr, origin });
  assert.equal(mrPageIdentity(issue), null);
});

let workerSequence = 0;
const tick = () => new Promise((resolve) => setImmediate(resolve));
async function settle() {
  // crypto.subtle.digest completes on a worker thread, not just microtasks.
  for (let i = 0; i < 6; i += 1) await tick();
  await new Promise((resolve) => setTimeout(resolve, 10));
  for (let i = 0; i < 6; i += 1) await tick();
}
async function until(predicate) {
  for (let i = 0; i < 100; i += 1) {
    if (predicate()) return;
    await settle();
  }
  assert.fail("worker did not settle");
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function fixture(existing = []) {
  const tabs = new Map(existing.map((tab) => [tab.id, { ...tab }]));
  const session = Object.create(null);
  const sent = [];
  const granted = new Set([`${origin}/*`, `${secondOrigin}/*`]);
  let handlers = {};
  let active = existing[0]?.id;
  let contains = async ({ origins }) => granted.has(origins[0]);
  let respond = async () => ({ ok: true });
  const event = (name) => ({ addListener: (handler) => { handlers[name] = handler; } });
  const api = {
    storage: {
      session: {
        get: async (key) => Object.hasOwn(session, key) ? { [key]: structuredClone(session[key]) } : {},
        set: async (values) => Object.assign(session, structuredClone(values)),
        remove: async (key) => { delete session[key]; },
      },
    },
    permissions: { contains: (...args) => contains(...args) },
    tabs: {
      query: async (query) => query.active ? [tabs.get(active)].filter(Boolean).map((t) => ({ ...t })) : Array.from(tabs.values(), (t) => ({ ...t })),
      get: async (id) => { assert.ok(tabs.has(id), "tab closed"); return { ...tabs.get(id) }; },
      onCreated: event("created"), onUpdated: event("updated"), onActivated: event("activated"), onRemoved: event("removed"),
    },
    runtime: {
      sendNativeMessage: async (host, req) => { assert.equal(host, nativeHost); assert.equal(req.browser, browser); sent.push(req); return respond(req); },
      onInstalled: event("installed"), onStartup: event("startup"),
    },
  };
  globalThis.chrome = api;
  const f = {
    session, sent, granted, tabs, api,
    get handlers() { return handlers; },
    get opens() { return sent.filter((req) => req.action === "open"); },
    setContains(fn) { contains = fn; },
    setRespond(fn) { respond = fn; },
    async restart() { handlers = {}; await import(`../browser-extension/background.js?worker=${++workerSequence}`); },
    create(id, url) { tabs.set(id, { id, url }); active = id; handlers.created({ ...tabs.get(id) }); },
    navigate(id, url) { tabs.set(id, { id, url }); handlers.updated(id, { url }, { ...tabs.get(id) }); },
    complete(id) { handlers.updated(id, { status: "complete" }, { ...tabs.get(id) }); },
    focus(id) { active = id; handlers.activated?.({ tabId: id }); },
    close(id) { tabs.delete(id); handlers.removed(id); },
    cleanup() { delete globalThis.chrome; },
  };
  await f.restart();
  return f;
}

test("install/startup seed already open MRs; focus, refresh and every same-MR operation stay silent", async () => {
  const f = await fixture([{id:1,url:`${mr}/diffs?private=first#note`}]);
  try {
    f.handlers.installed(); await settle();
    assert.deepEqual(f.sent, [{ action: "ping", browser }]);
    assert.equal(f.handlers.activated, undefined);
    assert.deepEqual(Object.values(f.session), [{ identity: createHash("sha256").update(mr).digest("hex"), handled: true }]);
    f.focus(1); f.complete(1); f.complete(1);
    for (const url of [`${mr}#note_1`,`${mr}?comment=1`,`${mr}/commits`,`${mr}/pipelines`,`${mr}/diffs?a=2`,`${mr}/edit`,`${mr}/notes/6`,mr]) {
      f.navigate(1,url); f.complete(1);
      await settle();
      assert.equal(f.opens.length, 0, url);
    }
    f.handlers.startup(); await settle();
    assert.equal(f.opens.length, 0);
    assert.equal(f.sent.filter((req) => req.action === "ping").length, 2);
  } finally { f.cleanup(); }
});

test("only genuine per-tab arrivals open; duplicate URL/status events, same MR and tab focus do not", async () => {
  const f = await fixture();
  try {
    f.create(1, undefined); f.navigate(1,`${mr}/diffs?private=x#note`); f.complete(1);
    f.navigate(1,`${mr}/commits`); f.complete(1);
    await until(() => f.opens.length === 1); await settle();
    assert.deepEqual(f.opens.map(({url,automatic}) => ({url,automatic})), [{url:mr,automatic:true}]);
    f.focus(1); f.complete(1); f.navigate(1,`${mr}/edit`); await settle();
    f.navigate(1,mr); f.complete(1); await settle(); assert.equal(f.opens.length, 1);
    f.navigate(1,other); f.complete(1); await until(() => f.opens.length === 2);
    f.create(2,mr); f.complete(2); await until(() => f.opens.length === 3);
    f.focus(1); f.focus(2); f.complete(2); await settle(); assert.equal(f.opens.length, 3);
    f.navigate(1, issue); f.complete(1); await settle(); assert.equal(f.session["mr-arrival:1"], undefined);
    f.navigate(1, mr); await until(() => f.opens.length === 4);
    f.navigate(1, `${secondOrigin}/team/project/-/merge_requests/42`); await until(() => f.opens.length === 5);
    f.navigate(1, `${origin}/different/project/-/merge_requests/42`); await until(() => f.opens.length === 6);
    f.close(2); await settle(); assert.equal(f.session["mr-arrival:2"], undefined);
    f.create(2,mr); await until(() => f.opens.length === 7);
    assert.deepEqual(f.opens.map((req) => req.url), [mr,other,mr,mr,`${secondOrigin}/team/project/-/merge_requests/42`,`${origin}/different/project/-/merge_requests/42`,mr]);
  } finally { f.cleanup(); }
});

test("session markers survive a worker restart; unknown completion is silent and new navigation remains eligible", async () => {
  const f = await fixture([{id:3,url:mr}]);
  try {
    f.complete(3); await settle(); assert.equal(f.opens.length, 0); // preexisting tab
    f.create(1,mr); await until(() => f.opens.length === 1); await settle();
    await f.restart();
    f.focus(1); f.complete(1); f.navigate(1,`${mr}/diffs?private=x#new`); await settle();
    assert.equal(f.opens.length, 1);
    f.navigate(1,other); await until(() => f.opens.length === 2);
    f.close(1); await settle(); await f.restart();
    f.create(1,other); await until(() => f.opens.length === 3);
  } finally { f.cleanup(); }
});

test("a new tab with only completion URL opens once; an unsupported MR descendant never hands off", async () => {
  const f = await fixture();
  try {
    f.create(1,undefined); await settle(); await f.restart();
    f.tabs.set(1,{id:1,url:mr}); f.complete(1); await until(() => f.opens.length === 1);
    f.create(2,`${other}/edit`); f.complete(2); await settle(); assert.equal(f.opens.length, 1);
    f.navigate(2,other); await until(() => f.opens.length === 2);
    f.navigate(2,`${other}/evil`); await settle(); f.navigate(2,other); await settle();
    assert.equal(f.opens.length, 2);
    f.navigate(2,unknown); f.complete(2); await settle(); assert.equal(f.session["mr-arrival:2"],undefined);
    assert.equal(f.opens.length, 2);
  } finally { f.cleanup(); }
});

test("late permission result after navigation or tab close cannot launch the stale MR", async () => {
  const f = await fixture();
  const held = deferred(); let n = 0;
  f.setContains(async ({ origins }) => { n += 1; return n === 1 ? held.promise : f.granted.has(origins[0]); });
  try {
    f.create(1,mr); await until(() => n === 1);
    f.navigate(1,other); f.complete(1); held.resolve(true);
    await until(() => f.opens.length === 1); assert.equal(f.opens[0].url, other);
    const held2 = deferred(); n = 0;
    f.setContains(async () => { n += 1; return n === 1 ? held2.promise : true; });
    f.create(2,mr); await until(() => n === 1); f.close(2); held2.resolve(true);
    await settle(); assert.equal(f.opens.length, 1); assert.equal(f.session["mr-arrival:2"],undefined);
  } finally { f.cleanup(); }
});

test("permission is rechecked and live tab is read after the final permission result", async () => {
  const f = await fixture();
  const held = deferred(); let n = 0;
  f.setContains(async () => { n += 1; return n === 2 ? held.promise : true; });
  try {
    f.create(1,mr); await until(() => n === 2);
    // An inaccessible cross-host navigation can have no visible change.url.
    f.tabs.set(1,{id:1,url:undefined}); held.resolve(true); await settle();
    assert.equal(f.opens.length, 0);
    f.complete(1); await settle(); assert.equal(f.session["mr-arrival:1"],undefined);
    f.navigate(1,mr); await until(() => f.opens.length === 1);
  } finally { f.cleanup(); }
});


test("an out-of-order URL notification cannot replace an already handled current MR marker", async () => {
  const f = await fixture();
  try {
    f.create(1,mr); await until(() => f.opens.length === 1); await settle();
    f.handlers.updated(1,{ url:other },{id:1,url:other}); // browser still shows mr
    await settle();
    assert.equal(f.session["mr-arrival:1"].identity,createHash("sha256").update(mr).digest("hex"));
    f.complete(1); await settle(); assert.equal(f.opens.length,1);
  } finally { f.cleanup(); }
});

test("native failure never retries same arrival, and delayed response cannot change newer marker", async () => {
  const f = await fixture();
  const held = deferred();
  f.setRespond((req) => req.url === mr ? held.promise : Promise.resolve({ ok:false }));
  try {
    f.create(1,mr); await until(() => f.opens.length === 1);
    f.navigate(1,other); await until(() => f.opens.length === 2);
    held.reject(new Error("native response lost")); await settle();
    const marker = structuredClone(f.session["mr-arrival:1"]);
    f.complete(1); f.navigate(1,`${other}?comment=new`); f.focus(1); await settle();
    assert.equal(f.opens.length, 2); assert.deepEqual(f.session["mr-arrival:1"],marker);
    await f.restart(); f.complete(1); await settle(); assert.equal(f.opens.length, 2);
  } finally { f.cleanup(); }
});

test("denied permissions and unavailable session storage never fall back to duplicate native sends", async () => {
  const f = await fixture();
  try {
    f.create(1,unknown); f.complete(1); await settle(); assert.equal(f.opens.length,0);
    assert.equal(Object.keys(f.session).length,0);
    const original = f.api.storage.session;
    delete f.api.storage.session;
    f.navigate(1,mr); f.complete(1); await settle(); assert.equal(f.opens.length,0);
    f.api.storage.session=original;
    f.navigate(1,other); await until(() => f.opens.length === 1);
    f.granted.delete(`${origin}/*`); f.navigate(1,mr); await settle();
    assert.equal(f.opens.length,1); assert.equal(f.session["mr-arrival:1"],undefined);
  } finally { f.cleanup(); }
});

test("manual popup action remains independent of automatic deduplication", async () => {
  const f = await fixture();
  const elements = Object.fromEntries(["status","open","site"].map((id) => [id, {}]));
  globalThis.document = { getElementById: (id) => elements[id] };
  try {
    f.create(1,mr); await until(() => f.opens.length === 1);
    await import(`../browser-extension/popup.js?test=${++workerSequence}`);
    assert.equal(elements.open.disabled,false);
    await elements.open.onclick(); await elements.open.onclick();
    assert.deepEqual(f.opens.map(({url,automatic}) => ({url,automatic})), [
      {url:mr,automatic:true},{url:mr,automatic:false},{url:mr,automatic:false},
    ]);
    f.complete(1); await settle(); assert.equal(f.opens.length,3);
  } finally { delete globalThis.document; f.cleanup(); }
});
