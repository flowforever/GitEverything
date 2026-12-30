import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BROWSER_INTEGRATION_CONTRIBUTION,
  BROWSER_INTEGRATION_ID,
  type Browser,
  type BrowserStatus,
  browserIntegrationStatusKey,
  hostBrowserIntegration,
} from "@/lib/extensions/browser-integration-adapter";
import { installTransport } from "@/lib/transport";

const status: BrowserStatus = {
  supported: true,
  config: {
    chrome: true,
    edge: false,
    hosts: ["git.example.test", "foreign.example.test"],
    automatic: true,
    background: false,
  },
  knownHosts: ["Git.Example.Test"],
  chromeRegistered: true,
  edgeRegistered: false,
  chromeLastSeen: 1,
  edgeLastSeen: null,
  updateAvailable: false,
};
const guide = {
  directory: "/private/fixture/extension",
  settingsPage: "edge://extensions/",
  browserOpened: false,
};
const queue = [
  {
    url: "https://git.example.test/team/project/-/merge_requests/7",
    foreground: false,
  },
];
const calls = vi.fn();
beforeEach(() => {
  calls.mockClear();
  installTransport({
    invoke: async <T>(command: string, args?: Record<string, unknown>) => {
      calls(command, args);
      if (command === "browser_integration_install") return guide as T;
      if (command === "browser_integration_take") return queue as T;
      if (
        [
          "browser_integration_status",
          "browser_integration_remove",
          "browser_integration_settings",
        ].includes(command)
      )
        return status as T;
      throw new Error("Unexpected command");
    },
  });
});

describe("host browser integration contribution", () => {
  it("is discoverable without registering, reading settings or draining, and isolates surfaces", () => {
    expect(BROWSER_INTEGRATION_CONTRIBUTION).toEqual({
      id: BROWSER_INTEGRATION_ID,
      contributes: ["settings.browserIntegration", "app.browserMrHandoff"],
      authority: "host-native-browser-bridge",
    });
    const settings = hostBrowserIntegration.settings(BROWSER_INTEGRATION_ID);
    const handoff = hostBrowserIntegration.handoff(BROWSER_INTEGRATION_ID);
    expect(Object.keys(settings)).toEqual([
      "status",
      "install",
      "remove",
      "save",
    ]);
    expect(Object.keys(handoff)).toEqual(["take"]);
    expect(Object.isFrozen(settings)).toBe(true);
    expect(Object.isFrozen(handoff)).toBe(true);
    expect(Object.isFrozen(BROWSER_INTEGRATION_CONTRIBUTION.contributes)).toBe(
      true,
    );
    expect(browserIntegrationStatusKey).toEqual(["browser-integration"]);
    expect(calls).not.toHaveBeenCalled();
  });

  it("rejects an unregistered provider and unknown browser before native IPC", () => {
    expect(() =>
      hostBrowserIntegration.settings("third-party.browser"),
    ).toThrow("Unsupported host browser integration");
    expect(() => hostBrowserIntegration.handoff("__proto__")).toThrow(
      "Unsupported host browser integration",
    );
    const settings = hostBrowserIntegration.settings(BROWSER_INTEGRATION_ID);
    expect(() => settings.install("other" as Browser)).toThrow(
      "Unsupported host browser",
    );
    expect(() => settings.remove("other" as Browser)).toThrow(
      "Unsupported host browser",
    );
    expect(calls).not.toHaveBeenCalled();
  });

  it("preserves exact existing status, explicit install/remove, and allowlisted host settings wire contract", async () => {
    const settings = hostBrowserIntegration.settings(BROWSER_INTEGRATION_ID);
    expect(await settings.status()).toBe(status);
    expect(await settings.install("edge")).toBe(guide);
    expect(await settings.remove("chrome")).toBe(status);
    expect(await settings.save(status, { background: true })).toBe(status);
    expect(calls.mock.calls).toEqual([
      ["browser_integration_status", undefined],
      ["browser_integration_install", { browser: "edge" }],
      ["browser_integration_remove", { browser: "chrome" }],
      [
        "browser_integration_settings",
        { hosts: ["git.example.test"], automatic: true, background: true },
      ],
    ]);
    expect(status.config.hosts).toEqual([
      "git.example.test",
      "foreign.example.test",
    ]);
    expect(status.config.background).toBe(false);
  });

  it("drains only the existing native-admitted queue when explicitly called", async () => {
    const handoff = hostBrowserIntegration.handoff(BROWSER_INTEGRATION_ID);
    expect(await handoff.take()).toBe(queue);
    expect(calls.mock.calls).toEqual([["browser_integration_take", undefined]]);
  });
});
