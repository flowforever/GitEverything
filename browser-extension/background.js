import { mrIdentity, mrPageIdentity, nativeRequest } from "./protocol.js";

// MV3 workers can be stopped between events. Keep only the current authorized
// MR identity (a hash) per tab in session memory, never local/sync history.
const prefix = "mr-arrival:";
const jobs = new Map();
const storage = () => chrome.storage.session;
const keyFor = (id) => `${prefix}${id}`;

async function digest(url) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}

function observe(id, url, reason) {
  if (!Number.isInteger(id) || id < 0) return;
  const page = mrPageIdentity(url);
  const eligible = mrIdentity(url);
  const before = jobs.get(id);
  // Same canonical arrival may emit both URL and completion events. Do not
  // cancel a still-pending handoff just because the URL's query/view changed.
  if (reason !== "created" && reason !== "removed" && before && page &&
      before.page?.url === page.url && Boolean(before.eligible) === Boolean(eligible)) return;
  const job = { page, eligible, reason };
  jobs.set(id, job);
  // Serialize storage changes per tab; a newer arrival invalidates the
  // previous request immediately, even while permission/storage is pending.
  job.done = (before?.done ?? Promise.resolve()).then(() => process(id, job)).catch(() => {
    // Fail closed if session storage or permissions are unavailable. Never
    // fall back to a worker-local cache that would reopen after idle.
    console.debug("GitEverything automatic MR arrival: unavailable");
  }).finally(() => {
    if (jobs.get(id) === job) jobs.delete(id);
  });
}

async function process(id, job) {
  const session = storage();
  const key = keyFor(id);
  const current = () => jobs.get(id) === job;
  if (job.reason === "removed") {
    await session.remove(key);
    return;
  }
  // Seed snapshots and completion events may be older than a URL event.
  // Confirm the actual tab before using them to update the arrival marker.
  if (job.reason === "seed" || job.reason === "complete") {
    if (!current()) return;
    const tab = await chrome.tabs.get(id);
    if (!current()) return;
    if (mrPageIdentity(tab.url)?.url !== job.page?.url || Boolean(mrIdentity(tab.url)) !== Boolean(job.eligible)) return;
  }
  const previous = job.reason === "created" ? undefined : (await session.get(key))[key];
  if (!job.page) {
    if (job.reason === "created") await session.set({ [key]: { newTab: true } });
    else await session.remove(key);
    return;
  }
  if (!(await chrome.permissions.contains({ origins: [`${job.page.origin}/*`] }))) {
    await session.remove(key);
    return;
  }
  const identity = await digest(job.page.url);
  // A delayed/out-of-order event must not overwrite the marker of an MR
  // that is already current. Older queued transitions are still recorded in
  // order so a genuine A -> B -> A navigation is not lost.
  if (current()) {
    const tab = await chrome.tabs.get(id);
    if (current() && mrPageIdentity(tab.url)?.url !== job.page.url) return;
  }
  const same = previous?.identity === identity;
  if (same && previous.handled) return;
  // Unsupported descendants (e.g. an edit page) preserve the identity but
  // are never sent. Returning to a supported view of an already handled MR
  // stays quiet; the first supported view of another MR can still open.
  if (!job.eligible) {
    await session.set({ [key]: { identity, handled: false } });
    return;
  }
  const arrival = job.reason === "created" || job.reason === "url" ||
    (job.reason === "complete" && (previous?.newTab || previous?.identity));
  // Consume this arrival before contacting the host, including when it fails.
  // Retrying on refresh/focus could send the same request twice after a lost
  // response. The explicit popup action is independent and remains available.
  await session.set({ [key]: { identity, handled: true } });
  if (!arrival || !current()) return;
  if (!(await chrome.permissions.contains({ origins: [`${job.eligible.origin}/*`] }))) {
    if (current()) await session.remove(key);
    return;
  }
  if (!current()) return;
  const tab = await chrome.tabs.get(id);
  if (!current()) return;
  if (mrIdentity(tab.url)?.url !== job.eligible.url) {
    // No native request was attempted. Restore the previous marker if this
    // event was stale and no subsequent observation has taken ownership.
    if (previous) await session.set({ [key]: previous });
    else await session.remove(key);
    return;
  }
  // A new navigation must not wait for a slow native response. Its completion
  // must not mutate the persisted marker belonging to a later navigation.
  console.debug("GitEverything automatic MR handoff: started");
  try {
    void nativeRequest({ action: "open", url: job.eligible.url, automatic: true }).then((response) => {
      console.debug(response?.ok ? "GitEverything automatic MR handoff: accepted" : "GitEverything automatic MR handoff: rejected");
    }).catch(() => console.debug("GitEverything automatic MR handoff: unavailable"));
  } catch {
    console.debug("GitEverything automatic MR handoff: unavailable");
  }
}

chrome.tabs.onCreated.addListener((tab) => observe(tab.id, tab.url, "created"));
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (change.url !== undefined) observe(id, change.url, "url");
  else if (change.status === "complete") observe(id, tab.url, "complete");
});
// Focus/activation and visibility events are not arrivals.
chrome.tabs.onRemoved.addListener((id) => observe(id, undefined, "removed"));
async function connect() {
  // Installation, extension reload and browser startup do not open already
  // loaded MR pages. Register their current identity without a handoff.
  // Future navigation events and explicit popup actions continue normally.
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!jobs.has(tab.id)) observe(tab.id, tab.url, "seed");
    }
  } catch {}
  try { await nativeRequest({ action: "ping" }); } catch {}
}
chrome.runtime.onStartup.addListener(() => { void connect(); });
chrome.runtime.onInstalled.addListener(() => { void connect(); });
