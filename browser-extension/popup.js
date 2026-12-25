import { mrIdentity, nativeRequest } from "./protocol.js";
const status = document.getElementById("status");
const open = document.getElementById("open");
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const mr = mrIdentity(tab?.url);
let connected = false;
try {
  connected = (await nativeRequest({ action: "ping" }))?.ok === true;
} catch {}
status.textContent = connected ? "Connected to GitEverything" : "Install or repair the native host in GitEverything Settings.";
if (mr) {
  document.getElementById("site").textContent = mr.origin;
  open.disabled = !connected;
  if (connected && !(await chrome.permissions.contains({ origins: [`${mr.origin}/*`] }))) {
    status.textContent = "Automatic site access is unavailable. Check browser site access or update the extension in GitEverything Settings.";
  }
  open.onclick = async () => {
    try {
      const result = await nativeRequest({ action: "open", url: mr.url, automatic: false });
      status.textContent = result?.ok ? "MR sent to GitEverything." : "Enable this host in GitEverything Settings first.";
    } catch {
      status.textContent = "Could not reach GitEverything.";
    }
  };
} else {
  document.getElementById("site").textContent = "Open a GitLab merge request first.";
}
