import { mrIdentity, nativeRequest } from "./protocol.js";

// Only observe URLs for the exact hosts in the generated installation manifest.
const last = new Map();
async function changed(id, url) {
  const mr = mrIdentity(url);
  if (!mr) {
    last.delete(id);
    return;
  }
  if (!(await chrome.permissions.contains({ origins: [`${mr.origin}/*`] }))) return;
  if (last.get(id) === mr.url) return;
  if (last.size >= 256) last.delete(last.keys().next().value);
  last.set(id, mr.url);
  try {
    const response = await nativeRequest({ action: "open", url: mr.url, automatic: true });
    if (!response?.ok && last.get(id) === mr.url) last.delete(id);
  } catch {
    if (last.get(id) === mr.url) last.delete(id);
  }
}
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (change.url || change.status === "complete") void changed(id, change.url ?? tab.url);
});
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void chrome.tabs.get(tabId).then((tab) => changed(tabId, tab.url)).catch(() => {});
});
chrome.tabs.onRemoved.addListener((id) => last.delete(id));
async function connect() {
  try {
    const response = await nativeRequest({ action: "ping" });
    if (!response?.ok) return;
    // Load unpacked can finish while an MR is already open. Only active tabs
    // with explicitly granted host access are visible and eligible.
    const active = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await Promise.all(active.map((tab) => changed(tab.id, tab.url)));
  } catch {}
}
chrome.runtime.onStartup.addListener(() => { void connect(); });
chrome.runtime.onInstalled.addListener(() => { void connect(); });
