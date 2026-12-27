import { afterEach, expect, it, vi } from "vitest";

const origin = "https://git.example.test";
const mr = origin + "/team/sub/project/-/merge_requests/42";
const other = origin + "/team/sub/project/-/merge_requests/43";
const nativeHost = "io.github.flowforever.giteverything_browser";
type Tab = { id: number; url: string };
type Wire = {
  action: string;
  browser: string;
  url?: string;
  automatic?: boolean;
};
type Handler = (...args: unknown[]) => void;
async function sender(browser: "chrome" | "edge") {
  vi.resetModules();
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
    browser === "edge"
      ? "Mozilla/5.0 Chrome/123 Edg/123"
      : "Mozilla/5.0 Chrome/123",
  );
  const handlers = new Map<string, Handler>();
  const event = (name: string) => ({
    addListener: (h: Handler) => handlers.set(name, h),
  });
  let active: Tab = { id: 1, url: mr + "/diffs?token=fixture-secret#note" };
  let permitted = true;
  const wire = vi.fn(async (_host: string, _message: Wire) => ({ ok: true }));
  vi.stubGlobal("chrome", {
    permissions: {
      contains: async ({ origins }: { origins: string[] }) =>
        permitted && origins[0] === origin + "/*",
    },
    tabs: {
      query: async () => [active],
      get: async () => active,
      onUpdated: event("updated"),
      onActivated: event("activated"),
      onRemoved: event("removed"),
    },
    runtime: {
      sendNativeMessage: wire,
      onInstalled: event("installed"),
      onStartup: event("startup"),
    },
  });
  // Import the shipped extension module; only browser API and host boundary are synthetic.
  // This side-effect-only module is shipped as plain JavaScript, outside the TS app.
  const entry = "../../browser-extension/background.js";
  await import(entry);
  return {
    wire,
    fire: (name: string, ...args: unknown[]) => {
      const h = handlers.get(name);
      expect(h).toBeDefined();
      h?.(...args);
    },
    setTab: (tab: Tab) => {
      active = tab;
    },
    allow: (value: boolean) => {
      permitted = value;
    },
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

it.each(["chrome", "edge"] as const)(
  "uses shipped %s extension startup and revocation boundary with canonical URL only",
  async (browser) => {
    const s = await sender(browser);
    s.fire("installed");
    await vi.waitFor(() =>
      expect(s.wire.mock.calls).toEqual([
        [nativeHost, { action: "ping", browser }],
        [nativeHost, { action: "open", browser, url: mr, automatic: true }],
      ]),
    );
    s.fire(
      "updated",
      1,
      { status: "complete" },
      { id: 1, url: mr + "/commits?fixture-secret#old" },
    );
    await flush();
    expect(s.wire).toHaveBeenCalledTimes(2);
    s.fire(
      "updated",
      2,
      { url: "https://evil.example/team/project/-/merge_requests/1" },
      {},
    );
    s.fire("updated", 3, { url: origin + "/team/project/-/issues/42" }, {});
    s.fire(
      "updated",
      4,
      {
        url: "https://user:pass@git.example.test/team/project/-/merge_requests/1",
      },
      {},
    );
    await flush();
    expect(s.wire).toHaveBeenCalledTimes(2);
    s.setTab({ id: 2, url: other + "?token=fixture-secret" });
    s.fire("activated", { tabId: 2 });
    await vi.waitFor(() => expect(s.wire).toHaveBeenCalledTimes(3));
    expect(s.wire).toHaveBeenLastCalledWith(nativeHost, {
      action: "open",
      browser,
      url: other,
      automatic: true,
    });
    s.allow(false);
    s.fire("updated", 2, { url: mr }, {});
    await flush();
    expect(s.wire).toHaveBeenCalledTimes(3);
    s.allow(true);
    s.fire("removed", 2);
    s.wire.mockResolvedValueOnce({ ok: false });
    s.fire("updated", 2, { url: other }, {});
    await vi.waitFor(() => expect(s.wire).toHaveBeenCalledTimes(4));
    await flush();
    s.fire("updated", 2, { url: other }, {});
    await vi.waitFor(() => expect(s.wire).toHaveBeenCalledTimes(5));
    expect(s.wire).toHaveBeenLastCalledWith(nativeHost, {
      action: "open",
      browser,
      url: other,
      automatic: true,
    });
    expect(JSON.stringify(s.wire.mock.calls)).not.toContain("fixture-secret");
  },
);
