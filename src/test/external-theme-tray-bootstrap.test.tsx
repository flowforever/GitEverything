// @vitest-environment jsdom
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type {
  ExtensionState,
  ExtensionSummary,
} from "@/features/extensions/api";
import example from "../../examples/plugins/theme-resource/manifest.json";

// Only the unrelated Tray view is replaced. The real entry, installer,
// transport, native request wrapper, registry API, event API and stylesheet
// token application execute. Fake IPC is the Tauri boundary, not listExtensions.
vi.mock("@/features/agent-progress/TrayPopover", () => ({
  TrayPopoverWindow: () => <p>Tray content</p>,
}));

it("boots the independent Tray transport and authenticates its persisted external theme against native IPC and revocation events", async () => {
  const resource = example.contributes.themes[0]!;
  const plugin: ExtensionSummary = {
    id: example.id,
    version: example.version,
    publisher: example.publisher,
    displayName: example.displayName,
    runtimeKind: "declarative",
    manifestSchemaVersion: 1,
    enabled: true,
    builtIn: false,
    source: "local-directory",
    digest: "a".repeat(64),
    permissions: [],
    contributes: {
      reviewProfiles: [],
      views: [],
      themes: example.contributes
        .themes as ExtensionSummary["contributes"]["themes"],
    },
  };
  const key = "gd-extension-theme-reference-v1";
  const reference = JSON.stringify({
    pluginId: plugin.id,
    version: plugin.version,
    digest: plugin.digest,
    lockDigest: null,
    resourceId: resource.id,
  });
  let nativeState: ExtensionState = { developerMode: true, plugins: [plugin] };
  const calls: string[] = [];
  vi.stubGlobal("isTauri", true);
  mockIPC(
    (command) => {
      calls.push(command);
      if (command === "extension_list") return nativeState;
      throw new Error(`Unexpected IPC command: ${command}`);
    },
    { shouldMockEvents: true },
  );
  localStorage.setItem(key, reference);
  document.body.innerHTML = '<div id="root"></div>';
  const primary = () =>
    document.documentElement.style.getPropertyValue("--primary");
  const baseline = () => primary() !== resource.tokens.primary;
  try {
    await act(async () => {
      await import("../tray-popover-entry");
    });
    await waitFor(() => expect(primary()).toBe(resource.tokens.primary));
    const { getTransport } = await import("@/lib/transport");
    const { desktopTransport } = await import("@/lib/transport/desktop");
    expect(getTransport()).toBe(desktopTransport);
    expect(calls).toContain("extension_list");
    expect(localStorage.getItem(key)).toBe(reference);

    // Main renderer clears its reference. Storage event must reauthorize.
    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: null }));
    await waitFor(() => expect(baseline()).toBe(true));
    const before = calls.length;
    localStorage.setItem(key, reference);
    window.dispatchEvent(
      new StorageEvent("storage", { key, newValue: reference }),
    );
    await waitFor(() => expect(primary()).toBe(resource.tokens.primary));
    expect(calls.length).toBeGreaterThan(before);

    nativeState = {
      developerMode: false,
      plugins: [{ ...plugin, enabled: false }],
    };
    await emit("extensions-registry-changed");
    await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
    expect(baseline()).toBe(true);
    nativeState = { developerMode: true, plugins: [plugin] };
    await emit("extensions-registry-changed");
    await waitFor(() =>
      expect(
        calls.filter((x) => x === "extension_list").length,
      ).toBeGreaterThanOrEqual(5),
    );
    expect(baseline()).toBe(true); // re-enabled does not reselect old theme
    expect(localStorage.getItem(key)).toBeNull();
  } finally {
    localStorage.removeItem(key);
    clearMocks();
    vi.unstubAllGlobals();
  }
});
