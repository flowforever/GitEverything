import { mrIdentity, nativeRequest } from "./protocol.js";
const status = document.getElementById("status");
const open = document.getElementById("open");
const grant = document.getElementById("grant");
const revoke = document.getElementById("revoke");
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const mr = mrIdentity(tab?.url);
let connected = false;
try {
  connected = (await nativeRequest({ action: "ping" }))?.ok === true;
} catch {}
status.textContent = connected ? "Connected to GitEverything" : "Install or repair the native host in GitEverything Settings.";
if (mr) {
  const origins = [`${mr.origin}/*`];
  document.getElementById("site").textContent = mr.origin;
  open.disabled = !connected;
  async function update() {
    const enabled = await chrome.permissions.contains({ origins });
    grant.disabled = !connected || enabled;
    revoke.disabled = !enabled;
  }
  await update();
  open.onclick = async () => {
    try {
      const result = await nativeRequest({ action: "open", url: mr.url, automatic: false });
      status.textContent = result?.ok ? "MR sent to GitEverything." : "Enable this host in GitEverything Settings first.";
    } catch {
      status.textContent = "Could not reach GitEverything.";
    }
  };
  grant.onclick = async () => {
    try {
      if (await chrome.permissions.request({ origins })) {
        status.textContent = "Site permission granted. Automatic sync uses your GitEverything settings.";
        await nativeRequest({ action: "open", url: mr.url, automatic: true }).catch(() => {});
      }
      await update();
    } catch {
      status.textContent = "Site permission could not be granted.";
    }
  };
  revoke.onclick = async () => {
    await chrome.permissions.remove({ origins });
    await update();
    status.textContent = "Automatic sync disabled for this site.";
  };
} else {
  document.getElementById("site").textContent = "Open a GitLab merge request first.";
}
