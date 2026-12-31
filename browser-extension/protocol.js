// Only MR identity crosses the desktop boundary; strip query and fragment first.
function parseMrPage(value) {
  if (typeof value !== "string" || value.length > 2048 || /[\\\s\u0000-\u001f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    const match = /^\/((?:[a-zA-Z0-9_.][a-zA-Z0-9_.-]*\/)+[a-zA-Z0-9_.][a-zA-Z0-9_.-]*)\/-\/merge_requests\/([1-9][0-9]*)(\/.*)?$/.exec(url.pathname);
    if (!match || match[1].split("/").some((s) => s === "." || s === "..")) return null;
    const iid = Number(match[2]);
    if (!Number.isSafeInteger(iid)) return null;
    return { identity: { url: `${url.origin}/${match[1]}/-/merge_requests/${iid}`, origin: url.origin }, view: match[3] ?? "" };
  } catch {
    return null;
  }
}

// Continuity recognizes descendants without authorizing them for handoff.
export function mrPageIdentity(value) {
  return parseMrPage(value)?.identity ?? null;
}
export function mrIdentity(value) {
  const page = parseMrPage(value);
  return page && /^(?:\/(?:diffs|commits|pipelines))?\/?$/.test(page.view) ? page.identity : null;
}

export const browserKind = /\bEdg\//.test(navigator.userAgent) ? "edge" : "chrome";
export const nativeHost = "io.github.flowforever.giteverything_browser";
export function nativeRequest(message) {
  return chrome.runtime.sendNativeMessage(nativeHost, { ...message, browser: browserKind });
}
